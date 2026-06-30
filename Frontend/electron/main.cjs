const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { fileURLToPath } = require("url");
const { initResourceUpdater } = require("./resource-updater.cjs");
const { toBoolean, toFiniteNumber: sharedToFiniteNumber, appError } = require("./utils.cjs");

// ── 拆分模块 ──
const systemDiscovery = require("./system-discovery.cjs");
const bridgeAllegro = require("./bridge-allegro.cjs");
const bridgeCapture = require("./bridge-capture.cjs");
const { generateEdif } = require("./edif-generator.cjs");

// ── 从模块中解构常用函数 ──
const {
  isExistingFile,
  isExistingDirectory,
  normalizeWindowsPath,
  compareCandidatePaths,
  queryCadenceInstallRoots,
  collectCommonCadenceRoots,
  discoverAllegroExecutables,
  discoverCaptureExecutables,
  querySystemFontFamilies,
  createProcessChecker
} = systemDiscovery;

const {
  toSkillPath,
  toSkillLiteral,
  toSkillPathLiteral,
  normalizeKeyword,
  isSkillNilLike,
  normalizeSkillResultText,
  normalizeSkillResultPath,
  probeAllegroBridge,
  getAllegroSessionState,
  getBridgeStatus,
  runViaBridge,
  executeSkillRequest
} = bridgeAllegro;

const {
  probeCaptureBridge,
  getCaptureBridgeStatus,
  runViaCaptureBridge
} = bridgeCapture;

const componentCache = require("./component-cache.cjs");

// ── 常量 ──
const SETTINGS_FILE = "settings.json";
const APP_BUILD_ID = `${app.isPackaged ? "v" : "dev-"}${app.getVersion()}`;
const DEFAULT_ALLEGRO_BRIDGE_TCP_PORT = 8331;
const DEFAULT_CAPTURE_BRIDGE_TCP_PORT = 8330;
const MAX_TEMP_BMP_BYTES = 20 * 1024 * 1024;
const DEV_SERVER_PORT = "5173";

function toBridgeTcpPort(value, fallbackPort) {
  const parsed = Number.parseInt(String(value || "").trim(), 10);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
    return parsed;
  }
  return fallbackPort;
}

const ALLEGRO_BRIDGE_TCP_PORT = toBridgeTcpPort(
  process.env.BOOMFLOW_TCP_PORT,
  DEFAULT_ALLEGRO_BRIDGE_TCP_PORT
);
const CAPTURE_BRIDGE_TCP_PORT = toBridgeTcpPort(
  process.env.BOOMFLOW_CAPTURE_TCP_PORT,
  DEFAULT_CAPTURE_BRIDGE_TCP_PORT
);

let mainWindow = null;
let resourceController = null;

function getPackagedBoomFlowRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "boomflow");
  }
  return path.resolve(__dirname, "..", "..");
}

function getActiveResourceRoot() {
  if (!resourceController || typeof resourceController.getActiveRoot !== "function") {
    return "";
  }
  return String(resourceController.getActiveRoot() || "").trim();
}

function getBoomFlowRoot() {
  const activeRoot = getActiveResourceRoot();
  if (activeRoot) {
    const codeRoot = path.join(activeRoot, "Code");
    if (isExistingDirectory(codeRoot)) {
      return activeRoot;
    }
  }
  return getPackagedBoomFlowRoot();
}

function getPackagedRendererIndexPath() {
  return path.join(__dirname, "..", "dist", "index.html");
}

function getRendererIndexPath() {
  const activeRoot = getActiveResourceRoot();
  if (activeRoot) {
    const hotIndexPath = path.join(activeRoot, "dist", "index.html");
    if (isExistingFile(hotIndexPath)) {
      return hotIndexPath;
    }
  }
  return getPackagedRendererIndexPath();
}

function getBoomFlowMainPath() {
  return path.join(getBoomFlowRoot(), "Cadence", "allegro", "boomflow_bridge.il");
}

function getBoomFlowCaptureBridgePath() {
  return path.join(getBoomFlowRoot(), "Cadence", "capture", "capture_bridge.tcl");
}

function getSettingsPath() {
  return path.join(app.getPath("userData"), SETTINGS_FILE);
}

function resolvePackagedResourceFilePath(relativePath) {
  const normalized = String(relativePath || "")
    .trim()
    .replace(/\\/g, "/");
  if (!normalized) {
    return "";
  }
  if (normalized.startsWith("dist/")) {
    return path.join(__dirname, "..", ...normalized.split("/"));
  }
  if (normalized.startsWith("Cadence/")) {
    return path.join(getPackagedBoomFlowRoot(), ...normalized.split("/"));
  }
  return "";
}

function defaultSettings() {
  return {
    allegroExe: "",
    captureExe: "",
    componentLibraryUrl: "",
    aiProvider: "claude",
    aiBaseUrl: "",
    aiApiKey: "",
    aiModel: ""
  };
}

function normalizeSettings(input) {
  return {
    ...defaultSettings(),
    allegroExe: String(input && input.allegroExe ? input.allegroExe : "").trim(),
    captureExe: String(input && input.captureExe ? input.captureExe : "").trim(),
    componentLibraryUrl: String(input && input.componentLibraryUrl ? input.componentLibraryUrl : "").trim(),
    aiProvider: input && ["claude","openai","doubao","qwen","zhipu","custom"].includes(input.aiProvider) ? input.aiProvider : "claude",
    aiBaseUrl: String(input && input.aiBaseUrl ? input.aiBaseUrl : "").trim(),
    aiApiKey: String(input && input.aiApiKey ? input.aiApiKey : "").trim(),
    aiModel: String(input && input.aiModel ? input.aiModel : "").trim()
  };
}

function readSettings() {
  const settingsPath = getSettingsPath();
  if (!fs.existsSync(settingsPath)) {
    return defaultSettings();
  }

  try {
    const raw = fs.readFileSync(settingsPath, "utf8");
    return normalizeSettings(JSON.parse(raw));
  } catch (error) {
    sendLog(`[warn] Cannot parse settings: ${error.message}`);
    return defaultSettings();
  }
}

function writeSettings(nextSettings) {
  const normalizedSettings = normalizeSettings(nextSettings);
  const settingsPath = getSettingsPath();
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(normalizedSettings, null, 2), "utf8");
  return normalizedSettings;
}

function toFiniteNumber(value, fallback = 0) {
  return sharedToFiniteNumber(value, fallback);
}

function toBmpBufferFromRendererBytes(bytes) {
  if (!Array.isArray(bytes) || bytes.length < 62) {
    throw appError("BMP_BYTES_INVALID", "Invalid BMP byte array.");
  }
  if (bytes.length > MAX_TEMP_BMP_BYTES) {
    throw appError(
      "BMP_BYTES_TOO_LARGE",
      "Temporary BMP is too large.",
      `Max allowed size: ${MAX_TEMP_BMP_BYTES} bytes`
    );
  }

  const normalizedBytes = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) {
    const value = Number(bytes[index]);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw appError("BMP_BYTES_INVALID", "BMP data contains invalid byte values.", `Index: ${index}`);
    }
    normalizedBytes[index] = value;
  }

  if (normalizedBytes[0] !== 0x42 || normalizedBytes[1] !== 0x4d) {
    throw appError("BMP_HEADER_INVALID", "Temporary BMP header is invalid.");
  }

  const headerFileSize = new DataView(normalizedBytes.buffer).getUint32(2, true);
  if (headerFileSize > normalizedBytes.length) {
    throw appError(
      "BMP_HEADER_INVALID",
      "Temporary BMP file size header is invalid.",
      `Header size: ${headerFileSize}, payload size: ${normalizedBytes.length}`
    );
  }

  return Buffer.from(normalizedBytes);
}



function isTrustedDevServerUrl(inputUrl) {
  const value = String(inputUrl || "").trim();
  if (!value) {
    return false;
  }
  try {
    const parsed = new URL(value);
    const hostname = String(parsed.hostname || "").toLowerCase();
    return (
      parsed.protocol === "http:" &&
      (hostname === "127.0.0.1" || hostname === "localhost") &&
      String(parsed.port || "") === DEV_SERVER_PORT
    );
  } catch {
    return false;
  }
}

