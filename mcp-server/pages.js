// Pages: the team wiki.
//
// A page is an ordered list of blocks (heading, text, decision, question).
// Headings split a page into sections. Every block keeps every version, with
// author, tool and reason, so any change can be shown next to what it
// replaced and undone.
//
// The calling AI does the thinking and sends small typed edits; this file
// only validates and stores them. No LLM is called anywhere here.
//
// How an AI uses it, like a person using a book:
//   1. Find:  the contents list (each page's name and one line about it),
//             then one page, then only the section it needs. Search (words
//             and meaning, see meaning-search.js) is the backup. Only
//             current text is ever returned; replaced versions stay in
//             history unless asked for.
//   2. Write: reading a page hands out a read receipt; editing needs it.
//             Every change to an existing block names the version it was
//             based on, and an edit based on an old version is refused.
//             Changes touch one section per call. Any change can be undone.
//   3. Trust: a decision shows who wrote it, who confirmed it and when, and
//             what it replaced. A confirmation belongs to one version, so
//             any rewrite (by an AI or anyone) makes it unconfirmed again.
//             Decisions nobody has written or confirmed in 60 days are
//             flagged.
//
// Schema: notecrate/supabase/migrations/20261225000000_init.sql. The web app
// (notecrate/src/lib/pages.ts) reads the same tables and must agree on
// BLOCK_KINDS, STALE_DAYS, the alias encoding and the trust rule.

import { createHmac, hkdfSync, timingSafeEqual } from "crypto";

export const BLOCK_KINDS = ["heading", "text", "decision", "question"];
export const STALE_DAYS = 60;
export const NEW_PAGE_LOOKBACK_DAYS = 7;
export const MAX_EDITS_PER_CALL = 12;
export const READ_RECEIPT_TTL_MS = 2 * 60 * 60 * 1000;
// Must match APPROVAL_TTL_MS in notecrate/src/lib/pages.ts.
export const APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;
const POSITION_GAP = 1024;
// A page shorter than this comes back whole; longer pages come back as an
// outline and are read one section at a time.
const WHOLE_PAGE_CHAR_LIMIT = 6000;
const PREVIEW_CHARS = 160;
const SEARCH_LIMIT = 8;

const DAY_MS = 24 * 60 * 60 * 1000;

// ─── Pure helpers (unit tested) ────────────────────────────────────────────────

export function encodeAliases(aliases) {
  const clean = [...new Set((aliases ?? []).map((a) => String(a).trim()).filter(Boolean))].slice(0, 12);
  return JSON.stringify(clean);
}

