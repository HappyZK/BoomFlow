use std::{
    fs,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

use regex::Regex;
use serde_json::{json, Value};
use tauri::{AppHandle, Window};

use crate::{
    ai_recognizer, bridge, component_cache, edif,
    error::{CommandError, CommandResult},
    external_search, footprint, install, lcsc, pad, silk,
    models::{
        AutoDetectPayload, CaptureBridgeStatus, DiagnoseCheck, DiagnoseResult, InstallResult,
        SaveTempSilkBmpResult, SelectAllegroBridgePortPayload, SelectCaptureDesignPayload,
        SettingsPatch, SettingsState, SystemFontFamiliesResult, WindowState,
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
        let marker = string_field(&payload, "marker", "dnp").to_lowercase();
        let normalized_marker = if marker == "nc" || marker == "ncc" { "nc" } else { "dnp" };
        let action = string_field(&payload, "action", "toggle").to_lowercase();
        let normalized_action = match action.as_str() {
            "mark" => "mark",
            "clear" => "clear",
            _ => "toggle",
        };
        let default_prefix = if normalized_marker == "nc" { "NC " } else { "*" };
        let value_prefix = string_field(&payload, "valuePrefix", default_prefix);
        let result = bridge::capture_command(
            &app,
            "annotateSelectedParts",
            json!({
              "marker": normalized_marker,
              "action": normalized_action,
              "valuePrefix": value_prefix,
              "updateValue": payload.get("updateValue").and_then(Value::as_bool).unwrap_or(true),
              "showDisplayProp": payload.get("showDisplayProp").and_then(Value::as_bool).unwrap_or(true),
              "greyPart": payload.get("greyPart").and_then(Value::as_bool).unwrap_or(true)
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
              "failures": [],
              "message": "Capture bridge returned an empty annotation result."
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

        let result = bridge::capture_command(
            &app,
            "createOffpage",
            json!({
              "direction": normalized_direction,
              "mode": normalized_mode
            }),
            300_000,
        )?;

        Ok(result.result.unwrap_or_else(|| {
            json!({
              "placedCount": 0,
              "failedCount": 0,
              "failures": [],
              "message": "No connectors were created. Check that objects are selected in Capture."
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
pub async fn place_silk(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || silk::place_silk(&app, &payload)).await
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
pub async fn create_pad(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || pad::create_pad(&app, &payload)).await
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
pub async fn get_component_categories(payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let server_url = string_field(&payload, "serverUrl", "");
        component_cache::get_categories(&server_url)
    })
    .await
}

#[tauri::command]
pub async fn search_library_components(payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let server_url = string_field(&payload, "serverUrl", "");
        let params = payload.get("params").cloned().unwrap_or_else(|| json!({}));
        component_cache::search_components(&server_url, &params)
    })
    .await
}

#[tauri::command]
pub async fn get_library_component(payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let server_url = string_field(&payload, "serverUrl", "");
        let component_id = payload
            .get("componentId")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                CommandError::new(
                    "COMPLIB_NO_COMPONENT_ID",
                    "Component ID is required.",
                    String::new(),
                )
            })?;
        component_cache::get_component(&server_url, component_id)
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
pub async fn download_component_file(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let server_url = string_field(&payload, "serverUrl", "");
        let file_id = payload
            .get("fileId")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                CommandError::new("COMPLIB_NO_FILE_ID", "File ID is required.", String::new())
            })?;
        let component_id = payload
            .get("componentId")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                CommandError::new(
                    "COMPLIB_NO_COMPONENT_ID",
                    "Component ID is required.",
                    String::new(),
                )
            })?;
        let part_number = string_field(&payload, "partNumber", "");
        if server_url.is_empty() {
            return Err(CommandError::new(
                "COMPLIB_NO_SERVER",
                "Component library server URL is not configured.",
                String::new(),
            ));
        }
        if part_number.is_empty() {
            return Err(CommandError::new(
                "COMPLIB_NO_PART_NUMBER",
                "Part number is required.",
                String::new(),
            ));
        }

        let cached = component_cache::ensure_cached(
            &app,
            &server_url,
            file_id,
            component_id,
            &format!("{part_number}.olb"),
        )?;
        Ok(json!({
          "localPath": cached.local_path,
          "sha256": cached.sha256
        }))
    })
    .await
}

#[tauri::command]
pub async fn place_component(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let server_url = string_field(&payload, "serverUrl", "");
        let file_id = payload
            .get("fileId")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                CommandError::new("COMPLIB_NO_FILE_ID", "File ID is required.", String::new())
            })?;
        let component_id = payload
            .get("componentId")
            .and_then(Value::as_u64)
            .ok_or_else(|| {
                CommandError::new(
                    "COMPLIB_NO_COMPONENT_ID",
                    "Component ID is required.",
                    String::new(),
                )
            })?;
        let part_number = string_field(&payload, "partNumber", "");
        if server_url.is_empty() {
            return Err(CommandError::new(
                "COMPLIB_NO_SERVER",
                "Component library server URL is not configured.",
                String::new(),
            ));
        }
        if part_number.is_empty() {
            return Err(CommandError::new(
                "COMPLIB_NO_PART_NUMBER",
                "Part number is required.",
                String::new(),
            ));
        }

        let cached = component_cache::ensure_cached(
            &app,
            &server_url,
            file_id,
            component_id,
            &format!("{part_number}.olb"),
        )?;
        let bridge_result = bridge::capture_command(
            &app,
            "placeFromLibrary",
            json!({
              "olbPath": cached.local_path.replace('\\', "/"),
              "partNumber": part_number
            }),
            300_000,
        )?;

        Ok(json!({
          "ok": bridge_result.ok,
          "via": bridge_result.via,
          "status": bridge_result.status,
          "result": bridge_result.result,
          "localPath": cached.local_path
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
pub async fn lcsc_get_cadence_env(app: AppHandle) -> CommandResult<Value> {
    run_blocking_command(move || {
        let settings_state = settings::read_settings(&app);
        let mut hints = Vec::new();
        if !settings_state.cadence_root.trim().is_empty() {
            hints.push(settings_state.cadence_root.clone());
        }
        if !settings_state.allegro_exe.trim().is_empty() {
            hints.push(settings_state.allegro_exe.clone());
        }
        if !settings_state.capture_exe.trim().is_empty() {
            hints.push(settings_state.capture_exe.clone());
        }
        let installations = system::discover_cadence_installations_from_paths(&hints);
        let primary = installations.first();
        let has_olb_tcl = primary
            .and_then(|inst| {
                lcsc::olb_builder::locate_capture_tcl_toolchain(Path::new(&inst.root))
            })
            .is_some();
        let has_allegro = primary
            .and_then(|inst| inst.allegro_exe.as_ref())
            .is_some()
            || (!settings_state.allegro_exe.trim().is_empty()
                && Path::new(&settings_state.allegro_exe).is_file());

        Ok(json!({
            "detected": primary.is_some(),
            "version": primary.map(|i| i.version.clone()).unwrap_or_default(),
            "root": primary.map(|i| i.root.clone()).unwrap_or_default(),
            "hasOlbTcl": has_olb_tcl,
            "hasAllegro": has_allegro,
            "installations": installations,
        }))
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
