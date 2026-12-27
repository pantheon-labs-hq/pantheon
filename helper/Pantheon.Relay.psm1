# Pantheon helper: calls to the Pantheon relay (social step 2, piece 1: connect). Asked by the owner on 2026-12-20:
# "start the Pantheon client side of the relay". The relay's API: the planning notes, 20-relay.md, "For Pantheon".
#
# What it does: keeps the relay's address (relay.json in the config folder; PANTHEON_RELAY overrides it for tests, or
# "off"), passes a call the page made and signed on to that one address, keeps the relay's 24-hour session token in
# memory only (never on disk, never handed to the page), and reads /v1/info (kept 10 minutes).
# What it sends where: only to the relay address set (default https://relay.pantheon-labs-hq.com), only what the page
# asked for, and only after the player pressed Connect on Mitra's You tab. Each call is one line in logs\requests.jsonl.
# (Piece 2) With a session held: the sealed envelopes the page made (social\out\) to the relay's mailbox, the inbox read
# into social\store\ after its checks, and the ids taken acknowledged. Nothing is opened here.
# (Piece 3) With a session held: slotted scope envelopes from social\out\ published to the player's feed, and the feeds of the
# friends the page names read into social\store\ after the same checks.
# (Piece 5) For linking a second PC: the pairing box's secret, which the page gives, as X-Pnth-Link to /v1/link/<id> only;
# never logged (the log keeps the path, and the box id there is a hash of the secret) and never kept.
# What it refuses: an address that is not https (http only on this PC, for a test relay); a path outside /v1/; a
# method other than GET or POST; an answer over 4 MB; following a redirect (a moved relay says so in /v1/info).
Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:RelayDefault = 'https://relay.pantheon-labs-hq.com'
$script:RelayUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:RelaySession = $null      # @{ url; token; exp } for the relay in use; dropped on a 401 or an address change
$script:RelayInfo = $null         # @{ url; at; text } the last /v1/info, kept 10 minutes
$script:RelayTimeoutMs = 5000      # (stability, 2026-12-20) each call: 5 s to connect and for each read; the helper waits meanwhile
$script:RelayDeadlineMs = 20000    # and 20 s for a whole answer, however it trickles in
$script:RelayBatch = $null         # a mail check under way: @{ at; down }. After its first failure its other calls are not made.
$script:RelayNotes = New-Object System.Collections.ArrayList   # the last problems caught here, newest last (GET /api/social/relay shows them)
if ($env:PANTHEON_RELAY_TIMEOUT_MS) { $script:RelayTimeoutMs = [int]$env:PANTHEON_RELAY_TIMEOUT_MS }
if ($env:PANTHEON_RELAY_DEADLINE_MS) { $script:RelayDeadlineMs = [int]$env:PANTHEON_RELAY_DEADLINE_MS }

function ConvertTo-PantheonRelayUrl {
    # A relay address, cleaned to scheme://host[:port], or '' when it is not one Pantheon will call.
    param([string]$Text)
    $t = ([string]$Text).Trim().TrimEnd('/')
    if ($t -match '^https://[A-Za-z0-9.-]+(:\d{1,5})?$') { return $t.ToLowerInvariant() }
    if ($t -match '^http://(127\.0\.0\.1|localhost)(:\d{1,5})?$') { return $t.ToLowerInvariant() }
    return ''
}

function Add-PantheonRelayNote {
    # Keeps a problem this module caught (the last 10), so none is dropped without a trace. Text only: never a token.
    param([string]$Text)
    [void]$script:RelayNotes.Add([ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); note = ([string]$Text).Substring(0, [Math]::Min(300, ([string]$Text).Length)) })
    while ($script:RelayNotes.Count -gt 10) { $script:RelayNotes.RemoveAt(0) }
}

function Get-PantheonRelayFile { param($Settings) return (Join-Path $Settings.ConfigRoot 'relay.json') }

function Get-PantheonRelayUrl {
    # The address in use: PANTHEON_RELAY (tests; "off" = none), else the one the player set, else the default.
    param($Settings)
    if ($env:PANTHEON_RELAY) { if ($env:PANTHEON_RELAY -eq 'off') { return '' }; return (ConvertTo-PantheonRelayUrl $env:PANTHEON_RELAY) }
    $file = Get-PantheonRelayFile -Settings $Settings
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        try { $saved = [System.IO.File]::ReadAllText($file, $script:RelayUtf8) | ConvertFrom-Json; $u = ConvertTo-PantheonRelayUrl ([string]$saved.url); if ($u) { return $u }; Add-PantheonRelayNote "relay.json names no usable address; the default is used" } catch { Add-PantheonRelayNote ("relay.json could not be read; the default is used: " + $_.Exception.Message) }
    }
    return $script:RelayDefault
}

function Set-PantheonRelayUrl {
    # The player's own relay address ('' = the default again). Drops the session and the info held.
    param($Settings, [string]$Url)
    $file = Get-PantheonRelayFile -Settings $Settings
    if (-not ([string]$Url).Trim()) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
    } else {
        $clean = ConvertTo-PantheonRelayUrl $Url
        if (-not $clean) { return @{ ok = $false; error = 'A relay address is https://name (or http://127.0.0.1:port for a test relay on this PC).' } }
        if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { New-Item -ItemType Directory -Path $Settings.ConfigRoot | Out-Null }
        [System.IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject ([ordered]@{ url = $clean }) -Compress), $script:RelayUtf8)
    }
    $script:RelaySession = $null; $script:RelayInfo = $null
    Stop-PantheonRelaySync   # (stability) the mail check under way too
    Stop-PantheonRelayLive -Settings $Settings   # (piece 4) the live link goes with the session, and a new address starts its waits afresh
    $script:RelayLiveRetry = @{ at = 0; wait = 0 }; $script:RelayLiveStopToken = ''; $script:RelayLiveEnd = $null
    return @{ ok = $true; url = (Get-PantheonRelayUrl -Settings $Settings) }
}

function Test-PantheonRelayPath {
    # A relay path the page may ask for: /v1/... with plain characters, and an optional plain query.
    # ~ $ * = too: a friend code's last character is a check symbol, and those are 4 of its 37 (about 1 code in 9).
    param([string]$Path)
    return ($Path.Length -le 300 -and $Path -match '^/v1/[A-Za-z0-9/_.~$*=-]*(\?[A-Za-z0-9=&_.%-]*)?$' -and $Path -notmatch '\.\.')
}

function Write-PantheonRelayLog {
    # One line in logs\requests.jsonl per relay call, as the helper writes for its other outside requests (the same
    # fields; the helper does not export its own writer, so this module has one). The path only: never a query or body.
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
        $line = (($entry | ConvertTo-Json -Compress) + "`n"); $logFile = Join-Path $logDir 'requests.jsonl'
        for ($try = 1; ; $try++) { try { [System.IO.File]::AppendAllText($logFile, $line, $script:RelayUtf8); break } catch [System.IO.IOException] { if ($try -ge 5) { throw }; Start-Sleep -Milliseconds 20 } }   # (the background mail check writes here too)
    } catch { Add-PantheonRelayNote ("a relay call could not be written to logs\requests.jsonl: " + $_.Exception.Message) }
}

function Invoke-PantheonRelayRequest {
    # One call to the relay. Returns @{ status; text; load; poll; etag; problem }. Never throws.
    param($Settings, [string]$Url, [string]$Method, [string]$Path, [string]$BodyText, [string]$Auth, [string]$Bearer, [string]$IfNoneMatch, [string]$Link, [string]$Admin)
    $result = @{ status = 0; text = ''; load = $null; poll = $null; etag = ''; problem = '' }
    # (Stability) In a mail check, once one call failed (no answer, 5xx, 429) the rest are not made: the helper answers
    # one request at a time, and a relay that is down would hold it for each friend's feed in turn.
    $batch = $script:RelayBatch
    if ($batch -and ([Environment]::TickCount - $batch.at) -gt 120000) { $script:RelayBatch = $null; $batch = $null }
    if ($batch -and $batch.down) { $result.problem = $batch.down; return $result }
    $worker = $script:RelayWorkerBox   # (background mail check) stopped: no further call; the one under way can be aborted
    if ($worker -and $worker.cancel) { $result.problem = 'the mail check was stopped'; return $result }
    $bytesIn = 0
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $request = [System.Net.HttpWebRequest]::Create($Url + $Path)
        $request.Method = $Method; $request.Timeout = $script:RelayTimeoutMs; $request.ReadWriteTimeout = $script:RelayTimeoutMs; $request.AllowAutoRedirect = $false
        $request.UserAgent = 'Pantheon'; $request.Accept = 'application/json'
        if ($Auth) { $request.Headers.Add('X-Pnth-Auth', $Auth) }
        if ($Bearer) { $request.Headers.Add('Authorization', 'Bearer ' + $Bearer) }
        if ($IfNoneMatch) { $request.Headers.Add('If-None-Match', $IfNoneMatch) }
        if ($Link) { $request.Headers.Add('X-Pnth-Link', $Link) }   # (piece 5) the pairing box's secret: sent, never logged
        if ($Admin) { $request.Headers.Add('X-Pnth-Admin', $Admin) }   # (piece 6) a moderator's signature, made in the page: sent, never logged
        if ($worker) { $worker.request = $request; $worker.since = [Environment]::TickCount }   # (fault pass) since: how long it has been under way
        if ($Method -eq 'POST') {
            $bytes = $script:RelayUtf8.GetBytes([string]$BodyText)
            $request.ContentType = 'application/json'
            $stream = $request.GetRequestStream(); try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Close() }
        }
        try { $answer = $request.GetResponse() } catch [System.Net.WebException] { if ($_.Exception.Response) { $answer = $_.Exception.Response } else { throw } }
        try {
            $result.status = [int]$answer.StatusCode
            $result.load = $answer.Headers['X-Pnth-Load']; $result.poll = $answer.Headers['X-Pnth-Poll']; $result.etag = [string]$answer.Headers['ETag']
            $reader = New-Object System.IO.StreamReader($answer.GetResponseStream(), $script:RelayUtf8)
            $buffer = New-Object char[] 65536; $sb = New-Object System.Text.StringBuilder
            while (($n = $reader.Read($buffer, 0, $buffer.Length)) -gt 0) {
                [void]$sb.Append($buffer, 0, $n)
                if ($sb.Length -gt 4MB) { $result.problem = 'the answer was too long'; $result.status = 0; break }
                if ($clock.ElapsedMilliseconds -gt $script:RelayDeadlineMs) { $result.problem = 'the relay''s answer was too slow'; $result.status = 0; break }
            }
            if (-not $result.problem) { $result.text = $sb.ToString() }
            $bytesIn = $sb.Length
        } finally { $answer.Close() }
    } catch [System.Net.WebException] {
        $result.problem = $(if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::Timeout) { 'the relay did not answer in time' } else { 'the relay could not be reached' })
        Add-PantheonRelayNote ('calling ' + $Url + ($Path -split '\?')[0] + ': ' + $_.Exception.Message)
    } catch { $result.problem = 'the relay could not be reached'; Add-PantheonRelayNote ('calling ' + $Url + ($Path -split '\?')[0] + ' failed here: ' + $_.Exception.Message) }
    if ($worker) { $worker.request = $null }
    # (2026-12-27) A daily limit reached for one kind of call says nothing about the others: with no more mail to send
    # today, the inbox and friends' feeds are still read.
    if ($batch -and ($result.status -eq 0 -or $result.status -ge 500 -or ($result.status -eq 429 -and -not (Test-PantheonRelayDayLimit $result.status $result.text)))) { $batch.down = $(if ($result.problem) { $result.problem } else { 'the relay answered ' + $result.status }) }
    Write-PantheonRelayLog -Settings $Settings -Url ($Url + ($Path -split '\?')[0]) -Ok ($result.status -ge 200 -and $result.status -lt 400) -Bytes $bytesIn -Problem $result.problem
    return $result
}

