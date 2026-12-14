import crypto from "node:crypto";
import { get, put } from "@vercel/blob";

// RFC 8410 PKCS#8 wrapper prefix for a 32-byte Ed25519 private seed.
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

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

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const seedHex = process.env.REPLACER_ED25519_PRIVATE_KEY;
  if (!seedHex) {
    return res.status(500).json({ error: "Signing key not configured" });
  }

  const rawBody =
    typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});

  // Supports LemonSqueezy (X-Signature HMAC-SHA256) or Bearer token webhook verification.
  const lemonSecret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
  const bearerSecret = process.env.LICENSE_WEBHOOK_SECRET;
  const sigHeader = req.headers?.["x-signature"];
  const authHeader = req.headers?.["authorization"];

  let authorized = false;
  if (lemonSecret && typeof sigHeader === "string") {
    const digest = crypto
      .createHmac("sha256", lemonSecret)
      .update(rawBody)
      .digest("hex");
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
    const parsed = typeof req.body === "string" ? JSON.parse(req.body) : req.body ?? {};
    // Normalize LemonSqueezy / generic payload
    const attrs = parsed?.data?.attributes ?? parsed;
    const email = String(attrs?.user_email ?? attrs?.email ?? "").trim();
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Missing buyer email" });
    }

    const variantName = String(
      attrs?.first_order_item?.variant_name ?? attrs?.plan ?? attrs?.tier ?? "lifetime"
    ).toLowerCase();
    const isTeam = variantName.includes("team");
    const isYearly =
      variantName.includes("year") || variantName.includes("annual") || variantName.includes("pass");
    const orderId = String(parsed?.data?.id ?? attrs?.id ?? crypto.randomUUID());

    const now = new Date();
    const issuedAt = now.toISOString().slice(0, 10);
    let updatesUntil: string | null = null;
    if (isYearly && !variantName.includes("lifetime")) {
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
