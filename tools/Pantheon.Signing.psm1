# Making release keys and signing releases (developer only, never ships). The checking half, which does ship, is
# helper\Pantheon.Signature.psm1; how it all fits together is in tools\release-signing.md.
# Uses the openssl.exe that comes with Git for Windows (or the system's own elsewhere). A private key is only ever
# written encrypted (AES-256, 600,000 rounds of PBKDF2 over the passphrase), and the passphrase reaches openssl in an
# environment variable of this process that is removed straight afterwards, never on a command line. Sends nothing anywhere.
Set-StrictMode -Version 2.0
Import-Module (Join-Path (Split-Path -Parent $PSScriptRoot) 'helper/Pantheon.Signature.psm1')
$script:SigningAscii = New-Object System.Text.ASCIIEncoding

function Get-PantheonOpenSsl {
    # Git's own copy first: another program's openssl.exe on the PATH may be old.
    $git = Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($git -and $env:OS -eq 'Windows_NT') {
        $root = Split-Path -Parent (Split-Path -Parent $git.Source)
        if ((Split-Path -Leaf $root) -match '^mingw') { $root = Split-Path -Parent $root }
        foreach ($rel in 'mingw64\bin\openssl.exe', 'clangarm64\bin\openssl.exe', 'usr\bin\openssl.exe') { $p = Join-Path $root $rel; if (Test-Path -LiteralPath $p) { return $p } }
    }
    $any = Get-Command openssl -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($any) { return $any.Source }
    throw 'openssl was not found. It comes with Git for Windows (https://git-scm.com).'
}

function Invoke-PantheonOpenSsl {
    # Runs openssl with the passphrase in PANTHEON_SIGN_PASS (named by env:PANTHEON_SIGN_PASS in $Arguments). Returns
    # what it printed. It writes its progress to stderr, which is no error: only its exit code counts.
    param([string[]]$Arguments, [string]$Passphrase, [string]$Failure)
    $exe = Get-PantheonOpenSsl
    $was = $ErrorActionPreference
    try {
        $env:PANTHEON_SIGN_PASS = $Passphrase
        $ErrorActionPreference = 'Continue'
        $said = @(& $exe @Arguments 2>$null)
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $was; Remove-Item Env:PANTHEON_SIGN_PASS -ErrorAction SilentlyContinue }
    if ($code -ne 0) { throw $Failure }
    return ($said -join "`n")
}

function New-PantheonReleaseKeyFile {
    # Makes one private key at $Path (encrypted) and returns its public half as release-keys.json holds it.
    param([string]$Path, [string]$Use, [string]$Passphrase)
    if (Test-Path -LiteralPath $Path) { throw "There is already a key at $Path. It is not overwritten: a key that is gone can't be brought back." }
    $first = $Path + '.part'
    try {
        # genpkey encrypts with too few rounds, so the key is encrypted again; both files are encrypted.
        [void](Invoke-PantheonOpenSsl -Passphrase $Passphrase -Failure 'The key could not be made.' -Arguments @('genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-aes-256-cbc', '-pass', 'env:PANTHEON_SIGN_PASS', '-out', $first))
        [void](Invoke-PantheonOpenSsl -Passphrase $Passphrase -Failure 'The key could not be written.' -Arguments @('pkcs8', '-topk8', '-in', $first, '-passin', 'env:PANTHEON_SIGN_PASS', '-passout', 'env:PANTHEON_SIGN_PASS', '-v2', 'aes-256-cbc', '-v2prf', 'hmacWithSHA256', '-iter', '600000', '-out', $Path))
    } finally { if (Test-Path -LiteralPath $first) { Remove-Item -LiteralPath $first -Force } }
    return (Get-PantheonKeyPublicHalf -Path $Path -Use $Use -Passphrase $Passphrase)
}

function Get-PantheonKeyPublicHalf {
    param([string]$Path, [string]$Use, [string]$Passphrase)
    $said = Invoke-PantheonOpenSsl -Passphrase $Passphrase -Failure "The key at $Path could not be opened. Is the passphrase right?" -Arguments @('rsa', '-in', $Path, '-passin', 'env:PANTHEON_SIGN_PASS', '-noout', '-modulus')
    $m = [regex]::Match($said, 'Modulus=([0-9A-Fa-f]+)')
    if (-not $m.Success) { throw "The key at $Path is not an RSA key." }
    $hex = $m.Groups[1].Value
    $bytes = New-Object byte[] ($hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16) }
    return [pscustomobject][ordered]@{ id = (Get-PantheonReleaseKeyId -Modulus $bytes); use = $Use; modulus = [Convert]::ToBase64String($bytes); exponent = 'AQAB' }
}

function Write-PantheonReleaseKeys {
    # A release-keys.json with these public halves, with the explanation the one in helper\ carries.
    param([string]$Path, [object[]]$Keys)
    $about = ([System.IO.File]::ReadAllText((Get-PantheonReleaseKeysPath)) | ConvertFrom-Json).about
    $json = ConvertTo-Json -Depth 4 -InputObject ([ordered]@{ about = @($about); keys = @($Keys) })
    [System.IO.File]::WriteAllText($Path, $json + "`n", $script:SigningAscii)
}

