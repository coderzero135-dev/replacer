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
    accentGlow: "rgba(52, 211, 153, 0.25)",
    tag: "Default",
  },
  midnight: {
    id: "midnight",
    label: "Midnight",
    accent: "#818cf8",
    accentSoft: "rgba(129, 140, 248, 0.16)",
    accentGlow: "rgba(129, 140, 248, 0.25)",
    tag: "Indigo",
  },
  ember: {
    id: "ember",
    label: "Ember",
    accent: "#fb923c",
    accentSoft: "rgba(251, 146, 60, 0.16)",
    accentGlow: "rgba(251, 146, 60, 0.25)",
    tag: "Warm Amber",
  },
};

export interface WalkthroughStageItem {
  id: "autocorrect" | "expand" | "protect" | "suggest";
  title: string;
  eyebrow: string;
  summary: string;
  footerLeft: string;
  footerRight: string;
}

export const WALKTHROUGH_STAGES: WalkthroughStageItem[] = [
  {
    id: "autocorrect",
    title: "Autocorrect",
    eyebrow: "Spelling, capitalization, and spacing",
    summary:
      "Catches common typos as you finish each word, fixes standalone 'i', repairs double capitals like 'THis' and Caps Lock slips like 'hELLO', and tidies punctuation spacing.",
    footerLeft: "SymSpell en_US dictionary · 3 aggressiveness levels",
    footerRight: "Press Backspace within 2s to undo",
  },
  {
    id: "expand",
    title: "Text snippets",
    eyebrow: "Case-adaptive macros and variables",
    summary:
      "Turn short triggers into full replies, signatures, or steps on Space, Tab, or immediately. Adapts lowercase, Title Case, and ALL CAPS automatically and supports dates, clipboard, and cursor placement.",
    footerLeft: "Supports {date}, {time}, {clipboard}, {{cursor}}",
    footerRight: "Pastes long paragraphs cleanly at once",
  },
  {
    id: "protect",
    title: "Privacy & safety",
    eyebrow: "Password detection and app rules",
    summary:
      "Your keystrokes stay on your machine. Replacer checks OS accessibility flags to skip password fields automatically, respects AltGr shortcuts, and can stay Off inside terminals or games.",
    footerLeft: "No keystroke cloud sync · Local SQLite file",
    footerRight: "Windows UIA + macOS Secure Input checks",
  },
  {
    id: "suggest",
    title: "Next-word pill",
    eyebrow: "Quiet completions near your cursor",
    summary:
      "A borderless pill shows word completions and next-word picks from words you accept, without ever stealing focus from what you're writing. Hit Tab or Alt+1..3, or keep typing to ignore it.",
    footerLeft: "Never steals window focus",
    footerRight: "Accept with Tab or Alt+1..3",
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
    tag: "Support & chat",
    appFrame: "Discord · Slack · WhatsApp",
    headline: "Reply cleanly without copy-pasting",
    body: "Expand multi-line troubleshooting steps from a 3-letter trigger while spelling and capitalization fixes keep quick chat replies readable.",
    shortcut: "winver + Space · definately -> definitely",
    expansion: "Works directly inside native desktop and browser chat apps.",
  },
  {
    tag: "Code editors",
    appFrame: "VS Code · Cursor · Terminal",
    headline: "Stay out of the way while coding",
    body: "Set editors to Suggest Only so typos aren't rewritten mid-variable, and keep Command Prompt, PowerShell, or games completely Off.",
    shortcut: "code.exe -> Suggest only · wt.exe -> Off",
    expansion: "App Rules switch automatically based on your active window.",
  },
  {
    tag: "Notes & email",
    appFrame: "Notion · Gmail · Docs",
    headline: "Learns your slang after two undos",
    body: "If Replacer changes a teammate's name or slang, press Backspace once within 2 seconds to revert it. Do that twice and it's protected permanently.",
    shortcut: "THis -> This · 2x undo -> Word Guard",
    expansion: "Your personal Word Guard list is saved locally in SQLite.",
  },
];

export interface EngineeringTile {
  label: string;
  title: string;
  subtitle: string;
  metric: string;
}

