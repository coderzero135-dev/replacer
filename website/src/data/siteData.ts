export const APP_VERSION = "0.1.7";

export const DOWNLOAD_BASE =
  "https://github.com/coderzero135-dev/replacer-downloads/releases/latest/download";

export const INSTALLER_FILENAMES = {
  windowsExe: `Replacer_${APP_VERSION}_x64-setup.exe`,
  windowsMsi: `Replacer_${APP_VERSION}_x64_en-US.msi`,
  macosDmg: `Replacer_${APP_VERSION}_universal.dmg`,
  windowsSums: "SHA256SUMS-x86_64-pc-windows-msvc.txt",
  macosSums: "SHA256SUMS-universal-apple-darwin.txt",
} as const;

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
    body: "Run the installer once (about 7 MB on Windows, 13 MB on macOS). Replacer stays in your tray or menu bar and pauses anytime with Ctrl+Alt+A.",
  },
  {
    step: "02",
    tag: "Works in any app",
    title: "Type normally in every app",
    body: "As you finish a word, Replacer fixes typos across 9 languages, repairs capitalization slips, and expands short triggers inside Discord, Slack, Word, or your browser.",
  },
  {
    step: "03",
    tag: "Separate from the app",
    title: "Manage licenses and backups online",
    body: "The desktop app contains no networking code. Sign in on replacer.space/#portal only when you want to register a key or store an optional backup JSON.",
  },
];

export interface FeatureBenefit {
  category: string;
  title: string;
  example?: string;
  description: string;
}

export const FEATURE_BENEFITS: FeatureBenefit[] = [
  {
    category: "Autocorrect",
    title: "Nine-language offline spelling",
    example: "definately -> definitely",
    description:
      "Includes 82,000+ English words plus Spanish, French, German, Portuguese, Italian, Dutch, Polish, and Turkish. Choose Gentle, Balanced, or Bold strength.",
  },
  {
    category: "Casing",
    title: "Fixes Caps Lock and lowercase \u201ci\u201d",
    example: "hELLO -> Hello",
    description:
      "Repairs accidental Caps Lock inversions, double-capital starts like \u201cTHis\u201d, standalone \u201ci\u201d, and extra spaces before commas or periods.",
  },
  {
    category: "Snippets",
    title: "Expand triggers into full replies",
    example: "sig + Space",
    description:
      "Trigger on Space, Tab, or immediately. Supports {date}, {time}, {clipboard}, date offsets ({{date+3d}}), fill-in prompts, and {{cursor}} placement.",
  },
  {
    category: "Suggestions",
    title: "Quiet next-word cursor pill",
    example: "Tab or Alt+1..3",
    description:
      "A non-focusing suggestion strip near your text cursor completes long words and learns phrases you accept, without pulling focus from your active window.",
  },
  {
    category: "Safety",
    title: "Password boxes and App Rules",
    example: "1x Undo · 2x Guard",
    description:
      "Skips password fields and AltGr combinations automatically. Set any app to Active, Suggest only, or Off, and press Backspace within 2 seconds to revert any edit.",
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
    title: "Autocorrect and casing",
    eyebrow: "Spelling, capitalization, and spacing",
    summary:
      "Fixes misspellings when you press Space, repairs standalone \u201ci\u201d, fixes double capitals like \u201cTHis\u201d and Caps Lock slips like \u201chELLO\u201d, and trims stray spaces before punctuation.",
    footerLeft: "82k+ English words + 8 European languages",
    footerRight: "Press Backspace within 2s to undo",
  },
  {
    id: "expand",
    title: "Text shortcuts",
    eyebrow: "Reusable replies, dates, and variables",
    summary:
      "Turn 2\u20134 letters into email replies, links, or structured steps. Matches lowercase, Title Case, or ALL CAPS automatically and pastes long paragraphs in one step.",
    footerLeft: "Supports {date}, {time}, {clipboard}, {{cursor}}",
    footerRight: "Trigger on Space, Tab, or immediately",
  },
  {
    id: "protect",
    title: "Privacy and App Rules",
    eyebrow: "Password boxes stay untouched",
    summary:
      "Replacer reads OS accessibility flags to pause inside password inputs, leaves AltGr shortcuts intact, and disables automation inside editors, terminals, or games.",
    footerLeft: "Desktop app contains zero networking crates",
    footerRight: "Per-app rules: Active, Suggest only, or Off",
  },
  {
    id: "suggest",
    title: "Cursor suggestions",
    eyebrow: "Accept completions with Tab",
    summary:
      "A small pill near your cursor suggests word completions and next words from phrases you\u2019ve accepted. Press Tab or Alt+1..3 to accept, or keep typing to ignore.",
    footerLeft: "Never steals focus from your active app",
    footerRight: "Undo twice with Backspace to add to Word Guard",
  },
];

