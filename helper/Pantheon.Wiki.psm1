# Pantheon and the WARFRAME Wiki at run time (plan 24 step 3, Ebisu). Windows PowerShell 5.1.
#
# The owner's decision (2026-11-27): what Ebisu needs from the wiki is read by default, not behind a switch
# (Settings has one to turn it off). Two things are read, and nothing about the player or the account is ever sent:
#   1. Stock nobody else publishes: Acrithis's picks of the week, which players report on one wiki page
#      (Acrithis/Current_Offerings). Asked at most every three hours, and only while a page of Pantheon asks.
#   2. Pictures the game's own picture list lacks (wares with no game item, rank insignia, currencies): only files
#      the shipped shop table names, each fetched once and kept on this PC, at most 40 new ones a minute.
# Requests are paced (never two within a second), a refusal or failure pauses that kind of request for 30 minutes,
# every request is logged (logs\requests.jsonl), and the page keeps working from the last copy when the wiki cannot
# be reached. A wiki answer that is a web page where wiki text or a picture was asked for (a bot check) is refused.
# PANTHEON_WIKI points tests at a folder of made-up files (acrithis.txt, pictures by file name); 'off' = never ask.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

Import-Module (Join-Path $PSScriptRoot 'Pantheon.SourceDown.psm1') -Force   # (perf pass 3) a source that does not answer is left alone
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:WikiUtf8 = New-Object System.Text.UTF8Encoding($false)
# (perf pass 3, 2026-12-18; since 2026-12-26 on a thread of its own, Pantheon.OutsideReads.psm1) The wiki was read on the helper's thread when the page asked. Each kind of read (the stock
# report, the element bonus, the pictures) paused by itself after a failure, so with the wiki not answering one ask
# of the Ebisu page waited 20 s for the stock report and 20 s more for the element bonus, and the first picture 20 s
# more again. Now the wait is 10 s (the answers are under 1 MB, and the time limit is for the answer's beginning),
# and a wiki that did not answer is asked nothing for ten minutes (Pantheon.SourceDown); the kept copies are given.
$script:WikiDown = @{}
$script:WikiTimeoutSec = 10
$script:WikiBase = 'https://wiki.warframe.com'
$script:WikiStockMaxAgeMs = 180 * 60 * 1000
$script:WikiPauseMs = 30 * 60 * 1000
$script:WikiGapMs = 1000
$script:WikiPicturesPerMinute = 40
$script:WikiMaxTextBytes = 65536
$script:WikiMaxPictureBytes = 1048576
$script:WikiLastRequestMs = 0L
$script:WikiFailedAt = @{}          # 'stock' / 'pictures' -> when that kind last failed
$script:WikiPictureTimes = New-Object System.Collections.Generic.List[long]
$script:WikiFiles = $null           # the file names the shipped tables name (an allow-list)
$script:WikiMissing = @{}           # file name -> when it was last found missing on the wiki

function Get-PantheonWikiSource {
    # '' = the wiki itself; a folder = made-up files (tests); $null = never ask.
    if ($env:PANTHEON_WIKI -eq 'off') { return $null }
    if ($env:PANTHEON_WIKI) { return [string]$env:PANTHEON_WIKI }
    return ''
}

function Write-PantheonWikiLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem; by = 'wiki' }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:WikiUtf8)
    } catch { }
}

function Invoke-PantheonWikiRequest {
    # One paced request to the wiki; returns the bytes or throws. Never two within a second.
    # A wiki that did not answer is not asked again for ten minutes (the call throws at once, saying so).
    param([string]$Url)
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $down = Get-PantheonSourceDownWords -Book $script:WikiDown -Source $Url -NowMs $now -Name 'The wiki'
    if ($down) { throw $down }
    $wait = $script:WikiGapMs - ($now - $script:WikiLastRequestMs)
    if ($wait -gt 0 -and $wait -le $script:WikiGapMs) { Start-Sleep -Milliseconds $wait }
    $script:WikiLastRequestMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    try { $answer = Invoke-PantheonWebRead -Uri $Url -TimeoutSec $script:WikiTimeoutSec -UserAgent 'Pantheon/1.0' -MaxBytes 33554432 }
    catch {
        if (Test-PantheonSourceNoAnswer -Exception $_.Exception) { Set-PantheonSourceDown -Book $script:WikiDown -Source $Url -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) }
        throw
    }
    Clear-PantheonSourceDown -Book $script:WikiDown -Source $Url
    return , $answer.RawContentStream.ToArray()
}

