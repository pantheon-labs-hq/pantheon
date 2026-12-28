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

Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Read-PantheonOwnFile (no -Force: one copy with the modules that use it)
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
Import-Module (Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')   # (2026-12-25, memory) no -Force: one copy with Merge, Events and Live (see Pantheon.Merge.psm1)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1') -Force   # (2026-12-26) failures of steps that stop nothing, handed to the loop
Import-Module (Join-Path $PSScriptRoot 'Pantheon.KillCheck.psm1') -Force   # (2026-12-25) missions' kills as the game counted them
Import-Module (Join-Path $PSScriptRoot 'Pantheon.LineKinds.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Live.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Builds.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.News.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Overframe.psm1') -Force   # (2026-12-18) a build saved on Overframe, read from its page (before NewsBrowser: it loads that module again)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.NewsBrowser.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Goals.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1') -Force   # (2026-12-19, step 2c) the stores kept per account
Import-Module (Join-Path $PSScriptRoot 'Pantheon.MissionTally.psm1') -Force   # (2026-12-25) each mission's kills and downs, kept when it is over
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Radio.psm1') -Force   # (2026-12-28) what was said on the radio in each mission, and the lines picked to be told
Import-Module (Join-Path $PSScriptRoot 'Pantheon.ArchimedeaWeeks.psm1') -Force   # (2026-12-28) your past Archimedea setups
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Fusions.psm1') -Force   # (2026-12-25) what each mod's rank-up cost and when, from the log
Import-Module (Join-Path $PSScriptRoot 'Pantheon.PortauGames.psm1') -Force   # (2026-12-25) each game of Portau move by move, kept when it is over
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Schedules.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Invigorations.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Oracle.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Market.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.RelicScreen.psm1') -Force   # (2026-12-18) the relic reward screen, read by itself
Import-Module (Join-Path $PSScriptRoot 'Pantheon.VaultMarks.psm1') -Force   # (2026-12-27) a Fornax Spy vault's consoles marked in the code's order
Import-Module (Join-Path $PSScriptRoot 'Pantheon.RivenScreen.psm1') -Force   # (2026-12-26) the Riven check: a Riven card's rolls read off the game's screen, while you ask for it
Import-Module (Join-Path $PSScriptRoot 'Pantheon.VendorPrices.psm1') -Force   # (2026-12-22) vendors' prices read from their confirm panels (off until turned on)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.CalendarOwned.psm1') -Force   # (2026-12-25) how many you have of what the 1999 calendar offers, over the game
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Wiki.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.OutsideReads.psm1') -Force   # (2026-12-26) what may need the internet, worked out beside the loop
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
Import-Module (Join-Path $PSScriptRoot 'Pantheon.OldCopies.psm1') -DisableNameChecking   # (2026-12-28) older versions taken off this PC (no -Force: it uses the two above)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')   # (2026-12-25) the browser profiles kept small
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # why a save failed, in words (Get-PantheonSaveTrouble)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Storage.psm1') -DisableNameChecking   # (2026-12-25) what Pantheon keeps, and its limits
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
    'Pantheon.UpdaterPanel.psm1', 'Pantheon.Relay.psm1',   # (social step 2) Relay: loaded on the first /api/social/relay* call
    'Pantheon.Alerts.psm1',   # (2026-12-25) the player's own alerts: loaded once something is picked, or Kairos asks
    'Pantheon.Tiles.psm1',   # the tile library's page: loaded on the first /api/tiles call
    'Pantheon.TileSync.psm1',   # (2026-12-27) the common map tiles: loaded at the first look for them
    'Pantheon.TileShare.psm1',   # (2026-12-25) sending map tiles: loaded on the first /api/tiles/share call
    'Pantheon.Dialogue.psm1',   # (2026-12-27) dialogue lines learned in play: loaded in development builds, or when the page Review asks
    'Pantheon.ErrorReports.psm1')   # (2026-12-26) sending what went wrong: loaded on the first /api/errors/share call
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

$script:PantheonVersion = '0.1.97'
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
    # (2026-12-27) The log is only a record: on a full disk the answer it tells of is used all the same.
    try { [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), $line, $script:Utf8NoBom) } catch { Add-PantheonFault -Step 'Request log' -Err $_ }
}

# (2026-12-27) Why nothing can be saved just now, for the page to say on every screen: @{ kind; text }, $null while saving
# works. Until then a full disk was "Internal error", or blamed on another program.
$script:SaveTrouble = $null

function Set-PantheonSaveTrouble {
    # Notes a failed save, when its error is one the player can mend. Returns what was noted, or $null.
    param($Err, $Settings)
    $t = Get-PantheonSaveTrouble -Err $Err -Folders @([string]$Settings.ConfigRoot, [string]$Settings.DataRoot)
    if ($t) { $script:SaveTrouble = $t }
    return $t
}

function Get-PantheonSaveTroubleNow {
    # For /api/status: what was noted, looked at again, so the page's words go once saving works.
    param($Settings)
    if ($script:SaveTrouble) { $script:SaveTrouble = Get-PantheonSaveTrouble -Folders @([string]$Settings.ConfigRoot, [string]$Settings.DataRoot) }
    return $(if ($script:SaveTrouble) { [string]$script:SaveTrouble.text } else { '' })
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
            [void](Invoke-PantheonWebRead -Uri ($target.TrimEnd('/') + '/' + $Topic) -Body $bytes -Headers @{ Title = 'Pantheon' } -TimeoutSec 10 -WholeSec 15 -MaxBytes 1048576)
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
$script:WorldLastProblem = ''   # (2026-12-27) why the last fetch gave nothing; '' after one that did, and before the first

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
    # (2026-12-27) With nothing kept yet, a minute at most: a new player's pages stay empty until then.
    $waitMs = $(if ($failed) { if ($meta -and $meta.ok) { [long]$failed.waitMs } else { [Math]::Min(60000L, [long]$failed.waitMs) } } else { 0L })
    if (-not $Force -and $failed -and $failed.source -ceq [string]$source -and $nowMs -ge $failed.at -and ($nowMs - $failed.at) -lt $waitMs) {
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

    $script:WorldLastProblem = $problem
    if ($ok) {
        $new = [pscustomobject]@{ ok = $true; fetchedAt = $nowMs; buildLabel = $label; source = $source; bytes = $bytes; problem = '' }
        # (2026-12-27) Each put in place whole: written straight over the kept copy, a full disk or a stop in the middle
        # left half a world state (or none) with a note beside it that said it was good.
        try {
            foreach ($one in @(@{ name = 'worldstate.json'; text = $text }, @{ name = 'worldstate.meta.json'; text = ($new | ConvertTo-Json -Compress) })) {
                $path = Join-Path $cacheDir $one.name
                try { [System.IO.File]::WriteAllText($path + '.part', $one.text, $script:Utf8NoBom); Move-PantheonFileOver -From ($path + '.part') -To $path }
                catch { try { [System.IO.File]::Delete($path + '.part') } catch { Write-Verbose 'there is no unfinished file' }; throw }
            }
            return $new
        } catch {
            # Not kept: the copy from before stays in use, and the server is not asked again at once for the same.
            $problem = 'The answer could not be saved: ' + $_.Exception.GetBaseException().Message
            $script:WorldStateFailure = @{ source = [string]$source; at = (Get-PantheonNowMs); waitMs = 300000; problem = $problem }
            Add-PantheonFault -Step 'World state' -Err $_
            [void](Set-PantheonSaveTrouble -Err $_ -Settings $Settings)
        }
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

function Test-PantheonPageGone {
    # (2026-12-26, seen in the Windows test) The page was closed or loaded again while its answer was being written: the
    # connection is gone, which is no failure of Pantheon's. Only there; the same error anywhere else is one.
    param($Err)
    $about = Get-PantheonProblemAbout -Err $Err
    return [bool]($about -and $about.type -ceq 'System.Net.HttpListenerException' -and [string]$Err.ScriptStackTrace -match '(?m)^at Send-PantheonResponse, ')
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
    $Response.Headers['Content-Security-Policy'] = $(if ($Policy) { $Policy } else { "default-src 'self'; img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" })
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
        # (2026-12-26) Only the newest 3,000, all that is ever read (Get-PantheonDuviriSeen), stay in the file.
        $had = @(); if (Test-Path -LiteralPath $fp) { $had = @([IO.File]::ReadAllLines($fp)) }
        if ($had.Count -gt 3000) { $had = @($had[($had.Count - 3000)..($had.Count - 1)]); Write-PantheonJsonFile -Path $fp -Json (($had -join [Environment]::NewLine) + [Environment]::NewLine) }
        if ($had.Count) { foreach ($ln in $had) { if ($ln.Trim()) { try { $keys[(Get-PantheonDuviriSeenKey -Roll ($ln | ConvertFrom-Json))] = $true } catch { } } } }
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

function Send-PantheonRelayCallAnswer {
    # (Stability, fault pass) A page call to the relay as Start/Receive-PantheonRelayPageCall left it: { pending, id }
    # while it runs; a /v1/info read as { ok, url, info } or { ok:false, url, problem }; a call as { ok, status, load,
    # poll, etag, problem, body } (body: the relay's one JSON object, or null).
    param($Response, $Job)
    $v = { param($h, [string]$k) if ($h -and $h.Contains($k)) { $h[$k] } else { $null } }   # (strict mode: a key not there is $null here)
    if (& $v $Job 'pending') { Send-PantheonJson -Response $Response -Status 200 -Data ([ordered]@{ pending = $true; id = [string](& $v $Job 'id') }); return }
    $r = & $v $Job 'result'
    if ((& $v $Job 'kind') -eq 'info') {
        if (-not (& $v $r 'ok')) { Send-PantheonJson -Response $Response -Status 200 -Data ([ordered]@{ ok = $false; url = [string](& $v $r 'url'); problem = [string](& $v $r 'problem') }); return }
        Send-PantheonResponse -Response $Response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"ok":true,"url":' + (ConvertTo-Json -InputObject ([string](& $v $r 'url')) -Compress) + ',"info":' + (& $v $r 'info') + '}')); return
    }
    $body = [string](& $v $r 'body')
    $answerText = $(if ($body.Trim().StartsWith('{')) { $body } else { 'null' })
    $head = [ordered]@{ ok = [bool](& $v $r 'ok'); status = [int](& $v $r 'status'); load = (& $v $r 'load'); poll = (& $v $r 'poll'); etag = [string](& $v $r 'etag'); problem = [string](& $v $r 'problem') }
    $headText = (ConvertTo-Json -InputObject $head -Compress)
    Send-PantheonResponse -Response $Response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($headText.Substring(0, $headText.Length - 1) + ',"body":' + $answerText + '}'))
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

function Test-PantheonAccountToChoose {
    # (2026-12-27) Whether an account just read in becomes the chosen one: when none is chosen; and an inventory
    # (-Inventory) also in place of an account that is only DE's public profile, which shows nothing the player owns.
    param($State, [string]$Chosen, [string]$Key, [switch]$Inventory)
    if (-not $Key -or $Chosen -eq $Key) { return $false }
    if (-not $Chosen) { return $true }
    if (-not $Inventory) { return $false }
    $now = @(Get-PantheonAccounts -Settings $State.Settings | Where-Object { $_ -and [string]$_.key -eq $Chosen })
    return [bool]($now.Count -and [string]$now[0].source -eq 'de-profile')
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'game data')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Data.psm1')).AddArgument($State.Settings).AddArgument($BuildLabel).AddArgument($progress)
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'item table')).AddArgument($PSScriptRoot).AddArgument($State.Settings).AddArgument($Build).AddArgument($box)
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'shops')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Shops.psm1')).AddArgument($build)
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

# (2026-12-23, settings read less) The settings are asked for on nearly every pass of the loop and by most requests
# (74 places); each asking read settings.json, took it apart and merged it with the defaults. The last such reading is
# kept, for each file, with the file's write time, creation time and length; it is given again (a copy) while the
# file's are the same before and after it was read, for 5 s at most, and never while the file is held by another
# program (Read-PantheonUserSettingsFile's own wait and its answers go on as before). Only a reading of the file itself
# is kept: not the defaults, nor a .prev put back. Write-PantheonSettingsFile lets it go.
$script:UserSettingsKept = @{}   # path -> @{ key; at (UTC ticks); value }
$script:UserSettingsKeptMs = 5000
$script:UserSettingsStats = [ordered]@{ asked = 0L; kept = 0L; read = 0L }

function Get-PantheonSettingsFileKey {
    # The file's write time, creation time and length as one text; $null when it is not there or cannot be looked at.
    param([string]$Path)
    try {
        $fi = New-Object System.IO.FileInfo $Path
        if (-not $fi.Exists) { return $null }
        return ('{0}|{1}|{2}' -f $fi.LastWriteTimeUtc.Ticks, $fi.CreationTimeUtc.Ticks, $fi.Length)
    } catch { return $null }
}

function Copy-PantheonSettingsValue {
    # A copy that shares nothing a caller could change: tables and lists are copied all the way down (text and numbers
    # cannot be changed in place).
    param($Value)
    if ($null -eq $Value) { return $null }
    # (text, numbers and $null are taken as they are, without a call: most of the settings are)
    if ($Value -is [string] -or $Value -is [ValueType]) { return $Value }
    if ($Value -is [System.Collections.IDictionary]) {
        $c = $(if ($Value -is [System.Collections.Specialized.OrderedDictionary]) { [ordered]@{} } else { @{} })
        foreach ($k in $Value.Keys) { $v = $Value[$k]; if ($null -eq $v -or $v -is [string] -or $v -is [ValueType]) { $c[$k] = $v } else { $c[$k] = Copy-PantheonSettingsValue -Value $v } }
        return $c
    }
    if ($Value -is [System.Management.Automation.PSCustomObject]) {
        $c = [ordered]@{}
        foreach ($q in $Value.PSObject.Properties) { $v = $q.Value; if ($null -eq $v -or $v -is [string] -or $v -is [ValueType]) { $c[$q.Name] = $v } else { $c[$q.Name] = Copy-PantheonSettingsValue -Value $v } }
        return [pscustomobject]$c
    }
    if ($Value -is [System.Collections.IEnumerable]) {
        $l = New-Object System.Collections.ArrayList
        foreach ($x in $Value) { if ($null -eq $x -or $x -is [string] -or $x -is [ValueType]) { [void]$l.Add($x) } else { [void]$l.Add((Copy-PantheonSettingsValue -Value $x)) } }
        return , ([object[]]$l.ToArray())
    }
    return $Value
}

function Get-PantheonUserSettingsStats {
    # For /api/perf: how many times the settings were asked for, given from the kept reading, and read from the file.
    return [ordered]@{ asked = $script:UserSettingsStats.asked; kept = $script:UserSettingsStats.kept; read = $script:UserSettingsStats.read }
}

function Get-PantheonUserSettings {
    # Defaults merged with %APPDATA%\Pantheon\settings.json (or PANTHEON_CONFIG). Unknown or bad values fall back to defaults.
    # -Shared (2026-12-25): for the loop's own steps, which only read. The kept reading itself, behind a table that
    # refuses changes, in place of a copy; the file is looked at every 200 ms at most. Some fifteen steps ask twice a
    # second, and each copy made about 0.4 MB to throw away: most of what the idle helper made (16 GB in 10 minutes).
    param($Settings, [switch]$Shared)
    $script:UserSettingsStats.asked++
    $keptPath = [IO.Path]::Combine([string]$Settings.ConfigRoot, 'settings.json')
    if ($Shared) {
        $kept = $script:UserSettingsKept[$keptPath]
        if ($kept -and $kept['shared'] -and -not $script:UserSettingsBusy.ContainsKey($keptPath) -and [math]::Abs([DateTime]::UtcNow.Ticks - [long]$kept.looked) -lt 2000000) {
            $script:UserSettingsStats.kept++
            return $kept.shared
        }
    }
    $keyBefore = Get-PantheonSettingsFileKey -Path $keptPath
    $kept = $script:UserSettingsKept[$keptPath]
    if ($kept -and $keyBefore -and $kept.key -ceq $keyBefore -and -not $script:UserSettingsBusy.ContainsKey($keptPath) -and
        [math]::Abs([DateTime]::UtcNow.Ticks - [long]$kept.at) -lt [long]$script:UserSettingsKeptMs * 10000) {
        $script:UserSettingsStats.kept++
        if ($Shared) { $kept.looked = [DateTime]::UtcNow.Ticks; $kept.shared = $kept.value.AsReadOnly(); return $kept.shared }
        return (Copy-PantheonSettingsValue -Value $kept.value)
    }
    $script:UserSettingsKept.Remove($keptPath)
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
        liveVendorPrices = 'off'   # (2026-12-22, asked 2026-12-21) vendors' prices read from the confirm panel on screen (Pantheon.VendorPrices.psm1; off until turned on)
        liveDialogue = 'on'; liveDialogueSound = 'on'   # (2026-12-27, the owner: "Yes, on my PC only") dialogue lines learned from the box and the sound: development builds only (Update-PantheonDialogueLearning)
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
        # (2026-12-27, the owner) Cephalon Metis' built-in answers to basic questions, by fixed rules in the page (no AI,
        # no program): on for everyone at first.
        metisBasic = 'on'
        # s52 (the owner, 2026-11-27): the things the player has marked to keep (names: Pantheon never calls them safe
        # to use up or sell); platinum prices from a market-price service and build pages read from Overframe are
        # allowed, each with a switch.
        keep = @(); marketPrices = 'on'
        # (2026-12-26, the owner chose "On, with a notice first") what went wrong in Pantheon goes to its maker
        # (Pantheon.ErrorReports.psm1); nothing goes before the player has seen the notice.
        errorShare = 'on'
        # Plan 32 (the owner, 2026-11-30): seeing a Warframe update through (starting the game's launcher, pressing its
        # optimize prompt, closing it) is opt-in: off until switched on.
        gameUpdater = 'off'
        # Plan 32, part 2: waking the PC when an update is expected is its own switch, off at first; and the player's
        # own time for an expected update ("2026-12-09 11:00", local time; '' for none).
        gameUpdaterWake = 'off'; gameUpdaterWakeAt = ''
        # The hour of the day the wait for an expected update lasts until ("17:00", local time).
        gameUpdaterWakeUntil = '17:00'
        # (s57, the owner) Pantheon's own updates from GitHub: looking for them is on (one plain request an hour), and
        # since 2026-12-27 (the owner: "needs to be more aggressive") so is installing them by itself; a player's own choice stays.
        appUpdateCheck = 'on'; appAutoUpdate = 'on'
        # (Plan 54) The layout, and the desktop's windows, icons and options as the page saves them (JSON text, cleaned
        # by the page on read).
        layout = 'pages'; desktop = ''
        # (Plan 57) Home's widgets: their order, sizes and which are hidden, as the page saves them (JSON text, cleaned by
        # the page on read).
        home = ''
        # (2026-12-19, the owner: "editable list, keep logins") The site browser's sites, { name; url } each.
        siteBrowser = @(Get-PantheonSiteDefaults) }
    # (2026-12-23, safe settings) Read by Read-PantheonUserSettingsFile: a damaged file is never taken as no settings.
    $read = Read-PantheonUserSettingsFile -Settings $Settings
    $script:UserSettingsStats.read++
    if ($null -ne $read.saved) {
        try {
            $saved = $read.saved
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
    if ($null -ne $saved.PSObject.Properties['liveVendorPrices'] -and @('on', 'off') -contains $saved.liveVendorPrices) { $result.liveVendorPrices = [string]$saved.liveVendorPrices }
    if ($null -ne $saved.PSObject.Properties['liveDialogue'] -and @('on', 'off') -contains $saved.liveDialogue) { $result.liveDialogue = [string]$saved.liveDialogue }
    if ($null -ne $saved.PSObject.Properties['liveDialogueSound'] -and @('on', 'off') -contains $saved.liveDialogueSound) { $result.liveDialogueSound = [string]$saved.liveDialogueSound }
    if ($null -ne $saved.PSObject.Properties['liveTrailColour'] -and $script:TrailColours -contains $saved.liveTrailColour) { $result.liveTrailColour = [string]$saved.liveTrailColour }
    if ($null -ne $saved.PSObject.Properties['liveTrailBand'] -and @('on', 'off') -contains $saved.liveTrailBand) { $result.liveTrailBand = [string]$saved.liveTrailBand }
            if ($null -ne $saved.PSObject.Properties['keep']) { $result.keep = @(@($saved.keep) | Where-Object { $_ -is [string] -and $_.Length -ge 1 -and $_.Length -le 80 -and $_ -notmatch '[<>]' } | Select-Object -First 300) }
            foreach ($k in @('ownWindow', 'keepRunning', 'wikiData', 'cephalon', 'metisBasic', 'marketPrices', 'errorShare', 'gameUpdater', 'gameUpdaterWake', 'appUpdateCheck', 'appAutoUpdate')) { if ($null -ne $saved.PSObject.Properties[$k] -and @('on', 'off') -contains $saved.$k) { $result[$k] = [string]$saved.$k } }
            if ($null -ne $saved.PSObject.Properties['gameUpdaterWakeAt'] -and [string]$saved.gameUpdaterWakeAt -match '^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2})?$') { $result.gameUpdaterWakeAt = [string]$saved.gameUpdaterWakeAt }
            if ($null -ne $saved.PSObject.Properties['gameUpdaterWakeUntil'] -and [string]$saved.gameUpdaterWakeUntil -match '^([01]\d|2[0-3]):[0-5]\d$') { $result.gameUpdaterWakeUntil = [string]$saved.gameUpdaterWakeUntil }
            if ($null -ne $saved.PSObject.Properties['cephalonModel'] -and $saved.cephalonModel -is [string] -and ($saved.cephalonModel -eq '' -or (Test-PantheonCephalonModelName $saved.cephalonModel))) { $result.cephalonModel = [string]$saved.cephalonModel }
            if ($null -ne $saved.PSObject.Properties['textSize'] -and [string]$saved.textSize -match '^\d{2,3}$' -and [int]$saved.textSize -ge 50 -and [int]$saved.textSize -le 300) { $result.textSize = [int]$saved.textSize }
            if ($null -ne $saved.PSObject.Properties['invigorationName'] -and $saved.invigorationName -is [string]) { $result.invigorationName = (ConvertTo-PantheonInvigorationName -Value $saved.invigorationName) }
            if ($null -ne $saved.PSObject.Properties['boosters']) { $own = ConvertTo-PantheonBoosters -Value $saved.boosters -Lenient; if ($own.ok) { $result.boosters = @($own.list) } }
            if ($null -ne $saved.PSObject.Properties['siteBrowser']) { $sites = ConvertTo-PantheonSiteList -Value $saved.siteBrowser; if ($sites.ok) { $result.siteBrowser = @($sites.list) } }
        } catch { }
    }
    # Kept only when the file itself was read and was the same before and after (not changed while it was read).
    if ($read.state -eq 'good' -and $read.from -eq 'file' -and $keyBefore -and (Get-PantheonSettingsFileKey -Path $keptPath) -ceq $keyBefore) {
        $script:UserSettingsKept[$keptPath] = @{ key = $keyBefore; at = [DateTime]::UtcNow.Ticks; value = (Copy-PantheonSettingsValue -Value $result) }
    }
    return $result
}

function Save-PantheonUserSettings {
    # Merges key by key into settings.json, keeping other keys and a .prev backup.
    # (2026-12-23, safe settings) The keys merged into are what Read-PantheonUserSettingsFile gives: the file, else the
    # copy before the last change, else none (a new player, or both unreadable and kept aside). Before, a file that could
    # not be read counted as empty, so a file cut short by a crash made the next change throw every other setting away. A
    # file that cannot be read just now (another program holds it) changes nothing: the save throws
    # $script:UserSettingsBusyText (POST /api/settings answers it as a 409). Written whole (Write-PantheonSettingsFile).
    param($Settings, $Changes)
    $path = Join-Path $Settings.ConfigRoot 'settings.json'
    $read = Read-PantheonUserSettingsFile -Settings $Settings -ForSave
    if ($read.state -eq 'busy') { throw $script:UserSettingsBusyText }
    $existing = [ordered]@{}
    if ($null -ne $read.saved) { foreach ($p in $read.saved.PSObject.Properties) { $existing[$p.Name] = $p.Value } }
    foreach ($key in $Changes.Keys) { $existing[$key] = $Changes[$key] }
    $existing['savedAt'] = Get-PantheonNowMs
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    Write-PantheonSettingsFile -Path $path -Text ($existing | ConvertTo-Json -Depth 4)
    $script:UserSettingsBusy.Remove($path)
}

# ---- (2026-12-23, safe settings) settings.json: read with its .prev, written whole ----
# A file cut short or filled with zeros (a crash or a power cut while it was written), empty, or not a JSON object
# cannot be read. Then the copy from before the last change (.prev) is used and put back in its place; the unreadable
# file is first kept aside under a dated name, so no copy is ever written over. When both cannot be read, both are kept
# aside and the defaults are used. Either way the page says so in one sentence for this run
# (Get-PantheonUserSettingsNote). No file and no .prev (a new player) says nothing.
# A file that cannot be opened just now (another program holds it) is not unreadable: nothing is moved, the last good
# reading of this run is given meanwhile (else the .prev's, else the defaults), the file is tried again after
# UserSettingsBusyMs (not on every call: settings are read on every tick), and a change is refused.
$script:UserSettingsNote = ''
$script:UserSettingsLast = @{}   # path -> the last good reading of this run
$script:UserSettingsBusy = @{}   # path -> @{ until (UTC ticks); saved }: held by another program, tried again after until
$script:UserSettingsBusyMs = 2000
$script:UserSettingsBusyText = 'Settings could not be saved just now: another program has the settings file open. Try again in a moment.'

function Get-PantheonUserSettingsNote {
    # The sentence for the page when the settings had to be mended in this run ('' when not).
    return [string]$script:UserSettingsNote
}

function Read-PantheonSettingsText {
    # One settings file: @{ state = 'none' | 'good' | 'bad' | 'busy'; saved; problem }. good: a JSON object. Tries: how
    # many times a file that cannot be opened is tried, 40 ms apart. problem: the exception's kind only (its text names
    # the folder, and so the Windows user).
    # (2026-12-23, the file never missing) Not there while its .prev or a .part of it is beside it: looked for again for
    # a moment before that is believed (Test-PantheonFileGone), so a save's moment is never mended from the .prev.
    param([string]$Path, [int]$Tries = 1)
    if (Test-PantheonFileGone -Path $Path) { return @{ state = 'none'; saved = $null; problem = '' } }
    $text = $null; $problem = ''
    for ($try = 0; $try -lt $Tries -and $null -eq $text; $try++) {
        if ($try -gt 0) { Start-Sleep -Milliseconds 40 }
        try { $text = [System.IO.File]::ReadAllText($Path, $script:Utf8NoBom) }
        catch {
            $inner = $_.Exception; while ($inner.InnerException) { $inner = $inner.InnerException }
            if ($inner -is [System.IO.FileNotFoundException] -or $inner -is [System.IO.DirectoryNotFoundException]) { return @{ state = 'none'; saved = $null; problem = '' } }
            $problem = $inner.GetType().Name
        }
    }
    if ($null -eq $text) { return @{ state = 'busy'; saved = $null; problem = $problem } }
    $saved = $null
    try { $saved = $text | ConvertFrom-Json } catch { return @{ state = 'bad'; saved = $null; problem = 'not JSON' } }
    if (-not ($saved -is [System.Management.Automation.PSCustomObject])) { return @{ state = 'bad'; saved = $null; problem = 'not a settings object' } }
    return @{ state = 'good'; saved = $saved; problem = '' }
}

function Move-PantheonSettingsAside {
    # Keeps an unreadable settings file under a dated name beside it (settings.broken-20261223-101500.json, or
    # settings.prev.broken-... for the .prev); returns that name.
    param([string]$Path, [string]$Kind, [string]$Stamp)
    $dir = Split-Path -Parent $Path
    $name = "settings.$Kind-$Stamp.json"; $n = 1
    while ([System.IO.File]::Exists((Join-Path $dir $name))) { $n++; $name = "settings.$Kind-$Stamp-$n.json" }
    [System.IO.File]::Move($Path, (Join-Path $dir $name))
    return $name
}

function Read-PantheonUserSettingsFile {
    # settings.json as saved: @{ state; saved; from; problem }. state: good (saved from the file, or from .prev put back),
    # none (no file: nothing saved yet), defaults (both unreadable, kept aside), busy (cannot be opened just now; saved is
    # what is given meanwhile). -ForSave: the file itself is tried (three times), also within the wait.
    param($Settings, [switch]$ForSave)
    $path = Join-Path $Settings.ConfigRoot 'settings.json'; $prev = $path + '.prev'
    $now = [DateTime]::UtcNow.Ticks
    $held = $script:UserSettingsBusy[$path]
    if ($held -and -not $ForSave -and $now -lt $held.until) { return @{ state = 'busy'; saved = $held.saved; from = 'kept'; problem = 'held' } }
    $main = Read-PantheonSettingsText -Path $path -Tries $(if ($ForSave) { 3 } else { 1 })
    if ($main.state -eq 'good') {
        $script:UserSettingsLast[$path] = $main.saved; $script:UserSettingsBusy.Remove($path)
        return @{ state = 'good'; saved = $main.saved; from = 'file'; problem = '' }
    }
    $busy = {
        # Held by another program: the last good reading of this run, else a good .prev's, else none (the defaults).
        param([string]$why)
        $give = $script:UserSettingsLast[$path]
        if ($null -eq $give) { $pp = Read-PantheonSettingsText -Path $prev; if ($pp.state -eq 'good') { $give = $pp.saved } }
        $script:UserSettingsBusy[$path] = @{ until = $now + [long]$script:UserSettingsBusyMs * 10000; saved = $give }
        return @{ state = 'busy'; saved = $give; from = 'kept'; problem = $why }
    }
    if ($main.state -eq 'busy') { return (& $busy $main.problem) }
    if ($main.state -eq 'none' -and -not [System.IO.File]::Exists($prev)) { $script:UserSettingsBusy.Remove($path); return @{ state = 'none'; saved = $null; from = ''; problem = '' } }
    $p = Read-PantheonSettingsText -Path $prev
    if ($p.state -eq 'busy') { return (& $busy $p.problem) }
    if ($main.state -eq 'none' -and $p.state -eq 'none') { return @{ state = 'none'; saved = $null; from = ''; problem = '' } }
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss', [System.Globalization.CultureInfo]::InvariantCulture)
    try {
        $aside = $(if ($main.state -eq 'bad') { Move-PantheonSettingsAside -Path $path -Kind 'broken' -Stamp $stamp } else { '' })
        if ($p.state -eq 'good') {
            # The .prev put back in place (a copy: the .prev stays as it is until the next change).
            $part = $path + '.part'
            [System.IO.File]::Copy($prev, $part, $true)
            [System.IO.File]::Move($part, $path)
            $script:UserSettingsNote = $(if ($aside) { "Your settings file could not be read, so Pantheon went back to the copy saved before your last change (the unreadable file is kept as $aside in Pantheon's settings folder)." }
                else { 'Your settings file was missing, so Pantheon put back the copy saved before your last change.' })
            $script:UserSettingsLast[$path] = $p.saved; $script:UserSettingsBusy.Remove($path)
            return @{ state = 'good'; saved = $p.saved; from = 'prev'; problem = '' }
        }
        $asidePrev = $(if ($p.state -eq 'bad') { Move-PantheonSettingsAside -Path $prev -Kind 'prev.broken' -Stamp $stamp } else { '' })
        $kept = @(@($aside, $asidePrev) | Where-Object { $_ })
        $script:UserSettingsNote = $(if ($asidePrev -and -not $aside) { "Your settings file was missing and its backup could not be read, so Pantheon is using its default settings (the unreadable backup is kept as $asidePrev in Pantheon's settings folder)." }
            elseif ($asidePrev) { "Your settings file and its backup could not be read, so Pantheon is using its default settings (the unreadable files are kept as $($kept -join ' and ') in Pantheon's settings folder)." }
            else { "Your settings file could not be read and there was no backup, so Pantheon is using its default settings (the unreadable file is kept as $aside in Pantheon's settings folder)." })
        $script:UserSettingsBusy.Remove($path)
        return @{ state = 'defaults'; saved = $null; from = ''; problem = $main.problem }
    } catch {
        # Nothing could be moved or put back (the folder or a file in use): nothing is written over; tried again later.
        return (& $busy 'not moved')
    }
}

function Write-PantheonSettingsFile {
    # The whole text to settings.json.part, then put in place, the file it replaces kept as .prev: never half written.
    # (2026-12-23, the file never missing) Now that call, Write-PantheonJsonFile (Pantheon.Account.psm1): a .part of its
    # own name, put in place in one step. File.Replace left no settings.json for a moment at nearly every save: the
    # background jobs that read it directly (the EE.log readings' own boosters, the chosen account) took that moment for
    # no settings, and Read-PantheonUserSettingsFile, read from anywhere but the thread saving, would have put the .prev
    # back over the change just saved.
    param([string]$Path, [string]$Text)
    $script:UserSettingsKept.Remove($Path)   # (2026-12-23) the kept reading is let go before and after the file changes
    try { Write-PantheonJsonFile -Path $Path -Json $Text } finally { $script:UserSettingsKept.Remove($Path) }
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

function Test-PantheonGameLoading {
    # (2026-12-23, the lead: the heavy work after an import "waits while the game is loading") Whether the game is
    # loading a level now, from what the live reader keeps (nothing more is read): a new game's log (logStartMs) or a
    # place opened (the activity's startedAt: at login the ship's "ServerFramework:OpenLevel" line starts it) with no
    # level loaded since ($Live.level, from "Client finished loading ..."), and the first 10 s after a level loaded.
    # Never longer than 3 minutes from its start, so a gate whose end the log never says frees itself; never when no
    # game runs. -GameRunning (the tests) stands for the process check. @{ loading; since; why }.
    # (2026-12-23, Ptah's review 2) A place counts as opened only while it is still loading: the arrival's line
    # ("SyncAutoPopulatedConsumables", 0.3-0.5 s after "Client finished loading" in the owner's logs) sets its startedAt
    # again and its state to playing, which read as "a place opened" for the full 3 minutes after every arrival.
    # The ship after a mission or hub is made 'playing' by its own line at once, so its 2-5 s load is not held; the 10 s
    # after it loaded are (the lead: fine). (Forseti's review 3, the same fault) A place whose levels already hold the
    # latest level has loaded, whatever its state says.
    param($State, [long]$NowMs = 0, $GameRunning = $null)
    $no = @{ loading = $false; since = [long]0; why = '' }
    $lv = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
    if (-not $lv) { return $no }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $lvlAt = [long]0
    if ($lv.Contains('level') -and $lv.level) { $lvlAt = [long]$lv.level.at }
    $since = [long]0; $why = ''
    if ([long]$lv.logStartMs -gt $lvlAt) { $since = [long]$lv.logStartMs; $why = 'a new game' }
    $held = $false   # the place already holds the latest level
    if ($lv.activity -and $lvlAt -gt 0 -and $lv.activity.Contains('levels') -and $lv.activity['levels'] -and @($lv.activity['levels']).Count) { $lastL = @($lv.activity['levels'])[-1]; $held = ([int]$lastL.seq -eq [int]$lv.level.seq) }
    if ($lv.activity -and -not $held -and [string]$lv.activity.state -eq 'loading' -and [long]$lv.activity.startedAt -gt $lvlAt -and [long]$lv.activity.startedAt -gt $since) { $since = [long]$lv.activity.startedAt; $why = 'a place opened' }
    if (-not $since -and $lvlAt -gt 0 -and ($now - $lvlAt) -lt 10000) { $since = $lvlAt; $why = 'a level just loaded' }
    if (-not $since -or ($now - $since) -ge 180000 -or $since -gt $now + 60000) { return $no }
    $running = $GameRunning
    if ($null -eq $running) { $running = Test-PantheonProgramRuns -Name 'Warframe.x64' }
    if (-not $running) { return $no }
    return @{ loading = $true; since = $since; why = $why }
}

function Test-PantheonWaitForLoading {
    # (2026-12-23) Test-PantheonGameLoading for a job that waits: one line in the helper's log when a wait starts
    # ("<What> waits for the game's loading (a new game)"), kept in State.LoadWait. $true while it should wait.
    param($State, [string]$What, [long]$NowMs = 0, $GameRunning = $null)
    if (-not $State.PSObject.Properties['LoadWait']) { $State | Add-Member -NotePropertyName 'LoadWait' -NotePropertyValue @{} }
    if ($null -eq $GameRunning -and $State.PSObject.Properties['LoadGameRunning']) { $GameRunning = $State.LoadGameRunning }   # the tests' stand-in
    $g = Test-PantheonGameLoading -State $State -NowMs $NowMs -GameRunning $GameRunning
    if (-not $g.loading) { [void]$State.LoadWait.Remove($What); return $false }
    if ([long]$State.LoadWait[$What] -ne $g.since) { $State.LoadWait[$What] = $g.since; Write-Host "$What waits for the game's loading ($($g.why))." }
    return $true
}

function Set-PantheonGcDue {
    # (0.1.89, the import's garbage) An import made large objects that the workstation collector leaves for a rare full
    # collection (a soak: gen 2 140 -> 239 MB and the large object heap 49 -> 102 MB over 4 imports, the process's
    # private bytes climbing to ~430 MB). One full collection, compacting the large object heap once, is made at the
    # helper's next quiet moment (Invoke-PantheonGcAfterImport): never while a request waits.
    # -Why: what asked for it: 'import'; 'eelog' (a whole EE.log reading, Request-PantheonGcAfterEeRead); 'idle' (the
    # readings' memory let go, Clear-PantheonEeIdleMemory); 'start' (the start's building over, Update-PantheonGcAfterStart);
    # 'map' (the mission's whole map is made, Update-PantheonTrail); 'count' (a development build's count of what holds the
    # memory, Update-PantheonDevHeapCount: made once that count has ended); 'climb' (Update-PantheonGcAfterClimb).
    # Several asked for before it is made: one collection serves them all, each named once (Get-PantheonGcWhyText), in
    # /api/perf and State.GcLast.
    param($State, [string]$Why = 'import')
    if (-not $State.PSObject.Properties['GcDueAt']) { $State | Add-Member -NotePropertyName 'GcDueAt' -NotePropertyValue ([long]0) }
    if (-not $State.PSObject.Properties['GcDueWhy']) { $State | Add-Member -NotePropertyName 'GcDueWhy' -NotePropertyValue '' }
    if (-not $State.PSObject.Properties['GcDueSince']) { $State | Add-Member -NotePropertyName 'GcDueSince' -NotePropertyValue ([long]0) }
    if ([long]$State.GcDueAt -le 0 -or [long]$State.GcDueSince -le 0) { $State.GcDueSince = Get-PantheonNowMs }   # (2026-12-23) when it became due: the 3 s wait ends 2 minutes on
    $State.GcDueAt = Get-PantheonNowMs
    $had = @(([string]$State.GcDueWhy) -split ',' | Where-Object { $_ })
    if ($had -notcontains $Why) { $had += $Why }
    $State.GcDueWhy = ($had -join ',')
}

function Get-PantheonGcWhyText {
    # (2026-12-23) The causes of one collection (State.GcDueWhy: 'import,eelog'), in a fixed order, named: 'import',
    # 'import and eelog', 'import, eelog and start'.
    param([string]$Causes)
    $order = @('import', 'eelog', 'idle', 'start', 'map')
    $c = @($Causes -split ',' | Where-Object { $_ })
    $named = @($order | Where-Object { $c -contains $_ }) + @($c | Where-Object { $order -notcontains $_ } | Select-Object -Unique)
    if ($named.Count -eq 0) { return 'import' }
    if ($named.Count -eq 1) { return $named[0] }
    return (($named[0..($named.Count - 2)] -join ', ') + ' and ' + $named[-1])
}

function Update-PantheonGcAfterStart {
    # (2026-12-23, the start's garbage) Once a start's building is over, the import's compacting collection is asked
    # for ('start'): on a helper that had run for 31 minutes with the game closed, 416 MB lay in gen 2 after 9 full
    # collections. Over: the AlecaFrame import of the start has ended, with the mission ledger it asks for
    # (Start-PantheonLedgerJob), and the first EE.log reading has ended (it reads the kept sessions), each only where it
    # runs at all: EE.log reading off, no log, or no AlecaFrame file, and nothing waits for it. Not before 20 s after the
    # start (the watches start their jobs within their first checks); at the latest 10 minutes after it, whatever still
    # runs. Asked once a run of the helper (State.GcStartAsked). $true when asked now.
    param($State, [long]$NowMs = 0)
    if (-not $State.PSObject.Properties['GcStartAsked']) { $State | Add-Member -NotePropertyName 'GcStartAsked' -NotePropertyValue $false }
    if ($State.GcStartAsked) { return $false }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $since = $now - [long]$State.StartedAt
    if ($since -lt 20000) { return $false }
    if ($since -lt 600000) {
        $acc = $(if ($State.PSObject.Properties['AccountJob']) { $State.AccountJob } else { $null })
        if ($acc -and -not $acc.Handle.IsCompleted) { return $false }
        if ($acc -and $acc.Box['ledgerDue'] -and -not $acc.Box['ledgerStarted']) { return $false }
        if (Test-PantheonLedgerJobRunning -State $State) { return $false }
        if ($State.PSObject.Properties['EeJob'] -and $State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
        $w = $(if ($State.PSObject.Properties['EeWatch']) { $State.EeWatch } else { $null })
        $on = $(try { (Get-PantheonUserSettings -Shared -Settings $State.Settings).eelog -eq 'on' } catch { $false })
        if ($on -and $w -and $w.found -and -not ($w.PSObject.Properties['endedAt'] -and [long]$w.endedAt -gt 0)) { return $false }
    }
    $State.GcStartAsked = $true
    Set-PantheonGcDue -State $State -Why 'start'
    return $true
}

function Test-PantheonCalm {
    # (2026-12-26, the helper's memory) Whether nothing is played: Warframe is closed and its log has not grown for 5 minutes.
    # With the game closed the helper's passes, two a second, made about 1 GB of throwaway memory a minute. While this is
    # $true the loop looks at the game's files every 2 s (Start-PantheonHelper; every 10 while they rest, Test-PantheonQuiet);
    # the tray, the windows and the page's requests are answered as fast as ever. A log that grows or starts anew ends it at
    # the next look; the game is looked for every 15 s. -GameRuns: the tests.
    param($State, [long]$NowMs = 0, $GameRuns = $null)
    if (-not $State.PSObject.Properties['Calm']) { $State | Add-Member -NotePropertyName 'Calm' -NotePropertyValue $null }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $length = $(if ($State.PSObject.Properties['Live'] -and $State.Live) { [long]$State.Live.fileLength } else { [long]0 })
    $c = $State.Calm
    if (-not $c -or $c.length -ne $length) { $State.Calm = @{ length = $length; since = $now; gameAt = [long]0; on = $false; files = ''; busyAt = $now }; return $false }
    if (($now - $c.since) -lt 300000) { return $false }
    if (($now - $c.gameAt) -ge 15000) {
        $c.gameAt = $now
        if ($null -eq $GameRuns) { $GameRuns = Test-PantheonEeGameOn }
        $c.on = -not $GameRuns
    }
    return $c.on
}

# The times the loop goes by, as 'Part.field' or 'Field' of its state (Move-PantheonLoopTimes).
$script:LoopTimes = @('DoneJobsAt', 'GcClimbAt', 'GcDueSince', 'GcLast.at', 'LastRequestAt', 'GameFiles.checkedAt', 'AlecaWatch.checkedAt',
    'AlecaWatch.changedAt', 'DeWatch.checkedAt', 'EventWatch.checkedAt', 'EeWatch.checkedAt', 'NewsWatch.checkedAt', 'DeDropsCheckedAt',
    'VideosWatchAt', 'TilesWatchAt', 'TileShareAt', 'TileSyncAt', 'ErrorShareAt', 'Watch.checkedAt', 'Watch.trayAt', 'AlertsAt', 'UpdaterClock.at',
    'AppUpdateWatch.checkedAt', 'AppUpdateWatch.downloadFailedAt', 'Calm.since', 'Calm.gameAt', 'Calm.busyAt')

function Move-PantheonLoopTimes {
    # (2026-12-27) The PC's clock was set back (a PC that also runs Linux can start hours ahead and then be corrected). The
    # loop's checks are due so many milliseconds after the last one, by that clock: until it had caught up none would be made
    # again, and a game started meanwhile would be missed. So each time the loop goes by is moved back as far (-By, below
    # zero): what was due in ten seconds still is. One at zero (not made yet, or asked for at once) stays there.
    param($State, [long]$By)
    foreach ($name in $script:LoopTimes) {
        $part, $field = $name -split '\.'
        $of = $State
        if ($field) { $of = $(if ($State.PSObject.Properties[$part]) { $State.$part } else { $null }) } else { $field = $part }
        if ($null -eq $of) { continue }
        if ($of -is [System.Collections.IDictionary]) { if ([long]$of[$field] -gt 0) { $of[$field] = [math]::Max([long]1, [long]$of[$field] + $By) } }
        elseif ($of.PSObject.Properties[$field] -and [long]$of.$field -gt 0) { $of.$field = [math]::Max([long]1, [long]$of.$field + $By) }
    }
}

# The jobs after whose end something is to be done by the loop's looks at the two files (Test-PantheonQuiet).
$script:QuietJobs = @('AccountJob', 'LedgerJob', 'EeJob', 'EeKindsJob', 'DataJob', 'CatalogueJob')
$script:QuietAfterMs = 20000

function Test-PantheonQuiet {
    # (2026-12-27, the helper's memory) While nothing is played (Test-PantheonCalm): whether the looks at EE.log and at
    # AlecaFrame's file have nothing to find either. The loop then makes them every 10 s in place of every 2 (Start-
    # PantheonHelper), which was most of what an idle Pantheon made and threw away. Quiet: for 20 s neither file has changed,
    # none of their jobs ran, and the page asked for nothing to be changed (the loop then sets State.Calm.busyAt). The loop
    # asks every 2 s, so a change of either file has its look as soon as before.
    param($State, [long]$NowMs)
    $c = $State.Calm
    if (-not $c -or -not (Import-PantheonLoopCode)) { return $false }
    $word = [Pantheon.LoopLook]::Files($(if ($State.Live) { [string]$State.Live.path } else { '' }), [string](Get-PantheonAlecaPath))
    if ($word -cne [string]$c['files']) { $c['files'] = $word; $c['busyAt'] = $NowMs }
    foreach ($n in $script:QuietJobs) { $j = $State.$n; if ($j -and -not $j.Handle.IsCompleted) { $c['busyAt'] = $NowMs; break } }
    return ($NowMs - [long]$c['busyAt']) -ge $script:QuietAfterMs
}

function Update-PantheonGcAfterClimb {
    # (2026-12-26, the helper's memory) With the game closed the helper stood at 890 MB after a collection and at 1,302 MB 40
    # minutes later, with none of its own between: what it makes and throws away was left lying. Once its private bytes are
    # 250 MB over what the last collection left, and that is 10 minutes ago or more, one more is asked for ('climb'). It waits
    # as those not after an import do: never in a mission or while the game loads, and for 3 s without a request. Looked at
    # once a minute. -PrivateMb: the tests. $true when asked now.
    # (2026-12-27) While nothing is played (Test-PantheonCalm) 100 MB are enough: with the game closed 170 to 270 MB of the
    # 800 to 900 were such leavings an hour or two after a start, and a pause disturbs nobody then.
    # (2026-12-27) While the game is open 3 minutes are enough: an account import's collection left 852 MB, two minutes later
    # it was 1,170, and with ten to wait a mission began on top of that and ended at 1,345.
    param($State, [long]$NowMs = 0, [int]$PrivateMb = 0)
    if (-not $State.PSObject.Properties['GcClimbAt']) { $State | Add-Member -NotePropertyName 'GcClimbAt' -NotePropertyValue ([long]0) }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    if (($now - $State.GcClimbAt) -lt 60000) { return $false }
    $State.GcClimbAt = $now
    # (neither is there before the first collection was asked for and made)
    if (-not $State.PSObject.Properties['GcLast'] -or -not $State.GcLast -or -not $State.PSObject.Properties['GcDueAt']) { return $false }
    $calm = [bool]($State.PSObject.Properties['Calm'] -and $State.Calm -and $State.Calm.on)
    $rest = $(if (-not $calm -and $State.PSObject.Properties['Live'] -and $State.Live) { 180000 } else { 600000 })
    if (($now - [long]$State.GcLast.at) -lt $rest -or [long]$State.GcDueAt -gt 0) { return $false }
    if ($PrivateMb -le 0) { $me = [System.Diagnostics.Process]::GetCurrentProcess(); $PrivateMb = [int]($me.PrivateMemorySize64 / 1MB); $me.Dispose() }
    $over = $(if ($calm) { 100 } else { 250 })
    if (($PrivateMb - [int]$State.GcLast.privateMbAfter) -lt $over) { return $false }
    Set-PantheonGcDue -State $State -Why 'climb'
    return $true
}

function Request-PantheonGcAfterEeRead {
    # (2026-12-23, the reader's memory) A reading of the whole log (the first after a start, a new game start, after the
    # idle let-go) leaves its peak behind: on a made-up 50 MB evening log private bytes stayed at 550 to 575 MB with a
    # heap of 260 MB. The import's compacting collection (Set-PantheonGcDue) is asked for: 380 to 400 MB after it, for
    # a pause of 175 ms (measured beside other runs). A reading of the added part only asks for none. $true when asked.
    param($State, $Result)
    if (-not $Result -or $null -eq $Result.PSObject.Properties['ok'] -or -not $Result.ok -or $null -eq $Result.PSObject.Properties['how']) { return $false }
    $hw = $Result.how
    $read = $(if ($hw -is [System.Collections.IDictionary]) { [string]$hw['read'] } elseif ($hw -and $null -ne $hw.PSObject.Properties['read']) { [string]$hw.read } else { '' })
    if ($read -ne 'whole') { return $false }
    Set-PantheonGcDue -State $State -Why 'eelog'
    return $true
}

function Test-PantheonMissionPlayed {
    # Whether a mission is being played by the live look's word: one began and has no outcome yet. -Live: State.Live.
    param($Live)
    $act = $(if ($Live -is [System.Collections.IDictionary]) { $Live['activity'] } elseif ($Live -and $null -ne $Live.PSObject.Properties['activity']) { $Live.activity } else { $null })
    if (-not $act) { return $false }
    $kind = $(if ($act -is [System.Collections.IDictionary]) { [string]$act['kind'] } else { [string]$act.kind })
    $outcome = $(if ($act -is [System.Collections.IDictionary]) { $act['outcome'] } elseif ($null -ne $act.PSObject.Properties['outcome']) { $act.outcome } else { $null })
    return [bool]($kind -eq 'mission' -and -not $outcome)
}

function Test-PantheonGcJobsBusy {
    # Whether one of the jobs that a mission's end sets off still runs, or is due and not started: the account import, the
    # missions after it, EE.log's reading and its line kinds, the watch list, the event log; and the making of the
    # mission's whole map (2026-12-28: in a clean-up 40 s after a mission it still held some hundred MB).
    param($State)
    foreach ($n in 'AccountJob', 'LedgerJob', 'EeJob', 'EeKindsJob', 'WatchJob') {
        $j = $(if ($State.PSObject.Properties[$n]) { $State.$n } else { $null })
        if ($j -and $j.Handle -and -not $j.Handle.IsCompleted) { return $true }
        if ($n -eq 'AccountJob' -and $j -and $j.Box -and $j.Box['ledgerDue'] -and -not $j.Box['ledgerStarted']) { return $true }
    }
    $w = $(if ($State.PSObject.Properties['EventWatch']) { $State.EventWatch } else { $null })
    if ($w -and $w.job -and -not $w.job.Handle.IsCompleted) { return $true }
    return Test-PantheonMapMaking -State $State
}

function Test-PantheonMapMaking {
    # Whether a played mission's whole map is being made now (TrailWide.Building).
    param($State)
    $t = $(if ($State.PSObject.Properties['Trail']) { $State.Trail } else { $null })
    return [bool]($t -and $t.Box -and $t.Box['Wide'] -and $t.Box['Wide'].Building)
}

function Invoke-PantheonGcAfterImport {
    # (0.1.89) The collection Set-PantheonGcDue asked for, from the request loop when no request has come for half a
    # second. Its pause and the process's private bytes before and after go to /api/perf ('a full collection after an
    # import') and State.GcLast. $true when one was made.
    param($State)
    if (-not ($State.PSObject.Properties['GcDueAt'] -and [long]$State.GcDueAt -gt 0)) { return $false }
    # (2026-12-23) not while the game loads a level (Test-PantheonGameLoading): it stays due and is made after
    if (Test-PantheonWaitForLoading -State $State -What 'The collection after an import') { return $false }
    # (2026-12-25) nor while a development build counts what holds the memory: its own list of what it has seen goes with it
    if ($State.PSObject.Properties['DevMemory'] -and $State.DevMemory -and $State.DevMemory['heap'] -and -not $State.DevMemory['heap'].Done) { return $false }
    # (2026-12-23) one asked for without an import (an EE.log reading, the idle let-go, the start) also waits while a
    # mission is played (the overlay is in use then; an import's is made as before): it stays due and is made once the
    # mission has its outcome
    $causes = @($(if ($State.PSObject.Properties['GcDueWhy']) { ([string]$State.GcDueWhy) -split ',' } else { @() }) | Where-Object { $_ })
    $lv = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
    $playing = Test-PantheonMissionPlayed -Live $lv
    if ($playing -and $causes.Count -and $causes -notcontains 'import') { return $false }
    $calm = [bool]($State.PSObject.Properties['Calm'] -and $State.Calm -and $State.Calm.on)
    $dueFor = $(if ($State.PSObject.Properties['GcDueSince'] -and [long]$State.GcDueSince -gt 0) { (Get-PantheonNowMs) - [long]$State.GcDueSince } else { [long]0 })
    # (2026-12-28) A mission's end sets off a chain: the import, the missions worked out after it, the watch list, the log's
    # reading, the event log. A collection right after the import came in the middle of it: what the others still used stayed
    # (570 to 670 MB in use, against 470 once they were done) and what they left lay there until the next. So with the game
    # open it waits until none of them runs, an import's for half a minute at least; after 2 minutes it is made all the same.
    if ($lv -and -not $calm -and $dueFor -lt 120000 -and ((Test-PantheonGcJobsBusy -State $State) -or ($causes -contains 'import' -and $dueFor -lt 30000))) { return $false }
    # (2026-12-23) for the start alone (a heap of several hundred MB), or after a collection that stood still over 400
    # ms: only when no request has come for 3 s (State.LastRequestAt, the loop's), so the page's answers are not caught
    # behind it. An import among the causes waits for that only after a pause over 400 ms. Once it has been due for
    # 2 minutes (State.GcDueSince: an overlay, a second page or a phone asking every second or two), the loop's usual
    # half second without a request is enough.
    $lastMs = $(if ($State.PSObject.Properties['GcLast'] -and $State.GcLast) { [int]$State.GcLast.ms } else { 0 })
    $quiet = ((($causes -contains 'start' -or $causes -contains 'climb') -and $causes -notcontains 'import') -or $lastMs -gt 400)
    if ($quiet -and $dueFor -lt 120000 -and $State.PSObject.Properties['LastRequestAt'] -and ((Get-PantheonNowMs) - [long]$State.LastRequestAt) -lt 3000) { return $false }
    $State.GcDueAt = [long]0; if ($State.PSObject.Properties['GcDueSince']) { $State.GcDueSince = [long]0 }
    $why = Get-PantheonGcWhyText -Causes $(if ($State.PSObject.Properties['GcDueWhy']) { [string]$State.GcDueWhy } else { '' }); $State.GcDueWhy = ''
    $me = [System.Diagnostics.Process]::GetCurrentProcess()
    $before = $me.PrivateMemorySize64; $managedBefore = [GC]::GetTotalMemory($false)   # (2026-12-23) managed too: what lives and what was garbage
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    [System.Runtime.GCSettings]::LargeObjectHeapCompactionMode = [System.Runtime.GCLargeObjectHeapCompactionMode]::CompactOnce
    # (2026-12-27) .NET held 520 to 570 MB for 350 in use: it packs the ordinary objects together only when it thinks it worth
    # the time. While nothing is played (Test-PantheonCalm) it is told to; that pause is longer and disturbs nobody.
    # (2026-12-28) And between two missions: 340 to 520 MB of the private bytes lay beside what was in use after a collection
    # in play, 300 with the game closed, and the next mission began on top of that. Never while a mission is played.
    $tight = $calm -or ($lv -and -not $playing)
    if ($tight) { [GC]::Collect(2, [GCCollectionMode]::Forced, $true, $true) } else { [GC]::Collect() }
    $ms = [int]$sw.ElapsedMilliseconds
    $me.Refresh(); $after = $me.PrivateMemorySize64; $me.Dispose(); $managedAfter = [GC]::GetTotalMemory($false)
    $last = [ordered]@{ at = (Get-PantheonNowMs); ms = $ms; privateMbBefore = [int]($before / 1MB); privateMbAfter = [int]($after / 1MB); managedMbBefore = [int]($managedBefore / 1MB); managedMbAfter = [int]($managedAfter / 1MB); why = $why; tight = $tight }
    if (-not $State.PSObject.Properties['GcLast']) { $State | Add-Member -NotePropertyName 'GcLast' -NotePropertyValue $null }
    $State.GcLast = $last
    Add-PantheonPerf -State $State -Name 'a full collection after an import' -Ms $ms -SlowMs 150 -Extra @{ privateMbBefore = $last.privateMbBefore; privateMbAfter = $last.privateMbAfter; managedMbBefore = $last.managedMbBefore; managedMbAfter = $last.managedMbAfter; why = $why }
    return $true
}

function Get-PantheonClrCounterValue {
    # (2026-12-23, the development builds' memory line) A ".NET CLR Memory" counter of this process, from the reading
    # Write-PantheonDevMemoryLine asked for shortly before (Pantheon.ClrFigures, PantheonClock.cs, on a thread of its own).
    # $null when there is none.
    param([string]$Name)
    if (-not ('Pantheon.ClrFigures' -as [type])) { return $null }
    return [Pantheon.ClrFigures]::Get($Name, 120000)
}

$script:ThreadMadeKnown = $null   # whether .NET can say it: asked once
function Get-PantheonThreadMade {
    # (2026-12-26) The bytes this thread has made since it started; $null where .NET cannot say (before 4.8).
    if ($null -eq $script:ThreadMadeKnown) { $script:ThreadMadeKnown = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread') }
    if (-not $script:ThreadMadeKnown) { return $null }
    return [GC]::GetAllocatedBytesForCurrentThread()
}

function ConvertTo-PantheonJobText {
    # A background job's script as the text its shell is given. In a development build with the memory line on
    # (Enable-PantheonJobMeter) the job also counts what it made: how often it ran, its MB and its ms, under -Name in the
    # table the memory line reads (jobsMb). Everywhere else the script is passed on as it is.
    param([scriptblock]$Job, [string]$Name)
    if (-not [AppDomain]::CurrentDomain.GetData('PantheonJobsMade') -or -not $Job.Ast.ParamBlock -or -not $Job.Ast.EndBlock) { return $Job.ToString() }
    # (an unnamed body's own extent begins at the parameters)
    $body = $Job.Ast.EndBlock.Extent; $params = $Job.Ast.ParamBlock.Extent
    $text = $body.Text.Substring([math]::Max(0, $params.EndOffset - $body.StartOffset))
    return $params.Text + "`n`$pnthMade = [GC]::GetAllocatedBytesForCurrentThread(); `$pnthClock = [Diagnostics.Stopwatch]::StartNew()`ntry {`n" + $text +
        "`n} finally { `$pnthAll = [AppDomain]::CurrentDomain.GetData('PantheonJobsMade'); if (`$pnthAll) { `$pnthOld = `$pnthAll['$Name']; if (-not `$pnthOld) { `$pnthOld = @(0, 0.0, 0) }; `$pnthAll['$Name'] = @((`$pnthOld[0] + 1), (`$pnthOld[1] + ([GC]::GetAllocatedBytesForCurrentThread() - `$pnthMade) / 1MB), (`$pnthOld[2] + `$pnthClock.ElapsedMilliseconds)) } }"
}

function Enable-PantheonJobMeter {
    # Development builds: the background jobs count what they make from here on (ConvertTo-PantheonJobText). Not where .NET
    # cannot count a thread's memory.
    if ($null -ne (Get-PantheonThreadMade) -and -not [AppDomain]::CurrentDomain.GetData('PantheonJobsMade')) { [AppDomain]::CurrentDomain.SetData('PantheonJobsMade', [hashtable]::Synchronized(@{})) }
}

function Get-PantheonDevMemoryLine {
    # (2026-12-23, a long-running helper's memory) One line of figures:
    # the process's memory, the collections (how many of each generation, the helper's own with what asked for the
    # last, its pause and the private bytes before and after), and how much each kept cache holds, as counts and
    # lengths the caches already have (no kept object is walked). Numbers and cache names only: no file names, no
    # account keys, no ids, no text of the player's.
    param($State, [long]$NowMs = 0)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $me = [System.Diagnostics.Process]::GetCurrentProcess()
    $mb = { param($v) if ($null -eq $v) { $null } else { [math]::Round([double]$v / 1MB, 1) } }
    $line = [ordered]@{
        at = $now; upMin = [math]::Round(($now - [long]$State.StartedAt) / 60000, 1)
        privateMb = (& $mb $me.PrivateMemorySize64); workingSetMb = (& $mb $me.WorkingSet64); managedMb = (& $mb ([GC]::GetTotalMemory($false)))
        heapsMb = (& $mb (Get-PantheonClrCounterValue -Name '# Bytes in all Heaps')); lohMb = (& $mb (Get-PantheonClrCounterValue -Name 'Large Object Heap size'))
        gen2Mb = (& $mb (Get-PantheonClrCounterValue -Name 'Gen 2 heap size')); committedMb = (& $mb (Get-PantheonClrCounterValue -Name '# Total committed Bytes')); gcHandles = (Get-PantheonClrCounterValue -Name '# GC Handles')
        collections = [ordered]@{ gen0 = [GC]::CollectionCount(0); gen1 = [GC]::CollectionCount(1); gen2 = [GC]::CollectionCount(2); helpers = 0; last = $null }
        threads = $me.Threads.Count; runspaces = @(Get-Runspace).Count; readerRunspace = [bool]($State.PSObject.Properties['EeRunspace'] -and $State.EeRunspace)
        madeMb = $(if ([AppDomain]::MonitoringIsEnabled) { & $mb ([AppDomain]::CurrentDomain.MonitoringTotalAllocatedMemorySize) } else { $null }); steps = [ordered]@{}; slow = @()
        caches = [ordered]@{}
    }
    $me.Dispose()
    # (2026-12-25) madeMb: all the memory made since the start, most of it thrown away; steps: the ten steps of the helper's
    # loop during which most of it was made (other threads' share falls in whatever step ran at that time).
    if ($State.PSObject.Properties['Perf'] -and $State.Perf -and $State.Perf.steps) {
        foreach ($sk in @(@($State.Perf.steps.Keys) | Sort-Object { -[double]$State.Perf.steps[$_].madeMb } | Select-Object -First 10)) { $line.steps[[string]$sk] = [math]::Round([double]$State.Perf.steps[$sk].madeMb, 1) }
        # (2026-12-26) the ten steps in which the helper's own thread made the most, then the five during which others did
        $line.own = [ordered]@{}
        foreach ($sk in @(@($State.Perf.steps.Keys) | Sort-Object { -[double]$State.Perf.steps[$_]['ownMb'] } | Select-Object -First 10)) { $line.own[[string]$sk] = [math]::Round([double]$State.Perf.steps[$sk]['ownMb'], 1) }
        $line.others = [ordered]@{}; $ob = { param($v) [double]$v['madeMb'] - [double]$v['ownMb'] }
        foreach ($sk in @(@($State.Perf.steps.Keys) | Sort-Object { -(& $ob $State.Perf.steps[$_]) } | Select-Object -First 5)) { $line.others[[string]$sk] = [math]::Round((& $ob $State.Perf.steps[$sk]), 1) }
        # (2026-12-25) and all the steps together: how often, how long and how much was made
        $line.allSteps = [ordered]@{ n = [long]0; ms = [long]0; madeMb = 0.0 }
        foreach ($sv in @($State.Perf.steps.Values)) { $line.allSteps.n += [long]$sv.n; $line.allSteps.ms += [long]$sv.total; $line.allSteps.madeMb += [double]$sv.madeMb }
        $line.allSteps.madeMb = [math]::Round($line.allSteps.madeMb, 1)
        $line.settings = Get-PantheonUserSettingsStats
        # (2026-12-26) how often EE.log's reading for the records went on from the last one, or read it all: '<parse>|<why whole>|<kept for the next>' -> times
        $line.logReadings = [ordered]@{}; if ($State.PSObject.Properties['EeWatch'] -and $State.EeWatch -and $State.EeWatch.PSObject.Properties['ways']) { foreach ($wk in @($State.EeWatch.ways.Keys | Sort-Object)) { $line.logReadings[$wk] = [int]$State.EeWatch.ways[$wk] } }
        # (2026-12-26) and how much each of the threads that work all through a mission made itself, since it started: the
        # steps above count every thread's
        $line.threadsMb = [ordered]@{ loop = (& $mb (Get-PantheonThreadMade)); trail = $null; overlay = $null; window = $null; tray = $null; sitebrowser = $null }
        foreach ($tn in 'Trail', 'Overlay', 'Window', 'Tray', 'SiteBrowser') { if ($State.PSObject.Properties[$tn] -and $State.$tn -and $State.$tn.Box) { $line.threadsMb[$tn.ToLower()] = & $mb $State.$tn.Box['Made'] } }
        # (2026-12-28) the two readers of a mission and the vendors, since each last started; and what was in use just after each
        # full clean-up since the line before, .NET's own ones too: the lowest, the highest, the mean, how many
        $dr = $(if ($State.PSObject.Properties['Dialogue'] -and $State.Dialogue -and $State.Dialogue['d']) { $State.Dialogue.d.Reader } else { $null })
        $line.threadsMb.dialogue = $(if ($dr) { & $mb $dr.Box['Made'] } else { $null })
        $line.threadsMb.vendor = $(if ($State.PSObject.Properties['VendorReader'] -and $State.VendorReader -and $State.VendorReader.PSObject.Properties['Box']) { & $mb $State.VendorReader.Box['Made'] } else { $null })
        $held = $State.Perf['held']; $State.Perf['held'] = $null
        $line.heldMb = $(if ($held) { [ordered]@{ low = [math]::Round($held[0], 1); high = [math]::Round($held[1], 1); mean = [math]::Round($held[2] / $held[3], 1); n = [int]$held[3] } } else { $null })
        $line.mapMaking = Test-PantheonMapMaking -State $State   # it holds much while it runs
        # and each kind of background job, all its runs together: how often, MB and ms
        $line.jobsMb = [ordered]@{}; $jm = [AppDomain]::CurrentDomain.GetData('PantheonJobsMade')
        if ($jm) { foreach ($jn in @($jm.Keys | Sort-Object)) { $jv = $jm[$jn]; $line.jobsMb[[string]$jn] = [ordered]@{ n = [int]$jv[0]; mb = [math]::Round([double]$jv[1], 1); ms = [long]$jv[2] } } }
    }
    # (2026-12-25) slow: the steps of a second or more since the line before (at most the ten longest), each with when it
    # ended, its ms and the full collections during it. /api/perf forgets them when the helper ends; a freeze in a game
    # could not be traced afterwards.
    if ($State.PSObject.Properties['Perf'] -and $State.Perf -and $State.Perf['slow']) {
        $since = $(if ($State.PSObject.Properties['DevMemory'] -and $State.DevMemory -and $State.DevMemory.ContainsKey('before')) { [long]$State.DevMemory.before } else { [long]0 })
        # (2026-12-28) and each one at a mission's start: those after a start of Pantheon's, longer and more, took all ten places
        $rows = @($State.Perf.slow | Where-Object { [int]$_.ms -ge 1000 -and [long]$_.at -gt $since } | Sort-Object { -[int]$_.ms }); $rows = @(@($rows | Where-Object { $_['start'] }) + @($rows | Where-Object { -not $_['start'] } | Select-Object -First 10))
        $line.slow = @($rows | ForEach-Object { $e = [ordered]@{ at = [long]$_.at; step = [string]$_.step; ms = [int]$_.ms; gen2 = [int]$_.gen2 }; if ($_['during']) { $e.during = [string]$_['during'] }; if ($_['start']) { $e.start = $true }; $e })
    }
    if ($State.PSObject.Properties['Perf'] -and $State.Perf -and $State.Perf.steps -and $State.Perf.steps.ContainsKey('a full collection after an import')) { $line.collections.helpers = [int]$State.Perf.steps['a full collection after an import'].n }
    if ($State.PSObject.Properties['GcLast'] -and $State.GcLast) { $g = $State.GcLast; $line.collections.last = [ordered]@{ agoMin = [math]::Round(($now - [long]$g.at) / 60000, 1); why = [string]$g.why; ms = [int]$g.ms; privateMbBefore = [int]$g.privateMbBefore; privateMbAfter = [int]$g.privateMbAfter; managedMbBefore = $(if ($g.Contains('managedMbBefore')) { [int]$g.managedMbBefore } else { $null }); managedMbAfter = $(if ($g.Contains('managedMbAfter')) { [int]$g.managedMbAfter } else { $null }) } }
    $c = $line.caches
    try { $c.reader = Get-PantheonEeCacheCounts } catch { $c.reader = 'not read' }
    try { $c.events = Get-PantheonEventCacheCounts } catch { $c.events = 'not read' }
    try { $c.timeline = Get-PantheonTimelineCacheCounts } catch { $c.timeline = 'not read' }
    $ans = [ordered]@{ count = 0; mb = 0.0 }
    if ($State.PSObject.Properties['Answers'] -and $State.Answers) { $b = [long]0; foreach ($a in @($State.Answers.Values)) { if ($a -and $a.body) { $b += $a.body.Length } }; $ans.count = $State.Answers.Count; $ans.mb = (& $mb $b) }
    $c.pageAnswers = $ans
    $bb = [long]0; foreach ($v in @($script:StaticBundleBody.Values)) { if ($v) { if ($v.Js) { $bb += $v.Js.Length }; if ($v.Map) { $bb += $v.Map.Length } } }
    $c.bundles = [ordered]@{ count = $script:StaticBundleBody.Count; mb = (& $mb $bb) }
    $lw = $(if ($State.PSObject.Properties['LogWatch']) { $State.LogWatch } else { $null })
    $c.logWatch = $(if ($lw) { [ordered]@{ types = @($lw['types'].Keys).Count; lexicon = @($lw['lexicon'].Keys).Count; pending = @($lw['pending']).Count } } else { $null })
    $c.lateModules = $script:LateLoaded.Count
    # (2026-12-25) the mission's stitched maps (the trail reader's own, read as they stand): how many levels, and their size
    $trip = $(if ($State.PSObject.Properties['Trail'] -and $State.Trail -and $State.Trail.Box) { $State.Trail.Box.Trip } else { $null })
    $c.trail = $(if ($trip) { try { $tb = [long]0; $tp = @($trip.Pages.ToArray()); foreach ($pg in $tp) { $tb += $pg.MapBytes }; $tw = $State.Trail.Box['Wide']; [ordered]@{ levels = $tp.Count; mb = (& $mb $tb); samples = $(if ($tw) { $tw.Looks.Count } else { 0 }); samplesMb = $(if ($tw) { & $mb $tw.Bytes } else { 0 }) } } catch { 'not read' } } else { $null })
    return $line
}

function Start-PantheonDevHeapCount {
    # (2026-12-25) What holds the memory, by part (PantheonHeapCount.cs): the helper's state, each module's own variables,
    # the compiled readers' static fields, then PowerShell's own. On a thread of its own; $null when it cannot be compiled.
    param($State)
    if (-not ('Pantheon.HeapCount' -as [type])) { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonHeapCount.cs'))) -Language CSharp }
    $names = New-Object System.Collections.Generic.List[string]; $roots = New-Object System.Collections.Generic.List[object]
    foreach ($p in @($State.PSObject.Properties)) { if ($null -ne $p.Value -and $p.Value -isnot [ValueType]) { $names.Add('state ' + $p.Name); $roots.Add($p.Value) } }
    foreach ($m in @(Get-Module | Where-Object { $_.Name -like 'Pantheon*' })) {
        foreach ($v in @(& $m { Get-Variable -Scope Script -ErrorAction SilentlyContinue })) {
            if ($null -ne $v.Value -and $v.Value -isnot [ValueType] -and $v.Name -notin 'PSScriptRoot', 'PSCommandPath') { $names.Add(($m.Name -replace '^Pantheon\.', '') + ' ' + $v.Name); $roots.Add($v.Value) }
        }
    }
    $count = New-Object Pantheon.HeapCount
    $count.Start($names.ToArray(), $roots.ToArray(), [object[]]@(Get-Runspace))
    return $count
}

function Update-PantheonDevHeapCount {
    # (2026-12-25) In a development build, once after each game that was seen running has closed: the count started, and at
    # a later line its result written to dev-logwatch\heap.jsonl (the newest 40 kept). Numbers, part names and type names.
    # Also once a run with no game, 20 minutes after the start (why 'quiet', else 'game'): what the helper holds at rest.
    # Beside the parts: largeMb, how much of it lies in objects of 85,000 bytes and more; inUseMb, what .NET had in use when the
    # count began (garbage too); heldMb, what was
    # left after the helper's newest full collection (as a rule the one made once the count has ended).
    param($State, [string]$Dir, [long]$NowMs, $GameRuns = $null)
    $dm = $State.DevMemory
    foreach ($k in 'heap', 'gameSeen', 'gameAt', 'playDone', 'heapWhy', 'heapInUse', 'quietDone') { if (-not $dm.ContainsKey($k)) { $dm[$k] = $null } }
    if ($dm.heap) {
        if (-not $dm.heap.Done) { return $false }
        $h = $dm.heap; $dm.heap = $null
        $rows = { param($l) $o = [ordered]@{}; foreach ($r in $l) { if ([double]$r[1] -lt 0.1) { continue }; $n = [string]$r[0]; while ($o.Contains($n)) { $n += '+' }; $o[$n] = @($r[1], $r[2], $r[3]) }; $o }
        $doc = [ordered]@{ at = $NowMs; why = [string]$dm.heapWhy; ms = $h.Ms; mb = [math]::Round($h.Bytes / 1MB, 1); largeMb = [math]::Round($h.Large / 1MB, 1); inUseMb = $dm['heapInUse']; heldMb = $(if ($State.PSObject.Properties['GcLast'] -and $State.GcLast) { [int]$State.GcLast.managedMbAfter } else { $null }); objects = $h.Objects; cutShort = $h.CutShort; error = $h.Error; parts = (& $rows $h.Largest(40)); types = (& $rows $h.LargestTypes(25)) }
        $path = Join-Path $Dir 'heap.jsonl'
        $old = @(if ([IO.File]::Exists($path)) { [IO.File]::ReadAllLines($path) | Select-Object -Last 39 })
        [IO.File]::WriteAllLines($path, [string[]]($old + (ConvertTo-Json -InputObject $doc -Compress -Depth 5)), $script:Utf8NoBom)
        return $true
    }
    if ($null -eq $GameRuns) { $GameRuns = Test-PantheonEeGameOn }
    # (2026-12-26) And once a run while the game runs, half an hour or more after it was first seen, between two missions (why
    # 'play'): after a game the parts came to 374 MB where 612 were in use, and nothing told what play itself holds.
    # (2026-12-28) Between two missions there may be no activity at all; that counts too, and it is looked for every minute
    # (Write-PantheonDevMemoryLine): with a look every 10 minutes an evening of missions passed without a count.
    if ($GameRuns) {
        if (-not $dm.gameSeen) { $dm.gameSeen = $true; $dm.gameAt = $NowMs }
        $lv = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
        if ($dm.playDone -or ($NowMs - [long]$dm.gameAt) -lt 1800000 -or -not $lv -or (Test-PantheonMissionPlayed -Live $lv)) { return $false }
        $dm.playDone = $true; $dm.heapWhy = 'play'
    }
    elseif ($dm.gameSeen) { $dm.gameSeen = $false; $dm.heapWhy = 'game' }
    else {
        $started = $(if ($State.PSObject.Properties['StartedAt']) { [long]$State.StartedAt } else { [long]0 })
        if ($dm.quietDone -or $started -le 0 -or ($NowMs - $started) -lt 1200000) { return $false }
        $dm.quietDone = $true; $dm.heapWhy = 'quiet'
    }
    $dm.heapInUse = [math]::Round([GC]::GetTotalMemory($false) / 1MB, 1)
    $dm.heap = Start-PantheonDevHeapCount -State $State
    # (Its list of the objects seen left 150 MB behind until the next full collection, over 20 minutes on: 2026-12-25.)
    if ($dm.heap) { Set-PantheonGcDue -State $State -Why 'count' }
    return $false
}

function Write-PantheonDevMemoryLine {
    # (2026-12-23) In a development build only (Test-PantheonDevBuild): every 10 minutes
    # (PANTHEON_DEV_MEMORY_MS for the checks), Get-PantheonDevMemoryLine as one line of JSON at the end of
    # dev-logwatch\memory.jsonl in the data folder; past 256 KB the file keeps its newest 200 lines. The first line
    # comes 10 minutes after the start. $true when a line was written.
    param($State, [long]$NowMs = 0)
    if (-not $State.PSObject.Properties['DevMemory']) { $State | Add-Member -NotePropertyName 'DevMemory' -NotePropertyValue @{ dev = $null; at = [long]0; asked = [long]-1 } }
    $dm = $State.DevMemory
    if ($null -eq $dm.dev) { $dm.dev = [bool](Test-PantheonDevBuild -Settings $State.Settings); if ($dm.dev) { Enable-PantheonJobMeter } }
    if (-not $dm.dev) { return $false }
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    $every = [long]600000; $v = [long]0; if ([long]::TryParse([string]$env:PANTHEON_DEV_MEMORY_MS, [ref]$v) -and $v -gt 0) { $every = $v }
    $from = $(if ([long]$dm.at -gt 0) { [long]$dm.at } else { [long]$State.StartedAt })
    # The counters are asked for half a minute before the line is due, on a thread of their own.
    if (($now - $from) -ge ($every - 30000) -and [long]$dm['asked'] -ne $from) { $dm.asked = $from; if ('Pantheon.ClrFigures' -as [type]) { [void][Pantheon.ClrFigures]::Ask() } }
    $dir = Join-Path $State.Settings.DataRoot 'dev-logwatch'
    if (($now - $from) -lt $every) {
        # (2026-12-28) between two lines: once the game has been seen for half an hour, whether a count in play can begin
        if ($dm['gameSeen'] -and -not $dm['playDone'] -and ($now - [long]$dm['gameAt']) -ge 1800000 -and ($now - [long]$dm['playAskedAt']) -ge 60000) {
            $dm.playAskedAt = $now
            try { [void](Update-PantheonDevHeapCount -State $State -Dir $dir -NowMs $now) } catch { $dm.heap = $null; Write-PantheonStepError -State $State -Step 'Heap count' -Err $_ }
        }
        return $false
    }
    $dm.before = [long]$dm.at; $dm.at = $now
    if (-not [IO.Directory]::Exists($dir)) { [void][IO.Directory]::CreateDirectory($dir) }
    try { [void](Update-PantheonDevHeapCount -State $State -Dir $dir -NowMs $now) } catch { $dm.heap = $null; Write-PantheonStepError -State $State -Step 'Heap count' -Err $_ }
    $path = Join-Path $dir 'memory.jsonl'
    $text = ConvertTo-Json -InputObject (Get-PantheonDevMemoryLine -State $State -NowMs $now) -Compress -Depth 6
    $fi = New-Object IO.FileInfo $path
    if ($fi.Exists -and $fi.Length -gt 256KB) { $keep = @([IO.File]::ReadAllLines($path) | Select-Object -Last 200); [IO.File]::WriteAllLines($path, [string[]]$keep, $script:Utf8NoBom) }
    [IO.File]::AppendAllText($path, $text + "`n", $script:Utf8NoBom)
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
        # (2026-12-23) below normal priority, as the other background work is: an import often comes as the game loads
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
        $Box.priority = [string][Threading.Thread]::CurrentThread.Priority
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'account import')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Account.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1'))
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
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'profile import')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Profile.psm1')).AddArgument($State.Settings).AddArgument($key).AddArgument($box).AddArgument($now)
    $w.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; Key = $key }
}

function Complete-PantheonEventSync {
    # (2026-12-19, second dry run) What every sync of the event log does with its result, wherever it ran (the
    # background watch, the tests' -Sync, a page asking for the record): one line in the helper's log, with its notes,
    # and the account marked done for -Stamp when it went well. Returns whether it did.
    param($State, [string]$Key, [string]$Stamp, $Result)
    $n = @(if ($Result) { $Result.notes | Where-Object { $_ } })
    if ($Result -and $Result.ok) { [void]$State.EventWatch.failed.Remove($Key) } else { $State.EventWatch.failed[$Key] = @{ stamp = $Stamp; notes = $(if ($n.Count) { $n } else { @('The event log could not be brought up to date.') }) } }
    if (-not $Result) { Write-PantheonStepError -State $State -Step 'Event log' -Err 'the sync gave no answer; it is tried again.'; return $false }
    if ($Result.ok) {
        if ($Stamp) { $State.EventWatch.done[$Key] = $Stamp }
        Write-Host ("Event log: $($Result.added) added, $($Result.known) known" + $(if ($n.Count) { '. ' + ($n -join ' ') } else { '' }))
        return $true
    }
    Write-PantheonStepError -State $State -Step 'Event log' -Err $(if ($n.Count) { $n -join ' ' } else { 'the sync did not finish; it is tried again.' })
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

function Receive-PantheonEventSyncJob {
    # The background sync's result taken once it has ended. $true while none runs.
    param($State)
    $w = $State.EventWatch
    if (-not $w.job) { return $true }
    if (-not $w.job.Handle.IsCompleted) { return $false }
    $j = $w.job; $w.job = $null
    [void](Complete-PantheonEventSync -State $State -Key $j.Key -Stamp $j.Stamp -Result $j.Box.result)
    try { $j.Shell.Dispose() } catch { Write-Host "Event log: the ended sync could not be let go ($($_.Exception.Message))." }
    return $true
}

function Start-PantheonEventSyncJob {
    # A sync of the event log in a runspace of its own, one at a time, below normal priority. $true when started.
    # (2026-12-26, freezes) The page's ask for the account record ran the sync on the helper's own thread: 1 to 2 s on the
    # owner's PC at nearly every mission's end, the overlay's news and the live look waiting meanwhile. The runspace is kept
    # between the syncs (its modules are loaded and the months read once, not each time) and let go after ten minutes unused
    # (Update-PantheonEventWatch).
    param($State, [string]$Key, [string]$Stamp, [long]$NowMs)
    $w = $State.EventWatch
    if (-not (Receive-PantheonEventSyncJob -State $State)) { return $false }
    if ($w.runspace -and $w.runspace.RunspaceStateInfo.State -ne [System.Management.Automation.Runspaces.RunspaceState]::Opened) { try { $w.runspace.Dispose() } catch { Write-Host "Event log: a closed runspace could not be let go ($($_.Exception.Message))." }; $w.runspace = $null }
    if (-not $w.runspace) { $w.runspace = [runspacefactory]::CreateRunspace(); $w.runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread; $w.runspace.Open() }
    $box = [hashtable]::Synchronized(@{ result = $null })
    $shell = [powershell]::Create(); $shell.Runspace = $w.runspace
    $job = {
        param($ModulePath, $Settings, $Key, $Box, $NowMs, $Stamp)
        # (2026-12-19, dry run) Below normal priority: the first sync of a large account reads for a while, beside the game.
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { $Box.priority = $_.Exception.Message }
        try {
            if ($global:PantheonEventStamp -cne $Stamp) { $global:PantheonEventStamp = $null; Import-Module $ModulePath -Force; $global:PantheonEventStamp = $Stamp }
            $Box.result = Sync-PantheonAccountEvents -Settings $Settings -Key $Key -NowMs $NowMs
        } catch { $Box.result = @{ ok = $false; notes = @($_.Exception.Message) } }
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'event log')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Events.psm1')).AddArgument($State.Settings).AddArgument($Key).AddArgument($box).AddArgument($NowMs).AddArgument((Get-PantheonModuleFilesStamp))
    $w.usedAt = $NowMs
    $w.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; Key = $Key; Stamp = $Stamp }
    return $true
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
    if (-not (Receive-PantheonEventSyncJob -State $State)) { return }
    if ($w.runspace -and ($now - $w.usedAt) -gt 600000) { $w.runspace.Dispose(); $w.runspace = $null }
    $keys = @(@((Get-PantheonActiveAccountKey -Settings $State.Settings), (Get-PantheonPlayAccountKey -Settings $State.Settings)) | Where-Object { $_ } | Select-Object -Unique)
    foreach ($key in $keys) {
        $stamp = Get-PantheonEventSourceStamp -Settings $State.Settings -Key $key
        if ($w.done.ContainsKey($key) -and $w.done[$key] -ceq $stamp) { continue }
        if ($Sync) {
            [void](Invoke-PantheonEventSyncHere -State $State -Key $key -Stamp $stamp -NowMs $now)
            continue
        }
        [void](Start-PantheonEventSyncJob -State $State -Key $key -Stamp $stamp -NowMs $now)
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
        try { Write-PantheonRequestLog -Settings $State.Settings -Url $Result.url -Ok $Result.ok -Bytes $Result.bytes -Problem $Result.problem } catch { Add-PantheonFault -Step 'Request log' -Err $_ }
    }
}

function Save-PantheonGameFileSetting {
    # (2026-12-23, safe settings) The player's own choice of the game's log or AlecaFrame's file (Path; '' to forget it)
    # saved; false when settings.json is held by another program: nothing is saved, and the file's row on the page says
    # so (GameFiles.note, the same sentence as a refused setting).
    param($State, [string]$Kind, [string]$Path)
    try { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ ($(if ($Kind -eq 'eelog') { 'eelogPath' } else { 'alecaPath' })) = $Path }; return $true }
    catch {
        if ($_.Exception.Message -cne $script:UserSettingsBusyText) { throw }
        $State.GameFiles.note = [ordered]@{ kind = $Kind; ok = $false; text = $script:UserSettingsBusyText }
        return $false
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
            if ($ok.ok -and -not (Save-PantheonGameFileSetting -State $State -Kind $pick.kind -Path $ok.path)) { }   # (2026-12-23) not saved: its note says so
            elseif ($ok.ok) { $g.note = [ordered]@{ kind = $pick.kind; ok = $true; text = 'Saved.' } }
            else { $g.note = [ordered]@{ kind = $pick.kind; ok = $false; text = $ok.problem } }
        } else { $g.note = [ordered]@{ kind = $pick.kind; ok = $true; text = 'Nothing chosen.' } }
        Clear-PantheonGameFilePick
        $Force = $true
    }
    if (-not $Force -and ($now - $g.checkedAt) -lt 60000) { return }
    $g.checkedAt = $now
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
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

# ---- (2026-12-23) AlecaFrame's import refused because accounts.json is open in another program ----
# Before, it was tried again at once: every 1.5 s the file was decrypted and imported, about seven files written and put
# back. Now a growing wait (2 s, 10 s, then 60 s each time), and over at once when AlecaFrame's file changes or the list
# is let go (looked at every watch while it waits: an open of the file, nothing read).
$script:AlecaHeldWaitsMs = @(2000, 10000, 60000)

function Get-PantheonAlecaHeld {
    param($Watch)
    if (-not $Watch.PSObject.Properties['held']) { $Watch | Add-Member -NotePropertyName held -NotePropertyValue @{ fails = 0; until = [long]0 } }
    return $Watch.held
}

function Set-PantheonAlecaHeld {
    param($Watch, [long]$NowMs)
    $h = Get-PantheonAlecaHeld -Watch $Watch
    $h.fails++
    $h.until = $NowMs + $script:AlecaHeldWaitsMs[[Math]::Min($h.fails, $script:AlecaHeldWaitsMs.Count) - 1]
}

function Reset-PantheonAlecaHeld {
    param($Watch)
    $h = Get-PantheonAlecaHeld -Watch $Watch
    $h.fails = 0; $h.until = [long]0
}

function Step-PantheonAlecaHeld {
    # $true when the watch may import now: nothing held, the wait over, or the list let go meanwhile.
    param($Watch, $Settings, [long]$NowMs)
    $h = Get-PantheonAlecaHeld -Watch $Watch
    if ($h.fails -le 0) { return $true }
    $list = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) 'accounts.json'
    if (-not (Test-PantheonFileHeld -Path $list)) { Reset-PantheonAlecaHeld -Watch $Watch; return $true }
    return ($NowMs -ge $h.until)
}

function Get-PantheonAlecaStamp {
    # A mark of AlecaFrame's file as it is now: when it was written and its length; $null when there is none.
    $path = Get-PantheonAlecaPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    $info = Get-Item -LiteralPath $path
    return ('{0}|{1}' -f $info.LastWriteTimeUtc.Ticks, $info.Length)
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
        # (2026-12-23) Refused as busy (another import held the accounts): tried again, never skipped quietly.
        if ($res -and -not $res.ok -and $null -ne $res.PSObject.Properties['busy'] -and $res.busy) { $State.AlecaWatch.importedStamp = $null; $State.AlecaWatch.changedAt = 0 }
        # (2026-12-23) Refused because accounts.json is open in another program: tried again after a growing wait (2 s, 10 s,
        # then 60 s), started over by a changed AlecaFrame file or as soon as the list is free (Step-PantheonAlecaHeld).
        if ($res -and -not $res.ok -and $null -ne $res.PSObject.Properties['held'] -and $res.held) { Set-PantheonAlecaHeld -Watch $State.AlecaWatch -NowMs $now; $State.AlecaWatch.importedStamp = $null; $res.problem = 'Your account list is open in another program; Pantheon tries again by itself.' }
        elseif ($res -and $res.ok) { Reset-PantheonAlecaHeld -Watch $State.AlecaWatch }
        # (2026-12-26) An import that failed or was refused is told once a kind: only the page's own state showed it.
        if ($res -and -not $res.ok) { Write-PantheonStepError -State $State -Step 'Account import' -Err $(if ($null -ne $res.PSObject.Properties['problem'] -and $res.problem) { [string]$res.problem } else { 'refused without a reason' }) }
        if ($res -and $res.ok) {
            Set-PantheonGcDue -State $State   # (0.1.89) the import's garbage collected at the next quiet moment
            $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
            if (Test-PantheonAccountToChoose -State $State -Chosen ([string]$user.account) -Key ([string]$res.key) -Inventory) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ account = $res.key } }
        }
    }
    try { [void](Start-PantheonLedgerJob -State $State) } catch { Write-PantheonStepError -State $State -Step 'Mission ledger after an import' -Err $_ }
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).alecaframe -ne 'on') { return }
    $path = Get-PantheonAlecaPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $State.AlecaWatch.found = $false; return }
    $State.AlecaWatch.found = $true
    $stamp = Get-PantheonAlecaStamp
    if ($stamp -ne $State.AlecaWatch.stamp) { $State.AlecaWatch.stamp = $stamp; $State.AlecaWatch.changedAt = $now; Reset-PantheonAlecaHeld -Watch $State.AlecaWatch; return }
    if (-not (Step-PantheonAlecaHeld -Watch $State.AlecaWatch -Settings $State.Settings -NowMs $now)) { return }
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
    # (2026-12-23) not while the game loads a level: it waits, still due; a second import meanwhile replaces the first's
    # box (Start-PantheonAccountJob), so one working-out follows them both
    if (Test-PantheonWaitForLoading -State $State -What 'The mission ledger after an import') { return $false }
    if ($State.LedgerJob) {
        try { $State.LedgerJob.Shell.Dispose() } catch { }; $State.LedgerJob = $null
    }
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
            # (2026-12-26) The new missions held against what else is known of them (Pantheon.SelfCheck.psm1), told by the loop.
            try { if (-not (Get-Command 'Get-PantheonSelfCheck' -ErrorAction SilentlyContinue)) { Import-Module (Join-Path (Split-Path -Parent $ModulePath) 'Pantheon.SelfCheck.psm1') -DisableNameChecking }; $Box.selfCheck = @(Get-PantheonSelfCheck -Settings $Settings -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())) } catch { $Box.selfProblem = $_.Exception.Message }
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.ledgerProblem = $_.Exception.Message }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'missions after an import')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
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
            # (2026-12-26) The new missions held against what else is known of them (Pantheon.SelfCheck.psm1), told by the loop.
            try { if (-not (Get-Command 'Get-PantheonSelfCheck' -ErrorAction SilentlyContinue)) { Import-Module (Join-Path (Split-Path -Parent $ModulePath) 'Pantheon.SelfCheck.psm1') -DisableNameChecking }; $Box.selfCheck = @(Get-PantheonSelfCheck -Settings $Settings -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())) } catch { $Box.selfProblem = $_.Exception.Message }
            $Box.state = $(if ($Box.result.ok) { 'done' } else { 'refused' })
        } catch { $Box.state = 'failed'; $Box.result = [pscustomobject]@{ ok = $false; problem = $_.Exception.Message } }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()   # (2026-12-15) what the reading took sets how long the next one waits
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'EE.log')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
    $State.EeJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Sync-PantheonLiveClues {
    # (2026-12-14) The Fornax clues found are kept per account (<data>\accounts\<account>\fornax-clues.json), the
    # account found from the account list: read once, with what this log has added, and written when one is new.
    param($State)
    $lv = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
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
            $j = Read-PantheonOwnFile -Path $lv.clueFile -Needs 'found'
            if (Test-PantheonOwnFileHeld -Path $lv.clueFile) { return }   # read again at the next step, never saved over
            $lv.cluesLoaded = $true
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

$script:LoopCodeFailed = $false

function Import-PantheonLoopCode {
    # helper/PantheonLoop.cs, compiled once for the process: $true when it is there. Pantheon's start compiles it with its
    # clock; anything that runs without that start (the checks) here. Without it nothing is timed, and the loop looks at
    # everything every 2 seconds while nothing is played, as it did before 2026-12-27.
    if ('Pantheon.LoopMeter' -as [type]) { return $true }
    if ($script:LoopCodeFailed) { return $false }
    try { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonLoop.cs'), [System.Text.Encoding]::UTF8)) -Language CSharp; return $true }
    catch { $script:LoopCodeFailed = $true; Add-PantheonFault -Step 'The loop''s compiled part' -Err $_; return $false }
}

function Get-PantheonLoopMeter {
    # The loop's stopwatch (Pantheon.LoopMeter) over State.Perf, kept as State.Meter; $null where it does not compile.
    param($State)
    if (-not (Import-PantheonLoopCode)) { return $null }
    if (-not $State.PSObject.Properties['Meter']) { $State | Add-Member -NotePropertyName 'Meter' -NotePropertyValue $null }
    if (-not $State.PSObject.Properties['Perf']) { return $null }
    if (-not $State.Perf) { $State.Perf = [Pantheon.LoopMeter]::NewTable() }
    if (-not $State.Meter) { $State.Meter = New-Object Pantheon.LoopMeter $State.Perf } else { $State.Meter.Table = $State.Perf }
    return $State.Meter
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
    if (-not (Import-PantheonLoopCode)) { return }
    # The counting itself is compiled (Pantheon.LoopMeter, helper/PantheonLoop.cs), so that the loop's own steps can be counted
    # without a call of this function: at every pass of the loop, some fifty calls of it made more than the steps did.
    if (-not $State.Perf) { $State.Perf = [Pantheon.LoopMeter]::NewTable(); if ($State.PSObject.Properties['Meter'] -and $State.Meter) { $State.Meter.Table = $State.Perf } }
    $full = [Pantheon.LoopMeter]::Count($State.Perf, $Name, $Ms, $SlowMs, $Extra)
    if ($full -ge 0) { Add-PantheonStall -State $State -Step $Name -Ms $Ms -Full $full -Extra $Extra }
}

# (2026-12-26, the owner said yes to noticing freezes) While one of the helper's steps runs, nothing else is answered and
# the live view stands still. One of a second or more is kept with the failed steps, one line for each step with how many
# times it came. Not a stall of their own: the wait between two passes, a request's wait behind another step, the time
# since the last live look, and the parts the live answer is timed by once more (SlowMs above a second marks a figure that
# is no time, or a sum of steps timed one by one). Which those are: NoStall in helper/PantheonLoop.cs.
$script:StallMs = 1000
$script:StallMostMs = 600000   # more than that is a PC that slept

function Get-PantheonPerfDuring {
    # The steps that ended in the last -Ms, the longest first, each once with its time in all ("live: clues 310; ..."), and for
    # how long the whole process stood still. For a time no single step explains. Without the sums (the whole look, and the gap
    # before), which would count a step twice.
    param($State, [int]$Ms, [int]$Most = 4)
    if (-not $State.PSObject.Properties['Perf'] -or -not $State.Perf) { return '' }
    $now = Get-PantheonNowMs; $sum = @{}
    foreach ($l in $State.Perf.last) { if ($l.at -ge $now - $Ms -and $l.step -notmatch '^live(: gap since| \(the whole look)') { $sum[$l.step] = [int]$sum[$l.step] + $l.ms } }
    $still = [long]0
    if ('Pantheon.Pauses' -as [type]) { foreach ($p in [Pantheon.Pauses]::Recent()) { $still += [Math]::Max([long]0, [Math]::Min($now, $p.At) - [Math]::Max($now - $Ms, $p.At - $p.Ms)) } }
    $said = @($sum.Keys | Sort-Object { - $sum[$_] }, { $_ } | Select-Object -First $Most | ForEach-Object { "$_ $($sum[$_])" })
    if ($still) { $said += "all of Pantheon stood still for $still" }
    return ($said -join '; ')
}

function Add-PantheonStall {
    # -Full: the full clean-ups of memory since the step before it. -Extra: what the caller noted of the step; of a request,
    # whether it read or changed something. The detail also says how much of the time the whole process stood still
    # (a clean-up of memory, or a PC too busy to run it), which is no fault of the step itself.
    # -At: when it ended, where that is a while ago (the loop's own steps are told at the end of a pass).
    param($State, [string]$Step, [int]$Ms, [int]$Full = 0, $Extra = $null, [long]$At = 0)
    if ($Ms -gt $script:StallMostMs) { return }
    $now = $(if ($At -gt 0) { $At } else { Get-PantheonNowMs }); $State.Perf.stallAt = $now; $still = [long]0
    if ('Pantheon.Pauses' -as [type]) { foreach ($p in [Pantheon.Pauses]::Recent()) { $still += [Math]::Max([long]0, [Math]::Min($now, $p.At) - [Math]::Max($now - $Ms, $p.At - $p.Ms)) } }
    $more = $(if ($Extra -and $Extra['method']) { " ($($Extra['method']))" } else { '' }) + $(if ($Full) { ", $Full full clean-ups of memory" } else { '' }) + $(if ($still) { ", all of Pantheon stood still for $still ms of it" } else { '' })
    Write-PantheonStepError -State $State -Step $Step -Err 'Pantheon stalled for over a second' -Quiet -About @{ type = 'Pantheon.Stall'; detail = "$Ms ms$more" }
}

function Write-PantheonWrongResult {
    # A result of Pantheon's own that cannot be right. -Problem: a fixed sentence without a figure or a name (it may be sent
    # in an error report). -Detail: the figures and names; it stays on this PC.
    param($State, [string]$Step, [string]$Problem, [string]$Detail = '')
    Write-PantheonStepError -State $State -Step $Step -Err $Problem -Quiet -About @{ type = 'Pantheon.WrongResult'; detail = $Detail }
}

function Get-PantheonJobProblems {
    # What went wrong in a background job that has ended, as @{ step; problem }: the job's own word (Box or Progress), an
    # error nothing in it caught, and the feeds and channels it could not read.
    param([string]$Name, $Job)
    $get = { param($o, $n) if ($null -eq $o) { $null } elseif ($o -is [System.Collections.IDictionary]) { if ($o.Contains($n)) { $o[$n] } } elseif ($o.PSObject.Properties[$n]) { $o.$n } }
    $box = & $get $Job 'Box'; if ($null -eq $box) { $box = & $get $Job 'Progress' }
    $say = { param($step, $problem) if ($problem) { @{ step = $step; problem = [string]$problem } } }
    $why = $null; if ($Job.Shell.InvocationStateInfo.State -eq 'Failed') { $why = [string]$Job.Shell.InvocationStateInfo.Reason.Message }
    if (-not $why) { $why = & $get $box 'problem' }
    if (-not $why) { $why = & $get $box 'ledgerProblem' }
    $res = & $get $box 'result'
    if (-not $why -and (& $get $box 'state') -eq 'failed') { $why = & $get $res 'problem'; if (-not $why) { $why = & $get $box 'step' }; if (-not $why) { $why = 'it failed and did not say why' } }
    & $say $Name $why
    & $say 'Catalogue of a new game build' (& $get $box 'catalogue')
    & $say 'Own check' (& $get $box 'selfProblem')
    foreach ($f in @(& $get $res 'feeds')) { if ($f) { & $say ('News: ' + [string](& $get $f 'key')) (& $get $f 'problem') } }
    foreach ($part in 'browser', 'backfill') { & $say "News: $part" (& $get (& $get $res $part) 'problem') }
    # (the player's own YouTube key missing, refused or used up is told on the page and is no fault of Pantheon's)
    foreach ($c in @(& $get $res 'results')) { $p = & $get $c 'problem'; if ($p -and $p -notmatch 'YouTube key|refused the key|allowance') { & $say 'Videos: a channel' $p } }
    & $say 'Videos: the channels'' pictures' (& $get (& $get $res 'icons') 'problem')
}

# The background jobs whose end nobody else tells of; the others have their own Write-PantheonStepError.
$script:WatchedJobs = [ordered]@{ DataJob = 'Game data'; CatalogueJob = 'Catalogue'; ShopJob = 'Shop table'; NewsJob = 'News'; VideosJob = 'Videos'; OverframeJob = 'Overframe'; EeKindsJob = 'Line kinds of the log'; LedgerJob = 'Mission ledger after an import' }

function Update-PantheonProblemWatch {
    # Every pass of the loop, a few looks at values while nothing is wrong: the faults handed over (Pantheon.Faults.psm1),
    # each background job once when it has ended, what the ledger's job found wrong in Pantheon's own results, and the
    # stops of the whole process that no step was timed in.
    param($State)
    foreach ($f in @(Receive-PantheonFaults)) { Write-PantheonStepError -State $State -Step $f.step -Err $f.problem -About $f.about }
    if (-not $State.PSObject.Properties['JobsTold']) { $State | Add-Member -NotePropertyName JobsTold -NotePropertyValue @{} }
    foreach ($n in $script:WatchedJobs.Keys) {
        $j = $(if ($State.PSObject.Properties[$n]) { $State.$n } else { $null })
        if (-not $j -or -not $j.Handle.IsCompleted -or [object]::ReferenceEquals($State.JobsTold[$n], $j)) { continue }
        $State.JobsTold[$n] = $j
        # Without any network the outside reads fail, which says nothing about Pantheon.
        if (@('NewsJob', 'VideosJob', 'OverframeJob', 'ShopJob') -contains $n -and -not [System.Net.NetworkInformation.NetworkInterface]::GetIsNetworkAvailable()) { continue }
        foreach ($p in @(Get-PantheonJobProblems -Name $script:WatchedJobs[$n] -Job $j)) { if ($p) { Write-PantheonStepError -State $State -Step $p.step -Err $p.problem } }
    }
    foreach ($n in 'LedgerJob', 'EeJob') {
        $j = $(if ($State.PSObject.Properties[$n]) { $State.$n } else { $null })
        if (-not $j -or -not $j.Handle.IsCompleted -or -not $j.Box['selfCheck']) { continue }
        foreach ($f in @($j.Box['selfCheck'])) { Write-PantheonWrongResult -State $State -Step $f.step -Problem $f.problem -Detail $f.detail }
        $j.Box['selfCheck'] = $null
    }
    if ($State.Perf -and ('Pantheon.Pauses' -as [type])) {
        $c = [Pantheon.Pauses]::Count
        if ($c -ne [int]$State.Perf['pausesSeen']) {
            $new = [Math]::Min(120, $c - [int]$State.Perf['pausesSeen']); $State.Perf.pausesSeen = $c
            foreach ($p in @([Pantheon.Pauses]::Recent() | Select-Object -Last $new)) {
                # (a step that stalled ends no earlier than the pause in it, and is timed right after)
                if ($p.Ms -ge $script:StallMs -and ([long]$State.Perf['stallAt'] -lt $p.At - $p.Ms -or [long]$State.Perf['stallAt'] -gt $p.At + 60000)) { Add-PantheonStall -State $State -Step 'All of Pantheon' -Ms $p.Ms -Full $p.Gen2 }
            }
        }
    }
}

function Write-PantheonProblemLine {
    # (2026-12-26) One line of JSON at the end of problems\problems.jsonl: a failed step, or a start or a stop of Pantheon.
    # Until that day failed steps were only written to a hidden console and lost at the next start. Its fields: at (unix
    # ms), version, from (helper, or page for Pantheon's own window), step; and for a failed step problem (the message),
    # count (how many times so far), and where the caller had the error itself: type, where (file:line) and stack
    # (function file:line, the innermost first). type is also Pantheon.WrongResult (Pantheon.SelfCheck.psm1) or
    # Pantheon.Stall (Add-PantheonStall); those say in detail what the figures were, which stays on the PC: an error report
    # never holds it (Pantheon.ErrorReports.psm1). Folders of the player and account codes are taken out of the message
    # (Get-PantheonProblemText). helper\data-kinds.json limits the file at each start; one that passes 2 MB during a long
    # run loses its older half here. It never throws.
    param($Settings, [string]$Step, [string]$Text = '', [int]$Count = 0, $About = $null, [string]$From = 'helper')
    try {
        $dir = Join-Path ([string]$Settings.DataRoot) 'problems'
        if (-not [IO.Directory]::Exists($dir)) { [void][IO.Directory]::CreateDirectory($dir) }
        $file = Join-Path $dir 'problems.jsonl'
        $line = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); version = [string]$script:PantheonVersion; from = $From; step = $Step }
        if ($Text) { $line.problem = Get-PantheonProblemText -Text $Text }
        if ($Count -gt 0) { $line.count = $Count }
        if ($About) { foreach ($k in 'type', 'where', 'stack') { if ($About[$k]) { $line[$k] = [string]$About[$k] } }; if ($About['detail']) { $line.detail = Get-PantheonProblemText -Text ([string]$About['detail']) } }
        if ([IO.File]::Exists($file) -and (New-Object IO.FileInfo $file).Length -gt 2MB) {
            $all = [IO.File]::ReadAllText($file); $cut = $all.IndexOf("`n", [int]($all.Length / 2))
            [IO.File]::WriteAllText($file, $all.Substring($cut + 1), $script:Utf8NoBom)
        }
        # (2026-12-27) A line cut short (a full disk, a stop by force) is ended first: the next one was joined to it, and lost.
        $torn = $false
        if ([IO.File]::Exists($file)) {
            $f = [IO.File]::Open($file, 'Open', 'Read', 'ReadWrite')
            try { if ($f.Length) { [void]$f.Seek(-1, 'End'); $torn = $f.ReadByte() -ne 10 } } finally { $f.Dispose() }
        }
        [IO.File]::AppendAllText($file, $(if ($torn) { "`n" } else { '' }) + (ConvertTo-Json -InputObject $line -Compress) + "`n", $script:Utf8NoBom)
    } catch { }
}

function Get-PantheonProblemText {
    # A message as it may be kept in a file: the player's folder name and account codes taken out, at most 500 characters.
    param([string]$Text)
    $t = $Text -replace '(?i)([A-Z]:[\\/]+Users[\\/]+)[^\\/''":*?<>|]+', '$1...' -replace '(?i)\b[0-9a-f]{24,}\b', '<code>'
    if ($t.Length -gt 500) { $t = $t.Substring(0, 500) }
    return $t
}

function Write-PantheonProblemsAtStop {
    # At the helper's stop: the failed steps that came again since their last line, with their count, then the stop
    # itself. A start in problems\problems.jsonl with no stop before the next start is a Pantheon that ended by force.
    param($State)
    try { Update-PantheonProblemWatch -State $State } catch { Write-Verbose 'the last look at the problems failed' }
    try {
        if ($State.PSObject.Properties['StepErrors'] -and $State.StepErrors) {
            foreach ($e in @($State.StepErrors.Values | Where-Object { [int]$_.since -gt 0 })) { Write-PantheonProblemLine -Settings $State.Settings -Step $e.step -Text $e.message -Count $e.count -About $e.about -From $e.from; $e.since = 0 }
        }
    } catch { }
    Write-PantheonProblemLine -Settings $State.Settings -Step 'Pantheon stopped'
}

function Write-PantheonStepError {
    # (2026-12-23, the lead) A step of the helper's loop that failed: written to the log once per kind, then again
    # with how many times it came, at most every 10 minutes (a fault in a step that runs every tick wrote the same line
    # twice a second, and one kind of fault hid the others). A kind is the step and its message with numbers and quoted
    # paths folded (Ptah: a message with a changing number, time or id was a new kind every tick); the first full text
    # is kept. Kept in $State.StepErrors (/api/perf, and the loop's own check), at most 200 kinds; once full, one line
    # says so and a new kind is no longer written (the known ones are still counted).
    # (2026-12-26) What is written goes to problems\problems.jsonl too (Write-PantheonProblemLine). -Quiet: only there, for a
    # caller that writes its own line. -About: @{ type; where; stack; detail } from a caller that has only the text (the page,
    # a background job); of a kind that comes again the newest detail is written.
    param($State, [string]$Step, $Err, [switch]$Quiet, [string]$From = 'helper', $About = $null)
    $set = $(if ($State.PSObject.Properties['Settings']) { $State.Settings } else { $null })
    $msg = $(if ($Err -is [System.Management.Automation.ErrorRecord]) { [string]$Err.Exception.Message } else { [string]$Err })
    $where = $(if ($env:PANTHEON_DEBUG -and $Err -is [System.Management.Automation.ErrorRecord]) { ' | ' + (($Err.ScriptStackTrace -split "`n" | Select-Object -First 3) -join ' < ') } else { '' })
    if (-not $State.PSObject.Properties['StepErrors']) { $State | Add-Member -NotePropertyName StepErrors -NotePropertyValue $null }
    if ($null -eq $State.StepErrors) { $State.StepErrors = @{} }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $key = $Step + '|' + ($script:StepErrorPath.Replace($msg, '<path>') -replace '\d+', '#')
    $e = $State.StepErrors[$key]
    if ($null -eq $e) {
        if ($State.StepErrors.Count -ge 200) {
            if (-not $State.StepErrors.ContainsKey('|full')) { $State.StepErrors['|full'] = @{ step = '(the list)'; message = 'more than 200 kinds of failed step: new kinds are no longer written'; from = 'helper'; about = $null; count = 1; firstAt = $now; writtenAt = $now; since = 0 }; Write-Host 'Failed steps: more than 200 kinds; new kinds are no longer written (the known ones are still counted).' }
            else { $State.StepErrors['|full'].count++ }
            return
        }
        if (-not $Quiet) { Write-Host "${Step}: $msg$where" }
        if (-not $About) { $About = Get-PantheonProblemAbout -Err $Err }
        if ($set) { Write-PantheonProblemLine -Settings $set -Step $Step -Text $msg -Count 1 -About $About -From $From }
        $State.StepErrors[$key] = @{ step = $Step; message = $msg; from = $From; about = $About; count = 1; firstAt = $now; writtenAt = $now; since = 0 }
        return
    }
    $e.count++; $e.since++
    if ($About -and $About['detail'] -and $e.about) { $e.about['detail'] = $About['detail'] }
    if ($now - [long]$e.writtenAt -ge 600000) {
        if ($set) { Write-PantheonProblemLine -Settings $set -Step $Step -Text $e.message -Count $e.count -About $e.about -From $e.from }
        if (-not $Quiet) { Write-Host ("${Step}: $($e.message) (again: $($e.since) times in the last $([int](($now - [long]$e.writtenAt) / 60000)) min, $($e.count) in all)$where") }
        $e.writtenAt = $now; $e.since = 0
    }
}
# a quoted path in a message ('C:\...', "/Lotus/..."): folded with the numbers when a failed step's kind is told apart
$script:StepErrorPath = New-Object System.Text.RegularExpressions.Regex("(['""])[^'""]*[\\/][^'""]*\1", 'Compiled')

function Update-PantheonLiveWatch {
    # Plan 46 C1: follows EE.log every half second while EE.log reading is on (Pantheon.Live.psm1).
    param($State)
    $now = [Environment]::TickCount
    if ($State.Live -and [math]::Abs($now - $State.Live.checkedAt) -lt $(if ($State.PSObject.Properties['Calm'] -and $State.Calm -and $State.Calm.on) { 1900 } else { 450 })) { return }   # (2026-12-26) every 2 s while nothing is played (Test-PantheonCalm)
    # (2026-12-23) The settings after that check, not before it: the loop calls this on every pass (about 60 a second
    # in an idle helper), and each call read settings.json. Turned off, the reader is let go at the next look.
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).eelog -ne 'on') { $State.Live = $null; return }
    # (2026-12-14, the owner: "more resilient to freezing") The overlay's sign that the helper is alive: a ring not
    # refreshed while this is fresh was dropped on purpose; while this is old the helper is busy and the ring stays.
    if ($State.Overlay) {
        $State.Overlay.Box.Beat = [DateTime]::UtcNow
        # (2026-12-15) What the overlay's own thread could not do is told here (each different error once), and kept
        # for /api/perf.
        foreach ($oe in (Read-PantheonOverlayErrors -Overlay $State.Overlay)) {
            Write-PantheonStepError -State $State -Step 'Overlay' -Err $oe
            if ($State.PSObject.Properties['OverlayFaults']) {
                if (-not $State.OverlayFaults) { $State.OverlayFaults = New-Object System.Collections.ArrayList }
                if ($State.OverlayFaults.Count -lt 50) { [void]$State.OverlayFaults.Add(@{ at = (Get-PantheonNowMs); text = [string]$oe }) }
            }
        }
    }
    # (2026-12-15) How long since the last look (about half a second when nothing holds the helper up): /api/perf.
    if ($State.Live -and $State.Live.checkedAt -and -not ($State.PSObject.Properties['Calm'] -and $State.Calm -and $State.Calm.on)) { $gap = [int][math]::Min(600000.0, [math]::Abs([double]$now - [double]$State.Live.checkedAt)); Add-PantheonPerf -State $State -Name 'live: gap since the last look' -Ms $gap -SlowMs 1200 -Extra $(if ($gap -ge 1200) { @{ during = (Get-PantheonPerfDuring -State $State -Ms $gap -Most 12); start = [bool]($State.Live.activity -and $State.Live.activity.kind -eq 'mission' -and [math]::Abs((Get-PantheonNowMs) - [long]$State.Live.activity.startedAt) -lt 15000) } }) }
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
        } catch { Write-PantheonStepError -State $State -Step 'Warframe names' -Err $_ }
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
        } catch { Write-PantheonStepError -State $State -Step 'Weapon names' -Err $_ }
        # (2026-12-25) How many of each enemy type made count as kills, for the live kill counter.
        try { Set-PantheonLiveKillShares -Shares (Get-PantheonKillShares -Settings $State.Settings) } catch { Write-PantheonStepError -State $State -Step 'Kill shares' -Err $_ }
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
        } catch { Write-PantheonStepError -State $State -Step 'Node names' -Err $_ }
        # (2026-12-12, the owner's ask) The EE.log watcher, in dev builds only: it takes every line the live reader reads.
        # (2026-12-16, review) A Duviri recorder from before is let go of (its saves finished, its thread closed).
        if ($State.LogWatch -and $State.LogWatch['duviri'] -and (Get-Command Stop-PantheonDuviriRecorder -ErrorAction SilentlyContinue)) { try { Stop-PantheonDuviriRecorder -Rec $State.LogWatch['duviri'] } catch { } }
        $State.LogWatch = $null
        if (Test-PantheonDevBuild -Settings $State.Settings) {
            $State.Live.watchBuffer = New-PantheonLogWatchQueue   # (2026-12-18, helper memory) kept as UTF-8 until sorted
            try { $State.LogWatch = New-PantheonLogWatchState -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch') -CatalogPath (Join-Path $PSScriptRoot 'logwatch-catalog.json') }
            catch { Write-PantheonStepError -State $State -Step 'Log watcher' -Err $_; $State.Live.watchBuffer = $null }
            # (2026-12-25) The Portau card pictures, kept to measure the reader with (its own limits say how long); from tools\ too.
            $pkModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.PortauKeep.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $pkModule)) {
                try { Import-Module $pkModule -Force -DisableNameChecking; $State.LogWatch['portauKeep'] = New-PantheonPortauKeep -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch\portau') }
                catch { Write-PantheonStepError -State $State -Step 'Portau card pictures' -Err $_ }
            }
            # (2026-12-25) Copies of them set aside to measure with (portau-kept-...) go once the card reader is proven and they are 14 days old.
            $dcModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.DevClean.psm1'
            if (Test-Path -LiteralPath $dcModule) {
                try { Import-Module $dcModule -DisableNameChecking; [void](Clear-PantheonDevCaptures -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch')) }
                catch { Write-PantheonStepError -State $State -Step 'Old captures' -Err $_ }
            }
            # (2026-12-25) The vendor panels Pantheon was not sure of, likewise: old ones go now, new ones are the vendor
            # reader's to keep (Start-PantheonVendorReader -Keep).
            $vkModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.VendorKeep.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $vkModule)) {
                try { Import-Module $vkModule -Force -DisableNameChecking; $vkRoot = Join-Path $State.Settings.DataRoot 'dev-logwatch\vendor'; [void](New-PantheonVendorKeep -Root $vkRoot); $State.LogWatch['vendorKeep'] = @{ module = $vkModule; root = $vkRoot } }
                catch { Write-PantheonStepError -State $State -Step 'Vendor panel pictures' -Err $_ }
            }
            # (2026-12-25) The objective panel in missions with something to defend, kept for the health reader (how long: the module); from tools\ too.
            $nkModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.PanelKeep.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $nkModule)) {
                try { Import-Module $nkModule -Force -DisableNameChecking; $State.LogWatch['panelKeep'] = New-PantheonPanelKeep -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch\panels') }
                catch { Write-PantheonStepError -State $State -Step 'Objective panel pictures' -Err $_ }
            }
            # (2026-12-25) A few pictures of the corner minimap, likewise: the movement trail's reader keeps them.
            $ckModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.CornerKeep.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $ckModule)) {
                try { Import-Module $ckModule -Force -DisableNameChecking; $ckRoot = Join-Path $State.Settings.DataRoot 'dev-logwatch\corner'; [void](New-PantheonCornerKeep -Root $ckRoot); $State.LogWatch['cornerKeep'] = @{ module = $ckModule; root = $ckRoot } }
                catch { Write-PantheonStepError -State $State -Step 'Corner minimap pictures' -Err $_ }
            }
            # (2026-12-26) A few pictures for the readers never measured: reactant counts, the 1999 calendar, the Joker code.
            $skModule = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.ScreenKeep.psm1'
            if ($State.LogWatch -and (Test-Path -LiteralPath $skModule)) {
                try { Import-Module $skModule -Force -DisableNameChecking; $State.LogWatch['screenKeep'] = New-PantheonScreenKeep -Root (Join-Path $State.Settings.DataRoot 'dev-logwatch\screens') }
                catch { Write-PantheonStepError -State $State -Step 'Pictures for the screen readers' -Err $_ }
            }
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
                            $win = $(if (Import-PantheonLiveVision) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })
                            $bmp = $(if ($win -ne [IntPtr]::Zero) { [Pantheon.Vision]::CaptureWindow($win) } else { $null })
                            if ($bmp) { Start-PantheonDuviriDecreeRead -Rec $Rec -Shot $shot -Bitmap $bmp } else { Skip-PantheonDuviriDecreeShot -Rec $Rec -Shot $shot -NowMs $NowMs }
                        }
                        return $notes
                    }
                } catch { Write-PantheonStepError -State $State -Step 'Duviri roll recorder' -Err $_ }
            }
        }
    }
    $State.Live.checkedAt = $now
    $sw = [System.Diagnostics.Stopwatch]::StartNew(); $meter = Get-PantheonLoopMeter -State $State
    # (2026-12-23, the lead) Each step on its own: one that fails is written once (Write-PantheonStepError) and the
    # others still run, every tick. (A throw used to end the whole look: with the vendor prices on, a StrictMode slip
    # there stopped every tick before the boss bar, the panel, Portau and the squad were read.) A try costs nothing
    # while nothing fails.
    # (2026-12-27) A log read to its end that nothing was written to since is not read: the reading's own look at it (its
    # place, its size, its first bytes) made a third of a megabyte each time, twice a second.
    # (2026-12-28, the pauses at mission starts) A long piece of log, as a level's loading writes, was read a megabyte a look (0.5 to 1.1 s)
    # and then sorted for the watcher (0.6 s), with nothing else done meanwhile. Now each look reads a quarter of that for
    # 0.25 s at most and sorts for 0.15 s, and while lines are left the next look comes after 50 ms (Live.behind).
    $fromByte = [long]$State.Live.offset; $toSort = $(if ($null -ne $State.Live.watchBuffer) { [int]$State.Live.watchBuffer.Count } else { 0 })
    $word = $(if ($meter) { [Pantheon.LoopLook]::Log([string]$State.Live.path) } else { '' })
    if (-not $word -or $word -cne [string]$State.Live['lookWord'] -or [long]$State.Live.offset -ne [long]$State.Live.fileLength -or $State.Live['tradeDirty']) {
        try { [void](Update-PantheonLiveFile -Live $State.Live -MaxBytes 262144 -MaxMs 250); if ($State.Live) { $State.Live['lookWord'] = $word } } catch { Write-PantheonStepError -State $State -Step 'Live: reading the log' -Err $_ }
    }
    # (2026-12-23) a log line that threw was skipped and the rest read (Update-PantheonLiveFile): written here, once a kind
    if ($State.Live -and $State.Live['badLines'] -and $State.Live['badLines'].Count) { foreach ($bm in @($State.Live['badLines'])) { Write-PantheonStepError -State $State -Step 'Live: a log line skipped' -Err $bm }; $State.Live['badLines'].Clear() }
    if ($meter) { $meter.Step('live: reading the log', $sw) }   # (2026-12-27: each part by itself; they stood under one name, and a stall there could not be told)
    try { Save-PantheonDuviriSeen -State $State } catch { Write-PantheonStepError -State $State -Step 'Duviri seen' -Err $_ }
    if ($meter) { $meter.Step('live: the Duviri rounds seen', $sw) }
    try { Update-PantheonMissionTally -Settings $State.Settings -Live $State.Live -KillsOf { param($A, $At) Get-PantheonLiveKillRate -Activity $A -NowMs $At } -PausedOf { param($A) Get-PantheonLivePausedMs -Activity $A -From ([long]$A.startedAt) -To ([long]$A.endedAt) } } catch { Write-PantheonStepError -State $State -Step 'Live: the mission''s tally' -Err $_ }
    if ($meter) { $meter.Step('live: the mission''s tally', $sw) }
    try {
        Update-PantheonRadio -Settings $State.Settings -Live $State.Live -PicksOf { (Get-PantheonAlerts -Settings $State.Settings).picks.lines } -Tell { param($At, $Text) Add-PantheonLiveEvent -Live $State.Live -At $At -Kind 'radio' -Text $Text -Notify } -WordsOf { param($Id) Get-PantheonLearnedWords -State $State -Id $Id }
    } catch { Write-PantheonStepError -State $State -Step 'Live: the radio lines' -Err $_ }
    if ($meter) { $meter.Step('live: the radio lines', $sw) }
    try { [void](Save-PantheonFusions -Settings $State.Settings -Live $State.Live) } catch { Write-PantheonStepError -State $State -Step 'Live: the mods ranked up' -Err $_ }
    if ($meter) { $meter.Step('live: the mods ranked up', $sw) }
    try { Update-PantheonPortauResult -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the Portau result screen' -Err $_ }
    try { Update-PantheonPortauGames -Settings $State.Settings -Live $State.Live -StateOf { param($G) Get-PantheonPortauState -Game $G } } catch { Write-PantheonStepError -State $State -Step 'Live: the Portau game kept' -Err $_ }
    if ($meter) { $meter.Step('live: the Portau games', $sw) }
    try { Sync-PantheonLiveClues -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: clues' -Err $_ }
    if ($meter) { $meter.Step('live: clues', $sw) }
    if ($State.LogWatch) {
        # (2026-12-13) Each game launch's EE.log is mirrored before Warframe's next start writes over it.
        try { Update-PantheonLogWatchArchive -Watch $State.LogWatch -LogPath $State.Live.path -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) } catch { Write-PantheonStepError -State $State -Step 'Log mirror' -Err $_ }
        if ($meter) { $meter.Step('live: the log mirror', $sw) }
        try { Update-PantheonLogWatch -Watch $State.LogWatch -Live $State.Live -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) -MaxMs 150 }
        catch { Write-PantheonStepError -State $State -Step 'Log watcher' -Err $_ }
    }
    if ($meter) { $meter.Step('live: the log watcher', $sw) }
    # Behind only while this look got on: a log that is gone or can't be read is looked at as often as ever.
    $sortLeft = $(if ($State.LogWatch -and $null -ne $State.Live.watchBuffer) { [int]$State.Live.watchBuffer.Count } else { 0 })
    $State.Live['behind'] = ([long]$State.Live.offset -lt [long]$State.Live.fileLength -or $sortLeft -gt 0) -and ([long]$State.Live.offset -ne $fromByte -or $sortLeft -ne $toSort)
    # The next boss and Black Rain: a warning once their window opens (only once the log is read up to now).
    try { Update-PantheonLiveForecast -Live $State.Live -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) } catch { Write-PantheonStepError -State $State -Step 'Live: the forecast' -Err $_ }
    if ($meter) { $meter.Step('live: the forecast', $sw) }
    try { Update-PantheonOverlay -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the toasts' -Err $_ }
    if ($meter) { $meter.Step('live: the toasts', $sw) }
    try { Update-PantheonBossGauge -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the boss and Black Rain rings' -Err $_ }
    if ($meter) { $meter.Step('live: the boss and Black Rain rings', $sw) }
    # (2026-12-27) These draw only in a mission being played, and say so themselves; asked here once for all of them.
    $act = $State.Live.activity
    $playing = [bool]($act -and $act.kind -eq 'mission' -and $act.state -eq 'playing')
    if ($playing) { try { Update-PantheonSiphonRings -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the siphon rings' -Err $_ } }
    if ($meter) { $meter.Step('live: the siphon rings and the time left', $sw) }
    if ($playing -or $State.Joker) { try { Update-PantheonJoker -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the Joker look' -Err $_ } }   # (after one: its box and its listening ended)
    if ($meter) { $meter.Step('live: the Joker look', $sw) }
    if ($playing) {
        try { Update-PantheonBoosterColumn -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the booster column' -Err $_ }
        try { Update-PantheonHexOverrides -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the Hex Overrides' -Err $_ }
    }
    if ($meter) { $meter.Step('live: the booster column', $sw) }
    try { Update-PantheonCalendarOwned -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the 1999 calendar''s prizes' -Err $_ }
    if ($meter) { $meter.Step('live: the 1999 calendar''s prizes', $sw) }
    if ($playing) { try { Update-PantheonKillRate -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the kill rate' -Err $_ } }
    if ($meter) { $meter.Step('live: the kill rate', $sw) }
    try { Update-PantheonTrail -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the movement trail' -Err $_ }
    if ($meter) { $meter.Step('live: the movement trail', $sw) }
    try { Update-PantheonDuviriDecreeShots -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the Duviri decree pictures' -Err $_ }
    if ($meter) { $meter.Step('live: the Duviri decree pictures', $sw) }
    try { Update-PantheonRelicScreen -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the relic reward screen' -Err $_ }
    if ($meter) { $meter.Step('live: the relic reward screen', $sw) }
    try { Update-PantheonVendorPrices -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the vendor prices' -Err $_ }
    if ($meter) { $meter.Step('live: the vendor prices', $sw) }
    try { Update-PantheonDialogueLearning -State $State } catch { Write-PantheonStepError -State $State -Step 'Live: the dialogue lines' -Err $_ }
    if ($meter) { $meter.Step('live: the dialogue lines', $sw) }
    # (2026-12-23, the lead) a new longest game window picture over 250 ms: one line in the helper's log
    if ('Pantheon.Vision' -as [type]) { foreach ($pwNote in [Pantheon.Vision]::TakeLongestNotes()) { Write-Host $pwNote } }
    # (2026-12-23) The look at the game's picture, one group: which reads are due, the window, the one picture they
    # share. Each read of it is on its own below.
    try { Read-PantheonLiveGamePicture -State $State -Watch $sw } catch { Write-PantheonStepError -State $State -Step 'Live: the game picture' -Err $_ }
}

function Read-PantheonLiveGamePicture {
    param($State, $Watch)
    $sw = $Watch
    # (s59) The boss bar: only while the log says a boss is coming, alive or just killed, only with Warframe in
    # front, never with screen reading off. The frame is read in memory and thrown away at once.
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    # (2026-12-26) Not while the log so far is still being read, after a start: a mission "being played" there is long over, and
    # each of them had the menu of now looked at, and in a development build a picture of it kept as that mission's.
    if ([long]$State.Live.caughtUpAt -le 0) { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $boss = Test-PantheonLiveBossWindow -Live $State.Live -NowMs $nowMs
    # (s59) The objective panel: every 2 seconds in a mode whose panel numbers are read; every second while Kuva
    # siphons run (their health rings follow it).
    $sa = $State.Live.activity
    $siphonsUp = [bool]($sa -and $sa.Contains('siphonBars') -and $sa.siphonBars.Count)
    $panel = (Test-PantheonLivePanelWindow -Live $State.Live) -and (($nowMs - [long]$State.Live.panelLookAt) -ge $(if ($siphonsUp -or ($sa -and $sa.objective -and $sa.objective.mode -eq 'survival')) { 1000 } else { 2000 }))
    # (s59) The squad panel's reactant counts: every 2 seconds in a fissure with others.
    $squad = (Test-PantheonLiveSquadWindow -Live $State.Live) -and (($nowMs - [long]$State.Live.squadLookAt) -ge 2000)
    # (Portau's table has its own look, Update-PantheonPortauLook: a smaller picture, more often.)
    # (2026-12-25) In a development build a picture of the panel is kept now and then (tools\Pantheon.PanelKeep.psm1).
    $tokens = $null
    $keepPanel = [bool]($State.LogWatch -and $State.LogWatch['panelKeep'] -and (Test-PantheonPanelKeepDue -Keep $State.LogWatch['panelKeep'] -Activity $sa -NowMs $nowMs))
    # (2026-12-26, freezes) In a mode whose panel is read it waits for the next look that reads it (2 s at most), so that no picture
    # is read a second time only to be kept.
    if ($keepPanel -and -not $panel -and (Test-PantheonLivePanelWindow -Live $State.Live)) { $keepPanel = $false }
    # The same for the boss bar's place, read or not, while an Assassination's boss is up.
    $keepBar = [bool]($boss -and $State.LogWatch -and $State.LogWatch['panelKeep'] -and (Test-PantheonBossKeepDue -Keep $State.LogWatch['panelKeep'] -Activity $sa -NowMs $nowMs))
    if (-not $boss -and -not $panel -and -not $squad -and -not $keepPanel) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeWindow()
    if ($win -eq [IntPtr]::Zero) { return }   # no game window, or minimised: no look, and not counted as "no bar"
    $sw.Restart()
    $bmp = [Pantheon.Vision]::CaptureWindow($win)
    Add-PantheonPerf -State $State -Name 'live: taking a picture of the game' -Watch $sw
    if (-not $bmp) { return }
    # (2026-12-26) Each part is timed on its own (it was all 'live: reading the picture', which three times in an evening took over
    # 2 s with nothing to say which part it was).
    try {
        # each read of the shared picture on its own: one that fails leaves the others
        if ($boss) { try {
            $bar = [Pantheon.Vision]::ReadBossBar($bmp)
            Add-PantheonLiveBarSample -Live $State.Live -At $nowMs -Seen ([bool]$bar.Found) -Fill $bar.Fill -Grey ([bool]$bar.Invulnerable) -Shield $bar.Shield
            # (2026-12-14) The bar's last reading and colour, for an Assassination boss's health ring.
            if ($bar.Found -and $bar.Colour -and $bar.Fill -ge 0 -and $sa -and $sa.kind -eq 'mission') { [void](Update-PantheonLiveBossBar -Activity $sa -Fill ([double]$bar.Fill) -Colour ([string]$bar.Colour) -NowMs $nowMs) }
            Add-PantheonPerf -State $State -Name 'live: reading the boss bar' -Watch $sw
            if ($keepBar) { [void](Save-PantheonBossLook -Keep $State.LogWatch['panelKeep'] -Bitmap $bmp -Bar $bar -Activity $sa -NowMs $nowMs); Add-PantheonPerf -State $State -Name 'live: keeping a picture' -Watch $sw }
            # (2026-12-14, the owner: the plates ring "isn't counting right": not every mine in the log breaks one) A boss with
            # plates: the intact ones read off its bar.
            if ($sa -and $sa.Contains('assassinBoss') -and $sa['assassinBoss']['plates']) {
                $pl = [Pantheon.Vision]::ReadBossPlates($bmp, [int]$sa['assassinBoss']['plates'])
                if ($pl -ge 0) { $sa['bossPlates'] = @{ left = $pl; at = $nowMs } }
            }
        } catch { Write-PantheonStepError -State $State -Step 'Live: the boss bar' -Err $_ } }
        if ($panel) { try {
            $State.Live.panelLookAt = $nowMs
            # (2026-12-23) Pantheon's own boxes are no longer blanked out first: the picture is the game window's own
            # (PrintWindow), which never holds the overlay, so the game's text under a box is read too.
            $tokens = Read-PantheonLivePanelLook -Bitmap $bmp -Activity $State.Live.activity -Siphons:$siphonsUp -Hud ([Pantheon.HudPlace]::Of($bmp.Width, $bmp.Height))
            if ($null -ne $tokens) { Add-PantheonLivePanelSample -Live $State.Live -At $nowMs -Tokens $tokens }
            Add-PantheonPerf -State $State -Name 'live: reading the objective panel' -Watch $sw
        } catch { Write-PantheonStepError -State $State -Step 'Live: the objective panel' -Err $_ } }
        if ($keepPanel) { try {
            $seen = $(if ($panel -and $null -ne $tokens) { $tokens } else { Read-PantheonLivePanel -Bitmap $bmp -Tall -Hud ([Pantheon.HudPlace]::Of($bmp.Width, $bmp.Height)) })
            [void](Save-PantheonPanelLook -Keep $State.LogWatch['panelKeep'] -Bitmap $bmp -Tokens $seen -Activity $sa -NowMs $nowMs)
            Add-PantheonPerf -State $State -Name 'live: keeping a picture' -Watch $sw
        } catch { $State.LogWatch['panelKeep'].at = $nowMs; Write-PantheonStepError -State $State -Step 'Objective panel pictures' -Err $_ } }
        if ($squad) { try {
            $State.Live.squadLookAt = $nowMs
            $hud = [Pantheon.HudPlace]::Of($bmp.Width, $bmp.Height)   # where a picture of this shape has it
            $rows = Read-PantheonLiveSquad -Bitmap $bmp -Hud $hud
            # Own reactant from the ring around the panel's drop icon, where its place is known (Interception).
            $ring = $(if ($State.Live.activity.objective.mode -eq 'interception') { [Pantheon.Vision]::ReactantRing($bmp, $hud.X(70.5), 166) } else { -1 })
            if ($null -ne $rows) { Add-PantheonLiveSquadSample -Live $State.Live -At $nowMs -Rows $rows -Own $ring }
            if (@($rows).Count) { Save-PantheonScreenExample -State $State -Kind 'reactant' -Mission ([string]$State.Live.activity.startedAt) -Bitmap $bmp -Said (@($rows | ForEach-Object { $(if ($_.text) { $_.text } else { 'x' }) }) -join '_') }
        } catch { Write-PantheonStepError -State $State -Step 'Live: the squad panel' -Err $_ } }
    } finally { $bmp.Dispose(); Add-PantheonPerf -State $State -Name 'live: reading the squad panel and the rest' -Watch $sw }
}

function Test-PantheonPortauOn {
    # Whether a Portau game is on (the log says when): the loop then looks more often (Start-PantheonHelper).
    param($State)
    return [bool]($State.Live -and $State.Live.portau -and $State.Live.portau.on)
}

function Get-PantheonPortauLookGap {
    # (2026-12-25) How long until the next look at the table, in ms. It was 500 at best (the loop's own pass), so a card
    # took one to two seconds to be believed. Now 125 while something on the table has just changed and is being read,
    # 250 while the other side is to play (its card is what the player waits for), 400 on the player's own turn with
    # nothing moving. A look is one picture of the game window (about 22 ms, measured by the lead on 2026-12-23).
    param($Game, [long]$NowMs)
    if ($NowMs - [long]$Game['changedAt'] -lt 2000) { return 125 }
    if ($Game['screenTurn'] -eq $true) { return 400 }
    return 250
}

function Test-PantheonPortauHandsDue {
    # (2026-12-25) Whether this look reads the hands too, or only the board (about a quarter of the reading). A hand's
    # reads are at least 240 ms apart, so that one moment of a card in motion is not counted twice; with nothing moving
    # on the table, 480.
    param($Game, [long]$NowMs)
    return ($NowMs - [long]$Game['voteAt']) -ge $(if ($NowMs - [long]$Game['changedAt'] -lt 2000) { 240 } else { 480 })
}

function Update-PantheonPortauLook {
    # (2026-12-25) One look at the Portau table when it is due: only the part of the window the table is in is pictured
    # (Pantheon.Portau TablePart), read, and let go at once. With screen reading off, nothing is looked at.
    param($State)
    if (-not (Test-PantheonPortauOn -State $State)) {
        if ($State.Live -and [long]$State.Live.portauLookAt) { $State.Live.portauLookAt = [long]0; if ('Pantheon.Portau' -as [type]) { [Pantheon.Portau]::Release() } }
        return
    }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($nowMs - [long]$State.Live.portauLookAt -lt (Get-PantheonPortauLookGap -Game $State.Live.portau -NowMs $nowMs)) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.eelog -ne 'on' -or $user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $State.Live.portauLookAt = $nowMs
    $win = [Pantheon.Vision]::WarframeWindow()
    if ($win -eq [IntPtr]::Zero) { return }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $area = [Pantheon.Vision]::ClientArea($win)
    if ($area.IsEmpty) { return }
    # (2026-12-25) The whole table at every look, also when the hands are not read: the sign of whose turn it is lies beside them.
    $part = [Pantheon.Portau]::TablePart($area.Width, $area.Height, $true)
    $bmp = [Pantheon.Vision]::CaptureWindow($win, $part)
    # The window changed size in between, or the two disagree on its size (a scaled screen): the whole picture instead.
    if ($bmp -and ($bmp.Width -ne $part.Width -or $bmp.Height -ne $part.Height)) { $bmp.Dispose(); $bmp = [Pantheon.Vision]::CaptureWindow($win); if ($bmp) { $part = New-Object System.Drawing.Rectangle 0, 0, $bmp.Width, $bmp.Height; $area = $part } }
    Add-PantheonPerf -State $State -Name 'live: taking a picture of the Portau table' -Watch $sw
    if (-not $bmp) { return }
    try {
        Update-PantheonPortauAdvice -State $State -Bitmap $bmp -NowMs $nowMs -Window $win -Part $part -Area $area
        # (2026-12-25) In a development build the card strips worth a second look are kept (tools\Pantheon.PortauKeep.psm1).
        $g = $State.Live.portau
        if ($State.LogWatch -and $State.LogWatch['portauKeep'] -and $g['look'] -and $g['look'].at -eq $nowMs) {
            try { [void](Save-PantheonPortauLook -Keep $State.LogWatch['portauKeep'] -Bitmap $bmp -Part $part -Area $area -Reading $g['look'].read -HandsRead $g['look'].hands -Game $g -NowMs $nowMs) } catch { Write-PantheonStepError -State $State -Step 'Portau card pictures' -Err $_ }
        }
    }
    finally { $bmp.Dispose(); Add-PantheonPerf -State $State -Name 'live: the Portau advice' -Watch $sw }
}

function Update-PantheonPortauResult {
    # (2026-12-25, the owner: "Matches should save opponent's name as part of a record of who you played against") After a
    # game against a player: the names on the result screen, the only place the game shows them. Only the two small parts
    # with a name and its points are pictured, with screen reading on, read in the background and let go at once.
    # The rules and the reading: Pantheon.PortauGames.psm1.
    param($State)
    $live = $State.Live
    if (-not $live) { return }
    $stateOf = { param($G) Get-PantheonPortauState -Game $G }
    $known = @(if ($live.Contains('bodies') -and $live['bodies']) { $live['bodies'].Values })
    $job = $State.PortauResult
    if ($job) {
        if (-not $job.Handle.IsCompleted) { return }
        $State.PortauResult = $null
        try { [void]$job.Shell.EndInvoke($job.Handle) } catch { $job.Arg.error = $_.Exception.Message } finally { $job.Shell.Dispose() }
        if ($job.Arg.error) { Write-PantheonStepError -State $State -Step 'Portau''s result screen' -Err $job.Arg.error }
        $named = Add-PantheonPortauResultRead -Game $job.Game -Sides @($job.Arg.sides) -Self ([string]$live.self) -Known $known -StateOf $stateOf
        # (a rematch has begun meanwhile: the game before is kept again, with its name)
        if ($named -and -not [object]::ReferenceEquals($job.Game, $live.portau)) {
            if (-not $live['portauOver']) { $live['portauOver'] = New-Object System.Collections.ArrayList }
            [void]$live['portauOver'].Add($job.Game)
        }
    }
    $g = $live.portau
    if (-not $g) { return }
    if (-not $g.on -and $g['resultNames']) { [void](Add-PantheonPortauResultRead -Game $g -Self ([string]$live.self) -Known $known -StateOf $stateOf) }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not (Test-PantheonPortauResultDue -Game $g -NowMs $nowMs)) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.eelog -ne 'on' -or $user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = [Pantheon.Vision]::WarframeWindow()
    if ($win -eq [IntPtr]::Zero) { return }
    $area = [Pantheon.Vision]::ClientArea($win)
    if ($area.IsEmpty) { return }
    $g['resultLookAt'] = $nowMs; $g['resultLooks'] = [int]$g['resultLooks'] + 1
    $parts = [System.Drawing.Rectangle[]]@(Get-PantheonPortauResultParts -Width $area.Width -Height $area.Height | ForEach-Object { New-Object System.Drawing.Rectangle $_.X, $_.Y, $_.Width, $_.Height })
    $shots = @([Pantheon.Vision]::CaptureParts($win, $parts) | Where-Object { $_ })
    if ($shots.Count -ne 2) { foreach ($b in $shots) { $b.Dispose() }; return }
    $State.PortauResult = Start-PantheonPortauResultRead -Game $g -Bitmaps $shots
}

function Read-PantheonPortau {
    # (s59) The Portau table in one frame (board and both hands), or $null when the taught card shapes cannot be loaded.
    # Part, Area: which part of the window the picture is, and the window's size (none: the picture is the whole window).
    # Hands: read both hands too, not only the board. Game: the game on ($State.Live.portau), to know its cards again.
    param([System.Drawing.Bitmap]$Bitmap, $Part = $null, $Area = $null, [bool]$Hands = $true, $Game = $null)
    if ([Pantheon.Portau]::GlyphCount -eq 0) {
        if ($script:PortauGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'portau-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Portau]::SetGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [string[]]@($j.glyphs.kind))
            # (2026-12-25) The network for the corners; without it the nearest taught corner decides alone, as before.
            try {
                $net = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'portau-net.json') -Raw | ConvertFrom-Json
                [Pantheon.Portau]::ClearNets()
                foreach ($n in $net.nets) { [Pantheon.Portau]::AddNet([string[]]@($net.ranks), $n.w1, $n.s1, [double[]]@($n.b1), $n.w2, $n.s2, [double[]]@($n.b2)) }
            } catch { [Pantheon.Portau]::ClearNets(); Write-Host "Portau's corner network: $($_.Exception.Message)" }
        } catch { $script:PortauGlyphsFailed = $true; return $null }
    }
    if ($null -eq $Part) { return [Pantheon.Portau]::Read($Bitmap) }
    $r = [Pantheon.Portau]::Read($Bitmap, $Part.X, $Part.Y, $Area.Width, $Area.Height, $Hands)
    # (2026-12-25) In a game each card is set against the looks before it (Portau.Remember): one bad look does not change it.
    if ($Game -and $Hands) {
        if ([long]$Game['cardsFor'] -ne [long]$Game.startedAt) { [Pantheon.Portau]::Forget(); $Game['cardsFor'] = [long]$Game.startedAt }
        [Pantheon.Portau]::Remember($r)
    }
    return $r
}

function Update-PantheonPortauSuits {
    # (2026-12-25) The suits of a settled hand, by place, in $g['mineSuits'] or $g['theirSuits']: 'moon', 'leaf', 'star',
    # 'clover' or '?'. For the look of the table drawn in Pantheon only: suits score nothing, and the advice never sees them.
    # Of a side's last three looks with this many cards, two must give the same suit at a place, with the card settled there;
    # without that the suit known for the same card at the same place stays.
    param($Game, [string]$Side, [object[]]$Cards, [object[]]$Hand)
    $g = $Game; $readsKey = "$($Side)SuitReads"; $key = "$($Side)Suits"; $forKey = "$($Side)SuitsFor"
    if ($null -eq $g[$readsKey]) { $g[$readsKey] = New-Object System.Collections.ArrayList }
    $read = @($Cards | Where-Object { $null -ne $_ } | ForEach-Object { "$($_.Rank) $(if ($_.PSObject.Properties['Suit']) { $_.Suit } else { '?' })" })
    [void]$g[$readsKey].Add($read); while ($g[$readsKey].Count -gt 3) { $g[$readsKey].RemoveAt(0) }
    $was = @($g[$key]); $for = @($g[$forKey]); $same = $for.Count -eq $Hand.Count
    $out = @(for ($i = 0; $i -lt $Hand.Count; $i++) {
        $said = '?'
        foreach ($s in 'moon', 'leaf', 'star', 'clover') {
            $n = 0; foreach ($h in $g[$readsKey]) { if (@($h).Count -eq $Hand.Count -and @($h)[$i] -ceq "$($Hand[$i]) $s") { $n++ } }
            if ($n -ge 2) { $said = $s }
        }
        if ($said -eq '?' -and $same -and [string]$for[$i] -ceq [string]$Hand[$i] -and $was.Count -eq $Hand.Count) { $said = [string]$was[$i] }
        $said
    })
    $g[$key] = $out; $g[$forKey] = @($Hand)
}

function Update-PantheonPortauAdvice {
    # (s59) Reads the Portau table, and when the same reading holds for a moment (a card in motion reads wrong), works
    # out the advice for the turn (app/js/engine/portau.js) and shows it over the game. The screen gives the board, the
    # hands, the first card (which the log does not name) and whose turn it is; the log gives who started and which
    # card went where. The game writes its log in bursts, up to a turn or two behind the table (the owner's game of
    # 2026-12-11), so the turn is counted from the screen: one card placed on the board, or one Joker there taken
    # back, ends a turn. A card in the hand that was not there when the player's turn began was drawn this turn by a
    # trade, and cannot be traded again this turn.
    # (2026-12-25) What counts is how long a reading has held, not how many looks it took (the looks come 125 to 400 ms
    # apart now). The other side's card is acted on as soon as the board holds: it does not change the player's hand.
    param($State, [System.Drawing.Bitmap]$Bitmap, [long]$NowMs, [IntPtr]$Window, $Part = $null, $Area = $null)
    $g = $State.Live.portau
    $handsDue = Test-PantheonPortauHandsDue -Game $g -NowMs $NowMs
    $r = $(if ($null -eq $Part) { Read-PantheonPortau -Bitmap $Bitmap } else { Read-PantheonPortau -Bitmap $Bitmap -Part $Part -Area $Area -Hands $handsDue -Game $g })
    if ($null -eq $r) { return }
    $g['look'] = @{ at = $NowMs; read = $r; hands = $handsDue }
    $mine = @($r.Mine | ForEach-Object { $_.Rank }); $theirs = @($r.Theirs | ForEach-Object { $_.Rank })
    # (2026-12-25, the owner: "it's very clear who's turn it is by the indicator in the profile pictures on the left") Whose
    # turn the game itself shows (Portau.Turn: 1 this side, -1 the other, 0 not seen), taken at its second look in a row.
    # $shown: 1 or -1 while it is known (a look without it carries the last one for 1.5 seconds), else 0, and then the
    # turns are counted from the cards alone, as before.
    $tn = $(if ($r.PSObject.Properties['Turn']) { [int]$r.Turn } else { 0 })
    if ($tn) {
        if ($tn -eq [int]$g['turnRaw']) { $g['turnShown'] = $tn; $g['turnShownAt'] = $NowMs } else { $g['turnRaw'] = $tn; $g['changedAt'] = $NowMs }
    }
    $shown = $(if ([int]$g['turnShown'] -and $NowMs - [long]$g['turnShownAt'] -le 1500) { [int]$g['turnShown'] } else { 0 })
    if ($shown -and -not $g.first -and -not @($g.moves).Count -and [int]$g.screenFilled -le 1) { $g.first = $(if ($shown -gt 0) { 'me' } else { 'them' }) }
    # No table for two minutes: the game was left without the log saying so (and no new place loaded to tell it).
    if (-not $handsDue) { } elseif ($mine.Count) { $g.tableAt = $NowMs } elseif ($NowMs - [Math]::Max([long]$g.tableAt, [long]$g.startedAt) -gt 120000) { $g.on = $false; $g.endedAt = $NowMs; $g.outcome = 'left'; return }
    # (2026-12-20, the coach review) The board is steady when it reads the same for 300 ms (at least two looks); each hand settles by its
    # own vote below. One steadiness for all three (board, own hand, the other side's) stopped everything at the casino's
    # own table: the other side's hand read differently every frame, so the own hand was never stored (a whole game of
    # "Reading the table..." until the turn clock ran out, or a hand two turns old kept for 35 seconds).
    $key = $r.Board -join ','
    if ($key -ne $g.lastKey) { $g['keyAt'] = $NowMs; $g['changedAt'] = $NowMs }
    $steady = $key -eq $g.lastKey -and $NowMs - [long]$g['keyAt'] -ge 300
    $g.lastKey = $key
    if (-not $g.ContainsKey('slots')) { $g.slots = @(0..12 | ForEach-Object { @{ state = ''; joker = 0; real = 0; new = $false; taken = $false; jokerAt = [long]0; realAt = [long]0 } }); $g.placed = 0 }
    if (-not $g.ContainsKey('mineReads')) {
        $g.mineReads = New-Object System.Collections.ArrayList; $g.theirReads = New-Object System.Collections.ArrayList
        $g.mineSureAt = [long]0; $g.boardAt = [long]0; $g.handHist = New-Object System.Collections.ArrayList; $g.movesLearned = 0; $g.alias = @{}
        $g.mineRaw = $null; $g.placedSeen = 0
        $g['voteAt'] = [long]0; $g['seen'] = New-Object System.Collections.ArrayList; $g['seenBase'] = 0
    }
    # A hand's vote over its last three reads (Test-PantheonPortauHandsDue): the count of cards once two of them agree on it; then at each place the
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
    $mineVote = $null; $theirVote = $null
    if ($handsDue) {
        $g['voteAt'] = $NowMs
        if ($null -ne $g.mineRaw -and (@($mine) -join ',') -ne (@($g.mineRaw) -join ',')) { $g['changedAt'] = $NowMs }
        [void]$g.mineReads.Add(@($mine)); while ($g.mineReads.Count -gt 3) { $g.mineReads.RemoveAt(0) }
        [void]$g.theirReads.Add(@($theirs)); while ($g.theirReads.Count -gt 3) { $g.theirReads.RemoveAt(0) }
        $mineVote = & $vote $g.mineReads $g.mineRaw
        $theirVote = & $vote $g.theirReads $g.theirs
    }
    if ($null -ne $theirVote) { $g.theirs = $theirVote.hand; Update-PantheonPortauSuits -Game $g -Side 'their' -Cards @($r.Theirs) -Hand @($theirVote.hand) }
    if ($null -ne $mineVote) { Update-PantheonPortauSuits -Game $g -Side 'mine' -Cards @($r.Mine) -Hand @($mineVote.hand) }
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
        # (2026-12-25) The card played was read as itself in that hand: another card's misread went with it, and says
        # nothing about X. (It taught "Q is 2" from a 2 played while the Q beside it read as "?" for a moment, and the
        # advice was for a hand with a 2 in it from then on.)
        if ($x -ne [string]$mv.card -and @($before.mine) -contains [string]$mv.card) { continue }
        # (2026-12-25, the owner's game 6) Only a Jack and a Joker are ever taken for one another this way, both beginning
        # with a J. Any other pair is a card that could not be read for a moment: a Joker played from "?,A,9,3" taught
        # "A is a Joker", and both Aces drawn later were advised as Jokers.
        if ($x -ne [string]$mv.card -and -not (@('J', 'JK') -contains $x -and @('J', 'JK') -contains [string]$mv.card)) { continue }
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
        $filled = 0; $fresh = @(); $was = [int]$g.screenFilled
        for ($i = 0; $i -lt 13; $i++) {
            $sl = $g.slots[$i]; $now = $r.Board[$i]
            if ($now -eq 'joker') { if (-not $sl.joker) { $sl.jokerAt = $NowMs }; $sl.joker++; $sl.real = 0 } elseif ($now -eq 'card') { if (-not $sl.real) { $sl['realAt'] = $NowMs }; $sl.real++; $sl.joker = 0 } else { $sl.joker = 0; $sl.real = 0 }
            if ($now -eq '') { if (-not [long]$sl['bareAt']) { $sl['bareAt'] = $NowMs } } else { $sl['bareAt'] = [long]0 }
            # (2026-12-25, the owner's game) A card held over a slot looks like one put down, and was counted as one: the coach
            # then had the turn wrong for 21 seconds. While the game still shows the turn of the side that is to play, the
            # slot is not taken yet, unless the log names the card or it has lain there 8 seconds.
            if ($sl.state -eq '' -and $now -ne '' -and $shown -and $was -gt 0 -and $shown -eq [int]$g['turnCount'] -and @($g.moves | Where-Object { $_.slot -eq $i }).Count -eq 0) {
                if (-not [long]$sl['overAt']) { $sl['overAt'] = $NowMs }
                if ($NowMs - [long]$sl['overAt'] -lt 8000) { continue }
            }
            $sl['overAt'] = [long]0
            # One counted all the same goes again when the slot is seen empty for a second and the log does not name it.
            # (2026-12-25) Not once the board was full and the table is gone from the screen: the game is over, and the result's
            # screen, which reads as empty slots, brought the advice back.
            if ($sl.state -ne '' -and $now -eq '' -and $i -ne $g.start -and ($was -lt 13 -or $tn -or $mine.Count) -and $NowMs - [long]$sl['bareAt'] -ge 1000 -and @($g.moves | Where-Object { $_.slot -eq $i }).Count -eq 0) {
                $sl.state = ''; $sl.new = $false; $sl.joker = 0; $sl.real = 0
                for ($q = $g['seen'].Count - 1; $q -ge 0; $q--) { if ($g['seen'][$q].slot -eq $i) { $g['seen'].RemoveAt($q); break } }
                $g.boardAt = $NowMs
            }
            if ($sl.state -eq '' -and $now -ne '') { $sl.state = 'card'; $sl.new = $true; $fresh += $i; if ($was -gt 0) { [void]$g['seen'].Add(@{ slot = $i; take = $false }) } }
            # A card just placed glows, and for a moment its face reads as a Joker's: the reads must span two seconds.
            if ($sl.state -eq 'card' -and $sl.new -and $sl.joker -ge 3 -and $NowMs - [long]$sl.jokerAt -ge 2000) { $sl.state = 'joker' }
            $real = $sl.real -ge 3 -and $NowMs - [long]$sl['realAt'] -ge 1000
            if ($sl.state -eq 'card' -and $real) { $sl.new = $false }
            if ($sl.state -eq 'joker' -and $real) { $sl.state = 'card'; $sl.new = $false; $sl.taken = $true; $g.placed++; $fresh += $i; [void]$g['seen'].Add(@{ slot = $i; take = $true }) }
            if ($sl.state -ne '') { $filled++ }
        }
        # A card down since the own hand was last read in full: the hand on record is from before it (fix 6 below).
        # (The first card, there when the game starts, is not one.)
        # (2026-12-25) Only a card this side put down changes its hand. When the other side alone has put one down, the hand
        # on record stands and the advice comes at once (it waited over a second to read the same four cards again).
        if (($was -gt 0 -and $filled -gt $was) -or [int]$g.placed -gt [int]$g.placedSeen) {
            if ($g.screenTurn -eq $false -and $fresh.Count -eq 1) {
                # The other side's hand has lost that card, or a Joker, and draws a new one, not known until it is read.
                $hand = [System.Collections.ArrayList]@($g.theirs); $k = $hand.IndexOf($script:PortauRankNames[$fresh[0]]); if ($k -lt 0) { $k = $hand.IndexOf('JK') }
                if ($k -ge 0) { $hand[$k] = '?'; $g.theirs = @($hand); $g.theirReads.Clear() }
            } else { $g.boardAt = $NowMs }
        }
        if ($was -eq 0 -and $filled -gt 1) { $g['seenBase'] = $filled - 1 }   # joined in the middle of a game
        $g.screenFilled = $filled; $g.placedSeen = [int]$g.placed
    }
    $st = Get-PantheonPortauState -Game $g
    # A card going down: the frame shows a slot filled that neither a steady reading nor the log knows yet. The turn and
    # the hands are from steady readings, which wait for the draw that follows to finish, so for a few seconds they are
    # from before the play: the advice then was for a turn already over ('trade the J' with the J just played, the
    # owner's game of 2026-12-11). Wait for the table instead, at most 6 seconds (a reading that never steadies).
    $landing = @(0..12 | Where-Object { $r.Board[$_] -and -not $g.slots[$_].state -and -not $st.board[$_] }).Count -gt 0
    # (2026-12-25) A card in the air (over a slot, or gone from the hand with nothing down) while the game shows the same
    # side's turn: nothing has happened yet, and the advice stands as it was, for 15 seconds at most.
    $air = $shown -and $shown -eq [int]$g['turnCount'] -and @($g['lines']).Count -and ($landing -or ($shown -gt 0 -and $handsDue -and $mine.Count -lt @($g['fullHand']).Count))
    if ($handsDue -and $mine.Count -ge 4) { $g['fullHand'] = @($mine) }
    if ($air) { if (-not [long]$g['airAt']) { $g['airAt'] = $NowMs } } elseif ($handsDue) { $g['airAt'] = [long]0 }
    if ([long]$g['airAt'] -and $shown -eq [int]$g['turnCount'] -and $NowMs - [long]$g['airAt'] -lt 15000) { Show-PantheonPortauPanel -State $State -Lines $g['lines'] -Window $Window; return }
    if ($landing) { if (-not $g.landingAt) { $g.landingAt = $NowMs } } else { $g.landingAt = 0 }
    if ($landing -and $NowMs - [long]$g.landingAt -lt 6000) {
        $g['changedAt'] = $NowMs
        $score = $(if ($g.panelScore) { $g.panelScore } else { '' })
        Show-PantheonPortauPanel -State $State -Lines @("Portau  $score", 'A card is going down: waiting for the table...') -Window $Window
        return
    }
    # Whose turn: who started (the log names it at once, with the game's settings), then one turn per placement seen
    # and one per 'Trade all & end turn' (the log's DISCARD_CARD).
    # (2026-12-25) The game's own sign decides when it is seen. Where the count disagrees with it for 0.7 seconds, a side
    # has traded all and ended its turn, which the log tells 8 seconds late at the median (up to 33): one turn more.
    $count = {
        $n = [Math]::Max([Math]::Max(0, [int]$g.screenFilled - 1) + [int]$g.placed + [Math]::Max([int]$g.passes, @($g['passMarks']).Count), @($g.moves).Count + [int]$g.passes)
        @($n, $(if (($n % 2 -eq 0) -eq ($g.first -eq 'me')) { 1 } else { -1 }))
    }
    if ($null -eq $g['passMarks']) { $g['passMarks'] = @() }
    $turns, $g['turnCount'] = & $count
    if ($shown -and $shown -ne $g['turnCount']) {
        if (-not [long]$g['offAt']) { $g['offAt'] = $NowMs }
        elseif ($NowMs - [long]$g['offAt'] -ge 700) {
            $g['offAt'] = [long]0; $had = $g['passMarks']
            # A pass counted here that the log, caught up by now, does not have is taken back first.
            if (@($had).Count -gt [int]$g.passes) { $g['passMarks'] = @($had | Select-Object -First ([int]$g.passes)); $turns, $g['turnCount'] = & $count }
            if ($shown -ne $g['turnCount'] -or @($g.moves).Count + [int]$g.passes -lt $turns) {
                $g['passMarks'] = @($had); while (@($g['passMarks']).Count -lt [int]$g.passes) { $g['passMarks'] += -1 }
                $g['passMarks'] += $g['seen'].Count; $turns, $g['turnCount'] = & $count
            }
        }
    } else { $g['offAt'] = [long]0 }
    $myTurn = $(if ($shown) { $shown -gt 0 } else { $g['turnCount'] -gt 0 })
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
        elseif ($st.board[$_] -and $sl.state -ne 'card') { $st.board[$_] } elseif ($sl.state) { $sl.state } elseif ($r.Board[$_] -and -not [long]$sl['overAt']) { $r.Board[$_] } else { $null } })
    $g.screenBoard = $board; $g.screenTurn = $myTurn
    $req = [ordered]@{ board = $board; mine = @($g.mine); theirs = @($g.theirs); myTurn = $myTurn; locked = $locked; house = [bool]$g['house'] }
    # The scores, for the trades (the game refuses one at 0 points): from the log once it has caught up, and 0 for a
    # side that has not played yet.
    # (2026-12-25) Until the log has caught up, about what they are: the log's scores and what the cards seen going down
    # since score (nearScore: a trade the log has not told is not in it, so it never decides whether a trade can be paid).
    $near = @{ me = [int]$st.me; them = [int]$st.them }; $nb = @($st.board); $logged = @($g.moves).Count + [int]$g.passes
    for ($k = [Math]::Max(0, @($g.moves).Count - [int]$g['seenBase']); $k -lt $g['seen'].Count; $k++) {
        for ($q = [int]$g.passes; $q -lt @($g['passMarks']).Count; $q++) { if ($g['passMarks'][$q] -eq $k) { $logged++ } }   # a turn ended with no card, before this one
        $sn = $g['seen'][$k]
        $side = $(if (($logged % 2 -eq 0) -eq ($g.first -eq 'me')) { 'me' } else { 'them' }); $logged++
        if (-not $sn.take -and -not $nb[$sn.slot]) { $near[$side] += [int](Get-PantheonPortauPoints -Board $nb -Slot $sn.slot) }
        $nb[$sn.slot] = 'card'
    }
    $req.nearScore = $near.me; $req.nearTheirScore = $near.them
    if (@($g.moves).Count + [int]$g.passes -ge $turns) { $req.score = [int]$st.me; $req.theirScore = [int]$st.them }
    elseif ($turns -le 1) {
        if ($g.first -eq 'me') { $req.theirScore = 0; if ($turns -eq 0) { $req.score = 0 } } elseif ($g.first) { $req.score = 0 }
    }
    $json = $req | ConvertTo-Json -Compress -Depth 3
    # (2026-12-23, the lead; Forseti found it) The table is marked as advised only after a good run: it was marked before
    # the run, so a run that failed left no advice until the table changed. After a failed run the same table is tried
    # again 2 seconds later, 3 runs at most, and each failure is a failed step (Write-PantheonStepError, /api/perf).
    if ($json -ne $g.adviceFor) {
        $fail = $g['adviceFail']
        if ($fail -and $fail.for -ne $json) { $fail = $null; $g['adviceFail'] = $null }
        if (-not $fail -or ([int]$fail.tries -lt 3 -and $NowMs - [long]$fail.at -ge 2000)) {
            try {
                # (2026-12-25) The limit is far above what it takes (under 10 MB, measured): Windows' engine can end the whole
                # process at its limit, which no catch stops, so what keeps this safe is advice that needs little memory.
                $out = Invoke-PantheonEngine -AppRoot $State.Settings.AppRoot -Files @('portau') -Globals @{ portauState = $json } -Script 'var s = JSON.parse(portauState); s.budgetMs = 250; JSON.stringify(PantheonPortau.advise(s))' -MaxMegabytes 128
                $a = $out | ConvertFrom-Json
                $g.advice = @($a.lines) + @($a.notes | Select-Object -First 1)
                $g['marks'] = $(if ($a.PSObject.Properties['marks']) { $a.marks })   # the same advice for the cards themselves (portau.js, advise), or $null
                $g.adviceFor = $json; $g['adviceFail'] = $null
            } catch {
                $tries = $(if ($fail) { [int]$fail.tries + 1 } else { 1 })
                $g['adviceFail'] = @{ for = $json; tries = $tries; at = $NowMs }; $g['marks'] = $null
                $g.advice = $(if ($tries -ge 3) { @('No advice for this table: Pantheon could not work it out.') } else { @() })
                Write-PantheonStepError -State $State -Step 'Portau advice' -Err $_
            }
        }
    }
    # The score from the log, once the log has caught up with the table.
    $score = $(if (@($g.moves).Count + [int]$g.passes -ge $turns) { "$($st.me) - $($st.them)" } else { "about $($near.me) - $($near.them)" })
    $g.panelScore = $score
    $lines = @("Portau  $score") + @($g.advice)
    if (-not @($g.mine).Count) { $lines = @("Portau  $score", 'Reading the table...') }
    # (2026-12-20, fix 6 of the coach review) On this side's turn, once a card has gone down, no advice until the own hand
    # has been read in full since (two reads at least a second after the board settled): the advice from the hand before
    # it was "no card can be placed: trade all & end turn" with two Jokers in hand.
    elseif ($myTurn -and [long]$g.boardAt -gt 0 -and [long]$g.mineSureAt -lt [long]$g.boardAt + 1000) { $lines = @("Portau  $score", 'Reading your hand...') }
    $g['lines'] = $lines
    Add-PantheonPortauLook -Game $g -NowMs $NowMs   # (2026-12-25) both hands and the advice, for the game's replay (Pantheon.PortauGames.psm1)
    # (2026-12-25) The cards the advice shown is about, marked over the game too; none while it is still being worked out.
    $cards = $null
    if ($json -eq $g.adviceFor -and $lines.Count -gt 1 -and $lines[1] -notlike 'Reading *') {
        $size = $(if ($null -ne $Area) { $Area } elseif ($null -ne $Bitmap) { $Bitmap } else { @{ Width = 0; Height = 0 } })   # (no size: no marks)
        $cards = Get-PantheonPortauCardMarks -Game $g -Reading $r -HandsRead $handsDue -Width $size.Width -Height $size.Height -NowMs $NowMs
    }
    Show-PantheonPortauPanel -State $State -Lines $lines -Window $Window -Cards $cards
}
function Show-PantheonPortauPanel {
    # (s59) The advice box over the game (Pantheon.Overlay.psm1), with the same switch as the toasts (liveOverlay).
    # Cards: the marks on the cards (Get-PantheonPortauCardMarks); none given takes them away, as while a card is moving.
    param($State, [string[]]$Lines, [IntPtr]$Window, $Cards = $null)
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($Window)
    $State.Overlay.Box.Panel = $Lines
    $State.Overlay.Box.PanelAt = [DateTime]::UtcNow
    $State.Overlay.Box.Cards = $Cards
    $State.Overlay.Box.CardsAt = [DateTime]::UtcNow
}

# (2026-12-23, the owner: "users tab out from warframe a lot and they want their companion app to keep working", and
# for the overlay: "Show everything") The game's own window is read whether or not it is in front (Vision.WarframeWindow,
# PrintWindow), and the whole overlay shows at its place over the game's window whenever that window is open and not
# minimised, also while other programs are over it. Minimised or closed: no window here, so nothing is updated and each
# piece hides once its own time runs out. Every overlay step asks here.
function Get-PantheonOverlayWindow {
    return [Pantheon.Vision]::WarframeWindow()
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
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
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
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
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

$script:VendorScreenFailed = $false   # (2026-12-23) set first: under StrictMode it was read before it was ever set
function Import-PantheonVendorScreen {
    # (2026-12-22) The vendor price reader's crop and watch (PantheonVendor.cs), compiled the first time it is needed.
    if ('Pantheon.VendorScreen' -as [type]) { return $true }
    if ($script:VendorScreenFailed -or -not (Wait-PantheonCodeAhead -Part 'vendor')) { return $false }
    if ('Pantheon.VendorScreen' -as [type]) { return $true }
    try { [void](& $script:AddPlayCode $PSScriptRoot @{ vendor = $script:PlayCode.vendor }); return $true } catch { $script:VendorScreenFailed = $true; Write-Host "Vendor prices: the screen reader did not load: $($_.Exception.Message)"; return $false }
}

function Get-PantheonVendorDoubt {
    # Why a kept reading is unsure, but only what is a fault of the reading: not a currency shown as an icon or a quantity,
    # which the page settles from the price lists and the inventory.
    param($Reading)
    if (-not $Reading.uncertain) { return }
    $why = @(@($Reading.flags) | Where-Object { $_ -match 'differ|no look saw every cost|^item not recognised|name is as near|changed before|may be incomplete|dropped|^no cost read|^price line not|^(a|the) cost .*was not read' })
    foreach ($c in @($Reading.costs)) { if ($c -and $c.uncertain) { $why += @(@($c.why) | Where-Object { $_ -and $_ -notmatch 'currency|icon|once so far' }) } }
    return @($why | Select-Object -Unique)
}

function Import-PantheonDialogue {
    # (2026-12-27) The dialogue lines' ear, matcher and book (four C# files that go together), compiled the first time.
    if ('Pantheon.DialogueBook' -as [type]) { return $true }
    if ($script:DialogueFailed -or -not (Wait-PantheonCodeAhead -Part 'dialogue' -NoWait)) { return $false }
    if ('Pantheon.DialogueBook' -as [type]) { return $true }
    try {
        $code = @(foreach ($f in 'PantheonVoice.cs', 'PantheonVoiceListen.cs', 'PantheonPressCue.cs', 'PantheonPickupCue.cs', 'PantheonDialogue.cs') { Join-Path $PSScriptRoot $f })
        if ($PSVersionTable.PSVersion.Major -le 5) { Add-Type -Path $code -ReferencedAssemblies System.Core } else { Add-Type -Path $code }   # (newer PowerShell, in the cloud tests, has it by itself)
        return $true
    } catch { $script:DialogueFailed = $true; Write-Host "Dialogue lines: they can't be learned: $($_.Exception.Message)"; return $false }
}

function Get-PantheonDialogueState {
    # What this PC has learned of the dialogue lines, read from its file the first time. $null where it isn't learned: any
    # copy but the maintainer's own development folder (the owner: "Yes, on my PC only").
    param($State)
    if (-not $State.PSObject.Properties['Dialogue']) { $State | Add-Member -NotePropertyName Dialogue -NotePropertyValue @{ dev = [bool](Test-PantheonOwnerBuild -Settings $State.Settings); d = $null } }
    if (-not $State.Dialogue.dev) { return $null }
    if (-not $State.Dialogue.d) { if (-not (Import-PantheonDialogue)) { return $null }; $State.Dialogue.d = New-PantheonDialogue -Settings $State.Settings }
    return $State.Dialogue.d
}

function Get-PantheonLearnedWords {
    # (2026-12-28) The spoken words of a radio line, where this PC learned them for sure or the player confirmed them; else ''.
    # Nothing in a player's build: Get-PantheonDialogueState gives none there.
    param($State, [string]$Id)
    $d = Get-PantheonDialogueState -State $State
    if (-not $d) { return '' }
    $l = $d.Book.Get($Id)
    if ($l -and $l.Words -and ($l.Answer -in 'right', 'fixed' -or (-not $l.Answer -and $l.Sure -ge 90))) { return [string]$l.Words }
    return ''
}

function Update-PantheonDialogueLearning {
    # (2026-12-27) Dialogue lines learned while a mission is played (Pantheon.Dialogue.psm1): what the log named, the box on the
    # screen and Warframe's own sound. Nothing outside missions, and nothing in a player's build.
    param($State)
    if ($State.PSObject.Properties['Dialogue'] -and (-not $State.Dialogue.dev -or $State.Dialogue['off'])) { return }
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    $wanted = $user.liveDialogue -eq 'on' -and $env:PANTHEON_DIALOGUE -ne 'off'
    $on = [bool]($wanted -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and [long]$State.Live.caughtUpAt -gt 0)
    if (-not $on -and -not ($State.PSObject.Properties['Dialogue'] -and $State.Dialogue.d)) { return }
    if (-not (Wait-PantheonCodeAhead -Part 'dialogue' -NoWait)) { return }
    $d = Get-PantheonDialogueState -State $State
    if (-not $d) { $State.Dialogue['off'] = $true; return }
    if ($null -eq $State.Live['voiceLines']) { $State.Live['voiceLines'] = New-Object System.Collections.ArrayList }
    $lines = @(); if ($State.Live['voiceLines'].Count) { $lines = @($State.Live['voiceLines'].ToArray()); $State.Live['voiceLines'].Clear() }
    $screen = $user.liveScreen -ne 'off' -and -not $env:PANTHEON_NO_SCREEN; $program = 0
    if ($on) {
        if (-not (Import-PantheonLiveVision)) { $screen = $false } elseif ($user.liveDialogueSound -eq 'on' -and (Import-PantheonGameSound)) { $program = [Pantheon.GameSound]::ProcessOf([Pantheon.Vision]::WarframeWindow()) }
    }
    $players = @(if ($a -and $a.Contains('players')) { $a.players })
    Update-PantheonDialogue -D $d -On $on -Kind $(if ($a) { [string]$a['missionType'] } else { '' }) -Which $(if ($a) { [string]$a['startedAt'] } else { '' }) -Lines $lines -Events $State.Live.events -Players $players `
        -Sound ($user.liveDialogueSound -eq 'on') -Screen $screen -Program $program -Write ${function:Write-PantheonDialogueFile}
    # (2026-12-28, the owner: "some of them even make an ambient sound when you get close") A reward popup of which the log does not
    # say what it was: a medallion when its hum was heard before it (PantheonPickupCue.cs). It goes on the mission's map, where it
    # teaches the tile the medallion's spot.
    $listens = $on -and $program -gt 0
    if ($listens -or $d['Medal']) {
        if ($null -eq $State.Live['pickupLines']) { $State.Live['pickupLines'] = New-Object System.Collections.ArrayList }
        # Those of the last second stay: the log's next line can still say that the newest one was another reward.
        $popups = @(foreach ($l in @($State.Live['pickupLines'].ToArray())) { if ((Get-PantheonNowMs) - [long]$l.at -ge 1000) { $l; $State.Live['pickupLines'].Remove($l) } })
        foreach ($n in @(Update-PantheonPickupCue -D $d -On $listens -Lines $popups -Write ${function:Write-PantheonDialogueFile})) {
            if (-not $n) { continue }
            $by = @{}; if ($a -and [int]$a['squad'] -eq 1) { $by['Who'] = 'you' }
            Add-PantheonLiveMapEvent -Live $State.Live -At $n.At -Kind 'pickup' -Text 'Syndicate medallion picked up' @by
            Set-PantheonLiveMapField -Live $State.Live -At $n.At -Starts 'Syndicate medallion picked up' -Fields @{ heard = $true }
        }
    } else { $State.Live['pickupLines'] = $null }
    # (2026-12-27, the owner: "There is a specific sound cue for successfully interacting with the spy consoles") In a Fornax Spy
    # the same listener learns that sound (PantheonPressCue.cs).
    $spy = $on -and $program -gt 0 -and (Test-PantheonFornaxSpy -Activity $a)
    if (-not $spy -and -not $d['Cue']) { $State.Live['pressLines'] = $null; return }
    if ($null -eq $State.Live['pressLines']) { $State.Live['pressLines'] = New-Object System.Collections.ArrayList }
    $pressed = @(); if ($State.Live['pressLines'].Count) { $pressed = @($State.Live['pressLines'].ToArray()); $State.Live['pressLines'].Clear() }
    $wake = $(if ('Pantheon.Chime' -as [type]) { [Pantheon.Chime]::Rang } else { $null })
    foreach ($n in @(Update-PantheonPressCue -D $d -Spy $spy -Lines $pressed -Alone ([bool]($a -and [int]$a['squad'] -eq 1)) -Wake $wake -Write ${function:Write-PantheonDialogueFile})) {
        if ($n) { Add-PantheonJokerRow -State $State -Row ([ordered]@{ at = $n.At; press = $n.Kind; what = $n.What; off = $n.Off; need = $n.Need; told = $n.Told; lateMs = $n.LateMs; known = $(if ($d['Cue']) { $d['Cue'].Known } else { 0 }) }) }
    }
    Send-PantheonVaultPresses -State $State
}
function Test-PantheonFornaxSpy {
    # Whether a Spy on Fornax is being played.
    param($Activity)
    return [bool]($Activity -and $Activity.kind -eq 'mission' -and $Activity.state -eq 'playing' -and [string]$Activity['missionType'] -eq 'MT_INTEL' -and ([string]$Activity.node -match '^Tau' -or [string]$Activity.name -match 'FORNAX'))
}
function Send-PantheonVaultPresses {
    # Hands each press that was heard for sure to the marks on the vault's consoles (Pantheon.VaultMarks.psm1).
    param($State)
    $cue = $(if ($State.PSObject.Properties['Dialogue'] -and $State.Dialogue.d) { $State.Dialogue.d['Cue'] } else { $null })
    if (-not $cue) { return }
    foreach ($at in $cue.Take()) { if ($State.VaultMarks) { Add-PantheonVaultPress -Marks $State.VaultMarks.Run -At $at } }
}

function Write-PantheonDialogueFile { param([string]$Path, [string]$Json) Write-PantheonJsonFile -Path $Path -Json $Json }

function Update-PantheonVendorPrices {
    # (2026-12-22; the owner, 2026-12-21: "I want this to work for all vendors with items that have variable prices",
    # "very quick and responsive so I don't have to stare at something intentionally", "it shouldn't be taking full
    # screenshots and making waste data") With the setting liveVendorPrices on (off by default) and screen reading on:
    # while no mission is being played, the vendor reader (Pantheon.VendorPrices.psm1) looks at one crop of the game
    # window (its own picture, also when it is behind other windows): slowly, and fast while it sees a vendor screen (the log's shop line, up
    # to 4 s late, only hints). It reads each new confirm panel once; here its readings are kept (prices.json) under the
    # vendor the log named.
    # Pantheon only reads the screen: nothing here clicks, types or touches the game.
    param($State)
    # (2026-12-26, measured in an evening's play: about 1 MB of throwaway memory a tick) Nothing to do: no new shop line, no
    # reading, and the last whole pass left nothing waiting (quietUntil, set at the end of this function). Then the rest
    # is gone through once a minute in a mission, the reader being off, and every 5 seconds outside one, where the
    # settings are still asked each time.
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    $mission = [bool]($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing')
    $w = $State.VendorWatch; $r = $State.VendorReader
    $quiet = $w -and $r -and $State.Live -and -not $r.Box.Ended -and $nowMs -lt [long]$w['quietUntil'] -and $mission -eq [bool]$w['quietMission'] -and $State.Live.tradeText.Length -eq [int]$w.seen -and -not $r.Box.Readings.Count
    if ($quiet -and $mission) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    $wanted = ($user.liveVendorPrices -eq 'on' -or $env:PANTHEON_VENDOR_PRICES -eq 'on') -and $env:PANTHEON_VENDOR_PRICES -ne 'off' -and
        $user.liveScreen -ne 'off' -and -not $env:PANTHEON_NO_SCREEN
    $reader = $State.VendorReader
    # (2026-12-23, Forseti's review 12) A reader that ended is let go (its shell and runspace), and one told to stop is
    # never waited for here: kept in VendorRetired and let go at a later tick once it has ended.
    if (-not $State.PSObject.Properties['VendorRetired']) { $State | Add-Member -NotePropertyName VendorRetired -NotePropertyValue (New-Object System.Collections.ArrayList) }
    foreach ($old in @($State.VendorRetired)) { if (Complete-PantheonVendorReaderStop -Reader $old) { $State.VendorRetired.Remove($old) } }
    $retire = { param($r) if (-not (Stop-PantheonVendorReader -Reader $r -WaitMs 0)) { [void]$State.VendorRetired.Add($r) } }
    if ($reader -and $reader.Box.Ended) { if ($reader.Box.Error) { Write-PantheonStepError -State $State -Step 'Vendor prices' -Err $reader.Box.Error }; [void](Complete-PantheonVendorReaderStop -Reader $reader); $State.VendorReader = $null; $reader = $null }
    if (-not $wanted) { if ($reader) { & $retire $reader; $State.VendorReader = $null }; return }
    if (-not $State.Live -or $quiet) { return }
    $tb = $State.Live.tradeText
    # (2026-12-23) every key it is read by, made here: under StrictMode a missing key read with a dot throws (the watch
    # had no track or pending, so with the setting on no reading was ever kept: found by the check for review 9)
    if (-not $State.VendorWatch) { $State.VendorWatch = @{ seen = $tb.Length; hintUntil = 0; vendor = ''; track = $null; pending = $null; tail = ''; buildAt = [long]0; sessions = 0; vendors = @() }; Add-PantheonVendorHistory -Watch $State.VendorWatch -Text $tb }
    $w = $State.VendorWatch
    # (Forseti's review 1 and 9) a new session and a cut of the kept lines told apart (Get-PantheonVendorNewText).
    # Only lines read while the log is caught up arm the watch (a log read from its start is history).
    $caught = [long]$State.Live.offset -ge [long]$State.Live.fileLength
    $new = Get-PantheonVendorNewText -Watch $w -Text $tb -Caught $caught
    # (Forseti's review 11) The reader's names are made once in its life: once a minute, a game data build that changed
    # (or that has its raw data now, when the reader started with none) starts it again.
    if ($reader -and $nowMs - [long]$w['buildAt'] -ge 60000) {
        $w.buildAt = $nowMs
        $cur = $null; try { $cur = Get-PantheonCurrentData -Settings $State.Settings } catch { $cur = $null }
        $nb = $(if ($cur -and $cur.PSObject.Properties['build']) { [string]$cur.build } else { '' })
        if (Test-PantheonVendorReaderStale -Reader $reader -Build $nb -DataRoot $State.Settings.DataRoot) { & $retire $reader; $State.VendorReader = $null; $reader = $null }
    }
    $look = Update-PantheonVendorWatch -Watch $w -NewText $new -NowMs $nowMs -Mission $mission
    $w['quietUntil'] = [long]0
    if ($look -and -not $reader) {
        if (-not (Import-PantheonLiveVision) -or -not (Import-PantheonVendorScreen)) { return }
        $cur = $null; try { $cur = Get-PantheonCurrentData -Settings $State.Settings } catch { $cur = $null }
        $build = $(if ($cur -and $cur.PSObject.Properties['build']) { [string]$cur.build } else { '' })
        try { $reader = Start-PantheonVendorReader -Settings $State.Settings -Build $build -Keep $(if ($State.LogWatch) { $State.LogWatch['vendorKeep'] } else { $null }); $State.VendorReader = $reader } catch { Write-Host "Vendor prices: $($_.Exception.Message)"; return }
    }
    if (-not $reader) { return }
    $reader.Box.On = $look
    # (2026-12-26) since when this reader has been looking without a break: only then a panel it did not read is a fault
    if (-not $look) { $w['onSince'] = [long]0 } elseif (-not [long]$w['onSince'] -or -not [object]::ReferenceEquals($w['onReader'], $reader)) { $w['onSince'] = $nowMs; $w['onReader'] = $reader }
    $reader.Box.HintUntil = [long]$w.hintUntil; $reader.Box['ShopUntil'] = [long]$w['shopUntil']
    if ($reader.Box.Readings.Count) { $w['nearUntil'] = $nowMs + 900000 }
    $reader.Box['SlowMs'] = Get-PantheonVendorSlowMs -Watch $w -Hub ([bool]($a -and $a.kind -eq 'hub')) -NowMs $nowMs
    # (2026-12-23, the lead: tie readings to the dialog by time both ways) The purchase dialogs by the log's clock; the
    # reader names what the open one shows. A reading waits: a dialog closed 3 s ago keeps one reading, judged from
    # those taken while it was open (Select-PantheonVendorDialogReading); a reading in no dialog is kept by itself after
    # 15 s (the log's lines may come seconds after the picture).
    # (a new session makes a new track: the readings still waiting stay, and are kept by themselves in their time)
    if (-not $w.track) { $w.track = New-PantheonVendorDialogTrack }
    if ($null -eq $w['pending']) { $w.pending = New-Object System.Collections.ArrayList }
    Update-PantheonVendorDialogs -Track $w.track -NewText $new -NowMs $nowMs
    $ds = $w.track.dialogs; $lastD = $(if ($ds.Count) { $ds[$ds.Count - 1] } else { $null })
    $reader.Box.LogPath = $(if ($lastD -and $null -eq $lastD.close) { [string]$lastD.path } else { '' })
    # (2026-12-25) The wares the dialogs' paths stand for, named by the reader's thread from the game data.
    if ($null -ne $reader.Box['WantPaths']) { foreach ($d in $ds) { if ($d.path -and $d['asked'] -ne $d.path) { $d.asked = $d.path; if (-not $reader.Box.PathNames.ContainsKey([string]$d.path)) { [void]$reader.Box.WantPaths.Add([string]$d.path) } } } }
    $nameOf = { param($path) if ($path -and $reader.Box['PathNames'] -and $reader.Box.PathNames.ContainsKey([string]$path)) { [string]$reader.Box.PathNames[[string]$path] } else { $null } }
    while ($reader.Box.Readings.Count) { [void]$w.pending.Add($reader.Box.Readings[0]); $reader.Box.Readings.RemoveAt(0) }
    $keep = New-Object System.Collections.ArrayList
    foreach ($d in @($ds | Where-Object { -not $_.judged -and $null -ne $_.close })) {
        $o = ConvertTo-PantheonVendorWall -Track $w.track -LogSeconds $d.open; $e = ConvertTo-PantheonVendorWall -Track $w.track -LogSeconds $d.close
        if ($nowMs - $e -lt 3000) { continue }
        # Its ware's name is on its way (the game data is read once, some seconds): waited for a little.
        if ($d.path -and $reader.Box['PathNames'] -and $null -eq (& $nameOf $d.path) -and $nowMs - $e -lt 15000) { continue }
        # (2026-12-25) A purchase confirmed there and not celebrated yet: its line is on its way.
        if ($null -ne $d.buying -and $nowMs - $e -lt 10000) { continue }
        $d.judged = $true; $within = $(if ([int]$d.level -eq 1) { 120000 } else { 0 })   # outside a shop only somebody talked to just now is its vendor
        $mine = @($w.pending | Where-Object { [long]$_.at -ge $o - 300 -and [long]$_.at -le $e + 700 })
        foreach ($x in $mine) { $w.pending.Remove($x) }
        # (2026-12-25) Baro's prices have no currency names: settled with the game's own list of his wares, before the
        # readings are judged, so a purchase's price has it too.
        if ($mine.Count -and $d.path -and (Get-PantheonVendorAt -Watch $w -Track $w.track -AtMs $o) -eq 'Baro Ki''Teer') {
            try {
                $tw = Get-PantheonVendorTraderPrices -Path (Join-Path $State.Settings.DataRoot 'cache\worldstate.json')
                foreach ($x in $mine) { [void](Set-PantheonVendorLogItem -Reading $x.reading -Name ([string](& $nameOf $d.path)) -Path ([string]$d.path)); [void](Set-PantheonVendorTraderPrice -Reading $x.reading -Vendor 'Baro Ki''Teer' -Path ([string]$d.path) -Wares $tw) }
            } catch { Add-PantheonFault -Step 'Vendor prices: Baro''s price list' -Err $_ }
        }
        $j = Select-PantheonVendorDialogReading -Readings $mine -OpenMs $o -CloseMs $e
        $bought = @(foreach ($b in @($d.bought)) { ConvertTo-PantheonVendorWall -Track $w.track -LogSeconds $b })
        # (2026-12-25) Each purchase with what its panel showed when it was confirmed, in the log's own time, which is
        # the time the purchase list has: the page checks its price with it (purchases.js, assign).
        $start = [long]$State.Live.logStartMs
        $buys = @(for ($i = 0; $i -lt $bought.Count; $i++) {
            $br = Select-PantheonVendorBuyReading -Readings $mine -OpenMs $o -ConfirmMs (ConvertTo-PantheonVendorWall -Track $w.track -LogSeconds @($d.confirmed)[$i]) -Name ([string](& $nameOf $d.path)) -Path ([string]$d.path)
            New-PantheonVendorBuy -AtMs $(if ($start) { $start + [long][math]::Round([double]@($d.bought)[$i] * 1000) } else { [long]$bought[$i] }) -Path ([string]$d.path) -Reading $br
        })
        # (2026-12-27) A pack of Platinum is sold for real money, which is no price for the reader: neither a miss nor a picture to keep.
        $money = [string]$d.path -match '/Packages/\w*Plat(inum)?Pack\w*$'
        # (2026-12-27) In a gift, the windows for the player and the message lie over the panel; the log's question has its price.
        if ($d['gift']) { $money = $true }
        # (2026-12-26) One up for 1.5 s with the reader looking all the while should have been read. (The other two: below.)
        if (-not $j.reading -and $d.path -and -not $money -and $e - $o -ge 1500 -and [long]$w['onSince'] -and [long]$w['onSince'] + 5000 -le $o) { Write-PantheonWrongResult -State $State -Step 'Own check: prices' -Problem 'A price panel was not read' -Detail "$($d.path), up for $($e - $o) ms$(if ($bought.Count) { ', bought' })" }
        if ($j.reading) { [void]$keep.Add(@{ at = $o; reading = $j.reading; path = [string]$d.path; bought = $bought; buys = $buys; within = $within; up = $e - $o }) }
        elseif (-not $money -and $null -ne $reader.Box['Notes'] -and $State.LogWatch -and $State.LogWatch['vendorKeep']) {
            # Development builds: a panel no look had read, with the looks around it (times only).
            try { Add-PantheonVendorKeepMiss -Root $State.LogWatch['vendorKeep'].root -Notes $reader.Box.Notes.ToArray() -OpenMs $o -CloseMs $e; [void]$reader.Box.Missed.Add(@{ open = $o; close = $e }) } catch { Add-PantheonFault -Step 'Vendor prices: a missed panel''s notes' -Err $_ }
        }
        if (-not $j.reading -and $bought.Count) {
            # (2026-12-25) Bought from a panel no look had read: noted on the ware's row, when this week has one.
            try { $bRow = Add-PantheonVendorBought -Settings $State.Settings -Vendor (Get-PantheonVendorAt -Watch $w -Track $w.track -AtMs $o -WithinMs $within) -Item ([string](& $nameOf $d.path)) -BoughtAtMs $bought -Buys $buys; if ($bRow) { $State.VendorLast = $bRow } }
            catch { Write-PantheonStepError -State $State -Step 'Vendor prices: a purchase was not kept' -Err $_ }
        }
    }
    foreach ($x in @($w.pending)) {
        if ($nowMs - [long]$x.at -lt 15000) { continue }
        $inDialog = @($ds | Where-Object { -not $_.judged -and [long]$x.at -ge (ConvertTo-PantheonVendorWall -Track $w.track -LogSeconds $_.open) - 300 }).Count
        if ($inDialog -and $nowMs - [long]$x.at -lt 60000) { continue }
        $w.pending.Remove($x); [void]$keep.Add($x)
    }
    foreach ($got in $keep) {
        $vendorAt = Get-PantheonVendorAt -Watch $w -Track $w.track -AtMs ([long]$got.at) -WithinMs ([long]$got['within'])
        if ($got['path']) { try { [void](Set-PantheonVendorLogItem -Reading $got.reading -Name ([string](& $nameOf $got.path)) -Path ([string]$got.path)) } catch { Add-PantheonFault -Step 'Vendor prices: the ware''s name' -Err $_ } }
        # A cost read without its currency takes the known price's, when vendor, ware and amount all match.
        if ($got['path']) { try { [void](Set-PantheonVendorKnownPrice -Reading $got.reading -Vendor $vendorAt -Path $got.path -Known (Get-PantheonVendorKnownPrices -AppRoot $State.Settings.AppRoot)) } catch { Add-PantheonFault -Step 'Vendor prices: the known price' -Err $_ } }
        # (2026-12-26) What the page cannot settle later: a cost missed, looks that differ, a ware not known. One line a panel.
        if ($got['path'] -and [long]$got['up'] -ge 1500) {
            $doubt = @(Get-PantheonVendorDoubt -Reading $got.reading)
            if ($doubt.Count) { Write-PantheonWrongResult -State $State -Step 'Own check: prices' -Problem 'A price panel was read only in part' -Detail "$($got.path), $($doubt -join '; ')" }
            elseif (@($got['buys'] | Where-Object { $_ -and -not $_.read }).Count) { Write-PantheonWrongResult -State $State -Step 'Own check: prices' -Problem 'A purchase got no price from its panel' -Detail ([string]$got.path) }
        }
        try { $row = Add-PantheonVendorPrice -Settings $State.Settings -Vendor $vendorAt -Reading $got.reading -AtMs ([long]$got.at) -BoughtAtMs @($got['bought'] | Where-Object { $_ }) -Buys @($got['buys'] | Where-Object { $_ }); if ($row) { $State.VendorLast = $row } }
        catch { Write-PantheonStepError -State $State -Step 'Vendor prices: a reading was not kept' -Err $_ }
    }
    # Nothing waits: no reading, no closed dialog not judged yet, no shop open.
    $waits = $w.pending.Count -or [int]$w['shopLevel']
    if (-not $waits) { foreach ($d in $ds) { if (-not $d.judged -and $null -ne $d.close) { $waits = $true; break } } }
    if (-not $waits) { $w['quietMission'] = $mission; $w['quietUntil'] = $nowMs + $(if ($mission) { 60000 } else { 5000 }) }
}

function Show-PantheonRelicReading {
    # A reading over the game, beside the reward screen; -Record $null takes it away again.
    param($State, $Record, [long]$NowMs, [int]$Of = 0)
    if (-not $Record) { if ($State.Overlay) { $State.Overlay.Box.Relic = $null; $State.Overlay.Box.RelicAt = [DateTime]::UtcNow }; return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_ } }
    if (-not $State.Overlay) { return }
    $win = $(if (Import-PantheonLiveVision) { (Get-PantheonOverlayWindow) } else { [IntPtr]::Zero })
    if ($win -ne [IntPtr]::Zero) { $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win) }
    $State.Overlay.Box.Relic = Format-PantheonRelicOverlay -Record $Record -NowMs $NowMs -Of $Of
    $State.Overlay.Box.RelicAt = [DateTime]::UtcNow
}

function Update-PantheonRelicScreen {
    # (2026-12-18, the owner: "by itself for both relic screen and rivens") The relic reward screen: once the log says
    # it opened, screenshots of the Warframe window (its own picture, in front or not, with screen reading on), one at a
    # time, each read in the background (Pantheon.RelicScreen.psm1) and let go, until the rewards are read; they are
    # shown with their platinum and Ducats and the pick beside the screen (Box.Relic).
    # (2026-12-26) What is kept (the mission's record, <data>\relic-reads.jsonl for the Missions table) waits until the log
    # has told when the rewards came, how many, and when the screen closed; a reading that cannot be right by that is
    # taken off the screen.
    param($State)
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $look = $State.RelicLook
    $job = $State.RelicRead
    if ($job -and $job.Handle.IsCompleted) {
        try { [void]$job.Shell.EndInvoke($job.Handle) } catch { $job.Arg.error = $_.Exception.Message }
        try { $job.Shell.Dispose() } catch { }
        $State.RelicRead = $null
        $rec = ConvertTo-PantheonRelicRecord -Arg $job.Arg -Round $job.Round -NowMs $nowMs -TakenAt $job.StartedAt
        if ($rec.problem) { Write-PantheonStepError -State $State -Step 'Relic screen' -Err $rec.problem }
        if ($look -and $job.Round -eq $look.open.at) {
            $gaveUp = Add-PantheonRelicLook -Look $look -Record $rec
            if ($gaveUp -and -not $look.reads.Count) { Show-PantheonRelicReading -State $State -Record $rec -NowMs $nowMs }
        }
        $job = $null
    }
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    $open = $(if ($a -and $a.kind -eq 'mission' -and $a.Contains('relicOpen')) { $a['relicOpen'] } else { $null })
    if ($look) {
        # Shown: the best reading by what the log tells by now; changed or taken away when the log says otherwise.
        $best = Select-PantheonRelicRead -Look $look
        $key = $(if ($best) { (@($best.rewards | ForEach-Object { $_.name }) -join '|') + '/' + $look.open.rewards } else { '' })
        if ($key -ne $look.shown) {
            # (Not after the screen is gone: only a wrong one is still taken away then.)
            if (-not $best -or -not $look.open.closed) { Show-PantheonRelicReading -State $State -Record $best -NowMs $nowMs -Of $look.open.rewards }
            $look.shown = $key
        }
        # Kept: once the log has told all, and no look at this screen is still being read.
        $gone = -not [object]::ReferenceEquals($look.open, $open)
        if (-not ($job -and $job.Round -eq $look.open.at)) {
            $end = Complete-PantheonRelicLook -Look $look -NowMs $nowMs -Now:$gone
            if ($end) {
                $mine = $look; $State.RelicLook = $null; $State.RelicLookDone = $look.open; $look = $null
                if ($end.record) {
                    $own = $end.record
                    $of = $mine.activity
                    if (-not $of.Contains('relicReads')) { $of['relicReads'] = New-Object System.Collections.ArrayList }
                    [void]$of['relicReads'].Add($own)
                    try { Add-PantheonRelicReadLine -Settings $State.Settings -Record $own } catch { Write-PantheonStepError -State $State -Step 'Relic screen' -Err $_ }
                }
            }
        }
    }
    if (-not $look -and $open -and -not [object]::ReferenceEquals($open, $State.RelicLookDone)) {
        # Only a screen opened while this helper followed the log: an old one is never looked at, nor kept.
        if ($open.closed -or [long]$State.Live.caughtUpAt -le 0 -or $open.at -lt [long]$State.Live.caughtUpAt - 12000) { $State.RelicLookDone = $open; return }
        $look = $State.RelicLook = New-PantheonRelicLook -Activity $a -Open $open -Squad ([int]$a.squad)
    }
    if (-not $look -or $State.RelicRead -or -not (Test-PantheonRelicLookDue -Look $look -NowMs $nowMs -CaughtUpAt ([long]$State.Live.caughtUpAt))) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN -or -not (Import-PantheonLiveVision)) { $State.RelicLook = $null; $State.RelicLookDone = $look.open; return }
    # Only the game's own window, in front or behind others (PrintWindow; tried again on the next look if no picture).
    $win = [Pantheon.Vision]::WarframeWindow()
    if ($win -eq [IntPtr]::Zero) { return }
    $bmp = [Pantheon.Vision]::CaptureWindow($win)
    if (-not $bmp) { return }
    $look.looks++; $look.lastAt = $nowMs
    $cur = $null; try { $cur = Get-PantheonCurrentData -Settings $State.Settings } catch { $cur = $null }
    $build = $(if ($cur -and $cur.PSObject.Properties['build']) { [string]$cur.build } else { '' })
    $State.RelicRead = Start-PantheonRelicRead -Settings $State.Settings -Bitmap $bmp -Build $build -PricesOn ([string]$user.marketPrices -eq 'on') -Round $look.open.at -NowMs $nowMs
}

function Get-PantheonRivenBlock {
    # Why the Riven check may not run now: 'off' (screen reading is switched off), 'mission' (one is being played), or ''.
    param($State)
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return 'off' }
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing') { return 'mission' }
    return ''
}

function Update-PantheonRivenScreen {
    # (2026-12-26, the owner's pick: "Riven check") The check while it runs (Pantheon.RivenScreen.psm1; started and stopped on
    # Muninn's Mods and Rivens tab, never by itself): ended when a mission starts or screen reading is switched off, and its
    # newest reading shown over the game (Box.Relic, the relic rewards' own place: that screen comes only in missions, this
    # one never does). Nothing to do costs one comparison.
    param($State)
    $c = $State.RivenCheck
    if (-not $c -or (-not $c.Shell -and -not $c.ShownUntil)) { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($nowMs - [long]$c.TickAt -lt 250) { return }
    $c.TickAt = $nowMs
    $box = $(if ($State.Overlay -and -not $State.Overlay.Box.Ended) { $State.Overlay.Box } else { $null })
    if ($c.Shell) {
        if (-not $c.Box.Stop -and -not $c.Box.Ended) { $why = Get-PantheonRivenBlock -State $State; if ($why) { Stop-PantheonRivenCheck -Check $c -Why $why } }
        if ((Complete-PantheonRivenCheck -Check $c) -and $c.Box.Why -eq 'error') { Write-PantheonStepError -State $State -Step 'Riven check' -Err $c.Box.Error }
    }
    if ($c.Box.Ended -or $c.Box.Stop) {
        # Over: its box goes from the game with it (another box standing there is left alone).
        if ($c.ShownUntil -and $box -and $box['Relic'] -and $box['Relic']['riven']) { $box['Relic'] = $null }
        $c.ShownUntil = [long]0
        return
    }
    # A new reading, or the one shown with its card still up as its time runs out.
    $l = $c.Box.Latest
    if (-not $l -or ([int]$l.seq -eq [int]$c.Shown -and ([long]$c.ShownUntil - $nowMs -gt 5000 -or $nowMs - [long]$c.Box.SeenAt -gt 6000))) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { $c.Shown = [int]$l.seq; return }
    if (-not $box) { $State.Overlay = $null; try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_ } }
    $c.Shown = [int]$l.seq
    if (-not $State.Overlay) { return }
    $win = Get-PantheonOverlayWindow
    if ($win -ne [IntPtr]::Zero) { $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win) }
    $piece = Format-PantheonRivenOverlay -Latest $l -NowMs $nowMs
    $State.Overlay.Box.Relic = $piece; $State.Overlay.Box.RelicAt = [DateTime]::UtcNow; $c.ShownUntil = [long]$piece.until
}

function Save-PantheonScreenExample {
    # (2026-12-26) Development builds only: one picture for a screen reader that is still to be measured, when one is wanted
    # (tools\Pantheon.ScreenKeep.psm1). Never lets the reading fail. -Area: the part of the picture; the kind's own without it.
    param($State, [string]$Kind, [string]$Mission, $Bitmap, [string]$Said, $Area = $null)
    $keep = $(if ($State.PSObject.Properties['LogWatch'] -and $State.LogWatch) { $State.LogWatch['screenKeep'] } else { $null })
    if (-not $keep) { return }
    try {
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        if (-not (Test-PantheonScreenKeepDue -Keep $keep -Kind $Kind -Mission $Mission -NowMs $nowMs)) { return }
        if (-not $Area) { $Area = Get-PantheonScreenKeepArea -Kind $Kind -Width $Bitmap.Width -Height $Bitmap.Height }
        [void](Save-PantheonScreenLook -Keep $keep -Kind $Kind -Mission $Mission -Bitmap $Bitmap -Area $Area -Said $Said -NowMs $nowMs)
    } catch { Write-PantheonStepError -State $State -Step 'Pictures for the screen readers' -Err $_ }
}

$script:VaultCodeFailed = $false
function Import-PantheonVaultCode {
    # (2026-12-27) The reader of the code's symbols (PantheonVault.cs), compiled the first time a code is found. False when
    # it cannot be: the code is then shown without numbers.
    if ('Pantheon.VaultCode' -as [type]) { return $true }
    if ($script:VaultCodeFailed) { return $false }
    try {
        Add-Type -AssemblyName System.Drawing
        Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonVault.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing
        return $true
    } catch { $script:VaultCodeFailed = $true; Write-Host "Vault code: the symbol reader did not load: $($_.Exception.Message)"; return $false }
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

function Update-PantheonVaultMarks {
    # (2026-12-27, the owner's ask) The thread that marks the consoles (Pantheon.VaultMarks.psm1): one for each code shown, from
    # its first known symbol on. Code: the three numbers, $null when none is to be marked now; Key: which code it is.
    param($State, $Code, [string]$Key = '')
    $m = $State.VaultMarks
    if ($m -and $m.Run.Box.Sample) {
        # (2026-12-28, the owner: "it doesn't highlight the console correctly") Kept with the consoles told and the code in the name.
        $ex = $m.Run.Box.Sample
        try { Save-PantheonScreenExample -State $State -Kind $(if ($ex.told) { 'vault' } else { 'vaultmiss' }) -Mission $m.Key -Bitmap $ex.img -Said "$(if ($ex.told) { $ex.told } else { 0 })_$(@($m.Run.Box.Code) -join '')" } finally { $ex.img.Dispose(); $m.Run.Box.Sample = $null }
    }
    if ($m) {
        if (-not $Code -or $m.Key -ne $Key) { Stop-PantheonVaultMarks -Marks $m.Run }
        if (Complete-PantheonVaultMarks -Marks $m.Run) {
            if (-not $m.Told) {
                $m.Told = $true; $mb = $m.Run.Box
                Write-Host "Vault consoles: $($mb.Looks) looks ($($mb.Whole) whole), $($mb.Marked) with a mark, the gold frame flickered $($mb.Flickers) times, $(if ($mb.Looks) { [int]($mb.LookMs / $mb.Looks) } else { 0 }) ms each, the longest $($mb.LongestMs) ms, $($mb.Pressed) pressed (shown:$(if ($mb.Shown) { $mb.Shown + ' UTC' } else { ' none' }); heard: $($mb.HeardAll), $($mb.HeardOnly) of them not shown yet)"
                Add-PantheonJokerRow -State $State -Row ([ordered]@{ at = (Get-PantheonNowMs); consoles = $m.Key; code = (@($mb.Code) -join ''); looks = $mb.Looks; whole = $mb.Whole; marked = $mb.Marked; flickers = $mb.Flickers; lookMs = $(if ($mb.Looks) { [int]($mb.LookMs / $mb.Looks) } else { 0 }); longestMs = $mb.LongestMs; pressed = $mb.Pressed; shown = $mb.Shown.Trim(); heard = $mb.HeardAll; heardOnly = $mb.HeardOnly })
                if ($mb.Error) { Write-PantheonStepError -State $State -Step 'Vault consoles' -Err $mb.Error }
            }
            # (one that ended by itself, after failed looks, is not started again for the same code)
            if (-not $Code -or $m.Key -ne $Key) { $State.VaultMarks = $null; $m = $null }
        }
    }
    if (-not $Code -or -not $State.Overlay -or $State.Overlay.Box.Ended) { return }
    if ($m) { if ($m.Key -eq $Key) { $m.Run.Box.Overlay = $State.Overlay.Box }; return }
    if (-not (Import-PantheonVaultCode)) { return }
    $State.VaultMarks = @{ Key = $Key; Told = $false; Run = (Start-PantheonVaultMarks -Code $Code -Overlay $State.Overlay.Box -Samples $(if ($State.PSObject.Properties['LogWatch'] -and $State.LogWatch) { 12 } else { 0 })) }
}

function Set-PantheonJokerShown {
    # (2026-12-27) Of the shots taken for a code, the best one so far is shown (Select-PantheonJokerShot, on copies of the marks:
    # it takes away a number two shots disagree on). codeKey changes only with the numbers, so the consoles' thread goes on
    # when just the picture gets better; settled: two shots gave the same three numbers, or the round is over. The consoles are
    # marked only then, because a wrong one sets off the alarm.
    param($Joker, [int]$Now)
    $copies = @($Joker.shots | ForEach-Object { @{ score = $_.score; img = $_.img; marks = @($_.marks | ForEach-Object { @{ n = $_.n; x = $_.x; g = $_['g'] } }) } })
    $best = Select-PantheonJokerShot -Shots $copies
    $of = { param($marks) @($marks | ForEach-Object { $_.n }) -join '' }
    $code = & $of $best.marks
    if (-not [object]::ReferenceEquals($best.img, $Joker.img) -or $code -ne $Joker.code) { $Joker.key++ }
    if ($code -ne $Joker.code) { $Joker.code = $code; $Joker.codeKey++; $Joker.settled = $false; $Joker['alarms'] = $null }
    $Joker.img = $best.img; $Joker['marks'] = @($best.marks); $Joker.imgAt = $Now
    if ($code -match '^[1-5]{3}$' -and @($Joker.shots | Where-Object { (& $of $_.marks) -eq $code }).Count -ge 2) { $Joker.settled = $true }
}

function Write-PantheonJokerTiming {
    # (2026-12-27, the owner: "The listener for the joker needs to get more and more accurate for faster and faster
    # registering") One line for each code: how long after the first chime it was shown, what the looks cost and how clear the
    # chime was. -Ended: a vault or the mission is over with no code shown: whether a chime was heard, and how near the
    # strongest other sound came to one, so a chime that was missed can be told from a vault nobody was at. In a development
    # build the same numbers go to dev-logwatch\joker.jsonl, to improve the listener from; no sound is in them.
    param($State, $Joker, [switch]$Ended)
    if ($Joker.told -or -not ('Pantheon.Chime' -as [type])) { return }
    $row = [ordered]@{ at = (Get-PantheonNowMs); shown = -not $Ended; ms = [Pantheon.Chime]::Since(); chimes = [Pantheon.Chime]::HitsWithin(60000); best = [math]::Round([Pantheon.Chime]::Best, 1); near = [math]::Round([Pantheon.Chime]::Near, 1); looks = $Joker.looks; lookMs = $(if ($Joker.looks) { [int]($Joker.lookMs / $Joker.looks) } else { 0 }) }
    if ($Ended -and -not $row.looks -and $row.near -le 0) { return }   # (nothing was heard at all: the listener had not begun)
    $Joker.told = $true
    # On the mission's map: where the player stood as the Joker told the code (known at once, not a log line's second late).
    if (-not $Ended -and $State.Live) { Add-PantheonLiveMapEvent -Live $State.Live -At (Get-PantheonNowMs) -Kind 'objective' -Text 'The Joker told the vault code' }
    $cost = "$($row.looks) looks, $($row.lookMs) ms each; strongest chime $($row.best) dB"
    if (-not $Ended) { Write-Host "Joker: code shown $($row.ms) ms after the first chime; $cost" }
    elseif ($row.looks) { Write-Host "Joker: a chime was heard and no code found; $cost" }
    else { Write-Host "Joker: no chime was heard; the strongest sound came to $($row.near) dB of the $([Pantheon.Chime]::ChordDb) a chime needs" }
    # Each chime since the last line and the strongest sound that was none: [Unix ms, chord, note, note, note, note] in dB.
    if ($row.looks) { $row['takeMs'] = [int]($Joker['takeMs'] / $row.looks); $row['findMs'] = [int]($Joker['findMs'] / $row.looks) }   # of each look: taking the picture, finding the code
    if ($Joker['tried']) { $row['tried'] = @($Joker['tried'].ToArray()); $Joker['tried'].Clear() }
    $row['rung'] = @([Pantheon.Chime]::Rung()); $row['nearest'] = [Pantheon.Chime]::Nearest()
    Add-PantheonJokerRow -State $State -Row $row
}

function Add-PantheonJokerRow {
    # One line of numbers about a Spy vault (its Joker, a console pressed, or its consoles' marks) in dev-logwatch\joker.jsonl, in a development build only.
    param($State, $Row)
    if (-not ($State.PSObject.Properties['LogWatch'] -and $State.LogWatch)) { return }
    try {
        $path = Join-Path (Join-Path $State.Settings.DataRoot 'dev-logwatch') 'joker.jsonl'
        $fi = New-Object IO.FileInfo $path; if (-not $fi.Directory.Exists) { return }
        if ($fi.Exists -and $fi.Length -gt 64KB) { $keep = @([IO.File]::ReadAllLines($path) | Select-Object -Last 200); [IO.File]::WriteAllLines($path, [string[]]$keep, $script:Utf8NoBom) }
        [IO.File]::AppendAllText($path, (ConvertTo-Json -InputObject $Row -Depth 4 -Compress) + "`n", $script:Utf8NoBom)
    } catch { Write-PantheonStepError -State $State -Step 'The Joker''s timing' -Err $_ }
}

function Hide-PantheonJokerBox {
    # The code box's own place in a picture of the game, painted black, so that the box is never read as a Joker.
    param($Bitmap, $Place)
    $gx = [System.Drawing.Graphics]::FromImage($Bitmap)
    $gx.FillRectangle([System.Drawing.Brushes]::Black, [int]$Place[0], [int]$Place[1], [int]$Place[2], [int]$Place[3]); $gx.Dispose()
}

function Update-PantheonJoker {
    # (2026-12-13, the owner's ask: "Heimdall needs to be able to listen for this audio cue and start looking for the
    # joker") In a Fornax Spy mission: listen for a vault Joker's chime (Pantheon.Chime, in Warframe's
    # own sound and no other program's, PantheonSound.cs); while it
    # rings, look at the game twice a second for the Joker's reels (Pantheon.Joker), show the first good look at once and
    # the clearest of three soon after, over the game until the next vault is cracked, each symbol's terminal (1 to 5) under it. Frames are looked at in memory and thrown away.
    param($State)
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    # (2026-12-27) Not while the log is being caught up after a start: a Spy in lines of an hour ago is not being played, and its
    # vaults were counted as chimes missed.
    $spy = [long]$State.Live.caughtUpAt -gt 0 -and (Test-PantheonFornaxSpy -Activity $a)
    # (2026-12-15: "when all three vaults are done the overlay should turn off for sure") No more codes: nothing listens.
    if ($spy -and $a.Contains('spy') -and $a['spy']['allDone']) { $spy = $false }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if (-not $spy -or $user.liveScreen -eq 'off' -or $user.liveOverlay -eq 'off' -or $env:PANTHEON_NO_SCREEN -or $env:PANTHEON_OVERLAY -eq 'off') {
        if ($State.Joker) { Write-PantheonJokerTiming -State $State -Joker $State.Joker -Ended }
        if ('Pantheon.Chime' -as [type]) { [Pantheon.Chime]::Stop() }
        Update-PantheonVaultMarks -State $State -Code $null
        # (2026-12-15) The code box goes at once (the overlay would keep it for 2 minutes after its last update).
        if ($State.Joker -and $State.Overlay -and $State.Overlay.Box.Joker) { $State.Overlay.Box.Joker = $null }
        if ($State.Joker) { Remove-PantheonJokerPictures -State $State -Joker $State.Joker }   # (2026-12-18, wave C [71])
        $State.Joker = $null
        return
    }
    if (-not (Import-PantheonLiveVision)) { return }
    if (-not (Import-PantheonGameSound)) { return }
    # A vault cracked (the host's "Vault Status") ends its code. (2026-12-15, a Stropha's Spy joined as a client: a client
    # has no such line, and its reward popup does not say which vault, so a teammate's vault would end one's own code:
    # "Replace on next code") A code shown is replaced by the next vault's: when the chime is heard again 20 s or more
    # after it was shown, three more shots are taken, the old code staying until the best of them is shown.
    $cracked = $(if ($a.Contains('spy')) { [int]$a['spy'].cracked } else { 0 })
    if ($State.Joker -and $State.Joker.cracked -ne $cracked) { Remove-PantheonJokerPictures -State $State -Joker $State.Joker }   # (2026-12-18, wave C [71])
    if (-not $State.Joker -or $State.Joker.cracked -ne $cracked) {
        $first = -not $State.Joker; if (-not $first) { Write-PantheonJokerTiming -State $State -Joker $State.Joker -Ended }
        $State.Joker = @{ cracked = $cracked; lookedAt = 0; key = 0; img = $null; shots = New-Object System.Collections.ArrayList; shotsFrom = $null; renew = $false; imgAt = 0; codeKey = 0; code = ''; settled = $false; looks = 0; lookMs = 0; told = $false; soon = $false; tried = New-Object System.Collections.ArrayList }
        # (2026-12-27) The symbols' reader is compiled as the mission begins, not when the first code is on the screen.
        if ($first) { [void](Import-PantheonVaultCode) }
    }
    $j = $State.Joker
    # The consoles in the code's order, until an alarm: what was pressed is not known then.
    $steps = @(@($j['marks']) | Where-Object { $_ } | ForEach-Object { [int]$_.n })
    $alarms = $(if ($a.Contains('spy') -and $a['spy'].Contains('alarm')) { $a['spy']['alarm'].Count } else { 0 })
    if ($j.img -and $null -eq $j['alarms']) { $j['alarms'] = $alarms }
    Update-PantheonVaultMarks -State $State -Code $(if ($j.img -and $j.settled -and $steps.Count -eq 3 -and $steps[0] -and $alarms -eq $j['alarms']) { $steps } else { $null }) -Key "$cracked|$($j.codeKey)"
    if ($State.Live.escMenuAt) { return }
    $win = (Get-PantheonOverlayWindow)
    # (2026-12-27) The game's own process; with no window (0) nothing is listened to.
    [Pantheon.Chime]::Start([Pantheon.GameSound]::ProcessOf($win))
    if ($win -eq [IntPtr]::Zero) { return }
    if ([Pantheon.GameSound]::Error -and [Pantheon.GameSound]::Error -ne $j['soundError']) { $j['soundError'] = [Pantheon.GameSound]::Error; Write-PantheonStepError -State $State -Step 'The Joker''s chime' -Err ([Pantheon.GameSound]::Error) }
    $now = [Environment]::TickCount
    # (2026-12-13, the owner: "it should take 3 good shots and pick the best amongst them"; 2026-12-27: "more and more
    # accurate for faster and faster registering") One chime is enough to look, twice a second; the loop wakes for it
    # (Pantheon.Chime.Rang). The first good shot is shown at once, then the best of up to three taken within 3 seconds. After a
    # single chime, which a game's noise might be, a shot counts only when all three symbols are told; after two, always.
    $heard = [Pantheon.Chime]::HitsWithin(5000); $ringing = $heard -ge 2
    if ($j.img -and -not $j.renew -and $null -eq $j.shotsFrom -and $heard -and [math]::Abs($now - [int]$j.imgAt) -ge 20000) { $j.renew = $true }
    $shooting = $null -ne $j.shotsFrom
    $want = -not $j.img -or $j.renew -or $shooting
    # (2026-12-28, a Spy's numbers: 0.6 to 1.7 s from the first chime to the code, each look 63 to 109 ms, with half a second
    # between them) In the 2.5 s after a chime the next look comes as soon as the last one's cost allows; the loop waits
    # shorter for it.
    $soon = $want -and -not $shooting -and [Pantheon.Chime]::HitsWithin(2500) -gt 0; $j['soon'] = $soon
    if (($heard -or $shooting) -and $want -and [math]::Abs($now - $j.lookedAt) -ge [math]::Max($(if ($shooting) { 900 } elseif ($soon) { 150 } else { 450 }), 2 * [int]$j['lastMs'])) {   # (a slow PC: the looks take a half of the helper's time at most)
        $j.lookedAt = $now; $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $bmp = [Pantheon.Vision]::CaptureWindow($win); $findMs = 0; $j['takeMs'] = [long]$j['takeMs'] + $sw.ElapsedMilliseconds
        if ($bmp) {
            try {
                # Never itself: the code box is blanked out first.
                $jr = $(if ($State.Overlay) { $State.Overlay.Box.JokerRect } else { $null })
                if ($jr) { Hide-PantheonJokerBox -Bitmap $bmp -Place $jr }
                $score = 0.0
                $findAt = $sw.ElapsedMilliseconds; $r = [Pantheon.Joker]::Find($bmp, [ref]$score); $findMs = $sw.ElapsedMilliseconds - $findAt
                $syms = @(); $found = $score -ge [Pantheon.Joker]::MinScore -and $r.Width -gt 0
                if ($found) {
                    # (2026-12-27, the owner: "number below the symbols") Each symbol's terminal, 1 to 5 from left to right.
                    $part = $r
                    if (Import-PantheonVaultCode) { try { $syms = @([Pantheon.VaultCode]::Read($bmp, $r)); $part = [Pantheon.VaultCode]::Shown($syms, $r) } catch { $syms = @(); $part = $r; Write-PantheonStepError -State $State -Step 'Live: the vault code''s symbols' -Err $_ } }
                }
                # What each look made of it, for joker.jsonl: ms after the first chime, how sure, the numbers (0: not told).
                if (-not $shooting -and $j['tried'].Count -lt 40) { [void]$j['tried'].Add(@([Pantheon.Chime]::Since(), [math]::Round($score, 1), $(@($syms | ForEach-Object { $_.Number }) -join ''))) }
                if ($found -and ($ringing -or $shooting -or ($syms.Count -eq 3 -and -not @($syms | Where-Object { -not $_.Number }).Count))) {
                    $said = ('{0:0}' -f (10 * $score)) + $(if ($syms.Count) { '_' + (@($syms | ForEach-Object { $_.Number }) -join '') } else { '' })
                    Save-PantheonScreenExample -State $State -Kind $(if ($syms.Count -eq 3 -and -not @($syms | Where-Object { -not $_.Number }).Count) { 'code' } else { 'codemiss' }) -Mission ([string]$a.startedAt) -Bitmap $bmp -Said $said -Area ([System.Drawing.Rectangle]::Intersect($r, (New-Object System.Drawing.Rectangle 0, 0, $bmp.Width, $bmp.Height)))
                    $tall = [int][math]::Max(80, 110 * $bmp.Height / 1080.0); $by = $tall / [double]$r.Height   # the row's scale, also for a part of it
                    $marks = @($syms | ForEach-Object { @{ n = [int]$_.Number; x = ($_.X - ($part.X - $r.X)) * $by; g = $(if ($_.PSObject.Properties['Guess']) { [int]$_.Guess } else { 0 }) } })   # (g: the number that fits best where none is sure)
                    $img = [Pantheon.Joker]::Crop($bmp, $part, [int][math]::Max(24, [math]::Round($by * $part.Height)))
                    if (-not $shooting) {
                        # A new code: the one it replaces is handed to the overlay, which frees it once it shows the new one
                        # (2026-12-18, wave C [71]).
                        Remove-PantheonJokerPictures -State $State -Joker $j
                        $j.img = $null; $j.shots.Clear(); $j.shotsFrom = $now; $j.renew = $false; $j.told = $false; $shooting = $true; $j['soon'] = $false; $j['lost'] = 0
                    }
                    [void]$j.shots.Add(@{ score = $score; img = $img; marks = $marks })
                    Set-PantheonJokerShown -Joker $j -Now $now; $j['lost'] = 0
                } elseif ($shooting) { $j['lost']++ } elseif ($ringing) { Save-PantheonScreenExample -State $State -Kind 'nocode' -Mission ([string]$a.startedAt) -Bitmap $bmp -Said '0' }
            } finally { $bmp.Dispose(); $j.looks++; $j.lookMs += $sw.ElapsedMilliseconds; $j['lastMs'] = $sw.ElapsedMilliseconds; $j['findMs'] = [long]$j['findMs'] + $findMs }
        }
    }
    $over = $shooting -and ($j.shots.Count -ge 3 -or [math]::Abs($now - $j.shotsFrom) -ge 3000)
    # (2026-12-28, the owner: "question marks sometimes for unrecognized symbols") While a symbol is not told, more shots are
    # taken: until it is, the Joker is out of sight three times running, or after 12 shots or 20 s. The code as far as it is
    # known counts as settled meanwhile, so its first consoles are marked as before.
    if ($over -and $j.code -notmatch '^[1-5]{3}$' -and $j.shots.Count -lt 12 -and [int]$j['lost'] -lt 3 -and [math]::Abs($now - $j.shotsFrom) -lt 20000) { $over = $false; $j.settled = $true }
    if ($over) {
        # The round is over: the shot shown stays, the others go.
        $read = @($j.shots | ForEach-Object { @($_.marks | ForEach-Object { $_.n }) -join '' })
        $rest = @($j.shots | Where-Object { -not [object]::ReferenceEquals($_.img, $j.img) })
        Remove-PantheonJokerPictures -State $State -Joker @{ img = $null; shots = $rest }
        foreach ($sh in $rest) { $j.shots.Remove($sh) }
        # What the round's shots read and the code shown, for the same file (0: a symbol not told).
        Add-PantheonJokerRow -State $State -Row ([ordered]@{ at = (Get-PantheonNowMs); code = $j.code; shots = $read; settled = $j.settled })
        $j.shotsFrom = $null; $j.settled = $true
    }
    if ($j.img -and -not $j.told) { Write-PantheonJokerTiming -State $State -Joker $j }
    # (2026-12-13, the owner's ask) Before the code is shown, the box says the chime is heard and the Joker looked for.
    $status = $(if (-not $j.img -and $ringing) { @{ mode = 'listening'; left = 1.0 } } else { $null })
    if (-not $j.img -and -not $status) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $State.Overlay.Box.Joker = $(if ($j.img) { @{ img = $j.img; key = $j.key; marks = @($j['marks']) } } else { @{ img = $null; key = $status.mode; mode = $status.mode; left = $status.left } })
    $State.Overlay.Box.JokerAt = [DateTime]::UtcNow
}

function Update-PantheonTrail {
    # (plan 55, asked 2026-12-18) The movement trail: while a mission is played (and the setting liveTrail is
    # on, with screen reading and the overlay on), the trail reader (Pantheon.Trail.psm1) runs on its own thread, finds
    # the player on the game's map a few times a second and draws the last seconds of movement over it through the
    # overlay (Box.Trail), with the whole mission's trail under it (phase 2). Here: start it, tell it when a mission is
    # on, give it a new map for each mission, and stop it when the setting goes off.
    param($State)
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    $a = $(if ($State.Live) { $State.Live.activity } else { $null })
    $wanted = ($user.liveTrail -eq 'on' -or $env:PANTHEON_TRAIL -eq 'on') -and $env:PANTHEON_TRAIL -ne 'off' -and
        $user.liveScreen -ne 'off' -and -not $env:PANTHEON_NO_SCREEN -and $user.liveOverlay -ne 'off' -and $env:PANTHEON_OVERLAY -ne 'off'
    $on = $wanted -and [long]$State.Live.offset -ge [long]$State.Live.fileLength -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and -not $State.Live.escMenuAt
    if ($State.Trail -and $State.Trail.Box.Ended) { if ($State.Trail.Box.Error) { Write-PantheonStepError -State $State -Step 'Movement trail' -Err $State.Trail.Box.Error }; $State.Trail = $null }
    # Switched off: the reader stops and the mission's trail (kept only in its memory) goes with it. A pause (the Esc
    # menu, the ship between missions) only stops its looking.
    if (-not $wanted -and $State.Trail) { try { Stop-PantheonTrailReader -Reader $State.Trail } catch { }; $State.Trail = $null }
    # (2026-12-28, a review) The log is read in short looks, so in the middle of a mission it can be a moment behind. That is no
    # pause: before, each such look stopped the reader and made and wrote the mission's picture. All stays as it is for the moment.
    if (-not $on -and $wanted -and $State.Trail -and $State.Trail.Box['On'] -and [long]$State.Live.offset -lt [long]$State.Live.fileLength -and $a -and
        $a.kind -eq 'mission' -and $a.state -eq 'playing' -and [long]$a['startedAt'] -eq [long]$State.Trail.Box['MissionAt'] -and -not $State.Live.escMenuAt) { return }
    # (phase 3) Not looking (the mission ended, a pause): what the mission's trail has new is saved for Lachesis.
    if (-not $on) {
        if ($State.Trail) {
            $b = $State.Trail.Box; $b.On = $false
            # Over: that mission is not being played any more (the Esc menu is a pause). Only then the whole map is made, which
            # takes a core for up to a minute; the log's last lines about the mission are taken with it.
            $same = $a -and $a.kind -eq 'mission' -and [long]$a['startedAt'] -eq [long]$b['MissionAt']
            $over = -not ($same -and $a.state -eq 'playing')
            if ($same -and $over) { Set-PantheonTrailLog -Box $b -Live $State.Live }
            Save-PantheonTrailNow -State $State -Over:$over
            if (-not $same) { Save-PantheonTrailTileNames -Box $b }
            # Made: its samples (up to 40 MB) and the joining's arrays are given back.
            if ($over -and $b['WideDone'] -and $b['Wide'] -and $b['WideDone'] -eq $b.Wide.Mission -and -not $b.Wide.Building -and $b.Wide.LetGo()) { Set-PantheonGcDue -State $State -Why 'map' }
        }
        return
    }
    if (-not $State.Trail) {
        if (-not (Import-PantheonLiveVision) -or -not (Import-PantheonTrail) -or -not (Wait-PantheonCodeAhead -Part 'trailReader' -NoWait)) { return }
        try { $State.Trail = Receive-PantheonMadeAhead -Part 'trailReader'; if (-not $State.Trail) { $State.Trail = Start-PantheonTrailReader -CornerKeep $(if ($State.PSObject.Properties['LogWatch'] -and $State.LogWatch) { $State.LogWatch['cornerKeep'] }) } } catch { Write-PantheonStepError -State $State -Step 'Movement trail' -Err $_; return }
    }
    $win = (Get-PantheonOverlayWindow)
    if ($win -ne [IntPtr]::Zero) {
        if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
        if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
        $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    }
    $b = $State.Trail.Box
    if ($State.Overlay) { $b.Out = $State.Overlay.Box }
    # A new mission or a level load in it: a new map (the reader starts one when Level changes; the mission's earlier
    # levels keep theirs until another mission).
    $keys = Get-PantheonTrailKeys -Activity $a
    if ($b['LevelKey'] -ne $keys.level) {
        # Another mission: the last one's trail is saved first (the reader drops it at the new one).
        if ($b['Mission'] -and $b['Mission'] -ne $keys.mission) { Save-PantheonTrailNow -State $State -Over; Save-PantheonTrailTileNames -Box $b; $b.SavedLooks = 0; $b.TileSet = ''; $b.TilePlace = ''; $b.World = ''; $b.Woke = @(); $b.Jumps = @(); $b.Places = @(); $b.Near = @(); $b.Events = @(); $b.Health = @(); $b.Tags = $null; $b.ClockOff = $null; $b.TileNames = @() }
        $b.LevelKey = $keys.level; $b.Mission = $keys.mission; $b.MissionName = [string]$a['name']; $b.MissionAt = [long]$a['startedAt']; $b.Level = [int]$b.Level + 1
    }
    Set-PantheonTrailLog -Box $b -Live $State.Live
    $b.Colour = [string]$user.liveTrailColour
    $b.Band = ([string]$user.liveTrailBand -eq 'on')   # the band drawn on the overlay only when asked; the mission's picture keeps it either way
    $b.On = $true
}

function Get-PantheonTrailCost {
    # What the trail's looks cost, for /api/perf. looksPerSecond, lookMs, busyPct (the share of the time the thread is at a look,
    # waiting for the game's window included) and cpuPct (its processor time, of one core; $null when Windows does not say):
    # the last ten seconds or so; top...: the most of any ten seconds; mean...: since the trail was switched on, pauses left out.
    param($Cost)
    if (-not $Cost) { return $null }
    $pct = { param($v) if ($v -lt 0) { $null } else { [math]::Round(100 * $v, 1) } }; $e = [math]::Max(1.0, $Cost.ElapsedMs)
    return [ordered]@{ looksPerSecond = [math]::Round($Cost.Rate, 1); lookMs = [math]::Round($Cost.LookMs, 1); busyPct = (& $pct $Cost.Busy); cpuPct = (& $pct $Cost.Cpu)
        topLooksPerSecond = [math]::Round($Cost.TopRate, 1); topBusyPct = (& $pct $Cost.TopBusy); topCpuPct = (& $pct $Cost.TopCpu)
        meanLooksPerSecond = [math]::Round(1000 * $Cost.Looks / $e, 1); meanLookMs = [math]::Round($Cost.SpentMs / [math]::Max(1, $Cost.Looks), 1); meanBusyPct = (& $pct ($Cost.SpentMs / $e)); meanCpuPct = $(if ($Cost.TopCpu -lt 0) { $null } else { & $pct ($Cost.CpuMs / $e) })
        seconds = [int]($Cost.ElapsedMs / 1000); cores = [Environment]::ProcessorCount }
}

function Set-PantheonTrailLog {
    # What the live reading of EE.log knows of the mission, for the map saved after it.
    param($Box, $Live)
    $b = $Box; $a = $Live.activity
    # The level's tileset once the log has named it (the way home keeps the mission's).
    # Its folder is the one its rooms are kept under: an Icebind run's is that of the rooms it borrows.
    $set = [string](Get-PantheonLiveTileset -Activity $a)
    $level = $(if ($set -and $a.Contains('levels')) { [string](@($a['levels'] | ForEach-Object { [string]$_.path } | Where-Object { $_ -like "/Lotus/Levels/Proc/$set/*" }) | Select-Object -Last 1) } else { '' })
    if ($set) { $own = [string](Get-PantheonTileLevelPlace -Level $level).set; $b.TileSet = $(if ($own) { $own } else { $set }) }
    $place = [string](Get-PantheonTilePlace -Node ([string]$a['node']) -Name ([string]$a['name']) -Nodes (Get-PantheonLiveNodeNames) -Level $level); if ($place) { $b.TilePlace = $place }
    # An open world, whose map never changes (Pantheon.Trail.psm1). Once told, it stays for the mission.
    if (-not $b['World'] -and $a['kind'] -eq 'mission') { $b.World = Get-PantheonWorldPlace -Levels @($(if ($a.Contains('levels')) { $a['levels'] | ForEach-Object { [string]$_.path } })) -Name ([string]$a['name']) }
    # When the log says the player was moved, the places it wrote of the player's own, and what happened. Its times are the
    # lines' own, never when they were read; ClockOff is what they lack to the PC's clock (the log says when it began
    # only to the second).
    $seen = Get-PantheonLiveClockOff -Live $Live; $off = $(if ($null -ne $seen) { [long]$seen } else { 0L }); $b.ClockOff = $seen
    if ($a['jumps']) { $b.Jumps = @($a['jumps'] | ForEach-Object { [long]$_.at + $off }) }
    if ($a['ownPositions']) { $b.Places = @($a['ownPositions'] | ForEach-Object { @{ at = [long]$_.at + $off; pos = $_.pos } }) }
    if ($a['nearPositions']) { $b.Near = @($a['nearPositions'] | ForEach-Object { @{ at = [long]$_.at + $off; pos = $_.pos } }) }   # (things the player was at, or a squad mate)
    if ($b['World'] -and $a['wokePositions']) { $b.Woke = @($a['wokePositions'] | ForEach-Object { @{ at = [long]$_.at + $off; pos = $_.pos } }) }   # (about where the squad was)
    if ($a['mapEvents']) { $b.Events = @($a['mapEvents']) }
    # What says which tile is the start, a vault, the extraction (Get-PantheonTileTagEvents). The most players it had: someone who left may have done a step.
    $most = [math]::Max([int]$a['squad'], $(if ($b['Tags']) { [int]$b.Tags.squad } else { 0 }))
    $b.Tags = @{ type = [string]$a['missionType']; squad = $most; client = [bool]$a['client']; spawnedAt = $a['spawnedAt']; extractAt = $a['extractAt'] }
    # The guarded things' health as it changed, for the playback (read and kept by Pantheon.Live.psm1).
    $guard = @(Get-PantheonLiveTargetHealth -Activity $a); if ($guard.Count) { $b.Health = $guard }
    if ($a['tileNames']) { $b.TileNames = @($a['tileNames'].Keys) }   # (written as the player leaves the level)
}

function Save-PantheonTrailTileNames {
    # The rooms the log named when the player left a mission's level, for the tile library, once the mission is behind (all
    # of them have come by then) and its map was made or is being made.
    param($Box)
    $names = [string[]]@($Box['TileNames'] | Where-Object { $_ })
    if (-not $names.Count -or -not $Box['Wide'] -or $Box['WideDone'] -ne [string]$Box['Mission'] -or $Box.Wide.Mission -ne [string]$Box['Mission'] -or $Box['TileNamesDone'] -eq [string]$Box['Mission']) { return }
    $Box.TileNamesDone = [string]$Box['Mission']; $Box.Wide.NameTiles($names)
}

function Save-PantheonTrailNow {
    # (plan 55, phase 3) The mission's picture and numbers saved for Lachesis, when the trail has looks it has not
    # saved yet (once at a pause or a mission's end, again if it goes on).
    # -Over: the mission is over, so the whole map is made of its wide samples too (once a mission: Box.WideDone).
    param($State, [switch]$Over)
    $b = $State.Trail.Box
    $trip = $b['Trip']
    $wide = $(if ($Over -and $b['Wide'] -and $b.Wide.Mission -eq [string]$b['Mission'] -and -not $b.Wide.Gone) { $b.Wide } else { $null })
    $looks = $(if ($trip) { $trip.Looks } else { 0 }) + $(if ($b['Other']) { $b.Other.Looks } else { 0 })
    if (-not $trip -or -not $b['MissionAt'] -or ($looks -le [int]$b['SavedLooks'] -and (-not $wide -or $b['WideDone'] -eq [string]$b['Mission']))) { return }
    $dev = $false; try { $dev = [bool](Test-PantheonDevBuild -Settings $State.Settings) } catch { Write-Verbose "Taken for no development build: $_" }
    # (2026-12-23) Counted as saved only when it was: a failed save is tried again at the next pause.
    try {
        $marks = $(if ($wide -and $b['Tags']) { @(Get-PantheonTileTagEvents -Mission $b.Tags -Events @($b['Events']) -ClockOff $b['ClockOff']) } else { @() })
        [void](Save-PantheonTrailRecord -Settings $State.Settings -Trip $trip -Name ([string]$b['MissionName']) -StartedAt ([long]$b['MissionAt']) -Wide $wide -TileSet ([string]$b['TileSet']) -Place ([string]$b['TilePlace']) -Jumps @($b['Jumps']) -Places @($b['Places']) -Near @($b['Near']) -Events @($b['Events']) -Health @($b['Health']) -ClockOff $b['ClockOff'] -Other $b['Other'] -TagMission $(if ($b['Tags']) { $b.Tags.type } else { '' }) -TagEvents $marks -KeepLooks:$dev -World ([string]$b['World']) -Woke @($b['Woke'])); $b.SavedLooks = $looks; if ($wide) { $b.WideDone = [string]$b['Mission'] } }
    catch { Write-PantheonStepError -State $State -Step 'Movement trail: the mission''s picture was not saved' -Err $_ }
}

function Update-PantheonDuviriDecreeShots {
    # (2026-12-16, asked: "Yes, record them") Dev builds: the Duviri recorder's decree screen pictures, taken when due
    # (never with screen reading off), and the screens read and written told in the watcher's feed.
    param($State)
    $w = $State.LogWatch
    if (-not $w -or -not $w['decreeShot'] -or -not $w['duviri']) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { return }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    try { foreach ($t in @(& $w['decreeShot'] $w['duviri'] $now)) { if ($t) { Add-PantheonLogWatchFeed -Watch $w -At $now -Kind 'duviri' -Text ([string]$t) } } }
    catch { Write-PantheonStepError -State $State -Step 'Duviri decree pictures' -Err $_ }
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
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    # (2026-12-16, asked) Survival and Void Cascade: the kill rate; Defense: the wave in lines (Get-PantheonLiveKillOverlay).
    $kr = Get-PantheonLiveKillOverlay -Activity $a -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if (-not $kr) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $State.Overlay.Box.Kills = @{ text = [string]$kr.text; exact = [bool]$kr.exact }
    $State.Overlay.Box.KillsAt = [DateTime]::UtcNow
}

function Get-PantheonOverlayAccount {
    # (2026-12-27, a review) The account whose boosters, Hex Overrides and calendar prizes the overlay shows: the one that
    # is logged in to the game, else the one chosen in Pantheon (Get-PantheonPlayAccountKey). Nothing when there is none.
    # Before, it was the account read last, so with two accounts on one PC the other one's could stand over the game.
    param($State)
    $key = Get-PantheonPlayAccountKey -Settings $State.Settings
    if ($key -notmatch '^[0-9a-f]{64}$') { return }
    Get-PantheonAccounts -Settings $State.Settings | Where-Object { [string]$_.key -ceq $key } | Select-Object -First 1
}

function Update-PantheonBoosterColumn {
    # (2026-12-15, asked) In a mission, the running boosters in a column of circles at the right edge, each
    # with its time left under it (Pantheon.Overlay.psm1 draws them, Box.Boosts; Get-PantheonLiveBoosterColumn says
    # which). The booster log is read again every 30 s, for the account playing (Get-PantheonOverlayAccount). They go when the helper stops
    # refreshing them (the mission over, the Esc menu, Warframe not in front).
    param($State)
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    if ($State.Live.escMenuAt) { return }
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $State.BoostLog -or ($nowMs - [long]$State.BoostLog.at) -gt 30000) {
        $spans = @()
        try {
            $acc = @(Get-PantheonOverlayAccount -State $State)
            if ($acc.Count) { $spans = @((Get-PantheonBoosterLog -Settings $State.Settings -Key ([string]$acc[0].key)).spans) }
        } catch { $spans = @() }
        $State.BoostLog = @{ at = $nowMs; spans = $spans }
    }
    # (2026-12-16) With the blessings the game's log has seen given or received since (the account copy lags).
    $items = @(Get-PantheonLiveBoosterColumnKept -Log $State.BoostLog -Live $State.Live -NowMs $nowMs -Activity $a)
    if (-not $items.Count) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    # (2026-12-26, wasted work) What is drawn is made once for the circles kept, not anew twice a second.
    $kept = $State.BoostLog['kept']
    if (-not $kept['drawn']) { $core = Join-Path (Join-Path $State.Settings.AppRoot 'img') 'core'; $kept['drawn'] = @($items | ForEach-Object { @{ icon = (Join-Path $core ([string]$_.icon)); short = $_.short; mult = $_.mult; to = [long]$_.to; ring = $_.ring; row = [int]$_['row']; col = [int]$_['col'] } }) }
    $State.Overlay.Box.Boosts = $kept.drawn
    $State.Overlay.Box.BoostsAt = [DateTime]::UtcNow
}

function Update-PantheonHexOverrides {
    # (2026-12-25, asked) In a 1999 mission, the Hex Overrides in force, listed left of the booster column
    # (Pantheon.Overlay.psm1 draws them, Box.Hex; Get-PantheonLiveHexOverrides says which). What the account has taken
    # and the calendar's year are read again every 30 s, only in such a mission. It goes when the helper stops
    # refreshing it, as the booster column does.
    param($State)
    if (-not $State.Live -or [long]$State.Live.offset -lt [long]$State.Live.fileLength) { return }
    $a = $State.Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    if ($State.Live.escMenuAt) { return }
    if (-not (Test-PantheonLive1999Mission -Activity $a)) { return }
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $State.HexTaken -or ($nowMs - [long]$State.HexTaken.at) -gt 30000) {
        $taken = $null; $calendar = $null
        try {
            $acc = @(Get-PantheonOverlayAccount -State $State)
            if ($acc.Count) { $taken = Get-PantheonCalendarTaken -Settings $State.Settings -Key ([string]$acc[0].key) }
            $view = Get-PantheonWorldViewKept -State $State
            if ($view -and $view.Contains('calendar')) { $calendar = $view.calendar }
        } catch { $taken = $null }
        $State.HexTaken = @{ at = $nowMs; taken = $taken; calendar = $calendar }
    }
    $hex = Get-PantheonLiveHexOverrides -Activity $a -Taken $State.HexTaken.taken -Calendar $State.HexTaken.calendar -NowMs $nowMs
    if (-not $hex) { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    $pics = Join-Path (Join-Path $State.Settings.AppRoot 'img') 'calendar'
    $State.Overlay.Box.Hex = @{ note = [string]$hex.note; rows = @($hex.rows | ForEach-Object { @{ text = $(if ([int]$_.count -gt 1) { "$($_.name) x$($_.count)" } else { [string]$_.name }); kind = [string]$_.kind; icon = $(if ($_.member) { Join-Path $pics ('hex-' + ([string]$_.member).ToLowerInvariant() + '.png') } else { '' }) } }) }
    $State.Overlay.Box.HexAt = [DateTime]::UtcNow
}

$script:CalendarScreenFailed = $false
function Import-PantheonCalendarScreen {
    # (2026-12-25) The calendar's finder (PantheonCalendar.cs), compiled the first time the 1999 computer is opened.
    if ('Pantheon.CalendarScreen' -as [type]) { return $true }
    if ($script:CalendarScreenFailed) { return $false }
    try {
        Add-Type -AssemblyName System.Drawing
        Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonCalendar.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing
        return $true
    } catch { $script:CalendarScreenFailed = $true; Write-Host "1999 calendar: the screen reader did not load: $($_.Exception.Message)"; return $false }
}

function Update-PantheonCalendarOwned {
    # (2026-12-25, asked) While the ship's 1999 computer is open (the log's word) and its calendar shows a prize day, how
    # many of each of the two prizes the account has, right above it (Pantheon.CalendarOwned.psm1). One picture of the
    # game's window at each look, read in memory and let go; none with screen reading or the overlay off, none away from the
    # computer. After ten minutes without the calendar it looks every 3 s only (a closing line may have been lost).
    param($State)
    $gone = { if ($State.Overlay -and $State.Overlay.Box -and $State.Overlay.Box['Prizes']) { $State.Overlay.Box['Prizes'] = $null } }
    $live = $State.Live
    # [?] The line is the messenger's, and whether it also closes when another of the computer's windows opens is not proven:
    # the look goes on for 15 s after it, and for as long as the calendar itself is still seen.
    $lately = $live -and [long]$live.pomLeftAt -and (($State.PrizeLook -and $State.PrizeLook.miss -eq 0) -or [Math]::Abs([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$live.pomLeftAt) -lt 15000)
    if (-not $live -or (-not [long]$live.pomAt -and -not $lately) -or ($live.activity -and $live.activity.kind -eq 'mission' -and $live.activity.state -eq 'playing')) { & $gone; $State.PrizeLook = $null; return }
    if ([long]$live.offset -lt [long]$live.fileLength) { return }
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off' -or $user.liveScreen -eq 'off' -or $env:PANTHEON_NO_SCREEN) { & $gone; return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $lk = $State.PrizeLook
    if (-not $lk) { $lk = @{ readAt = [long]0; calendar = $null; held = $null; file = ''; stamp = ''; at = [long]0; seenAt = $nowMs; lookAt = [long]0; x = -1.0; miss = 1 }; $State.PrizeLook = $lk }
    if ($nowMs - [long]$lk.seenAt -gt 600000 -and $nowMs - [long]$lk.lookAt -lt 3000) { return }
    # The season, and the account's counts: looked after every 5 s, the inventory read again only when its file is another.
    if ($nowMs - [long]$lk.readAt -gt 5000) {
        $lk.readAt = $nowMs
        $view = Get-PantheonWorldViewKept -State $State
        $cal = $(if ($view -and $view.Contains('calendar')) { $view.calendar } else { $null })
        $acc = @(Get-PantheonOverlayAccount -State $State)
        $file = $(if ($acc.Count) { Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $State.Settings) ([string]$acc[0].key)) 'inventory.json' } else { '' })
        $stamp = $(if ($file -and [IO.File]::Exists($file)) { "$file|$([IO.File]::GetLastWriteTimeUtc($file).Ticks)|$(if ($cal) { "$($cal.season)$($cal.year)" })" } else { '' })
        $lk.calendar = $cal
        if (-not $stamp) { $lk.held = $null; $lk.stamp = '' }
        elseif ($cal -and $stamp -ne $lk.stamp) {
            $h = Read-PantheonCalendarHeld -Path $file -Calendar $cal
            if ($h) { $lk.held = $h; $lk.stamp = $stamp }   # held open just then: the counts from before, and again in 5 s
        }
        $lk.at = $(if ($acc.Count -and $acc[0].PSObject.Properties['sourceTime'] -and $acc[0].sourceTime) { [long]$acc[0].sourceTime } else { [long]0 })
    }
    if (-not $lk.calendar) { & $gone; return }
    $months = Get-PantheonCalendarMonths -Season ([string]$lk.calendar.season)
    if (-not $months.Count) { & $gone; return }
    if (-not (Import-PantheonLiveVision) -or -not (Import-PantheonCalendarScreen)) { return }
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { & $gone; return }
    $area = [Pantheon.Vision]::ClientArea($win)
    if ($area.Width -le 0) { return }
    # The middle 4:3 of the window; once in four looks without the calendar, the whole of it.
    $lk.lookAt = $nowMs
    $mid = [int][Math]::Min($area.Width, [Math]::Ceiling($area.Height * 4 / 3.0)); $off = [int][Math]::Floor(($area.Width - $mid) / 2)
    if ($lk.x -ge 0 -or $lk.miss % 4 -eq 3) { $mid = $area.Width; $off = 0 }
    $bmp = [Pantheon.Vision]::CaptureWindow($win, (New-Object System.Drawing.Rectangle $off, 0, $mid, $area.Height))
    if (-not $bmp) { return }   # no picture this time says nothing: the label stands until it is 3 s old
    try {
        $r = [Pantheon.CalendarScreen]::Read($bmp, $months, [double]$lk.x)
        if ([long]$live.pomAt) { Save-PantheonScreenExample -State $State -Kind 'calendar' -Mission ([string]$live.pomAt) -Bitmap $bmp -Said $(if ($r.Found) { 'found' } else { 'none' }) }
        $labels = Get-PantheonCalendarLabels -Calendar $lk.calendar -Reading $r -Held $lk.held -At $lk.at -NowMs $nowMs -OffX $off
        # (2026-12-26, the owner: "clicking around the 1999 calendar and now the item counts stopped working") A development
        # build keeps a few of the looks to blame: a day with prizes and no label, and the calendar lost while labels stood.
        if (-not $labels -and [long]$live.pomAt) {
            $why = $(if (-not $r.Found) { if ($lk['labelled']) { 'lost' } } elseif (@(Get-PantheonCalendarPrizesShown -Calendar $lk.calendar -Reading $r -NowMs $nowMs -Any).Count) { "day$($r.Picked)_tiles$([int]$r.Tiles)" })
            if ($why) { Save-PantheonScreenExample -State $State -Kind 'calmiss' -Mission ([string]$live.pomAt) -Bitmap $bmp -Said $why }
        }
        $lk['labelled'] = [bool]$labels
    } finally { $bmp.Dispose() }
    if ($r.Found) { $lk.seenAt = $nowMs; $lk.miss = 0; if ($off -eq 0 -and $mid -gt $area.Height * 4 / 3.0 + 2) { $lk.x = $r.X } } else { $lk.miss = [int]$lk.miss + 1; $lk.x = -1.0 }
    if (-not $labels) { & $gone; return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = $area
    $State.Overlay.Box.Prizes = $labels
    $State.Overlay.Box.PrizesAt = [DateTime]::UtcNow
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
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $rings = @()
    # (2026-12-12) The Defense cryopod's ring, right of "Warframe Cryopod".
    $cr = Get-PantheonLiveCryopodRing -Activity $a -NowMs $nowMs
    if ($cr) { $rings = @(@{ pct = $cr.pct; y = $cr.y; x = 300; shield = $cr.shield; cryo = $true }) }
    # (2026-12-25) An Excavation's: one beside each excavator's line, right of its numbers.
    else { $rings = @(Get-PantheonLiveExcavatorRings -Activity $a -NowMs $nowMs | ForEach-Object { @{ pct = $_.pct; y = $_.y; x = 320; shield = $_.shield; cryo = $true } }) }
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
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    if ($rings.Count) { $State.Overlay.Box.Siphons = $rings; $State.Overlay.Box.SiphonsAt = [DateTime]::UtcNow }
    if ($lsl) {
        $hud = [Pantheon.HudPlace]::Of($State.Overlay.Box.Area.Width, $State.Overlay.Box.Area.Height)   # beside the percentage as this window shows it
        # (2026-12-15, the owner: "more resilient to freezing") clocks: the overlay counts the time down itself to when it
        # runs out, so it keeps going while the helper is busy (a bounty's seconds rounded up, as its text here is).
        $lsLabel = $(if ($lsl['label']) { $lsl['label'] + ': ' } else { 'Time Left: ' })
        $State.Overlay.Box.LifeLeft = @{ text = ($lsLabel + '{0}:{1:00}' -f [int][Math]::Floor($lsl.seconds / 60), ($lsl.seconds % 60)); x = [int]$hud.X($lsl.x); y = [int]$lsl.y
            clocks = $(if ($lsl['until']) { @(@{ field = 'text'; text = $lsLabel + '{t}'; to = [long]$lsl['until']; up = [bool]$lsl['up'] }) } else { $null }) }
        $State.Overlay.Box.LifeLeftAt = [DateTime]::UtcNow
    }
}

function Update-PantheonOverlay {
    # (s59, plan 46 C6) The live events marked to notify (downs, bosses, Black Rain, the health and reactant alerts)
    # as toasts over the game's window (in front or behind other programs: the owner, 2026-12-23) while the setting
    # liveOverlay is on. The window starts the first time there is something to show. (2026-12-23) While the game is
    # minimised the events are not taken: on its return those still under 20 s old show (Get-PantheonOverlayToasts'
    # own age rule) and older ones are left to the app's live page, where every event stays.
    param($State)
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).liveOverlay -eq 'off' -or $env:PANTHEON_OVERLAY -eq 'off') { return }
    if (-not (Import-PantheonLiveVision)) { return }
    $win = (Get-PantheonOverlayWindow)
    if ($win -eq [IntPtr]::Zero) { return }
    $toasts = @(Get-PantheonOverlayToasts -Live $State.Live -Seen $State.OverlaySeen -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()))
    if (-not $toasts.Count) { return }
    if ($State.Overlay -and $State.Overlay.Box.Ended) { if ($State.Overlay.Box.Error) { Write-PantheonStepError -State $State -Step 'Overlay stopped' -Err $State.Overlay.Box.Error }; $State.Overlay = $null }
    if (-not $State.Overlay) { try { $State.Overlay = Open-PantheonOverlay } catch { Write-PantheonStepError -State $State -Step 'No overlay' -Err $_; return } }
    $State.Overlay.Box.Area = [Pantheon.Vision]::ClientArea($win)
    foreach ($t in $toasts) { [void]$State.Overlay.Box.Queue.Add($t) }
}

# Set before first use: under strict mode a flag never set cannot be read, and the first look threw (s59: the owner saw
# no alerts over the game, and no boss bar, panel or reactant was read, in 0.1.36 to 0.1.38).
$script:LiveVisionFailed = $false; $script:SquadGlyphsFailed = $false; $script:PanelGlyphsFailed = $false; $script:PortauGlyphsFailed = $false
$script:PortauRankNames = @('A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K')   # slots 0-12
$script:DialogueFailed = $false   # (2026-12-27) the dialogue lines' code would not compile
$script:GameSoundReady = $false
$script:GameSoundFailed = $false   # (2026-12-27) Warframe's own sound can't be had on this PC
$script:TrailFailed = $false   # (plan 55) the movement trail's map matcher would not compile

function Read-PantheonLiveSquad {
    # (s59) Each teammate's reactant count in the squad panel (top right), top to bottom, as @{ y; text } (text '' or
    # with ? when not read). $null when the taught digits cannot be loaded.
    # Hud: how the window's shape places it (Pantheon.HudPlace); none: a 21:9 picture's places.
    param([System.Drawing.Bitmap]$Bitmap, $Hud = $null)
    if (-not $Hud) { $Hud = [Pantheon.HudPlace]::Measured }
    if ([Pantheon.Vision]::SquadGlyphCount -eq 0) {
        if ($script:SquadGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'squad-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Vision]::SetSquadGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [double[]]@($j.glyphs.aspect))
        } catch { $script:SquadGlyphsFailed = $true; return $null }
    }
    return @([Pantheon.Vision]::SquadRows($Bitmap, $Hud) | ForEach-Object { @{ y = $_.Y; text = $_.Text } })
}

function Read-PantheonLivePanel {
    # (s59) The numbers on the objective panel (top left) of one frame, as tokens with places in 1080-high pixels.
    # $null when the taught characters cannot be loaded.
    # -Tall: down to 520 rows, for the Kuva siphons' blocks under life support (two reach about 380).
    # -Faint: a fourth read for a timer the others did not find (Disruption's).
    # -Hud: how the window's shape places the panel (Pantheon.HudPlace); none: as on 21:9. The places given are always 21:9's.
    param([System.Drawing.Bitmap]$Bitmap, [switch]$Tall, [switch]$Faint, $Hud = $null)
    if (-not $Hud) { $Hud = [Pantheon.HudPlace]::Measured }
    if ([Pantheon.Vision]::PanelGlyphCount -eq 0) {
        if ($script:PanelGlyphsFailed) { return $null }
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'panel-glyphs.json') -Raw | ConvertFrom-Json
            [Pantheon.Vision]::SetPanelGlyphs([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [double[]]@($j.glyphs.aspect), [double[]]@($j.glyphs.rise))
            [Pantheon.NumberAt]::Teach([string[]]@($j.glyphs.label), [string[]]@($j.glyphs.bits), [double[]]@($j.glyphs.aspect), [double[]]@($j.glyphs.rise))
            [Pantheon.Vision]::PanelMaxScore = 90
        } catch { $script:PanelGlyphsFailed = $true; return $null }
    }
    $s = $Bitmap.Height / 1080.0
    $area = New-Object System.Drawing.Rectangle ([int]($Hud.X(30) * $s)), ([int](60 * $s)), ([int](430 * $s)), ([int]($(if ($Tall) { 460 } else { 260 }) * $s))
    # (2026-12-26, freezes) The three reads and what is taken from each are Pantheon.Vision's (ReadPanel). The reads were put together
    # here, each token held against each other one: a busy scene gives hundreds, and the look then took 1 to 3 s, with
    # everything the helper does waiting (53 times in one evening).
    return @(foreach ($m in [Pantheon.Vision]::ReadPanel($Bitmap, $area, $s, [bool]$Faint, $Hud)) { @{ kind = $m.Kind; value = $(if ($m.Kind -eq 'bar') { $m.Share } else { $m.Value }); of = $(if ($m.Kind -eq 'bar') { $null } else { $m.Of }); x = $m.X; y = $m.Y; after = $m.After; lead = $(if ($m.Kind -eq 'bar') { $null } else { $m.Lead }); hue = $m.Hue } })
}

function Read-PantheonLivePanelLook {
    # (2026-12-26) One look at the objective panel: what the panel's reader has, then each number read again at its own place by
    # NumberAt (PantheonVision.cs), the surer one taken. Used by the live look and by tools\Measure-PantheonPanel.ps1. $null when
    # nothing was read or the taught characters cannot be loaded.
    # Hud: as for Read-PantheonLivePanel.
    param([System.Drawing.Bitmap]$Bitmap, $Activity, [switch]$Siphons, $Hud = $null)
    if (-not $Hud) { $Hud = [Pantheon.HudPlace]::Measured }
    $mode = [string]$Activity.objective.mode
    # (2026-12-27: with nothing at all from the panel's reader, a faded panel, the second reader was never asked.)
    $tokens = @(Read-PantheonLivePanel -Bitmap $Bitmap -Tall:($Siphons -or $mode -eq 'excavation') -Faint:($mode -eq 'disruption') -Hud $Hud)
    if ([Pantheon.Vision]::PanelGlyphCount -eq 0) { return $null }
    if ($mode -eq 'survival') {
        # (2026-12-26) Life support by a reader of its own; where it stands on the way out only when it isn't at its usual place.
        # (2026-12-27: with the small map open it came up to 15 s late, as only the panel's reader saw it there) The panel stands
        # under the small map while that is shown. Looked for first where it was last, and at the other place when it isn't there.
        $under = [Pantheon.NumberAt]::UnderMap
        foreach ($down in $(if ($Activity.objective['panelDown']) { $under, 0 } else { 0, $under })) {
            $ls = [Pantheon.NumberAt]::Read($Bitmap, $Bitmap.Height, $(if ($down) { [Pantheon.NumberAt]::LifeSupportMap } else { [Pantheon.NumberAt]::LifeSupport }), $Hud)
            $low = $(if ($ls.Score -lt 0.6 -or $ls.Sign -lt 0.45) { [Pantheon.NumberAt]::Read($Bitmap, $Bitmap.Height, $(if ($down) { [Pantheon.NumberAt]::LifeSupportMapLow } else { [Pantheon.NumberAt]::LifeSupportLow }), $Hud) } else { $null })
            $tokens = @(Merge-PantheonLiveLifeSupport -Tokens $tokens -Seen $ls -Low $low -Down $down)
            if (@($tokens | Where-Object { $_.kind -eq 'percent' -and $_.x -ge 104 -and $_.x -le 126 -and $_.y -ge 136 + $down -and $_.y -le 196 + $down }).Count) { $Activity.objective['panelDown'] = $down; break }
        }
    }
    if ($mode -in 'armageddon', 'mirrordefense', 'interception', 'alchemy', 'netracell', 'disruption', 'excavation', 'defense', 'extermination', 'mobiledefense', 'sabotage') {
        # (2026-12-26) The other modes' numbers at their own places, by the same reader.
        $reads = @()
        foreach ($stage in 1, 2) {
            $reads += @(foreach ($w in @(Get-PantheonLiveNumberWants -Activity $Activity -Tokens $tokens -Stage $stage -Reads $reads)) {
                @{ want = $w; read = [Pantheon.NumberAt]::Read($Bitmap, $Bitmap.Height, (New-Object Pantheon.NumberField $w.left, $w.top, $w.slack, $w.rows, ([string[]]$w.forms), ([int[]]$w.heights) -Property @{ Hue = [string]$w.hue }), $Hud) }
            })
        }
        $tokens = @(Merge-PantheonLiveNumbers -Tokens $tokens -Reads $reads)
    }
    return $tokens
}

# (2026-12-28) The code a mission needs, compiled ahead beside the loop once Warframe runs. It was compiled in the loop at its
# first use, so the first mission after a start stood still for seconds (once 7.8 s, noted under the boss and Black Rain rings).
# In this order; each part's files are compiled together. The functions Import-PantheonLiveVision, -Trail and -VendorScreen use
# the same list, and wait for a part that is under way: two threads compiling it would make two of each class.
$script:PlayCode = [ordered]@{
    vision = @(@{ files = @('PantheonVision.cs') })
    trail  = @(@{ files = @('PantheonTrail.cs') },
        # (2026-12-25) The whole map after a mission and the tile library, with a person's corrections of the tiles (PantheonTileFix.cs,
        # PantheonTileReview.cs) and what happens in them (PantheonTileTags.cs, PantheonTileTagFill.cs), on their own: without them the trail is still read.
        @{ files = @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs', 'PantheonTileFix.cs', 'PantheonTileReview.cs', 'PantheonTileTags.cs', 'PantheonTileTagFill.cs'); use = @('Pantheon.TileFixes', 'Pantheon.TileTags'); without = "the whole map's part" },
        # The corner minimap, on its own too: without it only the big map is read.
        @{ files = @('PantheonTrailMini.cs'); without = "the minimap's part" })
    vendor = @(@{ files = @('PantheonVendor.cs') })
    sound  = @(@{ files = @('PantheonSound.cs'); refs = @('System.Core') })
    # The dialogue lines' ear, matcher and book (development builds only).
    dialogue = @(@{ files = @('PantheonVoice.cs', 'PantheonVoiceListen.cs', 'PantheonPressCue.cs', 'PantheonPickupCue.cs', 'PantheonDialogue.cs'); refs = @('System.Core') })
    # What a mission starts on a thread of its own, started ahead too: the loop waited for each to come up. Neither shows
    # or looks at anything before the loop has taken it (Receive-PantheonMadeAhead).
    overlay = @(@{ files = @(); start = 'overlay' })
    trailReader = @(@{ files = @(); start = 'trailReader' })
}
$script:MadeAhead = $null   # what was started ahead and not taken yet: overlay, trailReader
$script:CodeAhead = $null   # @{ Box; Shell; Handle } while the code is compiled ahead
$script:CodeAheadAsked = $false   # once in a run of Pantheon
$script:CodeAheadWaitMs = 30000
$script:AddPlayCode = {
    # Compiles parts of $script:PlayCode. Gives what is left out as text. Throws when a part's first files don't compile; with
    # -Box (ahead, on a thread of its own) that is noted in it instead: the part is compiled again where it is needed, and why it fails is told there.
    param([string]$Root, $Parts, $Box = $null)
    if ($Box) { [System.Threading.Thread]::CurrentThread.Priority = 'BelowNormal' }
    Add-Type -AssemblyName System.Drawing
    foreach ($k in @($Parts.Keys)) {
        try {
            foreach ($p in @($Parts[$k])) {
                try {
                    if ($p['start'] -eq 'overlay') { Import-Module (Join-Path $Root 'Pantheon.Overlay.psm1') -DisableNameChecking; $Box.made.overlay = Start-PantheonOverlay; continue }
                    if ($p['start'] -eq 'trailReader') { Import-Module (Join-Path $Root 'Pantheon.Trail.psm1') -DisableNameChecking; $Box.made.trailReader = Start-PantheonTrailReader -CornerKeep $Box['cornerKeep']; continue }
                    Add-Type -LiteralPath @($p.files | ForEach-Object { Join-Path $Root $_ }) -ReferencedAssemblies @($(if ($p.ContainsKey('refs')) { $p.refs } else { 'System.Drawing', 'System.Core' }))
                    foreach ($t in @($p['use'])) { if ($t) { ($t -as [type])::Use() } }
                } catch { if (-not $p['without']) { throw }; $w = "$($p['without']) did not load: $($_.Exception.Message)"; if ($Box) { [void]$Box.said.Add($w) } else { $w } }
            }
        } catch { if (-not $Box) { throw }; [void]$Box.said.Add($_.Exception.Message) } finally { if ($Box) { $Box.done[$k] = $true } }
    }
}

function Start-PantheonCodeAhead {
    # Starts the compiling of what the player's settings use, on a thread of its own; once in a run. Returns whether it started.
    param($State)
    if ($script:CodeAheadAsked -or -not $State.Live -or ($env:PANTHEON_TEST -and $env:PANTHEON_CODE_AHEAD -ne '1') -or -not (Test-PantheonEeGameOn)) { return $false }
    $script:CodeAheadAsked = $true
    $u = Get-PantheonUserSettings -Shared -Settings $State.Settings; $over = $u.liveOverlay -ne 'off' -and $env:PANTHEON_OVERLAY -ne 'off'; $screen = $u.liveScreen -ne 'off' -and -not $env:PANTHEON_NO_SCREEN
    $parts = [ordered]@{}
    if (($over -or $screen) -and -not ('Pantheon.Vision' -as [type])) { $parts.vision = $script:PlayCode.vision }
    if ($over) { $parts.overlay = $script:PlayCode.overlay }
    if ($over -and $screen -and $u.liveTrail -eq 'on' -and -not ('Pantheon.TrailMatcher' -as [type])) { $parts.trail = $script:PlayCode.trail }
    if ($over -and $screen -and $u.liveTrail -eq 'on') { $parts.trailReader = $script:PlayCode.trailReader }
    if ($screen -and $u.liveVendorPrices -eq 'on' -and -not ('Pantheon.VendorScreen' -as [type])) { $parts.vendor = $script:PlayCode.vendor }
    if ($u.liveDialogue -eq 'on' -and $env:PANTHEON_DIALOGUE -ne 'off' -and (Test-PantheonOwnerBuild -Settings $State.Settings)) {
        if (-not ('Pantheon.DialogueBook' -as [type])) { $parts.dialogue = $script:PlayCode.dialogue }
        if ($u.liveDialogueSound -eq 'on' -and -not ('Pantheon.GameSound' -as [type])) { $parts.sound = $script:PlayCode.sound }
    }
    if (-not $parts.Count) { return $false }
    $script:MadeAhead = [hashtable]::Synchronized(@{})
    $box = [hashtable]::Synchronized(@{ done = @{}; said = (New-Object System.Collections.ArrayList); made = $script:MadeAhead; cornerKeep = $(if ($State.PSObject.Properties['LogWatch'] -and $State.LogWatch) { $State.LogWatch['cornerKeep'] }) })
    foreach ($k in $parts.Keys) { $box.done[$k] = $false }
    $shell = [powershell]::Create()
    [void]$shell.AddScript($script:AddPlayCode.ToString()).AddArgument($PSScriptRoot).AddArgument($parts).AddArgument($box)
    $script:CodeAhead = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

function Wait-PantheonCodeAhead {
    # Whether a part may be used or compiled here: at once unless it is being compiled ahead; then after that has ended. False
    # when that takes longer than $script:CodeAheadWaitMs: not there yet, ask again.
    # -NoWait: false at once, for what the next look may as well ask for.
    param([string]$Part, [switch]$NoWait)
    $j = $script:CodeAhead
    if (-not $j) { return $true }
    $until = [DateTime]::UtcNow.AddMilliseconds($(if ($NoWait) { 0 } else { $script:CodeAheadWaitMs }))
    while (-not $j.Handle.IsCompleted -and $j.Box.done.ContainsKey($Part) -and -not $j.Box.done[$Part]) { if ([DateTime]::UtcNow -ge $until) { return $false }; Start-Sleep -Milliseconds 20 }
    if ($j.Handle.IsCompleted) {
        $script:CodeAhead = $null; foreach ($w in @($j.Box.said)) { if ($w) { Write-Host "Made ready for a mission: $w" } }
        try { $j.Shell.Dispose() } catch { Write-Verbose 'its thread had ended already' }
    }
    return $true
}

function Receive-PantheonMadeAhead {
    # What was started ahead, once: from then on it is the caller's. $null when there is none, or it has ended since.
    param([string]$Part)
    if (-not (Wait-PantheonCodeAhead -Part $Part)) { throw 'it is still being started' }
    if (-not $script:MadeAhead -or -not $script:MadeAhead[$Part]) { return $null }
    $made = $script:MadeAhead[$Part]; $script:MadeAhead.Remove($Part)
    if ($made.Box.Ended) { return $null }
    return $made
}

function Open-PantheonOverlay {
    # The overlay for the loop: the one started ahead, else a new one.
    $made = Receive-PantheonMadeAhead -Part 'overlay'
    if ($made) { return $made }
    return (Start-PantheonOverlay)
}

function Import-PantheonLiveVision {
    # The screen reader (PantheonVision.cs), compiled ahead or the first time it is needed. False when it cannot be.
    if ('Pantheon.Vision' -as [type]) { return $true }
    if ($script:LiveVisionFailed -or -not (Wait-PantheonCodeAhead -Part 'vision')) { return $false }
    if ('Pantheon.Vision' -as [type]) { return $true }
    try { [void](& $script:AddPlayCode $PSScriptRoot @{ vision = $script:PlayCode.vision }); return $true }
    catch { $script:LiveVisionFailed = $true; Write-Host "Live companion: the screen reader did not load: $($_.Exception.Message)"; return $false }
}

function Import-PantheonGameSound {
    # (2026-12-27) Warframe's own sound (PantheonSound.cs), compiled the first time something listens. False when it cannot be, or
    # when this Windows can't give one program's sound: then nothing is listened to, never the whole PC instead.
    if ($script:GameSoundFailed) { return $false }
    if ($script:GameSoundReady) { return $true }
    if (-not (Wait-PantheonCodeAhead -Part 'sound' -NoWait)) { return $false }
    try {
        if (-not ('Pantheon.GameSound' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonSound.cs'))) -Language CSharp -ReferencedAssemblies System.Core }
        $build = 0; [void][int]::TryParse([string](Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction SilentlyContinue).CurrentBuild, [ref]$build)
        if ($build -and $build -lt [Pantheon.GameSound]::NeedsBuild) { throw "Windows build $build can't give the sound of one program ($([Pantheon.GameSound]::NeedsBuild) or newer can)" }
        $script:GameSoundReady = $true
        return $true
    } catch { $script:GameSoundFailed = $true; Write-Host "Live companion: Warframe's sound is not listened to: $($_.Exception.Message)"; return $false }
}

function Import-PantheonTrail {
    # (plan 55) The movement trail's map matcher, the whole map and the tiles ($script:PlayCode.trail), compiled ahead or the
    # first time a trail needs them. False when it cannot be.
    if (-not (Wait-PantheonCodeAhead -Part 'trail')) { return $false }   # (first: its parts come one after the other)
    if ('Pantheon.TrailMatcher' -as [type]) { return $true }
    if ($script:TrailFailed) { return $false }
    try { foreach ($w in @(& $script:AddPlayCode $PSScriptRoot @{ trail = $script:PlayCode.trail })) { if ($w) { Write-Host "Movement trail: $w" } }; return $true }
    catch { $script:TrailFailed = $true; Write-Host "Movement trail: the map matcher did not load: $($_.Exception.Message)"; return $false }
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
    Write-PantheonStepError -State $State -Step 'EE.log' -Err $w.lastResult.problem
    return $true
}

function Get-PantheonEeIdleMs {
    # (0.1.89, the helper's memory) How long (ms) EE.log must be quiet before what the readings keep is let go: 10
    # minutes. PANTHEON_EELOG_IDLE_MS sets it for the checks.
    $v = [long]0
    if ([long]::TryParse([string]$env:PANTHEON_EELOG_IDLE_MS, [ref]$v) -and $v -gt 0) { return $v }
    return [long]600000
}

# (2026-12-26, the helper's memory) A background job's shell holds all it worked with as long as anything holds the shell,
# also after Dispose and after its runspace was let go: the modules it loaded, the log's text, every match found in it. Each
# job stayed in the helper's state until the next of its kind, so after the first reading of a 45 MB log its text and 32,000 matches stayed (the count showed about 90 MB)
# for hours, and an account import's runspace likewise (found by counting what the helper holds, 7:10 AM that day).
$script:DoneJobNames = @('DataJob', 'CatalogueJob', 'ShopJob', 'AccountJob', 'LedgerJob', 'EeJob', 'EeKindsJob', 'NewsJob', 'OverframeJob', 'VideosJob', 'TilesJob', 'WatchJob')
$script:DoneJobsEveryMs = 10000

function Clear-PantheonDoneJobs {
    # Lets the shell of each ended job go. The job itself stays, the same object with its Box or Progress, so what asks how it
    # ended still can: in place of the shell and the handle stand small ones that say the same (ended; how, and why it failed).
    # In the loop every 10 seconds; -Now: at once. Returns how many it let go of.
    param($State, [long]$NowMs = 0, [switch]$Now)
    if ($NowMs -le 0) { $NowMs = Get-PantheonNowMs }
    if (-not $State.PSObject.Properties['DoneJobsAt']) { $State | Add-Member -NotePropertyName DoneJobsAt -NotePropertyValue ([long]0) }
    if (-not $Now -and ($NowMs - $State.DoneJobsAt) -lt $script:DoneJobsEveryMs) { return 0 }
    $State.DoneJobsAt = $NowMs; $n = 0
    foreach ($name in $script:DoneJobNames) {
        $j = $(if ($State.PSObject.Properties[$name]) { $State.$name } else { $null })
        if (-not $j -or -not $j.PSObject.Properties['Shell'] -or $j.Shell -isnot [System.Management.Automation.PowerShell] -or -not $j.Handle.IsCompleted) { continue }
        $info = $j.Shell.InvocationStateInfo; $why = $(if ($info.Reason) { [string]$info.Reason.Message } else { '' })
        $gone = [pscustomobject]@{ InvocationStateInfo = [pscustomobject]@{ State = [string]$info.State; Reason = [pscustomobject]@{ Message = $why } } }
        $gone | Add-Member -MemberType ScriptMethod -Name Dispose -Value { }
        try { $j.Shell.Dispose() } catch { Add-PantheonFault -Step 'A done job let go' -Err $_ }
        $j.Shell = $gone; $j.Handle = [pscustomobject]@{ IsCompleted = $true }
        if ($j.PSObject.Properties['Runspace']) { $j.Runspace = $null }
        $n++
    }
    return $n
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
    [void](Clear-PantheonDoneJobs -State $State -Now)   # (2026-12-26) the ended reading held the runspace's whole content
    if ((Clear-PantheonEeSessionFilesIdle -NowMs $NowMs -IdleMs $IdleMs) -gt 0) { $did = $true }
    if ((Clear-PantheonEventCacheIdle -NowMs $NowMs -IdleMs $IdleMs) -gt 0) { $did = $true }   # (2026-12-25) and the account events' (EvCache)
    if ($did) {
        $w.droppedAt = $NowMs; $w.drops = [long]$w.drops + 1
        Set-PantheonGcDue -State $State -Why 'idle'   # (2026-12-23) what was let go, collected at the next quiet moment
    }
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'EE.log line kinds')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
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

# ---- (2026-12-23, the account import race) A session the EE.log reading could not save, tried again by a growing wait ----
# 30 s, 2 min, then 10 min (one step error each), so a session file that can never be written (a folder that refuses,
# a full disk) costs one reading per wait, not one at every watch. Two tracks: 'save', the present session, tried by a
# whole reading of the log; 'reread', an older session read again by today's parser, tried by its re-read alone. A
# new log or a changed one starts a track over (the next reading tries anyway); once the game is closed and three tries
# at the longest wait have failed, the track stops until the next start or a changed log.
$script:EeRetryWaitsMs = @(30000, 120000, 600000)

function Get-PantheonEeRetryTracks {
    param($Watch)
    if (-not $Watch.PSObject.Properties['retry']) {
        $Watch | Add-Member -NotePropertyName retry -NotePropertyValue @{ save = @{ fails = 0; at = [long]0; stamp = ''; stopped = $false }; reread = @{ fails = 0; at = [long]0; stamp = ''; stopped = $false } }
    }
    return $Watch.retry
}

function Set-PantheonEeRetryFailed {
    param($Track, [long]$NowMs, [string]$Stamp)
    $Track.fails++
    $Track.at = $NowMs + $script:EeRetryWaitsMs[[Math]::Min($Track.fails, $script:EeRetryWaitsMs.Count) - 1]
    if ($Stamp) { $Track.stamp = $Stamp }
}

function Reset-PantheonEeRetry {
    param($Track)
    $Track.fails = 0; $Track.at = [long]0; $Track.stamp = ''; $Track.stopped = $false
}

function Test-PantheonProgramRuns {
    # Whether a program of this name (without .exe) runs: from Windows' list of names (Pantheon.LoopLook.Runs), or .NET's where
    # that does not compile.
    param([string]$Name)
    if (Import-PantheonLoopCode) { return [Pantheon.LoopLook]::Runs($Name) }
    $found = @([System.Diagnostics.Process]::GetProcessesByName($Name)); foreach ($p in $found) { $p.Dispose() }
    return [bool]$found.Count
}

function Test-PantheonEeGameOn {
    if ($env:PANTHEON_TEST_GAME_RUNNING) { return ($env:PANTHEON_TEST_GAME_RUNNING -eq '1') }
    return (Test-PantheonProgramRuns -Name 'Warframe.x64')
}

function Step-PantheonEeRetry {
    # What the watch does for the tracks at this look: 'read' (read the log again for the present session), 'reread'
    # (re-read the older sessions alone), or '' (nothing due). -Stamp: the log's stamp now.
    param($Watch, [string]$Stamp, [long]$NowMs)
    $tracks = Get-PantheonEeRetryTracks -Watch $Watch
    foreach ($name in 'save', 'reread') {
        $tr = $tracks[$name]
        if ($tr.fails -gt 0 -and $tr.stamp -and $Stamp -ne $tr.stamp) { Reset-PantheonEeRetry -Track $tr }   # a changed or new log: over
    }
    foreach ($name in 'save', 'reread') {
        $tr = $tracks[$name]
        if ($tr.fails -le 0 -or $tr.stopped -or $NowMs -lt $tr.at) { continue }
        if ($tr.fails -ge ($script:EeRetryWaitsMs.Count + 3) -and -not (Test-PantheonEeGameOn)) { $tr.stopped = $true; continue }
        $tr.at = [long]::MaxValue   # until this try's answer (Set-PantheonEeRetryFailed or Reset-PantheonEeRetry)
        return $(if ($name -eq 'save') { 'read' } else { 'reread' })
    }
    return ''
}

function Start-PantheonEeRereadJob {
    # (2026-12-23) Only the older sessions' re-read (Update-PantheonEeReread), in the readings' kept runspace, for a
    # session the last one could not save: the present log is not read for it. One job at a time, as the readings.
    param($State)
    if ($State.EeJob -and -not $State.EeJob.Handle.IsCompleted) { return $false }
    if ((Test-PantheonEeKindsJobRunning -State $State)) { return $false }
    if ((Test-PantheonLedgerJobRunning -State $State)) { return $false }
    if ($State.EeJob) { try { $State.EeJob.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ state = 'running'; startedAt = (Get-PantheonNowMs); result = $null })
    $shell = [powershell]::Create()
    $shell.Runspace = Get-PantheonEeReader -State $State
    $job = {
        param($ModulePath, $Settings, $Box, $Stamp)
        try { [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
        try {
            if ($global:PantheonEeReaderStamp -cne $Stamp -or -not (Get-Command 'Update-PantheonEeReread' -ErrorAction SilentlyContinue)) {
                $global:PantheonEeReaderStamp = $null
                Import-Module $ModulePath -Force
                $global:PantheonEeReaderStamp = $Stamp
            }
            $n = Update-PantheonEeReread -Settings $Settings
            $p = [string](& (Get-Module Pantheon.EeLog) { $script:EeRereadProblem })
            $Box.result = [pscustomobject]@{ ok = $true; rereadOnly = $true; reread = $n; rereadProblem = $p; problem = '' }
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.result = [pscustomobject]@{ ok = $false; rereadOnly = $true; rereadProblem = $_.Exception.Message; problem = $_.Exception.Message } }
        $Box.finishedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'EE.log, own read')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument((Get-PantheonModuleFilesStamp))
    $State.EeJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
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
        $w.handled = $true
        $res = $State.EeJob.Box.result
        $rereadOnly = [bool]($res -and $null -ne $res.PSObject.Properties['rereadOnly'] -and $res.rereadOnly)
        # (2026-12-23) an older session's re-read alone leaves the last reading's result and times as they were: /api/eelog
        # shows that reading, and the next one waits by it
        if (-not $rereadOnly) { $w.lastResult = $res }
        if ($State.EeJob.Box['state'] -eq 'failed' -and $res -and -not $rereadOnly) { Write-PantheonStepError -State $State -Step 'EE.log: reading' -Err $res.problem }   # (2026-12-26)
        # (2026-12-23) A session the reading could not save (a file held open, a folder refusing): one step error, and it
        # is tried again after a growing wait (Step-PantheonEeRetry): the present session by a whole reading of the log,
        # an older session read again only by its own re-read (Start-PantheonEeRereadJob), never the whole log for it.
        $sp = $(if ($res -and $null -ne $res.PSObject.Properties['saveProblem']) { [string]$res.saveProblem } else { '' })
        $rp = $(if ($res -and $null -ne $res.PSObject.Properties['rereadProblem']) { [string]$res.rereadProblem } else { '' })
        $tracks = Get-PantheonEeRetryTracks -Watch $w
        if (-not $rereadOnly) {
            if ($sp) { Write-PantheonStepError -State $State -Step 'EE.log: session saved' -Err $sp; Set-PantheonEeRetryFailed -Track $tracks.save -NowMs $now -Stamp ([string]$w.readStamp) }
            elseif ($res -and $res.ok) { Reset-PantheonEeRetry -Track $tracks.save }
        }
        if ($rp) { Write-PantheonStepError -State $State -Step 'EE.log: session read again' -Err $rp; Set-PantheonEeRetryFailed -Track $tracks.reread -NowMs $now -Stamp ([string]$w.readStamp) }
        elseif ($res -and $res.ok) { Reset-PantheonEeRetry -Track $tracks.reread }
        # (2026-12-15) When the reading ended and how long it took: the next one waits by that.
        $box = $State.EeJob.Box
        if (-not $rereadOnly) {
            $w.endedAt = $now
            # (2026-12-26) how the readings went, counted for memory.jsonl: a whole reading again and again shows there
            if ($res -and $res.PSObject.Properties['how'] -and $res.how -and $w.PSObject.Properties['ways']) { $way = (@($res.how['parse'], $res.how['parseWhy'], $res.how['keptNext']) -join '|'); if ($w.ways.ContainsKey($way) -or $w.ways.Count -lt 20) { $w.ways[$way] = 1 + [int]$w.ways[$way] } }
            $w.tookMs = [Math]::Max([long]0, $(if ($box['finishedAt']) { [long]$box['finishedAt'] } else { $now }) - [long]$box['startedAt'])
            [void](Request-PantheonGcAfterEeRead -State $State -Result $res)
        }
        # (2026-12-15) The reading's shell and runspace are let go now, not when the next reading starts.
        try { $State.EeJob.Shell.Dispose() } catch { }
    }
    # (2026-12-18, wave C [68]) A reading that does not end is stopped after Get-PantheonEeReadMaxMs (Test-PantheonEeJobHung).
    [void](Test-PantheonEeJobHung -State $State -NowMs $now)
    # (0.1.89, the helper's memory) What the readings keep is let go once the log has been quiet a while (Clear-PantheonEeIdleMemory).
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).eelog -ne 'on') { [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now); return }
    $path = Get-PantheonEeLogPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $w.found = $false; [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now); return }
    $w.found = $true
    $info = Get-Item -LiteralPath $path
    $stamp = '{0}|{1}' -f $info.LastWriteTimeUtc.Ticks, $info.Length
    [void](Clear-PantheonEeIdleMemory -State $State -NowMs $now -Stamp $stamp)
    # (2026-12-23) a session that could not be saved, tried again when its wait is over (Step-PantheonEeRetry)
    $retry = Step-PantheonEeRetry -Watch $w -Stamp $stamp -NowMs $now
    if ($retry -eq 'read') { $w.readStamp = $null }
    elseif ($retry -eq 'reread') { if (-not (Start-PantheonEeRereadJob -State $State)) { (Get-PantheonEeRetryTracks -Watch $w).reread.at = $now + 2000 } else { $w.handled = $false } }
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'news')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.News.psm1')).AddArgument($State.Settings).AddArgument($user).AddArgument($box).AddArgument([bool]$Force)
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'Overframe')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Overframe.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument($Text).AddArgument([bool]$Again)
    $State.OverframeJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    return $true
}

$script:InUseIdleMs = 300000   # no key or mouse for this long: nobody is using Pantheon (Get-PantheonUpdateMoment, in a browser)

function Get-PantheonUpdateMoment {
    # Whether a downloaded update may go in now, which starts Pantheon again: 'now', 'ask' (a good moment, but Pantheon is
    # being used: its page asks the player first) or 'wait'. (2026-12-27, the owner: at a hub, "if pantheon is not the front
    # window it will update. If pantheon is the front window a pop-up will ask"; the same with Warframe closed.)
    # 'wait': while an account import runs. While Warframe runs also: everywhere but on the ship or in a hub, for 45 s after
    # arriving there and 2 minutes after a mission's end (its map and card are finished by then), during a game of Portau or
    # a trade, in the Simulacrum, and where the log does not say (live reading off, not caught up).
    # 'ask': Pantheon's window is the one in front, however long nobody touched the PC; or its site browser is open, whose
    # pages would be closed. In a browser it can't be told whether the page is in front: with Warframe closed, a key or
    # mouse used in the last 5 minutes stands for that.
    # -GameRuns and -IdleMs (the tests) stand for the process check and Windows' last key or mouse move.
    param($State, $GameRuns = $null, [long]$NowMs = 0, $IdleMs = $null)
    if ($State.PSObject.Properties['AccountJob'] -and $State.AccountJob -and -not $State.AccountJob.Handle.IsCompleted) { return 'wait' }
    if ($null -eq $GameRuns) { $GameRuns = Test-PantheonEeGameOn }
    if ($GameRuns) {
        if ($NowMs -le 0) { $NowMs = Get-PantheonNowMs }
        $live = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
        if (-not $live -or -not $live.activity -or [long]$live.offset -lt [long]$live.fileLength) { return 'wait' }
        $a = $live.activity
        if ([string]$a.kind -ne 'hub' -or [string]$a.state -ne 'playing' -or [string]$a.name -eq 'Simulacrum') { return 'wait' }
        if (($NowMs - [long]$a.startedAt) -lt 45000) { return 'wait' }
        if ($live.previous -and [string]$live.previous.kind -eq 'mission' -and ($NowMs - [long]$live.previous.endedAt) -lt 120000) { return 'wait' }
        if ($live.tradeOpen -or (Test-PantheonPortauOn -State $State)) { return 'wait' }
    }
    if ($State.PSObject.Properties['SiteBrowser'] -and $State.SiteBrowser) { return 'ask' }
    $window = $(if ($State.PSObject.Properties['Window']) { $State.Window } else { $null })
    if ($window) { return $(if ($window.Box['Front']) { 'ask' } else { 'now' }) }
    if ($GameRuns) { return 'now' }
    if ($null -eq $IdleMs) { $IdleMs = $(if ('Pantheon.HelperWindow' -as [type]) { [Pantheon.HelperWindow]::IdleMs() } else { -1 }) }
    return $(if ([long]$IdleMs -ge 0 -and [long]$IdleMs -lt $script:InUseIdleMs) { 'ask' } else { 'now' })
}

function Get-PantheonUpdateAsk {
    # The version the page is to ask about now (/api/status, app/js/appupdate.js), or ''.
    param($State)
    $ready = [string]$State.AppUpdateWatch.ready
    if (-not $ready -or (Get-PantheonUpdateMoment -State $State) -ne 'ask') { return '' }
    return $ready
}

function Get-PantheonQuietStart {
    # How the start after an update nobody pressed for opens (PANTHEON_QUIET_START): 'shown' (Pantheon's window comes back in
    # its place, behind the others, without the focus), 'hidden' (it was put away, and stays so), or '' as always.
    # (2026-12-26, a real update: the window stood in front for 13 seconds with the game closed) Also without the game, since
    # whatever is being typed elsewhere would lose the focus; as always only when Pantheon's window is the one in use, or
    # Pantheon runs in the browser.
    param($State, $GameRuns = $null)
    if ($null -eq $GameRuns) { $GameRuns = Test-PantheonEeGameOn }
    if (-not $GameRuns -and (-not $State.Window -or $State.Window.Box.Front)) { return '' }
    return $(if ($State.Window -and -not $State.Window.Box.Hidden) { 'shown' } else { 'hidden' })
}

function Start-PantheonLauncherAgain {
    # Starts a launcher after an update, its console minimized: never a console on the screen (the owner, 2026-12-27). Pressed
    # for: it may take the focus, so that Pantheon's window comes to the front.
    # -Quiet (Get-PantheonQuietStart): its console comes minimized and leaves the
    # focus where it is (7; Start-Process's own Minimized takes it), until the start puts it away, and the
    # new Pantheon is told to take no focus from the game. The word goes by the environment, which only the process
    # started here gets. Not hidden: Pantheon starts no hidden PowerShell.
    param([string]$Launcher, [string]$Folder, [string]$Quiet = '')
    if (-not $Quiet) { Start-Process -FilePath $Launcher -WorkingDirectory $Folder -WindowStyle Minimized | Out-Null; return }
    $env:PANTHEON_QUIET_START = $Quiet
    try { [void](New-Object -ComObject WScript.Shell).Run('"' + $Launcher + '"', 7, $false) }
    finally { Remove-Item Env:PANTHEON_QUIET_START -ErrorAction SilentlyContinue }
}

function Restart-PantheonInstalled {
    # Starts the installed Pantheon's launcher (the version current.txt names) and ends this one. -Quiet: Get-PantheonQuietStart.
    param($State, [string]$Quiet = '')
    $launcher = Join-Path (Get-PantheonInstallRoot) 'Start-Pantheon.cmd'
    if (-not (Test-Path -LiteralPath $launcher)) { return $false }
    if (Get-PantheonNewerInstalled -RepoRoot $State.Settings.RepoRoot -Current $script:PantheonVersion) { Move-PantheonShortcutsTo -Settings $State.Settings -Launcher $launcher }
    Start-PantheonLauncherAgain -Launcher $launcher -Folder (Get-PantheonInstallRoot) -Quiet $Quiet
    $State.Running = $false
    return $true
}

function Move-PantheonShortcutsTo {
    # Move-PantheonShortcuts where this copy may touch shortcuts at all; a fault there never holds up the start.
    param($Settings, [string]$Launcher)
    if (-not (Test-PantheonFirstShortcutsAllowed)) { return }
    try { [void](Move-PantheonShortcuts -Settings $Settings -Launcher $Launcher) } catch { Write-Host "Shortcuts: $($_.Exception.Message)" }
}

function Invoke-PantheonHandOver {
    # (2026-12-27) A folder the player once unpacked is started again (an old shortcut, the friend link, the wake task) though
    # its update is installed: the installed Pantheon is started in its place. (2026-12-28, the owner: after an update "only
    # launches the update") Also with "Install updates by themselves" off, since that one was installed by a press, and from the
    # folder of an older installed version. Returns whether it was started. Nothing of this start is lost: nothing is open yet.
    param($Settings)
    if ($env:PANTHEON_APPUPDATE -eq 'off' -or $Settings.DryRun) { return $false }
    $new = Get-PantheonNewerInstalled -RepoRoot $Settings.RepoRoot -Current $script:PantheonVersion
    if (-not $new) { return $false }
    Move-PantheonShortcutsTo -Settings $Settings -Launcher $new.launcher
    $quiet = $(if (@('shown', 'hidden') -contains $env:PANTHEON_QUIET_START) { [string]$env:PANTHEON_QUIET_START } else { '' })
    try { Start-PantheonLauncherAgain -Launcher $new.launcher -Folder (Split-Path -Parent $new.launcher) -Quiet $quiet }
    catch { Write-Host "The installed Pantheon $($new.version) could not be started: $($_.Exception.Message)"; if ($quiet) { $env:PANTHEON_QUIET_START = $quiet }; return $false }
    Write-Host "Pantheon $($new.version) is installed; starting it instead of this older copy."
    return $true
}

function Test-PantheonDevChannel {
    # (2026-12-24, the owner: "I want the dev build I have installed on my PC to update from the private dev github repo")
    # Whether this copy is a development folder set up for that: it has the git remote tools\Pantheon.DevUpdate.psm1 reads.
    # Asked once a start, when the module is loaded too and the commit this helper runs is noted. tools\ never ships, so a
    # player's copy always answers no and hears of the public repository's releases (Pantheon.AppUpdate.psm1).
    param($State)
    $w = $State.AppUpdateWatch
    if ($null -eq $w.dev) {
        $w.dev = $false
        $module = Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\Pantheon.DevUpdate.psm1'
        if ($env:PANTHEON_APPUPDATE -ne 'off' -and (Test-PantheonDevBuild -Settings $State.Settings) -and (Test-Path -LiteralPath $module)) {
            Import-Module $module -Force -DisableNameChecking
            if (Test-PantheonDevRemote -RepoRoot $State.Settings.RepoRoot) {
                $w.devHead = Get-PantheonDevHead -RepoRoot $State.Settings.RepoRoot
                $w.dev = $true
            }
        }
    }
    return [bool]$w.dev
}

function Get-PantheonUpdateStatus {
    # /api/appupdate's answer: a development folder's own updates, or the public repository's releases.
    param($State, $User)
    if (Test-PantheonDevChannel -State $State) { return (Get-PantheonDevUpdateStatus -Settings $State.Settings -User $User -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot -StartHead $State.AppUpdateWatch.devHead) }
    return (Get-PantheonAppUpdateStatus -Settings $State.Settings -User $User -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot)
}

function Restart-PantheonDevFolder {
    # Starts this development folder's launcher and ends this helper, so that the updated code runs. -Quiet: Get-PantheonQuietStart.
    param($State, [string]$Quiet = '')
    Start-PantheonLauncherAgain -Launcher (Join-Path $State.Settings.RepoRoot 'Start-Pantheon.cmd') -Folder $State.Settings.RepoRoot -Quiet $Quiet
    $State.Running = $false
}

function Update-PantheonDevUpdateWatch {
    # A development folder's look for updates: every 30 minutes a git fetch in a process of its own, whose end a later pass
    # takes up. With "Install updates by themselves" on, what is new is taken in and Pantheon starts again on it when
    # Get-PantheonUpdateMoment says so (or the player, asked by the page), and a commit that would not go in is not tried twice.
    param($State, [long]$NowMs, $User)
    $w = $State.AppUpdateWatch; $repo = $State.Settings.RepoRoot
    if ($w.devFetch) {
        if (-not (Test-PantheonDevFetchDone -Run $w.devFetch)) { return }
        $run = $w.devFetch; $w.devFetch = $null
        [void](Complete-PantheonDevCheck -Settings $State.Settings -RepoRoot $repo -Run $run -NowMs $NowMs)
    }
    elseif (($NowMs - [long](Read-PantheonDevUpdateState -Settings $State.Settings).checkedAt) -ge $script:DevUpdateEveryMs) { $w.devFetch = Start-PantheonDevFetch -RepoRoot $repo; return }
    # (the last look's answer first: asking git costs a process each time)
    if ($User.appAutoUpdate -ne 'on' -or -not [int](Read-PantheonDevUpdateState -Settings $State.Settings).behind) { $w.ready = ''; return }
    $moment = Get-PantheonUpdateMoment -State $State
    if ($moment -eq 'wait' -or ($moment -eq 'ask' -and $w.ready)) { return }
    $st = Get-PantheonUpdateStatus -State $State -User $User
    $w.ready = $(if ($st.canInstall -and -not $st.failed) { [string]$st.latest } else { '' })
    if (-not $w.ready -or $moment -ne 'now') { return }
    $r = Install-PantheonDevUpdate -Settings $State.Settings -RepoRoot $repo -Running
    if ($r.ok) { Write-Host "Development folder updated to $($r.version); starting it."; Restart-PantheonDevFolder -State $State -Quiet (Get-PantheonQuietStart -State $State) }
}

function Test-PantheonLinkTakeover {
    # Whether the friend link, whose script is in -Folder, becomes this copy's: when that script is gone, or belongs to an
    # older Pantheon. A development folder takes it only when the script is gone, and only as the checkout itself: a worktree
    # (its .git is a file) is made for a test and deleted after it, which is how the link came to name a missing folder.
    param($Settings, [string]$Folder)
    if ($Folder -eq $Settings.RepoRoot) { return $false }
    $gone = -not [System.IO.File]::Exists((Join-Path (Join-Path $Folder 'helper') 'Open-PantheonLink.ps1'))
    if (Test-PantheonDevBuild -Settings $Settings) { return ($gone -and [System.IO.Directory]::Exists((Join-Path $Settings.RepoRoot '.git'))) }
    return ($gone -or (Test-PantheonOlderCopy -Folder $Folder -RepoRoot $Settings.RepoRoot))
}

function Update-PantheonLinkStarter {
    # (2026-12-28) The friend link (Mitra's switch) names a script in the folder of the version that was running when it was
    # switched on, which goes with the next update: it is made this copy's when Test-PantheonLinkTakeover says so.
    # Returns the older folder, for the tidying, or ''. A test's helper leaves the real link alone.
    param($Settings)
    if ($env:PANTHEON_HOME -and -not $env:PANTHEON_LINK_KEY) { return '' }
    # (read here: the module of the friends' features is only loaded when there is something to change)
    $key = $(if ($env:PANTHEON_LINK_KEY) { [string]$env:PANTHEON_LINK_KEY } else { 'HKCU:\Software\Classes\pantheon' }) + '\shell\open\command'
    if (-not (Test-Path -LiteralPath $key)) { return '' }
    $command = [string](Get-Item -LiteralPath $key).GetValue('')
    $m = [regex]::Match($command, '"([^"]+)\\helper\\Open-PantheonLink\.ps1"')
    if (-not $m.Success) { return '' }
    $folder = $m.Groups[1].Value
    if (-not (Test-PantheonLinkTakeover -Settings $Settings -Folder $folder)) { return '' }
    $there = [System.IO.File]::Exists($folder + '\helper\Open-PantheonLink.ps1')
    [void](Set-PantheonLinkSwitch -Settings $Settings -On $true)
    return $(if ($there) { $folder } else { '' })
}

function Start-PantheonAppUpdateJob {
    # (2026-12-27) The part of an update that waits for the internet, in a background runspace at the lowest priority, so
    # that nothing else stands still for it: -Kind 'look' (the latest release) or 'download' (its zip, checked and kept,
    # Save-PantheonAppUpdate). (2026-12-28) Or 'tidy': the older copies taken off this PC (Complete-PantheonUpdate; reading a
    # whole folder's files takes too long for the loop). The job writes no state: Update-PantheonAppUpdateWatch takes its answer up.
    param($State, [string]$Kind)
    $box = [hashtable]::Synchronized(@{ kind = $Kind; release = $null; version = ''; problem = ''; tidied = $null; shortcuts = $false; starters = @() })
    if ($Kind -eq 'tidy') {
        $box.shortcuts = [bool](Test-PantheonFirstShortcutsAllowed)
        try { $box.starters = @(Update-PantheonLinkStarter -Settings $State.Settings) } catch { Write-PantheonStepError -State $State -Step 'The friend link after an update' -Err $_ }
    }
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Known, $Box)
        $thread = [System.Threading.Thread]::CurrentThread; $was = $thread.Priority; $thread.Priority = [System.Threading.ThreadPriority]::Lowest
        try {
            Import-Module $ModulePath -DisableNameChecking
            if ($Box.kind -eq 'look') { $Box.release = Get-PantheonLatestRelease }
            elseif ($Box.kind -eq 'tidy') {
                Import-Module (Join-Path (Split-Path -Parent $ModulePath) 'Pantheon.OldCopies.psm1') -DisableNameChecking
                $Box.tidied = Complete-PantheonUpdate -Settings $Settings -RepoRoot $Settings.RepoRoot -Shortcuts ([bool]$Box.shortcuts) -Starters @($Box.starters)
            }
            else { $Box.version = Save-PantheonAppUpdate -Settings $Settings -State $Known -RepoRoot $Settings.RepoRoot }
        } catch { $Box.problem = $_.Exception.Message } finally { $thread.Priority = $was }
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'Pantheon updates')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.AppUpdate.psm1')).AddArgument($State.Settings).AddArgument((Read-PantheonAppUpdateState -Settings $State.Settings)).AddArgument($box)
    $State.AppUpdateWatch.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}

function Complete-PantheonAppUpdateJob {
    # An ended job's answer into appupdate.json. A download that failed is tried again after an hour, then two, up to six.
    param($State, [long]$NowMs)
    $w = $State.AppUpdateWatch; $box = $w.job.Box
    try { $w.job.Shell.Dispose() } catch { Write-Host "Pantheon updates: the ended work could not be let go ($($_.Exception.Message))." }
    $w.job = $null
    if ($box.kind -eq 'look') { [void](Invoke-PantheonAppUpdateCheck -Settings $State.Settings -NowMs $NowMs -Found @{ release = $box.release; problem = $box.problem }); return }
    $saved = Read-PantheonAppUpdateState -Settings $State.Settings
    if ($box.kind -eq 'tidy') {
        # What was still in use is tried again after 10 minutes, three times, then every hour, for as long as Pantheon runs.
        $w.tidied = $true; $w.tidyTries++
        $done = $box.tidied; $again = [bool](-not $done -or @($done.left).Count)
        $w.tidyAt = $(if ($again) { $NowMs + $(if ($w.tidyTries -le 3) { 600000 } else { 3600000 }) } else { [long]::MaxValue })
        if ($box.problem) { Write-PantheonStepError -State $State -Step 'Older versions' -Err $box.problem }
        if ($done) { $saved.before = @($done.before); $saved.leftBehind = @($done.left); Write-PantheonAppUpdateState -Settings $State.Settings -State $saved }
        return
    }
    if ($box.problem) { $w.downloadTries++; $w.downloadFailedAt = $NowMs; $saved.downloadProblem = $box.problem }
    else { $w.downloadTries = 0; $w.downloadFailedAt = 0; $saved.downloaded = [string]$box.version; $saved.downloadProblem = $null }
    Write-PantheonAppUpdateState -Settings $State.Settings -State $saved
}

function Update-PantheonAppUpdateWatch {
    # (s57) Pantheon's own updates: once a minute, when the check is on and an hour has passed, ask GitHub for the latest
    # release. With auto update on (never in a development folder), a newer release is downloaded at once,
    # whatever is played meanwhile, and goes in when Get-PantheonUpdateMoment says so, or when the player says yes to the
    # page. A copy the player unpacked gets it as the installed copy, which is started in its place. Looked at every 15 s while one is on its way or waits. PANTHEON_APPUPDATE=off turns all of it off (tests, the stand-in).
    param($State)
    if ($env:PANTHEON_APPUPDATE -eq 'off') { return }
    $now = Get-PantheonNowMs
    $w = $State.AppUpdateWatch
    if (($now - $w.checkedAt) -lt 60000) { return }
    $w.checkedAt = $now
    # Once a start, after a minute (the version before has ended by then): what earlier updates left is deleted.
    $tidy = $false
    if (-not $w.tidied -and -not $w.job -and ($now - [long]$State.StartedAt) -ge 60000) { $tidy = $true; Limit-PantheonIdleBrowsers -DataRoot $State.Settings.DataRoot; try { Limit-PantheonDataFiles -Settings $State.Settings } catch { Write-PantheonStepError -State $State -Step 'Old files' -Err $_ } }
    if ($w.job) {
        if (-not $w.job.Handle.IsCompleted) { $w.checkedAt = $now - 45000; return }
        Complete-PantheonAppUpdateJob -State $State -NowMs $now
    }
    if ($w.tidied -and $now -ge [long]$w.tidyAt) { $tidy = $true }
    if ($tidy) {
        if (Test-PantheonDeveloperCopy -RepoRoot $State.Settings.RepoRoot) {
            # (a development folder deletes no copies; only a friend link that names a missing folder is put right)
            $w.tidied = $true; $w.tidyAt = [long]::MaxValue
            try { [void](Update-PantheonLinkStarter -Settings $State.Settings) } catch { Write-PantheonStepError -State $State -Step 'The friend link' -Err $_ }
        }
        else { Start-PantheonAppUpdateJob -State $State -Kind 'tidy'; $w.checkedAt = $now - 45000; return }
    }
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.appUpdateCheck -ne 'on') { $w.ready = ''; return }
    if (Test-PantheonDevChannel -State $State) { Update-PantheonDevUpdateWatch -State $State -NowMs $now -User $user; if ($w.ready -or $w.devFetch) { $w.checkedAt = $now - 45000 }; return }
    $saved = Read-PantheonAppUpdateState -Settings $State.Settings
    if (($now - [long]$saved.checkedAt) -ge $script:AppUpdateEveryMs) { Start-PantheonAppUpdateJob -State $State -Kind 'look'; $w.checkedAt = $now - 45000; return }
    $w.ready = ''
    if ($user.appAutoUpdate -ne 'on') { return }
    $st = Get-PantheonAppUpdateStatus -Settings $State.Settings -User $user -Current $script:PantheonVersion -RepoRoot $State.Settings.RepoRoot
    if ($st.developer) { return }
    if (-not $st.restartNeeded) {
        if (-not $st.canInstall -or ($st.installedCopy -and [string]$st.installed -eq [string]$st.latest) -or $st.installProblem) { return }
        if (-not $st.downloaded) {
            # (not before the tidying above: it deletes unfinished downloads)
            if ($w.tidied -and ($now - [long]$w.downloadFailedAt) -ge 3600000 * [math]::Min(6, [int]$w.downloadTries)) { Start-PantheonAppUpdateJob -State $State -Kind 'download'; $w.checkedAt = $now - 45000 }
            return
        }
    }
    $w.ready = [string]$(if ($st.restartNeeded) { $st.installed } else { $st.latest }); $w.checkedAt = $now - 45000
    if ((Get-PantheonUpdateMoment -State $State) -ne 'now') { return }
    if (-not $st.restartNeeded) {
        $r = Install-PantheonAppUpdate -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -NowMs $now
        if (-not $r.ok) { $w.ready = ''; return }
        Write-Host "Pantheon $($r.version) installed; starting it."
    }
    [void](Restart-PantheonInstalled -State $State -Quiet (Get-PantheonQuietStart -State $State))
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
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
    if ($user.news -ne 'on') { return }
    if (-not (Test-PantheonNewsDueNow -Settings $State.Settings -User $user -NowMs $now)) { return }
    try { [void](Get-PantheonWorldStateNow -State $State) } catch { Add-PantheonFault -Step 'World state' -Err $_ }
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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'videos')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Videos.psm1')).AddArgument($State.Settings).AddArgument($box).AddArgument([bool]$Force)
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
    if ((Get-PantheonUserSettings -Shared -Settings $State.Settings).videos -eq 'off') { return }
    if ($State.VideosJob -and -not $State.VideosJob.Handle.IsCompleted) { return }
    $store = Get-PantheonVideosStore -Settings $State.Settings
    if (-not @(Get-PantheonVideosDue -Settings $State.Settings -Store $store -NowMs $now).Count) { return }
    [void](Start-PantheonVideosJob -State $State)
}

function Update-PantheonTilesWatch {
    # (2026-12-25) Once on this PC: the level maps kept before the tile library was there are read into it
    # (Invoke-PantheonTilesFeed says which; they are only read), and once more where that was done before places were kept; and once the Icebind tiles in it get their place. With Warframe closed, in a background runspace at the
    # lowest priority. Looked for every 5 minutes until it is done; a run that failed is told once and tried again at the
    # next start. PANTHEON_TILES_AUTO=0 turns it off; a test run only with =1.
    param($State)
    $now = Get-PantheonNowMs
    $j = $State.TilesJob
    if ($j -and $j.Handle.IsCompleted -and -not $j.Box.told) { $j.Box.told = $true; if ($j.Box.problem) { Write-PantheonStepError -State $State -Step 'Tiles: the kept maps could not be read into the library' -Err $j.Box.problem }; try { $j.Shell.Dispose() } catch { } }
    if (($now - [long]$State.TilesWatchAt) -lt 300000) { return }
    $State.TilesWatchAt = $now
    if ($env:PANTHEON_TILES_AUTO -eq '0' -or ($env:PANTHEON_TEST -and $env:PANTHEON_TILES_AUTO -ne '1')) { return }
    if ($j -and (-not $j.Handle.IsCompleted -or $j.Box.problem)) { return }
    $dir = Join-Path $State.Settings.DataRoot 'tiles'
    if (-not ((Test-Path -LiteralPath (Join-Path $dir 'maps')) -or (Test-Path -LiteralPath (Join-Path $dir 'library\tiles.bin'))) -or -not ((Test-PantheonTilesFeedDue -Settings $State.Settings) -or (Test-PantheonTileCutsDue -Settings $State.Settings))) { return }
    $nodes = Get-PantheonLiveNodeNames; if (-not $nodes -or -not $nodes.Count) { return }   # (the star chart's names say which planet a map is of)
    if (Test-PantheonEeGameOn) { return }
    if (-not (Import-PantheonTrail)) { return }   # (compiled here, once: two threads compiling it would make two of each class)
    $box = [hashtable]::Synchronized(@{ result = $null; problem = ''; told = $false; stop = $false; nodes = $nodes.Clone() })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Box)
        try { Import-Module $ModulePath; if (Test-PantheonTilesFeedDue -Settings $Settings) { $Box.result = Invoke-PantheonTilesFeed -Settings $Settings -Box $Box -Nodes $Box.nodes }; if (Test-PantheonTileCutsDue -Settings $Settings) { Invoke-PantheonTileCuts -Settings $Settings -Box $Box } } catch { $Box.problem = $_.Exception.Message }
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'tiles')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Tiles.psm1')).AddArgument($State.Settings).AddArgument($box)
    $State.TilesJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}

function Update-PantheonTileShareWatch {
    # (2026-12-25) Every 10 minutes, with Warframe closed: one step of sending this PC's map tiles (Send-PantheonTileShare
    # decides whether anything is due), in a background runspace, so a slow relay holds nothing up. Only where the tile
    # library has something ready or something was sent before; else the module is not even loaded. Off in tests, but with
    # PANTHEON_TILE_SHARE=1. -Now: at once, for a deletion the player just asked for.
    param($State, [switch]$Now)
    $at = Get-PantheonNowMs
    if (-not $Now -and ($at - [long]$State.TileShareAt) -lt 600000) { return }
    $State.TileShareAt = $at
    if ($env:PANTHEON_TEST -and $env:PANTHEON_TILE_SHARE -ne '1') { return }
    $j = $State.TileShareJob
    if ($j) {
        if (-not $j.Handle.IsCompleted) { return }
        if ($j.Box.problem) { Write-PantheonStepError -State $State -Step 'Map tiles: sending failed, tried again later' -Err $j.Box.problem }
        $off = $j.Box.did -eq 'no'; $j.Shell.Dispose(); $State.TileShareJob = $null
        if ($off -and -not $Now) { $State.TileShareAt = $at + 3000000; return }   # the player said no: looked at once an hour
    }
    if (-not $Now -and (Test-PantheonEeGameOn)) { return }
    $dir = Join-Path $State.Settings.DataRoot 'tiles'
    if (-not (Test-Path -LiteralPath (Join-Path $dir 'share-ready.json')) -and -not (Test-Path -LiteralPath (Join-Path $dir 'share.json'))) { return }
    $box = [hashtable]::Synchronized(@{ did = ''; problem = '' })
    $shell = [powershell]::Create()
    $job = {
        param($Modules, $Settings, $NowMs, $Box)
        try { foreach ($m in $Modules) { Import-Module $m }; $Box.did = Send-PantheonTileShare -Settings $Settings -NowMs $NowMs } catch { $Box.problem = $_.Exception.Message }
    }
    $mods = @('Pantheon.Relay.psm1', 'Pantheon.TileShare.psm1' | ForEach-Object { Join-Path $PSScriptRoot $_ })
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'tile sharing')).AddArgument($mods).AddArgument($State.Settings).AddArgument($at).AddArgument($box)
    $State.TileShareJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}
function Get-PantheonTileSend {
    # (2026-12-27) What the button "Send my reviewed tiles" would send (tools\Send-ReviewedTiles.ps1 -Count) and how the last
    # press went: { can; tiles; tagged; retired; running; sent; same; problem }. can: only a development copy has the script.
    param($State)
    $tool = Join-Path ([string]$State.Settings.RepoRoot) 'tools\Send-ReviewedTiles.ps1'; $j = $State.TileSendJob
    $out = [ordered]@{ can = [bool]($State.Settings.RepoRoot -and (Test-Path -LiteralPath $tool)); tiles = 0; tagged = 0; retired = 0; running = [bool]($j -and -not $j.Handle.IsCompleted); sent = $null; same = $false; problem = '' }
    if (-not $out.can) { return $out }
    try { $n = & $tool -File (Join-Path $State.Settings.DataRoot 'tiles\share-ready.json') -Count; $out.tiles = $n.sent; $out.tagged = $n.tagged; $out.retired = $n.retired } catch { $out.problem = $_.Exception.Message }
    if ($j -and -not $out.running) { if ($j.Box.problem) { $out.problem = $j.Box.problem } elseif ($j.Box.result) { $out.sent = $j.Box.result.sent; $out.same = $j.Box.result.same } else { $out.problem = 'Nothing is known of the sending. Try again.' } }
    return $out
}
function Start-PantheonTileSend {
    # Sends them, in a background runspace: only ever from a press of that button. In tests only to PANTHEON_TILES_REPO.
    param($State)
    $j = $State.TileSendJob; if ($j -and -not $j.Handle.IsCompleted) { return }
    if ($j) { try { $j.Shell.Dispose() } catch { } }
    $box = [hashtable]::Synchronized(@{ result = $null; problem = '' }); $shell = [powershell]::Create()
    $job = {
        param($Tool, $File, $Repo, $Test, $Box)
        try {
            if ($Test -and -not $Repo) { throw 'A test sends nothing.' }
            $Box.result = $(if ($Test) { & $Tool -File $File -Repo $Repo } else { & $Tool -File $File })
        } catch { $Box.problem = $_.Exception.Message }
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'reviewed tiles')).AddArgument((Join-Path $State.Settings.RepoRoot 'tools\Send-ReviewedTiles.ps1')).AddArgument((Join-Path $State.Settings.DataRoot 'tiles\share-ready.json')).AddArgument([string]$env:PANTHEON_TILES_REPO).AddArgument([bool]$env:PANTHEON_TEST).AddArgument($box)
    $State.TileSendJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}
function Update-PantheonTileSyncWatch {
    # (2026-12-27) Every 10 minutes, with Warframe closed: whether the daily look for newer common map tiles is due, or the
    # player's own tiles changed (Invoke-PantheonTileSync says what it does), in a background runspace at the lowest
    # priority. Warframe's start ends it. Off in tests, but with PANTHEON_TILE_SYNC=1.
    param($State)
    $at = Get-PantheonNowMs; $j = $State.TileSyncJob; $again = $false
    if ($j -and $j.Handle.IsCompleted) {
        if ($j.Box.problem) { Write-PantheonStepError -State $State -Step 'Map tiles: the common ones could not be read, tried again later' -Err $j.Box.problem }
        $again = $j.Box.look -eq 'classes'; $j.Shell.Dispose(); $State.TileSyncJob = $null
        if ($again -and -not (Import-PantheonTrail)) { $State.TileSyncAt = $at + 86400000; return }   # (compiled here, once: two threads compiling it would make two of each class)
    }
    if (-not $again -and ($at - [long]$State.TileSyncAt) -lt 600000) { return }
    $State.TileSyncAt = $at
    if ($State.TileSyncJob -or ($env:PANTHEON_TEST -and $env:PANTHEON_TILE_SYNC -ne '1') -or (Test-PantheonEeGameOn)) { return }
    if (-not (Test-PantheonTileSyncDue -Settings $State.Settings -NowMs $at)) { return }
    $box = [hashtable]::Synchronized(@{ look = ''; problem = ''; stop = $false })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $NowMs, $Box)
        $thread = [System.Threading.Thread]::CurrentThread; $was = $thread.Priority; $thread.Priority = [System.Threading.ThreadPriority]::Lowest
        try { Import-Module $ModulePath; $Box.look = (Invoke-PantheonTileSync -Settings $Settings -NowMs $NowMs -Box $Box).look } catch { $Box.problem = $_.Exception.Message } finally { $thread.Priority = $was }
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'common tiles')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.TileSync.psm1')).AddArgument($State.Settings).AddArgument($at).AddArgument($box)
    $State.TileSyncJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}
function Get-PantheonErrorShareInfo {
    # What an error report says of this copy and what is taken out of it: @{ app; win; names }. names: the Windows user, the
    # PC and the in-game names of the accounts here.
    param($Settings)
    $app = [string]$script:PantheonVersion
    if ($app -and (Test-PantheonDevBuild -Settings $Settings)) { $app += '-dev' }
    $names = New-Object System.Collections.ArrayList
    foreach ($n in $env:USERNAME, $env:COMPUTERNAME, $(if ($env:USERPROFILE) { Split-Path -Leaf $env:USERPROFILE })) { if ($n) { [void]$names.Add([string]$n) } }
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (Test-Path -LiteralPath $root) { foreach ($d in [System.IO.Directory]::GetDirectories($root)) { $n = Get-PantheonAccountDisplayName -Settings $Settings -Key (Split-Path -Leaf $d); if ($n) { [void]$names.Add($n) } } }
    return @{ app = $app; win = [Environment]::OSVersion.Version.ToString(3); names = [string[]]$names.ToArray() }
}
function Update-PantheonErrorReportWatch {
    # (2026-12-26) Every 10 minutes, with Warframe closed: one error report, when one is due (Send-PantheonErrorReports
    # decides), in a background runspace, so a slow relay holds nothing up. Off in tests, but with PANTHEON_ERROR_SHARE=1.
    param($State)
    $at = Get-PantheonNowMs
    if (($at - [long]$State.ErrorShareAt) -lt 600000) { return }
    $State.ErrorShareAt = $at
    if ($env:PANTHEON_TEST -and $env:PANTHEON_ERROR_SHARE -ne '1') { return }
    $j = $State.ErrorShareJob
    if ($j) {
        if (-not $j.Handle.IsCompleted) { return }
        if ($j.Box.problem) { Write-Host "Error reports: sending failed ($($j.Box.problem)); tried again later." }
        $off = $j.Box.did -eq 'off'; $j.Shell.Dispose(); $State.ErrorShareJob = $null
        if ($off) { $State.ErrorShareAt = $at + 3000000; return }   # switched off, or not in this version: looked at once an hour
    }
    if (Test-PantheonEeGameOn) { return }
    $box = [hashtable]::Synchronized(@{ did = ''; problem = '' }); $info = Get-PantheonErrorShareInfo -Settings $State.Settings
    $shell = [powershell]::Create()
    $job = {
        param($Modules, $Settings, $Setting, $NowMs, $Info, $Box)
        try { foreach ($m in $Modules) { Import-Module $m }; $Box.did = Send-PantheonErrorReports -Settings $Settings -Setting $Setting -NowMs $NowMs -App $Info.app -Win $Info.win -Names $Info.names } catch { $Box.problem = $_.Exception.Message }
    }
    $mods = @('Pantheon.Relay.psm1', 'Pantheon.ErrorReports.psm1' | ForEach-Object { Join-Path $PSScriptRoot $_ })
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'error reports')).AddArgument($mods).AddArgument($State.Settings).AddArgument([string](Get-PantheonUserSettings -Settings $State.Settings).errorShare).AddArgument($at).AddArgument($info).AddArgument($box)
    $State.ErrorShareJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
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
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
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
        # (2026-12-28) No full collection of its own any more: it stopped every thread for a third of a second after each
        # mission, and the import's comes once this job has ended (Test-PantheonGcJobsBusy).
    }
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'watch list')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')).AddArgument($State.Settings.AppRoot).AddArgument($Signature.raw).AddArgument($inventory).AddArgument($goalsJson).AddArgument((Get-PantheonWatchPath -Settings $State.Settings)).AddArgument($Signature.text).AddArgument($box).AddArgument($shopsJson).AddArgument($recordJson).AddArgument($copyAt)
    $State.WatchJob = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
    $State.Watch.jobHandled = $false
    return $true
}

$script:FoundryKept = $null   # (2026-12-23) Invoke-PantheonFoundryAlerts: @{ stamp; pending = @(@{ type; ms }); reads }

function Invoke-PantheonFoundryAlerts {
    # (s57, the owner: a red pip "when there's a new item to claim from the foundry", and the phone alert offered with it)
    # Each build in the account copy's PendingRecipes whose CompletionDate has passed is ready to claim (the account holds
    # no flag: it stays listed until claimed; seen in the game, s57): one phone alert each, once, when the Foundry alerts
    # are switched on. Runs from the helper's loop at most once a minute; only the saved inventory is read.
    param($State, [long]$NowMs)
    $kairos = Get-PantheonKairos -Settings $State.Settings
    if (-not ($kairos.phone.on -and $kairos.phone.topic -and $kairos.phone.foundry)) { $script:FoundryKept = $null; return 0 }   # alerts off: let go
    if (($NowMs - [long]$State.Watch.foundryAt) -lt 60000) { return 0 }
    $State.Watch.foundryAt = $NowMs
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if (-not $user.account) { return 0 }
    $path = Get-PantheonAccountFile -Settings $State.Settings -Key $user.account -Name 'inventory.json'
    if (-not $path) { return 0 }
    # (2026-12-23, memory) The builds in the foundry, kept per file stamp (path, length, write time): the ~6 MB inventory
    # was read and parsed every minute. Read again when the file changes; let go when the alerts are switched off.
    $stamp = $null
    try { $fi = New-Object System.IO.FileInfo($path); if (-not $fi.Exists) { return 0 }; $stamp = $path + '|' + $fi.Length + '|' + $fi.LastWriteTimeUtc.Ticks } catch { return 0 }
    if (-not ($script:FoundryKept -and $script:FoundryKept.stamp -ceq $stamp)) {
        $inv = $null
        try { $inv = [System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json } catch { return 0 }
        $pending = @(foreach ($p in @($inv.PendingRecipes)) {
            if (-not $p -or -not $p.ItemType) { continue }
            $ms = 0L; $d = $p.CompletionDate
            if ($d -and $d.PSObject.Properties['$date']) { $x = $d.'$date'; if ($x -and $x.PSObject.Properties['$numberLong']) { [void][long]::TryParse([string]$x.'$numberLong', [ref]$ms) } else { [void][long]::TryParse([string]$x, [ref]$ms) } }
            if ($ms -le 0) { continue }
            [pscustomobject]@{ type = [string]$p.ItemType; ms = $ms }
        })
        $inv = $null
        $script:FoundryKept = @{ stamp = $stamp; pending = $pending; reads = $(if ($script:FoundryKept) { [int]$script:FoundryKept.reads + 1 } else { 1 }) }
    }
    $sent = 0
    foreach ($p in @($script:FoundryKept.pending)) {
        $ms = [long]$p.ms
        if ($ms -gt $NowMs) { continue }
        $tail = ($p.type -split '/')[-1] -replace '[^A-Za-z0-9]', ''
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

function Get-PantheonUpdaterEvery {
    # (2026-12-27, the helper's memory) How long (ms) until the game updater's next step: 15 seconds while an update, a wake or
    # the way back to sleep is under way, else a minute: a step makes some 5 MB of throwaway memory to find the same. A
    # change of a setting brings the 15 seconds back (the loop, at a request).
    param($Record)
    if ((@('', 'idle') -contains [string]$Record.phase) -and -not [long]$Record.awakeFor -and -not [long]$Record.sleepAt) { return 60000 }
    return 15000
}

function Update-PantheonUpdaterWatch {
    # Plan 32 (s54): one step of seeing a Warframe update through, from the helper's loop. The work and its rules are
    # in Pantheon.Updater.psm1; here it is given the player's setting, the build the servers run (the world state the
    # helper already keeps; nothing is fetched for this) and where a notice goes: the tray icon's balloon and, where
    # phone alerts are set up, the phone.
    param($State)
    if ($env:PANTHEON_UPDATER -eq 'off' -or $env:PANTHEON_WATCH -eq 'off') { return }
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
    if (-not $soon -and ($now - [long]$State.UpdaterClock.at) -lt $(if ($State.UpdaterClock.every) { [long]$State.UpdaterClock.every } else { 15000 })) { return }
    $State.UpdaterClock.at = $now
    # (2026-12-25) Read only when a step is due: both were read at every pass, twice a second, for nothing.
    $user = Get-PantheonUserSettings -Shared -Settings $State.Settings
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
    $on = ($user.gameUpdater -eq 'on')
    # (s58) How long ago the servers' build was last read: a failed read keeps the last good copy and its time.
    $worldAge = -1L; if ($world -and $world.ok -and [long]$world.fetchedAt -gt 0) { $worldAge = [math]::Max(0L, $now - [long]$world.fetchedAt) }
    [void](Update-PantheonGameUpdater -Settings $State.Settings -On $on -WorldBuild $build -Notify $notify -Clock $null -Answer $answer -WorldAgeMs $worldAge)
    # Part 2: waking the PC for an update that is expected. The windows are the news watch's own (announced dates
    # and times in DE's posts; the usual hours are not woken for) and the player's own time.
    $wakeOn = ($on -and $user.gameUpdaterWake -eq 'on')
    $windows = @()
    if ($wakeOn) {
        try { $windows = @(Get-PantheonNewsWindowsNow -Settings $State.Settings -NowMs $now) } catch { $windows = @() }
        $own = ConvertTo-PantheonWakeTime ([string]$user.gameUpdaterWakeAt)
        if ($own -gt 0) { $windows += [pscustomobject]@{ from = $own; to = $own + 3 * 3600000; reason = 'your time'; text = [string]$user.gameUpdaterWakeAt } }
    }
    $untilMinutes = 17 * 60
    if ([string]$user.gameUpdaterWakeUntil -match '^(\d{2}):(\d{2})$') { $untilMinutes = [int]$Matches[1] * 60 + [int]$Matches[2] }
    $rec = Update-PantheonUpdateWake -Settings $State.Settings -On $wakeOn -Windows $windows -WorldBuild $build -Notify $notify -StayAwake $stay -UntilMinutes $untilMinutes
    # What the window on top says now. Its thread is started the first time there is something to show
    # (PANTHEON_UPDATER_PANEL=off: never).
    $kept = Get-PantheonUpdaterRecord -Settings $State.Settings
    $panel = Get-PantheonUpdaterPanel -Record $kept
    if ($panel.show -and -not $State.UpdaterPanel -and $env:PANTHEON_UPDATER_PANEL -ne 'off') {
        try { $State.UpdaterPanel = Start-PantheonUpdaterPanel } catch { Write-Host "No update window: $($_.Exception.Message)" }
    }
    if ($State.UpdaterPanel) {
        $box = $State.UpdaterPanel.Box
        $box.Line = [string]$panel.line; $box.CountdownTo = [long]$panel.countdownTo; $box.Step = [string]$panel.step; $box.Show = [bool]$panel.show
    }
    if ($State.UpdaterClock.PSObject.Properties['every']) { $State.UpdaterClock.every = Get-PantheonUpdaterEvery -Record $kept }
    # While the PC is held awake for a window, the build the servers run is asked for every five minutes.
    if ($rec -and [long]$rec.awakeFor) { try { [void](Get-PantheonWorldStateNow -State $State -MaxAgeMs 300000) } catch { Add-PantheonFault -Step 'World state' -Err $_ } }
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
$script:WorldAskEveryMs = 20000L   # the page's asks start a fetch no more often than this (Get-PantheonWorldStateNow)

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
    [void]$shell.AddScript((ConvertTo-PantheonJobText -Job $job -Name 'world state')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Kairos.psm1')).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')).AddArgument($source).AddArgument($TimeoutSec).AddArgument($Round).AddArgument($keptOk).AddArgument($State.Settings.AppRoot).AddArgument((Join-Path $State.Settings.DataRoot 'cache\worldstate.json')).AddArgument((Get-PantheonWatchPath -Settings $State.Settings)).AddArgument([bool]$kairos.phone.shops).AddArgument((Join-Path (Join-Path $State.Settings.DataRoot 'wiki') 'acrithis.json')).AddArgument($NowMs).AddArgument($box)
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
            Write-PantheonStepError -State $State -Step 'Background watch' -Err $w.problem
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
        Write-PantheonStepError -State $State -Step 'Background watch' -Err $w.problem
        return $true
    } finally {
        if ($box.asked) { $script:WorldFetchBusy = $false }
    }
}

function Get-PantheonWorldStateNow {
    # (2026-12-27, bad conditions) The world state for whoever asks on the helper's own thread: the page, the news, the
    # updater, and the start itself. The game's server is never waited for there while a copy is kept: a fetch that is due
    # is made in the background (Start-PantheonWorldJob) and the copy given meanwhile. Found with a stand-in server: one
    # that took the connection and said nothing held the start up 15 s before any window opened, and one that began its
    # answer and never finished it held Pantheon for ever.
    # Without a kept copy at most -WaitMs is waited for the answer; then ok = $false with asking = $true, and the loop
    # takes the answer in when it comes. A source that is a file (the checks) is read here and now, as before.
    param($State, [long]$MaxAgeMs = 0, [int]$WaitMs = 2500)
    $settings = $State.Settings
    if ([string]$settings.WorldSource -notmatch '^https?://') { return (Update-PantheonWorldState -Settings $settings -MaxAgeMs $MaxAgeMs) }
    # An answer that has come is taken in here too, not only by the loop's own round: that needs half a second without
    # a request, and a page asking without a pause kept an old world state (and the reason for it) back for as long.
    if ($State.WorldJob -and $State.WorldJob.Handle.IsCompleted) { [void](Complete-PantheonWorldJob -State $State) }
    $now = Get-PantheonNowMs
    $asked = Get-PantheonWorldStateDue -Settings $settings -MaxAgeMs $MaxAgeMs
    if (-not $asked.due) { return $asked.meta }
    # Not again within 20 s: without a network every ask fails at once, and each of the page's asked anew.
    if (-not $State.WorldJob -and ($now - $State.WorldAskedAt) -ge $script:WorldAskEveryMs) {
        $State.WorldAskedAt = $now
        try { [void](Start-PantheonWorldJob -State $State -Asked $asked -NowMs $now) } catch { $script:WorldFetchBusy = $false; Write-PantheonStepError -State $State -Step 'World state' -Err $_ }
    }
    if ($asked.meta -and $asked.meta.ok) {
        # why the copy is an old one, when the last fetch failed (the page says so)
        if ($script:WorldLastProblem) { $asked.meta | Add-Member -NotePropertyName lastProblem -NotePropertyValue $script:WorldLastProblem -Force }
        return $asked.meta
    }
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    while ($State.WorldJob -and -not $State.WorldJob.Handle.IsCompleted -and $clock.ElapsedMilliseconds -lt $WaitMs) { Start-Sleep -Milliseconds 25 }
    if ($State.WorldJob -and $State.WorldJob.Handle.IsCompleted) {
        [void](Complete-PantheonWorldJob -State $State)
        $meta = Get-PantheonWorldStateMeta -Settings $settings
        if ($meta -and $meta.ok) { return $meta }
    }
    $asking = [bool]$State.WorldJob
    return [pscustomobject]@{ ok = $false; asking = $asking; fetchedAt = 0L; buildLabel = $null; source = $asked.source; bytes = 0
        problem = $(if ($asking) { 'The game''s server has not answered yet; Pantheon is still asking' } elseif ($script:WorldLastProblem) { $script:WorldLastProblem } else { 'The game''s server could not be reached; Pantheon keeps trying' }) }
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
        else { $w.problem = 'Working out your goals'' needs failed: ' + $box.problem; $w.failedSignature = $box.signature; Write-PantheonStepError -State $State -Step 'Background watch' -Err $w.problem }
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
        try { $f = Invoke-PantheonFoundryAlerts -State $State -NowMs $now; if ($f) { Write-Host "Foundry: $f phone alert(s) sent." } } catch { Add-PantheonFault -Step 'Foundry alerts' -Err $_ }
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
            catch { $script:WorldFetchBusy = $false; $w.problem = 'The check failed: ' + $_.Exception.Message; Write-PantheonStepError -State $State -Step 'Background watch' -Err $w.problem }
        }
    }
}

function Test-PantheonInMission {
    # (2026-12-25) Whether a mission is played now, or may be: a notice then waits. By the live reading of the game's log
    # (a hub, the ship and a mission that has ended are not one); without it, or before it knows the place, by whether
    # Warframe runs at all. -GameRuns (the tests) stands for the process check.
    param($State, $GameRuns = $null)
    if ($null -eq $GameRuns) { $GameRuns = Test-PantheonEeGameOn }
    if (-not $GameRuns) { return $false }
    $live = $(if ($State.PSObject.Properties['Live']) { $State.Live } else { $null })
    if (-not $live -or -not $live.activity) { return $true }
    return ([string]$live.activity.kind -eq 'mission' -and [string]$live.activity.state -ne 'ended')
}

$script:NewsAlertsKept = $null   # @{ stamp; at; list }
function Get-PantheonNewsAlertList {
    # (2026-12-25) The new update and hotfix notes to tell of, while Huginn's checkbox is on; read again only when the kept
    # posts' list changed or ten minutes went by (a note grows too old).
    param($State, [long]$NowMs)
    $user = Get-PantheonUserSettings -Settings $State.Settings
    if ($user.newsAlerts -ne 'on' -or $user.news -ne 'on') { $script:NewsAlertsKept = $null; return @() }
    $index = New-Object System.IO.FileInfo((Join-Path $State.Settings.DataRoot 'news/index.json'))
    if (-not $index.Exists) { return @() }
    $stamp = [string]$index.LastWriteTimeUtc.Ticks + '|' + $index.Length
    if (-not $script:NewsAlertsKept -or $script:NewsAlertsKept.stamp -cne $stamp -or ($NowMs - $script:NewsAlertsKept.at) -ge 600000) {
        try { $script:NewsAlertsKept = @{ stamp = $stamp; at = $NowMs; list = @(Get-PantheonNewsAlerts -Settings $State.Settings -NowMs $NowMs) } } catch { return @() }   # being written: at the next look
    }
    return $script:NewsAlertsKept.list
}

function Update-PantheonAlerts {
    # (2026-12-25) The player's own alerts (Pantheon.Alerts.psm1), a look every 30 s from the helper's loop. Until something
    # was picked there is no alerts.json, and this is one look for a file. Nothing is fetched here but browse.wf's
    # schedule files, by their own once-a-week rule.
    param($State, [long]$NowMs = 0, $GameRuns = $null)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMs })
    # Looked at once a second while a list is being worked out, so that a fresh pick shows on the page soon.
    if (($now - [long]$State.AlertsAt) -lt $(if ($State.Alerts -and $State.Alerts.job) { 1000 } else { 30000 })) { return 0 }
    $State.AlertsAt = $now
    $news = @(Get-PantheonNewsAlertList -State $State -NowMs $now)
    if (-not $news.Count -and -not [System.IO.File]::Exists((Join-Path $State.Settings.ConfigRoot 'alerts.json'))) { return 0 }
    if (-not $State.Alerts) { $State.Alerts = New-PantheonAlertsWatch }
    $phoneSet = (Get-PantheonKairos -Settings $State.Settings).phone
    $current = Get-PantheonCurrentData -Settings $State.Settings
    $raw = $(if ($current) { Join-Path (Join-Path (Join-Path $State.Settings.DataRoot 'gamedata') $current.build) 'raw' } else { '' })
    # The world's view only when one was made already for the kept world state: the background job reads it otherwise.
    $view = $null
    if ($State.WorldView -and [string]$State.WorldView.stamp -ceq (Get-PantheonWorldFileStamp -Settings $State.Settings)) { $view = $State.WorldView.view }
    $tellPc = {
        param($text)
        if ($State.Tray) {
            if ($State.Tray.Box.Balloon) { return 'another notice is on its way' }
            $State.Tray.Box.BalloonTitle = 'Pantheon alert'; $State.Tray.Box.Balloon = [string]$text
        }
        return ''   # without a tray icon Pantheon's bell alone tells it
    }
    $tellPhone = $(if ($phoneSet.on -and $phoneSet.topic) { { param($text) Send-PantheonPhoneAlert -Settings $State.Settings -Topic $phoneSet.topic -Text $text } } else { $null })
    return (Step-PantheonAlerts -Watch $State.Alerts -Settings $State.Settings -Busy (Test-PantheonInMission -State $State -GameRuns $GameRuns) -WorldAt ([long]$State.Watch.worldAt) -View $view -RawDir $raw -NowMs $now -TellPc $tellPc -TellPhone $tellPhone -News $news)
}

function Update-PantheonTrayState {
    # From the helper's loop: acts on what was chosen in the tray (Quit, Phone alerts) and keeps its tip current.
    param($State)
    $box = $State.Tray.Box
    if ($box.Ended) { if ($box.Error) { Write-PantheonStepError -State $State -Step 'Tray icon stopped' -Err $box.Error }; $State.Tray = $null; return }   # (the console stays away: Settings and a second start still reach Pantheon)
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
        try { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ textSize = $zoomUser } } catch { Add-PantheonFault -Step 'Text size kept' -Err $_ }
    }
    # (2026-12-26) The page's own process ended or hung (helper\Pantheon.Window.psm1 loads it again): told and counted.
    while ($box['PageFaults'] -and $box.PageFaults.Count) { $pf = [string]$box.PageFaults[0]; $box.PageFaults.RemoveAt(0); Write-PantheonStepError -State $State -Step 'Pantheon''s page' -Err $pf -From 'page' }
    if ($box.Closed) {
        Write-Host 'Pantheon''s window was closed: stopping. (Settings has "Keep Pantheon running in the background".)'
        $State.Running = $false
        return
    }
    if ($box.Ended) {
        # The window ended by itself (an error): Pantheon goes on in the browser rather than leaving nothing to see.
        $why = $(if ($box.Error) { [string]$box.Error } else { 'it stopped' })
        Write-PantheonStepError -State $State -Step 'Pantheon''s window stopped' -Err $why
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
            $world = Get-PantheonWorldStateNow -State $State
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{
                version     = $script:PantheonVersion
                startedAt   = $State.StartedAt
                now         = (Get-PantheonNowMs)
                gameBuild   = $world.buildLabel
                worldOk     = [bool]$world.ok
                worldAt     = $world.fetchedAt
                worldSource = $(if ($world.source -match '^https?://') { 'online' } else { 'file' })
                problem     = $world.problem
                updateAsk   = (Get-PantheonUpdateAsk -State $State)   # the update the page is to ask about now, or ''
                saveTrouble = (Get-PantheonSaveTroubleNow -Settings $State.Settings)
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
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ settings = (Get-PantheonUserSettings -Settings $State.Settings); settingsNote = (Get-PantheonUserSettingsNote); themes = $script:Themes; motionModes = $script:MotionModes; icons = @(Get-PantheonIconStyles); window = (Get-PantheonWindowStatus -State $State) })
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
                    'liveVendorPrices' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveVendorPrices = [string]$p.Value }
                    'liveDialogue' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveDialogue = [string]$p.Value }
                    'liveDialogueSound' { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes.liveDialogueSound = [string]$p.Value }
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
                    { $_ -eq 'ownWindow' -or $_ -eq 'keepRunning' -or $_ -eq 'wikiData' -or $_ -eq 'cephalon' -or $_ -eq 'metisBasic' -or $_ -eq 'marketPrices' -or $_ -eq 'errorShare' -or $_ -eq 'gameUpdater' -or $_ -eq 'gameUpdaterWake' -or $_ -eq 'appUpdateCheck' -or $_ -eq 'appAutoUpdate' } { if (@('on', 'off') -notcontains $p.Value) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Use on or off' }; return }; $changes[$p.Name] = [string]$p.Value }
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
            # (2026-12-23, safe settings) A settings file another program holds: nothing saved, a 409 with a plain sentence.
            try { Save-PantheonUserSettings -Settings $State.Settings -Changes $changes }
            catch { if ($_.Exception.Message -ceq $script:UserSettingsBusyText) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = $script:UserSettingsBusyText }; return }; throw }
            if ($changes.ContainsKey('icon')) { Set-PantheonIconEverywhere -State $State -Style $changes.icon }
            if ($changes.ContainsKey('siteBrowser')) { Update-PantheonSiteBrowserSites -State $State -Sites $changes.siteBrowser }
            if ($State.Window) {
                # Plan 25: the open window follows the close rule and the text size at once.
                $after = Get-PantheonUserSettings -Settings $State.Settings
                $State.Window.Box.KeepRunning = ((Get-PantheonCloseAction -User $after -HasTray ([bool]$State.Tray)) -eq 'hide')
                $State.Window.Box.Zoom = [int]$after.textSize
            }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ settings = (Get-PantheonUserSettings -Settings $State.Settings); settingsNote = (Get-PantheonUserSettingsNote); window = (Get-PantheonWindowStatus -State $State) })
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
            # (2026-12-23, site-browser safe read) site-browser.json held by another program: 409, in plain words, nothing written
            $modeSet = $false
            try { $modeSet = Set-PantheonSiteBrowserMode -Settings $State.Settings -Mode (Get-PantheonBodyField -Body $body -Name 'mode') }
            catch { if ($_.Exception.Message -ceq (& (Get-Module Pantheon.SiteBrowser) { $script:SbConfigHeldText })) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = $_.Exception.Message }; return }; throw }
            if (-not $modeSet) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'The mode is inside or window' }; return }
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
            if (-not $changed.ok) { Send-PantheonJson -Response $response -Status $(if ($changed.ContainsKey('held') -and $changed.held) { 409 } else { 400 }) -Data @{ error = $changed.error }; return }   # (2026-12-23) 409: site-browser.json held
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
            # (Looks, step 5) { key, item, config }: a picture of the game window now, for that item and config. (2026-12-25) It is
            # held in memory and shown first: 'shot' tells how its cut-out is, 'keep' writes it, 'drop' lets it go. Only of the
            # game's own window, in front or behind others (Pantheon never brings it forward), never during a mission, and with
            # its background cut out on this PC when the setting is on (beside this loop: it takes seconds).
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $act = $(if ($State.Live -and $State.Live.Contains('activity')) { $State.Live.activity } else { $null })
            if ($act -and $act.kind -eq 'mission' -and $act.state -eq 'playing') {
                Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Take pictures in your Orbiter or a relay: Pantheon doesn''t take pictures during a mission.' }; return
            }
            $lookKey = [string](Get-PantheonBodyField $body 'key'); $lookItem = [string](Get-PantheonBodyField $body 'item'); $lookConfig = [string](Get-PantheonBodyField $body 'config')
            if (-not (Get-PantheonLookPicturePath -Settings $State.Settings -Key $lookKey -Item $lookItem -Config $lookConfig) -or
                -not (@(Get-PantheonAccounts -Settings $State.Settings) | Where-Object { $_.key -eq $lookKey })) {
                Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'That isn''t an item and config of yours.' }; return
            }
            $shot = $null
            try {
                if ($env:PANTHEON_TEST_LOOK_PICTURE) {
                    # The suite's made-up picture in place of the game window (never set outside the tests).
                    $shot = New-Object System.Drawing.Bitmap $env:PANTHEON_TEST_LOOK_PICTURE
                } else {
                    $win = $(if (Import-PantheonLiveVision) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })
                    if ($win -eq [IntPtr]::Zero) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The game''s window wasn''t found, or it is minimised. Keep Warframe open (it can be behind other windows) on the Arsenal showing the look.' }; return }
                    $shot = [Pantheon.Vision]::CaptureWindow($win)
                }
                if (-not $shot) { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'The game window couldn''t be pictured. Try again; if it keeps failing, set Display Mode to Borderless Fullscreen in the game''s options.' }; return }
                $cut = (Get-PantheonUserSettings -Settings $State.Settings).lookCutout -ne 'off'
                $held = New-PantheonLookShot -Settings $State.Settings -Key $lookKey -Item $lookItem -Config $lookConfig -Bitmap $shot -Cut $cut
                Send-PantheonJson -Response $response -Status $(if ($held.ok) { 200 } else { 409 }) -Data $(if ($held.ok) { $held } else { @{ error = $held.reason } })
            } finally { if ($shot) { $shot.Dispose() } }
        }
        '/api/looks/picture/shot' {
            # The picture just taken: { state; png; reason } (Get-PantheonLookShot).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonLookShot -Id ([string]$query['id']))
        }
        '/api/looks/picture/keep' {
            # { id, mode: 'cutout' or 'plain' }: the picture just taken becomes its item and config's picture.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $kept = Save-PantheonLookShot -Settings $State.Settings -Id ([string](Get-PantheonBodyField $body 'id')) -Mode ([string](Get-PantheonBodyField $body 'mode'))
            Send-PantheonJson -Response $response -Status $(if ($kept.ok) { 200 } else { 409 }) -Data $(if ($kept.ok) { $kept } else { @{ error = $kept.reason } })
        }
        '/api/looks/picture/drop' {
            # { id }: the picture just taken isn't wanted; nothing of it was written.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $dropId = [string](Get-PantheonBodyField $body 'id')   # (none: nothing is let go; -Id '' would mean any)
            if ($dropId) { Clear-PantheonLookShot -Id $dropId }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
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
            Send-PantheonJson -Response $response -Status 200 -Data @{ removed = (Remove-PantheonLookPicture -Settings $State.Settings -Key ([string](Get-PantheonBodyField $body 'key')) -Item ([string](Get-PantheonBodyField $body 'item')) -Config ([string](Get-PantheonBodyField $body 'config'))) }
        }
        '/api/account/file' {
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $path = Get-PantheonAccountFile -Settings $State.Settings -Key ([string]$query['key']) -Name ([string]$query['name'])
            # (2026-12-23, the file never missing) read through the moment a write puts the file in place
            $fileBytes = $(if ($path) { Read-PantheonFileSteady -Path $path -Bytes } else { $null })
            if ($null -eq $fileBytes) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No such account file' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $fileBytes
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
        '/api/account/kill-check' {
            # (2026-12-25) Each mission's kills as the game counted them (Pantheon.KillCheck.psm1): { games: { missionId:
            # { kills, exact, own } } }. Asked for when the mission records are shown: what the ledger did not have at the
            # profile's reading is matched here, and what was learned goes to the live counter.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $games = [ordered]@{}
            try {
                $check = Resolve-PantheonKillCheck -Settings $State.Settings -Key ([string]$query['key'])
                if ($check) { $games = $check.games; Set-PantheonLiveKillShares -Next -Shares (Get-PantheonKillShares -Settings $State.Settings) }
            } catch { Write-PantheonStepError -State $State -Step 'Kill check' -Err $_ }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ games = $games })
        }
        '/api/account/mission-tallies' {
            # (2026-12-25) Each mission's kills and downs as the live reading had them at its end (Pantheon.MissionTally.psm1),
            # oldest first: { rows }. Not sent again while they are the same (the page asks with the missions).
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $body = $script:Utf8NoBom.GetBytes('{"rows":' + (Get-PantheonMissionTalliesJson -Settings $State.Settings -Key ([string]$query['key'])) + '}')
            $tag = Get-PantheonAnswerTag -Body $body
            if (Test-PantheonNotModified -Request $request -Response $response -Tag $tag) { return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $body -Tag $tag
        }
        '/api/account/mission-radio' {
            # (2026-12-28) What was said on the radio in one mission (Pantheon.Radio.psm1), first to last: { rows }. Asked for only
            # when a mission is opened. at: when that mission began.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl; $at = 0L
            [void][long]::TryParse([string]$query['at'], [ref]$at)
            $lines = Get-PantheonMissionRadio -Settings $State.Settings -Key ([string]$query['key']) -At $at -WordsOf { param($Id) Get-PantheonLearnedWords -State $State -Id $Id }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ rows = @($lines) })
        }
        '/api/account/archimedea-weeks' {
            # (2026-12-28) Your past Archimedea setups from sessions no longer kept (Pantheon.ArchimedeaWeeks.psm1), oldest
            # first: { rows }. Asked for when that screen is opened, and not sent again while they are the same.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $body = $script:Utf8NoBom.GetBytes('{"rows":' + (Get-PantheonArchimedeaWeeksJson -Settings $State.Settings -Key ([string]$query['key'])) + '}')
            $tag = Get-PantheonAnswerTag -Body $body
            if (Test-PantheonNotModified -Request $request -Response $response -Tag $tag) { return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $body -Tag $tag
        }
        '/api/account/portau-games' {
            # (2026-12-25) The kept games of Portau (Pantheon.PortauGames.psm1), oldest first: { rows }. Asked for only when
            # the replay is opened, and not sent again while they are the same.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $body = $script:Utf8NoBom.GetBytes('{"rows":' + (Get-PantheonPortauGamesJson -Settings $State.Settings -Key ([string]$query['key'])) + '}')
            $tag = Get-PantheonAnswerTag -Body $body
            if (Test-PantheonNotModified -Request $request -Response $response -Tag $tag) { return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $body -Tag $tag
        }
        '/api/account/portau-record' {
            # (2026-12-25) Who Portau was played against, a line a game, oldest first: { rows }.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $body = $script:Utf8NoBom.GetBytes('{"rows":' + (Get-PantheonPortauRecordJson -Settings $State.Settings -Key ([string]$query['key'])) + '}')
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body $body
        }
        '/api/account/portau-record/remove' {
            # One opponent, or all of them, out of that record: { key, who: 'name' | 'house' | 'unknown' | 'all', name }.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 4KB } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a JSON object' }; return }
            $given = @{}; foreach ($n in 'key', 'who', 'name') { $given[$n] = $(if ($body -and $body.PSObject.Properties[$n]) { [string]$body.$n } else { '' }) }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ removed = (Remove-PantheonPortauRecord -Settings $State.Settings -Key $given.key -Who $given.who -Name $given.name) })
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
                # (2026-12-23, the mastered count not known) Made with an engine run for the rule that failed or was held
                # back: sent, never kept (the next ask makes it again), and the failure is a step error (/api/perf).
                if ($base['notKept']) {
                    $mf = Get-PantheonBaselineMasteryFailures   # (Pantheon.Merge's: Pantheon.Mastery is not loaded here)
                    if ($mf.last) { Write-PantheonStepError -State $State -Step 'Mastered count' -Err ('the rule could not be run: ' + $mf.last) }
                    Send-PantheonJson -Response $response -Status 200 -Data $base
                } else { Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "baseline|$bKey" -Stamp $bStamp -Data $base }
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
            # is new in the account's files is turned into events first, in the background: { syncing: true } until then. Before the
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
                # (2026-12-26, freezes) In the background: the page is told, and asks again until it is done. With asis=1 (it
                # has waited long enough), or when the sync of just these files failed, the record as the log stands, with a note.
                [void](Receive-PantheonEventSyncJob -State $State)
                $bad = $w.failed[$rKey]
                if ($bad -and $bad.stamp -ceq $src) { $rNotes = @($bad.notes); [void]$w.failed.Remove($rKey) }
                elseif ($w.done.ContainsKey($rKey) -and $w.done[$rKey] -ceq $src) { $rNotes = @() }
                elseif ([string]$query['asis'] -eq '1') { $rNotes = @('The account''s event log is still being brought up to date.') }
                else {
                    [void](Start-PantheonEventSyncJob -State $State -Key $rKey -Stamp $src -NowMs (Get-PantheonNowMs))
                    Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ record = $null; pending = $true; syncing = $true; note = 'What is new is being added to the account''s event log.' }); return
                }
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
            # (2026-12-26) The watch takes this reading as its own: with no stamp it read the same file a second time after it.
            $stamp = Get-PantheonAlecaStamp
            $started = Start-PantheonAccountJob -State $State
            if ($started) { $State.AlecaWatch.handled = $false; $State.AlecaWatch.importedStamp = $stamp }
            Send-PantheonJson -Response $response -Status 202 -Data @{ started = $started }
        }
        '/api/account/import' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $text = Read-PantheonTextBody -Request $request -MaxBytes 64MB } catch { Send-PantheonJson -Response $response -Status 413 -Data @{ ok = $false; error = 'The file is too large.' }; return }
            $result = Import-PantheonInventory -Settings $State.Settings -Text $text -Source 'json'
            if ($result.ok) {
                $user = Get-PantheonUserSettings -Settings $State.Settings
                if (Test-PantheonAccountToChoose -State $State -Chosen ([string]$user.account) -Key ([string]$result.key) -Inventory) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ account = $result.key } }
            }
            # (2026-12-23) Busy (AlecaFrame's import held the accounts): 503 and the reason, nothing written; the page may send it again.
            Send-PantheonJson -Response $response -Status $(if ($result.ok) { 200 } elseif (($null -ne $result.PSObject.Properties['busy'] -and $result.busy) -or ($null -ne $result.PSObject.Properties['held'] -and $result.held)) { 503 } else { 400 }) -Data $result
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
            # (2026-12-27, a new player's first start) The first account of a player without AlecaFrame is chosen, as an import
            # is: it was kept but never chosen, so the page said "Public profile read" and still had no account.
            if ($result.ok -and $result.key) {
                $user = Get-PantheonUserSettings -Settings $State.Settings
                if (Test-PantheonAccountToChoose -State $State -Chosen ([string]$user.account) -Key ([string]$result.key)) { Save-PantheonUserSettings -Settings $State.Settings -Changes @{ account = $result.key } }
            }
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
            try { $memory.bundles = Get-PantheonBundlePerf } catch { }   # (2026-12-23) the script bundles' builder
            $memory.settings = Get-PantheonUserSettingsStats   # (2026-12-23) the settings asked for, given from the kept reading, read
            $me.Dispose()
            # (2026-12-15) The reading of EE.log for the session records runs beside the helper's own steps: how long the
            # last one took, how long the next one waits by that, and whether one runs now.
            # (2026-12-18) The movement trail reader, while it runs: how this mission's looks went (it was lost for whole
            # missions and nothing showed it).
            # (2026-12-23, the lead) The game window's picture: the longest Render (PrintWindow) for each caller (vendor,
            # trail, main), in ms, with its time of day and how many were made.
            $pwNow = @(); if ('Pantheon.Vision' -as [type]) { $pwNow = @([Pantheon.Vision]::LongestRenders() | ForEach-Object { [ordered]@{ caller = $_.Caller; longestMs = $_.Ms; at = $_.At; count = $_.Count } }) }
            # (2026-12-23) the loop's failed steps: each kind with how many times it came (Write-PantheonStepError)
            $stepErrs = @(); if ($State.PSObject.Properties['StepErrors'] -and $State.StepErrors) { $stepErrs = @($State.StepErrors.Values | Where-Object { -not $_.about -or $_.about['type'] -ne 'Pantheon.Stall' } | Sort-Object { [long]$_.firstAt } | ForEach-Object { [ordered]@{ step = $_.step; message = $_.message; count = $_.count; firstAt = $_.firstAt } }) }
            $trailNow = $null
            if ($State.PSObject.Properties['Trail'] -and $State.Trail) { $tb = $State.Trail.Box; $tt = $tb['Trip']; $trailNow = [ordered]@{ on = [bool]$tb.On; looks = $(if ($tt) { $tt.Looks } else { 0 }); fixed = $(if ($tt) { $tt.Fixed } else { 0 }); reseeds = [int]$tb['Reseeds']; relocated = [int]$tb['Relocated']; coloured = [int]$tb['Coloured']; colouredFixed = [int]$tb['ColouredFixed']; why = [string]$tb.Why; ms = $tb.Ms; delayMs = $(if ($tb['Out']) { $tb.Out['TrailDelayMs'] } else { $null }); corner = [bool]$tb['Corner']; cost = (Get-PantheonTrailCost -Cost $tb['Cost']); error = [string]$tb.Error; wide = $(if ($tb['Wide']) { $tw = $tb.Wide; [ordered]@{ taken = $tw.Taken; takeMs = $tw.TakeMs; tooLittle = $tw.TooLittle; kb = [int]($tw.Bytes / 1024); placed = $tw.Placed; covered = [math]::Round($tw.Covered, 2); checked = [math]::Round($tw.Checked, 3); moved = $tw.Moved; unsure = $tw.Unsure; jumps = $tw.Jumps; byTime = $tw.Timed; log = $tw.LogUsed; logOff = [math]::Round($tw.LogOff, 1); clock = $tw.Clock; tiles = $(if ($tw.Lib) { $tw.Lib.Tiles.Count } else { 0 }); newTiles = $(if ($tw.Lib) { $tw.Lib.New } else { 0 }); laterDoors = $(if ($tw.Lib) { $tw.Lib.Later } else { 0 }); libError = [string]$tw.LibError; buildMs = $tw.BuildMs; state = [string]$tw.State; error = [string]$tw.Error } } else { $null }) } }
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
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ now = (Get-PantheonNowMs); since = $(if ($p) { $p.since } else { $null }); steps = @($steps); slow = $slow; overlayFaults = $faults; answers = $answers; memory = $memory; records = $records; trail = $trailNow; look = $lookNow; printWindow = $pwNow; stepErrors = $stepErrs })
            if ((Get-PantheonQuery -RawUrl $request.RawUrl)['reset']) { $State.Perf = $null; [void](Get-PantheonLoopMeter -State $State) }
        }
        '/api/relic-reads' {
            # (2026-12-18) The relic reward screens read by themselves, newest first, for the Missions table.
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ reads = @(Get-PantheonRelicReadLines -Settings $State.Settings) })
        }
        '/api/riven-check' {
            # (2026-12-26) The Riven check (Pantheon.RivenScreen.psm1). GET: how it goes and what it read (?since=<seq>: without
            # the kept readings when nothing is newer). POST { on: true | false }: started or stopped; the answer's 'why' tells
            # what kept it from starting ('off', 'mission', 'vision', 'busy').
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request -MaxBytes 1024 } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                $c = $State.RivenCheck
                if ((Get-PantheonBodyField $body 'on') -ne $true) { Stop-PantheonRivenCheck -Check $c }
                elseif (-not $c -or $c.Box.Ended -or $c.Box.Stop) {
                    $why = Get-PantheonRivenBlock -State $State
                    if (-not $why -and -not (Import-PantheonLiveVision)) { $why = 'vision' }
                    if ($why) { $no = Get-PantheonRivenState -Check $null; $no.why = $why; Send-PantheonJson -Response $response -Status 200 -Data $no; return }
                    # One just told to stop ends within a look: waited for a little, and 'busy' when it is still in a long one.
                    if ($c) { Stop-PantheonRivenCheck -Check $c -WaitMs 1500; if (-not (Complete-PantheonRivenCheck -Check $c)) { $no = Get-PantheonRivenState -Check $null; $no.why = 'busy'; Send-PantheonJson -Response $response -Status 200 -Data $no; return } }
                    $cur = $null; try { $cur = Get-PantheonCurrentData -Settings $State.Settings } catch { $cur = $null }
                    # Without EE.log reading Pantheon can't tell that a mission starts, so the check gives up sooner without a card.
                    $State.RivenCheck = Start-PantheonRivenCheck -Settings $State.Settings -Build $(if ($cur -and $cur.PSObject.Properties['build']) { [string]$cur.build } else { '' }) -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) -Short:(-not $State.Live)
                }
            }
            $since = [string](Get-PantheonQuery -RawUrl $request.RawUrl)['since']
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonRivenState -Check $State.RivenCheck -Since $(if ($since -match '^\d{1,6}$') { [int]$since } else { -1 }))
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
                # (2026-12-18) Each ledger row's JSON is kept with its line (Get-PantheonMissionsBody): the same bytes as
                # @{ missions = @(Get-PantheonMissions ...) } turned into JSON, without every row read and written again.
                $mMade = [System.Diagnostics.Stopwatch]::StartNew(); $mBody = Get-PantheonMissionsBody -Settings $State.Settings -Key $mKey -Limit $lim
                Send-PantheonJsonKept -State $State -Response $response -Request $request -Name "missions|$mKey|$lim" -Stamp $mStamp -Body $mBody -MadeMs $mMade.ElapsedMilliseconds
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
                if (-not (Save-PantheonGameFileSetting -State $State -Kind $kind -Path $ok.path)) { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State); return }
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
            $State.GameFiles.note = $null
            if (-not (Save-PantheonGameFileSetting -State $State -Kind $kind -Path '')) { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonGameFilesView -State $State); return }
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
            # (2026-12-23) Busy (another import held the accounts): told, not a 500.
            $renamed = $false
            try { $renamed = Set-PantheonAccountName -Settings $State.Settings -Key ([string](Get-PantheonBodyField $body 'key')) -Name $newName }
            catch { if (Test-PantheonAccountBusyError $_) { Send-PantheonJson -Response $response -Status 503 -Data @{ error = 'Another import was being saved; try again in a moment.'; busy = $true }; return }; throw }
            if (-not $renamed) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'Unknown account' }; return }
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
        '/api/vendors/prices' {
            # (2026-12-22) Vendors' prices read from their confirm panels on this PC, newest week first (?week=YYYY-MM-DD:
            # that week only), and the reader's state: whether it is on and looking, and its last reading.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $week = [string]$query['week']
            if ($week -and $week -notmatch '^\d{4}-\d{2}-\d{2}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Give the week as YYYY-MM-DD' }; return }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $rd = $State.VendorReader
            # (2026-12-25) live: the newest reading, from the moment its first look is read (the rows are kept once its
            # dialog has closed). ?live=1: without the rows, for the page's quick asking (no file is read).
            $lt = $(if ($rd) { $rd.Box['Latest'] } else { $null }); $live = $null
            if ($lt) {
                $lr = $lt.reading; $lw = $State.VendorWatch
                $live = [ordered]@{ seq = [int]$lt.seq; at = [long]$lt.at; ms = [int]$lt.ms; looks = [int]$lt.looks; done = [bool]$lt.done
                    vendor = $(if ($lw) { [string](Get-PantheonVendorAt -Watch $lw -Track $lw.track -AtMs ([long]$lt.at)) } else { '' })
                    item = $(if ($lr.item) { [string]$lr.item.name } else { '' }); qty = $(if ($lr.item -and $lr.item.qty) { [int]$lr.item.qty } else { 1 })
                    costs = @($lr.costs); uncertain = [bool]$lr.uncertain; why = @(@($lr.flags) + @(foreach ($c in @($lr.costs)) { @($c.why) }) | Where-Object { $_ } | Select-Object -Unique) }
            }
            $answer = [ordered]@{ week = $(if ($week) { $week } else { Get-PantheonVendorWeek -AtMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) })
                on = ($user.liveVendorPrices -eq 'on'); looking = [bool]($rd -and $rd.Box.On); fast = [bool]($rd -and $rd.Box.Fast); vendor = $(if ($State.VendorWatch) { [string]$State.VendorWatch.vendor } else { '' })
                looks = $(if ($rd) { [int]$rd.Box.Looks } else { 0 }); lookMs = $(if ($rd) { [int]$rd.Box.LookMs } else { 0 }); readMs = $(if ($rd) { [int]$rd.Box.ReadMs } else { 0 }); reads = $(if ($rd) { [int]$rd.Box.Reads } else { 0 })
                knownReads = $(if ($rd) { [int]$rd.Box['KnownReads'] } else { 0 }); firstMs = $(if ($rd) { [int]$rd.Box['FirstMs'] } else { 0 }); skips = $(if ($rd) { [int]$rd.Box.Skips } else { 0 })
                ocr = $(if ($rd) { [string]$rd.Box['Ocr'] } else { '' }); problem = $(if ($rd) { [string]$rd.Box['Error'] } else { '' })
                keptAt = $(if ($State.VendorLast) { [long]$State.VendorLast.lastAt } else { [long]0 }); live = $live }
            if ([string]$query['live'] -ne '1') { $answer.rows = @(Get-PantheonVendorPrices -Settings $State.Settings -Week $week) }
            # (2026-12-25) ?bought=1: only the wares bought, for checking the purchases' prices (every kept week).
            if ([string]$query['bought'] -eq '1' -and $answer.Contains('rows')) { $answer.rows = @($answer.rows | Where-Object { $_.PSObject.Properties['buys'] -or $_.PSObject.Properties['boughtAt'] }); $answer.corrections = @(Get-PantheonPurchaseCorrections -Settings $State.Settings) }
            Send-PantheonJson -Response $response -Status 200 -Data $answer
        }
        '/api/dialogue' {
            # (2026-12-27) The dialogue lines learned on this PC, for the page Review; ?since=<stamp>: only when something changed.
            # ?picture=<line>, ?clip=<line>: a waiting line's box, and its newest sound, which is in memory only.
            $d = Get-PantheonDialogueState -State $State; $query = Get-PantheonQuery -RawUrl $request.RawUrl
            if (-not $d) { Send-PantheonJson -Response $response -Status 200 -Data @{ off = $true; lines = @() }; return }
            if ($query['picture']) {
                $bytes = Get-PantheonDialoguePicture -D $d -Id ([string]$query['picture'])
                if ($bytes) { Send-PantheonResponse -Response $response -Status 200 -ContentType 'image/jpeg' -Body $bytes } else { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No picture' } }
                return
            }
            if ($query['clip']) {
                $bytes = $d.Book.ClipOf([string]$query['clip'])
                if ($bytes) { Send-PantheonResponse -Response $response -Status 200 -ContentType 'audio/wav' -Body $bytes } else { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'That sound is gone' } }
                return
            }
            if ([string]$query['since'] -eq [string]$d.Book.Changes) { Send-PantheonJson -Response $response -Status 200 -Data @{ same = $true }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonDialoguePage -D $d)
        }
        '/api/dialogue/answer' {
            # (2026-12-27) The player's word on a line: right, corrected, not a line, or taken back.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $d = Get-PantheonDialogueState -State $State
            if (-not $d) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Dialogue lines are not learned here' }; return }
            $done = Set-PantheonDialogueAnswer -D $d -Value $body -Write ${function:Write-PantheonDialogueFile}
            Send-PantheonJson -Response $response -Status $(if ($done.ok) { 200 } else { 400 }) -Data $done
        }
        '/api/vendors/correct' {
            # (2026-12-25) What the player says a purchase cost (Seshat, Bought from vendors), or taken back.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $done = Set-PantheonPurchaseCorrection -Settings $State.Settings -Value $body
            if (-not $done.ok) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = $done.error }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; corrections = @($done.corrections) })
        }
        '/api/trails' {
            # (plan 55, phase 3) The missions' movement trails kept on this PC (their numbers), newest first; with
            # ?near= (a mission's start, ms) only the trail of that mission (or none); &until= (its end, ms) also takes one
            # that began later while it ran.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $near = [long]0; $until = [long]0; if ($query['until']) { [void][long]::TryParse([string]$query['until'], [ref]$until) }
            if ($query['near'] -and [long]::TryParse([string]$query['near'], [ref]$near)) {
                # pictureAt: when its picture was written, which the whole map's drawing does again a while after the mission;
                # drawn: whether that has happened (Get-PantheonTrailDrawn).
                $row = Get-PantheonTrailRecordNear -Settings $State.Settings -At $near -Until $until; $wrote = ''
                if ($row -and [string]$row.picture -match '^\d+\.png$') { $wrote = [string][System.IO.File]::GetLastWriteTimeUtc((Join-Path (Get-PantheonTrailFolder -Settings $State.Settings) $row.picture)).Ticks }
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ trail = $row; pictureAt = $wrote; drawn = [string](Get-PantheonTrailDrawn -Settings $State.Settings -Row $row) })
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
        '/api/trails/layers' {
            # (2026-12-21) One kept mission's big view (?at= its start, ms): its map alone (a data: address) and its path's
            # points (the JSON text, read by the page), so the trail can be drawn over the map or left off.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            $at = [long]0
            if (-not [long]::TryParse([string]$query['at'], [ref]$at) -or $at -le 0) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Give the mission''s start as at=' }; return }
            $layers = Get-PantheonTrailLayers -Settings $State.Settings -StartedAt $at
            if (-not $layers) { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'No map kept for that mission' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ at = $at; map = $layers.map; path = $layers.path })
        }
        '/api/tiles' {
            # (2026-12-25) The tile library: every tile (name, places, sharpness, missions, doors), no pictures, with the stamp
            # of its file. ?since=<stamp>: only { stamp, same: true } while the file is that one still (an open page asks often).
            # (its classes take a moment to compile, so not before there is a library)
            # (2026-12-27) With the common tiles the player hasn't mapped after their own (each has "common"); their stamp too.
            # (2026-12-28) commonTags: what the common tiles say happens in the player's own rooms, by their refs.
            $stamp = Get-PantheonTileStamp -Settings $State.Settings; $common = Get-PantheonTileSyncStamp -Settings $State.Settings; if ($common) { $stamp += '-' + $common }
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            if ([string]$query['since'] -ceq $stamp) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ stamp = $stamp; same = $true }); return }
            if ((Test-Path -LiteralPath (Join-Path $State.Settings.DataRoot 'tiles\library\tiles.bin')) -and -not (Import-PantheonTrail)) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library could not be loaded' }; return }
            $tiles = Get-PantheonTileLibrary -Settings $State.Settings
            if ($null -eq $tiles) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library could not be read' }; return }
            if ($common) { $others = Get-PantheonTileSyncText -Settings $State.Settings; $tiles = $(if ($tiles -ceq '[]') { $others } elseif ($others -ceq '[]') { $tiles } else { $tiles.TrimEnd().TrimEnd(']') + ',' + $others.Substring(1) }) }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"stamp":"' + $stamp + '","commonTags":' + $(if ($common) { Get-PantheonTileSyncTags -Settings $State.Settings } else { '{}' }) + ',"tiles":' + $tiles + '}'))
        }
        '/api/tiles/pictures' {
            # One place's drawings (?place=, empty for the tiles without one), as { pictures: { <ref>: a data: address } }.
            $query = Get-PantheonQuery -RawUrl $request.RawUrl
            if (-not (Import-PantheonTrail)) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library could not be loaded' }; return }
            $pictures = Get-PantheonTilePictures -Settings $State.Settings -Place ([string]$query['place']); $others = Get-PantheonTileSyncPictures -Settings $State.Settings -Place ([string]$query['place'])
            foreach ($k in $others.Keys) { $pictures[$k] = $others[$k] }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ pictures = $pictures })
        }
        '/api/tiles/common' {
            # (2026-12-27, Pantheon.TileSync.psm1) The common map tiles in use and the last look for newer ones.
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonTileSyncState -Settings $State.Settings)
        }
        '/api/tiles/tags' {
            # (2026-12-28, PantheonTileTags.cs) What happens in each tile. GET: { edit, kinds: [{ id, name, missions, about, shape }], tags: {
            # <tile>: [{ kind, mission, label, by, n, of, at }] } }. POST { tile, do, kind, mission, label, at }: a person's word on one, in
            # the maintainer's development folder alone (edit: whether this is one), answered with { problem }. ?read=1: the kept missions not read
            # for tags yet, and how the reading goes; POST { do: "read" }: read them (PantheonTileTagFill.cs). There alone too.
            if ($request.HttpMethod -notin 'GET', 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            $edit = Test-PantheonTileEditor -Settings $State.Settings
            if ($request.HttpMethod -eq 'POST' -and -not $edit) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ off = $true }); return }
            $body = $null; if ($request.HttpMethod -eq 'POST') { try { $body = Read-PantheonJsonBody -Request $request } catch { $body = $null } }
            $start = $body -and $body.PSObject.Properties['do'] -and [string]$body.do -ceq 'read'; $asked = [string](Get-PantheonQuery -RawUrl $request.RawUrl)['read']
            if ($asked -and -not $edit) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ off = $true }); return }
            $has = Test-Path -LiteralPath (Join-Path $State.Settings.DataRoot 'tiles\library\tags.json')
            if (($has -or $asked -or $request.HttpMethod -eq 'POST') -and (-not (Import-PantheonTrail) -or -not ('Pantheon.TileTags' -as [type]))) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library could not be loaded' }; return }
            if ($start -or $asked) { Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonTileTagFill -Settings $State.Settings -Folder (Get-PantheonTrailFolder -Settings $State.Settings) -Rows @(Get-PantheonTrailRecords -Settings $State.Settings) -Start:([bool]$start)); return }
            if ($request.HttpMethod -eq 'POST') {
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ problem = [string](Set-PantheonTileTag -Settings $State.Settings -Ask $body) }); return
            }
            $tags = $(if ($has) { Get-PantheonTileTags -Settings $State.Settings } else { '{}' })
            if ($null -eq $tags) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The file of tile tags could not be read' }; return }
            $kinds = ConvertTo-Json -InputObject @(Get-PantheonTileTagKinds | ForEach-Object { [ordered]@{ id = $_.id; name = $_.name; missions = @($_.missions); about = $_.about; shape = [bool]$_.PSObject.Properties['shape'] } }) -Depth 4 -Compress
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"edit":' + $(if ($edit) { 'true' } else { 'false' }) + ',"kinds":' + $kinds + ',"tags":' + $tags + '}'))
        }
        '/api/tiles/fix' {
            # (2026-12-27, PantheonTileFix.cs) Daedalus' page Correct tiles, in the maintainer's
            # development folder alone (Test-PantheonTileEditor; { off: true } elsewhere, whatever is asked).
            # GET: the kept maps, the reviewed tiles, what waits for an answer, and what can be undone. ?map=<id>: one map or
            # tile with its rooms and borders; and &like=<n>: the kept maps' other borders like its n-th; and &suggest=<a>,<b>:
            # better places for the border of two rooms (b 0: inside one). ?same=<tile>: a tile as each kept map drew it. POST { do, map, a, b,
            # points, tile, on }: one change (TileFixes.Change), answered with { problem, note, map }. ?send=1: what would be sent of
            # the reviewed tiles and how the last sending went; POST { do: "send" }: send them (Start-PantheonTileSend).
            # What takes longer than a moment is answered with { later: <number> }, and ?later=<number> gives the answer once it
            # is there: the work is done on another thread.
            if (-not (Test-PantheonTileEditor -Settings $State.Settings)) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ off = $true }); return }
            if ($request.HttpMethod -notin 'GET', 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            $body = $null; $query = Get-PantheonQuery -RawUrl $request.RawUrl
            if ($request.HttpMethod -eq 'POST') { try { $body = Read-PantheonJsonBody -Request $request } catch { $body = $null } }
            $send = $body -and $body.PSObject.Properties['do'] -and [string]$body.do -ceq 'send'
            if ($send -or ($request.HttpMethod -eq 'GET' -and [string]$query['send'])) {
                if ($send -and (Get-PantheonTileSend -State $State).can) { Start-PantheonTileSend -State $State }
                Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonTileSend -State $State); return
            }
            if (-not (Import-PantheonTrail) -or -not ('Pantheon.TileFixes' -as [type])) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library could not be loaded' }; return }
            if ($request.HttpMethod -eq 'POST') {
                $fix = Invoke-PantheonTileFix -Settings $State.Settings -Ask $body
                if (-not $fix) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Say which change to make' }; return }
            } elseif ([string]$query['later'] -match '^[0-9]{1,9}$') { $fix = [int]$query['later'] }
            else { $fix = Get-PantheonTileFixes -Settings $State.Settings -Map ([string]$query['map']) -Like ([string]$query['like']) -Suggest ([string]$query['suggest']) -Same ([string]$query['same']) }
            $made = Get-PantheonTileFixLater -Number $fix; $text = $made.text
            if ($made.how -eq 'later') { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ later = $fix }); return }
            if ($made.how -eq 'gone') { $text = '' }
            if ($null -eq $text) { Send-PantheonJson -Response $response -Status 500 -Data @{ error = 'The tile library or its corrections could not be read' }; return }
            if ($text -eq '') { Send-PantheonJson -Response $response -Status 404 -Data @{ error = 'This map is no longer kept' }; return }
            Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes($text))
        }
        '/api/tiles/share' {
            # (2026-12-25, Pantheon.TileShare.psm1) Sharing map tiles: GET, whether the notice is due and what was sent. POST
            # { "seen": true }: the notice was seen; { "answer": "yes" or "no" }: what a player who is asked first said;
            # { "forget": true }: delete what this PC sent.
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                if ($body -and $body.PSObject.Properties['seen'] -and $body.seen) { Set-PantheonTileShareSeen -Settings $State.Settings -NowMs (Get-PantheonNowMs) }
                elseif ($body -and $body.PSObject.Properties['answer'] -and @('yes', 'no') -ccontains $body.answer) { Set-PantheonTileShareSeen -Settings $State.Settings -NowMs (Get-PantheonNowMs) -Answer $body.answer }
                elseif ($body -and $body.PSObject.Properties['forget'] -and $body.forget) { Set-PantheonTileShareForget -Settings $State.Settings; Update-PantheonTileShareWatch -State $State -Now }
                else { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send { "seen": true }, { "answer": "yes" }, { "answer": "no" } or { "forget": true }' }; return }
            } elseif ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonTileShareState -Settings $State.Settings)
        }
        '/api/errors/share' {
            # (2026-12-26, Pantheon.ErrorReports.psm1) Error reports: GET, whether the notice is due, what was sent and what
            # would go next. POST { "seen": true }: the notice was answered. The switch itself is a setting (errorShare).
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                if ($body -and $body.PSObject.Properties['seen'] -and $body.seen) { Set-PantheonErrorShareSeen -Settings $State.Settings -NowMs (Get-PantheonNowMs) }
                else { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send { "seen": true }' }; return }
            } elseif ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            $esInfo = Get-PantheonErrorShareInfo -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonErrorShareState -Settings $State.Settings -Setting ([string](Get-PantheonUserSettings -Settings $State.Settings).errorShare) -App $esInfo.app -Names $esInfo.names)
        }
        '/api/errors/page' {
            # (2026-12-26) An error of the page's own scripts (app/js/error-share.js): kept with the failed steps on this PC.
            # POST { type, message, stack: ["name file.js:12", ...] }; a stack line of another shape is left out.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { $body = $null }
            if (-not $body -or -not $body.PSObject.Properties['message'] -or $body.message -isnot [string] -or -not $body.message) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send { "type", "message", "stack" }' }; return }
            $epStack = @($(if ($body.PSObject.Properties['stack']) { $body.stack }) | Where-Object { $_ -is [string] -and $_ -cmatch '^[A-Za-z0-9_$.<>-]{0,80} ?[A-Za-z0-9_.-]{1,60}\.(js|html):[0-9]{1,6}$' } | Select-Object -First 6)
            $epType = $(if ($body.PSObject.Properties['type'] -and [string]$body.type -cmatch '^[A-Za-z]{1,60}$') { [string]$body.type } else { '' })
            Write-PantheonStepError -State $State -Step 'Page script' -Err ([string]$body.message) -Quiet -From 'page' -About @{ type = $epType; where = $(if ($epStack.Count) { ($epStack[0] -split ' ')[-1] } else { '' }); stack = ($epStack -join ' < ') }
            Send-PantheonJson -Response $response -Status 200 -Data @{ ok = $true }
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
            # A damaged one says so: the page must not take it for "no friends yet".
            if (-not $doc) { $doc = $(if (Test-PantheonSocialDocDamaged -Settings $State.Settings -Name $docName) { '{"unreadable":true}' } else { '{}' }) }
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
        }
        '/api/social/relay/call' {
            # (Stability, fault pass, Pantheon.Relay.psm1) A page call to the relay that was still under way when its POST
            # was answered { pending, id }: GET ?id= says how it stands, the same answer as the POST once it is done.
            if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
            $callId = [string]$request.QueryString['id']
            if ($callId -notmatch '^\d{1,16}$') { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Give the id of a relay call' }; return }
            Send-PantheonRelayCallAnswer -Response $response -Job (Receive-PantheonRelayPageCall -Settings $State.Settings -Id $callId -NowMs (Get-PantheonNowMs)); return
        }        { @('/api/social/relay', '/api/social/relay/address', '/api/social/relay/info') -contains $_ } {
            # (Social step 2, Pantheon.Relay.psm1) GET: the address and whether a session is held. POST /relay: a call the
            # page made (and signed) passed on to the relay; /address: the player's own relay; /info: the relay's /v1/info.
            $now = Get-PantheonNowMs
            $relayMods = @('Pantheon.Relay.psm1', 'Pantheon.Social.psm1' | ForEach-Object { Join-Path $PSScriptRoot $_ })   # (fault pass) a page call's runspace loads these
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
                # (Stability, fault pass) Held and fresh: answered here. Else read in the background (a slow relay never
                # holds the helper); the page is answered { pending, id } when it takes longer than a moment.
                if ($force -or -not (Test-PantheonRelayInfoHeld -Settings $State.Settings -NowMs $now)) {
                    Send-PantheonRelayCallAnswer -Response $response -Job (Start-PantheonRelayPageCall -Settings $State.Settings -Kind 'info' -Force:$force -NowMs $now -Modules $relayMods); return
                }
                $info = Get-PantheonRelayInfo -Settings $State.Settings -Force:$force -NowMs $now
                if (-not $info.ok) { Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $false; url = $info.url; problem = $info.problem }); return }
                Send-PantheonResponse -Response $response -Status 200 -ContentType 'application/json; charset=utf-8' -Body ($script:Utf8NoBom.GetBytes('{"ok":true,"url":' + (ConvertTo-Json -InputObject ([string]$info.url) -Compress) + ',"info":' + $info.info + '}')); return
            }
            # (Stability, fault pass) In the background: a slow or unreachable relay never holds the helper's loop.
            Send-PantheonRelayCallAnswer -Response $response -Job (Start-PantheonRelayPageCall -Settings $State.Settings -Kind 'call' -Call $body -NowMs $now -Modules $relayMods)
        }
        { @('/api/social/moderator', '/api/social/moderator/key') -contains $_ } {
            # (Piece 6, moderation, Pantheon.Relay.psm1) The relay moderator's key file: GET, whether one is chosen on this
            # PC (its name, never its place or its text); POST { pick } opens Windows' Choose window, { forget } drops it.
            # GET /key: the file's text, read now for one signature in the page; answered no-store, never logged or kept.
            if ($path -eq '/api/social/moderator/key') {
                if ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET' }; return }
                $k = Get-PantheonModKeyText -Settings $State.Settings
                if (-not $k.ok) { Send-PantheonJson -Response $response -Status 404 -Data ([ordered]@{ ok = $false; problem = $k.problem }); return }
                $response.Headers['Cache-Control'] = 'no-store'
                Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ ok = $true; key = $k.text }); return
            }
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ ok = $false; error = 'Send a small JSON object' }; return }
                if ($body -and $body.PSObject.Properties['forget'] -and $body.forget) {
                    # (Review 0.1.92 helper #8) Not while the Choose window is open: it is closed first.
                    if (-not (Stop-PantheonModKeyPick)) { Send-PantheonJson -Response $response -Status 409 -Data ([ordered]@{ ok = $false; problem = 'Close the Choose window first, then forget the key file.' }); return }
                    [void](Set-PantheonModKeyPath -Settings $State.Settings -Path '')
                }
                elseif ($body -and $body.PSObject.Properties['pick'] -and $body.pick) { [void](Start-PantheonModKeyPick) }
                else { Send-PantheonJson -Response $response -Status 400 -Data @{ ok = $false; error = 'Send { "pick": true } or { "forget": true }' }; return }
            }
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonModKeyState -Settings $State.Settings)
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
                # (after 0.1.92) held, or a page shown a list that could not be read or has changed since: 503 in plain words
                if (-not $saved.ok) { Send-PantheonJson -Response $response -Status $(if ($null -ne $saved.PSObject.Properties['held'] -and $saved.held) { 503 } else { 400 }) -Data @{ error = $saved.problem }; return }
            } elseif ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            # (after 0.1.92) base: the mark of the list shown (taken before it is read, so a change in between refuses the save)
            $expBase = Get-PantheonExpectedMark -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ shipped = (Get-PantheonExpectedShipped -AppRoot $State.Settings.AppRoot); mine = (Get-PantheonExpected -Settings $State.Settings); base = $expBase })
        }
        '/api/goals' {
            # Ganesha: the saved goals, in their order.
            $goals = @(Get-PantheonGoals -Settings $State.Settings)
            if (-not $goals.Count) { Assert-PantheonOwnFileRead -Path (Get-PantheonGoalsPath -Settings $State.Settings -Read) }   # held open by another program is not "no goals" (503)
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ goals = $goals })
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
            $meta = Get-PantheonWorldStateNow -State $State
            $view = Get-PantheonWorldViewKept -State $State   # (2026-12-15) worked out once for each kept copy, not at every ask
            $fetchedAt = 0L; if ($meta -and $meta.PSObject.Properties['fetchedAt']) { $fetchedAt = [long]$meta.fetchedAt }
            # (perf pass 3, 2026-12-18) why the last fetch failed, when it did: with a copy kept from before (kept =
            # true) the page says it shows an older one; the server is left alone for a while (Get-PantheonWorldStateWait)
            $problem = ''; $keptOk = $false
            if ($meta -and $meta.PSObject.Properties['lastProblem'] -and $meta.lastProblem) { $problem = [string]$meta.lastProblem; $keptOk = [bool]$meta.ok }
            elseif ($meta -and -not $meta.ok -and $meta.PSObject.Properties['problem']) { $problem = [string]$meta.problem }
            Send-PantheonJson -Response $response -Status 200 -Data ([ordered]@{ world = $view; fetchedAt = $fetchedAt; now = (Get-PantheonNowMs); problem = $problem; kept = $keptOk; asking = [bool]($meta -and $meta.PSObject.Properties['asking'] -and $meta.asking) })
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
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonOracle -Settings $State.Settings -NowMs (Get-PantheonNowMs) -Setting ([string]$user.liveExtras) -Background)
        }
        '/api/market/price' {
            # s52: what players pay for one item, from warframe.market's public figures; asked only when the page
            # asks (the player pressed "Get prices") and the "trade prices" setting is on. One item a request.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
            $itemName = $(if ($body -and $body.PSObject.Properties['name']) { [string](Get-PantheonBodyField $body 'name') } else { '' })
            $user = Get-PantheonUserSettings -Settings $State.Settings
            $mCur = Get-PantheonCurrentData -Settings $State.Settings
            Request-PantheonOutside -State $State -Context $Context -Kind 'price' -Ask @{ name = $itemName; setting = [string]$user.marketPrices; build = $(if ($mCur) { [string]$mCur.build } else { '' }) }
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
            $code = @{ started = 202; running = 409; badmodel = 400; off = 403; cloud = 422; unchecked = 424 }[$started]   # (2026-12-23) 422: a cloud model, 424: not known to run here; neither asked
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
            $code = @{ started = 202; running = 409; badmodel = 400; bad = 400; off = 403; noroom = 507; cloud = 422; unchecked = 424 }[$started]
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
            # (plan 33 step 5) and the Coda and Tenet weapons' element bonus, at most every 2 hours
            Request-PantheonOutside -State $State -Context $Context -Kind 'stock' -Ask @{ noFetch = ($user.wikiData -ne 'on'); setting = [string]$user.wikiData }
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
            Request-PantheonOutside -State $State -Context $Context -Kind 'schedules' -Ask @{}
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
        '/api/alerts' {
            # (2026-12-25) The player's own alerts: GET what is picked, what comes up next and what was told in this run;
            # POST the picks (the whole of them; what is not a pick is left out).
            if ($request.HttpMethod -eq 'POST') {
                try { $body = Read-PantheonJsonBody -Request $request } catch { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send a small JSON object' }; return }
                if (-not $body -or -not $body.PSObject.Properties['picks'] -or $body.picks -isnot [System.Management.Automation.PSCustomObject]) { Send-PantheonJson -Response $response -Status 400 -Data @{ error = 'Send the picks' }; return }
                [void](Set-PantheonAlertPicks -Settings $State.Settings -Value $body.picks)
                $State.AlertsAt = [long]0   # worked out at the next pass of the loop
            } elseif ($request.HttpMethod -ne 'GET') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use GET or POST' }; return }
            $status = Get-PantheonAlertsStatus -Settings $State.Settings -Watch $State.Alerts -NowMs (Get-PantheonNowMs)
            $status['radio'] = Get-PantheonRadioChoices   # (2026-12-28) the radio lines that can be picked
            Send-PantheonJson -Response $response -Status 200 -Data $status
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
            try { [void](Get-PantheonWorldStateNow -State $State) } catch { Add-PantheonFault -Step 'World state' -Err $_ }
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
            $world = Get-PantheonWorldStateNow -State $State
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
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonUpdateStatus -State $State -User $user)
        }
        '/api/appupdate/check' {
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if ($env:PANTHEON_APPUPDATE -eq 'off') { Send-PantheonJson -Response $response -Status 409 -Data @{ error = 'Looking for Pantheon updates is switched off in this copy.' }; return }
            if (Test-PantheonDevChannel -State $State) {
                # A look already under way is waited for, not started twice.
                $run = $State.AppUpdateWatch.devFetch; $State.AppUpdateWatch.devFetch = $null
                if (-not $run) { $run = Start-PantheonDevFetch -RepoRoot $State.Settings.RepoRoot }
                [void](Complete-PantheonDevCheck -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -Run $run -NowMs (Get-PantheonNowMs) -WaitMs 20000)
            }
            else { [void](Invoke-PantheonAppUpdateCheck -Settings $State.Settings -NowMs (Get-PantheonNowMs)) }
            $user = Get-PantheonUserSettings -Settings $State.Settings
            Send-PantheonJson -Response $response -Status 200 -Data (Get-PantheonUpdateStatus -State $State -User $user)
        }
        '/api/appupdate/install' {
            # "Click here to update": install the latest release into the separate install; a development folder is never written to.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if (Test-PantheonDevChannel -State $State) {
                # A development folder set up for it is updated in place, then started again: its files are this helper's own.
                $r = Install-PantheonDevUpdate -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -Running
                Send-PantheonJson -Response $response -Status ($(if ($r.ok) { 200 } else { 409 })) -Data $r
                if ($r.ok) { Restart-PantheonDevFolder -State $State }
                return
            }
            # (the background download writes the same files)
            $under = $State.AppUpdateWatch.job
            if ($under -and -not $under.Handle.IsCompleted) { Send-PantheonJson -Response $response -Status 409 -Data ([ordered]@{ ok = $false; version = ''; path = $null; problem = 'Pantheon is still downloading it. Try again in a moment.' }); return }
            $r = Install-PantheonAppUpdate -Settings $State.Settings -RepoRoot $State.Settings.RepoRoot -NowMs (Get-PantheonNowMs)
            Send-PantheonJson -Response $response -Status ($(if ($r.ok) { 200 } else { 409 })) -Data $r
        }
        '/api/appupdate/restart' {
            # Start the installed Pantheon (the version just installed) and end this one.
            if ($request.HttpMethod -ne 'POST') { Send-PantheonJson -Response $response -Status 405 -Data @{ error = 'Use POST' }; return }
            if (Test-PantheonDevChannel -State $State) {
                Send-PantheonJson -Response $response -Status 200 -Data @{ restarting = $true }
                Restart-PantheonDevFolder -State $State
                return
            }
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

function Read-PantheonScriptHead {
    # (2026-12-23, bundle memory) A script's first 32768 characters, enough for Test-PantheonStrictScript: the longest
    # lead-in before 'use strict' in app\js is ~4,200 characters. Reading only the head keeps the test from making a
    # whole UTF-16 copy of each of the ~215 scripts at every start. Those copies landed on the large object heap: a
    # measured pair with a forced collection showed +42 MB on it with bundles on, and the same live data either way.
    param([string]$Path)
    $r = New-Object System.IO.StreamReader($Path, $script:Utf8NoBom, $true)
    try { $buf = New-Object char[] 32768; $n = $r.ReadBlock($buf, 0, $buf.Length); return (New-Object string($buf, 0, $n)) } finally { $r.Dispose() }
}
$script:StaticBundleGcStamp = ''   # the stamp whose bundles have all been built and a collection asked for
$script:StaticBundleOldBuilt = @{}  # stamp -> $true: one of its bundles was built the old way, from text

function Request-PantheonBundleGc {
    # (2026-12-23, bundle memory) A bundle built the old way, from text (Build-PantheonStaticBundleText: the builder from
    # bytes not compiled, or a file it leaves to it), leaves its text copies on the large object heap, which the collector
    # leaves for a rare full collection and does not give back (a measured pair: +42 MB on it, the same live data). Once
    # every bundle of such a stamp is built, the one compacting collection of Set-PantheonGcDue is asked for, made at the
    # next quiet moment. At once, not later: made 30 s on it freed the garbage but no longer gave the space back. Bundles
    # all built from bytes make no such garbage and ask for nothing. $true when it asked, once a stamp.
    param($State, [string]$Stamp)
    $plan = $script:StaticBundlePlan
    if (-not $plan -or -not $Stamp -or $plan.Stamp -cne $Stamp -or $script:StaticBundleGcStamp -ceq $Stamp -or -not $script:StaticBundleOldBuilt[$Stamp]) { return $false }
    if (@($plan.Lists.Keys | Where-Object { -not $script:StaticBundleBody.ContainsKey($Stamp + '|' + $_) }).Count) { return $false }
    $script:StaticBundleGcStamp = $Stamp
    Set-PantheonGcDue -State $State
    return $true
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
        $strict = $ok -and (Test-PantheonStrictScript -Text (Read-PantheonScriptHead -Path $file))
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
    $body = $null
    # (2026-12-23, bundle memory) Made from bytes (helper/PantheonBundle.cs: no text copies, so no large garbage); the
    # old build below when that is not compiled or leaves a bundle to it (a file it cannot copy as it is).
    if (Initialize-PantheonBundleBuilder) {
        try {
            $bbFiles = @($plan.Lists[$Number])
            $bbOut = [Pantheon.BundleBuilder]::Build([string[]]@($bbFiles | ForEach-Object { Join-Path (Join-Path $AppRoot 'js') ($_.Replace('/', '\')) }),
                [string[]]@($bbFiles | ForEach-Object { '/js/' + $_ }), ('/js/_bundle/' + $Number + '.js'),
                ('//# sourceMappingURL=/js/_bundle/' + $Number + '.js.map?v=' + [uri]::EscapeDataString($Stamp) + "`n"))
            if ($bbOut) { $body = @{ Js = $bbOut[0]; Map = $bbOut[1] } }
        } catch { Write-Host "Script bundle $Number from bytes: $($_.Exception.Message)" }
    }
    if (-not $body) {
        $body = Build-PantheonStaticBundleText -Files @($plan.Lists[$Number]) -Number $Number -Stamp $Stamp -AppRoot $AppRoot
        $script:StaticBundleOldBuilt[$Stamp] = $true   # its garbage: Request-PantheonBundleGc
    }
    $script:StaticBundleBody[$key] = $body
    return $body
}

function Build-PantheonStaticBundleText {
    # A bundle made the first way, as text (each file a string, the whole bundle a string, then its bytes): the
    # fallback of Get-PantheonStaticBundle, and the reference its check compares the bytes build with.
    param([string[]]$Files, [int]$Number, [string]$Stamp, [string]$AppRoot)
    $v = [uri]::EscapeDataString($Stamp)
    $js = New-Object System.Text.StringBuilder; $sections = New-Object System.Collections.ArrayList; $line = 0
    foreach ($rel in $Files) {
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
    return @{ Js = $script:Utf8NoBom.GetBytes($js.ToString()); Map = $script:Utf8NoBom.GetBytes($mapJson) }
}

$script:BundleBuilderFailed = $false
$script:BundleBuilderFault = $null   # (2026-12-23) why it did not compile, for /api/perf (paths taken out)

function Set-PantheonBundleBuilderFault {
    param([string]$Message)
    $script:BundleBuilderFailed = $true
    $script:BundleBuilderFault = (($Message -split "`r?`n")[0] -replace '[A-Za-z]:\\[^\s:"'']*', '<path>')
    if ($script:BundleBuilderFault.Length -gt 300) { $script:BundleBuilderFault = $script:BundleBuilderFault.Substring(0, 300) }
    Write-Host "Script bundles from bytes (built the old way): $script:BundleBuilderFault"
}

function Get-PantheonBundlePerf {
    # (2026-12-23) For /api/perf: whether the bundles are built from bytes, why not when its compile failed, and the
    # stamps one of whose bundles was built the old way (each asks for a compacting collection).
    [ordered]@{ fromBytes = [bool](-not $script:BundleBuilderFailed -and ('Pantheon.BundleBuilder' -as [type])); fault = $script:BundleBuilderFault
        oldWayStamps = @($script:StaticBundleOldBuilt.Keys).Count }
}
function Get-PantheonBundleBuilderSource {
    # helper/PantheonBundle.cs, or $null when it is compiled already or could not be.
    if ($script:BundleBuilderFailed -or ('Pantheon.BundleBuilder' -as [type])) { return $null }
    return [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonBundle.cs'), [System.Text.Encoding]::UTF8)
}

function Initialize-PantheonBundleBuilder {
    # Whether [Pantheon.BundleBuilder] can be used: compiled here if the start did not (it is compiled with
    # PantheonClock.cs there). A failed compile is noted once, and the bundles are built the old way from then on.
    # -Source: compile this instead (the check of a failed compile).
    param([string]$Source)
    if ($script:BundleBuilderFailed) { return $false }
    if (-not $Source -and ('Pantheon.BundleBuilder' -as [type])) { return $true }
    try {
        if (-not $Source) { $Source = Get-PantheonBundleBuilderSource }
        Add-Type -TypeDefinition $Source -Language CSharp -ErrorAction Stop
        return [bool]('Pantheon.BundleBuilder' -as [type])
    } catch {
        Set-PantheonBundleBuilderFault -Message $_.Exception.Message
        return $false
    }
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
        [void](Request-PantheonBundleGc -State $State -Stamp $script:StaticStamp)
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
        $html = [System.IO.File]::ReadAllText($full, $script:Utf8NoBom).Replace('{{PANTHEON_TOKEN}}', $State.Token).Replace('{{PANTHEON_BUILD}}', $(if (Test-PantheonDevBuild -Settings $State.Settings) { 'dev' } else { '' }))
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

function Send-PantheonPictureFile {
    # The answer to a picture's question: the kept file, or 404 without one.
    param($Response, $Picture)
    if (-not $Picture) { Send-PantheonJson -Response $Response -Status 404 -Data @{ error = 'No picture' }; return }
    Send-PantheonResponse -Response $Response -Status 200 -ContentType $Picture.ContentType -Body ([System.IO.File]::ReadAllBytes($Picture.Path)) -CacheSeconds 604800
}

function Request-PantheonOutside {
    # (2026-12-26) A question that may need the internet, worked out beside the loop (Pantheon.OutsideReads.psm1): its
    # connection stays open and Complete-PantheonOutside answers it.
    param($State, $Context, [string]$Kind, [hashtable]$Ask)
    if (-not $State.PSObject.Properties['Outside']) { $State | Add-Member -NotePropertyName Outside -NotePropertyValue $null }
    if (-not $State.Outside) { $State.Outside = New-PantheonOutsideReads -PictureList (Get-PantheonPictureListTable) }
    $Ask['settings'] = $State.Settings
    Add-PantheonOutsideRead -Reads $State.Outside -Kind $Kind -Ask $Ask -Context @{ response = $Context.Response; path = ([string]$Context.Request.RawUrl -split '\?', 2)[0]; setting = $Ask['setting'] } -NowMs (Get-PantheonNowMs)
}

function Complete-PantheonOutside {
    # Sends the answers that are ready. One that cannot be sent (the page is gone) stops nothing. -WaitMs (the checks, which
    # run no loop): not back before every question is answered, or that time is over.
    param($State, [int]$WaitMs = 0)
    if (-not $State.PSObject.Properties['Outside'] -or -not $State.Outside) { return }
    $until = (Get-PantheonNowMs) + $WaitMs
    while ($true) {
        foreach ($a in (Receive-PantheonOutsideReads -Reads $State.Outside -NowMs (Get-PantheonNowMs))) {
            $r = $a.context.response
            try {
                if ($a.problem) { Write-PantheonStepError -State $State -Step "Request $($a.context.path)" -Err $a.problem -Quiet }
                if ($a.kind -in 'picture', 'icon', 'wikipicture') { Send-PantheonPictureFile -Response $r -Picture $a.result }
                elseif ($a.problem -or $null -eq $a.result) { Send-PantheonJson -Response $r -Status 500 -Data @{ error = 'Internal error' } }
                elseif ($a.kind -eq 'price') { Send-PantheonJson -Response $r -Status $(if ($a.result.ok) { 200 } else { 400 }) -Data $a.result }
                else {
                    if ($a.kind -eq 'stock') { $a.result['setting'] = [string]$a.context.setting }
                    Send-PantheonJson -Response $r -Status 200 -Data $a.result
                }
            } catch { if (-not (Test-PantheonPageGone -Err $_)) { Write-PantheonStepError -State $State -Step "Request $($a.context.path)" -Err $_ -Quiet } }
        }
        $left = $until - (Get-PantheonNowMs)
        if ($left -le 0 -or -not $State.Outside.Waiting.Count) { return }
        [void]$State.Outside.Ready.WaitOne([int][Math]::Min(500, $left))
    }
}

function Wait-PantheonRequest {
    # The loop's wait: true when the page asked something, false when $Ms are over. Answers that become ready meanwhile
    # (Complete-PantheonOutside) are sent at once. -Also: one more thing that ends the wait (a Joker's chime).
    param($State, $Pending, [int]$Ms, $Also = $null)
    if (-not $State.Outside -and -not $Also) { return $Pending.AsyncWaitHandle.WaitOne($Ms) }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $on = New-Object System.Collections.ArrayList; [void]$on.Add($Pending.AsyncWaitHandle)
    if ($State.Outside) { [void]$on.Add($State.Outside.Ready) }
    if ($Also) { [void]$on.Add($Also) }
    $outside = $(if ($State.Outside) { 1 } else { -1 })
    while ($true) {
        $left = [Math]::Max(0, $Ms - [int]$sw.ElapsedMilliseconds)
        $which = [System.Threading.WaitHandle]::WaitAny([System.Threading.WaitHandle[]]$on.ToArray(), $left)
        if ($which -eq 0) { return $true }
        if ($State.Outside -and ($which -eq $outside -or $State.Outside.Waiting.Count)) { Complete-PantheonOutside -State $State }
        if ($which -ne $outside -or $left -eq 0) { return $false }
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
    if ($current) { try { $picture = Get-PantheonPicture -Settings $State.Settings -Id ([string]$query['id']) -Build ([string]$current.build) -NoFetch } catch { $picture = $null } }
    if ($picture -and $picture['Due']) { Request-PantheonOutside -State $State -Context $Context -Kind 'picture' -Ask @{ id = [string]$query['id']; build = [string]$current.build }; return }
    Send-PantheonPictureFile -Response $response -Picture $picture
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
    try { $picture = Get-PantheonWikiPicture -Settings $State.Settings -File ([string]$query['file']) -NoFetch } catch { $picture = $null }
    if ($picture -and $picture['Due']) {
        if ((Get-PantheonUserSettings -Settings $State.Settings).wikiData -eq 'on') { Request-PantheonOutside -State $State -Context $Context -Kind 'wikipicture' -Ask @{ file = [string]$query['file'] }; return }
        $picture = $null
    }
    Send-PantheonPictureFile -Response $response -Picture $picture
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
    try { $icon = Get-PantheonWikiIcon -Settings $State.Settings -File ([string]$query['file']) -NoFetch } catch { $icon = $null }
    if ($icon -and $icon['Due']) { Request-PantheonOutside -State $State -Context $Context -Kind 'icon' -Ask @{ file = [string]$query['file'] }; return }
    Send-PantheonPictureFile -Response $response -Picture $icon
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

function Open-PantheonListener {
    # Listens on this PC's own address, or throws. A listener that could not start can't be used again: a new one each time.
    param([int]$Port)
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://127.0.0.1:$Port/")
    try { $l.Start(); return $l } catch { $l.Close(); throw }
}

function Invoke-PantheonOwnAddress {
    # One request to the Pantheon that runs on this PC, past any proxy; its answer's text. Throws when there is none.
    param([string]$Url, [string]$Token = '', [switch]$Post, [int]$WaitMs = 15000)
    $ask = [System.Net.WebRequest]::Create($Url); $ask.Timeout = $WaitMs; $ask.ReadWriteTimeout = $WaitMs; $ask.Proxy = $null
    if ($Token) { $ask.Headers.Add('X-Pantheon-Token', $Token) }
    if ($Post) { $ask.Method = 'POST'; $ask.ContentLength = 0 }
    $answer = $ask.GetResponse()
    try { return (New-Object System.IO.StreamReader($answer.GetResponseStream())).ReadToEnd() } finally { $answer.Close() }
}

function Get-PantheonRunningVersion {
    # The Pantheon that answers at -Origin: @{ version; dev; token }, or $null when none does. Its page gives this PC's own
    # programs its session key, as it gives the browser.
    param([string]$Origin)
    try {
        $page = Invoke-PantheonOwnAddress -Url "$Origin/" -WaitMs 3000
        $token = [regex]::Match($page, '<meta name="pantheon-token" content="([^"]+)"'); $build = [regex]::Match($page, '<meta name="pantheon-build" content="([^"]*)"')
        if (-not $token.Success) { return $null }
        $said = Invoke-PantheonOwnAddress -Url "$Origin/api/status" -Token $token.Groups[1].Value | ConvertFrom-Json
        return @{ version = [string]$said.version; dev = ($build.Success -and $build.Groups[1].Value -eq 'dev'); token = $token.Groups[1].Value }
    } catch { return $null }
}

function Get-PantheonListenerInTurn {
    # (2026-12-28, the owner: after an update "only launches the update") The address is taken. By an older Pantheon: it is asked
    # to end, as Quit does, and one that hasn't after 20 seconds is stopped. By one that is ending just now, which no longer
    # answers: it is waited for, 10 seconds at most. Returns the listener, or $null: the same or a newer version runs, a
    # development build does or is this one, or another program has the address.
    # -WaitMs (the checks) stands for both waits.
    param($Settings, [string]$Origin, [int]$WaitMs = 0)
    if ($Settings.DryRun) { return $null }
    $try = { param([int]$Ms) $clock = [System.Diagnostics.Stopwatch]::StartNew(); while ($true) { try { return (Open-PantheonListener -Port $Settings.Port) } catch { if ($clock.ElapsedMilliseconds -ge $Ms) { return $null } }; Start-Sleep -Milliseconds 250 } }
    $older = $false
    if (Test-PantheonAlreadyRunning -Url "$Origin/") {
        if (Test-PantheonDevBuild -Settings $Settings) { return $null }
        $runs = Get-PantheonRunningVersion -Origin $Origin
        if ($runs) {
            $its = ConvertTo-PantheonVersion $runs.version
            if ($runs.dev -or -not $its -or $its -ge (ConvertTo-PantheonVersion $script:PantheonVersion)) { return $null }
            Write-Host "Pantheon $its is still running; it is asked to end, and this newer version takes its place."
            $older = $true
            try { [void](Invoke-PantheonOwnAddress -Url "$Origin/api/stop" -Token $runs.token -Post) } catch { Write-Host "It did not answer: $($_.Exception.Message)" }
        } elseif (Test-PantheonAlreadyRunning -Url "$Origin/") { return $null }
    }
    $l = & $try $(if ($WaitMs) { $WaitMs } elseif ($older) { 20000 } else { 10000 })
    if ($l -or -not $older) { return $l }
    try { if (-not (Stop-PantheonOlderCopies -RepoRoot $Settings.RepoRoot)) { return $null } } catch { Write-Host "It could not be stopped: $($_.Exception.Message)"; return $null }
    return (& $try 5000)
}

function Start-PantheonHelper {
    # Runs until the console window closes, POST /api/stop arrives or Quit is chosen in the tray. Returns an exit code.
    # (2026-12-23) This runspace answers one ask at a time: a held file or a held accounts lock is waited for briefly here
    # (Test-PantheonShortWaits, Pantheon.Account.psm1), then the step says so and tries again; background runspaces wait longer.
    $global:PantheonHelperShortWaits = $true
    $settings = Get-PantheonSettings
    foreach ($dir in @($settings.DataRoot, $settings.ConfigRoot)) {
        if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    }
    # (normalise C, 2026-12-19) Stored files brought to their current shape before anything reads them (each
    # migration once, with a copy kept first; one that fails is undone and Pantheon starts anyway).
    $migrated = $null
    try { $migrated = Invoke-PantheonMigrations -ConfigRoot $settings.ConfigRoot -DataRoot $settings.DataRoot } catch { $migrated = [pscustomobject]@{ ran = @(); failed = $null; problem = [string]$_.Exception.Message; stores = $null } }
    if ($migrated -and $migrated.problem) { Write-Host ('Pantheon: ' + $migrated.problem) }
    try { [void](Remove-PantheonLeftovers -Settings $settings) } catch { Add-PantheonFault -Step 'Unfinished files' -Err $_ }   # (2026-12-27) what a stop by force left of a save
    try { [void](Limit-PantheonDataLogs -Settings $settings) } catch { Add-PantheonFault -Step 'Logs cut to size' -Err $_ }   # (2026-12-25) before anything writes to them
    if ($migrated -and $migrated.problem) { Write-PantheonProblemLine -Settings $settings -Step 'Changes of shape at the start' -Text ([string]$migrated.problem) -Count 1 }
    $state = [pscustomobject]@{
        Settings  = $settings
        Token     = (New-PantheonToken)
        Origin    = "http://127.0.0.1:$($settings.Port)"
        StartedAt = (Get-PantheonNowMs)
        Running   = $true
        StartNoted = $false   # (2026-12-26) its start stands in problems\problems.jsonl
        StepErrors = $null   # (2026-12-23) the loop's failed steps, each kind once (Write-PantheonStepError)
        DataJob   = $null
        AccountJob = $null
        LedgerJob  = $null   # (after 0.1.89) the mission ledger after an AlecaFrame import, in the readings' runspace (Start-PantheonLedgerJob)
        Connect    = $null
        EeJob      = $null
        EeKindsJob = $null   # (0.1.89) the line kinds' count, in the readings' runspace (Start-PantheonEeKindsJob)
        EeKindsAsked = [long]0   # (0.1.89) when Hermes last asked for the kinds while a count was due
        GcDueAt    = [long]0   # (0.1.89) an import's garbage, collected at the next quiet moment (Set-PantheonGcDue)
        GcClimbAt  = [long]0   # (2026-12-26) when the climb since the last collection was last looked at (Update-PantheonGcAfterClimb)
        Calm       = $null     # (2026-12-26) since when nothing is played (Test-PantheonCalm)
        Meter      = $null     # (2026-12-27) the loop's stopwatch (Get-PantheonLoopMeter)
        DoneJobsAt = [long]0   # (2026-12-26) when ended jobs were last let go of (Clear-PantheonDoneJobs)
        GcLast     = $null    # (0.1.89) that collection's pause and private bytes (Invoke-PantheonGcAfterImport)
        GcDueWhy   = ''       # (2026-12-23) what asked for it: 'import,eelog,idle,start' (Set-PantheonGcDue)
        GcDueSince = [long]0   # (2026-12-23) when it became due (the 3 s wait ends 2 minutes on)
        GcStartAsked = $false   # (2026-12-23) the start's collection asked for (Update-PantheonGcAfterStart)
        MissionRowsReady = $false   # (2026-12-27) the kept missions' JSON is made ahead, a piece at a pass (Update-PantheonMissionRowsAhead)
        LastRequestAt = [long]0   # (2026-12-23) when the loop last took a request
        EeRunspace = $null   # (2026-12-18, wave C [67]) the kept runspace the EE.log readings run in (Get-PantheonEeReader)
        EeHung     = (New-Object System.Collections.ArrayList)   # (2026-12-18, wave C [68]) readings stopped as hung, let go once they end
        Live       = $null
        LogWatch   = $null   # (2026-12-12) the EE.log watcher, dev builds only (Pantheon.LogWatch.psm1)
        EeWatch    = [pscustomobject]@{ checkedAt = 0; readStamp = $null; readAt = 0; handled = $true; found = $false; lastResult = $null
            endedAt = [long]0; tookMs = [long]0; lastMission = [long]0; momentDone = $null; momentSeen = $false; owed = $false; ways = @{} }   # (2026-12-15) Update-PantheonEeLogWatch
        GameFiles  = [pscustomobject]@{ checkedAt = [long]0; eelog = $null; aleca = $null; note = $null }   # (plan 62) Update-PantheonGameFilesWatch
        AlecaWatch = [pscustomobject]@{ checkedAt = 0; stamp = $null; changedAt = 0; importedStamp = $null; handled = $true; found = $false; lastResult = $null }
        NewsJob    = $null
        OverframeJob = $null; PortauResult = $null; RelicRead = $null; RelicLook = $null; RelicLookDone = $null; RivenCheck = $null; VaultMarks = $null; VendorReader = $null; VendorWatch = $null; VendorLast = $null   # (2026-12-18) the relic reward screen being read, the looks at it, and the last screen done with (Pantheon.RelicScreen.psm1); Vendor*: the vendor price reader, its log watch, the last row kept (Pantheon.VendorPrices.psm1)
        DuviriSeenKeys = $null; DuviriSeenFor = $null   # (2026-12-19) the Cave offers already kept, and the file they are of (Save-PantheonDuviriSeen)
        NewsWatch  = [pscustomobject]@{ checkedAt = 0; handled = $true; lastRun = $null }
        VideosJob  = $null   # (plan 58) the Videos app's channel checks
        TileShareJob = $null; TileShareAt = [long](Get-PantheonNowMs) - 300000   # (2026-12-25) sending map tiles; first look 5 minutes after start
        TileSendJob = $null   # (2026-12-27) the reviewed tiles on their way, after a press
        TileSyncJob = $null; TileSyncAt = [long](Get-PantheonNowMs) - 420000   # (2026-12-27) the common map tiles; first look 3 minutes after start
        ErrorShareJob = $null; ErrorShareAt = [long](Get-PantheonNowMs) - 240000   # (2026-12-26) sending error reports; first look 6 minutes after start
        TilesJob   = $null; TilesWatchAt = [long](Get-PantheonNowMs) - 120000   # (2026-12-25) the kept maps read into the tile library, once; first look 3 minutes after start
        VideosWatchAt = [long](Get-PantheonNowMs) - 240000   # first look a minute after start
        AppUpdateWatch = [pscustomobject]@{ checkedAt = 0; tidied = $false; tidyAt = [long]::MaxValue; tidyTries = 0; dev = $null; devHead = ''; devFetch = $null; job = $null; ready = ''; downloadTries = 0; downloadFailedAt = 0 }   # dev*: Test-PantheonDevChannel; ready: the version that waits to go in
        DeWatch    = [pscustomobject]@{ checkedAt = [long](Get-PantheonNowMs); job = $null; tried = @{}; notBefore = @{}; last = @{}; lastResult = $null }   # (plan 52) Update-PantheonDeWatch
        EventWatch = [pscustomobject]@{ checkedAt = [long](Get-PantheonNowMs) - 30000; job = $null; done = @{}; failed = @{}; runspace = $null; usedAt = [long]0 }   # (data convergence) Update-PantheonEventWatch
        DeDropsCheckedAt = [long](Get-PantheonNowMs)   # first daily check 10 minutes after start (Huginn N-D)
        # R143: the background watch (world state, new game builds, phone alerts) and the tray icon.
        UpdaterClock = [pscustomobject]@{ at = 0L; every = 15000 }   # plan 32: when the game updater last took a step, and how long until the next
        Overlay = $null; Trail = $null; OverlaySeen = @{ id = $null }; GaugeCurve = $null; RainCurve = $null; Joker = $null; BoostLog = $null; HexTaken = $null; PrizeLook = $null; Perf = $null; OverlayFaults = $null; Answers = $null   # s59, plan 46 C6: toasts over the game; the boss and Black Rain chance curves (2026-12-11, 2026-12-12)
        UpdaterPanel = $null                           # plan 32: the window on top while an update is seen through
        Watch      = [pscustomobject]@{ checkedAt = 0L; trayAt = 0L; on = $false; worldAt = 0L; dataTriedAt = 0L; lastRound = 0L; lastFound = 0; lastSentAt = 0L; roundListAt = 0L; foundryAt = 0L; jobHandled = $true; failedSignature = ''; problem = '' }
        Alerts     = $null; AlertsAt = [long]0   # (2026-12-25) the player's own alerts (Update-PantheonAlerts)
        WatchJob   = $null
        Outside    = $null   # (2026-12-26) the questions that may need the internet (Request-PantheonOutside)
        CatalogueJob = $null   # (normalise B) the kept catalogue's first build, for a game version that has none yet
        WorldAskedAt = [long]0   # (2026-12-27) when the page's asks last started a fetch (Get-PantheonWorldStateNow)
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
    $listener = $null
    try {
        $listener = Open-PantheonListener -Port $settings.Port
    } catch {
        # (2026-12-28) An older Pantheon still there (it is on its way out after an update, or was left running): this one takes
        # its place.
        $blocked = $_
        $listener = Get-PantheonListenerInTurn -Settings $settings -Origin $state.Origin
    }
    if (-not $listener) {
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
        Write-Host "Pantheon could not start: port $($settings.Port) is in use or blocked. ($($blocked.Exception.Message))"
        Write-Host 'Restarting the PC usually helps. If it does not, see pantheon-labs-hq.com/help or ask on Discord.'
        # Told in a message, since the console is not to be seen; without one (tests, development) the console waits for a key.
        if (('Pantheon.StartNote' -as [type]) -and [Pantheon.StartNote]::Tell("Pantheon can't start: port $($settings.Port) on this PC is in use or blocked by another program.`n`nRestarting the PC usually helps. If it doesn't, see pantheon-labs-hq.com/help or ask on Discord.")) { return 1 }
        return 3   # Start-Pantheon.cmd keeps its window open for this one, so the reason can be read
    }
    # (the port is ours, so no Pantheon runs; the new one needs longer to start than this one to let go of it)
    if (Invoke-PantheonHandOver -Settings $settings) { $listener.Close(); return 0 }
    # (2026-12-18, the owner: "a full performance, speed, efficiency, and stability pass") A request whose body stops
    # arriving is dropped after 15 s. The helper answers one request at a time, and it read the body until Windows'
    # own limit of two minutes: one such request froze every answer to the page for 121 s (made-up client). A whole
    # inventory (64 MB at most) comes in well within this from the page on the same PC.
    # Tests: PANTHEON_BODY_WAIT_SEC (1 to 120) for a shorter wait.
    $bodyWait = $script:BodyWaitSec; if ([string]$env:PANTHEON_BODY_WAIT_SEC -match '^\d{1,3}$' -and [int]$env:PANTHEON_BODY_WAIT_SEC -ge 1 -and [int]$env:PANTHEON_BODY_WAIT_SEC -le 120) { $bodyWait = [int]$env:PANTHEON_BODY_WAIT_SEC }
    try { $listener.TimeoutManager.EntityBody = [TimeSpan]::FromSeconds($bodyWait) } catch { Write-Host "Request time limit not set: $($_.Exception.Message)" }
    $url = "$($state.Origin)/"
    Write-Host "Pantheon $($script:PantheonVersion) is running at $url"
    Start-PantheonFaults
    Write-PantheonProblemLine -Settings $settings -Step "Pantheon $($script:PantheonVersion) started"; $state.StartNoted = $true
    Write-Host 'Pantheon keeps running with an icon near the clock (Quit Pantheon there stops it). Closing this window also stops it.'
    # (2026-12-19, data convergence step 2) Once: the stores kept for the whole PC move to the chosen account (a copy is
    # kept in <data>\backups\account-stores-<ms>), and EE.log's kept sessions are given their account where it can be told.
    try { $storesMoved = Invoke-PantheonAccountStoreMigration -Settings $settings; if ($storesMoved -and @($storesMoved.moved).Count) { Write-Host ('Kept with your account now: ' + (@($storesMoved.moved) -join ', ')) } } catch { Write-Host "The account's stores were not moved: $($_.Exception.Message)" }
    try { [void](Update-PantheonEeSessionAccounts -Settings $settings) } catch { Write-Host "EE.log sessions not given their account: $($_.Exception.Message)" }
    try {
        if ($settings.DryRun) { return 0 }
        if (-not (Clear-PantheonConnectLeftover -Settings $settings)) { Write-Host 'The browser profile of an earlier sign-in could not be deleted yet; Pantheon tries again at its next start.' }
        # Refresh game data in the background when the game has been updated since the last download.
        $startWorld = $null
        if ($env:PANTHEON_NO_AUTODATA -ne '1') {
            try { $startWorld = Get-PantheonWorldStateNow -State $state } catch { $startWorld = $null; Write-PantheonStepError -State $state -Step 'World state at start' -Err $_ }   # no fault here may keep Pantheon from opening
            if ($startWorld -and $startWorld.ok) {
                $currentData = Get-PantheonCurrentData -Settings $settings
                $startStatus = Get-PantheonDataStatus -State $state
                if ($startStatus.needsUpdate) {
                    Write-Host $(if ($currentData) { 'Game data is older than the game: downloading in the background.' } else { 'First start: downloading the game data in the background.' })
                    [void](Start-PantheonDataJob -State $state -BuildLabel $startWorld.buildLabel)
                }
                elseif ($currentData -and $currentData.build -and -not (Read-PantheonCatalogueCache -DataRoot $settings.DataRoot -Build ([string]$currentData.build))) {
                    [void](Start-PantheonCatalogueJob -State $state -Build ([string]$currentData.build))
                }
            }
        }
        if ($startWorld -and $startWorld.ok) { $state.Watch.worldAt = [long]$startWorld.fetchedAt; $state.Watch.dataTriedAt = Get-PantheonNowMs }
        try { $state.ShowEvent = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, $showEventName) } catch { Write-Host "Open-again signal: $($_.Exception.Message)" }
        # R143: a tray icon (Open, phone alerts, Quit). The console is away already (Start-Pantheon.ps1).
        $startUser = Get-PantheonUserSettings -Settings $settings
        # (2026-12-26) Started again by an update nobody pressed for (Start-PantheonLauncherAgain): nothing takes the focus.
        # Read once and let go, so nothing this Pantheon starts later is quiet too.
        $quietStart = $(if (@('shown', 'hidden') -contains $env:PANTHEON_QUIET_START) { [string]$env:PANTHEON_QUIET_START } else { '' })
        Remove-Item Env:PANTHEON_QUIET_START -ErrorAction SilentlyContinue
        $trayIcon = Get-PantheonIconPath -Settings $settings -Style $startUser.icon
        if ($env:PANTHEON_NO_TRAY -ne '1') {
            try { $state.Tray = Start-PantheonTray -Url $url -IconPath $trayIcon -HideConsole:($env:PANTHEON_TRAY_HIDE -ne '0') -Quiet:([bool]$quietStart) -Name $state.AppName } catch { Write-Host "No tray icon: $($_.Exception.Message)" }
        }
        # Plan 25: Pantheon's own window; the browser where that cannot be had (and it says why in Settings).
        $state.WindowPlan = Get-PantheonWindowPlan -Settings $settings -User $startUser
        if ($state.WindowPlan.mode -eq 'window') {
            try {
                $state.Window = Start-PantheonWindow -Url $url -Origin $state.Origin -DataFolder (Join-Path $settings.DataRoot 'window') -IconPath $trayIcon `
                    -Place (Get-PantheonWindowPlace -Settings $settings) -Zoom ([int]$startUser.textSize) `
                    -KeepRunning ((Get-PantheonCloseAction -User $startUser -HasTray ([bool]$state.Tray)) -eq 'hide') -Name $state.AppName -Quiet $(if ($state.Tray) { $quietStart } elseif ($quietStart) { 'shown' } else { '' })
                if ($state.Tray) { $state.Tray.Box.WindowMode = $true }
                Write-Host 'Pantheon is open in its own window.'
            } catch {
                Write-PantheonStepError -State $state -Step 'Pantheon''s window did not open' -Err $_
                $state.WindowPlan = [ordered]@{ mode = 'browser'; why = [string]$_.Exception.Message }
            }
        } elseif ($state.WindowPlan.why) { Write-Host "Opening in the browser: $($state.WindowPlan.why)" }
        if ($state.WindowPlan.mode -eq 'browser' -and -not $quietStart) { Start-Process $url }   # (a page left open in the browser finds the new Pantheon by itself)
        if ('Pantheon.StartNote' -as [type]) { [Pantheon.StartNote]::Close() }   # Pantheon is there: "Pantheon is starting" goes
        # Session 6: the Desktop and Start menu shortcuts, once (Settings has a button to make them again).
        try { [void](Invoke-PantheonFirstShortcuts -State $state) } catch { Write-Host "Shortcuts: $($_.Exception.Message)" }
        # (2026-12-27) The icon file they show is in the version's own folder, which goes with the next update.
        if ((Test-PantheonInstalledCopy -RepoRoot $settings.RepoRoot) -and (Test-PantheonFirstShortcutsAllowed)) { try { [void](Set-PantheonShortcutIcons -Settings $settings -Style (Get-PantheonUserSettings -Settings $settings).icon) } catch { Write-Host "Shortcut icons: $($_.Exception.Message)" } }
        try { Update-PantheonGameFilesWatch -State $state -Force } catch { Write-Host "Game files: $($_.Exception.Message)" }   # (plan 62) before the first look at either file
        # (2026-12-23, the account import race) An account an earlier run left half imported (inventory, but no meta.json or
        # no list entry) is put right before anything reads the list; nothing is deleted (Repair-PantheonHalfImports).
        try { $rp = Repair-PantheonHalfImports -Settings $state.Settings; foreach ($r in @($rp.repaired)) { Write-Host ("Account " + $r.key.Substring(0, 8) + " put right: " + $r.did) }; if ($rp.problem) { Write-PantheonStepError -State $state -Step 'Accounts at start' -Err $rp.problem } }
        catch { Write-PantheonStepError -State $state -Step 'Accounts at start' -Err $_ }
        # (2026-12-19, the pauses) A request's wait before its route starts (the helper answers one at a time, between its
        # watches) and the whole process stopped by the collection of memory, measured for /api/perf
        # (helper/PantheonClock.cs). Without it (not compiled), the helper runs as before.
        $clock = $false
        try {
            if (-not ('Pantheon.Arrival' -as [type])) {
                $clockSource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonClock.cs'), [System.Text.Encoding]::UTF8)
                # (2026-12-23, bundle memory) The bundles' builder from bytes in the same compile (one compiler run). If
                # the two fail together, the clock alone, as before, and the bundles the old way.
                $bundleSource = $(try { Get-PantheonBundleBuilderSource } catch { $null })
                $loopSource = $(if ('Pantheon.LoopMeter' -as [type]) { '' } else { [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonLoop.cs'), [System.Text.Encoding]::UTF8) })
                if ($bundleSource) {
                    try { Add-Type -TypeDefinition ($clockSource + "`n" + $bundleSource + "`n" + $loopSource) -Language CSharp -ErrorAction Stop }
                    catch {
                        $bothFault = $_.Exception.Message
                        Add-Type -TypeDefinition $clockSource -Language CSharp   # the clock alone; if it fails too, the fault was the clock's
                        Set-PantheonBundleBuilderFault -Message $bothFault
                    }
                } else { Add-Type -TypeDefinition $clockSource -Language CSharp }
            }
            [Pantheon.Pauses]::Start(); $clock = $true
            [AppDomain]::MonitoringIsEnabled = $true   # the memory each step makes (/api/perf); it cannot be turned off again
        } catch { Write-PantheonStepError -State $State -Step 'Pause clock' -Err $_ }
        # The next request is listened for before the live look that follows each request (that look can take seconds),
        # so a request that comes during it is noted when it came, not when the loop got back to listening.
        $pending = $null; $askedFrom = 0
        $queuedFrom = $null; $takenAt = 0   # (2026-12-20) the request queued behind another: where the helper listened again, and after what
        $sincePass = [System.Diagnostics.Stopwatch]::StartNew()   # since the last pass (below)
        $testTicks = 0   # (2026-12-23) the passes counted for PANTHEON_TEST_TICKS (tests only)
        # (2026-12-27, the helper's memory) The loop's own checks at every pass are written out here rather than each in its
        # function: a call makes 10 to 30 KB of throwaway memory whatever it does, and some sixty calls a pass, twice a second,
        # were most of the 5 GB an idle Pantheon made every ten minutes. So a step is called when it is due. Each still has its
        # own check of the time (the functions are called from elsewhere too), never longer than the one here
        # (tools\Test-Loop.ps1 holds the two against each other).
        $meter = Get-PantheonLoopMeter -State $state   # $null where it does not compile: the steps are then not timed
        $calm = $false; $quiet = $false; $quietAt = [long]0; $lookAt = [long]0; $slowAt = [long]0; $before = [long]0
        $trayAsks = [string[]]@('Ended', 'Quit', 'ToggleAlerts')
        $windowAsks = [string[]]@('PlaceChanged', 'ZoomUser', 'PageFaults', 'Closed', 'Ended')
        while ($state.Running) {
            # Wait in short steps so a stop request or a closing runspace ends the loop promptly.
            if (-not $pending) {
                if ($clock) { [Pantheon.Arrival]::Listening() }
                $askedFrom = $(if ($clock) { [Pantheon.Arrival]::Now } else { 0 })
                $pending = $(if ($clock) { $listener.BeginGetContext([Pantheon.Arrival]::Callback, $null) } else { $listener.BeginGetContext($null, $null) })
            }
            # (2026-12-25) While a Portau game is on the wait is cut into 60 ms pieces with only the table's look between them
            # (it says itself when it is due); everything else keeps its pass every 500 ms. An answer worked out beside the loop
            # (State.Outside) is sent as soon as it is ready: Wait-PantheonRequest.
            while ($true) {
                $portau = [bool]($state.Live -and $state.Live.portau -and $state.Live.portau.on)   # (Test-PantheonPortauOn)
                $behind = [bool]($state.Live -and $state.Live['behind'])   # lines of the log are left to read
                $waitFor = $(if ($portau) { 60 } elseif ($behind) { 50 } else { 500 })
                # (2026-12-27) While a Spy vault's Joker is listened for, its chime ends the wait too: the look at the screen
                # comes at once, not at the next pass, and the passes keep their time.
                $ear = $(if ($state.Joker -and -not $portau) { [Pantheon.Chime]::Rang } else { $null })
                if ($ear -and -not $behind) { $waitFor = [math]::Max(20, 500 - [int]$sincePass.ElapsedMilliseconds); if ($state.Joker['soon']) { $waitFor = [math]::Min($waitFor, 100) } }
                if ($(if ($ear -or ($state.Outside -and $state.Outside.Waiting.Count)) { Wait-PantheonRequest -State $state -Pending $pending -Ms $waitFor -Also $ear } else { $pending.AsyncWaitHandle.WaitOne($waitFor) })) { break }
                if (-not $state.Running) { break }
                if ($ear -and -not $behind -and $sincePass.ElapsedMilliseconds -lt 480) { try { Send-PantheonVaultPresses -State $state; Update-PantheonJoker -State $state } catch { Write-PantheonStepError -State $state -Step 'Live: the Joker look' -Err $_ }; continue }
                if ($portau -or ($state.Live -and [long]$state.Live.portauLookAt)) { try { Update-PantheonPortauLook -State $state } catch { Write-PantheonStepError -State $state -Step 'Live: the Portau advice' -Err $_ } }
                if ($portau -and $sincePass.ElapsedMilliseconds -lt 500) { continue }
                $sincePass.Restart()
                # (2026-12-23, the lead) The loop's own check: with PANTHEON_TEST set (never for players), PANTHEON_TEST_TICKS
                # quiet passes, then the failed steps written to PANTHEON_TEST_STEP_ERRORS and the helper stops.
                if ($env:PANTHEON_TEST -and $env:PANTHEON_TEST_TICKS) {
                    $testTicks++
                    if ($testTicks -gt [int]$env:PANTHEON_TEST_TICKS) {
                        if ($env:PANTHEON_TEST_STEP_ERRORS) {
                            $tp = @(); if ($state.Perf) { $tp = @($state.Perf.steps.Keys | Where-Object { $_ -like 'live*' } | Sort-Object | ForEach-Object { $v = $state.Perf.steps[$_]; [ordered]@{ step = $_; n = $v.n; totalMs = $v.total; maxMs = $v.max } }) }
                            [IO.File]::WriteAllText($env:PANTHEON_TEST_STEP_ERRORS, (ConvertTo-Json -Depth 5 -InputObject ([ordered]@{ steps = @(@(if ($state.StepErrors) { $state.StepErrors.Values | Where-Object { -not $_.about -or $_.about['type'] -ne 'Pantheon.Stall' } }) | ForEach-Object { [ordered]@{ step = $_.step; message = $_.message; count = $_.count } }); perf = $tp })))
                        }
                        $state.Running = $false; break
                    }
                }
                $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                if ($now -lt $before - 1000) {   # the PC's clock was set back
                    try { Move-PantheonLoopTimes -State $state -By ($now - $before) } catch { Write-PantheonStepError -State $State -Step 'The clock set back' -Err $_ }
                    $quietAt = [long]0; $lookAt = [long]0; $slowAt = [long]0
                }
                $before = $now
                $sw = [System.Diagnostics.Stopwatch]::StartNew()   # (2026-12-15) each step timed: /api/perf
                if ($meter) { $meter.Step('between the passes', $sw) }   # (2026-12-25) what other threads made while the loop waited: it was counted as the next step's
                # (2026-12-26) Whether nothing is played (Test-PantheonCalm, asked when its answer can be another one), and
                # (2026-12-27) whether the two files rest too (Test-PantheonQuiet, every 2 s): then the looks at them are made
                # every 10 s, else every 2, and at every pass while something is played.
                $length = $(if ($state.Live) { [long]$state.Live.fileLength } else { [long]0 })
                if (-not $state.Calm -or $state.Calm.length -ne $length -or (($now - $state.Calm.since) -ge 300000 -and ($now - $state.Calm.gameAt) -ge 15000)) { $calm = Test-PantheonCalm -State $state } else { $calm = $state.Calm.on }
                if (-not $calm) { $quiet = $false; $quietAt = [long]0 }
                elseif (($now - $quietAt) -ge 1900) { $quietAt = $now; $quiet = Test-PantheonQuiet -State $state -NowMs $now }
                $look = -not $calm -or $behind -or ($now - $lookAt) -ge $(if ($quiet) { 9900 } else { 1900 })
                if ($look) { $lookAt = $now }
                $slow = ($now - $slowAt) -ge 1900   # every 2 s: what is cheap and can wait that long
                if ($slow) { $slowAt = $now }

                if (($now - $state.DoneJobsAt) -ge $script:DoneJobsEveryMs) { try { [void](Clear-PantheonDoneJobs -State $state) } catch { Write-PantheonStepError -State $State -Step 'Done jobs let go' -Err $_ } }   # (before the collections: they free it)
                if (-not $state.GcStartAsked) { try { [void](Update-PantheonGcAfterStart -State $state) } catch { Write-PantheonStepError -State $State -Step 'Collection after the start' -Err $_ } }
                if (($now - $state.GcClimbAt) -ge 60000) { try { [void](Update-PantheonGcAfterClimb -State $state) } catch { Write-PantheonStepError -State $State -Step 'Collection after a climb' -Err $_ } }
                if ([long]$state.GcDueAt -gt 0) { try { [void](Invoke-PantheonGcAfterImport -State $state) } catch { Write-PantheonStepError -State $State -Step 'Collection after an import' -Err $_ } }
                if ($meter) { $meter.Step('memory looked after', $sw) }
                if (-not $state.MissionRowsReady) {
                    try { $state.MissionRowsReady = [bool](Update-PantheonMissionRowsAhead -Settings $state.Settings) } catch { $state.MissionRowsReady = $true; Write-PantheonStepError -State $State -Step 'The missions made ready' -Err $_ }
                    if ($meter) { $meter.Step('missions made ready', $sw) }
                }
                if ($slow -and -not $script:CodeAheadAsked) {
                    try { [void](Start-PantheonCodeAhead -State $state) } catch { Write-PantheonStepError -State $State -Step 'The code for missions' -Err $_ }
                    if ($meter) { $meter.Step('code for missions', $sw) }
                }
                if ($slow -or ($now - $state.GameFiles.checkedAt) -ge 60000) { try { Update-PantheonGameFilesWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Game files' -Err $_ } }
                if ($meter) { $meter.Step('game files', $sw) }
                if ($look -and ($now - $state.AlecaWatch.checkedAt) -ge 2000 -or $state.AlecaWatch.checkedAt -eq 0) { try { Update-PantheonAlecaWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'AlecaFrame watch' -Err $_ } }
                if ($meter) { $meter.Step('AlecaFrame watch', $sw) }
                if (($now - $state.DeWatch.checkedAt) -ge 60000) { try { Update-PantheonDeWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'DE check' -Err $_ } }
                if ($meter) { $meter.Step('DE check', $sw) }   # (2026-12-27) apart from the event log: one of the two stood still for 4 s twice
                if (($now - $state.EventWatch.checkedAt) -ge 60000) { try { Update-PantheonEventWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Event log' -Err $_ } }
                if ($meter) { $meter.Step('event log', $sw) }
                if ($look -and ($now - $state.EeWatch.checkedAt) -ge 2000 -or $state.EeWatch.checkedAt -eq 0) { try { Update-PantheonEeLogWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'EE.log watch' -Err $_ } }
                if ($meter) { $meter.Step('EE.log watch', $sw) }
                if ($look) { try { Update-PantheonLiveWatch -State $state } catch { Write-PantheonStepError -State $state -Step 'Live companion' -Err $_ } }
                if ($meter) { $meter.Step('live (the whole look)', $sw, 100000) }
                if ($state.RivenCheck) { try { Update-PantheonRivenScreen -State $state } catch { Write-PantheonStepError -State $State -Step 'Riven check' -Err $_ } }
                if ($meter) { $meter.Step('Riven check', $sw) }
                if (($now - $state.NewsWatch.checkedAt) -ge 30000) { try { Update-PantheonNewsWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'News watch' -Err $_ } }
                if ($slow) { try { [void](Close-PantheonCutoutIfIdle) } catch { Write-PantheonStepError -State $State -Step 'Picture cut-out' -Err $_ } }   # (looks step 5) the model freed 20 seconds after the last picture
                if ($meter) { $meter.Step('news watch', $sw) }
                if (($now - $state.DeDropsCheckedAt) -ge 600000) { try { Update-PantheonDeDropsWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Drop tables watch' -Err $_ } }
                if (($now - $state.VideosWatchAt) -ge 300000) { try { Update-PantheonVideosWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Videos watch' -Err $_ } }
                if (($slow -and $state.TilesJob) -or ($now - $state.TilesWatchAt) -ge 300000) { try { Update-PantheonTilesWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Tiles watch' -Err $_ } }
                if (($now - $state.TileShareAt) -ge 600000) { try { Update-PantheonTileShareWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Tile sharing' -Err $_ } }
                if (($slow -and $state.TileSyncJob) -or ($now - $state.TileSyncAt) -ge 600000) { try { Update-PantheonTileSyncWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Common tiles' -Err $_ } }
                if ($slow) { try { Update-PantheonProblemWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Problem watch' -Err $_ } }
                if (($now - $state.ErrorShareAt) -ge 600000) { try { Update-PantheonErrorReportWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Error reports' -Err $_ } }
                if ($meter) { $meter.Step('drop tables watch', $sw) }
                if ($state.WorldJob -or $state.WorldJobsLeft.Count -or ($now - $state.Watch.checkedAt) -ge $script:WatchEveryMs) { try { Update-PantheonBackgroundWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Background watch' -Err $_ } }
                if ($meter) { $meter.Step('background watch', $sw) }
                if (($now - $state.AlertsAt) -ge $(if ($state.Alerts -and $state.Alerts.job) { 1000 } else { 30000 }) -and $env:PANTHEON_WATCH -ne 'off') { try { [void](Update-PantheonAlerts -State $state) } catch { Write-PantheonStepError -State $State -Step 'Alerts' -Err $_ } }
                if ($meter) { $meter.Step('alerts', $sw) }
                if ($state.UpdaterPanel -or ($now - $state.UpdaterClock.at) -ge $state.UpdaterClock.every) { try { Update-PantheonUpdaterWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Game updater' -Err $_ } }
                if ($meter) { $meter.Step('game updater', $sw) }
                if (($now - $state.AppUpdateWatch.checkedAt) -ge 60000) { try { Update-PantheonAppUpdateWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Pantheon updates' -Err $_ } }
                if ($meter) { $meter.Step('Pantheon updates', $sw) }
                if ($state.Tray -and (-not $meter -or ($now - $state.Watch.trayAt) -ge 5000 -or [Pantheon.LoopLook]::Asked($state.Tray.Box, $trayAsks))) { try { Update-PantheonTrayState -State $state } catch { Write-PantheonStepError -State $State -Step 'Tray' -Err $_ } }
                if ($meter) { $meter.Step('tray', $sw) }
                if (-not $meter -or $slow -or ($state.Tray -and $state.Tray.Box.OpenWindow) -or ($state.Window -and [Pantheon.LoopLook]::Asked($state.Window.Box, $windowAsks))) { try { Update-PantheonWindowState -State $state } catch { Write-PantheonStepError -State $State -Step 'Window' -Err $_ } }
                elseif ($state.ShowEvent -and $state.ShowEvent.WaitOne(0)) { try { [void](Open-PantheonPage -State $state) } catch { Write-PantheonStepError -State $State -Step 'Window' -Err $_ } }   # (started again: the one asked for comes to the front)
                if ($slow -or $state.SiteBrowser) { try { Update-PantheonSiteBrowserState -State $state } catch { Write-PantheonStepError -State $State -Step 'Site browser' -Err $_ } }
                if ($meter) { $meter.Step('window', $sw) }
                if ($slow) { try { [void](Write-PantheonDevMemoryLine -State $state) } catch { Write-PantheonStepError -State $State -Step 'Memory line' -Err $_ } }   # (2026-12-23) development builds only: dev-logwatch\memory.jsonl
                if ($meter) { $meter.Step('memory line', $sw) }
                # The steps above that held the loop for a second or more (Add-PantheonStall; Add-PantheonPerf tells its own).
                while ($meter -and $meter.Stalls.Count) { $stall = $meter.Stalls.Dequeue(); try { Add-PantheonStall -State $state -Step $stall.Step -Ms $stall.Ms -Full $stall.Full -At $stall.At } catch { Write-PantheonStepError -State $State -Step 'A stall noted' -Err $_ } }
            }
            if (-not $pending.IsCompleted) { break }
            # Busy periods must not starve the watches (each limits itself to one check per 2 s).
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            if (-not $quiet) {
                try { Update-PantheonAlecaWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'AlecaFrame watch' -Err $_ }
                try { Update-PantheonEeLogWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'EE.log watch' -Err $_ }
            }
            try { Update-PantheonWindowState -State $state } catch { Write-PantheonStepError -State $State -Step 'Window' -Err $_ }   # a closed window or an "open" ask must not wait for a quiet moment
            Add-PantheonPerf -State $state -Name 'watches before a request' -Watch $sw
            $context = $listener.EndGetContext($pending); $pending = $null
            $state.LastRequestAt = Get-PantheonNowMs   # (2026-12-23) a collection at the start waits for 3 s without one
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
            $askedHow = [string]$context.Request.HttpMethod
            if ($askedHow -ne 'GET') { $quiet = $false; if ($state.Calm) { $state.Calm['busyAt'] = Get-PantheonNowMs }; $state.UpdaterClock.every = 15000 }   # (2026-12-27) something may be changed: the looks at every chance again
            $sw.Restart()
            try {
                Invoke-PantheonRequest -Context $context -State $state
            } catch {
                # (2026-12-23) An account file held by another program (the chosen account not known for a moment, an
                # account's meta.json or the list held): 503 in plain words, tried again by the page, never a 500.
                $trouble = $(try { Set-PantheonSaveTrouble -Err $_ -Settings $settings } catch { $null })
                if ($trouble) {
                    # (2026-12-27) the disk is full, or nothing can be written: said as it is, never "Internal error"
                    try { Send-PantheonJson -Response $context.Response -Status 503 -Data @{ error = $trouble.text; saveTrouble = $trouble.kind } } catch { Write-Verbose 'the page is gone' }
                } elseif ([string]$_.Exception.Message -like 'PantheonFileHeld: *') {
                    # (after 0.1.92, safe files) one of the player's own files held by another program: its own sentence
                    try { Send-PantheonJson -Response $context.Response -Status 503 -Data @{ error = ([string]$_.Exception.Message).Substring(18); busy = $true } } catch { }
                } elseif (Test-PantheonAccountBusyError $_) {
                    $busyWhy = $(if ($_.Exception.Message -like '*chosen account is not known*') { 'Pantheon cannot tell which account is chosen just now: its settings file is open in another program. Try again in a moment.' } else { 'Pantheon''s account files are open in another program just now. Try again in a moment.' })
                    try { Send-PantheonJson -Response $context.Response -Status 503 -Data @{ error = $busyWhy; busy = $true } } catch { }
                } else {
                    try { Send-PantheonJson -Response $context.Response -Status 500 -Data @{ error = 'Internal error' } } catch { }
                }
                Write-Host "Request failed: $($_.Exception.Message)"
                if (-not (Test-PantheonPageGone -Err $_)) { Write-PantheonStepError -State $state -Step "Request $askedPath" -Err $_ -Quiet }
            }
            Complete-PantheonOutside -State $state   # (a page asking without a pause must not hold them back)
            # (a slow one notes how long it had waited first; a long wait is noted by itself, above)
            Add-PantheonPerf -State $state -Name $(if ($askedPath.StartsWith('/api/')) { "request $askedPath" } else { 'request (a file)' }) -Watch $sw -Extra @{ waitMs = $waitMs; method = $askedHow }
            if ($clock -and $state.Running) {
                [Pantheon.Arrival]::Listening()
                $askedFrom = [Pantheon.Arrival]::Now
                $queuedFrom = @{ at = $askedFrom; behind = $askedPath; upToMs = [int][Pantheon.Arrival]::Ms($takenAt, $askedFrom) }   # (the queued requests, above)
                $pending = $listener.BeginGetContext([Pantheon.Arrival]::Callback, $null)
            }
            # (2026-12-15, the owner: "more resilient to freezing") The live companion too (it limits itself to one look
            # per 450 ms): a page asking once a second (Heimdall's own does) left it one look a second instead of two.
            if (-not $quiet) {
                try { Update-PantheonLiveWatch -State $state } catch { Write-PantheonStepError -State $State -Step 'Live companion' -Err $_ }
                if ($meter) { $meter.Step('live (the whole look)', $sw, 100000) }
            }
            if ($state.RivenCheck) { try { Update-PantheonRivenScreen -State $state } catch { Write-PantheonStepError -State $State -Step 'Riven check' -Err $_ } }
            if ($meter) { $meter.Step('Riven check', $sw) }
        }
        return 0
    } finally {
        $listener.Close()
        if ($state.StartNoted) { Write-PantheonProblemsAtStop -State $state }   # (not for a second start that only opened the running one)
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
    if ($state.TileShareJob) { try { [void]$state.TileShareJob.Shell.BeginStop($null, $null) } catch { } }
    if ($state.TileSendJob) { try { [void]$state.TileSendJob.Shell.BeginStop($null, $null) } catch { } }
    if ($state.TileSyncJob) { $state.TileSyncJob.Box.stop = $true; try { [void]$state.TileSyncJob.Shell.BeginStop($null, $null) } catch { } }
    if ($state.AppUpdateWatch.job) { try { [void]$state.AppUpdateWatch.job.Shell.BeginStop($null, $null) } catch { } }
    if ($state.ErrorShareJob) { try { [void]$state.ErrorShareJob.Shell.BeginStop($null, $null) } catch { } }
    try { Stop-PantheonOracleFetch } catch { }
    if ($state.Outside) { try { Stop-PantheonOutsideReads -Reads $state.Outside } catch { Write-Host "Outside reads: not ended ($($_.Exception.Message))." } }
    if ($state.TilesJob) { try { $state.TilesJob.Box.stop = $true; if (-not $state.TilesJob.Handle.IsCompleted) { [void]$state.TilesJob.Shell.BeginStop($null, $null) } else { $state.TilesJob.Shell.Dispose() } } catch { } }   # (review 0.1.92 #13; a stop never waits for a level's cut: the run ends between levels)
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
    if ($state.VendorReader) { try { Stop-PantheonVendorReader -Reader $state.VendorReader } catch { } }
    if ($state.VaultMarks) { try { Stop-PantheonVaultMarks -Marks $state.VaultMarks.Run -WaitMs 1500; [void](Complete-PantheonVaultMarks -Marks $state.VaultMarks.Run) } catch { } }
    if ($state.PSObject.Properties['Dialogue'] -and $state.Dialogue.d) { try { Stop-PantheonDialogue -D $state.Dialogue.d -Write ${function:Write-PantheonDialogueFile} } catch { } }
    if ($state.RivenCheck) { try { Stop-PantheonRivenCheck -Check $state.RivenCheck -Why 'end' -WaitMs 2000; [void](Complete-PantheonRivenCheck -Check $state.RivenCheck) } catch { } }
    if ($state.Overlay) { try { Stop-PantheonOverlay -Overlay $state.Overlay } catch { } }
    if ($script:MadeAhead) {   # (started ahead and never used)
        if ($script:MadeAhead['overlay']) { try { Stop-PantheonOverlay -Overlay $script:MadeAhead.overlay } catch { } }
        if ($script:MadeAhead['trailReader']) { try { Stop-PantheonTrailReader -Reader $script:MadeAhead.trailReader } catch { } }
    }
    }
}

Export-ModuleMember -Function ConvertTo-PantheonJobText, Enable-PantheonJobMeter, Start-PantheonDevHeapCount, Update-PantheonDevHeapCount, Write-PantheonDevMemoryLine, Get-PantheonDevMemoryLine, Request-PantheonGcAfterEeRead, Update-PantheonGcAfterStart, Update-PantheonGcAfterClimb, Test-PantheonCalm, Get-PantheonGcWhyText, Start-PantheonAccountJob, Test-PantheonGameLoading, Test-PantheonWaitForLoading, Test-PantheonLedgerJobRunning, Start-PantheonLedgerJob, Stop-PantheonEeReaderAtStop, Set-PantheonGcDue, Invoke-PantheonGcAfterImport, Test-PantheonEeKindsJobRunning, Start-PantheonEeKindsJob, Update-PantheonEeKindsWatch, Request-PantheonEeKindsCount, Clear-PantheonDoneJobs, Clear-PantheonEeIdleMemory, Get-PantheonEeIdleMs, Update-PantheonRelicScreen, Save-PantheonDuviriSeen, Start-PantheonEeJob, Test-PantheonEeJobHung, Get-PantheonEeReadMaxMs, Get-PantheonEeReader, Get-PantheonModuleFilesStamp, Get-PantheonDuviriSeen, Start-PantheonHelper, Get-PantheonSettings, Update-PantheonWorldState, Get-PantheonWorldStateWait, Get-PantheonEeLogReadEvery, Get-PantheonEeLogReadMoment, Test-PantheonEeLogReadNow, Get-PantheonEeLogReadPlan, Set-PantheonEeLogReadStarted, Update-PantheonBackgroundWatch, Invoke-PantheonWatchRound, Update-PantheonTrayState, Update-PantheonWindowState, Open-PantheonPage, Get-PantheonWindowStatus, Get-PantheonUserSettings, Get-PantheonUserSettingsStats, Copy-PantheonSettingsValue, Save-PantheonUserSettings, Invoke-PantheonFirstShortcuts, Test-PantheonFirstShortcutsAllowed, Test-PantheonAlreadyRunning
