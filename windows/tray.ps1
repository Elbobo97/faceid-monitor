# Soat yonidagi belgi (tray): tizim holati, panelni ochish, qayta ishga tushirish.
#   yashil - hammasi joyida, sariq - terminal javob bermayapti yoki tizim sozlanmagan, qizil - tizim ishlamayapti.
# Belgini yopish fon xizmatini to'xtatmaydi: davomat yig'ilishda davom etadi.
param([int]$IntervalSec = 20, [int]$Port = 0)
$ErrorActionPreference = "Continue"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$created = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\FaceIdMonitorTray", [ref]$created)
if (-not $created) { exit 0 }

$root = Split-Path -Parent $PSScriptRoot
$title = "Face ID nazorati"

function Get-Port {
  if ($Port) { return $Port }
  $pt = Join-Path $root "port.txt"
  if (Test-Path $pt) { $v = (Get-Content $pt -TotalCount 1).Trim(); if ($v -match '^\d+$') { return [int]$v } }
  $m = Select-String -Path (Join-Path $root ".env") -Pattern "^WEB_PORT\s*=\s*(\d+)" -ErrorAction SilentlyContinue
  if ($m) { [int]$m.Matches[0].Groups[1].Value } else { 8090 }
}

# Belgi kodda chiziladi: rangli doira va ichida yuzni skanerlash burchaklari.
function New-StatusIcon([System.Drawing.Color]$color) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.FillEllipse((New-Object System.Drawing.SolidBrush $color), 1, 1, 30, 30)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 2.6
  $a = 9; $b = 23; $l = 5
  foreach ($c in @(@($a, $a, 1, 1), @($b, $a, -1, 1), @($a, $b, 1, -1), @($b, $b, -1, -1))) {
    $g.DrawLine($pen, $c[0], $c[1], $c[0] + $l * $c[2], $c[1])
    $g.DrawLine($pen, $c[0], $c[1], $c[0], $c[1] + $l * $c[3])
  }
  $g.FillEllipse([System.Drawing.Brushes]::White, 14, 13, 4, 4)
  $g.Dispose()
  [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$icons = @{
  ok   = New-StatusIcon ([System.Drawing.Color]::FromArgb(22, 150, 90))
  warn = New-StatusIcon ([System.Drawing.Color]::FromArgb(214, 140, 20))
  down = New-StatusIcon ([System.Drawing.Color]::FromArgb(200, 50, 50))
  wait = New-StatusIcon ([System.Drawing.Color]::FromArgb(120, 128, 140))
}

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icons.wait
$tray.Text = "$title`: tekshirilmoqda..."
$tray.Visible = $true

function Open-Panel([string]$path = "") {
  Start-Process -FilePath "wscript.exe" -ArgumentList @("`"$PSScriptRoot\panel.vbs`"", $path)
}
function Invoke-Service([string]$action) {
  Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList @(
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSScriptRoot\xizmat.ps1`"", "-Action", $action)
}
function Open-Path([string]$p) {
  if (Test-Path $p) { Start-Process -FilePath $p }
  else { [System.Windows.Forms.MessageBox]::Show("Topilmadi: $p", $title) | Out-Null }
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add("Panelni ochish")
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miOpen.add_Click({ Open-Panel })
$miState = $menu.Items.Add("Holat: tekshirilmoqda...")
$miState.Enabled = $false
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miRestart = $menu.Items.Add("Qayta ishga tushirish")
$miRestart.add_Click({
  $tray.ShowBalloonTip(3000, $title, "Tizim qayta ishga tushirilmoqda (administrator ruxsati so'raladi).", [System.Windows.Forms.ToolTipIcon]::Info)
  Invoke-Service "restart"
})
$miBackup = $menu.Items.Add("Zaxira nusxalar papkasi")
$miBackup.add_Click({ Open-Path (Join-Path $root "data\zaxira") })
$miLog = $menu.Items.Add("Jurnal (log)")
$miLog.add_Click({ $f = Join-Path $root "logs\faceid.log"; if (Test-Path $f) { Start-Process notepad.exe -ArgumentList "`"$f`"" } else { Open-Path $f } })
$miHelp = $menu.Items.Add("Qo'llanma")
$miHelp.add_Click({ Open-Path (Join-Path $root "QOLLANMA.html") })
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miExit = $menu.Items.Add("Belgini yopish (tizim ishlashda davom etadi)")
$miExit.add_Click({ $timer.Stop(); $tray.Visible = $false; [System.Windows.Forms.Application]::Exit() })
$tray.ContextMenuStrip = $menu
$tray.add_MouseDoubleClick({ Open-Panel })
$tray.add_BalloonTipClicked({ Open-Panel })

$script:last = ""
$script:fails = 0
function Update-Status {
  $state = "ok"; $msg = ""
  try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:$(Get-Port)/health/holat" -TimeoutSec 4 -UseBasicParsing
    $script:fails = 0
    if (-not $h.sozlangan) { $state = "warn"; $msg = "Tizim hali sozlanmagan: panelni oching" }
    elseif ($h.jami -eq 0) { $state = "warn"; $msg = "Terminal qo'shilmagan" }
    elseif ($h.oflayn.Count -gt 0) { $state = "warn"; $msg = "$($h.oflayn.Count) ta terminal javob bermayapti: $($h.oflayn -join ', ')" }
    else { $msg = "Hammasi joyida: $($h.jami) ta terminal ishlayapti" }
  } catch {
    # Qayta ishga tushish yoki yangilash paytida bir-ikki marta javob bo'lmasligi mumkin.
    $script:fails++
    if ($script:fails -lt 2) { return }
    $state = "down"; $msg = "Tizim ishlamayapti: 'Qayta ishga tushirish' ni bosing"
  }
  $tray.Icon = $icons[$state]
  $tip = "$title`: $msg"
  $tray.Text = if ($tip.Length -gt 63) { $tip.Substring(0, 60) + "..." } else { $tip }
  $miState.Text = "Holat: $msg"
  $key = "$state|$msg"
  if ($key -ne $script:last) {
    if ($script:last -and $state -ne "ok") {
      $tray.ShowBalloonTip(8000, $title, $msg, $(if ($state -eq "down") { [System.Windows.Forms.ToolTipIcon]::Error } else { [System.Windows.Forms.ToolTipIcon]::Warning }))
    } elseif ($script:last -and $script:last -notlike "ok|*") {
      $tray.ShowBalloonTip(4000, $title, $msg, [System.Windows.Forms.ToolTipIcon]::Info)
    }
    $script:last = $key
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $IntervalSec * 1000
$timer.add_Tick({ Update-Status })
$timer.Start()
Update-Status

[System.Windows.Forms.Application]::Run()
$tray.Dispose()
$mutex.ReleaseMutex()
