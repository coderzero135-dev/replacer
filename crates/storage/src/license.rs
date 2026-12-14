use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use chrono::{DateTime, NaiveDate};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};

use crate::error::StorageError;

/// Reproducible compile-time release build date (`YYYY-MM-DD`, respects `SOURCE_DATE_EPOCH`).
pub const BUILD_DATE: &str = env!("REPLACER_BUILD_DATE");

pub const LICENSE_PREFIX: &str = "RPL1";
pub const TRIAL_DAYS: i64 = 14;
pub const TRIAL_SECONDS: i64 = TRIAL_DAYS * 86_400;
pub const CLOCK_ROLLBACK_TOLERANCE_SECS: i64 = 86_400;
pub const ANCHOR_VERSION: u8 = 1;

/// Embedded 32-byte Ed25519 public verifying key owned by nips.
/// Corresponding private signing key lives strictly outside source control in `.keys/`.
pub const EMBEDDED_PUBLIC_KEY: [u8; 32] = [
    158, 85, 25, 41, 31, 129, 251, 58, 207, 57, 87, 126, 23, 31, 44, 56, 244, 108, 68, 110, 72,
    138, 59, 9, 183, 252, 227, 155, 23, 112, 162, 46,
];

/// Embedded trial anchor HMAC key (integrity speed bump; never exported with user data).
const EMBEDDED_TRIAL_HMAC_KEY: [u8; 32] = [
    0x72, 0x65, 0x70, 0x6c, 0x61, 0x63, 0x65, 0x72, 0x2d, 0x74, 0x72, 0x69, 0x61, 0x6c, 0x2d, 0x61,
    0x6e, 0x63, 0x68, 0x6f, 0x72, 0x2d, 0x68, 0x6d, 0x61, 0x63, 0x2d, 0x32, 0x30, 0x32, 0x36, 0x21,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LicenseTier {
    #[default]
    Free,
    Pro,
    Team,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TokenErrorKind {
    Empty,
    Malformed,
    WrongProduct,
    BadSignature,
    Expired,
    UnsupportedVersion,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Entitlement {
    Trial {
        started_utc: i64,
        days_left: u16,
    },
    Licensed {
        tier: LicenseTier,
        expires_utc: Option<i64>,
    },
    Expired,
    Tampered,
}

pub trait Clock {
    fn now_utc(&self) -> i64;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_utc(&self) -> i64 {
        current_utc_secs()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LicensePayload {
    pub v: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub product: Option<String>,
    pub id: String,
    pub email: String,
    pub tier: LicenseTier,
    pub seats: u16,
    pub issued_at: String,
    pub updates_until: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Anchor {
    pub v: u8,
    pub started_utc: i64,
    pub last_seen_utc: i64,
    pub hmac: String,
}

pub trait TrialAnchorStore: Send + Sync {
    fn read(&self) -> Option<Anchor>;
    fn write(&self, anchor: &Anchor);
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LicenseStatus {
    pub active: bool,
    pub tier: LicenseTier,
    pub email: Option<String>,
    pub seats: u16,
    pub issued_at: Option<String>,
    pub updates_until: Option<String>,
    pub build_date: String,
    pub trial_active: bool,
    pub trial_expired: bool,
    pub tampered: bool,
    pub trial_days_remaining: u16,
    pub trial_started_utc: Option<i64>,
    pub trial_ends_at: Option<String>,
    pub error_kind: Option<TokenErrorKind>,
    pub error: Option<String>,
}

impl LicenseStatus {
    pub fn free(build_date: &str, error: Option<String>) -> Self {
        Self::rejected(build_date, None, error)
    }

    pub fn rejected(
        build_date: &str,
        error_kind: Option<TokenErrorKind>,
        error: Option<String>,
    ) -> Self {
        Self {
            active: false,
            tier: LicenseTier::Free,
            email: None,
            seats: 1,
            issued_at: None,
            updates_until: None,
            build_date: build_date.to_string(),
            trial_active: false,
            trial_expired: false,
            tampered: false,
            trial_days_remaining: 0,
            trial_started_utc: None,
            trial_ends_at: None,
            error_kind,
            error,
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.active || self.trial_active
    }

    pub fn entitlement(&self) -> Entitlement {
        if self.active {
            let expires_utc = self.updates_until.as_deref().and_then(parse_ymd_end_utc);
            Entitlement::Licensed {
                tier: self.tier,
                expires_utc,
            }
        } else if self.tampered {
            Entitlement::Tampered
        } else if self.trial_active {
            Entitlement::Trial {
                started_utc: self.trial_started_utc.unwrap_or(0),
                days_left: self.trial_days_remaining,
            }
        } else {
            Entitlement::Expired
        }
    }
}

pub fn current_utc_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

pub fn parse_ymd_start_utc(ymd: &str) -> Option<i64> {
    let d = NaiveDate::parse_from_str(ymd, "%Y-%m-%d").ok()?;
    Some(d.and_hms_opt(0, 0, 0)?.and_utc().timestamp())
}

pub fn parse_ymd_end_utc(ymd: &str) -> Option<i64> {
    let d = NaiveDate::parse_from_str(ymd, "%Y-%m-%d").ok()?;
    Some(d.and_hms_opt(23, 59, 59)?.and_utc().timestamp())
}

pub fn format_utc_ymd(ts: i64) -> String {
    DateTime::from_timestamp(ts, 0)
        .map(|dt| dt.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| BUILD_DATE.to_string())
}

/// Pure, clock-injectable entitlement evaluator.
pub fn evaluate(
    anchor: Option<&Anchor>,
    license: Option<&LicenseStatus>,
    now_utc: i64,
) -> Entitlement {
    if let Some(lic) = license {
        if lic.active {
            let expires_utc = lic.updates_until.as_deref().and_then(parse_ymd_end_utc);
            return Entitlement::Licensed {
                tier: lic.tier,
                expires_utc,
            };
        }
    }
    let Some(anc) = anchor else {
        return Entitlement::Expired;
    };
    if !verify_anchor_hmac(anc) {
        return Entitlement::Expired;
    }
    if now_utc
        < anc
            .last_seen_utc
            .saturating_sub(CLOCK_ROLLBACK_TOLERANCE_SECS)
    {
        return Entitlement::Tampered;
    }
    let effective_now = now_utc.max(anc.last_seen_utc);
    let elapsed = effective_now.saturating_sub(anc.started_utc);
    if elapsed >= TRIAL_SECONDS {
        Entitlement::Expired
    } else {
        let remaining = TRIAL_SECONDS - elapsed;
        let days_left =
            u16::try_from(((remaining + 86_399) / 86_400).clamp(1, TRIAL_DAYS)).unwrap_or(1);
        Entitlement::Trial {
            started_utc: anc.started_utc,
            days_left,
        }
    }
}

pub fn sign_anchor(started_utc: i64, last_seen_utc: i64) -> Anchor {
    let hmac = compute_anchor_hmac(ANCHOR_VERSION, started_utc, last_seen_utc);
    Anchor {
        v: ANCHOR_VERSION,
        started_utc,
        last_seen_utc,
        hmac,
    }
}

pub fn verify_anchor_hmac(anchor: &Anchor) -> bool {
    if anchor.v != ANCHOR_VERSION
        || anchor.started_utc <= 0
        || anchor.last_seen_utc < anchor.started_utc
    {
        return false;
    }
    let expected = compute_anchor_hmac(anchor.v, anchor.started_utc, anchor.last_seen_utc);
    constant_time_eq(anchor.hmac.as_bytes(), expected.as_bytes())
}

fn compute_anchor_hmac(v: u8, started_utc: i64, last_seen_utc: i64) -> String {
    let msg = format!("rpl-anchor|v={v}|s={started_utc}|l={last_seen_utc}");
    let mac = hmac_sha256(&EMBEDDED_TRIAL_HMAC_KEY, msg.as_bytes());
    hex_encode(&mac)
}

/// Pure multi-location trial resolution algorithm:
/// 1. Reads all stores plus DB trial anchor copy.
/// 2. Discards copies with invalid HMAC (never treats bad HMAC copy as Tampered).
/// 3. Resolves `started_utc` = earliest valid; `last_seen_utc` = latest valid.
/// 4. Tampered ONLY when `now_utc < last_seen_utc - 24h`.
/// 5. Silently repairs missing/corrupt/stale stores and returns `(resolved, db_dirty, status)`.
pub fn resolve_trial_anchors(
    stores: &[&dyn TrialAnchorStore],
    db_anchor: Option<&Anchor>,
    now_utc: i64,
    build_date_str: &str,
    floor_utc: Option<i64>,
) -> (Anchor, bool, LicenseStatus) {
    let mut store_reads: Vec<Option<Anchor>> = Vec::with_capacity(stores.len());
    let mut valid_copies: Vec<Anchor> = Vec::new();

    for store in stores {
        let maybe = store.read();
        if let Some(ref a) = maybe {
            if verify_anchor_hmac(a) {
                valid_copies.push(a.clone());
            }
        }
        store_reads.push(maybe);
    }

    let db_valid = db_anchor.filter(|a| verify_anchor_hmac(a)).cloned();
    if let Some(ref a) = db_valid {
        valid_copies.push(a.clone());
    }

    let mut status = LicenseStatus::free(build_date_str, None);

    if valid_copies.is_empty() {
        let start = floor_utc.map_or(now_utc, |f| now_utc.max(f)).max(1);
        let fresh = sign_anchor(start, start);
        for store in stores {
            store.write(&fresh);
        }
        status.trial_active = true;
        status.trial_days_remaining = u16::try_from(TRIAL_DAYS).unwrap_or(14);
        status.trial_started_utc = Some(start);
        status.trial_ends_at = Some(format_utc_ymd(start + TRIAL_SECONDS));
        return (fresh, true, status);
    }

    let earliest_start = valid_copies
        .iter()
        .map(|a| a.started_utc)
        .min()
        .unwrap_or(now_utc);
    let latest_seen = valid_copies
        .iter()
        .map(|a| a.last_seen_utc)
        .max()
        .unwrap_or(earliest_start);

    let tampered = now_utc < latest_seen.saturating_sub(CLOCK_ROLLBACK_TOLERANCE_SECS);
    let effective_last_seen = if tampered {
        latest_seen
    } else {
        latest_seen.max(now_utc)
    };

    let resolved = sign_anchor(earliest_start, effective_last_seen);
    for (store, existing) in stores.iter().zip(store_reads.iter()) {
        if existing.as_ref() != Some(&resolved) {
            store.write(&resolved);
        }
    }
    let db_dirty = db_valid.as_ref() != Some(&resolved);

    status.trial_started_utc = Some(resolved.started_utc);
    status.trial_ends_at = Some(format_utc_ymd(resolved.started_utc + TRIAL_SECONDS));

    if tampered {
        status.tampered = true;
        status.trial_expired = true;
        status.error =
            Some("Set your clock to the correct date and time to continue your trial.".to_string());
        return (resolved, db_dirty, status);
    }

    let elapsed = effective_last_seen.saturating_sub(resolved.started_utc);
    if elapsed >= TRIAL_SECONDS {
        status.trial_active = false;
        status.trial_expired = true;
        status.trial_days_remaining = 0;
    } else {
        let remaining = TRIAL_SECONDS - elapsed;
        status.trial_active = true;
        status.trial_expired = false;
        status.trial_days_remaining =
            u16::try_from(((remaining + 86_399) / 86_400).clamp(1, TRIAL_DAYS)).unwrap_or(1);
    }

    (resolved, db_dirty, status)
}

/// Verifies an offline license key against the embedded Ed25519 public key and compile-time `BUILD_DATE`.
pub fn verify_license_key(token: &str) -> LicenseStatus {
    verify_license_with_key(token, &EMBEDDED_PUBLIC_KEY, BUILD_DATE)
}

/// Pure, clock-proof verification helper parametrized by verifying key and build date for unit testing.
pub fn verify_license_with_key(
    token: &str,
    public_key_bytes: &[u8; 32],
    build_date: &str,
) -> LicenseStatus {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Empty),
            Some("Enter a license key first".to_string()),
        );
    }

    let mut parts = trimmed.split('.');
    let (Some(prefix), Some(payload_b64), Some(sig_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Malformed),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };

    if prefix != LICENSE_PREFIX {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::UnsupportedVersion),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    }

    let Ok(sig_bytes) = URL_SAFE_NO_PAD.decode(sig_b64) else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Malformed),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };
    let Ok(sig_arr): Result<[u8; 64], _> = sig_bytes.try_into() else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Malformed),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };
    let signature = Signature::from_bytes(&sig_arr);

    let Ok(verifying_key) = VerifyingKey::from_bytes(public_key_bytes) else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::BadSignature),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };

    let signed_message = format!("{LICENSE_PREFIX}.{payload_b64}");
    if verifying_key
        .verify_strict(signed_message.as_bytes(), &signature)
        .is_err()
    {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::BadSignature),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    }

    let Ok(payload_bytes) = URL_SAFE_NO_PAD.decode(payload_b64) else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Malformed),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };
    let Ok(payload): Result<LicensePayload, _> = serde_json::from_slice(&payload_bytes) else {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::Malformed),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    };

    if payload.v != 1 {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::UnsupportedVersion),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    }
    if let Some(ref product) = payload.product {
        if !product.eq_ignore_ascii_case("replacer") {
            return LicenseStatus::rejected(
                build_date,
                Some(TokenErrorKind::WrongProduct),
                Some("That key is for a different product.".to_string()),
            );
        }
    }
    if payload.tier == LicenseTier::Free {
        return LicenseStatus::rejected(
            build_date,
            Some(TokenErrorKind::UnsupportedVersion),
            Some("That key isn't valid. Check for typos and try again.".to_string()),
        );
    }

    if let Some(ref until) = payload.updates_until {
        let Ok(until_date) = NaiveDate::parse_from_str(until, "%Y-%m-%d") else {
            return LicenseStatus::rejected(
                build_date,
                Some(TokenErrorKind::Malformed),
                Some("That key isn't valid. Check for typos and try again.".to_string()),
            );
        };
        let Ok(current_build_date) = NaiveDate::parse_from_str(build_date, "%Y-%m-%d") else {
            return LicenseStatus::rejected(
                build_date,
                Some(TokenErrorKind::Malformed),
                Some("That key isn't valid. Check for typos and try again.".to_string()),
            );
        };
        if current_build_date > until_date {
            return LicenseStatus::rejected(
                build_date,
                Some(TokenErrorKind::Expired),
                Some("That license has expired.".to_string()),
            );
        }
    }

    LicenseStatus {
        active: true,
        tier: payload.tier,
        email: Some(payload.email),
        seats: payload.seats.max(1),
        issued_at: Some(payload.issued_at),
        updates_until: payload.updates_until,
        build_date: build_date.to_string(),
        trial_active: false,
        trial_expired: false,
        tampered: false,
        trial_days_remaining: 0,
        trial_started_utc: None,
        trial_ends_at: None,
        error_kind: None,
        error: None,
    }
}

