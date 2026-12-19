# Pantheon game data (Mimir): downloads Digital Extremes' Public Export for the current game build.
#
# What it sends: requests for the export index (origin.warframe.com), the export files
# (content.warframe.com) and the drop tables (drops.warframestat.us, WFCD's parse of DE's official
# drop tables). No personal data. Every request is logged.
# What it writes: %LOCALAPPDATA%\Pantheon\gamedata\<build>\ (or PANTHEON_HOME). Each file is
# downloaded to <name>.part, checked, then moved into place.
# What it refuses: files that don't parse, lack their expected list, are empty, are over 64 MB,
# or shrink below half of the previous build's entry count. A refused update never replaces the
# current data; the previous build is kept for the patch almanac, and so is one version the player
# asked to keep to compare later ones with (kept.json).
# (2026-12-18, update readiness 1) Snapshots: a game version that would be deleted (it is no longer the current, the
# previous or the kept one) is moved aside as gamedata\snap-<UTC time>-<fingerprint>\ instead, with snapshot.json
# saying which build it was, why and when; the newest PANTHEON_SNAPSHOT_KEEP of them stay (default 3, 0 = none).
# Only the export, drop table files and the report go into one: the game data holds no account data.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Retry.psm1') -Force   # (2026-12-18, update readiness 4) tries again on 5xx and timeouts

$script:DataUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DataMaxBytes = 64MB
$script:DefaultWanted = @('ExportWarframes', 'ExportWeapons', 'ExportUpgrades', 'ExportRelicArcane', 'ExportResources', 'ExportRecipes', 'ExportKeys', 'ExportRegions', 'ExportSentinels', 'ExportGear', 'ExportSortieRewards', 'ExportNightwave', 'ExportCustoms', 'ExportDrones', 'ExportFlavour', 'ExportFusionBundles')
# Files the game data works without: a failure is a warning and never holds back the update. ExportNightwave
# (the running season's acts, R147) is missing from the index between seasons.
# (s57) ExportCustoms and ExportDrones only name things the Foundry shows (helmets, skins, extractors); without them
# those cards show DE's own ids.
# (s58, plan 39 A) ExportFlavour names cosmetics (glyphs, palettes, UI backgrounds, skins, store cosmetics) and
# ExportFusionBundles gives each Endo stack its Endo value; without them those show DE's own ids.
$script:OptionalWanted = @('ExportNightwave', 'ExportCustoms', 'ExportDrones', 'ExportFlavour', 'ExportFusionBundles')

function Initialize-PantheonLzma {
    if (-not ('Pantheon.Lzma' -as [type])) {
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonLzma.cs'), $script:DataUtf8)
        Add-Type -TypeDefinition $source -Language CSharp
    }
}

