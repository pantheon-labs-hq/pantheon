<#
Checks that a log which only grew by lines no reader uses is not read again for the session records (2026-12-27), and that
every other growth is (helper/Pantheon.EeLog.psm1: Test-PantheonEeLogNothingNew; helper/PantheonLogLines.cs: Used, Maybe).
Runs in Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with PowerShell 7 (tools/test-cloud.sh quietlog).
A made-up log in a folder of its own; it never looks for the game's, sends nothing and removes what it wrote.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-quietlog-' + [guid]::NewGuid().ToString('N'))
$keptLog = $env:PANTHEON_EELOG
$log = Join-Path $scratch 'EE.log'; $env:PANTHEON_EELOG = $log
$u8 = New-Object System.Text.UTF8Encoding($false)
$script:qlRun = 0; $script:qlBad = 0
function Test-Quiet([string]$Name, [scriptblock]$Body) {
    $script:qlRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:qlBad++; Write-Output "FAIL $Name$said" }
}
try {
    New-Item -ItemType Directory -Path $scratch -Force | Out-Null
    Import-Module (Join-Path $repo 'helper/Pantheon.EeLog.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $mod = Get-Module Pantheon.EeLog
    $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'data'); ConfigRoot = (Join-Path $scratch 'config') }
    $text = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/eelog/EE.log'), $u8).TrimEnd() + "`n"
    $script:t = 0.0; foreach ($l in ($text -split "`n")) { if ($l -match '^(\d+\.\d+) ') { $script:t = [Math]::Max($script:t, [double]::Parse($matches[1], [Globalization.CultureInfo]::InvariantCulture)) } }
    $script:now = [long]1797000000000
    $line = { param([string]$What) $script:t += 1; [string]::Format([Globalization.CultureInfo]::InvariantCulture, '{0:0.000} {1}', $script:t, $What) + "`n" }
    $idle = { (& $line 'Net [Info]: Made-up line') + (& $line 'Sys [Info]: Another made-up line') + (& $line 'Net [Info]: A third made-up line') }
    # adds to the log, reads it (-After ms later) and says how it went
    $read = {
        param([string]$Add = '', [long]$After = 30000)
        if ($Add) { [IO.File]::AppendAllText($log, $Add, $u8) }
        $script:now += $After
        $script:last = Update-PantheonEeLogRead -Settings $set -NowMs $script:now
        if (-not $script:last.ok) { return 'refused' }
        if ($script:last.how.parse -eq 'nothing new') { 'quiet' } else { 'read' }
    }
    $file = { @(Get-ChildItem -LiteralPath (Join-Path $set.DataRoot 'eelog/sessions') -Filter '*.json')[0].FullName }
    $saved = { [regex]::Replace([IO.File]::ReadAllText((& $file), $u8), '"readAt":\d+', '"readAt":0') }

    $first = & $read ($text + (& $idle)); $missions = $script:last.missions
    $before = [IO.File]::ReadAllBytes((& $file))
    Test-Quiet 'the first reading is a whole one' { $first -eq 'read' -and $missions -gt 0 }
    Test-Quiet 'the same log, and one with lines no reader uses added, is not read again; the session file is left and the answer is the last one' {
        (& $read) -eq 'quiet' -and (& $read ((& $idle) * 50)) -eq 'quiet' -and $script:last.missions -eq $missions -and [Convert]::ToBase64String([IO.File]::ReadAllBytes((& $file))) -ceq [Convert]::ToBase64String($before) }
    Test-Quiet 'a line still being written is waited for, and counts once it holds a word' {
        $script:t += 1; $at = [string]::Format([Globalization.CultureInfo]::InvariantCulture, '{0:0.000}', $script:t)
        (& $read "$at Sys [In") -eq 'quiet' -and (& $read "fo]: made up`n$at Sys [Info]: OnInventoryResults") -eq 'read' -and (& $read ("`n" + (& $idle))) -eq 'read' -and (& $read (& $idle)) -eq 'quiet' }
    Test-Quiet 'things loaded and screens made that no reader asks for are passed over; a relic loaded is read' {
        (& $read ((& $line 'Sys [Info]: Resloader 0x1F (/Lotus/Sounds/MadeUp) starting') + (& $line 'Sys [Info]: Created /Lotus/Interface/MadeUp.swf') + (& $idle))) -eq 'quiet' -and
        (& $read ((& $line 'Sys [Info]: Resloader 0x1F (/Lotus/Types/Game/Projections/T2VoidProjectionMadeUp) starting') + (& $idle))) -eq 'read' -and
        (& $read ((& $line 'Sys [Info]: Created /Lotus/Interface/MadeUpVendor.swf') + (& $idle))) -eq 'read' }
    Test-Quiet 'a line of another shape is read, also after a load that is passed over' {
        (& $read (& $idle)) -eq 'quiet' -and (& $read ("  made up`n" + (& $idle))) -eq 'read' -and
        (& $read ((& $line 'Sys [Info]: Resloader 0x1F (/Lotus/Sounds/MadeUp) starting') + "  made up`n" + (& $idle))) -eq 'read' }
    Test-Quiet 'a load right before a line that is used does not hide it' {
        (& $read ((& $line 'Sys [Info]: Resloader 0x1F (/Lotus/Sounds/MadeUp) starting') + (& $line 'Sys [Info]: OnInventoryResults') + (& $idle))) -eq 'read' }
    Test-Quiet 'the count of the line kinds goes as far as was looked at' {
        $how = & $read ((& $idle) * 5); $len = (New-Object IO.FileInfo $log).Length
        $how -eq 'quiet' -and (& $mod { $script:EeKindsTo.bytes }) -eq $len -and [bool](Update-PantheonEeLineKindsNow -Settings $set).ok }
    Test-Quiet 'after all of it, the session is the one a whole reading of the same log saves' {
        $a = & $saved; [void](Get-PantheonEeLogReadStats -Reset); (& $read) -eq 'read' -and (& $saved) -ceq $a }
    Test-Quiet 'ten minutes after the last whole reading, with the session file gone, or in another data folder, it is read' {
        $late = & $read (& $idle) 600001
        Remove-Item -LiteralPath (& $file) -Force; $gone = & $read (& $idle)
        $set.DataRoot = Join-Path $scratch 'data-two'; $other = & $read
        $late -eq 'read' -and $gone -eq 'read' -and $other -eq 'read' -and (Test-Path -LiteralPath (& $file)) }
    Test-Quiet 'a new log is read' { [IO.File]::WriteAllText($log, ((& $line 'Sys [Info]: Made-up line') + $text), $u8); (& $read) -eq 'read' }
    # A common word may stand only in patterns that read their own line: any line break they allowed would be missed.
    Test-Quiet 'every pattern with a common word reads one line only' {
        & $mod { [void](Get-PantheonEeLinePicker); @(foreach ($w in $script:EeCommonWords) { foreach ($p in $script:EeLinePatterns) { foreach ($alt in (Get-PantheonEeRules -Pattern $p).alts) { if ($alt.Contains($w) -and $alt -match '\[\\s\\S\]|\\n|\(\?s') { $alt } } } }).Count -eq 0 } }
} catch {
    $script:qlBad++; $script:qlRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    $env:PANTHEON_EELOG = $keptLog
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:qlRun) checks, $($script:qlBad) failed"
exit [int][bool]$script:qlBad