function Get-PantheonRelayInfo {
    # /v1/info for the address in use (kept 10 minutes; Force reads it again). @{ ok; url; info (text) ; problem }.
    param($Settings, [switch]$Force, [long]$NowMs)
    $url = Get-PantheonRelayUrl -Settings $Settings
    if (-not $url) { return @{ ok = $false; url = ''; problem = 'off' } }
    if (-not $Force -and $script:RelayInfo -and $script:RelayInfo.url -eq $url -and ($NowMs - $script:RelayInfo.at) -lt 600000) { return @{ ok = $true; url = $url; info = $script:RelayInfo.text } }
    $r = Invoke-PantheonRelayRequest -Settings $Settings -Url $url -Method 'GET' -Path '/v1/info'
    if ($r.status -ne 200) { return @{ ok = $false; url = $url; problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status }) } }
    $script:RelayInfo = @{ url = $url; at = $NowMs; text = $r.text }
    return @{ ok = $true; url = $url; info = $r.text }
}

function Test-PantheonRelayInfoHeld {
    # (Fault pass) Whether /v1/info for the address in use is held and fresh (read within 10 minutes): answered at once.
    param($Settings, [long]$NowMs)
    $url = Get-PantheonRelayUrl -Settings $Settings
    return [bool]($url -and $script:RelayInfo -and $script:RelayInfo.url -eq $url -and ($NowMs - $script:RelayInfo.at) -lt 600000)
}
function Test-PantheonRelayOn {
    # (piece 2) Whether the player has connected this PC to a relay: me.json's relay.on, read here so the page can
    # tell at start without reading the identity. Read only; a file that cannot be read counts as off.
    param($Settings)
    $me = Join-Path (Join-Path $Settings.DataRoot 'social') 'me.json'
    foreach ($p in @($me, ($me + '.prev'))) {
        if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { continue }
        try {
            $o = (New-PantheonRelayJson).DeserializeObject([System.IO.File]::ReadAllText($p, $script:RelayUtf8))
            if ($o -is [System.Collections.Generic.Dictionary[string, object]]) {
                $r = $null; if ($o.ContainsKey('relay')) { $r = $o['relay'] }
                return [bool]($r -is [System.Collections.Generic.Dictionary[string, object]] -and $r.ContainsKey('on') -and $r['on'] -eq $true)
            }
        } catch { Add-PantheonRelayNote ('me.json could not be read for the relay switch: ' + $_.Exception.Message) }
    }
    return $false
}

function Get-PantheonRelayState {
    # What the page shows: the address, whether a session is held (never the token) and until when.
    param($Settings, [long]$NowMs)
    $url = Get-PantheonRelayUrl -Settings $Settings
    $has = [bool]($script:RelaySession -and $script:RelaySession.url -eq $url -and $script:RelaySession.exp -gt $NowMs)
    return [ordered]@{ url = $url; isDefault = ($url -eq $script:RelayDefault); on = (Test-PantheonRelayOn -Settings $Settings); session = $has; sessionExp = $(if ($has) { $script:RelaySession.exp } else { 0 }); notes = @($script:RelayNotes); mail = (Get-PantheonRelayMailState -Settings $Settings) }
}

function New-PantheonRelayRefusal {
    # A call refused here, before anything is sent: the same fields as an answer, so the route can read them all.
    param([int]$Status = 0, [string]$Problem, [string]$Body = '')
    return @{ ok = $false; status = $Status; load = $null; poll = $null; etag = ''; body = $Body; problem = $Problem }
}

function Invoke-PantheonRelaySyncNow {
    # (Moved from the helper's /api/social/relay/sync route for the background mail check, 2026-12-20.) One mail check:
    # the sealed envelopes waiting in social\out\ sent, the inbox read into the store (the social module's checks),
    # what was taken acknowledged; this player's slotted parts published, the feeds of the friends named (fingerprint
    # hex) read into the store, parts a friend deleted dropped. Without a session: nothing sent. Returns the summary.
    param($Settings, [string[]]$Friends, [long]$NowMs)   # (Friends: not $Feeds, which the body uses for what came)
    Open-PantheonRelayBatch   # (stability) after the first failure the check's other relay calls are not made
    $sent = Send-PantheonRelayMail -Settings $Settings -NowMs $NowMs
    $sync = [ordered]@{ ok = $false; sent = $sent.sent; unknown = $sent.unknown; waiting = $sent.waiting; limited = [bool]$sent.limited; added = 0; known = 0; bad = 0; skipped = 0; notices = 0; requests = 0; notModified = $false; problem = [string]$sent.problem }
    if ($sent.problem -ne 'auth_session') {
        $got = Receive-PantheonRelayMail -Settings $Settings -NowMs $NowMs
        $sync.notModified = $got.notModified; $sync.skipped = $got.skipped; $sync.notices = $got.notices; $sync.requests = $got.requests
        if ($got.problem) { $sync.problem = $got.problem }
        $kept = $true
        if ($got.envs -gt 0) {
            $imp = Import-PantheonSocialBundle -Settings $Settings -Text $got.bundle -NowMs $NowMs -RelayHashes $got.hashes -RelayMarks $got.marks
            if ($imp.ok) { $sync.added = $imp.added; $sync.known = $imp.known; $sync.bad = $imp.bad } else { $kept = $false; $sync.problem = 'the mail could not be kept: ' + $imp.error }
        }
        if (-not $got.problem -and -not $got.notModified -and $kept) {
            $ack = Confirm-PantheonRelayMail -Settings $Settings -NowMs $NowMs -Ids $got.ids -Etag $got.etag
            if (-not $ack.ok) { $sync.problem = $ack.problem }
        }
        # (Social step 2, piece 3) Feeds: this player's slotted parts published; the feeds of the friends the page
        # names (POST { feeds: [fingerprint hex] }) read into the store; parts a friend deleted dropped.
        $feedOwners = @($Friends | Where-Object { $_ })
        $pub = Send-PantheonRelayFeed -Settings $Settings -NowMs $NowMs
        $sync['published'] = $pub.published; if ($pub.limited) { $sync.limited = $true }
        if ($pub.problem -and -not $sync.problem) { $sync.problem = $pub.problem }
        $sync['feedParts'] = 0; $sync['feedsUnchanged'] = 0; $sync['feedDropped'] = 0
        if ($feedOwners.Count -and $pub.problem -ne 'auth_session') {
            $feeds = Receive-PantheonRelayFeeds -Settings $Settings -NowMs $NowMs -Owners $feedOwners
            $sync.feedsUnchanged = $feeds.notModified; $sync.skipped += $feeds.skipped
            if ($feeds.problem -and -not $sync.problem) { $sync.problem = $feeds.problem }
            $feedKept = $true
            if ($feeds.envs -gt 0) {
                $imp = Import-PantheonSocialBundle -Settings $Settings -Text $feeds.bundle -NowMs $NowMs
                if ($imp.ok) { $sync.feedParts = $imp.added; $sync.added += $imp.added } else { $feedKept = $false; if (-not $sync.problem) { $sync.problem = 'the parts could not be kept: ' + $imp.error } }
            }
            if (@($feeds.deleted).Count) { $sync.feedDropped = Remove-PantheonSocialEnvelopes -Settings $Settings -Ids $feeds.deleted }
            if ($feedKept) { Save-PantheonRelayFeedTags -Settings $Settings -Tags $feeds.tags }
        }
    }
    Close-PantheonRelayBatch
    $sync.ok = -not $sync.problem
    return $sync
}

# ---- (stability, 2026-12-20) the mail check in the background ----
# Asked through the lead session: "run the mail check in a background runspace like the live link, so the request loop
# never waits on the relay." POST /api/social/relay/sync starts one (only one at a time) in a runspace kept for it,
# which loads its own copies of the modules the helper names (this one and the social module: a late module never
# names another late module's file) and is given the session (in memory, never written);
# the page asks GET /api/social/relay/sync until it is done. It is stopped (its call under way aborted) when the relay
# is turned off, its address changes, the session ends, or it runs 3 minutes. Its notes come back here when it ends,
# and a session the relay refused is dropped here too.
$script:RelaySyncJob = $null       # the check under way: @{ shell; handle; box; at; url; token; stopped }
$script:RelaySyncSpace = $null     # the runspace kept for it
$script:RelaySyncMaxMs = 180000
$script:RelayWorkerBox = $null     # in that runspace: @{ cancel; request } shared with the job here
$script:RelaySyncScript = {
    param($modules, $settings, $session, $feeds, $now, $box)
    try {
        if (-not (Get-Command Invoke-PantheonRelaySyncNow -ErrorAction SilentlyContinue)) {
            foreach ($m in @($modules)) { Import-Module $m -DisableNameChecking }
        }
        Set-PantheonRelayWorker -Session $session -Box $box
        $r = Invoke-PantheonRelaySyncNow -Settings $settings -Friends $feeds -NowMs $now
        $end = Get-PantheonRelayWorkerEnd
        return @{ result = $r; notes = $end.notes; session = $end.session; problem = '' }
    } catch { return @{ result = $null; notes = @(); session = $true; problem = $_.Exception.Message } }
}
function Set-PantheonRelayWorker {
    # In the background runspace: the session to use and the box shared with the job (cancel; the call under way).
    # Info (a page call): the /v1/info held in the helper, so a read within 10 minutes is not made again.
    param($Session, $Box, $Info)
    $script:RelaySession = $Session; $script:RelayWorkerBox = $Box; $script:RelayNotes.Clear(); $script:RelayInfo = $Info
}
function Get-PantheonRelayWorkerEnd { return @{ notes = @($script:RelayNotes); session = [bool]$script:RelaySession; held = $script:RelaySession; info = $script:RelayInfo } }

