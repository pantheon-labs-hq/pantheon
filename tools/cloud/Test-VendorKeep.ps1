# The way from a panel's looks to a kept price and the page's answer, run on Linux with the helper's own functions
# (2026-12-25; tools/test-cloud.sh vendor). Made-up names, lines and prices; the reader's thread is played by hand (its
# Box filled in), and there is no window, no picture and no web request. Exit code 1 when a check fails.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('vendor-keep-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $scratch)
$env:PANTHEON_VENDOR_PRICES = 'on'; $env:PANTHEON_NO_SCREEN = $null; $env:PANTHEON_HOME = $scratch; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$failed = 0
$check = { param($what, $ok, $more) if ($ok) { Write-Output "ok   $what" } else { $script:failed++; Write-Output "FAIL $what  $more" } }
try {
    Import-Module (Join-Path $root 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $m = Get-Module Pantheon.Helper
    $vp = & $m { Get-Module Pantheon.VendorPrices }
    $engine = & $vp { param($app) Import-Module (Join-Path (Split-Path $app) 'helper/Pantheon.Watch.psm1') -Force -DisableNameChecking; New-PantheonVendorEngine -AppRoot $app -Names '{"items":["Madeup Lamp","Madeup Gun"],"currencies":["Madeup Fluid"]}' } (Join-Path $root 'app')
    $L = { param($y, $t, $x = 100) @{ x = $x; y = $y; w = 11 * $t.Length; h = 22; text = $t } }
    $panel = { param($title, $costs) $o = @((& $L 90 $title), (& $L 150 'CONFIRM PURCHASE'), (& $L 200 'Purchase for:')); $y = 242; foreach ($c in $costs) { $o += & $L $y $c 144; $y += 37 }; $o + @((& $L ($y + 40) 'CONFIRM'), (& $L ($y + 40) 'CANCEL' 300)) }
    $look = { param($lines, [switch]$First) $a = & $vp { param($e, $l, $f) Add-PantheonVendorLookLines -Engine $e -Lines $l -Panel 'left' -First:$f } $engine $lines $First; @{ found = $a.look.found; answer = $a } }

    # 1. One panel's looks: shown at the first, handed over once when done, right although the first lacked a cost.
    $box = [hashtable]::Synchronized(@{ Ended = $false; Stop = $false; On = $true; Error = ''; Fast = $true; HintUntil = [long]0; LogPath = ''; Names = 'x'; Build = ''; Looks = 5; LookMs = 20; ReadMs = 90; Reads = 2; Skips = 0; SlowMs = 1000
        Latest = $null; FirstMs = 0; KnownReads = 0; Readings = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList)); WantPaths = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList)); PathNames = [hashtable]::Synchronized(@{}) })
    $part = @{ id = 'left'; open = $null }
    $now = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $at = & $now
    $add = { param($lk, $new) & $vp { param($p, $b, $k, $a, $n) Add-PantheonVendorPanelLook -Part $p -Box $b -Look $k -AtMs $a -SeenAt $a -New:$n } $part $box $lk $at $new }
    & $add (& $look (& $panel 'Madeup L4mp' @('1,234/64 Madeup Fluid', 'Chips')) -First) $true
    $l1 = $box.Latest
    & $add (& $look (& $panel 'Madeup L4mp' @('1,234/64 Madeup Fluid', '9,999/38,706 Chips'))) $false
    & $add (& $look (& $panel 'Madeup L4mp' @('1,234/64 Madeup Fluid', '9,999/38,706 Chips'))) $false
    & $add (& $look (& $panel 'Madeup L4mp' @('1,234/64 Madeup Fluid', '9,999/38,706 Chips'))) $false
    & $check 'the first look is shown at once, unfinished' ($l1 -and -not $l1.done -and @($l1.reading.costs).Count -eq 1) ($l1 | ConvertTo-Json -Depth 5 -Compress)
    & $check 'the looks together have both costs, handed over once' ($box.Readings.Count -eq 1 -and $box.Latest.done -and $box.Latest.seq -eq $l1.seq -and (@($box.Readings[0].reading.costs | ForEach-Object { $_.amount }) -join ',') -eq '64,38706') ($box.Latest | ConvertTo-Json -Depth 6 -Compress)
    & $check 'no owned count is kept' (($box.Readings[0].reading | ConvertTo-Json -Depth 6 -Compress) -notmatch '1,?234|9,?999')

    # 2. The helper's ticks: the log comes late. Two vendors; the lamp was read at the first, the log then names the second.
    $settings = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'data'); ConfigRoot = (Join-Path $scratch 'config'); AppRoot = (Join-Path $root 'app') }
    [void](New-Item -ItemType Directory $settings.DataRoot, $settings.ConfigRoot -Force)
    $live = & $m { param($p) New-PantheonLiveState -Path $p } (Join-Path $scratch 'EE.log')
    $reader = [pscustomobject]@{ Box = $box; Shell = $null; Runspace = $null; Handle = [pscustomobject]@{ IsCompleted = $false } }
    $state = [pscustomobject]@{ Settings = $settings; Live = $live; VendorReader = $reader; VendorWatch = $null; VendorLast = $null; Token = 'made-up' }
    $tick = { & $m { param($s) Update-PantheonVendorPrices -State $s } $state }
    $held = $box.Readings[0]; $box.Readings.Clear(); & $tick; [void]$box.Readings.Add($held)
    $dlg = 'Script [Info]: ThemedDetailedPurchaseDialog.lua: '
    # The log's clock: 100.0 s is the moment the lamp's dialog opened, $at.
    $wait = [int]($at + 5200 - (& $now)); if ($wait -gt 0) { Start-Sleep -Milliseconds $wait }
    [void]$live.tradeText.Append("97.000 Script [Info]: Starting dialogue MadeupKeeperVendor`n99.900 $($dlg)DBG: HudVis 2`n99.950 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Lamp`n101.500 $($dlg)DBG: HudVis 1`n104.000 Script [Info]: Starting dialogue MadeupSmithVendor`n105.200 Script [Info]: Vendor.lua: a line just written`n")
    & $tick
    & $check 'the dialog''s ware is asked of the reader once' ($box.WantPaths.Count -eq 1) "asked $($box.WantPaths.Count)"
    $file = Join-Path $settings.DataRoot 'vendors/prices.json'
    $early = Test-Path -LiteralPath $file
    $box.PathNames['/Lotus/StoreItems/Types/Madeup/Lamp'] = 'Madeup Lamp'; $box.WantPaths.Clear()
    & $tick
    $row = $(if (Test-Path -LiteralPath $file) { @((Get-Content -Raw $file | ConvertFrom-Json).rows)[0] })
    & $check 'kept only once its ware is named' (-not $early -and $row)
    & $check 'named by the log where the screen''s name was unclear, and then sure' ($row -and $row.item -eq 'Madeup Lamp' -and -not $row.uncertain) ($row | ConvertTo-Json -Depth 5 -Compress)
    & $check 'how long the first price took and the looks are kept with it (2026-12-25)' ($row -and $null -ne $row.firstMs -and [int]$row.firstMs -ge 0 -and [int]$row.looks -ge 1) ($row | ConvertTo-Json -Depth 5 -Compress)
    & $check 'under the vendor it was read at, not the one talked to since' ($row -and $row.vendor -eq 'Madeup Keeper') ($(if ($row) { $row.vendor }))

    # The same ware bought from a panel no look had read (2026-12-25, a real visit): its row says so, nothing else changes.
    [void]$live.tradeText.Append("109.000 Script [Info]: Starting dialogue MadeupKeeperVendor`n110.000 $($dlg)DBG: HudVis 2`n110.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Lamp`n110.900 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n111.040 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n111.100 $($dlg)DBG: HudVis 1`n118.000 Script [Info]: Vendor.lua: a line just written`n")
    & $tick
    $row2 = @((Get-Content -Raw $file | ConvertFrom-Json).rows | Where-Object { $_.item -eq 'Madeup Lamp' })
    & $check 'bought from a panel no look had read: noted on the ware''s row, price and reads as they were' ($row2.Count -eq 1 -and @($row2[0].boughtAt).Count -eq 1 -and $row2[0].reads -eq $row.reads -and $row2[0].costText -eq $row.costText) ($row2 | ConvertTo-Json -Depth 5 -Compress)

    & $check 'that purchase is kept with it, by the ware''s path, its panel not read (2026-12-25)' (@($row2[0].buys).Count -eq 1 -and $row2[0].buys[0].item -eq '/Lotus/StoreItems/Types/Madeup/Lamp' -and $row2[0].buys[0].read -eq $false -and @($row2[0].buys[0].costs).Count -eq 0) ($row2[0].buys | ConvertTo-Json -Depth 5 -Compress)

    # (2026-12-25) What each purchase's panel showed is kept with it, in the log's own time: two bought from one dialog,
    # the quantity changed between them; a pack, whose cards come as the dialog closes; one confirmed and never done.
    $live.logStartMs = [long]1000000000000
    $off = [long]$state.VendorWatch.track.off
    $read = { param($s, $lines) [void]$box.Readings.Add(@{ at = [long]($s * 1000) + $off; reading = (& $look $lines -First).answer.merged; panel = 'left' }) }
    $many = { param($n, $cost) @((& $L 90 'Madeup Lamp'), (& $L 150 'CONFIRM QUANTITY'), (& $L 175 "$n" 200), (& $L 200 'Purchase for:'), (& $L 242 "9,999/$cost Madeup Fluid" 144), (& $L 319 'CONFIRM'), (& $L 319 'CANCEL' 300)) }
    $busy = 'Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)'
    & $read 120.5 (& $many 2 128); & $read 122.5 (& $many 3 192)
    & $read 130.5 (& $panel 'Madeup Gun' @('1,234/70 Madeup Fluid'))
    $box.PathNames['/Lotus/StoreItems/Types/Madeup/Gun'] = 'Madeup Gun'
    [void]$live.tradeText.Append("120.000 $($dlg)DBG: HudVis 2`n120.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Lamp`n121.500 $busy`n121.700 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n123.500 $busy`n123.700 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n124.000 $($dlg)DBG: HudVis 1`n" +
        "130.000 $($dlg)DBG: HudVis 2`n130.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Gun`n131.500 $busy`n131.600 $($dlg)DBG: HudVis 1`n131.900 Sys [Info]: Created /Lotus/Interface/DialogWithCards.swf`n132.100 Sys [Info]: Created /Lotus/Interface/DialogWithCards.swf`n" +
        "140.000 $($dlg)DBG: HudVis 2`n140.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Gun`n140.500 $busy`n141.000 $($dlg)DBG: HudVis 1`n")
    # The lines were written long ago by the track's clock, so every dialog above is judged at once.
    $state.VendorWatch.track.off = $off - 200000; foreach ($x in $box.Readings) { $x.at = [long]$x.at - 200000 }
    & $tick
    $buys = @((Get-Content -Raw $file | ConvertFrom-Json).rows | ForEach-Object { $_.buys } | Where-Object { $_ -and $_.at -ge 1000000000000 -and $_.at -lt 1000000200000 } | Sort-Object at)
    $seen = (@($buys | ForEach-Object { "$($_.at - 1000000000000) $(($_.item -split '/')[-1]) $($_.read) $($_.clear) x$($_.qty) $((@($_.costs) | ForEach-Object { "$($_.amount) $($_.currency)" }) -join '+')" }) -join '; ')
    & $check 'each purchase has what its panel showed when it was confirmed, in the log''s time; a pack''s cards end one too; one never done is none' ($seen -eq '121700 Lamp True True x2 128 Madeup Fluid; 123700 Lamp True True x3 192 Madeup Fluid; 131900 Gun True True x1 70 Madeup Fluid') $seen
    # (2026-12-25, a real visit) Baro's price: one line, icons for currencies. Settled with the game's own list of his
    # wares, also for the purchase; an amount the list does not have stays unsure. His sealed box ends with its own screen.
    [void](New-Item -ItemType Directory -Force (Join-Path $settings.DataRoot 'cache'))
    [IO.File]::WriteAllText((Join-Path $settings.DataRoot 'cache/worldstate.json'), '{"PrimeVaultTraders":[{"Manifest":[{"ItemType":"/Lotus/StoreItems/Types/Madeup/Gun","PrimePrice":9,"RegularPrice":9}]}],"VoidTraders":[{"Node":"MadeupHUB","Manifest":[{"ItemType":"/Lotus/StoreItems/Types/Madeup/Gun","PrimePrice":300,"RegularPrice":220000},{"ItemType":"/Lotus/StoreItems/Types/Madeup/Box","PrimePrice":0,"RegularPrice":50000},{"ItemType":"/Lotus/StoreItems/Types/Madeup/Lamp","PrimePrice":80,"RegularPrice":50000}]}],"Other":[{"ItemType":"/Lotus/StoreItems/Types/Madeup/Lamp","PrimePrice":1,"RegularPrice":1}]}')
    $one = { param($name, $price) @((& $L 20 $name), (& $L 400 'CONFIRM PURCHASE'), (& $L 440 $price), (& $L 480 'PURCHASE'), (& $L 480 'CANCEL' 300)) }
    & $read 150.5 (& $one 'Madeup Gun' 'Purchase for @ 220,000 + 3007'); & $read 160.5 (& $one 'Madeup Surplus' 'Purchase for 50,000?'); & $read 170.5 (& $one 'Madeup Lamp' 'Purchase for 60,000 + 80?')
    $box.PathNames['/Lotus/StoreItems/Types/Madeup/Box'] = ''
    [void]$live.tradeText.Append("149.000 Script [Info]: VoidTrader.lua: Queuing new transmission: DMadeupGreetingBaro`n150.000 $($dlg)DBG: HudVis 2`n150.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Gun`n151.500 $busy`n151.700 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n152.000 $($dlg)DBG: HudVis 1`n" +
        "160.000 $($dlg)DBG: HudVis 2`n160.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Box`n161.500 $busy`n161.600 Sys [Info]: Created /Lotus/Interface/TreasureBoxReveal.swf`n161.700 $($dlg)DBG: HudVis 1`n" +
        "170.000 $($dlg)DBG: HudVis 2`n170.050 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Lamp`n172.000 $($dlg)DBG: HudVis 1`n173.000 Script [Info]: Starting dialogue MadeupKeeperVendor`n")
    foreach ($x in $box.Readings) { $x.at = [long]$x.at - 200000 }; $state.VendorWatch.track.off = $off - 200000
    & $tick
    $bRows = @((Get-Content -Raw $file | ConvertFrom-Json).rows | Where-Object { $_.vendor -eq 'Baro Ki''Teer' } | Sort-Object item)
    $seen = (@($bRows | ForEach-Object { "$($_.item) $($_.costText) $(if ($_.uncertain) { 'unsure' } else { 'sure' }) $((@($_.buys | Where-Object { $_ } | ForEach-Object { "bought clear $($_.clear) $((@($_.costs) | ForEach-Object { "$($_.amount) $($_.currency)" }) -join '+')" })) -join ',')".Trim() }) -join '; ')
    & $check 'Baro''s one-line price with icons takes its currencies from the game''s own list where the amounts agree, else it stays unsure; his sealed box is a purchase' ($seen -eq 'Madeup Gun 220000 Credits + 300 Ducats sure bought clear True 220000 Credits+300 Ducats; Madeup Lamp 60000  + 80  unsure; Madeup Surplus 50000 Credits sure bought clear True 50000 Credits') $seen
    $live.logStartMs = [long]0

    # (2026-12-26) A panel up for 2 s that no look read is a fault while the reader was looking all the time, not one up for
    # 1 s nor one opened as the reader began; kept as one kind, its ware under detail.
    $told = { @($state.StepErrors.Values | Where-Object { $_.about -and $_.about['type'] -eq 'Pantheon.WrongResult' -and $_.message -eq 'A price panel was not read' }) }
    if (-not $state.PSObject.Properties['StepErrors']) { $state | Add-Member StepErrors @{} }
    $w1 = $state.VendorWatch; $state.StepErrors.Clear(); $dialog = { param($from, $to, $ware = 'Types/Madeup/Gun') [void]$live.tradeText.Append("$from.000 $($dlg)DBG: HudVis 2`n$from.050 $($dlg)PopulateInfo->/Lotus/StoreItems/$ware`n$to.000 $($dlg)DBG: HudVis 1`n") }
    $w1['onSince'] = & $now; & $dialog 180 182; $w1.track.off = $off - 200000; & $tick; $n1 = @(& $told).Count
    $w1['onSince'] = [long]1; & $dialog 185 186; $w1.track.off = $off - 200000; & $tick; $n2 = @(& $told).Count; $m2 = $box.Missed.Count
    # A pack of Platinum, sold for real money: no miss, and no picture asked for.
    $w1['onSince'] = [long]1; & $dialog 187 189 'Packages/2026PlatPackMadeup'; $w1.track.off = $off - 200000; & $tick; $nMoney = @(& $told).Count; $m2 = $box.Missed.Count - $m2
    # (2026-12-27) Nor a gift: windows for the player and the message lay over that panel.
    $w1['onSince'] = [long]1; $g2 = $box.Missed.Count; [void]$live.tradeText.Append("189.100 $($dlg)DBG: HudVis 2`n189.150 $($dlg)PopulateInfo->/Lotus/StoreItems/Types/Madeup/Gun`n189.200 Script [Info]: InputDialog.lua: InputDialog::_SetCaption(/Lotus/Language/Menu/GiftEnterMessage)`n189.900 $($dlg)DBG: HudVis 1`n".Replace('189.900', '191.900')); $w1.track.off = $off - 200000; & $tick; $nGift = @(& $told).Count + $box.Missed.Count - $g2
    $w1['onSince'] = [long]1; & $dialog 192 194; $w1.track.off = $off - 200000; & $tick; $w1['onSince'] = [long]1; & $dialog 195 197; $w1.track.off = $off - 200000; & $tick; $n3 = @(& $told)
    & $check 'a panel no look read is told only when the reader looked all the while and it was up long enough, never for a pack sold for real money or a gift' ($nGift -eq 0 -and $n1 -eq 0 -and $n2 -eq 0 -and $nMoney -eq 0 -and $m2 -eq 0 -and $n3.Count -eq 1 -and $n3[0].count -eq 2 -and $n3[0].about.detail -like '*/Madeup/Gun, up for 2000 ms') "$n1 $n2 $nMoney $m2 $($n3 | ConvertTo-Json -Depth 4 -Compress)"

    # (2026-12-25, a real visit) The setting turned on with the shop already open: the vendor is named from the lines kept
    # from before the watch, and nothing is looked for because of them.
    $hw = @{ hintUntil = [long]0; vendor = ''; seen = 0; track = $null }
    & $vp { param($w) Add-PantheonVendorHistory -Watch $w -Text "50.000 Script [Info]: Starting dialogue MadeupKeeperVendor`n" } $hw
    & $check 'a vendor talked to before the setting was on is named' ($hw.vendor -eq 'Madeup Keeper' -and [long]$hw.hintUntil -eq 0) ($hw | ConvertTo-Json -Compress)

    # (2026-12-27) A log read from its start in pieces: the last piece comes with the log caught up, and is history too.
    $pw = @{ hintUntil = [long]0; vendor = ''; seen = 0; track = $null }; $pt = New-Object Text.StringBuilder; $pn = @()
    foreach ($x in @(@('one', $false), @('two', $true), @('three', $true))) { [void]$pt.Append($x[0]); $pn += & $vp { param($w, $t, $c) Get-PantheonVendorNewText -Watch $w -Text $t -Caught $c } $pw $pt $x[1] }
    & $check 'after a restart the last piece of the log read again is history, the next line is new' (($pn -join '|') -eq '||three') ($pn -join '|')

    # (2026-12-27) The development build's pictures: of the sure ones one of each kind stays, of the unsure and of the looks at
    # missed panels the newest ten; every line stays, and another program's file is not touched.
    Import-Module (Join-Path $root 'tools/Pantheon.VendorKeep.psm1') -Force -DisableNameChecking
    $kd = Join-Path $scratch 'keep'; [void](New-Item -ItemType Directory $kd); $rows = @(); $t0 = [long]1800000000000
    foreach ($i in 1..30) {
        $rows += '{"at":' + ($t0 + $i) + ',"use":"test","sure":' + $(if ($i -le 6) { 'true' } else { 'false' }) + ',"costs":[{"amount":5,"currency":"' + $(if ($i % 2) { 'Chips' } else { 'Credits' }) + '"}]}'
        foreach ($e in 'first', 'last') { [IO.File]::WriteAllText((Join-Path $kd "$($t0 + $i)-$e.png"), 'x') }
    }
    foreach ($i in 101..113) { [IO.File]::WriteAllText((Join-Path $kd "$($t0 + $i)-first.png"), 'x') }
    [IO.File]::WriteAllText((Join-Path $kd 'other.png'), 'x'); [IO.File]::WriteAllLines((Join-Path $kd 'panels.jsonl'), [string[]]$rows)
    $kg = @((Limit-PantheonVendorKeep -Root $kd), (Limit-PantheonVendorKeep -Root $kd)) -join ' '
    $kl = (@([IO.Directory]::GetFiles($kd, '*-first.png') | ForEach-Object { [long]([IO.Path]::GetFileName($_).Split('-')[0]) - $t0 } | Sort-Object)) -join ' '
    & $check 'of the kept panel pictures only examples stay, once and for all' ($kg -eq '39 0' -and $kl -eq ((5, 6 + 21..30 + 104..113) -join ' ') -and [IO.File]::Exists((Join-Path $kd 'other.png')) -and [IO.File]::ReadAllLines((Join-Path $kd 'panels.jsonl')).Count -eq 30) "$kg / $kl"

    # 3. A name read clearly that the log contradicts is not called sure.
    $r3 = (& $look (& $panel 'Madeup Gun' @('1/64 Madeup Fluid')) -First).answer.merged
    [void](& $vp { param($r) Set-PantheonVendorLogItem -Reading $r -Name 'Madeup Lamp' } $r3)
    & $check 'a clear name the log contradicts makes the reading unsure' ($r3.uncertain -and $r3.item.name -eq 'Madeup Gun')

    $packs = & $vp { param($d) $m = Get-PantheonVendorPathNames -RawDir $d; (@('AuraFormaThreePack', 'BaroTreasureBox', 'MadeupThing') | ForEach-Object { Get-PantheonVendorItemName -Path "/Lotus/StoreItems/Types/Madeup/$_" -Map $m }) -join '|' } $settings.DataRoot
    & $check 'packs and boxes the game data has no name for have the name of Pantheon''s own table' ($packs -eq 'Omni Forma Bundle|Void Surplus|') $packs

    # (2026-12-27) Glyphs and other cosmetics are named by ExportFlavour, for the title on the panel and for the log's path.
    $flavour = Join-Path $settings.DataRoot 'flavour'; [void](New-Item -ItemType Directory $flavour -Force)
    [IO.File]::WriteAllText((Join-Path $flavour 'ExportResources.json'), '{"ExportResources":[]}')
    [IO.File]::WriteAllText((Join-Path $flavour 'ExportFlavour.json'), '{"ExportFlavour":[{"uniqueName":"/Lotus/Types/StoreItems/AvatarImages/MadeupGlyph","name":"Madeup Glyph","codexSecret":false}]}')
    $glyph = & $vp { param($d, $app) $m = Get-PantheonVendorPathNames -RawDir $d; $n = Get-PantheonVendorNames -AppRoot $app -RawDir $d -CachePath ''; "$(Get-PantheonVendorItemName -Path '/Lotus/StoreItems/Types/StoreItems/AvatarImages/MadeupGlyph' -Map $m)|$(@(($n | ConvertFrom-Json).items) -contains 'Madeup Glyph')" } $flavour $settings.AppRoot
    & $check 'a glyph is named from the game''s list of cosmetics, by its title and by its path' ($glyph -eq 'Madeup Glyph|True') $glyph

    # (2026-12-26) A pack the game data has no name for: its path in the log and a title two looks read alike make it sure; the
    # title read once, or no path, does not.
    $pack = { param($titles) $n = 0; foreach ($t in $titles) { $a = & $look @((& $L 20 $t), (& $L 400 'CONFIRM PURCHASE'), ((& $L 440 'Purchase for 7,500?') + @{ icons = @(@{ kind = 'Platinum'; gap = 0.1; extra = $false; lone = $false; apart = 0 }) }), (& $L 480 'PURCHASE'), (& $L 480 'CANCEL' 300)) -First:($n -eq 0); $n++ }; $a.answer.merged }
    $seen = ((@(@(@('Madeup PaCk', 'Madeup Pack'), '/Lotus/Madeup/PackA'), @(@('Madeup Pack', 'Other Thing'), '/Lotus/Madeup/PackA'), @(@('Madeup Pack', 'Madeup Pack'), '')) | ForEach-Object { $x = & $pack $_[0]; [void](& $vp { param($r, $p) Set-PantheonVendorLogItem -Reading $r -Name '' -Path $p } $x $_[1]); "$($x.item.name) $($x.costs[0].amount) $($x.costs[0].currency) $($x.uncertain)" }) -join '; ')
    & $check 'a ware with no name in the game data is sure by its path and a title read alike twice, an icon''s price with it' ($seen -eq 'Madeup Pack 7500 Platinum False; Madeup Pack 7500 Platinum True; Madeup Pack 7500 Platinum True') $seen

    # (2026-12-26) A tick with nothing to do costs next to nothing; a new line, and a mission that begins or ends, end that at once.
    $bytes = { param($n) & $tick; $b = [GC]::GetAllocatedBytesForCurrentThread(); for ($i = 0; $i -lt $n; $i++) { & $tick }; [int](([GC]::GetAllocatedBytesForCurrentThread() - $b) / $n / 1024) }
    $w0 = $state.VendorWatch; $keptLive = $live.activity; $live.activity = @{ kind = 'mission'; state = 'playing' }
    $quiet = & $bytes 20; $offIn = $box.On
    $whole = & { $k = 0; for ($i = 0; $i -lt 20; $i++) { $w0['quietUntil'] = [long]0; $b = [GC]::GetAllocatedBytesForCurrentThread(); & $tick; $k += [GC]::GetAllocatedBytesForCurrentThread() - $b }; [int]($k / 20 / 1024) }
    $live.activity = @{ kind = 'hub'; state = 'playing' }; & $tick; $onOut = $box.On
    [void]$live.tradeText.Append("500.000 Script [Info]: Starting dialogue MadeupOtherVendor`n"); & $tick; $named = $w0.vendor
    $live.activity = $keptLive
    & $check 'a tick with nothing to do is let go early, in a mission too; a mission''s start and end and a new shop line are taken at once' (-not $offIn -and $onOut -and $named -eq 'Madeup Other' -and $quiet * 8 -lt $whole) "$quiet KB against $whole KB; $offIn $onOut $named"
    Write-Output "     (a quiet tick makes $quiet KB of throwaway memory, a whole one $whole KB)"

    # 4. The page's answer: the newest reading, with and without the rows.
    $ask = { param($url) & $m { param($s, $u)
            $script:sent = $null
            function Send-PantheonJson { param($Response, [int]$Status, $Data) $script:sent = @{ status = $Status; data = ($Data | ConvertTo-Json -Compress -Depth 10 | ConvertFrom-Json) } }
            $c = [pscustomobject]@{ Request = [pscustomobject]@{ Headers = @{ 'X-Pantheon-Token' = $s.Token }; RawUrl = $u; HttpMethod = 'GET' }; Response = $null }
            Invoke-PantheonApi -Context $c -State $s -Path '/api/vendors/prices'; $script:sent } $state $url }
    $a3 = & $ask '/api/vendors/prices?bought=1'
    & $check 'asked for what was bought, only those wares come' ($a3.status -eq 200 -and @($a3.data.rows).Count -ge 1 -and -not @($a3.data.rows | Where-Object { -not $_.PSObject.Properties['buys'] -and -not $_.PSObject.Properties['boughtAt'] }).Count) ($a3 | ConvertTo-Json -Depth 8 -Compress)
    # What the player says a purchase cost: kept, given with what was bought, put right again, taken back; nonsense refused.
    $fix = { param($v) & $vp { param($s, $v) Set-PantheonPurchaseCorrection -Settings $s -Value ($v | ConvertFrom-Json) } $settings $v }
    $f1 = & $fix '{"at":1000000121700,"item":"/Lotus/StoreItems/Types/Madeup/Lamp","count":2,"costs":[{"currency":"Madeup Fluid","amount":128}]}'
    $f2 = & $fix '{"at":5,"item":"Madeup Slot","count":1,"costs":[{"currency":"Platinum","amount":20},{"currency":"Credits","amount":5}]}'
    $f3 = & $fix '{"at":5,"item":"Madeup Slot","count":1,"costs":[{"currency":"Platinum","amount":25}]}'
    $a4 = & $ask '/api/vendors/prices?bought=1'; $f4 = & $fix '{"at":5,"item":"Madeup Slot","clear":true}'
    $bad = @('{"at":5,"item":"x","count":0,"costs":[{"currency":"a","amount":1}]}', '{"at":5,"item":"x","count":1,"costs":[]}', '{"at":5,"item":"x","count":1,"costs":[{"currency":"","amount":1}]}', '{"at":5,"item":"x","count":1,"costs":[{"currency":"a","amount":1.5}]}', '{"item":"x","count":1}', '{"at":5,"item":"x","count":1,"costs":[{"currency":"a","amount":1},{"currency":"b"}]}' | ForEach-Object { (& $fix $_).ok })
    & $check 'a purchase''s price set by the player is kept once, changed, given to the page and taken back; nonsense is refused' ($f1.ok -and $f2.ok -and $f3.ok -and @($a4.data.corrections).Count -eq 2 -and $a4.data.corrections[0].costs[0].amount -eq 25 -and @($a4.data.corrections[0].costs).Count -eq 1 -and $f4.ok -and @($f4.corrections).Count -eq 1 -and $f4.corrections[0].count -eq 2 -and -not ($bad -contains $true)) "$($a4.data.corrections | ConvertTo-Json -Depth 5 -Compress) $($f4 | ConvertTo-Json -Depth 5 -Compress) $($bad -join ',')"
    $sw = [Diagnostics.Stopwatch]::StartNew(); $a1 = & $ask '/api/vendors/prices?live=1'; $ms = $sw.ElapsedMilliseconds
    $a2 = & $ask '/api/vendors/prices'
    & $check 'the page''s quick answer has the newest reading and no rows' ($a1.status -eq 200 -and $a1.data.live.item -eq 'Madeup Lamp' -and $a1.data.live.vendor -eq 'Madeup Keeper' -and $a1.data.live.done -and @($a1.data.live.costs).Count -eq 2 -and -not $a1.data.PSObject.Properties['rows']) ($a1 | ConvertTo-Json -Depth 8 -Compress)
    & $check 'the whole answer has the rows too' ($a2.status -eq 200 -and @($a2.data.rows).Count -ge 1 -and $a2.data.live) ($a2 | ConvertTo-Json -Depth 8 -Compress)
    Write-Output "     (the quick answer took $ms ms)"
    & $vp { param($e) Close-PantheonEngineSession -Session $e } $engine
} catch { $failed++; Write-Output "FAIL $($_.Exception.Message) at $($_.InvocationInfo.ScriptLineNumber): $($_.ScriptStackTrace)" }
finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
if ($failed) { exit 1 }
