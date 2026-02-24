# BoomSkill Desktop (React + Electron)

This folder is a desktop wrapper for BoomSkill SKILL tools.

## Why web can control Allegro here

A pure browser app cannot execute local programs like `allegro.exe` due sandbox rules.
This project uses Electron as a native bridge:

1. React (renderer) sends action requests through IPC.
2. Electron main process receives requests.
3. Main process starts Allegro with `-s <temp-script.scr>`.
4. Logs from Allegro stdout/stderr stream back to the renderer panel.

## Commands

```bash
npm install
npm run dev
npm run build
npm run build:portable
npm run build:nsis
npm run build:dir
```

`npm run build` creates a no-install portable executable under `ui-electron/dist-electron` (double-click to run).
`npm run build:portable` is an alias of `npm run build`.
`npm run build:nsis` creates an installer build (installed app startup is usually faster than portable mode).
`npm run build:dir` is a faster packaging mode for local verification (outputs unpacked app, no installer/portable bundling).

Build optimization in this branch:
- Electron packaging uses `compression=store` (faster build, larger output file).
- `npmRebuild=false` to skip unnecessary dependency rebuild during packaging.
- Electron binaries download from `https://npmmirror.com/mirrors/electron/` (avoids GitHub timeout issues in restricted networks).

## Actions in UI

- `Install BoomSkill`: loads `boomskill_main.il` then runs `boomskill_install`.
- `Load BoomSkill`: loads `boomskill_main.il` only.
- Startup optimization: `boomskill_main.il` now acts as a lightweight bridge shell, and `boomskill_code.il` is lazy-loaded on first feature/API execution.
- `Run skill`: supports `Command` and inline `Script` modes.
  - `Command` mode can run function-style expressions directly in active Allegro session via bridge.
  - `Script` mode sends SKILL text from UI, writes a temp `.il`, and executes by bridge/API load.
  - Execution strategy supports `Auto (bridge first)`, `Bridge only`, `Spawn new Allegro`.
- `Logo Silk (No SKILL Form)`: place logo from text or BMP using Electron-side parameters (`layer`, `size`, `negative`) without opening Allegro form windows. Text-to-BMP conversion is now done in Electron renderer (no PowerShell/cmd popup). Default placement mode is cursor pick in the open Allegro canvas (optional `X/Y` fixed placement is also available).
- Runtime safeguard: Electron main process now rejects legacy Allegro-side text conversion (`boomskill_Logo_ApplyText`) to avoid any cmd/PowerShell popup. Text mode must go through renderer JS conversion first.

## Use Existing Allegro Session

- On app open and before each logo action, Electron checks whether Allegro is already running.
- If Allegro is running and BoomSkill bridge is active, logo commands run in the current open Allegro project/session.
- If Allegro is running but bridge is offline, run `Load BoomSkill` in that Allegro session (or install + restart Allegro) and retry.
