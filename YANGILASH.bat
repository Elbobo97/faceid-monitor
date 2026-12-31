@echo off
chcp 65001 >nul
title Face ID nazorati: yangilash
rem Yangi versiya paketidan ishga tushiriladi: eski o'rnatishning dastur fayllarini almashtiradi,
rem ma'lumotlar (.env, data, secret.key, logs) joyida qoladi. Oldin zaxira nusxa olinadi.
powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"%~dp0windows\yangilash.ps1\"'"
pause
