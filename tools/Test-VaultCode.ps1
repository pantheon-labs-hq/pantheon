<#
.SYNOPSIS
    The checks of the numbers under a Spy vault's code on Fornax and of the marks on its consoles, on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'live' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'vault' step (PowerShell 7 on Linux). It draws rows of three symbols itself from the small
    pictures in helper/PantheonVault.cs (turned, tinted, near and far), never a picture of a game: so it shows that the reader
    works, not how often it is right in the game. It writes one line a check, "ok   <name>" or "FAIL <name>", then
    "<n> checks, <m> failed". It opens no window, sends nothing and writes nothing.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @('System.Drawing.Common', 'System.Drawing.Primitives', 'System.Runtime', 'System.Runtime.InteropServices', 'System.Collections', 'System.Threading') } else { @('System.Drawing') })
if (-not ('Pantheon.VaultCode' -as [type])) { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $repo 'helper/PantheonVault.cs'))) -ReferencedAssemblies $refs }
# A made-up row, 7 frames wide: each symbol's picture (0: an empty frame, 9: a frame with stripes) drawn turned round the row's
# middle. Tint: added to blue and taken from red; Noise: how much each pixel is off by.
Add-Type -TypeDefinition @'
public static class MadeUpRow
{
    public static byte[] Draw(string[] pictures, int[] code, int w, int h, double frame, double degrees, int tint, int noise)
    {
        var px = new byte[w * h * 3]; var rnd = new System.Random(7); double a = degrees * System.Math.PI / 180, c = System.Math.Cos(a), s = System.Math.Sin(a);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
        {
            double dx = x + 0.5 - w / 2.0, dy = y + 0.5 - h / 2.0, u = dx * c + dy * s, v = -dx * s + dy * c; int r = 18, g = 26, b = 34;
            for (int i = 0; i < 3; i++)
            {
                double fx = ((u - (i - 1) * 1.6 * frame) / frame + 0.5) * 16, fy = (v / (frame * 1.2) + 0.5) * 20;
                if (fx < 0 || fy < 0 || fx >= 16 || fy >= 20) continue;
                int cx = (int)fx, cy = (int)fy;
                if (code[i] >= 1 && code[i] <= 5) { var p = System.Convert.FromBase64String(pictures[code[i] - 1]); int o = (cy * 16 + cx) * 3; r = p[o]; g = p[o + 1]; b = p[o + 2]; }
                else if (cx == 0 || cy == 0 || cx == 15 || cy == 19) { r = 90; g = 190; b = 200; }
                else if (code[i] == 9 && cy % 4 < 2) { r = 200; g = 190; b = 90; }
            }
            int n = noise > 0 ? rnd.Next(-noise, noise + 1) : 0, k = (y * w + x) * 3;
            px[k] = Clip(r - tint + n); px[k + 1] = Clip(g + n); px[k + 2] = Clip(b + tint + n);
        }
        return px;
    }
    // A made-up vault, w x h: signs (number, middle, width, turn, lean, foot, height for its width, light) on a dark, grainy wall; a console's has its lit foot.
    public static byte[] Vault(string[] pictures, double[][] signs, int w, int h)
    {
        var px = new byte[w * h * 3]; var rnd = new System.Random(3); for (int i = 0; i < w * h; i++) { int n = rnd.Next(-8, 9); px[i * 3] = Clip(30 + n); px[i * 3 + 1] = Clip(36 + n); px[i * 3 + 2] = Clip(46 + n); }
        foreach (var q in signs) {
            var p = System.Convert.FromBase64String(pictures[(int)q[0] - 1]); double sw = q[3], sh = sw * q[7], c = System.Math.Cos(q[4]), s = System.Math.Sin(q[4]); int far = (int)(sh * 1.6);
            for (int y = (int)q[2] - far; y < q[2] + far; y++) for (int x = (int)q[1] - far; x < q[1] + far; x++) {
                if (x < 0 || y < 0 || x >= w || y >= h) continue;
                double dy = y + 0.5 - q[2], dx = x + 0.5 - q[1] - q[5] * dy, u = (dx * c + dy * s) / sw + 0.5, v = (-dx * s + dy * c) / sh + 0.5; int k = (y * w + x) * 3;
                if (u >= 0 && v >= 0 && u < 1 && v < 1) { int o = ((int)(v * 20) * 16 + (int)(u * 16)) * 3; px[k] = Clip((int)(p[o] * q[8])); px[k + 1] = Clip((int)(p[o + 1] * q[8])); px[k + 2] = Clip((int)(p[o + 2] * q[8])); }
                else if (q[6] > 0 && System.Math.Abs(u - 0.5) < 0.1 && v >= 1 && v < 1.25) { px[k] = 190; px[k + 1] = 240; px[k + 2] = 235; }
            }
        }
        return px;
    }
    // The same picture in another light: each pixel times by, and the light added, more where it is bright already.
    public static byte[] Lit(byte[] a, double by, int r, int g, int b)
    {
        var o = new byte[a.Length]; for (int i = 0; i < a.Length; i += 3) { double k = 0.4 + 1.2 * (a[i] + a[i + 1] + a[i + 2]) / 765.0; o[i] = Clip((int)(a[i] * by + r * k)); o[i + 1] = Clip((int)(a[i + 1] * by + g * k)); o[i + 2] = Clip((int)(a[i + 2] * by + b * k)); }
        return o;
    }
    static byte Clip(int v) { return (byte)System.Math.Max(0, System.Math.Min(255, v)); }
}
'@
$script:run = 0; $script:bad = 0
function Test-Vault([string]$Name, [scriptblock]$Body) {
    $script:run++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:bad++; Write-Output "FAIL $Name$said" }
}
function Read-MadeUp([int[]]$Code, [int]$W = 560, [double]$Turn = 0, [int]$Tint = 0, [int]$Noise = 0) {
    $h = [int]($W * 0.38)
    return , [Pantheon.VaultCode]::ReadBytes([MadeUpRow]::Draw([Pantheon.VaultCode]::Pictures, $Code, $W, $h, $W / 7.0, $Turn, $Tint, $Noise), $W, $h)
}
$say = { param($s) (@($s | ForEach-Object { $_.Number }) -join '') }

