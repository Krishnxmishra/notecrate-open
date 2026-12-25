import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// AES-256-GCM encryption for page content at rest. Must stay in
// sync with notecrate/src/lib/crypto.ts (same algorithm, key, and wire
// format) since both processes read/write the same rows.
//
// Format: "v1:" + base64(iv[12] || authTag[16] || ciphertext).
const VERSION_PREFIX = "v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getKey() {
  const raw = process.env.CONTENT_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("CONTENT_ENCRYPTION_KEY is not set");
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("CONTENT_ENCRYPTION_KEY must decode to 32 bytes");
  }
  return key;
}

export function isEncrypted(value) {
  return typeof value === "string" && value.startsWith(VERSION_PREFIX);
}

export function encrypt(plaintext) {
  const key = getKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, authTag, ciphertext]);
  return VERSION_PREFIX + payload.toString("base64");
}

// A value without the version prefix is returned as it is.
export function decrypt(stored) {
  if (!isEncrypted(stored)) {
    return stored;
  }
  const key = getKey();
  const payload = Buffer.from(stored.slice(VERSION_PREFIX.length), "base64");
  const iv = payload.subarray(0, IV_LENGTH);
  const authTag = payload.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = payload.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString("utf8");
}
