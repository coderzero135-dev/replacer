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

test("webhook rejects unapproved Dodo and LemonSqueezy products", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = TEST_LEMON_SECRET;
  process.env.LEMON_VARIANT_YEARLY_ID = "var_yearly_ok";
  const store = makeMemoryStore();
  const now = new Date("2026-12-20T07:00:00Z");
  const nowSecs = Math.floor(now.getTime() / 1000);
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  // Unapproved Dodo product_id -> 400
  const dodoBad = JSON.stringify({
    type: "payment.succeeded",
    data: {
      payment_id: "pay_bad",
      product_id: "pdt_SOME_OTHER_PRODUCT",
      customer: { email: "buyer@example.com" },
    },
  });
  const resDodo = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: dodoBad,
      headers: {
        "webhook-id": "msg_bad_pdt",
        "webhook-timestamp": String(nowSecs),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_bad_pdt", nowSecs, dodoBad),
      },
    },
    resDodo
  );
  assert.equal(resDodo.statusCode, 400);
  assert.equal(store.blobs.size, 0);

  // Unapproved LemonSqueezy variant_id -> 400
  const lemonBad = JSON.stringify({
    meta: { event_name: "order_created", event_created_at: now.toISOString() },
    data: {
      id: "ord_bad",
      attributes: {
        user_email: "buyer@example.com",
        first_order_item: { variant_id: "var_unapproved" },
      },
    },
  });
  const resLemon = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: lemonBad,
      headers: { "x-signature": signLemon(TEST_LEMON_SECRET, lemonBad) },
    },
    resLemon
  );
  assert.equal(resLemon.statusCode, 400);
  assert.equal(store.blobs.size, 0);
});

test("LemonSqueezy subscription ignores order_created and issues once via subscription_created", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = TEST_LEMON_SECRET;
  process.env.LEMON_VARIANT_YEARLY_ID = "var_yearly_ok";
  const store = makeMemoryStore();
  const now = new Date("2026-12-20T07:00:00Z");
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  const orderBody = JSON.stringify({
    meta: { event_name: "order_created", event_created_at: now.toISOString() },
    data: {
      id: "ord_sub_1",
      attributes: {
        user_email: "sub@example.com",
        first_order_item: { variant_id: "var_yearly_ok" },
      },
    },
  });
  const resOrder = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: orderBody,
      headers: { "x-signature": signLemon(TEST_LEMON_SECRET, orderBody) },
    },
    resOrder
  );
  assert.equal(resOrder.statusCode, 200);
  assert.equal(resOrder.body.ignored, "order_created_for_subscription");

  const subBody = JSON.stringify({
    meta: { event_name: "subscription_created", event_created_at: now.toISOString() },
    data: {
      id: "sub_1",
      attributes: {
        order_id: "ord_sub_1",
        user_email: "sub@example.com",
        variant_id: "var_yearly_ok",
      },
    },
  });
  const resSub = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: subBody,
      headers: { "x-signature": signLemon(TEST_LEMON_SECRET, subBody) },
    },
    resSub
  );
  assert.equal(resSub.statusCode, 200);
  assert.equal(resSub.body.ok, true);
  assert.equal(resSub.body.license_key, undefined);
});

test("webhook recovers from failed account save after pending lease expires", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  const baseStore = makeMemoryStore();
  let failAccountWriteOnce = true;
  const flakyStore = {
    blobs: baseStore.blobs,
    getJson: (k) => baseStore.getJson(k),
    async putJson(k, d, o) {
      if (k.startsWith("portal/accounts/") && failAccountWriteOnce) {
        failAccountWriteOnce = false;
        throw new Error("Simulated transient blob outage");
      }
      return baseStore.putJson(k, d, o);
    },
  };

  let now = new Date("2026-12-20T07:00:00Z");
  const handler = createIssueLicenseHandler({
    store: flakyStore,
    now: () => now,
    hasBlobStore: () => true,
  });

  const body = JSON.stringify({
    type: "payment.succeeded",
    data: {
      payment_id: "pay_retry_1",
      product_id: "pdt_0NuTbDkv4kEBlTDBuvuxJ",
      customer: { email: "retry@example.com" },
    },
  });
  const ts1 = Math.floor(now.getTime() / 1000);
  const res1 = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: body,
      headers: {
        "webhook-id": "msg_retry_1",
        "webhook-timestamp": String(ts1),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_retry_1", ts1, body),
      },
    },
    res1
  );
  assert.equal(res1.statusCode, 500);

  // Immediate retry 5 seconds later (e.g. LemonSqueezy 5s retry) reclaims "failed" marker and succeeds
  now = new Date("2026-12-20T07:00:05Z");
  const ts2 = Math.floor(now.getTime() / 1000);
  const resRetry = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: body,
      headers: {
        "webhook-id": "msg_retry_1",
        "webhook-timestamp": String(ts2),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_retry_1", ts2, body),
      },
    },
    resRetry
  );
  assert.equal(resRetry.statusCode, 200);
  assert.equal(resRetry.body.ok, true);
  assert.equal(resRetry.body.duplicate, undefined);

  // Subsequent retry after completion -> 200 duplicate: true
  const resDup = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: body,
      headers: {
        "webhook-id": "msg_retry_1",
        "webhook-timestamp": String(ts2),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "msg_retry_1", ts2, body),
      },
    },
    resDup
  );
  assert.equal(resDup.statusCode, 200);
  assert.equal(resDup.body.duplicate, true);
});

