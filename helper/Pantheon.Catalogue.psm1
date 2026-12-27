# Pantheon's catalogue cache (normalise Addition B, 2026-12-19). Windows PowerShell 5.1.
#
# What it is for: the catalogue (every game id with its name and kind) is built by the page's own engine
# (PantheonGameData.buildCache, app/js/engine/gamedata.js) and nowhere else. The helper runs that engine once per
# game build in Windows' own JavaScript engine (Invoke-PantheonEngine) and keeps the result, so the page can load it
# when its build matches instead of building it again; with no cache, or an older one, the page builds it itself.
# What it writes: <data>\gamedata\<build>\catalogue.json, atomically (a .part file, then renamed) with the copy it
# replaces kept as catalogue.json.prev. Each file carries a version and its build; a reader takes neither a file of
# another version nor of another build.
# What it reads: the build's raw export files, app\data\aliases.json (through Invoke-PantheonEngine's 'codex'), the
# corrections file's catalogue part (app\data\wiki\corrections.json) and the wiki tables' read times (app\data\wiki).
# What it sends where: nothing; it goes online for nothing.
# What it refuses: a build name that is not one folder; a result with no rows (the last good file is kept).

Set-StrictMode -Version 2.0

$script:CatalogueVersion = 1
$script:CatalogueUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:WikiStaleDays = 30
# The engine files the build needs, 'codex' first: Invoke-PantheonEngine passes app\data\aliases.json only when
# 'codex' is in the list (and only when that file exists on this branch).
# 'kinds' (the one kind tree) is needed by codex-index's gamedata.js; 'labels' is optional; the shared files first.
$script:CatalogueEngineFiles = @('codex', 'vocab', 'time', 'format', 'damage', 'kinds', 'labels', 'gamedata')

function Get-PantheonCataloguePath {
    # The cache file of a build: <data>\gamedata\<build>\catalogue.json; $null for a build name that is not one folder.
    param([string]$DataRoot, [string]$Build)
    if ($Build -notmatch '^[A-Za-z0-9._-]{1,80}$' -or $Build -match '^\.|\.\.') { return $null }
    return (Join-Path (Join-Path (Join-Path $DataRoot 'gamedata') $Build) 'catalogue.json')
}

function Get-PantheonCatalogueEngineFiles {
    # The engine files there are on this copy, in order (codex.js comes with codex-index's branch).
    param([string]$AppRoot)
    return @($script:CatalogueEngineFiles | Where-Object { Test-Path -LiteralPath (Join-Path $AppRoot "js\engine\$_.js") -PathType Leaf })
}

function Get-PantheonWikiAges {
    # The wiki tables' read times: @{ oldest (unix ms, 0 when none); stale = @( @{ table; readAt; days } ) } for each
    # table read more than 30 days before NowMs, oldest first. A table that cannot be read is listed with readAt 0.
    param([string]$AppRoot, [long]$NowMs)
    $stale = @(); $oldest = [long]0
    foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $AppRoot 'data\wiki') -Filter '*.json' -File -ErrorAction SilentlyContinue)) {
        $at = [long]0
        try {
            $j = [System.IO.File]::ReadAllText($f.FullName, $script:CatalogueUtf8) | ConvertFrom-Json
            if ($null -eq $j -or $j -is [array] -or -not $j.PSObject.Properties['readAt']) { continue }   # not a table (notes, corrections)
            [void][long]::TryParse([string]$j.readAt, [ref]$at)
        } catch { $at = 0 }
        if ($at -gt 0 -and ($oldest -eq 0 -or $at -lt $oldest)) { $oldest = $at }
        $days = $(if ($at -gt 0) { [int][Math]::Floor(($NowMs - $at) / 86400000) } else { -1 })
        if ($at -le 0 -or $days -gt $script:WikiStaleDays) { $stale += @{ table = $f.BaseName; readAt = $at; days = $days } }
    }
    $stale = @($stale | Sort-Object { $_.readAt })
    return @{ oldest = $oldest; stale = $stale; limitDays = $script:WikiStaleDays }
}

function Read-PantheonCatalogueFile {
    # One cache file, checked: the parsed object when it is this version and this build with rows, else $null.
    param([string]$Path, [string]$Build)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try { $c = [System.IO.File]::ReadAllText($Path, $script:CatalogueUtf8) | ConvertFrom-Json } catch { return $null }
    if ($null -eq $c -or $c -is [array]) { return $null }
    foreach ($n in 'version', 'build', 'rows') { if (-not $c.PSObject.Properties[$n]) { return $null } }
    if ([string]$c.version -ne [string]$script:CatalogueVersion -or [string]$c.build -cne $Build) { return $null }
    if (@($c.rows).Count -lt 1) { return $null }
    return $c
}

