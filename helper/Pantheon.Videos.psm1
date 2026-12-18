# Pantheon Videos (plan 58, idea 3 of 2026-12-17): the player's YouTube list, kept on this PC.
#
# Keeps:  <config>\videos.json: the channels the player follows (id, name, the player's tags), the player's own tags,
#         and per video the tags given, the tags turned down, "watched" and videos added by a pasted link.
#         <data>\videos\channel-<id>.json: one followed channel's latest videos as last read (title, date, the
#         thumbnail's address on YouTube, a short description), and its checks; <data>\videos\state.json.
# Reads:  only when the player adds a video by its link: YouTube's oEmbed answer for that one video (its title and
#         channel name; https://www.youtube.com/oembed, the address YouTube publishes for embedding sites).
#         A followed channel's latest videos: see Update-PantheonVideosChannel (the source the lead chooses, plan 58).
# Sends:  plain GET requests with the client name "Pantheon" and nothing about the player. Every request goes to
#         logs\requests.jsonl.
# Refuses: youtube.com pages (never read: YouTube's terms forbid it), video files (never downloaded; videos play only in
#         YouTube's own embedded player), answers over 2 MB, ids that are not YouTube's shape.
# Tests:  PANTHEON_VIDEOS_SOURCE = a folder: each URL is read from the file Get-PantheonVideosFixtureName names
#         (<name>.status holds an HTTP status). PANTHEON_VIDEOS_AUTO=0: no automatic checks.

Set-StrictMode -Version 2.0

$script:VidUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VidAgent = 'Pantheon (personal Warframe companion; reads YouTube lists for its user)'
$script:VidMaxBytes = 2MB
$script:VidVideoId = '^[A-Za-z0-9_-]{11}$'
$script:VidChannelId = '^UC[A-Za-z0-9_-]{22}$'
$script:VidTag = '^[a-z0-9][a-z0-9-]{0,23}$'
$script:VidMaxChannels = 100
$script:VidMaxVideos = 2000           # videos the player tagged or added
$script:VidMaxTags = 12
# The one channel followed at first: Digital Extremes' own (PlayWarframe), tagged DE and news.
$script:VidStarter = @([pscustomobject]@{ id = 'UCBIdHvSAyoud-CNZOVKW2-w'; title = 'Warframe (Digital Extremes)'; tags = @('de', 'news') })
# Checks: each channel at most once an hour (a gentle schedule), spread out, with longer waits after failures.
$script:VidEveryMs = 60 * 60 * 1000
$script:VidGapMs = 20 * 1000          # between two channels in one run
$script:VidKeepDays = 30              # a video no longer in a channel's list is let go after this (YouTube's 30-day rule)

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
    Move-Item -LiteralPath $tmp -Destination $Path -Force
}

