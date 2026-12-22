//! Lock-free per-app profile overrides resolved from immutable `ArcSwap` snapshots.
//!
//! The keyboard hook path reads `Profiles::load()` (one guard per hook event) and never
//! touches SQLite, the filesystem, or any settings-writer mutex.

use std::collections::HashMap;
use std::sync::Arc;

use arc_swap::{ArcSwap, ArcSwapOption, Guard};
use serde::{Deserialize, Serialize};

use crate::spelling::Aggressiveness;

/// Per-app or global autocorrect aggressiveness level.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Strength {
    Conservative,
    Balanced,
    Bold,
}

impl Strength {
    /// Parses a persisted strength string strictly (only the 3 canonical values).
    pub fn parse_strict(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "conservative" => Some(Self::Conservative),
            "balanced" => Some(Self::Balanced),
            "bold" => Some(Self::Bold),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Conservative => "conservative",
            Self::Balanced => "balanced",
            Self::Bold => "bold",
        }
    }
}

impl From<Aggressiveness> for Strength {
    fn from(value: Aggressiveness) -> Self {
        match value {
            Aggressiveness::Conservative => Self::Conservative,
            Aggressiveness::Balanced => Self::Balanced,
            Aggressiveness::Bold => Self::Bold,
        }
    }
}

impl From<Strength> for Aggressiveness {
    fn from(value: Strength) -> Self {
        match value {
            Strength::Conservative => Self::Conservative,
            Strength::Balanced => Self::Balanced,
            Strength::Bold => Self::Bold,
        }
    }
}

/// Global baseline configuration that per-app overrides inherit from when fields are `None`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Global {
    pub strength: Strength,
    pub macro_groups: Vec<String>,
    pub grammar: bool,
    pub pill: bool,
}

impl Default for Global {
    fn default() -> Self {
        Self {
            strength: Strength::Balanced,
            macro_groups: Vec::new(),
            grammar: true,
            pill: true,
        }
    }
}

/// Per-app override record (`None` in any field means inherit from `Global`).
/// Note: overrides can never disable Word Guard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppOverride {
    pub app_id: String,
    pub strength: Option<Strength>,
    pub macro_groups: Option<Vec<String>>,
    pub grammar: Option<bool>,
    pub pill: Option<bool>,
}

/// Fully resolved effective profile for a single hook event or diagnostic query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Effective {
    pub app_id: Option<String>,
    pub strength: Strength,
    pub macro_groups: Vec<String>,
    pub grammar: bool,
    pub pill: bool,
    /// Word Guard is always enforced; per-app overrides can never disable it.
    pub word_guard_enabled: bool,
    /// Resolution provenance entries explaining which layer supplied each field.
    pub source: Vec<&'static str>,
}

/// Immutable snapshot of global settings and all normalized per-app overrides.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Snapshot {
    pub global: Global,
    pub overrides: HashMap<String, AppOverride>,
}

impl Snapshot {
    /// Builds a normalized snapshot from global defaults and a list of per-app overrides.
    pub fn build(global: Global, overrides: impl IntoIterator<Item = AppOverride>) -> Self {
        let mut map = HashMap::new();
        for mut item in overrides {
            let key = normalize_app_key(&item.app_id);
            if key.is_empty() {
                continue;
            }
            item.app_id = key.clone();
            map.insert(key, item);
        }
        Self {
            global,
            overrides: map,
        }
    }