export const ENGINEERING_GRID: EngineeringTile[] = [
  {
    label: "Responsiveness",
    title: "Off-hook worker thread",
    subtitle:
      "The OS keyboard hook forwards key events over a lock-free channel and returns immediately, so dictionary checks and SQLite never slow down your typing.",
    metric: "~2.5 µs mean",
  },
  {
    label: "Privacy",
    title: "Completely offline by design",
    subtitle:
      "No analytics, no account required, no background network requests. History cleanup deletes rows and vacuums the local database.",
    metric: "0 network crates",
  },
  {
    label: "Native UI",
    title: "Built for Windows 11 & macOS",
    subtitle:
      "Uses Windows Mica and macOS vibrancy alongside Emerald, Midnight, and Ember palettes in both dark and light mode.",
    metric: "Tauri 2 + Rust",
  },
  {
    label: "Portability",
    title: "JSON backups & Espanso import",
    subtitle:
      "Move your macros, Word Guard, and App Rules anytime with full JSON backup/restore or one-click Espanso YAML import.",
    metric: "Local SQLite",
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
    capability: "Works inside Discord, Slack, Notes & desktop apps",
    replacer: "Yes (system-wide)",
    browserExt: "Browser tabs only",
    cloudSaas: "Varies by app",
  },
  {
    capability: "Autocorrect + casing fixes + text macros together",
    replacer: "All included",
    browserExt: "Mostly grammar checks",
    cloudSaas: "Snippets only",
  },
  {
    capability: "Runs 100% offline with zero keystroke uploads",
    replacer: "Yes (local SQLite)",
    browserExt: "Sends text to cloud",
    cloudSaas: "Requires account sync",
  },
  {
    capability: "Password field & game/terminal protection",
    replacer: "Automatic + App Rules",
    browserExt: "HTML inputs only",
    cloudSaas: "Manual toggle",
  },
  {
    capability: "Auto-learns words you undo twice",
    replacer: "Yes (Word Guard)",
    browserExt: "Manual ignore",
    cloudSaas: "No autocorrect",
  },
  {
    capability: "Pricing",
    replacer: "Free core · $19 once",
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
    badge: "Autocorrect",
    title: "Typo and casing rules",
    subtitle: "Pick Conservative, Balanced, or Bold spelling repair plus standalone 'i' and Caps Lock fixes.",
  },
  {
    id: "macros",
    label: "Text macros",
    badge: "Snippets",
    title: "Text macros editor",
    subtitle: "Search triggers, insert {date} or {{cursor}} chips, preview You type / You get, and test live.",
  },
  {
    id: "overview",
    label: "Overview",
    badge: "Stats",
    title: "Local activity overview",
    subtitle: "Counts stored locally for typos fixed, snippets expanded, and keystrokes saved.",
  },
  {
    id: "pill",
    label: "Caret pill",
    badge: "Overlay",
    title: "Floating caret pill",
    subtitle: "Adjust above or below placement, offset, opacity, fade timing, and shortcut badges.",
  },
  {
    id: "rules",
    label: "App rules",
    badge: "Per-app",
    title: "Per-application behavior",
    subtitle: "Choose Active, Suggest only, or Off per executable or bundle ID.",
  },
];

