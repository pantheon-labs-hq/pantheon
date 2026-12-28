# Builds a Pantheon zip for players (developer only).
# Usage: powershell.exe -NoProfile -File tools\Build-Release.ps1 [-Force]
#
# Packs only the shipping files (see tools\Pantheon.Release.psm1) into dist\Pantheon-<version>.zip with a
# manifest.json inside (every file's size and SHA-256) and a .sha256.txt beside it for the player to check.
# Once there are release keys (helper\release-keys.json) the maintainer then signs it: tools\Open-SigningWindow.ps1.
# Refuses: a file kept under app\ whose type would not ship, files that differ from the last passing test run (run tools\Test-Pantheon.ps1 first), shipping
# files containing private details (home paths, private addresses, tracker or notification links), and
# overwriting an existing zip without -Force, a version history without this version's section on top, and map tiles that are behind the published ones by more than two days. Sends
# nothing anywhere; it only reads which map tiles are published.

param([switch]$Force)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Release.psm1') -Force
Import-Module (Join-Path $repoRoot 'helper\Pantheon.Signature.psm1') -Force
$keys = Read-PantheonReleaseKeys
if ($keys.problem) { throw 'helper\release-keys.json is damaged: copies with it could never update again.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$utf8 = New-Object System.Text.UTF8Encoding($false)

$versionInfo = Get-Content (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json
$version = $versionInfo.version

# 1. Only package what the tests passed.
$passPath = Join-Path $repoRoot 'tests\last-pass.json'
if (-not (Test-Path -LiteralPath $passPath)) { throw 'No passing test run recorded. Run tools\Test-Pantheon.ps1 first.' }
$pass = Get-Content $passPath -Raw | ConvertFrom-Json
$treeHash = Get-PantheonTreeHash -RepoRoot $repoRoot
if ($pass.treeHash -ne $treeHash) { throw 'The shipping files changed since the last passing test run. Run tools\Test-Pantheon.ps1 again.' }
if ($pass.version -ne $version) { throw "The last passing run was for version $($pass.version), not $version." }

# (2026-12-28) Its notes come first in the version history, under its own number (tools\Set-Version.ps1).
$top = [regex]::Match([System.IO.File]::ReadAllText((Join-Path $repoRoot 'docs\version-history.md'), $utf8), '(?m)^## (.+?)\s*$').Groups[1].Value
if (($top -split ' ')[0] -ne $version) { throw "docs\version-history.md begins with '$top', not with $version. Run tools\Set-Version.ps1." }

# (2026-12-27) A release carries the newest common map tiles (tools\Set-Version.ps1 takes them in).
& (Join-Path $PSScriptRoot 'Get-ReleaseTiles.ps1') -Check

# 2. Privacy scan of every shipping file.
$files = Get-PantheonShippingFiles -RepoRoot $repoRoot
$left = @(Get-PantheonUnshippedFiles -RepoRoot $repoRoot)
if ($left.Count) { throw ('These files under app\ would not ship (their type is not in tools\Pantheon.Release.psm1): ' + ($left -join ', ')) }
$pattern = 'C:\\Users\\|C:/Users/|/home/|\b192\.168\.\d+\.\d+|\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|ntfy\.sh/[A-Za-z0-9]|claude\.ai/(code/)?artifact'
$hits = @()
foreach ($rel in $files) {
    # The binaries named in Pantheon.Release.psm1 (Microsoft's WebView2 files, plan 25; the picture cut-out's runtime and
    # model, looks step 5): not text, unchanged from their source, their SHA-256 pinned. Any other file is read.
    if ((Get-PantheonShippingBinaries) -contains $rel) { continue }
    $text = [System.IO.File]::ReadAllText((Join-Path $repoRoot $rel), $utf8)
    foreach ($m in [regex]::Matches($text, $pattern)) { $hits += "${rel}: '$($m.Value)'" }
}
if ($hits.Count) { throw ("Private details found in shipping files:`n" + ($hits -join "`n")) }

# 3. Stage, write the manifest, zip, checksum.
$dist = Join-Path $repoRoot 'dist'
$zipPath = Join-Path $dist "Pantheon-$version.zip"
if ((Test-Path -LiteralPath $zipPath) -and -not $Force) { throw "dist\Pantheon-$version.zip already exists. Use -Force to rebuild it." }
$stage = Join-Path $dist "stage-$version"
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
$appDir = Join-Path $stage 'Pantheon'
$entries = foreach ($rel in $files) {
    $source = Join-Path $repoRoot $rel
    $target = Join-Path $appDir ($rel.Replace('/', '\'))
    New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $target
    [ordered]@{ path = $rel; size = (Get-Item -LiteralPath $source).Length; sha256 = (Get-PantheonFileSha256 -Path $source) }
}
$manifest = [ordered]@{ product = 'Pantheon'; version = $version; needs = $versionInfo.needs; builtAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); treeHash = $treeHash; testedChecks = $pass.checks; files = @($entries) }
[System.IO.File]::WriteAllText((Join-Path $appDir 'manifest.json'), ($manifest | ConvertTo-Json -Depth 4), $utf8)
foreach ($old in $zipPath, "$zipPath.signed.txt") { if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force } }   # (a signature of the zip before)
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item -LiteralPath $stage -Recurse -Force
$zipHash = Get-PantheonFileSha256 -Path $zipPath
[System.IO.File]::WriteAllText("$zipPath.sha256.txt", "$zipHash  Pantheon-$version.zip`r`n", $utf8)

"Built dist\Pantheon-$version.zip: {0} files, {1:n0} KB, tested by {2} checks." -f @($entries).Count, ((Get-Item $zipPath).Length / 1KB), $pass.checks
"SHA-256: $zipHash (also in dist\Pantheon-$version.zip.sha256.txt)"
if ($keys.ready) { 'NOT SIGNED YET. Players'' copies refuse it until the maintainer has run tools\Open-SigningWindow.ps1 and the .signed.txt is published beside the zip.' }
else { 'No release key exists yet, so this release can only be checked by its checksum (tools\release-signing.md).' }
