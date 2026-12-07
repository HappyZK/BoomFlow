use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use reqwest::Url;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{target as updater_target, Update, UpdaterExt};

use crate::{
    error::{CommandError, CommandResult},
    models::ResourceUpdateStatus,
};

const DEFAULT_GITHUB_REPO: &str = "HappyZK/BoomFlow";
const DEFAULT_OTA_CHANNEL: &str = "stable";
const EMBEDDED_CURRENT_RELEASE_NOTES: &str =
    include_str!(concat!(env!("OUT_DIR"), "/current_release_notes.txt"));

#[derive(Clone)]
pub struct ResourceUpdateManager {
    inner: Arc<Mutex<ResourceUpdateRuntime>>,
}

#[derive(Clone)]
struct ResourceUpdateConfig {
    enabled: bool,
    feed_url_template: String,
    manifest_url: String,
    github_repo: String,
    app_version: String,
    current_release_notes: Option<String>,
    current_release_url: Option<String>,
    current_release_date: Option<String>,
    auto_check_on_start: bool,
    auto_download: bool,
    auto_apply_on_next_start: bool,
    pubkey: String,
}

struct ResourceUpdateRuntime {
    config: ResourceUpdateConfig,
    status: ResourceUpdateStatus,
    available_update: Option<Update>,
    downloaded_update: Option<Update>,
    downloaded_file: Option<PathBuf>,
    running_action: Option<&'static str>,
}

#[derive(Clone)]
struct ResourceUpdateFields {
    phase: &'static str,
    message: String,
    reason: String,
    available_version: Option<String>,
    pending_version: Option<String>,
    release_notes: Option<String>,
    release_url: Option<String>,
    release_date: Option<String>,
    download_percent: Option<f64>,
    transferred_bytes: Option<u64>,
    total_bytes: Option<u64>,
    last_checked_at: Option<u64>,
    last_applied_at: Option<u64>,
    last_error: Option<String>,
}

impl ResourceUpdateManager {
    pub fn new(app_version: &str) -> Self {
        let config = ResourceUpdateConfig::new(app_version);
        let status = build_status_snapshot(
            &config,
            ResourceUpdateFields {
                phase: if config.enabled { "idle" } else { "disabled" },
                message: if config.enabled {
                    "App updater is ready.".to_string()
                } else {
                    "App updater is disabled because the updater public key is not configured."
                        .to_string()
                },
                reason: if config.enabled {
                    "ready".to_string()
                } else {
                    "not-configured".to_string()
                },
                available_version: None,
                pending_version: None,
                release_notes: None,
                release_url: None,
                release_date: None,
                download_percent: None,
                transferred_bytes: None,
                total_bytes: None,
                last_checked_at: None,
                last_applied_at: None,
                last_error: None,
            },
        );

        Self {
            inner: Arc::new(Mutex::new(ResourceUpdateRuntime {
                config,
                status,
                available_update: None,
                downloaded_update: None,
                downloaded_file: None,
                running_action: None,
            })),
        }
    }

