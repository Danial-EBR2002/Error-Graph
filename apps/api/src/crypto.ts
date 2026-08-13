import { createHash, timingSafeEqual } from "node:crypto";

/** SHA-256 hex digest. Only hashes of API keys are ever stored or compared. */
export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Constant-time comparison of a hex-encoded SHA-256 digest against the digest
 * of a candidate plaintext. The candidate is hashed on every call so plaintext
 * keys are never retained.
 */
export function secureHashEquals(expectedHex: string, candidate: string): boolean {
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(sha256(candidate), "hex");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

/**
 * Derives a stable RFC-4122-style UUID (version 4, variant 8) from an arbitrary
 * string. Used by the in-memory store so incident ids are deterministic across
 * runs for the same project + fingerprint.
 */
export function deterministicUuid(value: string): string {
  const hex = createHash("sha256").update(value, "utf8").digest("hex").slice(0, 32);
  const variant = (Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8;
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `${variant.toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
