/**
 * Component Library file cache.
 * Downloads CAD files from the component library server and caches them locally.
 * Cache location: {userData}/component-cache/{componentId}/{originalName}
 */

const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const crypto = require("crypto");

let cacheRoot = "";

function init(userDataPath) {
  cacheRoot = path.join(userDataPath, "component-cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
}

function getCachePath(componentId, filename) {
  return path.join(cacheRoot, String(componentId), filename);
}

function getMetaPath(componentId, filename) {
  return path.join(cacheRoot, String(componentId), filename + ".meta");
}

function readMeta(componentId, filename) {
  const metaPath = getMetaPath(componentId, filename);
  try {
    const raw = fs.readFileSync(metaPath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeMeta(componentId, filename, meta) {
  const metaPath = getMetaPath(componentId, filename);
  fs.mkdirSync(path.dirname(metaPath), { recursive: true });
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
}

/**
 * Download a file from a URL to local cache.
 * Returns the local file path.
 */
async function downloadToCache(serverUrl, fileId, componentId, originalName) {
  const cachedPath = getCachePath(componentId, originalName);
  const downloadUrl = `${serverUrl.replace(/\/+$/, "")}/api/files/${fileId}/download`;

  // Download
  const tmpPath = cachedPath + ".tmp";
  fs.mkdirSync(path.dirname(tmpPath), { recursive: true });

  await new Promise((resolve, reject) => {
    const protocol = downloadUrl.startsWith("https") ? https : http;
    const request = protocol.get(downloadUrl, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        // Follow redirect
        const redirectProtocol = response.headers.location.startsWith("https") ? https : http;
        redirectProtocol.get(response.headers.location, (redirected) => {
          handleResponse(redirected, tmpPath, resolve, reject);
        }).on("error", reject);
        return;
      }
      handleResponse(response, tmpPath, resolve, reject);
    });
    request.on("error", reject);
    request.setTimeout(60000, () => {
      request.destroy();
      reject(new Error("Download timed out"));
    });
  });

  // Compute SHA256
  const hash = crypto.createHash("sha256");
  const content = fs.readFileSync(tmpPath);
  hash.update(content);
  const sha256 = hash.digest("hex");

  // Atomic rename
  if (fs.existsSync(cachedPath)) {
    fs.unlinkSync(cachedPath);
  }
  fs.renameSync(tmpPath, cachedPath);

  // Write meta
  writeMeta(componentId, originalName, {
    sha256,
    fileId,
    downloadedAt: new Date().toISOString(),
    fileSize: content.length
  });

  return { localPath: cachedPath, sha256 };
}

function handleResponse(response, filePath, resolve, reject) {
  if (response.statusCode !== 200) {
    reject(new Error(`Download failed with status ${response.statusCode}`));
    return;
  }
  const fileStream = fs.createWriteStream(filePath);
  response.pipe(fileStream);
  fileStream.on("finish", () => {
    fileStream.close(resolve);
  });
  fileStream.on("error", (err) => {
    fs.unlink(filePath, () => {});
    reject(err);
  });
}

/**
 * Get file from cache or download it.
 * Returns { localPath, sha256 }.
 */
async function ensureCached(serverUrl, fileId, componentId, originalName) {
  const cachedPath = getCachePath(componentId, originalName);
  const meta = readMeta(componentId, originalName);

  // If cached and file exists, return it
  if (meta && fs.existsSync(cachedPath)) {
    return { localPath: cachedPath, sha256: meta.sha256 };
  }

  // Download
  return downloadToCache(serverUrl, fileId, componentId, originalName);
}

module.exports = { init, ensureCached, downloadToCache };