Test-Vault 'each of the five symbols is told in each of the three places' {
    $miss = @(foreach ($i in 1..5) { $c = @($i, (($i + 1) % 5 + 1), (($i + 3) % 5 + 1)); $got = & $say (Read-MadeUp $c); if ($got -ne ($c -join '')) { "$($c -join '') as $got" } })
    if ($miss.Count) { Write-Host "    $($miss -join ', ')" }; -not $miss.Count }
Test-Vault 'the same symbol twice, and three times' { (& $say (Read-MadeUp @(3, 3, 1))) -eq '331' -and (& $say (Read-MadeUp @(4, 4, 4))) -eq '444' }
Test-Vault 'a code far away, seen at a slant, in blue light, with a grainy picture' {
    (& $say (Read-MadeUp @(2, 3, 1) -W 150)) -eq '231' -and (& $say (Read-MadeUp @(4, 5, 3) -Turn 10)) -eq '453' -and (& $say (Read-MadeUp @(5, 1, 2) -Turn -10)) -eq '512' -and
    (& $say (Read-MadeUp @(1, 4, 5) -Tint 35)) -eq '145' -and (& $say (Read-MadeUp @(3, 2, 4) -Noise 25)) -eq '324' }
Test-Vault 'a symbol that is none of the five, or an empty frame, gets no number, and the others keep theirs' { (& $say (Read-MadeUp @(2, 9, 1))) -eq '201' -and (& $say (Read-MadeUp @(0, 3, 9))) -eq '030' }
Test-Vault 'nothing there: no number' { (& $say (Read-MadeUp @(0, 0, 0))) -eq '000' -and (& $say ([Pantheon.VaultCode]::ReadBytes((New-Object byte[] (300 * 110 * 3)), 300, 110))) -eq '000' }
Test-Vault 'each number stands under its symbol, also under one not known' {
    $s = Read-MadeUp @(4, 5, 0); $w = 560 / 7.0
    [Math]::Abs($s[0].X - (280 - 1.6 * $w)) -lt 8 -and [Math]::Abs($s[1].X - 280) -lt 8 -and [Math]::Abs($s[2].X - (280 + 1.6 * $w)) -lt 14 }