function isAllowedExternalNavigationUrl(inputUrl) {
  const value = String(inputUrl || "").trim();
  if (!value) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

function isTrustedRendererNavigationUrl(inputUrl) {
  const value = String(inputUrl || "").trim();
  if (!value) {
    return false;
  }

  const devUrl = String(process.env.VITE_DEV_SERVER_URL || "").trim();
  if (devUrl && isTrustedDevServerUrl(devUrl) && value.startsWith(devUrl)) {
    return true;
  }

  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "file:") {
      return false;
    }
    const targetPath = normalizeWindowsPath(fileURLToPath(parsed));
    const rendererRoot = normalizeWindowsPath(path.dirname(getRendererIndexPath()));
    if (!targetPath || !rendererRoot) {
      return false;
    }
    const normalizedTarget = targetPath.toLowerCase();
    const normalizedRoot = rendererRoot.toLowerCase();
    return (
      normalizedTarget === normalizedRoot ||
      normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`)
    );
  } catch {
    return false;
  }
}

function openExternalUrlSafely(targetUrl) {
  if (!isAllowedExternalNavigationUrl(targetUrl)) {
    return;
  }
  shell.openExternal(targetUrl).catch((error) => {
    sendLog(`[warn] Failed to open external url: ${error.message}`);
  });
}

function toPcbenvIlinitPath(basePath) {
  const base = normalizeWindowsPath(basePath);
  if (!base) {
    return "";
  }
  const pcbenvDir =
    path.basename(base).toLowerCase() === "pcbenv"
      ? base
      : normalizeWindowsPath(path.join(base, "pcbenv"));
  if (!pcbenvDir) {
    return "";
  }
  return normalizeWindowsPath(path.join(pcbenvDir, "allegro.ilinit"));
}

function addPcbenvIlinitCandidates(basePath, targetSet) {
  const base = normalizeWindowsPath(basePath);
  if (!base) {
    return;
  }

  const direct = toPcbenvIlinitPath(base);
  if (direct) {
    targetSet.add(direct);
  }

  if (/^SPB[_-]?\d+(?:\.\d+)?$/i.test(path.basename(base))) {
    targetSet.add(
      normalizeWindowsPath(path.join(path.dirname(base), "SPB_Data", "pcbenv", "allegro.ilinit"))
    );
  }
}

function getHomePcbenvIlinitPath() {
  return toPcbenvIlinitPath(process.env.HOME || "");
}

function getUserPcbenvIlinitPath() {
  return toPcbenvIlinitPath(os.homedir());
}

function collectLikelyAllegroRoots(allegroExePath) {
  const exePath = normalizeWindowsPath(allegroExePath);
  if (!exePath) {
    return [];
  }

  const roots = new Set();
  const exeDir = normalizeWindowsPath(path.dirname(exePath));
  if (exeDir) {
    roots.add(exeDir);
    roots.add(normalizeWindowsPath(path.dirname(exeDir)));
    roots.add(normalizeWindowsPath(path.dirname(path.dirname(exeDir))));
  }

  const segments = exePath.split(/[\\/]+/).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    if (/^SPB[_-]?\d+(?:\.\d+)?$/i.test(segments[index])) {
      roots.add(normalizeWindowsPath(segments.slice(0, index + 1).join("\\")));
      break;
    }
  }

  return Array.from(roots).filter(Boolean);
}

function addIlinitCandidatesFromRoot(rootPath, targetSet) {
  const root = normalizeWindowsPath(rootPath);
  if (!root) {
    return;
  }
  const relativeCandidates = [
    ["share", "local", "pcb", "skill", "allegro.ilinit"],
    ["share", "pcb", "skill", "allegro.ilinit"],
    ["share", "local", "pcb", "text", "allegro.ilinit"],
    ["share", "pcb", "text", "allegro.ilinit"],
    ["share", "local", "pcb", "etc", "allegro.ilinit"],
    ["share", "pcb", "etc", "allegro.ilinit"],
    ["tools", "pcb", "skill", "allegro.ilinit"],
    ["tools", "pcb", "text", "allegro.ilinit"],
    ["tools", "pcb", "etc", "allegro.ilinit"],
    ["allegro.ilinit"]
  ];
  for (const relativeParts of relativeCandidates) {
    targetSet.add(normalizeWindowsPath(path.join(root, ...relativeParts)));
  }
}

function collectAllegroIlinitCandidates(allegroExePath) {
  const candidateSet = new Set();
  const homeIlinitPath = getHomePcbenvIlinitPath();
  if (homeIlinitPath) {
    candidateSet.add(homeIlinitPath);
  }

  addPcbenvIlinitCandidates(process.env.CDSROOT || "", candidateSet);
  addPcbenvIlinitCandidates(process.env.CDSHOME || "", candidateSet);

  for (const rootPath of collectLikelyAllegroRoots(allegroExePath)) {
    addPcbenvIlinitCandidates(rootPath, candidateSet);
    addIlinitCandidatesFromRoot(rootPath, candidateSet);
  }
  const userIlinitPath = getUserPcbenvIlinitPath();
  if (userIlinitPath) {
    candidateSet.add(userIlinitPath);
  }
  return Array.from(candidateSet).filter(Boolean);
}

function pickOfflineInstallIlinitPath(candidates) {
  const normalizedCandidates = Array.isArray(candidates)
    ? candidates.map((item) => normalizeWindowsPath(item)).filter(Boolean)
    : [];
  if (!normalizedCandidates.length) {
    throw appError(
      "ILINIT_NOT_FOUND",
      "Cannot locate allegro.ilinit.",
      "Set a valid Allegro executable path first."
    );
  }

  const existing = normalizedCandidates.filter((item) => isExistingFile(item));
  if (existing.length) {
    return existing[0];
  }

  const userIlinitPath = getUserPcbenvIlinitPath();
  if (userIlinitPath) {
    return userIlinitPath;
  }

  const withExistingParent = normalizedCandidates.find((item) =>
    isExistingDirectory(path.dirname(item))
  );
  if (withExistingParent) {
    return withExistingParent;
  }

  return normalizedCandidates[0];
}

function normalizeLineForCompare(line) {
  return String(line || "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function buildBoomFlowLoadLine(boomflowMainPath) {
  const normalizedSkillPath = toSkillPath(boomflowMainPath).replace(/"/g, '\\"');
  return `load("${normalizedSkillPath}")`;
}

function upsertBoomFlowIlinit(ilinitPath, boomflowMainPath) {
  const targetPath = normalizeWindowsPath(ilinitPath);
  if (!targetPath) {
    throw appError("ILINIT_PATH_INVALID", "Target allegro.ilinit path is invalid.");
  }

  const loadLine = buildBoomFlowLoadLine(boomflowMainPath);
  const normalizedTargetLine = normalizeLineForCompare(loadLine);
  const bridgeLoadPattern = /load\s*\([^)\r\n]*boomflow_bridge\.il[^)\r\n]*\)/i;
  let previousText = "";
  let exists = false;

  try {
    exists = isExistingFile(targetPath);
    if (exists) {
      previousText = String(fs.readFileSync(targetPath, "utf8"));
    }
  } catch (error) {
    throw appError(
      "ILINIT_READ_FAILED",
      "Cannot read allegro.ilinit.",
      `${targetPath}: ${error.message}`
    );
  }

  const sourceText = previousText.replace(/\r\n/g, "\n");
  const lines = sourceText.split("\n");
  let matchedBridgeLineCount = 0;
  let matchedExactLineCount = 0;
  for (const line of lines) {
    if (!bridgeLoadPattern.test(line)) {
      continue;
    }
    matchedBridgeLineCount += 1;
    if (normalizeLineForCompare(line) === normalizedTargetLine) {
      matchedExactLineCount += 1;
    }
  }

  if (matchedBridgeLineCount === 1 && matchedExactLineCount === 1) {
    return {
      changed: false,
      status: "already_configured",
      targetPath
    };
  }

  const nextLines = [];
  for (const line of lines) {
    if (bridgeLoadPattern.test(line)) {
      continue;
    }
    nextLines.push(line);
  }
  while (nextLines.length && !String(nextLines[nextLines.length - 1] || "").trim()) {
    nextLines.pop();
  }
  nextLines.push(loadLine);

  const lineEnding = /\r\n/.test(previousText) ? "\r\n" : "\n";
  const nextText = `${nextLines.join("\n")}\n`.replace(/\n/g, lineEnding);

  try {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, nextText, "utf8");
  } catch (error) {
    throw appError(
      "ILINIT_WRITE_FAILED",
      "Cannot write allegro.ilinit.",
      `${targetPath}: ${error.message}`
    );
  }

  return {
    changed: true,
    status: matchedBridgeLineCount > 0 ? "updated" : exists ? "appended" : "created",
    targetPath
  };
}

async function resolveInstallAllegroExe(settings = readSettings()) {
  const configuredPath = normalizeWindowsPath(settings && settings.allegroExe ? settings.allegroExe : "");
  if (
    configuredPath &&
    path.basename(configuredPath).toLowerCase() === "allegro.exe" &&
    isExistingFile(configuredPath)
  ) {
    return { path: configuredPath, autoDetected: false };
  }

  const detected = await discoverAllegroExecutables({
    preferredPath: configuredPath,
    timeoutMs: 7000
  });
  if (detected && detected.found && detected.path) {
    return { path: detected.path, autoDetected: true };
  }

  return { path: "", autoDetected: false };
}

async function installBoomFlowOffline() {
  const boomflowMainPath = getBoomFlowMainPath();
  if (!isExistingFile(boomflowMainPath)) {
    throw appError("SKILL_MAIN_MISSING", "Missing boomflow_bridge.il.", boomflowMainPath);
  }

  const settings = readSettings();
  const resolvedExe = await resolveInstallAllegroExe(settings);
  const allegroExePath = normalizeWindowsPath(resolvedExe.path);

  if (resolvedExe.autoDetected && allegroExePath) {
    writeSettings({ ...settings, allegroExe: allegroExePath });
    sendLog(`[install] Allegro executable auto-detected: ${allegroExePath}`);
  }

  sendLog("[install] Offline install mode: updating allegro.ilinit only.");
  if (allegroExePath) {
    sendLog(`[install] Allegro executable: ${allegroExePath}`);
  } else {
    sendLog("[install] Allegro executable not resolved. Will use HOME/CDSROOT/user pcbenv candidates.");
  }
  const homeIlinitPath = getHomePcbenvIlinitPath();
  if (homeIlinitPath) {
    sendLog(`[install] HOME pcbenv candidate: ${homeIlinitPath}`);
  }

  const ilinitCandidates = collectAllegroIlinitCandidates(allegroExePath);
  const ilinitPath = pickOfflineInstallIlinitPath(ilinitCandidates);
  let installResult = null;
  try {
    installResult = upsertBoomFlowIlinit(ilinitPath, boomflowMainPath);
  } catch (error) {
    const fallbackPath = getUserPcbenvIlinitPath();
    const canFallback =
      fallbackPath &&
      normalizeWindowsPath(fallbackPath) !== normalizeWindowsPath(ilinitPath) &&
      (error.code === "ILINIT_READ_FAILED" || error.code === "ILINIT_WRITE_FAILED");
    if (!canFallback) {
      throw error;
    }
    sendLog(
      `[install][warn] Failed to update ${ilinitPath}. Falling back to ${fallbackPath}.`
    );
    installResult = upsertBoomFlowIlinit(fallbackPath, boomflowMainPath);
  }
  sendLog(`[install] allegro.ilinit: ${installResult.targetPath}`);

  if (installResult.status === "already_configured") {
    sendLog("[install] BoomFlow load entry already configured.");
  } else {
    sendLog(`[install] BoomFlow load entry ${installResult.status}.`);
  }
  sendLog("[install] Restart Allegro to apply ilinit changes.");

  return {
    ok: true,
    via: "offline-ilinit",
    status: installResult.status,
    ilinitPath: installResult.targetPath,
    allegroExe: allegroExePath
  };
}

function resolveResourceOtaPlatform() {
  return String(
    process.env.BOOMFLOW_RESOURCE_OTA_PLATFORM || `resources-${process.platform || "win32"}`
  ).trim();
}

function resolveResourceOtaArch() {
  return String(process.env.BOOMFLOW_RESOURCE_OTA_ARCH || process.arch || "x64").trim();
}

function resolveResourceOtaChannel() {
  return String(process.env.BOOMFLOW_RESOURCE_OTA_CHANNEL || "stable").trim();
}

function resolveResourceOtaFeedUrl() {
  const explicitFeedUrl = String(process.env.BOOMFLOW_RESOURCE_OTA_FEED_URL || "").trim();
  if (explicitFeedUrl) {
    return explicitFeedUrl.replace(/\/+$/g, "");
  }
  const baseUrl = String(
    process.env.BOOMFLOW_RESOURCE_OTA_BASE_URL || "https://ota.flow.boooom.cn"
  ).trim();
  if (!baseUrl) {
    return "";
  }
  return `${baseUrl.replace(/\/+$/g, "")}/ota/${resolveResourceOtaChannel()}/${resolveResourceOtaPlatform()}/${resolveResourceOtaArch()}`;
}

function resolveResourceOtaOptions() {
  return {
    feedUrl: resolveResourceOtaFeedUrl(),
    autoCheckOnStart: toBoolean(process.env.BOOMFLOW_RESOURCE_OTA_AUTO_CHECK_ON_START, true),
    autoDownload: toBoolean(process.env.BOOMFLOW_RESOURCE_OTA_AUTO_DOWNLOAD, true),
    autoApplyOnNextStart: toBoolean(
      process.env.BOOMFLOW_RESOURCE_OTA_AUTO_APPLY_ON_NEXT_START,
      true
    )
  };
}

function collectLikelyCaptureRoots(captureExePath) {
  const exePath = normalizeWindowsPath(captureExePath);
  if (!exePath) {
    return [];
  }

  const roots = new Set();
  const exeDir = normalizeWindowsPath(path.dirname(exePath));
  if (exeDir) {
    roots.add(exeDir);
    roots.add(normalizeWindowsPath(path.dirname(exeDir)));
    roots.add(normalizeWindowsPath(path.dirname(path.dirname(exeDir))));
  }

  const segments = exePath.split(/[\\/]+/).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    if (/^SPB[_-]?\d+(?:\.\d+)?$/i.test(segments[index])) {
      roots.add(normalizeWindowsPath(segments.slice(0, index + 1).join("\\")));
      break;
    }
  }

  return Array.from(roots).filter(Boolean);
}

function addCaptureAutoloadCandidatesFromRoot(rootPath, targetSet) {
  const root = normalizeWindowsPath(rootPath);
  if (!root) {
    return;
  }

  const baseDirs = new Set();
  if (isExistingFile(root)) {
    if (path.basename(root).toLowerCase() === "capture.exe") {
      const exeDir = normalizeWindowsPath(path.dirname(root));
      if (exeDir) {
        baseDirs.add(exeDir);
        baseDirs.add(normalizeWindowsPath(path.dirname(exeDir)));
      }
    }
  } else if (isExistingDirectory(root)) {
    baseDirs.add(root);
  }

  for (const baseDir of baseDirs) {
    if (!baseDir) {
      continue;
    }
    targetSet.add(normalizeWindowsPath(path.join(baseDir, "tclscripts", "capAutoLoad")));
    targetSet.add(
      normalizeWindowsPath(path.join(baseDir, "tools", "capture", "tclscripts", "capAutoLoad"))
    );
  }
}

async function collectCaptureAutoloadCandidates(captureExePath) {
  const candidateRoots = new Set();
  const normalizedCaptureExe = normalizeWindowsPath(captureExePath);
  if (normalizedCaptureExe) {
    candidateRoots.add(normalizedCaptureExe);
    candidateRoots.add(path.dirname(normalizedCaptureExe));
  }

  for (const rootPath of collectLikelyCaptureRoots(normalizedCaptureExe)) {
    candidateRoots.add(rootPath);
  }

  candidateRoots.add(process.env.CDSROOT || "");
  candidateRoots.add(process.env.CDSHOME || "");

  for (const rootPath of collectCommonCadenceRoots()) {
    candidateRoots.add(rootPath);
  }
  const registryRoots = await queryCadenceInstallRoots({ timeoutMs: 7000 });
  for (const rootPath of registryRoots) {
    candidateRoots.add(rootPath);
  }

  const candidateSet = new Set();
  for (const rootPath of candidateRoots) {
    addCaptureAutoloadCandidatesFromRoot(rootPath, candidateSet);
  }

  return Array.from(candidateSet)
    .filter(Boolean)
    .sort(compareCandidatePaths);
}

function pickCaptureAutoloadDir(candidates) {
  const normalizedCandidates = Array.isArray(candidates)
    ? candidates.map((item) => normalizeWindowsPath(item)).filter(Boolean)
    : [];
  if (!normalizedCandidates.length) {
    throw appError(
      "CAPAUTOLOAD_NOT_FOUND",
      "Cannot locate capAutoLoad directory for OrCAD Capture.",
      "Set a valid Capture executable path first."
    );
  }

  const existing = normalizedCandidates.filter((item) => isExistingDirectory(item));
  if (existing.length) {
    return existing[0];
  }

  const withExistingParent = normalizedCandidates.find((item) =>
    isExistingDirectory(path.dirname(item))
  );
  if (withExistingParent) {
    return withExistingParent;
  }

  return normalizedCandidates[0];
}

function buildCaptureAutoloadScript(captureBridgePath) {
  const normalizedBridgePath = toSkillPath(captureBridgePath).replace(/"/g, '\\"');
  return [
    "# Auto-generated by BoomFlow.",
    "# Loads capture_bridge.tcl on OrCAD Capture startup via capAutoLoad.",
    "if {![info exists ::BoomFlowCapture::started] || !$::BoomFlowCapture::started} {",
    `  if {[file exists "${normalizedBridgePath}"]} {`,
    `    set rc [catch {source "${normalizedBridgePath}"} err]`,
    "    if {$rc != 0} {",
    "      puts \"BoomFlow Capture Bridge autoload failed: $err\"",
    "    }",
    "  }",
    "}"
  ].join("\n");
}

function upsertCaptureAutoloadScript(capAutoLoadDir, captureBridgePath) {
  const targetDir = normalizeWindowsPath(capAutoLoadDir);
  if (!targetDir) {
    throw appError("CAPAUTOLOAD_PATH_INVALID", "Target capAutoLoad path is invalid.");
  }
  if (!isExistingFile(captureBridgePath)) {
    throw appError(
      "CAPTURE_BRIDGE_SCRIPT_MISSING",
      "Missing capture_bridge.tcl.",
      captureBridgePath
    );
  }

  const targetPath = normalizeWindowsPath(path.join(targetDir, "boomflow_autoload.tcl"));
  const nextText = `${buildCaptureAutoloadScript(captureBridgePath)}\n`;
  let previousText = "";
  let exists = false;

  try {
    exists = isExistingFile(targetPath);
    if (exists) {
      previousText = String(fs.readFileSync(targetPath, "utf8"));
      const normalizedPrevious = previousText.replace(/\r\n/g, "\n").trim();
      const normalizedNext = nextText.replace(/\r\n/g, "\n").trim();
      if (normalizedPrevious === normalizedNext) {
        return {
          changed: false,
          status: "already_configured",
          targetPath
        };
      }
    }
  } catch (error) {
    throw appError(
      "CAPAUTOLOAD_READ_FAILED",
      "Cannot read Capture autoload script.",
      `${targetPath}: ${error.message}`
    );
  }

  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const lineEnding = /\r\n/.test(previousText) ? "\r\n" : "\n";
    const normalizedText = nextText.replace(/\n/g, lineEnding);
    fs.writeFileSync(targetPath, normalizedText, "utf8");
  } catch (error) {
    throw appError(
      "CAPAUTOLOAD_WRITE_FAILED",
      "Cannot write Capture autoload script.",
      `${targetPath}: ${error.message}`
    );
  }

  return {
    changed: true,
    status: exists ? "updated" : "created",
    targetPath
  };
}

async function resolveInstallCaptureExe(settings = readSettings()) {
  const configuredPath = normalizeWindowsPath(settings && settings.captureExe ? settings.captureExe : "");
  if (
    configuredPath &&
    path.basename(configuredPath).toLowerCase() === "capture.exe" &&
    isExistingFile(configuredPath)
  ) {
    return { path: configuredPath, autoDetected: false };
  }

  const detected = await discoverCaptureExecutables({
    preferredPath: configuredPath,
    timeoutMs: 7000
  });
  if (detected && detected.found && detected.path) {
    return { path: detected.path, autoDetected: true };
  }

  return { path: "", autoDetected: false };
}

async function installCaptureBridgeAutoload() {
  const captureBridgePath = getBoomFlowCaptureBridgePath();
  if (!isExistingFile(captureBridgePath)) {
    throw appError("CAPTURE_BRIDGE_SCRIPT_MISSING", "Missing capture_bridge.tcl.", captureBridgePath);
  }

  const settings = readSettings();
  const resolvedExe = await resolveInstallCaptureExe(settings);
  const captureExePath = normalizeWindowsPath(resolvedExe.path);

  if (resolvedExe.autoDetected && captureExePath) {
    writeSettings({ ...settings, captureExe: captureExePath });
    sendLog(`[install-capture] Capture executable auto-detected: ${captureExePath}`);
  }

  sendLog("[install-capture] Install mode: creating capAutoLoad startup script.");
  if (captureExePath) {
    sendLog(`[install-capture] Capture executable: ${captureExePath}`);
  } else {
    sendLog("[install-capture] Capture executable not resolved. Will use CDSROOT/CDSHOME/registry candidates.");
  }

  const autoLoadCandidates = await collectCaptureAutoloadCandidates(captureExePath);
  const capAutoLoadDir = pickCaptureAutoloadDir(autoLoadCandidates);
  const installResult = upsertCaptureAutoloadScript(capAutoLoadDir, captureBridgePath);
  sendLog(`[install-capture] capAutoLoad script: ${installResult.targetPath}`);

  if (installResult.status === "already_configured") {
    sendLog("[install-capture] BoomFlow Capture autoload entry already configured.");
  } else {
    sendLog(`[install-capture] BoomFlow Capture autoload entry ${installResult.status}.`);
  }
  sendLog("[install-capture] Restart OrCAD Capture to apply autoload changes.");

  return {
    ok: true,
    via: "capture-capautoload",
    status: installResult.status,
    captureAutoloadPath: installResult.targetPath,
    captureExe: captureExePath
  };
}

async function installBoomFlowForAllegroAndCapture() {
  const allegroResult = await installBoomFlowOffline();
  const captureResult = await installCaptureBridgeAutoload();

  return {
    ok: true,
    status: "completed",
    allegro: allegroResult,
    capture: captureResult,
    ilinitPath: allegroResult.ilinitPath,
    captureAutoloadPath: captureResult.captureAutoloadPath
  };
}

function getBridgeDir() {
  return path.join(os.tmpdir(), "boomflow_bridge");
}

function ensureBridgeDir() {
  fs.mkdirSync(getBridgeDir(), { recursive: true });
}

// ── 进程检测（通过 system-discovery 的工厂函数创建） ──
const isAllegroProcessRunning = createProcessChecker("allegro.exe", () => {
  const s = readSettings();
  return s.allegroExe || "allegro.exe";
});
const isCaptureProcessRunning = createProcessChecker("capture.exe", () => {
  const s = readSettings();
  return s.captureExe || "capture.exe";
});



function sendLog(line) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("allegro:log", line);
  }
}

function sendResourceUpdateStatus(status) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("resource-update:status", status);
  }
}

// ── 模块初始化 ──
systemDiscovery.init({ sendLog });

bridgeAllegro.init({
  sendLog,
  getBridgeTcpPort: () => ALLEGRO_BRIDGE_TCP_PORT,
  getBoomFlowMainPath,
  getBridgeDir,
  ensureBridgeDir,
  readSettings,
  isAllegroProcessRunning,
  isExistingFile
});

bridgeCapture.init({
  sendLog,
  getCaptureBridgeTcpPort: () => CAPTURE_BRIDGE_TCP_PORT,
  readSettings,
  isCaptureProcessRunning
});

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

async function diagnoseEnvironment(customSettings = readSettings()) {
  const checks = [];
  const allegroExe = String(customSettings.allegroExe || "").trim();
  const boomflowMainPath = getBoomFlowMainPath();
  const rendererIndex = getRendererIndexPath();
  const inDevMode = Boolean(process.env.VITE_DEV_SERVER_URL);
  const sessionState = await getAllegroSessionState(customSettings);
  const allegroRunning = sessionState.allegroRunning;
  const bridgeReady = sessionState.bridgeReady;

  const allegroExtensionOk = allegroExe.toLowerCase().endsWith(".exe");
  const allegroFileOk = isExistingFile(allegroExe);
  const autoDetectedAllegro =
    allegroExtensionOk && allegroFileOk
      ? null
      : await discoverAllegroExecutables({ preferredPath: allegroExe, timeoutMs: 7000 });
  checks.push({
    key: "allegroExe",
    ok: allegroExtensionOk && allegroFileOk,
    message: allegroExe
      ? allegroExtensionOk
        ? allegroFileOk
          ? `Allegro executable found: ${allegroExe}`
          : autoDetectedAllegro && autoDetectedAllegro.found
            ? `Allegro executable does not exist: ${allegroExe} (suggested: ${autoDetectedAllegro.path})`
            : `Allegro executable does not exist: ${allegroExe}`
        : `Allegro path must end with .exe: ${allegroExe}`
      : autoDetectedAllegro && autoDetectedAllegro.found
        ? `Allegro executable path is empty. Suggested: ${autoDetectedAllegro.path}`
        : "Allegro executable path is empty."
  });

  checks.push({
    key: "boomflowMainIl",
    ok: isExistingFile(boomflowMainPath),
    message: isExistingFile(boomflowMainPath)
      ? `Found SKILL entry: ${boomflowMainPath}`
      : `Missing SKILL entry: ${boomflowMainPath}`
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

  checks.push({
    key: "allegroRunning",
    ok: true,
    message: allegroRunning
      ? sessionState.detectedBy === "bridge"
        ? "Detected active Allegro session via BoomFlow bridge."
        : "Detected running Allegro process."
      : "No running Allegro process detected."
  });

  checks.push({
    key: "sessionBridge",
    ok: !allegroRunning || bridgeReady,
    message: allegroRunning
      ? bridgeReady
        ? `Bridge is online: ${getBridgeDir()}`
        : `Bridge is offline. In the open Allegro session, load Cadence/allegro/boomflow_bridge.il first.`
      : "Bridge check skipped (Allegro not running)."
  });

  return {
    ok: checks.every((item) => item.ok),
    checks
  };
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
        <title>BoomFlow Startup Error</title>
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
    width: 380,
    height: 1000,
    minWidth: 380,
    minHeight: 640,
    backgroundColor: "#1e232d",
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: Boolean(process.env.VITE_DEV_SERVER_URL)
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrlSafely(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
    sendLog("[security] Blocked webview attachment.");
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (isTrustedRendererNavigationUrl(targetUrl)) {
      return;
    }
    event.preventDefault();
    openExternalUrlSafely(targetUrl);
    sendLog(`[security] Blocked navigation: ${targetUrl}`);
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
      showUiLoadError("BoomFlow UI failed to load.", detail);
      loadFallbackHtml("BoomFlow UI failed to load.", detail);
    }
  );

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    const detail =
      `Reason: ${details.reason}\n` +
      `Exit code: ${details.exitCode}`;
    showUiLoadError("Renderer process crashed.", detail);
    loadFallbackHtml("Renderer process crashed.", detail);
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (resourceController && typeof resourceController.getStatus === "function") {
      sendResourceUpdateStatus(resourceController.getStatus());
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    if (!isTrustedDevServerUrl(devUrl)) {
      const detail =
        `Untrusted VITE_DEV_SERVER_URL:\n${devUrl}\n\n` +
        `Expected local dev server on http://127.0.0.1:${DEV_SERVER_PORT}.`;
      showUiLoadError("Blocked untrusted dev server URL.", detail);
      loadFallbackHtml("Blocked untrusted dev server URL.", detail);
      return;
    }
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
    ...(patch && typeof patch === "object" ? patch : {})
  };
  return writeSettings(merged);
});

