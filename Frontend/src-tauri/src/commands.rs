use std::{
    fs,
    path::Path,
    sync::{
        atomic::{AtomicU64, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use regex::Regex;
use serde_json::{json, Value};
use tauri::{window::Color, AppHandle, WebviewWindow, Window};

use crate::{
    ai_recognizer, bridge, edif,
    error::{CommandError, CommandResult},
    external_search, footprint, install, lcsc,
    models::{
        AutoDetectPayload, CadenceEnvStatus, CaptureBridgeStatus, DiagnoseCheck, DiagnoseResult,
        InstallResult, SaveTempSilkBmpResult, SelectAllegroBridgePortPayload,
        SelectCaptureDesignPayload, SettingsPatch, SettingsState, SwitchCadenceVersionPayload,
        SystemFontFamiliesResult, WindowState,
    },
    settings, system,
};

const MAX_TEMP_BMP_BYTES: usize = 20 * 1024 * 1024;

async fn run_blocking_command<T, F>(task: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CommandResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| {
            CommandError::new(
                "COMMAND_TASK_JOIN_FAILED",
                "Blocking command task failed.",
                error.to_string(),
            )
        })?
}

fn string_field(payload: &Value, key: &str, default: &str) -> String {
    payload
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or(default)
        .trim()
        .to_string()
}

fn number_field(payload: &Value, key: &str, default: f64) -> f64 {
    payload.get(key).and_then(Value::as_f64).unwrap_or(default)
}

fn bool_field(payload: &Value, key: &str, default: bool) -> bool {
    payload.get(key).and_then(Value::as_bool).unwrap_or(default)
}

fn parse_skill_json_result(result: &crate::models::BridgeCommandResult) -> Result<Value, String> {
    let Some(raw) = result.result.as_ref() else {
        return Err("Allegro returned an empty result.".to_string());
    };
    if bridge::is_skill_nil_like(raw) {
        return Err("Allegro returned nil.".to_string());
    }
    if raw.is_object() {
        return Ok(raw.clone());
    }
    let normalized = bridge::normalize_skill_result_text(raw);
    if let Ok(parsed) = serde_json::from_str::<Value>(&normalized) {
        if parsed.is_object() {
            return Ok(parsed);
        }
    }
    if let Some(raw_str) = raw.as_str() {
        if let Ok(parsed) = serde_json::from_str::<Value>(raw_str.trim()) {
            if parsed.is_object() {
                return Ok(parsed);
            }
        }
    }
    Err(format!("Unexpected Allegro response: {}", normalized))
}

fn validate_bmp_bytes(bytes: &[u8]) -> CommandResult<()> {
    if bytes.len() < 62 {
        return Err(CommandError::new(
            "BMP_BYTES_INVALID",
            "Invalid BMP byte array.",
            String::new(),
        ));
    }
    if bytes.len() > MAX_TEMP_BMP_BYTES {
        return Err(CommandError::new(
            "BMP_BYTES_TOO_LARGE",
            "Temporary BMP is too large.",
            format!("Max allowed size: {} bytes", MAX_TEMP_BMP_BYTES),
        ));
    }
    if bytes[0] != 0x42 || bytes[1] != 0x4d {
        return Err(CommandError::new(
            "BMP_HEADER_INVALID",
            "Temporary BMP header is invalid.",
            String::new(),
        ));
    }
    let header_size = u32::from_le_bytes([bytes[2], bytes[3], bytes[4], bytes[5]]) as usize;
    if header_size > bytes.len() {
        return Err(CommandError::new(
            "BMP_HEADER_INVALID",
            "Temporary BMP file size header is invalid.",
            format!(
                "Header size: {}, payload size: {}",
                header_size,
                bytes.len()
            ),
        ));
    }
    Ok(())
}

fn unsupported_capture_bom() -> Value {
    json!({
      "designName": "",
      "totalParts": 0,
      "items": [],
      "message": "Capture bridge returned an empty BOM result."
    })
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> SettingsState {
    settings::read_settings(&app)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, patch: SettingsPatch) -> CommandResult<SettingsState> {
    settings::save_settings(&app, patch)
}

#[tauri::command]
pub async fn auto_detect_allegro(
    payload: Option<AutoDetectPayload>,
) -> crate::models::AutoDetectResult {
    let payload = payload.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || system::discover_allegro_executables(&payload))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn auto_detect_capture(
    payload: Option<AutoDetectPayload>,
) -> crate::models::AutoDetectResult {
    let payload = payload.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || system::discover_capture_executables(&payload))
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn get_system_font_families() -> SystemFontFamiliesResult {
    tauri::async_runtime::spawn_blocking(|| SystemFontFamiliesResult {
        fonts: system::query_system_font_families(),
    })
    .await
    .unwrap_or_else(|_| SystemFontFamiliesResult { fonts: Vec::new() })
}

#[tauri::command]
pub fn get_window_state(window: Window) -> CommandResult<WindowState> {
    Ok(WindowState {
        always_on_top: window.is_always_on_top().map_err(|error| {
            CommandError::new(
                "WINDOW_STATE_FAILED",
                "Failed to read window state.",
                error.to_string(),
            )
        })?,
    })
}

#[tauri::command]
pub fn set_always_on_top(window: Window, value: bool) -> CommandResult<WindowState> {
    window.set_always_on_top(value).map_err(|error| {
        CommandError::new(
            "WINDOW_TOPMOST_FAILED",
            "Failed to update window topmost state.",
            error.to_string(),
        )
    })?;
    get_window_state(window)
}

#[tauri::command]
pub fn minimize_window(window: Window) -> CommandResult<()> {
    window.minimize().map_err(|error| {
        CommandError::new(
            "WINDOW_MINIMIZE_FAILED",
            "Failed to minimize the window.",
            error.to_string(),
        )
    })
}

#[tauri::command]
pub fn close_window(window: Window) -> CommandResult<()> {
    window.close().map_err(|error| {
        CommandError::new(
            "WINDOW_CLOSE_FAILED",
            "Failed to close the window.",
            error.to_string(),
        )
    })
}

#[tauri::command]
pub fn set_window_zoom(window: WebviewWindow, value: f64) -> CommandResult<()> {
    let clamped = if value.is_finite() {
        value.clamp(0.5, 2.0)
    } else {
        1.0
    };
    window.set_zoom(clamped).map_err(|error| {
        CommandError::new(
            "WINDOW_ZOOM_FAILED",
            "Failed to update window zoom level.",
            error.to_string(),
        )
    })
}

#[derive(Debug, Clone, Copy)]
struct WindowExpandAnchor {
    narrow_x: i32,
    expanded_x: i32,
}

static WINDOW_RESIZE_SEQ: AtomicU64 = AtomicU64::new(0);
static WINDOW_EXPAND_ANCHOR: LazyLock<Mutex<Option<WindowExpandAnchor>>> =
    LazyLock::new(|| Mutex::new(None));

fn parse_hex_background_color(hex_str: &str) -> Option<Color> {
    let raw = hex_str.trim().trim_start_matches('#');
    match raw.len() {
        6 => {
            let r = u8::from_str_radix(&raw[0..2], 16).ok()?;
            let g = u8::from_str_radix(&raw[2..4], 16).ok()?;
            let b = u8::from_str_radix(&raw[4..6], 16).ok()?;
            Some(Color(r, g, b, 255))
        }
        3 => {
            let r = u8::from_str_radix(&raw[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&raw[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&raw[2..3], 16).ok()? * 17;
            Some(Color(r, g, b, 255))
        }
        _ => None,
    }
}

#[cfg(windows)]
fn apply_window_bounds_atomic(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    use std::ffi::c_void;

    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_NOOWNERZORDER: u32 = 0x0200;

    extern "system" {
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    if let Ok(hwnd) = window.hwnd() {
        let ok = unsafe {
            SetWindowPos(
                hwnd.0 as *mut c_void,
                std::ptr::null_mut(),
                x,
                y,
                w.max(1),
                h.max(1),
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            )
        };
        if ok != 0 {
            return;
        }
    }
    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(x, y)));
    let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
        w.max(1) as u32,
        h.max(1) as u32,
    )));
}

#[cfg(not(windows))]
fn apply_window_bounds_atomic(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(x, y)));
    let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
        w.max(1) as u32,
        h.max(1) as u32,
    )));
}

