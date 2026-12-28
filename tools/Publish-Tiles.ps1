# Makes the next set of common map tiles (2026-12-27; the owner: weekly, and "Publish by itself"). Runs on GitHub once a week
# (.github/workflows/tiles.yml), never in Pantheon. PowerShell 7 or Windows PowerShell 5.1.
#
# -Set: a checkout of the public repository's branch "tiles", which players' Pantheons read (helper/Pantheon.TileSync.psm1).
# What it reads: that set; reviewed.json there, the rooms the owner reviewed and the pieces found wrong (only someone who may
# write to the repository can put it there, which is what proves that the review is the owner's); the rooms the owner
# reviewed on the relay's moderation page (only the owner's passkey sends them on, which is what proves it there); and the
# tiles players sent. The last two come from -Samples (a folder with <set>.json: samples and rooms, as the relay's pages) or,
# with -Relay, from the relay, shown GitHub's own identity token for this one job. There is no key or password anywhere.
# Where both reviews name the same room, the one in reviewed.json counts: it was made with the whole map at hand.
# What it does: the reviewed rooms first (Merge.Review), then the rooms three networks agree on (Merge.Run). The files of
# sets that changed get a new name, the index a higher number. Networks are counted within one set only: the relay's marks
# for one differ from another's on purpose. It writes in -Set and sends nothing; the workflow pushes.
# Last what the owner said of the rooms' tags, in either review (Merge.Say): it counts over what players' maps agree on.
# What stops it, with nothing written: more rooms changed than a normal week's, by players' tiles or by the page's review
# (-Force lets it), a relay that answers with an error, files over the limits
# players' copies keep to, or a set that can't be read back.
# -MostPcs: of a set that many PCs sent, this many are looked at in one run, others the next time (a comparison of two rooms
# takes up to half a second); -Minutes: sets not reached by then wait for the next run.
# -Back <number>: takes a set back: the older set's rooms go out under a new number, and the weekly run rests until it is
# started with -Resume. The last 8 sets are kept for this (kept\).
param([Parameter(Mandatory = $true)][string]$Set, [string]$Samples = '', [string]$Relay = '', [int]$Back = 0, [switch]$Resume, [switch]$Force, [int]$Minutes = 240, [int]$MostPcs = 40, [long]$NowMs = 0)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$helper = Join-Path (Split-Path $PSScriptRoot) 'helper'
$utf8 = New-Object System.Text.UTF8Encoding($false)
if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$clock = [System.Diagnostics.Stopwatch]::StartNew()

if (-not ('PantheonTileShare.SetFile' -as [type])) {
    # One file for the compiler: every file's own 'using' lines first, then their code.
    $all = @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs' | ForEach-Object { [IO.File]::ReadAllText((Join-Path $helper $_)) }) + @('PantheonTileMerge.cs', 'PantheonTileMatcher.cs' | ForEach-Object { [IO.File]::ReadAllText((Join-Path $PSScriptRoot $_)) })
    $use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
    $src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
    $refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
    Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
}
$match = [Delegate]::CreateDelegate([Func[PantheonTileShare.Tile, PantheonTileShare.Tile, PantheonTileShare.Fit]], [PantheonTileShare.RealMatcher].GetMethod('Match'))

