import { test } from "node:test";
import assert from "node:assert/strict";
import {
  positionAfter,
  matchPage,
  matchSection,
  sectionsOf,
  validateOps,
  isStale,
  trustOf,
  encodeAliases,
  decodeAliases,
  formatUpdates,
  formatPage,
  formatContents,
  formatSearch,
  receiptKeyFrom,
  makeReceipt,
  checkReceipt,
  MAX_EDITS_PER_CALL,
  describeEdits,
  restoreTarget,
} from "../pages.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-28T12:00:00Z");
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();

test("positionAfter places blocks at the top, end and in between", () => {
  assert.equal(positionAfter([], undefined), 1024);
  assert.equal(positionAfter([1024, 2048], undefined), 3072);
  assert.equal(positionAfter([1024, 2048], -1), 0);
  assert.equal(positionAfter([1024, 2048], 0), 1536);
  assert.equal(positionAfter([1024, 2048], 1), 3072);
});

test("aliases round-trip, trimmed and deduplicated", () => {
  assert.deepEqual(decodeAliases(encodeAliases([" plans ", "plans", "", "seats"])), ["plans", "seats"]);
  assert.deepEqual(decodeAliases("not json"), []);
});

test("matchPage finds by id, title, alias and unique partial", () => {
  const pages = [
    { id: "a", title: "Pricing", aliases: ["plans"] },
    { id: "b", title: "Onboarding guide", aliases: [] },
    { id: "c", title: "Onboarding checklist", aliases: [] },
  ];
  assert.equal(matchPage(pages, "a").page.id, "a");
  assert.equal(matchPage(pages, "pricing").page.id, "a");
  assert.equal(matchPage(pages, "PLANS").page.id, "a");
  assert.equal(matchPage(pages, "guide").page.id, "b");
  assert.equal(matchPage(pages, "onboarding").status, "ambiguous");
  assert.equal(matchPage(pages, "hiring").status, "none");
});

// A page with two sections: "Plans" and "Discounts".
const blk = (id, kind, body, extra = {}) => ({
  id,
  kind,
  body,
  version: 1,
  versionId: `${id}-v1`,
  authorUserId: "maya",
  authorName: "Maya",
  source: "Claude",
  versionCreatedAt: iso(5 * DAY),
  updatedAt: iso(5 * DAY),
  confirmedAt: null,
  confirmedVersion: null,
  ...extra,
});
const blocks = [
  blk("h1", "heading", "Plans"),
  blk("d1", "decision", "Team plan is $10 per seat."),
  blk("t1", "text", "Some context."),
  blk("h2", "heading", "Discounts"),
  blk("d2", "decision", "Students get 50% off.", { version: 3 }),
];

// ─── Step 1: find ─────────────────────────────────────────────────────────────

test("sections run from one heading to the next", () => {
  const s = sectionsOf(blocks);
  assert.deepEqual(s.map((x) => x.key), ["h1", "h2"]);
  assert.deepEqual(s[0].blocks.map((b) => b.id), ["d1", "t1"]);
  assert.deepEqual(sectionsOf([blk("t0", "text", "intro"), ...blocks]).map((x) => x.key), ["top", "h1", "h2"]);
});

test("matchSection finds a section by heading text or id", () => {
  assert.equal(matchSection(blocks, "discounts").section.key, "h2");
  assert.equal(matchSection(blocks, "h1").section.key, "h1");
  assert.equal(matchSection(blocks, "plan").section.key, "h1");
  assert.equal(matchSection(blocks, "hiring").status, "none");
});

