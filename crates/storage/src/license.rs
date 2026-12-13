use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use chrono::NaiveDate;
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};

use crate::error::StorageError;

/// Compile-time release build date (`YYYY-MM-DD`) baked by `build.rs`.
/// Used instead of the user's local system clock so PC clock tampering cannot extend update passes.
pub const BUILD_DATE: &str = env!("REPLACER_BUILD_DATE");

pub const LICENSE_PREFIX: &str = "RPL1";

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
            error,
        }
    }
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
}
