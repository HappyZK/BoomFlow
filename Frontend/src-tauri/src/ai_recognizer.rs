use std::time::Duration;

use regex::Regex;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    error::{CommandError, CommandResult},
    models::SettingsState,
};

const REQUEST_TIMEOUT_SECS: u64 = 120;
const SYSTEM_PROMPT: &str = r#"You are an expert electronics engineer analyzing a datasheet or pin diagram image.
Extract the following information and return ONLY valid JSON (no markdown, no explanation):

{
  "partName": "string or null - the part number if visible",
  "packageType": "string or null - e.g. SOP-8, LQFP-48, QFN-32, 0402, BGA-256",
  "pinCount": number,
  "dimensions": {
    "bodyLengthMm": number or null,
    "bodyWidthMm": number or null,
    "padLengthMm": number or null,
    "padWidthMm": number or null,
    "pitchMm": number or null
  },
  "pins": [
    {
      "pinNumber": "string - e.g. '1', 'A1'",
      "pinName": "string - e.g. 'VCC', 'PA0', 'GND'",
      "pinFunction": "one of: VCC, GND, IO, INPUT, OUTPUT, PASSIVE, NC, BIDIRECTIONAL, POWER",
      "side": "one of: left, right, top, bottom"
    }
  ]
}

Rules:
- For pinFunction: use VCC for positive power pins, GND for ground pins, POWER for other power pins, IO for general I/O, INPUT for input-only, OUTPUT for output-only, NC for no-connect, PASSIVE for passive component pins
- Pin numbering: each pin MUST have a UNIQUE pinNumber (1, 2, 3, ...). Never repeat pin numbers.
- For side assignment, follow standard IC conventions:
  - Dual-row ICs (SOP, SSOP, DIP): pin 1 at top-left. Left side = pin 1 to N/2 (top to bottom), Right side = pin N/2+1 to N (bottom to top)
  - Quad ICs (QFP, QFN, LQFP): pin 1 at top-left. Counter-clockwise: Left = pin 1..N/4 (top to bottom), Bottom = next N/4 (left to right), Right = next N/4 (bottom to top), Top = last N/4 (right to left)
  - BGA: use "left" for all pins (grid layout)
  - Passive (2-pin): pin 1 = left, pin 2 = right
- If dimensions are not visible in the image, set them to null
- Extract ALL pins visible in the image. Every pin must have a unique pinNumber.
- Return ONLY the JSON object, no other text"#;

#[derive(Debug, Clone, Copy)]
enum ApiFormat {
    Claude,
    OpenAi,
}

