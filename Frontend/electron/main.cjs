const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const crypto = require("crypto");
const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { fileURLToPath } = require("url");
const { initResourceUpdater } = require("./resource-updater.cjs");
const { toBoolean, toFiniteNumber: sharedToFiniteNumber } = require("./utils.cjs");

const SETTINGS_FILE = "settings.json";
const APP_BUILD_ID = `${app.isPackaged ? "v" : "dev-"}${app.getVersion()}`;
const PROCESS_QUERY_TIMEOUT_MS = 2500;
const ALLEGRO_PROCESS_CACHE_TTL_MS = 3000;
const DEFAULT_ALLEGRO_BRIDGE_TCP_PORT = 8330;
const DEFAULT_CAPTURE_BRIDGE_TCP_PORT = 8331;
const BRIDGE_PROBE_TIMEOUT_MS = 1200;
const ALLEGRO_BRIDGE_SIGNATURE = "boomskill-allegro-bridge";
const CAPTURE_BRIDGE_SIGNATURE = "boomskill-capture-bridge";
const MAX_TEMP_BMP_BYTES = 20 * 1024 * 1024;
const PS_STDOUT_MAX_BYTES = 1048576;       // 1 MB — runPowershellScript stdout 截断阈值
const PROCESS_LIST_STDOUT_MAX = 131072;    // 128 KB
const PROCESS_LIST_STDERR_MAX = 32768;     // 32 KB
const FONT_ENUM_STDOUT_MAX = 1048576;      // 1 MB
const FONT_ENUM_STDERR_MAX = 65536;        // 64 KB
const DEV_SERVER_PORT = "5173";
const ALLEGRO_BRIDGE_TCP_PORT = toBridgeTcpPort(
  process.env.BOOMSKILL_TCP_PORT,
  DEFAULT_ALLEGRO_BRIDGE_TCP_PORT
);
const CAPTURE_BRIDGE_TCP_PORT = toBridgeTcpPort(
  process.env.BOOMSKILL_CAPTURE_TCP_PORT,
  DEFAULT_CAPTURE_BRIDGE_TCP_PORT
);
let mainWindow = null;
let resourceController = null;
let allegroProcessStateCache = {
  imageName: "",
  value: false,
  expiresAt: 0
};
let captureProcessStateCache = {
  imageName: "",
  value: false,
  expiresAt: 0
};

function getPackagedBoomSkillRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "boomskill");
  }
  return path.resolve(__dirname, "..", "..");
}

function getActiveResourceRoot() {
  if (!resourceController || typeof resourceController.getActiveRoot !== "function") {
    return "";
  }
  return String(resourceController.getActiveRoot() || "").trim();
}