Test-Vault 'the box shows the three symbols whole and little more, a little wider while one is not known, and the whole row with fewer' {
    # The symbols' frames are 80 wide and 96 high here, their middles at 852, 980 and 1108 across and 406 down.
    $row = New-Object System.Drawing.Rectangle 700, 300, 560, 213; $a = [Pantheon.VaultCode]::Shown((Read-MadeUp @(4, 5, 3)), $row)
    $whole = { param($r) $r.X -le 812 -and $r.Right -ge 1148 -and $r.Y -le 358 -and $r.Bottom -ge 454 }
    $ones = @(foreach ($c in @(4, 5, 0), @(4, 0, 3), @(0, 5, 3)) { $b = [Pantheon.VaultCode]::Shown((Read-MadeUp $c), $row); (& $whole $b) -and $b.Width -lt 450 })
    (& $whole $a) -and $a.Width -lt 385 -and $a.Height -lt 160 -and $ones -notcontains $false -and [Pantheon.VaultCode]::Shown((Read-MadeUp @(4, 0, 0)), $row) -eq $row -and [Pantheon.VaultCode]::Shown($null, $row) -eq $row }

# The choice among the shots.
Import-Module (Join-Path $repo 'helper/Pantheon.Overlay.psm1') -Force -DisableNameChecking
function New-Shot([double]$Score, [string]$Code) { @{ score = $Score; img = $null; marks = @($Code.ToCharArray() | ForEach-Object { @{ n = [int][string]$_; x = 0.0 } }) } }
$told = { param($shots) $b = Select-PantheonJokerShot -Shots $shots; "$($b.score):$(@($b.marks | ForEach-Object { $_.n }) -join '')" }
Test-Vault 'of three shots the one with the most symbols known is shown, then the clearest' {
    (& $told @((New-Shot 15 '450'), (New-Shot 9 '453'), (New-Shot 11 '453'))) -eq '11:453' -and (& $told @((New-Shot 9 '453'))) -eq '9:453' }
Test-Vault 'a symbol that two shots read differently gets no number' { (& $told @((New-Shot 15 '453'), (New-Shot 9 '253'), (New-Shot 9 '003'))) -eq '15:053' }
$likely = { param($Score, $Code, $Guess) $s = New-Shot $Score $Code; for ($i = 0; $i -lt 3; $i++) { $s.marks[$i]['g'] = [int][string]$Guess[$i] }; $s }
Test-Vault 'a symbol not known in one shot is taken from another that knows it, or when two have the same guess, never against another' {
    (& $told @((New-Shot 15 '025'), (New-Shot 9 '520'))) -eq '15:525' -and (& $told @((& $likely 15 '025' '525'), (& $likely 9 '025' '525'))) -eq '15:525' -and
    (& $told @(& $likely 15 '025' '525')) -eq '15:025' -and (& $told @((& $likely 15 '025' '525'), (& $likely 9 '025' '425'), (& $likely 8 '025' '525'))) -eq '15:025' -and
    (& $told @((New-Shot 15 '330'), (& $likely 9 '330' '331'), (New-Shot 8 '334'))) -eq '8:334' }
Test-Vault 'without the symbol reader the clearest shot is shown, with no numbers' { (& $told @((New-Shot 9 ''), (New-Shot 15 ''))) -eq '15:' }

