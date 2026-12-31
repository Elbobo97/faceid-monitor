# Fon xizmatini (FaceIdMonitor avtostart vazifasi) boshqarish: start | stop | restart.
# Soat yonidagi belgi, o'rnatuvchi (Setup.exe) va o'chiruvchi shu skriptni chaqiradi.
# Administrator huquqi kerak: bo'lmasa o'zi so'raydi (UAC oynasi).
# -Tray: soat yonidagi belgini ham yopadi (o'chirishda).
param([ValidateSet("start", "stop", "restart")][string]$Action = "restart", [string]$Root = "", [switch]$Tray)
$ErrorActionPreference = "Stop"
$task = "FaceIdMonitor"
if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"", "-Action", $Action, "-Root", "`"$Root`"")
  exit $p.ExitCode
}

if ($Tray) {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine -like "*$Root\windows\tray.ps1*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Stop-App {
  Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
  # Vazifa to'xtasa ham node.exe qolib ketishi mumkin: faqat shu papkadagi node.exe to'xtatiladi.
  $mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) }
  foreach ($x in $mine) { Stop-Process -Id $x.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 1
}

$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($Action -ne "stop" -and -not $t) { Write-Host "Fon xizmati o'rnatilmagan (avtostart.ps1)."; exit 1 }
if ($Action -ne "start") { Stop-App }
# .env dagi port o'zgargan bo'lsa, soat yonidagi belgi va yorliq yangisini bilsin.
if (Test-Path "$Root\port.txt") {
  $m = Select-String -Path "$Root\.env" -Pattern "^WEB_PORT\s*=\s*(\d+)" -ErrorAction SilentlyContinue
  if ($m) { Set-Content -Encoding ASCII -Path "$Root\port.txt" -Value $m.Matches[0].Groups[1].Value }
}
if ($Action -ne "stop") { Start-ScheduledTask -TaskName $task }
exit 0
