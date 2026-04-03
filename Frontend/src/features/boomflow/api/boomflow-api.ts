import type {
  AddDynShapePayload,
  AutoViaPayload,
  BomDataResult,
  BomExportPayload,
  BridgeCommandResult,
  CaptureBridgeStatus,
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
  NexarSearchPayload,
  NexarSearchResponse,
  ExternalComponentSearchPayload,
  MergedExternalSearchResponse,
  AiRecognitionResult,
  SystemFontFamiliesResult,
  WindowState
} from "@/features/boomflow/types";

type ApiMethod = (...args: unknown[]) => unknown;
type NativeApi = Record<string, ApiMethod>;

type CallApiOptions<T> = {
  fallbackValue?: T;
  useFallback?: boolean;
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
  getCaptureBridgeStatus: () => Promise<CaptureBridgeStatus>;
  runInstall: () => Promise<InstallResult>;
  capturePing: () => Promise<BridgeCommandResult>;
  getCaptureBomData: (value?: Record<string, unknown>) => Promise<BomDataResult>;
  exportCaptureBom: (value: BomExportPayload) => Promise<BridgeCommandResult>;
  captureReannotate: (value: ReannotatePayload) => Promise<ReannotateResult>;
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
  downloadComponentFile: (value: PlaceComponentPayload & { serverUrl: string }) => Promise<{ localPath: string }>;
  placeComponent: (value: PlaceComponentPayload & { serverUrl: string }) => Promise<PlaceComponentResult>;
  createFootprint: (value: CreateFootprintPayload) => Promise<CreateFootprintResult>;
  createSymbol: (value: CreateSymbolPayload) => Promise<CreateSymbolResult>;
  searchOnline: (value: NexarSearchPayload) => Promise<NexarSearchResponse>;
  searchExternal: (value: ExternalComponentSearchPayload) => Promise<MergedExternalSearchResponse>;
  aiRecognize: (value: { imageBase64: string; mimeType: string }) => Promise<AiRecognitionResult>;
  onLog: (handler: (entry: unknown) => void) => () => void;
  onResourceUpdateStatus: (handler: (entry: unknown) => void) => () => void;
}

function createApiUnavailableError(methodName: string): ApiError {
  const message =
    "BoomFlow Electron API is unavailable. Run this UI inside the BoomFlow Electron app.";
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
  return getNativeApi() !== null;
}

export function isApiUnavailableError(error: unknown): error is ApiError {
  const meta = (error as ApiError | null | undefined)?.meta;
  return meta?.code === "ELECTRON_API_UNAVAILABLE";
}

function callApi<T>(
  methodName: string,
  args: unknown[] = [],
  { fallbackValue, useFallback = false }: CallApiOptions<T> = {}
): Promise<T> {
  const api = getNativeApi();
  const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
  if (!target) {
    if (useFallback) {
      return Promise.resolve(fallbackValue as T);
    }
    return Promise.reject(createApiUnavailableError(methodName));
  }

  try {
    return Promise.resolve(target(...args) as T);
  } catch (error) {
    return Promise.reject(error);
  }
}

function bindApiMethod<Args extends unknown[], Return>(
  methodName: string,
  options: CallApiOptions<Return> = {}
) {
  return (...args: Args): Promise<Return> => callApi<Return>(methodName, args, options);
}

function bindSubscriptionMethod(methodName: string) {
  return (handler: (entry: unknown) => void): (() => void) => {
    const api = getNativeApi();
    const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
    if (!target) {
      return () => {};
    }

    try {
      const dispose = target(handler);
      return typeof dispose === "function" ? (dispose as () => void) : () => {};
    } catch {
      return () => {};
    }
  };
}

export const boomflowApi: BoomFlowApi = {
  getSettings: bindApiMethod<[], SettingsState>("getSettings", {
    useFallback: true,
    fallbackValue: { allegroExe: "", captureExe: "", componentLibraryUrl: "", nexarClientId: "", nexarClientSecret: "", aiProvider: "claude" as const, aiBaseUrl: "", aiApiKey: "", aiModel: "" }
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
    fallbackValue: null
  }),
  pickBmp: bindApiMethod<[], string | null>("pickBmp", {
    useFallback: true,
    fallbackValue: null
  }),
  pickDirectory: bindApiMethod<[], string | null>("pickDirectory", {
    useFallback: true,
    fallbackValue: null
  }),
  getWindowState: bindApiMethod<[], WindowState>("getWindowState", {
    useFallback: true,
    fallbackValue: { alwaysOnTop: false }
  }),
  setAlwaysOnTop: bindApiMethod<[boolean], WindowState>("setAlwaysOnTop"),
  minimizeWindow: bindApiMethod<[], void>("minimizeWindow"),
  closeWindow: bindApiMethod<[], void>("closeWindow"),
  getResourceUpdateStatus: bindApiMethod<[], ResourceUpdateStatus>("getResourceUpdateStatus", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "Resource updater is unavailable in browser preview mode.",
      reason: "browser-preview"
    }
  }),
  checkForResourceUpdates: bindApiMethod<[], ResourceUpdateStatus>("checkForResourceUpdates"),
  downloadResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("downloadResourceUpdate"),
  applyResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("applyResourceUpdate"),
  saveTempSilkBmp: bindApiMethod<[{ bytes: number[] }], SaveTempSilkBmpResult>(
    "saveTempSilkBmp"
  ),
  diagnose: bindApiMethod<[], DiagnoseResult>("diagnose"),
  getBridgeStatus: bindApiMethod<[], BridgeStatus>("getBridgeStatus"),
  getCaptureBridgeStatus: bindApiMethod<[], CaptureBridgeStatus>("getCaptureBridgeStatus"),
  runInstall: bindApiMethod<[], InstallResult>("runInstall"),
  capturePing: bindApiMethod<[], BridgeCommandResult>("capturePing"),
  getCaptureBomData: bindApiMethod<[Record<string, unknown>?], BomDataResult>("getCaptureBomData"),
  exportCaptureBom: bindApiMethod<[BomExportPayload], BridgeCommandResult>("exportCaptureBom"),
  captureReannotate: bindApiMethod<[ReannotatePayload], ReannotateResult>("captureReannotate"),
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
  downloadComponentFile: bindApiMethod<[PlaceComponentPayload & { serverUrl: string }], { localPath: string }>("downloadComponentFile"),
  placeComponent: bindApiMethod<[PlaceComponentPayload & { serverUrl: string }], PlaceComponentResult>("placeComponent"),
  createFootprint: bindApiMethod<[CreateFootprintPayload], CreateFootprintResult>("createFootprint"),
  createSymbol: bindApiMethod<[CreateSymbolPayload], CreateSymbolResult>("createSymbol"),
  searchOnline: bindApiMethod<[NexarSearchPayload], NexarSearchResponse>("searchOnline"),
  searchExternal: bindApiMethod<[ExternalComponentSearchPayload], MergedExternalSearchResponse>("searchExternal"),
  aiRecognize: bindApiMethod<[{ imageBase64: string; mimeType: string }], AiRecognitionResult>("aiRecognize"),
  onLog: bindSubscriptionMethod("onLog"),
  onResourceUpdateStatus: bindSubscriptionMethod("onResourceUpdateStatus")
};
