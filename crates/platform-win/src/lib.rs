#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

//! Windows 11 platform layer: low-level keyboard/mouse hooks, SendInput output,
//! UIA caret + password detection, AltGr layout guards, and threaded engine bridge.

pub mod altgr;
pub mod error;
pub mod events;
pub mod foreground;
pub mod hook;
pub mod output;
pub mod uia;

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
use tracing::{error, warn};

use altgr::layout_supports_altgr;
pub use error::WinPlatformError;
use events::{map_special_vk, HookMessage};
use hook::{HookSharedState, WinHookHandle};
use uia::{translate_vk_to_chars, CaretRect, ContextInspector};

#[cfg(windows)]
pub fn platform_name() -> &'static str {
    "windows"
}

#[cfg(not(windows))]
pub fn platform_name() -> &'static str {
    "windows-stub"
}

/// Control messages sent from the app shell to update live engine configuration without locking hooks.
#[derive(Debug, Clone)]
pub enum EngineControl {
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
pub trait RuntimeObserver: Send + Sync + 'static {
    fn on_fix(&self, fix: FixRecord);
    fn on_pause_changed(&self, paused: bool);
    fn on_suggestions(&self, items: &[SuggestionItem], caret: Option<CaretRect>);
    fn on_word_guard_learned(&self, word: String);
    fn on_prompt_requested(&self, prompt: PendingPrompt);
    fn on_key_activity(&self, _timestamp_ms: u64) {}
}

/// Accounts for the single already-committed trigger character when erasing via SendInput.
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
        // Erase the already-committed trigger + boundary before showing prompt or when completing.
        let _ = self.effective_backspaces(0);
        self.last_prompt = Some(prompt.clone());
        Ok(())
    }
}

/// Live Windows engine host: owns the low-level hook handle and dedicated worker thread.
pub struct WinEngineRuntime {
    shared: Arc<HookSharedState>,
    control_tx: Sender<EngineControl>,
    hook: Option<WinHookHandle>,
    worker: Option<JoinHandle<()>>,
}

impl WinEngineRuntime {
    pub fn start(
        mut engine: Engine,
        initial_paused: bool,
        app_rules: HashMap<String, AppRuleMode>,
        observer: Arc<dyn RuntimeObserver>,
    ) -> Result<Self, WinPlatformError> {
        let shared = Arc::new(HookSharedState::default());
        shared.paused.store(initial_paused, Ordering::Release);

        let (hook, hook_rx) = WinHookHandle::start(Arc::clone(&shared))?;
        let (control_tx, control_rx) = bounded::<EngineControl>(128);
        let shared_worker = Arc::clone(&shared);

        let worker = thread::Builder::new()
            .name("replacer-win-engine".to_string())
            .spawn(move || {
                engine_worker_loop(
                    &mut engine,
                    app_rules,
                    hook_rx,
                    control_rx,
                    shared_worker,
                    observer,
                );
            })
            .map_err(|e| WinPlatformError::HookInstall(e.to_string()))?;

        Ok(Self {
            shared,
            control_tx,
            hook: Some(hook),
            worker: Some(worker),
        })
    }

    pub fn shared_state(&self) -> &Arc<HookSharedState> {
        &self.shared
    }

    pub fn send_control(&self, cmd: EngineControl) -> Result<(), WinPlatformError> {
        self.control_tx
            .try_send(cmd)
            .map_err(|e| WinPlatformError::Channel(e.to_string()))
    }
}

