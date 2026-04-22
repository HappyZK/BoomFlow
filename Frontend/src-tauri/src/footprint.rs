use std::path::Path;

use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
    settings,
};

pub fn create_footprint(app: &AppHandle, payload: &Value) -> CommandResult<Value> {
    let part_name = string_field(payload, "partName", "");
    let output_dir = string_field(payload, "outputDir", "");
    let package_type = string_field(payload, "packageType", "");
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
    let settings_state = settings::read_settings(app);
    let tools_bin_dir = Path::new(&settings_state.allegro_exe)
        .parent()
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();

    let result = bridge::execute_allegro_command(
        app,
        "boomflow_CreateFootprint",
        vec![
            Value::String(package_type),
            Value::String(string_field(payload, "pinArrangement", "dual")),
            Value::String(part_name),
            Value::String(output_dir_skill),
            json!(number_field(payload, "bodyLengthMm", 0.0)),
            json!(number_field(payload, "bodyWidthMm", 0.0)),
            json!(number_field(payload, "padLengthMm", 0.0)),
            json!(number_field(payload, "padWidthMm", 0.0)),
            json!(number_field(payload, "pitchMm", 0.0)),
            json!(number_field(payload, "padSpacingMm", 0.0)),
            json!(number_field(payload, "pinCount", 2.0)),
            json!(number_field(payload, "soldermaskExpansionMm", 0.05)),
            json!(payload
                .get("hasExposedPad")
                .and_then(Value::as_bool)
                .unwrap_or(false) as i32),
            json!(number_field(payload, "exposedPadLengthMm", 0.0)),
            json!(number_field(payload, "exposedPadWidthMm", 0.0)),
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
