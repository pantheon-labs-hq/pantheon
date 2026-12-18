# Pantheon daily check against DE's public profile (plan 52). Windows PowerShell 5.1.
#
# Asked: "run a daily check against what DE's player profile looks like against what Pantheon has so we can correct
# any discrepancies, fill any gaps, and improve Pantheon's accuracy", then "On by default. Filled from DE's data,
# opt-out." The helper reads each linked account's public profile once a local day (Pantheon.Profile.psm1, within
# its limits; Update-PantheonDeWatch in the helper); the page compares it with its own copy (engine/de-check.js) and
# sends the report here to keep: accounts/<key>/de-checks/<yyyy-mm-dd>.json, the newest 60 kept. A report holds item
# paths, node tags, syndicate tags, numbers and plain notes; no account id or name.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # accounts.json and the accounts folder

$script:DeCheckUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DeCheckKeep = 60
$script:DeCheckKinds = @('behind', 'gap', 'disagree')
$script:DeCheckFields = @('mr', 'xp', 'name', 'standing', 'node', 'loadout', 'missions')

function Get-PantheonLocalDay { param([double]$Ms) return [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Ms).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }

function Get-PantheonDeCheckDue {
    # The key of an account whose linked profile was not read today and was not tried today, or $null.
    param($Settings, [double]$NowMs, $Tried)
    $today = Get-PantheonLocalDay -Ms $NowMs
    foreach ($a in @(Get-PantheonAccounts -Settings $Settings)) {
        if (-not $a -or -not ($a.PSObject.Properties.Name -contains 'profileAt') -or -not $a.profileAt) { continue }
        if ((Get-PantheonLocalDay -Ms ([double]$a.profileAt)) -eq $today) { continue }
        if ($Tried -and $Tried.ContainsKey([string]$a.key) -and $Tried[[string]$a.key] -eq $today) { continue }
        return [string]$a.key
    }
    return $null
}

function Get-PantheonDeChecksDir { param($Settings, [string]$Key) return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'de-checks') }

function Save-PantheonDeCheckReport {
    # Keeps the page's report for the day, every field checked and copied. Returns @{ ok } or @{ ok = $false; error }.
    param($Settings, $Value, [double]$NowMs)
    $key = [string]$Value.key
    if ($key -notmatch '^[0-9a-f]{64}$' -or -not (Test-Path -LiteralPath (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $key))) { return [ordered]@{ ok = $false; error = 'No such account' } }
    $r = $Value.report
    if (-not $r) { return [ordered]@{ ok = $false; error = 'No report' } }
    $text = { param($v, $n) $s = [string]$v; $s = $s -replace '[<>\x00-\x1F]', ''; if ($s.Length -gt $n) { $s.Substring(0, $n) } else { $s } }
    $numOrText = { param($v) if ($null -eq $v) { $null } elseif ($v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal]) { $v } else { & $text $v 60 } }
    $lines = New-Object System.Collections.ArrayList
    foreach ($l in @($r.lines)) {
        if ($lines.Count -ge 3000) { break }
        if (-not $l -or $script:DeCheckKinds -notcontains [string]$l.kind -or $script:DeCheckFields -notcontains [string]$l.field) { continue }
        [void]$lines.Add([ordered]@{ field = [string]$l.field; kind = [string]$l.kind; id = (& $text $l.id 200); label = (& $text $l.label 120); ours = (& $numOrText $l.ours); theirs = (& $numOrText $l.theirs); note = (& $text $l.note 200) })
    }
    $counts = [ordered]@{ behind = 0; gap = 0; disagree = 0 }
    foreach ($l in $lines) { $counts[$l.kind]++ }
    $fill = 0; [void][int]::TryParse([string]$r.filled, [ref]$fill)
    $doc = [ordered]@{ day = (Get-PantheonLocalDay -Ms $NowMs); at = [long]$NowMs; profileAt = [long]([double]$r.profileAt); newer = [bool]$r.newer; filled = [Math]::Max(0, $fill); counts = $counts; lines = @($lines) }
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

Export-ModuleMember -Function Get-PantheonLocalDay, Get-PantheonDeCheckDue, Save-PantheonDeCheckReport, Get-PantheonDeCheck
