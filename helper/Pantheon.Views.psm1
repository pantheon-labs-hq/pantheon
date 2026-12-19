# Pantheon saved views (P3, Lachesis explorer): named filter / group / sort settings over the mission ledger.
#
# Writes: %APPDATA%\Pantheon\views.json (or PANTHEON_CONFIG), atomically with a .prev copy, like builds.json.
# Refuses: anything but known fields, operators, periods and measures (the same lists as
# app/js/engine/explore.js), names over 60 characters or with markup, more than 12 filters, more than 50 views.
# Sends nothing anywhere.

Set-StrictMode -Version 2.0

$script:ViewsUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:MaxViews = 50
$script:ViewFields = @('type', 'node', 'planet', 'faction', 'mode', 'squad', 'preset', 'frame', 'item', 'outcome', 'day', 'week', 'hour', 'session', 'length', 'snapshots')
$script:ViewNumbers = @('minutes', 'squadSize')
$script:ViewOps = @('is', 'isnot', 'atleast', 'atmost')
$script:ViewPeriods = @('all', '1', '7', '30', '90')
$script:ViewMeasures = @('count', 'share', 'timeMs', 'avgMs', 'bestMs', 'worstMs', 'successRate', 'credits', 'creditsPerHour', 'rewardTotal', 'rewardPerHour', 'xp', 'ownXp', 'key')
$script:LastViewProblem = ''

function Get-PantheonViewsPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'views.json') }

function ConvertTo-PantheonView {
    # Checks one view and copies only the known fields. $null (with $script:LastViewProblem) when refused.
    param($Value)
    $script:LastViewProblem = ''
    $fail = { param($why) $script:LastViewProblem = $why; return $null }
    if (-not $Value) { return (& $fail 'Send a view') }
    $names = @($Value.PSObject.Properties | ForEach-Object { $_.Name })
    $id = $(if ($names -contains 'id') { [string]$Value.id } else { '' })
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'The view id must be 8 to 32 lower-case letters or digits') }
    $name = $(if ($names -contains 'name') { ([string]$Value.name).Trim() } else { '' })
    if (-not $name -or $name.Length -gt 60 -or $name -match '[<>\x00-\x1f]') { return (& $fail 'Give the view a name of up to 60 characters, without < or >') }
    $spec = $(if ($names -contains 'spec') { $Value.spec } else { $null })
    if (-not $spec) { return (& $fail 'The view has no settings') }
    $sn = @($spec.PSObject.Properties | ForEach-Object { $_.Name })
    $period = $(if ($sn -contains 'period') { [string]$spec.period } else { 'all' })
    if ($script:ViewPeriods -notcontains $period) { return (& $fail "Unknown period '$period'") }
    $groupBy = $(if ($sn -contains 'groupBy' -and $spec.groupBy) { [string]$spec.groupBy } else { '' })
    if ($groupBy -and $script:ViewFields -notcontains $groupBy) { return (& $fail "Unknown group '$groupBy'") }
    $sortBy = $(if ($sn -contains 'sortBy' -and $spec.sortBy) { [string]$spec.sortBy } else { 'count' })
    if ($script:ViewMeasures -notcontains $sortBy) { return (& $fail "Unknown measure '$sortBy'") }
    $desc = -not ($sn -contains 'desc' -and $spec.desc -eq $false)
    $rewardKey = $(if ($sn -contains 'rewardKey' -and $spec.rewardKey) { [string]$spec.rewardKey } else { '' })
    if ($rewardKey -and $rewardKey -notmatch '^(cur:[A-Za-z]{1,40}|count:[a-z]{1,20}|standing\|[A-Za-z0-9_]{1,80}|(MiscItems|RawUpgrades|Recipes|Consumables)\|/[A-Za-z0-9/_\-]{1,180})$') { return (& $fail 'Unknown reward') }
    $filters = @($(if ($sn -contains 'filters' -and $spec.filters) { @($spec.filters) } else { @() }))
    if ($filters.Count -gt 12) { return (& $fail 'At most 12 filters') }
    $clean = @()
    foreach ($f in $filters) {
        $fn = @($f.PSObject.Properties | ForEach-Object { $_.Name })
        $field = $(if ($fn -contains 'field') { [string]$f.field } else { '' })
        $op = $(if ($fn -contains 'op') { [string]$f.op } else { '' })
        $val = $(if ($fn -contains 'value' -and $null -ne $f.value) { [string]$f.value } else { '' })
        if ($script:ViewFields -notcontains $field -and $script:ViewNumbers -notcontains $field) { return (& $fail "Unknown filter field '$field'") }
        if ($script:ViewOps -notcontains $op) { return (& $fail "Unknown filter '$op'") }
        if ($script:ViewNumbers -contains $field -and $val -notmatch '^\d{1,6}(\.\d{1,2})?$') { return (& $fail 'A number filter needs a number') }
        if ($val.Length -gt 120 -or $val -match '[<>\x00-\x1f]') { return (& $fail 'A filter value is too long or has < or >') }
        $clean += [ordered]@{ field = $field; op = $op; value = $val }
    }
    return [ordered]@{ id = $id; name = $name; spec = [ordered]@{ period = $period; filters = @($clean); groupBy = $groupBy; sortBy = $sortBy; desc = $desc; rewardKey = $rewardKey } }
}

