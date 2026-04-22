use std::path::Path;

use regex::Regex;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
};

pub fn create_pad(app: &AppHandle, payload: &Value) -> CommandResult<Value> {
    let pad_type = bridge::normalize_keyword(&string_field(payload, "padType", "smd"));
    let pad_shape = bridge::normalize_keyword(&string_field(payload, "padShape", "rectangle"));
    let hole_shape = bridge::normalize_keyword(&string_field(payload, "holeShape", "circle"));
    let unit = bridge::normalize_keyword(&string_field(payload, "unit", "mil"));
    let pad_name = string_field(payload, "padName", "");
    let width = number_field(payload, "width", 100.0);
    let height = number_field(payload, "height", 80.0);
    let hole_diameter_1 = number_field(payload, "holeDiameter1", 40.0);
    let hole_diameter_2 = number_field(payload, "holeDiameter2", 60.0);
    let soldermask_expansion = number_field(payload, "soldermaskExpansion", 4.0);
    let output_dir = string_field(payload, "outputDir", "");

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
        app,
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
