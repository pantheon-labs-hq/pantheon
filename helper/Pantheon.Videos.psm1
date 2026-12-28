# Pantheon Videos (plan 58, idea 3 of 2026-12-17): the player's YouTube list, kept on this PC.
#
# Keeps:  <config>\videos-key.json: the player's own YouTube Data API key (never sent to the page or written to a log).
#         <config>\videos.json: the channels the player follows (id, name, the player's tags), the player's own tags,
#         and per video the tags given, the tags turned down, "watched" and videos added by a pasted link.
#         <data>\videos\channel-<id>.json: one followed channel's videos as read (title, date, the thumbnail's address
#         on YouTube, a short description), and its checks; <data>\videos\state.json. The hourly read gives the latest 25;
#         "Show older videos" reads the next 50 of its uploads list when the player asks (2026-12-18). The list grows,
#         each video once, to at most 500 a channel; a video not read again for 30 days is let go (YouTube's rule).
#         <data>\videos\icons.json: channel pictures' addresses (YouTube's yt3 picture server) from the Data API, for the
#         followed channels and Bragi's creators, asked again after 7 days and never shown after 30 (YouTube's rule).
#         (2026-12-18, the YouTube-like layout) The same weekly read keeps each channel's @handle, subscriber and video
#         counts and banner picture; each video keeps its length, views and live state (videos.list, below).
# Reads:  only when the player adds a video by its link: YouTube's oEmbed answer for that one video (its title and
#         channel name; https://www.youtube.com/oembed, the address YouTube publishes for embedding sites).
#         A followed channel's latest uploads: the YouTube Data API (v3, https://www.googleapis.com/youtube/v3/) with
#         the player's own key, at most once an hour per channel; nothing is read for channels without a key.
#         Channel pictures: the same service (channels.list, 50 channels a request), once a week.
#         (2026-12-18) Videos' lengths, views and live state: videos.list, 50 videos a request (1 unit), for the videos
#         a read finds that have none yet, and once a day for a channel's latest (their views change).
#         YouTube's channel feeds (/feeds/videos.xml) are never read: robots.txt disallows them for every client and
#         YouTube's terms forbid automated access to such pages (plan 58).
# Sends:  plain GET requests with the client name "Pantheon" and nothing about the player. Every request goes to
#         logs\requests.jsonl.
# Refuses: youtube.com pages (never read: YouTube's terms forbid it), video files (never downloaded; videos play only in
#         YouTube's own embedded player), answers over 2 MB, ids that are not YouTube's shape.
# Tests:  PANTHEON_VIDEOS_SOURCE = a folder: each URL is read from the file Get-PantheonVideosFixtureName names
#         (<name>.status holds an HTTP status). PANTHEON_VIDEOS_AUTO=0: no automatic checks.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:VidUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VidAgent = 'Pantheon (personal Warframe companion; reads YouTube lists for its user)'
$script:VidMaxBytes = 2MB
$script:VidVideoId = '^[A-Za-z0-9_-]{11}\z'   # \z, not $: a trailing newline is not part of an id (BH3-071)
$script:VidChannelId = '^UC[A-Za-z0-9_-]{22}\z'
$script:VidTag = '^[a-z0-9][a-z0-9-]{0,23}\z'
$script:VidMaxChannels = 100
$script:VidIconShape = '^https://yt3\.(ggpht|googleusercontent)\.com/[A-Za-z0-9._~/=+-]{1,300}\z'   # YouTube's channel picture server only
$script:VidIconEveryMs = 7 * 86400000   # channel pictures asked again after a week (kept data is shown at most 30 days)
$script:VidCreatorTags = @('builds', 'guides', 'news', 'farming', 'fun', 'endgame', 'official')   # app/data/creators.json's tags
$script:VidMaxVideos = 2000           # videos the player tagged or added
$script:VidFullProblem = 'Pantheon keeps your tags and added videos for at most 2,000 videos, and that many have tags or were added by a link: take some tags off, or some added videos off the list, to make room'
$script:VidMaxTags = 12
# The one channel followed at first: Digital Extremes' own (youtube.com/user/playwarframe), tagged DE and news. Named as
# app\data\creators.json names it (BH3-070).
$script:VidStarter = @([pscustomobject]@{ id = 'UCBIdHvSAyoud-CNZOVKW2-w'; title = 'Warframe (Digital Extremes)'; tags = @('de', 'news') })
# Checks: each channel at most once an hour (a gentle schedule), spread out, with longer waits after failures.
$script:VidEveryMs = 60 * 60 * 1000
$script:VidGapMs = 20 * 1000          # between two channels in one run
$script:VidKeepDays = 30              # a video no longer in a channel's list is let go after this (YouTube's 30-day rule)
$script:VidMaxPerChannel = 500        # (2026-12-18) the most videos kept for one channel, the latest and the older ones read
$script:VidOlderPage = 50             # videos asked for by one "Show older videos" (1 unit of the key's daily 10,000)
$script:VidApiBase = 'https://www.googleapis.com/youtube/v3/'
$script:VidKeyShape = '^[A-Za-z0-9_-]{20,100}\z'

function Get-PantheonVideosNames {
    # The property names of an object read from JSON (none for $null or an empty {}, where .PSObject.Properties.Name
    # fails under strict mode).
    param($Object)
    if ($null -eq $Object -or $Object -isnot [System.Management.Automation.PSCustomObject]) { return , @() }
    return , @($Object.PSObject.Properties | ForEach-Object { $_.Name })
}

function Get-PantheonVideosNow { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function Get-PantheonVideosDir {
    param($Settings)
    $dir = Join-Path $Settings.DataRoot 'videos'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    return $dir
}

function Read-PantheonVideosJson {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try { return ([IO.File]::ReadAllText($Path, $script:VidUtf8) | ConvertFrom-Json) } catch { return $null }
}

function Save-PantheonVideosJson {
    # Written to a .part file first, then moved over the old one: a crash never leaves half a file.
    param([string]$Path, $Data, [int]$Depth = 8)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $tmp = $Path + '.' + [guid]::NewGuid().ToString('N') + '.part'
    [IO.File]::WriteAllText($tmp, ($Data | ConvertTo-Json -Depth $Depth -Compress), $script:VidUtf8)
    Move-PantheonFileOver -From $tmp -To $Path
}

function Write-PantheonVideosLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    $dir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $line = ([ordered]@{ at = (Get-PantheonVideosNow); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem } | ConvertTo-Json -Compress) + "`n"
    try { [IO.File]::AppendAllText((Join-Path $dir 'requests.jsonl'), $line, $script:VidUtf8) } catch { Write-Verbose 'the request was not noted' }   # a full disk: what was read still counts
}

function Get-PantheonVideosFixtureName {
    # The file a test folder holds for a URL: scheme dropped, every other character but letters, digits, '.', '-'
    # turned into '_'; a name over 80 characters keeps its first 40 and adds 16 hex digits of the URL's SHA-256.
    param([string]$Url)
    $name = ($Url -replace '^https?://', '') -replace '[^A-Za-z0-9.\-]', '_'
    if ($name.Length -gt 80) {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $hex = -join ($sha.ComputeHash($script:VidUtf8.GetBytes($Url)) | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
        $name = $name.Substring(0, 40) + '_' + $hex
    }
    return $name
}

function Invoke-PantheonVideosGet {
    # One GET. Returns { status, text, problem }. With PANTHEON_VIDEOS_SOURCE set, the answer is read from that folder.
    param($Settings, [string]$Url, [string]$LogUrl = '')
    $logged = $(if ($LogUrl) { $LogUrl } else { $Url })
    $source = $env:PANTHEON_VIDEOS_SOURCE
    $result = [pscustomobject]@{ status = 0; text = ''; problem = '' }
    if ($source) {
        $name = Get-PantheonVideosFixtureName -Url $Url
        $file = Join-Path $source $name
        if (Test-Path -LiteralPath ($file + '.status')) {
            $result.status = [int]([IO.File]::ReadAllText($file + '.status').Trim()); $result.problem = 'refused'
            if (Test-Path -LiteralPath $file -PathType Leaf) { $result.text = [IO.File]::ReadAllText($file, $script:VidUtf8) }   # an error answer's body
        }
        elseif (Test-Path -LiteralPath $file -PathType Leaf) { $result.status = 200; $result.text = [IO.File]::ReadAllText($file, $script:VidUtf8) }
        else { $result.status = 404; $result.problem = 'not found' }
        Write-PantheonVideosLog -Settings $Settings -Url ('file:' + $name) -Ok ($result.status -eq 200) -Bytes $result.text.Length -Problem $result.problem
        return $result
    }
    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Method = 'GET'
        $req.UserAgent = $script:VidAgent
        $req.Timeout = 20000
        $req.ReadWriteTimeout = 30000
        $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
        $resp = $req.GetResponse()
        try {
            $result.status = [int]$resp.StatusCode
            $stream = $resp.GetResponseStream()
            $buffer = New-Object IO.MemoryStream
            $chunk = New-Object byte[] 65536
            $whole = [System.Diagnostics.Stopwatch]::StartNew()
            while (($n = $stream.Read($chunk, 0, $chunk.Length)) -gt 0) {
                $buffer.Write($chunk, 0, $n)
                if ($buffer.Length -gt $script:VidMaxBytes) { throw 'The answer was unexpectedly large' }
                if ($whole.ElapsedMilliseconds -gt 180000) { throw 'The answer took too long' }   # a server that sends a little now and then would hold this work for ever
            }
            $result.text = $script:VidUtf8.GetString($buffer.ToArray())
        } finally { $resp.Close() }
    } catch [System.Net.WebException] {
        $r = $_.Exception.Response
        if ($r) {
            try { $result.status = [int]$r.StatusCode } catch { }
            # (BH3-008) The error answer's body says why (a used-up quota, the API not switched on): read it, capped.
            try {
                $es = $r.GetResponseStream(); $eb = New-Object IO.MemoryStream; $ec = New-Object byte[] 16384
                while (($en = $es.Read($ec, 0, $ec.Length)) -gt 0) { $eb.Write($ec, 0, $en); if ($eb.Length -gt 65536) { break } }
                $result.text = $script:VidUtf8.GetString($eb.ToArray())
            } catch { }
            try { $r.Close() } catch { }
        }
        $result.problem = $_.Exception.Message
    } catch { $result.problem = [string]$_.Exception.Message }
    Write-PantheonVideosLog -Settings $Settings -Url $logged -Ok ($result.status -eq 200) -Bytes $result.text.Length -Problem $result.problem
    return $result
}

# ---------------------------------------------------------------------------------------------------------------
# The player's list (config\videos.json)