test("the contents list gives each page's name and one line about it", () => {
  const pages = [
    { id: "p1", title: "Pricing", summary: "What each plan costs and who decided it.", aliases: ["plans"], updatedAt: iso(DAY) },
    { id: "p2", title: "Onboarding", summary: null, aliases: [], updatedAt: iso(DAY) },
  ];
  const out = formatContents(pages, new Map([["p1", 4]]));
  assert.match(out, /- Pricing: What each plan costs and who decided it\. Also called: plans\. \[4 blocks/);
  assert.match(out, /- Onboarding: \(no one-line summary yet/);
});

test("a long page comes back as an outline, and one section can be read whole", () => {
  const page = { id: "p", title: "Guide", aliases: [], summary: "How we work.", updatedAt: iso(DAY) };
  const long = [
    blk("h1", "heading", "Setup"),
    ...Array.from({ length: 20 }, (_, i) => blk(`s${i}`, "text", "x".repeat(400))),
    blk("h2", "heading", "Billing"),
    blk("db", "decision", "Invoices go out on the 1st."),
  ];
  const outline = formatPage(page, long, { now: NOW });
  assert.match(outline, /Long page, so here is its outline/);
  assert.match(outline, /## Billing {2}\(1 block\)/);
  assert.match(outline, /decision, not confirmed: Invoices go out on the 1st\./);
  assert.doesNotMatch(outline, /x{400}/);

  const one = formatPage(page, long, { section: "billing", now: NOW });
  assert.match(one, /\[block db\] DECISION \| v1/);
  assert.match(one, /Invoices go out on the 1st\./);
  assert.match(one, /Other sections on this page:\n- Setup \(20 blocks\)/);
  assert.doesNotMatch(one, /x{400}/);
});

test("search results point to the page and section to open", () => {
  const page = { id: "p", title: "Pricing", summary: "What each plan costs." };
  const out = formatSearch("seat price", { meaningStatus: "ready", hits: [{ page, pageTitle: "Pricing", sectionTitle: "Plans", block: blocks[1] }, { page, pageTitle: "Pricing" }] });
  assert.match(out, /Pricing > Plans \(decision, not confirmed, Maya/);
  assert.match(out, /read_page page "Pricing" section "Plans"/);
  assert.match(out, /- Pricing \(whole page\): What each plan costs\.\n {2}read it: read_page page "Pricing"/);
  assert.doesNotMatch(out, /catching up|exact words/);
});

test("search says when it could only match exact words, or hasn't covered everything yet", () => {
  assert.match(formatSearch("hiring", { hits: [], meaningStatus: "off" }), /matches exact words, so try other words or synonyms/);
  assert.doesNotMatch(formatSearch("hiring", { hits: [], meaningStatus: "ready" }), /exact words/);
  assert.match(formatSearch("hiring", { hits: [], meaningStatus: "catching_up" }), /still catching up/);
  assert.match(formatSearch("price", { hits: [{ page: {}, pageTitle: "Pricing" }], meaningStatus: "catching_up" }), /still catching up/);
});

// ─── Step 2: write ────────────────────────────────────────────────────────────

test("read receipts are tied to the user and the page, and expire after 2 hours", () => {
  const key = receiptKeyFrom(Buffer.alloc(32, 7).toString("base64"));
  const r = makeReceipt(key, "maya", "page-1", NOW);
  assert.equal(checkReceipt(key, r, "maya", "page-1", NOW + 60_000), "ok");
  assert.equal(checkReceipt(key, r, "priya", "page-1", NOW), "invalid");
  assert.equal(checkReceipt(key, r, "maya", "page-2", NOW), "invalid");
  assert.equal(checkReceipt(key, r, "maya", "page-1", NOW + 2 * 60 * 60 * 1000 + 1), "expired");
  assert.equal(checkReceipt(key, "", "maya", "page-1", NOW), "missing");
  assert.equal(checkReceipt(key, r.replace(/.$/, (c) => (c === "A" ? "B" : "A")), "maya", "page-1", NOW), "invalid");
});

test("an edit must name the version it read, and an old version is refused", () => {
  const missing = validateOps([{ op: "replace", block_id: "d1", text: "$12" }], blocks, "maya");
  assert.match(missing[0], /give the version of block d1 you read \(it is v1 now\)/);
  const old = validateOps([{ op: "replace", block_id: "d2", version: 2, text: "60% off" }], blocks, "maya");
  assert.match(old[0], /changed since you read it: you saw version 2, it is version 3 now/);
  assert.deepEqual(validateOps([{ op: "replace", block_id: "d2", version: 3, text: "60% off" }], blocks, "maya"), []);
});

test("changing someone else's decision needs team_agreed", () => {
  const problems = validateOps([{ op: "replace", block_id: "d1", version: 1, text: "$8 per seat" }], blocks, "priya");
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Maya's decision/);
  assert.deepEqual(validateOps([{ op: "replace", block_id: "d1", version: 1, text: "$8", team_agreed: true }], blocks, "priya"), []);
  assert.deepEqual(validateOps([{ op: "replace", block_id: "d1", version: 1, text: "$8" }], blocks, "maya"), []);
  assert.deepEqual(validateOps([{ op: "replace", block_id: "t1", version: 1, text: "New context" }], blocks, "priya"), []);
});

test("one call changes one section", () => {
  const two = validateOps(
    [
      { op: "replace", block_id: "t1", version: 1, text: "a" },
      { op: "replace", block_id: "d2", version: 3, text: "b" },
    ],
    blocks,
    "maya"
  );
  assert.equal(two.length, 1);
  assert.match(two[0], /more than one section/);
  // Adds and confirmations elsewhere don't count as changing another section.
  assert.deepEqual(
    validateOps(
      [
        { op: "replace", block_id: "t1", version: 1, text: "a" },
        { op: "confirm", block_id: "d2", version: 3 },
        { op: "add", text: "new note", after_block_id: "d2" },
      ],
      blocks,
      "maya"
    ),
    []
  );
});

test("too many edits in one call are refused", () => {
  const many = Array.from({ length: MAX_EDITS_PER_CALL + 1 }, () => ({ op: "add", text: "x" }));
  assert.match(validateOps(many, blocks, "maya")[0], /Send at most/);
});

test("bad edits are all reported and nothing is half-valid", () => {
  const problems = validateOps(
    [
      { op: "add", text: "" },
      { op: "replace", block_id: "nope", version: 1, text: "x" },
      { op: "add", text: "ok", kind: "poem" },
      { op: "add", text: "ok", after_block_id: "missing" },
    ],
    blocks,
    "maya"
  );
  assert.equal(problems.length, 4);
  assert.equal(validateOps([], blocks, "maya").length, 1);
});

test("a block removed earlier in the same call can't be edited again", () => {
  const problems = validateOps(
    [
      { op: "remove", block_id: "t1", version: 1 },
      { op: "replace", block_id: "t1", version: 1, text: "again" },
    ],
    blocks,
    "maya"
  );
  assert.equal(problems.length, 1);
});

// ─── Step 3: trust ────────────────────────────────────────────────────────────

test("a confirmation counts only for the version it was given to", () => {
  const confirmed = blk("d", "decision", "x", { version: 2, confirmedVersion: 2, confirmedAt: iso(DAY), confirmedByName: "Dev" });
  assert.equal(trustOf(confirmed, NOW).confirmed, true);
  assert.equal(trustOf(confirmed, NOW).confirmedByName, "Dev");
  const rewritten = { ...confirmed, version: 3, versionCreatedAt: iso(0) };
  assert.equal(trustOf(rewritten, NOW).confirmed, false);
  assert.equal(trustOf(rewritten, NOW).confirmedByName, null);
});

test("only decisions go stale, 60 days after they were last written or confirmed", () => {
  const old = blk("d", "decision", "x", { versionCreatedAt: iso(61 * DAY) });
  assert.equal(isStale(old, NOW), true);
  assert.equal(isStale({ ...old, confirmedVersion: 1, confirmedAt: iso(3 * DAY) }, NOW), false);
  assert.equal(isStale(blk("d", "decision", "x", { versionCreatedAt: iso(10 * DAY) }), NOW), false);
  assert.equal(isStale(blk("t", "text", "x", { versionCreatedAt: iso(300 * DAY) }), NOW), false);
  // A confirmation of an older version doesn't keep a new version fresh.
  assert.equal(isStale({ ...old, version: 2, confirmedVersion: 1, confirmedAt: iso(DAY) }, NOW), true);
});

test("a decision shows who wrote it, who confirmed it, and what it replaced", () => {
  const page = { id: "p", title: "Pricing", aliases: [], summary: null, updatedAt: iso(DAY) };
  const d = blk("d", "decision", "Team plan is $12 per seat.", {
    version: 2,
    authorName: "Maya",
    confirmedVersion: 2,
    confirmedAt: iso(DAY),
    confirmedByName: "Dev",
  });
  const previous = new Map([["d", { version: 1, body: "Team plan is $10 per seat.", authorName: "Dev", createdAt: iso(40 * DAY) }]]);
  const out = formatPage(page, [d], { previous, now: NOW, receipt: "r.1" });
  assert.match(out, /DECISION \| v2 \| written by Maya, .* via Claude \| confirmed by Dev,/);
  assert.match(out, /\(replaces v1 by Dev, .*: "Team plan is \$10 per seat\."\)/);
  assert.match(out, /read_receipt: r\.1/);
  const unconfirmed = formatPage(page, [{ ...d, version: 3 }], { now: NOW });
  assert.match(unconfirmed, /NOT CONFIRMED by anyone since it was written/);
});

test("freshness check says nothing when nothing changed", () => {
  assert.match(formatUpdates({ changes: [], stale: [] }), /Do not mention this check/);
});

test("freshness check shows old and new wording", () => {
  const out = formatUpdates({
    changes: [{ pageTitle: "Pricing", kind: "decision", body: "$8 per seat", previousBody: "$10 per seat", authorName: "Maya", versionCreatedAt: "2026-11-04T00:00:00Z", reason: "annual push" }],
    stale: [],
  });
  assert.match(out, /was "\$10 per seat", now "\$8 per seat"/);
  assert.match(out, /Never tell them what other people have or haven't read/);
});

test("the approval text shows the exact change", () => {
  const block = { id: "b1", kind: "decision", body: "Old price", version: 1, authorName: "Tom", versionCreatedAt: "2026-10-12T12:00:00Z" };
  const out = describeEdits(
    [
      { op: "replace", block_id: "b1", version: 1, text: "New price", team_agreed: true, reason: "Costs went up" },
      { op: "add", kind: "question", text: "Who tells customers?" },
      { op: "remove", block_id: "b1", version: 1 },
    ],
    [block]
  );
  for (const part of ["Before: Old price", "After: New price", "Tom", "team agreed", "Costs went up", "Add question:\nWho tells customers?", "Remove decision"]) {
    assert.ok(out.includes(part), part);
  }
});

test("undo goes back to the version before the current one, or the one asked for", () => {
  const versions = [{ version: 3, change: "removed" }, { version: 2, change: "edited" }, { version: 1, change: "created" }];
  assert.equal(restoreTarget(versions).version, 2);
  assert.equal(restoreTarget(versions, 1).version, 1);
  assert.equal(restoreTarget(versions, 9), undefined);
});