/// Signs a `LicensePayload` into an offline `RPL1.<payload>.<sig>` token using an Ed25519 secret key.
pub fn sign_license_with_key(
    secret_key_bytes: &[u8; 32],
    payload: &LicensePayload,
) -> Result<String, StorageError> {
    let payload_json = serde_json::to_vec(payload)?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(&payload_json);
    let message = format!("{LICENSE_PREFIX}.{payload_b64}");

    let signing_key = SigningKey::from_bytes(secret_key_bytes);
    let signature = signing_key.sign(message.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(signature.to_bytes());
    Ok(format!("{message}.{sig_b64}"))
}

// --- Multi-location OS Anchor Stores ---

pub struct FileAnchorStore {
    path: PathBuf,
}

impl FileAnchorStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }
}

impl TrialAnchorStore for FileAnchorStore {
    fn read(&self) -> Option<Anchor> {
        let raw = fs::read_to_string(&self.path).ok()?;
        serde_json::from_str(&raw).ok()
    }

    fn write(&self, anchor: &Anchor) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(anchor) {
            let _ = atomic_write_bytes(&self.path, json.as_bytes());
        }
    }
}

#[cfg(windows)]
pub struct WinRegistryAnchorStore {
    value_name: &'static str,
}

#[cfg(windows)]
impl WinRegistryAnchorStore {
    pub fn new() -> Self {
        Self {
            value_name: "TrialAnchor",
        }
    }
}

