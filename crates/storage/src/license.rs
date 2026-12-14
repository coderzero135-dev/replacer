use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use chrono::{DateTime, Duration, NaiveDate};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};

use crate::error::StorageError;

/// Compile-time release build date (`YYYY-MM-DD`) baked by `build.rs`.
/// Used instead of the user's local system clock so PC clock tampering cannot extend update passes
/// or backdate a fresh 14-day trial before the binary was built.
pub const BUILD_DATE: &str = env!("REPLACER_BUILD_DATE");

pub const LICENSE_PREFIX: &str = "RPL1";
pub const TRIAL_DAYS: i64 = 14;

/// Embedded 32-byte Ed25519 public verifying key owned by nips.
/// Corresponding private signing key lives strictly outside source control in `.keys/`.
pub const EMBEDDED_PUBLIC_KEY: [u8; 32] = [
    158, 85, 25, 41, 31, 129, 251, 58, 207, 57, 87, 126, 23, 31, 44, 56, 244, 108, 68, 110, 72,
    138, 59, 9, 183, 252, 227, 155, 23, 112, 162, 46,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LicenseTier {
    #[default]
    Free,
    Pro,
    Team,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LicensePayload {
    pub v: u8,
    pub id: String,
    pub email: String,
    pub tier: LicenseTier,
    pub seats: u16,
    pub issued_at: String,
    pub updates_until: Option<String>,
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
    pub trial_days_remaining: u16,
    pub trial_ends_at: Option<String>,
    pub error: Option<String>,
}

impl LicenseStatus {
    pub fn free(build_date: &str, error: Option<String>) -> Self {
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
            trial_days_remaining: 0,
            trial_ends_at: None,
            error,
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.active || self.trial_active
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrialState {
    pub started_at: String,
    pub last_seen: String,
    pub tampered: bool,
    pub seal: String,
}

pub fn current_utc_date() -> NaiveDate {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_secs()).unwrap_or(0))
        .unwrap_or(0);
    DateTime::from_timestamp(secs, 0)
        .map(|dt| dt.date_naive())
        .unwrap_or_else(|| {
            NaiveDate::parse_from_str(BUILD_DATE, "%Y-%m-%d").unwrap_or(NaiveDate::MIN)
        })
}

fn compute_trial_seal(started_at: &str, last_seen: &str, tampered: bool) -> String {
    let mut h1: u64 = 0xcbf2_9ce4_8422_2325;
    let mut h2: u64 = 0x9e37_79b9_7f4a_7c15;
    let payload = format!(
        "RPL1-TRIAL|{}|{}|{}|{}",
        started_at,
        last_seen,
        if tampered { "1" } else { "0" },
        BUILD_DATE.len()
    );
    for (idx, b) in EMBEDDED_PUBLIC_KEY
        .iter()
        .chain(payload.as_bytes().iter())
        .enumerate()
    {
        h1 ^= u64::from(*b).wrapping_add((idx as u64).wrapping_mul(131));
        h1 = h1.wrapping_mul(0x1000_0000_01b3);
        h2 = h2.rotate_left(7) ^ u64::from(*b).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
    format!("{h1:016x}{h2:016x}")
}

/// Evaluates and advances the monotonic anti-rollback 14-day local trial state.
pub fn evaluate_trial_with_dates(
    stored: Option<TrialState>,
    today_utc: NaiveDate,
    build_date_str: &str,
) -> (TrialState, bool, LicenseStatus) {
    let build_date = NaiveDate::parse_from_str(build_date_str, "%Y-%m-%d").unwrap_or(today_utc);
    let mut dirty = false;

    let mut state = match stored {
        None => {
            dirty = true;
            // Reject clocks already set more than 1 day before release compilation.
            let pre_build_tamper = today_utc + Duration::days(1) < build_date;
            let anchor = today_utc.max(build_date);
            let anchor_str = anchor.format("%Y-%m-%d").to_string();
            TrialState {
                started_at: anchor_str.clone(),
                last_seen: anchor_str.clone(),
                tampered: pre_build_tamper,
                seal: compute_trial_seal(&anchor_str, &anchor_str, pre_build_tamper),
            }
        }
        Some(mut st) => {
            let expected_seal = compute_trial_seal(&st.started_at, &st.last_seen, st.tampered);
            let parsed_start = NaiveDate::parse_from_str(&st.started_at, "%Y-%m-%d").ok();
            let parsed_seen = NaiveDate::parse_from_str(&st.last_seen, "%Y-%m-%d").ok();

            if st.seal != expected_seal || parsed_start.is_none() || parsed_seen.is_none() {
                let fallback = today_utc.max(build_date).format("%Y-%m-%d").to_string();
                st = TrialState {
                    started_at: fallback.clone(),
                    last_seen: fallback.clone(),
                    tampered: true,
                    seal: compute_trial_seal(&fallback, &fallback, true),
                };
                dirty = true;
            }
            st
        }
    };

    let started = NaiveDate::parse_from_str(&state.started_at, "%Y-%m-%d").unwrap_or(build_date);
    let last_seen = NaiveDate::parse_from_str(&state.last_seen, "%Y-%m-%d").unwrap_or(build_date);

    // Rollback detection with 1-day tolerance for timezone changes west across UTC midnight.
    if !state.tampered
        && (today_utc + Duration::days(1) < build_date || today_utc + Duration::days(1) < last_seen)
    {
        state.tampered = true;
        dirty = true;
    }

    let effective_today = today_utc.max(last_seen).max(build_date);
    if effective_today > last_seen {
        state.last_seen = effective_today.format("%Y-%m-%d").to_string();
        dirty = true;
    }
    if dirty {
        state.seal = compute_trial_seal(&state.started_at, &state.last_seen, state.tampered);
    }

    let mut status = LicenseStatus::free(build_date_str, None);
    let ends_at = (started + Duration::days(TRIAL_DAYS))
        .format("%Y-%m-%d")
        .to_string();
    status.trial_ends_at = Some(ends_at);

    if state.tampered {
        status.trial_active = false;
        status.trial_expired = true;
        status.trial_days_remaining = 0;
        status.error = Some(
            "System clock rollback or tampered trial state detected. Restore your date/time or activate a Pro key ($10/yr or $25 lifetime)."
                .to_string(),
        );
        return (state, dirty, status);
    }

    let elapsed_days = (effective_today - started).num_days().max(0);
    if elapsed_days >= TRIAL_DAYS {
        status.trial_active = false;
        status.trial_expired = true;
        status.trial_days_remaining = 0;
    } else {
        let remaining =
            u16::try_from((TRIAL_DAYS - elapsed_days).clamp(1, TRIAL_DAYS)).unwrap_or(1);
        status.trial_active = true;
        status.trial_expired = false;
        status.trial_days_remaining = remaining;
    }

    (state, dirty, status)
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
        return LicenseStatus::free(build_date, Some("License key is empty.".to_string()));
    }

    let mut parts = trimmed.split('.');
    let (Some(prefix), Some(payload_b64), Some(sig_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return LicenseStatus::free(
            build_date,
            Some("Malformed license format (expected RPL1.<payload>.<signature>).".to_string()),
        );
    };

    if prefix != LICENSE_PREFIX {
        return LicenseStatus::free(
            build_date,
            Some(format!("Unsupported license version prefix: {prefix}")),
        );
    }

    let Ok(sig_bytes) = URL_SAFE_NO_PAD.decode(sig_b64) else {
        return LicenseStatus::free(
            build_date,
            Some("Invalid license signature encoding.".to_string()),
        );
    };
    let Ok(sig_arr): Result<[u8; 64], _> = sig_bytes.try_into() else {
        return LicenseStatus::free(
            build_date,
            Some("Invalid Ed25519 signature length.".to_string()),
        );
    };
    let signature = Signature::from_bytes(&sig_arr);

    let Ok(verifying_key) = VerifyingKey::from_bytes(public_key_bytes) else {
        return LicenseStatus::free(
            build_date,
            Some("Invalid embedded verifying key.".to_string()),
        );
    };

    let signed_message = format!("{LICENSE_PREFIX}.{payload_b64}");
    if verifying_key
        .verify_strict(signed_message.as_bytes(), &signature)
        .is_err()
    {
        return LicenseStatus::free(
            build_date,
            Some("License signature verification failed.".to_string()),
        );
    }

    let Ok(payload_bytes) = URL_SAFE_NO_PAD.decode(payload_b64) else {
        return LicenseStatus::free(
            build_date,
            Some("Invalid license payload encoding.".to_string()),
        );
    };
    let Ok(payload): Result<LicensePayload, _> = serde_json::from_slice(&payload_bytes) else {
        return LicenseStatus::free(
            build_date,
            Some("Corrupt license payload JSON.".to_string()),
        );
    };

    if payload.v != 1 || payload.tier == LicenseTier::Free {
        return LicenseStatus::free(
            build_date,
            Some("Unsupported license schema version or tier.".to_string()),
        );
    }

    if let Some(ref until) = payload.updates_until {
        let Ok(until_date) = NaiveDate::parse_from_str(until, "%Y-%m-%d") else {
            return LicenseStatus::free(
                build_date,
                Some("Invalid updates_until date in license.".to_string()),
            );
        };
        let Ok(current_build_date) = NaiveDate::parse_from_str(build_date, "%Y-%m-%d") else {
            return LicenseStatus::free(
                build_date,
                Some("Invalid compile-time build date.".to_string()),
            );
        };
        if current_build_date > until_date {
            return LicenseStatus::free(
                build_date,
                Some(format!(
                    "Update pass covered builds through {until}; this build is {build_date}."
                )),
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
        trial_days_remaining: 0,
        trial_ends_at: None,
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

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_SECRET: [u8; 32] = [7u8; 32];

    fn test_pub_key() -> [u8; 32] {
        SigningKey::from_bytes(&TEST_SECRET)
            .verifying_key()
            .to_bytes()
    }

    fn sample_payload(updates_until: Option<&str>) -> LicensePayload {
        LicensePayload {
            v: 1,
            id: "lic_test_001".to_string(),
            email: "buyer@example.com".to_string(),
            tier: LicenseTier::Pro,
            seats: 3,
            issued_at: "2026-12-13".to_string(),
            updates_until: updates_until.map(str::to_string),
        }
    }

    #[test]
    fn lifetime_key_verifies_and_rejects_tampering() {
        let key = sign_license_with_key(&TEST_SECRET, &sample_payload(None))
            .expect("sign test lifetime key");
        let status = verify_license_with_key(&key, &test_pub_key(), "2026-12-13");
        assert!(status.active);
        assert!(status.is_unlocked());
        assert_eq!(status.tier, LicenseTier::Pro);
        assert_eq!(status.email.as_deref(), Some("buyer@example.com"));
        assert_eq!(status.seats, 3);

        // Tamper one character in payload
        let mut chars: Vec<char> = key.chars().collect();
        let idx = 8;
        chars[idx] = if chars[idx] == 'A' { 'B' } else { 'A' };
        let tampered: String = chars.into_iter().collect();
        let bad = verify_license_with_key(&tampered, &test_pub_key(), "2026-12-13");
        assert!(!bad.active);
        assert_eq!(bad.tier, LicenseTier::Free);
    }

    #[test]
    fn update_pass_uses_compile_date_so_clock_rollback_cannot_bypass() {
        let key = sign_license_with_key(&TEST_SECRET, &sample_payload(Some("2027-12-13")))
            .expect("sign test 1yr key");

        // Build within coverage succeeds
        let ok = verify_license_with_key(&key, &test_pub_key(), "2027-06-01");
        assert!(ok.active);

        // Newer release binary after coverage window rejects regardless of OS clock
        let expired = verify_license_with_key(&key, &test_pub_key(), "2028-01-15");
        assert!(!expired.active);
        assert!(expired
            .error
            .as_deref()
            .unwrap_or("")
            .contains("2027-12-13"));
    }

    #[test]
    fn trial_lasts_14_days_and_blocks_system_clock_rollback() {
        let day0 = NaiveDate::from_ymd_opt(2026, 12, 15).expect("day0");
        let (st0, dirty0, status0) = evaluate_trial_with_dates(None, day0, "2026-12-15");
        assert!(dirty0);
        assert!(status0.trial_active);
        assert!(!status0.trial_expired);
        assert_eq!(status0.trial_days_remaining, 14);
        assert_eq!(status0.trial_ends_at.as_deref(), Some("2026-12-29"));
        assert!(status0.is_unlocked());

        // Day 13 still has 1 day remaining
        let day13 = NaiveDate::from_ymd_opt(2026, 12, 28).expect("day13");
        let (st13, dirty13, status13) = evaluate_trial_with_dates(Some(st0), day13, "2026-12-15");
        assert!(dirty13);
        assert!(status13.trial_active);
        assert_eq!(status13.trial_days_remaining, 1);

        // Rolling PC clock backward by 5 days immediately trips rollback detection
        let rollback = NaiveDate::from_ymd_opt(2026, 12, 20).expect("rollback");
        let (st_tampered, dirty_tb, status_tb) =
            evaluate_trial_with_dates(Some(st13.clone()), rollback, "2026-12-15");
        assert!(dirty_tb);
        assert!(!status_tb.trial_active);
        assert!(status_tb.trial_expired);
        assert!(!status_tb.is_unlocked());
        assert!(status_tb
            .error
            .as_deref()
            .unwrap_or("")
            .contains("rollback"));

        // Even restoring the clock afterwards keeps the tampered flag locked
        let (_st_after, _, status_after) =
            evaluate_trial_with_dates(Some(st_tampered), day13, "2026-12-15");
        assert!(!status_after.trial_active);
        assert!(status_after.trial_expired);

        // Normal Day 14 expiration also locks cleanly
        let day14 = NaiveDate::from_ymd_opt(2026, 12, 29).expect("day14");
        let (_, _, status14) = evaluate_trial_with_dates(Some(st13), day14, "2026-12-15");
        assert!(!status14.trial_active);
        assert!(status14.trial_expired);
        assert_eq!(status14.trial_days_remaining, 0);
    }
}
