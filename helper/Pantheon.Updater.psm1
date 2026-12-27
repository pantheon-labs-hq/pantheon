# Pantheon: seeing a Warframe update through (plan 32, session s54). Opt-in: the setting gameUpdater is off until the
# player turns it on.
#
# What it does, one small step each time the helper's loop calls Update-PantheonGameUpdater:
#   1. sees that the game's servers run a newer build than the one installed here,
#   2. tells the player, 3. starts the Warframe launcher (never while the game runs),
#   4. sees in the launcher's log that the update is done and tells the player,
#   5. if the launcher then asks whether to optimize the download cache, presses its Yes,
#   6. sees that optimizing is done and tells the player, 7. closes the launcher.
#
# Reads:  %LOCALAPPDATA%\Warframe\EE.log, Preprocess.log (line "Build Label: ..." only), Launcher.log (lines
#         "Finished <step>", "Process returned", "Total time" only: the launcher also writes the player's public
#         address and town there, which are never read into anything), Defrag.log (its progress lines only).
#         PANTHEON_WARFRAME_LOGS points these at another folder (tests).
# Starts: the launcher, through Steam when the game is a Steam copy (steam://rungameid/230410; started on its own it
#         asks for administrator rights), else the launcher's own exe named in
#         HKCU\Software\Digital Extremes\Warframe\Launcher\LauncherExe.
# Presses: one button of one launcher dialog (a Windows dialog box of the launcher's own process whose words speak of
#         optimizing), with a button message, never the mouse. Closes the launcher's window with a close message.
# Sends nothing anywhere. Writes: updater.json in the data folder (what it did last, for the Settings page).
# With PANTHEON_UPDATER=off, PANTHEON_WATCH=off or the setting off it does nothing at all (every test runs so).

$ErrorActionPreference = 'Stop'
$script:UpdUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:UpdSteamUrl = 'steam://rungameid/230410'
$script:UpdEveryMs = 15000          # how often the loop's call does anything
$script:UpdUpdateMaxMs = 6 * 3600000   # an update that takes longer than this is given up on
$script:UpdOptimizeMaxMs = 6 * 3600000
$script:UpdRetryMs = 6 * 3600000    # a build that failed is not tried again sooner than this
$script:UpdStartGraceMs = 120000    # how long the launcher may take to appear and begin its log
$script:UpdInUseMs = 300000         # the PC counts as in use when it was touched within this long
$script:UpdAskMs = 30000            # in use: how long Pantheon asks before it starts the launcher
$script:UpdLaterMs = 600000         # after "Not now": the PC must be untouched this long before the launcher is started
# (s58) Inside a window an update is expected in (the PC held awake for it), a failed try is made again sooner.
$script:UpdWindowRetryMs = 20 * 60000   # in a window: the wait before a build is tried again
$script:UpdWindowTries = 3              # in a window: how many tries of one build before the 6-hour wait
$script:UpdStallMs = 30 * 60000         # an update with no sign of work this long is stuck: closed and tried again
$script:UpdBlindAfterMs = 3600000       # in a window: the servers' build unread this long, the launcher is started anyway
$script:UpdBlindEveryMs = 3600000       # ... at most once an hour
$script:UpdBlindTries = 3               # ... and at most this often in one window

function Get-PantheonWarframeLogDir {
    # (2026-12-18, plan 62) The test switch, then the folder of the EE.log in use (found or chosen: the game writes
    # Preprocess.log and Launcher.log beside it), then the usual place.
    if ($env:PANTHEON_WARFRAME_LOGS) { return $env:PANTHEON_WARFRAME_LOGS }
    $inUse = [string][AppDomain]::CurrentDomain.GetData('Pantheon.GameFile.eelog')
    if ($inUse) { return (Split-Path -Parent $inUse) }
    return (Join-Path $env:LOCALAPPDATA 'Warframe')
}

function Read-PantheonLogLines {
    # The lines of a log another program may be writing, or an empty list. Never throws.
    param([string]$Path, [int]$MaxBytes = 4194304)
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return @() }
        $fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
        try {
            $len = $fs.Length
            if ($len -gt $MaxBytes) { [void]$fs.Seek($len - $MaxBytes, 'Begin') }
            $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
            return @($sr.ReadToEnd() -split "`r?`n")
        } finally { $fs.Dispose() }
    } catch { return @() }
}

function ConvertTo-PantheonBuildStamp {
    # "2026.10.28.09.54/abc" or "2026.10.28.09.54 Retail Windows x64" -> "2026.10.28.09.54" ('' when it is not one).
    param([string]$Label)
    $m = [regex]::Match([string]$Label, '^\s*(\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2})')
    if ($m.Success) { return $m.Groups[1].Value }
    return ''
}

function Read-PantheonLogHead {
    # (s59) The first lines of a log another program may be writing (its first $MaxBytes), or an empty list. Never throws.
    param([string]$Path, [int]$MaxBytes = 65536)
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return @() }
        $fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
        try {
            $buf = New-Object byte[] ([int][math]::Min([long]$MaxBytes, $fs.Length))
            $n = $fs.Read($buf, 0, $buf.Length)
            return @([System.Text.Encoding]::UTF8.GetString($buf, 0, $n) -split "`r?`n")
        } finally { $fs.Dispose() }
    } catch { return @() }
}

# (2026-12-25, memory) What was read out of a log, kept until the file changes. The loop asks every 15 seconds; with nothing
# going on it read up to 4 MB of the launcher's log each time, only to find the same. One entry per reader, for the
# last file asked about, and only what was found: never the log's text.
$script:UpdLogKept = @{}

function Get-PantheonLogStamp {
    # A log's path, length and time of writing, or '' when it cannot be told (it is read then). The length comes from
    # the open file: Windows' folder listing can be behind while another program holds the file open.
    param([string]$Path)
    try {
        $fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
        try { $len = $fs.Length } finally { $fs.Dispose() }
        return ('{0}|{1}|{2}' -f $Path, $len, [System.IO.File]::GetLastWriteTimeUtc($Path).Ticks)
    } catch { return '' }
}

function Get-PantheonInstalledBuild {
    # The build of the game installed here: the newest "Build Label" among the first lines of EE.log (written when
    # the game runs) and Preprocess.log (written when the launcher updates). '' when neither says.
    param([string]$LogDir = (Get-PantheonWarframeLogDir))
    # (s59) The file's own first lines: the label is written at the start. Reading the last 1 MB, as before, found
    # nothing once a log passed 1 MB (Preprocess.log after the Tau update, 2026-12-09: 8.8 MB, so the build installed
    # read as unknown right after the update was seen through; EE.log passes it in most play sessions).
    $best = ''
    foreach ($name in 'EE.log', 'Preprocess.log') {
        $path = Join-Path $LogDir $name
        $stamp = Get-PantheonLogStamp -Path $path
        $kept = $script:UpdLogKept[$name]
        if ($stamp -and $kept -and $kept.stamp -ceq $stamp) { $build = $kept.value }
        else {
            $build = ''
            foreach ($line in (@(Read-PantheonLogHead -Path $path) | Select-Object -First 40)) {
                $m = [regex]::Match([string]$line, 'Build Label:\s*(\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2})')
                if ($m.Success) { $build = $m.Groups[1].Value; break }
            }
            $script:UpdLogKept[$name] = @{ stamp = $stamp; value = $build }
        }
        if ([string]::CompareOrdinal($build, $best) -gt 0) { $best = $build }
    }
    return $best
}