function ConvertFrom-PantheonAcrithisReport {
    # The wiki's Acrithis/Current_Offerings page: when players last saw her stock, and what it was. Returns
    # @{ observedAt (unix ms); items = @(names) } or $null when the text is not that report. Only plain names are
    # kept (letters, digits, spaces and a little punctuation, at most 80 characters, at most 10 of them).
    param([string]$Text)
    if (-not $Text -or $Text -match '(?is)<html|<!doctype') { return $null }
    $m = [regex]::Match($Text, 'AcrithisObserved\|([^}]{1,60})\}')
    if (-not $m.Success) { return $null }
    $observed = [DateTime]::MinValue
    $styles = [System.Globalization.DateTimeStyles]::AssumeUniversal -bor [System.Globalization.DateTimeStyles]::AdjustToUniversal
    if (-not [DateTime]::TryParse($m.Groups[1].Value.Trim(), [System.Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$observed)) { return $null }
    $items = @([regex]::Matches($Text, 'AcrithisItem\d\|([^}]{1,120})\}') | ForEach-Object { $_.Groups[1].Value.Trim() } |
        Where-Object { $_ -match "^[A-Za-z0-9][A-Za-z0-9 '&().,:\-]{0,79}$" } | Select-Object -First 10)
    $epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
    return @{ observedAt = [long]($observed - $epoch).TotalMilliseconds; items = @($items) }
}

function Get-PantheonWikiStock {
    # What the wiki says about stock nobody else publishes, from the kept copy, refreshed when it is older than
    # three hours. Returns @{ acrithis = @{ observedAt; items } | $null; fetchedAt; problem }.
    param($Settings, [long]$NowMs, [switch]$NoFetch)
    $root = Join-Path $Settings.DataRoot 'wiki'
    $path = Join-Path $root 'acrithis.json'
    $kept = $null
    if (Test-Path -LiteralPath $path) { try { $kept = [System.IO.File]::ReadAllText($path, $script:WikiUtf8) | ConvertFrom-Json } catch { $kept = $null } }
    $problem = ''
    $source = Get-PantheonWikiSource
    $due = (-not $kept) -or (($NowMs - [long]$kept.fetchedAt) -ge $script:WikiStockMaxAgeMs)
    $paused = $script:WikiFailedAt.ContainsKey('stock') -and (($NowMs - [long]$script:WikiFailedAt['stock']) -lt $script:WikiPauseMs)
    if ($due -and -not $NoFetch -and $null -ne $source -and -not $paused) {
        $url = $script:WikiBase + '/w/Acrithis/Current_Offerings?action=raw'
        $bytes = $null
        try {
            if ($source) { $bytes = [System.IO.File]::ReadAllBytes((Join-Path $source 'acrithis.txt')); $url = 'file:acrithis.txt' }
            else { $bytes = Invoke-PantheonWikiRequest -Url $url }
            if ($bytes.Length -gt $script:WikiMaxTextBytes) { throw 'Larger than 64 KB' }
            $report = ConvertFrom-PantheonAcrithisReport -Text ($script:WikiUtf8.GetString($bytes))
            if (-not $report) { throw 'Not the stock report (the wiki answered with something else)' }
            $kept = [pscustomobject]@{ fetchedAt = $NowMs; observedAt = [long]$report.observedAt; items = @($report.items) }
            if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
            [System.IO.File]::WriteAllText($path, ($kept | ConvertTo-Json -Compress), $script:WikiUtf8)
            [void]$script:WikiFailedAt.Remove('stock')
        } catch { $problem = $_.Exception.Message; $script:WikiFailedAt['stock'] = $NowMs }
        Write-PantheonWikiLog -Settings $Settings -Url $url -Ok (-not $problem) -Bytes $(if ($bytes) { $bytes.Length } else { 0 }) -Problem $problem
    }
    $acrithis = $null
    if ($kept -and $kept.PSObject.Properties['observedAt']) { $acrithis = [ordered]@{ observedAt = [long]$kept.observedAt; items = @($kept.items) } }
    return [ordered]@{ acrithis = $acrithis; fetchedAt = $(if ($kept) { [long]$kept.fetchedAt } else { 0L }); problem = $problem }
}

# ---- Coda and Tenet weapons' element bonus (plan 33 step 5, s57; S&V's Get-ValenceBonuses) ----
# Eleanor's Coda weapons and Ergo Glast's Tenet weapons each come with a random element bonus that changes every
# 4 days. Nobody publishes it but players, in two tables on the wiki ("Tenet Weapons", "Coda Weapons", whose two
# batches each have a table). Read at most every 2 hours (S&V's pace), only while a page asks: the two pages' last
# edit times (one request), then each page's raw text. Only checked rows are kept: a weapon name, a damage type,
# a percent.
$script:WikiValenceMaxAgeMs = 120 * 60 * 1000
# (normalise, 2026-12-19) The shared damage list (app/data/vocab.json, as engine/damage.js has it): the 13, Void and Tau.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Vocab.psm1')
$script:WikiElements = @((Get-PantheonDamageTypes).basic) + @('Void', 'Tau')

function ConvertFrom-PantheonValenceTable {
    # The rows of a wiki table of element bonuses: @(@{ name; element; pct }); bad rows are dropped.
    param([string]$Text)
    $out = @()
    if (-not $Text) { return , $out }
    $rx = '<tr><td>\s*(?:\{\{Weapon\|)?([^{}<|]+?)(?:\}\})?\s*</td><td>\s*\{\{D\|([^}|]+)\}\}\s*</td><td>\s*\{\{ValenceBonusPercentageColor\|([\d.]+)\}\}'
    foreach ($m in [regex]::Matches($Text, $rx)) {
        $name = $m.Groups[1].Value.Trim(); $element = $m.Groups[2].Value.Trim(); $pct = 0.0
        if ($name -notmatch "^[A-Za-z0-9][A-Za-z0-9 '\-]{0,59}$" -or $script:WikiElements -cnotcontains $element) { continue }
        if (-not [double]::TryParse($m.Groups[3].Value, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$pct) -or $pct -lt 0 -or $pct -gt 100) { continue }
        $out += [ordered]@{ name = $name; element = $element; pct = [Math]::Round($pct, 2) }
    }
    return , $out
}

function Get-PantheonWikiValence {
    # @{ fetchedAt; tenet = @{ editedAt; rows }; coda = @{ editedAt; a = rows; b = rows }; problem }, from the kept
    # copy, refreshed when it is older than 2 hours (not while paused after a failure, never with -NoFetch).
    param($Settings, [long]$NowMs, [switch]$NoFetch)
    $root = Join-Path $Settings.DataRoot 'wiki'
    $path = Join-Path $root 'valence.json'
    $kept = $null
    if (Test-Path -LiteralPath $path) { try { $kept = [System.IO.File]::ReadAllText($path, $script:WikiUtf8) | ConvertFrom-Json } catch { $kept = $null } }
    $problem = ''
    $source = Get-PantheonWikiSource
    $due = (-not $kept) -or (($NowMs - [long]$kept.fetchedAt) -ge $script:WikiValenceMaxAgeMs)
    $paused = $script:WikiFailedAt.ContainsKey('valence') -and (($NowMs - [long]$script:WikiFailedAt['valence']) -lt $script:WikiPauseMs)
    if ($due -and -not $NoFetch -and $null -ne $source -and -not $paused) {
        $read = {
            param([string]$url, [string]$file)
            $b = $null; $p = ''
            try {
                if ($source) { $b = [System.IO.File]::ReadAllBytes((Join-Path $source $file)); $url = 'file:' + $file } else { $b = Invoke-PantheonWikiRequest -Url $url }
                if ($b.Length -gt 262144) { throw 'Larger than 256 KB' }
            } catch { $p = $_.Exception.Message }
            Write-PantheonWikiLog -Settings $Settings -Url $url -Ok (-not $p) -Bytes $(if ($b) { $b.Length } else { 0 }) -Problem $p
            if ($p) { throw $p }
            $t = $script:WikiUtf8.GetString($b)
            if ($t -match '(?is)^\s*(<!doctype|<html)') { throw 'Not wiki text (the wiki answered with a web page)' }
            return $t
        }
        try {
            $editsText = & $read ($script:WikiBase + '/api.php?action=query&prop=revisions&titles=Tenet_Weapons|Coda_Weapons&rvprop=timestamp&format=json') 'valence-edits.json'
            $edits = @{}
            $epoch = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc)
            $styles = [System.Globalization.DateTimeStyles]::AssumeUniversal -bor [System.Globalization.DateTimeStyles]::AdjustToUniversal
            foreach ($pg in ($editsText | ConvertFrom-Json).query.pages.PSObject.Properties) {
                $when = [DateTime]::MinValue
                if ([DateTime]::TryParse([string]@($pg.Value.revisions)[0].timestamp, [System.Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$when)) { $edits[[string]$pg.Value.title] = [long]($when - $epoch).TotalMilliseconds }
            }
            $tenetText = & $read ($script:WikiBase + '/w/Tenet_Weapons?action=raw') 'tenet.txt'
            $codaText = & $read ($script:WikiBase + '/w/Coda_Weapons?action=raw') 'coda.txt'
            # The Coda page keeps one table per batch; batch B's starts at "Weapon (Batch B)".
            $iB = $codaText.IndexOf('Weapon (Batch B)')
            $kept = [pscustomobject]@{ fetchedAt = $NowMs
                tenet = [ordered]@{ editedAt = $(if ($edits.ContainsKey('Tenet Weapons')) { $edits['Tenet Weapons'] } else { 0L }); rows = (ConvertFrom-PantheonValenceTable -Text $tenetText) }
                coda = [ordered]@{ editedAt = $(if ($edits.ContainsKey('Coda Weapons')) { $edits['Coda Weapons'] } else { 0L })
                    a = (ConvertFrom-PantheonValenceTable -Text $(if ($iB -ge 0) { $codaText.Substring(0, $iB) } else { '' })); b = (ConvertFrom-PantheonValenceTable -Text $(if ($iB -ge 0) { $codaText.Substring($iB) } else { '' })) } }
            if (-not @($kept.tenet.rows).Count -and -not @($kept.coda.a).Count -and -not @($kept.coda.b).Count) { throw 'No element bonus rows (the pages have changed)' }
            if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
            [System.IO.File]::WriteAllText($path, ($kept | ConvertTo-Json -Compress -Depth 5), $script:WikiUtf8)
            [void]$script:WikiFailedAt.Remove('valence')
        } catch { $problem = $_.Exception.Message; $script:WikiFailedAt['valence'] = $NowMs }
    }
    if (-not $kept) { return [ordered]@{ fetchedAt = 0L; tenet = $null; coda = $null; problem = $problem } }
    return [ordered]@{ fetchedAt = [long]$kept.fetchedAt; tenet = $kept.tenet; coda = $kept.coda; problem = $problem }
}

function Get-PantheonWikiFileList {
    # The picture file names the shipped shop table names (wares and rank insignia): the only ones ever asked for.
    param($Settings)
    if ($null -ne $script:WikiFiles) { return $script:WikiFiles }
    $set = New-Object 'System.Collections.Generic.HashSet[string]'
    try {
        $text = [System.IO.File]::ReadAllText((Join-Path $Settings.AppRoot 'data\wiki\shops.json'), $script:WikiUtf8)
        foreach ($m in [regex]::Matches($text, '"file":"((?:[^"\\]|\\.){1,200})"')) {
            $name = [regex]::Unescape($m.Groups[1].Value)
            if ($name -match "^[A-Za-z0-9][A-Za-z0-9_\-.()'&,!+ ]{0,150}\.(png|jpg|jpeg|webp|gif)$" -and $name -notmatch '\.\.') { [void]$set.Add($name) }
        }
    } catch { }
    # (s52) The two currency icons the game's picture list lacks (names.js: Credits, Platinum).
    foreach ($name in 'Credits64.png', 'Platinum64.png') { [void]$set.Add($name) }
    $script:WikiFiles = $set
    return $set
}

function Get-PantheonWikiPicture {
    # The wiki's picture $File (a file name the shop table names), 96 pixels wide: @{ Path; ContentType } of the kept
    # copy, fetched once; $null when the table does not name it or it cannot be had now. -NoFetch: nothing is asked;
    # @{ Due = $true } in place of a picture that would have to be fetched.
    param($Settings, [string]$File, [switch]$NoFetch)
    $files = Get-PantheonWikiFileList -Settings $Settings
    if (-not $File -or -not $files.Contains($File)) { return $null }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = (($sha.ComputeHash($script:WikiUtf8.GetBytes($File)) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 40) } finally { $sha.Dispose() }
    $dir = Join-Path (Join-Path $Settings.DataRoot 'pictures') 'wikishop'
    foreach ($ext in 'png', 'jpg', 'webp', 'gif') {
        $kept = Join-Path $dir ($hash + '.' + $ext)
        if (Test-Path -LiteralPath $kept -PathType Leaf) { return @{ Path = $kept; ContentType = $(if ($ext -eq 'jpg') { 'image/jpeg' } else { 'image/' + $ext }) } }
    }
    $source = Get-PantheonWikiSource
    if ($null -eq $source) { return $null }
    if ($NoFetch) { return @{ Due = $true } }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($script:WikiFailedAt.ContainsKey('pictures') -and (($now - [long]$script:WikiFailedAt['pictures']) -lt $script:WikiPauseMs)) { return $null }
    if ($script:WikiMissing.ContainsKey($File) -and (($now - [long]$script:WikiMissing[$File]) -lt 86400000)) { return $null }
    # At most 40 new pictures a minute.
    while ($script:WikiPictureTimes.Count -and ($now - $script:WikiPictureTimes[0]) -gt 60000) { $script:WikiPictureTimes.RemoveAt(0) }
    if ($script:WikiPictureTimes.Count -ge $script:WikiPicturesPerMinute) { return $null }
    $script:WikiPictureTimes.Add($now)
    $bytes = $null; $problem = ''; $url = ''
    try {
        if ($source) { $url = 'file:' + $File; $bytes = [System.IO.File]::ReadAllBytes((Join-Path $source $File)) }
        else {
            # Step 1: where the picture is (the wiki's own index); step 2: the picture, 96 pixels wide.
            $url = $script:WikiBase + '/api.php?action=query&format=json&prop=imageinfo&iiprop=url&iiurlwidth=96&titles=' + [uri]::EscapeDataString('File:' + $File)
            $info = $script:WikiUtf8.GetString((Invoke-PantheonWikiRequest -Url $url)) | ConvertFrom-Json
            $thumb = ''
            foreach ($p in $info.query.pages.PSObject.Properties) {
                $ii = $(if ($p.Value.PSObject.Properties['imageinfo']) { @($p.Value.imageinfo)[0] } else { $null })
                if ($ii) { $thumb = $(if ($ii.PSObject.Properties['thumburl'] -and $ii.thumburl) { [string]$ii.thumburl } else { [string]$ii.url }) }
            }
            if (-not $thumb) { $script:WikiMissing[$File] = $now; throw 'The wiki has no such picture' }
            if ($thumb -notmatch "^https://wiki\.warframe\.com/images/[A-Za-z0-9_\-.()'%/!,+&]{1,400}(\?[A-Za-z0-9=&]{1,40})?$") { throw 'The picture is not on the wiki itself' }
            Write-PantheonWikiLog -Settings $Settings -Url $url -Ok $true -Bytes 0 -Problem ''
            $url = $thumb
            $bytes = Invoke-PantheonWikiRequest -Url $thumb
        }
        if ($bytes.Length -gt $script:WikiMaxPictureBytes) { throw 'Larger than 1 MB' }
        $kind = Get-PantheonWikiPictureKind -Bytes $bytes
        if (-not $kind) { throw 'Not a picture' }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonWikiLog -Settings $Settings -Url $url -Ok (-not $problem) -Bytes $(if ($bytes) { $bytes.Length } else { 0 }) -Problem $problem
    if ($problem) { if ($problem -notmatch 'no such picture') { $script:WikiFailedAt['pictures'] = $now }; return $null }
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $kept = Join-Path $dir ($hash + '.' + $kind)
    [System.IO.File]::WriteAllBytes($kept + '.part', $bytes)
    Move-PantheonFileOver -From ($kept + '.part') -To $kept
    return @{ Path = $kept; ContentType = $(if ($kind -eq 'jpg') { 'image/jpeg' } else { 'image/' + $kind }) }
}

function Get-PantheonWikiPictureKind {
    # 'png', 'jpg', 'webp' or 'gif' by the file's first bytes; '' for anything else (a web page, an SVG).
    param([byte[]]$Bytes)
    if (-not $Bytes -or $Bytes.Length -lt 12) { return '' }
    if ($Bytes[0] -eq 0x89 -and $Bytes[1] -eq 0x50 -and $Bytes[2] -eq 0x4E -and $Bytes[3] -eq 0x47) { return 'png' }
    if ($Bytes[0] -eq 0xFF -and $Bytes[1] -eq 0xD8 -and $Bytes[2] -eq 0xFF) { return 'jpg' }
    if ($Bytes[0] -eq 0x47 -and $Bytes[1] -eq 0x49 -and $Bytes[2] -eq 0x46 -and $Bytes[3] -eq 0x38) { return 'gif' }
    if ($Bytes[0] -eq 0x52 -and $Bytes[1] -eq 0x49 -and $Bytes[2] -eq 0x46 -and $Bytes[3] -eq 0x46 -and $Bytes[8] -eq 0x57 -and $Bytes[9] -eq 0x45 -and $Bytes[10] -eq 0x42 -and $Bytes[11] -eq 0x50) { return 'webp' }
    return ''
}

Export-ModuleMember -Function Get-PantheonWikiSource, ConvertFrom-PantheonAcrithisReport, Get-PantheonWikiStock, ConvertFrom-PantheonValenceTable, Get-PantheonWikiValence, Get-PantheonWikiFileList, Get-PantheonWikiPicture, Get-PantheonWikiPictureKind
