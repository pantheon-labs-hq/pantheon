# Pantheon social step 1: the helper's half of friends' keys and envelopes (files only). Windows PowerShell 5.1.
#
# Asked: "Start step 1" (the owner, 2026-12-18, after deciding the social app's design). The page does every bit of
# crypto (WebCrypto, app/js/engine/social-crypto.js); this module only keeps files under <data>\social and checks
# shapes and sizes:
#   vault.bin (+ .prev)   the page's secret keys as JSON, protected with Windows DPAPI for the current Windows user
#                         (CurrentUser scope, extra entropy "Pantheon social vault v1"); never written as plain text
#   me.json, contacts.json (+ .prev), seen.json   the player's own card and settings, the friend list, ids handled
#   store\<sender 16 hex>\<id 32 hex>.pnv         envelopes received, as they came (ciphertext)
#   out\<id 32 hex>.pnv                           envelopes this player made
#   folder.json, incoming.link                    the shared folder setting; a friend link left by Open-PantheonLink.ps1
# (Commit 9) Outside <data>\social it writes only two things, both turned on by the player: its own key
# HKCU\Software\Classes\pantheon (the link switch), and its own sub-folder of the shared folder the player picks.
# It sends nothing anywhere and reads nothing outside <data>\social but the shared folder. It refuses: a vault, card or list that is not a
# JSON object; anything over its size; envelopes whose fields have the wrong sizes for their class, unknown fields,
# a time more than 10 minutes ahead, or bodies that are not a padding step; bundles of more than 2,000 envelopes.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName System.Web.Extensions

$script:SocialUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VaultEntropy = [System.Text.Encoding]::ASCII.GetBytes('Pantheon social vault v1')
$script:SocialDocs = @{ me = 262144; contacts = 2097152; seen = 1048576; folder = 4096 }
$script:EnvFields = @('p', 'id', 'from', 'dev', 'cls', 'to', 'fbox', 'eph', 'ep', 'sk', 'slot', 'prev', 't', 'exp', 'z', 'iv', 'bh', 'ct', 'sig')
$script:EnvSizes = @{
    seal  = @{ dev = 0; to = 32; fbox = 32; eph = 32; sk = 0; iv = 12; bh = 0; sig = 0 }
    scope = @{ dev = 0; to = 16; fbox = 0; eph = 0; sk = 8; iv = 12; bh = 0; sig = 64 }
    open  = @{ dev = 32; to = 0; fbox = 0; eph = 0; sk = 0; iv = 0; bh = 32; sig = 64 }
}
$script:PadSteps = @(512, 2048, 8192, 32768, 131072, 458752)
$script:MaxStoreBytes = 200MB
$script:MaxBundleEnvelopes = 2000

function Get-PantheonSocialRoot { param($Settings) return (Join-Path $Settings.DataRoot 'social') }

function New-PantheonSocialJsonReader {
    $js = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $js.MaxJsonLength = [int]::MaxValue
    $js.RecursionLimit = 64
    return $js
}

function Write-PantheonSocialFile {
    # Atomic: a .part file, then the old one copied to .prev (-KeepPrev), then the .part put in its place in one step.
    param([string]$Path, [byte[]]$Bytes, [switch]$KeepPrev)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $part = $Path + '.part'
    [System.IO.File]::WriteAllBytes($part, $Bytes)
    Move-PantheonFileOver -From $part -To $Path -Prev $(if ($KeepPrev) { $Path + '.prev' } else { '' })
}

function Test-PantheonSocialJsonObject {
    # $true when the text is one JSON object (the page's own formats are all objects).
    param([string]$Text)
    if (-not $Text) { return $false }
    try { $o = (New-PantheonSocialJsonReader).DeserializeObject($Text) } catch { return $false }
    return ($o -is [System.Collections.Generic.Dictionary[string, object]])
}

