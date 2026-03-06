const fs = require("fs");
const path = require("path");
const { app, BrowserWindow } = require("electron");
const { autoUpdater } = require("electron-updater");

const DEFAULT_RESTART_DELAY_SECONDS = 10;
const DEFAULT_DEV_UPDATER_CACHE_DIR = "boomskill-updater-dev";

function toBoolean(value, fallback) {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!normalized) {
    return fallback;
  }
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
}

function toRestartDelaySeconds(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_RESTART_DELAY_SECONDS;
  }
  if (parsed <= 0) {
    return 0;
  }
  return Math.max(3, Math.round(parsed));
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const fixed = size >= 100 || unitIndex === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(fixed)} ${units[unitIndex]}`;
}

function ensureDevUpdateConfig(feedUrl) {
  const configDir = path.join(app.getPath("userData"), "ota");
  const configPath = path.join(configDir, "dev-app-update.yml");
  const yaml = [
    "provider: generic",
    `url: ${JSON.stringify(feedUrl)}`,
    `updaterCacheDirName: ${JSON.stringify(DEFAULT_DEV_UPDATER_CACHE_DIR)}`,
    ""
  ].join("\n");
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(configPath, yaml, "utf8");
  return configPath;
}

function createStatusSnapshot(state) {
  return {
    enabled: state.enabled,
    phase: state.phase,
    message: state.message,
    reason: state.reason,
    feedUrl: state.feedUrl,
    updateConfigPath: state.updateConfigPath,
    currentVersion: state.currentVersion,
    availableVersion: state.availableVersion,
    downloadedVersion: state.downloadedVersion,
    downloadPercent: state.downloadPercent,
    transferredBytes: state.transferredBytes,
    totalBytes: state.totalBytes,
    lastCheckedAt: state.lastCheckedAt || null,
    lastError: state.lastError,
    autoCheckOnStart: state.autoCheckOnStart,
    autoDownload: state.autoDownload,
    autoInstallOnDownload: state.autoInstallOnDownload,
    restartDelaySeconds: state.restartDelaySeconds,
    restartCountdownSeconds: state.restartCountdownSeconds,
    devMode: state.devMode,
    canCheck: state.enabled && state.phase !== "checking" && state.phase !== "installing",
    canDownload:
      state.enabled &&
      !state.autoDownload &&
      Boolean(state.availableVersion) &&
      !Boolean(state.downloadedVersion) &&
      state.phase !== "downloading" &&
      state.phase !== "installing",
    canInstall: state.enabled && Boolean(state.downloadedVersion) && state.phase !== "installing",
    canCancel: state.enabled && Boolean(state.countdownTimer) && state.restartCountdownSeconds > 0
  };
}

function initOtaUpdater(options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  const onStatusChange =
    typeof options.onStatusChange === "function" ? options.onStatusChange : () => {};
  const getMainWindow =
    typeof options.getMainWindow === "function"
      ? options.getMainWindow
      : () => options.mainWindow || null;
  const feedUrl = String(options.feedUrl || "")
    .trim()
    .replace(/\/+$/g, "");
  const forceDevUpdate = toBoolean(options.forceDevUpdate, false);
  const autoCheckOnStart = toBoolean(options.autoCheckOnStart, true);
  const autoDownload = toBoolean(options.autoDownload, true);
  const autoInstallOnDownload = toBoolean(options.autoInstallOnDownload, true);
  const restartDelaySeconds = toRestartDelaySeconds(options.restartDelaySeconds);

  const state = {
    enabled: false,
    phase: "disabled",
    message: "",
    reason: "",
    feedUrl,
    updateConfigPath: "",
    currentVersion: app.getVersion(),
    availableVersion: "",
    downloadedVersion: "",
    downloadPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    lastCheckedAt: 0,
    lastError: "",
    autoCheckOnStart,
    autoDownload,
    autoInstallOnDownload,
    restartDelaySeconds,
    restartCountdownSeconds: 0,
    devMode: !app.isPackaged && forceDevUpdate,
    dialogTitle: "Preparing update",
    dialogDetail: "Please wait...",
    dialogWindow: null,
    countdownTimer: null
  };

  function getStatus() {
    return createStatusSnapshot(state);
  }

  function emitStatus() {
    onStatusChange(getStatus());
  }

  function setState(patch) {
    Object.assign(state, patch);
    emitStatus();
  }

  function clearCountdownTimer() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  function closeDialogWindow() {
    clearCountdownTimer();
    if (state.dialogWindow && !state.dialogWindow.isDestroyed()) {
      state.dialogWindow.close();
    }
    state.dialogWindow = null;
    if (state.restartCountdownSeconds !== 0) {
      setState({ restartCountdownSeconds: 0 });
    }
  }

  function ensureDialogWindow() {
    if (state.dialogWindow && !state.dialogWindow.isDestroyed()) {
      return state.dialogWindow;
    }

    const parentWindow = getMainWindow();
    state.dialogWindow = new BrowserWindow({
      width: 430,
      height: 190,
      minWidth: 430,
      minHeight: 190,
      maxWidth: 430,
      maxHeight: 190,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      parent: parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined,
      modal: false,
      backgroundColor: "#0f172a",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    state.dialogWindow.on("closed", () => {
      clearCountdownTimer();
      state.dialogWindow = null;
    });

    state.dialogWindow.once("ready-to-show", () => {
      if (state.dialogWindow && !state.dialogWindow.isDestroyed()) {
        state.dialogWindow.showInactive();
      }
    });

    state.dialogWindow.webContents.once("did-finish-load", () => {
      pushDialogStatus();
    });

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>BoomSkill Updating</title>
          <style>
            body {
              margin: 0;
              font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
              color: #dbeafe;
              background: radial-gradient(circle at top right, #1d4ed8 0%, #0f172a 55%, #020617 100%);
              display: flex;
              align-items: center;
              justify-content: center;
              height: 100vh;
            }
            .panel {
              width: 370px;
              background: rgba(15, 23, 42, 0.88);
              border: 1px solid rgba(148, 163, 184, 0.4);
              border-radius: 12px;
              padding: 18px 20px;
              box-shadow: 0 10px 28px rgba(15, 23, 42, 0.45);
            }
            h1 {
              margin: 0;
              font-size: 16px;
              font-weight: 600;
              letter-spacing: 0.2px;
            }
            p {
              margin: 10px 0 0;
              font-size: 13px;
              line-height: 1.5;
              color: #bfdbfe;
              white-space: pre-wrap;
              word-break: break-word;
            }
            .row {
              display: flex;
              align-items: center;
              gap: 10px;
            }
            .spinner {
              width: 14px;
              height: 14px;
              border: 2px solid rgba(191, 219, 254, 0.25);
              border-top-color: #93c5fd;
              border-radius: 50%;
              animation: spin 0.85s linear infinite;
            }
            @keyframes spin {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
          </style>
        </head>
        <body>
          <div class="panel">
            <div class="row">
              <div class="spinner"></div>
              <h1 id="title">Preparing update</h1>
            </div>
            <p id="detail">Please wait...</p>
          </div>
          <script>
            window.__boomskillUpdateStatus = (payload) => {
              const titleNode = document.getElementById("title");
              const detailNode = document.getElementById("detail");
              if (titleNode) {
                titleNode.textContent = payload.title || "Preparing update";
              }
              if (detailNode) {
                detailNode.textContent = payload.detail || "Please wait...";
              }
            };
          </script>
        </body>
      </html>
    `;

    state.dialogWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {
      closeDialogWindow();
    });

    return state.dialogWindow;
  }

  function pushDialogStatus() {
    if (!state.dialogWindow || state.dialogWindow.isDestroyed()) {
      return;
    }
    const payloadJson = JSON.stringify({
      title: state.dialogTitle || "Preparing update",
      detail: state.dialogDetail || "Please wait..."
    });
    state.dialogWindow.webContents
      .executeJavaScript(
        `if (window.__boomskillUpdateStatus) window.__boomskillUpdateStatus(${payloadJson});`,
        true
      )
      .catch(() => {});
  }

  function setDialogStatus(title, detail) {
    state.dialogTitle = String(title || "").trim() || "Preparing update";
    state.dialogDetail = String(detail || "").trim() || "Please wait...";
    ensureDialogWindow();
    pushDialogStatus();
  }

  function setPhase(phase, message, extra = {}) {
    setState({
      phase,
      message,
      ...extra
    });
  }

  function setDisabled(reason, message) {
    setPhase("disabled", message, {
      enabled: false,
      reason,
      lastError: "",
      availableVersion: "",
      downloadedVersion: "",
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0,
      restartCountdownSeconds: 0
    });
  }

  function cancelCountdown() {
    if (!state.enabled || !state.countdownTimer) {
      return getStatus();
    }
    clearCountdownTimer();
    setPhase("downloaded", `Update ${state.downloadedVersion} is ready to install.`, {
      restartCountdownSeconds: 0
    });
    setDialogStatus(
      "Update downloaded",
      `Version ${state.downloadedVersion} is ready. Click Install Update in Settings to continue.`
    );
    log("[ota] Install countdown cancelled by user.");
    return getStatus();
  }

  function installUpdate() {
    if (!state.enabled || !state.downloadedVersion) {
      return getStatus();
    }
    clearCountdownTimer();
    setPhase("installing", `Installing ${state.downloadedVersion}...`, {
      restartCountdownSeconds: 0
    });
    setDialogStatus("Installing update", "BoomSkill will restart to finish installation.");
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 600);
    return getStatus();
  }

  function scheduleInstallCountdown() {
    clearCountdownTimer();
    if (!state.autoInstallOnDownload) {
      setDialogStatus(
        "Update downloaded",
        `Version ${state.downloadedVersion} is ready. Click Install Update in Settings to continue.`
      );
      return;
    }
    if (state.restartDelaySeconds <= 0) {
      installUpdate();
      return;
    }
    setState({
      restartCountdownSeconds: state.restartDelaySeconds
    });
    setDialogStatus(
      "Update downloaded",
      `Restarting in ${state.restartCountdownSeconds} seconds to finish installation.`
    );
    state.countdownTimer = setInterval(() => {
      const nextCountdown = state.restartCountdownSeconds - 1;
      if (nextCountdown <= 0) {
        clearCountdownTimer();
        installUpdate();
        return;
      }
      setState({
        restartCountdownSeconds: nextCountdown,
        message: `Installing update in ${nextCountdown} seconds...`
      });
      setDialogStatus(
        "Update downloaded",
        `Restarting in ${nextCountdown} seconds to finish installation.`
      );
    }, 1000);
  }

  async function checkForUpdates() {
    if (!state.enabled) {
      return getStatus();
    }
    try {
      await autoUpdater.checkForUpdates();
      return getStatus();
    } catch (error) {
      const message = error && error.message ? error.message : String(error || "unknown error");
      setPhase("error", message, {
        lastError: message,
        restartCountdownSeconds: 0
      });
      throw error;
    }
  }

  async function downloadUpdate() {
    if (!state.enabled) {
      return getStatus();
    }
    if (state.downloadedVersion) {
      return getStatus();
    }
    setDialogStatus("Downloading update", "BoomSkill is downloading the update package...");
    try {
      await autoUpdater.downloadUpdate();
      return getStatus();
    } catch (error) {
      const message = error && error.message ? error.message : String(error || "unknown error");
      setPhase("error", message, {
        lastError: message,
        restartCountdownSeconds: 0
      });
      throw error;
    }
  }

  function dispose() {
    closeDialogWindow();
  }

  const controller = {
    getStatus,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    cancelCountdown,
    dispose
  };

  if (!feedUrl) {
    const message = "Updater is disabled because feed URL is empty.";
    log("[ota] Feed URL is empty. Set BOOMSKILL_OTA_FEED_URL or BOOMSKILL_OTA_BASE_URL.");
    setDisabled("missing-feed-url", message);
    return controller;
  }

  if (!app.isPackaged && !forceDevUpdate) {
    const message =
      "Updater is disabled in development mode. Set BOOMSKILL_OTA_FORCE_DEV_UPDATE=1 for local OTA testing.";
    log("[ota] Auto update skipped in development mode.");
    setDisabled("development-mode", message);
    return controller;
  }

  let updateConfigPath = "";
  if (!app.isPackaged && forceDevUpdate) {
    try {
      updateConfigPath = ensureDevUpdateConfig(feedUrl);
      autoUpdater.updateConfigPath = updateConfigPath;
      log(`[ota] Using dev update config: ${updateConfigPath}`);
    } catch (error) {
      const message = error && error.message ? error.message : String(error || "unknown error");
      log(`[ota][error] Failed to prepare dev update config: ${message}`);
      setDisabled(
        "dev-update-config-error",
        `Updater is disabled because dev update config could not be created: ${message}`
      );
      return controller;
    }
  }

  autoUpdater.autoDownload = autoDownload;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = false;
  autoUpdater.forceDevUpdateConfig = forceDevUpdate;
  autoUpdater.setFeedURL({
    provider: "generic",
    url: feedUrl
  });

  setPhase("idle", "Updater is ready.", {
    enabled: true,
    reason: "",
    lastError: "",
    restartCountdownSeconds: 0,
    updateConfigPath
  });

  log(
    `[ota] Updater enabled. mode=${state.devMode ? "dev" : "packaged"} current=${state.currentVersion} feed=${feedUrl}`
  );
  log(
    `[ota] Options: autoCheck=${autoCheckOnStart} autoDownload=${autoDownload} autoInstall=${autoInstallOnDownload} restartDelay=${restartDelaySeconds}s`
  );

  autoUpdater.on("checking-for-update", () => {
    log("[ota] Checking for updates...");
    setPhase("checking", "Checking for updates...", {
      lastCheckedAt: Date.now(),
      lastError: "",
      restartCountdownSeconds: 0
    });
  });

  autoUpdater.on("update-available", (updateInfo) => {
    const nextVersion = updateInfo && updateInfo.version ? updateInfo.version : "unknown";
    log(`[ota] Update available: ${nextVersion}`);
    setPhase(
      "available",
      autoDownload
        ? `Update ${nextVersion} found. Download will start automatically.`
        : `Update ${nextVersion} found. Download it from Settings to continue.`,
      {
        availableVersion: nextVersion,
        downloadedVersion: "",
        downloadPercent: 0,
        transferredBytes: 0,
        totalBytes: 0,
        restartCountdownSeconds: 0
      }
    );
    setDialogStatus(
      "Update available",
      autoDownload
        ? `Version ${nextVersion} is available. Downloading in the background...`
        : `Version ${nextVersion} is available. Use Download Update in Settings to continue.`
    );
  });

  autoUpdater.on("update-not-available", () => {
    log("[ota] No updates available.");
    setPhase("not-available", "You are already on the latest version.", {
      availableVersion: "",
      downloadedVersion: "",
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0,
      restartCountdownSeconds: 0
    });
    closeDialogWindow();
  });

  autoUpdater.on("download-progress", (progress) => {
    const percent = Number(progress && progress.percent ? progress.percent : 0);
    const transferred = Number(progress && progress.transferred ? progress.transferred : 0);
    const total = Number(progress && progress.total ? progress.total : 0);
    setPhase("downloading", `Downloading update ${percent.toFixed(1)}%...`, {
      downloadPercent: percent,
      transferredBytes: transferred,
      totalBytes: total,
      restartCountdownSeconds: 0
    });
    setDialogStatus(
      "Downloading update",
      `${percent.toFixed(1)}%\n${formatBytes(transferred)} / ${formatBytes(total)}`
    );
  });

  autoUpdater.on("update-downloaded", (updateInfo) => {
    const nextVersion = updateInfo && updateInfo.version ? updateInfo.version : "unknown";
    log(`[ota] Update downloaded: ${nextVersion}`);
    setPhase(
      "downloaded",
      autoInstallOnDownload
        ? `Update ${nextVersion} downloaded. Waiting to restart...`
        : `Update ${nextVersion} downloaded and ready to install.`,
      {
        availableVersion: nextVersion,
        downloadedVersion: nextVersion,
        downloadPercent: 100,
        restartCountdownSeconds: 0
      }
    );
    scheduleInstallCountdown();
  });

  autoUpdater.on("error", (error) => {
    const message = error && error.message ? error.message : String(error || "unknown error");
    log(`[ota][error] ${message}`);
    setPhase("error", message, {
      lastError: message,
      restartCountdownSeconds: 0
    });
    setDialogStatus("Update failed", message);
    setTimeout(() => {
      closeDialogWindow();
    }, 4000);
  });

  if (autoCheckOnStart) {
    void checkForUpdates().catch((error) => {
      const message = error && error.message ? error.message : String(error || "unknown error");
      log(`[ota][error] checkForUpdates failed: ${message}`);
      closeDialogWindow();
    });
  }

  app.once("before-quit", () => {
    dispose();
  });

  emitStatus();
  return controller;
}

module.exports = {
  initOtaUpdater
};