function Get-PantheonLauncherProgress {
    # What the launcher's log says of its run, from its step lines only:
    # { exists, writtenAt (ms), steps (names, in order), updateDone (Finished Preprocess), updateFailed (the update
    #   tool returned something other than 0), finished (Total time is written: everything is done) }.
    param([string]$LogDir = (Get-PantheonWarframeLogDir))
    $path = Join-Path $LogDir 'Launcher.log'
    # (s59) Only the launcher's latest try counts. When DE's content servers cannot send every file (the Tau update,
    # 2026-12-09: thousands of "Fetch of ... failed!" lines, then "Process returned 0", "Finished Preprocess" and
    # "Total time" all the same), the launcher shows "Update failed!", waits ("Finished RetryPrompt") and starts its
    # whole run again from ClientIP in the same log. Such a try is not done: fetchFailed counts its failed files and
    # retrying says the launcher is going round again by itself, so it must be left open.
    $out = [ordered]@{ exists = $false; writtenAt = 0L; steps = @(); updateDone = $false; updateFailed = $false; finished = $false; fetchFailed = 0; retrying = $false; tries = 0 }
    if (-not (Test-Path -LiteralPath $path)) { return [pscustomobject]$out }
    $out.exists = $true
    try { $out.writtenAt = [long]([System.IO.File]::GetLastWriteTimeUtc($path) - [datetime]'1970-01-01').TotalMilliseconds } catch { }
    $stamp = Get-PantheonLogStamp -Path $path
    $kept = $script:UpdLogKept['launcher']
    if ($stamp -and $kept -and $kept.stamp -ceq $stamp) { return $kept.value.PSObject.Copy() }
    $steps = New-Object System.Collections.ArrayList
    $failedBefore = 0
    foreach ($line in (Read-PantheonLogLines -Path $path)) {
        $s = [string]$line
        if ($s.Contains('Fetch of ') -and $s.EndsWith('failed!')) { $out.fetchFailed++; continue }
        if ($s.Length -gt 80) { continue }   # a step line is short; nothing else is looked at
        $m = [regex]::Match($s, '^Finished ([A-Za-z0-9_]{1,40}) \(')
        if ($m.Success) {
            $name = $m.Groups[1].Value
            if ($name -eq 'RetryPrompt') { $out.retrying = $true }
            if ($name -eq 'ClientIP') {
                # A new try: what the one before said no longer counts.
                if ($steps.Count) { $out.tries++ }
                $failedBefore = $out.fetchFailed
                $steps.Clear(); $out.updateFailed = $false; $out.finished = $false; $out.fetchFailed = 0; $out.retrying = $false
            }
            [void]$steps.Add($name); continue
        }
        $r = [regex]::Match($s, '^Process returned (-?\d+)\s*$')
        if ($r.Success -and $r.Groups[1].Value -ne '0') { $out.updateFailed = $true; continue }
        if ($s -match '^Total time: ') { $out.finished = $true }
    }
    $out.steps = $steps.ToArray()
    # A try that lost files is not done; the launcher says "Update failed!" and starts again by itself.
    if ($out.fetchFailed -gt 0 -and ($out.steps -contains 'Preprocess')) { $out.retrying = $true }
    $out.updateDone = (($out.steps -contains 'Preprocess') -and $out.fetchFailed -eq 0 -and -not $out.retrying)
    $out.tries++
    $script:UpdLogKept['launcher'] = @{ stamp = $stamp; value = [pscustomobject]$out }
    return ([pscustomobject]$out).PSObject.Copy()
}

function Get-PantheonDefragProgress {
    # The optimize tool's own log: { exists, writtenAt, done, total, percent, finished }.
    param([string]$LogDir = (Get-PantheonWarframeLogDir))
    $path = Join-Path $LogDir 'Defrag.log'
    $out = [ordered]@{ exists = $false; writtenAt = 0L; done = 0L; total = 0L; percent = 0; finished = $false }
    if (-not (Test-Path -LiteralPath $path)) { return [pscustomobject]$out }
    $out.exists = $true
    try { $out.writtenAt = [long]([System.IO.File]::GetLastWriteTimeUtc($path) - [datetime]'1970-01-01').TotalMilliseconds } catch { }
    $stamp = Get-PantheonLogStamp -Path $path
    $kept = $script:UpdLogKept['defrag']
    if ($stamp -and $kept -and $kept.stamp -ceq $stamp) { return $kept.value.PSObject.Copy() }
    foreach ($line in (Read-PantheonLogLines -Path $path -MaxBytes 262144)) {
        $m = [regex]::Match([string]$line, 'Defragged (\d{1,18})/(\d{1,18})\s*$')
        if ($m.Success) { $out.done = [long]$m.Groups[1].Value; $out.total = [long]$m.Groups[2].Value; continue }
        if ([string]$line -match 'Main Shutdown Complete\.\s*$') { $out.finished = $true }
    }
    if ($out.total -gt 0) { $out.percent = [int][math]::Floor(100.0 * $out.done / $out.total) }
    $script:UpdLogKept['defrag'] = @{ stamp = $stamp; value = [pscustomobject]$out }
    return ([pscustomobject]$out).PSObject.Copy()
}

function Select-PantheonOptimizeButton {
    # Which button of a launcher dialog to press, or $null to leave it alone.
    # $Dialog: { title, texts (every line of words in it), buttons (their names) }. Pressed only when the dialog's
    # words speak of optimizing (or defragmenting) the cache and it is not the launcher's Settings box (which has an
    # Optimize button of its own that the player presses, not Pantheon). The button is its Yes, OK or Optimize.
    param($Dialog)
    if ($null -eq $Dialog) { return $null }
    $title = [string]$Dialog.title
    if ($title -match '^\s*Settings\s*$') { return $null }
    $words = (@($title) + @($Dialog.texts) | ForEach-Object { [string]$_ }) -join ' '
    if ($words -notmatch '(?i)optimi[sz]|defrag') { return $null }
    foreach ($want in '^&?Yes$', '^&?Optimi[sz]e( Now)?$', '^&?OK$') {
        foreach ($b in @($Dialog.buttons)) { if (([string]$b) -match "(?i)$want") { return [string]$b } }
    }
    return $null
}

