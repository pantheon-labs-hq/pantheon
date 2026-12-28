# How right a mission's map is, from the readings development builds keep of the newest missions (tiles\dev-looks): the map
# is made again with the code of this folder, then every place shown on it is checked against a map made only from other
# moments of the mission (Prove in helper\PantheonTrailWide.cs). Reads the files, writes nothing, touches no game. It takes
# minutes of processor time for each file: not while a mission runs.
#   tools\Measure-PantheonMap.ps1 [-Folder <with .looks files>] [-Threads 2]
param(
    [string]$Folder = (Join-Path $env:LOCALAPPDATA 'Pantheon\tiles\dev-looks'),
    [int]$Threads = 2,
    [string[]]$References = @('System.Drawing', 'System.Core')
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$helper = Join-Path (Split-Path -Parent $PSScriptRoot) 'helper'
if (-not ('Pantheon.TrailWide' -as [type])) { Add-Type -LiteralPath (Join-Path $helper 'PantheonTrailWide.cs'), (Join-Path $helper 'PantheonTileLib.cs'), (Join-Path $helper 'PantheonTileCommon.cs') -ReferencedAssemblies $References }
[Pantheon.TrailWide]::Threads = $Threads
foreach ($file in @(Get-ChildItem -LiteralPath $Folder -Filter '*.looks' | Sort-Object Name)) {
    $wide = [Pantheon.TrailWide]::FromKept($file.FullName)
    if ($null -eq $wide) { Write-Warning "$($file.Name) is of another version."; continue }
    [void]$wide.Build($null)
    $placed = @($wide.Looks | Where-Object { $_.Map -ge 0 }); $first = $wide.Looks[0].At
    $wrongAt = New-Object 'System.Collections.Generic.List[long]'
    $said = $wide.Prove(20000, $wrongAt)
    # Pieces: maps that lie apart, though the level is one. Those of a look or two are the loading picture.
    $pieces = @($placed | Group-Object Map | Where-Object { $_.Count -ge 3 }).Count
    "$($file.Name): readings $($wide.Looks.Count), not placed $($wide.Looks.Count - $placed.Count), pieces $pieces, right $($said[0]), wrong $($said[1]), can't be told $($said[2])" + $(if ($wrongAt.Count) { "; wrong at second $(@($wrongAt | ForEach-Object { [int](($_ - $first) / 1000) }) -join ', ')" } else { '' })
}
