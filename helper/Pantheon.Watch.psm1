# Pantheon background watch (R143). Windows PowerShell 5.1.
#
# The helper keeps working while the Pantheon page is closed. For Kairos's phone alerts it needs the same rules as
# the page, so it runs the page's own engine files (app/js/engine/*.js) in Windows' built-in JavaScript engine
# (chakra.dll, through helper/PantheonJs.cs, compiled by Add-Type like PantheonLzma.cs). No program is started.
#
# Two steps:
# 1. The watch list (heavy, in a background runspace, only when something it depends on changed): the stored game
#    data, the current account's inventory and the saved goals go through PantheonWatch.watchList, the result is
#    written to <data>\kairos-watch.json: what the goals still need, the relics that can hold it, node names.
# 2. The round (light, every few minutes): the world view and the watch list go through PantheonWatch.found and
#    phoneLines; the helper sends each line once (Pantheon.Helper.psm1, Invoke-PantheonWatchRound).

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Retry.psm1') -Force   # (2026-12-18, update readiness 4) one quick retry on 5xx
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
# The engine files the watch runs, in load order. They must keep to the syntax chakra.dll reads (see watch.js).
# (s57: owned and shops for the rotating shops' alerts in the list; rotations for them in the round)
# (normalise, 2026-12-19) The shared forms first: the vocabulary, time, formatting and damage types the others use.
$script:SharedEngineFiles = @('vocab', 'time', 'format', 'damage')
$script:WatchEngineFiles = $script:SharedEngineFiles + @('codex', 'kinds', 'progress', 'gamedata', 'drops', 'reader', 'account', 'goals', 'kairos', 'owned', 'shops', 'watch')
$script:RoundEngineFiles = $script:SharedEngineFiles + @('codex', 'kairos', 'owned', 'shops', 'rotations', 'watch')
# The engine's memory cap for the watch list (the game data is tens of megabytes as JSON).
$script:ListMaxMegabytes = 1536

function Initialize-PantheonJs {
    if (-not ('Pantheon.Js' -as [type])) {
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonJs.cs'), $script:Utf8NoBom)
        Add-Type -TypeDefinition $source -Language CSharp
    }
}

function Invoke-PantheonEngine {
    # Runs engine files (names under app/js/engine, without .js) and then Script in a fresh engine. Globals: name ->
    # string, set before anything runs (big JSON goes in this way and is parsed by the script). Returns the
    # script's last value as a string; throws with the engine's message on an error.
    param([string]$AppRoot, [string[]]$Files, [hashtable]$Globals, [string]$Script, [int]$MaxMegabytes = 256)
    Initialize-PantheonJs
    $scripts = New-Object System.Collections.Generic.List[string]
    $names = New-Object System.Collections.Generic.List[string]
    $scripts.Add('var globalThis = this;'); $names.Add('shim')
    # (Index plan step 4b) The alias names (app/data/aliases.json) for engine/codex.js, read when it loads.
    $aliasPath = Join-Path $AppRoot 'data\aliases.json'
    if ($Files -contains 'codex' -and (Test-Path -LiteralPath $aliasPath -PathType Leaf)) { $scripts.Add('var __pantheonAliases = ' + [System.IO.File]::ReadAllText($aliasPath, $script:Utf8NoBom) + ';'); $names.Add('aliases.json') }
    foreach ($f in $Files) {
        if ($f -notmatch '^[a-z][a-z0-9-]{1,30}$') { throw "Not an engine file: $f" }
        $scripts.Add([System.IO.File]::ReadAllText((Join-Path $AppRoot "js\engine\$f.js"), $script:Utf8NoBom)); $names.Add("$f.js")
    }
    $scripts.Add($Script); $names.Add('watch step')
    $gNames = @(); $gValues = @()
    if ($Globals) { foreach ($k in $Globals.Keys) { $gNames += [string]$k; $gValues += [string]$Globals[$k] } }
    return [Pantheon.Js]::Run($scripts.ToArray(), $names.ToArray(), [string[]]$gNames, [string[]]$gValues, $MaxMegabytes)
}