export interface PricingTier {
  id: "free" | "pro" | "team";
  badge: string;
  name: string;
  price: string;
  cadence: string;
  description: string;
  cta: string;
  highlighted?: boolean;
  features: string[];
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "free",
    badge: "Free forever",
    name: "Core Free",
    price: "$0",
    cadence: "No account or credit card required",
    description: "Fast offline autocorrect, smart casing, and everyday snippets.",
    cta: "Download Free",
    features: [
      "SymSpell autocorrect & casing cleanup across all apps",
      "Local text snippets with case adaptation",
      "Non-focus Caret Pill with Tab & Alt+1..3",
      "Password field protection & AltGr safety",
      "JSON backup & Espanso YAML import",
    ],
  },
  {
    id: "pro",
    badge: "Most popular",
    name: "Pro",
    price: "$19",
    cadence: "One-time payment · up to 3 computers",
    description: "Everything unlocked offline for power writers, coders, and support workflows.",
    cta: "Buy Pro — $19",
    highlighted: true,
    features: [
      "Everything in Core Free for Windows 11 & macOS 13+",
      "Per-app automation profiles (On / Suggest only / Off)",
      "Date math {{date+3d}}, {{cursor}}, & prompt variables",
      "Collective fast paste for multi-paragraph templates",
      "v1.x updates & direct support from nips",
    ],
  },
  {
    id: "team",
    badge: "For small teams",
    name: "Team 5-Pack",
    price: "$49",
    cadence: "One-time payment · 5 seats",
    description: "Share consistent macros and spelling guards across a support or engineering team.",
    cta: "Buy Team — $49",
    features: [
      "5 Pro offline keys for Windows & macOS",
      "Shareable JSON & Espanso macro bundles",
      "Windows MSI & macOS Universal DMG installers",
      "Zero cloud servers — safe for client & NDA work",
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
      q: "Does Replacer do both autocorrect and text expansion?",
      a: "Yes. You get real-time spelling and capitalization cleanup alongside custom text snippets in one lightweight desktop app.",
    },
    {
      id: "02",
      q: "Does it work inside Discord, WhatsApp, Chrome, and VS Code?",
      a: "Yes. Because Replacer runs at the OS input level on Windows and macOS, it works everywhere you type — and App Rules let you turn it to Suggest Only or Off in code editors, terminals, and games.",
    },
    {
      id: "03",
      q: "What if it autocorrects a slang word or teammate's name?",
      a: "Press Backspace within 2 seconds to revert any fix right away. After two undos on the same word, Replacer adds it to Word Guard so it won't touch it again.",
    },
    {
      id: "04",
      q: "Can I move my snippets from Espanso or JSON backups?",
      a: "Yes. Open Backup and import inside the app to bring in your Espanso YAML files or Replacer JSON backups in one click.",
    },
    {
      id: "05",
      q: "How do Pro keys work without internet access?",
      a: "Your key uses an offline Ed25519 signature (RPL1) verified directly against the app binary's build date — no activation servers, no periodic license pings, and no clock-tampering issues.",
    },
  ],
  technical: [
    {
      id: "01",
      q: "Will a keyboard hook slow down typing or gaming?",
      a: "No. The OS hook forwards compact key events over a lock-free channel to a background worker thread and returns immediately, and App Rules can disable Replacer completely inside games.",
    },
    {
      id: "02",
      q: "How can I trust that nothing is sent over the network?",
      a: "Replacer's Tauri permissions grant no network access, the UI enforces strict self-only CSP, and CI verifies zero HTTP client crates exist in desktop dependency trees.",
    },
    {
      id: "03",
      q: "How are password boxes protected?",
      a: "Windows uses UI Automation password control detection and macOS checks IsSecureEventInputEnabled() and AXSecureTextField so sensitive fields are skipped automatically.",
    },
    {
      id: "04",
      q: "Why doesn't the suggestion pill steal focus from my window?",
      a: "It's a separate borderless overlay with WS_EX_NOACTIVATE | WS_EX_TRANSPARENT on Windows and a non-activating NSPanel on macOS, anchored to the live UIA/AX caret rectangle.",
    },
    {
      id: "05",
      q: "Why do long multi-line snippets paste cleanly as a single block?",
      a: "Short snippets type via tagged Unicode key events, while multi-line or 200+ character snippets paste atomically through the clipboard and restore your previous clipboard right afterward.",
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
    title: "Privacy policy",
    tag: "On-device only",
    points: [
      "Zero network calls: Replacer contains no HTTP client crates, analytics, crash reporters, or update pings.",
      "Password protection: Focused password inputs (Windows UIA & macOS Secure Input) are skipped automatically.",
      "Local SQLite control: Original typed text is stored only if you opt in; clearing history deletes rows and runs SQLite VACUUM.",
      "Manual backups only: Your macros, Word Guard, and rules stay on your computer unless you export a JSON file.",
    ],
  },
  terms: {
    id: "terms",
    title: "Software license terms",
    tag: "Simple ownership",
    points: [
      "Core Free: Free for personal daily use on Windows 11 and macOS 13+ with no expiration.",
      "Pro ($19): One-time license for v1.x Pro features on up to 3 personal computers.",
      "Team 5-Pack ($49): One-time commercial license for up to 5 seats across support or engineering teams.",
      "Authorship: Independently designed and built in Rust & Tauri 2 by nips.",
    ],
  },
  refund: {
    id: "refund",
    title: "30-day money-back guarantee",
    tag: "Refund policy",
    points: [
      "Full 30-day refunds: If Pro or Team doesn't fit your setup on Windows or macOS, write within 30 days for a full refund.",
      "Your data stays yours: Exported JSON backups and Core Free continue working offline regardless.",
      "Direct support: Email support@replacer.space with your order details and I'll sort it out directly.",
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
    body: "Best,\nnips — Replacer ({date})",
    expandOn: "space",
  },
  {
    trigger: "fix",
    body: "1. Press Win + R and run {{command}}\n2. Restart your client and try again.",
    expandOn: "space",
  },
  {
    trigger: "chk",
    body: "Checked via Replacer @ {time}",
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
  "Discord",
  "WhatsApp",
  "Slack",
  "VS Code",
  "Cursor",
  "Notion",
  "Gmail",
  "ChatGPT",
  "Claude",
  "Linear",
  "Windows Terminal",
  "Telegram",
];
