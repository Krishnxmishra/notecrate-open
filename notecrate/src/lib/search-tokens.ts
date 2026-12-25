import { createHmac, hkdfSync } from "crypto";

// Blind index for searching encrypted pages inside Postgres.
// Every page and block stores `search_tokens`: a keyed hash of each normalized
// word, prefixed "t:" (title) or "b:" (body). Queries hash their words the
// same way, so Postgres matches hashes, never plaintext. Keys are derived per
// group so tokens can't be correlated across groups.
//
// MUST stay byte-for-byte identical to mcp-server/search-tokens.js: both
// processes write tokens for the same rows. mcp-server/tests/search-tokens.test.mjs
// imports both and checks they agree.

export const TOKEN_VERSION = "v1";
const HKDF_INFO = "notecrate-search-v1";
const TOKEN_HEX_CHARS = 16;
const MAX_TOKENS = 400;

const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from has have i if in into is it its of on or our so that the their " +
    "them then there these they this to was we were what when where which who will with you your not no do " +
    "does did can could should would just also about than too very been being am me my us he she his her"
  ).split(" ")
);

function groupKey(groupId: string): Buffer {
  const raw = process.env.CONTENT_ENCRYPTION_KEY;
  if (!raw) throw new Error("CONTENT_ENCRYPTION_KEY is not set");
  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "base64"), Buffer.from(String(groupId)), HKDF_INFO, 32));
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 4 && word.endsWith("es") && /(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us")) return word.slice(0, -1);
  return word;
}

export function normalizeWords(text: string | null | undefined): string[] {
  if (!text) return [];
  const words = String(text)
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .map(stem);
  return [...new Set(words)];
}

function hashWord(key: Buffer, field: "t" | "b", word: string): string {
  return field + ":" + createHmac("sha256", key).update(TOKEN_VERSION + ":" + word).digest("hex").slice(0, TOKEN_HEX_CHARS);
}

export function contributionTokens(groupId: string, title: string, body: string): string[] {
  const key = groupKey(groupId);
  const out = new Set<string>();
  for (const w of normalizeWords(title)) out.add(hashWord(key, "t", w));
  for (const w of normalizeWords(body)) {
    if (out.size >= MAX_TOKENS) break;
    out.add(hashWord(key, "b", w));
  }
  return [...out];
}

export function queryTokens(groupId: string, texts: string | string[]): string[] {
  const key = groupKey(groupId);
  const words = normalizeWords((Array.isArray(texts) ? texts : [texts]).join(" "));
  const out: string[] = [];
  for (const w of words) {
    out.push(hashWord(key, "t", w), hashWord(key, "b", w));
  }
  return out;
}
