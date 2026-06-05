const { spawn } = require("child_process");
const {
  buildProtectedCadenceResources,
  assertProtectedInstallerDoesNotPackagePlainAllegroSources
} = require("./build-protected-cadence-resources.cjs");

function quoteForCmdExe(value) {
  const text = String(value);
  if (!text) {
    return '""';
  }
  if (!/[\s"&<>^|()]/.test(text)) {
    return text;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function withProtectedTauriConfig(args, configPath) {
  const runnerArgsSeparator = args.indexOf("--");
  if (runnerArgsSeparator === -1) {
    return [...args, "--config", configPath];
  }
  return [
    ...args.slice(0, runnerArgsSeparator),
    "--config",
    configPath,
    ...args.slice(runnerArgsSeparator)
  ];
}

function runNpx(projectRoot, args, env) {
  return new Promise((resolve, reject) => {
    const child =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", ["npx", ...args].map(quoteForCmdExe).join(" ")], {
            cwd: projectRoot,
            env,
            stdio: "inherit"
          })
        : spawn("npx", args, {
            cwd: projectRoot,
            env,
            stdio: "inherit"
          });

    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`Protected desktop build terminated by signal: ${signal}`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`Protected desktop build failed with exit code ${code}.`));
        return;
      }
      resolve();
    });
  });
}

async function main() {
  const projectRoot = process.cwd();
  const protectedResources = await buildProtectedCadenceResources(projectRoot);
  const tauriArgs = [
    "tauri",
    "build",
    ...withProtectedTauriConfig(process.argv.slice(2), protectedResources.configPath)
  ];
  const env = {
    ...process.env,
    CI: String(process.env.CI || "true").trim() || "true"
  };

  let buildError = null;
  try {
    await runNpx(projectRoot, tauriArgs, env);
  } catch (error) {
    buildError = error;
  }
  assertProtectedInstallerDoesNotPackagePlainAllegroSources(projectRoot);
  if (buildError) {
    throw buildError;
  }
}

main().catch((error) => {
  process.stderr.write(`${error && error.message ? error.message : String(error)}\n`);
  process.exit(1);
});