function Stop-PantheonRelaySync {
    # Stops the check under way at once: no further call, the one under way aborted. Collected by the next look.
    $j = $script:RelaySyncJob
    if (-not $j -or $j.stopped) { return }
    $j.stopped = $true; $j.box.cancel = $true
    try { $req = $j.box.request; if ($req) { $req.Abort() } } catch { }
    try { [void]$j.shell.BeginStop($null, $null) } catch { }
}
function Receive-PantheonRelaySyncJob {
    # A finished check: its summary (or why it has none), its notes kept here, a refused session dropped here.
    $j = $script:RelaySyncJob
    if (-not $j -or -not $j.handle.IsCompleted) { return $null }
    $script:RelaySyncJob = $null
    $out = $null; $why = ''
    try { $o = $j.shell.EndInvoke($j.handle); if ($o -and $o.Count) { $out = $o[0] } } catch { $why = $_.Exception.Message }
    try { $j.shell.Dispose() } catch { }
    if ($out) { foreach ($n in @($out.notes)) { if ($n) { [void]$script:RelayNotes.Add($n) } }; while ($script:RelayNotes.Count -gt 10) { $script:RelayNotes.RemoveAt(0) } }
    if ($out -and -not $out.session -and $script:RelaySession -and $script:RelaySession.token -eq $j.token) { $script:RelaySession = $null }
    if ($out -and $out.result) { $r = $out.result; if ($j.stopped) { $r['ok'] = $false; $r['problem'] = 'the mail check was stopped' }; return $r }   # (a stopped check may end on its aborted call)
    if ($j.stopped) { return [ordered]@{ ok = $false; problem = 'the mail check was stopped' } }
    $text = $(if ($out -and $out.problem) { $out.problem } else { $why })
    Add-PantheonRelayNote ('the mail check failed here: ' + $text)
    return [ordered]@{ ok = $false; problem = 'the mail check failed here' }
}
function Test-PantheonRelaySyncKeep {
    # Stops the check under way when the relay was turned off, its address changed, the session ended, or it ran too long.
    param($Settings, [long]$NowMs)
    $j = $script:RelaySyncJob
    if (-not $j -or $j.stopped) { return }
    $s = $script:RelaySession
    if (-not (Test-PantheonRelayOn -Settings $Settings) -or (Get-PantheonRelayUrl -Settings $Settings) -ne $j.url -or -not $s -or $s.token -ne $j.token -or ($NowMs - $j.at) -gt $script:RelaySyncMaxMs) { Stop-PantheonRelaySync }
}
function Start-PantheonRelaySync {
    # POST /api/social/relay/sync: starts a check, or says one is running. Without a session nothing is sent, so that
    # answer comes at once. A finished check nobody asked for is collected (its summary dropped) first.
    # Modules: the full paths of the modules the check needs in its runspace, given by the helper (which loads them).
    param($Settings, [string[]]$Feeds, [long]$NowMs, [string[]]$Modules)
    Test-PantheonRelaySyncKeep -Settings $Settings -NowMs $NowMs
    [void](Receive-PantheonRelaySyncJob)
    if ($script:RelaySyncJob) { return [ordered]@{ state = 'running'; ok = $false; since = $script:RelaySyncJob.at } }
    if (-not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs)) { $r = Invoke-PantheonRelaySyncNow -Settings $Settings -Friends $Feeds -NowMs $NowMs; $r['state'] = 'done'; return $r }
    if (-not $script:RelaySyncSpace -or $script:RelaySyncSpace.RunspaceStateInfo.State -ne 'Opened') {
        if ($script:RelaySyncSpace) { try { $script:RelaySyncSpace.Dispose() } catch { } }
        $script:RelaySyncSpace = [runspacefactory]::CreateRunspace(); $script:RelaySyncSpace.Open()
    }
    $box = [hashtable]::Synchronized(@{ cancel = $false; request = $null })
    $s = $script:RelaySession
    $shell = [powershell]::Create(); $shell.Runspace = $script:RelaySyncSpace
    [void]$shell.AddScript($script:RelaySyncScript).AddArgument(@($Modules)).AddArgument($Settings).AddArgument(@{ url = $s.url; token = $s.token; exp = $s.exp }).AddArgument(@($Feeds)).AddArgument($NowMs).AddArgument($box)
    $script:RelaySyncJob = @{ shell = $shell; handle = $shell.BeginInvoke(); box = $box; at = $NowMs; url = $s.url; token = $s.token; stopped = $false }
    return [ordered]@{ state = 'running'; ok = $false; since = $NowMs }
}
function Get-PantheonRelaySync {
    # GET /api/social/relay/sync: 'running', 'done' with the summary (once), or 'idle'.
    param($Settings, [long]$NowMs)
    Test-PantheonRelaySyncKeep -Settings $Settings -NowMs $NowMs
    $r = Receive-PantheonRelaySyncJob
    if ($r) { $r['state'] = 'done'; return $r }
    if ($script:RelaySyncJob) { return [ordered]@{ state = 'running'; ok = $false; since = $script:RelaySyncJob.at } }
    return [ordered]@{ state = 'idle'; ok = $false }
}
# (Stability) A mail check's calls as one batch: Open at its start, Close at its end (a batch left open lapses after 2 min).
function Test-PantheonRelayDayLimit {
    # True when an answer is the relay's own "over today's limit" (its JSON says error: limit), not a busy relay or the
    # network in front of it, which answer 429 too.
    param([int]$Status, [string]$Text)
    return ($Status -eq 429 -and $Text -match '^\s*\{[^{}]*"error"\s*:\s*"limit"')
}
function Open-PantheonRelayBatch { $script:RelayBatch = @{ at = [Environment]::TickCount; down = '' } }
function Close-PantheonRelayBatch { $script:RelayBatch = $null }

function Invoke-PantheonRelayCall {
    # A call the page asked for: { method, path, body, auth, session }. auth is the page's X-Pnth-Auth (device-signed
    # calls); session = true sends the held session. A new session from POST /v1/session is kept here and only its end
    # time is passed back. Returns @{ ok; status; load; poll; etag; body (text) ; problem }.
    param($Settings, $Call, [long]$NowMs, [switch]$ForPage)
    $url = Get-PantheonRelayUrl -Settings $Settings
    if (-not $url) { return (New-PantheonRelayRefusal -Problem 'The relay is turned off.') }
    $get = { param($n) if ($Call -and $Call.PSObject.Properties[$n]) { $Call.$n } else { $null } }
    $method = ([string](& $get 'method')).ToUpperInvariant(); $path = [string](& $get 'path')
    if (@('GET', 'POST') -notcontains $method) { return (New-PantheonRelayRefusal -Problem 'Only GET and POST go to the relay.') }
    if (-not (Test-PantheonRelayPath $path)) { return (New-PantheonRelayRefusal -Problem 'That is not a relay path.') }
    $auth = [string](& $get 'auth')
    # (Piece 5) The pairing box's secret, for /v1/link/<id> only: 32 bytes as base64url. Never logged or kept.
    $link = [string](& $get 'link')
    if ($link -and ($link -notmatch '^[A-Za-z0-9_-]{43}$' -or $path -notmatch '^/v1/link/[A-Za-z0-9_-]{22}$')) { return (New-PantheonRelayRefusal -Problem 'A link secret goes only to a pairing box.') }
    # (Piece 6, moderation) A moderator's signature (X-Pnth-Admin), made in the page with the moderator's key: only for a
    # POST to /v1/admin/<action>, never with a device signature or the session. Sent, never logged or kept.
    $admin = [string](& $get 'admin')
    if ($admin -and ($admin -notmatch '^1\.[A-Za-z0-9_-]{43}\.\d{1,16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{86}$' -or $method -ne 'POST' -or $path -notmatch '^/v1/admin/[a-z]{3,12}$' -or $auth -or [bool](& $get 'session'))) { return (New-PantheonRelayRefusal -Problem 'A moderator signature goes only with a POST to /v1/admin.') }
    if ($auth -and $auth -notmatch '^1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.\d{1,16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$') { return (New-PantheonRelayRefusal -Problem 'The device signature is not in the right shape.') }
    $bearer = ''
    if ([bool](& $get 'session')) {
        if (-not ($script:RelaySession -and $script:RelaySession.url -eq $url -and $script:RelaySession.exp -gt ($NowMs + 60000))) { return (New-PantheonRelayRefusal -Status 401 -Problem 'auth_session' -Body '{"error":"auth_session"}') }
        $bearer = $script:RelaySession.token
    }
    $r = Invoke-PantheonRelayRequest -Settings $Settings -Url $url -Method $method -Path $path -BodyText ([string](& $get 'body')) -Auth $auth -Bearer $bearer -IfNoneMatch ([string](& $get 'ifNoneMatch')) -Link $link -Admin $admin
    $text = $r.text
    if ($r.status -eq 401 -and $bearer) { $script:RelaySession = $null }
    if ($r.status -eq 200 -and $method -eq 'POST' -and $path -eq '/v1/session') {
        try {
            $o = $text | ConvertFrom-Json
            if ($o.PSObject.Properties['token'] -and [string]$o.token -match '^[A-Za-z0-9_-]{20,200}$') {
                $script:RelaySession = @{ url = $url; token = [string]$o.token; exp = [long]$o.exp }
                $text = ConvertTo-Json -InputObject ([ordered]@{ ok = $true; exp = [long]$o.exp }) -Compress
            } elseif ($o.PSObject.Properties['ended']) { $script:RelaySession = $null }
        } catch { $text = '{"error":"bad_answer"}'; $r.status = 502; Add-PantheonRelayNote 'the relay''s answer to POST /v1/session could not be read as a session' }   # (fixed words: the answer may hold a token)
    }
    $ok = ($r.status -ge 200 -and $r.status -lt 300) -or $r.status -eq 304
    # (Stability) -ForPage (the page's calls): the answer goes on only as one JSON object, read and written again here:
    # broken JSON, more than one value, or anything else is no answer (ok false), so the helper's own answer always reads.
    # The helper's own reads (mail bodies, checked by their hash) keep the relay's bytes.
    if ($ForPage -and $text -and $text.Trim()) {
        try {
            $js = New-PantheonRelayJson; $o = $js.DeserializeObject($text)
            if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]])) { throw 'not one object' }
            $text = $js.Serialize($o)
        } catch {
            $text = ''; $ok = $false
            if (-not $r.problem) { $r.problem = 'the relay''s answer could not be read' }
            Add-PantheonRelayNote ('the relay''s answer to ' + $method + ' ' + ($path -split '\?')[0] + ' (' + $r.status + ') is not one JSON object')   # (never the answer: it may hold a token)
        }
    }
    return @{ ok = $ok; status = $r.status; load = $r.load; poll = $r.poll; etag = $r.etag; body = $text; problem = $r.problem }
}

