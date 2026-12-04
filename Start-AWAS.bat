@echo off
rem AWAS - starts the server and opens the app in the browser. Keep this window open while using AWAS.
title AWAS Server - keep this window open
cd /d "%~dp0"
if "%PORT%"=="" set PORT=3001

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed on this computer.
  echo  Install Node.js 24 LTS ^(or later^) from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\hono" (
  echo  First start: installing the required files. Internet is needed for this one time...
  call npm install
  if errorlevel 1 ( echo  Install failed. & pause & exit /b 1 )
)

if not exist "dist\index.html" (
  echo  Building the app...
  call npm run build
  if errorlevel 1 ( echo  Build failed. & pause & exit /b 1 )
)

echo.
echo  ================================================================
echo   AWAS is starting.  Open in the browser:  http://localhost:%PORT%
echo   Other computers in the office:  http://THIS-PC-IP:%PORT%
echo   Do NOT close this window while AWAS is in use.
echo  ================================================================
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:%PORT%"
rem Node 22 needs the flag to run TypeScript directly; Node 23.6+ does it by itself.
set STRIP=
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do if "%%v"=="22" set STRIP=--experimental-strip-types
node --disable-warning=ExperimentalWarning %STRIP% server/index.ts
echo.
echo  AWAS has stopped.
pause
