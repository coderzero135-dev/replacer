<div align="center">
  <img src="website/public/replacer-icon.png" alt="Replacer logo" width="84" height="84" />

  <h1>Replacer</h1>

  <p>
    <strong>Offline autocorrect, text expansion, and caret suggestions for Windows 11 and macOS 13+.</strong><br />
    Built with Rust, Tauri 2, SQLite, and React — fast, calm, and private by design.
  </p>

  <p>
    <a href="https://replacer.space"><img src="https://img.shields.io/badge/website-replacer.space-1d5c48?style=flat-square" alt="Website" /></a>
    <a href="https://discord.gg/r82ksjDGQn"><img src="https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord Community" /></a>
    <a href="https://github.com/coderzero135-dev/replacer/actions/workflows/ci.yml"><img src="https://github.com/coderzero135-dev/replacer/actions/workflows/ci.yml/badge.svg?style=flat-square" alt="CI" /></a>
    <a href="https://github.com/coderzero135-dev/replacer-downloads/releases/latest"><img src="https://img.shields.io/badge/release-v0.1.7-17231f?style=flat-square" alt="Latest release v0.1.7" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%2011%20%7C%20macOS%2013%2B-293832?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/built%20with-Rust%20%2B%20Tauri%202-1d5c48?style=flat-square" alt="Rust + Tauri 2" />
    <a href="SECURITY.md"><img src="https://img.shields.io/badge/security-policy-17231f?style=flat-square" alt="Security Policy" /></a>
  </p>

  <p>
    <a href="https://replacer.space/#pricing"><strong>Download</strong></a> ·
    <a href="#features">Features</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#privacy--security">Privacy & Security</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#development">Development</a>
  </p>
</div>

---

## Screenshots

<p align="center">
  <img src="website/public/media/app-overview-dark.webp" alt="Replacer Overview dashboard" width="880" />
</p>

<p align="center">
  <img src="website/public/media/caret-pill-discord.webp" alt="Replacer floating Caret Pill above Discord" width="673" />
</p>

<details>
  <summary><strong>More screenshots (Text Macros, Typo & Casing, App Rules, Caret Pill settings)</strong></summary>
  <br />
  <p align="center">
    <img src="website/public/media/app-macros-dark.webp" alt="Text Macros editor" width="820" />
  </p>
  <p align="center">
    <img src="website/public/media/app-typo-dark.webp" alt="Typo and casing settings" width="820" />
  </p>
  <p align="center">
    <img src="website/public/media/app-rules-dark.webp" alt="Per-app rules" width="820" />
  </p>
  <p align="center">
    <img src="website/public/media/app-pill-dark.webp" alt="Caret Pill overlay customization" width="820" />
  </p>
</details>

---

## Features

| Capability | What it does |
| --- | --- |
| **Autocorrect & casing** | On-device SymSpell correction (`Conservative`, `Balanced`, `Bold`), standalone `i` → `I`, double-capital fixes (`THis` → `This`), Caps Lock recovery, and spacing cleanup. |
| **Text macros** | Expand on `Space`, `Tab`, or `Instantly` with case adaptation and dynamic variables (`{date}`, `{time}`, `{clipboard}`, `{{date+3d}}`, `{{cursor}}`, `{{custom}}`). |
| **Floating Caret Pill** | Non-focusable, click-through suggestion overlay positioned near your text caret. Accept with `Tab` or `Alt+1..3` without leaving your flow. |
| **2-second undo & Word Guard** | Press `Backspace` within 2 seconds to undo a correction; repeating twice automatically promotes the word to Word Guard so it is never corrected again. |
| **Per-app rules** | Run `On`, `Suggest only`, or `Off` per application. Password fields are always skipped automatically. |
| **Offline backups & import** | Portable JSON export/import with live preview, duplicate-trigger detection, size/schema validation, one-click undo rollback, and one-way Espanso YAML import. |
| **Global pause shortcut** | Toggle instantly with `Ctrl+Alt+A` (Windows) or `Ctrl+Option+A` (macOS), or from the system tray / menu bar. |

---

## Download & Verification