export function decodeAliases(plain) {
  if (!plain) return [];
  try {
    const parsed = JSON.parse(plain);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function shortDate(iso) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function displayName(user) {
  if (!user) return "someone";
  return user.name || user.email || "someone";
}

function preview(text, n = PREVIEW_CHARS) {
  const one = String(text).replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 3) + "..." : one;
}

// Position for a new block placed after `afterIndex` in an ordered list of
// positions (-1 = top, positions.length - 1 or undefined = end).
export function positionAfter(positions, afterIndex) {
  if (positions.length === 0) return POSITION_GAP;
  if (afterIndex === undefined || afterIndex >= positions.length - 1) return positions[positions.length - 1] + POSITION_GAP;
  if (afterIndex < 0) return positions[0] - POSITION_GAP;
  return (positions[afterIndex] + positions[afterIndex + 1]) / 2;
}

// Trust for one block. A confirmation counts only for the version it was
// given to: confirming version 3 says nothing about version 4. "Fresh at" is
// the later of when this version was written and when it was confirmed, and
// a decision is stale when that is more than STALE_DAYS ago.
export function trustOf(block, now = Date.now()) {
  const confirmed = !!block.confirmedAt && block.confirmedVersion === block.version;
  const freshAt = confirmed && block.confirmedAt > block.versionCreatedAt ? block.confirmedAt : block.versionCreatedAt;
  const ageDays = Math.floor((now - new Date(freshAt).getTime()) / DAY_MS);
  return {
    confirmed,
    confirmedAt: confirmed ? block.confirmedAt : null,
    confirmedByName: confirmed ? block.confirmedByName ?? null : null,
    freshAt,
    stale: block.kind === "decision" && now - new Date(freshAt).getTime() > STALE_DAYS * DAY_MS,
    ageDays,
  };
}

export function isStale(block, now = Date.now()) {
  return trustOf(block, now).stale;
}

// Splits an ordered block list into sections. A section starts at a heading
// (or at the top of the page, before any heading) and runs to the next
// heading. Each block gets the key of its section: the heading's block id,
// or "top".
export function sectionsOf(blocks) {
  const sections = [];
  let current = { key: "top", heading: null, blocks: [] };
  for (const b of blocks) {
    if (b.kind === "heading") {
      if (current.heading || current.blocks.length) sections.push(current);
      current = { key: b.id, heading: b, blocks: [] };
    } else {
      current.blocks.push(b);
    }
  }
  if (current.heading || current.blocks.length) sections.push(current);
  return sections;
}

export function sectionKeyMap(blocks) {
  const map = new Map();
  for (const s of sectionsOf(blocks)) {
    if (s.heading) map.set(s.heading.id, s.key);
    for (const b of s.blocks) map.set(b.id, s.key);
  }
  return map;
}

// Finds one section by heading text (exact, then unique partial) or by the
// heading's block id.
export function matchSection(blocks, ref) {
  const sections = sectionsOf(blocks).filter((s) => s.heading);
  const needle = String(ref ?? "").trim().toLowerCase();
  if (!needle) return { status: "none" };
  const byId = sections.find((s) => s.key === ref);
  if (byId) return { status: "ok", section: byId };
  const exact = sections.filter((s) => s.heading.body.toLowerCase() === needle);
  if (exact.length === 1) return { status: "ok", section: exact[0] };
  const partial = sections.filter((s) => s.heading.body.toLowerCase().includes(needle));
  if (partial.length === 1) return { status: "ok", section: partial[0] };
  return { status: partial.length > 1 ? "ambiguous" : "none", matches: partial };
}

// Finds one page by id, exact title/alias, or a unique partial title match.
export function matchPage(pages, ref) {
  const needle = String(ref ?? "").trim().toLowerCase();
  if (!needle) return { status: "none" };
  const byId = pages.find((p) => p.id === ref);
  if (byId) return { status: "ok", page: byId };
  const exact = pages.filter(
    (p) => p.title.toLowerCase() === needle || p.aliases.some((a) => a.toLowerCase() === needle)
  );
  if (exact.length === 1) return { status: "ok", page: exact[0] };
  const partial = pages.filter(
    (p) => p.title.toLowerCase().includes(needle) || p.aliases.some((a) => a.toLowerCase().includes(needle))
  );
  if (partial.length === 1) return { status: "ok", page: partial[0] };
  return { status: partial.length > 1 || exact.length > 1 ? "ambiguous" : "none", matches: partial.length ? partial : exact };
}

// ─── Read receipts ────────────────────────────────────────────────────────────
// read_page (and a page hit in search) hands out a receipt; edit_page needs a
// valid one for the same user and page, issued in the last two hours. It is
// signed, so it can't be made up, and it needs no table. Together with the
// per-block version check it means an AI can only edit what it has read, and
// only the wording it actually saw.

export function receiptKeyFrom(rawBase64Key) {
  if (!rawBase64Key) throw new Error("CONTENT_ENCRYPTION_KEY is not set");
  return Buffer.from(hkdfSync("sha256", Buffer.from(rawBase64Key, "base64"), Buffer.alloc(0), "notecrate-read-receipt-v1", 32));
}

function receiptSig(key, userId, pageId, issuedAt) {
  return createHmac("sha256", key).update(`${userId}:${pageId}:${issuedAt}`).digest("base64url").slice(0, 22);
}

export function makeReceipt(key, userId, pageId, now = Date.now()) {
  const issuedAt = now.toString(36);
  return `${issuedAt}.${receiptSig(key, userId, pageId, issuedAt)}`;
}

export function checkReceipt(key, receipt, userId, pageId, now = Date.now()) {
  const [issuedAt, sig] = String(receipt ?? "").split(".");
  if (!issuedAt || !sig) return "missing";
  const expected = receiptSig(key, userId, pageId, issuedAt);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "invalid";
  const age = now - parseInt(issuedAt, 36);
  if (!(age >= 0) || age > READ_RECEIPT_TTL_MS) return "expired";
  return "ok";
}

// ─── Edit validation ──────────────────────────────────────────────────────────

// Checks every op before anything is written, so a call either applies fully
// or not at all. `blocks` are the page's current blocks, in order.
export function validateOps(ops, blocks, userId) {
  const problems = [];
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const sectionOf = sectionKeyMap(blocks);
  const changedSections = new Set();
  const removedInCall = new Set();
  if (!Array.isArray(ops) || ops.length === 0) problems.push("No edits were given.");
  if (Array.isArray(ops) && ops.length > MAX_EDITS_PER_CALL) {
    problems.push(`${ops.length} edits in one call. Send at most ${MAX_EDITS_PER_CALL}, and change one section at a time.`);
  }
  (ops ?? []).forEach((op, i) => {
    const n = `Edit ${i + 1} (${op?.op ?? "?"})`;
    if (!op || !["add", "replace", "remove", "confirm"].includes(op.op)) {
      problems.push(`${n}: op must be add, replace, remove or confirm.`);
      return;
    }
    if ((op.op === "add" || op.op === "replace") && !String(op.text ?? "").trim()) {
      problems.push(`${n}: text is empty.`);
    }
    if (op.kind !== undefined && !BLOCK_KINDS.includes(op.kind)) {
      problems.push(`${n}: kind must be one of ${BLOCK_KINDS.join(", ")}.`);
    }
    if (op.op === "add") {
      if (op.after_block_id && op.after_block_id !== "top" && !byId.has(op.after_block_id)) {
        problems.push(`${n}: after_block_id ${op.after_block_id} is not a block on this page.`);
      }
      return;
    }
    const block = byId.get(op.block_id);
    if (block && removedInCall.has(block.id)) {
      problems.push(`${n}: block ${block.id} is removed by an earlier edit in this same call.`);
      return;
    }
    if (!block) {
      problems.push(`${n}: block_id ${op.block_id ?? "(missing)"} is not a current block on this page. Call read_page to get fresh ids.`);
      return;
    }
    if (op.version === undefined || op.version === null) {
      problems.push(`${n}: give the version of block ${block.id} you read (it is v${block.version} now). Call read_page if you haven't.`);
      return;
    }
    if (Number(op.version) !== block.version) {
      problems.push(
        `${n}: block ${block.id} changed since you read it: you saw version ${op.version}, it is version ${block.version} now ` +
          `(${block.authorName}, ${shortDate(block.versionCreatedAt)}: "${preview(block.body, 120)}"). ` +
          "Read the page again, check the change with the user if it matters, then edit the current version."
      );
      return;
    }
    if (op.op === "remove") removedInCall.add(block.id);
    if (op.op !== "confirm") changedSections.add(sectionOf.get(block.id) ?? "top");
    if ((op.op === "replace" || op.op === "remove") && block.kind === "decision" && block.authorUserId && block.authorUserId !== userId && !op.team_agreed) {
      problems.push(
        `${n}: this changes ${block.authorName}'s decision from ${shortDate(block.versionCreatedAt)} ("${preview(block.body, 120)}"). ` +
          "Ask the user in plain words whether the team agreed to this change. If yes, retry with team_agreed: true and a short reason in their words. " +
          "If not, add it as a question block instead."
      );
    }
  });
  if (changedSections.size > 1) {
    problems.push(
      "These edits change blocks in more than one section. Change one section per call: send the edits for one section, then the next."
    );
  }
  return problems;
}

// ─── What the user is asked to approve ────────────────────────────────────────

// The exact change, in plain words, for the person who has to say yes.
export function describeEdits(ops, blocks) {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return ops
    .map((op) => {
      const block = byId.get(op.block_id);
      const by = block ? ` (${block.authorName}, ${shortDate(block.versionCreatedAt)})` : "";
      const kind = op.kind ?? block?.kind ?? "text";
      const lines = [];
      if (op.op === "add") lines.push(`Add ${kind}:`, String(op.text).trim());
      if (op.op === "replace") {
        lines.push(`Change ${block.kind}${by}${kind === block.kind ? "" : ` into ${kind}`}`, `Before: ${block.body}`, `After: ${String(op.text).trim()}`);
      }
      if (op.op === "remove") lines.push(`Remove ${block.kind}${by}:`, block.body);
      if (op.op === "confirm") lines.push(`Confirm this ${block.kind} is still true${by}:`, block.body);
      if (op.team_agreed) lines.push("Your AI says the team agreed to this.");
      if (op.reason) lines.push(`Reason: ${op.reason}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

// Which version an undo brings back: the one asked for, else the one before
// the current version.
export function restoreTarget(versions, toVersion) {
  const latest = versions[0];
  return toVersion
    ? versions.find((v) => v.version === toVersion)
    : versions.find((v) => v.version < latest.version && v.change !== "removed");
}

// ─── Formatting for the calling AI ────────────────────────────────────────────

function blockLabel(block, { lastReadAt, userId, previous, now }) {
  const t = trustOf(block, now);
  const parts = [];
  if (block.kind === "decision") parts.push("DECISION");
  else if (block.kind === "question") parts.push("OPEN QUESTION");
  parts.push(`v${block.version}`);
  parts.push(`written by ${block.authorName}, ${shortDate(block.versionCreatedAt)}${block.source ? ` via ${block.source}` : ""}`);
  if (block.kind === "decision") {
    parts.push(t.confirmed ? `confirmed by ${t.confirmedByName ?? "a teammate"}, ${shortDate(t.confirmedAt)}` : "NOT CONFIRMED by anyone since it was written");
    if (t.stale) parts.push(`STALE: not written or confirmed in ${t.ageDays} days, ask the user if it's still true`);
  }
  if (lastReadAt && new Date(block.updatedAt) > new Date(lastReadAt) && block.authorUserId !== userId) parts.push("CHANGED since you last read this page");
  const lines = [parts.join(" | ")];
  if (previous) {
    lines.push(`(replaces v${previous.version} by ${previous.authorName}, ${shortDate(previous.createdAt)}: "${preview(previous.body, 200)}")`);
  }
  return lines.join("\n");
}

function formatBlocks(blocks, ctx) {
  const lines = [];
  for (const b of blocks) {
    if (b.kind === "heading") {
      lines.push(`[block ${b.id} v${b.version}] ## ${b.body}`, "");
      continue;
    }
    lines.push(`[block ${b.id}] ${blockLabel(b, { ...ctx, previous: ctx.previous?.get(b.id) ?? null })}`, b.body, "");
  }
  return lines;
}

// One page for the AI. A short page comes back whole. A long page comes back
// as an outline (sections with their size and the decisions in them), unless
// a section is asked for, which comes back whole with the outline of the rest.
export function formatPage(page, blocks, { lastReadAt = null, userId = null, receipt = null, section = null, full = false, previous = null, now = Date.now() } = {}) {
  const sections = sectionsOf(blocks);
  const total = blocks.reduce((n, b) => n + b.body.length, 0);
  const ctx = { lastReadAt, userId, previous, now };
  const lines = [`# ${page.title}`, `page_id: ${page.id}`];
  if (page.summary) lines.push(`About: ${page.summary}`);
  if (page.aliases.length) lines.push(`Also called: ${page.aliases.join(", ")}`);
  lines.push(`Updated ${shortDate(page.updatedAt)}. ${blocks.length} block${blocks.length === 1 ? "" : "s"} in ${sections.length} section${sections.length === 1 ? "" : "s"}.`);
  if (receipt) lines.push(`read_receipt: ${receipt}  (pass this to edit_page for this page; valid 2 hours)`);
  lines.push("");

  if (blocks.length === 0) {
    lines.push("(This page is empty. Use edit_page with add to write its first blocks.)");
    return lines.join("\n");
  }

  if (section) {
    const match = matchSection(blocks, section);
    if (match.status !== "ok") {
      const names = sections.filter((s) => s.heading).map((s) => `"${s.heading.body}"`);
      lines.push(
        match.status === "ambiguous"
          ? `"${section}" matches more than one section: ${match.matches.map((s) => `"${s.heading.body}"`).join(", ")}. Use the exact heading.`
          : `No section called "${section}". Sections: ${names.join(", ") || "none (the page has no headings)"}.`
      );
      return lines.join("\n");
    }
    lines.push(...formatBlocks([match.section.heading, ...match.section.blocks], ctx));
    const others = sections.filter((s) => s.key !== match.section.key);
    if (others.length) {
      lines.push("Other sections on this page:");
      for (const s of others) lines.push(`- ${s.heading ? s.heading.body : "(top of page)"} (${s.blocks.length} block${s.blocks.length === 1 ? "" : "s"})`);
    }
    return lines.join("\n");
  }

  if (full || total <= WHOLE_PAGE_CHAR_LIMIT) {
    lines.push(...formatBlocks(blocks, ctx));
    return lines.join("\n");
  }

  lines.push("Long page, so here is its outline. Read only the section you need with read_page and section: \"<heading>\".", "");
  for (const s of sections) {
    const title = s.heading ? s.heading.body : "(top of page)";
    lines.push(`## ${title}  (${s.blocks.length} block${s.blocks.length === 1 ? "" : "s"})`);
    for (const b of s.blocks.filter((x) => x.kind === "decision" || x.kind === "question")) {
      const t = trustOf(b, now);
      const flag = b.kind === "question" ? "open question" : t.stale ? "decision, STALE" : t.confirmed ? "decision" : "decision, not confirmed";
      lines.push(`  - ${flag}: ${preview(b.body, 110)}`);
    }
  }
  return lines.join("\n");
}

// The contents list: every page's name and one line about it. This is how an
// AI finds the right page, the way a person scans a book's contents.
export function formatContents(pages, counts) {
  if (pages.length === 0) return "This group has no pages yet.";
  return pages
    .map((p) => {
      const n = counts.get(p.id) ?? 0;
      const about = p.summary ? ` ${p.summary}` : " (no one-line summary yet: add one with edit_page summary)";
      const aka = p.aliases.length ? ` Also called: ${p.aliases.join(", ")}.` : "";
      return `- ${p.title}:${about}${aka} [${n} block${n === 1 ? "" : "s"}, updated ${shortDate(p.updatedAt)}, page_id ${p.id}]`;
    })
    .join("\n");
}

export function formatSearch(query, { hits, meaningStatus }) {
  const catchingUp = "Meaning search is still catching up on this group's text, so something may be missing. Search again in a minute if this doesn't answer it.";
  if (hits.length === 0) {
    const tip = meaningStatus === "off" ? "Search matches exact words, so try other words or synonyms in phrasings" : "Try other words";
    return `No current text matches "${query}". ${tip}, or open the most likely page from the contents list.${meaningStatus === "catching_up" ? ` ${catchingUp}` : ""}`;
  }
  const lines = [`Current text matching "${query}", best first (replaced versions are not searched):`, ""];
  for (const h of hits) {
    if (!h.block) {
      lines.push(`- ${h.pageTitle} (whole page)${h.page.summary ? `: ${h.page.summary}` : ""}`, `  read it: read_page page "${h.pageTitle}"`);
      continue;
    }
    const t = trustOf(h.block);
    const kind = h.block.kind === "decision" ? (t.confirmed ? "decision" : "decision, not confirmed") : h.block.kind;
    lines.push(
      `- ${h.pageTitle}${h.sectionTitle ? ` > ${h.sectionTitle}` : ""} (${kind}, ${h.block.authorName}, ${shortDate(h.block.versionCreatedAt)}): ${preview(h.block.body, 220)}`,
      `  read it: read_page page "${h.pageTitle}"${h.sectionTitle ? ` section "${h.sectionTitle}"` : ""}`
    );
  }
  if (meaningStatus === "catching_up") lines.push("", catchingUp);
  return lines.join("\n");
}

// ─── Ranking ──────────────────────────────────────────────────────────────────

// One list from two, by reciprocal rank fusion. Word scores and similarities
// can't be added up, so each result counts by its place in each list:
// 1 / (60 + place). Equal word scores share a place.
//
// The top 3 of each list always stay in. Otherwise blocks that are weak in both
// lists push out one that is excellent in one: the only block with an order
// number, or the only one that answers a question in other words.
const RANK_CONSTANT = 60;
const ALWAYS_KEPT = 3;
function combineRankings(byWord, byMeaning, limit) {
  const combined = new Map();
  const add = (r, place) => {
    const entry = combined.get(r.id) ?? { id: r.id, pageId: r.pageId, score: 0 };
    entry.score += 1 / (RANK_CONSTANT + place);
    combined.set(r.id, entry);
  };
  let place = 0;
  byWord.forEach((r, i) => {
    if (i === 0 || r.score < byWord[i - 1].score) place = i + 1;
    add(r, place);
  });
  byMeaning.forEach((r, i) => add(r, i + 1));
  const bestFirst = (a, b) => b.score - a.score;
  const kept = new Set([...byWord.slice(0, ALWAYS_KEPT), ...byMeaning.slice(0, ALWAYS_KEPT)].map((r) => r.id));
  const ranked = [...combined.values()].sort(bestFirst);
  const rest = ranked.filter((r) => !kept.has(r.id)).slice(0, limit - kept.size);
  return [...ranked.filter((r) => kept.has(r.id)), ...rest].sort(bestFirst);
}

// ─── Data access ──────────────────────────────────────────────────────────────

export class VersionConflictError extends Error {}

// Supabase returns at most 1000 rows per request, so this asks until there
// are no more. `query` builds the same query afresh for each request, and must
// select `key`, a unique column. Each request starts after the last row seen,
// so rows that come or go meanwhile don't make it skip or repeat others.
const ROWS_PER_REQUEST = 1000;
export async function allRows(query, key = "id") {
  const rows = [];
  for (;;) {
    const next = rows.length ? query().gt(key, rows[rows.length - 1][key]) : query();
    const { data, error } = await next.order(key).limit(ROWS_PER_REQUEST);
    if (error) throw new Error(`could not load everything to search: ${error.message}`);
    rows.push(...data);
    if (data.length < ROWS_PER_REQUEST) return rows;
  }
}

export function createPagesStore({ db, encrypt, decrypt, contributionTokens, queryTokens, meaningSearch = null }) {
  function mapPage(row) {
    const orgId = row.organization_id ?? row.group_id;
    return {
      id: row.id,
      groupId: orgId,
      organizationId: orgId,
      title: decrypt(row.title),
      summary: row.summary ? decrypt(row.summary) : null,
      aliases: decodeAliases(decrypt(row.aliases || "")),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  const PAGE_SELECT = "id, organization_id, title, summary, aliases, created_at, updated_at";

  function pageTokens(orgId, title, aliases, summary) {
    return contributionTokens(orgId, `${title} ${aliases.join(" ")}`, summary ?? "");
  }

  async function authorsById(ids) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const { data } = await db.from("users").select("id, name, email").in("id", unique);
    return new Map((data ?? []).map((u) => [u.id, u]));
  }

  async function listPages(organizationId) {
    const { data, error } = await db
      .from("pages")
      .select(PAGE_SELECT)
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false });
    if (error) throw new Error(`could not list pages: ${error.message}`);
    const pages = (data ?? []).map(mapPage);
    const { data: blockRows } = await db.from("page_blocks").select("page_id").eq("organization_id", organizationId).is("removed_at", null);
    const counts = new Map();
    for (const r of blockRows ?? []) counts.set(r.page_id, (counts.get(r.page_id) ?? 0) + 1);
    return { pages, counts };
  }

  async function getPage(pageId) {
    const { data, error } = await db.from("pages").select(PAGE_SELECT).eq("id", pageId).maybeSingle();
    if (error) throw new Error(`could not load page: ${error.message}`);
    return data ? mapPage(data) : null;
  }

  const BLOCK_SELECT =
    "id, page_id, position, removed_at, confirmed_at, confirmed_by, confirmed_version, updated_at, created_at, " +
    "current:page_block_versions!page_blocks_current_version_fk(id, version, kind, body, reason, change, author_user_id, source, created_at)";

  async function mapBlocks(rows) {
    const people = await authorsById(rows.flatMap((r) => [r.current?.author_user_id, r.confirmed_by]));
    return rows
      .filter((r) => r.current)
      .map((r) => ({
        id: r.id,
        pageId: r.page_id,
        position: r.position,
        removedAt: r.removed_at,
        confirmedAt: r.confirmed_at,
        confirmedVersion: r.confirmed_version,
        confirmedByName: r.confirmed_by ? displayName(people.get(r.confirmed_by)) : null,
        updatedAt: r.updated_at,
        versionId: r.current.id,
        version: r.current.version,
        kind: r.current.kind,
        body: decrypt(r.current.body),
        reason: r.current.reason ? decrypt(r.current.reason) : null,
        change: r.current.change,
        authorUserId: r.current.author_user_id,
        authorName: displayName(people.get(r.current.author_user_id)),
        source: r.current.source,
        versionCreatedAt: r.current.created_at,
      }));
  }

  async function getBlocks(pageId) {
    const { data, error } = await db
      .from("page_blocks")
      .select(BLOCK_SELECT)
      .eq("page_id", pageId)
      .is("removed_at", null)
      .order("position", { ascending: true });
    if (error) throw new Error(`could not load blocks: ${error.message}`);
    return mapBlocks(data ?? []);
  }

  // The version each decision replaced, so a reader sees what it changed.
  async function previousVersions(blocks) {
    const edited = blocks.filter((b) => b.kind === "decision" && b.version > 1);
    const out = new Map();
    if (!edited.length) return out;
    const { data } = await db
      .from("page_block_versions")
      .select("block_id, version, body, author_user_id, created_at")
      .in("block_id", edited.map((b) => b.id));
    const people = await authorsById((data ?? []).map((v) => v.author_user_id));
    for (const b of edited) {
      const prev = (data ?? []).find((v) => v.block_id === b.id && v.version === b.version - 1);
      if (prev) out.set(b.id, { version: prev.version, body: decrypt(prev.body), authorName: displayName(people.get(prev.author_user_id)), createdAt: prev.created_at });
    }
    return out;
  }

  async function getLastReads(userId, pageIds, channel) {
    if (!pageIds.length) return new Map();
    const { data } = await db
      .from("page_reads")
      .select("page_id, last_read_at")
      .eq("user_id", userId)
      .eq("channel", channel)
      .in("page_id", pageIds);
    return new Map((data ?? []).map((r) => [r.page_id, r.last_read_at]));
  }

  async function markRead(userId, pageId, channel) {
    await db
      .from("page_reads")
      .upsert({ user_id: userId, page_id: pageId, channel, last_read_at: new Date().toISOString() }, { onConflict: "user_id,page_id,channel" });
  }

  async function createPage({ groupId, organizationId, userId, source, title, aliases, summary }) {
    const orgId = organizationId ?? groupId;
    const cleanTitle = String(title).trim().slice(0, 120);
    const aliasPlain = encodeAliases(aliases);
    const cleanSummary = summary ? String(summary).trim().slice(0, 200) : null;
    const { data, error } = await db
      .from("pages")
      .insert({
        organization_id: orgId,
        title: encrypt(cleanTitle),
        aliases: encrypt(aliasPlain),
        summary: cleanSummary ? encrypt(cleanSummary) : null,
        search_tokens: pageTokens(orgId, cleanTitle, decodeAliases(aliasPlain), cleanSummary),
        created_by_user_id: userId,
        changed_by_user_id: userId,
        changed_via: source,
      })
      .select(PAGE_SELECT)
      .single();
    if (error) throw new Error(`could not create page: ${error.message}`);
    return mapPage(data);
  }

  // The database keeps the old summary (page_versions).
  async function setSummary({ page, summary, userId, source }) {
    const clean = String(summary).trim().slice(0, 200);
    const orgId = page.organizationId ?? page.groupId;
    const { error } = await db
      .from("pages")
      .update({
        summary: encrypt(clean),
        search_tokens: pageTokens(orgId, page.title, page.aliases, clean),
        changed_by_user_id: userId,
        changed_via: source,
      })
      .eq("id", page.id);
    if (error) throw new Error(`could not update the summary: ${error.message}`);
    return clean;
  }

  // Unique (block_id, version) in the schema makes two writers racing for the
  // same next version fail cleanly instead of overwriting each other.
  async function writeVersion({ block, organizationId, version, kind, body, reason, change, userId, source }) {
    const { data, error } = await db
      .from("page_block_versions")
      .insert({
        block_id: block,
        organization_id: organizationId,
        version,
        kind,
        body: encrypt(body),
        reason: reason ? encrypt(reason) : null,
        change,
        author_user_id: userId,
        source,
      })
      .select("id")
      .single();
    if (error?.code === "23505") throw new VersionConflictError(`block ${block} was changed by someone else at the same moment`);
    if (error) throw new Error(`could not save block version: ${error.message}`);
    return data.id;
  }

  // Applies already-validated ops in order. Returns a one-line summary per op.
  // Writing never confirms anything: a new version is unconfirmed until a
  // person confirms it.
  async function applyOps({ page, blocks, ops, userId, source }) {
    const now = new Date().toISOString();
    const order = [...blocks];
    const done = [];
    const orgId = page.organizationId ?? page.groupId;
    for (const op of ops) {
      if (op.op === "add") {
        const kind = op.kind ?? "text";
        const body = String(op.text).trim();
        const afterIndex =
          op.after_block_id === "top" ? -1 : op.after_block_id ? order.findIndex((b) => b.id === op.after_block_id) : undefined;
        const position = positionAfter(order.map((b) => b.position), afterIndex);
        const { data: row, error } = await db
          .from("page_blocks")
          .insert({
            page_id: page.id,
            organization_id: orgId,
            position,
            search_tokens: contributionTokens(orgId, "", body),
            confirmed_at: null,
            confirmed_by: null,
            confirmed_version: null,
          })
          .select("id")
          .single();
        if (error) throw new Error(`could not add block: ${error.message}`);
        const versionId = await writeVersion({ block: row.id, organizationId: orgId, version: 1, kind, body, reason: op.reason, change: "created", userId, source });
        await db.from("page_blocks").update({ current_version_id: versionId }).eq("id", row.id);
        const added = { id: row.id, position, kind, body, version: 1 };
        const insertAt = afterIndex === undefined ? order.length : afterIndex + 1;
        order.splice(insertAt, 0, added);
        order.sort((a, b) => a.position - b.position);
        done.push(`added ${kind} block ${row.id} (v1, not confirmed yet)`);
        continue;
      }

      const block = order.find((b) => b.id === op.block_id);
      if (op.op === "confirm") {
        const { error } = await db
          .from("page_blocks")
          .update({ confirmed_at: now, confirmed_by: userId, confirmed_version: block.version })
          .eq("id", block.id)
          .eq("current_version_id", block.versionId);
        if (error) throw new Error(`could not confirm block: ${error.message}`);
        done.push(`confirmed block ${block.id} v${block.version} as still true`);
        continue;
      }

      const kind = op.kind ?? block.kind;
      const body = op.op === "replace" ? String(op.text).trim() : block.body;
      const nextVersion = block.version + 1;
      const versionId = await writeVersion({
        block: block.id,
        organizationId: orgId,
        version: nextVersion,
        kind,
        body,
        reason: op.reason,
        change: op.op === "replace" ? "edited" : "removed",
        userId,
        source,
      });
      const update =
        op.op === "replace"
          ? { current_version_id: versionId, search_tokens: contributionTokens(orgId, "", body), updated_at: now }
          : { current_version_id: versionId, removed_at: now, updated_at: now };
      const { error } = await db.from("page_blocks").update(update).eq("id", block.id);
      if (error) throw new Error(`could not update block: ${error.message}`);
      block.version = nextVersion;
      block.versionId = versionId;
      block.body = body;
      block.kind = kind;
      if (op.op === "remove") order.splice(order.indexOf(block), 1);
      done.push(
        op.op === "replace"
          ? `replaced block ${block.id} (now v${nextVersion}, not confirmed yet; v${nextVersion - 1} kept in history)`
          : `removed block ${block.id} (kept in history; undo with restore_block)`
      );
    }
    await db.from("pages").update({ updated_at: now }).eq("id", page.id);
    return done;
  }

  async function blockHistory(blockId) {
    const { data: block } = await db
      .from("page_blocks")
      .select("id, page_id, organization_id, removed_at, current_version_id, confirmed_at, confirmed_by, confirmed_version")
      .eq("id", blockId)
      .maybeSingle();
    if (!block) return null;
    const { data, error } = await db
      .from("page_block_versions")
      .select("id, version, kind, body, reason, change, author_user_id, source, created_at")
      .eq("block_id", blockId)
      .order("version", { ascending: false });
    if (error) throw new Error(`could not load history: ${error.message}`);
    const people = await authorsById([...(data ?? []).map((v) => v.author_user_id), block.confirmed_by]);
    return {
      block: { ...block, confirmedByName: block.confirmed_by ? displayName(people.get(block.confirmed_by)) : null },
      versions: (data ?? []).map((v) => ({
        ...v,
        body: decrypt(v.body),
        reason: v.reason ? decrypt(v.reason) : null,
        authorName: displayName(people.get(v.author_user_id)),
      })),
    };
  }

  // Every name and summary a page has had, newest first.
  async function pageHistory(pageId) {
    const { data, error } = await db
      .from("page_versions")
      .select("title, aliases, summary, author_user_id, source, created_at")
      .eq("page_id", pageId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(`could not load history: ${error.message}`);
    const people = await authorsById((data ?? []).map((v) => v.author_user_id));
    return (data ?? []).map((v) => ({
      title: decrypt(v.title),
      aliases: decodeAliases(decrypt(v.aliases)),
      summary: v.summary ? decrypt(v.summary) : null,
      authorName: displayName(people.get(v.author_user_id)),
      source: v.source,
      createdAt: v.created_at,
    }));
  }

  // Holds a change until its user approves it in the web app.
  async function requestApproval({ userId, client, tool, args, preview }) {
    await db.from("write_approvals").delete().eq("user_id", userId).lt("created_at", new Date(Date.now() - APPROVAL_TTL_MS).toISOString());
    const { data, error } = await db
      .from("write_approvals")
      .insert({ user_id: userId, client, request: encrypt(JSON.stringify({ tool, args })), preview: encrypt(preview) })
      .select("id")
      .single();
    if (error) throw new Error(`could not ask for approval: ${error.message}`);
    return data.id;
  }

  // Takes an approved change out, once. Null unless this user approved it.
  async function takeApproved(id, userId) {
    const { data, error } = await db
      .from("write_approvals")
      .delete()
      .eq("id", id)
      .eq("user_id", userId)
      .not("approved_at", "is", null)
      .gt("created_at", new Date(Date.now() - APPROVAL_TTL_MS).toISOString())
      .select("request")
      .maybeSingle();
    if (error) throw new Error(`could not check the approval: ${error.message}`);
    return data ? JSON.parse(decrypt(data.request)) : null;
  }

  // Undo: puts an earlier version's text back as a new version (and brings a
  // removed block back). Nothing is deleted. `expectedVersion` is the version
  // the caller saw, so an undo can't silently undo someone else's newer edit.
  async function restoreBlock({ history, toVersion, expectedVersion, userId, source, reason }) {
    const latest = history.versions[0];
    if (latest.version !== expectedVersion) {
      throw new VersionConflictError(`block ${history.block.id} is at version ${latest.version} now, not ${expectedVersion}`);
    }
    const target = restoreTarget(history.versions, toVersion);
    if (!target) throw new Error(toVersion ? `block ${history.block.id} has no version ${toVersion}` : "there is no earlier version to restore");
    const now = new Date().toISOString();
    const orgId = history.block.organization_id;
    const nextVersion = latest.version + 1;
    const versionId = await writeVersion({
      block: history.block.id,
      organizationId: orgId,
      version: nextVersion,
      kind: target.kind,
      body: target.body,
      reason: reason || `Restored version ${target.version}`,
      change: "restored",
      userId,
      source,
    });
    const { error } = await db
      .from("page_blocks")
      .update({ current_version_id: versionId, removed_at: null, search_tokens: contributionTokens(orgId, "", target.body), updated_at: now })
      .eq("id", history.block.id);
    if (error) throw new Error(`could not restore block: ${error.message}`);
    await db.from("pages").update({ updated_at: now }).eq("id", history.block.page_id);
    return { restoredFrom: target.version, newVersion: nextVersion, wasRemoved: !!history.block.removed_at };
  }

  // Every current block and page whose words overlap the query, best first.
  // Rare words count for more. A block also gets half its page's score, so a
  // match on a page about the subject beats the same match elsewhere.
  async function wordSearch(organizationId, phrasings) {
    const tokens = queryTokens(organizationId, phrasings);
    if (!tokens.length) return [];
    const [pageRows, blockRows] = await Promise.all([
      allRows(() => db.from("pages").select("id, search_tokens").eq("organization_id", organizationId).overlaps("search_tokens", tokens)),
      allRows(() =>
        db
          .from("page_blocks")
          .select("id, page_id, search_tokens, current:page_block_versions!page_blocks_current_version_fk(kind)")
          .eq("organization_id", organizationId)
          .is("removed_at", null)
          .overlaps("search_tokens", tokens)
      ),
    ]);
    // A word few results have, like an order number, says more than one most have.
    const uses = new Map(tokens.map((t) => [t, 0]));
    for (const row of [...pageRows, ...blockRows]) for (const t of row.search_tokens) if (uses.has(t)) uses.set(t, uses.get(t) + 1);
    const weight = (t) => Math.log(1 + (pageRows.length + blockRows.length) / uses.get(t));
    // Always added up in the same order, so equal matches get exactly equal scores.
    const score = (rowTokens) => {
      const has = new Set(rowTokens);
      return tokens.reduce((sum, t) => (has.has(t) ? sum + weight(t) : sum), 0);
    };
    const pageScore = new Map(pageRows.map((p) => [p.id, score(p.search_tokens)]));
    return [
      ...pageRows.map((p) => ({ id: p.id, pageId: p.id, score: pageScore.get(p.id) })),
      ...blockRows
        .filter((b) => b.current && b.current.kind !== "heading")
        .map((b) => ({ id: b.id, pageId: b.page_id, score: score(b.search_tokens) + (pageScore.get(b.page_id) ?? 0) * 0.5 })),
    ].sort((a, b) => b.score - a.score);
  }

  // Word search and meaning search over current text only, in one list. A
  // result is a block, or a whole page when its title, other names or summary
  // match. `meaningStatus` says how much meaning search took part: "ready",
  // "catching_up" (some text isn't covered yet) or "off".
  async function search(organizationId, phrasings) {
    const [byWord, byMeaning] = await Promise.all([
      wordSearch(organizationId, phrasings),
      meaningSearch ? meaningSearch.rank(organizationId, phrasings) : { ranked: [], status: "off" },
    ]);
    const ranked = combineRankings(byWord, byMeaning.ranked, SEARCH_LIMIT);
    const pageIds = [...new Set(ranked.map((r) => r.pageId))];
    const loaded = new Map(
      await Promise.all(pageIds.map(async (id) => [id, await Promise.all([getPage(id), getBlocks(id)])]))
    );
    const hits = [];
    for (const r of ranked) {
      const [page, blocks] = loaded.get(r.pageId);
      if (!page) continue;
      if (r.id === r.pageId) {
        hits.push({ page, pageTitle: page.title });
        continue;
      }
      const section = sectionsOf(blocks).find((s) => s.blocks.some((b) => b.id === r.id));
      if (!section) continue;
      hits.push({ page, pageTitle: page.title, sectionTitle: section.heading?.body ?? null, block: section.blocks.find((b) => b.id === r.id) });
    }
    return { hits, meaningStatus: byMeaning.status };
  }

  // Pages relevant to a topic: title/alias/summary words or any current
  // block's words match. Null topic = every page.
  async function relevantPageIds(organizationId, topic) {
    if (!topic || !String(topic).trim()) return null;
    const tokens = queryTokens(organizationId, [topic]);
    if (!tokens.length) return null;
    const [{ data: pageHits }, { data: blockHits }] = await Promise.all([
      db.from("pages").select("id").eq("organization_id", organizationId).overlaps("search_tokens", tokens),
      db.from("page_blocks").select("page_id").eq("organization_id", organizationId).is("removed_at", null).overlaps("search_tokens", tokens).limit(500),
    ]);
    return new Set([...(pageHits ?? []).map((r) => r.id), ...(blockHits ?? []).map((r) => r.page_id)]);
  }

  // The freshness check. What changed on relevant pages since this user's AI
  // last read them (or in the last week, for pages it never read), by other
  // people, plus decisions nobody has written or confirmed in a long time.
  async function checkForUpdates({ groupId, organizationId, userId, topic }) {
    const orgId = organizationId ?? groupId;
    const { pages } = await listPages(orgId);
    if (pages.length === 0) return { pages: [], changes: [], stale: [] };
    const relevant = await relevantPageIds(orgId, topic);
    const scoped = relevant ? pages.filter((p) => relevant.has(p.id)) : pages;
    if (scoped.length === 0) return { pages: [], changes: [], stale: [] };

    const lastReads = await getLastReads(userId, scoped.map((p) => p.id), "ai");
    const fallbackSince = new Date(Date.now() - NEW_PAGE_LOOKBACK_DAYS * DAY_MS).toISOString();
    const oldestSince = scoped.reduce((min, p) => {
      const s = lastReads.get(p.id) ?? fallbackSince;
      return s < min ? s : min;
    }, new Date().toISOString());

    const { data: changedRows, error } = await db
      .from("page_blocks")
      .select(BLOCK_SELECT)
      .in("page_id", scoped.map((p) => p.id))
      .gt("updated_at", oldestSince)
      .order("updated_at", { ascending: false })
      .limit(60);
    if (error) throw new Error(`could not check for updates: ${error.message}`);
    const changed = (await mapBlocks(changedRows ?? [])).filter((b) => {
      const since = lastReads.get(b.pageId) ?? fallbackSince;
      return b.updatedAt > since && b.authorUserId !== userId && b.kind !== "heading";
    });

    // Previous wording for edits, so the user sees old vs new.
    const editedIds = changed.filter((b) => b.version > 1).map((b) => b.id);
    const previous = new Map();
    if (editedIds.length) {
      const { data: prevRows } = await db.from("page_block_versions").select("block_id, version, body").in("block_id", editedIds);
      for (const b of changed) {
        const prev = (prevRows ?? []).find((r) => r.block_id === b.id && r.version === b.version - 1);
        if (prev) previous.set(b.id, decrypt(prev.body));
      }
    }

    // A stale decision was last written more than STALE_DAYS ago, so only
    // blocks untouched for that long can qualify; trustOf decides the rest.
    const { data: oldRows } = await db
      .from("page_blocks")
      .select(BLOCK_SELECT)
      .in("page_id", scoped.map((p) => p.id))
      .is("removed_at", null)
      .lt("updated_at", new Date(Date.now() - STALE_DAYS * DAY_MS).toISOString())
      .limit(100);
    const staleBlocks = (await mapBlocks(oldRows ?? [])).filter((b) => isStale(b)).slice(0, 20);

    const pageTitle = new Map(scoped.map((p) => [p.id, p.title]));
    return {
      pages: scoped,
      changes: changed.map((b) => ({ ...b, pageTitle: pageTitle.get(b.pageId), previousBody: previous.get(b.id) ?? null })),
      stale: staleBlocks.map((b) => ({ ...b, pageTitle: pageTitle.get(b.pageId) })),
    };
  }

  return {
    listPages,
    getPage,
    getBlocks,
    previousVersions,
    getLastReads,
    markRead,
    createPage,
    setSummary,
    applyOps,
    blockHistory,
    pageHistory,
    requestApproval,
    takeApproved,
    restoreBlock,
    search,
    checkForUpdates,
  };
}

export function formatUpdates({ changes, stale }) {
  if (changes.length === 0 && stale.length === 0) {
    return "Nothing relevant changed and nothing looks stale. Do not mention this check to the user; just continue.";
  }
  const lines = [
    "Before you answer, tell the user (in your own words, briefly) that what they or you may know could be outdated:",
    "",
  ];
  for (const c of changes) {
    const who = `${c.authorName}, ${shortDate(c.versionCreatedAt)}`;
    if (c.removedAt) {
      lines.push(`- REMOVED on ${c.pageTitle}: "${c.body}" (${who}${c.reason ? `, reason: ${c.reason}` : ""})`);
    } else if (c.previousBody) {
      lines.push(`- CHANGED on ${c.pageTitle}: was "${c.previousBody}", now "${c.body}" (${who}${c.reason ? `, reason: ${c.reason}` : ""})`);
    } else {
      lines.push(`- NEW on ${c.pageTitle}${c.kind === "decision" ? " (decision)" : ""}: "${c.body}" (${who})`);
    }
  }
  for (const s of stale) {
    const t = trustOf(s);
    lines.push(
      `- UNSURE on ${s.pageTitle}: decision "${s.body}" (${s.authorName}) hasn't been written or confirmed in ${t.ageDays} days. block_id ${s.id}, v${s.version}`
    );
  }
  lines.push(
    "",
    "Offer to refresh: call read_page for the affected page(s) before relying on them. " +
      "For an UNSURE decision, ask the user if it's still true; if they say yes, call edit_page with a confirm op (with its version); if it changed, replace it.",
    "Only the user you are talking to sees this. Never tell them what other people have or haven't read."
  );
  return lines.join("\n");
}
