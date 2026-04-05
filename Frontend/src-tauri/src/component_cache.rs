use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::{
    error::{CommandError, CommandResult},
    system,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheMeta {
    sha256: String,
    file_id: u64,
    downloaded_at: u64,
    file_size: u64,
}

#[derive(Debug, Clone)]
pub struct CachedComponentFile {
    pub local_path: String,
    pub sha256: String,
}

pub fn ensure_cached(
    app: &AppHandle,
    server_url: &str,
    file_id: u64,
    component_id: u64,
    original_name: &str,
) -> CommandResult<CachedComponentFile> {
    let normalized_name = validate_filename(original_name)?;
    let cache_root = component_cache_dir(app)?;
    let cache_path = cache_root
        .join(component_id.to_string())
        .join(&normalized_name);
    let meta_path = meta_path(&cache_path);

    if let Some(meta) = read_meta(&meta_path) {
        if cache_path.is_file() {
            return Ok(CachedComponentFile {
                local_path: system::normalize_windows_path(cache_path.to_string_lossy()),
                sha256: meta.sha256,
            });
        }
    }

    download_to_cache(server_url, file_id, &cache_path, &meta_path)
}

fn component_cache_dir(app: &AppHandle) -> CommandResult<PathBuf> {
    let app_data_dir = app.path().app_data_dir().map_err(|error| {
        CommandError::new(
            "APP_DATA_DIR_UNAVAILABLE",
            "App data directory is unavailable.",
            error.to_string(),
        )
    })?;
    Ok(app_data_dir.join("component-cache"))
}

fn meta_path(cache_path: &Path) -> PathBuf {
    let mut name = cache_path
        .file_name()
        .map(|value| value.to_os_string())
        .unwrap_or_default();
    name.push(".meta");
    cache_path.with_file_name(name)
}

fn validate_filename(filename: &str) -> CommandResult<String> {
    let trimmed = filename.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "COMPLIB_FILENAME_INVALID",
            "Component library filename is empty.",
            String::new(),
        ));
    }
    if trimmed.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
        return Err(CommandError::new(
            "COMPLIB_FILENAME_INVALID",
            "Component library filename contains invalid characters.",
            trimmed.to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

fn read_meta(meta_path: &Path) -> Option<CacheMeta> {
    let raw = fs::read_to_string(meta_path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_meta(meta_path: &Path, meta: &CacheMeta) -> CommandResult<()> {
    if let Some(parent) = meta_path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            CommandError::new(
                "COMPLIB_CACHE_CREATE_FAILED",
                "Failed to create component cache directory.",
                format!("{}: {}", parent.display(), error),
            )
        })?;
    }
    let payload = serde_json::to_string_pretty(meta).map_err(|error| {
        CommandError::new(
            "COMPLIB_META_SERIALIZE_FAILED",
            "Failed to serialize component cache metadata.",
            error.to_string(),
        )
    })?;
    fs::write(meta_path, payload).map_err(|error| {
        CommandError::new(
            "COMPLIB_META_WRITE_FAILED",
            "Failed to write component cache metadata.",
            format!("{}: {}", meta_path.display(), error),
        )
    })
}

fn download_to_cache(
    server_url: &str,
    file_id: u64,
    cache_path: &Path,
    meta_path: &Path,
) -> CommandResult<CachedComponentFile> {
    let base_url = server_url.trim().trim_end_matches('/');
    if base_url.is_empty() {
        return Err(CommandError::new(
            "COMPLIB_NO_SERVER",
            "Component library server URL is not configured.",
            String::new(),
        ));
    }

    if let Some(parent) = cache_path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            CommandError::new(
                "COMPLIB_CACHE_CREATE_FAILED",
                "Failed to create component cache directory.",
                format!("{}: {}", parent.display(), error),
            )
        })?;
    }

    let download_url = format!("{base_url}/api/files/{file_id}/download");
    let client = Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| {
            CommandError::new(
                "COMPLIB_HTTP_CLIENT_FAILED",
                "Failed to create component library HTTP client.",
                error.to_string(),
            )
        })?;

    let response = client.get(&download_url).send().map_err(|error| {
        CommandError::new(
            "COMPLIB_DOWNLOAD_FAILED",
            "Failed to download component library file.",
            error.to_string(),
        )
    })?;
    let response = response.error_for_status().map_err(|error| {
        CommandError::new(
            "COMPLIB_DOWNLOAD_FAILED",
            "Component library file download returned an error status.",
            error.to_string(),
        )
    })?;
    let bytes = response.bytes().map_err(|error| {
        CommandError::new(
            "COMPLIB_DOWNLOAD_FAILED",
            "Failed to read downloaded component library file.",
            error.to_string(),
        )
    })?;

    let tmp_path = cache_path.with_extension(format!(
        "{}.tmp",
        cache_path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
    ));
    let mut file = fs::File::create(&tmp_path).map_err(|error| {
        CommandError::new(
            "COMPLIB_CACHE_WRITE_FAILED",
            "Failed to create temporary component cache file.",
            format!("{}: {}", tmp_path.display(), error),
        )
    })?;
    file.write_all(&bytes).map_err(|error| {
        CommandError::new(
            "COMPLIB_CACHE_WRITE_FAILED",
            "Failed to write temporary component cache file.",
            format!("{}: {}", tmp_path.display(), error),
        )
    })?;
    file.flush().map_err(|error| {
        CommandError::new(
            "COMPLIB_CACHE_WRITE_FAILED",
            "Failed to flush temporary component cache file.",
            format!("{}: {}", tmp_path.display(), error),
        )
    })?;

    let sha256 = format!("{:x}", Sha256::digest(&bytes));
    if cache_path.is_file() {
        fs::remove_file(cache_path).map_err(|error| {
            CommandError::new(
                "COMPLIB_CACHE_REPLACE_FAILED",
                "Failed to replace existing component cache file.",
                format!("{}: {}", cache_path.display(), error),
            )
        })?;
    }
    fs::rename(&tmp_path, cache_path).map_err(|error| {
        CommandError::new(
            "COMPLIB_CACHE_RENAME_FAILED",
            "Failed to finalize component cache file.",
            format!(
                "{} -> {}: {}",
                tmp_path.display(),
                cache_path.display(),
                error
            ),
        )
    })?;

    write_meta(
        meta_path,
        &CacheMeta {
            sha256: sha256.clone(),
            file_id,
            downloaded_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
            file_size: bytes.len() as u64,
        },
    )?;

    Ok(CachedComponentFile {
        local_path: system::normalize_windows_path(cache_path.to_string_lossy()),
        sha256,
    })
}
