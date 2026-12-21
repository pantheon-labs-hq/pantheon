# Pantheon local helper (Windows PowerShell 5.1).
#
# What it does: serves the Pantheon page from the app folder and a small JSON API,
# listening on 127.0.0.1 only.
# What it sends: a world-state request to Digital Extremes (or the PANTHEON_WORLDSTATE
# stand-in), at most every 20 minutes (every 5 while phone alerts are on, R143), also while the page is closed; with news on (Huginn, Pantheon.News.psm1), DE's three forum
# feeds and, once, the Wayback Machine for older posts; the arbitration and Steel Path incursion schedule files from
# browse.wf, once a week (Pantheon.Schedules.psm1); and, only with the invigoration lookup switched on (off by default),
# the player's in-game name and three Warframe ids to browse.wf's server (Pantheon.Invigorations.psm1); and, only with
# "live extras" switched on (off by default), two plain requests to browse.wf's live service for invasion mission
# types and bounties (Pantheon.Oracle.psm1). Every outside request is logged.
# What it refuses: /api/ requests without the session token, requests from other web
# origins or other host names, paths outside the app folder, and bodies over 1 MB.

Set-StrictMode -Version 2.0

Import-Module (Join-Path $PSScriptRoot 'Pantheon.Data.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Pictures.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Cutout.psm1') -Force   # (looks step 5) the Look panel's pictures and their cut-out
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.GameFiles.psm1') -Force   # (plan 62) where EE.log and AlecaFrame's file are on this PC
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Profile.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Time.psm1') -Force   # (normalise, 2026-12-19) days and weeks, as engine/time.js
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Migrate.psm1') -Force   # (normalise C, 2026-12-19) stored files' versions and their migrations
Import-Module (Join-Path $PSScriptRoot 'Pantheon.DeCheck.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Merge.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Events.psm1')   # (data convergence) the account event log (no -Force: Merge has loaded it, and reloading it would take it out from under Merge)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Timeline.psm1')   # (data convergence, step 5) the account's timeline, from the event log (no -Force, as Events)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Connect.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.LineKinds.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Live.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Builds.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.News.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Overframe.psm1') -Force   # (2026-12-18) a build saved on Overframe, read from its page (before NewsBrowser: it loads that module again)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.NewsBrowser.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Goals.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1') -Force   # (2026-12-19, step 2c) the stores kept per account
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Schedules.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Invigorations.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Oracle.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Market.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.RelicScreen.psm1') -Force   # (2026-12-18) the relic reward screen, read by itself
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Wiki.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Watch.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Catalogue.psm1') -Force   # (normalise B, 2026-12-19) the catalogue the page's engine built, kept per game build
Import-Module (Join-Path $PSScriptRoot 'Pantheon.LogWatch.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Tray.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Shortcuts.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Window.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Updater.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Overlay.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Trail.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AppUpdate.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.SiteBrowser.psm1') -Force   # (2026-12-19) the site browser: a locked-down browser of the player's sites
# (0.1.89, wave C [67]) The modules only some pages, apps or jobs use are loaded the first time one of their commands is
# called, not at start: together about 7 MB of the helper's memory (parsed code), and more once their code has run.
# Until then each command a module exports (its Export-ModuleMember -Function lines) is a stand-in here that loads the
# module (Use-PantheonLateModule) and hands its call on, arguments and pipeline as given; loading puts the module's own
# commands in place of the stand-ins. Only Pantheon.Helper.psm1 uses these modules, and none of them loads a shared
# module with -Force, so loading one later changes nothing else (the test suite checks both, and that every command
# this file calls is found). The jobs import their own module, as before. (Pantheon.SiteBrowser.psm1 is not one: the
# window loads it too, at start.)
$script:LateModules = @('Pantheon.Friends.psm1', 'Pantheon.Social.psm1', 'Pantheon.Arsenal.psm1', 'Pantheon.Colosseum.psm1', 'Pantheon.Views.psm1',
    'Pantheon.Videos.psm1', 'Pantheon.Expected.psm1', 'Pantheon.Kairos.psm1', 'Pantheon.Ebisu.psm1', 'Pantheon.Cephalon.psm1', 'Pantheon.Shops.psm1',
    'Pantheon.UpdaterPanel.psm1', 'Pantheon.Relay.psm1')   # (social step 2) Relay: loaded on the first /api/social/relay* call
$script:LateFile = @{}     # command -> its module's file
$script:LateLoaded = [ordered]@{}   # module file -> how long loading it took (ms), in the order they were loaded (/api/perf)
$script:LateStandIn = {
    $lateCmd = Use-PantheonLateModule -Command $MyInvocation.MyCommand.Name
    if ($MyInvocation.ExpectingInput) { $input | & $lateCmd @args } else { & $lateCmd @args }
}

function Get-PantheonLateCommands {
    # The commands a module file exports: the names in its Export-ModuleMember -Function lines.
    param([string]$File)
    $text = [IO.File]::ReadAllText((Join-Path $PSScriptRoot $File))
    $names = New-Object System.Collections.ArrayList
    foreach ($m in [regex]::Matches($text, '(?m)^Export-ModuleMember -Function ((?:[A-Za-z0-9-]+,\s*)*[A-Za-z0-9-]+)')) {
        foreach ($n in ($m.Groups[1].Value -split ',')) { $n = $n.Trim(); if ($n) { [void]$names.Add($n) } }
    }
    return , $names.ToArray()
}

function Use-PantheonLateModule {
    # Loads a late module once (by -File, or the one -Command is of) and gives -Command as that module has it.
    param([string]$Command, [string]$File)
    if (-not $File) { $File = $script:LateFile[$Command] }
    if (-not $File) { throw "Pantheon: no module has the command $Command" }
    if (-not $script:LateLoaded.Contains($File)) {
        $lateMade = [System.Diagnostics.Stopwatch]::StartNew()
        Import-Module (Join-Path $PSScriptRoot $File) -Force
        $script:LateLoaded[$File] = [int]$lateMade.ElapsedMilliseconds
    }
    if (-not $Command) { return }
    $found = Get-Command -Name $Command -Module ($File -replace '\.psm1$', '') -CommandType Function -ErrorAction SilentlyContinue
    if (-not $found) { throw "Pantheon: $File has no command $Command" }
    return $found
}

foreach ($lateF in $script:LateModules) {
    foreach ($lateN in (Get-PantheonLateCommands -File $lateF)) { $script:LateFile[$lateN] = $lateF; Set-Item -Path "function:script:$lateN" -Value $script:LateStandIn }
}

$script:PantheonVersion = '0.1.91'
$script:MaxBodyBytes = 1048576
$script:WorldStateMaxAgeMs = 20 * 60 * 1000
$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:BodyWaitSec = 15   # (2026-12-18) a request body that stops arriving is dropped after this (Start-PantheonHelper)

function Get-PantheonNowMs {
    return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}

function Get-PantheonSettings {
    # Reads every location from environment overrides first (tests use them), then defaults.
    $repoRoot = Split-Path -Parent $PSScriptRoot
    $dataRoot = $env:PANTHEON_HOME
    if (-not $dataRoot) { $dataRoot = Join-Path $env:LOCALAPPDATA 'Pantheon' }
    $configRoot = $env:PANTHEON_CONFIG
    if (-not $configRoot) { $configRoot = Join-Path $env:APPDATA 'Pantheon' }
    $worldSource = $env:PANTHEON_WORLDSTATE
    if (-not $worldSource) { $worldSource = 'https://api.warframe.com/cdn/worldState.php' }
    $portNumber = 47811
    if ($env:PANTHEON_PORT) { $portNumber = [int]$env:PANTHEON_PORT }
    return [pscustomobject]@{
        RepoRoot    = $repoRoot
        AppRoot     = Join-Path $repoRoot 'app'
        DataRoot    = $dataRoot
        ConfigRoot  = $configRoot
        WorldSource = $worldSource
        Port        = $portNumber
        NoBrowser   = ($env:PANTHEON_NO_BROWSER -eq '1')
        DryRun      = ($env:PANTHEON_DRYRUN -eq '1')
        PhoneTarget = $(if ($env:PANTHEON_NTFY) { $env:PANTHEON_NTFY } else { 'https://ntfy.sh' })
    }
}

function New-PantheonToken {
    $bytes = New-Object byte[] 32
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Write-PantheonRequestLog {
    # One JSON line per outside request: when, what, ok or failed, bytes.
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    $logDir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $entry = [ordered]@{ at = (Get-PantheonNowMs); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
    $line = ($entry | ConvertTo-Json -Compress) + "`n"
    [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), $line, $script:Utf8NoBom)
}

function Send-PantheonPhoneAlert {
    # Sends one line of text to the user's ntfy topic (opt-in; see docs/security.md). Returns '' when it went out,
    # otherwise why not. The topic is never written to the request log. Tests point PANTHEON_NTFY at a file.
    param($Settings, [string]$Topic, [string]$Text)
    $target = [string]$Settings.PhoneTarget
    $problem = ''
    try {
        if ($target -match '^https://') {
            if ($Settings.DryRun) { return 'Dry run: nothing is sent' }
            $bytes = $script:Utf8NoBom.GetBytes($Text)
            [void](Invoke-WebRequest -Uri ($target.TrimEnd('/') + '/' + $Topic) -Method Post -Body $bytes -Headers @{ Title = 'Pantheon' } -UseBasicParsing -TimeoutSec 10)
        } else {
            [System.IO.File]::AppendAllText($target, ($Topic + "`t" + $Text + "`n"), $script:Utf8NoBom)
        }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonRequestLog -Settings $Settings -Url ($(if ($target -match '^https://') { $target.TrimEnd('/') } else { 'file' }) + '/(your topic)') -Ok ($problem -eq '') -Bytes $Text.Length -Problem $problem
    return $problem
}

function Get-PantheonWorldStateMeta {
    param($Settings)
    $metaPath = Join-Path $Settings.DataRoot 'cache\worldstate.meta.json'
    if (Test-Path -LiteralPath $metaPath) {
        try { return ([System.IO.File]::ReadAllText($metaPath, $script:Utf8NoBom) | ConvertFrom-Json) } catch { return $null }
    }
    return $null
}

# (2026-12-15) The last fetch of the world state that took long to fail: @{ source; at; waitMs; problem }.
$script:WorldStateFailure = $null

function Get-PantheonWorldStateWait {
    # How long (ms) a source is left alone after a fetch of it failed, by how long the failed try took (-TookMs):
    # twenty times as long, at most ten minutes; not at all when it failed within three seconds (no network: tried
    # again as before).
    param([long]$TookMs)
    if ($TookMs -lt 3000) { return [long]0 }
    return [long][math]::Min(600000, 20 * $TookMs)
}

# (2026-12-15) A fetch of the world state that is on its way off the helper's own thread (Start-PantheonWorldJob).
# Until its answer is taken in nobody else fetches: they are given the kept copy, so that one answer is never
# written over a later one. -Force fetches all the same.
$script:WorldFetchBusy = $false

function Get-PantheonWorldStateDue {
    # Whether the world state is to be fetched now: @{ due; meta; source; nowMs }. When it is not, `meta` is what
    # Update-PantheonWorldState answers without fetching: the kept copy while it is young enough, or what a try
    # that failed a moment ago gave. (The first half of Update-PantheonWorldState as it was, to the statement.)
    param($Settings, [switch]$Force, [long]$MaxAgeMs = 0)
    $maxAge = $(if ($MaxAgeMs -gt 0) { $MaxAgeMs } else { $script:WorldStateMaxAgeMs })
    $cacheDir = Join-Path $Settings.DataRoot 'cache'
    if (-not (Test-Path -LiteralPath $cacheDir)) { New-Item -ItemType Directory -Path $cacheDir | Out-Null }
    $meta = Get-PantheonWorldStateMeta -Settings $Settings
    $nowMs = Get-PantheonNowMs
    $source = $Settings.WorldSource
    if (-not $Force -and $meta -and $meta.ok -and (($nowMs - [long]$meta.fetchedAt) -lt $maxAge)) { return @{ due = $false; meta = $meta; source = $source; nowMs = $nowMs } }
    $failed = $script:WorldStateFailure
    if (-not $Force -and $failed -and $failed.source -ceq [string]$source -and $nowMs -ge $failed.at -and ($nowMs - $failed.at) -lt $failed.waitMs) {
        if ($meta -and $meta.ok) { $meta | Add-Member -NotePropertyName lastProblem -NotePropertyValue $failed.problem -Force; return @{ due = $false; meta = $meta; source = $source; nowMs = $nowMs } }
        return @{ due = $false; meta = ([pscustomobject]@{ ok = $false; fetchedAt = $failed.at; buildLabel = $null; source = $source; bytes = 0; problem = $failed.problem }); source = $source; nowMs = $nowMs }
    }
    if (-not $Force -and $script:WorldFetchBusy -and $meta -and $meta.ok) { return @{ due = $false; meta = $meta; source = $source; nowMs = $nowMs } }
    return @{ due = $true; meta = $meta; source = $source; nowMs = $nowMs }
}

function Save-PantheonWorldStateAnswer {
    # What is done with a fetch's answer (the second half of Update-PantheonWorldState as it was, to the statement):
    # the build label looked for, a failure that took long remembered, the request logged, a good answer kept in
    # the old copy's place. -Asked: what Get-PantheonWorldStateDue gave before the fetch; -Got: what
    # Read-PantheonWorldSource (Pantheon.Watch) gave. Always on the helper's own thread.
    param($Settings, $Asked, $Got)
    $meta = $Asked.meta
    $nowMs = [long]$Asked.nowMs
    $source = $Asked.source
    $text = $Got.text
    $problem = [string]$Got.problem
    $cacheDir = Join-Path $Settings.DataRoot 'cache'
    $bytes = 0
    if ($text) { $bytes = $script:Utf8NoBom.GetByteCount($text) }
    $label = $null
    if ($text) {
        $match = [regex]::Match($text, '"BuildLabel"\s*:\s*"([^"]{1,200})"')
        if ($match.Success) { $label = $match.Groups[1].Value } elseif (-not $problem) { $problem = 'No BuildLabel in the answer' }
    }
    $ok = [bool]$label
    $script:WorldStateFailure = $null
    if (-not $ok -and $source -match '^https?://') {
        $wait = Get-PantheonWorldStateWait -TookMs ([long]$Got.tookMs)
        if ($wait -gt 0) { $script:WorldStateFailure = @{ source = [string]$source; at = (Get-PantheonNowMs); waitMs = $wait; problem = $problem } }
    }
    Write-PantheonRequestLog -Settings $Settings -Url $source -Ok $ok -Bytes $bytes -Problem $problem

    if ($ok) {
        [System.IO.File]::WriteAllText((Join-Path $cacheDir 'worldstate.json'), $text, $script:Utf8NoBom)
        $meta = [pscustomobject]@{ ok = $true; fetchedAt = $nowMs; buildLabel = $label; source = $source; bytes = $bytes; problem = '' }
        [System.IO.File]::WriteAllText((Join-Path $cacheDir 'worldstate.meta.json'), ($meta | ConvertTo-Json -Compress), $script:Utf8NoBom)
        return $meta
    }
    if ($meta -and $meta.ok) {
        # Keep the last good copy; report the failed attempt beside it.
        $meta | Add-Member -NotePropertyName lastProblem -NotePropertyValue $problem -Force
        return $meta
    }
    return [pscustomobject]@{ ok = $false; fetchedAt = $nowMs; buildLabel = $null; source = $source; bytes = $bytes; problem = $problem }
}

function Update-PantheonWorldState {
    # Fetches the world state when the cached copy is missing or older than 20 minutes.
    # A failed or unrecognised answer never replaces a good cached copy.
    # MaxAgeMs: a shorter age for the background watch while phone alerts are on (R143).
    # (2026-12-15, the owner: "more resilient to freezing") A fetch that took long to fail is not tried again at once.
    # The helper does one thing at a time, the fetch waits up to its time limit (15 s) for the game's server, and with
    # the old copy still old the background watch asked again every 30 s (and the page whenever it asked): while the
    # server did not answer the helper stood still half the time, and the overlay's news with it. After such a failure
    # the same source is left alone for a while (Get-PantheonWorldStateWait: 5 minutes after 15 s), and the answer is
    # the one a failed try gives. -Force tries all the same. -TimeoutSec: the time limit (the checks use a short one).
    # (2026-12-15) In two halves with the fetch between them (Get-PantheonWorldStateDue, Read-PantheonWorldSource in
    # Pantheon.Watch, Save-PantheonWorldStateAnswer), so that the background watch can have the fetch made off the
    # helper's thread: the same statements in the same order as before.
    param($Settings, [switch]$Force, [long]$MaxAgeMs = 0, [int]$TimeoutSec = 15)
    $asked = Get-PantheonWorldStateDue -Settings $Settings -Force:$Force -MaxAgeMs $MaxAgeMs
    if (-not $asked.due) { return $asked.meta }
    $got = Read-PantheonWorldSource -Source ([string]$asked.source) -TimeoutSec $TimeoutSec
    return (Save-PantheonWorldStateAnswer -Settings $Settings -Asked $asked -Got $got)
}

function Send-PantheonResponse {
    # -CacheSeconds: only for game pictures (/picture), which never change under one address.
    # -Policy: another content policy, only for /newsview (a forum post's markup in Huginn's frame).
    # -Referrer: another referrer policy, only for /videoview (YouTube's embedded player must be told the page it is on).
    # -Tag: the answer's ETag (Get-PantheonAnswerTag); -Revalidate: the browser may keep it but asks each time whether
    # it changed (the page's own files and the game data; 2026-12-18 perf pass). Without -Revalidate nothing is kept by
    # the browser, as before: the player's own answers stay out of its cache, and the page holds them itself.
    # -Immutable (0.1.89, page costs): with -CacheSeconds, the answer never changes under its address (the page's own
    # files asked for with this build's stamp, Invoke-PantheonStatic), so the browser does not even ask again.
    param($Response, [int]$Status, [string]$ContentType, [byte[]]$Body, [int]$CacheSeconds = 0, [string]$Policy = '', [string]$Referrer = 'no-referrer', [string]$Tag = '', [switch]$Revalidate, [switch]$Immutable)
    $Response.StatusCode = $Status
    $Response.ContentType = $ContentType
    $Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $Response.Headers['Cache-Control'] = $(if ($CacheSeconds -gt 0 -and $Immutable) { "private, max-age=$CacheSeconds, immutable" } elseif ($CacheSeconds -gt 0) { "private, max-age=$CacheSeconds" } elseif ($Revalidate) { 'private, no-cache' } else { 'no-store' })
    if ($Tag) { $Response.Headers['ETag'] = $Tag }
    $Response.Headers['Referrer-Policy'] = $Referrer
    $Response.Headers['Content-Security-Policy'] = $(if ($Policy) { $Policy } else { "default-src 'self'; img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" })
    if ($null -eq $Body) { $Body = [byte[]]@() }
    $Response.ContentLength64 = $Body.Length
    if ($Body.Length -gt 0) { $Response.OutputStream.Write($Body, 0, $Body.Length) }
    $Response.Close()
}

# (2026-12-16, plan 47, asked: "Yes, build seen days") The Duviri Cave offers the game showed (the live reader's
# cave.found), kept one a line in <data>\duviri-seen.jsonl, each once (by its seed and offers: the reader reads the
# whole log again when the helper starts), for the Spiral Forecast's seen days (/api/duviri/seen). The player's own
# offers on this PC only; never sent anywhere.
# (2026-12-19, data convergence step 2c) One file per account, <data>\accounts\<key>\duviri-seen.jsonl: written for the
# account playing, read for the one chosen (Pantheon.AccountStores.psm1); <data>\duviri-seen.jsonl with no account.
function Get-PantheonDuviriSeenPath {
    param($Settings, [switch]$Play)
    if ($Play) { return (Get-PantheonAccountStorePath -Settings $Settings -Name 'duviri-seen.jsonl' -Play) }
    return (Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'duviri-seen.jsonl')
}
function Get-PantheonDuviriSeenKey { param($Roll) return ([string]$Roll.seed + '|' + (@($Roll.picks | ForEach-Object { [string]$_.path }) -join ',')) }
function Save-PantheonDuviriSeen {
    param($State)
    $live = $State.Live
    if (-not $live -or -not $live.ContainsKey('cave') -or -not $live['cave'].found.Count) { return }
    $fp = Get-PantheonDuviriSeenPath -Settings $State.Settings -Play
    $fpDir = Split-Path $fp; if (-not (Test-Path -LiteralPath $fpDir)) { New-Item -ItemType Directory -Path $fpDir -Force | Out-Null }
    # (the offers already kept are those of this file: read again when the account playing changes)
    if ($State.PSObject.Properties['DuviriSeenFor'] -and [string]$State.DuviriSeenFor -ne $fp) { $State.DuviriSeenKeys = $null }
    $State | Add-Member -NotePropertyName DuviriSeenFor -NotePropertyValue $fp -Force
    if (-not $State.PSObject.Properties['DuviriSeenKeys'] -or $null -eq $State.DuviriSeenKeys) {
        $keys = @{}
        if (Test-Path -LiteralPath $fp) { foreach ($ln in [IO.File]::ReadAllLines($fp)) { if ($ln.Trim()) { try { $keys[(Get-PantheonDuviriSeenKey -Roll ($ln | ConvertFrom-Json))] = $true } catch { } } } }
        $State | Add-Member -NotePropertyName DuviriSeenKeys -NotePropertyValue $keys -Force
    }
    $add = New-Object System.Collections.Generic.List[string]
    foreach ($r in @($live['cave'].found)) {
        $k = Get-PantheonDuviriSeenKey -Roll $r
        if ($State.DuviriSeenKeys.ContainsKey($k)) { continue }
        $State.DuviriSeenKeys[$k] = $true
        $add.Add(([ordered]@{ at = [long]$r.at; seed = [string]$r.seed; picks = @($r.picks) } | ConvertTo-Json -Compress -Depth 5))
    }
    $live['cave'].found.Clear()
    if ($add.Count) { [IO.File]::AppendAllLines($fp, [string[]]$add.ToArray(), $script:Utf8NoBom) }
}
function Get-PantheonDuviriSeen {
    # The kept offers, the newest 3,000, as { at, seed, picks }.
    param($Settings)
    $fp = Get-PantheonDuviriSeenPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $fp)) { return @() }
    $lines = @([IO.File]::ReadAllLines($fp) | Where-Object { $_.Trim() })
    if ($lines.Count -gt 3000) { $lines = $lines[($lines.Count - 3000)..($lines.Count - 1)] }
    $out = New-Object System.Collections.ArrayList
    foreach ($ln in $lines) { try { [void]$out.Add(($ln | ConvertFrom-Json)) } catch { } }
    return @($out)
}

function Send-PantheonJson {
    param($Response, [int]$Status, $Data)
    $json = $Data | ConvertTo-Json -Compress -Depth 10
    Send-PantheonResponse -Response $Response -Status $Status -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($json))
}

# (2026-12-18, the owner: "a full performance, speed, efficiency, and stability pass") Answers that have not changed
# are not sent again. The page polled its play sessions every ten seconds and took the whole answer each time (25 MB
# with a player's 25 kept sessions, read and parsed again in the page every time). An answer now carries a tag (ETag):
# a file's size and time of writing, or a hash of a kept answer's bytes. A request that names the same tag
# (If-None-Match) gets "not changed" (304) and no body. The page's own files and the game data are kept by the
# browser, which asks with the tag; the page keeps the player's answers itself (apiKept in main.js).
function Get-PantheonFileTag {
    param([string]$Path)
    $f = [System.IO.FileInfo]::new($Path)
    return ('"f' + $f.Length.ToString('x') + '-' + $f.LastWriteTimeUtc.Ticks.ToString('x') + '"')
}

function Get-PantheonAnswerTag {
    param([byte[]]$Body)
    $md5 = [System.Security.Cryptography.MD5]::Create()
    try { return ('"k' + [System.BitConverter]::ToString($md5.ComputeHash($Body)).Replace('-', '').Substring(0, 24).ToLowerInvariant() + '"') } finally { $md5.Dispose() }
}

function Test-PantheonNotModified {
    # Sends 304 and returns $true when the request names -Tag (If-None-Match, one tag or several, or *).
    param($Request, $Response, [string]$Tag, [switch]$Revalidate)
    if (-not $Request -or -not $Tag) { return $false }
    $asked = [string]$Request.Headers['If-None-Match']
    if (-not $asked) { return $false }
    $hit = $false
    foreach ($t in $asked.Split(',')) { $t = $t.Trim(); if ($t.StartsWith('W/')) { $t = $t.Substring(2) }; if ($t -ceq $Tag -or $t -eq '*') { $hit = $true; break } }
    if (-not $hit) { return $false }
    $Response.StatusCode = 304
    $Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $Response.Headers['Cache-Control'] = $(if ($Revalidate) { 'private, no-cache' } else { 'no-store' })
    $Response.Headers['ETag'] = $Tag
    $Response.ContentLength64 = 0
    $Response.Close()
    return $true
}

function Send-PantheonKeptAnswer {
    # (2026-12-15, the owner: "more resilient to freezing") Some answers take the helper half a second to make (the
    # kept sessions, the mission ledger, the account's baseline), and the page asks for them over and over: one every
    # ten seconds, all of them after each reading of the log. The helper does one thing at a time, so the overlay's
    # news stood still each time (a tenth of the time, measured with /api/perf). An answer is kept as it was sent,
    # under -Name, with -Stamp: what it was made from (its files' sizes and times of writing, the settings it goes
    # by). Sent again from here while the stamp is the same ($true); else $false, and the caller makes it and sends it
    # with Send-PantheonJsonKept.
    # -Request: when it names the kept answer's tag, "not changed" is sent (304) instead of the answer.
    param($State, $Response, [string]$Name, [string]$Stamp, $Request = $null)
    if (-not $State.PSObject.Properties['Answers'] -or -not $State.Answers) { return $false }
    $a = $State.Answers[$Name]
    if (-not $a -or $a.stamp -cne $Stamp) { return $false }
    $a.kept++
    if (-not $a.tag) { $a.tag = Get-PantheonAnswerTag -Body $a.body }
    if (Test-PantheonNotModified -Request $Request -Response $Response -Tag $a.tag) { $a.same = 1 + [int]$a.same; return $true }
    Send-PantheonResponse -Response $Response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $a.body -Tag $a.tag
    return $true
}

function Get-PantheonKeptAnswerGroup {
    # (bug hunt 6) Which budget a kept answer counts in (Send-PantheonJsonKept): 'places' for a session's places, else ''.
    param([string]$Name)
    if ($Name.StartsWith('eelog-places|')) { return 'places' }
    return ''
}

function Send-PantheonJsonKept {
    # Sends -Data as Send-PantheonJson does (or -Json, the answer's JSON already made), and keeps what was sent under
    # -Name with -Stamp (at most 24 answers and 12 MB of them: past that all are let go, and made again when next asked
    # for). (2026-12-18) An answer bigger than 12 MB on its own (the kept sessions, on a long day) is kept beside the
    # others and lets none of them go: before, keeping it let every other kept answer go each time it was made again
    # (the mission ledger's too, which was then made again as well).
    # -MadeMs: how long making -Json took, for /api/perf.
    # -Body: (2026-12-19) the answer's UTF-8 bytes already made (no byte order mark), sent and kept as they are.
    param($State, $Response, [string]$Name, [string]$Stamp, $Data, $Request = $null, [string]$Json = $null, [long]$MadeMs = 0, [byte[]]$Body = $null)
    $made0 = [System.Diagnostics.Stopwatch]::StartNew()
    # (assigned in each branch: an if inside $( ) would give the bytes one by one, as a list of objects)
    if ($null -ne $Body) { $body = $Body } elseif ($Json) { $body = $script:Utf8NoBom.GetBytes($Json) } else { $body = $script:Utf8NoBom.GetBytes(($Data | ConvertTo-Json -Compress -Depth 10)) }
    $madeMs = $made0.ElapsedMilliseconds + $MadeMs   # (2026-12-18) for /api/perf: how long turning it into JSON took, and its size
    $tag = Get-PantheonAnswerTag -Body $body
    if ($State.PSObject.Properties['Answers']) {
        if (-not $State.Answers) { $State.Answers = @{} }
        $made = 1; $kept = 0
        if ($State.Answers.ContainsKey($Name)) { $made += [int]$State.Answers[$Name].made; $kept = [int]$State.Answers[$Name].kept }
        # (bug hunt 6) A session's places ("Where you played", one answer for each box opened) have a budget of their
        # own, at most 8 answers and 4 MB, and are not counted in the others': a few boxes opened let every other kept
        # answer go (the play sessions' and the ledger's too), which were then made again.
        $group = Get-PantheonKeptAnswerGroup -Name $Name
        $limit = $(if ($group -eq 'places') { @{ count = 8; bytes = 4MB } } else { @{ count = 24; bytes = 12MB } })
        $held = [long]0; $heldN = 0
        foreach ($n in @($State.Answers.Keys)) {
            if ((Get-PantheonKeptAnswerGroup -Name $n) -ne $group) { continue }
            $heldN++
            if ($n -ne $Name -and $State.Answers[$n].body.Length -le $limit.bytes) { $held += $State.Answers[$n].body.Length }
        }
        if ($heldN -ge $limit.count -or ($body.Length -le $limit.bytes -and $held + $body.Length -gt $limit.bytes)) {
            foreach ($n in @($State.Answers.Keys)) { if ((Get-PantheonKeptAnswerGroup -Name $n) -eq $group) { $State.Answers.Remove($n) } }
        }
        $State.Answers[$Name] = @{ stamp = $Stamp; body = $body; made = $made; kept = $kept; tag = $tag; same = 0; ms = $madeMs }
    }
    # Made again (its files changed) but the same bytes as the page holds: "not changed".
    if (Test-PantheonNotModified -Request $Request -Response $Response -Tag $tag) { return }
    Send-PantheonResponse -Response $Response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $body -Tag $tag
}

function Get-PantheonContentType {
    param([string]$Extension)
    switch ($Extension.ToLowerInvariant()) {
        '.html' { return 'text/html; charset=utf-8' }
        '.css'  { return 'text/css; charset=utf-8' }
        '.js'   { return 'text/javascript; charset=utf-8' }
        '.json' { return 'application/json; charset=utf-8' }
        '.svg'  { return 'image/svg+xml' }
        '.png'  { return 'image/png' }
        '.jpg'  { return 'image/jpeg' }
        '.webp' { return 'image/webp' }
        '.ico'  { return 'image/x-icon' }
        '.woff2' { return 'font/woff2' }   # (s57) Roboto, bundled for the 1999 calendar (app/fonts)
        default { return $null }
    }
}

function Test-PantheonRequestAllowed {
    # Returns $null when the request may proceed, else @(status, reason).
    param($Request, $State)
    $hostHeader = $Request.Headers['Host']
    $allowedHosts = @("127.0.0.1:$($State.Settings.Port)", "localhost:$($State.Settings.Port)")
    if ($allowedHosts -notcontains $hostHeader) { return @(403, 'Unexpected host name') }
    $origin = $Request.Headers['Origin']
    if ($origin -and ($origin -ne $State.Origin) -and ($origin -ne "http://localhost:$($State.Settings.Port)")) { return @(403, 'Requests from other websites are refused') }
    $fetchSite = $Request.Headers['Sec-Fetch-Site']
    if ($fetchSite -and @('same-origin', 'none') -notcontains $fetchSite) { return @(403, 'Requests from other websites are refused') }
    $rawPath = ($Request.RawUrl -split '\?', 2)[0]
    $limit = $script:MaxBodyBytes
    if ($rawPath -eq '/api/account/import') { $limit = 64MB }  # a whole inventory JSON
    if (@('/api/social/import', '/api/social/out') -contains $rawPath) { $limit = 32MB }  # (social step 1) a share bundle, or the envelopes made for one
    if ($Request.ContentLength64 -gt $limit) { return @(413, 'Request body too large') }
    # (helper review H1, 2026-12-19) A body sent in chunks has no length (-1) and slipped past the check above; the
    # page's fetch always sends one, so a body without a length is refused before anything reads it.
    if ($Request.ContentLength64 -lt 0) { return @(411, 'Send the body with its length') }
    if ($rawPath -notmatch '^/[A-Za-z0-9_\-./]*$' -or $rawPath -match '\.\.') { return @(400, 'Bad path') }
    $rawQuery = ($Request.RawUrl -split '\?', 2)
    if ($rawQuery.Count -gt 1 -and $rawQuery[1] -notmatch '^[A-Za-z0-9_\-.=&%]*$') { return @(400, 'Bad query') }
    return $null
}

function Get-PantheonPackageInfo {
    # A packaged copy has manifest.json beside Start-Pantheon.cmd; a development copy has none.
    param($Settings)
    $path = Join-Path $Settings.RepoRoot 'manifest.json'
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    try { return ([System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json) } catch { return $null }
}

function Test-PantheonIntegrity {
    # Compares every installed file with the package manifest: missing or changed files are listed.
    param($Settings)
    $manifest = Get-PantheonPackageInfo -Settings $Settings
    if (-not $manifest) { return [ordered]@{ packaged = $false; ok = $null; checked = 0; problems = @() } }
    $problems = New-Object System.Collections.ArrayList
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        foreach ($f in $manifest.files) {
            if ($f.path -notmatch '^[A-Za-z0-9_\-./]+$' -or $f.path -match '\.\.') { [void]$problems.Add("$($f.path): bad name in manifest"); continue }
            $full = Join-Path $Settings.RepoRoot ($f.path.Replace('/', '\'))
            if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { [void]$problems.Add("$($f.path): missing"); continue }
            $hash = (($sha.ComputeHash([System.IO.File]::ReadAllBytes($full)) | ForEach-Object { $_.ToString('x2') }) -join '')
            if ($hash -ne $f.sha256) { [void]$problems.Add("$($f.path): changed or damaged") }
        }
    } finally { $sha.Dispose() }
    return [ordered]@{ packaged = $true; ok = ($problems.Count -eq 0); checked = @($manifest.files).Count; problems = @($problems) }
}

function Get-PantheonQuery {
    param([string]$RawUrl)
    $query = @{}
    $parts = $RawUrl -split '\?', 2
    if ($parts.Count -lt 2) { return $query }
    foreach ($pair in ($parts[1] -split '&')) {
        $kv = $pair -split '=', 2
        if ($kv[0]) { $query[[Uri]::UnescapeDataString($kv[0])] = $(if ($kv.Count -gt 1) { [Uri]::UnescapeDataString($kv[1].Replace('+', ' ')) } else { '' }) }
    }
    return $query
}

function Start-PantheonDataJob {
    # Runs Update-PantheonGameData in a background runspace (no child process). One job at a time.
    # -DeDropsOnly: read DE's drop tables page again into the current build (Huginn N-D), nothing else.
    param($State, [string]$BuildLabel, [switch]$DeDropsOnly)
    if ($State.DataJob -and -not $State.DataJob.Handle.IsCompleted) { return $false }
    if ($State.DataJob) { try { $State.DataJob.Shell.Dispose() } catch { } }
    $progress = [hashtable]::Synchronized(@{ state = 'starting'; step = 'Starting'; done = 0; total = 0; startedAt = (Get-PantheonNowMs); finishedAt = $null; kind = $(if ($DeDropsOnly) { 'dedrops' } else { 'gamedata' }) })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Build, $Progress)
        try {
            Import-Module $ModulePath -Force
            if ($Progress.kind -eq 'dedrops') { Update-PantheonDeDrops -Settings $Settings -Progress $Progress | Out-Null }
            else {
                Update-PantheonGameData -Settings $Settings -BuildLabel $Build -Progress $Progress | Out-Null
                # (normalise B, 2026-12-19) The new build's catalogue, built once by the page's engine and kept (Pantheon.Catalogue).
                if ($Progress.state -eq 'done') {
                    try {
                        $hdir = Split-Path -Parent $ModulePath
                        Import-Module (Join-Path $hdir 'Pantheon.Watch.psm1') -Force; Import-Module (Join-Path $hdir 'Pantheon.Catalogue.psm1') -Force
                        $cur = Get-PantheonCurrentData -Settings $Settings
                        if ($cur -and $cur.build) { $Progress.catalogue = (Update-PantheonCatalogueCache -AppRoot $Settings.AppRoot -DataRoot $Settings.DataRoot -Build ([string]$cur.build)).problem }
                    } catch { $Progress.catalogue = $_.Exception.Message }
                }
            }
        } catch {
            $Progress.state = 'failed'; $Progress.step = $_.Exception.Message
            $Progress.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Data.psm1')).AddArgument($State.Settings).AddArgument($BuildLabel).AddArgument($progress)
    $State.DataJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Progress = $progress }
    return $true
}

function Start-PantheonCatalogueJob {
    # (normalise B, 2026-12-19) Builds and keeps a game version's catalogue in a background runspace (no child process):
    # for data downloaded before the cache existed. A new download builds its own at the end of the data job. One at a time.
    param($State, [string]$Build)
    if ($State.CatalogueJob -and -not $State.CatalogueJob.Handle.IsCompleted) { return $false }
    if ($State.CatalogueJob) { try { $State.CatalogueJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; problem = '' })
    $shell = [powershell]::Create()
    $job = {
        param($HelperDir, $Settings, $Build, $Box)
        try {
            Import-Module (Join-Path $HelperDir 'Pantheon.Watch.psm1') -Force; Import-Module (Join-Path $HelperDir 'Pantheon.Catalogue.psm1') -Force
            $r = Update-PantheonCatalogueCache -AppRoot $Settings.AppRoot -DataRoot $Settings.DataRoot -Build $Build
            $Box.state = $(if ($r.ok) { 'done' } else { 'failed' }); $Box.problem = $r.problem
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        [GC]::Collect()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument($PSScriptRoot).AddArgument($State.Settings).AddArgument($Build).AddArgument($box)
    $State.CatalogueJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Start-PantheonShopJob {
    # Plan 24 step 5: builds the shop table on this PC in a background runspace (helper\Pantheon.Shops.psm1): about 75
    # paced requests to the wiki, then the second check, the drop guard and the change list. The table goes to
    # <data>\shops\shops.json and is used only when the build passed. One job at a time. Returns 'started', 'running',
    # 'off' (the wiki setting, or a test with no made-up pages) or 'nodata' (no game data to check the links against).
    param($State)
    if ($State.ShopJob -and -not $State.ShopJob.Handle.IsCompleted) { return 'running' }
    if ($State.ShopJob) { try { $State.ShopJob.Shell.Dispose() } catch { }; $State.ShopJob = $null }
    $source = Get-PantheonWikiSource
    if ($null -eq $source -or (Get-PantheonUserSettings -Settings $State.Settings).wikiData -ne 'on') { return 'off' }
    $current = Get-PantheonCurrentData -Settings $State.Settings
    if (-not $current) { return 'nodata' }
    $root = Join-Path $State.Settings.DataRoot 'shops'
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    $own = Join-Path $root 'shops.json'
    $build = @{ HelperRoot = $PSScriptRoot; ExportFolder = (Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') ([string]$current.build)) 'raw')
        BeforeTable = $(if (Test-Path -LiteralPath $own) { $own } else { Join-Path $State.Settings.AppRoot 'data\wiki\shops.json' }); OutTable = $own; OutReport = (Join-Path $root 'report.json')
        WorkFolder = (Join-Path $root 'work'); ProgressFile = (Join-Path $root 'progress.json'); PictureList = (Join-Path (Join-Path $State.Settings.DataRoot 'pictures') 'list.tsv') }
    if ($source) { $build['WikiSource'] = (Join-Path $source 'shoppages') }   # tests: made-up pages, nothing online
    if ($env:PANTHEON_SHOP_ITEMS) { $build['ItemLists'] = [string]$env:PANTHEON_SHOP_ITEMS }
    try { Remove-Item -LiteralPath $build.ProgressFile -Force -ErrorAction SilentlyContinue } catch { }
    $shell = [powershell]::Create()
    $job = { param($ModulePath, $Build) Import-Module $ModulePath -Force; $Build['NowMs'] = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); [void](Invoke-PantheonShopBuild @Build) }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Shops.psm1')).AddArgument($build)
    $State.ShopJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); StartedAt = (Get-PantheonNowMs) }
    return 'started'
}

function Get-PantheonShopStatus {
    # For the page: whether a table built on this PC is in use, whether a build runs and how far it is, and the last
    # build's report (counts, what the second check did not agree with, what changed), cut to what the page shows.
    param($State)
    $root = Join-Path $State.Settings.DataRoot 'shops'
    $running = [bool]($State.ShopJob -and -not $State.ShopJob.Handle.IsCompleted)
    $progress = $null; $report = $null
    $read = { param($p) if (Test-Path -LiteralPath $p) { try { [System.IO.File]::ReadAllText($p, $script:Utf8NoBom) | ConvertFrom-Json } catch { $null } } else { $null } }
    if ($running) { $p = & $read (Join-Path $root 'progress.json'); if ($p) { $progress = [ordered]@{ done = [int]$p.done; total = [int]$p.total; phase = ([string]$p.phase -replace '[^A-Za-z0-9 .,:()\x27&-]', ''); requests = [int]$p.requests } } }
    $r = & $read (Join-Path $root 'report.json')
    if ($r) {
        $bad = @($r.disagreements | Where-Object { $_ })
        $report = [ordered]@{ ok = [bool]$r.ok; problem = [string]$r.problem; builtAt = [long]$r.builtAt; requests = [int]$r.requests
            counts = $(if ($r.counts) { [ordered]@{ shops = [int]$r.counts.shops; wares = [int]$r.counts.wares; linked = [int]$r.counts.linked } } else { $null })
            unknownIds = @($bad | Where-Object { $_.kind -eq 'unknownId' }).Count; nameDiffers = @($bad | Where-Object { $_.kind -eq 'nameDiffers' }).Count
            disagreements = @($bad | Select-Object -First 40 | ForEach-Object { [ordered]@{ shop = [string]$_.shop; ware = [string]$_.ware; kind = [string]$_.kind; note = [string]$_.note } })
            changes = @($(if ($r.changes) { @($r.changes.shops) } else { @() }) | Where-Object { $_ } | Select-Object -First 40 | ForEach-Object { [ordered]@{ name = [string]$_.name; before = [int]$_.before; after = [int]$_.after; added = [int]$_.added; removed = [int]$_.removed; changed = [int]$_.changed } })
            repaired = @($r.repaired | Where-Object { $_ } | ForEach-Object { [string]$_ }) }
    }
    return [ordered]@{ own = (Test-Path -LiteralPath (Join-Path $root 'shops.json')); running = $running; progress = $progress; report = $report
        setting = [string](Get-PantheonUserSettings -Settings $State.Settings).wikiData }
}

function Get-PantheonDataStatus {
    param($State)
    $world = Get-PantheonWorldStateMeta -Settings $State.Settings
    $current = Get-PantheonCurrentData -Settings $State.Settings
    $report = $null
    if ($current) { $report = Get-PantheonDataReport -Settings $State.Settings -Build $current.build }
    $worldBuild = $null
    if ($world -and $world.ok) { $worldBuild = ConvertTo-PantheonSafeBuild -BuildLabel $world.buildLabel }
    $progress = $null
    if ($State.DataJob) { $progress = @{} + $State.DataJob.Progress }
    return [ordered]@{
        current     = $current
        # (s54) The version the player asked to keep, to compare later ones with ({ build, buildLabel, at }), or null.
        kept        = (Get-PantheonKeptData -Settings $State.Settings)
        # (2026-12-18, update readiness 1) Older game versions kept by themselves when a newer one came, newest first.
        snapshots   = @(Get-PantheonDataSnapshots -Settings $State.Settings | ForEach-Object { [ordered]@{ id = $_.id; build = $_.build; buildLabel = $_.buildLabel; reason = $_.reason; at = $_.at; bytes = $_.bytes } })
        snapshotCap = (Get-PantheonSnapshotCap)
        # (@(...) around the choice: with no game data yet an empty list must stay a list, not turn into nothing.)
        files       = @(if ($report) { @($report.files | ForEach-Object { [ordered]@{ key = $_.key; ok = $_.ok; entries = $_.entries; bytes = $_.bytes; sourceModifiedAt = $(if ($null -ne $_.PSObject.Properties['sourceModifiedAt']) { $_.sourceModifiedAt } else { $null }); lastUpdate = $(if ($null -ne $_.PSObject.Properties['lastUpdate']) { $_.lastUpdate } else { $null }) } }) } else { @() })
        warnings    = @(if ($report -and $null -ne $report.PSObject.Properties['warnings']) { @($report.warnings) } else { @() })
        worldBuild  = $worldBuild
        needsUpdate = [bool]($worldBuild -and (-not $current -or $current.build -ne $worldBuild -or ($env:PANTHEON_DROPS_BASE -ne 'off' -and $report -and -not @($report.files | Where-Object { $_.key -eq 'Drops' -and $_.ok }).Count) -or
            ($env:PANTHEON_DE_DROPS -ne 'off' -and $report -and -not @($report.files | Where-Object { $_.key -eq 'DeDrops' }).Count)))   # data from before P2.5
        running     = [bool]($State.DataJob -and -not $State.DataJob.Handle.IsCompleted)
        progress    = $progress
        # Huginn N-D: DE's drop tables as kept for the current build, and whether a re-read kept the copy it replaced.
        deDrops     = $(if ($report) { $e = @($report.files | Where-Object { $_.key -eq 'DeDrops' }) | Select-Object -First 1
            if ($e) { [ordered]@{ ok = [bool]$e.ok; lastUpdate = $(if ($e.PSObject.Properties['lastUpdate']) { $e.lastUpdate } else { $null })
                previousLastUpdate = $(if ($e.PSObject.Properties['previousLastUpdate']) { $e.previousLastUpdate } else { $null })
                checkedAt = $(if ($e.PSObject.Properties['checkedAt']) { $e.checkedAt } else { $report.finishedAt })
                replacedAt = $(if ($e.PSObject.Properties['replacedAt']) { $e.replacedAt } else { $null })
                hasPrevious = [bool](Get-PantheonExportFilePath -Settings $State.Settings -Build $current.build -Key 'DeDropsPrev') } } else { $null } } else { $null })
    }
}

function Update-PantheonDeDropsWatch {
    # Huginn N-D: DE edits its drop tables between game builds, so the current build's copy is read again once a day
    # while Pantheon runs (checked every 10 minutes). Off with PANTHEON_DE_DROPS=off or PANTHEON_NO_AUTODATA=1.
    param($State)
    $now = Get-PantheonNowMs
    if (($now - $State.DeDropsCheckedAt) -lt 600000) { return }
    $State.DeDropsCheckedAt = $now
    if ($env:PANTHEON_NO_AUTODATA -eq '1' -or $env:PANTHEON_DE_DROPS -eq 'off') { return }
    if ($State.DataJob -and -not $State.DataJob.Handle.IsCompleted) { return }
    $status = Get-PantheonDataStatus -State $State
    if (-not $status.current -or -not $status.deDrops -or $status.needsUpdate) { return }
    if (($now - [long]$status.deDrops.checkedAt) -lt 86400000) { return }
    [void](Start-PantheonDataJob -State $State -DeDropsOnly)
}

$script:Themes = @('vitruvian', 'pantheon', 'nocturne', 'dune', 'tide', 'wash', 'quiet', 'y1999')
# (Plan 54, asked: "Desktop by default") Each page in a window of its own, or one page at a time.
$script:Layouts = @('desktop', 'pages')
$script:VideosPageSizes = @('10', '25', '50', '100')   # (2026-12-18) Bragi's videos a page
$script:MotionModes = @('auto', 'reduced', 'full')
# (s57) The re-created game screens: in the game's own colours, or in the theme's (app/css/game-themed.css).
$script:GameLooks = @('game', 'theme')
# (s59, the owner: performance options, each off by default) Moving effects at full rate or on a 30 or 15 a second
# clock; paused or not while Pantheon is not in front; the re-created screens scaled by CSS zoom (exact) or transform.
$script:FxRates = @('full', '30', '15')
$script:FxPauses = @('off', 'on')
$script:StageScales = @('zoom', 'transform')
$script:TrailColours = @('cyan', 'green', 'yellow', 'magenta')   # (plan 55) the movement trail's line

# s47: the player's own boosters, entered by hand in the page's header (they cannot be read from anywhere): which kind,
# when it was started and when it ends (unix ms). The kinds are the page's (app/js/engine/boosters.js, KINDS).
$script:BoosterKinds = @('affinity', 'credit', 'resource', 'resourceChance', 'modChance')
$script:BoosterMax = 10
$script:BoosterMaxMs = 400L * 86400000

function ConvertTo-PantheonBoosters {
    # A stored or sent list of boosters, checked: @{ ok; list } with every entry as @{ kind; from; to }, or ok = $false
    # when the value is not a list of at most ten boosters. Whether one has run out is the page's to say (it drops
    # those and saves the list again).
    # -Lenient (reading the stored file; normalise A, 2026-12-19): as PantheonBoosters.cleanOne, a bad entry is left out
    # and the good ones kept (dropped: how many), not the whole list lost over one; a list too long keeps its first ten.
    param($Value, [switch]$Lenient)
    if ($null -eq $Value) { return @{ ok = $true; list = @(); dropped = 0 } }
    if ($Value -isnot [array]) { return @{ ok = [bool]$Lenient; list = @(); dropped = 1 } }
    if ($Value.Count -gt $script:BoosterMax -and -not $Lenient) { return @{ ok = $false; list = @() } }
    $list = @(); $dropped = 0
    foreach ($b in $Value) {
        $bad = $false
        if ($null -eq $b -or $b -is [string] -or $b -is [ValueType] -or $b -is [array]) { $bad = $true }
        else {
            $names = @($b.PSObject.Properties | ForEach-Object { $_.Name })
            if ($names -notcontains 'kind' -or $names -notcontains 'from' -or $names -notcontains 'to') { $bad = $true }
            elseif ($b.kind -isnot [string] -or $script:BoosterKinds -cnotcontains $b.kind) { $bad = $true }
            elseif ([string]$b.from -notmatch '^\d{1,14}$' -or [string]$b.to -notmatch '^\d{1,14}$') { $bad = $true }
            else {
                $from = [long][string]$b.from; $to = [long][string]$b.to
                if ($to -le $from -or ($to - $from) -gt $script:BoosterMaxMs) { $bad = $true }
            }
        }
        if ($bad) { if (-not $Lenient) { return @{ ok = $false; list = @() } }; $dropped++; continue }
        if ($list.Count -ge $script:BoosterMax) { $dropped++; continue }
        $list += [ordered]@{ kind = [string]$b.kind; from = $from; to = $to }
    }
    return @{ ok = $true; list = @($list); dropped = $dropped }
}

# (normalise step 8) The locale setting: '' or a BCP 47 language tag (en-US, de-DE, pt-BR, zh-Hans-CN).
$script:LocalePattern = '^(|[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?)$'

function Get-PantheonUserSettings {
    # Defaults merged with %APPDATA%\Pantheon\settings.json (or PANTHEON_CONFIG). Unknown or bad values fall back to defaults.
    param($Settings)
    $result = [ordered]@{ theme = 'vitruvian'; motion = 'auto'; gameLook = 'game'; fxRate = 'full'; fxPause = 'on'; stageScale = 'zoom'; account = $null; alecaframe = 'on'; eelog = 'off'   # EE.log is opt-in (planning Q10)
        news = 'on'; newsBackfillMonths = 12; newsRegularHours = 6; newsAnticipationMinutes = 10; newsAlerts = 'off'; newsBrowser = 'off'
        videos = 'on'   # (plan 58) the Videos app's hourly channel checks
        videosPageSize = 25   # (2026-12-18) Bragi's videos a page: 10, 25, 50 or 100
        icon = 'tile'; shortcutsAt = $null   # Session 6: icon style; when the shortcuts were made (once, then by the Settings button)
        boosters = @()
        invigorationLookup = 'off'; invigorationName = ''   # s47: asking browse.wf for the next invigorations is opt-in
        liveExtras = 'off'   # s48: invasion mission types and bounties from browse.wf's live service are opt-in
        deCheck = 'on'; deFill = 'on'   # (plan 52, asked: "On by default. Filled from DE's data, opt-out.") the DE profile check; DE's values filled in
        locale = ''   # (normalise step 8, 2026-12-19) how numbers and dates are written: '' = this PC's own, else a language tag (en-US, de-DE)
        deCheckMinutes = 120   # (2026-12-19, asked) the profile read interval: every 2 hours after play at first, 90 minutes at least (Pantheon.DeCheck.psm1)
        liveOverlay = 'on'   # s59, plan 46 C6 (owner: overlay only for mission notifications): short toasts over the game
        liveTrail = 'off'   # (plan 55, asked 2026-12-18) the last seconds of movement drawn on the game's map (off until turned on)
        liveTrailColour = 'cyan'   # (plan 55, the owner's defaults 2026-12-18) the last 10 seconds' line: cyan, green, yellow or magenta
        liveTrailBand = 'off'   # (2026-12-18, the owner: "I don't want the white trail for the map trail ovelay") the mission's faint white band on the overlay
        eelogPath = ''; alecaPath = ''   # (plan 62) the game's log and AlecaFrame's file as the player chose them ('' = found by Pantheon)
        liveScreen = 'on'   # s59, plan 46: while a boss fights, the game window is looked at for its health bar (plan 15 Q2: screen reading on by default; frames are never kept)
        lookCutout = 'on'   # (looks step 5, the owner: "Approve as written") the Look panel's pictures have their background cut out on this PC
        # Plan 25: Pantheon in its own window (the browser where that cannot be had); closing the window quits
        # Pantheon unless keepRunning is on (the owner's rule: off by default); the window's text size in percent.
        ownWindow = 'on'; keepRunning = 'off'; textSize = 100
        # Plan 24 (the owner, 2026-11-27): what Ebisu needs from the WARFRAME Wiki is read by default (Acrithis's
        # weekly stock, pictures the game's own list lacks); this switch turns it off.
        wikiData = 'on'
        # Plan 26 (the owner, 2026-11-27): the local AI is opt-in: off until switched on; the model chosen for it.
        cephalon = 'off'; cephalonModel = ''
        # s52 (the owner, 2026-11-27): the things the player has marked to keep (names: Pantheon never calls them safe
        # to use up or sell); platinum prices from a market-price service and build pages read from Overframe are
        # allowed, each with a switch.
        keep = @(); marketPrices = 'on'
        # Plan 32 (the owner, 2026-11-30): seeing a Warframe update through (starting the game's launcher, pressing its
        # optimize prompt, closing it) is opt-in: off until switched on.
        gameUpdater = 'off'
        # Plan 32, part 2: waking the PC when an update is expected is its own switch, off at first; and the player's
        # own time for an expected update ("2026-12-09 11:00", local time; '' for none).
        gameUpdaterWake = 'off'; gameUpdaterWakeAt = ''
        # The hour of the day the wait for an expected update lasts until ("17:00", local time).
        gameUpdaterWakeUntil = '17:00'
        # (s57, the owner) Pantheon's own updates from GitHub: looking for them is on (one plain request every 6 hours),
        # installing them by itself is opt-in.
        appUpdateCheck = 'on'; appAutoUpdate = 'off'
        # (Plan 54) The layout, and the desktop's windows, icons and options as the page saves them (JSON text, cleaned
        # by the page on read).
        layout = 'desktop'; desktop = ''
        # (Plan 57) Home's widgets: their order, sizes and which are hidden, as the page saves them (JSON text, cleaned by
        # the page on read).
        home = ''
        # (2026-12-19, the owner: "editable list, keep logins") The site browser's sites, { name; url } each.
        siteBrowser = @(Get-PantheonSiteDefaults) }
    $path = Join-Path $Settings.ConfigRoot 'settings.json'
    if (Test-Path -LiteralPath $path) {
        try {
            $saved = [System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json
            if ($null -ne $saved.PSObject.Properties['theme'] -and $script:Themes -contains $saved.theme) { $result.theme = [string]$saved.theme }
            if ($null -ne $saved.PSObject.Properties['motion'] -and $script:MotionModes -contains $saved.motion) { $result.motion = [string]$saved.motion }
            if ($null -ne $saved.PSObject.Properties['gameLook'] -and $script:GameLooks -contains $saved.gameLook) { $result.gameLook = [string]$saved.gameLook }
            if ($null -ne $saved.PSObject.Properties['fxRate'] -and $script:FxRates -contains $saved.fxRate) { $result.fxRate = [string]$saved.fxRate }
            if ($null -ne $saved.PSObject.Properties['fxPause'] -and $script:FxPauses -contains $saved.fxPause) { $result.fxPause = [string]$saved.fxPause }
            if ($null -ne $saved.PSObject.Properties['stageScale'] -and $script:StageScales -contains $saved.stageScale) { $result.stageScale = [string]$saved.stageScale }
            if ($null -ne $saved.PSObject.Properties['layout'] -and $script:Layouts -contains $saved.layout) { $result.layout = [string]$saved.layout }
            if ($null -ne $saved.PSObject.Properties['desktop'] -and $saved.desktop -is [string] -and $saved.desktop.Length -le 16000) { $result.desktop = [string]$saved.desktop }
            if ($null -ne $saved.PSObject.Properties['home'] -and $saved.home -is [string] -and $saved.home.Length -le 8000) { $result.home = [string]$saved.home }
            if ($null -ne $saved.PSObject.Properties['account'] -and [string]$saved.account -match '^[0-9a-f]{64}$') { $result.account = [string]$saved.account }
            if ($null -ne $saved.PSObject.Properties['alecaframe'] -and @('on', 'off') -contains $saved.alecaframe) { $result.alecaframe = [string]$saved.alecaframe }
            if ($null -ne $saved.PSObject.Properties['eelog'] -and @('on', 'off') -contains $saved.eelog) { $result.eelog = [string]$saved.eelog }
            foreach ($k in 'eelogPath', 'alecaPath') { if ($null -ne $saved.PSObject.Properties[$k] -and $saved.$k -is [string] -and $saved.$k.Length -le 400) { $result[$k] = [string]$saved.$k } }
            foreach ($k in 'deCheck', 'deFill') { if ($null -ne $saved.PSObject.Properties[$k] -and @('on', 'off') -contains $saved.$k) { $result[$k] = [string]$saved.$k } }
            if ($null -ne $saved.PSObject.Properties['deCheckMinutes'] -and (Test-PantheonDeCheckMinutes $saved.deCheckMinutes)) { $result.deCheckMinutes = [int][string]$saved.deCheckMinutes }
            if ($null -ne $saved.PSObject.Properties['locale'] -and $saved.locale -is [string] -and $saved.locale -cmatch $script:LocalePattern) { $result.locale = [string]$saved.locale }
            # Huginn (plan 19): on by default; back-fill months, regular hours, anticipation minutes; alerts off for now.
            foreach ($k in @('news', 'newsAlerts', 'newsBrowser', 'videos')) { if ($null -ne $saved.PSObject.Properties[$k] -and @('on', 'off') -contains $saved.$k) { $result[$k] = [string]$saved.$k } }
            if ($null -ne $saved.PSObject.Properties['videosPageSize'] -and $script:VideosPageSizes -contains [string]$saved.videosPageSize) { $result.videosPageSize = [int][string]$saved.videosPageSize }
            foreach ($k in @('newsBackfillMonths', 'newsRegularHours', 'newsAnticipationMinutes')) { if ($null -ne $saved.PSObject.Properties[$k] -and [string]$saved.$k -match '^\d{1,3}$') { $result[$k] = [int]$saved.$k } }
            if ($null -ne $saved.PSObject.Properties['icon'] -and (Get-PantheonIconStyles) -contains $saved.icon) { $result.icon = [string]$saved.icon }
            if ($null -ne $saved.PSObject.Properties['shortcutsAt'] -and [string]$saved.shortcutsAt -match '^\d{1,15}$') { $result.shortcutsAt = [long]$saved.shortcutsAt }
            if ($null -ne $saved.PSObject.Properties['invigorationLookup'] -and @('on', 'off') -contains $saved.invigorationLookup) { $result.invigorationLookup = [string]$saved.invigorationLookup }
            if ($null -ne $saved.PSObject.Properties['liveExtras'] -and @('on', 'off') -contains $saved.liveExtras) { $result.liveExtras = [string]$saved.liveExtras }
    if ($null -ne $saved.PSObject.Properties['liveScreen'] -and @('on', 'off') -contains $saved.liveScreen) { $result.liveScreen = [string]$saved.liveScreen }
    if ($null -ne $saved.PSObject.Properties['lookCutout'] -and @('on', 'off') -contains $saved.lookCutout) { $result.lookCutout = [string]$saved.lookCutout }
    if ($null -ne $saved.PSObject.Properties['liveOverlay'] -and @('on', 'off') -contains $saved.liveOverlay) { $result.liveOverlay = [string]$saved.liveOverlay }
    if ($null -ne $saved.PSObject.Properties['liveTrail'] -and @('on', 'off') -contains $saved.liveTrail) { $result.liveTrail = [string]$saved.liveTrail }
    if ($null -ne $saved.PSObject.Properties['liveTrailColour'] -and $script:TrailColours -contains $saved.liveTrailColour) { $result.liveTrailColour = [string]$saved.liveTrailColour }
    if ($null -ne $saved.PSObject.Properties['liveTrailBand'] -and @('on', 'off') -contains $saved.liveTrailBand) { $result.liveTrailBand = [string]$saved.liveTrailBand }
            if ($null -ne $saved.PSObject.Properties['keep']) { $result.keep = @(@($saved.keep) | Where-Object { $_ -is [string] -and $_.Length -ge 1 -and $_.Length -le 80 -and $_ -notmatch '[<>]' } | Select-Object -First 300) }
            foreach ($k in @('ownWindow', 'keepRunning', 'wikiData', 'cephalon', 'marketPrices', 'gameUpdater', 'gameUpdaterWake', 'appUpdateCheck', 'appAutoUpdate')) { if ($null -ne $saved.PSObject.Properties[$k] -and @('on', 'off') -contains $saved.$k) { $result[$k] = [string]$saved.$k } }
            if ($null -ne $saved.PSObject.Properties['gameUpdaterWakeAt'] -and [string]$saved.gameUpdaterWakeAt -match '^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2})?$') { $result.gameUpdaterWakeAt = [string]$saved.gameUpdaterWakeAt }
            if ($null -ne $saved.PSObject.Properties['gameUpdaterWakeUntil'] -and [string]$saved.gameUpdaterWakeUntil -match '^([01]\d|2[0-3]):[0-5]\d$') { $result.gameUpdaterWakeUntil = [string]$saved.gameUpdaterWakeUntil }
            if ($null -ne $saved.PSObject.Properties['cephalonModel'] -and $saved.cephalonModel -is [string] -and ($saved.cephalonModel -eq '' -or (Test-PantheonCephalonModelName $saved.cephalonModel))) { $result.cephalonModel = [string]$saved.cephalonModel }
            if ($null -ne $saved.PSObject.Properties['textSize'] -and [string]$saved.textSize -match '^\d{2,3}$' -and [int]$saved.textSize -ge 50 -and [int]$saved.textSize -le 300) { $result.textSize = [int]$saved.textSize }
            if ($null -ne $saved.PSObject.Properties['invigorationName'] -and $saved.invigorationName -is [string]) { $result.invigorationName = (ConvertTo-PantheonInvigorationName -Value $saved.invigorationName) }
            if ($null -ne $saved.PSObject.Properties['boosters']) { $own = ConvertTo-PantheonBoosters -Value $saved.boosters -Lenient; if ($own.ok) { $result.boosters = @($own.list) } }
            if ($null -ne $saved.PSObject.Properties['siteBrowser']) { $sites = ConvertTo-PantheonSiteList -Value $saved.siteBrowser; if ($sites.ok) { $result.siteBrowser = @($sites.list) } }
        } catch { }
    }
    return $result
}

function Save-PantheonUserSettings {
    # Merges key by key into settings.json, keeping other keys and a .prev backup.
    param($Settings, $Changes)
    $path = Join-Path $Settings.ConfigRoot 'settings.json'
    $existing = [ordered]@{}
    if (Test-Path -LiteralPath $path) {
        try {
            $old = [System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json
            foreach ($p in $old.PSObject.Properties) { $existing[$p.Name] = $p.Value }
            Copy-Item -LiteralPath $path -Destination ($path + '.prev') -Force
        } catch { }
    }
    foreach ($key in $Changes.Keys) { $existing[$key] = $Changes[$key] }
    $existing['savedAt'] = Get-PantheonNowMs
    [System.IO.File]::WriteAllText($path, ($existing | ConvertTo-Json -Depth 4), $script:Utf8NoBom)
}

function Read-PantheonTextBody {
    # (helper review H1, 2026-12-19) A request's body as UTF-8 text, never more than MaxBytes of it: the length the
    # request gave is checked first, and the reading stops once past MaxBytes whatever the request said, so a body
    # never reaches memory whole before its size is known. Throws 'Request body too large'.
    param($Request, [long]$MaxBytes = $script:MaxBodyBytes)
    if ($Request.ContentLength64 -gt $MaxBytes) { throw 'Request body too large' }
    $buffer = New-Object byte[] 65536
    $kept = New-Object System.IO.MemoryStream
    try {
        while (($n = $Request.InputStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            if ($kept.Length + $n -gt $MaxBytes) { throw 'Request body too large' }
            $kept.Write($buffer, 0, $n)
        }
        $text = $script:Utf8NoBom.GetString($kept.GetBuffer(), 0, [int]$kept.Length)
    } finally { $kept.Dispose() }
    # The StreamReader this replaced dropped a leading byte order mark; so does this.
    if ($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF) { $text = $text.Substring(1) }
    return $text
}

function Read-PantheonJsonBody {
    param($Request, [int]$MaxBytes = 65536)
    $text = Read-PantheonTextBody -Request $Request -MaxBytes $MaxBytes
    # (stability pass, 2026-12-18) Every route takes a JSON object. An empty body, null, an array, a string or a number
    # reached the routes as $null or a bare value, and the first look at a field failed under strict mode: a 500 and a
    # "Request failed" line instead of the route's own 400 (203 of 4002 odd requests to 138 routes).
    $value = ($text | ConvertFrom-Json)
    if ($value -isnot [System.Management.Automation.PSCustomObject]) { throw 'Send a JSON object' }
    return $value
}

function Get-PantheonBodyField {
    # One field of a request's JSON object, or $null when it is not there. (stability pass, 2026-12-18) A route read
    # [string]$body.id straight, and under strict mode a body without that field failed there: a 500 and a "Request
    # failed" line instead of the route's own 400 for an empty id (132 odd requests to 23 routes).
    param($Body, [string]$Name)
    # An empty array reads as $null too: a function that returns @() returns nothing, and [string] of nothing is $null
    # where [string]@() is '' (a name sent as [] then failed at .Trim()).
    if ($null -eq $Body) { return $null }
    $p = $Body.PSObject.Properties[$Name]
    if (-not $p -or ($p.Value -is [array] -and $p.Value.Count -eq 0)) { return $null }
    return $p.Value
}

function Set-PantheonGcDue {
    # (0.1.89, the import's garbage) An import made large objects that the workstation collector leaves for a rare full
    # collection (a soak: gen 2 140 -> 239 MB and the large object heap 49 -> 102 MB over 4 imports, the process's
    # private bytes climbing to ~430 MB). One full collection, compacting the large object heap once, is made at the
    # helper's next quiet moment (Invoke-PantheonGcAfterImport): never while a request waits.
    param($State)
    if (-not $State.PSObject.Properties['GcDueAt']) { $State | Add-Member -NotePropertyName 'GcDueAt' -NotePropertyValue ([long]0) }
    $State.GcDueAt = Get-PantheonNowMs
}

function Invoke-PantheonGcAfterImport {
    # (0.1.89) The collection Set-PantheonGcDue asked for, from the request loop when no request has come for half a
    # second. Its pause and the process's private bytes before and after go to /api/perf ('a full collection after an
    # import') and State.GcLast. $true when one was made.
    param($State)
    if (-not ($State.PSObject.Properties['GcDueAt'] -and [long]$State.GcDueAt -gt 0)) { return $false }
    $State.GcDueAt = [long]0
    $me = [System.Diagnostics.Process]::GetCurrentProcess()
    $before = $me.PrivateMemorySize64
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    [System.Runtime.GCSettings]::LargeObjectHeapCompactionMode = [System.Runtime.GCLargeObjectHeapCompactionMode]::CompactOnce
    [GC]::Collect()
    $ms = [int]$sw.ElapsedMilliseconds
    $me.Refresh(); $after = $me.PrivateMemorySize64; $me.Dispose()
    $last = [ordered]@{ at = (Get-PantheonNowMs); ms = $ms; privateMbBefore = [int]($before / 1MB); privateMbAfter = [int]($after / 1MB) }
    if (-not $State.PSObject.Properties['GcLast']) { $State | Add-Member -NotePropertyName 'GcLast' -NotePropertyValue $null }
    $State.GcLast = $last
    Add-PantheonPerf -State $State -Name 'a full collection after an import' -Ms $ms -SlowMs 150 -Extra @{ privateMbBefore = $last.privateMbBefore; privateMbAfter = $last.privateMbAfter }
    return $true
}

function Start-PantheonAccountJob {
    # Imports AlecaFrame's file in a background runspace (decrypting and parsing takes a moment).
    param($State)
    if ($State.AccountJob -and -not $State.AccountJob.Handle.IsCompleted) { return $false }
    if ($State.AccountJob) { try { $State.AccountJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Box, $EeLogPath)
        try {
            Import-Module $ModulePath -Force
            $Box.result = Import-PantheonAlecaFile -Settings $Settings
            $Box.state = $(if ($Box.result.ok) { 'done' } else { 'refused' })
            # P2: a new snapshot can be a mission's "after"; work the ledger out again (rewards, loadout).
            # (after 0.1.89, the ledger's cost) Not here any more: this runspace is new for each import, so the ledger was
            # worked out with nothing kept (each session's digest made again: on made-up data of 2,400 missions in 10
            # sessions, 58-78 s and 9.2 GB an import). Start-PantheonLedgerJob works it out in the readings' kept
            # runspace, where the digests and rows the EE.log readings keep are (~13-15 s and ~2.3 GB there).
            if ($Box.result.ok -and $EeLogPath) { $Box.ledgerDue = $true }
        } catch { $Box.state = 'failed'; $Box.result = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Account.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1'))
    $State.AccountJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Update-PantheonDeWatch {
    # (Plan 52) Each linked account's public profile is read again (the same lookup Muninn's profile button makes,
    # within Pantheon.Profile.psm1's limits), in a background runspace; the page compares it with its own copy when it
    # next loads the account (engine/de-check.js). One account at a time, checked once a minute, the first a minute
    # after start. Off with the deCheck setting.
    # (2026-12-19, asked: "every 2 hours (if there has been any gameplay detected on that machine) ... no more than 1.5
    # hour intervals") Not once a local day any more: at the deCheckMinutes interval (120 at first, 90 at least), and
    # only after the game was played on this PC since the last read (Get-PantheonDeCheckPlayedAt: the EE.log's time of
    # writing the game-files watch already keeps, and the EE.log reader's newest session when that reading is on).
    # (2026-12-18, asked: "Correct these issues") Due by the linked profile itself, a try the limits turned away made
    # again when they allow (Get-PantheonDeCheckDue, Register-PantheonDeCheckTry), the lookup written to the request
    # log as the button's is. -NowMs and -Sync (the read in this runspace) are for the tests.
    param($State, [long]$NowMs = 0, [switch]$Sync)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $w = $State.DeWatch
    if (($now - $w.checkedAt) -lt 60000) { return }
    $w.checkedAt = $now
    if ($w.job) {
        if (-not $w.job.Handle.IsCompleted) { return }
        Complete-PantheonDeWatchTry -State $State -Key $w.job.Key -Result $w.job.Box.result -NowMs $now
        try { $w.job.Shell.Dispose() } catch { }
        $w.job = $null
    }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.deCheck -ne 'on') { return }
    $logFile = $(if ($State.PSObject.Properties['GameFiles'] -and $State.GameFiles -and $State.GameFiles.PSObject.Properties['eelog']) { $State.GameFiles.eelog } else { $null })
    $played = Get-PantheonDeCheckPlayedAt -Settings $State.Settings -LogFile $logFile -EeLogOn ($user.eelog -eq 'on')
    $key = Get-PantheonDeCheckDue -Settings $State.Settings -NowMs $now -Tried $w.tried -NotBefore $w.notBefore -IntervalMs ([double]$user.deCheckMinutes * 60000) -PlayedAt $played
    if (-not $key) { return }
    $w.tried[$key] = $now   # while the try runs; Register-PantheonDeCheckTry settles it
    if ($Sync) {
        $res = $null
        try { $res = Import-PantheonProfile -Settings $State.Settings -Key $key -NowMs $now } catch { $res = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
        Complete-PantheonDeWatchTry -State $State -Key $key -Result $res -NowMs $now
        return
    }
    $box = [hashtable]::Synchronized(@{ result = $null })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Key, $Box, $NowMs)
        try { Import-Module $ModulePath -Force; $Box.result = Import-PantheonProfile -Settings $Settings -Key $Key -NowMs $NowMs } catch { $Box.result = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Profile.psm1')).AddArgument($State.Settings).AddArgument($key).AddArgument($box).AddArgument($now)
    $w.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; Key = $key }
}

function Complete-PantheonEventSync {
    # (2026-12-19, second dry run) What every sync of the event log does with its result, wherever it ran (the
    # background watch, the tests' -Sync, a page asking for the record): one line in the helper's log, with its notes,
    # and the account marked done for -Stamp when it went well. Returns whether it did.
    param($State, [string]$Key, [string]$Stamp, $Result)
    if (-not $Result) { Write-Host 'Event log: the sync gave no answer; it is tried again.'; return $false }
    $n = @($Result.notes | Where-Object { $_ })
    if ($Result.ok) {
        if ($Stamp) { $State.EventWatch.done[$Key] = $Stamp }
        Write-Host ("Event log: $($Result.added) added, $($Result.known) known" + $(if ($n.Count) { '. ' + ($n -join ' ') } else { '' }))
        return $true
    }
    Write-Host ('Event log: ' + $(if ($n.Count) { $n -join ' ' } else { 'the sync did not finish; it is tried again.' }))
    return $false
}

function Invoke-PantheonEventSyncHere {
    # A sync of the event log in this runspace, below normal priority (as the background one), its result told once.
    param($State, [string]$Key, [string]$Stamp, [long]$NowMs = 0)
    $t = [Threading.Thread]::CurrentThread; $was = $t.Priority
    $r = $null
    try {
        try { $t.Priority = [Threading.ThreadPriority]::BelowNormal } catch { Write-Host "Event log: the sync's priority could not be lowered ($($_.Exception.Message))." }
        try { $r = Sync-PantheonAccountEvents -Settings $State.Settings -Key $Key -NowMs $NowMs } catch { $r = @{ ok = $false; added = 0; known = 0; notes = @('The event log could not be brought up to date: ' + $_.Exception.Message) } }
    } finally { try { $t.Priority = $was } catch { Write-Host "Event log: the thread's priority could not be set back ($($_.Exception.Message))." } }
    [void](Complete-PantheonEventSync -State $State -Key $Key -Stamp $Stamp -Result $r)
    return $r
}

function Update-PantheonEventWatch {
    # (Data convergence, the event log: Pantheon.Events.psm1) The chosen account's and the playing account's stores are
    # turned into events in a background runspace, at most once a minute and only when one of the files the log is made
    # from has changed (Get-PantheonEventSourceStamp). One at a time. -Sync (this runspace) and -NowMs: for the tests.
    param($State, [long]$NowMs = 0, [switch]$Sync)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $w = $State.EventWatch
    if (($now - $w.checkedAt) -lt 60000 -and -not $Sync) { return }
    $w.checkedAt = $now
    if ($w.job) {
        if (-not $w.job.Handle.IsCompleted) { return }
        [void](Complete-PantheonEventSync -State $State -Key $w.job.Key -Stamp $w.job.Stamp -Result $w.job.Box.result)
        try { $w.job.Shell.Dispose() } catch { }
        $w.job = $null
    }
    $keys = @(@((Get-PantheonActiveAccountKey -Settings $State.Settings), (Get-PantheonPlayAccountKey -Settings $State.Settings)) | Where-Object { $_ } | Select-Object -Unique)
    foreach ($key in $keys) {
        $stamp = Get-PantheonEventSourceStamp -Settings $State.Settings -Key $key
        if ($w.done.ContainsKey($key) -and $w.done[$key] -ceq $stamp) { continue }
        if ($Sync) {
            [void](Invoke-PantheonEventSyncHere -State $State -Key $key -Stamp $stamp -NowMs $now)
            continue
        }
        $box = [hashtable]::Synchronized(@{ result = $null })
        $shell = [powershell]::Create()
        $job = {
            param($ModulePath, $Settings, $Key, $Box, $NowMs)
            # (2026-12-19, dry run) Below normal priority: the first sync of a large account reads for a while, beside the game.
            try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { $Box.priority = $_.Exception.Message }
            try { Import-Module $ModulePath -Force; $Box.result = Sync-PantheonAccountEvents -Settings $Settings -Key $Key -NowMs $NowMs } catch { $Box.result = @{ ok = $false; notes = @($_.Exception.Message) } }
        }
        [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Events.psm1')).AddArgument($State.Settings).AddArgument($key).AddArgument($box).AddArgument($now)
        $w.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; Key = $key; Stamp = $stamp }
        return
    }
}

function Complete-PantheonDeWatchTry {
    # (2026-12-18) A finished try of the helper's own read: kept for the page and the next try, and a lookup made
    # written to the request log (the address without the id, as Muninn's button writes it).
    param($State, [string]$Key, $Result, [long]$NowMs)
    $State.DeWatch.lastResult = $Result
    $minutes = [double](Get-PantheonUserSettings -Settings $State.Settings).deCheckMinutes
    [void](Register-PantheonDeCheckTry -Watch $State.DeWatch -Key $Key -Result $Result -NowMs $NowMs -IntervalMs ($minutes * 60000))
    if ($Result -and $null -ne $Result.PSObject.Properties['network'] -and $Result.network -and $Result.url) {
        try { Write-PantheonRequestLog -Settings $State.Settings -Url $Result.url -Ok $Result.ok -Bytes $Result.bytes -Problem $Result.problem } catch { }
    }
}

function Update-PantheonGameFilesWatch {
    # (2026-12-18, plan 62, the owner: "Pantheon able to work on other peoples' computer setups. like, connect to
    # alecaframe and find the EE.log for the game properly") Where the game's log and AlecaFrame's file are, looked for
    # once a minute (or at once after -Force: a choice, a re-check), and kept for the readers (Set-PantheonGameFilesInUse).
    # A file chosen in Windows' Open window is checked and saved here when the window closes.
    param($State, [switch]$Force)
    $now = Get-PantheonNowMs
    $g = $State.GameFiles
    $pick = Get-PantheonGameFilePick
    if ($pick.done -and $pick.kind) {
        if ($pick.path) {
            $ok = Test-PantheonGameFileChoice -Kind $pick.kind -Path $pick.path
            if ($ok.ok) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ ($(if ($pick.kind -eq 'eelog') { 'eelogPath' } else { 'alecaPath' })) = $ok.path }; $g.note = [ordered]@{ kind = $pick.kind; ok = $true; text = 'Saved.' } }
            else { $g.note = [ordered]@{ kind = $pick.kind; ok = $false; text = $ok.problem } }
        } else { $g.note = [ordered]@{ kind = $pick.kind; ok = $true; text = 'Nothing chosen.' } }
        Clear-PantheonGameFilePick
        $Force = $true
    }
    if (-not $Force -and ($now - $g.checkedAt) -lt 60000) { return }
    $g.checkedAt = $now
    $user = Get-PantheonUserSettings -Settings $State.Settings
    $g.eelog = Get-PantheonGameFileStatus -Kind eelog -Chosen $user.eelogPath -NowMs $now
    $g.aleca = Get-PantheonGameFileStatus -Kind aleca -Chosen $user.alecaPath -NowMs $now
    $before = Get-PantheonGameFileInUse -Kind eelog
    Set-PantheonGameFilesInUse -EeLog $(if ($g.eelog.how -eq 'override') { '' } else { $g.eelog.path }) -Aleca $(if ($g.aleca.how -eq 'override') { '' } else { $g.aleca.path })
    # Another log than before: the live companion starts over on it, and the next EE.log and AlecaFrame looks read it.
    if ($before -and $before -ne (Get-PantheonGameFileInUse -Kind eelog)) {
        if ($State.Live) { $State.Live = $null }
        $State.EeWatch.readStamp = $null; $State.EeWatch.checkedAt = 0
    }
    $State.AlecaWatch.checkedAt = 0
}

function Get-PantheonGameFilesView {
    # The page's view of the two files: what Get-PantheonGameFileStatus says, without the full path unless the player
    # chose it (the found path is shown with %LOCALAPPDATA% for its start), and the Open window's state.
    param($State)
    $g = $State.GameFiles
    $view = [ordered]@{}
    foreach ($k in 'eelog', 'aleca') {
        $s = $g.$k
        if (-not $s) { continue }
        $view[$k] = [ordered]@{ file = $s.file; how = $s.how; shown = $s.shown; state = $s.state; bytes = $s.bytes; modifiedAt = $s.modifiedAt
            others = $s.others; place = $s.place; help = $s.help; chosen = [bool]((Get-PantheonUserSettings -Settings $State.Settings).($(if ($k -eq 'eelog') { 'eelogPath' } else { 'alecaPath' }))) }
    }
    $pick = Get-PantheonGameFilePick
    $view.picking = $(if ($pick.open) { $pick.kind } else { '' })
    $view.note = $g.note
    $view.checkedAt = $g.checkedAt
    return $view
}

function Update-PantheonAlecaWatch {
    # Called from the request loop every couple of seconds: when AlecaFrame's file changes and then
    # stays the same for 1.5 s, import it. Also picks the imported account if none is chosen yet.
    param($State)
    $now = Get-PantheonNowMs
    if (($now - $State.AlecaWatch.checkedAt) -lt 2000) { return }
    $State.AlecaWatch.checkedAt = $now
    if ($State.AccountJob -and $State.AccountJob.Handle.IsCompleted -and -not $State.AlecaWatch.handled) {
        $State.AlecaWatch.handled = $true
        $res = $State.AccountJob.Box.result
        $State.AlecaWatch.lastResult = $res
        if ($res -and $res.ok) {
            Set-PantheonGcDue -State $State   # (0.1.89) the import's garbage collected at the next quiet moment
            $user = Get-PantheonUserSettings -Settings $State.Settings
            if (-not $user.account) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ account = $res.key } }
        }
    }
    try { [void](Start-PantheonLedgerJob -State $State) } catch { Write-Host "Mission ledger after an import: $($_.Exception.Message)" }
    if ((Get-PantheonUserSettings -Settings $State.Settings).alecaframe -ne 'on') { return }
    $path = Get-PantheonAlecaPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $State.AlecaWatch.found = $false; return }
    $State.AlecaWatch.found = $true
    $info = Get-Item -LiteralPath $path
    $stamp = '{0}|{1}' -f $info.LastWriteTimeUtc.Ticks, $info.Length
    if ($stamp -ne $State.AlecaWatch.stamp) { $State.AlecaWatch.stamp = $stamp; $State.AlecaWatch.changedAt = $now; return }
    if ($State.AlecaWatch.importedStamp -ne $stamp -and ($now - $State.AlecaWatch.changedAt) -ge 1500) {
        if (Start-PantheonAccountJob -State $State) { $State.AlecaWatch.importedStamp = $stamp; $State.AlecaWatch.handled = $false }
    }
}

function Test-PantheonLedgerJobRunning {
    # (after 0.1.89) Whether the mission ledger's working-out after an import runs (Start-PantheonLedgerJob).
    param($State)
    return [bool]($State.PSObject.Properties['LedgerJob'] -and $State.LedgerJob -and -not $State.LedgerJob.Handle.IsCompleted)
}

function Start-PantheonLedgerJob {
    # (after 0.1.89, the ledger's cost) The mission ledger worked out again after an AlecaFrame import (the import's
    # snapshot can be a mission's "after"), in the readings' kept runspace (Get-PantheonEeReader), below normal priority,
    # when nothing else runs there: the session digests, ledger rows and kept answers the readings keep are used, not
    # made again in a runspace of its own. Bounded as that runspace is (at most 120 digests and 20,000 records, and
    # the whole runspace let go after a quiet spell: Clear-PantheonEeIdleMemory) and closed at the helper's stop
    # (Stop-PantheonEeReaderAtStop). Once for each import that asked for it. $true when started.
    param($State)
    if (-not $State.PSObject.Properties['LedgerJob']) { $State | Add-Member -NotePropertyName 'LedgerJob' -NotePropertyValue $null }
    $acc = $State.AccountJob
    if (-not $acc -or -not $acc.Handle.IsCompleted -or -not $acc.Box['ledgerDue'] -or $acc.Box['ledgerStarted']) { return $false }
    if (Test-PantheonLedgerJobRunning -State $State) { return $false }
    if ($State.PSObject.Properties['EeJob'] -and $State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
    if (Test-PantheonEeKindsJobRunning -State $State) { return $false }
    if ($State.LedgerJob) { try { $State.LedgerJob.Shell.Dispose() } catch { }; $State.LedgerJob = $null }
    $acc.Box['ledgerStarted'] = $true
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null })
    $shell = [powershell]::Create()
    $shell.Runspace = Get-PantheonEeReader -State $State
    $job = {
        param($ModulePath, $Settings, $Box, $Stamp)
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
        try {
            if ($global:PantheonEeReaderStamp -cne $Stamp -or -not (Get-Command 'Update-PantheonMissionLedger' -ErrorAction SilentlyContinue)) {
                $global:PantheonEeReaderStamp = $null
                Import-Module $ModulePath -Force
                $global:PantheonEeReaderStamp = $Stamp
            }
            $ee = Get-Module Pantheon.EeLog
            $Box.digestsAtStart = $(if ($ee) { & $ee { $script:EeSessionDigests.Count } } else { 0 })
            $Box.result = Update-PantheonMissionLedger -Settings $Settings
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.ledgerProblem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
    $State.LedgerJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; Runspace = $shell.Runspace }
    return $true
}

function Stop-PantheonEeReaderAtStop {
    # The helper's stop for what runs in the readings' runspace: the ledger's working-out and a reading still running
    # are told to stop and given 3 s each; one that does not end then (a hung one) is left behind rather than holding
    # the stop, which Stop() would. The runspace is closed when nothing runs in it any more.
    param($State)
    $busy = $false
    if ($State.PSObject.Properties['LedgerJob'] -and $State.LedgerJob) {
        try {
            if (-not $State.LedgerJob.Handle.IsCompleted) { [void]$State.LedgerJob.Shell.BeginStop($null, $null); [void]$State.LedgerJob.Handle.AsyncWaitHandle.WaitOne(3000) }
            if ($State.LedgerJob.Handle.IsCompleted) { $State.LedgerJob.Shell.Dispose() } else { $busy = $true }
        } catch { }
    }
    # (2026-12-18, wave C [68]) A reading still running is told to stop and given 3 s; one that does not end then
    # (a hung one) is left behind rather than holding the helper's stop, which Stop() would.
    if ($State.PSObject.Properties['EeJob'] -and $State.EeJob) {
        try {
            if (-not $State.EeJob.Handle.IsCompleted) { [void]$State.EeJob.Shell.BeginStop($null, $null); [void]$State.EeJob.Handle.AsyncWaitHandle.WaitOne(3000) }
            if ($State.EeJob.Handle.IsCompleted) { $State.EeJob.Shell.Dispose() } else { $busy = $true }
        } catch { }
    }
    if (-not $busy -and $State.PSObject.Properties['EeRunspace'] -and $State.EeRunspace) { try { $State.EeRunspace.Dispose() } catch { }; $State.EeRunspace = $null }
}

function Get-PantheonModuleFilesStamp {
    # (2026-12-18, wave C [67]) The helper's module files by name, size and time of writing: the same text, the same
    # code. The kept EE.log reader imports its module again when this changes, as every reading did before.
    $sb = New-Object System.Text.StringBuilder
    foreach ($f in @((New-Object IO.DirectoryInfo $PSScriptRoot).GetFiles('*.psm1') | Sort-Object Name)) { [void]$sb.Append("$($f.Name):$($f.Length):$($f.LastWriteTimeUtc.Ticks)|") }
    return $sb.ToString()
}

function Get-PantheonEeReader {
    # (2026-12-18, wave C [67]) The runspace the EE.log readings run in, made once and kept while it is open. Until
    # that day each reading made a shell and runspace of its own (PowerShell's whole default set of commands, types
    # and formats loaded again) and imported Pantheon.EeLog.psm1 and the modules it uses into it, every time the log
    # changed (measured on a made-up 13 MB log: about 80 MB made and thrown away a reading, besides the reading's own). A
    # runspace that is not open any more (a reading stopped, say) is let go and a new one made.
    param($State)
    if (-not $State.PSObject.Properties['EeRunspace']) { $State | Add-Member -NotePropertyName 'EeRunspace' -NotePropertyValue $null }
    $rs = $State.EeRunspace
    if ($rs -and $rs.RunspaceStateInfo.State -eq [System.Management.Automation.Runspaces.RunspaceState]::Opened) { return $rs }
    if ($rs) { try { $rs.Dispose() } catch { } }
    $rs = [runspacefactory]::CreateRunspace()
    $rs.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $rs.Open()
    $State.EeRunspace = $rs
    return $rs
}

function Start-PantheonEeJob {
    # Reads EE.log in a background runspace (a long log takes seconds to parse). One read at a time.
    # (2026-12-18, wave C [67]) In the kept runspace (Get-PantheonEeReader); the module is imported there once, and
    # again only when a module file changed (Get-PantheonModuleFilesStamp), so a change to the code still counts
    # from the next reading on, with no restart.
    param($State)
    if ($State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
    if ((Test-PantheonEeKindsJobRunning -State $State)) { return $false }   # (0.1.89) a count of the line kinds runs in the same runspace
    if ((Test-PantheonLedgerJobRunning -State $State)) { return $false }   # (after 0.1.89) so does the ledger after an import
    if ($State.EeJob) { try { $State.EeJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null })
    $shell = [powershell]::Create()
    $shell.Runspace = Get-PantheonEeReader -State $State
    $job = {
        param($ModulePath, $Settings, $Box, $Stamp)
        # (0.1.89, the helper's memory) below normal: after a while quiet the log is read whole again (Clear-PantheonEeIdleMemory)
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
        try {
            if ($global:PantheonEeReaderStamp -cne $Stamp -or -not (Get-Command 'Update-PantheonEeLogRead' -ErrorAction SilentlyContinue)) {
                $global:PantheonEeReaderStamp = $null
                Import-Module $ModulePath -Force
                $global:PantheonEeReaderStamp = $Stamp
            }
            $Box.result = Update-PantheonEeLogRead -Settings $Settings
            $Box.state = $(if ($Box.result.ok) { 'done' } else { 'refused' })
        } catch { $Box.state = 'failed'; $Box.result = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()   # (2026-12-15) what the reading took sets how long the next one waits
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
    $State.EeJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Sync-PantheonLiveClues {
    # (2026-12-14) The Fornax clues found are kept per account (<data>\accounts\<account>\fornax-clues.json), the
    # account found from the account list: read once, with what this log has added, and written when one is new.
    param($State)
    $lv = $State.Live
    if (-not $lv -or -not $lv.self) { return }
    try {
        if (-not $lv.Contains('clueFile')) {
            $lv['clueFile'] = $null
            # (2026-12-19, data convergence step 2b) The account the logged-in name belongs to, by the rule EE.log's
            # sessions are kept with (Resolve-PantheonEeAccountKey: DE's display name, a name learned for an account, the
            # only account). Before, the account list's label was compared with the name. None told: no clue file yet.
            $clueKey = Resolve-PantheonEeAccountKey -Settings $State.Settings -DisplayName ([string]$lv.self)
            Set-PantheonPlayAccountKey -Key $clueKey   # (step 2c) the stores play fills go to this account
            if ($clueKey -match '^[0-9a-f]{64}$') {
                $dir = Join-Path (Get-PantheonAccountsRoot -Settings $State.Settings) $clueKey
                if (Test-Path -LiteralPath $dir -PathType Container) { $lv['clueFile'] = Join-Path $dir 'fornax-clues.json' }
            }
        }
        if (-not $lv.clueFile) { return }
        if (-not $lv.cluesLoaded) {
            $lv.cluesLoaded = $true
            $j = Read-PantheonJsonFile -Path $lv.clueFile
            if ($j -and $null -ne $j.PSObject.Properties['found']) {
                $f = @{}; foreach ($p in $j.found.PSObject.Properties) { $f[$p.Name] = @($p.Value) }
                $had = @($lv.clues.Keys | ForEach-Object { @($lv.clues[$_]) }).Count
                [void](Merge-PantheonLiveClues -Live $lv -Found $f)
                $now = @($lv.clues.Keys | ForEach-Object { @($lv.clues[$_]) }).Count
                $lv.cluesDirty = $now -gt (@($f.Keys | ForEach-Object { @($f[$_]) }).Count)
            } else { $lv.cluesDirty = $lv.clues.Count -gt 0 }
        }
        if ($lv.cluesDirty) {
            $lv.cluesDirty = $false
            $o = [ordered]@{}; foreach ($k in ($lv.clues.Keys | Sort-Object)) { $o[$k] = @($lv.clues[$k] | Sort-Object { [int]$_ } | ForEach-Object { [int]$_ }) }
            Write-PantheonJsonFile -Path $lv.clueFile -Json (([ordered]@{ found = $o; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }) | ConvertTo-Json -Depth 4)
        }
    } catch { Write-Host "Fornax clues: $($_.Exception.Message)" }
}

function Add-PantheonPerf {
    # (2026-12-15, the owner: "more resilient to freezing") How long the helper's own steps take, to see what holds the
    # live companion up (they run one after the other on one thread: a slow step stops the overlay's news). State.Perf:
    # per step its count, total and longest (ms) and how often it took SlowMs or more, and the last 60 such; shown by
    # /api/perf. Watch: a running stopwatch, read and started again (so the next step is timed from here); or Ms.
    # (2026-12-19, the pauses) Each step also counts the full collections of memory (generation 2) that came while it
    # ran (since the step timed before it); a slow one notes them, and -Extra's fields (a request's wait).
    param($State, [string]$Name, $Watch = $null, [int]$Ms = -1, [int]$SlowMs = 400, $Extra = $null)
    if (-not $State -or -not $State.PSObject.Properties['Perf']) { return }
    if ($Watch) { $Ms = [int]$Watch.ElapsedMilliseconds; $Watch.Restart() }
    if ($Ms -lt 0) { return }
    $p = $State.Perf
    if (-not $p) { $p = @{ since = (Get-PantheonNowMs); steps = @{}; slow = (New-Object System.Collections.ArrayList); gen2 = [GC]::CollectionCount(2) }; $State.Perf = $p }
    $g2 = [GC]::CollectionCount(2); $full = $g2 - [int]$p.gen2; $p.gen2 = $g2
    # and the memory made (all threads; AppDomain monitoring, on once the pause clock runs), in MB
    $made = 0.0
    if ([AppDomain]::MonitoringIsEnabled) { $all = [AppDomain]::CurrentDomain.MonitoringTotalAllocatedMemorySize; if ($p.ContainsKey('alloc')) { $made = ($all - [long]$p.alloc) / 1MB }; $p.alloc = $all }
    if (-not $p.steps.ContainsKey($Name)) {
        if ($p.steps.Count -ge 200) { $Name = 'other' }
        if (-not $p.steps.ContainsKey($Name)) { $p.steps[$Name] = @{ n = 0; total = [long]0; max = 0; maxAt = [long]0; slow = 0; gen2 = 0; madeMb = 0.0 } }
    }
    $s = $p.steps[$Name]
    $s.n++; $s.total += $Ms; $s.gen2 += $full; $s.madeMb += $made
    # (2026-12-19, the look waits) the last steps, each with when it ended: what a request that waited waited behind
    if (-not $p.ContainsKey('last')) { $p.last = New-Object System.Collections.Generic.Queue[object] }
    if ($Ms -gt 0) { $p.last.Enqueue(@{ step = $Name; ms = $Ms; at = (Get-PantheonNowMs) }); while ($p.last.Count -gt 24) { [void]$p.last.Dequeue() } }
    if ($Ms -gt $s.max) { $s.max = $Ms; $s.maxAt = (Get-PantheonNowMs) }
    if ($Ms -ge $SlowMs) {
        $s.slow++
        $e = @{ at = (Get-PantheonNowMs); step = $Name; ms = $Ms; gen2 = $full }
        if ($Extra) { foreach ($k in @($Extra.Keys)) { $e[$k] = $Extra[$k] } }
        [void]$p.slow.Add($e); while ($p.slow.Count -gt 60) { $p.slow.RemoveAt(0) }
    }
}

function Update-PantheonLiveWatch {
    # Plan 46 C1: follows EE.log every half second while EE.log reading is on (Pantheon.Live.psm1).
    param($State)
    if ((Get-PantheonUserSettings -Settings $State.Settings).eelog -ne 'on') { $State.Live = $null; return }
    $now = [Environment]::TickCount
    if ($State.Live -and [math]::Abs($now - $State.Live.checkedAt) -lt 450) { return }
    # (2026-12-14, the owner: "more resilient to freezing") The overlay's sign that the helper is alive: a ring not
    # refreshed while this is fresh was dropped on purpose; while this is old the helper is busy and the ring stays.
    if ($State.Overlay) {
        $State.Overlay.Box.Beat = [DateTime]::UtcNow
        # (2026-12-15) What the overlay's own thread could not do is told here (each different error once), and kept
        # for /api/perf.
        foreach ($oe in (Read-PantheonOverlayErrors -Overlay $State.Overlay)) {
            Write-Host "Overlay: $oe"
            if ($State.PSObject.Properties['OverlayFaults']) {
                if (-not $State.OverlayFaults) { $State.OverlayFaults = New-Object System.Collections.ArrayList }
                if ($State.OverlayFaults.Count -lt 50) { [void]$State.OverlayFaults.Add(@{ at = (Get-PantheonNowMs); text = [string]$oe }) }
            }
        }
    }
    # (2026-12-15) How long since the last look (about half a second when nothing holds the helper up): /api/perf.
    if ($State.Live -and $State.Live.checkedAt) { Add-PantheonPerf -State $State -Name 'live: gap since the last look' -Ms ([int][math]::Min(600000.0, [math]::Abs([double]$now - [double]$State.Live.checkedAt))) -SlowMs 1500 }
    if (-not $State.Live) {
        $State.Live = New-PantheonLiveState -Path (Get-PantheonEeLogPath)
        # (2026-12-13) The squad's Warframes are named from the game data: each Warframe's folder ("/Lotus/Powersuits/
        # DemonFrame/...") to its base name (the entry that is not a Prime or a variant: the shortest name).
        try {
            $cur = Get-PantheonCurrentData -Settings $State.Settings
            $wf = $(if ($cur) { Join-Path (Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') $cur.build) 'raw') 'ExportWarframes.json' } else { $null })
            if ($wf -and (Test-Path -LiteralPath $wf)) {
                $names = @{}
                foreach ($w in @((Get-Content -LiteralPath $wf -Raw -Encoding UTF8 | ConvertFrom-Json).ExportWarframes)) {
                    $fm = [regex]::Match([string]$w.uniqueName, '^/Lotus/Powersuits/(?<k>[A-Za-z]+)/[A-Za-z]+$')
                    if (-not $fm.Success -or -not $w.name) { continue }
                    $k = $fm.Groups['k'].Value; $n = ([string]$w.name).Trim()
                    if (-not $names.ContainsKey($k) -or $n.Length -lt $names[$k].Length) { $names[$k] = $n }
                }
                Set-PantheonLiveFrameNames -Names $names
            }
        } catch { Write-Host "Warframe names: $($_.Exception.Message)" }
        # (2026-12-16) Weapon names from the game data, for the Arbitration's and the Archon Hunt's bonus gear.
        $wnames = $null
        try {
            $wp = $(if ($cur) { Join-Path (Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') $cur.build) 'raw') 'ExportWeapons.json' } else { $null })
            if ($wp -and (Test-Path -LiteralPath $wp)) {
                $wnames = @{}
                foreach ($w in @((Get-Content -LiteralPath $wp -Raw -Encoding UTF8 | ConvertFrom-Json).ExportWeapons)) { if ($w.uniqueName -and $w.name) { $wnames[[string]$w.uniqueName] = ([string]$w.name).Trim() } }
                # (2026-12-16) With the Warframes by their whole path ("/Lotus/Powersuits/Cowgirl/MesaPrime" = "Mesa
                # Prime"), for the Duviri Cave's picks.
                if ($wf -and (Test-Path -LiteralPath $wf)) { foreach ($w in @((Get-Content -LiteralPath $wf -Raw -Encoding UTF8 | ConvertFrom-Json).ExportWarframes)) { if ($w.uniqueName -and $w.name) { $wnames[[string]$w.uniqueName] = ([string]$w.name).Trim() } } }
                Set-PantheonLiveWeaponNames -Names $wnames
            }
        } catch { Write-Host "Weapon names: $($_.Exception.Message)" }
        # (2026-12-15) Node names from the game data, for a mission joined as a client (no "Mission name" line).
        try {
            $rg = $(if ($cur) { Join-Path (Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') $cur.build) 'raw') 'ExportRegions.json' } else { $null })
            if ($rg -and (Test-Path -LiteralPath $rg)) {
                $nodes = @{}
                foreach ($r in @((Get-Content -LiteralPath $rg -Raw -Encoding UTF8 | ConvertFrom-Json).ExportRegions)) {
                    $nn = ConvertTo-PantheonLiveNodeName -Name ([string]$r.name) -System ([string]$r.systemName)
                    if ($r.uniqueName -and $nn) { $nodes[[string]$r.uniqueName] = $nn }
                }
                Set-PantheonLiveNodeNames -Names $nodes
            }
        } catch { Write-Host "Node names: $($_.Exception.Message)" }
        # (2026-12-12, the owner's ask) The EE.log watcher, in dev builds only: it takes every line the live reader reads.
        # (2026-12-16, review) A Duviri recorder from before is let go of (its saves finished, its thread closed).
        if ($State.LogWatch -and $State.LogWatch['duviri'] -and (Get-Command Stop-PantheonDuviriRecorder -ErrorAction SilentlyContinue)) { try { Stop-PantheonDuviriRecorder -Rec $State.LogWatch['duviri'] } catch { } }
        $State.LogWatch = $null
        if (Test-PantheonDevBuild -Settings $State.Settings) {
            $State.Live.watchBuffer = New-PantheonLogWatchQueue   # (2026-12-18, helper memory) kept as UTF-8 until sorted
            try { $State.LogWatch = New-PantheonLogWatchState -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch') -CatalogPath (Join-Path $PSScriptRoot 'logwatch-catalog.json') }
            catch { Write-Host "Log watcher: $($_.Exception.Message)"; $State.Live.watchBuffer = $null }
            # (2026-12-16, asked: "the dev build needs a duviri roll recorder") The Duviri Cave roll recorder, from
            # tools\ (never packed for players): it reads the lines the watcher takes, and each new roll is in the feed.
            $dvModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.DuviriRolls.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $dvModule)) {
                try {
                    Import-Module $dvModule -Force -DisableNameChecking
                    $dvRec = New-PantheonDuviriRecorder -Root (Join-Path (Join-Path $State.Settings.DataRoot 'dev-logwatch') 'duviri') -AccountsRoot (Get-PantheonAccountsRoot -Settings $State.Settings)
                    if ($wnames) { Set-PantheonDuviriNames -Rec $dvRec -Names $wnames }
                    $State.LogWatch['duviri'] = $dvRec
                    # Called by the watcher with each batch of lines; it runs here, where the recorder's commands are.
                    $State.LogWatch['onLines'] = {
                        param($Rec, [string[]]$Lines, $Live)
                        Complete-PantheonDuviriRollSaves -Rec $Rec
                        # (2026-12-16) The account's own Duviri seed, each time the account copy changes.
                        $seedNote = $(try { Update-PantheonDuviriAccountSeed -Rec $Rec } catch { $null })
                        $rolled = @(Add-PantheonDuviriRollLines -Rec $Rec -Lines $Lines -StartMs ([long]$Live.logStartMs) | ForEach-Object { 'Duviri Cave rolled, ' + (Format-PantheonDuviriRoll -Roll $_) })
                        # (2026-12-16, asked: "Yes, record them") The decree screens: when each opens, pictures asked for.
                        $decreeNotes = @(Add-PantheonDuviriDecreeLines -Rec $Rec -Lines $Lines -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()))
                        return @($rolled + @($seedNote | Where-Object { $_ }) + $decreeNotes)
                    }
                    # (2026-12-16, asked) A decree screen's pictures, when one is due (Update-PantheonDuviriDecreeShots).
                    $State.LogWatch['decreeShot'] = {
                        param($Rec, [long]$NowMs)
                        $notes = @(Complete-PantheonDuviriDecreeReads -Rec $Rec)
                        $shot = Get-PantheonDuviriDecreeShotDue -Rec $Rec -NowMs $NowMs
                        if ($shot) {
                            $win = $(if (Import-PantheonLiveVision) { [Pantheon.Vision]::WarframeInFront() } else { [IntPtr]::Zero })
                            $bmp = $(if ($win -ne [IntPtr]::Zero) { [Pantheon.Vision]::CaptureWindow($win) } else { $null })
                            if ($bmp) { Start-PantheonDuviriDecreeRead -Rec $Rec -Shot $shot -Bitmap $bmp } else { Skip-PantheonDuviriDecreeShot -Rec $Rec -Shot $shot -NowMs $NowMs }
                        }
                        return $notes
                    }
                } catch { Write-Host "Duviri roll recorder: $($_.Exception.Message)" }
            }
        }
    }
    $State.Live.checkedAt = $now
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    [void](Update-PantheonLiveFile -Live $State.Live)
    try { Save-PantheonDuviriSeen -State $State } catch { Write-Host "Duviri seen: $($_.Exception.Message)" }
    Add-PantheonPerf -State $State -Name 'live: reading the log' -Watch $sw
    Sync-PantheonLiveClues -State $State
    Add-PantheonPerf -State $State -Name 'live: clues' -Watch $sw
    if ($State.LogWatch) {
        # (2026-12-13) Each game launch's EE.log is mirrored before Warframe's next start writes over it.
        try { Update-PantheonLogWatchArchive -Watch $State.LogWatch -LogPath $State.Live.path -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) } catch { Write-Host "Log mirror: $($_.Exception.Message)" }
        Add-PantheonPerf -State $State -Name 'live: the log mirror' -Watch $sw
        try { Update-PantheonLogWatch -Watch $State.LogWatch -Live $State.Live -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) }
        catch { Write-Host "Log watcher: $($_.Exception.Message)$(if ($env:PANTHEON_DEBUG) { " | " + (($_.ScriptStackTrace -split "`n" | Select-Object -First 3) -join " < ") })" }
    }
    Add-PantheonPerf -State $State -Name 'live: the log watcher' -Watch $sw
    # The next boss and Black Rain: a warning once their window opens (only once the log is read up to now).
    Update-PantheonLiveForecast -Live $State.Live -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    Add-PantheonPerf -State $State -Name 'live: the forecast' -Watch $sw
    Update-PantheonOverlay -State $State
    Add-PantheonPerf -State $State -Name 'live: the toasts' -Watch $sw
    Update-PantheonBossGauge -State $State
    Add-PantheonPerf -State $State -Name 'live: the boss and Black Rain rings' -Watch $sw
    Update-PantheonSiphonRings -State $State
    Add-PantheonPerf -State $State -Name 'live: the siphon rings and the time left' -Watch $sw
    Update-PantheonJoker -State $State
    Add-PantheonPerf -State $State -Name 'live: the Joker look' -Watch $sw
    Update-PantheonBoosterColumn -State $State
    Add-PantheonPerf -State $State -Name 'live: the booster column' -Watch $sw
    Update-PantheonKillRate -State $State
    Add-PantheonPerf -State $State -Name 'live: the kill rate' -Watch $sw
    Update-PantheonTrail -State $State
    Add-PantheonPerf -State $State -Name 'live: the movement trail' -Watch $sw
    Update-PantheonDuviriDecreeShots -State $State
    Add-PantheonPerf -State $State -Name 'live: the Duviri decree pictures' -Watch $sw
    Update-PantheonRelicScreen -State $State
    Add-PantheonPerf -State $State -Name 'live: the relic reward screen' -Watch $sw
    # (s59) The boss bar: only while the log says a boss is coming, alive or just killed, only with Warframe in
    # front, never with screen reading off. The frame is read in memory and thrown away at once.
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $boss = Test-PantheonLiveBossWindow -Live $State.Live -NowMs $nowMs
    # (s59) The objective panel: every 2 seconds in a mode whose panel numbers are read; every second while Kuva
    # siphons run (their health rings follow it).
    $sa = $State.Live.activity
    $siphonsUp = [bool]($sa -and $sa.Contains('siphonBars') -and $sa.siphonBars.Count)
    $panel = (Test-PantheonLivePanelWindow -Live $State.Live) -and (($nowMs - [long]$State.Live.panelLookAt) -ge $(if ($siphonsUp -or ($sa -and $sa.objective -and $sa.objective.mode -eq 'survival')) { 1000 } else { 2000 }))
    # (s59) The squad panel's reactant counts: every 2 seconds in a fissure with others.
    $squad = (Test-PantheonLiveSquadWindow -Live $State.Live) -and (($nowMs - [long]$State.Live.squadLookAt) -ge 2000)
    # (s59) Portau: the table twice a second while a game is on (the log says when), for the advice over the game.
    $portau = $State.Live.portau -and $State.Live.portau.on -and (($nowMs - [long]$State.Live.portauLookAt) -ge 500)
    if (-not $boss -and -not $panel -and -not $squad -and -not $portau) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }   # not in front: no look, and not counted as "no bar"
    $sw.Restart()
    $bmp = [Pantheon.Vision]::CaptureWindow($win)
    Add-PantheonPerf -State $State -Name 'live: taking a picture of the game' -Watch $sw
    if (-not $bmp) { return }
    try {
        if ($boss) {
            $bar = [Pantheon.Vision]::ReadBossBar($bmp)
            Add-PantheonLiveBarSample -Live $State.Live -At $nowMs -Seen ([bool]$bar.Found) -Fill $bar.Fill -Grey ([bool]$bar.Invulnerable) -Shield $bar.Shield
            # (2026-12-14) The bar's last reading and colour, for an Assassination boss's health ring.
            if ($bar.Found -and $bar.Colour -and $bar.Fill -ge 0 -and $sa -and $sa.kind -eq 'mission') { [void](Update-PantheonLiveBossBar -Activity $sa -Fill ([double]$bar.Fill) -Colour ([string]$bar.Colour) -NowMs $nowMs) }
            # (2026-12-14, the owner: the plates ring "isn't counting right": not every mine in the log breaks one) A boss with
            # plates: the intact ones read off its bar.
            if ($sa -and $sa.Contains('assassinBoss') -and $sa['assassinBoss']['plates']) {
                $pl = [Pantheon.Vision]::ReadBossPlates($bmp, [int]$sa['assassinBoss']['plates'])
                if ($pl -ge 0) { $sa['bossPlates'] = @{ left = $pl; at = $nowMs } }
            }
        }
        if ($panel) {
            $State.Live.panelLookAt = $nowMs
            # Pantheon's own boxes over the panel are blanked out first (the capture includes them).
            if ($State.Overlay -and -not $State.Overlay.Box.Ended) {
                $ks = $bmp.Height / 1080.0
                $gx = [System.Drawing.Graphics]::FromImage($bmp)
                try { foreach ($r in (Get-PantheonOverlayRects -Box $State.Overlay.Box)) { $gx.FillRectangle([System.Drawing.Brushes]::Black, [int]($r[0] * $ks), [int]($r[1] * $ks), [int]($r[2] * $ks) + 1, [int]($r[3] * $ks) + 1) } } finally { $gx.Dispose() }
            }
            $tokens = Read-PantheonLivePanel -Bitmap $bmp -Tall:$siphonsUp
            if ($null -ne $tokens) { Add-PantheonLivePanelSample -Live $State.Live -At $nowMs -Tokens $tokens }
        }
        if ($portau) {
            $State.Live.portauLookAt = $nowMs
            Update-PantheonPortauAdvice -State $State -Bitmap $bmp -NowMs $nowMs -Window $win
        }
        if ($squad) {
            $State.Live.squadLookAt = $nowMs
            $rows = Read-PantheonLiveSquad -Bitmap $bmp
            # Own reactant from the ring around the panel's drop icon, where its place is known (Interception).
            $ring = $(if ($State.Live.activity.objective.mode -eq 'interception') { [Pantheon.Vision]::ReactantRing($bmp, 70.5, 166) } else { -1 })
            if ($null -ne $rows) { Add-PantheonLiveSquadSample -Live $State.Live -At $nowMs -Rows $rows -Own $ring }
        }
    } finally { $bmp.Dispose(); Add-PantheonPerf -State $State -Name 'live: reading the picture' -Watch $sw }
}

function Read-PantheonPortau {
    # (s59) The Portau table in one frame (board and both hands), or $null when the taught card shapes cannot be loaded.
    param([System.Drawing.Bitmap]$Bitmap)
    if ([Pantheon.Portau]::GlyphCount -eq 0) {
        if ($script:PortauGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'portau-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Portau]::SetGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [string[]]@($j.glyphs.kind))
        } catch { $script:PortauGlyphsFailed = $true; return $null }
    }
    return [Pantheon.Portau]::Read($Bitmap)
}

function Update-PantheonPortauAdvice {
    # (s59) Reads the Portau table, and when the same reading comes twice in a row (a card in motion reads wrong), works
    # out the advice for the turn (app/js/engine/portau.js) and shows it over the game. The screen gives the board, the
    # hands, the first card (which the log does not name) and whose turn it is; the log gives who started and which
    # card went where. The game writes its log in bursts, up to a turn or two behind the table (the owner's game of
    # 2026-12-11), so the turn is counted from the screen: one card placed on the board, or one Joker there taken
    # back, ends a turn. A card in the hand that was not there when the player's turn began was drawn this turn by a
    # trade, and cannot be traded again this turn.
    param($State, [System.Drawing.Bitmap]$Bitmap, [long]$NowMs, [IntPtr]$Window)
    $g = $State.Live.portau
    $r = Read-PantheonPortau -Bitmap $Bitmap
    if ($null -eq $r) { return }
    $mine = @($r.Mine | ForEach-Object { $_.Rank }); $theirs = @($r.Theirs | ForEach-Object { $_.Rank })
    # No table for two minutes: the game was left without the log saying so (and no new place loaded to tell it).
    if ($mine.Count) { $g.tableAt = $NowMs } elseif ($NowMs - [Math]::Max([long]$g.tableAt, [long]$g.startedAt) -gt 120000) { $g.on = $false; $g.endedAt = $NowMs; $g.outcome = 'left'; return }
    # (2026-12-20, the coach review) The board is steady when it reads the same twice running; each hand settles by its
    # own vote below. One steadiness for all three (board, own hand, the other side's) stopped everything at the casino's
    # own table: the other side's hand read differently every frame, so the own hand was never stored (a whole game of
    # "Reading the table..." until the turn clock ran out, or a hand two turns old kept for 35 seconds).
    $key = $r.Board -join ','
    $steady = $key -eq $g.lastKey
    $g.lastKey = $key
    if (-not $g.ContainsKey('slots')) { $g.slots = @(0..12 | ForEach-Object { @{ state = ''; joker = 0; real = 0; new = $false; taken = $false; jokerAt = [long]0 } }); $g.placed = 0 }
    if (-not $g.ContainsKey('mineReads')) {
        $g.mineReads = New-Object System.Collections.ArrayList; $g.theirReads = New-Object System.Collections.ArrayList
        $g.mineSureAt = [long]0; $g.boardAt = [long]0; $g.handHist = New-Object System.Collections.ArrayList; $g.movesLearned = 0; $g.alias = @{}
        $g.mineRaw = $null; $g.placedSeen = 0
    }
    # A hand's vote over its last three reads: the count of cards once two of them agree on it; then at each place the
    # card two of those reads agree on ("?" too: a card seen but not read), else the card settled there before (same
    # count), else "?". $null while the count has not settled (one empty read as a card goes down changes nothing).
    $vote = {
        param([System.Collections.ArrayList]$Reads, [object[]]$Prev)
        $counts = @{}; foreach ($h in $Reads) { $counts[@($h).Count] = [int]$counts[@($h).Count] + 1 }
        $n = -1; foreach ($k in @($counts.Keys)) { if ($counts[$k] -ge 2) { $n = [int]$k } }
        if ($n -lt 0) { return $null }
        $same = New-Object System.Collections.ArrayList   # (a loop: a pipeline would flatten a lone read into its cards)
        foreach ($h in $Reads) { if (@($h).Count -eq $n) { [void]$same.Add($h) } }
        $keep = $null -ne $Prev -and @($Prev).Count -eq $n
        $out = New-Object System.Collections.ArrayList
        for ($i = 0; $i -lt $n; $i++) {
            $tally = @{}; foreach ($h in $same) { $c = [string]@($h)[$i]; $tally[$c] = [int]$tally[$c] + 1 }
            $win = $null; foreach ($c in @($tally.Keys)) { if ($tally[$c] -ge 2) { $win = $c } }
            if ($null -ne $win) { [void]$out.Add($win) } elseif ($keep) { [void]$out.Add([string]@($Prev)[$i]) } else { [void]$out.Add('?') }
        }
        return @{ hand = @($out) }
    }
    [void]$g.mineReads.Add(@($mine)); while ($g.mineReads.Count -gt 3) { $g.mineReads.RemoveAt(0) }
    [void]$g.theirReads.Add(@($theirs)); while ($g.theirReads.Count -gt 3) { $g.theirReads.RemoveAt(0) }
    $mineVote = & $vote $g.mineReads $g.mineRaw
    $theirVote = & $vote $g.theirReads $g.theirs
    if ($null -ne $theirVote) { $g.theirs = $theirVote.hand }
    if ($null -ne $mineVote) {
        if ((@($mineVote.hand) -join ',') -ne (@($g.mineRaw) -join ',')) { [void]$g.handHist.Add(@{ at = $NowMs; mine = @($mineVote.hand) }); while ($g.handHist.Count -gt 40) { $g.handHist.RemoveAt(0) } }
        # (A place with no majority keeps its card and does not hold the hand back: a card that never read the same twice
        # would have kept "Reading your hand..." up for the whole turn.)
        $g.mineRaw = $mineVote.hand; $g.seenAt = $NowMs; $g.mineSureAt = $NowMs
    }
    # (2026-12-20, fix 7 of the coach review) The log is late but right about the cards played: each of this side's
    # placements is set against the hand settled before it and the next hand settled (the card that left). A card the
    # reader read as X but the log names C (a Joker read as a J) teaches "X is C" for the rest of the game; each placement
    # read right teaches "X is X". The settled hand shows C for X while "X is C" was seen more often. (The hand before:
    # the last one settled a second before the log's time of the play, as the screen can see the play a little first.)
    while ([int]$g.movesLearned -lt @($g.moves).Count) {
        $mv = @($g.moves)[[int]$g.movesLearned]
        if ($mv.who -ne 'me') { $g.movesLearned++; continue }
        $bi = -1; for ($i = 0; $i -lt $g.handHist.Count; $i++) { if ([long]$g.handHist[$i].at -le [long]$mv.at - 1000) { $bi = $i } }
        if ($bi -ge 0 -and $bi + 1 -ge $g.handHist.Count -and $NowMs -lt [long]$mv.at + 20000) { break }   # the hand after has not settled yet
        $g.movesLearned++
        if ($bi -lt 0 -or $bi + 1 -ge $g.handHist.Count) { continue }
        $before = $g.handHist[$bi]; $after = $g.handHist[$bi + 1]
        $left = [System.Collections.ArrayList]@($before.mine)
        foreach ($c in $after.mine) { $i = $left.IndexOf($c); if ($i -ge 0) { $left.RemoveAt($i) } }
        if ($left.Count -ne 1 -or $left[0] -eq '?') { continue }
        $x = [string]$left[0]
        if (-not $g.alias.ContainsKey($x)) { $g.alias[$x] = @{} }
        $g.alias[$x][[string]$mv.card] = [int]$g.alias[$x][[string]$mv.card] + 1
    }
    $g.mine = @($g.mineRaw | ForEach-Object {
        $c = [string]$_; $to = $c
        if ($g.alias.ContainsKey($c)) { foreach ($t in @($g.alias[$c].Keys)) { if ([int]$g.alias[$c][$t] -gt [int]$g.alias[$c][$to]) { $to = $t } } }
        $to })
    if ($steady) {
        if ($g.start -lt 0) {
            # The first card: the one filled slot no placement in the log accounts for.
            $placed = @($g.moves | ForEach-Object { $_.slot })
            $extra = @(0..12 | Where-Object { $r.Board[$_] -ne '' -and $placed -notcontains $_ })
            if ($extra.Count -eq 1) { $g.start = $extra[0] }
        }
        # Placements seen on the board. A slot only moves on: empty, then a card or a Joker; a Joker, then a card (taken
        # back). A Joker or a take-back counts once it has been read three times running.
        $filled = 0
        for ($i = 0; $i -lt 13; $i++) {
            $sl = $g.slots[$i]; $now = $r.Board[$i]
            if ($now -eq 'joker') { if (-not $sl.joker) { $sl.jokerAt = $NowMs }; $sl.joker++; $sl.real = 0 } elseif ($now -eq 'card') { $sl.real++; $sl.joker = 0 } else { $sl.joker = 0; $sl.real = 0 }
            if ($sl.state -eq '' -and $now -ne '') { $sl.state = 'card'; $sl.new = $true }
            # A card just placed glows, and for a moment its face reads as a Joker's: the reads must span two seconds.
            if ($sl.state -eq 'card' -and $sl.new -and $sl.joker -ge 3 -and $NowMs - [long]$sl.jokerAt -ge 2000) { $sl.state = 'joker' }
            if ($sl.state -eq 'card' -and $sl.real -ge 3) { $sl.new = $false }
            if ($sl.state -eq 'joker' -and $sl.real -ge 3) { $sl.state = 'card'; $sl.new = $false; $sl.taken = $true; $g.placed++ }
            if ($sl.state -ne '') { $filled++ }
        }
        # A card down since the own hand was last read in full: the hand on record is from before it (fix 6 below).
        # (The first card, there when the game starts, is not one.)
        if (([int]$g.screenFilled -gt 0 -and $filled -gt [int]$g.screenFilled) -or [int]$g.placed -gt [int]$g.placedSeen) { $g.boardAt = $NowMs }
        $g.screenFilled = $filled; $g.placedSeen = [int]$g.placed
    }
    $st = Get-PantheonPortauState -Game $g
    # A card going down: the frame shows a slot filled that neither a steady reading nor the log knows yet. The turn and
    # the hands are from steady readings, which wait for the draw that follows to finish, so for a few seconds they are
    # from before the play: the advice then was for a turn already over ('trade the J' with the J just played, the
    # owner's game of 2026-12-11). Wait for the table instead, at most 6 seconds (a reading that never steadies).
    $landing = @(0..12 | Where-Object { $r.Board[$_] -and -not $g.slots[$_].state -and -not $st.board[$_] }).Count -gt 0
    if ($landing) { if (-not $g.landingAt) { $g.landingAt = $NowMs } } else { $g.landingAt = 0 }
    if ($landing -and $NowMs - [long]$g.landingAt -lt 6000) {
        $score = $(if ($g.panelScore) { $g.panelScore } else { '' })
        Show-PantheonPortauPanel -State $State -Lines @("Portau  $score", 'A card is going down: waiting for the table...') -Window $Window
        return
    }
    # Whose turn: who started (the log names it at once, with the game's settings), then one turn per placement seen
    # and one per 'Trade all & end turn' (the log's DISCARD_CARD).
    $turns = [Math]::Max(0, [int]$g.screenFilled - 1) + [int]$g.placed + [int]$g.passes
    $turns = [Math]::Max($turns, @($g.moves).Count + [int]$g.passes)
    $myTurn = $(if ($g.first -eq 'me') { $turns % 2 -eq 0 } else { $turns % 2 -eq 1 })
    if ($null -ne $mineVote) {
        if ($myTurn -and -not $g.wasMyTurn) { $g.turnHand = @($g.mine) }
        $g.wasMyTurn = $myTurn
    }
    $locked = @()
    # Only after a trade this turn (the log counts them): a card misread when the turn began looked new later and was
    # called locked (a Tenno game of 2026-12-11: the J drawn after the last play, which the game then let be traded).
    if ($myTurn -and $g.turnHand -and [int]$g.turnTrades -gt 0) {
        $was = [System.Collections.ArrayList]@($g.turnHand)
        foreach ($c in $g.mine) { $i = $was.IndexOf($c); if ($i -ge 0) { $was.RemoveAt($i) } elseif ($c -ne '?') { $locked += $c } }
    }
    $board = @(0..12 | ForEach-Object {
        $sl = $g.slots[$_]
        # The log's Joker wins unless the screen saw it taken back: a Joker just placed can read as a card while it glows
        # (game 15 of 2026-12-11: a Joker on 9 shown as a 9, so the advice missed taking it back before the 9 opposite).
        if ($st.board[$_] -eq 'joker' -and -not $sl.taken) { 'joker' }
        elseif ($st.board[$_] -and $sl.state -ne 'card') { $st.board[$_] } elseif ($sl.state) { $sl.state } elseif ($r.Board[$_]) { $r.Board[$_] } else { $null } })
    $g.screenBoard = $board; $g.screenTurn = $myTurn
    $req = [ordered]@{ board = $board; mine = @($g.mine); theirs = @($g.theirs); myTurn = $myTurn; locked = $locked }
    # The scores, for the trades (the game refuses one at 0 points): from the log once it has caught up, and 0 for a
    # side that has not played yet.
    if (@($g.moves).Count + [int]$g.passes -ge $turns) { $req.score = [int]$st.me; $req.theirScore = [int]$st.them }
    elseif ($turns -le 1) {
        if ($g.first -eq 'me') { $req.theirScore = 0; if ($turns -eq 0) { $req.score = 0 } } elseif ($g.first) { $req.score = 0 }
    }
    $json = $req | ConvertTo-Json -Compress -Depth 3
    if ($json -ne $g.adviceFor) {
        $g.adviceFor = $json
        try {
            $out = Invoke-PantheonEngine -AppRoot $State.Settings.AppRoot -Files @('portau') -Globals @{ portauState = $json } -Script 'JSON.stringify(PantheonPortau.advise(JSON.parse(portauState)))' -MaxMegabytes 64
            $a = $out | ConvertFrom-Json
            $g.advice = @($a.lines) + @($a.notes | Select-Object -First 1)
        } catch { $g.advice = @(); Write-Host "Portau advice: $($_.Exception.Message)" }
    }
    # The score from the log, once the log has caught up with the table.
    $score = $(if (@($g.moves).Count + [int]$g.passes -ge $turns) { "$($st.me) - $($st.them)" } else { '(score catching up)' })
    $g.panelScore = $score
    $lines = @("Portau  $score") + @($g.advice)
    if (-not @($g.mine).Count) { $lines = @("Portau  $score", 'Reading the table...') }
    # (2026-12-20, fix 6 of the coach review) On this side's turn, once a card has gone down, no advice until the own hand
    # has been read in full since (two reads at least a second after the board settled): the advice from the hand before
    # it was "no card can be placed: trade all & end turn" with two Jokers in hand.
    elseif ($myTurn -and [long]$g.boardAt -gt 0 -and [long]$g.mineSureAt -lt [long]$g.boardAt + 1000) { $lines = @("Portau  $score", 'Reading your hand...') }
    Show-PantheonPortauPanel -State $State -Lines $lines -Window $Window
}
function Show-PantheonPortauPanel {
    # (s59) The advice box over the game (Pantheon.Overlay.psm1), with the same switch as the toasts (liveOverlay).
    param($State, [string[]]$Lines, [IntPtr]$Window)
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($Window)
    $State.Overlay.Box.Panel = $Lines
    $State.Overlay.Box.PanelAt = [DateTime]::UtcNow
}

function Update-PantheonBossGauge {
    # (2026-12-11, the owner's ask) Over the game, while a boss can come (the forecast has a window with its gaps) and
    # the log is read up to now: the chance of a boss in the next 10 seconds (Pantheon.Overlay.psm1 draws it). Refreshed
    # about twice a second; it goes when it stops being refreshed (a boss announced or alive, the mission over, Warframe
    # not in front). The curve is worked out once per last boss.
    param($State)
    # (2026-12-18, the play watch: the boss ring "Boss in the next minute" and the kill box still up in the extraction
    # scene) Once the log says the mission is over the rings and the kill box go at once: the overlay keeps a busy
    # helper's pieces up to 2 minutes, and the end of a mission is when the helper is busiest.
    $ea = $(if ($State.Live) { $State.Live.activity } else { $null })
    if ($State.Overlay -and $State.Overlay.Box -and -not ($ea -and $ea.kind -eq 'mission' -and $ea.state -eq 'playing')) {
        foreach ($k in 'Gauge', 'Rain', 'Kills') { if ($State.Overlay.Box[$k]) { $State.Overlay.Box[$k] = $null; $State.Overlay.Box[$k + 'At'] = $null } }
    }
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    # (2026-12-11, the owner's choice) Not over the Esc menu: the gauge sits where its items are. It comes back when the
    # log says the controls are the player's again (the log is a few seconds late both ways).
    if ($State.Live.escMenuAt) { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    # (2026-12-12, the owner's ask) For the whole of a mission bosses come in: the chance, a boss on its way or up (and
    # for how long), the last one's kill time (Get-PantheonLiveBossRing).
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $f = Get-PantheonLiveForecast -Activity $State.Live.activity
    $c = $null
    if ($f.boss -and $f.boss['gaps']) {
        $cache = $State.GaugeCurve
        $c = Get-PantheonLiveBossChance -Window $f.boss -NowMs $nowMs -Curve $(if ($cache -and $cache.base -eq $f.boss.base) { $cache.curve } else { $null })
        if ($c) { $State.GaugeCurve = @{ base = $f.boss.base; curve = $c.curve } }
    }
    $ring = Get-PantheonLiveBossRing -Activity $State.Live.activity -NowMs $nowMs -Chance $c
    # (2026-12-14, the owner's ask) An Assassination's boss up: its ring in the boss ring's place (health outside, the
    # Thumper's plates inside), "defeated" once beaten.
    $ass = Get-PantheonLiveAssassinRings -Activity $State.Live.activity -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if ($ass) { $ring = $ass }
    # (2026-12-12) Black Rain the same, its ring under the boss one.
    $rc = $null
    if ($f.rain -and $f.rain['gaps']) {
        $rcache = $State.RainCurve
        $rc = Get-PantheonLiveBossChance -Window $f.rain -NowMs $nowMs -Curve $(if ($rcache -and $rcache.base -eq $f.rain.base) { $rcache.curve } else { $null })
        if ($rc) { $State.RainCurve = @{ base = $f.rain.base; curve = $rc.curve } }
    }
    $rring = Get-PantheonLiveRainRing -Activity $State.Live.activity -NowMs $nowMs -Chance $rc
    if (-not $ring -and -not $rring) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    if ($ring) {
        $State.Overlay.Box.Gauge = @{ pct = $ring.pct; title = $ring.title; sub = $ring.sub; note = $ring['note']; colour = $ring['colour']; inner = $ring['inner']; label = $ring['label']; state = $ring['state']; clocks = $ring['clocks']; at = $(if ($c) { $c.at / $c.end } else { 0 }); curve = $(if ($c) { $c.curve } else { @() }) }
        $State.Overlay.Box.GaugeAt = [DateTime]::UtcNow
    }
    # (2026-12-13) In a Racket the game's chip counter is at the left, where the rings go: they move right of it.
    $ga0 = $State.Live.activity
    if ($State.Overlay) { $State.Overlay.Box.GaugeX = $(if ($ga0 -and $ga0.kind -eq 'mission' -and $ga0.objective -and $ga0.objective.mode -eq 'racket') { 300 } else { $null }) }
    if ($rring) { $State.Overlay.Box.Rain = @{ pct = $rring.pct; title = $rring.title; sub = $rring.sub; note = $rring['note']; colour = $rring['colour']; segments = $rring['segments']; label = $rring['label']; clocks = $rring['clocks'] }; $State.Overlay.Box.RainAt = [DateTime]::UtcNow }
}

function Update-PantheonRelicScreen {
    # (2026-12-18, the owner: "by itself for both relic screen and rivens") The relic reward screen: once the log says
    # its rewards came, ONE screenshot of the Warframe window (only with Warframe in front and screen reading on), read
    # in the background (Pantheon.RelicScreen.psm1) and let go; the rewards with their platinum and Ducats and the pick
    # are shown beside the screen (Box.Relic) and kept: in the mission's record and in <data>\relic-reads.jsonl for the
    # Missions table.
    param($State)
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $job = $State.RelicRead
    if ($job -and $job.Handle.IsCompleted) {
        try { [void]$job.Shell.EndInvoke($job.Handle) } catch { $job.Arg.error = $_.Exception.Message }
        try { $job.Shell.Dispose() } catch { }
        $State.RelicRead = $null
        $rec = ConvertTo-PantheonRelicRecord -Arg $job.Arg -Round $job.Round -NowMs $nowMs
        if ($rec.problem) { Write-Host "Relic screen: $($rec.problem)" }
        $a = $(if ($State.Live) { $State.Live.activity } else { $null })
        if ($a -and $a.kind -eq 'mission') {
            if (-not $a.Contains('relicReads')) { $a['relicReads'] = New-Object System.Collections.ArrayList }
            [void]$a['relicReads'].Add($rec)
        }
        if (@($rec.rewards).Count) { try { Add-PantheonRelicReadLine -Settings $State.Settings -Record $rec } catch { Write-Host "Relic screen: $($_.Exception.Message)" } }
        $user = Get-PantheonUserSettings -Settings $State.Settings
        if ($user.liveOverlay -ne 'off' -and $env:PANTHEON_OVERLAY -ne 'off' -and (@($rec.rewards).Count -or $rec.problem)) {
            if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
            if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)" } }
            if ($State.Overlay) {
                $win = $(if (Import-PantheonLiveVision) { [Pantheon.Vision]::WarframeInFront() } else { [IntPtr]::Zero })
                if ($win -ne [IntPtr]::Zero) { $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win) }
                $State.Overlay.Box.Relic = Format-PantheonRelicOverlay -Record $rec -NowMs $nowMs
                $State.Overlay.Box.RelicAt = [DateTime]::UtcNow
            }
        }
    }
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    $due = Test-PantheonRelicShotDue -Activity $a -NowMs $nowMs -CaughtUpAt ([long]$State.Live.caughtUpAt)
    if (-not $due -or $State.RelicRead) { return }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { $a['relicShotFor'] = $due; return }
    if (-not (Import-PantheonLiveVision)) { $a['relicShotFor'] = $due; return }
    # Only the game's own window, and only while it is in front (tried again on the next look while the screen is up).
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    $bmp = [Pantheon.Vision]::CaptureWindow($win)
    if (-not $bmp) { return }
    $a['relicShotFor'] = $due
    $cur = $null; try { $cur = Get-PantheonCurrentData -Settings $State.Settings } catch { $cur = $null }
    $build = $(if ($cur -and $cur.PSObject.Properties['build']) { [string]$cur.build } else { '' })
    $State.RelicRead = Start-PantheonRelicRead -Settings $State.Settings -Bitmap $bmp -Build $build -PricesOn ([string]$user.marketPrices -eq 'on') -Round $due -NowMs $nowMs
}

function Remove-PantheonJokerPictures {
    # (2026-12-18, wave C [71]) A Joker code's pictures (the code shown and the shots taken for it), when it ends or a
    # new vault's code takes its place: handed to the overlay to free (Add-PantheonOverlayRetired), each once.
    param($State, $Joker)
    $seen = New-Object System.Collections.ArrayList
    $all = @($Joker['img']) + @(@($Joker['shots']) | Where-Object { $_ } | ForEach-Object { $_['img'] })
    foreach ($im in $all) {
        if (-not $im -or @($seen | Where-Object { [object]::ReferenceEquals($_, $im) }).Count) { continue }
        [void]$seen.Add($im)
        Add-PantheonOverlayRetired -Overlay $State.Overlay -Image $im
    }
}

function Update-PantheonJoker {
    # (2026-12-13, the owner's ask: "Heimdall needs to be able to listen for this audio cue and start looking for the
    # joker") In a Fornax Spy mission: listen for a vault Joker's chime (Pantheon.Chime, what the PC plays); while it
    # rings, look at the game about once a second for the Joker's reels (Pantheon.Joker) and show the clearest look
    # (the biggest) over the game until the next vault is cracked. Frames are looked at in memory and thrown away.
    param($State)
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    $spy = $a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and [string]$a['missionType'] -eq 'MT_INTEL' -and ([string]$a.node -match '^Tau' -or [string]$a.name -match 'FORNAX')
    # (2026-12-15: "when all three vaults are done the overlay should turn off for sure") No more codes: nothing listens.
    if ($spy -and $a.Contains('spy') -and $a['spy']['allDone']) { $spy = $false }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if (-not $spy -or $user.liveScreen -eq 'off' -or $user.liveOverlay -eq 'off' -or $env:PANTHEON_NO_SCREEN -or $env:PANTHEON_OVERLAY -eq 'off') {
        if ('Pantheon.Chime' -as [type]) { [Pantheon.Chime]::Stop() }
        # (2026-12-15) The code box goes at once (the overlay would keep it for 2 minutes after its last update).
        if ($State.Joker -and $State.Overlay -and $State.Overlay.Box.Joker) { $State.Overlay.Box.Joker = $null }
        if ($State.Joker) { Remove-PantheonJokerPictures -State $State -Joker $State.Joker }   # (2026-12-18, wave C [71])
        $State.Joker = $null
        return
    }
    if (-not (Import-PantheonLiveVision)) { return }
    [Pantheon.Chime]::Start()
    # A vault cracked (the host's "Vault Status") ends its code. (2026-12-15, a Stropha's Spy joined as a client: a client
    # has no such line, and its reward popup does not say which vault, so a teammate's vault would end one's own code:
    # "Replace on next code") A code shown is replaced by the next vault's: when the chime is heard again 20 s or more
    # after it was shown, three more shots are taken, the old code staying until the best of them is shown.
    $cracked = $(if ($a.Contains('spy')) { [int]$a['spy'].cracked } else { 0 })
    if ($State.Joker -and $State.Joker.cracked -ne $cracked) { Remove-PantheonJokerPictures -State $State -Joker $State.Joker }   # (2026-12-18, wave C [71])
    if (-not $State.Joker -or $State.Joker.cracked -ne $cracked) { $State.Joker = @{ cracked = $cracked; lookedAt = 0; key = 0; img = $null; shots = New-Object System.Collections.ArrayList; shotsFrom = $null; shotsUntil = $null; renew = $false; imgAt = 0 } }
    $j = $State.Joker
    if ($State.Live.escMenuAt) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    $now = [Environment]::TickCount
    # (2026-12-13, the owner: "it should take 3 good shots and pick the best amongst them") While the chime rings, a look
    # about once a second; from the first look that finds the code row, three seconds of shots (three at most), and the
    # best of them (by score) is shown. If the chime stops before any, nothing.
    $ringing = [Pantheon.Chime]::HitsWithin(5000) -ge 2
    if ($j.img -and -not $j.renew -and $ringing -and [math]::Abs($now - [int]$j.imgAt) -ge 20000) { $j.renew = $true; $j.shots.Clear(); $j.shotsFrom = $null; $j.shotsUntil = $null }
    $want = -not $j.img -or $j.renew
    $shooting = $null -ne $j.shotsFrom -and $want
    if (($ringing -or $shooting) -and $want -and $j.shots.Count -lt 3 -and [math]::Abs($now - $j.lookedAt) -ge 1000) {
        $j.lookedAt = $now
        $bmp = [Pantheon.Vision]::CaptureWindow($win)
        if ($bmp) {
            try {
                # Never itself: the code box is blanked out first.
                $jr = $(if ($State.Overlay) { $State.Overlay.Box.JokerRect } else { $null })
                if ($jr) { $gx = [System.Drawing.Graphics]::FromImage($bmp); $gx.FillRectangle([System.Drawing.Brushes]::Black, [int]$jr[0], [int]$jr[1], [int]$jr[2], [int]$jr[3]); $gx.Dispose() }
                $score = 0.0
                $r = [Pantheon.Joker]::Find($bmp, [ref]$score)
                if ($score -ge [Pantheon.Joker]::MinScore -and $r.Width -gt 0) {
                    [void]$j.shots.Add(@{ score = $score; img = [Pantheon.Joker]::Crop($bmp, $r, [int][math]::Max(120, 170 * $bmp.Height / 1080.0)) })
                    if ($null -eq $j.shotsFrom) { $j.shotsFrom = $now; $j.shotsUntil = (Get-PantheonNowMs) + 3000 }
                }
            } finally { $bmp.Dispose() }
        }
    }
    $elapsed = $(if ($null -ne $j.shotsFrom) { [math]::Abs($now - $j.shotsFrom) } else { 0 })
    if ($want -and $j.shots.Count -and ($j.shots.Count -ge 3 -or $elapsed -ge 3000)) {
        $best = @($j.shots | Sort-Object { -[double]$_.score })[0]
        foreach ($sh in $j.shots) { if (-not [object]::ReferenceEquals($sh, $best)) { $sh.img.Dispose() } }
        # The code it replaces is not disposed here: the overlay may be drawing it (as when a vault cracked ends one).
        # (2026-12-18, wave C [71]) It is handed to the overlay, which frees it once it shows the new one.
        if ($j.img -and -not [object]::ReferenceEquals($j.img, $best.img)) { Add-PantheonOverlayRetired -Overlay $State.Overlay -Image $j.img }
        $j.img = $best.img; $j.key++; $j.shots.Clear(); $j.shots.Add($best) | Out-Null
        $j.renew = $false; $j.imgAt = $now; $j.shotsFrom = $null; $j.shotsUntil = $null
    }
    # (2026-12-13, the owner's ask) Before the code is shown, the box says the chime is heard and the Joker looked for;
    # while the shots are taken, a ring counts the three seconds down.
    $status = $(if ($j.img) { $null } elseif ($null -ne $j.shotsFrom) { @{ mode = 'shooting'; left = [math]::Max(0.0, 1.0 - $elapsed / 3000.0) } } elseif ($ringing) { @{ mode = 'listening'; left = 1.0 } } else { $null })
    if (-not $j.img -and -not $status) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $State.Overlay.Box.Joker = $(if ($j.img) { @{ img = $j.img; key = $j.key } } else { @{ img = $null; key = "$($status.mode)|$([int]($status.left * 30))"; mode = $status.mode; left = $status.left
            # (2026-12-15) The three seconds are counted down by the overlay itself (the share of the span left), so the ring
            # keeps turning while a picture is being looked at.
            clocks = $(if ($status.mode -eq 'shooting' -and $j['shotsUntil']) { @(@{ field = 'left'; to = [long]$j['shotsUntil']; span = 3000 }) } else { $null }) } })
    $State.Overlay.Box.JokerAt = [DateTime]::UtcNow
}

function Update-PantheonTrail {
    # (plan 55, asked 2026-12-18) The movement trail: while a mission is played (and the setting liveTrail is
    # on, with screen reading and the overlay on), the trail reader (Pantheon.Trail.psm1) runs on its own thread, finds
    # the player on the game's map a few times a second and draws the last seconds of movement over it through the
    # overlay (Box.Trail), with the whole mission's trail under it (phase 2). Here: start it, tell it when a mission is
    # on, give it a new map for each mission, and stop it when the setting goes off.
    param($State)
    $user = Get-PantheonUserSettings -Settings $State.Settings
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    $wanted = ($user.liveTrail -eq 'on' -or $env:PANTHEON_TRAIL -eq 'on') -and $env:PANTHEON_TRAIL -ne 'off' -and
        $user.liveScreen -ne 'off' -and -not $env:PANTHEON_NO_SCREEN -and $user.liveOverlay -ne 'off' -and $env:PANTHEON_OVERLAY -ne 'off'
    $on = $wanted -and [long]$State.Live.offset -ge [long]$State.Live.fileLength -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and -not $State.Live.escMenuAt
    if ($State.Trail -and $State.Trail.Box.Ended) { if ($State.Trail.Box.Error) { Write-Host "Movement trail: $($State.Trail.Box.Error)" }; $State.Trail = $null }
    # Switched off: the reader stops and the mission's trail (kept only in its memory) goes with it. A pause (the Esc
    # menu, the ship between missions) only stops its looking.
    if (-not $wanted -and $State.Trail) { try { Stop-PantheonTrailReader -Reader $State.Trail } catch { }; $State.Trail = $null }
    # (phase 3) Not looking (the mission ended, a pause): what the mission's trail has new is saved for Lachesis.
    if (-not $on) { if ($State.Trail) { $State.Trail.Box.On = $false; Save-PantheonTrailNow -State $State }; return }
    if (-not $State.Trail) {
        if (-not (Import-PantheonLiveVision) -or -not (Import-PantheonTrail)) { return }
        try { $State.Trail = Start-PantheonTrailReader } catch { Write-Host "Movement trail: $($_.Exception.Message)"; return }
    }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -ne [IntPtr]::Zero) {
        if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
        if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
        $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    }
    $b = $State.Trail.Box
    if ($State.Overlay) { $b.Out = $State.Overlay.Box }
    # A new mission or a level load in it: a new map (the reader starts one when Level changes; the mission's earlier
    # levels keep theirs until another mission).
    $keys = Get-PantheonTrailKeys -Activity $a
    if ($b['LevelKey'] -ne $keys.level) {
        # Another mission: the last one's trail is saved first (the reader drops it at the new one).
        if ($b['Mission'] -and $b['Mission'] -ne $keys.mission) { Save-PantheonTrailNow -State $State; $b.SavedLooks = 0 }
        $b.LevelKey = $keys.level; $b.Mission = $keys.mission; $b.MissionName = [string]$a['name']; $b.MissionAt = [long]$a['startedAt']; $b.Level = [int]$b.Level + 1
    }
    $b.Colour = [string]$user.liveTrailColour
    $b.Band = ([string]$user.liveTrailBand -eq 'on')   # the band drawn on the overlay only when asked; the mission's picture keeps it either way
    $b.On = $true
}

function Save-PantheonTrailNow {
    # (plan 55, phase 3) The mission's picture and numbers saved for Lachesis, when the trail has looks it has not
    # saved yet (once at a pause or a mission's end, again if it goes on).
    param($State)
    $b = $State.Trail.Box
    $trip = $b['Trip']
    if (-not $trip -or $trip.Looks -le [int]$b['SavedLooks'] -or -not $b['MissionAt']) { return }
    try { [void](Save-PantheonTrailRecord -Settings $State.Settings -Trip $trip -Name ([string]$b['MissionName']) -StartedAt ([long]$b['MissionAt'])) }
    catch { Write-Host "Movement trail: the mission's picture was not saved: $($_.Exception.Message)" }
    $b.SavedLooks = $trip.Looks
}

function Update-PantheonDuviriDecreeShots {
    # (2026-12-16, asked: "Yes, record them") Dev builds: the Duviri recorder's decree screen pictures, taken when due
    # (never with screen reading off), and the screens read and written told in the watcher's feed.
    param($State)
    $w = $State.LogWatch
    if (-not $w -or -not $w['decreeShot'] -or -not $w['duviri']) { return }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    try { foreach ($t in @(& $w['decreeShot'] $w['duviri'] $now)) { if ($t) { Add-PantheonLogWatchFeed -Watch $w -At $now -Kind 'duviri' -Text ([string]$t) } } }
    catch { Write-Host "Duviri decree pictures: $($_.Exception.Message)" }
}

function Update-PantheonKillRate {
    # (2026-12-16, asked: "can you calculate kill rate ... this is especially useful against endless or longer types of
    # missions") In a mission, the kills so far and their rate at the right edge above the booster column
    # (Pantheon.Overlay.psm1 draws it, Box.Kills; Get-PantheonLiveKillRate says what). It goes when the helper stops
    # refreshing it (the mission over, the Esc menu, Warframe not in front).
    param($State)
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    if ($State.Live.escMenuAt) { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    # (2026-12-16, asked) Survival and Void Cascade: the kill rate; Defense: the wave in lines (Get-PantheonLiveKillOverlay).
    $kr = Get-PantheonLiveKillOverlay -Activity $a -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if (-not $kr) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $State.Overlay.Box.Kills = @{ text = [string]$kr.text; exact = [bool]$kr.exact }
    $State.Overlay.Box.KillsAt = [DateTime]::UtcNow
}

function Update-PantheonBoosterColumn {
    # (2026-12-15, asked) In a mission, the running boosters in a column of circles at the right edge, each
    # with its time left under it (Pantheon.Overlay.psm1 draws them, Box.Boosts; Get-PantheonLiveBoosterColumn says
    # which). The booster log is read again every 30 s, for the account last imported. They go when the helper stops
    # refreshing them (the mission over, the Esc menu, Warframe not in front).
    param($State)
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    if ($State.Live.escMenuAt) { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $State.BoostLog -or ($nowMs - [long]$State.BoostLog.at) -gt 30000) {
        $spans = @()
        try {
            $acc = @(Get-PantheonAccounts -Settings $State.Settings | Where-Object { [string]$_.key -match '^[0-9a-f]{64}$' } | Sort-Object { [string]$_.importedAt } | Select-Object -Last 1)
            if ($acc.Count) { $spans = @((Get-PantheonBoosterLog -Settings $State.Settings -Key ([string]$acc[0].key)).spans) }
        } catch { $spans = @() }
        $State.BoostLog = @{ at = $nowMs; spans = $spans }
    }
    # (2026-12-16) With the blessings the game's log has seen given or received since (the account copy lags).
    $items = @(Get-PantheonLiveBoosterColumn -Spans (@($State.BoostLog.spans) + @(Get-PantheonLiveBlessingSpans -Live $State.Live)) -NowMs $nowMs -Activity $a)
    if (-not $items.Count) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $core = Join-Path (Join-Path $State.Settings.AppRoot 'img') 'core'
    $State.Overlay.Box.Boosts = @($items | ForEach-Object { @{ icon = (Join-Path $core ([string]$_.icon)); short = $_.short; mult = $_.mult; to = [long]$_.to; ring = $_.ring; row = [int]$_['row']; col = [int]$_['col'] } })
    $State.Overlay.Box.BoostsAt = [DateTime]::UtcNow
}

function Update-PantheonSiphonRings {
    # (2026-12-12, the owner's ask: "a circle health bar that has a percent value that matches the health bar of the
    # kuva siphon. multiple siphons can be active at once.") Over the game, beside each running siphon's block in the
    # objective panel: a ring with its health left (Pantheon.Overlay.psm1 draws them, Box.Siphons @(@{ pct; y })). Only
    # a health read in the last 4 s; they go when the helper stops refreshing them (siphons done, the Esc menu, Warframe
    # not in front).
    param($State)
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    if ($State.Live.escMenuAt) { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $rings = @()
    # (2026-12-12) The Defense cryopod's ring, right of "Warframe Cryopod".
    $cr = Get-PantheonLiveCryopodRing -Activity $a -NowMs $nowMs
    if ($cr) { $rings = @(@{ pct = $cr.pct; y = $cr.y; x = 300; shield = $cr.shield; cryo = $true }) }
    if ($a.Contains('siphonBars') -and $a.siphonBars.Count) { $rings = @($a.siphonBars | Where-Object { $null -ne $_.value -and $_.max -and ($nowMs - [long]$_.at) -le 4000 } | ForEach-Object { @{ pct = [int][Math]::Round(100 * $_.value / $_.max); y = [int]$_.y } }) }
    # (2026-12-12, the owner's ask) Life support's time left, beside its percentage.
    $lsl = Get-PantheonLiveLifeSupportLeft -Activity $a -NowMs $nowMs
    # (2026-12-13, the owner's ask) A timed bounty's time left, in the same box, right of the bounty's objective line
    # ("Complete the mission in 6 minutes": its middle about 318 rows down, ending about 400 rows in). Life support's
    # time left takes the box when both run.
    $bcl = $(if (-not $lsl) { Get-PantheonLiveBountyClock -Activity $a -NowMs $nowMs } else { $null })
    if ($bcl) { $lsl = @{ seconds = $bcl.seconds; x = 360; y = 311; label = 'Bounty'; until = $bcl['until']; up = $true } }
    if (-not $rings.Count -and -not $lsl) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    if ($rings.Count) { $State.Overlay.Box.Siphons = $rings; $State.Overlay.Box.SiphonsAt = [DateTime]::UtcNow }
    if ($lsl) {
        # (2026-12-15, the owner: "more resilient to freezing") clocks: the overlay counts the time down itself to when it
        # runs out, so it keeps going while the helper is busy (a bounty's seconds rounded up, as its text here is).
        $lsLabel = $(if ($lsl['label']) { $lsl['label'] + ': ' } else { 'Time Left: ' })
        $State.Overlay.Box.LifeLeft = @{ text = ($lsLabel + '{0}:{1:00}' -f [int][Math]::Floor($lsl.seconds / 60), ($lsl.seconds % 60)); x = [int]$lsl.x; y = [int]$lsl.y
            clocks = $(if ($lsl['until']) { @(@{ field = 'text'; text = $lsLabel + '{t}'; to = [long]$lsl['until']; up = [bool]$lsl['up'] }) } else { $null }) }
        $State.Overlay.Box.LifeLeftAt = [DateTime]::UtcNow
    }
}

function Update-PantheonOverlay {
    # (s59, plan 46 C6) The live events marked to notify (downs, bosses, Black Rain, the health and reactant alerts)
    # as toasts over the game, only while Warframe is in front and the setting liveOverlay is on. The window starts
    # the first time there is something to show.
    param($State)
    $toasts = @(Get-PantheonOverlayToasts -Live $State.Live -Seen $State.OverlaySeen -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()))
    if (-not $toasts.Count) { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeInFront()
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { if ($State.Overlay.Box.Error) { Write-Host "Overlay stopped: $($State.Overlay.Box.Error)" }; $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Start-PantheonOverlay } catch { Write-Host "No overlay: $($_.Exception.Message)"; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    foreach ($t in $toasts) { [void]$State.Overlay.Box.Queue.Add($t) }
}

# Set before first use: under strict mode a flag never set cannot be read, and the first look threw (s59: the owner saw
# no alerts over the game, and no boss bar, panel or reactant was read, in 0.1.36 to 0.1.38).
$script:LiveVisionFailed = $false; $script:SquadGlyphsFailed = $false; $script:PanelGlyphsFailed = $false; $script:PortauGlyphsFailed = $false
$script:TrailFailed = $false   # (plan 55) the movement trail's map matcher would not compile

function Read-PantheonLiveSquad {
    # (s59) Each teammate's reactant count in the squad panel (top right), top to bottom, as @{ y; text } (text '' or
    # with ? when not read). $null when the taught digits cannot be loaded.
    param([System.Drawing.Bitmap]$Bitmap)
    if ([Pantheon.Vision]::SquadGlyphCount -eq 0) {
        if ($script:SquadGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'squad-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Vision]::SetSquadGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [double[]]@($j.glyphs.aspect))
        } catch { $script:SquadGlyphsFailed = $true; return $null }
    }
    return @([Pantheon.Vision]::SquadRows($Bitmap) | ForEach-Object { @{ y = $_.Y; text = $_.Text } })
}

function Read-PantheonLivePanel {
    # (s59) The numbers on the objective panel (top left) of one frame, as tokens with places in 1080-high pixels.
    # $null when the taught characters cannot be loaded.
    # -Tall: down to 520 rows, for the Kuva siphons' blocks under life support (two reach about 380).
    param([System.Drawing.Bitmap]$Bitmap, [switch]$Tall)
    if ([Pantheon.Vision]::PanelGlyphCount -eq 0) {
        if ($script:PanelGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'panel-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Vision]::SetPanelGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [double[]]@($j.glyphs.aspect), [double[]]@($j.glyphs.rise))
            [Pantheon.Vision]::PanelMaxScore = 90
        } catch { $script:PanelGlyphsFailed = $true; return $null }
    }
    $s = $Bitmap.Height / 1080.0
    $area = New-Object System.Drawing.Rectangle ([int](30 * $s)), ([int](60 * $s)), ([int](430 * $s)), ([int]($(if ($Tall) { 460 } else { 260 }) * $s))
    # (2026-12-12) Read twice: by each pixel's brightest channel (red text, the siphons' health) and by its dimmest
    # (white text on a yellow, cyan or pale background, where the brightest channel is as bright as the text). On the
    # owner's screenshots of the day the life support percentage was read on 6 of 10 by the first alone, 8 by the
    # second. A token the second reads at the place of one the first read replaces it.
    $read = {
        param([int]$luma)
        [Pantheon.Vision]::PanelLuma = $luma
        $lines = [Pantheon.Vision]::PanelShapes($Bitmap, $area)
        [Pantheon.Vision]::ReadPanelText($lines)
        @([Pantheon.Vision]::PanelTokens($lines) | ForEach-Object { @{ kind = $_.Kind; value = $_.Value; of = $_.Of; x = [int]($_.X0 / $s); y = [int]($_.Y / $s); after = [bool]$_.AfterLetters; hue = $(if ($_.Hue -eq [char]'r') { 'red' } elseif ($_.Hue -eq [char]'c') { 'cyan' } else { '' }) } })
    }
    # (2026-12-12) A third read by colour (PanelLuma 3) for red and cyan numbers (the cryopod's health and shields) on a
    # bright background: its red and cyan numbers win over the other reads' tokens at their place.
    try { $bright = @(& $read 0); $white = @(& $read 1); $hued = @(& $read 3 | Where-Object { $_.kind -eq 'number' -and $_.hue -in 'red', 'cyan' }) } finally { [Pantheon.Vision]::PanelLuma = 0 }
    $out = @($white)
    foreach ($t in $bright) { if (-not @($white | Where-Object { [math]::Abs($_.x - $t.x) -le 12 -and [math]::Abs($_.y - $t.y) -le 8 }).Count) { $out += $t } }
    # Specks of colour read as one digit are left out: a coloured number is kept when it has 3 digits or more, or sits
    # beside one of the other colour on its line (the cryopod's shields, 0, before its health).
    $hued = @($hued | Where-Object { $h = $_; ([string]$h.value).Length -ge 3 -or @($hued | Where-Object { $_.hue -ne $h.hue -and [math]::Abs($_.y - $h.y) -le 6 -and [math]::Abs($_.x - $h.x) -le 30 + 14 * ([string]$h.value).Length }).Count })
    # A coloured number shorter than one of its colour the other reads found at its place lost a digit: that one stays.
    $hued = @($hued | Where-Object { $h = $_; -not @($out | Where-Object { $_.kind -eq 'number' -and $_.hue -eq $h.hue -and [math]::Abs($_.y - $h.y) -le 10 -and $_.x -le $h.x + 12 -and $_.x + 14 * ([string]$_.value).Length -ge $h.x - 12 -and ([string]$_.value).Length -gt ([string]$h.value).Length }).Count })
    if ($hued.Count) {
        $out = @($out | Where-Object { $o = $_; -not @($hued | Where-Object { $o.x -ge $_.x - 12 -and $o.x -le $_.x + 12 + 14 * ([string]$_.value).Length -and [math]::Abs($_.y - $o.y) -le 10 }).Count })
        $out += $hued
    }
    # (2026-12-12) The cryopod's health bar under its red number (a defense): its share full, as a 'bar' token.
    $red = @($out | Where-Object { $_.kind -eq 'number' -and $_.hue -eq 'red' -and $_.x -lt 300 -and $_.value -ge 100 } | Select-Object -First 1)
    if ($red.Count) {
        $f = [Pantheon.Vision]::CryoBarFill($Bitmap, [int]$red[0].y)
        if ($f -ge 0) { $out += @{ kind = 'bar'; value = [math]::Round($f, 3); of = $null; x = 89; y = [int]$red[0].y; after = $false; hue = 'red' } }
    }
    return @($out | Sort-Object { $_.y }, { $_.x })
}

function Import-PantheonLiveVision {
    # The screen reader (PantheonVision.cs), compiled the first time a boss fight needs it. False when it cannot be.
    if ('Pantheon.Vision' -as [type]) { return $true }
    if ($script:LiveVisionFailed) { return $false }
    try {
        Add-Type -AssemblyName System.Drawing
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonVision.cs'))
        Add-Type -TypeDefinition $source -Language CSharp -ReferencedAssemblies System.Drawing, System.Core
        return $true
    } catch { $script:LiveVisionFailed = $true; Write-Host "Live companion: the screen reader did not load: $($_.Exception.Message)"; return $false }
}

function Import-PantheonTrail {
    # (plan 55) The movement trail's map matcher (PantheonTrail.cs), compiled the first time a trail needs it. False
    # when it cannot be.
    if ('Pantheon.TrailMatcher' -as [type]) { return $true }
    if ($script:TrailFailed) { return $false }
    try {
        Add-Type -AssemblyName System.Drawing
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonTrail.cs'))
        Add-Type -TypeDefinition $source -Language CSharp -ReferencedAssemblies System.Drawing, System.Core
        return $true
    } catch { $script:TrailFailed = $true; Write-Host "Movement trail: the map matcher did not load: $($_.Exception.Message)"; return $false }
}

function Get-PantheonEeLogReadEvery {
    # How long (ms) after one reading of EE.log for the session records the next may start: while a mission is
    # played, 10 minutes; otherwise 19 times as long as the last reading took, no less than 30 s, no more than 10
    # minutes.
    # (2026-12-15, the owner: "more resilient to freezing") Each reading parses the whole log again in a runspace of
    # its own, and what it leaves behind in memory made the helper's own tidying up long: 0.4 to 0.5 s each time, a
    # halt of everything the helper does, the overlay's news with it (measured with /api/perf: 900 MB held, a full
    # collection every ten seconds). Nothing shown during a mission comes from these records (Heimdall reads the log
    # itself), so during one they wait.
    # (2026-12-15, the owner: "could we be doing this smarter, or more efficiently") Outside a mission the wait was
    # 30 s counted from a reading's start, and reading a long evening's log took longer than that (55 s of CPU at
    # 13.7 MB): one reading followed the other, and the helper used a whole processor core for as long as the game
    # ran. Now the wait counts from a reading's end (Test-PantheonEeLogReadNow) and grows with what the reading cost,
    # so reading takes a twentieth of the time at most however long the log is. What must not wait is read at once
    # all the same (Get-PantheonEeLogReadMoment). -Override: the checks' own interval (PANTHEON_EELOG_EVERY_MS),
    # which wins.
    param($Live, [long]$LastTookMs = 0, [string]$Override = $env:PANTHEON_EELOG_EVERY_MS)
    if ($Override -match '^\d+$') { return [long]$Override }
    $a = $(if ($Live) { $Live.activity } else { $null })
    if ($a -and $a.kind -eq 'mission' -and -not $a.outcome) { return [long]600000 }
    return [long][Math]::Min([long]600000, [Math]::Max([long]30000, [long](19 * $LastTookMs)))
}

function Get-PantheonEeLogReadMoment {
    # (2026-12-15) The moments the session records are wanted at once, whatever the wait: a mission that has its
    # outcome, and the first place after a mission that is not one (the ship, a town), when what the mission gave is
    # in the log. Returns a name for the moment that stays the same for as long as it lasts ("outcome|<the mission's
    # start>", "after|<the last mission's start>"), so each is read for once; $null while a mission is played and
    # before any mission. -LastMission: the start of the last mission seen (the caller keeps it).
    param($Activity, [long]$LastMission = 0)
    if ($Activity -and $Activity.kind -eq 'mission') {
        if ($Activity.outcome) { return ('outcome|{0}' -f [long]$Activity.startedAt) }
        return $null
    }
    if ($LastMission -gt 0) { return ('after|{0}' -f $LastMission) }
    return $null
}

function Test-PantheonEeLogReadNow {
    # (2026-12-15) Whether a reading for the session records starts now: when one is owed (-Due), when none was made
    # yet, or when the wait since the last one is over. The wait counts from the reading's end (-EndedAt), and from
    # its start (-ReadAt) while its end is not known.
    param([long]$NowMs, [long]$ReadAt = 0, [long]$EndedAt = 0, [long]$EveryMs = 0, [bool]$Due = $false)
    if ($Due) { return $true }
    $last = [Math]::Max($ReadAt, $EndedAt)
    return ($last -le 0 -or ($NowMs - $last) -ge $EveryMs)
}

function Get-PantheonEeLogReadPlan {
    # (2026-12-15) What the watch of EE.log does at this look, the log's stamp (its time and length) being -Stamp:
    # start = whether a reading for the session records starts now, moment = the moment it is read for (or $null).
    # It keeps the watch's own notes of the game (lastMission, momentSeen, momentDone).
    # A moment counts once the live reader has read the log up to now: while it catches up after a start it goes
    # through the evening's missions again, and none of those is news. Nor is the moment the helper finds the game
    # in (the reading made at the start has it). -Override: see Get-PantheonEeLogReadEvery.
    param($Watch, $Live, [string]$Stamp, [long]$NowMs, [string]$Override = $env:PANTHEON_EELOG_EVERY_MS)
    $w = $Watch
    $caught = [bool]($Live -and ([long]$Live.offset -ge [long]$Live.fileLength))
    if ($Live -and $Live.activity -and $Live.activity.kind -eq 'mission') { $w.lastMission = [long]$Live.activity.startedAt }
    $moment = $(if ($caught) { Get-PantheonEeLogReadMoment -Activity $Live.activity -LastMission $w.lastMission } else { $null })
    if ($caught -and -not $w.momentSeen) { $w.momentSeen = $true; $w.momentDone = $moment }
    # The log is as it was when the last reading began: nothing new to read, and the moment has been read for.
    if ($Stamp -eq $w.readStamp) { if ($moment) { $w.momentDone = $moment }; return @{ start = $false; moment = $moment } }
    $due = [bool]($w.owed -or ($moment -and $moment -ne $w.momentDone))
    $every = Get-PantheonEeLogReadEvery -Live $Live -LastTookMs $w.tookMs -Override $Override
    return @{ start = [bool](Test-PantheonEeLogReadNow -NowMs $NowMs -ReadAt $w.readAt -EndedAt $w.endedAt -EveryMs $every -Due $due); moment = $moment }
}

function Set-PantheonEeLogReadStarted {
    # (2026-12-15) Notes on the watch that a reading has begun: the log as it was, when, and the moment it is read for.
    param($Watch, [string]$Stamp, [long]$NowMs, $Moment = $null)
    $Watch.readStamp = $Stamp; $Watch.readAt = $NowMs; $Watch.handled = $false; $Watch.owed = $false
    if ($Moment) { $Watch.momentDone = $Moment }
}

function Get-PantheonEeReadMaxMs {
    # (2026-12-18, wave C [68]) How long (ms) a reading of EE.log for the session records may run before it is taken
    # as hung: 10 minutes (a long evening's 13 MB log takes seconds). PANTHEON_EELOG_MAX_MS sets it for the checks.
    $v = [long]0
    if ([long]::TryParse([string]$env:PANTHEON_EELOG_MAX_MS, [ref]$v) -and $v -gt 0) { return $v }
    return [long]600000
}

function Test-PantheonEeJobHung {
    # (2026-12-18, wave C [68]) Until that day a reading that never ended stopped every later one (one reading at a
    # time) and held the helper's own stop (Stop() waits for it). One that has run longer than Get-PantheonEeReadMaxMs
    # is told to stop without waiting for it; its shell and runspace are set aside (EeHung) and let go once it has
    # ended, the next reading starts in a new runspace, and the watch notes the problem. Shells set aside that have
    # ended are let go here too. Returns $true when it stopped one.
    param($State, [long]$NowMs)
    if (-not $State.PSObject.Properties['EeHung']) { $State | Add-Member -NotePropertyName 'EeHung' -NotePropertyValue (New-Object System.Collections.ArrayList) }
    foreach ($h in @($State.EeHung)) {
        if ($h.Handle.IsCompleted) { try { $h.Shell.Dispose() } catch { }; try { if ($h.Runspace) { $h.Runspace.Dispose() } } catch { }; $State.EeHung.Remove($h) }
    }
    $job = $State.EeJob
    if (-not $job -or $job.Handle.IsCompleted) { return $false }
    $max = Get-PantheonEeReadMaxMs
    $ran = $NowMs - [long]$job.Box['startedAt']
    if ($ran -le $max) { return $false }
    try { [void]$job.Shell.BeginStop($null, $null) } catch { }
    $rs = $null
    if ($State.PSObject.Properties['EeRunspace']) { $rs = $State.EeRunspace; $State.EeRunspace = $null }
    [void]$State.EeHung.Add([pscustomobject]@{ Shell = $job.Shell; Handle = $job.Handle; Runspace = $rs })
    $State.EeJob = $null
    $w = $State.EeWatch
    $w.handled = $true; $w.endedAt = $NowMs; $w.tookMs = [long]$ran
    $w.lastResult = [pscustomobject]@{ ok = $false; problem = ('The reading of EE.log ran for {0} s without ending and was stopped; the next one starts afresh.' -f [int]($ran / 1000)) }
    Write-Host "EE.log: $($w.lastResult.problem)"
    return $true
}

function Get-PantheonEeIdleMs {
    # (0.1.89, the helper's memory) How long (ms) EE.log must be quiet before what the readings keep is let go: 10
    # minutes. PANTHEON_EELOG_IDLE_MS sets it for the checks.
    $v = [long]0
    if ([long]::TryParse([string]$env:PANTHEON_EELOG_IDLE_MS, [ref]$v) -and $v -gt 0) { return $v }
    return [long]600000
}

function Clear-PantheonEeIdleMemory {
    # (0.1.89, the helper's memory; measured 2026-12-19 on made-up data) What the EE.log readings keep between them is
    # let go once the log has not grown, and no reading has ended, for Get-PantheonEeIdleMs: the reader's runspace (Get-
    # PantheonEeReader), and with it the last log's text and scan (EeLogKept, EeLogScan, about 60 MB for a 10 MB log), the
    # parse's state (EeParseKept, about 47 MB) and the line rules (EeRules); and the kept sessions (EeSessionFiles, about
    # 65 MB for 19 MB of JSON) when none was asked for in that time. Never while a reading runs or a mission is played.
    # The next reading opens a new runspace and reads the log whole (as after a start, or a reading that hung); the next
    # ask for the sessions reads their files. -Stamp: the log's stamp now (its time and length), to tell it grew.
    # Returns $true when it let something go.
    param($State, [long]$NowMs, [string]$Stamp = '', [long]$IdleMs = 0)
    if ($IdleMs -le 0) { $IdleMs = Get-PantheonEeIdleMs }
    $w = $State.EeWatch
    if (-not $w) { return $false }
    foreach ($n in 'grewAt', 'droppedAt', 'drops') { if (-not $w.PSObject.Properties[$n]) { $w | Add-Member -NotePropertyName $n -NotePropertyValue ([long]0) } }
    if (-not $w.PSObject.Properties['grewStamp']) { $w | Add-Member -NotePropertyName 'grewStamp' -NotePropertyValue '' }
    if ($Stamp -and $Stamp -cne $w.grewStamp) { $w.grewStamp = $Stamp; $w.grewAt = $NowMs }
    if ($State.PSObject.Properties['EeJob'] -and $State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
    if ((Test-PantheonEeKindsJobRunning -State $State)) { return $false }   # (0.1.89) nor while the line kinds are counted
    if ((Test-PantheonLedgerJobRunning -State $State)) { return $false }   # (after 0.1.89) nor while the ledger is worked out after an import
    $live = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
    $a = $(if ($live) { $live.activity } else { $null })
    if ($a -and $a.kind -eq 'mission' -and -not $a.outcome) { return $false }
    $ended = $(if ($w.PSObject.Properties['endedAt']) { [long]$w.endedAt } else { [long]0 })
    if (($NowMs - [Math]::Max([long]$w.grewAt, $ended)) -lt $IdleMs) { return $false }
    $did = $false
    if ($State.PSObject.Properties['EeRunspace'] -and $State.EeRunspace) {
        try { $State.EeRunspace.Dispose() } catch { }
        $State.EeRunspace = $null; $did = $true
    }
    if ((Clear-PantheonEeSessionFilesIdle -NowMs $NowMs -IdleMs $IdleMs) -gt 0) { $did = $true }
    if ($did) { $w.droppedAt = $NowMs; $w.drops = [long]$w.drops + 1 }
    return $did
}

# (0.1.89, line kinds off the reading's path) The kinds of EE.log line are no longer counted inside a reading (3.6 s of
# a first reading's 7.3 s on a made-up 13 MB log): a reading leaves the count due (Set-PantheonEeLineKindsDue), and it is
# done in the readings' runspace, at below-normal priority, at a quiet moment (no reading running, no mission played, a
# minute at least since the last), or at once when Hermes asks (Wait-PantheonEeKindsFresh). A reading and a count never
# run at once there (Start-PantheonEeJob and Clear-PantheonEeIdleMemory wait for it).
function Test-PantheonEeKindsJobRunning {
    param($State)
    return [bool]($State.PSObject.Properties['EeKindsJob'] -and $State.EeKindsJob -and -not $State.EeKindsJob.Handle.IsCompleted)
}

function Start-PantheonEeKindsJob {
    # Starts the count in the readings' runspace when one is due and nothing runs there. $true when started.
    param($State)
    if (-not $State.PSObject.Properties['EeKindsJob']) { $State | Add-Member -NotePropertyName 'EeKindsJob' -NotePropertyValue $null }
    if (Test-PantheonEeKindsJobRunning -State $State) { return $false }
    if (Test-PantheonLedgerJobRunning -State $State) { return $false }   # (after 0.1.89) the ledger after an import runs there
    if ($State.EeKindsJob) { try { $State.EeKindsJob.Shell.Dispose() } catch { }; $State.EeKindsJob = $null }
    if ($State.PSObject.Properties['EeJob'] -and $State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
    if (-not (Get-PantheonEeLineKindsDue -Settings $State.Settings)) { return $false }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null })
    $shell = [powershell]::Create()
    $shell.Runspace = Get-PantheonEeReader -State $State
    $job = {
        param($ModulePath, $Settings, $Box, $Stamp)
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
        try {
            if ($global:PantheonEeReaderStamp -cne $Stamp -or -not (Get-Command 'Update-PantheonEeLineKindsNow' -ErrorAction SilentlyContinue)) {
                $global:PantheonEeReaderStamp = $null
                Import-Module $ModulePath -Force
                $global:PantheonEeReaderStamp = $Stamp
            }
            $Box.result = Update-PantheonEeLineKindsNow -Settings $Settings
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.result = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
    $State.EeKindsJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Update-PantheonEeKindsWatch {
    # A count started at a quiet moment: no reading running, no mission played (as Clear-PantheonEeIdleMemory tells it),
    # the last count a minute ago or more. A finished count's shell is let go. $true when one was started.
    param($State, [long]$NowMs)
    if (-not $State.PSObject.Properties['EeKindsJob']) { $State | Add-Member -NotePropertyName 'EeKindsJob' -NotePropertyValue $null }
    $j = $State.EeKindsJob
    if ($j -and $j.Handle.IsCompleted) { try { $j.Shell.Dispose() } catch { } }
    if ($j -and -not $j.Handle.IsCompleted) { return $false }
    $asked = ($State.PSObject.Properties['EeKindsAsked'] -and ($NowMs - [long]$State.EeKindsAsked) -lt 30000)
    if ($asked) { return (Start-PantheonEeKindsJob -State $State) }   # (Hermes is waiting for it)
    if ($j -and $j.Box['finishedAt'] -and ($NowMs - [long]$j.Box['finishedAt']) -lt 60000) { return $false }
    $live = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
    $a = $(if ($live) { $live.activity } else { $null })
    if ($a -and $a.kind -eq 'mission' -and -not $a.outcome) { return $false }
    return (Start-PantheonEeKindsJob -State $State)
}

function Request-PantheonEeKindsCount {
    # (Hermes asks) Never waits (the request loop also answers the overlay and every other page): when a count is due it
    # is started now, mission or not, unless one runs (or a reading does: it is started at the next watch pass, which
    # counts a due count at once while the page waits for it). $true while a count is due (the page asks again).
    param($State)
    if (-not (Get-PantheonEeLineKindsDue -Settings $State.Settings)) { return $false }
    if ((Get-PantheonUserSettings -Settings $State.Settings).eelog -ne 'on') { return $false }   # the log is not read while reading it is off
    if (-not $State.PSObject.Properties['EeKindsAsked']) { $State | Add-Member -NotePropertyName 'EeKindsAsked' -NotePropertyValue ([long]0) }
    $State.EeKindsAsked = Get-PantheonNowMs
    [void](Start-PantheonEeKindsJob -State $State)
    return $true
}

function Update-PantheonEeLogWatch {
    # When EE.log reading is on and the log changed, reads it again for the session records: at once at the moments
    # that must not wait (Get-PantheonEeLogReadMoment), otherwise once the wait is over (Get-PantheonEeLogReadEvery).
    param($State)
    $now = Get-PantheonNowMs
    $w = $State.EeWatch
    if (($now - $w.checkedAt) -lt 2000) { return }
    $w.checkedAt = $now
    if ($State.EeJob -and $State.EeJob.Handle.IsCompleted -and -not $w.handled) {
        $w.handled = $true; $w.lastResult = $State.EeJob.Box.result
        # (2026-12-15) When the reading ended and how long it took: the next one waits by that.
        $box = $State.EeJob.Box
        $w.endedAt = $now
        $w.tookMs = [Math]::Max([long]0, $(if ($box['finishedAt']) { [long]$box['finishedAt'] } else { $now }) - [long]$box['startedAt'])
        # (2026-12-15) The reading's shell and runspace are let go now, not when the next reading starts.
        try { $State.EeJob.Shell.Dispose() } catch { }
    }
    # (2026-12-18, wave C [68]) A reading that does not end is stopped after Get-PantheonEeReadMaxMs (Test-PantheonEeJobHung).
    [void](Test-PantheonEeJobHung -State $State -NowMs $now)
    # (0.1.89, the helper's memory) What the readings keep is let go once the log has been quiet a while (Clear-PantheonEeIdleMemory).
    if ((Get-PantheonUserSettings -Settings $State.Settings).eelog -ne 'on') { [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now); return }
    $path = Get-PantheonEeLogPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $w.found = $false; [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now); return }
    $w.found = $true
    $info = Get-Item -LiteralPath $path
    $stamp = '{0}|{1}' -f $info.LastWriteTimeUtc.Ticks, $info.Length
    [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now -Stamp $stamp)
    $plan = Get-PantheonEeLogReadPlan -Watch $w -Live $State.Live -Stamp $stamp -NowMs $now
    if ($plan.start -and (Start-PantheonEeJob -State $State)) { Set-PantheonEeLogReadStarted -Watch $w -Stamp $stamp -NowMs $now -Moment $plan.moment }
    [void](Update-PantheonEeKindsWatch -State $State -NowMs $now)   # (0.1.89) the line kinds, at a quiet moment
}

function Start-PantheonNewsJob {
    # Huginn: reads DE's feeds, the in-game news and a slice of the back-fill in a background runspace (requests to
    # the forums and the Wayback Machine take seconds). One run at a time. Force = "Check now".
    param($State, [switch]$Force)
    if ($State.NewsJob -and -not $State.NewsJob.Handle.IsCompleted) { return $false }
    if ($State.NewsJob) { try { $State.NewsJob.Shell.Dispose() } catch { } }
    # check: the forum's "confirm you're human" state, shared with /api/news/human while the browser reads the feeds.
    $box = [hashtable]::Synchronized(@{ state = 'running'; step = 'Starting'; startedAt = (Get-PantheonNowMs); result = $null; problem = ''; check = (New-PantheonNewsCheck) })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $User, $Box, $Force)
        try {
            Import-Module $ModulePath -Force
            $Box.result = Invoke-PantheonNewsStep -Settings $Settings -User $User -Force:$Force -Progress $Box
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.News.psm1')).AddArgument($State.Settings).AddArgument($user).AddArgument($box).AddArgument([bool]$Force)
    $State.NewsJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Start-PantheonOverframeJob {
    # (2026-12-18) Reads one build page from Overframe in a background runspace (the browser takes seconds, longer when
    # Overframe checks the browser and the player finishes the check). One read at a time.
    param($State, [string]$Text, [switch]$Again)
    if ($State.OverframeJob -and -not $State.OverframeJob.Handle.IsCompleted) { return $false }
    if ($State.OverframeJob) { try { $State.OverframeJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null; problem = ''; check = (New-PantheonNewsCheck) })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Box, $Text, $Again)
        try {
            Import-Module $ModulePath -Force
            $Box.result = Read-PantheonOverframePage -Settings $Settings -Text $Text -Check $Box.check -Again:$Again
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Overframe.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument($Text).AddArgument([bool]$Again)
    $State.OverframeJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Restart-PantheonInstalled {
    # Starts the installed Pantheon's launcher (the version current.txt names) and ends this one.
    param($State)
    $launcher = Join-Path (Get-PantheonInstallRoot) 'Start-Pantheon.cmd'
    if (-not (Test-Path -LiteralPath $launcher)) { return $false }
    Start-Process -FilePath $launcher -WorkingDirectory (Get-PantheonInstallRoot) | Out-Null
    $State.Running = $false
    return $true
}

function Update-PantheonAppUpdateWatch {
    # (s57) Pantheon's own updates: once a minute, when the check is on and 6 hours have passed, ask GitHub for the latest
    # release. With auto update on, in an installed copy (never a development folder), a newer release is installed and
    # Pantheon starts again on it. PANTHEON_APPUPDATE=off turns all of it off (tests, the stand-in).
    param($State)
    if ($env:PANTHEON_APPUPDATE -eq 'off') { return }
    $now = Get-PantheonNowMs
    $w = $State.AppUpdateWatch
    if (($now - $w.checkedAt) -lt 60000) { return }
    $w.checkedAt = $now
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.appUpdateCheck -ne 'on') { return }
    $saved = Read-PantheonAppUpdateState -Settings $State.Settings
    if (($now - [long]$saved.checkedAt) -ge $script:AppUpdateEveryMs) { [void](Invoke-PantheonAppUpdateCheck -Settings $State.Settings -NowMs $now) }
    if ($user.appAutoUpdate -ne 'on') { return }
    $st = Get-PantheonAppUpdateStatus -Settings $State.Settings -User $user -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot
    if ($st.developer -or -not $st.installedCopy) { return }
    if ($st.restartNeeded) { [void](Restart-PantheonInstalled -State $State); return }
    if ($st.canInstall -and -not $st.installing -and [string]$st.installed -ne [string]$st.latest -and -not $st.installProblem) {
        $r = Install-PantheonAppUpdate -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -NowMs $now
        if ($r.ok) { Write-Host "Pantheon $($r.version) installed; starting it."; [void](Restart-PantheonInstalled -State $State) }
    }
}

function Update-PantheonNewsWatch {
    # Every 30 s: when a feed or the back-fill is due (plan 19 section 7: regular hours, anticipation minutes while
    # a window is open, never twice in 10 minutes), refresh the world state (its own 20-minute cache; a new game
    # build opens a window) and start a run. PANTHEON_NEWS_AUTO=0 turns the automatic runs off (tests).
    param($State)
    $now = Get-PantheonNowMs
    $w = $State.NewsWatch
    if (($now - $w.checkedAt) -lt 30000) { return }
    $w.checkedAt = $now
    if ($State.NewsJob -and $State.NewsJob.Handle.IsCompleted -and -not $w.handled) { $w.handled = $true; $w.lastRun = @{} + $State.NewsJob.Box }
    if ($State.NewsJob -and -not $State.NewsJob.Handle.IsCompleted) { return }
    if ($env:PANTHEON_NEWS_AUTO -eq '0') { return }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.news -ne 'on') { return }
    $status = Get-PantheonNewsStatus -Settings $State.Settings -User $user -NowMs $now
    if (-not (@($status.feeds | Where-Object { $_.due }).Count -or $status.backfillDue)) { return }
    try { [void](Update-PantheonWorldState -Settings $State.Settings) } catch { }
    if (Start-PantheonNewsJob -State $State) { $w.handled = $false }
}

function Start-PantheonVideosJob {
    # (Plan 58) The Videos app: reads the followed channels that are due through the YouTube Data API with the
    # player's own key, in a background runspace (channels are read 20 s apart). One run at a time. Force = "Check now".
    param($State, [switch]$Force)
    if ($State.VideosJob -and -not $State.VideosJob.Handle.IsCompleted) { return $false }
    if ($State.VideosJob) { try { $State.VideosJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; step = 'Starting'; startedAt = (Get-PantheonNowMs); result = $null; problem = ''; done = 0; total = 0; first = 0 })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Box, $Force)
        try {
            Import-Module $ModulePath -Force
            $Box.result = Invoke-PantheonVideosStep -Settings $Settings -Force:$Force -Progress $Box
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Videos.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument([bool]$Force)
    $State.VideosJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Update-PantheonVideosWatch {
    # (Plan 58) Every 5 minutes: when a followed channel is due (read an hour or more ago, not waiting after a failure),
    # start a run. Off when the player switched the Videos checks off (videos = 'off'); PANTHEON_VIDEOS_AUTO=0 (tests).
    param($State)
    $now = Get-PantheonNowMs
    if (($now - $State.VideosWatchAt) -lt 300000) { return }
    $State.VideosWatchAt = $now
    if ($env:PANTHEON_VIDEOS_AUTO -eq '0') { return }
    if ((Get-PantheonUserSettings -Settings $State.Settings).videos -eq 'off') { return }
    if ($State.VideosJob -and -not $State.VideosJob.Handle.IsCompleted) { return }
    $store = Get-PantheonVideosStore -Settings $State.Settings
    if (-not @(Get-PantheonVideosDue -Settings $State.Settings -Store $store -NowMs $now).Count) { return }
    [void](Start-PantheonVideosJob -State $State)
}

# ---------- The background watch (R143) ----------
# While Pantheon runs, with the page open or closed: the world state is read every 5 minutes while phone alerts are
# on (else every 20), a new game build brings its game data down, and, with phone alerts on, Kairos's matches for
# the goals are worked out by the page's own rules (Pantheon.Watch.psm1, app/js/engine/watch.js) and each new one is
# sent to the phone once. PANTHEON_WATCH=off turns the watch off (tests drive it by hand).
$script:WatchEveryMs = 30000
$script:WatchRoundMs = 5 * 60000
$script:WatchWorldOnMs = 5 * 60000
$script:WatchDataRetryMs = 60 * 60000

function Get-PantheonWatchSignature {
    # What the watch list depends on: the game build, the current account's last import, the saved goals.
    param($State)
    $current = Get-PantheonCurrentData -Settings $State.Settings
    if (-not $current) { return $null }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    $acct = ''
    if ($user.account) {
        $a = @(Get-PantheonAccounts -Settings $State.Settings | Where-Object { $_.key -eq $user.account }) | Select-Object -First 1
        if ($a) { $acct = [string]$a.key + '@' + [string]$a.importedAt }
    }
    $goalsPath = Get-PantheonGoalsPath -Settings $State.Settings
    $goalsStamp = 0L
    if (Test-Path -LiteralPath $goalsPath -PathType Leaf) { $goalsStamp = (Get-Item -LiteralPath $goalsPath).LastWriteTimeUtc.Ticks }
    $raw = Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') $current.build) 'raw'
    # (s57) With the rotating shops' alerts on: the shop table in use (built on this PC, else the shipped one) too.
    $shopsTable = ''; $shopsStamp = ''
    $kairos = Get-PantheonKairos -Settings $State.Settings
    if ($kairos.phone.shops) {
        $own = Join-Path (Join-Path $State.Settings.DataRoot 'shops') 'shops.json'
        $shopsTable = $(if (Test-Path -LiteralPath $own -PathType Leaf) { $own } else { Join-Path $State.Settings.AppRoot 'data\wiki\shops.json' })
        if (Test-Path -LiteralPath $shopsTable -PathType Leaf) { $shopsStamp = [string](Get-Item -LiteralPath $shopsTable).LastWriteTimeUtc.Ticks } else { $shopsTable = '' }
    }
    return [pscustomobject]@{ text = "1|$($current.build)|$acct|$goalsStamp|shops:$shopsStamp"; raw = $raw; account = $(if ($acct) { $user.account } else { $null }); shopsTable = $shopsTable }
}

function Start-PantheonWatchListJob {
    # Works out the watch list in a background runspace (the game data takes a few seconds). One at a time.
    param($State, $Signature)
    if ($State.WatchJob -and -not $State.WatchJob.Handle.IsCompleted) { return $false }
    if ($State.WatchJob) { try { $State.WatchJob.Shell.Dispose() } catch { } }
    $inventory = ''
    if ($Signature.account) { $p = Get-PantheonAccountFile -Settings $State.Settings -Key $Signature.account -Name 'inventory.json'; if ($p) { $inventory = $p } }
    $goalsJson = ConvertTo-Json -InputObject @(Get-PantheonGoals -Settings $State.Settings) -Depth 6 -Compress
    # (data convergence, step 3) The account record, laid over the inventory as the page lays it, so the phone's list
    # and the page agree. None (the event log not made yet) or one that cannot be read: the copy as it is.
    $recordJson = ''; $copyAt = [long]0
    if ($inventory) {
        try {
            $rec = Get-PantheonAccountRecord -Settings $State.Settings -Key $Signature.account -DeFill ([string](Get-PantheonUserSettings -Settings $State.Settings).deFill)
            if ($rec) { $recordJson = ConvertTo-PantheonRecordJson $rec }
            $meta = Read-PantheonJsonFile -Path (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $State.Settings) $Signature.account) 'meta.json')
            if ($meta -and $null -ne $meta.PSObject.Properties['sourceTime'] -and $meta.sourceTime) { $copyAt = [long]$meta.sourceTime }
        } catch { $recordJson = ''; Write-Host ('Watch list: the account record could not be read, the copy is used as it is: ' + $_.Exception.Message) }
    }
    # (s57) the shop table and the standing table, for the rotating shops' part (only with that alert on)
    $shopsJson = ''
    if ($Signature.shopsTable) {
        try { $shopsJson = '{"table":' + [System.IO.File]::ReadAllText($Signature.shopsTable, $script:Utf8NoBom) + ',"config":' + [System.IO.File]::ReadAllText((Join-Path $State.Settings.AppRoot 'data\wiki\standing.json'), $script:Utf8NoBom) + '}' } catch { $shopsJson = '' }
    }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null; problem = ''; signature = $Signature.text })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $AppRoot, $RawDir, $Inventory, $GoalsJson, $OutPath, $Signature, $Box, $ShopsJson, $RecordJson, $CopyAt)
        try {
            Import-Module $ModulePath -Force
            $Box.result = Update-PantheonWatchList -AppRoot $AppRoot -RawDir $RawDir -InventoryPath $Inventory -GoalsJson $GoalsJson -OutPath $OutPath -Signature $Signature -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) -ShopsJson $ShopsJson -RecordJson $RecordJson -CopyAt $CopyAt
            $Box.state = $(if ($Box.result.ok) { 'done' } else { 'failed' })
            if (-not $Box.result.ok) { $Box.problem = $Box.result.problem }
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        [GC]::Collect()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')).AddArgument($State.Settings.AppRoot).AddArgument($Signature.raw).AddArgument($inventory).AddArgument($goalsJson).AddArgument((Get-PantheonWatchPath -Settings $State.Settings)).AddArgument($Signature.text).AddArgument($box).AddArgument($shopsJson).AddArgument($recordJson).AddArgument($copyAt)
    $State.WatchJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    $State.Watch.jobHandled = $false
    return $true
}

function Invoke-PantheonFoundryAlerts {
    # (s57, the owner: a red pip "when there's a new item to claim from the foundry", and the phone alert offered with it)
    # Each build in the account copy's PendingRecipes whose CompletionDate has passed is ready to claim (the account holds
    # no flag: it stays listed until claimed; seen in the game, s57): one phone alert each, once, when the Foundry alerts
    # are switched on. Runs from the helper's loop at most once a minute; only the saved inventory is read.
    param($State, [long]$NowMs)
    $kairos = Get-PantheonKairos -Settings $State.Settings
    if (-not ($kairos.phone.on -and $kairos.phone.topic -and $kairos.phone.foundry)) { return 0 }
    if (($NowMs - [long]$State.Watch.foundryAt) -lt 60000) { return 0 }
    $State.Watch.foundryAt = $NowMs
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if (-not $user.account) { return 0 }
    $path = Get-PantheonAccountFile -Settings $State.Settings -Key $user.account -Name 'inventory.json'
    if (-not $path) { return 0 }
    $inv = $null
    try { $inv = [System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json } catch { return 0 }
    $sent = 0
    foreach ($p in @($inv.PendingRecipes)) {
        if (-not $p -or -not $p.ItemType) { continue }
        $ms = 0L; $d = $p.CompletionDate
        if ($d -and $d.PSObject.Properties['$date']) { $x = $d.'$date'; if ($x -and $x.PSObject.Properties['$numberLong']) { [void][long]::TryParse([string]$x.'$numberLong', [ref]$ms) } else { [void][long]::TryParse([string]$x, [ref]$ms) } }
        if ($ms -le 0 -or $ms -gt $NowMs) { continue }
        $tail = ([string]$p.ItemType -split '/')[-1] -replace '[^A-Za-z0-9]', ''
        # (2026-12-15) The key had an at sign between the two, which no alert key may hold (Test-PantheonKairosAlertKey):
        # every build was passed over here and no Foundry alert ever went out. A colon now.
        $key = "foundry:${tail}:$ms"
        if (-not (Test-PantheonKairosAlertKey $key) -or (Test-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $NowMs)) { continue }
        # (2026-12-15) -creplace: the split at a capital letter ignored case and put a space between every two letters.
        $name = ($tail -replace 'Blueprint$', '' -creplace '([a-z])([A-Z])', '$1 $2').Trim()
        $why = Send-PantheonPhoneAlert -Settings $State.Settings -Topic $kairos.phone.topic -Text "Foundry: $name is ready to claim."
        if ($why) { break }   # not marked sent: the next round tries again
        Add-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $NowMs
        $sent++
    }
    return $sent
}

function Send-PantheonWatchLines {
    # (2026-12-15) The lines a round found, each sent to the phone once (the second half of Invoke-PantheonWatchRound
    # as it was). Returns @{ sent; problem }. -Kairos: the phone's setting as read for this round.
    param($State, $Kairos, $Lines, [long]$NowMs)
    $w = $State.Watch
    $sent = 0; $problem = ''
    foreach ($line in $Lines) {
        $key = [string]$line.key; $text = ([string]$line.text -replace '[\x00-\x1f]', ' ').Trim()
        if (-not (Test-PantheonKairosAlertKey $key) -or $text.Length -lt 1) { continue }
        if (Test-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $NowMs) { continue }
        if (-not $Kairos.phone.on -or -not $Kairos.phone.topic) { break }
        $why = Send-PantheonPhoneAlert -Settings $State.Settings -Topic $Kairos.phone.topic -Text $text
        if ($why) { $problem = "An alert was not sent ($why)"; break }   # not marked sent: the next round tries again
        Add-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $NowMs
        $sent++; $w.lastSentAt = $NowMs
    }
    return @{ sent = $sent; problem = $problem }
}

function Invoke-PantheonWatchRound {
    # Matches the world view against the stored watch list and sends each new line to the phone once.
    # Returns @{ found; sent; problem }. All of it on the caller's thread. The helper's own loop has the
    # working-out done in the background (Start-PantheonWorldJob) and only sends; both go through
    # Get-PantheonWatchFound (Pantheon.Watch) and Send-PantheonWatchLines.
    param($State, [long]$NowMs)
    $listPath = Get-PantheonWatchPath -Settings $State.Settings
    if (-not (Test-Path -LiteralPath $listPath -PathType Leaf)) { return @{ found = 0; sent = 0; problem = 'Your goals'' needs are not worked out yet' } }
    $kairos = Get-PantheonKairos -Settings $State.Settings
    $view = Get-PantheonWorldView -Path (Join-Path $State.Settings.DataRoot 'cache\worldstate.json')
    $r = Get-PantheonWatchFound -AppRoot $State.Settings.AppRoot -View $view -ListPath $listPath -Shops ([bool]$kairos.phone.shops) -AcrithisPath (Join-Path (Join-Path $State.Settings.DataRoot 'wiki') 'acrithis.json') -NowMs $NowMs
    if ($r.problem) { return @{ found = 0; sent = 0; problem = $r.problem } }
    $s = Send-PantheonWatchLines -State $State -Kairos $kairos -Lines $r.lines -NowMs $NowMs
    return @{ found = $r.found; sent = $s.sent; problem = $s.problem }
}

function Update-PantheonUpdaterWatch {
    # Plan 32 (s54): one step of seeing a Warframe update through, from the helper's loop. The work and its rules are
    # in Pantheon.Updater.psm1; here it is given the player's setting, the build the servers run (the world state the
    # helper already keeps; nothing is fetched for this) and where a notice goes: the tray icon's balloon and, where
    # phone alerts are set up, the phone.
    param($State)
    if ($env:PANTHEON_UPDATER -eq 'off' -or $env:PANTHEON_WATCH -eq 'off') { return }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    $world = Get-PantheonWorldStateMeta -Settings $State.Settings
    $build = ''; if ($world -and $world.ok) { $build = [string]$world.buildLabel }
    $notify = {
        param($text)
        Write-Host "Game updater: $text"
        if ($State.Tray) { $State.Tray.Box.BalloonTitle = 'Warframe update'; $State.Tray.Box.Balloon = [string]$text }
        try {
            $kairos = Get-PantheonKairos -Settings $State.Settings
            if ($kairos.phone.on -and $kairos.phone.topic) { [void](Send-PantheonPhoneAlert -Settings $State.Settings -Topic $kairos.phone.topic -Text ([string]$text)) }
        } catch { }
    }.GetNewClosure()
    $now = Get-PantheonNowMs
    # The window on top (Pantheon.UpdaterPanel.psm1): Stop task and Stay awake are acted on at once, and the minute
    # before the PC is put back to sleep ends on time, not at the next 15-second step.
    $stay = $false; $soon = $false; $answer = ''
    if ($State.UpdaterPanel) {
        $box = $State.UpdaterPanel.Box
        if ($box.Ended) { if ($box.Error) { Write-Host "Update window stopped: $($box.Error)" }; $State.UpdaterPanel = $null }
        else {
            if ($box.StopPressed) {
                $box.StopPressed = $false
                $stopped = Stop-PantheonUpdaterTask -Settings $State.Settings
                Write-Host "Game updater: $($stopped.note)"
                $soon = $true
            }
            if ($box.StayPressed) { $box.StayPressed = $false; $stay = $true; $soon = $true }
            if ($box.GoPressed) { $box.GoPressed = $false; $answer = 'go'; $soon = $true }
            if ($box.LaterPressed) { $box.LaterPressed = $false; $answer = 'later'; $soon = $true }
            if ([long]$box.CountdownTo -gt 0 -and ($now -ge [long]$box.CountdownTo -or ($now - [long]$State.UpdaterClock.at) -ge 2000)) { $soon = $true }
        }
    }
    if (-not $soon -and ($now - [long]$State.UpdaterClock.at) -lt 15000) { return }
    $State.UpdaterClock.at = $now
    $on = ($user.gameUpdater -eq 'on')
    # (s58) How long ago the servers' build was last read: a failed read keeps the last good copy and its time.
    $worldAge = -1L; if ($world -and $world.ok -and [long]$world.fetchedAt -gt 0) { $worldAge = [math]::Max(0L, $now - [long]$world.fetchedAt) }
    [void](Update-PantheonGameUpdater -Settings $State.Settings -On $on -WorldBuild $build -Notify $notify -Clock $null -Answer $answer -WorldAgeMs $worldAge)
    # Part 2: waking the PC for an update that is expected. The windows are the news watch's own (announced dates
    # and times in DE's posts; the usual hours are not woken for) and the player's own time.
    $wakeOn = ($on -and $user.gameUpdaterWake -eq 'on')
    $windows = @()
    if ($wakeOn) {
        try { $windows = @(Get-PantheonNewsWindows -Index @(Get-PantheonNewsIndex -Settings $State.Settings) -State (Get-PantheonNewsState -Settings $State.Settings) -NowMs $now) } catch { $windows = @() }
        $own = ConvertTo-PantheonWakeTime ([string]$user.gameUpdaterWakeAt)
        if ($own -gt 0) { $windows += [pscustomobject]@{ from = $own; to = $own + 3 * 3600000; reason = 'your time'; text = [string]$user.gameUpdaterWakeAt } }
    }
    $untilMinutes = 17 * 60
    if ([string]$user.gameUpdaterWakeUntil -match '^(\d{2}):(\d{2})$') { $untilMinutes = [int]$Matches[1] * 60 + [int]$Matches[2] }
    $rec = Update-PantheonUpdateWake -Settings $State.Settings -On $wakeOn -Windows $windows -WorldBuild $build -Notify $notify -StayAwake $stay -UntilMinutes $untilMinutes
    # What the window on top says now. Its thread is started the first time there is something to show
    # (PANTHEON_UPDATER_PANEL=off: never).
    $panel = Get-PantheonUpdaterPanel -Record (Get-PantheonUpdaterRecord -Settings $State.Settings)
    if ($panel.show -and -not $State.UpdaterPanel -and $env:PANTHEON_UPDATER_PANEL -ne 'off') {
        try { $State.UpdaterPanel = Start-PantheonUpdaterPanel } catch { Write-Host "No update window: $($_.Exception.Message)" }
    }
    if ($State.UpdaterPanel) {
        $box = $State.UpdaterPanel.Box
        $box.Line = [string]$panel.line; $box.CountdownTo = [long]$panel.countdownTo; $box.Step = [string]$panel.step; $box.Show = [bool]$panel.show
    }
    # While the PC is held awake for a window, the build the servers run is asked for every five minutes.
    if ($rec -and [long]$rec.awakeFor) { try { [void](Update-PantheonWorldState -Settings $State.Settings -MaxAgeMs 300000) } catch { } }
}

# (2026-12-15) The world state's fetch and the round's working-out, off the helper's own thread.
# The helper does one thing at a time. Every five minutes (phone alerts on) the background watch fetched the world
# state (0.3 to 0.4 s of waiting for the game's server), made the view of it (0.2 s) and matched that against the
# watch list in the JavaScript engine (0.07 s): 0.5 to 0.7 s in which the overlay over the game stood still
# (measured in the running helper, seven times in 33 minutes). Now a background runspace does those three things
# (Start-PantheonWorldJob) and the helper's thread takes the result in at the next pass of its loop, about a
# second later (Complete-PantheonWorldJob): it keeps and logs the fetch's answer exactly as Update-PantheonWorldState
# does, and sends the lines. Keeping, logging and sending stay on the helper's thread, so nothing is written from
# two places. The view made for a fetched world state is kept for the page (Get-PantheonWorldViewKept): its
# "/api/world" made the same view again at every ask, 0.2 s each.
# A world job that has not ended after this long is given up on (Complete-PantheonWorldJob). The fetch gives up
# after 15 s and the rest takes a second: two minutes are far more than a job that ends ever takes.
$script:WorldJobMaxMs = 120000

function Start-PantheonWatchDataJob {
    # A new game build (or data that failed before, once an hour): its game data comes down in the background.
    # (Step 2 of the background watch as it was; called when the kept world state is another one than before.)
    param($State, $Meta, [long]$NowMs)
    $w = $State.Watch
    if ($Meta -and $Meta.ok -and $env:PANTHEON_NO_AUTODATA -ne '1' -and ($NowMs - $w.dataTriedAt) -ge $script:WatchDataRetryMs) {
        if (-not ($State.DataJob -and -not $State.DataJob.Handle.IsCompleted)) {
            $status = Get-PantheonDataStatus -State $State
            if ($status.needsUpdate) {
                $w.dataTriedAt = $NowMs
                Write-Host 'Game data is older than the game: downloading in the background.'
                [void](Start-PantheonDataJob -State $State -BuildLabel $Meta.buildLabel)
            }
        }
    }
}

function Get-PantheonWorldFileStamp {
    # What tells one kept copy of the world state from another: its size and the moment it was written. '' when
    # there is none.
    param($Settings)
    try {
        $item = Get-Item -LiteralPath (Join-Path $Settings.DataRoot 'cache\worldstate.json') -ErrorAction Stop
        return ([string]$item.Length + '|' + [string]$item.LastWriteTimeUtc.Ticks)
    } catch { return '' }
}

function Get-PantheonWorldViewKept {
    # The view of the kept world state, worked out once for each copy of it.
    param($State)
    $stamp = Get-PantheonWorldFileStamp -Settings $State.Settings
    $kept = $State.WorldView
    if ($stamp -and $kept -and [string]$kept.stamp -ceq $stamp) { return $kept.view }
    $view = Get-PantheonWorldView -Path (Join-Path $State.Settings.DataRoot 'cache\worldstate.json')
    $State.WorldView = $(if ($stamp) { @{ stamp = $stamp; view = $view } } else { $null })
    return $view
}

function Start-PantheonWorldJob {
    # Starts the background runspace. One at a time; a finished one is taken in first (Complete-PantheonWorldJob).
    # -Asked: what Get-PantheonWorldStateDue gave when a fetch is due, else $null (no fetch).
    # -Round: 'always' (a round is due whatever the fetch brings), 'fetched' (a round only if the fetch changes what
    # is kept: a good answer, or any answer when no good copy is kept, as the loop's "the world state is another one
    # than before" was) or 'no'. -ListAt: the stored watch list's time, noted when the round is taken in.
    param($State, $Asked, [string]$Round = 'no', [long]$ListAt = 0, [long]$NowMs, [int]$TimeoutSec = 15)
    # Not while four jobs that were given up on still hang: whatever holds them would hold a fifth.
    if ($State.WorldJob -or $State.WorldJobsLeft.Count -ge 4) { return $false }
    $kairos = Get-PantheonKairos -Settings $State.Settings
    $source = ''; $keptOk = $false
    if ($Asked) { $source = [string]$Asked.source; $keptOk = [bool]($Asked.meta -and $Asked.meta.ok) }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = $NowMs; asked = $Asked; got = $null; round = $null; view = $null; viewOfFetch = $false; listAt = $ListAt; problem = '' })
    $shell = [powershell]::Create()
    $job = {
        param($KairosModule, $WatchModule, $Source, $TimeoutSec, $Round, $KeptOk, $AppRoot, $WorldPath, $ListPath, $Shops, $AcrithisPath, $NowMs, $Box)
        try {
            Import-Module $KairosModule -Force
            Import-Module $WatchModule -Force
            $text = ''
            if ($Source) {
                $got = Read-PantheonWorldSource -Source $Source -TimeoutSec $TimeoutSec
                $Box.got = $got
                # the helper keeps only an answer with a build label (Save-PantheonWorldStateAnswer): the same test
                if ($got.text -and [regex]::IsMatch([string]$got.text, '"BuildLabel"\s*:\s*"([^"]{1,200})"')) { $text = [string]$got.text }
            }
            $view = $null
            if ($text) { $view = Get-PantheonWorldView -Text $text; $Box.view = $view; $Box.viewOfFetch = $true }
            if ($Round -eq 'always' -or ($Round -eq 'fetched' -and $Source -and ($text -or -not $KeptOk))) {
                if (-not $text) { $view = Get-PantheonWorldView -Path $WorldPath }
                $Box.round = Get-PantheonWatchFound -AppRoot $AppRoot -View $view -ListPath $ListPath -Shops ([bool]$Shops) -AcrithisPath $AcrithisPath -NowMs $NowMs
            }
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Kairos.psm1')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')).AddArgument($source).AddArgument($TimeoutSec).AddArgument($Round).AddArgument($keptOk).AddArgument($State.Settings.AppRoot).AddArgument((Join-Path $State.Settings.DataRoot 'cache\worldstate.json')).AddArgument((Get-PantheonWatchPath -Settings $State.Settings)).AddArgument([bool]$kairos.phone.shops).AddArgument((Join-Path (Join-Path $State.Settings.DataRoot 'wiki') 'acrithis.json')).AddArgument($NowMs).AddArgument($box)
    if ($source) { $script:WorldFetchBusy = $true }
    $State.WorldJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Complete-PantheonWorldJob {
    # Takes a finished world job in, on the helper's own thread. $false while there is none or it still runs.
    # The fetch's answer is kept and logged as Update-PantheonWorldState does it; when the kept world state is
    # another one than before, a new build's game data is asked for and the view the job made is kept for the page;
    # the round's lines are sent and the round noted as the loop noted it.
    # A job that has not ended after two minutes is given up on. (A server that begins its answer and never
    # finishes it: the fetch's time limit is for the answer's beginning only. On the helper's own thread such a
    # fetch held everything up for minutes.) It is told to stop and let go of when it has; what it got until then
    # is taken in, and a fetch without an answer is logged as a failed one, so that its source is left alone for a
    # while like after any fetch that took long to fail.
    param($State)
    if ($State.WorldJobsLeft.Count) {
        foreach ($left in @($State.WorldJobsLeft)) { if ($left.Handle.IsCompleted) { try { $left.Shell.Dispose() } catch { }; [void]$State.WorldJobsLeft.Remove($left) } }
    }
    $job = $State.WorldJob
    if (-not $job) { return $false }
    $box = $job.Box
    $w = $State.Watch
    $ended = [bool]$job.Handle.IsCompleted
    $ranMs = (Get-PantheonNowMs) - [long]$box.startedAt
    if (-not $ended -and $ranMs -lt $script:WorldJobMaxMs) { return $false }
    $State.WorldJob = $null
    $got = $box.got
    try {
        if ($ended) { try { $job.Shell.Dispose() } catch { } }
        else {
            try { [void]$job.Shell.BeginStop($null, $null) } catch { }
            [void]$State.WorldJobsLeft.Add($job)
            if ($box.asked -and -not $got) { $got = @{ text = $null; problem = ('No answer in ' + [int]($ranMs / 1000) + ' s'); tookMs = $ranMs } }
        }
        if ($got) {
            # A fetch someone forced in the meantime is the later one: this answer is dropped, and its round with it.
            $keptNow = Get-PantheonWorldStateMeta -Settings $State.Settings
            if ($keptNow -and $keptNow.ok -and [long]$keptNow.fetchedAt -gt [long]$box.asked.nowMs) { return $true }
            $meta = Save-PantheonWorldStateAnswer -Settings $State.Settings -Asked $box.asked -Got $got
            $fetchedAt = 0L; if ($meta -and $meta.PSObject.Properties['fetchedAt']) { $fetchedAt = [long]$meta.fetchedAt }
            if ($fetchedAt -ne $w.worldAt) {
                $w.worldAt = $fetchedAt
                Start-PantheonWatchDataJob -State $State -Meta $meta -NowMs (Get-PantheonNowMs)
                if ($meta.ok -and $box.viewOfFetch) {
                    $stamp = Get-PantheonWorldFileStamp -Settings $State.Settings
                    $State.WorldView = $(if ($stamp) { @{ stamp = $stamp; view = $box.view } } else { $null })
                }
            }
        }
        if (-not $ended -or $box.state -ne 'done') {
            $w.lastRound = [long]$box.startedAt
            $w.problem = 'The check failed: ' + $(if ($ended) { [string]$box.problem } else { 'it did not end in ' + [int]($ranMs / 1000) + ' s' })
            Write-Host "Background watch: $($w.problem)"
            return $true
        }
        if ($box.round) {
            $found = $box.round
            $sent = 0; $problem = [string]$found.problem
            if (-not $problem) {
                $s = Send-PantheonWatchLines -State $State -Kairos (Get-PantheonKairos -Settings $State.Settings) -Lines $found.lines -NowMs ([long]$box.startedAt)
                $sent = $s.sent; $problem = [string]$s.problem
            }
            $w.lastRound = [long]$box.startedAt; $w.lastFound = [int]$found.found; $w.roundListAt = [long]$box.listAt
            if ($sent) { Write-Host "Background watch: $sent phone alert(s) sent." }
            if ($problem) { $w.problem = $problem } elseif ($w.problem -notlike 'Working out*') { $w.problem = '' }
        }
        return $true
    } catch {
        $w.lastRound = [long]$box.startedAt
        $w.problem = 'The check failed: ' + $_.Exception.Message
        Write-Host "Background watch: $($w.problem)"
        return $true
    } finally {
        if ($box.asked) { $script:WorldFetchBusy = $false }
    }
}

function Update-PantheonBackgroundWatch {
    # Every 30 s from the helper's loop. Cheap unless something is due. A finished world job is taken in at every
    # pass of the loop (so its alerts go out as soon as it has ended, not at the next round).
    param($State)
    [void](Complete-PantheonWorldJob -State $State)
    $now = Get-PantheonNowMs
    $w = $State.Watch
    if (($now - $w.checkedAt) -lt $script:WatchEveryMs) { return }
    $w.checkedAt = $now
    if ($State.WatchJob -and $State.WatchJob.Handle.IsCompleted -and -not $w.jobHandled) {
        $w.jobHandled = $true
        $box = $State.WatchJob.Box
        if ($box.state -eq 'done') { $w.problem = ''; $w.failedSignature = '' }
        else { $w.problem = 'Working out your goals'' needs failed: ' + $box.problem; $w.failedSignature = $box.signature; Write-Host "Background watch: $($w.problem)" }
        try { $State.WatchJob.Shell.Dispose() } catch { }
        $State.WatchJob = $null
    }
    if ($env:PANTHEON_WATCH -eq 'off') { return }
    Invoke-PantheonWatchPass -State $State -NowMs $now
}

function Invoke-PantheonWatchPass {
    # What the background watch does when its 30 s have passed (-NowMs: the moment of the pass). Apart from the
    # gate above so that the checks can run a pass: they keep the watch itself switched off (PANTHEON_WATCH).
    param($State, [long]$NowMs)
    $now = $NowMs
    $w = $State.Watch
    $kairos = Get-PantheonKairos -Settings $State.Settings
    $on = [bool]($kairos.phone.on -and $kairos.phone.topic)
    $w.on = $on
    # 1. The world state: every 5 minutes while phone alerts are on, else a minute before the usual 20 (so that the
    #    fetch is made in the background here and not by whoever asks at 20 minutes, on the helper's thread). Only
    #    asked about here; the fetch is started at the end of this round (Start-PantheonWorldJob).
    $asked = Get-PantheonWorldStateDue -Settings $State.Settings -MaxAgeMs $(if ($on) { $script:WatchWorldOnMs } else { $script:WorldStateMaxAgeMs - 60000 })
    $meta = $asked.meta
    $fetchedAt = 0L; if ($meta -and $meta.PSObject.Properties['fetchedAt']) { $fetchedAt = [long]$meta.fetchedAt }
    $worldChanged = ($fetchedAt -ne $w.worldAt)   # someone else fetched it (the page, a button), or a try just failed
    $w.worldAt = $fetchedAt
    # 2. A new game build (or data that failed before, once an hour): its game data comes down in the background.
    if ($worldChanged) { Start-PantheonWatchDataJob -State $State -Meta $meta -NowMs $now }
    $round = 'no'; $listAt = 0L
    try {
        if (-not $on) { return }
        # (s57) Foundry items ready to claim (their own switch; needs no game data or goals)
        try { $f = Invoke-PantheonFoundryAlerts -State $State -NowMs $now; if ($f) { Write-Host "Foundry: $f phone alert(s) sent." } } catch { }
        # 3. The watch list, worked out again when the game data, the account or the goals changed.
        $sig = Get-PantheonWatchSignature -State $State
        if (-not $sig) { $w.problem = 'No game data yet'; return }
        $stored = Get-PantheonWatchList -Settings $State.Settings
        $storedSig = ''; $storedAt = 0L
        if ($stored -and $stored.PSObject.Properties['signature']) { $storedSig = [string]$stored.signature; $storedAt = [long]$stored.at }
        if ($storedSig -ne $sig.text -and $w.failedSignature -ne $sig.text) { [void](Start-PantheonWatchListJob -State $State -Signature $sig) }
        if (-not $stored) { return }
        # 4. The round: on a new world state or watch list, else every 5 minutes.
        $listAt = $storedAt
        $round = 'fetched'
        if ($worldChanged -or $storedAt -ne $w.roundListAt -or ($now - $w.lastRound) -ge $script:WatchRoundMs) { $round = 'always' }
    } finally {
        if (($asked.due -or $round -eq 'always') -and -not $State.WorldJob) {
            try { [void](Start-PantheonWorldJob -State $State -Asked $(if ($asked.due) { $asked } else { $null }) -Round $round -ListAt $listAt -NowMs $now) }
            catch { $script:WorldFetchBusy = $false; $w.problem = 'The check failed: ' + $_.Exception.Message; Write-Host "Background watch: $($w.problem)" }
        }
    }
}

function Update-PantheonTrayState {
    # From the helper's loop: acts on what was chosen in the tray (Quit, Phone alerts) and keeps its tip current.
    param($State)
    $box = $State.Tray.Box
    if ($box.Ended) { if ($box.Error) { Write-Host "Tray icon stopped: $($box.Error)" }; if ($State.Tray.Hidden) { [void][Pantheon.HelperWindow]::Set($true, $false) }; $State.Tray = $null; return }
    if ($box.Quit) { Write-Host 'Quit was chosen in the tray: stopping.'; $State.Running = $false; return }
    $now = Get-PantheonNowMs
    $toggle = [bool]$box.ToggleAlerts
    if (-not $toggle -and ($now - $State.Watch.trayAt) -lt 5000) { return }
    $State.Watch.trayAt = $now
    $phone = (Get-PantheonKairos -Settings $State.Settings).phone
    if ($toggle) {
        $box.ToggleAlerts = $false
        if ($phone.topic) {
            $r = Set-PantheonKairosPhone -Settings $State.Settings -On (-not $phone.on) -Topic $phone.topic
            if ($r.ok) { $phone = $r.state.phone; $State.Watch.checkedAt = 0L; Write-Host "Phone alerts switched $(if ($phone.on) { 'on' } else { 'off' }) from the tray." }
        }
    }
    $box.AlertsReady = [bool]$phone.topic
    $box.AlertsOn = [bool]($phone.on -and $phone.topic)
    $w = $State.Watch
    $tip = $(if ($State.PSObject.Properties['AppName'] -and $State.AppName) { [string]$State.AppName } else { 'Pantheon' }) + ': phone alerts ' + $(if ($box.AlertsOn) { 'on' } else { 'off' })
    if ($box.AlertsOn -and $w.lastRound) { $tip += ', checked ' + [int][Math]::Floor(($now - $w.lastRound) / 60000) + ' min ago' }
    $box.Tip = $tip
}

function Get-PantheonWindowStatus {
    # Plan 25, for the Settings page: how Pantheon opened on this start, and why when it is not its own window.
    param($State)
    return [ordered]@{
        mode  = [string]$State.WindowPlan.mode
        why   = [string]$State.WindowPlan.why
        open  = [bool]($State.Window -and -not $State.Window.Box.Hidden)
        shows = [int]$State.WindowShows
    }
}

function Open-PantheonPage {
    # "Open Pantheon" (the tray, or Pantheon started again while it runs): the own window comes to the front; without
    # one, the page opens in the browser. A test or stand-in (NoBrowser) opens nothing and only counts the ask.
    param($State)
    $State.WindowShows = [int]$State.WindowShows + 1
    if ($State.Window) { $State.Window.Box.Show = $true; return 'window' }
    if (-not $State.Settings.NoBrowser) { Start-Process "$($State.Origin)/"; return 'browser' }
    return 'none'
}

function Update-PantheonWindowState {
    # From the helper's loop (plan 25): acts on the window being closed, keeps its place and text size on file, and
    # passes on an "open" asked from the tray or from a second start.
    param($State)
    if ($State.ShowEvent) { try { if ($State.ShowEvent.WaitOne(0)) { [void](Open-PantheonPage -State $State) } } catch { } }
    if ($State.Tray -and $State.Tray.Box.OpenWindow) { $State.Tray.Box.OpenWindow = $false; [void](Open-PantheonPage -State $State) }
    if (-not $State.Window) { return }
    $box = $State.Window.Box
    if ($box.PlaceChanged) {
        $box.PlaceChanged = $false
        try { [void](Save-PantheonWindowPlace -Settings $State.Settings -Place $box.Place) } catch { Write-Host "Window place: $($_.Exception.Message)" }
    }
    $zoomUser = [int]$box.ZoomUser
    if ($zoomUser -ge 50 -and $zoomUser -le 300) {
        # The text size was changed in the window itself (Ctrl and the mouse wheel): keep it.
        $box.ZoomUser = 0
        try { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ textSize = $zoomUser } } catch { }
    }
    if ($box.Closed) {
        Write-Host 'Pantheon''s window was closed: stopping. (Settings has "Keep Pantheon running in the background".)'
        $State.Running = $false
        return
    }
    if ($box.Ended) {
        # The window ended by itself (an error): Pantheon goes on in the browser rather than leaving nothing to see.
        $why = $(if ($box.Error) { [string]$box.Error } else { 'it stopped' })
        Write-Host "Pantheon's window stopped: $why"
        try { Stop-PantheonWindow -Window $State.Window } catch { }
        $State.Window = $null
        if ($State.Tray) { $State.Tray.Box.WindowMode = $false }
        $State.WindowPlan = [ordered]@{ mode = 'browser'; why = "Pantheon's own window stopped ($why), so it went on in your browser." }
        if (-not $State.Settings.NoBrowser) { Start-Process "$($State.Origin)/" }
    }
}

function Get-PantheonWatchStatus {
    param($State)
    $w = $State.Watch
    $stored = Get-PantheonWatchList -Settings $State.Settings
    return [ordered]@{
        on         = [bool]$w.on
        lastRound  = $(if ($w.lastRound) { $w.lastRound } else { $null })
        lastFound  = $w.lastFound
        lastSentAt = $(if ($w.lastSentAt) { $w.lastSentAt } else { $null })
        listAt     = $(if ($stored -and $stored.PSObject.Properties['at']) { [long]$stored.at } else { $null })
        listWanted = $(if ($stored -and $stored.PSObject.Properties['list']) { @($stored.list.wanted).Count } else { $null })
        account    = $(if ($stored -and $stored.PSObject.Properties['account']) { [bool]$stored.account } else { $null })
        working    = [bool]($State.WatchJob -and -not $State.WatchJob.Handle.IsCompleted)
        tray       = [bool]$State.Tray
        problem    = $w.problem
    }
}

function Set-PantheonIconEverywhere {
    # Session 6: a new icon style goes to the tray at once and to every existing Pantheon shortcut.
    param($State, [string]$Style)
    if ($State.Tray) { $State.Tray.Box.IconPath = Get-PantheonIconPath -Settings $State.Settings -Style $Style }
    if ($State.Window) { $State.Window.Box.IconPath = Get-PantheonIconPath -Settings $State.Settings -Style $Style }
    try { [void](Set-PantheonShortcutIcons -Settings $State.Settings -Style $Style) } catch { Write-Host "Shortcut icons: $($_.Exception.Message)" }
}

function Invoke-PantheonMakeShortcuts {
    # Makes the Desktop and Start menu shortcuts with the chosen icon and notes when (the first-start step reads it).
    param($State)
    $user = Get-PantheonUserSettings -Settings $State.Settings
    $made = New-PantheonShortcuts -Settings $State.Settings -Style $user.icon
    Save-PantheonUserSettings -Settings $State.Settings -Changes @{ shortcutsAt = (Get-PantheonNowMs) }
    return $made
}

function Test-PantheonFirstShortcutsAllowed {
    # A player's own Pantheon (no PANTHEON_HOME) may; a test or stand-in only with both shortcut folders overridden.
    if (-not $env:PANTHEON_HOME) { return $true }
    return [bool]($env:PANTHEON_SHORTCUT_DESKTOP -and $env:PANTHEON_SHORTCUT_STARTMENU)
}

function Invoke-PantheonFirstShortcuts {
    # On a start with no shortcuts made yet, make them once. A helper with its data elsewhere (a test or a stand-in,
    # PANTHEON_HOME set) only does this when its shortcut folders are overridden too, so it never touches the real ones.
    param($State)
    if ($State.Settings.DryRun -or -not (Test-PantheonFirstShortcutsAllowed)) { return $null }
    if ((Get-PantheonUserSettings -Settings $State.Settings).shortcutsAt) { return $null }
    $made = Invoke-PantheonMakeShortcuts -State $State
    if (@($made.made).Count) { Write-Host "Made Pantheon shortcuts: $(@($made.made) -join ', ') (Settings > Icon and shortcuts)." }
    foreach ($p in @($made.problems)) { Write-Host "Shortcut not made: $p" }
    return $made
}

function Test-PantheonAlreadyRunning {
    # True when a Pantheon page already answers at this address (a shortcut clicked while Pantheon runs).
    param([string]$Url)
    try {
        $request = [System.Net.WebRequest]::Create($Url)
        $request.Timeout = 3000
        $request.Proxy = $null
        $answer = $request.GetResponse()
        try { $reader = New-Object System.IO.StreamReader($answer.GetResponseStream()); $page = $reader.ReadToEnd() } finally { $answer.Close() }
        return ($page -match '<title>Pantheon</title>')
    } catch { return $false }
}

function Invoke-PantheonApi {
    param($Context, $State, [string]$Path)
    $request = $Context.Request
    $response = $Context.Response
    # (helper review H6) -cne: the token is matched exactly, letter case too.
    if ($request.Headers['X-Pantheon-Token'] -cne $State.Token) {
        Send-PantheonJson -Response $response -Status 401 -Data @{ error = 'Missing or wrong session token' }
        return
    }
    switch ($Path) {
        '/api/status' {
            $world = Update-PantheonWorldState -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{
                version     = $script:PantheonVersion
                startedAt   = $State.StartedAt
                now         = (Get-PantheonNowMs)
                gameBuild   = $world.buildLabel
                worldOk     = [bool]$world.ok
                worldAt     = $world.fetchedAt
                worldSource = $(if ($world.source -match '^https?://') { 'online' } else { 'file' })
                problem     = $world.problem
                package     = $(if ($pkg = Get-PantheonPackageInfo -Settings $State.Settings) { [ordered]@{ version = $pkg.version; needs = $pkg.needs; builtAt = $pkg.builtAt; testedChecks = $pkg.testedChecks } } else { $null })
            })
        }
        '/api/updater' {
            # Plan 32: what the game updater did last (its record), the build installed here and the one the servers
            # run. Reads the game's logs' build lines only; starts nothing.
            $rec = Get-PantheonUpdaterRecord -Settings $State.Settings
            $world = Get-PantheonWorldStateMeta -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{
                setting = (Get-PantheonUserSettings -Settings $State.Settings).gameUpdater
                active = ($env:PANTHEON_UPDATER -ne 'off' -and $env:PANTHEON_WATCH -ne 'off')
                phase = [string]$rec.phase; note = [string]$rec.note; noteAt = [long]$rec.noteAt
                installedBuild = (ConvertTo-PantheonBuildStamp (Get-PantheonInstalledBuild)); worldBuild = $(if ($world -and $world.ok) { ConvertTo-PantheonBuildStamp ([string]$world.buildLabel) } else { '' })
                log = @($rec.log | Select-Object -Last 10)
                wake = [ordered]@{ setting = (Get-PantheonUserSettings -Settings $State.Settings).gameUpdaterWake; when = [string](Get-PantheonUserSettings -Settings $State.Settings).gameUpdaterWakeAt
                    plan = $rec.wakePlan; taskAt = [long]$rec.wakeTaskAt; holding = ([long]$rec.awakeFor -gt 0); problem = [string]$rec.wakeProblem }
            })
        }
        '/api/integrity' {
            Send-PantheonJson -Response $response -Status 200 -Data (Test-PantheonIntegrity -Settings $State.Settings)
        }
        '/api/settings' {
            if ($request.HttpMethod -eq 'GET') {
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ settings = (Get-PantheonUserSettings -Settings $State.Settings); themes = $script:Themes; motionModes = $script:MotionModes; icons = @(Get-PantheonIconStyles); window = (Get-PantheonWindowStatus -State $State) })
                return
            }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $changes = @{}
            foreach ($p in $body.PSObject.Properties) {
                switch ($p.Name) {
                    'theme' { if ($script:Themes -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown theme' }; return }; $changes.theme = [string]$p.Value }
                    'motion' { if ($script:MotionModes -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown motion setting' }; return }; $changes.motion = [string]$p.Value }
                    'gameLook' { if ($script:GameLooks -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown game screen look' }; return }; $changes.gameLook = [string]$p.Value }
                    'fxRate' { if ($script:FxRates -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown effects rate' }; return }; $changes.fxRate = [string]$p.Value }
                    'fxPause' { if ($script:FxPauses -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.fxPause = [string]$p.Value }
                    'stageScale' { if ($script:StageScales -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown screen scaling' }; return }; $changes.stageScale = [string]$p.Value }
                    'layout' { if ($script:Layouts -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use desktop or pages' }; return }; $changes.layout = [string]$p.Value }
                    'desktop' {
                        # The desktop's layout: a JSON object as text, 16 000 characters at most.
                        $okDesk = $p.Value -is [string] -and $p.Value.Length -le 16000
                        if ($okDesk) { try { $okDesk = (ConvertFrom-Json -InputObject $p.Value) -is [System.Management.Automation.PSCustomObject] } catch { $okDesk = $false } }
                        if (-not $okDesk) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Not a desktop layout' }; return }
                        $changes.desktop = [string]$p.Value
                    }
                    'home' {
                        # (Plan 57) Home's widgets: a JSON object as text, 8000 characters at most.
                        $okHome = $p.Value -is [string] -and $p.Value.Length -le 8000
                        if ($okHome) { try { $okHome = (ConvertFrom-Json -InputObject $p.Value) -is [System.Management.Automation.PSCustomObject] } catch { $okHome = $false } }
                        if (-not $okHome) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Not a Home layout' }; return }
                        $changes.home = [string]$p.Value
                    }
                    'alecaframe' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.alecaframe = [string]$p.Value }
                    'eelog' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.eelog = [string]$p.Value }
                    { $_ -eq 'deCheck' -or $_ -eq 'deFill' } { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes[$p.Name] = [string]$p.Value }
                    'locale' {
                        # (normalise step 8) '' (this PC's) or a language tag such as en-US or de-DE.
                        if ($p.Value -isnot [string] -or $p.Value -cnotmatch $script:LocalePattern) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use a language tag such as en-US, or nothing for this PC''s' }; return }
                        $changes.locale = [string]$p.Value
                    }
                    'deCheckMinutes' {
                        # (2026-12-19, asked: "no more than 1.5 hour intervals") The profile read interval: 90 to 1440 minutes.
                        if (-not (Test-PantheonDeCheckMinutes $p.Value)) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use a whole number of minutes from 90 (1.5 hours) to 1440 (24 hours)' }; return }
                        $changes.deCheckMinutes = [int][string]$p.Value
                    }
                    'icon' { if ((Get-PantheonIconStyles) -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown icon' }; return }; $changes.icon = [string]$p.Value }
                    { $_ -eq 'news' -or $_ -eq 'newsAlerts' -or $_ -eq 'newsBrowser' -or $_ -eq 'videos' } { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes[$p.Name] = [string]$p.Value }
                    'videosPageSize' { if ($script:VideosPageSizes -notcontains [string]$p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use 10, 25, 50 or 100' }; return }; $changes.videosPageSize = [int][string]$p.Value }
                    { $_ -eq 'newsBackfillMonths' -or $_ -eq 'newsRegularHours' -or $_ -eq 'newsAnticipationMinutes' } {
                        $limits = @{ newsBackfillMonths = @(0, 60); newsRegularHours = @(1, 48); newsAnticipationMinutes = @(10, 60) }[$p.Name]
                        if ([string]$p.Value -notmatch '^\d{1,3}$' -or [int]$p.Value -lt $limits[0] -or [int]$p.Value -gt $limits[1]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = "Use a whole number from $($limits[0]) to $($limits[1])" }; return }
                        $changes[$p.Name] = [int]$p.Value
                    }
                    'account' {
                        if (-not (@(Get-PantheonAccounts -Settings $State.Settings) | Where-Object { $_.key -eq [string]$p.Value })) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown account' }; return }
                        $changes.account = [string]$p.Value
                    }
                    'invigorationLookup' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.invigorationLookup = [string]$p.Value }
                    'liveExtras' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveExtras = [string]$p.Value }
                    'liveOverlay' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveOverlay = [string]$p.Value }
                    'liveTrail' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveTrail = [string]$p.Value }
                    'liveTrailBand' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveTrailBand = [string]$p.Value }
                    'liveTrailColour' { if ($script:TrailColours -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown colour' }; return }; $changes.liveTrailColour = [string]$p.Value }
                    'liveScreen' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveScreen = [string]$p.Value }
                    'lookCutout' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.lookCutout = [string]$p.Value }
                    'cephalonModel' {
                        if ($p.Value -isnot [string] -or ($p.Value -ne '' -and -not (Test-PantheonCephalonModelName $p.Value))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Not a model name' }; return }
                        $changes.cephalonModel = [string]$p.Value
                    }
                    'keep' {
                        $list = @($p.Value)
                        if ($list.Count -gt 300 -or @($list | Where-Object { $_ -isnot [string] -or $_.Length -lt 1 -or $_.Length -gt 80 -or $_ -match '[<>]' }).Count) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Keep-rules are up to 300 plain names' }; return }
                        $changes.keep = @($list | Select-Object -Unique)
                    }
                    { $_ -eq 'ownWindow' -or $_ -eq 'keepRunning' -or $_ -eq 'wikiData' -or $_ -eq 'cephalon' -or $_ -eq 'marketPrices' -or $_ -eq 'gameUpdater' -or $_ -eq 'gameUpdaterWake' -or $_ -eq 'appUpdateCheck' -or $_ -eq 'appAutoUpdate' } { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes[$p.Name] = [string]$p.Value }
                    'gameUpdaterWakeAt' { if ([string]$p.Value -notmatch '^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2})?$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use a date and time like 2026-12-09 11:00, or nothing' }; return }; $changes.gameUpdaterWakeAt = [string]$p.Value }
                    'gameUpdaterWakeUntil' { if ([string]$p.Value -notmatch '^([01]\d|2[0-3]):[0-5]\d$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use a time of day like 17:00' }; return }; $changes.gameUpdaterWakeUntil = [string]$p.Value }
                    'textSize' {
                        if ([string]$p.Value -notmatch '^\d{2,3}$' -or [int]$p.Value -lt 50 -or [int]$p.Value -gt 300) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use a whole number from 50 to 300' }; return }
                        $changes.textSize = [int]$p.Value
                    }
                    'invigorationName' {
                        # The in-game name to ask browse.wf with ('' = take it from the public profile). Letters, digits, dot, underscore, dash.
                        if ($p.Value -isnot [string] -or ($p.Value -ne '' -and -not (ConvertTo-PantheonInvigorationName -Value $p.Value))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'A name is 4 to 24 letters, digits, dots, underscores or dashes' }; return }
                        $changes.invigorationName = (ConvertTo-PantheonInvigorationName -Value $p.Value)
                    }
                    'boosters' {
                        # s47: the player's own boosters, the whole list each time (the page drops the ones that ran out).
                        $own = ConvertTo-PantheonBoosters -Value $p.Value
                        if (-not $own.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Boosters are a list of at most ten, each with a known kind, a start and an end' }; return }
                        $changes.boosters = @($own.list)
                    }
                    'siteBrowser' {
                        # (2026-12-19) The site browser's list, the whole list each time (add, remove, reorder, restore defaults).
                        $sites = ConvertTo-PantheonSiteList -Value $p.Value
                        if (-not $sites.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $sites.error }; return }
                        $changes.siteBrowser = @($sites.list)
                    }
                    default { Send-PantheonJson -Response $response -Status 400 -Data @{ error = "Unknown setting '$($p.Name)'" }; return }
                }
            }
            Save-PantheonUserSettings -Settings $State.Settings -Changes $changes
            if ($changes.ContainsKey('icon')) { Set-PantheonIconEverywhere -State $State -Style $changes.icon }
            if ($changes.ContainsKey('siteBrowser')) { Update-PantheonSiteBrowserSites -State $State -Sites $changes.siteBrowser }
            if ($State.Window) {
                # Plan 25: the open window follows the close rule and the text size at once.
                $after = Get-PantheonUserSettings -Settings $State.Settings
                $State.Window.Box.KeepRunning = ((Get-PantheonCloseAction -User $after -HasTray ([bool]$State.Tray)) -eq 'hide')
                $State.Window.Box.Zoom = [int]$after.textSize
            }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ settings = (Get-PantheonUserSettings -Settings $State.Settings); window = (Get-PantheonWindowStatus -State $State) })
        }
        '/api/sitebrowser' {
            # (2026-12-19) The site browser: its list, the owner's defaults, and whether its window is open or can open.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            $sbSites = @((Get-PantheonUserSettings -Settings $State.Settings).siteBrowser)
            # Iris's view inside Pantheon's window gets the list and folders now (nothing of it runs before this ask).
            $sbIris = Get-PantheonIrisBox -State $State
            if ($sbIris -and -not $sbIris.Configured) { try { [void](Set-PantheonIrisConfig -State $State -Sites $sbSites) } catch { Write-Host "Iris: $($_.Exception.Message)" } }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ sites = $sbSites; defaults = @(Get-PantheonSiteDefaults); status = (Get-PantheonSiteBrowserStatus -State $State) })
        }
        '/api/sitebrowser/mode' {
            # (2026-12-19) Where Iris shows the sites: { mode: 'inside' } (its own window in Pantheon) or 'window'.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 1024 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Set-PantheonSiteBrowserMode -Settings $State.Settings -Mode (Get-PantheonBodyField -Body $body -Name 'mode'))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'The mode is inside or window' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; status = (Get-PantheonSiteBrowserStatus -State $State) })
        }
        '/api/sitebrowser/popout' {
            # (2026-12-19) "Pop out" in Iris: { urls } (its tabs, each checked against the list again) open in the
            # separate window. The page has let go of its own view first. Tests: opens nothing.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 65536 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $askProp = $body.PSObject.Properties['urls']   # (not Get-PantheonBodyField: a list of one would come back as its one address)
            $askUrls = $null; if ($askProp) { $askUrls = $askProp.Value }
            if ($null -ne $askUrls -and $askUrls -isnot [array]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'The addresses are a list' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $askSel = Get-PantheonBodyField -Body $body -Name 'sel'   # (Iris check) the tab chosen in Iris, shown first in the window
            $selAt = $(if ($askSel -is [int] -and $askSel -ge 0 -and $askSel -lt 20) { [int]$askSel } else { -1 })
            $popped = Invoke-PantheonSiteBrowserPopOut -State $State -Sites $user.siteBrowser -Urls @($askUrls) -IconPath (Get-PantheonIconPath -Settings $State.Settings -Style $user.icon) -Select $selAt
            Send-PantheonJson -Response $response -Status $(if ($popped.ok) { 200 } else { 400 }) -Data ([ordered]@{ ok = $popped.ok; action = $popped.action; dry = $popped.dry; error = $popped.error; urls = @($popped.urls); status = (Get-PantheonSiteBrowserStatus -State $State) })
        }
        '/api/sitebrowser/bringback' {
            # (2026-12-19) "Bring it back": the separate window closes and its pages (checked again) are handed to Iris.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $back = Invoke-PantheonSiteBrowserBringBack -State $State -Sites (Get-PantheonUserSettings -Settings $State.Settings).siteBrowser
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $back.ok; urls = @($back.urls); sel = $(if ($back.Contains('sel')) { [int]$back.sel } else { 0 }); dry = $back.dry; closed = $back.closed; status = (Get-PantheonSiteBrowserStatus -State $State) })
        }
        '/api/sitebrowser/open' {
            # Opens the window, or brings it to the front (with { url } in a new tab: a listed site only). Tests: opens nothing.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 8192 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $askUrl = Get-PantheonBodyField -Body $body -Name 'url'
            if ($null -ne $askUrl -and $askUrl -isnot [string]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'The address is text' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $opened = Invoke-PantheonSiteBrowserOpen -State $State -Sites $user.siteBrowser -Url ([string]$askUrl) -IconPath (Get-PantheonIconPath -Settings $State.Settings -Style $user.icon)
            Send-PantheonJson -Response $response -Status $(if ($opened.ok) { 200 } else { 400 }) -Data ([ordered]@{ ok = $opened.ok; action = $opened.action; dry = $opened.dry; error = $opened.error; status = (Get-PantheonSiteBrowserStatus -State $State) })
        }
        '/api/sitebrowser/filters' {
            # (2026-12-19) Iris's ad and tracker blocking: GET its switches, lists and counts; POST { on, lists { id: bool },
            # allow [hosts] } (each optional) changes them.
            if ($request.HttpMethod -eq 'GET') { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSiteFilterStatus -State $State); return }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 16384 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $changed = Set-PantheonSiteFilterConfig -Settings $State.Settings -Changes $body
            if (-not $changed.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $changed.error }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSiteFilterStatus -State $State)
        }
        '/api/sitebrowser/filters/update' {
            # (2026-12-19) "Update the lists now": downloaded on the helper's next turn (in the background), whatever their age.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            [void](Request-PantheonSiteFilterUpdate -State $State)
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSiteFilterStatus -State $State)
        }
        '/api/sitebrowser/signout' {
            # "Sign out of all sites": the site browser's cookies and saved site data are cleared.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $cleared = Clear-PantheonSiteBrowserData -State $State
            Send-PantheonJson -Response $response -Status $(if ($cleared.ok) { 200 } else { 409 }) -Data $cleared
        }
        '/api/shortcuts' {
            # Session 6: GET says which shortcuts exist; POST makes the Desktop and Start menu ones (again).
            if ($request.HttpMethod -eq 'POST') {
                $made = Invoke-PantheonMakeShortcuts -State $State
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ made = $made.made; problems = $made.problems; status = (Get-PantheonShortcutStatus -Settings $State.Settings); settings = (Get-PantheonUserSettings -Settings $State.Settings) })
                return
            }
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ status = (Get-PantheonShortcutStatus -Settings $State.Settings); madeAt = (Get-PantheonUserSettings -Settings $State.Settings).shortcutsAt })
        }
        '/api/accounts' {
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $job = $null
            if ($State.AccountJob) { $job = [ordered]@{ state = $State.AccountJob.Box.state; startedAt = $State.AccountJob.Box.startedAt; result = $State.AccountJob.Box.result } }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{
                current    = $user.account
                accounts   = @(Get-PantheonAccounts -Settings $State.Settings)
                alecaframe = [ordered]@{ setting = $user.alecaframe; found = [bool]$State.AlecaWatch.found; lastResult = $State.AlecaWatch.lastResult }
                # (2026-12-11) The last screen where the inventory can change (Foundry, Market, Inventory, Void Relics, Mods),
                # from the game's log: the page says the counts may be behind when it came after AlecaFrame's last save.
                inventoryScreen = $(if ($State.Live -and $State.Live.inventoryScreen) { [ordered]@{ name = $State.Live.inventoryScreen.name; at = $State.Live.inventoryScreen.at } } else { $null })
                job        = $job
            })
        }
        '/api/looks/picture' {
            # (Looks, step 5) The Look panel's picture of an account's item and config: { exists; png (base64); at }.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonLookPicture -Settings $State.Settings -Key ([string]$query['key']) -Item ([string]$query['item']) -Config ([string]$query['config']))
        }
        '/api/looks/picture/take' {
            # (Looks, step 5) { key, item, config }: a picture of the game window now, kept for that item and config.
            # Only of Warframe in front (Pantheon never brings it forward: the page counts down first), never during a
            # mission, and with its background cut out on this PC when the setting is on (the plain picture otherwise).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $act = $(if ($State.Live -and $State.Live.Contains('activity')) { $State.Live.activity } else { $null })
            if ($act -and $act.kind -eq 'mission' -and $act.state -eq 'playing') {
                Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Take pictures in your Orbiter or a relay: Pantheon doesn''t take pictures during a mission.' }; return
            }
            if (-not (Get-PantheonLookPicturePath -Settings $State.Settings -Key ([string]$body.key) -Item ([string]$body.item) -Config ([string]$body.config)) -or
                -not (@(Get-PantheonAccounts -Settings $State.Settings) | Where-Object { $_.key -eq [string]$body.key })) {
                Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'That isn''t an item and config of yours.' }; return
            }
            $shot = $null
            try {
                if ($env:PANTHEON_TEST_LOOK_PICTURE) {
                    # The suite's made-up picture in place of the game window (never set outside the tests).
                    $shot = New-Object System.Drawing.Bitmap $env:PANTHEON_TEST_LOOK_PICTURE
                } else {
                    $win = $(if (Import-PantheonLiveVision) { [Pantheon.Vision]::WarframeInFront() } else { [IntPtr]::Zero })
                    if ($win -eq [IntPtr]::Zero) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Warframe wasn''t the window in front. Bring the game to the front during the countdown, on the Arsenal showing the look.' }; return }
                    $shot = [Pantheon.Vision]::CaptureWindow($win)
                }
                if (-not $shot) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The game window couldn''t be pictured.' }; return }
                $cut = (Get-PantheonUserSettings -Settings $State.Settings).lookCutout -ne 'off'
                $kept = Save-PantheonLookPicture -Settings $State.Settings -Key ([string]$body.key) -Item ([string]$body.item) -Config ([string]$body.config) -Bitmap $shot -Cut $cut
                Send-PantheonJson -Response $response -Status $(if ($kept.ok) { 200 } else { 409 }) -Data $(if ($kept.ok) { $kept } else { @{ error = $kept.reason } })
            } finally { if ($shot) { $shot.Dispose() } }
        }
        '/api/looks/pictures/share' {
            # (Looks, step 5) The account's pictures for a Friends share with the "Look pictures" part ticked: the newest
            # 4, each at most 100 KB, drawn again and stripped to the chunks that draw it (no time, place or text).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ pictures = @(Get-PantheonLookShareList -Settings $State.Settings -Key ([string]$query['key'])) })
        }
        '/api/looks/picture/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ removed = (Remove-PantheonLookPicture -Settings $State.Settings -Key ([string]$body.key) -Item ([string]$body.item) -Config ([string]$body.config)) }
        }
        '/api/account/file' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $path = Get-PantheonAccountFile -Settings $State.Settings -Key ([string]$query['key']) -Name ([string]$query['name'])
            if (-not $path) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such account file' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($path))
        }
        '/api/account/history' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            # limit: how many records, newest first (default 50; Seshat asks for more to add up income).
            $limit = 50
            if ($query.ContainsKey('limit') -and [string]$query['limit'] -match '^[0-9]{1,4}$') { $limit = [Math]::Max(1, [Math]::Min(2000, [int]$query['limit'])) }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ history = @(Get-PantheonAccountHistory -Settings $State.Settings -Key ([string]$query['key']) -Limit $limit) })
        }
        '/api/account/de-check' {
            # (Plan 52) The newest report of the daily check against DE's profile (or ?day=), and the days kept.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            # (2026-12-18) With what the helper's last daily read of the profile gave (watch), so the page can say why
            # a reading is old.
            $dcKey = [string]$query['key']
            $dc = Get-PantheonDeCheck -Settings $State.Settings -Key $dcKey -Day ([string]$query['day'])
            $dc['watch'] = $(if ($dcKey -and $State.DeWatch.last.ContainsKey($dcKey)) { $State.DeWatch.last[$dcKey] } else { $null })
            Send-PantheonJson -Response $response -Status 200 -Data $dc
        }
        '/api/account/de-check/save' {
            # The page's report for the day ({ key, report }); the page compares (it has the game data and the rules).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 2MB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $result = Save-PantheonDeCheckReport -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/account/profile-stats' {
            # (Plan 51) The daily copies of DE's lifetime numbers (Pantheon.Profile.psm1), oldest first, for Janus.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ copies = @(Get-PantheonProfileStatsCopies -Settings $State.Settings -Key ([string]$query['key'])) })
        }
        '/api/account/baseline' {
            # The cross-source baseline: each value chosen by the merge rule (newest wins, shorter chain
            # breaks ties), with its source, time and any conflicts. Lets a profile-only account show, and
            # labels where each value came from.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            # (2026-12-15) Kept while the files it is made from are the same (Send-PantheonKeptAnswer).
            $bKey = [string]$query['key']
            $bRule = $(if ($bKey -match '^[0-9a-f]{64}$') { Get-PantheonBaselineRuleStamp -Settings $State.Settings } else { '' })   # (0.1.89) made once for the request
            $bStamp = Get-PantheonAccountBaselineStamp -Settings $State.Settings -Key $bKey -RuleStamp $bRule
            if (-not ($bStamp -and (Send-PantheonKeptAnswer -State $State -Response $response -Request $request -Name "baseline|$bKey" -Stamp $bStamp))) {
                $base = Get-PantheonAccountBaseline -Settings $State.Settings -Key $bKey -RuleStamp $bRule
                if (-not $base) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such account' }; return }
                Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "baseline|$bKey" -Stamp $bStamp -Data $base
            }
        }
        '/api/account/timeline' {
            # (Data convergence, step 5) The account's timeline (Get-PantheonAccountTimeline): what happened, newest
            # first, made from its event log, { entries [{ at, kind, source, summary, refs }], next, total, notes };
            # ?before= (unix ms) for the page after, ?limit= (1-200), ?kinds= (comma-separated). Pending before the
            # log's first making, as the record.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $tKey = [string]$query['key']
            if ($tKey -notmatch '^[0-9a-f]{64}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Bad account key' }; return }
            if (-not (Test-Path -LiteralPath (Get-PantheonEventsDir -Settings $State.Settings -Key $tKey))) {
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ entries = @(); next = 0; total = 0; pending = $true; notes = @('The account''s event log is being made.') }); return
            }
            $tBefore = [long]0; [void][long]::TryParse([string]$query['before'], [ref]$tBefore)
            $tLimit = 50; if ($query['limit']) { [void][int]::TryParse([string]$query['limit'], [ref]$tLimit) }
            $tKinds = @(([string]$query['kinds']) -split ',' | Where-Object { $_ -match '^[a-z-]{1,20}$' })
            $tl = Get-PantheonAccountTimeline -Settings $State.Settings -Key $tKey -Before $tBefore -Limit $tLimit -Kinds $tKinds
            $tl.pending = $false
            Send-PantheonJson -Response $response -Status 200 -Data $tl
        }
        '/api/account/record' {
            # (Data convergence, step 3) The account record (Get-PantheonAccountRecord): one value per fact, with its
            # source, age, how sure it is and the readings that disagree, replayed from the account's event log. What
            # is new in the account's files is turned into events first (quick: only what is new is read). Before the
            # log's first making (the event watch does it in the background) the answer says so: { record: null,
            # pending: true }, and the page lays the copy as it did.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $rKey = [string]$query['key']
            if ($rKey -notmatch '^[0-9a-f]{64}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Bad account key' }; return }
            if (-not (Test-Path -LiteralPath (Get-PantheonEventsDir -Settings $State.Settings -Key $rKey))) {
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ record = $null; pending = $true; note = 'The account''s event log is being made.' }); return
            }
            $rNotes = @()
            $w = $State.EventWatch
            $src = Get-PantheonEventSourceStamp -Settings $State.Settings -Key $rKey
            if (-not ($w.done.ContainsKey($rKey) -and $w.done[$rKey] -ceq $src)) {
                $sr = Invoke-PantheonEventSyncHere -State $State -Key $rKey -Stamp $src
                if (-not $sr.ok) { $rNotes = @($sr.notes) }
            }
            $deFill = [string](Get-PantheonUserSettings -Settings $State.Settings).deFill
            $rStamp = (Get-PantheonEventsStamp -Settings $State.Settings -Key $rKey) + '|' + $deFill
            if ($rNotes.Count -eq 0 -and (Send-PantheonKeptAnswer -State $State -Response $response -Request $request -Name "record|$rKey" -Stamp $rStamp)) { return }
            $rec = Get-PantheonAccountRecord -Settings $State.Settings -Key $rKey -DeFill $deFill
            if ($rec -and $rNotes.Count -gt 0) { $rec.notes = @($rec.notes) + $rNotes }
            Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "record|$rKey" -Stamp $rStamp -Json (ConvertTo-PantheonRecordJson ([ordered]@{ record = $rec; pending = $false }))
        }
        '/api/account/refresh' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $State.AlecaWatch.importedStamp = $null; $State.AlecaWatch.changedAt = 0; $State.AlecaWatch.checkedAt = 0
            $started = Start-PantheonAccountJob -State $State
            if ($started) { $State.AlecaWatch.handled = $false }
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/account/import' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request -MaxBytes 64MB } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'The file is too large.' }; return }
            $result = Import-PantheonInventory -Settings $State.Settings -Text $text -Source 'json'
            if ($result.ok) {
                $user = Get-PantheonUserSettings -Settings $State.Settings
                if (-not $user.account) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ account = $result.key } }
            }
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
            if ($result.ok) { Set-PantheonGcDue -State $State }   # (0.1.89) its garbage collected at the next quiet moment
        }
        '/api/account/profile' {
            # S4: DE's public profile for one account, by account id ({accountId, platform}) or a refresh of a
            # linked account ({key}). Needs no AlecaFrame and no game-memory read. Rate-limited in the module;
            # within the limits the stored copy comes back with cached = true.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $names = @($body.PSObject.Properties | ForEach-Object { $_.Name })
            $acctId = $(if ($names -contains 'accountId') { [string](Get-PantheonBodyField $body 'accountId') } else { '' })
            $plat = $(if ($names -contains 'platform' -and $body.platform) { [string](Get-PantheonBodyField $body 'platform') } else { 'pc' })
            $refKey = $(if ($names -contains 'key') { [string](Get-PantheonBodyField $body 'key') } else { '' })
            if ($refKey) { $result = Import-PantheonProfile -Settings $State.Settings -Key $refKey }
            else { $result = Import-PantheonProfile -Settings $State.Settings -AccountId $acctId -Platform $plat }
            if ($result.network -and $result.url) { Write-PantheonRequestLog -Settings $State.Settings -Url $result.url -Ok $result.ok -Bytes $result.bytes -Problem $result.problem }
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/eelog' {
            # S3: play sessions read from EE.log (opt-in), for one account (?key=) or all.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $k = [string]$query['key']
            # (2026-12-15) Kept while the kept sessions, the account's name and the reading's own state are the same
            # (Send-PantheonKeptAnswer): the page asks every ten seconds.
            $eeReading = [bool]($State.EeJob -and -not $State.EeJob.Handle.IsCompleted)
            $eeStamp = (Get-PantheonEeSessionsStamp -Settings $State.Settings -Key $k) + "|$($user.eelog)|$([bool]$State.EeWatch.found)|$eeReading|" + [string]($State.EeWatch.lastResult | ConvertTo-Json -Compress -Depth 4)
            if (-not (Send-PantheonKeptAnswer -State $State -Response $response -Request $request -Name "eelog|$k" -Stamp $eeStamp)) {
                # s58: the Archimedea setups (the game writes them once a week, when its screen is first opened) come from
                # all 50 kept sessions, newest first, so a week of many game launches still has its setup.
                # (2026-12-18) The kept sessions are dictionaries now (Read-PantheonEeSessionFile): fields by Get-PantheonEeField.
                # (2026-12-19, the cold answer) The sessions as their parts of the answer, those Get-PantheonEeSessionsForAccount
                # (with a key) or Get-PantheonEeSessions would give: from the sessions read this run, else from the parts kept on
                # disk beside them while those are good (the first answer after a start read every session file: seconds).
                $eeParts = Get-PantheonEeAnswerKeptParts -Settings $State.Settings -Key $k -Limit 50
                # The answer: these fields, then sessions (the first 20, each as its light copy: the places come from
                # /api/eelog/places), conquests, purchases from vendors (s59: the page prices them from the shop table) and
                # trades with players (for Seshat), from every kept session. (2026-12-19, the pauses) Each kept session's
                # part made once and kept with it, the answer written straight into its bytes (ConvertTo-PantheonEeAnswerBody):
                # the bytes ConvertTo-PantheonEeAnswerJson gave.
                $eeHead = [ordered]@{
                    setting    = $user.eelog
                    found      = [bool]$State.EeWatch.found
                    reading    = $eeReading
                    lastResult = $State.EeWatch.lastResult
                }
                $eeMade = [System.Diagnostics.Stopwatch]::StartNew(); $eeBody = ConvertTo-PantheonEeAnswerBody -Head $eeHead -Parts $eeParts -First 20
                Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "eelog|$k" -Stamp $eeStamp -Body $eeBody -MadeMs $eeMade.ElapsedMilliseconds
            }
        }
        '/api/eelog/places' {
            # (2026-12-19, the sessions answer split) One kept session's places (?session=<its startedAt>), for "Where you
            # played": the same places /api/eelog sent inside each session until that day. Kept as /api/eelog is.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $k = [string]$query['key']; $start = [string]$query['session']
            if ($start -notmatch '^\d{1,16}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'No such session' }; return }
            $plStamp = (Get-PantheonEeSessionsStamp -Settings $State.Settings -Key $k) + '|' + $start
            if (-not (Send-PantheonKeptAnswer -State $State -Response $response -Request $request -Name "eelog-places|$k|$start" -Stamp $plStamp)) {
                $kept = $(if ($k) { @(Get-PantheonEeSessionsForAccount -Settings $State.Settings -Key $k -Limit 50) } else { @(Get-PantheonEeSessions -Settings $State.Settings -Limit 50) })
                $one = @($kept | Where-Object { [string](Get-PantheonEeField $_ 'startedAt') -ceq $start }) | Select-Object -First 1
                if (-not $one) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such session' }; return }
                $plMade = [System.Diagnostics.Stopwatch]::StartNew(); $plJson = Get-PantheonEePlacesJson -Session $one
                Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "eelog-places|$k|$start" -Stamp $plStamp -Json $plJson -MadeMs $plMade.ElapsedMilliseconds
            }
        }
        '/api/perf' {
            # (2026-12-15) How long the helper's own steps take (Add-PantheonPerf): what holds the live companion up; and
            # what the overlay could not draw (overlayFaults).
            # ?reset=1 starts the count again after answering.
            $p = $State.Perf
            $steps = @()
            if ($p) { foreach ($k in @($p.steps.Keys | Sort-Object)) { $s = $p.steps[$k]; $steps += [ordered]@{ step = $k; n = $s.n; avgMs = [math]::Round($s.total / [math]::Max(1, $s.n), 1); maxMs = $s.max; maxAt = $s.maxAt; slow = $s.slow; gen2 = [int]$s.gen2; madeMb = [math]::Round([double]$s.madeMb, 1) } } }
            # (Lists built outside $( ): one entry, or none, came out of it as an object instead of a list.)
            $slow = @(); if ($p) { $slow = @($p.slow) }
            $faults = @(); if ($State.OverlayFaults) { $faults = @($State.OverlayFaults) }
            # answers: how often each kind of kept answer was made anew, and how often it was sent as kept.
            $answers = @()
            if ($State.PSObject.Properties['Answers'] -and $State.Answers) {
                foreach ($g in @($State.Answers.Keys | Group-Object { ([string]$_ -split '\|', 2)[0] } | Sort-Object Name)) {
                    $made = 0; $keptN = 0; $lastMs = 0; $ansBytes = 0
                    foreach ($n in $g.Group) { $ans = $State.Answers[$n]; $made += [int]$ans.made; $keptN += [int]$ans.kept; $ansBytes += $ans.body.Length; if ($ans.ContainsKey('ms') -and [long]$ans.ms -gt $lastMs) { $lastMs = [long]$ans.ms } }
                    # (2026-12-18) and, of those kept now, the longest time the last making took (ms) and their size (bytes)
                    $answers += [ordered]@{ answer = $g.Name; made = $made; kept = $keptN; lastMs = $lastMs; bytes = $ansBytes }
                }
            }
            # memory: what the helper holds (a helper grown large is halted longer by its own tidying up of memory).
            $me = [System.Diagnostics.Process]::GetCurrentProcess()
            $memory = [ordered]@{ workingSetMb = [int]($me.WorkingSet64 / 1MB); managedMb = [int]([GC]::GetTotalMemory($false) / 1MB); fullCollections = [GC]::CollectionCount(2); gen1Collections = [GC]::CollectionCount(1); gen0Collections = [GC]::CollectionCount(0) }
            # (2026-12-19) the whole process stopped (Pantheon.Pauses, helper/PantheonClock.cs): each time a thread that
            # sleeps 20 ms woke 50 ms or more late, with the collections of each generation in that time; the last 120
            if ('Pantheon.Pauses' -as [type]) {
                $memory.pauses = [ordered]@{ count = [Pantheon.Pauses]::Count; totalMs = [Pantheon.Pauses]::TotalMs; withFullMs = [Pantheon.Pauses]::Gen2Ms
                    recent = @([Pantheon.Pauses]::Recent() | ForEach-Object { [ordered]@{ at = $_.At; ms = $_.Ms; gen0 = $_.Gen0; gen1 = $_.Gen1; gen2 = $_.Gen2 } }) }
            }
            $memory.lateModules = $script:LateLoaded   # (0.1.89) the late modules loaded so far, each with how long it took (ms)
            $me.Dispose()
            # (2026-12-15) The reading of EE.log for the session records runs beside the helper's own steps: how long the
            # last one took, how long the next one waits by that, and whether one runs now.
            # (2026-12-18) The movement trail reader, while it runs: how this mission's looks went (it was lost for whole
            # missions and nothing showed it).
            $trailNow = $null
            if ($State.PSObject.Properties['Trail'] -and $State.Trail) { $tb = $State.Trail.Box; $tt = $tb['Trip']; $trailNow = [ordered]@{ on = [bool]$tb.On; looks = $(if ($tt) { $tt.Looks } else { 0 }); fixed = $(if ($tt) { $tt.Fixed } else { 0 }); reseeds = [int]$tb['Reseeds']; relocated = [int]$tb['Relocated']; why = [string]$tb.Why; ms = $tb.Ms; error = [string]$tb.Error } }
            $records = [ordered]@{ tookMs = [long]$State.EeWatch.tookMs; everyMs = [long](Get-PantheonEeLogReadEvery -Live $State.Live -LastTookMs ([long]$State.EeWatch.tookMs)); reading = [bool]($State.EeJob -and -not $State.EeJob.Handle.IsCompleted) }
            # (2026-12-18, the session-records rework) The last reading's own account: the log's length in characters, the text
            # read whole or only its new part, the searches that kept what they found before (kept) or searched again
            # (missed), and each step's ms (read, parse, save, kinds, reread, ledger). Sizes and times only.
            $lastHow = $null; $lr = $State.EeWatch.lastResult
            if ($lr -and $lr.PSObject.Properties['how']) { $lastHow = $lr.how }
            $records.last = $lastHow
            # (2026-12-19, the look waits) The live look's stops for a request waiting (the log read, the dev log watcher)
            # since the start, and the lines the watcher still has to sort (null without it).
            $lookNow = [ordered]@{
                readerStops = $(if ($State.Live) { [long]$State.Live['stoppedForRequest'] } else { 0 })
                watcherStops = $(if ($State.LogWatch) { [long]$State.LogWatch['stoppedForRequest'] } else { 0 })
                watcherQueue = $(if ($State.Live -and $null -ne $State.Live['watchBuffer']) { [long]$State.Live['watchBuffer'].Count } else { $null })
            }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ now = (Get-PantheonNowMs); since = $(if ($p) { $p.since } else { $null }); steps = @($steps); slow = $slow; overlayFaults = $faults; answers = $answers; memory = $memory; records = $records; trail = $trailNow; look = $lookNow })
            if ((Get-PantheonQuery -RawUrl $request.RawUrl)['reset']) { $State.Perf = $null }
        }
        '/api/relic-reads' {
            # (2026-12-18) The relic reward screens read by themselves, newest first, for the Missions table.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ reads = @(Get-PantheonRelicReadLines -Settings $State.Settings) })
        }
        '/api/live' {
            # Plan 46 C1: the live companion's state (what the game is doing now, from EE.log as it is written).
            # (2026-12-18) Each part timed (/api/perf steps "request /api/live: ..."): one answer took 4.4 s outside the
            # live companion's own steps, and nothing told where. The view's parts are timed inside Get-PantheonLiveView;
            # a full garbage collection during the answer is told too (its time is in whichever part it fell in).
            $lvSw = [System.Diagnostics.Stopwatch]::StartNew(); $lvGc = [GC]::CollectionCount(2)
            $on = (Get-PantheonUserSettings -Settings $State.Settings).eelog -eq 'on'
            Add-PantheonPerf -State $State -Name 'request /api/live: settings' -Watch $lvSw
            $view = $(if ($on -and $State.Live) { Get-PantheonLiveView -Live $State.Live } else { $null })
            Add-PantheonPerf -State $State -Name 'request /api/live: the view' -Watch $lvSw
            if ($view) { foreach ($lvPart in @(Get-PantheonLiveViewTimes)) { Add-PantheonPerf -State $State -Name ('request /api/live: the view: ' + $lvPart.name) -Ms $lvPart.ms } }
            $lvSw.Restart()
            $lvBody = $script:Utf8NoBom.GetBytes((([ordered]@{ setting = $(if ($on) { 'on' } else { 'off' }); live = $view }) | ConvertTo-Json -Compress -Depth 10))
            Add-PantheonPerf -State $State -Name 'request /api/live: JSON' -Watch $lvSw
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $lvBody
            Add-PantheonPerf -State $State -Name 'request /api/live: sending' -Watch $lvSw
            Add-PantheonPerf -State $State -Name 'request /api/live: kilobytes sent' -Ms ([int][math]::Ceiling($lvBody.Length / 1024)) -SlowMs ([int]::MaxValue)
            if ([GC]::CollectionCount(2) -ne $lvGc) { Add-PantheonPerf -State $State -Name 'request /api/live: answers with a full garbage collection' -Ms 1 -SlowMs ([int]::MaxValue) }
        }
        '/api/missions' {
            # P1: the account's mission ledger (kept forever), newest first. ?limit= caps it (0 = all).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $lim = 0; [void][int]::TryParse([string]$query['limit'], [ref]$lim)
            # (2026-12-15) Kept while the ledger's file is the same (Send-PantheonKeptAnswer).
            $mKey = [string]$query['key']
            $mStamp = (Get-PantheonMissionsStamp -Settings $State.Settings -Key $mKey) + "|$lim"
            if (-not (Send-PantheonKeptAnswer -State $State -Response $response -Request $request -Name "missions|$mKey|$lim" -Stamp $mStamp)) {
                # (2026-12-18) Each ledger row's JSON is kept with its line (Get-PantheonMissionsJson): the same bytes as
                # @{ missions = @(Get-PantheonMissions ...) } turned into JSON, without every row read and written again.
                $mMade = [System.Diagnostics.Stopwatch]::StartNew(); $mJson = Get-PantheonMissionsJson -Settings $State.Settings -Key $mKey -Limit $lim
                Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "missions|$mKey|$lim" -Stamp $mStamp -Json $mJson -MadeMs $mMade.ElapsedMilliseconds
            }
        }
        '/api/eelog/kinds' {
            # (2026-12-18, update readiness 2) The kinds of EE.log line counted (names, ids and long numbers taken out), for
            # Hermes. GET only; nothing here reads the log.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            # (0.1.89) a count a reading left due is started, not waited for: the last table counted is sent with
            # counting = true (202 and no table when none was counted yet), and the page asks again
            $kindsCounting = Request-PantheonEeKindsCount -State $State
            $kindsDoc = Get-PantheonEeLineKinds -Settings $State.Settings
            if ($kindsCounting -and -not [long]$kindsDoc.updatedAt) { Send-PantheonJson -Response $response -Status 202 -Data ([ordered]@{ counting = $true }); return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ setting = (Get-PantheonUserSettings -Settings $State.Settings).eelog; doc = $kindsDoc; counting = [bool]$kindsCounting })
        }
        '/api/eelog/kinds/clear' {
            # Start counting again (after Pantheon learned to read the new lines, say).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            Clear-PantheonEeLineKinds -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/gamefiles' {
            # (plan 62) Where the game's log and AlecaFrame's file are read from, and why not.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            if (-not $State.GameFiles.eelog) { Update-PantheonGameFilesWatch -State $State -Force }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State)
        }
        '/api/gamefiles/check' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $State.GameFiles.note = $null
            Update-PantheonGameFilesWatch -State $State -Force
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State)
        }
        '/api/gamefiles/choose' {
            # Body: { kind: 'eelog' | 'aleca', path? }. With a path it is checked and saved; without one Windows' own
            # Open window is shown (in its own thread), and its answer is saved by the next look.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4096 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'kind is eelog or aleca' }; return }
            $kind = [string]$(if ($body.PSObject.Properties['kind']) { $body.kind } else { '' })
            if (@('eelog', 'aleca') -notcontains $kind) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'kind is eelog or aleca' }; return }
            $State.GameFiles.note = $null
            if ($null -ne $body.PSObject.Properties['path'] -and [string](Get-PantheonBodyField $body 'path')) {
                $ok = Test-PantheonGameFileChoice -Kind $kind -Path ([string](Get-PantheonBodyField $body 'path'))
                if (-not $ok.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $ok.problem }; return }
                Save-PantheonUserSettings -Settings $State.Settings -Changes @{ ($(if ($kind -eq 'eelog') { 'eelogPath' } else { 'alecaPath' })) = $ok.path }
                Update-PantheonGameFilesWatch -State $State -Force
                Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State)
                return
            }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $startIn = Split-Path -Parent $(if ($kind -eq 'eelog') { Get-PantheonEeLogPath } else { Get-PantheonAlecaPath })
            $started = Start-PantheonGameFilePick -Kind $kind -StartIn $startIn
            if (-not $started) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The Open window is already showing' }; return }
            Update-PantheonGameFilesWatch -State $State
            Send-PantheonJson -Response $response -Status 202 -Data (Get-PantheonGameFilesView -State $State)
        }
        '/api/gamefiles/forget' {
            # Body: { kind }. Pantheon looks for the file itself again.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4096 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'kind is eelog or aleca' }; return }
            $kind = [string]$(if ($body.PSObject.Properties['kind']) { $body.kind } else { '' })
            if (@('eelog', 'aleca') -notcontains $kind) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'kind is eelog or aleca' }; return }
            Save-PantheonUserSettings -Settings $State.Settings -Changes @{ ($(if ($kind -eq 'eelog') { 'eelogPath' } else { 'alecaPath' })) = '' }
            $State.GameFiles.note = $null
            Update-PantheonGameFilesWatch -State $State -Force
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State)
        }
        '/api/eelog/read' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if ((Get-PantheonUserSettings -Settings $State.Settings).eelog -ne 'on') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Turn EE.log reading on first' }; return }
            $State.EeWatch.readStamp = $null; $State.EeWatch.readAt = 0; $State.EeWatch.checkedAt = 0
            $started = Start-PantheonEeJob -State $State
            # (2026-12-15) Asked for by hand while a reading runs: one more is owed when it ends, whatever the wait.
            if ($started) { $State.EeWatch.handled = $false } else { $State.EeWatch.owed = $true }
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/connect/start' {
            # Opens the throwaway browser at warframe.com so the user can sign in; the id is read on /finish.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $r = Start-PantheonConnect -Settings $State.Settings -State $State
            Send-PantheonJson -Response $response -Status $(if ($r.ok) { 200 } else { 400 }) -Data $r
        }
        '/api/connect/finish' {
            # Reads the account id from the open session, closes the browser, deletes the throwaway profile.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $r = Complete-PantheonConnect -Settings $State.Settings -State $State
            Send-PantheonJson -Response $response -Status $(if ($r.ok) { 200 } else { 400 }) -Data $r
        }
        '/api/connect/cancel' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Stop-PantheonConnect -Settings $State.Settings -State $State)
        }
        '/api/account/rename' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $newName = ([string](Get-PantheonBodyField $body 'name')).Trim()
            if ($newName.Length -lt 1 -or $newName.Length -gt 40) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Names are 1 to 40 characters' }; return }
            if (-not (Set-PantheonAccountName -Settings $State.Settings -Key ([string](Get-PantheonBodyField $body 'key')) -Name $newName)) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown account' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/rewardcalls' {
            # R146 option 3: the player's calls on where a gain came from (?key=<account>).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ calls = (Get-PantheonRewardCalls -Settings $State.Settings -Key ([string]$query['key'])) })
        }
        '/api/rewardcalls/set' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $call = $(if ($null -ne $body.PSObject.Properties['call'] -and $null -ne $body.call) { [string](Get-PantheonBodyField $body 'call') } else { $null })
            $result = Set-PantheonRewardCall -Settings $State.Settings -Key ([string](Get-PantheonBodyField $body 'key')) -Window ([string](Get-PantheonBodyField $body 'window')) -Item ([string](Get-PantheonBodyField $body 'item')) -Call $call
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } elseif ($result.error -eq 'Unknown account') { 404 } else { 400 }) -Data $result
        }
        '/api/missionchecks' {
            # Layer 5: the mission checks the player marked as looking right (?key=<account>).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = (Get-PantheonMissionChecksOk -Settings $State.Settings -Key ([string]$query['key'])) })
        }
        '/api/missionchecks/set' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Set-PantheonMissionCheckOk -Settings $State.Settings -Key ([string](Get-PantheonBodyField $body 'key')) -Id ([string](Get-PantheonBodyField $body 'id')) -Rule ([string](Get-PantheonBodyField $body 'rule')) -Ok ($null -ne $body.PSObject.Properties['ok'] -and $body.ok -eq $true) -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } elseif ($result.error -eq 'Unknown account') { 404 } else { 400 }) -Data $result
        }
        '/api/trails' {
            # (plan 55, phase 3) The missions' movement trails kept on this PC (their numbers), newest first; with
            # ?near= (a mission's start, ms) only the trail of that mission (or none).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $near = [long]0
            if ($query['near'] -and [long]::TryParse([string]$query['near'], [ref]$near)) {
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ trail = (Get-PantheonTrailRecordNear -Settings $State.Settings -At $near) })
            } else { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ trails = @(Get-PantheonTrailRecords -Settings $State.Settings) }) }
        }
        '/api/trails/picture' {
            # One kept mission's picture (?at= its start, ms), as a data: address for the page's image.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $at = [long]0
            if (-not [long]::TryParse([string]$query['at'], [ref]$at) -or $at -le 0) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Give the mission''s start as at=' }; return }
            $pic = Get-PantheonTrailPicture -Settings $State.Settings -StartedAt $at
            if (-not $pic) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No picture kept for that mission' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ at = $at; picture = $pic })
        }
        '/api/views' {
            # P3: the Lachesis explorer's saved views (views.json beside builds.json).
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ views = @(Get-PantheonViews -Settings $State.Settings) })
        }
        '/api/views/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonView -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/views/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonView -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such view' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/builds' {
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ builds = @(Get-PantheonBuilds -Settings $State.Settings) })
        }
        '/api/builds/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonBuild -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/builds/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonBuild -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such build' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/framebuilds' {
            # Saved Warframe builds (Hephaestus's Warframe tab): frame-builds.json in the config folder.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ builds = @(Get-PantheonFrameBuilds -Settings $State.Settings) })
        }
        '/api/framebuilds/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonFrameBuild -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/framebuilds/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonFrameBuild -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such build' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/loadouts' {
            # Loadouts made in Pantheon (plan 28): loadouts.json in the config folder.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ loadouts = @(Get-PantheonLoadouts -Settings $State.Settings) })
        }
        '/api/loadouts/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonLoadout -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/loadouts/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonLoadout -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such loadout' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/gearbuilds' {
            # Saved companion, Archwing and Necramech builds (plan 28 step 4): gear-builds.json in the config folder.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ builds = @(Get-PantheonGearBuilds -Settings $State.Settings) })
        }
        '/api/gearbuilds/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonGearBuild -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/gearbuilds/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonGearBuild -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such build' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/friends' {
            # (Plan 50) Friends' account files kept for the Friends page (Pantheon.Friends.psm1): the list, newest first.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ friends = @(Get-PantheonFriends -Settings $State.Settings) })
        }
        '/api/friends/file' {
            # A kept file as it came; the page checks all of it (PantheonAccountShare.readAccountFile).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $path = Get-PantheonFriendFilePath -Settings $State.Settings -Id ([string]$query['id'])
            if (-not $path) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such friend' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($path))
        }
        '/api/friends/import' {
            # The file's text as the body (up to 16 MB: an account is larger than the 64 KB of other requests).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request -MaxBytes 16MB } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'The file is too large.' }; return }
            $signedBy = [string](Get-PantheonQuery -RawUrl $request.RawUrl)['signedBy']   # (social step 1) a file joined from a friend's sealed parts
            $result = Save-PantheonFriendFile -Settings $State.Settings -Text $text -NowMs (Get-PantheonNowMs) -SignedBy $signedBy
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/friends/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonFriendFile -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such friend' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/social/state' {
            # (Social step 1, Pantheon.Social.psm1) Whether an identity exists, how many friends, how many envelopes kept.
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSocialState -Settings $State.Settings)
        }
        '/api/social/vault' {
            # The page's secret keys: read back (DPAPI-unprotected for this Windows user) or kept (DPAPI-protected).
            if ($request.HttpMethod -eq 'POST') {
                try { $text = Read-PantheonTextBody -Request $request } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'Request body too large' }; return }
                $result = Save-PantheonSocialVault -Settings $State.Settings -Text $text
                # (0.1.91) 423: Windows will not open or seal the vault now; nothing was written.
                Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } elseif ($result.Contains('locked') -and $result.locked) { 423 } else { 400 }) -Data $result; return
            }
            # (0.1.91) A vault that is there but will not open is "locked" (423), never "no identity" (404): the page must
            # not offer to make a new identity over it.
            $vs = Get-PantheonSocialVaultState -Settings $State.Settings
            if ($vs.state -eq 'locked') { Send-PantheonJson -Response $response -Status 423 -Data ([ordered]@{ error = 'vault_locked'; message = $vs.words }); return }
            if ($vs.state -ne 'ok') { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No identity on this PC yet' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"vault":' + $vs.text + '}'))
        }
        { @('/api/social/me', '/api/social/contacts', '/api/social/seen') -contains $_ } {
            # The player's own card and settings, the friend list, and the ids already handled: JSON objects kept as sent.
            $docName = $path.Substring('/api/social/'.Length)
            if ($request.HttpMethod -eq 'POST') {
                try { $text = Read-PantheonTextBody -Request $request } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'Request body too large' }; return }
                $result = Save-PantheonSocialDoc -Settings $State.Settings -Name $docName -Text $text
                Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result; return
            }
            $doc = Read-PantheonSocialDoc -Settings $State.Settings -Name $docName
            if (-not $doc) { $doc = '{}' }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($doc))
        }
        '/api/social/import' {
            # A share bundle's text (up to 32 MB): well-shaped envelopes into the store; the page checks and opens them.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request -MaxBytes 32MB } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'Request body too large' }; return }
            $result = Import-PantheonSocialBundle -Settings $State.Settings -Text $text -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/social/store' {
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ envelopes = @(Get-PantheonSocialStore -Settings $State.Settings) })
        }
        '/api/social/envelope' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $envPath = Get-PantheonSocialEnvelopePath -Settings $State.Settings -Id ([string]$query['id'])
            if (-not $envPath) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such envelope' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($envPath))
        }
        '/api/social/drop' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $dropIds = @(); if ($body -and $body.PSObject.Properties['ids']) { $dropIds = @($body.ids) }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; dropped = (Remove-PantheonSocialEnvelopes -Settings $State.Settings -Ids $dropIds) })
        }
        '/api/social/linkswitch' {
            # (Social step 1, opt-in) pantheon:// links opened by Pantheon: HKCU\Software\Classes\pantheon, this Windows user only.
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                $want = $false; if ($body -and $body.PSObject.Properties['on']) { $want = [bool](Get-PantheonBodyField $body 'on') }
                $result = Set-PantheonLinkSwitch -Settings $State.Settings -On $want
                Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result; return
            }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonLinkSwitch -Settings $State.Settings)
        }
        '/api/social/incoming' {
            # The newest friend link Open-PantheonLink.ps1 left, once; the page asks the player before adding anyone.
            $incoming = Read-PantheonIncomingLink -Settings $State.Settings
            if ($incoming) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ link = $incoming }) } else { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{}) }
        }
        '/api/social/folder' {
            # The shared folder (optional): { path, me, lastRead }; POST { path, me, card } turns it on, { path: '' } off.
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                $get = { param($n) if ($body -and $body.PSObject.Properties[$n]) { [string]$body.$n } else { '' } }
                $result = Set-PantheonSocialFolder -Settings $State.Settings -Path (& $get 'path') -Me (& $get 'me') -CardText (& $get 'card') -NowMs (Get-PantheonNowMs)
                Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result; return
            }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSocialFolder -Settings $State.Settings)
        }
        '/api/social/folder/read' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $result = Read-PantheonSocialFolder -Settings $State.Settings -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/social/out' {
            # Envelopes this player made (for share files now; for a shared folder and, later, the relay).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request -MaxBytes 32MB } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'Request body too large' }; return }
            $result = Save-PantheonSocialOut -Settings $State.Settings -Text $text -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/social/relay/sync' {
            # (Social step 2, piece 2; stability 2026-12-20, Pantheon.Relay.psm1) Mail through the relay, only with a session
            # held, in the background: POST { feeds: [fingerprint hex] } starts a check (one at a time), GET says how it
            # stands ('running', 'done' with its summary, or 'idle'). This loop never waits on the relay.
            $now = Get-PantheonNowMs
            if ($request.HttpMethod -eq 'GET') { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonRelaySync -Settings $State.Settings -NowMs $now); return }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $feedOwners = @()
            try { $syncBody = (Read-PantheonTextBody -Request $request) | ConvertFrom-Json; if ($syncBody -and $syncBody.PSObject.Properties['feeds']) { $feedOwners = @($syncBody.feeds | ForEach-Object { [string]$_ }) } } catch { }
            # (0.1.89) The background check's runspace loads its own copies of the relay and social modules; the helper names
            # them (a late module never names another's file).
            $relayMods = @('Pantheon.Relay.psm1', 'Pantheon.Social.psm1' | ForEach-Object { Join-Path $PSScriptRoot $_ })
            Send-PantheonJson -Response $response -Status 200 -Data (Start-PantheonRelaySync -Settings $State.Settings -Feeds $feedOwners -NowMs $now -Modules $relayMods)
        }
        '/api/social/relay/live' {
            # (Social step 2, piece 4, Pantheon.Relay.psm1) The live link's state: what the relay said is new since it
            # opened (counts only). POST may open it (when connected, with a session); GET only reads.
            if (@('GET', 'POST') -notcontains $request.HttpMethod) { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            $pause = $false   # POST {"pause":true}: the page went hidden; the link closes until the next POST
            if ($request.HttpMethod -eq 'POST') { try { $lb = Read-PantheonTextBody -Request $request; if ($lb.Trim()) { $lo = $lb | ConvertFrom-Json; $pause = [bool]($lo.PSObject.Properties['pause'] -and $lo.pause) } } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ ok = $false; error = 'Send a JSON object' }; return } }
            $live = Get-PantheonRelayLive -Settings $State.Settings -NowMs (Get-PantheonNowMs) -Start:($request.HttpMethod -eq 'POST' -and -not $pause) -Pause:$pause
            Send-PantheonJson -Response $response -Status 200 -Data $live; return
        }        { @('/api/social/relay', '/api/social/relay/address', '/api/social/relay/info') -contains $_ } {
            # (Social step 2, Pantheon.Relay.psm1) GET: the address and whether a session is held. POST /relay: a call the
            # page made (and signed) passed on to the relay; /address: the player's own relay; /info: the relay's /v1/info.
            $now = Get-PantheonNowMs
            if ($path -eq '/api/social/relay' -and $request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonRelayState -Settings $State.Settings -NowMs $now); return }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'Request body too large' }; return }
            try { $body = $(if ($text.Trim()) { $text | ConvertFrom-Json } else { $null }) } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ ok = $false; error = 'Send a JSON object' }; return }
            if ($path -eq '/api/social/relay/address') {
                $want = ''; if ($body -and $body.PSObject.Properties['url']) { $want = [string]$body.url }
                $result = Set-PantheonRelayUrl -Settings $State.Settings -Url $want
                Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result; return
            }
            if ($path -eq '/api/social/relay/info') {
                $force = [bool]($body -and $body.PSObject.Properties['force'] -and $body.force)
                $info = Get-PantheonRelayInfo -Settings $State.Settings -Force:$force -NowMs $now
                if (-not $info.ok) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $false; url = $info.url; problem = $info.problem }); return }
                Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"ok":true,"url":' + (ConvertTo-Json -InputObject ([string]$info.url) -Compress) + ',"info":' + $info.info + '}')); return
            }
            $call = Invoke-PantheonRelayCall -Settings $State.Settings -Call $body -NowMs $now -ForPage   # (stability) only one JSON object reaches the page
            $answerText = $(if ($call.body -and $call.body.Trim().StartsWith('{')) { $call.body } else { 'null' })
            $head = [ordered]@{ ok = [bool]$call.ok; status = [int]$call.status; load = $call.load; poll = $call.poll; etag = [string]$call.etag; problem = [string]$call.problem }
            $headText = (ConvertTo-Json -InputObject $head -Compress)
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($headText.Substring(0, $headText.Length - 1) + ',"body":' + $answerText + '}'))
        }
        '/api/benches' {
            # (s53) What is set on the Operator and Amp tab and the Railjack tab: benches.json in the config folder.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ benches = (Get-PantheonBenches -Settings $State.Settings) })
        }
        '/api/benches/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            # (A body with no bench or no value is a bad request, not a fault: the fields are asked for by name.)
            $benchName = if ($body -and $body.PSObject.Properties['bench']) { [string](Get-PantheonBodyField $body 'bench') } else { '' }
            $benchValue = if ($body -and $body.PSObject.Properties['value']) { $body.value } else { $null }
            $result = Save-PantheonBench -Settings $State.Settings -Bench $benchName -Value $benchValue -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/traders' {
            # Ganesha: Baro Ki'Teer's visit from the cached world state (when he is here, and what he brought).
            $traders = @()
            $wsPath = Join-Path $State.Settings.DataRoot 'cache\worldstate.json'
            if (Test-Path -LiteralPath $wsPath) {
                try {
                    $ws = [System.IO.File]::ReadAllText($wsPath, $script:Utf8NoBom) | ConvertFrom-Json
                    $msOf = { param($d) $v = 0L; if ($d -and $d.PSObject.Properties['$date']) { $inner = $d.'$date'; if ($inner -and $inner.PSObject.Properties['$numberLong']) { [void][long]::TryParse([string]$inner.'$numberLong', [ref]$v) } }; $v }
                    foreach ($vt in @($ws.VoidTraders)) {
                        if (-not $vt) { continue }
                        $items = @(@($vt.Manifest) | Where-Object { $_ -and $_.ItemType -is [string] -and $_.ItemType -match '^/Lotus/[A-Za-z0-9_/]{1,200}$' } | ForEach-Object { [string]$_.ItemType } | Select-Object -First 400)
                        $traders += [ordered]@{ node = ([string]$vt.Node -replace '[^A-Za-z0-9_ ]', ''); from = (& $msOf $vt.Activation); to = (& $msOf $vt.Expiry); items = @($items) }
                    }
                } catch { $traders = @() }
            }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ traders = @($traders) })
        }
        '/api/expected' {
            # (2026-12-18, update readiness 3) What a coming update is expected to change: the maintainer's list shipped
            # with Pantheon and the player's own (entries, and the state given to each entry of either list). GET reads,
            # POST saves the player's whole list.
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 262144 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object of at most 256 KB' }; return }
                $saved = Set-PantheonExpected -Settings $State.Settings -Value $body
                if (-not $saved.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $saved.problem }; return }
            } elseif ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ shipped = (Get-PantheonExpectedShipped -AppRoot $State.Settings.AppRoot); mine = (Get-PantheonExpected -Settings $State.Settings) })
        }
        '/api/goals' {
            # Ganesha: the saved goals, in their order.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ goals = @(Get-PantheonGoals -Settings $State.Settings) })
        }
        '/api/goals/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonGoal -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/goals/order' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $ids = @(@(Get-PantheonBodyField $body 'ids') | Where-Object { $_ -is [string] -and $_ -match '^[a-z0-9]{8,32}$' })
            if ($ids.Count -gt 500) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Too many ids' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; goals = @(Set-PantheonGoalOrder -Settings $State.Settings -Ids $ids) })
        }
        '/api/goals/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonGoal -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such goal' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/world' {
            # Kairos: a checked view of the world state (refreshed when the cached copy is older than 20 minutes).
            $meta = Update-PantheonWorldState -Settings $State.Settings
            $view = Get-PantheonWorldViewKept -State $State   # (2026-12-15) worked out once for each kept copy, not at every ask
            $fetchedAt = 0L; if ($meta -and $meta.PSObject.Properties['fetchedAt']) { $fetchedAt = [long]$meta.fetchedAt }
            # (perf pass 3, 2026-12-18) why the last fetch failed, when it did: with a copy kept from before (kept =
            # true) the page says it shows an older one; the server is left alone for a while (Get-PantheonWorldStateWait)
            $problem = ''; $keptOk = $false
            if ($meta -and $meta.PSObject.Properties['lastProblem'] -and $meta.lastProblem) { $problem = [string]$meta.lastProblem; $keptOk = [bool]$meta.ok }
            elseif ($meta -and -not $meta.ok -and $meta.PSObject.Properties['problem']) { $problem = [string]$meta.problem }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ world = $view; fetchedAt = $fetchedAt; now = (Get-PantheonNowMs); problem = $problem; kept = $keptOk })
        }
        { $_ -eq '/api/invigorations' -or $_ -eq '/api/invigorations/lookup' } {
            # s47: what the account's invigoration offers were each week and what browse.wf predicted; '/lookup' asks
            # browse.wf (only with the setting on). The page sends the account's week and three offers as it read them.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $get = { param($n) if ($body -and $body.PSObject.Properties[$n]) { $body.PSObject.Properties[$n].Value } else { $null } }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $args2 = @{ Settings = $State.Settings; Key = [string](& $get 'key'); Week = (& $get 'week'); Offers = (& $get 'offers'); Setting = [string]$user.invigorationLookup; TypedName = [string]$user.invigorationName; NowMs = (Get-PantheonNowMs) }
            # (s57: the name this account last logged in with, from the game's log, when none is typed)
            $logged = ''; try { $logged = [string](@(Get-PantheonEeSessionsForAccount -Settings $State.Settings -Key $args2.Key -Limit 10) | ForEach-Object { Get-PantheonEeField $_ 'displayName' } | Where-Object { $_ } | Select-Object -First 1) } catch { $logged = '' }   # (2026-12-19) a session with no name field is passed over
            $args2.LoggedName = $logged
            # (s57: the page's own prediction for the coming week, to keep beside what the game then offers)
            $result = $(if ($path -eq '/api/invigorations/lookup') { Invoke-PantheonInvigorationLookup @args2 } else { Get-PantheonInvigorations @args2 -Native (& $get 'native') })
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/oracle' {
            # s48: invasion mission types and the Zariman, Cavia and Hex bounties from browse.wf's live service; asked
            # only with the "live extras" setting on (off by default), at most every ten minutes.
            $user = Get-PantheonUserSettings -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonOracle -Settings $State.Settings -NowMs (Get-PantheonNowMs) -Setting ([string]$user.liveExtras))
        }
        '/api/market/price' {
            # s52: what players pay for one item, from warframe.market's public figures; asked only when the page
            # asks (the player pressed "Get prices") and the "trade prices" setting is on. One item a request.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $itemName = $(if ($body -and $body.PSObject.Properties['name']) { [string](Get-PantheonBodyField $body 'name') } else { '' })
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $mCur = Get-PantheonCurrentData -Settings $State.Settings
            $result = Get-PantheonMarketPrice -Settings $State.Settings -Name $itemName -NowMs (Get-PantheonNowMs) -Setting ([string]$user.marketPrices) -Build $(if ($mCur) { [string]$mCur.build } else { '' })
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/cephalon' {
            # Plan 26: the local AI's set-up state for Settings. With the setting off nothing is asked and nothing read.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonCephalonStatus -State $State -Setting ([string]$user.cephalon) -Model ([string]$user.cephalonModel))
        }
        '/api/cephalon/test' {
            # Asks the chosen model one fixed test question, in the background. Refused while the setting is off.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            if ($user.cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            $started = Start-PantheonCephalonTest -State $State -Model ([string]$user.cephalonModel)
            $code = @{ started = 202; running = 409; badmodel = 400; off = 403 }[$started]
            Send-PantheonJson -Response $response -Status $code -Data ([ordered]@{ result = $started; test = (Get-PantheonCephalonTest -State $State) })
        }
        '/api/cephalon/pull' {
            # s52: has the local AI program fetch one of the models the guide offers, when the player typed the
            # confirmation words. GET gives the download's state. Refused while the setting is off.
            $user = Get-PantheonUserSettings -Settings $State.Settings
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ pull = (Get-PantheonCephalonPull -State $State) }); return }
            if ($user.cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $model = $(if ($body.PSObject.Properties['model']) { [string](Get-PantheonBodyField $body 'model') } else { '' }); $typed = $(if ($body.PSObject.Properties['confirm']) { [string](Get-PantheonBodyField $body 'confirm') } else { '' })
            $started = Start-PantheonCephalonPull -State $State -Model $model -Typed $typed
            $code = @{ started = 202; running = 409; badmodel = 400; confirm = 400; off = 403 }[$started]
            Send-PantheonJson -Response $response -Status $code -Data ([ordered]@{ result = $started; pull = (Get-PantheonCephalonPull -State $State) })
        }
        '/api/cephalon/ask' {
            # Plan 26 step 2: one turn of a conversation passed to the local AI (the page holds the conversation and
            # runs the lookups). Refused while the setting is off.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            if ($user.cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 262144 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            # (s52: 507 when the model is not loaded and the graphics card has too little free memory for it; the page
            # may send the same question again with force = true.)
            $started = Start-PantheonCephalonTurn -State $State -Model ([string]$user.cephalonModel) -Messages ([string](Get-PantheonBodyField $body 'messages')) -Tools ([string](Get-PantheonBodyField $body 'tools')) -Force:([bool]($body.PSObject.Properties['force'] -and $body.force -eq $true))
            $code = @{ started = 202; running = 409; badmodel = 400; bad = 400; off = 403; noroom = 507 }[$started]
            Send-PantheonJson -Response $response -Status $code -Data ([ordered]@{ result = $started })
        }
        '/api/cephalon/trail' {
            # The conversation trail: GET reads it (newest first); POST keeps one exchange (only while the local AI is on).
            if ($request.HttpMethod -eq 'GET') { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonCephalonTrail -Settings $State.Settings); return }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            if ((Get-PantheonUserSettings -Settings $State.Settings).cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 131072 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $id = Add-PantheonCephalonTrail -Settings $State.Settings -Entry $body -NowMs (Get-PantheonNowMs)
            if (-not $id) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'No question in it' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ id = $id })
        }
        '/api/cephalon/trail/mark' {
            # The player's verdict on an answer: right, wrong or taken back, with a note.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Set-PantheonCephalonTrailMark -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')) -Mark ([string](Get-PantheonBodyField $body 'mark')) -Note ([string](Get-PantheonBodyField $body 'note')) -NowMs (Get-PantheonNowMs))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Unknown exchange or mark' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/cephalon/trail/clear' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ cleared = (Clear-PantheonCephalonTrail -Settings $State.Settings) })
        }
        '/api/cephalon/stop' {
            # Ends the question that is out (the Stop button).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ stopped = [bool](Stop-PantheonCephalonTurn -State $State) })
        }
        '/api/cephalon/unload' {
            # Asks the local AI program to let go of the chosen model now, which frees the graphics memory.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            if ($user.cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Clear-PantheonCephalonModel -State $State -Model ([string]$user.cephalonModel))
        }
        '/api/cephalon/reply' {
            # The turn's state: running, or the model's reply (given once).
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            if ((Get-PantheonUserSettings -Settings $State.Settings).cephalon -ne 'on') { Send-PantheonJson -Response $response -Status 403 -Data @{ error = 'The local AI is switched off in Settings' }; return }
            $turn = Get-PantheonCephalonTurn -State $State
            Send-PantheonJson -Response $response -Status 200 -Data $(if ($turn) { $turn } else { [ordered]@{ running = $false; none = $true } })
        }
        '/api/ebisu/stock' {
            # Plan 24 step 3: stock nobody else publishes, from the WARFRAME Wiki (Acrithis's picks of the week), read
            # by default and at most every three hours; with the setting off only the kept copy is given.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $stock = Get-PantheonWikiStock -Settings $State.Settings -NowMs (Get-PantheonNowMs) -NoFetch:($user.wikiData -ne 'on')
            # (plan 33 step 5) and the Coda and Tenet weapons' element bonus, at most every 2 hours
            $stock['valence'] = Get-PantheonWikiValence -Settings $State.Settings -NowMs (Get-PantheonNowMs) -NoFetch:($user.wikiData -ne 'on')
            $stock['setting'] = [string]$user.wikiData
            Send-PantheonJson -Response $response -Status 200 -Data $stock
        }
        '/api/ebisu/seen' {
            # Plan 24 step 3: the "new syndicate items" mark of an account (counts by game id), read and set.
            if ($request.HttpMethod -eq 'GET') {
                $q = Get-PantheonQuery -RawUrl $request.RawUrl
                $seen = Get-PantheonEbisuSeen -Settings $State.Settings -Key ([string]$q['key'])
                if ($null -eq $seen) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown account' }; return }
                Send-PantheonJson -Response $response -Status 200 -Data $seen
                return
            }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 524288 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $key = $(if ($body.PSObject.Properties['key']) { [string](Get-PantheonBodyField $body 'key') } else { '' })
            $table = $(if ($body.PSObject.Properties['seen']) { $body.seen } else { $null })
            if (-not (Save-PantheonEbisuSeen -Settings $State.Settings -Key $key -Seen $table -NowMs (Get-PantheonNowMs))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send an account and its seen counts' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonEbisuSeen -Settings $State.Settings -Key $key)
        }
        '/api/ebisu/shops' {
            # Plan 24 step 5: the state of the shop table (the shipped one, or one built on this PC) and of a build.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonShopStatus -State $State)
        }
        '/api/ebisu/shops/build' {
            # Starts a build of the shop table from the wiki on this PC (a background job; one at a time).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $started = Start-PantheonShopJob -State $State
            $code = @{ started = 202; running = 409; off = 403; nodata = 409 }[$started]
            Send-PantheonJson -Response $response -Status $code -Data ([ordered]@{ result = $started; status = (Get-PantheonShopStatus -State $State) })
        }
        '/api/ebisu/shops/table' {
            # The table built on this PC, when there is one. (2026-12-18) None built: 200 with shops null, which the page
            # takes as "use the shipped table" (ebisu.js ebisuLoadShops), so no page load logs a 404 in the console.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            $ownTable = Join-Path (Join-Path $State.Settings.DataRoot 'shops') 'shops.json'
            if (-not (Test-Path -LiteralPath $ownTable -PathType Leaf)) { Send-PantheonJson -Response $response -Status 200 -Data @{ shops = $null }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($ownTable))
        }
        '/api/ebisu/list' {
            # Plan 24 step 4: the shopping list of an account (wares marked in the shops), read and replaced whole.
            if ($request.HttpMethod -eq 'GET') {
                $q = Get-PantheonQuery -RawUrl $request.RawUrl
                $list = Get-PantheonEbisuList -Settings $State.Settings -Key ([string]$q['key'])
                if ($null -eq $list) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown account' }; return }
                Send-PantheonJson -Response $response -Status 200 -Data $list
                return
            }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 524288 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $key = $(if ($body.PSObject.Properties['key']) { [string](Get-PantheonBodyField $body 'key') } else { '' })
            if (-not $body.PSObject.Properties['items'] -or -not (Save-PantheonEbisuList -Settings $State.Settings -Key $key -Items $body.items -NowMs (Get-PantheonNowMs))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send an account and its list (at most 500 wares)' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonEbisuList -Settings $State.Settings -Key $key)
        }
        '/api/ebisu/hidden' {
            # Plan 33 step 4: the items (by name) and categories an account hid from the shops, read and replaced whole.
            if ($request.HttpMethod -eq 'GET') {
                $q = Get-PantheonQuery -RawUrl $request.RawUrl
                $hid = Get-PantheonEbisuHidden -Settings $State.Settings -Key ([string]$q['key'])
                if ($null -eq $hid) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown account' }; return }
                Send-PantheonJson -Response $response -Status 200 -Data $hid
                return
            }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 524288 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $key = $(if ($body.PSObject.Properties['key']) { [string](Get-PantheonBodyField $body 'key') } else { '' })
            # (plain assignments: $(if ...) would turn a one-item list into the item itself; "items": "x" stays a string and is refused)
            $items = @(); if ($body.PSObject.Properties['items']) { $items = $body.items }
            $cats = @(); if ($body.PSObject.Properties['cats']) { $cats = $body.cats }
            if (-not (Save-PantheonEbisuHidden -Settings $State.Settings -Key $key -Items $items -Cats $cats -NowMs (Get-PantheonNowMs))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send an account, its hidden items (at most 2000) and categories' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonEbisuHidden -Settings $State.Settings -Key $key)
        }
        '/api/schedules' {
            # s47: this hour's arbitration (and the next two) and today's Steel Path incursions, from browse.wf's
            # schedule files (kept for a week).
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonSchedules -Settings $State.Settings -NowMs (Get-PantheonNowMs))
        }
        '/api/kairos' {
            # Kairos: the checklist's stored part (ticks, the user's own tasks, hidden tasks).
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ state = (Get-PantheonKairos -Settings $State.Settings) })
        }
        '/api/kairos/tick' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Set-PantheonKairosTick -Settings $State.Settings -Id $(if ($body -and $body.PSObject.Properties['id']) { [string](Get-PantheonBodyField $body 'id') } else { '' }) -Done $(if ($body -and $body.PSObject.Properties['done']) { $body.done } else { $null }) -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/kairos/hide' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Set-PantheonKairosHidden -Settings $State.Settings -Id $(if ($body -and $body.PSObject.Properties['id']) { [string](Get-PantheonBodyField $body 'id') } else { '' }) -Hidden $(if ($body -and $body.PSObject.Properties['hidden']) { $body.hidden } else { $null })
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/kairos/phone' {
            # Kairos: phone alerts on or off, and the ntfy topic (opt-in).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $get = { param($name) if ($body -and $body.PSObject.Properties[$name]) { $body.$name } else { $null } }
            $result = Set-PantheonKairosPhone -Settings $State.Settings -On (& $get 'on') -Topic (& $get 'topic') -Shops (& $get 'shops') -Foundry (& $get 'foundry')
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/kairos/notify' {
            # Kairos: send one alert (or a test line) to the phone, once per alert key. Only when phone alerts are on.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $get = { param($name) if ($body -and $body.PSObject.Properties[$name]) { $body.$name } else { $null } }
            $phone = (Get-PantheonKairos -Settings $State.Settings).phone
            if (-not $phone.on -or -not $phone.topic) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Phone alerts are off' }; return }
            $nowMs = Get-PantheonNowMs
            if ((& $get 'test') -eq $true) {
                $problem = Send-PantheonPhoneAlert -Settings $State.Settings -Topic $phone.topic -Text 'Pantheon: this is a test alert.'
                if ($problem) { Send-PantheonJson -Response $response -Status 502 -Data @{ error = $problem } } else { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; sent = $true }) }
                return
            }
            $key = & $get 'key'; $text = & $get 'text'
            if (-not (Test-PantheonKairosAlertKey $key)) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Bad alert key' }; return }
            if ($text -isnot [string]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'The alert is text' }; return }
            $text = ($text -replace '[\x00-\x1f]', ' ').Trim()
            if ($text.Length -lt 1 -or $text.Length -gt 300) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'An alert is 1 to 300 characters' }; return }
            if (Test-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $nowMs) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; sent = $false }); return }
            $problem = Send-PantheonPhoneAlert -Settings $State.Settings -Topic $phone.topic -Text $text
            if ($problem) { Send-PantheonJson -Response $response -Status 502 -Data @{ error = $problem }; return }
            Add-PantheonKairosSent -Settings $State.Settings -Key $key -NowMs $nowMs
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; sent = $true })
        }
        '/api/duviri/seen' {
            # (plan 47) The Duviri Cave offers the game showed, for the Spiral Forecast's seen days.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ rolls = @(Get-PantheonDuviriSeen -Settings $State.Settings) })
        }
        '/api/kairos/watch' {
            # R143: how the background watch's last round went (it sends the phone alerts, page open or closed).
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ watch = (Get-PantheonWatchStatus -State $State) })
        }
        '/api/kairos/task/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonKairosTask -Settings $State.Settings -Value $body
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/kairos/task/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $state = Remove-PantheonKairosTask -Settings $State.Settings -Id $(if ($body -and $body.PSObject.Properties['id']) { [string](Get-PantheonBodyField $body 'id') } else { '' })
            if ($null -eq $state) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such task' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; state = $state })
        }
        '/api/checks' {
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ checks = @(Get-PantheonChecks -Settings $State.Settings) })
        }
        '/api/checks/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Save-PantheonCheck -Settings $State.Settings -Value $body -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/checks/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonCheck -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such check' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/arsenal' {
            # Numbers read from the trainer's labelled Arsenal pictures (labels only), for the Kata check.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ readings = @(Get-PantheonArsenalReadings -Settings $State.Settings) })
        }
        '/api/hits' {
            # Damage numbers from the trainer's labelled Simulacrum pictures (labels only), for the hit check.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ readings = @(Get-PantheonHitReadings -Settings $State.Settings) })
        }
        '/api/colosseum' {
            # (plan 62) The Trainer's lessons and each recording's counts, read-only, for Thoth's Colosseum tab.
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonColosseum -Settings $State.Settings)
        }
        '/api/samples' {
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes((Get-PantheonSamplesJson -Settings $State.Settings)))
        }
        '/api/samples/save' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            # Batches of up to 100 measured builds: allowed up to 1 MB (other requests stay at 64 KB).
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 1048576 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object of at most 1 MB' }; return }
            $result = Save-PantheonSamples -Settings $State.Settings -Values @(Get-PantheonBodyField $body 'samples') -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } else { 400 }) -Data $result
        }
        '/api/samples/grade' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $result = Set-PantheonSampleGrade -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')) -Grade ([string](Get-PantheonBodyField $body 'grade')) -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } elseif ($result['missing']) { 404 } else { 400 }) -Data $result
        }
        '/api/samples/delete' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            if (-not (Remove-PantheonSample -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')))) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such sample' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/news' {
            # Huginn: every kept post's head line (newest first) and the state of the checks.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $limit = $(if ([string]$query['limit'] -match '^\d{1,4}$') { [int]$query['limit'] } else { 0 })
            $posts = @(Get-PantheonNewsIndex -Settings $State.Settings)
            if ($limit -gt 0) { $posts = @($posts | Select-Object -First $limit) }
            $job = $null
            if ($State.NewsJob) { $job = [ordered]@{ running = (-not $State.NewsJob.Handle.IsCompleted); state = $State.NewsJob.Box.state; step = $State.NewsJob.Box.step; startedAt = $State.NewsJob.Box.startedAt; problem = $State.NewsJob.Box.problem } }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ posts = @($posts); status = (Get-PantheonNewsStatus -Settings $State.Settings -User (Get-PantheonUserSettings -Settings $State.Settings)); job = $job })
        }
        '/api/news/post' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $postFile = Get-PantheonNewsPostFile -Settings $State.Settings -Id ([string]$query['id']) -Copy ([string]$query['copy'])
            if (-not $postFile) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such post' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($postFile))
        }
        '/api/news/check' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if ((Get-PantheonUserSettings -Settings $State.Settings).news -ne 'on') { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'News reading is off in Settings' }; return }
            try { [void](Update-PantheonWorldState -Settings $State.Settings) } catch { }
            $started = Start-PantheonNewsJob -State $State -Force
            $State.NewsWatch.handled = -not $started
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/news/human' {
            # The forum's "confirm you're human" check while Huginn reads it through the player's browser: its state,
            # and with ?frame=1 the latest picture of the browser's tab (kept in memory only).
            $check = $(if ($State.NewsJob -and $State.NewsJob.Box.ContainsKey('check')) { $State.NewsJob.Box.check } else { $null })
            if (-not $check) { Send-PantheonJson -Response $response -Status 200 -Data @{ state = 'none' }; return }
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $data = [ordered]@{ state = $check.state; since = $check.since; until = $check.until; shown = $check.shown; clicked = $check.clicked; now = (Get-PantheonNowMs) }
            if ([string]$query['frame'] -eq '1' -and $check.state -eq 'needed') { $data.frame = $check.frame; $data.frameAt = $check.frameAt }
            Send-PantheonJson -Response $response -Status 200 -Data $data
        }
        '/api/news/human/click' {
            # The player's own click on the picture, as fractions of it; passed on once to the browser's tab. Pantheon
            # sends no click of its own.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $check = $(if ($State.NewsJob -and $State.NewsJob.Box.ContainsKey('check')) { $State.NewsJob.Box.check } else { $null })
            $fx = 0.0; $fy = 0.0
            $names = @($body.PSObject.Properties | ForEach-Object { $_.Name })
            $fxs = $(if ($names -contains 'fx') { [string](Get-PantheonBodyField $body 'fx') } else { '' }); $fys = $(if ($names -contains 'fy') { [string](Get-PantheonBodyField $body 'fy') } else { '' })
            if (-not ([double]::TryParse($fxs, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$fx) -and [double]::TryParse($fys, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$fy))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'fx and fy are numbers from 0 to 1' }; return }
            if (-not (Add-PantheonNewsCheckClick -Check $check -Fx $fx -Fy $fy)) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The forum is not asking now' }; return }
            Send-PantheonJson -Response $response -Status 202 -Data @{ ok = $true }
        }
        { $_ -eq '/api/news/human/show' -or $_ -eq '/api/news/human/cancel' } {
            # Show: the browser's window comes on screen (the fallback when the picture does not work). Cancel: Not now.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $check = $(if ($State.NewsJob -and $State.NewsJob.Box.ContainsKey('check')) { $State.NewsJob.Box.check } else { $null })
            if (-not $check -or $check.state -ne 'needed') { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The forum is not asking now' }; return }
            if ($Path -eq '/api/news/human/show') { $check.show = $true } else { $check.cancel = $true }
            Send-PantheonJson -Response $response -Status 202 -Data @{ ok = $true }
        }
        '/api/overframe/read' {
            # (2026-12-18) A build saved on Overframe: POST { url, again } opens that one page in the player's browser
            # (in the background); GET tells how the read stands, with the page's answer once it is in, and with
            # ?frame=1 the latest picture while Overframe checks the browser.
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                $names = @($body.PSObject.Properties | ForEach-Object { $_.Name })
                $text = $(if ($names -contains 'url') { [string](Get-PantheonBodyField $body 'url') } else { '' })
                $link = Get-PantheonOverframeLink -Text $text
                if (-not $link.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $link.problem }; return }
                $again = ($names -contains 'again') -and ($body.again -eq $true)
                if (-not $env:PANTHEON_OVERFRAME_FAKE -and -not (Test-PantheonNewsBrowserAvailable) -and -not (Get-PantheonOverframeCached -Settings $State.Settings -Id $link.id)) {
                    Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Pantheon opens Overframe''s page in Chrome, Edge, Chromium, Brave, Vivaldi or Opera, and none of them is installed' }; return
                }
                $started = Start-PantheonOverframeJob -State $State -Text $link.url -Again:$again
                if (-not $started) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Pantheon is already reading an Overframe page' }; return }
                Send-PantheonJson -Response $response -Status 202 -Data @{ started = $true; id = $link.id; url = $link.url }
                return
            }
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            if (-not $State.OverframeJob) { Send-PantheonJson -Response $response -Status 200 -Data @{ state = 'none' }; return }
            $box = $State.OverframeJob.Box
            $check = $box.check
            $data = [ordered]@{ state = $box.state; running = (-not $State.OverframeJob.Handle.IsCompleted); startedAt = $box.startedAt; problem = $box.problem; now = (Get-PantheonNowMs)
                check = [ordered]@{ state = $check.state; since = $check.since; until = $check.until; shown = $check.shown; clicked = $check.clicked } }
            if ([string]$query['frame'] -eq '1' -and $check.state -eq 'needed') { $data.check.frame = $check.frame; $data.check.frameAt = $check.frameAt }
            if ($box.state -eq 'done' -and $box.result) { $data.result = $box.result }
            Send-PantheonJson -Response $response -Status 200 -Data $data
        }
        '/api/overframe/human/click' {
            # The player's own click on the picture of Overframe's check, passed on once; Pantheon sends no click of its own.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $check = $(if ($State.OverframeJob) { $State.OverframeJob.Box.check } else { $null })
            $fx = 0.0; $fy = 0.0
            $names = @($body.PSObject.Properties | ForEach-Object { $_.Name })
            $fxs = $(if ($names -contains 'fx') { [string](Get-PantheonBodyField $body 'fx') } else { '' }); $fys = $(if ($names -contains 'fy') { [string](Get-PantheonBodyField $body 'fy') } else { '' })
            if (-not ([double]::TryParse($fxs, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$fx) -and [double]::TryParse($fys, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$fy))) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'fx and fy are numbers from 0 to 1' }; return }
            if (-not (Add-PantheonNewsCheckClick -Check $check -Fx $fx -Fy $fy)) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Overframe is not checking now' }; return }
            Send-PantheonJson -Response $response -Status 202 -Data @{ ok = $true }
        }
        '/api/overframe/human/cancel' {
            # Not now: stop waiting for Overframe's check (the browser is closed).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $check = $(if ($State.OverframeJob) { $State.OverframeJob.Box.check } else { $null })
            if (-not $check -or $check.state -ne 'needed') { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Overframe is not checking now' }; return }
            $check.cancel = $true
            Send-PantheonJson -Response $response -Status 202 -Data @{ ok = $true }
        }
        '/api/news/relevance' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $value = $null
            if ($null -ne $body.PSObject.Properties['relevant'] -and $null -ne $body.relevant) {
                if ($body.relevant -isnot [bool]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'relevant is true, false or null' }; return }
                $value = [bool](Get-PantheonBodyField $body 'relevant')
            }
            if (-not (Set-PantheonNewsRelevance -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')) -Relevant $value)) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such post' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
        }
        '/api/videos' {
            # (Plan 58) The Videos app: the followed channels, their latest videos, the player's tags and the checks.
            $data = Get-PantheonVideosList -Settings $State.Settings
            $job = $null
            if ($State.VideosJob) { $job = [ordered]@{ running = (-not $State.VideosJob.Handle.IsCompleted); state = $State.VideosJob.Box.state; step = $State.VideosJob.Box.step; startedAt = $State.VideosJob.Box.startedAt; problem = $State.VideosJob.Box.problem } }
            $data.checks = $(if ((Get-PantheonUserSettings -Settings $State.Settings).videos -eq 'off') { 'off' } else { 'on' })
            # (2026-12-18) Opening the page reads what is due at once (a channel never read, or not for an hour) instead
            # of waiting for the watch's next five-minute look, so a restart or a new follow never shows an empty page
            # for long. Only what is due, so YouTube is asked no more often; not while the checks are off.
            if ($data.keySet -and $data.checks -eq 'on' -and $env:PANTHEON_VIDEOS_AUTO -ne '0' -and -not ($State.VideosJob -and -not $State.VideosJob.Handle.IsCompleted)) {
                try { if (@(Get-PantheonVideosDue -Settings $State.Settings -Store (Get-PantheonVideosStore -Settings $State.Settings) -NowMs (Get-PantheonNowMs)).Count -and (Start-PantheonVideosJob -State $State)) { $State.VideosWatchAt = Get-PantheonNowMs } } catch { }
            }
            if ($State.VideosJob) { $vb = $State.VideosJob.Box; $job = [ordered]@{ running = (-not $State.VideosJob.Handle.IsCompleted); state = $vb.state; step = $vb.step; startedAt = $vb.startedAt; problem = $vb.problem; done = [int]$vb.done; total = [int]$vb.total; first = [int]$vb.first } }
            $data.job = $job
            Send-PantheonJson -Response $response -Status 200 -Data $data
        }
        { $_ -like '/api/videos/*' } {
            # (Plan 58) The player's changes: follow / unfollow a channel, add / remove a video by its link, tags,
            # watched, "Check now", the player's own YouTube Data API key (kept, never sent back), and the list of
            # creators to browse (hide or show one, add or remove one of the player's own). All POST with a small JSON object.
            # (BH3-071) An unknown request is 404 whatever its method; a known one asked with GET is 405.
            if (@('follow', 'unfollow', 'add', 'remove', 'tags', 'watched', 'check', 'key', 'creator-hide', 'creator-add', 'creator-remove', 'reset-list', 'older') -notcontains $Path.Substring('/api/videos/'.Length)) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown request' }; return }
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $bn = @(if ($null -ne $body) { $body.PSObject.Properties | ForEach-Object { $_.Name } })   # (an empty '{}' has no names)
            $str = { param($n) if ($bn -contains $n -and $null -ne $body.$n) { [string]$body.$n } else { '' } }
            $list = { param($n) if ($bn -contains $n -and $null -ne $body.$n) { @($body.$n) } else { @() } }
            $r = $null
            try {
            switch ($Path) {
                '/api/videos/follow' { $r = Add-PantheonVideosChannel -Settings $State.Settings -Link (& $str 'link') -Tags (& $list 'tags') -Title (& $str 'title'); if ($r.ok) { $r.keySet = [bool](Get-PantheonVideosKey -Settings $State.Settings); $r.started = $(if ($r.keySet) { [bool](Start-PantheonVideosJob -State $State -Force) } else { $false }) } }
                '/api/videos/unfollow' { $r = [ordered]@{ ok = (Remove-PantheonVideosChannel -Settings $State.Settings -Id (& $str 'id')) }; if (-not $r.ok) { $r.problem = 'That channel is not followed' } }
                '/api/videos/add' {
                    $p = ConvertFrom-PantheonVideosLink -Text (& $str 'link')
                    if ($p -and $p.kind -eq 'video') { $r = Add-PantheonVideosVideo -Settings $State.Settings -Id $p.id -Tags (& $list 'tags') }
                    elseif ($p) { $r = [ordered]@{ ok = $false; problem = 'That is a channel link: use "Follow a channel" for it' } }
                    else { $r = [ordered]@{ ok = $false; problem = 'That is not a YouTube video link' } }
                }
                '/api/videos/remove' { $r = [ordered]@{ ok = (Remove-PantheonVideosVideo -Settings $State.Settings -Id (& $str 'id')) }; if (-not $r.ok) { $r.problem = 'No such video on your list' } }
                '/api/videos/tags' { $r = Set-PantheonVideosTags -Settings $State.Settings -Kind (& $str 'kind') -Id (& $str 'id') -Tags (& $list 'tags') -Declined $(if ($bn -contains 'declined') { @($body.declined) } else { $null }) }
                '/api/videos/watched' { $r = Set-PantheonVideosWatched -Settings $State.Settings -Id (& $str 'id') -Watched ($bn -contains 'watched' -and $body.watched -eq $true) }
                '/api/videos/check' { $ks = [bool](Get-PantheonVideosKey -Settings $State.Settings); $r = [ordered]@{ ok = $true; keySet = $ks; started = $(if ($ks) { [bool](Start-PantheonVideosJob -State $State -Force) } else { $false }) } }
                '/api/videos/key' { $r = Set-PantheonVideosKey -Settings $State.Settings -Key (& $str 'key'); if ($r.ok -and $r.keySet) { [void](Start-PantheonVideosJob -State $State -Force) } }
                '/api/videos/creator-hide' { $r = Set-PantheonVideosCreatorHidden -Settings $State.Settings -Id (& $str 'id') -Hidden ($bn -contains 'hidden' -and $body.hidden -eq $true) }
                '/api/videos/creator-add' { $r = Add-PantheonVideosCreator -Settings $State.Settings -Link (& $str 'link') -Name (& $str 'name') -About (& $str 'about') -Tags (& $list 'tags') }
                '/api/videos/creator-remove' { $r = Remove-PantheonVideosCreator -Settings $State.Settings -Id (& $str 'id') }
                '/api/videos/reset-list' { $r = Reset-PantheonVideosStore -Settings $State.Settings }
                # (2026-12-18) The next 50 of a followed channel's uploads, asked by the player (1 unit of their key).
                '/api/videos/older' { $r = Get-PantheonVideosOlder -Settings $State.Settings -Id (& $str 'id') }
                default { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown request' }; return }
            }
            } catch {
                # (BH3-001) A damaged list file is never written over: the page is told plainly, with the way on.
                if ($_.Exception.Message -notlike 'PANTHEON-VIDEOS-DAMAGED:*') { throw }
                Send-PantheonJson -Response $response -Status 409 -Data ([ordered]@{ ok = $false; damaged = $true; problem = ($_.Exception.Message -replace '^PANTHEON-VIDEOS-DAMAGED: ', '') }); return
            }
            Send-PantheonJson -Response $response -Status $(if ($r.ok) { 200 } else { 400 }) -Data $r
        }
        '/api/pictures' {
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonPictureStatus -Settings $State.Settings)
        }
        '/api/gamedata' {
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonDataStatus -State $State)
        }
        '/api/gamedata/update' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $world = Update-PantheonWorldState -Settings $State.Settings
            if (-not $world.ok) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The game build is unknown until the world state is reached' }; return }
            $started = Start-PantheonDataJob -State $State -BuildLabel $world.buildLabel
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/gamedata/dedrops' {
            # Huginn N-D: read DE's drop tables page again now (the old copy is kept when it changed).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if (-not (Get-PantheonCurrentData -Settings $State.Settings)) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Download the game data first' }; return }
            $started = Start-PantheonDataJob -State $State -DeDropsOnly
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/gamedata/keep' {
            # (s54) Keep the current game version to compare later ones with, through any number of updates.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            # (2026-12-18, update readiness 1) A body { "build": "<snapshot id>" } keeps that snapshot instead.
            $keepBuild = ''
            if ($request.ContentLength64 -gt 0) {
                try { $keepBody = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                if ($keepBody -and $keepBody.PSObject.Properties['build']) { $keepBuild = [string]$keepBody.build }
                if ($keepBuild -and $keepBuild -notmatch '^snap-\d{14}-[0-9a-f]{8}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Not a snapshot' }; return }
            }
            $keep = $(if ($keepBuild) { Set-PantheonKeptData -Settings $State.Settings -Build $keepBuild } else { Set-PantheonKeptData -Settings $State.Settings })
            if (-not $keep.ok) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = $(if ($keepBuild) { 'No such snapshot' } else { 'Download the game data first' }) }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ kept = $keep.kept }
        }
        '/api/gamedata/keep/clear' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            Set-PantheonKeptData -Settings $State.Settings -Clear | Out-Null
            Send-PantheonJson -Response $response -Status 200 -Data @{ kept = $null }
        }
        '/api/catalogue' {
            # (normalise B) The kept catalogue of a game build (default: the current one): { version, build, builtAt,
            # skipped, wiki, rows: [{ id, name, kind, source, wikiAt }] }; 404 when there is none of this version yet
            # (the page then builds its own from the game data, as before).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $cb = [string]$query['build']
            if (-not $cb) { $cur = Get-PantheonCurrentData -Settings $State.Settings; if ($cur) { $cb = [string]$cur.build } }
            $kept = $(if ($cb) { Read-PantheonCatalogueCache -DataRoot $State.Settings.DataRoot -Build $cb } else { $null })
            if (-not $kept) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No catalogue kept for this game version yet' }; return }
            $cTag = Get-PantheonFileTag -Path $kept.path
            if (Test-PantheonNotModified -Request $request -Response $response -Tag $cTag -Revalidate) { return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($kept.path)) -Tag $cTag -Revalidate
        }
        '/api/gamedata/file' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $path = Get-PantheonExportFilePath -Settings $State.Settings -Build ([string]$query['build']) -Key ([string]$query['key'])
            if (-not $path) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such game data file' }; return }
            # (2026-12-18) The browser keeps the game data and asks whether it changed (public data, one address a build).
            $gTag = Get-PantheonFileTag -Path $path
            if (Test-PantheonNotModified -Request $request -Response $response -Tag $gTag -Revalidate) { return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($path)) -Tag $gTag -Revalidate
        }
        '/api/appupdate' {
            # (s57) Pantheon's own updates: what is known, and the switches.
            $user = Get-PantheonUserSettings -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonAppUpdateStatus -Settings $State.Settings -User $user -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot)
        }
        '/api/appupdate/check' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if ($env:PANTHEON_APPUPDATE -eq 'off') { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Looking for Pantheon updates is switched off in this copy.' }; return }
            [void](Invoke-PantheonAppUpdateCheck -Settings $State.Settings -NowMs (Get-PantheonNowMs))
            $user = Get-PantheonUserSettings -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonAppUpdateStatus -Settings $State.Settings -User $user -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot)
        }
        '/api/appupdate/install' {
            # "Click here to update": install the latest release into the separate install; a development folder is never written to.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $r = Install-PantheonAppUpdate -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status ($(if ($r.ok) { 200 } else { 409 })) -Data $r
        }
        '/api/appupdate/restart' {
            # Start the installed Pantheon (the version just installed) and end this one.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $launcher = Join-Path (Get-PantheonInstallRoot) 'Start-Pantheon.cmd'
            if (-not (Test-Path -LiteralPath $launcher)) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'No installed Pantheon to start yet.' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data @{ restarting = $true }
            [void](Restart-PantheonInstalled -State $State)
        }
        '/api/stop' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            $State.Running = $false
            Send-PantheonJson -Response $response -Status 200 -Data @{ stopping = $true }
        }
        default { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown API path' } }
    }
}

# (0.1.89, page costs) The page's own scripts and styles are named by build: index.html is served with ?v=<stamp> on
# each of its /js/ and /css/ tags, and a file asked for with the stamp now in force is kept by the browser for a year
# without asking again (a start used to ask again for all 330 files, each answered "not changed"). The stamp is the
# version (version.json, as tools\Set-Version.ps1 writes it) and a short fingerprint of the scripts' and styles'
# names, sizes and times, so a changed file under the same version (a copy being worked on) gets new names too. It is
# worked out again each time index.html is served (about 200 files looked at, nothing read) and kept for the files'
# own requests ($script:StaticStamp). A file asked for without the stamp, or with another, is answered as before:
# kept, but asked again each time (its tag).
# (0.1.89, static stamps) The pictures and fonts too (app\img, app\fonts): they are in the fingerprint, so a changed
# picture or font gives a new stamp; a stylesheet asked for with the stamp is served with ?v=<stamp> on each of its
# url(/img/...) and url(/fonts/...), and those files asked for with the stamp are kept a year as well. A picture
# changed under the same version: new stamp, so new names for index.html's tags, hence for the stylesheets, hence for
# their url()s. A page script that names a picture itself (a few pages: Refractory, Helminth, Nightwave) still asks
# without the stamp, as before.
$script:StaticStamp = ''
# (0.1.89, static stamps) The pictures' and fonts' part of the fingerprint (816 files, ~25 ms to list) is kept between
# serves of index.html (-Cached) and listed again when version.json's text changed (every update changes it: the
# updater copies the new files over the old and writes the new version) or the kept part is over a minute old. So a
# picture or font changed, added or taken out under the same version (a developer's edit, not an update) reaches a page
# drawn up to a minute later; a page drawn in that minute keeps the old one until the next stamp. The scripts and
# styles are listed on each serve, as before (~5 ms). (Checking the picture folders' write times as well cost ~3 ms a
# serve and still missed a picture written over in place, so the minute is the one rule.)
$script:StaticMediaCache = $null

function Get-PantheonStaticListing {
    param([string]$AppRoot, [string[]]$Dirs)
    $sb = New-Object System.Text.StringBuilder
    $rootLen = ([System.IO.Path]::GetFullPath($AppRoot).TrimEnd('\') + '\').Length
    foreach ($dir in $Dirs) {
        $d = Join-Path $AppRoot $dir
        if (-not [System.IO.Directory]::Exists($d)) { continue }
        $files = [System.IO.Directory]::GetFiles($d, '*', [System.IO.SearchOption]::AllDirectories); [Array]::Sort($files, [StringComparer]::OrdinalIgnoreCase)
        foreach ($f in $files) { $fi = [System.IO.FileInfo]::new($f); [void]$sb.Append($f.Substring($rootLen)).Append('|').Append($fi.Length).Append('|').Append($fi.LastWriteTimeUtc.Ticks).Append("`n") }
    }
    return $sb.ToString()
}

function Get-PantheonStaticStamp {
    param([string]$AppRoot, [string]$Version = '', [switch]$Cached)
    $vText = ''
    try { $vText = [System.IO.File]::ReadAllText((Join-Path (Split-Path -Parent $AppRoot) 'version.json')) } catch { }
    if (-not $Version) {
        $Version = $script:PantheonVersion
        try { $vj = $vText | ConvertFrom-Json; if ($vj.version) { $Version = [string]$vj.version } } catch { }
    }
    $code = Get-PantheonStaticListing -AppRoot $AppRoot -Dirs @('js', 'css')
    $media = $null
    if ($Cached) {
        $k = [System.IO.Path]::GetFullPath($AppRoot) + '|' + $vText; $c = $script:StaticMediaCache
        if ($c -and $c.Key -ceq $k -and ([DateTime]::UtcNow - $c.At).TotalSeconds -lt 60) { $media = $c.Listing }
    }
    if ($null -eq $media) {
        $media = Get-PantheonStaticListing -AppRoot $AppRoot -Dirs @('img', 'fonts')
        if ($Cached) { $script:StaticMediaCache = @{ Key = $k; Listing = $media; At = [DateTime]::UtcNow } }
    }
    $md5 = [System.Security.Cryptography.MD5]::Create()
    try { $hash = $md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($code + $media)) } finally { $md5.Dispose() }
    $hex = (($hash[0..3] | ForEach-Object { $_.ToString('x2') }) -join '')
    return (($Version -replace '[^0-9A-Za-z.]', '') + '-' + $hex)
}

function Set-PantheonStaticStamp {
    # index.html's local scripts and styles, each given ?v=<stamp> (a tag that already has a query is left alone).
    param([string]$Html, [string]$Stamp)
    $v = [uri]::EscapeDataString($Stamp)
    return [regex]::Replace($Html, '(<script\b[^>]*\bsrc="|<link\b[^>]*\brel="stylesheet"[^>]*\bhref=")(/(?:js|css)/[^"?#]+)(")', { param($m) $m.Groups[1].Value + $m.Groups[2].Value + '?v=' + $v + $m.Groups[3].Value })
}

function Set-PantheonCssStamp {
    # A stylesheet's url(/img/...) and url(/fonts/...), quoted or not, each given ?v=<stamp> (one with a query is left alone).
    param([string]$Css, [string]$Stamp)
    $v = [uri]::EscapeDataString($Stamp)
    return [regex]::Replace($Css, '(url\(\s*([''"]?))(/(?:img|fonts)/[^''")?#\s]+)(\2\s*\))', { param($m) $m.Groups[1].Value + $m.Groups[3].Value + '?v=' + $v + $m.Groups[4].Value })
}

# (0.1.89, page costs: script bundles) A cold start asked for 190 scripts, and the helper answers one request at a time:
# the last came at ~2.5 s. index.html as served now names each run of its scripts that stand next to each other (only
# space or comments between) as one script, /js/_bundle/<n>.js?v=<stamp>: the run's files one after another, in the
# same order, as the same globals (a page's top-level let/const are shared by all its classic scripts anyway). Kept:
# - a file is strict when its first statement is 'use strict', and a bundle is strict when its first file is: so a
#   bundle is a run of strict files or a run of files that are not (whose 'use strict' is inside a function, if any);
# - each file is followed by a line with ";" (a file that ends without one cannot run on into the next);
# - document.currentScript is the bundle's tag, whose address carries the stamp (pictures.js reads ?v from it);
# - each bundle ends with //# sourceMappingURL: an index source map (one section a file) that names each file and its
#   lines in the browser's tools (a //# sourceURL can name only a whole script).
# Not the same: a file that throws while it is first run stops the rest of its bundle (alone, only itself). index.html
# on disk, the files and the engine tests' page are unchanged. PANTHEON_STATIC_BUNDLES=off serves the tags as they are.
$script:StaticBundlePlan = $null   # @{ Stamp; Source (index.html as stamped); Html (with the bundles); Lists (n -> files) }
$script:StaticBundleBody = @{}     # "<stamp>|<n>" -> @{ Js = bytes; Map = bytes }

function Test-PantheonStrictScript {
    # $true when the script's first statement is 'use strict' (comments and space before it).
    param([string]$Text)
    $t = $Text.TrimStart([char]0xFEFF)
    return [regex]::IsMatch($t, '^(?:\s+|//[^\n]*\n|/\*[\s\S]*?\*/)*([''"])use strict\1')
}

function Set-PantheonStaticBundles {
    # index.html (already stamped): each run of two or more next-to-each-other strict local scripts as one bundle tag.
    param([string]$Html, [string]$Stamp, [string]$AppRoot)
    if ($env:PANTHEON_STATIC_BUNDLES -eq 'off' -or -not $Stamp) { return $Html }
    $plan = $script:StaticBundlePlan
    if ($plan -and $plan.Stamp -ceq $Stamp -and $plan.Source -ceq $Html) { return $plan.Html }
    $v = [uri]::EscapeDataString($Stamp)
    $tags = @([regex]::Matches($Html, '<script src="/js/([^"?#]+)\?v=' + [regex]::Escape($v) + '"></script>'))
    $runs = New-Object System.Collections.ArrayList; $run = $null; $prevEnd = -1
    foreach ($m in $tags) {
        $rel = $m.Groups[1].Value
        $file = Join-Path (Join-Path $AppRoot 'js') ($rel.Replace('/', '\'))
        $ok = $rel -notmatch '(^|/)\.\.(/|$)' -and [System.IO.File]::Exists($file)
        $strict = $ok -and (Test-PantheonStrictScript -Text ([System.IO.File]::ReadAllText($file)))
        $between = $(if ($prevEnd -ge 0) { $Html.Substring($prevEnd, $m.Index - $prevEnd) } else { '' })
        $next = $run -and $ok -and $runStrict -eq $strict -and [regex]::IsMatch($between, '^(?:\s|<!--[\s\S]*?-->)*$')
        if ($next) { [void]$run.Add($m) }
        else { if ($run -and $run.Count -ge 2) { [void]$runs.Add($run) }; $run = $(if ($ok) { New-Object System.Collections.ArrayList(, @($m)) } else { $null }); $runStrict = $strict }
        $prevEnd = $m.Index + $m.Length
    }
    if ($run -and $run.Count -ge 2) { [void]$runs.Add($run) }
    $lists = @{}; $sb = New-Object System.Text.StringBuilder; $at = 0; $n = 0
    foreach ($r in $runs) {
        $n++
        $lists[$n] = @($r | ForEach-Object { $_.Groups[1].Value })
        $first = $r[0]
        [void]$sb.Append($Html, $at, $first.Index - $at).Append('<script src="/js/_bundle/' + $n + '.js?v=' + $v + '"></script>')
        $at = $first.Index + $first.Length
        for ($i = 1; $i -lt $r.Count; $i++) { [void]$sb.Append($Html, $at, $r[$i].Index - $at); $at = $r[$i].Index + $r[$i].Length }
    }
    [void]$sb.Append($Html, $at, $Html.Length - $at)
    $script:StaticBundlePlan = @{ Stamp = $Stamp; Source = $Html; Html = $sb.ToString(); Lists = $lists }
    $script:StaticBundleBody = @{}
    return $script:StaticBundlePlan.Html
}

function Get-PantheonStaticBundle {
    # Bundle n of the current plan, made once a stamp: @{ Js; Map } (bytes), or $null.
    param([int]$Number, [string]$Stamp, [string]$AppRoot)
    $plan = $script:StaticBundlePlan
    if (-not $plan -or $plan.Stamp -cne $Stamp -or -not $plan.Lists.ContainsKey($Number)) { return $null }
    $key = $Stamp + '|' + $Number
    if ($script:StaticBundleBody.ContainsKey($key)) { return $script:StaticBundleBody[$key] }
    $v = [uri]::EscapeDataString($Stamp)
    $js = New-Object System.Text.StringBuilder; $sections = New-Object System.Collections.ArrayList; $line = 0
    foreach ($rel in $plan.Lists[$Number]) {
        $text = [System.IO.File]::ReadAllText((Join-Path (Join-Path $AppRoot 'js') ($rel.Replace('/', '\'))), $script:Utf8NoBom).TrimStart([char]0xFEFF).Replace("`r`n", "`n")
        if (-not $text.EndsWith("`n")) { $text += "`n" }
        $lines = $text.Split([char]10).Length - 1
        # Each line of the file is the same line of /js/<file>, from its start.
        $map = 'AAAA' + (';AACA' * [Math]::Max(0, $lines - 1))
        [void]$sections.Add([ordered]@{ offset = [ordered]@{ line = $line; column = 0 }; map = [ordered]@{ version = 3; sources = @('/js/' + $rel); names = @(); mappings = $map } })
        [void]$js.Append($text).Append(";`n")
        $line += $lines + 1
    }
    [void]$js.Append('//# sourceMappingURL=/js/_bundle/' + $Number + '.js.map?v=' + $v + "`n")
    $mapJson = ([ordered]@{ version = 3; file = '/js/_bundle/' + $Number + '.js'; sections = @($sections) } | ConvertTo-Json -Depth 6 -Compress)
    $body = @{ Js = $script:Utf8NoBom.GetBytes($js.ToString()); Map = $script:Utf8NoBom.GetBytes($mapJson) }
    $script:StaticBundleBody[$key] = $body
    return $body
}

function Invoke-PantheonStatic {
    param($Context, $State, [string]$Path)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    if ($Path -eq '/') { $Path = '/index.html' }
    $relative = $Path.TrimStart('/').Replace('/', '\')
    # (script bundles) A bundle of this build's scripts, or its source map; kept a year like the files.
    $bm = [regex]::Match($relative, '^js\\_bundle\\(\d{1,3})\.js(\.map)?$')
    if ($bm.Success) {
        $askedV = [string](Get-PantheonQuery -RawUrl $Context.Request.RawUrl)['v']
        $bundle = $(if ($askedV -and $askedV -ceq $script:StaticStamp) { Get-PantheonStaticBundle -Number ([int]$bm.Groups[1].Value) -Stamp $script:StaticStamp -AppRoot $State.Settings.AppRoot } else { $null })
        if (-not $bundle) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Not found' }; return }
        if ($bm.Groups[2].Success) { Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $bundle.Map -CacheSeconds 31536000 -Immutable }
        else { Send-PantheonResponse -Response $response -Status 200 -ContentType (Get-PantheonContentType -Extension '.js') -Body $bundle.Js -CacheSeconds 31536000 -Immutable }
        return
    }
    $full = [System.IO.Path]::GetFullPath((Join-Path $State.Settings.AppRoot $relative))
    $appRootFull = [System.IO.Path]::GetFullPath($State.Settings.AppRoot).TrimEnd('\') + '\'
    if (-not $full.StartsWith($appRootFull, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Not found' }
        return
    }
    $type = Get-PantheonContentType -Extension ([System.IO.Path]::GetExtension($full))
    if (-not $type) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Not found' }; return }
    if ($full.EndsWith('index.html', [System.StringComparison]::OrdinalIgnoreCase)) {
        $html = [System.IO.File]::ReadAllText($full, $script:Utf8NoBom).Replace('{{PANTHEON_TOKEN}}', $State.Token)
        $script:StaticStamp = Get-PantheonStaticStamp -AppRoot $State.Settings.AppRoot -Cached
        $html = Set-PantheonStaticStamp -Html $html -Stamp $script:StaticStamp
        $html = Set-PantheonStaticBundles -Html $html -Stamp $script:StaticStamp -AppRoot $State.Settings.AppRoot
        Send-PantheonResponse -Response $response -Status 200 -ContentType $type -Body ($script:Utf8NoBom.GetBytes($html))
    } else {
        # (2026-12-18) The page's own files: kept by the browser, which asks each time whether they changed (an update
        # of Pantheon changes them). index.html above is never kept: it carries this run's token.
        $sTag = Get-PantheonFileTag -Path $full
        $askedV = [string](Get-PantheonQuery -RawUrl $Context.Request.RawUrl)['v']
        if ($askedV -and $askedV -ceq $script:StaticStamp -and $relative -match '^(js|css|img|fonts)\\') {
            $sBody = [System.IO.File]::ReadAllBytes($full)
            if ($relative -match '^css\\') { $sBody = $script:Utf8NoBom.GetBytes((Set-PantheonCssStamp -Css ($script:Utf8NoBom.GetString($sBody)) -Stamp $script:StaticStamp)) }
            Send-PantheonResponse -Response $response -Status 200 -ContentType $type -Body $sBody -Tag $sTag -CacheSeconds 31536000 -Immutable
            return
        }
        if (Test-PantheonNotModified -Request $Context.Request -Response $response -Tag $sTag -Revalidate) { return }
        Send-PantheonResponse -Response $response -Status 200 -ContentType $type -Body ([System.IO.File]::ReadAllBytes($full)) -Tag $sTag -Revalidate
    }
}

function Invoke-PantheonPicture {
    # GET /picture?id=<game id>: the game's own picture of that thing, kept on this PC after its first use
    # (Pantheon.Pictures.psm1). Not under /api/ because an <img> cannot send the session token; it answers only
    # pictures DE's image list names, to this page (the host, origin and fetch-site checks still apply).
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $current = Get-PantheonCurrentData -Settings $State.Settings
    $picture = $null
    if ($current) { try { $picture = Get-PantheonPicture -Settings $State.Settings -Id ([string]$query['id']) -Build ([string]$current.build) } catch { $picture = $null } }
    if (-not $picture) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No picture' }; return }
    Send-PantheonResponse -Response $response -Status 200 -ContentType $picture.ContentType -Body ([System.IO.File]::ReadAllBytes($picture.Path)) -CacheSeconds 604800
}

function Invoke-PantheonWikiPicture {
    # GET /wikipic?file=<name>: a picture the game's own list lacks (a ware with no game item, a rank insignia), from
    # the WARFRAME Wiki, fetched once and kept on this PC (Pantheon.Wiki.psm1). Only files the shipped shop table
    # names; to this page only; never asked while the "wiki data" setting is off (the kept copy is still given).
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $picture = $null
    $was = $env:PANTHEON_WIKI
    try {
        if ((Get-PantheonUserSettings -Settings $State.Settings).wikiData -ne 'on') { $env:PANTHEON_WIKI = 'off' }
        $picture = Get-PantheonWikiPicture -Settings $State.Settings -File ([string]$query['file'])
    } catch { $picture = $null } finally { $env:PANTHEON_WIKI = $was }
    if (-not $picture) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No picture' }; return }
    Send-PantheonResponse -Response $response -Status 200 -ContentType $picture.ContentType -Body ([System.IO.File]::ReadAllBytes($picture.Path)) -CacheSeconds 604800
}

function Invoke-PantheonNewsView {
    # GET /newsview?id=<post>[&copy=forum]: (2026-12-17) a forum post's cleaned markup as a page of its own, for the
    # frame Huginn shows it in, styled by the forum's kept stylesheets (/forumstyle). Not under /api/ because a frame
    # cannot send the session token; it holds only DE's public post (nothing about the player), to this page only
    # (the host, origin and fetch-site checks still apply). Its own content policy: no script of its own at all; its
    # styles from this helper; the post's pictures and videos from where DE posted them (https only) and YouTube's
    # player (youtube-nocookie.com) only, loaded while the post is shown; only Pantheon's page may frame it.
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $page = $null
    try { $page = New-PantheonNewsView -Settings $State.Settings -Id ([string]$query['id']) -Copy ([string]$query['copy']) } catch { $page = $null }
    if (-not $page) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such post' }; return }
    Send-PantheonResponse -Response $response -Status 200 -ContentType 'text/html; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($page)) `
        -Policy "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src https:; frame-src https://www.youtube-nocookie.com; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
}

function Invoke-PantheonVideoView {
    # GET /videoview?v=<video id> or ?list=<UU uploads playlist id>: (plan 58) the Videos app's player: a page holding
    # only YouTube's own embedded player (privacy-enhanced, youtube-nocookie.com) for one video, or for a creator's
    # uploads (the channel id with UC changed to UU; YouTube's player shows the list itself, nothing is read here). Not under /api/ because a frame cannot send the session
    # token; it holds nothing about the player. The video never starts by itself (autoplay=0, and the frame is not
    # allowed to autoplay): the player presses play. Its own content policy: no script, its frame from youtube-nocookie.com
    # only, framed by Pantheon's page only. Its referrer policy sends this page's origin (only "http://127.0.0.1:<port>")
    # to YouTube, because YouTube's embedded player refuses to play without it (its "error 153").
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $id = [string]$query['v']; $listId = [string]$query['list']
    # (2026-12-18, Bragi's mini player) enablejsapi=1 with this page's origin lets Bragi's Play and Pause buttons send
    # YouTube's player its own commands (postMessage); nothing is read back and nothing starts by itself.
    $api = '&amp;enablejsapi=1&amp;origin=' + [Uri]::EscapeDataString([string]$State.Origin)
    if ($id -cmatch '^[A-Za-z0-9_-]{11}\z') { $src = 'https://www.youtube-nocookie.com/embed/' + $id + '?rel=0&amp;autoplay=0' + $api }
    elseif ($listId -cmatch '^UU[A-Za-z0-9_-]{22}\z') { $src = 'https://www.youtube-nocookie.com/embed/videoseries?list=' + $listId + '&amp;rel=0&amp;autoplay=0' + $api }
    else { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such video' }; return }
    $page = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>YouTube player</title>' +
        '<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%;display:block}</style></head><body>' +
        '<iframe src="' + $src + '" title="YouTube video player" referrerpolicy="strict-origin-when-cross-origin" ' +
        'allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" allowfullscreen></iframe></body></html>'
    Send-PantheonResponse -Response $response -Status 200 -ContentType 'text/html; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($page)) -Referrer 'strict-origin-when-cross-origin' `
        -Policy "default-src 'none'; style-src 'unsafe-inline'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
}

function Invoke-PantheonForumStyle {
    # GET /forumstyle?file=<name>.css: one of the forum's theme stylesheets Huginn keeps (news\forum-style), for /newsview.
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $file = $null
    try { $file = Get-PantheonForumStyleFile -Settings $State.Settings -Name ([string]$query['file']) } catch { $file = $null }
    if (-not $file) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such stylesheet' }; return }
    Send-PantheonResponse -Response $response -Status 200 -ContentType 'text/css; charset=utf-8' -Body ([System.IO.File]::ReadAllBytes($file)) -CacheSeconds 86400
}

function Invoke-PantheonWikiIcon {
    # GET /wikiicon?file=<name>: an Incarnon evolution's icon, fetched once from the WARFRAME Wiki, where it is
    # hosted, and kept on this PC (Pantheon.Pictures.psm1). Only files the shipped table lists; to this page only.
    param($Context, $State)
    $response = $Context.Response
    if ($Context.Request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
    $query = Get-PantheonQuery -RawUrl $Context.Request.RawUrl
    $icon = $null
    try { $icon = Get-PantheonWikiIcon -Settings $State.Settings -File ([string]$query['file']) } catch { $icon = $null }
    if (-not $icon) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No picture' }; return }
    Send-PantheonResponse -Response $response -Status 200 -ContentType $icon.ContentType -Body ([System.IO.File]::ReadAllBytes($icon.Path)) -CacheSeconds 604800
}

function Invoke-PantheonRequest {
    param($Context, $State)
    $refusal = Test-PantheonRequestAllowed -Request $Context.Request -State $State
    if ($refusal) {
        Send-PantheonJson -Response $Context.Response -Status $refusal[0] -Data @{ error = $refusal[1] }
        return
    }
    $path = ($Context.Request.RawUrl -split '\?', 2)[0]
    if ($path.StartsWith('/api/')) { Invoke-PantheonApi -Context $Context -State $State -Path $path }
    elseif ($path -eq '/picture') { Invoke-PantheonPicture -Context $Context -State $State }
    elseif ($path -eq '/wikiicon') { Invoke-PantheonWikiIcon -Context $Context -State $State }
    elseif ($path -eq '/wikipic') { Invoke-PantheonWikiPicture -Context $Context -State $State }
    elseif ($path -eq '/newsview') { Invoke-PantheonNewsView -Context $Context -State $State }
    elseif ($path -eq '/forumstyle') { Invoke-PantheonForumStyle -Context $Context -State $State }
    elseif ($path -eq '/videoview') { Invoke-PantheonVideoView -Context $Context -State $State }
    else { Invoke-PantheonStatic -Context $Context -State $State -Path $path }
}

function Start-PantheonHelper {
    # Runs until the console window closes, POST /api/stop arrives or Quit is chosen in the tray. Returns an exit code.
    $settings = Get-PantheonSettings
    foreach ($dir in @($settings.DataRoot, $settings.ConfigRoot)) {
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    }
    # (normalise C, 2026-12-19) Stored files brought to their current shape before anything reads them (each
    # migration once, with a copy kept first; one that fails is undone and Pantheon starts anyway).
    $migrated = $null
    try { $migrated = Invoke-PantheonMigrations -ConfigRoot $settings.ConfigRoot -DataRoot $settings.DataRoot } catch { $migrated = [pscustomobject]@{ ran = @(); failed = $null; problem = [string]$_.Exception.Message; stores = $null } }
    if ($migrated -and $migrated.problem) { Write-Host ('Pantheon: ' + $migrated.problem) }
    $state = [pscustomobject]@{
        Settings  = $settings
        Token     = (New-PantheonToken)
        Origin    = "http://127.0.0.1:$($settings.Port)"
        StartedAt = (Get-PantheonNowMs)
        Running   = $true
        DataJob   = $null
        AccountJob = $null
        LedgerJob  = $null   # (after 0.1.89) the mission ledger after an AlecaFrame import, in the readings' runspace (Start-PantheonLedgerJob)
        Connect    = $null
        EeJob      = $null
        EeKindsJob = $null   # (0.1.89) the line kinds' count, in the readings' runspace (Start-PantheonEeKindsJob)
        EeKindsAsked = [long]0   # (0.1.89) when Hermes last asked for the kinds while a count was due
        GcDueAt    = [long]0   # (0.1.89) an import's garbage, collected at the next quiet moment (Set-PantheonGcDue)
        GcLast     = $null    # (0.1.89) that collection's pause and private bytes (Invoke-PantheonGcAfterImport)
        EeRunspace = $null   # (2026-12-18, wave C [67]) the kept runspace the EE.log readings run in (Get-PantheonEeReader)
        EeHung     = (New-Object System.Collections.ArrayList)   # (2026-12-18, wave C [68]) readings stopped as hung, let go once they end
        Live       = $null
        LogWatch   = $null   # (2026-12-12) the EE.log watcher, dev builds only (Pantheon.LogWatch.psm1)
        EeWatch    = [pscustomobject]@{ checkedAt = 0; readStamp = $null; readAt = 0; handled = $true; found = $false; lastResult = $null
            endedAt = [long]0; tookMs = [long]0; lastMission = [long]0; momentDone = $null; momentSeen = $false; owed = $false }   # (2026-12-15) Update-PantheonEeLogWatch
        GameFiles  = [pscustomobject]@{ checkedAt = [long]0; eelog = $null; aleca = $null; note = $null }   # (plan 62) Update-PantheonGameFilesWatch
        AlecaWatch = [pscustomobject]@{ checkedAt = 0; stamp = $null; changedAt = 0; importedStamp = $null; handled = $true; found = $false; lastResult = $null }
        NewsJob    = $null
        OverframeJob = $null; RelicRead = $null   # (2026-12-18) the relic reward screen being read (Pantheon.RelicScreen.psm1)
        DuviriSeenKeys = $null; DuviriSeenFor = $null   # (2026-12-19) the Cave offers already kept, and the file they are of (Save-PantheonDuviriSeen)
        NewsWatch  = [pscustomobject]@{ checkedAt = 0; handled = $true; lastRun = $null }
        VideosJob  = $null   # (plan 58) the Videos app's channel checks
        VideosWatchAt = [long](Get-PantheonNowMs) - 240000   # first look a minute after start
        AppUpdateWatch = [pscustomobject]@{ checkedAt = 0 }
        DeWatch    = [pscustomobject]@{ checkedAt = [long](Get-PantheonNowMs); job = $null; tried = @{}; notBefore = @{}; last = @{}; lastResult = $null }   # (plan 52) Update-PantheonDeWatch
        EventWatch = [pscustomobject]@{ checkedAt = [long](Get-PantheonNowMs) - 30000; job = $null; done = @{} }   # (data convergence) Update-PantheonEventWatch
        DeDropsCheckedAt = [long](Get-PantheonNowMs)   # first daily check 10 minutes after start (Huginn N-D)
        # R143: the background watch (world state, new game builds, phone alerts) and the tray icon.
        UpdaterClock = [pscustomobject]@{ at = 0L }   # plan 32: when the game updater last took a step
        Overlay = $null; Trail = $null; OverlaySeen = @{ id = $null }; GaugeCurve = $null; RainCurve = $null; Joker = $null; BoostLog = $null; Perf = $null; OverlayFaults = $null; Answers = $null   # s59, plan 46 C6: toasts over the game; the boss and Black Rain chance curves (2026-12-11, 2026-12-12)
        UpdaterPanel = $null                           # plan 32: the window on top while an update is seen through
        Watch      = [pscustomobject]@{ checkedAt = 0L; trayAt = 0L; on = $false; worldAt = 0L; dataTriedAt = 0L; lastRound = 0L; lastFound = 0; lastSentAt = 0L; roundListAt = 0L; foundryAt = 0L; jobHandled = $true; failedSignature = ''; problem = '' }
        WatchJob   = $null
        CatalogueJob = $null   # (normalise B) the kept catalogue's first build, for a game version that has none yet
        WorldJob   = $null   # (2026-12-15) the world state's fetch and the round's working-out, in the background
        WorldView  = $null   # (2026-12-15) the view of the kept world state, worked out once for each copy
        WorldJobsLeft = (New-Object System.Collections.ArrayList)   # (2026-12-15) world jobs given up on, until they end
        Tray       = $null
        ShopJob    = $null   # plan 24 step 5: a build of the shop table on this PC, in the background
        CephalonTest = $null # plan 26: the local AI's test question, in the background
        CephalonTurn = $null # plan 26 step 2: one turn of a question to the local AI, in the background
        # Plan 25: Pantheon's own window; how this start opened ('window', 'browser', 'none') and why; a named
        # Windows event a second start sets to bring the running Pantheon to the front; how often that was asked.
        Window      = $null
        SiteBrowser = $null; SiteBrowserProblem = ''; SiteBrowserAsks = [pscustomobject]@{ count = 0; at = [long]0; last = '' }   # (2026-12-19) Pantheon.SiteBrowser.psm1
        WindowPlan  = [ordered]@{ mode = 'none'; why = '' }
        WindowShows = 0
        ShowEvent   = $null
        AppName     = (Get-PantheonAppName -Settings $settings)   # (s57) "Pantheon (dev build)" in a development folder
    }
    $showEventName = "Local\Pantheon.Open.$($settings.Port)"
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://127.0.0.1:$($settings.Port)/")
    try {
        $listener.Start()
    } catch {
        # Session 6: started again (a shortcut) while Pantheon runs: open the running one instead.
        if (Test-PantheonAlreadyRunning -Url "$($state.Origin)/") {
            Write-Host "Pantheon is already running at $($state.Origin)/ : opening it."
            # Plan 25: the running Pantheon is asked to show itself (its own window comes to the front, or it opens
            # the browser). A Pantheon from before plan 25 has no such event: the browser is opened from here.
            $asked = $false
            try { $running = [System.Threading.EventWaitHandle]::OpenExisting($showEventName); [void]$running.Set(); $running.Close(); $asked = $true } catch { }
            if (-not $asked -and -not $settings.NoBrowser) { Start-Process "$($state.Origin)/" }
            return 0
        }
        Write-Host "Pantheon could not start: port $($settings.Port) is in use or blocked. ($($_.Exception.Message))"
        return 1
    }
    # (2026-12-18, the owner: "a full performance, speed, efficiency, and stability pass") A request whose body stops
    # arriving is dropped after 15 s. The helper answers one request at a time, and it read the body until Windows'
    # own limit of two minutes: one such request froze every answer to the page for 121 s (made-up client). A whole
    # inventory (64 MB at most) comes in well within this from the page on the same PC.
    # Tests: PANTHEON_BODY_WAIT_SEC (1 to 120) for a shorter wait.
    $bodyWait = $script:BodyWaitSec; if ([string]$env:PANTHEON_BODY_WAIT_SEC -match '^\d{1,3}$' -and [int]$env:PANTHEON_BODY_WAIT_SEC -ge 1 -and [int]$env:PANTHEON_BODY_WAIT_SEC -le 120) { $bodyWait = [int]$env:PANTHEON_BODY_WAIT_SEC }
    try { $listener.TimeoutManager.EntityBody = [TimeSpan]::FromSeconds($bodyWait) } catch { Write-Host "Request time limit not set: $($_.Exception.Message)" }
    $url = "$($state.Origin)/"
    Write-Host "Pantheon $($script:PantheonVersion) is running at $url"
    Write-Host 'Pantheon keeps running with an icon near the clock (Quit Pantheon there stops it). Closing this window also stops it.'
    # (2026-12-19, data convergence step 2) Once: the stores kept for the whole PC move to the chosen account (a copy is
    # kept in <data>\backups\account-stores-<ms>), and EE.log's kept sessions are given their account where it can be told.
    try { $storesMoved = Invoke-PantheonAccountStoreMigration -Settings $settings; if ($storesMoved -and @($storesMoved.moved).Count) { Write-Host ('Kept with your account now: ' + (@($storesMoved.moved) -join ', ')) } } catch { Write-Host "The account's stores were not moved: $($_.Exception.Message)" }
    try { [void](Update-PantheonEeSessionAccounts -Settings $settings) } catch { Write-Host "EE.log sessions not given their account: $($_.Exception.Message)" }
    try {
        if ($settings.DryRun) { return 0 }
        # Refresh game data in the background when the game has been updated since the last download.
        $startWorld = $null
        if ($env:PANTHEON_NO_AUTODATA -ne '1') {
            $startWorld = Update-PantheonWorldState -Settings $settings
            if ($startWorld.ok) {
                $currentData = Get-PantheonCurrentData -Settings $settings
                $startStatus = Get-PantheonDataStatus -State $state
                if ($startStatus.needsUpdate) {
                    Write-Host 'Game data is older than the game: downloading in the background.'
                    [void](Start-PantheonDataJob -State $state -BuildLabel $startWorld.buildLabel)
                }
                elseif ($currentData -and $currentData.build -and -not (Read-PantheonCatalogueCache -DataRoot $settings.DataRoot -Build ([string]$currentData.build))) {
                    [void](Start-PantheonCatalogueJob -State $state -Build ([string]$currentData.build))
                }
            }
        }
        if ($startWorld -and $startWorld.ok) { $state.Watch.worldAt = [long]$startWorld.fetchedAt; $state.Watch.dataTriedAt = Get-PantheonNowMs }
        try { $state.ShowEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, $showEventName) } catch { Write-Host "Open-again signal: $($_.Exception.Message)" }
        # R143: a tray icon (Open, phone alerts, the helper window, Quit); the helper window hides once it is up.
        $startUser = Get-PantheonUserSettings -Settings $settings
        $trayIcon = Get-PantheonIconPath -Settings $settings -Style $startUser.icon
        if ($env:PANTHEON_NO_TRAY -ne '1') {
            try { $state.Tray = Start-PantheonTray -Url $url -IconPath $trayIcon -HideConsole:($env:PANTHEON_TRAY_HIDE -ne '0') -Name $state.AppName } catch { Write-Host "No tray icon: $($_.Exception.Message)" }
        }
        # Plan 25: Pantheon's own window; the browser where that cannot be had (and it says why in Settings).
        $state.WindowPlan = Get-PantheonWindowPlan -Settings $settings -User $startUser
        if ($state.WindowPlan.mode -eq 'window') {
            try {
                $state.Window = Start-PantheonWindow -Url $url -Origin $state.Origin -DataFolder (Join-Path $settings.DataRoot 'window') -IconPath $trayIcon `
                    -Place (Get-PantheonWindowPlace -Settings $settings) -Zoom ([int]$startUser.textSize) `
                    -KeepRunning ((Get-PantheonCloseAction -User $startUser -HasTray ([bool]$state.Tray)) -eq 'hide') -Name $state.AppName
                if ($state.Tray) { $state.Tray.Box.WindowMode = $true }
                Write-Host 'Pantheon is open in its own window.'
            } catch {
                Write-Host $_.Exception.Message
                $state.WindowPlan = [ordered]@{ mode = 'browser'; why = [string]$_.Exception.Message }
            }
        } elseif ($state.WindowPlan.why) { Write-Host "Opening in the browser: $($state.WindowPlan.why)" }
        if ($state.WindowPlan.mode -eq 'browser') { Start-Process $url }
        # Session 6: the Desktop and Start menu shortcuts, once (Settings has a button to make them again).
        try { [void](Invoke-PantheonFirstShortcuts -State $state) } catch { Write-Host "Shortcuts: $($_.Exception.Message)" }
        try { Update-PantheonGameFilesWatch -State $state -Force } catch { Write-Host "Game files: $($_.Exception.Message)" }   # (plan 62) before the first look at either file
        # (2026-12-19, the pauses) A request's wait before its route starts (the helper answers one at a time, between its
        # watches) and the whole process stopped by the collection of memory, measured for /api/perf
        # (helper/PantheonClock.cs). Without it (not compiled), the helper runs as before.
        $clock = $false
        try {
            if (-not ('Pantheon.Arrival' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonClock.cs'), [System.Text.Encoding]::UTF8)) -Language CSharp }
            [Pantheon.Pauses]::Start(); $clock = $true
            [AppDomain]::MonitoringIsEnabled = $true   # the memory each step makes (/api/perf); it cannot be turned off again
        } catch { Write-Host "Pause clock: $($_.Exception.Message)" }
        # The next request is listened for before the live look that follows each request (that look can take seconds),
        # so a request that comes during it is noted when it came, not when the loop got back to listening.
        $pending = $null; $askedFrom = 0
        $queuedFrom = $null; $takenAt = 0   # (2026-12-20) the request queued behind another: where the helper listened again, and after what
        while ($state.Running) {
            # Wait in short steps so a stop request or a closing runspace ends the loop promptly.
            if (-not $pending) {
                if ($clock) { [Pantheon.Arrival]::Listening() }
                $askedFrom = $(if ($clock) { [Pantheon.Arrival]::Now } else { 0 })
                $pending = $(if ($clock) { $listener.BeginGetContext([Pantheon.Arrival]::Callback, $null) } else { $listener.BeginGetContext($null, $null) })
            }
            while (-not $pending.AsyncWaitHandle.WaitOne(500)) {
                if (-not $state.Running) { break }
                try { [void](Invoke-PantheonGcAfterImport -State $state) } catch { Write-Host "Collection after an import: $($_.Exception.Message)" }
                $sw = [System.Diagnostics.Stopwatch]::StartNew()   # (2026-12-15) each step timed: /api/perf
                try { Update-PantheonGameFilesWatch -State $state } catch { Write-Host "Game files: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'game files' -Watch $sw
                try { Update-PantheonAlecaWatch -State $state } catch { Write-Host "AlecaFrame watch: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'AlecaFrame watch' -Watch $sw
                try { Update-PantheonDeWatch -State $state } catch { Write-Host "DE check: $($_.Exception.Message)" }
                try { Update-PantheonEventWatch -State $state } catch { Write-Host "Event log: $($_.Exception.Message)" }
                try { Update-PantheonEeLogWatch -State $state } catch { Write-Host "EE.log watch: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'EE.log watch' -Watch $sw
                try { Update-PantheonLiveWatch -State $state } catch { Write-Host "Live companion: $($_.Exception.Message)$(if ($env:PANTHEON_DEBUG) { " | " + (($_.ScriptStackTrace -split "`n" | Select-Object -First 3) -join " < ") })" }
                Add-PantheonPerf -State $state -Name 'live (the whole look)' -Watch $sw -SlowMs 100000
                try { Update-PantheonNewsWatch -State $state } catch { Write-Host "News watch: $($_.Exception.Message)" }
                try { [void](Close-PantheonCutoutIfIdle) } catch { Write-Host "Picture cut-out: $($_.Exception.Message)" }   # (looks step 5) the model freed a minute after the last picture
                Add-PantheonPerf -State $state -Name 'news watch' -Watch $sw
                try { Update-PantheonDeDropsWatch -State $state } catch { Write-Host "Drop tables watch: $($_.Exception.Message)" }
                try { Update-PantheonVideosWatch -State $state } catch { Write-Host "Videos watch: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'drop tables watch' -Watch $sw
                try { Update-PantheonBackgroundWatch -State $state } catch { Write-Host "Background watch: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'background watch' -Watch $sw
                try { Update-PantheonUpdaterWatch -State $state } catch { Write-Host "Game updater: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'game updater' -Watch $sw
                try { Update-PantheonAppUpdateWatch -State $state } catch { Write-Host "Pantheon updates: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'Pantheon updates' -Watch $sw
                if ($state.Tray) { try { Update-PantheonTrayState -State $state } catch { Write-Host "Tray: $($_.Exception.Message)" } }
                Add-PantheonPerf -State $state -Name 'tray' -Watch $sw
                try { Update-PantheonWindowState -State $state } catch { Write-Host "Window: $($_.Exception.Message)" }
                try { Update-PantheonSiteBrowserState -State $state } catch { Write-Host "Site browser: $($_.Exception.Message)" }
                Add-PantheonPerf -State $state -Name 'window' -Watch $sw
            }
            if (-not $pending.IsCompleted) { break }
            # Busy periods must not starve the watches (each limits itself to one check per 2 s).
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            try { Update-PantheonAlecaWatch -State $state } catch { Write-Host "AlecaFrame watch: $($_.Exception.Message)" }
            try { Update-PantheonEeLogWatch -State $state } catch { Write-Host "EE.log watch: $($_.Exception.Message)" }
            try { Update-PantheonWindowState -State $state } catch { Write-Host "Window: $($_.Exception.Message)" }   # a closed window or an "open" ask must not wait for a quiet moment
            Add-PantheonPerf -State $state -Name 'watches before a request' -Watch $sw
            $context = $listener.EndGetContext($pending); $pending = $null
            # how long it waited since the listener got it (-1: not known)
            $waitMs = -1
            if ($clock) { $got = [Pantheon.Arrival]::Last; if ($got -ge $askedFrom) { $waitMs = [int][Pantheon.Arrival]::Ms($got, [Pantheon.Arrival]::Now) } }
            $askedPath = ([string]$context.Request.RawUrl -split '\?', 2)[0]
            # (2026-12-20, the /api/perf blind spot) A request that came while the one before was being answered waited in
            # the queue, unseen by the clock (it only runs while the helper listens); when the helper listened again it was
            # taken at once. One taken within 2 ms of listening again after a request is counted as queued behind that one,
            # its wait at most the time since the one before was taken (that one's answer and what followed it).
            if ($clock -and $queuedFrom -and $got -ge $queuedFrom.at -and [Pantheon.Arrival]::Ms($queuedFrom.at, $got) -le 2) {
                Add-PantheonPerf -State $state -Name 'a request queued behind another' -Ms $queuedFrom.upToMs -SlowMs 150 -Extra @{ path = $askedPath; behind = $queuedFrom.behind; upToMs = $queuedFrom.upToMs }
            }
            $queuedFrom = $null; $takenAt = $(if ($clock) { [Pantheon.Arrival]::Now } else { 0 })
            if ($waitMs -ge 0) {
                # (2026-12-19, the look waits) a wait of 150 ms or more is listed with the steps that ended while it waited
                # (the longest four)
                $waitEx = @{ path = $askedPath }
                if ($waitMs -ge 150 -and $state.Perf -and $state.Perf.ContainsKey('last')) {
                    $since = (Get-PantheonNowMs) - $waitMs
                    $waitEx.during = (@($state.Perf.last | Where-Object { $_.at -ge $since } | Sort-Object { - $_.ms } | Select-Object -First 4 | ForEach-Object { "$($_.step) $($_.ms)" }) -join '; ')
                }
                Add-PantheonPerf -State $state -Name 'a request waiting to be answered' -Ms $waitMs -Extra $waitEx -SlowMs 150
            }
            $sw.Restart()
            try {
                Invoke-PantheonRequest -Context $context -State $state
            } catch {
                try { Send-PantheonJson -Response $context.Response -Status 500 -Data @{ error = 'Internal error' } } catch { }
                Write-Host "Request failed: $($_.Exception.Message)"
            }
            # (a slow one notes how long it had waited first; a long wait is noted by itself, above)
            Add-PantheonPerf -State $state -Name $(if ($askedPath.StartsWith('/api/')) { "request $askedPath" } else { 'request (a file)' }) -Watch $sw -Extra @{ waitMs = $waitMs }
            if ($clock -and $state.Running) {
                [Pantheon.Arrival]::Listening()
                $askedFrom = [Pantheon.Arrival]::Now
                $queuedFrom = @{ at = $askedFrom; behind = $askedPath; upToMs = [int][Pantheon.Arrival]::Ms($takenAt, $askedFrom) }   # (the queued requests, above)
                $pending = $listener.BeginGetContext([Pantheon.Arrival]::Callback, $null)
            }
            # (2026-12-15, the owner: "more resilient to freezing") The live companion too (it limits itself to one look
            # per 450 ms): a page asking once a second (Heimdall's own does) left it one look a second instead of two.
            try { Update-PantheonLiveWatch -State $state } catch { Write-Host "Live companion: $($_.Exception.Message)" }
            Add-PantheonPerf -State $state -Name 'live (the whole look)' -Watch $sw -SlowMs 100000
        }
        return 0
    } finally {
        $listener.Close()
        # (2026-12-15) The dev watcher's files are written every 10 minutes: what it has seen since is written now.
        if ($state.LogWatch -and $state.LogWatch['duviri']) { try { Stop-PantheonDuviriRecorder -Rec $state.LogWatch['duviri'] } catch { } }
        if ($state.LogWatch) { try { [void](Save-PantheonLogWatchAtStop -Watch $state.LogWatch -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())) } catch { Write-Host "Log watcher: its files were not written at the stop: $($_.Exception.Message)" } }
        if ($state.DataJob) { try { if (-not $state.DataJob.Handle.IsCompleted) { $state.DataJob.Shell.Stop() }; $state.DataJob.Shell.Dispose() } catch { } }
        if ($state.AccountJob) { try { if (-not $state.AccountJob.Handle.IsCompleted) { $state.AccountJob.Shell.Stop() }; $state.AccountJob.Shell.Dispose() } catch { } }
        if ($state.Connect) { try { Stop-PantheonConnect -Settings $state.Settings -State $state } catch { } }  # close an open login, wipe its throwaway profile
        Stop-PantheonEeReaderAtStop -State $state   # the ledger's working-out and a reading (each given 3 s), then the readings' runspace
        if ($state.PSObject.Properties['EeHung']) { foreach ($h in @($state.EeHung)) { try { if ($h.Handle.IsCompleted) { $h.Shell.Dispose(); if ($h.Runspace) { $h.Runspace.Dispose() } } } catch { } } }
        if ($state.NewsJob) { try { if (-not $state.NewsJob.Handle.IsCompleted) { $state.NewsJob.Shell.Stop() }; $state.NewsJob.Shell.Dispose() } catch { } }
        if ($state.VideosJob) { try { if (-not $state.VideosJob.Handle.IsCompleted) { $state.VideosJob.Shell.Stop() }; $state.VideosJob.Shell.Dispose() } catch { } }
        if ($state.WatchJob) { try { if (-not $state.WatchJob.Handle.IsCompleted) { $state.WatchJob.Shell.Stop() }; $state.WatchJob.Shell.Dispose() } catch { } }
        if ($state.WorldJob) { try { if (-not $state.WorldJob.Handle.IsCompleted) { $state.WorldJob.Shell.Stop() }; $state.WorldJob.Shell.Dispose() } catch { } }
        if ($state.ShopJob) { try { if (-not $state.ShopJob.Handle.IsCompleted) { $state.ShopJob.Shell.Stop() }; $state.ShopJob.Shell.Dispose() } catch { } }
        if ($state.CephalonTurn) { try { if (-not $state.CephalonTurn.Handle.IsCompleted) { $state.CephalonTurn.Shell.Stop() }; $state.CephalonTurn.Shell.Dispose() } catch { } }
        if ($state.CephalonTest) { try { if (-not $state.CephalonTest.Handle.IsCompleted) { $state.CephalonTest.Shell.Stop() }; $state.CephalonTest.Shell.Dispose() } catch { } }
        if ($state.Window) { try { Stop-PantheonWindow -Window $state.Window } catch { }; try { [void](Save-PantheonWindowPlace -Settings $state.Settings -Place $state.Window.Box.Place) } catch { } }
        if ($state.SiteBrowser) { try { Stop-PantheonSiteBrowser -Browser $state.SiteBrowser } catch { } }
        if ($state.ShowEvent) { try { $state.ShowEvent.Close() } catch { } }
        if ($state.Tray) { try { Stop-PantheonTray -Tray $state.Tray } catch { } }
        if ($state.UpdaterPanel) { try { Stop-PantheonUpdaterPanel -Panel $state.UpdaterPanel } catch { } }
    if ($state.Trail) { try { Stop-PantheonTrailReader -Reader $state.Trail } catch { } }
    if ($state.Overlay) { try { Stop-PantheonOverlay -Overlay $state.Overlay } catch { } }
    }
}

Export-ModuleMember -Function Start-PantheonAccountJob, Test-PantheonLedgerJobRunning, Start-PantheonLedgerJob, Stop-PantheonEeReaderAtStop, Set-PantheonGcDue, Invoke-PantheonGcAfterImport, Test-PantheonEeKindsJobRunning, Start-PantheonEeKindsJob, Update-PantheonEeKindsWatch, Request-PantheonEeKindsCount, Clear-PantheonEeIdleMemory, Get-PantheonEeIdleMs, Update-PantheonRelicScreen, Save-PantheonDuviriSeen, Start-PantheonEeJob, Test-PantheonEeJobHung, Get-PantheonEeReadMaxMs, Get-PantheonEeReader, Get-PantheonModuleFilesStamp, Get-PantheonDuviriSeen, Start-PantheonHelper, Get-PantheonSettings, Update-PantheonWorldState, Get-PantheonWorldStateWait, Get-PantheonEeLogReadEvery, Get-PantheonEeLogReadMoment, Test-PantheonEeLogReadNow, Get-PantheonEeLogReadPlan, Set-PantheonEeLogReadStarted, Update-PantheonBackgroundWatch, Invoke-PantheonWatchRound, Update-PantheonTrayState, Update-PantheonWindowState, Open-PantheonPage, Get-PantheonWindowStatus, Get-PantheonUserSettings, Save-PantheonUserSettings, Invoke-PantheonFirstShortcuts, Test-PantheonFirstShortcutsAllowed, Test-PantheonAlreadyRunning
