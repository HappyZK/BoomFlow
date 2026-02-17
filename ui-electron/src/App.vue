<template>
  <main class="notion-shell">
    <header class="topbar">
      <div class="topbar-left">
        <div class="window-dots">
          <span></span>
          <span></span>
          <span></span>
        </div>
        <button type="button" class="icon-btn" disabled>&lt;</button>
        <button type="button" class="icon-btn" disabled>&gt;</button>
        <p class="workspace-name">GTOpen</p>
      </div>
      <div class="topbar-right">
        <span class="top-chip">{{ busy ? "Running" : "Idle" }}</span>
        <span class="top-chip soft">Electron + Allegro SKILL</span>
      </div>
    </header>

    <section class="workspace-grid">
      <aside class="left-sidebar">
        <div class="sidebar-scroll">
          <div class="sidebar-brand">
            <span class="brand-icon">+</span>
            <p class="brand-title">GTOpen Control</p>
          </div>

          <section class="nav-group">
            <p class="nav-title">Quick Actions</p>
            <button type="button" class="nav-item" :disabled="busy" @click="runInstall">
              Install GTOpen
            </button>
            <button type="button" class="nav-item" :disabled="busy" @click="runLoad">
              Load GTOpen
            </button>
            <button type="button" class="nav-item" :disabled="busy" @click="runDiagnose">
              Environment Check
            </button>
          </section>

          <section class="sidebar-card">
            <h3>Runtime Settings</h3>

            <label for="allegroExe">Allegro executable</label>
            <div class="control-row">
              <input
                id="allegroExe"
                v-model="form.allegroExe"
                type="text"
                placeholder="C:\\Cadence\\SPB_17.4\\tools\\bin\\allegro.exe"
              />
              <button type="button" class="ghost-btn" :disabled="busy" @click="pickExecutable">
                Browse
              </button>
            </div>

            <label for="workDir">Design working directory</label>
            <div class="control-row">
              <input
                id="workDir"
                v-model="form.designWorkingDir"
                type="text"
                placeholder="E:\\PCB_Project\\board"
              />
              <button type="button" class="ghost-btn" :disabled="busy" @click="pickFolder">
                Browse
              </button>
            </div>

            <div class="btn-row">
              <button type="button" class="ghost-btn" :disabled="busy" @click="saveSettings">
                Save
              </button>
              <button type="button" class="ghost-btn" :disabled="busy" @click="runDiagnose">
                Diagnose
              </button>
            </div>
          </section>

          <section class="sidebar-card">
            <h3>Run SKILL Command</h3>
            <div class="btn-row">
              <button type="button" :disabled="busy" @click="runInstall">Install</button>
              <button type="button" :disabled="busy" @click="runLoad">Load</button>
            </div>
            <label for="skillCmdMain">Command</label>
            <div class="control-row">
              <input
                id="skillCmdMain"
                v-model="skillCommand"
                type="text"
                placeholder="gt_calculator_main"
              />
              <button type="button" :disabled="busy" @click="runSkillCommand">Run</button>
            </div>
          </section>
        </div>
      </aside>

      <section class="doc-column">
        <div class="doc-scroll">
          <div class="doc-cover"></div>
          <article class="doc-page">
            <div class="doc-icon">+</div>
            <h1>GTOpen Desktop</h1>

            <div class="doc-two-col">
              <section>
                <h2>What this page controls</h2>
                <ul class="link-list">
                  <li>Allegro executable path and project working directory</li>
                  <li>Install, load, and run custom SKILL commands</li>
                  <li>Logo generation and placement without SKILL forms</li>
                </ul>
              </section>
              <section>
                <h2>Execution flow</h2>
                <p>
                  Renderer invokes preload API, main process validates environment, then starts Allegro with a
                  temporary script and streams logs back into this UI.
                </p>
              </section>
            </div>

            <section class="roadmap-block">
              <h2>Command presets</h2>
              <div class="db-toolbar">
                <span class="view-chip active">Calculator</span>
                <span class="view-chip">Create Pad</span>
                <span class="view-chip">Auto Via</span>
                <span class="view-chip">Export Symbol</span>
              </div>
              <table class="roadmap-table">
                <thead>
                  <tr>
                    <th>Command</th>
                    <th>Purpose</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>gt_calculator_main</td>
                    <td>Open GTOpen calculator tool</td>
                    <td><span class="pill ok">ready</span></td>
                  </tr>
                  <tr>
                    <td>gtopen_create_pad</td>
                    <td>Create pad with configured options</td>
                    <td><span class="pill ok">ready</span></td>
                  </tr>
                  <tr>
                    <td>gtopen_AutoVia</td>
                    <td>Auto place ground vias</td>
                    <td><span class="pill plan">depends on board</span></td>
                  </tr>
                  <tr>
                    <td>gtopen_Export_Symbol</td>
                    <td>Export symbol from current design</td>
                    <td><span class="pill idle">manual trigger</span></td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section class="block-card">
              <div class="block-head">
                <h2>Silk Tool</h2>
                <p>Logo Silk (No SKILL Form)</p>
              </div>

              <div class="form-grid two">
                <div>
                  <label for="logoMode">Mode</label>
                  <select id="logoMode" v-model="logo.mode">
                    <option value="text">Text to logo</option>
                    <option value="bmp">BMP to logo</option>
                  </select>
                </div>
                <div>
                  <label for="logoPlaceMode">Placement</label>
                  <select id="logoPlaceMode" v-model="logo.placeMode">
                    <option value="pick">Pick in Allegro</option>
                    <option value="xy">Use X/Y</option>
                  </select>
                </div>
              </div>

              <div v-if="logo.mode === 'text'" class="form-grid two">
                <div>
                  <label for="logoText">Text</label>
                  <input id="logoText" v-model="logo.text" type="text" placeholder="GTOpen" />
                </div>
                <div>
                  <label for="logoFont">Font</label>
                  <input id="logoFont" v-model="logo.font" type="text" placeholder="Bahnschrift" />
                </div>
              </div>

              <div v-if="logo.mode === 'bmp'" class="control-row">
                <input id="logoBmp" v-model="logo.bmpPath" type="text" placeholder="E:\\logo.bmp" />
                <button type="button" class="ghost-btn" :disabled="busy" @click="pickBmp">
                  Browse
                </button>
              </div>

              <div class="preview-panel">
                <div class="preview-head">
                  <p>BMP Preview</p>
                  <button type="button" class="ghost-btn small" :disabled="busy" @click="refreshBmpPreview">
                    Refresh
                  </button>
                </div>
                <div class="preview-frame">
                  <img
                    v-if="bmpPreviewSrc"
                    :src="bmpPreviewSrc"
                    alt="BMP preview"
                    @load="onBmpPreviewLoad"
                    @error="onBmpPreviewError"
                  />
                  <p v-else class="preview-empty">{{ bmpPreviewHint }}</p>
                </div>
                <p class="preview-note" :class="{ error: Boolean(bmpPreviewError) }">
                  {{ bmpPreviewError || bmpPreviewHint }}
                </p>
              </div>

              <div class="form-grid two">
                <div>
                  <label for="logoStyle">Style</label>
                  <select id="logoStyle" v-model="logo.style" :disabled="logo.mode !== 'text'">
                    <option value="Regular">Regular</option>
                    <option value="Bold">Bold</option>
                    <option value="Italic">Italic</option>
                    <option value="Bold, Italic">Bold, Italic</option>
                    <option value="Underline">Underline</option>
                    <option value="Strikeout">Strikeout</option>
                  </select>
                </div>
                <div>
                  <label for="logoSize">Height(mm)</label>
                  <input id="logoSize" v-model="logo.picSizeMm" type="number" step="0.1" min="0.1" />
                </div>
              </div>

              <div class="form-grid two">
                <div>
                  <label for="logoLayerClass">Layer class</label>
                  <input id="logoLayerClass" v-model="logo.layerClass" type="text" />
                </div>
                <div>
                  <label for="logoLayerSubclass">Layer subclass</label>
                  <input id="logoLayerSubclass" v-model="logo.layerSubclass" type="text" />
                </div>
              </div>

              <div v-if="logo.placeMode === 'xy'" class="form-grid two">
                <div>
                  <label for="logoX">X(mm)</label>
                  <input id="logoX" v-model="logo.xMm" type="number" step="0.01" />
                </div>
                <div>
                  <label for="logoY">Y(mm)</label>
                  <input id="logoY" v-model="logo.yMm" type="number" step="0.01" />
                </div>
              </div>

              <p v-else class="hint-line">
                After Apply Logo, place it with left click in the Allegro canvas.
              </p>

              <label class="check-line">
                <input v-model="logo.neg" type="checkbox" />
                <span>Negative image</span>
              </label>

              <div class="btn-row">
                <button type="button" :disabled="busy" @click="runLogoApply">Apply Logo</button>
              </div>
            </section>
          </article>
        </div>
      </section>

      <aside class="right-panel">
        <div class="panel-scroll">
          <header class="panel-head">
            <h2>Runtime Panel</h2>
            <button type="button" class="ghost-btn small" :disabled="busy" @click="runDiagnose">
              Refresh
            </button>
          </header>

          <p class="chat-date">Live status</p>
          <div class="chat-bubble">
            Run diagnostics first, then execute install, load, or custom SKILL commands.
          </div>

          <section class="status-card">
            <p class="status-chip" :class="{ danger: Boolean(lastError), busy, ok: !busy && !lastError }">
              {{ status }}
            </p>
            <p v-if="lastError" class="error-line">{{ lastError.code }}: {{ lastError.message }}</p>
            <p class="tiny-note">
              Browser sandbox cannot call Allegro directly. Commands run in Electron main process.
            </p>
          </section>

          <section class="diag-card">
            <p class="diag-title">Diagnostics</p>
            <ul v-if="diagnostics.length" class="diag-list">
              <li v-for="item in diagnostics" :key="item.key" :class="item.ok ? 'ok' : 'bad'">
                <span class="diag-tag">{{ item.ok ? "OK" : "FAIL" }}</span>
                <span class="diag-key">{{ item.key }}</span>
                <span class="diag-msg">{{ item.message }}</span>
              </li>
            </ul>
            <p v-else class="tiny-note">No diagnostics yet.</p>
          </section>

          <section class="log-card">
            <div class="log-head">
              <h3>Allegro Process Log</h3>
              <div class="log-tools">
                <span class="line-count">{{ logs.length }} lines</span>
                <button type="button" class="ghost-btn small" :disabled="!logs.length" @click="clearLogs">
                  Clear
                </button>
              </div>
            </div>
            <pre class="log-pre">{{ logs.join("\n") }}</pre>
          </section>

          <div class="composer">
            <input
              id="skillCmdQuick"
              v-model="skillCommand"
              type="text"
              placeholder="Type SKILL command, for example: gt_calculator_main"
            />
            <button type="button" :disabled="busy" @click="runSkillCommand">Run</button>
          </div>
        </div>
      </aside>
    </section>
  </main>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";