# The consoles (helper/Pantheon.VaultMarks.psm1). A made-up vault at 1920 x 1080: Consoles: number, middle, width; Up: how many
# signs are over the pillar.
function Find-MadeUp([double[][]]$Consoles, [int[]]$Code, [int]$Up = 0) {
    $all = @(foreach ($c in $Consoles) { , [double[]]@($c[0], $c[1], $c[2], $c[3], 0, (-($c[1] - 960) / 1080 * 1.1), 1, 1.28, 1.5) })
    if ($Up -ge 1) { $all += , [double[]]@($Code[0], 880, 150, 32, -0.77, 0, 0, 1.6, 1.5) }
    if ($Up -ge 2) { $all += , [double[]]@($Code[1], 960, 128, 32, 0, 0, 0, 1.6, 1.5) }
    return , [Pantheon.VaultSigns]::FindBytes([MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]$all, 1920, 1080), 1920, 1080, $Code)
}
function Step-Vault($Steps, $Signs, [int]$Looks = 2) { $m = @(); for ($i = 0; $i -lt $Looks; $i++) { $m = $Steps.Update($Signs) }; return (@($m | ForEach-Object { "$($_.Steps)$(if ($_.Next) { '!' })@$([int]($_.X / 10) * 10)" }) -join ' ') }
function New-Sign([int]$Number, [double]$X, [double]$Y = 500, [double]$W = 80, [int]$Place = 0, [double]$Fit = 0.8, [double]$Lead = 0.3, [double]$Foot = 0.4, [double]$Turn = 0) {
    $s = New-Object Pantheon.VaultSign; $s.Number = $Number; $s.X = $X; $s.Y = $Y; $s.W = $W; $s.H = $W * 1.28; $s.Place = $Place; $s.Fit = $Fit; $s.Lead = $Lead; $s.Foot = $Foot; $s.Turn = $Turn; return $s
}
function New-Signs { $l = New-Object 'System.Collections.Generic.List[Pantheon.VaultSign]'; foreach ($s in $args) { $l.Add($s) }; return , $l }
$rowOf = [double[][]]@(@(1, 400, 560, 90), @(2, 680, 560, 90), @(3, 960, 560, 90), @(4, 1240, 560, 90), @(5, 1520, 560, 90))
$near = { param($signs, $consoles) $bad = @(foreach ($c in $consoles) { if (-not @($signs | Where-Object { $_.Place -eq 0 -and $_.Number -eq $c[0] -and [Math]::Abs($_.X - $c[1]) -lt 12 -and [Math]::Abs($_.Y - $c[2]) -lt 16 -and $_.Foot -ge 0.12 }).Count) { $c[0] } }); if ($bad.Count) { Write-Host "    not found: $($bad -join ', ')" }; -not $bad.Count }
Test-Vault 'the five consoles are found and told apart in a straight row, in a V and in a diamond' {
    $v = [double[][]]@(@(1, 420, 480, 66), @(2, 660, 530, 84), @(3, 960, 620, 120), @(4, 1260, 530, 84), @(5, 1500, 480, 66))
    $d = [double[][]]@(@(1, 460, 540, 88), @(2, 720, 470, 60), @(3, 960, 700, 130), @(4, 1200, 470, 60), @(5, 1460, 540, 88))
    (& $near (Find-MadeUp $rowOf @(4, 5, 3)) $rowOf) -and (& $near (Find-MadeUp $v @(4, 5, 3)) $v) -and (& $near (Find-MadeUp $d @(4, 5, 3)) $d) }
Test-Vault 'the next console is marked, and after each press the one after it, those pressed called done' {
    $s = New-Object Pantheon.VaultSteps (, [int[]]@(4, 5, 3))
    $a = Step-Vault $s (Find-MadeUp $rowOf @(4, 5, 3)); $b = Step-Vault $s (Find-MadeUp $rowOf @(4, 5, 3) 1); $c = Step-Vault $s (Find-MadeUp $rowOf @(4, 5, 3) 2)
    if ("$a|$b|$c" -ne '1st!@1240 2nd@1520 3rd@960|1st done@1240 2nd!@1520 3rd@960|1st done@1240 2nd done@1520 3rd!@960') { Write-Host "    $a | $b | $c" }
    $a -eq '1st!@1240 2nd@1520 3rd@960' -and $b -eq '1st done@1240 2nd!@1520 3rd@960' -and $c -eq '1st done@1240 2nd done@1520 3rd!@960' }