    /// Resolves the effective profile for `app_key`.
    ///
    /// If `app_key` is `None`, resolves strictly to `Global` (never falls back to a previous app).
    /// When `used_process_name_fallback` is `true` (e.g. macOS unsigned binary with `nil`
    /// `bundleIdentifier`), records `"macos:process_name_fallback"` in `source`.
    pub fn resolve(&self, app_key: Option<&str>, used_process_name_fallback: bool) -> Effective {
        let mut source = Vec::with_capacity(6);
        if used_process_name_fallback {
            source.push("macos:process_name_fallback");
        }

        let Some(raw_key) = app_key else {
            source.push("no_cached_app_key");
            source.push("strength:global");
            source.push("macro_groups:global");
            source.push("grammar:global");
            source.push("pill:global");
            return Effective {
                app_id: None,
                strength: self.global.strength,
                macro_groups: self.global.macro_groups.clone(),
                grammar: self.global.grammar,
                pill: self.global.pill,
                word_guard_enabled: true,
                source,
            };
        };

        let norm = normalize_app_key(raw_key);
        let ov = self.overrides.get(&norm);

        let strength = match ov.and_then(|o| o.strength) {
            Some(s) => {
                source.push("strength:override");
                s
            }
            None => {
                source.push("strength:global");
                self.global.strength
            }
        };

        let macro_groups = match ov.and_then(|o| o.macro_groups.as_ref()) {
            Some(groups) => {
                source.push("macro_groups:override");
                groups.clone()
            }
            None => {
                source.push("macro_groups:global");
                self.global.macro_groups.clone()
            }
        };

        let grammar = match ov.and_then(|o| o.grammar) {
            Some(g) => {
                source.push("grammar:override");
                g
            }
            None => {
                source.push("grammar:global");
                self.global.grammar
            }
        };

        let pill = match ov.and_then(|o| o.pill) {
            Some(p) => {
                source.push("pill:override");
                p
            }
            None => {
                source.push("pill:global");
                self.global.pill
            }
        };

        Effective {
            app_id: Some(norm),
            strength,
            macro_groups,
            grammar,
            pill,
            word_guard_enabled: true,
            source,
        }
    }
}

/// Lock-free container holding the active immutable `Snapshot`.
///
/// Writers rebuild a new `Snapshot` after SQLite commit succeeds and call `publish`.
/// Readers on the hook thread call `load()` once per event.
#[derive(Debug)]
pub struct Profiles {
    inner: ArcSwap<Snapshot>,
}

impl Profiles {
    pub fn new(snapshot: Snapshot) -> Self {
        Self {
            inner: ArcSwap::from_pointee(snapshot),
        }
    }

    /// Lock-free read returning a guard to the current immutable snapshot.
    #[inline]
    pub fn load(&self) -> Guard<Arc<Snapshot>> {
        self.inner.load()
    }

    /// Atomically publishes a newly rebuilt snapshot after persistence succeeds.
    #[inline]
    pub fn publish(&self, snapshot: Snapshot) {
        self.inner.store(Arc::new(snapshot));
    }
}

impl Default for Profiles {
    fn default() -> Self {
        Self::new(Snapshot::default())
    }
}

/// Cached foreground app identity updated asynchronously by OS foreground-change hooks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CachedAppIdentity {
    pub key: String,
    pub used_process_name_fallback: bool,
}

/// Lock-free cache storing the latest foreground app identity observed by the OS.
/// Never falls back to a previous app if empty.
#[derive(Debug, Default)]
pub struct ForegroundAppCache {
    current: ArcSwapOption<CachedAppIdentity>,
}

impl ForegroundAppCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// Updates the cached identity from a foreground-change callback (`EVENT_SYSTEM_FOREGROUND`
    /// or `NSWorkspaceDidActivateApplicationNotification`).
    #[inline]
    pub fn update(&self, app_key: impl AsRef<str>, used_process_name_fallback: bool) {
        let norm = normalize_app_key(app_key.as_ref());
        if norm.is_empty() {
            self.current.store(None);
            return;
        }
        self.current.store(Some(Arc::new(CachedAppIdentity {
            key: norm,
            used_process_name_fallback,
        })));
    }

    /// Clears the cached identity (e.g. when focus is lost or unknown).
    #[inline]
    pub fn clear(&self) {
        self.current.store(None);
    }

    /// Lock-free read of the current cached foreground identity.
    #[inline]
    pub fn load(&self) -> Guard<Option<Arc<CachedAppIdentity>>> {
        self.current.load()
    }
}

