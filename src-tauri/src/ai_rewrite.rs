//! Optional, opt-in local AI rewrite powered by an isolated `llama-server` subprocess.
//!
//! Process isolation guarantees that a `llama.cpp` crash, hang, or out-of-memory kill can
//! never affect the keyboard hook thread or core typing pipeline. Model downloads require a
//! pinned SHA-256 digest (fail-closed) and follow the same pattern as `voice.rs`.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tracing::{info, warn};

const SIDE_CAR_PORT: u16 = 47635;
const MAX_MODEL_BYTES: u64 = 2_000_000_000;
const MAX_INPUT_CHARS: usize = 8_000;

static DOWNLOAD_RUNNING: AtomicBool = AtomicBool::new(false);
static DOWNLOAD_CANCELLED: AtomicBool = AtomicBool::new(false);
static SIDECAR_CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
static SIDECAR_TOKEN: OnceLock<String> = OnceLock::new();

/// Metadata for a curated, permissively licensed local instruct model.
#[derive(Debug, Clone, Serialize)]
pub struct AiModelSpec {
    pub id: &'static str,
    pub display_name: &'static str,
    pub license: &'static str,
    pub approx_size_mb: u32,
    pub filename: &'static str,
    pub download_url: &'static str,
    /// Must be pinned before opt-in downloads are allowed (fail-closed when `None`).
    pub sha256: Option<&'static str>,
}

/// Permissively licensed small instruct models targeted at 8 GB RAM machines.
///
/// SHA-256 digests are intentionally `None` until verified against pinned commits
/// and benchmarked on an 8 GB host; `download_ai_model` refuses to fetch unpinned models.
pub const AI_MODEL_CATALOG: &[AiModelSpec] = &[
    AiModelSpec {
        id: "qwen2.5-1.5b-instruct-q4_k_m",
        display_name: "Qwen2.5 1.5B Instruct (Q4_K_M)",
        license: "Apache-2.0",
        approx_size_mb: 1120,
        filename: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        download_url: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
        sha256: None,
    },
    AiModelSpec {
        id: "smollm2-1.7b-instruct-q4_k_m",
        display_name: "SmolLM2 1.7B Instruct (Q4_K_M)",
        license: "Apache-2.0",
        approx_size_mb: 1056,
        filename: "smollm2-1.7b-instruct-q4_k_m.gguf",
        download_url: "https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B-Instruct-GGUF/resolve/main/smollm2-1.7b-instruct-q4_k_m.gguf",
        sha256: None,
    },
];

/// Rewrite tone preset for the select -> hotkey -> preview diff -> accept flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RewriteStyle {
    Clear,
    Concise,
    Formal,
    Friendly,
}

impl RewriteStyle {
    fn system_instruction(self) -> &'static str {
        match self {
            Self::Clear => "Rewrite the user text so it is clearer and fixes grammar. Keep the meaning and tone. Return only the rewritten text.",
            Self::Concise => "Rewrite the user text to be shorter and more direct while preserving every key fact. Return only the rewritten text.",
            Self::Formal => "Rewrite the user text in a polite, professional tone. Return only the rewritten text.",
            Self::Friendly => "Rewrite the user text in a warm, natural, friendly tone. Return only the rewritten text.",
        }
    }
}

/// Single diff segment displayed in the preview dialog before user acceptance.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct DiffSegment {
    pub kind: DiffKind,
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffKind {
    Same,
    Removed,
    Added,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiRewritePreview {
    pub original: String,
    pub rewritten: String,
    pub diff: Vec<DiffSegment>,
    pub model_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiRewriteStatus {
    pub sidecar_running: bool,
    pub sidecar_port: u16,
    pub llama_server_found: bool,
    pub installed_model_ids: Vec<String>,
    pub download_running: bool,
}

#[derive(Debug, Clone, Serialize)]
struct DownloadProgressEvent {
    model_id: String,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    done: bool,
    error: Option<String>,
}

fn sidecar_slot() -> &'static Mutex<Option<Child>> {
    SIDECAR_CHILD.get_or_init(|| Mutex::new(None))
}

fn sidecar_token() -> &'static str {
    SIDECAR_TOKEN
        .get_or_init(|| {
            let mut hasher = Sha256::new();
            for _ in 0..4 {
                let state = RandomState::new();
                let mut h = state.build_hasher();
                h.write_u64(
                    SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_nanos() as u64)
                        .unwrap_or(0),
                );
                hasher.update(h.finish().to_le_bytes());
            }
            let digest = hasher.finalize();
            let mut out = String::with_capacity(digest.len() * 2);
            for byte in digest {
                out.push_str(&format!("{byte:02x}"));
            }
            out
        })
        .as_str()
}