ipcMain.handle("resource-update:get-status", async () => {
  if (!resourceController || typeof resourceController.getStatus !== "function") {
    return {
      enabled: false,
      phase: "disabled",
      message: "Resource updater is not initialized.",
      reason: "not-initialized"
    };
  }
  return resourceController.getStatus();
});

ipcMain.handle(
  "resource-update:check-for-updates",
  invokeResult(async () => {
    if (!resourceController || typeof resourceController.checkForUpdates !== "function") {
      throw appError("RESOURCE_UPDATE_UNAVAILABLE", "Resource updater is unavailable.");
    }
    return resourceController.checkForUpdates();
  }, "RESOURCE_UPDATE_CHECK_FAILED")
);

ipcMain.handle(
  "resource-update:download-update",
  invokeResult(async () => {
    if (!resourceController || typeof resourceController.downloadUpdate !== "function") {
      throw appError("RESOURCE_UPDATE_UNAVAILABLE", "Resource updater is unavailable.");
    }
    return resourceController.downloadUpdate();
  }, "RESOURCE_UPDATE_DOWNLOAD_FAILED")
);

ipcMain.handle(
  "resource-update:apply-update",
  invokeResult(async () => {
    if (!resourceController || typeof resourceController.applyUpdate !== "function") {
      throw appError("RESOURCE_UPDATE_UNAVAILABLE", "Resource updater is unavailable.");
    }
    return resourceController.applyUpdate();
  }, "RESOURCE_UPDATE_APPLY_FAILED")
);

