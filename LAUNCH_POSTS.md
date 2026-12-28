# Replacer Launch Posts

Ready-to-paste copy for launch channels. All claims reflect verified facts in the repository.

---

## 1. AlternativeTo (under Espanso, TextExpander, PhraseExpress)

- **Name:** Replacer
- **Website:** `https://replacer.space`
- **Platforms:** Windows 11/10, macOS 13+
- **License:** Commercial (14-day full free trial, $10/year or $25 one-time for up to 3 computers)
- **Short description:**
  > Replacer combines 9-language offline SymSpell autocorrect, capitalization repair, text macro expansion, and quiet cursor word suggestions in a fast Rust/Tauri desktop app. Zero background network requests, automatic password-field skipping, and per-app rules.

---

## 2. r/windowsapps

**Title:** I built Replacer — a lightweight offline autocorrect & text expander for Windows (Rust + Tauri, no subscription required)

**Body:**
> I kept bouncing between Espanso (great, but editing YAML gets old fast) and cloud tools that want $60–$144/year just to fix typos and expand snippets.
>
> So I built **Replacer** in Rust and Tauri 2:
> - **9-language offline SymSpell autocorrect** (82,000+ English words + ES, FR, DE, PT, IT, NL, PL, TR)
> - **Casing & punctuation fixes** (`THis` → `This`, `hELLO` → `Hello`, standalone `i` → `I`)
> - **Text macros with a real GUI** (`{date}`, `{time}`, `{clipboard}`, `{{date+3d}}`, `{{cursor}}`, Espanso YAML import)
> - **Quiet floating cursor pill** (Tab or Alt+1..3, never steals focus)
> - **Safety first:** skips Windows UIA password fields automatically, per-app Active / Suggest only / Off rules, `Ctrl+Alt+A` pause, and Backspace within 2s to undo (undo twice adds to Word Guard)
> - **Zero background network requests** — block it in Windows Firewall and everything still works
>
> About 7 MB on Windows. 14-day full free trial (no card or account needed), then $10/year or $25 one-time launch pricing for up to 3 computers (Windows + macOS).
>
> Link: https://replacer.space
> Feedback welcome — especially edge cases with apps or languages you use daily.

---

## 3. r/macapps

**Title:** Replacer — offline autocorrect, casing repair, and GUI text expander for macOS 13+ (Rust/Tauri)

**Body:**
> Built a lightweight cross-platform typing utility in Rust + Tauri 2 that brings together offline spelling repair, Caps Lock/double-capital fixes, GUI snippet expansion (with Espanso YAML migration), and non-focusing cursor suggestions.
>
> Key details for macOS:
> - Respects macOS Secure Input (skips password fields automatically)
> - Per-app rules (Active / Suggest only / Off) and quick pause with `Ctrl+Option+A`
> - All processing runs locally in Rust (no background network calls, local SQLite vault)
> - 14-day free trial with no card/account required, then $10/yr or $25 one-time launch pricing (covers up to 3 Macs/PCs)
>
> Link: https://replacer.space

---

## 4. Product Hunt

- **Tagline:** Offline autocorrect and text shortcuts for Windows and macOS
- **Description:**
  > Fix typos, Caps Lock slips, and repetitive typing across every desktop app without sending your keystrokes to the cloud. Built in Rust and Tauri 2 with 9-language SymSpell spelling, dynamic macros (`{date}`, `{clipboard}`, `{{cursor}}`), per-app rules, and automatic password-field skipping.
- **First maker comment:**
  > Hey Product Hunt! I built Replacer because I wanted Espanso-style control with a clean GUI and real offline autocorrect — without another $10/mo subscription reading every word I type.
  >
  > Everything runs locally inside a Rust worker (~0.003 ms median in our benchmark suite). You can even block it in your firewall and every feature keeps working.
  >
  > Try all features free for 14 days (no card or sign-up). Launch pricing is $10/year or $25 one-time for up to 3 computers (Windows & macOS). Happy to answer any technical or privacy questions!

---

## 5. Hacker News (Show HN)

**Title:** `Show HN: Replacer – Offline autocorrect and text expander in Rust/Tauri`

**Text:**
> Replacer is a small desktop typing utility written in Rust and Tauri 2 for Windows 11/10 and macOS 13+.
>
> It pairs SymSpell autocorrect (9 languages, 82k+ English words) with text macro expansion (`{date}`, `{time}`, `{{date+3d}}`, `{clipboard}`, `{{cursor}}`), casing repair, and a non-focusing cursor suggestion pill.
>
> Privacy/architecture notes:
> - The WebView has a strict CSP (`default-src 'self'`) and no general HTTP permission.
> - Password inputs are skipped via Windows UIA (`IsPassword`) and macOS Secure Input.
> - Local SQLite storage; `store_typed_text` defaults to off; clearing history runs `VACUUM`.
> - Account/backup vault stays separate in the browser; licensing uses offline Ed25519 `RPL1` keys.
>
> 14-day full free trial without signup; $10/year or $25 one-time launch pricing for 3 machines.
> https://replacer.space
