export type ThemePalette = "emerald" | "midnight" | "ember";
export type ThemeMode = "system" | "dark" | "light";
export type Aggressiveness = "conservative" | "balanced" | "bold";
export type DictionaryLanguage =
  | "en"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "it"
  | "nl"
  | "pl"
  | "tr";
export type ExpandOn = "space" | "tab" | "instantly";
export type PasteMode = "auto" | "collective_paste" | "keystroke";
export type AppRuleMode = "on" | "suggest_only" | "off";
export type CaretPlacement = "above" | "below";
export type FixKind =
  | "macro"
  | "autocorrect"
  | "casing"
  | "punctuation"
  | "suggestion_accepted";

export type PageId =
  | "overview"
  | "typo_casing"
  | "suggestions"
  | "macros"
  | "word_guard"
  | "app_rules"
  | "caret_pill"
  | "diagnostics"
  | "preferences"
  | "backup";

export interface EngineConfig {
  spell: {
    enabled: boolean;
    aggressiveness: Aggressiveness;
    ignore_uppercase: boolean;
    ignore_capitalized: boolean;
    languages?: DictionaryLanguage[];
  };
  rules: {
    capitalize_sentence_start: boolean;
    fix_standalone_i: boolean;
    fix_two_initial_capitals: boolean;
    fix_caps_lock_inversion: boolean;
    remove_space_before_punctuation: boolean;
    double_space_to_period: boolean;
    fix_contractions?: boolean;
    fix_repeated_words?: boolean;
    fix_a_an?: boolean;
  };
  suggestions_enabled: boolean;
  paste_mode?: PasteMode;
}

export interface AppSettings {
  engine: EngineConfig;
  suggestions: {
    enabled: boolean;
    accept_with_tab: boolean;
    accept_with_alt_numbers: boolean;
    max_items: number;
  };
  caret_pill: {
    enabled: boolean;
    theme: string;
    placement: CaretPlacement;
    opacity: number;
    accent: string;
    vertical_offset: number;
    auto_hide_seconds: number;
    fade_ms: number;
    show_shortcut_badges: boolean;
  };
  palette: ThemePalette;
  theme_mode: ThemeMode;
  pause_shortcut: string;
  voice_shortcut: string;
  store_typed_text: boolean;
  launch_at_login: boolean;
  onboarding_completed: boolean;
  paused: boolean;
}

export interface OverviewStats {
  total_fixes: number;
  today_fixes: number;
  macros_expanded: number;
  autocorrects: number;
  casing_fixes: number;
  punctuation_fixes: number;
  suggestion_accepts: number;
  active_macros_count: number;
  word_guard_count: number;
  estimated_keystrokes_saved: number;
  daily_counts: Array<{ day: string; count: number }>;
}

export interface MacroRow {
  id: number;
  trigger: string;
  body: string;
  group: string;
  expand_on: ExpandOn;
  use_count: number;
  paste_mode?: PasteMode | null;
  created_at: number;
  updated_at: number;
}

export interface UpsertMacroInput {
  id: number | null;
  trigger: string;
  body: string;
  group: string;
  expand_on: ExpandOn;
  paste_mode?: PasteMode | null;
}

export interface MacroPreviewResult {
  rendered: string;
  needs_prompt: boolean;
  fields: string[];
  caret_left_chars: number;
  uses_clipboard_paste: boolean;
}

export interface WordGuardRow {
  id: number;
  word: string;
}

export interface AppRuleRow {
  id: number;
  app_id: string;
  mode: AppRuleMode;
}

export interface FixRow {
  id: number;
  ts: number;
  typed: string | null;
  result: string;
  kind: FixKind;
}

export interface SuggestionStats {
  learned_unigrams: number;
  learned_bigrams: number;
  learned_trigrams: number;
}

export interface DiagnosticsSnapshot {
  storage: {
    db_path: string;
    schema_version: number;
    macros_count: number;
    words_count: number;
    app_rules_count: number;
    fixes_count: number;
    store_typed_text: boolean;
  };
  log_dir: string;
  paused: boolean;
  os: string;
}

export interface ImportReport {
  imported: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export type LicenseTier = "free" | "pro" | "team";

export interface LicenseStatus {
  active: boolean;
  tier: LicenseTier;
  email: string | null;
  seats: number;
  issued_at: string | null;
  updates_until: string | null;
  build_date: string;
  trial_active: boolean;
  trial_expired: boolean;
  tampered: boolean;
  trial_days_remaining: number;
  trial_started_utc: number | null;
  trial_ends_at: string | null;
  error_kind: string | null;
  error: string | null;
}

export interface ToastMessage {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");
}

export function formatShortcut(kind: "pause" | "command" | "pick1"): string {
  const mac = isMacPlatform();
  if (kind === "pause") return mac ? "⌃⌥A" : "Ctrl+Alt+A";
  if (kind === "command") return mac ? "⌘K" : "Ctrl+K";
  return mac ? "⌥1" : "Alt+1";
}