# ---- (stability, 2026-12-20, fault pass) the page's relay calls in the background ----
# Asked through the lead session: "fault injection ... check that Pantheon stays responsive". A call the page made
# (POST /api/social/relay, /relay/info) ran in the helper's request loop, which answers one request at a time: a relay
# that was slow or out of reach held all of Pantheon for up to the call's deadline (20 s), each time. Now each runs in a
# small pool of runspaces. The helper waits for it while it is quick (the relay's request under way for under half a
# second: a relay that answers is answered at once, as before); a slower one is answered { pending, id } and the page
# asks GET /api/social/relay/call?id= until it is done. A call still running after a minute is aborted.
$script:RelayPagePool = $null
$script:RelayPageJobs = @{}        # id -> @{ shell; handle; at; box; token; url; kind }
# (Review 0.1.92 helper #17) Ids count on from this process's start in ms, so a page still asking for call?id=N after
# Pantheon restarted (an update) finds no call rather than another call's answer.
$script:RelayPageId = [long][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$script:RelayPageQuickMs = 500     # the relay's request under way longer than this: the page is told to ask again
$script:RelayPageHoldMs = 2500     # the most the helper waits for a call (a runspace loading its modules the first time: about 1 s)
$script:RelayPageMaxMs = 60000
$script:RelayPageScript = {
    param($modules, $settings, $session, $info, $kind, $call, $force, $now, $box)
    try {
        if (-not (Get-Command Invoke-PantheonRelayCall -ErrorAction SilentlyContinue)) {
            foreach ($m in @($modules)) { Import-Module $m -DisableNameChecking }
        }
        Set-PantheonRelayWorker -Session $session -Box $box -Info $info
        $r = $(if ($kind -eq 'info') { Get-PantheonRelayInfo -Settings $settings -Force:$force -NowMs $now } else { Invoke-PantheonRelayCall -Settings $settings -Call $call -NowMs $now -ForPage })
        $end = Get-PantheonRelayWorkerEnd
        return @{ result = $r; notes = $end.notes; held = $end.held; info = $end.info; problem = '' }
    } catch { return @{ result = $null; notes = @(); held = 'keep'; info = $null; problem = $_.Exception.Message } }
}
function Start-PantheonRelayPageCall {
    # Kind 'call' (Call: the page's call) or 'info' (Force: read /v1/info again). @{ done; kind; result } or @{ pending; id }.
    param($Settings, [string]$Kind, $Call, [switch]$Force, [long]$NowMs, [string[]]$Modules)
    if (-not $script:RelayPagePool -or $script:RelayPagePool.RunspacePoolStateInfo.State -ne 'Opened') {
        if ($script:RelayPagePool) { try { $script:RelayPagePool.Dispose() } catch { } }
        $script:RelayPagePool = [runspacefactory]::CreateRunspacePool(1, 3); $script:RelayPagePool.Open()
    }
    $busy = $script:RelayPagePool.GetAvailableRunspaces() -lt 1
    $box = [hashtable]::Synchronized(@{ cancel = $false; request = $null; since = 0 })
    $s = $script:RelaySession; $i = $script:RelayInfo
    $shell = [powershell]::Create(); $shell.RunspacePool = $script:RelayPagePool
    [void]$shell.AddScript($script:RelayPageScript).AddArgument(@($Modules)).AddArgument($Settings).AddArgument($(if ($s) { @{ url = $s.url; token = $s.token; exp = $s.exp } } else { $null })).AddArgument($(if ($i) { @{ url = $i.url; at = $i.at; text = $i.text } } else { $null })).AddArgument($Kind).AddArgument($Call).AddArgument([bool]$Force).AddArgument($NowMs).AddArgument($box)
    $script:RelayPageId++
    $id = [string]$script:RelayPageId
    $job = @{ shell = $shell; handle = $shell.BeginInvoke(); at = $NowMs; box = $box; token = $(if ($s) { $s.token } else { '' }); url = (Get-PantheonRelayUrl -Settings $Settings); kind = $Kind }
    $script:RelayPageJobs[$id] = $job
    # (Review 0.1.92 helper #7) With every runspace of the pool busy, this call is queued and its request cannot start:
    # waiting for it would hold all of Pantheon RelayPageHoldMs for each call of a batch. It is answered pending at once.
    if ($busy) { return @{ pending = $true; id = $id } }
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $job.handle.IsCompleted -and $clock.ElapsedMilliseconds -lt $script:RelayPageHoldMs) {
        [void]$job.handle.AsyncWaitHandle.WaitOne(25)
        $since = [long]$box.since
        if ($since -and ([Environment]::TickCount - $since) -gt $script:RelayPageQuickMs) { break }
    }
    return (Receive-PantheonRelayPageCall -Settings $Settings -Id $id -NowMs $NowMs)
}
function Receive-PantheonRelayPageCall {
    # A page call by its id: @{ pending; id } while it runs, else @{ done; kind; result } (once). Old ones are aborted.
    param($Settings, [string]$Id, [long]$NowMs)
    foreach ($k in @($script:RelayPageJobs.Keys)) {
        $o = $script:RelayPageJobs[$k]
        if ($k -ne $Id -and $o.handle.IsCompleted -and ($NowMs - $o.at) -gt $script:RelayPageMaxMs) { try { $o.shell.Dispose() } catch { }; $script:RelayPageJobs.Remove($k) }   # never asked for again
    }
    $j = $script:RelayPageJobs[$Id]
    if (-not $j) { return @{ done = $true; kind = 'call'; result = @{ ok = $false; status = 0; load = $null; poll = $null; etag = ''; body = ''; problem = 'the relay call was not found here (was Pantheon restarted?)' } } }
    $fail = { param([string]$why) if ($j.kind -eq 'info') { @{ ok = $false; url = $j.url; problem = $why } } else { @{ ok = $false; status = 0; load = $null; poll = $null; etag = ''; body = ''; problem = $why } } }
    if (-not $j.handle.IsCompleted) {
        if (($NowMs - $j.at) -le $script:RelayPageMaxMs) { return @{ pending = $true; id = $Id } }
        $j.box.cancel = $true; try { $req = $j.box.request; if ($req) { $req.Abort() } } catch { }; try { [void]$j.shell.BeginStop($null, $null) } catch { }
        $script:RelayPageJobs.Remove($Id)
        Add-PantheonRelayNote 'a relay call ran a minute and was stopped'
        return @{ done = $true; kind = $j.kind; result = (& $fail 'the relay did not answer in time') }
    }
    $script:RelayPageJobs.Remove($Id)
    $out = $null; $why = ''
    try { $o = $j.shell.EndInvoke($j.handle); if ($o -and $o.Count) { $out = $o[0] } } catch { $why = $_.Exception.Message }
    try { $j.shell.Dispose() } catch { }
    if (-not $out -or -not $out.result) {
        $text = $(if ($out -and $out.problem) { $out.problem } else { $why })
        Add-PantheonRelayNote ('a relay call failed here: ' + $text)
        return @{ done = $true; kind = $j.kind; result = (& $fail 'the relay call failed here') }
    }
    foreach ($n in @($out.notes)) { if ($n) { [void]$script:RelayNotes.Add($n) } }
    while ($script:RelayNotes.Count -gt 10) { $script:RelayNotes.RemoveAt(0) }
    # The session as the call left it: a new one (POST /v1/session) is kept; one the relay refused is dropped. Only for
    # the address still in use, and never over a session made meanwhile by another call. (Review 0.1.92 helper #2) Only
    # a session the call itself made (a token other than the one it was given): every call hands back the session it
    # had, and taking that would bring back one dropped while it ran (a 401, a sign-out), with no new one ever opened.
    $cur = $script:RelaySession; $held = $out.held; $url = Get-PantheonRelayUrl -Settings $Settings
    if (-not ($held -is [string] -and $held -eq 'keep')) {
        if ($held -and $held.url -eq $url -and $held.token -ne $j.token -and (-not $cur -or $cur.token -eq $j.token)) { $script:RelaySession = @{ url = $held.url; token = $held.token; exp = [long]$held.exp } }
        elseif (-not $held -and $cur -and $j.token -and $cur.token -eq $j.token) { $script:RelaySession = $null }
    }
    $info = $out.info
    if ($info -and $info.url -eq $url -and (-not $script:RelayInfo -or [long]$info.at -gt [long]$script:RelayInfo.at)) { $script:RelayInfo = @{ url = $info.url; at = [long]$info.at; text = [string]$info.text } }
    return @{ done = $true; kind = $j.kind; result = $out.result }
}


# ---- (piece 2) mail: sealed envelopes out through the relay, the inbox in ----
# Asked by the owner on 2026-12-20 ("yes, start both", through the lead session): sending and getting mail through the
# relay's mailbox. Only with a session held (the player pressed Connect, and the page opened today's session): without
# one nothing here calls the relay. Only "seal" envelopes the page made (social\out\) are sent, as the page wrote them;
# what comes in is checked here (shape, the sender the relay names, a body's hash) and the page opens it from the store.
# relay-mail.json (social\) keeps what was sent, the inbox's version tag and the relay's last notices: no keys, no token.
$script:RelayMailMaxCall = 50
$script:RelayMailMaxChars = 1400000          # under the relay's 1.5 MB for one POST /v1/send
$script:RelayMailRetryMs = 86400000          # a refused envelope (no such recipient yet) is tried again a day later
$script:RelayMailKeepMs = 30 * 86400000      # mail older than 30 days is not sent (the relay would drop it)
$script:RelayMailPages = 20

function New-PantheonRelayJson { Add-Type -AssemblyName System.Web.Extensions; $j = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $j.MaxJsonLength = 64MB; return $j }

function ConvertFrom-PantheonRelayB64u {
    param([string]$Text)
    $s = $Text.Replace('-', '+').Replace('_', '/')
    switch ($s.Length % 4) { 2 { $s += '==' } 3 { $s += '=' } 1 { return $null } }
    try { return [Convert]::FromBase64String($s) } catch { return $null }
}
function ConvertTo-PantheonRelayHex { param([byte[]]$Bytes) return (($Bytes | ForEach-Object { $_.ToString('x2') }) -join '') }
function Get-PantheonRelaySha256Hex {
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create(); try { return (ConvertTo-PantheonRelayHex $sha.ComputeHash($Bytes)) } finally { $sha.Dispose() }
}

function Get-PantheonRelayMailFile { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'social') 'relay-mail.json') }
function Read-PantheonRelayMail {
    # @{ sent = @{ idhex = @{ rt | err; at } }; etag; notices = @(); lastSync }
    param($Settings)
    $rec = @{ sent = @{}; etag = ''; notices = @(); lastSync = 0 }
    $file = Get-PantheonRelayMailFile -Settings $Settings
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $rec }
    try {
        $o = (New-PantheonRelayJson).DeserializeObject([System.IO.File]::ReadAllText($file, $script:RelayUtf8))
        if ($o -is [System.Collections.Generic.Dictionary[string, object]]) {
            if ($o.ContainsKey('sent') -and $o['sent'] -is [System.Collections.Generic.Dictionary[string, object]]) { foreach ($k in $o['sent'].Keys) { $rec.sent[$k] = $o['sent'][$k] } }
            if ($o.ContainsKey('etag')) { $rec.etag = [string]$o['etag'] }
            if ($o.ContainsKey('notices') -and $o['notices'] -is [object[]]) { $rec.notices = @($o['notices']) }
            if ($o.ContainsKey('lastSync')) { $rec.lastSync = [long]$o['lastSync'] }
        }
    } catch { Add-PantheonRelayNote ('relay-mail.json could not be read; it starts again: ' + $_.Exception.Message) }
    return $rec
}
function Save-PantheonRelayMail {
    param($Settings, $Rec)
    $file = Get-PantheonRelayMailFile -Settings $Settings
    try {
        $dir = Split-Path -Parent $file
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
        $tmp = $file + '.tmp'
        [System.IO.File]::WriteAllText($tmp, (New-PantheonRelayJson).Serialize($Rec), $script:RelayUtf8)
        Move-PantheonFileOver -From $tmp -To $file
    } catch { Add-PantheonRelayNote ('relay-mail.json could not be written: ' + $_.Exception.Message) }
}

function Test-PantheonRelaySession {
    param($Settings, [long]$NowMs)
    $url = Get-PantheonRelayUrl -Settings $Settings
    return [bool]($url -and $script:RelaySession -and $script:RelaySession.url -eq $url -and $script:RelaySession.exp -gt ($NowMs + 60000))
}

function Get-PantheonRelayMailState {
    # For the You tab: when mail was last checked, the relay's notices kept, and how many envelopes wait to be sent.
    param($Settings)
    $rec = Read-PantheonRelayMail -Settings $Settings
    return [ordered]@{ lastSync = $rec.lastSync; notices = @($rec.notices); sent = $rec.sent.Count }
}

function Send-PantheonRelayMail {
    # Sends the seal envelopes in social\out\ that have not gone yet. @{ sent; unknown; waiting; limited; problem }.
    # limited: today's limit is reached; the rest waits in social\out\ and is no problem of the check.
    param($Settings, [long]$NowMs)
    $result = [ordered]@{ sent = 0; unknown = 0; waiting = 0; limited = $false; problem = '' }
    if (-not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs)) { $result.problem = 'auth_session'; return $result }
    $out = Join-Path (Join-Path $Settings.DataRoot 'social') 'out'
    $rec = Read-PantheonRelayMail -Settings $Settings
    $js = New-PantheonRelayJson
    $todo = New-Object System.Collections.ArrayList
    $files = @(); if (Test-Path -LiteralPath $out) { $files = @(Get-ChildItem -LiteralPath $out -File -Filter '*.pnv' | Sort-Object LastWriteTimeUtc) }
    $names = @{}
    foreach ($f in $files) {
        $idHex = $f.BaseName; $names[$idHex] = $true
        if ($idHex -notmatch '^[0-9a-f]{32}$') { continue }
        if ($rec.sent.ContainsKey($idHex)) {
            $s = $rec.sent[$idHex]
            if ($s.ContainsKey('rt') -or ($NowMs - [long]$s['at']) -lt $script:RelayMailRetryMs) { continue }
        }
        if ($f.Length -gt $script:RelayMailMaxChars) { continue }
        try { $text = [System.IO.File]::ReadAllText($f.FullName, $script:RelayUtf8); $o = $js.DeserializeObject($text) } catch { Add-PantheonRelayNote ('out\' + $f.Name + ' could not be read: ' + $_.Exception.Message); continue }
        if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]]) -or [string]$o['cls'] -ne 'seal' -or [string]$o['p'] -ne 'PNV1') { continue }   # only sealed envelopes go to a mailbox
        $t = 0; if ($o.ContainsKey('t')) { $t = [long]$o['t'] }
        if ($t -lt $NowMs - $script:RelayMailKeepMs) { continue }
        $idBytes = ConvertFrom-PantheonRelayB64u ([string]$o['id'])
        if (-not $idBytes -or (ConvertTo-PantheonRelayHex $idBytes) -ne $idHex) { continue }
        [void]$todo.Add(@{ hex = $idHex; id = [string]$o['id']; text = $text.Trim() })
    }
    # What was sent and is no longer in out\ is forgotten.
    foreach ($k in @($rec.sent.Keys)) { if (-not $names.ContainsKey($k)) { $rec.sent.Remove($k) } }
    $i = 0
    while ($i -lt $todo.Count) {
        $batch = New-Object System.Collections.ArrayList; $chars = 0
        while ($i -lt $todo.Count -and $batch.Count -lt $script:RelayMailMaxCall -and ($batch.Count -eq 0 -or $chars + $todo[$i].text.Length -le $script:RelayMailMaxChars)) { [void]$batch.Add($todo[$i]); $chars += $todo[$i].text.Length; $i++ }
        $body = '{"envs":[' + ((@($batch) | ForEach-Object { '{"env":' + $_.text + '}' }) -join ',') + ']}'
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'POST'; path = '/v1/send'; body = $body; session = $true })
        if ($r.status -eq 401) { $result.problem = 'auth_session'; break }
        if ($r.status -eq 400) {
            foreach ($b in $batch) { $rec.sent[$b.hex] = @{ err = 'refused'; at = $NowMs } }
            Add-PantheonRelayNote ('the relay refused ' + $batch.Count + ' envelope(s) to send: ' + ([string]$r.body).Substring(0, [Math]::Min(200, ([string]$r.body).Length)))
            continue
        }
        if (Test-PantheonRelayDayLimit $r.status ([string]$r.body)) { $result.limited = $true; break }
        if (-not $r.ok) { $result.problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status }); break }
        try { $answer = $js.DeserializeObject([string]$r.body) } catch { $answer = $null }
        $byId = @{}
        if ($answer -is [System.Collections.Generic.Dictionary[string, object]] -and $answer['results'] -is [object[]]) { foreach ($x in $answer['results']) { if ($x -is [System.Collections.Generic.Dictionary[string, object]]) { $byId[[string]$x['id']] = $x } } }
        foreach ($b in $batch) {
            $x = $byId[$b.id]
            if ($x -and $x['ok'] -eq $true) { $rec.sent[$b.hex] = @{ rt = [long]$x['rt']; at = $NowMs }; $result.sent++ }
            elseif ($x) { $rec.sent[$b.hex] = @{ err = [string]$x['error']; at = $NowMs }; $result.unknown++ }
        }
    }
    $result.waiting = $todo.Count - $result.sent - $result.unknown
    if ($result.waiting -lt 0) { $result.waiting = 0 }
    Save-PantheonRelayMail -Settings $Settings -Rec $rec
    return $result
}

