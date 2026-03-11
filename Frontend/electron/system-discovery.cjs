/**
 * system-discovery.cjs — 系统探测与 Cadence 工具发现
 *
 * 提供 Windows 进程检测、注册表查询、Cadence Allegro/Capture 可执行文件
 * 自动发现、系统字体枚举等功能。
 */

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { toFiniteNumber, appError } = require("./utils.cjs");

// ── 常量 ──

const PROCESS_QUERY_TIMEOUT_MS = 2500;
const PROCESS_LIST_STDOUT_MAX = 131072;   // 128 KB
const PROCESS_LIST_STDERR_MAX = 32768;    // 32 KB
const PS_STDOUT_MAX_BYTES = 1048576;      // 1 MB
const FONT_ENUM_STDOUT_MAX = 1048576;     // 1 MB
const FONT_ENUM_STDERR_MAX = 65536;       // 64 KB
const PROCESS_CACHE_TTL_MS = 3000;

// 由 init() 注入
let _sendLog = () => {};

function init(deps) {
  if (deps.sendLog) _sendLog = deps.sendLog;
}

// ── 文件系统辅助 ──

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

// ── PowerShell 执行 ──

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
      _sendLog(`[warn] PowerShell spawn failed: ${spawnErr.message}`);
      finish("");
      return;
    }

    const timer = setTimeout(() => {
      _sendLog(`[warn] PowerShell timed out after ${timeoutMs}ms`);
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
      _sendLog(`[warn] PowerShell process error: ${err.message}`);
      clearTimeout(timer);
      finish("");
    });

    child.on("close", () => {
      clearTimeout(timer);
      finish(stdout.trim());
    });
  });
}

// ── 进程检测 ──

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

/**
 * 通用进程检测（带缓存），合并原 isAllegroProcessRunning / isCaptureProcessRunning。
 *
 * @param {string} exePathOrDefault  可执行文件路径，或默认文件名（如 "allegro.exe"）
 * @param {object} cache             缓存对象引用 { imageName, value, expiresAt }
 * @returns {Promise<boolean>}
 */
async function isProcessRunning(exePathOrDefault, cache) {
  const imageName = path
    .basename(exePathOrDefault || "")
    .trim()
    .toLowerCase();
  if (!imageName) {
    return false;
  }

  const now = Date.now();
  if (cache.imageName === imageName && cache.expiresAt > now) {
    return cache.value;
  }

  const setCache = (value) => {
    cache.imageName = imageName;
    cache.value = value;
    cache.expiresAt = Date.now() + PROCESS_CACHE_TTL_MS;
  };

  try {
    const result = await queryProcessListByImageName(imageName);
    if (!result.ok) {
      setCache(false);
      return false;
    }

    const rows = String(result.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean);
    const isRunning = rows.some((line) => line.startsWith(`"${imageName}"`));
    setCache(isRunning);
    return isRunning;
  } catch {
    setCache(false);
    return false;
  }
}

/**
 * 创建一个带独立缓存的进程检测函数。
 *
 * @param {string} defaultExeName  默认可执行文件名（如 "allegro.exe"）
 * @param {function} getExePath    获取配置的可执行文件路径
 * @returns {function(): Promise<boolean>}
 */
function createProcessChecker(defaultExeName, getExePath) {
  const cache = { imageName: "", value: false, expiresAt: 0 };
  return async function () {
    const exePath = String(getExePath() || defaultExeName).trim();
    return isProcessRunning(exePath, cache);
  };
}

// ── Cadence 注册表查询 ──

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

// ── Allegro 可执行文件发现 ──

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

// ── Capture 可执行文件发现 ──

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

// ── 系统字体枚举 ──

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

module.exports = {
  init,
  isExistingFile,
  isExistingDirectory,
  normalizeWindowsPath,
  tryReadDirectoryNames,
  toVersionScoreFromPath,
  compareCandidatePaths,
  runPowershellScript,
  queryProcessListByImageName,
  isProcessRunning,
  createProcessChecker,
  queryCadenceInstallRoots,
  collectCommonCadenceRoots,
  discoverAllegroExecutables,
  discoverCaptureExecutables,
  querySystemFontFamilies
};
