const { spawn } = require("child_process");

const electronBinary = require("electron");
const env = {
  ...process.env,
  VITE_DEV_SERVER_URL: "http://127.0.0.1:5173"
};

// Ensure Electron starts in app mode even if parent shell set this flag.
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBinary, ["."], {
  stdio: "inherit",
  windowsHide: false,
  env
});

child.on("close", (code, signal) => {
  if (code === null) {
    console.error(`Electron exited with signal ${signal || "unknown"}.`);
    process.exit(1);
    return;
  }
  process.exit(code);
});

