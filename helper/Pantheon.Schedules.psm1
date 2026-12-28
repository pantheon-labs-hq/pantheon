# Pantheon schedules: arbitrations and Steel Path incursions (session s47; Windows PowerShell 5.1).
#
# What it does: says which arbitration is on this hour (and the next two) and which six Steel Path incursions are
# on today. Digital Extremes' public world state has neither; the community site browse.wf (open source, MIT,
# Calamity, Inc.) publishes both as plain schedule files worked out years ahead, and asks only to be credited:
#   arbys.txt          one row an hour:  <unix seconds>,<node id>
#   sp-incursions.txt  one row a day:    <unix seconds>;<six node ids, comma-separated>
# What it sends: one plain request per file to https://browse.wf, when the kept copy (<data>\schedules) is missing
# or older than seven days; a failed fetch is tried again after an hour. Nothing about the player is sent. Every
# outside request is logged (logs\requests.jsonl).
# What it refuses: a file over 4 MB, and every line that is not exactly a time and node ids in the shape above (the
# kept copy holds the checked lines only); a file with no usable line is not kept.
# Tests: PANTHEON_SCHEDULES points at a folder of made-up files; 'off' fetches nothing and uses what is kept.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

Import-Module (Join-Path $PSScriptRoot 'Pantheon.SourceDown.psm1') -Force   # (perf pass 3) a source that does not answer is left alone
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:SchedUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:SchedMaxBytes = 4MB
$script:SchedKeepMs = 7L * 86400000
$script:SchedRetryMs = 3600000L
$script:SchedTried = @{}
# (perf pass 3, 2026-12-18) Both files come from one host, fetched on the helper's thread when the page asks. With
# browse.wf not answering the page waited 30 s for one file and 30 s more for the other, and every other answer to
# the page waited behind it. Now the wait for the answer to begin is 15 s (the time limit is for the answer's
# beginning; the file itself may take longer), and a host that did not answer is asked for neither file for ten
# minutes (Pantheon.SourceDown); the kept files are used meanwhile, and the page is told.
$script:SchedDown = @{}
$script:SchedTimeoutSec = 15
$script:SchedLines = @{}
$script:SchedFiles = @{
    arbitrations = @{ name = 'arbys.txt'; pattern = '^\d{9,11},[A-Za-z]{3,20}Node\d{1,4}$'; step = 3600L }
    incursions   = @{ name = 'sp-incursions.txt'; pattern = '^\d{9,11};[A-Za-z]{3,20}Node\d{1,4}(,[A-Za-z]{3,20}Node\d{1,4}){0,11}$'; step = 86400L }
}

function Get-PantheonScheduleSource {
    $base = $env:PANTHEON_SCHEDULES
    if (-not $base) { $base = 'https://browse.wf' }
    if ($base -eq 'off') { return $null }
    return $base
}

function Write-PantheonScheduleLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:SchedUtf8)
    } catch { }
}

function Update-PantheonSchedule {
    # Fetches one schedule file when the kept copy is missing or old. Returns @{ at; problem }: when the kept copy
    # was fetched (0: there is none) and why the last try failed ('' when it did not).
    param($Settings, [string]$Key, [long]$NowMs)
    $def = $script:SchedFiles[$Key]
    $root = Join-Path $Settings.DataRoot 'schedules'
    $path = Join-Path $root $def.name
    $metaPath = $path + '.json'
    $at = 0L
    if ((Test-Path -LiteralPath $path) -and (Test-Path -LiteralPath $metaPath)) {
        try { $at = [long]([System.IO.File]::ReadAllText($metaPath, $script:SchedUtf8) | ConvertFrom-Json).fetchedAt } catch { $at = 0L }
    }
    $base = Get-PantheonScheduleSource
    if (-not $base -or ($at -gt 0 -and ($NowMs - $at) -lt $script:SchedKeepMs)) { return @{ at = $at; problem = '' } }
    $isWeb = ($base -match '^https?://')
    $source = $(if ($isWeb) { $base.TrimEnd('/') + '/' + $def.name } else { Join-Path $base $def.name })
    $down = Get-PantheonSourceDownWords -Book $script:SchedDown -Source $source -NowMs $NowMs -Name 'browse.wf'
    if ($down) { return @{ at = $at; problem = $down } }
    if ($script:SchedTried.ContainsKey($Key) -and ($NowMs - $script:SchedTried[$Key]) -lt $script:SchedRetryMs) { return @{ at = $at; problem = 'The last try failed; trying again within the hour' } }
    $script:SchedTried[$Key] = $NowMs
    $problem = ''; $bytes = 0L; $kept = New-Object System.Collections.Generic.List[string]; $noAnswer = $false
    try {
        if ($isWeb) {
            $answer = Invoke-PantheonWebRead -Uri $source -TimeoutSec $script:SchedTimeoutSec -UserAgent 'Pantheon' -MaxBytes $script:SchedMaxBytes
            $raw = $answer.RawContentStream.ToArray()
        } else {
            # (2026-12-20, soak) A file source that is not there is said so plainly (Get-Item wrote its own error to the
            # helper's error output, then the read failed anyway).
            if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw 'The schedule file is not there' }
            if ((Get-Item -LiteralPath $source).Length -gt $script:SchedMaxBytes) { throw 'The file is too large' }
            $raw = [System.IO.File]::ReadAllBytes($source)
        }
        $bytes = $raw.Length
        if ($bytes -gt $script:SchedMaxBytes) { throw 'The file is too large' }
        $pattern = [regex]$def.pattern
        foreach ($line in ($script:SchedUtf8.GetString($raw) -split "`n")) {
            $t = $line.Trim()
            if ($t -and $pattern.IsMatch($t)) { $kept.Add($t) }
        }
        if ($kept.Count -lt 1) { throw 'No usable line in the file' }
    } catch { $problem = $_.Exception.Message; $noAnswer = Test-PantheonSourceNoAnswer -Exception $_.Exception }
    Write-PantheonScheduleLog -Settings $Settings -Url $(if ($isWeb) { $source } else { 'file' }) -Ok (-not $problem) -Bytes $bytes -Problem $problem
    if ($problem -and $noAnswer) {
        Set-PantheonSourceDown -Book $script:SchedDown -Source $source -NowMs $NowMs
        return @{ at = $at; problem = ('browse.wf did not answer (' + $problem + '); Pantheon asks again within the hour') }
    }
    if ($problem) { return @{ at = $at; problem = $problem } }
    Clear-PantheonSourceDown -Book $script:SchedDown -Source $source
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    # (2026-12-25) A part file of its own for each fetch: the alerts' background job may fetch while the page does.
    $part = $path + '.' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.part'
    [System.IO.File]::WriteAllText($part, (($kept -join "`n") + "`n"), $script:SchedUtf8)
    Move-PantheonFileOver -From $part -To $path
    [System.IO.File]::WriteAllText($metaPath, ([ordered]@{ fetchedAt = $NowMs; lines = $kept.Count } | ConvertTo-Json -Compress), $script:SchedUtf8)
    [void]$script:SchedTried.Remove($Key)
    [void]$script:SchedLines.Remove($Key)
    return @{ at = $NowMs; problem = '' }
}