function Get-PantheonVideosTags {
    # A tag list cleaned: lower case, spaces as '-', the tag shape only, each once, at most 12.
    param($List)
    $out = New-Object System.Collections.ArrayList
    foreach ($t in @($List)) {
        if ($null -eq $t) { continue }
        $id = (([string]$t).Trim().ToLowerInvariant() -replace '\s+', '-')
        if ($id -cmatch $script:VidTag -and -not $out.Contains($id)) { [void]$out.Add($id) }
        if ($out.Count -ge $script:VidMaxTags) { break }
    }
    return , @($out)
}

function Get-PantheonVideosStore {
    # The player's list as kept, cleaned on read. First use: the starter channel, followed.
    param($Settings)
    $path = Join-Path $Settings.ConfigRoot 'videos.json'
    $read = Get-PantheonVideosStoreState -Settings $Settings
    $raw = $read.data
    $store = [ordered]@{ channels = @(); videos = [ordered]@{}; ownTags = @(); creatorsHidden = @(); creatorsOwn = @() }
    if ($read.state -eq 'bad') {
        # (BH3-001) Kept aside once (a copy named for the time it was found), the starter list shown meanwhile; saves are
        # refused until the player starts a fresh list.
        $store.damaged = (Copy-PantheonVideosDamaged -Path $path)
    }
    if (-not $raw) {
        $store.channels = @($script:VidStarter | ForEach-Object { [ordered]@{ id = $_.id; title = $_.title; tags = @($_.tags); addedAt = 0; starter = $true } })
        return $store
    }
    $names = @((Get-PantheonVideosNames $raw))
    if ($names -contains 'channels') {
        $seen = @{}
        $store.channels = @(foreach ($c in @($raw.channels)) {
            if ($null -eq $c -or -not ([string]$c.id -cmatch $script:VidChannelId) -or $seen.ContainsKey([string]$c.id)) { continue }
            $seen[[string]$c.id] = $true
            $cn = @((Get-PantheonVideosNames $c))
            [ordered]@{ id = [string]$c.id; title = $(if ($cn -contains 'title') { ([string]$c.title).Substring(0, [Math]::Min(120, ([string]$c.title).Length)) } else { '' })
                tags = (Get-PantheonVideosTags -List $(if ($cn -contains 'tags') { $c.tags } else { @() })); addedAt = $(if ($cn -contains 'addedAt') { [long]$c.addedAt } else { 0 })
                starter = ($cn -contains 'starter' -and $c.starter -eq $true) }
        }) | Select-Object -First $script:VidMaxChannels
        $store.channels = @($store.channels | Where-Object { $null -ne $_ })   # none followed: an empty list, not one $null
    }
    if ($names -contains 'videos' -and $raw.videos) {
        foreach ($p in $raw.videos.PSObject.Properties) {
            if (-not ($p.Name -cmatch $script:VidVideoId)) { continue }
            $v = $p.Value; $vn = @((Get-PantheonVideosNames $v))
            $entry = [ordered]@{ tags = (Get-PantheonVideosTags -List $(if ($vn -contains 'tags') { $v.tags } else { @() }))
                declined = (Get-PantheonVideosTags -List $(if ($vn -contains 'declined') { $v.declined } else { @() }))
                watched = ($vn -contains 'watched' -and $v.watched -eq $true); watchedAt = $(if ($vn -contains 'watchedAt') { [long]$v.watchedAt } else { [long]0 }) }
            if ($vn -contains 'added' -and $v.added) {
                $a = $v.added; $an = @((Get-PantheonVideosNames $a))
                $entry.added = [ordered]@{ title = [string]$(if ($an -contains 'title') { $a.title }); author = [string]$(if ($an -contains 'author') { $a.author })
                    channelId = $(if ($an -contains 'channelId' -and [string]$a.channelId -cmatch $script:VidChannelId) { [string]$a.channelId } else { '' })
                    addedAt = $(if ($an -contains 'addedAt') { [long]$a.addedAt } else { 0 }) }
            }
            $store.videos[$p.Name] = $entry
            if ($store.videos.Count -ge $script:VidMaxVideos) { break }
        }
    }
    if ($names -contains 'creatorsHidden') { $store.creatorsHidden = @(@($raw.creatorsHidden) | Where-Object { [string]$_ -cmatch $script:VidChannelId } | ForEach-Object { [string]$_ } | Select-Object -Unique -First $script:VidMaxChannels) }
    if ($names -contains 'creatorsOwn') {
        $seen = @{}
        $store.creatorsOwn = @(foreach ($c in @($raw.creatorsOwn)) {
            if ($null -eq $c -or -not ([string]$c.id -cmatch $script:VidChannelId) -or $seen.ContainsKey([string]$c.id)) { continue }
            $seen[[string]$c.id] = $true
            $cn = @((Get-PantheonVideosNames $c))
            [ordered]@{ id = [string]$c.id; name = (Get-PantheonVideosShort -Text $(if ($cn -contains 'name') { [string]$c.name } else { '' }) -Max 80)
                about = (Get-PantheonVideosShort -Text $(if ($cn -contains 'about') { [string]$c.about } else { '' }) -Max 200)
                tags = @(@($(if ($cn -contains 'tags') { $c.tags } else { @() })) | Where-Object { $script:VidCreatorTags -ccontains [string]$_ } | ForEach-Object { [string]$_ } | Select-Object -Unique) }
            if ($seen.Count -ge $script:VidMaxChannels) { break }
        })
    }
    if ($names -contains 'ownTags') { $own = New-Object System.Collections.ArrayList; foreach ($t in @($raw.ownTags)) { foreach ($x in (Get-PantheonVideosTags -List @($t))) { if (-not $own.Contains($x)) { [void]$own.Add($x) } }; if ($own.Count -ge 40) { break } }; $store.ownTags = @($own) }
    return $store
}

function Copy-PantheonVideosDamaged {
    # A copy of an unreadable list file beside it (videos.json.bad-<yyyyMMdd-HHmmss>), made once per damaged content.
    # Returns the copy's file name.
    param([string]$Path)
    $dir = Split-Path -Parent $Path
    $bytes = [IO.File]::ReadAllBytes($Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)) } finally { $sha.Dispose() }
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter 'videos.json.bad-*' -File -ErrorAction SilentlyContinue)) {
        $s2 = [System.Security.Cryptography.SHA256]::Create()
        try { if ([BitConverter]::ToString($s2.ComputeHash([IO.File]::ReadAllBytes($f.FullName))) -eq $hash) { return $f.Name } } finally { $s2.Dispose() }
    }
    $name = 'videos.json.bad-' + [DateTime]::Now.ToString('yyyyMMdd-HHmmss')
    $n = 1; while (Test-Path -LiteralPath (Join-Path $dir $name)) { $n++; $name = 'videos.json.bad-' + [DateTime]::Now.ToString('yyyyMMdd-HHmmss') + '-' + $n }
    [IO.File]::WriteAllBytes((Join-Path $dir $name), $bytes)
    return $name
}

function Reset-PantheonVideosStore {
    # (BH3-001) The player's choice after a damaged list: keep the damaged file aside (copied already) and start a
    # fresh list (Digital Extremes' channel followed). Nothing happens when the list is readable.
    param($Settings)
    $path = Join-Path $Settings.ConfigRoot 'videos.json'
    if ((Get-PantheonVideosStoreState -Settings $Settings).state -ne 'bad') { return [ordered]@{ ok = $false; problem = 'Your video list is fine: nothing to start again' } }
    $kept = Copy-PantheonVideosDamaged -Path $path
    Remove-Item -LiteralPath $path -Force
    $store = Get-PantheonVideosStore -Settings $Settings
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; kept = $kept }
}

function Get-PantheonVideosStoreState {
    # (BH3-001) Whether the player's list file is missing, readable, or there but unreadable (cut short, a disk error,
    # edited by hand): @{ state = 'missing' | 'ok' | 'bad'; data }. An unreadable file must never be taken for a first run.
    param($Settings)
    $path = Join-Path $Settings.ConfigRoot 'videos.json'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return @{ state = 'missing'; data = $null } }
    $data = $null
    try { $text = [IO.File]::ReadAllText($path, $script:VidUtf8); if ($text.Trim()) { $data = $text | ConvertFrom-Json } } catch { $data = $null }
    if ($data -isnot [System.Management.Automation.PSCustomObject]) { return @{ state = 'bad'; data = $null } }
    return @{ state = 'ok'; data = $data }
}

function Save-PantheonVideosStore {
    # (BH3-001) Refuses to write over a list file that is there but unreadable: the player first chooses to start a
    # fresh list (Reset-PantheonVideosStore), and the damaged file is kept beside it.
    param($Settings, $Store)
    if ((Get-PantheonVideosStoreState -Settings $Settings).state -eq 'bad') { throw 'PANTHEON-VIDEOS-DAMAGED: Your video list file could not be read, so nothing was saved over it. Start a fresh list on Bragi to go on (the damaged file is kept).' }
    Save-PantheonVideosJson -Path (Join-Path $Settings.ConfigRoot 'videos.json') -Data $Store -Depth 8
}

function Get-PantheonVideosEntry {
    # The player's record for one video, made when missing.
    param($Store, [string]$Id)
    if (-not $Store.videos.Contains($Id)) { $Store.videos[$Id] = [ordered]@{ tags = @(); declined = @(); watched = $false; watchedAt = [long]0 } }
    return $Store.videos[$Id]
}

function Test-PantheonVideosEntryEmpty {
    param($Entry)
    return (-not @($Entry.tags).Count -and -not @($Entry.declined).Count -and -not $Entry.watched -and -not ($Entry.Contains('added') -and $Entry.added))
}

function Set-PantheonVideosTags {
    # The player's tags on a channel or on one video (kind 'channel' | 'video'); tags not in the starting list become
    # the player's own. Declined: tags the player turned down for a video (its suggestions leave them out).
    param($Settings, [string]$Kind, [string]$Id, $Tags, $Declined = $null)
    $store = Get-PantheonVideosStore -Settings $Settings
    $clean = Get-PantheonVideosTags -List $Tags
    if ($Kind -eq 'channel') {
        $c = @($store.channels | Where-Object { $_.id -ceq $Id })[0]
        if (-not $c) { return [ordered]@{ ok = $false; problem = 'That channel is not followed' } }
        $c.tags = $clean
    } elseif ($Kind -eq 'video') {
        if (-not ($Id -cmatch $script:VidVideoId)) { return [ordered]@{ ok = $false; problem = 'That is not a video id' } }
        if (-not $store.videos.Contains($Id) -and -not (Limit-PantheonVideosRecords -Settings $Settings -Store $store)) { return [ordered]@{ ok = $false; problem = $script:VidFullProblem } }
        $e = Get-PantheonVideosEntry -Store $store -Id $Id
        $e.tags = $clean
        if ($null -ne $Declined) { $e.declined = Get-PantheonVideosTags -List $Declined }
        if (Test-PantheonVideosEntryEmpty -Entry $e) { $store.videos.Remove($Id) }
    } else { return [ordered]@{ ok = $false; problem = 'kind is channel or video' } }
    $starting = @('builds', 'guides', 'news', 'community', 'suggestions', 'de')
    $own = New-Object System.Collections.ArrayList
    foreach ($t in @($store.ownTags)) { [void]$own.Add($t) }
    foreach ($t in $clean) { if ($starting -notcontains $t -and -not $own.Contains($t) -and $own.Count -lt 40) { [void]$own.Add($t) } }
    $store.ownTags = @($own)
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; tags = $clean }
}

