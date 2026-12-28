<#
.SYNOPSIS
    The checks of signed updates: making keys, signing, and what the updater installs and refuses. Throwaway keys only.
.DESCRIPTION
    One file for every run: tools\Test-Pantheon.ps1 (its 'install' block, Windows PowerShell 5.1), tools/test-cloud.sh
    (its 'signing' step) and the GitHub check on Windows. It writes one line a check, "ok   <name>" or "FAIL <name>",
    then "<n> checks, <m> failed". The keys are made afresh each time and deleted with the scratch folder; it reads no
    real key, sends nothing, and installs only into the scratch folder.
#>
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $repo 'helper/Pantheon.AppUpdate.psm1') -Force -DisableNameChecking
Import-Module (Join-Path $repo 'helper/Pantheon.Signature.psm1') -DisableNameChecking
Import-Module (Join-Path $repo 'tools/Pantheon.Signing.psm1') -Force -DisableNameChecking
Add-Type -AssemblyName System.IO.Compression.FileSystem
$script:sigRun = 0; $script:sigBad = 0
function Test-Sig([string]$Name, [scriptblock]$Body) {
    $script:sigRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:sigBad++; Write-Output "FAIL $Name$said" }
}
function Get-Refusal([scriptblock]$Body) { try { [void](& $Body); return '' } catch { return $_.Exception.Message } }

