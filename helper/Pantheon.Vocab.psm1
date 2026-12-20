# Pantheon shared vocabulary for the helper. Windows PowerShell 5.1.
#
# What it is for: the helper's one way to know the fixed game words (polarity, Focus school, rarity, mission type,
# faction, syndicate, currency, valence). It reads app/data/vocab.json, the same file the page's engine copies
# (app/js/engine/vocab.js), once, and keeps it; no module keeps a list of its own.
# What it sends where: nothing; it reads one file shipped with Pantheon.
# What it refuses: to guess. A word no entry's code, name or alias matches gives $null.

Set-StrictMode -Version 2.0

$script:VocabPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'app\data\vocab.json'
$script:Vocab = $null
$script:VocabFold = $null

function ConvertTo-PantheonVocabFold {
    # A spelling with case, accents, spaces and punctuation folded away, as the engine's PantheonVocab.fold does.
    param([string]$Text)
    if ($null -eq $Text) { return '' }
    $decomposed = $Text.Normalize([Text.NormalizationForm]::FormD)
    $builder = New-Object System.Text.StringBuilder
    foreach ($ch in $decomposed.ToCharArray()) {
        if ([Globalization.CharUnicodeInfo]::GetUnicodeCategory($ch) -eq [Globalization.UnicodeCategory]::NonSpacingMark) { continue }
        [void]$builder.Append($ch)
    }
    return ($builder.ToString().ToLowerInvariant() -replace '[^a-z0-9]', '')
}

function Get-PantheonVocab {
    # The whole vocabulary (vocab.json as objects), read once. -Path: another file (tests).
    param([string]$Path)
    if ($Path) { return ([System.IO.File]::ReadAllText($Path, (New-Object System.Text.UTF8Encoding($false))) | ConvertFrom-Json) }
    if ($null -eq $script:Vocab) {
        $script:Vocab = [System.IO.File]::ReadAllText($script:VocabPath, (New-Object System.Text.UTF8Encoding($false))) | ConvertFrom-Json
        $script:VocabFold = @{}
    }
    return $script:Vocab
}

function Get-PantheonDamageTypes {
    # The damage types as the page's engine/damage.js has them, from the same data (vocab.json's "damage"):
    # physical, primary, combined, elemental (primary then combined), basic (the 13 a random status picks among),
    # slots (DE's damagePerShot order). Each a list of names.
    $d = (Get-PantheonVocab).damage
    $elemental = @($d.primary) + @($d.combined)
    return [pscustomobject]@{ physical = @($d.physical); primary = @($d.primary); combined = @($d.combined); elemental = $elemental
        basic = @($d.physical) + $elemental; slots = @($d.slots) }
}

$script:BuildSchemaPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'app\data\build-schema.json'
$script:BuildSchema = $null

function Get-PantheonBuildSchema {
    # The one build shape and its limits (app/data/build-schema.json, which the page's engine/build-schema.js copies),
    # read once.
    if ($null -eq $script:BuildSchema) { $script:BuildSchema = [System.IO.File]::ReadAllText($script:BuildSchemaPath, (New-Object System.Text.UTF8Encoding($false))) | ConvertFrom-Json }
    return $script:BuildSchema
}

function Get-PantheonVocabList {
    # The entries of one kind, in the file's order.
    param([Parameter(Mandatory)][string]$Kind)
    $v = Get-PantheonVocab
    $p = $v.PSObject.Properties[$Kind]
    if ($null -eq $p) { return @() }
    return @($p.Value)
}

function Get-PantheonVocabCodes {
    # The codes of one kind, in the file's order. -Where: a scriptblock given each entry as $_ (only those it passes).
    param([Parameter(Mandatory)][string]$Kind, [scriptblock]$Where)
    $list = Get-PantheonVocabList -Kind $Kind
    if ($Where) { $list = @($list | Where-Object $Where) }
    return @($list | ForEach-Object { [string]$_.code })
}

function Get-PantheonVocabEntry {
    # The entry for a code (exact), or any spelling of a code, name or alias (folded); $null when none.
    param([Parameter(Mandatory)][string]$Kind, [string]$Word)
    if ([string]::IsNullOrEmpty($Word)) { return $null }
    [void](Get-PantheonVocab)
    if (-not $script:VocabFold.ContainsKey($Kind)) {
        $exact = @{}; $folded = @{}
        $list = Get-PantheonVocabList -Kind $Kind
        foreach ($e in $list) { $exact[[string]$e.code] = $e }
        foreach ($e in $list) { $f = ConvertTo-PantheonVocabFold ([string]$e.code); if ($f -and -not $folded.ContainsKey($f)) { $folded[$f] = $e } }
        foreach ($e in $list) { $f = ConvertTo-PantheonVocabFold ([string]$e.name); if ($f -and -not $folded.ContainsKey($f)) { $folded[$f] = $e } }
        foreach ($e in $list) { foreach ($a in @($e.aliases)) { $f = ConvertTo-PantheonVocabFold ([string]$a); if ($f -and -not $folded.ContainsKey($f)) { $folded[$f] = $e } } }
        $script:VocabFold[$Kind] = @{ exact = $exact; folded = $folded }
    }
    $t = $script:VocabFold[$Kind]
    # Hashtable keys are not case-sensitive in PowerShell: the exact table is asked with the code's own case only.
    foreach ($k in $t.exact.Keys) { if ($k -ceq $Word) { return $t.exact[$k] } }
    $fw = ConvertTo-PantheonVocabFold $Word
    if ($fw -and $t.folded.ContainsKey($fw)) { return $t.folded[$fw] }
    return $null
}

function ConvertTo-PantheonVocabCode {
    # The code for any spelling; $null when none.
    param([Parameter(Mandatory)][string]$Kind, [string]$Word)
    $e = Get-PantheonVocabEntry -Kind $Kind -Word $Word
    if ($null -eq $e) { return $null }
    return [string]$e.code
}

function Get-PantheonVocabName {
    # The name a player reads for any spelling; $null when none.
    param([Parameter(Mandatory)][string]$Kind, [string]$Word)
    $e = Get-PantheonVocabEntry -Kind $Kind -Word $Word
    if ($null -eq $e) { return $null }
    return [string]$e.name
}

function ConvertTo-PantheonCurrencyWord {
    # (2026-12-19) A currency as a shop table or a log wrote it, in its one spelling (as PantheonVocab.currencyWord): one
    # the vocabulary marks spelledAsCode (standing, credits) as its code, whatever its case; every other as written.
    param($Word)
    $s = $(if ($null -eq $Word) { '' } else { ([string]$Word).Trim() })
    if (-not $s) { return '' }
    $e = Get-PantheonVocabEntry -Kind 'currency' -Word $s
    if ($e -and $e.PSObject.Properties['spelledAsCode'] -and $e.spelledAsCode) { return [string]$e.code }
    return $s
}

Export-ModuleMember -Function ConvertTo-PantheonCurrencyWord, ConvertTo-PantheonVocabFold, Get-PantheonVocab, Get-PantheonDamageTypes, Get-PantheonBuildSchema, Get-PantheonVocabList, Get-PantheonVocabCodes, Get-PantheonVocabEntry, ConvertTo-PantheonVocabCode, Get-PantheonVocabName