fn find_model_spec(model_id: &str) -> Result<&'static AiModelSpec, String> {
    AI_MODEL_CATALOG
        .iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| format!("unknown AI model id: {model_id}"))
}

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let mut path = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("could not resolve app data directory: {err}"))?;
    path.push("ai_models");
    Ok(path)
}

fn model_path(app: &AppHandle, spec: &AiModelSpec) -> Result<PathBuf, String> {
    Ok(models_dir(app)?.join(spec.filename))
}

fn llama_server_binary() -> Option<PathBuf> {
    let candidate_names: &[&str] = if cfg!(windows) {
        &["llama-server.exe", "llama-server"]
    } else {
        &["llama-server"]
    };
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in candidate_names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_sidecar_running() -> bool {
    let Ok(mut guard) = sidecar_slot().lock() else {
        return false;
    };
    match guard.as_mut() {
        Some(child) => match child.try_wait() {
            Ok(None) => true,
            _ => {
                *guard = None;
                false
            }
        },
        None => false,
    }
}

fn ensure_sidecar_started(model_file: &Path) -> Result<(), String> {
    if is_sidecar_running() {
        return Ok(());
    }
    let Some(bin) = llama_server_binary() else {
        return Err(
            "llama-server binary not found on PATH. Install llama.cpp to enable local AI rewrites."
                .to_string(),
        );
    };
    if !model_file.is_file() {
        return Err("Selected AI model is not downloaded yet.".to_string());
    }

    let child = Command::new(bin)
        .args([
            "--model",
            &model_file.to_string_lossy(),
            "--host",
            "127.0.0.1",
            "--port",
            &SIDE_CAR_PORT.to_string(),
            "--ctx-size",
            "2048",
            "--api-key",
            sidecar_token(),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| format!("failed to launch isolated llama-server process: {err}"))?;

    if let Ok(mut guard) = sidecar_slot().lock() {
        *guard = Some(child);
    }
    info!("launched isolated llama-server sidecar on 127.0.0.1:{SIDE_CAR_PORT}");

    let client = Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .map_err(|err| format!("failed to construct HTTP client: {err}"))?;
    let health_url = format!("http://127.0.0.1:{SIDE_CAR_PORT}/health");
    for _ in 0..20 {
        if let Ok(resp) = client.get(&health_url).send() {
            if resp.status().is_success() {
                return Ok(());
            }
        }
        thread::sleep(Duration::from_millis(250));
    }
    stop_sidecar_internal();
    Err("llama-server sidecar did not become healthy in time.".to_string())
}

fn stop_sidecar_internal() {
    if let Ok(mut guard) = sidecar_slot().lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
            info!("stopped llama-server sidecar process");
        }
    }
}

/// Validates that `spec` has a pinned SHA-256 digest before allowing downloads.
pub fn require_pinned_sha256(spec: &AiModelSpec) -> Result<&'static str, String> {
    match spec.sha256 {
        Some(hex) if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) => Ok(hex),
        _ => Err(format!(
            "Model '{}' does not have a verified pinned SHA-256 digest yet; download blocked until benchmarked and pinned.",
            spec.id
        )),
    }
}

