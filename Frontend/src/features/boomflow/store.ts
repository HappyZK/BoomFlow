import { create } from "zustand";
import { toast } from "sonner";
import {
  boomflowApi,
  isNativeBridgeAvailable
} from "@/features/boomflow/api/boomflow-api";
import {
  DEFAULT_FONT_FAMILY_OPTIONS,
  LAYER_CLASS_OPTIONS,
  LAYER_SUBCLASS_OPTIONS
} from "@/features/boomflow/constants";
import type {
  ActionResult,
  AddDynShapePayload,
  AppFormState,
  AutoDetectAllegroResult,
  AutoViaPayload,
  BridgeStatus,
  CaptureBridgeStatus,
  CreatePadPayload,
  CreatePadResult,
  DiagnoseCheck,
  InstallResult,
  LogEntry,
  LogType,
  PackageInfo,
  ResolvedError,
  ResourceUpdateStatus,
  SilkState
} from "@/features/boomflow/types";
import {
  buildMonochromeBmpFromText,
  mergeFontFamilyOptions,
  resolveError,
  toFiniteNumber
} from "@/features/boomflow/utils";
import i18n from "@/i18n";

// ── 默认值 ──

const MAX_LOG_ENTRIES = 500;
let bridgeStatusRefreshRequestId = 0;

function resolveAutoViaErrorDescription(error: ResolvedError): string {
  const detail = String(error.detail || "").trim();
  const fallback = error.message || i18n.t("store:checkAllegroAndLogs");
  if (!detail) return fallback;

  const netMatch = detail.match(/^Net "(.+)" does not exist in the current design\.$/i);
  if (netMatch) return i18n.t("store:autoViaErrorNetMissing", { netName: netMatch[1] });

  const viaMatch = detail.match(/^Selected via "(.+)" has no valid bounding box\.$/i);
  if (viaMatch) return i18n.t("store:autoViaErrorViaInvalid", { viaName: viaMatch[1] });

  const normalized = detail.toLowerCase();
  if (normalized.includes("no design is open")) return i18n.t("store:autoViaErrorNoDesign");
  if (normalized.includes("initialization failed")) return i18n.t("store:autoViaErrorInitFailed");
  if (normalized.includes("no via definition is available")) return i18n.t("store:autoViaErrorNoViaDefinition");
  if (normalized.includes("no valid route keepin shape found")) return i18n.t("store:autoViaErrorKeepinMissing");
  if (normalized.includes("invalid spacing or grid value")) return i18n.t("store:autoViaErrorInvalidSpacing");
  if (normalized.includes("no candidate via locations were found inside route keepin")) return i18n.t("store:autoViaErrorNoCandidates");
  if (normalized.includes("no vias were created")) return i18n.t("store:autoViaErrorNoViasCreated");
  if (normalized.includes("execution failed in allegro")) return i18n.t("store:autoViaErrorExecutionFailed");
  return fallback;
}

