// ai-recognizer.cjs
const https = require("https");

// Provider presets: { baseUrl, defaultModel, apiFormat, supportsVision }
// apiFormat: "claude" uses Anthropic message format, "openai" uses OpenAI chat/completions format
const PROVIDER_PRESETS = {
  claude:   { baseUrl: "https://api.anthropic.com/v1/messages",                              defaultModel: "claude-sonnet-4-20250514", apiFormat: "claude",  supportsVision: true },
  openai:   { baseUrl: "https://api.openai.com/v1/chat/completions",                         defaultModel: "gpt-4o",                   apiFormat: "openai",  supportsVision: true },
  doubao:   { baseUrl: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",            defaultModel: "doubao-1.5-thinking-pro-vision",  apiFormat: "openai",  supportsVision: true },
  qwen:     { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",  defaultModel: "qwen-vl-max",              apiFormat: "openai",  supportsVision: true },
  zhipu:    { baseUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions",               defaultModel: "glm-4v-flash",             apiFormat: "openai",  supportsVision: true },
  custom:   { baseUrl: "",                                                                    defaultModel: "",                         apiFormat: "openai",  supportsVision: true },
};

const SYSTEM_PROMPT = `You are an expert electronics engineer analyzing a datasheet or pin diagram image.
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
- Return ONLY the JSON object, no other text`;

/**
 * Recognize pin table and package info from an image using AI vision.
 * @param {Object} options
 * @param {string} options.provider - "claude" or "openai"
 * @param {string} options.apiKey - API key for the selected provider
 * @param {Array<{base64: string, mimeType: string}>} [options.images] - Array of images (new multi-image format)
 * @param {string} [options.imageBase64] - Base64-encoded image data (legacy single-image format)
 * @param {string} [options.mimeType] - Image MIME type (legacy single-image format)
 * @param {string} [options.model] - Optional model override
 * @returns {Promise<Object>} Parsed recognition result
 */
async function recognizeFromImage({ provider, apiKey, images, imageBase64, mimeType, model, baseUrl }) {
  if (!apiKey) throw new Error("API key is required.");

  // Normalize: support both new (images array) and legacy (single imageBase64) format
  let imageList = images;
  if (!imageList || imageList.length === 0) {
    if (!imageBase64) throw new Error("Image data is required.");
    imageList = [{ base64: imageBase64, mimeType: mimeType || "image/png" }];
  }

  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;
  const url = baseUrl || preset.baseUrl;
  const modelName = model || preset.defaultModel;

  if (!url) throw new Error(`No API URL configured for provider: ${provider}`);

  if (!preset.supportsVision) {
    throw new Error(`${provider} does not support vision/image input. Please use Claude, OpenAI, Qwen (通义千问), or Zhipu (智谱 GLM) for image recognition.`);
  }

  if (preset.apiFormat === "claude") {
    return recognizeWithClaude(apiKey, imageList, modelName, url);
  } else {
    return recognizeWithOpenAI(apiKey, imageList, modelName, url);
  }
}

async function recognizeWithClaude(apiKey, imageList, model, apiUrl) {
  // Build content blocks for each image
  const fileBlocks = imageList.map((img) => {
    const mediaType = img.mimeType || "image/png";
    const isPdf = mediaType === "application/pdf";
    return isPdf
      ? {
          type: "document",
          source: {
            type: "base64",
            media_type: "application/pdf",
            data: img.base64,
          },
        }
      : {
          type: "image",
          source: {
            type: "base64",
            media_type: mediaType,
            data: img.base64,
          },
        };
  });

  const hasPdf = imageList.some((img) => (img.mimeType || "").includes("pdf"));
  const imageCount = imageList.length;
  const textSuffix = imageCount === 1
    ? `Analyze this ${hasPdf ? "PDF document" : "image"} and extract the pin information and package details.`
    : `Analyze these ${imageCount} ${hasPdf ? "documents/images" : "images"} together and extract the pin information and package details. The images may show different pages of the same datasheet (e.g., pin table on one page, dimensions on another).`;

  const body = {
    model: model || "claude-sonnet-4-20250514",
    max_tokens: 8192,
    messages: [
      {
        role: "user",
        content: [
          ...fileBlocks,
          {
            type: "text",
            text: SYSTEM_PROMPT + "\n\n" + textSuffix,
          },
        ],
      },
    ],
  };

  const response = await postJson(apiUrl, body, {
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "Content-Type": "application/json",
  });

  // Extract text content from Claude response
  const textBlock = (response.content || []).find((b) => b.type === "text");
  if (!textBlock || !textBlock.text) {
    throw new Error("No text response from Claude.");
  }

  return parseAiResponse(textBlock.text);
}

async function recognizeWithOpenAI(apiKey, imageList, model, apiUrl) {
  // Build image_url blocks for each image
  const imageBlocks = imageList.map((img) => ({
    type: "image_url",
    image_url: { url: `data:${img.mimeType || "image/png"};base64,${img.base64}` },
  }));

  const imageCount = imageList.length;
  const textContent = imageCount === 1
    ? "Analyze this image and extract the pin information and package details."
    : `Analyze these ${imageCount} images together and extract the pin information and package details. The images may show different pages of the same datasheet (e.g., pin table on one page, dimensions on another).`;

  const body = {
    model: model || "gpt-4o",
    max_tokens: 8192,
    messages: [
      {
        role: "system",
        content: SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          ...imageBlocks,
          {
            type: "text",
            text: textContent,
          },
        ],
      },
    ],
  };

  const response = await postJson(apiUrl, body, {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  });

  const content = response.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("No response from OpenAI.");
  }

  return parseAiResponse(content);
}

/**
 * Parse the AI's text response into structured JSON.
 * Handles cases where the AI wraps JSON in markdown code blocks.
 */
function parseAiResponse(text) {
  let cleaned = text.trim();
  // Remove markdown code fences if present
  const jsonMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    cleaned = jsonMatch[1].trim();
  }
  // Try to find JSON object boundaries
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    const parsed = JSON.parse(cleaned);
    return validateAndNormalize(parsed);
  } catch (err) {
    throw new Error(`Failed to parse AI response as JSON: ${err.message}\nRaw: ${text.slice(0, 500)}`);
  }
}

