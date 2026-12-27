# Pantheon expected changes (update readiness 3, 2026-12-18). Windows PowerShell 5.1.
#
# What it is for: before a game update, the player (or the maintainer, in the shipped list) writes down what the update
# is expected to change, from devstreams and DE's news, and checks each one off once the update has landed and the
# change is seen (or marks it as not in the update, or dropped). Mimir shows the list beside the update check.
# Two lists: app\data\expected-changes.json ships with Pantheon (kept by the maintainer; nothing personal), and the
# player's own in %APPDATA%\Pantheon\expected-changes.json (or PANTHEON_CONFIG): their own entries and the state they
# gave each entry of either list. Written atomically with a .prev copy.
# What it sends: nothing. What it refuses: unknown fields (each field is checked and copied into a fresh object), texts
# over their length, links that are not http(s), more than 300 entries or marks, ids not of the expected form.

Set-StrictMode -Version 2.0

$script:ExpUtf8 = New-Object System.Text.UTF8Encoding($false)
# (after 0.1.92, safe files) Read-PantheonFileSteady and Write-PantheonJsonFile (not -Force: whoever loaded it keeps it).
# The player's list was copied to .prev, removed, then moved (none in between; none if stopped there), and one held by
# another program read as an empty list, which the page then saved over it. Now read through the moment of a move, and
# (Iris's reading of d741594e) the page is given a mark of the file it was shown (Get-PantheonExpectedMark: 'none',
# 'refused' or the bytes' mark) and sends it back with a save: a save from a page shown a refused read, or a file that
# changed since, is refused in plain words (503), never saved over the list. The write is one step with a .prev.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')
$script:ExpHeldText = 'Your expected changes could not be saved just now: another program has the file open. Nothing was changed; try again in a moment.'
$script:ExpStaleText = 'Your expected changes could not be saved: the list could not be read when this page showed it, or it has changed since. Nothing was changed; open the list again and make the change once more.'

function Get-PantheonExpectedMark {
    # The mark of the player's list as it is now: 'none' (no file), 'refused' (it could not be read) or its bytes' mark.
    param($Settings)
    $bytes = $null
    try { $bytes = Read-PantheonFileSteady -Path (Get-PantheonExpectedPath -Settings $Settings) -Bytes } catch { return 'refused' }
    if ($null -eq $bytes) { return 'none' }
    return (Get-PantheonBytesMark -Bytes $bytes)
}
$script:ExpMax = 300
$script:ExpKinds = @('warframe', 'ability', 'weapon', 'mod', 'arcane', 'enemy', 'faction', 'mission', 'place', 'vendor', 'resource', 'system', 'quest', 'other')
$script:ExpStates = @('expected', 'seen', 'not-in', 'dropped')
$script:ExpProblem = ''

function Get-PantheonExpectedPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'expected-changes.json') }

