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

export interface HowItWorksStep {
  step: string;
  tag: string;
  title: string;
  body: string;
}

export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    step: "01",
    tag: "Windows & macOS",
    title: "Install in 10 seconds",
    body: "Run the lightweight installer once. Replacer sits quietly in your system tray (or menu bar), auto-starts when you log in, and pauses anytime with Ctrl+Alt+A.",
  },
  {
    step: "02",
    tag: "Works in any app",
    title: "Type normally — get instant fixes",
    body: "As you finish a word, Replacer fixes typos across 9 languages, repairs messy capitalization, and expands short triggers into full replies right inside Discord, Slack, Word, or Chrome.",
  },
  {
    step: "03",
    tag: "Zero-network privacy",
    title: "Manage license & backups online",
    body: "Your typing stays 100% on your PC. When you upgrade to Pro or switch computers, sign in on replacer.space/#portal to activate with one click or download your saved backup.",
  },
];

export interface CompleteFeatureCard {
  category: string;
  title: string;
  example?: string;
  description: string;
}

export const COMPLETE_FEATURE_CARDS: CompleteFeatureCard[] = [
  {
    category: "Autocorrect",
    title: "9-language offline spelling",
    example: "definately -> definitely",
    description:
      "Over 82,000 English words plus Spanish, French, German, Portuguese, Italian, Dutch, Polish, and Turkish. Pick Gentle, Balanced, or Bold strength.",
  },
  {
    category: "Smart Casing",
    title: "Fixes Caps Lock & lowercase \"i\"",
    example: "hELLO -> Hello",
    description:
      "Automatically fixes accidental Caps Lock inversions, double-capital starts like \"THis\", standalone \"i\", and extra spaces before periods or commas.",
  },
  {
    category: "Text Snippets",
    title: "Expand triggers into full replies",
    example: "sig + Space -> signature",
    description:
      "Trigger on Space, Tab, or Immediately. Supports {date}, {time}, {clipboard}, date math ({{date+3d}}), interactive fill-in prompts, and cursor placement.",
  },
  {
    category: "Cursor Pill",
    title: "Quiet next-word suggestions",
    example: "Tab or Alt+1..3",
    description:
      "A subtle floating pill near your text cursor completes long words and learns phrases you accept — without ever stealing window focus while you type.",
  },
  {
    category: "Safety Controls",
    title: "Password protection & App Rules",
    example: "1x Undo · 2x Guard",
    description:
      "Automatically skips password fields and Windows AltGr keys. Set any app to On, Suggest Only, or Off, and press Backspace within 2s to undo any change.",
  },
  {
    category: "Portability",
    title: "Web vault, JSON & Espanso import",
    example: "replacer:// activate",
    description:
      "Export your macros, Word Guard, and rules as JSON, import Espanso YAML packs in one click, and store backups safely in your replacer.space account vault.",
  },
];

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
    title: "Autocorrect & casing",
    eyebrow: "Spelling, capitalization, and spacing",
    summary:
      "Fixes misspellings as soon as you press Space, repairs standalone \"i\", fixes double capitals like \"THis\" and Caps Lock slips like \"hELLO\", and removes stray spaces before punctuation.",
    footerLeft: "82k+ English words + 8 European languages",
    footerRight: "Press Backspace within 2s to undo",
  },
  {
    id: "expand",
    title: "Text shortcuts",
    eyebrow: "Reusable replies, dates & variables",
    summary:
      "Turn 2–4 letters into emails, links, or multi-paragraph answers. Matches lowercase, Title Case, or ALL CAPS automatically and pastes long paragraphs cleanly in one shot.",
    footerLeft: "Supports {date}, {time}, {clipboard}, {{cursor}}",
    footerRight: "Trigger on Space, Tab, or Immediately",
  },
  {
    id: "protect",
    title: "Privacy & App Rules",
    eyebrow: "Password boxes stay untouched",
    summary:
      "Replacer checks OS accessibility signals to pause inside password fields automatically, never interferes with international AltGr keys, and lets you disable corrections inside code editors or games.",
    footerLeft: "Works completely offline — never uploads keystrokes",
    footerRight: "Per-app rules: Active, Suggest Only, or Off",
  },
  {
    id: "suggest",
    title: "Cursor suggestions",
    eyebrow: "Accept completions with Tab",
    summary:
      "A small unobtrusive pill near your cursor suggests word completions and next words from phrases you've accepted. Hit Tab or Alt+1..3 to accept, or just keep typing to ignore.",
    footerLeft: "Never steals focus from your active app",
    footerRight: "Revert twice with Backspace -> added to Word Guard",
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
    label: "Instant Speed",
    title: "Runs independently from your keyboard",
    subtitle:
      "Keystrokes pass to a background worker in microseconds, so spellchecking never freezes your cursor or slows down gaming and fast typing.",
    metric: "< 0.01 ms response",
  },
  {
    label: "100% Offline",
    title: "Physically cannot touch the internet",
    subtitle:
      "Your desktop app contains zero tracking, zero analytics, and zero background network access — clearing history permanently compacts your local file.",
    metric: "No internet access",
  },
  {
    label: "Native Windows & Mac",
    title: "Feels like a built-in OS app",
    subtitle:
      "Clean translucent window styling with dark/light modes and 3 themes (Emerald, Midnight, Ember), matching your computer automatically.",
    metric: "5 MB installer",
  },
  {
    label: "Easy Migration",
    title: "Move setups in 10 seconds",
    subtitle:
      "Save a full JSON backup to your replacer.space account vault or import existing Espanso YAML snippet collections whenever you switch PCs.",
    metric: "Cloud vault + JSON",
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
    replacer: "Free · $10/yr or $25 lifetime",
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
  id: "free" | "yearly" | "lifetime";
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
    badge: "14-day full access",
    name: "14-Day Free Trial",
    price: "$0",
    cadence: "14 days free · no card or account required",
    description: "Every Pro feature unlocked for 14 days on Windows 11 or macOS 13+.",
    cta: "Start 14-Day Free Trial",
    features: [
      "Full SymSpell autocorrect & all 9 languages across apps",
      "Unlimited custom macros & per-app rules during trial",
      "Emerald, Midnight & Ember themes + Caret Pill overlay",
      "Espanso YAML migration, Starter Packs & JSON export",
      "Upgrade anytime for $10/yr or $25 lifetime — data stays yours",
    ],
  },
  {
    id: "yearly",
    badge: "Annual pass",
    name: "Pro Yearly",
    price: "$10",
    cadence: "Per year · up to 3 computers",
    description: "All Pro features plus 1 full year of app & dictionary updates — zero cloud lock-in.",
    cta: "Get Pro Yearly — $10/yr",
    features: [
      "Unlimited text macros & unlimited per-app rules",
      "Midnight & Ember palettes across app and caret pill",
      "Espanso YAML bulk migration + JSON backup/restore",
      "Dynamic variables, date math, & multi-line fast paste",
      "12 months of updates (versions you install stay unlocked)",
    ],
  },
  {
    id: "lifetime",
    badge: "Best value",
    name: "Pro Lifetime",
    price: "$25",
    cadence: "One-time payment · lifetime updates",
    description: "Pay once, own Replacer Pro forever across Windows & macOS on up to 3 machines.",
    cta: "Buy Lifetime — $25 once",
    highlighted: true,
    features: [
      "Everything in Pro unlocked permanently",
      "All future dictionary, feature & OS updates included",
      "Use across Windows 11 & macOS 13+ (3 seats)",
      "Commercial & client-work safe — zero network calls",
      "Priority support directly from nips",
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
      q: "Does Replacer handle both autocorrect and text expansion?",
      a: "Yes. Replacer fixes spelling mistakes and messy capitalization as you type, and turns short custom triggers (like 'omw' or 'sig') into full replies or paragraphs anywhere on your computer.",
    },
    {
      id: "02",
      q: "Does it work inside Discord, WhatsApp, Chrome, Word, and VS Code?",
      a: "Yes. Because Replacer works directly at the system level on Windows 11 and macOS 13+, it works across desktop apps and websites alike — and App Rules let you switch it to Suggest Only or Off in code editors and games.",
    },
    {
      id: "03",
      q: "How do accounts and Pro licenses work if the app is offline?",
      a: "The desktop app itself never connects to the internet. You sign into replacer.space/#portal in your browser to view your plan, upload config backups, and click 'Activate in Replacer' to unlock Pro locally in one click.",
    },
    {
      id: "04",
      q: "What languages are built in?",
      a: "Replacer includes an 82,700+ word English dictionary plus Spanish, French, German, Portuguese, Italian, Dutch, Polish, and Turkish — you can enable multiple languages together in Typo and casing.",
    },
    {
      id: "05",
      q: "What if it autocorrects a slang word or someone's name?",
      a: "Press Backspace once within 2 seconds to undo the fix right away. If you undo the same word twice, Replacer adds it to your personal Word Guard list automatically so it won't touch it again.",
    },
    {
      id: "06",
      q: "Does Replacer require extra downloads on a fresh Windows PC or Mac?",
      a: "No extra dependencies. Windows 11 and macOS 13+ run it immediately out of the box (SQLite, dictionaries, and UI assets are bundled inside, with zero C++ Redistributable required). On fresh Windows 10 PCs, the installer automatically sets up Microsoft WebView2 via an embedded bootstrapper.",
    },
  ],
  technical: [
    {
      id: "01",
      q: "Will a keyboard hook slow down typing or gaming?",
      a: "No. The OS hook forwards compact key events over a lock-free channel to a background Rust worker (< 0.01 ms in benchmarks), and App Rules disable Replacer completely inside fullscreen games or terminals.",
    },
    {
      id: "02",
      q: "How can I verify nothing leaves my computer?",
      a: "Replacer's Tauri capability config grants zero network permissions, the UI enforces strict self-only CSP, and CI fails the build if any HTTP client crate exists in desktop dependencies.",
    },
    {
      id: "03",
      q: "How are password boxes and AltGr protected?",
      a: "Windows uses UI Automation password control checks plus active keyboard layout checks for AltGr; macOS checks IsSecureEventInputEnabled() and AXSecureTextField so sensitive fields are always skipped.",
    },
    {
      id: "04",
      q: "How does replacer:// deep-link activation work without HTTP?",
      a: "When you click 'Activate in Replacer' on replacer.space, your OS hands the signed Ed25519 RPL1 token locally to the running Replacer app via Named Pipe / Unix socket IPC and verifies updates_until against compile-time REPLACER_BUILD_DATE.",
    },
    {
      id: "05",
      q: "Why do multi-line snippets paste cleanly as a single block?",
      a: "Short snippets expand via tagged Unicode keystrokes, while multi-line or 200+ character snippets paste atomically through the clipboard and restore your previous clipboard right afterward.",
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
      "Trial anchor: Replacer keeps a small trial record separate from your data so reinstalling doesn't restart the trial.",
    ],
  },
  terms: {
    id: "terms",
    title: "Software license terms",
    tag: "Simple ownership",
    points: [
      "14-Day Free Trial: Includes full Pro features for 14 days with no card or account required. After day 14, automation pauses until you activate Pro; your saved SQLite macros and JSON export stay yours.",
      "Pro Yearly ($10/year): All Pro features on up to 3 computers with 12 months of app & dictionary updates (versions built within your year stay active permanently).",
      "Pro Lifetime ($25 once): All Pro features plus lifetime updates on up to 3 personal or work computers.",
      "Authorship: Independently designed and built in Rust & Tauri 2 by nips.",
    ],
  },
  refund: {
    id: "refund",
    title: "30-day money-back guarantee",
    tag: "Refund policy",
    points: [
      "Full 30-day refunds: If Pro or Team doesn't fit your setup on Windows or macOS, write within 30 days for a full refund.",
      "Your data stays yours: Your saved SQLite vault and exported JSON backups stay on your machine regardless.",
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
