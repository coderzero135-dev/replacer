# Website Changelog — `replacer.space` Redesign

## Visual & Design System
- **Default Light Theme + Automatic Dark Mode:** Switched from dark-only styling to an off-white paper (`#f7f8f6`), dark forest ink (`#17231f`), muted slate (`#55645d`), hairline border (`#dde3df`), and deep green accent (`#1d5c48`) palette that adapts automatically to `prefers-color-scheme: dark` (`#111614` / `#7cc6a7`), with explicit System / Light / Dark selection in the footer.
- **Typography & Measure:** Switched to **Literata** for display headings, **DM Sans** (`16px` base) for body copy constrained under `70ch`, and **JetBrains Mono** strictly for code, shortcuts, and license keys, with Google Fonts preloaded and `font-display: swap`.
- **Single Radius & Motion Discipline:** Unified `10px` surface radius and hairline borders, removing glow/ambient gradients, parallax animations, and the "Winter Release" hero badge. Added hover/focus/reduced-motion pause controls to the application marquee.

## Removed Sections & Controls
- **Comparison Table (`ComparisonSection.tsx`):** Removed from the home page.
- **Time-Saved Calculator (`TimeSavedCalculator.tsx`):** Removed from the home page.
- **Hero Highlight Side Cards (`Hero.tsx`):** Removed the 3 decorative cards next to the composer preview; placed the interactive `<LiveTypingReel />` directly alongside the hero headline and primary CTAs.
- **Navbar Theme Dots & Winter Badge (`Navbar.tsx`):** Removed accent palette dots and seasonal toggle from the top bar and placed Appearance controls in the footer (with Winter backdrop opt-in and off by default).
- **App Showcase Surface Toggle (`AppShowcase.tsx`):** Removed the extra UI palette and dark/light preview toggles inside the showcase frame.

## Merged & Restructured Sections
- **Unified Features & Walkthrough (`HowItWorksStrip.tsx`):** Merged the standalone `WalkthroughStage.tsx`, the 3-step setup strip, and the 6-card grid into a single cohesive `#how-it-works` / `#walkthrough` section with three steps, accessible ARIA `role="tablist"` / `role="tab"` / `role="tabpanel"` walkthrough tabs (supporting `ArrowLeft` / `ArrowRight` / `Home` / `End`), and five concise benefit cards.
- **Offline Trust & Verification (`WorkflowGrid.tsx`):** Replaced the engineering metrics/bento grid with a plain `#trust` (`"What Replacer does with your keystrokes"`) section listing local execution, absence of networking crates, portal separation, password/app skipping, local SQLite wiping, a reproducible Windows Firewall verification snippet, and SHA-256 checksum links.
- **Single FAQ Accordion (`FaqSection.tsx`):** Merged the separate General and Technical FAQ tabs into one accessible native `<details>` / `<summary>` list.

## Reworded Copy & Download UX
- **Latency & Privacy Wording:** Replaced `"< 0.01 ms response"` with `"under 10 ms p99 (0.003 ms median in the engine benchmark suite)"` and replaced `"physically cannot touch the internet"` with `"the desktop app contains no networking code"` alongside firewall test steps.
- **Installer Metadata & Verification:** Added a `"Verify your download"` disclosure under Pricing with `Get-FileHash` (Windows PowerShell) and `shasum -a 256` (macOS Terminal) commands, SHA-256 links beside download triggers, SmartScreen / Gatekeeper notes, and updated installer size copy to ~7 MB (Windows) / ~13 MB (macOS).
- **Pricing & Portal Clarity:** Standardized 3-computer seat parity across Pro Yearly and Pro Lifetime, placed the 30-day refund notice beside purchase CTAs, added `"A simplified demo of what the app does."` above the playground, added `aria-live="polite"` status updates, masked the portal `RPL1` key by default with reveal/copy controls, and cleaned copy to sentence case without exclamation marks or hype phrasing.

## Security & Platform
- **CSP Header (`website/vercel.json`):** Added a Content-Security-Policy restricting scripts/connect/frames while allowing Google Fonts and Dodo Payments checkout form actions.
- **Read-Only API Review (`SECURITY_REVIEW.md`):** Audited `website/api/portal.ts` and `website/api/issue-license.ts` without changing either file or breaking API contracts.