function Get-PantheonExpectedValue {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { return $Object[$Name] }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function ConvertTo-PantheonExpectedText {
    # A plain one-line text of at most -Max characters, or $null when it is not text or too long. Control characters out.
    param($Value, [int]$Max, [switch]$Required)
    if ($null -eq $Value) { if ($Required) { return $null } else { return '' } }
    if ($Value -isnot [string]) { return $null }
    $t = ([regex]::Replace($Value, '[\x00-\x1f\x7f]+', ' ')).Trim()
    if ($t.Length -gt $Max) { return $null }
    if ($Required -and -not $t) { return $null }
    return $t
}

function ConvertTo-PantheonExpectedItem {
    # One entry checked and copied: { id, update, text, kind, source, url, look, addedAt }, or $null (reason in $script:ExpProblem).
    param($Value, [string]$IdPattern = '^p-\d{10,15}-[a-z0-9]{1,8}$')
    $script:ExpProblem = ''
    if ($null -eq $Value -or $Value -is [string] -or $Value -is [array]) { $script:ExpProblem = 'An entry must be an object'; return $null }
    $id = Get-PantheonExpectedValue $Value 'id'
    if ($id -isnot [string] -or $id -notmatch $IdPattern) { $script:ExpProblem = 'Bad id'; return $null }
    $text = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'text') 300 -Required
    if ($null -eq $text) { $script:ExpProblem = 'The change must be a text of up to 300 characters'; return $null }
    $update = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'update') 60
    $source = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'source') 200
    $look = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'look') 80
    $url = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'url') 300
    if ($null -eq $update -or $null -eq $source -or $null -eq $look -or $null -eq $url) { $script:ExpProblem = 'A text is too long'; return $null }
    if ($url -and $url -notmatch '^https?://[^\s<>"]+$') { $script:ExpProblem = 'The link must start with http:// or https://'; return $null }
    $kind = Get-PantheonExpectedValue $Value 'kind'
    if ($null -eq $kind -or $kind -eq '') { $kind = 'other' }
    if ($script:ExpKinds -notcontains $kind) { $script:ExpProblem = 'Unknown kind'; return $null }
    $added = Get-PantheonExpectedValue $Value 'addedAt'
    $addedAt = 0L
    if ($null -ne $added -and $added -isnot [bool]) { [void][long]::TryParse([string]$added, [ref]$addedAt) }
    if ($addedAt -lt 0) { $addedAt = 0 }
    return [ordered]@{ id = $id; update = $update; text = $text; kind = [string]$kind; source = $source; url = $url; look = $look; addedAt = $addedAt }
}

function ConvertTo-PantheonExpectedMark {
    # The state given to one entry: { state, at, build, note }, or $null.
    param($Value)
    $script:ExpProblem = ''
    if ($null -eq $Value -or $Value -is [string] -or $Value -is [array]) { $script:ExpProblem = 'A mark must be an object'; return $null }
    $state = Get-PantheonExpectedValue $Value 'state'
    if ($script:ExpStates -notcontains $state) { $script:ExpProblem = 'Unknown state'; return $null }
    $note = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'note') 200
    $build = ConvertTo-PantheonExpectedText (Get-PantheonExpectedValue $Value 'build') 80
    if ($null -eq $note -or $null -eq $build) { $script:ExpProblem = 'A text is too long'; return $null }
    $atV = Get-PantheonExpectedValue $Value 'at'; $at = 0L
    if ($null -ne $atV -and $atV -isnot [bool]) { [void][long]::TryParse([string]$atV, [ref]$at) }
    return [ordered]@{ state = [string]$state; at = [Math]::Max(0L, $at); build = $build; note = $note }
}

function Get-PantheonExpectedShipped {
    # The maintainer's list shipped with Pantheon ({ about, items }), each entry checked like the player's (ids 's-...').
    param([string]$AppRoot)
    $path = Join-Path $AppRoot 'data\expected-changes.json'
    $items = New-Object System.Collections.ArrayList
    $about = ''
    if (Test-Path -LiteralPath $path) {
        try {
            $doc = [System.IO.File]::ReadAllText($path, $script:ExpUtf8) | ConvertFrom-Json
            $about = [string](Get-PantheonExpectedValue $doc 'about')
            foreach ($i in @(Get-PantheonExpectedValue $doc 'items')) { if ($null -eq $i) { continue }; $c = ConvertTo-PantheonExpectedItem -Value $i -IdPattern '^s-[a-z0-9-]{1,40}$'; if ($c) { [void]$items.Add($c) } }
        } catch { }
    }
    return [ordered]@{ about = $about; items = @($items) }
}

function Get-PantheonExpected {
    # The player's own list: { items, marks }, empty when there is none or it cannot be read.
    param($Settings)
    $path = Get-PantheonExpectedPath -Settings $Settings
    $out = [ordered]@{ items = @(); marks = [ordered]@{} }
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $path } catch { return $out }
    if ($null -eq $text) { return $out }
    try { $doc = $text | ConvertFrom-Json } catch { return $out }
    $clean = ConvertTo-PantheonExpectedDoc -Value $doc
    if ($clean) { return $clean }
    return $out
}