const form = reactive({
  allegroExe: "",
  designWorkingDir: ""
});
const status = ref("Ready");
const busy = ref(false);
const logs = ref([]);
const skillCommand = ref("gt_calculator_main");
const diagnostics = ref([]);
const lastError = ref(null);
const logo = reactive({
  mode: "text",
  text: "GTOpen",
  bmpPath: "",
  font: "Arial",
  style: "Regular",
  layerClass: "BOARD GEOMETRY",
  layerSubclass: "DIMENSION",
  picSizeMm: 3,
  placeMode: "pick",
  xMm: 0,
  yMm: 0,
  neg: false
});
const bmpPreviewSrc = ref("");
const bmpPreviewHint = ref("Preview from text-generated BMP.");
const bmpPreviewError = ref("");

let disposeLogListener = null;
let generatedPreviewObjectUrl = "";

function appendLog(line) {
  const stamp = new Date().toLocaleTimeString();
  logs.value.push(`${stamp}  ${line}`);
  if (logs.value.length > 500) {
    logs.value.shift();
  }
}

function resolveCanvasFontStyle(style) {
  if (style === "Bold") return "bold";
  if (style === "Italic") return "italic";
  if (style === "Bold, Italic") return "italic bold";
  return "normal";
}

function buildMonochromeBmpFromText({ text, font, style, sizeMm }) {
  const safeText = String(text || "").replace(/\r?\n/g, " ").trim();
  if (!safeText) {
    throw new Error("Text is empty.");
  }

  const fontPx = Math.max(120, Math.min(600, Math.round(Number(sizeMm || 3) * 40)));
  const margin = Math.max(12, Math.ceil(fontPx * 0.3));
  const cssStyle = resolveCanvasFontStyle(style);
  const safeFont = String(font || "Arial").replace(/"/g, "");
  const fontSpec = `${cssStyle} ${fontPx}px "${safeFont}"`;

  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) {
    throw new Error("Cannot create canvas context.");
  }
  mctx.font = fontSpec;
  const metrics = mctx.measureText(safeText);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontPx * 0.8);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontPx * 0.2);
  const width = Math.max(1, Math.ceil(metrics.width) + margin * 2);
  const height = Math.max(1, ascent + descent + margin * 2);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Cannot create render context.");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.font = fontSpec;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000000";
  ctx.fillText(safeText, margin, margin + ascent);

  if (style === "Underline" || style === "Strikeout") {
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(1, Math.round(fontPx * 0.07));
    if (style === "Underline") {
      const y = margin + ascent + Math.ceil(fontPx * 0.08);
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
    } else {
      const y = margin + Math.ceil(ascent * 0.55);
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
    }
  }

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const rowBytesRaw = Math.ceil(width / 8);
  const rowBytesPadded = Math.ceil(rowBytesRaw / 4) * 4;
  const imageSize = rowBytesPadded * height;
  const offset = 14 + 40 + 8;
  const fileSize = offset + imageSize;
  const bytes = new Uint8Array(fileSize);
  const view = new DataView(bytes.buffer);

  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  view.setUint32(2, fileSize, true);
  view.setUint32(10, offset, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 1, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, imageSize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 2, true);
  view.setUint32(50, 0, true);

  bytes[54] = 0x00;
  bytes[55] = 0x00;
  bytes[56] = 0x00;
  bytes[57] = 0x00;
  bytes[58] = 0xff;
  bytes[59] = 0xff;
  bytes[60] = 0xff;
  bytes[61] = 0x00;

  for (let row = 0; row < height; row += 1) {
    const srcY = height - 1 - row;
    const rowOffset = offset + row * rowBytesPadded;
    for (let x = 0; x < width; x += 1) {
      const pixelIndex = (srcY * width + x) * 4;
      const r = rgba[pixelIndex];
      const g = rgba[pixelIndex + 1];
      const b = rgba[pixelIndex + 2];
      const a = rgba[pixelIndex + 3];
      const luminance = (r * 299 + g * 587 + b * 114) / 1000;
      const isWhite = a < 16 || luminance > 180;
      if (isWhite) {
        const byteIndex = rowOffset + Math.floor(x / 8);
        bytes[byteIndex] |= 1 << (7 - (x % 8));
      }
    }
  }

  return Array.from(bytes);
}