test("Dodo deduplicates distinct event types sharing one payment_id and Lemon ignores initial payment", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = TEST_LEMON_SECRET;
  process.env.LEMON_VARIANT_YEARLY_ID = "var_yearly_ok";
  const store = makeMemoryStore();
  const now = new Date("2026-12-20T07:00:00Z");
  const ts = Math.floor(now.getTime() / 1000);
  const handler = createIssueLicenseHandler({ store, now: () => now, hasBlobStore: () => true });

  const ev1 = JSON.stringify({
    type: "payment.succeeded",
    data: {
      payment_id: "pay_shared_42",
      subscription_id: "sub_shared_42",
      product_id: "pdt_0NuTbDs7XAnF5BsnLAOWB",
      customer: { email: "canon@example.com" },
    },
  });
  const res1 = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: ev1,
      headers: {
        "webhook-id": "delivery_A",
        "webhook-timestamp": String(ts),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "delivery_A", ts, ev1),
      },
    },
    res1
  );
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.body.duplicate, undefined);

  // Different event type and different delivery ID, ONLY subscription_id -> still deduplicated
  const ev2 = JSON.stringify({
    type: "subscription.active",
    data: {
      subscription_id: "sub_shared_42",
      product_id: "pdt_0NuTbDs7XAnF5BsnLAOWB",
      customer: { email: "canon@example.com" },
    },
  });
  const res2 = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: ev2,
      headers: {
        "webhook-id": "delivery_B",
        "webhook-timestamp": String(ts),
        "webhook-signature": signDodo(TEST_DODO_SECRET, "delivery_B", ts, ev2),
      },
    },
    res2
  );
  assert.equal(res2.statusCode, 200);
  assert.equal(res2.body.duplicate, true);

  // LemonSqueezy subscription_payment_success with billing_reason=initial -> ignored
  const lemonInitial = JSON.stringify({
    meta: { event_name: "subscription_payment_success", event_created_at: now.toISOString() },
    data: {
      id: "inv_init_1",
      attributes: {
        user_email: "canon@example.com",
        variant_id: "var_yearly_ok",
        billing_reason: "initial",
      },
    },
  });
  const resInit = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody: lemonInitial,
      headers: { "x-signature": signLemon(TEST_LEMON_SECRET, lemonInitial) },
    },
    resInit
  );
  assert.equal(resInit.statusCode, 200);
  assert.equal(resInit.body.ignored, "initial_subscription_payment");
});

test("webhook fails closed when BLOB_READ_WRITE_TOKEN is missing", async () => {
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.DODO_WEBHOOK_SECRET = TEST_DODO_SECRET;
  const handler = createIssueLicenseHandler({
    store: makeMemoryStore(),
    hasBlobStore: () => false,
  });
  const res = makeMockRes();
  await handler({ method: "POST", rawBody: "{}", headers: {} }, res);
  assert.equal(res.statusCode, 500);
});

function signTestRpl1(seedHex, payload) {
  const prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privKey = crypto.createPrivateKey({
    key: Buffer.concat([prefix, Buffer.from(seedHex, "hex")]),
    format: "der",
    type: "pkcs8",
  });
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const msg = `RPL1.${payloadB64}`;
  const sig = crypto.sign(null, Buffer.from(msg, "utf8"), privKey).toString("base64url");
  return `${msg}.${sig}`;
}