function Limit-PantheonVideosRecords {
    # (BH3-013) Makes room for a new record when the player's records reach the most kept (2,000): records that only
    # say "watched" (no tags of the player's, not added by a link) for a video in no followed channel's list go first,
    # the longest watched first, down to 100 under the limit. Returns whether there is room now.
    param($Settings, $Store)
    if ($Store.videos.Count -lt $script:VidMaxVideos) { return $true }
    $listed = @{}
    foreach ($c in @($Store.channels)) { foreach ($e in @((Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id).entries)) { $listed[[string]$e.id] = $true } }
    $drop = @(@($Store.videos.Keys) | Where-Object {
            $v = $Store.videos[$_]
            -not $listed.ContainsKey($_) -and -not @($v.tags).Count -and -not ($v.Contains('added') -and $v.added)
        } | Sort-Object { [long]$Store.videos[$_].watchedAt })
    $need = $Store.videos.Count - ($script:VidMaxVideos - 100)
    foreach ($id in @($drop | Select-Object -First $need)) { $Store.videos.Remove($id) }
    return ($Store.videos.Count -lt $script:VidMaxVideos)
}
function Set-PantheonVideosWatched {
    # Marks a video watched or not. Returns { ok; problem }.
    param($Settings, [string]$Id, [bool]$Watched, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    if (-not ($Id -cmatch $script:VidVideoId)) { return [ordered]@{ ok = $false; problem = 'That is not a video id' } }
    $store = Get-PantheonVideosStore -Settings $Settings
    if ($Watched -and -not $store.videos.Contains($Id) -and -not (Limit-PantheonVideosRecords -Settings $Settings -Store $store)) { return [ordered]@{ ok = $false; problem = $script:VidFullProblem } }
    $e = Get-PantheonVideosEntry -Store $store -Id $Id
    $e.watched = $Watched
    $e.watchedAt = $(if ($Watched) { $NowMs } else { [long]0 })
    if (Test-PantheonVideosEntryEmpty -Entry $e) { $store.videos.Remove($Id) }
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; problem = '' }
}

function ConvertFrom-PantheonVideosLink {
    # A pasted link or id: @{ kind = 'video' | 'channel' | 'handle' | 'user' | 'custom'; id / name } or $null. Only
    # youtube.com, youtu.be and youtube-nocookie.com links (the same rules as the page's engine/videos.js).
    param([string]$Text)
    $s = ([string]$Text).Trim()
    if (-not $s) { return $null }
    if ($s -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $s } }
    if ($s -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $s; bare = $true } }   # a bare id: a video only where a video is asked for
    if ($s -match '^@([A-Za-z0-9._-]{3,30})\z') { return @{ kind = 'handle'; name = $Matches[1] } }
    if ($s -notmatch '^[a-z]+://') { $s = 'https://' + $s }
    $u = $null
    if (-not [Uri]::TryCreate($s, [UriKind]::Absolute, [ref]$u)) { return $null }
    $host_ = $u.Host.ToLowerInvariant() -replace '^(www|m|music)\.', ''
    $parts = @($u.AbsolutePath.Split('/') | Where-Object { $_ })
    $query = @{}
    foreach ($pair in $u.Query.TrimStart('?').Split('&')) { $kv = $pair.Split('=', 2); if ($kv.Count -eq 2) { $query[$kv[0]] = [Uri]::UnescapeDataString($kv[1]) } }
    if ($host_ -eq 'youtu.be') { if ($parts.Count -and $parts[0] -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $parts[0] } }; return $null }
    if ($host_ -ne 'youtube.com' -and $host_ -ne 'youtube-nocookie.com') { return $null }
    if ($parts.Count -ge 1 -and $parts[0] -eq 'watch' -and $query.ContainsKey('v') -and $query['v'] -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $query['v'] } }
    if ($parts.Count -ge 2 -and @('shorts', 'live', 'embed', 'v') -contains $parts[0] -and $parts[1] -ne 'videoseries' -and $parts[1] -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $parts[1] } }
    # (BH3-069) A channel's uploads playlist (UU...) is that channel (UC...).
    if ($parts.Count -ge 1 -and @('playlist', 'embed') -contains $parts[0] -and $query.ContainsKey('list') -and $query['list'] -cmatch '^UU[A-Za-z0-9_-]{22}\z') { return @{ kind = 'channel'; id = ('UC' + $query['list'].Substring(2)) } }
    if ($parts.Count -ge 1 -and $parts[0] -eq 'feeds' -and $query.ContainsKey('channel_id') -and $query['channel_id'] -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $query['channel_id'] } }
    if ($parts.Count -ge 2 -and $parts[0] -eq 'channel' -and $parts[1] -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $parts[1] } }
    if ($parts.Count -ge 1) { $first = [Uri]::UnescapeDataString($parts[0]); if ($first -match '^@([A-Za-z0-9._-]{3,30})\z') { return @{ kind = 'handle'; name = $Matches[1] } } }
    if ($parts.Count -ge 2 -and $parts[0] -eq 'user' -and $parts[1] -match '^[A-Za-z0-9._-]{1,60}\z') { return @{ kind = 'user'; name = $parts[1] } }
    if ($parts.Count -ge 2 -and $parts[0] -eq 'c') { return @{ kind = 'custom'; name = [Uri]::UnescapeDataString($parts[1]) } }
    return $null
}

function Add-PantheonVideosVideo {
    # A video added by its link: its title and channel name from YouTube's oEmbed answer (one request, when the player
    # adds it). Kept with the player's tags; a video already in a followed channel's list is just tagged.
    param($Settings, [string]$Id, $Tags = @(), [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    if (-not ($Id -cmatch $script:VidVideoId)) { return [ordered]@{ ok = $false; problem = 'That is not a YouTube video link' } }
    $store = Get-PantheonVideosStore -Settings $Settings
    # (BH3-068) A video already added is not asked about again; one already in a followed channel's list is only tagged.
    if ($store.videos.Contains($Id) -and $store.videos[$Id].Contains('added') -and $store.videos[$Id].added) { return [ordered]@{ ok = $false; problem = 'That video is already on your list' } }
    foreach ($c in @($store.channels)) {
        if (@((Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id).entries | Where-Object { [string]$_.id -ceq $Id }).Count) {
            if (@($Tags).Count) {
                $have = @(); if ($store.videos.Contains($Id)) { $have = @($store.videos[$Id].tags) }
                [void](Set-PantheonVideosTags -Settings $Settings -Kind 'video' -Id $Id -Tags (@($have) + @($Tags)))
            }
            return [ordered]@{ ok = $true; id = $Id; listed = $true; channelId = $c.id }
        }
    }
    if (-not $store.videos.Contains($Id) -and -not (Limit-PantheonVideosRecords -Settings $Settings -Store $store)) { return [ordered]@{ ok = $false; problem = $script:VidFullProblem } }
    $watch = 'https://www.youtube.com/watch?v=' + $Id
    $answer = Invoke-PantheonVideosGet -Settings $Settings -Url ('https://www.youtube.com/oembed?format=json&url=' + [Uri]::EscapeDataString($watch))
    if ($answer.status -eq 401 -or $answer.status -eq 403) { return [ordered]@{ ok = $false; problem = 'YouTube says this video cannot be shown outside YouTube (its owner turned that off, or it is private)' } }
    if ($answer.status -eq 404 -or $answer.status -eq 400) { return [ordered]@{ ok = $false; problem = 'YouTube has no public video with that link' } }
    if ($answer.status -ne 200) { return [ordered]@{ ok = $false; problem = 'YouTube did not answer (' + $(if ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status }) + '). Try again later.' } }
    $o = $null
    try { $o = $answer.text | ConvertFrom-Json } catch { $o = $null }
    if (-not $o -or -not ((Get-PantheonVideosNames $o) -contains 'title')) { return [ordered]@{ ok = $false; problem = 'YouTube''s answer was not understood' } }
    $e = Get-PantheonVideosEntry -Store $store -Id $Id
    $title = [string]$o.title; $author = $(if ((Get-PantheonVideosNames $o) -contains 'author_name') { [string]$o.author_name } else { '' })
    $e.added = [ordered]@{ title = $title.Substring(0, [Math]::Min(300, $title.Length)); author = $author.Substring(0, [Math]::Min(120, $author.Length)); channelId = ''; addedAt = $NowMs }
    $e.tags = Get-PantheonVideosTags -List (@($e.tags) + @($Tags))
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; id = $Id; title = $e.added.title; author = $e.added.author }
}

function Remove-PantheonVideosVideo {
    # A video added by its link taken off the list (its tags go with it).
    param($Settings, [string]$Id)
    $store = Get-PantheonVideosStore -Settings $Settings
    if (-not $store.videos.Contains($Id)) { return $false }
    $store.videos.Remove($Id)
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return $true
}

# ---------------------------------------------------------------------------------------------------------------
# A followed channel's latest videos

function ConvertFrom-PantheonVideosIso {
    param([string]$Text)
    $d = [DateTimeOffset]::MinValue
    if ([DateTimeOffset]::TryParse($Text, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$d)) { return $d.ToUnixTimeMilliseconds() }
    return [long]0
}

function Get-PantheonVideosShort {
    # A description cut to its first 400 (or -Max) characters, on one line.
    param([string]$Text, [int]$Max = 400)
    $t = ([regex]::Replace([string]$Text, '\s+', ' ')).Trim()
    if ($t.Length -gt $Max) { $t = $t.Substring(0, $Max).TrimEnd() + '...' }
    return $t
}

# ---------------------------------------------------------------------------------------------------------------
# The player's own YouTube Data API key (config\videos-key.json). Never sent to the page, never written to a log.

function Get-PantheonVideosKey {
    param($Settings)
    $k = Read-PantheonVideosJson -Path (Join-Path $Settings.ConfigRoot 'videos-key.json')
    if ($k -and (Get-PantheonVideosNames $k) -contains 'key' -and [string]$k.key -cmatch $script:VidKeyShape) { return [string]$k.key }
    return ''
}