    pub fn initialize(&self, app: &AppHandle) {
        self.emit_status(app);
        let should_auto_check = self
            .inner
            .lock()
            .map(|runtime| runtime.config.enabled && runtime.config.auto_check_on_start)
            .unwrap_or(false);
        if should_auto_check {
            let manager = self.clone();
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = manager.start_background_action(handle, "check").await;
            });
        }
    }

    pub fn get_status(&self, app: AppHandle) -> ResourceUpdateStatus {
        self.emit_status(&app);
        self.snapshot()
    }

    pub async fn check_for_updates(&self, app: AppHandle) -> CommandResult<ResourceUpdateStatus> {
        self.start_background_action(app, "check").await
    }

    pub async fn download_update(&self, app: AppHandle) -> CommandResult<ResourceUpdateStatus> {
        self.start_background_action(app, "download").await
    }

    pub async fn apply_update(&self, app: AppHandle) -> CommandResult<ResourceUpdateStatus> {
        let (update, file_path) = {
            let mut runtime = self.lock_runtime()?;
            if !runtime.config.enabled || runtime.running_action.is_some() {
                return Ok(runtime.status.clone());
            }
            let Some(update) = runtime.downloaded_update.clone() else {
                return Ok(runtime.status.clone());
            };
            let Some(file_path) = runtime.downloaded_file.clone() else {
                return Ok(runtime.status.clone());
            };

            runtime.running_action = Some("apply");
            runtime.status = build_status_snapshot(
                &runtime.config,
                ResourceUpdateFields {
                    phase: "applying",
                    message: "Applying downloaded update and restarting app.".to_string(),
                    reason: "applying".to_string(),
                    available_version: runtime.status.available_version.clone(),
                    pending_version: runtime.status.pending_version.clone(),
                    release_notes: runtime.status.release_notes.clone(),
                    release_url: runtime.status.release_url.clone(),
                    release_date: runtime.status.release_date.clone(),
                    download_percent: runtime.status.download_percent,
                    transferred_bytes: runtime.status.transferred_bytes,
                    total_bytes: runtime.status.total_bytes,
                    last_checked_at: runtime.status.last_checked_at,
                    last_applied_at: Some(now_ms()),
                    last_error: None,
                },
            );
            (update, file_path)
        };

        self.emit_status(&app);

        let bytes = fs::read(&file_path).map_err(|error| {
            self.finish_with_error(
                &app,
                "APPLY_UPDATE_READ_FAILED",
                "Failed to read the downloaded update file.",
                error.to_string(),
            )
        })?;

        update.install(&bytes).map_err(|error| {
            let _ = fs::remove_file(&file_path);
            self.finish_with_error(
                &app,
                "APPLY_UPDATE_FAILED",
                "Failed to apply the downloaded app update.",
                error.to_string(),
            )
        })?;

        let _ = fs::remove_file(&file_path);
        app.restart()
    }

    fn snapshot(&self) -> ResourceUpdateStatus {
        self.inner
            .lock()
            .map(|runtime| runtime.status.clone())
            .unwrap_or_else(|_| disabled_status("internal-error", "Failed to read updater state."))
    }

    async fn start_background_action(
        &self,
        app: AppHandle,
        action: &'static str,
    ) -> CommandResult<ResourceUpdateStatus> {
        let status = {
            let mut runtime = self.lock_runtime()?;
            if !runtime.config.enabled || runtime.running_action.is_some() {
                return Ok(runtime.status.clone());
            }

            match action {
                "check" => {
                    cleanup_downloaded_file(&runtime.downloaded_file);
                    runtime.available_update = None;
                    runtime.downloaded_update = None;
                    runtime.downloaded_file = None;
                    runtime.running_action = Some("check");
                    runtime.status = build_status_snapshot(
                        &runtime.config,
                        ResourceUpdateFields {
                            phase: "checking",
                            message: "Checking for app updates.".to_string(),
                            reason: "checking".to_string(),
                            available_version: None,
                            pending_version: None,
                            release_notes: None,
                            release_url: None,
                            release_date: None,
                            download_percent: None,
                            transferred_bytes: None,
                            total_bytes: None,
                            last_checked_at: Some(now_ms()),
                            last_applied_at: runtime.status.last_applied_at,
                            last_error: None,
                        },
                    );
                }
                "download" => {
                    let Some(update) = runtime.available_update.clone() else {
                        return Ok(runtime.status.clone());
                    };
                    let available_version = update.version.clone();
                    let release_notes = normalize_release_notes(update.body.as_deref());
                    let release_url = Some(resolve_update_release_url(&runtime.config, &update));
                    let release_date = extract_release_date(&update);
                    runtime.running_action = Some("download");
                    runtime.status = build_status_snapshot(
                        &runtime.config,
                        ResourceUpdateFields {
                            phase: "downloading",
                            message: format!("Downloading update {}.", available_version),
                            reason: "downloading".to_string(),
                            available_version: Some(available_version),
                            pending_version: None,
                            release_notes,
                            release_url,
                            release_date,
                            download_percent: Some(0.0),
                            transferred_bytes: Some(0),
                            total_bytes: None,
                            last_checked_at: runtime.status.last_checked_at,
                            last_applied_at: runtime.status.last_applied_at,
                            last_error: None,
                        },
                    );
                }
                _ => return Ok(runtime.status.clone()),
            }

            runtime.status.clone()
        };

        self.emit_status(&app);

        let manager = self.clone();
        match action {
            "check" => {
                tauri::async_runtime::spawn(async move {
                    manager.run_check(app).await;
                });
            }
            "download" => {
                tauri::async_runtime::spawn(async move {
                    manager.run_download(app).await;
                });
            }
            _ => {}
        }

        Ok(status)
    }

    async fn run_check(&self, app: AppHandle) {
        let config = match self.lock_runtime() {
            Ok(runtime) => runtime.config.clone(),
            Err(_) => return,
        };
        if !config.enabled {
            return;
        }

        let endpoint = render_endpoint(&config.feed_url_template, &config.app_version);
        let endpoint_url = match Url::parse(&endpoint) {
            Ok(url) => url,
            Err(error) => {
                let _ = self.finish_with_error(
                    &app,
                    "UPDATER_ENDPOINT_INVALID",
                    "Failed to resolve the updater endpoint.",
                    error.to_string(),
                );
                return;
            }
        };

        let updater = match app
            .updater_builder()
            .pubkey(config.pubkey.clone())
            .endpoints(vec![endpoint_url])
        {
            Ok(builder) => match builder.build() {
                Ok(updater) => updater,
                Err(error) => {
                    let _ = self.finish_with_error(
                        &app,
                        "UPDATER_BUILD_FAILED",
                        "Failed to build the updater client.",
                        error.to_string(),
                    );
                    return;
                }
            },
            Err(error) => {
                let _ = self.finish_with_error(
                    &app,
                    "UPDATER_ENDPOINT_INVALID",
                    "Failed to apply the updater endpoint.",
                    error.to_string(),
                );
                return;
            }
        };

        match updater.check().await {
            Ok(Some(update)) => {
                let should_auto_download = {
                    let mut runtime = match self.lock_runtime() {
                        Ok(runtime) => runtime,
                        Err(_) => return,
                    };
                    cleanup_downloaded_file(&runtime.downloaded_file);
                    runtime.available_update = Some(update.clone());
                    runtime.downloaded_update = None;
                    runtime.downloaded_file = None;
                    runtime.running_action = if runtime.config.auto_download {
                        Some("download")
                    } else {
                        None
                    };
                    let release_notes = normalize_release_notes(update.body.as_deref());
                    let release_url = Some(resolve_update_release_url(&runtime.config, &update));
                    let release_date = extract_release_date(&update);
                    runtime.status = build_status_snapshot(
                        &runtime.config,
                        ResourceUpdateFields {
                            phase: if runtime.config.auto_download {
                                "downloading"
                            } else {
                                "available"
                            },
                            message: if runtime.config.auto_download {
                                format!("Update {} found. Downloading now.", update.version)
                            } else {
                                format!("Update {} is available.", update.version)
                            },
                            reason: "update-available".to_string(),
                            available_version: Some(update.version.clone()),
                            pending_version: None,
                            release_notes,
                            release_url,
                            release_date,
                            download_percent: if runtime.config.auto_download {
                                Some(0.0)
                            } else {
                                None
                            },
                            transferred_bytes: if runtime.config.auto_download {
                                Some(0)
                            } else {
                                None
                            },
                            total_bytes: None,
                            last_checked_at: Some(now_ms()),
                            last_applied_at: runtime.status.last_applied_at,
                            last_error: None,
                        },
                    );
                    runtime.config.auto_download
                };
                self.emit_status(&app);

                if should_auto_download {
                    self.run_download(app).await;
                }
            }
            Ok(None) => {
                let fetched_current = if config.current_release_notes.is_none() {
                    fetch_manifest_current_release_info(
                        &endpoint,
                        &config.github_repo,
                        &config.app_version,
                    )
                    .await
                } else {
                    None
                };

                let mut runtime = match self.lock_runtime() {
                    Ok(runtime) => runtime,
                    Err(_) => return,
                };
                if let Some((notes, date, url)) = fetched_current {
                    if runtime.config.current_release_notes.is_none() {
                        runtime.config.current_release_notes = notes;
                    }
                    if runtime.config.current_release_date.is_none() {
                        runtime.config.current_release_date = date;
                    }
                    if let Some(resolved_url) = url {
                        runtime.config.current_release_url = Some(resolved_url);
                    }
                }
                cleanup_downloaded_file(&runtime.downloaded_file);
                runtime.available_update = None;
                runtime.downloaded_update = None;
                runtime.downloaded_file = None;
                runtime.running_action = None;
                runtime.status = build_status_snapshot(
                    &runtime.config,
                    ResourceUpdateFields {
                        phase: "not-available",
                        message: "App is already up to date.".to_string(),
                        reason: "not-available".to_string(),
                        available_version: None,
                        pending_version: None,
                        release_notes: None,
                        release_url: None,
                        release_date: None,
                        download_percent: None,
                        transferred_bytes: None,
                        total_bytes: None,
                        last_checked_at: Some(now_ms()),
                        last_applied_at: runtime.status.last_applied_at,
                        last_error: None,
                    },
                );
                drop(runtime);
                self.emit_status(&app);
            }
            Err(error) => {
                let _ = self.finish_with_error(
                    &app,
                    "CHECK_UPDATE_FAILED",
                    "Failed to check for app updates.",
                    error.to_string(),
                );
            }
        }
    }

    async fn run_download(&self, app: AppHandle) {
        let update = {
            let runtime = match self.lock_runtime() {
                Ok(runtime) => runtime,
                Err(_) => return,
            };
            runtime.available_update.clone()
        };
        let Some(update) = update else {
            if let Ok(mut runtime) = self.lock_runtime() {
                runtime.running_action = None;
            }
            return;
        };

        let file_path = downloaded_temp_path(&app);
        let progress_manager = self.clone();
        let progress_app = app.clone();
        match update
            .download(
                move |chunk_length, content_length| {
                    progress_manager.update_download_progress(
                        &progress_app,
                        chunk_length,
                        content_length,
                    );
                },
                || {},
            )
            .await
        {
            Ok(bytes) => {
                if let Err(error) = fs::write(&file_path, &bytes) {
                    let _ = self.finish_with_error(
                        &app,
                        "DOWNLOAD_UPDATE_WRITE_FAILED",
                        "Failed to write downloaded update to disk.",
                        error.to_string(),
                    );
                    return;
                }
                let mut runtime = match self.lock_runtime() {
                    Ok(runtime) => runtime,
                    Err(_) => return,
                };
                let transferred_bytes = runtime
                    .status
                    .total_bytes
                    .or(runtime.status.transferred_bytes);
                runtime.downloaded_update = Some(update.clone());
                runtime.downloaded_file = Some(file_path);
                runtime.available_update = Some(update.clone());
                runtime.running_action = None;
                let release_notes = normalize_release_notes(update.body.as_deref());
                let release_url = Some(resolve_update_release_url(&runtime.config, &update));
                let release_date = extract_release_date(&update);
                runtime.status = build_status_snapshot(
                    &runtime.config,
                    ResourceUpdateFields {
                        phase: "downloaded",
                        message: format!("Update {} is ready to apply.", update.version),
                        reason: "downloaded".to_string(),
                        available_version: Some(update.version.clone()),
                        pending_version: Some(update.version.clone()),
                        release_notes,
                        release_url,
                        release_date,
                        download_percent: Some(100.0),
                        transferred_bytes,
                        total_bytes: runtime.status.total_bytes,
                        last_checked_at: runtime.status.last_checked_at,
                        last_applied_at: runtime.status.last_applied_at,
                        last_error: None,
                    },
                );
                drop(runtime);
                self.emit_status(&app);
            }
            Err(error) => {
                let _ = self.finish_with_error(
                    &app,
                    "DOWNLOAD_UPDATE_FAILED",
                    "Failed to download the app update.",
                    error.to_string(),
                );
            }
        }
    }

    fn update_download_progress(
        &self,
        app: &AppHandle,
        chunk_length: usize,
        content_length: Option<u64>,
    ) {
        let mut runtime = match self.lock_runtime() {
            Ok(runtime) => runtime,
            Err(_) => return,
        };
        let transferred = runtime
            .status
            .transferred_bytes
            .unwrap_or_default()
            .saturating_add(chunk_length as u64);
        let total = content_length.or(runtime.status.total_bytes);
        let percent = total
            .and_then(|value| {
                if value == 0 {
                    None
                } else {
                    Some((transferred as f64 / value as f64) * 100.0)
                }
            })
            .unwrap_or(0.0)
            .min(100.0);

        runtime.status = build_status_snapshot(
            &runtime.config,
            ResourceUpdateFields {
                phase: "downloading",
                message: "Downloading app update.".to_string(),
                reason: "downloading".to_string(),
                available_version: runtime.status.available_version.clone(),
                pending_version: None,
                release_notes: runtime.status.release_notes.clone(),
                release_url: runtime.status.release_url.clone(),
                release_date: runtime.status.release_date.clone(),
                download_percent: Some(percent),
                transferred_bytes: Some(transferred),
                total_bytes: total,
                last_checked_at: runtime.status.last_checked_at,
                last_applied_at: runtime.status.last_applied_at,
                last_error: None,
            },
        );
        drop(runtime);
        self.emit_status(app);
    }

    fn finish_with_error(
        &self,
        app: &AppHandle,
        code: &str,
        message: &str,
        detail: String,
    ) -> CommandError {
        if let Ok(mut runtime) = self.lock_runtime() {
            cleanup_downloaded_file(&runtime.downloaded_file);
            runtime.running_action = None;
            runtime.downloaded_update = None;
            runtime.downloaded_file = None;
            runtime.status = build_status_snapshot(
                &runtime.config,
                ResourceUpdateFields {
                    phase: "error",
                    message: message.to_string(),
                    reason: "error".to_string(),
                    available_version: runtime.status.available_version.clone(),
                    pending_version: None,
                    release_notes: runtime.status.release_notes.clone(),
                    release_url: runtime.status.release_url.clone(),
                    release_date: runtime.status.release_date.clone(),
                    download_percent: None,
                    transferred_bytes: None,
                    total_bytes: None,
                    last_checked_at: runtime.status.last_checked_at.or(Some(now_ms())),
                    last_applied_at: runtime.status.last_applied_at,
                    last_error: Some(detail.clone()),
                },
            );
        }
        self.emit_status(app);
        CommandError::new(code, message, detail)
    }

    fn emit_status(&self, app: &AppHandle) {
        let _ = app.emit("resource-update:status", self.snapshot());
    }

    fn lock_runtime(&self) -> CommandResult<MutexGuard<'_, ResourceUpdateRuntime>> {
        self.inner.lock().map_err(|error| {
            CommandError::new(
                "RESOURCE_UPDATE_LOCK_FAILED",
                "Failed to lock the updater state.",
                error.to_string(),
            )
        })
    }
}

