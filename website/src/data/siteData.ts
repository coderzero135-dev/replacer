export type SitePalette = "emerald" | "midnight" | "ember";

export interface PaletteSpec {
  id: SitePalette;
  label: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
  tag: string;
}

export const PALETTES: Record<SitePalette, PaletteSpec> = {
  emerald: {
    id: "emerald",
    label: "Emerald",
    accent: "#34d399",
    accentSoft: "rgba(52, 211, 153, 0.14)",
    accentGlow: "rgba(52, 211, 153, 0.35)",
    tag: "SYSTEM DEFAULT",
  },
  midnight: {
    id: "midnight",
    label: "Midnight",
    accent: "#818cf8",
    accentSoft: "rgba(129, 140, 248, 0.16)",
    accentGlow: "rgba(129, 140, 248, 0.38)",
    tag: "INDIGO FOCUS",
  },
  ember: {
    id: "ember",
    label: "Ember",
    accent: "#fb923c",
    accentSoft: "rgba(251, 146, 60, 0.16)",
    accentGlow: "rgba(251, 146, 60, 0.36)",
    tag: "WARM AMBER",
  },
};

export interface WalkthroughStageItem {
  id: "autocorrect" | "expand" | "protect" | "suggest";
  code: string;
  title: string;
  eyebrow: string;
  summary: string;
  hudLeft: string;
  hudRight: string;
}

export const WALKTHROUGH_STAGES: WalkthroughStageItem[] = [
  {
    id: "autocorrect",
    code: "01",
    title: "AUTOCORRECT",
    eyebrow: "SYMSPELL EN_US + CASING & PUNCTUATION",
    summary:
      "Fix typos in real time with SymSpell across Conservative, Balanced, or Bold edit distance. Automatically repairs standalone 'i', double capitals ('THis'), Caps Lock inversion ('hELLO'), and misplaced spaces before punctuation.",
    hudLeft: ">>>>>>> >> SYMSPELL ENGINE",
    hudRight: "EDIT DISTANCE 1..2 // WORD GUARD PROTECTED",
  },
  {
    id: "expand",
    code: "02",
    title: "EXPAND",
    eyebrow: "CASE-ADAPTIVE MACROS + VARIABLES",
    summary:
      "Type a short trigger and hit Space, Tab, or fire instantly. Replacer adapts casing on the fly (omw, Omw, OMW), injects {date}, {clipboard}, {{date+3d}}, and parks your {{cursor}} right where you edit next.",
    hudLeft: ">>>>>>> >> MACRO ENGINE",
    hudRight: "TRIGGER -> EXPAND // UNICODE + FAST PASTE",
  },
  {
    id: "protect",
    code: "03",
    title: "PROTECT",
    eyebrow: "ZERO HTTP CRATES · HARDWARE HOOKS",
    summary:
      "Built in Rust over WH_KEYBOARD_LL and CGEventTap with zero network permissions. Automatically suppresses inside UIA/AX password fields, macOS Secure Input, terminals, games, and AltGr international chords.",
    hudLeft: ">>>>>>> >> PRIVACY GUARD",
    hudRight: "01001110 01001001 01010000 01010011 // AIR-GAPPED",
  },
  {
    id: "suggest",
    code: "04",
    title: "SUGGEST",
    eyebrow: "ZERO-FOCUS CARET PILL + LOCAL N-GRAMS",
    summary:
      "A borderless click-through pill tracks your exact caret rectangle without ever stealing window focus. Accept next-word or prefix picks with Tab or Alt/Option+1..3, and Backspace within 2 seconds reverts & learns.",
    hudLeft: ">>>>>>> >> CARET OVERLAY",
    hudRight: "TAB // ALT+1..3 // WS_EX_NOACTIVATE",
  },
];

export interface BentoCase {
  tag: string;
  appFrame: string;
  headline: string;
  body: string;
  shortcut: string;
  expansion: string;
}