ipcMain.handle(
  "settings:auto-detect-allegro",
  invokeResult(async (_event, payload = {}) => {
    const settings = readSettings();
    const preferredPath =
      String(payload.preferredPath || "").trim() || String(settings.allegroExe || "").trim();
    const result = await discoverAllegroExecutables({
      preferredPath,
      timeoutMs: Math.max(1000, toFiniteNumber(payload.timeoutMs, 9000))
    });
    if (result.found) {
      sendLog(`[detect] Allegro executable detected: ${result.path}`);
    } else {
      sendLog("[detect] Allegro executable not found by auto-detection.");
    }
    return result;
  }, "AUTO_DETECT_ALLEGRO_FAILED")
);

ipcMain.handle(
  "settings:auto-detect-capture",
  invokeResult(async (_event, payload = {}) => {
    const settings = readSettings();
    const preferredPath =
      String(payload.preferredPath || "").trim() || String(settings.captureExe || "").trim();
    const result = await discoverCaptureExecutables({
      preferredPath,
      timeoutMs: Math.max(1000, toFiniteNumber(payload.timeoutMs, 9000))
    });
    if (result.found) {
      sendLog(`[detect] Capture executable detected: ${result.path}`);
    } else {
      sendLog("[detect] Capture executable not found by auto-detection.");
    }
    return result;
  }, "AUTO_DETECT_CAPTURE_FAILED")
);