impl ResourceUpdateConfig {
    fn new(app_version: &str) -> Self {
        let pubkey = resolve_updater_pubkey();
        let feed_url_template = resolve_updater_feed_url_template();
        let manifest_url = render_endpoint(&feed_url_template, app_version);
        let github_repo = extract_github_repo_from_url(&manifest_url)
            .unwrap_or_else(resolve_github_repo);
        let current_release_notes = normalize_release_notes(Some(EMBEDDED_CURRENT_RELEASE_NOTES));
        let current_release_url = Some(build_github_release_url(
            &github_repo,
            current_release_notes.as_ref().map(|_| app_version),
        ));
        Self {
            enabled: !pubkey.is_empty(),
            feed_url_template,
            manifest_url,
            github_repo,
            app_version: app_version.to_string(),
            current_release_notes,
            current_release_url,
            current_release_date: None,
            auto_check_on_start: true,
            auto_download: true,
            auto_apply_on_next_start: false,
            pubkey,
        }
    }
}

fn build_status_snapshot(
    config: &ResourceUpdateConfig,
    fields: ResourceUpdateFields,
) -> ResourceUpdateStatus {
    let can_check =
        config.enabled && !matches!(fields.phase, "checking" | "downloading" | "applying");
    let can_download = config.enabled
        && fields.available_version.is_some()
        && fields.pending_version.is_none()
        && matches!(fields.phase, "available" | "error");
    let can_apply =
        config.enabled && fields.pending_version.is_some() && matches!(fields.phase, "downloaded");
    let release_url = fields.release_url.or_else(|| {
        let target_version = fields
            .pending_version
            .as_deref()
            .or(fields.available_version.as_deref());
        Some(build_github_release_url(&config.github_repo, target_version))
    });
    let current_release_url = config.current_release_url.clone().or_else(|| {
        Some(build_github_release_url(
            &config.github_repo,
            config
                .current_release_notes
                .as_ref()
                .map(|_| config.app_version.as_str()),
        ))
    });

    ResourceUpdateStatus {
        enabled: config.enabled,
        phase: fields.phase.to_string(),
        message: fields.message,
        reason: fields.reason,
        feed_url: Some(config.feed_url_template.clone()),
        current_version: Some(config.app_version.clone()),
        app_version: Some(config.app_version.clone()),
        active_version: Some(config.app_version.clone()),
        available_version: fields.available_version,
        pending_version: fields.pending_version,
        release_notes: fields.release_notes,
        release_url,
        release_date: fields.release_date,
        current_release_notes: config.current_release_notes.clone(),
        current_release_url,
        current_release_date: config.current_release_date.clone(),
        manifest_url: Some(config.manifest_url.clone()),
        download_percent: fields.download_percent,
        transferred_bytes: fields.transferred_bytes,
        total_bytes: fields.total_bytes,
        last_checked_at: fields.last_checked_at,
        last_applied_at: fields.last_applied_at,
        last_error: fields.last_error,
        auto_check_on_start: Some(config.auto_check_on_start),
        auto_download: Some(config.auto_download),
        auto_apply_on_next_start: Some(config.auto_apply_on_next_start),
        dev_mode: Some(cfg!(debug_assertions)),
        using_packaged_resources: Some(false),
        can_check,
        can_download,
        can_apply,
    }
}

