# Replacer

100% offline text-expansion, SymSpell autocorrect, and next-word suggestion desktop app for **Windows 11** and **macOS 13+** — built in Rust + Tauri 2 + React 18 + TypeScript by **nips**.

---

## Architecture

- **`crates/engine`** — Pure platform-neutral state machine (`WordBuffer`, `Space` / `Tab` / `Instantly` macros, case adaptation, `{date}` / `{time}` / `{clipboard}` / `{{date+3d}}` / `{{cursor}}` / `{{custom}}` prompts, `symspell` autocorrect with `Conservative` / `Balanced` / `Bold` thresholds, independent casing/punctuation toggles, accepted-only local bigram/trigram & dictionary prefix suggestions, 2-second Backspace undo with automatic 2-undo Word Guard promotion).
- **`crates/storage`** — Bundled SQLite (`rusqlite`) stored in the OS `app_data_dir`, versioned schema migrations (`macros`, `words`, `app_rules`, `fixes`, `settings`, `learned_ngrams`), live SQL-backed Overview metrics, JSON backup export/import, one-way Espanso YAML importer, and `DELETE + VACUUM` history clearing.
- **`crates/platform-win`** — Dedicated `WH_KEYBOARD_LL` / `WH_MOUSE_LL` hook thread forwarding events over a bounded `4096`-capacity `crossbeam` channel, `SendInput` + clipboard restore tagged with `dwExtraInfo = SELF_INJECTED_EXTRA_INFO`, STA-thread UIA password/caret inspection + `GetGUIThreadInfo` fallback, active keyboard-layout AltGr detection, and in-hook `Ctrl+Alt+A` pause toggle.
- **`crates/platform-mac`** — Dedicated `CFRunLoop` + `CGEventTap` thread (automatic `CGEventTapEnable` recovery & logging on `TapDisabledByTimeout` / `TapDisabledByUserInput`), `CGEventPost` + `NSPasteboard` tagged with `EVENT_SOURCE_USER_DATA`, `AXUIElement` caret + `AXSecureTextField` / `IsSecureEventInputEnabled()`, Accessibility & Input Monitoring onboarding helpers, and in-tap `Ctrl+Option+A` pause toggle.
- **`src-tauri`** — Tauri 2 app shell, IPC commands for all ten UI pages, floating non-focusable Caret Pill overlay (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT` / `NSWindowStyleMask::NonactivatingPanel`), and system tray / menu bar with Pause toggle, last 5 fixes Undo, Open, and Quit.
- **`src/`** — React 18 + TypeScript + Vite + Zustand UI with 3 palettes (`Emerald`, `Midnight`, `Ember`) across `System`/`Dark`/`Light`, Apple-style motion (`prefers-reduced-motion` compliant), command palette (`Ctrl/Cmd+K`), master-detail Text Macros editor, and onboarding flow.

---

## Privacy Guarantees

- **Zero network access:** `src-tauri/capabilities/default.json` grants no HTTP/network permissions, CSP restricts to `'self'`, `deny.toml` bans HTTP client crates, and CI enforces zero HTTP client crates across `x86_64-pc-windows-msvc`, `aarch64-apple-darwin`, and `x86_64-apple-darwin`.
- **Sensitive field skipping:** Password controls (`CurrentIsPassword` on Windows, `AXSecureTextField` + `IsSecureEventInputEnabled()` on macOS) and `Off` per-app rules bypass the engine completely.
- **Minimal fix history:** `fixes.typed` stores `NULL` unless the user explicitly enables *"Store original typed text in fix history"* in Preferences. *"Clear history"* runs `DELETE FROM fixes; VACUUM;`.

---

## Development & Verification

### Prerequisites
- Rust toolchain (`stable`, edition 2021+, `rustfmt` & `clippy`)
- Node.js 20+ / npm
- **Windows:** Visual Studio Build Tools (MSVC) & WebView2 Runtime
- **macOS:** Xcode Command Line Tools (macOS 13+ SDK)

### Commands
```bash
# Install frontend dependencies
npm install

# Run desktop app in development mode
npx tauri dev

# Frontend strict TypeScript check + production bundle
npm run build

# Workspace formatting, strict lint, and all unit + SQLite integration tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Run Criterion key-handling latency benchmark (target < 1 ms)
cargo bench -p replacer-engine --bench engine_bench
```

---

## Release Build & Code Signing

### 1. Windows (`MSI` & `NSIS` installers)
Build unsigned production artifacts:
```powershell
npx tauri build
```
Artifacts output under `target/release/bundle/msi/` and `target/release/bundle/nsis/`.

Sign the binary and installers with your code-signing certificate (pfx or hardware token / Azure Trusted Signing):
```powershell
# Example with PKCS#12 (.pfx) and RFC 3161 timestamp
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 ^
  /f path\to\cert.pfx /p "$env:CERT_PASSWORD" ^
  target\release\replacer.exe ^
  target\release\bundle\nsis\Replacer_0.1.0_x64-setup.exe ^
  target\release\bundle\msi\Replacer_0.1.0_x64_en-US.msi

# Verify signature
signtool verify /pa /all target\release\bundle\nsis\Replacer_0.1.0_x64-setup.exe
```

> **Note on public download URLs (`replacer-downloads`):** The website links to `https://github.com/coderzero135-dev/replacer-downloads/releases/latest/download/<filename>`. Because `/releases/latest/download/<filename>` resolves directly to the asset name in the latest release, either keep a single `APP_VERSION` constant in `website/src/data/siteData.ts` synced on every release bump (used by both download links and the `?current=` update banner), or upload unversioned alias assets (e.g. `Replacer-win-x64-setup.exe`, `Replacer-mac-universal.dmg`) alongside the versioned installers.

### 2. macOS (Universal `.app` & Notarized `.dmg`)
Build for Apple Silicon + Intel:
```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npx tauri build --target universal-apple-darwin
```
Sign, notarize, and staple using your Apple Developer ID certificate & App Store Connect API credentials (`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_TEAM_ID`, `APPLE_PASSWORD` app-specific password):
```bash
APP="target/universal-apple-darwin/release/bundle/macos/Replacer.app"
DMG="target/universal-apple-darwin/release/bundle/dmg/Replacer_0.1.0_universal.dmg"

# Deep-sign the .app bundle with Hardened Runtime
codesign --deep --force --options runtime --timestamp \
  --sign "$APPLE_SIGNING_IDENTITY" "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"

# Sign the DMG and submit for notarization
codesign --force --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$DMG"
xcrun notarytool submit "$DMG" \
  --apple-id "$APPLE_ID" \
  --team-id "$APPLE_TEAM_ID" \
  --password "$APPLE_PASSWORD" \
  --wait

# Staple notarization ticket offline
xcrun stapler staple "$DMG"
spctl -a -vvv -t install "$DMG"
```

---

## Manual Verification Checklist

### Windows 11
- [ ] First-run Welcome dialog displays `Ctrl+Alt+A` shortcut and dismisses cleanly.
- [ ] Macro `"omw"` + `Space` expands to `"on my way "` across Notepad, Chrome/Edge, and VS Code; `Omw` -> `"On my way "`; `OMW` -> `"ON MY WAY "`.
- [ ] Macro variables `{date}`, `{time}`, `{clipboard}`, `{{date+3d}}`, `{{cursor}}`, and `{{custom}}` prompt dialog insert accurate values (`> 200` chars uses clipboard paste + restores previous clipboard).
- [ ] `AltGr + A` on German (`0x0407`) or US-International layout inserts character cleanly and **never** toggles pause.
- [ ] Physical `Ctrl+Alt+A` pauses/resumes engine and updates both title bar badge and tray menu.
- [ ] Backspace within `2s` after an autocorrection restores typed text; repeating twice promotes word to Word Guard.
- [ ] Password inputs (`<input type="password">`, Windows lock/UAC dialogs) never trigger corrections, macros, or suggestion pills.
- [ ] Caret Pill positions above/below caret, stays click-through without stealing window focus, clamps inside multi-monitor edges, and auto-hides after 4s.
- [ ] Closing main window hides to system tray; left-clicking tray icon reopens and focuses Replacer; Tray menu Undo removes recent fix and Quit exits cleanly.
- [ ] Diagnostics **Clear history** deletes all rows and compacts SQLite (`VACUUM`).

### macOS 13+
- [ ] First-run Onboarding requests both **Accessibility** and **Input Monitoring** and updates status badges automatically within `1s` once granted.
- [ ] Monochrome template icon appears properly in both Light and Dark menu bar appearances.
- [ ] `Ctrl+Option+A` toggles pause cleanly; `Cmd+C`/`Cmd+V`/`Cmd+Space` pass untouched.
- [ ] Typing in `SecureTextField` or when `IsSecureEventInputEnabled()` is true (e.g. Terminal Secure Keyboard Entry) skips all tracking and hides the Caret Pill.
- [ ] `NSPanel` Caret Pill remains non-activating (`NonactivatingPanel`) over full-screen and standard editors without taking focus.
- [ ] `AXUIElement` tracks caret position accurately in Notes, Mail, Safari, and VS Code.
- [ ] `CGEventTap` recovers automatically if disabled by timeout and logs recovery event to rolling daily log.
