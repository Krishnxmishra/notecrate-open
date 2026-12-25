import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDb } from "./fake-db.mjs";
import { encrypt, decrypt } from "../crypto.js";
import { contributionTokens, queryTokens } from "../search-tokens.js";
import { createPagesStore } from "../pages.js";
import { createMeaningSearch } from "../meaning-search.js";

process.env.CONTENT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const storeFor = (db, extra = {}) => createPagesStore({ db, encrypt, decrypt, contributionTokens, queryTokens, ...extra });
// What came back, in order: a block's text, or "page: <title>".
const found = ({ hits }) => hits.map((h) => (h.block ? h.block.body : `page: ${h.pageTitle}`));

// ─── Word search ──────────────────────────────────────────────────────────────

test("a page that matches only by title, other name or summary is a result", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Pricing", { aliases: ["tariffs"], summary: "Money per seat." });
  db.addBlock(page, "Team plan is ten dollars.");
  const store = storeFor(db);
  assert.deepEqual(found(await store.search("g1", ["pricing"])), ["page: Pricing"]);
  assert.deepEqual(found(await store.search("g1", ["tariff"])), ["page: Pricing"]);
  assert.deepEqual(found(await store.search("g1", ["money"])), ["page: Pricing"]);
  assert.deepEqual(found(await store.search("g2", ["pricing"])), []);
});

test("the best word match wins, however many weaker matches there are", async () => {
  const db = fakeDb();
  const logs = [1, 2, 3].map((n) => db.addPage("g1", `Log ${n}`));
  for (let i = 0; i < 1200; i++) db.addBlock(logs[i % 3], `invoice ${i}`);
  const page = db.addPage("g1", "Rules");
  db.addBlock(page, "Send the invoice every monday");
  db.addBlock(page, "Invoice monday", "heading");
  const hits = found(await storeFor(db).search("g1", ["invoice monday"]));
  assert.equal(hits.length, 8);
  assert.equal(hits[0], "Send the invoice every monday");
});

// ─── Meaning search ───────────────────────────────────────────────────────────

// A stand-in for the model: one direction per subject, whatever words are used.
const SUBJECTS = [/price|cost|dollars|pricing/i, /holiday|vacation|time off/i, /server|hosting|deploy/i];
function fakeEmbedder({ model = "fake-1", gate = null } = {}) {
  const embedded = [];
  const vector = (text) => {
    const v = Float32Array.from([...SUBJECTS.map((s) => (s.test(text) ? 1 : 0)), 0.01]);
    const length = Math.hypot(...v);
    return v.map((x) => x / length);
  };
  return {
    model,
    minSimilarity: 0.5,
    understands: (text) => !/[а-я]/i.test(text),
    embedded,
    embedText: async (text) => {
      if (gate) await gate(text);
      embedded.push(text);
      return vector(text);
    },
    embedQuery: async (text) => vector(text),
  };
}
const meaningStore = (db, embedder, options = {}) =>
  storeFor(db, { meaningSearch: createMeaningSearch({ db, encrypt, decrypt, embedder, waitMs: 2000, log: () => {}, ...options }) });

test("meaning search finds text that shares no words with the question", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Team plan");
  db.addBlock(page, "Money", "heading");
  db.addBlock(page, "Ten dollars per seat.");
  db.addBlock(page, "Everyone gets 20 days of vacation.");
  const result = await meaningStore(db, fakeEmbedder()).search("g1", ["what does it cost"]);
  assert.deepEqual(found(result), ["Ten dollars per seat."]);
  assert.equal(result.meaningStatus, "ready");
});

test("a result in both lists beats one that is only in one", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  db.addBlock(page, "The seat map of the office.");
  db.addBlock(page, "Our price is ten dollars.");
  db.addBlock(page, "Each seat has a cost.");
  const hits = found(await meaningStore(db, fakeEmbedder()).search("g1", ["seat pricing"]));
  assert.equal(hits[0], "Each seat has a cost.");
  assert.equal(hits.length, 3);
});

test("an edited block is found by its new meaning only, and a removed one not at all", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  const block = db.addBlock(page, "Ten dollars per seat.");
  const store = meaningStore(db, fakeEmbedder());
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["Ten dollars per seat."]);
  db.editBlock(block, "Everyone gets 20 days of vacation.");
  assert.deepEqual(found(await store.search("g1", ["cost"])), []);
  assert.deepEqual(found(await store.search("g1", ["holiday"])), ["Everyone gets 20 days of vacation."]);
  block.removed_at = "2026-12-02T00:00:00Z";
  assert.deepEqual(found(await store.search("g1", ["holiday"])), []);
});

