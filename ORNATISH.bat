@echo off
chcp 65001 >nul
title Face ID nazorati: o'rnatish
cd /d "%~dp0"
echo.
echo  Face ID nazorati: o'rnatish
echo  ============================
echo.

rem 1. Node.js
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 goto oldnode
goto deps

:nonode
echo Node.js topilmadi.
goto offernode
:oldnode
echo Node.js 22.13 yoki yangisi kerak. Hozirgi versiya:
node -v
:offernode
where winget >nul 2>nul
if errorlevel 1 goto manualnode
set /p ANS="Node.js LTS ni hozir o'rnataymi (winget orqali, internet kerak)? (ha/yo'q): "
if /i not "%ANS:~0,1%"=="h" goto manualnode
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
echo.
echo Node.js o'rnatildi. Shu oynani yoping va ORNATISH.bat ni qaytadan oching.
pause
exit /b 0
:manualnode
echo https://nodejs.org saytidan LTS versiyasini o'rnating, keyin ORNATISH.bat ni qaytadan oching.
pause
exit /b 1

:deps
echo [1/4] Kerakli paketlar o'rnatilmoqda (internet kerak, 1-2 daqiqa)...
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto xato

echo [2/4] Sozlamalar fayli...
call npm run -s init
if errorlevel 1 goto xato

echo [3/4] Ishga tushirish
set /p AUTO="Kompyuter yonganda tizim o'zi ishga tushsinmi? (tavsiya: ha) (ha/yo'q): "
if /i "%AUTO:~0,1%"=="h" (
  echo Administrator ruxsati so'raladi, "Ha" ni bosing...
  powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0windows\avtostart.ps1\"'"
) else (
  start "Face ID nazorati" cmd /k "cd /d ""%~dp0"" && npm start"
)

echo [4/4] Brauzerda o'rnatish ustasi ochilmoqda...
timeout /t 6 /nobreak >nul
start "" http://localhost:8090/ornatish
echo.
echo Tayyor. Brauzerda tashkilot nomi, ish vaqti va administrator hisobini kiriting,
echo keyin "Qurilmalar" sahifasida Face ID terminallarini qo'shing.
echo Panel manzili: http://localhost:8090/
pause
exit /b 0

:xato
echo.
echo Xato chiqdi, yuqoridagi matnga qarang.
pause
exit /b 1
