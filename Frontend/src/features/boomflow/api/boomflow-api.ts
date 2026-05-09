import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
  AddDynShapePayload,
  AutoViaPayload,
  BomDataResult,
  BridgeCommandResult,
  CaptureBridgeStatus,
  CaptureNetAuditResult,
  CaptureOffpageDirection,
  CaptureOffpageMode,
  CaptureOffpageResult,
  CapturePartAnnotationPayload,
  CapturePartAnnotationResult,
  CapturePropertyDisplayPayload,
  CapturePropertyDisplayResult,
  CreatePadPayload,
  CreatePadResult,
  ApiError,
  ApiMeta,
  AutoDetectAllegroOptions,
  AutoDetectAllegroResult,
  BridgeStatus,
  DiagnoseResult,
  InstallResult,
  PackageInfo,
  PlaceComponentPayload,
  PlaceComponentResult,
  PlaceSilkPayload,
  ReannotatePayload,
  ReannotateResult,
  ResourceUpdateStatus,
  SaveTempSilkBmpResult,
  SettingsState,
  CreateFootprintPayload,
  CreateFootprintResult,
  CreateSymbolPayload,
  CreateSymbolResult,
  ComponentSearchParams,
  ComponentSearchResult,
  ExternalComponentSearchPayload,
  LibraryCategory,
  LibraryComponent,
  MergedExternalSearchResponse,
  AiRecognitionImage,
  AiRecognitionResult,
  SystemFontFamiliesResult,
  WindowState
} from "@/features/boomflow/types";

type ApiMethod = (...args: unknown[]) => unknown;
type NativeApi = Record<string, ApiMethod>;

type TauriFallback<T> = (...args: unknown[]) => Promise<T>;

type CallApiOptions<T> = {
  fallbackValue?: T;
  useFallback?: boolean;
  tauriFallback?: TauriFallback<T>;
};

export interface BoomFlowApi {
  getSettings: () => Promise<SettingsState>;
  saveSettings: (value: Partial<SettingsState>) => Promise<void>;
  autoDetectAllegro: (
    value: AutoDetectAllegroOptions
  ) => Promise<AutoDetectAllegroResult>;
  autoDetectCapture: (
    value: AutoDetectAllegroOptions
  ) => Promise<AutoDetectAllegroResult>;
  getSystemFontFamilies: () => Promise<SystemFontFamiliesResult>;
  pickExecutable: () => Promise<string | null>;
  pickBmp: () => Promise<string | null>;
  pickDirectory: () => Promise<string | null>;
  getWindowState: () => Promise<WindowState>;
  setAlwaysOnTop: (value: boolean) => Promise<WindowState>;
  minimizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  getResourceUpdateStatus: () => Promise<ResourceUpdateStatus>;
  checkForResourceUpdates: () => Promise<ResourceUpdateStatus>;
  downloadResourceUpdate: () => Promise<ResourceUpdateStatus>;
  applyResourceUpdate: () => Promise<ResourceUpdateStatus>;
  saveTempSilkBmp: (value: { bytes: number[] }) => Promise<SaveTempSilkBmpResult>;
  diagnose: () => Promise<DiagnoseResult>;
  getBridgeStatus: () => Promise<BridgeStatus>;
  setAllegroBridgeTargetPort: (value: { port?: number | null }) => Promise<BridgeStatus>;
  getCaptureBridgeStatus: () => Promise<CaptureBridgeStatus>;
  setCaptureActiveDesign: (value: { path?: string | null }) => Promise<CaptureBridgeStatus>;
  runInstall: () => Promise<InstallResult>;
  capturePing: () => Promise<BridgeCommandResult>;
  getCaptureBomData: (value?: Record<string, unknown>) => Promise<BomDataResult>;
  runCaptureNetAudit: (value?: { includeCsvText?: boolean }) => Promise<CaptureNetAuditResult>;
  annotateCaptureParts: (value: CapturePartAnnotationPayload) => Promise<CapturePartAnnotationResult>;
  setCapturePropertyDisplay: (value: CapturePropertyDisplayPayload) => Promise<CapturePropertyDisplayResult>;
  captureReannotate: (value: ReannotatePayload) => Promise<ReannotateResult>;
  createCaptureOffpage: (value: { direction: CaptureOffpageDirection; mode?: CaptureOffpageMode }) => Promise<CaptureOffpageResult>;
  placeSilk: (value: PlaceSilkPayload) => Promise<void>;
  autoVia: (value: AutoViaPayload) => Promise<BridgeCommandResult>;
  addDynShape: (value: AddDynShapePayload) => Promise<BridgeCommandResult>;
  createPad: (value: CreatePadPayload) => Promise<CreatePadResult>;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (value: { symbols: string[]; outputDir: string }) => Promise<void>;
  getInstalledPackages: () => Promise<PackageInfo[]>;
  installPackage: (value: { packageId: string }) => Promise<void>;
  uninstallPackage: (value: { packageId: string }) => Promise<void>;
  updatePackage: (value: { packageId: string }) => Promise<void>;
  getComponentCategories: (value: { serverUrl: string }) => Promise<{ categories: LibraryCategory[] }>;
  searchLibraryComponents: (value: { serverUrl: string; params: ComponentSearchParams }) => Promise<ComponentSearchResult>;
  getLibraryComponent: (value: { serverUrl: string; componentId: number }) => Promise<LibraryComponent>;
  downloadComponentFile: (value: PlaceComponentPayload & { serverUrl: string }) => Promise<{ localPath: string }>;
  placeComponent: (value: PlaceComponentPayload & { serverUrl: string }) => Promise<PlaceComponentResult>;
  createFootprint: (value: CreateFootprintPayload) => Promise<CreateFootprintResult>;
  createSymbol: (value: CreateSymbolPayload) => Promise<CreateSymbolResult>;
  searchExternal: (value: ExternalComponentSearchPayload) => Promise<MergedExternalSearchResponse>;
  aiRecognize: (value: { images?: AiRecognitionImage[]; imageBase64?: string; mimeType?: string }) => Promise<AiRecognitionResult>;
  onLog: (handler: (entry: unknown) => void) => () => void;
  onResourceUpdateStatus: (handler: (entry: unknown) => void) => () => void;
}

