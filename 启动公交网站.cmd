@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 LTS first.
  pause
  exit /b 1
)
if not exist ".env.local" (
  echo Set BUSONE_CONTACT in .env.local before starting. See README.md.
  pause
  exit /b 1
)
if not exist "node_modules\next\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist ".next\BUILD_ID" (
  call npm run build
  if errorlevel 1 goto failed
)
node scripts/start-local.mjs %1
if errorlevel 1 goto failed
exit /b
:failed
echo Could not start Reggio Bus Live. See the messages above.
pause
exit /b 1
