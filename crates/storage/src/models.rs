use replacer_engine::macros::{ExpandOn, MacroDef};
use replacer_engine::profiles::{AppOverride, Strength};
use replacer_engine::sink::{AppRuleMode, FixKind};
use replacer_engine::EngineConfig;
use serde::{Deserialize, Serialize};

/// Visual palette choices shared across the UI shell and caret pill.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemePalette {
    #[default]
    Emerald,
    Midnight,
    Ember,
}

/// Appearance mode preference.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    #[default]
    System,
    Dark,
    Light,
}

/// Placement of the floating suggestion pill relative to the caret rectangle.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CaretPlacement {
    Above,
    #[default]
    Below,
}

/// Persisted suggestion interaction settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SuggestionsSettings {
    pub enabled: bool,
    pub accept_with_tab: bool,
    pub accept_with_alt_numbers: bool,
    pub max_items: u8,
}

impl Default for SuggestionsSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            accept_with_tab: true,
            accept_with_alt_numbers: true,
            max_items: 3,
        }
    }
}

/// Persisted overlay settings for the floating caret suggestion pill.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CaretPillSettings {
    pub enabled: bool,
    pub theme: String,
    pub placement: CaretPlacement,
    pub opacity: f32,
    pub accent: String,
    pub vertical_offset: i32,
    pub auto_hide_seconds: u32,
    pub fade_ms: u32,
    pub show_shortcut_badges: bool,
}

impl Default for CaretPillSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            theme: "follow_app".to_string(),
            placement: CaretPlacement::Below,
            opacity: 0.94,
            accent: "palette".to_string(),
            vertical_offset: 8,
            auto_hide_seconds: 4,
            fade_ms: 150,
            show_shortcut_badges: true,
        }
    }
}

fn default_voice_shortcut() -> String {
    #[cfg(target_os = "macos")]
    {
        "Ctrl+Option+V".to_string()
    }
    #[cfg(not(target_os = "macos"))]
    {
        "Ctrl+Alt+V".to_string()
    }
}

/// Complete persistent application configuration stored in `settings`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AppSettings {
    pub engine: EngineConfig,
    pub suggestions: SuggestionsSettings,
    pub caret_pill: CaretPillSettings,
    pub palette: ThemePalette,
    pub theme_mode: ThemeMode,
    pub pause_shortcut: String,
    #[serde(default = "default_voice_shortcut")]
    pub voice_shortcut: String,
    pub store_typed_text: bool,
    pub launch_at_login: bool,
    pub onboarding_completed: bool,
    pub paused: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            engine: EngineConfig {
                suggestions_enabled: true,
                ..EngineConfig::default()
            },
            suggestions: SuggestionsSettings::default(),
            caret_pill: CaretPillSettings::default(),
            palette: ThemePalette::Emerald,
            theme_mode: ThemeMode::System,
            #[cfg(target_os = "macos")]
            pause_shortcut: "Ctrl+Option+A".to_string(),
            #[cfg(not(target_os = "macos"))]
            pause_shortcut: "Ctrl+Alt+A".to_string(),
            voice_shortcut: default_voice_shortcut(),
            store_typed_text: false,
            launch_at_login: true,
            onboarding_completed: false,
            paused: false,
        }
    }
}

/// Stored macro record with timestamps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MacroRow {
    pub id: i64,
    pub trigger: String,
    pub body: String,
    pub group: String,
    pub expand_on: ExpandOn,
    pub use_count: u64,
    #[serde(default)]
    pub paste_mode: Option<replacer_engine::macros::PasteMode>,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<&MacroRow> for MacroDef {
    fn from(row: &MacroRow) -> Self {
        Self {
            id: row.id,
            trigger: row.trigger.clone(),
            body: row.body.clone(),
            group: row.group.clone(),
            expand_on: row.expand_on,
            use_count: row.use_count,
            paste_mode: row.paste_mode,
        }
    }
}

/// Payload used to create or update a macro.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpsertMacroInput {
    pub id: Option<i64>,
    pub trigger: String,
    pub body: String,
    pub group: String,
    pub expand_on: ExpandOn,
    #[serde(default)]
    pub paste_mode: Option<replacer_engine::macros::PasteMode>,
}

/// Stored Word Guard item.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordGuardRow {
    pub id: i64,
    pub word: String,
}

/// Stored per-app override rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppRuleRow {
    pub id: i64,
    pub app_id: String,
    pub mode: AppRuleMode,
}

/// Stored per-app profile override row (`None` means inherit from global).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppOverrideRow {
    pub app_id: String,
    pub strength: Option<Strength>,
    pub macro_groups: Option<Vec<String>>,
    pub grammar: Option<bool>,
    pub pill: Option<bool>,
}

impl From<AppOverrideRow> for AppOverride {
    fn from(row: AppOverrideRow) -> Self {
        Self {
            app_id: row.app_id,
            strength: row.strength,
            macro_groups: row.macro_groups,
            grammar: row.grammar,
            pill: row.pill,
        }
    }
}

/// Raw backup representation allowing strict validation of `strength` strings and `0`/`1`/`null` flags.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupAppOverride {
    pub app_id: String,
    pub strength: Option<String>,
    pub macro_groups: Option<Vec<String>>,
    pub grammar: Option<i64>,
    pub pill: Option<i64>,
}

/// Stored fix history entry (`typed` is `None` unless `store_typed_text` is enabled).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FixRow {
    pub id: i64,
    pub ts: i64,
    pub typed: Option<String>,
    pub result: String,
    pub kind: FixKind,
}

/// Per-day fix bucket for Overview charts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DailyFixCount {
    pub day: String,
    pub count: u64,
}

/// Real metrics aggregated from SQLite tables (never hardcoded constants).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OverviewStats {
    pub total_fixes: u64,
    pub today_fixes: u64,
    pub macros_expanded: u64,
    pub autocorrects: u64,
    pub casing_fixes: u64,
    pub punctuation_fixes: u64,
    pub suggestion_accepts: u64,
    pub active_macros_count: u64,
    pub word_guard_count: u64,
    pub estimated_keystrokes_saved: u64,
    pub daily_counts: Vec<DailyFixCount>,
}

/// Summary counts of locally learned suggestion entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SuggestionStats {
    pub learned_unigrams: u64,
    pub learned_bigrams: u64,
    pub learned_trigrams: u64,
}

/// Storage diagnostic snapshot for the Diagnostics page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiagnosticsInfo {
    pub db_path: String,
    pub schema_version: i64,
    pub macros_count: u64,
    pub words_count: u64,
    pub app_rules_count: u64,
    pub fixes_count: u64,
    pub store_typed_text: bool,
}

/// JSON backup payload exported/imported from the Backup & Import page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BackupBundle {
    pub format_version: u32,
    pub exported_at: i64,
    pub settings: AppSettings,
    pub macros: Vec<MacroRow>,
    pub words: Vec<String>,
    pub app_rules: Vec<AppRuleRow>,
    #[serde(default)]
    pub app_overrides: Vec<BackupAppOverride>,
}

/// Summary returned after importing Replacer JSON or Espanso YAML.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ImportReport {
    pub imported: usize,
    pub updated: usize,
    pub skipped: usize,
    pub errors: Vec<String>,
}