# ---- the vault ----
# (0.1.91, 2026-12-20) Windows can refuse DPAPI for the user (seen on a PC after a restart: "Access is denied" for
# CurrentUser, in any program). A vault this PC cannot open is never taken for no vault: it is "locked", the page says
# so, and nothing is written over it until it opens again. A new seal is opened again before it replaces the file.
# Tests make DPAPI fail with PANTHEON_TEST_DPAPI = 'fail' (both ways), 'unprotect' or 'protect' (PANTHEON_TEST=1 only).
function Invoke-PantheonVaultDpapi {
    param([byte[]]$Bytes, [switch]$Protect)
    $fail = $(if ($env:PANTHEON_TEST -eq '1') { [string]$env:PANTHEON_TEST_DPAPI } else { '' })
    if ($fail -eq 'fail' -or ($Protect -and $fail -eq 'protect') -or (-not $Protect -and $fail -eq 'unprotect')) { throw (New-Object System.Security.Cryptography.CryptographicException('Access is denied. (test)')) }
    if ($Protect) { return [System.Security.Cryptography.ProtectedData]::Protect($Bytes, $script:VaultEntropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser) }
    return [System.Security.Cryptography.ProtectedData]::Unprotect($Bytes, $script:VaultEntropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
}
$script:VaultLockedWords = 'Windows can''t unlock your friends identity right now (it refused: {0}). Your identity file is kept as it is and nothing is written over it. Restart Windows or sign out and in again, then press Try again.'

function Get-PantheonSocialVaultState {
    # @{ state = 'none' (no vault file) | 'ok' (text; from = 'main' or 'prev') | 'locked' (a file is there and none opens:
    # problem says why; words, for the player) }.
    param($Settings)
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'vault.bin'
    $problem = ''; $any = $false
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        $any = $true
        try {
            $text = $script:SocialUtf8.GetString((Invoke-PantheonVaultDpapi -Bytes ([System.IO.File]::ReadAllBytes($candidate))))
            if (Test-PantheonSocialJsonObject -Text $text) { return [ordered]@{ state = 'ok'; text = $text; from = $(if ($candidate -eq $path) { 'main' } else { 'prev' }); problem = ''; words = '' } }
            if (-not $problem) { $problem = 'the file opened but holds no identity' }
        } catch { if (-not $problem) { $problem = [string]$_.Exception.Message.Trim().TrimEnd('.') } }
    }
    if (-not $any) { return [ordered]@{ state = 'none'; text = $null; from = ''; problem = ''; words = '' } }
    return [ordered]@{ state = 'locked'; text = $null; from = ''; problem = $problem; words = ($script:VaultLockedWords -f $problem) }
}

function Save-PantheonSocialVault {
    # Keeps the page's vault JSON, DPAPI-protected. Returns @{ ok } or @{ ok = $false; error; locked }. Never writes over
    # a vault this PC cannot open, and never replaces the file with a seal that does not open again.
    param($Settings, [string]$Text)
    if (-not $Text -or $Text.Length -gt 1048576) { return [ordered]@{ ok = $false; error = 'The vault is empty or too large.' } }
    if (-not (Test-PantheonSocialJsonObject -Text $Text)) { return [ordered]@{ ok = $false; error = 'The vault is not a JSON object.' } }
    $now = Get-PantheonSocialVaultState -Settings $Settings
    if ($now.state -eq 'locked') { return [ordered]@{ ok = $false; locked = $true; error = ($script:VaultLockedWords -f $now.problem) } }
    try {
        $sealed = Invoke-PantheonVaultDpapi -Bytes ($script:SocialUtf8.GetBytes($Text)) -Protect
        $again = $script:SocialUtf8.GetString((Invoke-PantheonVaultDpapi -Bytes $sealed))
        if ($again -ne $Text) { throw 'the sealed identity did not open again the same' }
    } catch { return [ordered]@{ ok = $false; locked = $true; error = ($script:VaultLockedWords -f ([string]$_.Exception.Message).Trim().TrimEnd('.')) } }
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'vault.bin'
    # Read from .prev (the main file would not open): the main file is set aside, so the copy that opened stays as .prev.
    if ($now.state -eq 'ok' -and $now.from -eq 'prev' -and (Test-Path -LiteralPath $path)) { Move-Item -LiteralPath $path -Destination ($path + '.unread-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) }
    Write-PantheonSocialFile -Path $path -Bytes $sealed -KeepPrev
    return [ordered]@{ ok = $true }
}

# ---- the small documents: me, contacts, seen ----
function Read-PantheonSocialDoc {
    param($Settings, [string]$Name)
    if (-not $script:SocialDocs.ContainsKey($Name)) { return $null }
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) ($Name + '.json')
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        $text = $null
        for ($i = 1; $null -eq $text; $i++) {   # held open by another program (a backup, a virus scan): waited for, then it throws
            try { $text = [System.IO.File]::ReadAllText($candidate, $script:SocialUtf8) }
            catch { if ($i -ge 6 -or -not [System.IO.File]::Exists($candidate)) { throw }; Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91) }
        }
        if (Test-PantheonSocialJsonObject -Text $text) { return $text }
    }
    return $null
}

