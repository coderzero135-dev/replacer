import {
  hmacSha256Base64,
  hmacSha256Hex,
  safeEqualStrings,
  sha256Hex,
  signRpl1License,
} from "../crypto.ts";
import type { WorkerEnv } from "../env.ts";
import type { PortalDataStore } from "../store.ts";
import type { PortalAccountRecord } from "./portal.ts";

const DEFAULT_LIFETIME_PRODUCT_ID = "pdt_0NuTbDkv4kEBlTDBuvuxJ";
const DEFAULT_YEARLY_PRODUCT_ID = "pdt_0NuTbDs7XAnF5BsnLAOWB";
const MAX_WEBHOOK_BODY_BYTES = 512 * 1024;
const REPLAY_WINDOW_SECS = 300;
const PENDING_LEASE_SECS = 60;
const MAX_ACCOUNT_WRITE_RETRIES = 3;

const DODO_PAID_EVENTS = new Set([
  "payment.succeeded",
  "subscription.active",
  "subscription.renewed",
]);

const DODO_IGNORED_EVENTS = new Set([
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

const LEMON_PAID_EVENTS = new Set([
  "order_created",
  "subscription_created",
  "subscription_payment_success",
]);

const LEMON_IGNORED_EVENTS = new Set([
  "order_refunded",
  "subscription_cancelled",
  "subscription_expired",
  "subscription_paused",
  "subscription_payment_failed",
  "subscription_payment_refunded",
]);

type WebhookProvider = "dodo" | "lemon" | "bearer";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function isWithinReplayWindow(tsSeconds: number, nowSecs: number): boolean {
  return Number.isFinite(tsSeconds) && Math.abs(nowSecs - tsSeconds) <= REPLAY_WINDOW_SECS;
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("PAYLOAD_TOO_LARGE");
  }
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

async function verifyDodoStandardWebhook(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  webhookSignature: string,
  rawBody: string,
  nowSecs: number
): Promise<boolean> {
  const ts = Number(webhookTimestamp);
  if (!isWithinReplayWindow(ts, nowSecs)) return false;
  const trimmed = secret.trim();
  const keyBytes = trimmed.startsWith("whsec_")
    ? new Uint8Array(Buffer.from(trimmed.slice("whsec_".length), "base64"))
    : new TextEncoder().encode(trimmed);
  const signedPayload = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expected = await hmacSha256Base64(keyBytes, signedPayload);

  for (const part of webhookSignature.trim().split(/\s+/)) {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) continue;
    if (safeEqualStrings(sig, expected)) return true;
  }
  return false;
}

function verifyLemonReplayTimestamp(
  request: Request,
  parsed: Record<string, any>,
  nowSecs: number
): boolean {
  const headerTs = request.headers.get("x-timestamp");
  if (headerTs) {
    return isWithinReplayWindow(Number(headerTs), nowSecs);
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
  request: Request,
  parsed: Record<string, any>,
  dodoData: Record<string, any> | null,
  attrs: Record<string, any>,
  eventType: string
): string | null {
  if (provider === "dodo") {
    if (eventType === "subscription.renewed") {
      if (dodoData?.payment_id) {
        return `dodo:payment:${String(dodoData.payment_id).trim()}`;
      }
      const deliveryId = request.headers.get("webhook-id");
      if (dodoData?.subscription_id && deliveryId) {
        return `dodo:renew:${String(dodoData.subscription_id).trim()}:${deliveryId.trim()}`;
      }
    }
    if (dodoData?.subscription_id) {
      return `dodo:sub:${String(dodoData.subscription_id).trim()}`;
    }
    if (dodoData?.payment_id) {
      return `dodo:payment:${String(dodoData.payment_id).trim()}`;
    }
    const id = request.headers.get("webhook-id");
    return id ? `dodo:${id.trim()}` : null;
  }
  if (provider === "lemon") {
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

function resolveApprovedPlan(
  provider: WebhookProvider,
  env: WorkerEnv,
  dodoData: Record<string, any> | null,
  attrs: Record<string, any>
): { plan: "yearly" | "lifetime" | "team"; isTeam: boolean } | null {
  const lifetimeProductId = String(
    env.DODO_PRODUCT_LIFETIME_ID || DEFAULT_LIFETIME_PRODUCT_ID
  ).trim();
  const yearlyProductId = String(
    env.DODO_PRODUCT_YEARLY_ID || DEFAULT_YEARLY_PRODUCT_ID
  ).trim();
  const lemonLifetimeId = String(env.LEMON_VARIANT_LIFETIME_ID ?? "").trim();
  const lemonYearlyId = String(env.LEMON_VARIANT_YEARLY_ID ?? "").trim();
  const lemonTeamId = String(env.LEMON_VARIANT_TEAM_ID ?? "").trim();

  if (provider === "dodo") {
    const productIds: string[] = [];
    if (typeof dodoData?.product_id === "string") productIds.push(dodoData.product_id.trim());
    if (Array.isArray(dodoData?.product_cart)) {
      for (const item of dodoData.product_cart) {
        if (typeof item?.product_id === "string") productIds.push(item.product_id.trim());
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

export async function handleIssueLicenseRequest(
  request: Request,
  env: WorkerEnv,
  store: PortalDataStore,
  options?: { now?: () => Date }
): Promise<Response> {
  const nowFn = options?.now ?? (() => new Date());

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const seedHex = env.REPLACER_ED25519_PRIVATE_KEY;
  if (!seedHex) {
    return jsonResponse({ error: "Signing key not configured" }, 500);
  }

  let rawBody = "";
  try {
    rawBody = await readBoundedText(request, MAX_WEBHOOK_BODY_BYTES);
  } catch (err) {
    if (err instanceof Error && err.message === "PAYLOAD_TOO_LARGE") {
      return jsonResponse({ error: "Webhook payload too large" }, 413);
    }
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const now = nowFn();
  const nowIso = now.toISOString();
  const nowSecs = Math.floor(now.getTime() / 1000);

  const dodoSecret = env.DODO_WEBHOOK_SECRET;
  const lemonSecret = env.LEMONSQUEEZY_WEBHOOK_SECRET;
  const bearerSecret = env.LICENSE_WEBHOOK_SECRET;

  const webhookId = request.headers.get("webhook-id");
  const webhookTs = request.headers.get("webhook-timestamp");
  const webhookSig = request.headers.get("webhook-signature");
  const sigHeader = request.headers.get("x-signature");
  const authHeader = request.headers.get("authorization");

  let provider: WebhookProvider | null = null;
  if (
    dodoSecret &&
    webhookId &&
    webhookTs &&
    webhookSig &&
    (await verifyDodoStandardWebhook(dodoSecret, webhookId, webhookTs, webhookSig, rawBody, nowSecs))
  ) {
    provider = "dodo";
  } else if (lemonSecret && sigHeader) {
    const digest = await hmacSha256Hex(lemonSecret, rawBody);
    if (safeEqualStrings(sigHeader.trim(), digest)) {
      provider = "lemon";
    }
  } else if (bearerSecret && authHeader) {
    if (safeEqualStrings(authHeader, `Bearer ${bearerSecret}`)) {
      provider = "bearer";
    }
  }

  if (!provider) {
    return jsonResponse({ error: "Unauthorized webhook request" }, 401);
  }

  try {
    const parsed = rawBody.trim() ? JSON.parse(rawBody) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    if (provider === "lemon" && !verifyLemonReplayTimestamp(request, parsed, nowSecs)) {
      return jsonResponse({ error: "Webhook timestamp missing or expired" }, 401);
    }

    const eventType = String(
      provider === "lemon"
        ? parsed?.meta?.event_name ?? ""
        : provider === "dodo"
          ? parsed?.type ?? ""
          : parsed?.type ?? parsed?.meta?.event_name ?? ""
    ).trim();

    if (provider === "dodo") {
      if (!eventType) return jsonResponse({ error: "Missing webhook event type" }, 400);
      if (DODO_IGNORED_EVENTS.has(eventType) || !DODO_PAID_EVENTS.has(eventType)) {
        return jsonResponse({ ok: true, ignored: eventType });
      }
    } else if (provider === "lemon") {
      if (!eventType) return jsonResponse({ error: "Missing webhook event type" }, 400);
      if (LEMON_IGNORED_EVENTS.has(eventType) || !LEMON_PAID_EVENTS.has(eventType)) {
        return jsonResponse({ ok: true, ignored: eventType });
      }
    } else if (!DODO_PAID_EVENTS.has(eventType) && !LEMON_PAID_EVENTS.has(eventType)) {
      return jsonResponse({ error: "Unsupported or missing event type" }, 400);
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
      return jsonResponse({ error: "Missing or invalid buyer email" }, 400);
    }

    const planMatch = resolveApprovedPlan(provider, env, dodoData, attrs);
    if (!planMatch) {
      return jsonResponse({ error: "Unrecognized product or variant" }, 400);
    }

    if (
      provider === "lemon" &&
      eventType === "order_created" &&
      (planMatch.plan === "yearly" || planMatch.plan === "team" || Boolean(attrs?.subscription_id))
    ) {
      return jsonResponse({ ok: true, ignored: "order_created_for_subscription" });
    }
    if (
      provider === "lemon" &&
      eventType === "subscription_payment_success" &&
      String(attrs?.billing_reason ?? "").trim().toLowerCase() === "initial"
    ) {
      return jsonResponse({ ok: true, ignored: "initial_subscription_payment" });
    }

    const idempotencyKey = extractIdempotencyKey(
      provider,
      request,
      parsed,
      dodoData,
      attrs,
      eventType
    );
    if (!idempotencyKey) {
      return jsonResponse({ error: "Missing provider event/payment ID" }, 400);
    }

    const eventHash = await sha256Hex(idempotencyKey);
    const claim = await store.claimWebhookEvent(
      eventHash,
      provider,
      eventType,
      nowIso,
      PENDING_LEASE_SECS,
      now.getTime()
    );
    if (claim === "duplicate") {
      return jsonResponse({ ok: true, duplicate: true });
    }
    if (claim === "in_progress") {
      return jsonResponse({ error: "Event is already being processed" }, 409);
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

    const issuedAt = nowIso.slice(0, 10);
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

    try {
      let saved = false;
      for (let attempt = 0; attempt < MAX_ACCOUNT_WRITE_RETRIES; attempt++) {
        const existing = await store.getAccount<PortalAccountRecord>(email);
        const prev = existing?.data;
        const nextAccount: PortalAccountRecord = {
          email,
          createdAt: prev?.createdAt ?? nowIso,
          passwordHash: prev?.passwordHash,
          sessionVersion: prev?.sessionVersion ?? 1,
          licenseKey,
          licensePayload: payload,
          paymentId: orderId,
          devices: Array.isArray(prev?.devices) ? prev.devices : [],
          backupMeta: prev?.backupMeta,
          recoveryCodes: prev?.recoveryCodes,
          passkeys: prev?.passkeys,
        };
        const res = await store.saveAccount(email, nextAccount, existing?.version ?? null, nowIso);
        if (res.ok) {
          saved = true;
          break;
        }
      }
      if (!saved) {
        throw new Error("ACCOUNT_WRITE_CONFLICT");
      }

      await store.finishWebhookEvent(eventHash, "completed", provider, eventType, payload.id, nowIso);
    } catch (err) {
      await store
        .finishWebhookEvent(eventHash, "failed", provider, eventType, null, nowIso)
        .catch(() => null);
      throw err;
    }

    console.log(
      JSON.stringify({
        message: "license issued",
        provider,
        eventType,
        licenseId: payload.id,
        tier: payload.tier,
      })
    );

    return jsonResponse({
      ok: true,
      license_id: payload.id,
      tier: payload.tier,
      seats: payload.seats,
      issued_at: payload.issued_at,
      updates_until: payload.updates_until,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "issue-license failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonResponse({ error: "Failed to process webhook" }, 500);
  }
}