function Set-PantheonVideosKey {
    # The player's key kept (its shape checked), or taken away with an empty one. Following channels needs it.
    param($Settings, [string]$Key)
    $path = Join-Path $Settings.ConfigRoot 'videos-key.json'
    $Key = ([string]$Key).Trim()
    if (-not $Key) { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }; return [ordered]@{ ok = $true; keySet = $false } }
    if ($Key -cnotmatch $script:VidKeyShape) { return [ordered]@{ ok = $false; problem = 'That does not look like a YouTube Data API key (letters, digits, - and _, usually starting with AIza)' } }
    Save-PantheonVideosJson -Path $path -Data ([ordered]@{ key = $Key })
    # Channels that waited after a refused key are read again at once.
    $dir = Get-PantheonVideosDir -Settings $Settings
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter 'channel-*.json' -ErrorAction SilentlyContinue)) {
        $k = Read-PantheonVideosJson -Path $f.FullName
        if ($k -and (Get-PantheonVideosNames $k) -contains 'failures' -and [int]$k.failures -gt 0) { $k.failures = 0; $k.backoffUntil = 0; $k.problem = ''; Save-PantheonVideosJson -Path $f.FullName -Data $k -Depth 6 }
    }
    return [ordered]@{ ok = $true; keySet = $true }
}

function Invoke-PantheonVideosApi {
    # One request to the YouTube Data API (v3) with the player's key: @{ status; data; problem }. The key is left out
    # of the request log. Problems are said plainly (a refused key, the day's allowance used up).
    param($Settings, [string]$Key, [string]$Call, [hashtable]$Query)
    $q = (@($Query.Keys | Sort-Object | ForEach-Object { $_ + '=' + [Uri]::EscapeDataString([string]$Query[$_]) }) -join '&')
    $url = $script:VidApiBase + $Call + '?' + $q + '&key=' + [Uri]::EscapeDataString($Key)
    $answer = Invoke-PantheonVideosGet -Settings $Settings -Url $url -LogUrl ($script:VidApiBase + $Call + '?' + $q + '&key=(your key)')
    $data = $null
    if ($answer.text) { try { $data = $answer.text | ConvertFrom-Json } catch { $data = $null } }
    $problem = ''
    if ($answer.status -ne 200) {
        # (BH3-008) The reason from the error body: the classic errors[].reason and the newer details[].reason.
        $reason = ''
        $parts = @()
        foreach ($f in 'errors', 'details') { try { $parts += @(@($data.error.$f) | ForEach-Object { [string]$_.reason }) } catch { } }
        $reason = $parts -join ' '
        $problem = switch -Regex ($reason) {
            'quotaExceeded|dailyLimitExceeded|RATE_LIMIT_EXCEEDED|rateLimitExceeded' { 'Your key''s daily allowance at YouTube is used up; Pantheon tries again tomorrow'; break }
            'accessNotConfigured|SERVICE_DISABLED' { 'YouTube refused the key because the YouTube Data API v3 is not switched on for it: switch it on in Google Cloud (see "Your YouTube key")'; break }
            'keyInvalid|API_KEY_INVALID|keyExpired|API_KEY_EXPIRED' { 'YouTube refused the key: check it in "Your YouTube key"'; break }
            'ipRefererBlocked|API_KEY_.*_BLOCKED|forbidden' { 'YouTube refused the key because of its restrictions: in Google Cloud, allow it for the YouTube Data API v3 with no website or app limit'; break }
            'badRequest' { 'YouTube refused the key: check it in "Your YouTube key"'; break }
            default { if ($answer.status -eq 400 -or $answer.status -eq 403) { 'YouTube refused the key: check it in "Your YouTube key"' } elseif ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status } }
        }
    } elseif (-not $data) { $problem = 'YouTube''s answer was not understood' }
    return [pscustomobject]@{ status = $answer.status; data = $data; problem = $problem; reason = $(if ($problem -match 'allowance') { 'quota' } elseif ($problem -match 'key') { 'key' } else { '' }) }
}

function ConvertFrom-PantheonVideosApiChannel {
    # A channels.list answer: @{ id; title; uploads (the list of its uploads) } or $null when it holds no channel.
    param($Data)
    $item = $null
    try { $item = @($Data.items)[0] } catch { $item = $null }
    if (-not $item -or -not ([string]$item.id -cmatch $script:VidChannelId)) { return $null }
    $uploads = ''
    try { $uploads = [string]$item.contentDetails.relatedPlaylists.uploads } catch { $uploads = '' }
    if ($uploads -cnotmatch '^[A-Za-z0-9_-]{10,64}$') { $uploads = 'UU' + ([string]$item.id).Substring(2) }
    $title = ''
    try { $title = [string]$item.snippet.title } catch { $title = '' }
    return [ordered]@{ id = [string]$item.id; title = $title.Substring(0, [Math]::Min(120, $title.Length)); uploads = $uploads }
}

function ConvertFrom-PantheonVideosApiItems {
    # A playlistItems.list answer (a channel's uploads, newest first): @({ id; title; publishedAt; thumb; description }),
    # or $null when it is not that shape. Private and deleted videos are left out; only YouTube's own picture addresses.
    param($Data)
    if (-not $Data -or -not ((Get-PantheonVideosNames $Data) -contains 'items')) { return $null }
    return , @(foreach ($it in @($Data.items)) {
        if ($null -eq $it) { continue }
        $sn = $it.snippet
        if (-not $sn) { continue }
        $vid = ''
        try { $vid = [string]$sn.resourceId.videoId } catch { $vid = '' }
        if (-not $vid) { try { $vid = [string]$it.contentDetails.videoId } catch { $vid = '' } }
        if ($vid -cnotmatch $script:VidVideoId) { continue }
        $title = [string]$sn.title
        if ($title -eq 'Private video' -or $title -eq 'Deleted video') { continue }
        $thumb = ''
        foreach ($size in 'medium', 'high', 'default') { try { $u = [string]$sn.thumbnails.$size.url; if ($u -match '^https://i\d?\.ytimg\.com/') { $thumb = $u; break } } catch { } }
        $when = ''
        try { $when = [string]$it.contentDetails.videoPublishedAt } catch { $when = '' }
        if (-not $when) { $when = [string]$sn.publishedAt }
        [ordered]@{ id = $vid; title = $title.Substring(0, [Math]::Min(300, $title.Length)); publishedAt = (ConvertFrom-PantheonVideosIso -Text $when); thumb = $thumb
            description = (Get-PantheonVideosShort -Text ([string]$sn.description)) }
    })
}

function Get-PantheonVideosChannelFile { param($Settings, [string]$Id) return (Join-Path (Get-PantheonVideosDir -Settings $Settings) ('channel-' + $Id + '.json')) }

function Get-PantheonVideosChannelKept {
    # A followed channel's last reading and its checks.
    param($Settings, [string]$Id)
    $k = Read-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id)
    # olderToken: where the next "Show older videos" starts in the uploads list (YouTube's page token); olderDone: the
    # list's end was reached (nothing older on YouTube).
    $kept = [ordered]@{ id = $Id; title = ''; uploads = ''; checkedAt = [long]0; okAt = [long]0; problem = ''; failures = 0; backoffUntil = [long]0; olderToken = ''; olderDone = $false; detailsAt = [long]0; entries = @() }
    if ($k) { foreach ($p in $k.PSObject.Properties) { if ($kept.Contains($p.Name)) { $kept[$p.Name] = $p.Value } } }
    $kept.entries = @($kept.entries | Where-Object { $null -ne $_ })
    return $kept
}

function Update-PantheonVideosChannel {
    # Reads one followed channel's latest uploads through the Data API (2 units of the key's daily 10,000 the first
    # time, 1 after) and keeps them. Videos no longer in its list are kept until 30 days after they were last read,
    # then let go. Failures wait 1 hour, then 6, then 24 (a used-up allowance: 24). Returns { id; ok; new; problem }.
    param($Settings, [string]$Id, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $key = Get-PantheonVideosKey -Settings $Settings
    $result = [ordered]@{ id = $Id; ok = $false; new = 0; problem = '' }
    if (-not $key) { $result.problem = 'No YouTube key yet'; return $result }
    $kept = Get-PantheonVideosChannelKept -Settings $Settings -Id $Id
    $kept.checkedAt = $NowMs
    $bad = ''; $reason = ''; $items = $null
    if (-not $kept.uploads) {
        $ch = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'channels' -Query @{ part = 'snippet,contentDetails'; id = $Id }
        if ($ch.problem) { $bad = $ch.problem; $reason = $ch.reason }
        else {
            $info = ConvertFrom-PantheonVideosApiChannel -Data $ch.data
            if (-not $info) { $bad = 'YouTube has no channel with this id' } else { $kept.uploads = $info.uploads; $kept.title = $info.title }
        }
    }
    if (-not $bad) {
        $pl = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'playlistItems' -Query @{ part = 'snippet,contentDetails'; playlistId = [string]$kept.uploads; maxResults = '25' }
        if ($pl.status -eq 404) { $bad = 'YouTube has no videos list for this channel'; $kept.uploads = '' }
        elseif ($pl.problem) { $bad = $pl.problem; $reason = $pl.reason }
        else { $items = ConvertFrom-PantheonVideosApiItems -Data $pl.data; if ($null -eq $items) { $bad = 'YouTube''s answer was not a list of videos' } }
    }
    $firstNext = $(if (-not $bad) { Get-PantheonVideosNextToken -Data $pl.data } else { '' })
    $result.problem = $bad
    if ($bad) {
        $kept.failures = [int]$kept.failures + 1
        $wait = $(switch ([int]$kept.failures) { 1 { 3600000 } 2 { 6 * 3600000 } default { 24 * 3600000 } })
        if ($reason -eq 'quota') { $wait = 24 * 3600000 }
        $kept.backoffUntil = $NowMs + $wait
        $kept.problem = $bad
    } else {
        $result.ok = $true
        $before = @{}; foreach ($e in @($kept.entries)) { $before[[string]$e.id] = $e }
        $list = New-Object System.Collections.ArrayList
        foreach ($e in @($items)) {
            if (-not $before.ContainsKey($e.id)) { $result.new++ }
            $e.seenAt = $NowMs
            [void]$list.Add($e)
        }
        $now = @{}; foreach ($e in $list) { $now[$e.id] = $true }
        $dropped = $false
        foreach ($e in @($kept.entries)) {
            $seen = $(if ((Get-PantheonVideosNames $e) -contains 'seenAt') { [long]$e.seenAt } else { 0 })
            if ($now.ContainsKey([string]$e.id)) { continue }
            if ($NowMs - $seen -lt $script:VidKeepDays * 86400000) { [void]$list.Add($e); $now[[string]$e.id] = $true } else { $dropped = $true }
        }
        # (2026-12-18) Lengths, views and live state: for the videos read that have none yet, and once a day for all
        # of them (views change). Never fatal: without them the page shows the video without its length.
        $refresh = ($NowMs - [long]$kept.detailsAt -ge 86400000)
        $det = Add-PantheonVideosDetails -Settings $Settings -Key $key -Entries $items -Before $before -NowMs $NowMs -Refresh $refresh
        if ($refresh -and $det.asked -and -not $det.problem) { $kept.detailsAt = $NowMs }
        $kept.entries = @($list | Select-Object -First $script:VidMaxPerChannel)
        # (2026-12-18) Where "Show older videos" goes on: after the first page while no older page was read, and again
        # from there when older videos were let go (they are read afresh). No next page: the channel has no more.
        # A channel that had no more than its first page and has uploaded since gets its older page back too.
        if ($dropped -or (-not [string]$kept.olderToken -and (-not $kept.olderDone -or ($firstNext -and @($kept.entries).Count -le @($items).Count)))) { $kept.olderToken = $firstNext; $kept.olderDone = (-not $firstNext) }
        $kept.failures = 0; $kept.backoffUntil = 0; $kept.problem = ''; $kept.okAt = $NowMs
    }
    Save-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id) -Data $kept -Depth 6
    return $result
}