ipcMain.handle(
  "system:get-font-families",
  invokeResult(async () => {
    const fonts = await querySystemFontFamilies();
    return { fonts };
  }, "SYSTEM_FONT_LIST_FAILED")
);

ipcMain.handle(
  "window:get-state",
  invokeResult(async () => {
    return {
      alwaysOnTop: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop())
    };
  }, "WINDOW_STATE_FAILED")
);

ipcMain.handle(
  "window:set-always-on-top",
  invokeResult(async (_event, nextValue) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw appError("WINDOW_UNAVAILABLE", "Main window is not available.");
    }
    const next = Boolean(nextValue);
    mainWindow.setAlwaysOnTop(next, "normal");
    return { alwaysOnTop: mainWindow.isAlwaysOnTop() };
  }, "WINDOW_TOPMOST_FAILED")
);

ipcMain.handle(
  "window:minimize",
  invokeResult(async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw appError("WINDOW_UNAVAILABLE", "Main window is not available.");
    }
    mainWindow.minimize();
    return { ok: true };
  }, "WINDOW_MINIMIZE_FAILED")
);

ipcMain.handle(
  "window:close",
  invokeResult(async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw appError("WINDOW_UNAVAILABLE", "Main window is not available.");
    }
    // Force-destroy to avoid renderer unload delays when user clicks the custom "X" button.
    mainWindow.destroy();
    return { ok: true };
  }, "WINDOW_CLOSE_FAILED")
);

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