const TAURI_COMMANDS: Record<string, string> = {
  getSettings: "get_settings",
  saveSettings: "save_settings",
  autoDetectAllegro: "auto_detect_allegro",
  autoDetectCapture: "auto_detect_capture",
  getSystemFontFamilies: "get_system_font_families",
  getResourceUpdateStatus: "get_resource_update_status",
  checkForResourceUpdates: "check_for_resource_updates",
  downloadResourceUpdate: "download_resource_update",
  applyResourceUpdate: "apply_resource_update",
  saveTempSilkBmp: "save_temp_silk_bmp",
  diagnose: "diagnose",
  getWindowState: "get_window_state",
  setAlwaysOnTop: "set_always_on_top",
  minimizeWindow: "minimize_window",
  closeWindow: "close_window",
  getBridgeStatus: "get_bridge_status",
  setAllegroBridgeTargetPort: "set_allegro_bridge_target_port",
  getCaptureBridgeStatus: "get_capture_bridge_status",
  setCaptureActiveDesign: "set_capture_active_design",
  runInstall: "run_install",
  capturePing: "capture_ping",
  getCaptureBomData: "get_capture_bom_data",
  runCaptureNetAudit: "run_capture_net_audit",
  annotateCaptureParts: "annotate_capture_parts",
  setCapturePropertyDisplay: "set_capture_property_display",
  captureReannotate: "capture_reannotate",
  createCaptureOffpage: "create_capture_offpage",
  placeSilk: "place_silk",
  autoVia: "auto_via",
  addDynShape: "add_dyn_shape",
  createPad: "create_pad",
  getSymbolList: "get_symbol_list",
  exportSymbols: "export_symbols",
  getInstalledPackages: "get_installed_packages",
  installPackage: "install_package",
  uninstallPackage: "uninstall_package",
  updatePackage: "update_package",
  getComponentCategories: "get_component_categories",
  searchLibraryComponents: "search_library_components",
  getLibraryComponent: "get_library_component",
  createFootprint: "create_footprint",
  createSymbol: "create_symbol",
  downloadComponentFile: "download_component_file",
  placeComponent: "place_component",
  searchExternal: "search_external",
  aiRecognize: "ai_recognize"
};

