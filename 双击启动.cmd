@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 24 or later and restart.
  pause
  exit /b 1
)
set "PORT=4318"
if not exist "dist\build\h5\index.html" (
  if not exist "node_modules\.bin\uni.cmd" (
    call npm ci
    if errorlevel 1 goto failed
  )
  call npm run build:h5
  if errorlevel 1 goto failed
)
node scripts\launch.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo The local demo could not be started. See the message above.
pause
exit /b 1