function Get-PantheonViews {
    # The saved views, newest first. A damaged file falls back to its .prev copy, then to none.
    param($Settings)
    $path = Get-PantheonViewsPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $data = [System.IO.File]::ReadAllText($candidate, $script:ViewsUtf8) | ConvertFrom-Json
            $list = @()
            foreach ($v in @($data.views)) { $c = ConvertTo-PantheonView -Value $v; if ($c) { $c.savedAt = $(if ($v.PSObject.Properties['savedAt']) { [long]$v.savedAt } else { 0 }); $list += $c } }
            return $list
        } catch { continue }
    }
    return @()
}

function Save-PantheonViewList {
    param($Settings, $Views)
    $path = Get-PantheonViewsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; views = @($Views) }) -Depth 8
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $json, $script:ViewsUtf8)
    if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination ($path + '.prev') -Force }
    Move-Item -LiteralPath $tmp -Destination $path -Force
}

function Save-PantheonView {
    # Adds or replaces a view by id. Returns @{ ok; view | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonView -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastViewProblem } }
    $clean.savedAt = $NowMs
    $list = @(Get-PantheonViews -Settings $Settings | Where-Object { $_.id -ne $clean.id })
    if ($list.Count -ge $script:MaxViews) { return [ordered]@{ ok = $false; error = "At most $($script:MaxViews) saved views" } }
    Save-PantheonViewList -Settings $Settings -Views (@($clean) + $list)
    return [ordered]@{ ok = $true; view = $clean }
}

function Remove-PantheonView {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonViews -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonViewList -Settings $Settings -Views $rest
    return $true
}

# --- R146 option 3: the player's calls on where a gain came from ---
# Writes: <data>\accounts\<key>\reward-calls.json ({ version, calls: { "<window>|<inventory key>": "mission" |
# "elsewhere" } }), atomically with a .prev copy. A window is a mission's id or "<before>|<after>" snapshot times.
# Refuses: unknown accounts, keys not in the inventory summary's item shapes, more than 5,000 calls.
$script:MaxRewardCalls = 5000
$script:RewardWindowPattern = '^([A-Za-z0-9_.:-]{1,80}|\d{10,16}\|\d{10,16})$'
$script:RewardItemPattern = '^(MiscItems|RawUpgrades|Recipes|Consumables)\|/[A-Za-z0-9/_\-]{1,180}$'

function Get-PantheonRewardCallsPath {
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $dir = Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return $null }
    return (Join-Path $dir 'reward-calls.json')
}

function Get-PantheonRewardCalls {
    # The account's calls as an ordered map; empty when none or unknown. A damaged file falls back to .prev.
    param($Settings, [string]$Key)
    $out = [ordered]@{}
    $path = Get-PantheonRewardCallsPath -Settings $Settings -Key $Key
    if (-not $path) { return $out }
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $data = [System.IO.File]::ReadAllText($candidate, $script:ViewsUtf8) | ConvertFrom-Json
            $whole = '^' + $script:RewardWindowPattern.TrimStart('^').TrimEnd('$') + '\|' + $script:RewardItemPattern.TrimStart('^')
            foreach ($p in @($data.calls.PSObject.Properties)) {
                if ($p.Value -in @('mission', 'elsewhere') -and $p.Name -match $whole) { $out[$p.Name] = [string]$p.Value }
            }
            return $out
        } catch { continue }
    }
    return $out
}