const TAURI_ARGUMENT_KEYS: Partial<Record<keyof BoomFlowApi, string>> = {
  saveSettings: "patch",
  autoDetectAllegro: "payload",
  autoDetectCapture: "payload",
  setAlwaysOnTop: "value",
  setAllegroBridgeTargetPort: "payload",
  setCaptureActiveDesign: "payload",
  saveTempSilkBmp: "payload",
  getCaptureBomData: "payload",
  runCaptureNetAudit: "payload",
  annotateCaptureParts: "payload",
  setCapturePropertyDisplay: "payload",
  captureReannotate: "payload",
  createCaptureOffpage: "payload",
  placeSilk: "payload",
  autoVia: "payload",
  addDynShape: "payload",
  createPad: "payload",
  exportSymbols: "payload",
  installPackage: "payload",
  uninstallPackage: "payload",
  updatePackage: "payload",
  getComponentCategories: "payload",
  searchLibraryComponents: "payload",
  getLibraryComponent: "payload",
  downloadComponentFile: "payload",
  placeComponent: "payload",
  createFootprint: "payload",
  createSymbol: "payload",
  searchExternal: "payload",
  aiRecognize: "payload"
};

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && (isTauri() || "__TAURI__" in window || "__TAURI_IPC__" in window);
}

function getTauriCommand(methodName: string): string | undefined {
  if (!isTauriRuntime()) {
    return undefined;
  }
  return TAURI_COMMANDS[methodName];
}

function callTauriCommand<T>(methodName: keyof BoomFlowApi, command: string, args: unknown[]): Promise<T> {
  if (args.length === 0) {
    return invoke<T>(command);
  }
  const argumentKey = TAURI_ARGUMENT_KEYS[methodName];
  if (!argumentKey) {
    return invoke<T>(command);
  }
  return invoke<T>(command, { [argumentKey]: args[0] });
}

function normalizeApiError(error: unknown, fallbackCode: string): ApiError {
  if ((error as ApiError | null | undefined)?.meta?.code) {
    return error as ApiError;
  }

  let meta: ApiMeta | null = null;
  if (error && typeof error === "object") {
    const row = error as Partial<ApiMeta> & { message?: string };
    if (typeof row.code === "string" || typeof row.message === "string") {
      meta = {
        code: row.code ?? fallbackCode,
        message: row.message ?? "Unexpected error",
        detail: row.detail ?? ""
      };
    }
  } else if (typeof error === "string") {
    try {
      const parsed = JSON.parse(error) as Partial<ApiMeta>;
      if (parsed && (typeof parsed.code === "string" || typeof parsed.message === "string")) {
        meta = {
          code: parsed.code ?? fallbackCode,
          message: parsed.message ?? "Unexpected error",
          detail: parsed.detail ?? ""
        };
      }
    } catch {
      meta = {
        code: fallbackCode,
        message: error,
        detail: ""
      };
    }
  }

  if (!meta) {
    meta = {
      code: fallbackCode,
      message: (error as Error | null | undefined)?.message ?? "Unexpected error",
      detail: ""
    };
  }

  const nextError = new Error(meta.message) as ApiError;
  nextError.meta = meta;
  return nextError;
}

function createUnsupportedTauriError(methodName: string): ApiError {
  const nextError = new Error("This capability is not available in the current Tauri version.") as ApiError;
  nextError.meta = {
    code: "TAURI_NOT_IMPLEMENTED",
    message: "This capability is not available in the current Tauri version.",
    detail: `Method: ${methodName}`
  };
  return nextError;
}

function createApiUnavailableError(methodName: string): ApiError {
  const message =
    "BoomFlow native desktop API is unavailable. Run this UI inside the BoomFlow desktop app.";
  const error = new Error(message) as ApiError;
  const meta: ApiMeta = {
    code: "ELECTRON_API_UNAVAILABLE",
    message,
    detail: `Missing API method: ${methodName}`
  };
  error.meta = meta;
  return error;
}

function getNativeApi(): NativeApi | null {
  if (typeof window === "undefined") {
    return null;
  }
  const api = window.boomflowApi;
  return api && typeof api === "object" ? api : null;
}

export function isNativeBridgeAvailable(): boolean {
  return getNativeApi() !== null || isTauriRuntime();
}

export function isApiUnavailableError(error: unknown): error is ApiError {
  const meta = (error as ApiError | null | undefined)?.meta;
  return meta?.code === "ELECTRON_API_UNAVAILABLE" || meta?.code === "TAURI_NOT_IMPLEMENTED";
}

function callApi<T>(
  methodName: string,
  args: unknown[] = [],
  { fallbackValue, useFallback = false, tauriFallback }: CallApiOptions<T> = {}
): Promise<T> {
  const api = getNativeApi();
  const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
  if (target) {
    try {
      return Promise.resolve(target(...args) as T).catch((error) =>
        Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"))
      );
    } catch (error) {
      return Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"));
    }
  }

  if (isTauriRuntime()) {
    const command = getTauriCommand(methodName);
    if (command) {
      return callTauriCommand<T>(methodName as keyof BoomFlowApi, command, args).catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_COMMAND_FAILED"))
      );
    }
    if (typeof tauriFallback === "function") {
      return tauriFallback(...args).catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_API_CALL_FAILED"))
      );
    }
    return Promise.reject(createUnsupportedTauriError(methodName));
  }

  if (useFallback) {
    return Promise.resolve(fallbackValue as T);
  }
  return Promise.reject(createApiUnavailableError(methodName));
}