fn disabled_status(reason: &str, message: &str) -> ResourceUpdateStatus {
    let feed_url_template = resolve_updater_feed_url_template();
    let app_version = env!("CARGO_PKG_VERSION");
    let manifest_url = render_endpoint(&feed_url_template, app_version);
    let github_repo = extract_github_repo_from_url(&manifest_url)
        .unwrap_or_else(resolve_github_repo);
    let current_release_notes = normalize_release_notes(Some(EMBEDDED_CURRENT_RELEASE_NOTES));
    let current_release_url = Some(build_github_release_url(
        &github_repo,
        current_release_notes.as_ref().map(|_| app_version),
    ));
    let config = ResourceUpdateConfig {
        enabled: false,
        feed_url_template,
        manifest_url,
        github_repo,
        app_version: app_version.to_string(),
        current_release_notes,
        current_release_url,
        current_release_date: None,
        auto_check_on_start: true,
        auto_download: true,
        auto_apply_on_next_start: false,
        pubkey: String::new(),
    };

    build_status_snapshot(
        &config,
        ResourceUpdateFields {
            phase: "disabled",
            message: message.to_string(),
            reason: reason.to_string(),
            available_version: None,
            pending_version: None,
            release_notes: None,
            release_url: None,
            release_date: None,
            download_percent: None,
            transferred_bytes: None,
            total_bytes: None,
            last_checked_at: None,
            last_applied_at: None,
            last_error: None,
        },
    )
}

