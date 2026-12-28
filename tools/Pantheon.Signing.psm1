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

function Read-PantheonPassphrase {
    # Asks for the passphrase, showing stars. Windows' own prompt takes Ctrl+V as one odd character instead of pasting
    # (seen on 2026-12-27, making the real key), so that character alone means: what is on the clipboard. Any other
    # character that can't be seen is refused, since it could not be typed again. $Ask and $Paste: for the checks.
    param([string]$Words, [scriptblock]$Ask = { param($Say) (New-Object System.Net.NetworkCredential('', (Read-Host -AsSecureString $Say))).Password },
        [scriptblock]$Paste = { [string](Get-Clipboard -Raw) })
    $text = [string](& $Ask $Words)
    if ($text -match '^\x16$') { $text = ([string](& $Paste)).TrimEnd("`r", "`n"); if (-not $text) { throw 'There was nothing to paste.' } }
    if ($text -match '[\x00-\x1f]') { throw 'The passphrase holds a character that is not text, perhaps from a paste. Nothing was done: start again.' }
    return $text
}

function Read-PantheonKeyPassphrase {
    # Asks for the passphrase until it opens the key, three times at most, so that a slip doesn't end the window.
    param([string]$KeyFile, [string]$Words, [scriptblock]$Read = { param($Say) Read-PantheonPassphrase $Say })
    for ($try = 1; ; $try++) {
        try {
            $text = [string](& $Read $Words)
            [void](Get-PantheonKeyPublicHalf -Path $KeyFile -Use '' -Passphrase $text)
            return $text
        } catch { if ($try -ge 3) { throw }; Write-Host "$($_.Exception.Message) Try again." }
    }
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

function Move-PantheonSpareKey {
    # The spare's way off the PC, with the maintainer doing the upload: shows the folder with spare.key picked and the
    # cloud storage's page, asks, and deletes this PC's copy only on the typed word "uploaded". Any other answer keeps it.
    # Returns $true when the spare is gone from here. $Show (a kind, 'file' or 'page', and what) and $Ask: for the checks.
    param([string]$Dir, [string]$Page = 'https://drive.google.com/drive/my-drive',
        [scriptblock]$Show = { param($Kind, $What) if ($Kind -eq 'file') { Start-Process explorer.exe -ArgumentList ('/select,"' + $What + '"') } else { Start-Process $What } },
        [scriptblock]$Ask = { param($Words) Read-Host $Words })
    $spare = Join-Path $Dir 'spare.key'
    if (-not (Test-Path -LiteralPath $spare)) { return $true }
    # Without the everyday key or the public halves here, the spare may be all there is: it stays.
    foreach ($f in 'everyday.key', 'release-keys.json') { if (-not (Test-Path -LiteralPath (Join-Path $Dir $f))) { throw "$f is missing from $Dir, so spare.key is left where it is." } }
    & $Show 'page' $Page
    & $Show 'file' $spare
    $said = [string](& $Ask 'When spare.key shows in your Drive, type uploaded to delete it from this PC (Enter keeps it)')
    if ($said.Trim() -ne 'uploaded') { return $false }
    Remove-Item -LiteralPath $spare -Force
    return $true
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

function Test-PantheonReleaseKeyFile {
    # A trial: does the passphrase open this key, and is it one Pantheon trusts? Signs a line that says it is only a
    # trial, checks it against the public half in $KeysPath and throws it away. No updater accepts such a signature: a
    # release's signed text starts with other words. Returns { id, use }; throws with a plain reason.
    param([string]$KeyFile, [string]$Passphrase, [string]$KeysPath = (Get-PantheonReleaseKeysPath))
    $keys = Read-PantheonReleaseKeys -Path $KeysPath
    if (-not $keys.ready) { throw 'This Pantheon has no release keys to compare with yet.' }
    $id = (Get-PantheonKeyPublicHalf -Path $KeyFile -Use '' -Passphrase $Passphrase).id
    if (-not $keys.keys.ContainsKey($id)) { throw "The passphrase opens the key, but Pantheon does not know key $id." }
    $tmp = [System.IO.Path]::GetTempFileName(); $sig = $tmp + '.sig'
    $rsa = [System.Security.Cryptography.RSA]::Create()
    try {
        $words = $script:SigningAscii.GetBytes("Pantheon key trial, not a release`n")
        [System.IO.File]::WriteAllBytes($tmp, $words)
        [void](Invoke-PantheonOpenSsl -Passphrase $Passphrase -Failure 'The key opened, but could not sign.' -Arguments @('dgst', '-sha256', '-sign', $KeyFile, '-passin', 'env:PANTHEON_SIGN_PASS', '-out', $sig, $tmp))
        $p = New-Object System.Security.Cryptography.RSAParameters
        $p.Modulus = $keys.keys[$id].modulus; $p.Exponent = $keys.keys[$id].exponent
        $rsa.ImportParameters($p)
        if (-not $rsa.VerifyData($words, [System.IO.File]::ReadAllBytes($sig), [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)) { throw 'The trial signature does not match the public key in Pantheon.' }
    } finally { $rsa.Dispose(); foreach ($f in $tmp, $sig) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force } } }
    return [pscustomobject]@{ id = $id; use = $keys.keys[$id].use }
}

function Get-PantheonSigningTerms {
    # What has to be right before a zip can be signed, none of which needs the key: it holds the version its name says
    # and release keys, and the keys players' copies have now are known. Returns { version, inside, trusted, by }.
    param([string]$ZipPath, [string]$RepoRoot)
    if (-not (Test-Path -LiteralPath $ZipPath)) { throw "There is no $ZipPath. Build it first (tools\Build-Release.ps1)." }
    $versionText = Read-PantheonZipText -ZipPath $ZipPath -Name 'Pantheon/version.json'
    if (-not $versionText) { throw 'The zip does not hold Pantheon.' }
    $version = [string]($versionText | ConvertFrom-Json).version
    if ((Split-Path -Leaf $ZipPath) -cne "Pantheon-$version.zip") { throw "The zip holds version $version, which its name does not say." }
    $inside = Read-PantheonKeysText -Text (Read-PantheonZipText -ZipPath $ZipPath -Name 'Pantheon/helper/release-keys.json')
    if (-not $inside.ready) { throw 'The zip has no release keys in it, so copies updated to it could never check a signature. Put the public keys in helper\release-keys.json and build it again.' }
    $before = Get-PantheonLastReleaseKeys -RepoRoot $RepoRoot -Version $version
    if ($before.keys.problem) { throw "The release keys in $($before.tag) can't be read." }
    if ($before.keys.ready) { return [pscustomobject]@{ version = $version; inside = $inside; trusted = $before.keys; by = $before.tag } }
    return [pscustomobject]@{ version = $version; inside = $inside; trusted = $inside; by = 'this first signed release' }
}

function New-PantheonReleaseSignature {
    # Signs a release zip and writes <zip>.signed.txt. Checks first that the copies players have now will accept it, and
    # afterwards, with the very code those copies run, that they do. Returns { path, version, keyId, sha256, note }.
    param([string]$ZipPath, [string]$KeyFile, [string]$Passphrase, [string]$RepoRoot)
    $terms = Get-PantheonSigningTerms -ZipPath $ZipPath -RepoRoot $RepoRoot
    $version = $terms.version; $inside = $terms.inside; $trusted = $terms.trusted
    $key = Get-PantheonKeyPublicHalf -Path $KeyFile -Use '' -Passphrase $Passphrase
    if (-not $trusted.keys.ContainsKey($key.id)) { throw "Key $($key.id) is not one that players' copies trust ($($terms.by)): they would refuse this release. Sign with a key they know." }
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

function Test-PantheonReleaseSigned {
    # Whether players' copies will accept the .signed.txt beside this zip: checked with the code those copies run. Needs
    # no key and no passphrase, so whoever publishes can ask. Returns { path, version, keyId }; throws with a plain reason.
    param([string]$ZipPath, [string]$RepoRoot)
    $terms = Get-PantheonSigningTerms -ZipPath $ZipPath -RepoRoot $RepoRoot
    $path = $ZipPath + '.signed.txt'
    if (-not (Test-Path -LiteralPath $path)) { throw "Pantheon $($terms.version) is not signed." }
    $signed = Test-PantheonReleaseSignature -Text ([System.IO.File]::ReadAllText($path)) -Version $terms.version -Keys $terms.trusted
    Test-PantheonSignedFile -Path $ZipPath -Signed $signed
    return [pscustomobject]@{ path = $path; version = $terms.version; keyId = $signed.keyId }
}

function Open-PantheonSigningWindow {
    # Opens tools\Sign-Release.ps1 in a window of its own on the maintainer's desktop and waits for its end. Whoever calls
    # this (a release script, an assistant) learns only its exit code: the passphrase is typed into that window, and
    # nothing in it is redirected or kept. After $Minutes the window is closed, so that no forgotten prompt stays open.
    # Returns 'done', 'failed' or 'late'. $Open: for the checks.
    param([string]$KeyFile = '', [string]$Version = '', [switch]$Trial, [double]$Minutes = 30,
        [scriptblock]$Open = { param($Arguments) Start-Process -FilePath powershell.exe -ArgumentList $Arguments -WindowStyle Normal -PassThru })
    # A process of a service has no desktop: its window would wait where nobody can see it.
    if ($env:OS -eq 'Windows_NT') { $me = [System.Diagnostics.Process]::GetCurrentProcess(); try { if ($me.SessionId -eq 0) { throw 'This runs without a desktop, so a window would not be seen. Double-click tools\Sign-Release.cmd instead.' } } finally { $me.Dispose() } }
    $line = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'Sign-Release.ps1') + '" -Window'
    if ($Trial) { $line += ' -Trial' }
    if ($Version) { if ($Version -notmatch '^\d+(\.\d+){1,3}$') { throw "$Version is not a version." }; $line += " -Version $Version" }
    if ($KeyFile) { if ($KeyFile.Contains('"')) { throw 'The key file''s path holds a quote.' }; $line += ' -KeyFile "' + $KeyFile + '"' }
    $window = & $Open $line
    try {
        [void]$window.Handle   # (without this, Windows PowerShell can't tell the exit code afterwards)
        if (-not $window.WaitForExit([int]($Minutes * 60000))) { try { $window.Kill() } catch { Write-Verbose $_.Exception.Message }; return 'late' }
        if ($window.ExitCode -eq 0) { return 'done' }
        return 'failed'
    } finally { $window.Dispose() }
}

Export-ModuleMember -Function Get-PantheonOpenSsl, Read-PantheonPassphrase, Read-PantheonKeyPassphrase, Get-PantheonSigningTerms, Test-PantheonReleaseSigned, Open-PantheonSigningWindow, New-PantheonReleaseKeyFile, Write-PantheonReleaseKeys, Move-PantheonSpareKey, Test-PantheonReleaseKeyFile, New-PantheonReleaseSignature
