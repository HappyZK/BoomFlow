//! Shared payload extraction, blocking-task orchestration, and SKILL JSON parsing helpers.

use serde_json::Value;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
    models::BridgeCommandResult,
};

pub async fn run_blocking_command<T, F>(task: F) -> CommandResult<T>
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

pub fn string_field(payload: &Value, key: &str, default: &str) -> String {
    payload
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or(default)
        .trim()
        .to_string()
}

pub fn number_field(payload: &Value, key: &str, default: f64) -> f64 {
    payload.get(key).and_then(Value::as_f64).unwrap_or(default)
}

pub fn bool_field(payload: &Value, key: &str, default: bool) -> bool {
    payload.get(key).and_then(Value::as_bool).unwrap_or(default)
}

pub fn parse_skill_json_result(result: &BridgeCommandResult) -> Result<Value, String> {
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

/// Parses a SKILL JSON object response and validates its boolean `ok` field,
/// mapping parse errors and `ok == false` payloads to structured `CommandError`s.
pub fn parse_skill_json_ok(
    result: &BridgeCommandResult,
    invalid_code: &str,
    invalid_msg: &str,
    failed_code: &str,
    failed_default_msg: &str,
) -> CommandResult<Value> {
    let parsed = parse_skill_json_result(result)
        .map_err(|detail| CommandError::new(invalid_code, invalid_msg, detail))?;
    if !parsed.get("ok").and_then(Value::as_bool).unwrap_or(false) {
        let err_msg = parsed
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or(failed_default_msg)
            .to_string();
        return Err(CommandError::new(failed_code, err_msg.clone(), err_msg));
    }
    Ok(parsed)
}

/// Unwraps SKILL JSON array results that may be double-encoded as a JSON string.
pub fn parse_skill_json_array(result: &BridgeCommandResult) -> Vec<Value> {
    let Some(raw) = result.result.as_ref() else {
        return Vec::new();
    };
    let text = bridge::normalize_skill_result_text(raw);
    if text.is_empty() {
        return Vec::new();
    }
    let first = serde_json::from_str::<Value>(&text).unwrap_or(Value::String(text));
    let parsed = if let Value::String(inner) = first {
        serde_json::from_str::<Value>(&inner).unwrap_or(Value::String(inner))
    } else {
        first
    };
    parsed.as_array().cloned().unwrap_or_default()
}
