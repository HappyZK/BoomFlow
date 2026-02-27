type ApiMeta = {
  code: string;
  message: string;
  detail: string;
};

type ApiError = Error & {
  meta?: ApiMeta;
};

type ApiMethod = (...args: any[]) => any;

type NativeApi = Record<string, ApiMethod>;

type CallApiOptions<T> = {
  fallbackValue?: T;
  useFallback?: boolean;
};

function createApiUnavailableError(methodName: string): ApiError {
  const message =
    "BoomSkill Electron API is unavailable. Run this UI inside the BoomSkill Electron app.";
  const error = new Error(message) as ApiError;
  error.meta = {
    code: "ELECTRON_API_UNAVAILABLE",
    message,
    detail: `Missing API method: ${methodName}`
  };
  return error;
}

function getNativeApi(): NativeApi | null {
  if (typeof window === "undefined") {
    return null;
  }
  const api = window.boomskillApi;
  return api && typeof api === "object" ? api : null;
}

function callApi<T = any>(
  methodName: string,
  args: any[] = [],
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
    return Promise.resolve(target(...args));
  } catch (error) {
    return Promise.reject(error);
  }
}

function bindApiMethod(methodName: string, options: CallApiOptions<any> = {}) {
  return (...args: any[]) => callApi(methodName, args, options);
}

function bindSubscriptionMethod(methodName: string) {
  return (handler: (...args: any[]) => void) => {
    const api = getNativeApi();
    const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
    if (!target) {
      return () => {};
    }
    try {
      const dispose = target(handler);
      return typeof dispose === "function" ? dispose : () => {};
    } catch {
      return () => {};
    }
  };
}

export const boomskillApi = {
  getSettings: bindApiMethod("getSettings", {
    useFallback: true,
    fallbackValue: { allegroExe: "" }
  }),
  saveSettings: bindApiMethod("saveSettings"),
  autoDetectAllegro: bindApiMethod("autoDetectAllegro"),
  getSystemFontFamilies: bindApiMethod("getSystemFontFamilies", {
    useFallback: true,
    fallbackValue: { fonts: [] }
  }),
  pickExecutable: bindApiMethod("pickExecutable", {
    useFallback: true,
    fallbackValue: null
  }),
  pickBmp: bindApiMethod("pickBmp", {
    useFallback: true,
    fallbackValue: null
  }),
  getWindowState: bindApiMethod("getWindowState", {
    useFallback: true,
    fallbackValue: { alwaysOnTop: false }
  }),
  setAlwaysOnTop: bindApiMethod("setAlwaysOnTop"),
  minimizeWindow: bindApiMethod("minimizeWindow"),
  closeWindow: bindApiMethod("closeWindow"),
  saveTempSilkBmp: bindApiMethod("saveTempSilkBmp"),
  diagnose: bindApiMethod("diagnose"),
  getBridgeStatus: bindApiMethod("getBridgeStatus"),
  runInstall: bindApiMethod("runInstall"),
  placeSilk: bindApiMethod("placeSilk"),
  onLog: bindSubscriptionMethod("onLog")
};