export const BENTO_CASES: BentoCase[] = [
  {
    tag: "SUPPORT & CHAT",
    appFrame: "Discord · #support-desk",
    headline: "SOLVE TICKETS WITHOUT TYPOS OR COPY-PASTE",
    body: "Expand multi-paragraph troubleshooting replies while SymSpell cleans up live follow-up messages automatically.",
    shortcut: "winver + Space · definately -> definitely",
    expansion: "Instant macro delivery + real-time spelling across Discord, Slack & WhatsApp.",
  },
  {
    tag: "DEVELOPERS",
    appFrame: "VS Code · App Rules Active",
    headline: "SUGGEST ONLY INSIDE YOUR IDE",
    body: "Keep VS Code, Cursor, and Zed free of unwanted corrections using Suggest Only while shells and games stay strictly Off.",
    shortcut: "code.exe -> suggest_only · cmd.exe -> off",
    expansion: "Per-process foreground detection skips code & terminals with zero lag.",
  },
  {
    tag: "DAILY WRITERS",
    appFrame: "Notion / Docs · Word Guard",
    headline: "AUTOCORRECT THAT LEARNS YOUR SLANG",
    body: "Hit Backspace once within 2 seconds to revert any fix. Revert twice and Replacer permanently shields that word in Word Guard.",
    shortcut: "THis -> This · 2x Backspace -> Word Guard",
    expansion: "Casing cleanup + personalized vocabulary stored locally in SQLite.",
  },
];

export interface EngineeringTile {
  index: string;
  title: string;
  subtitle: string;
  metric: string;
}

export const ENGINEERING_GRID: EngineeringTile[] = [
  {
    index: "01",
    title: "SUB-MILLISECOND HOOK PATH",
    subtitle:
      "Low-level keyboard hook relays key events over a lock-free channel to an off-hook worker thread so autocorrect and macros never hitch typing.",
    metric: "2.52 us MEAN",
  },
  {
    index: "02",
    title: "100% AIR-GAPPED PRIVACY",
    subtitle:
      "Zero HTTP client crates in Cargo.lock, zero telemetry, password-field skip via UIA & AX, and instant SQLite VACUUM history purge.",
    metric: "0 BYTES SENT",
  },
  {
    index: "03",
    title: "NATIVE WINDOW VIBRANCY",
    subtitle:
      "Windows 11 Mica backdrop and macOS NSVisualEffect vibrancy paired with CSS blur fallback and 60fps Apple-tuned spring motion.",
    metric: "3 PALETTES x 2",
  },
  {
    index: "04",
    title: "PORTABLE SQLITE + ESPANSO",
    subtitle:
      "Single local SQLite vault with full JSON backup/restore and one-click Espanso YAML match migration offline.",
    metric: "LOCAL SQLITE",
  },
];

export interface ComparisonRow {
  capability: string;
  replacer: string;
  browserExt: string;
  cloudSaas: string;
}

export const COMPARISON_ROWS: ComparisonRow[] = [
  {
    capability: "System-wide Autocorrect in All Desktop Apps",
    replacer: "Included (SymSpell + Casing)",
    browserExt: "Browser tabs only",
    cloudSaas: "Copy-paste / Web only",
  },
  {
    capability: "Case-Adaptive Macros + Dynamic Date/Cursor Variables",
    replacer: "Included",
    browserExt: "Basic snippets / Paid",
    cloudSaas: "Included",
  },
  {
    capability: "Key-Handling Latency",
    replacer: "2.52 µs local Rust hook",
    browserExt: "~180–250 ms cloud",
    cloudSaas: "Cloud round-trip",
  },
  {
    capability: "100% Offline & Zero Network Crates",
    replacer: "Verified (0 HTTP crates)",
    browserExt: "Cloud dependent",
    cloudSaas: "Requires login & sync",
  },
  {
    capability: "Auto Password & Terminal Suppression (UIA / AX)",
    replacer: "Automatic",
    browserExt: "HTML password only",
    cloudSaas: "Manual pause",
  },
  {
    capability: "Backspace Auto-Learn Word Guard",
    replacer: "2x undo auto-protects",
    browserExt: "Manual add button",
    cloudSaas: "No autocorrect",
  },
  {
    capability: "Per-App Modes (On / Suggest Only / Off)",
    replacer: "Included",
    browserExt: "Domain blocklist only",
    cloudSaas: "Limited",
  },
  {
    capability: "Windows 11 + macOS 13+ Native Support",
    replacer: "Both included",
    browserExt: "Browser extension",
    cloudSaas: "Varies by OS",
  },
  {
    capability: "Pricing Model",
    replacer: "Free Core · $19 Lifetime",
    browserExt: "$12–$30 / month",
    cloudSaas: "$10–$20 / month",
  },
];

