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
    external_search, install,
    models::{
        AutoDetectPayload, CaptureBridgeStatus, DiagnoseCheck, DiagnoseResult, InstallResult,
        SaveTempSilkBmpResult, SelectAllegroBridgePortPayload, SettingsPatch, SettingsState,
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

    let allegro_probe = bridge::get_bridge_status(&settings);
    let boomflow_main = bridge::get_boomflow_main_path(&app).unwrap_or_default();

    let allegro_ok = settings.allegro_exe.to_lowercase().ends_with(".exe")
      && system::is_existing_file(&settings.allegro_exe);
    let suggested_allegro = system::discover_allegro_executables(&AutoDetectPayload {
      preferred_path: Some(settings.allegro_exe.clone()),
      timeout_ms: None,
    });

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
        ok: Path::new(&boomflow_main).is_file(),
        message: if Path::new(&boomflow_main).is_file() {
          format!("Found SKILL entry: {}", boomflow_main)
        } else {
          format!("Missing SKILL entry: {}", boomflow_main)
        },
      },
      DiagnoseCheck {
        key: "allegroRunning".to_string(),
        ok: true,
        message: if allegro_probe.allegro_running {
          "Detected running Allegro process.".to_string()
        } else {
          "No running Allegro process detected.".to_string()
        },
      },
      DiagnoseCheck {
        key: "sessionBridge".to_string(),
        ok: !allegro_probe.allegro_running || allegro_probe.bridge_ready,
        message: if allegro_probe.allegro_running {
          if allegro_probe.bridge_ready {
            "Bridge is online.".to_string()
          } else {
            "Bridge is offline. In the open Allegro session, load Cadence/allegro/boomflow_bridge.il first.".to_string()
          }
        } else {
          "Bridge check skipped (Allegro not running).".to_string()
        },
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
pub async fn capture_ping(app: AppHandle) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || bridge::capture_command(&app, "ping", json!({}), 45_000)).await
}

#[tauri::command]
pub async fn get_capture_bom_data(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let result = bridge::capture_command(&app, "getBomData", payload, 45_000)?;
        Ok(result.result.unwrap_or_else(unsupported_capture_bom))
    })
    .await
}