function Test-PantheonSocialDocDamaged {
    # Whether a document is there of which neither copy can be read. Never the same as "none yet": an empty friend list
    # in its place would be saved over it, and what friends sent would be forgotten.
    param($Settings, [string]$Name)
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) ($Name + '.json')
    return ([bool](([System.IO.File]::Exists($path)) -or ([System.IO.File]::Exists($path + '.prev'))) -and $null -eq (Read-PantheonSocialDoc -Settings $Settings -Name $Name))
}

function Save-PantheonSocialDoc {
    param($Settings, [string]$Name, [string]$Text)
    if (-not $script:SocialDocs.ContainsKey($Name)) { return [ordered]@{ ok = $false; error = 'No such document.' } }
    if (-not $Text -or $Text.Length -gt $script:SocialDocs[$Name]) { return [ordered]@{ ok = $false; error = 'Empty or too large.' } }
    if (-not (Test-PantheonSocialJsonObject -Text $Text)) { return [ordered]@{ ok = $false; error = 'Not a JSON object.' } }
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) ($Name + '.json')
    Move-PantheonDamagedAside -Path $path -Good { param($T) Test-PantheonSocialJsonObject -Text $T }   # (kept as <name>.json.unreadable-<ms>, the newest four)
    Write-PantheonSocialFile -Path $path -Bytes ($script:SocialUtf8.GetBytes($Text)) -KeepPrev
    return [ordered]@{ ok = $true }
}

# ---- envelopes ----
function Get-PantheonB64uLength {
    # The decoded length of strict base64url text, or -1.
    param($Value)
    if ($null -eq $Value) { return 0 }
    if (-not ($Value -is [string])) { return -1 }
    if ($Value -notmatch '^[A-Za-z0-9_-]*$' -or ($Value.Length % 4) -eq 1) { return -1 }
    return [int][math]::Floor($Value.Length * 3 / 4)
}

function Test-PantheonEnvelopeShape {
    # $null when the envelope (a dictionary from the JSON reader) has the right shape; else the reason.
    param($Envelope, [double]$NowMs)
    if (-not ($Envelope -is [System.Collections.Generic.Dictionary[string, object]])) { return 'not an envelope' }
    foreach ($k in $Envelope.Keys) { if ($script:EnvFields -notcontains $k) { return 'unknown field' } }
    if ([string]$Envelope['p'] -ne 'PNV1') { return 'not a PNV1 envelope' }
    $cls = [string]$Envelope['cls']
    if (-not $script:EnvSizes.ContainsKey($cls)) { return 'unknown class' }
    if ((Get-PantheonB64uLength $Envelope['id']) -ne 16 -or (Get-PantheonB64uLength $Envelope['from']) -ne 32) { return 'id or from has the wrong size' }
    foreach ($k in $script:EnvSizes[$cls].Keys) {
        $v = $null; if ($Envelope.ContainsKey($k)) { $v = $Envelope[$k] }
        if ((Get-PantheonB64uLength $v) -ne $script:EnvSizes[$cls][$k]) { return ($k + ' has the wrong size') }
    }
    foreach ($k in @('slot', 'prev')) {
        $v = $null; if ($Envelope.ContainsKey($k)) { $v = $Envelope[$k] }
        $n = Get-PantheonB64uLength $v
        if ($n -ne 0 -and $n -ne 16) { return ($k + ' has the wrong size') }
    }
    foreach ($k in @('ep', 't', 'exp')) {
        if ($Envelope.ContainsKey($k) -and -not ($Envelope[$k] -is [int] -or $Envelope[$k] -is [long] -or $Envelope[$k] -is [decimal] -or $Envelope[$k] -is [double])) { return ('bad ' + $k) }
    }
    $t = 0.0; if ($Envelope.ContainsKey('t')) { $t = [double]$Envelope['t'] }
    if ($NowMs -gt 0 -and $t -gt $NowMs + 600000) { return 'made in the future' }
    $body = Get-PantheonB64uLength $Envelope['ct']
    if ($cls -ne 'open') { $body -= 16 }
    if ($script:PadSteps -notcontains $body) { return 'the body is not a padding step' }
    return $null
}

