const { app, BrowserWindow } = require("electron");
const { autoUpdater } = require("electron-updater");

const DEFAULT_RESTART_DELAY_SECONDS = 10;

function initOtaUpdater(options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  const mainWindow = options.mainWindow || null;
  const feedUrl = String(options.feedUrl || "").trim().replace(/\/+$/g, "");
  const restartDelaySeconds = Math.max(
    3,
    Number.isFinite(Number(options.restartDelaySeconds))
      ? Number(options.restartDelaySeconds)
      : DEFAULT_RESTART_DELAY_SECONDS
  );

  if (!app.isPackaged) {
    log("[ota] Auto update skipped in development mode.");
    return { enabled: false };
  }
  if (!feedUrl) {
    log("[ota] Feed URL is empty. Set BOOMSKILL_OTA_FEED_URL or BOOMSKILL_OTA_BASE_URL.");
    return { enabled: false };
  }

  const state = {
    dialogWindow: null,
    statusTitle: "正在检查更新",
    statusDetail: "请稍候...",
    countdownTimer: null,
    countdownSeconds: restartDelaySeconds
  };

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
  }

  function ensureDialogWindow() {
    if (state.dialogWindow && !state.dialogWindow.isDestroyed()) {
      return state.dialogWindow;
    }

    state.dialogWindow = new BrowserWindow({
      width: 420,
      height: 180,
      minWidth: 420,
      minHeight: 180,
      maxWidth: 420,
      maxHeight: 180,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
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
              width: 360px;
              background: rgba(15, 23, 42, 0.85);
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
              <h1 id="title">正在检查更新</h1>
            </div>
            <p id="detail">请稍候...</p>
          </div>
          <script>
            window.__boomskillUpdateStatus = (payload) => {
              const titleNode = document.getElementById("title");
              const detailNode = document.getElementById("detail");
              if (!titleNode || !detailNode || !payload) {
                return;
              }
              titleNode.textContent = String(payload.title || "");
              detailNode.textContent = String(payload.detail || "");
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
      title: state.statusTitle,
      detail: state.statusDetail
    });
    state.dialogWindow.webContents
      .executeJavaScript(
        `if (window.__boomskillUpdateStatus) window.__boomskillUpdateStatus(${payloadJson});`,
        true
      )
      .catch(() => {});
  }

  function setDialogStatus(title, detail) {
    state.statusTitle = String(title || "").trim() || "正在更新 BoomSkill";
    state.statusDetail = String(detail || "").trim() || "请稍候...";
    ensureDialogWindow();
    pushDialogStatus();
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

  function scheduleAutoRestart() {
    clearCountdownTimer();
    state.countdownSeconds = restartDelaySeconds;
    setDialogStatus(
      "更新下载完成",
      `将在 ${state.countdownSeconds} 秒后自动重启并安装更新。`
    );
    state.countdownTimer = setInterval(() => {
      state.countdownSeconds -= 1;
      if (state.countdownSeconds <= 0) {
        clearCountdownTimer();
        setDialogStatus("正在应用更新", "应用即将重启，请稍候...");
        setTimeout(() => {
          autoUpdater.quitAndInstall(false, true);
        }, 600);
        return;
      }
      setDialogStatus(
        "更新下载完成",
        `将在 ${state.countdownSeconds} 秒后自动重启并安装更新。`
      );
    }, 1000);
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = false;

  autoUpdater.setFeedURL({
    provider: "generic",
    url: feedUrl
  });

  autoUpdater.on("checking-for-update", () => {
    log("[ota] Checking for updates...");
  });

  autoUpdater.on("update-available", (updateInfo) => {
    const nextVersion = updateInfo && updateInfo.version ? updateInfo.version : "unknown";
    log(`[ota] Update available: ${nextVersion}`);
    setDialogStatus("正在更新 BoomSkill", `检测到新版本 ${nextVersion}，正在后台下载...`);
  });

  autoUpdater.on("update-not-available", () => {
    log("[ota] No updates available.");
    closeDialogWindow();
  });

  autoUpdater.on("download-progress", (progress) => {
    const percent = Number(progress && progress.percent ? progress.percent : 0);
    const transferred = Number(progress && progress.transferred ? progress.transferred : 0);
    const total = Number(progress && progress.total ? progress.total : 0);
    setDialogStatus(
      "正在更新 BoomSkill",
      `下载进度 ${percent.toFixed(1)}%\n${formatBytes(transferred)} / ${formatBytes(total)}`
    );
  });

  autoUpdater.on("update-downloaded", (updateInfo) => {
    const nextVersion = updateInfo && updateInfo.version ? updateInfo.version : "unknown";
    log(`[ota] Update downloaded: ${nextVersion}`);
    scheduleAutoRestart();
  });

  autoUpdater.on("error", (error) => {
    const message = error && error.message ? error.message : String(error || "unknown error");
    log(`[ota][error] ${message}`);
    setDialogStatus("更新失败", "本次自动更新失败，应用将继续运行。");
    setTimeout(() => {
      closeDialogWindow();
    }, 3000);
  });

  autoUpdater.checkForUpdates().catch((error) => {
    const message = error && error.message ? error.message : String(error || "unknown error");
    log(`[ota][error] checkForUpdates failed: ${message}`);
    closeDialogWindow();
  });

  app.once("before-quit", () => {
    closeDialogWindow();
  });

  return { enabled: true };
}

module.exports = {
  initOtaUpdater
};
