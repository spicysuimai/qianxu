@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>&1
if errorlevel 1 (
  echo This tool requires Node.js 24 or newer.
  pause
  exit /b 1
)
node start.mjs --open
if errorlevel 1 pause
