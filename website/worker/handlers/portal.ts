import {
  base64UrlToBytes,
  bytesToBase64Url,
  hashPasswordPbkdf2,
  hashRecoveryCode,
  hmacSha256Base64Url,
  randomBase64Url,
  randomHex,
  safeEqualStrings,
  sha256Bytes,
  validateP256Spki,
  verifyPasswordPbkdf2,
  verifyRecoveryCodeHash,
  verifyRpl1Key,
  verifyWebAuthnP256Signature,
} from "../crypto.ts";
import type { LicensePayload } from "../crypto.ts";
import type { WorkerEnv } from "../env.ts";
import type { PortalDataStore } from "../store.ts";

const SESSION_COOKIE = "replacer_session";
const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BODY_BYTES = 2.5 * 1024 * 1024;
const MIN_PASSWORD_LEN = 8;
const MAX_PASSWORD_LEN = 128;
const MIN_SESSION_SECRET_LEN = 32;
const MAX_WRITE_RETRIES = 3;
const RATE_LIMIT_WINDOW_SECS = 15 * 60;
const PRIVACY_POLICY_VERSION = "2026-12-15";
const PRIVACY_ACCEPTANCE_ACTIONS = new Set([
  "register",
  "login",
  "login_with_key",
  "recover_with_code",
  "recover_with_license_and_payment",
]);
const RECOVERY_CODE_COUNT = 8;
const WEBAUTHN_CHALLENGE_TTL_SECS = 5 * 60;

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

interface DeviceEntry {
  id: string;
  label: string;
  activatedAt: string;
}

interface BackupMeta {
  updatedAt: string;
  macroCount: number;
  wordGuardCount: number;
  appRuleCount: number;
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

export interface PortalAccountRecord {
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
  backupMeta?: BackupMeta;
  recoveryCodes?: RecoveryCodeEntry[];
  passkeys?: PasskeyEntry[];
  webauthnChallenge?: WebAuthnChallenge;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

function getSessionSecret(env: WorkerEnv): string {
  const secret = String(env.PORTAL_SESSION_SECRET ?? "").trim();
  if (!secret || secret.length < MIN_SESSION_SECRET_LEN) {
    throw new HttpError(500, "Portal authentication is not configured.");
  }
  return secret;
}

function getAllowedOrigins(env: WorkerEnv): Set<string> {
  const origins = new Set<string>(["https://replacer.space", "https://www.replacer.space"]);
  const extra = String(env.PORTAL_ALLOWED_ORIGINS ?? "").trim();
  if (extra) {
    for (const part of extra.split(",")) {
      const cleaned = part.trim().replace(/\/+$/, "");
      if (cleaned) origins.add(cleaned);
    }
  }
  return origins;
}

function safeOriginFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

function isAllowedOrigin(request: Request, env: WorkerEnv): boolean {
  const rawOrigin = request.headers.get("origin");
  const rawReferer = request.headers.get("referer");
  const candidate = rawOrigin?.trim() || (rawReferer ? safeOriginFromUrl(rawReferer) : "");
  if (!candidate) return false;
  if (getAllowedOrigins(env).has(candidate)) return true;
  if (env.NODE_ENV !== "production") {
    try {
      const u = new URL(candidate);
      return u.hostname === "localhost" || u.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }
  return false;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "unknown";
  return "unknown";
}

function parseCookies(request: Request): Record<string, string> {
  const raw = request.headers.get("cookie") ?? "";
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

async function signSessionCookieHeader(
  env: WorkerEnv,
  email: string,
  nowSecs: number,
  sessionVersion: number
): Promise<string> {
  const exp = nowSecs + 60 * 60 * 24 * 30;
  const body = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify({ email, exp, ver: sessionVersion }))
  );
  const sig = await hmacSha256Base64Url(getSessionSecret(env), body);
  const token = `${body}.${sig}`;
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
}

function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function verifySessionToken(
  env: WorkerEnv,
  token: string | undefined,
  nowSecs: number
): Promise<{ email: string; ver: number } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = await hmacSha256Base64Url(getSessionSecret(env), body);
  if (!safeEqualStrings(sig, expected)) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body)));
    if (typeof parsed?.email !== "string" || typeof parsed?.exp !== "number") return null;
    if (parsed.exp < nowSecs) return null;
    const ver = typeof parsed?.ver === "number" && Number.isInteger(parsed.ver) ? parsed.ver : 1;
    return { email: normalizeEmail(parsed.email), ver };
  } catch {
    return null;
  }
}

