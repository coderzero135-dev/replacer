import crypto from "node:crypto";
import { get, put } from "@vercel/blob";

// Disable automatic body parsing when supported so Standard Webhooks HMAC sees exact bytes.
export const config = {
  api: {
    bodyParser: false,
  },
};

// RFC 8410 PKCS#8 wrapper prefix for a 32-byte Ed25519 private seed.
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const DEFAULT_LIFETIME_PRODUCT_ID = "pdt_0Nu5JKmrmOBelXiZejdDY";
const DEFAULT_YEARLY_PRODUCT_ID = "pdt_0Nu5J46cvnE0B8Wd4OVl0";

const DODO_PAID_EVENTS = new Set([
  "payment.succeeded",
  "subscription.active",
  "subscription.renewed",
]);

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
    throw new Error("REPLACER_ED25519_PRIVATE_KEY must be a 64-char hex seed");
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
  if (Buffer.isBuffer(req.rawBody)) {
    return req.rawBody.toString("utf8");
  }
  if (typeof req.rawBody === "string") {
    return req.rawBody;
  }
  if (typeof req.body === "string") {
    return req.body;
  }
  if (req.body && typeof req.body === "object") {
    return JSON.stringify(req.body);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function headerValue(req: any, name: string): string | undefined {
  const val = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" ? val : undefined;
}

function verifyDodoStandardWebhook(
  secret: string,
  webhookId: string,
  webhookTimestamp: string,
  webhookSignature: string,
  rawBody: string
): boolean {
  const ts = Number(webhookTimestamp);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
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

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const seedHex = process.env.REPLACER_ED25519_PRIVATE_KEY;
  if (!seedHex) {
    return res.status(500).json({ error: "Signing key not configured" });
  }

  const rawBody = await readRawRequestBody(req);

  // Supports Dodo Payments Standard Webhooks, LemonSqueezy HMAC-SHA256, and Bearer token.
  const dodoSecret = process.env.DODO_WEBHOOK_SECRET;
  const lemonSecret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
  const bearerSecret = process.env.LICENSE_WEBHOOK_SECRET;

  const webhookId = headerValue(req, "webhook-id");
  const webhookTs = headerValue(req, "webhook-timestamp");
  const webhookSig = headerValue(req, "webhook-signature");
  const sigHeader = headerValue(req, "x-signature");
  const authHeader = headerValue(req, "authorization");

  let authorized = false;
  if (dodoSecret && webhookId && webhookTs && webhookSig) {
    authorized = verifyDodoStandardWebhook(dodoSecret, webhookId, webhookTs, webhookSig, rawBody);
  }
  if (!authorized && lemonSecret && sigHeader) {
    const digest = crypto.createHmac("sha256", lemonSecret).update(rawBody).digest("hex");
    if (
      sigHeader.length === digest.length &&
      crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(digest))
    ) {
      authorized = true;
    }
  }
  if (!authorized && bearerSecret && authHeader === `Bearer ${bearerSecret}`) {
    authorized = true;
  }

  if (!authorized) {
    return res.status(401).json({ error: "Unauthorized webhook request" });
  }

  try {
    const parsed = rawBody.trim() ? JSON.parse(rawBody) : {};
    const eventType = String(parsed?.type ?? parsed?.meta?.event_name ?? "").trim();
    if (
      eventType &&
      parsed?.type &&
      !DODO_PAID_EVENTS.has(eventType)
    ) {
      // Acknowledge non-paid lifecycle notifications (processing, cancelled, paused, failed) cleanly.
      return res.status(200).json({ ok: true, ignored: eventType });
    }

    const dodoData = parsed?.data && typeof parsed.data === "object" && !parsed.data.attributes
      ? parsed.data
      : null;
    const attrs = parsed?.data?.attributes ?? dodoData ?? parsed;

    const email = String(
      dodoData?.customer?.email ??
        dodoData?.billing?.email ??
        attrs?.user_email ??
        attrs?.email ??
        ""
    ).trim();
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Missing buyer email" });
    }

    const lifetimeProductId =
      process.env.DODO_PRODUCT_LIFETIME_ID || DEFAULT_LIFETIME_PRODUCT_ID;
    const yearlyProductId =
      process.env.DODO_PRODUCT_YEARLY_ID || DEFAULT_YEARLY_PRODUCT_ID;

    const productIds: string[] = [];
    if (typeof dodoData?.product_id === "string") {
      productIds.push(dodoData.product_id);
    }
    if (Array.isArray(dodoData?.product_cart)) {
      for (const item of dodoData.product_cart) {
        if (typeof item?.product_id === "string") {
          productIds.push(item.product_id);
        }
      }
    }

    const variantName = String(
      attrs?.first_order_item?.variant_name ?? attrs?.plan ?? attrs?.tier ?? ""
    ).toLowerCase();

    const matchedLifetime = productIds.includes(lifetimeProductId);
    const matchedYearly = productIds.includes(yearlyProductId);
    const isTeam = variantName.includes("team");
    const isYearly =
      matchedYearly ||
      (!matchedLifetime &&
        (Boolean(dodoData?.subscription_id) ||
          eventType.startsWith("subscription.") ||
          variantName.includes("year") ||
          variantName.includes("annual") ||
          variantName.includes("pass")));

    const orderId = String(
      dodoData?.payment_id ??
        dodoData?.subscription_id ??
        parsed?.data?.id ??
        attrs?.id ??
        crypto.randomUUID()
    );

    const now = new Date();
    const issuedAt = now.toISOString().slice(0, 10);
    let updatesUntil: string | null = null;
    if (isYearly && !matchedLifetime && !variantName.includes("lifetime")) {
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
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const cleanEmail = email.toLowerCase();
      const hash = crypto.createHash("sha256").update(cleanEmail).digest("hex");
      const blobPath = `portal/accounts/${hash}.json`;
      const existing = await get(blobPath, { access: "private", useCache: false }).catch(
        () => null
      );
      const prev =
        existing && existing.statusCode === 200
          ? await new Response(existing.stream).json().catch(() => ({}))
          : {};
      await put(
        blobPath,
        JSON.stringify({
          ...prev,
          email: cleanEmail,
          createdAt: prev?.createdAt ?? new Date().toISOString(),
          licenseKey,
          licensePayload: payload,
          devices: Array.isArray(prev?.devices) ? prev.devices : [],
        }),
        {
          access: "private",
          allowOverwrite: true,
          addRandomSuffix: false,
          contentType: "application/json",
        }
      );
    }
    return res.status(200).json({ ok: true, license_key: licenseKey, payload });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to issue license",
    });
  }
}