Test-Vault 'a press heard counts once, whether the picture shows it before, after or not at all' {
    $all = @((New-Sign 4 1200), (New-Sign 5 1500), (New-Sign 3 900)); $one = New-Sign 4 850 150 30 1 0.8 0.3 0 -0.8; $two = New-Sign 5 930 130 30 2 0.8 0.3 0 0
    $none = New-Signs @all; $up1 = New-Signs @all $one; $up2 = New-Signs @all $one $two
    $new = { New-Object Pantheon.VaultSteps (, [int[]]@(4, 5, 3)) }
    $told = @(
        # Heard first, shown later, and the same for the second press soon after.
        $s = & $new; [void]$s.Update($none, 1000, 0, 0); $s.Hear(2000); $s.Pressed; foreach ($t in 4000, 4200) { [void]$s.Update($up1, $t, 0, 0) }; $s.Pressed; $s.Hear(5000); $s.Pressed; foreach ($t in 5400, 5600) { [void]$s.Update($up2, $t, 0, 0) }; $s.Pressed
        '|'  # Shown first, its sound told after.
        $s = & $new; foreach ($t in 1000, 1200) { [void]$s.Update($up1, $t, 0, 0) }; $s.Hear(900); $s.Pressed; $s.Hear(1900); $s.Pressed; $s.Hear(6000); $s.Pressed
        '|'  # Only heard: three presses, a fourth sound (the data) changes nothing.
        $s = & $new; foreach ($t in 1000, 5000, 9000, 13000) { $s.Hear($t); $s.Pressed }
        '|'  # A second press heard that was none: nothing is next, until the picture shows the real one.
        $s = & $new; foreach ($t in 1000, 1200) { [void]$s.Update($up1, $t, 0, 0) }; $s.Hear(6000); foreach ($i in 1..6) { $m = $s.Update($up1, 6000 + 200 * $i, 0, 0) }; [string]$s.Doubt; @($m | Where-Object { $_.Next }).Count
        foreach ($t in 9000, 9200) { $m = $s.Update($up2, $t, 0, 0) }; $s.Pressed; @($m | Where-Object { $_.Next })[0].Steps) -join ' '
    if ($told -ne '1 1 2 2 | 1 1 2 | 1 2 3 3 | True 0 2 3rd') { Write-Host "    $told"; $false } else { $true } }
Test-Vault 'between whole looks the consoles are followed where they were: the same signs, a press noticed, and also once the picture has moved' {
    $code = [int[]]@(4, 5, 3); $f = New-Object Pantheon.VaultFinder (, $code); $s = New-Object Pantheon.VaultSteps (, $code)
    $draw = { param([int]$Up, [double]$By) $l = @(foreach ($c in $rowOf) { , [double[]]@($c[0], ($c[1] + $By), $c[2], $c[3], 0, (-($c[1] + $By - 960) / 1080 * 1.1), 1, 1.28, 1.5) }); if ($Up) { $l += , [double[]]@(4, (880 + $By), 150, 32, -0.77, 0, 0, 1.6, 1.5) }; return , [MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]$l, 1920, 1080) }
    $show = { param($signs) (@($signs | Where-Object { $_.Place -eq 0 } | Sort-Object Number | ForEach-Object { "$($_.Number)@$([int][Math]::Round($_.X / 10) * 10)" }) -join ' ') }
    $still = & $draw 0 0; $a = $f.FindBytes($still, 1920, 1080); $w1 = $f.Whole; $b = $f.FindBytes($still, 1920, 1080); $w2 = $f.Whole; [void]$s.Update($a); [void]$s.Update($b)
    $one = & $draw 1 0; foreach ($i in 1..4) { $c = $f.FindBytes($one, 1920, 1080); $w3 = $f.Whole; [void]$s.Update($c) }
    $moved = $f.FindBytes((& $draw 1 -90), 1920, 1080); $w4 = $f.Whole
    $told = "$w1 $w2 $w3 $w4 | $(& $show $a) | $(& $show $b) | $($s.Pressed) | $(& $show $moved)"
    if ($told -ne 'True False False False | 1@400 2@680 3@960 4@1240 5@1520 | 1@400 2@680 3@960 4@1240 5@1520 | 1 | 1@310 2@590 3@870 4@1150 5@1430') { Write-Host "    $told"; $false } else { $true } }
