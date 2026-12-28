<#
.SYNOPSIS
    The checks of the Riven check (helper/Pantheon.RivenScreen.psm1), on made-up text lines only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'vision' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'riven' step (PowerShell 7 on Linux, with ChakraCore). What is real: the module, the engine
    files and the JavaScript engine. What is made up: the lines Windows' text recognition would give, the weapon's Riven and
    the game (no window is opened and no picture is taken). It writes one line a check, "ok   <name>" or "FAIL <name>",
    then "<n> checks, <m> failed". It writes only in a scratch folder under the temp folder, which it removes.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Watch', 'RivenScreen') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
$app = Join-Path $repo 'app'
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('riven-check-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $scratch)
$script:run = 0; $script:bad = 0
function Test-Riven([string]$Name, [scriptblock]$Body) {
    $script:run++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:bad++; Write-Output "FAIL $Name$said" }
}
# A card's lines, centred on x, as the text recognition gives them.
function New-Line([double]$Cx, [double]$Y, [string]$Text) { $w = $Text.Length * 13.0; return [ordered]@{ text = $Text; x = $Cx - $w / 2; y = $Y; w = $w; h = 24.0 } }
function New-Card([double]$Cx, [string]$Title, [string[]]$Stats) { $y = 640.0; New-Line $Cx 600 $Title; foreach ($s in $Stats) { New-Line $Cx $y $s; $y += 32 } }
$engine = $null
try {
    # The game's tables, cut down (tests/fixtures/screenread/data.js: facts of the game only).
    $data = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/screenread/data.js')); $data = $data.Substring($data.IndexOf('{')); $data = $data.Substring(0, $data.LastIndexOf('}') + 1)
    $engine = New-PantheonRivenEngine -AppRoot $app -Tables $data
    $old = @(New-Card 960 'Braton Prime Saticron' @('+222.7% Critical Chance', '+147.0% Multishot', '-34.2% Zoom'))
    $screen = @((New-Line 200 40 'INVENTORY / MODS')) + $old + @((New-Line 960 800 'CYCLE FOR 3,500'), (New-Line 1700 560 'BRATON PRIME'))
    $slip = @(New-Card 960 'Braton Prime Saticron' @('+222.7% Critical Chance', '+141.0% Multishot', '-34.2% Zoom'))

    Test-Riven 'the card is read among the screen''s other words: weapon, word, three stats, rank 8, each value with its roll and its range' {
        $c = @(Read-PantheonRivenLines -Engine $engine -Lines $screen)
        $s = @($c[0].read.stats)
        $c.Count -eq 1 -and $c[0].ok -and $c[0].read.weapon -eq 'Braton Prime' -and $c[0].read.word -eq 'Saticron' -and $s.Count -eq 3 -and $c[0].read.rank -eq 8 -and $s[2].curse -and
            @($s | Where-Object { $null -eq $_.roll -or $_.roll -lt 0 -or $_.roll -gt 1 -or $null -eq $_.least -or $null -eq $_.most }).Count -eq 0 -and $c[0].box.x -gt 500 -and $c[0].box.x + $c[0].box.w -lt 1500
    }
    Test-Riven 'a screen without a card, and no text at all, give no card' { @(Read-PantheonRivenLines -Engine $engine -Lines @((New-Line 100 100 'ARSENAL'))).Count -eq 0 -and @(Read-PantheonRivenLines -Engine $engine -Lines @()).Count -eq 0 }

    Test-Riven 'whole window, then the card alone: a reading is sure at the second look that agrees, kept once, and the whole window is read again every fourth look' {
        $t = New-PantheonRivenTrack -NowMs 1000
        $w0 = Update-PantheonRivenTrack -Track $t -Cards @(Read-PantheonRivenLines -Engine $engine -Lines $screen) -Whole -NowMs 1200
        $none = $null -eq $t.latest -and @($t.boxes).Count -eq 1 -and $w0 -lt 500
        $c = @(Read-PantheonRivenLines -Engine $engine -Lines $old)
        [void](Update-PantheonRivenTrack -Track $t -Cards $c -NowMs 1500); $first = -not $t.latest.sure -and $t.kept.Count -eq 0
        $w2 = Update-PantheonRivenTrack -Track $t -Cards $c -NowMs 2000; $second = $t.latest.sure -and $t.kept.Count -eq 1 -and $t.latest.seq -eq 2 -and $w2 -gt 1000
        [void](Update-PantheonRivenTrack -Track $t -Cards $c -NowMs 3500); [void](Update-PantheonRivenTrack -Track $t -Cards $c -NowMs 5000); $again = @($t.boxes).Count -eq 0
        [void](Update-PantheonRivenTrack -Track $t -Cards @(Read-PantheonRivenLines -Engine $engine -Lines $screen) -Whole -NowMs 6500); [void](Update-PantheonRivenTrack -Track $t -Cards $c -NowMs 7000)
        $none -and $first -and $second -and $again -and $t.latest.seq -eq 2 -and $t.latest.sure -and $t.kept.Count -eq 1
    }
    Test-Riven 'one look that reads a number otherwise is outvoted: what is shown stays, and only the right reading is kept' {
        $t = New-PantheonRivenTrack -NowMs 1000
        $a = @(Read-PantheonRivenLines -Engine $engine -Lines $old); $b = @(Read-PantheonRivenLines -Engine $engine -Lines $slip)
        [void](Update-PantheonRivenTrack -Track $t -Cards $a -Whole -NowMs 1100)
        $sures = @(foreach ($x in $a, $a, $b, $a, $a) { [void](Update-PantheonRivenTrack -Track $t -Cards $x -NowMs 2000); if (-not @($t.boxes).Count) { $t.boxes = @($a[0].box) }; $t.latest.sure })
        # The other number read twice, before the right one was: called sure for a moment, then outvoted and no longer kept.
        $t2 = New-PantheonRivenTrack -NowMs 1000
        foreach ($x in $b, $b, $a, $a, $a) { $t2.boxes = @($a[0].box); [void](Update-PantheonRivenTrack -Track $t2 -Cards $x -NowMs 2000) }
        ($sures -join ',') -eq 'False,True,True,True,True' -and $t.kept.Count -eq 1 -and $t.latest.seq -eq 2 -and $t2.latest.sure -and $t2.kept.Count -eq 1 -and $t2.latest.cards[0].read.stats[1].number -eq 147
    }
    Test-Riven 'two cards side by side, read apart: each its own reading, a place that gave nothing is let go, and new rolls after a cycle are a new reading' {
        $new = @(New-Card 1400 'Braton Prime Saticron' @('+220.0% Critical Chance', '+140.0% Multishot', '-35.0% Zoom'))
        $two = @(Read-PantheonRivenLines -Engine $engine -Lines (@($screen | Where-Object { $_.x -lt 1300 }) + $new))
        $t = New-PantheonRivenTrack -NowMs 1000
        [void](Update-PantheonRivenTrack -Track $t -Cards $two -Whole -NowMs 1100); $b2 = @($t.boxes).Count
        [void](Update-PantheonRivenTrack -Track $t -Cards $two -NowMs 1500); [void](Update-PantheonRivenTrack -Track $t -Cards $two -NowMs 2000); $k2 = $t.kept.Count
        [void](Update-PantheonRivenTrack -Track $t -Cards @($two[0], $null) -NowMs 2500)
        $b2 -eq 2 -and $k2 -eq 2 -and @($t.boxes).Count -eq 1 -and @($t.latest.cards).Count -eq 1
    }
    Test-Riven 'a card that is gone: a second look at its place, then the whole window; with nothing found the looks get rarer, and after ten minutes (two without the game''s log) the check ends' {
        $t = New-PantheonRivenTrack -NowMs 0
        $a = @(Read-PantheonRivenLines -Engine $engine -Lines $old)
        [void](Update-PantheonRivenTrack -Track $t -Cards $a -Whole -NowMs 100); [void](Update-PantheonRivenTrack -Track $t -Cards $a -NowMs 200)
        [void](Update-PantheonRivenTrack -Track $t -Cards @($null) -NowMs 1000); $still = @($t.boxes).Count
        # (a place that gave nothing is kept for one more look)
        [void](Update-PantheonRivenTrack -Track $t -Cards @($null) -NowMs 1500); $gone = @($t.boxes).Count
        $soon = Update-PantheonRivenTrack -Track $t -Cards @() -Whole -NowMs 3000; $late = Update-PantheonRivenTrack -Track $t -Cards @() -Whole -NowMs 90000
        $still -eq 1 -and $gone -eq 0 -and $late -gt $soon -and -not (Test-PantheonRivenIdle -Track $t -NowMs 590000) -and (Test-PantheonRivenIdle -Track $t -NowMs 601000) -and (Test-PantheonRivenIdle -Track $t -NowMs 130000 -Short) -and -not (Test-PantheonRivenIdle -Track $t -NowMs 110000 -Short)
    }
    Test-Riven 'at most 60 readings are held' {
        $t = New-PantheonRivenTrack -NowMs 0; $a = @(Read-PantheonRivenLines -Engine $engine -Lines $old)
        for ($i = 0; $i -lt 70; $i++) { $c = $a[0] | ConvertTo-Json -Depth 8 | ConvertFrom-Json; foreach ($s in $c.read.stats) { $s.number = 200 + $i / 10 }; $t.boxes = @($a[0].box); [void](Update-PantheonRivenTrack -Track $t -Cards @($c) -NowMs $i); $t.boxes = @($a[0].box); [void](Update-PantheonRivenTrack -Track $t -Cards @($c) -NowMs $i) }
        $t.kept.Count -eq 60 -and $t.kept[59].read.stats[0].number -eq 206.9
    }
    Test-Riven 'over the game: a row a stat with its value and roll, the curse named, the average of the good ones; a reading not sure yet is marked; numbers as the card writes them' {
        $t = New-PantheonRivenTrack -NowMs 0; $a = @(Read-PantheonRivenLines -Engine $engine -Lines $old)
        [void](Update-PantheonRivenTrack -Track $t -Cards $a -Whole -NowMs 1); [void](Update-PantheonRivenTrack -Track $t -Cards $a -NowMs 2); $o1 = Format-PantheonRivenOverlay -Latest $t.latest -NowMs 1000
        [void](Update-PantheonRivenTrack -Track $t -Cards $a -NowMs 3); $o2 = Format-PantheonRivenOverlay -Latest $t.latest -NowMs 1000
        $o1.rows[0].unsure -and $o2.title -eq 'Riven: Braton Prime Saticron' -and $o2.rows.Count -eq 4 -and $o2.rows[0].name -eq 'Critical Chance' -and $o2.rows[0].value -match '^\+222\.7%   \d{1,3}$' -and $o2.rows[2].name -eq 'Zoom (curse)' -and $o2.rows[2].value -match '^-34\.2%   (\d{1,3})$' -and [Math]::Abs([int]$Matches[1] - 100 * (1 - [double]$t.latest.cards[0].read.stats[2].roll)) -le 0.51 -and $o2.foot -match 'For a curse, 100 is the mildest' -and
            $o2.rows[3].pick -and -not $o2.rows[0].unsure -and $o2.until -eq 21000 -and $o2.riven -and (& (Get-Module Pantheon.RivenScreen) { (Format-PantheonRivenNumber faction 1.4) + ' ' + (Format-PantheonRivenNumber flat 2.7) }) -eq 'x1.40 +2.7'
    }
    Test-Riven 'what the page is told: nothing before the first start; the kept readings only with a reading it does not have; it survives JSON' {
        $none = Get-PantheonRivenState -Check $null
        $t = New-PantheonRivenTrack -NowMs 0; $a = @(Read-PantheonRivenLines -Engine $engine -Lines $old); foreach ($i in 1, 2) { $t.boxes = @($a[0].box); [void](Update-PantheonRivenTrack -Track $t -Cards $a -NowMs $i) }
        $c = [pscustomobject]@{ Box = [hashtable]::Synchronized(@{ Ended = $false; Stop = $false; Why = ''; Error = ''; Game = $true; Latest = $t.latest; Kept = $t.kept; SeenAt = [long]5; Looks = 3; LookMs = 90; StartedAt = [long]1 }); Shell = $null }
        $s = Get-PantheonRivenState -Check $c | ConvertTo-Json -Depth 10 -Compress | ConvertFrom-Json; $s2 = Get-PantheonRivenState -Check $c -Since 2
        Stop-PantheonRivenCheck -Check $c; $s3 = Get-PantheonRivenState -Check $c
        -not $none.on -and $s.on -and $s.latest.seq -eq 2 -and @($s.latest.cards).Count -eq 1 -and $s.latest.cards[0].read.stats[0].tag -eq 'WeaponCritChanceMod' -and @($s.kept).Count -eq 1 -and $null -eq $s2.kept -and -not $s3.on -and $s3.why -eq 'you'
    }
    Test-Riven 'the tables are made from the game data once per build, an older build''s copy goes, and there are none before the game data' {
        $raw = Join-Path $scratch 'raw'; $keep = Join-Path $scratch 'readers'; [void](New-Item -ItemType Directory $raw, $keep)
        $before = Get-PantheonRivenTables -AppRoot $app -RawDir $raw -CachePath (Join-Path $keep 'riven2-b2.json')
        [IO.File]::WriteAllText((Join-Path $keep 'riven-b1.json'), '{}'); [IO.File]::WriteAllText((Join-Path $keep 'riven-b2.json'), '{}')
        [IO.File]::WriteAllText((Join-Path $raw 'ExportUpgrades.json'), '{"ExportUpgrades":[{"uniqueName":"/L/Randomized/LotusRifleRandomModRare","upgradeEntries":[{"tag":"A","prefixTag":"p","suffixTag":"s","upgradeValues":[{"value":0.01,"locTag":"|val|% Zoom"}]}]}]}')
        [IO.File]::WriteAllText((Join-Path $raw 'ExportWeapons.json'), '{"ExportWeapons":[{"uniqueName":"/L/Gun","name":"Made Gun","productCategory":"LongGuns"}]}')
        $j = Get-PantheonRivenTables -AppRoot $app -RawDir $raw -CachePath (Join-Path $keep 'riven2-b2.json') | ConvertFrom-Json
        $files = @(Get-ChildItem $keep | ForEach-Object { $_.Name })
        $before -eq '' -and $j.weapons[0].name -eq 'Made Gun' -and $j.types.LotusRifleRandomModRare[0].tag -eq 'A' -and ($files -join ',') -eq 'riven2-b2.json'
    }
    Test-Riven 'the closer look enlarges small text more, and never past three times' { (Get-PantheonRivenEnlarge -LineHeight 14) -gt 2.5 -and (Get-PantheonRivenEnlarge -LineHeight 5) -eq 3 -and (Get-PantheonRivenEnlarge -LineHeight 60) -eq 1 -and (Get-PantheonRivenEnlarge -LineHeight 0) -eq 2 }
    Test-Riven 'the middle of the window, where the cycling screen has its card: inside the window at every size, and a card found on it enlarged is put back in the window''s own pixels' {
        $m = Get-PantheonRivenMiddle -Width 2560 -Height 1080
        $fit = -not @(foreach ($s in @(2560, 1080), @(1920, 1080), @(3840, 2160), @(1024, 768), @(1080, 1920)) { $x = Get-PantheonRivenMiddle -Width $s[0] -Height $s[1]; if ($x.x -lt 0 -or $x.x + $x.w -gt $s[0] -or $x.y + $x.h -gt $s[1] -or $x.by -lt 1 -or $x.w * $x.by -gt 2600) { 1 } }).Count
        $b = @(ConvertFrom-PantheonRivenPart -Cards @([pscustomobject]@{ ok = $true; box = [pscustomobject]@{ x = 1020; y = 420; w = 600; h = 400 }; lineH = 28.0 }) -Part $m)[0]
        $fit -and $m.x -lt 1100 -and $m.x + $m.w -gt 1460 -and $m.y -lt 660 -and $m.y + $m.h -gt 860 -and $m.by -eq 2 -and $b.box.x -eq $m.x + 500 -and $b.box.y -eq $m.y + 200 -and $b.box.w -eq 300 -and $b.lineH -eq 14
    }
    Test-Riven 'no picture is ever saved: the module has no way to write one' { [IO.File]::ReadAllText((Join-Path $repo 'helper/Pantheon.RivenScreen.psm1')) -notmatch '\.Save\(' }
} finally {
    if ($engine) { Close-PantheonEngineSession -Session $engine }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:run) checks, $($script:bad) failed"
exit [int][bool]$script:bad