function Write-PantheonVideosLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    $dir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $line = ([ordered]@{ at = (Get-PantheonVideosNow); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem } | ConvertTo-Json -Compress) + "`n"
    [IO.File]::AppendAllText((Join-Path $dir 'requests.jsonl'), $line, $script:VidUtf8)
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
        if (Test-Path -LiteralPath ($file + '.status')) { $result.status = [int]([IO.File]::ReadAllText($file + '.status').Trim()); $result.problem = 'refused' }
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
            while (($n = $stream.Read($chunk, 0, $chunk.Length)) -gt 0) {
                $buffer.Write($chunk, 0, $n)
                if ($buffer.Length -gt $script:VidMaxBytes) { throw 'The answer was unexpectedly large' }
            }
            $result.text = $script:VidUtf8.GetString($buffer.ToArray())
        } finally { $resp.Close() }
    } catch [System.Net.WebException] {
        $r = $_.Exception.Response
        if ($r) { try { $result.status = [int]$r.StatusCode } catch { }; try { $r.Close() } catch { } }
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
    $raw = Read-PantheonVideosJson -Path $path
    $store = [ordered]@{ channels = @(); videos = [ordered]@{}; ownTags = @() }
    if (-not $raw) {
        $store.channels = @($script:VidStarter | ForEach-Object { [ordered]@{ id = $_.id; title = $_.title; tags = @($_.tags); addedAt = 0; starter = $true } })
        return $store
    }
    $names = @($raw.PSObject.Properties.Name)
    if ($names -contains 'channels') {
        $seen = @{}
        $store.channels = @(foreach ($c in @($raw.channels)) {
            if ($null -eq $c -or -not ([string]$c.id -cmatch $script:VidChannelId) -or $seen.ContainsKey([string]$c.id)) { continue }
            $seen[[string]$c.id] = $true
            $cn = @($c.PSObject.Properties.Name)
            [ordered]@{ id = [string]$c.id; title = $(if ($cn -contains 'title') { ([string]$c.title).Substring(0, [Math]::Min(120, ([string]$c.title).Length)) } else { '' })
                tags = (Get-PantheonVideosTags -List $(if ($cn -contains 'tags') { $c.tags } else { @() })); addedAt = $(if ($cn -contains 'addedAt') { [long]$c.addedAt } else { 0 })
                starter = ($cn -contains 'starter' -and $c.starter -eq $true) }
        }) | Select-Object -First $script:VidMaxChannels
        $store.channels = @($store.channels)
    }
    if ($names -contains 'videos' -and $raw.videos) {
        foreach ($p in $raw.videos.PSObject.Properties) {
            if (-not ($p.Name -cmatch $script:VidVideoId)) { continue }
            $v = $p.Value; $vn = @($v.PSObject.Properties.Name)
            $entry = [ordered]@{ tags = (Get-PantheonVideosTags -List $(if ($vn -contains 'tags') { $v.tags } else { @() }))
                declined = (Get-PantheonVideosTags -List $(if ($vn -contains 'declined') { $v.declined } else { @() }))
                watched = ($vn -contains 'watched' -and $v.watched -eq $true) }
            if ($vn -contains 'added' -and $v.added) {
                $a = $v.added; $an = @($a.PSObject.Properties.Name)
                $entry.added = [ordered]@{ title = [string]$(if ($an -contains 'title') { $a.title }); author = [string]$(if ($an -contains 'author') { $a.author })
                    channelId = $(if ($an -contains 'channelId' -and [string]$a.channelId -cmatch $script:VidChannelId) { [string]$a.channelId } else { '' })
                    addedAt = $(if ($an -contains 'addedAt') { [long]$a.addedAt } else { 0 }) }
            }
            $store.videos[$p.Name] = $entry
            if ($store.videos.Count -ge $script:VidMaxVideos) { break }
        }
    }
    if ($names -contains 'ownTags') { $own = New-Object System.Collections.ArrayList; foreach ($t in @($raw.ownTags)) { foreach ($x in (Get-PantheonVideosTags -List @($t))) { if (-not $own.Contains($x)) { [void]$own.Add($x) } }; if ($own.Count -ge 40) { break } }; $store.ownTags = @($own) }
    return $store
}

function Save-PantheonVideosStore {
    param($Settings, $Store)
    Save-PantheonVideosJson -Path (Join-Path $Settings.ConfigRoot 'videos.json') -Data $Store -Depth 8
}