impl Drop for WinEngineRuntime {
    fn drop(&mut self) {
        // Drop hook handle first: UnhookWindowsHookEx for KB + mouse, join hook thread,
        // then allow worker loop to finish any queued in-flight boundary word before shutdown.
        drop(self.hook.take());
        let _ = self.control_tx.try_send(EngineControl::Shutdown);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

fn engine_worker_loop(
    engine: &mut Engine,
    mut app_rules: HashMap<String, AppRuleMode>,
    hook_rx: Receiver<HookMessage>,
    control_rx: Receiver<EngineControl>,
    shared: Arc<HookSharedState>,
    observer: Arc<dyn RuntimeObserver>,
) {
    let mut inspector = ContextInspector::new();

    loop {
        crossbeam_channel::select! {
            recv(control_rx) -> cmd => {
                match cmd {
                    Ok(EngineControl::UpdateConfig(cfg)) => engine.update_config(cfg),
                    Ok(EngineControl::ReplaceMacros(macros)) => {
                        match replacer_engine::macros::MacroRegistry::from_macros(macros) {
                            Ok(reg) => *engine.macros_mut() = reg,
                            Err(err) => warn!("rejected invalid macro update: {err}"),
                        }
                    }
                    Ok(EngineControl::ReplaceWordGuard(words)) => {
                        let existing: Vec<String> = engine.word_guard().iter().cloned().collect();
                        for w in existing {
                            engine.remove_word_guard(&w);
                        }
                        for w in words {
                            engine.add_word_guard(&w);
                        }
                    }
                    Ok(EngineControl::ReplaceAppRules(rules)) => {
                        app_rules = rules;
                    }
                    Ok(EngineControl::SetPaused(paused)) => {
                        shared.paused.store(paused, Ordering::Release);
                    }
                    Ok(EngineControl::CompletePrompt { prompt_id, values }) => {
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
                    Ok(EngineControl::Shutdown) | Err(_) => break,
                }
            }
            recv(hook_rx) -> msg => {
                match msg {
                    Ok(HookMessage::Shutdown) | Err(_) => break,
                    Ok(HookMessage::PauseToggled { paused }) => {
                        shared.suggestions_visible.store(false, Ordering::Release);
                        shared.undo_armed.store(false, Ordering::Release);
                        observer.on_pause_changed(paused);
                    }
                    Ok(HookMessage::MouseOrFocusReset) => {
                        inspector.reset_caret_cache();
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
                    Ok(HookMessage::KeyDown {
                        vk,
                        scan,
                        flags: _,
                        mods,
                        already_committed_to_os,
                        timestamp_ms,
                    }) => {
                        observer.on_key_activity(timestamp_ms);
                        let ctx = inspector.query_foreground_context();
                        let layout_has_altgr = layout_supports_altgr(ctx.hkl_raw);
                        let key_event = if let Some(special) = map_special_vk(vk, mods, layout_has_altgr) {
                            Some(special)
                        } else if let Some(chars) = translate_vk_to_chars(vk, scan, ctx.hkl_raw, mods) {
                            chars.chars().next().map(KeyEvent::Char)
                        } else {
                            None
                        };

                        let Some(ev) = key_event else {
                            continue;
                        };

                        let app_rule = app_rules
                            .get(&ctx.app_id)
                            .copied()
                            .unwrap_or(AppRuleMode::On);

                        let state = RuntimeState {
                            paused: shared.paused.load(Ordering::Relaxed),
                            is_password_field: ctx.is_password_field,
                            secure_input: false,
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
                                    inspector.query_caret_rect()
                                };
                                observer.on_suggestions(&last_items, caret);
                            }
                            Err(err) => {
                                error!("engine handle_key error: {err}");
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
    use crate::altgr::{
        is_altgr_chord, known_altgr_layout_fallback, should_trigger_pause_shortcut,
        KeyboardModifiers,
    };
    use crate::events::{SELF_INJECTED_EXTRA_INFO, VK_1_U32, VK_A_U32, VK_TAB_U32};

    #[test]
    fn phase0_platform_win_compiles() {
        assert!(!platform_name().is_empty());
        assert_ne!(SELF_INJECTED_EXTRA_INFO, 0);
    }

    #[test]
    fn altgr_safety_combinations_never_trigger_pause_shortcut() {
        // Layouts with AltGr support: German (0x0407), French (0x040C), US-International (0x00020409)
        assert!(known_altgr_layout_fallback(0x0407));
        assert!(known_altgr_layout_fallback(0x040C));
        assert!(known_altgr_layout_fallback(0x0002_0409));
        // Standard en-US (0x0409) does NOT map AltGr
        assert!(!known_altgr_layout_fallback(0x0409));

        // On Windows, pressing AltGr+A arrives as VK_LCONTROL + VK_RMENU + VK_A.
        // AltGr combinations must NEVER trigger the Ctrl+Alt+A pause shortcut.
        let win_altgr_mods = KeyboardModifiers {
            lctrl: true,
            rctrl: false,
            lalt: false,
            ralt: true,
            shift: false,
            win: false,
        };
        assert!(!should_trigger_pause_shortcut(
            VK_A_U32,
            VK_A_U32,
            0x0407,
            win_altgr_mods,
            true
        ));
        assert!(!should_trigger_pause_shortcut(
            VK_A_U32,
            VK_A_U32,
            0x0002_0409,
            win_altgr_mods,
            false
        ));
        assert!(is_altgr_chord(true, win_altgr_mods, false));

        // Genuine physical Left Ctrl + Left Alt + A DOES trigger the pause shortcut.
        let real_pause_mods = KeyboardModifiers {
            lctrl: true,
            rctrl: false,
            lalt: true,
            ralt: false,
            shift: false,
            win: false,
        };
        assert!(should_trigger_pause_shortcut(
            VK_A_U32,
            VK_A_U32,
            0x0409,
            real_pause_mods,
            false
        ));
        assert!(should_trigger_pause_shortcut(
            VK_A_U32,
            VK_A_U32,
            0x0407,
            real_pause_mods,
            false
        ));
    }

    #[test]
    fn special_vk_mapping_and_passthrough_backspace_accounting() {
        let plain = KeyboardModifiers::default();
        assert_eq!(
            map_special_vk(VK_TAB_U32, plain, false),
            Some(KeyEvent::Tab)
        );

        let alt1 = KeyboardModifiers {
            lalt: true,
            ..Default::default()
        };
        assert_eq!(
            map_special_vk(VK_1_U32, alt1, false),
            Some(KeyEvent::AcceptSuggestion(1))
        );

        let altgr_1 = KeyboardModifiers {
            lctrl: true,
            ralt: true,
            ..Default::default()
        };
        assert_eq!(map_special_vk(VK_1_U32, altgr_1, true), None);

        let mut sink = PassthroughAdjustingSink::new(true, |_| {});
        assert_eq!(sink.effective_backspaces(3), 4);
        assert_eq!(sink.effective_backspaces(2), 2);
    }

    #[cfg(windows)]
    #[test]
    fn hook_runtime_unloads_joins_and_reinstalls_cleanly() {
        struct NoopObserver;
        impl RuntimeObserver for NoopObserver {
            fn on_fix(&self, _: FixRecord) {}
            fn on_pause_changed(&self, _: bool) {}
            fn on_suggestions(&self, _: &[SuggestionItem], _: Option<CaretRect>) {}
            fn on_word_guard_learned(&self, _: String) {}
            fn on_prompt_requested(&self, _: PendingPrompt) {}
        }

        let obs = Arc::new(NoopObserver);
        let engine = Engine::new(EngineConfig::default(), vec![], vec![]).expect("engine");
        let rt1 = WinEngineRuntime::start(engine, false, HashMap::new(), obs.clone())
            .expect("install hooks");
        let t0 = std::time::Instant::now();
        drop(rt1);
        assert!(t0.elapsed() < std::time::Duration::from_secs(2));

        let engine2 = Engine::new(EngineConfig::default(), vec![], vec![]).expect("engine2");
        let rt2 = WinEngineRuntime::start(engine2, false, HashMap::new(), obs)
            .expect("reinstall hooks without restart");
        drop(rt2);
    }
}
