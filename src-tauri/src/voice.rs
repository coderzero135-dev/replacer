use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use reqwest::blocking::Client;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use tracing::{info, warn};
use whispercpp::{Context, ContextParams, Params, SamplingStrategy};

const PORT: u16 = 47632;
const MODEL_NAME: &str = "ggml-tiny.en.bin";
const MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/fb5ed9369c26eaf08392504d8446da431e0fffb9/ggml-tiny.en.bin";
const MODEL_SHA256: &str = "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f";
const MAX_AUDIO_BYTES: usize = 16_000 * 90 * std::mem::size_of::<f32>();
const MAX_MODEL_BYTES: u64 = 100_000_000;
static MODEL_DOWNLOAD_RUNNING: AtomicBool = AtomicBool::new(false);
static MODEL_DOWNLOAD_CANCELLED: AtomicBool = AtomicBool::new(false);
static LISTENER_BOUND: AtomicBool = AtomicBool::new(false);

pub fn model_path(app: &AppHandle) -> Result<PathBuf, String> {
    let mut path = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("could not resolve app data directory: {err}"))?;
    path.push("voice");
    path.push(MODEL_NAME);
    Ok(path)
}

pub fn model_installed(app: &AppHandle) -> Result<bool, String> {
    Ok(model_path(app)?.is_file())
}

#[tauri::command]
pub fn voice_model_installed(app: AppHandle) -> Result<bool, String> {
    model_installed(&app)
}

#[tauri::command]
pub fn download_voice_model(app: AppHandle) -> Result<(), String> {
    download_model(app)
}

#[tauri::command]
pub fn cancel_voice_model_download() -> Result<(), String> {
    if MODEL_DOWNLOAD_RUNNING.load(Ordering::Acquire) {
        MODEL_DOWNLOAD_CANCELLED.store(true, Ordering::Release);
    }
    Ok(())
}

#[tauri::command]
pub fn remove_voice_model(app: AppHandle) -> Result<(), String> {
    let path = model_path(&app)?;
    if path.exists() {
        std::fs::remove_file(&path)
            .map_err(|err| format!("could not remove voice model {}: {err}", path.display()))?;
    }
    Ok(())
}

static VOICE_TOKEN: OnceLock<String> = OnceLock::new();

fn session_token() -> &'static str {
    VOICE_TOKEN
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

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[tauri::command]
pub fn voice_session_token() -> String {
    session_token().to_string()
}

#[derive(serde::Serialize)]
pub struct VoiceListenerStatus {
    pub listening: bool,
    pub model_installed: bool,
    pub port: u16,
}

#[tauri::command]
pub fn voice_listener_status(app: AppHandle) -> Result<VoiceListenerStatus, String> {
    Ok(VoiceListenerStatus {
        listening: LISTENER_BOUND.load(Ordering::Acquire),
        model_installed: model_installed(&app).unwrap_or(false),
        port: PORT,
    })
}

pub fn start_server(app: AppHandle) {
    let _ = thread::Builder::new()
        .name("replacer-voice-ipc".to_string())
        .spawn(move || {
            let address = format!("127.0.0.1:{PORT}");
            let server = match Server::http(&address) {
                Ok(server) => server,
                Err(err) => {
                    LISTENER_BOUND.store(false, Ordering::Release);
                    warn!("voice transcription listener could not bind {address}: {err}");
                    return;
                }
            };
            LISTENER_BOUND.store(true, Ordering::Release);
            info!("voice transcription listener bound to {address}");
            let mut cached_context: Option<(PathBuf, Arc<Context>)> = None;
            for request in server.incoming_requests() {
                handle_request(request, &app, &mut cached_context);
            }
        });
}

