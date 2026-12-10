const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { trim, assertDesktopVersionsAligned } = require("./desktop-version.cjs");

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
  return trim(value).replace(/\/+$/g, "");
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

function updaterArtifactPriority(name) {
  const lowerName = String(name || "").toLowerCase();
  if (lowerName.endsWith(".nsis.zip")) return 0;
  if (lowerName.endsWith(".msi.zip")) return 1;
  if (lowerName.endsWith("-setup.exe")) return 2;
  if (lowerName.endsWith(".exe")) return 3;
  return 10;
}

function findUpdaterArtifacts(artifactDir) {
  const fileNames = fs
    .readdirSync(artifactDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
  const fileNameSet = new Set(fileNames.map((name) => name.toLowerCase()));
  const candidates = [];

  for (const fileName of fileNames) {
    if (!fileName.toLowerCase().endsWith(".sig")) {
      continue;
    }
    const artifactName = fileName.slice(0, -4);
    if (!artifactName || !fileNameSet.has(artifactName.toLowerCase())) {
      continue;
    }
    candidates.push({
      artifactName,
      signatureName: fileName
    });
  }

  candidates.sort((left, right) => {
    const priorityDiff =
      updaterArtifactPriority(left.artifactName) - updaterArtifactPriority(right.artifactName);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    return left.artifactName.localeCompare(right.artifactName);
  });

  return candidates[0] || null;
}

async function uploadOneFile(context, filename) {
  const filePath = path.join(context.artifactDir, filename);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing artifact: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error(`Artifact is not a file: ${filePath}`);
  }

  const fileSHA = await fileSHA256Hex(filePath);
  const initResult = await requestJSON(`${context.serverUrl}/api/admin/uploads/init`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${context.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      channel: context.channel,
      platform: context.platform,
      arch: context.arch,
      version: context.version,
      filename,
      size: stat.size,
      sha256: fileSHA
    })
  });
  if (!initResult.response.ok) {
    throw new Error(
      `Init upload failed (${filename}): ${initResult.response.status} ${JSON.stringify(initResult.payload)}`
    );
  }

  const uploadID = trim(initResult.payload?.uploadId);
  let chunkSize = Number(initResult.payload?.chunkSize);
  let offset = Number(initResult.payload?.offset);
  if (!uploadID) {
    throw new Error(`Init upload response missing uploadId (${filename}).`);
  }
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    chunkSize = context.chunkSize;
  }
  if (!Number.isFinite(offset) || offset < 0) {
    offset = 0;
  }

  const fileHandle = await fs.promises.open(filePath, "r");
  try {
    while (offset < stat.size) {
      const nextChunkSize = Math.min(chunkSize, stat.size - offset);
      const buffer = Buffer.alloc(nextChunkSize);
      const readResult = await fileHandle.read(buffer, 0, nextChunkSize, offset);
      if (!readResult.bytesRead) {
        break;
      }
      const chunk = buffer.subarray(0, readResult.bytesRead);
      const start = offset;
      const end = offset + readResult.bytesRead - 1;

      const uploadResult = await requestJSON(`${context.serverUrl}/api/admin/uploads/${uploadID}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${context.token}`,
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "X-Chunk-SHA256": sha256Hex(chunk),
          "Content-Type": "application/octet-stream"
        },
        body: chunk
      });

      if (!uploadResult.response.ok) {
        const errorCode = uploadResult.payload?.error?.code;
        const detail = uploadResult.payload?.error?.detail;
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

      const nextOffset = Number(uploadResult.payload?.offset);
      if (!Number.isFinite(nextOffset) || nextOffset <= offset) {
        throw new Error(`Chunk upload returned invalid next offset (${filename}).`);
      }
      offset = nextOffset;
    }
  } finally {
    await fileHandle.close();
  }

  const completeResult = await requestJSON(`${context.serverUrl}/api/admin/uploads/${uploadID}/complete`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${context.token}`
    }
  });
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
  assertDesktopVersionsAligned(process.cwd());
  const packageJSON = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")
  );

  const serverUrl = trimSlashes(
    args.server ||
      process.env.BOOMFLOW_OTA_SERVER_URL ||
      process.env.BOOMFLOW_RESOURCE_OTA_SERVER_URL ||
      "https://ota.flow.boooom.cn"
  );
  const token = trim(
    args.token ||
      process.env.BOOMFLOW_OTA_ADMIN_TOKEN ||
      process.env.BOOMFLOW_RESOURCE_OTA_ADMIN_TOKEN
  );
  const artifactDir = path.resolve(
    process.cwd(),
    trim(args.artifactDir || process.env.BOOMFLOW_TAURI_OTA_ARTIFACT_DIR) ||
      "src-tauri/target/release/bundle/nsis"
  );
  const channel = trim(args.channel || process.env.BOOMFLOW_TAURI_OTA_CHANNEL || "stable");
  const platform = trim(args.platform || process.env.BOOMFLOW_TAURI_OTA_PLATFORM || "windows");
  const arch = trim(args.arch || process.env.BOOMFLOW_TAURI_OTA_ARCH || "x86_64");
  const version = trim(args.version || process.env.BOOMFLOW_TAURI_OTA_VERSION || packageJSON.version);
  let notes = trim(args.notes || process.env.BOOMFLOW_TAURI_OTA_NOTES);
  const notesFileArg = trim(
    args["notes-file"] || args.notesFile || process.env.BOOMFLOW_TAURI_OTA_NOTES_FILE
  );
  if (!notes && notesFileArg) {
    const notesPath = path.resolve(process.cwd(), notesFileArg);
    if (fs.existsSync(notesPath)) {
      notes = fs.readFileSync(notesPath, "utf8").replace(/\r\n/g, "\n").trim();
    }
  }
  const chunkSize = Number(
    args.chunkSize ||
      process.env.BOOMFLOW_TAURI_OTA_CHUNK_SIZE ||
      process.env.BOOMFLOW_RESOURCE_OTA_CHUNK_SIZE ||
      4 * 1024 * 1024
  );

  if (!serverUrl) {
    throw new Error("Missing OTA server URL. Use --server or BOOMFLOW_OTA_SERVER_URL.");
  }
  if (!token) {
    throw new Error("Missing OTA admin token. Use --token or BOOMFLOW_OTA_ADMIN_TOKEN.");
  }
  if (!version) {
    throw new Error("Missing desktop app version. Use --version or package.json version.");
  }
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new Error(`Invalid chunk size: ${chunkSize}`);
  }
  if (!fs.existsSync(artifactDir)) {
    throw new Error(`Artifact directory does not exist: ${artifactDir}`);
  }

  const updaterArtifacts = findUpdaterArtifacts(artifactDir);
  if (!updaterArtifacts) {
    throw new Error(
      `No signed updater artifact pair found in ${artifactDir}. Expected files like *.nsis.zip and *.nsis.zip.sig`
      + " or *-setup.exe and *-setup.exe.sig"
    );
  }

  const filesToUpload = [updaterArtifacts.artifactName, updaterArtifacts.signatureName];
  process.stdout.write(
    `Publishing desktop OTA ${version} (${channel}/${platform}/${arch}) to ${serverUrl}\n`
  );
  process.stdout.write(`Artifacts: ${filesToUpload.join(", ")}\n`);

  const context = {
    serverUrl,
    token,
    artifactDir,
    channel,
    platform,
    arch,
    version,
    chunkSize
  };

  const uploadIDs = [];
  for (const fileName of filesToUpload) {
    uploadIDs.push(await uploadOneFile(context, fileName));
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
      version,
      notes,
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
  process.stderr.write(`${error?.message || String(error)}\n`);
  process.exit(1);
});