export interface ShowcaseScreen {
  id: "typo" | "macros" | "overview" | "pill" | "rules";
  label: string;
  badge: string;
  title: string;
  subtitle: string;
}

export const SHOWCASE_SCREENS: ShowcaseScreen[] = [
  {
    id: "typo",
    label: "Typo & casing",
    badge: "AUTOCORRECT",
    title: "Typo and casing rules",
    subtitle: "SymSpell en_US aggressiveness presets, Caps Lock inversion, and punctuation spacing.",
  },
  {
    id: "macros",
    label: "Text macros",
    badge: "MASTER-DETAIL",
    title: "Text macros workspace",
    subtitle: "Live trigger search, category tabs, variable chips, You type / You get preview, and Try it box.",
  },
  {
    id: "overview",
    label: "Overview",
    badge: "LIVE SQLITE STATS",
    title: "Overview telemetry",
    subtitle: "Real local SQLite counts for autocorrects, macros expanded, casing fixes, and keystrokes saved.",
  },
  {
    id: "pill",
    label: "Caret pill",
    badge: "ZERO-FOCUS",
    title: "Floating caret pill",
    subtitle: "Configure above/below placement, pixel offset, opacity, fade ms, and Tab / Alt+1..3 chips.",
  },
  {
    id: "rules",
    label: "App rules",
    badge: "PROCESS GUARD",
    title: "Per-application automation",
    subtitle: "Run full Replacer in chat, Suggest Only in VS Code/Cursor, and hard Off in shells & games.",
  },
];

export interface PricingTier {
  id: "free" | "pro" | "team";
  badge: string;
  name: string;
  price: string;
  originalPrice?: string;
  cadence: string;
  description: string;
  cta: string;
  highlighted?: boolean;
  features: string[];
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "free",
    badge: "CORE FREE",
    name: "CORE FREE",
    price: "$0",
    cadence: "FOREVER · NO CREDIT CARD",
    description: "Everything required for daily offline autocorrect and desktop text expansion.",
    cta: "Download Core Free",
    features: [
      "SymSpell en_US autocorrect (Conservative, Balanced, Bold)",
      "Unlimited local text macros + case adaptation",
      "Zero-focus caret pill & Tab / Alt+1..3 picks",
      "Password field, Secure Input & AltGr safety",
      "JSON & Espanso YAML offline import/export",
    ],
  },
  {
    id: "pro",
    badge: "FOUNDER DEAL · 35% OFF",
    name: "PRO LIFETIME",
    price: "$19",
    originalPrice: "$29",
    cadence: "ONE-TIME LICENSE · 3 DEVICES · 30-DAY GUARANTEE",
    description:
      "Unlock the full n-gram learning brain, dynamic prompt variables, and signed commercial updates.",
    cta: "Get Pro Lifetime — $19",
    highlighted: true,
    features: [
      "Everything in Core Free across Windows 11 & macOS 13+",
      "Local bigram & trigram engine + 2x Backspace Word Guard learning",
      "Dynamic {{custom}} modal prompts, {{date+3d}}, & >200-char paste",
      "Per-app automation profiles (On / Suggest Only / Off)",
      "All v1.x updates + direct support from nips",
    ],
  },
  {
    id: "team",
    badge: "STUDIO / SUPPORT",
    name: "TEAM 5-PACK",
    price: "$49",
    originalPrice: "$95",
    cadence: "ONE-TIME · 5 SEATS · 30-DAY GUARANTEE",
    description:
      "Standardize shared support macros & spelling guards across Discord, Slack, and helpdesk teams.",
    cta: "Buy Team 5-Pack — $49",
    features: [
      "5 Pro Lifetime seats for Windows & macOS",
      "Shareable macro bundle packs (JSON / YAML)",
      "Enterprise MSI & Universal DMG deployment ready",
      "Zero cloud dependency — built for NDA & support desks",
    ],
  },
];