fn download_verified_model(
    app: AppHandle,
    spec: &'static AiModelSpec,
    expected_sha256: &'static str,
) {
    let model_id = spec.id.to_string();
    let result = (|| -> Result<(), String> {
        let dir = models_dir(&app)?;
        std::fs::create_dir_all(&dir)
            .map_err(|err| format!("failed to create ai_models directory: {err}"))?;
        let final_path = dir.join(spec.filename);
        let partial_path = dir.join(format!("{}.part", spec.filename));

        let client = Client::builder()
            .timeout(Duration::from_secs(300))
            .build()
            .map_err(|err| format!("failed to initialize download client: {err}"))?;
        let mut resp = client
            .get(spec.download_url)
            .send()
            .map_err(|err| format!("model download request failed: {err}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "model download returned HTTP {}",
                resp.status().as_u16()
            ));
        }

        let total_bytes = resp.content_length();
        let mut file = std::fs::File::create(&partial_path)
            .map_err(|err| format!("failed to create partial model file: {err}"))?;
        let mut hasher = Sha256::new();
        let mut downloaded = 0u64;
        let mut buf = [0u8; 64 * 1024];

        loop {
            if DOWNLOAD_CANCELLED.load(Ordering::Acquire) {
                drop(file);
                let _ = std::fs::remove_file(&partial_path);
                return Err("download cancelled by user".to_string());
            }
            let n = resp
                .read(&mut buf)
                .map_err(|err| format!("error reading model stream: {err}"))?;
            if n == 0 {
                break;
            }
            downloaded = downloaded.saturating_add(n as u64);
            if downloaded > MAX_MODEL_BYTES {
                drop(file);
                let _ = std::fs::remove_file(&partial_path);
                return Err("model download exceeded safety size limit".to_string());
            }
            file.write_all(&buf[..n])
                .map_err(|err| format!("error writing model file: {err}"))?;
            hasher.update(&buf[..n]);
            let _ = app.emit(
                "replacer://ai-model-progress",
                DownloadProgressEvent {
                    model_id: model_id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    done: false,
                    error: None,
                },
            );
        }

        file.sync_all()
            .map_err(|err| format!("failed to flush model file: {err}"))?;
        drop(file);

        let digest = hasher.finalize();
        let mut actual_hex = String::with_capacity(digest.len() * 2);
        for byte in digest {
            actual_hex.push_str(&format!("{byte:02x}"));
        }
        if !actual_hex.eq_ignore_ascii_case(expected_sha256) {
            let _ = std::fs::remove_file(&partial_path);
            return Err("SHA-256 checksum mismatch; downloaded file was discarded.".to_string());
        }

        std::fs::rename(&partial_path, &final_path)
            .map_err(|err| format!("failed to finalize model file: {err}"))?;
        Ok(())
    })();

    DOWNLOAD_RUNNING.store(false, Ordering::Release);
    DOWNLOAD_CANCELLED.store(false, Ordering::Release);
    match result {
        Ok(()) => {
            let _ = app.emit(
                "replacer://ai-model-progress",
                DownloadProgressEvent {
                    model_id,
                    downloaded_bytes: 0,
                    total_bytes: None,
                    done: true,
                    error: None,
                },
            );
        }
        Err(err) => {
            warn!("AI model download failed: {err}");
            let _ = app.emit(
                "replacer://ai-model-progress",
                DownloadProgressEvent {
                    model_id,
                    downloaded_bytes: 0,
                    total_bytes: None,
                    done: true,
                    error: Some(err),
                },
            );
        }
    }
}