function Read-Json([string]$Path) { if (Test-Path -LiteralPath $Path) { return ([IO.File]::ReadAllText($Path, $utf8) | ConvertFrom-Json) }; return $null }
function Get-Sum([byte[]]$Bytes) { $h = [Security.Cryptography.SHA256]::Create(); try { return (($h.ComputeHash($Bytes) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $h.Dispose() } }
function Get-FileOf([string]$Name, $Entry) { return (Join-Path $Set ($Name + '-' + ([string]$Entry.sha256).Substring(0, 16) + '.json')) }
function ConvertTo-Lists($V) { $l = New-Object 'System.Collections.Generic.List[int[]]'; foreach ($x in @($V)) { if ($null -ne $x) { $l.Add([int[]]@($x)) } }; return , $l.ToArray() }
function ConvertTo-Tile($T) {
    # A tile record (Pantheon.TileShare.psm1 says each field) as the merging takes it.
    $p = $T.PSObject.Properties
    $o = [PantheonTileShare.SetFile]::Tile([int[]]@($T.outline), (ConvertTo-Lists $T.walls), $(if ($p['doors']) { ConvertTo-Lists $T.doors } else { , [int[][]]@() }), [int]$T.scale)
    if ($p['name']) { $o.Name = [string]$T.name }; if ($p['q']) { $o.Quality = [int]$T.q }; if ($p['full']) { $o.Full = [int]$T.full -eq 1 }
    if ($p['tags']) {
        $o.Tags = [PantheonTileShare.Tag[]]@(foreach ($g in @($T.tags)) {
            if (-not $g) { continue }; $q = $g.PSObject.Properties; $n = New-Object PantheonTileShare.Tag; $n.Kind = [string]$g.kind
            foreach ($k in 'mission', 'label', 'by') { if ($q[$k]) { $n.$k = [string]$g.$k } }; foreach ($k in 'n', 'of') { if ($q[$k]) { $n.$k = [int]$g.$k } }
            if ($q['at'] -and @($g.at).Count -eq 2) { $n.Placed = $true; $n.Loose = $true; $n.X = [int]$g.at[0]; $n.Y = [int]$g.at[1] }
            # One for each spot (Merge says how they are agreed on); gone: spots the owner called wrong.
            $spots = @(); if ($q['spots']) { $spots = @($g.spots | Where-Object { $null -ne $_ }) }
            if ($q['gone'] -and $n.By -cne 'no') { foreach ($s in @($g.gone | Where-Object { $null -ne $_ })) { $c = $n.Copy(); $c.By = 'gone'; $c.Placed = $true; $c.Loose = $false; $c.X = [int]$s[0]; $c.Y = [int]$s[1]; $c } }
            # Of a tag the owner said yes to, only the spots in 0 missions are the owner's own; the others are still to be agreed on.
            if ($spots.Count -and $n.By) { $spots = @($spots | Where-Object { [int]$_[2] -eq 0 }); if (-not $spots.Count) { $n.Placed = $false } }
            if (-not $spots.Count) { $n; continue }
            foreach ($s in $spots) { $c = $n.Copy(); $c.Placed = $true; $c.Loose = $false; $c.X = [int]$s[0]; $c.Y = [int]$s[1]; $c }
        })
    }
    return $o
}
function Get-RelayPage([string]$Query) {
    # A page of the relay's map tiles ("samples?..." or "reviewed?..."). The token lasts minutes and is asked for anew each time; it names this repository and workflow.
    $t = (Invoke-RestMethod -Uri ($env:ACTIONS_ID_TOKEN_REQUEST_URL + '&audience=pantheon-relay-tiles') -Headers @{ Authorization = 'Bearer ' + $env:ACTIONS_ID_TOKEN_REQUEST_TOKEN }).value
    return (Invoke-RestMethod -Uri ($Relay.TrimEnd('/') + '/v1/tiles/' + $Query) -Headers @{ Authorization = 'Bearer ' + $t } -UserAgent 'Pantheon-tiles' -TimeoutSec 60)
}
function Get-Samples([string]$Name) {
    $rows = @()
    if ($Relay) { $after = 0; do { $page = Get-RelayPage "samples?set=$Name&after=$after"; $rows += @($page.samples); $after = $page.next } while ($after) }
    elseif ($Samples) { $f = Read-Json (Join-Path $Samples "$Name.json"); if ($f) { $rows = @($f.samples) } }
    $out = New-Object 'System.Collections.Generic.List[PantheonTileShare.Sample]'
    if ($rows.Count -gt $MostPcs) { $rows = @($rows | Sort-Object { Get-Sum $utf8.GetBytes("$number|$($_.pc)") } | Select-Object -First $MostPcs) }
    foreach ($r in $rows) { foreach ($t in @($r.tiles)) { if ($null -eq $t) { continue }; $s = New-Object PantheonTileShare.Sample; $s.Pc = [string]$r.pc; $s.Net = [string]$r.net; $s.Day = [string]$r.day; $s.Tile = ConvertTo-Tile $t; $out.Add($s) } }
    return , $out
}

function Get-WebReviews {
    # What the owner decided on the moderation page, newest first: a list of { set; tiles; was } (was: the tile as a player's
    # Pantheon sent it, when that was wrong). Only a relay without this page (404) has none: any other failure stops the
    # run, because without the review the rooms it holds would be anybody's to change.
    $out = @()
    if ($Relay) {
        try { $sets = @((Get-RelayPage 'reviewed').sets) } catch { $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }; if ($code -ne 404) { throw }; $sets = @() }
        foreach ($n in $sets) { if (-not $n) { continue }; $after = 0; do { $page = Get-RelayPage "reviewed?set=$n&after=$after"; foreach ($r in @($page.rooms)) { if ($r) { $out += [pscustomobject]@{ set = [string]$n; tiles = @($r.tiles); was = $r.was } } }; $after = $page.next } while ($after) }
    } elseif ($Samples) {
        foreach ($f in @(Get-ChildItem -LiteralPath $Samples -Filter '*.json')) { $d = Read-Json $f.FullName; if ($d.PSObject.Properties['rooms']) { foreach ($r in @($d.rooms)) { if ($r) { $out += [pscustomobject]@{ set = $f.BaseName; tiles = @($r.tiles); was = $r.was } } } } }
    }
    return , $out
}
function Test-SameRoom($Tile, $Others, $Rules) { foreach ($o in $Others) { if ($match.Invoke($o, $Tile).Score -ge $Rules.MinMatch) { return $true } }; return $false }

# ---- what is there ----
$index = Read-Json (Join-Path $Set 'index.json'); $state = Read-Json (Join-Path $Set 'state.json')
$number = $(if ($index) { [int]$index.number } else { 0 }); $rest = [bool]($state -and $state.paused)
$entries = [ordered]@{}; if ($index) { foreach ($p in $index.sets.PSObject.Properties) { $entries[$p.Name] = $p.Value } }
$new = [ordered]@{}; $texts = @{}; $said = @()

if ($Back) {
    $old = Read-Json (Join-Path $Set "kept/index-$Back.json"); if (-not $old) { throw "Set $Back is not kept any more." }
    foreach ($p in $old.sets.PSObject.Properties) { if (-not (Test-Path -LiteralPath (Get-FileOf $p.Name $p.Value))) { throw "A file of set $Back is missing ($($p.Name))." }; $new[$p.Name] = $p.Value }
    $rest = $true; $said += "Taken back to the rooms of set $Back. The weekly run rests until it is started with resume."
} else {
    if ($rest -and -not $Resume) { 'The weekly run rests, because a set was taken back. Start it with resume to go on.'; exit 0 }
    $rest = $false
    $reviewed = Read-Json (Join-Path $Set 'reviewed.json'); $names = @($entries.Keys)
    if ($reviewed) { $names += @($reviewed.sets.PSObject.Properties | ForEach-Object { $_.Name }); if ($reviewed.PSObject.Properties['tagged']) { $names += @($reviewed.tagged.PSObject.Properties | ForEach-Object { $_.Name }) } }
    $web = Get-WebReviews; $names += @($web | ForEach-Object { $_.set })
    if ($Relay) {
        try { $names += @((Get-RelayPage 'samples').sets | ForEach-Object { [string]$_ }) }
        catch { $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }; if ($code -ne 404) { throw }; $Relay = ''; $said += 'The relay hands out no tiles yet: only the reviewed rooms are looked at.' }
    } elseif ($Samples) { $names += @(Get-ChildItem -LiteralPath $Samples -Filter '*.json' | ForEach-Object { $_.BaseName }) }
    # (another one first each time, so that a long run cut off by -Minutes doesn't always leave the same ones out)
    $names = @($names | Where-Object { $_ -cmatch '^[A-Za-z][A-Za-z0-9]{0,19}_[A-Za-z][A-Za-z0-9]{0,39}$' } | Sort-Object -Unique); $shift = $(if ($names.Count) { [int]([Math]::Floor($NowMs / 604800000) % $names.Count) } else { 0 })
    $names = @(for ($i = 0; $i -lt $names.Count; $i++) { $names[($i + $shift) % $names.Count] })
    $had = 0; $touched = 0; $added = 0; $byWeb = 0; $tags = 0
    foreach ($name in $names) {
        if ($clock.Elapsed.TotalMinutes -gt $Minutes) { $said += "$name waits for the next run: this one took too long."; if ($entries.Contains($name)) { $new[$name] = $entries[$name] }; continue }
        $folder = $name.Substring($name.IndexOf('_') + 1); $lib = New-Object 'System.Collections.Generic.List[PantheonTileShare.Tile]'
        if ($entries.Contains($name)) {
            $s = [Pantheon.TileCommon]::Read([IO.File]::ReadAllText((Get-FileOf $name $entries[$name]), $utf8)); if (-not $s) { throw "The published file of $name can't be read." }
            foreach ($t in $s.Tiles) { $lib.Add([PantheonTileShare.SetFile]::From($t)) }
        }
        $rules = New-Object PantheonTileShare.Rules; $anchors = New-Object 'System.Collections.Generic.List[PantheonTileShare.Tile]'; $wrong = New-Object 'System.Collections.Generic.List[PantheonTileShare.Tile]'; $wrongHere = @()
        if ($reviewed) {
            if ($reviewed.sets.PSObject.Properties[$name]) { foreach ($t in @($reviewed.sets.$name)) { if ($t.PSObject.Properties['reviewed'] -and [int]$t.reviewed -eq 1) { $anchors.Add((ConvertTo-Tile $t)) } } }
            if ($reviewed.PSObject.Properties['retired']) { foreach ($t in @($reviewed.retired)) { if ($t -and ([string]$t.set).EndsWith('_' + $folder, [StringComparison]::Ordinal)) { $w = ConvertTo-Tile $t; $wrong.Add($w); if ([string]$t.set -ceq $name) { $wrongHere += $w } } } }
        }
        # The page's review after the PC's: a room is anchored once, and a piece found wrong there is left out where it is
        # so like a reviewed room that it would keep that one from getting sharper.
        $pcWrong = @($wrong); $loose = @(); $fromWeb = New-Object 'System.Collections.Generic.HashSet[object]'; $webWrong = New-Object 'System.Collections.Generic.List[PantheonTileShare.Tile]'
        foreach ($r in $web) { if ($r.set -cne $name) { continue }; foreach ($t in $r.tiles) { if ($null -eq $t) { continue }; $a = ConvertTo-Tile $t; if (-not (Test-SameRoom $a $anchors $rules) -and -not (Test-SameRoom $a $pcWrong $rules)) { $anchors.Add($a); [void]$fromWeb.Add($a) } elseif ($a.Tags.Length) { $loose += $a } } }
        foreach ($r in $web) { if ($null -eq $r.was -or -not $r.set.EndsWith('_' + $folder, [StringComparison]::Ordinal)) { continue }; $w = ConvertTo-Tile $r.was; if ((Test-SameRoom $w $anchors $rules) -or (Test-SameRoom $w $wrong $rules)) { continue }; $wrong.Add($w); $webWrong.Add($w); if ($r.set -ceq $name) { $wrongHere += $w } }
        # Who spoke of tags: the PC's review first, then the page's, also of a room the PC's has already.
        $spoken = New-Object 'System.Collections.Generic.List[PantheonTileShare.Tile]'; foreach ($a in $anchors) { if (-not $fromWeb.Contains($a)) { $spoken.Add($a) } }
        if ($reviewed -and $reviewed.PSObject.Properties['tagged'] -and $reviewed.tagged.PSObject.Properties[$name]) { foreach ($t in @($reviewed.tagged.$name)) { if ($t) { $spoken.Add((ConvertTo-Tile $t)) } } }
        foreach ($a in $fromWeb) { $spoken.Add($a) }; foreach ($a in $loose) { $spoken.Add($a) }
        $rules.Retired = $wrong; $before = $lib.Count
        $first = [PantheonTileShare.Merge]::Review($lib, $anchors, $match, $rules)
        $byWeb += @($first.Changes | Where-Object { ($_.After -and $fromWeb.Contains($_.After.Anchor)) -or ($_.What -eq 'gone' -and (Test-SameRoom $_.Before (@($fromWeb) + @($webWrong)) $rules)) }).Count
        $then = [PantheonTileShare.Merge]::Run($first.Library, (Get-Samples $name), $match, $rules)
        $words = [PantheonTileShare.Merge]::Say($then.Library, $spoken, $match, $rules)
        $changes = @($first.Changes) + @($then.Changes) + @($words.Changes); $had += $before; $tags += @($then.Changes | Where-Object { $_.What -eq 'tags' }).Count
        $touched += @($then.Changes | Where-Object { @('new', 'tags') -notcontains $_.What }).Count; $added += @($then.Changes | Where-Object { $_.What -eq 'new' }).Count
        $out = New-Object Pantheon.CommonSet; $out.Name = $name; $out.Place = [PantheonTileShare.SetFile]::Place($name); $out.Folder = $folder; $refs = @{}
        foreach ($t in $words.Library) { $c = [PantheonTileShare.SetFile]::To($t); if (-not $c -or $refs.ContainsKey($c.Ref)) { $said += "${name}: a room was left out, as it doesn't fit the file."; continue }; $refs[$c.Ref] = 1; $out.Tiles.Add($c) }
        foreach ($w in $wrongHere) { $c = New-Object Pantheon.CommonTile; $c.Scale = $w.Scale; $c.Lines = [PantheonTileShare.SetFile]::Lines($w); $out.Retired.Add($c) }
        if (-not $out.Tiles.Count -and -not $out.Retired.Count) { continue }
        $text = [Pantheon.TileCommon]::Write($out); if (-not [Pantheon.TileCommon]::Read($text)) { throw "The new file of $name can't be read back." }
        $b = $utf8.GetBytes($text); $new[$name] = [ordered]@{ sha256 = (Get-Sum $b); bytes = $b.Length; tiles = $out.Tiles.Count }; $texts[$name] = @{ bytes = $b; set = $out }
        if ($changes.Count) { $said += "${name}: " + ((@($changes | Group-Object What | Sort-Object Name | ForEach-Object { "$($_.Count) $($_.Name)" })) -join ', ') + ", $($out.Tiles.Count) rooms now." }
    }
    # The review in the repository is never too much. The page's comes another way, so it has a limit of its own; what
    # players' tiles change is held to a normal week's.
    if (-not $Force -and $byWeb -gt 200) { throw "The review made on the moderation page would change $byWeb rooms at once. Nothing is published. Look at it, then run it again with force if it is right." }
    if (-not $Force -and ($touched -gt [Math]::Max(10, $had / 4) -or $added -gt 300)) { throw "Players' tiles would change $touched of $had rooms and add $added at once. Nothing is published. Look at it, then run it again with force if it is right." }
    if (-not $Force -and $tags -gt 300) { throw "Players' maps would change what is said to happen in $tags rooms at once. Nothing is published. Look at it, then run it again with force if it is right." }
}
$all = 0; foreach ($e in $new.Values) { $all += [long]$e.bytes; if ([long]$e.bytes -gt 2097152) { throw 'A set is over 2 MB, which players'' copies refuse.' } }
if ($all -gt 20971520 -or $new.Count -gt 100) { throw 'The sets together are over what players'' copies take.' }