function Get-PantheonUpdaterStep {
    # The whole decision, with no side effect: what to do next.
    # $Now ms; $Record: what was done so far ({ phase, build, startedAt, phaseAt, triedBuild, triedAt });
    # $Facts: { on, worldBuild, installedBuild, gameRunning, launcherRunning, log (Get-PantheonLauncherProgress),
    #           defrag (Get-PantheonDefragProgress), prompt (the button to press, or '') }.
    #           lastInputAt (when the player last touched the PC; 0: not known), answer ('' | 'go' | 'later': what
    #           was pressed in the window on top while asking) }.
    # Returns { phase, action ('' | 'start' | 'press' | 'close'), notice ('' or words for the player), build, why,
    #           later (the player said "Not now" to this build) }.
    # Phases: idle -> (asking ->) updating -> updated -> optimizing -> closing -> idle. 'updated' is the short wait,
    # after the update, for the launcher to ask about optimizing or to finish. 'asking': the PC is in use, so the
    # launcher is not started under the player's hands: for 30 seconds the window on top offers Go ahead and Not now,
    # and then the launcher is started. After "Not now" it is started once the PC has been left alone for a while.
    param([long]$Now, $Record, $Facts)
    $phase = [string]$Record.phase; if (-not $phase) { $phase = 'idle' }
    $step = [ordered]@{ phase = $phase; action = ''; notice = ''; build = [string]$Record.build; why = ''; later = $false }
    $idleFor = $(if ([long]$Facts.lastInputAt -gt 0) { $Now - [long]$Facts.lastInputAt } else { [long]::MaxValue })
    if (-not $Facts.on) { if ($phase -ne 'idle') { $step.phase = 'idle'; $step.why = 'Switched off' }; return [pscustomobject]$step }
    $world = ConvertTo-PantheonBuildStamp $Facts.worldBuild
    $have = ConvertTo-PantheonBuildStamp $Facts.installedBuild
    $since = [long]$Record.phaseAt
    $logFresh = ($Facts.log -and $Facts.log.exists -and [long]$Facts.log.writtenAt -ge ([long]$Record.startedAt - 5000))
    switch ($phase) {
        'idle' {
            # (s58) In a window an update is expected in (the PC held awake for it, Record.awakeFor), a failed try is
            # made again after 20 minutes, three times; and when the build DE's servers run has not been read for an
            # hour, the launcher is started anyway ('blind': it checks for an update itself), at most once an hour and
            # three times a window. Facts.worldAgeMs: how long ago the servers' build was last read (-1: never).
            $window = [long]$Record.awakeFor
            # Unread for an hour of the window itself: a copy left old by the PC's sleep does not count before the
            # first reads after the wake have had their hour.
            $worldAge = $(if ($null -ne $Facts.worldAgeMs -and [long]$Facts.worldAgeMs -ge 0) { [long]$Facts.worldAgeMs } else { [long]::MaxValue })
            if ($window -gt 0) { $worldAge = [math]::Min($worldAge, $Now - $window) } else { $worldAge = 0L }
            $newer = ($world -and $have -and [string]::CompareOrdinal($world, $have) -gt 0)
            $blind = ($window -gt 0 -and $have -and -not $newer -and $worldAge -ge $script:UpdBlindAfterMs)
            if (-not $have) { $step.why = 'The build is not known yet'; break }
            if (-not $blind) {
                if (-not $world) { $step.why = 'The build is not known yet'; break }
                if (-not $newer) { $step.why = 'Up to date'; break }
            }
            $target = $(if ($blind) { 'blind' } else { $world })
            if ([string]$Record.stoppedBuild -eq $target) { $step.why = 'You stopped this update: it is left to you. Switch this off and on again to have Pantheon try it.'; break }
            if ($Facts.gameRunning) { $step.why = 'Warframe is running: waiting until it is closed'; break }
            if ($Facts.launcherRunning) { $step.why = 'The launcher is already open: left to you'; break }
            if ($blind) {
                $sameWindow = ([long]$Record.blindFor -eq $window)
                if ($sameWindow -and [int]$Record.blindTries -ge $script:UpdBlindTries) { $step.why = "DE's servers cannot be read, and the launcher has been started three times in this window: waiting"; break }
                if ($sameWindow -and ($Now - [long]$Record.blindAt) -lt $script:UpdBlindEveryMs) { $step.why = "DE's servers cannot be read: the launcher is started again an hour after the last time"; break }
            } elseif ([string]$Record.triedBuild -eq $world) {
                $n = [math]::Max(1, [int]$Record.tries)
                $soon = ($window -gt 0 -and $n -lt $script:UpdWindowTries)
                if (($Now - [long]$Record.triedAt) -lt $(if ($soon) { $script:UpdWindowRetryMs } else { $script:UpdRetryMs })) {
                    $step.why = $(if ($soon) { "The update did not go through: trying again 20 minutes after the last try (try $($n + 1) of 3)" } else { 'This update was tried a short while ago' })
                    break
                }
            }
            if ([string]$Record.laterBuild -eq $target -and $idleFor -lt $script:UpdLaterMs) { $step.why = 'You said not now: the launcher is started once the PC has been left alone for ten minutes'; break }
            $what = $(if ($blind) { "Pantheon has not been able to read which Warframe build DE's servers run for an hour" } else { "Warframe has an update ($world)" })
            if ($idleFor -lt $script:UpdInUseMs -and [string]$Record.laterBuild -ne $target) {
                $step.phase = 'asking'; $step.build = $target
                $step.notice = "$what. Pantheon starts the launcher in 30 seconds unless you say Not now."
                break
            }
            $step.phase = 'updating'; $step.action = 'start'; $step.build = $target
            $step.notice = $(if ($blind) { "$what. Starting the launcher anyway: it checks for an update itself." } else { "$what. Starting the launcher to fetch it." })
        }
        'asking' {
            if ($Facts.gameRunning) { $step.phase = 'idle'; $step.why = 'Warframe is running: waiting until it is closed'; break }
            if ($Facts.launcherRunning) { $step.phase = 'idle'; $step.why = 'The launcher is already open: left to you'; break }
            if ([string]$Facts.answer -eq 'later') { $step.phase = 'idle'; $step.later = $true; $step.why = 'You said not now: the launcher is started once the PC has been left alone for ten minutes'; break }
            if ([string]$Facts.answer -eq 'go' -or ($Now - $since) -ge $script:UpdAskMs) {
                $step.phase = 'updating'; $step.action = 'start'
                $step.notice = 'Starting the Warframe launcher to fetch the update.'
                break
            }
            $step.why = 'Asking before the launcher is started'
        }
        'updating' {
            if ($Facts.gameRunning) { $step.phase = 'idle'; $step.why = 'Warframe was started: the update is left to the launcher'; break }
            if ($logFresh -and $Facts.log.updateFailed) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'The Warframe update did not finish: the launcher reported a fault. Closing it; Pantheon will try again later.'; break }
            # (s59) DE's servers did not send every file: the launcher tries again by itself. Left open; the 30-minute
            # stall check and the six-hour limit still apply.
            if ($logFresh -and $Facts.log.retrying) { $step.why = "DE's servers did not send every file ($($Facts.log.fetchFailed) failed, try $($Facts.log.tries)): the launcher tries again by itself"; break }
            if ($logFresh -and $Facts.log.updateDone) { $step.phase = 'updated'; $step.notice = $(if ($step.build -eq 'blind') { 'The launcher has finished its check for an update.' } else { 'The Warframe update is done.' }); break }
            if (-not $Facts.launcherRunning -and ($Now - $since) -gt $script:UpdStartGraceMs) { $step.phase = 'idle'; $step.notice = 'The Warframe launcher closed before the update was done.'; break }
            # (s58) Stuck: no new line in the launcher's or the update's log and no disk or network work by the
            # launcher or the game's update tool for 30 minutes (Facts.activityAt: the last sign of work).
            $lastWork = [math]::Max([long]$Facts.activityAt, $since)
            if ($Facts.launcherRunning -and ($Now - $lastWork) -gt $script:UpdStallMs) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'The Warframe update has shown no sign of work for 30 minutes. Closing the launcher; Pantheon tries again.'; break }
            if (($Now - $since) -gt $script:UpdUpdateMaxMs) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'The Warframe update took too long. Closing the launcher.'; break }
            $step.why = 'Updating'
        }
        'updated' {
            if ($Facts.prompt) { $step.phase = 'optimizing'; $step.action = 'press'; $step.notice = 'The launcher asked to optimize the game files. Optimizing now; this can take a long while.'; break }
            # (s59) The launcher went round again (its try lost files, or it started a new one): back to waiting on it.
            if ($logFresh -and ($Facts.log.retrying -or (($Facts.log.steps -contains 'ClientIP') -and -not ($Facts.log.steps -contains 'Preprocess')))) { $step.phase = 'updating'; $step.notice = "The launcher could not fetch every file from DE's servers and is trying again."; break }
            # The launcher has written its last line: a little longer is waited, in case it asks only then.
            if ($logFresh -and $Facts.log.finished -and ($Now - $since) -gt 20000) { $step.phase = 'closing'; $step.action = 'close'; break }
            if (-not $Facts.launcherRunning) { $step.phase = 'idle'; $step.why = 'The launcher was closed'; break }
            if (($Now - $since) -gt 600000) { $step.phase = 'closing'; $step.action = 'close'; $step.why = 'The launcher did not finish its last steps' ; break }
            $step.why = 'Waiting to see whether the launcher asks to optimize'
        }
        'optimizing' {
            if ($Facts.prompt) { $step.action = 'press'; $step.why = 'The prompt is still there'; break }
            # Done when the optimize tool's own log, written since the prompt was answered, says it has shut down.
            $defragFresh = ($Facts.defrag -and $Facts.defrag.exists -and [long]$Facts.defrag.writtenAt -ge ($since - 5000))
            if ($defragFresh -and $Facts.defrag.finished) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'Optimizing the Warframe files is done.'; break }
            if (-not $defragFresh -and $logFresh -and $Facts.log.finished -and ($Now - $since) -gt 120000) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'The launcher finished without optimizing.'; break }
            if (-not $Facts.launcherRunning) { $step.phase = 'idle'; $step.notice = 'The Warframe launcher closed before optimizing was done.'; break }
            if (($Now - $since) -gt $script:UpdOptimizeMaxMs) { $step.phase = 'closing'; $step.action = 'close'; $step.notice = 'Optimizing took too long. Closing the launcher.'; break }
            $step.why = $(if ($Facts.defrag -and $Facts.defrag.total -gt 0 -and [long]$Facts.defrag.writtenAt -ge $since) { "Optimizing: $($Facts.defrag.percent)%" } else { 'Optimizing' })
        }
        'closing' {
            if (-not $Facts.launcherRunning) { $step.phase = 'idle'; $step.why = 'The launcher is closed' ; break }
            $step.action = 'close'; $step.why = 'Closing the launcher'
        }
        default { $step.phase = 'idle' }
    }
    return [pscustomobject]$step
}

# ---- What touches Windows (not run in any test) ----

function Initialize-PantheonUpdaterNative {
    if ('Pantheon.UpdaterWin2' -as [type]) { return }
    Add-Type -Namespace Pantheon -Name UpdaterWin2 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
[DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hwnd);
[DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
'@
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
}

# (2026-12-15) "<process id>|<its start time>" -> 'game' or 'tool': asked of Windows once per process.
$script:UpdProcessKinds = @{}

function Get-PantheonWarframeProcesses {
    # { game: the game itself is running (not its update or optimize tool, which are the same exe started with
    #   -applet), launcher: the launcher's processes }.
    # (2026-12-15, the owner: "more resilient to freezing") Which Warframe.x64.exe is the game is in its command line,
    # which only Windows' WMI tells, in a third of a second: every 15 seconds the helper's loop, and with it the
    # overlay's news, stood still that long. The processes are now listed by name (about 10 ms) and WMI is asked once
    # per process, its answer kept by the process's id and start time.
    # -List and -Ask: for the checks (the processes as @{ Id; Start; Window }; a process id's command line, $null when
    # it has gone).
    param([scriptblock]$List = $null, [scriptblock]$Ask = $null)
    $game = $false
    $found = @()
    if ($List) { $found = @(& $List) }
    else {
        foreach ($p in @([System.Diagnostics.Process]::GetProcessesByName('Warframe.x64'))) {
            try { $found += @{ Id = [int]$p.Id; Start = $(try { [string]$p.StartTime.Ticks } catch { '' }); Window = ($p.MainWindowHandle -ne [IntPtr]::Zero) } } catch { } finally { $p.Dispose() }
        }
    }
    $here = @{}
    foreach ($f in $found) {
        $key = "$($f.Id)|$($f.Start)"
        $here[$key] = $true
        $kind = [string]$script:UpdProcessKinds[$key]
        if (-not $kind) {
            $asked = $false; $gone = $false; $cmd = ''
            try {
                if ($Ask) { $c = & $Ask $f.Id; if ($null -eq $c) { $gone = $true } else { $cmd = [string]$c }; $asked = $true }
                else {
                    $w = @(Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$f.Id) AND Name = 'Warframe.x64.exe'" -ErrorAction Stop)
                    if ($w.Count) { $cmd = [string]$w[0].CommandLine } else { $gone = $true }
                    $asked = $true
                }
            } catch { $asked = $false }
            if ($gone) { continue }
            if ($asked) {
                $kind = $(if ($cmd -match '-applet:') { 'tool' } else { 'game' })
                # Kept only with a start time: an id alone is given to another process later.
                if ($f.Start) { $script:UpdProcessKinds[$key] = $kind }
            }
            elseif ($f.Window) { $kind = 'game' }   # WMI gave no answer: a window of its own means the game (asked again next time)
        }
        if ($kind -eq 'game') { $game = $true }
    }
    foreach ($k in @($script:UpdProcessKinds.Keys)) { if (-not $here.ContainsKey($k)) { $script:UpdProcessKinds.Remove($k) } }
    $launcher = @(Get-Process -Name 'Launcher' -ErrorAction SilentlyContinue | Where-Object { try { Test-PantheonLauncherPath $_.Path } catch { $false } })
    return [pscustomobject]@{ game = $game; launcher = $launcher }
}

function Get-PantheonUpdaterIo {
    # (s58) The bytes read, written and otherwise moved so far by the game's launcher ($Launcher: its processes) and
    # any Warframe.x64.exe (the update and optimize tools are the game run as a tool), from Windows' own counts. Read
    # only; 0 when they cannot be read. Its growth is a sign the update is at work.
    param($Launcher)
    $ids = @(@($Launcher) | Where-Object { $_ } | ForEach-Object { [int]$_.Id })
    $sum = 0L
    try {
        foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name = 'Launcher.exe' OR Name = 'Warframe.x64.exe'" -ErrorAction Stop)) {
            if ($p.Name -eq 'Launcher.exe' -and $ids -notcontains [int]$p.ProcessId) { continue }
            $sum += [long]$p.ReadTransferCount + [long]$p.WriteTransferCount + [long]$p.OtherTransferCount
        }
    } catch { return 0L }
    return $sum
}

