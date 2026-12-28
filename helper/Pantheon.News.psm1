# Pantheon news (Huginn, plan docs/planning/19-official-news.md, step N-A): DE's official posts, kept on this PC.
#
# Reads:  three forum feeds (RSS): PC Update Notes, Developer Workshops, Announcements; DE's Steam announcements
#         (Steam's public news API, no key); the in-game news list from
#         the world state the helper already caches (no extra request); and, once, older posts within the back-fill
#         window from the Internet Archive's Wayback Machine (the forum's own pages sit behind a bot check that
#         Pantheon does not get past).
# Sends:  plain GET requests with the client name "Pantheon" and nothing about the player. Feeds use ETag /
#         If-Modified-Since. At most one request per feed per 10 minutes; Wayback requests at least 2 s apart.
# Writes: <data>\news\posts\<id>.json (one post: blocks of cleaned text, never the raw page), news\index.json (every
#         post's head line), news\state.json (feed checks, back-off, back-fill progress, last game build seen),
#         news\overrides.json (posts the player let back in or left out). Every request goes to logs\requests.jsonl.
# Refuses: answers that are a bot-check page, feeds that are not RSS, posts over 2,000,000 characters, archived
#         copies without the post's text.
# Tests:  PANTHEON_NEWS_SOURCE = a folder: each URL is read from a file named after it (Get-PantheonNewsFixtureName);
#         <name>.status holds an HTTP status, <name>.etag an ETag that makes a matching request answer 304.
#         PANTHEON_NEWS_GAP_MS = the gap between Wayback requests (default 2000).
# The forum's three feeds (fetch = 'browser'): with "Read the forum through your browser" on (newsBrowser, opt-in),
#         they are read through the player's own browser in one start (Pantheon.NewsBrowser.psm1), because the forum
#         answers plain requests with Cloudflare's check since 2026-12-02. Logged with via = browser. Tests:
#         PANTHEON_NEWS_BROWSER_FAKE (see that module).
#
# The forums' robots.txt content signal (2026-11-23): search=yes, ai-train=no, use=reference. Pantheon reads for the
# player's own reference, links every post to its original and trains nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.NewsBrowser.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Retry.psm1') -Force   # (2026-12-18, update readiness 4) tries again on 5xx and timeouts

$script:NewsUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:NewsAgent = 'Pantheon (personal Warframe companion; reads DE feeds for its user)'
$script:NewsFeeds = @(
    [pscustomobject]@{ key = 'pc-notes'; name = 'PC Update Notes'; kind = 'notes'; fetch = 'browser'
        url = 'https://forums.warframe.com/forum/3-pc-update-notes.xml/'; board = 'https://forums.warframe.com/forum/3-pc-update-notes/' },
    [pscustomobject]@{ key = 'workshop'; name = 'Developer Workshops'; kind = 'workshop'; fetch = 'browser'
        url = 'https://forums.warframe.com/forum/123-developer-workshop-update-notes.xml/'; board = 'https://forums.warframe.com/forum/123-developer-workshop-update-notes/' },
    [pscustomobject]@{ key = 'announcements'; name = 'Announcements'; kind = 'announcement'; fetch = 'browser'
        url = 'https://forums.warframe.com/forum/170-announcements-events.xml/'; board = 'https://forums.warframe.com/forum/170-announcements-events/' },
    # (s59) DE's own copy of the PC update notes and hotfixes on warframe.com, the same text as the forum posts
    # (each page links its forum topic, so a page is kept under that topic's id). The forum's feeds have answered
    # with a bot check since 2026-12-02; this site does not, and its robots.txt allows these pages.
    [pscustomobject]@{ key = 'site-notes'; name = 'Patch Notes (warframe.com)'; kind = 'notes'; type = 'site'
        url = 'https://www.warframe.com/en/patch-notes'; board = 'https://www.warframe.com/en/patch-notes' },
    # (2026-12-13, the owner) DE's announcements on Warframe's Steam page, from Steam's public news API (no key, no
    # account): events, Prime Access, devstreams and update announcements, the same posts as the forum's
    # Announcements board. A post the forum also gave (same title within 3 days) shows once, as the forum's.
    [pscustomobject]@{ key = 'steam'; name = 'Steam announcements'; kind = 'announcement'; type = 'steam'
        url = 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=230410&count=20&maxlength=0&feeds=steam_community_announcements'
        board = 'https://store.steampowered.com/news/app/230410' }
)
$script:SteamPostBase = 'https://store.steampowered.com/news/app/230410/view/'
$script:SteamImageBase = 'https://clan.akamai.steamstatic.com/images'
$script:SitePageBase = 'https://www.warframe.com/en/patch-notes/pc/'
$script:SiteNewPerRun = 6       # pages not kept yet, read per run (newest first)
$script:SiteRecheck = 2         # the newest pages, read again each run: DE adds later hotfixes to the same page
$script:SiteGapMs = 1500        # between two page requests
$script:WaybackCdx = 'https://web.archive.org/cdx/search/cdx'
$script:WaybackAvailable = 'https://archive.org/wayback/available'
$script:WaybackWeb = 'https://web.archive.org/web/'
$script:MaxPostChars = 2000000
$script:MaxAnswerBytes = 16MB
$script:MinFeedGapMs = 10 * 60 * 1000
$script:BoardSnapshots = 12
$script:NewsAlertMs = 36L * 3600000   # an older note is not told of any more (DE's site dates some notes by the day only)
# Announcements that are not about the game (left out unless the player lets one back in) and words that keep one in.
$script:NotGame = '(?i)\b(merch|merchandise|nominat\w*|awards?|cosplay|fan ?art|art showcase|dojo showcase|contests?|community spotlight|survey|hiring|job openings?|charity)\b'
$script:IsGame = '(?i)\b(update|hotfix|maintenance|downtime|servers?|event|operation|rewards?|drops?|prime access|resurgence|devstream|changes?|fix(es)?|known issues|steel path|baro|nightwave|alerts?|tactical)\b'

function Get-PantheonNewsNow { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function Get-PantheonNewsRoot {
    param($Settings)
    $root = Join-Path $Settings.DataRoot 'news'
    $posts = Join-Path $root 'posts'
    if (-not (Test-Path -LiteralPath $posts)) { New-Item -ItemType Directory -Path $posts -Force | Out-Null }
    return $root
}

function Read-PantheonNewsJson {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try { return ([IO.File]::ReadAllText($Path, $script:NewsUtf8) | ConvertFrom-Json) } catch { return $null }
}

function Save-PantheonNewsJson {
    # Written to a .part file first, then moved over the old one: a crash never leaves half a file.
    param([string]$Path, $Data, [int]$Depth = 8)
    $tmp = $Path + '.' + [guid]::NewGuid().ToString('N') + '.part'
    [IO.File]::WriteAllText($tmp, ($Data | ConvertTo-Json -Depth $Depth -Compress), $script:NewsUtf8)
    Move-PantheonFileOver -From $tmp -To $Path
}

function Write-PantheonNewsLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem, [string]$Via = '')
    $dir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $entry = [ordered]@{ at = (Get-PantheonNewsNow); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
    if ($Via) { $entry.via = $Via }
    $line = ($entry | ConvertTo-Json -Compress) + "`n"
    try { [IO.File]::AppendAllText((Join-Path $dir 'requests.jsonl'), $line, $script:NewsUtf8) } catch { Write-Verbose 'the request was not noted' }   # a full disk: what was read still counts
}

function Get-PantheonNewsFixtureName {
    # The file a test folder holds for a URL: scheme dropped, every other character but letters, digits, '.', '-'
    # turned into '_'; a name over 80 characters keeps its first 40 and adds 16 hex digits of the URL's SHA-256
    # (short enough for Windows' 260-character path limit wherever the repo is checked out).
    param([string]$Url)
    $name = ($Url -replace '^https?://', '') -replace '[^A-Za-z0-9.\-]', '_'
    if ($name.Length -gt 80) {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $hex = -join ($sha.ComputeHash($script:NewsUtf8.GetBytes($Url)) | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
        $name = $name.Substring(0, 40) + '_' + $hex
    }
    return $name
}

function Test-PantheonNewsBotPage {
    param([string]$Text)
    if (-not $Text) { return $false }
    $head = $Text.Substring(0, [Math]::Min(4000, $Text.Length))
    return ($head -match '(?i)<title>\s*Just a moment|challenges\.cloudflare\.com|cf-chl-|Attention Required!')
}

function Invoke-PantheonNewsGet {
    # One GET. Returns { status, text, etag, lastModified, problem }. 304 = unchanged (text empty).
    param($Settings, [string]$Url, [string]$Etag = '', [string]$LastModified = '')
    $source = $env:PANTHEON_NEWS_SOURCE
    if ($source) {
        $name = Get-PantheonNewsFixtureName -Url $Url
        $file = Join-Path $source $name
        $result = [pscustomobject]@{ status = 404; text = ''; etag = ''; lastModified = ''; problem = 'not found' }
        if (Test-Path -LiteralPath ($file + '.status')) {
            $result.status = [int]([IO.File]::ReadAllText($file + '.status').Trim()); $result.problem = 'refused'
        } elseif (Test-Path -LiteralPath $file -PathType Leaf) {
            $tag = $(if (Test-Path -LiteralPath ($file + '.etag')) { [IO.File]::ReadAllText($file + '.etag').Trim() } else { '' })
            if ($tag -and $Etag -eq $tag) { $result.status = 304; $result.etag = $tag; $result.problem = '' }
            else { $result.status = 200; $result.text = [IO.File]::ReadAllText($file, $script:NewsUtf8); $result.etag = $tag; $result.problem = '' }
        }
        Write-PantheonNewsLog -Settings $Settings -Url ('file:' + $name) -Ok ($result.status -lt 400) -Bytes $result.text.Length -Problem $result.problem
        return $result
    }
    # (2026-12-18, update readiness 4) A 5xx answer or no answer in time is tried again (the 'news' waits: 2 and 6 s);
    # a 403 (the forum's bot check), a 404 or a 304 never is.
    $result = Invoke-PantheonWithRetry -Kind 'news' -Action { Invoke-PantheonNewsGetOnce -Url $Url -Etag $Etag -LastModified $LastModified } -RetryIf {
        param($r) ($r.status -ge 500 -and $r.status -le 599) -or ($r.status -eq 0 -and [string]$r.problem -match '(?i)timed? ?out|connection was closed|unable to connect|underlying connection') }
    Write-PantheonNewsLog -Settings $Settings -Url $Url -Ok ($result.status -ge 200 -and $result.status -lt 400) -Bytes $result.text.Length -Problem $result.problem
    return $result
}

function Invoke-PantheonNewsGetOnce {
    # One GET to the network, as Invoke-PantheonNewsGet asks it: { status, text, etag, lastModified, problem }.
    param([string]$Url, [string]$Etag = '', [string]$LastModified = '')
    $result = [pscustomobject]@{ status = 0; text = ''; etag = ''; lastModified = ''; problem = '' }
    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Method = 'GET'
        $req.UserAgent = $script:NewsAgent
        $req.Timeout = 30000
        $req.ReadWriteTimeout = 60000
        $req.AllowAutoRedirect = $true
        $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
        if ($Etag) { $req.Headers['If-None-Match'] = $Etag }
        if ($LastModified) { try { $req.IfModifiedSince = [DateTime]::Parse($LastModified, [Globalization.CultureInfo]::InvariantCulture) } catch { } }
        $resp = $req.GetResponse()
        try {
            $result.status = [int]$resp.StatusCode
            $result.etag = [string]$resp.Headers['ETag']
            $result.lastModified = [string]$resp.Headers['Last-Modified']
            $stream = $resp.GetResponseStream()
            $buffer = New-Object IO.MemoryStream
            $chunk = New-Object byte[] 65536
            $whole = [System.Diagnostics.Stopwatch]::StartNew()
            while (($n = $stream.Read($chunk, 0, $chunk.Length)) -gt 0) {
                $buffer.Write($chunk, 0, $n)
                if ($buffer.Length -gt $script:MaxAnswerBytes) { throw 'The answer was unexpectedly large' }
                if ($whole.ElapsedMilliseconds -gt 180000) { throw 'The answer took too long' }   # a server that sends a little now and then would hold this work for ever
            }
            $result.text = $script:NewsUtf8.GetString($buffer.ToArray())
        } finally { $resp.Close() }
    } catch [System.Net.WebException] {
        $r = $_.Exception.Response
        if ($r) { try { $result.status = [int]$r.StatusCode } catch { }; try { $r.Close() } catch { } }
        $result.problem = $(if ($result.status -eq 304) { '' } else { $_.Exception.Message })
    } catch { $result.problem = [string]$_.Exception.Message }
    return $result
}

# ---------------------------------------------------------------------------------------------------------------
# Text

function ConvertFrom-PantheonNewsHtml {
    # A post's HTML as blocks: { t = 'h' | 'p' | 'li' | 'img'; x = text } ('img' carries the picture's address in
    # x; the page shows it as a link and never loads it). A paragraph that is all bold and short counts as a
    # heading: DE writes section titles that way.
    param([string]$Html)
    if (-not $Html) { return @() }
    $h = [regex]::Replace($Html, '(?is)<script\b.*?</script>|<style\b.*?</style>|<!--.*?-->', ' ')
    $h = [regex]::Replace($h, '(?is)<img\b[^>]*?\bsrc\s*=\s*["'']([^"'']+)["''][^>]*>', '<p>[[img:$1]]</p>')
    $parts = [regex]::Split($h, '(?i)(</?(?:p|div|h[1-6]|li|ul|ol|blockquote|br|tr|table|section|article)\b[^>]*>)')
    $blocks = New-Object System.Collections.ArrayList
    $kind = 'p'
    $flush = {
        param($chunk, $k)
        if (-not $chunk) { return }
        $img = [regex]::Match($chunk, '\[\[img:([^\]]+)\]\]')
        if ($img.Success) {
            $src = [System.Net.WebUtility]::HtmlDecode($img.Groups[1].Value)
            if ($src -match '^https?://') { [void]$blocks.Add([ordered]@{ t = 'img'; x = $src }) }
            return
        }
        $text = [System.Net.WebUtility]::HtmlDecode(([regex]::Replace($chunk, '<[^>]+>', ' ')))
        $text = ([regex]::Replace($text, '[\s ]+', ' ')).Trim()
        if (-not $text) { return }
        $t = $k
        if ($t -eq 'p' -and $text.Length -le 120) {
            $bold = (@([regex]::Matches($chunk, '(?is)<(strong|b)\b[^>]*>(.*?)</\1>') | ForEach-Object { [regex]::Replace($_.Groups[2].Value, '<[^>]+>', ' ') }) -join ' ')
            $bold = ([regex]::Replace([System.Net.WebUtility]::HtmlDecode($bold), '[\s ]+', ' ')).Trim()
            if ($bold -and $bold -eq $text) { $t = 'h' }
        }
        [void]$blocks.Add([ordered]@{ t = $t; x = $text })
    }
    $chunk = ''
    foreach ($part in $parts) {
        if ($part -match '^(?i)<(/?)(p|div|h[1-6]|li|ul|ol|blockquote|br|tr|table|section|article)\b') {
            if ($chunk.Trim()) { & $flush $chunk $kind }   # (between most tags there is nothing: a call costs memory all the same)
            $chunk = ''
            $closing = $Matches[1] -eq '/'
            $tag = $Matches[2].ToLowerInvariant()
            if (-not $closing) {
                if ($tag -match '^h[1-6]$') { $kind = 'h' } elseif ($tag -eq 'li') { $kind = 'li' } elseif ($tag -ne 'br') { $kind = 'p' }
            } elseif ($tag -match '^h[1-6]$|^li$') { $kind = 'p' }
            if ($blocks.Count -ge 20000) { break }
            continue
        }
        $chunk += $part
    }
    & $flush $chunk $kind
    return @($blocks)
}