/**
 * Validate and normalize the parsed result to match expected types.
 */
function validateAndNormalize(data) {
  const VALID_FUNCTIONS = ["VCC", "GND", "IO", "INPUT", "OUTPUT", "PASSIVE", "NC", "BIDIRECTIONAL", "POWER", "OPEN_COLLECTOR", "OPEN_EMITTER"];
  const VALID_SIDES = ["left", "right", "top", "bottom"];

  return {
    partName: typeof data.partName === "string" ? data.partName : null,
    packageType: typeof data.packageType === "string" ? data.packageType : null,
    pinCount: typeof data.pinCount === "number" ? data.pinCount : (Array.isArray(data.pins) ? data.pins.length : 0),
    dimensions: {
      bodyLengthMm: toNumberOrNull(data.dimensions?.bodyLengthMm),
      bodyWidthMm: toNumberOrNull(data.dimensions?.bodyWidthMm),
      padLengthMm: toNumberOrNull(data.dimensions?.padLengthMm),
      padWidthMm: toNumberOrNull(data.dimensions?.padWidthMm),
      pitchMm: toNumberOrNull(data.dimensions?.pitchMm),
    },
    pins: Array.isArray(data.pins)
      ? data.pins.map((pin) => ({
          pinNumber: String(pin.pinNumber || ""),
          pinName: String(pin.pinName || ""),
          pinFunction: VALID_FUNCTIONS.includes(pin.pinFunction) ? pin.pinFunction : "IO",
          side: VALID_SIDES.includes(pin.side) ? pin.side : "left",
        })).filter((p) => p.pinNumber)
      : [],
  };
}

function toNumberOrNull(value) {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// -- HTTP helper --

function postJson(url, body, headers) {
  return new Promise((resolve, reject) => {
    const parsed = new (require("url").URL)(url);
    const payload = JSON.stringify(body);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: "POST",
      headers: {
        ...headers,
        "Content-Length": Buffer.byteLength(payload),
      },
    };

    const req = https.request(reqOptions, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            const errMsg = parsed.error?.message || parsed.error?.type || data.slice(0, 200);
            reject(new Error(`API error (${res.statusCode}): ${errMsg}`));
          } else {
            resolve(parsed);
          }
        } catch {
          reject(new Error(`Invalid JSON from ${url}: ${data.slice(0, 200)}`));
        }
      });
    });

    req.on("error", reject);
    req.setTimeout(120_000, () => {
      req.destroy(new Error("AI recognition request timed out (120s)"));
    });
    req.write(payload);
    req.end();
  });
}

module.exports = { recognizeFromImage };
