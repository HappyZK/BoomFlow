use std::path::Path;

use serde_json::Value;
use tauri::AppHandle;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
};

pub fn place_silk(app: &AppHandle, payload: &Value) -> CommandResult<()> {
    let mode = string_field(payload, "mode", "bmp").to_lowercase();
    let layer_class = string_field(payload, "layerClass", "BOARD GEOMETRY");
    let layer_subclass = string_field(payload, "layerSubclass", "DIMENSION");
    let pic_size_mm = number_field(payload, "picSizeMm", 3.0);
    let x_mm = number_field(payload, "xMm", 0.0);
    let y_mm = number_field(payload, "yMm", 0.0);
    let mirror = payload
        .get("mirror")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let neg = payload.get("neg").and_then(Value::as_bool).unwrap_or(false);
    let place_mode = if string_field(payload, "placeMode", "pick").eq_ignore_ascii_case("xy") {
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

    let bmp_path = string_field(payload, "bmpPath", "");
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

    let cleanup_literal = if cleanup_bmp {
        bridge::to_skill_path_literal(&bmp_path)
    } else {
        "nil".to_string()
    };

    let expression = format!(
        "boomflow_Silk_PlaceBmp({} {} {} {} {} {} {} {} {} {})",
        bridge::to_skill_literal(&layer_class),
        bridge::to_skill_literal(&layer_subclass),
        pic_size_mm,
        if neg { "t" } else { "nil" },
        x_mm,
        y_mm,
        bridge::to_skill_path_literal(&bmp_path),
        bridge::to_skill_literal(place_mode),
        cleanup_literal,
        if mirror { "t" } else { "nil" },
    );

    let result = bridge::execute_allegro_expression(
        app,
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