function Get-PantheonScheduleRows {
    # The rows of one kept schedule whose time is $FromSec, $FromSec + step, ... ($Count of them), as
    # @{ at (unix ms); nodes }. The files run in even steps, so the row is found by its place; a row whose own time
    # says otherwise is looked for by its time instead.
    param($Settings, [string]$Key, [long]$FromSec, [int]$Count)
    $def = $script:SchedFiles[$Key]
    $path = Join-Path (Join-Path $Settings.DataRoot 'schedules') $def.name
    if (-not (Test-Path -LiteralPath $path)) { return @() }
    $stamp = (Get-Item -LiteralPath $path).LastWriteTimeUtc.Ticks
    if (-not $script:SchedLines.ContainsKey($Key) -or $script:SchedLines[$Key].stamp -ne $stamp) {
        $script:SchedLines[$Key] = @{ stamp = $stamp; lines = [System.IO.File]::ReadAllLines($path, $script:SchedUtf8) }
    }
    $lines = $script:SchedLines[$Key].lines
    if ($lines.Length -lt 1) { return @() }
    $pattern = [regex]$def.pattern
    $timeOf = { param($i) if ($i -lt 0 -or $i -ge $lines.Length -or -not $pattern.IsMatch($lines[$i])) { return -1L }; return [long](($lines[$i] -split '[,;]', 2)[0]) }
    $first = & $timeOf 0
    if ($first -lt 0) { return @() }
    $rows = @()
    for ($k = 0; $k -lt $Count; $k++) {
        $want = $FromSec + $k * $def.step
        $i = [int][Math]::Floor(($want - $first) / $def.step)
        if ((& $timeOf $i) -ne $want) {
            $i = -1
            for ($j = 0; $j -lt $lines.Length; $j++) { if ($lines[$j].StartsWith([string]$want)) { if ((& $timeOf $j) -eq $want) { $i = $j; break } } }
        }
        if ($i -lt 0) { continue }
        $nodes = @((($lines[$i] -split '[,;]', 2)[1]) -split ',' | Where-Object { $_ } | Select-Object -First 12)
        $rows += [ordered]@{ at = $want * 1000; nodes = @($nodes) }
    }
    return @($rows)
}

function Get-PantheonSchedules {
    # What the page's tabs show: @{ arbitrations = this hour's and the next two (@{ from; to; node });
    # incursions = today's (@{ from; to; nodes }) or $null; fetchedAt; problem; credit }.
    param($Settings, [long]$NowMs)
    $a = Update-PantheonSchedule -Settings $Settings -Key 'arbitrations' -NowMs $NowMs
    $i = Update-PantheonSchedule -Settings $Settings -Key 'incursions' -NowMs $NowMs
    $nowSec = [long][Math]::Floor($NowMs / 1000)
    $hour = $nowSec - ($nowSec % 3600)
    $day = $nowSec - ($nowSec % 86400)
    $arbs = @(Get-PantheonScheduleRows -Settings $Settings -Key 'arbitrations' -FromSec $hour -Count 3 | ForEach-Object { [ordered]@{ from = [long]$_.at; to = [long]$_.at + 3600000; node = [string]$_.nodes[0] } })
    $inc = @(Get-PantheonScheduleRows -Settings $Settings -Key 'incursions' -FromSec $day -Count 1)
    $today = $(if ($inc.Count) { [ordered]@{ from = [long]$inc[0].at; to = [long]$inc[0].at + 86400000; nodes = @($inc[0].nodes) } } else { $null })
    return [ordered]@{ arbitrations = @($arbs); incursions = $today
        fetchedAt = [ordered]@{ arbitrations = [long]$a.at; incursions = [long]$i.at }
        problem = [string]$(if ($a.problem) { $a.problem } else { $i.problem }); credit = 'browse.wf' }
}

function Reset-PantheonScheduleState {
    # Tests: forget what this run remembers (the failed tries, the hosts that did not answer, the lines read).
    $script:SchedTried = @{}
    $script:SchedDown = @{}
    $script:SchedLines = @{}
}

Export-ModuleMember -Function Get-PantheonSchedules, Update-PantheonSchedule, Get-PantheonScheduleRows, Reset-PantheonScheduleState
