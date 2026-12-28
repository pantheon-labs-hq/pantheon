# Signed releases

What the signature is for, who does what, and what to do when a key is lost or leaked. Written 2026-12-25.

## What it protects against
The checksum beside a release's zip only shows that the download arrived whole. Whoever got into the GitHub account could replace both, and with **Install updates by themselves** on, players' copies would install it. A signature needs the maintainer's private key and its passphrase, and neither is on GitHub.

It does not protect against a harmful change that the maintainer signs, or against someone who already controls the player's PC. Someone with the GitHub account could still hide a new release. The page would then say nothing is new.

## The parts
| Part | Where | Ships |
|---|---|---|
| The check | `helper/Pantheon.Signature.psm1`, used by `Pantheon.AppUpdate.psm1` | yes |
| The public keys a copy trusts | `helper/release-keys.json` | yes |
| Making the keys | `tools/Make-ReleaseKey.cmd`, which starts `tools/New-ReleaseKey.ps1` | no |
| Trying the key without signing a release | `tools/Try-ReleaseKey.cmd` | no |
| Opening the signing window after a build, and checking what came of it | `tools/Open-SigningWindow.ps1` | no |
| Signing a release | `tools/Sign-Release.cmd`, which starts `tools/Sign-Release.ps1` | no |
| The tests, with throwaway keys | `tools/Test-ReleaseSigning.ps1` | no |

`Pantheon-<version>.zip.signed.txt` names the version, the zip, its size and SHA-256 and the key, and carries an RSA-3072 signature over exactly those lines. A copy with keys refuses a release without this file, with a key it does not know, or signed for another version. It also refuses one that is not newer than itself, and one that has no keys of its own. If its own key list is missing or damaged it installs nothing.

The private keys and the passphrase are the maintainer's alone. No assistant makes, holds or asks for them. An assistant may open the signing window, and learns only how it ended. The passphrase is stored nowhere on the PC, also not to save the maintainer the paste: an assistant or a program there could then sign by itself.

## Once: making the keys
1. The maintainer double-clicks `tools\Make-ReleaseKey.cmd` (or runs `tools\New-ReleaseKey.ps1` in their own PowerShell window). It makes `everyday.key`, `spare.key` and `release-keys.json`.
2. The maintainer moves `spare.key` off the PC, to a USB stick or a private, unshared folder in their cloud storage, and keeps the passphrase only in a password manager. The file is encrypted with the passphrase (AES-256, key from 600,000 rounds of PBKDF2 with SHA-256), so whoever gets the file alone would have to guess the passphrase. In cloud storage that makes a long random one matter more, and the passphrase must not be in the same account.
3. `release-keys.json`, which is public, replaces `helper/release-keys.json`. This goes through the tests like any change.

4. The maintainer double-clicks `tools\Try-ReleaseKey.cmd` once before the first signed release, or pastes the passphrase into the window that `tools\Open-SigningWindow.ps1 -Trial` opens. It shows that the saved passphrase opens the key, while a new pair is still easy to make: once a release carries these keys, copies expect them.

Made on 2026-12-27: everyday `93487993ac37cf74`, spare `6c260a08030e5c5b`.

## Every release
1. Try the update from the newest public version: `tools\Try-Update.ps1 -Before <its zip>`. It installs a made-up release of this tree over it, in a scratch folder with throwaway keys. Then build (`tools\Build-Release.ps1`), after `git fetch --tags origin`.
2. In the folder it was built in, whoever does the release runs `tools\Open-SigningWindow.ps1`. It first checks that the zip can be signed, then opens a window on the maintainer's desktop that already has the right zip and `everyday.key`. The maintainer pastes the passphrase and presses Enter, with three tries. The window signs, takes the passphrase off the clipboard and closes. The script then checks the signature as players' copies do, and ends without an error only when they will accept it. `-KeyFile` names the spare instead.
   By hand: double-click `tools\Sign-Release.cmd` in the same folder.
3. Publish three files together: the zip, `.sha256.txt` and `.signed.txt`. The `.sha256.txt` stays for good: copies up to 0.1.96 need it.

## How older copies get there
Copies up to 0.1.96 know nothing of signatures. They take the first release with keys in it by its checksum, as they do now, and check signatures from then on. That one step can't be made safer afterwards. A copy that skips releases takes the same single step, whichever release it lands on.

## When something goes wrong
| What | What to do |
|---|---|
| The everyday key is lost | Release with the spare: `Sign-Release.ps1 -KeyFile <spare.key>`. Make a new pair first (another `-OutDir`) and put its public keys in that release. |
| The everyday key and its passphrase leaked | The same, at once, and leave the leaked key out of `release-keys.json`. Copies stop trusting it when they install that release. Copies that have not updated yet still trust it, but a thief also needs the GitHub account to reach them: check its sessions and change its password first. |
| The spare is lost or leaked | Make a new pair, put the everyday key and the new spare in the list, and sign with the everyday key. |
| Both keys, or the passphrase, are lost | No copy can update by itself any more. Each keeps working and says the release isn't signed with a key it knows. Players must download the next version by hand from the Releases page. |

Moving to a new key takes one release: it is signed with a key players' copies know, and carries the new list. `Sign-Release.ps1` reads the keys in the last released tag and refuses a key those copies would not accept.