function Read-PantheonCatalogueCache {
    # The build's cache: catalogue.json, else its .prev (a write cut short, a file spoiled); $null when neither is good.
    # @{ catalogue; from = 'file' | 'prev'; path (the file read) }.
    param([string]$DataRoot, [string]$Build)
    $path = Get-PantheonCataloguePath -DataRoot $DataRoot -Build $Build
    if (-not $path) { return $null }
    $c = Read-PantheonCatalogueFile -Path $path -Build $Build
    if ($c) { return @{ catalogue = $c; from = 'file'; path = $path } }
    $c = Read-PantheonCatalogueFile -Path ($path + '.prev') -Build $Build
    if ($c) { return @{ catalogue = $c; from = 'prev'; path = $path + '.prev' } }
    return $null
}

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonCatalogueOneStep)
function Move-PantheonCatalogueOneStep {
    # (2026-12-23, one-step writers) -From put in -To's place in one step: Windows' replacing move (MoveFileEx with
    # replace-existing, through Microsoft.VisualBasic's FileSystem.MoveFile), also when there is no file yet. File.Replace
    # is two steps for anyone looking (the old file renamed away, then the new one in), and left no file for a moment at
    # nearly every write (see Move-PantheonFileIntoPlace, Pantheon.Account.psm1). With -Prev, the file it replaces is
    # copied there first. A copy or move refused while someone has the file open (5, 32) is tried again, 10 times
    # about 50 ms apart, unevenly (2026-12-27): five even waits were at times all met by whatever looks at the file.
    param([string]$From, [string]$To, [string]$Prev = '')
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)
        }
    }
}
function Write-PantheonCatalogueText {
    # Atomically: the text to .part, the file it replaces kept as .prev, then the .part renamed into place.
    param([string]$Path, [string]$Text)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $part = $Path + '.part'
    [System.IO.File]::WriteAllText($part, $Text, $script:CatalogueUtf8)
    Move-PantheonCatalogueOneStep -From $part -To $Path -Prev ($Path + '.prev')
}

