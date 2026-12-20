# Pantheon's check against DE's public profile (plan 52). Windows PowerShell 5.1.
#
# Asked: "run a daily check against what DE's player profile looks like against what Pantheon has so we can correct
# any discrepancies, fill any gaps, and improve Pantheon's accuracy", then "On by default. Filled from DE's data,
# opt-out." The helper reads each linked account's public profile every two hours after the game was played on this
# PC, or at the interval the player chose (2026-12-19, below; once a local day before) (Pantheon.Profile.psm1, within
# its limits; Update-PantheonDeWatch in the helper); the page compares it with its own copy (engine/de-check.js) and
# sends the report here to keep: accounts/<key>/de-checks/<yyyy-mm-dd>.json (a day's later read replacing it), the
# newest 60 kept. A report holds item
# paths, node tags, syndicate tags, numbers and plain notes; no account id or name.
#
# (2026-12-18, asked: "Correct these issues") The daily read had not happened for 11 days: an account was due only by
# accounts.json's profileAt, which every AlecaFrame import dropped, and a try the lookup limits turned away counted
# for the whole day. An account is now due by its linked profile (source-de-profile.json with its account id); a try
# turned away by the limits is made again when they allow it, one lookup a day otherwise; and what the last try gave
# is kept for the page (Register-PantheonDeCheckTry), so a reading more than 2 days old can say why.
#
# (2026-12-19, asked: "I want pantheon to defaulting to pulling profile info every 2 hours (if there has been any
# gameplay detected on that machine). This can be configured, but no more than 1.5 hour intervals.") Not once a day
# any more: an account is due when its last read (or a lookup the limits counted) is at least the profile read
# interval old (the deCheckMinutes setting: 120 at first, 90 at least, 1440 at most) AND the game was played on this PC
# since that read (Get-PantheonDeCheckPlayedAt). Pantheon.Profile.psm1's own limits (one lookup an hour per account,
# 2 minutes between any two, 6 hours' pause after DE refuses) are unchanged and still have the last word. A report is
# still kept one a day: a later read that day replaces the day's report, so the 60 kept are still 60 days.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # accounts.json and the accounts folder

$script:DeCheckUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DeCheckKeep = 60
$script:DeCheckKinds = @('behind', 'older', 'gap', 'disagree')   # (2026-12-18) older: DE's reading is older and that explains it
$script:DeCheckFields = @('mr', 'xp', 'name', 'standing', 'node', 'loadout', 'missions')
# (2026-12-19) The profile read interval in minutes: the default, and the least and most the helper accepts.
$script:DeCheckMinutes = @{ default = 120; min = 90; max = 1440 }
$script:DeCheckSessionHead = @{ stamp = ''; startedAt = 0L; endedAt = 0L }   # the newest kept EE.log session's times, by its file's stamp

function Get-PantheonDeCheckMinutesRange { return $script:DeCheckMinutes.Clone() }

function Test-PantheonDeCheckMinutes {
    # Whether a value is an accepted profile read interval: a whole number of minutes from 90 (1.5 hours) to 1440.
    param($Value)
    if ($null -eq $Value -or $Value -is [bool]) { return $false }
    $t = [string]$Value
    if ($t -notmatch '^\d{1,5}$') { return $false }
    return ([int]$t -ge $script:DeCheckMinutes.min -and [int]$t -le $script:DeCheckMinutes.max)
}

