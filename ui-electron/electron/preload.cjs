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

contextBridge.exposeInMainWorld("boomskillApi", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settingsPatch) => ipcRenderer.invoke("settings:save", settingsPatch),
  autoDetectAllegro: (payload) => invokeChecked("settings:auto-detect-allegro", payload || {}),
  getSystemFontFamilies: () => invokeChecked("system:get-font-families"),
  pickExecutable: () => ipcRenderer.invoke("dialog:pick-file"),
  pickBmp: () => ipcRenderer.invoke("dialog:pick-bmp"),
  getWindowState: () => invokeChecked("window:get-state"),
  setAlwaysOnTop: (nextValue) => invokeChecked("window:set-always-on-top", nextValue),
  minimizeWindow: () => invokeChecked("window:minimize"),
  closeWindow: () => invokeChecked("window:close"),
  saveTempSilkBmp: (payload) => invokeChecked("silk:save-temp-bmp", payload),
  diagnose: () => invokeChecked("allegro:diagnose"),
  getBridgeStatus: () => invokeChecked("allegro:bridge-status"),
  runInstall: () => invokeChecked("allegro:install"),
  runLoad: () => invokeChecked("allegro:load"),
  bridgeExec: (payload) => invokeChecked("allegro:bridge-exec", payload),
  runSkill: (command) => invokeChecked("allegro:run-skill", command),
  placeSilk: (payload) => invokeChecked("allegro:silk-place", payload),
  onLog: (handler) => {
    const wrapped = (_event, line) => handler(line);
    ipcRenderer.on("allegro:log", wrapped);
    return () => {
      ipcRenderer.removeListener("allegro:log", wrapped);
    };
  }
});