function ConvertFrom-PantheonVideosDuration {
    # (2026-12-18) A length as YouTube gives it (ISO 8601: PT1H2M3S, P1DT2H, P0D): seconds, or -1 when not that shape.
    param([string]$Text)
    if ($Text -cnotmatch '^P(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,6})M)?(?:(\d{1,7})S)?)?\z' -or $Text -ceq 'P' -or $Text -ceq 'PT') { return -1 }
    $s = [long]0
    foreach ($p in @(@(1, 86400), @(2, 3600), @(3, 60), @(4, 1))) { $g = $Matches[$p[0]]; if ($g) { $s += [long]$g * $p[1] } }
    return $s
}

function ConvertFrom-PantheonVideosApiDetails {
    # (2026-12-18) A videos.list answer: @{ <video id> = @{ seconds (-1 unknown); views (-1 hidden or unknown); live
    # ('live' now, 'upcoming' stream, 'premiere' upcoming, 'stream' a past stream, '' a plain video); startsAt (ms, a
    # scheduled start, else 0) } }. Ids not YouTube's shape are left out.
    param($Data)
    $out = @{}
    if (-not $Data -or -not ((Get-PantheonVideosNames $Data) -contains 'items')) { return $out }
    foreach ($it in @($Data.items)) {
        $id = ''; try { $id = [string]$it.id } catch { $id = '' }
        if ($id -cnotmatch $script:VidVideoId) { continue }
        $sec = [long]-1; try { $sec = [long](ConvertFrom-PantheonVideosDuration -Text ([string]$it.contentDetails.duration)) } catch { $sec = -1 }
        $views = [long]-1; try { $vc = [string]$it.statistics.viewCount; if ($vc -cmatch '^\d{1,15}\z') { $views = [long]$vc } } catch { $views = -1 }
        $state = ''; try { $state = [string]$it.snippet.liveBroadcastContent } catch { $state = '' }
        $ended = $false; try { $ended = [bool]([string]$it.liveStreamingDetails.actualEndTime) } catch { $ended = $false }
        $starts = [long]0; try { $starts = ConvertFrom-PantheonVideosIso -Text ([string]$it.liveStreamingDetails.scheduledStartTime) } catch { $starts = 0 }
        if (-not $starts -or $starts -lt 0) { $starts = [long]0 }
        $live = $(if ($state -eq 'live') { 'live' } elseif ($state -eq 'upcoming') { $(if ($sec -gt 0) { 'premiere' } else { 'upcoming' }) } elseif ($ended) { 'stream' } else { '' })
        $out[$id] = @{ seconds = $sec; views = $views; live = $live; startsAt = $starts }
    }
    return $out
}

function Set-PantheonVideosField {
    # A field set on a video entry, whether it was just read (a dictionary) or kept (read from JSON).
    param($Entry, [string]$Name, $Value)
    if ($Entry -is [System.Collections.IDictionary]) { $Entry[$Name] = $Value } else { $Entry | Add-Member -NotePropertyName $Name -NotePropertyValue $Value -Force }
}

function Add-PantheonVideosDetails {
    # (2026-12-18) Gives videos just read their length, views and live state: those a video had already (in -Before,
    # by id) are carried over; the ones still without (or, with -Refresh, all of them, at most 50) are asked of
    # videos.list in one request (1 unit). Returns @{ asked; problem }; a problem changes nothing.
    param($Settings, [string]$Key, $Entries, $Before, [long]$NowMs, [bool]$Refresh = $false)
    $r = @{ asked = 0; problem = '' }
    $list = @(@($Entries) | Where-Object { $null -ne $_ })
    foreach ($e in $list) {
        $has = $(if ($e -is [System.Collections.IDictionary]) { $e.Contains('detailsAt') } else { (Get-PantheonVideosNames $e) -contains 'detailsAt' })
        if ($has -or -not $Before -or -not $Before.ContainsKey([string]$e.id)) { continue }
        $old = $Before[[string]$e.id]
        if ((Get-PantheonVideosNames $old) -notcontains 'detailsAt' -and -not ($old -is [System.Collections.IDictionary] -and $old.Contains('detailsAt'))) { continue }
        foreach ($n in 'seconds', 'views', 'live', 'startsAt', 'detailsAt') { Set-PantheonVideosField -Entry $e -Name $n -Value $old.$n }
    }
    $want = @($list | Where-Object { $Refresh -or -not $(if ($_ -is [System.Collections.IDictionary]) { $_.Contains('detailsAt') } else { (Get-PantheonVideosNames $_) -contains 'detailsAt' }) } | Select-Object -First 50)
    if (-not $want.Count -or -not $Key) { return $r }
    $ans = Invoke-PantheonVideosApi -Settings $Settings -Key $Key -Call 'videos' -Query @{ part = 'contentDetails,liveStreamingDetails,snippet,statistics'; id = (@($want | ForEach-Object { [string]$_.id }) -join ','); maxResults = '50' }
    $r.asked = $want.Count
    if ($ans.problem) { $r.problem = $ans.problem; return $r }
    $found = ConvertFrom-PantheonVideosApiDetails -Data $ans.data
    foreach ($e in $want) {
        # A video asked for that YouTube does not give back is private or removed now: 'gone', left out of the list
        # (it cannot play, and its thumbnail answers 404). The daily refresh asks again, so one made public comes back.
        $d = $(if ($found.ContainsKey([string]$e.id)) { $found[[string]$e.id] } else { @{ seconds = [long]-1; views = [long]-1; live = 'gone'; startsAt = [long]0 } })
        foreach ($n in 'seconds', 'views', 'live', 'startsAt') { Set-PantheonVideosField -Entry $e -Name $n -Value $d[$n] }
        Set-PantheonVideosField -Entry $e -Name 'detailsAt' -Value $NowMs
    }
    return $r
}

function Get-PantheonVideosNextToken {
    # The next page's token in a playlistItems answer ('' when none or not YouTube's token shape).
    param($Data)
    $t = ''
    try { if ($Data -and (Get-PantheonVideosNames $Data) -contains 'nextPageToken') { $t = [string]$Data.nextPageToken } } catch { $t = '' }
    return $(if ($t -cmatch '^[A-Za-z0-9_-]{1,100}\z') { $t } else { '' })
}

function Merge-PantheonVideosEntries {
    # (2026-12-18) A channel's kept videos with more read: each video once (the kept one updated with the newer read),
    # newest first, at most 500. Returns @{ entries; added }.
    param($Kept, $More, [long]$NowMs)
    $byId = [ordered]@{}
    foreach ($e in @($Kept)) { if ($null -ne $e -and [string]$e.id -cmatch $script:VidVideoId -and -not $byId.Contains([string]$e.id)) { $byId[[string]$e.id] = $e } }
    $added = 0
    foreach ($e in @($More)) {
        if ($null -eq $e) { continue }
        $e.seenAt = $NowMs
        if (-not $byId.Contains([string]$e.id)) { $added++ }
        $byId[[string]$e.id] = $e
    }
    $list = @(@($byId.Values) | Sort-Object -Property @{ Expression = { [long]$_.publishedAt }; Descending = $true } | Select-Object -First $script:VidMaxPerChannel)
    return @{ entries = $list; added = $added }
}

function Get-PantheonVideosOlder {
    # (2026-12-18, the owner: "a full list of videos ... as well as videos for a creator") The next 50 of a followed
    # channel's uploads, when the player asks for older videos: one playlistItems request with the player's key (1 unit),
    # never on a timer. Kept with the channel's videos (each once, at most 500). Not asked while YouTube refused the key
    # or the day's allowance is used up (the hourly checks' hold), or while the channel waits after a failure.
    # Returns { ok; added; done; count; problem }: done = YouTube's list of this channel's uploads has nothing older.
    param($Settings, [string]$Id, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $r = [ordered]@{ ok = $false; added = 0; done = $false; count = 0; problem = '' }
    if ($Id -cnotmatch $script:VidChannelId) { $r.problem = 'That is not a channel id'; return $r }
    $store = Get-PantheonVideosStore -Settings $Settings
    if (-not @($store.channels | Where-Object { $_.id -ceq $Id }).Count) { $r.problem = 'That channel is not followed'; return $r }
    $key = Get-PantheonVideosKey -Settings $Settings
    if (-not $key) { $r.problem = 'Older videos are read with your YouTube key: give it on "Follow and add"'; return $r }
    $kept = Get-PantheonVideosChannelKept -Settings $Settings -Id $Id
    $r.count = @($kept.entries).Count
    if (-not $kept.okAt -or -not $kept.uploads) { $r.problem = 'This channel has not been read yet: Pantheon reads its latest videos first'; return $r }
    if ($kept.olderDone) { $r.ok = $true; $r.done = $true; return $r }
    if ($r.count -ge $script:VidMaxPerChannel) { $r.problem = 'Pantheon keeps at most 500 videos a channel, and this one has that many'; return $r }
    if ((Get-PantheonVideosKeyHold -Settings $Settings) -gt $NowMs) { $r.problem = 'YouTube refused the key or its allowance for today is used up; Pantheon asks again tomorrow'; return $r }
    if ([long]$kept.backoffUntil -gt $NowMs) { $r.problem = 'The last check of this channel failed (' + [string]$kept.problem + '); Pantheon tries again later'; return $r }
    if (-not [string]$kept.olderToken) { $r.ok = $true; $r.done = $true; $kept.olderDone = $true; Save-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id) -Data $kept -Depth 6; return $r }
    $pl = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'playlistItems' -Query @{ part = 'snippet,contentDetails'; playlistId = [string]$kept.uploads; maxResults = [string]$script:VidOlderPage; pageToken = [string]$kept.olderToken }
    if ($pl.problem) {
        $r.problem = $pl.problem
        if ($pl.reason -eq 'quota' -or $pl.reason -eq 'key') { Set-PantheonVideosKeyHold -Settings $Settings -Until ($NowMs + 24 * 3600000) }
        return $r
    }
    $items = ConvertFrom-PantheonVideosApiItems -Data $pl.data
    if ($null -eq $items) { $r.problem = 'YouTube''s answer was not a list of videos'; return $r }
    [void](Add-PantheonVideosDetails -Settings $Settings -Key $key -Entries $items -Before $null -NowMs $NowMs -Refresh $false)
    $m = Merge-PantheonVideosEntries -Kept $kept.entries -More $items -NowMs $NowMs
    $kept.entries = @($m.entries)
    $next = Get-PantheonVideosNextToken -Data $pl.data
    $kept.olderToken = $next; $kept.olderDone = (-not $next)
    Save-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id) -Data $kept -Depth 6
    $r.ok = $true; $r.added = $m.added; $r.done = [bool]$kept.olderDone; $r.count = @($kept.entries).Count
    return $r
}

