#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

//! macOS platform layer: CGEventTap loop with automatic disabled-tap recovery,
//! CGEventPost output tagged with `EVENT_SOURCE_USER_DATA`, AXUIElement caret and
//! secure-input checks, and Accessibility + Input Monitoring permission onboarding.

pub mod ax;
pub mod error;
pub mod events;
pub mod foreground;
pub mod output;
pub mod permissions;
pub mod tap;

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::thread::{self, JoinHandle};

use chrono::Local;
use crossbeam_channel::{bounded, Receiver, Sender};
use replacer_engine::error::EngineError;
use replacer_engine::macros::MacroDef;
use replacer_engine::sink::{
    AppRuleMode, FixRecord, InputSink, KeyEvent, PendingPrompt, RuntimeState, SuggestionItem,
};
use replacer_engine::{Engine, EngineConfig};
use tracing::{error, info, warn};

use ax::{query_caret_rect, query_foreground_context, CaretRect};
pub use error::MacPlatformError;
use events::{map_mac_keycode, MacTapMessage, TapDisabledReason};
use tap::{MacEventTapHandle, MacTapSharedState};

#[cfg(target_os = "macos")]
pub fn platform_name() -> &'static str {
    "macos"
}

#[cfg(not(target_os = "macos"))]
pub fn platform_name() -> &'static str {
    "macos-stub"
}

/// Control messages sent from the app shell to update live engine configuration cleanly.
#[derive(Debug, Clone)]
pub enum MacEngineControl {
    UpdateConfig(EngineConfig),
    ReplaceMacros(Vec<MacroDef>),
    ReplaceWordGuard(Vec<String>),
    ReplaceAppRules(HashMap<String, AppRuleMode>),
    SetPaused(bool),
    CompletePrompt {
        prompt_id: u64,
        values: HashMap<String, String>,
    },
    Shutdown,
}

/// Event callbacks emitted off the engine worker thread for UI/overlay/storage consumers.
pub trait MacRuntimeObserver: Send + Sync + 'static {
    fn on_fix(&self, fix: FixRecord);
    fn on_pause_changed(&self, paused: bool);
    fn on_suggestions(&self, items: &[SuggestionItem], caret: Option<CaretRect>);
    fn on_word_guard_learned(&self, word: String);
    fn on_prompt_requested(&self, prompt: PendingPrompt);
    fn on_tap_reenabled(&self, reason: TapDisabledReason);
    fn on_key_activity(&self, _timestamp_ms: u64) {}
}

/// Accounts for the single already-committed trigger character when erasing via CGEventPost.
pub(crate) struct PassthroughAdjustingSink<F>
where
    F: FnMut(&[SuggestionItem]),
{
    pending_passthrough_backspace: bool,
    on_suggestions: F,
    last_prompt: Option<PendingPrompt>,
}

impl<F> PassthroughAdjustingSink<F>
where
    F: FnMut(&[SuggestionItem]),
{
    fn new(already_committed_to_os: bool, on_suggestions: F) -> Self {
        Self {
            pending_passthrough_backspace: already_committed_to_os,
            on_suggestions,
            last_prompt: None,
        }
    }

    fn effective_backspaces(&mut self, engine_count: usize) -> usize {
        if self.pending_passthrough_backspace {
            self.pending_passthrough_backspace = false;
            engine_count.saturating_add(1)
        } else {
            engine_count
        }
    }
}

impl<F> InputSink for PassthroughAdjustingSink<F>
where
    F: FnMut(&[SuggestionItem]),
{
    fn send_backspaces(&mut self, count: usize) -> Result<(), EngineError> {
        let adjusted = self.effective_backspaces(count);
        output::send_backspaces(adjusted).map_err(|e| EngineError::SinkFailure(e.to_string()))
    }

    fn send_text(&mut self, text: &str) -> Result<(), EngineError> {
        output::send_unicode_text(text).map_err(|e| EngineError::SinkFailure(e.to_string()))
    }

    fn paste_text_and_restore(&mut self, text: &str) -> Result<(), EngineError> {
        output::paste_text_and_restore(text).map_err(|e| EngineError::SinkFailure(e.to_string()))
    }

    fn move_caret_left(&mut self, count: usize) -> Result<(), EngineError> {
        output::send_left_arrows(count).map_err(|e| EngineError::SinkFailure(e.to_string()))
    }

    fn show_suggestions(&mut self, items: &[SuggestionItem]) -> Result<(), EngineError> {
        (self.on_suggestions)(items);
        Ok(())
    }

    fn hide_suggestions(&mut self) -> Result<(), EngineError> {
        (self.on_suggestions)(&[]);
        Ok(())
    }

    fn request_prompt(&mut self, prompt: &PendingPrompt) -> Result<(), EngineError> {
        let _ = self.effective_backspaces(0);
        self.last_prompt = Some(prompt.clone());
        Ok(())
    }
}