fn non_empty_string(value: Option<String>) -> Option<String> {
    value
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
}

fn non_empty_str(value: Option<&str>) -> Option<String> {
    value
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
}

fn resolve_updater_pubkey() -> String {
    non_empty_string(env::var("BOOMFLOW_TAURI_UPDATER_PUBKEY").ok())
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_TAURI_UPDATER_PUBKEY")))
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_TAURI_UPDATER_PUBKEY_DEFAULT")))
        .unwrap_or_default()
}

fn resolve_updater_feed_url_template() -> String {
    if let Some(explicit) = non_empty_string(env::var("BOOMFLOW_RESOURCE_OTA_FEED_URL").ok())
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_RESOURCE_OTA_FEED_URL")))
        .map(|value| value.trim_end_matches('/').to_string())
        .filter(|value| !value.is_empty())
    {
        return explicit;
    }

    // Optional private / self-hosted OTA server mode:
    // set BOOMFLOW_RESOURCE_OTA_BASE_URL (e.g. https://ota.example.com) to route updates
    // to a self-hosted Backend/ota-server instance instead of GitHub Releases.
    if let Some(base) = non_empty_string(env::var("BOOMFLOW_RESOURCE_OTA_BASE_URL").ok())
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_RESOURCE_OTA_BASE_URL")))
        .map(|value| value.trim_end_matches('/').to_string())
        .filter(|value| !value.is_empty())
    {
        let channel = resolve_updater_channel();
        return format!(
            "{base}/ota/{channel}/{{{{target}}}}/{{{{arch}}}}/{{{{current_version}}}}"
        );
    }

    // Default open-source mode: GitHub Releases static latest.json manifest.
    let repo = resolve_github_repo();
    format!("https://github.com/{repo}/releases/latest/download/latest.json")
}

