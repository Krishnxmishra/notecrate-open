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
const COMPARE_AT_ONCE = 1000; // vectors compared before other requests get a turn
const IDS_PER_REQUEST = 100; // ids go in the web address, which has a size limit

export function createMeaningSearch({ db, encrypt, decrypt, embedder, waitMs = 2000, idleMs = 30 * 60 * 1000, log = (m) => process.stderr.write(`[meaning search] ${m}\n`) }) {
  // Per group, until nobody has searched it for idleMs:
  //   targets   what should have a vector, as last seen
  //   vectors   its vectors, decrypted
  //   headings  its heading texts, decrypted
  //   unsaved   rows for vectors that aren't in the database yet
  //   failed    sources the model couldn't read, so they aren't tried again
  const groups = new Map();

  function openGroup(groupId) {
    let group = groups.get(groupId);
    if (!group) groups.set(groupId, (group = { id: groupId, targets: null, vectors: null, headings: new Map(), unsaved: new Map(), failed: new Set(), loading: null, filling: Promise.resolve() }));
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
    ).then((rows) => {
      const vectors = new Map();
      for (const row of rows) {
        try {
          vectors.set(row.target_id, { source: row.source, vector: unpack(row.vector) });
        } catch {
          // Damaged. Left out, so it is made again.
        }
      }
      return vectors;
    });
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
    const headingIds = current.filter((b) => b.current.kind === "heading").map((b) => b.current_version_id);
    const newHeadings = await textOf(headingIds.filter((id) => !group.headings.has(id)));
    const headings = new Map(headingIds.map((id) => [id, newHeadings.get(id) ?? group.headings.get(id) ?? ""]));
    group.headings = headings;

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
        at.under = `${at.title} > ${headings.get(b.current_version_id)}`;
        continue;
      }
      targets.push({ id: b.id, pageId: b.page_id, source: sourceOf(`${b.current_version_id}\n${at.under}`), versionId: b.current_version_id, under: at.under });
    }
    return targets;
  }

  const isCurrent = (group, target) => group.vectors.get(target.id)?.source === target.source;

  async function save(group) {
    const rows = [...group.unsaved.values()];
    for (let i = 0; i < rows.length; i += SAVE_EVERY) {
      const batch = rows.slice(i, i + SAVE_EVERY);
      const { error } = await db.from("search_vectors").upsert(batch, { onConflict: "target_id" });
      if (error) throw new Error(`could not save vectors: ${error.message}`);
      for (const row of batch) if (group.unsaved.get(row.target_id) === row) group.unsaved.delete(row.target_id);
    }
  }

  // Makes missing vectors and deletes those of removed blocks. A vector counts
  // as soon as it's made. If saving fails, a later search saves it.
  async function fill(group, targets) {
    const missing = targets.filter((t) => !isCurrent(group, t) && !group.failed.has(t.source));
    let saveError = null;
    const trySave = () => save(group).catch((e) => (saveError = e));
    for (let i = 0; i < missing.length; i += SAVE_EVERY) {
      const batch = missing.slice(i, i + SAVE_EVERY);
      const texts = await textOf(batch.filter((t) => t.versionId).map((t) => t.versionId));
      for (const target of batch) {
        const body = target.versionId ? texts.get(target.versionId) : target.text;
        if (body === undefined) continue; // deleted meanwhile
        try {
          const vector = await embedder.embedText(target.versionId ? `${target.under}\n${body}` : body);
          group.vectors.set(target.id, { source: target.source, vector });
          group.unsaved.set(target.id, { target_id: target.id, page_id: target.pageId, organization_id: group.id, model: embedder.model, source: target.source, vector: pack(vector) });
        } catch (e) {
          group.failed.add(target.source);
          log(`skipped a text the model couldn't read (${target.id}): ${e?.message || e}`);
        }
        await letOthersRun();
      }
      if (!saveError) await trySave();
    }
    if (!saveError && group.unsaved.size) await trySave();

    const wanted = new Set(targets.map((t) => t.id));
    const gone = [...group.vectors.keys()].filter((id) => !wanted.has(id));
    for (let i = 0; i < gone.length && !saveError; i += IDS_PER_REQUEST) {
      const ids = gone.slice(i, i + IDS_PER_REQUEST);
      const { error } = await db.from("search_vectors").delete().eq("organization_id", group.id).in("target_id", ids);
      if (error) saveError = new Error(`could not delete old vectors: ${error.message}`);
      else for (const id of ids) {
        group.vectors.delete(id);
        group.unsaved.delete(id);
      }
    }
    if (saveError) log(`${saveError.message}. Trying again at the next search.`);
  }

  // Current blocks and pages that are about the same thing as any phrasing,
  // closest first. After waitMs it answers with what it has, and the rest is
  // done in the background. The caller reads each result again before showing
  // it, so a list of blocks that is a little old can't bring back old text.
  async function rank(groupId, phrasings) {
    const questions = phrasings.filter((p) => embedder.understands(p));
    if (questions.length === 0) return { ranked: [], status: "off" };
    const group = openGroup(groupId);
    let queries = null;
    let status = "catching_up";
    const work = (async () => {
      const refresh = currentTargets(group).then((targets) => (group.targets = targets));
      const [targets] = await Promise.all([
        refresh,
        loadVectors(group),
        Promise.all(questions.map((q) => embedder.embedQuery(q))).then((vectors) => (queries = vectors)),
      ]);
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
    const answered = status; // the work goes on, and may finish while this compares
    if (answered === "off" || !queries || !group.targets || !group.vectors) return { ranked: [], status: answered };

    const ranked = [];
    let compared = 0;
    for (const target of group.targets) {
      if (!isCurrent(group, target)) continue;
      const { vector } = group.vectors.get(target.id);
      let similarity = -1;
      for (const query of queries) {
        let sum = 0;
        for (let i = 0; i < vector.length; i++) sum += query[i] * vector[i];
        if (sum > similarity) similarity = sum;
      }
      if (similarity >= embedder.minSimilarity) ranked.push({ id: target.id, pageId: target.pageId, similarity });
      if (++compared % COMPARE_AT_ONCE === 0) await letOthersRun();
    }
    return { ranked: ranked.sort((a, b) => b.similarity - a.similarity), status: answered };
  }

  return { rank };
}