fn handle_request(
    mut request: Request,
    app: &AppHandle,
    cached_context: &mut Option<(PathBuf, Arc<Context>)>,
) {
    let origin = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Origin"))
        .map(|h| h.value.as_str().to_string());
    // Require Origin header to be present and explicitly allowed.
    let Some(ref origin_value) = origin else {
        let _ = request.respond(Response::empty(StatusCode(403)));
        return;
    };
    if !allowed_origin(origin_value) {
        let _ = request.respond(Response::empty(StatusCode(403)));
        return;
    }

    let path = request.url().split('?').next().unwrap_or_default();
    match (request.method(), path) {
        (&Method::Options, "/transcribe") => {
            let response = cors_response(
                Response::from_string(String::new()).with_status_code(StatusCode(204)),
                origin.as_deref(),
            );
            let _ = request.respond(response);
        }
        (&Method::Get, "/health") => {
            let installed = model_installed(app).unwrap_or(false);
            let body = serde_json::json!({
                "ready": installed,
                "model": MODEL_NAME,
                "transcription": "local"
            })
            .to_string();
            let response = with_json_content_type(cors_response(
                Response::from_string(body),
                origin.as_deref(),
            ));
            let _ = request.respond(response);
        }
        (&Method::Post, "/transcribe") => {
            // Require per-launch shared token in addition to Origin check.
            let provided_token = request
                .headers()
                .iter()
                .find(|h| h.field.equiv("X-Replacer-Voice-Token"))
                .map(|h| h.value.as_str().trim());
            let authorized = provided_token
                .map(|t| constant_time_eq(t.as_bytes(), session_token().as_bytes()))
                .unwrap_or(false);
            if !authorized {
                respond_error(
                    request,
                    401,
                    "unauthorized voice request",
                    origin.as_deref(),
                );
                return;
            }
            let path = match model_path(app) {
                Ok(path) => path,
                Err(err) => {
                    respond_error(request, 500, &err, origin.as_deref());
                    return;
                }
            };
            if !path.is_file() {
                respond_error(
                    request,
                    503,
                    "Install the Replacer voice model in Preferences first.",
                    origin.as_deref(),
                );
                return;
            }
            let mut bytes = Vec::new();
            let read_result = request
                .as_reader()
                .take(u64::try_from(MAX_AUDIO_BYTES + 1).unwrap_or(u64::MAX))
                .read_to_end(&mut bytes);
            if let Err(err) = read_result {
                warn!("failed to read voice audio body: {err}");
                respond_error(
                    request,
                    400,
                    "Could not read audio data.",
                    origin.as_deref(),
                );
                return;
            }
            if bytes.len() > MAX_AUDIO_BYTES {
                respond_error(
                    request,
                    413,
                    "Recording exceeds the 90 second limit.",
                    origin.as_deref(),
                );
                return;
            }
            if bytes.len() < 8 || bytes.len() % 4 != 0 {
                respond_error(
                    request,
                    400,
                    "Audio data is empty or malformed.",
                    origin.as_deref(),
                );
                return;
            }
            let samples: Vec<f32> = bytes
                .as_chunks::<4>()
                .0
                .iter()
                .map(|chunk| f32::from_le_bytes(*chunk))
                .collect();
            if samples.iter().any(|sample| !sample.is_finite()) {
                respond_error(
                    request,
                    400,
                    "Audio data contains invalid samples.",
                    origin.as_deref(),
                );
                return;
            }
            match transcribe(&path, &samples, cached_context) {
                Ok(text) => {
                    let response = with_json_content_type(cors_response(
                        Response::from_string(serde_json::json!({ "text": text }).to_string()),
                        origin.as_deref(),
                    ));
                    let _ = request.respond(response);
                }
                Err(err) => {
                    warn!("local voice transcription failed: {err}");
                    respond_error(request, 500, &err, origin.as_deref());
                }
            }
        }
        _ => {
            let _ = request.respond(Response::empty(StatusCode(404)));
        }
    }
}

fn allowed_origin(origin: &str) -> bool {
    matches!(
        origin,
        "https://discord.com"
            | "https://canary.discord.com"
            | "https://ptb.discord.com"
            | "https://discordapp.com"
    )
}

fn cors_response(
    mut response: Response<std::io::Cursor<Vec<u8>>>,
    origin: Option<&str>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    if let Some(origin) = origin {
        if let Ok(header) = Header::from_bytes("Access-Control-Allow-Origin", origin) {
            response.add_header(header);
        }
        if let Ok(header) = Header::from_bytes("Vary", "Origin") {
            response.add_header(header);
        }
    }
    if let Ok(header) = Header::from_bytes("Access-Control-Allow-Methods", "POST, OPTIONS") {
        response.add_header(header);
    }
    if let Ok(header) = Header::from_bytes(
        "Access-Control-Allow-Headers",
        "Content-Type, X-Replacer-Voice-Token",
    ) {
        response.add_header(header);
    }
    if let Ok(header) = Header::from_bytes("Access-Control-Allow-Private-Network", "true") {
        response.add_header(header);
    }
    response
}

fn with_json_content_type(
    response: Response<std::io::Cursor<Vec<u8>>>,
) -> Response<std::io::Cursor<Vec<u8>>> {
    match Header::from_bytes("Content-Type", "application/json; charset=utf-8") {
        Ok(header) => response.with_header(header),
        Err(_) => response,
    }
}

fn respond_error(request: Request, status: u16, message: &str, origin: Option<&str>) {
    let body = serde_json::json!({ "error": message }).to_string();
    let response = with_json_content_type(cors_response(
        Response::from_string(body).with_status_code(StatusCode(status)),
        origin,
    ));
    let _ = request.respond(response);
}