function revokeGeneratedPreviewUrl() {
  if (generatedPreviewObjectUrl) {
    URL.revokeObjectURL(generatedPreviewObjectUrl);
    generatedPreviewObjectUrl = "";
  }
}

function toFileUrl(filePath) {
  const normalized = String(filePath || "").trim().replace(/\\/g, "/");
  if (!normalized) {
    return "";
  }
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return encodeURI(`file:///${normalized}`);
  }
  if (normalized.startsWith("/")) {
    return encodeURI(`file://${normalized}`);
  }
  return encodeURI(`file:///${normalized}`);
}

function updateBmpPreview() {
  bmpPreviewError.value = "";
  if (logo.mode === "text") {
    const text = String(logo.text || "").trim();
    if (!text) {
      revokeGeneratedPreviewUrl();
      bmpPreviewSrc.value = "";
      bmpPreviewHint.value = "Enter text to generate BMP preview.";
      return;
    }
    try {
      const bytes = buildMonochromeBmpFromText({
        text: logo.text,
        font: logo.font,
        style: logo.style,
        sizeMm: logo.picSizeMm
      });
      revokeGeneratedPreviewUrl();
      generatedPreviewObjectUrl = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "image/bmp" })
      );
      bmpPreviewSrc.value = generatedPreviewObjectUrl;
      bmpPreviewHint.value = "Preview from text-generated BMP.";
    } catch (error) {
      revokeGeneratedPreviewUrl();
      bmpPreviewSrc.value = "";
      bmpPreviewHint.value = "Text preview is unavailable.";
      bmpPreviewError.value = error && error.message ? error.message : "Failed to generate BMP preview.";
    }
    return;
  }

  revokeGeneratedPreviewUrl();
  const bmpPath = String(logo.bmpPath || "").trim();
  if (!bmpPath) {
    bmpPreviewSrc.value = "";
    bmpPreviewHint.value = "Choose a BMP file to preview.";
    return;
  }
  bmpPreviewSrc.value = toFileUrl(bmpPath);
  bmpPreviewHint.value = "Preview from selected BMP file.";
}

