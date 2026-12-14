use std::fs;
use std::path::Path;

use ed25519_dalek::SigningKey;
use replacer_storage::license::{
    sign_license_with_key, verify_license_with_key, LicensePayload, LicenseTier,
};

fn decode_hex_32(hex: &str) -> Result<[u8; 32], String> {
    let trimmed = hex.trim();
    if trimmed.len() != 64 {
        return Err(format!("expected 64 hex chars, got {}", trimmed.len()));
    }
    let mut out = [0u8; 32];
    let (chunks, _) = trimmed.as_bytes().as_chunks::<2>();
    for (i, chunk) in chunks.iter().enumerate() {
        let s = std::str::from_utf8(chunk).map_err(|e| e.to_string())?;
        out[i] = u8::from_str_radix(s, 16).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

fn encode_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|a| a == "--gen-keys") {
        let mut seed = [0u8; 32];
        getrandom::getrandom(&mut seed).map_err(|e| format!("CSPRNG error: {e}"))?;
        let signing = SigningKey::from_bytes(&seed);
        let verifying = signing.verifying_key();

        let keys_dir = Path::new(".keys");
        fs::create_dir_all(keys_dir)?;
        fs::write(keys_dir.join("replacer_ed25519.key"), encode_hex(&seed))?;
        fs::write(
            keys_dir.join("replacer_ed25519.pub"),
            encode_hex(verifying.as_bytes()),
        )?;

        println!("Generated private signing key -> .keys/replacer_ed25519.key");
        println!("EMBEDDED_PUBLIC_KEY = {:?};", verifying.to_bytes());
        return Ok(());
    }

    let mut email = String::new();
    let mut tier = LicenseTier::Pro;
    let mut seats: u16 = 3;
    let mut updates_until: Option<String> = None;
    let mut key_path = Path::new(".keys/replacer_ed25519.key").to_path_buf();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--email" if i + 1 < args.len() => {
                email = args[i + 1].clone();
                i += 2;
            }
            "--tier" if i + 1 < args.len() => {
                tier = match args[i + 1].as_str() {
                    "team" => LicenseTier::Team,
                    _ => LicenseTier::Pro,
                };
                if tier == LicenseTier::Team && seats < 5 {
                    seats = 5;
                }
                i += 2;
            }
            "--seats" if i + 1 < args.len() => {
                seats = args[i + 1].parse()?;
                i += 2;
            }
            "--updates-until" if i + 1 < args.len() => {
                updates_until = Some(args[i + 1].clone());
                i += 2;
            }
            "--key-file" if i + 1 < args.len() => {
                key_path = Path::new(&args[i + 1]).to_path_buf();
                i += 2;
            }
            _ => {
                i += 1;
            }
        }
    }

    if email.is_empty() {
        return Err(
            "Usage: cargo run -p replacer-storage --example mint_license -- [--gen-keys | --email buyer@domain.com --tier pro|team --seats 3 [--updates-until YYYY-MM-DD]]".into()
        );
    }

    let secret_hex = fs::read_to_string(&key_path)?;
    let secret_bytes = decode_hex_32(&secret_hex)?;
    let pub_bytes = SigningKey::from_bytes(&secret_bytes)
        .verifying_key()
        .to_bytes();

    let now_secs = replacer_storage::now_unix_secs();
    let payload = LicensePayload {
        v: 1,
        product: Some("replacer".to_string()),
        id: format!("lic_{now_secs}"),
        email,
        tier,
        seats,
        issued_at: replacer_storage::license::BUILD_DATE.to_string(),
        updates_until,
    };

    let token = sign_license_with_key(&secret_bytes, &payload)?;
    let check = verify_license_with_key(&token, &pub_bytes, replacer_storage::license::BUILD_DATE);
    if !check.active {
        return Err("minted license failed self-verification".into());
    }

    println!("{token}");
    Ok(())
}
