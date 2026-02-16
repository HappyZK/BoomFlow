# GTOpen Desktop (Vue3 + Electron)

This folder is a desktop wrapper for GTOpen SKILL tools.

## Why web can control Allegro here

A pure browser app cannot execute local programs like `allegro.exe` due sandbox rules.
This project uses Electron as a native bridge:

1. Vue (renderer) sends action requests through IPC.
2. Electron main process receives requests.
3. Main process starts Allegro with `-s <temp-script.scr>`.
4. Logs from Allegro stdout/stderr stream back to the Vue panel.

## Commands

```bash
npm install
npm run dev
npm run build
```

`npm run build` creates a Windows installer (`.exe`) under `ui-electron/dist-electron`.

## Actions in UI

- `Install GTOpen`: loads `gtopen_main.il` then runs `gtopen_install`.
- `Load GTOpen`: loads `gtopen_main.il` only.
- `Run skill`: runs custom command after loading `gtopen_main.il`.