# (2026-12-17) A forum post's own markup, cleaned, so Huginn can show it as the forum does (the forum is Invision
# Community 4: the post sits in div.ipsType_richText and its theme's stylesheets style it). Rebuilt from a short list
# of tags and attributes: no scripts, forms or event handlers; links only to http(s); a style attribute keeps only
# colours, sizes, weight and alignment, never url(). Pictures, DE's own videos and YouTube players (the only frames
# kept, as youtube-nocookie.com) keep their addresses: they are loaded from there only while Huginn shows the post
# (2026-12-17), never fetched or kept by Pantheon.
# Unclosed tags are closed and stray closing tags dropped, so the markup is whole on its own.
$script:MarkupTags = @{}
foreach ($t in 'p br hr strong b em i u s strike del ins sub sup small span div ul ol li h1 h2 h3 h4 h5 h6 blockquote pre code a table thead tbody tfoot tr th td caption img video audio source' -split ' ') { $script:MarkupTags[$t] = $true }
$script:MarkupVoid = @{ br = $true; hr = $true; img = $true; source = $true }
$script:MarkupDrop = 'script|style|iframe|object|embed|noscript|template|svg|math|form|select|textarea|button|canvas|head|title'
$script:MarkupStyles = @{}
foreach ($t in 'color background-color font-size font-weight font-style text-align text-decoration margin-left padding-left' -split ' ') { $script:MarkupStyles[$t] = $true }
$script:MaxMarkupChars = 4000000

function ConvertTo-PantheonNewsMarkupUrl {
    param([string]$Url, [string]$Base)
    $u = [System.Net.WebUtility]::HtmlDecode($Url).Trim()
    if ($u.StartsWith('//')) { $u = 'https:' + $u }
    elseif ($u.StartsWith('/')) { $u = $Base + $u }
    if ($u -notmatch '^https?://[^\s"''<>]+$') { return '' }
    return $u
}

function ConvertTo-PantheonNewsMarkup {
    param([string]$Html, [string]$Base = 'https://forums.warframe.com')
    if (-not $Html) { return '' }
    $h = [regex]::Replace($Html, '(?s)<!--.*?(-->|$)', '')
    # YouTube players (the forum embeds them as youtube-nocookie.com frames) are set aside before frames are dropped.
    $videos = New-Object System.Collections.ArrayList
    $h = [regex]::Replace($h, '(?is)<iframe\b((?:[^>"'']|"[^"]*"|''[^'']*'')*)>(?:.*?</iframe\s*>)?', [System.Text.RegularExpressions.MatchEvaluator]{
        param($fm)
        $yt = [regex]::Match($fm.Groups[1].Value, '(?i)\b(?:data-embed-src|src)\s*=\s*["'']https?://(?:www\.)?youtube(?:-nocookie)?\.com/embed/([A-Za-z0-9_-]{6,20})')
        if (-not $yt.Success) { return '' }
        $tm = [regex]::Match($fm.Groups[1].Value, '(?i)\btitle\s*=\s*(?:"([^"]*)"|''([^'']*)'')')
        $title = $(if ($tm.Success) { [System.Net.WebUtility]::HtmlDecode($tm.Groups[1].Value + $tm.Groups[2].Value) } else { 'Video' })
        [void]$videos.Add(@($yt.Groups[1].Value, $title))
        return ('[[pantheon-video:' + ($videos.Count - 1) + ']]')
    })
    $h = [regex]::Replace($h, "(?is)<($($script:MarkupDrop))\b[^>]*>.*?</\1\s*>", '')
    $h = [regex]::Replace($h, "(?is)</?($($script:MarkupDrop))\b[^>]*>", '')
    $enc = { param($s) [System.Net.WebUtility]::HtmlEncode([System.Net.WebUtility]::HtmlDecode($s)) }
    $sb = New-Object System.Text.StringBuilder
    $stack = New-Object System.Collections.Generic.List[string]
    $pos = 0
    foreach ($m in [regex]::Matches($h, '<(/?)([A-Za-z][A-Za-z0-9]*)\b((?:[^>"'']|"[^"]*"|''[^'']*'')*)>')) {
        if ($m.Index -gt $pos) { [void]$sb.Append($h.Substring($pos, $m.Index - $pos).Replace('<', '&lt;').Replace('>', '&gt;')) }
        $pos = $m.Index + $m.Length
        $name = $m.Groups[2].Value.ToLowerInvariant()
        if (-not $script:MarkupTags.ContainsKey($name)) { continue }
        if ($m.Groups[1].Value) {
            $at = $stack.LastIndexOf($name)
            if ($at -lt 0) { continue }
            for ($k = $stack.Count - 1; $k -ge $at; $k--) { [void]$sb.Append('</' + $stack[$k] + '>'); $stack.RemoveAt($k) }
            continue
        }
        $attrs = @{}
        foreach ($a in [regex]::Matches($m.Groups[3].Value, '([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|''([^'']*)''|([^\s"''=<>`]+)))?')) {
            $v = $(if ($a.Groups[2].Success) { $a.Groups[2].Value } elseif ($a.Groups[3].Success) { $a.Groups[3].Value } else { $a.Groups[4].Value })
            $attrs[$a.Groups[1].Value.ToLowerInvariant()] = $v
        }
        if ($name -eq 'img') {
            $src = ''
            foreach ($k in 'data-src', 'src') { if (-not $src -and $attrs.ContainsKey($k)) { $src = ConvertTo-PantheonNewsMarkupUrl -Url $attrs[$k] -Base $Base } }
            if (-not $src) { continue }
            $alt = $(if ($attrs.ContainsKey('alt')) { [System.Net.WebUtility]::HtmlDecode($attrs['alt']).Trim() } else { '' })
            if ($alt.Length -gt 200) { $alt = $alt.Substring(0, 200) }
            [void]$sb.Append('<img class="ipsImage" src="' + [System.Net.WebUtility]::HtmlEncode($src) + '" alt="' + [System.Net.WebUtility]::HtmlEncode($alt) + '" loading="lazy" referrerpolicy="no-referrer">')
            continue
        }
        $out = '<' + $name
        if ($attrs.ContainsKey('class')) {
            $cls = @(($attrs['class'] -split '\s+') | Where-Object { $_ -match '^[A-Za-z][A-Za-z0-9_-]{0,60}$' })
            if ($cls.Count) { $out += ' class="' + ($cls -join ' ') + '"' }
        }
        if ($attrs.ContainsKey('style')) {
            $keep = @()
            foreach ($decl in ([System.Net.WebUtility]::HtmlDecode($attrs['style']) -split ';')) {
                $kv = $decl -split ':', 2
                if ($kv.Count -ne 2) { continue }
                $prop = $kv[0].Trim().ToLowerInvariant(); $val = $kv[1].Trim()
                if ($script:MarkupStyles.ContainsKey($prop) -and $val -match '^[#A-Za-z0-9 .,%()+-]{1,80}$' -and $val -notmatch '(?i)url|expression|image|var\(') { $keep += $prop + ':' + $val }
            }
            if ($keep.Count) { $out += ' style="' + [System.Net.WebUtility]::HtmlEncode($keep -join ';') + '"' }
        }
        if ($name -eq 'a') {
            $href = $(if ($attrs.ContainsKey('href')) { ConvertTo-PantheonNewsMarkupUrl -Url $attrs['href'] -Base $Base } else { '' })
            if ($href) { $out += ' href="' + [System.Net.WebUtility]::HtmlEncode($href) + '" target="_blank" rel="noopener noreferrer"' }
        }
        if ($name -eq 'video' -or $name -eq 'audio') {
            # (2026-12-17) A little of the video (its size, length and first frame) is fetched when the post is shown.
            $out += ' controls preload="metadata"'
            foreach ($k in 'src', 'poster') { if ($attrs.ContainsKey($k)) { $u = ConvertTo-PantheonNewsMarkupUrl -Url $attrs[$k] -Base $Base; if ($u) { $out += ' ' + $k + '="' + [System.Net.WebUtility]::HtmlEncode($u) + '"' } } }
        }
        if ($name -eq 'source') {
            $u = $(if ($attrs.ContainsKey('src')) { ConvertTo-PantheonNewsMarkupUrl -Url $attrs['src'] -Base $Base } else { '' })
            if (-not $u) { continue }
            $out += ' src="' + [System.Net.WebUtility]::HtmlEncode($u) + '"'
            if ($attrs.ContainsKey('type') -and $attrs['type'] -match '^(video|audio)/[a-z0-9.+-]{1,30}$') { $out += ' type="' + $attrs['type'] + '"' }
        }
        foreach ($k in 'colspan', 'rowspan', 'start') { if ($attrs.ContainsKey($k) -and $attrs[$k] -match '^\d{1,3}$') { $out += ' ' + $k + '="' + $attrs[$k] + '"' } }
        [void]$sb.Append($out + '>')
        if (-not $script:MarkupVoid.ContainsKey($name)) { $stack.Add($name) }
    }
    if ($pos -lt $h.Length) { [void]$sb.Append($h.Substring($pos).Replace('<', '&lt;').Replace('>', '&gt;')) }
    for ($k = $stack.Count - 1; $k -ge 0; $k--) { [void]$sb.Append('</' + $stack[$k] + '>') }
    $s = $sb.ToString().Trim()
    $s = [regex]::Replace($s, '\[\[pantheon-video:(\d{1,4})\]\]', [System.Text.RegularExpressions.MatchEvaluator]{
        param($vm)
        $i = [int]$vm.Groups[1].Value
        if ($i -ge $videos.Count) { return '' }
        return ('<span class="pantheonVideo"><iframe src="https://www.youtube-nocookie.com/embed/' + $videos[$i][0] + '" title="' + [System.Net.WebUtility]::HtmlEncode($videos[$i][1]) +
            '" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></span>')
    })
    if ($s.Length -gt $script:MaxMarkupChars) { return '' }
    return $s
}

# (2026-12-17) The forum's theme stylesheets (media.invisioncic.com/<community>/css_built_<n>/<hash>_<name>.css, as
# every forum page links them), kept in news\forum-style so a post's markup looks as on the forum. Each file's name
# carries its content's hash, so the same links mean the same files: they are fetched again only when DE's theme
# changes. Plain requests: the stylesheets are not behind the forum's check.
$script:MaxStyleFiles = 12
$script:MaxStyleBytes = 2MB

function Get-PantheonForumStyleLinks {
    param([string]$Html)
    $out = New-Object System.Collections.ArrayList
    $seen = @{}
    if (-not $Html) { return @() }
    foreach ($m in [regex]::Matches($Html, '(?i)<link\s+rel=[''"]stylesheet[''"]\s+href=[''"](//media\.invisioncic\.com/[A-Za-z0-9_]{1,40}/css_built_\d{1,4}/[0-9a-f]{32}_([a-z_]{1,40})\.css)(?:\?v=[0-9a-f]{1,40})?[''"]')) {
        $name = $m.Groups[2].Value + '.css'
        if ($seen.ContainsKey($name)) { continue }
        $seen[$name] = $true
        [void]$out.Add([pscustomobject]@{ url = 'https:' + $m.Groups[1].Value; name = $name })
        if ($out.Count -ge $script:MaxStyleFiles) { break }
    }
    return @($out)
}

function Get-PantheonForumStyle {
    param($Settings)
    $s = Read-PantheonNewsJson -Path (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'forum-style\style.json')
    if (-not $s -or -not ($null -ne $s.PSObject.Properties['files'])) { return $null }
    return $s
}

function Get-PantheonForumStyleFile {
    param($Settings, [string]$Name)
    if ($Name -notmatch '^[a-z_]{1,40}\.css$') { return $null }
    $s = Get-PantheonForumStyle -Settings $Settings
    if (-not $s -or @($s.files) -notcontains $Name) { return $null }
    $path = Join-Path (Get-PantheonNewsRoot -Settings $Settings) ('forum-style\' + $Name)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    return $path
}

function Update-PantheonForumStyle {
    # From a forum page just read: keeps its theme's stylesheets when they are new. Returns 'none' (the page links
    # none), 'same', 'kept' or the problem (the old files are kept then).
    param($Settings, [string]$Html, [long]$NowMs)
    $links = @(Get-PantheonForumStyleLinks -Html $Html)
    if (-not $links.Count) { return 'none' }
    $root = Get-PantheonNewsRoot -Settings $Settings
    $dir = Join-Path $root 'forum-style'
    $kept = Get-PantheonForumStyle -Settings $Settings
    $key = ($links | ForEach-Object { $_.url }) -join '|'
    if ($kept -and (((@($kept.links) | ForEach-Object { $_.url }) -join '|') -eq $key) -and -not @($links | Where-Object { -not (Test-Path -LiteralPath (Join-Path $dir $_.name)) }).Count) { return 'same' }
    $got = @{}
    foreach ($l in $links) {
        $a = Invoke-PantheonNewsGet -Settings $Settings -Url $l.url
        if ([int]$a.status -ne 200 -or -not $a.text -or $a.text.Length -gt $script:MaxStyleBytes -or $a.text -match '(?i)<!doctype|<html') {
            return ('The forum''s stylesheet ' + $l.name + ' could not be read' + $(if ($a.problem) { ': ' + $a.problem } else { '' }))
        }
        $got[$l.name] = $a.text
    }
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    foreach ($n in $got.Keys) { [IO.File]::WriteAllText((Join-Path $dir $n), $got[$n], $script:NewsUtf8) }
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter '*.css')) { if (-not $got.ContainsKey($f.Name)) { Remove-Item -LiteralPath $f.FullName -Force } }
    Save-PantheonNewsJson -Path (Join-Path $dir 'style.json') -Data ([ordered]@{ at = $NowMs; links = @($links); files = @($links | ForEach-Object { $_.name }) })
    return 'kept'
}

function New-PantheonNewsView {
    # The page Huginn shows a forum post's markup in (a frame of its own, under its own content policy): the
    # forum's kept stylesheets, then the post in the forum's own box. $null when the post has no markup.
    param($Settings, [string]$Id, [string]$Copy = '')
    $path = Get-PantheonNewsPostFile -Settings $Settings -Id $Id -Copy $Copy
    if (-not $path) { return $null }
    $post = Read-PantheonNewsJson -Path $path
    if (-not $post -or -not ($null -ne $post.PSObject.Properties['markup']) -or -not $post.markup) { return $null }
    $style = Get-PantheonForumStyle -Settings $Settings
    $links = $(if ($style) { (@($style.files) | ForEach-Object { '<link rel="stylesheet" href="/forumstyle?file=' + $_ + '">' }) -join "`n" } else { '' })
    $own = 'html,body{background:#fff !important;background-image:none !important;margin:0;min-height:0 !important}' +
        'body{padding:16px 20px;font-family:"Open Sans",Helvetica,Arial,sans-serif;color:#353c41;font-size:14px;line-height:1.6}' +
        'img{max-width:100%;height:auto}.pantheonVideo{display:block;max-width:640px;margin:8px 0}' +
        '.pantheonVideo iframe{display:block;width:100%;aspect-ratio:16/9;height:auto;border:0}video{max-width:100%;height:auto}'
    # Markup kept before 2026-12-17 had preload="none" and showed no frame. DE's clips fade in from black, so a video's
    # still frame (and its start) is taken from 1 s in: #t=1 on each source of a video, not of an audio.
    $markup = ([string]$post.markup).Replace(' controls preload="none"', ' controls preload="metadata"')
    $markup = [regex]::Replace($markup, '(?s)<video\b.*?</video>', {
            param($m) [regex]::Replace($m.Value, '((?:<source|<video\b[^>]*?) src="https://[^"#]+)"', '$1#t=1"') })
    return ("<!DOCTYPE html>`n<html lang=`"en`" dir=`"ltr`"><head><meta charset=`"utf-8`"><title>" + [System.Net.WebUtility]::HtmlEncode([string]$post.title) + "</title>`n" +
        $links + "`n<style>" + $own + "</style></head>`n<body class=`"ipsApp ipsApp_front`"><div data-role=`"commentContent`" class=`"ipsType_normal ipsType_richText ipsContained`">`n" +
        $markup + "`n</div></body></html>")
}

