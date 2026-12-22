//! macOS foreground application detection using `NSWorkspace.sharedWorkspace.frontmostApplication`.
//!
//! Never uses `AXUIElement` for app identity. Falls back to the process name only when
//! `bundleIdentifier` is `nil` (unsigned helper binaries), recording that fallback flag.

use std::sync::Arc;

use replacer_engine::profiles::ForegroundAppCache;

/// Platform-neutral trait for querying the current foreground app identity.
pub trait ForegroundDetector: Send + Sync {
    /// Returns `(normalized_app_key, used_process_name_fallback)`.
    fn current_foreground_app(&self) -> Option<(String, bool)>;
}

/// Default macOS foreground detector backed by `NSWorkspace`.
#[derive(Debug, Default)]
pub struct MacForegroundDetector;

impl ForegroundDetector for MacForegroundDetector {
    fn current_foreground_app(&self) -> Option<(String, bool)> {
        #[cfg(target_os = "macos")]
        {
            use objc2_app_kit::NSWorkspace;
            let workspace = NSWorkspace::sharedWorkspace();
            let app = workspace.frontmostApplication()?;
            if let Some(bundle_id) = app.bundleIdentifier() {
                let s = bundle_id.to_string();
                if !s.trim().is_empty() {
                    return Some((replacer_engine::profiles::normalize_app_key(&s), false));
                }
            }
            // Fall back to localized process name only when bundleIdentifier is nil.
            let name = app.localizedName()?.to_string();
            if name.trim().is_empty() {
                return None;
            }
            Some((replacer_engine::profiles::normalize_app_key(&name), true))
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    }
}

/// Seeds the foreground cache and observes `NSWorkspaceDidActivateApplicationNotification`
/// to keep the cached app key updated asynchronously on app activation changes.
#[cfg(target_os = "macos")]
pub fn start_foreground_watcher(cache: Arc<ForegroundAppCache>) {
    if let Some((key, fallback)) = MacForegroundDetector.current_foreground_app() {
        cache.update(key, fallback);
    }

    let _ = std::thread::Builder::new()
        .name("replacer-mac-fg-watcher".to_string())
        .spawn(move || {
            use block2::RcBlock;
            use objc2_app_kit::NSWorkspace;
            use objc2_foundation::NSNotification;
            use objc2_foundation::NSString;

            let workspace = NSWorkspace::sharedWorkspace();
            let center = workspace.notificationCenter();
            let name = NSString::from_str("NSWorkspaceDidActivateApplicationNotification");
            let cache_cb = Arc::clone(&cache);
            let block = RcBlock::new(move |_note: std::ptr::NonNull<NSNotification>| {
                if let Some((key, fallback)) = MacForegroundDetector.current_foreground_app() {
                    cache_cb.update(key, fallback);
                } else {
                    cache_cb.clear();
                }
            });
            let _observer = unsafe {
                center.addObserverForName_object_queue_usingBlock(Some(&name), None, None, &block)
            };
        });
}

/// Lightweight metadata for a visible running desktop application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunningAppInfo {
    pub app_id: String,
    pub display_name: String,
    pub is_active: bool,
}

/// Enumerates regular GUI applications via `NSWorkspace.sharedWorkspace.runningApplications`.
#[cfg(target_os = "macos")]
pub fn list_running_apps() -> Vec<RunningAppInfo> {
    use objc2_app_kit::{NSApplicationActivationPolicy, NSWorkspace};
    use std::collections::HashMap;

    let workspace = NSWorkspace::sharedWorkspace();
    let front_bundle = workspace
        .frontmostApplication()
        .and_then(|a| a.bundleIdentifier())
        .map(|s| replacer_engine::profiles::normalize_app_key(&s.to_string()));

    let mut by_id: HashMap<String, RunningAppInfo> = HashMap::new();
    let running = workspace.runningApplications();
    for app in running.iter() {
        if app.activationPolicy() != NSApplicationActivationPolicy::Regular {
            continue;
        }
        let app_id = app
            .bundleIdentifier()
            .map(|s| replacer_engine::profiles::normalize_app_key(&s.to_string()))
            .or_else(|| {
                app.localizedName()
                    .map(|s| replacer_engine::profiles::normalize_app_key(&s.to_string()))
            });
        let Some(app_id) = app_id else {
            continue;
        };
        if app_id.is_empty() {
            continue;
        }
        let display_name = app
            .localizedName()
            .map(|s| s.to_string())
            .unwrap_or_else(|| app_id.clone());
        let is_active = front_bundle.as_deref() == Some(app_id.as_str());
        by_id.entry(app_id.clone()).or_insert(RunningAppInfo {
            app_id,
            display_name,
            is_active,
        });
    }

    let mut apps: Vec<RunningAppInfo> = by_id.into_values().collect();
    apps.sort_by(|a, b| {
        b.is_active.cmp(&a.is_active).then_with(|| {
            a.display_name
                .to_lowercase()
                .cmp(&b.display_name.to_lowercase())
        })
    });
    apps
}

#[cfg(not(target_os = "macos"))]
pub fn list_running_apps() -> Vec<RunningAppInfo> {
    Vec::new()
}

#[cfg(not(target_os = "macos"))]
pub fn start_foreground_watcher(_cache: Arc<ForegroundAppCache>) {}
