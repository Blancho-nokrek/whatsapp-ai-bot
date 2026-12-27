@echo off
title Build WhatsApp AI Studio (.exe)
cd /d "%~dp0\.."
set "PATH=%PATH%;C:\Program Files\nodejs"

echo [INFO] Installing dependencies...
call npm install

echo [INFO] Building standalone Windows .exe (dist\WhatsApp-AI-Studio-Windows.exe)...
call npm run build:win

echo.
echo [DONE] Check the 'dist' folder for WhatsApp-AI-Studio-Windows.exe!
pause
