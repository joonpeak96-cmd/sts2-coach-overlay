@echo off
setlocal
cd /d "%~dp0"

if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
  set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
)

where node >nul 2>&1
if errorlevel 1 (
  echo [Spire Coach] Node.js was not found on PATH.
  pause
  exit /b 1
)

if not exist "%~dp0dist\index.html" (
  echo [Spire Coach] Building application bundle...
  call npm.cmd run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

echo [Spire Coach] Starting read-only Save Bridge on http://127.0.0.1:43821 ...
start "Spire Coach Save Bridge" /min cmd /c "set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH% && node server\bridge.mjs"

echo [Spire Coach] Starting Web Companion on http://127.0.0.1:4173/?bridge=1 ...
start "Spire Coach Web Companion" /min cmd /c "set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH% && npx.cmd vite preview --host 127.0.0.1 --port 4173"

timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4173/?bridge=1"
exit /b 0
