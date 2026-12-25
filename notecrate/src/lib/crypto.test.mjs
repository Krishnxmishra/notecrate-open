// Round-trip tests for crypto.ts. Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.CONTENT_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const { encrypt, decrypt, isEncrypted } = await import("./crypto.ts");

test("round-trips empty string", () => {
  assert.equal(decrypt(encrypt("")), "");
});

test("round-trips unicode content", () => {
  const text = "héllo 世界 🎉";
  assert.equal(decrypt(encrypt(text)), text);
});

test("round-trips long markdown content", () => {
  const text = "# Heading\n\n" + "- item\n".repeat(500);
  assert.equal(decrypt(encrypt(text)), text);
});

test("legacy plaintext passes through decrypt unchanged", () => {
  const plaintext = "never encrypted";
  assert.equal(decrypt(plaintext), plaintext);
});

test("isEncrypted distinguishes ciphertext from legacy plaintext", () => {
  assert.equal(isEncrypted("plain text"), false);
  assert.equal(isEncrypted(encrypt("secret")), true);
});

test("tampered ciphertext fails auth tag check", () => {
  const stored = encrypt("sensitive content");
  const payload = Buffer.from(stored.slice("v1:".length), "base64");
  payload[payload.length - 1] ^= 0xff; // flip the last ciphertext byte
  const tampered = "v1:" + payload.toString("base64");
  assert.throws(() => decrypt(tampered));
});

test("wrong key fails auth tag check", () => {
  const stored = encrypt("sensitive content");
  const wrongKey = randomBytes(32).toString("base64");
  const original = process.env.CONTENT_ENCRYPTION_KEY;
  process.env.CONTENT_ENCRYPTION_KEY = wrongKey;
  try {
    assert.throws(() => decrypt(stored));
  } finally {
    process.env.CONTENT_ENCRYPTION_KEY = original;
  }
});