# (2026-12-25) An engine kept open for a reader that calls it many times a minute: Invoke-PantheonEngine starts a new
# engine and loads its files and tables at every call, which for the vendor reader was most of a reading's time.
#   $s = New-PantheonEngineSession -AppRoot <app> -Files @('portau') [-MaxMegabytes 64]
#   Invoke-PantheonEngineSession -Session $s -Globals @{ a = '...' } -Script 'JSON.stringify(...)'
#   Close-PantheonEngineSession -Session $s
# What a script leaves in a global variable is still there at the next call. After an error close it and make another.
function New-PantheonEngineSession {
    param([string]$AppRoot, [string[]]$Files, [int]$MaxMegabytes = 128)
    Initialize-PantheonJs
    foreach ($f in @($Files)) { if ($f -notmatch '^[a-z][a-z0-9-]{1,30}$') { throw "Not an engine file: $f" } }
    $session = New-Object 'Pantheon.Js+Session' $MaxMegabytes
    try {
        [void]$session.Call('var globalThis = this;', 'shim', $null, $null)
        foreach ($f in @($Files)) { [void]$session.Call([System.IO.File]::ReadAllText((Join-Path $AppRoot "js\engine\$f.js"), $script:Utf8NoBom), "$f.js", $null, $null) }
    } catch { $session.Dispose(); throw }
    return $session
}

function Invoke-PantheonEngineSession {
    param($Session, [hashtable]$Globals, [string]$Script)
    $gNames = @(); $gValues = @()
    if ($Globals) { foreach ($k in $Globals.Keys) { $gNames += [string]$k; $gValues += [string]$Globals[$k] } }
    return $Session.Call($Script, 'session step', [string[]]$gNames, [string[]]$gValues)
}

function Close-PantheonEngineSession {
    param($Session)
    if ($Session) { try { $Session.Dispose() } catch { } }
}

function Get-PantheonWatchPath {
    param($Settings)
    return (Join-Path $Settings.DataRoot 'kairos-watch.json')
}