function getBoomSkillRoot() {
  const activeRoot = getActiveResourceRoot();
  if (activeRoot) {
    const codeRoot = path.join(activeRoot, "Code");
    if (isExistingDirectory(codeRoot)) {
      return activeRoot;
    }
  }
  return getPackagedBoomSkillRoot();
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

function getBoomSkillMainPath() {
  return path.join(getBoomSkillRoot(), "Code", "allegro", "boomskill_bridge.il");
}

function getBoomSkillCaptureBridgePath() {
  return path.join(getBoomSkillRoot(), "Code", "capture", "capture_bridge.tcl");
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
  if (normalized.startsWith("Code/")) {
    return path.join(getPackagedBoomSkillRoot(), ...normalized.split("/"));
  }
  return "";
}

function defaultSettings() {
  return {
    allegroExe: "",
    captureExe: ""
  };
}

function normalizeSettings(input) {
  return {
    ...defaultSettings(),
    allegroExe: String(input && input.allegroExe ? input.allegroExe : "").trim(),
    captureExe: String(input && input.captureExe ? input.captureExe : "").trim()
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

function toSkillLiteral(value) {
  const normalized = String(value ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/"/g, '\\"');
  return `"${normalized}"`;
}

function toSkillPathLiteral(inputPath) {
  return toSkillLiteral(toSkillPath(inputPath));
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

function normalizeWindowsPath(inputPath) {
  const raw = String(inputPath || "").trim();
  if (!raw) {
    return "";
  }
  try {
    return path.normalize(raw);
  } catch {
    return raw;
  }
}

function tryReadDirectoryNames(baseDir) {
  try {
    return fs
      .readdirSync(baseDir, { withFileTypes: true })
      .filter((entry) => entry && entry.isDirectory && entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function toVersionScoreFromPath(targetPath) {
  const normalized = String(targetPath || "");
  const match = normalized.match(/SPB[_-]?(\d+)(?:\.(\d+))?/i);
  if (!match) {
    return 0;
  }
  const major = toFiniteNumber(match[1], 0);
  const minor = toFiniteNumber(match[2], 0);
  return major * 100 + minor;
}

function compareCandidatePaths(leftPath, rightPath) {
  const left = normalizeWindowsPath(leftPath);
  const right = normalizeWindowsPath(rightPath);
  const scoreDiff = toVersionScoreFromPath(right) - toVersionScoreFromPath(left);
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  return left.localeCompare(right);
}

function toSkillValueLiteral(value) {
  if (value === null || value === undefined) {
    return "nil";
  }
  if (typeof value === "boolean") {
    return value ? "t" : "nil";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "nil";
    }
    return `${value}`;
  }
  if (typeof value === "string") {
    return toSkillLiteral(value);
  }
  if (Array.isArray(value)) {
    if (!value.length) {
      return "nil";
    }
    const items = value.map((item) => toSkillValueLiteral(item)).join(" ");
    return `list(${items})`;
  }
  return toSkillLiteral(JSON.stringify(value));
}

function buildSkillCallExpression(commandName, params = []) {
  const normalizedName = String(commandName || "").trim();
  if (!normalizedName) {
    return "";
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalizedName)) {
    return "";
  }
  const normalizedParams = Array.isArray(params) ? params : [];
  if (!normalizedParams.length) {
    return `${normalizedName}()`;
  }
  const args = normalizedParams.map((item) => toSkillValueLiteral(item)).join(" ");
  return `${normalizedName}(${args})`;
}

function normalizeKeyword(value, fallback = "") {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized || fallback;
}

function isSkillNilLike(value) {
  if (value === null || value === undefined) {
    return true;
  }
  const normalized = String(value).trim().toLowerCase();
  return !normalized || normalized === "nil" || normalized === "null" || normalized === "false";
}

function normalizeSkillResultText(value) {
  let text = String(value ?? "").trim();
  if (!text) {
    return "";
  }

  if (text.toUpperCase().startsWith("OK:")) {
    text = text.slice(3).trim();
  }

  // Some SKILL string results arrive quoted (for example: "D:/foo/bar.pad"),
  // and path.normalize() can turn that into .\"D:\foo\bar.pad if we don't strip quotes first.
  text = text.replace(/^\\+(?=["'])/, "");
  text = text.replace(/^\.\\(?=["'])/, "");
  text = text.replace(/^\.\/(?=["'])/, "");
  if (
    (text.startsWith('\\"') && text.endsWith('\\"')) ||
    (text.startsWith("\\'") && text.endsWith("\\'"))
  ) {
    text = text.slice(2, -2);
  }
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1);
  }

  return text.trim();
}

function normalizeSkillResultPath(value) {
  const text = normalizeSkillResultText(value);
  if (!text) {
    return "";
  }
  return normalizeWindowsPath(text);
}

async function runPowershellScript(scriptText, { timeoutMs = 8000 } = {}) {
  if (process.platform !== "win32") {
    return "";
  }
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let child = null;

    const finish = (resultText) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(String(resultText || ""));
    };

    try {
      child = spawn(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", scriptText],
        { windowsHide: true }
      );
    } catch (spawnErr) {
      sendLog(`[warn] PowerShell spawn failed: ${spawnErr.message}`);
      finish("");
      return;
    }

    const timer = setTimeout(() => {
      sendLog(`[warn] PowerShell timed out after ${timeoutMs}ms`);
      try {
        child.kill();
      } catch {}
      finish("");
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > PS_STDOUT_MAX_BYTES) {
        stdout = stdout.slice(-PS_STDOUT_MAX_BYTES);
      }
    });

    child.on("error", (err) => {
      sendLog(`[warn] PowerShell process error: ${err.message}`);
      clearTimeout(timer);
      finish("");
    });

    child.on("close", () => {
      clearTimeout(timer);
      finish(stdout.trim());
    });
  });
}

async function queryCadenceInstallRoots({ timeoutMs = 8000 } = {}) {
  if (process.platform !== "win32") {
    return [];
  }
  const psScript = [
    '$ErrorActionPreference = "SilentlyContinue"',
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$OutputEncoding = [Console]::OutputEncoding",
    "$roots = @()",
    '$uninstallRoots = @("HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*")',
    "foreach ($path in $uninstallRoots) {",
    "  Get-ItemProperty -Path $path | ForEach-Object {",
    "    $displayName = [string]$_.DisplayName",
    '    if ($displayName -match "Cadence|OrCAD|Allegro|SPB") {',
    "      $installLocation = [string]$_.InstallLocation",
    "      if ($installLocation) { $roots += $installLocation }",
    "      $displayIcon = [string]$_.DisplayIcon",
    "      if ($displayIcon) {",
    "        $iconDir = Split-Path -Path $displayIcon -Parent",
    "        if ($iconDir) { $roots += $iconDir }",
    "      }",
    "    }",
    "  }",
    "}",
    '$cadenceRoots = @("HKLM:\\SOFTWARE\\Cadence Design Systems", "HKLM:\\SOFTWARE\\WOW6432Node\\Cadence Design Systems")',
    "foreach ($cadenceRoot in $cadenceRoots) {",
    "  if (Test-Path $cadenceRoot) {",
    "    Get-ChildItem -Path $cadenceRoot | ForEach-Object {",
    "      $entry = Get-ItemProperty -Path $_.PSPath",
    '      foreach ($propName in @("ROOT", "Root", "InstallPath", "InstallLocation", "Path", "CDSROOT")) {',
    "        $value = [string]$entry.$propName",
    "        if ($value) { $roots += $value }",
    "      }",
    "    }",
    "  }",
    "}",
    "$roots = $roots | Where-Object { $_ -and $_.Trim() -ne '' } | ForEach-Object { $_.Trim('\" ') } | Sort-Object -Unique",
    "$json = $roots | ConvertTo-Json -Compress",
    "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))"
  ].join("\n");

  const encoded = await runPowershellScript(psScript, { timeoutMs });
  if (!encoded) {
    return [];
  }
  try {
    const jsonText = Buffer.from(encoded, "base64").toString("utf8");
    const parsed = JSON.parse(jsonText.replace(/^\uFEFF/, ""));
    const values = Array.isArray(parsed) ? parsed : [parsed];
    return Array.from(
      new Set(
        values
          .map((item) => normalizeWindowsPath(item))
          .filter(Boolean)
      )
    );
  } catch {
    return [];
  }
}

function collectCommonCadenceRoots() {
  const roots = new Set();
  if (process.platform !== "win32") {
    return [];
  }
  for (const drive of ["C", "D", "E", "F", "G", "H"]) {
    roots.add(`${drive}:\\Cadence`);
    roots.add(`${drive}:\\Cadence\\SPB_17.2`);
    roots.add(`${drive}:\\Cadence\\SPB_17.4`);
    roots.add(`${drive}:\\Cadence\\SPB_24.1`);
  }
  return Array.from(roots).filter((item) => isExistingDirectory(item));
}

function addAllegroExeCandidatesFromRoot(rootPath, targetSet) {
  const normalizedRoot = normalizeWindowsPath(rootPath);
  if (!normalizedRoot) {
    return;
  }

  const addExecutablePath = (candidatePath) => {
    const normalized = normalizeWindowsPath(candidatePath);
    if (!normalized) {
      return;
    }
    if (path.basename(normalized).toLowerCase() !== "allegro.exe") {
      return;
    }
    if (isExistingFile(normalized)) {
      targetSet.add(normalized);
    }
  };

  if (isExistingFile(normalizedRoot)) {
    addExecutablePath(normalizedRoot);
    return;
  }

  if (!isExistingDirectory(normalizedRoot)) {
    return;
  }

  addExecutablePath(path.join(normalizedRoot, "allegro.exe"));
  addExecutablePath(path.join(normalizedRoot, "tools", "bin", "allegro.exe"));

  for (const childName of tryReadDirectoryNames(normalizedRoot)) {
    if (/^SPB[_-]?\d+/i.test(childName)) {
      addExecutablePath(path.join(normalizedRoot, childName, "tools", "bin", "allegro.exe"));
    }
  }
}

async function discoverAllegroExecutables({ preferredPath = "", timeoutMs = 9000 } = {}) {
  const candidateRoots = new Set();
  const candidates = new Set();
  const preferred = normalizeWindowsPath(preferredPath);

  if (preferred) {
    if (isExistingFile(preferred)) {
      candidates.add(preferred);
    }
    candidateRoots.add(preferred);
    candidateRoots.add(path.dirname(preferred));
  }

  for (const root of collectCommonCadenceRoots()) {
    candidateRoots.add(root);
  }

  const registryRoots = await queryCadenceInstallRoots({ timeoutMs });
  for (const root of registryRoots) {
    candidateRoots.add(root);
  }

  for (const root of candidateRoots) {
    addAllegroExeCandidatesFromRoot(root, candidates);
  }

  const orderedCandidates = Array.from(candidates).sort(compareCandidatePaths);
  const bestPath = orderedCandidates.length ? orderedCandidates[0] : "";
  return {
    found: Boolean(bestPath),
    path: bestPath,
    candidates: orderedCandidates
  };
}

function addCaptureExeCandidatesFromRoot(rootPath, targetSet) {
  const normalizedRoot = normalizeWindowsPath(rootPath);
  if (!normalizedRoot) {
    return;
  }

  const addExecutablePath = (candidatePath) => {
    const normalized = normalizeWindowsPath(candidatePath);
    if (!normalized) {
      return;
    }
    if (path.basename(normalized).toLowerCase() !== "capture.exe") {
      return;
    }
    if (isExistingFile(normalized)) {
      targetSet.add(normalized);
    }
  };

  if (isExistingFile(normalizedRoot)) {
    addExecutablePath(normalizedRoot);
    return;
  }

  if (!isExistingDirectory(normalizedRoot)) {
    return;
  }

  addExecutablePath(path.join(normalizedRoot, "capture.exe"));
  addExecutablePath(path.join(normalizedRoot, "tools", "capture", "capture.exe"));
  addExecutablePath(path.join(normalizedRoot, "tools", "bin", "capture.exe"));

  for (const childName of tryReadDirectoryNames(normalizedRoot)) {
    if (/^SPB[_-]?\d+/i.test(childName)) {
      addExecutablePath(path.join(normalizedRoot, childName, "tools", "capture", "capture.exe"));
      addExecutablePath(path.join(normalizedRoot, childName, "tools", "bin", "capture.exe"));
    }
  }
}

async function discoverCaptureExecutables({ preferredPath = "", timeoutMs = 9000 } = {}) {
  const candidateRoots = new Set();
  const candidates = new Set();
  const preferred = normalizeWindowsPath(preferredPath);

  if (preferred) {
    if (isExistingFile(preferred)) {
      candidates.add(preferred);
    }
    candidateRoots.add(preferred);
    candidateRoots.add(path.dirname(preferred));
  }

  for (const root of collectCommonCadenceRoots()) {
    candidateRoots.add(root);
  }

  const registryRoots = await queryCadenceInstallRoots({ timeoutMs });
  for (const root of registryRoots) {
    candidateRoots.add(root);
  }

  for (const root of candidateRoots) {
    addCaptureExeCandidatesFromRoot(root, candidates);
  }

  const orderedCandidates = Array.from(candidates).sort(compareCandidatePaths);
  const bestPath = orderedCandidates.length ? orderedCandidates[0] : "";
  return {
    found: Boolean(bestPath),
    path: bestPath,
    candidates: orderedCandidates
  };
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

function buildBoomSkillLoadLine(boomskillMainPath) {
  const normalizedSkillPath = toSkillPath(boomskillMainPath).replace(/"/g, '\\"');
  return `load("${normalizedSkillPath}")`;
}

function upsertBoomSkillIlinit(ilinitPath, boomskillMainPath) {
  const targetPath = normalizeWindowsPath(ilinitPath);
  if (!targetPath) {
    throw appError("ILINIT_PATH_INVALID", "Target allegro.ilinit path is invalid.");
  }

  const loadLine = buildBoomSkillLoadLine(boomskillMainPath);
  const normalizedTargetLine = normalizeLineForCompare(loadLine);
  const bridgeLoadPattern = /load\s*\([^)\r\n]*boomskill_bridge\.il[^)\r\n]*\)/i;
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

async function installBoomSkillOffline() {
  const boomskillMainPath = getBoomSkillMainPath();
  if (!isExistingFile(boomskillMainPath)) {
    throw appError("SKILL_MAIN_MISSING", "Missing boomskill_bridge.il.", boomskillMainPath);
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
    installResult = upsertBoomSkillIlinit(ilinitPath, boomskillMainPath);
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
    installResult = upsertBoomSkillIlinit(fallbackPath, boomskillMainPath);
  }
  sendLog(`[install] allegro.ilinit: ${installResult.targetPath}`);

  if (installResult.status === "already_configured") {
    sendLog("[install] BoomSkill load entry already configured.");
  } else {
    sendLog(`[install] BoomSkill load entry ${installResult.status}.`);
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
    process.env.BOOMSKILL_RESOURCE_OTA_PLATFORM || `resources-${process.platform || "win32"}`
  ).trim();
}

function resolveResourceOtaArch() {
  return String(process.env.BOOMSKILL_RESOURCE_OTA_ARCH || process.arch || "x64").trim();
}

function resolveResourceOtaChannel() {
  return String(process.env.BOOMSKILL_RESOURCE_OTA_CHANNEL || "stable").trim();
}

function resolveResourceOtaFeedUrl() {
  const explicitFeedUrl = String(process.env.BOOMSKILL_RESOURCE_OTA_FEED_URL || "").trim();
  if (explicitFeedUrl) {
    return explicitFeedUrl.replace(/\/+$/g, "");
  }
  const baseUrl = String(process.env.BOOMSKILL_RESOURCE_OTA_BASE_URL || "").trim();
  if (!baseUrl) {
    return "";
  }
  return `${baseUrl.replace(/\/+$/g, "")}/ota/${resolveResourceOtaChannel()}/${resolveResourceOtaPlatform()}/${resolveResourceOtaArch()}`;
}

function resolveResourceOtaOptions() {
  return {
    feedUrl: resolveResourceOtaFeedUrl(),
    forceDevUpdate: toBoolean(process.env.BOOMSKILL_RESOURCE_OTA_FORCE_DEV_UPDATE, false),
    autoCheckOnStart: toBoolean(process.env.BOOMSKILL_RESOURCE_OTA_AUTO_CHECK_ON_START, true),
    autoDownload: toBoolean(process.env.BOOMSKILL_RESOURCE_OTA_AUTO_DOWNLOAD, true),
    autoApplyOnNextStart: toBoolean(
      process.env.BOOMSKILL_RESOURCE_OTA_AUTO_APPLY_ON_NEXT_START,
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
    "# Auto-generated by BoomSkill.",
    "# Loads capture_bridge.tcl on OrCAD Capture startup via capAutoLoad.",
    "if {![info exists ::BoomSkillCapture::started] || !$::BoomSkillCapture::started} {",
    `  if {[file exists "${normalizedBridgePath}"]} {`,
    `    set rc [catch {source "${normalizedBridgePath}"} err]`,
    "    if {$rc != 0} {",
    "      puts \"BoomSkill Capture Bridge autoload failed: $err\"",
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

  const targetPath = normalizeWindowsPath(path.join(targetDir, "boomskill_autoload.tcl"));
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
  const captureBridgePath = getBoomSkillCaptureBridgePath();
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
    sendLog("[install-capture] BoomSkill Capture autoload entry already configured.");
  } else {
    sendLog(`[install-capture] BoomSkill Capture autoload entry ${installResult.status}.`);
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

async function installBoomSkillForAllegroAndCapture() {
  const allegroResult = await installBoomSkillOffline();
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
  return path.join(os.tmpdir(), "boomskill_bridge");
}

function ensureBridgeDir() {
  fs.mkdirSync(getBridgeDir(), { recursive: true });
}

function toBridgeTcpPort(value, fallbackPort) {
  const parsed = Number.parseInt(String(value || "").trim(), 10);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
    return parsed;
  }
  return fallbackPort;
}

function getBridgeTcpPort() {
  return ALLEGRO_BRIDGE_TCP_PORT;
}

function getCaptureBridgeTcpPort() {
  return CAPTURE_BRIDGE_TCP_PORT;
}

function createBridgeRequestId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

/**
 * 共享 HMAC 密钥 — 与 tcp_bridge_server.js 中的 BRIDGE_HMAC_KEY 保持一致。
 * 用于 Challenge-Response 握手，防止非授权进程连接桥接端口。
 */
const BRIDGE_HMAC_KEY = "boomskill-bridge-hmac-v1-9f3a7c2e8d1b";

function computeBridgeHmac(challenge) {
  return crypto.createHmac("sha256", BRIDGE_HMAC_KEY).update(challenge).digest("hex");
}

function extractBridgeSignature(result) {
  if (result && typeof result === "object") {
    const fromBridge = String(result.bridge || "").trim().toLowerCase();
    if (fromBridge) {
      return fromBridge;
    }
    const fromSignature = String(result.signature || "").trim().toLowerCase();
    if (fromSignature) {
      return fromSignature;
    }
  }
  if (typeof result === "string") {
    return result.trim().toLowerCase();
  }
  return "";
}

/**
 * 向 TCP bridge 发送 JSON 请求，内置 Challenge-Response HMAC 握手。
 *
 * 协议流程：
 *  1. 连接后，server 先发送 {"challenge":"<hex>"}\n
 *  2. 客户端计算 HMAC-SHA256(challenge, BRIDGE_HMAC_KEY)，附加到首条请求中
 *  3. server 验证 HMAC 后正常处理请求并返回响应
 */
function sendJsonLineRequest(port, requestPayload, options = {}) {
  const normalizedPort = Number(port);
  if (!Number.isInteger(normalizedPort) || normalizedPort <= 0 || normalizedPort > 65535) {
    return Promise.reject(
      appError("BRIDGE_PORT_INVALID", "Bridge TCP port is invalid.", String(port))
    );
  }

  const timeoutMs = Math.max(200, toFiniteNumber(options.timeoutMs, 45000));
  const timeoutCode = String(options.timeoutCode || "BRIDGE_TIMEOUT");
  const timeoutMessage = String(options.timeoutMessage || "Bridge request timed out.");
  const connectionCode = String(options.connectionCode || "BRIDGE_CONNECTION_ERROR");
  const connectionMessage = String(options.connectionMessage || "Failed to connect to bridge.");
  const parseCode = String(options.parseCode || "BRIDGE_PARSE_ERROR");
  const parseMessage = String(options.parseMessage || "Failed to parse bridge response.");
  const disconnectedCode = String(options.disconnectedCode || "BRIDGE_DISCONNECTED");
  const disconnectedMessage = String(
    options.disconnectedMessage || "Bridge disconnected unexpectedly."
  );

  return new Promise((resolve, reject) => {
    const client = net.connect(normalizedPort, "127.0.0.1");
    let responseBuffer = "";
    let timer = null;
    let settled = false;
    let authenticated = false; // 是否已完成握手并发送请求

    const finish = (fn) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      client.destroy();
      fn();
    };

    timer = setTimeout(() => {
      finish(() =>
        reject(
          appError(timeoutCode, timeoutMessage, `127.0.0.1:${normalizedPort}`)
        )
      );
    }, timeoutMs);

    client.on("data", (chunk) => {
      responseBuffer += chunk.toString();

      let newlineIndex = responseBuffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = responseBuffer.slice(0, newlineIndex);
        responseBuffer = responseBuffer.slice(newlineIndex + 1);
        newlineIndex = responseBuffer.indexOf("\n");

        if (!String(line || "").trim()) {
          continue;
        }

        try {
          const parsed = JSON.parse(line);

          // 第一条消息：server 发送的 challenge
          if (!authenticated && parsed.challenge) {
            const hmac = computeBridgeHmac(parsed.challenge);
            const payload = Object.assign({}, requestPayload, { hmac });
            client.write(`${JSON.stringify(payload)}\n`);
            authenticated = true;
            continue;
          }

          // 后续消息：实际的业务响应
          finish(() => resolve(parsed));
          return;
        } catch (error) {
          finish(() =>
            reject(
              appError(parseCode, parseMessage, error.message)
            )
          );
          return;
        }
      }
    });

    client.on("error", (error) => {
      finish(() =>
        reject(
          appError(connectionCode, connectionMessage, error.message)
        )
      );
    });

    client.on("end", () => {
      finish(() =>
        reject(
          appError(disconnectedCode, disconnectedMessage, `127.0.0.1:${normalizedPort}`)
        )
      );
    });
  });
}

function isBridgeProbeOfflineCode(code) {
  const normalized = String(code || "").trim().toUpperCase();
  return (
    normalized.endsWith("_CONNECTION_ERROR") ||
    normalized.endsWith("_TIMEOUT") ||
    normalized.endsWith("_DISCONNECTED")
  );
}

function getBridgeProbeErrorDetail(error, fallback = "") {
  const detail = String(error && error.detail ? error.detail : "").trim();
  if (detail) {
    return detail;
  }
  const message = String(error && error.message ? error.message : "").trim();
  if (message) {
    return message;
  }
  return String(fallback || "").trim();
}

async function probeAllegroBridge() {
  const port = getBridgeTcpPort();
  const requestId = createBridgeRequestId();
  try {
    const response = await sendJsonLineRequest(
      port,
      { id: requestId, command: "ping", timeout: BRIDGE_PROBE_TIMEOUT_MS },
      {
        timeoutMs: BRIDGE_PROBE_TIMEOUT_MS,
        timeoutCode: "ALLEGRO_BRIDGE_PROBE_TIMEOUT",
        timeoutMessage: "Allegro bridge probe timed out.",
        connectionCode: "ALLEGRO_BRIDGE_PROBE_CONNECTION_ERROR",
        connectionMessage: "Failed to connect to Allegro bridge port.",
        parseCode: "ALLEGRO_BRIDGE_PROBE_PARSE_ERROR",
        parseMessage: "Failed to parse Allegro bridge probe response.",
        disconnectedCode: "ALLEGRO_BRIDGE_PROBE_DISCONNECTED",
        disconnectedMessage: "Allegro bridge probe disconnected unexpectedly."
      }
    );

    if (!response || response.id !== requestId) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} responded with unexpected probe id.`
      };
    }
    if (response.error) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: String(response.message || response.error || "Unknown Allegro bridge probe error.")
      };
    }

    const signature = extractBridgeSignature(response.result);
    if (signature !== ALLEGRO_BRIDGE_SIGNATURE) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} is reachable but not BoomSkill Allegro bridge (signature=${signature || "empty"}).`
      };
    }

    return { ready: true, reason: "ok", mode: "tcp", detail: "" };
  } catch (error) {
    const code = String(error && error.code ? error.code : "");
    return {
      ready: false,
      reason: isBridgeProbeOfflineCode(code) ? "offline" : "unexpected",
      mode: "unknown",
      detail: getBridgeProbeErrorDetail(error, `127.0.0.1:${port}`)
    };
  }
}

async function probeCaptureBridge() {
  const port = getCaptureBridgeTcpPort();
  const requestId = createBridgeRequestId();
  try {
    const response = await sendJsonLineRequest(
      port,
      { id: requestId, command: "ping", params: {} },
      {
        timeoutMs: BRIDGE_PROBE_TIMEOUT_MS,
        timeoutCode: "CAPTURE_BRIDGE_PROBE_TIMEOUT",
        timeoutMessage: "Capture bridge probe timed out.",
        connectionCode: "CAPTURE_BRIDGE_PROBE_CONNECTION_ERROR",
        connectionMessage: "Failed to connect to Capture bridge port.",
        parseCode: "CAPTURE_BRIDGE_PROBE_PARSE_ERROR",
        parseMessage: "Failed to parse Capture bridge probe response.",
        disconnectedCode: "CAPTURE_BRIDGE_PROBE_DISCONNECTED",
        disconnectedMessage: "Capture bridge probe disconnected unexpectedly."
      }
    );

    if (!response || response.id !== requestId) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} responded with unexpected probe id.`
      };
    }
    if (response.error) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: String(response.message || response.error || "Unknown Capture bridge probe error.")
      };
    }

    const signature = extractBridgeSignature(response.result);
    if (signature !== CAPTURE_BRIDGE_SIGNATURE) {
      return {
        ready: false,
        reason: "unexpected",
        mode: "unknown",
        detail: `127.0.0.1:${port} is reachable but not BoomSkill Capture bridge (signature=${signature || "empty"}).`
      };
    }

    return { ready: true, reason: "ok", mode: "tcp", detail: "" };
  } catch (error) {
    const code = String(error && error.code ? error.code : "");
    return {
      ready: false,
      reason: isBridgeProbeOfflineCode(code) ? "offline" : "unexpected",
      mode: "unknown",
      detail: getBridgeProbeErrorDetail(error, `127.0.0.1:${port}`)
    };
  }
}

async function isBridgeReady() {
  const probe = await probeAllegroBridge();
  return Boolean(probe.ready);
}

async function isCaptureBridgeReady() {
  const probe = await probeCaptureBridge();
  return Boolean(probe.ready);
}

async function getBridgeStatus(settings = readSettings()) {
  const bridgeProbe = await probeAllegroBridge();
  const sessionState = await getAllegroSessionState(settings, bridgeProbe);
  return {
    bridgeReady: Boolean(bridgeProbe.ready),
    allegroRunning: Boolean(sessionState.allegroRunning),
    mode: bridgeProbe.ready ? "tcp" : "unknown"
  };
}

async function getCaptureBridgeStatus(settings = readSettings()) {
  const bridgeProbe = await probeCaptureBridge();
  return {
    bridgeReady: Boolean(bridgeProbe.ready),
    captureRunning: await isCaptureProcessRunning(settings),
    mode: bridgeProbe.ready ? "tcp" : "unknown"
  };
}

async function getAllegroSessionState(settings = readSettings(), bridgeProbe = null) {
  const probe = bridgeProbe && typeof bridgeProbe === "object"
    ? bridgeProbe
    : await probeAllegroBridge();
  if (probe.ready) {
    return {
      allegroRunning: true,
      bridgeReady: true,
      detectedBy: "bridge"
    };
  }
  return {
    allegroRunning: await isAllegroProcessRunning(settings),
    bridgeReady: false,
    detectedBy: "tasklist"
  };
}

function queryProcessListByImageName(imageName, timeoutMs = PROCESS_QUERY_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let child = null;

    const finish = (payload) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(payload);
    };

    try {
      child = spawn("tasklist", ["/FI", `IMAGENAME eq ${imageName}`, "/FO", "CSV", "/NH"], {
        windowsHide: true
      });
    } catch (error) {
      finish({ ok: false, error });
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({ ok: false, timeout: true, stdout, stderr });
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > PROCESS_LIST_STDOUT_MAX) {
        stdout = stdout.slice(-PROCESS_LIST_STDOUT_MAX);
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > PROCESS_LIST_STDERR_MAX) {
        stderr = stderr.slice(-PROCESS_LIST_STDERR_MAX);
      }
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      finish({ ok: false, error, stdout, stderr });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      finish({ ok: code === 0, code, stdout, stderr });
    });
  });
}

async function isAllegroProcessRunning(settings = readSettings()) {
  const exePath = String(settings.allegroExe || "").trim();
  const imageName = path
    .basename(exePath || "allegro.exe")
    .trim()
    .toLowerCase();
  if (!imageName) {
    return false;
  }

  const now = Date.now();
  if (
    allegroProcessStateCache.imageName === imageName &&
    allegroProcessStateCache.expiresAt > now
  ) {
    return allegroProcessStateCache.value;
  }

  try {
    const result = await queryProcessListByImageName(imageName);
    if (!result.ok) {
      allegroProcessStateCache = {
        imageName,
        value: false,
        expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
      };
      return false;
    }

    const rows = String(result.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean);
    const isRunning = rows.some((line) => line.startsWith(`"${imageName}"`));
    allegroProcessStateCache = {
      imageName,
      value: isRunning,
      expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
    };
    return isRunning;
  } catch {
    allegroProcessStateCache = {
      imageName,
      value: false,
      expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
    };
    return false;
  }
}

async function isCaptureProcessRunning(settings = readSettings()) {
  const exePath = String(settings.captureExe || "").trim();
  const imageName = path
    .basename(exePath || "capture.exe")
    .trim()
    .toLowerCase();
  if (!imageName) {
    return false;
  }

  const now = Date.now();
  if (
    captureProcessStateCache.imageName === imageName &&
    captureProcessStateCache.expiresAt > now
  ) {
    return captureProcessStateCache.value;
  }

  try {
    const result = await queryProcessListByImageName(imageName);
    if (!result.ok) {
      captureProcessStateCache = {
        imageName,
        value: false,
        expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
      };
      return false;
    }

    const rows = String(result.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean);
    const isRunning = rows.some((line) => line.startsWith(`"${imageName}"`));
    captureProcessStateCache = {
      imageName,
      value: isRunning,
      expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
    };
    return isRunning;
  } catch {
    captureProcessStateCache = {
      imageName,
      value: false,
      expiresAt: Date.now() + ALLEGRO_PROCESS_CACHE_TTL_MS
    };
    return false;
  }
}

async function querySystemFontFamilies(timeoutMs = 8000) {
  if (process.platform !== "win32") {
    return [];
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let child = null;

    const finish = (callback) => {
      if (settled) {
        return;
      }
      settled = true;
      callback();
    };

    const psScript = [
      "$ErrorActionPreference='Stop'",
      "[Console]::InputEncoding = [System.Text.Encoding]::UTF8",
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
      "$OutputEncoding = [Console]::OutputEncoding",
      "$names=@()",
      "try {",
      "  Add-Type -AssemblyName System.Drawing",
      "  $names = (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }",
      "} catch {",
      "  $paths=@(",
      "    'Registry::HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',",
      "    'Registry::HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'",
      "  )",
      "  foreach($p in $paths){",
      "    if(Test-Path $p){",
      "      $props = (Get-ItemProperty -Path $p).PSObject.Properties |",
      "        Where-Object { $_.Name -notin @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider') }",
      "      foreach($prop in $props){",
      "        $n = [string]$prop.Name",
      "        $n = $n -replace '\\s*\\((TrueType|OpenType|All Res)\\)$',''",
      "        $n = $n -replace '\\s+(Bold|Italic|Regular|Light|SemiBold|Medium|Black|Narrow|Condensed|Oblique)$',''",
      "        $n = $n.Trim()",
      "        if($n){ $names += $n }",
      "      }",
      "    }",
      "  }",
      "}",
      "$names = $names | Where-Object { $_ } | Sort-Object -Unique",
      "$json = $names | ConvertTo-Json -Compress",
      "$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)",
      "[System.Convert]::ToBase64String($bytes)"
    ].join("\n");

    try {
      child = spawn(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psScript],
        { windowsHide: true }
      );
    } catch (error) {
      reject(error);
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish(() =>
        reject(
          appError(
            "SYSTEM_FONT_QUERY_TIMEOUT",
            "Timed out while querying system fonts.",
            `Timeout: ${timeoutMs}ms`
          )
        )
      );
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > FONT_ENUM_STDOUT_MAX) {
        stdout = stdout.slice(-FONT_ENUM_STDOUT_MAX);
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > FONT_ENUM_STDERR_MAX) {
        stderr = stderr.slice(-FONT_ENUM_STDERR_MAX);
      }
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      finish(() => reject(error));
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        finish(() =>
          reject(
            appError(
              "SYSTEM_FONT_QUERY_FAILED",
              "Failed to query system fonts.",
              (stderr || `Exit code: ${code}`).trim()
            )
          )
        );
        return;
      }

      const raw = String(stdout || "").trim();
      if (!raw) {
        finish(() => resolve([]));
        return;
      }

      try {
        const jsonText = Buffer.from(raw, "base64").toString("utf8");
        const parsed = JSON.parse(jsonText.replace(/^\uFEFF/, ""));
        const values = Array.isArray(parsed) ? parsed : [parsed];
        const fonts = Array.from(
          new Set(
            values
              .map((item) => String(item || "").trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));
        finish(() => resolve(fonts));
      } catch {
        finish(() =>
          reject(
            appError(
              "SYSTEM_FONT_PARSE_FAILED",
              "Failed to parse system fonts result.",
              raw.slice(0, 500)
            )
          )
        );
      }
    });
  });
}

async function runViaBridge(commandExpr, { timeoutMs = 45000 } = {}) {
  const tcpPort = getBridgeTcpPort();
  const bridgeProbe = await probeAllegroBridge();
  if (!bridgeProbe.ready) {
    if (bridgeProbe.reason === "unexpected") {
      throw appError(
        "BRIDGE_PORT_CONFLICT",
        "Allegro bridge port is occupied by another service.",
        bridgeProbe.detail || `Expected BoomSkill Allegro bridge on 127.0.0.1:${tcpPort}.`
      );
    }
    throw appError(
      "BRIDGE_OFFLINE",
      "BoomSkill TCP bridge is offline.",
      `Ensure BoomSkill is loaded in the open Allegro session (127.0.0.1:${tcpPort}).`
    );
  }

  const requestId = createBridgeRequestId();
  sendLog(`[tcp-bridge] Sending request: ${requestId}`);
  const response = await sendJsonLineRequest(
    tcpPort,
    {
      id: requestId,
      command: commandExpr,
      timeout: timeoutMs
    },
    {
      timeoutMs,
      timeoutCode: "BRIDGE_TIMEOUT",
      timeoutMessage: "TCP bridge request timed out.",
      connectionCode: "BRIDGE_CONNECTION_ERROR",
      connectionMessage: "Failed to connect to TCP bridge.",
      parseCode: "BRIDGE_PARSE_ERROR",
      parseMessage: "Failed to parse TCP bridge response.",
      disconnectedCode: "BRIDGE_DISCONNECTED",
      disconnectedMessage: "TCP bridge disconnected unexpectedly."
    }
  );

  if (!response || response.id !== requestId) {
    throw appError(
      "BRIDGE_PROTOCOL_MISMATCH",
      "Unexpected TCP bridge response id.",
      `Expected ${requestId}, got ${String(response && response.id ? response.id : "(empty)")}`
    );
  }
  if (response.error) {
    throw appError(
      response.error,
      "TCP bridge error",
      response.message || "Unknown error"
    );
  }

  const status = response.status || "OK";
  if (!status || status.toUpperCase() === "OK" || status.toUpperCase().startsWith("OK:")) {
    sendLog(`[tcp-bridge] Request done: ${requestId} (${status})`);
    return { ok: true, via: "tcp-bridge", status, result: response.result };
  }

  throw appError(
    "BRIDGE_EXEC_FAILED",
    "Execution in Allegro session failed.",
    status
  );
}

async function runViaCaptureBridge(commandObj, { timeoutMs = 45000 } = {}) {
  const tcpPort = getCaptureBridgeTcpPort();
  const bridgeProbe = await probeCaptureBridge();
  if (!bridgeProbe.ready) {
    if (bridgeProbe.reason === "unexpected") {
      throw appError(
        "CAPTURE_BRIDGE_PORT_CONFLICT",
        "Capture bridge port is occupied by another service.",
        bridgeProbe.detail || `Expected BoomSkill Capture bridge on 127.0.0.1:${tcpPort}.`
      );
    }
    throw appError(
      "CAPTURE_BRIDGE_OFFLINE",
      "OrCAD Capture bridge is offline.",
      `Please load capture_bridge.tcl in OrCAD Capture Command Window (127.0.0.1:${tcpPort}).`
    );
  }

  const requestId = createBridgeRequestId();
  sendLog(`[capture-bridge] Sending request: ${requestId}`);
  const response = await sendJsonLineRequest(
    tcpPort,
    {
      id: requestId,
      command: String(commandObj && commandObj.command ? commandObj.command : "").trim(),
      params: commandObj && commandObj.params && typeof commandObj.params === "object"
        ? commandObj.params
        : {}
    },
    {
      timeoutMs,
      timeoutCode: "CAPTURE_BRIDGE_TIMEOUT",
      timeoutMessage: "Capture bridge request timed out.",
      connectionCode: "CAPTURE_BRIDGE_CONNECTION_ERROR",
      connectionMessage: "Failed to connect to Capture bridge.",
      parseCode: "CAPTURE_BRIDGE_PARSE_ERROR",
      parseMessage: "Failed to parse Capture bridge response.",
      disconnectedCode: "CAPTURE_BRIDGE_DISCONNECTED",
      disconnectedMessage: "Capture bridge disconnected unexpectedly."
    }
  );

  if (!response || response.id !== requestId) {
    throw appError(
      "CAPTURE_BRIDGE_PROTOCOL_MISMATCH",
      "Unexpected Capture bridge response id.",
      `Expected ${requestId}, got ${String(response && response.id ? response.id : "(empty)")}`
    );
  }
  if (response.error) {
    throw appError(
      response.error,
      "Capture bridge error",
      response.message || "Unknown error"
    );
  }

  sendLog(`[capture-bridge] Request done: ${requestId}`);
  return {
    ok: true,
    via: "capture-bridge",
    status: response.status || "OK",
    result: response.result
  };
}

function normalizeExecutionMode(value) {
  const normalized = String(value || "bridge").trim().toLowerCase();
  if (normalized === "bridge" || normalized === "auto") {
    return "bridge";
  }
  if (normalized === "spawn") {
    return "spawn";
  }
  return "bridge";
}

function createInlineSkillFile(scriptText) {
  ensureBridgeDir();
  const tempDir = fs.mkdtempSync(path.join(getBridgeDir(), "inline-skill-"));
  const filePath = path.join(tempDir, "inline.il");
  const normalizedScript = String(scriptText || "").replace(/\r\n/g, "\n");
  fs.writeFileSync(filePath, `${normalizedScript}\n`, "utf8");
  return {
    filePath,
    cleanup: () => {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (error) {
        sendLog(`[warn] inline script cleanup failed: ${error.message}`);
      }
    }
  };
}

function toBridgeExpressionFromCommand(command) {
  const raw = String(command || "").trim();
  if (!raw) {
    return "";
  }
  const withoutPrefix = raw.replace(/^skill\s+/i, "").trim();
  if (!withoutPrefix || /[\r\n]/.test(withoutPrefix)) {
    return "";
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(withoutPrefix)) {
    return `${withoutPrefix}()`;
  }
  if (/^\(.*\)$/.test(withoutPrefix)) {
    return withoutPrefix;
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*\s*\(.*\)$/.test(withoutPrefix)) {
    return withoutPrefix;
  }
  if (/^(load|evalstring)\s*\(.*\)$/i.test(withoutPrefix)) {
    return withoutPrefix;
  }
  return "";
}

async function executeSkillRequest(payload = {}) {
  const settings = readSettings();
  const executionMode = normalizeExecutionMode(payload.executionMode);
  const target = String(payload.target || "command").trim().toLowerCase();
  const shouldLoadMain = Boolean(payload.loadMain);
  const timeoutMs = Math.max(
    1000,
    toFiniteNumber(
      payload.timeoutMs !== undefined ? payload.timeoutMs : payload.bridgeTimeoutMs,
      45000
    )
  );
  const ilPath = toSkillPath(getBoomSkillMainPath());

  let cleanupInlineScript = null;
  let bridgeExpr = "";
  let loadGuardFunction = "boomskill_bridge_init";

  try {
    if (executionMode === "spawn") {
      throw appError(
        "SPAWN_DISABLED",
        "Launching a new Allegro process from BoomSkill is disabled.",
        "Please open Allegro manually and load Code/allegro/boomskill_bridge.il in that session."
      );
    }

    if (target === "command") {
      const command = String(payload.command || "").trim();
      const normalizedCommand = command.replace(/^skill\s+/i, "").trim();
      const params = Array.isArray(payload.params) ? payload.params : [];
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalizedCommand)) {
        loadGuardFunction = normalizedCommand;
      }
      if (!command) {
        throw appError("EMPTY_COMMAND", "Command is empty.");
      }
      const builtExpr = buildSkillCallExpression(normalizedCommand, params);
      if (builtExpr) {
        bridgeExpr = builtExpr;
      } else {
        if (params.length) {
          throw appError(
            "COMMAND_PARAMS_INVALID",
            "Command with parameters must be a function name like foo_bar.",
            `Received command: ${command}`
          );
        }
        bridgeExpr = toBridgeExpressionFromCommand(command);
      }
    } else if (target === "expression") {
      const expression = String(payload.expression || "").trim();
      if (!expression) {
        throw appError("EMPTY_EXPRESSION", "SKILL expression is empty.");
      }
      bridgeExpr = expression;
    } else if (target === "script") {
      let scriptPath = String(payload.scriptPath || "").trim();
      const inlineScript = String(payload.script || "");
      if (scriptPath) {
        if (!isExistingFile(scriptPath)) {
          throw appError("SCRIPT_FILE_NOT_FOUND", "Script file does not exist.", scriptPath);
        }
      } else {
        if (!inlineScript.trim()) {
          throw appError("EMPTY_SCRIPT", "SKILL script is empty.");
        }
        const inline = createInlineSkillFile(inlineScript);
        cleanupInlineScript = inline.cleanup;
        scriptPath = inline.filePath;
      }
      bridgeExpr = `load(${toSkillPathLiteral(scriptPath)})`;
    } else {
      throw appError("INVALID_TARGET", "Unsupported execution target.", target);
    }

    const sessionState = await getAllegroSessionState(settings);
    if (!sessionState.allegroRunning) {
      throw appError(
        "NO_ACTIVE_ALLEGRO",
        "Allegro is not running.",
        `Please start Allegro manually, then run: skill load("${ilPath}")`
      );
    }

    sendLog(
      sessionState.detectedBy === "bridge"
        ? "[session] Detected active Allegro session via bridge."
        : "[session] Detected running Allegro process."
    );

    if (!sessionState.bridgeReady) {
      throw appError(
        "SESSION_BRIDGE_OFFLINE",
        "Allegro is running, but the current session bridge is offline.",
        `In the open Allegro session, run: skill load("${ilPath}")`
      );
    }

    if (!bridgeExpr) {
      throw appError(
        "BRIDGE_EXPR_UNSUPPORTED",
        "This command cannot be converted to bridge expression.",
        "Use expression format (for example: my_func())."
      );
    }

    if (shouldLoadMain) {
      bridgeExpr =
        `progn(` +
        `unless(getd('${loadGuardFunction}) ` +
        `load(${toSkillPathLiteral(ilPath)})) ` +
        `${bridgeExpr})`;
    }

    sendLog(`[bridge-api] Execute ${target} in current Allegro session.`);
    const result = await runViaBridge(bridgeExpr, { timeoutMs });
    return { ...result, target };
  } finally {
    if (cleanupInlineScript) {
      cleanupInlineScript();
    }
  }
}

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

async function diagnoseEnvironment(customSettings = readSettings()) {
  const checks = [];
  const allegroExe = String(customSettings.allegroExe || "").trim();
  const boomskillMainPath = getBoomSkillMainPath();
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
    key: "boomskillMainIl",
    ok: isExistingFile(boomskillMainPath),
    message: isExistingFile(boomskillMainPath)
      ? `Found SKILL entry: ${boomskillMainPath}`
      : `Missing SKILL entry: ${boomskillMainPath}`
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
        ? "Detected active Allegro session via BoomSkill bridge."
        : "Detected running Allegro process."
      : "No running Allegro process detected."
  });

  checks.push({
    key: "sessionBridge",
    ok: !allegroRunning || bridgeReady,
    message: allegroRunning
      ? bridgeReady
        ? `Bridge is online: ${getBridgeDir()}`
        : `Bridge is offline. In the open Allegro session, load Code/allegro/boomskill_bridge.il first.`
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
        <title>BoomSkill Startup Error</title>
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
      showUiLoadError("BoomSkill UI failed to load.", detail);
      loadFallbackHtml("BoomSkill UI failed to load.", detail);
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
  "allegro:install",
  invokeResult(async () => {
    return installBoomSkillForAllegroAndCapture();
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
      const cleanupArg = cleanupBmp ? ` ${toSkillPathLiteral(bmpPath)}` : "";
      commandExpr =
        `boomskill_Silk_PlaceBmp(` +
        `${commonArgs} ${toSkillPathLiteral(bmpPath)} ${toSkillLiteral(placeMode)}${cleanupArg})`;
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
      loadMain: true,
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
      command: "boomskill_AutoVia_Run",
      params: [netName, viaType, spacingMils, gridMils, layers],
      executionMode: "bridge",
      loadMain: true,
      bridgeTimeoutMs: 120000
    });

    if (
      execResult &&
      Object.prototype.hasOwnProperty.call(execResult, "result") &&
      isSkillNilLike(execResult.result)
    ) {
      throw appError("AUTO_VIA_RESULT_INVALID", "Auto via execution failed in Allegro.");
    }

    return execResult;
  }, "AUTO_VIA_FAILED")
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
      command: "boomskill_AddDynShape_Run",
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
      loadMain: true,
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
      command: "boomskill_CreatePad",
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
      loadMain: true,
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
  "allegro:get-symbol-list",
  invokeResult(async () => {
    const commandExpr = `boomskill_GetSymbolList()`;

    sendLog("[symbols] Getting symbol list...");
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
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
      `boomskill_ExportSymbols(` +
      `${toSkillLiteral(symbolsJson)} ` +
      `${toSkillPathLiteral(outputDir)})`;

    sendLog(`[export] Exporting ${symbols.length} symbol(s)...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
      bridgeTimeoutMs: 120000
    });

    return execResult;
  }, "EXPORT_SYMBOLS_FAILED")
);

ipcMain.handle(
  "allegro:get-packages",
  invokeResult(async () => {
    const commandExpr = `boomskill_GetInstalledPackages()`;

    sendLog("[packages] Getting package list...");
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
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

    const commandExpr = `boomskill_InstallPackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Installing package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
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

    const commandExpr = `boomskill_UninstallPackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Uninstalling package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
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

    const commandExpr = `boomskill_UpdatePackage(${toSkillLiteral(packageId)})`;

    sendLog(`[package] Updating package: ${packageId}...`);
    const execResult = await executeSkillRequest({
      target: "expression",
      expression: commandExpr,
      executionMode: "bridge",
      loadMain: true,
      bridgeTimeoutMs: 120000
    });

    return execResult;
  }, "UPDATE_PACKAGE_FAILED")
);

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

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


