@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo Panel: http://localhost:8090/   To'xtatish: Ctrl+C
call npm start
pause