export interface FaqItem {
  id: string;
  q: string;
  a: string;
}

export const FAQ_DATA: Record<"general" | "technical", FaqItem[]> = {
  general: [
    {
      id: "01",
      q: "Does Replacer include both autocorrect and text expansion?",
      a: "Yes. Replacer combines an offline SymSpell en_US autocorrect engine (with Conservative, Balanced, and Bold presets plus smart casing/punctuation fixes) AND a full case-adaptive text macro expander in one lightweight Rust app.",
    },
    {
      id: "02",
      q: "Does it work inside Discord, WhatsApp, Chrome, and games?",
      a: "Yes. Replacer runs via a low-level system hook (WH_KEYBOARD_LL on Windows, CGEventTap on macOS) so fixes and expansions work inside every native and browser app, while App Rules let you disable it automatically inside games or terminals.",
    },
    {
      id: "03",
      q: "What happens if an autocorrect changes slang or a product name?",
      a: "Press Backspace right after a fix (within 2 seconds) to revert it immediately. After two manual undos on the same word, Replacer learns automatically and promotes that word into your protected Word Guard list.",
    },
    {
      id: "04",
      q: "Can I import my existing Espanso or AutoCorrect macros?",
      a: "Yes. Use the built-in Backup and Import view to restore Replacer JSON backups or import Espanso YAML match files offline in one step.",
    },
    {
      id: "05",
      q: "How do paid Pro & Team licenses work if the app is 100% offline?",
      a: "Replacer uses cryptographically signed Ed25519 offline license keys (RPL1) verified against the binary's compile-time build date. That means zero telemetry, zero online DRM pings, zero monthly nagging, and full protection against PC clock tampering.",
    },
  ],
  technical: [
    {
      id: "01",
      q: "How does Replacer stay under 1 millisecond on the keystroke path?",
      a: "The OS hook callback performs zero dictionary lookups, locks, or SQLite writes. It pushes compact key events into a bounded crossbeam channel to a dedicated engine worker thread. Criterion benchmarks measure the mixed key-handling stream at ~2.52 µs mean.",
    },
    {
      id: "02",
      q: "How do you prove there are zero network calls?",
      a: "Tauri capabilities grant zero network permissions, the CSP enforces strict self-only origins, and CI runs a locked dependency check failing the build if reqwest, ureq, isahc, surf, or hyper appears in desktop Cargo graphs.",
    },
    {
      id: "03",
      q: "How are passwords and secure fields protected?",
      a: "Replacer inspects focused control semantics via UI Automation password detection on Windows and IsSecureEventInputEnabled on macOS, immediately bypassing buffering and suggestions in sensitive inputs.",
    },
    {
      id: "04",
      q: "How does the caret pill stay visible without stealing focus?",
      a: "It runs as a secondary borderless window configured with WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT on Windows and a nonactivating NSPanel on macOS, positioned from the live UIA/AX caret rectangle.",
    },
    {
      id: "05",
      q: "How do long macros (200+ characters) paste cleanly without garbling?",
      a: "Short expansions dispatch Unicode key events marked with an injected-event tag so hooks never loop. Expansions over 200 characters paste atomically via clipboard and restore your previous clipboard contents right afterward.",
    },
  ],
};