function Get-PantheonVideosKeyHold {
    # (BH3-073) Until when the hourly checks leave YouTube alone after it refused the key or its day's allowance was
    # used up (kept with the key, so a new key ends it). 0 when none.
    param($Settings)
    $k = Read-PantheonVideosJson -Path (Join-Path $Settings.ConfigRoot 'videos-key.json')
    if (-not $k -or (Get-PantheonVideosNames $k) -notcontains 'holdUntil') { return [long]0 }
    return [long]$k.holdUntil
}
function Set-PantheonVideosKeyHold {
    param($Settings, [long]$Until)
    $path = Join-Path $Settings.ConfigRoot 'videos-key.json'
    $k = Read-PantheonVideosJson -Path $path
    if (-not $k -or (Get-PantheonVideosNames $k) -notcontains 'key') { return }
    Save-PantheonVideosJson -Path $path -Data ([ordered]@{ key = [string]$k.key; holdUntil = $Until })
}
function Get-PantheonVideosDue {
    # The followed channels to read now: last read an hour or more ago and not waiting after a failure, oldest first.
    # Force ("Check now"): every channel not read in the last 10 minutes, also one waiting after a failure (2026-12-18:
    # the player asked, so a channel that failed once is not left out for hours). None without the player's key.
    param($Settings, $Store, [long]$NowMs, [switch]$Force)
    if (-not (Get-PantheonVideosKey -Settings $Settings)) { return @() }
    # (BH3-073) After a refused key or a used-up allowance, no channel is due until the hold ends (a day) or the key
    # changes; "Check now" (Force) still asks.
    if (-not $Force -and (Get-PantheonVideosKeyHold -Settings $Settings) -gt $NowMs) { return @() }
    $gap = $(if ($Force) { 10 * 60000 } else { $script:VidEveryMs })
    $due = @(foreach ($c in @($Store.channels)) {
        $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id
        if ($NowMs - [long]$k.checkedAt -ge $gap -and ($Force -or [long]$k.backoffUntil -le $NowMs)) { [pscustomobject]@{ id = $c.id; checkedAt = [long]$k.checkedAt } }
    })
    return @($due | Sort-Object checkedAt | ForEach-Object { $_.id })
}

function Invoke-PantheonVideosStep {
    # One run (the helper's background job): the due channels, one at a time, 20 s apart (none in tests), at most
    # 10 a run, so a long list is spread over the hour.
    # (2026-12-18, the owner saw an empty page for minutes after giving his key) A channel never read yet, and every
    # channel of a run the player asked for (a key saved, "Check now"), is read 1 s after the one before, and such a
    # run takes up to 100: the first lists come at once. -Progress gets done and total for the page.
    param($Settings, [long]$NowMs = 0, [switch]$Force, $Progress = $null, [int]$Most = 10)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $store = Get-PantheonVideosStore -Settings $Settings
    $all = @(Get-PantheonVideosDue -Settings $Settings -Store $store -NowMs $NowMs -Force:$Force)
    $fresh = @{}; foreach ($id in $all) { if (-not [long](Get-PantheonVideosChannelKept -Settings $Settings -Id $id).checkedAt) { $fresh[$id] = $true } }
    $due = @($all | Select-Object -First $(if ($Force -or $fresh.Count) { [Math]::Max($Most, $script:VidMaxChannels) } else { $Most }))
    if ($Progress) { $Progress.total = $due.Count; $Progress.done = 0; $Progress.first = $fresh.Count }
    $results = @()
    $first = $true
    foreach ($id in $due) {
        if (-not $first -and -not $env:PANTHEON_VIDEOS_SOURCE) { Start-Sleep -Milliseconds $(if ($Force -or $fresh.ContainsKey($id)) { 1000 } else { $script:VidGapMs }) }
        $first = $false
        if ($Progress) { $Progress.step = 'Channel ' + $id }
        $r = Update-PantheonVideosChannel -Settings $Settings -Id $id -NowMs $NowMs
        if ($Progress) { $Progress.done = [int]$Progress.done + 1 }
        $results += $r
        if ($r.problem -match 'refused the key|allowance') { Set-PantheonVideosKeyHold -Settings $Settings -Until ($NowMs + 24 * 3600000); break }   # the same for every other channel: stop asking for a day (BH3-073)
    }
    $icons = $null
    if (-not @($results | Where-Object { $_.problem -match 'refused the key|allowance' }).Count -and (Get-PantheonVideosKey -Settings $Settings)) {
        if ($Progress) { $Progress.step = 'Channel pictures' }
        $icons = Update-PantheonVideosIcons -Settings $Settings -NowMs $NowMs -Ids (Get-PantheonVideosIconIds -Settings $Settings -Store $store)
    }
    # (BH3-071) Kept files of channels no longer followed go (also one a run brought back after its channel was dropped).
    $followed = @{}; foreach ($c in @((Get-PantheonVideosStore -Settings $Settings).channels)) { $followed[[string]$c.id] = $true }
    foreach ($f in @(Get-ChildItem -LiteralPath (Get-PantheonVideosDir -Settings $Settings) -Filter 'channel-UC*.json' -File -ErrorAction SilentlyContinue)) {
        if (-not $followed.ContainsKey($f.BaseName.Substring(8))) { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue }
    }
    $state = [ordered]@{ lastRunAt = $NowMs; results = $results; icons = $icons }
    Save-PantheonVideosJson -Path (Join-Path (Get-PantheonVideosDir -Settings $Settings) 'state.json') -Data $state -Depth 6
    return $state
}

function Get-PantheonVideosNextAt {
    # When the next check is due: never before now (BH3-029: a channel never read, or one overdue, is due now).
    param($Settings, $Store, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    if (-not (Get-PantheonVideosKey -Settings $Settings)) { return $null }
    $next = [long]::MaxValue
    foreach ($c in @($Store.channels)) { $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id; $next = [Math]::Min($next, [Math]::Max([long]$k.checkedAt + $script:VidEveryMs, [long]$k.backoffUntil)) }
    # (2026-12-18) While YouTube refused the key or its allowance is used up, nothing is asked before the hold ends.
    if ($next -ne [long]::MaxValue) { $next = [Math]::Max($next, (Get-PantheonVideosKeyHold -Settings $Settings)) }
    return $(if ($next -eq [long]::MaxValue) { $null } else { [Math]::Max($next, $NowMs) })
}

function Resolve-PantheonVideosChannel {
    # A pasted channel link, id, @handle or user name, turned into { ok, id, title } or { ok = $false, problem, needId }.
    # An @handle or user name needs the player's key (channels.list, 1 unit); Pantheon never reads YouTube's pages.
    param($Settings, [string]$Link)
    $p = ConvertFrom-PantheonVideosLink -Text $Link
    if (-not $p) { return [ordered]@{ ok = $false; problem = 'That is not a YouTube channel link or id' } }
    if ($p.kind -eq 'video' -and $p.ContainsKey('bare')) { return [ordered]@{ ok = $false; problem = 'That is not a YouTube channel link, @name or id (a channel id starts with UC; an @name starts with @)' } }
    if ($p.kind -eq 'video') { return [ordered]@{ ok = $false; problem = 'That is a link to a video, not to a channel' } }
    if ($p.kind -eq 'custom') { return [ordered]@{ ok = $false; needId = $true; problem = 'Links of the form youtube.com/c/name cannot be looked up: paste the channel''s @handle or its id instead' } }
    $id = ''; $title = ''; $uploads = ''
    if ($p.kind -eq 'channel') { $id = $p.id }
    else {
        $key = Get-PantheonVideosKey -Settings $Settings
        if (-not $key) { return [ordered]@{ ok = $false; needId = $true; problem = 'To use a channel''s @name, Pantheon needs your YouTube key (or paste the channel''s id, which starts with UC)' } }
        $query = $(if ($p.kind -eq 'handle') { @{ part = 'snippet,contentDetails'; forHandle = '@' + $p.name } } else { @{ part = 'snippet,contentDetails'; forUsername = $p.name } })
        $ch = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'channels' -Query $query
        if ($ch.problem) { return [ordered]@{ ok = $false; problem = $ch.problem } }
        $info = ConvertFrom-PantheonVideosApiChannel -Data $ch.data
        if (-not $info) { return [ordered]@{ ok = $false; problem = 'YouTube has no channel with that name' } }
        $id = $info.id; $title = $info.title; $uploads = $info.uploads
    }
    # (BH3-071) Nothing is kept here: only a channel that is followed gets a kept file (Add-PantheonVideosChannel).
    return [ordered]@{ ok = $true; id = $id; title = $title; uploads = $uploads }
}

function Add-PantheonVideosChannel {
    # Follow a channel by a link to it, its id, or (with the player's key) its @handle or user name, which the Data
    # API turns into the channel's id (1 unit). Without a key a handle cannot be turned into an id (Pantheon never
    # reads YouTube's pages): the page asks for the key or the channel id.
    # -Title: the name to show until the channel is read (from Bragi's list of creators).
    param($Settings, [string]$Link, $Tags = @(), [long]$NowMs = 0, [string]$Title = '')
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $found = Resolve-PantheonVideosChannel -Settings $Settings -Link $Link
    if (-not $found.ok) { return $found }
    $id = $found.id; $title = $(if ($found.title) { $found.title } else { (Get-PantheonVideosShort -Text $Title -Max 120) }); $uploads = [string]$found.uploads
    $store = Get-PantheonVideosStore -Settings $Settings
    if (@($store.channels | Where-Object { $_.id -ceq $id }).Count) { return [ordered]@{ ok = $false; problem = 'You already follow this channel' } }
    if (@($store.channels).Count -ge $script:VidMaxChannels) { return [ordered]@{ ok = $false; problem = 'You follow 100 channels, the most Pantheon keeps' } }
    # (BH3-067) With the key, a channel id is checked first (1 unit): one YouTube does not have is not followed. When
    # YouTube cannot be asked (no answer, the allowance used up), the channel is followed and checked at its first read.
    $key = Get-PantheonVideosKey -Settings $Settings
    if ($key -and -not $uploads) {
        $ch = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'channels' -Query @{ part = 'snippet,contentDetails'; id = $id }
        if (-not $ch.problem) {
            $info = ConvertFrom-PantheonVideosApiChannel -Data $ch.data
            if (-not $info) { return [ordered]@{ ok = $false; problem = 'YouTube has no channel with that id' } }
            $title = $info.title; $uploads = $info.uploads
        }
    }
    if ($uploads) {
        $kept = Get-PantheonVideosChannelKept -Settings $Settings -Id $id
        $kept.uploads = $uploads; $kept.title = $title
        Save-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $id) -Data $kept -Depth 6
    }
    $store.channels = @($store.channels) + @([ordered]@{ id = $id; title = $title; tags = (Get-PantheonVideosTags -List $Tags); addedAt = $NowMs; starter = $false })
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; id = $id; title = $title }
}

