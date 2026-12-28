<#
.SYNOPSIS
    The checks of the Hex Overrides listed over the game in 1999 missions, on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'live' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'hex' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes. -Picture <file.png>: also draws the list on a grey ground (needs
    System.Drawing), to look at it without the game.
#>
param([string]$Picture = '')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Live', 'Overlay', 'Account') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
$script:hexRun = 0; $script:hexBad = 0
function Test-Hex([string]$Name, [scriptblock]$Body) {
    $script:hexRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:hexBad++; Write-Output "FAIL $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-hex-' + [guid]::NewGuid().ToString('N'))
try {
    # --- What an import keeps ---
    $set = [pscustomobject]@{ DataRoot = $scratch }
    $key = 'ab' * 32
    [void](New-Item -ItemType Directory -Path (Join-Path $scratch "accounts/$key") -Force)
    $up = '/Lotus/Upgrades/Calendar/'
    $inv = [Collections.Generic.Dictionary[string, object]]::new()
    $none = Get-PantheonCalendarTaken -Settings $set -Key $key
    $wroteNone = Update-PantheonCalendarTakenFromInventory -Settings $set -Key $key -Inventory $inv -SnapTime 5
    $yp = [Collections.Generic.Dictionary[string, object]]::new(); $rec = [Collections.Generic.Dictionary[string, object]]::new()
    $rec['ItemType'] = $up + 'MagnetStatusPull'
    $yp['Upgrades'] = @(($up + 'MagnetStatusPull'), ($up + 'AbilityStrength'), $rec, '<b>', 7, ($up + 'MadeUpNewThing'))
    $cp = [Collections.Generic.Dictionary[string, object]]::new(); $cp['Iteration'] = 25; $cp['YearProgress'] = $yp
    $inv['CalendarProgress'] = $cp
    $now = [long]1800000000000
    [void](Update-PantheonCalendarTakenFromInventory -Settings $set -Key $key -Inventory $inv -SnapTime ($now - 60000))
    $taken = Get-PantheonCalendarTaken -Settings $set -Key $key
    Test-Hex 'an import keeps the year, the time and the overrides taken (a path or a record), and leaves out what is no path' {
        $null -eq $none -and -not $wroteNone -and $taken.year -eq 25 -and $taken.at -eq $now - 60000 -and
            (@($taken.upgrades | ForEach-Object { ($_ -split '/')[-1] }) -join ',') -eq 'MagnetStatusPull,AbilityStrength,MagnetStatusPull,MadeUpNewThing'
    }
    $yp['Upgrades'] = @()
    [void](Update-PantheonCalendarTakenFromInventory -Settings $set -Key $key -Inventory $inv -SnapTime $now)
    $empty = Get-PantheonCalendarTaken -Settings $set -Key $key
    Test-Hex 'a year with none taken is kept as none, not as unknown' { $null -ne $empty -and $empty.year -eq 25 -and @($empty.upgrades).Count -eq 0 }

    # --- Which missions, and what the list says ---
    $head = '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
    $mission = { param([string]$Path, [string]$Name) @{ kind = 'mission'; name = $Name; levels = @(@{ seq = 1; at = 1; path = $Path; name = 'x' }) } }
    $in99 = & $mission '/Lotus/Levels/Proc/Vania/VaniaSurvivalTechrotWinterSnow' 'x'
    Test-Hex 'a 1999 mission is told by its level or its node''s name; a hub, another place and no mission are not' {
        (Test-PantheonLive1999Mission -Activity $in99) -and (Test-PantheonLive1999Mission -Activity (& $mission '/Lotus/Levels/Proc/Vania/VaniaCaptureFall' 'x')) -and
            -not (Test-PantheonLive1999Mission -Activity (& $mission '/Lotus/Levels/Proc/Vania/VaniaTailorShop' 'Made-up, Mars')) -and
            (Test-PantheonLive1999Mission -Activity @{ kind = 'mission'; name = ('"Made-up Plaza, H\u00F6llvania"' | ConvertFrom-Json) }) -and
            -not (Test-PantheonLive1999Mission -Activity (& $mission '/Lotus/Levels/Proc/Corpus/MadeUpVania' 'Made-up, Mars')) -and
            -not (Test-PantheonLive1999Mission -Activity @{ kind = 'hub'; name = ('"H\u00F6llvania Central Mall"' | ConvertFrom-Json) }) -and -not (Test-PantheonLive1999Mission -Activity $null)
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode850')
    Test-Hex 'the live reader''s own mission, with no level told yet, is taken without an error' { -not (Test-PantheonLive1999Mission -Activity $live.activity) }
    $cal = @{ year = 25; to = $now + 86400000; season = 'CST_WINTER' }
    $ask = { param($t, $c, $a = $in99) Get-PantheonLiveHexOverrides -Activity $a -Taken $t -Calendar $c -NowMs $now }
    $got = & $ask $taken $cal
    $told = (@($got.rows | ForEach-Object { "$($_.kind):$($_.name):$($_.member):$($_.count)" }) -join '; ') + " / $($got.note)"
    Test-Hex 'the list names the overrides in the game''s words, the always-on ones first, one taken twice counted' {
        if ($told -ne 'boost:Power Gains:Aoi:1; boost:Made Up New Thing::1; factor:Force Of Attraction:Aoi:2 / ') { Write-Host "    list: $told" }
        $told -eq 'boost:Power Gains:Aoi:1; boost:Made Up New Thing::1; factor:Force Of Attraction:Aoi:2 / '
    }
    Test-Hex 'nothing outside a 1999 mission' { $null -eq (& $ask $taken $cal (& $mission '/Lotus/Levels/Proc/Corpus/MadeUp' 'x')) }
    Test-Hex 'never a guess: no account copy, another year''s copy, no calendar or a year that has ended say "not known yet", with no rows' {
        $cases = @((& $ask $null $cal), (& $ask $taken @{ year = 26; to = $now + 1; season = 'CST_WINTER' }), (& $ask $taken $null), (& $ask $taken @{ year = 0; to = $now + 1; season = '' }), (& $ask $taken @{ year = 25; to = $now - 1; season = 'CST_FALL' }))
        @($cases | Where-Object { $_.note -eq 'Hex Overrides: not known yet' -and @($_.rows).Count -eq 0 }).Count -eq 5
    }
    Test-Hex 'a kept calendar whose season has ended still counts within the year' { @((& $ask $taken @{ year = 25; to = $now - 1; season = 'CST_SUMMER' }).rows).Count -eq 3 }
    Test-Hex 'an old account copy says how old it is; none taken is said' {
        $o = { param($h, $u) (& $ask @{ year = 25; at = $now - $h * 3600000; upgrades = $u } $cal).note }
        (& $o 1 @('a/AbilityStrength')) -eq '' -and (& $o 5 @('a/AbilityStrength')) -eq '(as of 5h ago)' -and (& $o 50 @()) -eq 'No Hex Overrides taken (as of 2d ago)'
    }

    # --- The lines over the game ---
    $rows = { param([int]$N) @(for ($i = 1; $i -le $N; $i++) { @{ text = "Made-up $i"; kind = 'boost'; icon = '' } }) }
    Test-Hex 'the list keeps to its band (to row 790) with any number of overrides, and says how many were left out' {
        $bad = @()
        foreach ($top in 440, 470, 534, 700) {
            foreach ($n in 0, 1, 12, 40) {
                foreach ($note in '', 'x') {
                    if (-not $n -and -not $note) { continue }
                    $l = Get-PantheonOverlayHexLines -Rows (& $rows $n) -Note $note -Top $top
                    $drawn = @($l.lines | Where-Object { $_.kind -eq 'boost' }).Count
                    $more = @($l.lines | Where-Object { $_.text -match '^\+(\d+) more$' } | ForEach-Object { [int]($_.text -replace '\D') })
                    $left = $(if ($more.Count) { $more[0] } else { 0 })
                    if ($top + $l.row * @($l.lines).Count -gt 790.01 -or $l.row -gt 23 -or $l.row -lt 15.9 -or $drawn + $left -ne $n) { $bad += "$n from $top" }
                }
            }
        }
        if ($bad.Count) { Write-Host ("    " + ($bad -join '; ')) }
        $bad.Count -eq 0 -and @((Get-PantheonOverlayHexLines -Rows (& $rows 12) -Note '(as of 5h ago)' -Top 440).lines).Count -eq 14
    }
    $draw = {   # a block of its own: it is compiled, and System.Drawing looked for, only when it runs
        $codes = 'AbilityStrength', 'Armor', 'EnergyRestoration', 'PunchToPrimary', 'MeleeAttackSpeed', 'ElectricStatusDamageAndChance', 'MagnetStatusPull', 'BlastEveryXShots', 'CloneActiveCompanionForEnergySpent', 'EnergyWavesOnCombo', 'GenerateOmniOrbsOnWeakKill', 'Armor'
        $full = & $ask @{ year = 25; at = $now - 18000000; upgrades = @($codes) } $cal
        $in = @($full.rows | ForEach-Object { @{ text = $(if ($_.count -gt 1) { "$($_.name) x$($_.count)" } else { $_.name }); kind = $_.kind; icon = (Join-Path $repo ('app/img/calendar/hex-' + $_.member.ToLowerInvariant() + '.png')) } })
        $k = 2.0; $lay = Get-PantheonOverlayHexLines -Rows $in -Note $full.note -Top 440
        $imgs = @{}; foreach ($r in $in) { if (-not $imgs.ContainsKey($r.icon)) { $imgs[$r.icon] = New-Object System.Drawing.Bitmap $r.icon } }
        $bmp = New-Object System.Drawing.Bitmap 480, ([int]($lay.row * $k * $lay.lines.Count) + 20)
        $g = [System.Drawing.Graphics]::FromImage($bmp); $bag = New-Object System.Collections.ArrayList
        $g.Clear([System.Drawing.Color]::FromArgb(255, 96, 104, 112)); $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'; $g.TranslateTransform(-10, 10)
        $font = New-Object System.Drawing.Font('Segoe UI', [single][Math]::Min(14 * $k, $lay.row * $k * 0.64), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
        Write-PantheonOverlayHexLines -Graphics $g -Bag $bag -Lines $lay.lines -Width 480 -Row ($lay.row * $k) -Font $font -Images $imgs
        $bmp.Save($Picture, [System.Drawing.Imaging.ImageFormat]::Png)
        Clear-PantheonOverlayBag -Bag $bag; $g.Dispose(); $bmp.Dispose(); $font.Dispose(); foreach ($i in $imgs.Values) { $i.Dispose() }
    }
    if ($Picture) { Add-Type -AssemblyName System.Drawing; . $draw }

    # --- Whose they are, with two accounts on one PC (last: the helper brings modules of its own) ---
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper
    $was = [AppDomain]::CurrentDomain.GetData('Pantheon.PlayAccount'); $wasOff = $env:PANTHEON_OVERLAY; $env:PANTHEON_OVERLAY = $null
    try {
        $two = Join-Path $scratch 'two'; $other = 'cd' * 32
        $set2 = [pscustomobject]@{ DataRoot = (Join-Path $two 'data'); ConfigRoot = (Join-Path $two 'config'); AppRoot = (Join-Path $repo 'app') }
        [void](New-Item -ItemType Directory -Path $set2.ConfigRoot -Force)
        # The first account is chosen and read first, the other one read last. A booster that ended leaves nothing to draw.
        $entries = @(foreach ($k in $key, $other) {
                $d = Join-Path $set2.DataRoot "accounts/$k"; [void](New-Item -ItemType Directory -Path $d -Force)
                [IO.File]::WriteAllText((Join-Path $d 'boosters.json'), (ConvertTo-Json -Depth 4 -InputObject @{ startedAt = 1; spans = @(@{ type = "Made$($k.Substring(0, 2))"; since = 1; to = 2 }) }))
                @{ key = $k; name = 'Made up'; importedAt = 1800000000000 + $(if ($k -eq $other) { 5 } else { 0 }) } })
        [IO.File]::WriteAllText((Join-Path $set2.DataRoot 'accounts/accounts.json'), (ConvertTo-Json -Depth 4 -InputObject @{ accounts = $entries }))
        [IO.File]::WriteAllText((Join-Path $set2.ConfigRoot 'settings.json'), "{`"account`":`"$key`"}")
        $boosts = {
            param([string]$Playing)
            [AppDomain]::CurrentDomain.SetData('Pantheon.PlayAccount', $Playing)
            $st = [pscustomobject]@{ Settings = $set2; BoostLog = $null; Overlay = $null; Live = @{ offset = 1; fileLength = 1; escMenuAt = $null; blessings = @{}
                    activity = @{ kind = 'mission'; state = 'playing'; missionType = 'MT_SURVIVAL'; relicRounds = 0 } } }
            & $helper { param($S) Update-PantheonBoosterColumn -State $S } $st
            (@($st.BoostLog.spans | ForEach-Object { $_.type }) -join ',')
        }
        $a1 = & $boosts $key; $a2 = & $boosts $other; $a3 = & $boosts ''
        Test-Hex 'the boosters over the game are those of the account playing; with none known, of the one chosen, not of the one read last' {
            if ("$a1 $a2 $a3" -cne 'Madeab Madecd Madeab') { throw "shown: $a1 $a2 $a3" }; $true }
    } finally { [AppDomain]::CurrentDomain.SetData('Pantheon.PlayAccount', $was); $env:PANTHEON_OVERLAY = $wasOff }
}
finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$script:hexRun checks, $script:hexBad failed"
if ($script:hexBad) { exit 1 }
