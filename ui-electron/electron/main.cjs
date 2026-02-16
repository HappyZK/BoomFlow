const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SETTINGS_FILE = "settings.json";
let mainWindow = null;
let activeProcess = null;

function getGtopenRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "gtopen");
  }
  return path.resolve(__dirname, "..", "..");
}

function getRendererIndexPath() {
  return path.join(__dirname, "..", "dist", "index.html");
}

function getGtopenMainPath() {
  return path.join(getGtopenRoot(), "Code", "gtopen_main.il");
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), SETTINGS_FILE);
}

function defaultSettings() {
  return {
    allegroExe: "",
    designWorkingDir: getGtopenRoot()
  };
}

function readSettings() {
  const settingsPath = getSettingsPath();
  if (!fs.existsSync(settingsPath)) {
    return defaultSettings();
  }

  try {
    const raw = fs.readFileSync(settingsPath, "utf8");
    return { ...defaultSettings(), ...JSON.parse(raw) };
  } catch (error) {
    sendLog(`[warn] Cannot parse settings: ${error.message}`);
    return defaultSettings();
  }
}

function writeSettings(nextSettings) {
  const settingsPath = getSettingsPath();
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(nextSettings, null, 2), "utf8");
  return nextSettings;
}

function isExistingFile(targetPath) {
  try {
    return fs.existsSync(targetPath) && fs.statSync(targetPath).isFile();
  } catch {
    return false;
  }
}

function isExistingDirectory(targetPath) {
  try {
    return fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function toSkillPath(inputPath) {
  return inputPath.replace(/\\/g, "/");
}

function sendLog(line) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("allegro:log", line);
  }
}

function appError(code, message, detail) {
  const error = new Error(message);
  error.code = code;
  error.detail = detail;
  return error;
}

function normalizeError(error, fallbackCode = "UNKNOWN_ERROR") {
  if (error && typeof error === "object") {
    return {
      code: error.code || fallbackCode,
      message: error.message || "Unexpected error",
      detail: error.detail || ""
    };
  }
  return {
    code: fallbackCode,
    message: String(error || "Unexpected error"),
    detail: ""
  };
}

function invokeResult(fn, fallbackCode) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (error) {
      const normalized = normalizeError(error, fallbackCode);
      sendLog(`[error][${normalized.code}] ${normalized.message}`);
      if (normalized.detail) {
        sendLog(`[error-detail] ${normalized.detail}`);
      }
      return { ok: false, error: normalized };
    }
  };
}

function diagnoseEnvironment(customSettings = readSettings()) {
  const checks = [];
  const allegroExe = String(customSettings.allegroExe || "").trim();
  const designWorkingDir = String(customSettings.designWorkingDir || "").trim();
  const gtopenMainPath = getGtopenMainPath();
  const rendererIndex = getRendererIndexPath();
  const inDevMode = Boolean(process.env.VITE_DEV_SERVER_URL);

  const allegroExtensionOk = allegroExe.toLowerCase().endsWith(".exe");
  const allegroFileOk = isExistingFile(allegroExe);
  checks.push({
    key: "allegroExe",
    ok: allegroExtensionOk && allegroFileOk,
    message: allegroExe
      ? allegroExtensionOk
        ? allegroFileOk
          ? `Allegro executable found: ${allegroExe}`
          : `Allegro executable does not exist: ${allegroExe}`
        : `Allegro path must end with .exe: ${allegroExe}`
      : "Allegro executable path is empty."
  });

  checks.push({
    key: "gtopenMainIl",
    ok: isExistingFile(gtopenMainPath),
    message: isExistingFile(gtopenMainPath)
      ? `Found SKILL entry: ${gtopenMainPath}`
      : `Missing SKILL entry: ${gtopenMainPath}`
  });

  checks.push({
    key: "designWorkingDir",
    ok: isExistingDirectory(designWorkingDir),
    message: designWorkingDir
      ? isExistingDirectory(designWorkingDir)
        ? `Design working directory exists: ${designWorkingDir}`
        : `Design working directory does not exist: ${designWorkingDir}`
      : "Design working directory is empty."
  });

  checks.push({
    key: "rendererIndex",
    ok: inDevMode || isExistingFile(rendererIndex),
    message: inDevMode
      ? `Renderer loaded from dev server: ${process.env.VITE_DEV_SERVER_URL}`
      : isExistingFile(rendererIndex)
        ? `Renderer entry found: ${rendererIndex}`
        : `Renderer entry missing: ${rendererIndex}`
  });

  return {
    ok: checks.every((item) => item.ok),
    checks
  };
}

function validateRunEnvironment(settings) {
  const diagnostic = diagnoseEnvironment(settings);
  const requiredChecks = ["allegroExe", "gtopenMainIl", "designWorkingDir"];
  const failed = diagnostic.checks.find((item) => requiredChecks.includes(item.key) && !item.ok);
  if (failed) {
    throw appError("ENV_INVALID", `Environment check failed: ${failed.key}`, failed.message);
  }
}

function attachStreamLogger(stream, prefix) {
  let remain = "";

  stream.on("data", (chunk) => {
    remain += chunk.toString();
    const lines = remain.split(/\r?\n/);
    remain = lines.pop() || "";
    for (const line of lines) {
      if (line.trim()) {
        sendLog(`${prefix}${line}`);
      }
    }
  });

  stream.on("end", () => {
    if (remain.trim()) {
      sendLog(`${prefix}${remain}`);
    }
  });
}

function createSkillScript(lines) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "gtopen-"));
  const scriptPath = path.join(tempDir, "run.scr");
  const scriptContent = `${lines.join("\n")}\n`;
  fs.writeFileSync(scriptPath, scriptContent, "utf8");

  return {
    scriptPath,
    cleanup: () => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (error) {
        sendLog(`[warn] temp cleanup failed: ${error.message}`);
      }
    }
  };
}

