# وصلة كريم بالأوتوكاد المفتوح (COM). بيتنادى من bridge.js.
# Op: status | info | takeoff | lisp | shot
param(
  [string]$Op = 'status',
  [string]$InFile = '',
  [string]$OutFile = '',
  [int]$MaxW = 1400,
  [int]$Zoom = 0,
  [int]$TimeoutSec = 120
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

function Say($o) { [Console]::Out.Write(($o | ConvertTo-Json -Depth 6 -Compress)) }

function Get-Acad {
  foreach ($id in @('AutoCAD.Application')) {
    try { return [Runtime.InteropServices.Marshal]::GetActiveObject($id) } catch { }
  }
  return $null
}

# الأوتوكاد بيرفض الطلبات وهو مشغول بأمر؛ نستنى شوية ونجرب تاني
function Retry([scriptblock]$Block) {
  for ($i = 0; $i -lt 60; $i++) {
    try { return (& $Block) }
    catch {
      $m = "$($_.Exception.Message) $($_.Exception.InnerException)"
      if ($m -match 'rejected|busy|RPC_E_|0x80010001|0x8001010A') { Start-Sleep -Milliseconds 250 } else { throw }
    }
  }
  throw 'BUSY'
}

# ملف النتيجة: UTF-8 (أوتوكاد 2021+ بيكتب بيه)، ولو البايتات مش UTF-8 سليمة (نسخة قديمة كتبت ANSI) نقراه بالـ ANSI
function Read-Result([string]$f) {
  $bytes = [IO.File]::ReadAllBytes($f)
  $start = 0; if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) { $start = 3 }
  try { return (New-Object System.Text.UTF8Encoding($false, $true)).GetString($bytes, $start, $bytes.Length - $start) }
  catch { return [Text.Encoding]::Default.GetString($bytes) }
}

# صورة نضيفة للرسمة نفسها: بلوت لملف PNG (PublishToWeb PNG.pc3) على Extents، من غير الريبون ومن غير مشكلة الشاشة السودا
function Plot-Png($doc, [string]$file, [int]$maxW) {
  $lay = Retry { $doc.ModelSpace.Layout }
  $old = @{ cfg = [string]$lay.ConfigName; media = [string]$lay.CanonicalMediaName; type = [int]$lay.PlotType; std = [bool]$lay.UseStandardScale; center = [bool]$lay.CenterPlot; rot = [int]$lay.PlotRotation }
  $bg = $doc.GetVariable('BACKGROUNDPLOT')
  try {
    $doc.SetVariable('BACKGROUNDPLOT', 0)
    Retry { $lay.ConfigName = 'PublishToWeb PNG.pc3' } | Out-Null
    Retry { $lay.RefreshPlotDeviceInfo() } | Out-Null
    # أكبر مقاس بالبكسل مش أكبر من maxW*1.6
    $best = $null; $bestW = 0
    foreach ($m in @($lay.GetCanonicalMediaNames())) {
      if ([string]$m -match '(\d+)\.00?_x_(\d+)') { $w = [int]$Matches[1]; if ($w -le [Math]::Max(1600, $maxW * 1.6) -and $w -gt $bestW) { $best = $m; $bestW = $w } }
    }
    if ($best) { $lay.CanonicalMediaName = $best }
    $lay.PlotType = 1          # acExtents
    $lay.UseStandardScale = $true
    $lay.StandardScale = 0     # acScaleToFit
    $lay.CenterPlot = $true
    $lay.PlotRotation = 0
    if (Test-Path $file) { Remove-Item $file -Force }
    $ok = Retry { $doc.Plot.PlotToFile($file, 'PublishToWeb PNG.pc3') }
    $t0 = Get-Date
    while (-not (Test-Path $file) -and ((Get-Date) - $t0).TotalSeconds -lt 20) { Start-Sleep -Milliseconds 200 }
    return (Test-Path $file)
  } catch { return $false }
  finally {
    try { $lay.ConfigName = $old.cfg; if ($old.media) { $lay.CanonicalMediaName = $old.media }; $lay.PlotType = $old.type; $lay.UseStandardScale = $old.std; $lay.CenterPlot = $old.center; $lay.PlotRotation = $old.rot } catch { }
    try { $doc.SetVariable('BACKGROUNDPLOT', $bg) } catch { }
  }
}

