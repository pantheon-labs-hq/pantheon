# Checks that a Pantheon release was signed by the maintainer, before the updater (Pantheon.AppUpdate.psm1) installs it.
#
# Why: the checksum beside a release's zip only shows that the download arrived whole. Whoever could change the release
# on GitHub could change both. A signature can only be made with the maintainer's private key, which is on no server and
# in no repository.
#
# A signed release carries Pantheon-<version>.zip.signed.txt, a short text naming the version, the zip, its size and its
# SHA-256, and the signature over exactly those lines (RSA, 3072 bits or more, SHA-256, PKCS #1 v1.5: Windows PowerShell
# 5.1 checks it with what Windows has). The keys it may be signed with are in release-keys.json beside this file.
#
# This file only checks: it holds no private key and cannot sign. It reads the files it is given, and neither sends nor
# writes anything. It refuses, with a plain reason, whatever is not exactly as described: nothing is guessed or repaired.
# The signing side is tools\New-ReleaseKey.ps1 and tools\Sign-Release.ps1 (never shipped), explained in tools\release-signing.md.
Set-StrictMode -Version 2.0

$script:SignatureMaxChars = 4096   # a signed text is under 1,000 characters
$script:SignatureMinKeyBytes = 384   # 3072 bits

function Get-PantheonReleaseKeysPath { return (Join-Path $PSScriptRoot 'release-keys.json') }

function Get-PantheonReleaseKeyId {
    # A key's short name: the first 16 hex digits of the SHA-256 of its modulus.
    param([byte[]]$Modulus)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ((($sha.ComputeHash($Modulus) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 16)) } finally { $sha.Dispose() }
}

function Read-PantheonReleaseKeys {
    # The keys of a release-keys.json: { ready (keys are in use), keys (id -> { id, use, modulus, exponent }), problem }.
    # An empty list means no key was made yet. A missing or damaged file is a problem, never an empty list: a copy that
    # has lost its keys must not go back to installing unsigned releases.
    param([string]$Path = (Get-PantheonReleaseKeysPath))
    $out = [pscustomobject]@{ ready = $false; keys = @{}; problem = '' }
    try {
        $file = [System.IO.File]::ReadAllText($Path) | ConvertFrom-Json
        if ($null -eq $file.PSObject.Properties['keys'] -or $file.keys -isnot [array]) { throw 'it has no list of keys' }
        foreach ($k in $file.keys) {
            $modulus = [Convert]::FromBase64String([string]$k.modulus)
            if ($modulus.Length -lt $script:SignatureMinKeyBytes -or $modulus[0] -eq 0) { throw 'a key is too short' }
            if ([string]$k.exponent -cne 'AQAB') { throw 'a key has an unexpected exponent' }
            $id = Get-PantheonReleaseKeyId -Modulus $modulus
            if ([string]$k.id -cne $id) { throw 'a key does not match its name' }
            $out.keys[$id] = [pscustomobject]@{ id = $id; use = [string]$k.use; modulus = $modulus; exponent = [Convert]::FromBase64String('AQAB') }
        }
        $out.ready = ($out.keys.Count -gt 0)
    } catch {
        $out.keys = @{}
        $out.problem = "This copy's list of release keys can't be used ($($_.Exception.Message)). Download Pantheon again from its Releases page."
    }
    return $out
}

function Get-PantheonSignedLines {
    # The exact text a signature covers: these lines, each ended by one line feed. The first line says what it is, so a
    # signature made for anything else can never pass for a release's.
    param([string]$Version, [long]$Bytes, [string]$Sha256, [string]$KeyId)
    return ("Pantheon release, signed (1)`nversion: $Version`nfile: Pantheon-$Version.zip`nbytes: $Bytes`nsha256: $Sha256`nkey: $KeyId`n")
}

function Test-PantheonReleaseSignature {
    # Reads a signed text and checks its signature and its version. $Keys: Read-PantheonReleaseKeys' answer.
    # Returns { version, bytes, sha256, keyId }: what the zip must be. Throws with a plain reason otherwise.
    param([string]$Text, [string]$Version, $Keys)
    if ($Keys.problem) { throw $Keys.problem }
    if (-not $Text -or $Text.Length -gt $script:SignatureMaxChars) { throw "The release's signature can't be read; nothing was installed." }
    $form = '\APantheon release, signed \(1\)\nversion: ([0-9]+(?:\.[0-9]+){1,3})\nfile: Pantheon-\1\.zip\nbytes: ([1-9][0-9]{0,11})\nsha256: ([0-9a-f]{64})\nkey: ([0-9a-f]{16})\nsignature: ([A-Za-z0-9+/]+={0,2})\n?\z'
    $m = [regex]::Match($Text.Replace("`r`n", "`n"), $form)
    if (-not $m.Success) { throw "The release's signature can't be read; nothing was installed." }
    $said = [pscustomobject]@{ version = $m.Groups[1].Value; bytes = [long]$m.Groups[2].Value; sha256 = $m.Groups[3].Value; keyId = $m.Groups[4].Value }
    if (-not $Keys.keys.ContainsKey($said.keyId)) { throw 'The release is signed with a key this copy does not know; nothing was installed.' }
    $key = $Keys.keys[$said.keyId]
    $signed = [System.Text.Encoding]::ASCII.GetBytes((Get-PantheonSignedLines -Version $said.version -Bytes $said.bytes -Sha256 $said.sha256 -KeyId $said.keyId))
    $good = $false
    $rsa = [System.Security.Cryptography.RSA]::Create()
    try {
        $p = New-Object System.Security.Cryptography.RSAParameters
        $p.Modulus = $key.modulus; $p.Exponent = $key.exponent
        $rsa.ImportParameters($p)
        $good = $rsa.VerifyData($signed, [Convert]::FromBase64String($m.Groups[5].Value), [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    } catch { $good = $false } finally { $rsa.Dispose() }
    if (-not $good) { throw "The release's signature is not genuine; nothing was installed." }
    # A genuine signature of another version (an old release offered as a new one) is refused too.
    if ($said.version -cne $Version) { throw "The release's signature is for version $($said.version), not $Version; nothing was installed." }
    return $said
}

function Test-PantheonSignedFile {
    # Whether a file is the one a checked signature names. Throws when it is not.
    param([string]$Path, $Signed)
    if ((Get-Item -LiteralPath $Path).Length -ne $Signed.bytes -or (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Signed.sha256) {
        throw 'The download is not the file that was signed; nothing was installed.'
    }
}

Export-ModuleMember -Function Get-PantheonReleaseKeysPath, Get-PantheonReleaseKeyId, Read-PantheonReleaseKeys, Get-PantheonSignedLines, Test-PantheonReleaseSignature, Test-PantheonSignedFile
