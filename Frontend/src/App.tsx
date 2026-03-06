import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { useTheme } from "@/components/theme-provider";
import {
  boomskillApi,
  isNativeBridgeAvailable
} from "@/features/boomskill/api/boomskill-api";
import {
  BRIDGE_STATUS_REFRESH_MS,
  DEFAULT_FONT_FAMILY_OPTIONS,
  LAYER_CLASS_OPTIONS,
  LAYER_SUBCLASS_OPTIONS,
  STARTUP_DIAGNOSE_DELAY_MS
} from "@/features/boomskill/constants";
import { AppFooter } from "@/features/boomskill/layout/app-footer";
import { AppHeader } from "@/features/boomskill/layout/app-header";
import {
  HOME_ROUTE_PATH,
  SETTINGS_ROUTE_PATH,
  resolveAppRouteState
} from "@/features/boomskill/router";
import type {
  AddDynShapePayload,
  AutoViaPayload,
  CreatePadPayload,
  CreatePadResult,
  ActionResult,
  AppFormState,
  AutoDetectAllegroResult,
  BridgeStatus,
  CaptureBridgeStatus,
  DiagnoseCheck,
  InstallResult,
  LogEntry,
  OtaStatus,
  PackageInfo,
  ResolvedError,
  SilkState,
  ThemeMode
} from "@/features/boomskill/types";
import {
  buildMonochromeBmpFromText,
  mergeFontFamilyOptions,
  normalizeLogEntry,
  resolveError,
  toFileUrl,
  toFiniteNumber
} from "@/features/boomskill/utils";
import { AppContent } from "@/features/boomskill/views/app-content";

interface DiagnoseRunResult {
  ok: boolean;
  checks: DiagnoseCheck[];
  failedChecks: DiagnoseCheck[];
  error?: ResolvedError;
}

const DEFAULT_SILK_STATE: SilkState = {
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
};

