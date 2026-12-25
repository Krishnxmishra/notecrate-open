// Checks the real model on made-up pages. Run with `npm run test:meaning`. It
// isn't part of `npm test`, because the first run downloads the model (34 MB).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createEmbedder } from "../embedder.js";
import { TEXTS, QUESTIONS, UNRELATED } from "./meaning-examples.mjs";

const embedder = createEmbedder();
const texts = [];
for (const [id, text] of Object.entries(TEXTS)) texts.push({ id, vector: await embedder.embedText(text) });

async function search(question) {
  const q = await embedder.embedQuery(question);
  return texts
    .map(({ id, vector }) => ({ id, similarity: q.reduce((sum, x, i) => sum + x * vector[i], 0) }))
    .filter((r) => r.similarity >= embedder.minSimilarity)
    .sort((a, b) => b.similarity - a.similarity)
    .map((r) => r.id);
}

test("the right text is in the first 3 for most questions that share no words with it", async (t) => {
  const missed = [];
  for (const [question, id] of QUESTIONS) if (!(await search(question)).slice(0, 3).includes(id)) missed.push(question);
  t.diagnostic(`missed: ${missed.join(" / ") || "none"}`);
  assert.ok(missed.length <= 3, `missed ${missed.length} of ${QUESTIONS.length}`);
});

test("most questions about something else find nothing", async (t) => {
  const answered = [];
  for (const question of UNRELATED) if ((await search(question)).length) answered.push(question);
  t.diagnostic(`found something for: ${answered.join(" / ") || "none"}`);
  assert.ok(answered.length <= 4, `${answered.length} of ${UNRELATED.length} found something`);
});

test("a text longer than the model can read still gets a vector", async () => {
  assert.equal((await embedder.embedText("The price of a seat. ".repeat(1000))).length, 384);
});

test("very long text is cut before the model reads it", async () => {
  const started = Date.now();
  await embedder.embedText("The price of a seat. ".repeat(200_000));
  assert.ok(Date.now() - started < 1000);
});

test("only questions in Latin letters are sent to the model", () => {
  for (const text of ["how much is a seat", "ZX4471", "café prices", "2026"]) assert.equal(embedder.understands(text), true, text);
  for (const text of ["сколько стоит подписка", "订阅多少钱", "सदस्यता कितने की है", "сколько стоит Pro"]) assert.equal(embedder.understands(text), false, text);
});

// In a new process, like a real restart, because the library remembers what it
// looked up earlier in the same one.
test("once downloaded, the model loads after a restart without the internet", () => {
  const script = `
    import { env } from "@huggingface/transformers";
    import { createEmbedder } from "./embedder.js";
    env.fetch = async (url) => { throw new Error("asked the internet for " + url); };
    console.log((await createEmbedder().embedText("The price of a seat.")).length);
  `;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" });
  assert.equal(run.stdout.trim(), "384", run.stderr);
});
