@echo off
chcp 65001 >nul
title Mooncarft - Minecraft 开服控制台
cd /d "%~dp0"
echo.
echo   ==========================================
echo      Mooncarft  -  Minecraft 开服控制台
echo   ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [!] 未检测到 Node.js，请先安装 Node.js 18 或更高版本：
  echo       https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo   [*] 首次运行，正在安装依赖，请稍候...
  call npm install --no-audit --no-fund
)

echo   [*] 正在启动 Mooncarft...
echo.
start "" http://127.0.0.1:45810
node server\index.js
pause