function Load-Capture {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Runtime.InteropServices; using System.Drawing;
public class IbkWin {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static Bitmap Capture(IntPtr h) {
  if (IsIconic(h)) { ShowWindow(h, 9); System.Threading.Thread.Sleep(700); }
  RECT r; GetWindowRect(h, out r);
  int w = Math.Max(1, r.R - r.L), hh = Math.Max(1, r.B - r.T);
  Bitmap bmp = new Bitmap(w, hh);
  using (Graphics g = Graphics.FromImage(bmp)) { IntPtr dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }
  return bmp;
  }
  // نسبة البكسلات السودا تقريبًا (لو الـ viewport اتصور أسود بسبب DirectX)
  public static double DarkRatio(Bitmap b) {
    int n = 0, dark = 0;
    for (int y = b.Height / 5; y < b.Height * 4 / 5; y += 7)
      for (int x = b.Width / 5; x < b.Width * 4 / 5; x += 7) { Color c = b.GetPixel(x, y); n++; if (c.R + c.G + c.B < 30) dark++; }
    return n == 0 ? 1 : (double)dark / n;
  }
}
"@
}

try {
  if ($Op -eq 'captest') { Load-Capture; $b = New-Object System.Drawing.Bitmap(8, 8); $b.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); Say @{ ok = $true; captest = $true }; exit 0 }
  $acad = Get-Acad
  if ($null -eq $acad) { Say @{ ok = $true; open = $false }; exit 0 }

  if ($Op -eq 'status') {
    $docs = Retry { $r = @(); foreach ($d in $acad.Documents) { $r += [string]$d.Name }; , $r }
    $doc = Retry { $acad.ActiveDocument }
    Say @{ ok = $true; open = $true; version = [string](Retry { $acad.Version }); product = [string](Retry { $acad.Name }); docs = $docs; active = [string]$doc.Name; path = [string]$doc.FullName; saved = [bool]$doc.Saved }
    exit 0
  }

  $doc = Retry { $acad.ActiveDocument }
  if ($null -eq $doc) { throw 'مفيش رسمة مفتوحة في الأوتوكاد.' }

  if ($Op -eq 'info') {
    $layers = @()
    foreach ($l in $doc.Layers) { $layers += @{ name = [string]$l.Name; on = [bool]$l.LayerOn; frozen = [bool]$l.Freeze; color = [int]$l.Color } }
    $counts = @{}
    $ms = $doc.ModelSpace
    $n = [int]$ms.Count
    $lim = [Math]::Min($n, 4000)
    for ($i = 0; $i -lt $lim; $i++) { $t = [string]$ms.Item($i).ObjectName; if ($counts.ContainsKey($t)) { $counts[$t]++ } else { $counts[$t] = 1 } }
    $blocks = @()
    foreach ($b in $doc.Blocks) { $bn = [string]$b.Name; if (-not $bn.StartsWith('*')) { $blocks += $bn } }
    $mn = $doc.GetVariable('EXTMIN'); $mx = $doc.GetVariable('EXTMAX')
    Say @{
      ok = $true; file = [string]$doc.FullName; name = [string]$doc.Name
      units = [int]$doc.GetVariable('INSUNITS'); clayer = [string]$doc.GetVariable('CLAYER')
      extmin = @($mn[0], $mn[1]); extmax = @($mx[0], $mx[1])
      entities = $n; sampled = $lim; types = $counts
      layers = $layers; blocks = ($blocks | Select-Object -First 200)
      layouts = @($doc.Layouts | ForEach-Object { [string]$_.Name })
    }
    exit 0
  }

  if ($Op -eq 'takeoff') {
    # قراية كل عناصر الرسمة (قراية بس) علشان كريم يطلع منها الكميات
    $ms = $doc.ModelSpace
    $n = [int](Retry { $ms.Count })
    $lim = [Math]::Min($n, 20000)
    $ents = New-Object System.Collections.ArrayList
    $R = { param($v) [math]::Round([double]$v, 1) }
    for ($i = 0; $i -lt $lim; $i++) {
      try {
        $e = Retry { $ms.Item($i) }
        $t = [string]$e.ObjectName; $L = [string]$e.Layer
        if ($t -eq 'AcDbPolyline' -or $t -eq 'AcDb2dPolyline') {
          $closed = [bool]$e.Closed
          $pts = @()
          if ($closed) {
            $c = @($e.Coordinates); $st = if ($t -eq 'AcDbPolyline') { 2 } else { 3 }
            for ($k = 0; $k -lt $c.Count -and $pts.Count -lt 300; $k += $st) { $pts += , @((& $R $c[$k]), (& $R $c[$k + 1])) }
          }
          $a = 0; if ($closed) { $a = & $R $e.Area }
          [void]$ents.Add(@{ t = 'pl'; l = $L; c = $closed; len = (& $R $e.Length); a = $a; p = $pts })
        } elseif ($t -eq 'AcDbLine') {
          [void]$ents.Add(@{ t = 'ln'; l = $L; len = (& $R $e.Length) })
        } elseif ($t -eq 'AcDbArc') {
          [void]$ents.Add(@{ t = 'ln'; l = $L; len = (& $R $e.ArcLength) })
        } elseif ($t -eq 'AcDbCircle') {
          [void]$ents.Add(@{ t = 'ci'; l = $L; a = (& $R $e.Area); r = (& $R $e.Radius) })
        } elseif ($t -eq 'AcDbText' -or $t -eq 'AcDbMText') {
          $ip = @($e.InsertionPoint)
          [void]$ents.Add(@{ t = 'tx'; l = $L; s = [string]$e.TextString; x = (& $R $ip[0]); y = (& $R $ip[1]) })
        } elseif ($t -eq 'AcDbBlockReference') {
          $ip = @($e.InsertionPoint)
          $nm = [string]$e.Name; try { $nm = [string]$e.EffectiveName } catch { }
          $at = @{}; if ($e.HasAttributes) { foreach ($q in @($e.GetAttributes())) { $at[[string]$q.TagString] = [string]$q.TextString } }
          $dy = @{}; try { if ($e.IsDynamicBlock) { foreach ($q in @($e.GetDynamicBlockProperties())) { $v = $q.Value; if ($v -is [double] -or $v -is [int] -or $v -is [string]) { $dy[[string]$q.PropertyName] = $v } } } } catch { }
          [void]$ents.Add(@{ t = 'bk'; l = $L; n = $nm; x = (& $R $ip[0]); y = (& $R $ip[1]); sx = [math]::Round([double]$e.XScaleFactor, 3); sy = [math]::Round([double]$e.YScaleFactor, 3); at = $at; dy = $dy })
        } elseif ($t -eq 'AcDbHatch') {
          $a = 0; try { $a = & $R $e.Area } catch { }
          [void]$ents.Add(@{ t = 'ha'; l = $L; a = $a })
        } elseif ($t -like 'AcDb*Dimension') {
          [void]$ents.Add(@{ t = 'dm'; l = $L; m = (& $R $e.Measurement); s = [string]$e.TextOverride })
        }
      } catch { }
    }
    Say @{ ok = $true; file = [string]$doc.Name; units = [int]$doc.GetVariable('INSUNITS'); total = $n; scanned = $lim; ents = $ents }
    exit 0
  }

  if ($Op -eq 'lisp') {
    $code = [IO.File]::ReadAllText($InFile, [Text.Encoding]::UTF8)
    if (Test-Path $OutFile) { Remove-Item $OutFile -Force }
    $rf = $OutFile.Replace('\', '/')
    # كل طلب = خطوة Undo واحدة، والنتيجة بتتكتب في ملف علشان نرجعها لكريم
    $wrap = "(progn (vl-load-com) (setq *ibk-echo* (getvar `"CMDECHO`")) (setvar `"CMDECHO`" 0) (command `"_.UNDO`" `"_BE`") " +
      "(setq *ibk-r* (vl-catch-all-apply (function (lambda () $code)))) " +
      "(repeat 4 (if (> (getvar `"CMDACTIVE`") 0) (command `"`"))) (command `"_.UNDO`" `"_E`") (setvar `"CMDECHO`" *ibk-echo*) " +
      "(setq *ibk-f* (vl-catch-all-apply (function open) (list `"$rf`" `"w`" `"utf8`"))) (if (vl-catch-all-error-p *ibk-f*) (setq *ibk-f* (open `"$rf`" `"w`"))) " +
      "(if (vl-catch-all-error-p *ibk-r*) (princ (strcat `"ERROR: `" (vl-catch-all-error-message *ibk-r*)) *ibk-f*) (prin1 *ibk-r* *ibk-f*)) " +
      "(close *ibk-f*) (princ))"
    Retry { $doc.SendCommand($wrap + "`r") } | Out-Null
    $t0 = Get-Date
    while (-not (Test-Path $OutFile)) {
      if (((Get-Date) - $t0).TotalSeconds -gt $TimeoutSec) { throw 'الأوتوكاد ما ردش. ممكن يكون فيه شباك مفتوح مستني رد، أو الأمر لسه شغال.' }
      Start-Sleep -Milliseconds 150
    }
    Start-Sleep -Milliseconds 100
    $res = Read-Result $OutFile
    if ($res.StartsWith('ERROR: ')) { Say @{ ok = $false; error = $res.Substring(7) } } else { Say @{ ok = $true; result = $res } }
    exit 0
  }

  if ($Op -eq 'shot') {
    if ($Zoom -eq 1) { Retry { $acad.ZoomExtents() } | Out-Null; Start-Sleep -Milliseconds 500 }
    Load-Capture
    # ١) الأحسن: بلوت PNG نضيف للرسمة
    if (Plot-Png $doc $OutFile $MaxW) {
      $img = [System.Drawing.Image]::FromFile($OutFile); $w = $img.Width; $h = $img.Height; $img.Dispose()
      Say @{ ok = $true; path = $OutFile; w = $w; h = $h; mode = 'plot' }
      exit 0
    }
    # ٢) احتياطي: صورة الشباك، ولو طلعت سودا بنقول كده علشان البرنامج يستخدم صورة البلان المحسوبة
    $hwnd = [IntPtr][long](Retry { $acad.HWND })
    $bmp = [IbkWin]::Capture($hwnd)
    $dark = [IbkWin]::DarkRatio($bmp)
    if ($bmp.Width -gt $MaxW) {
      $h2 = [int]($bmp.Height * $MaxW / $bmp.Width)
      $small = New-Object System.Drawing.Bitmap($bmp, $MaxW, $h2)
      $bmp.Dispose(); $bmp = $small
    }
    $bmp.Save($OutFile, [System.Drawing.Imaging.ImageFormat]::Png)
    Say @{ ok = $true; path = $OutFile; w = $bmp.Width; h = $bmp.Height; mode = 'window'; black = ($dark -gt 0.9) }
    $bmp.Dispose()
    exit 0
  }

  throw "Op غلط: $Op"
}
catch {
  $m = [string]$_.Exception.Message
  if ($m -eq 'BUSY') { $m = 'الأوتوكاد مشغول (فيه أمر شغال أو شباك مفتوح). دوس Esc في الأوتوكاد وجرب تاني.' }
  Say @{ ok = $false; error = $m }
  exit 0
}