Test-Vault 'while the picture moves the marks stay, each on its own console, and one hidden for a moment keeps its mark, but no longer' {
    $code = [int[]]@(4, 5, 3); $f = New-Object Pantheon.VaultFinder (, $code); $s = New-Object Pantheon.VaultSteps (, $code); $got = @(); $whole = 0
    # The player turns: 45 pixels a look. Then the star is hidden for two looks, and then for good.
    foreach ($i in 0..13) {
        $by = -45 * [math]::Min($i, 6); $l = @(foreach ($c in $rowOf) { if ($c[0] -ne 4 -or $i -lt 8 -or $i -eq 10) { , [double[]]@($c[0], ($c[1] + $by), $c[2], $c[3], 0, 0, 1, 1.28, 1.5) } })
        $m = $s.Update($f.FindBytes([MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]$l, 1920, 1080), 1920, 1080), 1000 + 150 * $i, $f.MoveX, $f.MoveY); if ($i -and $f.Whole) { $whole++ }
        $got += "$(@($m | Where-Object { $_.Next -and [Math]::Abs($_.X - 1240 - $by) -lt 45 }).Count)$(@($m | Where-Object { -not $_.Next -and ([Math]::Abs($_.X - 1520 - $by) -lt 45 -or [Math]::Abs($_.X - 960 - $by) -lt 45) }).Count)$($m.Count)"
    }
    $told = $got -join ' '; if ($told -ne '000 123 123 123 123 123 123 123 123 123 123 123 123 123') { Write-Host "    $told, $whole whole looks" }
    $got[1..12] -notcontains '022' -and @($got[1..12] | Where-Object { $_ -ne '123' }).Count -eq 0 }
Test-Vault 'the consoles are told in a dark vault, a bright one, and in blue and in warm light' {
    $b = [MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]@(foreach ($c in $rowOf) { , [double[]]@($c[0], $c[1], $c[2], $c[3], 0, (-($c[1] - 960) / 1080 * 1.1), 1, 1.28, 1.5) }), 1920, 1080)
    $bad = @(foreach ($l in @('dark', 0.5, 0, 0, 0), @('bright', 1.3, 15, 15, 15), @('blue', 0.65, 20, 80, 140), @('warm', 0.8, 70, 45, 20)) {
        $got = [Pantheon.VaultSigns]::FindBytes([MadeUpRow]::Lit($b, $l[1], $l[2], $l[3], $l[4]), 1920, 1080, [int[]]@(4, 5, 3))
        if (-not (& $near $got $rowOf) -or @($got | Where-Object { $_.Place -eq 0 -and ($_.Left -or [Pantheon.VaultSteps]::Sure($_)) }).Count -ne 5) { $l[0] } })
    if ($bad.Count) { Write-Host "    $($bad -join ', ')" }; -not $bad.Count }
Test-Vault 'the reels of the Joker itself are no consoles' {
    $l = @(for ($i = 0; $i -lt 3; $i++) { , [double[]]@(@(3, 3, 1)[$i], (820 + 140 * $i), 540, 90, 0, 0, 0, 1.28, 1.5) })
    $got = [Pantheon.VaultSigns]::FindBytes([MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]$l, 1920, 1080), 1920, 1080, [int[]]@(3, 3, 1)); $sure = @($got | Where-Object { $_.Place -eq 0 -and [Pantheon.VaultSteps]::Sure($_) }); if ($sure.Count) { Write-Host "    $(@($sure | ForEach-Object { "$($_.Number)@$([int]$_.X),$([int]$_.Y) w$([int]$_.W) fit $([math]::Round($_.Fit, 2)) foot $([math]::Round($_.Foot, 2))" }) -join '; ')" }; -not $sure.Count }