function verifyRpl1OrThrow(rawKey: string, env: WorkerEnv): LicensePayload {
  const seedHex = String(env.REPLACER_ED25519_PRIVATE_KEY ?? "").trim();
  if (!seedHex) {
    throw new HttpError(500, "License verification is not configured.");
  }
  try {
    return verifyRpl1Key(rawKey, seedHex);
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code === "SIGNING_NOT_CONFIGURED") {
      throw new HttpError(500, "License verification is not configured.");
    }
    if (code === "INVALID_LICENSE_SIGNATURE") {
      throw new HttpError(401, "License key signature verification failed.");
    }
    throw new HttpError(400, "Expected a valid RPL1 license key.");
  }
}

function normalizeRecoveryCode(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

async function generateRecoveryCodeList(): Promise<{
  plaintext: string[];
  entries: RecoveryCodeEntry[];
}> {
  const plaintext: string[] = [];
  const entries: RecoveryCodeEntry[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const rawHex = randomHex(8).toUpperCase();
    const formatted = `${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}-${rawHex.slice(12, 16)}`;
    plaintext.push(formatted);
    entries.push({
      id: randomHex(4),
      hash: await hashRecoveryCode(normalizeRecoveryCode(formatted)),
      usedAt: null,
    });
  }
  return { plaintext, entries };
}

function matchesStoredPaymentId(account: PortalAccountRecord, providedPaymentId: string): boolean {
  const candidate = providedPaymentId.trim();
  if (!candidate || candidate.length > 128) return false;
  const acceptable: string[] = [];
  if (account.paymentId) acceptable.push(account.paymentId.trim());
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
    if (safeEqualStrings(candidate, expected)) matched = true;
  }
  return matched;
}

function getRpId(request: Request): string {
  const origin = request.headers.get("origin")?.trim();
  if (origin) {
    try {
      return new URL(origin).hostname;
    } catch {
      // fall through
    }
  }
  return "replacer.space";
}

function parseAndVerifyClientData(
  clientDataB64u: string,
  expectedType: "webauthn.create" | "webauthn.get",
  expectedChallenge: string,
  env: WorkerEnv
): boolean {
  if (!clientDataB64u || clientDataB64u.length > 4096) return false;
  let parsed: { type?: unknown; challenge?: unknown; origin?: unknown } | null;
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(clientDataB64u)));
  } catch {
    return false;
  }
  if (parsed?.type !== expectedType) return false;
  if (
    typeof parsed?.challenge !== "string" ||
    !safeEqualStrings(parsed.challenge, expectedChallenge)
  ) {
    return false;
  }
  if (typeof parsed?.origin !== "string") return false;
  const origin = parsed.origin.trim();
  if (getAllowedOrigins(env).has(origin)) return true;
  if (env.NODE_ENV !== "production") {
    try {
      const u = new URL(origin);
      return u.hostname === "localhost" || u.hostname === "127.0.0.1";
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeAccount(account: PortalAccountRecord) {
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
    backupMeta: account.backupMeta ?? null,
  };
}

function summarizeBackup(parsed: Record<string, unknown>): {
  macroCount: number;
  wordGuardCount: number;
  appRuleCount: number;
} {
  const macros = Array.isArray(parsed.macros) ? parsed.macros.length : 0;
  const wordGuard = Array.isArray(parsed.word_guard)
    ? parsed.word_guard.length
    : Array.isArray(parsed.words)
      ? parsed.words.length
      : 0;
  const appRules = Array.isArray(parsed.app_rules) ? parsed.app_rules.length : 0;
  if (!Array.isArray(parsed.macros) && !parsed.settings) {
    throw new HttpError(
      400,
      "File does not look like a Replacer JSON backup (expected macros or settings)."
    );
  }
  return { macroCount: macros, wordGuardCount: wordGuard, appRuleCount: appRules };
}

async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    throw new HttpError(413, "Request body exceeds maximum allowed size.");
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "Request body exceeds maximum allowed size.");
    }
    chunks.push(value);
  }
  if (total === 0) return {};
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const raw = new TextDecoder().decode(combined);
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new HttpError(400, "Invalid JSON request body.");
  }
}

