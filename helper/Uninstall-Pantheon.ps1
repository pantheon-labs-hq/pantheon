# Uninstall-Pantheon.ps1: asks what to keep, then removes Pantheon from this PC (Pantheon.Uninstall.psm1). Run by
# Uninstall-Pantheon.cmd in a window of its own. Nothing is removed before the player has answered. It sends nothing.
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $env:SystemRoot   # (a folder that is somebody's current one cannot be deleted)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Uninstall.psm1') -DisableNameChecking
$settings = [pscustomobject]@{ RepoRoot = $repo; AppRoot = (Join-Path $repo 'app')
    DataRoot = $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { Join-Path $env:LOCALAPPDATA 'Pantheon' })
    ConfigRoot = $(if ($env:PANTHEON_CONFIG) { $env:PANTHEON_CONFIG } else { Join-Path $env:APPDATA 'Pantheon' })
    Port = $(if ($env:PANTHEON_PORT) { [int]$env:PANTHEON_PORT } else { 47811 }) }
Write-Host ''
Write-Host 'Remove Pantheon from this PC'
Write-Host ''
Write-Host '  1  Remove Pantheon and keep what is mine: settings, builds, accounts, missions and recordings'
Write-Host '     (sign-ins to websites in Iris go; you sign in there again)'
Write-Host '  2  Remove Pantheon and everything of mine too. This cannot be undone.'
# (2026-12-26, review) The relay forgets a player only when the player's own keys ask it to, and choice 2 deletes them.
if (@(Get-ChildItem -LiteralPath (Join-Path $settings.DataRoot 'social') -Filter 'vault.bin*' -File -ErrorAction SilentlyContinue).Count) {
    Write-Host '     You have an identity for friends (Mitra) on this PC. This deletes it, but not what the relay holds about you.'
    Write-Host '     To have that deleted too, first start Pantheon and press "Forget me on this relay" in Mitra, on the You tab.'
}
Write-Host '  Anything else: change nothing'
Write-Host ''
$answer = (Read-Host 'Your choice').Trim()
if ($answer -eq '2' -and (Read-Host 'Type DELETE to remove your own files too').Trim() -cne 'DELETE') { $answer = '' }
if ($answer -notin '1', '2') { Write-Host 'Nothing was changed.'; return }
$r = Uninstall-PantheonCopy -Settings $settings -KeepMine:($answer -eq '1')
if ($r.problem) { Write-Host $r.problem; return }
Write-Host ''; Write-Host 'Removed:'; foreach ($l in $r.removed) { Write-Host "  $l" }
if ($r.kept.Count) { Write-Host 'Still there:'; foreach ($l in $r.kept) { Write-Host "  $l" } }