function Get-PantheonVideosEntry {
    # The player's record for one video, made when missing.
    param($Store, [string]$Id)
    if (-not $Store.videos.Contains($Id)) { $Store.videos[$Id] = [ordered]@{ tags = @(); declined = @(); watched = $false } }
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
        if (-not $store.videos.Contains($Id) -and $store.videos.Count -ge $script:VidMaxVideos) { return [ordered]@{ ok = $false; problem = 'The list is full' } }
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

function Set-PantheonVideosWatched {
    param($Settings, [string]$Id, [bool]$Watched)
    if (-not ($Id -cmatch $script:VidVideoId)) { return $false }
    $store = Get-PantheonVideosStore -Settings $Settings
    if ($Watched -and -not $store.videos.Contains($Id) -and $store.videos.Count -ge $script:VidMaxVideos) { return $false }
    $e = Get-PantheonVideosEntry -Store $store -Id $Id
    $e.watched = $Watched
    if (Test-PantheonVideosEntryEmpty -Entry $e) { $store.videos.Remove($Id) }
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return $true
}

function ConvertFrom-PantheonVideosLink {
    # A pasted link or id: @{ kind = 'video' | 'channel' | 'handle' | 'user' | 'custom'; id / name } or $null. Only
    # youtube.com, youtu.be and youtube-nocookie.com links (the same rules as the page's engine/videos.js).
    param([string]$Text)
    $s = ([string]$Text).Trim()
    if (-not $s) { return $null }
    if ($s -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $s } }
    if ($s -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $s } }
    if ($s -match '^@([A-Za-z0-9._-]{3,30})$') { return @{ kind = 'handle'; name = $Matches[1] } }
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
    if ($parts.Count -ge 2 -and @('shorts', 'live', 'embed', 'v') -contains $parts[0] -and $parts[1] -cmatch $script:VidVideoId) { return @{ kind = 'video'; id = $parts[1] } }
    if ($parts.Count -ge 1 -and $parts[0] -eq 'feeds' -and $query.ContainsKey('channel_id') -and $query['channel_id'] -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $query['channel_id'] } }
    if ($parts.Count -ge 2 -and $parts[0] -eq 'channel' -and $parts[1] -cmatch $script:VidChannelId) { return @{ kind = 'channel'; id = $parts[1] } }
    if ($parts.Count -ge 1) { $first = [Uri]::UnescapeDataString($parts[0]); if ($first -match '^@([A-Za-z0-9._-]{3,30})$') { return @{ kind = 'handle'; name = $Matches[1] } } }
    if ($parts.Count -ge 2 -and $parts[0] -eq 'user' -and $parts[1] -match '^[A-Za-z0-9._-]{1,60}$') { return @{ kind = 'user'; name = $parts[1] } }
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
    if (-not $store.videos.Contains($Id) -and $store.videos.Count -ge $script:VidMaxVideos) { return [ordered]@{ ok = $false; problem = 'The list is full' } }
    $watch = 'https://www.youtube.com/watch?v=' + $Id
    $answer = Invoke-PantheonVideosGet -Settings $Settings -Url ('https://www.youtube.com/oembed?format=json&url=' + [Uri]::EscapeDataString($watch))
    if ($answer.status -eq 401 -or $answer.status -eq 403) { return [ordered]@{ ok = $false; problem = 'YouTube says this video cannot be shown outside YouTube (its owner turned that off, or it is private)' } }
    if ($answer.status -eq 404 -or $answer.status -eq 400) { return [ordered]@{ ok = $false; problem = 'YouTube has no public video with that link' } }
    if ($answer.status -ne 200) { return [ordered]@{ ok = $false; problem = 'YouTube did not answer (' + $(if ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status }) + '). Try again later.' } }
    $o = $null
    try { $o = $answer.text | ConvertFrom-Json } catch { $o = $null }
    if (-not $o -or -not ($o.PSObject.Properties.Name -contains 'title')) { return [ordered]@{ ok = $false; problem = 'YouTube''s answer was not understood' } }
    $e = Get-PantheonVideosEntry -Store $store -Id $Id
    $title = [string]$o.title; $author = $(if ($o.PSObject.Properties.Name -contains 'author_name') { [string]$o.author_name } else { '' })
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
    # A description cut to its first 400 characters, on one line.
    param([string]$Text)
    $t = ([regex]::Replace([string]$Text, '\s+', ' ')).Trim()
    if ($t.Length -gt 400) { $t = $t.Substring(0, 400).TrimEnd() + '...' }
    return $t
}

