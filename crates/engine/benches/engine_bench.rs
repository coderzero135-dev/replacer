use std::hint::black_box;

use chrono::NaiveDate;
use criterion::{criterion_group, criterion_main, Criterion};
use replacer_engine::macros::{ExpandOn, MacroDef};
use replacer_engine::sink::{
    AppRuleMode, InputSink, KeyEvent, PendingPrompt, RuntimeState, SuggestionItem,
};
use replacer_engine::spelling::Aggressiveness;
use replacer_engine::{Engine, EngineConfig};

struct NullSink;

impl InputSink for NullSink {
    fn send_backspaces(
        &mut self,
        _count: usize,
    ) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn send_text(&mut self, _text: &str) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn paste_text_and_restore(
        &mut self,
        _text: &str,
    ) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn move_caret_left(
        &mut self,
        _count: usize,
    ) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn show_suggestions(
        &mut self,
        _items: &[SuggestionItem],
    ) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn hide_suggestions(&mut self) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
    fn request_prompt(
        &mut self,
        _prompt: &PendingPrompt,
    ) -> Result<(), replacer_engine::error::EngineError> {
        Ok(())
    }
}

fn bench_key_handling(c: &mut Criterion) {
    let mut cfg = EngineConfig::default();
    cfg.spell.aggressiveness = Aggressiveness::Balanced;
    cfg.suggestions_enabled = true;

    let macros = vec![MacroDef {
        id: 1,
        trigger: "omw".to_string(),
        body: "on my way".to_string(),
        group: "Chat".to_string(),
        expand_on: ExpandOn::Space,
        use_count: 0,
    }];

    let mut engine = match Engine::new(cfg, macros, []) {
        Ok(e) => e,
        Err(err) => panic!("engine init failed: {err}"),
    };
    let mut sink = NullSink;
    let dt = match NaiveDate::from_ymd_opt(2026, 12, 10).and_then(|d| d.and_hms_opt(17, 0, 0)) {
        Some(v) => v,
        None => panic!("invalid static date"),
    };
    let state = RuntimeState {
        paused: false,
        is_password_field: false,
        secure_input: false,
        app_rule: AppRuleMode::On,
        now_ms: 1_000,
        local_datetime: dt,
        clipboard: None,
    };

    let sample_chars: Vec<char> = "the quick brown fox recieve definately omw hello world "
        .chars()
        .collect();
    let mut idx = 0usize;

    c.bench_function("engine_handle_key_mixed_stream", |b| {
        b.iter(|| {
            let ch = sample_chars[idx % sample_chars.len()];
            idx = idx.wrapping_add(1);
            let res = engine.handle_key(black_box(KeyEvent::Char(ch)), &state, &mut sink);
            black_box(res.is_ok());
        });
    });
}

criterion_group!(benches, bench_key_handling);
criterion_main!(benches);