function Receive-PantheonRelayMail {
    # Reads the inbox (a 304 when nothing is new). Envelopes that pass the checks come back as one share bundle's text
    # (PNB1, for the store); ids are every item read (taken, so the relay may delete them once acknowledged).
    # @{ notModified; bundle; envs; ids; notices; requests; skipped; etag; problem }
    param($Settings, [long]$NowMs)
    # (Moderation, 2026-12-22) hashes: each kept envelope's id -> the relay's hash of it (what its send log keeps it by),
    # stored beside the envelope so a report of it can name it.
    # (Security review, 2026-12-25) marks: each kept envelope's id -> how the relay passed it on: 'req' (a friend request,
    # counted against the sender's daily limit), 'filtered' (a request from a key the moderators limited) or 'mail'
    # (anything else). Only the sender says that a message is a request, so the page takes no request marked 'mail'.
    $result = [ordered]@{ notModified = $false; bundle = ''; envs = 0; ids = @(); notices = 0; requests = 0; skipped = 0; etag = ''; problem = ''; hashes = [hashtable]::new([StringComparer]::Ordinal); marks = [hashtable]::new([StringComparer]::Ordinal) }   # (review #17) the ids are base64url: case counts
    if (-not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs)) { $result.problem = 'auth_session'; return $result }
    $rec = Read-PantheonRelayMail -Settings $Settings
    $js = New-PantheonRelayJson
    $keep = New-Object System.Collections.ArrayList; $ids = New-Object System.Collections.ArrayList; $notices = New-Object System.Collections.ArrayList
    $after = ''; $etag = ''
    for ($page = 0; $page -lt $script:RelayMailPages; $page++) {
        $path = '/v1/inbox'; if ($after) { $path += '?after=' + $after }
        $call = [pscustomobject]@{ method = 'GET'; path = $path; session = $true; ifNoneMatch = $(if ($page -eq 0) { $rec.etag } else { '' }) }
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call $call
        if ($r.status -eq 304) { $result.notModified = $true; $rec.lastSync = $NowMs; Save-PantheonRelayMail -Settings $Settings -Rec $rec; return $result }
        if ($r.status -eq 401) { $result.problem = 'auth_session'; return $result }
        if ($r.status -ne 200) { $result.problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status }); return $result }
        if ($page -eq 0) { $etag = [string]$r.etag }
        try { $o = $js.DeserializeObject([string]$r.body) } catch { $o = $null }
        if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]]) -or -not ($o['items'] -is [object[]])) { $result.problem = 'the relay''s inbox could not be read'; Add-PantheonRelayNote 'the answer to GET /v1/inbox is not an inbox'; return $result }
        foreach ($it in $o['items']) {
            if (-not ($it -is [System.Collections.Generic.Dictionary[string, object]])) { $result.skipped++; continue }
            $id = [string]$it['id']
            if ($id -notmatch '^[A-Za-z0-9_-]{22}$') { $result.skipped++; continue }
            [void]$ids.Add($id)
            if ($it.ContainsKey('notice') -and $it['notice'] -is [System.Collections.Generic.Dictionary[string, object]]) {
                $n = $it['notice']; [void]$notices.Add(@{ k = [string]$n['k']; d = $n['d']; rt = [long]$it['rt'] }); continue
            }
            $env = $null
            if ($it.ContainsKey('env') -and $it['env'] -is [System.Collections.Generic.Dictionary[string, object]]) { $env = $it['env'] }
            elseif ($it.ContainsKey('blob') -and [string]$it['blob'] -match '^[0-9a-f]{64}$') {
                $hash = [string]$it['blob']
                $b = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'GET'; path = '/v1/blob/' + $hash; session = $true })
                if ($b.status -ne 200) { [void]$ids.Remove($id); $result.skipped++; continue }   # not taken: read again next time
                if ((Get-PantheonRelaySha256Hex $script:RelayUtf8.GetBytes([string]$b.body)) -ne $hash) { $result.skipped++; Add-PantheonRelayNote 'a mail body from the relay did not match its hash; it was dropped'; continue }
                try { $env = $js.DeserializeObject([string]$b.body) } catch { $env = $null }
            }
            if (-not ($env -is [System.Collections.Generic.Dictionary[string, object]]) -or [string]$env['cls'] -ne 'seal' -or [string]$env['id'] -ne $id) { $result.skipped++; continue }
            # The sender the relay names (the session it came over) must be the envelope's own sender.
            $fromBytes = ConvertFrom-PantheonRelayB64u ([string]$env['from'])
            if (-not $fromBytes -or $fromBytes.Length -ne 32 -or (Get-PantheonRelaySha256Hex $fromBytes) -ne ([string]$it['from']).ToLowerInvariant()) { $result.skipped++; continue }
            if ($it['req'] -eq $true) { $result.requests++ }
            $rh = $(if ([string]$it['hash'] -match '^[0-9a-f]{64}$') { [string]$it['hash'] } elseif ([string]$it['blob'] -match '^[0-9a-f]{64}$') { [string]$it['blob'] } else { '' })
            if ($rh) { $result.hashes[$id] = $rh }
            $result.marks[$id] = $(if ($it['req'] -ne $true) { 'mail' } elseif ($it['filtered'] -eq $true) { 'filtered' } else { 'req' })
            [void]$keep.Add($env)
        }
        $after = [string]$o['next']
        if (-not $after) { break }
    }
    if ($notices.Count) {
        $all = @(@($rec.notices) + @($notices)); if ($all.Count -gt 20) { $all = $all[($all.Count - 20)..($all.Count - 1)] }; $rec.notices = [object[]]$all   # (no Select-Object: its wrapped items do not serialize)
        Save-PantheonRelayMail -Settings $Settings -Rec $rec
    }
    $result.envs = $keep.Count; $result.ids = @($ids); $result.notices = $notices.Count; $result.etag = $etag
    if ($keep.Count) { $result.bundle = $js.Serialize(@{ p = 'PNB1'; envs = @($keep) }) }
    return $result
}

function Confirm-PantheonRelayMail {
    # Tells the relay this PC has taken these mail ids (after they are kept), then keeps the inbox's version tag, so
    # the next check is a 304 until something new comes. @{ ok; problem }.
    param($Settings, [long]$NowMs, $Ids, [string]$Etag)
    $list = @($Ids)
    for ($i = 0; $i -lt $list.Count; $i += 500) {
        $chunk = @($list[$i..([Math]::Min($i + 499, $list.Count - 1))])
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'POST'; path = '/v1/ack'; body = (New-PantheonRelayJson).Serialize(@{ ids = $chunk }); session = $true })
        if (-not $r.ok) { return @{ ok = $false; problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status }) } }
    }
    $rec = Read-PantheonRelayMail -Settings $Settings
    $rec.etag = $Etag; $rec.lastSync = $NowMs
    Save-PantheonRelayMail -Settings $Settings -Rec $rec
    return @{ ok = $true; problem = '' }
}

# ---- (piece 3) feeds: the player's shared parts published to the relay, friends' feeds read ----
# Asked by the owner on 2026-12-20: "Yes, build friends and feeds". Only with a session held. Published: only "scope"
# envelopes with a slot (the page makes those for the relay; a newer one in the same slot replaces the older on the
# relay), as the page wrote them; who may read each scope is the page's own call (POST /v1/acl, passed on as made).
# Read: the feeds of the friends the page names (fingerprints), each with its own version tag (a 304 when unchanged);
# an item is kept only when its sender is that friend and a body matches its hash; an item the friend deleted is
# dropped from the store. relay-feeds.json (social\) keeps the version tags: no keys, no token, no content.
$script:RelayFeedMax = 200

function Get-PantheonRelayFeedFile { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'social') 'relay-feeds.json') }
function Read-PantheonRelayFeedFile {
    # relay-feeds.json: { tags: { owner: etag }, batchOff: { url, until } } (batchOff: cost pass, 2026-12-20).
    param($Settings)
    $out = @{ tags = @{}; batchOff = $null }
    $file = Get-PantheonRelayFeedFile -Settings $Settings
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        try {
            $o = (New-PantheonRelayJson).DeserializeObject([System.IO.File]::ReadAllText($file, $script:RelayUtf8))
            if ($o -is [System.Collections.Generic.Dictionary[string, object]] -and $o['tags'] -is [System.Collections.Generic.Dictionary[string, object]]) { foreach ($k in $o['tags'].Keys) { $out.tags[$k] = [string]$o['tags'][$k] } }
            if ($o -is [System.Collections.Generic.Dictionary[string, object]] -and $o['batchOff'] -is [System.Collections.Generic.Dictionary[string, object]]) { $out.batchOff = @{ url = [string]$o['batchOff']['url']; until = [long]$o['batchOff']['until'] } }
        } catch { Add-PantheonRelayNote ('relay-feeds.json could not be read; every feed is read again: ' + $_.Exception.Message) }
    }
    return $out
}
function Read-PantheonRelayFeeds {
    param($Settings)
    return (Read-PantheonRelayFeedFile -Settings $Settings).tags
}
function Save-PantheonRelayFeeds {
    # The tags; BatchOff 'keep' leaves the file's batchOff as it is, $null clears it.
    param($Settings, $Tags, $BatchOff = 'keep')
    $file = Get-PantheonRelayFeedFile -Settings $Settings
    if ($BatchOff -is [string] -and $BatchOff -eq 'keep') { $BatchOff = (Read-PantheonRelayFeedFile -Settings $Settings).batchOff }
    try {
        $dir = Split-Path -Parent $file
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
        $o = @{ tags = $Tags }; if ($BatchOff) { $o.batchOff = $BatchOff }
        [System.IO.File]::WriteAllText($file + '.tmp', (New-PantheonRelayJson).Serialize($o), $script:RelayUtf8)
        Move-PantheonFileOver -From ($file + '.tmp') -To $file
    } catch { Add-PantheonRelayNote ('relay-feeds.json could not be written: ' + $_.Exception.Message) }
}