function refreshBmpPreview() {
  updateBmpPreview();
}

function onBmpPreviewLoad() {
  bmpPreviewError.value = "";
}

function onBmpPreviewError() {
  bmpPreviewError.value = "Cannot preview BMP. Check file path/format and retry.";
}

async function loadSettings() {
  const settings = await window.gtopenApi.getSettings();
  form.allegroExe = settings.allegroExe || "";
  form.designWorkingDir = settings.designWorkingDir || "";
}

async function saveSettings({ silent = false } = {}) {
  await window.gtopenApi.saveSettings({
    allegroExe: form.allegroExe.trim(),
    designWorkingDir: form.designWorkingDir.trim()
  });
  if (!silent) {
    status.value = "Settings saved.";
  }
}

async function pickExecutable() {
  const selected = await window.gtopenApi.pickExecutable();
  if (selected) {
    form.allegroExe = selected;
  }
}

async function pickFolder() {
  const selected = await window.gtopenApi.pickFolder();
  if (selected) {
    form.designWorkingDir = selected;
  }
}

async function pickBmp() {
  const selected = await window.gtopenApi.pickBmp();
  if (selected) {
    logo.bmpPath = selected;
  }
}

async function runAction(label, fn) {
  busy.value = true;
  status.value = `${label} running...`;
  lastError.value = null;
  try {
    await saveSettings({ silent: true });
    await fn();
    status.value = `${label} finished.`;
  } catch (error) {
    const meta = error && error.meta ? error.meta : null;
    const resolved = {
      code: meta && meta.code ? meta.code : "UNHANDLED_ERROR",
      message: meta && meta.message ? meta.message : error.message || "Unknown error",
      detail: meta && meta.detail ? meta.detail : ""
    };
    lastError.value = resolved;
    status.value = `${label} failed: ${resolved.message}`;
    appendLog(`[error][${resolved.code}] ${resolved.message}`);
    if (resolved.detail) {
      appendLog(`[error-detail] ${resolved.detail}`);
    }
  } finally {
    busy.value = false;
  }
}

