# (2026-12-23, Forseti) The loop check refuses to start: its child (Invoke-PantheonLoopTicks.ps1) with each value it
# needs missing or set to the player's own, and the parent (Test-PantheonLoop.ps1) with a scratch folder inside the
# player's own Pantheon folder. Each must end with 2 and leave its output folder as it was (empty, or never made).
# Only paths are named here: nothing in the player's folders is read or written. One line per case: "ok <case>" or
# "FAILED <case>: ...".
param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][string]$Scratch
)
$ErrorActionPreference = 'Stop'
$ps = (Get-Process -Id $PID).Path
$child = Join-Path $PSScriptRoot 'Invoke-PantheonLoopTicks.ps1'
$dir = Join-Path ([IO.Path]::GetFullPath($Scratch)) 'loop-refusals'
if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
[void](New-Item -ItemType Directory $dir)
$local = [Environment]::GetFolderPath('LocalApplicationData'); $roam = [Environment]::GetFolderPath('ApplicationData')
$good = [ordered]@{ PANTHEON_TEST = '1'; PANTHEON_HOME = (Join-Path $dir 'data'); PANTHEON_CONFIG = (Join-Path $dir 'config'); PANTHEON_PORT = '47987'
    PANTHEON_EELOG = (Join-Path $dir 'EE.log'); PANTHEON_NO_BROWSER = '1'; PANTHEON_NO_TRAY = '1'; PANTHEON_PC_FACTS = (Join-Path $dir 'pc-facts.json') }
$cases = [ordered]@{
    'all set (the guard alone passes)' = @{}
    'PANTHEON_TEST missing' = @{ PANTHEON_TEST = $null }; 'PANTHEON_TEST 0' = @{ PANTHEON_TEST = '0' }
    'PANTHEON_HOME missing' = @{ PANTHEON_HOME = $null }
    'PANTHEON_HOME the real LOCALAPPDATA\Pantheon' = @{ PANTHEON_HOME = (Join-Path $local 'Pantheon') }
    'PANTHEON_HOME inside it' = @{ PANTHEON_HOME = (Join-Path $local 'Pantheon\data') }
    'PANTHEON_HOME around it (LOCALAPPDATA)' = @{ PANTHEON_HOME = $local }
    'PANTHEON_HOME the real APPDATA\Pantheon' = @{ PANTHEON_HOME = (Join-Path $roam 'Pantheon') }
    'PANTHEON_CONFIG missing' = @{ PANTHEON_CONFIG = $null }
    'PANTHEON_CONFIG the real APPDATA\Pantheon' = @{ PANTHEON_CONFIG = (Join-Path $roam 'Pantheon') }
    'PANTHEON_CONFIG the real LOCALAPPDATA\Pantheon' = @{ PANTHEON_CONFIG = (Join-Path $local 'Pantheon') }
    'PANTHEON_PORT missing' = @{ PANTHEON_PORT = $null }; 'PANTHEON_PORT 47811' = @{ PANTHEON_PORT = '47811' }; 'PANTHEON_PORT not a port' = @{ PANTHEON_PORT = 'x' }
    'PANTHEON_EELOG missing' = @{ PANTHEON_EELOG = $null }; 'PANTHEON_EELOG the game''s own' = @{ PANTHEON_EELOG = (Join-Path $local 'Warframe\EE.log') }
    'PANTHEON_NO_BROWSER missing' = @{ PANTHEON_NO_BROWSER = $null }; 'PANTHEON_NO_TRAY missing' = @{ PANTHEON_NO_TRAY = $null }
    'PANTHEON_PC_FACTS missing' = @{ PANTHEON_PC_FACTS = $null }
}
$was = @{}; foreach ($k in $good.Keys) { $was[$k] = [Environment]::GetEnvironmentVariable($k) }
$lines = New-Object System.Collections.ArrayList
try {
    $n = 0
    foreach ($name in $cases.Keys) {
        $n++
        foreach ($k in $good.Keys) { [Environment]::SetEnvironmentVariable($k, $good[$k]) }
        foreach ($k in $cases[$name].Keys) { [Environment]::SetEnvironmentVariable($k, $cases[$name][$k]) }
        $out = Join-Path $dir "case-$n"; [void](New-Item -ItemType Directory $out)
        $want = $(if ($cases[$name].Count) { 2 } else { 0 })
        $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $child, '-Root', $Root, '-Out', (Join-Path $out 'run'))
        if (-not $cases[$name].Count) { $argList += '-GuardOnly' }
        $ErrorActionPreference = 'Continue'
        $said = @(& $ps @argList 2>&1 | ForEach-Object { [string]$_ }); $code = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        $left = @(Get-ChildItem -LiteralPath $out -Force).Count
        if ($code -eq $want -and $left -eq 0) { [void]$lines.Add("ok $name") } else { [void]$lines.Add("FAILED ${name}: exit $code (want $want), $left files made, said: " + (($said | Select-Object -First 2) -join ' ')) }
    }
} finally { foreach ($k in $was.Keys) { [Environment]::SetEnvironmentVariable($k, $was[$k]) } }
# the parent with a scratch folder inside the player's own Pantheon folder: it refuses before it makes the folder
$inside = Join-Path $local 'Pantheon\loop-refusal-madeup'
if (Test-Path -LiteralPath $inside) { [void]$lines.Add('FAILED the parent with a scratch folder in LOCALAPPDATA\Pantheon: the folder is there already (not touched)') }
else {
    $ErrorActionPreference = 'Continue'
    $said = @(& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Test-PantheonLoop.ps1') -Root $Root -Scratch $inside 2>&1 | ForEach-Object { [string]$_ }); $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    $made = Test-Path -LiteralPath $inside
    if ($code -ne 0 -and -not $made -and ($said -join ' ') -match 'Not started') { [void]$lines.Add('ok the parent with a scratch folder in LOCALAPPDATA\Pantheon') }
    else { [void]$lines.Add("FAILED the parent with a scratch folder in LOCALAPPDATA\Pantheon: exit $code, folder made $made") }
}
Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
$lines
