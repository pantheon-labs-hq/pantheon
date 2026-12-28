Set-StrictMode -Version Latest

# (2026-12-28) Your past weeks in Deep and Temporal Archimedea: the three suggested Warframes and weapons a row, and the four
# Equipped Bonuses. The game draws them for each player once a week and writes them only to its log. Pantheon reads them
# with the session (ConvertFrom-PantheonEeConquests in Pantheon.EeLog.psm1), and only the newest 50 sessions are kept, so a
# setup was gone after some weeks. Now a session's setups are put here when the session is let go, and at no other time:
# while it is kept, they are read from it, so nothing is kept twice.
# Why keep them: Kairos's Archimedea screen shows them, and how the game draws them can only be worked out from many weeks.
#
# What it keeps: accounts\<key>\archimedea-weeks.jsonl, one line a week and kind, oldest first, the newest ArchimedeaKeep:
#   {"week":2972,"kind":"CT_LAB","at":...,"buffs":[4 codes],"suits":[ids],"pistols":[ids],"longGuns":[ids],"melee":[ids]}
# week: whole weeks since 1970 of the Monday it began. No player's name, no seed; nothing is sent.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account's folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # Write-PantheonJsonFile

$script:ArchimedeaName = 'archimedea-weeks.jsonl'
$script:ArchimedeaKeep = 208   # two years of both
$script:ArchimedeaUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:ArchimedeaLine = '^\{"week":(\d{1,6}),"kind":"(CT_LAB|CT_HEX)",.*\}$'

function Get-PantheonArchimedeaField {
    # A setup's field: a session read from its file is made of dictionaries, one just read from the log of either.
    param($Setup, [string]$Name)
    if ($Setup -is [System.Collections.IDictionary]) { return $Setup[$Name] }
    if ($null -ne $Setup -and $Setup.PSObject.Properties[$Name]) { return $Setup.$Name }
    return $null
}

function Get-PantheonArchimedeaWeek {
    # The week a time falls in: Archimedea turns on Monday, 00:00 UTC, and 1 January 1970 was a Thursday.
    param([long]$At)
    $monday = 345600000L; $week = 604800000L
    return [long][Math]::Floor(($At - $monday) / $week)
}

function Read-PantheonArchimedeaLines {
    # The file's good lines, oldest first. (A file that is there and cannot be read throws, and is left as it is.)
    param([string]$Path)
    if (-not [IO.File]::Exists($Path)) { return @() }
    return @([IO.File]::ReadAllLines($Path, $script:ArchimedeaUtf8) | Where-Object { $_ -match $script:ArchimedeaLine })
}

function Save-PantheonArchimedeaWeeks {
    # Puts setups in an account's file, one a week and kind: the first stays, as the game writes the same one again after a
    # restart. Gives how many were added; the file is written only when some were.
    param($Settings, [string]$Key, $Setups, [int]$Keep = $script:ArchimedeaKeep)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return 0 }
    $new = @($Setups | Where-Object { $_ })
    if (-not $new.Count) { return 0 }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:ArchimedeaName -Key $Key
    $byWeek = @{}
    foreach ($line in @(Read-PantheonArchimedeaLines -Path $path)) { $m = [regex]::Match($line, $script:ArchimedeaLine); $byWeek[('{0:D6}|{1}' -f [int]$m.Groups[1].Value, $m.Groups[2].Value)] = $line }
    $added = 0
    foreach ($s in $new) {
        $kind = [string](Get-PantheonArchimedeaField $s 'kind'); $at = [long](Get-PantheonArchimedeaField $s 'at')
        if ($kind -notmatch '^CT_(LAB|HEX)$' -or $at -le 0) { continue }
        $week = Get-PantheonArchimedeaWeek -At $at; $id = '{0:D6}|{1}' -f [int]$week, $kind
        if ($byWeek.ContainsKey($id)) { continue }
        $row = [ordered]@{ week = $week; kind = $kind; at = $at }
        foreach ($n in 'buffs', 'suits', 'pistols', 'longGuns', 'melee') {
            $row[$n] = [string[]]@(@(Get-PantheonArchimedeaField $s $n) | ForEach-Object { [string]$_ } | Where-Object { $_ -match '^[A-Za-z0-9_/]{1,200}$' } | Select-Object -First 4)
        }
        $byWeek[$id] = ConvertTo-Json -InputObject $row -Compress -Depth 3; $added++
    }
    if (-not $added) { return 0 }
    $lines = @($byWeek.Keys | Sort-Object | ForEach-Object { $byWeek[$_] } | Select-Object -Last $Keep)
    Write-PantheonJsonFile -Path $path -Json (($lines -join "`n") + "`n")
    return $added
}

function Get-PantheonArchimedeaWeeksJson {
    # An account's kept weeks as a JSON list, oldest first; '[]' when it has none.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '[]' }
    return '[' + (@(Read-PantheonArchimedeaLines -Path (Get-PantheonAccountStorePath -Settings $Settings -Name $script:ArchimedeaName -Key $Key)) -join ',') + ']'
}

Export-ModuleMember -Function Save-PantheonArchimedeaWeeks, Get-PantheonArchimedeaWeeksJson
