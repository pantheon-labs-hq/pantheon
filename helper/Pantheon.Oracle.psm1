# Pantheon live extras: invasion mission types and the open-world bounties (session s48; Windows PowerShell 5.1).
#
# What it does: says which two missions each side of a running invasion asks for, and which bounties the Zariman,
# the Cavia (Entrati Lab) and the Hex offer right now. Digital Extremes' public world state has neither; the
# community site browse.wf (open source, MIT, Calamity, Inc.) works both out on its "oracle" service:
#   https://oracle.browse.wf/invasions      { activation, expiry (unix seconds), invasions: [{ id, node, ally, allyPay, missions }] }
#   https://oracle.browse.wf/bounty-cycle   { expiry (unix ms), rot, vaultRot, zarimanFaction, bounties: { <syndicate>: [{ node, challenge, ally }] } }
# The service states no terms or limits, so this is opt-in: nothing is asked until the player switches "live
# extras" on (settings.json, liveExtras; 'off' by default).
# What it sends: with the setting on, one plain request per answer, client name "Pantheon", nothing about the player:
# invasions at most every 10 minutes, bounties when the kept answer's own end has passed (and at most every 10
# minutes); a failed try is not repeated for 10 minutes. Every outside request is logged (logs\requests.jsonl).
# What it refuses: an answer over 256 KB or not in the shape above. Only fields of the expected shape are kept
# (ids, node codes, faction codes, mission words, game paths, small counts); anything else is dropped.
# Tests: PANTHEON_ORACLE points at a folder with made-up invasions.json and bounty-cycle.json; 'off' never asks.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

Import-Module (Join-Path $PSScriptRoot 'Pantheon.SourceDown.psm1') -Force   # (perf pass 3) a source that does not answer is left alone
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:OracleUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:OracleMaxBytes = 256KB
$script:OracleEveryMs = 600000L
$script:OracleTried = @{}
# (perf pass 3, 2026-12-18) Both answers come from one host, asked on the helper's thread when the page asks. With
# browse.wf not answering the page waited 20 s for the invasions and 20 s more for the bounties, and every other
# answer to the page waited behind it. Now the wait is 10 s (each answer is a few KB), and a host that did not answer
# is asked for neither answer for ten minutes (Pantheon.SourceDown); the kept answers are given meanwhile.
$script:OracleDown = @{}
$script:OracleTimeoutSec = 10
# (2026-12-26) Those 10 s still held every other answer and the live overlay (seen in a played session: 10.5 s without a
# look). With -Background the helper asks on a thread of its own: the kept answer is given at once with asking = true,
# and the page asks again a little later. Everything else (the ten minutes, the check of the answer) stays here.
$script:OracleJobs = @{}
$script:OracleFiles = @{ invasions = 'invasions'; bounties = 'bounty-cycle' }
$script:OracleNode = '^[A-Za-z]{3,20}Node\d{1,4}$'
$script:OracleFaction = '^FC_[A-Z_]{2,24}$'
$script:OraclePath = '^/Lotus/[A-Za-z0-9/_]{3,160}$'
$script:OracleSyndicates = @('ZarimanSyndicate', 'EntratiLabSyndicate', 'HexSyndicate')

function Get-PantheonOracleSource {
    $base = $env:PANTHEON_ORACLE
    if (-not $base) { $base = 'https://oracle.browse.wf' }
    if ($base -eq 'off') { return $null }
    return $base
}

function Write-PantheonOracleLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:OracleUtf8)
    } catch { }
}

