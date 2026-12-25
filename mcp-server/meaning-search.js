// Meaning search: finds text about the same thing, even when the words differ.
//
// Every current block (except headings) and every page has a vector, a list of
// numbers that says what its text is about. The model that makes them runs in
// this server (embedder.js), so text is never sent to anyone. A vector gives
// away part of the text it was made from, so vectors are encrypted like the
// text and only compared here, in memory.
//
// The search_vectors table is a cache that fills itself. Each vector remembers
// what it was made from (`source`), and a search first makes any vector that is
// missing or out of date. So the code that writes pages, here and in the web
// app, doesn't have to know vectors exist.

import { createHmac, hkdfSync } from "crypto";
import { setImmediate as letOthersRun } from "timers/promises";
import { allRows, decodeAliases } from "./pages.js";

const SAVE_EVERY = 20;
const IDS_PER_REQUEST = 100; // ids go in the web address, which has a size limit

export function createMeaningSearch({ db, encrypt, decrypt, embedder, waitMs = 2000, idleMs = 30 * 60 * 1000, log = (m) => process.stderr.write(`[meaning search] ${m}\n`) }) {
  // Per group: its vectors and heading texts, decrypted, until nobody has searched it for idleMs.
  const groups = new Map();

  function openGroup(groupId) {
    let group = groups.get(groupId);
    if (!group) groups.set(groupId, (group = { id: groupId, vectors: null, headings: new Map(), loading: null, filling: Promise.resolve() }));
    clearTimeout(group.timer);
    group.timer = setTimeout(() => groups.delete(groupId), idleMs);
    group.timer.unref();
    return group;
  }

  const pack = (vector) => encrypt(Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64"));
  const unpack = (stored) => new Float32Array(new Uint8Array(Buffer.from(decrypt(stored), "base64")).buffer);

  async function loadVectors(group) {
    if (group.vectors) return;
    group.loading ??= allRows(
      () => db.from("search_vectors").select("target_id, source, vector").eq("organization_id", group.id).eq("model", embedder.model),
      "target_id"
    ).then((rows) => new Map(rows.map((r) => [r.target_id, { source: r.source, vector: unpack(r.vector) }])));
    try {
      group.vectors ??= await group.loading;
    } finally {
      group.loading = null;
    }
  }

  // The text of some block versions, by version id.
  async function textOf(versionIds) {
    const texts = new Map();
    for (let i = 0; i < versionIds.length; i += IDS_PER_REQUEST) {
      const { data, error } = await db.from("page_block_versions").select("id, body").in("id", versionIds.slice(i, i + IDS_PER_REQUEST));
      if (error) throw new Error(`could not load blocks: ${error.message}`);
      for (const v of data) texts.set(v.id, decrypt(v.body));
    }
    return texts;
  }

  // Everything in the group that should have a vector now. A block's vector is
  // made from its page's title, its section's heading and its text: "25 days"
  // means little without "Vacation" above it. Its version id stands in for the
  // text in `source`, so checking for changes doesn't load every block's text.
  // Sources are keyed hashes, so the database can't be used to check a guess.
  async function currentTargets(group) {
    const [pages, blocks] = await Promise.all([
      allRows(() => db.from("pages").select("id, title, aliases, summary").eq("organization_id", group.id)),
      allRows(() =>
        db
          .from("page_blocks")
          .select("id, page_id, position, current_version_id, current:page_block_versions!page_blocks_current_version_fk(kind)")
          .eq("organization_id", group.id)
          .is("removed_at", null)
      ),
    ]);
    const current = blocks.filter((b) => b.current).sort((a, b) => a.position - b.position);
    const headings = current.filter((b) => b.current.kind === "heading").map((b) => b.current_version_id);
    for (const [id, text] of await textOf(headings.filter((id) => !group.headings.has(id)))) group.headings.set(id, text);

    const key = Buffer.from(hkdfSync("sha256", Buffer.from(process.env.CONTENT_ENCRYPTION_KEY, "base64"), Buffer.from(String(group.id)), "notecrate-vector-source-v1", 32));
    const sourceOf = (text) => createHmac("sha256", key).update(text).digest("hex");
    const targets = [];
    const place = new Map(); // page id → the title and heading that blocks here come under
    for (const p of pages) {
      const title = decrypt(p.title);
      const names = [title, ...decodeAliases(decrypt(p.aliases || ""))].join(", ");
      const text = p.summary ? `${names}. ${decrypt(p.summary)}` : names;
      place.set(p.id, { title, under: title });
      targets.push({ id: p.id, pageId: p.id, source: sourceOf(text), text });
    }
    for (const b of current) {
      const at = place.get(b.page_id);
      if (!at) continue;
      if (b.current.kind === "heading") {
        at.under = `${at.title} > ${group.headings.get(b.current_version_id)}`;
        continue;
      }
      targets.push({ id: b.id, pageId: b.page_id, source: sourceOf(`${b.current_version_id}\n${at.under}`), versionId: b.current_version_id, under: at.under });
    }
    return targets;
  }

  const isCurrent = (group, target) => group.vectors.get(target.id)?.source === target.source;

  async function fill(group, targets) {
    const missing = targets.filter((t) => !isCurrent(group, t));
    for (let i = 0; i < missing.length; i += SAVE_EVERY) {
      const batch = missing.slice(i, i + SAVE_EVERY);
      const texts = await textOf(batch.filter((t) => t.versionId).map((t) => t.versionId));
      const rows = [];
      for (const target of batch) {
        const text = target.versionId ? `${target.under}\n${texts.get(target.versionId)}` : target.text;
        const vector = await embedder.embedText(text);
        group.vectors.set(target.id, { source: target.source, vector });
        rows.push({ target_id: target.id, page_id: target.pageId, organization_id: group.id, model: embedder.model, source: target.source, vector: pack(vector) });
        await letOthersRun();
      }
      const saved = await db.from("search_vectors").upsert(rows, { onConflict: "target_id" });
      if (saved.error) throw new Error(`could not save vectors: ${saved.error.message}`);
    }
  }

  // Current blocks and pages that are about the same thing as any phrasing,
  // closest first. After waitMs it answers with the vectors it has, and the
  // rest are made in the background.
  async function rank(groupId, phrasings) {
    const group = openGroup(groupId);
    let targets = null;
    let queries = null;
    let status = "catching_up";
    const work = (async () => {
      [targets] = await Promise.all([currentTargets(group), loadVectors(group)]);
      queries = await Promise.all(phrasings.map((p) => embedder.embedQuery(p)));
      // One fill at a time per group. Each skips what the last one finished.
      const job = group.filling.catch(() => {}).then(() => fill(group, targets));
      group.filling = job;
      await job;
      status = "ready";
    })().catch((e) => {
      status = "off";
      log(`${e?.message || e}. Using word search alone.`);
    });
    let timer;
    await Promise.race([work, new Promise((done) => (timer = setTimeout(done, waitMs)))]);
    clearTimeout(timer);
    if (status === "off" || !queries) return { ranked: [], status };

    const similarity = (vector) => Math.max(...queries.map((q) => q.reduce((sum, x, i) => sum + x * vector[i], 0)));
    const ranked = targets
      .filter((t) => isCurrent(group, t))
      .map((t) => ({ id: t.id, pageId: t.pageId, similarity: similarity(group.vectors.get(t.id).vector) }))
      .filter((r) => r.similarity >= embedder.minSimilarity)
      .sort((a, b) => b.similarity - a.similarity);
    return { ranked, status };
  }

  return { rank };
}