# ---- written ----
$sorted = [ordered]@{}; foreach ($n in @($new.Keys | Sort-Object)) { $e = $new[$n]; $sorted[$n] = [ordered]@{ sha256 = [string]$e.sha256; bytes = [long]$e.bytes; tiles = [int]$e.tiles } }
$line = { param($s) (@($s.Keys | ForEach-Object { $_ + $s[$_].sha256 } | Sort-Object) -join ' ') }
$same = $index -and (& $line $sorted) -ceq (& $line $entries)
[void](New-Item -ItemType Directory -Force -Path $Set, (Join-Path $Set 'kept'), (Join-Path $Set 'pictures'))
if ($same -and -not $Back) { $said += "Nothing new: set $number stays." } else {
    foreach ($n in $texts.Keys) {
        [IO.File]::WriteAllBytes((Get-FileOf $n $sorted[$n]), $texts[$n].bytes)
        [IO.File]::WriteAllText((Join-Path $Set "pictures/$n.svg"), [PantheonTileShare.SetFile]::Svg($texts[$n].set), $utf8)
    }
    $number++; $doc = (ConvertTo-Json -Depth 5 -Compress -InputObject ([ordered]@{ v = 1; number = $number; at = $NowMs; sets = $sorted })) + "`n"
    if ($doc.Length -gt 65536) { throw 'The index is over 64 KB, which players'' copies refuse.' }
    [IO.File]::WriteAllText((Join-Path $Set 'index.json'), $doc, $utf8); [IO.File]::WriteAllText((Join-Path $Set "kept/index-$number.json"), $doc, $utf8)
    # The last 8 sets stay, for -Back and for copies that read the index just before this one.
    $use = @{}
    foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $Set 'kept') -Filter 'index-*.json')) {
        if ([int]($f.BaseName -replace '^index-', '') -le $number - 8) { [IO.File]::Delete($f.FullName); continue }
        foreach ($p in (Read-Json $f.FullName).sets.PSObject.Properties) { $use[(Split-Path -Leaf (Get-FileOf $p.Name $p.Value))] = 1 }
    }
    foreach ($f in @(Get-ChildItem -LiteralPath $Set -Filter '*-????????????????.json')) { if (-not $use.ContainsKey($f.Name)) { [IO.File]::Delete($f.FullName) } }
    foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $Set 'pictures') -Filter '*.svg')) { if (-not $sorted.Contains($f.BaseName)) { [IO.File]::Delete($f.FullName) } }
    $said += "Set $number is ready."
}
[IO.File]::WriteAllText((Join-Path $Set 'state.json'), ('{"paused":' + $(if ($rest) { 'true' } else { 'false' }) + "}`n"), $utf8)
$read = @('# Pantheon''s common map tiles', '', 'Rooms of Warframe''s levels, as many players'' maps agree on them. Pantheon fetches these files by itself. They are made by',
    '`tools/Publish-Tiles.ps1` once a week; please don''t change them by hand. Green edge: checked by a person. Blue bars: doors.', '', "Set $number, $([DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).ToString('yyyy-MM-dd')).", '')
foreach ($n in $sorted.Keys) { $read += "## $([PantheonTileShare.SetFile]::Place($n)): $($n.Substring($n.IndexOf('_') + 1)) ($($sorted[$n].tiles))"; $read += ''; $read += "![Rooms](pictures/$n.svg)"; $read += '' }
if (-not $same -or $Back) { [IO.File]::WriteAllText((Join-Path $Set 'README.md'), (($read -join "`n") + "`n"), $utf8) }
$said