function Remove-PantheonVideosChannel {
    # Stop following: the channel and its kept videos go (the tags on its single videos stay, with those videos).
    param($Settings, [string]$Id)
    $store = Get-PantheonVideosStore -Settings $Settings
    if (-not @($store.channels | Where-Object { $_.id -ceq $Id }).Count) { return $false }
    $store.channels = @($store.channels | Where-Object { $_.id -cne $Id })
    Save-PantheonVideosStore -Settings $Settings -Store $store
    $f = Get-PantheonVideosChannelFile -Settings $Settings -Id $Id
    if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
    return $true
}

function ConvertFrom-PantheonVideosApiIcons {
    # A channels.list answer for several channels: @{ <channel id> = <picture address> } for each channel with a
    # picture on YouTube's own picture server (yt3.ggpht.com / yt3.googleusercontent.com); others left out.
    param($Data)
    $out = @{}
    if (-not $Data -or -not ((Get-PantheonVideosNames $Data) -contains 'items')) { return $out }
    foreach ($it in @($Data.items)) {
        if ($null -eq $it -or -not ([string]$it.id -cmatch $script:VidChannelId)) { continue }
        foreach ($size in 'medium', 'default', 'high') { try { $u = [string]$it.snippet.thumbnails.$size.url; if ($u -cmatch $script:VidIconShape) { $out[[string]$it.id] = $u; break } } catch { } }
    }
    return $out
}

function ConvertFrom-PantheonVideosApiAbout {
    # (2026-12-18) A channels.list answer (parts snippet, statistics, brandingSettings): @{ <channel id> = @{ handle
    # ('@name' or ''); subs (-1 when the channel hides it); videoCount (-1 unknown); banner (YouTube's picture server
    # only, else '') } }.
    param($Data)
    $out = @{}
    if (-not $Data -or -not ((Get-PantheonVideosNames $Data) -contains 'items')) { return $out }
    foreach ($it in @($Data.items)) {
        $id = ''; try { $id = [string]$it.id } catch { $id = '' }
        if ($id -cnotmatch $script:VidChannelId) { continue }
        $handle = ''; try { $handle = [string]$it.snippet.customUrl } catch { $handle = '' }
        if ($handle -cnotmatch '^@[A-Za-z0-9._-]{3,30}\z') { $handle = '' }
        $hidden = $false; try { $hidden = [string]$it.statistics.hiddenSubscriberCount -eq 'True' } catch { $hidden = $false }
        $subs = [long]-1; try { $s = [string]$it.statistics.subscriberCount; if (-not $hidden -and $s -cmatch '^\d{1,12}\z') { $subs = [long]$s } } catch { $subs = -1 }
        $count = [long]-1; try { $c = [string]$it.statistics.videoCount; if ($c -cmatch '^\d{1,9}\z') { $count = [long]$c } } catch { $count = -1 }
        $banner = ''; try { $banner = [string]$it.brandingSettings.image.bannerExternalUrl } catch { $banner = '' }
        if ($banner -cnotmatch $script:VidIconShape) { $banner = '' }
        $out[$id] = @{ handle = $handle; subs = $subs; videoCount = $count; banner = $banner }
    }
    return $out
}

function Get-PantheonVideosIconsKept {
    # The kept channel pictures: @{ <id> = @{ url; at } }, without any older than 30 days (YouTube's rule for kept data).
    param($Settings, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $out = @{}
    $raw = Read-PantheonVideosJson -Path (Join-Path (Get-PantheonVideosDir -Settings $Settings) 'icons.json')
    if (-not $raw -or -not ((Get-PantheonVideosNames $raw) -contains 'icons') -or -not $raw.icons) { return $out }
    foreach ($p in $raw.icons.PSObject.Properties) {
        if ($p.Name -cnotmatch $script:VidChannelId) { continue }
        $at = 0L; try { $at = [long]$p.Value.at } catch { $at = 0 }
        $url = [string]$(try { $p.Value.url } catch { '' })
        if ($NowMs - $at -ge $script:VidKeepDays * 86400000) { continue }
        if ($url -and $url -cnotmatch $script:VidIconShape) { $url = '' }
        $title = [string]$(try { $p.Value.title } catch { '' })
        $handle = [string]$(try { $p.Value.handle } catch { '' }); if ($handle -cnotmatch '^@[A-Za-z0-9._-]{3,30}\z') { $handle = '' }
        $banner = [string]$(try { $p.Value.banner } catch { '' }); if ($banner -cnotmatch $script:VidIconShape) { $banner = '' }
        # A record kept before 2026-12-18 has no counts: -1 (not 0), and it is asked again at the next read.
        $names = Get-PantheonVideosNames $p.Value; $old = -not ($names -contains 'subs')
        $subs = [long]-1; if (-not $old) { try { $subs = [long]$p.Value.subs } catch { $subs = -1 } }
        $count = [long]-1; if ($names -contains 'videoCount') { try { $count = [long]$p.Value.videoCount } catch { $count = -1 } }
        $out[$p.Name] = [ordered]@{ url = $url; at = $at; title = (Get-PantheonVideosShort -Text $title -Max 120); handle = $handle; subs = $subs; videoCount = $count; banner = $banner; old = $old }
    }
    return $out
}

function Get-PantheonVideosShippedIds {
    # The channel ids of Bragi's shipped list of creators (app\data\creators.json), when the settings name the app's
    # folder; else none.
    param($Settings)
    $appRoot = ''; try { $appRoot = [string]$Settings.AppRoot } catch { $appRoot = '' }
    if (-not $appRoot) { return , @() }
    $j = Read-PantheonVideosJson -Path (Join-Path $appRoot 'data\creators.json')
    if (-not $j -or (Get-PantheonVideosNames $j) -notcontains 'creators') { return , @() }
    return , @(@($j.creators) | ForEach-Object { [string]$_.id } | Where-Object { $_ -cmatch $script:VidChannelId })
}

function Get-PantheonVideosIconIds {
    # The channels whose pictures Bragi shows: the followed ones, the player's own creators and the shipped list
    # (app\data\creators.json, when the settings name the app's folder). At most 150.
    param($Settings, $Store)
    if (-not $Store) { $Store = Get-PantheonVideosStore -Settings $Settings }
    $ids = New-Object System.Collections.ArrayList
    $add = { param($i) if ([string]$i -cmatch $script:VidChannelId -and -not $ids.Contains([string]$i)) { [void]$ids.Add([string]$i) } }
    foreach ($c in @($Store.channels)) { & $add $c.id }
    foreach ($c in @($Store.creatorsOwn)) { & $add $c.id }
    foreach ($i in (Get-PantheonVideosShippedIds -Settings $Settings)) { & $add $i }
    return , @($ids | Select-Object -First 150)
}

function Update-PantheonVideosIcons {
    # With the player's key: the channel pictures not asked for in the last 7 days, 50 channels a request (1 unit
    # each). A channel without one is kept as '' so it is not asked again before the week is out. Returns
    # { ok; asked; found; problem; reason }. Without a key nothing is asked: the page draws initials instead.
    param($Settings, [long]$NowMs = 0, $Ids = $null)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $result = [ordered]@{ ok = $true; asked = 0; found = 0; problem = ''; reason = '' }
    $key = Get-PantheonVideosKey -Settings $Settings
    if (-not $key) { $result.ok = $false; $result.problem = 'No YouTube key yet'; return $result }
    if ($null -eq $Ids) { $Ids = Get-PantheonVideosIconIds -Settings $Settings }
    $kept = Get-PantheonVideosIconsKept -Settings $Settings -NowMs $NowMs
    $due = @(@($Ids) | Where-Object { [string]$_ -cmatch $script:VidChannelId -and (-not $kept.ContainsKey([string]$_) -or $kept[[string]$_]['old'] -or $NowMs - [long]$kept[[string]$_].at -ge $script:VidIconEveryMs) } | ForEach-Object { [string]$_ } | Sort-Object -Unique -CaseSensitive)
    for ($i = 0; $i -lt $due.Count; $i += 50) {
        $batch = @($due[$i..([Math]::Min($i + 49, $due.Count - 1))])
        $ans = Invoke-PantheonVideosApi -Settings $Settings -Key $key -Call 'channels' -Query @{ part = 'brandingSettings,snippet,statistics'; id = ($batch -join ','); maxResults = '50' }
        if ($ans.problem) { $result.ok = $false; $result.problem = $ans.problem; $result.reason = $ans.reason; break }
        $found = ConvertFrom-PantheonVideosApiIcons -Data $ans.data
        # (BH3-071) The same answer gives each channel's name as it is now, so a renamed channel is named anew weekly.
        $titles = @{}
        foreach ($it in @($ans.data.items)) { try { if ([string]$it.id -cmatch $script:VidChannelId) { $titles[[string]$it.id] = Get-PantheonVideosShort -Text ([string]$it.snippet.title) -Max 120 } } catch { } }
        # (2026-12-18) The same answer, at no extra cost: the @handle, subscriber and video counts, the banner picture.
        $about = ConvertFrom-PantheonVideosApiAbout -Data $ans.data
        foreach ($id in $batch) {
            $a = $(if ($about.ContainsKey($id)) { $about[$id] } else { @{ handle = ''; subs = [long]-1; videoCount = [long]-1; banner = '' } })
            $kept[$id] = [ordered]@{ url = $(if ($found.ContainsKey($id)) { $found[$id] } else { '' }); at = $NowMs; title = $(if ($titles.ContainsKey($id)) { $titles[$id] } else { '' })
                handle = $a.handle; subs = $a.subs; videoCount = $a.videoCount; banner = $a.banner }
        }
        $result.asked += $batch.Count; $result.found += $found.Count
    }
    if ($result.asked) {
        $icons = [ordered]@{}
        foreach ($k in @($kept.Keys | Sort-Object)) {
            $r = $kept[$k]
            # A record from before the counts stays in its old shape (no counts), so it is still asked again later.
            $icons[$k] = $(if ($r.Contains('old') -and $r['old']) { [ordered]@{ url = $r.url; at = $r.at; title = $r.title } } else { [ordered]@{ url = $r.url; at = $r.at; title = $r.title; handle = $r.handle; subs = $r.subs; videoCount = $r.videoCount; banner = $r.banner } })
        }
        Save-PantheonVideosJson -Path (Join-Path (Get-PantheonVideosDir -Settings $Settings) 'icons.json') -Data ([ordered]@{ icons = $icons }) -Depth 4
    }
    return $result
}

function Set-PantheonVideosCreatorHidden {
    # Hide a creator from Bragi's list of creators (or show it again). Any valid channel id; kept in videos.json.
    param($Settings, [string]$Id, [bool]$Hidden)
    if ($Id -cnotmatch $script:VidChannelId) { return [ordered]@{ ok = $false; problem = 'That is not a channel id' } }
    $store = Get-PantheonVideosStore -Settings $Settings
    $list = @(@($store.creatorsHidden) | Where-Object { $_ -cne $Id })
    if ($Hidden) { if ($list.Count -ge $script:VidMaxChannels) { return [ordered]@{ ok = $false; problem = 'You hide 100 creators, the most Pantheon keeps' } }; $list += $Id }
    $store.creatorsHidden = @($list)
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true }
}

