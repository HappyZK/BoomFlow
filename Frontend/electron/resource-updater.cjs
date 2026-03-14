const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const { app } = require("electron");
const { formatBytes, toBoolean } = require("./utils.cjs");

const RESOURCE_UPDATES_DIR = "resource-updates";
const RESOURCE_VERSIONS_DIR = "versions";
const RESOURCE_ACTIVE_DIR = "active";
const STATE_FILE = "state.json";
const MANIFEST_FILE = "resource-manifest.json";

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

function trimSlashes(value) {
  return String(value || "").trim().replace(/\/+$/g, "");
}

function normalizeRelativePath(inputPath) {
  const value = String(inputPath || "")
    .trim()
    .replace(/\\/g, "/");
  if (!value) {
    return "";
  }
  const normalized = path.posix.normalize(value);
  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    path.posix.isAbsolute(normalized)
  ) {
    return "";
  }
  return normalized
    .split("/")
    .filter(Boolean)
    .join("/");
}

function normalizeArtifactName(inputPath) {
  const value = String(inputPath || "")
    .trim()
    .replace(/\\/g, "/");
  if (!value) {
    return "";
  }
  const base = path.posix.basename(value);
  if (!base || base === "." || base === "..") {
    return "";
  }
  return base;
}

function normalizeVersionLabel(inputValue) {
  const value = String(inputValue || "").trim();
  if (!value) {
    return "";
  }
  if (!/^[0-9A-Za-z._+-]+$/.test(value)) {
    return "";
  }
  if (value === "." || value === "..") {
    return "";
  }
  return value;
}

