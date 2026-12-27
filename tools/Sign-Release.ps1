# Signs the release zip tools\Build-Release.ps1 made. For the maintainer alone: it asks for the passphrase of the
# release key. Why and how: tools\release-signing.md.
# Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\Sign-Release.ps1 [-Version <version>] [-KeyFile <file>]
#
# Writes dist\Pantheon-<version>.zip.signed.txt, which is published beside the zip. Refuses a zip without release keys
# in it, and a key that players' copies do not know, since they would refuse the release. Sends nothing anywhere.
param([string]$Version, [string]$KeyFile = (Join-Path (Join-Path $HOME 'Pantheon release keys') 'everyday.key'))
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force
if (-not $Version) { $Version = [string](Get-Content -LiteralPath (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version }
$zip = Join-Path (Join-Path $repoRoot 'dist') "Pantheon-$Version.zip"
if (-not (Test-Path -LiteralPath $zip)) { throw "There is no $zip. Build it first (tools\Build-Release.ps1)." }
if (-not (Test-Path -LiteralPath $KeyFile)) { throw "There is no key at $KeyFile." }
"Signing Pantheon $Version, SHA-256 $((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant())"
$typed = Read-Host -AsSecureString 'Passphrase of the release key'
$done = New-PantheonReleaseSignature -ZipPath $zip -KeyFile $KeyFile -Passphrase (New-Object System.Net.NetworkCredential('', $typed)).Password -RepoRoot $repoRoot
"Signed with key $($done.keyId): $($done.path)"
if ($done.note) { $done.note }
