# installer\faceid.ico ni yasaydi (16, 32, 48, 256 px, PNG ichida). Bir marta ishga tushiriladi, natija repoda turadi.
#   powershell -NoProfile -ExecutionPolicy Bypass -File installer\ikonka.ps1
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = "Stop"

function New-Png([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $k = $size / 32.0
  # Ko'k-yashil yumaloq kvadrat, ichida yuzni skanerlash burchaklari va yuz.
  $r = 7 * $k; $d = 2 * $r; $w = 30 * $k; $o = 1 * $k
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($o, $o, $d, $d, 180, 90); $path.AddArc($o + $w - $d, $o, $d, $d, 270, 90)
  $path.AddArc($o + $w - $d, $o + $w - $d, $d, $d, 0, 90); $path.AddArc($o, $o + $w - $d, $d, $d, 90, 90); $path.CloseFigure()
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF $size, $size),
    [System.Drawing.Color]::FromArgb(20, 120, 160), [System.Drawing.Color]::FromArgb(22, 150, 90))
  $g.FillPath($brush, $path)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), ([Math]::Max(1.5, 2.4 * $k))
  $pen.StartCap = $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $a = 7 * $k; $b = 25 * $k; $l = 6 * $k
  foreach ($c in @(@($a, $a, 1, 1), @($b, $a, -1, 1), @($a, $b, 1, -1), @($b, $b, -1, -1))) {
    $g.DrawLine($pen, $c[0], $c[1], $c[0] + $l * $c[2], $c[1])
    $g.DrawLine($pen, $c[0], $c[1], $c[0], $c[1] + $l * $c[3])
  }
  if ($size -ge 32) {
    $thin = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), (1.6 * $k)
    $g.DrawEllipse($thin, 12 * $k, 10.5 * $k, 8 * $k, 9 * $k)
    $g.DrawArc($thin, 9.5 * $k, 18.5 * $k, 13 * $k, 8 * $k, 200, 140)
  } else {
    $g.FillEllipse([System.Drawing.Brushes]::White, 13 * $k, 12 * $k, 6 * $k, 7 * $k)
  }
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  , $ms.ToArray()
}

$sizes = 16, 32, 48, 256
$pngs = foreach ($s in $sizes) { , (New-Png $s) }
$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter $out
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $len = $pngs[$i].Length
  $bw.Write([byte]($s % 256)); $bw.Write([byte]($s % 256)); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$len); $bw.Write([uint32]$offset)
  $offset += $len
}
foreach ($p in $pngs) { $bw.Write($p) }
$bw.Flush()
$dest = Join-Path $PSScriptRoot "faceid.ico"
[System.IO.File]::WriteAllBytes($dest, $out.ToArray())
[System.IO.File]::WriteAllBytes((Join-Path $env:TEMP "faceid-256.png"), $pngs[3])
Write-Host "Tayyor: $dest"
