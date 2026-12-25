import { createHmac, hkdfSync } from "crypto";

// Blind index for searching encrypted pages inside Postgres.
//
// title/body_markdown are AES-GCM encrypted at rest (see crypto.js), so the
// database can't match words in them. Instead every contribution stores
// `search_tokens`: a keyed hash of each normalized word, prefixed by where
// it appeared ("t:" title, "b:" body). A query hashes its own words the
// same way and Postgres matches hashes against hashes through a GIN index,
// so search covers every contribution ever written, never plaintext.
//
// The hash key is derived per group (HKDF from CONTENT_ENCRYPTION_KEY with
// the group id as salt), so the same word produces different tokens in two
// groups and rows can't be correlated across customers.
//
// MUST stay byte-for-byte identical to notecrate/src/lib/search-tokens.ts:
// both processes write tokens for the same rows. tests/search-tokens.test.mjs
// checks the two produce the same output.

export const TOKEN_VERSION = "v1";
const HKDF_INFO = "notecrate-search-v1";
const TOKEN_HEX_CHARS = 16; // 64 bits, plenty to avoid collisions within one group
const MAX_TOKENS = 400;

const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from has have i if in into is it its of on or our so that the their " +
    "them then there these they this to was we were what when where which who will with you your not no do " +
    "does did can could should would just also about than too very been being am me my us he she his her"
  ).split(" ")
);

function groupKey(groupId) {
  const raw = process.env.CONTENT_ENCRYPTION_KEY;
  if (!raw) throw new Error("CONTENT_ENCRYPTION_KEY is not set");
  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "base64"), Buffer.from(String(groupId)), HKDF_INFO, 32));
}

// Very light stemming so "decision"/"decisions" and "deploy"/"deploys"
// match. Deliberately conservative: a wrong stem merges unrelated words.
function stem(word) {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 4 && word.endsWith("es") && /(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) return word.slice(0, -1);
  return word;
}

// Plain words, normalized, deduplicated. Exported so callers can reuse the
// exact same splitting for tag matching.
export function normalizeWords(text) {
  if (!text) return [];
  const words = String(text)
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .map(stem);
  return [...new Set(words)];
}

function hashWord(key, field, word) {
  return field + ":" + createHmac("sha256", key).update(TOKEN_VERSION + ":" + word).digest("hex").slice(0, TOKEN_HEX_CHARS);
}

// Tokens to STORE on a contribution row.
export function contributionTokens(groupId, title, body) {
  const key = groupKey(groupId);
  const out = new Set();
  for (const w of normalizeWords(title)) out.add(hashWord(key, "t", w));
  for (const w of normalizeWords(body)) {
    if (out.size >= MAX_TOKENS) break;
    out.add(hashWord(key, "b", w));
  }
  return [...out];
}

// Tokens to SEARCH with: every query word in both its title and body form,
// so one array matches either field. The RPC weighs "t:" hits higher.
export function queryTokens(groupId, texts) {
  const key = groupKey(groupId);
  const words = normalizeWords((Array.isArray(texts) ? texts : [texts]).join(" "));
  const out = [];
  for (const w of words) {
    out.push(hashWord(key, "t", w), hashWord(key, "b", w));
  }
  return out;
}