#[derive(Debug, Clone, Copy)]
struct ProviderPreset {
    base_url: &'static str,
    default_model: &'static str,
    api_format: ApiFormat,
    supports_vision: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecognitionRequestPayload {
    #[serde(default)]
    images: Vec<RecognitionImagePayload>,
    image_base64: Option<String>,
    mime_type: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecognitionImagePayload {
    base64: String,
    mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRecognitionResult {
    pub part_name: Option<String>,
    pub package_type: Option<String>,
    pub pin_count: usize,
    pub dimensions: AiRecognitionDimensions,
    pub pins: Vec<AiRecognitionPin>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRecognitionDimensions {
    pub body_length_mm: Option<f64>,
    pub body_width_mm: Option<f64>,
    pub pad_length_mm: Option<f64>,
    pub pad_width_mm: Option<f64>,
    pub pitch_mm: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRecognitionPin {
    pub pin_number: String,
    pub pin_name: String,
    pub pin_function: String,
    pub side: String,
}

pub fn recognize_from_image(
    settings: &SettingsState,
    payload: Value,
) -> CommandResult<AiRecognitionResult> {
    let payload: RecognitionRequestPayload = serde_json::from_value(payload).map_err(|error| {
        CommandError::new(
            "INVALID_PARAM",
            "Invalid AI recognition payload.",
            error.to_string(),
        )
    })?;

    let images = normalize_images(payload)?;
    let provider = normalized_provider(&settings.ai_provider);
    let preset = provider_preset(&provider);
    let api_key = settings.ai_api_key.trim().to_string();
    if api_key.is_empty() {
        return Err(CommandError::new(
            "AI_NOT_CONFIGURED",
            "AI API key is not configured. Go to Settings to add your API key.",
            String::new(),
        ));
    }

    if !preset.supports_vision {
        return Err(CommandError::new(
            "AI_PROVIDER_UNSUPPORTED",
            "The selected AI provider does not support image recognition.",
            provider,
        ));
    }

    let api_url = if settings.ai_base_url.trim().is_empty() {
        preset.base_url.to_string()
    } else {
        settings.ai_base_url.trim().to_string()
    };
    if api_url.is_empty() {
        return Err(CommandError::new(
            "AI_PROVIDER_CONFIG_INVALID",
            "No API URL configured for the selected AI provider.",
            provider,
        ));
    }

    let model = if settings.ai_model.trim().is_empty() {
        preset.default_model.to_string()
    } else {
        settings.ai_model.trim().to_string()
    };
    if model.is_empty() {
        return Err(CommandError::new(
            "AI_PROVIDER_CONFIG_INVALID",
            "No model configured for the selected AI provider.",
            provider,
        ));
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .user_agent("BoomFlow/1.0")
        .build()
        .map_err(|error| {
            CommandError::new(
                "AI_CLIENT_INIT_FAILED",
                "Failed to initialize AI recognition client.",
                error.to_string(),
            )
        })?;

    match preset.api_format {
        ApiFormat::Claude => recognize_with_claude(&client, &api_key, &images, &model, &api_url),
        ApiFormat::OpenAi => recognize_with_openai(&client, &api_key, &images, &model, &api_url),
    }
}

fn normalize_images(
    payload: RecognitionRequestPayload,
) -> CommandResult<Vec<RecognitionImagePayload>> {
    let mut images = payload.images;
    if images.is_empty() {
        let Some(image_base64) = payload.image_base64.map(|value| value.trim().to_string()) else {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Image data is required.",
                String::new(),
            ));
        };
        if image_base64.is_empty() {
            return Err(CommandError::new(
                "INVALID_PARAM",
                "Image data is required.",
                String::new(),
            ));
        }
        images.push(RecognitionImagePayload {
            base64: image_base64,
            mime_type: Some(payload.mime_type.unwrap_or_else(|| "image/png".to_string())),
        });
    }

    let normalized = images
        .into_iter()
        .filter_map(|image| {
            let base64 = image.base64.trim().to_string();
            if base64.is_empty() {
                return None;
            }
            let mime_type = image
                .mime_type
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "image/png".to_string());
            Some(RecognitionImagePayload {
                base64,
                mime_type: Some(mime_type),
            })
        })
        .collect::<Vec<_>>();
    if normalized.is_empty() {
        return Err(CommandError::new(
            "INVALID_PARAM",
            "Image data is required.",
            String::new(),
        ));
    }
    Ok(normalized)
}

fn normalized_provider(provider: &str) -> String {
    let value = provider.trim().to_lowercase();
    if value.is_empty() {
        "claude".to_string()
    } else {
        value
    }
}

fn provider_preset(provider: &str) -> ProviderPreset {
    match provider {
        "claude" => ProviderPreset {
            base_url: "https://api.anthropic.com/v1/messages",
            default_model: "claude-sonnet-4-20250514",
            api_format: ApiFormat::Claude,
            supports_vision: true,
        },
        "openai" => ProviderPreset {
            base_url: "https://api.openai.com/v1/chat/completions",
            default_model: "gpt-4o",
            api_format: ApiFormat::OpenAi,
            supports_vision: true,
        },
        "doubao" => ProviderPreset {
            base_url: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
            default_model: "doubao-1.5-thinking-pro-vision",
            api_format: ApiFormat::OpenAi,
            supports_vision: true,
        },
        "qwen" => ProviderPreset {
            base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
            default_model: "qwen-vl-max",
            api_format: ApiFormat::OpenAi,
            supports_vision: true,
        },
        "zhipu" => ProviderPreset {
            base_url: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
            default_model: "glm-4v-flash",
            api_format: ApiFormat::OpenAi,
            supports_vision: true,
        },
        "custom" => ProviderPreset {
            base_url: "",
            default_model: "",
            api_format: ApiFormat::OpenAi,
            supports_vision: true,
        },
        _ => provider_preset("custom"),
    }
}

fn recognize_with_claude(
    client: &Client,
    api_key: &str,
    images: &[RecognitionImagePayload],
    model: &str,
    api_url: &str,
) -> CommandResult<AiRecognitionResult> {
    let mut content = images
        .iter()
        .map(|image| {
            let mime_type = image.mime_type.as_deref().unwrap_or("image/png");
            if mime_type == "application/pdf" {
                json!({
                    "type": "document",
                    "source": {
                        "type": "base64",
                        "media_type": "application/pdf",
                        "data": image.base64
                    }
                })
            } else {
                json!({
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": mime_type,
                        "data": image.base64
                    }
                })
            }
        })
        .collect::<Vec<_>>();

    let has_pdf = images
        .iter()
        .any(|image| image.mime_type.as_deref().unwrap_or("").contains("pdf"));
    let text_suffix = if images.len() == 1 {
        format!(
            "Analyze this {} and extract the pin information and package details.",
            if has_pdf { "PDF document" } else { "image" }
        )
    } else {
        format!(
            "Analyze these {} {} together and extract the pin information and package details. The images may show different pages of the same datasheet (for example pin table on one page and dimensions on another).",
            images.len(),
            if has_pdf { "documents/images" } else { "images" }
        )
    };
    content.push(json!({
        "type": "text",
        "text": format!("{SYSTEM_PROMPT}\n\n{text_suffix}")
    }));

    let body = json!({
        "model": model,
        "max_tokens": 8192,
        "messages": [
            {
                "role": "user",
                "content": content
            }
        ]
    });
    let response = post_json(
        client,
        api_url,
        &body,
        &[
            ("x-api-key", api_key.to_string()),
            ("anthropic-version", "2023-06-01".to_string()),
        ],
    )?;
    let text = extract_claude_text(&response).ok_or_else(|| {
        CommandError::new(
            "AI_RECOGNITION_RESPONSE_INVALID",
            "No text response was returned by Claude.",
            String::new(),
        )
    })?;
    parse_ai_response(&text)
}

fn recognize_with_openai(
    client: &Client,
    api_key: &str,
    images: &[RecognitionImagePayload],
    model: &str,
    api_url: &str,
) -> CommandResult<AiRecognitionResult> {
    let mut content = images
        .iter()
        .map(|image| {
            let mime_type = image.mime_type.as_deref().unwrap_or("image/png");
            json!({
                "type": "image_url",
                "image_url": {
                    "url": format!("data:{mime_type};base64,{}", image.base64)
                }
            })
        })
        .collect::<Vec<_>>();

    let text_prompt = if images.len() == 1 {
        "Analyze this image and extract the pin information and package details.".to_string()
    } else {
        format!(
            "Analyze these {} images together and extract the pin information and package details. The images may show different pages of the same datasheet (for example pin table on one page and dimensions on another).",
            images.len()
        )
    };
    content.push(json!({
        "type": "text",
        "text": text_prompt
    }));

    let body = json!({
        "model": model,
        "max_tokens": 8192,
        "messages": [
            {
                "role": "system",
                "content": SYSTEM_PROMPT
            },
            {
                "role": "user",
                "content": content
            }
        ]
    });
    let response = post_json(
        client,
        api_url,
        &body,
        &[("Authorization", format!("Bearer {api_key}"))],
    )?;
    let text = extract_openai_text(&response).ok_or_else(|| {
        CommandError::new(
            "AI_RECOGNITION_RESPONSE_INVALID",
            "No text response was returned by the AI provider.",
            String::new(),
        )
    })?;
    parse_ai_response(&text)
}

fn post_json(
    client: &Client,
    url: &str,
    body: &Value,
    headers: &[(&str, String)],
) -> CommandResult<Value> {
    let mut request = client.post(url).json(body);
    for (name, value) in headers {
        request = request.header(*name, value);
    }

    let response = request.send().map_err(|error| {
        CommandError::new(
            "AI_RECOGNITION_REQUEST_FAILED",
            "AI recognition request failed.",
            error.to_string(),
        )
    })?;
    let status = response.status();
    let text = response.text().map_err(|error| {
        CommandError::new(
            "AI_RECOGNITION_RESPONSE_INVALID",
            "Failed to read AI recognition response.",
            error.to_string(),
        )
    })?;

    let parsed = serde_json::from_str::<Value>(&text).map_err(|error| {
        CommandError::new(
            "AI_RECOGNITION_RESPONSE_INVALID",
            "AI provider returned invalid JSON.",
            format!("{}; raw={}", error, truncate_for_detail(&text, 500)),
        )
    })?;
    if !status.is_success() {
        return Err(CommandError::new(
            "AI_RECOGNITION_REQUEST_FAILED",
            format!("AI provider returned HTTP {}.", status.as_u16()),
            extract_error_message(&parsed, &text),
        ));
    }

    Ok(parsed)
}

fn extract_claude_text(response: &Value) -> Option<String> {
    response
        .get("content")
        .and_then(Value::as_array)?
        .iter()
        .find(|item| item.get("type").and_then(Value::as_str) == Some("text"))
        .and_then(|item| item.get("text").and_then(Value::as_str))
        .map(ToString::to_string)
}

fn extract_openai_text(response: &Value) -> Option<String> {
    let content = response.pointer("/choices/0/message/content")?;
    if let Some(text) = content.as_str() {
        return Some(text.to_string());
    }

    let mut chunks = Vec::new();
    for item in content.as_array().into_iter().flatten() {
        if let Some(text) = item.get("text").and_then(Value::as_str) {
            chunks.push(text.to_string());
            continue;
        }
        if let Some(text) = item.pointer("/text/value").and_then(Value::as_str) {
            chunks.push(text.to_string());
        }
    }
    if chunks.is_empty() {
        None
    } else {
        Some(chunks.join("\n"))
    }
}

fn parse_ai_response(text: &str) -> CommandResult<AiRecognitionResult> {
    let fence_regex = Regex::new(r"```(?:json)?\s*([\s\S]*?)```").expect("valid regex");
    let mut cleaned = text.trim().to_string();
    if let Some(captures) = fence_regex.captures(&cleaned) {
        if let Some(value) = captures.get(1) {
            cleaned = value.as_str().trim().to_string();
        }
    }

    if let (Some(first_brace), Some(last_brace)) = (cleaned.find('{'), cleaned.rfind('}')) {
        if last_brace > first_brace {
            cleaned = cleaned[first_brace..=last_brace].to_string();
        }
    }

    let parsed = serde_json::from_str::<Value>(&cleaned).map_err(|error| {
        CommandError::new(
            "AI_RECOGNITION_PARSE_FAILED",
            "Failed to parse AI response as JSON.",
            format!("{}; raw={}", error, truncate_for_detail(text, 500)),
        )
    })?;
    Ok(validate_and_normalize(&parsed))
}

fn validate_and_normalize(value: &Value) -> AiRecognitionResult {
    let pins = value
        .get("pins")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| {
            let pin_number = item
                .get("pinNumber")
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or_default()
                .to_string();
            if pin_number.is_empty() {
                return None;
            }
            let pin_name = item
                .get("pinName")
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or_default()
                .to_string();
            let pin_function = normalize_pin_function(
                item.get("pinFunction")
                    .and_then(Value::as_str)
                    .unwrap_or("IO"),
            );
            let side = normalize_side(item.get("side").and_then(Value::as_str).unwrap_or("left"));
            Some(AiRecognitionPin {
                pin_number,
                pin_name,
                pin_function,
                side,
            })
        })
        .collect::<Vec<_>>();

    AiRecognitionResult {
        part_name: value
            .get("partName")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToString::to_string),
        package_type: value
            .get("packageType")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToString::to_string),
        pin_count: to_usize(value.get("pinCount")).unwrap_or(pins.len()),
        dimensions: AiRecognitionDimensions {
            body_length_mm: to_number_or_null(value.pointer("/dimensions/bodyLengthMm")),
            body_width_mm: to_number_or_null(value.pointer("/dimensions/bodyWidthMm")),
            pad_length_mm: to_number_or_null(value.pointer("/dimensions/padLengthMm")),
            pad_width_mm: to_number_or_null(value.pointer("/dimensions/padWidthMm")),
            pitch_mm: to_number_or_null(value.pointer("/dimensions/pitchMm")),
        },
        pins,
    }
}

