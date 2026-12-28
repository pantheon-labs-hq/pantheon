# Signs the release zip tools\Build-Release.ps1 made. For the maintainer alone: it asks for the passphrase of the
# release key. Why and how: tools\release-signing.md.
# Usage: tools\Open-SigningWindow.ps1 opens it by itself after a build; or double-click tools\Sign-Release.cmd; or
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\Sign-Release.ps1 [-Version <version>] [-KeyFile <file>]
# -Trial (tools\Try-ReleaseKey.cmd): signs nothing of Pantheon's, only shows that the passphrase opens the key and that Pantheon knows it.
# -Window: for a window of its own, which closes when it is done and stays to be read when something is wrong.
#
# Writes dist\Pantheon-<version>.zip.signed.txt, which is published beside the zip. Refuses a zip without release keys
# in it, and a key that players' copies do not know, since they would refuse the release. Sends nothing anywhere.
param([string]$Version, [string]$KeyFile = (Join-Path (Join-Path $HOME 'Pantheon release keys') 'everyday.key'), [switch]$Trial, [switch]$Window)
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
try {
    if ($Window) { $Host.UI.RawUI.WindowTitle = $(if ($Trial) { 'Try the Pantheon release key' } else { 'Sign a Pantheon release' }) }
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force
    if (-not (Test-Path -LiteralPath $KeyFile)) { throw "There is no key at $KeyFile." }
    if ($Trial) { 'A trial: no release is signed, and nothing is kept.' }
    else {
        if (-not $Version) { $Version = [string](Get-Content -LiteralPath (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version }
        $zip = Join-Path (Join-Path $repoRoot 'dist') "Pantheon-$Version.zip"
        [void](Get-PantheonSigningTerms -ZipPath $zip -RepoRoot $repoRoot)
        "Signing Pantheon $Version, SHA-256 $((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant())"
    }
    'To paste the passphrase: right-click, which shows a star for each character, or press Ctrl+V, which shows a single star. Then press Enter.'
    $pass = Read-PantheonKeyPassphrase -KeyFile $KeyFile -Words 'Passphrase of the release key'
    if ($Trial) {
        $tried = Test-PantheonReleaseKeyFile -KeyFile $KeyFile -Passphrase $pass
        "It works. The passphrase opens the $($tried.use) key ($($tried.id)), and Pantheon knows it."
    } else {
        $done = New-PantheonReleaseSignature -ZipPath $zip -KeyFile $KeyFile -Passphrase $pass -RepoRoot $repoRoot
        "Signed with key $($done.keyId): $($done.path)"
        if ($done.note) { $done.note }
    }
    # A pasted passphrase is still on the clipboard, where any program could read it. Anything else there stays.
    try { if (([string](Get-Clipboard -Raw)).TrimEnd("`r", "`n") -ceq $pass) { Set-Clipboard -Value $null; 'The passphrase was taken off the clipboard.' } }
    catch { 'The clipboard could not be cleared: copy something else if the passphrase is still on it.' }
    if ($Window) { 'This window closes by itself.'; Start-Sleep -Seconds 5 }
} catch {
    if (-not $Window) { throw }
    ''; "Not done: $($_.Exception.Message)"
    [void](Read-Host 'Press Enter to close this window')
    exit 1
}
