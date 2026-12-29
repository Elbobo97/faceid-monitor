@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Face ID nazorati: o'rnatish
cd /d "%~dp0"
echo.
echo  Face ID nazorati: o'rnatish
echo  ============================
echo.

rem Paket ichidagi Node.js birinchi (internetsiz o'rnatish), bo'lmasa kompyuterdagisi.
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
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
echo Eng oson yo'l: internetsiz paketni (faceid-monitor-...-windows.zip) ishlating, unda Node.js ichida bor.
where winget >nul 2>nul
if errorlevel 1 goto manualnode
set /p ANS="Yoki Node.js LTS ni hozir o'rnataymi (winget, internet kerak)? (ha/yo'q): "
if /i not "%ANS:~0,1%"=="h" goto manualnode
winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
echo Node.js o'rnatildi. Shu oynani yoping va ORNATISH.bat ni qaytadan oching.
pause
exit /b 0
:manualnode
echo https://nodejs.org saytidan LTS versiyasini o'rnating, keyin ORNATISH.bat ni qaytadan oching.
pause
exit /b 1

:deps
if exist "%~dp0node_modules\tsx" (
  echo [1/4] Paketlar joyida.
) else (
  echo [1/4] Kerakli paketlar o'rnatilmoqda ^(internet kerak, 1-2 daqiqa^)...
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 goto xato
)

echo [2/4] Sozlamalar fayli...
node --import tsx src\init.ts
if errorlevel 1 goto xato
for /f %%p in ('node --import tsx src\init.ts --port') do set "PORT=%%p"
set "URL=http://localhost:%PORT%/"

echo [3/4] Ishga tushirish
set /p AUTO="Kompyuter yonganda tizim o'zi ishga tushsinmi? (tavsiya: ha) (ha/yo'q): "
if /i "%AUTO:~0,1%"=="h" (
  echo Administrator ruxsati so'raladi, "Ha" ni bosing...
  powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0windows\avtostart.ps1\"','-Port','%PORT%'"
) else (
  start "Face ID nazorati" /min cmd /k "cd /d ""%~dp0"" && node --import tsx src\main.ts all"
)

rem Ish stolida panel yorlig'i.
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); Set-Content -Encoding ASCII -Path (Join-Path $d 'Face ID nazorati.url') -Value \"[InternetShortcut]`r`nURL=%URL%`r`nIconFile=%SystemRoot%\System32\shell32.dll`r`nIconIndex=170\"" >nul 2>nul

echo [4/4] Brauzerda o'rnatish ustasi ochilmoqda...
set /a N=0
:wait
set /a N+=1
powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 '%URL%health').StatusCode}catch{0}" | findstr 200 >nul
if not errorlevel 1 goto ready
if %N% GEQ 30 goto ready
timeout /t 1 /nobreak >nul
goto wait
:ready
start "" "%URL%ornatish"
echo.
echo Tayyor. Brauzerda tashkilot nomi, ish vaqti va administrator hisobini kiriting,
echo keyin "Qurilmalar" sahifasida "Tarmoqdan qidirish" bilan terminallarni qo'shing.
echo Panel manzili: %URL%   (ish stolida "Face ID nazorati" yorlig'i)
pause
exit /b 0

:xato
echo.
echo Xato chiqdi, yuqoridagi matnga qarang.
pause
exit /b 1
