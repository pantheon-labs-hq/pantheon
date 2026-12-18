# Pantheon: the Colosseum, the Trainer's lessons and how far each has come (plan 62; the owner, 2026-12-18:
# "Accept proposal": progress only, read-only from the Trainer's folder, a tab in Thoth, shown only where the Trainer
# has been used). Windows PowerShell 5.1.
#
# What it reads: the Trainer's lessons (trainer\curriculum.json, beside the helper) and, for each finished recording,
# the tally in %LOCALAPPDATA%\Pantheon\trainer\<yyyyMMdd-HHmmss>\session.json (or under PANTHEON_HOME): its counts only,
# never a picture, an enemy name or a frame, and nothing is written. A recording without a tally (stopped by a crash)
# is counted as such and left out; the Trainer's own window replays its log, which is not done here.
# What it gives: installed (the Trainer's folder is there), the lessons, and each recording's counts, newest first.
# The page adds them up and counts the lessons (app/js/engine/colosseum.js).

Set-StrictMode -Version 2.0

$script:ColosseumMax = 400          # newest recordings looked at
$script:ColosseumMaxBytes = 4MB     # a larger session.json is skipped
$script:ColosseumCounts = @('barFrames', 'noBarFrames', 'kills', 'killsSure', 'likelyKills', 'fullFights', 'lowFrames', 'greenFrames', 'greenWithDot',
    'namedFrames', 'levelFrames', 'unknownIconFrames', 'armourFrames', 'screenFrames', 'markedFrames', 'numbersFrames', 'mapFrames', 'mapOpens', 'keptFrames', 'skippedFrames')

function Get-PantheonColosseumField {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { if ($Object.Contains($Name)) { return $Object[$Name] }; return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function ConvertTo-PantheonColosseumCounts {
    # A recording's tally (as stored in session.json) -> its counts only: the fields above, colours, buckets, dots, statuses.
    param($Coverage)
    $o = [ordered]@{}
    foreach ($k in $script:ColosseumCounts) { $v = 0; [void][int]::TryParse([string](Get-PantheonColosseumField $Coverage $k), [ref]$v); $o[$k] = [Math]::Max(0, $v) }
    foreach ($group in 'colours', 'dots', 'statuses') {
        $g = Get-PantheonColosseumField $Coverage $group
        $out = [ordered]@{}
        if ($g) {
            $keys = if ($g -is [System.Collections.IDictionary]) { @($g.Keys) } else { @($g.PSObject.Properties | ForEach-Object { $_.Name }) }
            foreach ($k in $keys) {
                if ([string]$k -notmatch '^[A-Za-z][A-Za-z0-9 ]{0,30}$') { continue }
                $v = 0; [void][int]::TryParse([string](Get-PantheonColosseumField $g $k), [ref]$v); $out[[string]$k] = [Math]::Max(0, $v)
            }
        }
        $o[$group] = $out
    }
    $o.buckets = @(@(Get-PantheonColosseumField $Coverage 'buckets') | Select-Object -First 10 | ForEach-Object { $v = 0; [void][int]::TryParse([string]$_, [ref]$v); [Math]::Max(0, $v) })
    return $o
}

function Get-PantheonColosseum {
    # @{ installed; lessons[{ id; title; how; metric; target; perBucket }]; recordings[{ session; startedAt; stoppedAt; counts }]; noTally }
    param($Settings)
    $root = Join-Path $Settings.DataRoot 'trainer'
    $lessons = @()
    $cur = Join-Path (Join-Path $Settings.RepoRoot 'trainer') 'curriculum.json'
    if (Test-Path -LiteralPath $cur -PathType Leaf) {
        try {
            $lessons = @(([System.IO.File]::ReadAllText($cur, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).tasks | Where-Object { $_ -and $_.id -and $_.metric } | ForEach-Object {
                [ordered]@{ id = [string]$_.id; title = [string]$_.title; how = [string](Get-PantheonColosseumField $_ 'how'); metric = [string]$_.metric
                    target = [int](Get-PantheonColosseumField $_ 'target'); perBucket = [int](Get-PantheonColosseumField $_ 'perBucket') } })
        } catch { $lessons = @() }
    }
    if (-not (Test-Path -LiteralPath $root -PathType Container)) { return [ordered]@{ installed = $false; lessons = @($lessons); recordings = @(); noTally = 0 } }
    $out = @(); $noTally = 0
    $dirs = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name -Descending | Select-Object -First $script:ColosseumMax)
    foreach ($d in $dirs) {
        $sj = Join-Path $d.FullName 'session.json'
        $file = Get-Item -LiteralPath $sj -ErrorAction SilentlyContinue
        if (-not $file -or $file.Length -gt $script:ColosseumMaxBytes) { $noTally++; continue }
        try { $info = [System.IO.File]::ReadAllText($sj, [System.Text.Encoding]::UTF8) | ConvertFrom-Json } catch { $noTally++; continue }
        $cov = Get-PantheonColosseumField $info 'coverage'
        if (-not $cov) { $noTally++; continue }
        $started = 0L; [void][long]::TryParse([string](Get-PantheonColosseumField $info 'startedAt'), [ref]$started)
        $stopped = 0L; [void][long]::TryParse([string](Get-PantheonColosseumField $info 'stoppedAt'), [ref]$stopped)
        $out += [ordered]@{ session = $d.Name; startedAt = $started; stoppedAt = $stopped; counts = (ConvertTo-PantheonColosseumCounts $cov) }
    }
    return [ordered]@{ installed = $true; lessons = @($lessons); recordings = @($out); noTally = $noTally }
}

Export-ModuleMember -Function Get-PantheonColosseum, ConvertTo-PantheonColosseumCounts