#[tauri::command]
pub async fn export_capture_bom(
    app: AppHandle,
    payload: Value,
) -> CommandResult<crate::models::BridgeCommandResult> {
    run_blocking_command(move || {
        if let Some(output_dir) = payload.get("outputDir").and_then(Value::as_str) {
            system::validate_output_directory(output_dir)?;
        }
        bridge::capture_command(&app, "exportBom", payload, 120_000)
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
pub async fn preview_capture_offpage(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let mode = string_field(&payload, "mode", "batch").to_lowercase();
        let scope = string_field(&payload, "scope", "selection").to_lowercase();
        let connector_side = string_field(&payload, "connectorSide", "right").to_lowercase();
        let normalized_mode = if mode == "smart" { "smart" } else { "batch" };
        let normalized_scope = if normalized_mode == "batch" {
            "selection"
        } else if scope == "page" {
            "page"
        } else {
            "selection"
        };
        let normalized_side = if connector_side == "left" {
            "left"
        } else {
            "right"
        };

        let result = bridge::capture_command(
            &app,
            "previewOffpage",
            json!({
              "mode": normalized_mode,
              "scope": normalized_scope,
              "connectorSide": normalized_side
            }),
            120_000,
        )?;

        Ok(result.result.unwrap_or_else(|| {
            json!({
              "designName": "",
              "activePageName": "",
              "mode": normalized_mode,
              "scope": normalized_scope,
              "totalCandidates": 0,
              "totalPlacements": 0,
              "skippedCount": 0,
              "items": [],
              "message": "Capture bridge returned an empty off-page preview result."
            })
        }))
    })
    .await
}

#[tauri::command]
pub async fn apply_capture_offpage(app: AppHandle, payload: Value) -> CommandResult<Value> {
    run_blocking_command(move || {
        let mode = string_field(&payload, "mode", "batch").to_lowercase();
        let scope = string_field(&payload, "scope", "selection").to_lowercase();
        let connector_side = string_field(&payload, "connectorSide", "right").to_lowercase();
        let selected_items = payload
            .get("selectedItems")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|item| {
                let net_name = item
                    .get("netName")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let page_name = item
                    .get("pageName")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if net_name.is_empty() || page_name.is_empty() {
                    None
                } else {
                    Some(json!({
                      "netName": net_name,
                      "pageName": page_name
                    }))
                }
            })
            .collect::<Vec<_>>();
        let normalized_mode = if mode == "smart" { "smart" } else { "batch" };
        let normalized_scope = if normalized_mode == "batch" {
            "selection"
        } else if scope == "page" {
            "page"
        } else {
            "selection"
        };
        let normalized_side = if connector_side == "left" {
            "left"
        } else {
            "right"
        };

        let result = bridge::capture_command(
            &app,
            "applyOffpage",
            json!({
              "mode": normalized_mode,
              "scope": normalized_scope,
              "connectorSide": normalized_side,
              "selectedItems": selected_items
            }),
            300_000,
        )?;

        Ok(result.result.unwrap_or_else(|| {
            json!({
              "designName": "",
              "activePageName": "",
              "mode": normalized_mode,
              "scope": normalized_scope,
              "placedCount": 0,
              "skippedCount": 0,
              "failedCount": 0,
              "failures": [],
              "items": [],
              "message": "Capture bridge returned an empty off-page apply result."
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
    run_blocking_command(move || {
        let mode = string_field(&payload, "mode", "bmp").to_lowercase();
        let layer_class = string_field(&payload, "layerClass", "BOARD GEOMETRY");
        let layer_subclass = string_field(&payload, "layerSubclass", "DIMENSION");
        let pic_size_mm = number_field(&payload, "picSizeMm", 3.0);
        let x_mm = number_field(&payload, "xMm", 0.0);
        let y_mm = number_field(&payload, "yMm", 0.0);
        let neg = payload.get("neg").and_then(Value::as_bool).unwrap_or(false);
        let place_mode = if string_field(&payload, "placeMode", "pick").eq_ignore_ascii_case("xy") {
            "xy"
        } else {
            "pick"
        };

        if mode != "bmp" {
            return Err(CommandError::new(
                "SILK_TEXT_RUNTIME_DISABLED",
                "Runtime text-to-BMP in Allegro is disabled to avoid console popup.",
                "Please use BMP mode in the current Tauri cutover.",
            ));
        }

        let bmp_path = string_field(&payload, "bmpPath", "");
        if bmp_path.is_empty() {
            return Err(CommandError::new(
                "SILK_BMP_EMPTY",
                "BMP path is empty.",
                String::new(),
            ));
        }
        if !Path::new(&bmp_path).is_file() {
            return Err(CommandError::new(
                "SILK_BMP_NOT_FOUND",
                "BMP file does not exist.",
                bmp_path,
            ));
        }

        let cleanup_bmp = payload
            .get("cleanupBmp")
            .and_then(Value::as_bool)
            .unwrap_or(false);

        let mut expression = format!(
            "boomflow_Silk_PlaceBmp({} {} {} {} {} {} {} {})",
            bridge::to_skill_literal(&layer_class),
            bridge::to_skill_literal(&layer_subclass),
            pic_size_mm,
            if neg { "t" } else { "nil" },
            x_mm,
            y_mm,
            bridge::to_skill_path_literal(&bmp_path),
            bridge::to_skill_literal(place_mode),
        );
        if cleanup_bmp {
            expression = expression.trim_end_matches(')').to_string();
            expression.push(' ');
            expression.push_str(&bridge::to_skill_path_literal(&bmp_path));
            expression.push(')');
        }

        let result = bridge::execute_allegro_expression(
            &app,
            &expression,
            Some("silk"),
            Some("boomflow_Silk_PlaceBmp"),
            false,
            if place_mode == "pick" {
                300_000
            } else {
                45_000
            },
        )?;

        let result_text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        let status_text = result_text.to_uppercase();
        if status_text.contains("CANCEL") {
            return Err(CommandError::new(
                "SILK_PLACE_CANCELLED",
                "Silk placement was cancelled.",
                String::new(),
            ));
        }
        if status_text.contains("NIL")
            || status_text.contains("NO_PENDING")
            || status_text.contains("FAILED")
        {
            return Err(CommandError::new(
                "SILK_PLACE_RESULT_INVALID",
                "Silk placement failed in Allegro.",
                status_text,
            ));
        }
        Ok(())
    })
    .await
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
    run_blocking_command(move || {
        let pad_type = bridge::normalize_keyword(&string_field(&payload, "padType", "smd"));
        let pad_shape = bridge::normalize_keyword(&string_field(&payload, "padShape", "rectangle"));
        let hole_shape = bridge::normalize_keyword(&string_field(&payload, "holeShape", "circle"));
        let unit = bridge::normalize_keyword(&string_field(&payload, "unit", "mil"));
        let pad_name = string_field(&payload, "padName", "");
        let width = number_field(&payload, "width", 100.0);
        let height = number_field(&payload, "height", 80.0);
        let hole_diameter_1 = number_field(&payload, "holeDiameter1", 40.0);
        let hole_diameter_2 = number_field(&payload, "holeDiameter2", 60.0);
        let soldermask_expansion = number_field(&payload, "soldermaskExpansion", 4.0);
        let output_dir = string_field(&payload, "outputDir", "");

        if !["smd", "hole", "via"].contains(&pad_type.as_str()) {
            return Err(CommandError::new(
                "CREATE_PAD_TYPE_INVALID",
                "Pad type is invalid.",
                pad_type,
            ));
        }
        if !["mil", "mm"].contains(&unit.as_str()) {
            return Err(CommandError::new(
                "CREATE_PAD_UNIT_INVALID",
                "Unit is invalid.",
                unit,
            ));
        }
        if width <= 0.0 || height <= 0.0 {
            return Err(CommandError::new(
                "CREATE_PAD_SIZE_INVALID",
                "Pad width and height must be greater than 0.",
                String::new(),
            ));
        }
        if (pad_type == "hole" || pad_type == "via") && hole_diameter_1 <= 0.0 {
            return Err(CommandError::new(
                "CREATE_PAD_HOLE_INVALID",
                "Hole diameter must be greater than 0.",
                String::new(),
            ));
        }
        if !pad_name.is_empty()
            && !Regex::new(r#"^[^\\/:*?"<>|]+$"#)
                .expect("valid regex")
                .is_match(&pad_name)
        {
            return Err(CommandError::new(
                "CREATE_PAD_NAME_INVALID",
                "Pad name contains invalid characters.",
                pad_name,
            ));
        }
        if output_dir.is_empty() {
            return Err(CommandError::new(
                "CREATE_PAD_OUTPUT_DIR_EMPTY",
                "Output directory is empty.",
                String::new(),
            ));
        }
        if !Path::new(&output_dir).is_dir() {
            return Err(CommandError::new(
                "CREATE_PAD_OUTPUT_DIR_NOT_FOUND",
                "Output directory does not exist.",
                output_dir,
            ));
        }

        let expected_pad_file_path = if pad_name.is_empty() {
            String::new()
        } else {
            Path::new(&output_dir)
                .join(format!("{pad_name}.pad"))
                .to_string_lossy()
                .to_string()
        };
        if !expected_pad_file_path.is_empty() && Path::new(&expected_pad_file_path).is_file() {
            return Ok(json!({
              "ok": true,
              "via": "local",
              "status": "EXISTS",
              "result": expected_pad_file_path,
              "filePath": expected_pad_file_path,
              "alreadyExists": true
            }));
        }

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_CreatePad",
            vec![
                Value::String(pad_type),
                Value::String(pad_shape),
                Value::String(hole_shape),
                Value::String(pad_name.clone()),
                Value::String(unit),
                json!(width),
                json!(height),
                json!(hole_diameter_1),
                json!(hole_diameter_2),
                json!(soldermask_expansion),
                Value::String(bridge::to_skill_path(&output_dir)),
            ],
            Some("create_pad"),
            false,
            90_000,
        )?;

        let raw_result = result.result.clone().unwrap_or(Value::Null);
        let normalized_text = bridge::normalize_skill_result_text(&raw_result);
        let is_existing = normalized_text.to_uppercase().starts_with("EXISTS:");
        let result_path_text = if is_existing {
            normalized_text["EXISTS:".len()..].trim().to_string()
        } else {
            normalized_text
        };
        let created_path =
            bridge::normalize_skill_result_path(&Value::String(result_path_text.clone()));
        if result_path_text.trim().is_empty()
            || bridge::is_skill_nil_like(&Value::String(created_path.clone()))
        {
            return Err(CommandError::new(
                "CREATE_PAD_RESULT_EMPTY",
                "Pad creation did not return a generated file path.",
                String::new(),
            ));
        }
        if is_existing {
            return Ok(json!({
              "ok": result.ok,
              "via": result.via,
              "status": result.status,
              "result": result.result,
              "filePath": created_path,
              "alreadyExists": true
            }));
        }
        if !Path::new(&created_path).is_file() {
            if !expected_pad_file_path.is_empty() && Path::new(&expected_pad_file_path).is_file() {
                return Ok(json!({
                  "ok": result.ok,
                  "via": result.via,
                  "status": result.status,
                  "result": result.result,
                  "filePath": expected_pad_file_path,
                  "alreadyExists": true
                }));
            }
            return Err(CommandError::new(
                "CREATE_PAD_FILE_MISSING",
                "Pad file was not found after creation.",
                format!("resolved={}; normalized={}", created_path, result_path_text),
            ));
        }

        Ok(json!({
          "ok": result.ok,
          "via": result.via,
          "status": result.status,
          "result": result.result,
          "filePath": created_path
        }))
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
    run_blocking_command(move || {
        let part_name = string_field(&payload, "partName", "");
        let output_dir = string_field(&payload, "outputDir", "");
        let package_type = string_field(&payload, "packageType", "");
        if part_name.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Part name is required.",
                String::new(),
            ));
        }
        if output_dir.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Output directory is required.",
                String::new(),
            ));
        }
        if package_type.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Package type is required.",
                String::new(),
            ));
        }

        let output_dir_skill = bridge::to_skill_path(&output_dir);
        let pins_json = serde_json::to_string(payload.get("pins").unwrap_or(&Value::Array(vec![])))
            .map_err(|error| {
                CommandError::new(
                    "CREATE_FOOTPRINT_SERIALIZE_FAILED",
                    "Failed to serialize footprint pins.",
                    error.to_string(),
                )
            })?;
        let settings_state = settings::read_settings(&app);
        let tools_bin_dir = Path::new(&settings_state.allegro_exe)
            .parent()
            .map(|path| path.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();

        let result = bridge::execute_allegro_command(
            &app,
            "boomflow_CreateFootprint",
            vec![
                Value::String(package_type),
                Value::String(string_field(&payload, "pinArrangement", "dual")),
                Value::String(part_name),
                Value::String(output_dir_skill),
                json!(number_field(&payload, "bodyLengthMm", 0.0)),
                json!(number_field(&payload, "bodyWidthMm", 0.0)),
                json!(number_field(&payload, "padLengthMm", 0.0)),
                json!(number_field(&payload, "padWidthMm", 0.0)),
                json!(number_field(&payload, "pitchMm", 0.0)),
                json!(number_field(&payload, "padSpacingMm", 0.0)),
                json!(number_field(&payload, "pinCount", 2.0)),
                json!(number_field(&payload, "soldermaskExpansionMm", 0.05)),
                json!(payload
                    .get("hasExposedPad")
                    .and_then(Value::as_bool)
                    .unwrap_or(false) as i32),
                json!(number_field(&payload, "exposedPadLengthMm", 0.0)),
                json!(number_field(&payload, "exposedPadWidthMm", 0.0)),
                Value::String(pins_json),
                Value::String(tools_bin_dir),
            ],
            Some("create_library"),
            false,
            120_000,
        )?;

        let result_text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        let file_path = bridge::normalize_skill_result_path(&Value::String(result_text.clone()));
        if file_path.is_empty() || !Path::new(&file_path).is_file() {
            return Err(CommandError::new(
                "CREATE_FOOTPRINT_FILE_MISSING",
                "Footprint file was not created.",
                format!("resolved={}", file_path),
            ));
        }
        Ok(json!({
          "ok": result.ok,
          "via": result.via,
          "status": result.status,
          "result": result.result,
          "filePath": file_path
        }))
    })
    .await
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