function Get-PantheonDeCheckPlayedAt {
    # (2026-12-19) When the game was last seen played on this PC (unix ms; 0 = no sign of it), or $null when this PC
    # gives Pantheon no way to tell (then the profile read interval alone decides: see below). Signs, newest wins:
    # - the game's own log file (EE.log) written: the game writes it the whole time it runs, and the helper already
    #   looks at where the log is and when it was written once a minute (Update-PantheonGameFilesWatch, whether or not
    #   EE.log reading is on: only the file's time of writing, never its text). -LogFile: that look's answer
    #   (Get-PantheonGameFileStatus: state, modifiedAt). This is the "game running" sign: the helper has no process
    #   watch of its own outside the game updater, and none is added for this;
    # - with EE.log reading on (-EeLogOn), the newest session the reader kept: its start and its last line's time
    #   (the missions in the mission ledger come from these sessions, so their times are within them).
    # No log file found and EE.log reading off (a PC without the game, or with the log somewhere Pantheon was not told
    # of): $null, and the account is read at the interval alone. Chosen so a player whose log Pantheon cannot see
    # still gets DE's profile read; DE's limits are kept by Pantheon.Profile.psm1 either way, and at 2 hours that is
    # 12 lookups a day at most.
    param($Settings, $LogFile, [bool]$EeLogOn)
    $any = $false; $at = 0L
    if ($LogFile) {
        $st = $(if ($LogFile -is [System.Collections.IDictionary]) { [string]$LogFile['state'] } elseif ($LogFile.PSObject.Properties['state']) { [string]$LogFile.state } else { '' })
        $mod = $(if ($LogFile -is [System.Collections.IDictionary]) { $LogFile['modifiedAt'] } elseif ($LogFile.PSObject.Properties['modifiedAt']) { $LogFile.modifiedAt } else { 0 })
        if ($st -and $st -ne 'missing') { $any = $true; if ([long]$mod -gt $at) { $at = [long]$mod } }
    }
    if ($EeLogOn -and $Settings) {
        $dir = Join-Path (Join-Path $Settings.DataRoot 'eelog') 'sessions'
        if (Test-Path -LiteralPath $dir) {
            $f = @((New-Object IO.DirectoryInfo $dir).GetFiles('*.json') | Where-Object { $_.BaseName -match '^\d{1,15}$' } | Sort-Object { [long]$_.BaseName } -Descending | Select-Object -First 1)
            if ($f.Count) {
                $any = $true
                $stamp = "$($f[0].FullName):$($f[0].Length):$($f[0].LastWriteTimeUtc.Ticks)"
                if ($script:DeCheckSessionHead.stamp -cne $stamp) {
                    # Only the file's start is read: the record begins with its own startedAt and endedAt (Save-PantheonEeSession).
                    $head = ''
                    try {
                        $fs = [IO.File]::Open($f[0].FullName, 'Open', 'Read', 'ReadWrite')
                        try { $buf = New-Object byte[] 2048; $n = $fs.Read($buf, 0, $buf.Length); $head = $script:DeCheckUtf8.GetString($buf, 0, $n) } finally { $fs.Dispose() }
                    } catch { $head = '' }
                    $ended = 0L
                    if ($head -match '"endedAt"\s*:\s*(\d{1,15})') { $ended = [long]$matches[1] }
                    $script:DeCheckSessionHead = @{ stamp = $stamp; startedAt = [long]$f[0].BaseName; endedAt = $ended }
                }
                foreach ($t in $script:DeCheckSessionHead.startedAt, $script:DeCheckSessionHead.endedAt) { if ([long]$t -gt $at) { $at = [long]$t } }
            }
        }
    }
    if (-not $any) { return $null }
    return $at
}

function Get-PantheonLocalDay { param([double]$Ms) return [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Ms).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }

function Get-PantheonDeCheckDue {
    # The key of an account with a linked public profile (source-de-profile.json with its account id) that is due for
    # a read, or $null. Due (2026-12-19): its last read, or the last lookup tried for it ($Tried: key -> ms), is at
    # least -IntervalMs old; the game was played on this PC after that (-PlayedAt: Get-PantheonDeCheckPlayedAt's ms;
    # $null = this PC cannot tell, the interval alone decides); and it is not waiting for the lookup limits
    # ($NotBefore: key -> ms).
    param($Settings, [double]$NowMs, $Tried, $NotBefore, [double]$IntervalMs = 7200000, $PlayedAt = $null)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    foreach ($a in @(Get-PantheonAccounts -Settings $Settings)) {
        if (-not $a -or -not ($null -ne $a.PSObject.Properties['key']) -or [string]$a.key -notmatch '^[0-9a-f]{64}$') { continue }
        $k = [string]$a.key
        $rec = Read-PantheonJsonFile -Path (Join-Path (Join-Path $root $k) 'source-de-profile.json')
        if (-not $rec -or -not ($null -ne $rec.PSObject.Properties['playerId']) -or -not $rec.playerId) { continue }
        $last = [double]0
        if ($null -ne $rec.PSObject.Properties['fetchedAt'] -and $rec.fetchedAt) { $last = [double]$rec.fetchedAt }
        if ($null -ne $a.PSObject.Properties['profileAt'] -and $a.profileAt -and [double]$a.profileAt -gt $last) { $last = [double]$a.profileAt }
        if ($Tried -and $Tried.ContainsKey($k) -and [double]$Tried[$k] -gt $last) { $last = [double]$Tried[$k] }
        if ($last -gt 0 -and ($NowMs - $last) -lt $IntervalMs) { continue }
        # Never read yet: any sign of play will do. A PC that cannot tell ($null): the interval alone.
        if ($null -ne $PlayedAt -and [double]$PlayedAt -le $last) { continue }
        if ($NotBefore -and $NotBefore.ContainsKey($k) -and [double]$NotBefore[$k] -gt $NowMs) { continue }
        return $k
    }
    return $null
}

