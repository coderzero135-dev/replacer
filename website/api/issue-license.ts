import crypto from "node:crypto";
import { get as blobGet, put as blobPut } from "@vercel/blob";

// Disable automatic body parsing when supported so Standard Webhooks HMAC sees exact bytes.
export const config = {
  api: {
    bodyParser: false,
  },
};

// RFC 8410 PKCS#8 wrapper prefix for a 32-byte Ed25519 private seed.
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const DEFAULT_LIFETIME_PRODUCT_ID = "pdt_0NuTbDkv4kEBlTDBuvuxJ";
const DEFAULT_YEARLY_PRODUCT_ID = "pdt_0NuTbDs7XAnF5BsnLAOWB";
const MAX_WEBHOOK_BODY_BYTES = 512 * 1024;
const REPLAY_WINDOW_SECS = 300;
const PENDING_LEASE_SECS = 60;
const MAX_ACCOUNT_WRITE_RETRIES = 3;

export const DODO_PAID_EVENTS = new Set([
  "payment.succeeded",
  "subscription.active",
  "subscription.renewed",
]);

export const DODO_IGNORED_EVENTS = new Set([
  "payment.processing",
  "payment.failed",
  "payment.cancelled",
  "subscription.on_hold",
  "subscription.paused",
  "subscription.cancelled",
  "subscription.expired",
  "subscription.failed",
  "refund.succeeded",
  "refund.failed",
]);

export const LEMON_PAID_EVENTS = new Set([
  "order_created",
  "subscription_created",
  "subscription_payment_success",
]);

export const LEMON_IGNORED_EVENTS = new Set([
  "order_refunded",
  "subscription_cancelled",
  "subscription_expired",
  "subscription_paused",
  "subscription_payment_failed",
  "subscription_payment_refunded",
]);

export type WebhookProvider = "dodo" | "lemon" | "bearer";

export interface BlobStoreAdapter {
  getJson(path: string): Promise<{ data: any; etag?: string } | null>;
  putJson(
    path: string,
    data: unknown,
    opts: { allowOverwrite: boolean; ifMatch?: string }
  ): Promise<void>;
}

const vercelBlobStore: BlobStoreAdapter = {
  async getJson(path) {
    const result = await blobGet(path, { access: "private", useCache: false }).catch(() => null);
    if (!result || result.statusCode !== 200) {
      return null;
    }
    const data = await new Response(result.stream).json().catch(() => null);
    if (data === null) return null;
    return { data, etag: result.blob?.etag };
  },
  async putJson(path, data, opts) {
    await blobPut(path, JSON.stringify(data), {
      access: "private",
      allowOverwrite: opts.allowOverwrite,
      addRandomSuffix: false,
      contentType: "application/json",
      ...(opts.ifMatch ? { ifMatch: opts.ifMatch } : {}),
    });
  },
};

function isConflictError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const name = err instanceof Error ? err.name.toLowerCase() : "";
  return (
    name.includes("precondition") ||
    name.includes("alreadyexists") ||
    msg.includes("precondition") ||
    msg.includes("already exists") ||
    msg.includes("conflict") ||
    msg.includes("412") ||
    msg.includes("409")
  );
}

function signRpl1License(
  seedHex: string,
  payload: {
    v: 1;
    id: string;
    email: string;
    tier: "pro" | "team";
    seats: number;
    issued_at: string;
    updates_until: string | null;
  }
): string {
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

async function readRawRequestBody(req: any): Promise<string> {
  let raw = "";
  if (Buffer.isBuffer(req.rawBody)) {
    raw = req.rawBody.toString("utf8");
  } else if (typeof req.rawBody === "string") {
    raw = req.rawBody;
  } else if (typeof req.body === "string") {
    raw = req.body;
  } else if (req.body && typeof req.body === "object") {
    raw = JSON.stringify(req.body);
  } else {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_WEBHOOK_BODY_BYTES) {
        throw new Error("PAYLOAD_TOO_LARGE");
      }
      chunks.push(buf);
    }
    raw = Buffer.concat(chunks).toString("utf8");
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  return raw;
}

function headerValue(req: any, name: string): string | undefined {
  const val = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" ? val : undefined;
}

function isWithinReplayWindow(tsSeconds: number, nowSecs: number): boolean {
  return Number.isFinite(tsSeconds) && Math.abs(nowSecs - tsSeconds) <= REPLAY_WINDOW_SECS;
}

