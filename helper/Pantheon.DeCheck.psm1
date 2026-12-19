# Pantheon daily check against DE's public profile (plan 52). Windows PowerShell 5.1.
#
# Asked: "run a daily check against what DE's player profile looks like against what Pantheon has so we can correct
# any discrepancies, fill any gaps, and improve Pantheon's accuracy", then "On by default. Filled from DE's data,
# opt-out." The helper reads each linked account's public profile once a local day (Pantheon.Profile.psm1, within
# its limits; Update-PantheonDeWatch in the helper); the page compares it with its own copy (engine/de-check.js) and
# sends the report here to keep: accounts/<key>/de-checks/<yyyy-mm-dd>.json, the newest 60 kept. A report holds item
# paths, node tags, syndicate tags, numbers and plain notes; no account id or name.
#
# (2026-12-18, asked: "Correct these issues") The daily read had not happened for 11 days: an account was due only by
# accounts.json's profileAt, which every AlecaFrame import dropped, and a try the lookup limits turned away counted
# for the whole day. An account is now due by its linked profile (source-de-profile.json with its account id); a try
# turned away by the limits is made again when they allow it, one lookup a day otherwise; and what the last try gave
# is kept for the page (Register-PantheonDeCheckTry), so a reading more than 2 days old can say why.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # accounts.json and the accounts folder

$script:DeCheckUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DeCheckKeep = 60
$script:DeCheckKinds = @('behind', 'older', 'gap', 'disagree')   # (2026-12-18) older: DE's reading is older and that explains it
$script:DeCheckFields = @('mr', 'xp', 'name', 'standing', 'node', 'loadout', 'missions')

function Get-PantheonLocalDay { param([double]$Ms) return [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Ms).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }

function Get-PantheonDeCheckDue {
    # The key of an account with a linked public profile (source-de-profile.json with its account id) that was not
    # read today, was not tried today ($Tried: key -> local day) and is not waiting for the lookup limits ($NotBefore:
    # key -> ms), or $null.
    param($Settings, [double]$NowMs, $Tried, $NotBefore)
    $today = Get-PantheonLocalDay -Ms $NowMs
    $root = Get-PantheonAccountsRoot -Settings $Settings
    foreach ($a in @(Get-PantheonAccounts -Settings $Settings)) {
        if (-not $a -or -not ($null -ne $a.PSObject.Properties['key']) -or [string]$a.key -notmatch '^[0-9a-f]{64}$') { continue }
        $k = [string]$a.key
        $rec = Read-PantheonJsonFile -Path (Join-Path (Join-Path $root $k) 'source-de-profile.json')
        if (-not $rec -or -not ($null -ne $rec.PSObject.Properties['playerId']) -or -not $rec.playerId) { continue }
        $last = [double]0
        if ($null -ne $rec.PSObject.Properties['fetchedAt'] -and $rec.fetchedAt) { $last = [double]$rec.fetchedAt }
        if ($null -ne $a.PSObject.Properties['profileAt'] -and $a.profileAt -and [double]$a.profileAt -gt $last) { $last = [double]$a.profileAt }
        if ($last -gt 0 -and (Get-PantheonLocalDay -Ms $last) -eq $today) { continue }
        if ($Tried -and $Tried.ContainsKey($k) -and $Tried[$k] -eq $today) { continue }
        if ($NotBefore -and $NotBefore.ContainsKey($k) -and [double]$NotBefore[$k] -gt $NowMs) { continue }
        return $k
    }
    return $null
}

function Register-PantheonDeCheckTry {
    # What a try of the daily read gave ($Result: Import-PantheonProfile's), kept in $Watch (tried, notBefore, last).
    # A lookup made (an answer or none) counts for the day: one a day, the limits in Pantheon.Profile.psm1 besides.
    # One turned away before asking (the hour, the 2-minute gap, the 6-hour pause after DE refused), with no answer
    # at all (offline) or with a server error to retry is tried again when the limits or the retry's back-off allow
    # (nextAllowedAt), else in an hour. Returns the line kept
    # for the page: { triedAt, ok (a new reading), problem, nextAt }.
    param($Watch, [string]$Key, $Result, [double]$NowMs)
    $now = [long]$NowMs
    $names = $(if ($Result) { @($Result.PSObject.Properties | ForEach-Object { $_.Name }) } else { @() })
    $fresh = [bool]($Result -and $Result.ok -and -not $Result.cached)
    # (Wave B) A server error with a retry due (retryAt, Pantheon.Profile.psm1) is tried again then, not tomorrow.
    $retryDue = [bool]($names -contains 'retryAt' -and [long]$Result.retryAt -gt $now)
    $asked = [bool]($names -contains 'url' -and $Result.url -and $names -contains 'status' -and [int]$Result.status -ne 0 -and -not $retryDue)
    $next = $(if ($names -contains 'nextAllowedAt' -and [long]$Result.nextAllowedAt -gt $now) { [long]$Result.nextAllowedAt } else { $now + 3600000 })
    if ($fresh -or $asked) {
        $Watch.tried[$Key] = Get-PantheonLocalDay -Ms $now
        if ($Watch.notBefore.ContainsKey($Key)) { $Watch.notBefore.Remove($Key) }
        $tomorrow = [DateTimeOffset]::new([DateTimeOffset]::FromUnixTimeMilliseconds($now).LocalDateTime.Date.AddDays(1)).ToUnixTimeMilliseconds()
        $nextAt = [long]$tomorrow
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
    # Keeps the page's report for the day, every field checked and copied. Returns @{ ok } or @{ ok = $false; error }.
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
    $doc = [ordered]@{ day = (Get-PantheonLocalDay -Ms $NowMs); at = [long]$NowMs; profileAt = [long][Math]::Max(0, [Math]::Min(9e15, $profileAt)); newer = [bool](& $get $r 'newer'); filled = [Math]::Max(0, $fill); counts = $counts; lines = @($lines) }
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

Export-ModuleMember -Function Get-PantheonLocalDay, Get-PantheonDeCheckDue, Register-PantheonDeCheckTry, Save-PantheonDeCheckReport, Get-PantheonDeCheck
