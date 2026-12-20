@echo off
setlocal
cd /d "%~dp0"

REM Ensure Node.js is on PATH even before restarting Explorer
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
)

where node >nul 2>&1
if errorlevel 1 (
  echo [Spire Coach] Node.js was not found on PATH.
  echo Install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo [Spire Coach] Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo [Spire Coach] Dependency installation failed.
    pause
    exit /b 1
  )
)

if not exist "%~dp0dist\index.html" (
  echo [Spire Coach] Building application bundle...
  call npm.cmd run build
  if errorlevel 1 (
    echo [Spire Coach] Build failed.
    pause
    exit /b 1
  )
)

REM Tune Ollama for fast, low-RAM CPU play alongside Slay the Spire 2
set "OLLAMA_NUM_PARALLEL=1"
set "OLLAMA_MAX_LOADED_MODELS=1"
set "OLLAMA_KEEP_ALIVE=30m"

echo [Spire Coach] Launching Always-On-Top Slim Overlay...
echo Hotkeys: Ctrl+Shift+S (Ollama Scan Screen) ^| Ctrl+Shift+O (Show/Hide) ^| Ctrl+Shift+L (Click-Through Lock)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0electron\main.mjs"
exit /b 0
