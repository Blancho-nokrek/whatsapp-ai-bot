@echo off
title WhatsApp AI Personal Assistant (Windows)
cd /d "%~dp0\.."

set "PATH=%PATH%;C:\Program Files\nodejs"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [INFO] Node.js pawa jayni. Winget diye Node.js LTS install korar chesta korchi...
  where winget >nul 2>nul
  if %errorlevel% equ 0 (
    winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    echo [INFO] Node.js install shesh hole ei window bondho kore abar start-windows.bat double-click koro!
    pause
    exit /b 0
  ) else (
    echo [ERROR] Node.js install kora nei! Download from: https://nodejs.org/
    pause
    exit /b 1
  )
)

echo [INFO] Dependencies check/install hocche...
if not exist "node_modules\express" (
  call npm install
)

echo [INFO] Purono bot cholle bondho korchi...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3456" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a >nul 2>nul
)

echo [INFO] WhatsApp AI Bot Software chalu hocche...
echo [INFO] Dashboard: http://localhost:3456
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3456"
node index.js
pause
