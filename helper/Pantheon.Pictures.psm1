# Pantheon picture cache (plan 22, step 1; Windows PowerShell 5.1).
#
# What it does: answers "the picture of game thing <id>" from a folder on this PC (<data>\pictures), fetching each
# picture once from Digital Extremes' Public Export, where the game's own image list (ExportManifest) says it is.
# What it sends: one request for the export index and one for the image list per game build, and one per picture the
# page asks for that is not kept yet (content.warframe.com). Every outside request is logged (logs\requests.jsonl).
# What it refuses: ids that are not in DE's image list, picture addresses outside /Lotus/, answers that are not a PNG
# or JPEG, pictures over 4 MB. A picture that failed is not asked for again for ten minutes.
# The pictures are Digital Extremes' art: they stay on the player's PC and are never part of Pantheon itself (the
# core UI symbols shipped in app\img\core are the owner's one exception; tools\data\update_core_symbols.py).
# Tests: PANTHEON_EXPORT_INDEX / PANTHEON_EXPORT_BASE (as the game data) and PANTHEON_PICTURE_BASE point at fixtures;
# PANTHEON_PICTURE_BASE = 'off' keeps what is cached and fetches nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:PicUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:PicMaxBytes = 4MB
$script:PicListMaxBytes = 32MB
# (2026-12-25) The kept pictures had no limit (204 MB on one PC). Past 250 MB those not shown for longest go, down to 200 MB;
# one shown again is fetched again. Looked at once a run, when a new picture is kept, on a thread of its own.
$script:PicKeepBytes = 250MB
$script:PicKeepToBytes = 200MB
$script:PicTrimmed = $false
$script:PicRetryMs = 600000
$script:PicList = [hashtable]::Synchronized(@{ build = $null; map = $null; triedAt = 0; asked = $null })
$script:PicFailed = @{}
# (2026-12-18, the owner: "a full performance, speed, efficiency, and stability pass") A picture source that does not
# answer is left alone for a while. Pictures were fetched on the helper's own thread when the page asked for one (since
# 2026-12-26 on a thread of their own, Pantheon.OutsideReads.psm1), and
# each fetch waits up to 20 s. With DE's picture host not answering, every new picture held the helper for that whole
# wait, one after another: three pictures took 60 s, with no other answer to the page meanwhile.
# These mark the source (its scheme and host) as not answering for ten minutes:
#   a timeout, a refused or dropped connection, a failed name lookup, a 5xx.
# Until then no picture is asked of it, and the page shows none, as for any picture it cannot have.
# A 404 or a file that is not a picture counts against that file only, as before.
$script:PicSourceDown = @{}

function Get-PantheonPicSourceKey {
    param([string]$Source)
    if ($Source -match '^(https?://[^/]+)') { return $Matches[1].ToLowerInvariant() }
    return ''
}

function Test-PantheonPicNoAnswer {
    # True when the error says the source did not answer (not that it refused this one file).
    param($Exception)
    $e = $Exception
    while ($e) {
        if ($e -is [System.Net.WebException]) {
            if ($e.Status -eq [System.Net.WebExceptionStatus]::ProtocolError) {
                $code = 0; try { $code = [int]$e.Response.StatusCode } catch { $code = 0 }
                return ($code -ge 500 -and $code -le 599)
            }
            return ($e.Status -in @([System.Net.WebExceptionStatus]::Timeout, [System.Net.WebExceptionStatus]::ConnectFailure, [System.Net.WebExceptionStatus]::NameResolutionFailure,
                [System.Net.WebExceptionStatus]::ReceiveFailure, [System.Net.WebExceptionStatus]::SendFailure, [System.Net.WebExceptionStatus]::ConnectionClosed,
                [System.Net.WebExceptionStatus]::KeepAliveFailure, [System.Net.WebExceptionStatus]::PipelineFailure, [System.Net.WebExceptionStatus]::ProxyNameResolutionFailure))
        }
        if ($e -is [System.TimeoutException]) { return $true }
        if ($e -is [System.Net.Sockets.SocketException]) { return $true }
        $e = $e.InnerException
    }
    return $false
}

function Test-PantheonPicSourceDown {
    # True while -Source's host is marked as not answering.
    param([string]$Source, [long]$NowMs)
    $k = Get-PantheonPicSourceKey -Source $Source
    return ($k -and $script:PicSourceDown.ContainsKey($k) -and ($NowMs - [long]$script:PicSourceDown[$k]) -lt $script:PicRetryMs)
}

