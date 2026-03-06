const fs = require("fs");
const path = require("path");
const { app } = require("electron");
const { autoUpdater } = require("electron-updater");
const { toBoolean } = require("./utils.cjs");

const DEFAULT_RESTART_DELAY_SECONDS = 10;
const DEFAULT_DEV_UPDATER_CACHE_DIR = "boomskill-updater-dev";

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

  function setPhase(phase, message, extra = {}) {
    setState({ phase, message, ...extra });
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
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 600);
    return getStatus();
  }

  function scheduleInstallCountdown() {
    clearCountdownTimer();
    if (!state.autoInstallOnDownload) {
      return;
    }
    if (state.restartDelaySeconds <= 0) {
      installUpdate();
      return;
    }
    setState({ restartCountdownSeconds: state.restartDelaySeconds });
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
      setPhase("error", message, { lastError: message, restartCountdownSeconds: 0 });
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
    try {
      await autoUpdater.downloadUpdate();
      return getStatus();
    } catch (error) {
      const message = error && error.message ? error.message : String(error || "unknown error");
      setPhase("error", message, { lastError: message, restartCountdownSeconds: 0 });
      throw error;
    }
  }

  function dispose() {
    clearCountdownTimer();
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
    log("[ota] Feed URL is empty. Set BOOMSKILL_OTA_FEED_URL or BOOMSKILL_OTA_BASE_URL.");
    setDisabled("missing-feed-url", "Updater is disabled because feed URL is empty.");
    return controller;
  }

  if (!app.isPackaged && !forceDevUpdate) {
    log("[ota] Auto update skipped in development mode.");
    setDisabled(
      "development-mode",
      "Updater is disabled in development mode. Set BOOMSKILL_OTA_FORCE_DEV_UPDATE=1 for local OTA testing."
    );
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
  autoUpdater.setFeedURL({ provider: "generic", url: feedUrl });

  setPhase("idle", "Updater is ready.", {
    enabled: true,
    reason: "",
    lastError: "",
    restartCountdownSeconds: 0,
    updateConfigPath
  });

  log(`[ota] Updater enabled. mode=${state.devMode ? "dev" : "packaged"} current=${state.currentVersion} feed=${feedUrl}`);
  log(`[ota] Options: autoCheck=${autoCheckOnStart} autoDownload=${autoDownload} autoInstall=${autoInstallOnDownload} restartDelay=${restartDelaySeconds}s`);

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
    setPhase("error", message, { lastError: message, restartCountdownSeconds: 0 });
  });

  if (autoCheckOnStart) {
    void checkForUpdates().catch((error) => {
      const message = error && error.message ? error.message : String(error || "unknown error");
      log(`[ota][error] checkForUpdates failed: ${message}`);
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
