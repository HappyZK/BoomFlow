# ipcSkillProcess Daemon Bridge (No `bridge.cmd`) PoC

## Goal
Build a minimal communication path without the `bridge.cmd` file mailbox:

`Electron (or test client) -> local socket/pipe daemon -> ipcSkillProcess (fd3/fd4) -> Allegro SKILL`

This is an experiment-only bridge and does not replace the current stable bridge yet.

## Folder
- `experiments/ipcskill-daemon-bridge/ipcskill-daemon.js`
- `experiments/ipcskill-daemon-bridge/client-smoke.js`
- `experiments/ipcskill-daemon-bridge/allegro_poc.il`

## Protocol
Daemon uses JSON Lines over one local connection.

Request examples:
```json
{"id":"1","type":"ping"}
{"id":"2","type":"eval","expr":"(axlGetVersion t)","timeoutMs":5000}
{"id":"3","type":"shutdown"}
```

Response examples:
```json
{"id":"1","ok":true,"type":"ping","ts":1730000000000,"skillChannel":"attached"}
{"id":"2","ok":true,"type":"eval","result":"(\"17.4-2024 S013\")"}
{"id":"2","ok":false,"type":"eval","error":"EVAL_FAILED","detail":"skill_eval_timeout"}
```

## How to run (Allegro side)
1. In Allegro CIW, load PoC IL:
```skill
load("z:/Code/BoomSkill/experiments/ipcskill-daemon-bridge/allegro_poc.il")
```
2. Start daemon from Allegro:
```skill
boomskill_poc_start("boomskill-ipcskill-poc")
```
Or run command: `BoomSkillPocStart`.

3. Check status:
```skill
boomskill_poc_status()
```

## How to test from tool side
Ping:
```powershell
node experiments/ipcskill-daemon-bridge/client-smoke.js --pipe boomskill-ipcskill-poc --ping
```

Eval:
```powershell
node experiments/ipcskill-daemon-bridge/client-smoke.js --pipe boomskill-ipcskill-poc --eval "(axlGetVersion t)"
```

Shutdown:
```powershell
node experiments/ipcskill-daemon-bridge/client-smoke.js --pipe boomskill-ipcskill-poc --shutdown
```

## Notes and limitations
- This PoC currently assumes one in-flight eval at a time.
- fd4 result framing is treated as "quiet-period complete" (`idleMs`) and may need stronger framing for production.
- No auth/encryption is implemented because this is local-machine IPC only (experiment scope).
- Main app is not switched to this path yet.

## Next step
If this PoC is stable in your Allegro environment, next phase is to add this as a selectable transport in `ui-electron/electron/main.cjs` and keep current bridge as fallback during migration.