#[cfg(windows)]
fn wait_next_vsync() {
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmFlush() -> i32;
    }
    let before = Instant::now();
    let hr = unsafe { DwmFlush() };
    if hr != 0 || before.elapsed() < Duration::from_millis(2) {
        std::thread::sleep(Duration::from_millis(8));
    }
}

#[cfg(not(windows))]
fn wait_next_vsync() {
    std::thread::sleep(Duration::from_millis(12));
}

fn apply_window_bounds_on_main_sync(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    let win = window.clone();
    if window
        .run_on_main_thread(move || {
            apply_window_bounds_atomic(&win, x, y, w, h);
            let _ = tx.send(());
        })
        .is_ok()
    {
        let _ = rx.recv_timeout(Duration::from_millis(250));
    }
}

const COMPACT_WINDOW_WIDTH: f64 = 400.0;

#[tauri::command]
pub async fn set_window_size(window: WebviewWindow, payload: Value) -> CommandResult<()> {
    let width_logical = number_field(&payload, "width", COMPACT_WINDOW_WIDTH)
        .clamp(COMPACT_WINDOW_WIDTH, 1600.0);
    let animate = bool_field(&payload, "animate", true);
    let duration_ms = (number_field(&payload, "durationMs", 180.0).clamp(0.0, 450.0)) as u64;
    let bg_color = payload
        .get("backgroundHex")
        .and_then(Value::as_str)
        .and_then(parse_hex_background_color);
    let explicit_height = payload.get("height").and_then(Value::as_f64);

    let my_seq = WINDOW_RESIZE_SEQ.fetch_add(1, Ordering::SeqCst) + 1;

    run_blocking_command(move || {
        if let Some(color) = bg_color {
            let win = window.clone();
            let _ = window.run_on_main_thread(move || {
                let _ = win.set_background_color(Some(color));
            });
        }

        let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
        let inner = window.inner_size().unwrap_or_else(|_| {
            tauri::PhysicalSize::new(
                (COMPACT_WINDOW_WIDTH * scale).round() as u32,
                (1000.0 * scale).round() as u32,
            )
        });
        let outer = window.outer_size().unwrap_or(inner);
        let pos = window
            .outer_position()
            .unwrap_or_else(|_| tauri::PhysicalPosition::new(0, 0));

        let frame_dw = (outer.width as i32) - (inner.width as i32);
        let frame_dh = (outer.height as i32) - (inner.height as i32);
        let current_height_logical = (inner.height as f64) / scale;
        let height_logical = explicit_height
            .unwrap_or(current_height_logical)
            .clamp(640.0, 1400.0);

        let start_x = pos.x;
        let start_y = pos.y;
        let start_w = outer.width as i32;
        let start_h = outer.height as i32;

        let mut target_w = (width_logical * scale).round() as i32 + frame_dw;
        let mut target_h = (height_logical * scale).round() as i32 + frame_dh;

        let work_rect = window
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| {
                let wa = m.work_area();
                (
                    wa.position.x,
                    wa.position.y,
                    wa.size.width as i32,
                    wa.size.height as i32,
                )
            });

        let target_x = if let Some((wx, _wy, ww, wh)) = work_rect {
            let work_right = wx + ww;
            target_w = target_w.min(ww.max(1));
            target_h = target_h.min(wh.max(1));
            let max_x = (work_right - target_w).max(wx);
            let center_in_right_half = (start_x + start_w / 2) > (wx + ww / 2);

            let delta_threshold = (40.0 * scale) as i32;
            let anchor_tol = (48.0 * scale) as i32;

            if target_w > start_w + delta_threshold {
                let desired_x = if center_in_right_half {
                    (start_x + start_w - target_w).clamp(wx, max_x)
                } else {
                    start_x.clamp(wx, max_x)
                };
                if let Ok(mut anchor) = WINDOW_EXPAND_ANCHOR.lock() {
                    *anchor = Some(WindowExpandAnchor {
                        narrow_x: start_x,
                        expanded_x: desired_x,
                    });
                }
                desired_x
            } else if target_w + delta_threshold < start_w {
                let restored = WINDOW_EXPAND_ANCHOR.lock().ok().and_then(|mut guard| {
                    let a = guard.take()?;
                    if (start_x - a.expanded_x).abs() <= anchor_tol {
                        Some(a.narrow_x.clamp(wx, max_x))
                    } else {
                        None
                    }
                });
                restored.unwrap_or_else(|| {
                    if center_in_right_half {
                        (start_x + start_w - target_w).clamp(wx, max_x)
                    } else {
                        start_x.clamp(wx, max_x)
                    }
                })
            } else {
                start_x.clamp(wx, max_x)
            }
        } else {
            start_x
        };

        if start_x == target_x && start_w == target_w && start_h == target_h {
            return Ok(());
        }

        if !animate || duration_ms == 0 {
            if WINDOW_RESIZE_SEQ.load(Ordering::SeqCst) == my_seq {
                apply_window_bounds_on_main_sync(&window, target_x, start_y, target_w, target_h);
            }
            return Ok(());
        }

        let total = Duration::from_millis(duration_ms);
        let started = Instant::now();
        let mut last_applied = (start_x, start_w, start_h);

        loop {
            if WINDOW_RESIZE_SEQ.load(Ordering::SeqCst) != my_seq {
                return Ok(());
            }
            let t = (started.elapsed().as_secs_f64() / total.as_secs_f64()).min(1.0);
            // Smooth cubic ease-out: immediate motion on first VBlank, gentle landing at target width.
            let eased = 1.0 - (1.0 - t).powi(3);
            let cur_x = if t >= 1.0 {
                target_x
            } else {
                start_x + (((target_x - start_x) as f64) * eased).round() as i32
            };
            let cur_w = if t >= 1.0 {
                target_w
            } else {
                start_w + (((target_w - start_w) as f64) * eased).round() as i32
            };
            let cur_h = if t >= 1.0 {
                target_h
            } else {
                start_h + (((target_h - start_h) as f64) * eased).round() as i32
            };

            if (cur_x, cur_w, cur_h) != last_applied || t >= 1.0 {
                apply_window_bounds_on_main_sync(&window, cur_x, start_y, cur_w, cur_h);
                last_applied = (cur_x, cur_w, cur_h);
            }
            if t >= 1.0 {
                break;
            }
            wait_next_vsync();
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn save_temp_silk_bmp(
    app: AppHandle,
    payload: Value,
) -> CommandResult<SaveTempSilkBmpResult> {
    run_blocking_command(move || {
        let bytes = payload
            .get("bytes")
            .and_then(Value::as_array)
            .ok_or_else(|| {
                CommandError::new(
                    "BMP_BYTES_INVALID",
                    "Invalid BMP byte array.",
                    String::new(),
                )
            })?;

        let mut normalized = Vec::with_capacity(bytes.len());
        for (index, item) in bytes.iter().enumerate() {
            let Some(value) = item.as_u64() else {
                return Err(CommandError::new(
                    "BMP_BYTES_INVALID",
                    "BMP data contains invalid byte values.",
                    format!("Index: {}", index),
                ));
            };
            if value > 255 {
                return Err(CommandError::new(
                    "BMP_BYTES_INVALID",
                    "BMP data contains invalid byte values.",
                    format!("Index: {}", index),
                ));
            }
            normalized.push(value as u8);
        }

        validate_bmp_bytes(&normalized)?;
        let dir = bridge::save_temp_bmp_path(&app)?;
        fs::create_dir_all(&dir).map_err(|error| {
            CommandError::new(
                "SAVE_TEMP_SILK_BMP_FAILED",
                "Failed to create temporary BMP directory.",
                error.to_string(),
            )
        })?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let file_path = dir.join(format!("silk_{}_{}.bmp", now, std::process::id()));
        fs::write(&file_path, normalized).map_err(|error| {
            CommandError::new(
                "SAVE_TEMP_SILK_BMP_FAILED",
                "Failed to write temporary BMP file.",
                error.to_string(),
            )
        })?;
        Ok(SaveTempSilkBmpResult {
            path: file_path.to_string_lossy().to_string(),
        })
    })
    .await
}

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
pub async fn get_bridge_status(app: AppHandle) -> crate::models::BridgeStatus {
    tauri::async_runtime::spawn_blocking(move || {
        let settings = settings::read_settings(&app);
        bridge::get_bridge_status(&settings)
    })
    .await
    .unwrap_or_else(|_| crate::models::BridgeStatus {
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
) -> CommandResult<crate::models::BridgeStatus> {
    run_blocking_command(move || {
        let settings = settings::read_settings(&app);
        bridge::set_allegro_target_port(&settings, payload.port)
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
pub async fn capture_ping(app: AppHandle) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || bridge::capture_command(&app, "ping", json!({}), 45_000)).await
}

#[tauri::command]
pub async fn get_capture_bom_data(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::capture_command_with_selected_design(
            &app,
            "getBomData",
            payload,
            300_000,
        )?;
        Ok(result.result.unwrap_or_else(unsupported_capture_bom))
    })
    .await
}

#[tauri::command]
pub async fn annotate_capture_parts(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let action = string_field(&payload, "action", "toggle").to_lowercase();
        let normalized_action = match action.as_str() {
            "mark" => "mark",
            "clear" => "clear",
            _ => "toggle",
        };
        let value_prefix = payload
            .get("valuePrefix")
            .and_then(Value::as_str)
            .unwrap_or("NC/")
            .to_string();
        let grey_part = payload.get("greyPart").and_then(Value::as_bool).unwrap_or(true);

        let result = bridge::capture_command(
            &app,
            "annotateSelectedParts",
            json!({
              "marker": "nc",
              "action": normalized_action,
              "valuePrefix": if value_prefix.is_empty() { "NC/".to_string() } else { value_prefix },
              "greyPart": grey_part
            }),
            300_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "processedCount": 0,
              "successCount": 0,
              "failedCount": 0,
              "markedCount": 0,
              "clearedCount": 0,
              "items": [],
              "failures": [],
              "message": "Capture bridge returned an empty annotation result."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn inspect_capture_selected_parts(
    app: AppHandle,
    payload: Option<Value>,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let payload = payload.unwrap_or_else(|| json!({}));
        let nc_prefix = payload
            .get("ncPrefix")
            .and_then(Value::as_str)
            .unwrap_or("NC/")
            .to_string();

        let result = bridge::capture_command(
            &app,
            "inspectSelectedParts",
            json!({
              "ncPrefix": if nc_prefix.is_empty() { "NC/".to_string() } else { nc_prefix }
            }),
            30_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "selectedCount": 0,
              "items": [],
              "message": "No selected part instances found."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn capture_reannotate(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        let items = payload
            .get("items")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if items.is_empty() {
            return Err(CommandError::new(
                "REANNOTATE_EMPTY",
                "No items to reannotate.",
                String::new(),
            ));
        }
        bridge::capture_command(&app, "reannotate", json!({ "items": items }), 300_000)
    })
    .await
}

#[tauri::command]
pub async fn create_capture_offpage(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let direction = string_field(&payload, "direction", "input").to_lowercase();
        let normalized_direction = match direction.as_str() {
            "output" => "output",
            "bidirectional" => "bidirectional",
            _ => "input",
        };
        let mode = string_field(&payload, "mode", "offpage").to_lowercase();
        let normalized_mode = if mode == "wire-net" { "wire-net" } else { "offpage" };
        let expand_part_pins = payload
            .get("expandPartPins")
            .and_then(Value::as_bool)
            .unwrap_or(normalized_mode == "wire-net");
        let wire_length_doc = payload
            .get("wireLengthDoc")
            .and_then(Value::as_i64)
            .filter(|v| *v >= 0 && *v <= 500)
            .unwrap_or(0);

        let result = bridge::capture_command(
            &app,
            "createOffpage",
            json!({
              "direction": normalized_direction,
              "mode": normalized_mode,
              "expandPartPins": expand_part_pins,
              "wireLengthDoc": wire_length_doc
            }),
            300_000,
        )?;

        Ok(result.result.unwrap_or_else(|| {
            json!({
              "placedCount": 0,
              "createdCount": 0,
              "replacedCount": 0,
              "failedCount": 0,
              "items": [],
              "failures": [],
              "message": "No connectors were created. Check that objects are selected in Capture."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn inspect_capture_offpage_selection(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::capture_command(&app, "inspectOffpageSelection", json!({}), 30_000)?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "activePageName": "",
              "selectedCount": 0,
              "summary": { "offpage": 0, "wire": 0, "pin": 0, "port": 0, "part": 0 },
              "items": []
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn flip_capture_offpage_direction(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::capture_command(&app, "flipOffpageDirection", json!({}), 120_000)?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "placedCount": 0,
              "createdCount": 0,
              "replacedCount": 0,
              "skippedCount": 0,
              "failedCount": 0,
              "items": [],
              "failures": [],
              "message": "No off-page connectors selected to flip."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn realign_capture_offpage_names(
    app: AppHandle,
    payload: Option<Value>,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let payload = payload.unwrap_or_else(|| json!({}));
        let scope = string_field(&payload, "scope", "selection").to_lowercase();
        let normalized_scope = if scope == "page" { "page" } else { "selection" };
        let fallback_to_page = payload
            .get("fallbackToPage")
            .and_then(Value::as_bool)
            .unwrap_or(true);
        let result = bridge::capture_command(
            &app,
            "realignOffpageNames",
            json!({
              "scope": normalized_scope,
              "fallbackToPage": fallback_to_page
            }),
            60_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "alignedCount": 0,
              "skippedCount": 0,
              "scope": normalized_scope,
              "message": "No off-page labels aligned."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn audit_capture_offpage(
    app: AppHandle,
    payload: Option<Value>,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let payload = payload.unwrap_or_else(|| json!({}));
        let scope = string_field(&payload, "scope", "page").to_lowercase();
        let normalized_scope = if scope == "design" { "design" } else { "page" };
        let result = bridge::capture_command(
            &app,
            "auditOffpage",
            json!({ "scope": normalized_scope }),
            180_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "scope": normalized_scope,
              "designName": "",
              "rootSchematicName": "",
              "activePageName": "",
              "scannedPageCount": 0,
              "totalOffpages": 0,
              "connectedCount": 0,
              "missingItems": [],
              "orphanItems": [],
              "message": "No audit data returned."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn apply_capture_offpage_missing(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let direction = string_field(&payload, "direction", "input").to_lowercase();
        let normalized_direction = match direction.as_str() {
            "output" => "output",
            "bidirectional" => "bidirectional",
            _ => "input",
        };
        let scope = string_field(&payload, "scope", "page").to_lowercase();
        let normalized_scope = if scope == "design" { "design" } else { "page" };
        let connector_side = if normalized_direction == "input" {
            "left"
        } else {
            "right"
        };
        let selected_items = payload
            .get("selectedItems")
            .cloned()
            .unwrap_or_else(|| json!([]));

        let result = bridge::capture_command(
            &app,
            "applyOffpage",
            json!({
              "mode": "smart",
              "scope": normalized_scope,
              "direction": normalized_direction,
              "connectorSide": connector_side,
              "selectedItems": selected_items
            }),
            300_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "placedCount": 0,
              "skippedCount": 0,
              "failedCount": 0,
              "failures": [],
              "message": "No missing off-page items applied."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn select_capture_offpage_by_net(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let net_name = string_field(&payload, "netName", "");
        let page_name = string_field(&payload, "pageName", "");
        let schematic_name = string_field(&payload, "schematicName", "");
        let raw_page_name = string_field(&payload, "rawPageName", "");
        let result = bridge::capture_command(
            &app,
            "selectOffpageByNet",
            json!({
              "netName": net_name,
              "pageName": page_name,
              "schematicName": schematic_name,
              "rawPageName": raw_page_name
            }),
            30_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "selectedCount": 0,
              "netName": net_name,
              "message": "No matching off-page connector found."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn get_capture_property_manager_data(
    app: AppHandle,
    payload: Option<Value>,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let raw = payload.unwrap_or_else(|| json!({}));
        let scope = match string_field(&raw, "scope", "design").to_lowercase().as_str() {
            "page" => "page",
            "selection" => "selection",
            _ => "design",
        };
        let result = bridge::capture_command(
            &app,
            "getPropertyManagerData",
            json!({ "scope": scope }),
            120_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "scope": scope,
              "designName": "",
              "rootSchematicName": "",
              "activePageName": "",
              "pages": [],
              "propertyColumns": [],
              "readOnlyColumns": [],
              "totalCount": 0,
              "items": []
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn locate_capture_part(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let object_id = string_field(&payload, "objectId", "");
        let refdes = string_field(&payload, "refdes", "");
        let page_name = string_field(&payload, "pageName", "");
        let schematic_name = string_field(&payload, "schematicName", "");
        let raw_page_name = string_field(&payload, "rawPageName", "");
        let zoom = payload.get("zoom").and_then(Value::as_bool).unwrap_or(true);
        let zoom_out_steps = payload
            .get("zoomOutSteps")
            .and_then(Value::as_i64)
            .unwrap_or(1)
            .clamp(0, 4);
        if object_id.is_empty() && refdes.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "objectId or refdes is required to locate a part.",
                String::new(),
            ));
        }
        let result = bridge::capture_command(
            &app,
            "locateCapturePart",
            json!({
              "objectId": object_id,
              "refdes": refdes,
              "pageName": page_name,
              "schematicName": schematic_name,
              "rawPageName": raw_page_name,
              "zoom": zoom,
              "zoomOutSteps": zoom_out_steps
            }),
            30_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "located": false,
              "objectId": object_id,
              "refdes": refdes,
              "pageName": page_name,
              "pageSwitched": false,
              "zoomed": false,
              "selectedCount": 0,
              "message": "Target part not found."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn update_capture_part_properties(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let prop_name = string_field(&payload, "propName", "");
        let prop_value = payload
            .get("propValue")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let targets = payload
            .get("targets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if prop_name.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Property name is required.",
                String::new(),
            ));
        }
        if targets.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "At least one target part is required.",
                String::new(),
            ));
        }
        let result = bridge::capture_command(
            &app,
            "updatePartProperties",
            json!({
              "propName": prop_name,
              "propValue": prop_value,
              "targets": targets
            }),
            60_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "propName": prop_name,
              "propValue": prop_value,
              "updatedCount": 0,
              "failedCount": 0,
              "updatedIds": [],
              "failures": []
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn delete_capture_part_property(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let prop_name = string_field(&payload, "propName", "");
        let targets = payload
            .get("targets")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if prop_name.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Property name is required.",
                String::new(),
            ));
        }
        if targets.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "At least one target part is required.",
                String::new(),
            ));
        }
        let result = bridge::capture_command(
            &app,
            "deletePartProperty",
            json!({
              "propName": prop_name,
              "targets": targets
            }),
            60_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "propName": prop_name,
              "deletedCount": 0,
              "failedCount": 0,
              "deletedIds": [],
              "failures": []
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn batch_apply_capture_property_edits(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let edits = payload
            .get("edits")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        if edits.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "At least one property edit is required.",
                String::new(),
            ));
        }
        let result = bridge::capture_command(
            &app,
            "batchApplyPropertyEdits",
            json!({ "edits": edits }),
            120_000,
        )?;
        Ok(result.result.unwrap_or_else(|| {
            json!({
              "appliedCount": 0,
              "failedCount": 0,
              "appliedEdits": [],
              "failures": []
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn run_install(app: AppHandle) -> CommandResult<InstallResult> {
    run_blocking_command(move || install::run_install(&app)).await
}

#[tauri::command]
pub async fn auto_via(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        let net_name = string_field(&payload, "netName", "GND");
        let via_type = string_field(&payload, "viaType", "");
        let spacing_mils = number_field(&payload, "spacingMils", 50.0);
        let grid_mils = number_field(&payload, "gridMils", 100.0);
        let layers = string_field(&payload, "layers", "");
        if spacing_mils <= 0.0 {
            return Err(CommandError::new(
                "AUTO_VIA_SPACING_INVALID",
                "Via spacing must be greater than 0.",
                String::new(),
            ));
        }
        if grid_mils <= 0.0 {
            return Err(CommandError::new(
                "AUTO_VIA_GRID_INVALID",
                "Grid size must be greater than 0.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_AutoVia_Run",
            vec![
                Value::String(net_name),
                Value::String(via_type),
                json!(spacing_mils),
                json!(grid_mils),
                Value::String(layers),
            ],
            Some("auto_via"),
            false,
            120_000,
        )?;

        if result
            .result
            .as_ref()
            .map(bridge::is_skill_nil_like)
            .unwrap_or(false)
        {
            return Err(CommandError::new(
                "AUTO_VIA_RESULT_INVALID",
                "Auto via execution failed in Allegro.",
                String::new(),
            ));
        }
        let result_text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        if result_text.to_uppercase().starts_with("AUTO_VIA_FAILED:") {
            return Err(CommandError::new(
                "AUTO_VIA_RESULT_INVALID",
                "Auto via execution failed in Allegro.",
                result_text["AUTO_VIA_FAILED:".len()..].trim().to_string(),
            ));
        }
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn diff_via_keepout_get_context(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_DiffViaKeepout_GetContext",
            vec![],
            Some("diff_via_keepout"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "DIFF_VIA_KEEPOUT_CONTEXT_INVALID",
                "Failed to read differential via context from Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to read board context in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_CONTEXT_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn diff_via_keepout_start_pick(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let expand_val = number_field(&payload, "expandValue", 6.0);
        let unit_raw = string_field(&payload, "unit", "mil");
        let unit = if unit_raw.eq_ignore_ascii_case("mm") {
            "mm"
        } else {
            "mil"
        };
        let layers = payload
            .get("layers")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(",")
            })
            .unwrap_or_else(|| string_field(&payload, "layers", "ALL"));
        let allow_vias = bool_field(&payload, "allowVias", true);
        let allow_routes = bool_field(&payload, "allowRoutes", true);
        let auto_update_shape = bool_field(&payload, "autoUpdateShape", true);

        if expand_val < 0.0 || !expand_val.is_finite() {
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_EXPAND_INVALID",
                "Expand clearance must be a non-negative number.",
                String::new(),
            ));
        }
        if layers.is_empty() {
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_LAYERS_EMPTY",
                "Please select at least one ROUTE KEEPOUT layer.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_DiffViaKeepout_StartPick",
            vec![
                json!(expand_val),
                Value::String(unit.to_string()),
                Value::String(layers),
                Value::Bool(allow_vias),
                Value::Bool(allow_routes),
                Value::Bool(auto_update_shape),
            ],
            Some("diff_via_keepout"),
            false,
            600_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "DIFF_VIA_KEEPOUT_PICK_INVALID",
                "Failed to start interactive diff via keepout mode in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to start interactive pick mode in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_PICK_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn diff_via_keepout_batch(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let expand_val = number_field(&payload, "expandValue", 6.0);
        let max_pitch_val = number_field(&payload, "maxPitch", 60.0);
        let unit_raw = string_field(&payload, "unit", "mil");
        let unit = if unit_raw.eq_ignore_ascii_case("mm") {
            "mm"
        } else {
            "mil"
        };
        let layers = payload
            .get("layers")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(",")
            })
            .unwrap_or_else(|| string_field(&payload, "layers", "ALL"));
        let allow_vias = bool_field(&payload, "allowVias", true);
        let allow_routes = bool_field(&payload, "allowRoutes", true);
        let auto_update_shape = bool_field(&payload, "autoUpdateShape", true);
        let skip_existing = bool_field(&payload, "skipExisting", true);
        let diff_pair_filter = payload
            .get("diffPairs")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(",")
            })
            .unwrap_or_else(|| string_field(&payload, "diffPairFilter", ""));

        if expand_val < 0.0 || !expand_val.is_finite() {
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_EXPAND_INVALID",
                "Expand clearance must be a non-negative number.",
                String::new(),
            ));
        }
        if max_pitch_val <= 0.0 || !max_pitch_val.is_finite() {
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_PITCH_INVALID",
                "Max pair pitch must be greater than 0.",
                String::new(),
            ));
        }
        if layers.is_empty() {
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_LAYERS_EMPTY",
                "Please select at least one ROUTE KEEPOUT layer.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_DiffViaKeepout_Batch",
            vec![
                json!(expand_val),
                Value::String(unit.to_string()),
                Value::String(layers),
                json!(max_pitch_val),
                Value::Bool(allow_vias),
                Value::Bool(allow_routes),
                Value::Bool(auto_update_shape),
                Value::Bool(skip_existing),
                Value::String(diff_pair_filter),
            ],
            Some("diff_via_keepout"),
            false,
            180_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "DIFF_VIA_KEEPOUT_BATCH_INVALID",
                "Failed to execute batch diff via keepout in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Batch diff via keepout failed in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "DIFF_VIA_KEEPOUT_BATCH_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

fn parse_pad_corner_void_args(payload: &Value) -> CommandResult<Vec<Value>> {
    let width_val = number_field(payload, "widthValue", 10.0);
    let height_val = number_field(payload, "heightValue", 10.0);
    let radius_val = number_field(payload, "radiusValue", 2.5);
    let offset_x = number_field(payload, "offsetX", 0.0);
    let offset_y = number_field(payload, "offsetY", 0.0);

    if !width_val.is_finite() || width_val <= 0.0 || !height_val.is_finite() || height_val <= 0.0 {
        return Err(CommandError::new(
            "PAD_CORNER_VOID_SIZE_INVALID",
            "Void width and height must be positive numbers.",
            String::new(),
        ));
    }
    if !radius_val.is_finite() || radius_val < 0.0 {
        return Err(CommandError::new(
            "PAD_CORNER_VOID_RADIUS_INVALID",
            "Corner radius must be a non-negative number.",
            String::new(),
        ));
    }
    if !offset_x.is_finite() || !offset_y.is_finite() {
        return Err(CommandError::new(
            "PAD_CORNER_VOID_OFFSET_INVALID",
            "Offset values must be valid numbers.",
            String::new(),
        ));
    }

    let unit_raw = string_field(payload, "unit", "mil");
    let unit = if unit_raw.eq_ignore_ascii_case("mm") {
        "mm"
    } else {
        "mil"
    };

    let align_raw = string_field(payload, "alignMode", "center");
    let align_mode = match align_raw.to_ascii_lowercase().as_str() {
        "outer" => "outer",
        "inner" => "inner",
        _ => "center",
    };

    let method_raw = string_field(payload, "voidMethod", "void");
    let void_method = if method_raw.eq_ignore_ascii_case("keepout") {
        "keepout"
    } else {
        "void"
    };

    let layer_mode_raw = string_field(payload, "layerMode", "auto");
    let layer_mode = if layer_mode_raw.eq_ignore_ascii_case("manual") {
        "manual"
    } else {
        "auto"
    };

    let layers = payload
        .get("layers")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(",")
        })
        .unwrap_or_else(|| string_field(payload, "layers", ""));

    if layer_mode == "manual" && layers.is_empty() {
        return Err(CommandError::new(
            "PAD_CORNER_VOID_LAYERS_EMPTY",
            "Please select at least one target layer in manual mode.",
            String::new(),
        ));
    }

    let net_scope_raw = string_field(payload, "netScope", "all");
    let net_scope = if net_scope_raw.eq_ignore_ascii_case("same") {
        "same"
    } else {
        "all"
    };

    let allow_pins = bool_field(payload, "allowPins", true);
    let allow_vias = bool_field(payload, "allowVias", true);
    let allow_routes = bool_field(payload, "allowRoutes", true);
    let auto_update_shape = bool_field(payload, "autoUpdateShape", true);
    let skip_existing = bool_field(payload, "skipExisting", true);

    Ok(vec![
        json!(width_val),
        json!(height_val),
        json!(radius_val),
        Value::String(unit.to_string()),
        Value::String(align_mode.to_string()),
        json!(offset_x),
        json!(offset_y),
        Value::String(void_method.to_string()),
        Value::String(layer_mode.to_string()),
        Value::String(layers),
        Value::String(net_scope.to_string()),
        Value::Bool(allow_pins),
        Value::Bool(allow_vias),
        Value::Bool(allow_routes),
        Value::Bool(auto_update_shape),
        Value::Bool(skip_existing),
    ])
}

#[tauri::command]
pub async fn pad_corner_void_get_context(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_PadCornerVoid_GetContext",
            vec![],
            Some("pad_corner_void"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "PAD_CORNER_VOID_CONTEXT_INVALID",
                "Failed to read pad corner void context from Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to read board context in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "PAD_CORNER_VOID_CONTEXT_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn pad_corner_void_start_pick(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let params = parse_pad_corner_void_args(&payload)?;
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_PadCornerVoid_StartPick",
            params,
            Some("pad_corner_void"),
            false,
            600_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "PAD_CORNER_VOID_PICK_INVALID",
                "Failed to start interactive pad corner void mode in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to start interactive pad corner void mode in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "PAD_CORNER_VOID_PICK_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn pad_corner_void_apply_selected(
    app: AppHandle,
    payload: Value,
) -> CommandResult<Value> {
    run_blocking_command(move || {
        let params = parse_pad_corner_void_args(&payload)?;
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_PadCornerVoid_ApplySelected",
            params,
            Some("pad_corner_void"),
            false,
            120_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "PAD_CORNER_VOID_APPLY_INVALID",
                "Failed to apply pad corner voiding in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to void corners on selected pads in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "PAD_CORNER_VOID_APPLY_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn color_preset_get_context(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_ColorPreset_GetContext",
            vec![],
            Some("color_preset"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "COLOR_PRESET_CONTEXT_INVALID",
                "Failed to read color preset context from Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to read board context in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "COLOR_PRESET_CONTEXT_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn color_preset_apply(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let preset_id = string_field(&payload, "presetId", "ad").to_lowercase();
        if !matches!(
            preset_id.as_str(),
            "ad" | "kicad" | "lceda" | "pads-green" | "pads-red" | "allegro-soft" | "klj"
        ) {
            return Err(CommandError::new(
                "COLOR_PRESET_ID_INVALID",
                "Unsupported color preset identifier.",
                preset_id,
            ));
        }
        let highlight_gnd = bool_field(&payload, "highlightGnd", true);
        let gnd_color = (number_field(&payload, "gndColor", 0.0).round() as i64).clamp(0, 192);
        let global_alpha =
            (number_field(&payload, "transparencyGlobal", 179.0).round() as i64).clamp(0, 255);
        let shape_alpha =
            (number_field(&payload, "transparencyShape", 77.0).round() as i64).clamp(0, 255);
        let reset_palette = bool_field(&payload, "resetPalette", true);

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_ColorPreset_Apply",
            vec![
                Value::String(preset_id),
                Value::Bool(highlight_gnd),
                json!(gnd_color),
                json!(global_alpha),
                json!(shape_alpha),
                Value::Bool(reset_palette),
            ],
            Some("color_preset"),
            false,
            60_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "COLOR_PRESET_APPLY_INVALID",
                "Failed to apply color preset in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to apply color preset in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "COLOR_PRESET_APPLY_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn color_preset_restore_backup(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_ColorPreset_RestoreBackup",
            vec![],
            Some("color_preset"),
            false,
            60_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "COLOR_PRESET_RESTORE_INVALID",
                "Failed to restore previous board colors in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("No backup snapshot available.")
                .to_string();
            return Err(CommandError::new(
                "COLOR_PRESET_RESTORE_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn color_preset_capture_board(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_ColorPreset_CaptureBoard",
            vec![],
            Some("color_preset"),
            false,
            60_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "COLOR_PRESET_CAPTURE_INVALID",
                "Failed to capture current board colors from Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to capture board colors.")
                .to_string();
            return Err(CommandError::new(
                "COLOR_PRESET_CAPTURE_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn color_preset_apply_custom(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let entries = string_field(&payload, "entries", "");
        if entries.is_empty() {
            return Err(CommandError::new(
                "COLOR_PRESET_ENTRIES_EMPTY",
                "Custom color scheme has no layer entries.",
                String::new(),
            ));
        }
        let global_alpha =
            (number_field(&payload, "transparencyGlobal", 179.0).round() as i64).clamp(0, 255);
        let shape_alpha =
            (number_field(&payload, "transparencyShape", 77.0).round() as i64).clamp(0, 255);

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_ColorPreset_ApplyCustom",
            vec![
                Value::String(entries),
                json!(global_alpha),
                json!(shape_alpha),
            ],
            Some("color_preset"),
            false,
            60_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "COLOR_PRESET_CUSTOM_INVALID",
                "Failed to apply custom color scheme in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to apply custom color scheme.")
                .to_string();
            return Err(CommandError::new(
                "COLOR_PRESET_CUSTOM_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

fn is_valid_lib_path_var(name: &str) -> bool {
    matches!(name, "psmpath" | "padpath" | "steppath" | "devpath")
}

#[tauri::command]
pub async fn lib_path_get_all(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_LibPath_GetAll",
            vec![],
            Some("lib_path"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "LIB_PATH_GET_INVALID",
                "Failed to read library paths from Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to read library paths in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "LIB_PATH_GET_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn lib_path_set_var(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let var_name = string_field(&payload, "varName", "").to_lowercase();
        if !is_valid_lib_path_var(&var_name) {
            return Err(CommandError::new(
                "LIB_PATH_VAR_INVALID",
                "Unsupported library path variable name.",
                var_name,
            ));
        }
        let persist_env = bool_field(&payload, "persistEnv", true);
        let paths_encoded = payload
            .get("paths")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(|s| s.replace(['|', '\r', '\n'], "").trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join("|")
            })
            .unwrap_or_default();

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_LibPath_SetVar",
            vec![
                Value::String(var_name),
                Value::String(paths_encoded),
                Value::Bool(persist_env),
            ],
            Some("lib_path"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "LIB_PATH_SET_INVALID",
                "Failed to update library path in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to update library path in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "LIB_PATH_SET_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn lib_path_add_to_vars(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let dir_path = string_field(&payload, "dirPath", "")
            .replace(['|', '\r', '\n'], "")
            .trim()
            .to_string();
        if dir_path.is_empty() {
            return Err(CommandError::new(
                "LIB_PATH_DIR_EMPTY",
                "Directory path cannot be empty.",
                String::new(),
            ));
        }
        let vars: Vec<String> = payload
            .get("vars")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(|s| s.trim().to_lowercase())
                    .filter(|s| is_valid_lib_path_var(s))
                    .collect()
            })
            .unwrap_or_default();
        if vars.is_empty() {
            return Err(CommandError::new(
                "LIB_PATH_VARS_EMPTY",
                "Please select at least one target path variable.",
                String::new(),
            ));
        }
        let persist_env = bool_field(&payload, "persistEnv", true);
        let pos_raw = string_field(&payload, "position", "prepend").to_lowercase();
        let position = if pos_raw == "append" {
            "append"
        } else {
            "prepend"
        };

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_LibPath_AddToVars",
            vec![
                Value::String(dir_path),
                Value::String(vars.join(",")),
                Value::Bool(persist_env),
                Value::String(position.to_string()),
            ],
            Some("lib_path"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "LIB_PATH_ADD_INVALID",
                "Failed to add library path in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Failed to add library path in Allegro.")
                .to_string();
            return Err(CommandError::new(
                "LIB_PATH_ADD_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn lib_path_restore_backup(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let persist_env = bool_field(&payload, "persistEnv", true);
        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_LibPath_RestoreBackup",
            vec![Value::Bool(persist_env)],
            Some("lib_path"),
            false,
            30_000,
        )?;
        let parsed = parse_skill_json_result(&result).map_err(|detail| {
            CommandError::new(
                "LIB_PATH_RESTORE_INVALID",
                "Failed to restore previous library paths in Allegro.",
                detail,
            )
        })?;
        if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
            let err_msg = parsed
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("No library path backup available.")
                .to_string();
            return Err(CommandError::new(
                "LIB_PATH_RESTORE_FAILED",
                err_msg.clone(),
                err_msg,
            ));
        }
        Ok(parsed)
    })
    .await
}

#[tauri::command]
pub async fn quick_grids(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        let grid_value = number_field(&payload, "gridValue", 0.0);
        let unit_raw = string_field(&payload, "unit", "mil");
        let unit = if unit_raw.eq_ignore_ascii_case("mm") {
            "mm"
        } else {
            "mil"
        };
        if grid_value <= 0.0 {
            return Err(CommandError::new(
                "QUICK_GRIDS_VALUE_INVALID",
                "Grid value must be greater than 0.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_QuickGrids_SetGrid",
            vec![json!(grid_value), Value::String(unit.to_string())],
            Some("quick_grids"),
            false,
            30_000,
        )?;

        if result
            .result
            .as_ref()
            .map(bridge::is_skill_nil_like)
            .unwrap_or(false)
        {
            return Err(CommandError::new(
                "QUICK_GRIDS_RESULT_INVALID",
                "Quick grids execution failed in Allegro.",
                String::new(),
            ));
        }
        let result_text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        if result_text.to_uppercase().starts_with("QUICK_GRIDS_FAILED:") {
            return Err(CommandError::new(
                "QUICK_GRIDS_RESULT_INVALID",
                "Quick grids execution failed in Allegro.",
                result_text["QUICK_GRIDS_FAILED:".len()..].trim().to_string(),
            ));
        }
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn quick_export(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        let outline_raw = string_field(&payload, "outlineClass", "OUTLINE").to_uppercase();
        let outline_class = if outline_raw == "DESIGN_OUTLINE" {
            "DESIGN_OUTLINE"
        } else {
            "OUTLINE"
        };
        let line_width = number_field(&payload, "lineWidth", 6.0);
        if line_width <= 0.0 {
            return Err(CommandError::new(
                "QUICK_EXPORT_VALUE_INVALID",
                "Line width must be greater than 0.",
                String::new(),
            ));
        }

        let steps = payload.get("steps");
        let step_flag = |key: &str| {
            steps
                .and_then(|value| value.get(key))
                .and_then(Value::as_bool)
                .unwrap_or(true)
        };
        let do_drill = step_flag("drill");
        let do_set_gerber = step_flag("setGerber");
        let do_gerber = step_flag("gerber");
        let do_asm = step_flag("asm");
        let do_smt = step_flag("smt");
        let do_pdf = step_flag("pdf");
        let do_dxf = step_flag("dxf");
        let do_ipc = step_flag("ipc");

        if !(do_drill
            || do_set_gerber
            || do_gerber
            || do_asm
            || do_smt
            || do_pdf
            || do_dxf
            || do_ipc)
        {
            return Err(CommandError::new(
                "QUICK_EXPORT_NO_STEPS",
                "No export steps selected.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_QuickExport_Run",
            vec![
                Value::String(outline_class.to_string()),
                json!(line_width),
                json!(do_drill),
                json!(do_set_gerber),
                json!(do_gerber),
                json!(do_asm),
                json!(do_smt),
                json!(do_pdf),
                json!(do_dxf),
                json!(do_ipc),
            ],
            Some("quick_export"),
            false,
            600_000,
        )?;

        if result
            .result
            .as_ref()
            .map(bridge::is_skill_nil_like)
            .unwrap_or(false)
        {
            return Err(CommandError::new(
                "QUICK_EXPORT_RESULT_INVALID",
                "Quick export execution failed in Allegro.",
                String::new(),
            ));
        }
        let result_text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        if result_text.to_uppercase().starts_with("QUICK_EXPORT_FAILED:") {
            return Err(CommandError::new(
                "QUICK_EXPORT_RESULT_INVALID",
                "Quick export execution failed in Allegro.",
                result_text["QUICK_EXPORT_FAILED:".len()..].trim().to_string(),
            ));
        }
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn add_dyn_shape(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        let net_name = string_field(&payload, "netName", "GND");
        let layer = string_field(&payload, "layer", "TOP");
        let thermal_relief_width = number_field(&payload, "thermalReliefWidth", 10.0);
        let fill_type = string_field(&payload, "fillType", "SOLID");
        let shape_type = string_field(&payload, "shapeType", "RECTANGLE");
        let void_spacing_mils = number_field(&payload, "voidSpacingMils", 10.0);
        let thermal_relief_gap = number_field(&payload, "thermalReliefGap", 10.0);
        let priority = number_field(&payload, "priority", 1.0);
        let create_keepout = payload
            .get("createKeepout")
            .and_then(Value::as_bool)
            .unwrap_or(true);

        if thermal_relief_width <= 0.0 {
            return Err(CommandError::new(
                "DYN_SHAPE_THERMAL_WIDTH_INVALID",
                "Thermal relief width must be greater than 0.",
                String::new(),
            ));
        }
        if void_spacing_mils < 0.0 {
            return Err(CommandError::new(
                "DYN_SHAPE_VOID_SPACING_INVALID",
                "Void spacing must be non-negative.",
                String::new(),
            ));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_AddDynShape_Run",
            vec![
                Value::String(net_name),
                Value::String(layer),
                json!(thermal_relief_width),
                Value::String(fill_type),
                Value::String(shape_type),
                json!(void_spacing_mils),
                json!(thermal_relief_gap),
                json!(priority),
                Value::Bool(create_keepout),
            ],
            Some("add_dyn_shape"),
            false,
            90_000,
        )?;

        if result
            .result
            .as_ref()
            .map(bridge::is_skill_nil_like)
            .unwrap_or(false)
        {
            return Err(CommandError::new(
                "ADD_DYN_SHAPE_RESULT_INVALID",
                "Dynamic shape creation failed in Allegro.",
                String::new(),
            ));
        }
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn get_symbol_list(app: AppHandle) -> CommandResult<Vec<String>> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_expression(
            &app,
            "boomflow_GetSymbolList()",
            Some("export_symbol"),
            Some("boomflow_GetSymbolList"),
            false,
            120_000,
        )?;

        let Some(raw) = result.result else {
            return Ok(Vec::new());
        };
        let text = bridge::normalize_skill_result_text(&raw);
        if text.is_empty() {
            return Ok(Vec::new());
        }
        let first = serde_json::from_str::<Value>(&text).unwrap_or(Value::String(text));
        let parsed = if let Value::String(inner) = first {
            serde_json::from_str::<Value>(&inner).unwrap_or(Value::String(inner))
        } else {
            first
        };
        Ok(parsed
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|item| item.as_str().map(ToString::to_string))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn export_symbols(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        let symbols = payload
            .get("symbols")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let output_dir = string_field(&payload, "outputDir", "");
        if symbols.is_empty() {
            return Err(CommandError::new(
                "EXPORT_SYMBOLS_EMPTY",
                "No symbols selected.",
                String::new(),
            ));
        }
        if output_dir.is_empty() {
            return Err(CommandError::new(
                "EXPORT_SYMBOLS_DIR_EMPTY",
                "Output directory is empty.",
                String::new(),
            ));
        }

        let symbols_json = serde_json::to_string(&symbols).map_err(|error| {
            CommandError::new(
                "EXPORT_SYMBOLS_SERIALIZE_FAILED",
                "Failed to serialize symbol list.",
                error.to_string(),
            )
        })?;
        let expression = format!(
            "boomflow_ExportSymbols({} {})",
            bridge::to_skill_literal(&symbols_json),
            bridge::to_skill_path_literal(&output_dir),
        );
        let _ = bridge::execute_allegro_expression(
            &app,
            &expression,
            Some("export_symbol"),
            Some("boomflow_ExportSymbols"),
            false,
            120_000,
        )?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn get_installed_packages(app: AppHandle) -> CommandResult<Vec<Value>> {
    run_blocking_command(move || {
        let result = bridge::execute_allegro_expression(
            &app,
            "boomflow_GetInstalledPackages()",
            Some("package_manager"),
            Some("boomflow_GetInstalledPackages"),
            false,
            30_000,
        )?;
        let Some(raw) = result.result else {
            return Ok(Vec::new());
        };
        let text = bridge::normalize_skill_result_text(&raw);
        if text.is_empty() {
            return Ok(Vec::new());
        }
        let first = serde_json::from_str::<Value>(&text).unwrap_or(Value::String(text));
        let parsed = if let Value::String(inner) = first {
            serde_json::from_str::<Value>(&inner).unwrap_or(Value::String(inner))
        } else {
            first
        };
        Ok(parsed.as_array().cloned().unwrap_or_default())
    })
    .await
}

#[tauri::command]
pub async fn install_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        let package_id = string_field(&payload, "packageId", "");
        if package_id.is_empty() {
            return Err(CommandError::new(
                "INSTALL_PACKAGE_ID_EMPTY",
                "Package ID is empty.",
                String::new(),
            ));
        }
        let expression = format!(
            "boomflow_InstallPackage({})",
            bridge::to_skill_literal(&package_id)
        );
        let _ = bridge::execute_allegro_expression(
            &app,
            &expression,
            Some("package_manager"),
            Some("boomflow_InstallPackage"),
            false,
            120_000,
        )?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn uninstall_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        let package_id = string_field(&payload, "packageId", "");
        if package_id.is_empty() {
            return Err(CommandError::new(
                "UNINSTALL_PACKAGE_ID_EMPTY",
                "Package ID is empty.",
                String::new(),
            ));
        }
        let expression = format!(
            "boomflow_UninstallPackage({})",
            bridge::to_skill_literal(&package_id)
        );
        let _ = bridge::execute_allegro_expression(
            &app,
            &expression,
            Some("package_manager"),
            Some("boomflow_UninstallPackage"),
            false,
            60_000,
        )?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn update_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        let package_id = string_field(&payload, "packageId", "");
        if package_id.is_empty() {
            return Err(CommandError::new(
                "UPDATE_PACKAGE_ID_EMPTY",
                "Package ID is empty.",
                String::new(),
            ));
        }
        let expression = format!(
            "boomflow_UpdatePackage({})",
            bridge::to_skill_literal(&package_id)
        );
        let _ = bridge::execute_allegro_expression(
            &app,
            &expression,
            Some("package_manager"),
            Some("boomflow_UpdatePackage"),
            false,
            120_000,
        )?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn create_footprint(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || footprint::create_footprint(&app, &payload)).await
}

#[tauri::command]
pub async fn create_symbol(payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let payload: edif::CreateSymbolPayload =
            serde_json::from_value(payload).map_err(|error| {
                CommandError::new(
                    "INVALID_PARAM",
                    "Invalid symbol generation payload.",
                    error.to_string(),
                )
            })?;

        let part_name = payload.part_name.trim().to_string();
        let output_path = payload.output_path.trim().to_string();
        if part_name.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Part name is required.",
                String::new(),
            ));
        }
        if output_path.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Output path is required.",
                String::new(),
            ));
        }
        if payload.pins.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Pin definitions are required.",
                String::new(),
            ));
        }
        if !Regex::new(r#"^[^\\/:*?"<>|]+$"#)
            .expect("valid regex")
            .is_match(&part_name)
        {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Part name contains invalid path characters.",
                part_name,
            ));
        }

        let generated = edif::generate_edif(payload)?;
        Ok(json!({
          "ok": true,
          "via": "local",
          "status": "OK",
          "filePath": generated.edf_path,
          "message": "EDIF file generated. Import in Capture: File -> Import -> EDIF"
        }))
    })
    .await
}

#[tauri::command]
pub async fn search_external(payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let query = string_field(&payload, "query", "");
        if query.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Search query is required.",
                String::new(),
            ));
        }
        let limit = payload
            .get("limit")
            .and_then(Value::as_u64)
            .map(|value| value as usize)
            .unwrap_or(10);
        let selected_sources = payload
            .get("sources")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|item| item.as_str().map(|value| value.trim().to_string()))
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>();

        let response = external_search::search_external(&query, &selected_sources, limit);
        serde_json::to_value(response).map_err(|error| {
            CommandError::new(
                "EXTERNAL_SEARCH_SERIALIZE_FAILED",
                "Failed to serialize external search result.",
                error.to_string(),
            )
        })
    })
    .await
}

#[tauri::command]
pub async fn ai_recognize(
    app: AppHandle,
    payload: Value,
) -> CommandResult<ai_recognizer::AiRecognitionResult> {
    run_blocking_command(move || {
        let settings_state = settings::read_settings(&app);
        ai_recognizer::recognize_from_image(&settings_state, payload)
    })
    .await
}

#[tauri::command]
pub async fn write_text_file(path: String, content: String) -> CommandResult<()> {
    let dir = Path::new(&path)
        .parent()
        .ok_or_else(|| CommandError::new("INVALID_PATH", "Invalid file path.", path.clone()))?;
    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|error| {
            CommandError::new(
                "WRITE_ERROR",
                "Failed to create output directory.",
                error.to_string(),
            )
        })?;
    }
    fs::write(&path, &content).map_err(|error| {
        CommandError::new(
            "WRITE_ERROR",
            "Failed to write file.",
            error.to_string(),
        )
    })?;
    Ok(())
}

#[tauri::command]
pub async fn write_binary_file(path: String, bytes: Vec<u8>) -> CommandResult<()> {
    let dir = Path::new(&path)
        .parent()
        .ok_or_else(|| CommandError::new("INVALID_PATH", "Invalid file path.", path.clone()))?;
    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|error| {
            CommandError::new(
                "WRITE_ERROR",
                "Failed to create output directory.",
                error.to_string(),
            )
        })?;
    }
    fs::write(&path, &bytes).map_err(|error| {
        CommandError::new(
            "WRITE_ERROR",
            "Failed to write binary file.",
            error.to_string(),
        )
    })?;
    Ok(())
}

#[tauri::command]
pub async fn lcsc_fetch_component(
    app: AppHandle,
    payload: Value,
) -> CommandResult<lcsc::LcscComponentIr> {
    run_blocking_command(move || {
        let code = string_field(&payload, "lcscCode", "");
        let force_refresh = payload
            .get("forceRefresh")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        lcsc::fetch_component(&app, &code, force_refresh)
    })
    .await
}

#[tauri::command]
pub async fn lcsc_batch_fetch(
    app: AppHandle,
    payload: Value,
) -> CommandResult<lcsc::LcscBatchFetchResult> {
    run_blocking_command(move || {
        let codes = payload
            .get("lcscCodes")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>();
        let force_refresh = payload
            .get("forceRefresh")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        lcsc::batch_fetch_components(&app, &codes, force_refresh)
    })
    .await
}

#[tauri::command]
pub async fn lcsc_fetch_3d_mesh(
    app: AppHandle,
    payload: Value,
) -> CommandResult<lcsc::LcscModel3dMesh> {
    run_blocking_command(move || {
        let code = string_field(&payload, "lcscCode", "");
        let model_uuid = string_field(&payload, "modelUuid", "");
        lcsc::fetch_3d_mesh(&app, &code, &model_uuid)
    })
    .await
}

#[tauri::command]
pub async fn lcsc_generate_cadence_lib(
    app: AppHandle,
    payload: Value,
) -> CommandResult<lcsc::LcscGenerateResult> {
    run_blocking_command(move || {
        let parsed: lcsc::LcscGeneratePayload =
            serde_json::from_value(payload).map_err(|error| {
                CommandError::new(
                    "INVALID_PARAM",
                    "Invalid LCSC generation payload.",
                    error.to_string(),
                )
            })?;
        lcsc::generate_cadence_library(&app, parsed)
    })
    .await
}

#[tauri::command]
pub async fn lcsc_open_datasheet(
    payload: Value,
) -> CommandResult<lcsc::LcscOpenDatasheetResult> {
    run_blocking_command(move || {
        let code = string_field(&payload, "lcscCode", "");
        let symbol_name = string_field(&payload, "symbolName", "");
        let url = string_field(&payload, "datasheetUrl", "");
        let target_dir = string_field(&payload, "targetDir", "");
        lcsc::open_datasheet(&code, &symbol_name, &url, &target_dir)
    })
    .await
}

#[tauri::command]
pub async fn lcsc_place_in_capture(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let olb_path = string_field(&payload, "olbPath", "");
        let part_number = string_field(&payload, "symbolName", "");
        if olb_path.is_empty() || !Path::new(&olb_path).is_file() {
            return Err(CommandError::new(
                "LCSC_OLB_NOT_FOUND",
                "Target .olb file does not exist.",
                olb_path,
            ));
        }
        if part_number.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Symbol name is required.",
                String::new(),
            ));
        }

        let bridge_result = bridge::capture_command(
            &app,
            "placeFromLibrary",
            json!({
                "olbPath": olb_path.replace('\\', "/"),
                "partNumber": part_number
            }),
            300_000,
        )
        .map_err(|err| {
            let combined = format!("{} {}", err.message, err.detail);
            if combined.contains("NO_ACTIVE_PAGE") {
                CommandError::new(
                    "CAPTURE_NO_ACTIVE_PAGE",
                    "OrCAD Capture 当前未打开原理图页面，请先打开目标原理图页面再放置。",
                    err.detail,
                )
            } else {
                err
            }
        })?;

        let parsed_inner = bridge_result.result.as_ref().and_then(|val| {
            if val.is_object() {
                Some(val.clone())
            } else if let Some(s) = val.as_str() {
                serde_json::from_str::<Value>(s).ok()
            } else {
                None
            }
        });
        let placed = parsed_inner
            .as_ref()
            .and_then(|v| v.get("placed"))
            .and_then(Value::as_bool)
            .unwrap_or(bridge_result.ok);
        let message = parsed_inner
            .as_ref()
            .and_then(|v| v.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        Ok(json!({
            "ok": bridge_result.ok,
            "placed": placed,
            "message": message,
            "via": bridge_result.via,
            "status": bridge_result.status,
            "result": bridge_result.result,
            "olbPath": olb_path,
            "symbolName": part_number
        }))
    })
    .await
}

#[tauri::command]
pub async fn get_cadence_env(app: AppHandle) -> CommandResult<CadenceEnvStatus> {
    run_blocking_command(move || {
        let settings_state = settings::read_settings(&app);
        Ok(system::resolve_cadence_env(&settings_state, None))
    })
    .await
}

#[tauri::command]
pub async fn switch_cadence_version(
    app: AppHandle,
    payload: SwitchCadenceVersionPayload,
) -> CommandResult<CadenceEnvStatus> {
    run_blocking_command(move || {
        let requested_root = system::normalize_windows_path(&payload.root);
        if requested_root.is_empty() || !system::is_existing_directory(&requested_root) {
            return Err(CommandError::new(
                "CADENCE_VERSION_NOT_FOUND",
                "Selected Cadence installation directory does not exist.",
                requested_root,
            ));
        }

        let settings_state = settings::read_settings(&app);
        let env_for_target = system::resolve_cadence_env(&settings_state, Some(&requested_root));
        let matched = env_for_target
            .installations
            .iter()
            .find(|inst| system::paths_equal_ignore_case(&inst.root, &requested_root))
            .cloned()
            .ok_or_else(|| {
                CommandError::new(
                    "CADENCE_VERSION_INVALID",
                    "Selected directory does not contain a valid Cadence installation.",
                    requested_root.clone(),
                )
            })?;

        let patch = SettingsPatch {
            cadence_root: Some(matched.root.clone()),
            allegro_exe: Some(matched.allegro_exe.unwrap_or_default()),
            capture_exe: Some(matched.capture_exe.unwrap_or_default()),
            ..SettingsPatch::default()
        };
        let saved = settings::save_settings(&app, patch)?;
        Ok(system::resolve_cadence_env(&saved, None))
    })
    .await
}

#[tauri::command]
pub async fn lcsc_get_cadence_env(app: AppHandle) -> CommandResult<CadenceEnvStatus> {
    run_blocking_command(move || {
        let settings_state = settings::read_settings(&app);
        Ok(system::resolve_cadence_env(&settings_state, None))
    })
    .await
}

#[tauri::command]
pub async fn open_local_path(payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        let target = string_field(&payload, "path", "");
        if target.is_empty() || !Path::new(&target).exists() {
            return Err(CommandError::new(
                "PATH_NOT_FOUND",
                "Target file or directory does not exist.",
                target,
            ));
        }
        #[cfg(windows)]
        {
            use std::process::Command;
            Command::new("explorer.exe")
                .arg(&target)
                .spawn()
                .map_err(|error| {
                    CommandError::new(
                        "OPEN_PATH_FAILED",
                        "Failed to open path in Explorer.",
                        error.to_string(),
                    )
                })?;
        }
        Ok(())
    })
    .await
}
