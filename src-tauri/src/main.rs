#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(test), deny(clippy::unwrap_used, clippy::expect_used))]

fn main() {
    if let Err(err) = replacer_lib::run() {
        eprintln!("Replacer startup error: {err:#}");
        std::process::exit(1);
    }
}
