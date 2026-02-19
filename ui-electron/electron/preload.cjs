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
  pickExecutable: () => ipcRenderer.invoke("dialog:pick-file"),
  pickBmp: () => ipcRenderer.invoke("dialog:pick-bmp"),
  pickFolder: () => ipcRenderer.invoke("dialog:pick-folder"),
  getWindowState: () => invokeChecked("window:get-state"),
  setAlwaysOnTop: (nextValue) => invokeChecked("window:set-always-on-top", nextValue),
  minimizeWindow: () => invokeChecked("window:minimize"),
  closeWindow: () => invokeChecked("window:close"),
  saveTempBmp: (payload) => invokeChecked("logo:save-temp-bmp", payload),
  diagnose: () => invokeChecked("allegro:diagnose"),
  runInstall: () => invokeChecked("allegro:install"),
  runLoad: () => invokeChecked("allegro:load"),
  bridgeExec: (payload) => invokeChecked("allegro:bridge-exec", payload),
  runSkill: (command) => invokeChecked("allegro:run-skill", command),
  runLogo: (payload) => invokeChecked("allegro:logo-apply", payload),
  onLog: (handler) => {
    const wrapped = (_event, line) => handler(line);
    ipcRenderer.on("allegro:log", wrapped);
    return () => {
      ipcRenderer.removeListener("allegro:log", wrapped);
    };
  }
});