test("a page is found by meaning, and again after its summary changes", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Seats", { summary: "What we charge, in dollars." });
  const store = meaningStore(db, fakeEmbedder());
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["page: Seats"]);
  page.summary = encrypt("Where servers live.");
  assert.deepEqual(found(await store.search("g1", ["cost"])), []);
  assert.deepEqual(found(await store.search("g1", ["hosting"])), ["page: Seats"]);
});

test("a block is found by its page's name and its heading, also after they change", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  const heading = db.addBlock(page, "Vacation", "heading");
  db.addBlock(page, "25 days for everyone.");
  const store = meaningStore(db, fakeEmbedder());
  assert.deepEqual(found(await store.search("g1", ["holiday"])), ["25 days for everyone."]);
  db.editBlock(heading, "Hosting", "heading");
  assert.deepEqual(found(await store.search("g1", ["holiday"])), []);
  page.title = encrypt("Time off");
  assert.deepEqual(found(await store.search("g1", ["holiday"])).sort(), ["25 days for everyone.", "page: Time off"]);
});

test("one group's text never shows up in another group's search", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  db.addBlock(db.addPage("g2", "Notes"), "Twelve dollars per seat.");
  const store = meaningStore(db, fakeEmbedder());
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.deepEqual(found(await store.search("g2", ["cost"])), ["Twelve dollars per seat."]);
});

test("vectors are saved encrypted, and reused after a restart unless the model changed", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  await meaningStore(db, fakeEmbedder()).search("g1", ["cost"]);
  assert.equal(db.tables.search_vectors.length, 2);
  for (const row of db.tables.search_vectors) assert.match(row.vector, /^v1:/);

  const restarted = fakeEmbedder();
  assert.deepEqual(found(await meaningStore(db, restarted).search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.deepEqual(restarted.embedded, []);

  const newModel = fakeEmbedder({ model: "fake-2" });
  assert.deepEqual(found(await meaningStore(db, newModel).search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.equal(newModel.embedded.length, 2);
  assert.equal(db.tables.search_vectors.length, 2);
});

test("a search doesn't wait for slow vectors: it says so, and they are ready later", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  db.addBlock(page, "Ten dollars per seat.");
  db.addBlock(page, "The cost of hosting.");
  let open;
  const gate = new Promise((done) => (open = done));
  const store = meaningStore(db, fakeEmbedder({ gate: () => gate }), { waitMs: 20 });
  const early = await store.search("g1", ["cost"]);
  assert.deepEqual(found(early), ["The cost of hosting."]);
  assert.equal(early.meaningStatus, "catching_up");
  open();
  await new Promise((done) => setTimeout(done, 50));
  const later = await store.search("g1", ["cost"]);
  assert.equal(later.meaningStatus, "ready");
  assert.equal(later.hits.length, 2);
});

test("two searches at once make each vector only once", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  const embedder = fakeEmbedder();
  const store = meaningStore(db, embedder);
  await Promise.all([store.search("g1", ["cost"]), store.search("g1", ["price"])]);
  assert.equal(embedder.embedded.length, 2);
});

test("word search still works when the model or the table is missing", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  const broken = { ...fakeEmbedder(), embedQuery: async () => { throw new Error("no model"); } };
  const logged = [];
  const noModel = await meaningStore(db, broken, { log: (m) => logged.push(m) }).search("g1", ["seat"]);
  assert.deepEqual(found(noModel), ["Ten dollars per seat."]);
  assert.equal(noModel.meaningStatus, "off");
  assert.match(logged[0], /no model/);

  db.missing.add("search_vectors");
  const store = meaningStore(db, fakeEmbedder());
  const noTable = await store.search("g1", ["seat"]);
  assert.deepEqual(found(noTable), ["Ten dollars per seat."]);
  assert.equal(noTable.meaningStatus, "off");

  // Adding the table is enough, without a restart.
  db.missing.clear();
  assert.equal((await store.search("g1", ["seat"])).meaningStatus, "ready");
});

test("a group's vectors stay in memory between searches, until it goes quiet", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  const store = meaningStore(db, fakeEmbedder(), { idleMs: 60 });
  const loads = () => db.requests.filter((r) => r.table === "search_vectors" && r.kind === "select").length;
  await store.search("g1", ["cost"]);
  await store.search("g1", ["cost"]);
  assert.equal(loads(), 1);
  await new Promise((done) => setTimeout(done, 120));
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.equal(loads(), 2);
});