async function mutateAccountWithRetry(
  store: PortalDataStore,
  email: string,
  nowIso: string,
  mutator: (
    current: PortalAccountRecord | null
  ) => Promise<PortalAccountRecord> | PortalAccountRecord
): Promise<PortalAccountRecord> {
  for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
    const existing = await store.getAccount<PortalAccountRecord>(email);
    const next = await mutator(existing?.data ?? null);
    const saved = await store.saveAccount(email, next, existing?.version ?? null, nowIso);
    if (saved.ok) return next;
  }
  throw new HttpError(409, "Account was updated concurrently. Please try again.");
}

export async function handlePortalRequest(
  request: Request,
  env: WorkerEnv,
  store: PortalDataStore,
  options?: { now?: () => Date; enforceRateLimit?: boolean; enforcePrivacyAcceptance?: boolean }
): Promise<Response> {
  const nowFn = options?.now ?? (() => new Date());
  const enforceRateLimit = options?.enforceRateLimit ?? true;
  const enforcePrivacyAcceptance = options?.enforcePrivacyAcceptance ?? true;

  try {
    const now = nowFn();
    const nowIso = now.toISOString();
    const nowSecs = Math.floor(now.getTime() / 1000);

    if (request.method === "GET") {
      getSessionSecret(env);
      const session = await verifySessionToken(
        env,
        parseCookies(request)[SESSION_COOKIE],
        nowSecs
      );
      if (!session) {
        return jsonResponse({ authenticated: false });
      }
      const existing = await store.getAccount<PortalAccountRecord>(session.email);
      const account = existing?.data;
      if (!account || (account.sessionVersion ?? 1) !== session.ver) {
        return jsonResponse(
          { authenticated: false },
          200,
          { "Set-Cookie": clearSessionCookieHeader() }
        );
      }
      return jsonResponse({ authenticated: true, account: sanitizeAccount(account) });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    if (!isAllowedOrigin(request, env)) {
      return jsonResponse({ error: "Invalid request origin." }, 403);
    }

    getSessionSecret(env);

    const body = await readBoundedJson(request);
    const action = String(body.action ?? "").trim();

    if (
      enforcePrivacyAcceptance &&
      PRIVACY_ACCEPTANCE_ACTIONS.has(action) &&
      (body.privacyAccepted !== true || body.privacyVersion !== PRIVACY_POLICY_VERSION)
    ) {
      return jsonResponse(
        { error: "Please accept the current Privacy Policy before continuing." },
        400
      );
    }

    if (action === "logout") {
      const session = await verifySessionToken(
        env,
        parseCookies(request)[SESSION_COOKIE],
        nowSecs
      );
      if (session) {
        await mutateAccountWithRetry(store, session.email, nowIso, (existing) => {
          if (!existing) throw new HttpError(401, "Account not found.");
          return { ...existing, sessionVersion: (existing.sessionVersion ?? 1) + 1 };
        }).catch(() => null);
      }
      return jsonResponse(
        { ok: true, authenticated: false },
        200,
        { "Set-Cookie": clearSessionCookieHeader() }
      );
    }

    if (enforceRateLimit && Object.prototype.hasOwnProperty.call(RATE_LIMITS, action)) {
      const limit = RATE_LIMITS[action];
      const ip = getClientIp(request);
      const ipResult = await store.consumeRateLimit(
        `${action}:ip:${ip}`,
        limit,
        RATE_LIMIT_WINDOW_SECS,
        nowSecs
      );
      if (!ipResult.allowed) {
        return jsonResponse(
          { error: "Too many attempts. Try again later." },
          429,
          { "Retry-After": String(ipResult.retryAfterSecs) }
        );
      }
      const maybeEmail = normalizeEmail(body.email);
      if (maybeEmail && maybeEmail.length <= 254) {
        const emailResult = await store.consumeRateLimit(
          `${action}:email:${maybeEmail}`,
          limit,
          RATE_LIMIT_WINDOW_SECS,
          nowSecs
        );
        if (!emailResult.allowed) {
          return jsonResponse(
            { error: "Too many attempts. Try again later." },
            429,
            { "Retry-After": String(emailResult.retryAfterSecs) }
          );
        }
      }
    }

    if (action === "register") {
      const email = normalizeEmail(body.email);
      const password = String(body.password ?? "");
      if (!email.includes("@") || !email.includes(".") || email.length > 254) {
        return jsonResponse({ error: "Enter a valid email address." }, 400);
      }
      if (password.length < MIN_PASSWORD_LEN) {
        return jsonResponse({ error: "Password must be at least 8 characters." }, 400);
      }
      if (password.length > MAX_PASSWORD_LEN) {
        return jsonResponse({ error: "Password must be 128 characters or fewer." }, 400);
      }
      const passwordHash = await hashPasswordPbkdf2(password);
      const record = await mutateAccountWithRetry(store, email, nowIso, (existing) => {
        if (existing?.passwordHash || existing?.licenseKey) {
          throw new HttpError(
            409,
            "An account for this email already exists. Sign in with your license key or password instead."
          );
        }
        return {
          email,
          sessionVersion: 1,
          createdAt: existing?.createdAt ?? nowIso,
          privacyAcceptedAt: nowIso,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          passwordHash,
          licenseKey: existing?.licenseKey,
          licensePayload: existing?.licensePayload,
          paymentId: existing?.paymentId,
          devices: Array.isArray(existing?.devices) ? existing.devices : [],
          backupMeta: existing?.backupMeta,
        };
      });
      const cookie = await signSessionCookieHeader(env, email, nowSecs, record.sessionVersion ?? 1);
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(record) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (action === "login") {
      const email = normalizeEmail(body.email);
      const password = String(body.password ?? "");
      if (!email || email.length > 254 || !password || password.length > MAX_PASSWORD_LEN) {
        return jsonResponse({ error: "Invalid email or password." }, 401);
      }
      const existing = await store.getAccount<PortalAccountRecord>(email);
      const account = existing?.data;
      if (!account?.passwordHash) {
        return jsonResponse({ error: "Invalid email or password." }, 401);
      }
      const valid = await verifyPasswordPbkdf2(password, account.passwordHash);
      if (!valid) {
        return jsonResponse({ error: "Invalid email or password." }, 401);
      }
      const acceptedAccount = await mutateAccountWithRetry(store, email, nowIso, (current) => {
        if (!current) throw new HttpError(401, "Invalid email or password.");
        return {
          ...current,
          privacyAcceptedAt: nowIso,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
        };
      });
      const cookie = await signSessionCookieHeader(
        env,
        email,
        nowSecs,
        acceptedAccount.sessionVersion ?? 1
      );
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(acceptedAccount) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (action === "login_with_key") {
      const rawKey = String(body.licenseKey ?? "").trim();
      const payload = verifyRpl1OrThrow(rawKey, env);
      const email = normalizeEmail(payload.email);
      const record = await mutateAccountWithRetry(store, email, nowIso, (existing) => {
        const keepExistingLicense =
          Boolean(existing?.licenseKey && existing?.licensePayload) &&
          ((existing!.licensePayload!.updates_until === null && payload.updates_until !== null) ||
            existing!.licensePayload!.issued_at > payload.issued_at);
        return {
          email,
          sessionVersion: existing?.sessionVersion ?? 1,
          createdAt: existing?.createdAt ?? nowIso,
          privacyAcceptedAt: nowIso,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
          passwordHash: existing?.passwordHash,
          licenseKey: keepExistingLicense ? existing!.licenseKey : rawKey,
          licensePayload: keepExistingLicense ? existing!.licensePayload : payload,
          paymentId: existing?.paymentId,
          devices: Array.isArray(existing?.devices) ? existing.devices : [],
          backupMeta: existing?.backupMeta,
          recoveryCodes: existing?.recoveryCodes,
          passkeys: existing?.passkeys,
        };
      });
      const cookie = await signSessionCookieHeader(env, email, nowSecs, record.sessionVersion ?? 1);
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(record) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (action === "recover_with_code") {
      const email = normalizeEmail(body.email);
      const normalizedCode = normalizeRecoveryCode(body.recoveryCode);
      const newPassword = String(body.newPassword ?? "");
      if (!email || email.length > 254 || normalizedCode.length < 12 || normalizedCode.length > 64) {
        return jsonResponse({ error: "Invalid recovery code or email." }, 401);
      }
      if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
        return jsonResponse({ error: "Password must be between 8 and 128 characters." }, 400);
      }
      const nextPasswordHash = await hashPasswordPbkdf2(newPassword);
      const updated = await mutateAccountWithRetry(store, email, nowIso, async (existing) => {
        if (!existing || !Array.isArray(existing.recoveryCodes)) {
          throw new HttpError(401, "Invalid recovery code or email.");
        }
        let matchedIdx = -1;
        for (let i = 0; i < existing.recoveryCodes.length; i++) {
          const entry = existing.recoveryCodes[i];
          if (!entry.usedAt && (await verifyRecoveryCodeHash(normalizedCode, entry.hash))) {
            matchedIdx = i;
            break;
          }
        }
        if (matchedIdx === -1) {
          throw new HttpError(401, "Invalid recovery code or email.");
        }
        const nextCodes = existing.recoveryCodes.map((entry, i) =>
          i === matchedIdx ? { ...entry, usedAt: nowIso } : entry
        );
        return {
          ...existing,
          passwordHash: nextPasswordHash,
          recoveryCodes: nextCodes,
          sessionVersion: (existing.sessionVersion ?? 1) + 1,
          privacyAcceptedAt: nowIso,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
        };
      });
      const cookie = await signSessionCookieHeader(env, email, nowSecs, updated.sessionVersion ?? 1);
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(updated) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (action === "recover_with_license_and_payment") {
      const email = normalizeEmail(body.email);
      const rawKey = String(body.licenseKey ?? "").trim();
      const paymentId = String(body.paymentId ?? "").trim();
      const newPassword = String(body.newPassword ?? "");
      if (!email || email.length > 254 || !rawKey || !paymentId) {
        return jsonResponse(
          { error: "Recovery verification failed. Check your email, license key, and payment ID." },
          401
        );
      }
      if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
        return jsonResponse({ error: "Password must be between 8 and 128 characters." }, 400);
      }
      const payload = verifyRpl1OrThrow(rawKey, env);
      if (normalizeEmail(payload.email) !== email) {
        return jsonResponse(
          { error: "Recovery verification failed. Check your email, license key, and payment ID." },
          401
        );
      }
      const nextPasswordHash = await hashPasswordPbkdf2(newPassword);
      const updated = await mutateAccountWithRetry(store, email, nowIso, (existing) => {
        if (
          !existing?.licenseKey ||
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
          passwordHash: nextPasswordHash,
          sessionVersion: (existing.sessionVersion ?? 1) + 1,
          privacyAcceptedAt: nowIso,
          privacyPolicyVersion: PRIVACY_POLICY_VERSION,
        };
      });
      const cookie = await signSessionCookieHeader(env, email, nowSecs, updated.sessionVersion ?? 1);
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(updated) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (action === "passkey_auth_options") {
      const email = normalizeEmail(body.email);
      const rpId = getRpId(request);
      const challenge = randomBase64Url(32);
      if (!email || !email.includes("@") || email.length > 254) {
        return jsonResponse({ error: "Enter a valid email address." }, 400);
      }
      const existing = await store.getAccount<PortalAccountRecord>(email);
      const account = existing?.data;
      let allowCredentials: Array<{ type: "public-key"; id: string; transports?: string[] }> = [];
      if (account && Array.isArray(account.passkeys) && account.passkeys.length > 0) {
        allowCredentials = account.passkeys.map((pk) => ({
          type: "public-key" as const,
          id: pk.id,
          ...(pk.transports ? { transports: pk.transports } : {}),
        }));
        await mutateAccountWithRetry(store, email, nowIso, (current) => {
          if (!current) throw new HttpError(404, "Account not found.");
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
      return jsonResponse({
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
        return jsonResponse({ error: "Passkey verification failed." }, 401);
      }
      const rpId = getRpId(request);
      const updated = await mutateAccountWithRetry(store, email, nowIso, async (existing) => {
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
        if (!parseAndVerifyClientData(clientDataJSON, "webauthn.get", ch.challenge, env)) {
          throw new HttpError(401, "Passkey verification failed.");
        }
        const pkIdx = existing.passkeys.findIndex((pk) => pk.id === credentialId);
        if (pkIdx === -1) throw new HttpError(401, "Passkey verification failed.");
        const pk = existing.passkeys[pkIdx];
        const authData = base64UrlToBytes(authenticatorDataB64u);
        if (authData.length < 37) throw new HttpError(401, "Passkey verification failed.");
        const expectedRpHash = await sha256Bytes(rpId);
        if (!safeEqualStrings(bytesToBase64Url(authData.subarray(0, 32)), bytesToBase64Url(expectedRpHash))) {
          throw new HttpError(401, "Passkey verification failed.");
        }
        const flags = authData[32];
        if ((flags & 0x01) === 0) {
          throw new HttpError(401, "Passkey user presence check failed.");
        }
        const signCount = new DataView(
          authData.buffer,
          authData.byteOffset,
          authData.byteLength
        ).getUint32(33, false);
        if ((pk.counter > 0 || signCount > 0) && signCount <= pk.counter) {
          throw new HttpError(401, "Passkey replay detected.");
        }
        const clientDataHash = await sha256Bytes(base64UrlToBytes(clientDataJSON));
        const signedPayload = new Uint8Array(authData.length + clientDataHash.length);
        signedPayload.set(authData, 0);
        signedPayload.set(clientDataHash, authData.length);
        const verified = await verifyWebAuthnP256Signature(
          pk.publicKeySpki,
          signedPayload,
          signatureB64u
        );
        if (!verified) throw new HttpError(401, "Passkey verification failed.");
        const nextPasskeys = existing.passkeys.map((entry, idx) =>
          idx === pkIdx ? { ...entry, counter: signCount } : entry
        );
        return {
          ...existing,
          passkeys: nextPasskeys,
          webauthnChallenge: undefined,
        };
      });
      const cookie = await signSessionCookieHeader(env, email, nowSecs, updated.sessionVersion ?? 1);
      return jsonResponse(
        { ok: true, authenticated: true, account: sanitizeAccount(updated) },
        200,
        { "Set-Cookie": cookie }
      );
    }

    // Authenticated routes below
    const session = await verifySessionToken(
      env,
      parseCookies(request)[SESSION_COOKIE],
      nowSecs
    );
    if (!session) {
      return jsonResponse({ error: "Sign in required." }, 401);
    }
    const sessionCheck = await store.getAccount<PortalAccountRecord>(session.email);
    const sessionAccount = sessionCheck?.data;
    if (!sessionAccount || (sessionAccount.sessionVersion ?? 1) !== session.ver) {
      return jsonResponse(
        { error: "Session expired. Sign in again." },
        401,
        { "Set-Cookie": clearSessionCookieHeader() }
      );
    }
    const sessionEmail = session.email;

    if (action === "generate_recovery_codes") {
      const { plaintext, entries } = await generateRecoveryCodeList();
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
        return { ...existing, recoveryCodes: entries };
      });
      return jsonResponse({
        ok: true,
        recoveryCodes: plaintext,
        account: sanitizeAccount(updated),
      });
    }

    if (action === "passkey_register_options") {
      const rpId = getRpId(request);
      const challenge = randomBase64Url(32);
      const userId = bytesToBase64Url(await sha256Bytes(`user:${sessionEmail}`));
      await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
        return {
          ...existing,
          webauthnChallenge: {
            challenge,
            purpose: "register",
            expiresAt: nowSecs + WEBAUTHN_CHALLENGE_TTL_SECS,
          },
        };
      });
      return jsonResponse({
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
        return jsonResponse({ error: "Invalid passkey registration payload." }, 400);
      }
      if (!validateP256Spki(publicKeySpki)) {
        return jsonResponse({ error: "Invalid passkey public key." }, 400);
      }
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        const ch = existing?.webauthnChallenge;
        if (!existing || !ch || ch.purpose !== "register" || ch.expiresAt < nowSecs) {
          throw new HttpError(400, "Passkey registration challenge expired.");
        }
        if (!parseAndVerifyClientData(clientDataJSON, "webauthn.create", ch.challenge, env)) {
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
          createdAt: nowIso,
          ...(transports ? { transports } : {}),
        });
        return { ...existing, passkeys, webauthnChallenge: undefined };
      });
      return jsonResponse({ ok: true, account: sanitizeAccount(updated) });
    }

    if (action === "get_license_key") {
      if (!sessionAccount.licenseKey) {
        return jsonResponse({ error: "No license key is attached to this account." }, 404);
      }
      return jsonResponse({ licenseKey: sessionAccount.licenseKey });
    }

    if (action === "attach_key") {
      const rawKey = String(body.licenseKey ?? "").trim();
      const payload = verifyRpl1OrThrow(rawKey, env);
      if (normalizeEmail(payload.email) !== sessionEmail) {
        return jsonResponse(
          { error: "This license key belongs to a different email address." },
          403
        );
      }
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
        return { ...existing, licenseKey: rawKey, licensePayload: payload };
      });
      return jsonResponse({ ok: true, account: sanitizeAccount(updated) });
    }

    if (action === "save_backup") {
      const rawJson =
        typeof body.backupJson === "string"
          ? body.backupJson
          : JSON.stringify(body.backupJson ?? "");
      if (new TextEncoder().encode(rawJson).byteLength > MAX_BACKUP_BYTES) {
        return jsonResponse({ error: "Backup file exceeds 2 MB limit." }, 413);
      }
      let parsed: Record<string, unknown>;
      try {
        const candidate = JSON.parse(rawJson);
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
          return jsonResponse({ error: "Backup file is not valid JSON." }, 400);
        }
        parsed = candidate as Record<string, unknown>;
      } catch {
        return jsonResponse({ error: "Backup file is not valid JSON." }, 400);
      }
      const summary = summarizeBackup(parsed);
      await store.saveBackupJson(sessionEmail, JSON.stringify(parsed));
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
        return {
          ...existing,
          backupMeta: {
            updatedAt: nowIso,
            ...summary,
          },
        };
      });
      return jsonResponse({ ok: true, account: sanitizeAccount(updated) });
    }

    if (action === "download_backup") {
      if (!sessionAccount.backupMeta) {
        return jsonResponse({ error: "No cloud backup saved for this account yet." }, 404);
      }
      const raw = await store.loadBackupJson(sessionEmail);
      if (!raw) {
        return jsonResponse({ error: "No cloud backup saved for this account yet." }, 404);
      }
      return jsonResponse({
        ok: true,
        updatedAt: sessionAccount.backupMeta.updatedAt,
        backup: JSON.parse(raw),
      });
    }

    if (action === "register_device") {
      const label = String(body.label ?? "").trim().slice(0, 60);
      if (!label) {
        return jsonResponse({ error: "Enter a device label (e.g. Work Windows PC)." }, 400);
      }
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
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
          activatedAt: nowIso.slice(0, 10),
        });
        return { ...existing, devices };
      });
      return jsonResponse({ ok: true, account: sanitizeAccount(updated) });
    }

    if (action === "remove_device") {
      const deviceId = String(body.deviceId ?? "").trim();
      const updated = await mutateAccountWithRetry(store, sessionEmail, nowIso, (existing) => {
        if (!existing) throw new HttpError(401, "Account not found.");
        const devices = Array.isArray(existing.devices)
          ? existing.devices.filter((d) => d.id !== deviceId)
          : [];
        return { ...existing, devices };
      });
      return jsonResponse({ ok: true, account: sanitizeAccount(updated) });
    }

    return jsonResponse({ error: "Unsupported portal action." }, 400);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    console.error(
      JSON.stringify({
        message: "portal request failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return jsonResponse({ error: "Portal request failed." }, 500);
  }
}