function Get-PantheonOracleProp {
    param($Object, [string]$Name)
    if ($null -eq $Object -or $Object -is [string] -or $Object -is [ValueType]) { return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function ConvertTo-PantheonOracleInvasions {
    # The checked rows of an /invasions answer: @{ rows = @(@{ id; node; ally; missions; pay }); expiresAt (unix ms) }.
    param($Parsed)
    $list = Get-PantheonOracleProp $Parsed 'invasions'
    if ($null -eq $list -or $list -is [string]) { throw 'The answer has no invasions list' }
    $rows = @()
    foreach ($x in @($list | Select-Object -First 80)) {
        $id = [string](Get-PantheonOracleProp $x 'id'); $node = [string](Get-PantheonOracleProp $x 'node'); $ally = [string](Get-PantheonOracleProp $x 'ally')
        if ($id -notmatch '^[0-9a-fA-F]{24}$' -or $node -notmatch $script:OracleNode -or $ally -notmatch $script:OracleFaction) { continue }
        $missions = @(@(Get-PantheonOracleProp $x 'missions') | Where-Object { $_ -is [string] -and $_ -match '^[A-Za-z][A-Za-z ]{1,30}$' } | Select-Object -First 4)
        $pay = @()
        foreach ($p in @(@(Get-PantheonOracleProp $x 'allyPay') | Where-Object { $_ } | Select-Object -First 4)) {
            $item = [string](Get-PantheonOracleProp $p 'ItemType'); $count = [string](Get-PantheonOracleProp $p 'ItemCount')
            if ($item -match $script:OraclePath -and $count -match '^\d{1,7}$') { $pay += [ordered]@{ item = $item; count = [int]$count } }
        }
        $rows += [ordered]@{ id = $id.ToLowerInvariant(); node = $node; ally = $ally; missions = @($missions); pay = @($pay) }
    }
    $expiry = [string](Get-PantheonOracleProp $Parsed 'expiry')
    return @{ rows = @($rows); expiresAt = $(if ($expiry -match '^\d{9,11}$') { [long]$expiry * 1000 } else { 0L }) }
}

function ConvertTo-PantheonOracleBounties {
    # The checked parts of a /bounty-cycle answer: @{ data = @{ rot; vaultRot; zarimanFaction; bounties = @{ tag = @(@{ node; challenge; ally }) } }; expiresAt }.
    param($Parsed)
    $b = Get-PantheonOracleProp $Parsed 'bounties'
    if ($null -eq $b -or $b -is [string]) { throw 'The answer has no bounties' }
    $out = [ordered]@{}
    foreach ($tag in $script:OracleSyndicates) {
        $rows = @()
        foreach ($x in @(@(Get-PantheonOracleProp $b $tag) | Where-Object { $_ } | Select-Object -First 12)) {
            $node = [string](Get-PantheonOracleProp $x 'node'); $challenge = [string](Get-PantheonOracleProp $x 'challenge'); $ally = [string](Get-PantheonOracleProp $x 'ally')
            if ($node -notmatch $script:OracleNode -or $challenge -notmatch $script:OraclePath) { continue }
            $rows += [ordered]@{ node = $node; challenge = $challenge; ally = $(if ($ally -match $script:OraclePath) { $ally } else { '' }) }
        }
        $out[$tag] = @($rows)
    }
    $letter = { param($v) if ([string]$v -match '^[A-Z]$') { [string]$v } else { '' } }
    $faction = [string](Get-PantheonOracleProp $Parsed 'zarimanFaction')
    $expiry = [string](Get-PantheonOracleProp $Parsed 'expiry')
    return @{ data = [ordered]@{ rot = (& $letter (Get-PantheonOracleProp $Parsed 'rot')); vaultRot = (& $letter (Get-PantheonOracleProp $Parsed 'vaultRot'))
            zarimanFaction = $(if ($faction -match $script:OracleFaction) { $faction } else { '' }); bounties = $out }
        expiresAt = $(if ($expiry -match '^\d{12,14}$') { [long]$expiry } else { 0L }) }
}

function Start-PantheonOracleFetch {
    # The outside request alone, on a thread of its own: @{ Shell; Handle; Box = @{ raw; error } }.
    param([string]$Source, [int]$TimeoutSec)
    $box = [hashtable]::Synchronized(@{ raw = $null; error = $null })
    $shell = [powershell]::Create()
    [void]$shell.AddScript({
        param($Reader, $Source, $TimeoutSec, $MaxBytes, $Box)
        try { Import-Module $Reader; $Box.raw = (Invoke-PantheonWebRead -Uri $Source -TimeoutSec $TimeoutSec -UserAgent 'Pantheon' -MaxBytes $MaxBytes).RawContentStream.ToArray() } catch { $Box.error = $_.Exception }
    }).AddArgument((Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')).AddArgument($Source).AddArgument($TimeoutSec).AddArgument($script:OracleMaxBytes).AddArgument($box)
    return @{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; At = 0L }
}

function Stop-PantheonOracleFetch {
    # At the helper's stop: a request still running is told to end, without waiting for it.
    foreach ($j in @($script:OracleJobs.Values)) { try { if ($j.Handle.IsCompleted) { $j.Shell.Dispose() } else { [void]$j.Shell.BeginStop($null, $null) } } catch { } }
    $script:OracleJobs.Clear()
}

function Update-PantheonOracle {
    # Asks for one answer when the kept one is missing or due. Returns @{ kept (the kept record or $null); problem }.
    # The kept record: <data>\oracle\<key>.json = { fetchedAt; expiresAt; data }. -Background: never waits for the web;
    # asking = $true while the request runs, and the next call takes its answer.
    param($Settings, [string]$Key, [long]$NowMs, [switch]$Background)
    $root = Join-Path $Settings.DataRoot 'oracle'
    $path = Join-Path $root ($Key + '.json')
    $kept = $null
    if (Test-Path -LiteralPath $path) { try { $kept = [System.IO.File]::ReadAllText($path, $script:OracleUtf8) | ConvertFrom-Json } catch { $kept = $null } }
    $base = Get-PantheonOracleSource
    if (-not $base) { return @{ kept = $kept; problem = '' } }
    $job = $script:OracleJobs[$Key]
    if ($job -and -not $job.Handle.IsCompleted) { return @{ kept = $kept; problem = ''; asking = $true } }
    # An answer nobody came for in ten minutes (the page was closed) is old: it is dropped and asked again.
    if ($job -and ($NowMs - $job.At) -ge $script:OracleEveryMs) { [void]$script:OracleJobs.Remove($Key); try { $job.Shell.Dispose() } catch { }; $job = $null }
    if ($kept -and -not $job) {
        $age = $NowMs - [long]$kept.fetchedAt
        $due = $(if ($Key -eq 'bounties' -and [long]$kept.expiresAt -gt 0) { $NowMs -ge [long]$kept.expiresAt } else { $true })
        if ($age -lt $script:OracleEveryMs -or -not $due) { return @{ kept = $kept; problem = '' } }
    }
    $isWeb = ($base -match '^https?://')
    $name = $script:OracleFiles[$Key]
    $source = $(if ($isWeb) { $base.TrimEnd('/') + '/' + $name } else { Join-Path $base ($name + '.json') })
    $down = $(if ($job) { '' } else { Get-PantheonSourceDownWords -Book $script:OracleDown -Source $source -NowMs $NowMs -Name 'browse.wf' })
    if ($down) { return @{ kept = $kept; problem = $down } }
    if (-not $job -and $script:OracleTried.ContainsKey($Key) -and ($NowMs - $script:OracleTried[$Key]) -lt $script:OracleEveryMs) { return @{ kept = $kept; problem = 'The last try failed; trying again within ten minutes' } }
    if (-not $job) {
        $script:OracleTried[$Key] = $NowMs
        if ($Background -and $isWeb) { $script:OracleJobs[$Key] = Start-PantheonOracleFetch -Source $source -TimeoutSec $script:OracleTimeoutSec; $script:OracleJobs[$Key].At = $NowMs; return @{ kept = $kept; problem = ''; asking = $true } }
    } else { [void]$script:OracleJobs.Remove($Key); try { $job.Shell.Dispose() } catch { } }
    $problem = ''; $bytes = 0L; $made = $null; $noAnswer = $false
    try {
        if ($job) {
            if ($job.Box.error) { throw $job.Box.error }
            if ($null -eq $job.Box.raw) { throw 'The request ended without an answer' }
            $raw = [byte[]]$job.Box.raw
        } elseif ($isWeb) {
            $answer = Invoke-PantheonWebRead -Uri $source -TimeoutSec $script:OracleTimeoutSec -UserAgent 'Pantheon' -MaxBytes $script:OracleMaxBytes
            $raw = $answer.RawContentStream.ToArray()
        } else {
            if ((Get-Item -LiteralPath $source).Length -gt $script:OracleMaxBytes) { throw 'The answer is too large' }
            $raw = [System.IO.File]::ReadAllBytes($source)
        }
        $bytes = $raw.Length
        if ($bytes -gt $script:OracleMaxBytes) { throw 'The answer is too large' }
        $parsed = $script:OracleUtf8.GetString($raw) | ConvertFrom-Json
        if ($Key -eq 'invasions') { $c = ConvertTo-PantheonOracleInvasions -Parsed $parsed; $made = [ordered]@{ fetchedAt = $NowMs; expiresAt = [long]$c.expiresAt; data = @($c.rows) } }
        else { $c = ConvertTo-PantheonOracleBounties -Parsed $parsed; $made = [ordered]@{ fetchedAt = $NowMs; expiresAt = [long]$c.expiresAt; data = $c.data } }
    } catch { $problem = $_.Exception.Message; $noAnswer = Test-PantheonSourceNoAnswer -Exception $_.Exception }
    Write-PantheonOracleLog -Settings $Settings -Url $(if ($isWeb) { $source } else { 'file' }) -Ok (-not $problem) -Bytes $bytes -Problem $problem
    if ($problem -and $noAnswer) {
        Set-PantheonSourceDown -Book $script:OracleDown -Source $source -NowMs $NowMs
        return @{ kept = $kept; problem = ('browse.wf did not answer (' + $problem + '); Pantheon asks again in 10 minutes') }
    }
    if ($problem) { return @{ kept = $kept; problem = $problem } }
    Clear-PantheonSourceDown -Book $script:OracleDown -Source $source
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    [System.IO.File]::WriteAllText($path + '.part', ($made | ConvertTo-Json -Depth 8 -Compress), $script:OracleUtf8)
    Move-PantheonFileOver -From ($path + '.part') -To $path
    [void]$script:OracleTried.Remove($Key)
    return @{ kept = ([System.IO.File]::ReadAllText($path, $script:OracleUtf8) | ConvertFrom-Json); problem = '' }
}

function Get-PantheonOracle {
    # What the page's tabs add: @{ setting; invasions = @(...); bounties = @{...} or $null; fetchedAt; problem; credit }.
    # With the setting off nothing is asked and nothing kept is shown.
    # asking: a request runs on its own thread (-Background); ask again in a moment.
    param($Settings, [long]$NowMs, [string]$Setting, [switch]$Background)
    if ($Setting -ne 'on') { return [ordered]@{ setting = 'off'; invasions = @(); bounties = $null; fetchedAt = [ordered]@{ invasions = 0L; bounties = 0L }; problem = ''; credit = 'browse.wf'; asking = $false } }
    $i = Update-PantheonOracle -Settings $Settings -Key 'invasions' -NowMs $NowMs -Background:$Background
    $b = Update-PantheonOracle -Settings $Settings -Key 'bounties' -NowMs $NowMs -Background:$Background
    # An answer is shown for an hour past its fetch at most: older than that, it says nothing about now.
    $fresh = { param($k) $k -and ($NowMs - [long]$k.fetchedAt) -lt 3600000L }
    $rows = @(); if (& $fresh $i.kept) { $rows = @($i.kept.data) }
    $bounties = $null
    if ($b.kept -and ([long]$b.kept.expiresAt -le 0 -or [long]$b.kept.expiresAt -gt $NowMs) -and (& $fresh $b.kept)) {
        $bounties = [ordered]@{ to = [long]$b.kept.expiresAt; rot = [string]$b.kept.data.rot; vaultRot = [string]$b.kept.data.vaultRot; zarimanFaction = [string]$b.kept.data.zarimanFaction; bounties = $b.kept.data.bounties }
    }
    return [ordered]@{ setting = 'on'; invasions = @($rows); bounties = $bounties
        fetchedAt = [ordered]@{ invasions = $(if ($i.kept) { [long]$i.kept.fetchedAt } else { 0L }); bounties = $(if ($b.kept) { [long]$b.kept.fetchedAt } else { 0L }) }
        problem = [string]$(if ($i.problem) { $i.problem } else { $b.problem }); credit = 'browse.wf'; asking = [bool]($i['asking'] -or $b['asking']) }
}

Export-ModuleMember -Function Get-PantheonOracle, Update-PantheonOracle, Stop-PantheonOracleFetch