function Get-PantheonDataSettings {
    param($Settings)
    $index = $env:PANTHEON_EXPORT_INDEX
    if (-not $index) { $index = 'https://origin.warframe.com/PublicExport/index_en.txt.lzma' }
    $base = $env:PANTHEON_EXPORT_BASE
    if (-not $base) { $base = 'https://content.warframe.com/PublicExport/Manifest/' }
    $wanted = $script:DefaultWanted
    if ($env:PANTHEON_EXPORT_WANT) { $wanted = @($env:PANTHEON_EXPORT_WANT -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
    # Drop tables: WFCD's parse of Digital Extremes' official drop tables (www.warframe.com/droptables).
    $drops = $env:PANTHEON_DROPS_BASE
    if (-not $drops) { $drops = 'https://drops.warframestat.us/data/' }
    if ($drops -eq 'off') { $drops = $null }
    # DE's own page (P2.5): the authority for the reward audit. www.warframe.com/droptables redirects to the
    # current copy on DE's asset host; Invoke-WebRequest follows it.
    $deDrops = $env:PANTHEON_DE_DROPS
    if (-not $deDrops) { $deDrops = 'https://www.warframe.com/droptables' }
    if ($deDrops -eq 'off') { $deDrops = $null }
    return [pscustomobject]@{ IndexSource = $index; BaseSource = $base; Wanted = $wanted; DropsSource = $drops; DeDropsSource = $deDrops; Root = (Join-Path $Settings.DataRoot 'gamedata') }
}

function ConvertFrom-PantheonDeDropTables {
    # Parses DE's drop tables page (www.warframe.com/droptables) into
    # { lastUpdate, sections = { <h3 id>: [ { title, chance, rows = [ [rotation, stage, item, chance] ] } ] } }.
    # Every table is kept apart (DE has several per node: Extra, Caches, Recall weeks, Conclave variants).
    # "chance" on a table is its "... Drop Chance: N%" (by-source sections); a row's chance is its percent.
    # The "... by Mod / by Blueprint / by Resource" sections only repeat the by-source ones and are skipped.
    param([string]$Html)
    $out = [ordered]@{ lastUpdate = $null; sections = [ordered]@{} }
    $lu = [regex]::Match($Html, '(?s)Last Update:</b>\s*([^<]+?)\s*<')
    if ($lu.Success) { $out.lastUpdate = $lu.Groups[1].Value.Trim() }
    $heads = @([regex]::Matches($Html, '<h3 id="(?<id>[A-Za-z]+)">'))
    $rowRx = [regex]'(?s)<tr(?<attr>[^>]*)>(?<body>.*?)</tr>'
    $cellRx = [regex]'(?s)<(?<tag>t[hd])(?<attr>[^>]*)>(?<text>.*?)</t[hd]>'
    $clean = { param($s) [System.Net.WebUtility]::HtmlDecode(([regex]::Replace($s, '<[^>]+>', ''))).Trim() }
    for ($h = 0; $h -lt $heads.Count; $h++) {
        $id = $heads[$h].Groups['id'].Value
        if ($id -match 'ByDrop$') { continue }
        $from = $heads[$h].Index
        $to = $(if ($h + 1 -lt $heads.Count) { $heads[$h + 1].Index } else { $Html.Length })
        $tables = New-Object System.Collections.ArrayList
        $cur = $null; $rotation = $null; $stage = $null
        foreach ($r in $rowRx.Matches($Html.Substring($from, $to - $from))) {
            if ($r.Groups['attr'].Value -match 'blank-row') { if ($cur) { [void]$tables.Add($cur); $cur = $null }; continue }
            $cells = @($cellRx.Matches($r.Groups['body'].Value))
            $ths = @($cells | Where-Object { $_.Groups['tag'].Value -eq 'th' })
            if ($ths.Count -gt 0) {
                $t0 = & $clean $ths[0].Groups['text'].Value
                if ($t0 -match '^Rotation (\w+)$') { $rotation = $Matches[1]; $stage = $null; continue }
                if ($cells[0].Groups['tag'].Value -eq 'td') { $stage = $t0; continue }   # bounty stage, after a pad cell
                if ($cur) { [void]$tables.Add($cur) }
                $chance = $null
                if ($ths.Count -gt 1) { $cm = [regex]::Match((& $clean $ths[1].Groups['text'].Value), 'Drop Chance:\s*([\d.]+)%'); if ($cm.Success) { $chance = [double]$cm.Groups[1].Value } }
                $cur = [ordered]@{ title = $t0; chance = $chance; rows = (New-Object System.Collections.ArrayList) }
                $rotation = $null; $stage = $null
                continue
            }
            if (-not $cur) { continue }
            $texts = @($cells | ForEach-Object { & $clean $_.Groups['text'].Value } | Where-Object { $_ -ne '' })
            if ($texts.Count -lt 2) { continue }
            $pm = [regex]::Match($texts[-1], '\(([\d.]+)%\)')
            [void]$cur.rows.Add(@($rotation, $stage, $texts[-2], $(if ($pm.Success) { [double]$pm.Groups[1].Value } else { $null })))
        }
        if ($cur) { [void]$tables.Add($cur) }
        $out.sections[$id] = @($tables)
    }
    return $out
}

function Get-PantheonBytes {
    # Reads a URL or a local file (tests) as bytes. Throws on failure.
    # (2026-12-18, update readiness 4) A URL is tried again when DE's server answers 5xx or does not answer in time
    # (Invoke-PantheonWithRetry, the 'export' waits: 2, 8 and 20 s); any other failure is thrown at once.
    param([string]$Source, [int]$TimeoutSec = 60)
    if ($Source -match '^https?://') {
        # Raw bytes always: .Content turns some answers into text, which corrupts binary files. (Kept in a box, not
        # given back down the pipeline, so they stay one byte array.)
        $box = @{ bytes = $null }
        [void](Invoke-PantheonWithRetry -Kind 'export' -Action { $box.bytes = (Invoke-WebRequest -Uri $Source -UseBasicParsing -TimeoutSec $TimeoutSec).RawContentStream.ToArray() })
        return , $box.bytes
    }
    return [System.IO.File]::ReadAllBytes($Source)
}

function Join-PantheonSource {
    param([string]$Base, [string]$Name)
    if ($Base -match '^https?://') { return $Base.TrimEnd('/') + '/' + $Name }
    return (Join-Path $Base $Name)
}

function ConvertTo-PantheonSafeBuild {
    # Turns a BuildLabel such as "2026.11.01.00.00/abc" into a folder name.
    param([string]$BuildLabel)
    $safe = ($BuildLabel -replace '[^A-Za-z0-9._-]', '_')
    if ($safe.Length -gt 80) { $safe = $safe.Substring(0, 80) }
    return $safe
}

function Read-PantheonExportIndex {
    # Returns @{ ExportWarframes = 'ExportWarframes_en.json!00_hash'; ... } from the LZMA index.
    param($DataSettings, $Settings)
    Initialize-PantheonLzma
    $bytes = $null; $problem = ''
    try { $bytes = Get-PantheonBytes -Source $DataSettings.IndexSource } catch { $problem = $_.Exception.Message }
    $ok = $false; $map = @{}
    if ($bytes) {
        try {
            $text = $script:DataUtf8.GetString([Pantheon.Lzma]::Decode($bytes, 1048576))
            foreach ($line in ($text -split "`r?`n")) {
                $m = [regex]::Match($line.Trim(), '^(Export[A-Za-z]+)(?:_[a-z]{2})?\.json!([A-Za-z0-9_+\-]+)$')
                if ($m.Success) { $map[$m.Groups[1].Value] = $line.Trim() }
            }
            $ok = $map.Count -gt 0
            if (-not $ok) { $problem = 'The export index listed no files' }
        } catch { $problem = 'Could not read the export index: ' + $_.Exception.Message }
    }
    Write-PantheonDataLog -Settings $Settings -Url $DataSettings.IndexSource -Ok $ok -Bytes $(if ($bytes) { $bytes.Length } else { 0 }) -Problem $problem
    if (-not $ok) { throw $problem }
    return $map
}

function Write-PantheonDataLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    $logDir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
    [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:DataUtf8)
}

function Repair-PantheonExportText {
    # DE's files are minified JSON with raw line breaks inside some strings; escape them.
    param([string]$Text)
    $Text = $Text.Replace("`r", '\r').Replace("`n", '\n').Replace("`t", '\t')
    return [regex]::Replace($Text, '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')
}

function Test-PantheonExportText {
    # Returns the entry count of the file's main list; throws if the file isn't usable.
    param([string]$Text, [string]$Key)
    Add-Type -AssemblyName System.Web.Extensions
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = [int]::MaxValue
    $serializer.RecursionLimit = 64
    $parsed = $serializer.DeserializeObject($Text)
    if (-not ($parsed -is [System.Collections.IDictionary])) { throw 'Not a JSON object' }
    if (-not $parsed.ContainsKey($Key)) { throw "Missing the '$Key' list" }
    $list = $parsed[$Key]
    $count = 0
    if ($list -is [System.Collections.ICollection]) { $count = $list.Count }
    if ($count -lt 1) { throw "The '$Key' list is empty" }
    return $count
}

function Get-PantheonCurrentData {
    param($Settings)
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $pointer = Join-Path $root 'current.json'
    if (-not (Test-Path -LiteralPath $pointer)) { return $null }
    try { return ([System.IO.File]::ReadAllText($pointer, $script:DataUtf8) | ConvertFrom-Json) } catch { return $null }
}

function Get-PantheonKeptData {
    # (s54) The game version the player asked to keep, to compare later ones with: { build, buildLabel, at }, from
    # gamedata\kept.json, or $null when none is kept or its folder is gone. It is kept through any number of
    # later updates (a hotfix a day after a big update would otherwise push out the version from before it).
    param($Settings)
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $file = Join-Path $root 'kept.json'
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    try { $kept = [System.IO.File]::ReadAllText($file, $script:DataUtf8) | ConvertFrom-Json } catch { return $null }
    if (-not $kept -or -not $kept.PSObject.Properties['build'] -or [string]$kept.build -notmatch '^[A-Za-z0-9._-]{1,80}$') { return $null }
    if (-not (Test-Path -LiteralPath (Join-Path (Join-Path $root ([string]$kept.build)) 'raw') -PathType Container)) { return $null }
    return $kept
}

function Set-PantheonKeptData {
    # (s54) Keeps the current game version to compare with later (kept.json), or with -Clear stops keeping one. One
    # version at a time. With -Clear the folder itself goes at the next game update, unless it is the current or the
    # previous version. Returns { ok, kept, problem }.
    # (2026-12-18) -Build <snapshot id>: keeps that snapshot instead, so the current version is compared with it.
    param($Settings, [switch]$Clear, [string]$Build = '')
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $file = Join-Path $root 'kept.json'
    if ($Clear) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
        return [pscustomobject]@{ ok = $true; kept = $null; problem = '' }
    }
    if ($Build) {
        $snap = @(Get-PantheonDataSnapshots -Settings $Settings | Where-Object { $_.id -eq $Build }) | Select-Object -First 1
        if (-not $snap) { return [pscustomobject]@{ ok = $false; kept = $null; problem = 'No such snapshot' } }
        $kept = [ordered]@{ build = $snap.id; buildLabel = $snap.buildLabel; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); snapshot = $true }
        [System.IO.File]::WriteAllText($file, ($kept | ConvertTo-Json), $script:DataUtf8)
        return [pscustomobject]@{ ok = $true; kept = (Get-PantheonKeptData -Settings $Settings); problem = '' }
    }
    $current = Get-PantheonCurrentData -Settings $Settings
    if (-not $current) { return [pscustomobject]@{ ok = $false; kept = $null; problem = 'No game data yet' } }
    $kept = [ordered]@{ build = [string]$current.build; buildLabel = [string]$current.buildLabel; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    [System.IO.File]::WriteAllText($file, ($kept | ConvertTo-Json), $script:DataUtf8)
    return [pscustomobject]@{ ok = $true; kept = (Get-PantheonKeptData -Settings $Settings); problem = '' }
}