export interface TrustBullet {
  title: string;
  detail: string;
}

export const TRUST_BULLETS: TrustBullet[] = [
  {
    title: "Corrections happen locally on your CPU",
    detail:
      "Spellcheck, macro matching, and word suggestions run inside an in-process Rust worker—measured at under 10 ms p99 (0.003 ms median in the engine benchmark suite).",
  },
  {
    title: "The desktop app contains no networking code",
    detail:
      "Tauri capabilities grant zero HTTP permissions, the WebView enforces self-only CSP, and CI fails if any HTTP crate enters the desktop dependency tree.",
  },
  {
    title: "Account and license tools stay separate on the website",
    detail:
      "Signing in, buying a key, or storing an optional JSON backup happens only in your browser on replacer.space/#portal. Activation passes an offline Ed25519 token over local IPC.",
  },
  {
    title: "Password fields and excluded apps are skipped automatically",
    detail:
      "Windows UI Automation and macOS Secure Input signals pause tracking in password prompts, while per-app rules turn automation off in terminals, code editors, or games.",
  },
  {
    title: "Learned data stays local and can be wiped anytime",
    detail:
      "Macros, Word Guard entries, and fix logs live in your local SQLite file. Clearing history deletes rows and runs SQLite VACUUM, and \u201cForget everything\u201d erases user data on disk.",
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
    label: "Typo and casing",
    badge: "Autocorrect",
    title: "Typo and casing rules",
    subtitle:
      "Pick Conservative, Balanced, or Bold spelling repair plus standalone \u201ci\u201d and Caps Lock fixes.",
  },
  {
    id: "macros",
    label: "Text macros",
    badge: "Snippets",
    title: "Text macros editor",
    subtitle:
      "Search triggers, insert {date} or {{cursor}} chips, preview You type / You get, and test in-app.",
  },
  {
    id: "overview",
    label: "Overview",
    badge: "Stats",
    title: "Local activity overview",
    subtitle:
      "Counts stored locally for typos fixed, snippets expanded, and keystrokes saved.",
  },
  {
    id: "pill",
    label: "Caret pill",
    badge: "Overlay",
    title: "Floating caret pill",
    subtitle:
      "Adjust above or below placement, offset, opacity, fade timing, and shortcut badges.",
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
    badge: "Full access for 14 days",
    name: "14-Day Free Trial",
    price: "$0",
    cadence: "14 days free · no card or account required",
    description:
      "Every feature unlocked for 14 days. When the trial ends, typing hooks pause until you enter a key—your saved data remains intact.",
    cta: "Download free trial",
    features: [
      "Every Pro feature unlocked for 14 days out of the box",
      "No credit card, email address, or sign-up needed",
      "Full 9-language SymSpell dictionary and unlimited macros",
      "Export macros, Word Guard, and rules as JSON in any state",
    ],
  },
  {
    id: "yearly",
    badge: "1-year update pass",
    name: "Pro Yearly",
    price: "$10",
    cadence: "Per year · up to 3 computers",
    description:
      "Includes all features and 12 months of app and dictionary updates. Versions released during your pass stay active permanently.",
    cta: "Get Pro Yearly — $10/yr",
    features: [
      "Up to 3 Windows or macOS computers per key",
      "Unlimited text macros, dynamic variables, and per-app rules",
      "Espanso YAML migration + JSON backup and restore",
      "12 months of updates (installed versions never stop working)",
    ],
  },
  {
    id: "lifetime",
    badge: "One-time license",
    name: "Pro Lifetime",
    price: "$25",
    cadence: "One-time payment · up to 3 computers",
    description:
      "Pay once and receive every future Replacer update on Windows 11 and macOS 13+ with no recurring billing.",
    cta: "Buy Pro Lifetime — $25",
    highlighted: true,
    features: [
      "Up to 3 Windows or macOS computers per key",
      "All future app, dictionary, and OS compatibility updates",
      "Verified 100% offline with your signed Ed25519 RPL1 key",
      "Commercial and client-work use included",
    ],
  },
];