export function verifyDodoStandardWebhook(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  webhookSignature: string,
  rawBody: string,
  nowSecs = Math.floor(Date.now() / 1000)
): boolean {
  const ts = Number(webhookTimestamp);
  if (!isWithinReplayWindow(ts, nowSecs)) {
    return false;
  }
  const trimmed = secret.trim();
  const keyBytes = trimmed.startsWith("whsec_")
    ? Buffer.from(trimmed.slice("whsec_".length), "base64")
    : Buffer.from(trimmed, "utf8");
  const signedPayload = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expected = crypto.createHmac("sha256", keyBytes).update(signedPayload).digest("base64");
  const expectedBuf = Buffer.from(expected, "utf8");

  for (const part of webhookSignature.trim().split(/\s+/)) {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) continue;
    const sigBuf = Buffer.from(sig, "utf8");
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

function verifyLemonReplayTimestamp(req: any, parsed: any, nowSecs: number): boolean {
  const headerTs = headerValue(req, "x-timestamp");
  if (headerTs) {
    const parsedTs = Number(headerTs);
    return isWithinReplayWindow(parsedTs, nowSecs);
  }
  const isoTs = parsed?.meta?.event_created_at ?? parsed?.data?.attributes?.created_at;
  if (typeof isoTs === "string" && isoTs.trim()) {
    const ms = Date.parse(isoTs);
    if (!Number.isFinite(ms)) return false;
    return isWithinReplayWindow(Math.floor(ms / 1000), nowSecs);
  }
  return false;
}

function extractIdempotencyKey(
  provider: WebhookProvider,
  req: any,
  parsed: any,
  dodoData: any,
  attrs: any,
  eventType: string
): string | null {
  if (provider === "dodo") {
    // Renewals get a distinct key per renewal payment/delivery.
    if (eventType === "subscription.renewed") {
      if (dodoData?.payment_id) {
        return `dodo:payment:${String(dodoData.payment_id).trim()}`;
      }
      const deliveryId = headerValue(req, "webhook-id");
      if (dodoData?.subscription_id && deliveryId) {
        return `dodo:renew:${String(dodoData.subscription_id).trim()}:${String(deliveryId).trim()}`;
      }
    }
    // For initial subscription purchases, prefer subscription_id so payment.succeeded (with both IDs)
    // and subscription.active (with only subscription_id) always share the same canonical key.
    if (dodoData?.subscription_id) {
      return `dodo:sub:${String(dodoData.subscription_id).trim()}`;
    }
    if (dodoData?.payment_id) {
      return `dodo:payment:${String(dodoData.payment_id).trim()}`;
    }
    const id = headerValue(req, "webhook-id");
    return id ? `dodo:${String(id).trim()}` : null;
  }
  if (provider === "lemon") {
    // Renewals carry a distinct invoice/payment record ID; initial purchases deduplicate across order_id.
    if (eventType === "subscription_payment_success") {
      const payId = parsed?.data?.id ?? attrs?.identifier;
      return payId ? `lemon:sub_pay:${String(payId).trim()}` : null;
    }
    const orderId =
      attrs?.order_id ??
      parsed?.data?.attributes?.order_id ??
      parsed?.data?.id ??
      attrs?.identifier ??
      attrs?.order_number;
    return orderId ? `lemon:order:${String(orderId).trim()}` : null;
  }
  const id = parsed?.event_id ?? parsed?.id ?? attrs?.id;
  return id ? `bearer:${String(id).trim()}` : null;
}

type PlanMatch = { plan: "yearly" | "lifetime" | "team"; isTeam: boolean };

function resolveApprovedPlan(
  provider: WebhookProvider,
  dodoData: any,
  attrs: any
): PlanMatch | null {
  const lifetimeProductId = String(
    process.env.DODO_PRODUCT_LIFETIME_ID || DEFAULT_LIFETIME_PRODUCT_ID
  ).trim();
  const yearlyProductId = String(
    process.env.DODO_PRODUCT_YEARLY_ID || DEFAULT_YEARLY_PRODUCT_ID
  ).trim();
  const lemonLifetimeId = String(process.env.LEMON_VARIANT_LIFETIME_ID ?? "").trim();
  const lemonYearlyId = String(process.env.LEMON_VARIANT_YEARLY_ID ?? "").trim();
  const lemonTeamId = String(process.env.LEMON_VARIANT_TEAM_ID ?? "").trim();

  if (provider === "dodo") {
    const productIds: string[] = [];
    if (typeof dodoData?.product_id === "string") {
      productIds.push(dodoData.product_id.trim());
    }
    if (Array.isArray(dodoData?.product_cart)) {
      for (const item of dodoData.product_cart) {
        if (typeof item?.product_id === "string") {
          productIds.push(item.product_id.trim());
        }
      }
    }
    if (productIds.length === 0) return null;
    if (lifetimeProductId && productIds.includes(lifetimeProductId)) {
      return { plan: "lifetime", isTeam: false };
    }
    if (yearlyProductId && productIds.includes(yearlyProductId)) {
      return { plan: "yearly", isTeam: false };
    }
    return null;
  }

  if (provider === "lemon") {
    const variantId = String(
      attrs?.first_order_item?.variant_id ?? attrs?.variant_id ?? ""
    ).trim();
    if (!variantId) return null;
    if (lemonLifetimeId && variantId === lemonLifetimeId) {
      return { plan: "lifetime", isTeam: false };
    }
    if (lemonYearlyId && variantId === lemonYearlyId) {
      return { plan: "yearly", isTeam: false };
    }
    if (lemonTeamId && variantId === lemonTeamId) {
      return { plan: "team", isTeam: true };
    }
    return null;
  }

  // Bearer direct issuance must explicitly specify an approved product_id.
  const explicitProductId = String(attrs?.product_id ?? dodoData?.product_id ?? "").trim();
  if (!explicitProductId) return null;
  if (lifetimeProductId && explicitProductId === lifetimeProductId) {
    return { plan: "lifetime", isTeam: false };
  }
  if (yearlyProductId && explicitProductId === yearlyProductId) {
    return { plan: "yearly", isTeam: false };
  }
  return null;
}

export function createIssueLicenseHandler(deps?: {
  store?: BlobStoreAdapter;
  now?: () => Date;
  hasBlobStore?: () => boolean;
}) {
  const store = deps?.store ?? vercelBlobStore;
  const nowFn = deps?.now ?? (() => new Date());
  const hasBlobStore = deps?.hasBlobStore ?? (() => Boolean(process.env.BLOB_READ_WRITE_TOKEN));

  return async function handler(req: any, res: any) {
    res.setHeader("Cache-Control", "no-store");

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const seedHex = process.env.REPLACER_ED25519_PRIVATE_KEY;
    if (!seedHex) {
      return res.status(500).json({ error: "Signing key not configured" });
    }
    if (!hasBlobStore()) {
      return res.status(500).json({ error: "Storage backend not configured" });
    }

    let rawBody = "";
    try {
      rawBody = await readRawRequestBody(req);
    } catch (err) {
      if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
        return res.status(413).json({ error: "Webhook payload too large" });
      }
      return res.status(400).json({ error: "Invalid request body" });
    }

    const now = nowFn();
    const nowSecs = Math.floor(now.getTime() / 1000);

    const dodoSecret = process.env.DODO_WEBHOOK_SECRET;
    const lemonSecret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
    const bearerSecret = process.env.LICENSE_WEBHOOK_SECRET;

    const webhookId = headerValue(req, "webhook-id");
    const webhookTs = headerValue(req, "webhook-timestamp");
    const webhookSig = headerValue(req, "webhook-signature");
    const sigHeader = headerValue(req, "x-signature");
    const authHeader = headerValue(req, "authorization");

    let provider: WebhookProvider | null = null;
    if (
      dodoSecret &&
      webhookId &&
      webhookTs &&
      webhookSig &&
      verifyDodoStandardWebhook(dodoSecret, webhookId, webhookTs, webhookSig, rawBody, nowSecs)
    ) {
      provider = "dodo";
    } else if (lemonSecret && sigHeader) {
      const digest = crypto.createHmac("sha256", lemonSecret).update(rawBody).digest("hex");
      const sigBuf = Buffer.from(sigHeader.trim(), "utf8");
      const digBuf = Buffer.from(digest, "utf8");
      if (sigBuf.length === digBuf.length && crypto.timingSafeEqual(sigBuf, digBuf)) {
        provider = "lemon";
      }
    } else if (bearerSecret && authHeader) {
      const expected = `Bearer ${bearerSecret}`;
      const aBuf = Buffer.from(authHeader, "utf8");
      const eBuf = Buffer.from(expected, "utf8");
      if (aBuf.length === eBuf.length && crypto.timingSafeEqual(aBuf, eBuf)) {
        provider = "bearer";
      }
    }

    if (!provider) {
      return res.status(401).json({ error: "Unauthorized webhook request" });
    }

    try {
      const parsed = rawBody.trim() ? JSON.parse(rawBody) : null;
      if (!parsed || typeof parsed !== "object") {
        return res.status(400).json({ error: "Invalid JSON payload" });
      }

      // Replay timestamp check for LemonSqueezy webhooks.
      if (provider === "lemon" && !verifyLemonReplayTimestamp(req, parsed, nowSecs)) {
        return res.status(401).json({ error: "Webhook timestamp missing or expired" });
      }

      // Explicit per-provider event gating: never issue on missing or unknown event types.
      const eventType = String(
        provider === "lemon"
          ? parsed?.meta?.event_name ?? ""
          : provider === "dodo"
            ? parsed?.type ?? ""
            : parsed?.type ?? parsed?.meta?.event_name ?? ""
      ).trim();

      if (provider === "dodo") {
        if (!eventType) {
          return res.status(400).json({ error: "Missing webhook event type" });
        }
        if (DODO_IGNORED_EVENTS.has(eventType)) {
          return res.status(200).json({ ok: true, ignored: eventType });
        }
        if (!DODO_PAID_EVENTS.has(eventType)) {
          return res.status(200).json({ ok: true, ignored: eventType });
        }
      } else if (provider === "lemon") {
        if (!eventType) {
          return res.status(400).json({ error: "Missing webhook event type" });
        }
        if (LEMON_IGNORED_EVENTS.has(eventType)) {
          return res.status(200).json({ ok: true, ignored: eventType });
        }
        if (!LEMON_PAID_EVENTS.has(eventType)) {
          return res.status(200).json({ ok: true, ignored: eventType });
        }
      } else {
        // Bearer direct issuance requires an explicit recognized paid event.
        if (!DODO_PAID_EVENTS.has(eventType) && !LEMON_PAID_EVENTS.has(eventType)) {
          return res.status(400).json({ error: "Unsupported or missing event type" });
        }
      }

      const dodoData =
        parsed?.data && typeof parsed.data === "object" && !parsed.data.attributes
          ? parsed.data
          : null;
      const attrs = parsed?.data?.attributes ?? dodoData ?? parsed;

      const email = String(
        dodoData?.customer?.email ??
          dodoData?.billing?.email ??
          attrs?.user_email ??
          attrs?.email ??
          ""
      )
        .trim()
        .toLowerCase();
      if (!email || !email.includes("@") || !email.includes(".") || email.length > 254) {
        return res.status(400).json({ error: "Missing or invalid buyer email" });
      }

      // Strict approved product/variant allowlist per provider (reject unknown products).
      const planMatch = resolveApprovedPlan(provider, dodoData, attrs);
      if (!planMatch) {
        return res.status(400).json({ error: "Unrecognized product or variant" });
      }

      // LemonSqueezy sends order_created alongside subscription_created for subscriptions,
      // and sends subscription_payment_success with billing_reason="initial" for the first charge.
      // Use subscription_created as the single canonical initial issuance event.
      if (
        provider === "lemon" &&
        eventType === "order_created" &&
        (planMatch.plan === "yearly" ||
          planMatch.plan === "team" ||
          Boolean(attrs?.subscription_id))
      ) {
        return res.status(200).json({ ok: true, ignored: "order_created_for_subscription" });
      }
      if (
        provider === "lemon" &&
        eventType === "subscription_payment_success" &&
        String(attrs?.billing_reason ?? "").trim().toLowerCase() === "initial"
      ) {
        return res.status(200).json({ ok: true, ignored: "initial_subscription_payment" });
      }

      // Recoverable durable idempotency: pending -> completed marker lifecycle.
      const idempotencyKey = extractIdempotencyKey(
        provider,
        req,
        parsed,
        dodoData,
        attrs,
        eventType
      );
      if (!idempotencyKey) {
        return res.status(400).json({ error: "Missing provider event/payment ID" });
      }

      const eventHash = crypto.createHash("sha256").update(idempotencyKey).digest("hex");
      const eventMarkerPath = `portal/webhook-events/${eventHash}.json`;

      if (hasBlobStore()) {
        const existingEvent = await store.getJson(eventMarkerPath);
        if (existingEvent) {
          const prevStatus = String(existingEvent.data?.status ?? "completed");
          if (prevStatus === "completed") {
            return res.status(200).json({ ok: true, duplicate: true });
          }
          // A previous attempt marked "failed" is immediately reclaimable (supports short 5s/25s retries).
          if (prevStatus !== "failed") {
            const startedMs = Date.parse(String(existingEvent.data?.startedAt ?? ""));
            const ageSecs = Number.isFinite(startedMs)
              ? Math.floor((now.getTime() - startedMs) / 1000)
              : PENDING_LEASE_SECS + 1;
            if (ageSecs < PENDING_LEASE_SECS) {
              return res.status(409).json({ error: "Event is already being processed" });
            }
          }
          // Reclaim failed or lease-expired pending marker with optimistic locking.
          try {
            await store.putJson(
              eventMarkerPath,
              {
                status: "pending",
                provider,
                eventType,
                startedAt: now.toISOString(),
              },
              { allowOverwrite: true, ifMatch: existingEvent.etag }
            );
          } catch (err) {
            if (isConflictError(err)) {
              return res.status(409).json({ error: "Event is already being processed" });
            }
            throw err;
          }
        } else {
          try {
            await store.putJson(
              eventMarkerPath,
              {
                status: "pending",
                provider,
                eventType,
                startedAt: now.toISOString(),
              },
              { allowOverwrite: false }
            );
          } catch (err) {
            if (isConflictError(err)) {
              return res.status(409).json({ error: "Event is already being processed" });
            }
            throw err;
          }
        }
      }

      const isTeam = planMatch.isTeam;
      const isYearly = planMatch.plan === "yearly" || planMatch.plan === "team";

      const orderId = String(
        dodoData?.payment_id ??
          dodoData?.subscription_id ??
          parsed?.data?.id ??
          attrs?.id ??
          crypto.randomUUID()
      ).slice(0, 128);

      const issuedAt = now.toISOString().slice(0, 10);
      let updatesUntil: string | null = null;
      if (isYearly) {
        const nextYear = new Date(now);
        nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
        updatesUntil = nextYear.toISOString().slice(0, 10);
      }

      const payload = {
        v: 1 as const,
        id: `lic_${orderId}`,
        email,
        tier: (isTeam ? "team" : "pro") as "pro" | "team",
        seats: isTeam ? 5 : 3,
        issued_at: issuedAt,
        updates_until: updatesUntil,
      };

      const licenseKey = signRpl1License(seedHex, payload);

      if (hasBlobStore()) {
        try {
          const accountHash = crypto.createHash("sha256").update(email).digest("hex");
          const blobPath = `portal/accounts/${accountHash}.json`;
          for (let attempt = 0; attempt < MAX_ACCOUNT_WRITE_RETRIES; attempt++) {
            const existing = await store.getJson(blobPath);
            const prev = existing?.data && typeof existing.data === "object" ? existing.data : {};
            const nextAccount = {
              ...prev,
              email,
              createdAt: prev?.createdAt ?? now.toISOString(),
              licenseKey,
              licensePayload: payload,
              devices: Array.isArray(prev?.devices) ? prev.devices : [],
            };
            try {
              await store.putJson(blobPath, nextAccount, {
                allowOverwrite: Boolean(existing),
                ifMatch: existing?.etag,
              });
              break;
            } catch (err) {
              if (isConflictError(err) && attempt < MAX_ACCOUNT_WRITE_RETRIES - 1) {
                continue;
              }
              throw err;
            }
          }

          // Only mark completed AFTER the customer's license record is durably saved.
          const currentMarker = await store.getJson(eventMarkerPath);
          await store.putJson(
            eventMarkerPath,
            {
              status: "completed",
              provider,
              eventType,
              licenseId: payload.id,
              completedAt: now.toISOString(),
            },
            { allowOverwrite: true, ifMatch: currentMarker?.etag }
          );
        } catch (err) {
          // Mark failed so short provider retries (e.g. LemonSqueezy 5s/25s) reclaim immediately.
          const currentMarker = await store.getJson(eventMarkerPath).catch(() => null);
          await store
            .putJson(
              eventMarkerPath,
              {
                status: "failed",
                provider,
                eventType,
                failedAt: now.toISOString(),
              },
              { allowOverwrite: true, ifMatch: currentMarker?.etag }
            )
            .catch(() => null);
          throw err;
        }
      }

      // Do not echo the full license key in webhook responses; buyers retrieve it in the signed-in portal.
      return res.status(200).json({
        ok: true,
        license_id: payload.id,
        tier: payload.tier,
        seats: payload.seats,
        issued_at: payload.issued_at,
        updates_until: payload.updates_until,
      });
    } catch {
      return res.status(500).json({ error: "Failed to process webhook" });
    }
  };
}

export default createIssueLicenseHandler();
