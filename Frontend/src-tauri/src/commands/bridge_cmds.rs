//! Bridge status, target selection, deployment install, ping, and environment diagnostics commands.

use serde_json::json;
use tauri::{AppHandle, Manager};

use crate::{
    bridge,
    bridge_events::BridgeEventHub,
    error::CommandResult,
    install,
    models::{
        AutoDetectPayload, BridgeCommandResult, BridgeStatus, CaptureBridgeStatus, DiagnoseCheck,
        DiagnoseResult, InstallResult, SelectAllegroBridgePortPayload, SelectCaptureDesignPayload,
    },
    session_scope::SessionScopeManager,
    settings, system,
    util::run_blocking_command,
};

#[tauri::command]
pub async fn diagnose(app: AppHandle) -> DiagnoseResult {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = settings::read_settings(&app);
        bridge::emit_log(&app, format!("[build] tauri-{}", app.package_info().version));

        let boomflow_main = bridge::get_boomflow_main_path(&app).unwrap_or_default();
        let capture_bridge = bridge::get_boomflow_capture_bridge_path(&app).unwrap_or_default();

        let allegro_ok = settings.allegro_exe.to_lowercase().ends_with(".exe")
            && system::is_existing_file(&settings.allegro_exe);
        let suggested_allegro = system::discover_allegro_executables(&AutoDetectPayload {
            preferred_path: Some(settings.allegro_exe.clone()),
            timeout_ms: None,
        });

        let capture_ok = settings.capture_exe.to_lowercase().ends_with(".exe")
            && system::is_existing_file(&settings.capture_exe);
        let suggested_capture = system::discover_capture_executables(&AutoDetectPayload {
            preferred_path: Some(settings.capture_exe.clone()),
            timeout_ms: None,
        });

        let (allegro_bridge_ok, allegro_bridge_msg) =
            install::check_allegro_bridge_configured(&settings.allegro_exe, &boomflow_main);
        let (capture_bridge_ok, capture_bridge_msg) =
            install::check_capture_bridge_configured(&settings.capture_exe, &capture_bridge);

        let checks = vec![
            DiagnoseCheck {
                key: "allegroExe".to_string(),
                ok: allegro_ok,
                message: if allegro_ok {
                    format!("Allegro executable found: {}", settings.allegro_exe)
                } else if suggested_allegro.found {
                    format!(
                        "Allegro executable path is invalid or empty. Suggested: {}",
                        suggested_allegro.path
                    )
                } else {
                    "Allegro executable path is empty.".to_string()
                },
            },
            DiagnoseCheck {
                key: "boomflowMainIl".to_string(),
                ok: allegro_bridge_ok,
                message: allegro_bridge_msg,
            },
            DiagnoseCheck {
                key: "captureExe".to_string(),
                ok: capture_ok,
                message: if capture_ok {
                    format!("Capture executable found: {}", settings.capture_exe)
                } else if suggested_capture.found {
                    format!(
                        "Capture executable path is invalid or empty. Suggested: {}",
                        suggested_capture.path
                    )
                } else {
                    "Capture executable path is empty.".to_string()
                },
            },
            DiagnoseCheck {
                key: "captureBridgeTcl".to_string(),
                ok: capture_bridge_ok,
                message: capture_bridge_msg,
            },
        ];

        DiagnoseResult {
            ok: checks.iter().all(|item| item.ok),
            checks,
        }
    })
    .await
    .unwrap_or_else(|_| DiagnoseResult {
        ok: false,
        checks: Vec::new(),
    })
}

#[tauri::command]
pub async fn get_bridge_status(app: AppHandle) -> BridgeStatus {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = settings::read_settings(&app);
        let status = bridge::get_bridge_status(&settings);
        let hub_port = status
            .selected_port
            .or_else(|| status.sessions.first().map(|s| s.port));
        app.state::<BridgeEventHub>().set_allegro_port(hub_port);
        status
    })
    .await
    .unwrap_or_else(|_| BridgeStatus {
        bridge_ready: false,
        allegro_running: false,
        mode: "unknown".to_string(),
        sessions: Vec::new(),
        selected_port: None,
    })
}

#[tauri::command]
pub async fn get_capture_bridge_status(app: AppHandle) -> CaptureBridgeStatus {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = settings::read_settings(&app);
        bridge::get_capture_bridge_status(&settings)
    })
    .await
    .unwrap_or_else(|_| CaptureBridgeStatus {
        bridge_ready: false,
        capture_running: false,
        mode: "unknown".to_string(),
        busy: false,
        designs: Vec::new(),
        selected_design: None,
    })
}

#[tauri::command]
pub async fn set_allegro_bridge_target_port(
    app: AppHandle,
    payload: SelectAllegroBridgePortPayload,
) -> CommandResult<BridgeStatus> {
    run_blocking_command(move || {
        let settings = settings::read_settings(&app);
        let status = bridge::set_allegro_target_port(&settings, payload.port)?;
        let _ = app.state::<SessionScopeManager>().dispose_prefix("allegro:");
        let hub_port = status
            .selected_port
            .or_else(|| status.sessions.first().map(|s| s.port));
        app.state::<BridgeEventHub>().set_allegro_port(hub_port);
        Ok(status)
    })
    .await
}

#[tauri::command]
pub async fn set_capture_active_design(
    app: AppHandle,
    payload: SelectCaptureDesignPayload,
) -> CommandResult<CaptureBridgeStatus> {
    run_blocking_command(move || {
        let settings = settings::read_settings(&app);
        bridge::set_capture_active_design(&settings, payload.path)
    })
    .await
}

#[tauri::command]
pub async fn capture_ping(app: AppHandle) -> CommandResult<BridgeCommandResult> {
    run_blocking_command(move || bridge::capture_command(&app, "ping", json!({}), 45_000)).await
}

#[tauri::command]
pub async fn run_install(app: AppHandle) -> CommandResult<InstallResult> {
    run_blocking_command(move || install::run_install(&app)).await
}
