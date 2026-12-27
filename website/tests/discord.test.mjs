import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import { createDiscordHandler } from "../api/discord.ts";

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ format: "der", type: "spki" });
  const rawPubHex = spkiDer.subarray(spkiDer.length - 32).toString("hex");
  return { rawPubHex, privateKey };
}

function sign(privateKey, timestamp, rawBody) {
  return crypto
    .sign(null, Buffer.from(`${timestamp}${rawBody}`, "utf8"), privateKey)
    .toString("hex");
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

test("discord endpoint rejects invalid signature with 401", async () => {
  const { rawPubHex } = makeKeypair();
  const handler = createDiscordHandler(rawPubHex);
  const res = makeMockRes();
  const ts = String(Math.floor(Date.now() / 1000));
  await handler(
    {
      method: "POST",
      rawBody: JSON.stringify({ type: 1 }),
      headers: {
        "x-signature-ed25519": "00".repeat(64),
        "x-signature-timestamp": ts,
      },
    },
    res
  );
  assert.equal(res.statusCode, 401);
});

test("discord endpoint responds to PING verification handshake", async () => {
  const { rawPubHex, privateKey } = makeKeypair();
  const handler = createDiscordHandler(rawPubHex);
  const rawBody = JSON.stringify({ type: 1 });
  const ts = String(Math.floor(Date.now() / 1000));
  const res = makeMockRes();
  await handler(
    {
      method: "POST",
      rawBody,
      headers: {
        "x-signature-ed25519": sign(privateKey, ts, rawBody),
        "x-signature-timestamp": ts,
      },
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { type: 1 });
});

test("discord endpoint returns branded embeds for all helper slash commands", async () => {
  const { rawPubHex, privateKey } = makeKeypair();
  const handler = createDiscordHandler(rawPubHex);
  const ts = String(Math.floor(Date.now() / 1000));

  let interactionId = 1;
  for (const name of [
    "download",
    "checksum",
    "pricing",
    "faq",
    "shortcut",
    "privacy",
    "security",
    "support",
  ]) {
    const rawBody = JSON.stringify({ type: 2, id: String(interactionId++), data: { name } });
    const res = makeMockRes();
    await handler(
      {
        method: "POST",
        rawBody,
        headers: {
          "x-signature-ed25519": sign(privateKey, ts, rawBody),
          "x-signature-timestamp": ts,
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.type, 4);
    assert.ok(res.body.data.embeds[0].title.length > 0);
    if (name === "security") {
      assert.equal(res.body.data.flags, 64);
    }
  }
});