function ConvertFrom-PantheonVideosFeed {
    # A channel's Atom list of videos (YouTube's channel feed format): @{ channelId; title; entries = @({ id; title;
    # publishedAt; thumb; description }) }, or $null when it is not that format. Only i.ytimg.com thumbnails are kept.
    param([string]$Xml)
    if (-not $Xml -or $Xml.Length -gt $script:VidMaxBytes) { return $null }
    $doc = New-Object System.Xml.XmlDocument
    $doc.XmlResolver = $null
    try {
        $rs = New-Object System.Xml.XmlReaderSettings
        $rs.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
        $rs.XmlResolver = $null
        $reader = [System.Xml.XmlReader]::Create((New-Object IO.StringReader($Xml)), $rs)
        try { $doc.Load($reader) } finally { $reader.Close() }
    } catch { return $null }
    $ns = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
    $ns.AddNamespace('a', 'http://www.w3.org/2005/Atom')
    $ns.AddNamespace('yt', 'http://www.youtube.com/xml/schemas/2015')
    $ns.AddNamespace('media', 'http://search.yahoo.com/mrss/')
    $feed = $doc.SelectSingleNode('/a:feed', $ns)
    if (-not $feed) { return $null }
    $cid = [string]$(($feed.SelectSingleNode('yt:channelId', $ns)).InnerText)
    if ($cid -and $cid -notmatch '^UC') { $cid = 'UC' + $cid }
    $out = [ordered]@{ channelId = $(if ($cid -cmatch $script:VidChannelId) { $cid } else { '' }); title = [string]$(($feed.SelectSingleNode('a:title', $ns)).InnerText); entries = @() }
    $out.entries = @(foreach ($e in @($feed.SelectNodes('a:entry', $ns))) {
        $vid = [string]$(($e.SelectSingleNode('yt:videoId', $ns)).InnerText)
        if (-not ($vid -cmatch $script:VidVideoId)) { continue }
        $thumbNode = $e.SelectSingleNode('media:group/media:thumbnail', $ns)
        $thumb = $(if ($thumbNode) { [string]$thumbNode.GetAttribute('url') } else { '' })
        if ($thumb -notmatch '^https://i\d?\.ytimg\.com/') { $thumb = '' }
        $descNode = $e.SelectSingleNode('media:group/media:description', $ns)
        [ordered]@{ id = $vid; title = [string]$(($e.SelectSingleNode('a:title', $ns)).InnerText)
            publishedAt = (ConvertFrom-PantheonVideosIso -Text ([string]$(($e.SelectSingleNode('a:published', $ns)).InnerText)))
            thumb = $thumb; description = (Get-PantheonVideosShort -Text $(if ($descNode) { $descNode.InnerText } else { '' })) }
    })
    return $out
}

function Get-PantheonVideosChannelFile { param($Settings, [string]$Id) return (Join-Path (Get-PantheonVideosDir -Settings $Settings) ('channel-' + $Id + '.json')) }

function Get-PantheonVideosChannelKept {
    # A followed channel's last reading and its checks.
    param($Settings, [string]$Id)
    $k = Read-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id)
    $kept = [ordered]@{ id = $Id; title = ''; checkedAt = [long]0; okAt = [long]0; problem = ''; failures = 0; backoffUntil = [long]0; entries = @() }
    if ($k) { foreach ($p in $k.PSObject.Properties) { if ($kept.Contains($p.Name)) { $kept[$p.Name] = $p.Value } } }
    $kept.entries = @($kept.entries | Where-Object { $null -ne $_ })
    return $kept
}

function Get-PantheonVideosChannelUrl {
    # Where a channel's latest videos are read from (plan 58: the source the lead chose).
    param([string]$Id)
    return ('https://www.youtube.com/feeds/videos.xml?channel_id=' + $Id)
}

