# Takes the newest common map tiles into app\data\tiles, so that a release carries them (2026-12-27; the owner: "I want the
# latest map tiles to also be shipped with the pantheon download"). Set-Version.ps1 calls it when a release begins, before
# the tests, which cover every file that ships; Build-Release.ps1 calls it with -Check.
# It reads the public repository's branch "tiles" with the code players' copies use (helper\Pantheon.TileSync.psm1): the same
# checksums and limits. It sends nothing else. Nothing published yet: the folder stays as it is.
# -Check: changes nothing, and throws when a newer set has been out for more than two days (a set that came out during the
# tests is no reason to begin again: players' copies fetch it by themselves). -To: for the checks.
param([switch]$Check, [string]$To = '', [long]$NowMs = 0)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $To) { $To = Join-Path $repoRoot 'app/data/tiles' }
if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
Import-Module (Join-Path $repoRoot 'helper/Pantheon.TileSync.psm1') -Force -DisableNameChecking
& (Get-Module Pantheon.TileSync) {
    param($To, $Check, $NowMs)
    $here = ConvertFrom-PantheonTileIndex -Text ([IO.File]::ReadAllText((Join-Path $To 'index.json'), $script:TileSyncUtf8)); if (-not $here) { throw 'app\data\tiles\index.json is damaged.' }
    try { $raw = Get-PantheonTileSyncBytes -Name 'index.json' -MaxBytes $script:TileSyncIndexBytes }
    catch { if ($Check) { Write-Warning "Whether newer map tiles are out could not be seen: $($_.Exception.Message)"; return }; throw "The newest map tiles could not be fetched, and a release must carry them: $($_.Exception.Message)" }
    if ($null -eq $raw) { 'Map tiles: none are published yet.'; return }
    $new = ConvertFrom-PantheonTileIndex -Text ($script:TileSyncUtf8.GetString($raw)); if (-not $new) { throw 'The published list of map tiles could not be read.' }
    if ($new.number -le $here.number) { "Map tiles: set $($here.number) is the newest."; return }
    if ($Check) {
        if ($NowMs - $new.at -gt 2 * $script:TileSyncDay) { throw "Map tiles: set $($new.number) is out and this release has set $($here.number). Run tools\Get-ReleaseTiles.ps1, then the tests." }
        "Map tiles: this release has set $($here.number); set $($new.number) came out just now, and players' copies fetch it by themselves."; return
    }
    $files = @{}
    foreach ($n in $new.sets.Keys) {
        $e = $new.sets[$n]; $name = Get-PantheonTileSyncName -Set $n -Sum $e.sha256; $b = Get-PantheonTileSyncBytes -Name $name -MaxBytes ([int]$e.bytes)
        if ($null -eq $b -or $b.Length -ne $e.bytes -or (Get-PantheonTileSyncSum -Bytes $b) -cne $e.sha256) { throw "A file of the published map tiles is not the one it should be ($n)." }
        $files[$name] = $b
    }
    foreach ($f in @(Get-ChildItem -LiteralPath $To -Filter '*.json' -File)) { [IO.File]::Delete($f.FullName) }
    foreach ($n in $files.Keys) { [IO.File]::WriteAllBytes((Join-Path $To $n), $files[$n]) }
    [IO.File]::WriteAllBytes((Join-Path $To 'index.json'), $raw)
    "Map tiles: set $($new.number) with $(($new.sets.Values | ForEach-Object { $_.tiles } | Measure-Object -Sum).Sum) rooms is in app\data\tiles."
} $To ([bool]$Check) $NowMs