/// Live macOS engine host owning the `CGEventTap` handle and dedicated worker thread.
pub struct MacEngineRuntime {
    shared: Arc<MacTapSharedState>,
    control_tx: Sender<MacEngineControl>,
    tap: Option<MacEventTapHandle>,
    worker: Option<JoinHandle<()>>,
}

impl MacEngineRuntime {
    pub fn start(
        mut engine: Engine,
        initial_paused: bool,
        app_rules: HashMap<String, AppRuleMode>,
        observer: Arc<dyn MacRuntimeObserver>,
    ) -> Result<Self, MacPlatformError> {
        let shared = Arc::new(MacTapSharedState::default());
        shared.paused.store(initial_paused, Ordering::Release);

        let (tap, tap_rx) = MacEventTapHandle::start(Arc::clone(&shared))?;
        let (control_tx, control_rx) = bounded::<MacEngineControl>(128);
        let shared_worker = Arc::clone(&shared);

        let worker = thread::Builder::new()
            .name("replacer-mac-engine".to_string())
            .spawn(move || {
                mac_engine_worker_loop(
                    &mut engine,
                    app_rules,
                    tap_rx,
                    control_rx,
                    shared_worker,
                    observer,
                );
            })
            .map_err(|e| MacPlatformError::EventTapInstall(e.to_string()))?;

        Ok(Self {
            shared,
            control_tx,
            tap: Some(tap),
            worker: Some(worker),
        })
    }

    pub fn shared_state(&self) -> &Arc<MacTapSharedState> {
        &self.shared
    }

    pub fn send_control(&self, cmd: MacEngineControl) -> Result<(), MacPlatformError> {
        self.control_tx
            .try_send(cmd)
            .map_err(|e| MacPlatformError::Channel(e.to_string()))
    }
}