Test-Vault 'one symbol twice in the code: its console stays the next one after the first press' {
    $s = New-Object Pantheon.VaultSteps (, [int[]]@(3, 3, 1)); $a = Step-Vault $s (Find-MadeUp $rowOf @(3, 3, 1)); $b = Step-Vault $s (Find-MadeUp $rowOf @(3, 3, 1) 1); $c = Step-Vault $s (Find-MadeUp $rowOf @(3, 3, 1) 2)
    if ("$a|$b|$c" -ne '1st, 2nd!@960 3rd@400|1st done, 2nd!@960 3rd@400|1st done, 2nd done@960 3rd!@400') { Write-Host "    $a|$b|$c"; $false } else { $true } }
Test-Vault 'a pale fifth console is told as the one symbol left, only while the other four are told' {
    # The moon with some of the hook in it: too like both to be told alone.
    $p = [Pantheon.VaultCode]::Pictures; $a = [Convert]::FromBase64String($p[0]); $b = [Convert]::FromBase64String($p[1]); $mix = New-Object byte[] $a.Length
    for ($i = 0; $i -lt $a.Length; $i++) { $mix[$i] = [byte][int](0.65 * $a[$i] + 0.35 * $b[$i]) }
    $o = 0; foreach ($y in 0..19) { foreach ($x in 0..15) { if ($x -eq 0 -or $x -eq 15 -or $y -eq 0 -or $y -eq 19) { $mix[$o] = 60; $mix[$o + 1] = 130; $mix[$o + 2] = 140 }; $o += 3 } }
    $pics = @($p[0], $p[1], $p[2], $p[3], $p[4], [Convert]::ToBase64String($mix)); $look = { param($nums) , [Pantheon.VaultSigns]::FindBytes([MadeUpRow]::Vault($pics, [double[][]]@($nums | ForEach-Object { , [double[]]@($_, $(if ($_ -eq 6) { 400 } else { 400 + 280 * ($_ - 1) }), 560, 90, 0, 0, 1, 1.28, 1.5) }), 1920, 1080), 1920, 1080, [int[]]@(1, 4, 5)) }
    $all = @((& $look @(6, 2, 3, 4, 5)) | Where-Object { $_.Place -eq 0 -and $_.Number -eq 1 }); $few = @((& $look @(6, 2, 3, 4)) | Where-Object { $_.Place -eq 0 -and $_.Number -eq 1 -and ($_.Left -or [Pantheon.VaultSteps]::Sure($_)) })
    if ($all.Count) { Write-Host "    fit $($all[0].Fit), lead $($all[0].Lead), left $($all[0].Left)" }
    $all.Count -eq 1 -and $all[0].Left -and [Math]::Abs($all[0].X - 400) -lt 20 -and -not $few.Count }
Test-Vault 'a wall with no consoles: no sign, no mark' { $n = [Pantheon.VaultSigns]::FindBytes([MadeUpRow]::Vault([Pantheon.VaultCode]::Pictures, [double[][]]@(), 1280, 720), 1280, 720, [int[]]@(1, 2, 3)); $n.Count -eq 0 }
Test-Vault 'a symbol that comes twice is marked once, with both steps' {
    (Step-Vault (New-Object Pantheon.VaultSteps (, [int[]]@(3, 3, 1))) (New-Signs (New-Sign 3 900) (New-Sign 1 300))) -eq '1st, 2nd!@900 3rd@300' }
Test-Vault 'nothing is marked from one look, from a console not surely told, or while the picture moves' {
    $code = , [int[]]@(4, 5, 3); $s = New-Object Pantheon.VaultSteps $code
    (Step-Vault $s (New-Signs (New-Sign 4 900)) 1) -eq '' -and (Step-Vault $s (New-Signs (New-Sign 4 960)) 1) -eq '' -and (Step-Vault $s (New-Signs (New-Sign 4 962)) 1) -eq '1st!@960' -and
    (Step-Vault (New-Object Pantheon.VaultSteps $code) (New-Signs (New-Sign 4 900 -Fit 0.6))) -eq '' -and (Step-Vault (New-Object Pantheon.VaultSteps $code) (New-Signs (New-Sign 4 900 -Lead 0.05))) -eq '' -and
    (Step-Vault (New-Object Pantheon.VaultSteps $code) (New-Signs (New-Sign 4 900 -Foot 0))) -eq '' -and (Step-Vault (New-Object Pantheon.VaultSteps $code) (New-Signs (New-Sign 4 900) (New-Sign 4 300))) -eq '' }
