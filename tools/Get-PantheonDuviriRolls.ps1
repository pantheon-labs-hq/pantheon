# Pantheon Duviri Cave rolls (2026-12-16, developer only): lists the rolls the dev helper's recorder kept
# (tools\Pantheon.DuviriRolls.psm1), reads them from the older logs the watcher mirrored, or writes them out for study.
#
# Usage: powershell.exe -NoProfile -File tools\Get-PantheonDuviriRolls.ps1 [-Import] [-Csv <file>] [-DataRoot <folder>]
#   (nothing)  one line per roll kept: its time, Spiral, mood, whether the seed is the formula's, and the 13 picks
#   -Import    reads the packed logs of earlier launches (<data>\dev-logwatch\eelog\*.log.gz) for rolls not kept yet;
#              these have no account copy (the account at the time is not known). The launch being played is left to
#              the helper, which keeps its rolls with the account.
#   -Csv       one row per pick: roll time, Spiral, seed, mood, generated anew, pick order, slot, category, owned,
#              path, name, and the account's own Duviri seed and runs done when known.
# Local only: the rolls are under the data folder, never in the repository.

param([switch]$Import, [string]$Csv = '', [string]$DataRoot = (Join-Path $env:LOCALAPPDATA 'Pantheon'))

$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Pantheon.DuviriRolls.psm1') -Force -DisableNameChecking
$watchRoot = Join-Path $DataRoot 'dev-logwatch'
$rollRoot = Join-Path $watchRoot 'duviri'

if ($Import) {
    $recorder = New-PantheonDuviriRecorder -Root $rollRoot
    # Names from the newest game data the helper fetched.
    $rawDir = @(Get-ChildItem -LiteralPath (Join-Path $DataRoot 'gamedata') -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc | Select-Object -Last 1 | ForEach-Object { Join-Path $_.FullName 'raw' })
    $itemNames = @{}
    if ($rawDir.Count) {
        foreach ($pair in @(@('ExportWeapons.json', 'ExportWeapons'), @('ExportWarframes.json', 'ExportWarframes'))) {
            $exportPath = Join-Path $rawDir[0] $pair[0]
            if (Test-Path -LiteralPath $exportPath) { foreach ($it in @((Get-Content -LiteralPath $exportPath -Raw -Encoding UTF8 | ConvertFrom-Json).($pair[1]))) { if ($it.uniqueName -and $it.name) { $itemNames[[string]$it.uniqueName] = ([string]$it.name).Trim() } } }
        }
    }
    Set-PantheonDuviriNames -Rec $recorder -Names $itemNames
    $packed = @(Get-ChildItem -LiteralPath (Join-Path $watchRoot 'eelog') -Filter '*.log.gz' -ErrorAction SilentlyContinue | Sort-Object Name)
    $added = 0
    foreach ($file in $packed) {
        $inStream = [IO.File]::OpenRead($file.FullName)
        try {
            $gz = New-Object IO.Compression.GZipStream($inStream, [IO.Compression.CompressionMode]::Decompress)
            $reader = New-Object IO.StreamReader($gz, [Text.Encoding]::UTF8)
            $logText = $reader.ReadToEnd(); $reader.Dispose()
        } finally { $inStream.Dispose() }
        $recorder.startMs = 0; $recorder.block = $null; $recorder.before.Clear()
        $got = @(Add-PantheonDuviriRollLines -Rec $recorder -Lines ($logText -split "`r?`n") -Source $file.Name -NoAccount)
        $added += $got.Count
        Write-Output ("{0}: {1} new roll(s)" -f $file.Name, $got.Count)
    }
    Write-Output "$added roll(s) added from $($packed.Count) older log(s)."
}

$rollFile = Join-Path $rollRoot 'rolls.jsonl'
if (-not (Test-Path -LiteralPath $rollFile)) { Write-Output 'No rolls kept yet.'; return }
$rolls = @([IO.File]::ReadAllLines($rollFile) | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json } | Sort-Object { [long]$_.at })

if ($Csv) {
    $rows = foreach ($roll in $rolls) {
        foreach ($pick in @($roll.picks)) {
            [pscustomobject][ordered]@{
                at = $roll.atUtc; spiral = $roll.spiral; seed = $roll.seed; seedMatchesFormula = $roll.seedMatchesFormula; mood = $roll.mood
                generatedAnew = $roll.generatedAnew; order = $pick.order; slot = $pick.slot; category = $pick.category; owned = $pick.owned
                path = $pick.path; name = $pick.name; source = $roll.source
                accountDuviriSeed = $(if ($roll.account) { $roll.account.duviriSeed } else { '' }); accountRuns = $(if ($roll.account) { $roll.account.numCompletions } else { '' })
            }
        }
    }
    $rows | Export-Csv -LiteralPath ([IO.Path]::GetFullPath($Csv)) -NoTypeInformation -Encoding UTF8
    Write-Output "$(@($rows).Count) picks from $($rolls.Count) rolls written to $Csv"
    return
}

foreach ($roll in $rolls) {
    $accountNote = $(if ($roll.account) { " [account: runs $($roll.account.numCompletions), $($roll.account.ownedFile)]" } else { '' })
    Write-Output ("{0}  {1}{2}" -f $roll.atUtc, (Format-PantheonDuviriRoll -Roll $roll), $accountNote)
}
Write-Output "$($rolls.Count) roll(s) kept in $rollFile"
