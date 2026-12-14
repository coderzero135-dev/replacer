import crypto from "node:crypto";
import { get, put } from "@vercel/blob";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SESSION_COOKIE = "replacer_session";
const MAX_BACKUP_BYTES = 2 * 1024 * 1024;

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

interface AccountRecord {
  email: string;
  passwordHash?: string;
  createdAt: string;
  licenseKey?: string;
  licensePayload?: LicensePayload;
  devices: DeviceEntry[];
  backup?: BackupRecord;
}

function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

function accountBlobPath(email: string): string {
  const hash = crypto.createHash("sha256").update(email).digest("hex");
  return `portal/accounts/${hash}.json`;
}

function getSessionSecret(): string {
  const secret = process.env.PORTAL_SESSION_SECRET || process.env.REPLACER_ED25519_PRIVATE_KEY;
  if (!secret) {
    throw new Error("Portal session secret is not configured on the server.");
  }
  return secret;
}

function parseCookies(req: any): Record<string, string> {
  const raw = String(req.headers?.cookie ?? "");
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function signSessionToken(email: string): string {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const body = Buffer.from(JSON.stringify({ email, exp }), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(token: string | undefined): string | null {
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
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return normalizeEmail(parsed.email);
  } catch {
    return null;
  }
}

function setSessionCookie(res: any, email: string) {
  const token = signSessionToken(email);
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
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== "RPL1") {
    throw new Error("Expected a valid RPL1.<payload>.<signature> key.");
  }
  const seedHex = String(process.env.REPLACER_ED25519_PRIVATE_KEY ?? "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(seedHex)) {
    throw new Error("Server verifying key is not configured.");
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
    throw new Error("License key signature verification failed.");
  }
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  if (payload?.v !== 1 || !payload?.email || !payload?.tier) {
    throw new Error("License payload is malformed.");
  }
  return payload as LicensePayload;
}

async function loadAccount(email: string): Promise<AccountRecord | null> {
  const result = await get(accountBlobPath(email), {
    access: "private",
    useCache: false,
  });
  if (!result || result.statusCode !== 200) {
    return null;
  }
  return (await new Response(result.stream).json()) as AccountRecord;
}

async function saveAccount(account: AccountRecord): Promise<void> {
  await put(accountBlobPath(account.email), JSON.stringify(account), {
    access: "private",
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: "application/json",
  });
}

function sanitizeAccount(account: AccountRecord) {
  return {
    email: account.email,
    createdAt: account.createdAt,
    licenseKey: account.licenseKey ?? null,
    licensePayload: account.licensePayload ?? null,
    devices: account.devices ?? [],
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
  const wordGuard = Array.isArray(parsed?.word_guard) ? parsed.word_guard.length : 0;
  const appRules = Array.isArray(parsed?.app_rules) ? parsed.app_rules.length : 0;
  if (!parsed || typeof parsed !== "object" || (!Array.isArray(parsed.macros) && !parsed.settings)) {
    throw new Error("File does not look like a Replacer JSON backup (expected macros or settings).");
  }
  return { macroCount: macros, wordGuardCount: wordGuard, appRuleCount: appRules };
}

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");

  try {
    if (req.method === "GET") {
      const email = verifySessionToken(parseCookies(req)[SESSION_COOKIE]);
      if (!email) {
        return res.status(200).json({ authenticated: false });
      }
      const account = await loadAccount(email);
      if (!account) {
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

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {};
    const action = String(body.action ?? "");

    if (action === "logout") {
      clearSessionCookie(res);
      return res.status(200).json({ ok: true, authenticated: false });
    }

    if (action === "register") {
      const email = normalizeEmail(body.email);
      const password = String(body.password ?? "");
      if (!email.includes("@") || !email.includes(".")) {
        return res.status(400).json({ error: "Enter a valid email address." });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters." });
      }
      const existing = await loadAccount(email);
      if (existing?.passwordHash) {
        return res.status(409).json({ error: "An account for this email already exists. Please sign in." });
      }
      const record: AccountRecord = {
        email,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        passwordHash: hashPassword(password),
        licenseKey: existing?.licenseKey,
        licensePayload: existing?.licensePayload,
        devices: existing?.devices ?? [],
        backup: existing?.backup,
      };
      await saveAccount(record);
      setSessionCookie(res, email);
      return res.status(200).json({ ok: true, authenticated: true, account: sanitizeAccount(record) });
    }

    if (action === "login") {
      const email = normalizeEmail(body.email);
      const password = String(body.password ?? "");
      const account = await loadAccount(email);
      if (!account || !account.passwordHash || !verifyPassword(password, account.passwordHash)) {
        return res.status(401).json({ error: "Invalid email or password." });
      }
      setSessionCookie(res, email);
      return res.status(200).json({ ok: true, authenticated: true, account: sanitizeAccount(account) });
    }

    if (action === "login_with_key") {
      const rawKey = String(body.licenseKey ?? "").trim();
      const payload = verifyRpl1KeyServer(rawKey);
      const email = normalizeEmail(payload.email);
      const existing = await loadAccount(email);
      const record: AccountRecord = {
        email,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        passwordHash: existing?.passwordHash,
        licenseKey: rawKey,
        licensePayload: payload,
        devices: existing?.devices ?? [],
        backup: existing?.backup,
      };
      await saveAccount(record);
      setSessionCookie(res, email);
      return res.status(200).json({ ok: true, authenticated: true, account: sanitizeAccount(record) });
    }

    const sessionEmail = verifySessionToken(parseCookies(req)[SESSION_COOKIE]);
    if (!sessionEmail) {
      return res.status(401).json({ error: "Please sign in first." });
    }
    const account = await loadAccount(sessionEmail);
    if (!account) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Account not found." });
    }

    if (action === "attach_key") {
      const rawKey = String(body.licenseKey ?? "").trim();
      const payload = verifyRpl1KeyServer(rawKey);
      account.licenseKey = rawKey;
      account.licensePayload = payload;
      await saveAccount(account);
      return res.status(200).json({ ok: true, account: sanitizeAccount(account) });
    }

    if (action === "save_backup") {
      const rawJson =
        typeof body.backupJson === "string" ? body.backupJson : JSON.stringify(body.backupJson ?? "");
      if (Buffer.byteLength(rawJson, "utf8") > MAX_BACKUP_BYTES) {
        return res.status(413).json({ error: "Backup file exceeds 2 MB limit." });
      }
      const parsed = JSON.parse(rawJson);
      const summary = summarizeBackup(parsed);
      account.backup = {
        updatedAt: new Date().toISOString(),
        ...summary,
        data: parsed,
      };
      await saveAccount(account);
      return res.status(200).json({ ok: true, account: sanitizeAccount(account) });
    }

    if (action === "download_backup") {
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
      const maxSeats = account.licensePayload?.seats ?? 1;
      if (account.devices.length >= maxSeats) {
        return res
          .status(400)
          .json({ error: `All ${maxSeats} seat(s) are registered. Remove an older device first.` });
      }
      account.devices.push({
        id: crypto.randomUUID().slice(0, 8),
        label,
        activatedAt: new Date().toISOString().slice(0, 10),
      });
      await saveAccount(account);
      return res.status(200).json({ ok: true, account: sanitizeAccount(account) });
    }

    if (action === "remove_device") {
      const deviceId = String(body.deviceId ?? "");
      account.devices = account.devices.filter((d) => d.id !== deviceId);
      await saveAccount(account);
      return res.status(200).json({ ok: true, account: sanitizeAccount(account) });
    }

    return res.status(400).json({ error: `Unsupported portal action: ${action}` });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : "Portal request failed.",
    });
  }
}