async function runDiagnose() {
  busy.value = true;
  status.value = "Environment check running...";
  lastError.value = null;
  try {
    await saveSettings({ silent: true });
    const result = await window.gtopenApi.diagnose();
    diagnostics.value = result.checks || [];
    if (result.ok) {
      status.value = "Environment check passed.";
      appendLog("[diagnose] All checks passed.");
    } else {
      status.value = "Environment check found issues.";
      for (const item of diagnostics.value.filter((x) => !x.ok)) {
        appendLog(`[diagnose-fail] ${item.key}: ${item.message}`);
      }
    }
  } catch (error) {
    const meta = error && error.meta ? error.meta : null;
    const resolved = {
      code: meta && meta.code ? meta.code : "DIAGNOSE_ERROR",
      message: meta && meta.message ? meta.message : error.message || "Unknown error",
      detail: meta && meta.detail ? meta.detail : ""
    };
    lastError.value = resolved;
    status.value = `Environment check failed: ${resolved.message}`;
    appendLog(`[error][${resolved.code}] ${resolved.message}`);
    if (resolved.detail) {
      appendLog(`[error-detail] ${resolved.detail}`);
    }
  } finally {
    busy.value = false;
  }
}

function runInstall() {
  return runAction("Install", () => window.gtopenApi.runInstall());
}