Prebuilt installers and SHA-256 checksums are published at [replacer-downloads/releases/latest](https://github.com/coderzero135-dev/replacer-downloads/releases/latest) and on [replacer.space](https://replacer.space/#pricing).

```powershell
# Windows (PowerShell) — verify SHA-256 before running
Get-FileHash .\Replacer_0.1.7_x64-setup.exe -Algorithm SHA256
```

```bash
# macOS (Terminal) — verify SHA-256 before opening
shasum -a 256 ~/Downloads/Replacer_0.1.7_universal.dmg
```

> **Note:** Always compare your installer's SHA-256 hash against the published `SHA256SUMS-*.txt` file. If your OS displays an unexpected warning, do not bypass it — contact `support@replacer.space` with the version and hash.

---

## Privacy & Security

- **Local-first storage:** Settings, macros, Word Guard words, App Rules, and license keys live in the user's local SQLite database (`replacer.db`) with `0700`/`0600` permissions on Unix/macOS.
- **Sensitive fields skipped:** Password inputs (`CurrentIsPassword` on Windows, `AXSecureTextField` / `IsSecureEventInputEnabled()` on macOS) and `Off` per-app rules bypass the typing engine completely.
- **Minimal history:** `fixes.typed` stays `NULL` unless you explicitly enable *"Store original typed text in fix history"*. *"Clear history"* runs `DELETE FROM fixes; VACUUM;`.
- **Hardened website & APIs:** Private Vercel Blob storage, dedicated session secret, `scrypt` password hashing, `HttpOnly; Secure; SameSite=Lax` cookies, CSRF/Origin checks, rate limiting, strict CSP/HSTS/Permissions-Policy headers, and automated API security tests (`npm --prefix website run test:security`).
- **Vulnerability reporting:** See [SECURITY.md](SECURITY.md) for reporting instructions (`support@replacer.space`), response targets, and the release verification checklist.

---

## Architecture

| Path | Responsibility |
| --- | --- |
| `crates/engine` | Platform-neutral typing state machine (`WordBuffer`, macros, case adaptation, SymSpell autocorrect, suggestions, undo/Word Guard). |
| `crates/storage` | Bundled SQLite (`rusqlite`), versioned migrations, validated JSON/Espanso import & export, offline Ed25519 `RPL1` license & trial anchor checks. |
| `crates/platform-win` | Dedicated `WH_KEYBOARD_LL` / `WH_MOUSE_LL` hook thread, `SendInput` injection tagged with `SELF_INJECTED_EXTRA_INFO`, UIA password/caret inspection, AltGr detection. |
| `crates/platform-mac` | Dedicated `CFRunLoop` + `CGEventTap` thread with auto-recovery, `CGEventPost`, `AXUIElement` caret & secure-input detection, permission onboarding helpers. |
| `src-tauri` | Tauri 2 shell, typed IPC commands, non-focusable Caret Pill overlay, system tray / menu bar. |
| `src` | React 18 + TypeScript + Vite + Zustand desktop UI (`Emerald` / `Midnight` / `Ember`, `System` / `Light` / `Dark`, `prefers-reduced-motion`). |
| `website` | [replacer.space](https://replacer.space) marketing site, license portal API, webhook fulfillment, and `node:test` security suite. |

---

## Development

### Prerequisites
- Rust toolchain (`stable`, edition 2021+, `rustfmt` & `clippy`)
- Node.js 22+ / npm
- **Windows:** Visual Studio Build Tools (MSVC) & WebView2 Runtime
- **macOS:** Xcode Command Line Tools (macOS 13+ SDK)

### Commands

```bash
# Desktop UI
npm install
npx tauri dev
npm run build

# Rust workspace checks
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Latency benchmark (target < 1 ms)
cargo bench -p replacer-engine --bench engine_bench

# Website build & API security tests
npm --prefix website ci
npm --prefix website run test:security
npm --prefix website run build
```

---

## License & Support

- **License:** Proprietary (`LicenseRef-Proprietary`)
- **Website:** [https://replacer.space](https://replacer.space)
- **Community:** [Discord Server](https://discord.gg/r82ksjDGQn)
- **Support & Security:** `support@replacer.space`
- **Built by:** nips
