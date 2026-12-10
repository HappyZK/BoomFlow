use std::{env, fs, path::PathBuf};

fn resolve_current_release_notes() -> String {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let releases_dir = manifest_dir.join("..").join("..").join("docs").join("releases");
    println!("cargo:rerun-if-changed={}", releases_dir.display());
    println!("cargo:rerun-if-env-changed=BOOMFLOW_RELEASE_NOTES_FILE");

    let candidate = env::var("BOOMFLOW_RELEASE_NOTES_FILE")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let version = env::var("CARGO_PKG_VERSION").unwrap_or_default();
            let tag = if version.starts_with('v') || version.starts_with('V') {
                version
            } else {
                format!("v{version}")
            };
            releases_dir.join(format!("{tag}.md"))
        });

    if candidate.exists() {
        println!("cargo:rerun-if-changed={}", candidate.display());
        if let Ok(content) = fs::read_to_string(&candidate) {
            return content.replace("\r\n", "\n").trim().to_string();
        }
    }

    String::new()
}

fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=../src/assets/boomflow.svg");
    for env_key in [
        "BOOMFLOW_GITHUB_REPO",
        "BOOMFLOW_RESOURCE_OTA_FEED_URL",
        "BOOMFLOW_RESOURCE_OTA_BASE_URL",
        "BOOMFLOW_RESOURCE_OTA_FALLBACK_FEED_URL",
        "BOOMFLOW_RESOURCE_OTA_CHANNEL",
        "BOOMFLOW_TAURI_OTA_CHANNEL",
        "BOOMFLOW_TAURI_UPDATER_PUBKEY",
        "BOOMFLOW_TELEMETRY_BASE_URL",
    ] {
        println!("cargo:rerun-if-env-changed={env_key}");
    }

    if let Ok(out_dir) = env::var("OUT_DIR") {
        let notes = resolve_current_release_notes();
        let target = PathBuf::from(out_dir).join("current_release_notes.txt");
        let _ = fs::write(target, notes);
    }

    if let Ok(config) = fs::read_to_string("tauri.conf.json") {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&config) {
            if let Some(pubkey) = json
                .get("plugins")
                .and_then(|plugins| plugins.get("updater"))
                .and_then(|updater| updater.get("pubkey"))
                .and_then(|pubkey| pubkey.as_str())
                .map(str::trim)
                .filter(|pubkey| !pubkey.is_empty())
            {
                println!("cargo:rustc-env=BOOMFLOW_TAURI_UPDATER_PUBKEY_DEFAULT={pubkey}");
            }
        }
    }
    tauri_build::build()
}