function Get-PantheonPictureSettings {
    param($Settings)
    $index = $env:PANTHEON_EXPORT_INDEX
    if (-not $index) { $index = 'https://origin.warframe.com/PublicExport/index_en.txt.lzma' }
    $base = $env:PANTHEON_EXPORT_BASE
    if (-not $base) { $base = 'https://content.warframe.com/PublicExport/Manifest/' }
    $pictures = $env:PANTHEON_PICTURE_BASE
    if (-not $pictures) { $pictures = 'https://content.warframe.com/PublicExport' }
    if ($pictures -eq 'off') { $pictures = $null }
    return [pscustomobject]@{ IndexSource = $index; BaseSource = $base; PictureSource = $pictures; Root = (Join-Path $Settings.DataRoot 'pictures') }
}

function Write-PantheonPictureLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:PicUtf8)
    } catch { }
}

function Get-PantheonPictureBytes {
    # A URL or a local file (tests) as bytes, at most $Max. Throws on failure.
    param([string]$Source, [long]$Max, [int]$TimeoutSec = 20)
    if ($Source -match '^https?://') {
        $answer = Invoke-PantheonWebRead -Uri $Source -TimeoutSec $TimeoutSec -MaxBytes $Max
        $bytes = $answer.RawContentStream.ToArray()
    } else {
        if ((Get-Item -LiteralPath $Source).Length -gt $Max) { throw "Larger than $Max bytes" }
        $bytes = [System.IO.File]::ReadAllBytes($Source)
    }
    if ($bytes.Length -gt $Max) { throw "Larger than $Max bytes" }
    return , $bytes
}