function ConvertTo-PantheonExpectedDoc {
    # A whole list as the page sends it, checked: { items: [...], marks: { id: {...} } }, or $null (reason in $script:ExpProblem).
    param($Value)
    if ($null -eq $Value -or $Value -is [string] -or $Value -is [array]) { $script:ExpProblem = 'Send an object'; return $null }
    $items = New-Object System.Collections.ArrayList
    $ids = @{}
    foreach ($i in @(Get-PantheonExpectedValue $Value 'items')) {
        if ($null -eq $i) { continue }
        $c = ConvertTo-PantheonExpectedItem -Value $i
        if (-not $c) { return $null }
        if ($ids.ContainsKey($c.id)) { $script:ExpProblem = 'Two entries with one id'; return $null }
        $ids[$c.id] = $true
        [void]$items.Add($c)
    }
    if ($items.Count -gt $script:ExpMax) { $script:ExpProblem = "At most $($script:ExpMax) entries"; return $null }
    $marks = [ordered]@{}
    $m = Get-PantheonExpectedValue $Value 'marks'
    if ($null -ne $m) {
        if ($m -is [string] -or $m -is [array]) { $script:ExpProblem = 'Marks must be an object'; return $null }
        $props = @(if ($m -is [System.Collections.IDictionary]) { @($m.Keys) } else { @($m.PSObject.Properties | ForEach-Object { $_.Name }) })
        if ($props.Count -gt $script:ExpMax) { $script:ExpProblem = "At most $($script:ExpMax) marks"; return $null }
        foreach ($k in $props) {
            if ($k -notmatch '^(p-\d{10,15}-[a-z0-9]{1,8}|s-[a-z0-9-]{1,40})$') { $script:ExpProblem = 'Bad id'; return $null }
            $c = ConvertTo-PantheonExpectedMark -Value (Get-PantheonExpectedValue $m $k)
            if (-not $c) { return $null }
            $marks[$k] = $c
        }
    }
    $script:ExpProblem = ''
    return [ordered]@{ items = @($items); marks = $marks }
}

function Set-PantheonExpected {
    # Saves the player's whole list. Returns { ok, problem, saved }.
    param($Settings, $Value)
    $clean = ConvertTo-PantheonExpectedDoc -Value $Value
    if (-not $clean) { return [pscustomobject]@{ ok = $false; problem = $script:ExpProblem; saved = $null } }
    $path = Get-PantheonExpectedPath -Settings $Settings
    $dir = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    # (Iris's reading of d741594e) only over the list the page was shown (its mark sent back as 'base'); a page with no
    # mark (one from before) is saved as before unless the list cannot be read now
    $now = Get-PantheonExpectedMark -Settings $Settings
    if ($now -eq 'refused') { return [pscustomobject]@{ ok = $false; held = $true; problem = $script:ExpHeldText; saved = $null } }
    $base = Get-PantheonExpectedValue $Value 'base'
    if ($null -ne $base -and ([string]$base -eq 'refused' -or [string]$base -cne $now)) { return [pscustomobject]@{ ok = $false; held = $true; problem = $script:ExpStaleText; saved = $null } }
    try { Write-PantheonJsonFile -Path $path -Json ($clean | ConvertTo-Json -Depth 6) }
    catch {
        $ex = $_.Exception.GetBaseException()
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { return [pscustomobject]@{ ok = $false; held = $true; problem = $script:ExpHeldText; saved = $null } }
        throw
    }
    return [pscustomobject]@{ ok = $true; problem = ''; saved = $clean }
}

Export-ModuleMember -Function Get-PantheonExpected, Get-PantheonExpectedMark, Set-PantheonExpected, Get-PantheonExpectedShipped, ConvertTo-PantheonExpectedItem