#[cfg(windows)]
impl Default for WinRegistryAnchorStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(windows)]
impl TrialAnchorStore for WinRegistryAnchorStore {
    fn read(&self) -> Option<Anchor> {
        use windows::core::PCWSTR;
        use windows::Win32::System::Registry::{
            RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, REG_SZ,
        };

        let subkey: Vec<u16> = "Software\\Replacer\0".encode_utf16().collect();
        let val_name: Vec<u16> = format!("{}\0", self.value_name).encode_utf16().collect();
        let mut hkey = HKEY::default();
        if unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                Some(0),
                KEY_READ,
                &mut hkey,
            )
        }
        .is_err()
        {
            return None;
        }

        let mut data_type = REG_SZ;
        let mut byte_len: u32 = 0;
        let query_ok = unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(val_name.as_ptr()),
                None,
                Some(&mut data_type),
                None,
                Some(&mut byte_len),
            )
            .is_ok()
        };
        if !query_ok || byte_len == 0 || byte_len > 8192 {
            unsafe {
                let _ = RegCloseKey(hkey);
            }
            return None;
        }

        let mut buf = vec![0u16; (byte_len as usize).div_ceil(2)];
        let read_ok = unsafe {
            RegQueryValueExW(
                hkey,
                PCWSTR(val_name.as_ptr()),
                None,
                Some(&mut data_type),
                Some(buf.as_mut_ptr() as *mut u8),
                Some(&mut byte_len),
            )
            .is_ok()
        };
        unsafe {
            let _ = RegCloseKey(hkey);
        }
        if !read_ok {
            return None;
        }
        let nul_pos = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let text = String::from_utf16_lossy(&buf[..nul_pos]);
        serde_json::from_str(&text).ok()
    }

    fn write(&self, anchor: &Anchor) {
        use windows::core::PCWSTR;
        use windows::Win32::System::Registry::{
            RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
            REG_OPTION_NON_VOLATILE, REG_SZ,
        };

        let Ok(json) = serde_json::to_string(anchor) else {
            return;
        };
        let subkey: Vec<u16> = "Software\\Replacer\0".encode_utf16().collect();
        let val_name: Vec<u16> = format!("{}\0", self.value_name).encode_utf16().collect();
        let mut hkey = HKEY::default();
        if unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                Some(0),
                None,
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                None,
                &mut hkey,
                None,
            )
        }
        .is_err()
        {
            return;
        }
        let encoded: Vec<u16> = json.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes =
            unsafe { std::slice::from_raw_parts(encoded.as_ptr() as *const u8, encoded.len() * 2) };
        unsafe {
            let _ = RegSetValueExW(
                hkey,
                PCWSTR(val_name.as_ptr()),
                Some(0),
                REG_SZ,
                Some(bytes),
            );
            let _ = RegCloseKey(hkey);
        }
    }
}

