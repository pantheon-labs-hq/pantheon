# Opens the signing window for the maintainer after a build, waits, and says how it went. For whoever does the release on
# the maintainer's PC, an assistant included: it never sees the passphrase and opens no key. Steps: tools\release-signing.md.
# Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\Open-SigningWindow.ps1 [-Version <version>] [-KeyFile <file>] [-Minutes <n>]
# -Trial: the trial of the passphrase instead of a release.
#
# Ends with 0 only when the trial worked, or when players' copies will accept the signature that is now beside the zip.
# A release that is signed already opens no window. Sends nothing anywhere.
param([string]$Version, [string]$KeyFile, [switch]$Trial, [double]$Minutes = 30)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force
if (-not $Trial) {
    if (-not $Version) { $Version = [string](Get-Content -LiteralPath (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version }
    $zip = Join-Path (Join-Path $repoRoot 'dist') "Pantheon-$Version.zip"
    [void](Get-PantheonSigningTerms -ZipPath $zip -RepoRoot $repoRoot)   # (a zip that can't be signed: said here, before anyone is asked for a passphrase)
    $already = $null; try { $already = Test-PantheonReleaseSigned -ZipPath $zip -RepoRoot $repoRoot } catch { Write-Verbose $_.Exception.Message }
    if ($already) { "Pantheon $Version is signed already, with key $($already.keyId): $($already.path)"; return }
}
"The window is open. It waits $Minutes minutes for the passphrase."
switch (Open-PantheonSigningWindow -Version $Version -KeyFile $KeyFile -Trial:$Trial -Minutes $Minutes) {
    'late' { throw 'Nobody entered the passphrase in time, so the window was closed. Nothing was signed.' }
    'failed' { throw 'It did not work, or the window was closed. The window said why.' }
}
if ($Trial) { 'The trial worked: the passphrase opens the key, and Pantheon knows it.'; return }
$signed = Test-PantheonReleaseSigned -ZipPath $zip -RepoRoot $repoRoot
"Pantheon $Version is signed with key $($signed.keyId): $($signed.path)"
