const { contextBridge, ipcRenderer } = require("electron");

async function invokeChecked(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (result && result.ok === false && result.error) {
    const error = new Error(result.error.message || "Request failed.");
    error.meta = result.error;
    throw error;
  }
  return result;
}

contextBridge.exposeInMainWorld("boomflowApi", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settingsPatch) => ipcRenderer.invoke("settings:save", settingsPatch),
  autoDetectAllegro: (payload) => invokeChecked("settings:auto-detect-allegro", payload || {}),
  autoDetectCapture: (payload) => invokeChecked("settings:auto-detect-capture", payload || {}),
  getSystemFontFamilies: () => invokeChecked("system:get-font-families"),
  pickExecutable: () => ipcRenderer.invoke("dialog:pick-file"),
  pickBmp: () => ipcRenderer.invoke("dialog:pick-bmp"),
  pickDirectory: () => ipcRenderer.invoke("dialog:pick-directory"),
  getWindowState: () => invokeChecked("window:get-state"),
  setAlwaysOnTop: (nextValue) => invokeChecked("window:set-always-on-top", nextValue),
  minimizeWindow: () => invokeChecked("window:minimize"),
  closeWindow: () => invokeChecked("window:close"),
  getResourceUpdateStatus: () => ipcRenderer.invoke("resource-update:get-status"),
  checkForResourceUpdates: () => invokeChecked("resource-update:check-for-updates"),
  downloadResourceUpdate: () => invokeChecked("resource-update:download-update"),
  applyResourceUpdate: () => invokeChecked("resource-update:apply-update"),
  saveTempSilkBmp: (payload) => invokeChecked("silk:save-temp-bmp", payload),
  diagnose: () => invokeChecked("allegro:diagnose"),
  getBridgeStatus: () => invokeChecked("allegro:bridge-status"),
  getCaptureBridgeStatus: () => invokeChecked("capture:bridge-status"),
  runInstall: () => invokeChecked("allegro:install"),
  capturePing: () => invokeChecked("capture:ping"),
  getCaptureBomData: (payload) => invokeChecked("capture:get-bom-data", payload || {}),
  runCaptureNetAudit: (payload) => invokeChecked("capture:net-audit", payload || {}),
  annotateCaptureParts: (payload) => invokeChecked("capture:annotate-parts", payload || {}),
  setCapturePropertyDisplay: (payload) => invokeChecked("capture:property-display", payload || {}),
  exportCaptureBom: (payload) => invokeChecked("capture:export-bom", payload || {}),
  captureReannotate: (payload) => invokeChecked("capture:reannotate", payload || {}),
  previewCaptureOffpage: (payload) => invokeChecked("capture:preview-offpage", payload || {}),
  applyCaptureOffpage: (payload) => invokeChecked("capture:apply-offpage", payload || {}),
  downloadComponentFile: (payload) => invokeChecked("component-library:download-file", payload || {}),
  placeComponent: (payload) => invokeChecked("component-library:place-component", payload || {}),
  bridgeExec: (payload) => invokeChecked("allegro:bridge-exec", payload),
  runSkill: (command) => invokeChecked("allegro:run-skill", command),
  placeSilk: (payload) => invokeChecked("allegro:silk-place", payload),
  autoVia: (payload) => invokeChecked("allegro:auto-via", payload),
  addDynShape: (payload) => invokeChecked("allegro:add-dyn-shape", payload),
  createPad: (payload) => invokeChecked("allegro:create-pad", payload),
  getSymbolList: () => invokeChecked("allegro:get-symbol-list"),
  exportSymbols: (payload) => invokeChecked("allegro:export-symbols", payload),
  getInstalledPackages: () => invokeChecked("allegro:get-packages"),
  installPackage: (payload) => invokeChecked("allegro:install-package", payload),
  uninstallPackage: (payload) => invokeChecked("allegro:uninstall-package", payload),
  updatePackage: (payload) => invokeChecked("allegro:update-package", payload),
  createFootprint: (payload) => invokeChecked("allegro:create-footprint", payload),
  createSymbol: (payload) => invokeChecked("capture:create-symbol", payload),
  searchExternal: (payload) => invokeChecked("library-creator:search-external", payload),
  aiRecognize: (payload) => invokeChecked("library-creator:ai-recognize", payload),
  onLog: (handler) => {
    const wrapped = (_event, line) => handler(line);
    ipcRenderer.on("allegro:log", wrapped);
    return () => {
      ipcRenderer.removeListener("allegro:log", wrapped);
    };
  },
  onResourceUpdateStatus: (handler) => {
    const wrapped = (_event, status) => handler(status);
    ipcRenderer.on("resource-update:status", wrapped);
    return () => {
      ipcRenderer.removeListener("resource-update:status", wrapped);
    };
  }
});