ipcMain.handle("dialog:pick-bmp", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: [
      { name: "BMP Image", extensions: ["bmp"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle("dialog:pick-directory", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle(
  "silk:save-temp-bmp",
  invokeResult(async (_event, payload = {}) => {
    const bytes = payload && Array.isArray(payload.bytes) ? payload.bytes : null;
    const asBuffer = toBmpBufferFromRendererBytes(bytes);

    const dir = path.join(getBridgeDir(), "renderer_bmp");
    fs.mkdirSync(dir, { recursive: true });
    const fileName = `silk_${Date.now()}_${Math.random().toString(16).slice(2, 10)}.bmp`;
    const filePath = path.join(dir, fileName);
    fs.writeFileSync(filePath, asBuffer);
    return { path: filePath };
  }, "SAVE_TEMP_SILK_BMP_FAILED")
);

ipcMain.handle(
  "allegro:diagnose",
  invokeResult(async () => {
    sendLog(`[build] ${APP_BUILD_ID}`);
    return await diagnoseEnvironment();
  }, "DIAGNOSE_FAILED")
);

ipcMain.handle(
  "allegro:bridge-status",
  invokeResult(async () => {
    return await getBridgeStatus();
  }, "BRIDGE_STATUS_FAILED")
);

ipcMain.handle(
  "capture:bridge-status",
  invokeResult(async () => {
    return await getCaptureBridgeStatus();
  }, "CAPTURE_BRIDGE_STATUS_FAILED")
);

ipcMain.handle(
  "capture:ping",
  invokeResult(async () => {
    return await runViaCaptureBridge({
      command: "ping",
      params: {}
    });
  }, "CAPTURE_PING_FAILED")
);

ipcMain.handle(
  "capture:get-bom-data",
  invokeResult(async (_event, payload = {}) => {
    const bridgeResult = await runViaCaptureBridge({
      command: "getBomData",
      params: payload && typeof payload === "object" ? payload : {}
    });
    return bridgeResult && typeof bridgeResult.result === "object"
      ? bridgeResult.result
      : { items: [], totalParts: 0, designName: "", message: "Empty BOM result." };
  }, "CAPTURE_GET_BOM_FAILED")
);

ipcMain.handle(
  "capture:annotate-parts",
  invokeResult(async (_event, payload = {}) => {
    const marker = String(payload?.marker || "dnp").trim().toLowerCase();
    const normalizedMarker = marker === "nc" || marker === "ncc" ? "nc" : "dnp";
    const action = String(payload?.action || "toggle").trim().toLowerCase();
    const normalizedAction = action === "mark" || action === "clear" ? action : "toggle";
    const bridgeResult = await runViaCaptureBridge({
      command: "annotateSelectedParts",
      params: {
        marker: normalizedMarker,
        action: normalizedAction,
        valuePrefix: String(payload?.valuePrefix ?? (normalizedMarker === "nc" ? "NC " : "*")),
        updateValue: payload?.updateValue !== false,
        showDisplayProp: payload?.showDisplayProp !== false,
        greyPart: payload?.greyPart !== false
      }
    }, { timeoutMs: 300000 });
    return bridgeResult && typeof bridgeResult.result === "object"
      ? bridgeResult.result
      : {
          processedCount: 0,
          successCount: 0,
          failedCount: 0,
          markedCount: 0,
          clearedCount: 0,
          failures: [],
          message: "Capture bridge returned an empty annotation result."
        };
  }, "CAPTURE_ANNOTATE_PARTS_FAILED")
);

ipcMain.handle(
  "capture:export-bom",
  invokeResult(async (_event, payload = {}) => {
    const params = payload && typeof payload === "object" ? payload : {};
    const outputDir = String(params.outputDir || "").trim();
    if (outputDir && !isExistingDirectory(outputDir)) {
      throw appError("INVALID_OUTPUT_DIR", "Output directory does not exist.", outputDir);
    }
    return await runViaCaptureBridge({
      command: "exportBom",
      params
    }, { timeoutMs: 120000 });
  }, "CAPTURE_EXPORT_BOM_FAILED")
);

ipcMain.handle(
  "capture:reannotate",
  invokeResult(async (_event, payload = {}) => {
    const items = Array.isArray(payload?.items) ? payload.items : [];
    if (!items.length) {
      throw appError("REANNOTATE_EMPTY", "No items to reannotate.");
    }
    return await runViaCaptureBridge({
      command: "reannotate",
      params: { items }
    }, { timeoutMs: 300000 });
  }, "CAPTURE_REANNOTATE_FAILED")
);

ipcMain.handle(
  "capture:preview-offpage",
  invokeResult(async (_event, payload = {}) => {
    const mode = String(payload?.mode || "batch").trim().toLowerCase();
    const scope = String(payload?.scope || "selection").trim().toLowerCase();
    const connectorSide = String(payload?.connectorSide || "right").trim().toLowerCase();
    const normalizedMode = mode === "smart" ? "smart" : "batch";
    const normalizedScope = normalizedMode === "batch" ? "selection" : scope === "page" ? "page" : "selection";
    const normalizedSide = connectorSide === "left" ? "left" : "right";

    const bridgeResult = await runViaCaptureBridge({
      command: "previewOffpage",
      params: {
        mode: normalizedMode,
        scope: normalizedScope,
        connectorSide: normalizedSide
      }
    }, { timeoutMs: 120000 });

    return bridgeResult && typeof bridgeResult.result === "object"
      ? bridgeResult.result
      : {
          designName: "",
          activePageName: "",
          mode: normalizedMode,
          scope: normalizedScope,
          totalCandidates: 0,
          totalPlacements: 0,
          skippedCount: 0,
          items: [],
          message: "Capture bridge returned an empty off-page preview result."
        };
  }, "CAPTURE_PREVIEW_OFFPAGE_FAILED")
);

ipcMain.handle(
  "capture:apply-offpage",
  invokeResult(async (_event, payload = {}) => {
    const mode = String(payload?.mode || "batch").trim().toLowerCase();
    const scope = String(payload?.scope || "selection").trim().toLowerCase();
    const connectorSide = String(payload?.connectorSide || "right").trim().toLowerCase();
    const selectedItems = Array.isArray(payload?.selectedItems)
      ? payload.selectedItems
          .map((item) => ({
            netName: String(item?.netName || "").trim(),
            pageName: String(item?.pageName || "").trim()
          }))
          .filter((item) => item.netName && item.pageName)
      : [];
    const normalizedMode = mode === "smart" ? "smart" : "batch";
    const normalizedScope = normalizedMode === "batch" ? "selection" : scope === "page" ? "page" : "selection";
    const normalizedSide = connectorSide === "left" ? "left" : "right";

    const bridgeResult = await runViaCaptureBridge({
      command: "applyOffpage",
      params: {
        mode: normalizedMode,
        scope: normalizedScope,
        connectorSide: normalizedSide,
        selectedItems
      }
    }, { timeoutMs: 300000 });

    return bridgeResult && typeof bridgeResult.result === "object"
      ? bridgeResult.result
      : {
          designName: "",
          activePageName: "",
          mode: normalizedMode,
          scope: normalizedScope,
          placedCount: 0,
          skippedCount: 0,
          failedCount: 0,
          failures: [],
          items: [],
          message: "Capture bridge returned an empty off-page apply result."
        };
  }, "CAPTURE_APPLY_OFFPAGE_FAILED")
);

// ── Component Library ──

ipcMain.handle(
  "component-library:download-file",
  invokeResult(async (_event, payload = {}) => {
    const serverUrl = String(payload.serverUrl || "").trim();
    const fileId = Number(payload.fileId);
    const componentId = Number(payload.componentId);
    const partNumber = String(payload.partNumber || "").trim();
    if (!serverUrl) throw appError("COMPLIB_NO_SERVER", "Component library server URL is not configured.");
    if (!fileId) throw appError("COMPLIB_NO_FILE_ID", "File ID is required.");
    if (!componentId) throw appError("COMPLIB_NO_COMPONENT_ID", "Component ID is required.");
    return await componentCache.ensureCached(serverUrl, fileId, componentId, partNumber + ".olb");
  }, "COMPLIB_DOWNLOAD_FAILED")
);

ipcMain.handle(
  "component-library:place-component",
  invokeResult(async (_event, payload = {}) => {
    const serverUrl = String(payload.serverUrl || "").trim();
    const fileId = Number(payload.fileId);
    const componentId = Number(payload.componentId);
    const partNumber = String(payload.partNumber || "").trim();
    if (!serverUrl) throw appError("COMPLIB_NO_SERVER", "Component library server URL is not configured.");
    if (!fileId) throw appError("COMPLIB_NO_FILE_ID", "File ID is required.");
    if (!componentId) throw appError("COMPLIB_NO_COMPONENT_ID", "Component ID is required.");
    if (!partNumber) throw appError("COMPLIB_NO_PART_NUMBER", "Part number is required.");

    // 1. Ensure the .olb file is cached locally
    const { localPath } = await componentCache.ensureCached(serverUrl, fileId, componentId, partNumber + ".olb");

    // 2. Send place command to Capture bridge
    const bridgeResult = await runViaCaptureBridge({
      command: "placeFromLibrary",
      params: {
        olbPath: localPath.replace(/\\/g, "/"),
        partNumber
      }
    }, { timeoutMs: 300000 }); // 5 min – PlaceNew blocks until user clicks to place

    return { ...bridgeResult, localPath };
  }, "COMPLIB_PLACE_FAILED")
);

ipcMain.handle(
  "allegro:install",
  invokeResult(async () => {
    return installBoomFlowForAllegroAndCapture();
  }, "INSTALL_FAILED")
);

ipcMain.handle(
  "allegro:bridge-exec",
  invokeResult(async (_event, payload = {}) => {
    return executeSkillRequest(payload);
  }, "BRIDGE_EXEC_FAILED")
);

ipcMain.handle(
  "allegro:run-skill",
  invokeResult(async (_event, command) => {
    if (!command || typeof command !== "string") {
      throw appError("EMPTY_COMMAND", "Command is empty.");
    }
    return executeSkillRequest({
      target: "command",
      command,
      executionMode: "bridge",
      loadMain: true
    });
  }, "RUN_SKILL_FAILED")
);

ipcMain.handle(
  "allegro:silk-place",
  invokeResult(async (_event, payload = {}) => {
    const mode = String(payload.mode || "bmp").trim().toLowerCase();
    const layerClass = String(payload.layerClass || "BOARD GEOMETRY").trim() || "BOARD GEOMETRY";
    const layerSubclass = String(payload.layerSubclass || "DIMENSION").trim() || "DIMENSION";
    const picSizeMm = toFiniteNumber(payload.picSizeMm, 3);
    const xMm = toFiniteNumber(payload.xMm, 0);
    const yMm = toFiniteNumber(payload.yMm, 0);
    const mirrorFlag = Boolean(payload.mirror);
    const negFlag = Boolean(payload.neg);
    const placeMode = String(payload.placeMode || "pick").trim().toLowerCase() === "xy" ? "xy" : "pick";
    const cleanupBmp = Boolean(payload.cleanupBmp);

    const commonArgs =
      `${toSkillLiteral(layerClass)} ` +
      `${toSkillLiteral(layerSubclass)} ` +
      `${picSizeMm} ` +
      `${negFlag ? "t" : "nil"} ` +
      `${xMm} ${yMm}`;

    let commandExpr;
    if (mode === "bmp") {
      const bmpPath = String(payload.bmpPath || "").trim();
      if (!bmpPath) {
        throw appError("SILK_BMP_EMPTY", "BMP path is empty.");
      }
      if (!isExistingFile(bmpPath)) {
        throw appError("SILK_BMP_NOT_FOUND", "BMP file does not exist.", bmpPath);
      }
      const cleanupArg = cleanupBmp ? toSkillPathLiteral(bmpPath) : "nil";
      commandExpr =
        `boomflow_Silk_PlaceBmp(` +
        `${commonArgs} ${toSkillPathLiteral(bmpPath)} ${toSkillLiteral(placeMode)} ` +
        `${cleanupArg} ${mirrorFlag ? "t" : "nil"})`;
    } else {
      throw appError(
        "SILK_TEXT_RUNTIME_DISABLED",
        "Runtime text-to-BMP in Allegro is disabled to avoid console popup.",
        "Please use the latest Electron UI (renderer JS text conversion) or BMP mode."
      );
    }
    if (placeMode === "pick") {
      sendLog("[session] Pick mode active: waiting for placement in Allegro.");
    }
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "silk",
      bridgeTimeoutMs: placeMode === "pick" ? 300000 : 45000
    });

    if (execResult && execResult.via === "bridge") {
      const statusText = String(execResult.status || "").toUpperCase();
      if (statusText.includes("CANCEL")) {
        throw appError("SILK_PLACE_CANCELLED", "Silk placement was cancelled.");
      }
      if (
        statusText.includes("NIL") ||
        statusText.includes("NO_PENDING") ||
        statusText.includes("FAILED")
      ) {
        throw appError("SILK_PLACE_RESULT_INVALID", "Silk placement failed in Allegro.", statusText);
      }
    }

    return execResult;
  }, "SILK_PLACE_FAILED")
);

ipcMain.handle(
  "allegro:auto-via",
  invokeResult(async (_event, payload = {}) => {
    const netName = String(payload.netName || "GND").trim() || "GND";
    const viaType = String(payload.viaType || "").trim();
    const spacingMils = toFiniteNumber(payload.spacingMils, 50);
    const gridMils = toFiniteNumber(payload.gridMils, 100);
    const layers = String(payload.layers || "").trim();

    if (spacingMils <= 0) {
      throw appError("AUTO_VIA_SPACING_INVALID", "Via spacing must be greater than 0.");
    }
    if (gridMils <= 0) {
      throw appError("AUTO_VIA_GRID_INVALID", "Grid size must be greater than 0.");
    }

    sendLog(
      `[autovia] Running auto via (net=${netName}, via=${viaType || "default"}, spacing=${spacingMils}mil, grid=${gridMils}mil${layers ? `, layers=${layers}` : ""}).`
    );
    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_AutoVia_Run",
      params: [netName, viaType, spacingMils, gridMils, layers],
      executionMode: "bridge",
      toolFile: "auto_via",
      bridgeTimeoutMs: 120000
    });

    if (
      execResult &&
      Object.prototype.hasOwnProperty.call(execResult, "result") &&
      isSkillNilLike(execResult.result)
    ) {
      throw appError("AUTO_VIA_RESULT_INVALID", "Auto via execution failed in Allegro.");
    }
    const autoViaResultText = normalizeSkillResultText(execResult?.result);
    if (autoViaResultText.toUpperCase().startsWith("AUTO_VIA_FAILED:")) {
      throw appError(
        "AUTO_VIA_RESULT_INVALID",
        "Auto via execution failed in Allegro.",
        autoViaResultText.slice("AUTO_VIA_FAILED:".length).trim()
      );
    }

    return execResult;
  }, "AUTO_VIA_FAILED")
);

ipcMain.handle(
  "allegro:quick-grids",
  invokeResult(async (_event, payload = {}) => {
    const gridValue = toFiniteNumber(payload.gridValue, 0);
    const unitRaw = String(payload.unit || "mil").trim().toLowerCase();
    const unit = unitRaw === "mm" ? "mm" : "mil";

    if (gridValue <= 0) {
      throw appError("QUICK_GRIDS_VALUE_INVALID", "Grid value must be greater than 0.");
    }

    sendLog(`[quickgrids] Setting grid to ${gridValue} ${unit}.`);
    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_QuickGrids_SetGrid",
      params: [gridValue, unit],
      executionMode: "bridge",
      toolFile: "quick_grids",
      bridgeTimeoutMs: 30000
    });

    if (
      execResult &&
      Object.prototype.hasOwnProperty.call(execResult, "result") &&
      isSkillNilLike(execResult.result)
    ) {
      throw appError("QUICK_GRIDS_RESULT_INVALID", "Quick grids execution failed in Allegro.");
    }
    const quickGridsResultText = normalizeSkillResultText(execResult?.result);
    if (quickGridsResultText.toUpperCase().startsWith("QUICK_GRIDS_FAILED:")) {
      throw appError(
        "QUICK_GRIDS_RESULT_INVALID",
        "Quick grids execution failed in Allegro.",
        quickGridsResultText.slice("QUICK_GRIDS_FAILED:".length).trim()
      );
    }

    return execResult;
  }, "QUICK_GRIDS_FAILED")
);

