# cdsServIpc Trigger Experiment

## Goal
Check whether `cdsServIpc.exe` can provide a trigger-style control channel, especially for an already-running Allegro session.

## Environment
- Binary: `D:\Cadence\SPB_17.2\tools\bin\cdsServIpc.exe`
- Workspace: `experiments/cdsservipc-trigger`
- Main probe script: `experiments/cdsservipc-trigger/protocol-lab.js`

## Quick Repro
1. Probe stdout/stderr/exit frames:
   - `node experiments/cdsservipc-trigger/protocol-lab.js --cmd "cmd /c echo OUT && echo ERR 1>&2" --duration 2500`
2. Probe stdin injection:
   - `node experiments/cdsservipc-trigger/protocol-lab.js --cmd "cmd /c z:\Code\BoomSkill\experiments\cdsservipc-trigger\stdin-echo.cmd" --duration 3000 --send-payload 0x7dc:ABC`
3. Probe control frames:
   - `node experiments/cdsservipc-trigger/protocol-lab.js --cmd "cmd /c z:\Code\BoomSkill\experiments\cdsservipc-trigger\stdin-echo.cmd" --duration 5000 --send-pair 0x7f2:0`
   - Same test for `0x7f4` and `0x7fb`.

## Protocol Map (observed)
- `0x00000001` pair frame from `cdsServIpc` with child PID in word2.
- `0x000007db` payload frame: child stdout bytes.
- `0x000007e5` payload frame: child stderr bytes.
- `0x000007f1` pair frame: child exit status in word2.
- `0x000007dc` payload frame (client -> `cdsServIpc`): forwarded to child stdin.
- `0x000007f2`, `0x000007f4`, `0x000007fb` pair frames (client -> `cdsServIpc`): immediate session/control-close behavior (process exits quickly in blocked-stdin test).

## `-k` / `-j` Findings
- `-x` is effectively required in this standalone usage.
  - Without `-x`, process prints usage and exits with code `1`.
- `-k` behaves like a flag (`-k`), not a `-k <value>` pair.
- `-j <in> <out>` is accepted but does not change the core behavior in this test harness.
- With `-k/-j/-x`, behavior is still "spawn child and proxy IO/status", not "attach to existing Allegro session".

## What This Means
- We can trigger/control a child process launched by `cdsServIpc`.
- We do not yet have evidence that `cdsServIpc` alone can attach to and control an already-running Allegro instance without the full Cadence-side parent/session plumbing.
- So this is not yet a drop-in replacement for in-session SKILL trigger bridge.

## Files
- `experiments/cdsservipc-trigger/protocol-lab.js`
- `experiments/cdsservipc-trigger/fuzz-stdin-code.js`
- `experiments/cdsservipc-trigger/sniff-cdsservipc.js`
- `experiments/cdsservipc-trigger/stdin-echo.cmd`
- `experiments/cdsservipc-trigger/sniff-results.txt`