function createBridgeUnavailableError(actionLabel: string): ResolvedError {
  return {
    code: "ELECTRON_API_UNAVAILABLE",
    message: `${actionLabel} requires BoomSkill Electron bridge.`,
    detail: "Run this UI inside the BoomSkill Electron app."
  };
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [bridgeAvailable] = useState<boolean>(() => isNativeBridgeAvailable());
  const [form, setForm] = useState<AppFormState>({ allegroExe: "", captureExe: "" });
  const [busy, setBusy] = useState(false);
  const [otaBusy, setOtaBusy] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [otaStatus, setOtaStatus] = useState<OtaStatus | null>(
    bridgeAvailable
      ? null
      : {
          enabled: false,
          phase: "disabled",
          message: "Updater is unavailable in browser preview mode.",
          reason: "browser-preview"
        }
  );
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(
    bridgeAvailable
      ? null
      : {
          bridgeReady: false,
          allegroRunning: false,
          mode: "Web Preview"
        }
  );
  const [captureBridgeStatus, setCaptureBridgeStatus] = useState<CaptureBridgeStatus | null>(
    bridgeAvailable
      ? null
      : {
          bridgeReady: false,
          captureRunning: false,
          mode: "Web Preview"
        }
  );
  const [silk, setSilk] = useState<SilkState>(DEFAULT_SILK_STATE);
  const [bmpPreviewSrc, setBmpPreviewSrc] = useState("");
  const [bmpPreviewHint, setBmpPreviewHint] = useState("Preview from text-generated BMP.");
  const [bmpPreviewError, setBmpPreviewError] = useState("");
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [fontFamilyOptions, setFontFamilyOptions] = useState(DEFAULT_FONT_FAMILY_OPTIONS);
  const { resolvedTheme, setTheme } = useTheme();

  const generatedPreviewObjectUrlRef = useRef("");
  const startupDiagnoseTimerRef = useRef<number | null>(null);
  const bridgeStatusTimerRef = useRef<number | null>(null);
  const routeState = useMemo(
    () => resolveAppRouteState(location.pathname),
    [location.pathname]
  );
  const { currentView, selectedToolId, isKnownRoute } = routeState;

  useEffect(() => {
    if (!isKnownRoute) {
      navigate(HOME_ROUTE_PATH, { replace: true });
    }
  }, [isKnownRoute, navigate]);

  const appendLog = useCallback((entry: unknown) => {
    const normalized = normalizeLogEntry(entry);
    setLogs((previous) => {
      const next = [...previous, normalized];
      if (next.length > 500) {
        return next.slice(next.length - 500);
      }
      return next;
    });
  }, []);

  function ensureBridgeOrNotify(actionLabel: string): boolean {
    if (bridgeAvailable) {
      return true;
    }
    const error = createBridgeUnavailableError(actionLabel);
    appendLog(`[warn] ${error.message}`);
    toast.info("Bridge unavailable", { description: error.message });
    return false;
  }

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
        const resolved = resolveError(error, "BMP_PREVIEW_ERROR");
        revokeGeneratedPreviewUrl();
        setBmpPreviewSrc("");
        setBmpPreviewHint("Text preview is unavailable.");
        setBmpPreviewError(resolved.message);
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

  async function loadSettings(): Promise<AppFormState> {
    const settings = await boomskillApi.getSettings();
    setForm({
      allegroExe: settings.allegroExe || "",
      captureExe: settings.captureExe || ""
    });
    return settings;
  }

  async function loadWindowState(): Promise<void> {
    const state = await boomskillApi.getWindowState();
    setAlwaysOnTop(Boolean(state.alwaysOnTop));
  }

  async function loadOtaStatus(): Promise<OtaStatus> {
    const status = await boomskillApi.getOtaStatus();
    setOtaStatus(status);
    return status;
  }

  async function loadSystemFontFamilies(): Promise<void> {
    try {
      const result = await boomskillApi.getSystemFontFamilies();
      setFontFamilyOptions(mergeFontFamilyOptions(result.fonts));
    } catch {
      appendLog("[warn] Cannot read system fonts. Fallback to default font list.");
      setFontFamilyOptions(mergeFontFamilyOptions());
    }
  }

  async function saveSettings(): Promise<void> {
    await boomskillApi.saveSettings({
      allegroExe: form.allegroExe.trim(),
      captureExe: form.captureExe.trim()
    });
  }

  async function closeWindow(): Promise<void> {
    if (!bridgeAvailable) {
      return;
    }
    try {
      await boomskillApi.closeWindow();
    } catch (error) {
      const resolved = resolveError(error, "WINDOW_CLOSE_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
    }
  }

  async function minimizeWindow(): Promise<void> {
    if (!bridgeAvailable) {
      return;
    }
    try {
      await boomskillApi.minimizeWindow();
    } catch (error) {
      const resolved = resolveError(error, "WINDOW_MINIMIZE_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
    }
  }

  async function pickExecutable(): Promise<string | null> {
    const selected = await boomskillApi.pickExecutable();
    if (selected) {
      setForm((previous) => ({ ...previous, allegroExe: selected }));
    }
    return selected;
  }

  async function autoDetectAllegro({
    silent = false,
    persist = true,
    preferredPath = ""
  }: {
    silent?: boolean;
    persist?: boolean;
    preferredPath?: string;
  } = {}): Promise<AutoDetectAllegroResult | null> {
    try {
      const result = await boomskillApi.autoDetectAllegro({
        preferredPath: String(preferredPath || form.allegroExe || "").trim(),
        timeoutMs: 9000
      });
      if (result.found && result.path) {
        setForm((previous) => ({ ...previous, allegroExe: result.path ?? "" }));
        if (persist) {
          await boomskillApi.saveSettings({ allegroExe: result.path });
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

  async function pickCaptureExecutable(): Promise<string | null> {
    const selected = await boomskillApi.pickExecutable();
    if (selected) {
      setForm((previous) => ({ ...previous, captureExe: selected }));
    }
    return selected;
  }

  async function autoDetectCapture({
    silent = false,
    persist = true,
    preferredPath = ""
  }: {
    silent?: boolean;
    persist?: boolean;
    preferredPath?: string;
  } = {}): Promise<AutoDetectAllegroResult | null> {
    try {
      const result = await boomskillApi.autoDetectCapture({
        preferredPath: String(preferredPath || form.captureExe || "").trim(),
        timeoutMs: 9000
      });
      if (result.found && result.path) {
        setForm((previous) => ({ ...previous, captureExe: result.path ?? "" }));
        if (persist) {
          await boomskillApi.saveSettings({ captureExe: result.path });
        }
        if (!silent) {
          appendLog(`[detect] Capture executable detected: ${result.path}`);
        }
      } else if (!silent) {
        appendLog("[detect] No Capture executable detected automatically.");
      }
      return result;
    } catch (error) {
      const resolved = resolveError(error, "AUTO_DETECT_CAPTURE_ERROR");
      if (!silent) {
        appendLog(`[error][${resolved.code}] ${resolved.message}`);
        if (resolved.detail) {
          appendLog(`[error-detail] ${resolved.detail}`);
        }
      }
      return null;
    }
  }

  async function pickBmp(): Promise<string | null> {
    const selected = await boomskillApi.pickBmp();
    if (selected) {
      setSilk((previous) => ({ ...previous, bmpPath: selected }));
    }
    return selected;
  }

  async function pickDirectory(): Promise<string | null> {
    const selected = await boomskillApi.pickDirectory();
    return selected;
  }

  async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
    setBusy(true);
    try {
      await saveSettings();
      const data = await fn();
      return { ok: true, data };
    } catch (error) {
      const resolved = resolveError(error, "UNHANDLED_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      return { ok: false, error: resolved };
    } finally {
      setBusy(false);
    }
  }

  async function runDiagnose({
    background = false,
    persistSettings = true
  }: {
    background?: boolean;
    persistSettings?: boolean;
  } = {}): Promise<DiagnoseRunResult> {
    if (!bridgeAvailable) {
      return {
        ok: false,
        checks: [],
        failedChecks: [],
        error: createBridgeUnavailableError("Diagnose")
      };
    }

    if (!background) {
      setBusy(true);
    }
    try {
      if (persistSettings) {
        await saveSettings();
      }
      const result = await boomskillApi.diagnose();
      const checks = Array.isArray(result.checks) ? result.checks : [];
      const failedChecks = checks.filter((item) => !item.ok);
      if (result.ok) {
        appendLog("[diagnose] All checks passed.");
      } else {
        if (!failedChecks.length) {
          appendLog("[diagnose] Completed with warnings.");
        }
        failedChecks.forEach((item) => appendLog(`[diagnose-fail] ${item.key}: ${item.message}`));
      }
      return {
        ok: Boolean(result.ok),
        checks,
        failedChecks
      };
    } catch (error) {
      const resolved = resolveError(error, "DIAGNOSE_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      return {
        ok: false,
        checks: [],
        failedChecks: [],
        error: resolved
      };
    } finally {
      if (!background) {
        setBusy(false);
      }
    }
  }

  const refreshBridgeStatus = useCallback(
    async ({ silent = true }: { silent?: boolean } = {}): Promise<void> => {
      if (!bridgeAvailable) {
        setBridgeStatus({
          bridgeReady: false,
          allegroRunning: false,
          mode: "Web Preview"
        });
        setCaptureBridgeStatus({
          bridgeReady: false,
          captureRunning: false,
          mode: "Web Preview"
        });
        return;
      }

      const [allegroStatusResult, captureStatusResult] = await Promise.allSettled([
        boomskillApi.getBridgeStatus(),
        boomskillApi.getCaptureBridgeStatus()
      ]);

      if (allegroStatusResult.status === "fulfilled") {
        setBridgeStatus(allegroStatusResult.value || null);
      } else if (!silent) {
        const resolved = resolveError(allegroStatusResult.reason, "BRIDGE_STATUS_ERROR");
        appendLog(`[error][${resolved.code}] ${resolved.message}`);
        if (resolved.detail) {
          appendLog(`[error-detail] ${resolved.detail}`);
        }
      }

      if (captureStatusResult.status === "fulfilled") {
        setCaptureBridgeStatus(captureStatusResult.value || null);
      } else if (!silent) {
        const resolved = resolveError(
          captureStatusResult.reason,
          "CAPTURE_BRIDGE_STATUS_ERROR"
        );
        appendLog(`[error][${resolved.code}] ${resolved.message}`);
        if (resolved.detail) {
          appendLog(`[error-detail] ${resolved.detail}`);
        }
      }
    },
    [appendLog, bridgeAvailable]
  );

  function runInstall(): Promise<ActionResult<InstallResult>> {
    return runAction(() => boomskillApi.runInstall());
  }

  async function handleSettingsAutoDetect(): Promise<void> {
    if (!ensureBridgeOrNotify("Auto detect")) {
      return;
    }

    const result = await autoDetectAllegro({
      silent: false,
      persist: true
    });
    if (result?.found && result.path) {
      toast.success("Allegro executable detected.", {
        description: result.path
      });
      return;
    }
    if (result?.found === false) {
      toast.warning("No Allegro executable detected.");
      return;
    }
    toast.error("Auto detect failed. Check Process Log for details.");
  }

  async function handleSettingsAutoDetectCapture(): Promise<void> {
    if (!ensureBridgeOrNotify("Auto detect Capture")) {
      return;
    }

    const result = await autoDetectCapture({
      silent: false,
      persist: true
    });
    if (result?.found && result.path) {
      toast.success("Capture executable detected.", {
        description: result.path
      });
      return;
    }
    if (result?.found === false) {
      toast.warning("No Capture executable detected.");
      return;
    }
    toast.error("Capture auto detect failed. Check Process Log for details.");
  }

  async function handleSettingsBrowseExecutable(): Promise<void> {
    if (!ensureBridgeOrNotify("Executable picker")) {
      return;
    }

    try {
      const selected = await pickExecutable();
      if (selected) {
        toast.success("Executable selected.", {
          description: selected
        });
      } else {
        toast.info("Executable selection cancelled.");
      }
    } catch (error) {
      const resolved = resolveError(error, "PICK_EXECUTABLE_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      toast.error("Failed to open executable picker.", {
        description: resolved.message
      });
    }
  }

  async function handleSettingsBrowseCaptureExecutable(): Promise<void> {
    if (!ensureBridgeOrNotify("Capture executable picker")) {
      return;
    }

    try {
      const selected = await pickCaptureExecutable();
      if (selected) {
        toast.success("Capture executable selected.", {
          description: selected
        });
      } else {
        toast.info("Capture executable selection cancelled.");
      }
    } catch (error) {
      const resolved = resolveError(error, "PICK_CAPTURE_EXECUTABLE_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      toast.error("Failed to open Capture executable picker.", {
        description: resolved.message
      });
    }
  }

  async function handleSettingsSave(): Promise<void> {
    if (!ensureBridgeOrNotify("Save settings")) {
      return;
    }

    try {
      await saveSettings();
      toast.success("Settings saved.");
    } catch (error) {
      const resolved = resolveError(error, "SAVE_SETTINGS_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      toast.error("Failed to save settings.", {
        description: resolved.message
      });
    }
  }

  async function handleSettingsDiagnose(): Promise<void> {
    if (!ensureBridgeOrNotify("Diagnose")) {
      return;
    }

    const result = await runDiagnose();
    if (result.ok) {
      toast.success("Diagnose passed.");
      return;
    }
    if (result.error) {
      toast.error("Diagnose failed.", {
        description: result.error.message
      });
      return;
    }
    const failedCount = result.failedChecks.length;
    toast.warning("Diagnose completed with warnings.", {
      description:
        failedCount > 0
          ? `${failedCount} checks failed. See Process Log for details.`
          : "See Process Log for details."
    });
  }

  async function handleSettingsInstall(): Promise<void> {
    if (!ensureBridgeOrNotify("Install")) {
      return;
    }

    const result = await runInstall();
    if (result.ok) {
      const installInfo = result.data ?? {};
      const status = installInfo.status ? String(installInfo.status) : "completed";
      const ilinitPath = installInfo.ilinitPath ? String(installInfo.ilinitPath) : "";
      const captureAutoloadPath = installInfo.captureAutoloadPath
        ? String(installInfo.captureAutoloadPath)
        : "";
      const detailParts = [`Status: ${status}.`];
      if (ilinitPath) {
        detailParts.push(`Allegro: ${ilinitPath}`);
      }
      if (captureAutoloadPath) {
        detailParts.push(`Capture: ${captureAutoloadPath}`);
      }
      toast.success("Install completed.", {
        description: detailParts.join(" ")
      });
      return;
    }
    toast.error("Install failed.", {
      description: result.error.message || "Check Process Log for details."
    });
  }

  async function runOtaAction(
    actionLabel: string,
    action: () => Promise<OtaStatus>,
    successMessage?: string
  ): Promise<void> {
    if (!ensureBridgeOrNotify(actionLabel)) {
      return;
    }
    setOtaBusy(true);
    try {
      const status = await action();
      setOtaStatus(status);
      if (successMessage) {
        toast.success(successMessage, {
          description: status.message || undefined
        });
      }
    } catch (error) {
      const resolved = resolveError(error, "OTA_ACTION_FAILED");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      if (resolved.detail) {
        appendLog(`[error-detail] ${resolved.detail}`);
      }
      toast.error(`${actionLabel} failed.`, {
        description: resolved.message
      });
    } finally {
      setOtaBusy(false);
    }
  }

  async function refreshOtaStatus(): Promise<void> {
    await runOtaAction("Refresh OTA status", () => loadOtaStatus());
  }

  async function checkForOtaUpdates(): Promise<void> {
    await runOtaAction("Check OTA updates", () => boomskillApi.checkForOtaUpdates(), "Update check started.");
  }

  async function downloadOtaUpdate(): Promise<void> {
    await runOtaAction("Download OTA update", () => boomskillApi.downloadOtaUpdate(), "Update download started.");
  }

  async function installOtaUpdate(): Promise<void> {
    await runOtaAction("Install OTA update", () => boomskillApi.installOtaUpdate(), "Installing update.");
  }

  async function cancelOtaCountdown(): Promise<void> {
    await runOtaAction("Cancel OTA countdown", () => boomskillApi.cancelOtaCountdown(), "Install countdown cancelled.");
  }

  async function runPlaceSilk(): Promise<void> {
    if (!ensureBridgeOrNotify("Place silk")) {
      return;
    }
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

    const result = await runAction<void>(async () => {
      let mode: SilkState["mode"] = silk.mode;
      let bmpPath = silk.bmpPath;
      let cleanupBmp = false;

      if (silk.mode === "text") {
        const bytes = buildMonochromeBmpFromText({
          text: silk.text,
          font: silk.font,
          style: silk.style,
          sizeMm: silk.picSizeMm
        });
        const saved = await boomskillApi.saveTempSilkBmp({ bytes });
        bmpPath = saved.path;
        mode = "bmp";
        cleanupBmp = true;
        appendLog(`[silk] Generated temp BMP in renderer: ${bmpPath}`);
      }

      await boomskillApi.placeSilk({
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

    if (result.ok) {
      toast.success("Silk placed successfully.");
      return;
    }

    if (result.error.code === "SILK_PLACE_CANCELLED") {
      toast.warning("Silk placement was cancelled.");
      return;
    }

    toast.error("Silk placement failed.", {
      description: result.error.message || "Check Allegro state and logs, then retry."
    });
  }

  async function runAutoVia(params: AutoViaPayload): Promise<void> {
    if (!ensureBridgeOrNotify("Auto via")) {
      return;
    }
    toast.info("Running auto via placement...");

    const result = await runAction<void>(async () => {
      await boomskillApi.autoVia(params);
    });

    if (result.ok) {
      toast.success("Auto via completed successfully.");
      return;
    }

    toast.error("Auto via failed.", {
      description: result.error.message || "Check Allegro state and logs, then retry."
    });
  }

  async function runAddDynShape(params: AddDynShapePayload): Promise<void> {
    if (!ensureBridgeOrNotify("Add dynamic shape")) {
      return;
    }
    toast.info("Adding dynamic shape...");

    const result = await runAction<void>(async () => {
      await boomskillApi.addDynShape(params);
    });

    if (result.ok) {
      toast.success("Dynamic shape added successfully.");
      return;
    }

    toast.error("Add dynamic shape failed.", {
      description: result.error.message || "Check Allegro state and logs, then retry."
    });
  }

  async function runCreatePad(params: CreatePadPayload): Promise<void> {
    if (!ensureBridgeOrNotify("Create pad")) {
      return;
    }
    toast.info("Creating pad...");

    const result = await runAction<CreatePadResult>(() => boomskillApi.createPad(params));

    if (result.ok) {
      const detail = result.data;
      if (detail.alreadyExists) {
        toast.warning("Pad file already exists.", {
          description: detail.filePath || "Use another pad name or output directory."
        });
        return;
      }
      toast.success("Pad created successfully.");
      return;
    }

    if (result.error.code === "CREATE_PAD_ALREADY_EXISTS") {
      toast.warning("Pad file already exists.", {
        description: result.error.detail || "Use another pad name or output directory."
      });
      return;
    }

    toast.error("Create pad failed.", {
      description: result.error.message || "Check Allegro state and logs, then retry."
    });
  }

  async function getSymbolList(): Promise<string[]> {
    if (!bridgeAvailable) {
      toast.error("Bridge not available.");
      return [];
    }
    try {
      const symbols = await boomskillApi.getSymbolList();
      return Array.isArray(symbols) ? symbols : [];
    } catch (error) {
      const resolved = resolveError(error, "GET_SYMBOL_LIST_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      toast.error("Failed to get symbol list.", {
        description: resolved.message
      });
      return [];
    }
  }

  async function exportSymbols(symbols: string[], outputDir: string): Promise<void> {
    if (!ensureBridgeOrNotify("Export symbols")) {
      return;
    }
    if (!symbols.length) {
      toast.error("No symbols selected.");
      return;
    }
    toast.info(`Exporting ${symbols.length} symbol(s)...`);

    const result = await runAction<void>(async () => {
      await boomskillApi.exportSymbols({ symbols, outputDir });
    });

    if (result.ok) {
      toast.success("Symbols exported successfully.");
      return;
    }

    toast.error("Export symbols failed.", {
      description: result.error.message || "Check Allegro state and logs, then retry."
    });
  }

  async function getInstalledPackages(): Promise<PackageInfo[]> {
    if (!bridgeAvailable) {
      toast.error("Bridge not available.");
      return [];
    }
    try {
      const packages = await boomskillApi.getInstalledPackages();
      return Array.isArray(packages) ? packages : [];
    } catch (error) {
      const resolved = resolveError(error, "GET_PACKAGES_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
      toast.error("Failed to get package list.", {
        description: resolved.message
      });
      return [];
    }
  }

  async function installPackage(packageId: string): Promise<void> {
    if (!ensureBridgeOrNotify("Install package")) {
      return;
    }
    toast.info("Installing package...");

    const result = await runAction<void>(async () => {
      await boomskillApi.installPackage({ packageId });
    });

    if (result.ok) {
      toast.success("Package installed successfully.");
      return;
    }

    toast.error("Install package failed.", {
      description: result.error.message || "Check logs for details."
    });
  }

  async function uninstallPackage(packageId: string): Promise<void> {
    if (!ensureBridgeOrNotify("Uninstall package")) {
      return;
    }
    toast.info("Uninstalling package...");

    const result = await runAction<void>(async () => {
      await boomskillApi.uninstallPackage({ packageId });
    });

    if (result.ok) {
      toast.success("Package uninstalled successfully.");
      return;
    }

    toast.error("Uninstall package failed.", {
      description: result.error.message || "Check logs for details."
    });
  }

  async function updatePackage(packageId: string): Promise<void> {
    if (!ensureBridgeOrNotify("Update package")) {
      return;
    }
    toast.info("Updating package...");

    const result = await runAction<void>(async () => {
      await boomskillApi.updatePackage({ packageId });
    });

    if (result.ok) {
      toast.success("Package updated successfully.");
      return;
    }

    toast.error("Update package failed.", {
      description: result.error.message || "Check logs for details."
    });
  }

  function clearLogs(): void {
    setLogs([]);
  }

  function handleSettingsClearLogs(): void {
    const hadLogs = logs.length > 0;
    clearLogs();
    toast.info(hadLogs ? "Process logs cleared." : "No logs to clear.");
  }

  useEffect(() => {
    updateBmpPreview();
  }, [updateBmpPreview]);

  useEffect(() => {
    const disposeLogListener = boomskillApi.onLog((line) => appendLog(line));
    const disposeOtaStatusListener = boomskillApi.onOtaStatus((status) => {
      setOtaStatus(status as OtaStatus);
    });

    async function bootstrap(): Promise<void> {
      try {
        const settings = await loadSettings();
        await loadWindowState();
        await loadOtaStatus();
        await loadSystemFontFamilies();
        await refreshBridgeStatus({ silent: true });
        if (!bridgeAvailable) {
          appendLog("[info] Running in browser preview mode without Electron bridge.");
          return;
        }
        if (!String(settings.allegroExe || "").trim()) {
          await autoDetectAllegro({
            silent: false,
            persist: true,
            preferredPath: ""
          });
        }
      } catch (error) {
        const resolved = resolveError(error, "BOOTSTRAP_ERROR");
        appendLog(`[error][${resolved.code}] ${resolved.message}`);
        if (resolved.detail) {
          appendLog(`[error-detail] ${resolved.detail}`);
        }
      }
    }

    void bootstrap();

    if (bridgeAvailable) {
      startupDiagnoseTimerRef.current = window.setTimeout(() => {
        void runDiagnose({ background: true, persistSettings: false });
      }, STARTUP_DIAGNOSE_DELAY_MS);
      bridgeStatusTimerRef.current = window.setInterval(() => {
        void refreshBridgeStatus({ silent: true });
      }, BRIDGE_STATUS_REFRESH_MS);
    }

    return () => {
      if (startupDiagnoseTimerRef.current !== null) {
        window.clearTimeout(startupDiagnoseTimerRef.current);
        startupDiagnoseTimerRef.current = null;
      }
      if (bridgeStatusTimerRef.current !== null) {
        window.clearInterval(bridgeStatusTimerRef.current);
        bridgeStatusTimerRef.current = null;
      }
      revokeGeneratedPreviewUrl();
      disposeLogListener();
      disposeOtaStatusListener();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appendLog, bridgeAvailable, refreshBridgeStatus, revokeGeneratedPreviewUrl]);

  function toggleTheme(): void {
    const next = currentTheme === "dark" ? "light" : "dark";
    setTheme(next);
  }

  async function toggleAlwaysOnTop(): Promise<void> {
    if (!bridgeAvailable) {
      return;
    }
    try {
      const state = await boomskillApi.setAlwaysOnTop(!alwaysOnTop);
      setAlwaysOnTop(Boolean(state.alwaysOnTop));
    } catch (error) {
      const resolved = resolveError(error, "WINDOW_TOPMOST_ERROR");
      appendLog(`[error][${resolved.code}] ${resolved.message}`);
    }
  }

  function toggleSettingsView(): void {
    navigate(currentView === "settings" ? HOME_ROUTE_PATH : SETTINGS_ROUTE_PATH);
  }

  function goHome(): void {
    navigate(HOME_ROUTE_PATH);
  }

  const currentTheme: ThemeMode = resolvedTheme === "dark" ? "dark" : "light";

  return (
    <main className="flex h-screen flex-col overflow-hidden">
      <AppHeader
        currentView={currentView}
        theme={currentTheme}
        alwaysOnTop={alwaysOnTop}
        showWindowControls={bridgeAvailable}
        toggleAlwaysOnTop={toggleAlwaysOnTop}
        toggleTheme={toggleTheme}
        toggleSettingsView={toggleSettingsView}
        minimizeWindow={minimizeWindow}
        busy={busy}
        closeWindow={closeWindow}
      />

      <div className="flex-1 overflow-hidden">
          <AppContent
            currentView={currentView}
            selectedToolId={selectedToolId}
            goHome={goHome}
            silk={silk}
            setSilk={setSilk}
            busy={busy}
            bridgeAvailable={bridgeAvailable}
            pickBmp={pickBmp}
            pickDirectory={pickDirectory}
            bmpPreviewSrc={bmpPreviewSrc}
            bmpPreviewHint={bmpPreviewHint}
            bmpPreviewError={bmpPreviewError}
            setBmpPreviewError={setBmpPreviewError}
            runPlaceSilk={runPlaceSilk}
            runAutoVia={runAutoVia}
            runAddDynShape={runAddDynShape}
            runCreatePad={runCreatePad}
            getSymbolList={getSymbolList}
            exportSymbols={exportSymbols}
            getInstalledPackages={getInstalledPackages}
            installPackage={installPackage}
            uninstallPackage={uninstallPackage}
            updatePackage={updatePackage}
            toFiniteNumber={toFiniteNumber}
            form={form}
            setForm={setForm}
            pickExecutable={handleSettingsBrowseExecutable}
            pickCaptureExecutable={handleSettingsBrowseCaptureExecutable}
            autoDetectAllegro={handleSettingsAutoDetect}
            autoDetectCapture={handleSettingsAutoDetectCapture}
            saveSettings={handleSettingsSave}
            runDiagnose={handleSettingsDiagnose}
            runInstall={handleSettingsInstall}
            otaStatus={otaStatus}
            otaBusy={otaBusy}
            refreshOtaStatus={refreshOtaStatus}
            checkForOtaUpdates={checkForOtaUpdates}
            downloadOtaUpdate={downloadOtaUpdate}
            installOtaUpdate={installOtaUpdate}
            cancelOtaCountdown={cancelOtaCountdown}
            logs={logs}
            clearLogs={handleSettingsClearLogs}
            fontFamilyOptions={fontFamilyOptions}
            layerClassOptions={LAYER_CLASS_OPTIONS}
            layerSubclassOptions={LAYER_SUBCLASS_OPTIONS}
          />
      </div>
      <AppFooter bridgeStatus={bridgeStatus} captureBridgeStatus={captureBridgeStatus} />
    </main>
  );
}