test("portal blocks register takeover, foreign attach_key, lifetime downgrade, and revokes sessions on logout", async () => {
  process.env.PORTAL_SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.NODE_ENV = "production";
  const store = makeMemoryStore();
  const now = new Date("2026-12-21T15:00:00Z");
  const handler = createPortalHandler({ store, now: () => now, enforceRateLimit: false });

  const aliceLifetimeKey = signTestRpl1(TEST_ED25519_SEED, {
    v: 1,
    id: "lic_alice_lt",
    email: "alice@example.com",
    tier: "pro",
    seats: 3,
    issued_at: "2026-12-01",
    updates_until: null,
  });
  const aliceYearlyKey = signTestRpl1(TEST_ED25519_SEED, {
    v: 1,
    id: "lic_alice_yr",
    email: "alice@example.com",
    tier: "pro",
    seats: 3,
    issued_at: "2026-12-15",
    updates_until: "2027-12-15",
  });

  // Pre-seed Alice's paid account with no passwordHash (as created by webhook)
  const aliceHash = crypto.createHash("sha256").update("alice@example.com").digest("hex");
  await store.putJson(
    `portal/accounts/${aliceHash}.json`,
    {
      email: "alice@example.com",
      createdAt: "2026-12-01T00:00:00Z",
      licenseKey: aliceLifetimeKey,
      licensePayload: {
        v: 1,
        id: "lic_alice_lt",
        email: "alice@example.com",
        tier: "pro",
        seats: 3,
        issued_at: "2026-12-01",
        updates_until: null,
      },
      devices: [],
    },
    { allowOverwrite: false }
  );

  // 1) Intruder cannot claim Alice's pre-created paid account via register -> 409
  const resTakeover = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space" },
      body: { action: "register", email: "alice@example.com", password: "attackerpassword1" },
    },
    resTakeover
  );
  assert.equal(resTakeover.statusCode, 409);

  // 2) Yearly key login must NOT overwrite Alice's existing Lifetime license
  const resKeyLogin = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space" },
      body: { action: "login_with_key", licenseKey: aliceYearlyKey },
    },
    resKeyLogin
  );
  assert.equal(resKeyLogin.statusCode, 200);
  assert.equal(resKeyLogin.body.account.licensePayload.updates_until, null);
  assert.equal(resKeyLogin.body.account.licenseKey, aliceLifetimeKey);

  // 3) Logout revokes Alice's copied session cookie server-side
  const aliceCookie = String(resKeyLogin.headers["set-cookie"]).split(";")[0];
  const resLogout = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space", cookie: aliceCookie },
      body: { action: "logout" },
    },
    resLogout
  );
  assert.equal(resLogout.statusCode, 200);

  const resStaleGet = makeMockRes();
  await handler({ method: "GET", headers: { cookie: aliceCookie } }, resStaleGet);
  assert.equal(resStaleGet.statusCode, 200);
  assert.equal(resStaleGet.body.authenticated, false);

  // 4) Bob cannot attach Alice's key onto Bob's account -> 403
  const resBobReg = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space" },
      body: { action: "register", email: "bob@example.com", password: "bobstrongpassword" },
    },
    resBobReg
  );
  assert.equal(resBobReg.statusCode, 200);
  const bobCookie = String(resBobReg.headers["set-cookie"]).split(";")[0];

  const resForeignKey = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: { origin: "https://replacer.space", cookie: bobCookie },
      body: { action: "attach_key", licenseKey: aliceLifetimeKey },
    },
    resForeignKey
  );
  assert.equal(resForeignKey.statusCode, 403);
});

test("portal rate limit prefers x-vercel-forwarded-for over spoofed x-forwarded-for", async () => {
  process.env.PORTAL_SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.REPLACER_ED25519_PRIVATE_KEY = TEST_ED25519_SEED;
  process.env.NODE_ENV = "production";
  const store = makeMemoryStore();
  const handler = createPortalHandler({
    store,
    now: () => new Date("2026-12-21T15:00:00Z"),
  });

  // Rotate spoofed X-Forwarded-For while keeping same edge-set x-vercel-forwarded-for -> still hits 429
  for (let i = 0; i < 10; i++) {
    const r = makeMockRes();
    await handler(
      {
        method: "POST",
        headers: {
          origin: "https://replacer.space",
          "x-vercel-forwarded-for": "203.0.113.50",
          "x-forwarded-for": `198.51.100.${i}`,
        },
        body: { action: "login_with_key", licenseKey: "invalid" },
      },
      r
    );
    assert.equal(r.statusCode, 400);
  }
  const rBlocked = makeMockRes();
  await handler(
    {
      method: "POST",
      headers: {
        origin: "https://replacer.space",
        "x-vercel-forwarded-for": "203.0.113.50",
        "x-forwarded-for": "198.51.100.99",
      },
      body: { action: "login_with_key", licenseKey: "invalid" },
    },
    rBlocked
  );
  assert.equal(rBlocked.statusCode, 429);
});
