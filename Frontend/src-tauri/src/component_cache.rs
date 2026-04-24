use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

use reqwest::blocking::Client;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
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

fn http_client() -> CommandResult<Client> {
    Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| {
            CommandError::new(
                "COMPLIB_HTTP_CLIENT_FAILED",
                "Failed to create component library HTTP client.",
                error.to_string(),
            )
        })
}

fn is_local_http_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1"
}

fn validated_base_url(server_url: &str) -> CommandResult<Url> {
    let trimmed = server_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "COMPLIB_NO_SERVER",
            "Component library server URL is not configured.",
            String::new(),
        ));
    }

    let url = Url::parse(trimmed).map_err(|error| {
        CommandError::new(
            "COMPLIB_SERVER_URL_INVALID",
            "Component library server URL is invalid.",
            error.to_string(),
        )
    })?;

    if !url.username().is_empty() || url.password().is_some() {
        return Err(CommandError::new(
            "COMPLIB_SERVER_URL_INVALID",
            "Component library server URL must not include credentials.",
            String::new(),
        ));
    }

    let scheme = url.scheme();
    let host = url.host_str().unwrap_or_default();
    let allowed = scheme == "https" || (scheme == "http" && is_local_http_host(host));
    if !allowed {
        return Err(CommandError::new(
            "COMPLIB_SERVER_URL_NOT_ALLOWED",
            "Component library server URL must use HTTPS, except local HTTP development URLs.",
            server_url.to_string(),
        ));
    }

    Ok(url)
}

fn component_api_url(server_url: &str, path: &str) -> CommandResult<Url> {
    validated_base_url(server_url)?.join(path).map_err(|error| {
        CommandError::new(
            "COMPLIB_SERVER_URL_INVALID",
            "Failed to build component library API URL.",
            error.to_string(),
        )
    })
}

fn get_json(server_url: &str, path: &str) -> CommandResult<Value> {
    let url = component_api_url(server_url, path)?;
    let response = http_client()?.get(url).send().map_err(|error| {
        CommandError::new(
            "COMPLIB_REQUEST_FAILED",
            "Failed to request component library server.",
            error.to_string(),
        )
    })?;
    let response = response.error_for_status().map_err(|error| {
        CommandError::new(
            "COMPLIB_REQUEST_FAILED",
            "Component library server returned an error status.",
            error.to_string(),
        )
    })?;
    response.json::<Value>().map_err(|error| {
        CommandError::new(
            "COMPLIB_RESPONSE_INVALID",
            "Component library server returned invalid JSON.",
            error.to_string(),
        )
    })
}

pub fn get_categories(server_url: &str) -> CommandResult<Value> {
    get_json(server_url, "/api/categories")
}

pub fn search_components(server_url: &str, params: &Value) -> CommandResult<Value> {
    let mut url = component_api_url(server_url, "/api/components")?;
    {
        let mut query = url.query_pairs_mut();
        for (field, key) in [
            ("query", "q"),
            ("manufacturer", "manufacturer"),
            ("status", "status"),
        ] {
            if let Some(value) = params
                .get(field)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                query.append_pair(key, value);
            }
        }
        for (field, key) in [
            ("categoryId", "category_id"),
            ("page", "page"),
            ("perPage", "per_page"),
        ] {
            if let Some(value) = params.get(field).and_then(Value::as_u64) {
                query.append_pair(key, &value.to_string());
            }
        }
    }
    let response = http_client()?.get(url).send().map_err(|error| {
        CommandError::new(
            "COMPLIB_REQUEST_FAILED",
            "Failed to request component library server.",
            error.to_string(),
        )
    })?;
    let response = response.error_for_status().map_err(|error| {
        CommandError::new(
            "COMPLIB_REQUEST_FAILED",
            "Component library server returned an error status.",
            error.to_string(),
        )
    })?;
    response.json::<Value>().map_err(|error| {
        CommandError::new(
            "COMPLIB_RESPONSE_INVALID",
            "Component library server returned invalid JSON.",
            error.to_string(),
        )
    })
}

pub fn get_component(server_url: &str, component_id: u64) -> CommandResult<Value> {
    get_json(server_url, &format!("/api/components/{component_id}"))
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
    let download_url = component_api_url(server_url, &format!("/api/files/{file_id}/download"))?;

    if let Some(parent) = cache_path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            CommandError::new(
                "COMPLIB_CACHE_CREATE_FAILED",
                "Failed to create component cache directory.",
                format!("{}: {}", parent.display(), error),
            )
        })?;
    }

    let response = http_client()?.get(download_url).send().map_err(|error| {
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
