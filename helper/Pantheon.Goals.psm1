# Pantheon goals (Ganesha). Windows PowerShell 5.1.
#
# Goals live in %APPDATA%\Pantheon\accounts\<account>\goals.json (or PANTHEON_CONFIG; one list per account since
# 2026-12-19, Pantheon.AccountStores.psm1: the account chosen in Pantheon; %APPDATA%\Pantheon\goals.json with no
# account, and until the move at start), written atomically with a .prev copy.
# A goal is "have this many of this item": an item id (DE uniqueName), a count, a place in the order, an optional
# note and whether it is finished. Every field is checked and copied into a fresh object, so nothing the page sends
# beyond the known fields is stored. What a goal takes is worked out in the page from the game data; nothing of
# that is stored here.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # (2026-12-19, step 2c) one folder per account

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:MaxGoals = 200
$script:LastGoalProblem = $null

function Get-PantheonGoalsPath {
    # The chosen account's goals file (Pantheon.AccountStores.psm1); -Read: where they are read from (the old place
    # until the move has been made).
    param($Settings, [switch]$Read)
    if ($Read) { return (Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'goals.json') }
    return (Get-PantheonAccountStorePath -Settings $Settings -Name 'goals.json')
}

function Get-PantheonGoalValue {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { return $Object[$Name] }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Test-PantheonGoalWhole {
    # A whole number between two bounds (not a bool, not text that only looks like one).
    param($Value, [long]$Min, [long]$Max)
    if ($null -eq $Value -or $Value -is [bool]) { return $false }
    $n = 0L
    if (-not [long]::TryParse([string]$Value, [ref]$n)) { return $false }
    return ($n -ge $Min -and $n -le $Max)
}

function ConvertTo-PantheonGoal {
    # Checks one goal and returns a clean copy, or $null with the reason in $script:LastGoalProblem.
    param($Value)
    $script:LastGoalProblem = $null
    $fail = { param($why) $script:LastGoalProblem = $why; return $null }
    if ($null -eq $Value) { return (& $fail 'No goal sent') }
    $id = [string](Get-PantheonGoalValue $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad goal id') }
    $item = [string](Get-PantheonGoalValue $Value 'item')
    if ($item -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail 'Bad item id') }
    $count = Get-PantheonGoalValue $Value 'count'; if ($null -eq $count) { $count = 1 }
    if (-not (Test-PantheonGoalWhole $count 1 100000)) { return (& $fail 'Count is 1 to 100,000') }
    $order = Get-PantheonGoalValue $Value 'order'; if ($null -eq $order) { $order = 0 }
    if (-not (Test-PantheonGoalWhole $order 0 100000)) { return (& $fail 'Order is 0 to 100,000') }
    $note = Get-PantheonGoalValue $Value 'note'; if ($null -eq $note) { $note = '' }
    if ($note -isnot [string] -or $note.Length -gt 300) { return (& $fail 'Notes are text of at most 300 characters') }
    $done = Get-PantheonGoalValue $Value 'done'; if ($null -eq $done) { $done = $false }
    if ($done -isnot [bool]) { return (& $fail 'Done is true or false') }
    $createdAt = Get-PantheonGoalValue $Value 'createdAt'; if ($null -eq $createdAt) { $createdAt = 0 }
    if (-not (Test-PantheonGoalWhole $createdAt 0 99999999999999)) { $createdAt = 0 }
    $savedAt = Get-PantheonGoalValue $Value 'savedAt'; if ($null -eq $savedAt) { $savedAt = 0 }
    if (-not (Test-PantheonGoalWhole $savedAt 0 99999999999999)) { $savedAt = 0 }
    return [ordered]@{ id = $id; item = $item; count = [int]$count; order = [int]$order; note = ($note -replace '[\x00-\x1f]', ' ').Trim(); done = [bool]$done
        createdAt = [long]$createdAt; savedAt = [long]$savedAt }
}

function Get-PantheonGoals {
    # The saved goals in their order (first = served first). A damaged file falls back to its .prev copy, then to none.
    param($Settings)
    $path = Get-PantheonGoalsPath -Settings $Settings -Read
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $data = [System.IO.File]::ReadAllText($candidate, $script:Utf8NoBom) | ConvertFrom-Json
            $list = @()
            foreach ($g in @($data.goals)) { $clean = ConvertTo-PantheonGoal -Value $g; if ($clean) { $list += $clean } }
            return @($list | Sort-Object -Property @{ Expression = { $_.order } }, @{ Expression = { $_.createdAt } })
        } catch { continue }
    }
    return @()
}

function Save-PantheonGoalList {
    param($Settings, $Goals)
    $path = Get-PantheonGoalsPath -Settings $Settings
    $folder = Split-Path $path
    if (-not (Test-Path -LiteralPath $folder)) { [void](New-Item -ItemType Directory -Path $folder -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; goals = @($Goals) }) -Depth 4
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $json, $script:Utf8NoBom)
    Move-PantheonFileOver -From $tmp -To $path -Prev ($path + '.prev')
}

function Save-PantheonGoal {
    # Adds or replaces a goal by id. A new goal goes to the end of the order. Returns @{ ok; goal | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonGoal -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastGoalProblem } }
    $all = @(Get-PantheonGoals -Settings $Settings)
    $old = @($all | Where-Object { $_.id -eq $clean.id })
    $rest = @($all | Where-Object { $_.id -ne $clean.id })
    if (-not $old.Count -and $rest.Count -ge $script:MaxGoals) { return [ordered]@{ ok = $false; error = "At most $($script:MaxGoals) goals" } }
    $clean.savedAt = $NowMs
    if ($old.Count) { $clean.createdAt = [long]$old[0].createdAt } else { $clean.createdAt = $NowMs }
    if (-not $old.Count -and $null -eq (Get-PantheonGoalValue $Value 'order')) {
        $last = 0; foreach ($g in $rest) { if ($g.order -gt $last) { $last = $g.order } }
        $clean.order = [int]($last + 1)
    }
    Save-PantheonGoalList -Settings $Settings -Goals (@($rest) + @($clean))
    return [ordered]@{ ok = $true; goal = $clean }
}

function Set-PantheonGoalOrder {
    # Puts the goals in the order of the ids given (ids not named keep their place after them). Returns the new list.
    param($Settings, [string[]]$Ids)
    $all = @(Get-PantheonGoals -Settings $Settings)
    $n = 0
    $seen = @{}
    foreach ($id in @($Ids)) {
        $g = @($all | Where-Object { $_.id -eq $id })
        if ($g.Count -and -not $seen.ContainsKey($id)) { $n++; $g[0].order = $n; $seen[$id] = $true }
    }
    foreach ($g in $all) { if (-not $seen.ContainsKey($g.id)) { $n++; $g.order = $n } }
    Save-PantheonGoalList -Settings $Settings -Goals $all
    return @(Get-PantheonGoals -Settings $Settings)
}

function Remove-PantheonGoal {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonGoals -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonGoalList -Settings $Settings -Goals $rest
    return $true
}

Export-ModuleMember -Function Get-PantheonGoals, Get-PantheonGoalsPath, Save-PantheonGoal, Set-PantheonGoalOrder, Remove-PantheonGoal, ConvertTo-PantheonGoal