function Get-PantheonDataReport {
    param($Settings, [string]$Build)
    $path = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'gamedata') $Build) 'report.json'
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    try { return ([System.IO.File]::ReadAllText($path, $script:DataUtf8) | ConvertFrom-Json) } catch { return $null }
}

# ---------------------------------------------------------------------------------------------------------------
# (2026-12-18, update readiness 1, asked: "Yes, start them") Snapshots of older game versions. On the Tau update the
# first hotfix would have pushed the version from before the update out (only the current and the previous one were
# kept) unless the player had pressed "Keep this version" in time. Now a version leaving gamedata\ is moved aside (a
# rename, no copy), and a re-read of a build already read in full copies the files it is about to replace. Each
# snapshot is a game version folder like any other (its name passes the same check), so the update check can compare
# with it once it is kept (Set-PantheonKeptData -Build <snapshot id>).

$script:SnapshotName = '^snap-\d{14}-[0-9a-f]{8}$'
$script:SnapshotFiles = '^(Export[A-Za-z]{1,40}|Drops|DropsInfo|DeDrops|DeDrops\.prev)\.json$'

function Get-PantheonSnapshotCap {
    # How many snapshots stay: PANTHEON_SNAPSHOT_KEEP (0 to 20), else 3.
    $n = 0
    if ([int]::TryParse([string]$env:PANTHEON_SNAPSHOT_KEEP, [ref]$n) -and $n -ge 0 -and $n -le 20) { return $n }
    return 3
}

