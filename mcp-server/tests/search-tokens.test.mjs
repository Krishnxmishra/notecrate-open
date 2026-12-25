// Tests for the blind-index tokenizer, including that the MCP server's copy
// and the web app's copy produce identical tokens. Run from the repo root:
//   node --experimental-strip-types --test mcp-server/tests/search-tokens.test.mjs
// (--experimental-strip-types lets this import the web app's .ts tokenizer
// directly and check it matches the MCP server's copy byte for byte.)

import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.CONTENT_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const js = await import("../search-tokens.js");
const ts = await import("../../notecrate/src/lib/search-tokens.ts");

const GROUP_A = "11111111-1111-1111-1111-111111111111";
const GROUP_B = "22222222-2222-2222-2222-222222222222";

const SAMPLES = [
  ["Analytics DB: ClickHouse", "We moved product events off Postgres because queries were too slow."],
  ["Launch date", "Launching Nov 14. Décisions finales, naïve café, 東京 2026!"],
  ["", ""],
  ["Pricing", "Team plan is $12/seat; the boxes, classes, and policies are unchanged."],
];

test("MCP and web app tokenizers produce identical tokens", () => {
  for (const [title, body] of SAMPLES) {
    assert.deepEqual(js.contributionTokens(GROUP_A, title, body), ts.contributionTokens(GROUP_A, title, body));
    assert.deepEqual(js.queryTokens(GROUP_A, [title, body]), ts.queryTokens(GROUP_A, [title, body]));
    assert.deepEqual(js.normalizeWords(body), ts.normalizeWords(body));
  }
});

test("query tokens match stored tokens for the same words, across plural forms", () => {
  const stored = js.contributionTokens(GROUP_A, "Analytics database decision", "We store events in ClickHouse");
  const q = js.queryTokens(GROUP_A, ["clickhouse event", "decisions"]);
  const hits = q.filter((t) => stored.includes(t));
  assert.ok(hits.some((t) => t.startsWith("b:")), "body word should match");
  assert.ok(hits.some((t) => t.startsWith("t:")), "title word should match via plural stem");
});

test("tokens differ between groups and never contain plaintext", () => {
  const a = js.contributionTokens(GROUP_A, "ClickHouse", "secret roadmap");
  const b = js.contributionTokens(GROUP_B, "ClickHouse", "secret roadmap");
  assert.equal(a.filter((t) => b.includes(t)).length, 0);
  for (const t of a) assert.match(t, /^[tb]:[0-9a-f]{16}$/);
});

test("stopwords and one-letter words are dropped", () => {
  assert.deepEqual(js.normalizeWords("The a I of it and"), []);
});