function Test-PantheonLauncherPath {
    # Is this the Warframe launcher's own program? Other programs are called Launcher.exe too. The game's own copy
    # sits under "...\Warframe\Downloaded\Public\Tools" (seen on a real install, 2026-11-30: with "\Warframe\Tools"
    # alone the launcher was never found, so its prompt was never read and it was never closed); Steam's under
    # "...\steamapps\common\Warframe\Tools".
    param([string]$Path)
    return ([string]$Path -match '(?i)\\Warframe\\(?:[^\\]+\\)*Tools\\Launcher\.exe$')
}

function Start-PantheonWarframeLauncher {
    # '' when it was started, else why not.
    try {
        $exe = [string](Get-ItemProperty 'HKCU:\Software\Digital Extremes\Warframe\Launcher' -ErrorAction SilentlyContinue).LauncherExe
        if ($exe -match '\\steamapps\\common\\') { Start-Process $script:UpdSteamUrl; return '' }
        if ($exe -and (Test-Path -LiteralPath $exe)) { Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe); return '' }
        return 'The Warframe launcher was not found on this PC'
    } catch { return $_.Exception.Message }
}

function Get-PantheonLauncherDialogs {
    # The launcher's open dialog boxes as { title, texts, buttons, handles (button name -> window handle) }.
    param($Launcher)
    Initialize-PantheonUpdaterNative
    $out = @()
    $A = [System.Windows.Automation.AutomationElement]
    $isDialog = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, '#32770')
    $pids = @($Launcher | ForEach-Object { $_.Id })
    $roots = New-Object System.Collections.ArrayList
    try {
        # Dialogs the launcher owns sit under its window or beside it at the top.
        foreach ($p in @($Launcher | Where-Object { $_.MainWindowHandle -ne 0 })) { [void]$roots.Add($A::FromHandle($p.MainWindowHandle)) }
        foreach ($d in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $isDialog)) { if ($pids -contains $d.Current.ProcessId) { [void]$roots.Add($d) } }
    } catch { return @() }
    $seen = @{}
    foreach ($r in $roots) {
        $found = @()
        try { if ($r.Current.ClassName -eq '#32770') { $found = @($r) } else { $found = @($r.FindAll([System.Windows.Automation.TreeScope]::Descendants, $isDialog)) } } catch { continue }
        foreach ($d in $found) {
            try {
                $h = [string]$d.Current.NativeWindowHandle
                if ($seen[$h]) { continue }; $seen[$h] = $true
                $texts = @(); $buttons = @(); $handles = @{}
                foreach ($c in $d.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
                    $name = [string]$c.Current.Name
                    if (-not $name) { continue }
                    if ($c.Current.ClassName -eq 'Button') { $buttons += $name; $handles[$name] = [IntPtr]$c.Current.NativeWindowHandle } else { $texts += $name }
                }
                $out += [pscustomobject]@{ title = [string]$d.Current.Name; texts = $texts; buttons = $buttons; handles = $handles }
            } catch { }
        }
    }
    return $out
}

function Invoke-PantheonLauncherButton {
    param($Dialog, [string]$Button)
    Initialize-PantheonUpdaterNative
    $h = $Dialog.handles[$Button]
    if ($null -eq $h -or $h -eq [IntPtr]::Zero) { return $false }
    # The dialog is told that its button was pressed (WM_COMMAND with the button's own number), which it takes whether
    # or not it is the window in front. A click posted to the button itself (BM_CLICK) is dropped by a dialog that is
    # not the active window: tried on the launcher's real "Optimize Your Install?" prompt, 2026-11-30, and nothing
    # happened. BM_CLICK stays as the way for a button with no dialog or number of its own.
    $dialogWindow = [Pantheon.UpdaterWin2]::GetParent($h); $number = [Pantheon.UpdaterWin2]::GetDlgCtrlID($h)
    if ($dialogWindow -ne [IntPtr]::Zero -and $number -gt 0) { return [Pantheon.UpdaterWin2]::PostMessage($dialogWindow, 0x0111, [IntPtr]$number, $h) }
    return [Pantheon.UpdaterWin2]::PostMessage($h, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)   # BM_CLICK
}

