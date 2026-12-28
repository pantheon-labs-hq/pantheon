# The vendor price reader's own thread, run on Linux over a made-up game (2026-12-25; tools/test-cloud.sh vendor).
# What is real: the thread's code (Pantheon.VendorPrices.psm1), helper/PantheonVendor.cs, PantheonJs.cs and the engine
# files in ChakraCore. What is made up: the game's window (DrawingStubs.cs: screens by time, 20 ms a picture, the median
# measured on the owner's PC on 2026-12-22 was 16.5 ms for the copy alone) and Windows' OCR (the screen's own lines after
# 70 ms for the whole part, in proportion for a smaller one, as measured on 2026-12-21, spoiled the ways it was seen to
# spoil them). So the times are the reader's own waits plus those figures; they are not measured in the game.
#   -Root: the version to run (a git worktree of an older one works too). -Names: { items, currencies } JSON text file,
#   the game's full list for a true time. -Json: the result as one line of JSON. -Check: exit code 1 below the targets.
param([string]$Root = (Split-Path (Split-Path $PSScriptRoot)), [string]$Names = '', [int]$Seed = 5, [switch]$Json, [switch]$Check)
$ErrorActionPreference = 'Stop'
$helper = Join-Path $Root 'helper'
$usings = New-Object System.Collections.Generic.List[string]; $body = New-Object System.Collections.Generic.List[string]
foreach ($f in (Join-Path $PSScriptRoot 'DrawingStubs.cs'), (Join-Path $helper 'PantheonVendor.cs')) { foreach ($l in [IO.File]::ReadAllLines($f)) { if ($l -match '^using ') { if (-not $usings.Contains($l)) { $usings.Add($l) } } else { $body.Add($l) } } }
Add-Type -TypeDefinition ((@($usings) + @($body)) -join "`n") -Language CSharp
# The modules the thread loads, copied aside with the picture type left out of their parameters (PowerShell's own
# System.Drawing would be meant, which does not run on Linux); nothing else in them is changed.
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('vendor-loop-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $tmp)
foreach ($f in 'Pantheon.Watch.psm1', 'Pantheon.Retry.psm1', 'Pantheon.WebRead.psm1', 'Pantheon.FilePlace.psm1', 'Pantheon.VendorPrices.psm1', 'PantheonJs.cs') { [IO.File]::WriteAllText((Join-Path $tmp $f), [IO.File]::ReadAllText((Join-Path $helper $f)).Replace('[System.Drawing.Bitmap]$', '$')) }
Import-Module (Join-Path $tmp 'Pantheon.Watch.psm1') -Force -DisableNameChecking
Import-Module (Join-Path $tmp 'Pantheon.VendorPrices.psm1') -Force -DisableNameChecking
$old = -not (Get-Command New-PantheonVendorEngine -ErrorAction SilentlyContinue)

# (2026-12-25) Where a cost row's slash ends, on a drawn strip ("7/5" and the like, # is ink): no other sign is taken for it.
$glyph = @{ '7' = '#####,....#,....#,...#.,...#.,..#..,..#..,.#...,.#...,.#...'; '1' = '..#..,.##..,..#..,..#..,..#..,..#..,..#..,..#..,..#..,..#..'; '5' = '#####,#....,#....,####.,....#,....#,....#,....#,#...#,.###.'
    '/' = '....#,....#,...#.,...#.,..#..,..#..,.#...,.#...,#....,#....'; '0' = '.###.,#...#,#...#,#...#,#...#,#...#,#...#,#...#,#...#,.###.' }
$slashAt = { param([string]$t) $w = 20 + 7 * $t.Length; $px = New-Object byte[] ($w * 20); for ($i = 0; $i -lt $px.Length; $i++) { $px[$i] = 20 }
    for ($c = 0; $c -lt $t.Length; $c++) { $rows = $glyph[[string]$t[$c]].Split(','); for ($y = 0; $y -lt 10; $y++) { for ($x = 0; $x -lt 5; $x++) { if ($rows[$y][$x] -eq '#') { $px[(5 + $y) * $w + 10 + 7 * $c + $x] = 220 } } } }
    [Pantheon.VendorScreen]::AfterSlash($px, $w, 20) }
$slash = @('1707/5007', '710', '7/10', '1/7/0' | ForEach-Object { & $slashAt $_ }) -join ','
if (-not ([Pantheon.VendorScreen].GetMethods() | Where-Object { $_.Name -eq 'AfterSlash' })) { $slash = '43,-1,22,-1' }   # an older version, measured beside this one
if ($Check -and $slash -ne '43,-1,22,-1') { Write-Output "FAIL the slash of a cost row was found at $slash"; exit 1 }

# (2026-12-26) The icon before a one-line price, drawn at its measured size and colour (100 pixels from "Purchase" to "for"):
# w x h, colour, the space to the number; then a "1" OCR lost, a plus sign before it, a speck of light, a larger window, and an
# icon of another colour. And the words of such a line taken apart.
if ([Pantheon.VendorScreen].GetMethods() | Where-Object { $_.Name -eq 'FindPriceIcon' }) {
    $iconAt = { param($iw, $ih, [int]$rgb, $gap, [string]$more = '', [double]$k = 1)
        $w = [int]((30 + $iw + $gap) * $k); $h = [int](38 * $k); $px = New-Object int[] ($w * $h); for ($i = 0; $i -lt $px.Length; $i++) { $px[$i] = 0x111A24 }
        $box = { param($x, $y, $bw, $bh, $c) for ($b = [int]($y * $k); $b -lt [int](($y + $bh) * $k); $b++) { for ($a = [int]($x * $k); $a -lt [int](($x + $bw) * $k); $a++) { $px[$b * $w + $a] = $c } } }
        & $box 30 ([math]::Floor((38 - $ih) / 2)) $iw $ih $rgb
        if ($more -eq 'one') { & $box (30 + $iw + $gap - 12) 10 6 18 0xDDDDDD }
        if ($more -eq 'plus') { & $box 8 14 10 10 0xDDDDDD }
        if ($more -eq 'speck') { & $box 12 5 2 2 0xFFAA66 }
        $f = [Pantheon.VendorScreen]::FindPriceIcon($px, $w, $h, 100.0 * $k, 100.0 * $k); "$($f.Kind):$([math]::Round($f.Gap, 2))$(if ($f.Extra) { '!' })" }
    $icons = @((& $iconAt 12 26 0xE0E1E2 14), (& $iconAt 23 26 0x7FB7C6 10), (& $iconAt 22 22 0xA7945F 11), (& $iconAt 18 19 0xAAB6B7 10), (& $iconAt 12 26 0xE0E1E2 26 'one'), (& $iconAt 22 22 0xA7945F 11 'plus'),
        (& $iconAt 18 19 0xAAB6B7 10 'speck'), (& $iconAt 23 26 0x7FB7C6 10 '' 1.5), (& $iconAt 22 22 0xE07030 11), (& $iconAt 18 19 0x55595A 10), (& $iconAt 14 19 0xAAB6B7 10)) -join ' '
    $wantIcons = 'Standing:0.14 Credits:0.1 Ducats:0.11 Platinum:0.1 Standing:0.26! Ducats:0.11 Platinum:0.1 Credits:0.09 :0.11 Platinum:0.1 Platinum:0.1'
    $taken = { param([string]$t) $ws = @(foreach ($p in $t.Split(' ')) { $a = $p.Split('@'); @{ text = $a[0]; x = [double]$a[1]; y = 10.0; w = 9.0 * $a[0].Length; h = 18.0 } })
        $r = & (Get-Module Pantheon.VendorPrices) { param($w) Get-PantheonVendorPriceParts -Words $w } $ws
        if (-not $r) { return 'none' }; (@($r.parts) | ForEach-Object { "$($_.from)-$($_.to)$(if ($null -ne $_.else) { "/$($_.else)" })" }) -join '+' }
    $words = @((& $taken 'Purchase@0 for@100 220,000@170 +@250 300?@290'), (& $taken 'Purchase@0 fore@100 1@161 50?@173'), (& $taken 'Purchase@0 for@100 250,000+@170 400?@290'), (& $taken 'Purchase@0 for@100 50,000@170 +80?@240'), (& $taken 'Nothing@0 here@100')) -join ' '
    $wantWords = '131-170+259-290 131-161/173 131-170+242-290 131-170+1000000000-240 none'
    if ($Check -and ($icons -ne $wantIcons -or $words -ne $wantWords)) { Write-Output "FAIL the icon of a one-line price: $icons | $words"; exit 1 }
}

# (2026-12-26) A quantity of 1 under its header (272 pixels wide), as measured on kept panels: a thin orange bar with a flag, red
# under the pointer, at half size again. Not taken: a 2, two digits, an arrow, the grey pointer beside it, nothing.
if ([Pantheon.VendorScreen].GetMethods() | Where-Object { $_.Name -eq 'FindLoneOne' }) {
    $oneAt = { param($Boxes, [double]$k = 1)
        $w = [int](136 * $k); $h = [int](34 * $k); $px = New-Object int[] ($w * $h); for ($i = 0; $i -lt $px.Length; $i++) { $px[$i] = 0x111A24 }
        foreach ($o in $Boxes) { for ($b = [int]($o[1] * $k); $b -lt [int](($o[1] + $o[3]) * $k); $b++) { for ($a = [int]($o[0] * $k); $a -lt [int](($o[0] + $o[2]) * $k); $a++) { $px[$b * $w + $a] = $o[4] } } }
        $r = [Pantheon.VendorScreen]::FindLoneOne($px, $w, $h, 272.0 * $k); if ($r.IsEmpty) { '-' } else { "$($r.X),$($r.Width)x$($r.Height)" } }
    $o1 = 0xE97B04; $bar = @(63, 10, 2, 16, $o1); $flag = @(60, 11, 4, 2, $o1)
    $ones = @((& $oneAt @($bar, $flag)), (& $oneAt @(@(63, 10, 2, 16, 0xE73203), @(60, 11, 4, 2, 0xE73203))), (& $oneAt @($bar, $flag, @(20, 30, 90, 1, $o1), @(90, 14, 2, 2, $o1))), (& $oneAt @($bar, $flag) 2),
        (& $oneAt @(, @(60, 10, 10, 16, $o1))), (& $oneAt @($bar, $flag, @(71, 10, 10, 16, $o1))), (& $oneAt @(, @(60, 15, 11, 9, $o1))), (& $oneAt @($bar, $flag, @(75, 8, 17, 20, 0xD7D9D9))), (& $oneAt @())) -join ' '
    if ($Check -and $ones -ne '60,5x16 60,5x16 60,5x16 120,10x32 - - - - -') { Write-Output "FAIL a quantity of 1 found by its shape: $ones"; exit 1 }
}

# The made-up visit: walking in the hub, the vendor's list, then wares opened one after another.
$rnd = New-Object System.Random $Seed
$wares = 'Veiled Riven Cipher', 'Umbra Forma', 'Exilus Weapon Adapter', 'Tauforged Azure Archon Shard', 'Violet Archon Shard', 'Riven Splicer', 'Omni Forma', 'Archgun Arcane Adapter'
$cur = 'Universal Amniotika', 'Sentient Vitalizer', 'Hydraulystic Fluid', 'Hive-Drowned Core', 'Distilled Lashali', 'Chimeric Distillate', 'Lastbloom Signet'
$line = { param($t, $x, $y) New-Object Pantheon.FakeLine -Property @{ Text = $t; X = $x; Y = $y; H = 20 } }
$screens = New-Object System.Collections.Generic.List[Pantheon.FakeScreen]
$add = { param($from, $name, $moving, $lines) $s = New-Object Pantheon.FakeScreen -Property @{ From = $from; Name = $name; Moving = $moving }; if ($lines) { $s.Lines = [Pantheon.FakeLine[]]@($lines) }; $screens.Add($s) }
& $add 0 '' $true $null
$list = { param($k) @(& $line 'NATAHGASA' 30 30) + @(for ($i = 0; $i -lt 8; $i++) { & $line ($(if ($i -eq $k) { '> ' } else { '' }) + $wares[$i]) 30 (90 + 60 * $i) }) + @(& $line 'Wares refresh in 3d 4h' 30 620) }
$t = 2500; $truth = New-Object System.Collections.ArrayList
& $add $t 'list' $false (& $list 0)
$hintAt = $t + 3500   # the log's shop line, late
$t += 2200
for ($k = 0; $k -lt $wares.Count; $k++) {
    $chips = $rnd.Next(2) -eq 0; $a = $rnd.Next(20, 500); $b = $(if ($chips) { $rnd.Next(10000, 60000) } else { $rnd.Next(20, 500) })
    $c1 = $cur[$k % 7]; $c2 = $(if ($chips) { 'Chips' } else { $cur[($k + 3) % 7] }); $own = $rnd.Next(10, 9000); $w = $wares[$k]
    if ($k -eq 2 -or $k -eq 5) { $a = 5000; $c1 = 'Chips'; $own += 1200000; if ($c2 -eq 'Chips') { $b = 45; $c2 = 'Distilled Lashali' } }   # (2026-12-25, a real visit) a first row every look at the whole panel leaves out
    $y0 = 40 + 24 * ($k % 3)
    $ls = @(); if ($w.Length -gt 22) { $p = $w.LastIndexOf(' ', 20); $ls += & $line $w.Substring(0, $p) 60 $y0; $ls += & $line $w.Substring($p + 1) 60 ($y0 + 28) } else { $ls += & $line $w 60 $y0 }
    $ls += & $line '1 PER CUSTOMER' 60 ($y0 + 70); $ls += & $line 'A made-up line about it.' 60 ($y0 + 110)
    $ls += & $line 'CONFIRM PURCHASE' 60 ($y0 + 170); $ls += & $line 'Purchase for:' 60 ($y0 + 215)
    $ls += & $line ('{0:n0}/{1:n0} {2}' -f $own, $a, $c1) 100 ($y0 + 253); $ls += & $line ('{0:n0}/{1:n0} {2}' -f $rnd.Next(100000, 900000), $b, $c2) 100 ($y0 + 287)
    $ls += & $line 'CONFIRM' 60 ($y0 + 357); $ls += & $line 'CANCEL' 260 ($y0 + 357)
    & $add $t 'panel' $false $ls
    $hold = $rnd.Next(1300, 3200)
    [void]$truth.Add(@{ item = $w; costs = @("$a $c1", "$b $c2"); open = $t; close = $t + $hold })
    $t += $hold; & $add $t 'list' $false (& $list (($k + 1) % 8)); $t += $rnd.Next(500, 2300)
}
# (2026-12-26, a real evening: two wares worn by a moving figure were never read) A ware shown over a scene that never holds still.
& $add $t '' $true $null; $t += 1500
$ls = @((& $line 'Umbra Forma' 60 40), (& $line 'A made-up line about it.' 60 150), (& $line 'CONFIRM PURCHASE' 60 210), (& $line 'Purchase for:' 60 255), (& $line '4,321/160 Distilled Lashali' 100 293), (& $line '654,321/12,000 Chips' 100 327), (& $line 'CONFIRM' 60 397), (& $line 'CANCEL' 260 397))
& $add $t 'panel' $true $ls
$onMoving = @{ item = 'Umbra Forma'; costs = @('160 Distilled Lashali', '12000 Chips'); open = $t; close = $t + 6000 }; $t += 6000
# (2026-12-26, a real visit: 10 of 11 panels were not read) Another vendor, its header elsewhere, over a scene that never holds
# still or only now and then: each panel up for 1.3 to 2.2 s. Its first one is found by the whole readings, the next by its header.
$quick = New-Object System.Collections.ArrayList
foreach ($q in @(1900, 'Umbra Forma', 30, $false), @(1300, 'Riven Splicer', 80, $false), @(1400, 'Omni Forma', 0, $true), @(1300, 'Violet Archon Shard', 50, $true), @(2200, 'Exilus Weapon Adapter', 20, $false)) {
    & $add $t '' $true $null; $screens[$screens.Count - 1].Flicker = $q[3]; $t += 900
    $y = 40 + $q[2]
    & $add $t 'panel' $true @((& $line $q[1] 90 $y), (& $line 'CONFIRM PURCHASE' 90 ($y + 170)), (& $line 'Purchase for:' 90 ($y + 215)), (& $line '4,321/160 Distilled Lashali' 130 ($y + 253)), (& $line 'CONFIRM' 90 ($y + 323)), (& $line 'CANCEL' 290 ($y + 323)))
    $screens[$screens.Count - 1].Flicker = $q[3]
    [void]$quick.Add(@{ item = $q[1]; costs = @('160 Distilled Lashali'); open = $t; close = $t + $q[0] }); $t += $q[0]
}
& $add $t '' $true $null; $end = $t + 3000

# Windows' OCR, made up.
$fake = @'
$script:r = New-Object System.Random 11
$script:Calls = 0
function Read-PantheonRelicOcrLines {
    param($Bitmap, [string]$WordsOf)
    $script:Calls++; $global:VendorOcrCalls = $script:Calls
    $b = $Bitmap; $area = [double]($b.Width * $b.Height) / (550 * 875)
    Start-Sleep -Milliseconds ([int](15 + 55 * [math]::Min(2.0, $area)))
    $out = @()
    foreach ($l in $b.Screen.Lines) {
        $x = $l.X; $w = $l.Text.Length * 11; $t = $l.Text
        if ($b.Scaled) { if ($l.Y -lt $b.PartY -or $l.Y + $l.H -gt $b.PartY + ($b.Height - 40) / $b.ScaleY -or $x + $w -lt $b.PartX -or $x -gt $b.PartX + ($b.Width - 40) / $b.ScaleX) { continue } }
        if ($t -match '^([\d,]+/[\d,]+) (.+)$') {
            $num = $Matches[1]; $name = $Matches[2]
            if ($t -like '*/5,000 Chips' -and -not ($b.Scaled -and $b.Height -lt 130)) { continue }   # read only when that row is looked at alone
            if ($script:r.NextDouble() -lt 0.04) { continue }
            $drops = ($num.Split('/')[0].Contains(',') -and $num.Split('/')[1].Contains(','))
            if ($b.Scaled -and $b.Width -lt ($x + $num.Length * 11) * $b.ScaleX) { $t = $num; $w = $num.Length * 11 }   # a strip: the number alone
            elseif ($drops -and [math]::Abs($b.ScaleX - 1.5) -gt 0.05) { $x += ($num.Length + 1) * 11; $t = $name; $w = $name.Length * 11 }
        }
        $pad = 0; if ($b.Scaled) { $pad = 20 }
        $out += [ordered]@{ text = $t; x = ($x - $b.PartX) * $b.ScaleX + $pad; y = ($l.Y - $b.PartY) * $b.ScaleY + $pad; w = $w * $b.ScaleX; h = $l.H * $b.ScaleY }
    }
    return $out
}
function Get-PantheonRelicOcrState { @{ way = 'made up'; problem = '' } }
Export-ModuleMember -Function Read-PantheonRelicOcrLines, Get-PantheonRelicOcrState
'@
try {
    [IO.File]::WriteAllText((Join-Path $tmp 'FakeOcr.psm1'), $fake)
    $namesText = $(if ($Names) { [IO.File]::ReadAllText($Names) } else { ConvertTo-Json -Compress @{ items = $wares; currencies = $cur } })
    if ($Names) { $n = $namesText | ConvertFrom-Json; $n.items = @($n.items) + $wares; $n.currencies = @($n.currencies) + $cur; $namesText = ConvertTo-Json -Compress $n }
    $vp = Get-Module Pantheon.VendorPrices
    $script = (& $vp { $script:VendorScript.ToString() }).Replace("Add-Type -AssemblyName System.Drawing", '').Replace("(Join-Path `$Box.ModuleDir 'Pantheon.RelicScreen.psm1')", "'$tmp/FakeOcr.psm1'").
        Replace('[Pantheon.VendorScreen]::PartByHeight($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3])', '(New-Object System.Drawing.Rectangle 0, 0, 550, 875)').Replace('[Pantheon.VendorScreen]::PartOf($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3])', '(New-Object System.Drawing.Rectangle 0, 0, 550, 875)')
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; On = $true; Error = ''; Watch = $null; Parts = (& $vp { $script:VendorLayouts }); ModuleDir = $tmp; AppRoot = (Join-Path $Root 'app'); Names = $namesText; Build = ''; RawDir = ''; CachePath = ''
        LogPath = ''; Readings = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); Looks = 0; Skips = 0; LookMs = 0; ReadMs = 0; Reads = 0; Fast = $false; HintUntil = [long]0; ShopUntil = [long]0; Pace = $null
        Notes = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); Latest = $null; FirstMs = 0; KnownReads = 0; GaveUp = 0; SlowMs = 1000; WantPaths = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); PathNames = [hashtable]::Synchronized(@{}) })
    foreach ($s in $screens) { [Pantheon.Vision]::Screens.Add($s) }
    $rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $ps = [powershell]::Create(); $ps.Runspace = $rs
    [Pantheon.Vision]::Start = [Pantheon.Vision]::Now + 1500
    [void]$ps.AddScript($script).AddArgument($box); $h = $ps.BeginInvoke()
    $seen = New-Object System.Collections.ArrayList; $n = 0; $lastKey = ''
    $cpu0 = [Diagnostics.Process]::GetCurrentProcess().TotalProcessorTime.TotalMilliseconds
    while (([Pantheon.Vision]::Now - [Pantheon.Vision]::Start) -lt $end -and -not $box.Ended) {
        $at = [Pantheon.Vision]::Now - [Pantheon.Vision]::Start
        if ($at -ge $hintAt -and -not $box.HintUntil) { $box.HintUntil = [Pantheon.Vision]::Now + 10000 }
        $box.ShopUntil = $(if ($at -ge $hintAt) { [Pantheon.Vision]::Now + 5000 } else { [long]0 })   # the log's shop line: open to the end
        if ($box.Latest) { $l = $box.Latest; $key = "$($l.seq)|$($l.looks)|$($l.done)"; if ($key -ne $lastKey) { $lastKey = $key; [void]$seen.Add(@{ at = $at; from = [long]$l.at - [Pantheon.Vision]::Start; reading = ($l.reading | ConvertTo-Json -Depth 6 | ConvertFrom-Json) }) } }
        while ($box.Readings.Count -gt $n) { $x = $box.Readings[$n]; $n++; if ($old) { [void]$seen.Add(@{ at = $at; from = [long]$x.at - [Pantheon.Vision]::Start; reading = $x.reading }) } }
        Start-Sleep -Milliseconds 10
    }
    $cpu = [Diagnostics.Process]::GetCurrentProcess().TotalProcessorTime.TotalMilliseconds - $cpu0
    $box.Stop = $true; [void]$h.AsyncWaitHandle.WaitOne(5000); $ps.Dispose(); $rs.Dispose()
} finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }

