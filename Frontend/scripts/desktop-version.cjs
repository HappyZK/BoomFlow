const fs = require("fs");
const path = require("path");

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function trim(value) {
  return String(value || "").trim();
}

function validateVersion(version) {
  const normalized = trim(version);
  if (!SEMVER_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid desktop version: ${JSON.stringify(version)}\n` +
        "Expected a semver string such as 0.1.2 or 0.1.2-beta.1"
    );
  }
  return normalized;
}

function getPaths(projectRoot) {
  return {
    packageJson: path.join(projectRoot, "package.json"),
    packageLock: path.join(projectRoot, "package-lock.json"),
    cargoToml: path.join(projectRoot, "src-tauri", "Cargo.toml"),
    tauriConf: path.join(projectRoot, "src-tauri", "tauri.conf.json")
  };
}

function readJSON(targetPath) {
  return JSON.parse(fs.readFileSync(targetPath, "utf8"));
}

function writeJSON(targetPath, value) {
  fs.writeFileSync(targetPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function readCargoPackageVersion(targetPath) {
  const content = fs.readFileSync(targetPath, "utf8");
  const match = content.match(/^(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m);
  if (!match) {
    throw new Error(`Failed to find package version in ${targetPath}`);
  }
  return match[2];
}

function writeCargoPackageVersion(targetPath, version) {
  const content = fs.readFileSync(targetPath, "utf8");
  const next = content.replace(
    /^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m,
    `$1${version}$2`
  );
  if (next === content) {
    return;
  }
  fs.writeFileSync(targetPath, next, "utf8");
}

function collectDesktopVersions(projectRoot) {
  const paths = getPaths(projectRoot);
  const packageJson = readJSON(paths.packageJson);
  const packageLock = readJSON(paths.packageLock);
  const tauriConf = readJSON(paths.tauriConf);

  return {
    packageJson: trim(packageJson.version),
    packageLock: trim(packageLock.version),
    packageLockRoot:
      packageLock.packages && packageLock.packages[""]
        ? trim(packageLock.packages[""].version)
        : "",
    cargoToml: trim(readCargoPackageVersion(paths.cargoToml)),
    tauriConf: trim(tauriConf.version)
  };
}

function assertDesktopVersionsAligned(projectRoot) {
  const versions = collectDesktopVersions(projectRoot);
  const expected = versions.packageJson;
  const mismatches = Object.entries(versions)
    .filter(([name, value]) => name !== "packageJson" && trim(value) !== expected)
    .map(([name, value]) => `${name}=${value || "<empty>"}`);

  if (mismatches.length > 0) {
    throw new Error(
      "Desktop version fields are out of sync.\n" +
        `packageJson=${expected}\n` +
        mismatches.join("\n") +
        "\nRun `npm run build:desktop:signed` to set the version interactively."
    );
  }
  return expected;
}

function syncDesktopVersion(projectRoot, version) {
  const targetVersion = validateVersion(version);
  const paths = getPaths(projectRoot);

  const packageJson = readJSON(paths.packageJson);
  packageJson.version = targetVersion;
  writeJSON(paths.packageJson, packageJson);

  const packageLock = readJSON(paths.packageLock);
  packageLock.version = targetVersion;
  if (packageLock.packages && packageLock.packages[""]) {
    packageLock.packages[""].version = targetVersion;
  }
  writeJSON(paths.packageLock, packageLock);

  const tauriConf = readJSON(paths.tauriConf);
  tauriConf.version = targetVersion;
  writeJSON(paths.tauriConf, tauriConf);

  writeCargoPackageVersion(paths.cargoToml, targetVersion);
}

module.exports = {
  trim,
  validateVersion,
  assertDesktopVersionsAligned,
  collectDesktopVersions,
  syncDesktopVersion
};
