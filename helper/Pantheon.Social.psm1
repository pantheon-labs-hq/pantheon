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
# It sends nothing anywhere and reads nothing outside <data>\social. It refuses: a vault, card or list that is not a
# JSON object; anything over its size; envelopes whose fields have the wrong sizes for their class, unknown fields,
# a time more than 10 minutes ahead, or bodies that are not a padding step; bundles of more than 2,000 envelopes.

Set-StrictMode -Version 2.0
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName System.Web.Extensions

$script:SocialUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VaultEntropy = [System.Text.Encoding]::ASCII.GetBytes('Pantheon social vault v1')
$script:SocialDocs = @{ me = 262144; contacts = 2097152; seen = 1048576 }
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
    # Atomic: a .part file, then the old one kept as .prev, then the rename.
    param([string]$Path, [byte[]]$Bytes, [switch]$KeepPrev)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $part = $Path + '.part'
    [System.IO.File]::WriteAllBytes($part, $Bytes)
    if (Test-Path -LiteralPath $Path) {
        if ($KeepPrev) { Copy-Item -LiteralPath $Path -Destination ($Path + '.prev') -Force }
        Remove-Item -LiteralPath $Path -Force
    }
    Move-Item -LiteralPath $part -Destination $Path
}

function Test-PantheonSocialJsonObject {
    # $true when the text is one JSON object (the page's own formats are all objects).
    param([string]$Text)
    if (-not $Text) { return $false }
    try { $o = (New-PantheonSocialJsonReader).DeserializeObject($Text) } catch { return $false }
    return ($o -is [System.Collections.Generic.Dictionary[string, object]])
}

# ---- the vault ----
function Read-PantheonSocialVault {
    # The vault's JSON text, or $null when there is none (or neither copy opens for this Windows user).
    param($Settings)
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'vault.bin'
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $plain = [System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes($candidate), $script:VaultEntropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
            $text = $script:SocialUtf8.GetString($plain)
            if (Test-PantheonSocialJsonObject -Text $text) { return $text }
        } catch { continue }
    }
    return $null
}

function Save-PantheonSocialVault {
    # Keeps the page's vault JSON, DPAPI-protected. Returns @{ ok } or @{ ok = $false; error }.
    param($Settings, [string]$Text)
    if (-not $Text -or $Text.Length -gt 1048576) { return [ordered]@{ ok = $false; error = 'The vault is empty or too large.' } }
    if (-not (Test-PantheonSocialJsonObject -Text $Text)) { return [ordered]@{ ok = $false; error = 'The vault is not a JSON object.' } }
    $sealed = [System.Security.Cryptography.ProtectedData]::Protect($script:SocialUtf8.GetBytes($Text), $script:VaultEntropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    Write-PantheonSocialFile -Path (Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'vault.bin') -Bytes $sealed -KeepPrev
    return [ordered]@{ ok = $true }
}

# ---- the small documents: me, contacts, seen ----
function Read-PantheonSocialDoc {
    param($Settings, [string]$Name)
    if (-not $script:SocialDocs.ContainsKey($Name)) { return $null }
    $path = Join-Path (Get-PantheonSocialRoot -Settings $Settings) ($Name + '.json')
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        $text = [System.IO.File]::ReadAllText($candidate, $script:SocialUtf8)
        if (Test-PantheonSocialJsonObject -Text $text) { return $text }
    }
    return $null
}

function Save-PantheonSocialDoc {
    param($Settings, [string]$Name, [string]$Text)
    if (-not $script:SocialDocs.ContainsKey($Name)) { return [ordered]@{ ok = $false; error = 'No such document.' } }
    if (-not $Text -or $Text.Length -gt $script:SocialDocs[$Name]) { return [ordered]@{ ok = $false; error = 'Empty or too large.' } }
    if (-not (Test-PantheonSocialJsonObject -Text $Text)) { return [ordered]@{ ok = $false; error = 'Not a JSON object.' } }
    Write-PantheonSocialFile -Path (Join-Path (Get-PantheonSocialRoot -Settings $Settings) ($Name + '.json')) -Bytes ($script:SocialUtf8.GetBytes($Text)) -KeepPrev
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
    param($Settings, [string]$Text, [double]$NowMs)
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
        Write-PantheonSocialFile -Path $path -Bytes ($script:SocialUtf8.GetBytes($js.Serialize($one)))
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
    foreach ($f in $files) { if ($total -le $script:MaxStoreBytes) { break }; $total -= $f.Length; Remove-Item -LiteralPath $f.FullName -Force }
}

function Get-PantheonSocialStore {
    # The envelopes kept: @(@{ id (32 hex); sender (16 hex); size; at }), newest first.
    param($Settings)
    $store = Join-Path (Get-PantheonSocialRoot -Settings $Settings) 'store'
    if (-not (Test-Path -LiteralPath $store)) { return @() }
    return @(Get-ChildItem -LiteralPath $store -Recurse -File -Filter '*.pnv' | Sort-Object LastWriteTimeUtc -Descending | ForEach-Object {
        [ordered]@{ id = $_.BaseName; sender = $_.Directory.Name; size = $_.Length; at = [DateTimeOffset]::new($_.LastWriteTimeUtc).ToUnixTimeMilliseconds() } })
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
    foreach ($id in @($Ids)) { $p = Get-PantheonSocialEnvelopePath -Settings $Settings -Id ([string]$id); if ($p) { Remove-Item -LiteralPath $p -Force; $n++ } }
    return $n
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
    return [ordered]@{ ok = $true; kept = $list.Count }
}

function Get-PantheonSocialState {
    param($Settings)
    $root = Get-PantheonSocialRoot -Settings $Settings
    $friends = 0
    $contacts = Read-PantheonSocialDoc -Settings $Settings -Name 'contacts'
    if ($contacts) { try { $friends = @((New-PantheonSocialJsonReader).DeserializeObject($contacts)['list'] | Where-Object { $_['state'] -eq 'friend' }).Count } catch { } }
    return [ordered]@{ hasIdentity = (Test-Path -LiteralPath (Join-Path $root 'vault.bin')); friends = $friends; waiting = @(Get-PantheonSocialStore -Settings $Settings).Count }
}

Export-ModuleMember -Function Get-PantheonSocialRoot, Read-PantheonSocialVault, Save-PantheonSocialVault, Read-PantheonSocialDoc, Save-PantheonSocialDoc, Test-PantheonEnvelopeShape,
    Import-PantheonSocialBundle, Get-PantheonSocialStore, Get-PantheonSocialEnvelopePath, Remove-PantheonSocialEnvelopes, Save-PantheonSocialOut, Get-PantheonSocialState