fn transcribe(
    model_path: &Path,
    samples: &[f32],
    cached_context: &mut Option<(PathBuf, Arc<Context>)>,
) -> Result<String, String> {
    let reload = cached_context
        .as_ref()
        .map(|(loaded_path, _)| loaded_path != model_path)
        .unwrap_or(true);
    if reload {
        let model = model_path.to_string_lossy().to_string();
        let context = Context::new(&model, ContextParams::new().with_use_gpu(false))
            .map_err(|err| format!("Could not load the voice model: {err}"))?;
        *cached_context = Some((model_path.to_path_buf(), Arc::new(context)));
    }
    let Some((_, context)) = cached_context.as_ref() else {
        return Err("Could not initialize the local speech model.".to_string());
    };
    let mut state = context
        .create_state()
        .map_err(|err| format!("Could not initialize transcription: {err}"))?;
    let mut params = Params::new(SamplingStrategy::Greedy { best_of: 1 });
    params
        .set_language("en")
        .map_err(|err| format!("Could not configure English transcription: {err}"))?;
    params.set_no_context(true).silence_print_toggles();
    state
        .full(&params, samples)
        .map_err(|err| format!("Transcription failed: {err}"))?;
    let mut text = String::new();
    for index in 0..state.n_segments() {
        if let Some(segment) = state.segment(index) {
            text.push_str(
                segment
                    .text()
                    .map_err(|err| format!("Could not read transcription: {err}"))?,
            );
        }
    }
    Ok(text.trim().to_string())
}

pub fn download_model(app: AppHandle) -> Result<(), String> {
    let destination = model_path(&app)?;
    if destination.is_file() {
        let _ = app.emit("replacer://voice-model-progress", 100_u8);
        return Ok(());
    }
    MODEL_DOWNLOAD_RUNNING
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "A voice model download is already running.".to_string())?;
    MODEL_DOWNLOAD_CANCELLED.store(false, Ordering::Release);
    if let Err(err) = thread::Builder::new()
        .name("replacer-voice-model-download".to_string())
        .spawn(move || {
            let result = download_model_inner(&app, &destination);
            if let Err(err) = result {
                if err == "Voice model download cancelled." {
                    let _ = app.emit("replacer://voice-model-cancelled", ());
                } else {
                    warn!("voice model download failed: {err}");
                    let _ = app.emit("replacer://voice-model-error", err);
                }
            }
            MODEL_DOWNLOAD_RUNNING.store(false, Ordering::Release);
        })
    {
        MODEL_DOWNLOAD_RUNNING.store(false, Ordering::Release);
        return Err(format!("Could not start model download: {err}"));
    }
    Ok(())
}

fn download_model_inner(app: &AppHandle, destination: &Path) -> Result<(), String> {
    let parent = destination
        .parent()
        .ok_or_else(|| "Invalid model destination.".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|err| format!("Could not create model folder: {err}"))?;
    let temporary = destination.with_extension("download");
    let client = Client::builder()
        .user_agent("Replacer/0.1.7 voice-model-setup")
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|err| format!("Could not start secure model download: {err}"))?;
    let mut response = client
        .get(MODEL_URL)
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .map_err(|err| format!("Model download failed: {err}"))?;
    let expected_size = response.content_length().unwrap_or(0);
    if expected_size > MAX_MODEL_BYTES {
        return Err("The model download was larger than expected.".to_string());
    }
    let mut output = std::fs::File::create(&temporary)
        .map_err(|err| format!("Could not save the voice model: {err}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    let mut downloaded = 0_u64;
    loop {
        if MODEL_DOWNLOAD_CANCELLED.load(Ordering::Acquire) {
            drop(output);
            let _ = std::fs::remove_file(&temporary);
            return Err("Voice model download cancelled.".to_string());
        }
        let count = response
            .read(&mut buffer)
            .map_err(|err| format!("Model download stopped: {err}"))?;
        if count == 0 {
            break;
        }
        if downloaded.saturating_add(u64::try_from(count).unwrap_or(u64::MAX)) > MAX_MODEL_BYTES {
            let _ = std::fs::remove_file(&temporary);
            return Err("The model download was larger than expected.".to_string());
        }
        output
            .write_all(&buffer[..count])
            .map_err(|err| format!("Could not write the voice model: {err}"))?;
        hasher.update(&buffer[..count]);
        downloaded += u64::try_from(count).unwrap_or(0);
        if let Some(progress) = downloaded.saturating_mul(100).checked_div(expected_size) {
            let progress = progress.min(99) as u8;
            let _ = app.emit("replacer://voice-model-progress", progress);
        }
    }
    output
        .sync_all()
        .map_err(|err| format!("Could not finish saving the model: {err}"))?;
    let checksum = format!("{:x}", hasher.finalize());
    if checksum != MODEL_SHA256 {
        let _ = std::fs::remove_file(&temporary);
        return Err("Downloaded model failed its integrity check. Try again.".to_string());
    }
    std::fs::rename(&temporary, destination)
        .map_err(|err| format!("Could not install the verified voice model: {err}"))?;
    let _ = app.emit("replacer://voice-model-progress", 100_u8);
    info!(
        "installed verified local voice model at {}",
        destination.display()
    );
    Ok(())
}
