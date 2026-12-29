# Tizimni Windows yonganda o'zi ishga tushadigan qiladi (Task Scheduler). Administrator huquqi kerak.
param([switch]$Remove, [int]$Port = 0)
$ErrorActionPreference = "Stop"
$task = "FaceIdMonitor"
$rule = "FaceIdMonitor panel"

$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "Administrator sifatida ishga tushiring (o'ng tugma, Run as administrator)."; exit 1
}
if ($Remove) {
  Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
  Write-Host "Avtostart o'chirildi. Ma'lumotlar (data papkasi) joyida."; exit 0
}

$root = Split-Path -Parent $PSScriptRoot
$node = if (Test-Path "$root\node\node.exe") { "$root\node\node.exe" } else { (Get-Command node.exe).Source }
if (-not (Test-Path "$root\node_modules")) { Write-Host "Avval ORNATISH.bat ni ishga tushiring."; exit 1 }
New-Item -ItemType Directory -Force "$root\logs" | Out-Null

$cmd = "/d /s /c `"`"$node`" --import tsx src/main.ts all >> logs\faceid.log 2>&1`""
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument $cmd -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
# ExecutionTimeLimit 0: aks holda Windows vazifani 3 kundan keyin to'xtatadi.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Avtostart yoqildi va tizim ishga tushdi. Jurnal: $root\logs\faceid.log"

if ($Port -eq 0) { $m = Select-String -Path "$root\.env" -Pattern "^WEB_PORT\s*=\s*(\d+)" -ErrorAction SilentlyContinue; $Port = if ($m) { [int]$m.Matches[0].Groups[1].Value } else { 8090 } }
$a = Read-Host "Panel tarmoqdagi boshqa kompyuterlardan ham ochilsinmi? (ha/yo'q)"
if ($a -match "^h") {
  Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
  New-NetFirewallRule -DisplayName $rule -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private | Out-Null
  Write-Host "$Port-port ichki (Domain, Private) tarmoq uchun ochildi."
}
