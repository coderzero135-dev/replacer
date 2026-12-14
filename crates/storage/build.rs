use std::time::{SystemTime, UNIX_EPOCH};

fn days_to_ymd(days_since_epoch: i64) -> (i64, u32, u32) {
    // Howard Hinnant civil-from-days algorithm (Gregorian calendar, zero deps)
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(m <= 2);
    (year, m as u32, d as u32)
}

fn main() {
    println!("cargo:rerun-if-env-changed=REPLACER_BUILD_DATE");
    println!("cargo:rerun-if-env-changed=SOURCE_DATE_EPOCH");
    let date_str = match std::env::var("REPLACER_BUILD_DATE") {
        Ok(val) if !val.trim().is_empty() => val.trim().to_string(),
        _ => {
            let secs = std::env::var("SOURCE_DATE_EPOCH")
                .ok()
                .and_then(|v| v.trim().parse::<i64>().ok())
                .unwrap_or_else(|| {
                    SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs() as i64)
                        .unwrap_or(0)
                });
            let days = secs.div_euclid(86_400);
            let (year, month, day) = days_to_ymd(days);
            format!("{year:04}-{month:02}-{day:02}")
        }
    };
    println!("cargo:rustc-env=REPLACER_BUILD_DATE={date_str}");
}