function bindApiMethod<Args extends unknown[], Return>(
  methodName: string,
  options: CallApiOptions<Return> = {}
) {
  return (...args: Args): Promise<Return> => callApi<Return>(methodName, args, options);
}

async function getTauriWindowState(): Promise<WindowState> {
  const alwaysOnTop = await getCurrentWindow().isAlwaysOnTop();
  return { alwaysOnTop };
}

async function setTauriAlwaysOnTop(value: boolean): Promise<WindowState> {
  const currentWindow = getCurrentWindow();
  await currentWindow.setAlwaysOnTop(value);
  return { alwaysOnTop: await currentWindow.isAlwaysOnTop() };
}

async function minimizeTauriWindow(): Promise<void> {
  await getCurrentWindow().minimize();
}

async function closeTauriWindow(): Promise<void> {
  await getCurrentWindow().close();
}

async function pickExecutableTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "Executable", extensions: ["exe"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickBmpTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "BMP Image", extensions: ["bmp"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickDirectoryTauri(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false
  });
  return typeof selected === "string" ? selected : null;
}

function bindSubscriptionMethod(methodName: string, tauriEventName?: string) {
  return (handler: (entry: unknown) => void): (() => void) => {
    const api = getNativeApi();
    const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
    if (target) {
      try {
        const dispose = target(handler);
        return typeof dispose === "function" ? (dispose as () => void) : () => {};
      } catch {
        return () => {};
      }
    }

    if (tauriEventName && isTauriRuntime()) {
      let unlisten: UnlistenFn | undefined;
      let disposed = false;
      listen<unknown>(tauriEventName, (event) => handler(event.payload))
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {});
      return () => {
        disposed = true;
        unlisten?.();
      };
    }

    return () => {};
  };
}

