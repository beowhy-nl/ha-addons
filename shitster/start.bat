@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js ontbreekt. Installeer het via https://nodejs.org en start dit opnieuw.
  pause
  exit /b 1
)
node server.js
pause