function Send-PantheonRelayFeed {
    # Publishes the slotted scope envelopes in social\out\; each one published is removed from out\ (the relay holds
    # it now, and a newer one replaces it there). @{ published; problem }.
    param($Settings, [long]$NowMs)
    $result = [ordered]@{ published = 0; limited = $false; problem = '' }
    if (-not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs)) { $result.problem = 'auth_session'; return $result }
    $out = Join-Path (Join-Path $Settings.DataRoot 'social') 'out'
    if (-not (Test-Path -LiteralPath $out)) { return $result }
    $js = New-PantheonRelayJson
    $todo = New-Object System.Collections.ArrayList
    foreach ($f in @(Get-ChildItem -LiteralPath $out -File -Filter '*.pnv' | Sort-Object LastWriteTimeUtc)) {
        if ($f.BaseName -notmatch '^[0-9a-f]{32}$' -or $f.Length -gt $script:RelayMailMaxChars) { continue }
        try { $text = [System.IO.File]::ReadAllText($f.FullName, $script:RelayUtf8); $o = $js.DeserializeObject($text) } catch { continue }
        if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]]) -or [string]$o['p'] -ne 'PNV1' -or [string]$o['cls'] -ne 'scope' -or -not ([string]$o['slot'])) { continue }
        $idBytes = ConvertFrom-PantheonRelayB64u ([string]$o['id'])
        if (-not $idBytes -or (ConvertTo-PantheonRelayHex $idBytes) -ne $f.BaseName) { continue }
        [void]$todo.Add(@{ path = $f.FullName; id = [string]$o['id']; text = $text.Trim() })
    }
    $i = 0
    while ($i -lt $todo.Count) {
        $batch = New-Object System.Collections.ArrayList; $chars = 0
        while ($i -lt $todo.Count -and $batch.Count -lt $script:RelayMailMaxCall -and ($batch.Count -eq 0 -or $chars + $todo[$i].text.Length -le $script:RelayMailMaxChars)) { [void]$batch.Add($todo[$i]); $chars += $todo[$i].text.Length; $i++ }
        $body = '{"envs":[' + ((@($batch) | ForEach-Object { '{"env":' + $_.text + '}' }) -join ',') + ']}'
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'POST'; path = '/v1/publish'; body = $body; session = $true })
        if ($r.status -eq 401) { $result.problem = 'auth_session'; break }
        if (Test-PantheonRelayDayLimit $r.status ([string]$r.body)) { $result.limited = $true; break }
        if (-not $r.ok) {
            $result.problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status })
            if ($r.status -eq 400) { Add-PantheonRelayNote ('the relay refused ' + $batch.Count + ' part(s) to publish: ' + ([string]$r.body).Substring(0, [Math]::Min(200, ([string]$r.body).Length))) }
            break
        }
        try { $answer = $js.DeserializeObject([string]$r.body) } catch { $answer = $null }
        $done = @{}
        if ($answer -is [System.Collections.Generic.Dictionary[string, object]] -and $answer['results'] -is [object[]]) { foreach ($x in $answer['results']) { if ($x -is [System.Collections.Generic.Dictionary[string, object]] -and $x['ok'] -eq $true) { $done[[string]$x['id']] = $true } } }
        foreach ($b in $batch) { if ($done.ContainsKey($b.id)) { Remove-Item -LiteralPath $b.path -Force -ErrorAction SilentlyContinue; $result.published++ } }
    }
    return $result
}

# (Cost pass, 2026-12-20, asked by the lead) One check asked the relay for each friend's feed in turn: with 50 friends,
# 51 requests a check even when nothing had changed, which held the relay's free plan to a few dozen players a day.
# Now one POST /v1/feeds names every friend with the tag held and gets back which feeds changed (their first page in
# the same answer); only a feed with more pages, or one the relay leaves for later ("more"), is read with GET. A relay
# without POST /v1/feeds (404, an older relay) gets one GET a feed as before, and is asked again 6 hours later.
$script:RelayFeedsBatchOffMs = 6 * 3600000   # (kept in relay-feeds.json as batchOff: { url; until })

function Add-PantheonRelayFeedItems {
    # One page of a friend's feed: its parts into Keep, deleted ids into Gone. False when a body could not be read
    # (the feed's tag is then not kept, so it is read again next time).
    param($Settings, [long]$NowMs, [string]$Owner, $Items, $Result, $Keep, $Gone, $Js)
    $ok = $true
    foreach ($it in $Items) {
        if (-not ($it -is [System.Collections.Generic.Dictionary[string, object]])) { $Result.skipped++; continue }
        $id = [string]$it['id']
        if ($id -notmatch '^[A-Za-z0-9_-]{22}$') { $Result.skipped++; continue }
        if ($it['deleted'] -eq $true) { $b = ConvertFrom-PantheonRelayB64u $id; if ($b) { [void]$Gone.Add((ConvertTo-PantheonRelayHex $b)) }; continue }
        $env = $null
        if ($it['env'] -is [System.Collections.Generic.Dictionary[string, object]]) { $env = $it['env'] }
        elseif ([string]$it['blob'] -match '^[0-9a-f]{64}$') {
            $hash = [string]$it['blob']
            $bl = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'GET'; path = '/v1/blob/' + $hash; session = $true })
            if ($bl.status -ne 200) { $Result.skipped++; $ok = $false; continue }   # read again next time
            if ((Get-PantheonRelaySha256Hex $script:RelayUtf8.GetBytes([string]$bl.body)) -ne $hash) { $Result.skipped++; Add-PantheonRelayNote 'a feed body from the relay did not match its hash; it was dropped'; continue }
            try { $env = $Js.DeserializeObject([string]$bl.body) } catch { $env = $null }
        }
        if (-not ($env -is [System.Collections.Generic.Dictionary[string, object]]) -or [string]$env['cls'] -ne 'scope' -or [string]$env['id'] -ne $id) { $Result.skipped++; continue }
        $fromBytes = ConvertFrom-PantheonRelayB64u ([string]$env['from'])
        if (-not $fromBytes -or $fromBytes.Length -ne 32 -or (Get-PantheonRelaySha256Hex $fromBytes) -ne $Owner) { $Result.skipped++; continue }   # only this friend's own parts
        [void]$Keep.Add($env); $Result.read++
    }
    return $ok
}
function Read-PantheonRelayFeedPages {
    # GET /v1/feed/<owner> page by page, from the start (with the tag held) or from a cursor. @{ tag; ok; auth }:
    # tag is the feed's tag when read from the start; ok false when something was left to read again.
    param($Settings, [long]$NowMs, [string]$Owner, [string]$After, [string]$Held, $Result, $Keep, $Gone, $Js)
    $tag = ''; $ok = $true; $fromStart = -not $After
    for ($page = 0; $page -lt $script:RelayMailPages; $page++) {
        $path = '/v1/feed/' + $Owner; if ($After) { $path += '?after=' + $After }
        $inm = ''; if ($page -eq 0 -and $fromStart) { $inm = $Held }
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'GET'; path = $path; session = $true; ifNoneMatch = $inm })
        if ($r.status -eq 304) { $Result.notModified++; break }
        if ($r.status -eq 401) { return @{ tag = ''; ok = $false; auth = $true } }
        if ($r.status -ne 200) { if (-not $Result.problem) { $Result.problem = $(if ($r.problem) { $r.problem } else { 'the relay answered ' + $r.status }) }; $ok = $false; break }
        if ($page -eq 0 -and $fromStart) { $tag = [string]$r.etag }
        try { $o = $Js.DeserializeObject([string]$r.body) } catch { $o = $null }
        if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]]) -or -not ($o['items'] -is [object[]])) { $ok = $false; Add-PantheonRelayNote 'an answer to GET /v1/feed is not a feed'; break }
        if (-not (Add-PantheonRelayFeedItems -Settings $Settings -NowMs $NowMs -Owner $Owner -Items $o['items'] -Result $Result -Keep $Keep -Gone $Gone -Js $Js)) { $ok = $false }
        $After = [string]$o['next']
        if (-not $After) { break }
    }
    if (-not $ok) { $tag = '' }
    return @{ tag = $tag; ok = $ok; auth = $false }
}
function Receive-PantheonRelayFeeds {
    # Reads the named friends' feeds. @{ bundle; envs; deleted (hex ids); read; notModified; skipped; tags; batched; problem }.
    # The version tags are only kept once the caller has stored the envelopes (Save-PantheonRelayFeedTags).
    param($Settings, [long]$NowMs, $Owners)
    $result = [ordered]@{ bundle = ''; envs = 0; deleted = @(); read = 0; notModified = 0; skipped = 0; tags = @{}; batched = $false; problem = '' }
    if (-not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs)) { $result.problem = 'auth_session'; return $result }
    $owners = @(@($Owners) | ForEach-Object { ([string]$_).ToLowerInvariant() } | Where-Object { $_ -match '^[0-9a-f]{64}$' } | Select-Object -Unique)
    if ($owners.Count -gt $script:RelayFeedMax) { $owners = $owners[0..($script:RelayFeedMax - 1)] }
    $held = Read-PantheonRelayFeedFile -Settings $Settings; $tags = $held.tags
    $js = New-PantheonRelayJson
    $keep = New-Object System.Collections.ArrayList; $gone = New-Object System.Collections.ArrayList
    $rest = $owners
    $url = Get-PantheonRelayUrl -Settings $Settings; $off = $held.batchOff
    if ($owners.Count -and -not ($off -and $off.url -eq $url -and $off.until -gt $NowMs)) {
        $have = @{}; foreach ($owner in $owners) { $have[$owner] = $(if ($tags.ContainsKey($owner)) { [string]$tags[$owner] } else { '' }) }
        $r = Invoke-PantheonRelayCall -Settings $Settings -NowMs $NowMs -Call ([pscustomobject]@{ method = 'POST'; path = '/v1/feeds'; body = $js.Serialize(@{ have = $have }); session = $true })
        if ($r.status -eq 401) { $result.problem = 'auth_session'; return $result }
        if ($r.status -eq 404) { Save-PantheonRelayFeeds -Settings $Settings -Tags $tags -BatchOff @{ url = $url; until = $NowMs + $script:RelayFeedsBatchOffMs } }
        elseif ($r.status -eq 200) {
            try { $o = $js.DeserializeObject([string]$r.body) } catch { $o = $null }
            $feeds = $null; if ($o -is [System.Collections.Generic.Dictionary[string, object]] -and $o['feeds'] -is [System.Collections.Generic.Dictionary[string, object]]) { $feeds = $o['feeds'] }
            if (-not $feeds) { Add-PantheonRelayNote 'an answer to POST /v1/feeds is not a list of feeds; each feed is read on its own' }
            else {
                $result.batched = $true
                $later = New-Object System.Collections.ArrayList
                foreach ($owner in $owners) {
                    $f = $null; if ($feeds.ContainsKey($owner) -and $feeds[$owner] -is [System.Collections.Generic.Dictionary[string, object]]) { $f = $feeds[$owner] }
                    if ($f -and $f['unchanged'] -eq $true) { $result.notModified++; continue }
                    if (-not ($f -and $f['items'] -is [object[]])) { [void]$later.Add($owner); continue }   # "more", or not answered: read with GET
                    $tag = [string]$f['etag']
                    if (-not (Add-PantheonRelayFeedItems -Settings $Settings -NowMs $NowMs -Owner $owner -Items $f['items'] -Result $result -Keep $keep -Gone $gone -Js $js)) { $tag = '' }
                    $next = [string]$f['next']
                    if ($next) {
                        $p = Read-PantheonRelayFeedPages -Settings $Settings -NowMs $NowMs -Owner $owner -After $next -Held '' -Result $result -Keep $keep -Gone $gone -Js $js
                        if ($p.auth) { $result.problem = 'auth_session'; return $result }
                        if (-not $p.ok) { $tag = '' }
                    }
                    if ($tag) { $result.tags[$owner] = $tag }
                }
                $rest = @($later)
            }
        }
        # any other answer: each feed is read on its own this time (a relay that is down stops those calls at once)
    }
    foreach ($owner in $rest) {
        $held = ''; if ($tags.ContainsKey($owner)) { $held = [string]$tags[$owner] }
        $p = Read-PantheonRelayFeedPages -Settings $Settings -NowMs $NowMs -Owner $owner -After '' -Held $held -Result $result -Keep $keep -Gone $gone -Js $js
        if ($p.auth) { $result.problem = 'auth_session'; return $result }
        if ($p.tag) { $result.tags[$owner] = $p.tag }
    }
    $result.envs = $keep.Count; $result.deleted = @($gone)
    if ($keep.Count) { $result.bundle = $js.Serialize(@{ p = 'PNB1'; envs = @($keep) }) }
    return $result
}
function Save-PantheonRelayFeedTags {
    # Keeps the version tags of the feeds read and stored (the next read of each is a 304 until it changes).
    param($Settings, $Tags)
    $all = Read-PantheonRelayFeeds -Settings $Settings
    foreach ($k in @($Tags.Keys)) { $all[$k] = [string]$Tags[$k] }
    Save-PantheonRelayFeeds -Settings $Settings -Tags $all
}