function Register-PantheonDeCheckTry {
    # What a try of the helper's own read gave ($Result: Import-PantheonProfile's), kept in $Watch (tried, notBefore,
    # last). A lookup made (an answer or none) counts as a read: the next is due -IntervalMs later after play
    # (Get-PantheonDeCheckDue), the limits in Pantheon.Profile.psm1 besides.
    # One turned away before asking (the hour, the 2-minute gap, the 6-hour pause after DE refused), with no answer
    # at all (offline) or with a server error to retry is tried again when the limits or the retry's back-off allow
    # (nextAllowedAt), else in an hour. Returns the line kept
    # for the page: { triedAt, ok (a new reading), problem, nextAt }.
    param($Watch, [string]$Key, $Result, [double]$NowMs, [double]$IntervalMs = 7200000)
    $now = [long]$NowMs
    $names = $(if ($Result) { @($Result.PSObject.Properties | ForEach-Object { $_.Name }) } else { @() })
    $fresh = [bool]($Result -and $Result.ok -and -not $Result.cached)
    # (Wave B) A server error with a retry due (retryAt, Pantheon.Profile.psm1) is tried again then, not at the next interval.
    $retryDue = [bool]($names -contains 'retryAt' -and [long]$Result.retryAt -gt $now)
    $asked = [bool]($names -contains 'url' -and $Result.url -and $names -contains 'status' -and [int]$Result.status -ne 0 -and -not $retryDue)
    $next = $(if ($names -contains 'nextAllowedAt' -and [long]$Result.nextAllowedAt -gt $now) { [long]$Result.nextAllowedAt } else { $now + 3600000 })
    if ($fresh -or $asked) {
        $Watch.tried[$Key] = $now
        if ($Watch.notBefore.ContainsKey($Key)) { $Watch.notBefore.Remove($Key) }
        $nextAt = $now + [long]$IntervalMs   # the earliest: the game must also have been played by then
    } else {
        if ($Watch.tried.ContainsKey($Key)) { $Watch.tried.Remove($Key) }
        $Watch.notBefore[$Key] = $next
        $nextAt = $next
    }
    $problem = ''
    if (-not $fresh) {
        $problem = $(if ($names -contains 'problem' -and $Result.problem) { [string]$Result.problem } elseif ($Result -and $Result.cached) { 'Pantheon''s limits on lookups kept it waiting' } else { 'No answer' })
    }
    $line = [ordered]@{ triedAt = $now; ok = $fresh; problem = $problem; nextAt = $nextAt }
    $Watch.last[$Key] = $line
    return $line
}

function Get-PantheonDeChecksDir { param($Settings, [string]$Key) return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'de-checks') }