function parseSemver(value) {
  const match = String(value || "").trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function isAppVersionCompatible(currentAppVersion, minAppVersion) {
  const current = parseSemver(currentAppVersion);
  const minimum = parseSemver(minAppVersion);
  if (!current || !minimum) {
    return true;
  }
  return compareSemver(current, minimum) >= 0;
}

function isSameMajorVersion(versionA, versionB) {
  const a = parseSemver(versionA);
  const b = parseSemver(versionB);
  if (!a || !b) {
    return true;
  }
  return a.major === b.major;
}

/**
 * 强制要求 URL 使用 HTTPS 协议，防止中间人攻击。
 */
function requireSecureUrl(url, label) {
  const parsed = new URL(url);
  if (parsed.protocol === "https:") {
    return;
  }
  throw new Error(
    `${label} requires HTTPS. Refusing insecure URL: ${url}`
  );
}

function stripYamlScalar(rawValue) {
  const value = String(rawValue || "").trim();
  if (!value) {
    return "";
  }
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  return value;
}

function parseLatestYml(content) {
  const lines = String(content || "").split(/\r?\n/);
  let version = "";
  let manifestPath = "";

  for (const line of lines) {
    const versionMatch = line.match(/^version:\s*(.+?)\s*$/);
    if (versionMatch) {
      version = stripYamlScalar(versionMatch[1]);
      continue;
    }
    const pathMatch = line.match(/^path:\s*(.+?)\s*$/);
    if (pathMatch) {
      manifestPath = stripYamlScalar(pathMatch[1]);
    }
  }

  if (!version) {
    throw new Error("latest.yml does not contain version.");
  }
  const normalizedVersion = normalizeVersionLabel(version);
  if (!normalizedVersion) {
    throw new Error(`latest.yml contains an invalid resource version: ${version}`);
  }
  if (!manifestPath) {
    throw new Error("latest.yml does not contain resource manifest path.");
  }

  return {
    version: normalizedVersion,
    manifestPath
  };
}

function toStatusSnapshot(state) {
  return {
    enabled: state.enabled,
    phase: state.phase,
    message: state.message,
    reason: state.reason,
    feedUrl: state.feedUrl,
    currentVersion: state.activeVersion || state.appVersion,
    appVersion: state.appVersion,
    activeVersion: state.activeVersion,
    availableVersion: state.availableVersion,
    pendingVersion: state.pendingVersion,
    manifestUrl: state.manifestUrl,
    downloadPercent: state.downloadPercent,
    transferredBytes: state.transferredBytes,
    totalBytes: state.totalBytes,
    lastCheckedAt: state.lastCheckedAt || null,
    lastAppliedAt: state.lastAppliedAt || null,
    lastError: state.lastError,
    autoCheckOnStart: state.autoCheckOnStart,
    autoDownload: state.autoDownload,
    autoApplyOnNextStart: state.autoApplyOnNextStart,
    usingPackagedResources: !state.activeVersion,
    canCheck:
      state.enabled &&
      state.phase !== "checking" &&
      state.phase !== "downloading" &&
      state.phase !== "applying",
    canDownload:
      state.enabled &&
      Boolean(state.availableVersion) &&
      state.availableVersion !== state.pendingVersion &&
      state.phase !== "downloading" &&
      state.phase !== "applying",
    canApply:
      state.enabled &&
      Boolean(state.pendingVersion) &&
      state.phase !== "checking" &&
      state.phase !== "downloading" &&
      state.phase !== "applying"
  };
}

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function fileSHA256Hex(filePath) {
  const hash = crypto.createHash("sha256");
  const stream = fs.createReadStream(filePath);
  await new Promise((resolve, reject) => {
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", (err) => { stream.destroy(); reject(err); });
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

async function readJSON(url, label) {
  requireSecureUrl(url, label);
  const response = await fetch(url, {
    method: "GET",
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`${label} request failed: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

async function readText(url, label) {
  requireSecureUrl(url, label);
  const response = await fetch(url, {
    method: "GET",
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`${label} request failed: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

function ensureDirectory(targetPath) {
  fs.mkdirSync(targetPath, { recursive: true });
}

function writeJSONAtomic(targetPath, value) {
  ensureDirectory(path.dirname(targetPath));
  const tempPath = `${targetPath}.tmp-${Date.now()}-${Math.round(Math.random() * 100000)}`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(tempPath, targetPath);
}

function copyFileEnsureDir(fromPath, toPath) {
  ensureDirectory(path.dirname(toPath));
  fs.copyFileSync(fromPath, toPath);
}

function removeDirectory(targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) {
    return;
  }
  fs.rmSync(targetPath, { recursive: true, force: true });
}

function writeFileEnsureDir(targetPath, content) {
  ensureDirectory(path.dirname(targetPath));
  fs.writeFileSync(targetPath, content);
}

function copyDirectoryRecursive(fromPath, toPath) {
  ensureDirectory(toPath);
  const entries = fs.readdirSync(fromPath, { withFileTypes: true });
  for (const entry of entries) {
    const sourcePath = path.join(fromPath, entry.name);
    const targetPath = path.join(toPath, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(sourcePath, targetPath);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    copyFileEnsureDir(sourcePath, targetPath);
  }
}

async function downloadFile(downloadUrl, outputPath, expectedSHA256, onChunk) {
  requireSecureUrl(downloadUrl, "Resource download");
  const response = await fetch(downloadUrl, {
    method: "GET",
    cache: "no-store"
  });
  if (!response.ok) {
    throw new Error(`Download failed: ${response.status} ${response.statusText} (${downloadUrl})`);
  }

  ensureDirectory(path.dirname(outputPath));
  const tempPath = `${outputPath}.download`;
  const fileStream = fs.createWriteStream(tempPath);
  const hash = crypto.createHash("sha256");

  const finalize = async () => {
    await new Promise((resolve, reject) => {
      fileStream.on("finish", resolve);
      fileStream.on("error", reject);
      fileStream.end();
    });
    const digest = hash.digest("hex");
    if (expectedSHA256 && digest !== expectedSHA256) {
      throw new Error(`Checksum mismatch for ${downloadUrl}. expected=${expectedSHA256} actual=${digest}`);
    }
    fs.renameSync(tempPath, outputPath);
  };

  try {
    if (response.body) {
      const nodeStream = Readable.fromWeb(response.body);
      for await (const chunk of nodeStream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash.update(buffer);
        if (!fileStream.write(buffer)) {
          await new Promise((resolve) => fileStream.once("drain", resolve));
        }
        if (typeof onChunk === "function") {
          onChunk(buffer.length);
        }
      }
      await finalize();
      return;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    hash.update(buffer);
    fileStream.write(buffer);
    if (typeof onChunk === "function") {
      onChunk(buffer.length);
    }
    await finalize();
  } catch (error) {
    try {
      fileStream.destroy();
    } catch {}
    try {
      fs.unlinkSync(tempPath);
    } catch {}
    throw error;
  }
}

function initResourceUpdater(options = {}) {
  const log = typeof options.log === "function" ? options.log : () => {};
  const onStatusChange =
    typeof options.onStatusChange === "function" ? options.onStatusChange : () => {};
  const resolvePackagedFilePath =
    typeof options.resolvePackagedFilePath === "function"
      ? options.resolvePackagedFilePath
      : () => "";
  const feedUrl = trimSlashes(options.feedUrl);
  const autoCheckOnStart = toBoolean(options.autoCheckOnStart, true);
  const autoDownload = toBoolean(options.autoDownload, true);
  const autoApplyOnNextStart = toBoolean(options.autoApplyOnNextStart, true);
  const appVersion = String(options.appVersion || app.getVersion() || "0.0.0").trim() || "0.0.0";

  const updatesRoot = path.join(app.getPath("userData"), RESOURCE_UPDATES_DIR);
  const versionsRoot = path.join(updatesRoot, RESOURCE_VERSIONS_DIR);
  const activeRoot = path.join(updatesRoot, RESOURCE_ACTIVE_DIR);
  const statePath = path.join(updatesRoot, STATE_FILE);

  const state = {
    enabled: false,
    phase: "disabled",
    message: "",
    reason: "",
    feedUrl,
    appVersion,
    activeVersion: "",
    availableVersion: "",
    pendingVersion: "",
    manifestUrl: "",
    downloadPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    lastCheckedAt: 0,
    lastAppliedAt: 0,
    lastError: "",
    autoCheckOnStart,
    autoDownload,
    autoApplyOnNextStart
  };

  function getVersionRoot(version) {
    const normalized = normalizeArtifactName(version);
    if (!normalized) {
      return "";
    }
    return path.join(versionsRoot, normalized);
  }

  function getManifestPath(version) {
    const versionRoot = getVersionRoot(version);
    return versionRoot ? path.join(versionRoot, MANIFEST_FILE) : "";
  }

  function isResourceRootReady(resourceRoot) {
    return (
      Boolean(resourceRoot) &&
      isExistingDirectory(resourceRoot) &&
      isExistingFile(path.join(resourceRoot, MANIFEST_FILE)) &&
      isExistingFile(path.join(resourceRoot, "dist", "index.html"))
    );
  }

  function readManifestVersion(resourceRoot) {
    if (!isResourceRootReady(resourceRoot)) {
      return "";
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(resourceRoot, MANIFEST_FILE), "utf8"));
      return String(parsed && parsed.version ? parsed.version : "").trim();
    } catch {
      return "";
    }
  }

  function isVersionReady(version) {
    const versionRoot = getVersionRoot(version);
    if (!versionRoot) {
      return false;
    }
    return isResourceRootReady(versionRoot);
  }

  function getActiveRoot() {
    if (!state.activeVersion) {
      return "";
    }
    if (readManifestVersion(activeRoot) === state.activeVersion) {
      return activeRoot;
    }
    const versionRoot = getVersionRoot(state.activeVersion);
    return isResourceRootReady(versionRoot) ? versionRoot : "";
  }

  function emitStatus() {
    onStatusChange(toStatusSnapshot(state));
  }

  function setState(patch) {
    Object.assign(state, patch);
    emitStatus();
  }

  function persistState() {
    writeJSONAtomic(statePath, {
      appVersion: state.appVersion,
      activeVersion: state.activeVersion,
      pendingVersion: state.pendingVersion,
      lastAppliedAt: state.lastAppliedAt
    });
  }

  function clearStateVersions() {
    state.activeVersion = "";
    state.pendingVersion = "";
  }

  function cleanupVersionDirectories() {
    ensureDirectory(versionsRoot);
    const keep = new Set([state.activeVersion, state.pendingVersion].filter(Boolean));
    const entries = fs.readdirSync(versionsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      if (keep.has(entry.name)) {
        continue;
      }
      removeDirectory(path.join(versionsRoot, entry.name));
    }
  }

  function syncActiveRoot() {
    if (!state.activeVersion) {
      removeDirectory(activeRoot);
      return "";
    }

    const versionRoot = getVersionRoot(state.activeVersion);
    if (!isResourceRootReady(versionRoot)) {
      removeDirectory(activeRoot);
      return "";
    }

    if (readManifestVersion(activeRoot) === state.activeVersion) {
      return activeRoot;
    }

    const stageRoot = path.join(
      updatesRoot,
      `.active-${state.activeVersion}-${Date.now()}-${Math.round(Math.random() * 100000)}`
    );

    try {
      removeDirectory(stageRoot);
      copyDirectoryRecursive(versionRoot, stageRoot);
      removeDirectory(activeRoot);
      fs.renameSync(stageRoot, activeRoot);
      return activeRoot;
    } catch (error) {
      removeDirectory(stageRoot);
      throw error;
    }
  }

  function setDisabled(reason, message) {
    setState({
      enabled: false,
      phase: "disabled",
      reason,
      message,
      availableVersion: "",
      manifestUrl: "",
      lastError: "",
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0
    });
  }

  function setIdleMessage() {
    if (state.pendingVersion) {
      setState({
        phase: "downloaded",
        message: state.autoApplyOnNextStart
          ? `Resources ${state.pendingVersion} are ready and will be applied on next launch.`
          : `Resources ${state.pendingVersion} are ready to apply.`,
        lastError: "",
        downloadPercent: 100
      });
      return;
    }
    setState({
      phase: "idle",
      message: state.activeVersion
        ? `Using hot-updated resources ${state.activeVersion}.`
        : `Using packaged resources ${state.appVersion}.`,
      lastError: "",
      availableVersion: "",
      manifestUrl: "",
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0
    });
  }

  function loadStoredState() {
    ensureDirectory(updatesRoot);
    ensureDirectory(versionsRoot);
    if (!isExistingFile(statePath)) {
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
      const storedAppVersion = String(parsed && parsed.appVersion ? parsed.appVersion : "").trim();
      if (storedAppVersion && !isSameMajorVersion(storedAppVersion, appVersion)) {
        log(
          `[resource-update] App major version changed from ${storedAppVersion} to ${appVersion}. Clearing cached resource overrides.`
        );
        removeDirectory(versionsRoot);
        removeDirectory(activeRoot);
        ensureDirectory(versionsRoot);
        return;
      }
      state.activeVersion = String(parsed && parsed.activeVersion ? parsed.activeVersion : "").trim();
      state.pendingVersion = String(parsed && parsed.pendingVersion ? parsed.pendingVersion : "").trim();
      state.lastAppliedAt = Number(parsed && parsed.lastAppliedAt ? parsed.lastAppliedAt : 0) || 0;
    } catch (error) {
      log(`[resource-update][warn] Failed to parse state file: ${error.message}`);
    }
  }

  function activatePendingVersion() {
    if (!state.pendingVersion || !isVersionReady(state.pendingVersion)) {
      return false;
    }
    state.activeVersion = state.pendingVersion;
    state.pendingVersion = "";
    state.lastAppliedAt = Date.now();
    persistState();
    log(`[resource-update] Activated resources ${state.activeVersion}.`);
    return true;
  }

  function normalizeManifest(rawManifest, manifestUrl) {
    if (!rawManifest || typeof rawManifest !== "object") {
      throw new Error("Resource manifest is empty or invalid.");
    }

    const version = String(rawManifest.version || "").trim();
    const normalizedVersion = normalizeVersionLabel(version);
    const manifestAppVersion = String(rawManifest.appVersion || "").trim();
    const manifestMinAppVersion = String(rawManifest.minAppVersion || rawManifest.appVersion || "").trim();
    if (!version) {
      throw new Error("Resource manifest is missing version.");
    }
    if (!normalizedVersion) {
      throw new Error(`Resource manifest contains an invalid version: ${version}`);
    }
    if (!manifestAppVersion) {
      throw new Error("Resource manifest is missing appVersion.");
    }
    if (!isAppVersionCompatible(appVersion, manifestMinAppVersion)) {
      throw new Error(
        `App version ${appVersion} is below the minimum required ${manifestMinAppVersion} for this resource update.`
      );
    }
    if (!Array.isArray(rawManifest.files) || !rawManifest.files.length) {
      throw new Error("Resource manifest does not contain files.");
    }

    const fileMap = new Map();
    const files = [];
    for (const entry of rawManifest.files) {
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const relativePath = normalizeRelativePath(entry.path);
      const artifact = normalizeArtifactName(entry.artifact || entry.file || entry.url);
      const sha256 = String(entry.sha256 || "").trim().toLowerCase();
      const size = Number(entry.size || 0);
      if (!relativePath || !artifact || !sha256 || !Number.isFinite(size) || size < 0) {
        throw new Error(`Invalid manifest file entry: ${JSON.stringify(entry)}`);
      }
      if (fileMap.has(relativePath)) {
        throw new Error(`Duplicate manifest path: ${relativePath}`);
      }
      const fileUrl = entry.url
        ? new URL(String(entry.url), `${trimSlashes(feedUrl)}/`).toString()
        : new URL(artifact, `${trimSlashes(feedUrl)}/`).toString();
      const normalizedEntry = {
        path: relativePath,
        artifact,
        sha256,
        size,
        url: fileUrl
      };
      fileMap.set(relativePath, normalizedEntry);
      files.push(normalizedEntry);
    }

    return {
      kind: String(rawManifest.kind || "").trim(),
      version: normalizedVersion,
      appVersion: manifestAppVersion,
      minAppVersion: manifestMinAppVersion,
      generatedAt: String(rawManifest.generatedAt || "").trim(),
      totalSize: Number(rawManifest.totalSize || 0) || 0,
      manifestUrl,
      files
    };
  }

  function resolveCurrentLocalFilePath(relativePath) {
    const activeRoot = getActiveRoot();
    if (activeRoot) {
      const activePath = path.join(activeRoot, ...relativePath.split("/"));
      if (isExistingFile(activePath)) {
        return activePath;
      }
    }
    return resolvePackagedFilePath(relativePath);
  }

  async function fetchRemoteManifest(latestInfo) {
    const manifestUrl = new URL(String(latestInfo.manifestPath), `${trimSlashes(feedUrl)}/`).toString();
    const manifest = normalizeManifest(
      await readJSON(manifestUrl, "Resource manifest"),
      manifestUrl
    );
    if (manifest.version !== latestInfo.version) {
      throw new Error(
        `Resource manifest version mismatch. latest=${latestInfo.version} manifest=${manifest.version}`
      );
    }
    return manifest;
  }

  async function getAvailableManifest() {
    const latestYmlUrl = `${trimSlashes(feedUrl)}/latest.yml`;
    const latestInfo = parseLatestYml(await readText(latestYmlUrl, "Resource latest.yml"));
    const manifest = await fetchRemoteManifest(latestInfo);
    return manifest;
  }

  async function prepare() {
    loadStoredState();

    if (state.activeVersion && !isVersionReady(state.activeVersion)) {
      log(`[resource-update][warn] Active resource version is incomplete: ${state.activeVersion}`);
      state.activeVersion = "";
    }

    if (state.pendingVersion && !isVersionReady(state.pendingVersion)) {
      log(`[resource-update][warn] Pending resource version is incomplete: ${state.pendingVersion}`);
      state.pendingVersion = "";
    }

    if (!feedUrl) {
      persistState();
      cleanupVersionDirectories();
      setDisabled(
        "feed-url-empty",
        "Resource updater is disabled. Set BOOMSKILL_RESOURCE_OTA_FEED_URL or BOOMSKILL_RESOURCE_OTA_BASE_URL."
      );
      return toStatusSnapshot(state);
    }

    if (!app.isPackaged) {
      persistState();
      cleanupVersionDirectories();
      setDisabled(
        "development-mode",
        "Resource updater is disabled in development mode."
      );
      return toStatusSnapshot(state);
    }

    if (state.pendingVersion && state.autoApplyOnNextStart) {
      activatePendingVersion();
    }

    try {
      syncActiveRoot();
    } catch (error) {
      log(
        `[resource-update][warn] Failed to refresh active resource root: ${
          error && error.message ? error.message : String(error)
        }`
      );
    }

    state.enabled = true;
    state.reason = "";
    persistState();
    cleanupVersionDirectories();
    setIdleMessage();
    return toStatusSnapshot(state);
  }

  async function checkForUpdates() {
    if (!state.enabled) {
      return toStatusSnapshot(state);
    }

    setState({
      phase: "checking",
      message: "Checking for resource updates...",
      lastError: "",
      lastCheckedAt: Date.now()
    });

    try {
      const manifest = await getAvailableManifest();
      const currentVersion = state.activeVersion || state.appVersion;
      if (manifest.version === state.pendingVersion) {
        setState({
          availableVersion: manifest.version,
          manifestUrl: manifest.manifestUrl,
          phase: "downloaded",
          message: state.autoApplyOnNextStart
            ? `Resources ${manifest.version} are ready and will be applied on next launch.`
            : `Resources ${manifest.version} are ready to apply.`
        });
        return toStatusSnapshot(state);
      }
      if (manifest.version === currentVersion) {
        setState({
          availableVersion: "",
          manifestUrl: manifest.manifestUrl,
          phase: "not-available",
          message: `Resources are up to date (${currentVersion}).`,
          downloadPercent: 0,
          transferredBytes: 0,
          totalBytes: 0
        });
        return toStatusSnapshot(state);
      }

      setState({
        availableVersion: manifest.version,
        manifestUrl: manifest.manifestUrl,
        phase: "available",
        message: `Resources ${manifest.version} are available.`,
        downloadPercent: 0,
        transferredBytes: 0,
        totalBytes: manifest.totalSize
      });
      return toStatusSnapshot(state);
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      log(`[resource-update][error] ${message}`);
      setState({
        phase: "error",
        message: "Failed to check resource updates.",
        lastError: message
      });
      return toStatusSnapshot(state);
    }
  }

  async function downloadUpdate() {
    if (!state.enabled) {
      return toStatusSnapshot(state);
    }

    let manifest;
    try {
      manifest = await getAvailableManifest();
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      log(`[resource-update][error] ${message}`);
      setState({
        phase: "error",
        message: "Failed to load resource manifest.",
        lastError: message
      });
      return toStatusSnapshot(state);
    }

    const currentVersion = state.activeVersion || state.appVersion;
    if (manifest.version === currentVersion) {
      setState({
        availableVersion: "",
        phase: "not-available",
        message: `Resources are up to date (${currentVersion}).`,
        totalBytes: manifest.totalSize,
        downloadPercent: 0,
        transferredBytes: 0
      });
      return toStatusSnapshot(state);
    }

    const stageRoot = path.join(
      updatesRoot,
      `.staging-${manifest.version}-${Date.now()}-${Math.round(Math.random() * 100000)}`
    );
    const targetRoot = getVersionRoot(manifest.version);

    let totalDownloadBytes = 0;
    const downloadDecisions = [];
    for (const entry of manifest.files) {
      const currentPath = resolveCurrentLocalFilePath(entry.path);
      let reuseExisting = false;
      if (currentPath && isExistingFile(currentPath)) {
        try {
          reuseExisting = (await fileSHA256Hex(currentPath)) === entry.sha256;
        } catch {
          reuseExisting = false;
        }
      }
      downloadDecisions.push({
        ...entry,
        currentPath,
        reuseExisting
      });
      if (!reuseExisting) {
        totalDownloadBytes += entry.size;
      }
    }

    let transferredBytes = 0;
    setState({
      phase: "downloading",
      availableVersion: manifest.version,
      manifestUrl: manifest.manifestUrl,
      message: `Downloading resources ${manifest.version}...`,
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: totalDownloadBytes
    });

    try {
      removeDirectory(stageRoot);
      ensureDirectory(stageRoot);

      for (const entry of downloadDecisions) {
        const targetPath = path.join(stageRoot, ...entry.path.split("/"));
        if (entry.reuseExisting && entry.currentPath) {
          copyFileEnsureDir(entry.currentPath, targetPath);
          continue;
        }

        await downloadFile(entry.url, targetPath, entry.sha256, (chunkBytes) => {
          transferredBytes += chunkBytes;
          const percent =
            totalDownloadBytes > 0 ? Math.min(100, (transferredBytes / totalDownloadBytes) * 100) : 100;
          setState({
            phase: "downloading",
            message: `Downloading resources ${manifest.version}...`,
            downloadPercent: percent,
            transferredBytes,
            totalBytes: totalDownloadBytes
          });
        });
      }

      writeFileEnsureDir(
        path.join(stageRoot, MANIFEST_FILE),
        Buffer.from(JSON.stringify(manifest, null, 2), "utf8")
      );

      removeDirectory(targetRoot);
      fs.renameSync(stageRoot, targetRoot);

      state.pendingVersion = manifest.version;
      state.availableVersion = manifest.version;
      state.manifestUrl = manifest.manifestUrl;
      persistState();
      cleanupVersionDirectories();

      setState({
        phase: "downloaded",
        message: state.autoApplyOnNextStart
          ? `Resources ${manifest.version} downloaded. They will be applied on next launch.`
          : `Resources ${manifest.version} downloaded and ready to apply.`,
        downloadPercent: 100,
        transferredBytes: totalDownloadBytes,
        totalBytes: totalDownloadBytes,
        lastError: ""
      });
      log(
        `[resource-update] Downloaded ${manifest.version}. Network transfer ${formatBytes(totalDownloadBytes)}.`
      );
      return toStatusSnapshot(state);
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      log(`[resource-update][error] ${message}`);
      removeDirectory(stageRoot);
      setState({
        phase: "error",
        message: "Failed to download resource update.",
        lastError: message
      });
      return toStatusSnapshot(state);
    }
  }

  async function applyUpdate() {
    if (!state.enabled) {
      return toStatusSnapshot(state);
    }
    if (!state.pendingVersion) {
      return toStatusSnapshot(state);
    }
    if (!isVersionReady(state.pendingVersion)) {
      setState({
        phase: "error",
        message: "Pending resource update is incomplete.",
        lastError: state.pendingVersion
      });
      return toStatusSnapshot(state);
    }

    setState({
      phase: "applying",
      message: `Applying resources ${state.pendingVersion}...`,
      lastError: ""
    });

    try {
      activatePendingVersion();
      syncActiveRoot();
      cleanupVersionDirectories();
      setState({
        phase: "applying",
        message: `Resources ${state.activeVersion} applied. Restarting...`
      });
      app.relaunch();
      app.exit(0);
      return toStatusSnapshot(state);
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      log(`[resource-update][error] ${message}`);
      setState({
        phase: "error",
        message: "Failed to apply resource update.",
        lastError: message
      });
      return toStatusSnapshot(state);
    }
  }

  async function start() {
    if (!state.enabled || !state.autoCheckOnStart) {
      return toStatusSnapshot(state);
    }
    await checkForUpdates();
    if (state.autoDownload && toStatusSnapshot(state).canDownload) {
      await downloadUpdate();
    }
    return toStatusSnapshot(state);
  }

  return {
    prepare,
    start,
    getStatus: () => toStatusSnapshot(state),
    getActiveRoot,
    checkForUpdates,
    downloadUpdate,
    applyUpdate
  };
}

module.exports = {
  initResourceUpdater
};