fn resolve_github_repo() -> String {
    non_empty_string(env::var("BOOMFLOW_GITHUB_REPO").ok())
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_GITHUB_REPO")))
        .map(|value| value.trim_matches('/').to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_GITHUB_REPO.to_string())
}

fn normalize_release_notes(raw: Option<&str>) -> Option<String> {
    let text = raw?.replace("\r\n", "\n");
    let trimmed = text.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn extract_release_date(update: &Update) -> Option<String> {
    update
        .raw_json
        .get("pub_date")
        .or_else(|| update.raw_json.get("pubDate"))
        .and_then(|value| value.as_str())
        .and_then(|value| non_empty_str(Some(value)))
}

fn is_http_url(value: &str) -> bool {
    Url::parse(value)
        .map(|url| matches!(url.scheme(), "http" | "https"))
        .unwrap_or(false)
}

fn is_github_host(url: &Url) -> bool {
    matches!(
        url.host_str().map(|host| host.to_ascii_lowercase()).as_deref(),
        Some("github.com") | Some("www.github.com")
    )
}

fn extract_github_repo_from_url(raw: &str) -> Option<String> {
    let parsed = Url::parse(raw).ok()?;
    extract_github_repo_from_parsed_url(&parsed)
}

fn extract_github_repo_from_parsed_url(parsed: &Url) -> Option<String> {
    if !is_github_host(parsed) {
        return None;
    }
    let mut segments = parsed.path_segments()?.filter(|seg| !seg.is_empty());
    let owner = segments.next()?;
    let repo = segments.next()?.trim_end_matches(".git");
    if owner.is_empty() || repo.is_empty() {
        return None;
    }
    Some(format!("{owner}/{repo}"))
}

fn extract_github_release_from_download_url(parsed: &Url) -> Option<(String, String)> {
    if !is_github_host(parsed) {
        return None;
    }
    let segments: Vec<&str> = parsed
        .path_segments()?
        .filter(|seg| !seg.is_empty())
        .collect();
    if segments.len() >= 5
        && segments[2].eq_ignore_ascii_case("releases")
        && segments[3].eq_ignore_ascii_case("download")
    {
        let owner = segments[0];
        let repo = segments[1].trim_end_matches(".git");
        let tag = segments[4];
        if !owner.is_empty() && !repo.is_empty() && !tag.is_empty() {
            return Some((format!("{owner}/{repo}"), tag.to_string()));
        }
    }
    None
}

fn build_github_release_url(github_repo: &str, version: Option<&str>) -> String {
    let repo = github_repo.trim().trim_matches('/');
    let repo = if repo.is_empty() {
        DEFAULT_GITHUB_REPO
    } else {
        repo
    };
    if let Some(version_str) = version.and_then(|v| non_empty_str(Some(v))) {
        let tag = if version_str.starts_with('v') || version_str.starts_with('V') {
            version_str
        } else {
            format!("v{version_str}")
        };
        format!("https://github.com/{repo}/releases/tag/{tag}")
    } else {
        format!("https://github.com/{repo}/releases")
    }
}

fn resolve_update_release_url(config: &ResourceUpdateConfig, update: &Update) -> String {
    for key in ["release_url", "releaseUrl", "html_url"] {
        if let Some(url) = update
            .raw_json
            .get(key)
            .and_then(|value| value.as_str())
            .and_then(|value| non_empty_str(Some(value)))
        {
            if is_http_url(&url) {
                return url;
            }
        }
    }

    if let Some((repo, tag)) = extract_github_release_from_download_url(&update.download_url) {
        return format!("https://github.com/{repo}/releases/tag/{tag}");
    }

    let repo = extract_github_repo_from_parsed_url(&update.download_url)
        .unwrap_or_else(|| config.github_repo.clone());
    build_github_release_url(&repo, Some(&update.version))
}

fn normalize_version_core(version: &str) -> String {
    version
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_ascii_lowercase()
}

fn parse_manifest_current_release_info(
    manifest: &Value,
    github_repo: &str,
    current_version: &str,
) -> Option<(Option<String>, Option<String>, Option<String>)> {
    let manifest_version = manifest.get("version")?.as_str()?;
    if normalize_version_core(manifest_version) != normalize_version_core(current_version) {
        return None;
    }
    let notes = normalize_release_notes(manifest.get("notes").and_then(|v| v.as_str()));
    let date = manifest
        .get("pub_date")
        .or_else(|| manifest.get("pubDate"))
        .and_then(|v| v.as_str())
        .and_then(|v| non_empty_str(Some(v)));
    let explicit_url = ["release_url", "releaseUrl", "html_url"]
        .into_iter()
        .find_map(|key| {
            manifest
                .get(key)
                .and_then(|v| v.as_str())
                .and_then(|v| non_empty_str(Some(v)))
                .filter(|url| is_http_url(url))
        });
    let url = explicit_url.or_else(|| {
        Some(build_github_release_url(
            github_repo,
            Some(current_version),
        ))
    });
    if notes.is_none() && date.is_none() {
        return None;
    }
    Some((notes, date, url))
}

async fn fetch_manifest_current_release_info(
    endpoint: &str,
    github_repo: &str,
    current_version: &str,
) -> Option<(Option<String>, Option<String>, Option<String>)> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;
    let response = client.get(endpoint).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let manifest: Value = response.json().await.ok()?;
    parse_manifest_current_release_info(&manifest, github_repo, current_version)
}

