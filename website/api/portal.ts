import crypto from "node:crypto";
import { get as blobGet, put as blobPut } from "@vercel/blob";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SESSION_COOKIE = "replacer_session";
const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BODY_BYTES = 2.5 * 1024 * 1024;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 128;
const MIN_SESSION_SECRET_LEN = 32;
const MAX_WRITE_RETRIES = 3;
const RATE_LIMIT_WINDOW_SECS = 15 * 60;
const PRIVACY_POLICY_VERSION = "2026-12-15";

const RATE_LIMITS: Record<string, number> = {
  login: 10,
  login_with_key: 10,
  register: 5,
  get_license_key: 20,
  save_backup: 10,
  download_backup: 30,
  register_device: 20,
  remove_device: 20,
  generate_recovery_codes: 5,
  recover_with_code: 5,
  recover_with_license_and_payment: 5,
  passkey_register_options: 10,
  passkey_register_verify: 10,
  passkey_auth_options: 10,
  passkey_auth_verify: 10,
};

const RECOVERY_CODE_COUNT = 8;
const WEBAUTHN_CHALLENGE_TTL_SECS = 5 * 60;

interface LicensePayload {
  v: 1;
  id: string;
  email: string;
  tier: "pro" | "team";
  seats: number;
  issued_at: string;
  updates_until: string | null;
}

interface DeviceEntry {
  id: string;
  label: string;
  activatedAt: string;
}

interface BackupRecord {
  updatedAt: string;
  macroCount: number;
  wordGuardCount: number;
  appRuleCount: number;
  data: unknown;
}

interface RecoveryCodeEntry {
  id: string;
  hash: string;
  usedAt: string | null;
}

interface PasskeyEntry {
  id: string;
  publicKeySpki: string;
  counter: number;
  createdAt: string;
  transports?: string[];
}

interface WebAuthnChallenge {
  challenge: string;
  purpose: "register" | "authenticate";
  expiresAt: number;
}

interface AccountRecord {
  email: string;
  passwordHash?: string;
  sessionVersion?: number;
  createdAt: string;
  privacyAcceptedAt?: string;
  privacyPolicyVersion?: string;
  licenseKey?: string;
  licensePayload?: LicensePayload;
  paymentId?: string;
  devices: DeviceEntry[];
  backup?: BackupRecord;
  recoveryCodes?: RecoveryCodeEntry[];
  passkeys?: PasskeyEntry[];
  webauthnChallenge?: WebAuthnChallenge;
}

interface RateLimitRecord {
  windowStart: number;
  count: number;
}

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

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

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

function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

function accountBlobPath(email: string): string {
  const hash = crypto.createHash("sha256").update(email).digest("hex");
  return `portal/accounts/${hash}.json`;
}

function getSessionSecret(): string {
  const secret = String(process.env.PORTAL_SESSION_SECRET ?? "").trim();
  if (!secret || secret.length < MIN_SESSION_SECRET_LEN) {
    throw new HttpError(500, "Portal authentication is not configured.");
  }
  return secret;
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>(["https://replacer.space", "https://www.replacer.space"]);
  const vercelUrl = String(process.env.VERCEL_URL ?? "").trim();
  if (vercelUrl) {
    origins.add(`https://${vercelUrl.replace(/^https?:\/\//, "")}`);
  }
  const extra = String(process.env.PORTAL_ALLOWED_ORIGINS ?? "").trim();
  if (extra) {
    for (const part of extra.split(",")) {
      const cleaned = part.trim().replace(/\/+$/, "");
      if (cleaned) origins.add(cleaned);
    }
  }
  return origins;
}

function headerValue(req: any, name: string): string | undefined {
  const val = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === "string" ? val : undefined;
}

