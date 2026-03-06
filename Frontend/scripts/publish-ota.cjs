const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      continue;
    }
    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      args[key] = "true";
      continue;
    }
    args[key] = next;
    index += 1;
  }
  return args;
}

function trimSlashes(value) {
  return String(value || "").trim().replace(/\/+$/g, "");
}

function normalizeFileName(rawValue) {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) {
    return "";
  }
  let value = trimmed;
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return path.basename(value.replace(/\\/g, "/"));
}

function parseLatestYml(content) {
  const requiredFiles = new Set(["latest.yml"]);
  const lines = String(content || "").split(/\r?\n/);
  let version = "";

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    if (line.startsWith("version:")) {
      version = String(line.slice("version:".length)).trim();
      version = version.replace(/^["']|["']$/g, "");
      continue;
    }
    if (line.startsWith("path:")) {
      const fileName = normalizeFileName(line.slice("path:".length));
      if (fileName) {
        requiredFiles.add(fileName);
      }
      continue;
    }
    if (line.startsWith("- url:")) {
      const fileName = normalizeFileName(line.slice("- url:".length));
      if (fileName) {
        requiredFiles.add(fileName);
      }
      continue;
    }
    if (line.startsWith("url:")) {
      const fileName = normalizeFileName(line.slice("url:".length));
      if (fileName) {
        requiredFiles.add(fileName);
      }
      continue;
    }
    if (line.startsWith("file:")) {
      const fileName = normalizeFileName(line.slice("file:".length));
      if (fileName) {
        requiredFiles.add(fileName);
      }
    }
  }

  if (!version) {
    throw new Error("latest.yml does not contain version field.");
  }
  return {
    version,
    files: Array.from(requiredFiles)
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
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

async function requestJSON(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }
  return { response, payload };
}

function parseExpectedOffset(detail) {
  const match = String(detail || "").match(/expected=(\d+)/);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

async function uploadOneFile(context, filename) {
  const filePath = path.join(context.distDir, filename);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing artifact: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error(`Artifact is not a file: ${filePath}`);
  }

  const fileSHA = await fileSHA256Hex(filePath);
  const initBody = {
    channel: context.channel,
    platform: context.platform,
    arch: context.arch,
    version: context.version,
    filename,
    size: stat.size,
    sha256: fileSHA
  };
  const initResult = await requestJSON(`${context.serverUrl}/api/admin/uploads/init`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${context.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(initBody)
  });
  if (!initResult.response.ok) {
    throw new Error(
      `Init upload failed (${filename}): ${initResult.response.status} ${JSON.stringify(initResult.payload)}`
    );
  }
  const uploadID = String(initResult.payload && initResult.payload.uploadId ? initResult.payload.uploadId : "");
  let serverChunkSize = Number(initResult.payload && initResult.payload.chunkSize);
  if (!uploadID) {
    throw new Error(`Init upload response missing uploadId (${filename}).`);
  }
  if (!Number.isFinite(serverChunkSize) || serverChunkSize <= 0) {
    serverChunkSize = context.chunkSize;
  }
  let offset = Number(initResult.payload && initResult.payload.offset);
  if (!Number.isFinite(offset) || offset < 0) {
    offset = 0;
  }

  const fileHandle = await fs.promises.open(filePath, "r");
  try {
    while (offset < stat.size) {
      const nextChunkSize = Math.min(serverChunkSize, stat.size - offset);
      const buffer = Buffer.alloc(nextChunkSize);
      const readResult = await fileHandle.read(buffer, 0, nextChunkSize, offset);
      if (!readResult.bytesRead) {
        break;
      }
      const chunk = buffer.subarray(0, readResult.bytesRead);
      const start = offset;
      const end = offset + readResult.bytesRead - 1;
      const chunkSHA = sha256Hex(chunk);

      const uploadResult = await requestJSON(`${context.serverUrl}/api/admin/uploads/${uploadID}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${context.token}`,
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "X-Chunk-SHA256": chunkSHA,
          "Content-Type": "application/octet-stream"
        },
        body: chunk
      });

      if (!uploadResult.response.ok) {
        const errorCode =
          uploadResult.payload &&
          uploadResult.payload.error &&
          uploadResult.payload.error.code;
        const detail =
          uploadResult.payload &&
          uploadResult.payload.error &&
          uploadResult.payload.error.detail;
        if (uploadResult.response.status === 409 && errorCode === "OFFSET_MISMATCH") {
          const expectedOffset = parseExpectedOffset(detail);
          if (expectedOffset !== null && expectedOffset >= 0) {
            offset = expectedOffset;
            continue;
          }
        }
        throw new Error(
          `Chunk upload failed (${filename} ${start}-${end}): ${uploadResult.response.status} ${JSON.stringify(uploadResult.payload)}`
        );
      }

      const nextOffset = Number(uploadResult.payload && uploadResult.payload.offset);
      if (!Number.isFinite(nextOffset) || nextOffset <= offset) {
        throw new Error(`Chunk upload returned invalid next offset (${filename}).`);
      }
      offset = nextOffset;
    }
  } finally {
    await fileHandle.close();
  }

  const completeResult = await requestJSON(
    `${context.serverUrl}/api/admin/uploads/${uploadID}/complete`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${context.token}`
      }
    }
  );
  if (!completeResult.response.ok) {
    throw new Error(
      `Complete upload failed (${filename}): ${completeResult.response.status} ${JSON.stringify(completeResult.payload)}`
    );
  }

  process.stdout.write(`Uploaded ${filename} (${(stat.size / (1024 * 1024)).toFixed(2)} MB)\n`);
  return uploadID;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const serverUrl = trimSlashes(args.server || process.env.BOOMSKILL_OTA_SERVER_URL);
  const token = String(args.token || process.env.BOOMSKILL_OTA_ADMIN_TOKEN || "").trim();
  const defaultDistDir = "dist-electron/nsis-web";
  const distDir = path.resolve(
    process.cwd(),
    String(args.dist || process.env.BOOMSKILL_OTA_DIST_DIR || defaultDistDir)
  );
  const channel = String(args.channel || process.env.BOOMSKILL_OTA_CHANNEL || "stable").trim();
  const platform = String(args.platform || process.env.BOOMSKILL_OTA_PLATFORM || "win32").trim();
  const arch = String(args.arch || process.env.BOOMSKILL_OTA_ARCH || "x64").trim();
  const chunkSize = Number(args.chunkSize || process.env.BOOMSKILL_OTA_CHUNK_SIZE || 4 * 1024 * 1024);

  if (!serverUrl) {
    throw new Error("Missing OTA server URL. Use --server or BOOMSKILL_OTA_SERVER_URL.");
  }
  if (!token) {
    throw new Error("Missing OTA admin token. Use --token or BOOMSKILL_OTA_ADMIN_TOKEN.");
  }
  if (!fs.existsSync(distDir)) {
    throw new Error(`dist directory does not exist: ${distDir}`);
  }
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new Error(`Invalid chunk size: ${chunkSize}`);
  }

  let artifactDir = distDir;
  let latestYmlPath = path.join(artifactDir, "latest.yml");
  if (!fs.existsSync(latestYmlPath)) {
    const nestedDir = path.join(distDir, "nsis-web");
    const nestedLatestYmlPath = path.join(nestedDir, "latest.yml");
    if (fs.existsSync(nestedLatestYmlPath)) {
      artifactDir = nestedDir;
      latestYmlPath = nestedLatestYmlPath;
    }
  }
  if (!fs.existsSync(latestYmlPath)) {
    throw new Error(`latest.yml not found in ${distDir}. Build OTA artifacts first.`);
  }
  const latestYml = fs.readFileSync(latestYmlPath, "utf8");
  const parsed = parseLatestYml(latestYml);
  const filesToUpload = parsed.files.map((name) => normalizeFileName(name)).filter(Boolean);
  const uniqueFiles = Array.from(new Set(filesToUpload));
  for (const artifact of uniqueFiles) {
    const target = path.join(artifactDir, artifact);
    if (!fs.existsSync(target)) {
      throw new Error(`latest.yml references missing artifact: ${artifact}`);
    }
  }

  process.stdout.write(
    `Publishing OTA ${parsed.version} (${channel}/${platform}/${arch}) to ${serverUrl}\n`
  );
  process.stdout.write(`Artifacts: ${uniqueFiles.join(", ")}\n`);

  const context = {
    serverUrl,
    token,
    distDir: artifactDir,
    channel,
    platform,
    arch,
    version: parsed.version,
    chunkSize
  };

  const uploadIDs = [];
  for (const fileName of uniqueFiles) {
    const uploadID = await uploadOneFile(context, fileName);
    uploadIDs.push(uploadID);
  }

  const publishResult = await requestJSON(`${serverUrl}/api/admin/releases/publish`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      channel,
      platform,
      arch,
      version: parsed.version,
      uploadIds: uploadIDs
    })
  });
  if (!publishResult.response.ok) {
    throw new Error(
      `Publish failed: ${publishResult.response.status} ${JSON.stringify(publishResult.payload)}`
    );
  }

  process.stdout.write(`Publish success: ${JSON.stringify(publishResult.payload)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});
