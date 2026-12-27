<#
.SYNOPSIS
    The checks of the counts shown over the 1999 calendar's prizes, on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'live' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'calendar' step (PowerShell 7 on Linux). It draws calendars itself, in the places and colours
    measured in the game (helper/PantheonCalendar.cs), never a picture of a game. It writes one line a check, "ok   <name>"
    or "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes. -Picture <file.png>: also draws the labels over a drawn calendar (needs
    System.Drawing), to look at them without the game.
#>
param([string]$Picture = '')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Live', 'Overlay', 'CalendarOwned') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @('System.Drawing.Common', 'System.Drawing.Primitives', 'System.Runtime', 'System.Runtime.InteropServices', 'System.Collections') } else { @('System.Drawing') })
if (-not ('Pantheon.CalendarScreen' -as [type])) { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $repo 'helper/PantheonCalendar.cs'))) -ReferencedAssemblies $refs }
# The drawn calendar: a list of filled boxes in the calendar's own 1440 x 1080, scaled into a picture.
Add-Type -TypeDefinition @'
public static class MadeUpScreen
{
    public static byte[] Fill(int w, int h, int ground) { var px = new byte[w * h * 4]; for (int i = 0; i < w * h; i++) Put(px, i * 4, ground); return px; }
    static void Put(byte[] px, int at, int rgb) { px[at] = (byte)rgb; px[at + 1] = (byte)(rgb >> 8); px[at + 2] = (byte)(rgb >> 16); px[at + 3] = 255; }
    public static void Box(byte[] px, int w, int h, double ox, double oy, double s, double x, double y, double bw, double bh, int rgb)
    {
        int x0 = (int)System.Math.Round(ox + x * s), x1 = (int)System.Math.Round(ox + (x + bw) * s), y0 = (int)System.Math.Round(oy + y * s), y1 = (int)System.Math.Round(oy + (y + bh) * s);
        for (int j = System.Math.Max(0, y0); j < System.Math.Min(h, y1); j++) for (int i = System.Math.Max(0, x0); i < System.Math.Min(w, x1); i++) Put(px, (j * w + i) * 4, rgb);
    }
}
'@
$script:calRun = 0; $script:calBad = 0
function Test-Cal([string]$Name, [scriptblock]$Body) {
    $script:calRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:calBad++; Write-Output "FAIL $Name$said" }
}
$script:Colours = @{ CST_WINTER = 0x9DB8C6; CST_SPRING = 0xDCB8B8; CST_SUMMER = 0xD9C587; CST_FALL = 0xDAAD76 }
function New-MadeUpCalendar {
    # At: where the screen begins across the window (-1: the middle). Pointer: the day pointed at; Picked: the framed day.
    param([int]$W = 1440, [int]$H = 1080, [int]$At = -1, [string]$Season = 'CST_SUMMER', [int]$Lead = 4, [int]$Length = 31, [int]$Today = 4, [int]$Picked = 0, [int]$Pointer = 0, [bool]$Tiles = $true, [string]$Blue = '', [switch]$Covered, [switch]$Vignette)
    $s = [Math]::Min($H / 1080.0, $W / 1440.0); $ox = $(if ($At -ge 0) { $At } else { ($W - 1440 * $s) / 2 }); $oy = ($H - 1080 * $s) / 2
    $px = [MadeUpScreen]::Fill($W, $H, 0x283C5A)
    $box = { param($x, $y, $bw, $bh, $rgb) [MadeUpScreen]::Box($px, $W, $H, $ox, $oy, $s, $x, $y, $bw, $bh, $rgb) }
    & $box 27 57 1390 868 0xE2E3E2
    for ($i = 0; $i -lt 42; $i++) {
        $x = 57 + 113 * ($i % 7); $y = 222 + 113 * [Math]::Floor($i / 7); $d = $i - $Lead + 1
        $c = $(if ($d -lt 1 -or $d -gt $Length) { 0xC8C8C7 } elseif ($d -eq $Today) { 0x779685 } elseif ($d -lt $Today) { 0x757575 } else { $script:Colours[$Season] })
        # Seen in Spring 1999 (2026-12-26): the blank cell in the bottom left corner is darker (172) than a day gone by with
        # the pointer on it (181 here), and today may be in a month that comes after (Today over the month's length).
        if ($Vignette -and $i -eq 35) { $c = 0xACACAC }
        if ($d -eq $Pointer) { $c = $(if ($d -lt $Today) { $(if ($Vignette) { 0xB5B5B5 } else { 0xA9A9A9 }) } elseif ($Season -eq 'CST_SPRING') { 0xDBC9C9 } else { 0xE7DEC0 }) }
        if ($d -eq $Picked -or $d -eq $Pointer) { & $box $x $y 108 108 $(if ($d -eq $Picked) { 0x262626 } else { 0x4A4A48 }); & $box ($x + 2) ($y + 2) 104 104 $c } else { & $box $x $y 108 108 $c }
        if ($d -ge 1 -and $d -le $Length) { & $box ($x + 84) ($y + 10) 14 16 0x111111 }
        if ($d -eq 8) { & $box ($x + 14) ($y + 32) 62 62 0x3A6FC0 }   # an event's picture
    }
    if ($Tiles) { foreach ($k in 0, 1) { $x = @(964, 1168)[$k]; & $box $x 622 158 156 0x686868; & $box ($x + 3) 625 150 148 0xD3D4D3; if ($Blue -and $Blue[$k] -eq 'b') { & $box ($x + 9) 631 138 136 0x3A7FD2 } } }
    if ($Covered) { & $box 243 168 956 740 0xDEDFDE }   # the Overrides window over it
    return @{ px = $px; w = $W; h = $H }
}
function Read-MadeUp($Pic, [string]$Season = 'CST_SUMMER', [double]$Hint = -1) { return [Pantheon.CalendarScreen]::ReadBytes($Pic.px, $Pic.w, $Pic.h, (Get-PantheonCalendarMonths -Season $Season), $Hint) }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-calendar-' + [guid]::NewGuid().ToString('N'))
try {
    [void](New-Item -ItemType Directory -Path $scratch -Force)
    # --- The log: at the computer or not ---
    $live = New-PantheonLiveState -Path 'none'
    $head = '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
    Test-Cal 'the log tells when the ship''s 1999 computer opens and closes; a new game starts with it closed' {
        Add-PantheonLiveLines -Live $live -Lines @($head)
        $a = [long]$live.pomAt
        Add-PantheonLiveLines -Live $live -Lines @('20.000 Script [Info]: RetroMessenger.lua: DBG: HudVis 1', '21.000 Script [Info]: RetroMap.lua: DBG: HudVis 2', '22.000 Script [Info]: RetroMap.lua: DBG: HudVis 1')
        $b = [long]$live.pomAt
        Add-PantheonLiveLines -Live $live -Lines @('30.000 Script [Info]: RetroMessenger.lua: DBG: HudVis 0')
        $c = [long]$live.pomAt; $left = [long]$live.pomLeftAt
        Add-PantheonLiveLines -Live $live -Lines @('40.000 Script [Info]: RetroMessenger.lua: DBG: HudVis 1', $head)
        $a -eq 0 -and $b -gt 0 -and $c -eq 0 -and $left - $b -eq 10000 -and [long]$live.pomAt -eq 0
    }
    # --- The picture ---
    Test-Cal 'the calendar is found at five window sizes, ultrawide and 4:3 too, with its month, the day picked, today and the two prizes' {
        $bad = @(foreach ($z in @(1440, 1080), @(1920, 1080), @(2560, 1080), @(2560, 1440), @(1280, 720)) {
            $r = Read-MadeUp (New-MadeUpCalendar -W $z[0] -H $z[1] -Picked 8 -Blue ' b')
            if (-not ($r.Found -and $r.Lead -eq 4 -and $r.Length -eq 31 -and $r.Picked -eq 8 -and $r.Today -eq 4 -and $r.Tiles -and -not $r.BlueLeft -and $r.BlueRight)) { "$($z -join 'x'): $($r | ConvertTo-Json -Compress)" }
        })
        if ($bad.Count) { Write-Host ('    ' + ($bad -join "`n    ")) }
        $bad.Count -eq 0
    }
    Test-Cal 'a calendar not in the middle of a wide window is found too, and at once with the last place as a hint' {
        $p = New-MadeUpCalendar -W 2560 -H 1080 -At 300 -Picked 8
        $r = Read-MadeUp $p; $q = Read-MadeUp $p -Hint $r.X
        $r.Found -and [Math]::Abs($r.X - 300) -le 2 -and $r.Picked -eq 8 -and $r.Tiles -and $q.Found -and $q.X -eq $r.X
    }
    Test-Cal 'every month of the four seasons is told by its blank cells' {
        $bad = @(foreach ($season in 'CST_WINTER', 'CST_SPRING', 'CST_SUMMER', 'CST_FALL') {
            $m = Get-PantheonCalendarMonths -Season $season
            for ($i = 0; $i -lt 6; $i += 2) {
                $r = Read-MadeUp (New-MadeUpCalendar -W 1280 -H 720 -Season $season -Lead $m[$i] -Length $m[$i + 1] -Today 0 -Picked 12) $season
                if (-not $r.Found -or $r.Lead -ne $m[$i] -or $r.Length -ne $m[$i + 1] -or $r.Picked -ne 12) { "$season $i $($r.Found) $($r.Lead)/$($r.Length) $($r.Picked)" }
            }
        })
        if ($bad.Count) { Write-Host ('    ' + ($bad -join '; ')) }
        $bad.Count -eq 0
    }
    Test-Cal 'no calendar: a plain picture, noise, and the Overrides window over it' {
        $noise = New-MadeUpCalendar; (New-Object Random 7).NextBytes($noise.px)
        -not (Read-MadeUp @{ px = [MadeUpScreen]::Fill(1920, 1080, 0xC8C8C7); w = 1920; h = 1080 }).Found -and -not (Read-MadeUp $noise).Found -and -not (Read-MadeUp (New-MadeUpCalendar -Covered)).Found
    }
    Test-Cal 'the day picked is told from the one pointed at; without prizes on the screen there are none' {
        $r = Read-MadeUp (New-MadeUpCalendar -Picked 8 -Pointer 23); $n = Read-MadeUp (New-MadeUpCalendar -Picked 5 -Tiles $false)
        $r.Picked -eq 8 -and $n.Found -and -not $n.Tiles
    }

    # --- Which prizes ---
    $si = '/Lotus/StoreItems/Types/'; $shard = $si + 'Gameplay/NarmerSorties/ArchonCrystal'; $misc = $si + 'Items/MiscItems/'; $rec = $si + 'Recipes/Components/'
    $now = [long]1800000000000
    $rew = { param([int]$Day, $a, $b) @{ day = $Day; events = @(@{ type = 'CET_REWARD'; item = $a }, @{ type = 'CET_REWARD'; item = $b }) } }
    $cal = @{ season = 'CST_SUMMER'; year = 25; to = $now + 86400000; list = @(@{ day = 185; events = @(@{ type = 'CET_CHALLENGE'; item = '/Lotus/x' }) },
        (& $rew 189 ($misc + 'WeaponMeleeArcaneUnlocker') ($rec + 'OrokinCatalystBlueprint')), (& $rew 204 ($shard + 'Amar') ($shard + 'VioletMythic')),
        (& $rew 229 '/Lotus/Types/StoreItems/Packages/Calendar/CalendarKuvaBundleSmall' '/Lotus/Types/StoreItems/Boosters/AffinityBooster3DayStoreItem'),
        (& $rew 241 '/Lotus/StoreItems/Upgrades/Mods/FusionBundles/CircuitSilverSteelPathFusionBundle' '/Lotus/Types/BoosterPacks/CalendarArtifactPack')) }
    $shown = { param($pic, $c = $cal) (@(Get-PantheonCalendarPrizesShown -Calendar $c -Reading (Read-MadeUp $pic) -NowMs $now | ForEach-Object { ($_ -split '/')[-1] }) -join ',') }
    Test-Cal 'the two prizes are those of the day picked, by the game''s own world state' {
        (& $shown (New-MadeUpCalendar -Picked 23)) -eq 'ArchonCrystalAmar,ArchonCrystalVioletMythic' -and (& $shown (New-MadeUpCalendar -Picked 8 -Blue ' b')) -eq 'WeaponMeleeArcaneUnlocker,OrokinCatalystBlueprint' -and
            (& $shown (New-MadeUpCalendar -Lead 0 -Today 0 -Picked 17)) -eq 'CalendarKuvaBundleSmall,AffinityBooster3DayStoreItem'
    }
    Test-Cal 'a day just clicked, the pointer still on it, is taken though today''s could be what shows: only one of the two has prizes' {
        (& $shown (New-MadeUpCalendar -Pointer 23)) -eq 'ArchonCrystalAmar,ArchonCrystalVioletMythic'
    }
    Test-Cal 'today a prize day too: the blueprint''s blue tile tells which of the two shows, else nothing is said' {
        (& $shown (New-MadeUpCalendar -Today 8 -Pointer 23)) -eq 'ArchonCrystalAmar,ArchonCrystalVioletMythic' -and (& $shown (New-MadeUpCalendar -Today 8 -Pointer 23 -Blue ' b')) -eq 'WeaponMeleeArcaneUnlocker,OrokinCatalystBlueprint' -and
            (& $shown (New-MadeUpCalendar -Today 8 -Pointer 23 -Blue 'bb')) -eq ''
    }
    Test-Cal 'the other way round on the screen: the blue tile puts the blueprint in its place' { (& $shown (New-MadeUpCalendar -Picked 8 -Blue 'b ')) -eq 'OrokinCatalystBlueprint,WeaponMeleeArcaneUnlocker' }
    Test-Cal 'never a guess: no prize tiles, a day without prizes, a season that is over, no calendar' {
        $p = New-MadeUpCalendar -Picked 23
        (& $shown (New-MadeUpCalendar -Picked 23 -Tiles $false)) -eq '' -and (& $shown (New-MadeUpCalendar -Picked 12)) -eq '' -and (& $shown $p @{ season = 'CST_SUMMER'; to = $now - 1; list = $cal.list }) -eq '' -and
            (& $shown $p $null) -eq '' -and (Get-PantheonCalendarMonths -Season 'CST_X').Count -eq 0
    }

    # --- 2026-12-26, the owner: "I was clicking around the 1999 calendar and now the item counts stopped working" ---
    $spring = @{ season = 'CST_SPRING'; year = 26; to = $now + 86400000; list = @((& $rew 97 ($misc + 'WeaponMeleeArcaneUnlocker') ($misc + 'WeaponPrimaryArcaneUnlocker')),
        (& $rew 161 ($misc + 'WeaponPrimaryArcaneUnlocker') '/Lotus/StoreItems/Types/BoosterPacks/CalendarRivenPack'), @{ day = 165; events = @(@{ type = 'CET_CHALLENGE'; item = '/Lotus/x' }) }, @{ day = 166; events = @() },
        (& $rew 181 ($shard + 'Orange') '/Lotus/Types/StoreItems/Packages/Calendar/CalendarVosforPack')) }
    $inSpring = { param($pic) (@(Get-PantheonCalendarPrizesShown -Calendar $spring -Reading (Read-MadeUp $pic 'CST_SPRING') -NowMs $now | ForEach-Object { ($_ -split '/')[-1] }) -join ',') }
    Test-Cal 'Spring: the calendar is not lost with the pointer on any day, gone by or to come, and the day picked stays the one framed' {
        $bad = @(foreach ($p in 1..30) {
            if ($p -ne 10 -and ($g = & $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 14 -Picked 10 -Pointer $p -Vignette)) -ne 'WeaponPrimaryArcaneUnlocker,CalendarRivenPack') { "June $p '$g'" }
            if ($p -ne 7 -and ($g = & $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 4 -Length 30 -Today 99 -Picked 7 -Pointer $p -Vignette)) -ne 'WeaponMeleeArcaneUnlocker,WeaponPrimaryArcaneUnlocker') { "April $p '$g'" }
        })
        if ($bad.Count) { Write-Host ('    ' + ($bad -join '; ')) }
        $bad.Count -eq 0
    }
    Test-Cal 'a prize day just clicked, gone by or to come, the pointer still on it' {
        (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 14 -Pointer 10 -Vignette)) -eq 'WeaponPrimaryArcaneUnlocker,CalendarRivenPack' -and (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 14 -Pointer 30 -Vignette)) -eq 'ArchonCrystalOrange,CalendarVosforPack' -and
            (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 4 -Length 30 -Today 99 -Pointer 7 -Vignette)) -eq 'WeaponMeleeArcaneUnlocker,WeaponPrimaryArcaneUnlocker'
    }
    Test-Cal 'a blue ground on a prize that is no blueprint takes no counts away when the day is sure; beside a birthday, whose two buttons look like prizes, it does' {
        (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 14 -Picked 30 -Blue ' b')) -eq 'ArchonCrystalOrange,CalendarVosforPack' -and (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 14 -Pointer 30 -Blue ' b')) -eq 'ArchonCrystalOrange,CalendarVosforPack' -and
            (& $inSpring (New-MadeUpCalendar -Season CST_SPRING -Lead 2 -Length 30 -Today 15 -Pointer 30 -Blue ' b')) -eq ''
    }

    # --- The counts ---
    $file = Join-Path $scratch 'inventory.json'
    [IO.File]::WriteAllText($file, ('{"FusionPoints":61234,"MiscItems":[{"ItemCount":1234,"ItemType":"/Lotus/Types/Items/MiscItems/Kuva"},{"ItemType":"/Lotus/Types/Items/MiscItems/WeaponMeleeArcaneUnlocker","ItemCount":7},' +
        '{"ItemCount":4,"ItemType":"/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar"},{"ItemCount":2,"ItemType":"/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmarMythic"},{"ItemCount":3,"ItemType":"/Lotus/Types/Items/MiscItems/OrokinCatalyst"}],' +
        '"Recipes":[{"ItemCount":5,"ItemType":"/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint"}],"Boosters":[{"ExpiryDate":' + ($now / 1000 + 183600) + ',"ItemType":"/Lotus/Types/Boosters/AffinityBooster"}]}'))
    $held = Read-PantheonCalendarHeld -Path $file -Calendar $cal
    $say = { param([string]$p, $h = $held, [long]$at = $now) $l = Get-PantheonCalendarLabel -Path $p -Held $h -At $at -NowMs $now; "$($l.main)|$($l.sub)|$($l.note)" }
    Test-Cal 'an arcane adapter, Kuva, Endo and a blueprint with the built ones beside it' {
        $got = @((& $say ($misc + 'WeaponMeleeArcaneUnlocker')), (& $say $cal.list[3].events[0].item), (& $say $cal.list[4].events[0].item), (& $say ($rec + 'OrokinCatalystBlueprint'))) -join '; '
        if ($got -ne 'You have 7|Melee Arcane Adapter|; You have 1,234|Kuva|; You have 61,234|Endo|; You have 5|Orokin Catalyst Blueprint|+ 3 built') { Write-Host "    $got" }
        $got -eq 'You have 7|Melee Arcane Adapter|; You have 1,234|Kuva|; You have 61,234|Endo|; You have 5|Orokin Catalyst Blueprint|+ 3 built'
    }
    Test-Cal 'Archon shards by colour, the Tauforged ones apart; one you have none of says 0' {
        $got = @((& $say ($shard + 'Amar')), (& $say ($shard + 'VioletMythic'))) -join '; '
        if ($got -ne 'You have 4|Crimson Archon Shard|+ 2 Tauforged; You have 0|Tauforged Violet Archon Shard|+ 0 plain') { Write-Host "    $got" }
        $got -eq 'You have 4|Crimson Archon Shard|+ 2 Tauforged; You have 0|Tauforged Violet Archon Shard|+ 0 plain'
    }
    Test-Cal 'a booster says how long yours still runs; a random pack, a missing copy and a prize that no list can count say so; an old copy its age' {
        $got = @((& $say $cal.list[3].events[1].item), (& $say $cal.list[4].events[1].item), (& $say ($shard + 'Amar') $null), (& $say '/Lotus/StoreItems/Upgrades/Skins/MadeUpNewThing'), (& $say ($misc + 'WeaponMeleeArcaneUnlocker') $held ($now - 7300000))) -join '; '
        $want = 'Runs 2d 3h more|Affinity Booster|; Not known until opened|Random Arcane|; No account copy yet|Crimson Archon Shard|; Count not known|Made Up New Thing|; You have 7|Melee Arcane Adapter|as of 2h ago'
        if ($got -ne $want) { Write-Host "    $got" }
        $got -eq $want
    }
    Test-Cal 'an inventory that cannot be read gives no counts' { $null -eq (Read-PantheonCalendarHeld -Path (Join-Path $scratch 'none.json') -Calendar $cal) }

    # --- The labels ---
    $pic = New-MadeUpCalendar -W 1920 -H 1080 -Picked 23
    $labels = Get-PantheonCalendarLabels -Calendar $cal -Reading (Read-MadeUp $pic) -Held $held -At $now -NowMs $now
    $area = New-Object PSObject -Property @{ X = 100; Y = 50; Width = 1920; Height = 1080 }
    $row = Get-PantheonOverlayPrizeRow -Data $labels -Area $area
    Test-Cal 'each label stands right above its prize, the two side by side without touching, on the game''s window' {
        $a = $row.labels[0]; $b = $row.labels[1]
        $mid = { param($l) $row.x + $l.x + $l.w / 2 - 100 }
        [Math]::Abs((& $mid $a) - (240 + 1043)) -le 2 -and [Math]::Abs((& $mid $b) - (240 + 1247)) -le 2 -and $a.x + $a.w -lt $b.x -and $row.y + $row.h -eq 50 + 622 - 8 -and $a.main -eq 'You have 4' -and $null -eq (Get-PantheonOverlayPrizeRow -Data @{ list = @() } -Area $area)
    }
    $draw = {
        $bmp = New-Object System.Drawing.Bitmap 1920, 1080, ([System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
        $d = $bmp.LockBits((New-Object System.Drawing.Rectangle 0, 0, 1920, 1080), 'WriteOnly', $bmp.PixelFormat); [Runtime.InteropServices.Marshal]::Copy($pic.px, 0, $d.Scan0, $pic.px.Length); $bmp.UnlockBits($d)
        $g = [System.Drawing.Graphics]::FromImage($bmp); $bag = New-Object System.Collections.ArrayList
        $g.TextRenderingHint = 'AntiAliasGridFit'; $g.TranslateTransform($row.x - 100, $row.y - 50)
        Write-PantheonOverlayPrizeRow -Graphics $g -Bag $bag -Row $row
        $bmp.Save($Picture, [System.Drawing.Imaging.ImageFormat]::Png); Clear-PantheonOverlayBag -Bag $bag; $g.Dispose(); $bmp.Dispose()
    }
    if ($Picture) { Add-Type -AssemblyName System.Drawing; . $draw }
}
finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$script:calRun checks, $script:calBad failed"
if ($script:calBad) { exit 1 }