function Join-PantheonPictureSource {
    param([string]$Base, [string]$Name)
    if ($Base -match '^https?://') { return $Base.TrimEnd('/') + '/' + $Name.TrimStart('/') }
    return (Join-Path $Base ($Name.TrimStart('/').Replace('/', '\')))
}

function Test-PantheonPictureLocation {
    # DE's "textureLocation": /Lotus/...<name>.png!00_<hash> (or .jpg), nothing that leaves the folder.
    param([string]$Location)
    return ($Location -match "^/Lotus/[A-Za-z0-9_\-./' ]{1,300}\.(png|jpg)![A-Za-z0-9_+\-]{1,80}$" -and $Location -notmatch '\.\.' -and $Location -notmatch '//')
}

function Get-PantheonPictureKind {
    # 'png', 'jpg' or $null from the file's first bytes.
    param([byte[]]$Bytes)
    if ($null -eq $Bytes -or $Bytes.Length -lt 12) { return $null }
    if ($Bytes[0] -eq 0x89 -and $Bytes[1] -eq 0x50 -and $Bytes[2] -eq 0x4E -and $Bytes[3] -eq 0x47 -and $Bytes[4] -eq 0x0D -and $Bytes[5] -eq 0x0A -and $Bytes[6] -eq 0x1A -and $Bytes[7] -eq 0x0A) { return 'png' }
    if ($Bytes[0] -eq 0xFF -and $Bytes[1] -eq 0xD8 -and $Bytes[2] -eq 0xFF) { return 'jpg' }
    return $null
}

function Update-PantheonPictureList {
    # Downloads DE's image list and keeps it as <pictures>\list.tsv (id <tab> location per line) with list.json
    # ({ build, name, at, entries }). Returns the number of entries; throws on failure (the old list stays).
    param($Settings, [string]$Build)
    $ps = Get-PantheonPictureSettings -Settings $Settings
    if (-not ('Pantheon.Lzma' -as [type])) {
        Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonLzma.cs'), $script:PicUtf8)) -Language CSharp
    }
    $name = $null; $bytes = 0; $problem = ''
    try {
        $raw = Get-PantheonPictureBytes -Source $ps.IndexSource -Max 1MB
        $text = $script:PicUtf8.GetString([Pantheon.Lzma]::Decode($raw, 1048576))
        foreach ($line in ($text -split "`r?`n")) { if ($line.Trim() -match '^ExportManifest\.json![A-Za-z0-9_+\-]+$') { $name = $line.Trim() } }
        if (-not $name) { throw 'The export index lists no image list' }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonPictureLog -Settings $Settings -Url $ps.IndexSource -Ok (-not $problem) -Bytes 0 -Problem $problem
    if ($problem) { throw $problem }

    $source = Join-PantheonPictureSource -Base $ps.BaseSource -Name $name
    $lines = New-Object System.Text.StringBuilder
    $count = 0
    try {
        $raw = Get-PantheonPictureBytes -Source $source -Max $script:PicListMaxBytes -TimeoutSec 60
        $bytes = $raw.Length
        Add-Type -AssemblyName System.Web.Extensions
        $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $serializer.MaxJsonLength = [int]::MaxValue
        $parsed = $serializer.DeserializeObject($script:PicUtf8.GetString($raw))
        if (-not ($parsed -is [System.Collections.IDictionary]) -or -not $parsed.ContainsKey('Manifest')) { throw "Missing the 'Manifest' list" }
        foreach ($e in $parsed['Manifest']) {
            if (-not ($e -is [System.Collections.IDictionary])) { continue }
            $id = [string]$e['uniqueName']; $loc = [string]$e['textureLocation']
            if ($id -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$' -or -not (Test-PantheonPictureLocation -Location $loc)) { continue }
            [void]$lines.Append($id).Append("`t").Append($loc).Append("`n")
            $count++
        }
        if ($count -lt 1) { throw 'The image list is empty' }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonPictureLog -Settings $Settings -Url $source -Ok (-not $problem) -Bytes $bytes -Problem $problem
    if ($problem) { throw $problem }

    if (-not (Test-Path -LiteralPath $ps.Root)) { New-Item -ItemType Directory -Path $ps.Root -Force | Out-Null }
    $listPath = Join-Path $ps.Root 'list.tsv'
    [System.IO.File]::WriteAllText($listPath + '.part', $lines.ToString(), $script:PicUtf8)
    Move-PantheonFileOver -From ($listPath + '.part') -To $listPath
    $info = [ordered]@{ build = $Build; name = $name; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); entries = $count }
    [System.IO.File]::WriteAllText((Join-Path $ps.Root 'list.json'), ($info | ConvertTo-Json -Compress), $script:PicUtf8)
    return $count
}

function Get-PantheonPictureList {
    # id -> location (a hashtable), read once per game build; fetched when there is none for this build yet.
    # $null when there is no list and it cannot be fetched (tried again after ten minutes).
    param($Settings, [string]$Build)
    if ($script:PicList.map -and $script:PicList.build -eq $Build) { return $script:PicList.map }
    # (2026-12-26) An older build's list stands in for ten minutes after a failed try: it is not read from the disk again
    # for every picture meanwhile.
    if ($script:PicList.map -and $script:PicList.asked -eq $Build -and ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $script:PicList.triedAt) -le $script:PicRetryMs) { return $script:PicList.map }
    $ps = Get-PantheonPictureSettings -Settings $Settings
    $listPath = Join-Path $ps.Root 'list.tsv'
    $infoPath = Join-Path $ps.Root 'list.json'
    $info = $null
    if ((Test-Path -LiteralPath $listPath) -and (Test-Path -LiteralPath $infoPath)) {
        try { $info = [System.IO.File]::ReadAllText($infoPath, $script:PicUtf8) | ConvertFrom-Json } catch { $info = $null }
    }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ((-not $info -or [string]$info.build -ne $Build) -and $ps.PictureSource -and ($now - $script:PicList.triedAt) -gt $script:PicRetryMs) {
        $script:PicList.triedAt = $now
        try { [void](Update-PantheonPictureList -Settings $Settings -Build $Build) } catch { Add-PantheonFault -Step 'Item pictures: the list' -Err $_ }
    }
    if (-not (Test-Path -LiteralPath $listPath)) { return $null }
    $map = New-Object 'System.Collections.Generic.Dictionary[string,string]'
    foreach ($line in [System.IO.File]::ReadAllLines($listPath, $script:PicUtf8)) {
        $tab = $line.IndexOf("`t")
        if ($tab -gt 0) { $map[$line.Substring(0, $tab)] = $line.Substring($tab + 1) }
    }
    # Kept under the build asked for even when the list is an older build's (the fetch failed): tried again later.
    $script:PicList.map = $map
    $script:PicList.asked = $Build
    $script:PicList.build = $(if ((Test-Path -LiteralPath $infoPath) -and ([string]([System.IO.File]::ReadAllText($infoPath, $script:PicUtf8) | ConvertFrom-Json).build -eq $Build)) { $Build } else { $null })
    return $map
}

function Get-PantheonPictureListTable {
    # (2026-12-26) The table that holds the list in memory, handed to the thread that fetches (Pantheon.OutsideReads.psm1),
    # so the 20,000 lines are held once.
    return $script:PicList
}
function Set-PantheonPictureListTable { param([hashtable]$Table) $script:PicList = $Table }

function Test-PantheonPictureListHere {
    # True when the list of $Build can be had without asking DE: in memory, or kept on this PC.
    param($Settings, [string]$Build)
    if ($script:PicList.map -and $script:PicList.build -eq $Build) { return $true }
    $root = (Get-PantheonPictureSettings -Settings $Settings).Root
    if (-not (Test-Path -LiteralPath (Join-Path $root 'list.tsv')) -or -not (Test-Path -LiteralPath (Join-Path $root 'list.json'))) { return $false }
    try { return ([string]([System.IO.File]::ReadAllText((Join-Path $root 'list.json'), $script:PicUtf8) | ConvertFrom-Json).build -eq $Build) } catch { return $false }
}

function Get-PantheonPicture {
    # The picture of the game thing $Id: @{ Path; ContentType } of the kept file, fetched once; $null when the id is
    # not in DE's image list, or the picture cannot be had right now.
    # -NoFetch: nothing is asked outside; @{ Due = $true } in place of a picture that would have to be.
    param($Settings, [string]$Id, [string]$Build, [switch]$NoFetch)
    if ($Id -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return $null }
    if ($NoFetch -and (Get-PantheonPictureSettings -Settings $Settings).PictureSource -and -not (Test-PantheonPictureListHere -Settings $Settings -Build $Build)) { return @{ Due = $true } }
    $map = Get-PantheonPictureList -Settings $Settings -Build $Build
    # (2026-12-18, labels) A shop or the inventory may name a thing in its /StoreItems/ form; DE's image list has
    # the plain one.
    if ($map -and -not $map.ContainsKey($Id)) { $plainId = $Id -replace '^/Lotus/StoreItems/', '/Lotus/' -replace '/Types/StoreItems/', '/Types/'; if ($map.ContainsKey($plainId)) { $Id = $plainId } }
    if (-not $map -or -not $map.ContainsKey($Id)) { return $null }
    $location = $map[$Id]
    if (-not (Test-PantheonPictureLocation -Location $location)) { return $null }
    $ps = Get-PantheonPictureSettings -Settings $Settings
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = (($sha.ComputeHash($script:PicUtf8.GetBytes($location)) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 40) } finally { $sha.Dispose() }
    $dir = Join-Path (Join-Path $ps.Root 'files') $hash.Substring(0, 2)
    foreach ($ext in 'png', 'jpg') {
        $kept = Join-Path $dir ($hash + '.' + $ext)
        if (Test-Path -LiteralPath $kept -PathType Leaf) {
            # Its time of writing says when it was last shown, to the week (Limit-PantheonPictures).
            try { if ([IO.File]::GetLastWriteTimeUtc($kept) -lt [DateTime]::UtcNow.AddDays(-7)) { [IO.File]::SetLastWriteTimeUtc($kept, [DateTime]::UtcNow) } } catch { }
            return @{ Path = $kept; ContentType = $(if ($ext -eq 'png') { 'image/png' } else { 'image/jpeg' }) }
        }
    }
    if (-not $ps.PictureSource) { return $null }
    if ($NoFetch) { return @{ Due = $true } }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($script:PicFailed.ContainsKey($hash) -and ($now - $script:PicFailed[$hash]) -lt $script:PicRetryMs) { return $null }
    $source = Join-PantheonPictureSource -Base $ps.PictureSource -Name $location
    if (Test-PantheonPicSourceDown -Source $source -NowMs $now) { return $null }
    $bytes = $null; $problem = ''; $kind = $null; $noAnswer = $false
    try {
        $bytes = Get-PantheonPictureBytes -Source $source -Max $script:PicMaxBytes
        $kind = Get-PantheonPictureKind -Bytes $bytes
        if (-not $kind) { throw 'Not a PNG or JPEG picture' }
    } catch { $problem = $_.Exception.Message; $noAnswer = Test-PantheonPicNoAnswer -Exception $_.Exception }
    Write-PantheonPictureLog -Settings $Settings -Url $source -Ok (-not $problem) -Bytes $(if ($bytes) { $bytes.Length } else { 0 }) -Problem $problem
    if ($problem -and $noAnswer) { $k = Get-PantheonPicSourceKey -Source $source; if ($k) { $script:PicSourceDown[$k] = $now }; return $null }
    if ($problem) { $script:PicFailed[$hash] = $now; return $null }
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $final = Join-Path $dir ($hash + '.' + $kind)
    [System.IO.File]::WriteAllBytes($final + '.part', $bytes)
    Move-PantheonFileOver -From ($final + '.part') -To $final
    if (-not $script:PicTrimmed) { $script:PicTrimmed = $true; try { Limit-PantheonPictures -Folder (Join-Path $ps.Root 'files') } catch { Add-PantheonFault -Step 'Item pictures: cut to size' -Err $_ } }
    return @{ Path = $final; ContentType = $(if ($kind -eq 'png') { 'image/png' } else { 'image/jpeg' }) }
}

function Limit-PantheonPictures {
    # Deletes the kept pictures not shown for longest once all of them are over -MaxBytes, until they are at -ToBytes.
    # Only .png and .jpg files under -Folder. On a thread of its own; -Wait (the checks): not back before it is done.
    param([string]$Folder, [long]$MaxBytes = $script:PicKeepBytes, [long]$ToBytes = $script:PicKeepToBytes, [switch]$Wait)
    if (-not [IO.Directory]::Exists($Folder)) { return }
    $shell = [powershell]::Create()
    [void]$shell.AddScript({
        param($Folder, $MaxBytes, $ToBytes)
        [Threading.Thread]::CurrentThread.Priority = 'BelowNormal'
        $files = @((New-Object IO.DirectoryInfo $Folder).GetFiles('*', [IO.SearchOption]::AllDirectories) | Where-Object { $_.Extension -in '.png', '.jpg' })
        $all = [long]0; foreach ($f in $files) { $all += $f.Length }
        if ($all -le $MaxBytes) { return }
        foreach ($f in ($files | Sort-Object LastWriteTimeUtc)) {
            if ($all -le $ToBytes) { break }
            try { $n = $f.Length; $f.Delete(); $all -= $n } catch { }
        }
    }).AddArgument($Folder).AddArgument($MaxBytes).AddArgument($ToBytes)
    if ($Wait) { try { [void]$shell.Invoke() } finally { $shell.Dispose() } } else { [void]$shell.BeginInvoke() }
}

# ---- Incarnon evolution icons, from the WARFRAME Wiki (owner's decision 2026-11-26) ----
# DE's image list has no picture for the Incarnon evolutions; the wiki hosts them. Pantheon ships none: the page asks
# for one only while it shows a weapon whose Incarnon adapter is installed, and the helper fetches that file once from
# the address the shipped table gives (app\data\wiki\incarnon-icons.json, written by tools\data\update_incarnon_icons.py)
# and keeps it in <pictures>\wiki. This is the one thing Pantheon asks the wiki for while it runs.
# What it sends: one request per icon not kept yet, to https://wiki.warframe.com/images/..., client name "Pantheon".
# What it refuses: a file name the table does not list, an address outside the wiki's images folder, an answer that is
# not a PNG (a challenge page), a file over 2 MB. A file that failed is not asked for again for ten minutes.
# Tests: PANTHEON_WIKIICON_BASE points at a folder of made-up files ('off': fetch nothing).
$script:WikiIconTable = $null
$script:WikiIconMaxBytes = 2MB

function Get-PantheonWikiIconTable {
    # file name -> address, from the shipped table; an empty table when it is missing or damaged.
    param($Settings)
    if ($null -ne $script:WikiIconTable) { return $script:WikiIconTable }
    $table = @{}
    try {
        $path = Join-Path $Settings.AppRoot 'data\wiki\incarnon-icons.json'
        $doc = [System.IO.File]::ReadAllText($path, $script:PicUtf8) | ConvertFrom-Json
        foreach ($p in $doc.data.files.PSObject.Properties) {
            $name = [string]$p.Name; $url = [string]$p.Value
            if ($name -match "^[A-Za-z0-9_\-.()' ]{1,120}\.png$" -and $name -notmatch '\.\.' -and $url -match "^https://wiki\.warframe\.com/images/[A-Za-z0-9_\-.()'%/]{1,200}\.png(\?[A-Za-z0-9]{1,20})?$") { $table[$name] = $url }
        }
    } catch { $table = @{} }
    $script:WikiIconTable = $table
    return $table
}

function Get-PantheonWikiIcon {
    # The Incarnon evolution icon $File: @{ Path; ContentType } of the kept file, fetched once; $null when the table
    # does not list it or it cannot be had right now. -NoFetch: as Get-PantheonPicture's.
    param($Settings, [string]$File, [switch]$NoFetch)
    $table = Get-PantheonWikiIconTable -Settings $Settings
    if (-not $File -or -not $table.ContainsKey($File)) { return $null }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = (($sha.ComputeHash($script:PicUtf8.GetBytes($File)) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 40) } finally { $sha.Dispose() }
    $dir = Join-Path (Join-Path $Settings.DataRoot 'pictures') 'wiki'
    $kept = Join-Path $dir ($hash + '.png')
    if (Test-Path -LiteralPath $kept -PathType Leaf) { return @{ Path = $kept; ContentType = 'image/png' } }
    $base = $env:PANTHEON_WIKIICON_BASE
    if ($base -eq 'off') { return $null }
    if ($NoFetch) { return @{ Due = $true } }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $failKey = 'wiki:' + $hash
    if ($script:PicFailed.ContainsKey($failKey) -and ($now - $script:PicFailed[$failKey]) -lt $script:PicRetryMs) { return $null }
    $source = $(if ($base) { Join-Path $base $File } else { $table[$File] })
    if (Test-PantheonPicSourceDown -Source $source -NowMs $now) { return $null }
    $bytes = $null; $problem = ''; $noAnswer = $false
    try {
        if ($source -match '^https://') {
            $answer = Invoke-PantheonWebRead -Uri $source -TimeoutSec 20 -UserAgent 'Pantheon/1.0' -MaxBytes $script:WikiIconMaxBytes
            $bytes = $answer.RawContentStream.ToArray()
        } else { $bytes = [System.IO.File]::ReadAllBytes($source) }
        if ($bytes.Length -gt $script:WikiIconMaxBytes) { throw 'Larger than 2 MB' }
        if ((Get-PantheonPictureKind -Bytes $bytes) -ne 'png') { throw 'Not a PNG picture' }
    } catch { $problem = $_.Exception.Message; $noAnswer = Test-PantheonPicNoAnswer -Exception $_.Exception }
    Write-PantheonPictureLog -Settings $Settings -Url $source -Ok (-not $problem) -Bytes $(if ($bytes) { $bytes.Length } else { 0 }) -Problem $problem
    if ($problem -and $noAnswer) { $k = Get-PantheonPicSourceKey -Source $source; if ($k) { $script:PicSourceDown[$k] = $now }; return $null }
    if ($problem) { $script:PicFailed[$failKey] = $now; return $null }
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllBytes($kept + '.part', $bytes)
    Move-PantheonFileOver -From ($kept + '.part') -To $kept
    return @{ Path = $kept; ContentType = 'image/png' }
}

function Get-PantheonPictureStatus {
    # For Hermes: how many pictures are kept and how much room they take.
    param($Settings)
    $ps = Get-PantheonPictureSettings -Settings $Settings
    $files = @()
    $dir = Join-Path $ps.Root 'files'
    if (Test-Path -LiteralPath $dir) { $files = @(Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.png', '.jpg' }) }
    $info = $null
    $infoPath = Join-Path $ps.Root 'list.json'
    if (Test-Path -LiteralPath $infoPath) { try { $info = [System.IO.File]::ReadAllText($infoPath, $script:PicUtf8) | ConvertFrom-Json } catch { $info = $null } }
    $total = [long]0
    foreach ($f in $files) { $total += $f.Length }
    return [ordered]@{ kept = $files.Count; bytes = $total; list = $info; downloads = [bool]$ps.PictureSource }
}

function Reset-PantheonPictureState {
    # Tests: forget what this run remembers (the list in memory, the failed pictures).
    $script:PicList = [hashtable]::Synchronized(@{ build = $null; map = $null; triedAt = 0; asked = $null })
    $script:PicFailed = @{}
    $script:PicSourceDown = @{}
    $script:WikiIconTable = $null
}

Export-ModuleMember -Function Get-PantheonPictureListTable, Set-PantheonPictureListTable, Get-PantheonWikiIcon, Get-PantheonPicture, Get-PantheonPictureList, Update-PantheonPictureList, Get-PantheonPictureStatus, Limit-PantheonPictures, Reset-PantheonPictureState, Test-PantheonPictureLocation, Get-PantheonPictureKind
