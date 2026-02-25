# IPC Bridge Implementation Checklist

## References (Project DOC)
- `Doc/skill语言API_ipc函数定义_16.3.pdf`
- Key pages used in this checklist:
  - p18: `cdsServIpc` installation/search-path requirement.
  - p25-p27: `ipcBeginProcess` behavior and parent/child stdin/stdout/stderr model.
  - p26, p35: `ipcIsAliveProcess` for child process health.
  - p42-p45: `ipcSkillProcess` command/result channel model.
  - p14: callback handler execution model (top-level dispatch).

## Must-Have Requirements
- IPC availability check:
  - `ipcBeginProcess` and `ipcIsAliveProcess` must exist before trigger-mode watcher startup.
- Trigger-first transport:
  - Use `ipcBeginProcess(...)` to keep a long-lived watcher child process.
  - Watcher reports only request events; command execution is done in parent SKILL process.
- Callback safety:
  - Keep stdout callback lightweight (set pending flag + schedule drain), avoid heavy direct execution in callback.
- Health and recovery:
  - Track watcher liveness with `ipcIsAliveProcess`.
  - Auto-restart watcher on unexpected child exit.
  - If watcher cannot start, fallback to timer polling mode.
- Session-ready signal:
  - Keep `bridge.ready` heartbeat fresh while watcher is alive to avoid stale "offline" detection.

## Should-Have Requirements
- Stale command handling:
  - Keep `bridge.cmd` single-consumer, process-to-ack flow unchanged.
- Fallback compatibility:
  - Timer fallback must continue to process pending commands and keep `bridge.ready` updated.
- User-facing diagnostics:
  - On IPC unavailable, log explicit hint about `cdsServIpc` requirement.

## Current Implementation Mapping
- `Code/boomskill_bridge.il`
  - Added IPC capability/liveness checks: `boomskill_bridge_ipc_available`, `boomskill_bridge_is_watcher_alive`.
  - Added lightweight drain scheduling: `boomskill_bridge_schedule_drain`, `boomskill_bridge_process_drain_cb`.
  - Updated watcher stdout handling to queue requests instead of immediate heavy execution.
  - Updated watcher script to:
    - event-trigger on `bridge.cmd` changes,
    - maintain local heartbeat to `bridge.ready` every 2 seconds,
    - avoid frequent READY stdout spam.
  - Added watcher auto-restart callback and fallback failover path.
  - Updated init flow to recover stale watcher state and initialize bridge runtime fields.

## Manual Verification
1. In Allegro, load `boomskill_bridge.il` once and verify no parser warnings.
2. Confirm log contains watcher start and bridge ready messages.
3. Trigger a bridge command from Electron and verify ack is returned without timer fallback.
4. Kill watcher child process manually and verify auto-restart log appears.
5. Temporarily simulate IPC unavailable and verify timer fallback starts with clear hint.
