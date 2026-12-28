# Makes the two keys Pantheon's releases are signed with. For the maintainer alone, in a window of their own: the
# passphrase and the private keys are not for anyone else, and not for an assistant either. Why, and what to do when a key
# is lost or leaked: tools\release-signing.md.
# Usage: double-click tools\Make-ReleaseKey.cmd, or
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\New-ReleaseKey.ps1 [-OutDir <folder>] [-Guide]
# -Guide (what the .cmd uses): afterwards it opens the folder and Google Drive's page, where you drag spare.key in; it deletes the
# spare from this PC once you say it is uploaded, and copies the public halves, ready to paste. Started again, it goes on
# from there.
#
# Writes three files in the folder (at first "Pantheon release keys" in your user folder):
#   everyday.key        signs the releases; stays on this PC
#   spare.key           for when the everyday key is lost or leaked; move it off this PC: a USB stick, or a private
#                       folder in your cloud storage
#   release-keys.json   the public halves, safe for anyone to see: these go into the app
# Both keys are encrypted with the passphrase you type. Refuses a folder inside a git repository, and never overwrites
# a key. Sends nothing anywhere.
param([string]$OutDir = (Join-Path $HOME 'Pantheon release keys'), [switch]$Guide)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force

$OutDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
for ($d = $OutDir; $d; $d = Split-Path -Parent $d) { if (Test-Path -LiteralPath (Join-Path $d '.git')) { throw "$OutDir is inside a git repository. A private key must not be: choose another folder with -OutDir." } }
$made = $Guide -and (Test-Path -LiteralPath (Join-Path $OutDir 'everyday.key')) -and (Test-Path -LiteralPath (Join-Path $OutDir 'release-keys.json'))
if (-not $made) {
foreach ($f in 'everyday.key', 'spare.key', 'release-keys.json') { if (Test-Path -LiteralPath (Join-Path $OutDir $f)) { throw "There are keys in $OutDir already. Nothing was changed." } }
[void](Get-PantheonOpenSsl)

'Choose a passphrase of at least 16 characters, and keep it in your password manager. Nobody can bring it back.'
'To paste it: right-click, which shows a star for each character, or press Ctrl+V, which shows a single star. Then press Enter.'
$pass = Read-PantheonPassphrase 'Passphrase'
if ($pass -cne (Read-PantheonPassphrase 'The same again')) { throw 'The two are not the same. Nothing was made.' }
if ($pass.Length -lt 16) { throw 'That is shorter than 16 characters. Nothing was made.' }
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$public = foreach ($use in 'everyday', 'spare') { New-PantheonReleaseKeyFile -Path (Join-Path $OutDir "$use.key") -Use $use -Passphrase $pass }
Write-PantheonReleaseKeys -Path (Join-Path $OutDir 'release-keys.json') -Keys $public
''
"Made in $OutDir"
}
if ($Guide) {
    ''
    'Google Drive opens in your browser, and the folder beside it. Drag spare.key into Drive, in a folder you share with nobody.'
    'Never keep the passphrase in the same Google account.'
    if (Move-PantheonSpareKey -Dir $OutDir) { 'spare.key is no longer on this PC.' } else { 'spare.key is still on this PC. Start this again when it is uploaded.' }
    Get-Content -LiteralPath (Join-Path $OutDir 'release-keys.json') -Raw | Set-Clipboard
    ''
    'Last step: the public keys are copied. Paste them into the chat (Ctrl+V). They are safe to share.'
    'Never hand over everyday.key, spare.key or the passphrase, whoever asks.'
    return
}
'1. Move spare.key off this PC: to a USB stick, or to a private folder in your cloud storage. Never keep the passphrase beside it.'
'2. Hand over release-keys.json. It is public. Never hand over a .key file or the passphrase, whoever asks.'
