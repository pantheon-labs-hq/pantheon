<#
.SYNOPSIS
    Reads the dev build's EE.log watcher (helper\Pantheon.LogWatch.psm1): its feed since this reader's last look, or its
    types, lexicon and situations.
.EXAMPLE
    .\tools\Read-PantheonLogWatch.ps1 -Reader claude              # what happened since the last look (and moves the mark)
    .\tools\Read-PantheonLogWatch.ps1 -Reader claude -Peek        # the same without moving the mark
    .\tools\Read-PantheonLogWatch.ps1 -Unknown 30                 # the 30 commonest types nothing reads
    .\tools\Read-PantheonLogWatch.ps1 -Lexicon node               # the log's words of one category, with their meanings
    .\tools\Read-PantheonLogWatch.ps1 -Situations                 # the kinds of moment filed, newest first
    .\tools\Read-PantheonLogWatch.ps1 -Situation boss             # the latest situation file whose kind starts so
#>
param(
    [string]$Reader = 'claude',
    [switch]$Peek,
    [int]$Max = 200,
    [int]$Unknown = 0,
    [string]$Lexicon,
    [switch]$Situations,
    [string]$Situation,
    [string]$Root = $(if ($env:PANTHEON_HOME) { Join-Path $env:PANTHEON_HOME 'dev-logwatch' } else { Join-Path $env:LOCALAPPDATA 'Pantheon\dev-logwatch' })
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Root)) { Write-Output "No watcher folder at $Root (the dev build writes it once it runs)."; return }
function Read-Json([string]$Path) { Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json }
$when = { param([long]$ms) [DateTimeOffset]::FromUnixTimeMilliseconds($ms).ToLocalTime().ToString('HH:mm:ss') }

if ($Unknown -gt 0) {
    $j = Read-Json (Join-Path $Root 'types.json')
    @($j.types | Where-Object { $_.status -in 'unknown', 'miss', 'watch' } | Sort-Object { -[long]$_.count } | Select-Object -First $Unknown) | ForEach-Object {
        "{0,7} {1,-7} {2}" -f $_.count, $_.status, $_.type
        "        e.g. $($_.example)"
    }
    return
}
if ($Lexicon) {
    $j = Read-Json (Join-Path $Root 'lexicon.json')
    @($j.terms | Where-Object { $_.category -like $Lexicon }) | ForEach-Object {
        "{0,7} {1,-40} {2}{3}" -f $_.count, $_.term, $_.meaning, $(if (@($_.scripts).Count) { "   [" + (@($_.scripts) -join ', ') + "]" } else { '' })
    }
    return
}
if ($Situations) {
    $ip = Join-Path $Root 'situations\index.json'
    if (-not (Test-Path -LiteralPath $ip)) { Write-Output 'No situations filed yet.'; return }
    $j = Read-Json $ip
    @($j.PSObject.Properties | Sort-Object { -[long]$_.Value.last }) | ForEach-Object { "{0,4}x {1,-50} last {2}  {3}" -f $_.Value.count, $_.Name, (& $when $_.Value.last), (@($_.Value.texts)[-1]) }
    return
}
if ($Situation) {
    $ip = Join-Path $Root 'situations\index.json'
    $j = Read-Json $ip
    $p = @($j.PSObject.Properties | Where-Object { $_.Name -like "$Situation*" } | Sort-Object { -[long]$_.Value.last }) | Select-Object -First 1
    if (-not $p) { Write-Output "No situation starts with $Situation."; return }
    $f = Join-Path (Join-Path $Root ('situations\' + ($p.Name -replace '/', '\'))) (@($p.Value.files)[-1])
    Get-Content -LiteralPath $f -Encoding UTF8
    return
}

# The feed since this reader's mark.
$fp = Join-Path $Root 'feed.jsonl'
if (-not (Test-Path -LiteralPath $fp)) { Write-Output 'The feed is empty.'; return }
$rp = Join-Path $Root 'readers.json'
$marks = @{}
if (Test-Path -LiteralPath $rp) { (Read-Json $rp).PSObject.Properties | ForEach-Object { $marks[$_.Name] = [long]$_.Value } }
$mark = $(if ($marks.ContainsKey($Reader)) { $marks[$Reader] } else { [long]0 })
$lines = @()
$old = Join-Path $Root 'feed.1.jsonl'
if ((Test-Path -LiteralPath $old) -and $mark -gt 0) { $lines += @(Get-Content -LiteralPath $old -Encoding UTF8) }
$lines += @(Get-Content -LiteralPath $fp -Encoding UTF8)
$new = @($lines | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { [long]$_.seq -gt $mark })
if (-not $new.Count) { Write-Output "Nothing new since $Reader's last look (entry $mark)."; return }
$shown = $new
if ($new.Count -gt $Max) { Write-Output "($($new.Count - $Max) older entries skipped; -Max to see more)"; $shown = $new[($new.Count - $Max)..($new.Count - 1)] }
foreach ($e in $shown) {
    $extra = ''
    if ($e.kind -in 'unknown', 'miss' -and $e.PSObject.Properties['data']) { $extra = "`n           $($e.data.type)" }
    "{0,5} {1} {2,-8} {3}{4}" -f $e.seq, (& $when ([long]$e.at)), $e.kind, $e.text, $extra
}
if (-not $Peek) {
    $marks[$Reader] = [long]$new[-1].seq
    $doc = [ordered]@{}; foreach ($k in $marks.Keys) { $doc[$k] = $marks[$k] }
    [IO.File]::WriteAllText($rp, ($doc | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
}