# ---- (Piece 4) Live updates, asked by the owner on 2026-12-20 ("Live updates (4)"). While a session is held and the
# page is seen, one WebSocket to the relay's /v1/live, held in a background runspace (no child process). The relay sends
# only "something new" (hello, mail, notice, or feed with whose fingerprint), never content; this side sends only
# "ping", every 50 seconds, and between pings the runspace waits without waking. Notes are counted in a shared box the
# page reads through /api/social/relay/live; the page then runs its usual mail and feed check (which stays the fallback).
# Each link is one line in logs\requests.jsonl when it ends.
# Refused: a message over 64 KB, anything but text. Closed: when the page goes hidden (it asks), the address or session
# changes, Disconnect, or no look from the page for 15 minutes. A link that fails or drops is tried again after 5 s,
# doubling to 10 minutes, plus up to a quarter more at random; a refusal (4xx) or "signed out" (4001) stops it until the
# next session; "replaced" (4000, this device linked elsewhere) waits 10 minutes.
$script:RelayLive = $null                                         # the link being held: @{ shell; handle; box; url; token; id; logged }
$script:RelayLiveEnd = $null                                      # how the last link ended, for the page: @{ state; link; mail; feeds; problem }
$script:RelayLiveRetry = @{ at = 0; wait = 0 }                    # when a new link may be tried, and the last wait (before jitter)
$script:RelayLiveStopToken = ''                                   # a session the relay refused a link for: none until a new one
$script:RelayLiveId = 0
$script:RelayLivePingMs = 50000; $script:RelayLiveIdleMs = 900000; $script:RelayLiveBaseMs = 5000; $script:RelayLiveCapMs = 600000
if ($env:PANTHEON_RELAY_LIVE_PING_MS) { $script:RelayLivePingMs = [int]$env:PANTHEON_RELAY_LIVE_PING_MS }
if ($env:PANTHEON_RELAY_LIVE_RETRY_MS) { $script:RelayLiveBaseMs = [int]$env:PANTHEON_RELAY_LIVE_RETRY_MS }
$script:RelayLiveRandom = New-Object System.Random

function Stop-PantheonRelayLive {
    # Closes the link held (at once: its wait is cancelled) and keeps how it ended as $State ('paused' when the page
    # went hidden, 'off' otherwise). The link's end is one line in the log.
    param($Settings, [string]$State = 'off')
    $l = $script:RelayLive; $script:RelayLive = $null
    if (-not $l) { if ($script:RelayLiveEnd -and $script:RelayLiveEnd.state -ne 'stopped') { $script:RelayLiveEnd.state = $State }; return }
    $l.box.stop = $true; try { $l.box.cts.Cancel() } catch { }
    if (-not $l.logged -and $Settings) { $l.logged = $true; Write-PantheonRelayLog -Settings $Settings -Url ($l.url + '/v1/live') -Ok ([long]$l.box.opened -gt 0) -Bytes ([long]$l.box.bytes) -Problem ('closed here (' + $State + ')') }
    $script:RelayLiveEnd = @{ state = $State; link = [int]$l.id; mail = [int]$l.box.mail; feeds = $l.box.feeds; problem = '' }
}

function Start-PantheonRelayLive {
    param($Settings, [string]$Url, [string]$Token, [long]$NowMs)
    $script:RelayLiveId++
    $box = [hashtable]::Synchronized(@{ state = 'connecting'; stop = $false; cts = (New-Object Threading.CancellationTokenSource); mail = 0
        feeds = [hashtable]::Synchronized(@{}); seq = 0; status = 0; code = 0; problem = ''; opened = 0; closed = 0; bytes = 0; lastLook = $NowMs })
    $job = {
        param($Url, $Token, $Box, $PingMs, $IdleMs)
        $ws = $null; $utf8 = New-Object System.Text.UTF8Encoding($false); $cancel = $Box.cts.Token
        $now = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
        try {
            $ws = New-Object System.Net.WebSockets.ClientWebSocket
            $ws.Options.SetRequestHeader('Authorization', 'Bearer ' + $Token)
            $ws.Options.KeepAliveInterval = [TimeSpan]::Zero   # the relay answers "ping" itself without waking
            $uri = [Uri]((($Url -replace '^https://', 'wss://') -replace '^http://', 'ws://') + '/v1/live')
            $connect = $ws.ConnectAsync($uri, $cancel)
            if (-not $connect.Wait(15000)) { throw 'the relay did not answer in time' }
            $Box.state = 'open'; $Box.opened = & $now
            $buffer = New-Object byte[] 8192; $segment = New-Object System.ArraySegment[byte] -ArgumentList (, $buffer)
            $message = New-Object System.IO.MemoryStream; $receive = $null; $nextPing = (& $now) + $PingMs
            while (-not $Box.stop -and $ws.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
                if (-not $receive) { $receive = $ws.ReceiveAsync($segment, $cancel) }
                # Asleep until a message, the next ping or a stop (the stop cancels the wait): no waking in between.
                $waitMs = [Math]::Max(0, $nextPing - (& $now))
                if ($receive.Wait([int][Math]::Min($waitMs, [int]::MaxValue))) {
                    $r = $receive.Result; $receive = $null
                    if ($r.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { $Box.code = [int]$ws.CloseStatus; break }
                    if ($r.MessageType -ne [System.Net.WebSockets.WebSocketMessageType]::Text) { $Box.problem = 'the relay sent something that is not text'; break }
                    $message.Write($buffer, 0, $r.Count); $Box.bytes = [long]$Box.bytes + $r.Count
                    if ($message.Length -gt 65536) { $Box.problem = 'a message from the relay was too long'; break }
                    if ($r.EndOfMessage) {
                        $text = $utf8.GetString($message.ToArray()); $message.SetLength(0)
                        if ($text -ne 'pong') {
                            $note = $null; try { $note = $text | ConvertFrom-Json } catch { }
                            $kind = $(if ($note -and $note.PSObject.Properties['t']) { [string]$note.t } else { '' })
                            if (@('hello', 'mail', 'notice') -contains $kind) { $Box.mail = [int]$Box.mail + 1 }
                            elseif ($kind -eq 'feed' -and $note.PSObject.Properties['from'] -and ([string]$note.from) -match '^[0-9a-f]{64}$') { $Box.seq = [int]$Box.seq + 1; $Box.feeds[[string]$note.from] = [int]$Box.seq }
                        }
                    }
                }
                if ((& $now) -ge $nextPing) {
                    if ((& $now) - [long]$Box.lastLook -gt $IdleMs) { $Box.problem = 'the page stopped looking'; break }
                    $ping = $utf8.GetBytes('ping')
                    [void]$ws.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList (, $ping)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cancel).Wait(5000)
                    $nextPing = (& $now) + $PingMs
                }
            }
        } catch {
            if (-not $Box.stop) {
                # The answer's status, from whichever exception in the chain names it: a WebException's response, or
                # "status code '401'" / "(401) Unauthorized" in a message.
                $e = $_.Exception; $last = $e
                while ($e) {
                    if (-not $Box.status -and $e -is [System.Net.WebException] -and $e.Response) { try { $Box.status = [int]$e.Response.StatusCode } catch { } }
                    if (-not $Box.status -and ([string]$e.Message) -match "'(\d{3})'|\((\d{3})\)") { $Box.status = [int]$(if ($Matches[1]) { $Matches[1] } else { $Matches[2] }) }
                    $last = $e; $e = $e.InnerException
                }
                $Box.problem = $(if ($Box.status) { 'the relay answered ' + $Box.status } else { [string]$last.Message })
            }
        } finally {
            if ($ws) {
                if (-not $Box.stop -and ($ws.State -eq [System.Net.WebSockets.WebSocketState]::Open -or $ws.State -eq [System.Net.WebSockets.WebSocketState]::CloseReceived)) { try { [void]$ws.CloseOutputAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'bye', [Threading.CancellationToken]::None).Wait(2000) } catch { } }
                if (-not $Box.code -and $ws.CloseStatus) { $Box.code = [int]$ws.CloseStatus }
                try { $ws.Dispose() } catch { }
            }
            $Box.closed = & $now; $Box.state = 'closed'
        }
    }
    $shell = [powershell]::Create()
    [void]$shell.AddScript($job.ToString()).AddArgument($Url).AddArgument($Token).AddArgument($box).AddArgument($script:RelayLivePingMs).AddArgument($script:RelayLiveIdleMs)
    $script:RelayLive = @{ shell = $shell; handle = $shell.BeginInvoke(); box = $box; url = $Url; token = $Token; id = $script:RelayLiveId; logged = $false }
    $script:RelayLiveEnd = $null
}

