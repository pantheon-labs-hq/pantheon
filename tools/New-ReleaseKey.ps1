# Makes the two keys Pantheon's releases are signed with. For the maintainer alone, in a window of their own: the
# passphrase and the private keys are not for anyone else, and not for an assistant either. Why, and what to do when a key
# is lost or leaked: tools\release-signing.md.
# Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\New-ReleaseKey.ps1 [-OutDir <folder>]
#
# Writes three files in the folder (at first "Pantheon release keys" in your user folder):
#   everyday.key        signs the releases; stays on this PC
#   spare.key           for when the everyday key is lost or leaked; move it to a USB stick kept somewhere else
#   release-keys.json   the public halves, safe for anyone to see: these go into the app
# Both keys are encrypted with the passphrase you type. Refuses a folder inside a git repository, and never overwrites
# a key. Sends nothing anywhere.
param([string]$OutDir = (Join-Path $HOME 'Pantheon release keys'))
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force

$OutDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir)
for ($d = $OutDir; $d; $d = Split-Path -Parent $d) { if (Test-Path -LiteralPath (Join-Path $d '.git')) { throw "$OutDir is inside a git repository. A private key must not be: choose another folder with -OutDir." } }
foreach ($f in 'everyday.key', 'spare.key', 'release-keys.json') { if (Test-Path -LiteralPath (Join-Path $OutDir $f)) { throw "There are keys in $OutDir already. Nothing was changed." } }
[void](Get-PantheonOpenSsl)

'Choose a passphrase of at least 16 characters, and keep it in your password manager. Nobody can bring it back.'
$typed = Read-Host -AsSecureString 'Passphrase'
$again = Read-Host -AsSecureString 'The same again'
$pass = (New-Object System.Net.NetworkCredential('', $typed)).Password
if ($pass -cne (New-Object System.Net.NetworkCredential('', $again)).Password) { throw 'The two are not the same. Nothing was made.' }
if ($pass.Length -lt 16) { throw 'That is shorter than 16 characters. Nothing was made.' }
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$public = foreach ($use in 'everyday', 'spare') { New-PantheonReleaseKeyFile -Path (Join-Path $OutDir "$use.key") -Use $use -Passphrase $pass }
Write-PantheonReleaseKeys -Path (Join-Path $OutDir 'release-keys.json') -Keys $public
''
"Made in $OutDir"
'1. Move spare.key to a USB stick, and keep it somewhere else.'
'2. Hand over release-keys.json. It is public. Never hand over a .key file or the passphrase, whoever asks.'
