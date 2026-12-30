# Parolni kompyuterda tiklash. Administrator ruxsati so'raladi (UAC), keyin foydalanuvchi tanlanadi.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell -Verb RunAs -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  exit 0
}
$Host.UI.RawUI.WindowTitle = "Face ID nazorati: parolni tiklash"
Set-Location $root
$node = if (Test-Path "$root\node\node.exe") { "$root\node\node.exe" } else { "node" }
& $node --import tsx src\tiklash.ts @args
Write-Host ""
Read-Host "Oynani yopish uchun Enter bosing" | Out-Null