/// Normalizes an executable name or bundle identifier into a canonical lookup key.
#[inline]
pub fn normalize_app_key(raw: &str) -> String {
    raw.trim().to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_global() -> Global {
        Global {
            strength: Strength::Balanced,
            macro_groups: vec!["All".to_string(), "Chat".to_string()],
            grammar: true,
            pill: true,
        }
    }

    #[test]
    fn none_app_key_resolves_strictly_to_global() {
        let snap = Snapshot::build(
            sample_global(),
            [AppOverride {
                app_id: "code.exe".to_string(),
                strength: Some(Strength::Conservative),
                macro_groups: Some(vec!["Code".to_string()]),
                grammar: Some(false),
                pill: Some(false),
            }],
        );

        let eff = snap.resolve(None, false);
        assert_eq!(eff.app_id, None);
        assert_eq!(eff.strength, Strength::Balanced);
        assert_eq!(eff.macro_groups, vec!["All", "Chat"]);
        assert!(eff.grammar);
        assert!(eff.pill);
        assert!(eff.word_guard_enabled);
        assert!(eff.source.contains(&"no_cached_app_key"));
        assert!(eff.source.contains(&"strength:global"));
    }

    #[test]
    fn table_driven_inherit_and_override_matrix() {
        let cases = [
            // (strength_ov, groups_ov, grammar_ov, pill_ov)
            (None, None, None, None),
            (Some(Strength::Bold), None, None, None),
            (None, Some(vec!["Code".to_string()]), None, None),
            (None, None, Some(false), None),
            (None, None, None, Some(false)),
            (
                Some(Strength::Conservative),
                Some(vec!["Email".to_string()]),
                Some(false),
                Some(false),
            ),
        ];

        let global = sample_global();
        for (i, (strength_ov, groups_ov, grammar_ov, pill_ov)) in cases.into_iter().enumerate() {
            let app = format!("app{i}.exe");
            let snap = Snapshot::build(
                global.clone(),
                [AppOverride {
                    app_id: app.clone(),
                    strength: strength_ov,
                    macro_groups: groups_ov.clone(),
                    grammar: grammar_ov,
                    pill: pill_ov,
                }],
            );
            let eff = snap.resolve(Some(&app), false);
            assert_eq!(eff.strength, strength_ov.unwrap_or(global.strength));
            assert_eq!(
                eff.macro_groups,
                groups_ov
                    .as_ref()
                    .cloned()
                    .unwrap_or_else(|| global.macro_groups.clone())
            );
            assert_eq!(eff.grammar, grammar_ov.unwrap_or(global.grammar));
            assert_eq!(eff.pill, pill_ov.unwrap_or(global.pill));
            assert!(eff.word_guard_enabled);
            assert!(eff.source.contains(&if strength_ov.is_some() {
                "strength:override"
            } else {
                "strength:global"
            }));
            assert!(eff.source.contains(&if groups_ov.is_some() {
                "macro_groups:override"
            } else {
                "macro_groups:global"
            }));
            assert!(eff.source.contains(&if grammar_ov.is_some() {
                "grammar:override"
            } else {
                "grammar:global"
            }));
            assert!(eff.source.contains(&if pill_ov.is_some() {
                "pill:override"
            } else {
                "pill:global"
            }));
        }
    }

    #[test]
    fn bold_override_on_one_app_never_affects_another_app() {
        let snap = Snapshot::build(
            sample_global(),
            [AppOverride {
                app_id: "discord.exe".to_string(),
                strength: Some(Strength::Bold),
                macro_groups: None,
                grammar: None,
                pill: None,
            }],
        );
        let discord = snap.resolve(Some("DISCORD.EXE"), false);
        let notepad = snap.resolve(Some("notepad.exe"), false);
        assert_eq!(discord.strength, Strength::Bold);
        assert_eq!(notepad.strength, Strength::Balanced);
        assert!(discord.source.contains(&"strength:override"));
        assert!(notepad.source.contains(&"strength:global"));
    }

    #[test]
    fn stale_cached_key_replaced_before_next_resolution() {
        let profiles = Profiles::new(Snapshot::build(
            sample_global(),
            [
                AppOverride {
                    app_id: "discord.exe".to_string(),
                    strength: Some(Strength::Bold),
                    macro_groups: None,
                    grammar: None,
                    pill: None,
                },
                AppOverride {
                    app_id: "code.exe".to_string(),
                    strength: Some(Strength::Conservative),
                    macro_groups: None,
                    grammar: Some(false),
                    pill: None,
                },
            ],
        ));
        let cache = ForegroundAppCache::new();
        cache.update("discord.exe", false);

        // Simulate OS foreground focus event switching to VS Code before next keystroke.
        cache.update("code.exe", false);
        let snap = profiles.load();
        let identity = cache.load();
        let eff = snap.resolve(
            identity.as_ref().map(|i| i.key.as_str()),
            identity
                .as_ref()
                .is_some_and(|i| i.used_process_name_fallback),
        );
        assert_eq!(eff.app_id.as_deref(), Some("code.exe"));
        assert_eq!(eff.strength, Strength::Conservative);
        assert!(!eff.grammar);
    }

    #[test]
    fn macos_process_name_fallback_is_recorded_in_source() {
        let snap = Snapshot::build(sample_global(), []);
        let eff = snap.resolve(Some("unsigned-helper"), true);
        assert!(eff.source.contains(&"macos:process_name_fallback"));
    }
}