function Save-PantheonDeCheckReport {
    # Keeps the page's report for the day, every field checked and copied: one file a day, a later read that day
    # replacing the day's report (2026-12-19: the profile is read every two hours after play, not once a day).
    # Returns @{ ok } or @{ ok = $false; error }.
    param($Settings, $Value, [double]$NowMs)
    # (stability pass, 2026-12-18) A field the page left out, or a report or line that is not an object, read as
    # nothing; under strict mode a missing key, report or field was a 500 instead of this function's own answer.
    $get = { param($o, $n) if ($o -is [System.Management.Automation.PSCustomObject]) { $p = $o.PSObject.Properties[$n]; if ($p) { $p.Value } } }
    $key = [string](& $get $Value 'key')
    if ($key -notmatch '^[0-9a-f]{64}$' -or -not (Test-Path -LiteralPath (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $key))) { return [ordered]@{ ok = $false; error = 'No such account' } }
    $r = & $get $Value 'report'
    if ($r -isnot [System.Management.Automation.PSCustomObject]) { return [ordered]@{ ok = $false; error = 'No report' } }
    $text = { param($v, $n) $s = [string]$v; $s = $s -replace '[<>\x00-\x1F]', ''; if ($s.Length -gt $n) { $s.Substring(0, $n) } else { $s } }
    $numOrText = { param($v) if ($null -eq $v) { $null } elseif ($v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal]) { $v } else { & $text $v 60 } }
    $lines = New-Object System.Collections.ArrayList
    foreach ($l in @(& $get $r 'lines')) {
        if ($lines.Count -ge 3000) { break }
        $g = @{}; foreach ($n in 'field', 'kind', 'id', 'label', 'ours', 'theirs', 'note') { $g[$n] = & $get $l $n }
        if ($script:DeCheckKinds -notcontains [string]$g['kind'] -or $script:DeCheckFields -notcontains [string]$g['field']) { continue }
        [void]$lines.Add([ordered]@{ field = [string]$g['field']; kind = [string]$g['kind']; id = (& $text $g['id'] 200); label = (& $text $g['label'] 120); ours = (& $numOrText $g['ours']); theirs = (& $numOrText $g['theirs']); note = (& $text $g['note'] 200) })
    }
    $counts = [ordered]@{ behind = 0; older = 0; gap = 0; disagree = 0 }
    foreach ($l in $lines) { $counts[$l.kind]++ }
    $fill = 0; [void][int]::TryParse([string](& $get $r 'filled'), [ref]$fill)
    $profileAt = 0.0; [void][double]::TryParse([string](& $get $r 'profileAt'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$profileAt)
    # (2026-12-19, walkthrough) Max(0, ...) with a whole-number 0 took the Int32 overload, so a real millisecond time
    # (13 digits) threw and every save was a 500: the time is clamped as a double, then made whole.
    $doc = [ordered]@{ day = (Get-PantheonLocalDay -Ms $NowMs); at = [long]$NowMs; profileAt = [long][Math]::Floor([Math]::Max(0.0, [Math]::Min(9e15, [double]$profileAt))); newer = [bool](& $get $r 'newer'); filled = [Math]::Max(0, $fill); counts = $counts; lines = @($lines) }
    $dir = Get-PantheonDeChecksDir -Settings $Settings -Key $key
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $path = Join-Path $dir ($doc.day + '.json')
    [IO.File]::WriteAllText($path + '.part', ($doc | ConvertTo-Json -Depth 5 -Compress), $script:DeCheckUtf8)
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Move-Item -LiteralPath ($path + '.part') -Destination $path
    @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d{4}-\d\d-\d\d$' } | Sort-Object BaseName -Descending | Select-Object -Skip $script:DeCheckKeep) | Remove-Item -Force
    return [ordered]@{ ok = $true; day = $doc.day; counts = $counts }
}

function Get-PantheonDeCheck {
    # The newest report of an account (or the one of -Day) and the days kept, newest first.
    param($Settings, [string]$Key, [string]$Day)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return [ordered]@{ days = @(); report = $null } }
    $dir = Get-PantheonDeChecksDir -Settings $Settings -Key $Key
    if (-not (Test-Path -LiteralPath $dir)) { return [ordered]@{ days = @(); report = $null } }
    $days = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d{4}-\d\d-\d\d$' } | Sort-Object BaseName -Descending | ForEach-Object { $_.BaseName })
    $want = $(if ($Day -and $days -contains $Day) { $Day } elseif ($days.Count) { $days[0] } else { $null })
    $report = $null
    if ($want) { try { $report = [IO.File]::ReadAllText((Join-Path $dir ($want + '.json')), $script:DeCheckUtf8) | ConvertFrom-Json } catch { } }
    return [ordered]@{ days = $days; report = $report }
}

Export-ModuleMember -Function Get-PantheonLocalDay, Get-PantheonDeCheckMinutesRange, Test-PantheonDeCheckMinutes, Get-PantheonDeCheckPlayedAt, Get-PantheonDeCheckDue, Register-PantheonDeCheckTry, Save-PantheonDeCheckReport, Get-PantheonDeCheck