function isAllowedOrigin(req: any): boolean {
  const rawOrigin = headerValue(req, "origin");
  const rawReferer = headerValue(req, "referer");
  const candidate = rawOrigin?.trim() || (rawReferer ? safeOriginFromUrl(rawReferer) : "");
  if (!candidate) {
    return false;
  }
  const allowed = getAllowedOrigins();
  if (allowed.has(candidate)) {
    return true;
  }
  if (process.env.NODE_ENV !== "production") {
    try {
      const u = new URL(candidate);
      if (u.hostname === "localhost" || u.hostname === "127.0.0.1") {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function safeOriginFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

function getClientIp(req: any): string {
  // Prefer Vercel edge-set headers over client-modifiable X-Forwarded-For.
  const vercelForwarded = headerValue(req, "x-vercel-forwarded-for");
  if (vercelForwarded) {
    return vercelForwarded.split(",")[0].trim() || "unknown";
  }
  const realIp = headerValue(req, "x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  const forwarded = headerValue(req, "x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim() || "unknown";
  }
  return String(req.socket?.remoteAddress ?? "unknown");
}

function parseCookies(req: any): Record<string, string> {
  const raw = String(req.headers?.cookie ?? "");
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = "";
    }
  }
  return out;
}

function signSessionToken(email: string, nowSecs: number, sessionVersion: number): string {
  const exp = nowSecs + 60 * 60 * 24 * 30;
  const body = Buffer.from(
    JSON.stringify({ email, exp, ver: sessionVersion }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(
  token: string | undefined,
  nowSecs: number
): { email: string; ver: number } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(body)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof parsed?.email !== "string" || typeof parsed?.exp !== "number") return null;
    if (parsed.exp < nowSecs) return null;
    const ver = typeof parsed?.ver === "number" && Number.isInteger(parsed.ver) ? parsed.ver : 1;
    return { email: normalizeEmail(parsed.email), ver };
  } catch {
    return null;
  }
}

function setSessionCookie(res: any, email: string, nowSecs: number, sessionVersion = 1) {
  const token = signSessionToken(email, nowSecs, sessionVersion);
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`
  );
}

function clearSessionCookie(res: any) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
  );
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function verifyRpl1KeyServer(rawKey: string): LicensePayload {
  const trimmed = rawKey.trim();
  if (trimmed.length > 2048) {
    throw new HttpError(400, "License key is invalid.");
  }
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "RPL1") {
    throw new HttpError(400, "Expected a valid RPL1 license key.");
  }
  const seedHex = String(process.env.REPLACER_ED25519_PRIVATE_KEY ?? "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(seedHex)) {
    throw new HttpError(500, "License verification is not configured.");
  }
  const privKey = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(seedHex, "hex")]),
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
    throw new HttpError(401, "License key signature verification failed.");
  }
  let payload: any;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new HttpError(400, "License payload is malformed.");
  }
  if (payload?.v !== 1 || !payload?.email || !payload?.tier) {
    throw new HttpError(400, "License payload is malformed.");
  }
  return payload as LicensePayload;
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeRecoveryCode(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function generateRecoveryCodeList(): { plaintext: string[]; entries: RecoveryCodeEntry[] } {
  const plaintext: string[] = [];
  const entries: RecoveryCodeEntry[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const rawHex = crypto.randomBytes(8).toString("hex").toUpperCase();
    const formatted = `${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}-${rawHex.slice(12, 16)}`;
    plaintext.push(formatted);
    entries.push({
      id: crypto.randomBytes(4).toString("hex"),
      hash: hashPassword(normalizeRecoveryCode(formatted)),
      usedAt: null,
    });
  }
  return { plaintext, entries };
}

function matchesStoredPaymentId(account: AccountRecord, providedPaymentId: string): boolean {
  const candidate = providedPaymentId.trim();
  if (!candidate || candidate.length > 128) return false;

  const acceptable: string[] = [];
  if (account.paymentId) {
    acceptable.push(account.paymentId.trim());
  }
  if (account.licensePayload?.id) {
    const fullId = account.licensePayload.id.trim();
    acceptable.push(fullId);
    if (fullId.startsWith("lic_") && fullId.length > 4) {
      acceptable.push(fullId.slice(4));
    }
  }
  if (acceptable.length === 0) return false;

  let matched = false;
  for (const expected of acceptable) {
    if (safeEqualStrings(candidate, expected)) {
      matched = true;
    }
  }
  return matched;
}

function getRpId(req: any): string {
  const origin = headerValue(req, "origin")?.trim();
  if (origin) {
    try {
      return new URL(origin).hostname;
    } catch {
      // fall through to default
    }
  }
  return "replacer.space";
}

function parseAndVerifyClientData(
  clientDataB64u: string,
  expectedType: "webauthn.create" | "webauthn.get",
  expectedChallenge: string
): boolean {
  if (!clientDataB64u || clientDataB64u.length > 4096) return false;
  let parsed: any;
  try {
    const raw = Buffer.from(clientDataB64u, "base64url").toString("utf8");
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  if (parsed?.type !== expectedType) return false;
  if (typeof parsed?.challenge !== "string" || !safeEqualStrings(parsed.challenge, expectedChallenge)) {
    return false;
  }
  if (typeof parsed?.origin !== "string") return false;
  const origin = parsed.origin.trim();
  const allowed = getAllowedOrigins();
  if (allowed.has(origin)) return true;
  if (process.env.NODE_ENV !== "production") {
    try {
      const u = new URL(origin);
      return u.hostname === "localhost" || u.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeAccount(account: AccountRecord) {
  const recoveryCodesRemaining = Array.isArray(account.recoveryCodes)
    ? account.recoveryCodes.filter((c) => !c.usedAt).length
    : 0;
  return {
    email: account.email,
    createdAt: account.createdAt,
    hasLicenseKey: Boolean(account.licenseKey),
    licensePayload: account.licensePayload ?? null,
    devices: account.devices ?? [],
    passkeyCount: Array.isArray(account.passkeys) ? account.passkeys.length : 0,
    recoveryCodesRemaining,
    backupMeta: account.backup
      ? {
          updatedAt: account.backup.updatedAt,
          macroCount: account.backup.macroCount,
          wordGuardCount: account.backup.wordGuardCount,
          appRuleCount: account.backup.appRuleCount,
        }
      : null,
  };
}

function summarizeBackup(parsed: any): {
  macroCount: number;
  wordGuardCount: number;
  appRuleCount: number;
} {
  const macros = Array.isArray(parsed?.macros) ? parsed.macros.length : 0;
  const wordGuard = Array.isArray(parsed?.word_guard)
    ? parsed.word_guard.length
    : Array.isArray(parsed?.words)
      ? parsed.words.length
      : 0;
  const appRules = Array.isArray(parsed?.app_rules) ? parsed.app_rules.length : 0;
  if (!parsed || typeof parsed !== "object" || (!Array.isArray(parsed.macros) && !parsed.settings)) {
    throw new HttpError(
      400,
      "File does not look like a Replacer JSON backup (expected macros or settings)."
    );
  }
  return { macroCount: macros, wordGuardCount: wordGuard, appRuleCount: appRules };
}

function parseRequestBody(req: any): any {
  let raw = "";
  if (Buffer.isBuffer(req.body)) {
    raw = req.body.toString("utf8");
  } else if (typeof req.body === "string") {
    raw = req.body;
  } else if (req.body && typeof req.body === "object") {
    raw = JSON.stringify(req.body);
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_REQUEST_BODY_BYTES) {
    throw new HttpError(413, "Request body exceeds maximum allowed size.");
  }
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new HttpError(400, "Invalid JSON request body.");
  }
}

async function consumeRateLimit(
  store: BlobStoreAdapter,
  bucketRaw: string,
  limit: number,
  nowSecs: number
): Promise<{ allowed: boolean; retryAfterSecs: number }> {
  const hash = crypto.createHash("sha256").update(bucketRaw).digest("hex");
  const path = `portal/ratelimits/${hash}.json`;

  for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
    const existing = await store.getJson(path);
    const prev = existing?.data as RateLimitRecord | undefined;
    let windowStart = nowSecs;
    let count = 1;

    if (
      prev &&
      typeof prev.windowStart === "number" &&
      typeof prev.count === "number" &&
      nowSecs - prev.windowStart < RATE_LIMIT_WINDOW_SECS
    ) {
      windowStart = prev.windowStart;
      count = prev.count + 1;
      if (prev.count >= limit) {
        return {
          allowed: false,
          retryAfterSecs: Math.max(1, RATE_LIMIT_WINDOW_SECS - (nowSecs - windowStart)),
        };
      }
    }

    try {
      await store.putJson(
        path,
        { windowStart, count } satisfies RateLimitRecord,
        { allowOverwrite: Boolean(existing), ifMatch: existing?.etag }
      );
      return { allowed: true, retryAfterSecs: 0 };
    } catch (err) {
      if (isConflictError(err) && attempt < MAX_WRITE_RETRIES - 1) {
        continue;
      }
      throw err;
    }
  }
  return { allowed: false, retryAfterSecs: 60 };
}

async function mutateAccountWithRetry(
  store: BlobStoreAdapter,
  email: string,
  mutator: (current: AccountRecord | null) => AccountRecord
): Promise<AccountRecord> {
  const path = accountBlobPath(email);
  for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
    const existing = await store.getJson(path);
    const current = (existing?.data as AccountRecord) ?? null;
    const next = mutator(current);
    try {
      await store.putJson(path, next, {
        allowOverwrite: Boolean(existing),
        ifMatch: existing?.etag,
      });
      return next;
    } catch (err) {
      if (isConflictError(err) && attempt < MAX_WRITE_RETRIES - 1) {
        continue;
      }
      throw err;
    }
  }
  throw new HttpError(409, "Account was updated concurrently. Please try again.");
}

export function createPortalHandler(deps?: {
  store?: BlobStoreAdapter;
  now?: () => Date;
  enforceRateLimit?: boolean;
  enforcePrivacyAcceptance?: boolean;
}) {
  const store = deps?.store ?? vercelBlobStore;
  const nowFn = deps?.now ?? (() => new Date());
  const enforceRateLimit = deps?.enforceRateLimit ?? true;
  const enforcePrivacyAcceptance = deps?.enforcePrivacyAcceptance ?? true;

  return async function handler(req: any, res: any) {
    res.setHeader("Cache-Control", "no-store");

    try {
      const now = nowFn();
      const nowSecs = Math.floor(now.getTime() / 1000);

      if (req.method === "GET") {
        // Validate session secret is configured before verifying cookie.
        getSessionSecret();
        const session = verifySessionToken(parseCookies(req)[SESSION_COOKIE], nowSecs);
        if (!session) {
          return res.status(200).json({ authenticated: false });
        }
        const existing = await store.getJson(accountBlobPath(session.email));
        const account = existing?.data as AccountRecord | undefined;
        if (!account || (account.sessionVersion ?? 1) !== session.ver) {
          clearSessionCookie(res);
          return res.status(200).json({ authenticated: false });
        }
        return res.status(200).json({
          authenticated: true,
          account: sanitizeAccount(account),
        });
      }

      if (req.method !== "POST") {
        return res.status(405).json({ error: "Method not allowed" });
      }

      // Same-origin / CSRF protection for all state-changing requests.
      if (!isAllowedOrigin(req)) {
        return res.status(403).json({ error: "Invalid request origin." });
      }

      // Fail closed if PORTAL_SESSION_SECRET is missing or weak (no Ed25519 fallback).
      getSessionSecret();

      const body = parseRequestBody(req);
      const action = String(body.action ?? "").trim();
      const privacyAcceptanceRequired = new Set([
        "register", "login", "login_with_key", "recover_with_code", "recover_with_license_and_payment",
      ]);
      if (enforcePrivacyAcceptance && privacyAcceptanceRequired.has(action) &&
          (body.privacyAccepted !== true || body.privacyVersion !== PRIVACY_POLICY_VERSION)) {
        return res.status(400).json({ error: "Please accept the current Privacy Policy before continuing." });
      }

      if (action === "logout") {
        const session = verifySessionToken(parseCookies(req)[SESSION_COOKIE], nowSecs);
        if (session) {
          // Revoke all previously issued session cookies server-side.
          await mutateAccountWithRetry(store, session.email, (existing) => {
            if (!existing) {
              throw new HttpError(401, "Account not found.");
            }
            return {
              ...existing,
              sessionVersion: (existing.sessionVersion ?? 1) + 1,
            };
          }).catch(() => null);
        }
        clearSessionCookie(res);
        return res.status(200).json({ ok: true, authenticated: false });
      }

      // Serverless rate limits cover credential actions and authenticated data operations.
      if (enforceRateLimit && Object.prototype.hasOwnProperty.call(RATE_LIMITS, action)) {
        const limit = RATE_LIMITS[action];
        const ip = getClientIp(req);
        const ipResult = await consumeRateLimit(store, `${action}:ip:${ip}`, limit, nowSecs);
        if (!ipResult.allowed) {
          res.setHeader("Retry-After", String(ipResult.retryAfterSecs));
          return res.status(429).json({ error: "Too many attempts. Try again later." });
        }
        const maybeEmail = normalizeEmail(body.email);
        if (maybeEmail && maybeEmail.length <= 254) {
          const emailResult = await consumeRateLimit(
            store,
            `${action}:email:${maybeEmail}`,
            limit,
            nowSecs
          );
          if (!emailResult.allowed) {
            res.setHeader("Retry-After", String(emailResult.retryAfterSecs));
            return res.status(429).json({ error: "Too many attempts. Try again later." });
          }
        }
      }

      if (action === "register") {
        const email = normalizeEmail(body.email);
        const password = String(body.password ?? "");
        if (!email.includes("@") || !email.includes(".") || email.length > 254) {
          return res.status(400).json({ error: "Enter a valid email address." });
        }
        if (password.length < MIN_PASSWORD_LEN) {
          return res.status(400).json({ error: "Password must be at least 8 characters." });
        }
        if (password.length > MAX_PASSWORD_LEN) {
          return res.status(400).json({ error: "Password must be 128 characters or fewer." });
        }

        const record = await mutateAccountWithRetry(store, email, (existing) => {
          if (existing?.passwordHash || existing?.licenseKey) {
            throw new HttpError(
              409,
              "An account for this email already exists. Sign in with your license key or password instead."
            );
          }
          return {
            email,
            sessionVersion: 1,
            createdAt: existing?.createdAt ?? now.toISOString(),
            privacyAcceptedAt: now.toISOString(),
            privacyPolicyVersion: PRIVACY_POLICY_VERSION,
            passwordHash: hashPassword(password),
            licenseKey: existing?.licenseKey,
            licensePayload: existing?.licensePayload,
            devices: Array.isArray(existing?.devices) ? existing.devices : [],
            backup: existing?.backup,
          };
        });
        setSessionCookie(res, email, nowSecs, record.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(record) });
      }

      if (action === "login") {
        const email = normalizeEmail(body.email);
        const password = String(body.password ?? "");
        if (!email || email.length > 254 || !password || password.length > MAX_PASSWORD_LEN) {
          return res.status(401).json({ error: "Invalid email or password." });
        }
        const existing = await store.getJson(accountBlobPath(email));
        const account = existing?.data as AccountRecord | undefined;
        if (!account || !account.passwordHash || !verifyPassword(password, account.passwordHash)) {
          return res.status(401).json({ error: "Invalid email or password." });
        }
        const acceptedAccount = await mutateAccountWithRetry(store, email, (current) => {
          if (!current) throw new HttpError(401, "Invalid email or password.");
          return { ...current, privacyAcceptedAt: now.toISOString(), privacyPolicyVersion: PRIVACY_POLICY_VERSION };
        });
        setSessionCookie(res, email, nowSecs, acceptedAccount.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(acceptedAccount) });
      }

      if (action === "login_with_key") {
        const rawKey = String(body.licenseKey ?? "").trim();
        const payload = verifyRpl1KeyServer(rawKey);
        const email = normalizeEmail(payload.email);
        const record = await mutateAccountWithRetry(store, email, (existing) => {
          // Do not let an older or lower-tier key overwrite an existing Lifetime or newer license.
          const keepExistingLicense =
            Boolean(existing?.licenseKey && existing?.licensePayload) &&
            ((existing!.licensePayload!.updates_until === null && payload.updates_until !== null) ||
              existing!.licensePayload!.issued_at > payload.issued_at);
          return {
            email,
            sessionVersion: existing?.sessionVersion ?? 1,
            createdAt: existing?.createdAt ?? now.toISOString(),
            privacyAcceptedAt: now.toISOString(),
            privacyPolicyVersion: PRIVACY_POLICY_VERSION,
            passwordHash: existing?.passwordHash,
            licenseKey: keepExistingLicense ? existing!.licenseKey : rawKey,
            licensePayload: keepExistingLicense ? existing!.licensePayload : payload,
            devices: Array.isArray(existing?.devices) ? existing.devices : [],
            backup: existing?.backup,
          };
        });
        setSessionCookie(res, email, nowSecs, record.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(record) });
      }

      if (action === "recover_with_code") {
        const email = normalizeEmail(body.email);
        const normalizedCode = normalizeRecoveryCode(body.recoveryCode);
        const newPassword = String(body.newPassword ?? "");
        if (!email || email.length > 254 || normalizedCode.length < 12 || normalizedCode.length > 64) {
          return res.status(401).json({ error: "Invalid recovery code or email." });
        }
        if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
          return res
            .status(400)
            .json({ error: "Password must be between 8 and 128 characters." });
        }

        const updated = await mutateAccountWithRetry(store, email, (existing) => {
          if (!existing || !Array.isArray(existing.recoveryCodes)) {
            throw new HttpError(401, "Invalid recovery code or email.");
          }
          const idx = existing.recoveryCodes.findIndex(
            (entry) => !entry.usedAt && verifyPassword(normalizedCode, entry.hash)
          );
          if (idx === -1) {
            throw new HttpError(401, "Invalid recovery code or email.");
          }
          const nextCodes = existing.recoveryCodes.map((entry, i) =>
            i === idx ? { ...entry, usedAt: now.toISOString() } : entry
          );
          return {
            ...existing,
            passwordHash: hashPassword(newPassword),
            recoveryCodes: nextCodes,
            sessionVersion: (existing.sessionVersion ?? 1) + 1,
            privacyAcceptedAt: now.toISOString(),
            privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          };
        });
        setSessionCookie(res, email, nowSecs, updated.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(updated) });
      }

      if (action === "recover_with_license_and_payment") {
        const email = normalizeEmail(body.email);
        const rawKey = String(body.licenseKey ?? "").trim();
        const paymentId = String(body.paymentId ?? "").trim();
        const newPassword = String(body.newPassword ?? "");
        if (!email || email.length > 254 || !rawKey || !paymentId) {
          return res
            .status(401)
            .json({ error: "Recovery verification failed. Check your email, license key, and payment ID." });
        }
        if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
          return res
            .status(400)
            .json({ error: "Password must be between 8 and 128 characters." });
        }

        const payload = verifyRpl1KeyServer(rawKey);
        if (normalizeEmail(payload.email) !== email) {
          return res
            .status(401)
            .json({ error: "Recovery verification failed. Check your email, license key, and payment ID." });
        }

        const updated = await mutateAccountWithRetry(store, email, (existing) => {
          if (
            !existing ||
            !existing.licenseKey ||
            !safeEqualStrings(existing.licenseKey.trim(), rawKey) ||
            !matchesStoredPaymentId(existing, paymentId)
          ) {
            throw new HttpError(
              401,
              "Recovery verification failed. Check your email, license key, and payment ID."
            );
          }
          return {
            ...existing,
            passwordHash: hashPassword(newPassword),
            sessionVersion: (existing.sessionVersion ?? 1) + 1,
            privacyAcceptedAt: now.toISOString(),
            privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          };
        });
        setSessionCookie(res, email, nowSecs, updated.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(updated) });
      }

      if (action === "passkey_auth_options") {
        const email = normalizeEmail(body.email);
        const rpId = getRpId(req);
        const challenge = crypto.randomBytes(32).toString("base64url");
        if (!email || !email.includes("@") || email.length > 254) {
          return res.status(400).json({ error: "Enter a valid email address." });
        }
        const existing = await store.getJson(accountBlobPath(email));
        const account = existing?.data as AccountRecord | undefined;
        let allowCredentials: Array<{ type: "public-key"; id: string; transports?: string[] }> = [];
        if (account && Array.isArray(account.passkeys) && account.passkeys.length > 0) {
          allowCredentials = account.passkeys.map((pk) => ({
            type: "public-key" as const,
            id: pk.id,
            ...(pk.transports ? { transports: pk.transports } : {}),
          }));
          await mutateAccountWithRetry(store, email, (current) => {
            if (!current) {
              throw new HttpError(404, "Account not found.");
            }
            return {
              ...current,
              webauthnChallenge: {
                challenge,
                purpose: "authenticate",
                expiresAt: nowSecs + WEBAUTHN_CHALLENGE_TTL_SECS,
              },
            };
          });
        }
        return res.status(200).json({
          challenge,
          rpId,
          timeout: 60000,
          userVerification: "preferred",
          allowCredentials,
        });
      }

      if (action === "passkey_auth_verify") {
        const email = normalizeEmail(body.email);
        const credentialId = String(body.credentialId ?? "").trim();
        const clientDataJSON = String(body.clientDataJSON ?? "").trim();
        const authenticatorDataB64u = String(body.authenticatorData ?? "").trim();
        const signatureB64u = String(body.signature ?? "").trim();
        if (!email || !credentialId || !clientDataJSON || !authenticatorDataB64u || !signatureB64u) {
          return res.status(401).json({ error: "Passkey verification failed." });
        }

        const rpId = getRpId(req);
        const updated = await mutateAccountWithRetry(store, email, (existing) => {
          const ch = existing?.webauthnChallenge;
          if (
            !existing ||
            !ch ||
            ch.purpose !== "authenticate" ||
            ch.expiresAt < nowSecs ||
            !Array.isArray(existing.passkeys)
          ) {
            throw new HttpError(401, "Passkey verification failed.");
          }
          if (!parseAndVerifyClientData(clientDataJSON, "webauthn.get", ch.challenge)) {
            throw new HttpError(401, "Passkey verification failed.");
          }
          const pkIdx = existing.passkeys.findIndex((pk) => pk.id === credentialId);
          if (pkIdx === -1) {
            throw new HttpError(401, "Passkey verification failed.");
          }
          const pk = existing.passkeys[pkIdx];
          const authData = Buffer.from(authenticatorDataB64u, "base64url");
          if (authData.length < 37) {
            throw new HttpError(401, "Passkey verification failed.");
          }
          const expectedRpHash = crypto.createHash("sha256").update(rpId).digest();
          if (!crypto.timingSafeEqual(authData.subarray(0, 32), expectedRpHash)) {
            throw new HttpError(401, "Passkey verification failed.");
          }
          const flags = authData[32];
          if ((flags & 0x01) === 0) {
            throw new HttpError(401, "Passkey user presence check failed.");
          }
          const signCount = authData.readUInt32BE(33);
          if ((pk.counter > 0 || signCount > 0) && signCount <= pk.counter) {
            throw new HttpError(401, "Passkey replay detected.");
          }

          const clientDataHash = crypto
            .createHash("sha256")
            .update(Buffer.from(clientDataJSON, "base64url"))
            .digest();
          const signedPayload = Buffer.concat([authData, clientDataHash]);
          let verified = false;
          try {
            const pubKey = crypto.createPublicKey({
              key: Buffer.from(pk.publicKeySpki, "base64url"),
              format: "der",
              type: "spki",
            });
            verified = crypto.verify(
              "sha256",
              signedPayload,
              pubKey,
              Buffer.from(signatureB64u, "base64url")
            );
          } catch {
            verified = false;
          }
          if (!verified) {
            throw new HttpError(401, "Passkey verification failed.");
          }

          const nextPasskeys = existing.passkeys.map((entry, idx) =>
            idx === pkIdx ? { ...entry, counter: signCount } : entry
          );
          return {
            ...existing,
            passkeys: nextPasskeys,
            webauthnChallenge: undefined,
          };
        });
        setSessionCookie(res, email, nowSecs, updated.sessionVersion ?? 1);
        return res
          .status(200)
          .json({ ok: true, authenticated: true, account: sanitizeAccount(updated) });
      }

      const session = verifySessionToken(parseCookies(req)[SESSION_COOKIE], nowSecs);
      if (!session) {
        return res.status(401).json({ error: "Sign in required." });
      }
      const sessionCheck = await store.getJson(accountBlobPath(session.email));
      const sessionAccount = sessionCheck?.data as AccountRecord | undefined;
      if (!sessionAccount || (sessionAccount.sessionVersion ?? 1) !== session.ver) {
        clearSessionCookie(res);
        return res.status(401).json({ error: "Session expired. Sign in again." });
      }
      const sessionEmail = session.email;

      if (action === "generate_recovery_codes") {
        const { plaintext, entries } = generateRecoveryCodeList();
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          return {
            ...existing,
            recoveryCodes: entries,
          };
        });
        return res.status(200).json({
          ok: true,
          recoveryCodes: plaintext,
          account: sanitizeAccount(updated),
        });
      }

      if (action === "passkey_register_options") {
        const rpId = getRpId(req);
        const challenge = crypto.randomBytes(32).toString("base64url");
        const userId = crypto
          .createHash("sha256")
          .update(`user:${sessionEmail}`)
          .digest("base64url");
        await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          return {
            ...existing,
            webauthnChallenge: {
              challenge,
              purpose: "register",
              expiresAt: nowSecs + WEBAUTHN_CHALLENGE_TTL_SECS,
            },
          };
        });
        return res.status(200).json({
          challenge,
          rp: { name: "Replacer", id: rpId },
          user: { id: userId, name: sessionEmail, displayName: sessionEmail },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "preferred",
          },
          timeout: 60000,
        });
      }

      if (action === "passkey_register_verify") {
        const credentialId = String(body.credentialId ?? "").trim();
        const publicKeySpki = String(body.publicKeySpki ?? "").trim();
        const clientDataJSON = String(body.clientDataJSON ?? "").trim();
        const transports = Array.isArray(body.transports)
          ? body.transports
              .filter((t: unknown): t is string => typeof t === "string" && t.length <= 32)
              .slice(0, 6)
          : undefined;
        if (
          !credentialId ||
          credentialId.length > 512 ||
          !publicKeySpki ||
          publicKeySpki.length > 2048 ||
          !clientDataJSON
        ) {
          return res.status(400).json({ error: "Invalid passkey registration payload." });
        }
        try {
          crypto.createPublicKey({
            key: Buffer.from(publicKeySpki, "base64url"),
            format: "der",
            type: "spki",
          });
        } catch {
          return res.status(400).json({ error: "Invalid passkey public key." });
        }
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          const ch = existing?.webauthnChallenge;
          if (!existing || !ch || ch.purpose !== "register" || ch.expiresAt < nowSecs) {
            throw new HttpError(400, "Passkey registration challenge expired.");
          }
          if (!parseAndVerifyClientData(clientDataJSON, "webauthn.create", ch.challenge)) {
            throw new HttpError(400, "Passkey registration verification failed.");
          }
          const passkeys = Array.isArray(existing.passkeys) ? [...existing.passkeys] : [];
          if (passkeys.length >= 10) {
            throw new HttpError(400, "Maximum number of passkeys reached.");
          }
          if (passkeys.some((pk) => pk.id === credentialId)) {
            throw new HttpError(409, "This passkey is already registered.");
          }
          passkeys.push({
            id: credentialId,
            publicKeySpki,
            counter: 0,
            createdAt: now.toISOString(),
            ...(transports ? { transports } : {}),
          });
          return {
            ...existing,
            passkeys,
            webauthnChallenge: undefined,
          };
        });
        return res.status(200).json({ ok: true, account: sanitizeAccount(updated) });
      }

      if (action === "get_license_key") {
        const existing = await store.getJson(accountBlobPath(sessionEmail));
        const account = existing?.data as AccountRecord | undefined;
        if (!account?.licenseKey) {
          return res.status(404).json({ error: "No license key is attached to this account." });
        }
        return res.status(200).json({ licenseKey: account.licenseKey });
      }

      if (action === "attach_key") {
        const rawKey = String(body.licenseKey ?? "").trim();
        const payload = verifyRpl1KeyServer(rawKey);
        if (normalizeEmail(payload.email) !== sessionEmail) {
          return res
            .status(403)
            .json({ error: "This license key belongs to a different email address." });
        }
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          return {
            ...existing,
            licenseKey: rawKey,
            licensePayload: payload,
          };
        });
        return res.status(200).json({ ok: true, account: sanitizeAccount(updated) });
      }

      if (action === "save_backup") {
        const rawJson =
          typeof body.backupJson === "string"
            ? body.backupJson
            : JSON.stringify(body.backupJson ?? "");
        if (Buffer.byteLength(rawJson, "utf8") > MAX_BACKUP_BYTES) {
          return res.status(413).json({ error: "Backup file exceeds 2 MB limit." });
        }
        let parsed: any;
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          return res.status(400).json({ error: "Backup file is not valid JSON." });
        }
        const summary = summarizeBackup(parsed);
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          return {
            ...existing,
            backup: {
              updatedAt: now.toISOString(),
              ...summary,
              data: parsed,
            },
          };
        });
        return res.status(200).json({ ok: true, account: sanitizeAccount(updated) });
      }

      if (action === "download_backup") {
        const existing = await store.getJson(accountBlobPath(sessionEmail));
        const account = existing?.data as AccountRecord | undefined;
        if (!account) {
          clearSessionCookie(res);
          return res.status(401).json({ error: "Account not found." });
        }
        if (!account.backup) {
          return res.status(404).json({ error: "No cloud backup saved for this account yet." });
        }
        return res.status(200).json({
          ok: true,
          updatedAt: account.backup.updatedAt,
          backup: account.backup.data,
        });
      }

      if (action === "register_device") {
        const label = String(body.label ?? "").trim().slice(0, 60);
        if (!label) {
          return res.status(400).json({ error: "Enter a device label (e.g. Work Windows PC)." });
        }
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          const devices = Array.isArray(existing.devices) ? [...existing.devices] : [];
          const maxSeats = existing.licensePayload?.seats ?? 1;
          if (devices.length >= maxSeats) {
            throw new HttpError(
              400,
              `All ${maxSeats} seat(s) are registered. Remove an older device first.`
            );
          }
          devices.push({
            id: crypto.randomUUID().slice(0, 8),
            label,
            activatedAt: now.toISOString().slice(0, 10),
          });
          return {
            ...existing,
            devices,
          };
        });
        return res.status(200).json({ ok: true, account: sanitizeAccount(updated) });
      }

      if (action === "remove_device") {
        const deviceId = String(body.deviceId ?? "").trim();
        const updated = await mutateAccountWithRetry(store, sessionEmail, (existing) => {
          if (!existing) {
            clearSessionCookie(res);
            throw new HttpError(401, "Account not found.");
          }
          const devices = Array.isArray(existing.devices)
            ? existing.devices.filter((d) => d.id !== deviceId)
            : [];
          return {
            ...existing,
            devices,
          };
        });
        return res.status(200).json({ ok: true, account: sanitizeAccount(updated) });
      }

      return res.status(400).json({ error: "Unsupported portal action." });
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      return res.status(500).json({ error: "Portal request failed." });
    }
  };
}

export default createPortalHandler();