export interface FaqItem {
  id: string;
  q: string;
  a: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: "01",
    q: "Does Replacer handle both autocorrect and text expansion?",
    a: "Yes. Replacer fixes spelling mistakes and messy capitalization as you type, and turns short custom triggers (like \u201comw\u201d or \u201csig\u201d) into full replies anywhere on your computer.",
  },
  {
    id: "02",
    q: "Which apps and operating systems are supported?",
    a: "Replacer runs on Windows 11 (and Windows 10 with the embedded WebView2 bootstrapper) and macOS 13+. Because it operates at the OS level, it works across Discord, WhatsApp, Chrome, Word, Notion, and code editors—and App Rules let you disable or limit it per app.",
  },
  {
    id: "03",
    q: "What happens after the 14-day free trial ends?",
    a: "Autocorrect, snippet expansion, and the suggestion pill pause cleanly until you enter an offline license key. Opening the app, viewing or editing saved entries, and exporting JSON backups continue working in every state.",
  },
  {
    id: "04",
    q: "How do Pro accounts and licenses work if the desktop app has no internet code?",
    a: "The desktop app never makes network requests. Account login and optional config backups run only in your browser at replacer.space/#portal, which hands an offline-verifiable Ed25519 RPL1 key to Replacer via local replacer:// activation or copy-paste.",
  },
  {
    id: "05",
    q: "What happens if Pro Yearly expires after 12 months?",
    a: "Versions built within your 12-month update window remain unlocked and continue working offline permanently. You only renew if you want newer releases shipped after your pass date.",
  },
  {
    id: "06",
    q: "How can I verify Replacer is offline and won\u2019t slow down typing or read passwords?",
    a: "You can block replacer.exe in your OS firewall—every feature keeps working normally. The hook forwards keystrokes over a bounded channel measured under 10 ms p99 (0.003 ms median in the Rust engine benchmark) and pauses inside Windows UIA password controls, AltGr combinations, and macOS Secure Input fields.",
  },
  {
    id: "07",
    q: "What if it autocorrects slang, jargon, or a colleague\u2019s name?",
    a: "Press Backspace once within 2 seconds to revert the correction. Undo the same word twice and Replacer adds it to your local Word Guard list automatically so it leaves that word alone.",
  },
];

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
      "No networking code: The desktop app contains no HTTP client crates, analytics, crash reporters, or update pings.",
      "Password protection: Focused password inputs (Windows UIA and macOS Secure Input) are skipped automatically.",
      "Local SQLite control: Original typed text is stored only if you opt in; clearing history deletes rows and runs SQLite VACUUM.",
      "Optional website vault: Your macros, Word Guard, and rules stay on your computer unless you export JSON and upload it to replacer.space/#portal.",
      "Trial anchor: Replacer keeps a small trial record separate from your data so reinstalling doesn\u2019t restart the trial.",
    ],
  },
  terms: {
    id: "terms",
    title: "Software license terms",
    tag: "Simple ownership",
    points: [
      "14-Day Free Trial: Includes all features for 14 days with no card or account required. After day 14, typing hooks pause until you activate a key; your saved SQLite vault and JSON export remain accessible.",
      "Pro Yearly ($10/year): All features on up to 3 computers with 12 months of app and dictionary updates (versions built within your year stay active permanently).",
      "Pro Lifetime ($25 once): All features plus lifetime updates on up to 3 personal or work computers.",
      "Authorship: Independently designed and built in Rust and Tauri 2 by nips.",
    ],
  },
  refund: {
    id: "refund",
    title: "30-day money-back guarantee",
    tag: "Refund policy",
    points: [
      "Full 30-day refunds: If Replacer Pro doesn\u2019t fit your setup on Windows or macOS, write within 30 days for a full refund.",
      "Your data stays yours: Exported JSON backups and local SQLite data remain on your machine regardless.",
      "Direct support: Email support@replacer.space with your order details and I\u2019ll handle it directly.",
    ],
  },
};

export interface PlaygroundMacro {
  trigger: string;
  body: string;
  expandOn: "space" | "tab" | "instantly";
}

export const PLAYGROUND_MACROS: PlaygroundMacro[] = [
  { trigger: "omw", body: "on my way there now.", expandOn: "space" },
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

// Temporary transition aliases until Commits 2-4 replace the old components.
export type SitePalette = "emerald" | "midnight" | "ember";
export const PALETTES: Record<
  SitePalette,
  { id: SitePalette; label: string; accent: string; accentSoft: string; accentGlow: string; tag: string }
> = {
  emerald: { id: "emerald", label: "Deep Green", accent: "#1d5c48", accentSoft: "#e7f0ec", accentGlow: "rgba(29, 92, 72, 0.2)", tag: "Default" },
  midnight: { id: "midnight", label: "Slate", accent: "#2e4866", accentSoft: "#e8eef5", accentGlow: "rgba(46, 72, 102, 0.2)", tag: "Slate" },
  ember: { id: "ember", label: "Warm", accent: "#7c4727", accentSoft: "#f5ece5", accentGlow: "rgba(124, 71, 39, 0.2)", tag: "Warm" },
};
export const COMPLETE_FEATURE_CARDS = FEATURE_BENEFITS;
export const BENTO_CASES: { tag: string; appFrame: string; headline: string; body: string; shortcut: string; expansion: string }[] = [];
export const ENGINEERING_GRID: { label: string; title: string; subtitle: string; metric: string }[] = [];
export const COMPARISON_ROWS: { capability: string; replacer: string; browserExt: string; cloudSaas: string }[] = [];
export const FAQ_DATA = { general: FAQ_ITEMS, technical: FAQ_ITEMS };