Test-Vault 'no mark after a symbol of the code that is not known' { (Step-Vault (New-Object Pantheon.VaultSteps (, [int[]]@(4, 0, 3))) (New-Signs (New-Sign 4 900) (New-Sign 3 300))) -eq '1st!@900' }
Test-Vault 'a small sign counts as a press only in two looks, in its place over the pillar, and the second only beside the first' {
    $code = , [int[]]@(4, 5, 3); $c = New-Sign 3 900; $one = New-Sign 4 850 150 30 1 -Turn -0.8 -Foot 0; $two = New-Sign 5 930 130 30 2 -Foot 0
    $s = New-Object Pantheon.VaultSteps $code; [void]$s.Update((New-Signs $c $one)); $p1 = $s.Pressed; [void]$s.Update((New-Signs $c $one)); $p2 = $s.Pressed
    [void]$s.Update((New-Signs $c)); $p3 = $s.Pressed
    $alone = New-Object Pantheon.VaultSteps $code; foreach ($i in 1..3) { [void]$alone.Update((New-Signs $c $two)) }
    $off = New-Object Pantheon.VaultSteps $code; foreach ($i in 1..3) { [void]$off.Update((New-Signs $c $one (New-Sign 5 600 300 30 2 -Foot 0))) }
    $both = New-Object Pantheon.VaultSteps $code; foreach ($i in 1..2) { [void]$both.Update((New-Signs $c $one $two)) }
    # A piece of a console's own frame (a tall thin one, and one that lies on a console): no press.
    $onto = New-Object Pantheon.VaultSteps $code; $thin = New-Object Pantheon.VaultSteps $code; $tall = New-Sign 4 850 150 18 1 -Turn -0.8 -Foot 0; $tall.H = 60
    foreach ($i in 1..3) { [void]$onto.Update((New-Signs $c (New-Sign 2 500 300 70 -Lead 0.05) (New-Sign 4 510 320 30 1 -Turn -0.8 -Foot 0))); [void]$thin.Update((New-Signs $c $tall)) }
    "$p1$p2$p3$($alone.Pressed)$($off.Pressed)$($both.Pressed)$($onto.Pressed)$($thin.Pressed)" -eq '01101200' }
Test-Vault 'a mark stands round its console, in the game window''s own place and size, with its step above it' {
    $m = New-Object Pantheon.VaultMark; $m.X = 960; $m.Y = 540; $m.W = 80; $m.H = 100; $m.Lean = 0.2; $m.Steps = '1st'; $m.Next = $true
    $r = Get-PantheonOverlayVaultMark -Mark $m -W 1920 -H 1080 -Area ([pscustomobject]@{ X = 100; Y = 50; Width = 960; Height = 540 }); $m.Next = $false
    $l = Get-PantheonOverlayVaultMark -Mark $m -W 1920 -H 1080 -Area ([pscustomobject]@{ X = 100; Y = 50; Width = 960; Height = 540 })
    $xs = @(0, 2, 4, 6 | ForEach-Object { $r.x + $r.corners[$_] }); $ys = @(1, 3, 5, 7 | ForEach-Object { $r.y + $r.corners[$_] })
    [Math]::Abs(($xs | Measure-Object -Average).Average - 580) -lt 1 -and [Math]::Abs(($ys | Measure-Object -Average).Average - 320) -lt 1 -and
    $ys[2] -gt 345 -and $ys[0] -lt 295 -and $r.corners[0] -lt $r.corners[6] -and $r.y + $r.plate[3] -le $ys[0] -and $r.line -gt $l.line -and
    $null -eq (Get-PantheonOverlayVaultMark -Mark $m -W 0 -H 0 -Area $null) }
Write-Output "$script:run checks, $script:bad failed"
exit [int][bool]$script:bad