export interface LegalDocSpec {
  id: "privacy" | "terms" | "refund";
  title: string;
  tag: string;
  points: string[];
}

export const LEGAL_DOCS: Record<"privacy" | "terms" | "refund", LegalDocSpec> = {
  privacy: {
    id: "privacy",
    title: "Privacy & Air-Gapped Data Guarantee",
    tag: "ZERO TELEMETRY POLICY",
    points: [
      "100% On-Device Execution: Replacer contains zero HTTP client crates, zero analytics SDKs, and zero update pings.",
      "Password & Secure Input Suppression: Focused password fields (Windows UIA) and macOS Secure Input sessions are automatically skipped.",
      "Local SQLite Control: Fix history only logs original typed keystrokes if you explicitly opt into 'Store original typed text'. Clearing history executes DELETE + SQLite VACUUM.",
      "No Keystroke Cloud Sync: Your macros, Word Guard words, App Rules, and learned n-grams remain strictly on your drive unless you export a manual JSON backup.",
    ],
  },
  terms: {
    id: "terms",
    title: "Desktop Software License Terms",
    tag: "SINGLE & TEAM LICENSING",
    points: [
      "Core Free: Licensed for personal and daily desktop productivity free of charge with no time limit.",
      "Pro Lifetime ($19): Grants perpetual use of v1.x Pro features on up to 3 personal machines (Windows 11 or macOS 13+).",
      "Team 5-Pack ($49): Grants perpetual commercial use for up to 5 team members across support desks or engineering workstations.",
      "Ownership & Attribution: Replacer is independently engineered in Rust & Tauri 2 by nips.",
    ],
  },
  refund: {
    id: "refund",
    title: "30-Day Money-Back Guarantee",
    tag: "HASSLE-FREE REFUNDS",
    points: [
      "Full 30-Day Window: If Pro Lifetime or Team 5-Pack does not fit your workflow on Windows 11 or macOS 13+, request a full refund within 30 days of purchase.",
      "Core Free Always Works Offline: Your exported JSON macros and local backups remain yours forever even if you downgrade.",
      "Direct Creator Support: Contact support@replacer.space with your order ID for priority troubleshooting or refund processing.",
    ],
  },
};

export interface PlaygroundMacro {
  trigger: string;
  body: string;
  expandOn: "space" | "tab" | "instantly";
}

export const PLAYGROUND_MACROS: PlaygroundMacro[] = [
  { trigger: "omw", body: "on my way there now!", expandOn: "space" },
  { trigger: "brb", body: "be right back in 5 minutes", expandOn: "space" },
  {
    trigger: "sig",
    body: "Best,\nnips — Replacer Desktop ({date})",
    expandOn: "space",
  },
  {
    trigger: "fix",
    body: "1. Press Win + R and run {{command}}\n2. Restart your client and try again.",
    expandOn: "space",
  },
  {
    trigger: "chk",
    body: "Checked cleanly via Replacer @ {time}",
    expandOn: "space",
  },
];

export const PLAYGROUND_SYMSPELL: Record<string, string> = {
  teh: "the",
  definately: "definitely",
  recieve: "receive",
  seperate: "separate",
  occured: "occurred",
  untill: "until",
  wihtout: "without",
  jsut: "just",
  taht: "that",
  becuase: "because",
  langauge: "language",
  keybaord: "keyboard",
};

export const APP_MARQUEE = [
  "DISCORD",
  "WHATSAPP",
  "SLACK",
  "VS CODE",
  "CURSOR",
  "NOTION",
  "CHATGPT",
  "CLAUDE",
  "WINDOWS TERMINAL",
  "TELEGRAM",
];
