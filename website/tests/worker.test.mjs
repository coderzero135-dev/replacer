import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  hashPasswordPbkdf2,
  PBKDF2_ITERATIONS,
  signRpl1License,
  verifyPasswordPbkdf2,
} from "../worker/crypto.ts";
import { routeWorkerRequest } from "../worker/index.ts";
import { BACKUP_CHUNK_SIZE } from "../worker/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_ED25519_SEED = crypto.randomBytes(32).toString("hex");
const TEST_DODO_SECRET = "whsec_" + crypto.randomBytes(24).toString("base64");
const TEST_SESSION_SECRET = crypto.randomBytes(32).toString("hex");

function makeMemoryStore() {
  const accounts = new Map();
  const backups = new Map();
  const rateLimits = new Map();
  const events = new Map();

  return {
    accounts,
    backups,
    events,
    async getAccount(email) {
      const entry = accounts.get(email);
      return entry ? { data: structuredClone(entry.data), version: entry.version } : null;
    },
    async saveAccount(email, data, expectedVersion) {
      const existing = accounts.get(email);
      if (expectedVersion === null) {
        if (existing) return { ok: false, version: existing.version };
        accounts.set(email, { data: structuredClone(data), version: 1 });
        return { ok: true, version: 1 };
      }
      if (!existing || existing.version !== expectedVersion) {
        return { ok: false, version: existing?.version ?? 0 };
      }
      const nextVer = existing.version + 1;
      accounts.set(email, { data: structuredClone(data), version: nextVer });
      return { ok: true, version: nextVer };
    },
    async saveBackupJson(email, rawJson) {
      const chunks = [];
      for (let i = 0; i < rawJson.length; i += BACKUP_CHUNK_SIZE) {
        chunks.push(rawJson.slice(i, i + BACKUP_CHUNK_SIZE));
      }
      backups.set(email, chunks);
    },
    async loadBackupJson(email) {
      const chunks = backups.get(email);
      return chunks ? chunks.join("") : null;
    },
    async consumeRateLimit(bucketRaw, limit, windowSecs, nowSecs) {
      const existing = rateLimits.get(bucketRaw);
      if (!existing || nowSecs - existing.windowStart >= windowSecs) {
        rateLimits.set(bucketRaw, { windowStart: nowSecs, count: 1 });
        return { allowed: true, retryAfterSecs: 0 };
      }
      if (existing.count >= limit) {
        return {
          allowed: false,
          retryAfterSecs: Math.max(1, windowSecs - (nowSecs - existing.windowStart)),
        };
      }
      existing.count += 1;
      return { allowed: true, retryAfterSecs: 0 };
    },
    async getWebhookEvent(eventHash) {
      return events.get(eventHash) ?? null;
    },
    async claimWebhookEvent(eventHash, provider, eventType, nowIso, pendingLeaseSecs, nowMs) {
      const existing = events.get(eventHash);
      if (!existing) {
        events.set(eventHash, {
          status: "pending",
          provider,
          eventType,
          startedAt: nowIso,
          updatedAt: nowIso,
        });
        return "claimed";
      }
      if (existing.status === "completed") return "duplicate";
      if (existing.status === "pending") {
        const ageSecs = Math.floor((nowMs - Date.parse(existing.startedAt)) / 1000);
        if (ageSecs < pendingLeaseSecs) return "in_progress";
      }
      events.set(eventHash, {
        status: "pending",
        provider,
        eventType,
        startedAt: nowIso,
        updatedAt: nowIso,
      });
      return "claimed";
    },
    async finishWebhookEvent(eventHash, status, provider, eventType, licenseId, nowIso) {
      events.set(eventHash, {
        status,
        provider,
        eventType,
        licenseId,
        startedAt: nowIso,
        updatedAt: nowIso,
      });
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    PORTAL_SESSION_SECRET: TEST_SESSION_SECRET,
    REPLACER_ED25519_PRIVATE_KEY: TEST_ED25519_SEED,
    DODO_WEBHOOK_SECRET: TEST_DODO_SECRET,
    ASSETS: {
      async fetch() {
        return new Response("<html>spa</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      },
    },
    DB: {},
    ...overrides,
  };
}

function signDodo(secret, id, ts, rawBody) {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const sig = crypto.createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return `v1,${sig}`;
}

test("PBKDF2 password hashing stays within Cloudflare 100k iteration cap", async () => {
  assert.equal(PBKDF2_ITERATIONS, 100_000);
  const hash = await hashPasswordPbkdf2("correct-horse-battery-staple");
  assert.match(hash, /^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await verifyPasswordPbkdf2("correct-horse-battery-staple", hash), true);
  assert.equal(await verifyPasswordPbkdf2("wrong-password", hash), false);
});

test("Worker serves static _headers config with HSTS and CSP", () => {
  const headersPath = path.join(__dirname, "..", "public", "_headers");
  const raw = fs.readFileSync(headersPath, "utf8");
  assert.match(raw, /Strict-Transport-Security: max-age=63072000; includeSubDomains; preload/);
  assert.match(raw, /Permissions-Policy: camera=\(\), microphone=\(\)/);
  assert.match(raw, /Content-Security-Policy: .*object-src 'none'/);
  assert.match(raw, /https:\/\/checkout\.dodopayments\.com/);
});

test("Worker portal register, login, recovery codes, logout revocation, and chunked >1MB backup", async () => {
  const store = makeMemoryStore();
  const env = makeEnv();
  const now = new Date("2026-12-23T07:00:00Z");

  // Cross-origin blocked
  const badOrigin = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "register", email: "u@example.com", password: "password123" }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.headers.get("x-content-type-options"), "nosniff");

  // Missing privacy acceptance blocked
  const noPrivacy = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: {
        Origin: "https://replacer.space",
        "CF-Connecting-IP": "203.0.113.10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "register", email: "cf@example.com", password: "strong-password-1" }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(noPrivacy.status, 400);

  // Register
  const regRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: {
        Origin: "https://replacer.space",
        "CF-Connecting-IP": "203.0.113.10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "register",
        email: "cf@example.com",
        password: "strong-password-1",
        privacyAccepted: true,
        privacyVersion: "2026-12-15",
      }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(regRes.status, 200);
  const regJson = await regRes.json();
  assert.equal(regJson.authenticated, true);
  assert.equal(store.accounts.get("cf@example.com").data.privacyPolicyVersion, "2026-12-15");
  assert.ok(store.accounts.get("cf@example.com").data.privacyAcceptedAt);
  const cookie = regRes.headers.get("set-cookie").split(";")[0];

  // Login works with PBKDF2
  const loginRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: {
        Origin: "https://replacer.space",
        "CF-Connecting-IP": "203.0.113.10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "login",
        email: "cf@example.com",
        password: "strong-password-1",
        privacyAccepted: true,
        privacyVersion: "2026-12-15",
      }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(loginRes.status, 200);

  // Save > 1.2 MB backup JSON -> splits into 3 D1 chunks and round-trips cleanly
  const bigMacros = Array.from({ length: 1200 }, (_, i) => ({
    trigger: `t${i}`,
    body: "x".repeat(1000),
  }));
  const bigBackup = JSON.stringify({ settings: { theme: "dark" }, macros: bigMacros });
  assert.ok(bigBackup.length > 1_100_000);

  const saveRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: {
        Origin: "https://replacer.space",
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "save_backup", backupJson: bigBackup }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(saveRes.status, 200);
  assert.ok(store.backups.get("cf@example.com").length >= 3);

  const dlRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: {
        Origin: "https://replacer.space",
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "download_backup" }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(dlRes.status, 200);
  const dlJson = await dlRes.json();
  assert.equal(dlJson.backup.macros.length, 1200);

  // Recovery codes are salted SHA-256, single-use, and revoke old sessions
  const genRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: { Origin: "https://replacer.space", Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "generate_recovery_codes" }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(genRes.status, 200);
  const genJson = await genRes.json();
  assert.equal(genJson.recoveryCodes.length, 8);
  const firstCode = genJson.recoveryCodes[0];

  const storedAcct = JSON.stringify(store.accounts.get("cf@example.com").data);
  assert.equal(storedAcct.includes(firstCode), false);

  const recRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: { Origin: "https://replacer.space", "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recover_with_code",
        email: "cf@example.com",
        recoveryCode: firstCode,
        newPassword: "new-strong-password-2",
        privacyAccepted: true,
        privacyVersion: "2026-12-15",
      }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(recRes.status, 200);

  // Old cookie revoked
  const staleGet = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "GET",
      headers: { Cookie: cookie },
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal((await staleGet.json()).authenticated, false);
});

test("Worker issue-license Dodo webhook issues RPL1, stores paymentId, and deduplicates replays", async () => {
  const store = makeMemoryStore();
  const env = makeEnv();
  const now = new Date("2026-12-23T07:00:00Z");
  const ts = Math.floor(now.getTime() / 1000);

  const body = JSON.stringify({
    type: "payment.succeeded",
    data: {
      payment_id: "pay_cf_123",
      product_id: "pdt_0NuTbDkv4kEBlTDBuvuxJ",
      customer: { email: "buyer@example.com" },
    },
  });

  const res1 = await routeWorkerRequest(
    new Request("https://replacer.space/api/issue-license", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "webhook-id": "msg_cf_1",
        "webhook-timestamp": String(ts),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_cf_1", ts, body),
      },
      body,
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(res1.status, 200);
  const j1 = await res1.json();
  assert.equal(j1.ok, true);
  assert.equal(j1.license_key, undefined);
  assert.equal(store.accounts.get("buyer@example.com").data.paymentId, "pay_cf_123");

  // Replay -> duplicate
  const res2 = await routeWorkerRequest(
    new Request("https://replacer.space/api/issue-license", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "webhook-id": "msg_cf_1",
        "webhook-timestamp": String(ts),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_cf_1", ts, body),
      },
      body,
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(res2.status, 200);
  assert.equal((await res2.json()).duplicate, true);

  // Recovery with license key + payment ID succeeds
  const savedKey = store.accounts.get("buyer@example.com").data.licenseKey;
  const recRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/portal", {
      method: "POST",
      headers: { Origin: "https://replacer.space", "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recover_with_license_and_payment",
        email: "buyer@example.com",
        licenseKey: savedKey,
        paymentId: "pay_cf_123",
        newPassword: "buyer-new-password-1",
        privacyAccepted: true,
        privacyVersion: "2026-12-15",
      }),
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(recRes.status, 200);
  assert.equal((await recRes.json()).authenticated, true);
});

test("Worker Discord endpoint verifies Ed25519 signatures and responds to PING and /security", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ format: "der", type: "spki" });
  const rawPubHex = spkiDer.subarray(spkiDer.length - 32).toString("hex");
  const env = makeEnv({ DISCORD_PUBLIC_KEY: rawPubHex });
  const store = makeMemoryStore();
  const now = new Date("2026-12-23T07:00:00Z");
  const ts = String(Math.floor(now.getTime() / 1000));

  const pingBody = JSON.stringify({ type: 1 });
  const badRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/discord", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-signature-timestamp": ts,
        "x-signature-ed25519": "00".repeat(64),
      },
      body: pingBody,
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(badRes.status, 401);

  const pingSig = crypto.sign(null, Buffer.from(`${ts}${pingBody}`, "utf8"), privateKey).toString("hex");
  const pingRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/discord", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-signature-timestamp": ts,
        "x-signature-ed25519": pingSig,
      },
      body: pingBody,
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(pingRes.status, 200);
  assert.equal((await pingRes.json()).type, 1);

  const cmdBody = JSON.stringify({ type: 2, id: "123456789012345678", data: { name: "security" } });
  const cmdSig = crypto.sign(null, Buffer.from(`${ts}${cmdBody}`, "utf8"), privateKey).toString("hex");
  const cmdRes = await routeWorkerRequest(
    new Request("https://replacer.space/api/discord", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-signature-timestamp": ts,
        "x-signature-ed25519": cmdSig,
      },
      body: cmdBody,
    }),
    env,
    store,
    { now: () => now }
  );
  assert.equal(cmdRes.status, 200);
  const cmdJson = await cmdRes.json();
  assert.equal(cmdJson.data.flags, 64);
});

test("Worker falls back to ASSETS for non-API routes", async () => {
  const res = await routeWorkerRequest(new Request("https://replacer.space/"), makeEnv());
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "<html>spa</html>");

  // Sanity check exported RPL1 signer
  const key = signRpl1License(TEST_ED25519_SEED, {
    v: 1,
    id: "lic_1",
    email: "a@example.com",
    tier: "pro",
    seats: 3,
    issued_at: "2026-12-23",
    updates_until: null,
  });
  assert.ok(key.startsWith("RPL1."));
});
