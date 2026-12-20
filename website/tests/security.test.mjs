import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createIssueLicenseHandler } from "../api/issue-license.ts";
import { createPortalHandler } from "../api/portal.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_ED25519_SEED = crypto.randomBytes(32).toString("hex");
const TEST_DODO_SECRET = "whsec_" + crypto.randomBytes(24).toString("base64");
const TEST_LEMON_SECRET = "lemon_test_secret_123456";
const TEST_SESSION_SECRET = crypto.randomBytes(32).toString("hex");

function makeMemoryStore() {
  const blobs = new Map();
  let seq = 1;
  return {
    blobs,
    async getJson(key) {
      const entry = blobs.get(key);
      if (!entry) return null;
      return { data: structuredClone(entry.data), etag: entry.etag };
    },
    async putJson(key, data, opts) {
      const existing = blobs.get(key);
      if (!opts.allowOverwrite && existing) {
        const err = new Error("Blob already exists (409 conflict)");
        err.name = "BlobPreconditionFailedError";
        throw err;
      }
      if (opts.ifMatch && (!existing || existing.etag !== opts.ifMatch)) {
        const err = new Error("ETag precondition failed (412)");
        err.name = "BlobPreconditionFailedError";
        throw err;
      }
      blobs.set(key, { data: structuredClone(data), etag: `etag-${seq++}` });
    },
  };
}

function makeMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function signDodo(secret, id, ts, rawBody) {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const sig = crypto.createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return `v1,${sig}`;
}

function signLemon(secret, rawBody) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

test("webhook gates missing and unsupported Dodo events", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  const store = makeMemoryStore();
  const now = new Date("2026-12-20T07:00:00Z");
  const nowSecs = Math.floor(now.getTime() / 1000);
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  // Missing event type -> 400
  const rawMissing = JSON.stringify({ data: { customer: { email: "buyer@example.com" } } });
  const resMissing = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: rawMissing,
      headers: {
        "webhook-id": "msg_missing",
        "webhook-timestamp": String(nowSecs),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_missing", nowSecs, rawMissing),
      },
    },
    resMissing
  );
  assert.equal(resMissing.statusCode, 400);

  // Unsupported event type -> 200 ignored, nothing stored
  const rawUnsupported = JSON.stringify({
    type: "customer.created",
    data: { customer: { email: "buyer@example.com" } },
  });
  const resUnsupported = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: rawUnsupported,
      headers: {
        "webhook-id": "msg_unknown",
        "webhook-timestamp": String(nowSecs),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_unknown", nowSecs, rawUnsupported),
      },
    },
    resUnsupported
  );
  assert.equal(resUnsupported.statusCode, 200);
  assert.equal(resUnsupported.body.ignored, "customer.created");
  assert.equal(store.blobs.size, 0);
});

test("webhook issues once, hides raw license_key, and deduplicates replays", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  const store = makeMemoryStore();
  let now = new Date("2026-12-20T07:00:00Z");
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  const body = JSON.stringify({
    type: "payment.succeeded",
    data: {
      payment_id: "pay_123",
      product_id: "pdt_0NuTbDs7XAnF5BsnLAOWB",
      customer: { email: "buyer@example.com" },
    },
  });
  const ts1 = Math.floor(now.getTime() / 1000);
  const req1 = {
    method: "POST",
    rawBody: body,
    headers: {
      "webhook-id": "msg_paid_1",
      "webhook-timestamp": String(ts1),
      "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_paid_1", ts1, body),
    },
  };
  const res1 = makeMockRes();
  await handler(req1, res1);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.body.ok, true);
  assert.equal(res1.body.license_key, undefined);
  assert.equal(res1.body.updates_until, "2027-12-20");

  // Replay 10 days later with the same webhook-id must NOT reissue or extend updates_until
  now = new Date("2026-12-30T07:00:00Z");
  const ts2 = Math.floor(now.getTime() / 1000);
  const req2 = {
    method: "POST",
    rawBody: body,
    headers: {
      "webhook-id": "msg_paid_1",
      "webhook-timestamp": String(ts2),
      "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_paid_1", ts2, body),
    },
  };
  const res2 = makeMockRes();
  await handler(req2, res2);
  assert.equal(res2.statusCode, 200);
  assert.equal(res2.body.duplicate, true);
});

test("LemonSqueezy webhook rejects stale replay timestamps", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = TEST_LEMON_SECRET;
  const store = makeMemoryStore();
  const now = new Date("2026-12-20T07:00:00Z");
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  const body = JSON.stringify({
    meta: { event_name: "order_created", event_created_at: "2026-12-20T06:00:00Z" },
    data: { id: "ord_1", attributes: { user_email: "buyer@example.com" } },
  });
  const res = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: body,
      headers: { "x-signature": signLemon(TEST_LEMON_SECRET, body) },
    },
    res
  );
  assert.equal(res.statusCode, 401);
});

test("portal refuses to fall back to Ed25519 key when PORTAL_SESSION_SECRET is missing", async () => {
  delete process.env.PORTAL_SESSION_SECRET;
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  const handler = createPortalHandler({ store: makeMemoryStore() });
  const res = makeMockRes();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 500);
});

test("portal enforces Origin checks, password length limits, and rate limits", async () => {
  process.env.PORTAL_SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.NODE_ENV = "production";
  const store = makeMemoryStore();
  const handler = createPortalHandler({
    store,
    now: () => new Date("2026-12-20T07:00:00Z"),
  });

  // Cross-origin POST -> 403
  const resOrigin = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://evil.example", "x-forwarded-for": "1.2.3.4" },
      body: { action: "login", email: "a@example.com", password: "password123" },
    },
    resOrigin
  );
  assert.equal(resOrigin.statusCode, 403);

  // Oversized password -> 400
  const resLongPw = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space", "x-forwarded-for": "5.6.7.8" },
      body: { action: "register", email: "u@example.com", password: "x".repeat(200) },
    },
    resLongPw
  );
  assert.equal(resLongPw.statusCode, 400);

  // Rate limit login after 10 attempts -> 429 with Retry-After
  for (let i = 0; i < 10; i++) {
    const r = makeMockRes();
    await handler(
      {
        method: "POST",
        headers: { origin: "https://replacer.space", "x-forwarded-for": "9.9.9.9" },
        body: { action: "login", email: "rl@example.com", password: "wrongpassword" },
      },
      r
    );
    assert.equal(r.statusCode, 401);
  }
  const resBlocked = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space", "x-forwarded-for": "9.9.9.9" },
      body: { action: "login", email: "rl@example.com", password: "wrongpassword" },
    },
    resBlocked
  );
  assert.equal(resBlocked.statusCode, 429);
  assert.ok(resBlocked.headers["retry-after"]);
});

test("vercel.json includes HSTS, Permissions-Policy, and object-src 'none'", () => {
  const cfgPath = path.join(__dirname, "..", "vercel.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  const headers = Object.fromEntries(cfg.headers[0].headers.map((h) => [h.key, h.value]));
  assert.match(headers["Strict-Transport-Security"], /max-age=63072000/);
  assert.match(headers["Strict-Transport-Security"], /includeSubDomains/);
  assert.match(headers["Permissions-Policy"], /camera=\(\)/);
  assert.match(headers["Permissions-Policy"], /microphone=\(\)/);
  assert.match(headers["Content-Security-Policy"], /object-src 'none'/);
  assert.match(headers["Content-Security-Policy"], /https:\/\/fonts\.googleapis\.com/);
  assert.match(headers["Content-Security-Policy"], /https:\/\/checkout\.dodopayments\.com/);
});
