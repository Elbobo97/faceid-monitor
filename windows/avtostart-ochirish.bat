@echo off
rem Sichqonchaning o'ng tugmasi: "Run as administrator"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0avtostart.ps1" -Remove
pause