fn normalize_pin_function(value: &str) -> String {
    match value.trim().to_uppercase().as_str() {
        "VCC" => "VCC".to_string(),
        "GND" => "GND".to_string(),
        "IO" => "IO".to_string(),
        "INPUT" => "INPUT".to_string(),
        "OUTPUT" => "OUTPUT".to_string(),
        "PASSIVE" => "PASSIVE".to_string(),
        "NC" => "NC".to_string(),
        "BIDIRECTIONAL" => "BIDIRECTIONAL".to_string(),
        "POWER" => "POWER".to_string(),
        "OPEN_COLLECTOR" => "OPEN_COLLECTOR".to_string(),
        "OPEN_EMITTER" => "OPEN_EMITTER".to_string(),
        _ => "IO".to_string(),
    }
}

fn normalize_side(value: &str) -> String {
    match value.trim().to_lowercase().as_str() {
        "left" => "left".to_string(),
        "right" => "right".to_string(),
        "top" => "top".to_string(),
        "bottom" => "bottom".to_string(),
        _ => "left".to_string(),
    }
}

fn to_number_or_null(value: Option<&Value>) -> Option<f64> {
    let value = value?;
    if value.is_null() {
        return None;
    }
    if let Some(number) = value.as_f64() {
        return Some(number);
    }
    value
        .as_str()
        .and_then(|text| text.trim().parse::<f64>().ok())
        .filter(|number| number.is_finite())
}

fn to_usize(value: Option<&Value>) -> Option<usize> {
    let value = value?;
    if let Some(number) = value.as_u64() {
        return Some(number as usize);
    }
    if let Some(number) = value.as_i64() {
        return usize::try_from(number).ok();
    }
    if let Some(number) = value.as_f64() {
        if number.is_finite() && number >= 0.0 && number.fract() == 0.0 {
            return Some(number as usize);
        }
    }
    value
        .as_str()
        .and_then(|text| text.trim().parse::<usize>().ok())
}

fn extract_error_message(parsed: &Value, raw: &str) -> String {
    parsed
        .pointer("/error/message")
        .and_then(Value::as_str)
        .or_else(|| parsed.pointer("/error/type").and_then(Value::as_str))
        .or_else(|| parsed.get("message").and_then(Value::as_str))
        .map(ToString::to_string)
        .unwrap_or_else(|| truncate_for_detail(raw, 200))
}

fn truncate_for_detail(text: &str, limit: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= limit {
        trimmed.to_string()
    } else {
        let truncated = trimmed.chars().take(limit).collect::<String>();
        format!("{truncated}...")
    }
}
