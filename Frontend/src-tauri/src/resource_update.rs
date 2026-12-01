use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};

use reqwest::Url;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{target as updater_target, Update, UpdaterExt};

use crate::{
    error::{CommandError, CommandResult},
    models::ResourceUpdateStatus,
};

const DEFAULT_GITHUB_REPO: &str = "HappyZK/BoomFlow";
const DEFAULT_OTA_CHANNEL: &str = "stable";

#[derive(Clone)]
pub struct ResourceUpdateManager {
    inner: Arc<Mutex<ResourceUpdateRuntime>>,
}

#[derive(Clone)]
struct ResourceUpdateConfig {
    enabled: bool,
    feed_url_template: String,
    manifest_url: String,
    app_version: String,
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
                    let Some(available_version) = runtime
                        .available_update
                        .as_ref()
                        .map(|update| update.version.clone())
                    else {
                        return Ok(runtime.status.clone());
                    };
                    runtime.running_action = Some("download");
                    runtime.status = build_status_snapshot(
                        &runtime.config,
                        ResourceUpdateFields {
                            phase: "downloading",
                            message: format!("Downloading update {}.", available_version),
                            reason: "downloading".to_string(),
                            available_version: Some(available_version),
                            pending_version: None,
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
                let mut runtime = match self.lock_runtime() {
                    Ok(runtime) => runtime,
                    Err(_) => return,
                };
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
                runtime.status = build_status_snapshot(
                    &runtime.config,
                    ResourceUpdateFields {
                        phase: "downloaded",
                        message: format!("Update {} is ready to apply.", update.version),
                        reason: "downloaded".to_string(),
                        available_version: Some(update.version.clone()),
                        pending_version: Some(update.version.clone()),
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
        Self {
            enabled: !pubkey.is_empty(),
            feed_url_template,
            manifest_url,
            app_version: app_version.to_string(),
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
    let config = ResourceUpdateConfig {
        enabled: false,
        feed_url_template: resolve_updater_feed_url_template(),
        manifest_url: render_endpoint(
            &resolve_updater_feed_url_template(),
            env!("CARGO_PKG_VERSION"),
        ),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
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