function Get-PantheonRelayLive {
    # The live link's state for the page: { on; state; link; mail; feeds {fp: n}; problem; retryAt }. state: off (none),
    # connecting, open, waiting (to be tried again at retryAt), paused (the page is hidden), stopped (refused: none until
    # a new session). With -Start, a link is opened when the relay is on, a session is held, no wait runs and the session
    # was not refused. With -Pause, the link is closed as 'paused'. The counts start at 0 for each new link; its "hello"
    # counts as mail, so the page checks once after each start (the catch-up after a pause).
    param($Settings, [long]$NowMs, [switch]$Start, [switch]$Pause)
    Test-PantheonRelaySyncKeep -Settings $Settings -NowMs $NowMs   # (stability) each look also stops a mail check the relay's switch, address or session left behind
    $url = Get-PantheonRelayUrl -Settings $Settings
    $on = [bool](Test-PantheonRelayOn -Settings $Settings)
    $l = $script:RelayLive
    if ($l -and $l.box.state -ne 'closed' -and (-not $on -or $l.url -ne $url -or -not (Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs) -or $script:RelaySession.token -ne $l.token)) { Stop-PantheonRelayLive -Settings $Settings; $l = $null }
    if ($l -and $l.box.state -eq 'closed') {
        $b = $l.box; $script:RelayLive = $null
        $problem = $(if ($b.problem) { [string]$b.problem } elseif ($b.code) { 'closed by the relay (' + $b.code + ')' } else { 'closed' })
        if (-not $l.logged) { $l.logged = $true; Write-PantheonRelayLog -Settings $Settings -Url ($l.url + '/v1/live') -Ok ([long]$b.opened -gt 0) -Bytes ([long]$b.bytes) -Problem $problem }
        try { $l.shell.Dispose() } catch { }
        $state = 'waiting'
        if (($b.status -ge 400 -and $b.status -lt 500) -or $b.code -eq 4001) {
            $state = 'stopped'; $script:RelayLiveStopToken = $l.token
            if ($b.status -eq 401 -or $b.code -eq 4001) { $script:RelaySession = $null }   # signed out: the page opens a new session
            $script:RelayLiveRetry = @{ at = 0; wait = 0 }
        } elseif ($b.problem -eq 'the page stopped looking') {
            $state = 'off'
        } else {
            $wait = [Math]::Min($script:RelayLiveCapMs, [Math]::Max($script:RelayLiveBaseMs, 2 * [long]$script:RelayLiveRetry.wait))
            if ([long]$b.opened -gt 0 -and ([long]$b.closed - [long]$b.opened) -gt 300000) { $wait = $script:RelayLiveBaseMs }   # it had been up a while
            if ($b.code -eq 4000) { $wait = $script:RelayLiveCapMs }                                                          # replaced by another link of this device
            $jitter = [long]($script:RelayLiveRandom.NextDouble() * $wait / 4)
            $script:RelayLiveRetry = @{ at = $NowMs + $wait + $jitter; wait = $wait }
        }
        if ($state -ne 'off') { Add-PantheonRelayNote ('the live link to ' + $l.url + ' ended: ' + $problem) }
        $script:RelayLiveEnd = @{ state = $state; link = [int]$l.id; mail = [int]$b.mail; feeds = $b.feeds; problem = $problem }
        $l = $null
    }
    if ($Pause) { Stop-PantheonRelayLive -Settings $Settings -State 'paused'; $l = $null }
    $session = Test-PantheonRelaySession -Settings $Settings -NowMs $NowMs
    if ($Start -and -not $Pause -and $on -and -not $l -and $session -and $NowMs -ge [long]$script:RelayLiveRetry.at -and $script:RelaySession.token -ne $script:RelayLiveStopToken) {
        Start-PantheonRelayLive -Settings $Settings -Url $url -Token $script:RelaySession.token -NowMs $NowMs
        $l = $script:RelayLive
    }
    if (-not $l) {
        $end = $script:RelayLiveEnd
        if (-not $end) { return [ordered]@{ on = $on; state = 'off'; link = 0; mail = 0; feeds = @{}; problem = ''; retryAt = 0 } }
        $feeds = @{}; foreach ($k in @($end.feeds.Keys)) { $feeds[[string]$k] = [int]$end.feeds[$k] }
        return [ordered]@{ on = $on; state = [string]$end.state; link = [int]$end.link; mail = [int]$end.mail; feeds = $feeds; problem = [string]$end.problem; retryAt = $(if ($end.state -eq 'waiting') { [long]$script:RelayLiveRetry.at } else { 0 }) }
    }
    $b = $l.box; $b.lastLook = $NowMs
    if ($b.state -eq 'open' -and ($NowMs - [long]$b.opened) -gt 300000) { $script:RelayLiveRetry = @{ at = 0; wait = 0 } }   # up a while: the next failure starts the waits again
    $feeds = @{}; foreach ($k in @($b.feeds.Keys)) { $feeds[[string]$k] = [int]$b.feeds[$k] }
    return [ordered]@{ on = $on; state = $(if ($b.state -eq 'closed') { 'waiting' } else { [string]$b.state }); link = [int]$l.id; mail = [int]$b.mail; feeds = $feeds; problem = [string]$b.problem; retryAt = 0 }
}
# ---- (Piece 6, moderation, 2026-12-22) the moderator's key file ----
# For the relay's owner only: the link to the moderation page and the tilesets, hidden unless a key file is chosen on this PC
# (planning relay-console.md, option 1); "in the page the key is read only to sign and is never kept". Kept here: only
# where the file is (social\moderator.json { path }), never what is in it. The page asks for the file's text each
# time it signs a request (GET /api/social/moderator/key), signs with it and drops it. Nothing here logs,
# copies or sends the key, and no relay call carries it: only the signature the page made goes, as X-Pnth-Admin.
# The file is the one the relay's tools/make-key.mjs writes: an Ed25519 private key, PKCS#8, as one base64url line.
$script:ModKeyPick = @{ shell = $null; handle = $null; result = $null }
$script:ModKeyPrefix = '302e020100300506032b657004220420'   # PKCS#8 for Ed25519 with a 32-byte seed (48 bytes in all)

function Get-PantheonModKeyDocPath { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'social') 'moderator.json') }

function Test-PantheonModKeyText {
    # $true when the text is one Ed25519 PKCS#8 key as base64url (what make-key.mjs writes), and nothing else.
    param([string]$Text)
    $t = ([string]$Text).Trim()
    if ($t -notmatch '^[A-Za-z0-9_-]{64}$') { return $false }
    try { $bytes = [Convert]::FromBase64String($t.Replace('-', '+').Replace('_', '/')) } catch { return $false }
    if ($bytes.Length -ne 48) { return $false }
    return ((-join ($bytes[0..15] | ForEach-Object { $_.ToString('x2') })) -eq $script:ModKeyPrefix)
}

function Read-PantheonModKeyFile {
    # @{ ok; text; problem } for a key file's place: read now, checked, never kept.
    param([string]$Path)
    if (-not $Path) { return @{ ok = $false; text = ''; problem = 'No key file is chosen.' } }
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return @{ ok = $false; text = ''; problem = 'The key file is not where it was (was it on a USB stick that is out?).' } }
    try {
        if ((Get-Item -LiteralPath $Path).Length -gt 4096) { return @{ ok = $false; text = ''; problem = 'That file is not a moderator key file.' } }
        $text = [System.IO.File]::ReadAllText($Path).Trim()
    } catch { return @{ ok = $false; text = ''; problem = 'The key file could not be read.' } }
    if (-not (Test-PantheonModKeyText -Text $text)) { return @{ ok = $false; text = ''; problem = 'That file is not a moderator key file (an Ed25519 key, as the relay''s make-key.mjs writes it).' } }
    return @{ ok = $true; text = $text; problem = '' }
}

function Get-PantheonModKeyPath {
    param($Settings)
    $doc = Get-PantheonModKeyDocPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $doc)) { return '' }
    try { $o = [System.IO.File]::ReadAllText($doc) | ConvertFrom-Json; if ($o.PSObject.Properties['path']) { return [string]$o.path } } catch { }
    return ''
}

function Get-PantheonModKeyState {
    # For the page: @{ chosen; ok; name (the file's name only); problem; picking }. Never the path or the key.
    param($Settings)
    # The Choose window's answer is taken first: it is what keeps the place. Read the other way round, the first look after
    # the window closed said "none chosen", and the page, which stops asking then, never learned of the key (2026-12-26).
    $pick = Get-PantheonModKeyPick -Settings $Settings
    $path = Get-PantheonModKeyPath -Settings $Settings
    if (-not $path) { return [ordered]@{ chosen = $false; ok = $false; name = ''; problem = $pick.problem; picking = $pick.open } }
    $r = Read-PantheonModKeyFile -Path $path
    return [ordered]@{ chosen = $true; ok = [bool]$r.ok; name = (Split-Path -Leaf $path); problem = $(if ($r.ok) { $pick.problem } else { $r.problem }); picking = $pick.open }
}

function Get-PantheonModKeyText {
    # The key file's text, read now for one signature: @{ ok; text; problem }.
    param($Settings)
    return (Read-PantheonModKeyFile -Path (Get-PantheonModKeyPath -Settings $Settings))
}

function Set-PantheonModKeyPath {
    # Keeps a key file's place (after checking it is one), or forgets it (''). @{ ok; problem }.
    param($Settings, [string]$Path)
    $doc = Get-PantheonModKeyDocPath -Settings $Settings
    if (-not $Path) { if (Test-Path -LiteralPath $doc) { Remove-Item -LiteralPath $doc -Force }; return @{ ok = $true; problem = '' } }
    $r = Read-PantheonModKeyFile -Path $Path
    if (-not $r.ok) { return @{ ok = $false; problem = $r.problem } }
    $dir = Split-Path -Parent $doc
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    [System.IO.File]::WriteAllText($doc, (ConvertTo-Json -InputObject ([ordered]@{ path = [string]$Path }) -Compress), (New-Object System.Text.UTF8Encoding($false)))
    return @{ ok = $true; problem = '' }
}

function Start-PantheonModKeyPick {
    # Opens Windows' Choose window for the key file (only when the moderator presses "Choose the key file"), on its own
    # STA thread so the helper keeps answering. PANTHEON_PICK_FILE answers at once instead (tests).
    if ($script:ModKeyPick.handle -and -not $script:ModKeyPick.handle.IsCompleted) { return $false }
    [void](Stop-PantheonModKeyPick)
    $script:ModKeyPick.result = $null
    if ($env:PANTHEON_PICK_FILE) { $script:ModKeyPick.result = $(if ($env:PANTHEON_PICK_FILE -eq 'cancel') { '' } else { $env:PANTHEON_PICK_FILE }); return $true }
    $shell = [PowerShell]::Create()
    $rs = [RunspaceFactory]::CreateRunspace(); $rs.ApartmentState = 'STA'; $rs.ThreadOptions = 'ReuseThread'; $rs.Open()
    $shell.Runspace = $rs
    [void]$shell.AddScript({
        Add-Type -AssemblyName System.Windows.Forms
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.StartPosition = 'CenterScreen'; $owner.Size = New-Object System.Drawing.Size(1, 1); $owner.Opacity = 0
        $owner.Show(); $owner.Activate()
        $dlg = New-Object System.Windows.Forms.OpenFileDialog
        $dlg.Title = 'Pantheon: choose your relay moderator key file'; $dlg.Filter = 'All files|*.*'; $dlg.CheckFileExists = $true; $dlg.Multiselect = $false
        try { if ($dlg.ShowDialog($owner) -eq 'OK') { $dlg.FileName } else { '' } } finally { $dlg.Dispose(); $owner.Close(); $owner.Dispose() }
    })
    $script:ModKeyPick.shell = $shell
    $script:ModKeyPick.handle = $shell.BeginInvoke()
    return $true
}

function Get-PantheonModKeyPick {
    # Takes the Choose window's answer when it is in, and keeps that place if it is a key file: @{ open; problem }.
    param($Settings)
    $p = $script:ModKeyPick
    if ($p.handle -and $p.handle.IsCompleted -and $null -eq $p.result) {
        try { $p.result = [string](@($p.shell.EndInvoke($p.handle)) | Select-Object -Last 1) } catch { $p.result = '' }
        [void](Stop-PantheonModKeyPick -KeepResult)
    }
    $problem = ''
    if ($null -ne $p.result) {
        if ($p.result) { $set = Set-PantheonModKeyPath -Settings $Settings -Path $p.result; $problem = [string]$set.problem }
        $p.result = $null
        $script:ModKeyPickProblem = $problem
    } elseif ($script:ModKeyPickProblem -and -not $p.handle) { $problem = $script:ModKeyPickProblem }
    return @{ open = [bool]($p.handle -and -not $p.handle.IsCompleted); problem = $problem }
}

function Stop-PantheonModKeyPick {
    # $false, and nothing done, while the Choose window is open (review 0.1.92 helper #8): disposing the runspace of a
    # pipeline held in ShowDialog waits until the window is closed, and the helper would answer nothing meanwhile.
    param([switch]$KeepResult)
    $p = $script:ModKeyPick
    if ($p.handle -and -not $p.handle.IsCompleted) { return $false }
    if ($p.shell) { try { if ($p.shell.Runspace) { $p.shell.Runspace.Dispose() } } catch { }; try { $p.shell.Dispose() } catch { } }
    $p.shell = $null; $p.handle = $null
    if (-not $KeepResult) { $p.result = $null; $script:ModKeyPickProblem = '' }
    return $true
}
$script:ModKeyPickProblem = ''

Export-ModuleMember -Function Test-PantheonModKeyText, Get-PantheonModKeyState, Get-PantheonModKeyText, Set-PantheonModKeyPath, Start-PantheonModKeyPick, Get-PantheonModKeyPick, Stop-PantheonModKeyPick,
    Invoke-PantheonRelaySyncNow, Test-PantheonRelayInfoHeld, Start-PantheonRelayPageCall, Receive-PantheonRelayPageCall, Set-PantheonRelayWorker, Get-PantheonRelayWorkerEnd, Stop-PantheonRelaySync, Start-PantheonRelaySync, Get-PantheonRelaySync, Open-PantheonRelayBatch, Close-PantheonRelayBatch, ConvertTo-PantheonRelayUrl, Get-PantheonRelayUrl, Set-PantheonRelayUrl, Test-PantheonRelayPath, Invoke-PantheonRelayRequest, Get-PantheonRelayInfo, Get-PantheonRelayState, Invoke-PantheonRelayCall, Get-PantheonRelayMailState, Send-PantheonRelayMail, Receive-PantheonRelayMail, Confirm-PantheonRelayMail, Send-PantheonRelayFeed, Receive-PantheonRelayFeeds, Save-PantheonRelayFeedTags, Get-PantheonRelayLive, Stop-PantheonRelayLive
