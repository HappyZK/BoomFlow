import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";

import { AppHeader } from "@/components/layout/app-header";
import { AppContent } from "@/components/views/app-content";

const FONT_STYLE_OPTIONS = [
  "Regular",
  "Bold",
  "Italic",
  "Bold, Italic",
  "Underline",
  "Strikeout"
];

const LAYER_CLASS_OPTIONS = ["BOARD GEOMETRY", "PACKAGE GEOMETRY", "SILKSCREEN"];

const LAYER_SUBCLASS_OPTIONS = [
  "DIMENSION",
  "TOP",
  "BOTTOM",
  "SOLDERMASK_TOP",
  "SOLDERMASK_BOTTOM",
  "SILKSCREEN_TOP",
  "SILKSCREEN_BOTTOM"
];

const STARTUP_DIAGNOSE_DELAY_MS = 1200;

function resolveCanvasFontStyle(style) {
  if (style === "Bold") return "bold";
  if (style === "Italic") return "italic";
  if (style === "Bold, Italic") return "italic bold";
  return "normal";
}

function toFiniteNumber(value, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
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

function resolveError(error, fallbackCode = "UNKNOWN_ERROR") {
  const meta = error && error.meta ? error.meta : null;
  return {
    code: meta && meta.code ? meta.code : fallbackCode,
    message:
      meta && meta.message
        ? meta.message
        : error && error.message
          ? error.message
          : "Unknown error",
    detail: meta && meta.detail ? meta.detail : ""
  };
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

export default function App() {
  const [currentView, setCurrentView] = useState("home");
  const [form, setForm] = useState({
    allegroExe: "",
    designWorkingDir: ""
  });
  const [status, setStatus] = useState("Ready");
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState([]);
  const [skillCommand, setSkillCommand] = useState("gt_calculator_main");
  const [diagnostics, setDiagnostics] = useState([]);
  const [lastError, setLastError] = useState(null);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [logo, setLogo] = useState({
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
  const [bmpPreviewSrc, setBmpPreviewSrc] = useState("");
  const [bmpPreviewHint, setBmpPreviewHint] = useState("Preview from text-generated BMP.");
  const [bmpPreviewError, setBmpPreviewError] = useState("");
  const { resolvedTheme, setTheme } = useTheme();

  const generatedPreviewObjectUrlRef = useRef("");
  const startupDiagnoseTimerRef = useRef(null);
  const appendLog = useCallback((line) => {
    const stamp = new Date().toLocaleTimeString();
    setLogs((previous) => {
      const next = [...previous, `${stamp}  ${line}`];
      if (next.length > 500) {
        return next.slice(next.length - 500);
      }
      return next;
    });
  }, []);

  const revokeGeneratedPreviewUrl = useCallback(() => {
    if (generatedPreviewObjectUrlRef.current) {
      URL.revokeObjectURL(generatedPreviewObjectUrlRef.current);
      generatedPreviewObjectUrlRef.current = "";
    }
  }, []);

  const updateBmpPreview = useCallback(() => {
    setBmpPreviewError("");
    if (logo.mode === "text") {
      const text = String(logo.text || "").trim();
      if (!text) {
        revokeGeneratedPreviewUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Enter text to generate BMP preview.");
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
        generatedPreviewObjectUrlRef.current = URL.createObjectURL(
          new Blob([new Uint8Array(bytes)], { type: "image/bmp" })
        );
        setBmpPreviewSrc(generatedPreviewObjectUrlRef.current);
        setBmpPreviewHint("Preview from text-generated BMP.");
      } catch (error) {
        revokeGeneratedPreviewUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Text preview is unavailable.");
        setBmpPreviewError(error && error.message ? error.message : "Failed to generate BMP preview.");
      }
      return;
    }

    revokeGeneratedPreviewUrl();
    const bmpPath = String(logo.bmpPath || "").trim();
    if (!bmpPath) {
      setBmpPreviewSrc("");
      setBmpPreviewHint("Choose a BMP file to preview.");
      return;
    }
    setBmpPreviewSrc(toFileUrl(bmpPath));
    setBmpPreviewHint("Preview from selected BMP file.");
  }, [logo, revokeGeneratedPreviewUrl]);

  async function loadSettings() {
    const settings = await window.gtopenApi.getSettings();
    setForm({
      allegroExe: settings.allegroExe || "",
      designWorkingDir: settings.designWorkingDir || ""
    });
  }

  async function syncWindowState() {
    const state = await window.gtopenApi.getWindowState();
    setAlwaysOnTop(Boolean(state && state.alwaysOnTop));
  }

  async function saveSettings({ silent = false } = {}) {
    await window.gtopenApi.saveSettings({
      allegroExe: form.allegroExe.trim(),
      designWorkingDir: form.designWorkingDir.trim()
    });
    if (!silent) {
      setStatus("Settings saved.");
    }
  }

  async function toggleAlwaysOnTop() {
    setBusy(true);
    setLastError(null);
    try {
      const nextState = await window.gtopenApi.setAlwaysOnTop(!alwaysOnTop);
      const topmost = Boolean(nextState && nextState.alwaysOnTop);
      setAlwaysOnTop(topmost);
      setStatus(topmost ? "Topmost enabled." : "Ready");
    } catch (error) {
      const resolved = resolveError(error, "WINDOW_TOPMOST_ERROR");
      setLastError(resolved);
      setStatus(`Topmost failed: ${resolved.message}`);
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function closeWindow() {
    try {
      await window.gtopenApi.closeWindow();
    } catch (error) {
      appendLog(`[error][WINDOW_CLOSE_ERROR] ${error.message || "Close failed."}`);
    }
  }

  async function pickExecutable() {
    const selected = await window.gtopenApi.pickExecutable();
    if (selected) {
      setForm((previous) => ({ ...previous, allegroExe: selected }));
    }
  }

  async function pickFolder() {
    const selected = await window.gtopenApi.pickFolder();
    if (selected) {
      setForm((previous) => ({ ...previous, designWorkingDir: selected }));
    }
  }

  async function pickBmp() {
    const selected = await window.gtopenApi.pickBmp();
    if (selected) {
      setLogo((previous) => ({ ...previous, bmpPath: selected }));
    }
  }

  async function runAction(label, fn) {
    setBusy(true);
    setStatus(`${label} running...`);
    setLastError(null);
    try {
      await saveSettings({ silent: true });
      await fn();
      setStatus(`${label} finished.`);
    } catch (error) {
      const resolved = resolveError(error, "UNHANDLED_ERROR");
      setLastError(resolved);
      setStatus(`${label} failed: ${resolved.message}`);
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function runDiagnose({ background = false, persistSettings = true } = {}) {
    if (!background) {
      setBusy(true);
      setStatus("Environment check running...");
      setLastError(null);
    }
    try {
      if (persistSettings) {
        await saveSettings({ silent: true });
      }
      const result = await window.gtopenApi.diagnose();
      const checks = result.checks || [];
      setDiagnostics(checks);
      if (result.ok) {
        if (!background) {
          setStatus("Environment check passed.");
        }
        appendLog("[diagnose] All checks passed.");
      } else {
        if (!background) {
          setStatus("Environment check found issues.");
        }
        checks
          .filter((item) => !item.ok)
          .forEach((item) => appendLog(`[diagnose-fail] ${item.key}: ${item.message}`));
      }
    } catch (error) {
      const resolved = resolveError(error, "DIAGNOSE_ERROR");
      if (!background) {
        setLastError(resolved);
        setStatus(`Environment check failed: ${resolved.message}`);
      }
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
    } finally {
      if (!background) {
        setBusy(false);
      }
    }
  }

  function runInstall() {
    return runAction("Install", () => window.gtopenApi.runInstall());
  }

  function runLoad() {
    return runAction("Load", () => window.gtopenApi.runLoad());
  }

  function runSkillCommand() {
    const command = skillCommand.trim();
    if (!command) {
      setStatus("Skill command is empty.");
      return;
    }
    return runAction("Run skill", () => window.gtopenApi.runSkill(command));
  }

  function runLogoApply() {
    if (logo.mode === "bmp" && !String(logo.bmpPath || "").trim()) {
      setStatus("BMP path is empty.");
      return;
    }
    if (logo.mode === "text" && !String(logo.text || "").trim()) {
      setStatus("Logo text is empty.");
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
    setLogs([]);
  }

  useEffect(() => {
    updateBmpPreview();
  }, [updateBmpPreview]);

  useEffect(() => {
    const disposeLogListener = window.gtopenApi.onLog((line) => appendLog(line));

    async function bootstrap() {
      try {
        await Promise.all([syncWindowState(), loadSettings()]);
      } catch (error) {
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        setLastError(resolved);
        setStatus(`Startup failed: ${resolved.message}`);
      }
    }

    bootstrap();
    startupDiagnoseTimerRef.current = window.setTimeout(() => {
      runDiagnose({ background: true, persistSettings: false });
    }, STARTUP_DIAGNOSE_DELAY_MS);

    return () => {
      if (startupDiagnoseTimerRef.current) {
        window.clearTimeout(startupDiagnoseTimerRef.current);
        startupDiagnoseTimerRef.current = null;
      }
      revokeGeneratedPreviewUrl();
      if (disposeLogListener) {
        disposeLogListener();
      }
    };
  }, [appendLog, revokeGeneratedPreviewUrl]);

  const statusVariant = lastError ? "destructive" : busy ? "secondary" : "default";

  function toggleTheme() {
    const next = resolvedTheme === "dark" ? "light" : "dark";
    setTheme(next);
  }

  return (
    <main className="min-h-full bg-background">
      <AppHeader
        status={status}
        statusVariant={statusVariant}
        currentView={currentView}
        setCurrentView={setCurrentView}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        toggleTheme={toggleTheme}
        alwaysOnTop={alwaysOnTop}
        busy={busy}
        toggleAlwaysOnTop={toggleAlwaysOnTop}
        closeWindow={closeWindow}
      />

      <div className="mx-auto w-full max-w-5xl p-4">
        <AppContent
          currentView={currentView}
          logo={logo}
          setLogo={setLogo}
          busy={busy}
          pickBmp={pickBmp}
          bmpPreviewSrc={bmpPreviewSrc}
          bmpPreviewHint={bmpPreviewHint}
          bmpPreviewError={bmpPreviewError}
          setBmpPreviewError={setBmpPreviewError}
          runLogoApply={runLogoApply}
          toFiniteNumber={toFiniteNumber}
          form={form}
          setForm={setForm}
          pickExecutable={pickExecutable}
          pickFolder={pickFolder}
          saveSettings={saveSettings}
          runDiagnose={runDiagnose}
          runInstall={runInstall}
          runLoad={runLoad}
          skillCommand={skillCommand}
          setSkillCommand={setSkillCommand}
          runSkillCommand={runSkillCommand}
          lastError={lastError}
          diagnostics={diagnostics}
          logs={logs}
          clearLogs={clearLogs}
          fontStyleOptions={FONT_STYLE_OPTIONS}
          layerClassOptions={LAYER_CLASS_OPTIONS}
          layerSubclassOptions={LAYER_SUBCLASS_OPTIONS}
        />
      </div>
    </main>
  );
}
