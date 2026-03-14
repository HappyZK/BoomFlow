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

function trim(value) {
  return String(value || "").trim();
}

function sanitizeFileName(value) {
  return String(value || "")
    .replace(/[^0-9A-Za-z._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

function normalizeVersionLabel(value) {
  const normalized = trim(value);
  if (!normalized) {
    return "";
  }
  if (!/^[0-9A-Za-z._+-]+$/.test(normalized)) {
    return "";
  }
  if (normalized === "." || normalized === "..") {
    return "";
  }
  return normalized;
}

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function timestampUTC() {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mi = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}${hh}${mi}${ss}`;
}

function defaultResourceVersion(appVersion) {
  return `${trim(appVersion) || "0.0.0"}-r${timestampUTC()}`;
}

function collectFiles(rootDir, prefix, output) {
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    const relativePath = `${prefix}/${entry.name}`.replace(/\\/g, "/");
    if (entry.isDirectory()) {
      collectFiles(fullPath, relativePath, output);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    output.push({
      sourcePath: fullPath,
      relativePath
    });
  }
}

function createArtifactName(relativePath) {
  const normalizedPath = relativePath.replace(/\\/g, "/");
  const pathHash = sha256Hex(Buffer.from(normalizedPath, "utf8")).slice(0, 16);
  const baseName = sanitizeFileName(path.basename(normalizedPath)) || "file";
  return `res-${pathHash}-${baseName}`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();
  const packageJSONPath = path.join(cwd, "package.json");
  const packageJSON = JSON.parse(fs.readFileSync(packageJSONPath, "utf8"));
  const appVersion = trim(args.appVersion || process.env.BOOMSKILL_RESOURCE_OTA_APP_VERSION) || trim(packageJSON.version) || "0.0.0";
  const minAppVersion = trim(args.minAppVersion || process.env.BOOMSKILL_RESOURCE_OTA_MIN_APP_VERSION) || appVersion;
  const rawVersion =
    trim(args.version || process.env.BOOMSKILL_RESOURCE_OTA_VERSION) || defaultResourceVersion(appVersion);
  const version = normalizeVersionLabel(rawVersion);
  const outputDir = path.resolve(
    cwd,
    trim(args.out || process.env.BOOMSKILL_RESOURCE_OTA_DIST_DIR) || "dist-resource-ota"
  );
  const distDir = path.resolve(cwd, trim(args.dist || process.env.BOOMSKILL_RESOURCE_DIST_DIR) || "dist");
  const codeDir = path.resolve(cwd, trim(args.code || process.env.BOOMSKILL_RESOURCE_CODE_DIR) || "..\\Cadence");

  if (!fs.existsSync(distDir)) {
    throw new Error(`Renderer dist directory does not exist: ${distDir}`);
  }
  if (!fs.existsSync(codeDir)) {
    throw new Error(`Code directory does not exist: ${codeDir}`);
  }
  if (!version) {
    throw new Error(`Invalid resource OTA version: ${rawVersion}`);
  }

  const files = [];
  collectFiles(distDir, "dist", files);
  collectFiles(codeDir, "Cadence", files);
  if (!files.length) {
    throw new Error("No resource files found.");
  }

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  let totalSize = 0;
  const manifestFiles = [];
  for (const file of files) {
    const content = fs.readFileSync(file.sourcePath);
    const size = content.length;
    const sha256 = sha256Hex(content);
    const artifact = createArtifactName(file.relativePath);
    fs.writeFileSync(path.join(outputDir, artifact), content);
    manifestFiles.push({
      path: file.relativePath,
      artifact,
      size,
      sha256
    });
    totalSize += size;
  }

  manifestFiles.sort((left, right) => left.path.localeCompare(right.path));

  const manifest = {
    kind: "boomskill-resource-manifest",
    version,
    appVersion,
    minAppVersion,
    generatedAt: new Date().toISOString(),
    totalSize,
    files: manifestFiles
  };
  fs.writeFileSync(
    path.join(outputDir, "resource-manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );

  const latestYmlLines = [
    `version: ${version}`,
    "path: resource-manifest.json",
    "files:",
    "  - url: resource-manifest.json",
    ...manifestFiles.map((entry) => `  - url: ${entry.artifact}`),
    ""
  ];
  fs.writeFileSync(path.join(outputDir, "latest.yml"), latestYmlLines.join("\n"), "utf8");

  process.stdout.write(
    `Built resource OTA ${version} (appVersion=${appVersion}, minAppVersion=${minAppVersion}) with ${manifestFiles.length} files into ${outputDir}\n`
  );
  process.stdout.write(`Total resource payload: ${(totalSize / (1024 * 1024)).toFixed(2)} MB\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
}