fn resolve_updater_channel() -> String {
    non_empty_string(env::var("BOOMFLOW_RESOURCE_OTA_CHANNEL").ok())
        .or_else(|| non_empty_string(env::var("BOOMFLOW_TAURI_OTA_CHANNEL").ok()))
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_RESOURCE_OTA_CHANNEL")))
        .or_else(|| non_empty_str(option_env!("BOOMFLOW_TAURI_OTA_CHANNEL")))
        .unwrap_or_else(|| DEFAULT_OTA_CHANNEL.to_string())
        .trim_matches('/')
        .split_whitespace()
        .next()
        .filter(|channel| !channel.is_empty())
        .unwrap_or(DEFAULT_OTA_CHANNEL)
        .to_string()
}

fn render_endpoint(template: &str, current_version: &str) -> String {
    let target = updater_target().unwrap_or_else(|| "windows-x86_64".to_string());
    let (platform, arch) = target
        .split_once('-')
        .map(|(platform, arch)| (platform.to_string(), arch.to_string()))
        .unwrap_or_else(|| ("windows".to_string(), "x86_64".to_string()));

    template
        .replace("{{target}}", &platform)
        .replace("{target}", &platform)
        .replace("{{arch}}", &arch)
        .replace("{arch}", &arch)
        .replace("{{current_version}}", current_version)
        .replace("{current_version}", current_version)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn downloaded_temp_path(app: &AppHandle) -> PathBuf {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| env::temp_dir())
        .join("updater");
    let _ = fs::create_dir_all(&dir);
    dir.join("pending_update.bin")
}