function Get-PantheonNewsVersions {
    # "Iceblade of Narin: The Icebind: Hotfix 44.1.4 + 44.1.4.1" -> 44.1.4, 44.1.4.1; "Update 44: ..." -> 44.
    param([string]$Title)
    $out = @([regex]::Matches($Title, '\b\d{2,3}(?:\.\d{1,3}){1,3}\b') | ForEach-Object { $_.Value })
    if (-not $out.Count) {
        $m = [regex]::Match($Title, '(?i)\bUpdate\s+(\d{2,3})\b')
        if ($m.Success) { $out = @($m.Groups[1].Value) }
    }
    return @($out | Select-Object -Unique)
}

function Get-PantheonNewsKind {
    param([string]$FeedKind, [string]$Title)
    if ($FeedKind -eq 'notes') {
        if ($Title -match '(?i)\bhotfix\b') { return 'hotfix' }
        if ($Title -match '(?i)\bupdate\s+\d') { return 'update' }
        return 'notes'
    }
    return $FeedKind
}

$script:Months = @{ january = 1; february = 2; march = 3; april = 4; may = 5; june = 6; july = 7; august = 8; september = 9; october = 10; november = 11; december = 12 }

function Get-PantheonNewsAnnounced {
    # Dates and times written in a post ("September 23rd at 11:30am ET", "November 2 at 3 p.m. ET", "October 15").
    # Returns @({ at (unix ms, UTC), hasTime, text }), only from a day before the post on, at most 20. A year left
    # out is the post's year, or the next one when that lands within 120 days of the post (else the date is past). ET is
    # America/New_York with its summer time; PT likewise; a time with no zone is read as ET, DE's usual zone.
    param([string]$Text, [long]$PostedMs)
    $out = New-Object System.Collections.ArrayList
    if (-not $Text) { return @() }
    $posted = [DateTimeOffset]::FromUnixTimeMilliseconds($PostedMs).UtcDateTime
    $rx = '(?i)\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:\s*(?:at|@|,)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)\s*(ET|EDT|EST|PT|PDT|PST|UTC|GMT)?)?'
    $seen = @{}
    foreach ($m in [regex]::Matches($Text, $rx)) {
        $month = $script:Months[$m.Groups[1].Value.ToLowerInvariant()]
        $day = [int]$m.Groups[2].Value
        $year = $(if ($m.Groups[3].Success) { [int]$m.Groups[3].Value } else { $posted.Year })
        try { [void](New-Object DateTime ($year, $month, $day)) } catch { continue }
        $hasTime = $m.Groups[4].Success
        $hour = 0; $minute = 0
        if ($hasTime) {
            $hour = [int]$m.Groups[4].Value % 12
            if ($m.Groups[6].Value -match '(?i)^p') { $hour += 12 }
            if ($m.Groups[5].Success) { $minute = [int]$m.Groups[5].Value }
        }
        $zoneWord = $(if ($m.Groups[7].Success) { $m.Groups[7].Value.ToUpperInvariant() } else { 'ET' })
        $toUtc = {
            param($y)
            $local = New-Object DateTime ($y, $month, $day, $hour, $minute, 0, [DateTimeKind]::Unspecified)
            if (-not $hasTime) { return (New-Object DateTime ($y, $month, $day, 0, 0, 0, [DateTimeKind]::Utc)) }
            switch -Regex ($zoneWord) {
                '^(UTC|GMT)$' { return [DateTime]::SpecifyKind($local, [DateTimeKind]::Utc) }
                '^P' { return [TimeZoneInfo]::ConvertTimeToUtc($local, [TimeZoneInfo]::FindSystemTimeZoneById('Pacific Standard Time')) }
                default { return [TimeZoneInfo]::ConvertTimeToUtc($local, [TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time')) }
            }
        }
        $utc = & $toUtc $year
        if (-not $m.Groups[3].Success -and $utc -lt $posted.AddDays(-60)) {
            # "January 5" in a December post is next year; "July 4" in a November post is the past one (skipped below).
            try { $next = & $toUtc ($year + 1) } catch { continue }
            if ($next -le $posted.AddDays(120)) { $utc = $next }
        }
        if ($utc -lt $posted.Date.AddDays(-1)) { continue }
        $at = ([DateTimeOffset]$utc).ToUnixTimeMilliseconds()
        $key = '{0}|{1}' -f $at, $hasTime
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        [void]$out.Add([ordered]@{ at = $at; hasTime = [bool]$hasTime; text = $m.Value.Trim() })
        if ($out.Count -ge 20) { break }
    }
    return @($out)
}

function Get-PantheonNewsRelevance {
    # Announcements only: is it about the game? Returns @{ relevant; why }. Everything else is relevant.
    param([string]$Kind, [string]$Title)
    if ($Kind -ne 'announcement') { return @{ relevant = $true; why = '' } }
    $not = [regex]::Match($Title, $script:NotGame)
    if ($not.Success -and -not [regex]::IsMatch($Title, $script:IsGame)) { return @{ relevant = $false; why = 'not about the game ("' + $not.Value + '")' } }
    return @{ relevant = $true; why = '' }
}

function Get-PantheonNewsTopicId {
    param([string]$Url)
    $m = [regex]::Match([string]$Url, 'forums\.warframe\.com/topic/(\d{1,10})-')
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

function New-PantheonNewsPost {
    # One post record. Source: a feed key, 'world' or 'wayback'. Blocks are cleaned text; textHash shows edits.
    param([string]$Id, [string]$Source, [string]$SourceName, [string]$FeedKind, [string]$Title, [string]$Link, [long]$PublishedAt,
        $Blocks, [string]$Via, [long]$NowMs, [long]$ArchivedAt = 0, $Extra = $null, [string]$Html = '')
    $Title = ([regex]::Replace([System.Net.WebUtility]::HtmlDecode($Title), '\s+', ' ')).Trim()
    if ($Title.Length -gt 300) { $Title = $Title.Substring(0, 300) }
    $kind = Get-PantheonNewsKind -FeedKind $FeedKind -Title $Title
    $text = (@($Blocks | Where-Object { $_.t -ne 'img' } | ForEach-Object { $_.x }) -join "`n")
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = -join ($sha.ComputeHash($script:NewsUtf8.GetBytes($Title + "`n" + $text)) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
    $rel = Get-PantheonNewsRelevance -Kind $kind -Title $Title
    $post = [ordered]@{
        id = $Id; source = $Source; sourceName = $SourceName; kind = $kind; title = $Title; link = $Link
        publishedAt = $PublishedAt; versions = @(Get-PantheonNewsVersions -Title $Title); via = $Via
        archivedAt = $(if ($ArchivedAt -gt 0) { $ArchivedAt } else { $null }); fetchedAt = $NowMs; firstSeenAt = $NowMs; editedAt = $null
        relevant = $rel.relevant; relevanceWhy = $rel.why
        announced = @(Get-PantheonNewsAnnounced -Text ($Title + "`n" + $text) -PostedMs $PublishedAt)
        chars = $text.Length; textHash = $hash; blocks = @($Blocks)
    }
    # (2026-12-17) A forum post's own markup, cleaned (ConvertTo-PantheonNewsMarkup), for the forum's look.
    if ($Html) { $markup = ConvertTo-PantheonNewsMarkup -Html $Html; if ($markup) { $post['hasMarkup'] = $true; $post['markup'] = $markup } }
    if ($Extra) { foreach ($k in $Extra.Keys) { $post[$k] = $Extra[$k] } }
    return $post
}

function Add-PantheonNewsMarkup {
    # (2026-12-17) A post kept before its markup was: the same text read again brings its markup, added without
    # counting as an edit. True when the file changed.
    param([string]$Path, $Post)
    if (-not ($Post -is [System.Collections.IDictionary]) -or -not $Post.Contains('markup')) { return $false }
    $was = Read-PantheonNewsJson -Path $Path
    if (-not $was -or ($null -ne $was.PSObject.Properties['markup'] -and $was.markup -eq $Post.markup)) { return $false }
    $was | Add-Member -NotePropertyName hasMarkup -NotePropertyValue $true -Force
    $was | Add-Member -NotePropertyName markup -NotePropertyValue $Post.markup -Force
    Save-PantheonNewsJson -Path $Path -Data $was
    return $true
}

$script:MaxEarlier = 10

function Save-PantheonNewsEarlier {
    # (2026-12-17) A forum post DE edits keeps the version the edit replaces, beside it: <id>.v<n>.json, or
    # <id>.forum.v<n>.json for the forum's copy of a warframe.com note. Each is listed in the head line's earlier
    # (oldest first; of: which copy it was; from: when that version was posted or edited; until: when the edit was
    # read), and Huginn shows it on a tab of its own. At most 10 for a post: the oldest goes first. The same text read
    # again, or its markup added, is no edit and keeps no version. Returns the new list.
    param([string]$Root, [string]$Id, [string]$Path, [switch]$Side, $Earlier, [long]$NowMs)
    $list = New-Object System.Collections.ArrayList
    foreach ($e in @($Earlier)) { if ($e -and $e.copy) { [void]$list.Add([ordered]@{ copy = [string]$e.copy; n = [int]$e.n; of = [string]$e.of; from = $e.from; until = $e.until }) } }
    if ($Id -notmatch '^forum-\d{1,10}$') { return @($list) }
    $was = Read-PantheonNewsJson -Path $Path
    if (-not $was) { return @($list) }
    $n = 1; foreach ($e in $list) { if ($e.n -ge $n) { $n = $e.n + 1 } }
    $copy = $(if ($Side) { 'forum.v' } else { 'v' }) + $n
    Copy-Item -LiteralPath $Path -Destination (Join-Path $Root ('posts\' + $Id + '.' + $copy + '.json')) -Force
    [void]$list.Add([ordered]@{ copy = $copy; n = $n; of = $(if ($was.via -eq 'site') { 'site' } else { 'forum' })
            from = $(if ($was.editedAt) { $was.editedAt } else { $was.publishedAt }); until = $NowMs })
    while ($list.Count -gt $script:MaxEarlier) {
        $gone = $list[0]; $list.RemoveAt(0)
        try { Remove-Item -LiteralPath (Join-Path $Root ('posts\' + $Id + '.' + $gone.copy + '.json')) -Force -ErrorAction Stop } catch { }
    }
    return @($list)   # (callers wrap it in @(): one version comes back as one item)
}

function Get-PantheonNewsEarlierOf {
    param($Head)
    if ($Head -and $null -ne $Head.PSObject.Properties['earlier'] -and $Head.earlier) { return @($Head.earlier) }
    return @()
}

function Save-PantheonNewsPost {
    # Keeps a post. Returns 'new', 'edited' (the text changed since it was kept), 'same', or 'kept' (a feed copy is
    # never replaced by an archived copy). Posts over 2,000,000 characters are refused ('refused').
    param($Settings, $Post, [long]$NowMs)
    if ([long]$Post.chars -gt $script:MaxPostChars) { return 'refused' }
    $root = Get-PantheonNewsRoot -Settings $Settings
    $path = Join-Path $root ('posts\' + $Post.id + '.json')
    $headPath = Join-Path $root ('posts\' + $Post.id + '.head.json')
    $old = Read-PantheonNewsJson -Path $headPath
    $status = 'new'
    # (2026-12-17) A note DE posts both on warframe.com and on the forum is one post with two copies: the site's
    # page is the post (<id>.json), the forum's copy is kept beside it (<id>.forum.json), and Huginn shows each on
    # its own tab. The head line's copies says which are kept.
    $forumPath = Join-Path $root ('posts\' + $Post.id + '.forum.json')
    if ($old) {
        if ($Post.via -ne 'site' -and $old.via -eq 'site') {
            if ($Post.via -eq 'wayback' -and (Test-Path -LiteralPath $forumPath)) { return 'kept' }
            $side = Read-PantheonNewsJson -Path $forumPath
            if ($side -and $side.textHash -eq $Post.textHash) {
                [void](Add-PantheonNewsMarkup -Path $forumPath -Post $Post)
                return 'same'
            }
            if ($side) { $old | Add-Member -NotePropertyName earlier -NotePropertyValue @(Save-PantheonNewsEarlier -Root $root -Id $Post.id -Path $forumPath -Side -Earlier (Get-PantheonNewsEarlierOf -Head $old) -NowMs $NowMs) -Force }
            Save-PantheonNewsJson -Path $forumPath -Data $Post
            $old | Add-Member -NotePropertyName copies -NotePropertyValue @('site', 'forum') -Force
            Save-PantheonNewsJson -Path $headPath -Data $old
            return $(if ($side) { 'edited' } else { 'kept' })
        }
        if ($Post.via -eq 'site' -and $old.via -ne 'site') {
            # The forum's copy came first: it moves beside the site's page.
            $was = Read-PantheonNewsJson -Path $path
            if ($was) { Save-PantheonNewsJson -Path $forumPath -Data $was }
            # Not an edit by DE: the same note, now with its site copy as well.
            $Post['firstSeenAt'] = $old.firstSeenAt
            $Post['editedAt'] = $old.editedAt
            $Post['copies'] = @('site', 'forum')
            $earlier = @(Get-PantheonNewsEarlierOf -Head $old)
            if ($earlier.Count) { $Post['earlier'] = $earlier }
            Save-PantheonNewsJson -Path $path -Data $Post
            $head = [ordered]@{}
            foreach ($k in @($Post.Keys)) { if ($k -ne 'blocks' -and $k -ne 'markup') { $head[$k] = $Post[$k] } }
            Save-PantheonNewsJson -Path $headPath -Data $head
            return 'copy'
        } else {
            if ($old.textHash -eq $Post.textHash) {
                if (Add-PantheonNewsMarkup -Path $path -Post $Post) { $old | Add-Member -NotePropertyName hasMarkup -NotePropertyValue $true -Force; Save-PantheonNewsJson -Path $headPath -Data $old }
                return 'same'
            }
            if ($Post.via -eq 'wayback' -and $old.via -ne 'wayback') { return 'kept' }
        }
        $Post['firstSeenAt'] = $old.firstSeenAt
        $Post['editedAt'] = $NowMs
        $earlier = @(Save-PantheonNewsEarlier -Root $root -Id $Post.id -Path $path -Earlier (Get-PantheonNewsEarlierOf -Head $old) -NowMs $NowMs)
        if ($earlier.Count) { $Post['earlier'] = $earlier }
        $status = 'edited'
    }
    if ($Post.via -eq 'site' -and (Test-Path -LiteralPath $forumPath)) { $Post['copies'] = @('site', 'forum') }
    # The post, then its head line (everything but the text), which the index is built from.
    Save-PantheonNewsJson -Path $path -Data $Post
    $head = [ordered]@{}
    foreach ($k in @($Post.Keys)) { if ($k -ne 'blocks' -and $k -ne 'markup') { $head[$k] = $Post[$k] } }
    Save-PantheonNewsJson -Path $headPath -Data $head
    return $status
}

function Get-PantheonNewsOverrides {
    param($Settings)
    $o = Read-PantheonNewsJson -Path (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'overrides.json')
    $map = @{}
    if ($o) { foreach ($p in $o.PSObject.Properties) { if ($p.Value -is [bool]) { $map[$p.Name] = $p.Value } } }
    return $map
}

function Set-PantheonNewsRelevance {
    # The player lets a post back in ($true), leaves it out ($false) or goes back to the rule ($null).
    param($Settings, [string]$Id, $Relevant)
    if ($Id -notmatch '^[a-z]+-[A-Za-z0-9]{1,40}$') { return $false }
    $root = Get-PantheonNewsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath (Join-Path $root ('posts\' + $Id + '.head.json')))) { return $false }
    $map = Get-PantheonNewsOverrides -Settings $Settings
    if ($null -eq $Relevant) { [void]$map.Remove($Id) } else { $map[$Id] = [bool]$Relevant }
    Save-PantheonNewsJson -Path (Join-Path $root 'overrides.json') -Data $map
    [void](Update-PantheonNewsIndex -Settings $Settings)
    return $true
}

function Update-PantheonNewsIndex {
    # Rebuilds index.json from the posts folder: one head line per post, newest first. Returns how many it lists.
    # (2026-12-26, the helper's memory) It begins with a stamp of what it was made from: every head line's name, length and
    # time, the player's own choices and this file's rules. All as they were: it is left as it is (it was made again twice
    # a run, about 100 MB of throwaway memory each time).
    param($Settings)
    $root = Get-PantheonNewsRoot -Settings $Settings
    $indexPath = Join-Path $root 'index.json'
    $from = New-Object System.Text.StringBuilder((Get-PantheonNewsRules))
    $heads = @(Get-ChildItem -LiteralPath (Join-Path $root 'posts') -Filter '*.head.json')
    foreach ($f in $heads) { [void]$from.Append('|').Append($f.Name).Append(',').Append($f.Length).Append(',').Append($f.LastWriteTimeUtc.Ticks) }
    $choices = New-Object IO.FileInfo((Join-Path $root 'overrides.json'))
    if ($choices.Exists) { [void]$from.Append('|overrides,').Append($choices.Length).Append(',').Append($choices.LastWriteTimeUtc.Ticks) }
    $stamp = Get-PantheonNewsRawHash -Text $from.ToString()
    if ([IO.File]::Exists($indexPath)) {
        $start = New-Object char[] 200
        $reader = New-Object IO.StreamReader($indexPath, $script:NewsUtf8)
        try { $got = $reader.Read($start, 0, 200) } finally { $reader.Dispose() }
        $made = [regex]::Match((New-Object string ($start, 0, $got)), '^\{"stamp":"([0-9a-f]{32})","count":(\d+),')
        if ($made.Success -and $made.Groups[1].Value -ceq $stamp) { return [int]$made.Groups[2].Value }
    }
    $over = Get-PantheonNewsOverrides -Settings $Settings
    $rows = New-Object System.Collections.ArrayList
    foreach ($f in $heads) {
        $p = Read-PantheonNewsJson -Path $f.FullName
        if (-not $p) { continue }
        $relevant = [bool]$p.relevant
        $chosen = $null
        if ($over.ContainsKey([string]$p.id)) { $relevant = $over[[string]$p.id]; $chosen = $relevant }
        [void]$rows.Add([ordered]@{
            id = $p.id; source = $p.source; sourceName = $p.sourceName; kind = $p.kind; title = $p.title; link = $p.link
            publishedAt = $p.publishedAt; versions = @($p.versions); via = $p.via; archivedAt = $p.archivedAt; editedAt = $p.editedAt
            relevant = $relevant; relevanceWhy = $p.relevanceWhy; chosen = $chosen; chars = $p.chars; announced = @($p.announced)
            # In-game news items' own start and end (world state EventStartDate / EventEndDate), for Kairos' timeline.
            startsAt = $(if ($null -ne $p.PSObject.Properties['startsAt']) { $p.startsAt } else { $null }); endsAt = $(if ($null -ne $p.PSObject.Properties['endsAt']) { $p.endsAt } else { $null })
            # (2026-12-17) DE's patch notes page a site copy came from: an in-game news item linking that page opens its text.
            siteUrl = $(if ($null -ne $p.PSObject.Properties['siteUrl']) { $p.siteUrl } else { $null })
            copies = $(if ($null -ne $p.PSObject.Properties['copies']) { @($p.copies) } else { $null })
            # (2026-12-17) The versions an edit by DE replaced, each on its own tab in Huginn.
            earlier = $(if ($null -ne $p.PSObject.Properties['earlier'] -and $p.earlier) { ,@($p.earlier) } else { $null })   # (a list of one stays a list)
        })
    }
    # (2026-12-13) A Steam announcement the forum also posted (the same title within 3 days) shows once, as the forum's.
    $norm = { param($t) ([regex]::Replace(([string]$t).ToLowerInvariant(), '[^a-z0-9]+', '')) }
    $others = @($rows | Where-Object { $_.via -ne 'steam' } | ForEach-Object { [pscustomobject]@{ t = (& $norm $_.title); at = [long]$_.publishedAt } })
    $rows = @($rows | Where-Object {
        if ($_.via -ne 'steam') { return $true }
        $t = & $norm $_.title; $at = [long]$_.publishedAt
        return -not @($others | Where-Object { $_.t -eq $t -and [Math]::Abs($_.at - $at) -le 3 * 86400000 }).Count
    })
    $sorted = @($rows | Sort-Object -Property @{ Expression = { [long]$_.publishedAt }; Descending = $true })
    Save-PantheonNewsJson -Path $indexPath -Data ([ordered]@{ stamp = $stamp; count = $sorted.Count; builtAt = (Get-PantheonNewsNow); posts = $sorted })
    return $sorted.Count
}

function Get-PantheonNewsIndex {
    param($Settings)
    $i = Read-PantheonNewsJson -Path (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'index.json')
    if ($i -and ($null -ne $i.PSObject.Properties['posts']) -and $i.posts) { return @($i.posts) }
    return
}

function Get-PantheonNewsPost {
    param($Settings, [string]$Id)
    $path = Get-PantheonNewsPostFile -Settings $Settings -Id $Id
    if (-not $path) { return $null }
    return (Read-PantheonNewsJson -Path $path)
}

function Get-PantheonNewsPostFile {
    # The kept post's file (the helper sends it as it is: big update notes are slow to parse and re-write).
    # Copy 'forum': the forum's copy kept beside a warframe.com note; 'v<n>' or 'forum.v<n>': a version an edit replaced.
    param($Settings, [string]$Id, [string]$Copy = '')
    if ($Id -notmatch '^[a-z]+-[A-Za-z0-9]{1,40}$') { return $null }
    if ($Copy -and $Copy -cnotmatch '^(?:forum|v\d{1,3}|forum\.v\d{1,3})$') { return $null }
    $path = Join-Path (Get-PantheonNewsRoot -Settings $Settings) ('posts\' + $Id + $(if ($Copy) { '.' + $Copy } else { '' }) + '.json')
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    return $path
}

# ---------------------------------------------------------------------------------------------------------------
# Sources

function ConvertFrom-PantheonNewsFeed {
    # An RSS 2.0 feed as posts (no DTDs, no outside entities). Returns $null when the text is not RSS. Posts that are
    # as before (-Memo, New-PantheonNewsMemo) are left out.
    param([string]$Xml, $Feed, [long]$NowMs, $Memo = $null)
    $settingsX = New-Object System.Xml.XmlReaderSettings
    $settingsX.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
    $settingsX.XmlResolver = $null
    try {
        $reader = [System.Xml.XmlReader]::Create((New-Object IO.StringReader($Xml)), $settingsX)
        $doc = New-Object System.Xml.XmlDocument
        $doc.XmlResolver = $null
        $doc.Load($reader)
        $reader.Close()
    } catch { return $null }
    $items = $doc.SelectNodes('/rss/channel/item')
    if ($null -eq $doc.SelectSingleNode('/rss/channel')) { return $null }
    $posts = New-Object System.Collections.ArrayList
    foreach ($item in $items) {
        $title = [string]$item.SelectSingleNode('title').InnerText
        $link = [string]$item.SelectSingleNode('link').InnerText
        $descNode = $item.SelectSingleNode('description')
        $desc = $(if ($descNode) { [string]$descNode.InnerText } else { '' })
        $dateNode = $item.SelectSingleNode('pubDate')
        $published = 0
        if ($dateNode) { try { $published = [DateTimeOffset]::Parse($dateNode.InnerText, [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds() } catch { } }
        $topic = Get-PantheonNewsTopicId -Url $link
        if (-not $topic -or $published -le 0 -or $link -notmatch '^https://forums\.warframe\.com/') { continue }
        if (Test-PantheonNewsItemSame -Memo $Memo -Id ('forum-' + $topic) -Raw ($title + "`n" + $link + "`n" + $published + "`n" + $desc)) { continue }
        $blocks = ConvertFrom-PantheonNewsHtml -Html $desc
        [void]$posts.Add((New-PantheonNewsPost -Id ('forum-' + $topic) -Source $Feed.key -SourceName $Feed.name -FeedKind $Feed.kind -Title $title -Link $link `
            -PublishedAt $published -Blocks $blocks -Via 'feed' -NowMs $NowMs -Html $desc))
    }
    return , @($posts)
}

function ConvertFrom-PantheonSteamBbcode {
    # (2026-12-13) A Steam post's BBCode as the HTML ConvertFrom-PantheonNewsHtml reads: headings, bold, lists,
    # paragraphs and pictures; links keep their words; videos and rules are dropped. Text is escaped first, so
    # nothing in a post becomes markup of its own.
    param([string]$Text)
    if (-not $Text) { return '' }
    $h = [System.Net.WebUtility]::HtmlEncode($Text)
    $h = $h.Replace('{STEAM_CLAN_IMAGE}', $script:SteamImageBase)
    $h = [regex]::Replace($h, '(?is)\[previewyoutube=[^\]]*\].*?\[/previewyoutube\]|\[hr\]\s*\[/hr\]|\[hr\]', ' ')
    $h = [regex]::Replace($h, '(?is)\[img\]\s*(https?://[^\[\s"]+)\s*\[/img\]', '<img src="$1">')
    $h = [regex]::Replace($h, '(?i)\[(/?)(h[1-6]|b|i|u|p)\]', '<$1$2>')
    # A list's end also ends its last item, so the words after it are a paragraph again.
    $h = [regex]::Replace($h, '(?i)\[/(list|olist)\]', '</li></ul>')
    $h = [regex]::Replace($h, '(?i)\[(list|olist)\]', '<ul>')
    $h = [regex]::Replace($h, '(?i)\[\*\]', '<li>')
    $h = [regex]::Replace($h, '(?i)\[/?(url|dynamiclink|quote|spoiler|strike|table|tr|td|th|noparse|code)\b[^\]]*\]', ' ')
    $h = [regex]::Replace($h, '\r?\n', '<br>')
    return $h
}

function ConvertFrom-PantheonSteamNews {
    # (2026-12-13) Steam's GetNewsForApp answer as posts (id steam-<gid>, linked to the post on Steam). Returns $null
    # when the text is not that answer. -Memo: as in ConvertFrom-PantheonNewsFeed.
    param([string]$Json, $Feed, [long]$NowMs, $Memo = $null)
    try { $j = $Json | ConvertFrom-Json } catch { return $null }
    if (-not $j -or -not ($null -ne $j.PSObject.Properties['appnews']) -or -not ($null -ne $j.appnews.PSObject.Properties['newsitems'])) { return $null }
    $posts = New-Object System.Collections.ArrayList
    foreach ($n in @($j.appnews.newsitems)) {
        if ($null -eq $n) { continue }
        $gid = [string]$n.gid
        if ($gid -notmatch '^\d{1,25}$' -or [long]$n.date -le 0 -or -not [string]$n.title) { continue }
        if (Test-PantheonNewsItemSame -Memo $Memo -Id ('steam-' + $gid) -Raw ([string]$n.title + "`n" + $n.date + "`n" + $n.contents)) { continue }
        $html = ConvertFrom-PantheonSteamBbcode -Text ([string]$n.contents)
        [void]$posts.Add((New-PantheonNewsPost -Id ('steam-' + $gid) -Source $Feed.key -SourceName $Feed.name -FeedKind $Feed.kind -Title ([string]$n.title) -Link ($script:SteamPostBase + $gid) `
            -PublishedAt ([long]$n.date * 1000) -Blocks (ConvertFrom-PantheonNewsHtml -Html $html) -Via 'steam' -NowMs $NowMs))
    }
    return , @($posts)
}

function ConvertFrom-PantheonWorldNews {
    # The world state's Events list (the in-game news): English message, link, date. Entries without a date or an
    # English message (community links, untranslated keys) are left out. The text is the message itself.
    param([string]$WorldText, [long]$NowMs)
    if (-not $WorldText) { return @() }
    try { $w = $WorldText | ConvertFrom-Json } catch { return @() }
    if (-not ($null -ne $w.PSObject.Properties['Events'])) { return @() }
    $out = New-Object System.Collections.ArrayList
    foreach ($e in @($w.Events)) {
        $msg = $null
        foreach ($m in @($e.Messages)) { if ($m.LanguageCode -eq 'en' -and [string]$m.Message -and [string]$m.Message -notmatch '^/Lotus/') { $msg = [string]$m.Message } }
        $date = 0
        if ($null -ne $e.PSObject.Properties['Date']) { try { $date = [long]$e.Date.'$date'.'$numberLong' } catch { $date = 0 } }
        if (-not $msg -or $date -le 0) { continue }
        $id = $null
        try { $id = [string]$e._id.'$oid' } catch { }
        if ($id -notmatch '^[0-9a-f]{24}$') { continue }
        $link = $(if ($null -ne $e.PSObject.Properties['Prop'] -and [string]$e.Prop -match '^https?://') { [string]$e.Prop } else { '' })
        $extra = [ordered]@{ topic = (Get-PantheonNewsTopicId -Url $link) }
        foreach ($k in @('EventStartDate', 'EventEndDate')) {
            if ($null -ne $e.PSObject.Properties[$k]) { try { $extra[$(if ($k -eq 'EventStartDate') { 'startsAt' } else { 'endsAt' })] = [long]$e.$k.'$date'.'$numberLong' } catch { } }
        }
        $blocks = @([ordered]@{ t = 'p'; x = $msg })
        [void]$out.Add((New-PantheonNewsPost -Id ('world-' + $id) -Source 'world' -SourceName 'In-game news' -FeedKind 'news' -Title $msg -Link $link `
            -PublishedAt $date -Blocks $blocks -Via 'world' -NowMs $NowMs -Extra $extra))
    }
    return , @($out)
}

function Get-PantheonSiteNoteSlugs {
    # The PC note pages the Patch Notes page lists ("45-0-0", "44-1-4"), in the order listed (newest first).
    param([string]$Html)
    $out = New-Object System.Collections.ArrayList
    foreach ($m in [regex]::Matches([string]$Html, 'patch-notes/pc/(\d{1,3}-\d{1,3}-\d{1,3}(?:-\d{1,3})?)\b')) {
        if (-not $out.Contains($m.Groups[1].Value)) { [void]$out.Add($m.Groups[1].Value) }
        if ($out.Count -ge 60) { break }
    }
    return @($out)
}

function ConvertFrom-PantheonSiteNote {
    # One note page of warframe.com: { title (the note's own name), publishedAt (its date, 00:00 UTC; 0 when the page has none), html (the
    # note's text, up to the page's navigation buttons), topic (the forum topic id it links, or $null), topicUrl }.
    # $null when the page is a bot check or holds no note.
    param([string]$Html)
    if (-not $Html -or (Test-PantheonNewsBotPage -Text $Html)) { return $null }
    $name = [regex]::Match($Html, '(?is)<div class="update-name">(.*?)</div>')
    if (-not $name.Success) { $name = [regex]::Match($Html, '(?is)<h2 class="title">(.*?)</h2>') }
    if (-not $name.Success) { return $null }
    $title = ([regex]::Replace([System.Net.WebUtility]::HtmlDecode(([regex]::Replace($name.Groups[1].Value, '<[^>]+>', ' '))), '\s+', ' ')).Trim()
    $at = 0L
    $date = [regex]::Match($Html, '(?is)<date class="date">\s*([A-Za-z]{3,9}\.? \d{1,2}, \d{4})\s*</date>')
    if ($date.Success) {
        foreach ($fmt in 'MMM d, yyyy', 'MMMM d, yyyy') {
            $d = [datetime]::MinValue
            if ([datetime]::TryParseExact($date.Groups[1].Value.Replace('.', ''), $fmt, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal, [ref]$d)) { $at = ([DateTimeOffset]$d).ToUnixTimeMilliseconds(); break }
        }
    }
    $start = $Html.IndexOf('<div class="content">')
    if ($start -lt 0) { return $null }   # some hotfix pages carry no date: publishedAt 0, the caller places it
    $end = $Html.IndexOf('detail-navigation', $start)
    if ($end -lt 0) { $end = $Html.IndexOf('<footer', $start) }
    if ($end -lt 0) { $end = $Html.Length }
    $body = $Html.Substring($start, $end - $start)
    $end2 = $body.LastIndexOf('<div')
    if ($end2 -gt 0 -and $Html.IndexOf('detail-navigation', $start) -gt 0) { $body = $body.Substring(0, $end2) }
    if ($body.Length -lt 50) { return $null }
    $topicUrl = ''
    $nav = $(if ($end -lt $Html.Length) { $Html.Substring($end, [Math]::Min(2000, $Html.Length - $end)) } else { '' })
    $t = [regex]::Match($nav, 'href="(https://forums\.warframe\.com/topic/\d{1,10}-[^"]*)"')
    if ($t.Success) { $topicUrl = $t.Groups[1].Value }
    return [pscustomobject]@{ title = $title; publishedAt = $at; html = $body; topic = (Get-PantheonNewsTopicId -Url $topicUrl); topicUrl = $topicUrl }
}

function Update-PantheonSiteNotes {
    # (s59) Reads warframe.com's Patch Notes list, then each PC note page not kept yet (newest first, a few per run)
    # and the newest pages again (later hotfixes are added to the same page). A page is kept under its forum topic's
    # id when it links one (the same post the forum feed gave), keeping the forum's exact posting time when that copy
    # is already kept. Returns @{ key; status; new; edited; problem }, like a feed.
    param($Settings, $State, $Feed, [long]$NowMs)
    $f = $State.feeds[$Feed.key]
    if (-not ($null -ne $f.PSObject.Properties['pages'])) { $f | Add-Member -NotePropertyName pages -NotePropertyValue ([pscustomobject]@{}) }
    $answer = Invoke-PantheonNewsGet -Settings $Settings -Url $Feed.url
    $f.checkedAt = $NowMs
    $f.status = $answer.status
    $result = [ordered]@{ key = $Feed.key; status = $answer.status; new = 0; edited = 0; problem = '' }
    $slugs = @()
    $bad = ''
    if ($answer.status -ne 200) { $bad = $(if ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status }) }
    elseif (Test-PantheonNewsBotPage -Text $answer.text) { $bad = 'warframe.com answered with a bot check' }
    else {
        $slugs = @(Get-PantheonSiteNoteSlugs -Html $answer.text)
        if (-not $slugs.Count) { $bad = 'The Patch Notes page listed no notes' }
    }
    if ($bad) {
        $f.failures = [int]$f.failures + 1
        $f.backoffUntil = $NowMs + $(if ($f.failures -le 1) { 3600000 } else { 6 * 3600000 })
        $f.problem = $bad; $result.problem = $bad
        return $result
    }
    $memo = New-PantheonNewsMemo -Settings $Settings -Of $f
    $want = New-Object System.Collections.ArrayList
    foreach ($s in ($slugs | Select-Object -First $script:SiteRecheck)) { [void]$want.Add($s) }
    $newOnes = 0
    foreach ($s in $slugs) {
        if ($newOnes -ge $script:SiteNewPerRun) { break }
        if ((@($f.pages.PSObject.Properties | ForEach-Object { $_.Name }) -contains $s) -or $want.Contains($s)) { continue }
        [void]$want.Add($s); $newOnes++
    }
    # Read oldest first (by the list's order), so an undated hotfix page finds the older note beside it already kept.
    $want = @($want | Sort-Object -Property @{ Expression = { [array]::IndexOf($slugs, $_) }; Descending = $true })
    $root = Get-PantheonNewsRoot -Settings $Settings
    $first = $true
    $pageProblems = 0
    foreach ($s in $want) {
        if (-not $first -and -not $env:PANTHEON_NEWS_SOURCE) { Start-Sleep -Milliseconds $script:SiteGapMs }
        $first = $false
        $url = $script:SitePageBase + $s
        $page = Invoke-PantheonNewsGet -Settings $Settings -Url $url
        $note = $(if ($page.status -eq 200) { ConvertFrom-PantheonSiteNote -Html $page.text } else { $null })
        if (-not $note) { $pageProblems++; continue }
        $id = $(if ($note.topic) { 'forum-' + $note.topic } else { 'site-' + ($s -replace '-', 'x') })
        $published = [long]$note.publishedAt
        if ($null -ne $f.pages.PSObject.Properties[$s] -and (Test-PantheonNewsItemSame -Memo $memo -Id $id -Raw ($note.title + "`n" + $published + "`n" + $note.topicUrl + "`n" + $note.html))) { $f.pages.$s.at = $NowMs; continue }
        $old = Read-PantheonNewsJson -Path (Join-Path $root ('posts\' + $id + '.head.json'))
        # The forum's copy knows the hour; the site only the day (and some hotfix pages not even that).
        if ($old -and [long]$old.publishedAt -gt 0 -and ($published -le 0 -or [Math]::Abs([long]$old.publishedAt - $published) -le 2 * 86400000)) { $published = [long]$old.publishedAt }
        if ($published -le 0) {
            # No date anywhere: a minute after the next older note kept, so the order stays right.
            $family = ($s -split '-')[0..1] -join '-'   # the same update (44-1-x): DE lists some older hotfixes out of order
            $older = @($slugs | Select-Object -Skip ([array]::IndexOf($slugs, $s) + 1) | Where-Object { $_.StartsWith($family + '-') })
            foreach ($o in $older) {
                if ((@($f.pages.PSObject.Properties | ForEach-Object { $_.Name }) -contains $o) -and ($null -ne $f.pages.$o.PSObject.Properties['publishedAt']) -and [long]$f.pages.$o.publishedAt -gt 0) { $published = [long]$f.pages.$o.publishedAt + 60000; break }
            }
        }
        if ($published -le 0) {
            # Else a minute before the next newer note kept.
            $newer = @($slugs | Select-Object -First ([array]::IndexOf($slugs, $s)) | Where-Object { $_.StartsWith((($s -split '-')[0..1] -join '-') + '-') })
            [array]::Reverse($newer)
            foreach ($o in $newer) {
                if ((@($f.pages.PSObject.Properties | ForEach-Object { $_.Name }) -contains $o) -and ($null -ne $f.pages.$o.PSObject.Properties['publishedAt']) -and [long]$f.pages.$o.publishedAt -gt 0) { $published = [long]$f.pages.$o.publishedAt - 60000; break }
            }
        }
        if ($published -le 0) {
            # (2026-12-14) No date anywhere (the 39.1 pages): remembered as skipped, so it is not read again every run
            # and not told as a page that could not be read.
            $skip = [pscustomobject]@{ id = $id; at = $NowMs; hash = ''; publishedAt = 0; skipped = 'no date' }
            if ((@($f.pages.PSObject.Properties | ForEach-Object { $_.Name }) -contains $s)) { $f.pages.$s = $skip } else { $f.pages | Add-Member -NotePropertyName $s -NotePropertyValue $skip }
            continue
        }
        $link = $(if ($note.topicUrl) { $note.topicUrl } else { $url })
        $post = New-PantheonNewsPost -Id $id -Source $Feed.key -SourceName $Feed.name -FeedKind $Feed.kind -Title $note.title -Link $link `
            -PublishedAt $published -Blocks (ConvertFrom-PantheonNewsHtml -Html $note.html) -Via 'site' -NowMs $NowMs -Extra ([ordered]@{ siteUrl = $url })
        $saved = Save-PantheonNewsPost -Settings $Settings -Post $post -NowMs $NowMs
        switch ($saved) { 'new' { $result['new'] = $result['new'] + 1 } 'edited' { $result['edited'] = $result['edited'] + 1 } }
        $mark = Get-PantheonNewsMark -Root $root -Id $id -Hash ([string]$memo.raw[$id])
        if ($mark -and $saved -ne 'refused') { $memo.now[$id] = $mark }
        if ($saved -ne 'refused') {
            $entry = [pscustomobject]@{ id = $id; at = $NowMs; hash = $post.textHash; publishedAt = $published }
            if ((@($f.pages.PSObject.Properties | ForEach-Object { $_.Name }) -contains $s)) { $f.pages.$s = $entry } else { $f.pages | Add-Member -NotePropertyName $s -NotePropertyValue $entry }
        }
    }
    $f | Add-Member -NotePropertyName items -NotePropertyValue ([pscustomobject]$memo.now) -Force
    $f.failures = 0; $f.backoffUntil = 0; $f.okAt = $NowMs
    $f.problem = $(if ($pageProblems) { "$pageProblems note page(s) could not be read" } else { '' })
    $result.problem = $f.problem
    $f.posts = @($f.pages.PSObject.Properties | Where-Object { -not ($null -ne $_.Value.PSObject.Properties['skipped']) }).Count
    return $result
}

function Get-PantheonNewsTopicFeed {
    # The board a forum page belongs to (its links or title): one of the feeds; any other board (PSAs, News) is kept
    # as an announcement.
    param([string]$Text)
    foreach ($fd in $script:NewsFeeds) {
        if ($fd.board -notmatch 'forums\.warframe\.com/forum/(\d+)-') { continue }
        $num = $Matches[1]
        if ($Text -match ('forums\.warframe\.com/forum/' + $num + '-') -or $Text -match ('(?i)<title>[^<]*-\s*' + [regex]::Escape($fd.name) + '[^<]*</title>')) { return $fd }
    }
    if ($Text -match '(?i)<title>[^<]*Developer Workshop') { return ($script:NewsFeeds | Where-Object { $_.key -eq 'workshop' } | Select-Object -First 1) }
    return ($script:NewsFeeds | Where-Object { $_.key -eq 'announcements' } | Select-Object -First 1)
}

function Get-PantheonNewsWantedTopics {
    # (2026-12-17) Forum topics an in-game news item links that Huginn does not keep: read through the player's
    # browser with the feeds (the forum turns programs away). Newest first, at most Max. A topic that could not be
    # read is tried again a day later, three times in all. Returns @( @{ id; url } ).
    param($Settings, $State, [long]$NowMs, [int]$Max = 5)
    $root = Get-PantheonNewsRoot -Settings $Settings
    $tried = Get-PantheonNewsTopicTries -State $State
    $out = New-Object System.Collections.ArrayList
    $seen = @{}
    foreach ($h in @(Get-PantheonNewsIndex -Settings $Settings | Where-Object { $_ -and $_.source -eq 'world' } | Sort-Object -Property @{ Expression = { [long]$_.publishedAt }; Descending = $true })) {
        if ($out.Count -ge $Max) { break }
        $m = [regex]::Match([string]$h.link, 'forums\.warframe\.com/topic/(\d{1,10})-([a-z0-9-]{0,200})')
        if (-not $m.Success) { continue }
        $id = $m.Groups[1].Value
        if ($seen.ContainsKey($id)) { continue }
        $seen[$id] = $true
        if (Test-Path -LiteralPath (Join-Path $root ('posts\forum-' + $id + '.head.json'))) { continue }
        if ($tried.Contains($id)) {
            $t = $tried[$id]
            if ([int]$t.tries -ge 3 -or $NowMs - [long]$t.at -lt 86400000) { continue }
        }
        [void]$out.Add([pscustomobject]@{ id = $id; url = ('https://forums.warframe.com/topic/' + $id + '-' + $m.Groups[2].Value.TrimEnd('-') + '/') })
    }
    return @($out)
}

function Get-PantheonNewsTopicTries {
    # The state's topics (id -> { at; tries; problem }) as a dictionary, whether read back from the file or new.
    param($State)
    $t = $(if ($State.Contains('topics')) { $State['topics'] } else { $null })
    if ($t -is [System.Collections.IDictionary]) { return $t }
    $d = [ordered]@{}
    if ($t) { foreach ($p in $t.PSObject.Properties) { $d[$p.Name] = $p.Value } }
    $State['topics'] = $d
    return $d
}

function Save-PantheonNewsTopicAnswer {
    # One linked topic's page as read through the browser: its first post kept like a feed's (via 'topic'), on its
    # board. Returns the save's word ('new', 'kept', ...) or the problem; a failure is remembered for the retry rule.
    param($Settings, $State, $Topic, $Answer, [long]$NowMs)
    $tried = Get-PantheonNewsTopicTries -State $State
    $problem = ''
    $parsed = $null
    if (-not $Answer -or [int]$Answer.status -ne 200) { $problem = $(if ($Answer -and $Answer.problem) { [string]$Answer.problem } else { 'Not read' }) }
    elseif (Test-PantheonNewsBotPage -Text $Answer.text) { $problem = 'The forum answered with a bot check' }
    else {
        $parsed = ConvertFrom-PantheonForumTopic -Html $Answer.text
        if (-not $parsed) { $problem = 'The page held no post the reader knows' }
    }
    if ($problem) {
        $old = $(if ($tried.Contains($Topic.id)) { [int]$tried[$Topic.id].tries } else { 0 })
        $tried[$Topic.id] = [pscustomobject]@{ at = $NowMs; tries = $old + 1; problem = $problem }
        return $problem
    }
    $feed = Get-PantheonNewsTopicFeed -Text $Answer.text
    $post = New-PantheonNewsPost -Id ('forum-' + $Topic.id) -Source $feed.key -SourceName $feed.name -FeedKind $feed.kind -Title $parsed.title -Link $Topic.url `
        -PublishedAt $parsed.publishedAt -Blocks (ConvertFrom-PantheonNewsHtml -Html $parsed.html) -Via 'topic' -NowMs $NowMs -Html $parsed.html
    if ($tried.Contains($Topic.id)) { [void]$tried.Remove($Topic.id) }
    return (Save-PantheonNewsPost -Settings $Settings -Post $post -NowMs $NowMs)
}

function Import-PantheonNewsInbox {
    # (s59) Forum pages the player saved from their own browser into <data>\news\inbox: the forum shows a bot check
    # to programs (since 2026-12-02), not to a person, so the player opens a Developer Workshop (or any forum post),
    # saves it ("Webpage, HTML only", or a board's .xml feed) and Pantheon keeps it like a feed's post. Pantheon
    # never gets past the check itself. A topic page keeps the first post only; a saved feed keeps every post in it.
    # The board is read from the page (its title or links); a page of no known board is kept as an announcement.
    # A file read is deleted (it holds the player's own forum header; only the post's cleaned text is kept); one
    # that is not a forum post moves to inbox\not-read. Returns @{ read; new; edited; notRead; files }.
    param($Settings, [long]$NowMs)
    $root = Get-PantheonNewsRoot -Settings $Settings
    $inbox = Join-Path $root 'inbox'
    if (-not (Test-Path -LiteralPath $inbox)) { New-Item -ItemType Directory -Path $inbox -Force | Out-Null }
    $result = [ordered]@{ read = 0; new = 0; edited = 0; notRead = 0; files = @() }
    $files = @(Get-ChildItem -LiteralPath $inbox -File | Where-Object { $_.Extension -match '^\.(html?|xml|rss)$' } | Select-Object -First 50)
    foreach ($file in $files) {
        $posts = @()
        $text = ''
        try { if ($file.Length -le $script:MaxAnswerBytes) { $text = [IO.File]::ReadAllText($file.FullName, $script:NewsUtf8) } } catch { $text = '' }
        $feed = Get-PantheonNewsTopicFeed -Text $text
        if ($text -match '^\s*(<\?xml[^>]*>\s*)?<rss\b') {
            $posts = @(ConvertFrom-PantheonNewsFeed -Xml $text -Feed $feed -NowMs $NowMs)
        } elseif ($text) {
            $topic = ConvertFrom-PantheonForumTopic -Html $text
            if ($topic) { [void](Update-PantheonForumStyle -Settings $Settings -Html $text -NowMs $NowMs) }
            $url = ''
            foreach ($rx in '<link rel="canonical" href="(https://forums\.warframe\.com/topic/\d{1,10}-[^"]*)"', 'property="og:url" content="(https://forums\.warframe\.com/topic/\d{1,10}-[^"]*)"', 'saved from url=\(\d+\)(https://forums\.warframe\.com/topic/\d{1,10}-\S*?)\s*-->') {
                $m = [regex]::Match($text, $rx)
                if ($m.Success) { $url = ($m.Groups[1].Value -replace '[?#].*$', ''); break }
            }
            $id = Get-PantheonNewsTopicId -Url $url
            if ($topic -and $id) {
                $posts = @(New-PantheonNewsPost -Id ('forum-' + $id) -Source $feed.key -SourceName $feed.name -FeedKind $feed.kind -Title $topic.title -Link $url `
                    -PublishedAt $topic.publishedAt -Blocks (ConvertFrom-PantheonNewsHtml -Html $topic.html) -Via 'saved' -NowMs $NowMs -Html $topic.html)
            }
        }
        $posts = @($posts | Where-Object { $null -ne $_ })
        if (-not $posts.Count) {
            $bad = Join-Path $inbox 'not-read'
            if (-not (Test-Path -LiteralPath $bad)) { New-Item -ItemType Directory -Path $bad -Force | Out-Null }
            try { Move-Item -LiteralPath $file.FullName -Destination (Join-Path $bad $file.Name) -Force } catch { }
            $result.notRead++
            $result.files += [ordered]@{ name = $file.Name; ok = $false; posts = 0 }
            continue
        }
        foreach ($p in $posts) {
            switch (Save-PantheonNewsPost -Settings $Settings -Post $p -NowMs $NowMs) { 'new' { $result['new'] = $result['new'] + 1 } 'edited' { $result['edited'] = $result['edited'] + 1 } }
        }
        $result.read++
        $result.files += [ordered]@{ name = $file.Name; ok = $true; posts = $posts.Count; board = $feed.name }
        try { Remove-Item -LiteralPath $file.FullName -Force } catch { }
        # A browser's "Webpage, Complete" also leaves a folder of the page's pictures and scripts beside it.
        $side = Join-Path $inbox ($file.BaseName + '_files')
        if (Test-Path -LiteralPath $side) { try { Remove-Item -LiteralPath $side -Recurse -Force } catch { } }
    }
    return $result
}

function ConvertFrom-PantheonForumTopic {
    # A forum topic page (as the Wayback Machine kept it): the first post's title, time and HTML. $null when the
    # page is a bot check or holds no post text.
    param([string]$Html)
    if (-not $Html -or (Test-PantheonNewsBotPage -Text $Html)) { return $null }
    $title = [regex]::Match($Html, '(?is)<title>(.*?)</title>').Groups[1].Value
    $title = [regex]::Replace([System.Net.WebUtility]::HtmlDecode($title), '\s+', ' ').Trim()
    $title = [regex]::Replace($title, '\s+-\s+[^-]+-\s+Warframe Forums$', '')
    $start = $Html.IndexOf('<article')
    if ($start -lt 0) { return $null }
    $end = $Html.IndexOf('</article>', $start)
    if ($end -lt 0) { $end = $Html.Length }
    $post = $Html.Substring($start, $end - $start)
    $time = [regex]::Match($post, '<time datetime=[''"]([^''"]+)[''"]')
    if (-not $time.Success) { return $null }
    $at = 0
    try { $at = [DateTimeOffset]::Parse($time.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds() } catch { return $null }
    $rich = $post.IndexOf('ipsType_richText')
    if ($rich -lt 0) { return $null }
    $open = $post.IndexOf('>', $rich)
    $body = $post.Substring($open + 1)
    # (2026-12-17) The post's own text only: the reactions and controls under it ("36" likes) are cut off.
    $controls = [regex]::Match($body, '<div[^>]*\bclass=[''"][^''"]*\bipsItemControls\b')
    if ($controls.Success) { $body = $body.Substring(0, $controls.Index) }
    if (-not $title -or $body.Length -lt 50) { return $null }
    return [pscustomobject]@{ title = $title; publishedAt = $at; html = $body }
}

# ---------------------------------------------------------------------------------------------------------------
# State, windows and the cycles

function Get-PantheonNewsState {
    param($Settings)
    $s = Read-PantheonNewsJson -Path (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'state.json')
    $state = [ordered]@{ feeds = [ordered]@{}; lastBuild = $null; buildSeenAt = 0; backfill = $null; lastRunAt = 0; lastResult = $null }
    if ($s) {
        foreach ($p in $s.PSObject.Properties) { $state[$p.Name] = $p.Value }
        $f = [ordered]@{}
        if ($s.feeds) { foreach ($p in $s.feeds.PSObject.Properties) { $f[$p.Name] = $p.Value } }
        $state.feeds = $f
    }
    foreach ($feed in $script:NewsFeeds) {
        if (-not $state.feeds.Contains($feed.key)) {
            $state.feeds[$feed.key] = [pscustomobject]@{ etag = ''; lastModified = ''; checkedAt = 0; okAt = 0; status = 0; problem = ''; failures = 0; backoffUntil = 0; posts = 0 }
        }
    }
    return $state
}

function Save-PantheonNewsState {
    param($Settings, $State)
    Save-PantheonNewsJson -Path (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'state.json') -Data $State -Depth 10
}

function Get-PantheonNewsOptions {
    # The player's news settings with defaults and limits (the helper passes its user settings).
    param($User)
    $o = [ordered]@{ enabled = $true; backfillMonths = 12; regularHours = 6; anticipationMinutes = 10; alerts = $false; browser = $false }
    if ($User) {
        $get = { param($n) if ($User -is [System.Collections.IDictionary]) { if ($User.Contains($n)) { $User[$n] } else { $null } } elseif ($null -ne $User.PSObject.Properties[$n]) { $User.$n } else { $null } }
        $v = & $get 'news'; if ($v -eq 'off') { $o.enabled = $false }
        $v = & $get 'newsBackfillMonths'; if ($null -ne $v -and [string]$v -match '^\d+$' -and [int]$v -le 60) { $o.backfillMonths = [int]$v }
        $v = & $get 'newsRegularHours'; if ($null -ne $v -and [string]$v -match '^\d+$' -and [int]$v -ge 1 -and [int]$v -le 48) { $o.regularHours = [int]$v }
        $v = & $get 'newsAnticipationMinutes'; if ($null -ne $v -and [string]$v -match '^\d+$' -and [int]$v -ge 10 -and [int]$v -le 60) { $o.anticipationMinutes = [int]$v }
        $v = & $get 'newsAlerts'; if ($v -eq 'on') { $o.alerts = $true }
        $v = & $get 'newsBrowser'; if ($v -eq 'on') { $o.browser = $true }
    }
    return $o
}

function Get-PantheonNewsAlerts {
    # (2026-12-25) The update and hotfix notes to tell of, in Pantheon.Alerts' shape: posted in the last $script:NewsAlertMs,
    # read from DE's own pages (never the archive's old copies), about the game. The key is the note's newest version: DE adds
    # a later hotfix to the same page, which is then told as well; the same version on two boards is told once.
    param($Settings, [long]$NowMs)
    $seen = @{}; $out = @()
    foreach ($p in @(Get-PantheonNewsIndex -Settings $Settings)) {
        if ($null -eq $p -or @('update', 'hotfix') -notcontains $p.kind -or $p.via -eq 'wayback' -or -not $p.relevant) { continue }
        $at = [long]$p.publishedAt
        if ($at -gt ($NowMs + 3600000) -or ($NowMs - $at) -gt $script:NewsAlertMs) { continue }
        $versions = @($p.versions | Where-Object { $_ })
        $mark = $(if ($versions.Count) { [string]$versions[-1] } else { [string]$p.title })
        $key = 'news:' + [regex]::Replace($mark.ToLowerInvariant(), '[^a-z0-9.]+', '-')
        if ($key.Length -gt 200) { $key = $key.Substring(0, 200) }
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        $title = ([string]$p.title).Trim(); if ($title.Length -gt 120) { $title = $title.Substring(0, 117) + '...' }
        $out += @{ key = $key; kind = 'news'; text = ($(if ($p.kind -eq 'hotfix') { 'New hotfix: ' } else { 'New update: ' }) + $title); from = $at; to = 0L; at = 0L }
    }
    return $out
}

function Get-PantheonNewsHabit {
    # The usual posting hour (UTC) and weekday of updates and hotfixes, once 20 or more are kept; else nothing.
    param($Index)
    $out = @()
    foreach ($kind in @('update', 'hotfix')) {
        $rows = @($Index | Where-Object { $null -ne $_ -and $_.kind -eq $kind -and $_.source -eq 'pc-notes' })
        $all = @($Index | Where-Object { $null -ne $_ -and ($_.kind -eq 'update' -or $_.kind -eq 'hotfix') -and $_.source -eq 'pc-notes' })
        if ($all.Count -lt 20 -or -not $rows.Count) { continue }
        $top = $rows | Group-Object { $d = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$_.publishedAt).UtcDateTime; '{0}|{1}' -f [int]$d.DayOfWeek, $d.Hour } |
            Sort-Object Count -Descending | Select-Object -First 1
        $parts = $top.Name -split '\|'
        $out += [pscustomobject]@{ kind = $kind; weekday = [int]$parts[0]; hour = [int]$parts[1]; count = $top.Count; of = $rows.Count }
    }
    return $out
}

function Test-PantheonNewsUpdateDay {
    # (2026-12-26) Whether a post's date without a time is an update's day. Most aren't: an event's or a sale's last day, an
    # alert ("Tau Weekend Alerts Are Live!"); each kept every source being read all ten minutes for nine hours. It is one
    # when the date stands in the title and the title speaks of something coming out, the rule the game updater wakes the
    # PC by (Test-PantheonWakeWindow in Pantheon.Updater.psm1; keep the two alike).
    param([string]$Title, [string]$Text)
    $date = ($Text -replace ',?\s*\d{4}\s*$', '').Trim()
    if (-not $Title -or -not $date -or $Title.IndexOf($date, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $false }
    if ($Title -match '(?i)\b(sale|tickets?|ends?|ending|last chance|devstream|stream|faq|megathread)\b') { return $false }
    return ($Title -match '(?i)\b(update|hotfix|available|launch\w*|releas\w*|deploy\w*|coming|arriv\w*|out now|goes live)\b')
}

function Get-PantheonNewsWindows {
    # The anticipation windows around NowMs: from announced times in kept posts (30 min before to 3 h after; a date
    # with no time = 14:00-23:00 UTC that day, only for an update's: Test-PantheonNewsUpdateDay), a new game build (2 h from when it was seen), in-game news with a
    # start time in the next 7 days, and, once 20 PC posts are kept, the usual posting hours (1.5 h). Returns the
    # windows that have not ended, soonest first.
    param($Index, $State, [long]$NowMs)
    $H = 3600000
    $wins = New-Object System.Collections.ArrayList
    foreach ($p in @($Index | Where-Object { $null -ne $_ })) {
        if (-not $p.relevant) { continue }
        foreach ($a in @($p.announced)) {
            if ($null -eq $a) { continue }
            if (-not $a.hasTime -and -not (Test-PantheonNewsUpdateDay -Title ([string]$p.title) -Text ([string]$a.text))) { continue }
            $from = $(if ($a.hasTime) { [long]$a.at - 30 * 60000 } else { [long]$a.at + 14 * $H })
            $to = $(if ($a.hasTime) { [long]$a.at + 3 * $H } else { [long]$a.at + 23 * $H })
            if ($to -ge $NowMs -and $from -le $NowMs + 30 * 24 * $H) { [void]$wins.Add([ordered]@{ from = $from; to = $to; reason = 'announced'; text = [string]$a.text; post = $p.id; title = $p.title }) }
        }
    }
    if ($State.lastBuild -and [long]$State.buildSeenAt -gt 0 -and $NowMs -le [long]$State.buildSeenAt + 2 * $H) {
        [void]$wins.Add([ordered]@{ from = [long]$State.buildSeenAt; to = [long]$State.buildSeenAt + 2 * $H; reason = 'new game build'; text = [string]$State.lastBuild; post = $null; title = $null })
    }
    foreach ($h in @(Get-PantheonNewsHabit -Index $Index | Where-Object { $null -ne $_ })) {
        $day = [DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).UtcDateTime.Date
        for ($i = 0; $i -lt 8; $i++) {
            $d = $day.AddDays($i)
            if ([int]$d.DayOfWeek -ne $h.weekday) { continue }
            $at = ([DateTimeOffset][DateTime]::SpecifyKind($d.AddHours($h.hour), [DateTimeKind]::Utc)).ToUnixTimeMilliseconds()
            if ($at + 90 * 60000 -ge $NowMs) { [void]$wins.Add([ordered]@{ from = $at - 30 * 60000; to = $at + 90 * 60000; reason = 'usual ' + $h.kind + ' time'; text = ('{0} of {1} at this hour' -f $h.count, $h.of); post = $null; title = $null }) }
        }
    }
    return @($wins | Sort-Object -Property @{ Expression = { [long]$_.from } })
}

function Get-PantheonNewsDue {
    # Which feeds to read now. A feed is due when its back-off has passed and the time since its last check is at
    # least the cycle's interval (regular hours, or the anticipation minutes while a window is open), and never
    # under 10 minutes. Back-fill is due while it is not finished and not paused. Returns @{ feeds; backfill;
    # active (open windows); nextAt }.
    param($State, $Options, $Windows, [long]$NowMs)
    $active = @($Windows | Where-Object { $null -ne $_ } | Where-Object { [long]$_.from -le $NowMs -and [long]$_.to -ge $NowMs })
    $interval = $(if ($active.Count) { [long]$Options.anticipationMinutes * 60000 } else { [long]$Options.regularHours * 3600000 })
    $interval = [Math]::Max($interval, $script:MinFeedGapMs)
    $due = @()
    $next = [long]::MaxValue
    foreach ($feed in $script:NewsFeeds) {
        $f = $State.feeds[$feed.key]
        $at = [Math]::Max([long]$f.checkedAt + $interval, [long]$f.backoffUntil)
        if ($at -le $NowMs) { $due += $feed.key } else { $next = [Math]::Min($next, $at) }
    }
    # A window that opens before the next regular check brings the next check forward.
    foreach ($w in @($Windows | Where-Object { $null -ne $_ })) { if ([long]$w.from -gt $NowMs -and [long]$w.from -lt $next) { $next = [long]$w.from } }
    $bf = $State.backfill
    $backfill = $false
    if ($Options.backfillMonths -gt 0) {
        if (-not $bf -or [int]$bf.months -lt $Options.backfillMonths) { $backfill = $true }
        elseif ($bf.phase -ne 'done' -and [long]$bf.pausedUntil -le $NowMs) { $backfill = $true }
    }
    return [pscustomobject]@{ feeds = $due; backfill = $backfill; active = $active; nextAt = $(if ($next -eq [long]::MaxValue) { $null } else { $next }) }
}

function Test-PantheonNewsBrowserFeed { param($Feed) return ($null -ne $Feed.PSObject.Properties['fetch'] -and $Feed.fetch -eq 'browser') }

# (2026-12-26, the helper's memory) What was read before is not taken apart again. While an update is expected every source
# is read each ten minutes, nearly always with the same posts in it; taking all of them apart to find that out made about
# 2 GB of throwaway memory a run. The state now keeps, per source and post, a hash of what the source sent and when the
# post's head line was written. Both as they were, and this file's rules too: the post is left as it is.
$script:NewsRules = ''
function Get-PantheonNewsRules {
    # A mark of this file's own text: a new version reads every post again once.
    if (-not $script:NewsRules) { $script:NewsRules = Get-PantheonNewsRawHash -Text ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Pantheon.News.psm1'))) }
    return $script:NewsRules
}

function Get-PantheonNewsRawHash {
    param([string]$Text)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($script:NewsUtf8.GetBytes($Text)), 0, 16).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
}

function New-PantheonNewsMemo {
    # The posts a source ($Of: its part of the state) gave before: @{ old (id -> mark); raw (id -> hash, this reading);
    # now (id -> mark, for the state); same (how many were as before); root }.
    param($Settings, $Of)
    $old = @{}
    if ($null -ne $Of.PSObject.Properties['items'] -and $Of.items) { foreach ($p in $Of.items.PSObject.Properties) { $old[$p.Name] = [string]$p.Value } }
    return @{ old = $old; raw = @{}; now = [ordered]@{}; same = 0; root = (Get-PantheonNewsRoot -Settings $Settings) }
}

function Get-PantheonNewsMark {
    # A post's hash with the time its head line was written; '' when the post is not kept.
    param([string]$Root, [string]$Id, [string]$Hash)
    $head = New-Object IO.FileInfo((Join-Path $Root ('posts\' + $Id + '.head.json')))
    if (-not $head.Exists) { return '' }
    return $Hash + '|' + $head.LastWriteTimeUtc.Ticks
}

function Test-PantheonNewsItemSame {
    # Whether the source sent this post exactly as before and it is still kept as it was. $Memo $null: never.
    param($Memo, [string]$Id, [string]$Raw)
    if (-not $Memo) { return $false }
    $hash = Get-PantheonNewsRawHash -Text ((Get-PantheonNewsRules) + "`n" + $Raw)
    $Memo.raw[$Id] = $hash
    $mark = [string]$Memo.old[$Id]
    if (-not $mark -or $mark -cne (Get-PantheonNewsMark -Root $Memo.root -Id $Id -Hash $hash)) { return $false }
    $Memo.now[$Id] = $mark; $Memo.same++
    return $true
}

function Update-PantheonNewsFeed {
    # Reads one feed (conditional GET) and keeps its posts. Returns @{ key; status; new; edited; problem }. Answer: the
    # feed already read another way (the browser), in Invoke-PantheonNewsGet's shape.
    param($Settings, $State, $Feed, [long]$NowMs, $Answer = $null)
    if ($null -ne $Feed.PSObject.Properties['type'] -and $Feed.type -eq 'site') { return (Update-PantheonSiteNotes -Settings $Settings -State $State -Feed $Feed -NowMs $NowMs) }
    $f = $State.feeds[$Feed.key]
    $memo = New-PantheonNewsMemo -Settings $Settings -Of $f
    $answer = $(if ($Answer) { $Answer } else { Invoke-PantheonNewsGet -Settings $Settings -Url $Feed.url -Etag ([string]$f.etag) -LastModified ([string]$f.lastModified) })
    $f.checkedAt = $NowMs
    $f.status = $answer.status
    $result = [ordered]@{ key = $Feed.key; status = $answer.status; new = 0; edited = 0; problem = '' }
    $posts = $null
    $bad = ''
    if ($answer.status -eq 304) { $bad = '' }
    elseif ($answer.status -ne 200) { $bad = $(if ($answer.problem) { $answer.problem } else { 'HTTP ' + $answer.status }) }
    elseif (Test-PantheonNewsBotPage -Text $answer.text) { $bad = 'The forum answered with a bot check' }
    elseif ($null -ne $Feed.PSObject.Properties['type'] -and $Feed.type -eq 'steam') {
        $posts = ConvertFrom-PantheonSteamNews -Json $answer.text -Feed $Feed -NowMs $NowMs -Memo $memo
        if ($null -eq $posts) { $bad = 'The answer was not Steam''s news list' }
    }
    else {
        $posts = ConvertFrom-PantheonNewsFeed -Xml $answer.text -Feed $Feed -NowMs $NowMs -Memo $memo
        if ($null -eq $posts) { $bad = 'The answer was not an RSS feed' }
    }
    if ($bad) {
        $f.failures = [int]$f.failures + 1
        $f.backoffUntil = $NowMs + $(if ($f.failures -le 1) { 3600000 } else { 6 * 3600000 })
        $f.problem = $bad
        $result.problem = $bad
        return $result
    }
    $f.failures = 0; $f.backoffUntil = 0; $f.problem = ''; $f.okAt = $NowMs
    if ($answer.status -eq 200) {
        $f.etag = $answer.etag; $f.lastModified = $answer.lastModified
        foreach ($p in @($posts)) {
            switch (Save-PantheonNewsPost -Settings $Settings -Post $p -NowMs $NowMs) { 'new' { $result['new'] = $result['new'] + 1 } 'edited' { $result['edited'] = $result['edited'] + 1 } }
            $mark = Get-PantheonNewsMark -Root $memo.root -Id $p.id -Hash ([string]$memo.raw[[string]$p.id])
            if ($mark) { $memo.now[[string]$p.id] = $mark }
        }
        $f.posts = @($posts).Count + $memo.same
        $f | Add-Member -NotePropertyName items -NotePropertyValue ([pscustomobject]$memo.now) -Force
    }
    return $result
}

function Update-PantheonWorldNews {
    # The in-game news from the world state the helper cached (no request of its own). Also notes a new game build
    # (it opens a 2-hour anticipation window). Returns @{ new; edited; build }.
    param($Settings, $State, [long]$NowMs)
    $path = Join-Path $Settings.DataRoot 'cache\worldstate.json'
    $result = [ordered]@{ new = 0; edited = 0; build = $null }
    if (-not (Test-Path -LiteralPath $path)) { return $result }
    $text = [IO.File]::ReadAllText($path, $script:NewsUtf8)
    $label = [regex]::Match($text, '"BuildLabel"\s*:\s*"([^"]{1,200})"')
    if ($label.Success) {
        $result.build = $label.Groups[1].Value
        if ($State.lastBuild -and $State.lastBuild -ne $result.build) { $State.buildSeenAt = $NowMs }
        $State.lastBuild = $result.build
    }
    $news = ConvertFrom-PantheonWorldNews -WorldText $text -NowMs $NowMs
    foreach ($p in @($news)) {
        switch (Save-PantheonNewsPost -Settings $Settings -Post $p -NowMs $NowMs) { 'new' { $result['new'] = $result['new'] + 1 } 'edited' { $result['edited'] = $result['edited'] + 1 } }
    }
    return $result
}

# ---------------------------------------------------------------------------------------------------------------
# Back-fill from the Wayback Machine

function Wait-PantheonNewsGap {
    param($Bf)
    $gap = $(if ($env:PANTHEON_NEWS_GAP_MS -match '^\d+$') { [long]$env:PANTHEON_NEWS_GAP_MS } else { [long]2000 })
    $wait = [long]$Bf.lastRequestAt + $gap - (Get-PantheonNewsNow)
    if ($wait -gt 0) { Start-Sleep -Milliseconds ([int][Math]::Min($wait, $gap)) }
    $Bf.lastRequestAt = Get-PantheonNewsNow
    $Bf.requests = [int]$Bf.requests + 1
}

function Register-PantheonNewsBackfillFailure {
    # A 429 pauses the back-fill for an hour at once; three failures in a row do too.
    param($Bf, $Answer, [long]$NowMs)
    # Only signs of a busy or failing archive count (429, server errors, no answer); "not found" is just skipped.
    if ($Answer.status -ne 0 -and $Answer.status -ne 429 -and $Answer.status -lt 500) { return $false }
    $Bf.failures = [int]$Bf.failures + 1
    if ($Answer.status -eq 429 -or $Bf.failures -ge 3) { $Bf.pausedUntil = $NowMs + 3600000; $Bf.failures = 0; return $true }
    return $false
}

function Invoke-PantheonNewsBackfill {
    # One slice of the back-fill (until BudgetMs runs out). Phases: 'boards' (for each feed's board, the archive's
    # copies of its list page within the window, at most 12 spread over it, give topic addresses), 'topics' (each
    # topic not kept yet: its newest archived copy, read only when it holds the post's text; older than the window =
    # dropped; no copy = listed as missing), 'done'. Progress is saved in the state, so a stop resumes.
    param($Settings, $State, $Options, [long]$NowMs, [long]$BudgetMs = 60000)
    $started = Get-PantheonNewsNow
    $fromMs = $NowMs - [long]$Options.backfillMonths * 30 * 86400000
    $bf = $State.backfill
    if (-not $bf -or [int]$bf.months -lt $Options.backfillMonths) {
        $seen = @(); $missing = @()
        if ($bf) { $seen = @($bf.seen); $missing = @($bf.missing) }
        $bf = [pscustomobject]@{ months = $Options.backfillMonths; fromMs = $fromMs; phase = 'boards'; boardsLeft = @($script:NewsFeeds | ForEach-Object { $_.key })
            snapshots = @(); queue = @(); seen = $seen; missing = $missing; kept = 0; older = 0; pausedUntil = 0; failures = 0; lastRequestAt = 0; requests = 0; startedAt = $NowMs; finishedAt = $null }
        $State.backfill = $bf
    }
    $known = @{}
    foreach ($f in Get-ChildItem -LiteralPath (Join-Path (Get-PantheonNewsRoot -Settings $Settings) 'posts') -Filter 'forum-*.head.json') { $known[($f.Name -replace '^forum-|\.head\.json$', '')] = $true }
    foreach ($s in @($bf.seen)) { $known[[string]$s] = $true }
    $inTime = { ((Get-PantheonNewsNow) - $started) -lt $BudgetMs }
    while ((& $inTime) -and [long]$bf.pausedUntil -le $NowMs -and $bf.phase -ne 'done') {
        if ($bf.phase -eq 'boards') {
            if (@($bf.snapshots).Count -gt 0) {
                # Read the next archived copy of a board's list page.
                $snap = @($bf.snapshots)[0]
                $bf.snapshots = @(@($bf.snapshots) | Select-Object -Skip 1)
                Wait-PantheonNewsGap -Bf $bf
                $answer = Invoke-PantheonNewsGet -Settings $Settings -Url ($script:WaybackWeb + $snap.ts + 'id_/' + $snap.board)
                if ($answer.status -ne 200 -or (Test-PantheonNewsBotPage -Text $answer.text)) { [void](Register-PantheonNewsBackfillFailure -Bf $bf -Answer $answer -NowMs $NowMs); continue }
                $bf.failures = 0
                $queued = @{}
                foreach ($q in @($bf.queue)) { $queued[[string]$q.id] = $true }
                $add = @()
                foreach ($m in [regex]::Matches($answer.text, 'forums\.warframe\.com/topic/(\d{1,10})-([a-z0-9-]{1,200})/')) {
                    $id = $m.Groups[1].Value
                    if ($known.ContainsKey($id) -or $queued.ContainsKey($id)) { continue }
                    $queued[$id] = $true
                    $add += [pscustomobject]@{ id = $id; url = 'https://forums.warframe.com/topic/' + $id + '-' + $m.Groups[2].Value + '/'; feed = $snap.feed }
                }
                $bf.queue = @(@($bf.queue) + $add)
                continue
            }
            if (@($bf.boardsLeft).Count -eq 0) { $bf.phase = 'topics'; continue }
            # Ask the archive which copies of the next board's list page it holds within the window.
            $key = @($bf.boardsLeft)[0]
            $bf.boardsLeft = @(@($bf.boardsLeft) | Select-Object -Skip 1)
            $feed = $script:NewsFeeds | Where-Object { $_.key -eq $key }
            $fromDay = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$bf.fromMs).UtcDateTime.ToString('yyyyMMdd')
            Wait-PantheonNewsGap -Bf $bf
            $answer = Invoke-PantheonNewsGet -Settings $Settings -Url ($script:WaybackCdx + '?url=' + [uri]::EscapeDataString($feed.board) + '&fl=timestamp,statuscode&from=' + $fromDay)
            if ($answer.status -ne 200) {
                # Asked again later only when the archive was busy (429 or a server error); otherwise that board is skipped.
                [void](Register-PantheonNewsBackfillFailure -Bf $bf -Answer $answer -NowMs $NowMs)
                if ($answer.status -eq 429 -or $answer.status -ge 500 -or $answer.status -eq 0) { $bf.boardsLeft = @(@($key) + @($bf.boardsLeft)) }
                continue
            }
            $bf.failures = 0
            $stamps = @(($answer.text -split "`n") | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^(\d{14}) 200$' } | ForEach-Object { ($_ -split ' ')[0] } | Sort-Object -Unique)
            $pick = @()
            if ($stamps.Count -le $script:BoardSnapshots) { $pick = $stamps }
            else { for ($i = 0; $i -lt $script:BoardSnapshots; $i++) { $pick += $stamps[[int][Math]::Round($i * ($stamps.Count - 1) / ($script:BoardSnapshots - 1))] } }
            $bf.snapshots = @(@($bf.snapshots) + @($pick | Select-Object -Unique | ForEach-Object { [pscustomobject]@{ ts = $_; board = $feed.board; feed = $key } }))
            continue
        }
        if ($bf.phase -eq 'topics') {
            if (@($bf.queue).Count -eq 0) { $bf.phase = 'done'; $bf.finishedAt = $NowMs; break }
            $t = @($bf.queue)[0]
            Wait-PantheonNewsGap -Bf $bf
            $answer = Invoke-PantheonNewsGet -Settings $Settings -Url ($script:WaybackAvailable + '?url=' + [uri]::EscapeDataString(($t.url -replace '^https://', '')))
            if ($answer.status -ne 200) { [void](Register-PantheonNewsBackfillFailure -Bf $bf -Answer $answer -NowMs $NowMs); continue }
            $ts = [regex]::Match($answer.text, '"timestamp"\s*:\s*"(\d{14})"')
            $bf.queue = @(@($bf.queue) | Select-Object -Skip 1)
            $bf.seen = @(@($bf.seen) + $t.id)
            if (-not $ts.Success -or $answer.text -notmatch '"status"\s*:\s*"200"') {
                $bf.missing = @(@($bf.missing) + [pscustomobject]@{ id = $t.id; url = $t.url; feed = $t.feed; why = 'no archived copy' })
                continue
            }
            Wait-PantheonNewsGap -Bf $bf
            $copy = Invoke-PantheonNewsGet -Settings $Settings -Url ($script:WaybackWeb + $ts.Groups[1].Value + 'id_/' + $t.url)
            $topic = $(if ($copy.status -eq 200) { ConvertFrom-PantheonForumTopic -Html $copy.text } else { $null })
            if (-not $topic) {
                if ($copy.status -ne 200 -and (Register-PantheonNewsBackfillFailure -Bf $bf -Answer $copy -NowMs $NowMs)) { $bf.seen = @(@($bf.seen) | Where-Object { $_ -ne $t.id }); $bf.queue = @(@($t) + @($bf.queue)); continue }
                $bf.missing = @(@($bf.missing) + [pscustomobject]@{ id = $t.id; url = $t.url; feed = $t.feed; why = 'the archived copy holds no post text' })
                continue
            }
            $bf.failures = 0
            if ($topic.publishedAt -lt [long]$bf.fromMs) { $bf.older = [int]$bf.older + 1; continue }
            $feed = $script:NewsFeeds | Where-Object { $_.key -eq $t.feed }
            $snapAt = ([DateTimeOffset][DateTime]::ParseExact($ts.Groups[1].Value, 'yyyyMMddHHmmss', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AssumeUniversal,AdjustToUniversal')).ToUnixTimeMilliseconds()
            $post = New-PantheonNewsPost -Id ('forum-' + $t.id) -Source $feed.key -SourceName $feed.name -FeedKind $feed.kind -Title $topic.title -Link $t.url `
                -PublishedAt $topic.publishedAt -Blocks (ConvertFrom-PantheonNewsHtml -Html $topic.html) -Via 'wayback' -NowMs $NowMs -ArchivedAt $snapAt -Html $topic.html
            if ((Save-PantheonNewsPost -Settings $Settings -Post $post -NowMs $NowMs) -eq 'new') { $bf.kept = [int]$bf.kept + 1 }
        }
    }
    return $bf
}

# ---------------------------------------------------------------------------------------------------------------
# One run (the helper's background job)

function Invoke-PantheonNewsStep {
    # Reads the in-game news (from the cached world state), every due feed, then a slice of the back-fill.
    # Force reads every feed now (still never twice in 10 minutes and never during a back-off).
    param($Settings, $User, [long]$NowMs = 0, [long]$BudgetMs = 60000, [switch]$Force, $Progress = $null)
    if ($NowMs -le 0) { $NowMs = Get-PantheonNewsNow }
    $options = Get-PantheonNewsOptions -User $User
    $state = Get-PantheonNewsState -Settings $Settings
    $result = [ordered]@{ at = $NowMs; feeds = @(); world = $null; backfill = $null }
    if ($Progress) { $Progress.step = 'In-game news' }
    $result.world = Update-PantheonWorldNews -Settings $Settings -State $state -NowMs $NowMs
    # (s59) Forum pages the player saved into news\inbox.
    $result['inbox'] = Import-PantheonNewsInbox -Settings $Settings -NowMs $NowMs
    [void](Update-PantheonNewsIndex -Settings $Settings)
    # The forum's feeds through the player's browser, when that is on and a browser is there (or the test stand-in).
    $useBrowser = $options.browser -and ([bool]$env:PANTHEON_NEWS_BROWSER_FAKE -or (-not $env:PANTHEON_NEWS_SOURCE -and (Test-PantheonNewsBrowserAvailable)))
    if ($useBrowser -and -not $state['browserReset']) {
        # Once, the first time: the failures stored while the forum refused plain requests are forgotten, so the
        # feeds are read at once instead of after their long back-off.
        foreach ($feed in $script:NewsFeeds) { if (Test-PantheonNewsBrowserFeed -Feed $feed) { $f = $state.feeds[$feed.key]; $f.failures = 0; $f.backoffUntil = 0; $f.problem = '' } }
        $state['browserReset'] = $true
    }
    $windows = @(Get-PantheonNewsWindows -Index @(Get-PantheonNewsIndex -Settings $Settings) -State $state -NowMs $NowMs)
    $due = Get-PantheonNewsDue -State $state -Options $options -Windows $windows -NowMs $NowMs
    $browserFeeds = @()
    foreach ($feed in $script:NewsFeeds) {
        $f = $state.feeds[$feed.key]
        $allowed = $Force -and ([long]$f.backoffUntil -le $NowMs) -and ($NowMs - [long]$f.checkedAt -ge $script:MinFeedGapMs)
        if (-not ($due.feeds -contains $feed.key) -and -not $allowed) { continue }
        if ($useBrowser -and (Test-PantheonNewsBrowserFeed -Feed $feed)) { $browserFeeds += $feed; continue }
        if ($Progress) { $Progress.step = $feed.name }
        $result.feeds += Update-PantheonNewsFeed -Settings $Settings -State $state -Feed $feed -NowMs $NowMs
        Save-PantheonNewsState -Settings $Settings -State $state
    }
    if ($browserFeeds.Count) {
        # One browser start for every due forum feed. The check state is shared with the helper's pages (the job's box).
        if ($Progress) { $Progress.step = 'The forum (through your browser)' }
        $check = $(if ($Progress -is [System.Collections.IDictionary] -and $Progress.Contains('check') -and $Progress['check']) { $Progress['check'] } else { New-PantheonNewsCheck })
        # (2026-12-17) After the feeds, the same tab reads the forum topics the in-game news links that are not kept.
        $topics = @(Get-PantheonNewsWantedTopics -Settings $Settings -State $state -NowMs $NowMs)
        $pages = @($browserFeeds | ForEach-Object { [pscustomobject]@{ url = $_.url; fixture = (Get-PantheonNewsFixtureName -Url $_.url) } }) +
            @($topics | ForEach-Object { [pscustomobject]@{ url = $_.url; fixture = (Get-PantheonNewsFixtureName -Url $_.url) } })
        # (2026-12-17) The forum's theme stylesheets come from a forum page's links: with none kept yet and no topic to
        # read, the PC Update Notes board page is read once as well (at most once a day while that fails).
        $styleBoard = ''
        if (-not $topics.Count -and -not (Get-PantheonForumStyle -Settings $Settings) -and ($NowMs - [long]$(if ($state.Contains('styleTriedAt')) { $state['styleTriedAt'] } else { 0 }) -ge 86400000)) {
            $styleBoard = $script:NewsFeeds[0].board
            $pages += [pscustomobject]@{ url = $styleBoard; fixture = (Get-PantheonNewsFixtureName -Url $styleBoard) }
            $state['styleTriedAt'] = $NowMs
        }
        $read =Invoke-PantheonNewsBrowserRead -Settings $Settings -Check $check -Feeds $pages
        $result['browser'] = [ordered]@{ ok = $read.ok; asked = $read.asked; outcome = $read.outcome; problem = $read.problem; browser = $read.browser }
        if ($read.ok) {
            $topicResults = @()
            foreach ($tp in $topics) {
                $a = $(if ($read.answers.ContainsKey($tp.url)) { $read.answers[$tp.url] } else { $null })
                if ($a) { Write-PantheonNewsLog -Settings $Settings -Url $tp.url -Ok ([int]$a.status -eq 200) -Bytes $a.text.Length -Problem $a.problem -Via 'browser' }
                $topicResults += [ordered]@{ id = $tp.id; result = (Save-PantheonNewsTopicAnswer -Settings $Settings -State $state -Topic $tp -Answer $a -NowMs $NowMs) }
            }
            $result['topics'] = $topicResults
            foreach ($u in @(@($topics | ForEach-Object { $_.url }) + @($styleBoard) | Where-Object { $_ })) {
                $a = $(if ($read.answers.ContainsKey($u)) { $read.answers[$u] } else { $null })
                if (-not $a -or [int]$a.status -ne 200 -or -not @(Get-PantheonForumStyleLinks -Html $a.text).Count) { continue }
                if ($u -eq $styleBoard) { Write-PantheonNewsLog -Settings $Settings -Url $u -Ok $true -Bytes $a.text.Length -Problem '' -Via 'browser' }
                $result['style'] = Update-PantheonForumStyle -Settings $Settings -Html $a.text -NowMs $NowMs
                break
            }
        }
        foreach ($feed in $browserFeeds) {
            $a = $(if ($read.answers.ContainsKey($feed.url)) { $read.answers[$feed.url] } else { $null })
            if (-not $a) { $a = [pscustomobject]@{ status = 0; text = ''; etag = ''; lastModified = ''; problem = $(if ($read.problem) { $read.problem } else { 'Not read' }) } }
            Write-PantheonNewsLog -Settings $Settings -Url $feed.url -Ok ($a.status -ge 200 -and $a.status -lt 400) -Bytes $a.text.Length -Problem $a.problem -Via 'browser'
            $result.feeds += Update-PantheonNewsFeed -Settings $Settings -State $state -Feed $feed -NowMs $NowMs -Answer $a
        }
        Save-PantheonNewsState -Settings $Settings -State $state
    }
    if ($due.backfill) {
        if ($Progress) { $Progress.step = 'Older posts (Wayback Machine)' }
        $result.backfill = Invoke-PantheonNewsBackfill -Settings $Settings -State $state -Options $options -NowMs $NowMs -BudgetMs $BudgetMs
    }
    $state.lastRunAt = $NowMs
    $state.lastResult = $result
    Save-PantheonNewsState -Settings $Settings -State $state
    [void](Update-PantheonNewsIndex -Settings $Settings)
    return $result
}

# (2026-12-25, memory) The coming windows, kept for the loop. It asks every 30 seconds (the game updater every 15) and the
# answer changes when a post or the state is written; until then the whole list of posts was read and sorted for nothing.
# Made again after ten minutes all the same, for what comes into reach as time passes. The list itself is not kept.
$script:NewsWindowsKept = $null
$script:NewsWindowsKeepMs = 600000

function Get-PantheonNewsWindowsNow {
    # The windows that have not ended, as Get-PantheonNewsWindows gives them, from the kept ones where nothing changed.
    # For reading only.
    param($Settings, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonNewsNow }
    $root = Get-PantheonNewsRoot -Settings $Settings
    $stamp = $root
    foreach ($n in 'index.json', 'state.json') {
        $f = New-Object System.IO.FileInfo((Join-Path $root $n))
        $stamp += $(if ($f.Exists) { '|{0}|{1}' -f $f.Length, $f.LastWriteTimeUtc.Ticks } else { '|none' })
    }
    $k = $script:NewsWindowsKept
    if (-not $k -or $k.stamp -cne $stamp -or $NowMs -lt $k.at -or ($NowMs - $k.at) -ge $script:NewsWindowsKeepMs) {
        $k = @{ stamp = $stamp; at = $NowMs; windows = @(Get-PantheonNewsWindows -Index @(Get-PantheonNewsIndex -Settings $Settings) -State (Get-PantheonNewsState -Settings $Settings) -NowMs $NowMs) }
        $script:NewsWindowsKept = $k
    }
    return @($k.windows | Where-Object { $null -ne $_ -and [long]$_.to -ge $NowMs })
}

function Test-PantheonNewsDueNow {
    # Whether a run is due: a feed to read or the back-fill to go on with (Get-PantheonNewsDue). What the loop asks; the
    # page's whole view is Get-PantheonNewsStatus.
    param($Settings, $User, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonNewsNow }
    $due = Get-PantheonNewsDue -State (Get-PantheonNewsState -Settings $Settings) -Options (Get-PantheonNewsOptions -User $User) -Windows @(Get-PantheonNewsWindowsNow -Settings $Settings -NowMs $NowMs) -NowMs $NowMs
    return [bool](@($due.feeds).Count -or $due.backfill)
}

function Get-PantheonNewsStatus {
    # Everything the page shows about the checks: per feed, open and coming windows, the next check, back-fill.
    param($Settings, $User, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = Get-PantheonNewsNow }
    $options = Get-PantheonNewsOptions -User $User
    $state = Get-PantheonNewsState -Settings $Settings
    $index = @(Get-PantheonNewsIndex -Settings $Settings)
    $windows = @(Get-PantheonNewsWindows -Index $index -State $state -NowMs $NowMs)
    $due = Get-PantheonNewsDue -State $state -Options $options -Windows $windows -NowMs $NowMs
    $feeds = @(foreach ($feed in $script:NewsFeeds) {
        $f = $state.feeds[$feed.key]
        [ordered]@{ key = $feed.key; name = $feed.name; url = $feed.url; checkedAt = $f.checkedAt; okAt = $f.okAt; status = $f.status; problem = $f.problem; backoffUntil = $f.backoffUntil; posts = $f.posts; due = ($due.feeds -contains $feed.key) }
    })
    $bf = $state.backfill
    return [ordered]@{
        now = $NowMs; options = $options; feeds = $feeds; windows = @($windows | Select-Object -First 20); active = @($due.active); nextAt = $due.nextAt
        lastRunAt = $state.lastRunAt; lastBuild = $state.lastBuild; habit = @(Get-PantheonNewsHabit -Index $index | Where-Object { $null -ne $_ })
        backfill = $(if ($bf) { [ordered]@{ months = $bf.months; phase = $bf.phase; queued = @($bf.queue).Count; kept = $bf.kept; older = $bf.older; missing = @($bf.missing); pausedUntil = $bf.pausedUntil; requests = $bf.requests; finishedAt = $bf.finishedAt } } else { $null })
        backfillDue = [bool]$due.backfill
        browserFound = $(if ($options.browser) { [bool](Test-PantheonNewsBrowserAvailable) } else { $null })
        posts = @($index).Count
    }
}

Export-ModuleMember -Function Invoke-PantheonNewsGet, Get-PantheonNewsFixtureName, ConvertFrom-PantheonNewsHtml, Get-PantheonNewsVersions, Get-PantheonNewsKind, Get-PantheonNewsAnnounced,
    Get-PantheonNewsRelevance, ConvertFrom-PantheonNewsFeed, ConvertFrom-PantheonWorldNews, ConvertFrom-PantheonForumTopic, Test-PantheonNewsBotPage,
    Save-PantheonNewsPost, Update-PantheonNewsIndex, Get-PantheonNewsIndex, Get-PantheonNewsPost, Get-PantheonNewsPostFile, Set-PantheonNewsRelevance, Get-PantheonNewsState,
    Get-PantheonNewsOptions, Get-PantheonNewsWindows, Get-PantheonNewsDue, Get-PantheonNewsAlerts, Get-PantheonNewsHabit, Update-PantheonNewsFeed, Update-PantheonWorldNews,
    Invoke-PantheonNewsBackfill, Invoke-PantheonNewsStep, Get-PantheonNewsStatus, Get-PantheonNewsWindowsNow, Test-PantheonNewsDueNow, New-PantheonNewsPost,
    Get-PantheonSiteNoteSlugs, ConvertFrom-PantheonSiteNote, Update-PantheonSiteNotes, Import-PantheonNewsInbox, ConvertFrom-PantheonSteamBbcode, ConvertFrom-PantheonSteamNews,
    ConvertTo-PantheonNewsMarkup, Get-PantheonForumStyleLinks, Get-PantheonForumStyle, Get-PantheonForumStyleFile, Update-PantheonForumStyle, New-PantheonNewsView