function ConvertFrom-PantheonB64u {
    param([string]$Text)
    $s = $Text.Replace('-', '+').Replace('_', '/')
    switch ($s.Length % 4) { 2 { $s += '==' } 3 { $s += '=' } }
    return [Convert]::FromBase64String($s)
}

function Get-PantheonHex { param([byte[]]$Bytes) return (($Bytes | ForEach-Object { $_.ToString('x2') }) -join '') }

function Get-PantheonSenderFolder {
    # The first 16 hex of SHA-256 of the sender's identity key.
    param([string]$From)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (Get-PantheonHex -Bytes ($sha.ComputeHash((ConvertFrom-PantheonB64u -Text $From)))).Substring(0, 16) } finally { $sha.Dispose() }
}

function Import-PantheonSocialBundle {
    # A share bundle's text (PNB1): each well-shaped envelope kept in store; returns @{ ok; added; known; bad; from }
    # or @{ ok = $false; error }. The page checks every signature and opens what it can.
    # (Moderation) RelayHashes: from the relay's inbox only, id -> the relay's hash; kept beside the envelope (<id>.rh).
    # (Security review, 2026-12-25) RelayMarks: also from the inbox only, id -> 'req', 'filtered' or 'mail' (how the relay
    # passed it on); kept as <id>.rm. An envelope from a share file or the shared folder has none.
    param($Settings, [string]$Text, [double]$NowMs, [hashtable]$RelayHashes, [hashtable]$RelayMarks)
    if (-not $Text -or $Text.Length -gt 32MB) { return [ordered]@{ ok = $false; error = 'The file is empty or too large.' } }
    try { $o = (New-PantheonSocialJsonReader).DeserializeObject($Text) } catch { return [ordered]@{ ok = $false; error = 'This is not a Pantheon share file (it is not JSON).' } }
    if (-not ($o -is [System.Collections.Generic.Dictionary[string, object]]) -or [string]$o['p'] -ne 'PNB1' -or -not $o.ContainsKey('envs') -or -not ($o['envs'] -is [object[]])) {
        return [ordered]@{ ok = $false; error = 'This is not a Pantheon share file.' }
    }
    if ($o['envs'].Count -gt $script:MaxBundleEnvelopes) { return [ordered]@{ ok = $false; error = 'The share file holds too many pieces to be real.' } }
    $js = New-PantheonSocialJsonReader
    $store = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'store'
    $added = 0; $known = 0; $bad = 0; $senders = New-Object System.Collections.ArrayList
    foreach ($one in $o['envs']) {
        $why = Test-PantheonEnvelopeShape -Envelope $one -NowMs $NowMs
        if ($why) { $bad++; continue }
        $folder = Get-PantheonSenderFolder -From ([string]$one['from'])
        $name = (Get-PantheonHex -Bytes (ConvertFrom-PantheonB64u -Text ([string]$one['id']))) + '.pnv'
        $path = Join-Path (Join-Path $store $folder) $name
        if (Test-Path -LiteralPath $path) { $known++; continue }
        # The mark first: an envelope never stands in the store without the mark it came with.
        if ($RelayMarks -and @('req', 'filtered', 'mail') -contains [string]$RelayMarks[[string]$one['id']]) { Write-PantheonSocialFile -Path ([IO.Path]::ChangeExtension($path, '.rm')) -Bytes ($script:SocialUtf8.GetBytes([string]$RelayMarks[[string]$one['id']])) }
        Write-PantheonSocialFile -Path $path -Bytes ($script:SocialUtf8.GetBytes($js.Serialize($one)))
        if ($RelayHashes -and [string]$RelayHashes[[string]$one['id']] -match '^[0-9a-f]{64}$') { Write-PantheonSocialFile -Path ([IO.Path]::ChangeExtension($path, '.rh')) -Bytes ($script:SocialUtf8.GetBytes([string]$RelayHashes[[string]$one['id']])) }
        $added++
        if (-not $senders.Contains($folder)) { [void]$senders.Add($folder) }
    }
    Limit-PantheonSocialStore -Settings $Settings
    return [ordered]@{ ok = $true; added = $added; known = $known; bad = $bad; from = @($senders) }
}

function Limit-PantheonSocialStore {
    # Keeps the store under 200 MB: the oldest files go first.
    param($Settings)
    $store = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'store'
    if (-not (Test-Path -LiteralPath $store)) { return }
    $files = @(Get-ChildItem -LiteralPath $store -Recurse -File -Filter '*.pnv' | Sort-Object LastWriteTimeUtc)
    $total = ($files | Measure-Object -Property Length -Sum).Sum
    foreach ($f in $files) { if ($total -le $script:MaxStoreBytes) { break }; $total -= $f.Length; Remove-Item -LiteralPath $f.FullName -Force; Remove-PantheonSocialHashFile -Path $f.FullName }
}