ipcMain.handle(
  "allegro:quick-export",
  invokeResult(async (_event, payload = {}) => {
    const outlineRaw = String(payload.outlineClass || "OUTLINE").trim().toUpperCase();
    const outlineClass = outlineRaw === "DESIGN_OUTLINE" ? "DESIGN_OUTLINE" : "OUTLINE";
    const lineWidth = toFiniteNumber(payload.lineWidth, 6);
    const steps = payload.steps && typeof payload.steps === "object" ? payload.steps : {};
    const doDrill = steps.drill !== false;
    const doSetGerber = steps.setGerber !== false;
    const doGerber = steps.gerber !== false;
    const doAsm = steps.asm !== false;
    const doSmt = steps.smt !== false;
    const doPdf = steps.pdf !== false;
    const doDxf = steps.dxf !== false;
    const doIpc = steps.ipc !== false;

    if (!(doDrill || doSetGerber || doGerber || doAsm || doSmt || doPdf || doDxf || doIpc)) {
      throw appError("QUICK_EXPORT_NO_STEPS", "No export steps selected.");
    }
    if (!(lineWidth > 0)) {
      throw appError("QUICK_EXPORT_VALUE_INVALID", "Line width must be greater than 0.");
    }

    sendLog(`[quickexport] Exporting outputs (outline=${outlineClass}, width=${lineWidth}mil).`);
    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_QuickExport_Run",
      params: [outlineClass, lineWidth, doDrill, doSetGerber, doGerber, doAsm, doSmt, doPdf, doDxf, doIpc],
      executionMode: "bridge",
      toolFile: "quick_export",
      bridgeTimeoutMs: 600000
    });

    if (
      execResult &&
      Object.prototype.hasOwnProperty.call(execResult, "result") &&
      isSkillNilLike(execResult.result)
    ) {
      throw appError("QUICK_EXPORT_RESULT_INVALID", "Quick export execution failed in Allegro.");
    }
    const quickExportResultText = normalizeSkillResultText(execResult?.result);
    if (quickExportResultText.toUpperCase().startsWith("QUICK_EXPORT_FAILED:")) {
      throw appError(
        "QUICK_EXPORT_RESULT_INVALID",
        "Quick export execution failed in Allegro.",
        quickExportResultText.slice("QUICK_EXPORT_FAILED:".length).trim()
      );
    }

    return execResult;
  }, "QUICK_EXPORT_FAILED")
);

ipcMain.handle(
  "allegro:add-dyn-shape",
  invokeResult(async (_event, payload = {}) => {
    const netName = String(payload.netName || "GND").trim() || "GND";
    const layer = String(payload.layer || "TOP").trim() || "TOP";
    const thermalReliefWidth = toFiniteNumber(payload.thermalReliefWidth, 10);
    const fillType = String(payload.fillType || "SOLID").trim();
    const shapeType = String(payload.shapeType || "RECTANGLE").trim();
    const voidSpacingMils = toFiniteNumber(payload.voidSpacingMils, 10);
    const thermalReliefGap = toFiniteNumber(payload.thermalReliefGap, 10);
    const priority = toFiniteNumber(payload.priority, 1);
    const createKeepout = payload.createKeepout === undefined ? true : Boolean(payload.createKeepout);

    if (thermalReliefWidth <= 0) {
      throw appError(
        "DYN_SHAPE_THERMAL_WIDTH_INVALID",
        "Thermal relief width must be greater than 0."
      );
    }
    if (voidSpacingMils < 0) {
      throw appError("DYN_SHAPE_VOID_SPACING_INVALID", "Void spacing must be non-negative.");
    }

    sendLog(
      `[dynshape] Running dynamic shape (net=${netName}, layer=${layer}, thermal=${thermalReliefWidth}mil).`
    );
    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_AddDynShape_Run",
      params: [
        netName,
        layer,
        thermalReliefWidth,
        fillType,
        shapeType,
        voidSpacingMils,
        thermalReliefGap,
        priority,
        createKeepout
      ],
      executionMode: "bridge",
      toolFile: "add_dyn_shape",
      bridgeTimeoutMs: 90000
    });

    if (
      execResult &&
      Object.prototype.hasOwnProperty.call(execResult, "result") &&
      isSkillNilLike(execResult.result)
    ) {
      throw appError("ADD_DYN_SHAPE_RESULT_INVALID", "Dynamic shape creation failed in Allegro.");
    }

    return execResult;
  }, "ADD_DYN_SHAPE_FAILED")
);

ipcMain.handle(
  "allegro:create-pad",
  invokeResult(async (_event, payload = {}) => {
    const padType = normalizeKeyword(payload.padType, "smd");
    const padShape = normalizeKeyword(payload.padShape, "rectangle");
    const holeShape = normalizeKeyword(payload.holeShape, "circle");
    const unit = normalizeKeyword(payload.unit, "mil");
    const padName = String(payload.padName || "").trim();
    const width = toFiniteNumber(payload.width, 100);
    const height = toFiniteNumber(payload.height, 80);
    const holeDiameter1 = toFiniteNumber(payload.holeDiameter1, 40);
    const holeDiameter2 = toFiniteNumber(payload.holeDiameter2, 60);
    const soldermaskExpansion = toFiniteNumber(payload.soldermaskExpansion, 4);
    const outputDir = normalizeWindowsPath(payload.outputDir);
    const outputDirSkill = toSkillPath(outputDir);
    const isPadNameValid = !padName || /^[^\\/:*?"<>|]+$/.test(padName);

    if (!["smd", "hole", "via"].includes(padType)) {
      throw appError("CREATE_PAD_TYPE_INVALID", "Pad type is invalid.", `Received: ${padType}`);
    }
    if (!["mil", "mm"].includes(unit)) {
      throw appError("CREATE_PAD_UNIT_INVALID", "Unit is invalid.", `Received: ${unit}`);
    }
    if (width <= 0 || height <= 0) {
      throw appError("CREATE_PAD_SIZE_INVALID", "Pad width and height must be greater than 0.");
    }
    if ((padType === "hole" || padType === "via") && holeDiameter1 <= 0) {
      throw appError("CREATE_PAD_HOLE_INVALID", "Hole diameter must be greater than 0.");
    }
    if (!isPadNameValid) {
      throw appError(
        "CREATE_PAD_NAME_INVALID",
        "Pad name contains invalid characters.",
        `Received: ${padName}`
      );
    }
    if (!outputDir) {
      throw appError("CREATE_PAD_OUTPUT_DIR_EMPTY", "Output directory is empty.");
    }
    if (!isExistingDirectory(outputDir)) {
      throw appError("CREATE_PAD_OUTPUT_DIR_NOT_FOUND", "Output directory does not exist.", outputDir);
    }

    const expectedPadFilePath = padName
      ? normalizeWindowsPath(path.join(outputDir, `${padName}.pad`))
      : "";
    if (expectedPadFilePath && isExistingFile(expectedPadFilePath)) {
      sendLog(`[createpad] Pad file already exists: ${expectedPadFilePath}`);
      return {
        ok: true,
        via: "local",
        status: "EXISTS",
        result: expectedPadFilePath,
        filePath: expectedPadFilePath,
        alreadyExists: true
      };
    }

    sendLog(
      `[createpad] Creating pad "${padName || "(auto)"}" (${padType}/${padShape}) in ${outputDir}.`
    );
    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_CreatePad",
      params: [
        padType,
        padShape,
        holeShape,
        padName,
        unit,
        width,
        height,
        holeDiameter1,
        holeDiameter2,
        soldermaskExpansion,
        outputDirSkill
      ],
      executionMode: "bridge",
      toolFile: "create_pad",
      bridgeTimeoutMs: 90000
    });

    const rawResultPath =
      execResult && Object.prototype.hasOwnProperty.call(execResult, "result")
        ? execResult.result
        : "";
    const normalizedResultText = normalizeSkillResultText(rawResultPath);
    const isExistingResult = normalizedResultText.toUpperCase().startsWith("EXISTS:");
    const resultPathText = isExistingResult
      ? normalizedResultText.slice("EXISTS:".length).trim()
      : normalizedResultText;
    const createdPath = normalizeSkillResultPath(resultPathText);
    if (isSkillNilLike(normalizedResultText) || isSkillNilLike(createdPath)) {
      throw appError(
        "CREATE_PAD_RESULT_EMPTY",
        "Pad creation did not return a generated file path."
      );
    }
    if (isExistingResult) {
      sendLog(`[createpad] Pad file already exists: ${createdPath}`);
      return { ...execResult, filePath: createdPath, alreadyExists: true };
    }
    if (!isExistingFile(createdPath)) {
      if (expectedPadFilePath && isExistingFile(expectedPadFilePath)) {
        sendLog(`[createpad] Pad file already exists: ${expectedPadFilePath}`);
        return { ...execResult, filePath: expectedPadFilePath, alreadyExists: true };
      }
      throw appError(
        "CREATE_PAD_FILE_MISSING",
        "Pad file was not found after creation.",
        `resolved=${createdPath}; normalized=${normalizedResultText}; raw=${String(rawResultPath)}`
      );
    }

    sendLog(`[createpad] Pad saved: ${createdPath}`);
    return { ...execResult, filePath: createdPath };
  }, "CREATE_PAD_FAILED")
);