function Stop-PantheonWarframeLauncher {
    # Asks the launcher's window to close; ends its processes when $Force (it did not close when asked).
    param($Launcher, [switch]$Force)
    Initialize-PantheonUpdaterNative
    foreach ($p in @($Launcher)) {
        try {
            if ($Force) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
            elseif ($p.MainWindowHandle -ne 0) { [void][Pantheon.UpdaterWin2]::PostMessage($p.MainWindowHandle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }   # WM_CLOSE
        } catch { }
    }
}

# ---- The record and the loop's call ----

function Get-PantheonUpdaterPath { param($Settings) return (Join-Path $Settings.DataRoot 'updater.json') }

function Get-PantheonUpdaterRecord {
    param($Settings)
    $rec = [ordered]@{ phase = 'idle'; build = ''; startedAt = 0L; phaseAt = 0L; triedBuild = ''; triedAt = 0L; closeAskedAt = 0L; note = ''; noteAt = 0L; installedBuild = ''; worldBuild = ''; lastPrompt = $null; log = @()
        # The wake (part 2): when the update was last seen done, the window the PC is held awake for, the plan, the task's time, missed windows.
        updatedAt = 0L; awakeFor = 0L; wakePlan = $null; wakeTaskAt = 0L; wakeMissed = @(); wakeProblem = ''
        # Stop task (the window on top): the build the player stopped, the window they stopped the wait for; and the
        # countdown before the PC is put back to sleep (when it ends, when it began).
        stoppedBuild = ''; stoppedFor = 0L; sleepAt = 0L; sleepAskedAt = 0L
        # Asked first (the PC was in use): the build the player said "Not now" to.
        laterBuild = ''
        # (s58) Tries of triedBuild; the starts made with the servers' build unread (the window, how many, when, the
        # build installed then); the last sign of work while updating (when, the I/O total it was seen by).
        tries = 0; blindFor = 0L; blindTries = 0; blindAt = 0L; blindFrom = ''; activityAt = 0L; ioSum = 0L }
    try {
        $path = Get-PantheonUpdaterPath -Settings $Settings
        if (Test-Path -LiteralPath $path) {
            $saved = [System.IO.File]::ReadAllText($path, $script:UpdUtf8) | ConvertFrom-Json
            foreach ($k in @($rec.Keys)) { if ($null -ne $saved.PSObject.Properties[$k] -and $null -ne $saved.$k) { $rec[$k] = $saved.$k } }
        }
    } catch { }
    return $rec
}

function Save-PantheonUpdaterRecord {
    # (2026-12-25) Written only when it says something new: it was written every 15 seconds, all day.
    param($Settings, $Record)
    try {
        $path = Get-PantheonUpdaterPath -Settings $Settings
        $text = $Record | ConvertTo-Json -Depth 5
        if ([System.IO.File]::Exists($path) -and [System.IO.File]::ReadAllText($path, $script:UpdUtf8) -ceq $text) { return }
        [System.IO.File]::WriteAllText($path, $text, $script:UpdUtf8)
    } catch { }
}

function Test-PantheonUpdaterLooksAtPrograms {
    # (2026-12-26, the helper's memory) Whether the next step (Get-PantheonUpdaterStep) can depend on which programs run.
    # With nothing under way and no newer build out it can't, and listing every program on the PC, twice, every 15
    # seconds, all day, was most of what the updater's check cost.
    param($Record, [string]$WorldBuild, [string]$InstalledBuild)
    if (@('', 'idle') -notcontains [string]$Record.phase) { return $true }
    $have = ConvertTo-PantheonBuildStamp $InstalledBuild
    if (-not $have) { return $false }                      # the build is not known: nothing is started
    if ([long]$Record.awakeFor -gt 0) { return $true }     # an update is waited for: the launcher may be started anyway
    $world = ConvertTo-PantheonBuildStamp $WorldBuild
    return [bool]($world -and [string]::CompareOrdinal($world, $have) -gt 0)
}

function Update-PantheonGameUpdater {
    # One step. $On: the player's setting; $WorldBuild: the world state's build label ('' when it is not known);
    # $Notify: a script block given each notice for the player. Returns the record (also kept in updater.json), or
    # $null when nothing was looked at (too soon, or switched off by the environment).
    # (s58) $WorldAgeMs: how long ago the servers' build was last read (-1: never or not known).
    param($Settings, [bool]$On, [string]$WorldBuild, [scriptblock]$Notify, $Clock, [string]$Answer = '', [long]$WorldAgeMs = -1)
    if ($env:PANTHEON_UPDATER -eq 'off' -or $env:PANTHEON_WATCH -eq 'off') { return $null }
    $now = [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds
    if ($Clock -and ($now - [long]$Clock.at) -lt $script:UpdEveryMs) { return $null }
    if ($Clock) { $Clock.at = $now }
    $rec = Get-PantheonUpdaterRecord -Settings $Settings
    if (-not $On -and [string]$rec.stoppedBuild) { $rec.stoppedBuild = ''; Save-PantheonUpdaterRecord -Settings $Settings -Record $rec }   # off: a stopped update may be tried again
    if (-not $On -and [string]$rec.phase -eq 'idle') { return $null }   # off, and nothing under way: nothing is read
    $logDir = Get-PantheonWarframeLogDir
    $installed = Get-PantheonInstalledBuild -LogDir $logDir
    $procs = $(if (Test-PantheonUpdaterLooksAtPrograms -Record $rec -WorldBuild $WorldBuild -InstalledBuild $installed) { Get-PantheonWarframeProcesses } else { [pscustomobject]@{ game = $false; launcher = @() } })
    $launcherOn = (@($procs.launcher).Count -gt 0)
    $dialog = $null; $button = ''
    if ($launcherOn -and @('updated', 'optimizing') -contains [string]$rec.phase) {
        foreach ($d in @(Get-PantheonLauncherDialogs -Launcher $procs.launcher)) {
            $rec.lastPrompt = [ordered]@{ at = $now; title = $d.title; texts = @($d.texts | Select-Object -First 6); buttons = @($d.buttons | Select-Object -First 8) }
            $b = Select-PantheonOptimizeButton -Dialog $d
            if ($b) { $dialog = $d; $button = $b; break }
        }
    }
    $launcherLog = Get-PantheonLauncherProgress -LogDir $logDir
    # (s58) Signs of work while updating: a newer line in the launcher's or the update's log, or the disk and network
    # work of the launcher and the game's update tool (Windows' own I/O counts for those processes) having grown.
    if ([string]$rec.phase -eq 'updating' -and $launcherOn) {
        $io = Get-PantheonUpdaterIo -Launcher $procs.launcher
        if ($io -ne [long]$rec.ioSum) { $rec.ioSum = $io; $rec.activityAt = $now }
    }
    $logAt = [long]$launcherLog.writtenAt
    try { $pp = Join-Path $logDir 'Preprocess.log'; if (Test-Path -LiteralPath $pp) { $logAt = [math]::Max($logAt, [long]([System.IO.File]::GetLastWriteTimeUtc($pp) - [datetime]'1970-01-01').TotalMilliseconds) } } catch { }
    $facts = [pscustomobject]@{ on = $On; worldBuild = $WorldBuild; installedBuild = $installed; gameRunning = [bool]$procs.game; launcherRunning = $launcherOn
        log = $launcherLog; defrag = (Get-PantheonDefragProgress -LogDir $logDir); prompt = $button
        lastInputAt = $(try { Get-PantheonLastInputMs } catch { 0L }); answer = $Answer
        worldAgeMs = $WorldAgeMs; activityAt = [math]::Max([long]$rec.activityAt, $logAt) }
    $step = Get-PantheonUpdaterStep -Now $now -Record $rec -Facts $facts
    $problem = ''
    switch ($step.action) {
        'start' {
            $problem = Start-PantheonWarframeLauncher; $rec.startedAt = $now; $rec.activityAt = $now; $rec.ioSum = 0L
            if ($step.build -eq 'blind') {
                # (s58) Started with the servers' build unread: counted per window, and the build installed now kept,
                # so the hold for the window ends only if an update really came.
                $rec.blindTries = $(if ([long]$rec.blindFor -eq [long]$rec.awakeFor) { [int]$rec.blindTries + 1 } else { 1 })
                $rec.blindFor = [long]$rec.awakeFor; $rec.blindAt = $now; $rec.blindFrom = ConvertTo-PantheonBuildStamp $installed
            } else {
                $rec.tries = $(if ([string]$rec.triedBuild -eq $step.build) { [int]$rec.tries + 1 } else { 1 })
                $rec.triedBuild = $step.build; $rec.triedAt = $now
            }
        }
        'press' { if ($dialog) { [void](Invoke-PantheonLauncherButton -Dialog $dialog -Button $button) } }
        'close' {
            # Asked once to close; ended when it is still there 20 seconds later.
            if (-not [long]$rec.closeAskedAt) { Stop-PantheonWarframeLauncher -Launcher $procs.launcher; $rec.closeAskedAt = $now }
            elseif (($now - [long]$rec.closeAskedAt) -gt 20000) { Stop-PantheonWarframeLauncher -Launcher $procs.launcher -Force }
        }
    }
    if ($problem) { $step.phase = 'idle'; $step.notice = "The Warframe launcher could not be started ($problem)." }
    if ($step.phase -ne [string]$rec.phase) { $rec.phaseAt = $now; if ($step.phase -eq 'idle') { $rec.closeAskedAt = 0L } }
    if ($step.phase -eq 'updated' -and [string]$rec.phase -eq 'updating') {
        # (s58) A run started with the servers' build unread counts as an update seen through only if the build
        # installed changed; else the window's wait goes on.
        if ([string]$step.build -ne 'blind' -or (ConvertTo-PantheonBuildStamp (Get-PantheonInstalledBuild -LogDir $logDir)) -ne [string]$rec.blindFrom) { $rec.updatedAt = $now }
    }
    if ($step.later) { $rec.laterBuild = [string]$step.build } elseif ($step.action -eq 'start') { $rec.laterBuild = '' }
    $rec.phase = $step.phase; $rec.build = $step.build
    $rec.installedBuild = ConvertTo-PantheonBuildStamp $facts.installedBuild; $rec.worldBuild = ConvertTo-PantheonBuildStamp $WorldBuild
    if ($step.notice -or $step.why) { $rec.note = $(if ($step.notice) { $step.notice } else { $step.why }); $rec.noteAt = $now }
    if ($step.notice) {
        $rec.log = @(@($rec.log) + @([ordered]@{ at = $now; text = $step.notice }) | Select-Object -Last 20)
        if ($Notify) { try { & $Notify $step.notice } catch { } }
    }
    Save-PantheonUpdaterRecord -Settings $Settings -Record $rec
    return $rec
}


# ---- Waking the PC for an update that is expected (plan 32, part 2; opt-in: the setting gameUpdaterWake) ----
# When an update is expected in a window of time (a date or time DE announced for it in its news, or a time the
# player enters; never a guess from the hour updates usually come at), Pantheon asks Windows to wake the PC at the
# window's start (a task in Windows' own Task Scheduler with "wake the computer to run this task"), keeps the PC
# awake while it waits for the update and sees it through, and afterwards puts the PC back to sleep if it was asleep
# when the task fired and nobody has touched it since. The wait lasts until the hour of that same day the player has
# set (17:00 at first), so an update that comes late is still fetched that day. When that hour passes with no update
# Pantheon stops waiting: nothing is planned for the days after (the owner's word, 2026-11-30).
$script:WakeTaskName = 'Pantheon - wake for a Warframe update'
$script:WakeTaskPathChecked = $false   # (s57) whether this start has looked at which folder the wake task runs from
$script:WakeMinWindowMs = 3 * 3600000     # a window is waited for at least this long ("a few hours")
$script:WakeMaxWindowMs = 5 * 3600000

$script:WakeLeadMs = 5 * 60000            # the PC is woken this long before the window
$script:WakeSleepCountMs = 60000         # the countdown before the PC is put back to sleep

function Test-PantheonWakeWindow {
    # Does this window speak of an update's time? The news watch's windows come from every date a post holds (a
    # charity drive's last day, a ticket sale, the end of an event), so only these count:
    #   'your time': always;
    #   'announced': the date stands in the post's own title, and the title speaks of something coming out ("Tau
    #     Available December 9!", "... Coming December 9") and not of a sale, tickets, an ending, a stream or a FAQ.
    # The usual hour of updates ('usual ... time') is a guess, not a confirmed date: the PC is never woken for it.
    param($Window)
    $reason = [string]$Window.reason
    if ($reason -eq 'your time') { return $true }
    if ($reason -eq 'announced') {
        $title = [string]$Window.title; $date = ([string]$Window.text -replace '(?i)\s*(at|@).*$', '' -replace ',?\s*\d{4}\s*$', '').Trim()
        if (-not $title -or -not $date -or $title.IndexOf($date, [StringComparison]::OrdinalIgnoreCase) -lt 0) { return $false }
        if ($title -match '(?i)\b(sale|tickets?|ends?|ending|last chance|devstream|stream|faq|megathread)\b') { return $false }
        return ($title -match '(?i)\b(update|hotfix|available|launch\w*|releas\w*|deploy\w*|coming|arriv\w*|out now|goes live)\b')
    }
    return $false
}

function Get-PantheonWakePlan {
    # The next window to wake for, with no side effect.
    # $Now ms; $Windows: [{ from, to, reason, text }] (the news watch's anticipation windows and the player's own
    # time, any order); $Missed: [{ from, to, reason }] windows that passed with no update (kept by the caller).
    # A window counts when it speaks of an update's time (Test-PantheonWakeWindow); 'new game build' is the update
    # itself and needs no waking. $Missed is no longer used: a window that passed is not planned again.
    # Returns { wakeAt, from, to, reason, text } for the earliest window that has not ended, or $null.
    # How long a window is waited in: with $UntilMinutes (minutes after local midnight, e.g. 1020 for 17:00), until
    # that time on the window's own day, and at least three hours; with 0, three to five hours.
    param([long]$Now, $Windows, $Missed, [int]$UntilMinutes = 0)
    $all = New-Object System.Collections.ArrayList
    foreach ($w in @($Windows | Where-Object { $null -ne $_ })) {
        if (-not (Test-PantheonWakeWindow -Window $w)) { continue }
        [void]$all.Add([pscustomobject]@{ from = [long]$w.from; to = [long]$w.to; reason = [string]$w.reason; text = [string]$w.text })
    }
    $best = $null
    foreach ($w in $all) {
        if ($UntilMinutes -gt 0) {
            $day = ([datetime]'1970-01-01').AddMilliseconds($w.from).ToLocalTime().Date
            $until = [long]($day.AddMinutes($UntilMinutes).ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds
            $to = [math]::Max($w.from + $script:WakeMinWindowMs, $until)
        } else {
            $len = [math]::Min($script:WakeMaxWindowMs, [math]::Max($script:WakeMinWindowMs, $w.to - $w.from))
            $to = $w.from + $len
        }
        if ($to -le $Now) { continue }
        if ($null -eq $best -or $w.from -lt $best.from) { $best = [pscustomobject]@{ wakeAt = $w.from - $script:WakeLeadMs; from = $w.from; to = $to; reason = $w.reason; text = $w.text } }
    }
    return $best
}

function Get-PantheonWakeStep {
    # What to do about staying awake and sleeping again, with no side effect.
    # $Now ms; $Plan (Get-PantheonWakePlan, or $null); $Wake: what the wake task wrote ({ at, wasAsleep }, or $null);
    # $Record: { phase (the updater's), awakeFor (the window's `from` Pantheon is holding the PC awake for, or 0),
    #   updatedAt (when an update was last seen through), startedAt (when Pantheon last started the launcher) }; $Facts: { updateOut (the servers run a newer build),
    #   lastInputAt (when the player last touched the PC) }.
    # Returns { hold (keep the PC awake now), sleep (put it to sleep now), missed (the window to remember as passed
    #   with no update, or $null), done (the hold is over), why }.
    # Held from the wake to the window's end while no update is out, and for as long as the updater is at work. When
    # the hold ends, the PC is put to sleep only if the wake task found it asleep and nobody has touched it since.
    param([long]$Now, $Plan, $Wake, $Record, $Facts)
    $out = [ordered]@{ hold = $false; sleep = $false; missed = $null; done = $false; why = '' }
    $busy = (@('updating', 'updated', 'optimizing', 'closing') -contains [string]$Record.phase)
    $holding = [long]$Record.awakeFor
    $inWindow = ($Plan -and $Now -ge [long]$Plan.wakeAt -and $Now -lt [long]$Plan.to)
    if (-not $holding) {
        # A window whose update was already seen through is not waited in again (the hold ended once, and with it
        # came the one decision about sleeping).
        $seenAlready = ($Plan -and [long]$Record.updatedAt -ge [long]$Plan.wakeAt)
        if ($busy) { $out.hold = $true; $out.why = 'Seeing the update through' }
        elseif ($inWindow -and [long]$Record.stoppedFor -eq [long]$Plan.from) { $out.why = 'You stopped the wait for this update' }
        elseif ($inWindow -and -not $seenAlready) { $out.hold = $true; $out.why = 'Waiting for the update that is expected' }
        elseif ($inWindow) { $out.why = 'The update expected in this window was seen through' }
        return [pscustomobject]$out
    }
    if ($busy) { $out.hold = $true; $out.why = 'Seeing the update through'; return [pscustomobject]$out }
    $seenThrough = ([long]$Record.updatedAt -ge $holding - $script:WakeLeadMs)
    if (-not $seenThrough -and $inWindow -and [long]$Plan.from -eq $holding) { $out.hold = $true; $out.why = 'Waiting for the update that is expected'; return [pscustomobject]$out }
    # The hold is over: the update was seen through, or the window passed.
    $out.done = $true
    if (-not $seenThrough -and -not $Facts.updateOut) { $out.missed = $holding; $out.why = 'The update did not come in this window' } else { $out.why = 'Done' }
    $asleepBefore = ($Wake -and $Wake.wasAsleep -and [long]$Wake.at -ge $holding - 2 * $script:WakeLeadMs)
    # Starting the launcher counts to Windows as input (seen on a real PC: the last input was the second it was
    # started). Input in the seconds around Pantheon's own start of the launcher is therefore not the player's.
    $started = [long]$Record.startedAt
    $ownStart = ($started -gt 0 -and [long]$Facts.lastInputAt -ge $started - 1000 -and [long]$Facts.lastInputAt -le $started + 10000)
    $untouched = ($Wake -and ([long]$Facts.lastInputAt -le [long]$Wake.at + 60000 -or $ownStart))
    if ($asleepBefore -and $untouched) { $out.sleep = $true }
    return [pscustomobject]$out
}

function Get-PantheonWakeTaskTime {
    # When the wake task should stand, with no side effect. $Now ms; $Plan (Get-PantheonWakePlan, or $null); $TaskAt:
    # when the task stands now (0: there is none); $Finished: this window's update was seen through, or the player
    # stopped the wait for it. Returns the time for the task (0: none).
    # A task that is about to run or has just run is left as it is: Windows wakes the PC some seconds before the
    # task's time, and a task removed in those seconds never runs, so nothing would say the PC had been asleep.
    # (s58) The task runs again every 30 minutes until the window ends (a second chance for the wake, and a watchdog
    # that starts Pantheon again if it is not running), so it is kept through the window until the window's update is
    # seen through or stopped; then it is removed, so a PC put back to sleep is not woken again.
    param([long]$Now, $Plan, [long]$TaskAt, [bool]$Finished)
    if ($TaskAt -gt 0 -and $Now -ge $TaskAt - 120000 -and $Now -lt $TaskAt + 120000 -and -not ($Finished -and $Now -ge $TaskAt)) { return $TaskAt }
    if ($Plan -and [long]$Plan.wakeAt -gt $Now + 60000) { return [long]$Plan.wakeAt }
    if ($Plan -and $TaskAt -gt 0 -and $TaskAt -eq [long]$Plan.wakeAt -and $Now -lt [long]$Plan.to -and -not $Finished) { return $TaskAt }
    return 0L
}

$script:WakeRepeatMs = 30 * 60000         # (s58) the wake task runs again this often until the window ends

function Get-PantheonWakeRepeat {
    # (s58) How long the wake task keeps running again every 30 minutes, with no side effect: from its time to the
    # window's end. $WakeAt, $Until ms. Returns ms (0: it runs once, the window being too short to repeat in).
    param([long]$WakeAt, [long]$Until)
    $d = $Until - $WakeAt
    if ($WakeAt -le 0 -or $d -le $script:WakeRepeatMs) { return 0L }
    return [long]$d
}

function Get-PantheonSleepCountdown {
    # The minute before the PC is put back to sleep, with no side effect. $Now ms; $SleepAt: when it ends; $AskedAt:
    # when it began; $LastInputAt: when the player last touched the PC; $Stay: Stay awake was pressed.
    # Returns 'none' (no countdown), 'cancel' (the player is there), 'sleep' or 'wait'.
    param([long]$Now, [long]$SleepAt, [long]$AskedAt, [long]$LastInputAt, [bool]$Stay)
    if ($SleepAt -le 0) { return 'none' }
    if ($Stay -or $LastInputAt -gt $AskedAt + 1000) { return 'cancel' }
    if ($Now -ge $SleepAt) { return 'sleep' }
    return 'wait'
}

function Get-PantheonUpdaterPanel {
    # What the window on top says, with no side effect. $Record: the updater's record. Returns { show, step (a short
    # key: the window comes back when it changes), line, countdownTo (ms; 0: none) }.
    # Shown while an update is being seen through, while the PC is held awake for one that is expected, and during
    # the minute before the PC is put back to sleep.
    param($Record)
    $out = [ordered]@{ show = $false; step = ''; line = ''; countdownTo = 0L }
    $phase = [string]$Record.phase
    if ([long]$Record.sleepAt -gt 0) {
        $out.show = $true; $out.step = 'sleep'; $out.countdownTo = [long]$Record.sleepAt
        $out.line = 'The Warframe update is done. The PC was asleep before, so it is put back to sleep.'
    } elseif ($phase -eq 'asking') {
        $out.show = $true; $out.step = $phase; $out.countdownTo = [long]$Record.phaseAt + $script:UpdAskMs
        $out.line = 'Warframe has an update. Pantheon is about to start the Warframe launcher to fetch it.'
    } elseif ($phase -eq 'updating') { $out.show = $true; $out.step = $phase; $out.line = 'Fetching the Warframe update: the launcher is at work.' }
    elseif ($phase -eq 'updated') { $out.show = $true; $out.step = $phase; $out.line = 'The Warframe update is done. Waiting to see whether the launcher asks to optimize the game files.' }
    elseif ($phase -eq 'optimizing') {
        $out.show = $true; $out.step = $phase
        $out.line = $(if ([string]$Record.note -match '^Optimizing: \d+%$') { "Optimizing the Warframe files: $(([string]$Record.note) -replace '^Optimizing: ', ''). This can take a long while." } else { 'Optimizing the Warframe files. This can take a long while.' })
    } elseif ($phase -eq 'closing') { $out.show = $true; $out.step = $phase; $out.line = 'The Warframe update is done. Closing the launcher.' }
    elseif ([long]$Record.awakeFor -gt 0) {
        $out.show = $true; $out.step = 'waiting'
        $until = ''
        if ($Record.wakePlan -and [long]$Record.wakePlan.to -gt 0) { $until = ' until ' + ([datetime]'1970-01-01').AddMilliseconds([long]$Record.wakePlan.to).ToLocalTime().ToString('HH:mm') }
        $out.line = "A Warframe update is expected. Pantheon keeps the PC awake$until and fetches the update when it comes."
    }
    return [pscustomobject]$out
}

function Stop-PantheonUpdaterTask {
    # Stop task, pressed in the window on top: Pantheon lets go at once. Nothing more is pressed, the launcher is
    # left open (ending it in the middle of a download or an optimize is the one thing that could do harm), the PC
    # is not put to sleep, the wait for this window ends, and this update is not tried again until the switch has
    # been off and on. Must run on the helper's loop (it withdraws the keep-awake request made there).
    param($Settings)
    $rec = Get-PantheonUpdaterRecord -Settings $Settings
    $now = [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds
    $what = @()
    if ([string]$rec.phase -ne 'idle') {
        $rec.stoppedBuild = [string]$rec.build; $rec.phase = 'idle'; $rec.phaseAt = $now; $rec.closeAskedAt = 0L
        $what += 'the update is left to you (the launcher stays open)'
    }
    if ([long]$rec.sleepAt -gt 0) { $rec.sleepAt = 0L; $rec.sleepAskedAt = 0L; $what += 'the PC stays awake' }
    if ([long]$rec.awakeFor -gt 0) { $rec.stoppedFor = [long]$rec.awakeFor; $rec.awakeFor = 0L; $what += 'the PC is no longer kept awake for this update' }
    elseif ($rec.wakePlan -and $now -ge [long]$rec.wakePlan.wakeAt -and $now -lt [long]$rec.wakePlan.to) { $rec.stoppedFor = [long]$rec.wakePlan.from }
    if (-not $what.Count) { return $rec }
    try { Set-PantheonKeepAwake -On $false } catch { }
    $rec.note = 'You pressed Stop task: ' + ($what -join '; ') + '.'; $rec.noteAt = $now
    $rec.log = @(@($rec.log) + @([ordered]@{ at = $now; text = $rec.note }) | Select-Object -Last 20)
    Save-PantheonUpdaterRecord -Settings $Settings -Record $rec
    return $rec
}

function ConvertTo-PantheonWakeTime {
    # The player's own time for an expected update ("2026-12-09 11:00", local time) as ms, or 0 when empty or wrong.
    param([string]$Text)
    $m = [regex]::Match([string]$Text, '^\s*(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})\s*$')
    if (-not $m.Success) { return 0L }
    try {
        $local = New-Object DateTime ([int]$m.Groups[1].Value, [int]$m.Groups[2].Value, [int]$m.Groups[3].Value, [int]$m.Groups[4].Value, [int]$m.Groups[5].Value, 0, [DateTimeKind]::Local)
        return [long]($local.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds
    } catch { return 0L }
}

# ---- What touches Windows for the wake (not run in any test) ----

function Initialize-PantheonWakeNative {
    if ('Pantheon.WakeWin' -as [type]) { return }
    Add-Type -Namespace Pantheon -Name WakeWin -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
[StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
[DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
[DllImport("kernel32.dll")] public static extern uint GetTickCount();
public static uint IdleMs() { LASTINPUTINFO i = new LASTINPUTINFO(); i.cbSize = 8; if (!GetLastInputInfo(ref i)) return 0; return GetTickCount() - i.dwTime; }
'@
    Add-Type -AssemblyName System.Windows.Forms
}

function Set-PantheonKeepAwake {
    # On: Windows is asked not to sleep by itself while this thread says so (the screen may still go dark). Off: the
    # request is withdrawn. Must be called on the same thread each time (the helper's loop).
    param([bool]$On)
    Initialize-PantheonWakeNative
    $ES_CONTINUOUS = [uint32]2147483648; $ES_SYSTEM_REQUIRED = [uint32]1
    [void][Pantheon.WakeWin]::SetThreadExecutionState($(if ($On) { $ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED } else { $ES_CONTINUOUS }))
}

function Get-PantheonLastInputMs {
    # When the player last touched the keyboard or mouse (unix ms).
    Initialize-PantheonWakeNative
    return [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds - [long][Pantheon.WakeWin]::IdleMs()
}

function Suspend-PantheonComputer {
    # PANTHEON_UPDATER_SLEEP=off: everything up to this call runs, the PC is not put to sleep (trials and tests).
    if ($env:PANTHEON_UPDATER_SLEEP -eq 'off') { return $false }
    Initialize-PantheonWakeNative
    return [System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false)
}

function Set-PantheonWakeTask {
    # Makes, moves or removes the wake task. $WakeAt ms (0: remove). '' when done, else why not. The task runs
    # helper\Wake-Pantheon.ps1 as the player, without administrator rights, and wakes the PC to do it.
    # (s58) $Until ms: the window's end; the task runs again every 30 minutes until then (Get-PantheonWakeRepeat).
    param([long]$WakeAt, [string]$DataRoot, [long]$Until = 0)
    try {
        $have = Get-ScheduledTask -TaskName $script:WakeTaskName -ErrorAction SilentlyContinue
        if ($WakeAt -le 0) { if ($have) { Unregister-ScheduledTask -TaskName $script:WakeTaskName -Confirm:$false }; return '' }
        $when = ([datetime]'1970-01-01').AddMilliseconds($WakeAt).ToLocalTime()
        # (s59) Through Windows Script Host, which runs Wake-Pantheon.ps1 with no window: a task that starts
        # powershell.exe itself flashes its console window every run, -WindowStyle Hidden or not.
        $script = Join-Path $PSScriptRoot 'Wake-Pantheon-Hidden.js'
        $arg = '//B //Nologo //E:JScript "{0}" "{1}"' -f $script, $DataRoot
        $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\wscript.exe') -Argument $arg
        $repeat = Get-PantheonWakeRepeat -WakeAt $WakeAt -Until $Until
        if ($repeat -gt 0) {
            $trigger = New-ScheduledTaskTrigger -Once -At $when -RepetitionInterval ([TimeSpan]::FromMilliseconds($script:WakeRepeatMs)) -RepetitionDuration ([TimeSpan]::FromMilliseconds($repeat))
        } else { $trigger = New-ScheduledTaskTrigger -Once -At $when }
        $set = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
        [void](Register-ScheduledTask -TaskName $script:WakeTaskName -Action $action -Trigger $trigger -Settings $set -Description 'Wakes this PC when a Warframe update is expected, so Pantheon can see it through. Made by Pantheon (Settings > Warframe updates); removed when that is switched off.' -Force -ErrorAction Stop)
        return ''
    } catch { return $_.Exception.Message }
}

function Test-PantheonWakeTaskStale {
    # (s57) True when the wake task's arguments run a Wake-Pantheon.ps1 other than this copy's (made by a version
    # before an update, or by another copy), with no side effect.
    param([string]$Arguments, [string]$ScriptPath)
    if (-not $Arguments) { return $false }
    return ($Arguments.IndexOf('"' + $ScriptPath + '"', [System.StringComparison]::OrdinalIgnoreCase) -lt 0)
}

function Get-PantheonWakeTaskArguments {
    # The standing wake task's arguments ('' when there is none).
    try {
        $t = Get-ScheduledTask -TaskName $script:WakeTaskName -ErrorAction SilentlyContinue
        if ($t -and @($t.Actions).Count) { return [string]@($t.Actions)[0].Arguments }
    } catch { }
    return ''
}

function Test-PantheonWakeTaskRepeats {
    # (s58) Whether the standing wake task runs again during its window ($true when there is none, or it cannot be
    # read: nothing to remake). A task made by a version before s58 runs once only, and is made again.
    try {
        $t = Get-ScheduledTask -TaskName $script:WakeTaskName -ErrorAction SilentlyContinue
        if (-not $t -or -not @($t.Triggers).Count) { return $true }
        return [bool]([string]@($t.Triggers)[0].Repetition.Interval)
    } catch { return $true }
}

function Get-PantheonWakeNote {
    # What the wake task wrote when it last ran: { at, wasAsleep }, or $null.
    param($Settings)
    try {
        $p = Join-Path $Settings.DataRoot 'wake.json'
        if (Test-Path -LiteralPath $p) { return ([System.IO.File]::ReadAllText($p, $script:UpdUtf8) | ConvertFrom-Json) }
    } catch { }
    return $null
}

function Update-PantheonUpdateWake {
    # One step of the wake, from the helper's loop, after Update-PantheonGameUpdater. $On: both settings are on.
    # $Windows: the windows an update is expected in (see Get-PantheonWakePlan). Keeps the wake task at the next
    # window, holds the PC awake, and puts it to sleep again as Get-PantheonWakeStep says. Returns the record.
    param($Settings, [bool]$On, $Windows, [string]$WorldBuild, [scriptblock]$Notify, [bool]$StayAwake, [int]$UntilMinutes = 0)
    if ($env:PANTHEON_UPDATER -eq 'off' -or $env:PANTHEON_WATCH -eq 'off') { return $null }
    $rec = Get-PantheonUpdaterRecord -Settings $Settings
    $now = [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds
    # The minute before the PC is put back to sleep: any key, any mouse movement or Stay awake ends it.
    switch (Get-PantheonSleepCountdown -Now $now -SleepAt ([long]$rec.sleepAt) -AskedAt ([long]$rec.sleepAskedAt) -LastInputAt (Get-PantheonLastInputMs) -Stay ([bool]$StayAwake -or -not $On)) {
        'cancel' {
            $rec.sleepAt = 0L; $rec.sleepAskedAt = 0L; $rec.note = 'The PC stays awake: someone is at it.'; $rec.noteAt = $now
            Save-PantheonUpdaterRecord -Settings $Settings -Record $rec
        }
        'sleep' {
            $rec.sleepAt = 0L; $rec.sleepAskedAt = 0L
            Save-PantheonUpdaterRecord -Settings $Settings -Record $rec
            if ($Notify) { try { & $Notify 'Putting the PC back to sleep.' } catch { } }
            Set-PantheonKeepAwake -On $false
            Start-Sleep -Seconds 2
            [void](Suspend-PantheonComputer)
            return $rec
        }
    }
    if (-not $On) {
        if ([long]$rec.wakeTaskAt -or [long]$rec.awakeFor) { [void](Set-PantheonWakeTask -WakeAt 0 -DataRoot $Settings.DataRoot); Set-PantheonKeepAwake -On $false; $rec.wakeTaskAt = 0L; $rec.awakeFor = 0L; $rec.wakePlan = $null; Save-PantheonUpdaterRecord -Settings $Settings -Record $rec }
        return $rec
    }
    $plan = Get-PantheonWakePlan -Now $now -Windows $Windows -UntilMinutes $UntilMinutes
    $world = ConvertTo-PantheonBuildStamp $WorldBuild; $have = ConvertTo-PantheonBuildStamp (Get-PantheonInstalledBuild)
    $facts = [pscustomobject]@{ updateOut = ($world -and $have -and [string]::CompareOrdinal($world, $have) -gt 0); lastInputAt = (Get-PantheonLastInputMs) }
    $step = Get-PantheonWakeStep -Now $now -Plan $plan -Wake (Get-PantheonWakeNote -Settings $Settings) -Record $rec -Facts $facts
    Set-PantheonKeepAwake -On ([bool]$step.hold)
    if ($step.hold -and -not [long]$rec.awakeFor) { $rec.awakeFor = $(if ($plan -and $now -ge [long]$plan.wakeAt) { [long]$plan.from } else { $now }) }
    if ($step.done) {
        if ($step.missed) {
            if ($Notify) { try { & $Notify 'The Warframe update did not come today in the time Pantheon waits for it. Pantheon has stopped waiting; the update is fetched when the PC is next on.' } catch { } }
        }
        $rec.awakeFor = 0L
        $plan = Get-PantheonWakePlan -Now $now -Windows $Windows -UntilMinutes $UntilMinutes
    }
    if ($step.sleep) {
        $rec.sleepAt = $now + $script:WakeSleepCountMs; $rec.sleepAskedAt = $now
        if ($Notify) { try { & $Notify 'The Warframe update is done. The PC is put back to sleep in a minute; touch it to keep it awake.' } catch { } }
    }
    $rec.wakeMissed = @()
    $rec.wakePlan = $plan
    $finished = [bool]($plan -and ([long]$rec.updatedAt -ge [long]$plan.wakeAt -or [long]$rec.stoppedFor -eq [long]$plan.from))
    $wantAt = Get-PantheonWakeTaskTime -Now $now -Plan $plan -TaskAt ([long]$rec.wakeTaskAt) -Finished $finished
    # (s57) Once a start: a task made by another version's folder (before an update) is made again from this one,
    # unless it is about to run (a task remade in those seconds never runs). (s58) So is a task that runs once only
    # (made before the task ran again every 30 minutes), while its time is still ahead.
    $stale = $false
    if (-not $script:WakeTaskPathChecked -and $wantAt -gt 0 -and $wantAt -eq [long]$rec.wakeTaskAt -and [math]::Abs($wantAt - $now) -gt 120000) {
        $script:WakeTaskPathChecked = $true
        $stale = Test-PantheonWakeTaskStale -Arguments (Get-PantheonWakeTaskArguments) -ScriptPath (Join-Path $PSScriptRoot 'Wake-Pantheon-Hidden.js')
        if (-not $stale -and $wantAt -gt $now -and (Get-PantheonWakeRepeat -WakeAt $wantAt -Until ([long]$plan.to)) -gt 0) { $stale = -not (Test-PantheonWakeTaskRepeats) }
    }
    if ($wantAt -ne [long]$rec.wakeTaskAt -or $stale) {
        $why = Set-PantheonWakeTask -WakeAt $wantAt -DataRoot $Settings.DataRoot -Until $(if ($plan) { [long]$plan.to } else { 0L })
        if ($why) { $rec.wakeProblem = $why } else { $rec.wakeTaskAt = $wantAt; $rec.wakeProblem = '' }
    }
    Save-PantheonUpdaterRecord -Settings $Settings -Record $rec
    return $rec
}

Export-ModuleMember -Function Get-PantheonWarframeLogDir, ConvertTo-PantheonBuildStamp, Get-PantheonInstalledBuild, Get-PantheonLauncherProgress, Get-PantheonDefragProgress,
    Select-PantheonOptimizeButton, Get-PantheonUpdaterStep, Test-PantheonUpdaterLooksAtPrograms, Get-PantheonWarframeProcesses, Start-PantheonWarframeLauncher, Get-PantheonLauncherDialogs, Invoke-PantheonLauncherButton,
    Test-PantheonLauncherPath, Stop-PantheonWarframeLauncher, Get-PantheonUpdaterRecord, Save-PantheonUpdaterRecord, Update-PantheonGameUpdater,
    Get-PantheonUpdaterIo, Get-PantheonWakeRepeat, Test-PantheonWakeTaskRepeats,
    Test-PantheonWakeWindow, Get-PantheonWakePlan, Get-PantheonWakeStep, Get-PantheonWakeTaskTime, Test-PantheonWakeTaskStale, Get-PantheonSleepCountdown, Get-PantheonUpdaterPanel, Stop-PantheonUpdaterTask, ConvertTo-PantheonWakeTime, Set-PantheonWakeTask, Get-PantheonWakeNote, Update-PantheonUpdateWake, Set-PantheonKeepAwake, Get-PantheonLastInputMs
