# Security Review — `website/api/portal.ts` & `website/api/issue-license.ts`

_Scope: Read-only audit of `website/api/` without modifying either API handler or breaking request/response contracts._

---

## Summary of Controls

| Area | Status | Notes |
|---|---|---|
| **Password hashing** | Solid (`scrypt`) | `portal.ts` generates a 16-byte random salt (`crypto.randomBytes(16)`) per user, derives a 32-byte key with `crypto.scryptSync`, and verifies via `crypto.timingSafeEqual`. Minimum password length enforced at 8 characters on registration. |
| **Cookie security** | Solid | `replacer_session` cookie sets `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` plus `Cache-Control: no-store`. Token payload `{ email, exp }` is base64url-encoded and signed with HMAC-SHA256 verified via `crypto.timingSafeEqual`. |
| **Backup validation & size limits** | Solid | `save_backup` checks byte size against `MAX_BACKUP_BYTES = 2 * 1024 * 1024` (2 MB), parses JSON safely, and validates expected structure (`macros` array or `settings` object) before storing into private Vercel Blob storage. |
| **Private blob & user scoping** | Solid | All account/backup reads and writes use `@vercel/blob` with `access: "private"`. Authenticated POST routes derive `sessionEmail` solely from the verified HMAC session cookie and hash email (`sha256(email)`) to form the blob key. |
| **Signing key storage** | Solid | `REPLACER_ED25519_PRIVATE_KEY` (64-hex Ed25519 seed) is read strictly from server `process.env` in `issue-license.ts` and `portal.ts` and never shipped to `src/` or `website/src/`. |
| **Webhook signature verification** | Solid | `issue-license.ts` sets `bodyParser: false` so exact raw bytes reach `verifyDodoStandardWebhook`. Verifies Dodo Standard Webhooks HMAC-SHA256 (`webhook-id.webhook-timestamp.rawBody`), uses `crypto.timingSafeEqual`, rejects timestamps older/newer than 300 seconds, and restricts to paid lifecycle events (`payment.succeeded`, `subscription.active`, `subscription.renewed`). |

---

## Findings & Low-Risk Recommendations (Report Only)

1. **Missing Rate Limiting on Auth Endpoints (Medium)**
   - **Location:** `website/api/portal.ts` (`action === "login"`, `action === "register"`, `action === "login_with_key"`).
   - **Finding:** There is no per-IP or per-account request rate limit, cooldown, or lockout counter. Automated attackers could attempt credential stuffing against `login` or enumerate accounts on `register` (`409` status leaks whether an email already has a password).
   - **Recommendation:** Add edge/KV-backed sliding-window rate limiting (e.g., Upstash Redis / Vercel WAF rate-limit rule) on `POST /api/portal` auth actions and consider normalizing registration error messaging if email verification is added later.

2. **`attach_key` Does Not Verify Key Email Matches Session Email (Medium)**
   - **Location:** `website/api/portal.ts` (`lines 317–324`).
   - **Finding:** `attach_key` verifies the Ed25519 signature of `RPL1` via `verifyRpl1KeyServer`, but does not check whether `payload.email` matches `sessionEmail`. Anyone who holds another buyer's valid `RPL1` key string can attach it to a different portal account to occupy/view portal seat labels.
   - **Recommendation:** Enforce `normalizeEmail(payload.email) === sessionEmail` (or explicitly document seat-sharing intent) before overwriting `account.licenseKey`.

3. **Webhook Replay / Idempotency Window Within 300s (Low)**
   - **Location:** `website/api/issue-license.ts` (`lines 84–88, 220–268`).
   - **Finding:** `verifyDodoStandardWebhook` enforces a 5-minute timestamp window, which stops old replays, but `issue-license.ts` does not track processed `webhook-id` or `orderId` values. Duplicate deliveries within 300s regenerate `issuedAt` / `updatesUntil` and overwrite the account blob.
   - **Recommendation:** Persist `lastProcessedWebhookIds` (or keyed idempotency marker blob `webhooks/dodo/${webhookId}`) and return the cached response on duplicate delivery.

4. **Session Secret Fallback to Ed25519 Key (Low / Key Separation)**
   - **Location:** `website/api/portal.ts` (`line 52`).
   - **Finding:** `getSessionSecret()` uses `process.env.PORTAL_SESSION_SECRET || process.env.REPLACER_ED25519_PRIVATE_KEY`. Sharing an asymmetric Ed25519 seed as an HMAC cookie key couples key rotation with session invalidation.
   - **Recommendation:** Ensure `PORTAL_SESSION_SECRET` is always provisioned independently in Vercel Project Environment Variables and remove the fallback once verified live.

5. **Scrypt Cost Parameters Rely on Node Defaults (Informational)**
   - **Location:** `website/api/portal.ts` (`lines 120, 127`).
   - **Finding:** `crypto.scryptSync(password, salt, 32)` uses Node defaults (`N = 16384, r = 8, p = 1`).
   - **Recommendation:** Passing explicit options (`{ N: 16384, r: 8, p: 1 }`) guarantees forward compatibility across runtime upgrades.
