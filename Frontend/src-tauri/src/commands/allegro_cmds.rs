//! Allegro PCB utility, export, symbol, and package management commands.

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
    models::BridgeCommandResult,
    util::{number_field, parse_skill_json_array, run_blocking_command, string_field},
};

fn validate_allegro_result(
    result: &BridgeCommandResult,
    err_code: &str,
    err_msg: &str,
    failed_prefix: Option<&str>,
) -> CommandResult<()> {
    if result
        .result
        .as_ref()
        .map(bridge::is_skill_nil_like)
        .unwrap_or(false)
    {
        return Err(CommandError::new(err_code, err_msg, String::new()));
    }
    if let Some(prefix) = failed_prefix {
        let text = result
            .result
            .as_ref()
            .map(bridge::normalize_skill_result_text)
            .unwrap_or_default();
        if text.to_uppercase().starts_with(prefix) {
            return Err(CommandError::new(
                err_code,
                err_msg,
                text[prefix.len()..].trim().to_string(),
            ));
        }
    }
    Ok(())
}

fn execute_package_action(
    app: &AppHandle,
    payload: &Value,
    empty_code: &str,
    skill_fn: &str,
    timeout_ms: u64,
) -> CommandResult<()> {
    let package_id = string_field(payload, "packageId", "");
    if package_id.is_empty() {
        return Err(CommandError::new(
            empty_code,
            "Package ID is empty.",
            String::new(),
        ));
    }
    let expression = format!("{}({})", skill_fn, bridge::to_skill_literal(&package_id));
    let _ = bridge::execute_allegro_expression(
        app,
        &expression,
        Some("package_manager"),
        Some(skill_fn),
        false,
        timeout_ms,
    )?;
    Ok(())
}

#[tauri::command]
pub async fn auto_via(app: AppHandle, payload: Value) -> CommandResult<BridgeCommandResult> {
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
        validate_allegro_result(
            &result,
            "AUTO_VIA_RESULT_INVALID",
            "Auto via execution failed in Allegro.",
            Some("AUTO_VIA_FAILED:"),
        )?;
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn quick_grids(app: AppHandle, payload: Value) -> CommandResult<BridgeCommandResult> {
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
        validate_allegro_result(
            &result,
            "QUICK_GRIDS_RESULT_INVALID",
            "Quick grids execution failed in Allegro.",
            Some("QUICK_GRIDS_FAILED:"),
        )?;
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn quick_export(app: AppHandle, payload: Value) -> CommandResult<BridgeCommandResult> {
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
        validate_allegro_result(
            &result,
            "QUICK_EXPORT_RESULT_INVALID",
            "Quick export execution failed in Allegro.",
            Some("QUICK_EXPORT_FAILED:"),
        )?;
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn add_dyn_shape(app: AppHandle, payload: Value) -> CommandResult<BridgeCommandResult> {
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
        validate_allegro_result(
            &result,
            "ADD_DYN_SHAPE_RESULT_INVALID",
            "Dynamic shape creation failed in Allegro.",
            None,
        )?;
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
        Ok(parse_skill_json_array(&result)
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
        Ok(parse_skill_json_array(&result))
    })
    .await
}

#[tauri::command]
pub async fn install_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        execute_package_action(
            &app,
            &payload,
            "INSTALL_PACKAGE_ID_EMPTY",
            "boomflow_InstallPackage",
            120_000,
        )
    })
    .await
}

#[tauri::command]
pub async fn uninstall_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        execute_package_action(
            &app,
            &payload,
            "UNINSTALL_PACKAGE_ID_EMPTY",
            "boomflow_UninstallPackage",
            60_000,
        )
    })
    .await
}

#[tauri::command]
pub async fn update_package(app: AppHandle, payload: Value) -> CommandResult<()> {
    run_blocking_command(move || {
        execute_package_action(
            &app,
            &payload,
            "UPDATE_PACKAGE_ID_EMPTY",
            "boomflow_UpdatePackage",
            120_000,
        )
    })
    .await
}