function Get-PantheonDataSnapshots {
    # The snapshots kept, newest first: { id, build, buildLabel, reason, at, bytes, files, fingerprint }. A folder
    # without a readable snapshot.json, or not named as a snapshot, is not one.
    param($Settings)
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $out = New-Object System.Collections.ArrayList
    if (-not (Test-Path -LiteralPath $root)) { return @() }
    foreach ($dir in @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match $script:SnapshotName })) {
        $meta = Join-Path $dir.FullName 'snapshot.json'
        if (-not (Test-Path -LiteralPath $meta) -or -not (Test-Path -LiteralPath (Join-Path $dir.FullName 'raw') -PathType Container)) { continue }
        try { $m = [System.IO.File]::ReadAllText($meta, $script:DataUtf8) | ConvertFrom-Json } catch { continue }
        [void]$out.Add([pscustomobject][ordered]@{ id = $dir.Name; build = [string]$m.build; buildLabel = [string]$m.buildLabel; reason = [string]$m.reason
            at = [long]$m.at; bytes = [long]$m.bytes; files = @($m.files); fingerprint = [string]$m.fingerprint })
    }
    return @($out | Sort-Object -Property @{ Expression = 'at'; Descending = $true }, @{ Expression = 'id'; Descending = $true })
}

function Get-PantheonSnapshotFingerprint {
    # 16 hex of a SHA-256 over the game files' names and contents' hashes (from the report when it has them, else
    # worked out here): two snapshots of the same data have the same fingerprint.
    param([string]$RawDir, $Report)
    $parts = New-Object System.Collections.ArrayList
    foreach ($f in @(Get-ChildItem -LiteralPath $RawDir -File | Where-Object { $_.Name -match $script:SnapshotFiles } | Sort-Object Name)) {
        $hash = ''
        if ($Report -and $Report.PSObject.Properties['files']) {
            $key = [System.IO.Path]::GetFileNameWithoutExtension($f.Name)
            $e = @($Report.files | Where-Object { $_.key -eq $key -and $_.PSObject.Properties['sha256'] -and $_.sha256 }) | Select-Object -First 1
            if ($e) { $hash = [string]$e.sha256 }
        }
        if (-not $hash) {
            $one = [System.Security.Cryptography.SHA256]::Create()
            try { $hash = (($one.ComputeHash([System.IO.File]::ReadAllBytes($f.FullName)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $one.Dispose() }
        }
        [void]$parts.Add($f.Name + '=' + $hash)
    }
    if ($parts.Count -eq 0) { return '' }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $digest = $sha.ComputeHash($script:DataUtf8.GetBytes(($parts -join "`n"))) } finally { $sha.Dispose() }
    return ((($digest | Select-Object -First 8) | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Save-PantheonDataSnapshot {
    # Keeps game version -Build as a snapshot. -Move: the folder itself becomes the snapshot (it was going to be
    # deleted); otherwise its game files are copied. Nothing is kept when snapshots are off (cap 0), when the version
    # has no game files, or when a snapshot of the same data is there already (with -Move the folder then goes, as it
    # would have). Then the oldest go beyond the cap (never the one kept to compare with). Returns
    # { saved, id, reason, problem }.
    param($Settings, [string]$Build, [string]$Reason, [switch]$Move, [long]$NowMs = 0)
    $result = [ordered]@{ saved = $false; id = ''; reason = $Reason; problem = '' }
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $dir = Join-Path $root $Build
    $drop = { if ($Move -and (Test-Path -LiteralPath $dir)) { Remove-Item -LiteralPath $dir -Recurse -Force } }
    if ($Build -notmatch '^[A-Za-z0-9._-]{1,80}$' -or $Build -match '^snap-') { $result.problem = 'Not a game version'; return [pscustomobject]$result }
    $cap = Get-PantheonSnapshotCap
    if ($cap -le 0) { & $drop; $result.problem = 'Snapshots are off'; return [pscustomobject]$result }
    $raw = Join-Path $dir 'raw'
    if (-not (Test-Path -LiteralPath $raw -PathType Container)) { & $drop; $result.problem = 'No such game version'; return [pscustomobject]$result }
    $report = Get-PantheonDataReport -Settings $Settings -Build $Build
    $print = Get-PantheonSnapshotFingerprint -RawDir $raw -Report $report
    if (-not $print) { & $drop; $result.problem = 'No game files in it'; return [pscustomobject]$result }
    $same = @(Get-PantheonDataSnapshots -Settings $Settings | Where-Object { $_.fingerprint -eq $print }) | Select-Object -First 1
    if ($same) { & $drop; $result.id = $same.id; $result.problem = 'Already kept'; return [pscustomobject]$result }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() })
    $id = 'snap-' + [DateTimeOffset]::FromUnixTimeMilliseconds($now).UtcDateTime.ToString('yyyyMMddHHmmss') + '-' + $print.Substring(0, 8)
    $target = Join-Path $root $id
    if (Test-Path -LiteralPath $target) { & $drop; $result.id = $id; $result.problem = 'Already kept'; return [pscustomobject]$result }
    $part = $target + '.part'
    if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Recurse -Force }
    $files = @(Get-ChildItem -LiteralPath $raw -File | Where-Object { $_.Name -match $script:SnapshotFiles } | Sort-Object Name)
    $bytes = [long]0; foreach ($f in $files) { $bytes += $f.Length }
    if ($Move) {
        # Anything that is not game data (a .part left by a broken download) is left out first.
        foreach ($f in @(Get-ChildItem -LiteralPath $raw -File | Where-Object { $_.Name -notmatch $script:SnapshotFiles })) { Remove-Item -LiteralPath $f.FullName -Force }
        foreach ($d in @(Get-ChildItem -LiteralPath $dir | Where-Object { $_.Name -ne 'raw' -and $_.Name -ne 'report.json' })) { Remove-Item -LiteralPath $d.FullName -Recurse -Force }
        Move-Item -LiteralPath $dir -Destination $part
    } else {
        New-Item -ItemType Directory -Path (Join-Path $part 'raw') -Force | Out-Null
        foreach ($f in $files) { Copy-Item -LiteralPath $f.FullName -Destination (Join-Path (Join-Path $part 'raw') $f.Name) }
        if (Test-Path -LiteralPath (Join-Path $dir 'report.json')) { Copy-Item -LiteralPath (Join-Path $dir 'report.json') -Destination (Join-Path $part 'report.json') }
    }
    $meta = [ordered]@{ id = $id; build = $Build; buildLabel = $(if ($report -and $report.PSObject.Properties['buildLabel']) { [string]$report.buildLabel } else { $Build })
        reason = $Reason; at = $now; bytes = $bytes; fingerprint = $print
        files = @($files | ForEach-Object { [ordered]@{ key = [System.IO.Path]::GetFileNameWithoutExtension($_.Name); bytes = $_.Length } }) }
    [System.IO.File]::WriteAllText((Join-Path $part 'snapshot.json'), ($meta | ConvertTo-Json -Depth 4), $script:DataUtf8)
    Move-Item -LiteralPath $part -Destination $target
    $result.saved = $true; $result.id = $id
    [void](Remove-PantheonOldSnapshots -Settings $Settings -Keep $cap)
    return [pscustomobject]$result
}

function Remove-PantheonOldSnapshots {
    # Deletes the snapshots past the newest -Keep, and any half-made one (a .part folder). The one kept to compare
    # with stays and is not counted. Returns the ids removed.
    param($Settings, [int]$Keep)
    $root = Join-Path $Settings.DataRoot 'gamedata'
    $gone = New-Object System.Collections.ArrayList
    if (-not (Test-Path -LiteralPath $root)) { return @() }
    foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^snap-\d{14}-[0-9a-f]{8}\.part$' })) { Remove-Item -LiteralPath $d.FullName -Recurse -Force }
    $keptNow = Get-PantheonKeptData -Settings $Settings
    $keptId = $(if ($keptNow) { [string]$keptNow.build } else { '' })
    $n = 0
    foreach ($s in @(Get-PantheonDataSnapshots -Settings $Settings)) {
        if ($s.id -eq $keptId) { continue }
        $n++
        if ($n -gt $Keep) { Remove-Item -LiteralPath (Join-Path $root $s.id) -Recurse -Force; [void]$gone.Add($s.id) }
    }
    return @($gone)
}

function Read-PantheonDeDropsInto {
    # Downloads DE's drop tables page, parses it and writes the JSON to $PartPath. Returns the report entry
    # (ok, bytes, entries, sha256, lastUpdate, problem); on a refusal the part file is removed. $PreviousEntries:
    # the last good copy's mission-table count (a copy with less than half of it is refused).
    param($Settings, [string]$Source, [string]$PartPath, [int]$PreviousEntries = 0)
    $entry = [ordered]@{ key = 'DeDrops'; name = 'droptables'; ok = $false; bytes = 0; entries = 0; sha256 = $null; problem = ''; lastUpdate = $null }
    try {
        $bytes = Get-PantheonBytes -Source $Source
        if ($bytes.Length -gt $script:DataMaxBytes) { throw "File larger than $($script:DataMaxBytes) bytes" }
        $entry.bytes = $bytes.Length
        $de = ConvertFrom-PantheonDeDropTables -Html ($script:DataUtf8.GetString($bytes))
        $count = $(if ($de.sections.Contains('missionRewards')) { @($de.sections['missionRewards']).Count } else { 0 })
        if ($count -lt 1) { throw "No mission tables; the page did not parse as DE's drop tables" }
        if ($PreviousEntries -gt 0 -and $count -lt ($PreviousEntries / 2)) { throw "Only $count mission tables, less than half of the previous $PreviousEntries" }
        $entry.entries = $count; $entry.lastUpdate = $de.lastUpdate
        [System.IO.File]::WriteAllText($PartPath, ($de | ConvertTo-Json -Depth 6 -Compress), $script:DataUtf8)
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $entry.sha256 = (($sha.ComputeHash([System.IO.File]::ReadAllBytes($PartPath)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
        $entry.ok = $true
        Write-PantheonDataLog -Settings $Settings -Url $Source -Ok $true -Bytes $entry.bytes -Problem ''
    } catch {
        $entry.problem = $_.Exception.Message
        if (Test-Path -LiteralPath $PartPath) { Remove-Item -LiteralPath $PartPath -Force }
        Write-PantheonDataLog -Settings $Settings -Url $Source -Ok $false -Bytes $entry.bytes -Problem $entry.problem
    }
    return $entry
}

function Move-PantheonDeDropsInPlace {
    # DeDrops.json.part becomes DeDrops.json. With KeepPrevious, the copy it replaces is kept as DeDrops.prev.json
    # (Huginn N-D compares the two); a new build starts without one (it compares with the previous build's copy).
    param([string]$RawDir, [bool]$KeepPrevious)
    $final = Join-Path $RawDir 'DeDrops.json'; $prev = Join-Path $RawDir 'DeDrops.prev.json'
    if (Test-Path -LiteralPath $final) {
        if ($KeepPrevious) { if (Test-Path -LiteralPath $prev) { Remove-Item -LiteralPath $prev -Force }; Move-Item -LiteralPath $final -Destination $prev }
        else { Remove-Item -LiteralPath $final -Force }
    }
    Move-Item -LiteralPath ($final + '.part') -Destination $final
}

function Update-PantheonDeDrops {
    # Huginn N-D: DE edits its drop tables between game builds too, so the current build's copy is read again
    # (daily while Pantheon runs, or on request). When the page changed (its "Last Update" date or its content),
    # the old copy is kept as DeDrops.prev.json and the new one takes its place; otherwise only the check time is
    # noted. A failed read changes nothing. Returns { ok, changed, lastUpdate, previousLastUpdate, problem }.
    param($Settings, $Progress)
    if (-not $Progress) { $Progress = [hashtable]::Synchronized(@{}) }
    $dataSettings = Get-PantheonDataSettings -Settings $Settings
    $result = [ordered]@{ ok = $false; changed = $false; lastUpdate = $null; previousLastUpdate = $null; problem = '' }
    $current = Get-PantheonCurrentData -Settings $Settings
    if (-not $current) { $result.problem = 'No game data yet'; return [pscustomobject]$result }
    if (-not $dataSettings.DeDropsSource) { $result.problem = 'DE''s drop tables are turned off'; return [pscustomobject]$result }
    $buildDir = Join-Path $dataSettings.Root $current.build
    $rawDir = Join-Path $buildDir 'raw'
    $reportPath = Join-Path $buildDir 'report.json'
    $report = Get-PantheonDataReport -Settings $Settings -Build $current.build
    if (-not $report) { $result.problem = 'The game data report is missing'; return [pscustomobject]$result }
    $Progress.state = 'running'; $Progress.step = 'Reading DE''s drop tables again'; $Progress.done = 0; $Progress.total = 1
    $files = @($report.files)
    $oldEntry = @($files | Where-Object { $_.key -eq 'DeDrops' }) | Select-Object -First 1
    $hadCopy = [bool]($oldEntry -and $oldEntry.ok -and (Test-Path -LiteralPath (Join-Path $rawDir 'DeDrops.json')))
    $entry = Read-PantheonDeDropsInto -Settings $Settings -Source $dataSettings.DeDropsSource -PartPath (Join-Path $rawDir 'DeDrops.json.part') -PreviousEntries $(if ($hadCopy) { [int]$oldEntry.entries } else { 0 })
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($entry.ok) {
        $result.ok = $true; $result.lastUpdate = $entry.lastUpdate
        $same = $hadCopy -and $oldEntry.sha256 -eq $entry.sha256
        if ($same) {
            Remove-Item -LiteralPath (Join-Path $rawDir 'DeDrops.json.part') -Force
            $entry = $oldEntry; $entry | Add-Member -NotePropertyName checkedAt -NotePropertyValue $now -Force
        } else {
            Move-PantheonDeDropsInPlace -RawDir $rawDir -KeepPrevious $hadCopy
            $result.changed = $true
            if ($hadCopy) { $result.previousLastUpdate = $oldEntry.lastUpdate; $entry.previousLastUpdate = $oldEntry.lastUpdate; $entry.replacedAt = $now }
            $entry.checkedAt = $now
        }
    } else {
        $result.problem = $entry.problem
        if (-not $oldEntry) { $entry.checkedAt = $now } else { $entry = $oldEntry; $entry | Add-Member -NotePropertyName checkedAt -NotePropertyValue $now -Force; $entry | Add-Member -NotePropertyName lastProblem -NotePropertyValue $result.problem -Force }
    }
    $report.files = @(@($files | Where-Object { $_.key -ne 'DeDrops' }) + @($entry))
    [System.IO.File]::WriteAllText($reportPath, ($report | ConvertTo-Json -Depth 5), $script:DataUtf8)
    $Progress.done = 1
    $Progress.state = 'done'
    $Progress.step = $(if (-not $result.ok) { 'DE''s drop tables could not be read again; the kept copy is still used' } elseif ($result.changed) { 'DE''s drop tables have changed; the old copy is kept for comparison' } else { 'DE''s drop tables have not changed' })
    $Progress.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    return [pscustomobject]$result
}

function Update-PantheonGameData {
    # Downloads the wanted export files for $BuildLabel. $Progress is a synchronized hashtable the
    # page polls. Returns the report object. Never switches current.json unless every file passed.
    param($Settings, [string]$BuildLabel, $Progress)
    if (-not $Progress) { $Progress = [hashtable]::Synchronized(@{}) }
    $dataSettings = Get-PantheonDataSettings -Settings $Settings
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $BuildLabel) { throw 'Unknown game build: the world state has not been read yet' }
    $build = ConvertTo-PantheonSafeBuild -BuildLabel $BuildLabel
    $buildDir = Join-Path $dataSettings.Root $build
    $rawDir = Join-Path $buildDir 'raw'
    if (-not (Test-Path -LiteralPath $rawDir)) { New-Item -ItemType Directory -Path $rawDir -Force | Out-Null }

    $previous = Get-PantheonCurrentData -Settings $Settings
    $previousReport = $null
    if ($previous -and $previous.build -ne $build) { $previousReport = Get-PantheonDataReport -Settings $Settings -Build $previous.build }
    # (2026-12-18, update readiness 1) The same build read again (the Tau hotfixes kept the build label while DE's files
    # changed): the files it is about to replace are copied to a snapshot first, when the earlier read was whole.
    $sameReport = $(if ($previous -and $previous.build -eq $build) { Get-PantheonDataReport -Settings $Settings -Build $build } else { $null })
    if ($sameReport -and $sameReport.PSObject.Properties['ok'] -and $sameReport.ok) {
        try { [void](Save-PantheonDataSnapshot -Settings $Settings -Build $build -Reason 'read again under the same game version') } catch { }
    }

    $Progress.state = 'running'; $Progress.step = 'Reading the export index'; $Progress.done = 0; $Progress.total = $dataSettings.Wanted.Count
    $index = Read-PantheonExportIndex -DataSettings $dataSettings -Settings $Settings

    $files = New-Object System.Collections.ArrayList
    $problems = New-Object System.Collections.ArrayList
    $warnings = New-Object System.Collections.ArrayList
    foreach ($key in $dataSettings.Wanted) {
        $Progress.step = "Downloading $key"
        $entry = [ordered]@{ key = $key; name = $null; ok = $false; bytes = 0; entries = 0; sha256 = $null; problem = '' }
        $issues = $problems   # (not $(if ...): that would unroll an empty list to $null)
        if ($script:OptionalWanted -contains $key) { $issues = $warnings }
        if (-not $index.ContainsKey($key)) { $entry.problem = 'Not listed in the export index'; [void]$issues.Add("${key}: not listed"); [void]$files.Add($entry); $Progress.done++; continue }
        $entry.name = $index[$key]
        $source = Join-PantheonSource -Base $dataSettings.BaseSource -Name $index[$key]
        $finalPath = Join-Path $rawDir ($key + '.json')
        $partPath = $finalPath + '.part'
        try {
            $bytes = Get-PantheonBytes -Source $source
            if ($bytes.Length -gt $script:DataMaxBytes) { throw "File larger than $($script:DataMaxBytes) bytes" }
            $entry.bytes = $bytes.Length
            $text = Repair-PantheonExportText -Text ($script:DataUtf8.GetString($bytes))
            $count = Test-PantheonExportText -Text $text -Key $key
            if ($previousReport) {
                $old = @($previousReport.files | Where-Object { $_.key -eq $key -and $_.ok })
                if ($old.Count -gt 0 -and $count -lt ([int]$old[0].entries / 2)) { throw "Only $count entries, less than half of the previous build's $($old[0].entries)" }
            }
            $entry.entries = $count
            [System.IO.File]::WriteAllText($partPath, $text, $script:DataUtf8)
            $sha = [System.Security.Cryptography.SHA256]::Create()
            try { $entry.sha256 = (($sha.ComputeHash([System.IO.File]::ReadAllBytes($partPath)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
            if (Test-Path -LiteralPath $finalPath) { Remove-Item -LiteralPath $finalPath -Force }
            Move-Item -LiteralPath $partPath -Destination $finalPath
            $entry.ok = $true
            Write-PantheonDataLog -Settings $Settings -Url $source -Ok $true -Bytes $entry.bytes -Problem ''
        } catch {
            $entry.problem = $_.Exception.Message
            [void]$issues.Add("${key}: $($_.Exception.Message)")
            if (Test-Path -LiteralPath $partPath) { Remove-Item -LiteralPath $partPath -Force }
            Write-PantheonDataLog -Settings $Settings -Url $source -Ok $false -Bytes $entry.bytes -Problem $entry.problem
        }
        [void]$files.Add($entry)
        $Progress.done++
    }

    # Drop tables (one combined file plus its info file), checked the same way.
    if ($dataSettings.DropsSource) {
        $Progress.total = $dataSettings.Wanted.Count + 1
        $Progress.step = 'Downloading drop tables'
        $entry = [ordered]@{ key = 'Drops'; name = 'all.json'; ok = $false; bytes = 0; entries = 0; sha256 = $null; problem = '' }
        $source = Join-PantheonSource -Base $dataSettings.DropsSource -Name 'all.json'
        $finalPath = Join-Path $rawDir 'Drops.json'
        $partPath = $finalPath + '.part'
        try {
            $bytes = Get-PantheonBytes -Source $source
            if ($bytes.Length -gt $script:DataMaxBytes) { throw "File larger than $($script:DataMaxBytes) bytes" }
            $entry.bytes = $bytes.Length
            $text = $script:DataUtf8.GetString($bytes)
            $count = Test-PantheonExportText -Text $text -Key 'relics'
            if ($text -notmatch '"missionRewards"\s*:') { throw "Missing the 'missionRewards' table" }
            if ($previousReport) {
                $old = @($previousReport.files | Where-Object { $_.key -eq 'Drops' -and $_.ok })
                if ($old.Count -gt 0 -and $count -lt ([int]$old[0].entries / 2)) { throw "Only $count relic entries, less than half of the previous $($old[0].entries)" }
            }
            $entry.entries = $count
            [System.IO.File]::WriteAllText($partPath, $text, $script:DataUtf8)
            $sha = [System.Security.Cryptography.SHA256]::Create()
            try { $entry.sha256 = (($sha.ComputeHash([System.IO.File]::ReadAllBytes($partPath)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
            if (Test-Path -LiteralPath $finalPath) { Remove-Item -LiteralPath $finalPath -Force }
            Move-Item -LiteralPath $partPath -Destination $finalPath
            $entry.ok = $true
            Write-PantheonDataLog -Settings $Settings -Url $source -Ok $true -Bytes $entry.bytes -Problem ''
            # The info file says when WFCD last parsed DE's tables; missing info is not an error.
            $infoSource = Join-PantheonSource -Base $dataSettings.DropsSource -Name 'info.json'
            try {
                $infoBytes = Get-PantheonBytes -Source $infoSource
                $info = $script:DataUtf8.GetString($infoBytes) | ConvertFrom-Json
                $entry.sourceModifiedAt = [long]$info.modified
                [System.IO.File]::WriteAllText((Join-Path $rawDir 'DropsInfo.json'), ($info | ConvertTo-Json -Compress), $script:DataUtf8)
                Write-PantheonDataLog -Settings $Settings -Url $infoSource -Ok $true -Bytes $infoBytes.Length -Problem ''
            } catch { Write-PantheonDataLog -Settings $Settings -Url $infoSource -Ok $false -Bytes 0 -Problem $_.Exception.Message }
        } catch {
            $entry.problem = $_.Exception.Message
            [void]$problems.Add("Drops: $($_.Exception.Message)")
            if (Test-Path -LiteralPath $partPath) { Remove-Item -LiteralPath $partPath -Force }
            Write-PantheonDataLog -Settings $Settings -Url $source -Ok $false -Bytes $entry.bytes -Problem $entry.problem
        }
        [void]$files.Add($entry)
        $Progress.done++
    }

    # DE's own drop tables page (P2.5, the authority for the reward audit), parsed into DeDrops.json. Not
    # needed for anything else, so a failure here is a warning and never holds back the game data.
    if ($dataSettings.DeDropsSource) {
        $Progress.total++
        $Progress.step = 'Downloading DE''s drop tables'
        $minimum = 0
        if ($previousReport) { $old = @($previousReport.files | Where-Object { $_.key -eq 'DeDrops' -and $_.ok }); if ($old.Count -gt 0) { $minimum = [int]$old[0].entries } }
        $entry = Read-PantheonDeDropsInto -Settings $Settings -Source $dataSettings.DeDropsSource -PartPath (Join-Path $rawDir 'DeDrops.json.part') -PreviousEntries $minimum
        if ($entry.ok) { Move-PantheonDeDropsInPlace -RawDir $rawDir -KeepPrevious $false }
        else { [void]$warnings.Add("DE drop tables: $($entry.problem)") }
        $entry.checkedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        [void]$files.Add($entry)
        $Progress.done++
    }

    $allOk = ($problems.Count -eq 0)
    $report = [ordered]@{
        build = $build; buildLabel = $BuildLabel; startedAt = $nowMs; finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        ok = $allOk; files = @($files); problems = @($problems); warnings = @($warnings)
        previousBuild = $(if ($previous -and $previous.build -ne $build) { $previous.build } elseif ($previous) { $previous.previousBuild } else { $null })
    }
    [System.IO.File]::WriteAllText((Join-Path $buildDir 'report.json'), ($report | ConvertTo-Json -Depth 5), $script:DataUtf8)

    if ($allOk) {
        $pointer = [ordered]@{ build = $build; buildLabel = $BuildLabel; at = $report.finishedAt; previousBuild = $report.previousBuild }
        [System.IO.File]::WriteAllText((Join-Path $dataSettings.Root 'current.json'), ($pointer | ConvertTo-Json), $script:DataUtf8)
        # Keep only the current and the previous build folders, and (s54) the version the player asked to keep.
        $keptNow = Get-PantheonKeptData -Settings $Settings
        $keptBuild = $(if ($keptNow) { [string]$keptNow.build } else { '' })
        # (2026-12-18, update readiness 1) A version leaving is kept as a snapshot (moved aside, up to the cap) rather
        # than deleted; the snapshots themselves are left to Save-PantheonDataSnapshot's own cap.
        foreach ($dir in Get-ChildItem -LiteralPath $dataSettings.Root -Directory) {
            if ($dir.Name -match '^snap-') { continue }
            if ($dir.Name -ne $build -and $dir.Name -ne $report.previousBuild -and $dir.Name -ne $keptBuild) {
                try { [void](Save-PantheonDataSnapshot -Settings $Settings -Build $dir.Name -Reason 'replaced by a newer game version' -Move) } catch { }
                if (Test-Path -LiteralPath $dir.FullName) { Remove-Item -LiteralPath $dir.FullName -Recurse -Force }
            }
        }
    }
    $Progress.state = $(if ($allOk) { 'done' } else { 'failed' })
    $Progress.step = $(if ($allOk) { 'Game data is up to date' } else { 'Some files failed; the previous data is still in use' })
    $Progress.finishedAt = $report.finishedAt
    return [pscustomobject]$report
}

function Get-PantheonExportFilePath {
    # Resolves a served export file; refuses anything outside the expected names.
    param($Settings, [string]$Build, [string]$Key)
    # (helper review H4, 2026-12-19) No '..' and no leading dot: a build is one folder under gamedata, never a step out.
    if ($Build -notmatch '^[A-Za-z0-9._-]{1,80}$' -or $Build -match '^\.|\.\.' -or $Key -notmatch '^(Export[A-Za-z]{1,40}|Drops|DropsInfo|DeDrops|DeDropsPrev)$') { return $null }
    # DeDropsPrev: the copy of DE's drop tables a re-read replaced (Huginn N-D compares the two).
    if ($Key -eq 'DeDropsPrev') { $Key = 'DeDrops.prev' }
    $path = Join-Path (Join-Path (Join-Path (Join-Path $Settings.DataRoot 'gamedata') $Build) 'raw') ($Key + '.json')
    if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    return $null
}

Export-ModuleMember -Function Get-PantheonBytes, Get-PantheonKeptData, Set-PantheonKeptData, Get-PantheonDataSnapshots, Save-PantheonDataSnapshot, Remove-PantheonOldSnapshots, Get-PantheonSnapshotCap, Update-PantheonGameData, Update-PantheonDeDrops, Get-PantheonCurrentData, Get-PantheonDataReport, Get-PantheonExportFilePath, ConvertTo-PantheonSafeBuild, Initialize-PantheonLzma, ConvertFrom-PantheonDeDropTables
