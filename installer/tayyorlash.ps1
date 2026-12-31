# Setup.exe fayllarni ko'chirishdan oldin chaqiradi (eski o'rnatish bo'lsa):
# fon xizmatini va soat yonidagi belgini to'xtatadi, bazaning nusxasini data\zaxira ga oladi.
param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference = "Continue"

Stop-ScheduledTask -TaskName "FaceIdMonitor" -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine -like "*$Root\windows\tray.ps1*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2

$db = "$Root\data\faceid.db"
if (Test-Path $db) {
  New-Item -ItemType Directory -Force "$Root\data\zaxira" | Out-Null
  $bak = "$Root\data\zaxira\yangilashdan-oldin-$(Get-Date -Format yyyy-MM-dd-HHmm).db"
  Copy-Item $db $bak
  foreach ($x in "-wal", "-shm") { if (Test-Path "$db$x") { Copy-Item "$db$x" "$bak$x" } }
}
exit 0