function Get-PantheonSocialStore {
    # The envelopes kept: @(@{ id (32 hex); sender (16 hex); size; at; rh (the relay's hash) and mark ('req', 'filtered', 'mail'), when it came from its inbox }), newest first.
    param($Settings)
    $store = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'store'
    if (-not (Test-Path -LiteralPath $store)) { return @() }
    return @(Get-ChildItem -LiteralPath $store -Recurse -File -Filter '*.pnv' | Sort-Object LastWriteTimeUtc -Descending | ForEach-Object {
        $rhPath = [IO.Path]::ChangeExtension($_.FullName, '.rh'); $rh = ''
        if (Test-Path -LiteralPath $rhPath) { try { $rh = [IO.File]::ReadAllText($rhPath).Trim(); if ($rh -notmatch '^[0-9a-f]{64}$') { $rh = '' } } catch { $rh = '' } }
        $rmPath = [IO.Path]::ChangeExtension($_.FullName, '.rm'); $mark = ''
        if (Test-Path -LiteralPath $rmPath) { try { $mark = [IO.File]::ReadAllText($rmPath).Trim() } catch { $mark = 'mail' }; if (@('req', 'filtered', 'mail') -notcontains $mark) { $mark = 'mail' } }   # unreadable: not taken as a request
        [ordered]@{ id = $_.BaseName; sender = $_.Directory.Name; size = $_.Length; at = [DateTimeOffset]::new($_.LastWriteTimeUtc).ToUnixTimeMilliseconds(); rh = $rh; mark = $mark } })
}

function Get-PantheonSocialEnvelopePath {
    param($Settings, [string]$Id, [string]$Folder = 'store')
    if ($Id -notmatch '^[0-9a-f]{32}$') { return $null }
    $root = Join-Path (Get-PantheonSocialRoot -Settings $Settings) $Folder
    if (-not (Test-Path -LiteralPath $root)) { return $null }
    $hit = @(Get-ChildItem -LiteralPath $root -Recurse -File -Filter ($Id + '.pnv')) | Select-Object -First 1
    if ($hit) { return $hit.FullName }
    return $null
}

function Remove-PantheonSocialEnvelopes {
    # Deletes envelopes from the store by id; returns how many went.
    param($Settings, $Ids)
    $n = 0
    foreach ($id in @($Ids)) { $p = Get-PantheonSocialEnvelopePath -Settings $Settings -Id ([string]$id); if ($p) { Remove-Item -LiteralPath $p -Force; Remove-PantheonSocialHashFile -Path $p; $n++ } }
    return $n
}

function Remove-PantheonSocialHashFile {
    # (Moderation) The relay's hash and mark kept beside an envelope go with it.
    param([string]$Path)
    foreach ($ext in '.rh', '.rm') {
        $beside = [IO.Path]::ChangeExtension($Path, $ext)
        if (Test-Path -LiteralPath $beside) { Remove-Item -LiteralPath $beside -Force }
    }
}

function Save-PantheonSocialOut {
    # Envelopes this player made (a JSON list), each kept in out\. Returns @{ ok; kept } or @{ ok = $false; error }.
    param($Settings, [string]$Text, [double]$NowMs)
    if (-not $Text -or $Text.Length -gt 32MB) { return [ordered]@{ ok = $false; error = 'Empty or too large.' } }
    try { $list = (New-PantheonSocialJsonReader).DeserializeObject($Text) } catch { return [ordered]@{ ok = $false; error = 'Not JSON.' } }
    if (-not ($list -is [object[]]) -or $list.Count -gt $script:MaxBundleEnvelopes) { return [ordered]@{ ok = $false; error = 'Send a list of envelopes.' } }
    $js = New-PantheonSocialJsonReader
    foreach ($one in $list) { $why = Test-PantheonEnvelopeShape -Envelope $one -NowMs $NowMs; if ($why) { return [ordered]@{ ok = $false; error = $why } } }
    $out = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'out'
    foreach ($one in $list) {
        $name = (Get-PantheonHex -Bytes (ConvertFrom-PantheonB64u -Text ([string]$one['id']))) + '.pnv'
        Write-PantheonSocialFile -Path (Join-Path $out $name) -Bytes ($script:SocialUtf8.GetBytes($js.Serialize($one)))
    }
    try { [void](Sync-PantheonSocialFolderOut -Settings $Settings -NowMs $NowMs) } catch { Add-PantheonFault -Step 'Friends: the shared folder' -Err $_ }   # the shared folder, when one is set
    return [ordered]@{ ok = $true; kept = $list.Count }
}

