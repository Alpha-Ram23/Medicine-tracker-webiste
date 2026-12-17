@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.13 or newer from https://nodejs.org and reopen this file.
  pause
  exit /b 1
)
if not exist "demo.cjs" (
  echo Run npm ci and npm run release to prepare the offline demo.
  pause
  exit /b 1
)
node demo.cjs --open
if errorlevel 1 pause