export const boomflowApi: BoomFlowApi = {
  getSettings: bindApiMethod<[], SettingsState>("getSettings", {
    useFallback: true,
    fallbackValue: { cadenceRoot: "", allegroExe: "", captureExe: "", componentLibraryUrl: "", aiProvider: "claude" as const, aiBaseUrl: "", aiApiKey: "", aiModel: "" }
  }),
  saveSettings: bindApiMethod<[Partial<SettingsState>], void>("saveSettings"),
  autoDetectAllegro: bindApiMethod<[AutoDetectAllegroOptions], AutoDetectAllegroResult>(
    "autoDetectAllegro"
  ),
  autoDetectCapture: bindApiMethod<[AutoDetectAllegroOptions], AutoDetectAllegroResult>(
    "autoDetectCapture"
  ),
  getSystemFontFamilies: bindApiMethod<[], SystemFontFamiliesResult>(
    "getSystemFontFamilies",
    {
      useFallback: true,
      fallbackValue: { fonts: [] }
    }
  ),
  pickExecutable: bindApiMethod<[], string | null>("pickExecutable", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickExecutableTauri
  }),
  pickBmp: bindApiMethod<[], string | null>("pickBmp", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickBmpTauri
  }),
  pickDirectory: bindApiMethod<[], string | null>("pickDirectory", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickDirectoryTauri
  }),
  getWindowState: bindApiMethod<[], WindowState>("getWindowState", {
    useFallback: true,
    fallbackValue: { alwaysOnTop: false },
    tauriFallback: getTauriWindowState
  }),
  setAlwaysOnTop: bindApiMethod<[boolean], WindowState>("setAlwaysOnTop", {
    tauriFallback: (...args) => setTauriAlwaysOnTop(Boolean(args[0]))
  }),
  minimizeWindow: bindApiMethod<[], void>("minimizeWindow", {
    tauriFallback: () => minimizeTauriWindow()
  }),
  closeWindow: bindApiMethod<[], void>("closeWindow", {
    tauriFallback: () => closeTauriWindow()
  }),
  getResourceUpdateStatus: bindApiMethod<[], ResourceUpdateStatus>("getResourceUpdateStatus", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  checkForResourceUpdates: bindApiMethod<[], ResourceUpdateStatus>("checkForResourceUpdates", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  downloadResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("downloadResourceUpdate", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  applyResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("applyResourceUpdate", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  saveTempSilkBmp: bindApiMethod<[{ bytes: number[] }], SaveTempSilkBmpResult>(
    "saveTempSilkBmp"
  ),
  diagnose: bindApiMethod<[], DiagnoseResult>("diagnose"),
  getBridgeStatus: bindApiMethod<[], BridgeStatus>("getBridgeStatus"),
  setAllegroBridgeTargetPort: bindApiMethod<[{ port?: number | null }], BridgeStatus>(
    "setAllegroBridgeTargetPort"
  ),
  getCaptureBridgeStatus: bindApiMethod<[], CaptureBridgeStatus>("getCaptureBridgeStatus"),
  setCaptureActiveDesign: bindApiMethod<[{ path?: string | null }], CaptureBridgeStatus>(
    "setCaptureActiveDesign"
  ),
  runInstall: bindApiMethod<[], InstallResult>("runInstall"),
  capturePing: bindApiMethod<[], BridgeCommandResult>("capturePing"),
  getCaptureBomData: bindApiMethod<[Record<string, unknown>?], BomDataResult>("getCaptureBomData"),
  runCaptureNetAudit: bindApiMethod<[{ includeCsvText?: boolean }?], CaptureNetAuditResult>("runCaptureNetAudit"),
  annotateCaptureParts: bindApiMethod<[CapturePartAnnotationPayload], CapturePartAnnotationResult>("annotateCaptureParts"),
  setCapturePropertyDisplay: bindApiMethod<[CapturePropertyDisplayPayload], CapturePropertyDisplayResult>("setCapturePropertyDisplay"),
  captureReannotate: bindApiMethod<[ReannotatePayload], ReannotateResult>("captureReannotate"),
  createCaptureOffpage: bindApiMethod<[{ direction: CaptureOffpageDirection; mode?: CaptureOffpageMode }], CaptureOffpageResult>("createCaptureOffpage"),
  placeSilk: bindApiMethod<[PlaceSilkPayload], void>("placeSilk"),
  autoVia: bindApiMethod<[AutoViaPayload], BridgeCommandResult>("autoVia"),
  addDynShape: bindApiMethod<[AddDynShapePayload], BridgeCommandResult>("addDynShape"),
  createPad: bindApiMethod<[CreatePadPayload], CreatePadResult>("createPad"),
  getSymbolList: bindApiMethod<[], string[]>("getSymbolList", {
    useFallback: true,
    fallbackValue: []
  }),
  exportSymbols: bindApiMethod<[{ symbols: string[]; outputDir: string }], void>("exportSymbols"),
  getInstalledPackages: bindApiMethod<[], PackageInfo[]>("getInstalledPackages", {
    useFallback: true,
    fallbackValue: []
  }),
  installPackage: bindApiMethod<[{ packageId: string }], void>("installPackage"),
  uninstallPackage: bindApiMethod<[{ packageId: string }], void>("uninstallPackage"),
  updatePackage: bindApiMethod<[{ packageId: string }], void>("updatePackage"),
  getComponentCategories: bindApiMethod<[{ serverUrl: string }], { categories: LibraryCategory[] }>("getComponentCategories"),
  searchLibraryComponents: bindApiMethod<[{ serverUrl: string; params: ComponentSearchParams }], ComponentSearchResult>("searchLibraryComponents"),
  getLibraryComponent: bindApiMethod<[{ serverUrl: string; componentId: number }], LibraryComponent>("getLibraryComponent"),
  downloadComponentFile: bindApiMethod<[PlaceComponentPayload & { serverUrl: string }], { localPath: string }>("downloadComponentFile"),
  placeComponent: bindApiMethod<[PlaceComponentPayload & { serverUrl: string }], PlaceComponentResult>("placeComponent"),
  createFootprint: bindApiMethod<[CreateFootprintPayload], CreateFootprintResult>("createFootprint"),
  createSymbol: bindApiMethod<[CreateSymbolPayload], CreateSymbolResult>("createSymbol"),
  searchExternal: bindApiMethod<[ExternalComponentSearchPayload], MergedExternalSearchResponse>("searchExternal"),
  aiRecognize: bindApiMethod<[{ images?: AiRecognitionImage[]; imageBase64?: string; mimeType?: string }], AiRecognitionResult>("aiRecognize"),
  onLog: bindSubscriptionMethod("onLog", "allegro:log"),
  onResourceUpdateStatus: bindSubscriptionMethod("onResourceUpdateStatus", "resource-update:status")
};
