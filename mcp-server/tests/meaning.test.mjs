// Checks the real model on made-up pages. Run with `npm run test:meaning`. It
// isn't part of `npm test`, because the first run downloads the model (34 MB).
import { test } from "node:test";
import assert from "node:assert/strict";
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
