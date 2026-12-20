# Copies the shared data files into the engine files that carry them (the engine test page opens over file:// and
# cannot fetch): app/data/vocab.json into app/js/engine/vocab.js, app/data/build-schema.json into
# app/js/engine/build-schema.js, each between its two marker lines. Developer tool; Windows PowerShell 5.1.
# Sends nothing anywhere. -Check: writes nothing, gives "same" or "differs: <files>" (the suite runs it this way).
# Refuses to write when a JSON file does not parse or an engine file has lost its markers.
param([switch]$Check)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$utf8 = New-Object System.Text.UTF8Encoding($false)
$pairs = @(
    @{ json = 'app\data\vocab.json'; js = 'app\js\engine\vocab.js'; marker = 'VOCAB-DATA' },
    @{ json = 'app\data\build-schema.json'; js = 'app\js\engine\build-schema.js'; marker = 'BUILD-SCHEMA-DATA' }
)
$differs = @()
foreach ($pair in $pairs) {
    $jsonPath = Join-Path $repo $pair.json
    $jsPath = Join-Path $repo $pair.js
    $json = [System.IO.File]::ReadAllText($jsonPath, $utf8).Trim() -replace "`r`n", "`n"
    $null = $json | ConvertFrom-Json   # refuses a file that does not parse
    $raw = [System.IO.File]::ReadAllText($jsPath, $utf8)
    $crlf = $raw.Contains("`r`n")
    $js = $raw -replace "`r`n", "`n"
    $begin = $js.IndexOf('// ' + $pair.marker + '-BEGIN')
    $end = $js.IndexOf('// ' + $pair.marker + '-END')
    if ($begin -lt 0 -or $end -lt $begin) { throw ($pair.js + ' has lost its ' + $pair.marker + ' markers') }
    $lineEnd = $js.IndexOf("`n", $begin)
    $endLineStart = $js.LastIndexOf("`n", $end) + 1
    $body = '  const DATA = ' + (($json -split "`n") -join "`n  ") + ";`n"
    $new = $js.Substring(0, $lineEnd + 1) + $body + $js.Substring($endLineStart)
    if ($new -ceq $js) { continue }
    $differs += $pair.js
    if (-not $Check) {
        if ($crlf) { $new = $new -replace "`n", "`r`n" }   # the file keeps its own line ends
        [System.IO.File]::WriteAllText($jsPath, $new, $utf8)
    }
}
if ($differs.Count -eq 0) { return 'same' }
if ($Check) { return ('differs: ' + ($differs -join ', ')) }
return ('written: ' + ($differs -join ', '))
