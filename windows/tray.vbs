' Soat yonidagi belgini oynasiz ishga tushiradi (Windows'ga kirganda avtomatik).
Option Explicit
Dim fso, sh, ps
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
ps = fso.GetParentFolderName(WScript.ScriptFullName) & "\tray.ps1"
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File """ & ps & """", 0, False