function Get-PantheonWatchList {
    # The stored watch list, or $null.
    param($Settings)
    $path = Get-PantheonWatchPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
    try { return ([System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json) } catch { return $null }
}

function Update-PantheonWatchList {
    # Works out the watch list from files on disk and writes it (atomically) to OutPath. RawDir: the current game
    # build's raw export folder. InventoryPath: the current account's inventory.json, or ''. GoalsJson: the saved
    # goals as a JSON array. ShopsJson (s57, opt-in): { table, config } as JSON for the rotating shops' part, or ''.
    # RecordJson (data convergence, step 3): the account record (Get-PantheonAccountRecord) as JSON, or '': laid over
    # the inventory as the page lays it (PantheonAccount.fromRecord), so the phone and the page agree. CopyAt: the
    # copy's time (meta.sourceTime), so a record behind the copy is not used. Returns @{ ok; wanted; problem }.
    param([string]$AppRoot, [string]$RawDir, [string]$InventoryPath, [string]$GoalsJson, [string]$OutPath, [string]$Signature, [long]$NowMs, [string]$ShopsJson = '', [string]$RecordJson = '', [long]$CopyAt = 0)
    $globals = @{ __goals = $GoalsJson; __inventory = ''; __drops = ''; __shops = $ShopsJson; __now = [string]$NowMs; __record = $RecordJson; __copyAt = [string]$CopyAt }
    $keys = @()
    foreach ($file in @(Get-ChildItem -LiteralPath $RawDir -Filter 'Export*.json' -File -ErrorAction SilentlyContinue)) {
        $key = $file.BaseName
        if ($key -notmatch '^Export[A-Za-z]{1,40}$') { continue }
        $globals["__file_$key"] = [System.IO.File]::ReadAllText($file.FullName, $script:Utf8NoBom)
        $keys += $key
    }
    if (-not $keys.Count) { return @{ ok = $false; wanted = 0; problem = 'No game data yet' } }
    $drops = Join-Path $RawDir 'Drops.json'
    if (Test-Path -LiteralPath $drops -PathType Leaf) { $globals.__drops = [System.IO.File]::ReadAllText($drops, $script:Utf8NoBom) }
    if ($InventoryPath -and (Test-Path -LiteralPath $InventoryPath -PathType Leaf)) { $globals.__inventory = [System.IO.File]::ReadAllText($InventoryPath, $script:Utf8NoBom) }
    # (BH3-063) The wiki's acquisition lines, shipped with the app: gear the Market sells built is bought, not looked for.
    $globals.__acquisition = ''
    $acq = Join-Path $AppRoot 'data\wiki\acquisition.json'
    if (Test-Path -LiteralPath $acq -PathType Leaf) { $globals.__acquisition = [System.IO.File]::ReadAllText($acq, $script:Utf8NoBom) }
    $globals.__keys = ConvertTo-Json -InputObject @($keys) -Compress
    $step = @'
(function (g) {
  var files = {};
  JSON.parse(g.__keys).forEach(function (k) { files[k] = JSON.parse(g['__file_' + k]); g['__file_' + k] = null; });
  var list = PantheonWatch.watchList({ files: files, drops: g.__drops ? JSON.parse(g.__drops) : null, inventory: g.__inventory ? JSON.parse(g.__inventory) : null, goals: JSON.parse(g.__goals || '[]'),
    shops: g.__shops ? JSON.parse(g.__shops) : null, now: Number(g.__now), acquisition: g.__acquisition ? JSON.parse(g.__acquisition) : null,
    record: g.__record ? JSON.parse(g.__record) : null, copyAt: Number(g.__copyAt) || 0 });
  return JSON.stringify(list);
})(this);
'@
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files $script:WatchEngineFiles -Globals $globals -Script $step -MaxMegabytes $script:ListMaxMegabytes
    $globals = $null
    $list = $json | ConvertFrom-Json
    $doc = [ordered]@{ version = 1; at = $NowMs; signature = $Signature; account = [bool]$list.account; list = $list }
    $text = ConvertTo-Json -InputObject $doc -Depth 8 -Compress
    $part = $OutPath + '.part'
    [System.IO.File]::WriteAllText($part, $text, $script:Utf8NoBom)
    Move-PantheonFileOver -From $part -To $OutPath
    return @{ ok = $true; wanted = @($list.wanted).Count; problem = '' }
}

function Get-PantheonWatchLines {
    # The light step: the world view (as JSON) matched against the stored watch list (as JSON). Returns
    # @{ found = <count>; lines = @(@{ key; text }) }. Shops (s57, opt-in): the rotating shops' lines too, with
    # AcrithisJson the wiki's kept report of her picks ('' when there is none).
    param([string]$AppRoot, [string]$WorldJson, [string]$ListJson, [long]$NowMs, [switch]$Shops, [string]$AcrithisJson = '')
    $step = @'
(function (g) {
  var stored = JSON.parse(g.__list);   // the stored file ({ version, at, signature, list }) or the list itself
  var list = stored && stored.list ? stored.list : stored, world = JSON.parse(g.__world), now = Number(g.__now);
  var found = PantheonWatch.found(world, list, now), lines = PantheonWatch.phoneLines(found);
  if (g.__shops === '1' && list && list.shops) lines = lines.concat(PantheonWatch.shopLines(PantheonWatch.shopState(world, list.shops, g.__acrithis ? JSON.parse(g.__acrithis) : null, now)));
  return JSON.stringify({ found: found.length, lines: lines });
})(this);
'@
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files $script:RoundEngineFiles -Globals @{ __world = $WorldJson; __list = $ListJson; __now = [string]$NowMs; __shops = $(if ($Shops) { '1' } else { '' }); __acrithis = $AcrithisJson } -Script $step
    $r = $json | ConvertFrom-Json
    return @{ found = [int]$r.found; lines = @($r.lines) }
}

function Get-PantheonWatchFound {
    # (2026-12-15) One round's working-out, with nothing sent: the world view matched against the stored watch list.
    # Returns @{ found; lines; problem }. It is what Invoke-PantheonWatchRound (Pantheon.Helper) did before it sent
    # anything, put here so that the round worked out in a background runspace and the one worked out on the
    # helper's own thread run the same statements. -View: what Get-PantheonWorldView gave ($null: no world state).
    param([string]$AppRoot, $View, [string]$ListPath, [bool]$Shops, [string]$AcrithisPath, [long]$NowMs)
    if (-not (Test-Path -LiteralPath $ListPath -PathType Leaf)) { return @{ found = 0; lines = @(); problem = 'Your goals'' needs are not worked out yet' } }
    if (-not $View) { return @{ found = 0; lines = @(); problem = 'The world state could not be read' } }
    # (s57) the rotating shops' lines too when that alert is on, with the wiki's kept report of Acrithis's picks
    $acrithisJson = ''
    if ($Shops -and $AcrithisPath -and (Test-Path -LiteralPath $AcrithisPath -PathType Leaf)) { try { $acrithisJson = [System.IO.File]::ReadAllText($AcrithisPath, $script:Utf8NoBom) } catch { $acrithisJson = '' } }
    $r = Get-PantheonWatchLines -AppRoot $AppRoot -WorldJson (ConvertTo-Json -InputObject $View -Depth 10 -Compress) -ListJson ([System.IO.File]::ReadAllText($ListPath, $script:Utf8NoBom)) -NowMs $NowMs -Shops:$Shops -AcrithisJson $acrithisJson
    return @{ found = $r.found; lines = @($r.lines); problem = '' }
}

function Read-PantheonWorldSource {
    # (2026-12-15) The world state as its source gives it now (an address, or a file for the checks):
    # @{ text; problem; tookMs }. Nothing is kept or logged here: the helper does that with the answer on its own
    # thread (Save-PantheonWorldStateAnswer in Pantheon.Helper), wherever this ran.
    param([string]$Source, [int]$TimeoutSec = 15)
    $text = $null
    $problem = ''
    $took = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        if ($Source -match '^https?://') {
            # (2026-12-18, update readiness 4) A 5xx or a dropped connection is tried once more after 1.5 s, only while
            # the whole read stays within the time limit plus 5 s (this may run on the helper's thread): a fetch that
            # timed out is not tried again here; Get-PantheonWorldStateWait spaces those out.
            # (perf pass 3, 2026-12-18) The budget was the time limit plus 5 s, counted before the second try: a fetch
            # that timed out after 15 s was still tried again (15 + 1.5 < 20), so a server that took the connection and
            # said nothing held the helper's thread 31.5 s instead of 15. The budget is now the time limit itself: a
            # quick 5xx or a refused connection is still tried once more, a fetch that timed out is not.
            $box = @{ answer = $null }
            [void](Invoke-PantheonWithRetry -Kind 'world' -BudgetMs ([long]$TimeoutSec * 1000) -Action { $box.answer = Invoke-PantheonWebRead -Uri $Source -TimeoutSec $TimeoutSec -WholeSec 60 -MaxBytes 33554432 })
            $text = $box.answer.Content
        } else {
            $text = [System.IO.File]::ReadAllText($Source, $script:Utf8NoBom)
        }
    } catch {
        $problem = $_.Exception.Message
    }
    return @{ text = $text; problem = $problem; tookMs = [long]$took.ElapsedMilliseconds }
}