ipcMain.handle(
  "allegro:create-footprint",
  invokeResult(async (_event, payload = {}) => {
    const {
      packageType,
      pinArrangement,
      partName,
      outputDir,
      bodyLengthMm,
      bodyWidthMm,
      padLengthMm,
      padWidthMm,
      pitchMm,
      padSpacingMm,
      pinCount,
      soldermaskExpansionMm,
      hasExposedPad,
      exposedPadLengthMm,
      exposedPadWidthMm,
      pins
    } = payload;

    if (!partName) throw appError("INVALID_PARAM", "Part name is required.");
    if (!outputDir) throw appError("INVALID_PARAM", "Output directory is required.");
    if (!packageType) throw appError("INVALID_PARAM", "Package type is required.");

    const outputDirSkill = outputDir.replace(/\\/g, "/");
    const pinsJson = JSON.stringify(pins || []);

    // Resolve Cadence tools/bin directory from allegroExe setting
    const settings = readSettings();
    let toolsBinDir = "";
    if (settings.allegroExe) {
      const exePath = settings.allegroExe.replace(/\\/g, "/");
      // allegroExe is like "C:/Cadence/SPB_17.4/tools/bin/allegro.exe"
      // We need "C:/Cadence/SPB_17.4/tools/bin"
      const lastSlash = exePath.lastIndexOf("/");
      if (lastSlash > 0) {
        toolsBinDir = exePath.substring(0, lastSlash);
      }
    }

    sendLog(
      `[create-footprint] Creating footprint "${partName}" (${packageType}/${pinArrangement || "dual"}) in ${outputDir}. toolsBin=${toolsBinDir}`
    );

    const execResult = await executeSkillRequest({
      target: "command",
      command: "boomflow_CreateFootprint",
      params: [
        packageType,
        pinArrangement || "dual",
        partName,
        outputDirSkill,
        bodyLengthMm || 0,
        bodyWidthMm || 0,
        padLengthMm || 0,
        padWidthMm || 0,
        pitchMm || 0,
        padSpacingMm || 0,
        pinCount || 2,
        soldermaskExpansionMm || 0.05,
        hasExposedPad ? 1 : 0,
        exposedPadLengthMm || 0,
        exposedPadWidthMm || 0,
        pinsJson,
        toolsBinDir
      ],
      executionMode: "bridge",
      toolFile: "create_library",
      bridgeTimeoutMs: 120000
    });

    const resultText = normalizeSkillResultText(execResult?.result);

    const filePath = normalizeSkillResultPath(resultText);
    if (!filePath || !isExistingFile(filePath)) {
      throw appError(
        "CREATE_FOOTPRINT_FILE_MISSING",
        "Footprint file was not created.",
        `resolved=${filePath || "(empty)"}; normalized=${resultText}; raw=${String(execResult?.result || "")}`
      );
    }

    return { ...execResult, filePath };
  }, "CREATE_FOOTPRINT_FAILED")
);

ipcMain.handle(
  "capture:create-symbol",
  invokeResult(async (_event, payload = {}) => {
    const { partName, outputPath, packageType, pins } = payload;

    if (!partName) throw appError("INVALID_PARAM", "Part name is required.");
    if (!outputPath) throw appError("INVALID_PARAM", "Output path is required.");
    if (!Array.isArray(pins) || pins.length === 0)
      throw appError("INVALID_PARAM", "Pin definitions are required.");

    const result = generateEdif({
      partName,
      outputDir: outputPath.replace(/\\/g, "/"),
      packageType: packageType || "",
      pins,
    });

    return {
      ok: true,
      filePath: result.edfPath,
      message: "EDIF file generated. Import in Capture: File \u2192 Import \u2192 EDIF",
    };
  }, "CREATE_SYMBOL_FAILED")
);

ipcMain.handle(
  "allegro:get-symbol-list",
  invokeResult(async () => {
    const commandExpr = `boomflow_GetSymbolList()`;

    sendLog("[symbols] Getting symbol list...");
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "export_symbol",
      bridgeTimeoutMs: 120000
    });

    if (execResult && execResult.result) {
      try {
        let parsed = JSON.parse(execResult.result);
        if (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
        }
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, "GET_SYMBOL_LIST_FAILED")
);

ipcMain.handle(
  "allegro:export-symbols",
  invokeResult(async (_event, payload = {}) => {
    const symbols = Array.isArray(payload.symbols) ? payload.symbols : [];
    const outputDir = String(payload.outputDir || "").trim();

    if (!symbols.length) {
      throw appError("EXPORT_SYMBOLS_EMPTY", "No symbols selected.");
    }
    if (!outputDir) {
      throw appError("EXPORT_SYMBOLS_DIR_EMPTY", "Output directory is empty.");
    }

    const symbolsJson = JSON.stringify(symbols);
    const commandExpr =
      `boomflow_ExportSymbols(` +
      `${toSkillLiteral(symbolsJson)} ` +
      `${toSkillPathLiteral(outputDir)})`;

    sendLog(`[export] Exporting ${symbols.length} symbol(s)...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "export_symbol",
      bridgeTimeoutMs: 120000
    });

    return execResult;
  }, "EXPORT_SYMBOLS_FAILED")
);

ipcMain.handle(
  "allegro:get-packages",
  invokeResult(async () => {
    const commandExpr = `boomflow_GetInstalledPackages()`;

    sendLog("[packages] Getting package list...");
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "package_manager",
      bridgeTimeoutMs: 30000
    });

    if (execResult && execResult.result) {
      try {
        let parsed = JSON.parse(execResult.result);
        if (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
        }
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }, "GET_PACKAGES_FAILED")
);

ipcMain.handle(
  "allegro:install-package",
  invokeResult(async (_event, payload = {}) => {
    const packageId = String(payload.packageId || "").trim();
    if (!packageId) {
      throw appError("INSTALL_PACKAGE_ID_EMPTY", "Package ID is empty.");
    }

    const commandExpr = `boomflow_InstallPackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Installing package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "package_manager",
      bridgeTimeoutMs: 120000
    });

    return execResult;
  }, "INSTALL_PACKAGE_FAILED")
);

ipcMain.handle(
  "allegro:uninstall-package",
  invokeResult(async (_event, payload = {}) => {
    const packageId = String(payload.packageId || "").trim();
    if (!packageId) {
      throw appError("UNINSTALL_PACKAGE_ID_EMPTY", "Package ID is empty.");
    }

    const commandExpr = `boomflow_UninstallPackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Uninstalling package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "package_manager",
      bridgeTimeoutMs: 60000
    });

    return execResult;
  }, "UNINSTALL_PACKAGE_FAILED")
);

ipcMain.handle(
  "allegro:update-package",
  invokeResult(async (_event, payload = {}) => {
    const packageId = String(payload.packageId || "").trim();
    if (!packageId) {
      throw appError("UPDATE_PACKAGE_ID_EMPTY", "Package ID is empty.");
    }

    const commandExpr = `boomflow_UpdatePackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Updating package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      toolFile: "package_manager",
      bridgeTimeoutMs: 120000
    });

    return execResult;
  }, "UPDATE_PACKAGE_FAILED")
);

// ── Multi-source external search (Ultra Librarian + SnapEDA + LCSC + SamacSys) ──

const { searchUltraLibrarian } = require("./ultralibrarian-client.cjs");
const { searchSnapEDA } = require("./snapeda-client.cjs");
const { searchSzlcsc } = require("./szlcsc-client.cjs");
const { searchComponentSearchEngine } = require("./componentsearchengine-client.cjs");

ipcMain.handle(
  "library-creator:search-external",
  invokeResult(async (_event, payload = {}) => {
    const { query, sources, limit } = payload;
    if (!query || typeof query !== "string" || query.trim().length === 0) {
      throw appError("INVALID_PARAM", "Search query is required.");
    }

    const q = query.trim();
    const maxResults = limit || 10;
    const selectedSources = Array.isArray(sources) ? sources : ["ultralibrarian", "snapeda", "szlcsc", "componentsearchengine"];

    const promises = [];
    if (selectedSources.includes("ultralibrarian")) {
      promises.push(
        searchUltraLibrarian(q, maxResults)
          .then(r => ({ source: "ultralibrarian", ...r }))
          .catch(err => ({ source: "ultralibrarian", hits: 0, results: [], error: err.message }))
      );
    }
    if (selectedSources.includes("snapeda")) {
      promises.push(
        searchSnapEDA(q, maxResults)
          .then(r => ({ source: "snapeda", ...r }))
          .catch(err => ({ source: "snapeda", hits: 0, results: [], error: err.message }))
      );
    }
    if (selectedSources.includes("szlcsc")) {
      promises.push(
        searchSzlcsc(q, maxResults)
          .then(r => ({ source: "szlcsc", ...r }))
          .catch(err => ({ source: "szlcsc", hits: 0, results: [], error: err.message }))
      );
    }
    if (selectedSources.includes("componentsearchengine")) {
      promises.push(
        searchComponentSearchEngine(q, maxResults)
          .then(r => ({ source: "componentsearchengine", ...r }))
          .catch(err => ({ source: "componentsearchengine", hits: 0, results: [], error: err.message }))
      );
    }

    const responses = await Promise.all(promises);

    // Merge results from all sources
    const allResults = [];
    for (const resp of responses) {
      for (const item of (resp.results || [])) {
        allResults.push({ ...item, source: resp.source });
      }
    }

    return {
      hits: allResults.length,
      results: allResults.slice(0, maxResults * 2),
      sources: responses.map(r => ({ source: r.source, hits: r.hits, error: r.error }))
    };
  }, "EXTERNAL_SEARCH_FAILED")
);

const { recognizeFromImage } = require("./ai-recognizer.cjs");

ipcMain.handle(
  "library-creator:ai-recognize",
  invokeResult(async (_event, payload = {}) => {
    const { images, imageBase64, mimeType } = payload;
    // Support both new (images array) and old (single imageBase64) format
    if (!images && !imageBase64) {
      throw appError("INVALID_PARAM", "Image data is required.");
    }

    const settings = readSettings();
    const provider = settings.aiProvider || "claude";
    const apiKey = settings.aiApiKey;
    const model = settings.aiModel || undefined;
    const baseUrl = settings.aiBaseUrl || undefined;

    if (!apiKey) {
      throw appError("AI_NOT_CONFIGURED", "AI API key is not configured. Go to Settings to add your API key.");
    }

    return await recognizeFromImage({
      provider,
      apiKey,
      baseUrl,
      images,
      imageBase64,
      mimeType: mimeType || "image/png",
      model,
    });
  }, "AI_RECOGNITION_FAILED")
);

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  componentCache.init(app.getPath("userData"));

  resourceController = initResourceUpdater({
    log: (line) => sendLog(line),
    onStatusChange: (status) => sendResourceUpdateStatus(status),
    resolvePackagedFilePath: resolvePackagedResourceFilePath,
    appVersion: app.getVersion(),
    ...resolveResourceOtaOptions()
  });
  await resourceController.prepare();

  createWindow();

  resourceController
    .start()
    .catch((error) => sendLog(`[resource-update][error] ${error && error.message ? error.message : String(error)}`));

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


