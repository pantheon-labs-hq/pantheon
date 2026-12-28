# How well the reader knows map tiles again, from a tile library (tiles\library\tiles.bin): for each mission whose rooms the
# log listed, how many rooms were known and how many new; the same room kept twice, cut differently; tiles that look like
# several others; and what a person's answers on the page Correct tiles say of the borders. Run it now and then, or before and
# after a change to the reader, and compare. Reads the files, writes nothing, touches no game. The comparison takes a minute
# or two of one processor core.
#   tools\Measure-PantheonTiles.ps1 [-Library <tiles.bin>] [-NoPairs]
param(
    [string]$Library = (Join-Path $env:LOCALAPPDATA 'Pantheon\tiles\library\tiles.bin'),
    [switch]$NoPairs,
    [string[]]$References = @('System.Drawing', 'System.Core')
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$helper = Join-Path (Split-Path -Parent $PSScriptRoot) 'helper'
if (-not ('Pantheon.TileFixes' -as [type])) { Add-Type -LiteralPath @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs', 'PantheonTileFix.cs', 'PantheonTileReview.cs' | ForEach-Object { Join-Path $helper $_ }) -ReferencedAssemblies $References -IgnoreWarnings -WarningAction SilentlyContinue }
$lib = [Pantheon.TileLib]::From([System.IO.File]::ReadAllBytes($Library))
if ($null -eq $lib) { throw "$Library is not a tile library of this version." }
"Tiles: $($lib.Tiles.Count), seen in more than one mission: $(@($lib.Tiles | Where-Object { $_.Missions -gt 1 }).Count)"
$met = $lib.Met(); $n = 0
foreach ($m in $met) { "Mission $($n + 1), $($lib.Lists[$n].Set): $($m[0]) known, $($m[1]) new"; $n++ }
if (-not $NoPairs) { $found = $lib.Twice(); "The same room kept twice: $($found[0]) pairs. Part of a larger tile: $($found[1]) pairs." }
$list = [Pantheon.TileFixes]::PageList($Library)
if ($list) { $s = ($list | ConvertFrom-Json).score; "Borders judged on Correct tiles: $($s.right) right, $($s.unsure) not sure, $($s.wrong) wrong" }
