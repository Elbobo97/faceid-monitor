# Setup.exe dan keyin: .env (shifrlash kaliti) va data (baza, zaxiralar) ni faqat SYSTEM va administratorlarga ochiq qiladi.
# Oddiy foydalanuvchi bazani nusxalab ololmasin. Port port.txt ga yoziladi: soat yonidagi belgi va yorliq uni o'qiydi.
# Guruhlar SID bilan beriladi: rus yoki ingliz Windows'da ham bir xil ishlaydi.
param([string]$Root = "")
$ErrorActionPreference = "Stop"
if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }

$m = Select-String -Path "$Root\.env" -Pattern "^WEB_PORT\s*=\s*(\d+)" -ErrorAction SilentlyContinue
$port = if ($m) { $m.Matches[0].Groups[1].Value } else { "8090" }
Set-Content -Encoding ASCII -Path "$Root\port.txt" -Value $port

$sys = "*S-1-5-18"; $adm = "*S-1-5-32-544"
New-Item -ItemType Directory -Force "$Root\data" | Out-Null
& icacls "$Root\data" /inheritance:r /grant:r "${sys}:(OI)(CI)F" "${adm}:(OI)(CI)F" /C /Q | Out-Null
foreach ($f in ".env", "secret.key", "devices.json") {
  if (Test-Path "$Root\$f") { & icacls "$Root\$f" /inheritance:r /grant:r "${sys}:F" "${adm}:F" /C /Q | Out-Null }
}
Write-Host "Himoya: data va .env faqat administratorlar uchun. Port: $port"