// ─── One list from two ────────────────────────────────────────────────────────

test("many blocks sharing one common word don't push out the best meaning match", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  for (let i = 0; i < 12; i++) db.addBlock(page, `Customers visit on day ${i}.`);
  db.addBlock(page, "Ten dollars per seat.");
  const hits = found(await meaningStore(db, fakeEmbedder()).search("g1", ["what price do customers pay"]));
  assert.equal(hits.length, 8);
  assert.ok(hits.includes("Ten dollars per seat."));
});

test("many blocks with a similar meaning don't push out an exact match", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  for (let i = 0; i < 12; i++) db.addBlock(page, `The cost of an invoice, part ${i}.`);
  db.addBlock(page, "ZX4471: ask Priya, she keeps the invoice.");
  const hits = found(await meaningStore(db, fakeEmbedder()).search("g1", ["cost ZX4471 invoice"]));
  assert.equal(hits.length, 8);
  assert.ok(hits.includes("ZX4471: ask Priya, she keeps the invoice."));
});

test("a question in a language the model doesn't know uses words alone", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  db.addBlock(page, "Сколько стоит место: 10 dollars.");
  db.addBlock(page, "The price of hosting.");
  const store = meaningStore(db, fakeEmbedder());
  const result = await store.search("g1", ["сколько стоит, price"]);
  assert.equal(result.meaningStatus, "off");
  // An English phrasing still counts.
  assert.equal((await store.search("g1", ["сколько", "price"])).meaningStatus, "ready");
});

// ─── When something goes wrong ────────────────────────────────────────────────

test("one text the model can't read doesn't stop the others", async () => {
  const db = fakeDb();
  const page = db.addPage("g1", "Notes");
  db.addBlock(page, "BROKEN");
  db.addBlock(page, "Ten dollars per seat.");
  const gate = (text) => { if (text.includes("BROKEN")) throw new Error("can't read"); };
  const logged = [];
  const store = meaningStore(db, fakeEmbedder({ gate }), { log: (m) => logged.push(m) });
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["Ten dollars per seat."]);
  const again = await store.search("g1", ["cost"]);
  assert.equal(again.meaningStatus, "ready");
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged[0], /BROKEN/);
});

test("a saved vector that can't be read is made again", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  await meaningStore(db, fakeEmbedder()).search("g1", ["cost"]);
  const damaged = "v1:" + Buffer.alloc(60).toString("base64");
  for (const row of db.tables.search_vectors) row.vector = damaged;
  assert.deepEqual(found(await meaningStore(db, fakeEmbedder()).search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.ok(db.tables.search_vectors.every((row) => row.vector !== damaged));
});

test("vectors that couldn't be saved still work, and are saved by a later search", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  db.readOnly.add("search_vectors");
  const embedder = fakeEmbedder();
  const store = meaningStore(db, embedder);
  assert.deepEqual(found(await store.search("g1", ["cost"])), ["Ten dollars per seat."]);
  assert.equal(db.tables.search_vectors.length, 0);
  db.readOnly.clear();
  await store.search("g1", ["cost"]);
  assert.equal(db.tables.search_vectors.length, 2);
  assert.equal(embedder.embedded.length, 2);
});

test("a removed block's vector is deleted", async () => {
  const db = fakeDb();
  const block = db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  const other = db.addPage("g2", "Notes");
  const store = meaningStore(db, fakeEmbedder());
  await store.search("g1", ["cost"]);
  await store.search("g2", ["cost"]);
  block.removed_at = "2026-12-02T00:00:00Z";
  await store.search("g1", ["cost"]);
  assert.deepEqual(db.tables.search_vectors.map((r) => r.target_id).sort(), [block.page_id, other.id].sort());
});

test("when the list of blocks is slow to load, the last known one is used", async () => {
  const db = fakeDb();
  db.addBlock(db.addPage("g1", "Notes"), "Ten dollars per seat.");
  const embedder = fakeEmbedder();
  const ranker = createMeaningSearch({ db, encrypt, decrypt, embedder, waitMs: 30, log: () => {} });
  await ranker.rank("g1", ["cost"]);
  db.delay.page_blocks = 200;
  const { ranked, status } = await ranker.rank("g1", ["cost"]);
  assert.equal(ranked.length, 1);
  assert.equal(status, "catching_up");
});