/// Computes a lightweight word-level diff between `original` and `rewritten` for preview UI.
pub fn compute_word_diff(original: &str, rewritten: &str) -> Vec<DiffSegment> {
    let orig_words: Vec<&str> = original.split_whitespace().collect();
    let new_words: Vec<&str> = rewritten.split_whitespace().collect();
    let mut prefix = 0usize;
    while prefix < orig_words.len()
        && prefix < new_words.len()
        && orig_words[prefix] == new_words[prefix]
    {
        prefix += 1;
    }
    let mut suffix = 0usize;
    while suffix < orig_words.len().saturating_sub(prefix)
        && suffix < new_words.len().saturating_sub(prefix)
        && orig_words[orig_words.len() - 1 - suffix] == new_words[new_words.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let mut segments = Vec::new();
    if prefix > 0 {
        segments.push(DiffSegment {
            kind: DiffKind::Same,
            text: orig_words[..prefix].join(" "),
        });
    }
    let rem_end = orig_words.len().saturating_sub(suffix);
    if prefix < rem_end {
        segments.push(DiffSegment {
            kind: DiffKind::Removed,
            text: orig_words[prefix..rem_end].join(" "),
        });
    }
    let add_end = new_words.len().saturating_sub(suffix);
    if prefix < add_end {
        segments.push(DiffSegment {
            kind: DiffKind::Added,
            text: new_words[prefix..add_end].join(" "),
        });
    }
    if suffix > 0 {
        segments.push(DiffSegment {
            kind: DiffKind::Same,
            text: orig_words[rem_end..].join(" "),
        });
    }
    segments
}

#[tauri::command]
pub fn ai_model_catalog() -> Vec<AiModelSpec> {
    AI_MODEL_CATALOG.to_vec()
}

#[tauri::command]
pub fn ai_rewrite_status(app: AppHandle) -> Result<AiRewriteStatus, String> {
    let mut installed = Vec::new();
    for spec in AI_MODEL_CATALOG {
        if model_path(&app, spec)?.is_file() {
            installed.push(spec.id.to_string());
        }
    }
    Ok(AiRewriteStatus {
        sidecar_running: is_sidecar_running(),
        sidecar_port: SIDE_CAR_PORT,
        llama_server_found: llama_server_binary().is_some(),
        installed_model_ids: installed,
        download_running: DOWNLOAD_RUNNING.load(Ordering::Acquire),
    })
}

#[tauri::command]
pub fn download_ai_model(app: AppHandle, model_id: String) -> Result<(), String> {
    let spec = find_model_spec(&model_id)?;
    let expected_sha256 = require_pinned_sha256(spec)?;
    if DOWNLOAD_RUNNING.swap(true, Ordering::AcqRel) {
        return Err("Another AI model download is already in progress.".to_string());
    }
    DOWNLOAD_CANCELLED.store(false, Ordering::Release);
    thread::Builder::new()
        .name("replacer-ai-model-dl".to_string())
        .spawn(move || download_verified_model(app, spec, expected_sha256))
        .map_err(|err| {
            DOWNLOAD_RUNNING.store(false, Ordering::Release);
            format!("failed to start download thread: {err}")
        })?;
    Ok(())
}

#[tauri::command]
pub fn cancel_ai_model_download() -> Result<(), String> {
    if DOWNLOAD_RUNNING.load(Ordering::Acquire) {
        DOWNLOAD_CANCELLED.store(true, Ordering::Release);
    }
    Ok(())
}

#[tauri::command]
pub fn remove_ai_model(app: AppHandle, model_id: String) -> Result<(), String> {
    let spec = find_model_spec(&model_id)?;
    stop_sidecar_internal();
    let path = model_path(&app, spec)?;
    if path.exists() {
        std::fs::remove_file(&path)
            .map_err(|err| format!("failed to remove AI model {}: {err}", path.display()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn stop_ai_worker() {
    stop_sidecar_internal();
}

#[tauri::command]
pub fn ai_rewrite_preview(
    app: AppHandle,
    model_id: String,
    text: String,
    style: RewriteStyle,
) -> Result<AiRewritePreview, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Select some text to rewrite first.".to_string());
    }
    if trimmed.chars().count() > MAX_INPUT_CHARS {
        return Err(format!(
            "Selected text exceeds the {MAX_INPUT_CHARS}-character limit."
        ));
    }
    let spec = find_model_spec(&model_id)?;
    let path = model_path(&app, spec)?;
    ensure_sidecar_started(&path)?;

    let client = Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| format!("failed to construct HTTP client: {err}"))?;
    let url = format!("http://127.0.0.1:{SIDE_CAR_PORT}/v1/chat/completions");
    let body = serde_json::json!({
        "messages": [
            { "role": "system", "content": style.system_instruction() },
            { "role": "user", "content": trimmed }
        ],
        "temperature": 0.2,
        "max_tokens": 512,
        "stream": false
    });

    let body_bytes = serde_json::to_vec(&body)
        .map_err(|err| format!("failed to serialize rewrite request: {err}"))?;
    let resp = client
        .post(&url)
        .bearer_auth(sidecar_token())
        .header("content-type", "application/json")
        .body(body_bytes)
        .send()
        .map_err(|err| format!("local AI rewrite request failed: {err}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "llama-server returned HTTP {}",
            resp.status().as_u16()
        ));
    }
    let resp_text = resp
        .text()
        .map_err(|err| format!("failed to read llama-server response: {err}"))?;
    let parsed: serde_json::Value = serde_json::from_str(&resp_text)
        .map_err(|err| format!("failed to parse llama-server response: {err}"))?;
    let rewritten = parsed["choices"][0]["message"]["content"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "llama-server returned an empty rewrite.".to_string())?
        .to_string();

    let diff = compute_word_diff(trimmed, &rewritten);
    Ok(AiRewritePreview {
        original: trimmed.to_string(),
        rewritten,
        diff,
        model_id: spec.id.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_only_contains_apache_2_models_and_blocks_unpinned_downloads() {
        assert!(!AI_MODEL_CATALOG.is_empty());
        for spec in AI_MODEL_CATALOG {
            assert_eq!(spec.license, "Apache-2.0");
            assert!(
                require_pinned_sha256(spec).is_err(),
                "unpinned model {} must fail closed before download",
                spec.id
            );
        }
    }

    #[test]
    fn word_diff_identifies_same_removed_and_added_spans() {
        let diff = compute_word_diff(
            "I want to send this quick message today",
            "I want to send a brief note today",
        );
        assert_eq!(
            diff,
            vec![
                DiffSegment {
                    kind: DiffKind::Same,
                    text: "I want to send".to_string()
                },
                DiffSegment {
                    kind: DiffKind::Removed,
                    text: "this quick message".to_string()
                },
                DiffSegment {
                    kind: DiffKind::Added,
                    text: "a brief note".to_string()
                },
                DiffSegment {
                    kind: DiffKind::Same,
                    text: "today".to_string()
                },
            ]
        );
    }
}
