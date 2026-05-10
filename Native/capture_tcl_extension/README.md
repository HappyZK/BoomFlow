# BoomFlow Capture Native Extension

Minimal Tcl extension used to validate whether OrCAD Capture can load a native
DLL from BoomFlow resources.

Build:

```powershell
$env:LIB="F:\Cadence\SPB_17.2\tcltk\lib;$env:LIB"
$env:PATH="F:\Cadence\SPB_17.2\tcltk\bin;$env:PATH"
cargo build --release
```

Smoke test with Cadence Tcl:

```tcl
load "path/to/boomflow_capture_native.dll" Boomflowcapture
boomflow_native_ping
```
