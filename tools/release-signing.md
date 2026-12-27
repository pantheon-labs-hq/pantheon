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
| Making the keys | `tools/New-ReleaseKey.ps1` | no |
| Signing a release | `tools/Sign-Release.ps1` | no |
| The tests, with throwaway keys | `tools/Test-ReleaseSigning.ps1` | no |

`Pantheon-<version>.zip.signed.txt` names the version, the zip, its size and SHA-256 and the key, and carries an RSA-3072 signature over exactly those lines. A copy with keys refuses a release without this file, with a key it does not know, or signed for another version. It also refuses one that is not newer than itself, and one that has no keys of its own. If its own key list is missing or damaged it installs nothing.

The private keys and the passphrase are the maintainer's alone. No assistant makes, holds or asks for them.

## Once: making the keys
1. The maintainer runs `tools\New-ReleaseKey.ps1` in their own PowerShell window. It makes `everyday.key`, `spare.key` and `release-keys.json`.
2. The maintainer moves `spare.key` to a USB stick kept elsewhere, and keeps the passphrase in a password manager.
3. `release-keys.json`, which is public, replaces `helper/release-keys.json`. This goes through the tests like any change.

## Every release
1. Build it (`tools\Build-Release.ps1`), after `git fetch --tags origin`.
2. The maintainer runs `tools\Sign-Release.ps1` and types the passphrase.
3. Publish three files together: the zip, `.sha256.txt` and `.signed.txt`. The `.sha256.txt` stays for good: copies up to 0.1.92 need it.

## How older copies get there
Copies up to 0.1.92 know nothing of signatures. They take the first release with keys in it by its checksum, as they do now, and check signatures from then on. That one step can't be made safer afterwards. A copy that skips releases takes the same single step, whichever release it lands on.

## When something goes wrong
| What | What to do |
|---|---|
| The everyday key is lost | Release with the spare: `Sign-Release.ps1 -KeyFile <spare.key>`. Make a new pair first (another `-OutDir`) and put its public keys in that release. |
| The everyday key and its passphrase leaked | The same, at once, and leave the leaked key out of `release-keys.json`. Copies stop trusting it when they install that release. Copies that have not updated yet still trust it, but a thief also needs the GitHub account to reach them: check its sessions and change its password first. |
| The spare is lost or leaked | Make a new pair, put the everyday key and the new spare in the list, and sign with the everyday key. |
| Both keys, or the passphrase, are lost | No copy can update by itself any more. Each keeps working and says the release isn't signed with a key it knows. Players must download the next version by hand from the Releases page. |

Moving to a new key takes one release: it is signed with a key players' copies know, and carries the new list. `Sign-Release.ps1` reads the keys in the last released tag and refuses a key those copies would not accept.