impl Drop for MacEngineRuntime {
    fn drop(&mut self) {
        drop(self.tap.take());
        let _ = self.control_tx.try_send(MacEngineControl::Shutdown);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

fn mac_engine_worker_loop(
    engine: &mut Engine,
    mut app_rules: HashMap<String, AppRuleMode>,
    tap_rx: Receiver<MacTapMessage>,
    control_rx: Receiver<MacEngineControl>,
    shared: Arc<MacTapSharedState>,
    observer: Arc<dyn MacRuntimeObserver>,
) {
    loop {
        crossbeam_channel::select! {
            recv(control_rx) -> cmd => {
                match cmd {
                    Ok(MacEngineControl::UpdateConfig(cfg)) => engine.update_config(cfg),
                    Ok(MacEngineControl::ReplaceMacros(macros)) => {
                        match replacer_engine::macros::MacroRegistry::from_macros(macros) {
                            Ok(reg) => *engine.macros_mut() = reg,
                            Err(err) => warn!("rejected invalid macro update: {err}"),
                        }
                    }
                    Ok(MacEngineControl::ReplaceWordGuard(words)) => {
                        let existing: Vec<String> = engine.word_guard().iter().cloned().collect();
                        for w in existing {
                            engine.remove_word_guard(&w);
                        }
                        for w in words {
                            engine.add_word_guard(&w);
                        }
                    }
                    Ok(MacEngineControl::ReplaceAppRules(rules)) => {
                        app_rules = rules;
                    }
                    Ok(MacEngineControl::SetPaused(paused)) => {
                        shared.paused.store(paused, Ordering::Release);
                    }
                    Ok(MacEngineControl::CompletePrompt { prompt_id, values }) => {
                        let mut sink = PassthroughAdjustingSink::new(true, |items| {
                            shared.suggestions_visible.store(!items.is_empty(), Ordering::Release);
                            observer.on_suggestions(items, None);
                        });
                        match engine.complete_prompt(prompt_id, &values, &mut sink) {
                            Ok(decision) => {
                                if let Some(fix) = decision.recorded_fix {
                                    observer.on_fix(fix);
                                }
                            }
                            Err(err) => warn!("complete_prompt failed: {err}"),
                        }
                    }
                    Ok(MacEngineControl::Shutdown) | Err(_) => break,
                }
            }
            recv(tap_rx) -> msg => {
                match msg {
                    Ok(MacTapMessage::Shutdown) | Err(_) => break,
                    Ok(MacTapMessage::PauseToggled { paused }) => {
                        shared.suggestions_visible.store(false, Ordering::Release);
                        shared.undo_armed.store(false, Ordering::Release);
                        observer.on_pause_changed(paused);
                    }
                    Ok(MacTapMessage::TapReEnabled { reason }) => {
                        info!("macOS event tap recovered ({reason:?})");
                        observer.on_tap_reenabled(reason);
                    }
                    Ok(MacTapMessage::MouseOrFocusReset) => {
                        let state = RuntimeState {
                            paused: shared.paused.load(Ordering::Relaxed),
                            local_datetime: Local::now().naive_local(),
                            ..Default::default()
                        };
                        let mut sink = PassthroughAdjustingSink::new(false, |items| {
                            shared.suggestions_visible.store(!items.is_empty(), Ordering::Release);
                            observer.on_suggestions(items, None);
                        });
                        shared.undo_armed.store(false, Ordering::Release);
                        let _ = engine.handle_key(KeyEvent::PointerOrFocusReset, &state, &mut sink);
                    }
                    Ok(MacTapMessage::KeyDown {
                        keycode,
                        mods,
                        unicode_char,
                        already_committed_to_os,
                        timestamp_ms,
                    }) => {
                        observer.on_key_activity(timestamp_ms);
                        let key_event = if let Some(special) = map_mac_keycode(keycode, mods) {
                            Some(special)
                        } else {
                            unicode_char.map(KeyEvent::Char)
                        };

                        let Some(ev) = key_event else {
                            continue;
                        };

                        let ctx = query_foreground_context();
                        let app_rule = app_rules
                            .get(&ctx.bundle_id)
                            .copied()
                            .unwrap_or(AppRuleMode::On);

                        let state = RuntimeState {
                            paused: shared.paused.load(Ordering::Relaxed),
                            is_password_field: ctx.is_password_field,
                            secure_input: ctx.secure_input,
                            app_rule,
                            now_ms: timestamp_ms,
                            local_datetime: Local::now().naive_local(),
                            clipboard: output::read_clipboard_text(),
                        };

                        let mut last_items = Vec::new();
                        let mut sink = PassthroughAdjustingSink::new(already_committed_to_os, |items| {
                            shared.suggestions_visible.store(!items.is_empty(), Ordering::Release);
                            last_items = items.to_vec();
                        });

                        match engine.handle_key(ev, &state, &mut sink) {
                            Ok(decision) => {
                                let has_undo_armed = decision.recorded_fix.is_some();
                                shared.undo_armed.store(has_undo_armed, Ordering::Release);

                                if let Some(fix) = decision.recorded_fix {
                                    observer.on_fix(fix);
                                }
                                if let Some(guard_word) = decision.learned_word_guard {
                                    observer.on_word_guard_learned(guard_word);
                                }
                                if let Some(prompt) = decision.pending_prompt {
                                    observer.on_prompt_requested(prompt);
                                }
                                let caret = if last_items.is_empty() {
                                    None
                                } else {
                                    query_caret_rect()
                                };
                                observer.on_suggestions(&last_items, caret);
                            }
                            Err(err) => {
                                error!("macOS engine handle_key error: {err}");
                            }
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::{
        is_mac_pause_shortcut, MacModifiers, KVK_ANSI_1, KVK_ANSI_A, KVK_DELETE, KVK_TAB,
        SELF_INJECTED_USER_DATA,
    };
    use crate::permissions::build_permissions_status;

    #[test]
    fn phase0_platform_mac_compiles() {
        assert!(!platform_name().is_empty());
        assert_ne!(SELF_INJECTED_USER_DATA, 0);
    }

    #[test]
    fn mac_pause_shortcut_requires_ctrl_option_without_command() {
        let ctrl_opt = MacModifiers {
            control: true,
            option: true,
            ..Default::default()
        };
        assert!(is_mac_pause_shortcut(KVK_ANSI_A, ctrl_opt));

        let option_only = MacModifiers {
            option: true,
            ..Default::default()
        };
        assert!(!is_mac_pause_shortcut(KVK_ANSI_A, option_only));

        let cmd_ctrl_opt = MacModifiers {
            control: true,
            option: true,
            command: true,
            ..Default::default()
        };
        assert!(!is_mac_pause_shortcut(KVK_ANSI_A, cmd_ctrl_opt));
    }

    #[test]
    fn mac_keycode_mapping_permissions_and_passthrough_sink() {
        assert_eq!(
            map_mac_keycode(KVK_DELETE, MacModifiers::default()),
            Some(KeyEvent::Backspace)
        );
        assert_eq!(
            map_mac_keycode(KVK_TAB, MacModifiers::default()),
            Some(KeyEvent::Tab)
        );
        assert_eq!(
            map_mac_keycode(
                KVK_ANSI_1,
                MacModifiers {
                    option: true,
                    ..Default::default()
                }
            ),
            Some(KeyEvent::AcceptSuggestion(1))
        );

        let missing = build_permissions_status(false, true);
        assert!(!missing.all_granted);
        assert!(missing.explanation.contains("Accessibility"));

        let granted = build_permissions_status(true, true);
        assert!(granted.all_granted);

        let mut sink = PassthroughAdjustingSink::new(true, |_| {});
        assert_eq!(sink.effective_backspaces(2), 3);
        assert_eq!(sink.effective_backspaces(2), 2);
    }
}
