@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "SCRIPT_DIR=%CD%"
set "INSTALL_SCR=%SCRIPT_DIR%\install.scr"
set "TEMP_BRD=%SCRIPT_DIR%\BoomSkillTemp.brd"
set "ALLEGRO_EXE="

echo [INFO] BoomSkill installer started.

if not exist "%INSTALL_SCR%" (
  echo [ERROR] Missing install script: "%INSTALL_SCR%"
  pause
  exit /b 2
)

if not "%~1"=="" (
  call :ValidateCandidate "%~1"
  if errorlevel 1 (
    echo [WARN] Ignoring invalid Allegro path argument: "%~1"
  ) else (
    for %%I in ("%~1") do set "ALLEGRO_EXE=%%~fI"
    echo [INFO] Using Allegro from command argument: "%ALLEGRO_EXE%"
  )
)

if not defined ALLEGRO_EXE (
  call :ScanKnownLocations
)

if not defined ALLEGRO_EXE (
  call :PickWithDialog
)

if not defined ALLEGRO_EXE (
  echo [ERROR] No Allegro executable selected.
  pause
  exit /b 3
)

call :ValidateCandidate "%ALLEGRO_EXE%"
if errorlevel 1 (
  echo [ERROR] Selected Allegro executable is invalid: "%ALLEGRO_EXE%"
  pause
  exit /b 4
)

echo [INFO] Running: "%ALLEGRO_EXE%" -s "%INSTALL_SCR%" -nographic "%TEMP_BRD%"
"%ALLEGRO_EXE%" -s "%INSTALL_SCR%" -nographic "%TEMP_BRD%"
set "RET=%ERRORLEVEL%"

if not "%RET%"=="0" (
  echo [ERROR] Allegro install command failed with exit code %RET%.
  pause
  exit /b %RET%
)

if exist "%SCRIPT_DIR%\*.jrl" (
  del /f /q "%SCRIPT_DIR%\*.jrl" >nul 2>&1
)
if exist "%TEMP_BRD%" (
  del /f /q "%TEMP_BRD%" >nul 2>&1
)

echo [OK] BoomSkill install completed.
pause
exit /b 0

:ValidateCandidate
if "%~1"=="" exit /b 1
if not exist "%~1" exit /b 1
for %%I in ("%~1") do (
  if /I not "%%~xI"==".exe" exit /b 1
  if /I not "%%~nxI"=="allegro.exe" exit /b 1
)
exit /b 0

:ScanKnownLocations
echo [INFO] Searching Allegro in known install locations...
for /f "usebackq delims=" %%I in (`
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$patterns=@('C:\Cadence\SPB*\tools\bin\allegro.exe','D:\Cadence\SPB*\tools\bin\allegro.exe','C:\SPB_Data\SPB*\tools\bin\allegro.exe','D:\SPB_Data\SPB*\tools\bin\allegro.exe','C:\Cadence\*\tools\bin\allegro.exe','D:\Cadence\*\tools\bin\allegro.exe'); $items=@(); foreach($p in $patterns){ foreach($f in Get-ChildItem -Path $p -ErrorAction SilentlyContinue){ $v=Split-Path (Split-Path (Split-Path $f.FullName -Parent) -Parent) -Leaf; $items += [PSCustomObject]@{VersionKey=$v; Path=$f.FullName} } }; if($items.Count -gt 0){ $best = $items ^| Sort-Object VersionKey, Path ^| Select-Object -Last 1; $bestPath = [string]$best.Path; $bestPath = $bestPath.Trim(); if($bestPath){ Write-Output $bestPath } }"
`) do (
  set "ALLEGRO_EXE=%%I"
)

if defined ALLEGRO_EXE (
  call :ValidateCandidate "%ALLEGRO_EXE%"
  if errorlevel 1 (
    echo [WARN] Auto-detected path is invalid: "%ALLEGRO_EXE%"
    set "ALLEGRO_EXE="
  ) else (
    echo [INFO] Auto-detected Allegro: "%ALLEGRO_EXE%"
  )
) else (
  echo [WARN] Allegro not found in known directories.
)

if not defined ALLEGRO_EXE (
  echo [INFO] Will open picker because auto-detect did not return a valid allegro.exe.
) else (
  exit /b 0
)
exit /b 0

:PickWithDialog
echo [INFO] Opening file picker for allegro.exe ...
for /f "usebackq delims=" %%I in (`
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.Windows.Forms; $dialog=New-Object System.Windows.Forms.OpenFileDialog; $dialog.Title='Select allegro.exe'; $dialog.Filter='Allegro executable (allegro.exe)|allegro.exe|Executable (*.exe)|*.exe'; if($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){ $p = [string]$dialog.FileName; $p = $p.Trim(); if($p){ Write-Output $p } }"
`) do (
  set "ALLEGRO_EXE=%%I"
)

if defined ALLEGRO_EXE (
  call :ValidateCandidate "%ALLEGRO_EXE%"
  if errorlevel 1 (
    echo [WARN] Selected file is not valid allegro.exe: "%ALLEGRO_EXE%"
    set "ALLEGRO_EXE="
  )
) else (
  echo [WARN] No file selected in picker.
)
exit /b 0