#[cfg(windows)]
pub struct WinDpapiAnchorStore {
    path: PathBuf,
}

#[cfg(windows)]
impl WinDpapiAnchorStore {
    pub fn new(path: PathBuf) -> Self {
        Self { path }
    }
}

#[cfg(windows)]
impl TrialAnchorStore for WinDpapiAnchorStore {
    fn read(&self) -> Option<Anchor> {
        use windows::Win32::Foundation::LocalFree;
        use windows::Win32::Foundation::HLOCAL;
        use windows::Win32::Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        let encrypted = fs::read(&self.path).ok()?;
        if encrypted.is_empty() {
            return None;
        }
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(encrypted.len()).ok()?,
            pbData: encrypted.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        if unsafe {
            CryptUnprotectData(
                &in_blob,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        }
        .is_err()
        {
            return None;
        }
        let parsed = if !out_blob.pbData.is_null() && out_blob.cbData > 0 {
            let plain =
                unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
            serde_json::from_slice::<Anchor>(plain).ok()
        } else {
            None
        };
        if !out_blob.pbData.is_null() {
            unsafe {
                let _ = LocalFree(Some(HLOCAL(out_blob.pbData as *mut core::ffi::c_void)));
            }
        }
        parsed
    }

    fn write(&self, anchor: &Anchor) {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{
            CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        let Ok(plain) = serde_json::to_vec(anchor) else {
            return;
        };
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(plain.len()).unwrap_or(0),
            pbData: plain.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        if unsafe {
            CryptProtectData(
                &in_blob,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        }
        .is_err()
        {
            return;
        }
        if !out_blob.pbData.is_null() && out_blob.cbData > 0 {
            let cipher =
                unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
            let _ = atomic_write_bytes(&self.path, cipher);
        }
        if !out_blob.pbData.is_null() {
            unsafe {
                let _ = LocalFree(Some(HLOCAL(out_blob.pbData as *mut core::ffi::c_void)));
            }
        }
    }
}

#[cfg(target_os = "macos")]
pub struct MacKeychainAnchorStore;

#[cfg(target_os = "macos")]
impl TrialAnchorStore for MacKeychainAnchorStore {
    fn read(&self) -> Option<Anchor> {
        let out = std::process::Command::new("/usr/bin/security")
            .args([
                "find-generic-password",
                "-s",
                "dev.nips.replacer",
                "-a",
                "trial-anchor",
                "-w",
            ])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        serde_json::from_str(text.trim()).ok()
    }

    fn write(&self, anchor: &Anchor) {
        let Ok(json) = serde_json::to_string(anchor) else {
            return;
        };
        let _ = std::process::Command::new("/usr/bin/security")
            .args([
                "add-generic-password",
                "-U",
                "-s",
                "dev.nips.replacer",
                "-a",
                "trial-anchor",
                "-w",
                &json,
            ])
            .output();
    }
}

#[cfg(target_os = "macos")]
pub struct MacDefaultsAnchorStore;

#[cfg(target_os = "macos")]
impl TrialAnchorStore for MacDefaultsAnchorStore {
    fn read(&self) -> Option<Anchor> {
        let out = std::process::Command::new("/usr/bin/defaults")
            .args(["read", "dev.nips.replacer", "TrialAnchor"])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        serde_json::from_str(text.trim()).ok()
    }

    fn write(&self, anchor: &Anchor) {
        let Ok(json) = serde_json::to_string(anchor) else {
            return;
        };
        let _ = std::process::Command::new("/usr/bin/defaults")
            .args([
                "write",
                "dev.nips.replacer",
                "TrialAnchor",
                "-string",
                &json,
            ])
            .output();
    }
}

/// Builds the platform-native multi-location trial anchor stores for a disk database path.
pub fn build_os_anchor_stores(db_path: &Path) -> Vec<Box<dyn TrialAnchorStore>> {
    let mut stores: Vec<Box<dyn TrialAnchorStore>> = Vec::new();
    if let Some(dir) = db_path.parent() {
        if !dir.as_os_str().is_empty() {
            stores.push(Box::new(FileAnchorStore::new(dir.join("anchor.bin"))));
        }
    }

    #[cfg(windows)]
    {
        stores.push(Box::new(WinRegistryAnchorStore::new()));
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let dpapi_path = PathBuf::from(local_app_data)
                .join("ReplacerData")
                .join("trial_dpapi.bin");
            stores.push(Box::new(WinDpapiAnchorStore::new(dpapi_path)));
        }
    }

    #[cfg(target_os = "macos")]
    {
        stores.push(Box::new(MacKeychainAnchorStore));
        stores.push(Box::new(MacDefaultsAnchorStore));
    }

    stores
}

fn atomic_write_bytes(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path)?;
    }
    Ok(())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

// --- Zero-dependency RFC 2104 HMAC-SHA256 ---

fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let (blocks, _) = padded.as_chunks::<64>();
    for block in blocks {
        let mut w = [0u32; 64];
        for (i, slot) in w.iter_mut().enumerate().take(16) {
            let base = i * 4;
            *slot = u32::from_be_bytes([
                block[base],
                block[base + 1],
                block[base + 2],
                block[base + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        let vars = [a, b, c, d, e, f, g, hh];
        for (slot, val) in h.iter_mut().zip(vars.iter()) {
            *slot = slot.wrapping_add(*val);
        }
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha256(key: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut k_pad = [0u8; 64];
    if key.len() > 64 {
        let digest = sha256(key);
        k_pad[..32].copy_from_slice(&digest);
    } else {
        k_pad[..key.len()].copy_from_slice(key);
    }

    let mut inner = Vec::with_capacity(64 + msg.len());
    for &b in &k_pad {
        inner.push(b ^ 0x36);
    }
    inner.extend_from_slice(msg);
    let inner_hash = sha256(&inner);

    let mut outer = Vec::with_capacity(64 + 32);
    for &b in &k_pad {
        outer.push(b ^ 0x5c);
    }
    outer.extend_from_slice(&inner_hash);
    sha256(&outer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    const TEST_SECRET: [u8; 32] = [7u8; 32];

    fn test_pub_key() -> [u8; 32] {
        SigningKey::from_bytes(&TEST_SECRET)
            .verifying_key()
            .to_bytes()
    }

    fn sample_payload(updates_until: Option<&str>) -> LicensePayload {
        LicensePayload {
            v: 1,
            product: Some("replacer".to_string()),
            id: "lic_test_001".to_string(),
            email: "buyer@example.com".to_string(),
            tier: LicenseTier::Pro,
            seats: 3,
            issued_at: "2026-12-13".to_string(),
            updates_until: updates_until.map(str::to_string),
        }
    }

    struct MemAnchorStore {
        slot: Mutex<Option<Anchor>>,
        available: bool,
    }

    impl MemAnchorStore {
        fn with(val: Option<Anchor>) -> Self {
            Self {
                slot: Mutex::new(val),
                available: true,
            }
        }
        fn unavailable() -> Self {
            Self {
                slot: Mutex::new(None),
                available: false,
            }
        }
    }

    impl TrialAnchorStore for MemAnchorStore {
        fn read(&self) -> Option<Anchor> {
            if !self.available {
                return None;
            }
            self.slot.lock().ok().and_then(|g| g.clone())
        }
        fn write(&self, anchor: &Anchor) {
            if self.available {
                if let Ok(mut g) = self.slot.lock() {
                    *g = Some(anchor.clone());
                }
            }
        }
    }

    #[test]
    fn token_cases_valid_malformed_wrong_product_bad_sig_expired() {
        let valid_key = sign_license_with_key(&TEST_SECRET, &sample_payload(None))
            .expect("sign test lifetime key");
        let ok = verify_license_with_key(&valid_key, &test_pub_key(), "2026-12-15");
        assert!(ok.active);
        assert_eq!(
            ok.entitlement(),
            Entitlement::Licensed {
                tier: LicenseTier::Pro,
                expires_utc: None
            }
        );

        let empty = verify_license_with_key("   ", &test_pub_key(), "2026-12-15");
        assert_eq!(empty.error_kind, Some(TokenErrorKind::Empty));

        let malformed = verify_license_with_key("not-a-token", &test_pub_key(), "2026-12-15");
        assert_eq!(malformed.error_kind, Some(TokenErrorKind::Malformed));

        let mut wrong_prod_payload = sample_payload(None);
        wrong_prod_payload.product = Some("otherapp".to_string());
        let wrong_prod_key =
            sign_license_with_key(&TEST_SECRET, &wrong_prod_payload).expect("sign");
        let wp = verify_license_with_key(&wrong_prod_key, &test_pub_key(), "2026-12-15");
        assert!(!wp.active);
        assert_eq!(wp.error_kind, Some(TokenErrorKind::WrongProduct));

        let mut chars: Vec<char> = valid_key.chars().collect();
        chars[8] = if chars[8] == 'A' { 'B' } else { 'A' };
        let bad_sig = verify_license_with_key(
            &chars.into_iter().collect::<String>(),
            &test_pub_key(),
            "2026-12-15",
        );
        assert_eq!(bad_sig.error_kind, Some(TokenErrorKind::BadSignature));

        let pass_key = sign_license_with_key(&TEST_SECRET, &sample_payload(Some("2027-12-13")))
            .expect("sign pass");
        let exp = verify_license_with_key(&pass_key, &test_pub_key(), "2028-01-15");
        assert!(!exp.active);
        assert_eq!(exp.error_kind, Some(TokenErrorKind::Expired));
    }

    #[test]
    fn trial_boundaries_and_23h_vs_25h_rollback_and_dst_utc() {
        let day0 = 1_797_300_000_i64;
        let a = sign_anchor(day0, day0);

        assert_eq!(
            evaluate(Some(&a), None, day0),
            Entitlement::Trial {
                started_utc: day0,
                days_left: 14
            }
        );
        assert_eq!(
            evaluate(Some(&a), None, day0 + 13 * 86_400),
            Entitlement::Trial {
                started_utc: day0,
                days_left: 1
            }
        );
        // DST transition shifts local offsets, never UTC seconds.
        assert_eq!(
            evaluate(Some(&a), None, day0 + 13 * 86_400 + 3_600),
            Entitlement::Trial {
                started_utc: day0,
                days_left: 1
            }
        );
        assert_eq!(
            evaluate(Some(&a), None, day0 + 14 * 86_400),
            Entitlement::Expired
        );
        assert_eq!(
            evaluate(Some(&a), None, day0 + 15 * 86_400),
            Entitlement::Expired
        );

        // Monotonic high-water at day 5:
        let seen = day0 + 5 * 86_400;
        let a_seen = sign_anchor(day0, seen);
        assert_eq!(
            evaluate(Some(&a_seen), None, seen - 23 * 3_600),
            Entitlement::Trial {
                started_utc: day0,
                days_left: 9
            }
        );
        assert_eq!(
            evaluate(Some(&a_seen), None, seen - 25 * 3_600),
            Entitlement::Tampered
        );
    }

    #[test]
    fn anchor_resolution_repairs_missing_bad_hmac_and_survives_db_deletion() {
        let t0 = 1_797_300_000_i64;
        let t5 = t0 + 5 * 86_400;
        let s1 = MemAnchorStore::with(None);
        let s2 = MemAnchorStore::with(None);
        let s3 = MemAnchorStore::unavailable();
        let stores: Vec<&dyn TrialAnchorStore> = vec![&s1, &s2, &s3];

        // Fresh launch writes all available stores cleanly; unavailable store never causes error/tamper.
        let (anc0, dirty0, st0) = resolve_trial_anchors(&stores, None, t0, "2026-12-15", None);
        assert!(dirty0);
        assert!(st0.trial_active);
        assert!(!st0.tampered);
        assert_eq!(s1.read(), Some(anc0.clone()));
        assert_eq!(s2.read(), Some(anc0));

        // Simulate 5 days passing and s2 corrupted + s1 deleted + DB deleted: DB anchor None, s1 None,
        // s2 has bad HMAC, wait: put valid t5 in s1 first, delete DB and corrupt s2.
        let anc5 = sign_anchor(t0, t5);
        s1.write(&anc5);
        s2.write(&Anchor {
            v: 1,
            started_utc: t5 + 999999,
            last_seen_utc: t5 + 999999,
            hmac: "deadbeef".to_string(),
        });
        let (resolved, dirty_db, st_ok) =
            resolve_trial_anchors(&stores, None, t5 - 3_600, "2026-12-15", None);
        assert!(dirty_db);
        assert_eq!(resolved.started_utc, t0);
        assert_eq!(resolved.last_seen_utc, t5);
        assert!(st_ok.trial_active);
        assert!(!st_ok.tampered);
        assert_eq!(st_ok.trial_days_remaining, 9);
        // Invalid s2 was silently repaired!
        assert_eq!(s2.read(), Some(resolved));
    }
}