function runLoad() {
  return runAction("Load", () => window.gtopenApi.runLoad());
}

function runSkillCommand() {
  const command = skillCommand.value.trim();
  if (!command) {
    status.value = "Skill command is empty.";
    return;
  }
  return runAction("Run skill", () => window.gtopenApi.runSkill(command));
}

function runLogoApply() {
  if (logo.mode === "bmp" && !String(logo.bmpPath || "").trim()) {
    status.value = "BMP path is empty.";
    return;
  }
  if (logo.mode === "text" && !String(logo.text || "").trim()) {
    status.value = "Logo text is empty.";
    return;
  }
  return runAction("Apply logo", async () => {
    let mode = logo.mode;
    let bmpPath = logo.bmpPath;
    let cleanupBmp = false;

    if (logo.mode === "text") {
      const bytes = buildMonochromeBmpFromText({
        text: logo.text,
        font: logo.font,
        style: logo.style,
        sizeMm: logo.picSizeMm
      });
      const saved = await window.gtopenApi.saveTempBmp({ bytes });
      bmpPath = saved.path;
      mode = "bmp";
      cleanupBmp = true;
      appendLog(`[logo] Generated temp BMP in renderer: ${bmpPath}`);
    }

    await window.gtopenApi.runLogo({
      mode,
      bmpPath,
      cleanupBmp,
      text: logo.text,
      font: logo.font,
      style: logo.style,
      layerClass: logo.layerClass,
      layerSubclass: logo.layerSubclass,
      picSizeMm: logo.picSizeMm,
      placeMode: logo.placeMode,
      xMm: logo.xMm,
      yMm: logo.yMm,
      neg: logo.neg
    });
  });
}

function clearLogs() {
  logs.value = [];
}

watch(
  () => logo.mode,
  () => {
    updateBmpPreview();
  },
  { immediate: true }
);

watch(
  () => [logo.text, logo.font, logo.style, logo.picSizeMm],
  () => {
    if (logo.mode === "text") {
      updateBmpPreview();
    }
  }
);

watch(
  () => logo.bmpPath,
  () => {
    if (logo.mode === "bmp") {
      updateBmpPreview();
    }
  }
);

onMounted(async () => {
  disposeLogListener = window.gtopenApi.onLog((line) => appendLog(line));
  await loadSettings();
  updateBmpPreview();
  await runDiagnose();
});

onBeforeUnmount(() => {
  revokeGeneratedPreviewUrl();
  if (disposeLogListener) {
    disposeLogListener();
  }
});
</script>