function Read-PantheonZipText {
    # One text file out of a release zip; $null when it is not there.
    param([string]$ZipPath, [string]$Name)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        # Windows PowerShell writes the names with backslashes.
        $entry = @($zip.Entries | Where-Object { $_.FullName.Replace('\', '/') -ceq $Name })
        if ($entry.Count -ne 1) { return $null }
        $reader = New-Object System.IO.StreamReader($entry[0].Open())
        try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
    } finally { $zip.Dispose() }
}

function Read-PantheonKeysText {
    # The keys in the text of a release-keys.json ($null or '': none).
    param([string]$Text)
    $none = [pscustomobject]@{ ready = $false; keys = @{}; problem = '' }
    if (-not $Text) { return $none }
    $tmp = [System.IO.Path]::GetTempFileName()
    try { [System.IO.File]::WriteAllText($tmp, $Text); return (Read-PantheonReleaseKeys -Path $tmp) } finally { Remove-Item -LiteralPath $tmp -Force }
}

function Get-PantheonLastReleaseKeys {
    # The keys that the copies players have now trust: those in the newest v<version> tag of the repository older than
    # $Version. Returns { tag, keys }. Throws when there is no such tag: signing blind could leave every copy unable to update.
    param([string]$RepoRoot, [string]$Version)
    $was = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try {
        $tags = @(& git -C $RepoRoot tag --list 'v*' 2>$null) | Where-Object { $_ -match '^v\d+(\.\d+){1,3}$' -and [version]$_.Substring(1) -lt [version]$Version } | Sort-Object { [version]$_.Substring(1) }
        $tag = @($tags) | Select-Object -Last 1
        if (-not $tag) { throw 'No earlier release was found in this repository, so the keys players have now are not known. Run "git fetch --tags origin" first.' }
        # (2026-12-26, review) No key list in that release and a git that failed are told apart: taken for "no keys yet", a
        # failure would let a release be signed that players' copies refuse.
        $text = ''
        $there = @(& git -C $RepoRoot ls-tree --name-only $tag helper/release-keys.json 2>$null)
        if ($LASTEXITCODE) { throw "git could not read release $tag, so the keys players have now are not known." }
        if ($there.Count) {
            $text = (@(& git -C $RepoRoot show "${tag}:helper/release-keys.json" 2>$null) -join "`n")
            if ($LASTEXITCODE) { throw "git could not read the key list of release $tag, so the keys players have now are not known." }
        }
    } finally { $ErrorActionPreference = $was }
    return [pscustomobject]@{ tag = $tag; keys = (Read-PantheonKeysText -Text $text) }
}

function New-PantheonReleaseSignature {
    # Signs a release zip and writes <zip>.signed.txt. Checks first that the copies players have now will accept it, and
    # afterwards, with the very code those copies run, that they do. Returns { path, version, keyId, sha256, note }.
    param([string]$ZipPath, [string]$KeyFile, [string]$Passphrase, [string]$RepoRoot)
    $versionText = Read-PantheonZipText -ZipPath $ZipPath -Name 'Pantheon/version.json'
    if (-not $versionText) { throw 'The zip does not hold Pantheon.' }
    $version = [string]($versionText | ConvertFrom-Json).version
    if ((Split-Path -Leaf $ZipPath) -cne "Pantheon-$version.zip") { throw "The zip holds version $version, which its name does not say." }
    $inside = Read-PantheonKeysText -Text (Read-PantheonZipText -ZipPath $ZipPath -Name 'Pantheon/helper/release-keys.json')
    if (-not $inside.ready) { throw 'The zip has no release keys in it, so copies updated to it could never check a signature. Put the public keys in helper\release-keys.json and build it again.' }
    $before = Get-PantheonLastReleaseKeys -RepoRoot $RepoRoot -Version $version
    if ($before.keys.problem) { throw "The release keys in $($before.tag) can't be read." }
    $trusted = $(if ($before.keys.ready) { $before.keys } else { $inside })
    $key = Get-PantheonKeyPublicHalf -Path $KeyFile -Use '' -Passphrase $Passphrase
    if (-not $trusted.keys.ContainsKey($key.id)) { throw "Key $($key.id) is not one that players' copies trust ($(if ($before.keys.ready) { $before.tag } else { 'this first signed release' })): they would refuse this release. Sign with a key they know." }
    $sha = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    $lines = Get-PantheonSignedLines -Version $version -Bytes (Get-Item -LiteralPath $ZipPath).Length -Sha256 $sha -KeyId $key.id
    $tmp = [System.IO.Path]::GetTempFileName(); $sig = $tmp + '.sig'
    try {
        [System.IO.File]::WriteAllText($tmp, $lines, $script:SigningAscii)
        [void](Invoke-PantheonOpenSsl -Passphrase $Passphrase -Failure 'The release could not be signed.' -Arguments @('dgst', '-sha256', '-sign', $KeyFile, '-passin', 'env:PANTHEON_SIGN_PASS', '-out', $sig, $tmp))
        $text = $lines + 'signature: ' + [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($sig)) + "`n"
    } finally { foreach ($f in $tmp, $sig) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force } } }
    Test-PantheonSignedFile -Path $ZipPath -Signed (Test-PantheonReleaseSignature -Text $text -Version $version -Keys $trusted)
    $out = $ZipPath + '.signed.txt'
    [System.IO.File]::WriteAllText($out, $text, $script:SigningAscii)
    $note = $(if (-not $inside.keys.ContainsKey($key.id)) { "This release retires the key it is signed with: the next one needs one of $(@($inside.keys.Keys) -join ', ')." } else { '' })
    return [pscustomobject]@{ path = $out; version = $version; keyId = $key.id; sha256 = $sha; note = $note }
}

Export-ModuleMember -Function Get-PantheonOpenSsl, New-PantheonReleaseKeyFile, Write-PantheonReleaseKeys, New-PantheonReleaseSignature
