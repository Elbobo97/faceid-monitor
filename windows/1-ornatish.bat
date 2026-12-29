@echo off
chcp 65001 >nul
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js topilmadi. https://nodejs.org dan 22 LTS yoki yangisini o'rnating, keyin qayta urining.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 22.13 yoki yangisi kerak. Hozirgi versiya:
  node -v
  pause
  exit /b 1
)
call npm ci --omit=dev --no-audit --no-fund
if errorlevel 1 goto xato
call npm run -s setup
if errorlevel 1 goto xato
echo.
echo Terminallar tekshirilmoqda...
call npm run -s check
pause
exit /b 0
:xato
echo Xato chiqdi, yuqoridagi matnga qarang.
pause
exit /b 1