async function runAllegro({ scriptLines, cwd }) {
  if (activeProcess) {
    throw appError("ALLEGRO_BUSY", "Another Allegro process is already running.");
  }

  const settings = readSettings();
  validateRunEnvironment(settings);

  const spawnCwd = cwd || settings.designWorkingDir || getGtopenRoot();
  if (!isExistingDirectory(spawnCwd)) {
    throw appError("INVALID_CWD", "Spawn working directory does not exist.", spawnCwd);
  }

  const { scriptPath, cleanup } = createSkillScript(scriptLines);
  const args = ["-s", scriptPath];

  sendLog(`[run] ${settings.allegroExe} ${args.join(" ")} (cwd: ${spawnCwd})`);

  return new Promise((resolve, reject) => {
    const child = spawn(settings.allegroExe, args, {
      cwd: spawnCwd,
      windowsHide: true
    });
    activeProcess = child;

    attachStreamLogger(child.stdout, "[stdout] ");
    attachStreamLogger(child.stderr, "[stderr] ");

    child.on("error", (error) => {
      activeProcess = null;
      cleanup();
      reject(appError("ALLEGRO_SPAWN_FAILED", "Unable to start Allegro process.", error.message));
    });

    child.on("close", (code) => {
      activeProcess = null;
      cleanup();
      if (code === 0) {
        sendLog("[done] Allegro exited with code 0.");
        resolve({ ok: true });
        return;
      }
      reject(appError("ALLEGRO_EXIT_NONZERO", `Allegro exited with code ${code}.`, `Exit code: ${code}`));
    });
  });
}

function showUiLoadError(title, detail) {
  const content = detail || "Unknown startup error.";
  sendLog(`[fatal] ${title}: ${content}`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    dialog.showMessageBox(mainWindow, {
      type: "error",
      title,
      message: title,
      detail: content
    });
  } else {
    dialog.showErrorBox(title, content);
  }
}

function loadFallbackHtml(title, detail) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>GTOpen Startup Error</title>
        <style>
          body { font-family: Segoe UI, sans-serif; background:#111d32; color:#d9ebff; padding:24px; }
          h1 { margin:0 0 12px; font-size:22px; }
          pre { background:#091426; border:1px solid #3f658f; border-radius:8px; padding:12px; white-space:pre-wrap; }
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        <pre>${detail}</pre>
      </body>
    </html>
  `;
  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: "#0b1328",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) {
        return;
      }
      const detail =
        `Code: ${errorCode}\n` +
        `Description: ${errorDescription}\n` +
        `URL: ${validatedURL || "(empty)"}`;
      showUiLoadError("GTOpen UI failed to load.", detail);
      loadFallbackHtml("GTOpen UI failed to load.", detail);
    }
  );

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    const detail =
      `Reason: ${details.reason}\n` +
      `Exit code: ${details.exitCode}`;
    showUiLoadError("Renderer process crashed.", detail);
    loadFallbackHtml("Renderer process crashed.", detail);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
    return;
  }

  const rendererIndexPath = getRendererIndexPath();
  if (!isExistingFile(rendererIndexPath)) {
    const detail =
      `Missing renderer entry file:\n${rendererIndexPath}\n\n` +
      "Please rebuild or reinstall the application.";
    showUiLoadError("Cannot find renderer files.", detail);
    loadFallbackHtml("Cannot find renderer files.", detail);
    return;
  }

  mainWindow.loadFile(rendererIndexPath).catch((error) => {
    const detail = error && error.message ? error.message : String(error);
    showUiLoadError("Failed to open renderer entry.", detail);
    loadFallbackHtml("Failed to open renderer entry.", detail);
  });
}

ipcMain.handle("settings:get", async () => readSettings());

ipcMain.handle("settings:save", async (_event, patch) => {
  const merged = {
    ...readSettings(),
    ...patch
  };
  return writeSettings(merged);
});

ipcMain.handle("dialog:pick-file", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      { name: "Executable", extensions: ["exe"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle("dialog:pick-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle(
  "allegro:diagnose",
  invokeResult(async () => diagnoseEnvironment(), "DIAGNOSE_FAILED")
);

ipcMain.handle(
  "allegro:install",
  invokeResult(async () => {
    const ilPath = toSkillPath(getGtopenMainPath());
    const lines = [`skill load("${ilPath}")`, "skill gtopen_install", "exit"];
    return runAllegro({ scriptLines: lines, cwd: getGtopenRoot() });
  }, "INSTALL_FAILED")
);

ipcMain.handle(
  "allegro:load",
  invokeResult(async () => {
    const ilPath = toSkillPath(getGtopenMainPath());
    const settings = readSettings();
    const lines = [`skill load("${ilPath}")`, "exit"];
    return runAllegro({
      scriptLines: lines,
      cwd: settings.designWorkingDir || getGtopenRoot()
    });
  }, "LOAD_FAILED")
);

ipcMain.handle(
  "allegro:run-skill",
  invokeResult(async (_event, command) => {
    if (!command || typeof command !== "string") {
      throw appError("EMPTY_COMMAND", "Command is empty.");
    }
    const ilPath = toSkillPath(getGtopenMainPath());
    const settings = readSettings();
    const lines = [`skill load("${ilPath}")`, `skill ${command}`, "exit"];
    return runAllegro({
      scriptLines: lines,
      cwd: settings.designWorkingDir || getGtopenRoot()
    });
  }, "RUN_SKILL_FAILED")
);

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  if (activeProcess && !activeProcess.killed) {
    activeProcess.kill();
  }
});
