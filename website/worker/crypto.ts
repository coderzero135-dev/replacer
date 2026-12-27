import crypto from "node:crypto";

// RFC 8410 PKCS#8 wrapper prefix for a 32-byte Ed25519 private seed.
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
// RFC 8410 SPKI wrapper prefix for a 32-byte Ed25519 public key.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

// Cloudflare Workers Web Crypto enforces a hard maximum of 100,000 PBKDF2 iterations.
export const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_KEY_BITS = 256;

const encoder = new TextEncoder();

export interface LicensePayload {
  v: 1;
  id: string;
  email: string;
  tier: "pro" | "team";
  seats: number;
  issued_at: string;
  updates_until: string | null;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

export function hexToBytes(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(hex, "hex"));
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function base64UrlToBytes(b64u: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64u, "base64url"));
}

export function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function randomBase64Url(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function safeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function safeEqualStrings(a: string, b: string): boolean {
  return safeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(input));
}

export async function hmacSha256Bytes(
  keyBytes: Uint8Array,
  message: string | Uint8Array
): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const msgBytes = typeof message === "string" ? encoder.encode(message) : message;
  const msgCopy = new Uint8Array(msgBytes.byteLength);
  msgCopy.set(msgBytes);
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    keyCopy,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, msgCopy);
  return new Uint8Array(sig);
}

export async function hmacSha256Base64Url(secret: string, message: string): Promise<string> {
  return bytesToBase64Url(await hmacSha256Bytes(encoder.encode(secret), message));
}

export async function hmacSha256Base64(keyBytes: Uint8Array, message: string): Promise<string> {
  return Buffer.from(await hmacSha256Bytes(keyBytes, message)).toString("base64");
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  return bytesToHex(await hmacSha256Bytes(encoder.encode(secret), message));
}

/**
 * Hashes a user password with Web Crypto PBKDF2-SHA256 (100,000 iterations — Cloudflare Workers cap).
 * Format: `pbkdf2$100000$<saltHex>$<hashHex>`
 */
export async function hashPasswordPbkdf2(password: string): Promise<string> {
  const salt = new Uint8Array(PBKDF2_SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  const hashHex = await derivePbkdf2Hex(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hashHex}`;
}

export async function verifyPasswordPbkdf2(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (
    !Number.isInteger(iterations) ||
    iterations < 1000 ||
    iterations > PBKDF2_ITERATIONS ||
    !/^[0-9a-fA-F]{32}$/.test(saltHex) ||
    !/^[0-9a-fA-F]{64}$/.test(expectedHex)
  ) {
    return false;
  }
  const actualHex = await derivePbkdf2Hex(password, hexToBytes(saltHex), iterations);
  return safeEqualBytes(hexToBytes(actualHex), hexToBytes(expectedHex));
}

async function derivePbkdf2Hex(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<string> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltCopy,
      iterations,
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );
  return bytesToHex(new Uint8Array(bits));
}

/**
 * Hashes a high-entropy 64-bit random recovery code with per-code random salt + SHA-256.
 * Runs in <0.05 ms so generating 8 codes stays comfortably under Cloudflare Free's 10 ms CPU cap.
 * Format: `sha256$<saltHex>$<hashHex>`
 */
export async function hashRecoveryCode(normalizedCode: string): Promise<string> {
  const saltHex = randomHex(16);
  const digest = await sha256Hex(`${saltHex}:${normalizedCode}`);
  return `sha256$${saltHex}$${digest}`;
}

export async function verifyRecoveryCodeHash(
  normalizedCode: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "sha256") return false;
  const [, saltHex, expectedHex] = parts;
  if (!/^[0-9a-fA-F]{32}$/.test(saltHex) || !/^[0-9a-fA-F]{64}$/.test(expectedHex)) {
    return false;
  }
  const actualHex = await sha256Hex(`${saltHex}:${normalizedCode}`);
  return safeEqualBytes(hexToBytes(actualHex), hexToBytes(expectedHex));
}

export function signRpl1License(seedHex: string, payload: LicensePayload): string {
  const cleanHex = seedHex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    throw new Error("Signing key misconfigured");
  }
  const seed = Buffer.from(cleanHex, "hex");
  const keyObj = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const message = `RPL1.${payloadB64}`;
  const sig = crypto.sign(null, Buffer.from(message, "utf8"), keyObj).toString("base64url");
  return `${message}.${sig}`;
}

export function verifyRpl1Key(rawKey: string, seedHex: string): LicensePayload {
  const trimmed = rawKey.trim();
  if (trimmed.length > 2048) {
    throw new Error("INVALID_LICENSE_FORMAT");
  }
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "RPL1") {
    throw new Error("INVALID_LICENSE_FORMAT");
  }
  const cleanSeed = seedHex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(cleanSeed)) {
    throw new Error("SIGNING_NOT_CONFIGURED");
  }
  const privKey = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(cleanSeed, "hex")]),
    format: "der",
    type: "pkcs8",
  });
  const pubKey = crypto.createPublicKey(privKey);
  const [, payloadB64, sigB64] = parts;
  const ok = crypto.verify(
    null,
    Buffer.from(`RPL1.${payloadB64}`, "utf8"),
    pubKey,
    Buffer.from(sigB64, "base64url")
  );
  if (!ok) {
    throw new Error("INVALID_LICENSE_SIGNATURE");
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new Error("INVALID_LICENSE_PAYLOAD");
  }
  const obj = payload as Partial<LicensePayload> | null;
  if (!obj || obj.v !== 1 || !obj.email || !obj.tier) {
    throw new Error("INVALID_LICENSE_PAYLOAD");
  }
  return obj as LicensePayload;
}

export function verifyEd25519SignatureHex(
  publicKeyHex: string,
  signatureHex: string,
  message: string
): boolean {
  try {
    const cleanKey = publicKeyHex.trim();
    const cleanSig = signatureHex.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(cleanKey) || !/^[0-9a-fA-F]{128}$/.test(cleanSig)) {
      return false;
    }
    const pubKey = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(cleanKey, "hex")]),
      format: "der",
      type: "spki",
    });
    return crypto.verify(
      null,
      Buffer.from(message, "utf8"),
      pubKey,
      Buffer.from(cleanSig, "hex")
    );
  } catch {
    return false;
  }
}

export async function verifyWebAuthnP256Signature(
  publicKeySpkiB64u: string,
  signedPayload: Uint8Array,
  signatureB64u: string
): Promise<boolean> {
  try {
    const spki = Buffer.from(publicKeySpkiB64u, "base64url");
    const pubKey = crypto.createPublicKey({ key: spki, format: "der", type: "spki" });
    return crypto.verify(
      "sha256",
      signedPayload,
      pubKey,
      Buffer.from(signatureB64u, "base64url")
    );
  } catch {
    return false;
  }
}

export function validateP256Spki(publicKeySpkiB64u: string): boolean {
  try {
    crypto.createPublicKey({
      key: Buffer.from(publicKeySpkiB64u, "base64url"),
      format: "der",
      type: "spki",
    });
    return true;
  } catch {
    return false;
  }
}