const DEFAULT_SILK_STATE: SilkState = {
  mode: "text",
  text: "BoomFlow",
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

// ── Store 类型 ──

interface AppState {
  // 桥接可用性
  bridgeAvailable: boolean;

  // 设置
  form: AppFormState;
  setForm: (updater: AppFormState | ((prev: AppFormState) => AppFormState)) => void;

  // 忙碌状态
  busy: boolean;

  // 窗口状态
  alwaysOnTop: boolean;

  // Silk 放置状态
  silk: SilkState;
  setSilk: (updater: SilkState | ((prev: SilkState) => SilkState)) => void;

  // BMP 预览 (由外部 hook 写入)
  bmpPreviewSrc: string;
  bmpPreviewHint: string;
  bmpPreviewError: string;
  setBmpPreviewSrc: (v: string) => void;
  setBmpPreviewHint: (v: string) => void;
  setBmpPreviewError: (v: string) => void;

  // 字体与层选项
  fontFamilyOptions: string[];
  fontFamilyOptionsLoaded: boolean;
  layerClassOptions: string[];
  layerSubclassOptions: string[];

  // 日志
  logs: LogEntry[];
  appendLog: (message: string, type?: LogType) => void;
  clearLogs: () => void;

  // 桥接状态
  bridgeStatus: BridgeStatus | null;
  captureBridgeStatus: CaptureBridgeStatus | null;

  // 资源更新
  resourceUpdateStatus: ResourceUpdateStatus | null;
  resourceUpdateBusy: boolean;

  // ── Actions ──
  loadSettings: () => Promise<AppFormState>;
  saveSettings: () => Promise<void>;
  loadWindowState: () => Promise<void>;
  loadSystemFontFamilies: () => Promise<void>;
  closeWindow: () => Promise<void>;
  minimizeWindow: () => Promise<void>;
  toggleAlwaysOnTop: () => Promise<void>;

  // 自动检测
  autoDetectAllegro: (opts?: { silent?: boolean; persist?: boolean; preferredPath?: string }) => Promise<AutoDetectAllegroResult | null>;
  autoDetectCapture: (opts?: { silent?: boolean; persist?: boolean; preferredPath?: string }) => Promise<AutoDetectAllegroResult | null>;

  // 文件选择
  pickExecutable: () => Promise<string | null>;
  pickCaptureExecutable: () => Promise<string | null>;
  pickBmp: () => Promise<string | null>;
  pickDirectory: () => Promise<string | null>;

  // 桥接状态刷新
  refreshBridgeStatus: (opts?: { silent?: boolean }) => Promise<void>;
  setAllegroBridgeTargetPort: (port: number | null) => Promise<void>;
  setCaptureActiveDesign: (path: string | null) => Promise<void>;
  setBridgeStatus: (s: BridgeStatus | null) => void;
  setCaptureBridgeStatus: (s: CaptureBridgeStatus | null) => void;

  // 资源更新
  loadResourceUpdateStatus: () => Promise<void>;
  refreshResourceUpdateStatus: () => Promise<void>;
  checkForResourceUpdates: () => Promise<void>;
  downloadResourceUpdate: () => Promise<void>;
  applyResourceUpdate: () => Promise<void>;
  setResourceUpdateStatus: (s: ResourceUpdateStatus) => void;

  // Allegro 操作
  runPlaceSilk: () => Promise<void>;
  runAutoVia: (params: AutoViaPayload) => Promise<void>;
  runAddDynShape: (params: AddDynShapePayload) => Promise<void>;
  runCreatePad: (params: CreatePadPayload) => Promise<void>;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (symbols: string[], outputDir: string) => Promise<void>;
  getInstalledPackages: () => Promise<PackageInfo[]>;
  installPackage: (packageId: string) => Promise<void>;
  uninstallPackage: (packageId: string) => Promise<void>;
  updatePackage: (packageId: string) => Promise<void>;

  // Settings 页面专用 handler（含 toast 反馈）
  handleSettingsBrowseExecutable: () => Promise<void>;
  handleSettingsBrowseCaptureExecutable: () => Promise<void>;
  handleSettingsAutoDetect: () => Promise<void>;
  handleSettingsAutoDetectCapture: () => Promise<void>;
  handleSettingsSave: () => Promise<void>;
  handleSettingsDiagnose: () => Promise<void>;
  handleSettingsInstall: () => Promise<void>;
  setupBridge: () => Promise<void>;

  // 工具
  toFiniteNumber: (value: unknown, fallback?: number) => number;
}

// ── 辅助 ──

function createBridgeUnavailableError(actionLabel: string): ResolvedError {
  return {
    code: "ELECTRON_API_UNAVAILABLE",
    message: `${actionLabel} requires the BoomFlow desktop bridge.`,
    detail: "Run this UI inside the BoomFlow desktop app."
  };
}

// ── Store 创建 ──

export const useAppStore = create<AppState>((set, get) => {
  function logError(resolved: ResolvedError): void {
    const { appendLog } = get();
    appendLog(`[error][${resolved.code}] ${resolved.message}`);
    if (resolved.detail) appendLog(`[error-detail] ${resolved.detail}`);
  }

  function ensureBridgeOrNotify(actionLabel: string): boolean {
    if (get().bridgeAvailable) return true;
    const error = createBridgeUnavailableError(actionLabel);
    get().appendLog(`[warn] ${error.message}`);
    toast.info(i18n.t("store:bridgeUnavailable"), { description: error.message });
    return false;
  }

  async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
    set({ busy: true });
    try {
      await get().saveSettings();
      const data = await fn();
      return { ok: true, data };
    } catch (error) {
      const resolved = resolveError(error, "UNHANDLED_ERROR");
      logError(resolved);
      return { ok: false, error: resolved };
    } finally {
      set({ busy: false });
    }
  }

  return {
    // ── 初始状态 ──
    bridgeAvailable: isNativeBridgeAvailable(),
    form: { cadenceRoot: "", allegroExe: "", captureExe: "", componentLibraryUrl: "", aiProvider: "claude", aiBaseUrl: "", aiApiKey: "", aiModel: "" },
    busy: false,
    alwaysOnTop: false,
    silk: DEFAULT_SILK_STATE,
    bmpPreviewSrc: "",
    bmpPreviewHint: "",
    bmpPreviewError: "",
    fontFamilyOptions: DEFAULT_FONT_FAMILY_OPTIONS,
    fontFamilyOptionsLoaded: false,
    layerClassOptions: LAYER_CLASS_OPTIONS,
    layerSubclassOptions: LAYER_SUBCLASS_OPTIONS,
    logs: [],
    bridgeStatus: null,
    captureBridgeStatus: null,
    resourceUpdateStatus: null,
    resourceUpdateBusy: false,

    // ── Setters ──
    setForm: (updater) =>
      set((s) => ({
        form: typeof updater === "function" ? updater(s.form) : updater
      })),
    setSilk: (updater) =>
      set((s) => ({
        silk: typeof updater === "function" ? updater(s.silk) : updater
      })),
    setBmpPreviewSrc: (v) => set({ bmpPreviewSrc: v }),
    setBmpPreviewHint: (v) => set({ bmpPreviewHint: v }),
    setBmpPreviewError: (v) => set({ bmpPreviewError: v }),
    setBridgeStatus: (s) => set({ bridgeStatus: s }),
    setCaptureBridgeStatus: (s) => set({ captureBridgeStatus: s }),
    setResourceUpdateStatus: (s) => set({ resourceUpdateStatus: s }),

    // ── 日志 ──
    appendLog: (message, type = "system") =>
      set((s) => {
        const entry: LogEntry = { timestamp: Date.now(), type, message };
        const next = [...s.logs, entry];
        return { logs: next.length > MAX_LOG_ENTRIES ? next.slice(-MAX_LOG_ENTRIES) : next };
      }),
    clearLogs: () => set({ logs: [] }),

    // ── Settings ──
    loadSettings: async () => {
      const settings = await boomflowApi.getSettings();
      const form: AppFormState = {
        cadenceRoot: settings.cadenceRoot || "",
        allegroExe: settings.allegroExe || "",
        captureExe: settings.captureExe || "",
        componentLibraryUrl: settings.componentLibraryUrl || "",
        aiProvider: ["claude","openai","doubao","qwen","zhipu","custom"].includes(settings.aiProvider) ? settings.aiProvider : "claude",
        aiBaseUrl: settings.aiBaseUrl || "",
        aiApiKey: settings.aiApiKey || "",
        aiModel: settings.aiModel || ""
      };
      set({ form });
      return form;
    },
    saveSettings: async () => {
      const { form } = get();
      await boomflowApi.saveSettings({
        cadenceRoot: form.cadenceRoot.trim(),
        allegroExe: form.allegroExe.trim(),
        captureExe: form.captureExe.trim(),
        componentLibraryUrl: form.componentLibraryUrl.trim(),
        aiProvider: form.aiProvider,
        aiBaseUrl: form.aiBaseUrl.trim(),
        aiApiKey: form.aiApiKey.trim(),
        aiModel: form.aiModel.trim()
      });
    },
    loadWindowState: async () => {
      const state = await boomflowApi.getWindowState();
      set({ alwaysOnTop: Boolean(state.alwaysOnTop) });
    },
    loadSystemFontFamilies: async () => {
      if (get().fontFamilyOptionsLoaded) {
        return;
      }
      const { appendLog } = get();
      try {
        const result = await boomflowApi.getSystemFontFamilies();
        set({
          fontFamilyOptions: mergeFontFamilyOptions(result.fonts),
          fontFamilyOptionsLoaded: true
        });
      } catch {
        appendLog("[warn] Cannot read system fonts. Fallback to default font list.");
        set({
          fontFamilyOptions: mergeFontFamilyOptions(),
          fontFamilyOptionsLoaded: true
        });
      }
    },

    // ── 窗口操作 ──
    closeWindow: async () => {
      if (!get().bridgeAvailable) return;
      try {
        await boomflowApi.closeWindow();
      } catch (error) {
        logError(resolveError(error, "WINDOW_CLOSE_ERROR"));
      }
    },
    minimizeWindow: async () => {
      if (!get().bridgeAvailable) return;
      try {
        await boomflowApi.minimizeWindow();
      } catch (error) {
        logError(resolveError(error, "WINDOW_MINIMIZE_ERROR"));
      }
    },
    toggleAlwaysOnTop: async () => {
      if (!get().bridgeAvailable) return;
      try {
        const state = await boomflowApi.setAlwaysOnTop(!get().alwaysOnTop);
        set({ alwaysOnTop: Boolean(state.alwaysOnTop) });
      } catch (error) {
        logError(resolveError(error, "WINDOW_TOPMOST_ERROR"));
      }
    },

    // ── 自动检测 ──
    autoDetectAllegro: async ({ silent = false, persist = true, preferredPath = "" } = {}) => {
      const { form, appendLog } = get();
      try {
        const result = await boomflowApi.autoDetectAllegro({
          preferredPath: String(preferredPath || form.allegroExe || "").trim(),
          timeoutMs: 9000
        });
        if (result.found && result.path) {
          set((s) => ({ form: { ...s.form, allegroExe: result.path ?? "" } }));
          if (persist) await boomflowApi.saveSettings({ allegroExe: result.path });
          if (!silent) appendLog(`[detect] Allegro executable detected: ${result.path}`);
        } else if (!silent) {
          appendLog("[detect] No Allegro executable detected automatically.");
        }
        return result;
      } catch (error) {
        if (!silent) logError(resolveError(error, "AUTO_DETECT_ALLEGRO_ERROR"));
        return null;
      }
    },
    autoDetectCapture: async ({ silent = false, persist = true, preferredPath = "" } = {}) => {
      const { form, appendLog } = get();
      try {
        const result = await boomflowApi.autoDetectCapture({
          preferredPath: String(preferredPath || form.captureExe || "").trim(),
          timeoutMs: 9000
        });
        if (result.found && result.path) {
          set((s) => ({ form: { ...s.form, captureExe: result.path ?? "" } }));
          if (persist) await boomflowApi.saveSettings({ captureExe: result.path });
          if (!silent) appendLog(`[detect] Capture executable detected: ${result.path}`);
        } else if (!silent) {
          appendLog("[detect] No Capture executable detected automatically.");
        }
        return result;
      } catch (error) {
        if (!silent) logError(resolveError(error, "AUTO_DETECT_CAPTURE_ERROR"));
        return null;
      }
    },

    // ── 文件选择 ──
    pickExecutable: async () => {
      const selected = await boomflowApi.pickExecutable();
      if (selected) set((s) => ({ form: { ...s.form, allegroExe: selected } }));
      return selected;
    },
    pickCaptureExecutable: async () => {
      const selected = await boomflowApi.pickExecutable();
      if (selected) set((s) => ({ form: { ...s.form, captureExe: selected } }));
      return selected;
    },
    pickBmp: async () => {
      const selected = await boomflowApi.pickBmp();
      if (selected) set((s) => ({ silk: { ...s.silk, bmpPath: selected } }));
      return selected;
    },
    pickDirectory: async () => {
      return await boomflowApi.pickDirectory();
    },

    // ── 桥接状态 ──
    refreshBridgeStatus: async ({ silent = false } = {}) => {
      if (!get().bridgeAvailable) return;
      const requestId = ++bridgeStatusRefreshRequestId;
      const applyIfCurrent = (nextState: Partial<AppState>) => {
        if (requestId === bridgeStatusRefreshRequestId) {
          set(nextState);
        }
      };

      const allegroStatus = boomflowApi
        .getBridgeStatus()
        .then((status) => applyIfCurrent({ bridgeStatus: status }))
        .catch((error) => {
          if (!silent && requestId === bridgeStatusRefreshRequestId) {
            logError(resolveError(error, "BRIDGE_STATUS_ERROR"));
          }
        });

      const captureStatus = boomflowApi
        .getCaptureBridgeStatus()
        .then((status) => applyIfCurrent({ captureBridgeStatus: status }))
        .catch((error) => {
          if (!silent && requestId === bridgeStatusRefreshRequestId) {
            logError(resolveError(error, "CAPTURE_BRIDGE_STATUS_ERROR"));
          }
        });

      await Promise.allSettled([allegroStatus, captureStatus]);
    },

    // ── 资源更新 ──
    setAllegroBridgeTargetPort: async (port) => {
      if (!ensureBridgeOrNotify("Select Allegro session")) return;
      const previousStatus = get().bridgeStatus;
      const previousSelectedPort = previousStatus?.selectedPort ?? null;

      if (previousSelectedPort === port) {
        return;
      }

      if (previousStatus) {
        set({
          bridgeStatus: {
            ...previousStatus,
            selectedPort: port
          }
        });
      }

      try {
        const status = await boomflowApi.setAllegroBridgeTargetPort({ port });
        set({ bridgeStatus: status });
      } catch (error) {
        if (previousStatus) {
          set({ bridgeStatus: previousStatus });
        }
        const resolved = resolveError(error, "BRIDGE_STATUS_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedSelectAllegroSession"), {
          description: resolved.message || i18n.t("store:checkBridgeStateAndRetry")
        });
      }
    },

    setCaptureActiveDesign: async (path) => {
      if (!ensureBridgeOrNotify("Select Capture design")) return;
      const previousStatus = get().captureBridgeStatus;
      const previousSelected = previousStatus?.selectedDesign ?? null;

      if (previousSelected === path) {
        return;
      }

      if (previousStatus) {
        set({
          captureBridgeStatus: {
            ...previousStatus,
            selectedDesign: path
          }
        });
      }

      try {
        const status = await boomflowApi.setCaptureActiveDesign({ path });
        set({ captureBridgeStatus: status });
      } catch (error) {
        if (previousStatus) {
          set({ captureBridgeStatus: previousStatus });
        }
        const resolved = resolveError(error, "CAPTURE_BRIDGE_STATUS_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedSelectCaptureDesign"), {
          description: resolved.message || i18n.t("store:checkBridgeStateAndRetry")
        });
      }
    },

    loadResourceUpdateStatus: async () => {
      if (!get().bridgeAvailable) return;
      try {
        const status = await boomflowApi.getResourceUpdateStatus();
        set({ resourceUpdateStatus: status });
      } catch (error) {
        logError(resolveError(error, "RESOURCE_UPDATE_STATUS_ERROR"));
      }
    },
    refreshResourceUpdateStatus: async () => {
      if (!ensureBridgeOrNotify("App update status")) return;
      await get().loadResourceUpdateStatus();
    },
    checkForResourceUpdates: async () => {
      if (!ensureBridgeOrNotify("Check for updates")) return;
      set({ resourceUpdateBusy: true });
      try {
        await boomflowApi.checkForResourceUpdates();
      } catch (error) {
        logError(resolveError(error, "RESOURCE_UPDATE_CHECK_ERROR"));
      } finally {
        set({ resourceUpdateBusy: false });
      }
    },
    downloadResourceUpdate: async () => {
      if (!ensureBridgeOrNotify("Download update")) return;
      set({ resourceUpdateBusy: true });
      try {
        await boomflowApi.downloadResourceUpdate();
      } catch (error) {
        logError(resolveError(error, "RESOURCE_UPDATE_DOWNLOAD_ERROR"));
      } finally {
        set({ resourceUpdateBusy: false });
      }
    },
    applyResourceUpdate: async () => {
      if (!ensureBridgeOrNotify("Apply update")) return;
      set({ resourceUpdateBusy: true });
      try {
        await boomflowApi.applyResourceUpdate();
      } catch (error) {
        logError(resolveError(error, "RESOURCE_UPDATE_APPLY_ERROR"));
      } finally {
        set({ resourceUpdateBusy: false });
      }
    },

    // ── Allegro 操作 ──
    runPlaceSilk: async () => {
      const { silk, appendLog } = get();
      if (!ensureBridgeOrNotify("Place silk")) return;
      if (silk.mode === "bmp" && !String(silk.bmpPath || "").trim()) {
        appendLog("[warn] BMP path is empty.");
        toast.error(i18n.t("store:bmpPathEmpty"));
        return;
      }
      if (silk.mode === "text" && !String(silk.text || "").trim()) {
        appendLog("[warn] Silk text is empty.");
        toast.error(i18n.t("store:silkTextEmpty"));
        return;
      }
      toast.info(i18n.t("store:switchToAllegro"), {
        description: silk.placeMode === "pick"
          ? i18n.t("store:leftClickCanvas")
          : i18n.t("store:autoPlaceXY")
      });
      const result = await runAction<void>(async () => {
        let mode: SilkState["mode"] = silk.mode;
        let bmpPath = silk.bmpPath;
        let cleanupBmp = false;
        if (silk.mode === "text") {
          const bytes = buildMonochromeBmpFromText({ text: silk.text, font: silk.font, style: silk.style, sizeMm: silk.picSizeMm });
          const saved = await boomflowApi.saveTempSilkBmp({ bytes });
          bmpPath = saved.path;
          mode = "bmp";
          cleanupBmp = true;
          appendLog(`[silk] Generated temp BMP in renderer: ${bmpPath}`);
        }
        await boomflowApi.placeSilk({
          mode, bmpPath, cleanupBmp,
          text: silk.text, font: silk.font, style: silk.style,
          layerClass: silk.layerClass, layerSubclass: silk.layerSubclass,
          picSizeMm: silk.picSizeMm, placeMode: silk.placeMode,
          xMm: silk.xMm, yMm: silk.yMm, neg: silk.neg
        });
      });
      if (result.ok) { toast.success(i18n.t("store:silkPlaced")); return; }
      if (result.error.code === "SILK_PLACE_CANCELLED") { toast.warning(i18n.t("store:silkCancelled")); return; }
      toast.error(i18n.t("store:silkFailed"), { description: result.error.message || i18n.t("store:checkAllegroAndLogs") });
    },

    runAutoVia: async (params) => {
      if (!ensureBridgeOrNotify("Auto via")) return;
      toast.info(i18n.t("store:runningAutoVia"));
      const result = await runAction<void>(async () => { await boomflowApi.autoVia(params); });
      if (result.ok) { toast.success(i18n.t("store:autoViaCompleted")); return; }
      toast.error(i18n.t("store:autoViaFailed"), { description: resolveAutoViaErrorDescription(result.error) });
    },

    runAddDynShape: async (params) => {
      if (!ensureBridgeOrNotify("Add dynamic shape")) return;
      toast.info(i18n.t("store:addingDynamicShape"));
      const result = await runAction<void>(async () => { await boomflowApi.addDynShape(params); });
      if (result.ok) { toast.success(i18n.t("store:dynamicShapeAdded")); return; }
      toast.error(i18n.t("store:addDynShapeFailed"), { description: result.error.message || i18n.t("store:checkAllegroAndLogs") });
    },

    runCreatePad: async (params) => {
      if (!ensureBridgeOrNotify("Create pad")) return;
      toast.info(i18n.t("store:creatingPad"));
      const result = await runAction<CreatePadResult>(() => boomflowApi.createPad(params));
      if (result.ok) {
        if (result.data.alreadyExists) {
          toast.warning(i18n.t("store:padAlreadyExists"), { description: result.data.filePath || i18n.t("store:useAnotherPadName") });
          return;
        }
        toast.success(i18n.t("store:padCreated"));
        return;
      }
      if (result.error.code === "CREATE_PAD_ALREADY_EXISTS") {
        toast.warning(i18n.t("store:padAlreadyExists"), { description: result.error.detail || i18n.t("store:useAnotherPadName") });
        return;
      }
      toast.error(i18n.t("store:createPadFailed"), { description: result.error.message || i18n.t("store:checkAllegroAndLogs") });
    },

    getSymbolList: async () => {
      if (!get().bridgeAvailable) { toast.error(i18n.t("store:bridgeNotAvailable")); return []; }
      try {
        const symbols = await boomflowApi.getSymbolList();
        return Array.isArray(symbols) ? symbols : [];
      } catch (error) {
        const resolved = resolveError(error, "GET_SYMBOL_LIST_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedGetSymbolList"), { description: resolved.message });
        return [];
      }
    },

    exportSymbols: async (symbols, outputDir) => {
      if (!ensureBridgeOrNotify("Export symbols")) return;
      if (!symbols.length) { toast.error(i18n.t("store:noSymbolsSelected")); return; }
      toast.info(i18n.t("store:exportingSymbols", { count: symbols.length }));
      const result = await runAction<void>(async () => { await boomflowApi.exportSymbols({ symbols, outputDir }); });
      if (result.ok) { toast.success(i18n.t("store:symbolsExported")); return; }
      toast.error(i18n.t("store:exportSymbolsFailed"), { description: result.error.message || i18n.t("store:checkAllegroAndLogs") });
    },

    getInstalledPackages: async () => {
      if (!get().bridgeAvailable) { toast.error(i18n.t("store:bridgeNotAvailable")); return []; }
      try {
        const packages = await boomflowApi.getInstalledPackages();
        return Array.isArray(packages) ? packages : [];
      } catch (error) {
        const resolved = resolveError(error, "GET_PACKAGES_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedGetPackageList"), { description: resolved.message });
        return [];
      }
    },

    installPackage: async (packageId) => {
      if (!ensureBridgeOrNotify("Install package")) return;
      toast.info(i18n.t("store:installingPackage"));
      const result = await runAction<void>(async () => { await boomflowApi.installPackage({ packageId }); });
      if (result.ok) { toast.success(i18n.t("store:packageInstalled")); return; }
      toast.error(i18n.t("store:installPackageFailed"), { description: result.error.message || i18n.t("store:checkLogsForDetails") });
    },

    uninstallPackage: async (packageId) => {
      if (!ensureBridgeOrNotify("Uninstall package")) return;
      toast.info(i18n.t("store:uninstallingPackage"));
      const result = await runAction<void>(async () => { await boomflowApi.uninstallPackage({ packageId }); });
      if (result.ok) { toast.success(i18n.t("store:packageUninstalled")); return; }
      toast.error(i18n.t("store:uninstallPackageFailed"), { description: result.error.message || i18n.t("store:checkLogsForDetails") });
    },

    updatePackage: async (packageId) => {
      if (!ensureBridgeOrNotify("Update package")) return;
      toast.info(i18n.t("store:updatingPackage"));
      const result = await runAction<void>(async () => { await boomflowApi.updatePackage({ packageId }); });
      if (result.ok) { toast.success(i18n.t("store:packageUpdated")); return; }
      toast.error(i18n.t("store:updatePackageFailed"), { description: result.error.message || i18n.t("store:checkLogsForDetails") });
    },

    // ── Settings 页面 handler ──
    handleSettingsBrowseExecutable: async () => {
      if (!ensureBridgeOrNotify("Executable picker")) return;
      try {
        const selected = await get().pickExecutable();
        if (selected) toast.success(i18n.t("store:executableSelected"), { description: selected });
        else toast.info(i18n.t("store:executableSelectionCancelled"));
      } catch (error) {
        const resolved = resolveError(error, "PICK_EXECUTABLE_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedOpenPicker"), { description: resolved.message });
      }
    },
    handleSettingsBrowseCaptureExecutable: async () => {
      if (!ensureBridgeOrNotify("Capture executable picker")) return;
      try {
        const selected = await get().pickCaptureExecutable();
        if (selected) toast.success(i18n.t("store:captureExeSelected"), { description: selected });
        else toast.info(i18n.t("store:captureExeCancelled"));
      } catch (error) {
        const resolved = resolveError(error, "PICK_CAPTURE_EXECUTABLE_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedOpenCapturePicker"), { description: resolved.message });
      }
    },
    handleSettingsAutoDetect: async () => {
      if (!ensureBridgeOrNotify("Auto detect")) return;
      const result = await get().autoDetectAllegro({ silent: false, persist: true });
      if (result?.found && result.path) {
        toast.success(i18n.t("store:allegroDetected"), { description: result.path });
      } else if (result?.found === false) {
        toast.warning(i18n.t("store:noAllegroDetected"));
      } else {
        toast.error(i18n.t("store:autoDetectFailed"));
      }
    },
    handleSettingsAutoDetectCapture: async () => {
      if (!ensureBridgeOrNotify("Auto detect Capture")) return;
      const result = await get().autoDetectCapture({ silent: false, persist: true });
      if (result?.found && result.path) {
        toast.success(i18n.t("store:captureDetected"), { description: result.path });
      } else if (result?.found === false) {
        toast.warning(i18n.t("store:noCaptureDetected"));
      } else {
        toast.error(i18n.t("store:captureAutoDetectFailed"));
      }
    },
    handleSettingsSave: async () => {
      if (!ensureBridgeOrNotify("Save settings")) return;
      try {
        await get().saveSettings();
        toast.success(i18n.t("store:settingsSaved"));
      } catch (error) {
        const resolved = resolveError(error, "SAVE_SETTINGS_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:failedSaveSettings"), { description: resolved.message });
      }
    },
    handleSettingsDiagnose: async () => {
      if (!ensureBridgeOrNotify("Diagnose")) return;
      const { appendLog } = get();
      set({ busy: true });
      try {
        await get().saveSettings();
        const diagResult = await boomflowApi.diagnose();
        const checks: DiagnoseCheck[] = Array.isArray(diagResult.checks) ? diagResult.checks : [];
        const failedChecks = checks.filter((item) => !item.ok);
        if (diagResult.ok) {
          appendLog("[diagnose] All checks passed.");
          toast.success(i18n.t("store:diagnosePassed"));
        } else {
          if (!failedChecks.length) appendLog("[diagnose] Completed with warnings.");
          failedChecks.forEach((item) => appendLog(`[diagnose-fail] ${item.key}: ${item.message}`));
          toast.warning(i18n.t("store:diagnoseWarnings"), {
            description: failedChecks.length > 0
              ? `${i18n.t("store:checksFailed", { count: failedChecks.length })} ${i18n.t("store:seeProcessLog")}`
              : i18n.t("store:seeProcessLog")
          });
        }
      } catch (error) {
        const resolved = resolveError(error, "DIAGNOSE_ERROR");
        logError(resolved);
        toast.error(i18n.t("store:diagnoseFailed"), { description: resolved.message });
      } finally {
        set({ busy: false });
      }
    },
    handleSettingsInstall: async () => {
      if (!ensureBridgeOrNotify("Install")) return;
      const result = await runAction<InstallResult>(() => boomflowApi.runInstall());
      if (result.ok) {
        const info = result.data ?? {};
        const parts = [`Status: ${info.status ? String(info.status) : "completed"}.`];
        if (info.ilinitPath) parts.push(`Allegro: ${info.ilinitPath}`);
        if (info.captureAutoloadPath) parts.push(`Capture: ${info.captureAutoloadPath}`);
        toast.success(i18n.t("store:installCompleted"), { description: parts.join(" ") });
        return;
      }
      toast.error(i18n.t("store:installFailed"), { description: result.error.message || i18n.t("store:checkProcessLog") });
    },

    setupBridge: async () => {
      if (!ensureBridgeOrNotify("Setup bridge")) return;
      const { form, autoDetectAllegro, autoDetectCapture, appendLog } = get();
      set({ busy: true });
      try {
        // 1. 用 cadenceRoot 作为 preferredPath 自动检测
        const preferredPath = form.cadenceRoot.trim();
        const [allegroResult, captureResult] = await Promise.all([
          autoDetectAllegro({ silent: true, persist: false, preferredPath }),
          autoDetectCapture({ silent: true, persist: false, preferredPath })
        ]);

        // 2. 更新 form 中的路径
        const allegroExe = allegroResult?.found && allegroResult.path ? allegroResult.path : form.allegroExe;
        const captureExe = captureResult?.found && captureResult.path ? captureResult.path : form.captureExe;

        // 3. 从检测到的路径提取 Cadence 根目录
        let cadenceRoot = form.cadenceRoot.trim();
        if (!cadenceRoot && allegroResult?.found && allegroResult.path) {
          // F:\Cadence\SPB_17.4\tools\bin\allegro.exe → F:\Cadence\SPB_17.4
          // F:\Cadence\SPB_17.4\allegro.exe → F:\Cadence\SPB_17.4
          const parts = allegroResult.path.replace(/\\/g, "/").split("/");
          const toolsIdx = parts.findIndex((p) => p.toLowerCase() === "tools");
          if (toolsIdx >= 2) {
            cadenceRoot = parts.slice(0, toolsIdx - 1).join("\\");
          } else if (parts.length >= 2) {
            cadenceRoot = parts.slice(0, -1).join("\\");
          }
        }

        set((s) => ({ form: { ...s.form, cadenceRoot, allegroExe, captureExe } }));

        if (allegroResult?.found) appendLog(`[setup] Allegro detected: ${allegroResult.path}`);
        else appendLog("[setup] Allegro not found from cadence root.");
        if (captureResult?.found) appendLog(`[setup] Capture detected: ${captureResult.path}`);
        else appendLog("[setup] Capture not found from cadence root.");
        if (cadenceRoot) appendLog(`[setup] Cadence root: ${cadenceRoot}`);

        // 4. 保存设置
        await get().saveSettings();

        // 5. 安装桥接
        const installResult = await boomflowApi.runInstall();
        const parts = [`Status: ${installResult.status ? String(installResult.status) : "completed"}.`];
        if (installResult.ilinitPath) parts.push(`Allegro: ${installResult.ilinitPath}`);
        if (installResult.captureAutoloadPath) parts.push(`Capture: ${installResult.captureAutoloadPath}`);
        toast.success(i18n.t("store:installCompleted"), { description: parts.join(" ") });
      } catch (error) {
        const resolved = resolveError(error, "SETUP_BRIDGE_ERROR");
        appendLog(`[setup] Bridge setup failed: ${resolved.message}`);
        toast.error(i18n.t("store:installFailed"), { description: resolved.message });
      } finally {
        set({ busy: false });
      }
    },

    // ── 工具 ──
    toFiniteNumber
  };
});