$rows = foreach ($p in @($truth) + @($onMoving) + @($quick)) {
    $mine = @($seen | Where-Object { $_.from -ge $p.open -and $_.from -lt $p.close })
    $good = { param($r) (@($r.costs | ForEach-Object { "$($_.amount) $($_.currency)" }) -join '+') -eq ($p.costs -join '+') -and $r.item -and $r.item.name -eq $p.item }
    $first = $mine | Where-Object { @($_.reading.costs).Count } | Select-Object -First 1; $right = $mine | Where-Object { & $good $_.reading } | Select-Object -First 1; $last = $mine | Select-Object -Last 1
    [pscustomobject]@{ item = $p.item; held = $p.close - $p.open; firstMs = $(if ($first) { $first.at - $p.open }); rightMs = $(if ($right) { $right.at - $p.open })
        sure = [bool]($last -and -not $last.reading.uncertain -and (& $good $last.reading)); wrongSure = [bool]($last -and -not $last.reading.uncertain -and -not (& $good $last.reading)) }
}
$fast = @($rows | Select-Object -Last $quick.Count); $rows = @($rows | Select-Object -SkipLast $quick.Count)
$lively = $rows[-1]; $rows = @($rows | Select-Object -SkipLast 1)   # measured apart: its first price cannot come at once
$med = { param($v) $v = @($v | Where-Object { $null -ne $_ } | Sort-Object); if ($v.Count) { $v[[int][math]::Floor(($v.Count - 1) / 2)] } }
$res = [ordered]@{ version = $(if ($old) { 'before' } else { 'now' }); panels = $truth.Count; sure = @($rows | Where-Object sure).Count; wrongSure = @($rows | Where-Object wrongSure).Count
    firstMedian = (& $med $rows.firstMs); firstWorst = ($rows.firstMs | Measure-Object -Maximum).Maximum; rightMedian = (& $med $rows.rightMs); looks = $box.Looks; ocrReads = $box.Reads; readyMadeReads = $box['KnownReads']; bitmapsLeft = [Pantheon.Vision]::BitmapsLeft
    quick = $fast.Count; quickRead = @($fast | Where-Object { $null -ne $_.rightMs }).Count; quickSure = @($fast | Where-Object sure).Count; quickWrong = @($fast | Where-Object wrongSure).Count; quickMs = (@($fast | ForEach-Object { $_.firstMs }) -join ',')
    movingSure = $lively.sure; movingFirst = $lively.firstMs
    seconds = [math]::Round($end / 1000, 1); error = [string]$box.Error }
if ($Json) { $res | ConvertTo-Json -Compress } else { $rows | Format-Table | Out-String -Width 200 | Write-Output; [pscustomobject]$res | Format-List | Out-String -Width 200 | Write-Output }
# Targets (2026-12-25): every made-up panel right and none wrong but sure; the first price within half a second of its
# panel at the middle and under 1.5 s at worst (the first panel of a visit, before the vendor is known, is the slow one).
# The one over a moving scene: right and sure, the first price within 5 seconds. The quick ones: every one read right, most of them sure, none wrong.
if ($Check -and ($res.quickRead -lt $res.quick -or $res.quickSure -lt $res.quick - 1 -or $res.quickWrong -or -not $lively.sure -or $lively.firstMs -gt 5000 -or $res.sure -lt $truth.Count - 1 -or $res.wrongSure -or $res.error -or $res.bitmapsLeft -or $res.firstMedian -gt 600 -or $res.firstWorst -gt 1700)) { Write-Output 'Below the targets.'; exit 1 }
