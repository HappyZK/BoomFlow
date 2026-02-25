import { useCallback, useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";

import { AppHeader } from "@/components/layout/app-header";
import { AppContent } from "@/components/views/app-content";
import { ScrollArea } from "@/components/ui/scroll-area";

const FONT_STYLE_TOGGLE_ORDER = ["bold", "italic", "underline"];

const FONT_FAMILY_OPTIONS = [
  "Arial",
  "Calibri",
  "Cambria",
  "Candara",
  "Consolas",
  "Courier New",
  "Segoe UI",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Verdana",
  "Microsoft YaHei",
  "SimSun",
  "SimHei",
  "KaiTi",
  "FangSong"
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
const THEME_SWITCH_TRANSITION_MS = 100;
const BRIDGE_STATUS_REFRESH_MS = 2000;

function normalizeFontStyleToggles(style) {
  const asList = Array.isArray(style)
    ? style
    : String(style || "")
        .split(/[,\s|]+/)
        .map((item) => item.trim())
        .filter(Boolean);

  const legacyMap = {
    regular: [],
    bold: ["bold"],
    italic: ["italic"],
    underline: ["underline"],
    "bold, italic": ["bold", "italic"],
    "italic, bold": ["bold", "italic"],
    "bold italic": ["bold", "italic"],
    "italic bold": ["bold", "italic"],
    strikeout: []
  };

  if (!Array.isArray(style)) {
    const legacy = legacyMap[String(style || "").trim().toLowerCase()];
    if (legacy) {
      return legacy;
    }
  }

  return FONT_STYLE_TOGGLE_ORDER.filter((token) =>
    asList.some((item) => String(item || "").toLowerCase() === token)
  );
}

function resolveCanvasFontStyle(style) {
  const toggles = normalizeFontStyleToggles(style);
  const isBold = toggles.includes("bold");
  const isItalic = toggles.includes("italic");
  if (isBold && isItalic) return "italic bold";
  if (isBold) return "bold";
  if (isItalic) return "italic";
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

function formatAgeLabel(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return "--";
  }
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

function formatBridgeMode(mode) {
  const normalized = String(mode || "").trim().toLowerCase();
  if (normalized === "watcher") {
    return "Trigger watcher";
  }
  if (normalized === "timer") {
    return "Timer fallback";
  }
  if (normalized) {
    return normalized;
  }
  return "Unknown";
}

function buildMonochromeBmpFromText({ text, font, style, sizeMm }) {
  const safeText = String(text || "").replace(/\r?\n/g, " ").trim();
  if (!safeText) {
    throw new Error("Text is empty.");
  }

  const styleToggles = normalizeFontStyleToggles(style);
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

  if (styleToggles.includes("underline")) {
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(1, Math.round(fontPx * 0.07));
    const y = margin + ascent + Math.ceil(fontPx * 0.08);
    ctx.beginPath();
    ctx.moveTo(margin, y);
    ctx.lineTo(width - margin, y);
    ctx.stroke();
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
  const [selectedToolId, setSelectedToolId] = useState("silk");
  const [form, setForm] = useState({
    allegroExe: ""
  });
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState([]);
  const [skillCommand, setSkillCommand] = useState("boomskill_calculator_main");
  const [skillCommandParams, setSkillCommandParams] = useState("[]");
  const [skillTimeoutMs, setSkillTimeoutMs] = useState(45000);
  const [skillRunnerMode, setSkillRunnerMode] = useState("command");
  const [skillExecMode, setSkillExecMode] = useState("bridge");
  const [skillScript, setSkillScript] = useState("printf(\"Hello from bridge script.\\n\")");
  const [diagnostics, setDiagnostics] = useState([]);
  const [bridgeStatus, setBridgeStatus] = useState(null);
  const [lastError, setLastError] = useState(null);
  const [silk, setSilk] = useState({
    mode: "text",
    text: "BoomSkill",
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
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [fontFamilyOptions, setFontFamilyOptions] = useState(FONT_FAMILY_OPTIONS);
  const { resolvedTheme, setTheme } = useTheme();

  const generatedPreviewObjectUrlRef = useRef("");
  const startupDiagnoseTimerRef = useRef(null);
  const bridgeStatusTimerRef = useRef(null);
  const themeTransitionTimerRef = useRef(null);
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
    if (silk.mode === "text") {
      const text = String(silk.text || "").trim();
      if (!text) {
        revokeGeneratedPreviewUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Enter text to generate BMP preview.");
        return;
      }
      try {
        const bytes = buildMonochromeBmpFromText({
          text: silk.text,
          font: silk.font,
          style: silk.style,
          sizeMm: silk.picSizeMm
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
    const bmpPath = String(silk.bmpPath || "").trim();
    if (!bmpPath) {
      setBmpPreviewSrc("");
      setBmpPreviewHint("Choose a BMP file to preview.");
      return;
    }
    setBmpPreviewSrc(toFileUrl(bmpPath));
    setBmpPreviewHint("Preview from selected BMP file.");
  }, [silk, revokeGeneratedPreviewUrl]);

  async function loadSettings() {
    const settings = await window.boomskillApi.getSettings();
    setForm({
      allegroExe: settings.allegroExe || ""
    });
    return settings;
  }

  async function loadWindowState() {
    const state = await window.boomskillApi.getWindowState();
    setAlwaysOnTop(Boolean(state && state.alwaysOnTop));
  }

  async function loadSystemFontFamilies() {
    try {
      const result = await window.boomskillApi.getSystemFontFamilies();
      const systemFonts = result && Array.isArray(result.fonts) ? result.fonts : [];
      if (!systemFonts.length) {
        setFontFamilyOptions(FONT_FAMILY_OPTIONS);
        return;
      }
      const mergedFonts = Array.from(
        new Set(
          [...systemFonts, ...FONT_FAMILY_OPTIONS]
            .map((item) => String(item || "").trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
      setFontFamilyOptions(mergedFonts);
    } catch (error) {
      appendLog("[warn] Cannot read system fonts. Fallback to default font list.");
      setFontFamilyOptions(FONT_FAMILY_OPTIONS);
    }
  }

  async function saveSettings() {
    await window.boomskillApi.saveSettings({
      allegroExe: form.allegroExe.trim()
    });
  }

  async function closeWindow() {
    try {
      await window.boomskillApi.closeWindow();
    } catch (error) {
      appendLog(`[error][WINDOW_CLOSE_ERROR] ${error.message || "Close failed."}`);
    }
  }

  async function minimizeWindow() {
    try {
      await window.boomskillApi.minimizeWindow();
    } catch (error) {
      appendLog(`[error][WINDOW_MINIMIZE_ERROR] ${error.message || "Minimize failed."}`);
    }
  }

  async function pickExecutable() {
    const selected = await window.boomskillApi.pickExecutable();
    if (selected) {
      setForm((previous) => ({ ...previous, allegroExe: selected }));
    }
  }

  async function autoDetectAllegro({
    silent = false,
    persist = true,
    preferredPath = ""
  } = {}) {
    try {
      const result = await window.boomskillApi.autoDetectAllegro({
        preferredPath: String(preferredPath || form.allegroExe || "").trim(),
        timeoutMs: 9000
      });
      if (result && result.found && result.path) {
        setForm((previous) => ({ ...previous, allegroExe: result.path }));
        if (persist) {
          await window.boomskillApi.saveSettings({ allegroExe: result.path });
        }
        if (!silent) {
          appendLog(`[detect] Allegro executable detected: ${result.path}`);
        }
      } else if (!silent) {
        appendLog("[detect] No Allegro executable detected automatically.");
      }
      return result;
    } catch (error) {
      const resolved = resolveError(error, "AUTO_DETECT_ALLEGRO_ERROR");
      if (!silent) {
        appendLog(`[error][${resolved.code}] ${resolved.message}`);
        if (resolved.detail) {
          appendLog(`[error-detail] ${resolved.detail}`);
        }
      }
      return null;
    }
  }

  async function pickBmp() {
    const selected = await window.boomskillApi.pickBmp();
    if (selected) {
      setSilk((previous) => ({ ...previous, bmpPath: selected }));
    }
  }

  async function runAction(label, fn) {
    setBusy(true);
    setLastError(null);
    try {
      await saveSettings();
      await fn();
      return { ok: true };
    } catch (error) {
      const resolved = resolveError(error, "UNHANDLED_ERROR");
      setLastError(resolved);
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      return { ok: false, error: resolved };
    } finally {
      setBusy(false);
    }
  }

  async function runDiagnose({ background = false, persistSettings = true } = {}) {
    if (!background) {
      setBusy(true);
      setLastError(null);
    }
    try {
      if (persistSettings) {
        await saveSettings();
      }
      const result = await window.boomskillApi.diagnose();
      const checks = result.checks || [];
      setDiagnostics(checks);
      if (result.ok) {
        appendLog("[diagnose] All checks passed.");
      } else {
        checks
          .filter((item) => !item.ok)
          .forEach((item) => appendLog(`[diagnose-fail] ${item.key}: ${item.message}`));
      }
    } catch (error) {
      const resolved = resolveError(error, "DIAGNOSE_ERROR");
      if (!background) {
        setLastError(resolved);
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

  const refreshBridgeStatus = useCallback(
    async ({ silent = true } = {}) => {
      try {
        const status = await window.boomskillApi.getBridgeStatus();
        setBridgeStatus(status || null);
      } catch (error) {
        if (!silent) {
          const resolved = resolveError(error, "BRIDGE_STATUS_ERROR");
          appendLog(`[error][${resolved.code}] ${resolved.message}`);
          if (resolved.detail) {
            appendLog(`[error-detail] ${resolved.detail}`);
          }
        }
      }
    },
    [appendLog]
  );

  function runInstall() {
    return runAction("Install", () => window.boomskillApi.runInstall());
  }

  function runLoad() {
    return runAction("Load", () => window.boomskillApi.runLoad());
  }

  function runSkillCommand() {
    const command = skillCommand.trim();
    if (!command) {
      appendLog("[warn] Skill command is empty.");
      return;
    }
    return runAction("Run skill", () => {
      const rawParams = String(skillCommandParams || "").trim();
      let params = [];
      if (rawParams) {
        let parsed;
        try {
          parsed = JSON.parse(rawParams);
        } catch {
          throw new Error("Command params must be a valid JSON array.");
        }
        if (!Array.isArray(parsed)) {
          throw new Error("Command params must be a JSON array.");
        }
        params = parsed;
      }
      return window.boomskillApi.bridgeExec({
        target: "command",
        command,
        params,
        timeoutMs: Math.max(1000, toFiniteNumber(skillTimeoutMs, 45000)),
        executionMode: skillExecMode
      });
    });
  }

  function runSkillScript() {
    const script = String(skillScript || "").trim();
    if (!script) {
      appendLog("[warn] Skill script is empty.");
      return;
    }
    return runAction("Run script", () =>
      window.boomskillApi.bridgeExec({
        target: "script",
        script,
        timeoutMs: Math.max(1000, toFiniteNumber(skillTimeoutMs, 45000)),
        executionMode: skillExecMode
      })
    );
  }

  async function runPlaceSilk() {
    if (silk.mode === "bmp" && !String(silk.bmpPath || "").trim()) {
      appendLog("[warn] BMP path is empty.");
      toast.error("BMP path is empty. Select a BMP file first.");
      return;
    }
    if (silk.mode === "text" && !String(silk.text || "").trim()) {
      appendLog("[warn] Silk text is empty.");
      toast.error("Silk text is empty. Enter text first.");
      return;
    }
    toast.info("Switch to Allegro to place silk.", {
      description:
        silk.placeMode === "pick"
          ? "Left-click on Allegro canvas to place the silk."
          : "Silk will be placed automatically at the configured XY coordinates."
    });

    const result = await runAction("Place Silk", async () => {
      let mode = silk.mode;
      let bmpPath = silk.bmpPath;
      let cleanupBmp = false;

      if (silk.mode === "text") {
        const bytes = buildMonochromeBmpFromText({
          text: silk.text,
          font: silk.font,
          style: silk.style,
          sizeMm: silk.picSizeMm
        });
        const saved = await window.boomskillApi.saveTempSilkBmp({ bytes });
        bmpPath = saved.path;
        mode = "bmp";
        cleanupBmp = true;
        appendLog(`[silk] Generated temp BMP in renderer: ${bmpPath}`);
      }

      await window.boomskillApi.placeSilk({
        mode,
        bmpPath,
        cleanupBmp,
        text: silk.text,
        font: silk.font,
        style: silk.style,
        layerClass: silk.layerClass,
        layerSubclass: silk.layerSubclass,
        picSizeMm: silk.picSizeMm,
        placeMode: silk.placeMode,
        xMm: silk.xMm,
        yMm: silk.yMm,
        neg: silk.neg
      });
    });

    if (result && result.ok) {
      toast.success("Silk placed successfully.");
      return;
    }

    if (result && result.error && result.error.code === "SILK_PLACE_CANCELLED") {
      toast.warning("Silk placement was cancelled.");
      return;
    }

    toast.error("Silk placement failed.", {
      description:
        result && result.error && result.error.message
          ? result.error.message
          : "Check Allegro state and logs, then retry."
    });
  }

  function clearLogs() {
    setLogs([]);
  }

  useEffect(() => {
    updateBmpPreview();
  }, [updateBmpPreview]);

  useEffect(() => {
    const disposeLogListener = window.boomskillApi.onLog((line) => appendLog(line));

    async function bootstrap() {
      try {
        const settings = await loadSettings();
        await loadWindowState();
        await loadSystemFontFamilies();
        await refreshBridgeStatus({ silent: true });
        if (!String(settings && settings.allegroExe ? settings.allegroExe : "").trim()) {
          await autoDetectAllegro({
            silent: false,
            persist: true,
            preferredPath: ""
          });
        }
      } catch (error) {
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        setLastError(resolved);
      }
    }

    bootstrap();
    startupDiagnoseTimerRef.current = window.setTimeout(() => {
      runDiagnose({ background: true, persistSettings: false });
    }, STARTUP_DIAGNOSE_DELAY_MS);
    bridgeStatusTimerRef.current = window.setInterval(() => {
      refreshBridgeStatus({ silent: true });
    }, BRIDGE_STATUS_REFRESH_MS);

    return () => {
      if (startupDiagnoseTimerRef.current) {
        window.clearTimeout(startupDiagnoseTimerRef.current);
        startupDiagnoseTimerRef.current = null;
      }
      if (bridgeStatusTimerRef.current) {
        window.clearInterval(bridgeStatusTimerRef.current);
        bridgeStatusTimerRef.current = null;
      }
      if (themeTransitionTimerRef.current) {
        window.clearTimeout(themeTransitionTimerRef.current);
        themeTransitionTimerRef.current = null;
      }
      document.documentElement.classList.remove("theme-transitioning");
      revokeGeneratedPreviewUrl();
      if (disposeLogListener) {
        disposeLogListener();
      }
    };
  }, [appendLog, refreshBridgeStatus, revokeGeneratedPreviewUrl]);

  function toggleTheme() {
    document.documentElement.classList.add("theme-transitioning");
    if (themeTransitionTimerRef.current) {
      window.clearTimeout(themeTransitionTimerRef.current);
    }
    themeTransitionTimerRef.current = window.setTimeout(() => {
      document.documentElement.classList.remove("theme-transitioning");
      themeTransitionTimerRef.current = null;
    }, THEME_SWITCH_TRANSITION_MS);

    const next = resolvedTheme === "dark" ? "light" : "dark";
    setTheme(next);
  }

  async function toggleAlwaysOnTop() {
    try {
      const state = await window.boomskillApi.setAlwaysOnTop(!alwaysOnTop);
      setAlwaysOnTop(Boolean(state && state.alwaysOnTop));
    } catch (error) {
      appendLog(`[error][WINDOW_TOPMOST_ERROR] ${error.message || "Toggle always-on-top failed."}`);
    }
  }

  function toggleSettingsView() {
    setCurrentView((previous) => (previous === "settings" ? "home" : "settings"));
  }

  function goHome() {
    setCurrentView("home");
  }

  function openTool(toolId) {
    setSelectedToolId(toolId);
    setCurrentView("tool");
  }

  const bridgeReady = Boolean(bridgeStatus && bridgeStatus.bridgeReady);
  const bridgeModeLabel = formatBridgeMode(bridgeStatus && bridgeStatus.mode);
  const sessionLabel = bridgeStatus
    ? bridgeStatus.allegroRunning
      ? "Allegro running"
      : "Allegro not running"
    : "Checking...";
  const bridgeDetectedBy = bridgeStatus && bridgeStatus.detectedBy ? bridgeStatus.detectedBy : "--";
  const readyAgeLabel = formatAgeLabel(bridgeStatus && bridgeStatus.readyAgeMs);
  const cmdAgeLabel = formatAgeLabel(bridgeStatus && bridgeStatus.cmdAgeMs);
  const readyText =
    bridgeStatus && typeof bridgeStatus.readyText === "string" && bridgeStatus.readyText
      ? bridgeStatus.readyText
      : "(empty)";

  return (
    <main className="h-screen overflow-hidden">
      <AppHeader
        currentView={currentView}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        alwaysOnTop={alwaysOnTop}
        toggleAlwaysOnTop={toggleAlwaysOnTop}
        toggleTheme={toggleTheme}
        toggleSettingsView={toggleSettingsView}
        minimizeWindow={minimizeWindow}
        busy={busy}
        closeWindow={closeWindow}
      />

      <ScrollArea className="h-[calc(100vh-3.5rem)]">
        <div className="mx-auto w-full max-w-5xl p-4">
          <AppContent
            currentView={currentView}
            selectedToolId={selectedToolId}
            goHome={goHome}
            openTool={openTool}
            silk={silk}
            setSilk={setSilk}
            busy={busy}
            pickBmp={pickBmp}
            bmpPreviewSrc={bmpPreviewSrc}
            bmpPreviewHint={bmpPreviewHint}
            bmpPreviewError={bmpPreviewError}
            setBmpPreviewError={setBmpPreviewError}
            runPlaceSilk={runPlaceSilk}
            toFiniteNumber={toFiniteNumber}
            form={form}
            setForm={setForm}
            pickExecutable={pickExecutable}
            autoDetectAllegro={autoDetectAllegro}
            saveSettings={saveSettings}
            runDiagnose={runDiagnose}
            runInstall={runInstall}
            runLoad={runLoad}
            skillCommand={skillCommand}
            setSkillCommand={setSkillCommand}
            skillCommandParams={skillCommandParams}
            setSkillCommandParams={setSkillCommandParams}
            skillTimeoutMs={skillTimeoutMs}
            setSkillTimeoutMs={setSkillTimeoutMs}
            skillRunnerMode={skillRunnerMode}
            setSkillRunnerMode={setSkillRunnerMode}
            skillExecMode={skillExecMode}
            setSkillExecMode={setSkillExecMode}
            skillScript={skillScript}
            setSkillScript={setSkillScript}
            runSkillCommand={runSkillCommand}
            runSkillScript={runSkillScript}
            lastError={lastError}
            diagnostics={diagnostics}
            logs={logs}
            clearLogs={clearLogs}
            fontFamilyOptions={fontFamilyOptions}
            layerClassOptions={LAYER_CLASS_OPTIONS}
            layerSubclassOptions={LAYER_SUBCLASS_OPTIONS}
          />

          <div className="mt-4 rounded-xl border bg-card/70 p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Bridge Status</p>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  bridgeReady
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                }`}
              >
                {bridgeReady ? "ONLINE" : "OFFLINE"}
              </span>
            </div>

            <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border p-2">
                <p className="text-muted-foreground">Mode</p>
                <p className="font-medium">{bridgeModeLabel}</p>
              </div>
              <div className="rounded-md border p-2">
                <p className="text-muted-foreground">Session</p>
                <p className="font-medium">{sessionLabel}</p>
              </div>
              <div className="rounded-md border p-2">
                <p className="text-muted-foreground">Ready Age</p>
                <p className="font-medium">{readyAgeLabel}</p>
              </div>
              <div className="rounded-md border p-2">
                <p className="text-muted-foreground">Cmd Age</p>
                <p className="font-medium">
                  {bridgeStatus && bridgeStatus.cmdExists ? cmdAgeLabel : "--"}
                </p>
              </div>
            </div>

            <div className="text-muted-foreground mt-2 space-y-1 text-[11px] leading-4">
              <p className="break-all" data-allow-select="true">
                detectedBy: {bridgeDetectedBy}
              </p>
              <p className="break-all" data-allow-select="true">
                readyText: {readyText}
              </p>
              <p className="break-all" data-allow-select="true">
                readyPath: {bridgeStatus && bridgeStatus.readyPath ? bridgeStatus.readyPath : "--"}
              </p>
              <p className="break-all" data-allow-select="true">
                cmdPath: {bridgeStatus && bridgeStatus.cmdPath ? bridgeStatus.cmdPath : "--"}
              </p>
            </div>
          </div>
        </div>
      </ScrollArea>
    </main>
  );
}
