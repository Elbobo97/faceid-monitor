# Yangilash: shu (yangi) papkadagi dastur fayllarini eski o'rnatishga ko'chiradi.
# .env, data, secret.key, logs, devices.json tegilmaydi. Avval bazaning nusxasi data\zaxira ga olinadi.
$ErrorActionPreference = "Stop"
$new = Split-Path -Parent $PSScriptRoot
$task = "FaceIdMonitor"

$default = "C:\FaceID"
$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($t) { $default = $t.Actions[0].WorkingDirectory }
$old = Read-Host "Eski o'rnatish papkasi [$default]"
if (-not $old) { $old = $default }
if (-not (Test-Path "$old\.env")) { Write-Host "$old da o'rnatilgan tizim topilmadi (.env yo'q)."; exit 1 }
if ((Resolve-Path $old).Path -eq (Resolve-Path $new).Path) { Write-Host "Yangi paketni boshqa papkaga oching, keyin YANGILASH.bat ni o'sha yerdan bosing."; exit 1 }

Write-Host "Tizim to'xtatilmoqda..."
if ($t) { Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue }
# Faqat shu o'rnatishning node.exe si to'xtatiladi (boshqa dasturlarga tegilmaydi).
$mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($old, [StringComparison]::OrdinalIgnoreCase) }
foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
if (-not $t -and -not $mine) { Write-Host "Agar tizim qo'lda ochilgan oynada ishlayotgan bo'lsa, o'sha oynani yoping, keyin Enter bosing."; Read-Host | Out-Null }
Start-Sleep -Seconds 2

$db = "$old\data\faceid.db"
if (Test-Path $db) {
  New-Item -ItemType Directory -Force "$old\data\zaxira" | Out-Null
  $bak = "$old\data\zaxira\yangilashdan-oldin-$(Get-Date -Format yyyy-MM-dd-HHmm).db"
  Copy-Item $db $bak
  foreach ($x in "-wal", "-shm") { if (Test-Path "$db$x") { Copy-Item "$db$x" "$bak$x" } }
  Write-Host "Zaxira: $bak"
}

$items = "src", "sql", "windows", "docs", "node", "node_modules", "ORNATISH.bat", "YANGILASH.bat", "package.json", "package-lock.json", "README.md", ".env.example", "devices.example.json", "tsconfig.json", "VERSIYA.txt"
foreach ($i in $items) {
  if (-not (Test-Path "$new\$i")) { continue }
  if (Test-Path "$old\$i") { Remove-Item -Recurse -Force "$old\$i" }
  Copy-Item -Recurse -Force "$new\$i" "$old\$i"
}
Write-Host "Fayllar yangilandi."

if ($t) { Start-ScheduledTask -TaskName $task; Write-Host "Tizim qayta ishga tushdi." }
else { Write-Host "Avtostart yoqilmagan: $old\ORNATISH.bat yoki windows\2-ishga-tushirish.bat bilan ishga tushiring." }
if (Test-Path "$old\VERSIYA.txt") { Get-Content "$old\VERSIYA.txt" | Select-Object -First 1 }
