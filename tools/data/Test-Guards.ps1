# Guards for the normalise plan (addition E, 2026-12-19): each data form has one home, so a new copy of it elsewhere
# is a mistake. The guards count, file by file, what should no longer be written by hand:
#   locale     a toLocale*String that does not take PantheonFormat.locale() (format.js writes numbers and dates)
#   plural     an inline "n === 1 ? 'x' : 'y'" plural (PantheonFormat.plural / word / s)
#   damage     a hand-written list or map of the damage types (engine/damage.js, app/data/vocab.json)
#   polarity   a hand-written polarity map (engine/vocab.js, Get-PantheonVocab)
#   storeItems a /Lotus/StoreItems/ fold written in place (the id rules belong in one place: codex.idOf / baseOf)
# tests\fixtures\guards\allowed.json holds how many each file had when the guards came in, mostly in files other
# sessions were changing then. A file may go down, never up, and a file not listed may have none. "_notes" says why
# an allowance is there for now (by guard and file: "lower after ..."); -Write keeps a note while its file has one.
# Developer tool; Windows PowerShell 5.1; reads files only, sends nothing.
#   (no switch)  gives the problems: '' when none, else one line for each file over its allowance
#   -Counts      gives the counts now, as JSON
#   -Write       lowers allowed.json to the counts now where they went down (never raises one, never adds a file)
param([switch]$Counts, [switch]$Write)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$utf8 = New-Object System.Text.UTF8Encoding($false)
$allowedPath = Join-Path $repo 'tests\fixtures\guards\allowed.json'

# Each guard: the pattern, the files it reads, and the files that are the form's home (never counted).
$guards = [ordered]@{
    locale     = @{ rx = 'toLocale\w*String\((?!PantheonFormat\.locale\(\))'; js = $true; ps = $false; home = @('app/js/engine/format.js') }
    plural     = @{ rx = "=== 1 \? '(?<one>[^'\r\n]*)' : '(?<many>[^'\r\n]*)'"; js = $true; ps = $false; home = @('app/js/engine/format.js')
        # only a true plural (the word, then the word + s): a sentence chosen by the count ("about a minute") is fine
        keep = { param($m) $m.Groups['many'].Value -ceq ($m.Groups['one'].Value + 's') } }
    damage     = @{ rx = "'Impact',\s*'Puncture',\s*'Slash'|\bImpact:\s*[^,\r\n]+,\s*Puncture:"; js = $true; ps = $true; home = @('app/js/engine/damage.js', 'app/js/engine/vocab.js', 'helper/Pantheon.Vocab.psm1') }
    polarity   = @{ rx = "\bAP_ATTACK['""]?\s*[:=]\s*['""0-9]"; js = $true; ps = $true; home = @('app/js/engine/vocab.js', 'helper/Pantheon.Vocab.psm1') }
    storeItems = @{ rx = 'replace\([^)\r\n]*StoreItems'; js = $true; ps = $true; home = @('app/js/engine/codex.js') }
}

$files = @()
$files += Get-ChildItem -Path (Join-Path $repo 'app\js') -Filter '*.js' -Recurse | ForEach-Object { @{ f = $_; js = $true } }
$files += Get-ChildItem -Path (Join-Path $repo 'helper') -Filter '*.psm1' | ForEach-Object { @{ f = $_; js = $false } }
$now = [ordered]@{}
foreach ($g in $guards.Keys) { $now[$g] = [ordered]@{} }
foreach ($x in $files) {
    $rel = $x.f.FullName.Substring($repo.Length + 1).Replace('\', '/')
    $text = $null
    foreach ($g in $guards.Keys) {
        $def = $guards[$g]
        if (($x.js -and -not $def.js) -or (-not $x.js -and -not $def.ps) -or ($def.home -contains $rel)) { continue }
        if ($null -eq $text) { $text = [System.IO.File]::ReadAllText($x.f.FullName, $utf8) }
        $n = @([regex]::Matches($text, $def.rx) | Where-Object { -not $def.keep -or (& $def.keep $_) }).Count
        if ($n) { $now[$g][$rel] = $n }
    }
}

if ($Counts) { return ($now | ConvertTo-Json -Depth 4) }
if ($Write) {
    # (2026-12-19, the lead: allowances that only go up stop guarding) -Write only lowers: each file keeps the smaller of
    # its count now and its allowance; a file with no allowance gets none, and a file now at 0 is dropped.
    $was = [System.IO.File]::ReadAllText($allowedPath, $utf8) | ConvertFrom-Json
    $out = [ordered]@{ _what = 'How many of each hand-written form each file had (tools/data/Test-Guards.ps1). Down, never up.' }
    foreach ($g in $now.Keys) {
        $kept = [ordered]@{}
        $old = $was.PSObject.Properties[$g]
        if ($old) {
            foreach ($p in $old.Value.PSObject.Properties) {
                $n = $(if ($now[$g].Contains($p.Name)) { [int]$now[$g][$p.Name] } else { 0 })
                if ($n -gt 0) { $kept[$p.Name] = [Math]::Min($n, [int]$p.Value) }
            }
        }
        $out[$g] = $kept
    }
    # _notes: why an allowance is there for now ("lower after ..."), by guard and file; kept while the file has an allowance.
    $notes = $was.PSObject.Properties['_notes']
    if ($notes) {
        $keptNotes = [ordered]@{}
        foreach ($gn in $notes.Value.PSObject.Properties) {
            $one = [ordered]@{}
            foreach ($fn in $gn.Value.PSObject.Properties) { if ($out.Contains($gn.Name) -and $out[$gn.Name].Contains($fn.Name)) { $one[$fn.Name] = [string]$fn.Value } }
            if ($one.Count) { $keptNotes[$gn.Name] = $one }
        }
        if ($keptNotes.Count) { $out['_notes'] = $keptNotes }
    }
    [System.IO.File]::WriteAllText($allowedPath, ($out | ConvertTo-Json -Depth 4) + "`n", $utf8)
    return 'written'
}
$allowed = [System.IO.File]::ReadAllText($allowedPath, $utf8) | ConvertFrom-Json
$problems = @()
foreach ($g in $now.Keys) {
    $allow = $allowed.PSObject.Properties[$g]
    foreach ($rel in $now[$g].Keys) {
        $may = 0
        if ($allow -and $allow.Value.PSObject.Properties[$rel]) { $may = [int]$allow.Value.$rel }
        if ($now[$g][$rel] -gt $may) { $problems += ('{0}: {1} has {2} (allowed {3})' -f $g, $rel, $now[$g][$rel], $may) }
    }
}
return ($problems -join '; ')
