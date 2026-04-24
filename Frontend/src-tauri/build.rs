fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=../src/assets/boomflow.svg");
    if let Ok(config) = std::fs::read_to_string("tauri.conf.json") {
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