function Update-PantheonVideosChannel {
    # Reads one followed channel's latest videos and keeps them. Videos no longer in its list are kept until 30 days
    # after they were last read, then let go. Failures wait 1 hour, then 6, then 24. Returns { id; ok; new; problem }.
    param($Settings, [string]$Id, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $kept = Get-PantheonVideosChannelKept -Settings $Settings -Id $Id
    $kept.checkedAt = $NowMs
    $answer = Invoke-PantheonVideosGet -Settings $Settings -Url (Get-PantheonVideosChannelUrl -Id $Id)
    $read = $null; $bad = ''
    if ($answer.status -eq 404) { $bad = 'YouTube has no channel with this id' }
    elseif ($answer.status -ne 200) { $bad = $(if ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status }) }
    else { $read = ConvertFrom-PantheonVideosFeed -Xml $answer.text; if (-not $read) { $bad = 'The answer was not a list of videos' } }
    $result = [ordered]@{ id = $Id; ok = (-not $bad); new = 0; problem = $bad }
    if ($bad) {
        $kept.failures = [int]$kept.failures + 1
        $kept.backoffUntil = $NowMs + $(switch ([int]$kept.failures) { 1 { 3600000 } 2 { 6 * 3600000 } default { 24 * 3600000 } })
        $kept.problem = $bad
    } else {
        $before = @{}; foreach ($e in @($kept.entries)) { $before[[string]$e.id] = $e }
        $list = New-Object System.Collections.ArrayList
        foreach ($e in @($read.entries)) {
            if (-not $before.ContainsKey($e.id)) { $result.new++ }
            $e.seenAt = $NowMs
            [void]$list.Add($e)
        }
        $now = @{}; foreach ($e in $list) { $now[$e.id] = $true }
        foreach ($e in @($kept.entries)) {
            $seen = $(if ($e.PSObject.Properties.Name -contains 'seenAt') { [long]$e.seenAt } else { 0 })
            if (-not $now.ContainsKey([string]$e.id) -and $NowMs - $seen -lt $script:VidKeepDays * 86400000) { [void]$list.Add($e) }
        }
        $kept.entries = @($list | Select-Object -First 200)
        if ($read.title) { $kept.title = $read.title }
        $kept.failures = 0; $kept.backoffUntil = 0; $kept.problem = ''; $kept.okAt = $NowMs
    }
    Save-PantheonVideosJson -Path (Get-PantheonVideosChannelFile -Settings $Settings -Id $Id) -Data $kept -Depth 6
    return $result
}

function Get-PantheonVideosDue {
    # The followed channels to read now: last read an hour or more ago and not waiting after a failure, oldest first.
    # Force: every channel not read in the last 10 minutes and not waiting.
    param($Settings, $Store, [long]$NowMs, [switch]$Force)
    $gap = $(if ($Force) { 10 * 60000 } else { $script:VidEveryMs })
    $due = @(foreach ($c in @($Store.channels)) {
        $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id
        if ($NowMs - [long]$k.checkedAt -ge $gap -and [long]$k.backoffUntil -le $NowMs) { [pscustomobject]@{ id = $c.id; checkedAt = [long]$k.checkedAt } }
    })
    return @($due | Sort-Object checkedAt | ForEach-Object { $_.id })
}

function Invoke-PantheonVideosStep {
    # One run (the helper's background job): the due channels, one at a time, 20 s apart (none in tests), at most
    # 10 a run, so a long list is spread over the hour.
    param($Settings, [long]$NowMs = 0, [switch]$Force, $Progress = $null, [int]$Most = 10)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $store = Get-PantheonVideosStore -Settings $Settings
    $due = @(Get-PantheonVideosDue -Settings $Settings -Store $store -NowMs $NowMs -Force:$Force | Select-Object -First $Most)
    $results = @()
    $first = $true
    foreach ($id in $due) {
        if (-not $first -and -not $env:PANTHEON_VIDEOS_SOURCE) { Start-Sleep -Milliseconds $script:VidGapMs }
        $first = $false
        if ($Progress) { $Progress.step = 'Channel ' + $id }
        $results += Update-PantheonVideosChannel -Settings $Settings -Id $id -NowMs $NowMs
    }
    $state = [ordered]@{ lastRunAt = $NowMs; results = $results }
    Save-PantheonVideosJson -Path (Join-Path (Get-PantheonVideosDir -Settings $Settings) 'state.json') -Data $state -Depth 6
    return $state
}

function Get-PantheonVideosNextAt {
    param($Settings, $Store)
    $next = [long]::MaxValue
    foreach ($c in @($Store.channels)) { $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id; $next = [Math]::Min($next, [Math]::Max([long]$k.checkedAt + $script:VidEveryMs, [long]$k.backoffUntil)) }
    return $(if ($next -eq [long]::MaxValue) { $null } else { $next })
}

