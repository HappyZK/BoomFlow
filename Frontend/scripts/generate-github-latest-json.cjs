const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      result[key] = next;
      i += 1;
    } else {
      result[key] = "true";
    }
  }
  return result;
}

function readVersion(projectRoot) {
  const confPath = path.join(projectRoot, "src-tauri", "tauri.conf.json");
  const conf = JSON.parse(fs.readFileSync(confPath, "utf8"));
  const version = String(conf.version || "").trim();
  if (!version) {
    throw new Error(`Missing version in ${confPath}`);
  }
  return version;
}

function findNsisInstaller(nsisDir) {
  if (!fs.existsSync(nsisDir)) {
    throw new Error(`NSIS bundle directory not found: ${nsisDir}`);
  }
  const files = fs.readdirSync(nsisDir);
  const setupExe = files.find((name) => /-setup\.exe$/i.test(name));
  if (!setupExe) {
    throw new Error(`No *-setup.exe found in ${nsisDir}`);
  }
  const exePath = path.join(nsisDir, setupExe);
  const sigPath = `${exePath}.sig`;
  return {
    exeName: setupExe,
    exePath,
    sigPath: fs.existsSync(sigPath) ? sigPath : ""
  };
}

function toGitHubReleaseAssetName(fileName) {
  return String(fileName).replace(/\s+/g, ".");
}

function main() {
  const projectRoot = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const version = String(args.version || readVersion(projectRoot)).trim();
  const repo = String(
    args.repo ||
      process.env.GITHUB_REPOSITORY ||
      process.env.BOOMFLOW_GITHUB_REPO ||
      "boooomkoko/BoomFlow"
  )
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const tag = String(args.tag || process.env.GITHUB_REF_NAME || `v${version}`).trim();
  let notes = String(args.notes || "").trim();
  if (!notes && args["notes-file"]) {
    const notesPath = path.resolve(projectRoot, args["notes-file"]);
    if (fs.existsSync(notesPath)) {
      notes = fs.readFileSync(notesPath, "utf8").trim();
    }
  }
  if (!notes) {
    notes = `BoomFlow ${tag}`;
  }
  const nsisDir = path.resolve(
    projectRoot,
    args["nsis-dir"] || path.join("src-tauri", "target", "release", "bundle", "nsis")
  );
  const outPath = path.resolve(projectRoot, args.out || path.join(nsisDir, "latest.json"));

  const { exeName, exePath, sigPath } = findNsisInstaller(nsisDir);
  if (!sigPath) {
    process.stdout.write(
      `[github-ota] Skipping latest.json: no .sig file found for ${exePath} (set TAURI_SIGNING_PRIVATE_KEY secret to enable signed OTA updates).\n`
    );
    return;
  }

  const signature = fs.readFileSync(sigPath, "utf8").trim();
  if (!signature) {
    throw new Error(`Updater signature file is empty: ${sigPath}`);
  }

  const assetName = toGitHubReleaseAssetName(exeName);
  const downloadUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`;
  const manifest = {
    version,
    notes,
    pub_date: new Date().toISOString(),
    platforms: {
      "windows-x86_64": {
        signature,
        url: downloadUrl
      }
    }
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  process.stdout.write(`[github-ota] Wrote ${outPath}\n`);
  process.stdout.write(`[github-ota] Asset URL: ${downloadUrl}\n`);
}

main();
