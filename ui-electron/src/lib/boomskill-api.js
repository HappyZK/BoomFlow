function createApiUnavailableError(methodName) {
  const message =
    "BoomSkill Electron API is unavailable. Run this UI inside the BoomSkill Electron app.";
  const error = new Error(message);
  error.meta = {
    code: "ELECTRON_API_UNAVAILABLE",
    message,
    detail: `Missing API method: ${methodName}`
  };
  return error;
}

function getNativeApi() {
  if (typeof window === "undefined") {
    return null;
  }
  const api = window.boomskillApi;
  return api && typeof api === "object" ? api : null;
}

function callApi(methodName, args = [], { fallbackValue, useFallback = false } = {}) {
  const api = getNativeApi();
  const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
  if (!target) {
    if (useFallback) {
      return Promise.resolve(fallbackValue);
    }
    return Promise.reject(createApiUnavailableError(methodName));
  }
  try {
    return Promise.resolve(target(...args));
  } catch (error) {
    return Promise.reject(error);
  }
}

function bindApiMethod(methodName, options = {}) {
  return (...args) => callApi(methodName, args, options);
}

function bindSubscriptionMethod(methodName) {
  return (handler) => {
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
  runLoad: bindApiMethod("runLoad"),
  bridgeExec: bindApiMethod("bridgeExec"),
  runSkill: bindApiMethod("runSkill"),
  placeSilk: bindApiMethod("placeSilk"),
  onLog: bindSubscriptionMethod("onLog")
};