function Add-PantheonVideosChannel {
    # Follow a channel by its id (a link to it, or its id). A handle (@name) cannot be turned into an id without
    # reading YouTube's pages, which its terms forbid: the page asks for the channel id instead, with help.
    param($Settings, [string]$Link, $Tags = @(), [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $p = ConvertFrom-PantheonVideosLink -Text $Link
    if (-not $p) { return [ordered]@{ ok = $false; problem = 'That is not a YouTube channel link or id' } }
    if ($p.kind -eq 'handle' -or $p.kind -eq 'user' -or $p.kind -eq 'custom') { return [ordered]@{ ok = $false; needId = $true; problem = 'Pantheon needs the channel id for this channel (it starts with UC). See "Where do I find a channel id?"' } }
    if ($p.kind -ne 'channel') { return [ordered]@{ ok = $false; problem = 'That is a video link: use "Add a video" for it' } }
    $store = Get-PantheonVideosStore -Settings $Settings
    if (@($store.channels | Where-Object { $_.id -ceq $p.id }).Count) { return [ordered]@{ ok = $false; problem = 'You already follow this channel' } }
    if (@($store.channels).Count -ge $script:VidMaxChannels) { return [ordered]@{ ok = $false; problem = 'You follow 100 channels, the most Pantheon keeps' } }
    $store.channels = @($store.channels) + @([ordered]@{ id = $p.id; title = ''; tags = (Get-PantheonVideosTags -List $Tags); addedAt = $NowMs; starter = $false })
    Save-PantheonVideosStore -Settings $Settings -Store $store
    return [ordered]@{ ok = $true; id = $p.id }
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

function Get-PantheonVideosList {
    # Everything the page shows: the channels (with their names as last read and their checks), every video (the
    # followed channels' latest and those added by a link), the player's tags per video, and when the next check is.
    param($Settings, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonVideosNow }
    $store = Get-PantheonVideosStore -Settings $Settings
    $videos = [ordered]@{}
    $channels = @(foreach ($c in @($store.channels)) {
        $k = Get-PantheonVideosChannelKept -Settings $Settings -Id $c.id
        $name = $(if ($k.title) { [string]$k.title } elseif ($c.title) { $c.title } else { '' })
        foreach ($e in @($k.entries)) {
            if ($videos.Contains([string]$e.id)) { continue }
            $videos[[string]$e.id] = [ordered]@{ id = [string]$e.id; title = [string]$e.title; publishedAt = [long]$e.publishedAt; thumb = [string]$e.thumb; description = [string]$e.description; channelId = $c.id; author = $name; added = $false }
        }
        [ordered]@{ id = $c.id; title = $name; tags = @($c.tags); starter = [bool]$c.starter; checkedAt = [long]$k.checkedAt; okAt = [long]$k.okAt; problem = [string]$k.problem; backoffUntil = [long]$k.backoffUntil; count = @($k.entries).Count }
    })
    foreach ($id in @($store.videos.Keys)) {
        $e = $store.videos[$id]
        if (-not ($e.Contains('added') -and $e.added) -or $videos.Contains($id)) { continue }
        $videos[$id] = [ordered]@{ id = $id; title = $e.added.title; publishedAt = [long]$e.added.addedAt; thumb = ('https://i.ytimg.com/vi/' + $id + '/mqdefault.jpg'); description = ''; channelId = $e.added.channelId; author = $e.added.author; added = $true }
    }
    $mine = [ordered]@{}
    foreach ($id in @($store.videos.Keys)) { $e = $store.videos[$id]; $mine[$id] = [ordered]@{ tags = @($e.tags); declined = @($e.declined); watched = [bool]$e.watched } }
    return [ordered]@{ now = $NowMs; channels = $channels; videos = @($videos.Values); mine = $mine; ownTags = @($store.ownTags); nextAt = (Get-PantheonVideosNextAt -Settings $Settings -Store $store) }
}

Export-ModuleMember -Function Get-PantheonVideosFixtureName, Invoke-PantheonVideosGet, Get-PantheonVideosTags, Get-PantheonVideosStore, Save-PantheonVideosStore,
    Set-PantheonVideosTags, Set-PantheonVideosWatched, ConvertFrom-PantheonVideosLink, Add-PantheonVideosVideo, Remove-PantheonVideosVideo,
    ConvertFrom-PantheonVideosFeed, Get-PantheonVideosChannelKept, Update-PantheonVideosChannel, Get-PantheonVideosDue, Invoke-PantheonVideosStep,
    Add-PantheonVideosChannel, Remove-PantheonVideosChannel, Get-PantheonVideosList