function Add-PantheonVideosCreator {
    # Add a creator of the player's own to Bragi's list of creators: a channel link or id (an @handle with the key),
    # a name (else the channel's name as YouTube gives it with the key), a short note and the creator tags.
    param($Settings, [string]$Link, [string]$Name = '', [string]$About = '', $Tags = @())
    $found = Resolve-PantheonVideosChannel -Settings $Settings -Link $Link
    if (-not $found.ok) { return $found }
    $store = Get-PantheonVideosStore -Settings $Settings
    if (@($store.creatorsOwn | Where-Object { $_.id -ceq $found.id }).Count) { return [ordered]@{ ok = $false; problem = 'That creator is already on your list' } }
    # (BH3-010) A creator the shipped list already has is not added again (it would be hidden behind the listed one).
    if ((Get-PantheonVideosShippedIds -Settings $Settings) -ccontains $found.id) { return [ordered]@{ ok = $false; problem = 'That creator is already on the list of creators (look under "All", or under "Hidden" if you hid them)' } }
    if (@($store.creatorsOwn).Count -ge $script:VidMaxChannels) { return [ordered]@{ ok = $false; problem = 'You added 100 creators, the most Pantheon keeps' } }
    $nm = Get-PantheonVideosShort -Text $Name -Max 80
    if (-not $nm) { $nm = Get-PantheonVideosShort -Text $found.title -Max 80 }
    if (-not $nm) { return [ordered]@{ ok = $false; problem = 'Give the creator a name (without your YouTube key Pantheon cannot look it up)' } }
    $entry = [ordered]@{ id = $found.id; name = $nm; about = (Get-PantheonVideosShort -Text $About -Max 200)
        tags = @(@($Tags) | Where-Object { $script:VidCreatorTags -ccontains [string]$_ } | ForEach-Object { [string]$_ } | Select-Object -Unique) }
    $store.creatorsOwn = @($store.creatorsOwn) + @($entry)
    $store.creatorsHidden = @(@($store.creatorsHidden) | Where-Object { $_ -cne $found.id })
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; id = $found.id; name = $nm }
}

function Remove-PantheonVideosCreator {
    # Take one of the player's own creators off Bragi's list of creators.
    param($Settings, [string]$Id)
    $store = Get-PantheonVideosStore -Settings $Settings
    $before = @($store.creatorsOwn).Count
    $store.creatorsOwn = @(@($store.creatorsOwn) | Where-Object { $_.id -cne $Id })
    if (@($store.creatorsOwn).Count -eq $before) { return [ordered]@{ ok = $false; problem = 'That creator is not one you added' } }
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true }
}

function Get-PantheonVideosList {
    # Everything the page shows: the channels (with their names as last read and their checks), every video (the
    # followed channels' latest and those added by a link), the player's tags per video, and when the next check is.
    param($Settings, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $store = Get-PantheonVideosStore -Settings $Settings
    $videos = [ordered]@{}
    $kept = Get-PantheonVideosIconsKept -Settings $Settings -NowMs $NowMs
    $channels = @(foreach ($c in @($store.channels)) {
        $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id
        # (BH3-071) The name as YouTube gave it last (the weekly read of channel pictures), else as first read.
        $fresh = $(if ($kept.ContainsKey($c.id)) { [string]$kept[$c.id].title } else { '' })
        $name = $(if ($fresh) { $fresh } elseif ($k.title) { [string]$k.title } elseif ($c.title) { $c.title } else { '' })
        foreach ($e in @($k.entries)) {
            if ($videos.Contains([string]$e.id)) { continue }
            $en = Get-PantheonVideosNames $e
            if ($en -contains 'live' -and [string]$e.live -eq 'gone') { continue }
            $videos[[string]$e.id] = [ordered]@{ id = [string]$e.id; title = [string]$e.title; publishedAt = [long]$e.publishedAt; thumb = ('https://i.ytimg.com/vi/' + [string]$e.id + '/mqdefault.jpg'); description = [string]$e.description; channelId = $c.id; author = $name; added = $false
                seconds = $(if ($en -contains 'seconds') { [long]$e.seconds } else { [long]-1 }); views = $(if ($en -contains 'views') { [long]$e.views } else { [long]-1 })
                live = $(if ($en -contains 'live' -and @('live', 'upcoming', 'premiere', 'stream') -contains [string]$e.live) { [string]$e.live } else { '' }); startsAt = $(if ($en -contains 'startsAt') { [long]$e.startsAt } else { [long]0 }) }
        }
        [ordered]@{ id = $c.id; title = $name; tags = @($c.tags); starter = [bool]$c.starter; checkedAt = [long]$k.checkedAt; okAt = [long]$k.okAt; problem = [string]$k.problem; backoffUntil = [long]$k.backoffUntil; count = @($k.entries).Count
            older = $(if ($k.olderDone) { 'none' } elseif (@($k.entries).Count -ge $script:VidMaxPerChannel) { 'full' } elseif ([string]$k.olderToken) { 'more' } else { '' }) }
    })
    foreach ($id in @($store.videos.Keys)) {
        $e = $store.videos[$id]
        if (-not ($e.Contains('added') -and $e.added) -or $videos.Contains($id)) { continue }
        $videos[$id] = [ordered]@{ id = $id; title = $e.added.title; publishedAt = [long]$e.added.addedAt; thumb = ('https://i.ytimg.com/vi/' + $id + '/mqdefault.jpg'); description = ''; channelId = $e.added.channelId; author = $e.added.author; added = $true }
    }
    $iconMap = [ordered]@{}; $about = [ordered]@{}
    foreach ($k in @($kept.Keys | Sort-Object)) {
        if ($kept[$k].url) { $iconMap[$k] = $kept[$k].url }
        # (2026-12-18) What the creator's page heads itself with, when the weekly read gave it.
        if ($kept[$k].handle -or $kept[$k].banner -or $kept[$k].subs -ge 0 -or $kept[$k].videoCount -ge 0) { $about[$k] = [ordered]@{ handle = $kept[$k].handle; subs = $kept[$k].subs; videoCount = $kept[$k].videoCount; banner = $kept[$k].banner } }
    }
    $mine = [ordered]@{}
    foreach ($id in @($store.videos.Keys)) { $e = $store.videos[$id]; $mine[$id] = [ordered]@{ tags = @($e.tags); declined = @($e.declined); watched = [bool]$e.watched } }
    # (2026-12-18) Why a saved key can still give an empty page, said to the page (never the key itself): a key file
    # with no usable key in it, and the day's hold after YouTube refused the key or its allowance ran out.
    $keySet = [bool](Get-PantheonVideosKey -Settings $Settings)
    $keyFile = Test-Path -LiteralPath (Join-Path $Settings.ConfigRoot 'videos-key.json')
    $holdUntil = Get-PantheonVideosKeyHold -Settings $Settings
    $holdWhy = ''
    if ($keySet -and $holdUntil -gt $NowMs) { $holdWhy = [string](@($channels | Where-Object { $_.problem -match 'refused the key|allowance' } | ForEach-Object { $_.problem }) + @('YouTube refused the key or its allowance for today is used up'))[0] }
    return [ordered]@{ now = $NowMs; keySet = $keySet; keyUnreadable = ($keyFile -and -not $keySet); hold = $(if ($holdWhy) { [ordered]@{ until = $holdUntil; problem = $holdWhy } } else { $null }); channels = $channels; videos = @($videos.Values); mine = $mine; ownTags = @($store.ownTags); creatorsHidden = @($store.creatorsHidden); creatorsOwn = @($store.creatorsOwn); icons = $iconMap; about = $about; damaged = $(if ($store.Contains('damaged')) { [string]$store.damaged } else { '' }); nextAt = (Get-PantheonVideosNextAt -Settings $Settings -Store $store -NowMs $NowMs) }
}

Export-ModuleMember -Function Get-PantheonVideosFixtureName, Invoke-PantheonVideosGet, Get-PantheonVideosTags, Get-PantheonVideosStore, Save-PantheonVideosStore,
    Set-PantheonVideosTags, Set-PantheonVideosWatched, ConvertFrom-PantheonVideosLink, Add-PantheonVideosVideo, Remove-PantheonVideosVideo,
    ConvertFrom-PantheonVideosApiItems, ConvertFrom-PantheonVideosApiChannel, Get-PantheonVideosKey, Set-PantheonVideosKey, Get-PantheonVideosChannelKept, Update-PantheonVideosChannel, Get-PantheonVideosDue, Invoke-PantheonVideosStep,
    Get-PantheonVideosStoreState, Reset-PantheonVideosStore, Get-PantheonVideosChannelFile, Resolve-PantheonVideosChannel, Add-PantheonVideosChannel, Remove-PantheonVideosChannel, Set-PantheonVideosCreatorHidden, Add-PantheonVideosCreator, ConvertFrom-PantheonVideosApiIcons, Get-PantheonVideosIconsKept, Get-PantheonVideosIconIds, Update-PantheonVideosIcons, ConvertFrom-PantheonVideosDuration, ConvertFrom-PantheonVideosApiDetails, ConvertFrom-PantheonVideosApiAbout, Add-PantheonVideosDetails, Remove-PantheonVideosCreator, Get-PantheonVideosList,
    Get-PantheonVideosOlder, Merge-PantheonVideosEntries, Get-PantheonVideosNextToken