function Set-PantheonRewardCall {
    # Sets (call 'mission' or 'elsewhere') or clears (call $null) one call. Returns @{ ok; calls | error }.
    param($Settings, [string]$Key, [string]$Window, [string]$Item, $Call)
    $path = Get-PantheonRewardCallsPath -Settings $Settings -Key $Key
    if (-not $path) { return [ordered]@{ ok = $false; error = 'Unknown account' } }
    if ($Window -notmatch $script:RewardWindowPattern) { return [ordered]@{ ok = $false; error = 'Unknown mission or window' } }
    if ($Item -notmatch $script:RewardItemPattern) { return [ordered]@{ ok = $false; error = 'Unknown item' } }
    if ($null -ne $Call -and $Call -notin @('mission', 'elsewhere')) { return [ordered]@{ ok = $false; error = 'A call is mission, elsewhere or none' } }
    $calls = Get-PantheonRewardCalls -Settings $Settings -Key $Key
    $name = $Window + '|' + $Item
    if ($null -eq $Call) { if ($calls.Contains($name)) { $calls.Remove($name) } }
    else {
        if (-not $calls.Contains($name) -and $calls.Count -ge $script:MaxRewardCalls) { return [ordered]@{ ok = $false; error = "At most $($script:MaxRewardCalls) calls" } }
        $calls[$name] = [string]$Call
    }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; calls = $calls }) -Depth 4
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $json, $script:ViewsUtf8)
    if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination ($path + '.prev') -Force }
    Move-Item -LiteralPath $tmp -Destination $path -Force
    return [ordered]@{ ok = $true; calls = $calls }
}

# ---------- Layer 5: checks the player has looked at ("looks right") ----------
# accounts/<key>/mission-checks-ok.json: { version, ok: { '<mission id>|<rule>': unix ms } }. A doubt marked
# here is no longer counted in Lachesis' notice; the mission keeps its check. At most 5,000 marks.
$script:CheckIdPattern = '^\d{10,16}-\d{10,16}$'
$script:CheckRulePattern = '^[a-z][a-z-]{1,40}$'
$script:MaxCheckMarks = 5000

function Get-PantheonMissionChecksPath {
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $dir = Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return $null }
    return (Join-Path $dir 'mission-checks-ok.json')
}

function Get-PantheonMissionChecksOk {
    # The marks as an ordered map; empty when none or unknown. A damaged file falls back to .prev.
    param($Settings, [string]$Key)
    $out = [ordered]@{}
    $path = Get-PantheonMissionChecksPath -Settings $Settings -Key $Key
    if (-not $path) { return $out }
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $data = [System.IO.File]::ReadAllText($candidate, $script:ViewsUtf8) | ConvertFrom-Json
            foreach ($p in @($data.ok.PSObject.Properties)) {
                $parts = $p.Name -split '\|'
                if ($parts.Count -eq 2 -and $parts[0] -match $script:CheckIdPattern -and $parts[1] -match $script:CheckRulePattern) { $out[$p.Name] = [long]$p.Value }
            }
            return $out
        } catch { continue }
    }
    return $out
}

function Set-PantheonMissionCheckOk {
    # Marks (Ok $true) or unmarks one mission's check. Returns @{ ok; marks | error }.
    param($Settings, [string]$Key, [string]$Id, [string]$Rule, [bool]$Ok, [long]$NowMs)
    $path = Get-PantheonMissionChecksPath -Settings $Settings -Key $Key
    if (-not $path) { return [ordered]@{ ok = $false; error = 'Unknown account' } }
    if ($Id -notmatch $script:CheckIdPattern) { return [ordered]@{ ok = $false; error = 'Unknown mission' } }
    if ($Rule -notmatch $script:CheckRulePattern) { return [ordered]@{ ok = $false; error = 'Unknown check' } }
    $marks = Get-PantheonMissionChecksOk -Settings $Settings -Key $Key
    $name = $Id + '|' + $Rule
    if (-not $Ok) { if ($marks.Contains($name)) { $marks.Remove($name) } }
    else {
        if (-not $marks.Contains($name) -and $marks.Count -ge $script:MaxCheckMarks) { return [ordered]@{ ok = $false; error = "At most $($script:MaxCheckMarks) marks" } }
        $marks[$name] = $NowMs
    }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; ok = $marks }) -Depth 4
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $json, $script:ViewsUtf8)
    if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination ($path + '.prev') -Force }
    Move-Item -LiteralPath $tmp -Destination $path -Force
    return [ordered]@{ ok = $true; marks = $marks }
}

Export-ModuleMember -Function Get-PantheonViews, Save-PantheonView, Remove-PantheonView, ConvertTo-PantheonView, Get-PantheonRewardCalls, Set-PantheonRewardCall, Get-PantheonMissionChecksOk, Set-PantheonMissionCheckOk