function Test-PantheonEngineFiles {
    # Loads every engine file the watch uses in chakra.dll and returns '' or the first problem (helper checks).
    param([string]$AppRoot)
    try {
        $r = Invoke-PantheonEngine -AppRoot $AppRoot -Files $script:WatchEngineFiles -Globals @{} -Script "[typeof PantheonGameData, typeof PantheonDrops, typeof PantheonAccount, typeof PantheonGoals, typeof PantheonKairos, typeof PantheonOwned, typeof PantheonShops, typeof PantheonWatch].join(',')"
        if ($r -ne 'object,object,object,object,object,object,object,object') { return "Not every engine loaded: $r" }
        $r2 = Invoke-PantheonEngine -AppRoot $AppRoot -Files $script:RoundEngineFiles -Globals @{} -Script "[typeof PantheonRotations, typeof PantheonShops, typeof PantheonWatch.shopState].join(',')"
        if ($r2 -ne 'object,object,function') { return "Not every round engine loaded: $r2" }
        return ''
    } catch { return $_.Exception.Message }
}

Export-ModuleMember -Function Initialize-PantheonJs, New-PantheonEngineSession, Invoke-PantheonEngineSession, Close-PantheonEngineSession, Invoke-PantheonEngine, Get-PantheonWatchPath, Get-PantheonWatchList, Update-PantheonWatchList, Get-PantheonWatchLines, Test-PantheonEngineFiles, Get-PantheonWatchFound, Read-PantheonWorldSource