fn cleanup_downloaded_file(path: &Option<PathBuf>) {
    if let Some(file) = path {
        let _ = fs::remove_file(file);
    }
}

#[tauri::command]
pub fn get_resource_update_status(
    app: AppHandle,
    manager: State<'_, ResourceUpdateManager>,
) -> ResourceUpdateStatus {
    manager.get_status(app)
}

#[tauri::command]
pub async fn check_for_resource_updates(
    app: AppHandle,
    manager: State<'_, ResourceUpdateManager>,
) -> CommandResult<ResourceUpdateStatus> {
    manager.check_for_updates(app).await
}

#[tauri::command]
pub async fn download_resource_update(
    app: AppHandle,
    manager: State<'_, ResourceUpdateManager>,
) -> CommandResult<ResourceUpdateStatus> {
    manager.download_update(app).await
}

#[tauri::command]
pub async fn apply_resource_update(
    app: AppHandle,
    manager: State<'_, ResourceUpdateManager>,
) -> CommandResult<ResourceUpdateStatus> {
    manager.apply_update(app).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_release_notes_and_filters_empty() {
        assert_eq!(normalize_release_notes(None), None);
        assert_eq!(normalize_release_notes(Some("   \r\n  ")), None);
        assert_eq!(
            normalize_release_notes(Some("  # v0.3.2\r\n- Fix A\r\n  ")),
            Some("# v0.3.2\n- Fix A".to_string())
        );
    }

    #[test]
    fn builds_github_release_urls_cleanly() {
        assert_eq!(
            build_github_release_url("HappyZK/BoomFlow", Some("0.3.2")),
            "https://github.com/HappyZK/BoomFlow/releases/tag/v0.3.2"
        );
        assert_eq!(
            build_github_release_url("HappyZK/BoomFlow", Some("v0.3.2")),
            "https://github.com/HappyZK/BoomFlow/releases/tag/v0.3.2"
        );
        assert_eq!(
            build_github_release_url("HappyZK/BoomFlow", None),
            "https://github.com/HappyZK/BoomFlow/releases"
        );
        assert_eq!(
            build_github_release_url("  /Org/Repo/ ", Some("1.0.0-rc.1")),
            "https://github.com/Org/Repo/releases/tag/v1.0.0-rc.1"
        );
    }

    #[test]
    fn extracts_github_repo_and_tag_from_urls() {
        assert_eq!(
            extract_github_repo_from_url(
                "https://github.com/HappyZK/BoomFlow/releases/latest/download/latest.json"
            ),
            Some("HappyZK/BoomFlow".to_string())
        );
        assert_eq!(
            extract_github_repo_from_url("https://ota.example.com/ota/stable/latest.json"),
            None
        );

        let dl = Url::parse(
            "https://github.com/HappyZK/BoomFlow/releases/download/v0.3.1/BoomFlow_0.3.1_x64-setup.exe",
        )
        .unwrap();
        assert_eq!(
            extract_github_release_from_download_url(&dl),
            Some(("HappyZK/BoomFlow".to_string(), "v0.3.1".to_string()))
        );
    }

    #[test]
    fn parses_current_release_info_from_matching_manifest_only() {
        let matching = serde_json::json!({
            "version": "0.3.2",
            "notes": "## ✨ 新增\n- OTA 日志展示",
            "pub_date": "2026-12-07T08:00:00Z"
        });
        let parsed = parse_manifest_current_release_info(&matching, "HappyZK/BoomFlow", "0.3.2")
            .expect("matching manifest should parse");
        assert_eq!(parsed.0.as_deref(), Some("## ✨ 新增\n- OTA 日志展示"));
        assert_eq!(parsed.1.as_deref(), Some("2026-12-07T08:00:00Z"));
        assert_eq!(
            parsed.2.as_deref(),
            Some("https://github.com/HappyZK/BoomFlow/releases/tag/v0.3.2")
        );

        let mismatched = serde_json::json!({
            "version": "0.3.1",
            "notes": "older release"
        });
        assert!(
            parse_manifest_current_release_info(&mismatched, "HappyZK/BoomFlow", "0.3.2").is_none()
        );
    }
}
