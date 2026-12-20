# Security Policy — Replacer

## Reporting a Vulnerability

If you believe you have found a security vulnerability in Replacer (desktop app, installers, license verification, or `replacer.space`), report it privately before disclosing it publicly.

- **Contact:** `support@replacer.space`
- **Subject line:** `[SECURITY] Brief summary`
- **What to include:** affected version and OS, reproduction steps or proof of concept, expected vs. actual behavior, and impact.

### Response Process & Targets

1. **Acknowledgment:** within **48 hours** of receipt.
2. **Triage & severity assessment:** within **5 business days**, confirming whether the issue reproduces and assigning priority.
3. **Fix & verification:** critical and high-severity issues are prioritized immediately; fixes ship with regression tests and updated SHA-256 checksums.
4. **Advisory & release:** once a fix is published, affected users are notified via release notes and the reporter is credited if desired.

## Supported Versions

| Version | Status |
| --- | --- |
| `0.1.7` (latest release) | Supported with security fixes |
| `< 0.1.7` | Upgrade to latest release |

## Desktop Security Model

- **Offline-first storage:** Settings, macros, Word Guard words, App Rules, and license keys live in the user's local app-data SQLite database (`replacer.db`). On Unix/macOS systems the app-data directory is set to `0700` and the database file to `0600`.
- **Sensitive typed text:** `store_typed_text` defaults to `false`. Password fields (`CurrentIsPassword` on Windows, `AXSecureTextField` / `IsSecureEventInputEnabled()` on macOS) and apps set to `Off` bypass the typing engine completely.
- **Tauri capabilities:** `src-tauri/capabilities/default.json` grants only basic window controls (`minimize`, `toggle-maximize`, `close`, `start-dragging`, `is-maximized`). The webview has no general HTTP or filesystem permission.
- **Backups & imports:**
  - `export_backup_json` never exports license keys, trial anchor rows, or HMAC material.
  - `import_backup_json` and `import_espanso_yaml` enforce a 5 MiB size limit, reject NUL bytes, validate schema version (`1`), cap entry counts (`10,000` macros, `50,000` words, `5,000` app rules), reject control characters in triggers, clamp out-of-range numeric settings, skip duplicate triggers within a single file with notes, and run inside a single SQLite transaction.
  - The Backup & Import page shows a preview of counts, duplicate triggers, and merge vs. replace mode before applying an import.

## Installer & Release Pipeline Security

- **Minimal installer permissions:** `src-tauri/tauri.conf.json` builds a per-user NSIS installer (`compression: "lzma"`, `digestAlgorithm: "sha256"`, `tsp: true`) and `src-tauri/installer/hooks.nsh` only customizes welcome/finish text. It does not weaken Windows Defender, Firewall, or UAC settings.
- **Least-privilege CI/CD (`.github/workflows/release.yml`):**
  - Top-level permissions are `contents: read`; `contents: write` is restricted to the `publish-release` job.
  - Checkouts use `persist-credentials: false`.
  - Temporary `.pfx` signing certificates are removed in a `finally` block.
  - When signing credentials (`WINDOWS_CERTIFICATE_BASE64` or Azure Trusted Signing) are configured, `signtool verify /pa /v` must pass on `replacer.exe`, `*.msi`, and `*-setup.exe`.
  - `publish-release` uses the `production-release` GitHub Environment (configure required reviewers in repository settings) and re-verifies `SHA256SUMS-*.txt` against downloaded artifacts before uploading to the draft GitHub Release.
- **Downloads & updates:** All downloads use HTTPS with published `SHA256SUMS-<target>.txt` files. Users are never instructed to bypass SmartScreen or Gatekeeper warnings.

## Pre-Release SmartScreen Verification Checklist (Clean Windows VM)

Run this checklist manually before promoting each draft release from draft to published:

1. Boot a clean Windows 10/11 VM snapshot with **Windows Defender SmartScreen** enabled (`Warn` / `Block` default settings).
2. Download `Replacer_<version>_x64-setup.exe` over HTTPS from the draft release.
3. Verify `Get-FileHash .\Replacer_<version>_x64-setup.exe -Algorithm SHA256` matches `SHA256SUMS-x86_64-pc-windows-msvc.txt`.
4. Verify `Get-AuthenticodeSignature .\Replacer_<version>_x64-setup.exe` reports `Status: Valid` once a trusted code-signing certificate is configured.
5. Launch the installer and record whether SmartScreen allows, warns, or blocks it in the release notes. Never instruct users to bypass the warning.

## Dependency Audit Snapshot (2026-12-20)

- **Rust (`deny.toml`):** Enforces advisories, allowed licenses, banned crates, and crates.io source restriction via CI (`EmbarkStudios/cargo-deny-action@v2`).
- **Desktop UI (`npm audit --omit=dev`):** **0 vulnerabilities**.
- **Website (`npm --prefix website audit --omit=dev`):** **4 high** transitive advisories via `zod < 4.6.6` (`@vercel/blob@2.9.0` → `@vercel/oidc` → `@vercel/cli-config` → `zod`, `GHSA-mrhx-c7xc-m3w5`). Requires evaluating upgrade to `@vercel/blob@3.x` (breaking major) against `website/api/portal.ts` and `website/api/issue-license.ts`.