function Update-PantheonCatalogueCache {
    # Builds the catalogue of one game build through the page's engine and keeps it. RawDir: that build's raw export
    # folder (default <data>\gamedata\<build>\raw). Returns @{ ok; rows; problem; path }. A failed build keeps the file
    # there was; nothing half-made is written.
    param([string]$AppRoot, [string]$DataRoot, [string]$Build, [string]$RawDir = '', [long]$NowMs = 0)
    if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $path = Get-PantheonCataloguePath -DataRoot $DataRoot -Build $Build
    if (-not $path) { return @{ ok = $false; rows = 0; problem = 'Not a game build name'; path = '' } }
    if (-not $RawDir) { $RawDir = Join-Path (Split-Path -Parent $path) 'raw' }
    $globals = @{}; $keys = @()
    foreach ($file in @(Get-ChildItem -LiteralPath $RawDir -Filter 'Export*.json' -File -ErrorAction SilentlyContinue)) {
        if ($file.BaseName -notmatch '^Export[A-Za-z]{1,40}$') { continue }
        $globals['__file_' + $file.BaseName] = [System.IO.File]::ReadAllText($file.FullName, $script:CatalogueUtf8)
        $keys += $file.BaseName
    }
    if (-not $keys.Count) { return @{ ok = $false; rows = 0; problem = 'No game data for this build yet'; path = $path } }
    $globals.__keys = ConvertTo-Json -InputObject @($keys) -Compress
    $globals.__corrections = '{}'
    $corr = Join-Path $AppRoot 'data\wiki\corrections.json'
    if (Test-Path -LiteralPath $corr -PathType Leaf) { $globals.__corrections = [System.IO.File]::ReadAllText($corr, $script:CatalogueUtf8) }
    # The wiki tables with game ids (abilities.json's frames and abilities, by name): they fill names DE leaves out.
    $globals.__wikiAbilities = '{}'
    $wikiAb = Join-Path $AppRoot 'data\wiki\abilities.json'
    if (Test-Path -LiteralPath $wikiAb -PathType Leaf) { $globals.__wikiAbilities = [System.IO.File]::ReadAllText($wikiAb, $script:CatalogueUtf8) }
    # The rows as the cache keeps them: { id, name, kind, source, wikiAt }, sorted by id, so the same input gives the
    # same file. buildCache's own merge (export, wiki, corrections, aliases: docs/reference/data-sources.md) is the
    # engine's; it is handed the corrections file's catalogue part and uses what it knows of it.
    $step = @'
(function (g) {
  var files = {}, skipped = 0;
  JSON.parse(g.__keys).forEach(function (k) { try { files[k] = JSON.parse(g['__file_' + k]); } catch (e) { skipped++; } g['__file_' + k] = null; });
  var corr = {}; try { corr = JSON.parse(g.__corrections) || {}; } catch (e) { corr = {}; }
  var wa = {}; try { wa = JSON.parse(g.__wikiAbilities) || {}; } catch (e) { wa = {}; }
  g.__wikiAbilities = null;
  var byName = function (o) { var out = []; if (o && typeof o === 'object') for (var n in o) if (o[n] && typeof o[n].id === 'string') out.push({ id: o[n].id, name: n }); return out; };
  var wiki = { tables: { frames: byName(wa.frames), abilities: byName(wa.abilities) }, at: typeof wa.readAt === 'number' ? wa.readAt : null };
  // The engine's merge (PantheonGameData.buildCache): the export, the wiki's gaps, Pantheon's corrections; the alias
  // list is engine/codex.js's own (Invoke-PantheonEngine hands it app/data/aliases.json).
  var built = PantheonGameData.buildCache(files, { wiki: wiki, corrections: corr.catalogue || null });
  var list = Array.isArray(built) ? built : (built && Array.isArray(built.rows) ? built.rows : []);
  var rows = [];
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (!r || typeof r.id !== 'string' || !r.id) { skipped++; continue; }
    rows.push({ id: r.id, name: typeof r.name === 'string' && r.name ? r.name : r.id.split('/').pop(), kind: r.kind || r.category || '',
      source: r.source || 'export', wikiAt: typeof r.wikiAt === 'number' ? r.wikiAt : null });
  }
  rows.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  var count = function (v) { return Array.isArray(v) ? v.length : typeof v === 'number' ? v : 0; };
  return JSON.stringify({ rows: rows, skipped: skipped + (built && typeof built.skipped === 'number' ? built.skipped : 0),
    engineVersion: built && typeof built.version === 'number' ? built.version : 0, reasons: built && Array.isArray(built.reasons) ? built.reasons.slice(0, 20) : [],
    hidden: count(built && built.hidden), unknownCorrections: count(built && built.unknownCorrections), differs: count(built && built.differs), wikiUnplaced: count(built && built.wikiUnplaced) });
})(this);
'@
    try {
        $files = Get-PantheonCatalogueEngineFiles -AppRoot $AppRoot
        $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files $files -Globals $globals -Script $step -MaxMegabytes 512
    } catch { return @{ ok = $false; rows = 0; problem = 'The catalogue could not be built: ' + $_.Exception.Message; path = $path } }
    finally { $globals = $null }
    $got = $null
    try { $got = $json | ConvertFrom-Json } catch { $got = $null }
    if (-not $got -or @($got.rows).Count -lt 1) { return @{ ok = $false; rows = 0; problem = 'The catalogue came back empty'; path = $path } }
    $wiki = Get-PantheonWikiAges -AppRoot $AppRoot -NowMs $NowMs
    $out = [ordered]@{ version = $script:CatalogueVersion; build = $Build; builtAt = $NowMs; skipped = [int]$got.skipped;
        engineVersion = [int]$got.engineVersion; reasons = @($got.reasons); hidden = [int]$got.hidden; unknownCorrections = [int]$got.unknownCorrections; differs = [int]$got.differs; wikiUnplaced = [int]$got.wikiUnplaced;
        wiki = [ordered]@{ oldest = $wiki.oldest; limitDays = $wiki.limitDays; stale = @($wiki.stale) }; rows = @($got.rows) }
    try { Write-PantheonCatalogueText -Path $path -Text (ConvertTo-Json -InputObject $out -Depth 6 -Compress) }
    catch { return @{ ok = $false; rows = 0; problem = 'The catalogue could not be saved: ' + $_.Exception.Message; path = $path } }
    return @{ ok = $true; rows = @($got.rows).Count; problem = ''; path = $path }
}

function Test-PantheonCatalogueEngine {
    # The catalogue's engine files load in Windows' own JavaScript engine and build a made-up catalogue (two entries, one with a name
    # DE leaves out, so labels.js is used): '' or the first problem (helper checks, the suite's R143).
    param([string]$AppRoot)
    try {
        $files = Get-PantheonCatalogueEngineFiles -AppRoot $AppRoot
        $script = 'var G = PantheonGameData, f = { ExportWeapons: { ExportWeapons: [{ uniqueName: "/Lotus/MadeUp/Gun", name: "Madeup Gun" }, { uniqueName: "/Lotus/MadeUp/NoName" }] } };' +
            ' var b = G.buildCache(f, {}).rows; String(b.length)'
        $r = Invoke-PantheonEngine -AppRoot $AppRoot -Files $files -Globals @{} -Script $script -MaxMegabytes 64
        if ([int]$r -lt 2) { return "The catalogue engine built $r rows from two made-up entries" }
        return ''
    } catch { return $_.Exception.Message }
}

Export-ModuleMember -Function Test-PantheonCatalogueEngine, Get-PantheonCataloguePath, Get-PantheonWikiAges, Read-PantheonCatalogueCache, Update-PantheonCatalogueCache