function Get-PantheonSocialState {
    param($Settings)
    $root = Get-PantheonSocialRoot -Settings $Settings
    $friends = 0
    $contacts = Read-PantheonSocialDoc -Settings $Settings -Name 'contacts'
    if ($contacts) { try { $friends = @((New-PantheonSocialJsonReader).DeserializeObject($contacts)['list'] | Where-Object { $_['state'] -eq 'friend' }).Count } catch { } }
    # (2026-12-26, review) The copy alone counts too, as in Get-PantheonSocialVaultState: a save that stopped half way can
    # leave only that, and "no identity" here offered to make a new one over it.
    $vault = Join-Path $root 'vault.bin'
    return [ordered]@{ hasIdentity = ((Test-Path -LiteralPath $vault) -or (Test-Path -LiteralPath ($vault + '.prev'))); friends = $friends; waiting = @(Get-PantheonSocialStore -Settings $Settings).Count }
}

# ---- (commit 9) the opt-in link switch: HKCU\Software\Classes\pantheon, this Windows user only ----
# Asked by the owner on 2026-12-18: "Step 1, opt-in switch". On: Windows opens pantheon:// links with
# helper\Open-PantheonLink.ps1 in Windows' own powershell.exe, in a visible window. Off: the key is deleted. Nothing
# else is written outside Pantheon's folders. PANTHEON_LINK_KEY (tests) puts the key somewhere else under HKCU.
$script:LinkPattern = '^pantheon://friend/1/[A-Za-z0-9_-]{1,3000}\z'
function Get-PantheonLinkKeyPath {
    if ($env:PANTHEON_LINK_KEY) { return [string]$env:PANTHEON_LINK_KEY }
    return 'HKCU:\Software\Classes\pantheon'
}
function Get-PantheonLinkCommand {
    param($Settings)
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $script = Join-Path $Settings.RepoRoot 'helper\Open-PantheonLink.ps1'
    return '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $script + '" "%1"'
}
function Get-PantheonLinkSwitch {
    # @{ on; ours }: ours = the command is this Pantheon's (a moved Pantheon shows the switch on but not ours).
    param($Settings)
    $key = Get-PantheonLinkKeyPath
    if (-not (Test-Path -LiteralPath $key)) { return [ordered]@{ on = $false; ours = $false } }
    $command = ''
    try { $command = [string](Get-Item -LiteralPath (Join-Path $key 'shell\open\command')).GetValue('') } catch { }
    return [ordered]@{ on = $true; ours = ($command -eq (Get-PantheonLinkCommand -Settings $Settings)) }
}
function Set-PantheonLinkSwitch {
    param($Settings, [bool]$On)
    $key = Get-PantheonLinkKeyPath
    if (-not $key.StartsWith('HKCU:\Software\')) { return [ordered]@{ ok = $false; error = 'The link key must be under HKCU\Software.' } }
    if ($On) {
        [void](New-Item -Path $key -Force)
        Set-Item -LiteralPath $key -Value 'URL:Pantheon friend link'
        [void](New-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value '' -PropertyType String -Force)
        $commandKey = Join-Path $key 'shell\open\command'
        [void](New-Item -Path $commandKey -Force)
        Set-Item -LiteralPath $commandKey -Value (Get-PantheonLinkCommand -Settings $Settings)
    } elseif (Test-Path -LiteralPath $key) {
        Remove-Item -LiteralPath $key -Recurse -Force
    }
    $now = Get-PantheonLinkSwitch -Settings $Settings
    return [ordered]@{ ok = $true; on = $now.on; ours = $now.ours }
}
function Read-PantheonIncomingLink {
    # The newest link Open-PantheonLink.ps1 left, once (the file is deleted), or $null.
    param($Settings)
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'incoming.link'
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    $text = ''
    try { if ((Get-Item -LiteralPath $path).Length -le 4096) { $text = [System.IO.File]::ReadAllText($path, $script:SocialUtf8).Trim() } } catch { }
    Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    if ($text -cmatch $script:LinkPattern) { return $text }
    return $null
}

# ---- (commit 9) the shared folder (optional): a folder the player syncs with friends themselves ----
# <picked>\pantheon-social\<my 16 hex>\card.json and <envelope id>.pnv: Pantheon writes only its own sub-folder, reads
# every other one, never writes into others', and deletes its own files older than 60 days.
$script:FolderMaxFile = 1MB
$script:FolderKeepDays = 60
function Test-PantheonSocialDrivePath {
    # (helper review H3, 2026-12-19) A folder on one of this PC's drives (D:\...; a network folder through a drive
    # letter it has been given). A network path (\\server\share) or a device path (\\?\, \\.\) is refused before
    # anything looks at it: looking would send this Windows user's sign-in (NTLM) to that server.
    param([string]$Path)
    return ([string]$Path -match '^[A-Za-z]:[\\/]')
}
function Get-PantheonSocialFolder {
    param($Settings)
    $text = Read-PantheonSocialDoc -Settings $Settings -Name 'folder'
    if (-not $text) { return [ordered]@{ path = ''; me = ''; lastRead = 0 } }
    $o = (New-PantheonSocialJsonReader).DeserializeObject($text)
    # A folder kept before that check (a network path) counts as none: nothing reads or writes it.
    $p = [string]$o['path']; if ($p -and -not (Test-PantheonSocialDrivePath $p)) { $p = '' }
    return [ordered]@{ path = $p; me = [string]$o['me']; lastRead = [double]$o['lastRead'] }
}
function Get-PantheonSocialOwnFolder {
    param($Folder)
    if (-not $Folder.path -or $Folder.me -notmatch '^[0-9a-f]{16}$') { return $null }
    return (Join-Path (Join-Path $Folder.path 'pantheon-social') $Folder.me)
}
function Set-PantheonSocialFolder {
    # Turns the shared folder on (path, me, card) or off (an empty path). Returns @{ ok } or @{ ok = $false; error }.
    param($Settings, [string]$Path, [string]$Me, [string]$CardText, [double]$NowMs)
    if (-not $Path) { Save-PantheonSocialDoc -Settings $Settings -Name 'folder' -Text '{"path":"","me":"","lastRead":0}' | Out-Null; return [ordered]@{ ok = $true } }
    if (-not (Test-PantheonSocialDrivePath $Path)) { return [ordered]@{ ok = $false; error = 'Type the path of a folder on one of this PC''s drives, like D:\Shared\Pantheon. A network folder works through a drive letter Windows gives it (Map network drive).' } }
    if ($Path.Length -gt 400 -or -not [System.IO.Path]::IsPathRooted($Path) -or $Path -match '[\*\?"<>|]') { return [ordered]@{ ok = $false; error = 'Type the whole path of a folder, like D:\Shared\Pantheon.' } }
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { return [ordered]@{ ok = $false; error = 'There is no such folder.' } }
    if ($Me -notmatch '^[0-9a-f]{16}$') { return [ordered]@{ ok = $false; error = 'Make your identity first.' } }
    if (-not $CardText -or $CardText.Length -gt 65536 -or -not (Test-PantheonSocialJsonObject -Text $CardText)) { return [ordered]@{ ok = $false; error = 'The friend card is missing.' } }
    $full = (Resolve-Path -LiteralPath $Path).ProviderPath
    $js = New-PantheonSocialJsonReader
    Save-PantheonSocialDoc -Settings $Settings -Name 'folder' -Text ($js.Serialize([ordered]@{ path = $full; me = $Me; lastRead = 0 })) | Out-Null
    $own = Get-PantheonSocialOwnFolder -Folder (Get-PantheonSocialFolder -Settings $Settings)
    if (-not (Test-Path -LiteralPath $own)) { [void](New-Item -ItemType Directory -Path $own -Force) }
    [System.IO.File]::WriteAllText((Join-Path $own 'card.json'), $CardText, $script:SocialUtf8)
    Sync-PantheonSocialFolderOut -Settings $Settings -NowMs $NowMs | Out-Null
    return [ordered]@{ ok = $true; path = $full }
}
function Sync-PantheonSocialFolderOut {
    # Copies out\*.pnv into this player's own sub-folder (those not there yet); deletes its own files older than 60 days.
    param($Settings, [double]$NowMs)
    $own = Get-PantheonSocialOwnFolder -Folder (Get-PantheonSocialFolder -Settings $Settings)
    if (-not $own -or -not (Test-Path -LiteralPath $own)) { return 0 }
    $out = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'out'
    $n = 0
    if (Test-Path -LiteralPath $out) {
        foreach ($f in @(Get-ChildItem -LiteralPath $out -File -Filter '*.pnv')) {
            $to = Join-Path $own $f.Name
            if (-not (Test-Path -LiteralPath $to)) { Copy-Item -LiteralPath $f.FullName -Destination $to; $n++ }
        }
    }
    $old = [DateTime]::UtcNow.AddDays(-$script:FolderKeepDays)
    foreach ($f in @(Get-ChildItem -LiteralPath $own -File -Filter '*.pnv' | Where-Object { $_.LastWriteTimeUtc -lt $old })) { Remove-Item -LiteralPath $f.FullName -Force }
    return $n
}
function Read-PantheonSocialFolder {
    # Reads friends' sub-folders: each well-shaped envelope from that folder's own sender, not kept yet, into the store.
    # Returns @{ ok; added; skipped; folders = @(@{ sender; files; newest }) }.
    param($Settings, [double]$NowMs)
    $set = Get-PantheonSocialFolder -Settings $Settings
    if (-not $set.path) { return [ordered]@{ ok = $false; error = 'No shared folder is set.' } }
    $base = Join-Path $set.path 'pantheon-social'
    if (-not (Test-Path -LiteralPath $base -PathType Container)) { return [ordered]@{ ok = $false; error = 'The shared folder cannot be read (is it connected?).' } }
    $js = New-PantheonSocialJsonReader
    $store = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'store'
    $added = 0; $skipped = 0; $folders = New-Object System.Collections.ArrayList
    foreach ($dir in @(Get-ChildItem -LiteralPath $base -Directory | Where-Object { $_.Name -match '^[0-9a-f]{16}$' -and $_.Name -ne $set.me })) {
        $files = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter '*.pnv')
        $newest = 0
        foreach ($f in $files) {
            if ($f.Length -gt $script:FolderMaxFile) { $skipped++; continue }
            try { $one = $js.DeserializeObject([System.IO.File]::ReadAllText($f.FullName, $script:SocialUtf8)) } catch { $skipped++; continue }
            if (-not ($one -is [System.Collections.Generic.Dictionary[string, object]]) -or (Test-PantheonEnvelopeShape -Envelope $one -NowMs $NowMs)) { $skipped++; continue }
            if ((Get-PantheonSenderFolder -From ([string]$one['from'])) -ne $dir.Name) { $skipped++; continue }
            $path = Join-Path (Join-Path $store $dir.Name) ((Get-PantheonHex -Bytes (ConvertFrom-PantheonB64u -Text ([string]$one['id']))) + '.pnv')
            $at = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds(); if ($at -gt $newest) { $newest = $at }
            if (Test-Path -LiteralPath $path) { continue }
            Write-PantheonSocialFile -Path $path -Bytes ($script:SocialUtf8.GetBytes($js.Serialize($one)))
            $added++
        }
        [void]$folders.Add([ordered]@{ sender = $dir.Name; files = $files.Count; newest = $newest })
    }
    Limit-PantheonSocialStore -Settings $Settings
    Save-PantheonSocialDoc -Settings $Settings -Name 'folder' -Text ($js.Serialize([ordered]@{ path = $set.path; me = $set.me; lastRead = $NowMs })) | Out-Null
    return [ordered]@{ ok = $true; added = $added; skipped = $skipped; folders = @($folders) }
}

Export-ModuleMember -Function Test-PantheonSocialDrivePath, Get-PantheonLinkSwitch, Set-PantheonLinkSwitch, Read-PantheonIncomingLink, Get-PantheonSocialFolder, Set-PantheonSocialFolder,
    Sync-PantheonSocialFolderOut, Read-PantheonSocialFolder
Export-ModuleMember -Function Get-PantheonSocialRoot, Get-PantheonSocialVaultState, Save-PantheonSocialVault, Read-PantheonSocialDoc, Test-PantheonSocialDocDamaged, Save-PantheonSocialDoc, Test-PantheonEnvelopeShape,
    Import-PantheonSocialBundle, Get-PantheonSocialStore, Get-PantheonSocialEnvelopePath, Remove-PantheonSocialEnvelopes, Save-PantheonSocialOut, Get-PantheonSocialState
