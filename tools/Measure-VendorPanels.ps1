# Reads the vendor panels the development build kept (tools\Pantheon.VendorKeep.psm1) again with this checkout's reader and
# shows what each gave then and gives now. A developer's tool for Windows PowerShell 5.1. It reads kept pictures only,
# looks at no window and sends nothing; it prints wares and prices, never how many of a currency the player holds.
#
#   tools\Measure-VendorPanels.ps1 [-DataRoot <folder>] [-Root <a checkout>] [-Use learn|test] [-Delete]
#
# -Root: the checkout whose reader is measured (this one at first), so two versions can be set against the same panels.
# -Use: only the panels kept to learn from, or those kept to test on (panels.jsonl, use; one without it is to learn from).
# Figures that say how good the reader is come from 'test' alone.
# -Delete: removes every kept picture and the list afterwards.
param([string]$DataRoot = $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { Join-Path $env:LOCALAPPDATA 'Pantheon' }),
    [string]$Root = (Split-Path -Parent $PSScriptRoot), [ValidateSet('', 'learn', 'test')][string]$Use = '', [switch]$Delete)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $DataRoot 'dev-logwatch\vendor'
$list = Join-Path $dir 'panels.jsonl'
if (-not (Test-Path -LiteralPath $list)) { Write-Host 'No kept vendor panels.'; return }
$helperDir = Join-Path $Root 'helper'
Add-Type -AssemblyName System.Drawing
foreach ($m in 'Watch', 'RelicScreen', 'VendorPrices') { Import-Module (Join-Path $helperDir "Pantheon.$m.psm1") -Force -DisableNameChecking }
if (-not ('Pantheon.VendorScreen' -as [type])) { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $helperDir 'PantheonVendor.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing }
# The names the helper made for the newest game build.
$names = @(Get-ChildItem -LiteralPath (Join-Path $DataRoot 'readers') -Filter 'vendor-names-*.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
if (-not $names.Count) { throw 'No names to match: the vendor reader has not run with this data folder yet.' }
$engine = New-PantheonVendorEngine -AppRoot (Join-Path $Root 'app') -Names ([IO.File]::ReadAllText($names[0].FullName))
$say = { param($r) if (-not $r) { return 'nothing read' }
    $n = $(if ($r.item -is [string]) { $r.item } elseif ($r.item) { $r.item.name } else { 'ware not read' })
    $n + ': ' + ((@($r.costs) | ForEach-Object { '{0} {1}{2}' -f $_.amount, $(if ($_.currency) { $_.currency } else { '?' }), $(if ($_.uncertain) { ' (unsure)' } else { '' }) }) -join ' + ') }
$total = 0; $sure = 0; $played = 0
try {
    foreach ($line in [IO.File]::ReadAllLines($list)) {
        $l = $line | ConvertFrom-Json
        $for = $(if ($l.PSObject.Properties['use']) { [string]$l.use } else { 'learn' })
        if ($Use -and $for -ne $Use) { continue }
        $total++
        Write-Host ('{0} ({1}, {2} looks, to {3})' -f $l.at, $l.panel, $l.looks, $for); Write-Host ('  then: {0}  [{1}]' -f (& $say $l), (@($l.flags) -join '; '))
        $bestSure = $false; $withLog = $false
        foreach ($which in 'first', 'last') {
            $path = Join-Path $dir ('{0}-{1}.png' -f $l.at, $which)
            if (-not (Test-Path -LiteralPath $path)) { continue }
            $bmp = New-Object System.Drawing.Bitmap $path; $box = $null; $merged = $null; $ms = @(); $more = $true; $places = @()
            try {
                for ($k = 0; $k -lt 4 -and $more; $k++) {
                    $look = Read-PantheonVendorLook -Bitmap $bmp -Engine $engine -Panel $l.panel -Look $k -Box $box
                    $ms += $look.ms
                    if ($look.found) { $places += @($look.answer.look.costs | Where-Object { $_.PSObject.Properties['place'] } | ForEach-Object { $_.place }) }
                    if ($look.found) { $merged = $look.answer.merged; $more = [bool]$look.answer.more; if ($look.answer.look.PSObject.Properties['box']) { $box = $look.answer.look.box } } elseif ($k -eq 0) { break }
                }
            } finally { $bmp.Dispose() }
            $ok = [bool]($merged -and -not $merged.uncertain); if ($ok) { $bestSure = $true }
            # In play the game's log says which ware it is, by its path, also for one the game data has no name for: said apart.
            $named = $false; if ($merged -and -not $ok) { $was = @($merged.flags) -join '; '; if (Set-PantheonVendorLogItem -Reading $merged -Name '' -Path '/kept') { $named = -not $merged.uncertain; if ($named) { $withLog = $true } }; $merged.flags = @($was -split '; ' | Where-Object { $_ }) }
            Write-Host ('  now, {0} look: {1}{2}  [{3} ms]{4}' -f $which, (& $say $merged), $(if ($ok) { ', sure' } else { $(if ($named) { ', sure once the log says which ware; the picture alone: ' } else { ', unsure: ' }) + $(if ($merged) { @($merged.flags) -join '; ' } else { 'no panel found' }) }), ($ms -join ', '), $(if ($places.Count) { ' the number begins at ' + ($places -join ', ') } else { '' }))
        }
        if ($bestSure) { $sure++ }
        if ($bestSure -or $withLog) { $played++ }
    }
} finally { Close-PantheonEngineSession -Session $engine }
Write-Host ('{0} kept panels; {1} read surely now from the picture alone, {2} with the game''s log as in play.' -f $total, $sure, $played)
if ($Delete) { Import-Module (Join-Path $PSScriptRoot 'Pantheon.VendorKeep.psm1') -Force; Write-Host "Removed $(Clear-PantheonVendorKeep -Root $dir) pictures." }