$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-signing-' + [guid]::NewGuid().ToString('N'))
$wasRoot = $env:PANTHEON_INSTALL_ROOT
try {
    New-Item -ItemType Directory -Path $scratch | Out-Null
    $env:PANTHEON_INSTALL_ROOT = Join-Path $scratch 'install'
    $pass = 'made up for this run only'
    $keyPath = { param($n) Join-Path $scratch "$n.key" }
    $pub = @{}
    foreach ($n in 'everyday', 'spare', 'stranger') { $pub[$n] = New-PantheonReleaseKeyFile -Path (& $keyPath $n) -Use $n -Passphrase $pass }
    $list = { param($name, $keys) $p = Join-Path $scratch "$name.json"; Write-PantheonReleaseKeys -Path $p -Keys $keys; $p }
    $both = & $list 'both' @($pub.everyday, $pub.spare)
    $spareOnly = & $list 'spare-only' @($pub.spare)
    $strangers = & $list 'strangers' @($pub.stranger)
    $none = & $list 'none' @()

    # A made-up repository whose tags are the earlier releases: v0.1.0 before signing, v0.2.0 with both keys.
    $rel = Join-Path $scratch 'repo'; New-Item -ItemType Directory -Path (Join-Path $rel 'helper') -Force | Out-Null
    $git = { param([string[]]$a) $was = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { [void](& git -C $rel -c user.name=made-up -c user.email=made-up@example.invalid -c core.autocrlf=false -c commit.gpgsign=false -c tag.gpgsign=false @a 2>&1) } finally { $ErrorActionPreference = $was }; if ($LASTEXITCODE) { throw "git $($a -join ' ') failed" } }
    & $git @('init', '-q')
    [IO.File]::WriteAllText((Join-Path $rel 'version.json'), '{ "version": "0.1.0" }')
    & $git @('add', '-A'); & $git @('commit', '-q', '-m', 'made up'); & $git @('tag', 'v0.1.0')

    # A release zip with this version and these keys in it; $Mark makes two zips of one version differ.
    $build = {
        param([string]$Folder, [string]$Version, [string]$KeysFile, [string]$Mark = '')
        $dir = Join-Path $scratch $Folder; $app = Join-Path $dir 'stage/Pantheon'
        New-Item -ItemType Directory -Path (Join-Path $app 'helper') -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $app 'version.json'), ('{ "version": "' + $Version + '" }'))
        [IO.File]::WriteAllText((Join-Path $app 'helper/Start-Pantheon.ps1'), "# made up $Mark")
        if ($KeysFile) { Copy-Item -LiteralPath $KeysFile -Destination (Join-Path $app 'helper/release-keys.json') }
        $zip = Join-Path $dir "Pantheon-$Version.zip"
        [IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $dir 'stage'), $zip)
        [IO.File]::WriteAllText("$zip.sha256.txt", (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash)
        $zip
    }
    $sign = { param($Zip, $Key) New-PantheonReleaseSignature -ZipPath $Zip -KeyFile (& $keyPath $Key) -Passphrase $pass -RepoRoot $rel }
    # An installed copy of $Running meets a release: the answer, and the page's status before it.
    $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'data') }; $user = [pscustomobject]@{ appUpdateCheck = 'on'; appAutoUpdate = 'off' }
    $meet = {
        param([string]$Running, [string]$KeysFile, [string]$Tag, [string]$Zip, [string]$SignText, [string]$ShaFile = "$Zip.sha256.txt")
        $copy = Join-Path $scratch 'running'; New-Item -ItemType Directory -Path $copy -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $copy 'version.json'), ('{ "version": "' + $Running + '" }'))
        $assets = @(@{ name = "Pantheon-$Tag.zip"; browser_download_url = $Zip }, @{ name = "Pantheon-$Tag.zip.sha256.txt"; browser_download_url = $ShaFile })
        if ($SignText) { $sf = Join-Path $scratch 'offered.signed.txt'; [IO.File]::WriteAllText($sf, $SignText); $assets += @{ name = "Pantheon-$Tag.zip.signed.txt"; browser_download_url = $sf } }
        $env:PANTHEON_APPUPDATE_SOURCE = Join-Path $scratch 'release.json'
        [IO.File]::WriteAllText($env:PANTHEON_APPUPDATE_SOURCE, (ConvertTo-Json -Depth 4 -InputObject @{ tag_name = "v$Tag"; name = "Pantheon $Tag"; html_url = ''; body = ''; published_at = ''; assets = $assets }))
        [void](Invoke-PantheonAppUpdateCheck -Settings $set -NowMs 1)
        $st = Get-PantheonAppUpdateStatus -Settings $set -User $user -Current $Running -RepoRoot $copy -KeysPath $KeysFile
        $r = Install-PantheonAppUpdate -Settings $set -RepoRoot $copy -NowMs 2 -KeysPath $KeysFile
        $cur = Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt'
        [pscustomobject]@{ ok = $r.ok; problem = [string]$r.problem; can = $st.canInstall; blocked = $st.blocked; signed = $st.signed
            current = $(if (Test-Path -LiteralPath $cur) { [IO.File]::ReadAllText($cur) } else { '' })
            left = @(Get-ChildItem -LiteralPath (Join-Path $set.DataRoot 'updates') -Force -ErrorAction SilentlyContinue).Count + @(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_INSTALL_ROOT 'versions') -Filter '*.part' -ErrorAction SilentlyContinue).Count }
    }

    # --- Keys ---
    Test-Sig 'The key list this Pantheon ships can be read, and has an everyday key and a spare' { $k = Read-PantheonReleaseKeys; -not $k.problem -and $k.ready -and @($k.keys.Values | Where-Object { $_.use -eq 'spare' }).Count -eq 1 -and @($k.keys.Values | Where-Object { $_.use -eq 'everyday' }).Count -eq 1 }
    Test-Sig 'A private key is written encrypted, with nothing left beside it, and opens only with its passphrase' {
        $text = [IO.File]::ReadAllText((& $keyPath 'everyday'))
        $text.StartsWith('-----BEGIN ENCRYPTED PRIVATE KEY-----') -and -not (Test-Path -LiteralPath ((& $keyPath 'everyday') + '.part')) -and -not $env:PANTHEON_SIGN_PASS -and
            (Get-Refusal { New-PantheonReleaseSignature -ZipPath (& $build 'wrong-pass' '0.2.0' $both) -KeyFile (& $keyPath 'everyday') -Passphrase 'not the passphrase' -RepoRoot $rel }) -match 'passphrase'
    }
    Test-Sig 'A key is never overwritten' { (Get-Refusal { New-PantheonReleaseKeyFile -Path (& $keyPath 'spare') -Use 'spare' -Passphrase $pass }) -match 'not overwritten' }

    Test-Sig 'A trial shows that a passphrase opens a key Pantheon knows; a wrong passphrase, an unknown key and an empty list are told apart' {
        $t = Test-PantheonReleaseKeyFile -KeyFile (& $keyPath 'everyday') -Passphrase $pass -KeysPath $both
        $t.use -eq 'everyday' -and $t.id -eq $pub.everyday.id -and
            (Get-Refusal { Test-PantheonReleaseKeyFile -KeyFile (& $keyPath 'everyday') -Passphrase 'not the passphrase' -KeysPath $both }) -match 'Is the passphrase right' -and
            (Get-Refusal { Test-PantheonReleaseKeyFile -KeyFile (& $keyPath 'stranger') -Passphrase $pass -KeysPath $both }) -match 'does not know key' -and
            (Get-Refusal { Test-PantheonReleaseKeyFile -KeyFile (& $keyPath 'everyday') -Passphrase $pass -KeysPath $none }) -match 'no release keys'
    }
    Test-Sig 'A passphrase is taken as typed, Ctrl+V takes the clipboard, and an empty paste or a stray character is refused' {
        $ctrlV = [regex]::Unescape('\x16')
        (Read-PantheonPassphrase 'x' -Ask { 'typed in full' } -Paste { 'clipboard' }) -ceq 'typed in full' -and
            (Read-PantheonPassphrase 'x' -Ask { $ctrlV } -Paste { "from the clipboard`r`n" }) -ceq 'from the clipboard' -and
            (Get-Refusal { Read-PantheonPassphrase 'x' -Ask { $ctrlV } -Paste { '' } }) -match 'nothing to paste' -and
            (Get-Refusal { Read-PantheonPassphrase 'x' -Ask { 'abc' + $ctrlV } -Paste { 'clipboard' } }) -match 'not text'
    }
    Test-Sig 'A wrong passphrase can be tried again, three times in all' {
        $script:sigSaid = New-Object System.Collections.Queue; foreach ($w in 'wrong', '', $pass) { $script:sigSaid.Enqueue($w) }
        $third = (Read-PantheonKeyPassphrase -KeyFile (& $keyPath 'everyday') -Words 'x' -Read { $script:sigSaid.Dequeue() } 6>$null) -ceq $pass
        foreach ($w in 'wrong', 'wrong', 'wrong', $pass) { $script:sigSaid.Enqueue($w) }
        $third -and (Get-Refusal { Read-PantheonKeyPassphrase -KeyFile (& $keyPath 'everyday') -Words 'x' -Read { $script:sigSaid.Dequeue() } 6>$null }) -match 'Is the passphrase right' -and $script:sigSaid.Count -eq 1
    }
    Test-Sig 'The signing window: how it ended is told, one left open is closed, and nothing odd gets onto its command line' {
        # (a stand-in for the window: the same PowerShell, which ends with a number or waits; in this console, so that no window comes up over a game)
        $shell = [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
        $open = { param($a) $script:sigLine = $a; Start-Process -FilePath $shell -ArgumentList "-NoProfile -Command $does" -NoNewWindow -PassThru }
        $does = 'exit 0'; $a = Open-PantheonSigningWindow -Trial -KeyFile 'C:\made up\x.key' -Open $open; $line = $script:sigLine
        $does = 'exit 1'; $b = Open-PantheonSigningWindow -Version '0.2.0' -Open $open; $line2 = $script:sigLine
        $does = 'Start-Sleep 60'; $c = Open-PantheonSigningWindow -Trial -Minutes 0.02 -Open $open
        "$a $b $c" -ceq 'done failed late' -and $line -match 'Sign-Release\.ps1" -Window -Trial -KeyFile "C:\\made up\\x\.key"$' -and $line2 -match '-Window -Version 0\.2\.0$' -and
            (Get-Refusal { Open-PantheonSigningWindow -Version '1.0 -x' -Open $open }) -match 'not a version' -and (Get-Refusal { Open-PantheonSigningWindow -KeyFile 'a" -x' -Open $open }) -match 'quote'
    }
    Test-Sig 'The spare leaves the PC only on the typed word, after its folder and the upload page were shown, and never when it may be the only key' {
        $dir = Join-Path $scratch 'spare folder'; New-Item -ItemType Directory -Path $dir | Out-Null
        foreach ($f in 'everyday.key', 'spare.key') { [IO.File]::WriteAllText((Join-Path $dir $f), 'made up') }
        $shown = New-Object System.Collections.ArrayList; $show = { param($k, $w) [void]$shown.Add("$k $w") }
        $alone = (Get-Refusal { Move-PantheonSpareKey -Dir $dir -Show $show -Ask { 'uploaded' } }) -match 'left where it is' -and $shown.Count -eq 0
        [IO.File]::WriteAllText((Join-Path $dir 'release-keys.json'), 'made up')
        $spare = Join-Path $dir 'spare.key'
        $kept = @('', 'yes', 'no' | Where-Object { $word = $_; -not (Move-PantheonSpareKey -Dir $dir -Show $show -Ask { $word }) -and (Test-Path -LiteralPath $spare) }).Count
        $gone = Move-PantheonSpareKey -Dir $dir -Show $show -Ask { ' Uploaded ' }
        $alone -and $kept -eq 3 -and $gone -and -not (Test-Path -LiteralPath $spare) -and (Test-Path -LiteralPath (Join-Path $dir 'everyday.key')) -and
            $shown[0] -match '^page https://drive\.google\.com/' -and $shown[1] -eq "file $spare"
    }

    # --- Getting there: a copy without keys, as all are up to the first signed release ---
    $z2 = & $build 'r2' '0.2.0' $both; $s2 = & $sign $z2 'everyday'; $t2 = [IO.File]::ReadAllText($s2.path)
    Test-Sig 'Whoever publishes can check the signature without the key; a zip that is unsigned, changed or without keys is told' {
        $q = & $build 'q2' '0.2.0' $both 'other'
        $un = (Get-Refusal { Test-PantheonReleaseSigned -ZipPath $q -RepoRoot $rel }) -match 'is not signed'
        Copy-Item -LiteralPath $s2.path -Destination "$q.signed.txt"
        (Test-PantheonReleaseSigned -ZipPath $z2 -RepoRoot $rel).keyId -eq $pub.everyday.id -and $un -and
            (Get-Refusal { Test-PantheonReleaseSigned -ZipPath $q -RepoRoot $rel }) -match 'not the file that was signed' -and
            (Get-Refusal { Get-PantheonSigningTerms -ZipPath (& $build 'q3' '0.2.0' '') -RepoRoot $rel }) -match 'no release keys'
    }
    $first = & $meet '0.1.0' $none '0.2.0' $z2 $t2
    Test-Sig 'A copy without keys goes by the checksum, and takes the first signed release' { -not $first.signed -and $first.can -and $first.ok -and $first.current -eq '0.2.0' }
    $noSum = Join-Path $scratch 'zero.txt'; [IO.File]::WriteAllText($noSum, '0' * 64)
    Test-Sig 'A copy without keys still refuses a wrong checksum' { $r = & $meet '0.1.0' $none '0.2.0' $z2 $t2 $noSum; -not $r.ok -and $r.problem -match 'checksum' }
    Test-Sig 'A copy without keys refuses its own version again and an older one, and its folder stays' {
        $mark = Join-Path $env:PANTHEON_INSTALL_ROOT 'versions/0.2.0/mark.txt'; [IO.File]::WriteAllText($mark, 'x')
        $same = & $meet '0.2.0' $none '0.2.0' $z2 $t2; $older = & $meet '0.3.0' $none '0.2.0' $z2 $t2
        -not $same.ok -and $same.problem -match 'not newer' -and -not $older.ok -and $older.problem -match 'not newer' -and (Test-Path -LiteralPath $mark) -and $older.left -eq 0
    }
    Test-Sig 'A folder of the new version already there is replaced whole, and kept aside only until the next start' {
        $r = & $meet '0.1.0' $none '0.2.0' $z2 $t2; $at = Join-Path $env:PANTHEON_INSTALL_ROOT 'versions'
        $r.ok -and $r.current -eq '0.2.0' -and -not (Test-Path -LiteralPath (Join-Path $at '0.2.0/mark.txt')) -and (Test-Path -LiteralPath (Join-Path $at '0.2.0.old/mark.txt')) -and -not (Test-Path -LiteralPath (Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt.part'))
    }
    Copy-Item -LiteralPath $both -Destination (Join-Path $rel 'helper/release-keys.json'); & $git @('add', '-A'); & $git @('commit', '-q', '-m', 'keys'); & $git @('tag', 'v0.2.0')

    # --- A copy with keys ---
    $z3 = & $build 'r3' '0.3.0' $both; $t3 = [IO.File]::ReadAllText((& $sign $z3 'everyday').path)
    $good = & $meet '0.2.0' $both '0.3.0' $z3 $t3
    Test-Sig 'A release signed by the maintainer is installed, and no download is left' { $good.signed -and $good.can -and $good.ok -and $good.current -eq '0.3.0' -and $good.left -eq 0 }
    Test-Sig 'It is read the same with Windows line ends' { (Test-PantheonReleaseSignature -Text $t3.Replace("`n", "`r`n") -Version '0.3.0' -Keys (Read-PantheonReleaseKeys -Path $both)).version -eq '0.3.0' }

    $evil = & $build 'evil' '0.4.0' $both 'someone else'
    $z4 = & $build 'r4' '0.4.0' $both; $t4 = [IO.File]::ReadAllText((& $sign $z4 'everyday').path)
    $evilSha = (Get-FileHash -LiteralPath $evil -Algorithm SHA256).Hash.ToLowerInvariant(); $evilSize = (Get-Item -LiteralPath $evil).Length
    # What someone who has taken over the GitHub account, but not the key, could offer.
    $rest = $t4.Substring($t4.IndexOf('signature: '))
    $forged = (Get-PantheonSignedLines -Version '0.4.0' -Bytes $evilSize -Sha256 $evilSha -KeyId $pub.everyday.id) + $rest
    & $git @('checkout', '-q', '-b', 'stranger', 'v0.1.0'); & $git @('tag', '-d', 'v0.2.0')
    $evil2 = & $build 'evil2' '0.4.0' $strangers 'someone else'; $byStranger = [IO.File]::ReadAllText((& $sign $evil2 'stranger').path)
    & $git @('checkout', '-q', '-'); & $git @('tag', 'v0.2.0')
    $tries = @(
        @{ name = 'without a signature'; zip = $evil; text = ''; why = 'signed by Pantheon' }
        @{ name = 'with another zip and a checksum that fits it'; zip = $evil; text = $t4; why = 'not the file that was signed' }
        @{ name = 'whose signed text was changed to fit another zip'; zip = $evil; text = $forged; why = 'not genuine' }
        @{ name = 'signed by a stranger'; zip = $evil2; text = $byStranger; why = 'does not know' }
        @{ name = 'signed by a stranger who names the maintainer''s key'; zip = $evil2; text = $byStranger.Replace($pub.stranger.id, $pub.everyday.id); why = 'not genuine' }
        @{ name = 'with an old release''s zip and signature under a new name'; zip = $z3; text = $t3; why = 'for version 0\.3\.0' }
        @{ name = 'with a damaged signature'; zip = $z4; text = $t4.Replace('signature: ', 'signature: !'); why = "can't be read" }
        @{ name = 'with extra lines in the signed text'; zip = $z4; text = "note: hello`n" + $t4; why = "can't be read" }
        @{ name = 'with a huge signed text'; zip = $z4; text = $t4 + ('x' * 5000); why = "can't be read" }
    )
    foreach ($t in $tries) {
        $r = & $meet '0.3.0' $both '0.4.0' $t.zip $t.text
        Test-Sig "Refused, with nothing changed or left: a release $($t.name)" { -not $r.ok -and $r.problem -match $t.why -and $r.current -eq '0.3.0' -and $r.left -eq 0 -and ($t.text -or (-not $r.can -and $r.blocked -match "isn't signed")) }
    }
    Test-Sig 'Refused: a genuine release older than the running copy' { $r = & $meet '0.5.0' $both '0.4.0' $z4 $t4; -not $r.can -and -not $r.ok -and $r.problem -match 'not newer' }

    $bare = & $build 'bare' '0.4.1' ''
    Test-Sig 'A release that lost its keys is not signed' { (Get-Refusal { & $sign $bare 'everyday' }) -match 'no release keys' }
    Test-Sig 'And were one signed all the same, a copy refuses it, so that no slip can switch the check off' {
        $lines = Get-PantheonSignedLines -Version '0.4.1' -Bytes (Get-Item -LiteralPath $bare).Length -Sha256 (Get-FileHash -LiteralPath $bare -Algorithm SHA256).Hash.ToLowerInvariant() -KeyId $pub.everyday.id
        $lf = Join-Path $scratch 'lines.txt'; [IO.File]::WriteAllText($lf, $lines)
        & (Get-Module Pantheon.Signing) { param($k, $p, $f) [void](Invoke-PantheonOpenSsl -Passphrase $p -Failure 'not signed' -Arguments @('dgst', '-sha256', '-sign', $k, '-passin', 'env:PANTHEON_SIGN_PASS', '-out', "$f.sig", $f)) } (& $keyPath 'everyday') $pass $lf
        $r = & $meet '0.3.0' $both '0.4.1' $bare ($lines + 'signature: ' + [Convert]::ToBase64String([IO.File]::ReadAllBytes("$lf.sig")) + "`n")
        -not $r.ok -and $r.problem -match 'no release keys of its own' -and $r.current -eq '0.3.0' -and $r.left -eq 0
    }
    $z42 = & $build 'r42' '0.4.2' $both; $t42 = [IO.File]::ReadAllText((& $sign $z42 'everyday').path)
    Test-Sig 'A copy whose key list is missing or damaged installs nothing, rather than going back to checksums' {
        $broken = Join-Path $scratch 'broken.json'; [IO.File]::WriteAllText($broken, ([IO.File]::ReadAllText($both)).Replace($pub.everyday.id, '0123456789abcdef'))
        $a = & $meet '0.3.0' $broken '0.4.2' $z42 $t42; $b = & $meet '0.3.0' (Join-Path $scratch 'nowhere.json') '0.4.2' $z42 $t42
        -not $a.ok -and -not $a.can -and $a.blocked -match 'Download Pantheon again' -and -not $b.ok -and -not $b.can -and $b.current -eq '0.3.0'
    }

    # --- A key lost or leaked ---
    $z5 = & $build 'r5' '0.5.0' $spareOnly; $t5 = [IO.File]::ReadAllText((& $sign $z5 'spare').path)
    $moved = & $meet '0.3.0' $both '0.5.0' $z5 $t5
    Test-Sig 'Everyday key lost or leaked: a release signed with the spare, which drops the old key, is installed' { $moved.ok -and $moved.current -eq '0.5.0' }
    $inside = Join-Path $moved.current 'Pantheon/helper/release-keys.json'; $now = Join-Path (Join-Path $env:PANTHEON_INSTALL_ROOT 'versions') $inside
    $z6 = & $build 'r6' '0.6.0' $both 'thief'; $t6 = [IO.File]::ReadAllText((& $sign $z6 'everyday').path)
    Test-Sig 'From then on the leaked key signs nothing that copy accepts' { $r = & $meet '0.5.0' $now '0.6.0' $z6 $t6; -not $r.ok -and $r.problem -match 'does not know' }
    Copy-Item -LiteralPath $spareOnly -Destination (Join-Path $rel 'helper/release-keys.json') -Force; & $git @('add', '-A'); & $git @('commit', '-q', '-m', 'spare only'); & $git @('tag', 'v0.5.0')
    Test-Sig 'Signing with a key that players'' copies do not know is stopped before it is published' { (Get-Refusal { & $sign (& $build 'r7' '0.7.0' $both) 'everyday' }) -match 'would refuse this release' }
    $next = & $list 'next' @($pub.stranger)
    Test-Sig 'A key can hand over to a new one, and the tool says which key comes next' { $h = & $sign (& $build 'r8' '0.8.0' $next) 'spare'; $h.keyId -eq $pub.spare.id -and $h.note -match $pub.stranger.id }
} finally {
    Remove-Item Env:PANTHEON_APPUPDATE_SOURCE -ErrorAction SilentlyContinue
    if ($null -eq $wasRoot) { Remove-Item Env:PANTHEON_INSTALL_ROOT -ErrorAction SilentlyContinue } else { $env:PANTHEON_INSTALL_ROOT = $wasRoot }
    if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force }
}
"$script:sigRun checks, $script:sigBad failed"
exit [int][bool]$script:sigBad
