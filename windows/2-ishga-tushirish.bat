@echo off
chcp 65001 >nul
cd /d "%~dp0.."
if exist "%~dp0..\node\node.exe" set "PATH=%~dp0..\node;%PATH%"
echo Panel brauzerda: ish stolidagi "Face ID nazorati" yorlig'i.   To'xtatish: Ctrl+C
node --import tsx src\main.ts all
pause
