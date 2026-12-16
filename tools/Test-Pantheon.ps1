# Pantheon test suite (Windows PowerShell 5.1).
# Runs the helper inside this process (a runspace, no child PowerShell) against a scratch folder
# and made-up fixtures, then checks the page, the API and every refusal. Prints one line per check.
# Never touches real user data, never opens a browser, stops only the helper it started.

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path $repoRoot ('tests\out\run-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
New-Item -ItemType Directory -Path $scratch -Force | Out-Null

# (2026-12-15) A run's folder was never removed: 920 of them had gathered by then (250,000 files, 650 MB). At the
# start of a run the earlier ones go, all but the newest three, which stay for looking into a run that failed. Only
# folders named as this script names them (run-<digits>), and only directly in tests\out. A link inside one is
# removed as a link, never what it points at; a folder that cannot be removed (a file in use) is left for a later run.
function Remove-TestFolderTree {
    param([string]$Path)
    $dir = New-Object System.IO.DirectoryInfo($Path)
    if (-not $dir.Exists) { return }
    if (-not ($dir.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
        foreach ($entry in $dir.GetFileSystemInfos()) {
            if ($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { $entry.Delete() }
            elseif ($entry -is [System.IO.DirectoryInfo]) { Remove-TestFolderTree -Path $entry.FullName }
            else { if ($entry.Attributes -band [System.IO.FileAttributes]::ReadOnly) { $entry.Attributes = [System.IO.FileAttributes]::Normal }; $entry.Delete() }
        }
        if ($dir.Attributes -band [System.IO.FileAttributes]::ReadOnly) { $dir.Attributes = [System.IO.FileAttributes]::Directory }
    }
    $dir.Delete()
}
function Remove-TestOldRun {
    # Removes the run folders in $OutRoot older than the newest $Keep (the run named $Current not counted, and never
    # removed). Returns the names of the folders removed.
    param([string]$OutRoot, [string]$Current, [int]$Keep = 3)
    $gone = @()
    if (-not (Test-Path -LiteralPath $OutRoot)) { return $gone }
    $earlier = @(Get-ChildItem -LiteralPath $OutRoot -Directory -Force | Where-Object { $_.Name -match '^run-\d{10,17}$' -and $_.Name -ne $Current } | Sort-Object { [decimal]$_.Name.Substring(4) } -Descending)
    foreach ($old in @($earlier | Select-Object -Skip $Keep)) {
        try { Remove-TestFolderTree -Path $old.FullName; $gone += $old.Name } catch { }
    }
    return $gone
}
try { [void](Remove-TestOldRun -OutRoot (Join-Path $repoRoot 'tests\out') -Current (Split-Path -Leaf $scratch)) } catch { }

# (2026-12-15) EE.log is read both ways all through this run. Since that day a reader tries a pattern only on the lines
# that can match it; with this table in place (Pantheon.EeLog: Compare-PantheonEeBothWays) every text a reader is given,
# by a check or by the helper below, is also read the old way, every rule on every line, and the matches are compared.
# So each rule is tried both ways on the made-up lines of its own checks. The last check of the run wants no difference.
$eeBothWays = [hashtable]::Synchronized(@{ compared = 0; different = (New-Object System.Collections.ArrayList) })
[AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.BothWays', $eeBothWays)

$testPort = 47899
$env:PANTHEON_HOME = Join-Path $scratch 'data'
$env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$env:PANTHEON_WORLDSTATE = Join-Path $repoRoot 'tests\fixtures\worldstate.sample.json'
$env:PANTHEON_NTFY = Join-Path $scratch 'phone-alerts.txt'   # phone alerts go to this file, never to a service
# s47: the invigoration lookup reads a made-up answer file (never browse.wf's server).
$env:PANTHEON_INVIGORATIONS = Join-Path $scratch 'invigoration-answer.json'
[System.IO.File]::WriteAllText($env:PANTHEON_INVIGORATIONS, '{"suits":["/Lotus/Powersuits/Volt/VoltBaseSuit","/Lotus/Powersuits/Harlequin/HarlequinBaseSuit","/Lotus/Powersuits/Hoplite/HopliteBaseSuit"],"offensiveUpgrades":["/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationPrimaryCritChance","/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationMeleeDamage","/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationPowerDuration"],"defensiveUpgrades":["/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationPowerEfficiency","/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationMovementSpeed","/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationEnergyRegen"],"extra":"<script>"}', (New-Object System.Text.UTF8Encoding($false)))
# s50, plan 26: the local AI is never the PC's own in a test: a port nothing listens on, no program file, made-up PC facts.
$env:PANTHEON_OLLAMA = 'http://127.0.0.1:47993'
$env:PANTHEON_OLLAMA_EXE = 'none'
$env:PANTHEON_PC_FACTS = Join-Path $scratch 'pc-facts.json'
[System.IO.File]::WriteAllText($env:PANTHEON_PC_FACTS, '{"gpu":"A made-up card","gpuGb":6,"ramGb":16,"diskGb":200}', (New-Object System.Text.UTF8Encoding($false)))
# s48: the live extras read made-up answers (never browse.wf's live service): two sides of one invasion with rows that
# must be dropped, and a bounty cycle that ends in an hour.
$env:PANTHEON_ORACLE = Join-Path $scratch 'oracle-source'
New-Item -ItemType Directory -Path $env:PANTHEON_ORACLE -Force | Out-Null
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_ORACLE 'invasions.json'), '{"activation":1,"expiry":1795778100,"invasions":[{"id":"6b07580a63b1d37e06142ec0","node":"SolNode67","ally":"FC_CORPUS","allyPay":[{"ItemCount":3,"ItemType":"/Lotus/Types/Items/Research/EnergyComponent"},{"ItemCount":"many","ItemType":"<b>"}],"missions":["Capture","Territory","<script>"]},{"id":"6b07580a63b1d37e06142ec0","node":"SolNode67","ally":"FC_GRINEER","allyPay":[],"missions":["Exterminate","Defense"]},{"id":"not-an-id","node":"SolNode1","ally":"FC_CORPUS","missions":["Spy"]},{"id":"6b07580a63b1d37e06142ec1","node":"../../x","ally":"FC_CORPUS","missions":["Spy"]},null]}', (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_ORACLE 'bounty-cycle.json'), ('{"expiry":' + ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 3600000) + ',"rot":"B","vaultRot":"C","zarimanFaction":"FC_GRINEER","bounties":{"ZarimanSyndicate":[{"node":"SolNode231","challenge":"/Lotus/Types/Challenges/Zariman/ZarimanFindMelicaCacheChallenge"},{"node":"bad node","challenge":"/Lotus/x/y"}],"EntratiLabSyndicate":[],"HexSyndicate":[{"node":"SolNode851","challenge":"/Lotus/Types/Challenges/Vania/VaniaAbilityKillEasy","ally":"/Lotus/Types/Gameplay/1999Wf/ProtoframeAllies/AoiAllyAgent"}],"Other":[{"node":"SolNode1","challenge":"/Lotus/a/b"}]}}'), (New-Object System.Text.UTF8Encoding($false)))
# s52: trade prices read made-up answers (never warframe.market): one part with three days of trades and rows that
# must be dropped, one listed only without "blueprint" at the end, one answer in the wrong shape.
$env:PANTHEON_MARKET = Join-Path $scratch 'market-source'
New-Item -ItemType Directory -Path $env:PANTHEON_MARKET -Force | Out-Null
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_MARKET 'braton_prime_barrel.json'), '{"payload":{"statistics_closed":{"48hours":[],"90days":[{"datetime":"2026-11-24","volume":10,"min_price":2,"max_price":9,"median":4},{"datetime":"2026-11-25","volume":30,"min_price":3,"max_price":12,"median":6},{"datetime":"2026-11-26","volume":"many","median":900},{"datetime":"2026-11-26","volume":5,"median":-1},{"datetime":"2026-11-26","volume":4,"median":50,"mod_rank":5},null]},"extra":"<script>"}}', (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_MARKET 'rhino_prime_neuroptics.json'), '{"payload":{"statistics_closed":{"48hours":[{"volume":2,"median":15,"min_price":14,"max_price":16}],"90days":[]}}}', (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_MARKET 'odd_prime_thing.json'), '{"nothing":true}', (New-Object System.Text.UTF8Encoding($false)))
# s47: made-up arbitration and Steel Path incursion schedules around now (never browse.wf): an hourly file from two
# hours ago, a daily file from yesterday, each with lines that must be dropped.
$env:PANTHEON_SCHEDULES = Join-Path $scratch 'schedules-source'
New-Item -ItemType Directory -Path $env:PANTHEON_SCHEDULES -Force | Out-Null
$schedNow = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $schedHour = $schedNow - ($schedNow % 3600); $schedDay = $schedNow - ($schedNow % 86400)
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_SCHEDULES 'arbys.txt'), ((@(0..29 | ForEach-Object { '{0},SolNode{1}' -f ($schedHour + ($_ - 2) * 3600), (100 + $_) }) + @('<script>alert(1)</script>', '123,../../x', '')) -join "`n"), (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_SCHEDULES 'sp-incursions.txt'), ((@(0..3 | ForEach-Object { '{0};SolNode{1},ClanNode{1},SolNode2{1},SolNode3{1},SettlementNode{1},SolNode5{1}' -f ($schedDay + ($_ - 1) * 86400), $_ }) + @('not a row', ($schedDay.ToString() + ';<b>'))) -join "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
# Plan 24: what Ebisu reads from the WARFRAME Wiki comes from made-up files here (never the wiki): the report of
# Acrithis's picks (with one line that must be dropped), a picture under a name the shop table names, and a web page
# under another such name that must be refused.
$env:PANTHEON_WIKI = Join-Path $scratch 'wiki-source'
New-Item -ItemType Directory -Path $env:PANTHEON_WIKI -Force | Out-Null
$wikiWeek = [DateTime]::UtcNow.Date.ToString('yyyy-MM-dd')
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_WIKI 'acrithis.txt'), "{{#vardefine:AcrithisObserved|$wikiWeek}}`n{{#vardefine:AcrithisItem1|Kuva}}{{#vardefine:AcrithisItem2|Enigma Sense}}{{#vardefine:AcrithisItem3|<script>alert(1)</script>}}`n", (New-Object System.Text.UTF8Encoding($false)))
Copy-Item -LiteralPath (Get-ChildItem -LiteralPath (Join-Path $repoRoot 'tests\fixtures\wikiicons') -Filter '*.png' | Select-Object -First 1).FullName -Destination (Join-Path $env:PANTHEON_WIKI 'Ruhang.png')
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_WIKI 'Jai.png'), '<html><body>Checking your browser</body></html>', (New-Object System.Text.UTF8Encoding($false)))
# Plan 33 step 5: made-up element-bonus tables in the wiki's shape (the edit times, the Tenet page, the Coda page with its
# two batches), with a row that must be dropped (an element the game does not have, a script in a name).
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_WIKI 'valence-edits.json'), '{"query":{"pages":{"1":{"title":"Tenet Weapons","revisions":[{"timestamp":"2026-11-27T10:00:00Z"}]},"2":{"title":"Coda Weapons","revisions":[{"timestamp":"2026-11-20T10:00:00Z"}]}}}}', (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_WIKI 'tenet.txt'), "<tr><td>{{Weapon|Tenet Madeup}}</td><td>{{D|Heat}}</td><td>{{ValenceBonusPercentageColor|40.5}}</td></tr>`n<tr><td>{{Weapon|Tenet Other}}</td><td>{{D|Fire}}</td><td>{{ValenceBonusPercentageColor|30}}</td></tr>`n<tr><td><script>x</script></td><td>{{D|Cold}}</td><td>{{ValenceBonusPercentageColor|30}}</td></tr>", (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_WIKI 'coda.txt'), "<th>Weapon (Batch A)</th>`n<tr><td>Coda Madeup</td><td>{{D|Cold}}</td><td>{{ValenceBonusPercentageColor|31.4}}</td></tr>`n<th>Weapon (Batch B)</th>`n<tr><td>Coda Second</td><td>{{D|Toxin}}</td><td>{{ValenceBonusPercentageColor|27.0}}</td></tr>`n<tr><td>Coda Third</td><td>{{D|Magnetic}}</td><td>{{ValenceBonusPercentageColor|25.3}}</td></tr>", (New-Object System.Text.UTF8Encoding($false)))
$env:PANTHEON_PORT = [string]$testPort
$env:PANTHEON_NO_BROWSER = '1'
$env:PANTHEON_DRYRUN = ''
$env:PANTHEON_NO_AUTODATA = '1'
$env:PANTHEON_EXPORT_INDEX = Join-Path $repoRoot 'tests\fixtures\export\index_en.txt.lzma'
$env:PANTHEON_EXPORT_BASE = Join-Path $repoRoot 'tests\fixtures\export'
$env:PANTHEON_EXPORT_WANT = 'ExportWarframes,ExportUpgrades'
$env:PANTHEON_PICTURE_BASE = Join-Path $repoRoot 'tests\fixtures\pictures'   # made-up pictures; never DE's servers
$env:PANTHEON_WIKIICON_BASE = Join-Path $repoRoot 'tests\fixtures\wikiicons'   # made-up Incarnon evolution icons; never the wiki
$env:PANTHEON_DROPS_BASE = Join-Path $repoRoot 'tests\fixtures\drops'
$env:PANTHEON_DE_DROPS = Join-Path $repoRoot 'tests\fixtures\de-drops\droptables.html'   # made-up page in DE's shape; never the live one
$env:PANTHEON_ALECA_FILE = Join-Path $scratch 'aleca\lastData.dat'
New-Item -ItemType Directory -Path (Split-Path $env:PANTHEON_ALECA_FILE) -Force | Out-Null
# DE public-profile lookups read made-up fixtures from a folder (never the live endpoint) in tests.
$env:PANTHEON_PROFILE_SOURCE = Join-Path $repoRoot 'tests\fixtures\profiles'
$env:PANTHEON_PROFILE_GAP_MS = '0'   # the per-account hour and the 429 pause stay real; tested with a clock below
$env:PANTHEON_CONNECT_COOKIES = Join-Path $repoRoot 'tests\fixtures\connect-cookies.json'   # "log in to fetch id" runs with no real browser
$env:PANTHEON_EELOG = Join-Path $repoRoot 'tests\fixtures\eelog\EE.log'   # a made-up game log; never the owner's
$env:PANTHEON_EELOG_EVERY_MS = '0'
$env:PANTHEON_WARFRAME_LOGS = Join-Path $scratch 'warframe-logs'   # plan 32: the game updater reads made-up launcher logs here; never the owner's
$env:PANTHEON_NO_SCREEN = '1'   # plan 46: the live companion never looks at the real screen in a test run
$env:PANTHEON_UPDATER = 'off'   # plan 32: and it never starts, presses or closes anything in a test run
$env:PANTHEON_APPUPDATE = 'off'   # s57: Pantheon's own update check never asks GitHub in a test run
# Huginn reads its feeds and the Wayback Machine from made-up files (never the live sites); runs start only on "Check now".
$env:PANTHEON_NEWS_SOURCE = Join-Path $repoRoot 'tests\fixtures\news'
$env:PANTHEON_NEWS_GAP_MS = '0'
$env:PANTHEON_NEWS_AUTO = '0'
$env:PANTHEON_NO_TRAY = '1'   # R143: no tray icon, and the console is never put away, in a test run
$env:PANTHEON_WATCH = 'off'   # R143: the background watch is driven by hand below
# Session 6: shortcuts go to scratch folders (never the real Desktop, Start menu or taskbar); the helper makes them on start.
$env:PANTHEON_SHORTCUT_DESKTOP = Join-Path $scratch 'shortcuts\desktop'
$env:PANTHEON_SHORTCUT_STARTMENU = Join-Path $scratch 'shortcuts\startmenu'
$env:PANTHEON_SHORTCUT_TASKBAR = Join-Path $scratch 'shortcuts\taskbar'
foreach ($d in $env:PANTHEON_SHORTCUT_DESKTOP, $env:PANTHEON_SHORTCUT_STARTMENU, $env:PANTHEON_SHORTCUT_TASKBAR) { New-Item -ItemType Directory -Path $d -Force | Out-Null }

# Made-up inventories (never real data). Includes fields Pantheon must drop (Mailbox, GuildId, Settings).
function New-TestInventoryJson {
    param([string]$Created = '1400000000000', [int]$Stacks = 25, [long]$Credits = 1000000, [int]$Suits = 2)
    $misc = @(for ($i = 1; $i -le $Stacks; $i++) { @{ ItemType = "/Lotus/Types/Items/MiscItems/TestResource$i"; ItemCount = 100 + $i } })
    $suitList = @(for ($i = 1; $i -le $Suits; $i++) { @{ ItemType = '/Test/Powersuits/Alpha'; XP = 900000; Features = 3; Polarized = 2; ItemId = @{ '$oid' = "aaaa$i" }
        ArchonCrystalUpgrades = @(@{ Color = 'ACC_RED_MYTHIC'; UpgradeType = '/Lotus/Upgrades/Invigorations/ArchonCrystalUpgrades/ArchonCrystalUpgradeWarframeAbilityStrengthMythic' })
        Configs = @(@{ AbilityOverride = @{ Ability = '/Test/Abilities/Gamma'; Index = 2 } }) } })
    $inv = [ordered]@{
        Created = @{ '$date' = @{ '$numberLong' = $Created } }; PlayerLevel = 12; RegularCredits = $Credits; FusionPoints = 5000; PremiumCredits = 50
        Suits = $suitList
        LongGuns = @(@{ ItemType = '/Test/Weapons/KuvaRifle'; XP = 800000; Features = 35; Polarized = 5; UpgradeType = '/Lotus/Weapons/Grineer/KuvaLich/Upgrades/InnateDamageRandomMod'
            UpgradeFingerprint = '{"compat":"/Test/Weapons/KuvaRifle","buffs":[{"Tag":"InnateRadDamage","Value":811546944}]}' })
        MiscItems = $misc
        XPInfo = @(@{ ItemType = '/Test/Powersuits/Alpha'; XP = 900000 })
        Upgrades = @(@{ ItemType = '/Test/Mods/Serration'; UpgradeFingerprint = '{"lvl":10}' },
            @{ ItemType = '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare'; UpgradeFingerprint = '{"compat":"/Test/Weapons/KuvaRifle","lvl":8,"rerolls":3,"pol":"AP_ATTACK","buffs":[{"Tag":"WeaponCritChanceMod","Value":536870911}],"curses":[]}' })
        RawUpgrades = @(@{ ItemType = '/Test/Mods/Serration'; ItemCount = 3 })
        Affiliations = @(@{ Tag = 'SteelMeridianSyndicate'; Standing = 12345; Title = 2 })
        InfestedFoundry = @{ XP = 2250; ConsumedSuits = @(@{ s = '/Test/Powersuits/Beta' }); InvigorationSuitOfferings = @('/Test/Powersuits/AlphaBaseSuit'); InvigorationsApplied = 4 }
        Mailbox = @{ LastInboxId = 'made-up-private' }; GuildId = @{ '$oid' = 'made-up-clan' }; Settings = @{ Language = 'made-up' }
        # Plan 24: lists Pantheon does not keep, of which only ids and counts stay (never the other fields).
        FlavourItems = @(@{ ItemType = '/Lotus/Types/StoreItems/AvatarImages/TestGlyph'; Color = 'made-up-colour' }, @{ ItemType = '/Lotus/Types/StoreItems/AvatarImages/TestGlyph' }, @{ ItemType = 'not a game id <script>' })
        ShipDecorations = @(@{ ItemType = '/Lotus/Types/Items/ShipDecos/TestDeco'; ItemCount = 3; Position = 'made-up-place' })
        # (s54) The Tektolyst Artifacts are kept; the Operator's loadouts are kept with their arcanes only.
        Antiques = @(@{ ItemType = '/Lotus/Weapons/Operator/Antiques/MaduraiBow/MaduraiBowAntique'; Configs = @(@{ Upgrades = @('aaaaaaaaaaaaaaaaaaaaaaaa', '') }) })
        FocusLoadouts = @(@{ FocusAbility = '/Lotus/Upgrades/Focus/Attack/AttackFocusAbility'; Preset = @{ mod = 1 } }); UseAdultOperatorLoadout = $true
        AdultOperatorLoadOuts = @(@{ Skins = @('made-up-hood'); pricol = @{ t0 = 123456789 }; Upgrades = @('bbbbbbbbbbbbbbbbbbbbbbbb', '<b>') }, @{ Skins = @('made-up-hood') })
    }
    return ($inv | ConvertTo-Json -Depth 8 -Compress)
}

function Set-TestAlecaFile {
    # Encrypts like AlecaFrame (AES-128-CBC; key/IV as published by WFHelper) and writes the fixture file.
    param([string]$Json, [switch]$Wrapped)
    if ($Wrapped) { $Json = (@{ InventoryJson = $Json; MissionRewards = @() } | ConvertTo-Json -Compress -Depth 3) }
    $aes = [System.Security.Cryptography.Aes]::Create()
    $aes.Mode = 'CBC'; $aes.Padding = 'PKCS7'
    $aes.Key = [byte[]](76, 69, 79, 45, 65, 76, 69, 67, 9, 69, 79, 45, 65, 76, 69, 67)
    $aes.IV = [byte[]](49, 50, 70, 71, 66, 51, 54, 45, 76, 69, 51, 45, 113, 61, 57, 0)
    $plain = [System.Text.Encoding]::UTF8.GetBytes($Json)
    [System.IO.File]::WriteAllBytes($env:PANTHEON_ALECA_FILE, $aes.CreateEncryptor().TransformFinalBlock($plain, 0, $plain.Length))
    $aes.Dispose()
}
Set-TestAlecaFile -Json (New-TestInventoryJson) -Wrapped

$base = "http://127.0.0.1:$testPort"
$script:failures = 0
$script:checkNumber = 0

function Invoke-TestRequest {
    param([string]$Path, [string]$Method = 'GET', [hashtable]$Headers = @{}, [string]$HostName = '', $Body = $null)
    $request = [System.Net.HttpWebRequest]::Create($base + $Path)
    $request.Method = $Method
    $request.Timeout = 10000
    if ($HostName) { $request.Host = $HostName }
    foreach ($key in $Headers.Keys) { $request.Headers.Add($key, $Headers[$key]) }
    if ($null -ne $Body) {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Body)
        $request.ContentLength = $bytes.Length
        $stream = $request.GetRequestStream(); $stream.Write($bytes, 0, $bytes.Length); $stream.Close()
    } elseif ($Method -eq 'POST') { $request.ContentLength = 0 }
    try { $response = $request.GetResponse() } catch [System.Net.WebException] { $response = $_.Exception.Response; if (-not $response) { throw } }
    $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
    $text = $reader.ReadToEnd(); $reader.Close()
    $result = [pscustomobject]@{ Status = [int]$response.StatusCode; Body = $text; Headers = $response.Headers }
    $response.Close()
    return $result
}

# Progress of this run, for anyone waiting on it: tests\out\progress.json is rewritten after every check with
# done, total, percent, failed, the last check, and the time left (all times unix ms). The total is the number of
# Test-Check lines in this script, so it can be off by a check or two; it is raised when the run passes it.
$script:progressPath = Join-Path $repoRoot 'tests\out\progress.json'
$script:progressStart = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$script:progressTotal = @(Select-String -LiteralPath $PSCommandPath -Pattern '^\s+Test-Check ').Count
function Write-TestProgress {
    param([string]$State, [string]$Last)
    try {
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $done = [int]$script:checkNumber
        $total = [Math]::Max($script:progressTotal, $done)
        $left = $null
        if ($State -eq 'running' -and $done -gt 0) { $left = [long](($now - $script:progressStart) / $done * ($total - $done)) }
        $percent = 0; if ($total -gt 0) { $percent = [Math]::Round(100.0 * $done / $total, 1) }
        if ($State -ne 'running') { $left = 0; $total = $done; $percent = 100 }
        $doc = [ordered]@{ state = $State; done = $done; total = $total; percent = $percent; failed = [int]$script:failures; last = $Last
            startedAt = $script:progressStart; updatedAt = $now; elapsedMs = ($now - $script:progressStart); leftMs = $left }
        [System.IO.File]::WriteAllText($script:progressPath, ($doc | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
    } catch { }
}
Write-TestProgress -State 'running' -Last 'starting the helper'

function Test-Check {
    param([string]$Name, [scriptblock]$Condition)
    $script:checkNumber++
    $ok = $false
    $detail = ''
    try { $ok = [bool](& $Condition) } catch { $detail = ' (' + $_.Exception.Message + ')' }
    if ($ok) { Write-Output ("{0}. ok    {1}" -f $script:checkNumber, $Name) }
    else { $script:failures++; Write-Output ("{0}. FAIL  {1}{2}" -f $script:checkNumber, $Name, $detail) }
    Write-TestProgress -State 'running' -Last $Name
}

$modulePath = Join-Path $repoRoot 'helper\Pantheon.Helper.psm1'
$runner = [powershell]::Create()
[void]$runner.AddScript("Import-Module '$modulePath' -Force; Start-PantheonHelper")
$handle = $runner.BeginInvoke()

try {
    $up = $false
    for ($i = 0; $i -lt 50 -and -not $up; $i++) {
        Start-Sleep -Milliseconds 100
        try { $up = ((Invoke-TestRequest -Path '/').Status -eq 200) } catch { }
    }
    Test-Check 'helper starts and serves the page' { $up }

    $page = Invoke-TestRequest -Path '/'
    $tokenMatch = [regex]::Match($page.Body, 'name="pantheon-token" content="([0-9a-f]{64})"')
    $token = $tokenMatch.Groups[1].Value
    Test-Check 'page carries a 64-hex session token' { $tokenMatch.Success }
    Test-Check 'page sends nosniff and a content policy' { $page.Headers['X-Content-Type-Options'] -eq 'nosniff' -and $page.Headers['Content-Security-Policy'] }
    Test-Check 'stylesheet and script are served' { (Invoke-TestRequest -Path '/css/pantheon.css').Status -eq 200 -and (Invoke-TestRequest -Path '/js/main.js').Status -eq 200 }
    Test-Check 'weapon engine, riven engine and Hephaestus scripts are served' { (Invoke-TestRequest -Path '/js/engine/weapon.js').Status -eq 200 -and (Invoke-TestRequest -Path '/js/engine/riven.js').Status -eq 200 -and (Invoke-TestRequest -Path '/js/hephaestus.js').Status -eq 200 }
    # (s54) Getting through a game update: the one list of damage types, the update check and what the wiki changed.
    Test-Check 'the damage types, the update check and the wiki changes file are served' { (Invoke-TestRequest -Path '/js/engine/damage.js').Status -eq 200 -and (Invoke-TestRequest -Path '/js/engine/update.js').Status -eq 200 -and (Invoke-TestRequest -Path '/js/update-check.js').Status -eq 200 -and (Invoke-TestRequest -Path '/data/wiki/changes.json').Status -eq 200 }
    Test-Check 'the page loads the damage types before the weapon engine, and the update check before the page starts' {
        $iDamage = $page.Body.IndexOf('/js/engine/damage.js'); $iWeapon = $page.Body.IndexOf('/js/engine/weapon.js'); $iCheck = $page.Body.IndexOf('/js/update-check.js'); $iMain = $page.Body.IndexOf('/js/main.js')
        $iDamage -gt 0 -and $iDamage -lt $iWeapon -and $iCheck -gt 0 -and $iCheck -lt $iMain -and $page.Body.IndexOf('/js/engine/update.js') -gt 0
    }
    # (s59) The Tau vendors read from the game's screens (app\data\shops-seen.json), merged into the shop table by the page.
    Test-Check 'the shops read from the game are served, and each has ranks, vendors and wares that all name a game id and a price' {
        $r = Invoke-TestRequest -Path '/data/shops-seen.json'
        $seen = $r.Body | ConvertFrom-Json
        $tags = @($seen.shops.PSObject.Properties | ForEach-Object Name)
        $bad = @(foreach ($p in $seen.shops.PSObject.Properties) { foreach ($w in $p.Value.wares) { if (-not $w.types -or -not $w.types[0].StartsWith('/Lotus/') -or -not ($w.cost -gt 0) -or -not $w.currency -or -not $w.cat) { $w.name } } })
        $r.Status -eq 200 -and ($tags -join ',') -eq 'TauFornaxSyndicate,HighMoonSyndicate' -and $bad.Count -eq 0 -and
        @($seen.shops.TauFornaxSyndicate.wares).Count -ge 90 -and @($seen.shops.HighMoonSyndicate.wares).Count -ge 60 -and
        @($seen.shops.TauFornaxSyndicate.ranks).Count -eq 6 -and $seen.limits.TauFornaxSyndicate[0].per -eq 'restock' -and
        (Get-Content (Join-Path $repoRoot 'app\js\ebisu.js') -Raw).Contains("PantheonShops.addSeen(table, await s.json())")
    }
    # (s59) A faction's daily standing limit is read from the saved inventory, which keeps only the helper's listed
    # fields: every "daily" in the standing table must be one of them (the Tau pair was missing on 2026-12-10).
    Test-Check 'every faction''s daily standing field in the standing table is one the helper keeps from the inventory (Tau''s DailyAffiliationTaufornax and DailyAffiliationGlaive included)' {
        $acct = Get-Module Pantheon.Account; if (-not $acct) { $acct = Import-Module (Join-Path $repoRoot 'helper\Pantheon.Account.psm1') -PassThru -DisableNameChecking }
        $kept = & $acct { $script:KeptFields }
        $st = Get-Content (Join-Path $repoRoot 'app\data\wiki\standing.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        $daily = @($st.factions | Where-Object { $_.PSObject.Properties['daily'] -and $_.daily } | ForEach-Object { $_.daily })
        $missing = @($daily | Where-Object { $kept -notcontains $_ })
        $tau = @($st.factions | Where-Object { @('TauFornaxSyndicate', 'HighMoonSyndicate') -contains $_.tag } | ForEach-Object { "$($_.tag)=$($_.daily)" }) -join ','
        $daily.Count -ge 10 -and $missing.Count -eq 0 -and $tau -eq 'TauFornaxSyndicate=DailyAffiliationTaufornax,HighMoonSyndicate=DailyAffiliationGlaive'
    }
    Test-Check 'engine test pages are not served by the helper' { (Invoke-TestRequest -Path '/tests/js/engine-tests.html').Status -eq 404 }

    Test-Check 'status without token is refused (401)' { (Invoke-TestRequest -Path '/api/status').Status -eq 401 }
    Test-Check 'status with a wrong token is refused (401)' { (Invoke-TestRequest -Path '/api/status' -Headers @{ 'X-Pantheon-Token' = ('0' * 64) }).Status -eq 401 }
    $status = Invoke-TestRequest -Path '/api/status' -Headers @{ 'X-Pantheon-Token' = $token }
    $data = $status.Body | ConvertFrom-Json
    Test-Check 'status with token answers 200' { $status.Status -eq 200 }
    Test-Check 'status reports the fixture game build' { $data.gameBuild -eq '2026.11.01.00.00/PantheonTestBuild' -and $data.worldOk }
    $expectedVersion = (Get-Content (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version
    Test-Check "status reports the version in version.json ($expectedVersion)" { $data.version -eq $expectedVersion }
# (s59) The README's version line says the same (0.1.35 and 0.1.36 were bumped by hand and it fell behind; use tools\Set-Version.ps1).
$readmeVersion = [regex]::Match((Get-Content (Join-Path $repoRoot 'README.md') -Raw), '(?m)^Version: (\S+)').Groups[1].Value
Test-Check "README's version line says $expectedVersion, as version.json does" { $readmeVersion -eq $expectedVersion }
    Test-Check 'world state cached in the scratch data folder' { Test-Path (Join-Path $env:PANTHEON_HOME 'cache\worldstate.json') }
    Test-Check 'outside request logged' { (Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') -Raw) -match '"ok":true' }

    Test-Check 'request from another website refused (Origin)' { (Invoke-TestRequest -Path '/api/status' -Headers @{ 'X-Pantheon-Token' = $token; 'Origin' = 'https://evil.example' }).Status -eq 403 }
    Test-Check 'cross-site fetch refused (Sec-Fetch-Site)' { (Invoke-TestRequest -Path '/' -Headers @{ 'Sec-Fetch-Site' = 'cross-site' }).Status -eq 403 }
    Test-Check 'other host name refused (DNS rebinding)' { (Invoke-TestRequest -Path '/' -HostName "evil.example:$testPort").Status -eq 403 }
    # Raw socket requests, so the client cannot tidy the path before it is sent.
    function Invoke-RawGet([string]$RawPath) {
        $client = New-Object System.Net.Sockets.TcpClient('127.0.0.1', $testPort)
        try {
            $stream = $client.GetStream()
            $bytes = [System.Text.Encoding]::ASCII.GetBytes("GET $RawPath HTTP/1.1`r`nHost: 127.0.0.1:$testPort`r`nConnection: close`r`n`r`n")
            $stream.Write($bytes, 0, $bytes.Length)
            $reader = New-Object System.IO.StreamReader($stream)
            return $reader.ReadToEnd()
        } finally { $client.Close() }
    }
    # Windows' HTTP layer (http.sys) answers 403 itself; the helper's own check answers 400/404 if one ever gets through.
    Test-Check 'dot-dot path escape not served' { $raw = Invoke-RawGet '/../AGENTS.md'; ($raw -notmatch 'Rules for agents') -and ($raw -match '^HTTP/1\.1 (400|403|404)') }
    Test-Check 'encoded path escape not served' { $raw = Invoke-RawGet '/%2e%2e/AGENTS.md'; ($raw -notmatch 'Rules for agents') -and ($raw -match '^HTTP/1\.1 (400|403|404)') }
    Test-Check 'file outside app folder not served' { (Invoke-TestRequest -Path '/AGENTS.md').Status -eq 404 }
    Test-Check 'unknown file type not served' { (Invoke-TestRequest -Path '/index.htm').Status -eq 404 }
    Test-Check 'oversized body refused (413)' { (Invoke-TestRequest -Path '/api/status' -Method 'POST' -Headers @{ 'X-Pantheon-Token' = $token } -Body ('x' * 1048577)).Status -eq 413 }
    Test-Check 'stop requires POST' { (Invoke-TestRequest -Path '/api/stop' -Headers @{ 'X-Pantheon-Token' = $token }).Status -eq 405 }

    # A bad answer must not replace the good cached copy.
    Import-Module $modulePath -Force
    $env:PANTHEON_WORLDSTATE = Join-Path $repoRoot 'tests\fixtures\worldstate.bad.json'
    $kept = Update-PantheonWorldState -Settings (Get-PantheonSettings) -Force
    Test-Check 'bad world-state answer keeps the last good build' { $kept.ok -and $kept.buildLabel -eq '2026.11.01.00.00/PantheonTestBuild' }
    $env:PANTHEON_WORLDSTATE = Join-Path $repoRoot 'tests\fixtures\missing-file.json'
    $kept2 = Update-PantheonWorldState -Settings (Get-PantheonSettings) -Force
    Test-Check 'unreachable world state keeps the last good build' { $kept2.ok -and $kept2.buildLabel -eq '2026.11.01.00.00/PantheonTestBuild' }

    # --- Settings (theme and motion) ---
    $setAuth = @{ 'X-Pantheon-Token' = $token }
    $s0 = (Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json
    Test-Check 'default theme is Vitruvian Blueprint, motion follows Windows' { $s0.settings.theme -eq 'vitruvian' -and $s0.settings.motion -eq 'auto' -and @($s0.themes).Count -eq 7 }
    $s1 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"theme":"nocturne","motion":"reduced"}'
    Test-Check 'theme and motion saved' { $s1.Status -eq 200 -and (($s1.Body | ConvertFrom-Json).settings.theme -eq 'nocturne') }
    Test-Check 'settings file written in the scratch config folder' { (Get-Content (Join-Path $env:PANTHEON_CONFIG 'settings.json') -Raw) -match '"nocturne"' }
    Test-Check 'unknown theme refused' { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"theme":"neon-pink"}').Status -eq 400 }
    Test-Check 'unknown setting refused' { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"path":"C:/x"}').Status -eq 400 }
    Test-Check 'malformed settings body refused' { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{not json').Status -eq 400 }
    Test-Check 'refused change left the saved theme alone' { ((Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json).settings.theme -eq 'nocturne' }
    Test-Check 'settings need the token' { (Invoke-TestRequest -Path '/api/settings').Status -eq 401 }
    # (s57) The re-created game screens: as in the game at first; "theme" kept; anything else refused.
    Test-Check 'game screens look: "game" at first, "theme" saved and read back, an unknown look refused' {
        $gl = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"gameLook":"theme"}'
        $glBad = (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"gameLook":"neon"}').Status
        $glNow = ((Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json).settings.gameLook
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"gameLook":"game"}')
        $s0.settings.gameLook -eq 'game' -and $gl.Status -eq 200 -and $glBad -eq 400 -and $glNow -eq 'theme'
    }
    # (s59) The performance options: today's drawing at first; each saved and read back; anything else refused.
    Test-Check 'performance options: full rate, no pause and zoom at first; saved and read back; unknown values refused' {
        $p1 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"fxRate":"15","fxPause":"on","stageScale":"transform"}'
        $pBad = @('{"fxRate":"60"}', '{"fxPause":"yes"}', '{"stageScale":"css"}') | ForEach-Object { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body $_).Status }
        $pNow = ((Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json).settings
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"fxRate":"full","fxPause":"off","stageScale":"zoom"}')
        $s0.settings.fxRate -eq 'full' -and $s0.settings.fxPause -eq 'off' -and $s0.settings.stageScale -eq 'zoom' -and $p1.Status -eq 200 -and
            (@($pBad | Where-Object { $_ -ne 400 }).Count -eq 0) -and $pNow.fxRate -eq '15' -and $pNow.fxPause -eq 'on' -and $pNow.stageScale -eq 'transform'
    }
    # s47: the player's own boosters, entered by hand (made-up times).
    Test-Check 'boosters: none to begin with; a list of your own is saved, read back and replaced; a bad one is refused and changes nothing' {
        $none = @($s0.settings.boosters).Count
        $two = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"boosters":[{"kind":"affinity","from":1800000000000,"to":1800259200000},{"kind":"modChance","from":1800000000000,"to":1800003600000,"extra":"dropped"}]}'
        $got = @(($two.Body | ConvertFrom-Json).settings.boosters)
        $bad = @('{"boosters":[{"kind":"evil","from":1,"to":2}]}', '{"boosters":[{"kind":"credit","from":5,"to":5}]}', '{"boosters":[{"kind":"credit","from":0,"to":99999999999999}]}',
            '{"boosters":[{"kind":"credit","to":5}]}', '{"boosters":"affinity"}', '{"boosters":["affinity"]}', '{"boosters":[{"kind":"Affinity","from":1,"to":2}]}',
            ('{"boosters":[' + ((1..11 | ForEach-Object { '{"kind":"credit","from":1,"to":2}' }) -join ',') + ']}')) | ForEach-Object { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body $_).Status }
        $kept = @(((Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json).settings.boosters)
        $one = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"boosters":[{"kind":"resourceChance","from":1800000000000,"to":1800003600000}]}'
        $oneGot = @(($one.Body | ConvertFrom-Json).settings.boosters)
        $onFile = (Get-Content (Join-Path $env:PANTHEON_CONFIG 'settings.json') -Raw | ConvertFrom-Json)
        $empty = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"boosters":[]}'
        $after = (($empty.Body | ConvertFrom-Json).settings)
        $none -eq 0 -and $two.Status -eq 200 -and $got.Count -eq 2 -and $got[0].kind -eq 'affinity' -and $got[0].to -eq 1800259200000 -and $got[1].kind -eq 'modChance' -and
            @($got[1].PSObject.Properties.Name).Count -eq 3 -and @($bad | Where-Object { $_ -ne 400 }).Count -eq 0 -and @($bad).Count -eq 8 -and $kept.Count -eq 2 -and
            $one.Status -eq 200 -and $oneGot.Count -eq 1 -and $oneGot[0].kind -eq 'resourceChance' -and @($onFile.boosters).Count -eq 1 -and $onFile.boosters[0].from -eq 1800000000000 -and $onFile.theme -eq 'nocturne' -and
            $empty.Status -eq 200 -and @($after.boosters).Count -eq 0 -and $after.theme -eq 'nocturne'
    }
    Test-Check 'theme stylesheet served' { (Invoke-TestRequest -Path '/css/themes.css').Body -match 'data-theme="vitruvian"' }

    # --- Game data (Mimir) ---
    $env:PANTHEON_WORLDSTATE = Join-Path $repoRoot 'tests\fixtures\worldstate.sample.json'
    $auth = @{ 'X-Pantheon-Token' = $token }
    $beforeRaw = (Invoke-TestRequest -Path '/api/gamedata' -Headers $auth).Body
    $before = $beforeRaw | ConvertFrom-Json
    Test-Check 'with no game data yet, the file and warning lists are empty lists (s48: they were sent as objects, and two pages failed)' { $beforeRaw -match '"files"\s*:\s*\[\s*\]' -and $beforeRaw -match '"warnings"\s*:\s*\[\s*\]' }
    Test-Check 'game data reported as missing before the first download' { -not $before.current -and $before.needsUpdate }
    $kick = Invoke-TestRequest -Path '/api/gamedata/update' -Method 'POST' -Headers $auth
    Test-Check 'game data update starts (202)' { $kick.Status -eq 202 }
    $gd = $null
    for ($i = 0; $i -lt 300; $i++) {
        Start-Sleep -Milliseconds 200
        $gd = (Invoke-TestRequest -Path '/api/gamedata' -Headers $auth).Body | ConvertFrom-Json
        if (-not $gd.running) { break }
    }
    Test-Check 'game data update finishes' { -not $gd.running -and $gd.progress.state -eq 'done' }
    Test-Check 'current data matches the fixture build' { $gd.current.build -eq '2026.11.01.00.00_PantheonTestBuild' -and -not $gd.needsUpdate }
    Test-Check 'both export fixtures downloaded with entry counts' { (@($gd.files | Where-Object { $_.ok -and $_.key -like 'Export*' }).Count -eq 2) -and (@($gd.files | Where-Object { $_.key -eq 'ExportWarframes' })[0].entries -eq 2) }
    Test-Check 'drop tables downloaded with their source date' { $dropsRow = @($gd.files | Where-Object { $_.key -eq 'Drops' })[0]; $dropsRow.ok -and $dropsRow.entries -eq 1 -and $dropsRow.sourceModifiedAt -eq 1790000000000 }
    # (s54) Keeping the current game version to compare later ones with: needs the token and POST; clearing it again.
    $keepNo = Invoke-TestRequest -Path '/api/gamedata/keep' -Method 'POST'
    $keepGet = Invoke-TestRequest -Path '/api/gamedata/keep' -Headers $auth
    $keepYes = Invoke-TestRequest -Path '/api/gamedata/keep' -Method 'POST' -Headers $auth
    $keepSeen = (Invoke-TestRequest -Path '/api/gamedata' -Headers $auth).Body | ConvertFrom-Json
    $keepOff = Invoke-TestRequest -Path '/api/gamedata/keep/clear' -Method 'POST' -Headers $auth
    $keepGone = (Invoke-TestRequest -Path '/api/gamedata' -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'keeping a game version to compare with: refused without the token and by GET, kept by POST, shown in the status, cleared again' {
        $keepNo.Status -eq 401 -and $keepGet.Status -eq 405 -and $keepYes.Status -eq 200 -and ($keepYes.Body | ConvertFrom-Json).kept.build -eq $gd.current.build -and
        $keepSeen.kept.build -eq $gd.current.build -and $keepSeen.kept.at -gt 0 -and $keepOff.Status -eq 200 -and $null -eq $keepGone.kept -and
        (Invoke-TestRequest -Path '/api/gamedata/keep/clear' -Method 'POST').Status -eq 401
    }
    Test-Check 'drop tables served' { $dr = Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=Drops') -Headers $auth; $dr.Status -eq 200 -and ($dr.Body | ConvertFrom-Json).missionRewards }
    # P2.5: DE's own drop tables page, parsed with every table kept apart.
    $deRow = @($gd.files | Where-Object { $_.key -eq 'DeDrops' })[0]
    $deServed = Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=DeDrops') -Headers $auth
    $deJ = $deServed.Body | ConvertFrom-Json
    Test-Check 'DE drop tables downloaded and parsed with their date; served' { $deRow.ok -and $deRow.entries -eq 2 -and $deRow.lastUpdate -eq '1 January, 2026' -and $deServed.Status -eq 200 -and $deJ.lastUpdate -eq '1 January, 2026' }
    Test-Check 'DE drop tables: each table kept apart with its rotations, stages and chances; the by-item lists skipped' {
        $mr = @($deJ.sections.missionRewards); $alpha = $mr[0]
        $mr.Count -eq 2 -and $alpha.title -eq 'Testplanet/Alpha (Survival)' -and @($alpha.rows).Count -eq 3 -and $alpha.rows[0][0] -eq 'A' -and $alpha.rows[0][2] -eq '2,000 Credits Cache' -and $alpha.rows[0][3] -eq 50 -and
        $alpha.rows[2][0] -eq 'C' -and $alpha.rows[2][2] -eq 'Lith T1 Relic' -and $mr[1].title -eq 'Testplanet/Alpha (Extra)' -and $mr[1].rows[0][0] -eq $null -and
        @($deJ.sections.transientRewards)[0].rows[0][0] -eq 'A' -and @($deJ.sections.cetusRewards)[0].rows[0][1] -eq 'Stage 1' -and @($deJ.sections.cetusRewards)[0].rows[0][2] -eq '100X Oxium' -and
        @($deJ.sections.modByAvatar)[0].chance -eq 3 -and @($deJ.sections.modByAvatar)[1].title -eq "Albrecht's Made-up Drone" -and @($deJ.sections.modByAvatar)[1].rows[0][2] -eq 'Drone & Bolt' -and
        $null -eq $deJ.sections.PSObject.Properties['modByDrop']
    }
    Test-Check 'wiki enemy and damage tables served from the app folder' { (Invoke-TestRequest -Path '/data/wiki/enemies.json').Status -eq 200 -and (Invoke-TestRequest -Path '/data/wiki/damage-types.json').Body -match '"Types"' }
    # M4: the ability table (update_wiki_tables.py --abilities). Every Warframe's four abilities are in it, most with
    # numbers, and Roar's Strength row has its four ranks. A frame none of whose abilities has a page yet (the wiki
    # lists an unreleased frame with "<name> ability 1".."4") is left out of the count.
    $abReq = Invoke-TestRequest -Path '/data/wiki/abilities.json'
    Test-Check 'ability table served: frames resolve, numbers per rank read' {
        $ab = $abReq.Body | ConvertFrom-Json
        $names = @($ab.abilities.PSObject.Properties.Name)
        $withNumbers = @($ab.abilities.PSObject.Properties | Where-Object { $null -ne $_.Value.stats -and @($_.Value.stats).Count -gt 0 }).Count
        $frames = @($ab.frames.PSObject.Properties | Where-Object { $_.Value.type -eq 'Warframe' -and @($_.Value.abilities | Where-Object { $names -contains $_ }).Count -gt 0 })
        $unresolved = @($frames | ForEach-Object { $_.Value.abilities } | Where-Object { $names -notcontains $_ }).Count
        $roar = @($ab.abilities.Roar.stats | Where-Object { $_.field -eq 'strength' })[0]
        $abReq.Status -eq 200 -and $frames.Count -ge 100 -and $withNumbers -ge 250 -and $unresolved -eq 0 -and @($roar.values).Count -eq 4 -and $roar.scalesWith -eq 'strength'
    }

    # ---------- Huginn (plan 19, N-A): DE's feeds, in-game news, Wayback back-fill, the two cycles ----------
    # Made-up fixtures only (tests\fixtures\news, news-bad); every URL is read from a file, nothing leaves the PC.
    # The module is driven directly with a fixed clock (2026-11-20 12:00 UTC) in its own scratch folder; the
    # helper's routes are checked after.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.News.psm1') -Force
    $newsSettings = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'news-direct') }
    New-Item -ItemType Directory -Path $newsSettings.DataRoot -Force | Out-Null
    $nNow = [DateTimeOffset]::Parse('2026-11-20T12:00:00Z').ToUnixTimeMilliseconds()
    $nH = 3600000
    $env:PANTHEON_NEWS_SOURCE = Join-Path $repoRoot 'tests\fixtures\news'
    # The made-up archive is laid out for a six-month window (one post falls outside it); the default is a year.
    $newsUser = @{ newsBackfillMonths = 6 }
    $n1 = Invoke-PantheonNewsStep -Settings $newsSettings -User $newsUser -NowMs $nNow
    $nIndex = @(Get-PantheonNewsIndex -Settings $newsSettings)
    $nPost = Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-1000'
    $nPostRaw = [IO.File]::ReadAllText((Get-PantheonNewsPostFile -Settings $newsSettings -Id 'forum-1000'))
    Test-Check 'news: three feeds read into posts (topic ids, kinds, versions, headings and lists; no script, pictures as links)' {
        $byKey = @{}; foreach ($f in $n1.feeds) { $byKey[$f.key] = $f }
        $kinds = (@($nIndex | Where-Object { $_.id -like 'forum-10*' } | Sort-Object id | ForEach-Object { $_.kind }) -join ',')
        $byKey['pc-notes'].new -eq 2 -and $byKey['workshop'].new -eq 1 -and $byKey['announcements'].new -eq 2 -and $kinds -eq 'update,hotfix,workshop,announcement,announcement' -and
            (@($nPost.versions) -join ',') -eq '45' -and @($nPost.blocks | Where-Object { $_.t -eq 'h' -and $_.x -eq 'Changes:' }).Count -eq 1 -and @($nPost.blocks | Where-Object { $_.t -eq 'li' }).Count -eq 3 -and
            @($nPost.blocks | Where-Object { $_.t -eq 'img' -and $_.x -eq 'https://content.invalid/made-up/banner.png' }).Count -eq 1 -and $nPostRaw -notmatch 'alert\(' -and $nPostRaw -notmatch '<p>' -and
            @($nIndex | Where-Object { $_.title -eq 'A post with no topic link' }).Count -eq 0
    }
    # (2026-12-13, the owner) DE's Steam announcements: read from Steam's news list (BBCode as headings, lists and pictures;
    # video and script dropped), linked to the post on Steam; one the forum also posted shows once, as the forum's.
    $sp = Get-PantheonNewsPost -Settings $newsSettings -Id 'steam-9000000000000002'
    $spRaw = [IO.File]::ReadAllText((Get-PantheonNewsPostFile -Settings $newsSettings -Id 'steam-9000000000000002'))
    Test-Check 'news (2026-12-13): Steam announcements are read (BBCode to headings, lists, pictures; no script or video), and one the forum also gave shows once' {
        $byKey = @{}; foreach ($f in $n1.feeds) { $byKey[$f.key] = $f }
        $byKey['steam'].new -eq 2 -and $byKey['steam'].problem -eq '' -and $sp.link -eq 'https://store.steampowered.com/news/app/230410/view/9000000000000002' -and $sp.via -eq 'steam' -and
            @($sp.blocks | Where-Object { $_.t -eq 'h' -and $_.x -eq "WHAT'S INSIDE" }).Count -eq 1 -and @($sp.blocks | Where-Object { $_.t -eq 'li' }).Count -eq 2 -and
            @($sp.blocks | Where-Object { $_.t -eq 'li' -and $_.x -eq 'A made-up weapon' }).Count -eq 1 -and
            @($sp.blocks | Where-Object { $_.t -eq 'img' -and $_.x -eq 'https://clan.akamai.steamstatic.com/images/1/made-up.png' }).Count -eq 1 -and
            $spRaw -notmatch 'previewyoutube|<script|\[b\]' -and @($nIndex | Where-Object { $_.id -eq 'steam-9000000000000002' }).Count -eq 1 -and
            @($nIndex | Where-Object { $_.id -eq 'steam-9000000000000001' }).Count -eq 0 -and @($nIndex | Where-Object { $_.id -eq 'forum-1021' }).Count -eq 1
    }
    Test-Check 'news (s59): DE''s own patch notes on warframe.com are read like a feed: each note page kept under the forum topic it links, with its date (an undated hotfix placed after the note before it), only the note''s text, and the page list read again later' {
        $byKey = @{}; foreach ($f in $n1.feeds) { $byKey[$f.key] = $f }
        $u = @($nIndex | Where-Object { $_.id -eq 'forum-2001' })[0]; $h = @($nIndex | Where-Object { $_.id -eq 'forum-2002' })[0]
        $uPost = Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-2001'
        $st = Get-PantheonNewsState -Settings $newsSettings
        $byKey['site-notes'].new -eq 2 -and $byKey['site-notes'].problem -eq '' -and $u.kind -eq 'update' -and $u.via -eq 'site' -and $u.link -eq 'https://forums.warframe.com/topic/2001-update-46-made-up/' -and
            $u.publishedAt -eq [DateTimeOffset]::Parse('2026-12-20T00:00:00Z').ToUnixTimeMilliseconds() -and $h.kind -eq 'hotfix' -and $h.publishedAt -eq ($u.publishedAt + 60000) -and
            ((@($uPost.blocks) | ForEach-Object { $_.x }) -join '|') -notmatch 'Discuss|Older note' -and (@($st.feeds['site-notes'].pages.PSObject.Properties) | ForEach-Object { $_.Name }) -contains '46-0-1'
    }
    Test-Check 'news (s59): a forum page the player saved into news\inbox is kept on its board (a topic page: the first post; a saved feed: all of it); the file is then deleted; anything else moves to not-read' {
        $ib = Join-Path $newsSettings.DataRoot 'news\inbox'
        New-Item -ItemType Directory -Path $ib -Force | Out-Null
        $page = '<!-- saved from url=(0072)https://forums.warframe.com/topic/3001-dev-workshop-made-up-changes/ -->' +
            '<html><head><title>Dev Workshop: Made-Up Changes - Developer Workshop &amp; Update Notes - Warframe Forums</title></head><body><a href="https://forums.warframe.com/forum/123-developer-workshop-update-notes/">board</a>' +
            "<article id='elComment_1'><p><time datetime='2026-12-10T18:00:00Z'>then</time></p><div class='ipsType_normal ipsType_richText'><p><strong>Why:</strong></p><ul><li>A made-up change explained with enough words to count as a post.</li></ul></div></article></body></html>"
        [IO.File]::WriteAllText((Join-Path $ib 'Dev Workshop.html'), $page)
        [IO.File]::WriteAllText((Join-Path $ib 'shopping.html'), '<html><body>not a forum post</body></html>')
        $r = Import-PantheonNewsInbox -Settings $newsSettings -NowMs ($nNow + 1)
        [void](Update-PantheonNewsIndex -Settings $newsSettings)
        $w = @(Get-PantheonNewsIndex -Settings $newsSettings | Where-Object { $_.id -eq 'forum-3001' })[0]
        $r.read -eq 1 -and $r.new -eq 1 -and $r.notRead -eq 1 -and $w.kind -eq 'workshop' -and $w.source -eq 'workshop' -and $w.via -eq 'saved' -and
            $w.link -eq 'https://forums.warframe.com/topic/3001-dev-workshop-made-up-changes/' -and $w.title -eq 'Dev Workshop: Made-Up Changes' -and
            -not (Test-Path (Join-Path $ib 'Dev Workshop.html')) -and (Test-Path (Join-Path $ib 'not-read\shopping.html'))
    }
    Test-Check 'news: an announcement not about the game is left out; the player can let it back in and return to the rule' {
        $before = @($nIndex | Where-Object { $_.id -eq 'forum-1020' })[0]
        $op = @($nIndex | Where-Object { $_.id -eq 'forum-1021' })[0]
        $in = Set-PantheonNewsRelevance -Settings $newsSettings -Id 'forum-1020' -Relevant $true
        $mid = @(Get-PantheonNewsIndex -Settings $newsSettings | Where-Object { $_.id -eq 'forum-1020' })[0]
        [void](Set-PantheonNewsRelevance -Settings $newsSettings -Id 'forum-1020' -Relevant $null)
        $after = @(Get-PantheonNewsIndex -Settings $newsSettings | Where-Object { $_.id -eq 'forum-1020' })[0]
        $before.relevant -eq $false -and $before.relevanceWhy -match 'Nominated' -and $op.relevant -eq $true -and $in -and $mid.relevant -eq $true -and $mid.chosen -eq $true -and
            $after.relevant -eq $false -and $null -eq $after.chosen -and -not (Set-PantheonNewsRelevance -Settings $newsSettings -Id '../x' -Relevant $true)
    }
    Test-Check 'news: announced times read as US Eastern with its summer time; a missing year rolls on; past dates skipped' {
        $ms = { param($t) [DateTimeOffset]::Parse($t).ToUnixTimeMilliseconds() }
        $a = @(Get-PantheonNewsAnnounced -Text 'Arriving September 23rd at 11:30am ET.' -PostedMs (& $ms '2026-09-20T12:00:00Z'))
        $b = @(Get-PantheonNewsAnnounced -Text 'Removal - November 13th at 11 am ET; also July 4 (old).' -PostedMs (& $ms '2026-11-11T12:00:00Z'))
        $c = @(Get-PantheonNewsAnnounced -Text 'Ends December 31st 2026 at 11:59pm ET' -PostedMs (& $ms '2026-12-01T12:00:00Z'))
        $d = @(Get-PantheonNewsAnnounced -Text 'Back on January 5 at 2 p.m. PT' -PostedMs (& $ms '2026-12-20T12:00:00Z'))
        $a.Count -eq 1 -and $a[0].at -eq (& $ms '2026-09-23T15:30:00Z') -and $a[0].hasTime -and $b.Count -eq 1 -and $b[0].at -eq (& $ms '2026-11-13T16:00:00Z') -and
            $c[0].at -eq (& $ms '2027-01-01T04:59:00Z') -and $d[0].at -eq (& $ms '2027-01-05T22:00:00Z')
    }
    $nState = Get-PantheonNewsState -Settings $newsSettings
    $nIdx = @(Get-PantheonNewsIndex -Settings $newsSettings)
    $dueAt = { param($t) Get-PantheonNewsDue -State $nState -Options (Get-PantheonNewsOptions -User $null) -Windows (Get-PantheonNewsWindows -Index $nIdx -State $nState -NowMs $t) -NowMs $t }
    Test-Check 'news: regular cycle every 6 h; around an announced time every 10 min (30 min before to 3 h after); never under 10 min' {
        $in1h = & $dueAt ($nNow + $nH); $in6h = & $dueAt ($nNow + 6 * $nH)
        # "November 20th at 2 p.m. ET" = 19:00 UTC: its window is 18:30-22:00 UTC, i.e. 6.5 to 10 h after the clock.
        $state2 = Get-PantheonNewsState -Settings $newsSettings
        foreach ($k in @($state2.feeds.Keys)) { $state2.feeds[$k].checkedAt = $nNow + 7 * $nH }
        $win = { param($t) Get-PantheonNewsDue -State $state2 -Options (Get-PantheonNewsOptions -User $null) -Windows (Get-PantheonNewsWindows -Index $nIdx -State $state2 -NowMs $t) -NowMs $t }
        $at5 = & $win ($nNow + 7 * $nH + 5 * 60000); $at10 = & $win ($nNow + 7 * $nH + 10 * 60000)
        $quick = & $win ($nNow + 7 * $nH + 10 * 60000)
        $fast = Get-PantheonNewsOptions -User @{ newsAnticipationMinutes = 5; newsRegularHours = 0 }
        $in1h.feeds.Count -eq 0 -and $in1h.nextAt -eq ($nNow + 6 * $nH) -and $in6h.feeds.Count -eq 5 -and $at5.feeds.Count -eq 0 -and $at5.active.Count -eq 1 -and
            $at10.feeds.Count -eq 5 -and $quick.active[0].reason -eq 'announced' -and $fast.anticipationMinutes -eq 10 -and $fast.regularHours -eq 6
    }
    Test-Check 'news: a window that opens before the next regular check brings that check forward' {
        $state3 = Get-PantheonNewsState -Settings $newsSettings
        foreach ($k in @($state3.feeds.Keys)) { $state3.feeds[$k].checkedAt = $nNow + 4 * $nH }
        $r = Get-PantheonNewsDue -State $state3 -Options (Get-PantheonNewsOptions -User $null) -Windows (Get-PantheonNewsWindows -Index $nIdx -State $state3 -NowMs ($nNow + 5 * $nH)) -NowMs ($nNow + 5 * $nH)
        $r.nextAt -eq ($nNow + 6.5 * $nH)
    }
    Test-Check 'news: a new game build seen in the world state opens a 2-hour window; in-game news kept with date and text' {
        $wsDir = Join-Path $newsSettings.DataRoot 'cache'; New-Item -ItemType Directory -Path $wsDir -Force | Out-Null
        $ev = '"Events":[{"_id":{"$oid":"aaaaaaaaaaaaaaaaaaaaaaaa"},"Messages":[{"LanguageCode":"en","Message":"Made-up news item"},{"LanguageCode":"fr","Message":"Nouvelle"}],"Prop":"https://forums.warframe.com/topic/1000-update-45-made-up-update/","Date":{"$date":{"$numberLong":"1795100000000"}},"Priority":false},{"_id":{"$oid":"bbbbbbbbbbbbbbbbbbbbbbbb"},"Messages":[{"LanguageCode":"en","Message":"Join our made-up chat"}],"Prop":"https://chat.invalid/","Community":true},{"_id":{"$oid":"cccccccccccccccccccccccc"},"Messages":[{"LanguageCode":"en","Message":"/Lotus/Language/Made/Up"}],"Date":{"$date":{"$numberLong":"1795100000000"}}}]'
        [IO.File]::WriteAllText((Join-Path $wsDir 'worldstate.json'), '{"BuildLabel":"2026.11.19.10.00/madeup",' + $ev + '}')
        $s4 = Get-PantheonNewsState -Settings $newsSettings
        $first = Update-PantheonWorldNews -Settings $newsSettings -State $s4 -NowMs $nNow
        [IO.File]::WriteAllText((Join-Path $wsDir 'worldstate.json'), '{"BuildLabel":"2026.11.20.15.00/madeup2",' + $ev + '}')
        $second = Update-PantheonWorldNews -Settings $newsSettings -State $s4 -NowMs ($nNow + $nH)
        $w = @(Get-PantheonNewsWindows -Index @() -State $s4 -NowMs ($nNow + 2 * $nH) | Where-Object { $_.reason -eq 'new game build' })
        $wn = Get-PantheonNewsPost -Settings $newsSettings -Id 'world-aaaaaaaaaaaaaaaaaaaaaaaa'
        $first.new -eq 1 -and $second.new -eq 0 -and $s4.buildSeenAt -eq ($nNow + $nH) -and $w.Count -eq 1 -and $w[0].to -eq ($nNow + 3 * $nH) -and
            $wn.title -eq 'Made-up news item' -and $wn.topic -eq '1000' -and $wn.publishedAt -eq 1795100000000 -and
            -not (Get-PantheonNewsPost -Settings $newsSettings -Id 'world-bbbbbbbbbbbbbbbbbbbbbbbb') -and -not (Get-PantheonNewsPost -Settings $newsSettings -Id 'world-cccccccccccccccccccccccc')
    }
    Test-Check 'news: back-fill from archived copies: kept, older than the window dropped, no copy or a bot-check copy listed, feed posts not re-read' {
        $bf = $n1.backfill
        $p900 = Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-900'
        $why = @{}; foreach ($m in @($bf.missing)) { $why[[string]$m.id] = $m.why }
        $bf.phase -eq 'done' -and $bf.kept -eq 1 -and $bf.older -eq 1 -and @($bf.missing).Count -eq 2 -and $why['901'] -eq 'no archived copy' -and $why['902'] -match 'no post text' -and
            $p900.via -eq 'wayback' -and $p900.archivedAt -eq ([DateTimeOffset]::Parse('2026-09-30T12:00:00Z').ToUnixTimeMilliseconds()) -and $p900.title -eq 'Made-Up Update: Hotfix 44.0.1' -and
            $p900.kind -eq 'hotfix' -and @($p900.blocks | Where-Object { $_.x -match 'not kept' }).Count -eq 0 -and -not (Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-800') -and
            (Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-1000').via -eq 'feed'
    }
    Test-Check 'news: an archived copy never replaces a feed copy; a changed feed post is marked edited' {
        $before = Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-1001'
        $mk = { param($via, $text) New-PantheonNewsPost -Id 'forum-1001' -Source 'pc-notes' -SourceName 'PC Update Notes' -FeedKind 'notes' -Title $before.title -Link $before.link `
            -PublishedAt $before.publishedAt -Blocks @([ordered]@{ t = 'p'; x = $text }) -Via $via -NowMs ($nNow + 5 * 60000) }
        $kept = Save-PantheonNewsPost -Settings $newsSettings -Post (& $mk 'wayback' 'An archived copy that differs.') -NowMs ($nNow + 5 * 60000)
        $same = Save-PantheonNewsPost -Settings $newsSettings -Post (& $mk 'feed' (@($before.blocks | ForEach-Object { $_.x }) -join "`n")) -NowMs ($nNow + 5 * 60000)
        $edited = Save-PantheonNewsPost -Settings $newsSettings -Post (& $mk 'feed' 'DE changed the post.') -NowMs ($nNow + 6 * 60000)
        $after = Get-PantheonNewsPost -Settings $newsSettings -Id 'forum-1001'
        $kept -eq 'kept' -and $edited -eq 'edited' -and $after.editedAt -eq ($nNow + 6 * 60000) -and $after.firstSeenAt -eq $before.firstSeenAt -and $after.blocks[0].x -eq 'DE changed the post.'
    }
    $n2 = Invoke-PantheonNewsStep -Settings $newsSettings -User $newsUser -NowMs ($nNow + 11 * 60000) -Force
    $env:PANTHEON_NEWS_SOURCE = Join-Path $repoRoot 'tests\fixtures\news-bad'
    $n3 = Invoke-PantheonNewsStep -Settings $newsSettings -User $newsUser -NowMs ($nNow + 30 * 60000) -Force
    $n3State = Get-PantheonNewsState -Settings $newsSettings
    $n4 = Invoke-PantheonNewsStep -Settings $newsSettings -User $newsUser -NowMs ($nNow + 30 * 60000 + 61 * 60000) -Force
    $n4State = Get-PantheonNewsState -Settings $newsSettings
    $env:PANTHEON_NEWS_SOURCE = Join-Path $repoRoot 'tests\fixtures\news'
    Test-Check 'news: an unchanged feed answers 304; a bot check, a 403 and a page that is not RSS back off 1 h, then 6 h; posts are kept' {
        $pc2 = @($n2.feeds | Where-Object { $_.key -eq 'pc-notes' })[0]
        $p = @{}; foreach ($f in $n3.feeds) { $p[$f.key] = $f.problem }
        $pc2.status -eq 304 -and $p['pc-notes'] -match 'bot check' -and $p['workshop'] -match 'refused' -and $p['announcements'] -match 'not an RSS' -and
            $n3State.feeds['pc-notes'].failures -eq 1 -and $n3State.feeds['pc-notes'].backoffUntil -eq ($nNow + 30 * 60000 + $nH) -and
            $n4State.feeds['workshop'].failures -eq 2 -and $n4State.feeds['workshop'].backoffUntil -eq ($nNow + 91 * 60000 + 6 * $nH) -and
            @(Get-PantheonNewsIndex -Settings $newsSettings).Count -ge 6
    }
    Test-Check 'news: every news request in the test run read a fixture file (none left the PC)' {
        $lines = @(Get-Content (Join-Path $newsSettings.DataRoot 'logs\requests.jsonl'))
        $lines.Count -ge 15 -and @($lines | Where-Object { $_ -notmatch '"url":"file:' }).Count -eq 0
    }
    # (2026-12-14) The forum's feeds through the player's own browser (opt-in, Pantheon.NewsBrowser.psm1). The test
    # stand-in only (PANTHEON_NEWS_BROWSER_FAKE): no browser starts and nothing leaves the PC.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.NewsBrowser.psm1') -Force
    $nbFake = Join-Path $scratch 'news-browser-fake'
    New-Item -ItemType Directory -Path $nbFake -Force | Out-Null
    foreach ($nbName in 'forums.warframe.com_forum_3-pc-update-notes.xml_', 'forums.warframe.com_forum_123-developer-workshop-update-notes.xml_', 'forums.warframe.com_forum_170-announcements-events.xml_') {
        Copy-Item -LiteralPath (Join-Path $repoRoot ('tests\fixtures\news\' + $nbName)) -Destination $nbFake -Force
    }
    $nbUser = @{ newsBackfillMonths = 0; newsBrowser = 'on' }
    $nbRun = {
        param([string]$Mode, [string]$Folder, $Check = $null, [switch]$Stuck)
        [IO.File]::WriteAllText((Join-Path $nbFake 'mode.txt'), $Mode)
        $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch $Folder) }
        New-Item -ItemType Directory -Path $set.DataRoot -Force | Out-Null
        if ($Stuck) {
            # The forum's feeds as they stood before: 30 refusals and a long back-off.
            $st = Get-PantheonNewsState -Settings $set
            foreach ($k in 'pc-notes', 'workshop', 'announcements') { $st.feeds[$k].failures = 30; $st.feeds[$k].backoffUntil = $nNow + 6 * $nH; $st.feeds[$k].problem = 'The forum answered with a bot check' }
            New-Item -ItemType Directory -Path (Join-Path $set.DataRoot 'news') -Force | Out-Null
            [IO.File]::WriteAllText((Join-Path $set.DataRoot 'news\state.json'), ($st | ConvertTo-Json -Depth 10))
        }
        $box = [hashtable]::Synchronized(@{ step = ''; check = $(if ($Check) { $Check } else { New-PantheonNewsCheck }) })
        $r = Invoke-PantheonNewsStep -Settings $set -User $nbUser -NowMs $nNow -Progress $box
        return [pscustomobject]@{ result = $r; state = (Get-PantheonNewsState -Settings $set); check = $box.check; log = @(Get-Content (Join-Path $set.DataRoot 'logs\requests.jsonl')) }
    }
    $env:PANTHEON_NEWS_BROWSER_FAKE = $nbFake
    $env:PANTHEON_NEWS_CHECK_WAIT_MS = '400'
    $nbOpen = & $nbRun 'open' 'news-browser-open' -Stuck
    $nbClick = New-PantheonNewsCheck
    $nbRefused = Add-PantheonNewsCheckClick -Check $nbClick -Fx 0.5 -Fy 0.5
    $nbClick.state = 'needed'
    $nbOutside = Add-PantheonNewsCheckClick -Check $nbClick -Fx 1.5 -Fy 0.5
    $nbQueued = Add-PantheonNewsCheckClick -Check $nbClick -Fx 0.31 -Fy 0.42
    $nbAsked = & $nbRun 'check' 'news-browser-asked' -Check $nbClick
    $nbClosed = & $nbRun 'closed' 'news-browser-closed'
    $nbCancel = New-PantheonNewsCheck
    $nbCancelOut = Wait-PantheonNewsCheck -Check $nbCancel -WaitMs 5000 -Look { $nbCancel.cancel = $true; '' } -Click { param($x, $y) } -Passed { $false } -Show { }
    $env:PANTHEON_NEWS_BROWSER_FAKE = $null
    $env:PANTHEON_NEWS_CHECK_WAIT_MS = $null
    Test-Check 'news through the browser: one start reads the three forum feeds, logged as via browser; the old refusals are forgotten once' {
        $b = $nbOpen.result['browser']
        $pc = @($nbOpen.result.feeds | Where-Object { $_.key -eq 'pc-notes' })[0]
        $via = @($nbOpen.log | Where-Object { $_ -match '"via":"browser"' })
        $b.ok -and -not $b.asked -and $pc.new -eq 2 -and $via.Count -eq 3 -and $nbOpen.state['browserReset'] -eq $true -and
            $nbOpen.state.feeds['workshop'].failures -eq 0 -and $nbOpen.state.feeds['announcements'].okAt -eq $nNow -and $nbOpen.check.state -eq 'passed'
    }
    Test-Check 'news through the browser: the forum asks, the player''s own click lets it in; a click is taken only while it asks and inside the picture' {
        $b = $nbAsked.result['browser']
        -not $nbRefused -and -not $nbOutside -and $nbQueued -and $b.asked -and $b.outcome -eq 'passed' -and $nbClick.clicked -eq 1 -and
            $nbClick.state -eq 'passed' -and $nbClick.frame -eq '' -and @($nbAsked.result.feeds | Where-Object { $_.problem }).Count -eq 0
    }
    Test-Check 'news through the browser: nobody clicks, so it gives up without a click of its own and the feeds back off; Not now ends the wait' {
        $b = $nbClosed.result['browser']
        $b.outcome -eq 'gaveup' -and $nbClosed.check.clicked -eq 0 -and $nbClosed.check.state -eq 'gaveup' -and
            $nbClosed.state.feeds['pc-notes'].failures -eq 1 -and $nbClosed.state.feeds['pc-notes'].problem -match 'nobody did in time' -and
            $nbCancelOut -eq 'cancelled'
    }
    $nh0 = Invoke-TestRequest -Path '/api/news/human' -Headers $auth
    $nh1 = Invoke-TestRequest -Path '/api/news/human/click' -Method 'POST' -Headers $auth -Body '{"fx":0.5,"fy":0.5}'
    $nh2 = Invoke-TestRequest -Path '/api/news/human/click' -Method 'POST' -Headers $auth -Body '{"fx":"x"}'
    $nh3 = Invoke-TestRequest -Path '/api/news/human/show' -Method 'POST' -Headers $auth
    $nh4 = Invoke-TestRequest -Path '/api/news/human' -Headers @{}
    Test-Check 'news check routes: no check asked now; a click, a bad click and Show are refused; the token is needed' {
        (($nh0.Body | ConvertFrom-Json).state -eq 'none') -and $nh1.Status -eq 409 -and $nh2.Status -eq 400 -and $nh3.Status -eq 409 -and $nh4.Status -eq 401
    }
    # The helper's routes (its own data folder; automatic runs are off in tests, so "Check now" starts the run).
    $nl0 = Invoke-TestRequest -Path '/api/news' -Headers $auth
    $nc = Invoke-TestRequest -Path '/api/news/check' -Method 'POST' -Headers $auth
    $nWait = [DateTime]::UtcNow.AddSeconds(30)
    do { Start-Sleep -Milliseconds 300; $nl = Invoke-TestRequest -Path '/api/news' -Headers $auth; $nlj = $nl.Body | ConvertFrom-Json } while ($nlj.job -and $nlj.job.running -and [DateTime]::UtcNow -lt $nWait)
    Test-Check 'news routes: list, Check now, one post, the relevance choice; bad ids and values refused' {
        $l0 = $nl0.Body | ConvertFrom-Json
        $post = Invoke-TestRequest -Path '/api/news/post?id=forum-1000' -Headers $auth
        $badId = Invoke-TestRequest -Path '/api/news/post?id=..%2Fstate' -Headers $auth
        $rel = Invoke-TestRequest -Path '/api/news/relevance' -Method 'POST' -Headers $auth -Body '{"id":"forum-1020","relevant":true}'
        $relBad = Invoke-TestRequest -Path '/api/news/relevance' -Method 'POST' -Headers $auth -Body '{"id":"forum-1020","relevant":"yes"}'
        $relNone = Invoke-TestRequest -Path '/api/news/relevance' -Method 'POST' -Headers $auth -Body '{"id":"forum-9999","relevant":true}'
        $noToken = Invoke-TestRequest -Path '/api/news'
        $nl0.Status -eq 200 -and @($l0.status.feeds).Count -eq 5 -and $nc.Status -eq 202 -and $nlj.job.state -eq 'done' -and @($nlj.posts).Count -ge 5 -and
            $post.Status -eq 200 -and ($post.Body | ConvertFrom-Json).title -eq 'Update 45: Made-Up Update' -and $badId.Status -eq 404 -and $rel.Status -eq 200 -and $relBad.Status -eq 400 -and
            $relNone.Status -eq 404 -and $noToken.Status -eq 401
    }
    Test-Check 'news settings: on/off and alerts take on or off; months 0-60, hours 1-48, minutes 10-60' {
        $ok = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"newsBackfillMonths":12,"newsRegularHours":3,"newsAnticipationMinutes":15,"newsAlerts":"off"}'
        $bad1 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"newsBackfillMonths":61}'
        $bad2 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"newsAnticipationMinutes":5}'
        $bad3 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"news":"maybe"}'
        $off = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"news":"off"}'
        $refused = Invoke-TestRequest -Path '/api/news/check' -Method 'POST' -Headers $auth
        $on = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"news":"on","newsBackfillMonths":6,"newsRegularHours":6,"newsAnticipationMinutes":10}'
        $s = ($ok.Body | ConvertFrom-Json).settings
        $ok.Status -eq 200 -and $s.newsBackfillMonths -eq 12 -and $s.newsRegularHours -eq 3 -and $s.newsAnticipationMinutes -eq 15 -and $bad1.Status -eq 400 -and $bad2.Status -eq 400 -and
            $bad3.Status -eq 400 -and $off.Status -eq 200 -and $refused.Status -eq 409 -and $on.Status -eq 200
    }
    $file = Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=ExportWarframes') -Headers $auth
    Test-Check 'export file served and parses (raw line break repaired)' { $file.Status -eq 200 -and (($file.Body | ConvertFrom-Json).ExportWarframes.Count -eq 2) }
    Test-Check 'export file needs the token' { (Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=ExportWarframes')).Status -eq 401 }
    Test-Check 'unknown export key refused' { (Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=NotAnExport') -Headers $auth).Status -eq 404 }
    Test-Check 'odd characters in the query refused' { (Invoke-TestRequest -Path ('/api/gamedata/file?build=x/y&key=ExportWarframes') -Headers $auth).Status -eq 400 }
    # Plan 22: the picture cache (a made-up image list and made-up pictures from tests\fixtures; never DE's servers).
    $picPath = '/picture?id=%2FLotus%2FTest%2F'
    $picKept = { @(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_HOME 'pictures\files') -Recurse -File -ErrorAction SilentlyContinue).Count }
    $pic = Invoke-TestRequest -Path ($picPath + 'Alpha')
    Test-Check 'picture: served as a PNG to the page (an image tag sends no token), kept in the scratch data folder' {
        $pic.Status -eq 200 -and $pic.Headers['Content-Type'] -eq 'image/png' -and $pic.Headers['Cache-Control'] -match 'max-age=\d+' -and (& $picKept) -eq 1
    }
    Test-Check 'picture: an answer that is not a picture is refused and not kept' { (Invoke-TestRequest -Path ($picPath + 'NotAPicture')).Status -eq 404 -and (& $picKept) -eq 1 }
    Test-Check 'picture: a picture the source lacks, an id the list lacks, and list rows that leave /Lotus/ answer 404' {
        @('Gone', 'Unknown', 'Escape', 'Elsewhere') | ForEach-Object { if ((Invoke-TestRequest -Path ($picPath + $_)).Status -ne 404) { throw $_ } }
        (Invoke-TestRequest -Path '/picture?id=%2FOther%2FThing').Status -eq 404 -and (Invoke-TestRequest -Path '/picture').Status -eq 404 -and (& $picKept) -eq 1
    }
    # Incarnon evolution icons: only files the shipped table lists, from a folder of made-up files (never the wiki).
    $iconKept = { @(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_HOME 'pictures\wiki') -File -ErrorAction SilentlyContinue).Count }
    $icon = Invoke-TestRequest -Path '/wikiicon?file=IncarnonAmmoPool.png'
    Test-Check 'evolution icon: a listed file is served as a PNG and kept; one that is not a picture, one the folder lacks and one the table does not list answer 404' {
        $icon.Status -eq 200 -and $icon.Headers['Content-Type'] -eq 'image/png' -and (& $iconKept) -eq 1 -and
        (Invoke-TestRequest -Path '/wikiicon?file=XCritChanceYStatChance.png').Status -eq 404 -and (Invoke-TestRequest -Path '/wikiicon?file=IncarnonCritChanceCritDamage.png').Status -eq 404 -and
        (Invoke-TestRequest -Path '/wikiicon?file=NotInTheTable.png').Status -eq 404 -and (Invoke-TestRequest -Path '/wikiicon?file=..%2F..%2Fsettings.json').Status -eq 404 -and (Invoke-TestRequest -Path '/wikiicon').Status -eq 404 -and (& $iconKept) -eq 1
    }
    Test-Check 'evolution icon: refused for another website and for POST; with fetching off a kept one is still served and nothing new is fetched' {
        $was = $env:PANTHEON_WIKIICON_BASE
        $cross = (Invoke-TestRequest -Path '/wikiicon?file=IncarnonAmmoPool.png' -Headers @{ 'Sec-Fetch-Site' = 'cross-site' }).Status -eq 403 -and (Invoke-TestRequest -Path '/wikiicon?file=IncarnonAmmoPool.png' -Method 'POST').Status -eq 405
        $env:PANTHEON_WIKIICON_BASE = 'off'
        try { $cross -and (Invoke-TestRequest -Path '/wikiicon?file=IncarnonAmmoPool.png').Status -eq 200 -and (Invoke-TestRequest -Path '/wikiicon?file=IncarnonFormAOEonHit.png').Status -eq 404 } finally { $env:PANTHEON_WIKIICON_BASE = $was }
    }
    Test-Check 'picture: refused for another website, and for POST' {
        (Invoke-TestRequest -Path ($picPath + 'Alpha') -Headers @{ 'Sec-Fetch-Site' = 'cross-site' }).Status -eq 403 -and (Invoke-TestRequest -Path ($picPath + 'Alpha') -Method 'POST').Status -eq 405
    }
    Test-Check 'picture: with downloads off a kept picture is still served and nothing new is fetched' {
        $was = $env:PANTHEON_PICTURE_BASE; $env:PANTHEON_PICTURE_BASE = 'off'
        try { (Invoke-TestRequest -Path ($picPath + 'Alpha')).Status -eq 200 -and (Invoke-TestRequest -Path ($picPath + 'Gone')).Status -eq 404 } finally { $env:PANTHEON_PICTURE_BASE = $was }
    }
    Test-Check 'picture: the status counts what is kept and the list read (3 usable rows); the list request was logged' {
        $ps = (Invoke-TestRequest -Path '/api/pictures' -Headers $auth).Body | ConvertFrom-Json
        $ps.kept -eq 1 -and $ps.bytes -gt 0 -and $ps.list.entries -eq 3 -and $ps.downloads -and (Invoke-TestRequest -Path '/api/pictures').Status -eq 401 -and
            (Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') -Raw) -match 'ExportManifest\.json'
    }
    Test-Check 'N-D: the data status says which copy of DE''s drop tables is kept; no older copy yet' {
        $s = (Invoke-TestRequest -Path '/api/gamedata' -Headers $auth).Body | ConvertFrom-Json
        $s.deDrops.ok -and $s.deDrops.lastUpdate -eq '1 January, 2026' -and $s.deDrops.checkedAt -gt 0 -and -not $s.deDrops.hasPrevious -and
        (Invoke-TestRequest -Path ('/api/gamedata/file?build=' + $gd.current.build + '&key=DeDropsPrev') -Headers $auth).Status -eq 404
    }
    Test-Check 'N-D: reading DE''s drop tables again needs POST and the token' {
        (Invoke-TestRequest -Path '/api/gamedata/dedrops' -Method 'POST').Status -eq 401 -and (Invoke-TestRequest -Path '/api/gamedata/dedrops' -Headers $auth).Status -eq 405
    }
    Test-Check 'requests to the export files were logged' { (Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') -Raw) -match 'ExportUpgrades_en\.json' }

    # A bad update (empty list) must not replace the current data.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Data.psm1') -Force
    $env:PANTHEON_EXPORT_INDEX = Join-Path $repoRoot 'tests\fixtures\export-bad\index_en.txt.lzma'
    $env:PANTHEON_EXPORT_BASE = Join-Path $repoRoot 'tests\fixtures\export-bad'
    $badReport = Update-PantheonGameData -Settings (Get-PantheonSettings) -BuildLabel '2026.12.01.00.00/PantheonBadBuild'
    $after = Get-PantheonCurrentData -Settings (Get-PantheonSettings)
    Test-Check 'empty export list refused' { -not $badReport.ok -and ($badReport.problems -join ' ') -match 'empty' }
    Test-Check 'refused update keeps the current data' { $after.build -eq '2026.11.01.00.00_PantheonTestBuild' }
    # Good export files but a drop file without mission rewards: refused, current data kept.
    $env:PANTHEON_EXPORT_INDEX = Join-Path $repoRoot 'tests\fixtures\export\index_en.txt.lzma'
    $env:PANTHEON_EXPORT_BASE = Join-Path $repoRoot 'tests\fixtures\export'
    $env:PANTHEON_DROPS_BASE = Join-Path $repoRoot 'tests\fixtures\drops-bad'
    $badDrops = Update-PantheonGameData -Settings (Get-PantheonSettings) -BuildLabel '2026.12.02.00.00/PantheonBadDrops'
    Test-Check 'drop file without mission rewards refused' { -not $badDrops.ok -and ($badDrops.problems -join ' ') -match 'Drops' }
    Test-Check 'refused drop update keeps the current data' { (Get-PantheonCurrentData -Settings (Get-PantheonSettings)).build -eq '2026.11.01.00.00_PantheonTestBuild' }
    # A page that is not DE's drop tables: a warning only, the game data still updates (separate data folder).
    $env:PANTHEON_DROPS_BASE = Join-Path $repoRoot 'tests\fixtures\drops'
    $env:PANTHEON_DE_DROPS = Join-Path $repoRoot 'tests\fixtures\de-drops-bad\droptables.html'
    $deBad = Update-PantheonGameData -Settings ([pscustomobject]@{ DataRoot = (Join-Path $scratch 'de-bad') }) -BuildLabel '2026.12.03.00.00/PantheonBadDeDrops'
    Test-Check 'a page that is not DE''s drop tables is a warning; the rest of the game data still updates' { $deBad.ok -and ($deBad.warnings -join ' ') -match 'DE drop tables' -and -not @($deBad.files | Where-Object { $_.key -eq 'DeDrops' })[0].ok -and -not (Test-Path (Join-Path $scratch 'de-bad\gamedata\2026.12.03.00.00_PantheonBadDeDrops\raw\DeDrops.json')) }
    $env:PANTHEON_DE_DROPS = Join-Path $repoRoot 'tests\fixtures\de-drops\droptables.html'
    # Huginn N-D: DE's drop tables read again into the current build; a changed page keeps the old copy.
    $rrSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'dedrops-reread') }
    [void](Update-PantheonGameData -Settings $rrSet -BuildLabel '2026.12.05.00.00/PantheonReread')
    $rrRaw = Join-Path $scratch 'dedrops-reread\gamedata\2026.12.05.00.00_PantheonReread\raw'
    $rrSame = Update-PantheonDeDrops -Settings $rrSet
    $rrEntry1 = @((Get-PantheonDataReport -Settings $rrSet -Build '2026.12.05.00.00_PantheonReread').files | Where-Object { $_.key -eq 'DeDrops' })[0]
    $rrFiles1 = @(Get-ChildItem $rrRaw -Name)   # (the checks below run after every re-read, so the files are noted now)
    $rrPage = Join-Path $scratch 'de-drops-new.html'
    $rrHtml = [IO.File]::ReadAllText((Join-Path $repoRoot 'tests\fixtures\de-drops\droptables.html')).Replace('1 January, 2026', '5 February, 2026').Replace('Common (50.00%)', 'Common (40.00%)')
    [IO.File]::WriteAllText($rrPage, $rrHtml, (New-Object System.Text.UTF8Encoding($false)))
    $env:PANTHEON_DE_DROPS = $rrPage
    $rrNew = Update-PantheonDeDrops -Settings $rrSet
    $rrEntry2 = @((Get-PantheonDataReport -Settings $rrSet -Build '2026.12.05.00.00_PantheonReread').files | Where-Object { $_.key -eq 'DeDrops' })[0]
    $env:PANTHEON_DE_DROPS = Join-Path $repoRoot 'tests\fixtures\de-drops-bad\droptables.html'
    $rrBad = Update-PantheonDeDrops -Settings $rrSet
    $rrEntry3 = @((Get-PantheonDataReport -Settings $rrSet -Build '2026.12.05.00.00_PantheonReread').files | Where-Object { $_.key -eq 'DeDrops' })[0]
    $env:PANTHEON_DE_DROPS = Join-Path $repoRoot 'tests\fixtures\de-drops\droptables.html'
    Test-Check 'N-D: an unchanged DE drop page read again changes nothing but the check time; no old copy is kept' {
        $rrSame.ok -and -not $rrSame.changed -and $rrEntry1.ok -and $rrEntry1.checkedAt -gt 0 -and $rrFiles1 -contains 'DeDrops.json' -and $rrFiles1 -notcontains 'DeDrops.prev.json' -and $rrFiles1 -notcontains 'DeDrops.json.part'
    }
    Test-Check 'N-D: a changed DE drop page replaces the copy and keeps the old one for comparison; the old copy is served as DeDropsPrev' {
        $prev = Get-Content (Join-Path $rrRaw 'DeDrops.prev.json') -Raw | ConvertFrom-Json; $cur = Get-Content (Join-Path $rrRaw 'DeDrops.json') -Raw | ConvertFrom-Json
        $rrNew.ok -and $rrNew.changed -and $rrNew.lastUpdate -eq '5 February, 2026' -and $rrNew.previousLastUpdate -eq '1 January, 2026' -and $prev.lastUpdate -eq '1 January, 2026' -and $cur.lastUpdate -eq '5 February, 2026' -and
        $rrEntry2.lastUpdate -eq '5 February, 2026' -and $rrEntry2.previousLastUpdate -eq '1 January, 2026' -and $rrEntry2.replacedAt -gt 0 -and
        (Get-PantheonExportFilePath -Settings $rrSet -Build '2026.12.05.00.00_PantheonReread' -Key 'DeDropsPrev') -like '*DeDrops.prev.json'
    }
    Test-Check 'N-D: a failed re-read keeps both copies and the report entry, noting the problem' {
        -not $rrBad.ok -and $rrBad.problem -match 'mission tables' -and $rrEntry3.ok -and $rrEntry3.lastUpdate -eq '5 February, 2026' -and $rrEntry3.lastProblem -match 'mission tables' -and
        (Get-Content (Join-Path $rrRaw 'DeDrops.json') -Raw | ConvertFrom-Json).lastUpdate -eq '5 February, 2026' -and (Test-Path (Join-Path $rrRaw 'DeDrops.prev.json'))
    }
    # R147: ExportNightwave is optional (missing from the index between seasons): a warning, never a failed update.
    $env:PANTHEON_EXPORT_WANT = 'ExportWarframes,ExportUpgrades,ExportNightwave'
    $nwMissing = Update-PantheonGameData -Settings ([pscustomobject]@{ DataRoot = (Join-Path $scratch 'nw-missing') }) -BuildLabel '2026.12.04.00.00/PantheonNoNightwave'
    $env:PANTHEON_EXPORT_WANT = 'ExportWarframes,ExportUpgrades'
    Test-Check 'R147: a Nightwave export missing from the index is a warning; the rest of the game data still updates' {
        $nwMissing.ok -and ($nwMissing.warnings -join ' ') -match 'ExportNightwave: not listed' -and @($nwMissing.problems).Count -eq 0 -and
        (Test-Path (Join-Path $scratch 'nw-missing\gamedata\current.json'))
    }
    # (s54) A game version kept to compare later ones with stays through any number of updates; without it only the
    # current and the previous version are kept. Three made-up versions in a row, in a data folder of their own.
    $keepSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'kept-version') }
    $keepRoot = Join-Path $scratch 'kept-version\gamedata'
    $keepNone = Set-PantheonKeptData -Settings $keepSet
    [void](Update-PantheonGameData -Settings $keepSet -BuildLabel '2026.12.08.00.00/PantheonBefore')
    $keepDone = Set-PantheonKeptData -Settings $keepSet
    [void](Update-PantheonGameData -Settings $keepSet -BuildLabel '2026.12.09.00.00/PantheonUpdate')
    [void](Update-PantheonGameData -Settings $keepSet -BuildLabel '2026.12.10.00.00/PantheonHotfix')
    $keepDirs = @(Get-ChildItem -LiteralPath $keepRoot -Directory -Name | Sort-Object)
    $keepRead = Get-PantheonKeptData -Settings $keepSet
    Test-Check 'a kept game version stays through two later updates, beside the current and the previous one; its files are served' {
        -not $keepNone.ok -and $keepNone.problem -match 'No game data' -and $keepDone.ok -and $keepDone.kept.build -eq '2026.12.08.00.00_PantheonBefore' -and
        ($keepDirs -join ',') -eq '2026.12.08.00.00_PantheonBefore,2026.12.09.00.00_PantheonUpdate,2026.12.10.00.00_PantheonHotfix' -and
        $keepRead.build -eq '2026.12.08.00.00_PantheonBefore' -and $keepRead.at -gt 0 -and
        (Get-PantheonExportFilePath -Settings $keepSet -Build '2026.12.08.00.00_PantheonBefore' -Key 'ExportWarframes') -like '*ExportWarframes.json'
    }
    [void](Set-PantheonKeptData -Settings $keepSet -Clear)
    [void](Update-PantheonGameData -Settings $keepSet -BuildLabel '2026.12.11.00.00/PantheonHotfixTwo')
    $keepDirs2 = @(Get-ChildItem -LiteralPath $keepRoot -Directory -Name | Sort-Object)
    Test-Check 'once it is no longer kept, the next update leaves only the current and the previous version' {
        $null -eq (Get-PantheonKeptData -Settings $keepSet) -and ($keepDirs2 -join ',') -eq '2026.12.10.00.00_PantheonHotfix,2026.12.11.00.00_PantheonHotfixTwo'
    }
    [IO.File]::WriteAllText((Join-Path $keepRoot 'kept.json'), '{"build":"..\\..\\elsewhere","at":1}', (New-Object System.Text.UTF8Encoding($false)))
    $keepOdd = Get-PantheonKeptData -Settings $keepSet
    [IO.File]::WriteAllText((Join-Path $keepRoot 'kept.json'), '{"build":"2026.01.01.00.00_NotThere","at":1}', (New-Object System.Text.UTF8Encoding($false)))
    Test-Check 'a kept-version file that names a path, or a version that is not there, counts as none kept' { $null -eq $keepOdd -and $null -eq (Get-PantheonKeptData -Settings $keepSet) }
    # Developer data tool: the Lua reader that turns wiki modules into JSON (skipped without Python).
    $python = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($python) {
        $luaTest = & py.exe -3 -I (Join-Path $repoRoot 'tools\data\test_wiki_reader.py') 2>&1
        Test-Check "wiki Lua reader ($luaTest)" { $LASTEXITCODE -eq 0 }
        # (s54) The tool that compares the wiki tables with an earlier copy (what the wiki changed), on made-up tables.
        $compareTest = & py.exe -3 -I (Join-Path $repoRoot 'tools\data\compare_wiki_tables.py') --self-test 2>&1 | Select-Object -Last 1
        Test-Check "wiki table comparison tool ($compareTest)" { $LASTEXITCODE -eq 0 }
    } else { Write-Output '-- skipped: wiki Lua reader test (Python not installed)' }

    # Screen reading (R133): the health-bar reader on drawn frames, then on crops of real plates (tests/fixtures/plates).
    Add-Type -AssemblyName System.Drawing
    Import-Module (Join-Path $repoRoot 'trainer\Pantheon.Trainer.psm1') -Force
    Import-PantheonVision
    $drawFrame = {
        # A plate like the game's on a 1080-high frame: grey round ends 130 px apart, a 5 px bar, the level "100" under it.
        param([int]$fillTo, [switch]$Diagonal, [switch]$NoLevel, [int]$GreenTo = 0)
        $b = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($b)
        $g.Clear([System.Drawing.Color]::FromArgb(40, 30, 26))
        $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit
        $grey = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(189, 184, 186))
        $gold = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(217, 163, 54))
        $track = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(74, 80, 82))
        if ($Diagonal) {
            $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(217, 163, 54), 5)
            $g.DrawLine($pen, 1200, 600, 1330, 640); $g.FillEllipse($grey, 1190, 596, 8, 8); $g.FillEllipse($grey, 1334, 640, 8, 8)
        } else {
            $g.FillEllipse($grey, 1232, 451, 8, 8); $g.FillEllipse($grey, 1370, 451, 8, 8)   # end caps
            $g.FillRectangle($track, 1240, 453, 130, 5)                                      # the empty track
            $g.FillRectangle($gold, 1240, 453, $fillTo - 1240, 5)                            # the bar, 5 px tall
            if ($GreenTo -gt $fillTo) { $g.FillRectangle((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(138, 233, 165))), $fillTo, 453, $GreenTo - $fillTo, 5) }
            if (-not $NoLevel) { $g.DrawString('100', (New-Object System.Drawing.Font('Arial', 18, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)), [System.Drawing.Brushes]::White, 1285, 458) }
        }
        $g.Dispose(); return $b
    }
    $read = { param($bmp) $r = [Pantheon.Vision]::ReadHealthBar($bmp); $bmp.Dispose(); $r }
    $rFull = & $read (& $drawFrame 1370); $rHalf = & $read (& $drawFrame 1305); $rDiag = & $read (& $drawFrame 0 -Diagonal)
    $rLow = & $read (& $drawFrame 1244); $rBare = & $read (& $drawFrame 1305 -NoLevel); $rGreen = & $read (& $drawFrame 1300 -GreenTo 1310)
    Test-Check 'health-bar reader finds a drawn plate''s bar and its end caps' { $rFull.Found -and $rFull.CapsSeen -and $rFull.Fill -gt 0.95 -and $rFull.Runs[0].Colour -eq 'armour' }
    Test-Check 'health-bar reader measures a half-empty bar' { $rHalf.Found -and $rHalf.Fill -gt 0.45 -and $rHalf.Fill -lt 0.55 }
    Test-Check 'health-bar reader reads a nearly empty bar (3%) from its known length' { $rLow.Found -and $rLow.Fill -gt 0.01 -and $rLow.Fill -lt 0.06 }
    Test-Check 'health-bar reader measures the green part (damage the DoTs will still do) apart from the fill' { $rGreen.Found -and [Math]::Abs($rGreen.Fill - 0.47) -lt 0.02 -and [Math]::Abs($rGreen.Damage - 0.077) -lt 0.01 }
    Test-Check 'health-bar reader ignores a bar with no level number under it, and a diagonal gold line' { -not $rBare.Found -and -not $rDiag.Found }
    # Real plates (crops of the owner's first recording; see tests/fixtures/plates/README.md).
    $plates = Join-Path $repoRoot 'tests\fixtures\plates'
    $fx = @{}
    foreach ($f in Get-ChildItem -LiteralPath $plates -Filter *.png) { $b = New-Object System.Drawing.Bitmap($f.FullName); $fx[$f.BaseName] = @{ Bar = [Pantheon.Vision]::ReadHealthBar($b, 1080, $true); Bmp = $b } }
    $near = { param($k, $fill, $dmg) $r = $fx[$k].Bar; $r.Found -and [Math]::Abs($r.Fill - $fill) -lt 0.02 -and [Math]::Abs($r.Damage - $dmg) -lt 0.02 }
    Test-Check 'real plates: low bars read (Heavy Gunner 15%, Lancer 3%)' { (& $near 'heavy-gunner-low' 0.146 0) -and (& $near 'lancer-3pc' 0.031 0) }
    Test-Check 'real plates: the green part is read (Crewman 19% + 28%, Lancer 41% + 7%)' { (& $near 'crewman-green' 0.192 0.277) -and (& $near 'lancer-statuses' 0.415 0.069) }
    Test-Check 'Eximus plates: the bar is read across the middle emblem, and the overguard stripe is measured' { (& $near 'eximus-overguard-full' 0.992 0) -and $fx['eximus-overguard-full'].Bar.Overguard -gt 0.9 -and (& $near 'eximus-overguard-low' 0.992 0) -and $fx['eximus-overguard-low'].Bar.Overguard -gt 0.05 -and $fx['eximus-overguard-low'].Bar.Overguard -lt 0.25 -and (@($fx['eximus-shield'].Bar.Runs | ForEach-Object { $_.Colour }) -join ',') -eq 'health,shield' -and $fx['heavy-gunner-low'].Bar.Overguard -lt 0 }
    Test-Check 'real plates: shields, numbers over a plate, and a pile of numbers with no plate' { (@($fx['corpus-tech-shield'].Bar.Runs | ForEach-Object { $_.Colour }) -contains 'shield') -and (& $near 'lancer-busy' 0.731 0.069) -and -not $fx['number-pile'].Bar.Found }
    $tpl = Get-PantheonGlyphTemplates -Root ''
    $pl = Read-PantheonPlate -Bitmap $fx['lancer-statuses'].Bmp -Bar $fx['lancer-statuses'].Bar -Templates $tpl -FrameHeight 1080
    Test-Check 'status icons on a real plate are matched (Puncture, Slash, Heat, Radiation, Viral)' { (@($pl.Statuses.Keys) -join ',') -eq 'Puncture,Slash,Heat,Radiation,Viral' }
    if (Initialize-PantheonOcr) {
        $plo = Read-PantheonPlate -Bitmap $fx['lancer-statuses'].Bmp -Bar $fx['lancer-statuses'].Bar -Templates $tpl -FrameHeight 1080 -Ocr
        Test-Check 'OCR reads the plate: Lancer (Grineer), level 100, Slash 2, Heat 4, Radiation 2, Viral 4' { $plo.Name -and $plo.Name.Name -eq 'Lancer' -and $plo.Name.Faction -eq 'Grineer' -and $plo.Level -eq 100 -and $plo.Statuses['Slash'] -eq 2 -and $plo.Statuses['Heat'] -eq 4 -and $plo.Statuses['Radiation'] -eq 2 -and $plo.Statuses['Viral'] -eq 4 -and $plo.Statuses['Puncture'] -eq 1 }
    } else { Write-Output '-- skipped: plate OCR check (Windows OCR not available)' }
    $ai = @{}; foreach ($k in 'heavy-gunner-low', 'lancer-3pc', 'corpus-tech-shield') { $ai[$k] = [Pantheon.Vision]::ReadArmourIcon($fx[$k].Bmp, $fx[$k].Bar, 1080) }
    Test-Check 'armour integrity icon: Heavy Gunner nearly stripped, Lancer about half, none on a Corpus plate' { $ai['heavy-gunner-low'].Found -and [Math]::Abs($ai['heavy-gunner-low'].Integrity - 0.19) -lt 0.06 -and [Math]::Abs($ai['lancer-3pc'].Integrity - 0.47) -lt 0.06 -and -not $ai['corpus-tech-shield'].Found }
    foreach ($v in $fx.Values) { $v.Bmp.Dispose() }
    # The large map (crops of the owner's relay screenshots, 2000x844; tests/fixtures/maps): found by its icons and the
    # player's arrow, which points where the character faces (up = away from the camera, clockwise).
    $mapDir = Join-Path $repoRoot 'tests\fixtures\maps'
    $facing = @{}
    foreach ($f in Get-ChildItem -LiteralPath $mapDir -Filter *.png) { $b = New-Object System.Drawing.Bitmap($f.FullName); $m = [Pantheon.Vision]::ReadLargeMap($b, 844, $true); $facing[$f.BaseName] = $(if ($m.Found) { $m.ArrowAngle } else { -1 }); $b.Dispose() }
    $near = { param($a, $b) $a -ge 0 -and [Math]::Abs((($a - $b + 540) % 360) - 180) -le 10 }
    Test-Check 'large map found and the player arrow read: up, left, down, right' { (& $near $facing['map-up'] 0) -and (& $near $facing['map-left'] 270) -and (& $near $facing['map-down'] 180) -and (& $near $facing['map-right'] 90) }
    # The arrow is always at the same spot on screen (owner): the crops pasted back where they came from, on a blank
    # 2000x844 frame, are found there in any direction.
    $atSpot = @{}
    foreach ($k in 'map-up', 'map-right') {
        $full = New-Object System.Drawing.Bitmap(2000, 844, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $crop = New-Object System.Drawing.Bitmap((Join-Path $mapDir ($k + '.png')))
        $g = [System.Drawing.Graphics]::FromImage($full); $g.Clear([System.Drawing.Color]::FromArgb(60, 50, 45)); $g.DrawImage($crop, (New-Object System.Drawing.Rectangle(1120, 330, $crop.Width, $crop.Height))); $g.Dispose(); $crop.Dispose()
        $m = [Pantheon.Vision]::ReadLargeMap($full); $atSpot[$k] = $(if ($m.Found -and $m.Area.Contains($m.ArrowX, $m.ArrowY)) { $m.ArrowAngle } else { -1 }); $full.Dispose()
    }
    Test-Check 'large map found at the arrow''s fixed spot (no icons needed): up and right' { (& $near $atSpot['map-up'] 0) -and (& $near $atSpot['map-right'] 90) }
    $noMap = & $drawFrame 1305; $nm = [Pantheon.Vision]::ReadLargeMap($noMap); $mini = [Pantheon.Vision]::ReadMinimapArrow($noMap); $noMap.Dispose()
    Test-Check 'no large map or minimap arrow on a frame without them' { -not $nm.Found -and -not $mini.Found }
    # (2026-12-13) A vault Joker's code row (drawn): three cyan frames round a pink, a blue and a white symbol on a dark
    # reel; found as one row holding all three, near (big) and far (small); one frame alone, or nothing, is no Joker.
    $jkDraw = { param([int]$pw, [int]$n)
        $jb = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($jb); $g.Clear([System.Drawing.Color]::FromArgb(18, 40, 62))
        $ph = [int]($pw * 1.25); $x0 = 960 - [int]($pw * 2.1); $y0 = 540 - [int]($ph / 2); $lw = [math]::Max(3, [int]($pw / 16))
        $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(130, 210, 215), $lw)
        $fills = @([System.Drawing.Color]::FromArgb(230, 120, 200), [System.Drawing.Color]::FromArgb(70, 120, 235), [System.Drawing.Color]::FromArgb(235, 235, 240))
        for ($i = 0; $i -lt $n; $i++) { $x = $x0 + [int]($i * $pw * 1.55)
            $g.DrawRectangle($pen, $x, $y0, $pw, $ph); $g.FillEllipse((New-Object System.Drawing.SolidBrush($fills[$i])), $x + [int]($pw * 0.25), $y0 + [int]($ph * 0.25), [int]($pw * 0.5), [int]($ph * 0.5)) }
        $g.Dispose(); $jb }
    $jkRes = foreach ($c in @(@(140, 3), @(60, 3), @(140, 1), @(140, 0))) { $jb = & $jkDraw $c[0] $c[1]; $js = 0.0; $jr = [Pantheon.Joker]::Find($jb, [ref]$js); $jb.Dispose(); @{ ok = ($js -ge [Pantheon.Joker]::MinScore -and $jr.Width -gt 0); r = $jr; pw = $c[0] } }
    $jkRow = { param($t) $t.ok -and $t.r.X -le 960 - 2.1 * $t.pw -and $t.r.Right -ge 960 + 2.6 * $t.pw -and $t.r.Y -le 540 - 0.62 * $t.pw -and $t.r.Bottom -ge 540 + 0.62 * $t.pw }
    Test-Check 'Joker (2026-12-13): the code row of three framed symbols is found whole, near and far; one frame or none is no Joker' { (& $jkRow $jkRes[0]) -and (& $jkRow $jkRes[1]) -and -not $jkRes[2].ok -and -not $jkRes[3].ok }
    # Damage numbers (drawn): found by colour and shape, read in one OCR call - a normal hit, a full-display number with
    # a thousands comma, a crit, a hit on shields.
    $nb = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($nb); $g.Clear([System.Drawing.Color]::FromArgb(30, 34, 36))
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $nf = New-Object System.Drawing.Font('Arial', 30, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $g.DrawString('430', $nf, [System.Drawing.Brushes]::White, 900, 500)
    $g.DrawString('1,437', $nf, [System.Drawing.Brushes]::White, 1300, 380)
    $g.DrawString('2.3K', $nf, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 225, 60))), 1500, 600)
    $g.DrawString('799', $nf, (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(40, 220, 245))), 1100, 700)
    $g.Dispose()
    $found = @([Pantheon.Vision]::FindDamageNumbers($nb, [System.Drawing.Rectangle]::Empty) | Sort-Object X0)
    Test-Check 'damage numbers found by colour: white, white, cyan, yellow' { (@($found | ForEach-Object { $_.Colour }) -join ',') -eq 'white,cyan,white,yellow' -and @($found | Where-Object { $_.Clear }).Count -eq 4 }
    if (Initialize-PantheonOcr) {
        Read-PantheonDamageNumbers -Bitmap $nb -Numbers $found
        Test-Check 'damage numbers read: 430, 799, 1,437 (full display), 2.3K (abbreviated)' { (@($found | ForEach-Object { $_.Value }) -join ',') -eq '430,799,1437,2300' }
        # A hit picture: the same numbers as snapshot fields, each with its colour and its text as written.
        $hitFields = @(Read-PantheonSnapshotHits -Bitmap $nb | Sort-Object X)
        Test-Check 'hit picture: every damage number becomes a field with its colour and its text' {
            $hitFields.Count -eq 4 -and @($hitFields | Where-Object { $_.Kind -ne 'Damage number' -or $_.Origin -ne 'reader' }).Count -eq 0 -and
            (@($hitFields | ForEach-Object { $_.Name -replace '^Damage number \(|\)$', '' }) -join ',') -eq 'white,cyan,white,yellow' -and
            (@($hitFields | ForEach-Object { $_.Says }) -join ' ') -eq '430 799 1,437 2.3K' -and (Get-PantheonHitScreen) -eq 'Simulacrum: hits'
        }
        # DPS audit: a look saves its picture and every number with why it was counted; the owner's answers (a box that
        # is not a number, a corrected value) change the audited DPS and the reading score.
        $aRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-audit-test-' + [guid]::NewGuid().ToString('N'))
        $aDir = Join-Path $aRoot 'rec1'; [void](New-Item -ItemType Directory -Path (Join-Path $aDir 'frames') -Force)
        try {
            $ast = @{ Dir = $aDir; Name = 'rec1'; Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object]); Weapon = $null; HeatSince = 0 }
            [void](Add-PantheonHitSamples -State $ast -Bitmap $nb -Bar $null -Now 1795300000000 -Name '' -Level 0 -Statuses $null -Scaled $null -Faction '')
            [System.IO.File]::WriteAllText((Join-Path $aDir 'numbers-info.json'), '{"fireRate": 10, "multishot": 1, "rateFrom": "ammo", "weapon": "Braton"}')
            $smp = @(Get-PantheonNumberSamples -Dir $aDir)
            $byV = @{}; foreach ($it in $smp[0].Items) { $byV[[int]$it.Value] = $it }
            $a0 = Get-PantheonAuditedDps -Dir $aDir
            Save-PantheonNumberReview -Root $aRoot -Items @(
                [pscustomobject]@{ Id = $byV[2300].Id; Area = 'Not a number'; Value = ''; Kind = 'Crit (yellow)'; Status = $false },
                [pscustomobject]@{ Id = $byV[430].Id; Area = 'One number'; Value = '431'; Kind = 'Normal (white)'; Status = $false },
                [pscustomobject]@{ Id = $byV[799].Id; Area = 'One number'; Value = '799'; Kind = 'Shields (cyan)'; Status = $false })
            $a1 = Get-PantheonAuditedDps -Dir $aDir
            Test-Check 'DPS audit: picture and boxes saved, answers correct the DPS (trainer 12,415 -> 8,890) and score the reading' {
                $smp.Count -eq 1 -and (Test-Path -LiteralPath $smp[0].Image) -and $smp[0].Items.Count -eq 4 -and @($smp[0].Items | Where-Object { $_.Counted }).Count -eq 4 -and
                $ast.Hits[0].sample -eq 'rec1/1795300000000' -and $a0.TrainerDps -eq 12415 -and $a0.AuditedDps -eq 12415 -and
                $a1.AuditedHits -eq 3 -and $a1.AuditedDps -eq 8890 -and $a1.OcrChecked -eq 2 -and $a1.OcrAgreed -eq 1 -and $a1.WrongAreas -eq 1 -and $a1.Answered -eq 3 }
            # Boxes the owner draws: a missed number added (a cyan crit on shields), a trainer's box redrawn, then the added
            # box removed again; the corrected DPS counts the added hit while it is there.
            $sid = $smp[0].Id
            Save-PantheonNumberReview -Root $aRoot -Items @(
                [pscustomobject]@{ Id = ($sid + '#u1'); Area = 'One number'; Value = '1,000'; Kind = 'Shields (cyan)'; Status = $true; Box = [pscustomobject]@{ x = 5; y = 6; w = 40; h = 20 }; Origin = 'owner' },
                [pscustomobject]@{ Id = $byV[799].Id; Area = 'One number'; Value = '799'; Kind = 'Shields (cyan)'; Status = $false; Box = [pscustomobject]@{ x = 1; y = 2; w = 30; h = 25 }; Origin = 'redrawn' })
            $smp2 = @(Get-PantheonNumberSamples -Dir $aDir -Only $sid)
            $added = @($smp2[0].Items | Where-Object { $_.Origin -eq 'owner' })
            $redrawn = @($smp2[0].Items | Where-Object { $_.Origin -eq 'redrawn' })
            $a2 = Get-PantheonAuditedDps -Dir $aDir
            Save-PantheonNumberReview -Root $aRoot -Remove @($sid + '#u1')
            $a3 = Get-PantheonAuditedDps -Dir $aDir
            Test-Check 'DPS audit boxes you draw: an added box (colour from its kind) counts as a hit the finder missed, a redrawn box replaces the trainer''s, removing it takes it out' {
                $smp2.Count -eq 1 -and $added.Count -eq 1 -and $added[0].Colour -eq 'cyan' -and $added[0].W -eq 40 -and $added[0].Why -eq 'added by you' -and
                $redrawn.Count -eq 1 -and $redrawn[0].W -eq 30 -and $a2.AuditedHits -eq 4 -and $a2.FinderMissed -eq 1 -and $a3.AuditedHits -eq 3 -and $a3.FinderMissed -eq 0 }
            # Several statuses on one hit, and a trainer's box the owner deleted (kept as Not damage, flagged deleted).
            Save-PantheonNumberReview -Root $aRoot -Items @(
                [pscustomobject]@{ Id = $byV[430].Id; Area = 'One number'; Value = '431'; Kind = 'Normal (white)'; Status = $true; Statuses = @('Slash', 'Viral') },
                [pscustomobject]@{ Id = $byV[799].Id; Area = 'Not damage'; Value = ''; Kind = ''; Status = $false; Deleted = $true })
            $smp3 = @(Get-PantheonNumberSamples -Dir $aDir -Only $sid)
            $r430 = @($smp3[0].Items | Where-Object { $_.Id -eq $byV[430].Id })[0].Review
            $r799 = @($smp3[0].Items | Where-Object { $_.Id -eq $byV[799].Id })[0].Review
            $a4 = Get-PantheonAuditedDps -Dir $aDir
            Test-Check 'DPS audit: a hit keeps several statuses; a deleted trainer box is saved as Not damage and flagged deleted' {
                @($r430.statuses).Count -eq 2 -and $r430.statuses[1] -eq 'Viral' -and $r430.status -eq $true -and
                $r799.area -eq 'Not damage' -and $r799.deleted -eq $true -and $a4.AuditedHits -eq 2 -and
                (Get-PantheonFieldChoices -Root $aRoot -Field 'numberStatuses') -contains 'Unknown status' }
        } finally { Remove-Item -LiteralPath $aRoot -Recurse -Force -ErrorAction SilentlyContinue }
        # Learning from answers: two recordings whose numbers the owner confirmed teach the digit shapes; each recording
        # is scored with what the other taught (all 8 right), and a number never answered (3,740) is read from them.
        $lRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-learn-test-' + [guid]::NewGuid().ToString('N'))
        try {
            $lb = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
            $g = [System.Drawing.Graphics]::FromImage($lb); $g.Clear([System.Drawing.Color]::FromArgb(30, 34, 36)); $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
            $lx = 700; foreach ($t in '430', '1,437', '2.3K', '799') { $g.DrawString($t, $nf, [System.Drawing.Brushes]::White, $lx, 500); $lx += 170 }; $g.Dispose()
            foreach ($rec in 'rec1', 'rec2') {
                $ld = Join-Path $lRoot $rec; [void](New-Item -ItemType Directory -Path (Join-Path $ld 'frames') -Force)
                $lst = @{ Dir = $ld; Name = $rec; Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object]); Weapon = $null; HeatSince = 0 }
                [void](Add-PantheonHitSamples -State $lst -Bitmap $lb -Bar $null -Now 1795300000000 -Name '' -Level 0 -Statuses $null -Scaled $null -Faction '')
                $ls = @(Get-PantheonNumberSamples -Dir $ld)[0]
                Save-PantheonNumberReview -Root $lRoot -Items @($ls.Items | ForEach-Object { [pscustomobject]@{ Id = $_.Id; Area = 'One number'; Value = $_.Text; Kind = 'Normal (white)'; Status = $false } })
            }
            $lb.Dispose()
            $learned = Update-PantheonNumberGlyphs -Root $lRoot
            $ns = Measure-PantheonNumberScore -Root $lRoot
            $nb2 = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
            $g = [System.Drawing.Graphics]::FromImage($nb2); $g.Clear([System.Drawing.Color]::FromArgb(30, 34, 36)); $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
            $g.DrawString('3,740', $nf, [System.Drawing.Brushes]::White, 900, 500); $g.Dispose()
            $n2 = @([Pantheon.Vision]::FindDamageNumbers($nb2, [System.Drawing.Rectangle]::Empty))[0]
            $r2 = Read-PantheonNumberByShapes -Bitmap $nb2 -Number $n2 -Templates (Get-PantheonNumberTemplates -Root $lRoot); $nb2.Dispose()
            Test-Check 'numbers learned from answers: 26 shapes, each recording read right by the other''s (8 of 8), a new 3,740 read from them' {
                $learned -eq 26 -and $ns.Recordings -eq 2 -and $ns.Numbers -eq 8 -and $ns.ShapesRight -eq 8 -and $ns.BothRight -eq 8 -and $ns.BoxesRight -eq 8 -and $r2 -and $r2.Value -eq 3740 -and $r2.Text -eq '3,740' -and
                (Select-PantheonNumberReading -Ocr -1 -Shapes $r2) -eq 'shapes' -and (Select-PantheonNumberReading -Ocr 3740 -Shapes $r2) -eq 'ocr' -and (Select-PantheonNumberReading -Ocr 12 -Shapes $null) -eq 'ocr' }
        } finally { Remove-Item -LiteralPath $lRoot -Recurse -Force -ErrorAction SilentlyContinue }
    } else { Write-Output '-- skipped: damage number OCR (Windows OCR not available)' }
    $nb.Dispose()
    Test-Check 'audit values typed as shown: 430, 1,437, 1.3K, 1,3K, 2.5M; blank and words refused' {
        (ConvertTo-PantheonNumberValue '430') -eq 430 -and (ConvertTo-PantheonNumberValue '1,437') -eq 1437 -and (ConvertTo-PantheonNumberValue '1.3K') -eq 1300 -and
        (ConvertTo-PantheonNumberValue '1,3K') -eq 1300 -and (ConvertTo-PantheonNumberValue '2.5M') -eq 2500000 -and (ConvertTo-PantheonNumberValue '') -eq -1 -and (ConvertTo-PantheonNumberValue 'abc') -eq -1 -and
        (Get-PantheonNumberKind -Colour 'red' -Bangs 2) -eq 'Crit (red) !!' -and (Get-PantheonNumberKind -Kind 'Crit (red) !!').tier -eq 'crit3+2' -and (Get-PantheonNumberKind -Kind 'Shields (cyan)').layer -eq 'shield' }
    $iRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-icon-score-' + [guid]::NewGuid().ToString('N'))
    try {
        $z = -join (0..255 | ForEach-Object { if (($_ % 16) -lt 8 -and [int][Math]::Floor($_ / 16) -lt 4) { '1' } else { '0' } })
        $z2 = '0000' + $z.Substring(4)
        Save-PantheonGlyphReview -Root $iRoot -Items @([pscustomobject]@{ Id = 'recA/1-0'; Label = 'Gas'; Bits = $z }, [pscustomobject]@{ Id = 'recB/1-0'; Label = 'Gas'; Bits = $z2 }, [pscustomobject]@{ Id = 'recB/2-0'; Label = 'Unsure'; Bits = $z })
        $is = Measure-PantheonIconScore -Root $iRoot
        Test-Check 'icon score: answers taught across recordings (a new icon 2 of 2 right with answers, 0 with the starting set); Unsure left out' {
            $is.Recordings -eq 2 -and $is.Icons -eq 2 -and $is.WithRight -eq 2 -and $is.BaseRight -eq 0 -and $is.Labels['Gas'].n -eq 2 }
    } finally { Remove-Item -LiteralPath $iRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # Master dataset (plan 15, P1): a recording is exported (icon crops with answers, a reserve of whole frames, logs)
    # before its frames can be deleted; an old recording expires (exported, then deleted) and a new one does not.
    $xRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-dataset-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $mk = {
            param($name, [int]$frames)
            $d = Join-Path $xRoot $name; [void](New-Item -ItemType Directory -Path (Join-Path $d 'frames') -Force); [void](New-Item -ItemType Directory -Path (Join-Path $d 'glyphs') -Force)
            $log = New-Object System.Text.StringBuilder
            for ($i = 0; $i -lt $frames; $i++) {
                $t = 1795300000000 + $i * 1000
                $fb = New-Object System.Drawing.Bitmap(320, 180); $g = [System.Drawing.Graphics]::FromImage($fb); $g.Clear([System.Drawing.Color]::FromArgb(($i * 20) % 255, 40, 200 - $i * 10)); $g.Dispose()
                $fb.Save((Join-Path $d ('frames\' + $t + '.png'))); $fb.Dispose()
                $kept = if ($i % 4 -eq 3) { 'areas' } else { 'whole' }
                [void]$log.AppendLine(('{{"t":{0},"bar":false,"frame":"frames\\{0}.png","value":"useful","kept":"{1}"}}' -f $t, $kept))
            }
            [System.IO.File]::WriteAllText((Join-Path $d 'log.jsonl'), $log.ToString())
            $gb = New-Object System.Drawing.Bitmap(16, 16); $gb.Save((Join-Path $d 'glyphs\1-0.png')); $gb.Dispose()
            [System.IO.File]::WriteAllText((Join-Path $d 'glyphs.jsonl'), ('{{"id":"{0}/1-0","t":1,"file":"glyphs\\1-0.png","guess":"Heat","distance":9,"bits":"{1}"}}' -f $name, ('01' * 128)) + "`n")
            [System.IO.File]::WriteAllText((Join-Path $d 'session.json'), '{"version":3}')
            $d
        }
        $old = & $mk '20261101-120000' 16
        $new = & $mk (Get-Date).ToString('yyyyMMdd-HHmmss') 3
        Save-PantheonGlyphReview -Root $xRoot -Id '20261101-120000/1-0' -Label 'Heat' -Bits ('01' * 128)
        $refused = $false; try { [void](Remove-PantheonRecordingFrames -Root $xRoot -Dir $old) } catch { $refused = $true }
        $st = @(Get-PantheonRecordingStates -Root $xRoot)
        $wholeN = @(Get-PantheonWholeFrames -Dir $old).Count
        $done = @(Invoke-PantheonExpiry -Root $xRoot)
        $man = [System.IO.File]::ReadAllText((Join-Path $xRoot 'dataset\manifest.json')) | ConvertFrom-Json
        $dsAns = Read-PantheonDatasetIconReviews -Root $xRoot
        Test-Check 'dataset: delete refused before export; an old recording expires (exported, frames deleted, list kept); 10 reserve frames from the 12 whole ones; answers kept' {
            $refused -and $st.Count -eq 2 -and ($st | Where-Object Name -eq '20261101-120000').Expired -and -not ($st | Where-Object Name -ne '20261101-120000').Expired -and $wholeN -eq 12 -and
            $done.Count -eq 1 -and -not (Test-Path -LiteralPath (Join-Path $old 'frames')) -and (Test-Path -LiteralPath (Join-Path $old 'deleted.json')) -and (Test-Path -LiteralPath (Join-Path $new 'frames')) -and
            $man.counts.reserve -eq 10 -and $man.counts.icons -eq 1 -and $man.counts.iconsAnswered -eq 1 -and $dsAns['20261101-120000/1-0'].label -eq 'Heat' -and
            @(Get-ChildItem (Join-Path $xRoot 'dataset\reserve\20261101-120000') -Filter *.png).Count -eq 10 }
    } finally { Remove-Item -LiteralPath $xRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # Benchmark and baseline (plan 15, P2; proven-score rule 2026-11-22): a kind answered right 75 times in three
    # recordings is proven to 95% and reaches baseline; a kind seen in one recording only does not; the field as a whole
    # is not at baseline while a kind is not. The queue skips sure guesses of kinds at baseline (1 spot check) and asks the rest.
    # The score history only grows when something changed.
    $bRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-bench-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $zb = -join (0..255 | ForEach-Object { if (($_ % 16) -lt 8 -and [int][Math]::Floor($_ / 16) -lt 4) { '1' } else { '0' } })
        $cb = -join (0..255 | ForEach-Object { if (($_ % 16) -ge 10 -and [int][Math]::Floor($_ / 16) -ge 10) { '1' } else { '0' } })
        $items = @()
        foreach ($rec in 'recA', 'recB', 'recC') { for ($i = 0; $i -lt 25; $i++) { $items += [pscustomobject]@{ Id = ('{0}/{1}-0' -f $rec, $i); Label = 'Gas'; Bits = $zb } } }
        for ($i = 0; $i -lt 16; $i++) { $items += [pscustomobject]@{ Id = ('recA/{0}-1' -f $i); Label = 'Cold'; Bits = $cb } }
        Save-PantheonGlyphReview -Root $bRoot -Items $items
        $run1 = Measure-PantheonReaders -Root $bRoot -Save
        $run2 = Measure-PantheonReaders -Root $bRoot -Save
        $gasF = $run1.Fields | Where-Object { $_.Kind -eq 'Gas' }; $coldF = $run1.Fields | Where-Object { $_.Kind -eq 'Cold' }; $allF = $run1.Fields | Where-Object { $_.Field -eq 'Status icons' -and -not $_.Kind }
        $caught = @(for ($i = 0; $i -lt 21; $i++) { [pscustomobject]@{ Id = "new/$i"; Guess = 'Gas'; Distance = 3; Reviewed = $false } }) + @([pscustomobject]@{ Id = 'new/x'; Guess = '?'; Distance = 90; Reviewed = $false }, [pscustomobject]@{ Id = 'new/c'; Guess = 'Cold'; Distance = 5; Reviewed = $false })
        $q = Get-PantheonReviewQueue -Glyphs $caught -Run $run1
        Test-Check 'benchmark: a kind proven to 95% in three recordings reaches baseline, one seen in one recording does not; queue asks only what helps; history grows only on change' {
            $gasF.Tested -eq 75 -and $gasF.Score -eq 1 -and $gasF.Low -ge 0.95 -and $gasF.Recordings -eq 3 -and $gasF.AtBaseline -and -not $coldF.AtBaseline -and $coldF.Why -like 'answered in one recording*' -and -not $allF.AtBaseline -and
            @($q.Ask | ForEach-Object { $_.Id }) -join ',' -eq 'new/c,new/x' -and @($q.Spot).Count -eq 1 -and $q.Skipped -eq 20 -and
            @(Get-PantheonScoreHistory -Root $bRoot).Count -eq 1 -and $run1.PSObject.Properties['Saved'] -and -not $run2.PSObject.Properties['Saved'] }
    } finally { Remove-Item -LiteralPath $bRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # How many answers prove a target (owner, 2026-11-22): the low end of the Wilson interval; all right, 35 prove 90%
    # and 73 prove 95%; half right can never reach 95% (the reader needs work, not answers).
    $b35 = Get-PantheonScoreBounds 35 35; $b34 = Get-PantheonScoreBounds 34 34
    $half = New-PantheonFieldResult -Field 'Status icons' -Kind 'Heat' -Pred @(1..40 | ForEach-Object { [pscustomobject]@{ Right = ($_ % 2 -eq 0); Confident = $true; Rec = ('r' + ($_ % 3)) } })
    $near = New-PantheonFieldResult -Field 'Status icons' -Kind 'Cold' -Pred @(1..20 | ForEach-Object { [pscustomobject]@{ Right = $true; Confident = $true; Rec = ('r' + ($_ % 3)) } })
    # 43 answers in one recording and 1 in another: the 43 were tested on one example, so no 'reader needs work' verdict.
    $lop = New-PantheonFieldResult -Field 'Status icons' -Kind 'Toxin' -Recordings 3 -Pred @(@(1..43 | ForEach-Object { [pscustomobject]@{ Right = $false; Confident = $false; Rec = 'rA' } }) + @([pscustomobject]@{ Right = $false; Confident = $false; Rec = 'rB' }))
    # OCR audit text pictures (owner 2026-11-22): a text.jsonl picture read as samples; answers (text, a drawn damage
    # number), a screen per picture, the text score by screen, and reverse review putting a disagreement first.
    $oRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-ocr-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $oRec = Join-Path $oRoot '20261122-100000'; [void](New-Item -ItemType Directory -Path $oRec -Force)
        $tl = @('{"id":"20261122-100000/x1","t":1,"file":"text/1.jpg","from":"frame","screen":"Helminth","items":[{"i":0,"x":10,"y":10,"w":80,"h":14,"text":"HELMINTH"},{"i":1,"x":10,"y":40,"w":90,"h":14,"text":"ARCHON SHARDS"}]}',
                '{"id":"20261122-100000/x2","t":2,"file":"text/2.jpg","from":"frame","screen":"Arsenal","items":[{"i":0,"x":5,"y":5,"w":60,"h":12,"text":"EQUIP"}]}')
        [System.IO.File]::WriteAllText((Join-Path $oRec 'text.jsonl'), ($tl -join "`n") + "`n")
        Save-PantheonTextReview -Root $oRoot -Items @(
            [pscustomobject]@{ Id = '20261122-100000/x1#0'; Area = 'Text'; Says = 'Helminth'; Kind = 'Menu or label' },
            [pscustomobject]@{ Id = '20261122-100000/x1#1'; Area = 'Text'; Says = 'ARCHON SHARD'; Kind = 'Menu or label' },
            [pscustomobject]@{ Id = '20261122-100000/x2#0'; Area = 'Text'; Says = 'EQUIP'; Kind = 'Menu or label' },
            [pscustomobject]@{ Id = '20261122-100000/x2#u1'; Area = 'Damage number'; Says = '1.3K'; Kind = 'Damage number'; Box = [pscustomobject]@{ x = 1; y = 2; w = 30; h = 12 }; Origin = 'owner' })
        Save-PantheonSampleScreen -Root $oRoot -Id '20261122-100000/x1' -Screen 'Helminth'
        $osm = @(Get-PantheonOcrSamples -Dir $oRec)
        $x2 = @($osm | Where-Object { $_.Id -like '*/x2' })[0]
        $ots = Measure-PantheonTextScore -Root $oRoot
        $badTextAnswer = $false; try { Save-PantheonTextReview -Root $oRoot -Items @([pscustomobject]@{ Id = 'x'; Area = 'Not a thing'; Says = ''; Kind = '' }) } catch { $badTextAnswer = $true }
        Test-Check 'OCR audit text pictures: lines as boxes, answers and a drawn damage number read back, a screen per picture, text score by screen (2 of 3), reverse review: a misread or a box you drew is least sure, a match sure' {
            $osm.Count -eq 2 -and $osm[0].Type -eq 'text' -and $osm[0].Items.Count -eq 2 -and $osm[0].Screen -eq 'Helminth' -and $osm[0].Context -eq 'Helminth' -and
            $x2.Items.Count -eq 2 -and @($x2.Items | Where-Object Origin -eq 'owner')[0].Review.value -eq 1300 -and $x2.Reviewed -and
            $ots.Boxes -eq 3 -and $ots.Right -eq 2 -and $ots.Missed -eq 1 -and @($ots.ByScreen | Where-Object Screen -eq 'Helminth')[0].Boxes -eq 2 -and
            (Test-PantheonTextSame 'Archon  Shards!' 'ARCHON SHARDS') -and -not (Test-PantheonTextSame 'ARCHON SHARD' 'ARCHON SHARDS') -and
            (Get-PantheonSampleDoubt -Sample $osm[0]) -eq 0 -and (Get-PantheonSampleDoubt -Sample $x2) -eq 0 -and (Get-PantheonSampleDoubt -Sample ([pscustomobject]@{ Type = 'text'; Items = @($x2.Items | Where-Object Origin -ne 'owner') })) -eq 1 -and $badTextAnswer -and (Get-PantheonFieldChoices -Root $oRoot -Field 'sampleScreen') -contains 'Helminth' }
    } finally { Remove-Item -LiteralPath $oRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # Suggestions follow the answers (owner 2026-11-22): an icon answer moves the guess of a near icon at once; a
    # screen label moves the guess of a picture closer to it; text answers suggest the same line again (also with
    # other digits), a learned word correction, and the screen of a picture from its words.
    $zb2 = -join (0..255 | ForEach-Object { if (($_ % 16) -lt 8 -and [int][Math]::Floor($_ / 16) -lt 4) { '1' } else { '0' } })
    $zn = ($zb2.Substring(0, 250) + '111111')
    $gA = [pscustomobject]@{ Id = 'r/1'; Bits = $zn; Guess = '?'; Distance = 90; Reviewed = $false; Chosen = $null }
    $gB = [pscustomobject]@{ Id = 'r/2'; Bits = $zn; Guess = 'Heat'; Distance = 3; Reviewed = $false; Chosen = $null }
    $chg = @(Update-PantheonGlyphGuesses -Root '' -Glyphs @($gA, $gB) -Bits $zb2 -Label 'Toxin')
    $sgA = [Convert]::ToBase64String([byte[]](@(10) * 16)); $sgB = [Convert]::ToBase64String([byte[]](@(200) * 16))
    $sOpen = [pscustomobject]@{ Id = 's/1'; Sig = [Convert]::ToBase64String([byte[]](@(12) * 16)); Guess = 'Arsenal'; Distance = 50; Reviewed = $false }
    $sChg = @(Update-PantheonScreenGuesses -Samples @($sOpen) -Sigs @($sgA, $sgB) -Labels @('Helminth', 'Loading'))
    $lRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-live-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $lRec = Join-Path $lRoot '20261122-110000'; [void](New-Item -ItemType Directory -Path $lRec -Force)
        $ll = @('{"id":"20261122-110000/x1","t":1,"file":"text/1.jpg","from":"frame","screen":"","items":[{"i":0,"x":1,"y":1,"w":9,"h":9,"text":"Frame Rate 123 fps"},{"i":1,"x":1,"y":20,"w":9,"h":9,"text":"ARCHON SHARD"},{"i":2,"x":1,"y":40,"w":9,"h":9,"text":"HELMINTH"}]}',
                '{"id":"20261122-110000/x2","t":2,"file":"text/2.jpg","from":"frame","screen":"","items":[{"i":0,"x":1,"y":1,"w":9,"h":9,"text":"HELMINTH SEGMENT"}]}')
        [System.IO.File]::WriteAllText((Join-Path $lRec 'text.jsonl'), ($ll -join "`n") + "`n")
        Save-PantheonTextReview -Root $lRoot -Items @(
            [pscustomobject]@{ Id = '20261122-110000/x1#0'; Area = 'Not text'; Says = ''; Kind = 'Other' },
            [pscustomobject]@{ Id = '20261122-110000/x1#1'; Area = 'Text'; Says = 'ARCHON SHARDS'; Kind = 'Menu or label' },
            [pscustomobject]@{ Id = '20261122-110000/x1#2'; Area = 'Text'; Says = 'HELMINTH'; Kind = 'Menu or label' },
            [pscustomobject]@{ Id = '20261122-110000/x2#0'; Area = 'Text'; Says = 'HELMINTH SEGMENT'; Kind = 'Name (item, mod, enemy)' })
        Save-PantheonSampleScreen -Root $lRoot -Id '20261122-110000/x1' -Screen 'Helminth'
        Save-PantheonSampleScreen -Root $lRoot -Id '20261122-110000/x2' -Screen 'Helminth'
        $lrn = Get-PantheonTextLearned -Root $lRoot
        $s1 = Get-PantheonTextSuggestion -Learned $lrn -Text 'Frame Rate 98 fps'
        $s2 = Get-PantheonTextSuggestion -Learned $lrn -Text 'AMBER ARCHON SHARD'
        $s3 = Get-PantheonTextSuggestion -Learned $lrn -Text 'ARCHON SHARD'
        $s4 = Get-PantheonTextSuggestion -Learned $lrn -Text 'Something new'
        $scr = Get-PantheonScreenFromText -Learned $lrn -Lines @('HELMINTH', 'ARCHON SHARDS', 'SEGMENT')
    } finally { Remove-Item -LiteralPath $lRoot -Recurse -Force -ErrorAction SilentlyContinue }
    Test-Check 'suggestions follow answers: a new icon answer re-guesses a nearer icon only; a screen label re-guesses a closer picture; text lines, word fixes and the screen of a picture come from earlier text answers' {
        $chg.Count -eq 1 -and $gA.Guess -eq 'Toxin' -and $gA.Distance -eq 6 -and $gA.Recorded -eq '?' -and $gB.Guess -eq 'Heat' -and
        $sChg.Count -eq 1 -and $sOpen.Guess -eq 'Helminth' -and $sOpen.Distance -lt 50 -and
        $s1.What -eq 'Noise (not text)' -and $s1.Says -eq '' -and $s2.What -eq 'UI text' -and $s3.Role -eq 'Label' -and $s2.Says -eq 'AMBER ARCHON SHARDS' -and $s3.Says -eq 'ARCHON SHARDS' -and $null -eq $s4 -and
        $scr.Screen -eq 'Helminth' }
    # One answer list for every box (owner 2026-11-22): stored answers read back as what the box is, a role for UI
    # text found by the number finder on a menu, value types worked out from what it says, repeats of the same screen
    # found by place and reading, and dropped pictures left out of the text score.
    $bRoot2 = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-box-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $bRec = Join-Path $bRoot2 '20261122-120000'; [void](New-Item -ItemType Directory -Path $bRec -Force)
        Save-PantheonNumberReview -Root $bRoot2 -Items @(
            [pscustomobject]@{ Id = '20261122-120000/5#0'; Area = 'Not damage'; Value = ''; Kind = ''; Status = $false; What = 'UI text'; Role = 'Stat value'; Says = '470.68' },
            [pscustomobject]@{ Id = '20261122-120000/5#1'; Area = 'One number'; Value = '1.3K'; Kind = 'Crit (yellow)'; Status = $false })
        $nrv = Get-PantheonNumberReviews -Root $bRoot2
        $a0 = ConvertTo-PantheonBoxAnswer -Review $nrv['20261122-120000/5#0'] -Type 'numbers'
        $a1 = ConvertTo-PantheonBoxAnswer -Review $nrv['20261122-120000/5#1'] -Type 'numbers'
        $aOld = ConvertTo-PantheonBoxAnswer -Review ([pscustomobject]@{ area = 'Text'; says = 'EQUIP'; kind = 'Menu or label' }) -Type 'text'
        $f0 = ConvertFrom-PantheonBoxAnswer -What 'UI text: several pieces' -Type 'text'; $f1 = ConvertFrom-PantheonBoxAnswer -What 'Damage number: same hit as before' -Type 'numbers'; $f2 = ConvertFrom-PantheonBoxAnswer -What 'Icon or graphic' -Type 'numbers'
        $tl3 = @('{"id":"20261122-120000/x1","t":1000,"file":"text/1.jpg","from":"frame","screen":"Arsenal","items":[{"i":0,"x":100,"y":50,"w":80,"h":14,"text":"ABILITY"},{"i":1,"x":300,"y":50,"w":40,"h":14,"text":"470"}]}',
                 '{"id":"20261122-120000/x2","t":2000,"file":"text/2.jpg","from":"frame","screen":"Arsenal","items":[{"i":0,"x":102,"y":51,"w":80,"h":14,"text":"ABILITY"},{"i":1,"x":300,"y":50,"w":40,"h":14,"text":"471"}]}')
        [System.IO.File]::WriteAllText((Join-Path $bRec 'text.jsonl'), ($tl3 -join "`n") + "`n")
        $ts3 = @(Get-PantheonTextSamples -Dir $bRec)
        $rep3 = @(Find-PantheonRepeatBoxes -Answered @([pscustomobject]@{ X = 100; Y = 50; W = 80; H = 14; Text = 'ABILITY'; Answer = 'A' }, [pscustomobject]@{ X = 300; Y = 50; W = 40; H = 14; Text = '470'; Answer = 'B' }) -Samples @($ts3[1]))
        Save-PantheonTextReview -Root $bRoot2 -Items @([pscustomobject]@{ Id = '20261122-120000/x1#0'; Area = 'Text'; Says = 'ABILITY'; Kind = ''; Role = 'Label'; What = 'UI text' })
        $sc1 = (Measure-PantheonTextScore -Root $bRoot2).Boxes
        Set-PantheonDroppedSample -Root $bRoot2 -Id '20261122-120000/x1' -Reason 'Duplicate'
        $sc2 = (Measure-PantheonTextScore -Root $bRoot2).Boxes; $dropped3 = @(Get-PantheonTextSamples -Dir $bRec | Where-Object Dropped).Count
        Set-PantheonDroppedSample -Root $bRoot2 -Id '20261122-120000/x1' -Restore
        $sc3 = (Measure-PantheonTextScore -Root $bRoot2).Boxes
        $badRole = $false; try { Save-PantheonTextReview -Root $bRoot2 -Items @([pscustomobject]@{ Id = 'z'; Area = 'Text'; Says = 'x'; Kind = ''; Role = 'Nonsense' }) } catch { $badRole = $true }
    } finally { Remove-Item -LiteralPath $bRoot2 -Recurse -Force -ErrorAction SilentlyContinue }
    Test-Check 'one answer list: UI text on a menu kept with its role and value type, damage numbers and older text answers read back, repeats found by place and reading, a dropped picture left out of the score' {
        $a0.What -eq 'UI text' -and $a0.Role -eq 'Stat value' -and $a0.Says -eq '470.68' -and $nrv['20261122-120000/5#0'].valueType -eq 'Decimal' -and
        $a1.What -eq 'Damage number' -and $a1.Says -eq '1.3K' -and $a1.Kind -eq 'Crit (yellow)' -and $aOld.What -eq 'UI text' -and $aOld.Role -eq 'Label' -and
        $f0.Area -eq 'Several pieces of text' -and $f1.Area -eq 'Same hit as before' -and $f1.Damage -and $f2.Area -eq 'Not damage' -and -not $f2.Damage -and
        (Get-PantheonValueType '1,437') -eq 'Integer' -and (Get-PantheonValueType '155%') -eq 'Percent' -and (Get-PantheonValueType '2.3M') -eq 'Abbreviated' -and (Get-PantheonValueType 'ARCHON SHARDS') -eq 'Words' -and (Get-PantheonValueType '15TH RANK') -eq 'Mixed' -and
        $rep3.Count -eq 1 -and $rep3[0].Answer -eq 'A' -and $sc1 -eq 1 -and $sc2 -eq 0 -and $dropped3 -eq 1 -and $sc3 -eq 1 -and $badRole }
    # OCR measurements (owner 2026-11-22): character error rate, snapping to known words, and the finder's precision,
    # recall, box overlap and a screen's layout from answered text pictures.
    $qRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-q-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $qv = New-Object 'System.Collections.Generic.HashSet[string]'; foreach ($w in 'excalibur', 'umbra', 'helminth', 'archon', 'shards') { [void]$qv.Add($w) }
        $qb = @{}; foreach ($w in $qv) { if (-not $qb.ContainsKey($w.Length)) { $qb[$w.Length] = New-Object System.Collections.Generic.List[string] }; $qb[$w.Length].Add($w) }
        $snapQ = Invoke-PantheonVocabSnap -Text 'EXCALIBLR UMBRA 30' -Vocab $qv -ByLength $qb
        foreach ($r in 'q1', 'q2') {
            $qRec = Join-Path $qRoot ('20261122-13000' + $(if ($r -eq 'q1') { '0' } else { '1' })); [void](New-Item -ItemType Directory -Path $qRec -Force)
            $lines = foreach ($t in 1..3) { '{"id":"' + (Split-Path $qRec -Leaf) + '/x' + $t + '","t":' + $t + ',"file":"text/' + $t + '.jpg","from":"frame","screen":"Arsenal","items":[{"i":0,"x":' + (100 + $t) + ',"y":50,"w":80,"h":14,"text":"EXCALIBLR"},{"i":1,"x":300,"y":90,"w":40,"h":14,"text":"FPS 120"}]}' }
            [System.IO.File]::WriteAllText((Join-Path $qRec 'text.jsonl'), ($lines -join "`n") + "`n")
            $rv = foreach ($t in 1..3) {
                [pscustomobject]@{ Id = ((Split-Path $qRec -Leaf) + '/x' + $t + '#0'); Area = 'Text'; Says = 'EXCALIBUR'; Kind = ''; Role = 'Item or mod name'; What = 'UI text' }
                [pscustomobject]@{ Id = ((Split-Path $qRec -Leaf) + '/x' + $t + '#1'); Area = 'Not text'; Says = ''; Kind = ''; What = 'Noise (not text)' }
            }
            Save-PantheonTextReview -Root $qRoot -Items @($rv)
            foreach ($t in 1..3) { Save-PantheonSampleScreen -Root $qRoot -Id ((Split-Path $qRec -Leaf) + '/x' + $t) -Screen 'Arsenal' }
        }
        $q = Measure-PantheonOcrQuality -Root $qRoot -NoPictures
        $qTxt = Format-PantheonOcrQuality $q
    } finally { Remove-Item -LiteralPath $qRoot -Recurse -Force -ErrorAction SilentlyContinue }
    $tf = @($q.Finder | Where-Object { $_.Group -like 'Text*' })[0]
    Test-Check 'OCR measurements: character errors (1 of 9), snapping fixes a misread name, finder precision 50% on text pictures, a steady layout field, report lines' {
        (Get-PantheonCharErrorRate 'EXCALIBLR' 'EXCALIBUR') -eq ([Math]::Round(1 / 9, 4)) -and (Get-PantheonCharErrorRate 'ok' 'OK') -eq 0 -and $snapQ -eq 'EXCALIBUR UMBRA 30' -and
        $tf.Answered -eq 12 -and $tf.Real -eq 6 -and $tf.Precision -eq 0.5 -and $q.Read -eq 6 -and $q.Exact -eq 0 -and @($q.ByRole)[0].Name -eq 'Item or mod name' -and
        @($q.Layout).Count -eq 1 -and @($q.Layout)[0].Seen -eq 6 -and @($q.Layout)[0].Spread -lt 2 -and @($qTxt | Where-Object { $_ -like 'READING*' }).Count -eq 1 }
    # The context watcher's three signals (owner 2026-11-22, step 1): pictures alike for two screens - the words on
    # screen decide; with no words, the EE.log interface does; visits are grouped by label and time.
    $sgX = [Convert]::ToBase64String([byte[]](@(100) * 16)); $sgY = [Convert]::ToBase64String([byte[]](@(102) * 16))
    $wSamples = @(
        [pscustomobject]@{ Id = 'a/s1'; Rec = 'a'; T = 1000; Sig = $sgX; Iface = 'ResourceConversion'; Label = 'Helminth'; Reviewed = $true },
        [pscustomobject]@{ Id = 'a/s2'; Rec = 'a'; T = 2000; Sig = $sgX; Iface = 'ResourceConversion'; Label = 'Helminth'; Reviewed = $true },
        [pscustomobject]@{ Id = 'a/s3'; Rec = 'a'; T = 90000; Sig = $sgY; Iface = 'LoadOutRedux'; Label = 'Arsenal'; Reviewed = $true },
        [pscustomobject]@{ Id = 'a/s4'; Rec = 'a'; T = 91000; Sig = $sgY; Iface = 'LoadOutRedux'; Label = 'Arsenal'; Reviewed = $true })
    $wWords = @{ 'a/s1' = @('helminth', 'metamorphosis'); 'a/s2' = @('helminth', 'archon'); 'a/s3' = @('equip', 'loadout'); 'a/s4' = @('equip', 'arsenal') }
    $wModel = New-PantheonScreenModel -Samples $wSamples -Words $wWords
    $byWords = Find-PantheonScreenCombined -Sample ([pscustomobject]@{ Sig = $sgY; Iface = '' }) -Words @('helminth', 'metamorphosis') -Model $wModel
    $byEe = Find-PantheonScreenCombined -Sample ([pscustomobject]@{ Sig = [Convert]::ToBase64String([byte[]](@(101) * 16)); Iface = 'LoadOutRedux' }) -Words @() -Model $wModel
    $visits = Get-PantheonScreenVisits -Samples $wSamples
    Test-Check 'context watcher, three signals: the words on screen outvote a look-alike picture, the EE.log interface decides between look-alikes, visits split by label and time' {
        $byWords.Kind -eq 'Helminth' -and $byWords.From -like '*words on screen*' -and $byEe.Kind -eq 'Arsenal' -and $byEe.From -like '*EE.log*' -and
        $visits['a/s1'] -eq $visits['a/s2'] -and $visits['a/s3'] -ne $visits['a/s2'] -and (ConvertTo-PantheonScreenWords @('HELMINTH 15TH', 'Archon Shards')) -contains 'archon' }
    # H1 Invigoration reader on the game's real layout (owner's screenshots, 2026-11-22): the selected frame named in
    # the panel ("INVIGORATION" / "FOR OCTAVIA") and as the box title, its two buffs under the title, OCR's "+1 ,OOO"
    # read as 1000 and "Heal Rate" as Health Regen; the portraits' frames are not named, so one offer per screenshot;
    # the gold set measures the offer each screenshot shows; a week's screenshots together give the week.
    $iNames = [string[]]@('Octavia', 'Octavia Prime', 'Citrine', 'Nezha', 'Nezha Prime')
    $iLine = { param($x, $y, $w, $h, $t) [pscustomobject]@{ X = $x; Y = $y; W = $w; H = $h; Text = $t } }
    $iShot = { param($name, $b1, $b2) @((& $iLine 96 45 698 44 'QHELMINTH/INFIJSE ABILITY'), (& $iLine 2256 235 132 17 'INVIGORATION'), (& $iLine 2255 260 141 17 ('FOR ' + $name.ToUpper())),
        (& $iLine 1512 502 333 18 ('INVIGORATION FOR ' + $name.ToUpper())), (& $iLine 1511 547 194 23 'O Lasts for 7 days.'), (& $iLine 1511 602 294 18 $b1), (& $iLine 1511 631 138 19 $b2),
        (& $iLine 1329 865 154 14 'INVIGORATIONS'), (& $iLine 650 405 98 17 'SEARCH...'), (& $iLine 2230 723 128 17 'INVIGORATE')) }
    $iOct = Read-PantheonInvigorationLines -Lines (& $iShot 'Octavia' '+200% Melee Critical Chance' '+1 ,OOO Armor') -Names $iNames
    $iCit = Read-PantheonInvigorationLines -Lines (& $iShot 'Citrine' '+250% Melee Damage' '+25 Heal Rate') -Names $iNames
    $iOne = Read-PantheonInvigorationLines -Lines @((& $iShot 'Nezha' '+100% Ability Duration' 'nothing') | Where-Object { $_.Text -ne 'nothing' }) -Names $iNames
    $gRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-gold-test-' + [guid]::NewGuid().ToString('N'))
    try {
        [void](New-Item -ItemType Directory -Path $gRoot -Force)
        $gp1 = Join-Path $gRoot '1795347950000.png'; $gb = New-Object System.Drawing.Bitmap(64, 32); $gb.Save($gp1); $gb.Dispose()
        $gp2 = Join-Path $gRoot '1795347960000.png'; $gb = New-Object System.Drawing.Bitmap(64, 33); $gb.Save($gp2); $gb.Dispose()
        $gName = Add-PantheonReaderGold -Root $gRoot -Reader 'invigoration' -Path $gp1; $gAgain = Add-PantheonReaderGold -Root $gRoot -Reader 'invigoration' -Path $gp1
        $gName2 = Add-PantheonReaderGold -Root $gRoot -Reader 'invigoration' -Path $gp2
        Set-PantheonInvigorationGold -Root $gRoot -File $gName -Offers @([pscustomobject]@{ Frame = 'Nezha'; Offence = ''; Utility = '' }, [pscustomobject]@{ Frame = 'Octavia'; Offence = 'Melee Critical Chance +200%'; Utility = 'Armor +1000' })
        Set-PantheonInvigorationGold -Root $gRoot -File $gName2 -Offers @([pscustomobject]@{ Frame = 'Citrine'; Offence = 'Melee Damage +250%'; Utility = 'Status Immunity' })
        $gm = Measure-PantheonInvigorationReader -Root $gRoot -Readings @{ $gName = $iOct; $gName2 = $iCit }
        $gw = @(Get-PantheonInvigorationWeek -Root $gRoot -Readings @{})
        $badBuff = $false; try { Set-PantheonInvigorationGold -Root $gRoot -File $gName -Offers @([pscustomobject]@{ Frame = 'Octavia'; Offence = 'Armor +1000'; Utility = '' }) } catch { $badBuff = $true }
    } finally { Remove-Item -LiteralPath $gRoot -Recurse -Force -ErrorAction SilentlyContinue }
    Test-Check 'H1 Invigoration reader (real layout): the selected frame and its two buffs ("+1 ,OOO Armor", "+25 Heal Rate"), one offer per screenshot, a missing buff flagged; the gold set measures the shown offer (5 of 6); a week from its screenshots' {
        $iOct.Found -and $iOct.Offers.Count -eq 1 -and $iOct.Selected.Frame -eq 'Octavia' -and $iOct.Selected.Offence -eq 'Melee Critical Chance +200%' -and $iOct.Selected.Utility -eq 'Armor +1000' -and $iOct.Confidence -eq 1 -and
        $iCit.Selected.Frame -eq 'Citrine' -and $iCit.Selected.Utility -eq 'Health Regen +25/s' -and
        $iOne.Selected.Frame -eq 'Nezha' -and -not $iOne.Selected.Utility -and $iOne.Selected.Why -like '*no utility buff*' -and $iOne.Confidence -eq 0 -and
        (Find-PantheonInvigorationBuff '+1000 Health').Name -eq 'Health +1000' -and (Find-PantheonInvigorationBuff '+2/s Energy Regen').Name -eq 'Energy Regen +2/s' -and (Find-PantheonInvigorationBuff '+200% Energy Max').Name -eq 'Energy Max +200%' -and
        (Find-PantheonInvigorationBuff '+250% Primary Damage').Name -eq 'Primary Damage +250%' -and (Find-PantheonInvigorationBuff '+300% Ability Strength').Confidence -eq 0.5 -and $null -eq (Find-PantheonInvigorationBuff 'SELECT AN ABILITY') -and
        $gName -and -not $gAgain -and $gm.Shots -eq 2 -and $gm.Fields -eq 6 -and $gm.Right -eq 5 -and $gm.AllRight -eq 1 -and $badBuff -and
        $gw.Count -eq 1 -and @($gw[0].Offers).Count -eq 2 -and (@($gw[0].Offers | ForEach-Object { $_.Frame }) -join ',') -eq 'Citrine,Octavia' }
    Test-Check 'proven score: 43 answers taught by a single example from another recording are not judged (the reader does not need work)' { -not $lop.CannotReach -and $lop.Taught -eq 1 -and $lop.Why -like '*only 1 of 44 answers were tested on 5+ examples*' }
    Test-Check 'proven score: 35 of 35 prove 90% (34 do not), 73 answers prove 95% from none; half right cannot reach 95%; 20 of 20 right needs about 53 more' {
        $b35.Low -ge 0.90 -and $b34.Low -lt 0.90 -and (Get-PantheonAnswersNeeded 0 0 0.95) -eq 73 -and (Get-PantheonAnswersNeeded 73 73 0.95) -eq 0 -and
        $half.CannotReach -and -not $half.AtBaseline -and $half.Why -like 'cannot reach 95%*' -and
        -not $near.CannotReach -and $near.Needed -eq 53 -and $near.Why -like 'needs about 53 more answers*' }
    # Context watcher (plan 15, P3): EE.log hints from the interface that took input and the mission state; a sample of
    # each new screen (not of the same screen again within 30 s); labelled screens from one recording read those of
    # another by the nearest example; the benchmark lists the watcher with its kinds.
    $wRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-watcher-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $ee = Join-Path $wRoot 'EE.log'; [void](New-Item -ItemType Directory -Path $wRoot -Force)
        [System.IO.File]::WriteAllText($ee, "1.0 Sys [Info]: old line`n")
        $tail = New-PantheonEeTail -Path $ee
        [System.IO.File]::AppendAllText($ee, "2.0 Net [Info]: GameRulesImpl - changing state from SS_STARTING to SS_STARTED`n")
        Read-PantheonEeTail -Tail $tail -Now 1; $h1 = Get-PantheonEeHint -Tail $tail
        [System.IO.File]::AppendAllText($ee, "3.0 Input [Info]: Subscribing for /Lotus/Interface/EndOfMatch.swf with input filter /Lotus/Interface/EndOfMatchInputFilter`n")
        Read-PantheonEeTail -Tail $tail -Now 2; $h2 = Get-PantheonEeHint -Tail $tail
        [System.IO.File]::AppendAllText($ee, "4.0 Input [Info]: Subscribing for /Lotus/Interface/ChatRedux.swf with input filter x`n")
        Read-PantheonEeTail -Tail $tail -Now 3; $h3 = Get-PantheonEeHint -Tail $tail
        $mkScreen = { param([int]$kind, [int]$seed) $b = New-Object System.Drawing.Bitmap(1280, 540); $g = [System.Drawing.Graphics]::FromImage($b)
            if ($kind -eq 0) { $g.Clear([System.Drawing.Color]::FromArgb(20 + $seed, 20, 30)); $g.FillRectangle([System.Drawing.Brushes]::White, 100, 100, 300, 300) }
            else { $g.Clear([System.Drawing.Color]::FromArgb(200, 180 + $seed, 120)); $g.FillRectangle([System.Drawing.Brushes]::Black, 800, 50, 400, 450) }
            $g.Dispose(); $b }
        $ids = @{}
        foreach ($rec in '20261120-100000', '20261120-110000') {
            $d = Join-Path $wRoot $rec; [void](New-Item -ItemType Directory -Path $d -Force)
            $wst = @{ Root = $wRoot; Dir = $d; Name = $rec; Ee = (New-PantheonEeTail -Path $ee); ScreenExamples = $null; LastScreenSig = $null; LastScreenSample = 0L; ScreenSamples = 0; WatcherMs = (New-Object System.Collections.Generic.List[double]) }
            $t0 = 1795300000000
            foreach ($st in @(@(0, 0, 0), @(0, 1, 1000), @(1, 0, 2000), @(1, 2, 3000), @(0, 3, 4000))) { $b = & $mkScreen $st[0] $st[1]; [void](Step-PantheonWatcher -State $wst -Bitmap $b -Now ($t0 + $st[2])); $b.Dispose() }
            $ids[$rec] = @(Get-PantheonScreenSamples -Root $wRoot | Where-Object { $_.Rec -eq $rec })
        }
        $perRec = $ids['20261120-100000'].Count
        $items = @(foreach ($rec in $ids.Keys) { foreach ($x in $ids[$rec]) { [pscustomobject]@{ Id = $x.Id; Label = $(if ([Convert]::FromBase64String($x.Sig)[200] -gt 120) { 'Mission results' } else { 'Arsenal' }) } } })
        Save-PantheonScreenReview -Root $wRoot -Items $items
        $pred = Get-PantheonScreenPredictions -Root $wRoot
        $wrun = Measure-PantheonReaders -Root $wRoot
        $wf = @($wrun.Fields | Where-Object { $_.Field -like 'Context watcher*' -and -not $_.Kind })[0]
        Test-Check 'context watcher: EE.log hints (mission running, mission results, chat in a mission still a mission); a sample per new screen; screens read from another recording''s labels; benchmark field' {
            $h1 -eq 'In a mission' -and $h2 -eq 'Mission results' -and $h3 -eq 'In a mission' -and $perRec -eq 3 -and $pred.Count -eq 6 -and @($pred | Where-Object { $_.Got -eq $_.Want -and $_.Confident }).Count -eq 6 -and
            $wf.Tested -eq 6 -and $wf.Score -eq 1 -and -not $wf.AtBaseline }
    } finally { Remove-Item -LiteralPath $wRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # In a mission only (owner): the watcher's sure answer or EE.log's hint decides; otherwise an enemy bar; a sample's
    # screen is the latest screen picture at or before it (60 s at most).
    $tl = @([pscustomobject]@{ T = 1000; Kind = 'Arsenal' }, [pscustomobject]@{ T = 5000; Kind = 'In a mission' })
    Test-Check 'damage numbers only in a mission: the watcher decides when sure, else an enemy bar; a sample takes the screen before it' {
        (Test-PantheonInMission -Screen ([pscustomobject]@{ Kind = 'Arsenal'; Confident = $true; From = 'example' }) -Bar ([pscustomobject]@{ Found = $true }) -Bitmap $null) -eq $false -and
        (Test-PantheonInMission -Screen ([pscustomobject]@{ Kind = 'In a mission'; Confident = $false; From = 'hint' }) -Bar $null -Bitmap $null) -eq $true -and
        (Test-PantheonInMission -Screen ([pscustomobject]@{ Kind = 'In a mission: Corpus hacking screen'; Confident = $true; From = 'example' }) -Bar ([pscustomobject]@{ Found = $true }) -Bitmap $null) -eq $false -and
        (Test-PantheonInMission -Screen ([pscustomobject]@{ Kind = 'In a mission: Combat'; Confident = $true; From = 'example' }) -Bar $null -Bitmap $null) -eq $true -and (Test-PantheonCombatScreen 'In a mission: Combat: Boss') -and
        (Test-PantheonInMission -Screen ([pscustomobject]@{ Kind = 'Arsenal'; Confident = $false; From = 'example' }) -Bar ([pscustomobject]@{ Found = $true }) -Bitmap $null) -eq $true -and
        (Get-PantheonContextAt -Timeline $tl -T 3000) -eq 'Arsenal' -and (Get-PantheonContextAt -Timeline $tl -T 9000) -eq 'In a mission' -and (Get-PantheonContextAt -Timeline $tl -T 99000) -eq '' -and (Get-PantheonContextAt -Timeline $tl -T 500) -eq '' }
    # Smart recording (owner): a 2 s buffer saved when a burst key is pressed, the next 5 s at a higher rate, near-
    # duplicates skipped, back to buffering after; bursts limited to 20 s a minute.
    $smDir = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-smart-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $smDir)
    try {
        $mkF = { param([int]$k) $b = New-Object System.Drawing.Bitmap(640, 270, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb); $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::FromArgb(20, 20, 30)); $g.FillRectangle([System.Drawing.Brushes]::White, ($k * 37) % 600, 20, 60, 200); $g.Dispose(); $b }
        $sc = New-Object Pantheon.SmartCapture; $sc.FramesDir = $smDir; $t = 1000000L
        for ($i = 0; $i -lt 12; $i++) { $sc.Feed($t, (& $mkF $i), $null); $t += 250 }
        $sc.Feed($t, (& $mkF 50), 'E'); $t += 167
        for ($i = 0; $i -lt 30; $i++) { $k = if ($i % 3 -eq 0) { 60 + $i } else { 60 + $i - 1 }; $sc.Feed($t, (& $mkF $k), $null); $t += 167 }
        $sc.Feed($t + 100, (& $mkF 99), $null)
        [void][Pantheon.Vision]::WaitForSaves(10000)
        $smFiles = @(Get-ChildItem $smDir -Filter *.png).Count; $smEv = @($sc.DrainEvents())
        $sc2 = New-Object Pantheon.SmartCapture; $sc2.FramesDir = $smDir; $t = 5000000L
        for ($i = 0; $i -lt 360; $i++) { $sc2.Feed($t, (& $mkF $i), $(if ($i % 30 -eq 0) { 'Q' } else { $null })); $t += 167 }
        Test-Check 'smart recording: a burst saves the last 2 s and the next 5 s, skips near-duplicates, then buffers again; bursts capped at 20 s a minute' {
            $sc.Bursts -eq 1 -and $smEv[0] -like 'burst|*|E|9' -and $sc.BurstDuplicates -ge 8 -and $smFiles -eq $sc.BurstSaved -and $smFiles -ge 25 -and $sc.Status -eq 'recording' -and $sc2.Bursts -eq 4 -and $sc2.BurstOverBudget -ge 4 }
        $sc.Stop(); $sc2.Stop()
    } finally { Remove-Item -LiteralPath $smDir -Recurse -Force -ErrorAction SilentlyContinue }
    # The moving review threshold (owner): confidence = how often matches that close were right; kept for review when
    # at or below the kind's skill (at most 95%); kinds not measured yet are always reviewed.
    $cal = Get-PantheonCalibration -Pred @(@(1..20 | ForEach-Object { [pscustomobject]@{ Distance = 2; Right = $true } }) + @(1..10 | ForEach-Object { [pscustomobject]@{ Distance = 30; Right = ($_ -le 6) } })) -Step 4 -Max 64
    $runT = [pscustomobject]@{ Fields = @([pscustomobject]@{ Field = 'Context watcher (which screen)'; Kind = 'Arsenal'; Tested = 20; Score = 0.70; Why = '' }, [pscustomobject]@{ Field = 'Context watcher (which screen)'; Kind = 'Codex'; Tested = 3; Score = 1; Why = 'needs 7 more answers (3 of 10)' }) }
    $thA = Get-PantheonKindThreshold -Run $runT -Field 'Context watcher (which screen)' -Kind 'Arsenal'
    Test-Check 'moving review threshold: Arsenal at 70% keeps a 60% match for review, accepts a 100% one; a kind not measured yet is always reviewed' {
        (Get-PantheonConfidence -Calibration $cal -Distance 2) -eq 1 -and (Get-PantheonConfidence -Calibration $cal -Distance 30) -eq 0.6 -and $thA -eq 0.7 -and
        (Test-PantheonNeedsReview -Confidence 0.6 -Threshold $thA) -and -not (Test-PantheonNeedsReview -Confidence 0.71 -Threshold $thA) -and
        (Get-PantheonKindThreshold -Run $runT -Field 'Context watcher (which screen)' -Kind 'Codex') -eq -1 -and (Test-PantheonNeedsReview -Confidence 1 -Threshold -1) }
    # Owner's own categories in any field, and like choices folded under their main one.
    $cRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-cat-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $cRoot)
    try {
        $addK = Add-PantheonCustomCategory -Root $cRoot -Field 'numberKinds' -Name 'Crit (red) !!!!'
        $again = Add-PantheonCustomCategory -Root $cRoot -Field 'numberKinds' -Name 'Crit (red) !!!!'
        [void](Add-PantheonCustomCategory -Root $cRoot -Field 'icons' -Name 'Void')
        [void](Add-PantheonCustomCategory -Root $cRoot -Field 'screens' -Name 'Codex: Enemies')
        Save-PantheonNumberReview -Root $cRoot -Items @([pscustomobject]@{ Id = 'r/1#0'; Area = 'One number'; Value = '1K'; Kind = 'Crit (red) !!!!'; Status = $false })
        $kg = Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $cRoot -Field 'numberKinds')
        $sg = Get-PantheonChoiceGroups (Get-PantheonFieldChoices -Root $cRoot -Field 'screens')
        $red = @($kg | Where-Object { $_.Head -eq 'Crit (red)' })[0]; $codex = @($sg | Where-Object { $_.Head -eq 'Codex' })[0]
        Test-Check 'own categories in any field (kept, refused twice, accepted when saving); like choices fold under their main one, which stays a choice' {
            $addK -and -not $again -and (Get-PantheonFieldChoices -Root $cRoot -Field 'icons') -contains 'Void' -and (Get-PantheonNumberReviews -Root $cRoot)['r/1#0'].kind -eq 'Crit (red) !!!!' -and
            $red.Items[0] -eq 'Crit (red)' -and @($red.Items).Count -eq 5 -and @($codex.Items) -contains 'Codex: Enemies' -and $codex.Items[0] -eq 'Codex' -and (Get-PantheonNumberKind -Kind 'My kind').layer -eq 'health' }
    } finally { Remove-Item -LiteralPath $cRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # Managing categories (owner): a rename relabels every answer; merging into an existing one moves them; your own
    # category leaves the list once renamed; deleting is only for your own unused ones.
    $mRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-manage-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $mRoot)
    try {
        [void](Add-PantheonCustomCategory -Root $mRoot -Field 'screens' -Name 'In a mission: Grineer hack')
        [void](Add-PantheonCustomCategory -Root $mRoot -Field 'screens' -Name 'Codex: Enemys')
        Save-PantheonScreenReview -Root $mRoot -Items @([pscustomobject]@{ Id = 'r/s1'; Label = 'In a mission: Grineer hack' }, [pscustomobject]@{ Id = 'r/s2'; Label = 'In a mission: Grineer hack' }, [pscustomobject]@{ Id = 'r/s3'; Label = 'Plexus' })
        $n1 = Rename-PantheonCategory -Root $mRoot -Field 'screens' -From 'In a mission: Grineer hack' -To 'In a mission: Grineer hacking screen'
        $n2 = Rename-PantheonCategory -Root $mRoot -Field 'screens' -From 'Plexus' -To 'Arsenal'
        $delUsed = $false; try { Remove-PantheonCategory -Root $mRoot -Field 'screens' -Name 'In a mission: Grineer hacking screen' } catch { $delUsed = $true }
        Remove-PantheonCategory -Root $mRoot -Field 'screens' -Name 'Codex: Enemys'
        $mr = Get-PantheonScreenReviews -Root $mRoot; $own = @(Get-PantheonOwnCategories $mRoot 'screens')
        Test-Check 'categories: rename relabels every answer, merge moves them, own names follow, delete only own and unused' {
            $n1 -eq 2 -and $n2 -eq 1 -and $mr['r/s1'].label -eq 'In a mission: Grineer hacking screen' -and $mr['r/s3'].label -eq 'Arsenal' -and $delUsed -and
            $own -contains 'In a mission: Grineer hacking screen' -and $own -notcontains 'In a mission: Grineer hack' -and $own -notcontains 'Codex: Enemys' -and (Get-PantheonFieldChoices -Root $mRoot -Field 'screens') -contains 'Plexus' }
    } finally { Remove-Item -LiteralPath $mRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # Scenario recordings (owner): icons already guessed as the weapon's status are labelled; a damage number matching a
    # predicted hit by value and colour is labelled (1.4K matches 1,437; a crit tier is hit x (1 + k x (multiplier - 1)));
    # one that does not match is left; the plate's name and level reads are scored.
    $scRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-scen-' + [guid]::NewGuid().ToString('N'))
    try {
        $scDir = Join-Path $scRoot '20261120-120000'; [void](New-Item -ItemType Directory -Path $scDir -Force)
        [System.IO.File]::WriteAllText((Join-Path $scDir 'session.json'), '{"version":3,"scenario":{"enemy":"Lancer","level":100,"status":"Heat","hit":430,"critMultiplier":2}}')
        [System.IO.File]::WriteAllText((Join-Path $scDir 'log.jsonl'), ('{"t":1,"bar":true,"name":"Lancer","level":100}' + "`n" + '{"t":2,"bar":true,"name":"Lancer","level":10}' + "`n"))
        $gl = @('Heat', 'Heat', 'Cold') | ForEach-Object -Begin { $i = 0 } -Process { '{{"id":"20261120-120000/1-{0}","t":1,"file":"glyphs/1-{0}.png","guess":"{1}","distance":3,"bits":"{2}"}}' -f $i, $_, ('01' * 128); $i++ }
        [System.IO.File]::WriteAllText((Join-Path $scDir 'glyphs.jsonl'), (($gl -join "`n") + "`n"))
        $hits = Get-PantheonScenarioHits -Hit 430 -CritMultiplier 2
        $matchK = Test-PantheonScenarioHit -Value 1400 -Text '1.4K' -Expected 1437
        $scNums = 0
        if (Initialize-PantheonOcr) {
            $sst = @{ Dir = $scDir; Name = '20261120-120000'; Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object]); Weapon = $null; HeatSince = 0 }
            $sb = New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb); $g = [System.Drawing.Graphics]::FromImage($sb); $g.Clear([System.Drawing.Color]::FromArgb(30, 34, 36))
            $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
            $nf3 = New-Object System.Drawing.Font('Arial', 30, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
            $g.DrawString('430', $nf3, [System.Drawing.Brushes]::White, 800, 500); $g.DrawString('1,437', $nf3, [System.Drawing.Brushes]::White, 1000, 450); $g.Dispose()
            [void](Add-PantheonHitSamples -State $sst -Bitmap $sb -Bar $null -Now 1795300000000 -Name '' -Level 0 -Statuses $null -Scaled $null -Faction ''); $sb.Dispose()
            $scNums = 1
        }
        $sr = Invoke-PantheonScenario -Root $scRoot -Dir $scDir
        $nr = Get-PantheonNumberReviews -Root $scRoot
        Test-Check 'scenario recording: icons guessed as its status labelled (not others), matching damage numbers labelled by value and colour, plate reads scored' {
            $sr.iconsLabelled -eq 2 -and (Get-PantheonGlyphReviews -Root $scRoot)['20261120-120000/1-0'].source -eq 'scenario' -and -not (Get-PantheonGlyphReviews -Root $scRoot).ContainsKey('20261120-120000/1-2') -and
            @($hits).Count -eq 4 -and $hits[3].Value -eq 1720 -and $matchK -and $sr.plateReads -eq 2 -and $sr.nameRight -eq 2 -and $sr.levelRight -eq 1 -and
            ($scNums -eq 0 -or ($sr.numbersLabelled -eq 1 -and @($nr.Values)[0].value -eq 430 -and @($nr.Values)[0].source -eq 'scenario')) }
    } finally { Remove-Item -LiteralPath $scRoot -Recurse -Force -ErrorAction SilentlyContinue }
    # The hit model and the estimate: a Braton hit on a level 100 Lancer with Viral 3 and Corrosive 2 is worth 2.02x its
    # base (Grineer weakness 1.17 x armour 0.69 x Viral 2.5); shields with Magnetic 1: 2x; DPS = average hit x rate.
    $brat = Find-PantheonWeapon 'BRATON'
    $lan = Get-PantheonEnemyScaled -Record (Import-PantheonEnemies).Map['Lancer'] -Level 100
    $hf = Get-PantheonHitFactor -Weapon $brat -Faction 'Grineer' -Scaled $lan -Layer 'health' -Statuses @{ Viral = 3; Corrosive = 2 }
    $sf = Get-PantheonHitFactor -Weapon $brat -Faction 'Corpus' -Scaled $null -Layer 'shield' -Statuses @{ Magnetic = 1 }
    $est = @{ Weapon = $brat; Rates = (New-Object System.Collections.Generic.List[double]) }
    foreach ($r0 in 10, 12, 11) { $est.Rates.Add($r0) }
    $hitsE = @(foreach ($v0 in 1000, 1200, 800, 2000) { [pscustomobject]@{ v = $v0; tier = $(if ($v0 -eq 2000) { 'crit1' } else { 'normal' }); status = $false; layer = 'health'; base = $v0 / 2 } })
    $e = Get-PantheonDpsEstimate -State $est -Hits $hitsE
    Test-Check 'hit model (weakness, armour with strips, Viral, Magnetic) and the DPS estimate (average hit x measured rate)' { $brat.Name -eq 'Braton' -and $brat.FireRate -eq 8.75 -and [Math]::Abs($hf.Factor - 2.018) -lt 0.01 -and $sf.Factor -eq 2 -and $e.avgHit -eq 1250 -and $e.fireRate -eq 11 -and $e.rateFrom -eq 'ammo' -and $e.dps -eq 13750 -and $e.baseDps -eq 6875 -and $e.kinds.crit1.n -eq 1 }
    # Enemy names and scaling: OCR slips still find the enemy; health matches the engine's scaleEnemy.
    Test-Check 'enemy names are found from OCR slips, and fragments are refused' { (Find-PantheonEnemy 'HeavV {unner').Name -eq 'Heavy Gunner' -and (Find-PantheonEnemy 'Oharqer_').Name -eq 'Charger' -and $null -eq (Find-PantheonEnemy 'n er') }
    $en = (Import-PantheonEnemies).Map
    $hg = Get-PantheonEnemyScaled -Record $en['Heavy Gunner'] -Level 100; $cr = Get-PantheonEnemyScaled -Record $en['Crewman'] -Level 5; $la = Get-PantheonEnemyScaled -Record $en['Lancer'] -Level 30
    # Expected values from PantheonWeapon.scaleEnemy in the browser (app/js/engine/weapon.js), 2026-11-21.
    Test-Check 'enemy scaling matches the engine (Heavy Gunner 100, Crewman 5, Lancer 30)' { [Math]::Abs($hg.Health - 83817.54) -lt 0.5 -and $hg.Armor -eq 2700 -and [Math]::Abs($cr.Health - 115.509) -lt 0.01 -and [Math]::Abs($cr.Shield - 147.532) -lt 0.01 -and [Math]::Abs($la.Health - 1989.622) -lt 0.01 -and [Math]::Abs($la.Armor - 281.203) -lt 0.01 }
    # Trainer: a session over drawn frames logs every frame and saves on time and on fill changes; the window builds.
    $trainDir = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-trainer-test-' + [guid]::NewGuid().ToString('N'))
    try {
        $st = New-PantheonTrainerSession -Folder $trainDir -SampleEvery 5 -OcrEvery 999999999
        [void](Step-PantheonTrainer -State $st -Bitmap (& $drawFrame 1370) -Now 1000)
        [void](Step-PantheonTrainer -State $st -Bitmap (& $drawFrame 1370) -Now 1250)
        [void](Step-PantheonTrainer -State $st -Bitmap (& $drawFrame 1305) -Now 1500)
        Close-PantheonTrainerSession -State $st
        $logLines = @(Get-Content -LiteralPath (Join-Path $st.Dir 'log.jsonl'))
        Test-Check 'trainer logs every frame and keeps only frames whose readings changed' { $logLines.Count -eq 3 -and $st.Saved -eq 2 -and @(Get-ChildItem (Join-Path $st.Dir 'frames') -Filter *.png).Count -eq 2 -and (Get-Content (Join-Path $st.Dir 'session.json') -Raw | ConvertFrom-Json).saved -eq 2 }
        $selfTest = & powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'trainer\Pantheon-Trainer.ps1') -SelfTest -Folder $trainDir
        Test-Check 'trainer window builds with its Start/Stop button, task list and Review icons tab' { ($selfTest -join ' ') -match 'Self-test ok.*20 tasks.*0 icons to review; export tab ready' }
        # Labelled snapshots (plan 16): a whole drawn picture saved with its label, fields kept as fractions of the
        # picture, the reader scored against the player's answers, and the next picture asked for top down.
        $snapPic = New-Object System.Drawing.Bitmap(1280, 540); $snapG = [System.Drawing.Graphics]::FromImage($snapPic); $snapG.Clear([System.Drawing.Color]::FromArgb(20, 24, 40)); $snapG.Dispose()
        $need0 = Get-PantheonSnapshotNeeds -Root $trainDir
        $snapRefused = $false; try { [void](Save-PantheonSnapshot -Root $trainDir -Bitmap $snapPic -Screen 'No such menu' -Layout 'x') } catch { $snapRefused = $true }
        $snap1 = Save-PantheonSnapshot -Root $trainDir -Bitmap $snapPic -Screen 'Arsenal' -Layout 'Other slot' -Chosen @{ Slot = 'Necramech'; Stray = 'x' } -Display @{ 'Menu scale' = 'Legacy' } -At 1795300000000
        $snapPic.Dispose()
        Test-Check 'snapshots: the first picture asked for is the top menu''s first layout; a menu outside the plan is refused' { $need0.Next.Screen -eq 'Helminth: Invigoration' -and $need0.Next.Layout -eq 'Nothing hovered' -and $need0.Rows.Count -ge 40 -and $snapRefused }
        Test-Check 'snapshots: the whole picture is saved with its label, only the layout''s picks, and the display settings carried on' {
            $snap1.Id -eq '1795300000000' -and $snap1.Width -eq 1280 -and $snap1.Height -eq 540 -and $snap1.Aspect -eq '21:9' -and (Test-Path -LiteralPath $snap1.Image) -and
            $snap1.Chosen['Slot'] -eq 'Necramech' -and -not $snap1.Chosen.Contains('Stray') -and $snap1.Display['Menu scale'] -eq 'Legacy' -and (Get-PantheonSnapshotDisplay -Root $trainDir)['Menu scale'] -eq 'Legacy' -and $snap1.Display['UI theme'] -eq 'Vitruvian' }
        Set-PantheonSnapshotFields -Root $trainDir -Id $snap1.Id -Done -Fields @(
            [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = 'ARSENAL'; Read = 'ARSENAL'; Origin = 'reader'; X = 64; Y = 27; W = 320; H = 54 },
            [pscustomobject]@{ Kind = 'Value'; Name = 'Armour'; Says = '1,050'; Read = '1,050'; Origin = 'reader'; X = 640; Y = 270; W = 128; H = 27 },
            [pscustomobject]@{ Kind = 'Value'; Name = 'Energy'; Says = '45O'; Read = '450'; Origin = 'reader'; X = 640; Y = 300; W = 128; H = 27 },
            [pscustomobject]@{ Kind = 'Value'; Name = 'Shield'; Says = '300'; Read = ''; Origin = 'owner'; X = 640; Y = 330; W = 128; H = 27 },
            [pscustomobject]@{ Kind = 'Currency'; Name = 'Platinum'; Says = '12,345'; Read = "'12,345"; Origin = 'reader'; X = 1100; Y = 30; W = 80; H = 20 },
            [pscustomobject]@{ Kind = 'Not text'; Name = ''; Says = ''; Read = 'lll'; Origin = 'reader'; X = 10; Y = 500; W = 30; H = 20 })
        $snap2 = Get-PantheonSnapshot -Root $trainDir -Id $snap1.Id
        $snapScore = Measure-PantheonSnapshot $snap2
        $snapRaw = [System.IO.File]::ReadAllText((Join-Path (Get-PantheonSnapshotFolder $trainDir) '1795300000000.json')) | ConvertFrom-Json
        Test-Check 'snapshots: fields are stored as fractions of the picture and come back at the same pixels' { $snapRaw.fields[0].fx -eq 0.05 -and $snapRaw.fields[0].fy -eq 0.05 -and $snapRaw.fields[0].fw -eq 0.25 -and $snap2.Fields[0].X -eq 64 -and $snap2.Fields[0].W -eq 320 -and $snap2.Fields[3].Origin -eq 'owner' }
        Test-Check 'snapshots: the reader is scored on the answers (2 right of 5, 2 wrong - a stray quote counts -, 1 missed, 1 not text)' { $snap2.Done -and $snapScore.Fields -eq 5 -and $snapScore.Right -eq 2 -and $snapScore.Wrong -eq 2 -and $snapScore.Missed -eq 1 -and $snapScore.False -eq 1 -and $snapScore.Confidence -eq 0.4 }
        $need1 = Get-PantheonSnapshotNeeds -Root $trainDir
        $needRow = @($need1.Rows | Where-Object { $_.Screen -eq 'Arsenal' -and $_.Layout -eq 'Other slot' })[0]
        Test-Check 'snapshots: a done snapshot counts toward its layout with the reader''s confidence; the next picture is still the top one' { $need1.Audited -eq 1 -and $needRow.Have -eq 1 -and $needRow.Done -eq 1 -and $needRow.Confidence -eq 0.4 -and $need1.Next.Screen -eq 'Helminth: Invigoration' }
        Set-PantheonSnapshotLabel -Root $trainDir -Id $snap1.Id -Screen 'Helminth: Invigoration' -Layout 'A card selected' -Chosen @{ Card = '3' }
        $snap3 = Get-PantheonSnapshot -Root $trainDir -Id $snap1.Id
        Remove-PantheonSnapshot -Root $trainDir -Id $snap1.Id
        Test-Check 'snapshots: a label can be corrected (fields kept) and a snapshot deleted' { $snap3.Screen -eq 'Helminth: Invigoration' -and $snap3.Chosen['Card'] -eq '3' -and @($snap3.Fields).Count -eq 6 -and @(Get-PantheonSnapshots -Root $trainDir).Count -eq 0 }
        # What a finished snapshot taught is carried to the next one of the same menu, for fields in the same place.
        $memPic = New-Object System.Drawing.Bitmap(1280, 540)
        $memA = Save-PantheonSnapshot -Root $trainDir -Bitmap $memPic -Screen 'Arsenal' -Layout 'Warframe stats' -At 1795300001000
        Set-PantheonSnapshotFields -Root $trainDir -Id $memA.Id -Done -Fields @(
            [pscustomobject]@{ Kind = 'Ability name'; Name = 'Fourth ability'; Says = 'Breach Surge'; Read = 'Breac Surge'; Origin = 'reader'; X = 100; Y = 100; W = 118; H = 22 },
            [pscustomobject]@{ Kind = 'Timer or countdown'; Name = 'Reset'; Says = '4h 55m'; Read = '4h 55m'; Origin = 'reader'; X = 500; Y = 400; W = 70; H = 17 },
            [pscustomobject]@{ Kind = 'Label'; Name = 'Tab'; Says = 'ALL'; Read = 'ALL'; Origin = 'reader'; X = 50; Y = 50; W = 40; H = 17 })
        $memB = Save-PantheonSnapshot -Root $trainDir -Bitmap $memPic -Screen 'Arsenal' -Layout 'Primary stats' -At 1795300002000
        $memOther = Save-PantheonSnapshot -Root $trainDir -Bitmap $memPic -Screen 'Foundry' -Layout 'List' -At 1795300003000
        $memPic.Dispose()
        $memNew = { @([pscustomobject]@{ Kind = 'Label'; Name = ''; Says = 'Breac Surge'; Read = 'Breac Surge'; Origin = 'reader'; X = 102; Y = 101; W = 118; H = 22 },
            [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = '4h 34m'; Read = '4h 34m'; Origin = 'reader'; X = 500; Y = 401; W = 70; H = 17 },
            [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = 'Fireball'; Read = 'Fireball'; Origin = 'reader'; X = 50; Y = 50; W = 60; H = 17 },
            [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = 'ALL'; Read = 'ALL'; Origin = 'reader'; X = 300; Y = 50; W = 40; H = 17 }) }
        $memGot = @(Add-PantheonSnapshotMemory -Root $trainDir -Snapshot $memB -Fields (& $memNew))
        $memNone = @(Add-PantheonSnapshotMemory -Root $trainDir -Snapshot $memOther -Fields (& $memNew))
        Test-Check 'snapshots: the same text in the same place comes back with its kind, name and the corrected answer' { $memGot[0].Kind -eq 'Ability name' -and $memGot[0].Name -eq 'Fourth ability' -and $memGot[0].Says -eq 'Breach Surge' -and $memGot[0].Read -eq 'Breac Surge' -and $memGot[0].Carried }
        Test-Check 'snapshots: a changed value in the same place keeps its kind and name, with the new text as read' { $memGot[1].Kind -eq 'Timer or countdown' -and $memGot[1].Name -eq 'Reset' -and $memGot[1].Says -eq '4h 34m' -and $memGot[1].Carried }
        Test-Check 'snapshots: other text in a label''s place, the same text elsewhere, and another menu get nothing carried' {
            $memGot[2].Kind -eq 'Label' -and -not $memGot[2].Name -and -not $memGot[2].PSObject.Properties['Carried'] -and -not $memGot[3].Name -and @($memNone | Where-Object { $_.Name -or $_.Kind -ne 'Label' }).Count -eq 0 }
        foreach ($mid in $memA.Id, $memB.Id, $memOther.Id) { Remove-PantheonSnapshot -Root $trainDir -Id $mid }
        # Layout maps (plan 16, section 11): the Arsenal's map places and names the fields of a plain reading. A stand-in
        # at half the map's size (so places are scaled), with a made-up reading; one value is only a bright patch (the
        # plain reading dropped it), one row is cut by the edge of the list.
        $layPic = New-Object System.Drawing.Bitmap(1280, 540); $layG = [System.Drawing.Graphics]::FromImage($layPic); $layG.Clear([System.Drawing.Color]::FromArgb(20, 28, 44))
        $layG.FillRectangle([System.Drawing.Brushes]::OrangeRed, 1221, 294, 5, 8); $layG.Dispose()
        $layRef = @(@('FPs', 17, 3, 14, 7), @('03. EXCALIBUR', 143, 124, 156, 19), @('EXCALIBUR UMBRA', 109, 235, 223, 18), @('Max Rank CD', 109, 257, 115, 20), @('DAIKYU', 109, 329, 87, 18), @('Max Rank', 109, 351, 84, 20),
            @('LATO VANDAL', 109, 423, 162, 18), @('Max Rank', 109, 445, 84, 20), @('SKIAJATI', 108, 491, 104, 18), @('Max Rank', 109, 513, 84, 20), @('MADURAI', 109, 559, 107, 18), @('23 / 23 Unlocked', 108, 583, 143, 17), @('PARAZON', 109, 705, 110, 18),
            @('SWAP', 538, 302, 53, 14), @('UPGRADE', 539, 341, 84, 14), @("'12,345", 2357, 56, 93, 23), @('DAIKYU', 2107, 126, 81, 17), @('Max Rank', 2109, 174, 100, 19), @('Daikyu takes great strength to draw', 2108, 207, 302, 19),
            @('PRIMARY', 2106, 543, 82, 13), @('Charge Time', 2106, 564, 106, 19), @('0.36s', 2409, 566, 46, 14), @('Multishot', 2106, 588, 79, 15), @('Accuracy *', 2105, 658, 92, 18), @('Very High', 2372, 657, 84, 18),
            @('CHARGED SHOT', 2106, 773, 138, 13), @('Critical Chance', 2106, 795, 127, 15), @('34%', 2421, 796, 35, 14), @('* Blast (6 +', 2107, 932, 110, 20), @('2,100', 2408, 934, 47, 16),
            @('Critical Damaae', 2106, 966, 134, 14), @('2.2x', 2419, 967, 37, 14), @('Y CONCLAVE', 2215, 997, 144, 20), @('EXIT', 2401, 999, 46, 17))
        $layPlain = @($layRef | ForEach-Object { [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = $_[0]; Read = $_[0]; Origin = 'reader'; X = [int]($_[1] / 2); Y = [int]($_[2] / 2); W = [int]($_[3] / 2); H = [int]($_[4] / 2) } })
        $layGot = @(Read-PantheonSnapshotByLayout -Bitmap $layPic -Screen 'Arsenal' -Fields $layPlain)
        $layBy = { param($n) @($layGot | Where-Object { $_.Name -eq $n })[0] }
        $layMap = Get-PantheonSnapshotMap -Screen 'Arsenal' -Width 1280 -Height 540
        Test-Check 'layout map: found for a learned menu and window shape (scaled to the picture), not for another shape or menu' {
            $layMap.K -eq 0.5 -and $null -eq (Get-PantheonSnapshotMap -Screen 'Arsenal' -Width 1920 -Height 1080) -and $null -eq (Read-PantheonSnapshotByLayout -Bitmap $layPic -Screen 'Foundry' -Fields $layPlain) }
        Test-Check 'layout reader: the rows are named by slot, and the picked slot is the one whose name the right panel shows' {
            (& $layBy 'Warframe Name').Says -eq 'EXCALIBUR UMBRA' -and (& $layBy 'Primary Weapon Name').Says -eq 'DAIKYU' -and (& $layBy 'Melee Weapon Name').Says -eq 'SKIAJATI' -and (& $layBy 'Selected Focus School').Says -eq 'MADURAI' -and
            (& $layBy 'Parazon slot').Kind -eq 'Label' -and (& $layBy 'Selected Item Name (Primary Weapon)').Says -eq 'DAIKYU' -and (& $layBy 'Button for the Primary Weapon slot: Swap').Kind -eq 'Button' }
        Test-Check 'layout reader: an icon read as text after a rank is cut off and marked; a stray quote leaves the platinum; the footer button loses its icon' {
            $wr = & $layBy 'Warframe Rank'; $wr.Says -eq 'Max Rank' -and $wr.Read -eq 'Max Rank CD' -and $wr.W -eq 42 -and @($layGot | Where-Object { $_.Name -eq 'Focus lens mark after the rank' }).Count -eq 1 -and
            (& $layBy "Player's Platinum balance").Says -eq '12,345' -and (& $layBy 'Button that opens Conclave Arsenal Menu').Says -eq 'CONCLAVE' -and @($layGot | Where-Object { $_.Kind -eq 'Not text' -and $_.Read -eq 'FPs' }).Count -eq 1 }
        Test-Check 'layout reader: each stat is paired with the value on its row and carries its heading; a mark after a label is dropped' {
            (& $layBy 'Primary Weapon Charge Time (PRIMARY) Value').Says -eq '0.36s' -and (& $layBy 'Primary Weapon Accuracy (PRIMARY)').Says -eq 'Accuracy' -and (& $layBy 'Primary Weapon Accuracy (PRIMARY) Value').Says -eq 'Very High' -and
            (& $layBy 'Primary Weapon Critical Chance (CHARGED SHOT) Value').Says -eq '34%' -and @($layGot | Where-Object { $_.Name -eq 'Primary Weapon stat heading' }).Count -eq 2 }
        Test-Check 'layout reader: a combined damage type is named with its two elements and gets its icon; a row cut by the list''s edge is not text' {
            $bl = @($layGot | Where-Object { $_.Name -like 'Primary Weapon Blast Damage (CHARGED SHOT) (Heat and Cold*' })[0]; $bl.Says -eq 'Blast ( + )' -and (& $layBy 'Primary Weapon Blast Damage (CHARGED SHOT) Value').Says -eq '2,100' -and
            (& $layBy 'Blast Damage Icon').Kind -eq 'Icon or graphic' -and @($layGot | Where-Object { $_.Kind -eq 'Not text' -and $_.Name -like 'Stat row cut off*' }).Count -eq 2 }
        Test-Check 'layout reader: a value the plain reading dropped is placed where its row shows something bright, in the picture''s own pixels' {
            $mv = & $layBy 'Primary Weapon Multishot (PRIMARY) Value'; $mv -and $mv.Origin -eq 'layout' -and $mv.Placed -and [Math]::Abs($mv.X - 1221) -le 2 -and [Math]::Abs($mv.Y - 294) -le 2 -and (& $layBy 'Primary Weapon Charge Time (PRIMARY) Value').Origin -eq 'reader' }
        Test-Check 'layout reader: a value is cleaned as the menu shows it (stray quote, o for 0, a space inside a number)' {
            (ConvertTo-PantheonLayoutValue "'12,345") -eq '12,345' -and (ConvertTo-PantheonLayoutValue 'o.6s') -eq '0.6s' -and (ConvertTo-PantheonLayoutValue '1 ,506.8') -eq '1,506.8' -and (ConvertTo-PantheonLayoutValue '331 .5') -eq '331.5' }
        # The layout's part is scored apart from the reading: one name and one value changed by the player.
        $laySnap = Save-PantheonSnapshot -Root $trainDir -Bitmap $layPic -Screen 'Arsenal' -Layout 'Primary stats' -At 1795300004000
        $layEdit = @($layGot | ForEach-Object { $_ | Select-Object Kind, Name, Says, Read, Origin, Placed, LayoutName, LayoutSays, X, Y, W, H })
        @($layEdit | Where-Object { $_.Name -eq 'Parazon slot' })[0].Name = 'Parazon'
        # (The bright patch stands in for a digit; whatever the small-text reading makes of it, the player's answer differs.)
        @($layEdit | Where-Object { $_.Name -eq 'Primary Weapon Multishot (PRIMARY) Value' })[0].Says = '7.5'
        Set-PantheonSnapshotFields -Root $trainDir -Id $laySnap.Id -Fields $layEdit -Done
        $layBack = Get-PantheonSnapshot -Root $trainDir -Id $laySnap.Id; $layScore = Measure-PantheonSnapshot $layBack
        $layKept = @($layBack.Fields | Where-Object { $_.Kind -ne 'Not text' }).Count; $layText = @($layBack.Fields | Where-Object { $_.Kind -notin 'Not text', 'Icon or graphic' -and $_.Says }).Count
        Test-Check 'layout reader: what the layout proposed is stored with each field, and its names and values are scored apart from the reading' {
            @($layBack.Fields | Where-Object { $_.Placed }).Count -eq $layEdit.Count -and @($layBack.Fields | Where-Object { $_.Name -eq 'Parazon' })[0].LayoutName -eq 'Parazon slot' -and
            $layScore.LayoutFields -eq $layKept -and $layScore.LayoutRight -eq $layKept - 1 -and $layScore.ValueFields -eq $layText -and $layScore.ValueRight -eq $layText - 1 -and $layScore.Layout -gt 0.9 -and $layScore.Missed -ge 1 -and
            (Measure-PantheonSnapshot ([pscustomobject]@{ Fields = @([pscustomobject]@{ Kind = 'Label'; Name = ''; Says = 'A'; Read = 'A'; Origin = 'reader' }) })).Layout -eq -1 }
        # Reading again keeps what the player changed and replaces the rest from the layout.
        [void](Update-PantheonSnapshotReading -Root $trainDir -Id $laySnap.Id)
        $layAgain = Get-PantheonSnapshot -Root $trainDir -Id $laySnap.Id
        Test-Check 'layout reader: reading a snapshot again keeps the fields the player changed and places the rest from the map' {
            @($layAgain.Fields | Where-Object { $_.Name -eq 'Parazon' }).Count -eq 1 -and @($layAgain.Fields | Where-Object { $_.Name -eq 'Primary Weapon Multishot (PRIMARY) Value' -and $_.Says -eq '7.5' }).Count -eq 1 -and
            @($layAgain.Fields | Where-Object { $_.Name -eq 'Platinum Icon' -and $_.Placed }).Count -eq 1 -and @($layAgain.Fields | Where-Object { $_.Name -eq 'Primary Weapon Charge Time (PRIMARY) Value' }).Count -eq 0 }
        Remove-PantheonSnapshot -Root $trainDir -Id $laySnap.Id; $layPic.Dispose()
        # The upgrade screen's map (kind 'upgrade'): a stand-in at half size with a made-up reading. The open config tab is
        # the one drawn in red; one stat value is only a bright patch; no game lists are given, so names stay as read.
        $upPic = New-Object System.Drawing.Bitmap(1280, 540); $upG = [System.Drawing.Graphics]::FromImage($upPic); $upG.Clear([System.Drawing.Color]::FromArgb(20, 28, 44))
        $upRed = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 50, 5)); $upOrange = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(229, 123, 9))
        $upG.FillRectangle($upRed, 568, 63, 44, 8); $upG.FillRectangle($upOrange, 638, 63, 42, 8); $upG.FillRectangle($upOrange, 400, 197, 16, 6); $upG.Dispose(); $upRed.Dispose(); $upOrange.Dispose()
        $upRef = @(@('FPs', 17, 3, 14, 7), @("'12,345", 2219, 56, 93, 23), @('CAPACITY', 427, 119, 96, 18), @('0/60', 782, 120, 49, 19), @('AUTO', 426, 171, 47, 13), @('Fire Rate', 428, 192, 70, 14), @('13.56', 788, 193, 45, 13),
            @('Magazine ', 428, 236, 91, 18), @('45', 813, 237, 20, 13), @('DAMAGE', 427, 370, 72, 13), @('Critical Chance', 427, 391, 122, 14), @('Radiation (4 + f)', 451, 500, 148, 19), @('14.4', 798, 502, 35, 13),
            @('GRINEER', 1133, 124, 91, 19), @('CORPUS', 1274, 124, 88, 19), @('83', 1112, 290, 23, 12), @('Primed Shred', 971, 321, 122, 19), @('1 Hellfire', 1236, 454, 75, 21),
            @('Primary Merciless', 1935, 271, 151, 19), @('Tactical Reload', 1934, 389, 163, 19), @('SEARCH...', 428, 640, 98, 17), @('16N', 852, 842, 33, 13), @('Heavy Caliber', 468, 875, 125, 23),
            @('Primed Bane of', 1968, 730, 140, 22), @('Grineer', 2005, 753, 65, 19), @('Serrati', 2498, 742, 62, 19), @('BACK', 2390, 999, 57, 16), @('stray words', 1500, 660, 90, 16))
        $upPlain = @($upRef | ForEach-Object { [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = $_[0]; Read = $_[0]; Origin = 'reader'; X = [int]($_[1] / 2); Y = [int]($_[2] / 2); W = [int]($_[3] / 2); H = [int]($_[4] / 2) } })
        $upGot = @(Read-PantheonSnapshotByLayout -Bitmap $upPic -Screen 'Arsenal: Upgrade (mods)' -Fields $upPlain)
        $upPic.Dispose()
        $upBy = { param($n) @($upGot | Where-Object { $_.Name -eq $n })[0] }
        Test-Check 'upgrade map: stats are named under their heading, values paired by row, a combined damage type keeps its note' {
            (& $upBy 'Weapon Fire Rate (AUTO) Value').Says -eq '13.56' -and (& $upBy 'Weapon Magazine (AUTO)').Says -eq 'Magazine' -and (& $upBy 'Weapon Magazine (AUTO) Value').Says -eq '45' -and (& $upBy 'Weapon stat heading').Says -eq 'AUTO' -and
            (& $upBy 'Weapon Radiation Damage (DAMAGE) (Heat and Electricity icons inside the brackets)').Says -eq 'Radiation ( + )' -and (& $upBy 'Weapon Radiation Damage (DAMAGE) Value').Says -eq '14.4' -and
            (& $upBy 'Capacity used / total capacity').Says -eq '0/60' -and (& $upBy 'Mod Capacity').Says -eq 'CAPACITY' -and (& $upBy "Player's Platinum balance").Says -eq '12,345'
        }
        Test-Check 'upgrade map: a value the plain reading dropped is placed from its bright patch (origin layout)' { $v = & $upBy 'Weapon Critical Chance (DAMAGE) Value'; $v -and $v.Origin -eq 'layout' -and $v.Placed -and [Math]::Abs($v.X - 400) -le 2 }
        Test-Check 'upgrade map: the open config tab is the one written in red' { (& $upBy 'Config tab A (selected)').Says -eq 'GRINEER' -and (& $upBy 'Config tab B').Says -eq 'CORPUS' }
        Test-Check 'upgrade map: mod slots by place, with the drain above a card, exilus and arcane' {
            (& $upBy 'Fitted mod, slot 1').Says -eq 'Primed Shred' -and (& $upBy 'Fitted mod, slot 6').Says -eq 'Hellfire' -and (& $upBy 'Fitted mod drain, slot 1').Says -eq '8' -and
            (& $upBy 'Exilus mod').Says -eq 'Tactical Reload' -and (& $upBy 'Arcane 1').Says -eq 'Primary Merciless' -and -not (& $upBy 'Hovered mod: name') -and -not (& $upBy 'Fitted mod, slot 2')
        }
        Test-Check 'upgrade map: the collection below (names, two-line names, a name cut by the edge, drains) and the rest set aside' {
            (& $upBy 'Mod collection: mod name').Says -eq 'Heavy Caliber' -and (& $upBy 'Mod collection: mod name (first line)').Says -eq 'Primed Bane of' -and (& $upBy 'Mod collection: mod name (second line)').Says -eq 'Grineer' -and
            (& $upBy 'Mod collection: mod name (cut by the edge)').Says -eq 'Serrati' -and (& $upBy 'Mod collection: drain').Says -eq '16' -and (& $upBy 'Button that leaves the current menu').Says -eq 'BACK' -and
            @($upGot | Where-Object { $_.Kind -eq 'Not text' }).Count -eq 2 -and
            (@($upGot | Where-Object { $_.Origin -eq 'layout' } | ForEach-Object { ($_.Name -split ' \(')[0] } | Sort-Object) -join '|') -eq 'Active Notifications Field|Duplicate Configs Icon|Link Config in Chat Icon|Platinum Icon|Rename Configs Icon|Weapon Critical Chance'
        }
        # The menu a picture shows (a wrong menu chosen as it is taken is corrected on its first reading).
        Test-Check 'menu from the picture: the words always on a mapped screen give its menu and a first layout' {
            $upSeen = @($upPlain) + [pscustomobject]@{ Read = 'DRAIN' }
            $u = Find-PantheonSnapshotMenu -Fields $upSeen -Width 1280 -Height 540
            $wf = Find-PantheonSnapshotMenu -Fields (@($upSeen) + [pscustomobject]@{ Read = 'Health' }) -Width 1280 -Height 540
            $ar = Find-PantheonSnapshotMenu -Fields $layPlain -Width 1280 -Height 540
            $u.Screen -eq 'Arsenal: Upgrade (mods)' -and $u.Layout -eq 'Weapon, no hover' -and $u.Keep -contains 'Companion, no hover' -and $wf.Layout -eq 'Warframe, no hover' -and $ar.Screen -eq 'Arsenal' -and
            $null -eq (Find-PantheonSnapshotMenu -Fields @([pscustomobject]@{ Read = 'CAPACITY' }, [pscustomobject]@{ Read = 'Something else' }) -Width 1280 -Height 540) -and
            $null -eq (Find-PantheonSnapshotMenu -Fields $upSeen -Width 1920 -Height 1080) -and $null -eq (Find-PantheonSnapshotMenu -Fields $upPlain -Width 1280 -Height 540) -and $null -eq (Find-PantheonSnapshotMenu -Fields @() -Width 1280 -Height 540)
        }
        Test-Check 'menu from the picture: the map''s fields settle the layout, and a chosen layout stands where the map cannot tell' {
            $f = { param($n) [pscustomobject]@{ Name = $n } }
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal: Upgrade (mods)' -Layout 'Weapon, no hover' -Placed @((& $f 'Hovered mod: name'))) -eq 'Weapon, mod hovered' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal: Upgrade (mods)' -Layout 'Weapon, no hover' -Placed $upGot -Chosen 'Weapon, mod hovered' -Same $true) -eq 'Weapon, mod hovered' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal: Upgrade (mods)' -Layout 'Weapon, no hover' -Placed $upGot -Chosen 'Nothing hovered' -Same $false) -eq 'Weapon, no hover' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal' -Layout 'Other slot' -Placed $layGot) -eq 'Primary stats' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal' -Layout 'Other slot' -Placed @((& $f 'Selected Item Name (Melee Weapon)'))) -eq 'Melee stats' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal' -Layout 'Other slot' -Placed @((& $f 'Selected Item Name (Parazon)')) -Chosen 'Companion stats' -Same $true) -eq 'Companion stats' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal' -Layout 'Other slot' -Placed @((& $f 'Selected Item Name (Parazon)'))) -eq 'Other slot' -and
            (Get-PantheonSnapshotLayoutSeen -Screen 'Arsenal' -Layout 'Other slot' -Placed @()) -eq 'Stats panel closed'
        }
        $tkPic = New-Object System.Drawing.Bitmap(64, 27)
        $tk = Save-PantheonSnapshot -Root $trainDir -Bitmap $tkPic -Screen 'Helminth: Invigoration' -Layout 'Nothing hovered' -At 1795300009000; $tkPic.Dispose()
        $tkRead = Update-PantheonSnapshotReading -Root $trainDir -Id $tk.Id
        $tkPlain = Get-PantheonSnapshot -Root $trainDir -Id $tk.Id
        $tkFile = Join-Path (Join-Path $trainDir 'snapshots') ($tk.Id + '.json')
        [System.IO.File]::WriteAllText($tkFile, ([System.IO.File]::ReadAllText($tkFile) -replace '"screen":\s*"[^"]*"', '"screen": "Arsenal", "takenAs": "Helminth: Invigoration / Nothing hovered"' -replace '"layout":\s*"[^"]*"', '"layout": "Primary stats"'))
        $tkBack = Get-PantheonSnapshot -Root $trainDir -Id $tk.Id
        Set-PantheonSnapshotLabel -Root $trainDir -Id $tk.Id -Screen 'Arsenal' -Layout 'Primary stats'
        $tkSame = Get-PantheonSnapshot -Root $trainDir -Id $tk.Id
        Set-PantheonSnapshotLabel -Root $trainDir -Id $tk.Id -Screen 'Arsenal' -Layout 'Melee stats'
        $tkMoved = Get-PantheonSnapshot -Root $trainDir -Id $tk.Id
        Test-Check 'menu from the picture: an unrecognised picture keeps its menu; what a picture was taken as is kept until the player sets the menu by hand' {
            $tkRead -eq 0 -and $tkPlain.Screen -eq 'Helminth: Invigoration' -and $tkPlain.TakenAs -eq '' -and $tkBack.TakenAs -eq 'Helminth: Invigoration / Nothing hovered' -and $tkBack.Screen -eq 'Arsenal' -and
            $tkSame.TakenAs -eq 'Helminth: Invigoration / Nothing hovered' -and $tkMoved.TakenAs -eq '' -and $tkMoved.Layout -eq 'Melee stats'
        }
        # Check snapshots: once done, the full picture is replaced by a small preview; labels stay.
        $ckPic = New-Object System.Drawing.Bitmap(1280, 540); $ckG = [System.Drawing.Graphics]::FromImage($ckPic); $ckG.Clear([System.Drawing.Color]::FromArgb(20, 28, 44)); $ckG.FillRectangle([System.Drawing.Brushes]::OrangeRed, 100, 100, 300, 40); $ckG.Dispose()
        $ck = Save-PantheonSnapshot -Root $trainDir -Bitmap $ckPic -Screen 'Arsenal' -Layout 'Primary stats' -At 1795300010000; $ckPic.Dispose()
        $ckRead = Update-PantheonSnapshotReading -Root $trainDir -Id $ck.Id
        $ckStamp = (Get-PantheonSnapshot -Root $trainDir -Id $ck.Id).Reader
        $ckField = [pscustomobject]@{ Kind = 'Value'; Name = 'Selected Item Name (Primary Weapon)'; Says = 'TEST BRATON'; Read = 'TEST BRATON'; Origin = 'owner'; X = 1053; Y = 63; W = 60; H = 10 }
        Set-PantheonSnapshotFields -Root $trainDir -Id $ck.Id -Fields @($ckField)
        $ckEarly = Convert-PantheonSnapshotToCheck -Root $trainDir -Id $ck.Id
        Set-PantheonSnapshotFields -Root $trainDir -Id $ck.Id -Fields @($ckField) -Done
        $ckNeedBefore = @((Get-PantheonSnapshotNeeds -Root $trainDir).Rows | Where-Object { $_.Screen -eq 'Arsenal' -and $_.Layout -eq 'Primary stats' })[0].Done
        $ckPng = Join-Path (Join-Path $trainDir 'snapshots') ($ck.Id + '.png'); $ckJpg = Join-Path (Join-Path $trainDir 'snapshots') ($ck.Id + '.preview.jpg')
        $ckFull = (Get-Item -LiteralPath $ckPng).Length
        $ckFreed = Convert-PantheonSnapshotToCheck -Root $trainDir -Id $ck.Id
        $ckAfter = Get-PantheonSnapshot -Root $trainDir -Id $ck.Id
        $ckBig = Read-PantheonSnapshotPicture -Snapshot $ckAfter; $ckSize = '' + $ckBig.Width + 'x' + $ckBig.Height; $ckBig.Dispose()
        $ckSmallPic = [System.Drawing.Image]::FromFile($ckJpg); $ckSmall = $ckSmallPic.Width; $ckSmallPic.Dispose()
        $ckNeedAfter = @((Get-PantheonSnapshotNeeds -Root $trainDir).Rows | Where-Object { $_.Screen -eq 'Arsenal' -and $_.Layout -eq 'Primary stats' })[0]
        Test-Check 'check snapshots: only a done snapshot gives up its full picture; a preview and the labels stay' {
            $ckEarly -eq 0 -and $ckFreed -ge 1 -and $ckFull -gt 0 -and -not (Test-Path -LiteralPath $ckPng) -and (Test-Path -LiteralPath $ckJpg) -and $ckSmall -eq 960 -and
            $ckAfter.Preview -and $ckAfter.Kind -eq 'check' -and $ckAfter.Done -and @($ckAfter.Fields).Count -eq 1 -and $ckAfter.Fields[0].Says -eq 'TEST BRATON' -and $ckAfter.Fields[0].X -eq 1053 -and $ckSize -eq '1280x540'
        }
        Test-Check 'check snapshots: a preview is never read again, is not counted as a full picture, and a second drop does nothing' {
            (Update-PantheonSnapshotReading -Root $trainDir -Id $ck.Id) -eq 0 -and @((Get-PantheonSnapshot -Root $trainDir -Id $ck.Id).Fields).Count -eq 1 -and
            (Convert-PantheonSnapshotToCheck -Root $trainDir -Id $ck.Id) -eq 0 -and $ckNeedBefore -eq 1 -and $ckNeedAfter.Done -eq 0 -and $ckNeedAfter.Have -eq 1
        }
        Test-Check 'check snapshots: a reading is stamped with the reader''s version; deleting takes the preview too' {
            Remove-PantheonSnapshot -Root $trainDir -Id $ck.Id
            $ckRead -ge 0 -and $ckStamp -eq (Get-PantheonSnapshotReaderVersion) -and $ckStamp -match '^[\w.+ -]{1,40}$' -and -not (Test-Path -LiteralPath $ckJpg) -and $null -eq (Get-PantheonSnapshot -Root $trainDir -Id $ck.Id)
        }
        Remove-PantheonSnapshot -Root $trainDir -Id $tk.Id
        Test-Check 'game names: none without game data; the nearest name and how alike it is' {
            $near = Find-PantheonGameName -Text 'Rimenounde' -Names @('Rime Rounds', 'Thermite Rounds', 'Serration')
            (Get-PantheonWarframeAbilities -Root '' -Name 'Mesa').Count -eq 0 -and (Get-PantheonWarframeAbilities -Root (Join-Path $trainDir 'nowhere\trainer') -Name 'Mesa').Count -eq 0 -and
            (& $upBy 'Platinum Icon').Kind -eq 'Icon or graphic' -and -not (& $upBy 'Passive ability icon') -and -not (& $upBy 'Forma Icon') -and
            (Get-PantheonGameNames -Root '' -Kind 'mods').Count -eq 0 -and(Get-PantheonGameNames -Root (Join-Path $trainDir 'nowhere\trainer') -Kind 'items').Count -eq 0 -and
            $near.Name -eq 'Rime Rounds' -and $near.Score -ge 0.75 -and (Find-PantheonGameName -Text 'x' -Names @('Serration')).Name -eq ''
        }
        # The Invigoration reader's second look at the offer box (a drawn stand-in: title, duration, two buffs).
        if (Initialize-PantheonOcr) {
            $boxPic = New-Object System.Drawing.Bitmap(1280, 540); $boxG = [System.Drawing.Graphics]::FromImage($boxPic); $boxG.Clear([System.Drawing.Color]::FromArgb(20, 28, 44))
            $boxF = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold); $boxS = New-Object System.Drawing.Font('Segoe UI', 13)
            $boxG.DrawString('INVIGORATION FOR EXCALIBUR', $boxF, [System.Drawing.Brushes]::OrangeRed, 600, 200)
            $boxG.DrawString('Lasts for 7 days.', $boxS, [System.Drawing.Brushes]::White, 612, 240)
            $boxG.DrawString('+250% Melee Damage', $boxS, [System.Drawing.Brushes]::White, 600, 292)
            $boxG.DrawString('+25 Heal Rate', $boxS, [System.Drawing.Brushes]::White, 600, 318)
            $boxG.Dispose(); $boxF.Dispose(); $boxS.Dispose()
            $boxTitle = @(Read-PantheonOcrLines -Bitmap $boxPic | Where-Object { $_.Text -match '(?i)invigorat\w*\s+for' })[0]
            $boxLines = @(Read-PantheonOcrBox -Bitmap $boxPic -Title $boxTitle)
            $boxMelee = @($boxLines | Where-Object { $_.Text -match '250% Melee Damage' })
            # The reader with a whole-picture reading that dropped the offence line: the second look brings it back.
            $boxDropped = @(Read-PantheonOcrLines -Bitmap $boxPic | Where-Object { $_.Text -notmatch 'Melee Damage' })
            $boxWithout = Read-PantheonInvigorationLines -Lines $boxDropped -Names @('Excalibur', 'Citrine')
            $boxWith = Read-PantheonInvigorationLines -Lines (@($boxDropped) + @($boxLines)) -Names @('Excalibur', 'Citrine')
            $boxPic.Dispose()
            Test-Check 'invigoration reader: the second look reads the offer box at two sizes, in the picture''s own pixels, without the title' {
                $boxTitle -and $boxMelee.Count -eq 2 -and @($boxLines | Where-Object { -not $_.Second }).Count -eq 0 -and @($boxLines | Where-Object { $_.Text -match '(?i)invigorat' }).Count -eq 0 -and
                [Math]::Abs($boxMelee[0].X - $boxMelee[1].X) -le 6 -and [Math]::Abs($boxMelee[0].Y - $boxMelee[1].Y) -le 6 -and $boxMelee[0].Y -gt $boxTitle.Y + 60 -and $boxMelee[0].Y -lt $boxTitle.Y + 130 }
            Test-Check 'invigoration reader: an offence line the whole-picture reading dropped comes back from the second look' {
                -not $boxWithout.Offers[0].Offence -and $boxWithout.Confidence -eq 0 -and $boxWith.Offers[0].Frame -eq 'Excalibur' -and $boxWith.Offers[0].Offence -like 'Melee Damage*' -and $boxWith.Offers[0].Utility -and $boxWith.Confidence -gt 0.9 }
        }
        # Window smoke test (after a one-row list crashed the window): a folder with a little of everything - three screens
        # (two labelled, so one is left), two caught icons, a damage-number picture - and every tab, filter and main
        # button clicked.
        $smRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-smoke-' + [guid]::NewGuid().ToString('N'))
        try {
            $smRec = Join-Path $smRoot ((Get-Date).AddMinutes(-5).ToString('yyyyMMdd-HHmmss')); [void](New-Item -ItemType Directory -Path (Join-Path $smRec 'frames') -Force)
            [System.IO.File]::WriteAllText((Join-Path $smRec 'session.json'), '{"version":3}'); [System.IO.File]::WriteAllText((Join-Path $smRec 'log.jsonl'), '')
            $smSt = @{ Root = $smRoot; Dir = $smRec; Name = (Split-Path $smRec -Leaf); Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object]); Weapon = $null; HeatSince = 0 }
            $t0 = 1795300000000
            foreach ($k in 0, 1, 2) {
                $sb = New-Object System.Drawing.Bitmap(1280, 540, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb); $g = [System.Drawing.Graphics]::FromImage($sb)
                $g.Clear([System.Drawing.Color]::FromArgb(40 * $k, 30, 200 - 60 * $k)); $g.FillRectangle([System.Drawing.Brushes]::White, 100 + 300 * $k, 100, 200, 200)
                if ($k -eq 2) { $nf2 = New-Object System.Drawing.Font('Arial', 30, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel); $g.DrawString('430', $nf2, [System.Drawing.Brushes]::White, 600, 300); $g.DrawString('1,437', $nf2, [System.Drawing.Brushes]::White, 760, 280) }
                $g.Dispose()
                [void](Step-PantheonWatcher -State $smSt -Bitmap $sb -Now ($t0 + $k * 1000))
                if ($k -eq 2) { [void](Add-PantheonHitSamples -State $smSt -Bitmap $sb -Bar $null -Now ($t0 + 2000) -Name '' -Level 0 -Statuses $null -Scaled $null -Faction '') }
                $sb.Dispose()
            }
            $smScreens = @(Get-PantheonScreenSamples -Root $smRoot)
            Save-PantheonScreenReview -Root $smRoot -Items @($smScreens | Select-Object -First 2 | ForEach-Object { [pscustomobject]@{ Id = $_.Id; Label = 'In a mission' } })
            $gb = New-Object System.Drawing.Bitmap(200, 60, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
            $smG = @(foreach ($k in 0, 1) { $x = New-Object Pantheon.Glyph; $x.X0 = 10 + 40 * $k; $x.Y0 = 10; $x.X1 = 30 + 40 * $k; $x.Y1 = 30; $x.Bits = ('01' * 128); $x.Label = 'Heat'; $x.Distance = 3; $x })
            [void](Save-PantheonGlyphCrops -Dir $smRec -Session (Split-Path $smRec -Leaf) -Bitmap $gb -Glyphs $smG -T $t0); $gb.Dispose()
            $smoke = & powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'trainer\Pantheon-Trainer.ps1') -SelfTest -SmokeTest -Folder $smRoot 2>&1
            $smokeLine = @($smoke | ForEach-Object { [string]$_ } | Where-Object { $_ -like 'Smoke test*' })[0]
            if ($smokeLine -notlike 'Smoke test ok*') { Write-Output ('   ' + $smokeLine); @($smoke | Select-Object -First 6) | ForEach-Object { Write-Output ('   ' + $_) } }
            Test-Check 'trainer window smoke test: every tab, filter (one-row lists too), Save and continue, a pick and the main buttons' { $smokeLine -like 'Smoke test ok*' }
        } finally { Remove-Item -LiteralPath $smRoot -Recurse -Force -ErrorAction SilentlyContinue }
        # Progress detection: an enemy's bar from full to nearly empty, then gone for 1.2 s, is a finished full fight;
        # a hurt enemy that dies is finished but not a full fight; a lone low reading (no earlier reading of that plate)
        # is not an enemy finished; a bar seen at 5% or less makes it "for sure".
        $cov = New-PantheonTrainerCoverage
        $seq = @(@(1, 0.97), @(1, 0.6), @(1, 0.3), @(1, 0.12), @(0, 0), @(0, 0), @(1, 0.5), @(1, 0.04), @(0, 0), @(0, 0), @(1, 0.1), @(0, 0), @(0, 0))
        $tt = 0; $events = @()
        foreach ($q in $seq) { $tt += 600; Add-PantheonTrainerCoverage -Cov $cov -Found ([bool]$q[0]) -Fill $q[1] -Colours @('armour') -T $tt; $events += $cov.Event }
        Test-Check 'trainer counts finished enemies and full fights, not lone low readings' { $cov.kills -eq 2 -and $cov.killsSure -eq 1 -and $cov.fullFights -eq 1 -and @($events | Where-Object { $_ -eq 'kill' }).Count -eq 2 -and $cov.colours.armour -eq 7 -and $cov.buckets[9] -eq 1 -and $cov.buckets[1] -eq 2 -and $cov.lowFrames -eq 3 }
        $c2 = New-PantheonTrainerCoverage
        Add-PantheonTrainerCoverage -Cov $c2 -Found $true -Fill 0.5 -Colours @('armour') -T 100 -Name 'Lancer' -Left 1200
        Add-PantheonTrainerCoverage -Cov $c2 -Found $true -Fill 0.1 -Colours @('armour') -T 300 -Name 'Heavy Gunner' -Left 1210 -Damage 0.05 -Hp 4190 -Statuses ([ordered]@{ Heat = 4; Viral = 2 })
        Add-PantheonTrainerCoverage -Cov $c2 -Found $true -Fill 0.4 -Colours @('health') -T 500 -Name 'Heavy Gunner' -Left 1900 -Damage 0.02 -Statuses ([ordered]@{ Slash = 1; Heat = 2 })
        Test-Check 'trainer tells enemies apart by name and place, and tallies green damage by damage-over-time status' { $c2.Fight.Readings -eq 1 -and $c2.namedFrames -eq 3 -and $c2.greenFrames -eq 2 -and $c2.greenWithDot -eq 2 -and $c2.greenByDots['Heat'].frames -eq 1 -and $c2.greenByDots['Heat'].hp -eq 4190 -and $c2.greenByDots['Heat+Slash'].frames -eq 1 -and $c2.dots.Heat -eq 2 -and $c2.statuses.Viral -eq 1 }
        # Deaths: a nearly empty enemy whose plate gives way to another enemy's is finished; a plate that vanishes while
        # its bar is dropping is a likely death (counted apart).
        $c3 = New-PantheonTrainerCoverage
        foreach ($q in @(@(100, 0.6, 1200, 'Trooper'), @(400, 0.3, 1200, 'Trooper'), @(700, 0.05, 1200, 'Trooper'), @(1000, 0.99, 1500, 'Crewman'), @(1300, 0.9, 1500, 'Crewman'), @(1600, 0.7, 1500, 'Crewman'), @(1900, 0.5, 1500, 'Crewman'))) {
            Add-PantheonTrainerCoverage -Cov $c3 -Found $true -Fill $q[1] -Colours @('health') -T $q[0] -Left $q[2] -Name $q[3]
        }
        $switchKill = $c3.kills -eq 1 -and $c3.killsSure -eq 1
        Add-PantheonTrainerCoverage -Cov $c3 -Found $false -Fill 0 -Colours @() -T 3200
        Test-Check 'deaths: low then another enemy counts as finished; a plate vanishing while dropping is a likely death' { $switchKill -and $c3.kills -eq 1 -and $c3.likelyKills -eq 1 }
        # Damage per second from the bar: health now lost x the enemy's HP pool, over the fight (10,000 HP, half in 2 s).
        $c4 = New-PantheonTrainerCoverage
        foreach ($q in @(@(1000, 1.0), @(2000, 0.75), @(3000, 0.5))) { Add-PantheonTrainerCoverage -Cov $c4 -Found $true -Fill $q[1] -Colours @('health') -T $q[0] -Left 1200 -Name 'Lancer' -Pool 10000 }
        $running = Get-PantheonFightDpsNow -Cov $c4 -Now 3000
        Add-PantheonTrainerCoverage -Cov $c4 -Found $true -Fill 0.99 -Colours @('health') -T 3300 -Left 1900 -Name 'Charger' -Pool 8000
        Test-Check 'damage per second from the bar: running and per fight (10,000 HP pool, half lost in 2 s = 2,500 HP/s)' { $running -eq 2500 -and $c4.fightDps.Count -eq 1 -and $c4.fightDps[0].hps -eq 2500 -and $c4.fightDps[0].name -eq 'Lancer' }
        $sum = Import-PantheonTrainerCoverage -Folder $trainDir
        $tasks = @(Get-PantheonTrainerTasks -Curriculum (Get-PantheonTrainerCurriculum) -Summary (Add-PantheonTrainerSummary @($sum, (Get-PantheonTrainerSummary $cov), (Get-PantheonTrainerSummary $c2))))
        Test-Check 'trainer tasks add up every recording and point at the first unfinished task' { $sum.barFrames -eq 3 -and ($tasks | Where-Object Id -eq 'see-bar').Have -eq 13 -and ($tasks | Where-Object Id -eq 'kill').Have -eq 2 -and ($tasks | Where-Object Id -eq 'armour').Have -eq 12 -and @($tasks | Where-Object Current).Count -eq 1 -and ($tasks | Where-Object Current).Id -eq 'see-bar' }
        # This session's counts after Reset: the summary then is the zero, so only what came after counts (no cap at the target).
        $zero = Get-PantheonTrainerSummary $cov
        $after = Add-PantheonTrainerSummary @((Get-PantheonTrainerSummary $cov), (Get-PantheonTrainerSummary $c2))
        $t0 = @(Get-PantheonTrainerTasks -Curriculum (Get-PantheonTrainerCurriculum) -Summary (Get-PantheonTrainerSummary $cov) -Zero $zero)
        $t1 = @(Get-PantheonTrainerTasks -Curriculum (Get-PantheonTrainerCurriculum) -Summary $after -Zero $zero)
        Test-Check 'task counts this session: 0 right after Reset, then only what was seen since' {
            @($t0 | Where-Object { $_.Have -ne 0 }).Count -eq 0 -and ($t1 | Where-Object Id -eq 'see-bar').Have -eq [int]$c2.barFrames -and [int]$c2.barFrames -gt 0 }
        # Timed runs: points per item from a recording's tally, per minute, and the best run kept in timed-runs.jsonl.
        $tally = New-PantheonTrainerCoverage
        $tally.kills = 3; $tally.killsSure = 1; $tally.names['Lancer'] = 4; $tally.names['Charger'] = 2; $tally.colours.armour = 5; $tally.colours.overshield = 1
        $tally.statuses.Heat = 2; $tally.greenWithDot = 11; $tally.mapOpens = 2; $tally.facings[0] = 3; $tally.facings[4] = 1
        $sc = Get-PantheonTimedScore -Summary (Get-PantheonTrainerSummary $tally) -Minutes 5
        # 10 (sure) + 2x5 (other kills) + 2x8 (names) + 2x5 (hp types) + 4 (status) + 2x1 (green+DoT /5) + 2x3 (map) + 2x2 (facings) = 62
        $runsBefore = Save-PantheonTimedRun -Root $trainDir -Session 'a' -Score $sc -Minutes 5
        $sc2 = [pscustomobject]@{ Total = 20; PerMinute = 6.7; Items = @() }
        [void](Save-PantheonTimedRun -Root $trainDir -Session 'b' -Score $sc2 -Minutes 3)
        $bestRun = Get-PantheonBestTimedRun -Root $trainDir
        Test-Check 'timed runs: score per item and per minute, and the best run is remembered' { $sc.Total -eq 62 -and $sc.PerMinute -eq 12.4 -and $null -eq $runsBefore -and $bestRun.session -eq 'a' -and @(Get-Content (Join-Path $trainDir 'timed-runs.jsonl')).Count -eq 2 }
        # Review: the owner's answer moves a shape to the status he picked.
        $bits = (Get-PantheonGlyphTemplates -Root '')['Heat'][0]
        Save-PantheonGlyphReview -Root $trainDir -Id 'test/1-0' -Label 'Toxin' -Bits $bits
        $t2 = Get-PantheonGlyphTemplates -Root $trainDir
        Test-Check 'icon reviews move a shape to the status the owner picked' { $t2['Toxin'] -contains $bits -and -not ($t2['Heat'] -contains $bits) -and (Get-PantheonGlyphReviews -Root $trainDir)['test/1-0'].label -eq 'Toxin' }
        # Which frames are worth keeping, and the clean-up of old recordings (drawn frames: a plate, the same plate,
        # gameplay with nothing, a menu, the same menu, outlined enemies, damage numbers).
        $drawScreen = {
            param([switch]$Hud, [switch]$Plate, [int]$Fill = 1370, [switch]$Menu, [switch]$Red, [switch]$Numbers, [int]$Shift = 0)
            $b = if ($Plate) { & $drawFrame $Fill } else { New-Object System.Drawing.Bitmap(1920, 1080, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) }
            $g = [System.Drawing.Graphics]::FromImage($b)
            if (-not $Plate) { $g.Clear($(if ($Menu) { [System.Drawing.Color]::FromArgb(14, 22, 40) } else { [System.Drawing.Color]::FromArgb(40, 30, 26) })) }
            if ($Menu) { $g.FillRectangle([System.Drawing.Brushes]::DarkOrange, 300 + $Shift, 200, 600, 80) }
            if ($Hud) { $g.FillRectangle((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(0, 255, 255))), 1710, 72, 120, 8); $g.FillRectangle((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(190, 44, 44))), 1830, 72, 40, 8) }
            if ($Red) { $p = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(230, 20, 20), 4); $g.DrawEllipse($p, 800, 300, 160, 400); $g.DrawEllipse($p, 1500, 320, 150, 380) }
            if ($Numbers) { $g.DrawString('1.8K 2.4K 662', (New-Object System.Drawing.Font('Arial', 48, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)), (New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 225, 60))), 900, 500) }
            $g.Dispose(); return $b
        }
        $sig = { param($bmp) $r = [Pantheon.Vision]::ScreenSignals($bmp); $bmp.Dispose(); $r }
        $sGame = & $sig (& $drawScreen -Hud); $sMenu = & $sig (& $drawScreen -Menu); $sRed = & $sig (& $drawScreen -Hud -Red); $sNum = & $sig (& $drawScreen -Hud -Numbers)
        Test-Check 'screen signals: the combat HUD, enemies outlined in red, damage numbers' { $sGame[0] -ge 200 -and $sMenu[0] -lt 200 -and $sRed[1] -ge 60 -and $sGame[1] -lt 60 -and $sNum[2] -ge 150 -and $sGame[2] -lt 150 }
        $cleanRoot = Join-Path $trainDir 'clean'
        $sess = Join-Path $cleanRoot '20260101-000000'
        [void](New-Item -ItemType Directory -Path (Join-Path $sess 'frames') -Force)
        [System.IO.File]::WriteAllText((Join-Path $sess 'session.json'), '{"version":3,"session":"20260101-000000"}')
        $plan = [ordered]@{
            '1000' = @{ Hud = $true; Plate = $true }                  # useful: a plate
            '2000' = @{ Hud = $true; Plate = $true }                  # duplicate: the same plate
            '3000' = @{ Hud = $true; Plate = $true; Fill = 1305 }     # useful: the bar changed
            '20000' = @{ Hud = $true }                                # sample: gameplay, nothing (first in 10 s)
            '21000' = @{ Hud = $true }                                # empty
            '22000' = @{ Menu = $true }                               # screen
            '23000' = @{ Menu = $true }                               # duplicate: the same screen
            '24000' = @{ Menu = $true; Shift = 900 }                  # screen: the menu changed
            '25000' = @{ Hud = $true; Red = $true }                   # useful: outlined enemies
            '26000' = @{ Hud = $true; Numbers = $true }               # duplicate: damage numbers, but nearly the same view
        }
        foreach ($k in $plan.Keys) { $a = $plan[$k]; $b = & $drawScreen @a; $b.Save((Join-Path $sess ('frames\' + $k + '.png')), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose() }
        $scan = New-PantheonCleanupScan -Root $cleanRoot
        while (-not (Step-PantheonCleanupScan -Scan $scan -Count 3)) { }
        $cls = (@($scan.Results | Sort-Object T | ForEach-Object { $_.Class }) -join ',')
        Test-Check 'clean-up sorts frames: plate, duplicate, changed bar, sample, empty, screen, same screen, new screen, outlined, same view' { $cls -eq 'useful,duplicate,useful,sample,empty,screen,duplicate,screen,useful,duplicate' }
        $gone = Remove-PantheonUselessFrames -Results $scan.Results.ToArray()
        $left = @(Get-ChildItem (Join-Path $sess 'frames') -Filter *.png).Count
        $purged = @(Get-Content (Join-Path $sess 'purged.jsonl'))
        Test-Check 'clean-up removes only duplicates and empty frames, and lists them in purged.jsonl' { $gone.Frames -eq 4 -and $left -eq 6 -and $purged.Count -eq 4 -and (Get-Content (Join-Path $sess 'session.json') -Raw | ConvertFrom-Json).purged -eq 4 -and -not (Test-Path (Join-Path $sess 'frames\2000.png')) -and (Test-Path (Join-Path $sess 'frames\20000.png')) }
        $again = New-PantheonCleanupScan -Root $cleanRoot
        $againFull = New-PantheonCleanupScan -Root $cleanRoot -Full
        Test-Check 'clean-up check picks up where it finished (checked.json), unless asked to check everything again' { $again.Total -eq 0 -and $again.Reused -eq 6 -and $againFull.Total -eq 6 -and $againFull.Reused -eq 0 }
        # Areas of interest: the top right widens with active effects; masking keeps the readers' results; kept frames
        # shrink, one a minute stays whole, and shrunk frames are not shrunk twice.
        $fx1 = & $drawScreen -Hud -Plate -Fill 1305
        $g = [System.Drawing.Graphics]::FromImage($fx1); $g.FillRectangle([System.Drawing.Brushes]::White, 1780, 30, 60, 20); $g.Dispose()
        $trNarrow = [Pantheon.Vision]::TopRightLeft($fx1)
        $g = [System.Drawing.Graphics]::FromImage($fx1); foreach ($bx in 1700, 1630, 1560, 1490) { $g.FillRectangle([System.Drawing.Brushes]::White, $bx, 30, 30, 24) }; $g.Dispose()
        $trWide = [Pantheon.Vision]::TopRightLeft($fx1)
        $barBefore = [Pantheon.Vision]::ReadHealthBar($fx1)
        $areasM = [Pantheon.Vision]::InterestAreas($fx1, $barBefore)
        [Pantheon.Vision]::MaskOutside($fx1, $areasM)
        $barAfter = [Pantheon.Vision]::ReadHealthBar($fx1)
        $corner = $fx1.GetPixel(100, 1000)
        $fx1.Dispose()
        Test-Check 'areas of interest: the top right widens with effects; masking keeps the bar reading and blacks out the rest' { $trWide -lt $trNarrow - 150 -and $areasM.Count -eq 5 -and @($areasM | Where-Object { $_.X -eq 0 -and $_.Y -eq 0 }).Count -eq 1 -and $barAfter.Found -and [Math]::Abs($barAfter.Fill - $barBefore.Fill) -lt 0.001 -and $corner.R -eq 0 -and $corner.G -eq 0 -and $corner.B -eq 0 }
        $shr = Join-Path $cleanRoot '20260102-000000'
        [void](New-Item -ItemType Directory -Path (Join-Path $shr 'frames') -Force)
        $items = @()
        foreach ($t0 in 1000, 2000, 3000, 70000) {
            $b = & $drawScreen -Hud -Plate -Fill (1370 - $t0 / 1000)
            $g = [System.Drawing.Graphics]::FromImage($b); $rnd = New-Object System.Random($t0); for ($q = 0; $q -lt 4000; $q++) { $b.SetPixel($rnd.Next(0, 1920), $rnd.Next(0, 1080), [System.Drawing.Color]::FromArgb($rnd.Next(256), $rnd.Next(256), $rnd.Next(256))) }; $g.Dispose()
            $fp = Join-Path $shr ('frames\' + $t0 + '.png'); $b.Save($fp, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
            $items += [pscustomobject]@{ Dir = $shr; Session = '20260102-000000'; File = $fp; T = [long]$t0; Bytes = (Get-Item $fp).Length; Class = 'useful'; Why = 'test'; Plate = $true }
        }
        $planS = @(Get-PantheonShrinkPlan -Results $items)
        $freed = 0L; foreach ($it in $planS) { $freed += Invoke-PantheonShrinkFrame -Item $it }
        $planAgain = @(Get-PantheonShrinkPlan -Results $items)
        Test-Check 'keeping areas of interest: one frame a minute stays whole, the rest shrink once (shrunk.jsonl)' { (@($planS | ForEach-Object { $_.T }) -join ',') -eq '2000,3000' -and $freed -gt 0 -and @(Get-Content (Join-Path $shr 'shrunk.jsonl')).Count -eq 2 -and $planAgain.Count -eq 0 }
    } finally { Remove-Item -LiteralPath $trainDir -Recurse -Force -ErrorAction SilentlyContinue }
    if (-not (Get-Process -Name 'Warframe*' -ErrorAction SilentlyContinue)) {
        Test-Check 'with Warframe not running, the trainer finds no window to capture' { [Pantheon.Vision]::WarframeInFront() -eq [IntPtr]::Zero -and $null -eq [Pantheon.Vision]::CaptureWindow([IntPtr]::Zero) }
    } else { Write-Output '-- skipped: no-window check (Warframe is running)' }
    Test-Check 'The window in front (2026-12-15): whether a window is the game''s is looked up once and kept for that window (the same handle, process and window class), so 50 asks look a process''s name up once where every ask did; another handle, another class or another process is looked up at once; a lookup that failed is not kept; nothing is kept past its time, or at all with FrontKeepMs 0' {
        # (Counts are "at least" where another thread of this process may ask about the real window meanwhile.)
        $fwKeep = [Pantheon.Vision]::FrontKeepMs
        $fwSeen = { [Pantheon.Vision]::FrontLookups }
        $fwHandle = [IntPtr]987654; $fwOther = [IntPtr]987655
        try {
            [Pantheon.Vision]::FrontKeepMs = 30000
            $fwAt = & $fwSeen
            $fwAnswers = @(foreach ($fwTurn in 1..50) { [Pantheon.Vision]::FrontIsGame($fwHandle, [uint32]$PID, 'MadeUpClass') })
            $fwOnce = (& $fwSeen) - $fwAt
            $fwAt = & $fwSeen; [void][Pantheon.Vision]::FrontIsGame($fwOther, [uint32]$PID, 'MadeUpClass'); $fwOtherHandle = (& $fwSeen) - $fwAt
            $fwAt = & $fwSeen; [void][Pantheon.Vision]::FrontIsGame($fwOther, [uint32]$PID, 'AnotherClass'); $fwOtherClass = (& $fwSeen) - $fwAt
            $fwAt = & $fwSeen; [void][Pantheon.Vision]::FrontIsGame($fwOther, [uint32]4, 'AnotherClass'); $fwOtherProcess = (& $fwSeen) - $fwAt
            # No process has this id (ids are multiples of four): the lookup fails, and is made again at the next ask.
            $fwAt = & $fwSeen; $fwGone = @(foreach ($fwTurn in 1..3) { [Pantheon.Vision]::FrontIsGame($fwHandle, [uint32]2147483645, 'MadeUpClass') }); $fwFailed = (& $fwSeen) - $fwAt
            [Pantheon.Vision]::FrontKeepMs = 0
            $fwAt = & $fwSeen; foreach ($fwTurn in 1..4) { [void][Pantheon.Vision]::FrontIsGame($fwHandle, [uint32]$PID, 'MadeUpClass') }; $fwNoKeep = (& $fwSeen) - $fwAt
            [Pantheon.Vision]::FrontKeepMs = 60
            [void][Pantheon.Vision]::FrontIsGame($fwHandle, [uint32]$PID, 'MadeUpClass')
            Start-Sleep -Milliseconds 200
            $fwAt = & $fwSeen; [void][Pantheon.Vision]::FrontIsGame($fwHandle, [uint32]$PID, 'MadeUpClass'); $fwOld = (& $fwSeen) - $fwAt
        } finally { [Pantheon.Vision]::FrontKeepMs = $fwKeep }
        $fwAnswers.Count -eq 50 -and @($fwAnswers | Where-Object { $_ }).Count -eq 0 -and $fwOnce -ge 1 -and $fwOnce -le 2 -and $fwOtherHandle -ge 1 -and $fwOtherClass -ge 1 -and $fwOtherProcess -ge 1 -and
        @($fwGone | Where-Object { $_ }).Count -eq 0 -and $fwFailed -ge 3 -and $fwNoKeep -ge 4 -and $fwOld -ge 1 -and [Pantheon.Vision]::FrontKeepMs -eq 30000
    }

    # LZMA decoder: made-up index decodes exactly; corrupt input fails cleanly.
    Initialize-PantheonLzma
    $decoded = [System.Text.Encoding]::UTF8.GetString([Pantheon.Lzma]::Decode([System.IO.File]::ReadAllBytes((Join-Path $repoRoot 'tests\fixtures\export\index_en.txt.lzma')), 1048576))
    Test-Check 'LZMA index decodes exactly' { $decoded -eq [System.IO.File]::ReadAllText((Join-Path $repoRoot 'tests\fixtures\export\index_en.expected.txt')) }
    Test-Check 'LZMA refuses too-short input' { try { [void][Pantheon.Lzma]::Decode([byte[]](1, 2, 3), 1024); $false } catch { $true } }
    Test-Check 'LZMA refuses bad properties' { try { [void][Pantheon.Lzma]::Decode([byte[]](@(250) + (,0 * 20)), 1024); $false } catch { $true } }

    # --- Account: AlecaFrame file watch, privacy trimming, history, several accounts ---
    $acc = $null
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 250
        $acc = (Invoke-TestRequest -Path '/api/accounts' -Headers $auth).Body | ConvertFrom-Json
        if (@($acc.accounts).Count -ge 1 -and $acc.current) { break }
    }
    Test-Check 'AlecaFrame file found, decrypted and imported by the watcher' { @($acc.accounts).Count -eq 1 -and $acc.current -match '^[0-9a-f]{64}$' -and $acc.alecaframe.found }
    $key1 = $acc.current
    $stored = (Invoke-TestRequest -Path "/api/account/file?key=$key1&name=inventory.json" -Headers $auth).Body
    Test-Check 'stored inventory keeps the planner fields' { $stored -match '"Suits"' -and $stored -match '"MiscItems"' -and $stored -match 'InnateRadDamage' }
    Test-Check 'stored inventory drops private fields (mailbox, clan, settings)' { $stored -notmatch 'made-up-private' -and $stored -notmatch 'made-up-clan' -and $stored -notmatch '"Settings"' }
    Test-Check 'Plan 24: of the lists that are not kept (cosmetics, decorations) only game ids and counts stay' {
        $other = ($stored | ConvertFrom-Json).OtherHeld
        $other.FlavourItems.'/Lotus/Types/StoreItems/AvatarImages/TestGlyph' -eq 2 -and @($other.FlavourItems.PSObject.Properties).Count -eq 1 -and
        $other.ShipDecorations.'/Lotus/Types/Items/ShipDecos/TestDeco' -eq 3 -and $stored -notmatch 'made-up-colour' -and $stored -notmatch 'made-up-place' -and $stored -notmatch 'script' -and
        -not $other.PSObject.Properties['Mailbox'] -and -not $other.PSObject.Properties['Settings'] -and -not $other.PSObject.Properties['MiscItems']
    }
    Test-Check 's54: the Tektolyst Artifacts and which config a school uses are kept; the Operator loadouts keep their arcane ids only, in order, without looks or colours' {
        $inv54 = $stored | ConvertFrom-Json
        @($inv54.Antiques).Count -eq 1 -and $inv54.Antiques[0].Configs[0].Upgrades[0] -eq 'aaaaaaaaaaaaaaaaaaaaaaaa' -and $inv54.FocusLoadouts[0].Preset.mod -eq 1 -and $inv54.UseAdultOperatorLoadout -eq $true -and
        @($inv54.AdultOperatorLoadOuts).Count -eq 2 -and $inv54.AdultOperatorLoadOuts[0].Upgrades[0] -eq 'bbbbbbbbbbbbbbbbbbbbbbbb' -and $inv54.AdultOperatorLoadOuts[0].Upgrades[1] -eq '' -and @($inv54.AdultOperatorLoadOuts[1].Upgrades).Count -eq 0 -and
        $stored -notmatch 'made-up-hood' -and $stored -notmatch '123456789' -and -not $inv54.PSObject.Properties['OperatorLoadOuts'] -and -not $inv54.OtherHeld.PSObject.Properties['Antiques']
    }
    Test-Check 'account folder named by a hash, not an id or name' { Test-Path (Join-Path $env:PANTHEON_HOME "accounts\$key1\inventory.json") }
    $h1 = ((Invoke-TestRequest -Path "/api/account/history?key=$key1" -Headers $auth).Body | ConvertFrom-Json).history
    Test-Check 'first import recorded in history' { @($h1).Count -eq 1 -and $h1[0].first }

    Start-Sleep -Milliseconds 1100
    Set-TestAlecaFile -Json (New-TestInventoryJson -Credits 750000)
    $h2 = $null
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 250
        $h2 = ((Invoke-TestRequest -Path "/api/account/history?key=$key1" -Headers $auth).Body | ConvertFrom-Json).history
        if (@($h2).Count -ge 2) { break }
    }
    Test-Check 'history: limit gives the newest records only; a bad limit falls back to the usual 50' {
        $one = @(((Invoke-TestRequest -Path "/api/account/history?key=$key1&limit=1" -Headers $auth).Body | ConvertFrom-Json).history)
        $bad = @(((Invoke-TestRequest -Path "/api/account/history?key=$key1&limit=abc" -Headers $auth).Body | ConvertFrom-Json).history)
        $big = @(((Invoke-TestRequest -Path "/api/account/history?key=$key1&limit=1000" -Headers $auth).Body | ConvertFrom-Json).history)
        $one.Count -eq 1 -and -not $one[0].first -and $bad.Count -eq 2 -and $big.Count -eq 2
    }
    Test-Check 'changed AlecaFrame file re-imported; history records the drop in credits' { @($h2).Count -eq 2 -and (@($h2[0].changes.'cur:RegularCredits') -join ',') -eq '1000000,750000' }

    $imp = Invoke-TestRequest -Path '/api/account/import' -Method 'POST' -Headers $auth -Body (New-TestInventoryJson -Created '1500000000000')
    $acc2 = (Invoke-TestRequest -Path '/api/accounts' -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'JSON import adds a second account; current account unchanged' { $imp.Status -eq 200 -and @($acc2.accounts).Count -eq 2 -and $acc2.current -eq $key1 }
    Test-Check 'garbage import refused' { (Invoke-TestRequest -Path '/api/account/import' -Method 'POST' -Headers $auth -Body '{"hello":"world"}').Status -eq 400 }
    Test-Check 'inventory with no frames refused' { (Invoke-TestRequest -Path '/api/account/import' -Method 'POST' -Headers $auth -Body (New-TestInventoryJson -Created '1600000000000' -Suits 0)).Status -eq 400 }
    $shrink = Invoke-TestRequest -Path '/api/account/import' -Method 'POST' -Headers $auth -Body (New-TestInventoryJson -Stacks 5)
    Test-Check 'import where most resources vanish refused (keeps the snapshot)' { $shrink.Status -eq 400 -and $shrink.Body -match 'less than half' }
    Test-Check 'refused imports added no account' { @(((Invoke-TestRequest -Path '/api/accounts' -Headers $auth).Body | ConvertFrom-Json).accounts).Count -eq 2 }
    Test-Check 'account files: bad key refused' { (Invoke-TestRequest -Path '/api/account/file?key=abc&name=inventory.json' -Headers $auth).Status -eq 404 }
    Test-Check 'account files: only known file names' { (Invoke-TestRequest -Path "/api/account/file?key=$key1&name=accounts.json" -Headers $auth).Status -eq 404 }
    Test-Check 'rename an account' { (Invoke-TestRequest -Path '/api/account/rename' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","name":"Main"}')).Status -eq 200 -and ((Invoke-TestRequest -Path '/api/accounts' -Headers $auth).Body -match '"Main"') }
    Test-Check 'empty account name refused' { (Invoke-TestRequest -Path '/api/account/rename' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","name":"  "}')).Status -eq 400 }
    Test-Check 'switching to an unknown account refused' { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body ('{"account":"' + ('0' * 64) + '"}')).Status -eq 400 }
    $offOk = (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"alecaframe":"off"}').Status -eq 200
    Start-Sleep -Milliseconds 1100
    Set-TestAlecaFile -Json (New-TestInventoryJson -Credits 500000)
    Start-Sleep -Milliseconds 5000
    $h3 = ((Invoke-TestRequest -Path "/api/account/history?key=$key1" -Headers $auth).Body | ConvertFrom-Json).history
    Test-Check 'with AlecaFrame reading off, file changes are not imported' { $offOk -and @($h3).Count -eq 2 }
    Test-Check 'account endpoints need the token' { (Invoke-TestRequest -Path '/api/accounts').Status -eq 401 }

    # --- DE public profile (S4): by account id, no AlecaFrame and no game-memory read ---
    $impKey = ($imp.Body | ConvertFrom-Json).key
    $profReq = { param($json) Invoke-TestRequest -Path '/api/account/profile' -Method 'POST' -Headers $auth -Body $json }
    $prof = & $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa0016","platform":"pc"}'
    $profBody = $prof.Body | ConvertFrom-Json
    Test-Check 'DE profile lookup by account id returns the profile (MR and account key)' { $prof.Status -eq 200 -and $profBody.ok -and -not $profBody.cached -and $profBody.masteryRank -eq 16 -and $profBody.key -match '^[0-9a-f]{64}$' }
    Test-Check 'profile stored as its own source file, not an inventory' { (Test-Path (Join-Path $env:PANTHEON_HOME "accounts\$($profBody.key)\source-de-profile.json")) -and -not (Test-Path (Join-Path $env:PANTHEON_HOME "accounts\$($profBody.key)\inventory.json")) }
    $profFile = Get-Content (Join-Path $env:PANTHEON_HOME "accounts\$($profBody.key)\source-de-profile.json") -Raw
    Test-Check 'profile keeps provenance and the account id for refreshes' { $profFile -match '"source":"de-profile"' -and $profFile -match 'api\.warframe\.com/cdn/getProfileViewingData' -and $profFile -match '"platform":"pc"' -and $profFile -match '"playerId":"aaaaaaaaaaaaaaaaaaaa0016"' }
    Test-Check 'profile keeps display name, platform names and clan (name, tier)' { $profFile -match '"displayName":"MadeUpTenno"' -and $profFile -match '"platformNames":\["MadeUpConsoleName"\]' -and $profFile -match '"clan":\{"name":"Made Up Clan","tier":2' }
    Test-Check 'profile drops alliance, wishlist and the per-weapon lists' { $profFile -notmatch 'dddddddddddddddddddddddd' -and $profFile -notmatch 'Private/Wish' -and $profFile -notmatch '"kills"' }
    Test-Check 'profile keeps mastery rank, loadout, mastered items, standing, missions and number stats' { $profFile -match '"masteryRank":16' -and $profFile -match 'TestRifle' -and $profFile -match '"xp":450000' -and $profFile -match 'SteelMeridianSyndicate' -and $profFile -match '"completes":7' -and $profFile -match '"MissionsCompleted":4321' }
    Test-Check 'profile-only account appears in the list; current account unchanged' { $pl = (Invoke-TestRequest -Path '/api/accounts' -Headers $auth).Body | ConvertFrom-Json; @($pl.accounts | Where-Object { $_.key -eq $profBody.key }).Count -eq 1 -and $pl.current -eq $key1 }
    $match = (& $profReq '{"accountId":"AAAAAAAAAAAAAAAAAAAA0012"}').Body | ConvertFrom-Json
    Test-Check 'profile key matches the same account imported from JSON (id case and default platform accepted)' { $match.ok -and $match.key -eq $impKey }
    Test-Check 'a profile lookup on an existing account adds no inventory, keeps its snapshot' { Test-Path (Join-Path $env:PANTHEON_HOME "accounts\$impKey\inventory.json") }
    Test-Check 'an id that is not 24 hex characters is refused' { (& $profReq '{"accountId":"not-an-account-id"}').Status -eq 400 }
    Test-Check 'an unknown platform is refused' { (& $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa0016","platform":"dreamcast"}').Status -eq 400 }
    $empty = & $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa0000"}'
    Test-Check 'an empty answer is refused with the platform hint' { $empty.Status -eq 400 -and $empty.Body -match 'platform' }
    Test-Check 'an unknown account (404) is refused, not crashed' { (& $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa9999"}').Status -eq 400 }
    Test-Check 'an answer for a different account is refused' { $w = & $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa0bad"}'; $w.Status -eq 400 -and $w.Body -match 'different account' }
    $again = (& $profReq '{"accountId":"aaaaaaaaaaaaaaaaaaaa0016"}').Body | ConvertFrom-Json
    Test-Check 'a second lookup within the hour returns the stored copy without asking again' { $again.ok -and $again.cached -and $again.fetchedAt -eq $profBody.fetchedAt -and $again.nextAllowedAt -gt $again.fetchedAt }
    $byKey = (& $profReq ('{"key":"' + $profBody.key + '"}')).Body | ConvertFrom-Json
    Test-Check 'refresh by account key finds the stored id (and stays within the limits)' { $byKey.ok -and $byKey.cached -and $byKey.key -eq $profBody.key }
    Test-Check 'refresh of an account with no linked profile is refused' { (& $profReq ('{"key":"' + $key1 + '"}')).Status -eq 400 }
    Test-Check 'the profile endpoint needs the token' { (Invoke-TestRequest -Path '/api/account/profile' -Method 'POST' -Body '{"accountId":"aaaaaaaaaaaaaaaaaaaa0016"}').Status -eq 401 }
    Test-Check 'file-based profile tests made no outside request' { -not ((Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') -Raw) -match 'getProfileViewingData') }
    $rateFile = Join-Path $env:PANTHEON_HOME 'cache\profile-rate.json'
    Test-Check 'the lookup limits are kept without the raw account id' { (Test-Path $rateFile) -and ((Get-Content $rateFile -Raw) -notmatch 'aaaaaaaaaaaaaaaaaaaa00') }
    $pDir = Join-Path $env:PANTHEON_HOME "accounts\$($profBody.key)"
    $rawFiles = @(Get-ChildItem (Join-Path $pDir 'raw') -Filter 'de-profile-*.json' -ErrorAction SilentlyContinue)
    Test-Check 'the full pull is kept exactly as DE sent it (raw/de-profile-<ms>.json)' { $rawFiles.Count -eq 1 -and ([IO.File]::ReadAllText($rawFiles[0].FullName)) -eq ([IO.File]::ReadAllText((Join-Path $repoRoot 'tests\fixtures\profiles\aaaaaaaaaaaaaaaaaaaa0016.json'))) }
    Test-Check 'the per-weapon lists live only in the raw pull (no separate lists file)' { ([IO.File]::ReadAllText($rawFiles[0].FullName)) -match '"kills": 5' -and -not (Test-Path (Join-Path $pDir 'source-de-profile-lists.json')) }
    Test-Check 'the main profile is served by the account file route; the raw pull is not' { (Invoke-TestRequest -Path "/api/account/file?key=$($profBody.key)&name=source-de-profile.json" -Headers $auth).Status -eq 200 -and (Invoke-TestRequest -Path "/api/account/file?key=$($profBody.key)&name=raw" -Headers $auth).Status -eq 404 }

    # The limits, exercised directly with a clock (separate data folder): the hour, the gap, DE refusing.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Profile.psm1') -Force
    $pset = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'profile-limits') }
    $t0 = [long]10000000000
    $hr = [long]3600000
    $l1 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs $t0
    $l2 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs ($t0 + $hr / 2)
    $l3 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs ($t0 + $hr + 60000)
    Test-Check 'limits: within the hour the stored copy comes back; after it, a fresh lookup' { $l1.ok -and -not $l1.cached -and $l2.ok -and $l2.cached -and $l2.fetchedAt -eq $t0 -and $l3.ok -and -not $l3.cached -and $l3.fetchedAt -eq ($t0 + $hr + 60000) }
    $env:PANTHEON_PROFILE_GAP_MS = '120000'
    $l4 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0012' -NowMs ($t0 + $hr + 90000)
    $l5 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0012' -NowMs ($t0 + $hr + 60000 + 120000)
    $env:PANTHEON_PROFILE_GAP_MS = '0'
    Test-Check 'limits: a second account inside the 2-minute gap waits; after the gap it is read' { -not $l4.ok -and $l4.problem -match 'spaces lookups out' -and $l5.ok -and -not $l5.cached }
    $l6 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0429' -NowMs ($t0 + 3 * $hr)
    $l7 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0bad' -NowMs ($t0 + 5 * $hr)
    $l8 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs ($t0 + 5 * $hr)
    $l9 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs ($t0 + 9 * $hr + 1)
    Test-Check 'limits: DE refusing (429) pauses every lookup for 6 hours; stored copies still show' { -not $l6.ok -and $l6.status -eq 429 -and $l6.nextAllowedAt -eq ($t0 + 9 * $hr) -and -not $l7.ok -and $l7.problem -match 'recently refused' -and $l8.ok -and $l8.cached -and $l9.ok -and -not $l9.cached }
    $l10 = Import-PantheonProfile -Settings $pset -AccountId 'aaaaaaaaaaaaaaaaaaaa0016' -NowMs ($t0 + 11 * $hr)
    $keptRaw = @(Get-ChildItem (Join-Path $pset.DataRoot "accounts\$($l10.key)\raw") -Filter 'de-profile-*.json' | ForEach-Object { [long]$_.BaseName.Substring(11) } | Sort-Object)
    Test-Check 'raw pulls: only the newest 3 are kept' { $l10.ok -and $keptRaw.Count -eq 3 -and ($keptRaw -join ',') -eq ((($t0 + $hr + 60000), ($t0 + 9 * $hr + 1), ($t0 + 11 * $hr)) -join ',') }

    # --- Connect account by login (throwaway browser; cookies come from the override, no real browser) ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Connect.psm1') -Force
    Test-Check 'likely account id: a real-looking ObjectId is accepted, a year-2061 or non-hex one is not' { (Test-PantheonLikelyAccountId -Id '5a5a5a5aaaaaaaaaaaaa0002') -and -not (Test-PantheonLikelyAccountId -Id 'acbc7f58e5b27fb1d2fffff1') -and -not (Test-PantheonLikelyAccountId -Id 'nothex') }
    Test-Check 'user-info cookie: the id field wins over a clan id, and the value is never echoed back' { $u = ConvertFrom-PantheonUserInfoCookie -Value '%7B%22id%22%3A%225a5a5a5aaaaaaaaaaaaa0001%22%2C%22clanId%22%3A%22600000001111222233334444%22%7D'; $u.best -eq '5a5a5a5aaaaaaaaaaaaa0001' -and $u.candidates.Count -eq 2 }
    Test-Check 'user-info cookie: a plausible id is found even when the value is not JSON' { (ConvertFrom-PantheonUserInfoCookie -Value 'pid=5a5a5a5aAAAAAAAAAAAA0002;x=1').best -eq '5a5a5a5aaaaaaaaaaaaa0002' }
    Test-Check 'user-info cookie: no plausible account id means none is guessed' { $null -eq (ConvertFrom-PantheonUserInfoCookie -Value 'session=acbc7f58e5b27fb1d2fffff1').best }
    $cStart = Invoke-TestRequest -Path '/api/connect/start' -Method 'POST' -Headers $auth
    Test-Check 'connect start opens a session (no real browser under test) and makes the throwaway folder' { $cStart.Status -eq 200 -and (($cStart.Body | ConvertFrom-Json).ok) -and (Test-Path (Join-Path $env:PANTHEON_HOME 'connect-browser')) }
    $cFinish = (Invoke-TestRequest -Path '/api/connect/finish' -Method 'POST' -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'connect finish returns only the account id from the user-info cookie' { $cFinish.ok -and $cFinish.accountId -eq '5a5a5a5aaaaaaaaaaaaa0001' }
    Test-Check 'connect finish deletes the throwaway profile and never echoes the cookie' { -not (Test-Path (Join-Path $env:PANTHEON_HOME 'connect-browser')) -and ($cFinish | ConvertTo-Json) -notmatch 'MadeUpTenno' -and ($cFinish | ConvertTo-Json) -notmatch 'user-info' }
    Test-Check 'connect finish with no login open is refused' { (Invoke-TestRequest -Path '/api/connect/finish' -Method 'POST' -Headers $auth).Status -eq 400 }
    [void](Invoke-TestRequest -Path '/api/connect/start' -Method 'POST' -Headers $auth)
    $cCancel = Invoke-TestRequest -Path '/api/connect/cancel' -Method 'POST' -Headers $auth
    Test-Check 'connect cancel closes the session and deletes the throwaway profile' { $cCancel.Status -eq 200 -and -not (Test-Path (Join-Path $env:PANTHEON_HOME 'connect-browser')) }
    Test-Check 'the connect routes need the token' { (Invoke-TestRequest -Path '/api/connect/start' -Method 'POST').Status -eq 401 -and (Invoke-TestRequest -Path '/api/connect/finish' -Method 'POST').Status -eq 401 -and (Invoke-TestRequest -Path '/api/connect/cancel' -Method 'POST').Status -eq 401 }
    Test-Check 's57: connect: a DevTools call returns the answer alone (no task result left in the output: the cookies read as none, "not signed in"), and the user-info cookie as warframe.com sets it (user_id, URL-encoded JSON) gives the id' {
        $bare = @(Get-ChildItem (Join-Path $repoRoot 'helper') -Filter '*.psm1' | Select-String -Pattern '\.GetAwaiter\(\)\.GetResult\(\)' | Where-Object { $_.Line -notmatch '^\s*(\[void\]|\$\w+\s*=)' })
        $cookie = [Uri]::EscapeDataString('{"user_id":"5a5a5a5aaaaaaaaaaaaa0002","site_language":"en","display_name":"MadeUpTenno","mastery_rank":3,"game_platform":"pc"}')
        $bare.Count -eq 0 -and (ConvertFrom-PantheonUserInfoCookie -Value $cookie).best -eq '5a5a5a5aaaaaaaaaaaaa0002'
    }
    Test-Check 'connect: the throwaway browser is launched read-only of the user real browser (own user-data-dir, warframe.com only, in the module source)' { $src = Get-Content (Join-Path $repoRoot 'helper\Pantheon.Connect.psm1') -Raw; $src -match '--user-data-dir=' -and $src -match 'warframe\.com/user' -and $src -notmatch 'taskkill' }
    Test-Check 'browsers: the supported set is the Chromium ones, ranked, and never Firefox' { $names = Get-PantheonBrowserNames; $names -contains 'Google Chrome' -and $names -contains 'Microsoft Edge' -and $names -contains 'Brave' -and $names -contains 'Vivaldi' -and $names -contains 'Opera' -and $names -contains 'Chromium' -and -not ($names -contains 'Firefox') }
    Test-Check 'browser ranking: Chrome beats Edge beats Brave beats Opera when several are installed' { (Select-PantheonBrowserByName -Names @('Opera', 'Brave', 'Microsoft Edge', 'Google Chrome')).name -eq 'Google Chrome' -and (Select-PantheonBrowserByName -Names @('Opera', 'Brave', 'Microsoft Edge')).name -eq 'Microsoft Edge' -and (Select-PantheonBrowserByName -Names @('Opera', 'Brave')).name -eq 'Brave' -and (Select-PantheonBrowserByName -Names @('Opera', 'Vivaldi')).name -eq 'Vivaldi' }
    Test-Check 'browser ranking: an unsupported browser alone picks none' { $null -eq (Select-PantheonBrowserByName -Names @('Firefox', 'Safari')) }

    # --- Auto merge (baseline): each value chosen across sources, with provenance and conflicts ---
    $baseP = (Invoke-TestRequest -Path "/api/account/baseline?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'baseline: a profile-only account has no inventory but a mastery rank from the profile' { $baseP.hasInventory -eq $false -and $baseP.masteryRank.value -eq 16 -and $baseP.masteryRank.source -eq 'de-profile' }
    Test-Check 'baseline: the profile account carries equipped loadout and lifetime stats' { $baseP.equippedLoadout.value.primary -contains '/Test/Weapons/TestRifle' -and $baseP.lifetimeStats.value.MissionsCompleted -eq 4321 }
    Test-Check 'baseline: mastered-item count from the profile (2) for a profile-only account' { $baseP.masteredCount.value -eq 2 -and $baseP.masteredCount.source -eq 'de-profile' }
    $baseM = (Invoke-TestRequest -Path "/api/account/baseline?key=$impKey" -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'baseline: an account with an inventory and a profile gets the mastered count from both, agreeing' { $baseM.masteredCount.value -eq 1 -and @($baseM.sources).Count -eq 2 -and -not @($baseM.conflicts | Where-Object { $_.field -eq 'masteredCount' }).Count }
    $baseA = (Invoke-TestRequest -Path "/api/account/baseline?key=$key1" -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'baseline: the AlecaFrame account reports its inventory and an aleca-sourced mastery rank' { $baseA.hasInventory -eq $true -and $baseA.masteryRank.source -eq 'aleca' -and @($baseA.sources | Where-Object { $_.source -eq 'aleca' }).Count -eq 1 }
    Test-Check 'baseline: a bad key is refused (404)' { (Invoke-TestRequest -Path '/api/account/baseline?key=nope' -Headers $auth).Status -eq 404 }
    Test-Check 'baseline needs the token' { (Invoke-TestRequest -Path "/api/account/baseline?key=$key1").Status -eq 401 }

    # The merge rule, exercised directly (no HTTP): newer wins, a tie goes to the shorter chain, an older
    # short-chain reading never overrides a newer long-chain one, and a clash is flagged.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Merge.psm1') -Force
    $u8nb = New-Object System.Text.UTF8Encoding($false)
    $mkey = 'f0' * 32
    $mdir = Join-Path $env:PANTHEON_HOME "accounts\$mkey"
    New-Item -ItemType Directory -Path $mdir -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $mdir 'meta.json'), (@{ key = $mkey; source = 'json'; importedAt = 1000; mr = 12 } | ConvertTo-Json), $u8nb)
    function Set-TestProfileSource { param([long]$At, [int]$Mr)
        [IO.File]::WriteAllText((Join-Path $mdir 'source-de-profile.json'), (@{ source = 'de-profile'; endpoint = 'x'; fetchedAt = $At; masteryRank = $Mr; loadout = @{ suits = @('/Test/Powersuits/Alpha') }; stats = @{ MissionsCompleted = 5 } } | ConvertTo-Json -Depth 5), $u8nb) }
    $mset = [pscustomobject]@{ DataRoot = $env:PANTHEON_HOME }
    Set-TestProfileSource -At 2000 -Mr 20
    $bNewer = Get-PantheonAccountBaseline -Settings $mset -Key $mkey
    Test-Check 'merge rule: a newer profile reading wins the mastery rank and the clash is flagged' { $bNewer.masteryRank.value -eq 20 -and $bNewer.masteryRank.source -eq 'de-profile' -and @($bNewer.conflicts | Where-Object { $_.field -eq 'masteryRank' }).Count -eq 1 }
    Test-Check 'merge: no inventory file means hasInventory is false even with a meta' { $bNewer.hasInventory -eq $false }
    Set-TestProfileSource -At 500 -Mr 20
    $bOlder = Get-PantheonAccountBaseline -Settings $mset -Key $mkey
    Test-Check 'merge rule: an older short-chain reading does not override a newer long-chain one' { $bOlder.masteryRank.value -eq 12 -and $bOlder.masteryRank.source -eq 'json' }
    Set-TestProfileSource -At 1000 -Mr 20
    $bTie = Get-PantheonAccountBaseline -Settings $mset -Key $mkey
    Test-Check 'merge rule: an equally-new reading from the shorter chain wins the tie' { $bTie.masteryRank.value -eq 20 -and $bTie.masteryRank.source -eq 'de-profile' }
    Remove-Item -Recurse -Force $mdir -ErrorAction SilentlyContinue

    # --- EE.log (S3): play sessions, places, missions, trades; opt-in, read-only, made-up log ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.EeLog.psm1') -Force
    $eeText = [IO.File]::ReadAllText($env:PANTHEON_EELOG)
    $eeS = ConvertFrom-PantheonEeLog -Text $eeText
    # --- EE.log read fast (2026-12-15): a pattern is tried only on the lines that hold a word of one of its rules
    # (Get-PantheonEeMatches); -EveryLine is the old way, every rule on every line. Both must give the same. Made-up lines. ---
    $elJson = { param($x) if ($null -eq $x) { 'null' } else { $x | ConvertTo-Json -Depth 40 -Compress } }
    # the matches of a pattern (the readers' main one when none is given) in a text, found both ways; each match told as
    # "where it starts+how long it is" and the groups that took part
    $elWays = { param([string]$t, [string]$p) & (Get-Module Pantheon.EeLog) { param($t, $p)
            if (-not $p) { $p = $script:EeLineRx }
            $names = @(([regex]$p).GetGroupNames() | Where-Object { $_ -ne '0' })
            $tell = { param($ms) @(foreach ($m in $ms) { "$($m.Index)+$($m.Length)" + (($names | Where-Object { $m.Groups[$_].Success } | ForEach-Object { " $_=$($m.Groups[$_].Value)" }) -join '') }) -join ' | ' }
            [pscustomobject]@{ fast = (& $tell (Get-PantheonEeMatches -Text $t -Pattern $p)); slow = (& $tell (Get-PantheonEeMatches -Text $t -Pattern $p -EveryLine)) } } $t $p }
    # a pattern taken apart into its rules, and forgotten again (so that the count of patterns tried on every line stays the readers' own)
    $elRules = { param([string]$p) & (Get-Module Pantheon.EeLog) { param($p) $r = Get-PantheonEeRules -Pattern $p; $listed = $script:EeEveryLinePatterns.Contains($p); $why = [string]$script:EeEveryLineWhy[$p]; [void]$script:EeRules.Remove($p); $script:EeEveryLineWhy.Remove($p); while ($script:EeEveryLinePatterns.Contains($p)) { $script:EeEveryLinePatterns.Remove($p) }; [pscustomobject]@{ rules = $r; listed = $listed; why = $why } } $p }
    Test-Check 'EE.log read fast: the fixture gives the same session and the same extract as with every rule tried on every line (-EveryLine)' { $x = Get-PantheonEeEvidence -Text $eeText; $x.Length -gt 500 -and $x -ceq (Get-PantheonEeEvidence -Text $eeText -EveryLine) -and (& $elJson (ConvertFrom-PantheonEeLog -Text $eeText)) -ceq (& $elJson (ConvertFrom-PantheonEeLog -Text $eeText -EveryLine)) -and @((ConvertFrom-PantheonEeLog -Text $eeText -EveryLine).activities).Count -eq 7 }
    Test-Check 'EE.log read fast: the extract read back, and the same log with CR LF line ends, give the same session both ways' { $x = Get-PantheonEeEvidence -Text $eeText; $crlf = ($eeText -replace "`r`n", "`n") -replace "`n", "`r`n"; (& $elJson (ConvertFrom-PantheonEeLog -Text $x)) -ceq (& $elJson (ConvertFrom-PantheonEeLog -Text $x -EveryLine)) -and (& $elJson (ConvertFrom-PantheonEeLog -Text $crlf)) -ceq (& $elJson (ConvertFrom-PantheonEeLog -Text $crlf -EveryLine)) -and (Get-PantheonEeEvidence -Text $crlf) -ceq (Get-PantheonEeEvidence -Text $crlf -EveryLine) -and @((ConvertFrom-PantheonEeLog -Text $crlf).activities).Count -eq 7 }
    Test-Check 'EE.log read fast: the trades and the purchases read on their own (as the live companion does) are the same both ways' { $t1 = @(ConvertFrom-PantheonEeTrades -Text $eeText -StartMs 0); $t2 = @(ConvertFrom-PantheonEeTrades -Text $eeText -StartMs 0 -EveryLine); $t1.Count -eq 2 -and (& $elJson $t1) -ceq (& $elJson $t2) -and (& $elJson @(ConvertFrom-PantheonEePurchases -Text $eeText -StartMs 0)) -ceq (& $elJson @(ConvertFrom-PantheonEePurchases -Text $eeText -StartMs 0 -EveryLine)) }
    Test-Check 'EE.log read fast: every pattern the readers use could be taken apart into rules with a word each (none had to be tried on every line)' { $r = & (Get-Module Pantheon.EeLog) { [pscustomobject]@{ seen = @($script:EeRules.Keys).Count; unread = @($script:EeRules.Keys | Where-Object { $null -eq $script:EeRules[$_] }).Count; slow = $script:EeEveryLinePatterns.Count; why = @($script:EeEveryLineWhy.Keys | ForEach-Object { $script:EeEveryLineWhy[$_] + ' in ' + $_.Substring(0, [Math]::Min(60, $_.Length)) }); main = (Get-PantheonEeRules -Pattern $script:EeLineRx) } }; if ($r.slow -or $r.unread) { throw ('tried on every line: ' + ($r.why -join '; ')) }; $r.seen -ge 7 -and $r.main.alts.Count -gt 40 -and $r.main.altWords.Count -eq $r.main.alts.Count -and @($r.main.altWords | Where-Object { @($_).Count -lt 1 }).Count -eq 0 -and @($r.main.words) -ccontains 'OnAgentCreated /Npc/' -and @($r.main.words | Where-Object { $_.Length -lt 3 }).Count -eq 0 -and $r.main.gap -eq 'one' }
    $elEdge = "`n   `n`n  20.000 Sys [Info]: squadCount=3`n" +                       # empty lines and white space before the time
        "30.000 Script [Info]: squadCount=2 EndOfMatch.lua: Mission Failed`n" +      # two rules' words on one line: the pattern's earlier rule wins
        "35.000 Sys [Info]: Mission name: squadCount=7 here`n" +                    # an earlier rule's word without that rule, a later rule matches
        "40.000 Sys [Info]: squadCount=none`n" +                                    # the word, but not the rule
        "x 50.000 Sys [Info]: squadCount=4`n" +                                     # the time is not the first thing on the line
        "60.000 Sys [Info]: squadCount=5"                                           # the last line, cut off
    Test-Check 'EE.log read fast: empty lines before a time (the match starts at the first of them), two rules'' words on one line (the earlier rule wins; an earlier rule''s word alone does not hide a later rule), a word without its rule, a time not first on its line, a cut-off last line: the same matches both ways' { $w = & $elWays $elEdge; $w.fast -ceq $w.slow -and @($w.slow -split ' \| ').Count -eq 4 -and $w.slow -match '^0\+\d+ 1=20\.000 squad=3 \| \d+\+\d+ 1=30\.000 outcome=Failed \| \d+\+\d+ 1=35\.000 squad=7 \| \d+\+\d+ 1=60\.000 squad=5$' }
    $elGap = "7.5`nScript [Info]: EndOfMatch.lua: Mission Succeeded`n"
    Test-Check 'EE.log read fast: a time on a line of its own with the rule''s text on the next line (line feed only) is a match both ways; with CR LF it is none, both ways; a line inside a match is not tried again, and a match does not start before the last one ended' { $d = & $elWays "10.000 Script [Info]: MissionIntro.lua: MissionName: Made Up Place`n`n`n20.000 Sys [Info]: squadCount=2`n"; $a = & $elWays $elGap; $b = & $elWays ($elGap -replace "`n", "`r`n"); $c = & $elWays "12.500`n13.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n14.000 Sys [Info]: squadCount=2`n"; $a.fast -ceq $a.slow -and $a.slow -match '^0\+\d+ 1=7\.5 outcome=Succeeded$' -and $b.fast -ceq $b.slow -and $b.slow -eq '' -and $c.fast -ceq $c.slow -and $c.slow -match '^0\+\d+ 1=12\.500 outcome=Succeeded \| \d+\+\d+ 1=14\.000 squad=2$' -and $d.fast -ceq $d.slow -and $d.slow -match '^0\+\d+ 1=10\.000 intro=Made Up Place \| \d+\+\d+ 1=20\.000 squad=2$' }
    Test-Check 'EE.log read fast: white space after the time that runs over line ends (the conquest line) is followed both ways' { $p = & (Get-Module Pantheon.EeLog) { @($script:EeRules.Keys | Where-Object { $_ -match 'ConquestSetup' })[0] }; $w = & $elWays "100.000`r`n `r`n   Script [Info]: ConquestSetup.lua: Selected weapon buffs for player MadeUpTenno (seed: 7): BuffOne BuffTwo`r`n200.000 `n`nScript [Info]: ConquestSetup.lua: Selected weapon buffs for player MadeUpTenno (seed: 8): BuffThree`n" $p; [bool]$p -and $w.fast -ceq $w.slow -and $w.slow -match '^0\+\d+ 1=100\.000 2=BuffOne BuffTwo \| \d+\+\d+ 1=200\.000 2=BuffThree$' }
    Test-Check 'EE.log read fast: a rule''s word is fixed text every match of it must hold: not text that may be left out, the shortest of several ways counts, nothing after a step that can take in a line end' {
        $r = (& $elRules '(?m)^\s*(\d+\.\d+)\s(?:.*?(?:Maybe )?Needed: (?<a>\d+)|.*?Either(?: this| that) way|.*?(?:One thing|Other thing) x|.*?Near\s+Far away text|.*?Dotted\.name: +(?<b>\w+))').rules
        $r.alts.Count -eq 5 -and (@($r.words) -join '|') -ceq 'Needed: |Either|One thing|Other thing|Near|Dotted.name:' -and (@($r.altWords | ForEach-Object { @($_) -join '+' }) -join ' ') -eq '0 1 2+3 4 5' -and $r.gap -eq 'one' -and ($r.head + ($r.alts -join '|') + $r.tail) -ceq '(?m)^\s*(\d+\.\d+)\s(?:.*?(?:Maybe )?Needed: (?<a>\d+)|.*?Either(?: this| that) way|.*?(?:One thing|Other thing) x|.*?Near\s+Far away text|.*?Dotted\.name: +(?<b>\w+))' }
    Test-Check 'EE.log read fast: a pattern that has a rule without a word, or is written in a way the rule reader does not know (a word boundary, a group told by its number among several rules), is tried on every line, with the same matches, and is listed' {
        $line = "20.000 Sys [Info]: squadCount=3`n"
        $all = foreach ($p in '(?m)^\s*(\d+\.\d+)\s(?:[^"]+squadCount=(?<squad>\d+)|.*?never (?<x>there))', '(?m)^\s*(\d+\.\d+)\s(?:.*?\bsquadCount=(?<squad>\d+)|.*?never (?<x>there))', '(?m)^\s*(\d+\.\d+)\s(?:.*?squadCount=(\d+)|.*?never (?<x>there))', '(?im)^\s*(\d+\.\d+)\s(?:.*?squadcount=(?<squad>\d+)|.*?never (?<x>there))') {
            $w = & $elWays $line $p; $r = & $elRules $p
            ($w.fast -ceq $w.slow -and $w.slow -match '^0\+\d+ 1=20\.000 (squad|2)=3$' -and $null -eq $r.rules -and $r.listed -and $r.why.Length -gt 5)
        }
        @($all | Where-Object { $_ }).Count -eq 4 }
    $eeStart = [DateTimeOffset]::new(2026, 11, 23, 5, 34, 41, [TimeSpan]::Zero).ToUnixTimeMilliseconds()
    Test-Check 'EE.log: the session start comes from the log''s UTC clock, the login name and build are read' { $eeS.startedAt -eq $eeStart -and $eeS.displayName -eq 'MadeUpTenno' -and $eeS.build -eq '2026.10.28.09.54' -and ($eeS.endedAt - $eeS.startedAt) -eq 1260000 }
    Test-Check 'EE.log: one activity per place gone to; a diorama load stays in the orbiter' { (($eeS.activities | ForEach-Object { $_.kind }) -join ',') -eq 'orbiter,mission,orbiter,hub,orbiter,mission,orbiter' -and @($eeS.activities[0].levels).Count -eq 2 }
    Test-Check 'EE.log: a mission keeps its name, planet, node, type, time there and time in the mission' { $m = $eeS.activities[1]; $m.name -eq 'Hydron' -and $m.planet -eq 'Sedna' -and $m.node -eq 'SolNode177' -and $m.missionType -eq 'MT_DEFENSE' -and $m.durationMs -eq 620000 -and $m.inMissionMs -eq 605000 -and @($eeS.missions).Count -eq 2 }
    Test-Check 'EE.log: the nested settings block gives faction, rule set, reward deck and enemy levels' { $m = $eeS.activities[1]; $m.faction -eq 'FC_GRINEER' -and $m.gameRules -match 'MadeUpGameRules' -and $m.rewardDeck -match 'MadeUpDefenseRewards' -and $m.minEnemyLevel -eq 34 -and $m.maxEnemyLevel -eq 38 -and $m.info.location -eq 'SolNode177' }
    Test-Check 'EE.log: a normal mission is marked not Steel Path; places that are not missions get no answer' { $eeS.activities[1].steelPath -eq $false -and @($eeS.activities[1].steelPathEvidence).Count -eq 0 -and $null -eq $eeS.activities[3].steelPath -and $null -eq $eeS.activities[0].steelPath }
    Test-Check 'EE.log: Steel Path is told by the name suffix, the _Hard node and the level auras; the node is kept without _Hard' { $sp = $eeS.activities[5]; $sp.steelPath -eq $true -and (@($sp.steelPathEvidence) -join ',') -eq 'mission name,node,level auras' -and $sp.node -eq 'SolNode63' -and $sp.name -eq 'Mantle' -and $sp.planet -eq 'Earth' -and $sp.minEnemyLevel -eq 102 -and $sp.tier -eq 1 }
    Test-Check 'EE.log: the faction comes from the enemy spec when the settings have none' { $eeS.activities[5].faction -eq 'Grineer' -and $eeS.activities[5].rewardDeck -match 'CaptureMissionRewardsA' }
    Test-Check 'EE.log: end of mission gives the outcome, credits reward and standing (first figure only)' { $m = $eeS.activities[1]; $m.outcome -eq 'succeeded' -and $m.creditsReward -eq 9000 -and $m.standingXp -eq 300 -and $eeS.activities[5].creditsReward -eq 2200 }
    Test-Check 'EE.log: what was used: each slot''s item id (lower case) and the XP it gained' { $u = @($eeS.activities[1].used); $u.Count -eq 2 -and $u[0].slot -eq 'SUIT_SLOT' -and $u[0].itemId -eq 'aaaaaaaaaaaaaaaaaaaa1001' -and $u[0].xp -eq 5000 -and $u[1].itemId -eq 'aaaaaaaaaaaaaaaaaaaa1002' -and @($eeS.activities[5].used)[1].slot -eq 'SPECIAL_A_SLOT' }
    Test-Check 'EE.log: squad size: solo stays 1, a squadmate joining makes 2; no name is kept' { $eeS.activities[1].squadMax -eq 2 -and $eeS.activities[5].squadMax -eq 2 -and $eeS.activities[0].squadMax -eq 1 -and ($eeS | ConvertTo-Json -Depth 8) -notmatch 'SquadMateName' }
    Test-Check 'EE.log: a hub keeps its name, planet and hub; screens used are counted per place' { $h = $eeS.activities[3]; $h.name -eq 'Maroo''s Bazaar' -and $h.planet -eq 'Mars' -and $h.hub -eq 'MarsHUB' -and ($eeS.activities[1].screens | Where-Object { $_.name -eq 'ProjectionRewardChoice' }).count -eq 1 }
    Test-Check 'EE.log: inventory refreshes from DE are timed' { @($eeS.inventoryRefreshes).Count -eq 2 -and $eeS.inventoryRefreshes[1] -eq ($eeStart + 740000) }
    Test-Check 'EE.log: trades keep items, counts, platinum and outcome' { $t1 = $eeS.trades[0]; $t2 = $eeS.trades[1]; $t1.outcome -eq 'done' -and $t1.platinumGot -eq 25 -and $t1.platinumGave -eq 0 -and ($t1.gave | Where-Object { $_.name -eq 'Lith A1 Relic' }).count -eq 2 -and $t2.outcome -eq 'failed' -and $t2.platinumGave -eq 10 -and ($t2.got | Where-Object { $_.name -eq 'Neurodes' }).count -eq 5 }
    # s58: the trade cases other tools' parsers handle (planning note 38): copies added up, Credits as a currency,
    # platform glyphs dropped, a rank in brackets, a cancelled trade. A made-up log; the glyphs are built in code.
    $g = [string][char]0xE000; $gm = [string][char]0x00EE + [char]0x0080 + [char]0x0080
    $tLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade? You are offering`n" +
        "Arcane Energize (Rank 5)`nVitus Essence x 2`nVitus Essence`n$g$g`nCredits x 4000`nand will receive from Trader$g the following:`n" +
        "Platinum x 45`n, leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)`n" +
        "15.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!, leftItem=/Menu/Confirm_Item_Ok)`n" +
        "20.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade? You are offering`n" +
        "Primed Flow (R10)$gm`nAyatan Anasa Sculpture (A)`nand will receive from Trader2 the following:`nPlatinum x 100`n, leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)`n" +
        "25.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was cancelled, leftItem=/Menu/Confirm_Item_Ok)`n"
    $tS = ConvertFrom-PantheonEeLog -Text $tLog
    $tA = $tS.trades[0]; $tB = $tS.trades[1]
    Test-Check 'EE.log trades: copies of one item on several lines are added up; a glyph-only line is no item' { $v = @($tA.gave | Where-Object { $_.name -eq 'Vitus Essence' }); $v.Length -eq 1 -and $v[0]['count'] -eq 3 -and @($tA.gave).Length -eq 2 }
    Test-Check 'EE.log trades: Credits are a currency, not an item; platinum still counts' { $tA.creditsGave -eq 4000 -and $tA.creditsGot -eq 0 -and $tA.platinumGot -eq 45 -and -not ($tA.gave | Where-Object { $_.name -match 'Credits' }) }
    Test-Check 'EE.log trades: a rank in brackets is read off the name; brackets without a number stay in it' { $e = @($tA.gave | Where-Object { $_.name -eq 'Arcane Energize' })[0]; $p = @($tB.gave | Where-Object { $_.name -eq 'Primed Flow' })[0]; $e['rank'] -eq 5 -and $p['rank'] -eq 10 -and @($tB.gave | Where-Object { $_.name -eq 'Ayatan Anasa Sculpture (A)' }).Length -eq 1 }
    Test-Check 'EE.log trades: platform glyphs (and their latin-1 form) are dropped; a cancelled trade is cancelled and moves nothing' { $names = @(@($tA.gave) + @($tB.gave) | ForEach-Object { $_['name'] }); $names.Length -eq 4 -and @($names | Where-Object { $_ -notmatch '^[\x20-\x7E]+$' }).Length -eq 0 -and $tA.outcome -eq 'done' -and $tB.outcome -eq 'cancelled' }
    # 2026-12-12: a trade as the owner's log writes it (the name made up): "offering:", a blank line, the rank as
    # "(UNCOMMON RANK 0)", the dialog closed by ", title= leftItem="; who it was with is kept. The live reader stops
    # keeping lines once the question ends.
    $rLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "30.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade? You are offering:`n" +
        "Platinum x 10`n`nand will receive from SomeTrader the following:`nSensate Strike (UNCOMMON RANK 0), title= leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)`n" +
        "35.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!, title= leftItem=/Menu/Confirm_Item_Ok)`n"
    $rT = @((ConvertFrom-PantheonEeLog -Text $rLog).trades)
    Test-Check 'EE.log trades (2026-12-12): the real format is read, with who it was with' { $rT.Length -eq 1 -and $rT[0].outcome -eq 'done' -and $rT[0]['with'] -eq 'SomeTrader' -and $rT[0].platinumGave -eq 10 -and @($rT[0].gave).Length -eq 0 -and @($rT[0].got).Length -eq 1 -and $rT[0].got[0]['name'] -eq 'Sensate Strike' -and $rT[0].got[0]['rank'] -eq 0 }
    # s58: the menu's "Abort" ends a mission as aborted; leaving a hub the same way ("Abort: in hub", as on the
    # owner's log) does not; an outcome already written wins; the evidence extract keeps the line. A made-up log.
    $abLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "12.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)`n" +
        "110.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerGalleonDefense/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0`n" +
        "115.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED`n" +
        "300.000 Script [Info]: TopMenu.lua: Abort: (1)`n" +
        "300.000 Net [Info]: GameRulesImpl - changing state from SS_STARTED to SS_ENDING`n" +
        "300.000 Net [Info]: GameRulesImpl - changing state from SS_ENDING to SS_ENDED`n" +
        "310.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "400.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Maroo's Bazaar (Mars)`n" +
        "410.000 Sys [Info]: /Lotus/Levels/Proc/Hub/RelayStationHubMain/MadeUpRelay.lp(4294967295) finished loading resources, connect mode=0`n" +
        "500.000 Script [Info]: TopMenu.lua: Abort: in hub (1)`n" +
        "510.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "600.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Mantle (Earth)`n" +
        "610.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerForestCaptureCaves/MadeUpCave.lp(4294967295) finished loading resources, connect mode=0`n" +
        "700.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "705.000 Script [Info]: TopMenu.lua: Abort: (1)`n" +
        "710.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n"
    $abS = ConvertFrom-PantheonEeLog -Text $abLog
    $abKinds = ($abS.activities | ForEach-Object { $_.kind }) -join ','
    $abHub = @($abS.activities | Where-Object { $_.kind -eq 'hub' })[0]
    Test-Check 'EE.log: the menu''s Abort makes a mission aborted; "Abort: in hub" leaves a hub without an outcome; a written outcome wins' {
        $abKinds -eq 'orbiter,mission,orbiter,hub,orbiter,mission,orbiter' -and $abS.missions[0].outcome -eq 'aborted' -and $abS.missions[0].outcomeAt -gt $abS.missions[0].startedAt -and
            $null -eq $abHub.outcome -and $abS.missions[1].outcome -eq 'succeeded' -and (Get-PantheonEeEvidence -Text $abLog) -match 'TopMenu\.lua: Abort: \(1\)'
    }
    # (s59, plan 43) The Descendia's checkpoints: each "CommitInventoryCheckpointToDB" line with its time, floor and the
    # run's Steel Path flag; kept by the evidence extract; a checkpoint with no Descendia run before it has no flag.
    $cpLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "50.000 Sys [Info]: CommitInventoryCheckpointToDB(1, 2, 0)`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Descend (Tau) - THE STEEL PATH`n" +
        "100.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {""difficulty"":1,""name"":""SolNode253_Hard""} with MissionInfo:`n" +
        "110.000 Sys [Info]: /Lotus/Levels/DevilTower/SpawnLobby.level(4294967295) finished loading resources, connect mode=0`n" +
        "110.500 Sys [Info]: for mission MT_DESCENT with location SolNode253`n" +
        "300.000 Sys [Info]: CommitInventoryCheckpointToDB(1, 3, 0)`n" +
        "600.000 Sys [Info]: CommitInventoryCheckpointToDB(1, 6, 0)`n"
    $cpS = ConvertFrom-PantheonEeLog -Text $cpLog
    $cpR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $cpLog)
    $cp0 = [DateTimeOffset]::new(2026, 11, 23, 5, 34, 41, [TimeSpan]::Zero).ToUnixTimeMilliseconds()
    Test-Check 'EE.log (plan 43): the Descendia''s checkpoints are read with their time, floor and Steel Path, and survive the evidence extract' {
        $c = @($cpS.checkpoints); $r = @($cpR.checkpoints)
        $c.Count -eq 3 -and $null -eq $c[0].steelPath -and $c[1].floor -eq 3 -and $c[1].steelPath -eq $true -and $c[2].floor -eq 6 -and $c[2].at -eq ($cp0 + 600000) -and $c[2].a -eq 1 -and
            $r.Count -eq 3 -and $r[2].floor -eq 6 -and $r[2].steelPath -eq $true -and @($cpS.activities | Where-Object { $_.kind -eq 'mission' }).Count -eq 1
    }
    # (s59) Purchases from vendors: the item a purchase window showed, confirmed and followed by the purchased screen
    # (or a pack's card reveal); a window closed unconfirmed is no purchase; one confirmed and never finished is
    # 'unconfirmed'; the vendor is the last conversation option or shop list before it; the extract keeps them.
    $buyLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/CircleOfHell/BrowseCosmetics`n" +
        "10.100 Sys [Info]: Created /Lotus/Interface/GenericVendor.swf`n" +
        "20.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Types/Items/Test/TestArena`n" +
        "21.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n" +
        "21.200 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n" +
        "30.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Upgrades/Mods/Test/LookedAtMod`n" +
        "40.000 Sys [Info]: Resloader 0x00000264CF2B7F00 (/Lotus/Syndicates/RedVeilManifest) starting`n" +
        "41.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Types/BoosterPacks/RandomSyndicateProjectionPack`n" +
        "42.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n" +
        "42.300 Sys [Info]: Created /Lotus/Interface/DialogWithCards.swf`n" +
        "43.000 Script [Info]: DialogWithCards.lua: Dialog::SendResult(Yes)`n" +
        "43.100 Sys [Info]: Created /Lotus/Interface/DialogWithCards.swf`n" +
        "44.000 Script [Info]: DialogWithCards.lua: Dialog::SendResult(Yes)`n" +
        "44.100 Sys [Info]: Created /Lotus/Interface/DialogWithCards.swf`n" +
        "45.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/1999/TestViewWeapons`n" +
        "46.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Purchase Test Blade for Live Heartcell x 10?, title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)`n" +
        "47.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n" +
        "47.200 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n" +
        "50.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Types/Items/Test/NeverFinished`n" +
        "51.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n"
    $buyS = ConvertFrom-PantheonEeLog -Text $buyLog
    $buyR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $buyLog)
    Test-Check 'EE.log (s59): purchases from vendors: finished, packs counted by their card reveals, a priced purchase question, unconfirmed; a window closed without buying is none; the extract keeps them' {
        $b = @($buyS.purchases); $r = @($buyR.purchases)
        $q = @($b | Where-Object { $_.name -eq 'Test Blade' }); $rq = @($r | Where-Object { $_.name -eq 'Test Blade' })
        $b.Count -eq 4 -and $b[0].count -eq 1 -and $b[1].count -eq 3 -and $r[1].count -eq 3 -and
            $q.Count -eq 1 -and $q[0].priceAmount -eq 10 -and $q[0].priceCurrency -eq 'Live Heartcell' -and $q[0].via -eq '/Lotus/Language/1999/TestViewWeapons' -and $q[0].outcome -eq 'done' -and $q[0].item -eq $null -and
            $rq.Count -eq 1 -and $rq[0].priceAmount -eq 10 -and
            $b[3].item -match 'NeverFinished$' -and $b[3].outcome -eq 'unconfirmed' -and $r.Count -eq 4 -and $b[0].item -eq '/Lotus/StoreItems/Types/Items/Test/TestArena' -and $b[0].outcome -eq 'done' -and $b[0].via -eq '/Lotus/Language/CircleOfHell/BrowseCosmetics' -and $b[0].at -eq ($cp0 + 21200) -and
            $b[1].item -match 'RandomSyndicateProjectionPack$' -and $b[1].outcome -eq 'done' -and $b[1].via -eq '/Lotus/Syndicates/RedVeilManifest' -and
            -not ($b | Where-Object { $_.item -match 'LookedAtMod' }) -and $r[1].via -eq '/Lotus/Syndicates/RedVeilManifest' -and $r[3].outcome -eq 'unconfirmed'
    }
    # (s59, parser 15) As at the Tau vendors (2026-12-09): an item looked at in one shop and not bought, then two bought
    # at the next vendor, whose items are under /Lotus/Types/StoreItems/ and whose option is written in words.
    $tauBuyLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/TauHighMoon/HubVendorDesc`n" +
        "10.100 Sys [Info]: Created /Lotus/Interface/GenericVendor.swf`n" +
        "12.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Upgrades/CosmeticEnhancers/Offensive/TestLookedAt`n" +
        "20.000 Script [Info]: GenericVendor.lua: Queuing new transmission: DOutroNoSale0390Test`n" +
        "30.000 Script [Info]: Conversation.lua: Conversation option selected: Trade for Test Alliance Cards`n" +
        "31.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/Types/StoreItems/Packages/Tasks/TauFornax/TestTaskA`n" +
        "32.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n" +
        "32.100 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n" +
        "36.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/Types/StoreItems/Packages/Tasks/TauFornax/TestTaskB`n" +
        "37.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n" +
        "37.100 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf`n"
    $tauBuyS = ConvertFrom-PantheonEeLog -Text $tauBuyLog
    $tauBuyR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $tauBuyLog)
    Test-Check 'EE.log (s59, parser 15): an item looked at and not bought is no purchase, even when the next vendor''s purchase follows; items under /Lotus/Types/StoreItems/ are seen; an option written in words names the vendor; the extract keeps them' {
        $b = @($tauBuyS.purchases); $r = @($tauBuyR.purchases)
        $b.Count -eq 2 -and ($b[0].item -replace '.*/', '') -eq 'TestTaskA' -and ($b[1].item -replace '.*/', '') -eq 'TestTaskB' -and $b[0].outcome -eq 'done' -and $b[1].outcome -eq 'done' -and
            $b[0].via -eq 'Trade for Test Alliance Cards' -and -not ($b | Where-Object { $_.item -match 'TestLookedAt' }) -and $r.Count -eq 2 -and $r[1].via -eq 'Trade for Test Alliance Cards'
    }
    # (s59, parser 16) A Ringway ride between Fornax hubs, as the game writes it: the ride and the next hub load with no
    # destination, then the hub's town line. Each hub is a stay of its own; the second one's name comes from a later
    # direct visit; a town line for the same hub (a direct visit) splits nothing.
    $ringLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Test Docks (FORNAX) (TestDocksHub1)`n" +
        "10.100 Script [Info]: ThemedSquadOverlay.lua: Mission name: Test Docks (FORNAX)`n" +
        "10.200 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(4294967295) finished loading resources, connect mode=0`n" +
        "13.000 Game [Info]: Init town game rules - hub level name: TestDocksHub1_HUB`n" +
        "14.000 Sys [Info]: LotusHub HMSG_JOIN: channel=TESTDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=TestDocksHub1`n" +
        "200.000 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToJunkyardRingway/AN2A.lp(255) finished loading resources, connect mode=0`n" +
        "270.000 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/APAA.lp(4294967295) finished loading resources, connect mode=0`n" +
        "280.000 Game [Info]: Init town game rules - hub level name: TestJunkyardHub2_HUB`n" +
        "281.000 Sys [Info]: LotusHub HMSG_JOIN: channel=TESTJUNKYARDHUB2_AS_EN_2, hubIndex=2, localId=378, location=TestJunkyardHub2`n" +
        "400.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeA1.lp(4294967295) finished loading resources, connect mode=0`n" +
        "500.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Test Junkyard (FORNAX) (TestJunkyardHub2)`n" +
        "500.100 Script [Info]: ThemedSquadOverlay.lua: Mission name: Test Junkyard (FORNAX)`n" +
        "500.200 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/APAA.lp(4294967295) finished loading resources, connect mode=0`n" +
        "503.000 Game [Info]: Init town game rules - hub level name: TestJunkyardHub2_HUB`n" +
        "600.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeA1.lp(4294967295) finished loading resources, connect mode=0`n"
    $ringS = ConvertFrom-PantheonEeLog -Text $ringLog
    $ringR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $ringLog)
    Test-Check 'EE.log (s59, parser 16): a Ringway ride between Fornax hubs ends the stay and starts the next hub''s, named from the rest of the log; a direct visit splits nothing; the extract does the same' {
        $ok = $true
        foreach ($set in @($ringS, $ringR)) {
            $h = @($set.activities | Where-Object { $_.family -eq 'hub' })
            $ok = $ok -and $h.Count -eq 3 -and $h[0].node -eq 'TestDocksHub1' -and $h[0].hub -eq 'TestDocksHub1' -and $h[0].name -eq 'Test Docks' -and
                $h[1].node -eq 'TestJunkyardHub2' -and $h[1].hub -eq 'TestJunkyardHub2' -and $h[1].name -eq 'Test Junkyard' -and $h[1].planet -eq 'FORNAX' -and $h[1].viaRingway -eq $true -and
                $h[1].level -match 'JunkyardHub' -and -not (@($h[0].levels) -match 'JunkyardHub/') -and [int]($h[0].durationMs / 1000) -eq 270 -and $h[2].name -eq 'Test Junkyard' -and -not $h[2].viaRingway
        }
        $ok
    }
    # (2026-12-15, parser 21) Missions that begin in a hub, as the game writes them on Fornax (shapes from the owner's
    # logs of 2026-12-13 to 15; the nodes are made up). A job: the pick in the hub, the door, the level, then "Host
    # entering plains with MissionInfo:" and the settings, standing at each reward stop and again after the end. A
    # drive on the Ringway: no pick, the road's level, its settings, the next hub, "SyndicateXP base for mission: 0".
    # The second drive comes after a mission was picked at the board and not entered; the third starts three seconds
    # after the second ends.
    $hubLog = @'
0.400 Sys [Diag]: Current time: Tue Nov 24 08:00:00 2026 [UTC: Tue Nov 24 15:00:00 2026]
5.000 Sys [Info]: Logged in MadeUpTenno
10.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
20.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Manifold 90-BF (FORNAX) (FornaxDocksHub1)
20.100 Script [Info]: ThemedSquadOverlay.lua: Mission name: Manifold 90-BF (FORNAX)
20.200 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(4294967295) finished loading resources, connect mode=0
23.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
23.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
23.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
24.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
50.000 Script [Info]: ThemedSquadOverlay.lua: Pending mission: TestNode22_Hard
50.001 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=SPY (FORNAX) - Made Up Job (TestNode22)
90.000 Script [Info]: EidolonMP.lua: Hub missionTestNode22_Hard
97.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoSpy/MadeUp.lp(255) finished loading resources (client)
97.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoSpy/MadeUp.lp(255) finished loading resources, connect mode=1
99.000 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_INTEL
    faction=FC_TAU_SENTIENT
    gameRules=/Lotus/Types/GameRules/LotusTauMafiaGameRules
    difficulty=1
    location=TestNode22
    minEnemyLevel=200
    maxEnemyLevel=205
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura,
        /Lotus/Upgrades/Mods/DirectorMods/HardModeEnemyLevelAura
    }
    tier=1
}

99.100 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TestNode22
99.300 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
150.000 Sys [Info]: SyndicateXP base for mission: 100
300.000 Sys [Info]: SyndicateXP base for mission: 2500
400.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources (client)
400.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources, connect mode=0
400.500 Script [Info]: EndOfMatch.lua: Mission Succeeded
400.510 Sys [Info]: SyndicateXP base for mission: 9832
400.600 Sys [Info]: SyndicateXP base for mission: 9832
401.000 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 7900
402.000 Game [Info]: Init town game rules - hub level name: FornaxCasinoHub_HUB
402.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub
402.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
403.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXCASINOHUB_AS_EN_1, hubIndex=1, localId=300, location=FornaxCasinoHub
500.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToJunkyardRingway/MadeUp.lp(255) finished loading resources (client)
500.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToJunkyardRingway/MadeUp.lp(255) finished loading resources, connect mode=1
500.500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    gameRules=/Lotus/Types/GameRules/LotusTauMafiaGameRules
    difficulty=1
    location=TestNode7
    minEnemyLevel=170
    maxEnemyLevel=175
    hubLevelTag=TauHighwayMission
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura,
        /Lotus/Upgrades/Mods/DirectorMods/HardModeEnemyLevelAura
    }
    tier=1
}

500.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode7
500.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
520.000 AI [Info]: OnAgentCreated /Npc/MadeUpVehiculystAgent12 Live 3 Spawned 4 Ticking 3 Paused 0
521.000 AI [Info]: OnAgentCreated /Npc/MadeUpVehiculystAgent13 Live 4 Spawned 5 Ticking 4 Paused 0
570.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/MadeUp.lp(255) finished loading resources (client)
570.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/MadeUp.lp(255) finished loading resources, connect mode=0
570.200 Sys [Info]: SyndicateXP base for mission: 0
578.000 Game [Info]: Init town game rules - hub level name: FornaxJunkyardHub2_HUB
578.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxJunkyardHub2
578.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
579.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXJUNKYARDHUB2_AS_EN_2, hubIndex=2, localId=378, location=FornaxJunkyardHub2
600.000 Script [Info]: ThemedSquadOverlay.lua: Pending mission: TestNode16_Hard
600.001 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=A Walk Not Taken (FORNAX) - THE STEEL PATH (TestNode16)
605.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: A Walk Not Taken (FORNAX) - THE STEEL PATH
620.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardToDocksRingway/MadeUp.lp(255) finished loading resources (client)
620.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardToDocksRingway/MadeUp.lp(255) finished loading resources, connect mode=1
620.500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode11
    minEnemyLevel=170
    maxEnemyLevel=175
    hubLevelTag=TauHighwayMission
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
    tier=1
}

620.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode11
620.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
700.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources (client)
700.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources, connect mode=0
700.200 Sys [Info]: SyndicateXP base for mission: 0
708.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
708.001 Script [Info]: EndOfMatch.lua: EndOfMatch.lua: GiveMissionRewards. success=true
709.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
709.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
709.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
710.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
712.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRingway/MadeUp.lp(255) finished loading resources (client)
712.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRingway/MadeUp.lp(255) finished loading resources, connect mode=1
712.500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode8
    minEnemyLevel=170
    maxEnemyLevel=175
    hubLevelTag=TauHighwayMission
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
    tier=1
}

712.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode8
712.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
790.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources (client)
790.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources, connect mode=0
790.200 Sys [Info]: SyndicateXP base for mission: 0
798.000 Game [Info]: Init town game rules - hub level name: FornaxCasinoHub_HUB
798.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub
798.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
799.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXCASINOHUB_AS_EN_1, hubIndex=1, localId=300, location=FornaxCasinoHub
850.000 Script [Info]: ThemedSquadOverlay.lua: Pending mission: TestNode23
850.001 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Racket (FORNAX) - Another Job (TestNode23)
880.000 Script [Info]: EidolonMP.lua: Hub missionTestNode23
887.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToDocksRacket/MadeUp.lp(255) finished loading resources (client)
887.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToDocksRacket/MadeUp.lp(255) finished loading resources, connect mode=1
889.000 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_RACKET
    faction=FC_TAU_SENTIENT
    location=TestNode23
    minEnemyLevel=70
    maxEnemyLevel=75
    tier=1
}

889.100 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RACKET with location TestNode23
889.300 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
950.000 Sys [Info]: SyndicateXP base for mission: 40
1000.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources (client)
1000.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources, connect mode=0
1000.500 Script [Info]: EndOfMatch.lua: Mission Succeeded
1000.510 Sys [Info]: SyndicateXP base for mission: 52
1002.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
1002.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
1002.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
1003.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
1100.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    $hubSets = @((ConvertFrom-PantheonEeLog -Text $hubLog), (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $hubLog)))
    # the same log as an extract kept from before parser 21 had it: no settings of hub starts
    $hubOldLog = [regex]::Replace($hubLog, '(?m)^[^\r\n]*Host entering plains with MissionInfo:[ \t]*\r?\ninfo=\{[\s\S]*?\n\}\r?\n', '')
    $hubOld = ConvertFrom-PantheonEeLog -Text $hubOldLog
    $hubSec = { param($x) [int][math]::Round(([long]$x - [long]$hubSets[0].startedAt) / 1000) }
    Test-Check 'EE.log (2026-12-15, parser 21): a mission started from a hub takes the settings the game writes once its level has loaded ("Host entering plains"): Steel Path by its level auras, faction and enemy levels; a job without the auras is a normal run; a drive takes its own; the extract keeps them' {
        $ok = $true
        foreach ($set in $hubSets) {
            $j = @($set.missions | Where-Object { $_.missionType -ne 'MT_HIGHWAY' }); $d = @($set.missions | Where-Object { $_.missionType -eq 'MT_HIGHWAY' })
            $ok = $ok -and $j.Count -eq 2 -and $j[0].node -eq 'TestNode22' -and $j[0].name -eq 'SPY' -and $j[0].mode -eq 'Made Up Job' -and $j[0].missionType -eq 'MT_INTEL' -and
                $j[0].steelPath -eq $true -and (@($j[0].steelPathEvidence) -join '+') -eq 'level auras' -and $j[0].faction -eq 'FC_TAU_SENTIENT' -and $j[0].minEnemyLevel -eq 200 -and $j[0].maxEnemyLevel -eq 205 -and $j[0].tier -eq 1 -and
                $j[1].node -eq 'TestNode23' -and $j[1].steelPath -eq $false -and @($j[1].steelPathEvidence).Count -eq 0 -and $j[1].minEnemyLevel -eq 70 -and $j[1].faction -eq 'FC_TAU_SENTIENT' -and
                $d.Count -eq 3 -and -not ($d | Where-Object { $_.steelPath -ne $true -or $_.minEnemyLevel -ne 170 -or $_.faction -ne 'FC_TAU_SENTIENT' })
        }
        $ok -and ([regex]::Matches((Get-PantheonEeEvidence -Text $hubLog), 'Host entering plains with MissionInfo:\ninfo=\{')).Count -eq 5
    }
    Test-Check 'EE.log (2026-12-15, parser 21): a mission''s standing is the last figure the game wrote for it, the one after its end too (parser 20 kept the first: 100 where the mission made 9,832)' {
        $ok = $true
        foreach ($set in $hubSets) {
            $j = @($set.missions | Where-Object { $_.missionType -ne 'MT_HIGHWAY' })
            $ok = $ok -and $j[0].standingXp -eq 9832 -and $j[0].creditsReward -eq 7900 -and $j[0].outcome -eq 'succeeded' -and $j[1].standingXp -eq 52 -and
                -not ($set.activities | Where-Object { $_.kind -eq 'hub' -and $null -ne $_.standingXp })
        }
        $ok
    }
    Test-Check 'EE.log (2026-12-15, parser 21): a drive on the Ringway is a mission of its own, from its road''s load to the next hub, named after its two hubs; the hubs around it stay hubs; a mission picked and not entered gives it neither its name nor its node; the extract does the same' {
        $ok = $true
        foreach ($set in $hubSets) {
            $d = @($set.missions | Where-Object { $_.missionType -eq 'MT_HIGHWAY' }); $h = @($set.activities | Where-Object { $_.family -eq 'hub' })
            $ok = $ok -and @($set.missions).Count -eq 5 -and @($set.activities).Count -eq 13 -and $d.Count -eq 3 -and
                -not ($d | Where-Object { $_.kind -ne 'mission' -or $_.mode -or $_.planet -ne 'FORNAX' -or $_.level -notmatch 'Ringway' -or $_.standingXp -ne 0 -or @($_.levels).Count -ne 1 }) -and
                $d[0].name -eq 'Lastbloom Lounge to Elder Rustgarden' -and $d[0].node -eq 'TestNode7' -and (& $hubSec $d[0].startedAt) -eq 500 -and (& $hubSec $d[0].endedAt) -eq 578 -and $d[0].outcome -eq $null -and
                ($d[0].enemies.Values | Measure-Object -Sum).Sum -eq 2 -and
                $d[1].name -eq 'Elder Rustgarden to Manifold 90-BF' -and $d[1].node -eq 'TestNode11' -and (& $hubSec $d[1].startedAt) -eq 620 -and (& $hubSec $d[1].endedAt) -eq 709 -and $d[1].outcome -eq 'succeeded' -and
                (@($d[1].steelPathEvidence) -join '+') -eq 'level auras' -and
                $d[2].name -eq 'Manifold 90-BF to Lastbloom Lounge' -and $d[2].node -eq 'TestNode8' -and (& $hubSec $d[2].startedAt) -eq 712 -and (& $hubSec $d[2].endedAt) -eq 798 -and
                $h.Count -eq 6 -and -not ($h | Where-Object { $_.kind -ne 'hub' -or $_.missionType -or $_.steelPath -ne $null }) -and
                ($h | ForEach-Object { $_.name }) -join '|' -eq 'Manifold 90-BF|Lastbloom Lounge|Elder Rustgarden|Manifold 90-BF|Lastbloom Lounge|Manifold 90-BF' -and
                (& $hubSec $h[1].endedAt) -eq 500 -and (& $hubSec $h[2].startedAt) -eq 578 -and $h[2].viaRingway -eq $true -and $h[2].level -match 'JunkyardHub' -and (& $hubSec $h[3].startedAt) -eq 709 -and (& $hubSec $h[3].endedAt) -eq 712 -and
                $h[3].viaRingway -eq $true -and $h[4].viaRingway -eq $true -and -not $h[1].viaRingway -and -not $h[5].viaRingway
        }
        $ok
    }
    Test-Check 'EE.log (2026-12-15, parser 21): an extract kept from before (no settings of hub starts) reads to the same places with the same names, standing and outcomes; a mission whose start was not read has no Steel Path answer, where parser 20 said a normal run' {
        $a = @($hubSets[0].activities); $b = @($hubOld.activities); $same = ($a.Count -eq $b.Count)
        for ($i = 0; $same -and $i -lt $a.Count; $i++) {
            foreach ($f in 'kind', 'family', 'startedAt', 'endedAt', 'name', 'planet', 'node', 'missionType', 'mode', 'outcome', 'standingXp', 'creditsReward', 'level') { if ([string]$a[$i][$f] -ne [string]$b[$i][$f]) { $same = $false } }
        }
        $m = @($hubOld.missions)
        $hubOldLog -notmatch 'entering plains' -and $same -and $m.Count -eq 5 -and -not ($m | Where-Object { $null -ne $_.steelPath -or $_.faction -or $null -ne $_.minEnemyLevel -or $_.info })
    }
    # The same kind of log for what has NOT been seen and is only kept from doing harm: a drive that comes out in
    # the hub it left, a road whose level is not named after its hubs, and a squad member's line ("Client entering
    # plains" [?]), which may give settings to a mission that is there and never begins one.
    $hubLog2 = @'
0.400 Sys [Diag]: Current time: Tue Nov 24 08:00:00 2026 [UTC: Tue Nov 24 15:00:00 2026]
5.000 Sys [Info]: Logged in MadeUpTenno
10.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
20.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Manifold 90-BF (FORNAX) (FornaxDocksHub1)
20.100 Script [Info]: ThemedSquadOverlay.lua: Mission name: Manifold 90-BF (FORNAX)
20.200 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(4294967295) finished loading resources, connect mode=0
23.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
23.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
23.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
24.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
100.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRingway/MadeUp.lp(255) finished loading resources (client)
100.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRingway/MadeUp.lp(255) finished loading resources, connect mode=1
100.500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode8
    minEnemyLevel=170
    maxEnemyLevel=175
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
}

100.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode8
100.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
130.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources (client)
130.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources, connect mode=0
130.200 Sys [Info]: SyndicateXP base for mission: 0
138.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
138.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
138.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
139.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
200.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/MadeUpRoad/MadeUp.lp(255) finished loading resources (client)
200.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/MadeUpRoad/MadeUp.lp(255) finished loading resources, connect mode=1
200.500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode9
    minEnemyLevel=70
    maxEnemyLevel=75
}

200.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode9
200.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
270.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/MadeUp.lp(255) finished loading resources (client)
270.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardHub/MadeUp.lp(255) finished loading resources, connect mode=0
270.200 Sys [Info]: SyndicateXP base for mission: 0
278.000 Game [Info]: Init town game rules - hub level name: FornaxJunkyardHub2_HUB
278.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxJunkyardHub2
278.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
279.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXJUNKYARDHUB2_AS_EN_2, hubIndex=2, localId=378, location=FornaxJunkyardHub2
300.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardToCasinoRingway/MadeUp.lp(255) finished loading resources (client)
300.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/JunkyardToCasinoRingway/MadeUp.lp(255) finished loading resources, connect mode=1
300.500 Script [Info]: EidolonMP.lua: Client entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode10
    minEnemyLevel=170
    maxEnemyLevel=175
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
}

300.510 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TestNode10
300.800 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
370.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources (client)
370.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources, connect mode=0
370.200 Sys [Info]: SyndicateXP base for mission: 0
378.000 Game [Info]: Init town game rules - hub level name: FornaxCasinoHub_HUB
378.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub
378.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
379.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXCASINOHUB_AS_EN_1, hubIndex=1, localId=300, location=FornaxCasinoHub
450.001 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=SPY (FORNAX) - Made Up Job (TestNode22)
497.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToDocksSpy/MadeUp.lp(255) finished loading resources (client)
497.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoToDocksSpy/MadeUp.lp(255) finished loading resources, connect mode=1
499.000 Script [Info]: EidolonMP.lua: Client entering plains with MissionInfo:
info={
    missionType=MT_INTEL
    faction=FC_TAU_SENTIENT
    location=TestNode22
    minEnemyLevel=200
    maxEnemyLevel=205
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
}

499.100 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TestNode22
499.300 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
600.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources (client)
600.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksHub/APQA.lp(255) finished loading resources, connect mode=0
600.500 Script [Info]: EndOfMatch.lua: Mission Succeeded
600.510 Sys [Info]: SyndicateXP base for mission: 700
602.000 Game [Info]: Init town game rules - hub level name: FornaxDocksHub1_HUB
602.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1
602.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
603.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXDOCKSHUB1_AS_EN_4, hubIndex=4, localId=256, location=FornaxDocksHub1
620.000 Script [Info]: EidolonMP.lua: Client entering plains with MissionInfo:
info={
    missionType=MT_HIGHWAY
    faction=FC_TAU_SENTIENT
    location=TestNode11
    minEnemyLevel=70
    maxEnemyLevel=75
}

650.001 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Racket (FORNAX) - Another Job (TestNode23)
687.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRacket/MadeUp.lp(255) finished loading resources (client)
687.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoRacket/MadeUp.lp(255) finished loading resources, connect mode=1
689.000 Script [Info]: EidolonMP.lua: Client entering plains with MissionInfo:
info={
    missionType=MT_RACKET
    faction=FC_TAU_SENTIENT
    location=TestNode99
    minEnemyLevel=70
    maxEnemyLevel=75
}

689.100 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RACKET with location TestNode23
689.300 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
800.000 Game [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources (client)
800.001 Sys [Info]: /Lotus/Levels/Proc/TauFornax/CasinoHub/MadeUp.lp(255) finished loading resources, connect mode=0
800.500 Script [Info]: EndOfMatch.lua: Mission Succeeded
802.000 Game [Info]: Init town game rules - hub level name: FornaxCasinoHub_HUB
802.010 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub
802.200 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
803.000 Sys [Info]: LotusHub HMSG_JOIN: channel=FORNAXCASINOHUB_AS_EN_1, hubIndex=1, localId=300, location=FornaxCasinoHub
850.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ANY with location MadeUpHideaway
900.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    $hubSets2 = @((ConvertFrom-PantheonEeLog -Text $hubLog2), (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $hubLog2)))
    Test-Check 'EE.log (2026-12-15, parser 21): a drive is named after its road, even when it comes out in the hub it left; after the stay before it and the stay after it when the road''s level names no hubs' {
        $ok = $true
        foreach ($set in $hubSets2) {
            $m = @($set.missions | Where-Object { $_.missionType -ne 'MT_ANY' }); $t0 = [long]$set.startedAt
            $ok = $ok -and $m.Count -eq 5 -and
                $m[0].name -eq 'Manifold 90-BF to Lastbloom Lounge' -and $m[0].node -eq 'TestNode8' -and $m[0].planet -eq 'FORNAX' -and [int](($m[0].endedAt - $t0) / 1000) -eq 138 -and
                $m[1].name -eq 'Manifold 90-BF to Elder Rustgarden' -and $m[1].node -eq 'TestNode9' -and $m[1].planet -eq 'FORNAX' -and [int](($m[1].startedAt - $t0) / 1000) -eq 200
        }
        $ok
    }
    Test-Check 'EE.log (2026-12-15, parser 21): a squad member''s line ("Client entering plains" [?] not seen) begins no place, not even in a hub with a drive''s settings: they wait for the drive''s own line and are dropped when none comes, go to a job that is there, and are left out when they are for another place; the extract keeps who wrote the line' {
        $ok = $true
        foreach ($set in $hubSets2) {
            $m = @($set.missions | Where-Object { $_.missionType -ne 'MT_ANY' }); $t0 = [long]$set.startedAt
            $ok = $ok -and $m.Count -eq 5 -and $m[0].steelPath -eq $true -and $m[1].steelPath -eq $false -and $m[1].minEnemyLevel -eq 70 -and
                $m[2].name -eq 'Elder Rustgarden to Lastbloom Lounge' -and $m[2].node -eq 'TestNode10' -and [int](($m[2].startedAt - $t0) / 1000) -eq 300 -and $m[2].steelPath -eq $true -and $m[2].minEnemyLevel -eq 170 -and $m[2].standingXp -eq 0 -and
                $m[3].node -eq 'TestNode22' -and $m[3].mode -eq 'Made Up Job' -and $m[3].steelPath -eq $true -and $m[3].minEnemyLevel -eq 200 -and $m[3].standingXp -eq 700 -and
                $m[4].node -eq 'TestNode23' -and $m[4].missionType -eq 'MT_RACKET' -and $null -eq $m[4].steelPath -and -not $m[4].faction -and -not $m[4].info -and $m[4].outcome -eq 'succeeded'
        }
        $ev2 = Get-PantheonEeEvidence -Text $hubLog2
        $ok -and ([regex]::Matches($ev2, 'Client entering plains with MissionInfo:\ninfo=\{')).Count -eq 4 -and ([regex]::Matches($ev2, 'Host entering plains with MissionInfo:\ninfo=\{')).Count -eq 2
    }
    Test-Check 'EE.log (2026-12-15, parser 21): only a drive begins in a hub''s stay: a quest''s "for mission MT_ANY", written into the stay, does not cut the stay in two (tried for every type, a quest played in a hub was cut so)' {
        $ok = $true
        foreach ($set in $hubSets2) {
            $t0 = [long]$set.startedAt; $stays = @($set.activities | Where-Object { $_.family -eq 'hub' })
            $ok = $ok -and @($set.activities).Count -eq 13 -and $stays.Count -eq 6 -and -not ($stays | Select-Object -First 5 | Where-Object { $_.kind -ne 'hub' -or $_.missionType }) -and
                $stays[5].missionType -eq 'MT_ANY' -and [int](($stays[5].startedAt - $t0) / 1000) -eq 802 -and [int](($stays[5].endedAt - $t0) / 1000) -eq 900
        }
        $ok
    }
    # (2026-12-12, parser 18) Every creature a mission makes, by type, kept on the mission and its record; the extract keeps them.
    $spLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Racket (FORNAX) - Easy Come, Easy Go (TauNode121)`n" +
        "11.000 Sys [Info]: /Lotus/Levels/Proc/TauFornax/MadeUpRacket.lp(4294967295) finished loading resources, connect mode=0`n" +
        "12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RACKET with location TauNode121`n" +
        "20.000 AI [Info]: OnAgentCreated /Npc/TscSoldatoAgent12 Live 3 Spawned 4 Ticking 3 Paused 0`n" +
        "21.000 AI [Info]: OnAgentCreated /Npc/TscSoldatoAgent13 Live 4 Spawned 5 Ticking 4 Paused 0`n" +
        "22.000 AI [Info]: OnAgentCreated /Npc/TscEsoptrolystAgentB Live 5 Spawned 6 Ticking 5 Paused 0`n" +
        "23.000 AI [Info]: OnAgentCreated /Npc/MesaPrimeTMWAgent453 Live 6 Spawned 7 Ticking 6 Paused 0`n" +
        "24.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #5, attempt #1, spawnTable[5]): L133 Hyekka Master EXIMUS`n" +
        "24.001 AI [Info]: OnAgentCreated /Npc/CatMaster140 Live 7 Spawned 8 Ticking 7 Paused 0`n" +
        "25.000 AI [Info]: OnAgentCreated /Npc/KuvaLichFemaleAAgent38 Live 8 Spawned 9 Ticking 8 Paused 0`n" +
        "25.001 Script [Info]: SetupNemesis.lua: ally encounter`n" +
        "26.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor setup started...`n" +
        "27.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor destroyed with id 2`n" +
        "300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "400.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeA1.lp(4294967295) finished loading resources, connect mode=0`n"
    $spS = ConvertFrom-PantheonEeLog -Text $spLog; $spR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $spLog)
    Test-Check 'EE.log (2026-12-12, parsers 18-20): the creatures a mission makes by type (a lettered type with its letter, a Prime too, a converted Lich apart), a Defense''s own names, Eximus and levels, and Kuva siphons, on the mission and its record; the extract keeps them' {
        $ok = $true
        foreach ($set in @($spS, $spR)) { $m = @($set.missions)[0]; $ok = $ok -and @($set.missions).Count -eq 1 -and $m['enemies']['TscSoldato'] -eq 2 -and $m['enemies']['TscEsoptrolystB'] -eq 1 -and $m['enemies']['MesaPrimeTMW'] -eq 1 -and $m['enemies']['AllyNemesis'] -eq 1 -and $m['enemies'].Count -eq 5 -and
            $m['enemyInfo']['CatMaster']['name'] -eq 'Hyekka Master' -and $m['enemyInfo']['CatMaster']['eximus'] -eq 1 -and $m['enemyInfo']['CatMaster']['levelMax'] -eq 133 -and $m['siphons']['started'] -eq 1 -and $m['siphons']['lost'] -eq 1 }
        $rec = & (Get-Module Pantheon.EeLog) { param($x) ConvertTo-PantheonMissionRecord -Session $x -Activity @($x.missions)[0] } $spS
        $ok -and $rec.enemies['TscSoldato'] -eq 2 -and $rec.enemyInfo['CatMaster']['name'] -eq 'Hyekka Master' -and $rec.siphons['started'] -eq 1 }
    # (s59, parser 17) Back in a Fornax hub after a mission: the log never names the hub (it is named only when picked on
    # the star chart), so the Tau table names it; the hub's "for mission MT_PVP" is not kept as its mission type.
    $backLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "10.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Racket (FORNAX) - Easy Come, Easy Go (TauNode121)`n" +
        "11.000 Sys [Info]: /Lotus/Levels/Proc/TauFornax/MadeUpRacket.lp(4294967295) finished loading resources, connect mode=0`n" +
        "12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RACKET with location TauNode121`n" +
        "300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "300.100 Script [Info]: EndOfMatch.lua: EndOfMatch.lua: GiveMissionRewards. success=true`n" +
        "301.000 Game [Info]: Init town game rules - hub level name: FornaxCasinoHub_HUB`n" +
        "302.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub`n" +
        "400.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeA1.lp(4294967295) finished loading resources, connect mode=0`n"
    $backS = ConvertFrom-PantheonEeLog -Text $backLog
    $backR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $backLog)
    Test-Check 'EE.log (s59, parser 17): a Fornax hub returned to after a mission is named from the Tau hub table and keeps no MT_PVP; the extract does the same' {
        $ok = $true
        foreach ($set in @($backS, $backR)) {
            $h = @($set.activities | Where-Object { $_.kind -eq 'hub' })
            $ok = $ok -and $h.Count -eq 1 -and $h[0].name -eq 'Lastbloom Lounge' -and $h[0].planet -eq 'FORNAX' -and $null -eq $h[0].missionType -and
                @($set.missions).Count -eq 1 -and $set.missions[0].missionType -eq 'MT_RACKET'
        }
        $ok
    }
    # (s59) A Recall (MT_TAU_WAR): its objectives in order with their times and the Prime that came in during one, the
    # Focus upgrades, the finale's rounds and their Primes; the extract keeps them without the player's name.
    $tauLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "50.000 Sys [Info]: Logged in TestTenno`n" +
        "100.000 Script [Info]: TauBattleMission.lua: MasterInit!`n" +
        "101.000 Script [Info]: TauBattleMission.lua: ModeState = TIMER_START (TauMission)`n" +
        "102.000 Script [Info]: TauBattleMission.lua: Objective started: /Layer4/Layer23/SupplyBeaconObjective0`n" +
        "120.000 AI [Info]: OnAgentCreated /Npc/CalibanPrimeTMWAgent206 Live 28 Spawned 156`n" +
        "150.000 Script [Info]: TauBattleMission.lua: Objective Complete`n" +
        "150.100 Script [Info]: TauBattleMission.lua: NetVar FocusUpgradesRewarded set to 1`n" +
        "150.200 Script [Info]: TauBattleMission.lua: Added focus upgrade /Lotus/Upgrades/Tau/TauBattleZenurikUpgrade to TennoAvatar1 of SomePlayer`n" +
        "153.000 Script [Info]: TauBattleMission.lua: Objective started: /Layer2/Layer16/ExterminateObjective1`n" +
        "160.000 Script [Info]: TauBattleMission.lua: ModeState = DEFEAT_PRIME (TauMission)`n" +
        "200.000 Script [Info]: TauBattleMission.lua: Objective Complete`n" +
        "200.100 Script [Info]: TauBattleMission.lua: NetVar FocusUpgradesRewarded set to 2`n" +
        "203.000 Script [Info]: TauBattleMission.lua: Objective started: /Layer4/Layer17/DefenseObjective0`n" +
        "220.000 Script [Info]: TauBattleMission.lua: ModeState = TIMER_EXPIRED (TauMission)`n" +
        "220.000 Script [Info]: LiminalBossArenaScript.lua: TauBattleMissionFinale, selected boss battle tag: PrimeWarframeArenaLogic`n" +
        "225.000 Script [Info]: PrimeWarframeArenaScript.lua: New Arena State:  ROUND 1 STARTING`n" +
        "225.100 AI [Info]: OnAgentCreated /Npc/AshPrimeBossAgent945 Live 5`n" +
        "226.000 AI [Info]: OnAgentCreated /Npc/AshPrimeBladestormCloneAgent946 Live 6`n" +
        "250.000 Script [Info]: PrimeWarframeArenaScript.lua: New Arena State:  ROUND 1 ENDING`n" +
        "252.000 Script [Info]: PrimeWarframeArenaScript.lua: New Arena State:  FINAL ROUND STARTING`n" +
        "252.100 AI [Info]: OnAgentCreated /Npc/AshPrimeBossAgent988 Live 4`n" +
        "252.200 AI [Info]: OnAgentCreated /Npc/VoltPrimeBossAgent993 Live 9`n" +
        "290.000 Script [Info]: PrimeWarframeArenaScript.lua: New Arena State:  FINAL ROUND ENDING`n" +
        "293.000 Script [Info]: PrimeWarframeArenaScript.lua: New Arena State:  ENCOUNTER COMPLETE`n" +
        "293.100 Script [Info]: TauBattleMission.lua: ModeState = COMPLETED (TauMission)`n"
    $tauS = ConvertFrom-PantheonEeLog -Text $tauLog
    $tauEv = Get-PantheonEeEvidence -Text $tauLog
    $tauR = ConvertFrom-PantheonEeLog -Text $tauEv
    Test-Check 'EE.log (s59): a Recall''s objectives with their times and Primes, Focus upgrades and the finale''s rounds; the extract keeps them without the player''s name; the session keeps the player''s name' {
        $ok = $true
        foreach ($x in @($tauS, $tauR)) {
            $r = @($x.recalls)
            if ($r.Count -ne 1) { $ok = $false; continue }
            $o = @($r[0].objectives); $f = $r[0].finale; $rd = @($f.rounds)
            $ok = $ok -and $o.Count -eq 3 -and $o[0].kind -eq 'SupplyBeacon' -and ($o[0].doneAt - $o[0].startedAt) -eq 48000 -and @($o[0].primes)[0] -eq 'CalibanPrime' -and
                $o[1].kind -eq 'Exterminate' -and $null -eq $o[2].doneAt -and $r[0].focusUpgrades -eq 2 -and $r[0].upgrade -eq '/Lotus/Upgrades/Tau/TauBattleZenurikUpgrade' -and
                @($r[0].primeFights).Count -eq 1 -and ($r[0].timerEndAt - $r[0].timerStartAt) -eq 119000 -and $f.tag -eq 'PrimeWarframeArenaLogic' -and $null -ne $f.completeAt -and
                $rd.Count -eq 2 -and $rd[0].name -eq 'ROUND 1' -and (@($rd[0].bosses) -join ',') -eq 'AshPrime' -and $rd[1].name -eq 'FINAL ROUND' -and (@($rd[1].bosses) -join ',') -eq 'AshPrime,VoltPrime' -and $null -ne $r[0].completedAt
        }
        # (0.1.32 let the Primes overwrite the player's name, so a session with a Recall matched no account)
        $ok -and $tauEv -notmatch 'SomePlayer' -and $tauS.displayName -eq 'TestTenno'
    }
    # (s59) A session 0.1.32 saved under a Prime's name (the Primes overwrote the player's) takes, when read again from
    # its extract, the name the other sessions agree on; with two players on the PC, none.
    $tnSettings = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'tauname') }
    $tnBad = ConvertFrom-PantheonEeLog -Text $tauLog; $tnBad.displayName = 'VoltPrime'; $tnBad.parserVersion = 11
    $tnGood = ConvertFrom-PantheonEeLog -Text ("0.436 Sys [Diag]: Current time: Tue Nov 24 22:34:41 2026 [UTC: Wed Nov 25 05:34:41 2026]`n50.000 Sys [Info]: Logged in TestTenno`n")
    $tnSave = { param($s, $text) & (Get-Module Pantheon.EeLog) { param($st, $s, $ev) Save-PantheonEeSession -Settings $st -Session $s -ReadAt 5 -Evidence $ev } $tnSettings $s (Get-PantheonEeEvidence -Text $text) }
    & $tnSave $tnBad $tauLog; & $tnSave $tnGood "0.436 Sys [Diag]: Current time: Tue Nov 24 22:34:41 2026 [UTC: Wed Nov 25 05:34:41 2026]`n"
    $tnN = Update-PantheonEeReread -Settings $tnSettings
    $tnRe = Get-Content (Join-Path $tnSettings.DataRoot ('eelog\sessions\' + $tnBad.startedAt + '.json')) -Raw | ConvertFrom-Json
    Test-Check 'EE.log (s59): a session saved under one of its own Primes'' names is read again with the player''s name the other sessions agree on' {
        $tnN -eq 1 -and $tnRe.displayName -eq 'TestTenno' -and @($tnRe.recalls).Count -eq 1 -and $tnGood.displayName -eq 'TestTenno' }
    # (s59) A bounty: the job chosen at the board, each stage with its kind, when it was given, when its fight began and
    # ended, its bonus and the standing after it; laid on the open-world mission; the extract keeps it all.
    $jobLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "50.000 Sys [Info]: Logged in TestTenno`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Fortuna (Venus) - TEST BOUNTY (NARMER)`n" +
        "100.001 Script [Info]: ThemedSquadOverlay.lua: Active jobId set to /Lotus/Types/Gameplay/Venus/Jobs/Narmer/NarmerVenusCullJobAssassinate_6_SolarisUnitedHub1_6b195fc60000000000000033`n" +
        "108.000 Sys [Info]: /Lotus/Levels/Proc/TheNewWar/PartTwo/PostWarVenusLandscape/TestLevel.lp(255) finished loading resources, connect mode=1`n" +
        "110.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_LANDSCAPE with location SolNode129`n" +
        "111.000 Net [Info]: GameRulesImpl - changing state from SS_X to SS_STARTED`n" +
        "115.000 Script [Info]: EidolonMissions.lua: EidolonMissions.lua - Starting job TEST BOUNTY (NARMER)`n" +
        "120.000 Script [Info]: EidolonMissions.lua: EidolonMissions.lua -- /Lotus/Types/Gameplay/Venus/Encounters/Narmer/NarmerDynamicDroneDefense Job primed @ /Layer255/Hint11`n" +
        "121.000 AI [Info]: ENCMGR: Encounter /Lotus/Types/Gameplay/Venus/Encounters/DynamicRace started at /Layer255/Hint15 at pos [(15, 0, -32, 0)]`n" +
        "125.000 AI [Info]: ENCMGR: Encounter /Lotus/Types/Gameplay/Venus/Encounters/Narmer/NarmerDynamicDroneDefense started at /DynamicRandomEncounterHint4 at pos[(-25, 40, -295, 0)], parent hint : /Layer255/Hint11`n" +
        "245.000 AI [Info]: ENCMGR: PrimedMission status change on hint /DynamicRandomEncounterHint4 to status ES_SUCCEEDED`n" +
        "245.010 Script [Info]: EidolonMissions.lua: QualifiedForBountyBonus = true`n" +
        "245.020 Sys [Info]: SyndicateXP base for mission: 163`n" +
        "250.000 Script [Info]: EidolonMissions.lua: EidolonMissions.lua -- /Lotus/Types/Gameplay/Venus/Encounters/Narmer/NarmerDynamicExterminate Job primed @ /Layer255/Hint0`n" +
        "258.000 AI [Info]: ENCMGR: Encounter /Lotus/Types/Gameplay/Venus/Encounters/Narmer/NarmerDynamicExterminate started at /DynamicRandomEncounterHint9 at pos[(270, 49, 408, 0)], parent hint : /Layer255/Hint0`n" +
        "280.000 AI [Info]: ENCMGR: PrimedMission status change on hint /DynamicRandomEncounterHint9 to status ES_FAILED`n" +
        "280.010 Script [Info]: EidolonMissions.lua: QualifiedForBountyBonus = false`n" +
        "300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "300.010 Sys [Info]: SyndicateXP base for mission: 170`n" +
        "300.020 Sys [Info]: SyndicateXP base for mission: 170`n" +
        "900.000 Sys [Info]: SyndicateXP base for mission: 3600`n"   # a later mission's own standing: not the bounty's
    $jobS = ConvertFrom-PantheonEeLog -Text $jobLog
    $jobEv = Get-PantheonEeEvidence -Text $jobLog
    $jobR = ConvertFrom-PantheonEeLog -Text $jobEv
    Test-Check 'EE.log (s59): a bounty''s stages with their kind, times, outcome, bonus and standing, laid on its open-world mission, its total not changed by a later mission; the extract keeps them' {
        $ok = $true
        foreach ($x in @($jobS, $jobR)) {
            $b = @($x.bounties)
            if ($b.Count -ne 1) { $ok = $false; continue }
            $st = @($b[0].stages); $on = @($x.activities | Where-Object { $_['jobs'] })
            $ok = $ok -and $b[0].name -eq 'TEST BOUNTY (NARMER)' -and $b[0].syndicate -eq 'Narmer' -and $b[0].tier -eq 6 -and $b[0].hub -eq 'SolarisUnitedHub1' -and
                $b[0].job -eq '/Lotus/Types/Gameplay/Venus/Jobs/Narmer/NarmerVenusCullJobAssassinate' -and $st.Count -eq 2 -and
                $st[0].kind -eq 'DroneDefense' -and ($st[0].startedAt - $st[0].primedAt) -eq 5000 -and ($st[0].doneAt - $st[0].startedAt) -eq 120000 -and $st[0].status -eq 'succeeded' -and $st[0].bonus -eq $true -and $st[0].standing -eq 163 -and
                $st[1].kind -eq 'Exterminate' -and $st[1].status -eq 'failed' -and $st[1].bonus -eq $false -and $b[0].standing -eq 170 -and
                $on.Count -eq 1 -and $on[0]['missionType'] -eq 'MT_LANDSCAPE' -and @($on[0]['jobs']).Count -eq 1
        }
        $ok
    }
    # (s59, plan 43) The merge lays what the log saw after the copy over it: only after the copy's time; a mission saved
    # in two sessions once; sorties, periodic missions and checkpoints with their times. The profile's display name has a
    # platform symbol EE.log does not write: the sessions still belong to the account.
    $pkey = 'e4' * 32; $pdir = Join-Path $env:PANTHEON_HOME "accounts\$pkey"
    New-Item -ItemType Directory -Path $pdir -Force | Out-Null
    $pT = [long]1800000000000
    [IO.File]::WriteAllText((Join-Path $pdir 'meta.json'), (@{ key = $pkey; source = 'aleca'; importedAt = $pT + 5000; sourceTime = $pT } | ConvertTo-Json), $u8nb)
    [IO.File]::WriteAllText((Join-Path $pdir 'inventory.json'), '{"Suits":[]}', $u8nb)
    [IO.File]::WriteAllText((Join-Path $pdir 'source-de-profile.json'), (@{ source = 'de-profile'; fetchedAt = $pT; displayName = ('PlanFortyThree' + [char]0xE000) } | ConvertTo-Json), $u8nb)
    $pAct = {
        param([long]$At, [string]$Node, [string]$Out, $Info, $Used)
        [ordered]@{ kind = 'mission'; startedAt = $At; endedAt = $At + 60000; node = $Node; outcome = $Out; info = $Info; used = @($Used) }
    }
    $pBefore = & $pAct ($pT - 600000) 'SolNode1' 'succeeded' @{ sortieId = ('SolNode1_' + 'b' * 24) } @(@{ slot = 'SUIT_SLOT'; itemId = ('c' * 24); xp = 999 })
    $pSortie = & $pAct ($pT + 100000) 'SolNode2' 'succeeded' @{ sortieId = ('SolNode2_' + 'b' * 24) } @(@{ slot = 'SUIT_SLOT'; itemId = ('c' * 24); xp = 1000 })
    $pIncur = & $pAct ($pT + 300000) 'SolNode3' 'succeeded' @{ periodicMissionTag = 'HardDaily4'; periodicMissionCooldown = 86400 } @(@{ slot = 'SUIT_SLOT'; itemId = ('c' * 24); xp = 500 })
    $pLost = & $pAct ($pT + 500000) 'SolNode4' 'failed' @{ periodicMissionTag = 'HardDaily5'; periodicMissionCooldown = 86400 } @()
    $pSess = { param([long]$Start, $Acts, $Cps, $Buys) [pscustomobject]@{ startedAt = $Start; endedAt = $Start + 900000; build = 'x'; displayName = 'PlanFortyThree'; inventoryRefreshes = @(); activities = @($Acts); missions = @($Acts); trades = @(); parserVersion = 8; checks = $null; arbitration = $null; conquests = @(); checkpoints = @($Cps); purchases = @($Buys) } }
    $pBuys = @([ordered]@{ at = $pT - 500; item = '/Lotus/StoreItems/Types/Items/Test/BeforeCopy'; via = $null; screen = $null; confirmedAt = $pT - 600; outcome = 'done' },
        [ordered]@{ at = $pT + 150000; item = '/Lotus/StoreItems/Types/Items/Test/AfterCopy'; via = '/Lotus/Syndicates/RedVeilManifest'; screen = 'GenericVendor'; confirmedAt = $pT + 149000; outcome = 'done'; count = 6 },
        [ordered]@{ at = $pT + 160000; item = $null; name = 'Test Blade'; priceCurrency = 'Live Heartcell'; priceAmount = 10; count = 1; via = $null; screen = $null; confirmedAt = $pT + 159000; outcome = 'done' })
    $pCps = @([ordered]@{ at = $pT - 1000; floor = 9; a = 1; c = 0; steelPath = $true }, [ordered]@{ at = $pT + 200000; floor = 4; a = 1; c = 0; steelPath = $true }, [ordered]@{ at = $pT + 250000; floor = 2; a = 0; c = 0; steelPath = $false })
    $pSessDir = Join-Path $env:PANTHEON_HOME 'eelog\sessions'
    New-Item -ItemType Directory -Path $pSessDir -Force | Out-Null
    foreach ($ps in @((& $pSess ($pT - 700000) @($pBefore, $pSortie, $pIncur, $pLost) $pCps $pBuys), (& $pSess ($pT + 50000) @($pSortie) @() @($pBuys[1])))) {
        $ps | Add-Member -NotePropertyName source -NotePropertyValue 'eelog'; $ps | Add-Member -NotePropertyName readAt -NotePropertyValue ($pT + 900000)
        [IO.File]::WriteAllText((Join-Path $pSessDir ([string]$ps.startedAt + '.json')), ($ps | ConvertTo-Json -Depth 8 -Compress), $u8nb)
    }
    $pB = Get-PantheonAccountBaseline -Settings $mset -Key $pkey
    $pE = $pB.eelogSince
    Test-Check 'merge (plan 43): only what the log saw after the copy, each mission once, the platform symbol ignored' {
        $pE -and $pE.since -eq $pT -and $pE.missions -eq 3 -and $pE.won -eq 2 -and $pE.xp[('c' * 24)] -eq 1500 -and
            @($pE.sorties).Count -eq 1 -and $pE.sorties[0].id -eq ('SolNode2_' + 'b' * 24) -and @($pE.periodic).Count -eq 1 -and $pE.periodic[0].tag -eq 'HardDaily4' -and $pE.periodic[0].cooldown -eq 86400
    }
    Test-Check 'merge (plan 43): the Descendia''s highest checkpoint after the copy per mode; one before the copy is left to the copy' {
        $h = @($pE.descent | Where-Object { $_.category -eq 'DM_COH_HARD' }); $n = @($pE.descent | Where-Object { $_.category -eq 'DM_COH_NORMAL' })
        $h.Count -eq 1 -and $h[0].floor -eq 4 -and $n.Count -eq 1 -and $n[0].floor -eq 2 -and $pE.lastAt -eq ($pT + 360000 + 200000)
    }
    [IO.File]::WriteAllText((Join-Path $pdir 'meta.json'), (@{ key = $pkey; source = 'aleca'; importedAt = $pT + 999000; sourceTime = $pT + 990000 } | ConvertTo-Json), $u8nb)
    $pB2 = Get-PantheonAccountBaseline -Settings $mset -Key $pkey
    Test-Check 'merge (s59): purchases after the copy only, each once though saved in two sessions, with the shop the log named' {
        $pp = @($pE.purchases); $pp.Count -eq 2 -and $pp[0].item -eq '/Lotus/StoreItems/Types/Items/Test/AfterCopy' -and $pp[0].via -eq '/Lotus/Syndicates/RedVeilManifest' -and $pp[0].outcome -eq 'done' -and $pp[0].count -eq 6 -and
            $pp[1].name -eq 'Test Blade' -and $pp[1].priceAmount -eq 10 -and $pp[1].priceCurrency -eq 'Live Heartcell' -and $pp[1].count -eq 1
    }
    Test-Check 'merge (plan 43): a newer copy takes over: nothing the log saw before it is laid over again' {
        $pB2.eelogSince.missions -eq 0 -and $pB2.eelogSince.xp.Count -eq 0 -and @($pB2.eelogSince.descent).Count -eq 0 -and @($pB2.eelogSince.sorties).Count -eq 0
    }
    Remove-Item -Recurse -Force $pdir -ErrorAction SilentlyContinue
    foreach ($st in @(($pT - 700000), ($pT + 50000))) { Remove-Item -Force (Join-Path $env:PANTHEON_HOME "eelog\sessions\$st.json") -ErrorAction SilentlyContinue }
    # s58: a mission joined in progress (lines as in WFHelper's tests from real logs): no "Mission name:" and no "Host
    # loading"; the cached name names it, the join marks it, and the squad member's "Client loaded" settings (after
    # the level loaded) fill in its type and enemy levels. Then a normal start as a squad member ("Client loaded"
    # before the level). Made-up log; the evidence extract reads back to the same.
    $jLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "12.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Apollo (Lua) - Arbitration (SolNode308)`n" +
        "105.000 Script [Info]: ThemedSquadOverlay.lua: LoadLevelMsg received. Client joining mission in-progress: {""name"":""SolNode308_EliteAlert""}`n" +
        "110.000 Sys [Info]: /Lotus/Levels/Proc/Orokin/OrokinMoonDisruption/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0`n" +
        "112.000 Script [Info]: Client loaded {""name"":""SolNode308_EliteAlert""} with MissionInfo:`n" +
        "info={`n    missionType=MT_ARTIFACT`n    faction=FC_SENTIENT`n    location=SolNode308`n    minEnemyLevel=60`n    maxEnemyLevel=80`n}`n" +
        "400.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "410.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "500.000 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Hydron (Sedna) (SolNode177)`n" +
        "500.500 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)`n" +
        "501.000 Script [Info]: Client loaded {""name"":""SolNode177""} with MissionInfo:`n" +
        "info={`n    missionType=MT_DEFENSE`n    faction=FC_GRINEER`n    location=SolNode177`n    minEnemyLevel=34`n    maxEnemyLevel=38`n}`n" +
        "510.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerGalleonDefense/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0`n" +
        "900.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n"
    $jS = ConvertFrom-PantheonEeLog -Text $jLog
    $jA = $jS.missions[0]; $jB = $jS.missions[1]
    $jR = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $jLog)
    Test-Check 'EE.log: a mission joined in progress is named by the cached name, marked joined, and gets the squad member''s settings; a normal squad start reads "Client loaded" like "Host loading"' {
        @($jS.missions).Count -eq 2 -and $jA.name -eq 'Apollo' -and $jA.planet -eq 'Lua' -and $jA.mode -eq 'Arbitration' -and $jA.node -eq 'SolNode308' -and $jA.joinedInProgress -eq $true -and
            $jA.missionType -eq 'MT_ARTIFACT' -and $jA.minEnemyLevel -eq 60 -and $jA.outcome -eq 'succeeded' -and
            $jB.name -eq 'Hydron' -and $jB.node -eq 'SolNode177' -and $jB.missionType -eq 'MT_DEFENSE' -and $jB.maxEnemyLevel -eq 38 -and -not $jB.joinedInProgress -and
            $null -eq $jS.activities[2].node -and
            $jR.missions[0].joinedInProgress -eq $true -and $jR.missions[0].missionType -eq 'MT_ARTIFACT' -and $jR.missions[1].missionType -eq 'MT_DEFENSE'
    }
    # s58 (plan 40): what the objective came to. Lines in the shape of the owner's log (2026-12-07), numbers and
    # names made up: a Spy run (the vault status after each vault; the last is the total), a Disruption run (one
    # conduit lost), a Defense run (wave 2 written twice counts once), and a mission with no "Mission name:" and no
    # settings, named and typed by MissionIntro and OnStateStarted. The player's name on an EndOfMatch line never
    # reaches the evidence.
    $oLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "12.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Elara (Jupiter)`n" +
        "101.000 Script [Info]: Host loading {""name"":""SolNode100""} with MissionInfo:`n" +
        "info={`n    missionType=MT_INTEL`n    location=SolNode100`n}`n" +
        "105.000 Sys [Info]: /Lotus/Levels/Proc/Corpus/MadeUpSpy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "150.000 Script [Info]: Intel.lua: Spy: Vault 1 data console hacked.`n" +
        "150.000 Script [Info]: Intel.lua: Spy: Vault Status: 3 total, 1 cracked, 0 failed.`n" +
        "200.000 Script [Info]: Intel.lua: Spy: Vault Status: 3 total, 2 cracked, 1 failed.`n" +
        "300.000 Script [Info]: ExtractionTimer.lua: EOM: All players extracting`n" +
        "300.500 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "300.500 Script [Info]: EndOfMatch.lua: EndOfMatch.lua: GiveMissionRewards. success=true`n" +
        "300.600 Script [Info]: EndOfMatch.lua: MadeUpTenno - IsInTrigger=true`n" +
        "310.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "400.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Ananke (Saturn)`n" +
        "401.000 Script [Info]: Host loading {""name"":""SolNode73""} with MissionInfo:`n" +
        "info={`n    missionType=MT_ARTIFACT`n    location=SolNode73`n}`n" +
        "405.000 Sys [Info]: /Lotus/Levels/Proc/Corpus/MadeUpDisruption.lp(4294967295) finished loading resources, connect mode=0`n" +
        "420.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 1`n" +
        "430.000 Script [Info]: SentientArtifactMission.lua: Disruption: Boss Killed for artifact 1`n" +
        "430.000 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 1`n" +
        "440.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 2`n" +
        "450.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 3`n" +
        "460.000 Script [Info]: SentientArtifactMission.lua: Disruption: Boss Killed for artifact 3`n" +
        "460.000 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 3`n" +
        "470.000 Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND_DONE`n" +
        "470.000 Script [Info]: SentientArtifactMission.lua: Disruption: Total score is 321`n" +
        "500.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "510.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "600.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)`n" +
        "601.000 Script [Info]: Host loading {""name"":""SolNode177""} with MissionInfo:`n" +
        "info={`n    missionType=MT_DEFENSE`n    location=SolNode177`n}`n" +
        "605.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/MadeUpDefense.lp(4294967295) finished loading resources, connect mode=0`n" +
        "610.000 Script [Info]: WaveDefend.lua: Defense wave: 1`n" +
        "610.000 Script [Info]: WaveDefend.lua: Starting wave 1, spawning a total of 61 tier-0 enemies (29 simultaneous, 0% chance of eximus)`n" +
        "650.000 Script [Info]: WaveDefend.lua: Defense wave: 2`n" +
        "650.000 Script [Info]: WaveDefend.lua: Starting wave 2, spawning a total of 70 tier-0 enemies (30 simultaneous, 2.5% chance of eximus)`n" +
        "651.000 Script [Info]: WaveDefend.lua: Starting wave 2, spawning a total of 70 tier-0 enemies (30 simultaneous, 2.5% chance of eximus)`n" +
        "670.000 Script [Info]: HMFloraWaveDefend.lua: Starting wave 2.5, spawning a total of 45 tier-0 enemies (40 simultaneous, 2.5% chance of eximus)`n" +
        "690.000 Script [Info]: WaveDefend.lua: Defense wave: 3`n" +
        "690.000 Script [Info]: WaveDefend.lua: Starting wave 3, spawning a total of 80 tier-1 enemies (31 simultaneous, 5% chance of eximus)`n" +
        "700.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "710.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "800.000 Script [Info]: Host loading {""name"":""ClanNode2""}`n" +
        "805.000 Sys [Info]: /Lotus/Levels/Proc/Infestation/MadeUpDarkSector.lp(4294967295) finished loading resources, connect mode=0`n" +
        "806.000 Game [Info]: OnStateStarted, mission type=MT_SURVIVAL`n" +
        "806.100 Script [Info]: MissionIntro.lua: MissionName: DARK SECTOR COBA`n" +
        "900.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n"
    $oS = ConvertFrom-PantheonEeLog -Text $oLog
    $oEv = Get-PantheonEeEvidence -Text $oLog
    $oR = ConvertFrom-PantheonEeLog -Text $oEv
    $oRec = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $oS $oS.missions[0]
    Test-Check 'EE.log: objectives (Spy vaults, Disruption conduits, Defense waves and a half wave), rewards committed, extraction, and MissionIntro/OnStateStarted fallbacks; the evidence reads back to the same and holds no player name' {
        $sp = $oS.missions[0].objective; $dr = $oS.missions[1].objective; $df = $oS.missions[2].objective; $ds = $oS.missions[3]
        @($oS.missions).Count -eq 4 -and
            $sp.kind -eq 'spy' -and $sp.vaults -eq 3 -and $sp.cracked -eq 2 -and $sp.failed -eq 1 -and
            $oS.missions[0].rewardsGiven -eq $true -and $oS.missions[0].extractAt -eq ($oS.startedAt + 300000) -and
            $dr.kind -eq 'disruption' -and $dr.conduitsStarted -eq 3 -and $dr.conduitsHeld -eq 2 -and $dr.demolysts -eq 2 -and $dr.rounds -eq 1 -and (@($dr.heldByRound) -join ',') -eq '2' -and $dr.score -eq 321 -and
            $null -eq $oS.missions[1].rewardsGiven -and
            $df.kind -eq 'defense' -and $df.waves -eq 3 -and $df.enemies -eq 256 -and $df.eximusPct -eq 5 -and -not $df.Contains('waveTotals') -and
            $ds.name -eq 'Dark Sector Coba' -and $ds.missionType -eq 'MT_SURVIVAL' -and $null -eq $ds.objective -and
            $oRec.objective.cracked -eq 2 -and $oRec.rewardsGiven -eq $true -and $oRec.extractAt -eq $oS.missions[0].extractAt -and
            $oR.missions[0].objective.failed -eq 1 -and $oR.missions[1].objective.conduitsHeld -eq 2 -and $oR.missions[2].objective.enemies -eq 256 -and
            $oR.missions[0].rewardsGiven -eq $true -and $oR.missions[3].name -eq 'Dark Sector Coba' -and $oR.missions[3].missionType -eq 'MT_SURVIVAL' -and
            $oEv -notmatch 'MadeUpTenno'
    }
    # s58 (plan 40): endless rewards and their rotations, Void Cascade pillars, a Void Fissure (relics loaded, a relic
    # round, the host's reward with an account id), a lost conduit, and the Arbitration bonus. Shapes of the owner's
    # evening log (2026-12-07); names, ids and numbers made up. Neither the player's name nor the account id may
    # reach the result or the evidence.
    $nLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "12.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "20.000 Script [Info]: Background.lua: EliteAlert: generated boosts for MadeUpTenno: suitType=/Lotus/Powersuits/MadeUp/First wepTypes=/Lotus/Weapons/MadeUp/A, `n" +
        "20.010 Script [Info]: Background.lua: EliteAlert: generated boosts for MadeUpTenno: suitType=/Lotus/Powersuits/MadeUp/Second wepTypes=/Lotus/Weapons/MadeUp/B, /Lotus/Weapons/MadeUp/C, `n" +
        "20.010 Script [Info]: Background.lua: EliteAlertMission at SolNode87 (Jupiter - Ganymede)`n" +
        "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Tuvul Commons (Zariman)`n" +
        "101.000 Script [Info]: Host loading {""name"":""SolNode232""} with MissionInfo:`n" +
        "info={`n    missionType=MT_VOID_CASCADE`n    location=SolNode232`n}`n" +
        "105.000 Sys [Info]: /Lotus/Levels/Zariman/MadeUpCascade.lp(4294967295) finished loading resources, connect mode=0`n" +
        "106.000 Sys [Info]: Resloader 0x000001AB (/Lotus/Types/Game/Projections/T2VoidProjectionMadeUpABronze) starting`n" +
        "107.000 Sys [Info]: Resloader 0x000001AC (/Lotus/Types/Game/Projections/T1VoidProjectionOtherDPlatinum) starting`n" +
        "108.000 Sys [Info]: Resloader 0x000001AD (/Lotus/Types/Game/Projections/T2VoidProjectionMadeUpABronze) starting`n" +
        "150.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars used increased to: 1`n" +
        "160.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars used increased to: 4`n" +
        "170.000 Script [Info]: ZarimanSurvivalMission.lua: Gave reward tier 1 at 210.5`n" +
        "170.000 Script [Info]: SurvivalReward.lua: RewardUtilities: Gave reward tier 0`n" +
        "175.000 Script [Info]: ProjectionRewardChoice.lua: Relic rewards initialized`n" +
        "175.100 Sys [Info]: VoidProjections: 0123456789abcdef01234567 gets reward /Lotus/StoreItems/Types/Recipes/MadeUpPart`n" +
        "175.200 Script [Info]: ProjectionRewardChoice.lua: Got rewards`n" +
        "190.000 Script [Info]: ZarimanSurvivalMission.lua: Gave reward tier 2 at 300.4`n" +
        "190.000 Script [Info]: SurvivalReward.lua: RewardUtilities: Gave reward tier 1`n" +
        "195.000 Script [Info]: ProjectionRewardChoice.lua: Relic rewards initialized`n" +
        "195.100 Sys [Info]: VoidProjections: 0123456789abcdef01234567 gets reward NULL`n" +
        "195.200 Script [Info]: ProjectionRewardChoice.lua: Got rewards`n" +
        "300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "300.100 Script [Info]: EndOfMatch.lua: RewardUtilities: Gave reward tier 2`n" +
        "310.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "311.000 Sys [Info]: Resloader 0x000001AE (/Lotus/Types/Game/Projections/T3VoidProjectionShipMenuBronze) starting`n" +
        "400.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Oro Works (Zariman)`n" +
        "401.000 Script [Info]: Host loading {""name"":""SolNode233""} with MissionInfo:`n" +
        "info={`n    missionType=MT_ARMAGEDDON`n    location=SolNode233`n}`n" +
        "405.000 Sys [Info]: /Lotus/Levels/Zariman/MadeUpArmageddon.lp(4294967295) finished loading resources, connect mode=0`n" +
        "500.000 Script [Info]: DynamicAssassinateEndless.lua: Gave reward tier 1 after Round 1`n" +
        "500.000 Script [Info]: SurvivalReward.lua: RewardUtilities: Gave reward tier 0`n" +
        "600.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "610.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "700.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Ganymede (Jupiter) - Arbitration`n" +
        "701.000 Script [Info]: Host loading {""name"":""SolNode87""} with MissionInfo:`n" +
        "info={`n    missionType=MT_ARTIFACT`n    location=SolNode87`n}`n" +
        "705.000 Sys [Info]: /Lotus/Levels/Proc/Corpus/MadeUpDisruption.lp(4294967295) finished loading resources, connect mode=0`n" +
        "720.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 1`n" +
        "730.000 Script [Info]: SentientArtifactMission.lua: Disruption: Demolyst reached conduit 2!`n" +
        "730.000 Script [Info]: SentientArtifactMission.lua: Disruption: Failed defense for artifact 1`n" +
        "740.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 2`n" +
        "750.000 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 2`n" +
        "752.000 Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND_DONE`n" +
        "754.000 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 3`n" +
        "756.000 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 4`n" +
        "758.000 Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND_DONE`n" +
        "760.000 Script [Info]: Survival.lua: Survival: Gave reward tier 1 at 60`n" +
        "800.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n" +
        "810.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n"
    $nS = ConvertFrom-PantheonEeLog -Text $nLog
    $nEv = Get-PantheonEeEvidence -Text $nLog
    $nR = ConvertFrom-PantheonEeLog -Text $nEv
    $nRec = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $nS $nS.missions[0]
    Test-Check 'EE.log (s58, plan 40): endless rewards with their rotations, Void Cascade pillars, a fissure''s relics, rounds and own rewards, a lost conduit and the Arbitration bonus; the evidence reads back the same and holds no name or account id' {
        $c = $nS.missions[0]; $a = $nS.missions[1]; $d = $nS.missions[2]; $arb = $nS.arbitration
        @($nS.missions).Count -eq 3 -and
            $c.objective.kind -eq 'cascade' -and $c.objective.pillars -eq 4 -and $c.endless.rewards -eq 2 -and (@($c.endless.rotations) -join '') -eq 'AB' -and $c.endless.lastAtSec -eq 300 -and
            (@($c.fissure.relics) -join ',') -eq '/Lotus/Types/Game/Projections/T2VoidProjectionMadeUpABronze,/Lotus/Types/Game/Projections/T1VoidProjectionOtherDPlatinum' -and
            $c.fissure.rounds -eq 2 -and (@($c.fissure.rewards) -join ',') -eq '/Lotus/StoreItems/Types/Recipes/MadeUpPart' -and
            $a.endless.rounds -eq 1 -and (@($a.endless.rotations) -join '') -eq 'A' -and $null -eq $a.fissure -and
            $d.objective.conduitsStarted -eq 2 -and $d.objective.conduitsHeld -eq 3 -and $d.objective.conduitsLost -eq 1 -and $d.endless.rewards -eq 1 -and
            $d.objective.rounds -eq 2 -and (@($d.objective.heldByRound) -join ',') -eq '1,2' -and (@($nR.missions[2].objective.heldByRound) -join ',') -eq '1,2' -and
            $arb.node -eq 'SolNode87' -and $arb.place -eq 'Jupiter - Ganymede' -and $arb.suit -eq '/Lotus/Powersuits/MadeUp/Second' -and (@($arb.weapons) -join ',') -eq '/Lotus/Weapons/MadeUp/B,/Lotus/Weapons/MadeUp/C' -and
            $nRec.endless.rewards -eq 2 -and $nRec.fissure.rounds -eq 2 -and
            (($nS | ConvertTo-Json -Depth 8 -Compress) -eq ($nS | ConvertTo-Json -Depth 8 -Compress)) -and
            (@($nR.missions | ForEach-Object { ($_.objective, $_.endless, $_.fissure | ConvertTo-Json -Compress -Depth 5) }) -join '|') -eq (@($nS.missions | ForEach-Object { ($_.objective, $_.endless, $_.fissure | ConvertTo-Json -Compress -Depth 5) }) -join '|') -and
            ($nR.arbitration | ConvertTo-Json -Compress) -eq ($arb | ConvertTo-Json -Compress) -and
            $nEv -notmatch 'MadeUpTenno' -and $nEv -notmatch '0123456789abcdef01234567' -and (($nS | ConvertTo-Json -Depth 8) -notmatch 'MadeUpTenno|0123456789abcdef01234567')
    }    Test-Check 'EE.log: no chat or other player name is kept; a trade keeps who it was with (2026-12-12)' { $j = ($eeS | ConvertTo-Json -Depth 8); $j -notmatch 'SomeOtherPlayer|hello there' -and $eeS.trades[0]['with'] -eq 'SomeTrader' -and $eeS.trades[1]['with'] -eq 'AnotherTrader' }
    # s58: the Deep and Temporal Archimedea setups (a made-up player, seed, items and week).
    $cLog = "0.436 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]`n" +
        "12.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n" +
        "50.000 Script [Info]: ConquestSetup.lua: Selected weapon buffs for player MadeUpTenno (seed: 12345 + 678): WarframeHealth WeaponDamage WeaponStatusChance WeaponMeleeStartingCombo`n" +
        "50.000 Script [Info]: ConquestSetup.lua: Mission Chain:`n" +
        "`tDefense - The Murmur - LabConquest_MadeUpDeviationA`n" +
        "`tExtermination - The Murmur - LabConquest_MadeUpDeviationB`n" +
        "`tConditions:`t`tSomething`n" +
        "`tSuit Suggestions:`t`t/Lotus/StoreItems/Powersuits/MadeUp/One, /Lotus/StoreItems/Powersuits/MadeUp/Two, /Lotus/StoreItems/Powersuits/MadeUp/Three`n" +
        "`tPistol Suggestions:`t`t/Lotus/StoreItems/Weapons/MadeUp/PistolA`n" +
        "`tLong Gun Suggestions:`t`t/Lotus/StoreItems/Weapons/MadeUp/RifleA, /Lotus/StoreItems/Weapons/MadeUp/RifleB`n" +
        "`tMelee Suggestions:`t`t/Lotus/StoreItems/Weapons/MadeUp/SwordA`n" +
        "`tVariables:`t`tMadeUpVarOne, MadeUpVarTwo`n" +
        "60.000 Script [Info]: ConquestSetup.lua: Lab Conquest - No need to update`n" +
        "70.000 Script [Info]: ConquestSetup.lua: Selected weapon buffs for player MadeUpTenno (seed: 9 + 9): WarframeArmor WeaponDamage WeaponDamage WeaponDamage`n" +
        "70.000 Script [Info]: ConquestSetup.lua: Mission Chain:`n" +
        "`tSurvival - Techrot - HexConquest_MadeUpDeviationC`n" +
        "`tMelee Suggestions:`t`t/Lotus/StoreItems/Weapons/MadeUp/SwordB`n"
    $cS = ConvertFrom-PantheonEeLog -Text $cLog
    $cEv = Get-PantheonEeEvidence -Text $cLog
    $cR = ConvertFrom-PantheonEeLog -Text $cEv
    Test-Check 'EE.log (s58): the Deep and Temporal Archimedea setups (Equipped Bonuses, suggestions, missions); the evidence reads back the same and holds no name or seed' {
        $l = @($cS.conquests)[0]; $h = @($cS.conquests)[1]
        @($cS.conquests).Count -eq 2 -and $l.kind -eq 'CT_LAB' -and $h.kind -eq 'CT_HEX' -and $l.at -eq ($h.at - 20000) -and
            (@($l.buffs) -join ',') -eq 'WarframeHealth,WeaponDamage,WeaponStatusChance,WeaponMeleeStartingCombo' -and
            (@($l.suits) -join ',') -eq '/Lotus/Powersuits/MadeUp/One,/Lotus/Powersuits/MadeUp/Two,/Lotus/Powersuits/MadeUp/Three' -and
            (@($l.longGuns) -join ',') -eq '/Lotus/Weapons/MadeUp/RifleA,/Lotus/Weapons/MadeUp/RifleB' -and (@($l.pistols) -join ',') -eq '/Lotus/Weapons/MadeUp/PistolA' -and
            (@($l.missions | ForEach-Object { $_.type + '/' + $_.faction + '/' + $_.deviation }) -join ',') -eq 'Defense/The Murmur/MadeUpDeviationA,Extermination/The Murmur/MadeUpDeviationB' -and
            (@($l.variables) -join ',') -eq 'MadeUpVarOne,MadeUpVarTwo' -and (@($h.melee) -join ',') -eq '/Lotus/Weapons/MadeUp/SwordB' -and
            ((@($cR.conquests) | ConvertTo-Json -Depth 6 -Compress) -eq (@($cS.conquests) | ConvertTo-Json -Depth 6 -Compress)) -and
            $cEv -notmatch 'MadeUpTenno|12345' -and ((@($cS.conquests) | ConvertTo-Json -Depth 6) -notmatch 'MadeUpTenno|12345')
    }
    Test-Check 'EE.log: a log with no session start yet gives nothing' { $null -eq (ConvertFrom-PantheonEeLog -Text '1.0 Sys [Info]: nothing here') }
    # An alert, shaped like the owner's 200k Kuva alert (2026-11-23): "- ALERT" name suffix, "_Alert" node,
    # a fixed reward in the settings, alert id/tag, a wave cap; then a Nightmare mission name.
    $alertLog = @'
0.400 Sys [Diag]: Current time: Sun Nov 22 22:34:41 2026 [UTC: Mon Nov 23 05:34:41 2026]
10.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Gift From The Lotus (Sedna) - ALERT
20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode177_Alert"} with MissionInfo:
info={
    missionType=MT_ARTIFACT
    difficulty=1
    missionReward={
        credits=10000
        countedItems={
            ItemCount=200000
            ItemType=/Lotus/Types/Items/MiscItems/Kuva
        }
    }
    descText=/Lotus/Language/Alerts/LotusGiftDesc
    location=SolNode177
    enemySpec=/Lotus/Types/Game/EnemySpecs/GrineerSurvivalB
    minEnemyLevel=10
    maxEnemyLevel=15
    maxWaveNum=8
    alertId=000000000000000000000abc
    alertTag=LotusGift
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerGalleonDisruption/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0
31.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
300.010 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 10000
310.000 Net [Info]: GameRulesImpl - changing state from SS_ENDING to SS_ENDED
320.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
400.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Galatea (Neptune) - Nightmare
400.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode1_Nightmare"} with MissionInfo:
info={
    missionType=MT_CAPTURE
    location=SolNode1
}

410.000 Sys [Info]: /Lotus/Levels/Proc/Corpus/MadeUpCapture.lp(4294967295) finished loading resources, connect mode=0
500.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    $al = ConvertFrom-PantheonEeLog -Text $alertLog
    $alm = @($al.missions)
    $alr = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $al $alm[0]
    $nmr = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $al $alm[1]
    Test-Check 'EE.log alert: name and planet from "- ALERT", the node without "_Alert", the alert id and tag, not Steel Path' { $alm.Count -eq 2 -and $alr.name -eq 'Gift From The Lotus' -and $alr.planet -eq 'Sedna' -and $alr.node -eq 'SolNode177' -and $alr.alert.tag -eq 'LotusGift' -and $alr.alert.id -eq '000000000000000000000abc' -and $alr.variant -eq 'alert' -and $alr.steelPath -eq $false }
    $nmOnly = ConvertFrom-PantheonEeLog -Text ($alertLog -replace '(?m)^.*Mission name: Galatea.*\r?\n', '' -replace '(?m)^    location=SolNode1\r?\n', "    nightmare=1`n")
    Test-Check 'EE.log: Nightmare is told by the "_Nightmare" node or nightmare=1 when there is no name line or plain location' { $n2 = @($nmOnly.missions)[1]; $n2.node -eq 'SolNode1' -and $n2.mode -eq 'Nightmare' -and $null -eq $n2.name }
    Test-Check 'EE.log alert: the fixed reward (200,000 Kuva, 10,000 credits) and the wave cap are kept' { $alr.fixedReward.credits -eq 10000 -and @($alr.fixedReward.items).Count -eq 1 -and $alr.fixedReward.items[0].itemType -eq '/Lotus/Types/Items/MiscItems/Kuva' -and $alr.fixedReward.items[0].count -eq 200000 -and $alr.maxWaves -eq 8 -and $alr.outcome -eq 'succeeded' -and $alr.faction -eq 'Grineer' }
    Test-Check 'EE.log: a "- Nightmare" mission keeps its name, mode and variant; it is not an alert' { $nmr.name -eq 'Galatea' -and $nmr.planet -eq 'Neptune' -and $nmr.mode -eq 'Nightmare' -and $nmr.variant -eq 'nightmare' -and $null -eq $nmr.alert -and $null -eq $nmr.fixedReward -and $nmr.steelPath -eq $false }
    # R146 4a: an invasion, shaped like the owner's Telesto runs (2026-11-24): "_InvasionDefender" node, "- INVASION
    # (Grineer)" name, invasionId in the settings; then a made-up quest mission naming its quest in the host line.
    $invLog = @'
0.400 Sys [Diag]: Current time: Tue Nov 24 08:00:00 2026 [UTC: Tue Nov 24 15:00:00 2026]
10.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Telesto (Saturn) - INVASION (Grineer)
20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"difficulty":"","name":"SolNode20_InvasionDefender","quest":""} with MissionInfo:
info={
    missionType=MT_RESCUE
    faction=FC_CORPUS
    location=SolNode20
    minEnemyLevel=32
    maxEnemyLevel=34
    invasionId=0000000000000000000000AB
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Transitional/GrineerToCorpusRescue.lp(4294967295) finished loading resources, connect mode=0
200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
210.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
300.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Mantle (Earth)
300.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"difficulty":"","name":"SolNode63","quest":"MadeUpQuestName"} with MissionInfo:
info={
    missionType=MT_CAPTURE
    location=SolNode63
}

310.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/MadeUpCapture.lp(4294967295) finished loading resources, connect mode=0
400.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    $ivl = ConvertFrom-PantheonEeLog -Text $invLog
    $ivm = @($ivl.missions)
    $ivr = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $ivl $ivm[0]
    $qr = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $ivl $ivm[1]
    Test-Check 'EE.log invasion: the node without "_InvasionDefender", the side fought for and the invasion id (lower case) (R146 4a)' { $ivm.Count -eq 2 -and $ivr.node -eq 'SolNode20' -and $ivr.name -eq 'Telesto' -and $ivr.mode -eq 'INVASION (Grineer)' -and $ivr.invasion.id -eq '0000000000000000000000ab' -and $ivr.invasion.side -eq 'defender' -and $null -eq $ivr.invasion.reward -and $null -eq $ivr.quest }
    Test-Check 'EE.log: a mission naming its quest keeps the quest; others have none and no invasion (R146 4a)' { $qr.quest -eq 'MadeUpQuestName' -and $null -eq $qr.invasion -and $null -eq $alr.quest -and $null -eq $alr.invasion }
    $savedIv = ($ivr | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json
    $oldSaved = ($alm[0] | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json
    $oldSaved.PSObject.Properties.Remove('invasion'); $oldSaved.PSObject.Properties.Remove('quest')
    Test-Check 'EE.log: a session saved before R146 4a (no invasion or quest field) still makes a record' { $r = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $al $oldSaved; $null -eq $r.invasion -and $null -eq $r.quest -and $r.name -eq 'Gift From The Lotus' }
    $wsDir = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-ws-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $wsDir | Out-Null
    try {
        $wsFile = Join-Path $wsDir 'worldstate.json'
        [IO.File]::WriteAllText($wsFile, '{"BuildLabel":"x","Invasions":[{"_id":{"$oid":"0000000000000000000000ab"},"Node":"SolNode20","Completed":false,"AttackerReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/EnergyComponent","ItemCount":3}]},"DefenderReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/ChemComponent","ItemCount":3}]}},{"_id":{"$oid":"0000000000000000000000cd"},"Node":"SolNode6","Completed":true,"AttackerReward":[],"DefenderReward":{"items":["/Lotus/Types/Recipes/Weapons/MadeUpBlueprint"]}},{"_id":{"$oid":"bad"}}]}', (New-Object System.Text.UTF8Encoding($false)))
        $wsInv = Get-PantheonEeInvasionRewards -Path $wsFile
        Test-Check 'World state invasions: both sides'' rewards by invasion id, completed ones too; an attacker side with none is empty; bad ids skipped (R146 4a)' { $wsInv.Count -eq 2 -and @($wsInv['0000000000000000000000ab'].defender)[0].itemType -match 'ChemComponent$' -and @($wsInv['0000000000000000000000ab'].defender)[0].count -eq 3 -and @($wsInv['0000000000000000000000ab'].attacker)[0].itemType -match 'EnergyComponent$' -and @($wsInv['0000000000000000000000cd'].attacker).Count -eq 0 -and @($wsInv['0000000000000000000000cd'].defender)[0].count -eq 1 -and (Get-PantheonEeInvasionRewards -Path (Join-Path $wsDir 'none.json')).Count -eq 0 }
        Set-PantheonMissionInvasionReward -Mission $savedIv -Invasions $wsInv -NowMs 5
        $keep = ($savedIv | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json
        Set-PantheonMissionInvasionReward -Mission $keep -Invasions @{} -NowMs 9
        $other = ($ivr | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json; $other.invasion.side = 'attacker'
        Set-PantheonMissionInvasionReward -Mission $other -Invasions $wsInv -NowMs 5
        $plain = ($alr | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json
        Set-PantheonMissionInvasionReward -Mission $plain -Invasions $wsInv -NowMs 5
        Test-Check 'Invasion mission: the reward of the side fought for is stamped once and kept; other missions untouched (R146 4a)' { @($savedIv.invasion.reward.items).Count -eq 1 -and $savedIv.invasion.reward.items[0].itemType -match 'ChemComponent$' -and $savedIv.invasion.reward.readAt -eq 5 -and $keep.invasion.reward.readAt -eq 5 -and $other.invasion.reward.items[0].itemType -match 'EnergyComponent$' -and $null -eq $plain.invasion }
    } finally { Remove-Item -LiteralPath $wsDir -Recurse -Force -ErrorAction SilentlyContinue }
    # ---------- The five layers (2026-11-24): made-up logs shaped like the real cases ----------
    $hdr = "0.400 Sys [Diag]: Current time: Tue Nov 24 08:00:00 2026 [UTC: Tue Nov 24 15:00:00 2026]`n5.000 Sys [Info]: Logged in MadeUpTenno`n10.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0`n"
    # 1. The owner's Tuvul Commons run (shape only): a Steel Path Incursion ending straight in the Chrysalith,
    #    its results written after the hub loaded, then the hub join.
    $chrysalith = $hdr + @'
20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Tuvul Commons (Zariman) - STEEL PATH INCURSION
20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode232_HardDaily"} with MissionInfo:
info={
    missionType=MT_VOID_CASCADE
    location=SolNode232
    levelAuras={
        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura
    }
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Zariman/ZarimanDirectionalSurvival/MadeUp.lp(255) finished loading resources, connect mode=0
31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_VOID_CASCADE with location SolNode232
32.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
380.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
380.001 Sys [Info]: SyndicateXP base for mission: 6288
385.000 Sys [Info]: /Lotus/Levels/Proc/Zariman/ZarimanHub/MadeUp.lp(4294967295) finished loading resources, connect mode=1
389.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
389.001 Sys [Info]: SyndicateXP base for mission: 6288
389.002 Sys [Info]: Weapon in slot SUIT_SLOT with ID aaaaaaaaaaaaaaaaaaaa2001 has gained 509252 XP
389.003 Sys [Info]: Weapon in slot SPECIAL_A_SLOT with ID aaaaaaaaaaaaaaaaaaaa2002 has gained 509252 XP
389.800 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 16800
392.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location ZarimanHub
394.000 Sys [Info]: LotusHub HMSG_JOIN: channel=ZARIMANHUB_AS_EN_0, hubIndex=0, localId=1, location=ZarimanHub
500.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
510.000 Sys [Info]: /Lotus/Levels/Hub/Prefabs/TnoDioramaMadeUp.level(4294967295) finished loading resources, connect mode=0
'@
    # 2. A bounty: the hub, the open world through its gate (no mission name), back to the hub, results there.
    $bounty = $hdr + @'
20.000 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"CetusHub4"} with MissionInfo:
info={
    missionType=MT_PVP
    location=CetusHub4
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Hubs/CetusHub/MadeUp.lp(255) finished loading resources, connect mode=0
31.000 Sys [Info]: LotusHub HMSG_JOIN: channel=CETUS, location=CetusHub4
100.000 Sys [Info]: /Lotus/Levels/Proc/PlainsOfEidolon/Landscape/MadeUp.lp(255) finished loading resources, connect mode=0
101.000 Sys [Info]: for mission MT_LANDSCAPE with location SolNode228
900.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
901.000 Sys [Info]: /Lotus/Levels/Proc/Hubs/CetusHub/MadeUp.lp(255) finished loading resources, connect mode=0
903.000 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 5000
905.000 Sys [Info]: LotusHub HMSG_JOIN: channel=CETUS, location=CetusHub4
1000.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    # 3. Albrecht's Laboratories: from the Sanctum to a mission and straight back, results after the load.
    $sanctum = $hdr + @'
20.000 Sys [Info]: /Lotus/Levels/Proc/EntratiLab/LabHub/MadeUp.lp(255) finished loading resources, connect mode=0
21.000 Sys [Info]: LotusHub HMSG_JOIN: channel=LAB, location=EntratiLabHub
50.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Effervo (Deimos)
50.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode715"} with MissionInfo:
info={
    missionType=MT_ASSASSINATION
    location=SolNode715
}

60.000 Sys [Info]: /Lotus/Levels/Proc/EntratiLab/MadeUpLab.lp(255) finished loading resources, connect mode=0
61.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
300.000 Net [Info]: GameRulesImpl - changing state from SS_ENDING to SS_ENDED
301.000 Sys [Info]: /Lotus/Levels/Proc/EntratiLab/LabHub/MadeUp.lp(255) finished loading resources, connect mode=0
303.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
303.500 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 7000
306.000 Sys [Info]: LotusHub HMSG_JOIN: channel=LAB, location=EntratiLabHub
'@
    # 4. Railjack: the dry dock, a mission, back in the dry dock with the results there.
    $railjack = $hdr + @'
20.000 Sys [Info]: /Lotus/Levels/Proc/DryDock/MadeUpDryDock.lp(255) finished loading resources, connect mode=0
50.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Gian Point (Veil Proxima)
50.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"CrewBattleNode519"} with MissionInfo:
info={
    missionType=MT_RAILJACK
    location=CrewBattleNode519
}

60.000 Sys [Info]: /Lotus/Levels/Proc/Railjack/MadeUpSpace.lp(255) finished loading resources, connect mode=0
900.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
905.000 Sys [Info]: /Lotus/Levels/Proc/DryDock/MadeUpDryDock.lp(255) finished loading resources, connect mode=0
906.000 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 12000
906.100 Sys [Info]: Weapon in slot SUIT_SLOT with ID aaaaaaaaaaaaaaaaaaaa3001 has gained 1000 XP
1000.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    # 5. A log read in the middle of a mission.
    $midway = $hdr + @'
20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)
20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode177"} with MissionInfo:
info={
    missionType=MT_DEFENSE
    location=SolNode177
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/MadeUp.lp(255) finished loading resources, connect mode=0
31.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
200.000 Sys [Info]: SquadMate squadCount=1
'@
    # 6. The owner's second Tuvul Commons run (shape only): straight back to the Chrysalith while its level was
    #    still loaded, so no level load, only the hub's set-up line, its MT_PVP and the join.
    $chrysalith2 = $hdr + @'
20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Tuvul Commons (Zariman) - STEEL PATH INCURSION
20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode232_HardDaily"} with MissionInfo:
info={
    missionType=MT_VOID_CASCADE
    location=SolNode232
}

30.000 Sys [Info]: /Lotus/Levels/Proc/Zariman/ZarimanDirectionalSurvival/MadeUp.lp(255) finished loading resources, connect mode=0
32.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED
400.000 Script [Info]: EndOfMatch.lua: Mission Succeeded
400.001 Sys [Info]: Weapon in slot SUIT_SLOT with ID aaaaaaaaaaaaaaaaaaaa2001 has gained 956552 XP
400.500 Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): 10900
403.000 Game [Info]: Init town game rules - hub level name: ZarimanHub_HUB
403.001 Net [Info]: GameRulesImpl - changing state from SS_WAITING_TO_START to SS_STARTED
403.200 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location ZarimanHub
404.000 Sys [Info]: LotusHub HMSG_JOIN: channel=ZARIMANHUB_AS_EN_0, hubIndex=0, localId=1, location=ZarimanHub
1700.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(4294967295) finished loading resources, connect mode=0
'@
    $L = [ordered]@{ chrysalith = (ConvertFrom-PantheonEeLog -Text $chrysalith); bounty = (ConvertFrom-PantheonEeLog -Text $bounty); sanctum = (ConvertFrom-PantheonEeLog -Text $sanctum); railjack = (ConvertFrom-PantheonEeLog -Text $railjack); midway = (ConvertFrom-PantheonEeLog -Text $midway); chrysalith2 = (ConvertFrom-PantheonEeLog -Text $chrysalith2) }
    Test-Check 'Layer 1: back in a hub with no level load (only "Init town game rules"): the mission ends there, keeps its own type and time; the hub is its own place; the first run''s hub line changes nothing' {
        $kinds = { param($s) (@($s.activities) | ForEach-Object { $_.kind }) -join ',' }
        $c = $L.chrysalith2; $mm = @($c.missions)[0]; $hub = $c.activities[2]
        (& $kinds $c) -eq 'orbiter,mission,hub,orbiter' -and @($c.missions).Count -eq 1 -and $mm.missionType -eq 'MT_VOID_CASCADE' -and $mm.creditsReward -eq 10900 -and
        [int]($mm.inMissionMs / 1000) -eq 371 -and $null -eq $hub.missionType -and $hub.hub -eq 'ZarimanHub' -and $null -eq $hub.creditsReward -and
        (& $kinds (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $chrysalith2))) -eq 'orbiter,mission,hub,orbiter' -and
        (& $kinds (ConvertFrom-PantheonEeLog -Text ($chrysalith -replace '(?m)^(392\.000 .*)$', "391.000 Game [Info]: Init town game rules - hub level name: ZarimanHub_HUB`n`$1"))) -eq 'orbiter,mission,hub,orbiter'
    }
    $kinds = { param($s) (@($s.activities) | ForEach-Object { $_.kind }) -join ',' }
    Test-Check 'Layer 1: a mission ending straight in the Chrysalith stays a mission with its results; the hub is its own place; the diorama stays in the orbiter' { $c = $L.chrysalith; $mm = @($c.missions)[0]; (& $kinds $c) -eq 'orbiter,mission,hub,orbiter' -and $mm.name -eq 'Tuvul Commons' -and $mm.node -eq 'SolNode232' -and $mm.creditsReward -eq 16800 -and $mm.standingXp -eq 6288 -and @($mm.used).Count -eq 2 -and $mm.outcome -eq 'succeeded' -and $mm.steelPath -eq $true -and $c.activities[2].hub -eq 'ZarimanHub' -and $null -eq $c.activities[2].creditsReward -and @($c.activities[3].levels).Count -eq 2 }
    Test-Check 'Layer 1: a bounty is an open-world place between two hub visits, with its results; the hub''s MT_PVP is not a mission' { $b = $L.bounty; (& $kinds $b) -eq 'orbiter,hub,open world,hub,orbiter' -and $b.activities[2].creditsReward -eq 5000 -and $b.activities[2].outcome -eq 'succeeded' -and @($b.missions).Count -eq 1 }
    Test-Check 'Layer 1: a Sanctum mission back in the Sanctum keeps its results; a Railjack run back in the dry dock too; the dry dock alone is not a mission' { $s = $L.sanctum; $r = $L.railjack; (& $kinds $s) -eq 'orbiter,hub,mission,hub' -and $s.activities[2].creditsReward -eq 7000 -and $s.activities[2].outcome -eq 'succeeded' -and (& $kinds $r) -eq 'orbiter,hub,railjack,hub,orbiter' -and $r.activities[2].creditsReward -eq 12000 -and @($r.activities[2].used).Count -eq 1 -and @($r.missions).Count -eq 1 }
    # The replay rules (layer 5): over every made-up log, no place that is not a mission holds results, every
    # mission the log went past has some, every mission node is plain, and nothing is left in doubt.
    $violations = { param($s) $v = @(); $acts = @($s.activities); for ($i = 0; $i -lt $acts.Count; $i++) { $a = $acts[$i]; $isM = @('mission', 'open world', 'railjack', 'duviri', 'quest') -contains $a.kind; $res = [bool]($a.outcome -or $null -ne $a.creditsReward -or @($a.used).Count); if (-not $isM -and $res) { $v += "$i results on $($a.kind)" }; if ($isM -and -not $res -and $i -lt $acts.Count - 1) { $v += "$i mission without results" }; if ($isM -and $a.node -and $a.node -notmatch '^[A-Za-z]+\d*$') { $v += "$i node $($a.node)" } }; $v }
    Test-Check 'Layer 5 replay: every made-up log keeps the rules (results only on missions, nodes plain), with no doubts; a log read mid-mission is not flagged' { $bad = @(); foreach ($k in $L.Keys) { $bad += @(& $violations $L[$k] | ForEach-Object { "$k $_" }); if ($L[$k].checks.doubts -ne 0) { $bad += "$k doubts" } }; $bad.Count -eq 0 -and @($L.midway.missions).Count -eq 1 }
    # Layer 2, applied to activities as an older parser would have left them.
    $mk = { param($kind, $extra) $a = [ordered]@{ kind = $kind; level = '/Lotus/Levels/Proc/MadeUp/X.lp'; node = $null; missionType = $null; hub = $null; info = $null; outcome = $null; outcomeAt = $null; creditsReward = $null; standingXp = $null; used = @(); inMissionMs = 0; checks = @() }; foreach ($k in $extra.Keys) { $a[$k] = $extra[$k] }; $a }
    $acts = @(
        (& $mk 'mission' @{ node = 'SolNode232_Weird'; info = [ordered]@{ missionType = 'MT_VOID_CASCADE'; location = 'SolNode232' }; inMissionMs = 1000 }),
        (& $mk 'hub' @{ level = '/Lotus/Levels/Proc/Zariman/ZarimanHub/X.lp'; hub = 'ZarimanHub'; outcome = 'succeeded'; outcomeAt = 9; creditsReward = 16800; used = @([ordered]@{ slot = 'SUIT_SLOT'; itemId = 'a'; xp = 1 }) }),
        (& $mk 'hub' @{ level = '/Lotus/Levels/Proc/Grineer/MadeUp.lp'; hub = 'SomeHub'; node = 'SolNode20'; info = [ordered]@{ missionType = 'MT_RESCUE'; location = 'SolNode20' }; outcome = 'succeeded' }),
        (& $mk 'mission' @{ node = 'SolNode1'; inMissionMs = 500 }),
        (& $mk 'orbiter' @{ level = '/Lotus/Levels/Proc/PlayerShip/X.lp' }))
    $sum = Repair-PantheonEeActivities -Activities $acts
    Test-Check 'Layer 2: results on a hub go back to the mission before it; a "hub" with its own mission settings becomes a mission; a node suffix is taken from the settings' { $acts[0].creditsReward -eq 16800 -and $acts[0].outcome -eq 'succeeded' -and @($acts[0].used).Count -eq 1 -and $null -eq $acts[1].creditsReward -and -not $acts[1].outcome -and $acts[0].node -eq 'SolNode232' -and $acts[2].kind -eq 'mission' -and (@($acts[0].checks).rule -contains 'results-moved') -and (@($acts[0].checks).rule -contains 'node') -and @($acts[2].checks)[0].rule -eq 'kind-from-evidence' -and @($acts[2].checks)[0].action -eq 'corrected' }
    Test-Check 'Layer 2: a mission the log went past with no result is flagged, not changed; the counts add up' { @($acts[3].checks)[0].rule -eq 'no-result' -and @($acts[3].checks)[0].action -eq 'doubt' -and $sum.doubts -eq 1 -and $sum.corrected -eq 3 }
    # Layer 4: the extract reads back to the same activities, without the login name, trades or chat.
    $evOk = $true
    foreach ($text in @($chrysalith, $bounty, $sanctum, $railjack, $eeText, $alertLog, $invLog)) {
        $a1 = ConvertFrom-PantheonEeLog -Text $text; $ev = Get-PantheonEeEvidence -Text $text; $a2 = ConvertFrom-PantheonEeLog -Text $ev
        $sig = { param($s) ($s.activities | ForEach-Object { ($_ | Select-Object kind, startedAt, endedAt, name, planet, node, missionType, outcome, outcomeAt, creditsReward, standingXp, squadMax, inMissionMs, steelPath, mode, hub, quest | ConvertTo-Json -Compress) + (@($_.used) | ConvertTo-Json -Compress) + ($_.invasion | ConvertTo-Json -Compress) + ($_.fixedReward | ConvertTo-Json -Compress -Depth 5) }) -join "`n" }
        if ((& $sig $a1) -ne (& $sig $a2) -or $a1.startedAt -ne $a2.startedAt -or $a1.build -ne $a2.build) { $evOk = $false }
        if ($ev -match 'MadeUpTenno|SomeTrader|AnotherTrader|SomeOtherPlayer|hello there|SquadMateName|accept this trade') { $evOk = $false }
    }
    Test-Check 'Layer 4: an evidence extract reads back to the same activities and results, and holds no login name, trade, chat or other player' { $evOk }
    $rrSettings = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'reread') }
    $old = ConvertFrom-PantheonEeLog -Text $chrysalith
    $oldMission = @($old.activities)[1]; $oldMission.kind = 'hub'; $old.missions = @(); $old.parserVersion = 1   # as the first parser left the owner's run
    & (Get-Module Pantheon.EeLog) { param($st, $s, $ev) Save-PantheonEeSession -Settings $st -Session $s -ReadAt 77 -Evidence $ev } $rrSettings $old (Get-PantheonEeEvidence -Text $chrysalith)
    $sessFile = Join-Path $rrSettings.DataRoot ('eelog\sessions\' + $old.startedAt + '.json')
    $j = Get-Content $sessFile -Raw | ConvertFrom-Json; $j.trades = @([pscustomobject]@{ at = 1; outcome = 'done' }); [IO.File]::WriteAllText($sessFile, ($j | ConvertTo-Json -Depth 8 -Compress))
    $n1 = Update-PantheonEeReread -Settings $rrSettings
    $re = Get-Content $sessFile -Raw | ConvertFrom-Json
    $n2 = Update-PantheonEeReread -Settings $rrSettings
    Test-Check 'Layer 4: a session read by an older parser is read again from its extract, once; the mission comes back; login name, trades and read time are kept' { $n1 -eq 1 -and $n2 -eq 0 -and $re.parserVersion -eq (& (Get-Module Pantheon.EeLog) { $script:EeParserVersion }) -and $re.parserVersion -ge 4 -and @($re.missions).Count -eq 1 -and $re.missions[0].creditsReward -eq 16800 -and $re.displayName -eq 'MadeUpTenno' -and @($re.trades).Count -eq 1 -and $re.readAt -eq 77 -and (Test-Path (Join-Path $rrSettings.DataRoot ('eelog\evidence\' + $old.startedAt + '.txt'))) }
    # Layer 3: credits against AlecaFrame's snapshots.
    $cm = { param($id, $credits, $before, $after, $pair) [pscustomobject]@{ id = $id; outcome = 'succeeded'; creditsReward = $credits; confidence = 'shared-window'; snapshots = [pscustomobject]@{ before = $before; after = $after }; changes = [pscustomobject]@{ 'cur:RegularCredits' = $pair }; checks = @() } }
    $c1 = & $cm 'a' 16800 1 2 @(100, 1100); $c2 = & $cm 'b' 4000 3 4 @(100, 9100); $c3 = & $cm 'c' 3000 3 4 @(100, 9100)
    Test-PantheonMissionCredits -Missions @($c1, $c2, $c3)
    $flag1 = @($c1.checks).rule -contains 'credits'; $clean23 = -not (@($c2.checks).rule -contains 'credits') -and -not (@($c3.checks).rule -contains 'credits')
    $c1.changes.'cur:RegularCredits' = @(100, 20000); Test-PantheonMissionCredits -Missions @($c1)
    Test-Check 'Layer 3: fewer credits seen by AlecaFrame than EE.log says were paid flags the window; enough clears it; shared windows add their rewards' { $flag1 -and $clean23 -and -not (@($c1.checks).rule -contains 'credits') }
    # Layer 5: the "looks right" marks.
    $ckSet = { param($b) Invoke-TestRequest -Path '/api/missionchecks/set' -Method 'POST' -Headers $auth -Body $b }
    $mOk = & $ckSet ('{"key":"' + $profBody.key + '","id":"1795559047000-1795565462868","rule":"credits","ok":true}')
    $mGet = ((Invoke-TestRequest -Path "/api/missionchecks?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json).ok
    $mOff = & $ckSet ('{"key":"' + $profBody.key + '","id":"1795559047000-1795565462868","rule":"credits","ok":false}')
    Test-Check 'Layer 5: a check is marked as right and unmarked; bad ids, bad rules and unknown accounts are refused; it needs the token' { $mOk.Status -eq 200 -and $mGet.'1795559047000-1795565462868|credits' -gt 0 -and $mOff.Status -eq 200 -and @((($mOff.Body | ConvertFrom-Json).marks).PSObject.Properties).Count -eq 0 -and (& $ckSet ('{"key":"' + $profBody.key + '","id":"x","rule":"credits","ok":true}')).Status -eq 400 -and (& $ckSet ('{"key":"' + $profBody.key + '","id":"1795559047000-1795565462868","rule":"Bad Rule!","ok":true}')).Status -eq 400 -and (& $ckSet ('{"key":"' + ('0' * 64) + '","id":"1795559047000-1795565462868","rule":"credits","ok":true}')).Status -eq 404 -and (Invoke-TestRequest -Path '/api/missionchecks/set' -Method 'POST' -Body '{}').Status -eq 401 }
    $eeOff = (Invoke-TestRequest -Path "/api/eelog?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'EE.log reading is off by default (opt-in) and a read is refused while off' { $eeOff.setting -eq 'off' -and @($eeOff.sessions).Count -eq 0 -and (Invoke-TestRequest -Path '/api/eelog/read' -Method 'POST' -Headers $auth).Status -eq 400 }
    Test-Check 'EE.log setting takes only on or off' { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"eelog":"maybe"}').Status -eq 400 }
    [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"eelog":"on"}')
    [void](Invoke-TestRequest -Path '/api/eelog/read' -Method 'POST' -Headers $auth)
    $eeOn = $null
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 250; $eeOn = (Invoke-TestRequest -Path "/api/eelog?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json; if (@($eeOn.sessions).Count -ge 1 -and -not $eeOn.reading) { break } }
    Test-Check 'EE.log on: the session is read in the background and belongs to the account by its display name' { $eeOn.setting -eq 'on' -and $eeOn.found -and @($eeOn.sessions).Count -eq 1 -and @($eeOn.sessions[0].activities).Count -eq 7 -and @($eeOn.sessions[0].trades).Count -eq 2 }
    Test-Check 'EE.log: sessions are stored under the data folder, without chat or other players'' names (a trade partner''s name is kept, 2026-12-12)' { $sf = @(Get-ChildItem (Join-Path $env:PANTHEON_HOME 'eelog\sessions') -Filter '*.json'); $raw = $(if ($sf.Count) { Get-Content $sf[0].FullName -Raw } else { '' }); $sf.Count -eq 1 -and $raw -notmatch 'SomeOtherPlayer|hello there' -and $raw -match 'SomeTrader' }
    Test-Check 'EE.log: another account (no matching display name) gets no sessions' { @(((Invoke-TestRequest -Path "/api/eelog?key=$key1" -Headers $auth).Body | ConvertFrom-Json).sessions).Count -eq 0 }
    Test-Check 'EE.log routes need the token' { (Invoke-TestRequest -Path '/api/eelog').Status -eq 401 -and (Invoke-TestRequest -Path '/api/eelog/read' -Method 'POST').Status -eq 401 }

    # --- Plan 46 C1: the live companion follows a made-up log as it grows ---
    $liveRoute = (Invoke-TestRequest -Path '/api/live' -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'Live: /api/live answers while mission tracking is on and needs the token' { $liveRoute.setting -eq 'on' -and (Invoke-TestRequest -Path '/api/live').Status -eq 401 }
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Live.psm1') -Force
    $liveLog = Join-Path $scratch 'live-EE.log'
    $liveA = @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '0.600 Sys [Diag]: Build Label: 2026.12.09.13.55 / 1 2 3'
        '10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxJunkyardHub2'
        '10.100 Game [Info]: CreatePlayerForClient. id=0, user name=TestTenno'
        '20.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to equip Lith A1 Relic for this mission? It will be consumed'
        '25.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX) - Omnia Fissure'
        '30.000 Game [Info]: CreatePlayerForClient. id=0, user name=TestTenno'
        ('30.100 Game [Info]: CreatePlayerForClient. id=1, user name=OtherTenno' + [char]0xE000)   # the game's platform symbol after a name
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
        '31.500 Sys [Info]: SpawnWeatherEffect: /Lotus/Fx/Levels/Tau/SentientCity/Weather/TauBlackRainWeather'
        '100.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 200, ActiveJob: true'
        '105.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/Barks/Battle/TauCitySentients/TscEsoptrolyst/BbSpawnHokraSten0050'
        '110.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!'
        '140.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!'
        '150.000 Script [Info]: TauSentientCityEnemiesUtil.lua: Avatar TscSoldatoAvatar1 was destroyed during it''s enrage animation, exiting _RainCheck early'
        '151.000 Script [Info]: TauSentientCityEnemiesUtil.lua: Avatar TscSoldatoAvatar2 was destroyed during it''s enrage animation, exiting _RainCheck early'
        '331.000 Script [Info]: SurvivalMission.lua: Survival: Gave reward tier 1 at 300.0'
        '340.000 Script [Info]: ProjectionRewardChoice.lua: Got rewards'
        '345.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to equip Meso B2 Relic for this mission? It will be consumed'
    )
    [IO.File]::WriteAllText($liveLog, (($liveA -join "`n") + "`n420.000 Sys [Info]: half a li"), (New-Object Text.UTF8Encoding($false)))
    $lv = New-PantheonLiveState -Path $liveLog
    [void](Update-PantheonLiveFile -Live $lv)
    $v1 = Get-PantheonLiveView -Live $lv -NowMs 1797013000000
    $a1 = $v1.activity
    Test-Check 'Live: the mission is followed as it is written (name, node, Steel Path off, squad and names, the relic picked before it, survival reward, fissure round)' {
        $a1.kind -eq 'mission' -and $a1.node -eq 'TauNode999' -and $a1.missionType -eq 'MT_SURVIVAL' -and $a1.state -eq 'playing' -and -not $a1.steelPath -and $a1.squad -eq 2 -and
        (@($a1.players) -join ',') -eq 'TestTenno,OtherTenno' -and (@($a1.relics) -join ',') -eq 'Lith A1 Relic,Meso B2 Relic' -and $a1.objective.tier -eq 1 -and $a1.relicRounds -eq 1 -and $v1.previous.kind -eq 'hub' -and $v1.previous.name -eq 'Elder Rustgarden' }
    Test-Check 'Live: a Hokra Brother is named by the bark before it, with its level and time to kill; Black Rain counts once for a burst of signs and is a notification' {
        $b = @($a1.bosses); $b.Count -eq 1 -and $b[0].name -eq 'Hokra Sten' -and $b[0].level -eq 200 -and ($b[0].killedAt - $b[0].spawnedAt) -eq 30000 -and $a1.blackRain.starts -eq 1 -and
        @($v1.events | Where-Object { $_.notify }).Count -eq 2 -and $v1.build -eq '2026.12.09.13.55' -and $a1.startedAt -eq ([DateTimeOffset]::Parse('2026-12-10T18:00:30.500Z').ToUnixTimeMilliseconds()) }
    $liveB = @('ne finished now', '900.000 Script [Info]: TauSentientCityEnemiesUtil.lua: Avatar TscSoldatoAvatar9 was destroyed during it''s enrage animation, exiting _RainCheck early',
        '1000.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '1001.000 Sys [Info]: Created /Lotus/Interface/EndOfMatch.swf', '1010.000 Sys [Info]: MISSION_SCORE TauNode999_HM 1',
        '1012.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxJunkyardHub2')
    [IO.File]::AppendAllText($liveLog, ($liveB -join "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
    [void](Update-PantheonLiveFile -Live $lv)
    # (s60) Ten minutes after the file's real write time, so it has stopped being written whatever the clock says (a
    # fixed time failed once the real clock passed it, 2026-12-11).
    $v2 = Get-PantheonLiveView -Live $lv -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 600000)
    $p2 = $v2.previous
    Test-Check 'Live: new lines are read from where it stopped (a half-written line waits); the mission ends at its score, Steel Path from the node, a second rain, the results screen counted' {
        $p2.kind -eq 'mission' -and $p2.state -eq 'ended' -and $p2.outcome -eq 'succeeded' -and $p2.steelPath -and $p2.blackRain.starts -eq 2 -and
        (@($p2.screens | Where-Object { $_.name -eq 'EndOfMatch' }).count -eq 1) -and $v2.activity.kind -eq 'hub' -and $v2.caughtUp -and -not $v2.writing -and
        -not (@($v2.events).text -match 'half a li') }
    [IO.File]::WriteAllText($liveLog, "0.500 Sys [Diag]: Current time: Thu Dec 10 20:00:00 2026 [UTC: Fri Dec 11 03:00:00 2026]`n", (New-Object Text.UTF8Encoding($false)))
    [void](Update-PantheonLiveFile -Live $lv)
    $v3 = Get-PantheonLiveView -Live $lv -NowMs 1797013000000
    Test-Check 'Live: a shorter log is a new game session: read from the start, nothing carried over' { -not $v3.activity -and -not $v3.previous -and $v3.logStartMs -eq ([DateTimeOffset]::Parse('2026-12-11T03:00:00Z').ToUnixTimeMilliseconds() - 500) }
    # --- Plan 46 C2: downs, revives, companions, leaving, migrations, Jesters, Bypasses, gear XP ---
    $c2 = New-PantheonLiveState -Path 'none'
    $g = [char]0xE000
    Add-PantheonLiveLines -Live $c2 -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '16.000 Sys [Info]: Logged in TestTenno (made-up)'
        '25.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX)'
        '30.000 Game [Info]: CreatePlayerForClient. id=0, user name=TestTenno'
        ('30.100 Game [Info]: CreatePlayerForClient. id=1, user name=OtherTenno' + $g)
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
        '33.000 AI [Info]: AIDIR: FinalizeHostMigration - complete'
        '34.000 Script [Info]: ProceduralLevel.lua: Spawned 3 RngSentSlotMachine instances'
        '40.000 Script [Info]: SurvivalMission.lua: Survival: Spawned SecurityCredentialsPickup at pos: Vector(1, 2, 3) Created by Capsule ID1'
        ('50.000 Game [Info]: OtherTenno' + $g + ' was downed by 1,378 / 1,377 damage from a level 153 Kuva Lancer using a FortressGrnSparkRifle')
        '55.000 Sys [Info]: Revive completed on TennoAvatar12'
        '60.000 Game [Info]: TestTenno was downed by 586 / 585 damage using a MadeUpSuit'
        '61.000 Script [Info]: FocusSecondChanceMeter.lua: Player revived using Second Chance!'
        '70.000 Game [Info]: ZanukaPetAvatar12 was downed by 19 / 18 damage from a level 151 Kuva Trokarian using a MadeUpGun'
        '72.000 Sys [Info]: Revive completed on ZanukaPetAvatar12'
        '80.000 Game [Info]: Drowner Soldato was killed by 217 / 315 damage from a level 334 Corrupted |ENEMY| using a MadeUpProjectile'
        '81.000 Game [Info]: RJCrewAvatar1585 was killed by 3,980 / 3,980 damage'
        '90.000 Game [Info]: TestTenno was killed by 1,646 / 1,646 damage'
        '90.007 Sys [Info]: LotusSentinelAvatar::NotifyDied: Notifying GameRules that Sentinel with ID 374 owned by TestTenno/TennoAvatar373 has died'
        '100.000 Phys [Warning]:     TauSurvivalSecurityCredentialsAction'
        '103.000 Phys [Warning]:     TauSurvivalSecurityCredentialsAction'
        '200.000 AI [Info]: AIDIR: FinalizeHostMigration - complete'
        ('210.000 Game [Info]: ClientImpl::PlayersChanged. Player=OtherTenno' + $g + ', change=UNREGISTERED')
        '300.000 Sys [Info]: Weapon in slot SUIT_SLOT with ID 0123456789abcdef01234567 has gained 4000 XP'
        '300.001 Sys [Info]: Weapon in slot LONG_GUN_SLOT with ID 0123456789ABCDEF01234568 has gained 2500 XP'
        '300.002 Sys [Info]: Weapon in slot SUIT_SLOT with ID 0123456789abcdef01234567 has gained 1000 XP'
    )
    $w = Get-PantheonLiveView -Live $c2 -NowMs 1797013000000
    $wa = $w.activity; $wd = @($wa.downs); $wt = @($w.events).text
    Test-Check 'Live C2: a teammate down names the attacker and is a notification; the revive after it closes it; your own down is told as yours, with Second Chance' {
        $w.self -eq 'TestTenno' -and $wd.Count -eq 3 -and $wd[0].who -eq 'OtherTenno' -and $wd[0].level -eq 153 -and $wd[0].by -eq 'Kuva Lancer' -and $wd[0].with -eq 'FortressGrnSparkRifle' -and $wd[0].revivedAt -gt 0 -and
        ($wt -contains 'OtherTenno was downed by level 153 Kuva Lancer (with Fortress Grn Spark Rifle)') -and ($wt -contains 'OtherTenno was revived') -and
        @($w.events | Where-Object { $_.text -like 'OtherTenno was downed*' -and $_.notify }).Count -eq 1 -and ($wt -contains 'You were downed') -and
        ($wt -contains 'You came back with Second Chance') -and $wd[1].revivedAt -gt 0 -and $wa.secondChances -eq 1 }
    # (s59) The owner's Fornax bounty of 2026-12-11 showed the game's internal names on Heimdall.
    Test-Check 'Live labels (s59): a mission named by a language key is told in words; a weapon''s internal name is told in words and an enemy''s body is left out' {
        $lb = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $lb -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Sys [Info]: Logged in TestTenno (made-up)'
            '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: /Lotus/Language/TauMafiaBounties/Challenge_TauKillBlackRainEnemiesChallenge_Name'
            '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RACKET with location TauNode999'
            '30.000 Game [Info]: TestTenno was downed by 146 / 145 damage using a TscSoldatoQuadPistols'
            '40.000 Game [Info]: ZanukaPetAvatar12 was downed by 315 / 314 damage from a level 192 Hokra-Skoth using a TscEsoptrolystSuitC'
        )
        $lv2 = Get-PantheonLiveView -Live $lb -NowMs 1797013000000; $lt = @($lv2.events).text
        $lv2.activity.name -eq 'Bounty: Kill Black Rain Enemies' -and ($lt -contains 'Mission chosen: Bounty: Kill Black Rain Enemies') -and ($lt -contains 'Mission started: Bounty: Kill Black Rain Enemies') -and
        ($lt -contains 'You were downed (with Soldato Quad Pistols)') -and ($lt -contains 'A companion was downed by level 192 Hokra Skoth') -and
        @($lv2.activity.downs)[0].with -eq 'TscSoldatoQuadPistols' -and
        (ConvertTo-PantheonLiveMissionName -Name 'SURVIVAL (FORNAX)') -eq 'SURVIVAL (FORNAX)' -and
        (ConvertTo-PantheonLiveMissionName -Name '/Lotus/Language/TauMafiaBounties/Challenge_TauKillWithSlotMachineWeaponChallenge_Name') -eq 'Bounty: Kill With Slot Machine Weapon' -and
        (ConvertTo-PantheonLiveWeaponText -With 'TscVulchieUnclePowerSuit') -eq '' -and (ConvertTo-PantheonLiveWeaponText -With 'EsoptrolystDashTrigger') -eq 'Esoptrolyst Dash Trigger' }
    # (s59) Portau from the log (made-up game): placements by both sides, trades, a Joker taken back, the end.
    $pt = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $pt -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '10.000 Script [Info]: TauBetting.lua: Message: Out: SETTINGS'
        '10.002 Script [Info]: TauPoker.lua: TauPoker: your turn is first'
        '14.000 Script [Info]: TauPoker.lua: Message: Out: OPPONENT_MOVE_CARD_FOCUS'
        '15.000 Script [Info]: TauPoker.lua: Message: Out: OPPONENT_CARD_HOVER card: 18 slot: 5'
        '15.100 Script [Info]: TauPoker.lua: Message: Out: OPPONENT_CARD_HOVER card: nil slot: nil'
        '15.200 Script [Info]: TauPoker.lua: Message: Out: OPPONENT_CARD_HOVER card: 5 slot: 5'
        '15.500 Script [Info]: TauPoker.lua: Message: Out: PLAY_CARD'
        '16.000 Script [Info]: TauPoker.lua: Message: In: EXCHANGE_CARD'
        '18.000 Script [Info]: TauPoker.lua: Message: In: OPPONENT_CARD_HOVER card: 6 slot: 6'
        '18.500 Script [Info]: TauPoker.lua: Message: In: PLAY_CARD'
        '20.000 Script [Info]: TauPoker.lua: Message: Out: EXCHANGE_CARD')
    $ptMid = Get-PantheonPortauState -Game $pt.portau
    $ptLocked = $pt.portau.turnTrades
    Add-PantheonLiveLines -Live $pt -Lines @(
        '21.000 Script [Info]: TauPoker.lua: Message: Out: OPPONENT_CARD_HOVER card: 55 slot: 7'
        '21.500 Script [Info]: TauPoker.lua: Message: Out: PLAY_CARD'
        '22.000 Script [Info]: TauPoker.lua: Message: In: OPPONENT_CARD_HOVER card: 20 slot: 7'
        '22.500 Script [Info]: TauPoker.lua: Message: In: PLAY_CARD')
    $pt.portau.start = 0
    $ptState = Get-PantheonPortauState -Game $pt.portau
    $pt.portau.start = -1
    Add-PantheonLiveLines -Live $pt -Lines @(
        '23.000 Sys [Info]: Created /Lotus/Interface/MatchResultTauPoker.swf'
        '23.100 Script [Info]: MatchResultTauPoker.lua: Message: Out: END_GAME')
    $ptView = (Get-PantheonLiveView -Live $pt -NowMs 1).portau
    Test-Check 'Portau (s59): placements and trades from the log; a Joker taken back scores 0; turns alternate; the result screen ends the game' {
        $ptMid.myTurn -and $ptLocked -eq 1 -and $pt.portau.moves.Count -eq 4 -and $pt.portau.moves[0].card -eq '5' -and $pt.portau.moves[0].slot -eq 4 -and
        $pt.portau.moves[2].card -eq 'JK' -and $pt.portau.moves[3].card -eq '7' -and $ptState.me -eq 3 -and $ptState.them -eq 1 -and $ptState.myTurn -and
        $ptState.board[6] -eq 'card' -and $ptState.board[0] -eq 'card' -and -not $ptView.on -and $ptView.outcome -eq 'tie' -and
        @($pt.events | Where-Object { $_.kind -eq 'portau' -and $_.text -like 'Portau: tie 1-1*' }).Count -eq 1 }
    Test-Check 'Portau: a game left without an end in the log closes when a mission is chosen (the table is no longer looked for)' {
        $pl = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $pl -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Script [Info]: TauBetting.lua: Message: Out: SETTINGS'
            '10.002 Script [Info]: TauPoker.lua: TauPoker: your turn is first')
        $wasOn = $pl.portau.on
        Add-PantheonLiveLines -Live $pl -Lines @('90.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)')
        $wasOn -and -not $pl.portau.on -and $pl.portau.outcome -eq 'left' -and $pl.activity.kind -eq 'mission'
    }
    Test-Check 'Hell-Scrub survival: Amir''s last-chance warning is told over the game; each Hell-Scrub overtaken counts a Techrot Babau' {
        $hs = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $hs -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hell-Scrub: Test (Test)'
            '20.000 Game [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DScrubberLastChance0360Amir to Tester'
            '20.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DScrubberLastChance0360Amir'
            '35.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DScrubberSpawnedEnemy0390Amir'
            '35.002 AI [Info]: OnAgentCreated /Npc/InfestedBabau1999Agent89 Live 16 Spawned 84'
            '60.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DScrubberSpawnedEnemy0390Amir')
        $warn = @($hs.events | Where-Object { $_.text -like 'A Hell-Scrub is about to be overtaken*' })
        $over = @($hs.events | Where-Object { $_.text -like 'Hell-Scrub overtaken*' })
        $hs.activity.babau -eq 2 -and $hs.activity.scrubberWarnings -eq 1 -and $warn.Count -eq 1 -and $warn[0].notify -and
        $over.Count -eq 2 -and $over[1].text -eq 'Hell-Scrub overtaken: a Techrot Babau spawned (2 this mission)' -and -not $over[0].notify
    }
    Test-Check 'Fissures: the own relic''s reward each round in words, the chosen relic''s refinement (its era, not another player''s), each relic closed and its buff when named' {
        $rl = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $rl -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX) - Test'
            '12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
            '60.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/TauVoidRelics/DVRCOpened0190TheGambler'
            '60.010 Sys [Info]: Spot-building /Lotus/Types/PickUps/VoidTearSealerBuffMelee'
            '100.000 Sys [Info]: VoidProjections: local player gets reward /Lotus/StoreItems/Types/Recipes/Weapons/WeaponParts/PrimeBowLowerLimb'
            '100.300 Script [Info]: ProjectionRewardChoice.lua: Got rewards'
            '120.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to equip Meso V13 Relic for this mission? It will be consumed, title=x)'
            '121.000 Sys [Info]: ResourceLoader 0x1 (/Lotus/Types/Game/Projections/T1VoidProjectionGyrePrimeDGold) Found 18 items to load (0ms)'
            '121.200 Sys [Info]: ResourceLoader 0x2 (/Lotus/Types/Game/Projections/T2VoidProjectionStyanaxPrimeBSilver) Found 18 items to load (0ms)'
            '121.300 Sys [Info]: ResourceLoader 0x3 (/Lotus/Types/Game/Projections/T2VoidProjectionStyanaxPrimeBSilver) Found 18 items to load (0ms)'
            '200.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/TauVoidRelics/DVRCOpened0190TheGambler'
            '200.010 Sys [Info]: Spot-building /Lotus/Types/PickUps/VoidTearSealerBuffWarframe'
            '300.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/TauVoidRelics/DVRCOpened0190TheGambler')
        $t = @($rl.events | Where-Object { $_.kind -eq 'fissure' }).text
        ($t -contains 'Relic closed (1 this mission): you got a melee weapon buff') -and ($t -contains 'Your relic''s reward: Paris Prime Lower Limb') -and
        ($t -contains 'Relic chosen: Meso V13 Relic (Exceptional)') -and ($t -contains 'Relic closed (2 this mission): ability range and strength doubled') -and ($t -contains 'Relic closed (3 this mission): you got a buff') -and
        $rl.activity.relicsOpened -eq 3 -and @($rl.activity.relicRolls).Count -eq 1 -and (ConvertTo-PantheonLiveItemName 'LavosPrimeChassisBlueprint') -eq 'Lavos Prime Chassis Blueprint'
    }
    Test-Check 'Boss chance in the next minute (the gauge over the game; 10 s until 2026-12-13): none for 3 minutes after a kill, about half in the likely minute, nearly full at the end, only rising, the curve kept' {
        $gw = @{ base = [long]1000000; gaps = @(230, 231, 242, 248, 268, 271, 281, 298, 301, 301, 302, 307, 307, 309, 314, 329, 342, 347, 356, 390, 393, 402, 413, 476, 528) }
        $c1 = Get-PantheonLiveBossChance -Window $gw -NowMs (1000000 + 60000)
        $c2 = Get-PantheonLiveBossChance -Window $gw -NowMs (1000000 + 310000) -Curve $c1.curve
        $c3 = Get-PantheonLiveBossChance -Window $gw -NowMs (1000000 + 580000) -Curve $c1.curve
        $rising = $true; for ($i = 1; $i -lt $c1.curve.Count; $i++) { if ($c1.curve[$i] -lt $c1.curve[$i - 1]) { $rising = $false } }
        $c1.now -lt 0.01 -and $c2.now -gt 0.45 -and $c2.now -lt 0.6 -and $c3.now -gt 0.95 -and $rising -and $c1.end -eq 588 -and
        $null -eq (Get-PantheonLiveBossChance -Window @{ base = [long]1; gaps = $null } -NowMs 5)
    }
    Test-Check 'Boss chance (2026-12-15): written out in one loop, the arithmetic gives the numbers its three script blocks gave (five moments and the curve''s sum, worked out with the old code); a curve is worked out once for each set of gaps, so an ask without one gets the curve already made' {
        $gk = @{ base = [long]1000000; gaps = @(230, 231, 242, 248, 268, 271, 281, 298, 301, 301, 302, 307, 307, 309, 314, 329, 342, 347, 356, 390, 393, 402, 413, 476, 528) }
        $gkFirst = Get-PantheonLiveBossChance -Window $gk -NowMs (1000000 + 60000)
        $gkNear = { param([double]$gkGot, [double]$gkWant) [Math]::Abs($gkGot - $gkWant) -lt 1e-9 }
        $gkAt = { param([double]$gkSeconds) (Get-PantheonLiveBossChance -Window $gk -NowMs ([long](1000000 + 1000 * $gkSeconds)) -Curve $gkFirst.curve).now }
        $gkSum = 0.0; foreach ($gkPoint in $gkFirst.curve) { $gkSum += $gkPoint }
        $gkAgain = Get-PantheonLiveBossChance -Window @{ base = [long]5000000; gaps = @($gk.gaps) } -NowMs (5000000 + 60000)   # another window, the same gaps
        $gkOther = Get-PantheonLiveBossChance -Window @{ base = [long]1000000; gaps = @(100, 200) } -NowMs (1000000 + 60000)
        (& $gkNear $gkFirst.now 4.2421606294434288E-07) -and (& $gkNear (& $gkAt 250) 0.39035590390301855) -and (& $gkNear (& $gkAt 310.4) 0.53389520246412736) -and
        (& $gkNear (& $gkAt 400) 0.60010219890982275) -and (& $gkNear (& $gkAt 580) 0.99) -and $gkFirst.curve.Count -eq 118 -and (& $gkNear $gkSum 50.296603216411263) -and
        [object]::ReferenceEquals($gkFirst.curve, $gkAgain.curve) -and -not [object]::ReferenceEquals($gkFirst.curve, $gkOther.curve) -and $gkOther.curve.Count -ne 118
    }
    Test-Check 'Forecast: the next boss and Black Rain windows from the survival clock, a kill and a rain start; a warning once per window' {
        $fc = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $fc -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX) - Test'
            '12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
            '13.000 Game [Info]: SpawnWeatherEffect: /Lotus/Fx/Levels/Tau/SentientCity/Weather/TauBlackRainWeather'
            '30.000 Script [Info]: SurvivalMission.lua: Survival: State Change: ENDLESS')
        $t0 = [long]$fc.logStartMs
        $ms = { param($s) $t0 + [long](1000 * $s) }
        $f1 = Get-PantheonLiveForecast -Activity $fc.activity
        $first = $f1.boss.after -eq 'clock' -and $f1.boss.from -eq (& $ms 175) -and $f1.boss.to -eq (& $ms 265) -and $f1.rain.after -eq 'clock' -and $f1.rain.likely -eq (& $ms 145)
        Add-PantheonLiveLines -Live $fc -Lines @(
            '140.000 Script [Info]: TauSentientCityEnemiesUtil.lua: Avatar TscSoldatoAvatar9 was destroyed during it''s enrage animation, exiting _RainCheck early'
            '200.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 210, ActiveJob: true, Recalculated Level: 210')
        $coming = -not (Get-PantheonLiveForecast -Activity $fc.activity).boss
        Add-PantheonLiveLines -Live $fc -Lines @(
            '212.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!'
            '240.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!')
        $f2 = Get-PantheonLiveForecast -Activity $fc.activity
        $after = $f2.boss.after -eq 'kill' -and $f2.boss.from -eq (& $ms 460) -and $f2.boss.likely -eq (& $ms 552) -and $f2.boss.likelyFrom -eq (& $ms 522) -and $f2.boss.likelyTo -eq (& $ms 582) -and $f2.boss.base -eq (& $ms 240) -and @($f2.boss.gaps).Count -eq 32 -and @($f1.boss.gaps).Count -eq 5 -and $f2.rain.after -eq 'start' -and $f2.rain.from -eq (& $ms 420)
        $lines = @($fc.events | Where-Object { $_.kind -eq 'forecast' }).text; $h = [char]0x00BD   # ½ (this file is read as ANSI)
        $told = ($lines -contains ('Next boss most likely in 4{0} min to 5{0} min (it can be 3{0} min to 9 min)' -f $h)) -and ($lines -contains ('Next Black Rain usually in about 6{0} min (4{0} min to 8{0} min)' -f $h))
        Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 400)
        $early = @($fc.events | Where-Object { $_.notify -and $_.kind -eq 'forecast' }).Count -eq 0
        $fc.fileLength = [long]$fc.offset + 1000   # the log not read up to now: no warning yet
        Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 480)
        $early = $early -and @($fc.events | Where-Object { $_.notify -and $_.kind -eq 'forecast' }).Count -eq 0
        $fc.fileLength = [long]$fc.offset
        Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 480); Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 490)
        $bossEarly = @($fc.events | Where-Object { $_.notify -and $_.text -like 'A boss*' }).Count -eq 0   # its likely minute is 522-582 s
        Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 530); Update-PantheonLiveForecast -Live $fc -NowMs (& $ms 540)
        $due = @($fc.events | Where-Object { $_.notify -and $_.kind -eq 'forecast' })
        $first -and $coming -and $after -and $told -and $early -and $bossEarly -and $due.Count -eq 2 -and ($due.text -contains 'A boss is most likely to spawn in the next minute') -and ($due.text -contains ('Black Rain is due: it usually starts within 2{0} min' -f $h))
    }
    Test-Check 'Forecast (2026-12-12): a helper started again in the middle of a window (Pantheon restarted or updated) does not warn of it a second time; the next window it does' {
        $rs = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $rs -Lines @(
            '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
            '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX) - Test'
            '12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
            '13.000 Game [Info]: SpawnWeatherEffect: /Lotus/Fx/Levels/Tau/SentientCity/Weather/TauBlackRainWeather'
            '30.000 Script [Info]: SurvivalMission.lua: Survival: State Change: ENDLESS'
            '140.000 Script [Info]: TauSentientCityEnemiesUtil.lua: Avatar TscSoldatoAvatar9 was destroyed during it''s enrage animation, exiting _RainCheck early'
            '212.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!'
            '240.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!')
        $r0 = [long]$rs.logStartMs
        Update-PantheonLiveForecast -Live $rs -NowMs ($r0 + 540000); Update-PantheonLiveForecast -Live $rs -NowMs ($r0 + 560000)
        $quiet = @($rs.events | Where-Object { $_.notify -and $_.kind -eq 'forecast' }).Count -eq 0
        Add-PantheonLiveLines -Live $rs -Lines @('600.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!', '620.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!')
        $nb = (Get-PantheonLiveForecast -Activity $rs.activity).boss
        Update-PantheonLiveForecast -Live $rs -NowMs ([long]$nb.likelyFrom + 5000)
        $quiet -and @($rs.events | Where-Object { $_.notify -and $_.text -like 'A boss*' }).Count -eq 1
    }
    Test-Check 'Portau (s59): card ids (1-52 four suits of A..K, 53-56 Jokers) and the 2/4/7 scores' {
        (ConvertTo-PantheonPortauCard 39) -eq 'K' -and (ConvertTo-PantheonPortauCard 24) -eq 'J' -and (ConvertTo-PantheonPortauCard 49) -eq '10' -and
        (ConvertTo-PantheonPortauCard 54) -eq 'JK' -and $null -eq (ConvertTo-PantheonPortauCard 'nil') -and
        (Get-PantheonPortauPoints -Board @('card', $null, $null, $null, $null, $null, 'joker', $null, $null, $null, $null, $null, $null) -Slot 3) -eq 7 -and
        (Get-PantheonPortauPoints -Board @('card', $null, $null, $null, $null, $null, 'joker', $null, $null, $null, $null, $null, $null) -Slot 4) -eq 4 -and
        (Get-PantheonPortauPoints -Board @('card', $null, $null, $null, $null, $null, 'joker', $null, $null, $null, $null, $null, $null) -Slot 12) -eq 2 }
    # (s59) Challenges as the log tells them (the owner's Fornax missions of 2026-12-11).
    $ch = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ch -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '5.000 Sys [Info]: Display Progress: SeasonWeeklyHardHighGround'
        '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST (FORNAX)'
        '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
        '22.000 Script [Info]: TauChallengeMgr.lua: Beginning challenge mission: /Lotus/Types/Challenges/Tau/TauKillEximusEasyChallenge'
        '22.001 Script [Info]: TauChallengeMgr.lua: Setting JobChallengeState to 0. ''IN PROGRESS'''
        '30.000 Sys [Info]: Display Progress: CasinoNodeBChallenge'
        '30.000 Sys [Info]: Created /Lotus/Interface/ChallengePopUp.swf'
        '30.002 Sys [Info]: Display Progress: CasinoNodeBChallenge'
        '40.000 Sys [Info]: Display Progress: CasinoNodeBChallenge'
        '40.002 Sys [Info]: Display Progress: CasinoNodeBChallenge'
        '41.000 Sys [Info]: LotusProfileData::NotifyWorldStateChallengeCompleted for faction upgrade challenge /Lotus/Types/Challenges/FactionUpgrades/CasinoNodeBChallenge'
        '45.000 Sys [Info]: Display Progress: DocksNodeCChallenge'
        '50.000 Script [Info]: TauChallengeMgr.lua: Setting JobChallengeState to 1. ''COMPLETE'''
    )
    $chv = Get-PantheonLiveView -Live $ch -NowMs 1797013000000; $cha = $chv.activity; $cht = @($chv.events).text
    Test-Check 'Live challenges (s59): each step the game showed (its two lines one step), each finished one, and a bounty''s own challenge, named in words (a Fornax Ante rank by its hub, rank and task, with the screen''s target)' {
        @($cha.challenges).Count -eq 2 -and $cha.challenges[0].name -eq 'Lastbloom Lounge Fornax Ante 2' -and $null -eq $cha.challenges[0].target -and $cha.challenges[0].steps -eq 2 -and $cha.challenges[0].doneAt -gt 0 -and
        $cha.challenges[1].name -eq 'Manifold 90-BF Fornax Ante 3: Complete bounties' -and $cha.challenges[1].target -eq 20 -and $cha.challenges[1].steps -eq 1 -and $cha.challenges[1].doneAt -eq 0 -and
        $cha.job.name -eq 'Kill Eximus (easy)' -and $cha.job.doneAt -gt 0 -and
        ($cht -contains 'Challenge step: Nightwave elite weekly: High Ground') -and ($cht -contains 'Challenge step: Lastbloom Lounge Fornax Ante 2 (2 this mission)') -and
        ($cht -contains 'Challenge complete: Lastbloom Lounge Fornax Ante 2') -and ($cht -contains 'Bounty challenge: Kill Eximus (easy)') -and ($cht -contains 'Bounty challenge done: Kill Eximus (easy)') -and
        @($chv.events | Where-Object { $_.kind -eq 'challenge' -and $_.notify }).Count -eq 0 -and
        (ConvertTo-PantheonLiveChallengeName -Key 'TauKillBlackRainEnemiesVeryHardChallenge') -eq 'Kill Black Rain Enemies (very hard)' -and
        (ConvertTo-PantheonLiveChallengeName -Key 'JunkyardNodeEChallenge') -eq 'Elder Rustgarden Fornax Ante 5: Kill Vomvalysts' -and (Get-PantheonLiveChallengeTarget -Key 'JunkyardNodeEChallenge') -eq 100 -and
        (ConvertTo-PantheonLiveChallengeName -Key 'DocksNodeAChallenge') -eq 'Manifold 90-BF Fornax Ante 1: Collect chips on the Fornax Ringway' -and (ConvertTo-PantheonLiveChallengeName -Key 'HarborNodeCChallenge') -eq 'Harbor Fornax Ante 3' }
    Test-Check 'Live C2: a companion down and revive are kept; converted enemies and Railjack crew are not; the owner "killed" beside a Sentinel death is the Sentinel' {
        $wd[2].what -eq 'companion' -and $wd[2].revivedAt -gt 0 -and ($wt -contains 'A companion was revived') -and -not ($wt -match 'Drowner|RJCrew|You were killed') -and
        $wa.companionDeaths -eq 1 -and ($wt -contains 'Your companion died') }
    Test-Check 'Live C2: a teammate leaving is told; a "migration" just after loading is not, one later is; 3 Jesters; a Bypass key; two use lines seconds apart are one use; gear XP added by item' {
        (@($wa.left) -join ',') -eq 'OtherTenno' -and ($wt -contains 'OtherTenno left the squad') -and $wa.migrations -eq 1 -and $wa.jesters -eq 3 -and $wa.bypassKeys -eq 1 -and $wa.bypassUsed -eq 1 -and
        @($wa.used).Count -eq 2 -and @($wa.used)[0].xp -eq 5000 -and @($wa.used)[1].itemId -eq '0123456789abcdef01234568' }
    # --- Plan 46: the boss bar on screen, matched to the log's bosses ---
    if (-not ('Pantheon.Vision' -as [type])) { Add-Type -AssemblyName System.Drawing; Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $repoRoot 'helper\PantheonVision.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing, System.Core }
    # (2026-12-13, the owner's Joker) The chime: G C E G bells in noise, at a whisper and loud, is heard; the noise alone is not.
    $mkSound = { param([double]$gain, [bool]$bell)
        $rng = New-Object System.Random 7; $n = 4800; $m = New-Object float[] $n
        for ($i = 0; $i -lt $n; $i++) {
            $v = ($rng.NextDouble() - 0.5) * 0.2
            if ($bell) { foreach ($f in 1578, 2106, 2652, 3156) { $v += 0.05 * [math]::Sin(2 * [math]::PI * $f * $i / 48000) } }
            $m[$i] = [float]($v * $gain)
        }
        $db = 0.0; [Pantheon.Chime]::Rings($m, 0, $n, 48000, [ref]$db)
    }
    Test-Check 'Vision (2026-12-13): a Joker''s chime is heard quiet or loud, and noise alone is not' {
        (& $mkSound 0.01 $true) -and (& $mkSound 1.0 $true) -and -not (& $mkSound 1.0 $false) -and -not (& $mkSound 0.01 $false)
    }
    # The box as measured on the owner's gauntlet (s59): centred, 608 px long on a 1080-high frame, health/armour on rows
    # 87-94, shields on rows 106-114, the empty part a blue-grey track.
    $frame = { param([string]$kind)
        $b = New-Object System.Drawing.Bitmap 1920, 1080, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::FromArgb(40, 44, 52))
        $br = { param($r, $gg, $bb) New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb($r, $gg, $bb)) }
        $track = & $br 76 97 98
        if ($kind -in 'hurt', 'grey') { $g.FillRectangle($track, 656, 87, 608, 8); $g.FillRectangle($track, 656, 106, 608, 9) }
        if ($kind -eq 'hurt') { $g.FillRectangle((& $br 206 40 40), 656, 87, 365, 8); $g.FillRectangle((& $br 138 233 165), 1021, 87, 40, 8); $g.FillRectangle((& $br 0 214 255), 656, 106, 608, 9) }
        if ($kind -eq 'grey') { $g.FillRectangle((& $br 90 92 89), 656, 87, 608, 8); $g.FillRectangle((& $br 230 230 230), 945, 84, 30, 14) }
        if ($kind -eq 'wall') { $g.FillRectangle((& $br 200 30 30), 500, 60, 900, 80) }
        if ($kind -eq 'low') { $g.FillRectangle((& $br 206 40 40), 656, 500, 608, 8) }
        $g.Dispose(); return $b }
    $rb = @{}; foreach ($k in 'hurt', 'grey', 'wall', 'low') { $bb = & $frame $k; $rb[$k] = [Pantheon.Vision]::ReadBossBar($bb); $bb.Dispose() }
    Test-Check 'Boss bar: read at its measured place: health left, the green damage still to come, the shield bar, a grey bar (can''t be hurt) across its marker; a red wall and a bar lower down are not it' {
        $h = $rb['hurt']; $gr = $rb['grey']
        $h.Found -and $h.Colour -eq 'health' -and [Math]::Abs($h.Fill - 0.6) -lt 0.01 -and [Math]::Abs($h.Damage - 0.066) -lt 0.01 -and $h.Shield -gt 0.99 -and -not $h.Invulnerable -and
        $gr.Found -and $gr.Invulnerable -and $gr.Fill -gt 0.99 -and $gr.Shield -lt 0 -and -not $rb['wall'].Found -and -not $rb['low'].Found }
    $bl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $bl -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '25.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURVIVAL (FORNAX)'
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999'
        '100.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 200, ActiveJob: true')
    $t0 = $bl.logStartMs   # the log's second 0
    $winComing = Test-PantheonLiveBossWindow -Live $bl -NowMs ($t0 + 101000)
    Add-PantheonLiveLines -Live $bl -Lines @('110.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!')
    foreach ($s in 0..60) { $at = $t0 + 108000 + $s * 500; Add-PantheonLiveBarSample -Live $bl -At $at -Seen ($s -lt 20 -or $s -gt 24) -Fill $(if ($s -lt 20) { 1 } else { 0.25 }) -Grey ($s -ge 30 -and $s -le 35) -Shield 0.5 }
    Add-PantheonLiveLines -Live $bl -Lines @('138.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!')
    foreach ($s in 0..6) { Add-PantheonLiveBarSample -Live $bl -At ($t0 + 139000 + $s * 500) -Seen $false }
    $winAfter = Test-PantheonLiveBossWindow -Live $bl -NowMs ($t0 + 160000)
    $bv = (Get-PantheonLiveView -Live $bl -NowMs ($t0 + 160000)).activity
    $bar = @($bv.bosses)[0].bar
    Test-Check 'Boss bar: looked for only while a boss is announced or alive or just killed; a boss gone from the screen for 3 s makes two spans, joined for it: first shown, last gone, time on screen, how full it was last, how long it was grey' {
        $winComing -and -not $winAfter -and @($bv.bosses).Count -eq 1 -and $bar -and @($bl.activity.barSpans).Count -eq 2 -and
        $bar.shownAt -eq ($t0 + 108000) -and $bar.shownAfterSpawnMs -eq -2000 -and $bar.goneAt -eq ($t0 + 138000) -and $bar.goneAfterKillMs -eq 0 -and $bar.onScreenMs -eq 27000 -and $bar.spans -eq 2 -and $bar.fill -eq 0.25 -and $bar.shield -eq 0.5 -and $bar.greyMs -eq 2500 -and -not $bar.greyNow }
    # --- (s59) The objective panel's numbers, read from the screen ---
    $pf = New-Object System.Drawing.Bitmap 1920, 1080
    $pg = [System.Drawing.Graphics]::FromImage($pf); $pg.Clear([System.Drawing.Color]::FromArgb(30, 34, 40)); $pg.TextRenderingHint = 'AntiAliasGridFit'
    $pfont = New-Object System.Drawing.Font 'Arial', 13, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    # One character at a time, at the last one's width, so no two touch (the game's font keeps them apart;
    # Arial's 2 and / meet) and no gap looks like a space.
    $ptypo = [System.Drawing.StringFormat]::GenericTypographic
    $pdraw = { param($s, $brush, $x, $y) foreach ($ch in [char[]]$s) { $pg.DrawString([string]$ch, $pfont, $brush, [single]$x, [single]$y, $ptypo); $x += [math]::Ceiling($pg.MeasureString([string]$ch, $pfont, (New-Object System.Drawing.PointF 0, 0), $ptypo).Width) } }
    & $pdraw '47%' ([System.Drawing.Brushes]::Gainsboro) 114 134
    & $pdraw '12/50' (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 70, 70))) 114 180
    & $pdraw '09:35' ([System.Drawing.Brushes]::Gainsboro) 40 230
    $pg.Dispose()
    $parea = New-Object System.Drawing.Rectangle 30, 60, 430, 260
    $plines = [Pantheon.Vision]::PanelShapes($pf, $parea)
    $pcounts = @($plines | ForEach-Object { $_.Glyphs.Count }) -join ','
    # Teach the drawn characters as themselves, then read them back.
    $plab = @(); $pbits = @(); $pasp = @(); $prise = @()
    $ptexts = @('47%', '12/50', '09:35')
    for ($i = 0; $i -lt [math]::Min(3, $plines.Count); $i++) { $ln = $plines[$i]; for ($k = 0; $k -lt $ln.Glyphs.Count -and $k -lt $ptexts[$i].Length; $k++) { $gl = $ln.Glyphs[$k]; $plab += [string]$ptexts[$i][$k]; $pbits += $gl.Bits; $pasp += ($gl.X1 - $gl.X0 + 1) / [double]$ln.Height; $prise += ($gl.Y1 - $gl.Y0 + 1) / [double]$ln.Height } }
    [Pantheon.Vision]::SetPanelGlyphs([string[]]$plab, [string[]]$pbits, [double[]]$pasp, [double[]]$prise)
    [Pantheon.Vision]::ReadPanelText($plines)
    $ptok = @([Pantheon.Vision]::PanelTokens($plines))
    $pf.Dispose()
    Test-Check 'Panel reader (s59): a panel''s lines are cut into characters (the dots of % and : joined; grey and red text alike), read with taught shapes, and become a percentage, a fraction and a timer' {
        $pcounts -eq '3,5,5' -and (@($plines | ForEach-Object { $_.Text }) -join '|') -eq '47%|12/50|09:35' -and
        $ptok.Count -eq 3 -and $ptok[0].Kind -eq 'percent' -and $ptok[0].Value -eq 47 -and $ptok[1].Kind -eq 'fraction' -and $ptok[1].Value -eq 12 -and $ptok[1].Of -eq 50 -and $ptok[2].Kind -eq 'timer' -and $ptok[2].Value -eq 575 }
    $pj = Get-Content (Join-Path $repoRoot 'helper\panel-glyphs.json') -Raw | ConvertFrom-Json
    $pjLabels = @($pj.glyphs | ForEach-Object { $_.label } | Sort-Object -Unique) -join ''
    Test-Check 'Panel reader (s59): the taught characters ship with every digit, %, / and : and letters, each a 16x16 shape' {
        $pjLabels -eq '%/:?0123456789' -and @($pj.glyphs | Where-Object { $_.bits.Length -ne 256 -or $_.bits -match '[^01]' }).Count -eq 0 }
    # The live side: each mode's values from one look's tokens, two looks to take a value, alerts at 75/50/25 and under 20.
    $pv = @{
        sv = ConvertTo-PantheonPanelValues -Mode 'survival' -Tokens @(@{ kind = 'percent'; value = 47; x = 114; y = 145 }, @{ kind = 'timer'; value = 575; x = 40; y = 225 })
        md = ConvertTo-PantheonPanelValues -Mode 'mirrordefense' -Tokens @(@{ kind = 'number'; value = 7150; x = 113; y = 134 }, @{ kind = 'fraction'; value = 7; of = 50; x = 113; y = 134 }, @{ kind = 'number'; value = 43919; x = 78; y = 181 })
        va = ConvertTo-PantheonPanelValues -Mode 'armageddon' -Tokens @(@{ kind = 'number'; value = 25000; x = 235; y = 152; after = $true }, @{ kind = 'number'; value = 16580; x = 294; y = 192; after = $true }, @{ kind = 'number'; value = 29041; x = 278; y = 230; after = $true })
        vaNoRelic = ConvertTo-PantheonPanelValues -Mode 'armageddon' -Tokens @(@{ kind = 'number'; value = 16580; x = 294; y = 192; after = $true })
        ic = ConvertTo-PantheonPanelValues -Mode 'interception' -Tokens @(@{ kind = 'fraction'; value = 9; of = 10; x = 113; y = 178 }, @{ kind = 'percent'; value = 52; x = 280; y = 215 }, @{ kind = 'percent'; value = 3; x = 290; y = 262 })
    }
    Test-Check 'Panel values (s59): life support; the Mirror target''s health under its glyph counter (not the counter misread as 7150); the exodampers placed from the relic''s line (none without it); reactant and both sides'' %' {
        $pv.sv.lifeSupport.value -eq 47 -and $pv.md.glyphs.value -eq 7 -and $pv.md.glyphs.of -eq 50 -and $pv.md.target.value -eq 43919 -and
        $pv.va.relic.value -eq 25000 -and $pv.va.exodamperA.value -eq 16580 -and $pv.va.exodamperB.value -eq 29041 -and $pv.vaNoRelic.Count -eq 0 -and
        $pv.ic.reactant.value -eq 9 -and $pv.ic.tenno.value -eq 52 -and $pv.ic.opponent.value -eq 3 }
    $plv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $plv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode', '22.000 Script [Info]: Survival.lua: ENDLESS')
    $plv.activity.state = 'playing'; $plv.activity.objective.mode = 'survival'
    $pt0 = [long]$plv.activity.startedAt + 10000
    $look = { param([int]$v, [long]$at) Add-PantheonLivePanelSample -Live $plv -At $at -Tokens @(@{ kind = 'percent'; value = $v; x = 114; y = 145 }) }
    & $look 100 $pt0; $pOne = $plv.activity.objective.panel.lifeSupport
    & $look 100 ($pt0 + 2000); $pTwo = $plv.activity.objective.panel.lifeSupport.value
    & $look 3 ($pt0 + 4000); & $look 3 ($pt0 + 6000); $pJump = $plv.activity.objective.panel.lifeSupport.value   # a misread twice: a jump needs three
    & $look 70 ($pt0 + 30000); & $look 70 ($pt0 + 32000); & $look 69 ($pt0 + 34000)
    & $look 48 ($pt0 + 60000); & $look 48 ($pt0 + 62000); & $look 48 ($pt0 + 64000)
    & $look 18 ($pt0 + 120000); & $look 18 ($pt0 + 122000); & $look 17 ($pt0 + 124000)
    & $look 90 ($pt0 + 130000); & $look 90 ($pt0 + 132000); & $look 90 ($pt0 + 134000); & $look 70 ($pt0 + 160000); & $look 70 ($pt0 + 162000); & $look 70 ($pt0 + 164000)
    $pAlerts = @($plv.events | Where-Object { $_.kind -eq 'alert' } | ForEach-Object { $_.text })
    $pView = (Get-PantheonLiveView -Live $plv).activity.objective.panel
    Test-Check 'Panel values (s59): a value is taken at the second agreeing look, a big jump at the third; life support alerts at 75, 50, then under 20 (once each, confirmed by a later look near it) and again at 75 after a capsule refills it; the page gets the value' {
        -not $pOne -and $pTwo -eq 100 -and $pJump -eq 100 -and
        ($pAlerts -join '|') -eq 'Life support at 70%|Life support at 48%|Life support is under 20%: 18%!|Life support at 70%' -and
        @($plv.events | Where-Object { $_.kind -eq 'alert' -and $_.notify }).Count -eq 4 -and $pView.lifeSupport.value -eq 70 -and
        (Test-PantheonLivePanelWindow -Live $plv) }
    # --- (s59) Disruption: the conduit's timer, a countdown that agrees with itself when it falls with the clock ---
    $dlv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $dlv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST')
    $dlv.activity.state = 'playing'; $dlv.activity.objective.mode = 'disruption'
    $dt0 = [long]$dlv.activity.startedAt + 60000
    $dTok = { param($v) @(@{ kind = 'number'; value = 2; x = 116; y = 110; after = $true }, @{ kind = 'timer'; value = $v; x = 325; y = 276; after = $true }, @{ kind = 'timer'; value = 59; x = 325; y = 120; after = $false }) }
    $dFirst = (ConvertTo-PantheonPanelValues -Mode 'disruption' -Tokens (& $dTok 120))
    Add-PantheonLivePanelSample -Live $dlv -At $dt0 -Tokens (& $dTok 120)
    $dOne = $dlv.activity.objective.panel.conduitTime
    Add-PantheonLivePanelSample -Live $dlv -At ($dt0 + 2000) -Tokens (& $dTok 118)
    $dTwo = $dlv.activity.objective.panel.conduitTime
    Add-PantheonLivePanelSample -Live $dlv -At ($dt0 + 4000) -Tokens (& $dTok 80)   # a misread, not a countdown
    $dMis = $dlv.activity.objective.panel.conduitTime.value
    Test-Check 'Disruption panel (s59): the conduit''s timer is the one on a line of words under the conduits (not the round, not a timer higher up); taken when a later look has it fallen by the time between them, a misread jump not' {
        @($dFirst.Keys) -join ',' -eq 'conduitTime' -and $dFirst.conduitTime.value -eq 120 -and -not $dOne -and $dTwo.value -eq 118 -and $dMis -eq 118 -and
        (Test-PantheonLivePanelWindow -Live $dlv) }
    # --- (s59) Reactant in a fissure: teammates' counts in the squad panel, the player's from the panel's ring ---
    $sq = New-Object System.Drawing.Bitmap 1920, 1080
    $sg = [System.Drawing.Graphics]::FromImage($sq); $sg.Clear([System.Drawing.Color]::FromArgb(25, 28, 32)); $sg.TextRenderingHint = 'AntiAliasGridFit'
    $sqFont = New-Object System.Drawing.Font 'Arial', 12, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
    $cyanB = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(40, 190, 230)); $boxB = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(70, 70, 72))
    $sqCx = 1920 - 242
    foreach ($row in @(@(192, '10'), @(247, '4'))) {
        $sg.FillEllipse($cyanB, $sqCx - 7, $row[0], 14, 24)
        $sg.FillRectangle($boxB, $sqCx - 17, $row[0] + 25, 34, 14)
        $sg.DrawString($row[1], $sqFont, [System.Drawing.Brushes]::White, $sqCx - 8, $row[0] + 25)
    }
    # The ring: a white arc of 4 tenths from the top, clockwise, round a white drop icon.
    $sg.DrawArc((New-Object System.Drawing.Pen ([System.Drawing.Color]::White), 4), 41, 137, 59, 58, -90, 144)
    $sg.FillEllipse([System.Drawing.Brushes]::White, 65, 156, 11, 19)
    $sg.Dispose()
    $sqRows = @([Pantheon.Vision]::SquadRows($sq))
    $sqShapes = @($sqRows | ForEach-Object { @($_.Glyphs).Count }) -join ','
    $slab = @(); $sbits = @(); $sasp = @()
    $stexts = @('10', '4'); for ($i = 0; $i -lt [math]::Min(2, $sqRows.Count); $i++) { for ($k = 0; $k -lt $sqRows[$i].Glyphs.Count; $k++) { $gl = $sqRows[$i].Glyphs[$k]; $slab += [string]$stexts[$i][$k]; $sbits += $gl.Bits; $sasp += ($gl.X1 - $gl.X0 + 1) / [double]($gl.Y1 - $gl.Y0 + 1) } }
    [Pantheon.Vision]::SetSquadGlyphs([string[]]$slab, [string[]]$sbits, [double[]]$sasp)
    $sqText = @([Pantheon.Vision]::SquadRows($sq) | ForEach-Object { $_.Text }) -join '|'
    $sqRing = [Pantheon.Vision]::ReactantRing($sq, 70.5, 166)
    # (s59) Other screen heights: the digits taught at 1080 and 1440 (as the shipped ones are taught at several heights)
    # read the same panel at 1260, a height not taught; the ring is measured in step with the height.
    $sqAt = { param($h) $b2 = New-Object System.Drawing.Bitmap ([int](1920 * $h / 1080)), $h; $g2 = [System.Drawing.Graphics]::FromImage($b2); $g2.InterpolationMode = 'HighQualityBicubic'; $g2.DrawImage($sq, 0, 0, $b2.Width, $h); $g2.Dispose(); $b2 }
    $sq1440 = & $sqAt 1440; $sqRows1440 = @([Pantheon.Vision]::SquadRows($sq1440)); $sq1440.Dispose()
    for ($i = 0; $i -lt [math]::Min(2, $sqRows1440.Count); $i++) { for ($k = 0; $k -lt [math]::Min($sqRows1440[$i].Glyphs.Count, $stexts[$i].Length); $k++) { $gl = $sqRows1440[$i].Glyphs[$k]; $slab += [string]$stexts[$i][$k]; $sbits += $gl.Bits; $sasp += ($gl.X1 - $gl.X0 + 1) / [double]($gl.Y1 - $gl.Y0 + 1) } }
    [Pantheon.Vision]::SetSquadGlyphs([string[]]$slab, [string[]]$sbits, [double[]]$sasp)
    $sqBig = & $sqAt 1260
    $sqBigText = @([Pantheon.Vision]::SquadRows($sqBig) | ForEach-Object { $_.Text }) -join '|'; $sqBigRing = [Pantheon.Vision]::ReactantRing($sqBig, 70.5, 166); $sqBig.Dispose()
    $sq.Dispose()
    $sqj = Get-Content (Join-Path $repoRoot 'helper\squad-glyphs.json') -Raw | ConvertFrom-Json
    Test-Check 'Reactant on screen (s59): each cyan drop in the squad panel gives a row, its number read from the grey box under it with taught digits; the ring round the panel''s drop icon gives the player''s count (4 tenths lit = 4); the same at a height between the taught ones; the digits ship' {
        $sqShapes -eq '2,1' -and $sqText -eq '10|4' -and $sqRing -eq 4 -and $sqBigText -eq '10|4' -and $sqBigRing -eq 4 -and
        (@($sqj.glyphs | ForEach-Object { $_.label } | Sort-Object -Unique) -join '') -eq '?0123456789' -and @($sqj.glyphs | Where-Object { $_.bits.Length -ne 256 }).Count -eq 0 }
    $rl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rl -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_TERRITORY with location TestNode')
    $rl.self = 'Me'; $ra = $rl.activity; $ra.state = 'playing'; $ra.fissure = $true; $ra.objective.mode = 'interception'
    [void]$ra.players.Clear(); foreach ($p in 'Me', 'Ann', 'Bo') { [void]$ra.players.Add($p) }; $ra.squad = 3
    $rt0 = [long]$ra.startedAt + 5000
    $rlook = { param([long]$at, [string]$ann, [string]$bo, [int]$own) Add-PantheonLiveSquadSample -Live $rl -At $at -Rows @(@{ y = 192; text = $ann }, @{ y = 247; text = $bo }) -Own $own }
    & $rlook $rt0 '0' '0' 0; & $rlook ($rt0 + 2000) '0' '0' 0
    & $rlook ($rt0 + 20000) '2' '?' 1; & $rlook ($rt0 + 22000) '2' '1' 1; & $rlook ($rt0 + 24000) '0' '1' 1   # a misread 0 once
    $rMid = (Get-PantheonLiveView -Live $rl).activity.reactant
    & $rlook ($rt0 + 40000) '6' '1' 1; & $rlook ($rt0 + 42000) '6' '1' 1
    & $rlook ($rt0 + 50000) '7' '1' 1; & $rlook ($rt0 + 52000) '7' '1' 1
    $rv = (Get-PantheonLiveView -Live $rl).activity.reactant
    $rHints = @($rl.events | Where-Object { $_.kind -eq 'hint' } | ForEach-Object { $_.text })
    Test-Check 'Reactant live (s59): a count is taken at two agreeing looks and never drops on one misread; rows are the teammates in the order they joined; "Ann is where the reactant is" once when she gains 3 or more in a minute and the player 3 fewer; only in a fissure with others' {
        $rMid.own -eq 1 -and ($rMid.mates | ForEach-Object { "$($_.name)=$($_.value)" }) -join ',' -eq 'Ann=2,Bo=1' -and
        ($rv.mates | ForEach-Object { "$($_.name)=$($_.value)" }) -join ',' -eq 'Ann=7,Bo=1' -and
        $rHints.Count -eq 1 -and $rHints[0] -eq 'Ann is where the reactant is: +6 in the last minute, you +1' -and
        (Test-PantheonLiveSquadWindow -Live $rl) -and -not $(try { $ra.fissure = $false; Test-PantheonLiveSquadWindow -Live $rl } finally { $ra.fissure = $true }) }
    Test-Check 'Reactant live: no "where the reactant is" hint while the player''s own count is not read (it was taken as 0, and the hint came with the relic full)' {
        $ru = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $ru -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode')
        $ru.self = 'Me'; $rua = $ru.activity; $rua.state = 'playing'; $rua.fissure = $true; $rua.objective.mode = 'survival'
        [void]$rua.players.Clear(); foreach ($p in 'Me', 'Ann') { [void]$rua.players.Add($p) }; $rua.squad = 2
        $ut = [long]$rua.startedAt + 5000
        foreach ($s in @(@(0, '0'), @(2000, '0'), @(40000, '6'), @(42000, '6'))) { Add-PantheonLiveSquadSample -Live $ru -At ($ut + $s[0]) -Rows @(@{ y = 192; text = $s[1] }) -Own -1 }
        @($ru.events | Where-Object { $_.kind -eq 'hint' }).Count -eq 0 -and (Get-PantheonLiveView -Live $ru).activity.reactant.mates[0].value -eq 6
    }
    # --- (s59, plan 46 C6) Toasts over the game: only notify events, new since the last look, at most 20 s old ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Overlay.psm1') -Force
    $ol = New-PantheonLiveState -Path 'none'
    $olSeen = @{ id = $null }
    Add-PantheonLiveLines -Live $ol -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST')
    $olNow = [long]$ol.activity.startedAt + 60000
    $olFirst = @(Get-PantheonOverlayToasts -Live $ol -Seen $olSeen -NowMs $olNow)
    $ol.activity.state = 'playing'; $ol.activity.objective.mode = 'survival'
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 30000) -Tokens @(@{ kind = 'percent'; value = 60; x = 114; y = 145 })
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 28000) -Tokens @(@{ kind = 'percent'; value = 60; x = 114; y = 145 })
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 26000) -Tokens @(@{ kind = 'percent'; value = 60; x = 114; y = 145 })   # 'Life support at 60%', 26 s ago: too old
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 6000) -Tokens @(@{ kind = 'percent'; value = 45; x = 114; y = 145 })
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 4000) -Tokens @(@{ kind = 'percent'; value = 45; x = 114; y = 145 })
    Add-PantheonLivePanelSample -Live $ol -At ($olNow - 2000) -Tokens @(@{ kind = 'percent'; value = 45; x = 114; y = 145 })
    [void]$ol.events.Add([ordered]@{ id = $ol.nextEventId; at = $olNow - 1000; kind = 'objective'; text = 'Not for the overlay'; notify = $false }); $ol.nextEventId++
    $olToasts = @(Get-PantheonOverlayToasts -Live $ol -Seen $olSeen -NowMs $olNow)
    $olAgain = @(Get-PantheonOverlayToasts -Live $ol -Seen $olSeen -NowMs $olNow)
    Test-Check 'Overlay toasts (s59, C6): the first look only marks where the events are; then the new notify events of the last 20 s, each once (an alert yes; a plain event or an older alert no)' {
        $olFirst.Count -eq 0 -and $olToasts.Count -eq 1 -and $olToasts[0].text -eq 'Life support at 45%' -and $olToasts[0].kind -eq 'alert' -and $olAgain.Count -eq 0 }
    $olSet = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"liveOverlay":"off"}'
    $olBad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"liveOverlay":"maybe"}'
    $olRead = (Invoke-TestRequest -Path '/api/settings' -Headers $setAuth).Body | ConvertFrom-Json
    [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $setAuth -Body '{"liveOverlay":"on"}')
    Test-Check 'Overlay setting (s59, C6): liveOverlay is on by default, can be turned off, and takes only on or off' {
        $olSet.Status -eq 200 -and $olBad.Status -eq 400 -and $olRead.settings.liveOverlay -eq 'off' }
    # (s59) In 0.1.36 to 0.1.38 the screen reader's first load threw under strict mode (a flag read before it was set),
    # so no alert showed over the game and no boss bar, panel or reactant was read. This process has the reader
    # loaded already, so the first load is tried in a fresh one, as the helper meets it.
    $freshScript = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-fresh-' + [guid]::NewGuid().ToString('N') + '.ps1')
    [IO.File]::WriteAllText($freshScript, @"
`$m = Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.Helper.psm1')' -Force -PassThru -DisableNameChecking
& `$m {
    try {
        `$v = Import-PantheonLiveVision
        `$b = New-Object System.Drawing.Bitmap 1920, 1080
        `$p = Read-PantheonLivePanel -Bitmap `$b; `$q = Read-PantheonLiveSquad -Bitmap `$b; `$b.Dispose()
        "vision=`$v panel=`$([Pantheon.Vision]::PanelGlyphCount -gt 0) squad=`$([Pantheon.Vision]::SquadGlyphCount -gt 0)"
    } catch { "threw: `$(`$_.Exception.Message)" }
}
"@)
    $fresh = @(powershell -NoProfile -ExecutionPolicy Bypass -File $freshScript 2>&1 | ForEach-Object { "$_" })
    Remove-Item -LiteralPath $freshScript -ErrorAction SilentlyContinue
    Test-Check 'Screen reader (s59): its first load in a fresh helper does not throw under strict mode, and the panel and squad readers load their taught characters' {
        ($fresh -join ' ') -match 'vision=True panel=True squad=True' -and -not (($fresh -join ' ') -match 'threw|cannot be retrieved') }
    # (2026-12-12) White text on a yellow background (the owner's Fornax survival): by each pixel's brightest channel the
    # percentage is lost in the background; read by its dimmest too, it is 72%.
    $yellowScript = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-yellow-' + [guid]::NewGuid().ToString('N') + '.ps1')
    [IO.File]::WriteAllText($yellowScript, @"
`$m = Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.Helper.psm1')' -Force -PassThru -DisableNameChecking
& `$m {
    [void](Import-PantheonLiveVision)
    `$crop = [System.Drawing.Image]::FromFile('$(Join-Path $repoRoot 'tests\fixtures\pictures\panel-life-support-yellow.png')')
    `$b = New-Object System.Drawing.Bitmap 1920, 1080
    `$g = [System.Drawing.Graphics]::FromImage(`$b); `$g.DrawImage(`$crop, 30, 60, `$crop.Width, `$crop.Height); `$g.Dispose(); `$crop.Dispose()
    `$t = Read-PantheonLivePanel -Bitmap `$b; `$b.Dispose()
    @(`$t | Where-Object { `$_.kind -eq 'percent' } | ForEach-Object { "`$(`$_.value)@`$(`$_.x)" }) -join ' '
}
"@)
    $yellow = @(powershell -NoProfile -ExecutionPolicy Bypass -File $yellowScript 2>&1 | ForEach-Object { "$_" }) -join ' '
    Remove-Item -LiteralPath $yellowScript -ErrorAction SilentlyContinue
    Test-Check 'Screen reader (2026-12-12): life support read on a yellow background (each pixel by its dimmest channel too)' { $yellow -match '(^| )72@11[0-9]( |$)' }
    # (2026-12-12, the owner's E Gate defense) The Warframe Cryopod's shields (cyan) and health (red), drawn touching as
    # 527436680 in a smaller font than the rest of the panel: told apart by colour, taken as the defense mode's values.
    $cryoScript = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-cryo-' + [guid]::NewGuid().ToString('N') + '.ps1')
    [IO.File]::WriteAllText($cryoScript, @"
`$m = Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.Helper.psm1')' -Force -PassThru -DisableNameChecking
& `$m {
    [void](Import-PantheonLiveVision)
    `$crop = [System.Drawing.Image]::FromFile('$(Join-Path $repoRoot 'tests\fixtures\pictures\panel-defense-cryopod.png')')
    `$b = New-Object System.Drawing.Bitmap 1920, 1080
    `$g = [System.Drawing.Graphics]::FromImage(`$b); `$g.DrawImage(`$crop, 30, 60, `$crop.Width, `$crop.Height); `$g.Dispose(); `$crop.Dispose()
    `$t = Read-PantheonLivePanel -Bitmap `$b; `$b.Dispose()
    `$v = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens `$t
    'shields=' + `$v.cryopodShields.value + ' health=' + `$v.cryopodHealth.value
}
"@)
    $cryo = @(powershell -NoProfile -ExecutionPolicy Bypass -File $cryoScript 2>&1 | ForEach-Object { "$_" }) -join ' '
    Remove-Item -LiteralPath $cryoScript -ErrorAction SilentlyContinue
    Test-Check 'Screen reader (2026-12-12): the defense cryopod''s shields 5,274 (cyan) and health 36,680 (red), drawn touching' { $cryo -match 'shields=5274 health=36680' }
    # (2026-12-12, the owner's defense on Belenus) Shields 0 and health 192,627 over a white ceiling: the red and cyan
    # numbers are read by their colour, and the health bar's end does not turn its 1 into a 5.
    $cryoW = @(powershell -NoProfile -ExecutionPolicy Bypass -Command ("`$m = Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.Helper.psm1')' -Force -PassThru -DisableNameChecking; & `$m { [void](Import-PantheonLiveVision); `$c = [System.Drawing.Image]::FromFile('$(Join-Path $repoRoot 'tests\fixtures\pictures\panel-defense-cryopod-white.png')'); `$b = New-Object System.Drawing.Bitmap 1920, 1080; `$g = [System.Drawing.Graphics]::FromImage(`$b); `$g.DrawImage(`$c, 30, 60, `$c.Width, `$c.Height); `$g.Dispose(); `$c.Dispose(); `$v = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens (Read-PantheonLivePanel -Bitmap `$b); 'shields=' + `$v.cryopodShields.value + ' health=' + `$v.cryopodHealth.value }") 2>&1 | ForEach-Object { "$_" }) -join ' '
    Test-Check 'Screen reader (2026-12-12): the cryopod read on a white background by its colours (shields 0, health 192,627)' { $cryoW -match 'shields=0 health=192627' }
    # (2026-12-12, the owner's Steel Path defense on Helene) Before its first boss a Steel Path mission with no clock has
    # a boss window without the points for the chance: the gauge step threw on every live update (no cryopod ring).
    $gsRoot = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-gauge-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory -Path $gsRoot)
    $gsErr = & (Get-Module Pantheon.Helper) { param($root)
        $lv = New-PantheonLiveState -Path 'none'; $lv.offset = 10; $lv.fileLength = 10
        $lv.activity = [ordered]@{ kind = 'mission'; state = 'playing'; name = 'Somewhere (Saturn) - THE STEEL PATH'; node = 'SolNode999'; steelPath = $true; startedAt = [long]1000; bosses = @(); pendingBossLevel = $null; blackRain = @{ possible = $false }; objective = [ordered]@{ mode = 'defense'; clockAt = $null; panel = $null } }
        # A stand-in overlay: with the game in front the step would start a real one over it from this test process (whose
        # end then stopped its thread: a .NET "pipeline has been stopped" box over the owner's game, 2026-12-12).
        $st = [pscustomobject]@{ Live = $lv; Settings = [pscustomobject]@{ ConfigRoot = $root }; GaugeCurve = $null; RainCurve = $null; Overlay = [pscustomobject]@{ Box = [hashtable]::Synchronized(@{ Ended = $false }) } }
        try { Update-PantheonBossGauge -State $st; '' } catch { $_.Exception.Message }
    } $gsRoot
    Remove-Item -LiteralPath $gsRoot -Recurse -Force -ErrorAction SilentlyContinue
    Test-Check 'Live (2026-12-12): the boss gauge step does not throw on a Steel Path mission with no clock (a window without points)' { -not $gsErr }
    # Its ring: shields and health together over the highest seen of each; looks agree within 15% (its shields refill).
    $cy = New-PantheonLiveState -Path 'none'
    $cy.activity = [ordered]@{ kind = 'mission'; state = 'playing'; objective = [ordered]@{ mode = 'defense'; panel = $null } }
    $cyTok = { param($s, $h) @(@{ kind = 'number'; value = $s; of = 0; x = 77; y = 145; after = $false; hue = 'cyan' }, @{ kind = 'number'; value = $h; of = 0; x = (77 + 11 * ([string]$s).Length); y = 145; after = $false; hue = 'red' }) }
    Add-PantheonLivePanelSample -Live $cy -At 10000 -Tokens (& $cyTok 5287 36680)
    Add-PantheonLivePanelSample -Live $cy -At 12000 -Tokens (& $cyTok 5221 36680)
    Add-PantheonLivePanelSample -Live $cy -At 14000 -Tokens (& $cyTok 4500 36680)
    Add-PantheonLivePanelSample -Live $cy -At 16000 -Tokens (& $cyTok 4400 36680)
    $cyr = Get-PantheonLiveCryopodRing -Activity $cy.activity -NowMs 16500
    # Spent shields: a 0 right before the health counts; a lone 0 does not.
    $cyZero = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens @(@{ kind = 'number'; value = 0; of = 0; x = 77; y = 145; after = $false; hue = 'cyan' }, @{ kind = 'number'; value = 192178; of = 0; x = 88; y = 145; after = $false; hue = 'red' })
    $cyLone = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens @(@{ kind = 'number'; value = 3; of = 0; x = 77; y = 145; after = $false; hue = 'cyan' })
    Test-Check 'Live (2026-12-12): the cryopod ring is its health (100%) with its shields as yes or no (4,400 left: yes), gone 10 s after the last look of its health' {
        $cyr -and $cyr.pct -eq 100 -and $cyr.shield -eq $true -and $cyr.y -eq 145 -and -not (Get-PantheonLiveCryopodRing -Activity $cy.activity -NowMs 27000) }
    # (2026-12-12, the owner's defense on Belenus) Pantheon started with the cryopod at 18%: the highest health seen is
    # not its full health; its bar's share (18.3%) gives it, and the ring and its alerts say about 18%, not 100%.
    $cb = New-PantheonLiveState -Path 'none'
    $cb.activity = [ordered]@{ kind = 'mission'; state = 'playing'; objective = [ordered]@{ mode = 'defense'; panel = $null } }
    $cbTok = { param($h) @(@{ kind = 'number'; value = 1746; of = 0; x = 78; y = 145; after = $false; hue = 'cyan' }, @{ kind = 'number'; value = $h; of = 0; x = 123; y = 145; after = $false; hue = 'red' }, @{ kind = 'bar'; value = 0.183; of = $null; x = 89; y = 145; after = $false; hue = 'red' }) }
    foreach ($i in 0..3) { Add-PantheonLivePanelSample -Live $cb -At (10000 + 2000 * $i) -Tokens (& $cbTok 36127) }
    $cbr = Get-PantheonLiveCryopodRing -Activity $cb.activity -NowMs 16500
    Test-Check 'Live (2026-12-12): the cryopod ring takes its full health from its bar when the highest seen is too low (18%, not 100%)' { $cbr -and $cbr.pct -eq 18 }
    $cbLow = @(powershell -NoProfile -ExecutionPolicy Bypass -Command ("`$m = Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.Helper.psm1')' -Force -PassThru -DisableNameChecking; & `$m { [void](Import-PantheonLiveVision); `$c = [System.Drawing.Image]::FromFile('$(Join-Path $repoRoot 'tests\fixtures\pictures\panel-defense-cryopod-low.png')'); `$b = New-Object System.Drawing.Bitmap 1920, 1080; `$g = [System.Drawing.Graphics]::FromImage(`$b); `$g.DrawImage(`$c, 30, 60, `$c.Width, `$c.Height); `$g.Dispose(); `$c.Dispose(); `$v = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens (Read-PantheonLivePanel -Bitmap `$b); 'shields=' + `$v.cryopodShields.value + ' health=' + `$v.cryopodHealth.value + ' bar=' + `$v.cryopodBar.value }") 2>&1 | ForEach-Object { "$_" }) -join ' '
    Test-Check 'Screen reader (2026-12-12): the cryopod at 18.7% (36,127 of about 192,700): its numbers and its bar read (0.17 to 0.20)' {
        $cbLow -match 'shields=1746 health=36127 bar=(0\.\d+)' -and [double]$Matches[1] -ge 0.17 -and [double]$Matches[1] -le 0.2 }
    # Shields spent and health falling: a look near the health taken is taken at once; the shields' fall takes three looks.
    foreach ($at in 18000, 20000, 22000) { Add-PantheonLivePanelSample -Live $cy -At $at -Tokens (& $cyTok 0 33012) }
    $cyr2 = Get-PantheonLiveCryopodRing -Activity $cy.activity -NowMs 22500
    $cyFast = $cy.activity.objective.panel['cryopodHealth'].at
    Test-Check 'Live (2026-12-12): spent shields turn the cryopod''s blue ring off; its health (33,012 of 36,680 = 90%) taken from the first look near it' { $cyr2 -and $cyr2.pct -eq 90 -and $cyr2.shield -eq $false -and $cyFast -eq 22000 }
    Test-Check 'Live (2026-12-12): spent cryopod shields (0 right before the health) are read; a lone small cyan number is not' {
        $cyZero.Contains('cryopodShields') -and $cyZero.cryopodShields.value -eq 0 -and $cyZero.cryopodHealth.value -eq 192178 -and -not $cyLone.Contains('cryopodShields') }
    # --- (s59) Trades with players and purchases from vendors, followed live ---
    $tl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tl -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '10.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade? You are offering'
        'Vitus Essence x 2'
        'and will receive from Trader the following:'
        'Platinum x 45')
    $tlOpen = @((Get-PantheonLiveView -Live $tl).trades).Count
    Add-PantheonLiveLines -Live $tl -Lines @(
        ', leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)'
        '15.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!, leftItem=/Menu/Confirm_Item_Ok)'
        '20.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/CircleOfHell/BrowseCosmetics'
        '21.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Types/Items/Test/TestArena'
        '22.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)')
    $tlMid = Get-PantheonLiveView -Live $tl
    Add-PantheonLiveLines -Live $tl -Lines @('22.200 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf', '30.000 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf')
    $tv = Get-PantheonLiveView -Live $tl
    $tEv = @($tv.events | Where-Object { $_.kind -in 'trade', 'purchase' } | ForEach-Object { $_.text })
    Test-Check 'Live trades (s59): a trade question over several lines is read once it ends, its outcome from the next line; a vendor purchase once its purchased screen shows; each goes on the timeline once; who it was with (2026-12-12)' {
        $tlOpen -eq 0 -and @($tlMid.trades).Count -eq 1 -and @($tlMid.purchases | Where-Object { $_.outcome -eq 'done' }).Count -eq 0 -and
        $tv.trades[0].outcome -eq 'done' -and $tv.trades[0].platinumGot -eq 45 -and $tv.trades[0].gave[0].count -eq 2 -and
        @($tv.purchases).Count -eq 1 -and $tv.purchases[0].outcome -eq 'done' -and $tv.purchases[0].via -eq '/Lotus/Language/CircleOfHell/BrowseCosmetics' -and
        $tEv.Count -eq 2 -and $tEv[0] -eq 'Trade done with Trader: gave Vitus Essence x2; got 45 platinum' -and $tEv[1] -eq 'Bought Test Arena' -and
        $tv.trades[0].with -eq 'Trader' }
    Test-Check 'EE.log trades (2026-12-12): the live reader closes the question at ", title= leftItem="' { $lv = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $lv -Lines @(($rLog -split "`n") | Select-Object -Skip 1); $lv.tradeOpen -eq $false }
    # --- (s59) Each mode's progress, in the lines the owner's gauntlet logged (2026-12-10) ---
    $mode = { param([string]$mt, [string[]]$body)
        $s = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $s -Lines (@('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', "21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission $mt with location TestNode") + $body)
        $v = Get-PantheonLiveView -Live $s
        return @{ a = $v.activity; d = $v.activity.objective.detail; ev = @($v.events | ForEach-Object { $_.text }); notify = @($v.events | Where-Object { $_.notify } | ForEach-Object { $_.text }) } }
    # 2026-12-12: the sandstorm survival of Tau's high moon, in the lines of the owner's Ooid run (the player's name made up)
    $sg = [string][char]0xE000   # the platform glyph the game writes after a name
    # (2026-12-13, the owner's Assassination bounty) The twins of Fornax: the arena's phase from its state lines, the
    # berserk and execute moments told, and their attacks named in words.
    $tw = & $mode 'MT_ASSASSINATION' @(
        "21.500 Sys [Info]: Logged in SomeTenno$sg"
        '30.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  TWIN BOSS ENCOUNTER STARTING'
        '31.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  INTRO CIN PLAYING'
        '60.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 1: ADDS INTERMISSION'
        '90.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 2: EXTERIOR BERSERK PHASE'
        '95.000 Game [Info]: CatbrowPetAvatar12 was downed by 1 / 1 damage from a SentientTwinSavageLeapBeamTrig using a SentientTwinSavageLeapBeamTrig'
        '100.000 Game [Info]: ZanukaPetAvatar13 was downed by 3,543 / 3,542 damage from a level 166 Techrot Obsolyte using a Infested1999AncientPowersuit'
        '101.000 Game [Info]: ZanukaPetAvatar13 was downed by 315 / 314 damage from a level 166 Shock using a InfestedBabau1999AvatarLeader'
        '120.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 2: EXECUTE')
    Test-Check 'Live (2026-12-13): the twins'' fight phase is read, berserk and execute are told, their attacks are named in words' {
        $tw.d.twinPhase -eq 'Execute: finish them' -and ($tw.ev -contains 'The twins: the fight begins') -and ($tw.notify -contains 'The twins: outside: the twins berserk') -and
        ($tw.notify -contains 'The twins: execute: finish them') -and ($tw.ev -contains "A companion was downed by the twins' savage leap beam") -and ($tw.ev -contains ('A companion was downed (' + [char]0xD7 + '2), the last by level 166 Shock from an Infested Babau')) }
    $ss = & $mode 'MT_SURVIVAL' @(
        "21.500 Sys [Info]: Logged in SomeTenno`$sg"
        '22.000 Script [Info]: SurvivalMissionSandstormManager.lua: SandstormManager Init'
        '30.000 Script [Info]: SurvivalMission.lua: Survival: State Change: ENDLESS'
        '30.010 Script [Info]: SurvivalMissionTornadoManager.lua: Active Tornado Count: 1'
        '31.000 Script [Info]: SurvivalMissionBonusObjective.lua: Bonus Objective State Changed: WAIT_FOR_CRYSTAL'
        '40.000 Script [Info]: SurvivalMissionBonusObjective.lua: Bonus Objective State Changed: WAIT_FOR_PICK_UP'
        '50.000 Script [Info]: SurvivalMissionSandstormManager.lua: Host ApplySandstormDebuff script running on: /Layer2/Layer38/Prefab1/ScriptTrigger0'
        "50.001 Script [Info]: SurvivalMissionSandstormManager.lua: Host ApplySandstormDebuff instigator Avatar: player Name: SomeTenno`$sg player Instance: 1"
        '60.000 Script [Info]: SurvivalMissionSandstormManager.lua: Host RemoveSandstormDebuff script running on: /Layer2/Layer38/Prefab1/ScriptTrigger0'
        '61.000 Script [Info]: SurvivalMissionBonusObjective.lua: Bonus Objective State Changed: WAIT_FOR_DEPOSIT'
        '62.000 Script [Info]: SurvivalMissionBonusObjective.lua: Bonus Objective State Changed: COMBAT'
        '63.000 Script [Info]: SurvivalMission.lua: Survival: Spawned incoming life support capsule with id 5'
        '70.000 Script [Info]: SurvivalMissionBonusObjective.lua: Enemy Squad Commander Killed! HMTauDaxMountedKnockbackCommanderSurvivalAvatar5242'
        '70.010 Script [Info]: SurvivalMissionBonusObjective.lua: Bonus Objective State Changed: REWARD'
        '70.020 Script [Info]: SurvivalMissionBonusObjective.lua: Syndicate Medallion Spawned: HMSyndicateMedallionBPickup'
        '80.000 Script [Info]: SurvivalMissionTornadoManager.lua: Active Tornado Count: 3'
        '320.000 Script [Info]: SurvivalMissionSandstormManager.lua: Round Completed, mCurrentTimeElapsed: 1'
        '320.001 Script [Info]: SurvivalMissionBonusObjective.lua: Round Completed, mCurrentTimeElapsed: 1'
        '321.000 Script [Info]: SurvivalMissionSandstormManager.lua: Host ApplySandstormDebuff script running on: /Layer2/Layer38/Prefab13/ScriptTrigger0'
        '321.001 Script [Info]: SurvivalMissionSandstormManager.lua: Host ApplySandstormDebuff instigator Avatar: player Name: OtherTenno player Instance: 2')
    Test-Check 'Live modes (2026-12-12): sandstorm survival: rounds as rewards, in and out of the storm, tornadoes, the crystal, its squad and medallion, capsules sent; only your own entries counted as yours' {
        $d = $ss.d; $ss.a.objective.mode -eq 'survival' -and $d.sandstorm -and $d.rounds -eq 1 -and $ss.a.objective.tier -eq 1 -and $ss.a.objective.tierAt -eq 290 -and
        $d.inStorm -and $d.stormEntries -eq 2 -and $d.myEntries -eq 1 -and $d.stormMs -eq 10000 -and $d.tornadoes -eq 3 -and $d.tornadoesMax -eq 3 -and $d.crystals -eq 1 -and $d.squads -eq 1 -and
        $d.commanders -eq 1 -and $d.medallions -eq 1 -and $d.capsulesIncoming -eq 1 -and $d.bonus -eq 'REWARD' -and
        @($ss.ev | Where-Object { $_ -like 'Round 1 done*' }).Count -eq 1 -and @($ss.notify | Where-Object { $_ -like 'Elite squad*' -or $_ -like 'Syndicate medallion*' }).Count -eq 2 -and
        -not (($ss.d | ConvertTo-Json -Depth 6) -match 'Tenno') }
    # 2026-12-12: an endless mission's reward stops in a squad, in the lines of the owner's Ooid run (names and standing made up)
    $vs = & $mode 'MT_SURVIVAL' @(
        "21.500 Sys [Info]: Logged in SomeTenno`$sg"
        "22.000 Game [Info]: CreatePlayerForClient. id=0, user name=SomeTenno`$sg"
        '22.100 Game [Info]: CreatePlayerForClient. id=4, user name=OtherTenno'
        '22.200 Game [Info]: CreatePlayerForClient. id=5, user name=ThirdTenno'
        '30.000 Script [Info]: SurvivalMission.lua: Survival: State Change: ENDLESS'
        '330.000 Script [Info]: EndOfMatch.lua: Mission Succeeded'
        '330.001 Sys [Info]: SyndicateXP base for mission: 1000'
        '333.000 Game [Info]: Received continue response from player 0 wants to continue? 1.'
        '333.100 Game [Info]: Received continue response from player 4 wants to continue? 0.'
        '333.200 Game [Info]: Received continue response from player 5 wants to continue? 1.'
        '333.300 Game [Info]: Received continue response from player 4 wants to continue? 1.'
        '333.400 Game [Info]: Host wants to continue.'
        '333.401 Game [Info]: Everyone wants to continue playing!.'
        '640.000 Game [Info]: Received continue response from player 0 wants to continue? 1.'
        '640.100 Game [Info]: Received continue response from player 4 wants to continue? 0.'
        '640.200 Game [Info]: Received continue response from player 5 wants to continue? 1.'
        '650.000 Game [Info]: Host wants to continue.'
        '650.000 Game [Info]: Host wants to continue!.'
        '950.000 Game [Info]: Received continue response from player 0 wants to continue? 0.'
        '950.100 Game [Info]: Received continue response from player 5 wants to continue? 0.'
        '950.200 Game [Info]: Everyone wants to cancel!'
        '950.300 Sys [Info]: SyndicateXP base for mission: 3000')
    Test-Check 'Live (2026-12-12): reward stops in a squad: each player''s choice by name, the host going on alone, the squad leaving, and the standing so far' {
        $a = $vs.a; $c = @($a.vote.choices); $a.votes -eq 3 -and $a.vote.result -eq 'leave' -and $a.standing -eq 3000 -and
        $c.Count -eq 2 -and $c[0].who -eq 'You' -and -not $c[0].stay -and $c[1].who -eq 'ThirdTenno' -and
        @($vs.ev | Where-Object { $_ -eq 'OtherTenno votes to leave' }).Count -eq 2 -and @($vs.ev | Where-Object { $_ -eq 'OtherTenno changed to stay' }).Count -eq 1 -and
        @($vs.ev | Where-Object { $_ -eq 'The squad votes to go on' }).Count -eq 1 -and @($vs.ev | Where-Object { $_ -eq 'You go on; OtherTenno leaves' }).Count -eq 1 -and
        @($vs.notify | Where-Object { $_ -eq 'The squad votes to leave: extracting' }).Count -eq 1 -and @($vs.ev | Where-Object { $_ -like 'Standing so far: *' }).Count -eq 2 }
    # 2026-12-12: every creature a mission makes, by type, from the spawn lines (the names of the owner's Ooid run)
    $en = & $mode 'MT_SURVIVAL' @(
        '30.000 AI [Info]: OnAgentCreated /Npc/HMTauDaxArcherAgent45 Live 30 Spawned 31 Ticking 30 Paused 0'
        '30.100 AI [Info]: OnAgentCreated /Npc/HMTauDaxArcherAgent46 Live 31 Spawned 32 Ticking 31 Paused 0'
        '30.200 AI [Info]: OnAgentCreated /Npc/DaxHorseAgent Live 32 Spawned 33 Ticking 32 Paused 0'
        '30.300 AI [Info]: OnAgentCreated /Npc/TscEsoptrolystAgentD Live 33 Spawned 34 Ticking 33 Paused 0'
        '30.400 AI [Info]: OnAgentCreated /Npc/TscVulchieAgent12 Live 34 Spawned 35 Ticking 34 Paused 0')
    Test-Check 'Live (2026-12-12): every creature the mission makes is counted by type, a lettered type with its letter (the Hokra brothers)' {
        $e = @($en.a.enemies); $c = @{}; foreach ($x in $e) { $c[$x.kind] = $x.count }
        $e.Count -eq 4 -and $e[0].kind -eq 'HMTauDaxArcher' -and $c['HMTauDaxArcher'] -eq 2 -and $c['DaxHorse'] -eq 1 -and $c['TscEsoptrolystD'] -eq 1 -and $c['TscVulchie'] -eq 1 }
    # 2026-12-12 (the owner's Grineer defense and Kuva survival): the wave script's names, Eximus and levels; a converted
    # Lich; Kuva siphons started, finished and destroyed
    $wd = & $mode 'MT_DEFENSE' @(
        '30.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #1, attempt #1, spawnTable[1]): L131 Elite Lancer'
        '30.001 AI [Info]: OnAgentCreated /Npc/EliteRifleLancer26 Live 10 Spawned 11 Ticking 10 Paused 0'
        '30.200 Script [Info]: WaveDefend.lua: Next spawn (enemy #2, attempt #1, spawnTable[2]): L133 Elite Lancer EXIMUS'
        '30.201 AI [Info]: OnAgentCreated /Npc/EliteRifleLancer27 Live 11 Spawned 12 Ticking 11 Paused 0'
        '30.400 AI [Info]: OnAgentCreated /Npc/CatbrowPetAgent Live 12 Spawned 13 Ticking 12 Paused 0'
        '31.000 AI [Info]: OnAgentCreated /Npc/KuvaLichFemaleAAgent38 Live 13 Spawned 14 Ticking 13 Paused 0'
        '31.001 Script [Info]: SetupNemesis.lua: ally encounter'
        '40.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor setup started...'
        '41.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor setup started...'
        '50.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor defense completed with id 3'
        '60.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor destroyed with id 2')
    $ac = & $mode 'MT_SURVIVAL' @(
        '40.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 137, ActiveJob: true, Recalculated Level: 137'
        '41.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!'
        '45.000 Game [Info]: Maggot was killed by 1,000 / 7,471 damage from a level 147 Misery using a EtherScytheWeapon')
    # 2026-12-12: Kuva siphons' health from the objective panel (the owner's Kuva survival: 9300 full, two at once), and a Kuva Larvling.
    $sv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Taveuni (Kuva Fortress)', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode1',
        '30.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor setup started...',
        '31.000 AI [Info]: OnAgentCreated /Npc/KuvaLarvlingFemaleAgent102 Live 69 Spawned 64 Ticking 46 Paused 19 IgnoredTicking 11 MonitoredTicking 35 AllyLive 3 AllyActive 3 NeutralActive 0')
    $sv.activity.state = 'playing'
    $s0 = [long]$sv.activity.startedAt + 20000
    $sLook = { param([long]$at, [int[]]$vals) $tk = @(@{ kind = 'percent'; value = 52; x = 115; y = 145 }, @{ kind = 'timer'; value = 120; x = 40; y = 225; after = $true }); $yy = 274; foreach ($v in $vals) { $tk += @{ kind = 'number'; value = $v; x = 42; y = $yy }; $yy += 86 }; Add-PantheonLivePanelSample -Live $sv -At $at -Tokens $tk }
    & $sLook $s0 @(9300); $svOne = $sv.activity.siphonBars[0].value          # one look: not taken
    & $sLook ($s0 + 1000) @(9300); & $sLook ($s0 + 2000) @(8184)               # under fire: taken at once (within 25%)
    $svHurt = $sv.activity.siphonBars[0].value
    & $sLook ($s0 + 3000) @(91840)                                              # a misread (a digit too many): not taken
    $svMis = $sv.activity.siphonBars[0].value
    Add-PantheonLiveLines -Live $sv -Lines @('60.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor setup started...')
    & $sLook ($s0 + 4000) @(7904, 9300); & $sLook ($s0 + 5000) @(7904, 9300)
    $svTwo = (Get-PantheonLiveView -Live $sv).activity.siphonHealth
    Add-PantheonLiveLines -Live $sv -Lines @('91.000 Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor defense completed with id 7')
    $svLeft = @($sv.activity.siphonBars)
    $svEv = @($sv.events | Where-Object { $_.notify } | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-12): Kuva siphons'' health read from the panel, two at once, oldest first; a finished one leaves; a Kuva Larvling is told' {
        $null -eq $svOne -and $svHurt -eq 8184 -and $svMis -eq 8184 -and @($svTwo).Count -eq 2 -and $svTwo[0].pct -eq 85 -and $svTwo[1].pct -eq 100 -and
        $svLeft.Count -eq 1 -and $svLeft[0].value -eq 9300 -and ($svEv -contains 'A Kuva Larvling is here: a mercy on it makes a Kuva Lich') -and (Get-PantheonLiveView -Live $sv).activity.larvlings -eq 1 }
    # Life support's time left: 80% falling 1 point every 2 s since a capsule raised it, so 80 x 2 s = 2:40.
    $lv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $lv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode')
    $lv.activity.state = 'playing'
    $l0 = [long]$lv.activity.startedAt + 20000
    $lLook = { param([long]$at, [int]$v) Add-PantheonLivePanelSample -Live $lv -At $at -Tokens @(@{ kind = 'percent'; value = $v; x = 115; y = 145 }) }
    # A look a second; a value is taken at its second look (each % is on screen 2 s).
    foreach ($i in 0..11) { & $lLook ($l0 + 1000 * $i) (60 - [math]::Floor($i / 2)) }            # falling before the capsule
    foreach ($i in 0..21) { & $lLook ($l0 + 30000 + 1000 * $i) (90 - [math]::Floor($i / 2)) }    # a capsule: 90, then down 1 every 2 s
    $lLeft = Get-PantheonLiveLifeSupportLeft -Activity $lv.activity -NowMs ($l0 + 51000)
    $lStale = Get-PantheonLiveLifeSupportLeft -Activity $lv.activity -NowMs ($l0 + 91000)
    # Read on few looks: steps taken late and bunched (93 held, then 85, 81, 80 close together) do not make the rate.
    $lw = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $lw -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode')
    $lw.activity.state = 'playing'; $w0 = [long]$lw.activity.startedAt + 20000
    $wLook = { param([long]$at, [int]$v) Add-PantheonLivePanelSample -Live $lw -At $at -Tokens @(@{ kind = 'percent'; value = $v; x = 114; y = 210 }) }
    # Truly 1 point every 3 s from 100; looks read only now and then.
    foreach ($t in @(0, 1, 9, 10, 21, 22, 30, 31, 33, 45, 46, 57, 58, 60)) { & $wLook ($w0 + 1000 * $t) (100 - [math]::Floor($t / 3)) }
    $lSparse = Get-PantheonLiveLifeSupportLeft -Activity $lw.activity -NowMs ($w0 + 60000)
    # A one-point wobble is not a capsule; after a capsule the last rate is kept until the new stretch is long enough.
    $lq = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $lq -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode')
    $lq.activity.state = 'playing'; $q0 = [long]$lq.activity.startedAt + 20000
    $qv = @{}; for ($t = 0; $t -le 40; $t++) { $qv[$t] = 80 - [math]::Floor($t / 2) }; $qv[12] = $qv[12] + 1; $qv[13] = $qv[13] + 1
    for ($t = 0; $t -le 40; $t++) { Add-PantheonLivePanelSample -Live $lq -At ($q0 + 1000 * $t) -Tokens @(@{ kind = 'percent'; value = [int]$qv[$t]; x = 114; y = 147 }) }
    $lWobble = Get-PantheonLiveLifeSupportLeft -Activity $lq.activity -NowMs ($q0 + 40000)
    foreach ($t in 41, 42, 43, 44) { Add-PantheonLivePanelSample -Live $lq -At ($q0 + 1000 * $t) -Tokens @(@{ kind = 'percent'; value = 75; x = 114; y = 147 }) }
    $lCapsule = Get-PantheonLiveLifeSupportLeft -Activity $lq.activity -NowMs ($q0 + 44000)
    Test-Check 'Live (2026-12-12): life support''s time left from its fall since the last capsule; none once the reading is old' {
        $lLeft -and [math]::Abs($lLeft.seconds - 160) -le 4 -and $lLeft.x -eq 115 -and $lLeft.y -eq 145 -and $null -eq $lStale -and
        $lSparse -and [math]::Abs($lSparse.seconds - 240) -le 45 -and
        $lWobble -and [math]::Abs($lWobble.seconds - 120) -le 15 -and $lCapsule -and [math]::Abs($lCapsule.seconds - 150) -le 20 }
    $ds = & $mode 'MT_EXTERMINATION' @(
        '40.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/Syndicates/NewLoka/DConsequence0930NewLoka'
        '40.000 Sys [Info]: GiveItem Queuing resource load for Transmission: /Lotus/Sounds/Dialog/Syndicates/NewLoka/DConsequence0930NewLoka'
        '49.000 Sys [Info]: Spot-building /Lotus/Types/DropTables/NewLokaSpectreBPDropTable'
        '49.000 Sys [Info]: Spot-loading /Lotus/Types/DropTables/NewLokaSpectreBPDropTable')
    Test-Check 'Live (2026-12-12): a syndicate''s death squad is told at its warning (9 s ahead) and on arrival' {
        ($ds.notify -contains 'New Loka sent a death squad: it arrives in about 9 s') -and ($ds.ev -contains "New Loka's death squad is here") -and $ds.a.deathSquads -eq 1 -and
        @($ds.ev | Where-Object { $_ -like '*sent a death squad*' }).Count -eq 1 }
    # A syndicate mission (2026-12-12): the syndicate, its success bonus and the rank it asks for, from the MissionInfo.
    $sy = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sy -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: E Gate (Venus) - SYNDICATE', '20.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode128_Syndicate"} with MissionInfo: ', '    missionType=MT_DEFENSE', '    faction=FC_CORPUS', '    syndicateTag=SteelMeridianSyndicate', '    syndicateXP=5840', '    syndicateTitle={5,5}', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location SolNode128')
    $syv = (Get-PantheonLiveView -Live $sy).activity.syndicate
    # The same block's faction and enemy levels (2026-12-12, the EE.log watcher's flag).
    Add-PantheonLiveLines -Live $sy -Lines @('    minEnemyLevel=117', '    maxEnemyLevel=119')
    $syf = (Get-PantheonLiveView -Live $sy).activity
    Test-Check 'Live (2026-12-12): the mission''s faction (Corpus) and enemy levels (117-119) from its MissionInfo' { $syf.faction -eq 'Corpus' -and $syf.enemyLevels.min -eq 117 -and $syf.enemyLevels.max -eq 119 }
    # A mission with no faction line (the owner's Zariman Void Flood, 2026-12-12): its enemy spec names it.
    $zf = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $zf -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Everview Arc (Zariman)', '    enemySpec=/Lotus/Types/Game/EnemySpecs/Zariman/ZarimanCorruptedAISpec', '    extraEnemySpec=/Lotus/Types/Game/EnemySpecs/Zariman/ZarimanCorpusSquad')
    Test-Check 'Live (2026-12-12): with no faction line the enemy spec names the faction (Corrupted); a second spec does not change it' { (Get-PantheonLiveView -Live $zf).activity.faction -eq 'Corrupted' }
    # A hub with no name of ours (2026-12-12, the EE.log watcher's flag: the dojo was shown as its clan id).
    $dj = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $dj -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Dojo', '30.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location 0123456789abcdef01234567')
    $djA = (Get-PantheonLiveView -Live $dj).activity
    $dk = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $dk -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '30.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location 0123456789abcdef01234567')
    $dkA = (Get-PantheonLiveView -Live $dk).activity
    Test-Check 'Live (2026-12-12): a hub with no name of ours takes its Mission name line''s (Dojo); a clan id alone is the Dojo too' { $djA.kind -eq 'hub' -and $djA.name -eq 'Dojo' -and $dkA.name -eq 'Dojo' }
    Test-Check 'Live (2026-12-12): a syndicate mission: Steel Meridian, 5,840 standing on success, rank 5' { $syv -and $syv.name -eq 'Steel Meridian' -and $syv.bonus -eq 5840 -and $syv.rank -eq 5 }
    # The boss ring's words (2026-12-12): up with its time, the last kill's time, none outside a boss mission.
    $br = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $br -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode')
    $br.activity.state = 'playing'; $br.activity.steelPath = $true; $b0 = [long]$br.activity.startedAt
    [void]$br.activity.bosses.Add(@{ name = 'Misery'; level = 100; spawnedAt = $b0 + 60000; killedAt = $b0 + 102000 })
    [void]$br.activity.bosses.Add(@{ name = 'Doppelganger'; level = $null; spawnedAt = $b0 + 400000; killedAt = [long]0 })
    $brUp = Get-PantheonLiveBossRing -Activity $br.activity -NowMs ($b0 + 425000)
    $br.activity.bosses[1].killedAt = $b0 + 430000
    $brAfter = Get-PantheonLiveBossRing -Activity $br.activity -NowMs ($b0 + 440000) -Chance @{ now = 0.12 }
    $bn = New-PantheonLiveState -Path 'none'
    $brNone = Get-PantheonLiveBossRing -Activity $bn.activity -NowMs $b0
    # (2026-12-13, the owner: no boss meter outside the Steel Path) The same mission, not Steel Path: no ring at all.
    $br.activity.steelPath = $false; $brNoSp = Get-PantheonLiveBossRing -Activity $br.activity -NowMs ($b0 + 440000) -Chance @{ now = 0.12 }; $br.activity.steelPath = $true
    Test-Check 'Live (2026-12-12): the boss ring all mission: a boss up and for how long, the chance after, the last kill time' {
        $brUp.pct -eq 100 -and $brUp.title -eq 'Doppelganger' -and $brUp.sub -eq 'up for 0:25' -and $brUp.note -eq 'Last killed in 0:42' -and
        $brAfter.pct -eq 12 -and $brAfter.sub -eq 'in the next minute' -and $brAfter.note -eq 'Last killed in 0:30' -and $null -eq $brNone -and $null -eq $brNoSp }
    # Black Rain's ring: falling and for how long, then how long it lasted (first sign to last).
    $rr = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rr -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode', '200.000 AI [Info]: OnAgentCreated /Npc/TscVulchieAgent12', '230.000 AI [Info]: OnAgentCreated /Npc/TscVulchieAgent13', '290.000 AI [Info]: OnAgentCreated /Npc/TscVulchieAgent14')
    $rr.activity.state = 'playing'; $r0 = [long]$rr.activity.blackRain.lastStart
    $rrFall = Get-PantheonLiveRainRing -Activity $rr.activity -NowMs ($r0 + 100000)
    $rrAfter = Get-PantheonLiveRainRing -Activity $rr.activity -NowMs ($r0 + 200000) -Chance @{ now = 0.05 }
    Add-PantheonLiveLines -Live $rr -Lines @('700.000 AI [Info]: OnAgentCreated /Npc/TscVulchieAgent40')
    $rrSecond = Get-PantheonLiveRainRing -Activity $rr.activity -NowMs ($r0 + 510000)
    Test-Check 'Live (2026-12-12): the Black Rain ring: falling and for how long, its chance, and when the next is likely (two in a row)' {
        $r0 -gt 0 -and $rrFall.pct -eq 100 -and $rrFall.sub -eq 'falling for 1:40' -and $rrAfter.pct -eq 5 -and $rrAfter.note -eq 'Next in about 3:10' -and $rr.activity.blackRain.starts -eq 2 -and $rrSecond.sub -eq 'falling for 0:10' -and $rrSecond.note -eq 'Next in about 6:20' -and
        $null -eq (Get-PantheonLiveRainRing -Activity $bn.activity -NowMs $r0) }
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Overlay.psm1') -Force -DisableNameChecking
    $orBox = @{ LifeLeft = @{ text = 'Time Left: 3:58'; x = 114; y = 211 }; LifeLeftAt = [DateTime]::UtcNow; Siphons = @(@{ pct = 85; y = 341 }); SiphonsAt = [DateTime]::UtcNow }
    $orOne = @(foreach ($r in (Get-PantheonOverlayRects -Box @{ LifeLeft = $orBox.LifeLeft; LifeLeftAt = $orBox.LifeLeftAt })) { $r -join ',' })
    $orTwo = @(foreach ($r in (Get-PantheonOverlayRects -Box $orBox)) { $r -join ',' })
    $orOld = @(foreach ($r in (Get-PantheonOverlayRects -Box @{ LifeLeft = $orBox.LifeLeft; LifeLeftAt = [DateTime]::UtcNow.AddSeconds(-10) })) { $r -join ',' })
    $orPop = @(foreach ($r in (Get-PantheonOverlayRects -Box @{ PopRect = @(372, 121, 260, 50) })) { $r -join ',' })
    Test-Check 'Overlay (2026-12-12): a cryopod alert sliding out of its ring is blanked out of the panel before it is read' { $orPop.Count -eq 1 -and $orPop[0] -eq '372,121,260,50' }
    # 0.1.86 wrote $State.RainCurve, which the helper's state did not have: every live update failed under strict mode
    # and no ring or time left was drawn. Every $State.<Field> the helper sets must be in the state it starts with.
    $stText = [IO.File]::ReadAllText((Join-Path $repoRoot 'helper\Pantheon.Helper.psm1'))
    $stStart = $stText.IndexOf('$state = [pscustomobject]@{'); $stEnd = $stText.IndexOf("`n    }", $stStart)
    $stKeys = @([regex]::Matches($stText.Substring($stStart, $stEnd - $stStart), '(?m)(?:^\s+|;\s*)([A-Za-z]+)\s*=') | ForEach-Object { $_.Groups[1].Value })
    $stSet = @([regex]::Matches($stText, '\$State\.([A-Z][A-Za-z]+)\s*=(?!=)') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
    $stMissing = @($stSet | Where-Object { $stKeys -notcontains $_ })
    Test-Check 'Helper (2026-12-12): every field the helper sets on its state is there from the start' { $stStart -gt 0 -and $stKeys.Count -gt 10 -and $stMissing.Count -eq 0 }
    if ($stMissing.Count) { Write-Host "   missing from the state: $($stMissing -join ', ')" }
    Test-Check 'Overlay (2026-12-12): the places of its own boxes over the panel, to blank out of a frame before reading it (none once stale)' {
        $orOne.Count -eq 1 -and $orOne[0] -eq '160,208,118,21' -and $orTwo.Count -eq 2 -and $orTwo[1] -eq '228,325,68,90' -and $orOld.Count -eq 0 }
    # (2026-12-13, the owner joined a Racket as a client) A client's log has no CreatePlayerForClient: its squad is the
    # players its Warframes are made for; those there on joining are not announced, a later one is. The hub's avatar is not counted.
    $cl = & $mode 'MT_SURVIVAL' @(
        '21.000 Sys [Info]: TennoAvatarHubTown500 with ID 500 [0x1E58FE55800] has new player: SomeTenno',
        '22.000 Sys [Info]: TennoAvatar3080 with ID 3080 [0x1E58FE55820] has new player: HostTenno',
        '22.100 Sys [Info]: TennoAvatar3090 with ID 3090 [0x1E58FE55830] has new player: SomeTenno',
        '23.000 Sys [Info]: TennoAvatar3095 with ID 3095 [0x1E58FE55840] has new player: ThirdTenno',
        '90.000 Sys [Info]: TennoAvatar3100 with ID 3100 [0x1E58FE55850] has new player: LateTenno')
    Test-Check 'Live (2026-12-13): a client counts its squad from its Warframes (3 on joining, unannounced; a fourth later, announced)' {
        $cl.a.squad -eq 4 -and @($cl.ev | Where-Object { $_ -match 'joined' }).Count -eq 1 -and ($cl.ev -contains 'LateTenno joined') }
    # (2026-12-13) A client in a Racket in Black Rain: its deposits say 0 chips, so deliveries come from the radio; the rain
    # from the state set on joining (the host's signs are not in a client's log).
    $rc = & $mode 'MT_SURVIVAL' @(
        '23.592 Game [Warning]: SetNetPersistentVar called on the client: BlackRainState=2',
        '24.111 Script [Info]: TauRacketMission.lua: ModeState = 2 (ModeState)',
        '24.112 Script [Info]: TauRacketMission.lua: Racket: Client: Reward count not yet initialized, setting to 0',
        '36.527 Script [Info]: TauRacketMission.lua: ModeState = 3 (ModeState)',
        '72.412 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/Racket/DRacketFirstChipsDelivered2210Ikki',
        '72.531 Script [Info]: TauRacketDepositAvatar.lua: Racket Debug - Deposit Ended. Amount Deposited: 0 | Time Taken: 0',
        '90.732 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/Racket/DRacketChipsDelivered2280Ikki',
        '95.000 Script [Info]: TauRacketMission.lua: ModeState = 4 (ModeState)')
    Test-Check 'Live (2026-12-13): a client in a Racket counts deliveries from the radio, and sees the Black Rain it joined in' {
        ($rc.ev -contains 'Chips delivered (delivery 2 this district)') -and ($rc.ev -contains 'District 1 cleared (2 deliveries)') -and ($rc.ev -contains 'Black Rain is falling') -and $rc.a.blackRain.starts -eq 1 }
    # (2026-12-13, the owner's ask) Each squad member's Warframe, from the animation set the mission gives their avatar.
    Set-PantheonLiveFrameNames -Names @{ DemonFrame = 'Uriel'; Wraith = 'Sevagoth' }
    $sqf = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sqf -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode',
        '30.000 Sys [Info]: TennoAvatar10 with ID 10 [0x1] has new player: SomeTenno', '30.050 Game [Info]: TennoAvatar10 - changing anim controller to SiriusOrionAnimController',
        '60.000 Sys [Info]: TennoAvatar20 with ID 20 [0x2] has new player: MateOne', '60.040 Game [Info]: TennoAvatar20 - changing anim controller to DemonFrameAnimController',
        '61.000 Sys [Info]: TennoAvatar30 with ID 30 [0x3] has new player: MateTwo', '61.040 Game [Info]: TennoAvatar30 - set damage controller: /Lotus/Powersuits/Wraith/WraithDamageController', '61.041 Game [Info]: TennoAvatar30 - changing anim controller to WraithAnimController',
        '62.000 Sys [Info]: TennoAvatar40 with ID 40 [0x4] has new player: MateThree',
        '63.500 Sys [Info]: Starting load for MateFour', '63.600 Sys [Info]: Spot-loading /Lotus/Powersuits/MonkeyKing/MonkeyKingPassive.lua', '63.700 Sys [Info]: Load complete for MateFour', '63.800 Sys [Info]: TennoAvatar50 with ID 50 [0x5] has new player: MateFour', '64.000 Sys [Info]: Spot-loading /Lotus/Powersuits/Fairy/FairyPassive.lua',
        '63.000 Game [Info]: TennoAvatarHubPeer5 - changing anim controller to FairyAnimController')
    $sqfV = (Get-PantheonLiveView -Live $sqf).activity.frames
    Set-PantheonLiveFrameNames -Names @{}
    Test-Check 'Live (2026-12-13): each squad member''s Warframe is named from their avatar''s animation set (none for a standard set or a hub avatar)' {
        $sqfV['MateOne'] -eq 'Uriel' -and $sqfV['MateTwo'] -eq 'Sevagoth' -and $sqfV['SomeTenno'] -eq 'Sirius Orion' -and -not $sqfV.Contains('MateThree') -and $sqfV['MateFour'] -eq 'Monkey King' -and @($sqfV.Keys).Count -eq 4 -and
        (Get-PantheonLiveLineRule -Line 'Game [Info]: TennoAvatar20 - changing anim controller to DemonFrameAnimController') -eq 'frameKind' }
    # (2026-12-13, the owner's bounties) A loadout changed in a bounty's countdown re-syncs the hub it was chosen in: the
    # bounty keeps its name (it was shown by its node code, and its faction and levels went to the wrong activity).
    $rs = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rs -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1',
        '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: /Lotus/Language/TauMafiaBounties/Challenge_TauDestroyDecorationChallenge_Name',
        '30.000 Script [Info]: LoadOutRedux.lua: OnSaveLoadOutCompleteCommon',
        '30.001 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxDocksHub1',
        '40.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode125')
    Test-Check 'Live (2026-12-13): a loadout changed in a bounty''s countdown (the hub re-synced) does not end the bounty' {
        $rs.activity.kind -eq 'mission' -and $rs.activity.name -eq 'Bounty: Destroy Decoration' -and $rs.activity.node -eq 'TauNode125' }
    # (2026-12-13, the owner: "6 minute timer doesn't start until you get to the sisters") The Assassination Fast Complete
    # bounty's clock starts at the twins' first arena line.
    $twc = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $twc -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TestNode', '21.300 Script [Info]: TauChallengeMgr.lua: Beginning challenge mission: /Lotus/Types/Challenges/Tau/TauAssassinationFastCompleteVeryHardChallenge')
    $twcBefore = Get-PantheonLiveBountyClock -Activity $twc.activity -NowMs ([long]$twc.activity.startedAt + 100000)
    Add-PantheonLiveLines -Live $twc -Lines @('151.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  SPAWNING BOSS: INTERIOR PHASE')
    $twcAfter = Get-PantheonLiveBountyClock -Activity $twc.activity -NowMs ([long]$twc.activity.startedAt + 130000 + 60000)
    Test-Check 'Live (2026-12-13): the Assassination Fast Complete bounty''s 6 minutes start when the twins are reached' {
        $null -eq $twcBefore -and $twcAfter.seconds -eq 300 -and (@($twc.events | ForEach-Object { $_.text }) -contains 'Bounty clock started: 6 min to kill the twins') }
    # (2026-12-13, the owner's Ringway drive) A highway leg driven on from a hub (no "Mission name" line) is named from it.
    $hw = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $hw -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location FornaxCasinoHub',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_HIGHWAY with location TauNode107', '30.000 Script [Info]: TauHighwayMission.lua: entered group id 1', '31.000 Script [Info]: TauHighwayMission.lua: spawning groups from 4 through 5', '40.000 Script [Info]: TauHighwayMission.lua: entered group id 2')
    Test-Check 'Live (2026-12-13): a highway leg driven on from a hub is named from the hub, told as a drive; the stretch reached is kept' { $hw.activity.name -eq 'Highway from Lastbloom Lounge' -and (@($hw.events | ForEach-Object { $_.text }) -contains 'On the Ringway from Lastbloom Lounge') -and $hw.activity.node -eq 'TauNode107' -and $hw.activity.objective.mode -eq 'highway' -and $hw.activity.objective.detail.stretch -eq 2 }
    # (2026-12-13, the owner's Arbitration) A Defense's reward round mid-waves is not the end.
    $df = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $df -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Taranis (Void) - Arbitration',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location SolNode1',
        '30.000 Script [Info]: WaveDefend.lua: Starting wave 8, spawning a total of 66 tier-0 enemies (29 simultaneous, 0% chance of eximus)',
        '90.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '100.000 Sys [Info]: Created /Lotus/Interface/HUD.swf')
    $dfEv = @($df.events | ForEach-Object { $_.text })
    # ... and after the squad voted to leave, the success is the end.
    Add-PantheonLiveLines -Live $df -Lines @('300.000 Game [Info]: Received continue response from player 0 wants to continue? 0.', '300.200 Game [Info]: Everyone wants to cancel!', '301.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '311.000 Sys [Info]: Created /Lotus/Interface/HUD.swf')
    $df.activity.outcome = $null
    Add-PantheonLiveLines -Live $df -Lines @('302.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '312.000 Sys [Info]: Created /Lotus/Interface/HUD.swf')
    $dfEnd = @($df.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a Defense''s reward round mid-waves is told as rewards, not as the mission succeeded' { ($dfEv -contains 'Rewards given: the mission goes on') -and -not ($dfEv -contains 'Mission succeeded') -and ($dfEnd -contains 'Mission succeeded') }
    # (2026-12-13, the owner's Hell-Scrub) A Lancer at the paratrooper console: told, stopped, or the paratroopers came.
    $pc = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $pc -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Hell-Scrub: Scaldra (Hollvania)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode851',
        '30.000 Script [Info]: BalloonConsoleControl.lua: Paratrooper Console: Attaching marker to interacting lancer',
        '35.000 Script [Info]: BalloonConsoleControl.lua: Paratrooper Console: Console interact failed at _T.TimeUntilParatrooperConsoleActivation 2',
        '50.000 Script [Info]: BalloonConsoleControl.lua: Paratrooper Console: Attaching marker to interacting lancer',
        '60.000 Script [Info]: BalloonConsoleControl.lua: Paratrooper Console: Completed paratrooper reinforcements call, clearing pathing lancer and _T. variables.')
    $pcEv = @($pc.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a Lancer at the paratrooper console is told; stopped, or the paratroopers called in' {
        @($pcEv | Where-Object { $_ -eq 'A Lancer is calling paratroopers at a console: stop him' }).Count -eq 2 -and ($pcEv -contains 'Paratrooper call stopped') -and ($pcEv -contains 'Paratroopers called in (1 this mission)') }
    # (2026-12-13, the owner's Assassinate: H-09 Tank) The tank hunt: the game's objective, barricades, weakpoints.
    $tk = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tk -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Assassinate: H-09 Tank (Hollvania)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location SolNode852',
        '30.000 Script [Info]: AssassinateTankMission.lua: Setting primary objective text: /Lotus/Language/1999/AssassinationDestroyBarricade',
        '31.000 Script [Info]: AssassinateTankMission.lua: Setting secondary objective text: /Lotus/Language/1999/AssassinationAcquireRPG',
        '32.000 Script [Info]: AssassinateTankMission.lua: Setting secondary objective text: /Lotus/Language/1999/AssassinationAcquireRPG',
        '33.000 Script [Info]: AssassinateTankMission.lua: Clearing secondary objective text',
        '34.000 Script [Info]: AssassinateTankMission.lua: Setting secondary objective text: /Lotus/Language/1999/AssassinationAcquireRPG',
        '40.000 Script [Info]: DestructibleBarricade.lua: Remaining health of barricade: 1200, destroyed layer(s): none',
        '50.000 Script [Info]: AssassinateTankMission.lua: Barricade destroyed: /Layer1/Layer2/DestructibleLASxMilitaryBarricadeLayerA3 @ Vector(-1, -2, 3)',
        '60.000 Script [Info]: AssassinateTankMission.lua: Setting primary objective text: /Lotus/Language/1999/AssassinationFindTank',
        '70.000 Script [Info]: LasrianTankAvatarScript.lua: Weakpoint Destroyed',
        '75.000 Game [Info]: ZanukaPetAvatar13 was downed by 9 / 9 damage from a level 168 Scaldra Jaeger using a LasBatonWeapon',
        '80.000 Game [Info]: Laika was killed by 22 / 27 damage from a level 170 H-09 Efervon Tank using a LasrianTankPowersuit',
        '90.000 Game [Info]: Laika was killed by 1 / 4 damage from a level 170 H-09 Efervon Tank using a LasrianTankPowersuit',
        '150.000 Game [Info]: Laika was killed by 1 / 4 damage from a level 170 H-09 Efervon Tank using a LasrianTankPowersuit')
    $tkEv = @($tk.events | ForEach-Object { $_.text }); $tkD = $tk.activity.objective.detail
    Test-Check 'Live (2026-12-13): the H-09 tank hunt: the game''s step and hint (each once), barricade health and its end, weakpoints; "Weapon" dropped from a weapon''s name; a companion copy''s deaths folded into one line with a count' {
        $tk.activity.objective.mode -eq 'tank' -and $tkD.tankStep -eq 'Find the tank' -and $tkD.barricades -eq 1 -and $null -eq $tkD.barricadeHealth -and $tkD.weakpoints -eq 1 -and
        @($tkEv | Where-Object { $_ -eq 'Get a rocket launcher: kill a paratrooper' }).Count -eq 1 -and ($tkEv -contains 'Tank: destroy the barricade') -and
        ($tkEv -contains 'Barricade destroyed (1)') -and ($tkEv -contains 'Tank weakpoint destroyed (1 of 16)') -and ($tkEv -contains 'A companion was downed by level 168 Scaldra Jaeger (with Las Baton)') -and @($tkEv | Where-Object { $_ -like 'A companion (Laika) died*' }).Count -eq 1 -and @($tkEv | Where-Object { $_ -like ('A companion (Laika) died (' + [char]0xD7 + '3), the last by level 170*') }).Count -eq 1 -and @($tk.activity.downs).Count -eq 4 }
    # (2026-12-13, the owner's H-09 tank hunt) Straight to the ship with no MISSION_SCORE: the mission is over.
    $sh = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sh -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Assassinate: H-09 Tank (Hollvania)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location SolNode852',
        '90.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
        '97.000 Game [Info]: FrameworkCmd::OpenLevel - /Lotus/Levels/Proc/PlayerShip')
    $shEv = @($sh.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): the ship loading ends a mission that wrote no MISSION_SCORE; the player is on the ship' {
        $sh.activity.kind -eq 'hub' -and $sh.activity.name -eq 'Your ship' -and ($shEv -contains 'Mission over') -and ($shEv -contains 'On your ship') -and $sh.previous.state -eq 'ended' -and $sh.previous.outcome -eq 'succeeded' }
    # (2026-12-13, the owner) Field bosses do not spawn on assassination missions: no boss window there.
    $nb = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $nb -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Assassinate: H-09 Tank (Hollvania) - THE STEEL PATH',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location SolNode852')
    $nb.activity.state = 'playing'; $nb.activity.startedAt = $nb.logStartMs + 30000; $nb.activity.steelPath = $true
    Test-Check 'Live (2026-12-13): no boss forecast on an assassination mission (field bosses do not spawn there)' { $null -eq (Get-PantheonLiveForecast -Activity $nb.activity).boss }
    # (2026-12-13, the owner's Stage Defense) A wave's resource handed out, named, with the total this mission.
    $wg = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $wg -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Solstice Square (Hollvania)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location SolNode858',
        '90.000 Script [Info]: WaveDefend.lua: Giving 9 of /Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense to player(s) SomeTenno,',
        '190.000 Script [Info]: WaveDefend.lua: Giving 11 of /Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense to player(s) SomeTenno,')
    $wgEv = @($wg.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a Defense wave''s resource is named, with the total this mission' {
        ($wgEv -contains 'Wave reward: 9 Beating Heartstrings (9 this mission)') -and ($wgEv -contains 'Wave reward: 11 Beating Heartstrings (20 this mission)') }
    # (2026-12-13, the owner's Disruption) An Acolyte killed before it hurt anything is named from its body.
    $an = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $an -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Somewhere (Somewhere)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ARTIFACT with location SolNode1',
        '40.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 170, ActiveJob: true, Recalculated Level: 170',
        '52.000 AI [Info]: OnAgentCreated /Npc/HeavyAcolyteAgent169 Live 19 Spawned 117 Ignored Ticking 17 Paused 2', '52.200 Script [Info]: LotusGameRules.lua: spawned persistent enemy!')
    Test-Check 'Live (2026-12-13): an Acolyte is named from its body (HeavyAcolyteAgent: Malice)' { @($an.activity.bosses)[-1].name -eq 'Malice' -and @($an.events | Where-Object { $_.text -eq 'Malice spawned (level 170): beware, his Magnetize bubble turns your own damage back on you: stop shooting, roll out' }).Count -eq 1 }
    $an.activity.steelPath = $true
    Test-Check 'Live (2026-12-13): the ring warns about the boss that is up' { (Get-PantheonLiveBossRing -Activity $an.activity -NowMs ([long]$an.activity.bosses[-1].spawnedAt + 5000)).note -eq 'Beware: his Magnetize bubble turns your own damage back on you: stop shooting, roll out' }
    # (2026-12-13, the owner's Legacyte Harvest) Kalymos, the hunt, the fight and each capture; the rewards keep it going.
    $lh = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $lh -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Legacyte Harvest (Hollvania)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ENDLESS_CAPTURE with location SolNode850',
        '22.000 Script [Info]: InfestedCapture.lua: Changing state to: WAITING FOR KALYMOS',
        '40.000 Script [Info]: InfestedCapture.lua: Changing state to: LOCATING THE ENEMY',
        '120.000 Script [Info]: InfestedCapture.lua: Adjusted InfestedCaptureWeaveMutalist''s health due to round Scaling: 20146624, adjustedHealth: 20146624',
        '120.100 Script [Info]: InfestedCapture.lua: Changing state to: FIGHT PHASE',
        '167.900 Script [Info]: InfestedCapture.lua: CompleteCapture',
        '167.901 Script [Info]: InfestedCapture.lua: Host - first reward',
        '168.000 Script [Info]: InfestedCapture.lua: Changing state to: WAITING FOR KALYMOS')
    $lhEv = @($lh.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): Legacyte Harvest: Kalymos, the hunt, the fight (the Legacyte named) and the capture with its time' {
        $lh.activity.objective.mode -eq 'legacyte' -and $lh.activity.objective.detail.caught -eq 1 -and $lh.activity.objective.detail.state -eq 'wait' -and
        ($lhEv -contains 'Legacyte Harvest: waiting for Kalymos') -and ($lhEv -contains 'Kalymos is tracking a Legacyte') -and
        ($lhEv -contains 'Legacyte found: Weave Mutalist: fight it') -and ($lhEv -contains 'Legacyte captured in 0:47 (1 this mission)') -and
        @($lhEv | Where-Object { $_ -eq 'Legacyte Harvest: waiting for Kalymos' }).Count -eq 1 }
    # (2026-12-13, the owner's solo Hell-Scrub) A reward round, then extraction: the second success is the end.
    $ex = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ex -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Somewhere (Somewhere)',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ENDLESS_CAPTURE with location SolNode850',
        '30.000 Script [Info]: InfestedCapture.lua: Changing state to: FIGHT PHASE',
        '60.000 Script [Info]: InfestedCapture.lua: CompleteCapture',
        '90.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
        '96.000 Script [Info]: ExtractionTimer.lua: EOM: All players extracting',
        '96.010 Script [Info]: EndOfMatch.lua: Mission Succeeded', '106.000 Sys [Info]: Created /Lotus/Interface/HUD.swf')
    $exEv = @($ex.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a solo endless run: the reward round goes on, the success at extraction is the end' {
        ($exEv -contains 'Rewards given: the mission goes on') -and @($exEv | Where-Object { $_ -eq 'Mission succeeded' }).Count -eq 1 -and
        [array]::IndexOf($exEv, 'Rewards given: the mission goes on') -lt [array]::IndexOf($exEv, 'Mission succeeded') }
    # (2026-12-13, the owner's Kuva Flood on Gradivus) A reactor Sabotage's steps and the Kuva siphon, from its transmissions.
    $kf = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $kf -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Gradivus (Mars) - Kuva Flood',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SABOTAGE with location SolNode65',
        '100.000 Script [Info]: SabotageModular.lua: Sabotage: Coolant Cells Removed: 1 / 1',
        '110.000 Script [Info]: SabotageModular.lua: Sabotage: Fuel cell added to fuel slot',
        '120.000 Script [Info]: SabotageModular.lua: Sabotage: Console hacked, fire attack stage starting',
        '125.000 Script [Info]: SabotageModular.lua: Elemental Layers: Level-wide magnetic event',
        '150.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKSApproachSiphonLotus',
        '190.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKSBraidDestroyedLotus',
        '250.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKSBraidDestroyedWormQueen',
        '300.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKSSiphonDestroyedWormQueen',
        '300.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKSSiphonDestroyedLotus')
    $kfEv = @($kf.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a reactor Sabotage''s steps and a Kuva Flood''s siphon (destroyed told once)' {
        ($kfEv -contains 'Coolant cell removed (1 of 1)') -and ($kfEv -contains 'Fuel cell in') -and ($kfEv -contains 'Reactor console hacked: it is going critical') -and
        ($kfEv -contains 'A magnetic hazard across the map') -and ($kfEv -contains 'A Kuva siphon is up: destroy its tendrils') -and
        ($kfEv -contains 'Siphon tendril destroyed (2 so far)') -and @($kfEv | Where-Object { $_ -eq 'Kuva siphon destroyed' }).Count -eq 1 }
    # (2026-12-13, the owner's Ascension on Brutus) The cave, the pod, the ride, the Sister of Parvos at the top, extraction.
    $as = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $as -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Brutus (Uranus) - THE STEEL PATH',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASCENSION with location SolNode1',
        '30.000 Script [Info]: AscensionMission.lua: Changing state to: CAVE PHASE',
        '35.000 Script [Info]: LoopDefend.lua: Scheduling simulated damage',
        '100.000 Script [Info]: AscensionMission.lua: Changing state to: POD INTO ELEVATOR PHASE',
        '130.000 Script [Info]: AscensionMission.lua: Changing state to: ELEVATOR PHASE',
        '190.000 Script [Info]: AscensionMission.lua: Starting Assault Elevator',
        '221.000 Script [Info]: AscensionMission.lua: Starting Assault Elevator',
        '150.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/JadeShadows/Ascension/DSisBeacon0960Ordis',
        '398.990 Script [Info]: AscensionMission.lua: Master Update - Main Elevator reach the top!',
        '399.000 Script [Info]: AscensionMission.lua: Changing state to: SISTER_FIGHT',
        '417.500 Script [Info]: AscensionMission.lua: Sister of Parvos died on Ascension, give reward!',
        '417.600 Script [Info]: AscensionMission.lua: Changing state to: EXTRACTION PHASE')
    $asEv = @($as.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): Ascension: the cave, the pod, the ride (timed), one assault told, the Sister killed (timed), extract' {
        $as.activity.objective.mode -eq 'ascension' -and $as.activity.objective.detail.assaults -eq 2 -and
        ($asEv -contains 'Ascension: hold the cave') -and ($asEv -contains 'Cave cleared: get the pod into the elevator') -and
        ($asEv -contains 'The elevator is rising: hold it until the top') -and @($asEv | Where-Object { $_ -eq 'An assault squad is boarding the elevator' }).Count -eq 1 -and
        ($asEv -contains 'The elevator is at the top after 4:28') -and ($asEv -contains 'The beacons summoned your Sister of Parvos: kill her') -and ($asEv -contains 'A Sister beacon picked up: all three summon your Sister of Parvos at the top') -and $null -eq (Get-PantheonLiveForecast -Activity $as.activity).boss -and ($asEv -contains 'Sister of Parvos killed in 0:18') -and
        ($asEv -contains 'Ascension done: extract') -and -not @($as.events | Where-Object { $_.kind -eq 'down' }).Count }
    # (2026-12-13, the owner left a Spy from the menu) An abort, then the ship: 'Mission abandoned'.
    $ab = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ab -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SPY (FORNAX) - THE STEEL PATH',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location SolNode1',
        '234.870 Script [Info]: TopMenu.lua: Abort: host/no session',
        '235.207 Game [Info]: FrameworkCmd::OpenLevel - /Lotus/Levels/Proc/PlayerShip')
    $abEv = @($ab.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a mission left from the menu is told as abandoned' { ($abEv -contains 'Mission abandoned') -and -not ($abEv -contains 'Mission over') -and $ab.previous.outcome -eq 'abandoned' }
    # (2026-12-13, the owner's Fornax Spy) Vaults, a Jester's weapon and buff, Air Support, a crewmate, and Skoth (barked as Skrot) with his core broken.
    $sy = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sy -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SPY (FORNAX) - THE STEEL PATH',
        '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode122',
        '60.000 Script [Info]: SlotWeapon.lua: SlotMachine weapon picked up by TennoAvatar41',
        '60.001 Script [Info]: RngSlotMachine.lua: Ammo count of /Lotus/Types/TauFornax/SlotMachine/SingleUseWeaponAmmo in the inventory set to 60',
        '70.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/PlayerShip/AirSupport/Generic/DSupportIncoming00150Ordis',
        '70.001 Sys [Info]: GiveItem Queuing resource load for Transmission: /Lotus/Sounds/Dialog/PlayerShip/AirSupport/Generic/DSupportIncoming00150Ordis',
        '80.000 Script [Info]: Intel.lua: Spy: Vault 1 data console hacked.',
        '80.001 Script [Info]: Intel.lua: Spy: Popup reward tier 0',
        '80.002 Script [Info]: Intel.lua: Spy: Vault Status: 3 total, 1 cracked, 0 failed.',
        '100.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/Barks/Battle/TauCitySentients/TscEsoptrolyst/BbSpawnHokraSkrot0370',
        '100.500 Script [Info]: LotusGameRules.lua: spawned persistent enemy',
        '110.000 Script [Info]: TscEsoptrolystSiphonGuardAbility.lua: Shattering Core',
        '120.000 Script [Info]: CrewMember.lua: Setup crew member RJCrewAvatar153',
        '125.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/RailjackCrew/ArbitersHexisMale/DRJCrewNearDeathRJAHMale',
        '126.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/RailjackCrew/ArbitersHexisMale/DRJCrewEnemyDefeatRJAHMale',
        '130.000 Sys [Info]: Spot-building /Lotus/Types/TauFornax/SlotMachine/SlotMachineAbilityEfficiencyBuff',
        '131.000 Script [Info]: Intel.lua: Spy: Vault 3 alarm triggered.',
        '131.001 Script [Info]: Intel.lua: Spy: Vault 3 countdown starting.',
        '140.000 Script [Info]: Intel.lua: Spy: Vault 3 data console hacked at 15',
        '140.000 Script [Info]: Intel.lua: Spy: Vault 3 alarm timer interrupted at 15',
        '140.001 Script [Info]: Intel.lua: Spy: Popup reward tier 1',
        '140.002 Script [Info]: Intel.lua: Spy: Vault Status: 3 total, 2 cracked, 0 failed.',
        '140.003 Script [Info]: Intel.lua: Spy: Mission complete, extraction marked.')
    $syEv = @($sy.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): Spy vaults (one after an alarm), a Jester weapon and buff, Air Support, a crewmate, Skoth named and warned, his core broken' {
        ($syEv -contains 'Jester weapon: 60 shots') -and ($syEv -contains 'Jester buff: Ability Efficiency') -and
        (@($syEv | Where-Object { $_ -like 'Air Support called*' }).Count -eq 1) -and ($syEv -contains 'Air Support called (1 this mission)') -and
        ($syEv -contains 'Vault A cracked undetected (1 of 3)') -and ($syEv -contains 'Vault C alarm! Get the data before the timer runs out') -and ($syEv -contains 'Vault C: data taken with 15 s left') -and ($syEv -contains 'Vault C cracked after the alarm (2 of 3)') -and ($syEv -contains 'All vaults done: extract') -and
        (@($syEv | Where-Object { $_ -like 'Hokra Skoth spawned*beware*blue core*' }).Count -eq 1) -and ($syEv -contains "Hokra Skoth's sword spin broken: core shattered") -and
        ($syEv -contains 'A crewmate joined you') -and ($syEv -contains 'Your crewmate is nearly down') -and
        (Get-PantheonLiveLineRule -Line '70.001 Sys [Info]: GiveItem Queuing resource load for Transmission: /Lotus/Sounds/Dialog/PlayerShip/AirSupport/Generic/DSupportIncoming00150Ordis') -notlike 'miss:*'
    }
    # (2026-12-13, the owner at a relay) A relay is headed to, not a mission; the Simulacrum (no location) is a place, not a mission.
    $sim = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sim -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Strata Relay (Earth)',
        '15.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location EarthHUB',
        '40.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location ')
    $simEv = @($sim.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-13): a relay is headed to; the Simulacrum is a place, not a mission' {
        ($simEv -contains 'Heading to Strata Relay (Earth)') -and -not ($simEv -like 'Mission chosen*') -and ($simEv -contains 'In the Simulacrum') -and
        $sim.activity.kind -eq 'hub' -and $sim.activity.name -eq 'Simulacrum' -and -not ($simEv -like 'Mission started*') }
    # (2026-12-13, the owner's banners) Nightwave acts by the game's own names and targets; one the table lacks; Air
    # Support's find.
    Test-Check 'Live (2026-12-13): Nightwave acts named as the banner names them (Energizing, Eximus Eliminator XIX, Rifle Offense), with targets' {
        (ConvertTo-PantheonLiveChallengeName -Key 'SeasonDailyPickUpEnergy') -eq 'Nightwave daily: Energizing' -and (Get-PantheonLiveChallengeTarget -Key 'SeasonDailyPickUpEnergy') -eq 20 -and
        (ConvertTo-PantheonLiveChallengeName -Key 'SeasonWeeklyPermanentKillEximus19') -eq 'Nightwave weekly: Eximus Eliminator XIX' -and (Get-PantheonLiveChallengeTarget -Key 'SeasonWeeklyPermanentKillEximus19') -eq 30 -and
        (ConvertTo-PantheonLiveChallengeName -Key 'SeasonWeeklyRifleOffense') -eq 'Nightwave weekly: Rifle Offense' -and (Get-PantheonLiveChallengeTarget -Key 'SeasonWeeklyRifleOffense') -eq 150 -and
        (ConvertTo-PantheonLiveChallengeName -Key 'SeasonDailyMadeUpAct') -eq 'Nightwave daily: Made Up Act' }
    $gi = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $gi -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode122',
        '30.000 Script [Info]: LisetAirSupport.lua: Liset air support Golden Instinct found 3 rare pickups in range(150)')
    Test-Check 'Live (2026-12-13): Air Support''s Golden Instinct find is told' { @($gi.events | Where-Object { $_.text -eq 'Air Support: Golden Instinct found 3 rare pickups' }).Count -eq 1 }
    # (2026-12-13, the owner pressed P) The mission's progress screen is the end-of-match screen as a preview: no end
    # until the inventory is committed; the preview closes and play goes on.
    $pv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $pv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode122',
        '100.000 Script [Info]: EndOfMatch.lua: Initialize', '100.001 Script [Info]: EndOfMatch.lua: Mission Succeeded', '100.002 Script [Info]: EndOfMatch.lua: EndOfMatch.lua: GiveMissionRewards. success=true',
        '105.600 Script [Info]: EndOfMatch.lua: DBG: HudVis 0', '130.000 Sys [Info]: Display Progress: SeasonWeeklyPermanentKillEximus19')
    $pvMid = @($pv.events | Where-Object { $_.kind -eq 'result' }).Count -eq 0 -and -not $pv.activity.outcome
    Add-PantheonLiveLines -Live $pv -Lines @('200.000 Script [Info]: EndOfMatch.lua: Initialize', '200.001 Script [Info]: EndOfMatch.lua: Mission Succeeded', '200.010 Game [Info]: CommitInventoryChangesToDB')
    Test-Check 'Live (2026-12-13): the mission''s progress screen (P) is not the end; the end commits the inventory' { $pvMid -and @($pv.events | Where-Object { $_.text -eq 'Mission succeeded' }).Count -eq 1 -and $pv.activity.outcome -eq 'succeeded' }
    # (2026-12-14, the owner's Racket) A companion written by its kind in two words is a companion, not a turned enemy.
    $cpk = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $cpk -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_TAU_RACKET with location TauNode123',
        '20.000 Game [Info]: Panzer Vulpaphyla was downed by 624 / 623 damage from a level 208 Hokra-Sten using a TscEsoptrolystSuitB',
        '30.000 Game [Info]: Drowner Soldato was downed by 100 / 99 damage from a level 200 Grineer')
    # (2026-12-14, the owner hosting) A teammate's Second Chance (in the host's log right after their body's revive) is
    # theirs, told on the revive's line; your own (no revive of another body before it) is still yours.
    $sc = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $sc -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '16.000 Sys [Info]: Logged in TestTenno (made-up)',
        '30.000 Game [Info]: CreatePlayerForClient. id=0, user name=TestTenno', '30.100 Game [Info]: CreatePlayerForClient. id=1, user name=MateOne',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999',
        '32.000 Sys [Info]: TennoAvatar20 with ID 20 [0x2] has new player: MateOne',
        '50.000 Game [Info]: MateOne was downed by 100 / 99 damage from a level 287 Corrupted using a MadeUpGun',
        '60.000 Game [Info]: TestTenno was downed by 100 / 99 damage using a MadeUpSuit',
        '70.000 Sys [Info]: Revive completed on TennoAvatar20',
        '70.006 Script [Info]: FocusSecondChanceMeter.lua: Player revived using Second Chance!',
        '80.000 Script [Info]: FocusSecondChanceMeter.lua: Player revived using Second Chance!')
    $scEv = @($sc.events | ForEach-Object { $_.text })
    $scD = @($sc.activity.downs)
    $pt2 = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $pt2 -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999',
        '40.000 Sys [Info]: LotusSentinelAvatar::NotifyDied: Notifying GameRules that Sentinel with ID 2608 owned by MateOne/TennoAvatar2607 has died',
        '40.011 Sys [Info]: LotusSentinelAvatar::NotifyDied: Notifying GameRules that Sentinel with ID 2608 owned by MateOne/TennoAvatar2607 has died',
        '90.000 Sys [Info]: LotusSentinelAvatar::NotifyDied: Notifying GameRules that Sentinel with ID 2608 owned by MateOne/TennoAvatar2607 has died')
    Test-Check 'Live (2026-12-14): a companion death the game writes twice at once is told once; a later one again' {
        @($pt2.events | Where-Object { $_.text -eq "MateOne's companion died" }).Count -eq 2 -and $pt2.activity.companionDeaths -eq 2 }
    Test-Check "Live (2026-12-14): a teammate's Second Chance in the host's log is theirs; yours is still yours" {
        ($scEv -contains 'MateOne came back with Second Chance') -and -not ($scEv -contains 'MateOne was revived') -and
        @($scEv | Where-Object { $_ -eq 'You came back with Second Chance' }).Count -eq 1 -and $sc.activity.secondChances -eq 1 -and
        $scD[0].revivedAt -gt 0 -and ($scD[1].revivedAt - $scD[0].revivedAt) -eq 10000 }
    # (2026-12-14, the owner's Void Traces) A relic refined is told with the session's count; a yes/no left (no list refill) is not.
    $rf = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rf -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Refine Axi K14 Relic to RADIANT? It will cost 100., title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)',
        '11.700 Script [Info]: ThemedProjectionManager.lua: PopulateInventoryGrid', '11.770 Script [Info]: ThemedProjectionManager.lua: PopulateInventoryGridEnd',
        '20.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Refine Lith A14 Relic to FLAWLESS? It will cost 50., title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)',
        '21.600 Script [Info]: ThemedProjectionManager.lua: PopulateInventoryGrid',
        '30.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Refine Meso S16 Relic to RADIANT? It will cost 100., title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)',
        '90.000 Script [Info]: ThemedProjectionManager.lua: PopulateInventoryGrid')
    $rfEv = @($rf.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-14): a relic refined with Void Traces is told, with the count and traces this session' {
        ($rfEv -contains 'Relic refined: Axi K14 to Radiant, 100 Void Traces (1 this session, 100 traces)') -and
        ($rfEv -contains 'Relic refined: Lith A14 to Flawless, 50 Void Traces (2 this session, 150 traces)') -and @($rfEv | Where-Object { $_ -like '*Meso S16*' }).Count -eq 0 }
    $gef = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $gef -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999',
        '35.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 287, ActiveJob: true',
        '40.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/Barks/Battle/TauCitySentients/TscEsoptrolyst/BbSpawnHokraGef0190',
        '42.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!')
    Test-Check 'Live (2026-12-14): the bark "HokraGef" is Hokra Zef (his bar and portrait), told with his warning' {
        @($gef.events | Where-Object { $_.text -like 'Hokra Zef spawned*beware*' }).Count -eq 1 -and @($gef.events | Where-Object { $_.text -like '*Gef*' }).Count -eq 0 }
    # (2026-12-14, the owner's ask) The Endless Fissure Bonus from the relic round count (wiki): one booster per round, a relic
    # every fifth; Affinity at 1, 6, 11, 16; all four at the 2x cap after round 19; told in endless missions only.
    $fb5 = Get-PantheonLiveFissureBonus -Rounds 5; $fb6 = Get-PantheonLiveFissureBonus -Rounds 6; $fb19 = Get-PantheonLiveFissureBonus -Rounds 19
    $fb15 = Get-PantheonLiveFissureBonus -Rounds 15; $fb21 = Get-PantheonLiveFissureBonus -Rounds 21
    $fbl = New-PantheonLiveState -Path 'none'
    $fbLines = @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999')
    foreach ($r in 1..6) { $fbLines += "$(100 * $r).000 Script [Info]: ProjectionRewardChoice.lua: Got rewards" }
    Add-PantheonLiveLines -Live $fbl -Lines $fbLines
    $fbEv = @($fbl.events | ForEach-Object { $_.text } | Where-Object { $_ -like 'Fissure bonus*' })
    $fbc = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $fbc -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_CAPTURE with location TauNode999', '90.000 Script [Info]: ProjectionRewardChoice.lua: Got rewards')
    Test-Check 'Live (2026-12-14): the Endless Fissure Bonus: one booster a round (1.25x, then 1.5x...), a relic every fifth, 2x cap; endless missions only' {
        $fb5.boosters['Resource Drop Chance'] -eq 1.25 -and $fb5.last -eq 'a random Exceptional relic' -and $fb6.boosters['Affinity'] -eq 1.5 -and $fb6.boosters['Credit'] -eq 1.25 -and
        $fb15.last -eq 'a random Radiant relic' -and @($fb19.boosters.Values | Where-Object { $_ -ne 2.0 }).Count -eq 0 -and $fb21.last -eq '' -and
        $fbEv[0] -eq 'Fissure bonus: Affinity Booster 1.25x (now Affinity 1.25x)' -and $fbEv[4] -like 'Fissure bonus: a random Exceptional relic (now *Resource Drop Chance 1.25x)' -and
        $fbEv[5] -like 'Fissure bonus: Affinity Booster 1.5x (now Affinity 1.5x, Credit 1.25x*' -and $fbEv.Count -eq 6 -and
        @($fbc.events | Where-Object { $_.text -like 'Fissure bonus*' }).Count -eq 0 }
    # (2026-12-15, the owner's Convoy) Convoy is endless; an elite squad, a delivery and the road's mines are read; a reward
    # screen whose rewards never come is told after 30 s (once), one whose rewards come is not.
    $cvT0 = [DateTimeOffset]::Parse('2026-12-10T18:00:00Z').ToUnixTimeMilliseconds()
    $cv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $cv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_CONVOY_DEFENSE with location TauNode999',
        '40.000 Script [Info]: ConvoyDefense.lua: SpawnEliteEnemy Leader: /Npc/HMTauDaxMountedKnockbackCommanderAgent12 Spawned!',
        '41.000 Script [Info]: ConvoyDefense.lua: SpawnEliteEnemy Squad Memember: /Npc/HMTauDaxMountedBomberAgent13 Spawned!',
        '50.000 Script [Info]: EggMine.lua: userdata: 0x00000AB12: Disarmed successfully', '51.000 Script [Info]: EggMine.lua: userdata: 0x00000AB13: Destroyed via damage',
        '60.000 Script [Info]: ConvoyDefense.lua: Vehicle reached Terminus', '66.000 Sys [Info]: VoidProjections: OpenVoidProjectionRewardScreen - PostMigration: 0')
    $cv.activity.state = 'playing'
    Update-PantheonLiveForecast -Live $cv -NowMs ($cvT0 + 80000); $cvEarly = @($cv.events | Where-Object { $_.text -like 'The relic reward screen*' }).Count
    Update-PantheonLiveForecast -Live $cv -NowMs ($cvT0 + 97000); Update-PantheonLiveForecast -Live $cv -NowMs ($cvT0 + 120000)
    $cvOk = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $cvOk -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_CONVOY_DEFENSE with location TauNode999',
        '66.000 Sys [Info]: VoidProjections: OpenVoidProjectionRewardScreen - PostMigration: 0', '72.000 Script [Info]: ProjectionRewardChoice.lua: Got rewards')
    $cvOk.activity.state = 'playing'; Update-PantheonLiveForecast -Live $cvOk -NowMs ($cvT0 + 120000)
    $cvPod = @{ missionType = 'MT_CONVOY_DEFENSE'; objective = @{ panelMax = @{}; panelAlerted = @{}; cryoFull = (New-Object System.Collections.ArrayList) } }
    $cvPodL = New-PantheonLiveState -Path 'none'
    & (Get-Module Pantheon.Live) { param($l, $a) Test-PantheonLivePanelAlert -Live $l -A $a -Name 'cryopodHealth' -Value 10000 -At 1000; Test-PantheonLivePanelAlert -Live $l -A $a -Name 'cryopodHealth' -Value 4000 -At 2000 } $cvPodL $cvPod
    Test-Check 'Live (2026-12-15): in Convoy the cryopod''s health panel is the convoy''s' { @($cvPodL.events | Where-Object { $_.text -like 'The convoy *' }).Count -ge 1 -and @($cvPodL.events | Where-Object { $_.text -like '*cryopod*' }).Count -eq 0 }
    # (2026-12-15) Convoy out of fuel (state 100/110) and moving again (30); a hub picked from the star chart is a trip, not a
    # mission; another mode's ModeState line is no miss of the three modes' rule.
    $cvF = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $cvF -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_CONVOY_DEFENSE with location TauNode999',
        '40.000 Script [Info]: ConvoyDefense.lua: ModeState = 110 (ModeState)', '41.000 Script [Info]: ConvoyDefense.lua: ModeState = 100 (ModeState)',
        '60.000 Script [Info]: ConvoyDefense.lua: ModeState = 60 (ModeState)', '65.000 Script [Info]: ConvoyDefense.lua: ModeState = 30 (ModeState)')
    $hubT = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $hubT -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '20.000 Script [Info]: GenericMenu.lua: Confirm sector PeritaHub_HUB', '22.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Test Oasis (Perita)')
    Test-Check 'Live (2026-12-15): Convoy out of fuel told once and moving again; a hub from the star chart is a trip; other modes'' ModeState lines are no miss' {
        @($cvF.events | Where-Object { $_.text -eq 'The convoy is out of fuel: refuel it' }).Count -eq 1 -and @($cvF.events | Where-Object { $_.text -eq 'The convoy moves again' }).Count -eq 1 -and
            @($hubT.events | Where-Object { $_.text -like 'Heading to Test Oasis*' }).Count -eq 1 -and @($hubT.events | Where-Object { $_.text -like 'Mission chosen*' }).Count -eq 0 -and
            (Get-PantheonLiveLineRule -Line '1.0 Script [Info]: SurvivalMissionBonusObjective.lua: ModeState = 2 (SurvivalBonusObjectiveState)') -notlike 'miss:*' -and
            (Get-PantheonLiveLineRule -Line '1.0 Script [Info]: EntratiVoidVaults.lua: ModeState = 3 (ModeState)') -eq 'mode:state'
    }
    $smt = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $smt -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999')
    $smt.activity['squad'] = 2
    Add-PantheonLiveLines -Live $smt -Lines @('40.000 Game [Info]: Smeeta Kavat was killed by 390 / 1,104 damage from a level 180 Blitz using a HMTauDaxKatana')
    Test-Check 'Live (2026-12-15): a companion named by its kind, in a squad, is told as a squad companion (the line never says whose)' {
        @($smt.events | Where-Object { $_.text -like 'A squad companion (Smeeta Kavat) died by level 180 Blitz*' }).Count -eq 1 }
    $hl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $hl -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999',
        '90.000 Game [Info]: Host doesn''t want to continue.',
        '90.001 Game [Info]: Host doesn''t want to continue, but someone else wants!.')
    Test-Check 'Live (2026-12-14): the host leaving while the squad goes on is told once' {
        @($hl.events | Where-Object { $_.text -like 'You leave as host; the squad goes on*' }).Count -eq 1 }
    $ed = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ed -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_MOBILE_DEFENSE with location TauNode999',
        '40.000 Script [Info]: EngineerDefense.lua: Mode State Changed: STARTED',
        '41.000 Script [Info]: EngineerDefense.lua: Mode State Changed: GO_TO_NEXT',
        '50.000 Script [Info]: EngineerDefense.lua: Attach marker to HMSyndicateMedallionEPickup',
        '60.000 Script [Info]: EngineerDefense.lua: Mode State Changed: DEFEND',
        '70.000 Script [Info]: EngineerDefense.lua: SpawnEliteEnemy Leader: /Npc/HMAbductorAgent12 Spawned!',
        '80.000 Script [Info]: EngineerDefense.lua: Mode State Changed: DEFEND_COMPLETED',
        '85.000 Script [Info]: EngineerDefense.lua: EngineerDefense.lua engineer teleported. Stuck count - 1',
        '90.000 Script [Info]: EngineerDefense.lua: Mode State Changed: COMPLETED')
    $edEv = @($ed.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-14): Engineer Defense: the engineer moving, stopping and each point defended, an elite squad, a medallion marked, a stuck engineer' {
        ($edEv -contains 'The engineer moves on: follow it') -and ($edEv -contains 'The engineer stopped: defend it (point 1)') -and ($edEv -contains 'Point 1 defended') -and
        ($edEv -contains 'Engineer Defense complete (1 point)') -and ($edEv -contains 'Elite squad 1 spawned: Abductor') -and
        ($edEv -contains 'Syndicate medallion marked on the map (1 so far): pick it up') -and ($edEv -contains 'The engineer got stuck: the game moved it on') }
    $sx = New-PantheonLiveState -Path 'none'
    & (Get-Module Pantheon.Live) { $script:LiveFrameNames = @{ Inkblot = 'Follie' } }
    Add-PantheonLiveLines -Live $sx -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode999',
        '40.000 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.100 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.200 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.300 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.400 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.500 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '40.600 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '41.000 Script [Error]: Script Error: /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua:713: attempt to index nil with boolean: In /Lotus/Powersuits/Inkblot/Abilities/InkClone.lua::TriggerExited(713) with owner InkCloneTrigger',
        '50.000 Script [Error]: Script Error: /Lotus/Scripts/MadeUp.lua:1: one error alone')
    & (Get-Module Pantheon.Live) { $script:LiveFrameNames = @{} }
    Test-Check 'Live (2026-12-14): a burst of one script''s errors is told once, by the Warframe''s name (Follie''s Ink Clone); a lone error is not' {
        @($sx.events | Where-Object { $_.text -eq "Follie's Ink Clone script is failing over and over: the game may stutter" }).Count -eq 1 -and
        @($sx.events | Where-Object { $_.text -like '*MadeUp*' }).Count -eq 0 }
    $th = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $th -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '40.000 Script [Info]: ThumperBossLaserAbility.lua: ACTIVATING LASER!',
        '45.000 Script [Info]: ThumperBossLaserAbility.lua: ACTIVATING LASER!',
        '60.000 Script [Info]: ThumperBossLaserAbility.lua: ACTIVATING LASER!',
        '70.000 Game [Info]: ZanukaPetAvatar441 was downed by 7,924 / 7,923 damage from a level 175 Confront Kigah''s Thumper using a HMPrimeThumperPowerSuit')
    Test-Check 'Live (2026-12-14): Kigah''s Thumper: its laser told (not twice in 10 s); its name as its health bar shows it' {
        @($th.events | Where-Object { $_.text -like "The Thumper fires its laser*" }).Count -eq 2 -and
        @($th.events | Where-Object { $_.text -like "A companion was downed by level 175 Confront Kigah's Thumper*" }).Count -eq 1 }
    $tm = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tm -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '32.000 Game [Info]: TennoAvatar440 with ID 12 [x] has new player: MateOne',
        '40.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by TennoAvatar440, target = HMPrimeThumperBossAvatar480 @ Vector(-44.7, 5.9, -188.6), projectile vi = Vector(16.1, 11.2, 33.0), lifetime = 1.2',
        '45.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by TennoAvatar999, target = HMPrimeThumperBossAvatar480 @ Vector(-44.7, 5.9, -188.6), projectile vi = Vector(16.1, 11.2, 33.0), lifetime = 1.2')
    Test-Check 'Live (2026-12-14): Kigah''s Thumper: each mine sent into it counted, by player' {
        (@($tm.events | ForEach-Object { $_.text }) -contains 'MateOne sent a mine into the Thumper (1 so far: its armour has 9 plates)') -and
        (@($tm.events | ForEach-Object { $_.text }) -contains 'A Warframe sent a mine into the Thumper (2 so far: its armour has 9 plates)') }
    $tv = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tv -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '40.000 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.100 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.200 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.300 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.400 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.500 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.600 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.700 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.800 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '40.900 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '41.000 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '60.000 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '60.300 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '60.600 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.000 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.100 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.200 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.300 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.400 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '73.500 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!')
    Test-Check 'Live (2026-12-14): the Thumper''s mines landing (a burst of five or more) told once a volley; three alone are not' {
        @($tv.events | Where-Object { $_.text -eq 'The Thumper scattered its mines: knock them back into it' }).Count -eq 2 }
    $tc = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tc -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '50.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by VoidCloneMoaPetAvatar989, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '52.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '53.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target pos = Vector(1, 2, 3), lifetime = 1.2')
    Test-Check 'Live (2026-12-14): a mine a companion''s clone or a companion sends into the Thumper counts toward its 9 plates' {
        $x = @($tc.events | Where-Object { $_.text -like '* sent a mine into the Thumper*' } | ForEach-Object { $_.text })
        $x.Count -eq 2 -and $x[0] -eq 'A clone sent a mine into the Thumper (1 so far: its armour has 9 plates)' -and $x[1] -like 'A companion sent a mine into the Thumper (2 so far*' }
    $t9 = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $t9 -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '50.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '52.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '54.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '56.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '58.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '60.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '62.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '64.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '66.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '68.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    Test-Check 'Live (2026-12-14): the ninth mine into the Thumper told as the one that wins the fight; none counted past it' {
        $x = @($t9.events | Where-Object { $_.text -like '*mine into the Thumper*' -or $_.text -like '*last plate*' } | ForEach-Object { $_.text })
        $x.Count -eq 9 -and $x[8] -eq "A companion broke the Thumper's last plate: the fight is won" -and $x[7] -like '*(8 so far*' }
    $tn = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tn -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '40.000 Sys [Info]: Cinematic /Layer4/Layer10/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/TauHighMoon/Thumper/ThumperBossIntro01_cin.fbx',
        '45.000 AI [Info]:  Agent /Npc/HMPrimeThumperBossAgent209 UsePowerSuitAbilitiesBehavior started child script behavior PlayAnimationBehavior !',
        '47.000 AI [Info]:  Agent /Npc/HMPrimeThumperBossAgent209 UsePowerSuitAbilitiesBehavior started child script behavior PlayAnimationBehavior !',
        '60.000 AI [Info]:  Agent /Npc/HMPrimeThumperBossAgent209 UsePowerSuitAbilitiesBehavior started child script behavior PlayAnimationBehavior !',
        '70.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '72.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '74.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '76.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '78.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '80.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '82.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '84.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '86.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '90.000 AI [Info]:  Agent /Npc/HMPrimeThumperBossAgent209 UsePowerSuitAbilitiesBehavior started child script behavior PlayAnimationBehavior !',
        '91.000 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '91.100 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '91.200 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '91.300 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '91.400 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!',
        '91.500 Game [Info]: Projectile::Die() twice on HMThumperTargetedMineProjectile !!!')
    Test-Check 'Live (2026-12-14): the Thumper''s Supernova told at its wind-up (not twice in 8 s), the relays done at its intro; neither it nor a volley after the ninth mine' {
        @($tn.events | Where-Object { $_.text -eq 'The Thumper charges its Supernova: get clear of it (about 10 s)' }).Count -eq 2 -and
        @($tn.events | Where-Object { $_.text -eq "All three control relays charged: Kigah's Thumper arrives" }).Count -eq 1 -and
        @($tn.events | Where-Object { $_.text -like 'The Thumper scattered*' }).Count -eq 0 }
    $tw = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tw -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '40.000 Game [Info]: ZanukaPetAvatar1269 was downed by 5 / 4 damage from a HMThumperProximityMineProjectile using a HMThumperProximityMineProjectile')
    Test-Check 'Live (2026-12-14): a Perita enemy''s gun and the Thumper''s mine named in words' {
        (& (Get-Module Pantheon.Live) { ConvertTo-PantheonLiveWeaponText -With 'HMTauDaxHeavyArchgun' }) -eq 'Heavy Archgun' -and
        (& (Get-Module Pantheon.Live) { ConvertTo-PantheonLiveWeaponText -With 'HMTauDaxKatana' }) -eq 'Katana' -and
        @($tw.events | Where-Object { $_.text -eq 'A companion was downed by a Thumper Proximity Mine' }).Count -eq 1 }
    $tr = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tr -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999')
    $r0 = Get-PantheonLiveAssassinRings -Activity $tr.activity
    Add-PantheonLiveLines -Live $tr -Lines @('40.000 Sys [Info]: Cinematic /Layer4/Layer10/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/TauHighMoon/Thumper/ThumperBossIntro01_cin.fbx')
    $tr.activity['bossBar'] = @{ fill = 0.42; colour = 'health'; at = 0 }
    $r1 = Get-PantheonLiveAssassinRings -Activity $tr.activity
    Add-PantheonLiveLines -Live $tr -Lines @(        '50.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '52.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '54.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    $r2 = Get-PantheonLiveAssassinRings -Activity $tr.activity
    $tr.activity['bossPlates'] = @{ left = 7; at = 0 }; $r2s = Get-PantheonLiveAssassinRings -Activity $tr.activity; $tr.activity.Remove('bossPlates')
    Add-PantheonLiveLines -Live $tr -Lines @(        '56.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '58.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '60.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '62.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '64.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '66.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    $r3 = Get-PantheonLiveAssassinRings -Activity $tr.activity
    Test-Check 'Live (2026-12-14): an Assassination boss''s rings: none before it comes in; the Thumper''s health in the bar''s colour, then its 9 plates as mines go in; none once beaten' {
        $null -eq $r0 -and $r1.pct -eq 42 -and $r1.label -eq '42%' -and $r1.title -eq "Kigah's Thumper" -and (@($r1.colour) -join ',') -eq '214,48,48' -and
        $r1.inner.pct -eq 100 -and $r1.inner.segments -eq 9 -and
        $r2.pct -eq 0 -and $r2.label -eq '6/9' -and $r2s.label -eq '7/9' -and $r2.inner.pct -eq 67 -and $r3.sub -eq 'defeated' -and $r3.inner.pct -eq 0 -and
        (Test-PantheonLiveBossWindow -Live $tr -NowMs 0) -eq $false }
    $tg = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tg -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location SolNode999',
        '40.000 Sys [Info]: Cinematic /Layer4/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/Some/SomeBossIntro_cin.fbx')
    $tg.activity['bossBar'] = @{ fill = 0.9; colour = 'armour'; at = 0 }
    $rg = Get-PantheonLiveAssassinRings -Activity $tg.activity
    Test-Check 'Live (2026-12-14): any Assassination boss gets its health ring at its intro (no plates ring)' {
        $rg.pct -eq 90 -and (@($rg.colour) -join ',') -eq '217,163,54' -and $null -eq $rg.inner -and (Test-PantheonLiveBossWindow -Live $tg -NowMs 0) }
    $pb = New-Object System.Drawing.Bitmap 1920, 1080
    $pg = [System.Drawing.Graphics]::FromImage($pb); $pg.Clear([System.Drawing.Color]::FromArgb(40, 60, 50))
    for ($pi = 0; $pi -lt 6; $pi++) { $pcx = [int](960 - 304 + ($pi + 0.5) * 608 / 9); $pg.FillRectangle([System.Drawing.Brushes]::White, $pcx - 4, 88, 9, 9) }
    $plates6 = [Pantheon.Vision]::ReadBossPlates($pb, 9)
    $pg.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(217, 163, 54))), 656, 87, 608, 8); $platesGold = [Pantheon.Vision]::ReadBossPlates($pb, 9)
    $pg.Dispose(); $pb.Dispose()
    Test-Check 'Vision (2026-12-14): a boss bar''s plates read by their diamonds (6 of 9 intact); a gold fill is not plates' { $plates6 -eq 6 -and $platesGold -eq -1 }
    $tx = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tx -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode999',
        '40.000 Sys [Info]: Cinematic /Layer4/Layer10/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/TauHighMoon/Thumper/ThumperBossIntro01_cin.fbx',
        '50.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '52.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '54.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '56.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '58.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '60.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '62.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8',
        '64.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    $tx.activity['bossPlates'] = @{ left = 2; at = 0 }
    Add-PantheonLiveLines -Live $tx -Lines @(        '66.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    $rx9 = Get-PantheonLiveAssassinRings -Activity $tx.activity
    $tx.activity['bossPlates'] = @{ left = 1; at = 0 }
    Add-PantheonLiveLines -Live $tx -Lines @(        '68.000 Script [Info]: ThumperBossTargetedMineProjectile.lua: HMThumperTargetedProximityMinehit by MoaPetAvatar745, target = HMPrimeThumperBossAvatar968 , -13.5, -68.8')
    Test-Check 'Live (2026-12-14): a mine that broke no plate: the ninth counted while the screen shows two plates, the win told at the next' {
        $x = @($tx.events | Where-Object { $_.text -like '*Thumper*' -and $_.text -like '*mine*' -or $_.text -like '*last plate*' } | ForEach-Object { $_.text })
        $rx9.label -eq '2/9' -and @($x | Where-Object { $_ -like '*(9 so far*' }).Count -eq 1 -and $x[-1] -eq "A companion broke the Thumper's last plate: the fight is won" -and (Get-PantheonLiveAssassinRings -Activity $tx.activity).sub -eq 'defeated' }
    $tw = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $tw -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode998',
        '35.000 Game [Info]: LaikaTest was killed by 300 / 299 damage from a level 175 JELDRIN & ZOFF')
    $tw0 = Get-PantheonLiveAssassinRings -Activity $tw.activity
    Add-PantheonLiveLines -Live $tw -Lines @(        '40.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  INTRO CIN PLAYING',
        '60.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 1: INTERIOR PHASE')
    foreach ($q in 1..6) { [void](Update-PantheonLiveBossBar -Activity $tw.activity -Fill 0.5 -Colour 'health' -NowMs $q) }
    foreach ($q in 1..3) { [void](Update-PantheonLiveBossBar -Activity $tw.activity -Fill 0.7 -Colour 'health' -NowMs $q) }
    $twUp = [double]$tw.activity['bossBar'].fill
    $twOdd = @(foreach ($q in 0.3, 0.45, 0.3) { Update-PantheonLiveBossBar -Activity $tw.activity -Fill $q -Colour 'health' -NowMs 9 })
    $tw1 = Get-PantheonLiveAssassinRings -Activity $tw.activity
    Add-PantheonLiveLines -Live $tw -Lines @('80.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  TRANSITION CINEMATIC')
    Add-PantheonLiveLines -Live $tw -Lines @('80.500 Sys [Info]: Cinematic /Layer255/Layer6/Layer15/SentientTwinTransitionCinematic1 Play()')
    $twCine = @(foreach ($q in 1..8) { Update-PantheonLiveBossBar -Activity $tw.activity -Fill 0.6 -Colour 'health' -NowMs $q })
    Add-PantheonLiveLines -Live $tw -Lines @('82.000 Sys [Info]: Cinematic /Layer255/Layer6/Layer15/SentientTwinTransitionCinematic1 Stop(stopFromSkipped=1)')
    foreach ($q in 1..11) { [void](Update-PantheonLiveBossBar -Activity $tw.activity -Fill 0.8 -Colour 'health' -NowMs $q) }
    $tw15 = Get-PantheonLiveAssassinRings -Activity $tw.activity
    $twGrey = @(foreach ($q in 1..6) { Update-PantheonLiveBossBar -Activity $tw.activity -Fill 0.6 -Colour 'grey' -NowMs 9 })
    $twGreyFill = [double]$tw.activity['bossBar'].fill
    Add-PantheonLiveLines -Live $tw -Lines @('85.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 2: EXECUTE')
    $twEx = Get-PantheonLiveAssassinRings -Activity $tw.activity
    Add-PantheonLiveLines -Live $tw -Lines @(        '90.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS DEFEATED')
    $tw2 = Get-PantheonLiveAssassinRings -Activity $tw.activity
    Test-Check 'Live (2026-12-14): the twins'' double ring (phase 1 outside, 2 inside), the bar moving only on 3 agreeing reads and never up within a phase; defeated once beaten; a solo companion copy is not a squad''s' {
        $null -eq $tw0 -and $tw1.title -eq 'Jeldrin & Zoff' -and $tw1.pct -eq 50 -and $tw1.sub -eq 'phase 1: inside' -and $tw1.inner.pct -eq 100 -and $twUp -eq 0.5 -and -not ($twOdd -contains $true) -and
        $tw15.pct -eq 0 -and $tw15.label -eq '80%' -and $tw15.inner.pct -eq 80 -and $tw15.sub -eq 'phase 2: halfway' -and ($twGrey -contains $true) -and $twGreyFill -eq 0.6 -and -not ($twCine -contains $true) -and $twEx.label -eq '0%' -and $twEx.inner.pct -eq 0 -and $tw2.sub -eq 'defeated' -and
        @($tw.events | Where-Object { $_.text -like 'A companion (LaikaTest) died*' }).Count -eq 1 }
    $fo = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $fo -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode997',
        '40.000 Game [Info]: ZanukaPetAvatar77 was downed by 300 / 299 damage from a level 175 Sump Breachgunner',
        '50.000 Sys [Info]: Revive completed on ZanukaPetAvatar77',
        '60.000 Game [Info]: ZanukaPetAvatar77 was downed by 300 / 299 damage from a level 175 Drowner Aerospira',
        '70.000 Sys [Info]: Revive completed on ZanukaPetAvatar77',
        '80.000 Game [Info]: ZanukaPetAvatar77 was downed by 300 / 299 damage from a level 175 Sump Breachgunner',
        '400.000 Sys [Info]: Revive completed on ZanukaPetAvatar77')
    $foT = @($fo.events | Where-Object { $_.text -like 'A companion*' } | ForEach-Object { $_.text })
    $x = [char]0xD7
    Test-Check 'Live (2026-12-14): repeats folded: a companion downed 3 times and revived, one line each with a count, the newest cause; a revive past 2 minutes starts a new line' {
        $foT.Count -eq 3 -and $foT[1] -eq "A companion was downed ($($x)3), the last by level 175 Sump Breachgunner" -and $foT[0] -eq "A companion was revived ($($x)2)" -and $foT[2] -eq 'A companion was revived' }
    # Confidence states of the boss ring.
    $cf = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $cf -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode996',
        '40.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 1: INTERIOR PHASE')
    $cA = Get-PantheonLiveAssassinRings -Activity $cf.activity -NowMs 1000
    foreach ($q in 1..6) { [void](Update-PantheonLiveBossBar -Activity $cf.activity -Fill 0.8 -Colour 'armour' -NowMs (1000 + $q)) }
    $cB = Get-PantheonLiveAssassinRings -Activity $cf.activity -NowMs 1010
    [void](Update-PantheonLiveBossBar -Activity $cf.activity -Fill 0.5 -Colour 'armour' -NowMs 1020)
    $cC = Get-PantheonLiveAssassinRings -Activity $cf.activity -NowMs 1030
    $cD = Get-PantheonLiveAssassinRings -Activity $cf.activity -NowMs 13020
    Test-Check 'Live (2026-12-14): the boss ring''s confidence: pending before its bar is read, confirmed once reads agree, pending when a new read disagrees, stale after 8 s unread' {
        $cA.state -eq 'pending' -and $cA.note -eq 'reading its bar' -and $cB.state -eq 'confirmed' -and $cB.pct -eq 80 -and $cC.state -eq 'pending' -and $cC.pct -eq 80 -and $cC.note -eq 'checking the bar' -and
        $cD.state -eq 'stale' -and $cD.note -eq 'last seen 12 s ago' }
    # (2026-12-14, the overlay drew nothing: its repaint key's format threw, -f taking its values before a + did) The
    # overlay's own key function (Get-PantheonOverlayGaugeKey), called on a ring with every field, and on one with
    # hardly any under a box 54 rows high.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Overlay.psm1') -Force -DisableNameChecking
    $gd = @{ pct = 40; title = 'T'; sub = 'S'; note = 'N'; label = '4/9'; colour = @(1, 2, 3); state = 'pending'; inner = @{ pct = 7 } }
    $gkOk = try {
        $gkey = Get-PantheonOverlayGaugeKey -Data $gd -AreaHeight 66 -X0 10 -BoxHeight ''
        $gkey2 = Get-PantheonOverlayGaugeKey -Data @{ pct = 5; title = 'T' } -AreaHeight 1080 -X0 $null -BoxHeight 54
        ($gkey -split '\|').Count -eq 10 -and $gkey -ceq '40|T|S|N|66|10|4/9|1,2,3pending|7|' -and $gkey2 -ceq '5|T|||1080|||||54'
    } catch { $false }
    Test-Check 'Overlay (2026-12-14): the ring''s repaint key is made without error from every field (state and inner ring included)' { $gkOk }
    $rku = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rku -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to sacrifice',
        '4 x Some Alliance Card',
        'and 100,000 to earn the title of Celebrity with Fornax Alliance?, title= leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)',
        '11.000 Script [Info]: Dialog.lua: Dialog::SendResult(4)',
        '11.100 Sys [Info]: Created /Lotus/Interface/SyndicateTitleEarned.swf')
    Test-Check 'Live (2026-12-14): a syndicate rank-up told once the title is earned: the syndicate, the title and its standing' {
        @($rku.events | Where-Object { $_.text -eq 'Ranked up with Fornax Alliance: Celebrity (100,000 standing)' }).Count -eq 1 }
    $ag = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ag -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ASSASSINATION with location TauNode995',
        '40.000 Script [Info]: SentientTwinArenaScript.lua: New Arena State:  BOSS PHASE 1: INTERIOR PHASE')
    foreach ($q in 1..6) { [void](Update-PantheonLiveBossBar -Activity $ag.activity -Fill 0.79 -Colour 'health' -NowMs $q) }
    foreach ($q in @(@(0.6, 'grey'), @(0.6, 'grey'), @(0.79, 'health'), @(0.6, 'grey'), @(0.6, 'grey'), @(0.6, 'grey'), @(0.6, 'grey'))) { [void](Update-PantheonLiveBossBar -Activity $ag.activity -Fill $q[0] -Colour $q[1] -NowMs 9) }
    $agR = Get-PantheonLiveAssassinRings -Activity $ag.activity -NowMs 10
    Test-Check 'Live (2026-12-14): a big drop confirmed by 6 agreeing reads of the last 8, a stray read among them not starting the count again' {
        $agR.pct -eq 60 -and $agR.state -eq 'confirmed' }
    $wcu = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $wcu -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: Dialogue: Boolean Accuse',
        '10.001 Sys [Info]: Dialogue: Boolean Manifold',
        '10.200 Script [Info]: Dialog.lua: Dialog::CreateOk(description=<font face="Some Font" size="26" color="#BEA966">WRONG CULPRIT</font><br><br>Incorrect accusation, please wait until daily reset before making another accusation for this Mystery., title= leftItem=/Menu/Confirm_Item_Ok)')
    Test-Check 'Live (2026-12-14): a wrong accusation names its mystery and the wait to the daily reset (00:00 UTC) from the line''s own time' {
        @($wcu.events | Where-Object { $_.text -eq "Wrong culprit for The Haulers' Debt: you can accuse again after the daily reset (in 5 h 59 min)" }).Count -eq 1 -and @($wcu.events | Where-Object { $_.text -like 'Clue found*' }).Count -eq 0 }
    $nwk = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $nwk -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '30.000 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"Some Hub to Other Hub (FORNAX) - THE STEEL PATH"} with MissionInfo:',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_LANDSCAPE with location TauNode990',
        '40.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=You are on a Nightwalk. Experience Fornax like a local. There will be no combat., title= leftItem=/Menu/Confirm_Item_Ok)')
    $nwF = Get-PantheonLiveForecast -Activity $nwk.activity
    Test-Check 'Live (2026-12-14): a Nightwalk (no combat) is given no boss window' { $nwk.activity['nightwalk'] -and -not $nwF.boss }
    $rcu = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rcu -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: Dialogue: Boolean Accuse',
        '10.001 Sys [Info]: Dialogue: Boolean Rustgarden',
        '10.200 Script [Info]: Dialog.lua: Dialog::CreateOk(description=<font face="Some Font" size="26" color="#BEA966">CULPRIT IDENTIFIED!</font><br><br>That was correct! You can now confront the guilty party., title= leftItem=/Menu/Confirm_Item_Ok)',
        '11.000 Sys [Info]: Dialogue: Boolean Accuse')
    Test-Check 'Live (2026-12-14): a right accusation names its mystery and says the culprit can be confronted' {
        @($rcu.events | Where-Object { $_.text -eq 'Culprit identified for The First Block: you can now confront the guilty party' }).Count -eq 1 }
    $hks = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $hks -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode991',
        '50.000 Game [Info]: ZanukaPetAvatar12 was downed by 25 / 24 damage from a level 221 Hokra-Sten using a TscEsoptrolystSuitB')
    Test-Check 'Live (2026-12-14): a Hokra named "Hokra-Sten" by the game is told as "Hokra Sten"' {
        @($hks.events | Where-Object { $_.text -like '*Hokra Sten*' -and $_.text -notlike '*Hokra-*' }).Count -eq 1 }
    $bng = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $bng -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode991',
        '100.000 Script [Info]: LotusGameRules.lua: Spawning Stalker, Max Enemy Level: 247, ActiveJob: true, Recalculated Level: 247',
        '112.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!',
        '!133.000 Script [Info]: LotusGameRules.lua: persistent enemy was killed!')
    Test-Check 'Live (2026-12-14): a line starting with a stray mark ("!133.000 ...") keeps its time: the boss killed after 21 s, not a negative time' {
        @($bng.events | Where-Object { $_.text -like '* killed after 21 s' }).Count -eq 1 -and @($bng.events | Where-Object { $_.text -like '*after -*' }).Count -eq 0 }
    $hzd = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $hzd -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode991',
        '40.000 Game [Info]: ZanukaPetAvatar12 was downed by 25 / 24 damage from /Layer2/Layer38/Prefab13/DamageTrigger1 using a DamageTrigger',
        '300.000 Game [Info]: ZanukaPetAvatar12 was downed by 25 / 24 damage from a level 192 Sump Bloodeye using a TauSniperRifleAI')
    $hzT = @($hzd.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-14): a level hazard is told as one (no path); an enemy''s gun without its "AI"' {
        @($hzT | Where-Object { $_ -like '*by a hazard in the level' }).Count -eq 1 -and @($hzT | Where-Object { $_ -like '*Layer*' -or $_ -like '* AI)*' }).Count -eq 0 }
    # (2026-12-14, the owner: "more resilient to freezing") The rings carry their clocks for the overlay to count itself.
    $ckA = @{ kind = 'mission'; state = 'playing'; steelPath = $true; bosses = (New-Object System.Collections.ArrayList); blackRain = @{ possible = $true; lastStart = [long]1000000; lastSign = [long]1010000 } }
    [void]$ckA.bosses.Add(@{ name = 'Hokra Zef'; spawnedAt = [long]1000000 })
    $ckB = Get-PantheonLiveBossRing -Activity $ckA -NowMs 1030000 -Chance $null
    $ckR = Get-PantheonLiveRainRing -Activity $ckA -NowMs 1012000 -Chance $null
    Test-Check 'Overlay (2026-12-14): the boss ring''s "up for" and the rain ring''s "falling for" carry their start, for the overlay to keep counting' {
        $ckB.sub -eq 'up for 0:30' -and @($ckB.clocks)[0].from -eq 1000000 -and @($ckB.clocks)[0].text -eq 'up for {t}' -and
        @($ckR.clocks | Where-Object { $_.field -eq 'sub' -and $_.from -eq 1000000 }).Count -eq 1 }
    # (2026-12-15) The overlay counts its pieces' clocks itself. The function is one of the overlay's parts: the module
    # makes it known here just as on the overlay's own thread, and it is called here as it is.
    Test-Check 'Overlay (2026-12-15): a piece''s clocks are counted by the overlay itself: up from a start, down to an end (then its "after" text), rounded up where asked, or as the share of a span left' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Overlay.psm1') -Force -DisableNameChecking
        $ck1 = Resolve-PantheonOverlayClocks -NowMs 1075000 -Data @{ sub = 'x'; note = 'y'; left = 1.0; clocks = @(
            @{ field = 'sub'; text = 'up for {t}'; from = [long]1000000 }, @{ field = 'note'; text = 'Next in about {t}'; to = [long]1100000; after = 'Next any moment' },
            @{ field = 'left'; to = [long]1076500; span = 3000 }, @{ field = 'text'; text = 'Bounty: {t}'; to = [long]1075200; up = $true }) }
        $ck2 = Resolve-PantheonOverlayClocks -NowMs 1100500 -Data @{ note = 'y'; clocks = @(@{ field = 'note'; text = 'Next in about {t}'; to = [long]1100000; after = 'Next any moment' }) }
        $ck3 = @{ sub = 'plain' }
        $ck1.sub -eq 'up for 1:15' -and $ck1.note -eq 'Next in about 0:25' -and [math]::Abs($ck1.left - 0.5) -lt 0.001 -and $ck1.text -eq 'Bounty: 0:01' -and
        $ck2.note -eq 'Next any moment' -and [object]::ReferenceEquals((Resolve-PantheonOverlayClocks -Data $ck3 -NowMs 5), $ck3) }
    # (2026-12-15) The whole overlay run off the screen with every piece fed, the helper then "busy" (no beat, nothing
    # sent). The overlay's script is inside one try, so an error in a piece ended that tick there and showed nowhere:
    # the pieces after it stood still (the rings drew nothing for 44 minutes on 2026-12-14). Each piece now runs in its
    # own try and tells its fault. Here: none told, each piece up, and each drawn (its picture is taken: off the screen
    # nothing is painted otherwise); then one piece made faulty.
    $ovE = $null; $ovErrs = @('not run'); $ovShown = @{}; $ovPics = @(); $ovFault = @('not run'); $ovAgain = @('not run'); $ovKept = @{}; $ovPics2 = @('not run')
    $ovDir = Join-Path $scratch 'overlay-pictures'; $ovDir2 = Join-Path $scratch 'overlay-pictures-2'
    New-Item -ItemType Directory -Path $ovDir, $ovDir2 -Force | Out-Null
    $ovPicNames = { param($dir) @(Get-ChildItem -LiteralPath $dir -Filter *.png | Where-Object { $_.Length -gt 300 } | ForEach-Object { $_.BaseName } | Sort-Object) }
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Overlay.psm1') -Force -DisableNameChecking
        $ovE = Start-PantheonOverlay
        $ovB = $ovE.Box; $ovNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $ovB.Area = New-Object System.Drawing.Rectangle -20000, -20000, 1920, 1080
        $ovB.Beat = [DateTime]::UtcNow
        $ovB.Gauge = @{ pct = 100; title = 'Hokra Zef'; sub = 'up for 0:00'; note = 'Beware: he dashes into you: keep moving sideways'; colour = $null; inner = $null; label = $null; state = $null; at = 0; clocks = @(@{ field = 'sub'; text = 'up for {t}'; from = [long]($ovNow - 5000) }) }; $ovB.GaugeAt = [DateTime]::UtcNow
        $ovB.Rain = @{ pct = 12; title = 'Black Rain'; sub = 'in the next minute'; note = 'Next in about 0:01'; colour = $null; segments = $null; label = $null; clocks = @(@{ field = 'note'; text = 'Next in about {t}'; to = [long]($ovNow + 700); after = 'Next any moment' }) }; $ovB.RainAt = [DateTime]::UtcNow
        $ovB.Siphons = @(@{ pct = 64; y = 300 }); $ovB.SiphonsAt = [DateTime]::UtcNow
        $ovB.LifeLeft = @{ text = 'Time Left: 1:23'; x = 100; y = 280; clocks = @(@{ field = 'text'; text = 'Time Left: {t}'; to = [long]($ovNow + 83000) }) }; $ovB.LifeLeftAt = [DateTime]::UtcNow
        $ovB.Joker = @{ img = $null; key = 'shooting|30'; mode = 'shooting'; left = 1.0; clocks = @(@{ field = 'left'; to = [long]($ovNow + 3000); span = 3000 }) }; $ovB.JokerAt = [DateTime]::UtcNow
        $ovB.Panel = @('Portau  1 - 0', 'Play the 7'); $ovB.PanelAt = [DateTime]::UtcNow
        [void]$ovB.Queue.Add(@{ text = 'Hokra Zef spawned (level 392): beware, he dashes into you'; kind = 'boss' }); [void]$ovB.Queue.Add(@{ text = 'A test toast'; kind = 'squad' })
        $ovFed = [DateTime]::UtcNow
        Start-Sleep -Milliseconds 1000
        $ovB.Snap = $ovDir
        $ovUntil = [DateTime]::UtcNow.AddSeconds(4); while (-not $ovB['Snapped'] -and [DateTime]::UtcNow -lt $ovUntil) { Start-Sleep -Milliseconds 100 }
        $ovPics = @(& $ovPicNames $ovDir)
        # Four and a half seconds on with nothing more sent: past the 3 s a piece is kept by a helper that is running.
        while (([DateTime]::UtcNow - $ovFed).TotalSeconds -lt 4.5) { Start-Sleep -Milliseconds 100 }
        $ovShown = @{ rings = $ovB['RingsShown']; life = $ovB['LifeShown']; joker = $ovB.JokerRect }
        $ovErrs = @(Read-PantheonOverlayErrors -Overlay $ovE)
        # Then the boss ring made faulty (its clock starts at no number), the rest sent again.
        $ovB.Gauge = @{ pct = 100; title = 'Hokra Zef'; sub = 'x'; clocks = @(@{ field = 'sub'; text = 'up for {t}'; from = 'not a number' }) }; $ovB.GaugeAt = [DateTime]::UtcNow
        $ovB.RainAt = [DateTime]::UtcNow; $ovB.SiphonsAt = [DateTime]::UtcNow; $ovB.LifeLeftAt = [DateTime]::UtcNow; $ovB.Beat = [DateTime]::UtcNow
        Start-Sleep -Milliseconds 1200
        $ovFault = @(Read-PantheonOverlayErrors -Overlay $ovE)
        $ovKept = @{ rings = $ovB['RingsShown']; life = $ovB['LifeShown'] }
        $ovB['Snapped'] = $null; $ovB.Snap = $ovDir2
        $ovUntil = [DateTime]::UtcNow.AddSeconds(4); while (-not $ovB['Snapped'] -and [DateTime]::UtcNow -lt $ovUntil) { Start-Sleep -Milliseconds 100 }
        $ovPics2 = @(& $ovPicNames $ovDir2)
        $ovAgain = @(Read-PantheonOverlayErrors -Overlay $ovE)
    } catch { $ovErrs = @("could not run: $($_.Exception.Message)") }
    finally { if ($ovE) { Stop-PantheonOverlay -Overlay $ovE } }
    Test-Check 'Overlay (2026-12-15): run off the screen with every piece fed and the helper then busy, no piece tells a fault, each stays up and each is drawn' {
        if ($ovErrs.Count) { Write-Host ("    overlay faults: " + ($ovErrs -join ' || ')) }
        $ovErrs.Count -eq 0 -and $ovShown.rings -and $ovShown.life -and $ovShown.joker -and
        @('boss', 'joker', 'life', 'panel', 'rain', 'rings', 'toasts' | Where-Object { $ovPics -notcontains $_ }).Count -eq 0 }
    Test-Check 'Overlay (2026-12-15): a piece that cannot be worked out is told once by its name and taken away, and the other pieces go on' {
        $ovFault.Count -eq 1 -and $ovFault[0] -like 'the boss ring: *not a number*' -and $ovAgain.Count -eq 0 -and $ovKept.rings -and $ovKept.life -and
        $ovPics2 -notcontains 'boss' -and @('life', 'rain', 'rings' | Where-Object { $ovPics2 -notcontains $_ }).Count -eq 0 }
    # (2026-12-15) The time left carries when it runs out, for the overlay to count down by itself.
    $lsA = @{ kind = 'mission'; objective = @{ mode = 'survival'; panel = @{ lifeSupport = @{ at = [long]1040000; x = 115; y = 145 } }; lsSteps = @(@{ value = 90; at = [long]1000000 }, @{ value = 85; at = [long]1010000 }, @{ value = 80; at = [long]1020000 }, @{ value = 75; at = [long]1030000 }, @{ value = 70; at = [long]1040000 }) } }
    $lsL = Get-PantheonLiveLifeSupportLeft -Activity $lsA -NowMs 1045000
    $bcA = @{ kind = 'mission'; state = 'playing'; job = @{ limit = 360; clockFrom = [long]1000000; key = 'k' } }
    $bcL = Get-PantheonLiveBountyClock -Activity $bcA -NowMs 1300500
    Test-Check 'Live (2026-12-15): life support''s time left and a timed bounty''s carry when they run out (for the overlay to count down itself)' {
        $lsL.seconds -eq 135 -and $lsL.until -eq 1180000 -and $bcL.seconds -eq 60 -and $bcL.until -eq 1360000 }
    $perfRoute = (Invoke-TestRequest -Path '/api/perf' -Headers $auth).Body | ConvertFrom-Json
    Test-Check 'Helper (2026-12-15): /api/perf tells how long the helper''s own steps take, and needs the token' {
        @($perfRoute.steps | Where-Object { $_.step -eq 'AlecaFrame watch' -and $_.n -ge 1 }).Count -eq 1 -and $perfRoute.since -gt 0 -and (Invoke-TestRequest -Path '/api/perf').Status -eq 401 }
    # (2026-12-15, the owner: "more resilient to freezing") The answers that are slow to make (the kept sessions, the
    # mission ledger, the account's baseline) are kept as sent while the files they are made from are the same, and made
    # again when one changes. /api/perf counts both.
    $kaAns = { param($n) $r = @(((Invoke-TestRequest -Path '/api/perf' -Headers $auth).Body | ConvertFrom-Json).answers | Where-Object { $_.answer -eq $n }); if ($r.Count) { $r[0] } else { [pscustomobject]@{ made = 0; kept = 0 } } }
    $kaSessions = { @(((Invoke-TestRequest -Path '/api/eelog' -Headers $auth).Body | ConvertFrom-Json).sessions).Count }
    $kaE0 = & $kaAns 'eelog'
    $kaS0 = & $kaSessions; [void](& $kaSessions); [void](& $kaSessions)
    $kaE1 = & $kaAns 'eelog'
    $kaDir = Join-Path $env:PANTHEON_HOME 'eelog\sessions'
    New-Item -ItemType Directory -Path $kaDir -Force | Out-Null
    $kaOld = @(Get-ChildItem -LiteralPath $kaDir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' } | Sort-Object { [long]$_.BaseName } -Descending)
    $kaNew = Join-Path $kaDir ($(if ($kaOld.Count) { [string]([long]$kaOld[0].BaseName + 1) } else { '1795000000000' }) + '.json')
    if ($kaOld.Count) { Copy-Item -LiteralPath $kaOld[0].FullName -Destination $kaNew } else { [IO.File]::WriteAllText($kaNew, '{"startedAt":1795000000000,"readAt":1795000001000,"displayName":"KeptTenno","activities":[],"trades":[],"inventoryRefreshes":[]}') }
    $kaS1 = & $kaSessions
    Remove-Item -LiteralPath $kaNew -Force
    $kaS2 = & $kaSessions
    $kaKey = $profBody.key
    $kaMissions = { @(((Invoke-TestRequest -Path "/api/missions?key=$kaKey" -Headers $auth).Body | ConvertFrom-Json).missions).Count }
    $kaM0 = & $kaMissions; [void](& $kaMissions)
    $kaMA = & $kaAns 'missions'
    $kaLedger = Join-Path (Join-Path (Join-Path $env:PANTHEON_HOME 'accounts') $kaKey) 'missions.jsonl'
    $kaHad = Test-Path -LiteralPath $kaLedger
    $kaBytes = $null; if ($kaHad) { $kaBytes = [IO.File]::ReadAllBytes($kaLedger) }
    [IO.File]::AppendAllText($kaLedger, "`n" + '{"id":"1-2","startedAt":1,"endedAt":2,"node":"SolNodeKept","name":"Kept (Test)"}' + "`n")
    $kaM1 = & $kaMissions
    if ($kaHad) { [IO.File]::WriteAllBytes($kaLedger, $kaBytes) } else { Remove-Item -LiteralPath $kaLedger -Force }
    $kaM2 = & $kaMissions
    $kaBase = { (Invoke-TestRequest -Path "/api/account/baseline?key=$key1" -Headers $auth).Body }
    $kaB1 = & $kaBase; $kaB2 = & $kaBase
    $kaBA = & $kaAns 'baseline'
    $kaMeta = Get-Item -LiteralPath (Join-Path (Join-Path (Join-Path $env:PANTHEON_HOME 'accounts') $key1) 'meta.json')
    $kaMeta.LastWriteTimeUtc = $kaMeta.LastWriteTimeUtc.AddSeconds(2)
    $kaB3 = & $kaBase
    $kaBB = & $kaAns 'baseline'
    $kaRaw = (Invoke-TestRequest -Path '/api/perf' -Headers $auth).Body
    Test-Check 'Helper (2026-12-15): the kept sessions'' answer is sent again as kept while its files are the same; a new session file, and its going, change it' {
        $kaE1.kept -gt $kaE0.kept -and $kaS0 -lt 20 -and $kaS1 -eq $kaS0 + 1 -and $kaS2 -eq $kaS0 }
    Test-Check 'Helper (2026-12-15): the missions'' answer is kept while the ledger is the same; a row added, and taken away again, change it' {
        $kaMA.kept -ge 1 -and $kaM1 -eq $kaM0 + 1 -and $kaM2 -eq $kaM0 }
    Test-Check 'Helper (2026-12-15): the baseline is kept while the account''s files are the same and made again when one is written; a bad key is still refused' {
        $kaB1 -and $kaB1 -ceq $kaB2 -and $kaBA.kept -ge 1 -and $kaB3 -ceq $kaB1 -and $kaBB.made -eq $kaBA.made + 1 -and
        (Invoke-TestRequest -Path '/api/account/baseline?key=nope' -Headers $auth).Status -eq 404 -and (Invoke-TestRequest -Path "/api/account/baseline?key=$('0' * 64)" -Headers $auth).Status -eq 404 }
    Test-Check 'Helper (2026-12-15): /api/perf gives its lists as lists, also with one entry or none, and what the helper holds in memory' {
        $kaRaw -match '"slow":\[' -and $kaRaw -match '"overlayFaults":\[' -and $kaRaw -match '"answers":\[\{' -and $kaRaw -match '"memory":\{"workingSetMb":[1-9]\d*,"managedMb":\d+,"fullCollections":\d+\}' }
    Test-Check 'Helper (2026-12-15): /api/perf tells how long the last reading of the log for the records took, how long the next one waits and whether one runs' {
        $kaRaw -match '"records":\{"tookMs":\d+,"everyMs":\d+,"reading":(true|false)\}' }
    # (2026-12-15, the owner: "more resilient to freezing") A world state source that does not answer (a listener that
    # takes the call and says nothing) is waited for once, up to the time limit, and then left alone for a while: the
    # helper does one thing at a time, and it asked again every 30 s.
    $wwL = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), 0
    $wwL.Start()
    $wwSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'world-wait'); WorldSource = "http://127.0.0.1:$($wwL.LocalEndpoint.Port)/" }
    New-Item -ItemType Directory -Path $wwSet.DataRoot -Force | Out-Null
    $wwSw = [System.Diagnostics.Stopwatch]::StartNew()
    $ww1 = Update-PantheonWorldState -Settings $wwSet -TimeoutSec 3
    $wwT1 = $wwSw.ElapsedMilliseconds; $wwSw.Restart()
    $ww2 = Update-PantheonWorldState -Settings $wwSet -TimeoutSec 3
    $wwT2 = $wwSw.ElapsedMilliseconds
    $wwL.Stop()
    $wwAsked = @(Get-Content -LiteralPath (Join-Path $wwSet.DataRoot 'logs\requests.jsonl')).Count
    $wwSet.WorldSource = Join-Path $wwSet.DataRoot 'not-there.json'
    $ww3 = Update-PantheonWorldState -Settings $wwSet -TimeoutSec 3
    $wwAsked3 = @(Get-Content -LiteralPath (Join-Path $wwSet.DataRoot 'logs\requests.jsonl')).Count
    Test-Check 'Helper (2026-12-15): a world state source that does not answer is waited for once and then left alone for a while (another source is still tried); the wait is 20 times the failed try, none under 3 s, at most 10 min' {
        -not $ww1.ok -and $wwT1 -ge 2500 -and -not $ww2.ok -and $wwT2 -lt 1500 -and $ww2.problem -and $ww2.problem -eq $ww1.problem -and $wwAsked -eq 1 -and -not $ww3.ok -and $wwAsked3 -eq 2 -and
        (Get-PantheonWorldStateWait -TookMs 2999) -eq 0 -and (Get-PantheonWorldStateWait -TookMs 3000) -eq 60000 -and (Get-PantheonWorldStateWait -TookMs 15000) -eq 300000 -and (Get-PantheonWorldStateWait -TookMs 100000) -eq 600000 }
    $rdLive = { param($kind, $outcome) @{ activity = @{ kind = $kind; state = 'playing'; outcome = $outcome } } }
    Test-Check 'Helper (2026-12-15): EE.log is read again for the session records every 30 s, during a mission only every 10 minutes (at once when it has an outcome); the checks'' own interval wins' {
        (Get-PantheonEeLogReadEvery -Live (& $rdLive 'hub' $null) -Override '') -eq 30000 -and (Get-PantheonEeLogReadEvery -Live (& $rdLive 'mission' $null) -Override '') -eq 600000 -and
        (Get-PantheonEeLogReadEvery -Live (& $rdLive 'mission' 'succeeded') -Override '') -eq 30000 -and (Get-PantheonEeLogReadEvery -Live $null -Override '') -eq 30000 -and
        (Get-PantheonEeLogReadEvery -Live @{ activity = $null } -Override '') -eq 30000 -and (Get-PantheonEeLogReadEvery -Live (& $rdLive 'mission' $null) -Override '0') -eq 0 }
    # (2026-12-15, the owner: "could we be doing this smarter, or more efficiently") Outside a mission one reading
    # followed the other when reading took longer than the 30 s wait: a whole processor core for as long as the game ran.
    Test-Check 'Helper (2026-12-15): outside a mission the log is read again for the records after 19 times as long as the last reading took (a twentieth of the time at most), no sooner than 30 s, no later than 10 minutes' {
        (Get-PantheonEeLogReadEvery -Live (& $rdLive 'hub' $null) -LastTookMs 55000 -Override '') -eq 600000 -and (Get-PantheonEeLogReadEvery -Live (& $rdLive 'hub' $null) -LastTookMs 3000 -Override '') -eq 57000 -and
        (Get-PantheonEeLogReadEvery -Live (& $rdLive 'hub' $null) -LastTookMs 1000 -Override '') -eq 30000 -and (Get-PantheonEeLogReadEvery -Live (& $rdLive 'mission' 'succeeded') -LastTookMs 10000 -Override '') -eq 190000 -and
        (Get-PantheonEeLogReadEvery -Live (& $rdLive 'mission' $null) -LastTookMs 1000 -Override '') -eq 600000 -and (Get-PantheonEeLogReadEvery -Live (& $rdLive 'hub' $null) -LastTookMs 55000 -Override '0') -eq 0 }
    Test-Check 'Helper (2026-12-15): the wait for the next reading counts from the last one''s end, not its start; a reading that is owed, and the first one, do not wait' {
        (Test-PantheonEeLogReadNow -NowMs 100000 -ReadAt 0 -EndedAt 0 -EveryMs 600000) -and -not (Test-PantheonEeLogReadNow -NowMs 100000 -ReadAt 40000 -EndedAt 95000 -EveryMs 30000) -and
        (Test-PantheonEeLogReadNow -NowMs 125000 -ReadAt 40000 -EndedAt 95000 -EveryMs 30000) -and -not (Test-PantheonEeLogReadNow -NowMs 100000 -ReadAt 90000 -EndedAt 0 -EveryMs 30000) -and
        (Test-PantheonEeLogReadNow -NowMs 100000 -ReadAt 40000 -EndedAt 95000 -EveryMs 600000 -Due $true) }
    Test-Check 'Helper (2026-12-15): the records are wanted at once when a mission has its outcome, and again at the first place after it; not while one is played, nor with no mission yet' {
        $null -eq (Get-PantheonEeLogReadMoment -Activity @{ kind = 'mission'; startedAt = 5000; outcome = $null }) -and
        (Get-PantheonEeLogReadMoment -Activity @{ kind = 'mission'; startedAt = 5000; outcome = 'succeeded' } -LastMission 5000) -eq 'outcome|5000' -and
        (Get-PantheonEeLogReadMoment -Activity @{ kind = 'hub'; startedAt = 9000; outcome = $null } -LastMission 5000) -eq 'after|5000' -and
        (Get-PantheonEeLogReadMoment -Activity $null -LastMission 5000) -eq 'after|5000' -and $null -eq (Get-PantheonEeLogReadMoment -Activity @{ kind = 'hub'; startedAt = 9000; outcome = $null }) -and
        (Get-PantheonEeLogReadMoment -Activity @{ kind = 'mission'; startedAt = 7000; outcome = 'failed' } -LastMission 5000) -eq 'outcome|7000' }
    # (2026-12-15) The watch walked through an evening: a start in the middle of one, a mission, its end, the ship.
    $rpW = [pscustomobject]@{ checkedAt = 0; readStamp = $null; readAt = 0; handled = $true; found = $false; lastResult = $null; endedAt = [long]0; tookMs = [long]0; lastMission = [long]0; momentDone = $null; momentSeen = $false; owed = $false }
    $rpLive = @{ offset = 10; fileLength = 500; activity = @{ kind = 'mission'; startedAt = 5000; outcome = 'succeeded' } }
    $rp1 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's1' -NowMs 100000 -Override ''   # the first reading, the log not read up to now
    Set-PantheonEeLogReadStarted -Watch $rpW -Stamp 's1' -NowMs 100000 -Moment $rp1.moment; $rpW.endedAt = 150000; $rpW.tookMs = 50000
    $rpLive.offset = 900; $rpLive.fileLength = 900; $rpLive.activity = @{ kind = 'hub'; startedAt = 9000; outcome = $null }
    $rp2 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's2' -NowMs 160000 -Override ''   # read up to now, on the ship: where the helper finds the game is not news
    $rp2Done = $rpW.momentDone
    $rpLive.activity = @{ kind = 'mission'; startedAt = 200000; outcome = $null }
    $rp3 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's3' -NowMs 260000 -Override ''   # a mission is played
    $rpLive.activity.outcome = 'succeeded'
    $rp4 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's4' -NowMs 300000 -Override ''   # it has its outcome
    Set-PantheonEeLogReadStarted -Watch $rpW -Stamp 's4' -NowMs 300000 -Moment $rp4.moment; $rpW.endedAt = 350000
    $rp5 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's5' -NowMs 352000 -Override ''   # the same moment, the log longer
    $rpLive.activity = @{ kind = 'hub'; startedAt = 360000; outcome = $null }
    $rp6 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's6' -NowMs 362000 -Override ''   # back on the ship
    Set-PantheonEeLogReadStarted -Watch $rpW -Stamp 's6' -NowMs 362000 -Moment $rp6.moment; $rpW.endedAt = 412000
    $rp7 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's7' -NowMs 700000 -Override ''   # on the ship, the log longer, the wait (10 minutes after a reading of 50 s) not over
    $rp8 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's7' -NowMs 1012000 -Override ''  # the wait over
    Set-PantheonEeLogReadStarted -Watch $rpW -Stamp 's7' -NowMs 1012000 -Moment $rp8.moment
    $rp9 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's7' -NowMs 2000000 -Override ''  # the log as it was when the last reading began
    $rpW.owed = $true
    $rp10 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's9' -NowMs 2002000 -Override '' # asked for by hand while one ran
    Set-PantheonEeLogReadStarted -Watch $rpW -Stamp 's9' -NowMs 2002000 -Moment $rp10.moment; $rpW.endedAt = 2003000; $rpW.tookMs = 1000
    $rp11 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's10' -NowMs 2028000 -Override '' # a quick reading (1 s): the next after 30 s
    $rp12 = Get-PantheonEeLogReadPlan -Watch $rpW -Live $rpLive -Stamp 's10' -NowMs 2034000 -Override ''
    Test-Check 'Helper (2026-12-15): the watch through an evening: the first reading at once; where the helper finds the game is not news; none while a mission is played; at once at its outcome and once more back on the ship, each a single time; then only when the wait is over' {
        $rp1.start -and $null -eq $rp1.moment -and -not $rp2.start -and $rp2.moment -eq 'after|5000' -and $rp2Done -eq 'after|5000' -and -not $rp3.start -and
        $rp4.start -and $rp4.moment -eq 'outcome|200000' -and -not $rp5.start -and $rp6.start -and $rp6.moment -eq 'after|200000' -and -not $rp7.start -and $rp8.start }
    Test-Check 'Helper (2026-12-15): the watch: nothing is read while the log is as it was when the last reading began; a reading asked for by hand while one ran is made when it ends, whatever the wait; after a quick reading the next comes 30 s on' {
        -not $rp9.start -and $rp10.start -and -not $rpW.owed -and -not $rp11.start -and $rp12.start }
    $hubOf = { param($loc) $h = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $h -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', "10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location $loc"); [string]$h.activity.name }
    Test-Check 'Live (2026-12-15): the open worlds'' towns are told by their names (Necralisk, Cetus, Fortuna)' {
        (& $hubOf 'DeimosHub') -eq 'Necralisk' -and (& $hubOf 'CetusHub4') -eq 'Cetus' -and (& $hubOf 'SolarisUnitedHub1') -eq 'Fortuna' -and (& $hubOf 'FornaxCasinoHub') -eq 'Lastbloom Lounge' }
    $aig = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $aig -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TauNode991',
        '300.000 Game [Info]: ZanukaPetAvatar12 was downed by 193 / 192 damage from a level 156 Rogue Voidrig using a NechroTechAILongGun')
    $aigT = @($aig.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-15): an enemy''s gun with "AI" inside its name is told without it (Nechro Tech Long Gun)' {
        @($aigT | Where-Object { $_ -like '*Nechro Tech Long Gun*' }).Count -eq 1 -and @($aigT | Where-Object { $_ -clike '*AI*' }).Count -eq 0 }
    Test-Check 'Live (2026-12-15): Convoy: an elite squad named, a delivery counted, mines counted (not a down), endless (a Fissure bonus); a reward screen with no rewards told once after 30 s' {
        @($cv.events | Where-Object { $_.text -eq 'Elite squad 1 spawned: Dax Mounted Knockback Commander, Dax Mounted Bomber' }).Count -eq 1 -and
            @($cv.events | Where-Object { $_.text -eq 'Convoy 1 delivered' }).Count -eq 1 -and $cv.activity['mines'].disarmed -eq 1 -and $cv.activity['mines'].shot -eq 1 -and
            (Get-PantheonLiveLineRule -Line '51.000 Script [Info]: EggMine.lua: userdata: 0x1: Destroyed via damage') -eq 'convoyMine' -and
            @($cvOk.events | Where-Object { $_.text -like 'Fissure bonus*' }).Count -eq 1 -and $cvEarly -eq 0 -and
            @($cv.events | Where-Object { $_.text -like 'The relic reward screen opened but its rewards never came*' }).Count -eq 1 -and
            @($cvOk.events | Where-Object { $_.text -like 'The relic reward screen*' }).Count -eq 0
    }
    $nwr = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $nwr -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '50.000 Script [Info]: EpisodeChallenges.lua: OnSyndicateLevelUp(true, {"AffiliationTag":"RadioLegionIntermission16Syndicate","Level":46,"LevelIncrease":2,"InventoryChanges":{"MiscItems":[{"ItemType":"/Lotus/Types/Items/MiscItems/NoraIntermissionSixteenCreds","ItemCount":30}]},"NewEpisodeReward":true})')
    Test-Check 'Live (2026-12-14): a Nightwave rank-up is told with the ranks gained and what it gave' {
        @($nwr.events | Where-Object { $_.text -eq "Nightwave rank 46 reached (+2): 30 Nora's Creds" -and $_.notify }).Count -eq 1 }
    Test-Check 'Live (2026-12-14): Hokra Sten has his warning (the artillery barrage from his head ring), from the owner' {
        (Get-Module Pantheon.Live).Invoke({ $script:LiveBossWarnings['Hokra Sten'] }) -like '*artillery barrage*' }
    Test-Check 'Live (2026-12-14): a companion named by its kind (Panzer Vulpaphyla) is kept with who downed it; a turned enemy is not' {
        @($cpk.activity.downs | Where-Object { $_.who -eq 'Panzer Vulpaphyla' -and $_.what -eq 'companion' -and $_.by -eq 'Hokra Sten' }).Count -eq 1 -and
        @($cpk.activity.downs | Where-Object { $_.who -eq 'Drowner Soldato' }).Count -eq 0 }
    # (2026-12-14, the owner's pickup) A hub's numbered quest item is told; the bare hub flag is not.
    $qi = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $qi -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode123',
        '20.000 Sys [Info]: Dialogue: Boolean Manifold', '30.000 Sys [Info]: Dialogue: Boolean Manifold8', '30.149 Script [Info]: TauMafiaTitleCard.lua: DBG: HudVis 1',
        '40.000 Sys [Info]: Dialogue: Boolean Manifold8')
    $qh = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $qh -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Elder Rustgarden', '20.000 Sys [Info]: Dialogue: Boolean Rustgarden6')
    [void](Merge-PantheonLiveClues -Live $qh -Found @{ Rustgarden = @(1, 2, 3, 4, 5, 7, 8) })
    Add-PantheonLiveLines -Live $qh -Lines @('30.000 Sys [Info]: Dialogue: Boolean Rustgarden9')
    $qhC = @(Get-PantheonLiveView -Live $qh).clues | Where-Object { $_.key -eq 'Rustgarden' }
    $qiEv = @($qi.events | ForEach-Object { $_.text })
    Test-Check 'Live (2026-12-14): a Fornax clue is told with its mystery and how many are found (a second pickup of one is not counted twice), in a mission or a hub; the bare hub flag is not' {
        ($qiEv -contains "Clue found: The Haulers' Debt (Manifold 90-BF), 1 of 10") -and @($qiEv | Where-Object { $_ -like 'Clue found*' }).Count -eq 2 -and
        (@($qh.events | ForEach-Object { $_.text }) -contains 'Clue found: The First Block (Elder Rustgarden), 1 of 9') -and
        (@($qh.events | ForEach-Object { $_.text }) -contains 'Clue found: The First Block (Elder Rustgarden), 9 of 9: all found') -and
        $qhC.found -eq 9 -and $qhC.size -eq 9 -and $qhC.name -eq 'The First Block' -and $qh.cluesDirty }
    # (2026-12-13, the owner's Steel Path bounty) Its name never says THE STEEL PATH; its MissionInfo's level aura does.
    $spb = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $spb -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: /Lotus/Language/TauMafiaBounties/Challenge_TauKillWithSlotMachineWeaponChallenge_Name',
        '20.000 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo: ', 'info={', '    missionType=MT_INTEL', '    difficulty=1', '    levelAuras={',
        '        /Lotus/Upgrades/Mods/DirectorMods/HardModeLevelAura,', '        /Lotus/Upgrades/Mods/DirectorMods/HardModeEnemyLevelAura', '    }', '}',
        '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode123')
    $npb = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $npb -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: /Lotus/Language/TauMafiaBounties/Challenge_TauKillWithSlotMachineWeaponChallenge_Name',
        '20.000 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo: ', 'info={', '    missionType=MT_INTEL', '    difficulty=0', '}',
        '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_INTEL with location TauNode123')
    Test-Check 'Live (2026-12-13): a Steel Path bounty is Steel Path by its level aura; one without it is not' { $spb.activity.steelPath -and -not $npb.activity.steelPath }
    # (2026-12-13, the owner's Fornax Racket) A timed bounty: "Fast Complete (very hard)" is 6 minutes from the mission's
    # start; warned at 1 minute and 30 seconds left (once each, not long after the moment); its failure line stops it.
    $bt = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $bt -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST', '21.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location TestNode', '52.000 Script [Info]: TauChallengeMgr.lua: Beginning challenge mission: /Lotus/Types/Challenges/Tau/TauFastCompleteVeryHardChallenge')
    $bt.offset = 0; $bt.fileLength = 0; $bt.caughtUpAt = 1
    $bt0 = [long]$bt.activity.startedAt
    $btLeft = Get-PantheonLiveBountyClock -Activity $bt.activity -NowMs ($bt0 + 300000)
    $btN0 = @($bt.events).Count
    Update-PantheonLiveForecast -Live $bt -NowMs ($bt0 + 298000)
    $btN1 = @($bt.events).Count
    Update-PantheonLiveForecast -Live $bt -NowMs ($bt0 + 301000)
    Update-PantheonLiveForecast -Live $bt -NowMs ($bt0 + 302000)
    Update-PantheonLiveForecast -Live $bt -NowMs ($bt0 + 331000)
    $btEv = @($bt.events | ForEach-Object { $_.text })
    Add-PantheonLiveLines -Live $bt -Lines @('380.000 Script [Info]: TauChallengeMgr.lua: Tau Challenges: Sub Mission failed!')
    Test-Check 'Live (2026-12-13): a timed bounty counts down 6 minutes from the mission start, warns at 1 min and 30 s, and stops when it fails' {
        $btLeft.seconds -eq 60 -and $btN1 -eq $btN0 -and ($btEv -contains 'Bounty challenge: Fast Complete (very hard) (6 min to finish)') -and
        @($btEv | Where-Object { $_ -eq 'Bounty: 1 minute left to finish' }).Count -eq 1 -and ($btEv -contains 'Bounty: 30 seconds left to finish') -and
        (@($bt.events | ForEach-Object { $_.text }) -contains 'Bounty challenge failed: Fast Complete (very hard)') -and $null -eq (Get-PantheonLiveBountyClock -Activity $bt.activity -NowMs ($bt0 + 340000)) }
    $bp = & $mode 'MT_SURVIVAL' @(
        "21.500 Sys [Info]: Logged in SomeTenno"
        '22.000 Sys [Info]: TennoAvatar3080 with ID 3080 [0x1E58FE55820] has new player: SomeTenno'
        '22.100 Sys [Info]: TennoAvatar3090 with ID 3090 [0x1E58FE55830] has new player: OtherTenno'
        '30.000 Script [Info]: SurvivalMission.lua: Survival: Alarm panel hacked'
        '40.000 Script [Info]: SurvivalMission.lua: Survival: Spawned SecurityCredentialsPickup at pos: Vector(1, 2, 3) Created by Capsule ID3'
        '50.000 Script [Info]: SurvivalPickups.lua: Security Bypass picked up by TennoAvatar3080'
        '50.001 Phys [Warning]:     SurvivalSecurityCredentialsAction'
        '90.000 Script [Info]: SurvivalPickups.lua: Security Bypass picked up by TennoAvatar3090'
        '95.000 Game [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/GenericMissions/SurvivalSecurityBypass/DSurvivalSecurityBypassUsed0270Lotus to SomeTenno'
        '95.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/GenericMissions/SurvivalSecurityBypass/DSurvivalSecurityBypassUsed0270Lotus'
        '95.010 Phys [Warning]:     SurvivalSecurityCredentialsAction'
        '120.000 Game [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/GenericMissions/SurvivalSecurityBypass/DSurvivalSecurityBypassUsed0270Lotus to OtherTenno')
    Test-Check 'Live (2026-12-12): Security Bypasses dropped, picked up and used, by whom; the alarm panel hacked' {
        $bp.a.bypassKeys -eq 1 -and $bp.a.bypassUsed -eq 2 -and $bp.a.bypassMine -eq 1 -and ($bp.ev -contains 'You picked up a Security Bypass') -and
        ($bp.ev -contains 'OtherTenno picked up a Security Bypass') -and ($bp.ev -contains 'Alarm panel hacked') -and $bp.a.bypassSpent -eq 2 -and ($bp.ev -contains 'You used a Security Bypass: the reward clock runs at double speed for about a minute') -and
        ($bp.ev -contains 'OtherTenno used a Security Bypass: the reward clock runs at double speed for about 2 minutes') -and $bp.a.fastUntil -gt 0 }
    Test-Check 'Live (2026-12-12): an Acolyte takes its own name and level from the first hit it lands (the spawn line gives the mission''s level)' {
        $b = @($ac.a.bosses)[0]; @($ac.a.bosses).Count -eq 1 -and $b.name -eq 'Misery' -and $b.level -eq 147 }
    Test-Check 'Live (2026-12-12): a Defense''s own names, Eximus and levels by type; a converted Lich is no enemy; Kuva siphons started, finished and destroyed (an alert)' {
        $a = $wd.a; $c = @{}; foreach ($x in @($a.enemies)) { $c[$x.kind] = $x.count }; $gi = $a.enemyInfo['EliteRifleLancer']
        $c['EliteRifleLancer'] -eq 2 -and $c['AllyNemesis'] -eq 1 -and -not $c.ContainsKey('KuvaLichFemaleA') -and $gi.name -eq 'Elite Lancer' -and $gi.eximus -eq 1 -and $gi.levelMin -eq 131 -and $gi.levelMax -eq 133 -and
        -not $a.enemyInfo.Contains('CatbrowPet') -and $a.siphons.started -eq 2 -and $a.siphons.done -eq 1 -and $a.siphons.lost -eq 1 -and
        ($wd.ev -contains 'Kuva siphon started (2 running)') -and ($wd.notify -contains 'Kuva siphon destroyed (1 done, 1 lost)') }
    $ds = & $mode 'MT_ARTIFACT' @(
        '30.000 Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND'
        '40.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 1'
        '50.000 Script [Info]: SentientArtifactMission.lua: Disruption: Boss Killed for artifact 1'
        '50.001 Script [Info]: SentientArtifactMission.lua: Disruption: Completed defense for artifact 1'
        '60.000 Script [Info]: SentientArtifactMission.lua: Disruption: Starting defense for artifact 2'
        '70.000 Script [Info]: SentientArtifactMission.lua: Disruption: Demolyst reached conduit 3!'
        '70.006 Script [Info]: SentientArtifactMission.lua: Disruption: Failed defense for artifact 2'
        '80.000 Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND_DONE'
        '80.000 Script [Info]: SentientArtifactMission.lua: Disruption: Total score is 747')
    Test-Check 'Live modes (s59): Disruption: rounds, conduits done and lost, Demolysts, the score; a Demolyst reaching a conduit and a lost conduit are alerts' {
        $ds.a.objective.mode -eq 'disruption' -and $ds.d.round -eq 1 -and $ds.d.roundDone -eq 1 -and $ds.d.lost -eq 1 -and $ds.d.demolysts -eq 1 -and $ds.d.score -eq 747 -and
        ($ds.notify -contains 'A Demolyst reached conduit 3') -and ($ds.notify -contains 'Conduit lost') -and ($ds.ev -contains 'Round 1 done: 1 of 4 conduits') }
    $rk = & $mode 'MT_RACKET' @(
        '30.000 Script [Info]: TauRacketMission.lua: Racket Debug - Deposit Cap Updated: 2000 - Player Cap Updated: 4000'
        '30.100 Script [Info]: TauRacketMission.lua: ModeState = 2 (ModeState)'
        '40.000 Script [Info]: TauRacketMission.lua: ModeState = 3 (ModeState)'
        '50.000 Script [Info]: TauRacketDepositAvatar.lua: Racket Debug - Deposit Ended. Amount Deposited: 2000 | Time Taken: 1.5'
        '60.000 Script [Info]: TauRacketDepositAvatar.lua: Racket Debug - Deposit Ended. Amount Deposited: 1500.4 | Time Taken: 1.2'
        '60.010 Script [Info]: TauRacketMission.lua: ModeState = 4 (ModeState)'
        '60.010 Script [Info]: TauRacketMission.lua: Racket Debug - Deposit Ended. Amount Deposited: 0 | Time Taken: 0'
        '70.000 Script [Info]: TauRacketMission.lua: ModeState = 5 (ModeState)'
        '70.010 Script [Info]: TauRacketMission.lua: ModeState = 2 (ModeState)'
        '80.000 Script [Info]: TauRacketMission.lua: ModeState = 3 (ModeState)'
        '90.000 Script [Info]: TauRacketDepositAvatar.lua: Racket Debug - Deposit Ended. Amount Deposited: 2000 | Time Taken: 1.5'
        '95.000 Script [Info]: TauRacketMission.lua: ModeState = 4 (ModeState)'
        '95.010 Script [Info]: TauRacketMission.lua: ModeState = 5 (ModeState)'
        '95.020 Script [Info]: TauRacketMission.lua: ModeState = 7 (ModeState)')
    Test-Check 'Live modes (s59): Racket (Fornax): districts opened and cleared, chips per delivery and district (no empty ones), the extraction an alert' {
        $rk.a.objective.mode -eq 'racket' -and $rk.d.district -eq 2 -and $rk.d.cleared -eq 2 -and $rk.d.chips -eq 5500 -and $rk.d.districtChips -eq 2000 -and $rk.d.deposits -eq 3 -and
        $rk.d.loadCap -eq 2000 -and $rk.d.carryCap -eq 4000 -and ($rk.ev -contains 'District 1 cleared (3,500 chips)') -and ($rk.ev -contains 'Chips delivered: 1,500 (3,500 this district)') -and
        ($rk.notify -contains 'Racket done: extract') -and @($rk.ev | Where-Object { $_ -like 'District 2: *' }).Count -eq 1 }
    $mh = & $mode 'MT_MAYHEM' @(
        '30.000 Script [Info]: MayhemMission.lua: ModeState = MISSION_START (TauMission)'
        '31.000 Script [Info]: MayhemMission.lua: Awarding 300 value'
        '32.000 Script [Info]: MayhemMission.lua: Awarding 1200 value'
        '40.000 Script [Info]: MayhemMission.lua: Reached danger level 1'
        '40.010 Script [Info]: MayhemMission.lua: ModeState = KILL_HIT_SQUAD (TauMission)'
        '40.010 Script [Info]: MayhemMission.lua: Spawning hit squad: num=2, level=Range[200, 205]'
        '60.000 Script [Info]: MayhemMission.lua: ModeState = MISSION_START (TauMission)'
        '70.000 Script [Info]: MayhemMission.lua: Reached danger level 2'
        '70.010 Script [Info]: MayhemMission.lua: ModeState = KILL_HIT_SQUAD (TauMission)'
        '70.010 Script [Info]: MayhemMission.lua: Spawning hit squad: num=3, level=Range[205, 210]'
        '80.000 Script [Info]: MayhemMission.lua: ModeState = EXTRACT (TauMission)')
    Test-Check 'Live modes (s59): Mayhem (Fornax): destruction points, each danger level an alert with its hit squad (size, levels), squads killed, the extraction' {
        $mh.a.objective.mode -eq 'mayhem' -and $mh.d.score -eq 1500 -and $mh.d.level -eq 2 -and $mh.d.squads -eq 2 -and $mh.d.squadsKilled -eq 1 -and $mh.d.squadSize -eq 3 -and
        $mh.d.squadLevel -eq '205-210' -and $mh.d.state -eq 'EXTRACT' -and ($mh.notify -contains 'Danger level 2: a hit squad is coming') -and ($mh.ev -contains 'Hit squad killed: keep wrecking') -and
        ($mh.notify -contains 'Mayhem done: extract') }
    $vc = & $mode 'MT_VOID_CASCADE' @(
        '25.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): State Change: ENDLESS'
        '30.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars corrupted increased to: 2'
        '40.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars used increased to: 4'
        '41.000 Script [Info]: EndOfMatch.lua: Mission Succeeded'
        '42.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Difficulty increasing to: 2'
        '52.000 Sys [Info]: Created /Lotus/Interface/HUD.swf')
    Test-Check 'Live modes (s59): Void Cascade on Fornax (MT_VOID_CASCADE) is Void Cascade from the start, with the pillars the Thrax corrupted' {
        $vc.a.objective.mode -eq 'voidcascade' -and $vc.d.corrupted -eq 2 }
    $mn = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $mn -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '10.000 Sys [Info]: Created /Lotus/Interface/StoreLite.swf'
        '20.000 Sys [Info]: Executing command: /EE/Editor/ToolMenus/Commands/CmdShowPauseMenu'
        '20.003 Input [Info]: ActivateActionSet: Menu')
    $mn1 = Get-PantheonLiveView -Live $mn
    Add-PantheonLiveLines -Live $mn -Lines @('25.000 Sys [Info]: Created /Lotus/Interface/DiegeticFoundry.swf'
        '29.000 Input [Info]: ActivateActionSet: Warframe')
    $mn2 = Get-PantheonLiveView -Live $mn
    Test-Check 'Menus (2026-12-11, checked in the game): the Esc menu is open until the controls are the player''s again; the Foundry is a screen that changes the inventory, the ship''s StoreLite console is not' {
        $mn1.escMenu -and $mn1.inputSet -eq 'Menu' -and $null -eq $mn1.inventoryScreen -and
        -not $mn2.escMenu -and $mn2.inventoryScreen.name -eq 'Foundry' -and $mn2.inventoryScreen.at -eq ($mn.logStartMs + 25000) }
    Test-Check 'Live modes (2026-12-11): Void Cascade in the game''s words: its survival clock, exolizers retired, the rounds, and a reward round is not the end' {
        $vc.a.objective.clockAt -gt 0 -and $vc.a.objective.tier -eq 1 -and ($vc.ev -contains 'Exolizers retired: 4') -and ($vc.ev -contains 'Round 1 done (rewards given): round 2 begins') -and
        ($vc.ev -contains 'Rewards given: the mission goes on') -and -not ($vc.ev -contains 'Mission succeeded') }
    $vf = & $mode 'MT_CORRUPTION' @(
        '30.000 Script [Info]: ZarimanCorruptionMission.lua: |     Report Event: New round'
        '30.000 Script [Info]: ZarimanCorruptionMission.lua: |     Corruption Meter: 0% of 200'
        '30.001 Script [Info]: ZarimanCorruptionMission.lua: New void fracture spawned with id 1'
        '40.000 Script [Info]: ZarimanCorruptionMission.lua: Void fracture closed, new closed count is 1'
        '41.000 Script [Info]: ZarimanCorruptionMission.lua: |     Corruption Meter: 46.5% of 184'
        '50.000 Script [Info]: ZarimanCorruptionMission.lua: Debuff level increased to level 1, added debuff /Lotus/Language/Zariman/CorruptionMissionDebuffChaos'
        '51.000 Script [Info]: ZarimanCorruptionMission.lua: Debuff level increased to level 2, added debuff /Lotus/Language/Zariman/CorruptionMissionDebuffRiotMoas'
        '52.000 Script [Info]: ZarimanCorruptionMission.lua: Debuff level decreased to level 1, removed debuff /Lotus/Language/Zariman/CorruptionMissionDebuffRiotMoas'
        '60.000 Script [Info]: ZarimanCorruptionMission.lua: New State: End of round'
        '60.100 Script [Info]: ZarimanCorruptionMission.lua: Spawned wraith squad member 1')
    Test-Check 'Live modes (s59): Void Flood: fractures closed, the corruption meter, conditions by their screen names (added and removed), the Thrax' {
        $vf.a.objective.mode -eq 'voidflood' -and $vf.d.closed -eq 1 -and $vf.d.meter -eq 46.5 -and $vf.d.meterMax -eq 184 -and (@($vf.d.conditions) -join ',') -eq 'Chaotic Vitoplast' -and
        ($vf.notify -contains 'Condition added: Riot Moas') -and ($vf.ev -contains 'Condition removed: Riot Moas') -and $vf.d.thrax -eq 1 -and ($vf.notify -contains 'Thrax spawned') }
    # The Zariman's opt-in Void Angel in a Void Flood (the owner's, 2026-12-12): a boss; its Ethereal Angel does not make
    # the mission a Void Armageddon.
    $za = & $mode 'MT_CORRUPTION' @(
        '30.000 Script [Info]: ZarimanCorruptionMission.lua: Starting mission',
        '40.000 Script [Info]: ZarimanHandleVoidAngelSpawns.lua: ANGL Enabling Angel Avatar',
        '45.000 Script [Info]: VoidAngel.lua: Ethereal Angel destroyed, removing Angel buff',
        '60.000 Script [Info]: ZarimanHandleVoidAngelSpawns.lua: ANGL Opt-In Void Angel Killed!')
    Test-Check 'Live modes (2026-12-12): a Zariman opt-in Void Angel is a boss, spawned and killed; its Ethereal Angel keeps the mode' {
        @($za.a.bosses).Count -eq 1 -and $za.a.bosses[0].name -eq 'Void Angel' -and $za.a.bosses[0].killedAt -gt 0 -and $za.a.objective.mode -ne 'armageddon' -and ($za.ev -contains 'Void Angel killed') }
    $va = & $mode 'MT_ARMAGEDDON' @(
        '30.000 Script [Info]: DynamicAssassinateEndless.lua: Active branch is Alpha, target is Barracks2240'
        '40.000 Script [Info]: DynamicAssassinateEndless.lua: Clearing target Barracks2240 in  branch Alpha'
        '45.000 Script [Info]: DynamicAssassinateEndless.lua: Active branch is Beta, target is Barracks2241'
        '50.000 Script [Info]: DynamicAssassinateEndless.lua: Angel branch: Beta'
        '50.300 Script [Info]: DynamicAssassinateEndless.lua: All angels were spawned'
        '70.000 Script [Info]: VoidAngel.lua: Ethereal Angel destroyed, removing Angel buff'
        '90.000 Script [Info]: DynamicAssassinateEndless.lua: Killed all the angels'
        '90.000 Script [Info]: DynamicAssassinateEndless.lua: Gave reward tier 1 after Round 1')
    Test-Check 'Live modes (s59): Void Armageddon: the exodamper under attack and held, the Void Angel as a boss (spawn, kill), the round''s reward (not taken by Survival''s reward line)' {
        $va.a.objective.mode -eq 'armageddon' -and $va.d.attacked -eq 'B' -and $va.d.defended -eq 1 -and $va.d.round -eq 1 -and ($va.notify -contains 'Exodamper A is under attack') -and
        @($va.a.bosses).Count -eq 1 -and $va.a.bosses[0].name -eq 'Void Angel' -and ($va.a.bosses[0].killedAt - $va.a.bosses[0].spawnedAt) -eq 39700 -and ($va.ev -contains 'Round 1 done: reward 1') }
    $mi = & $mode 'MT_DEFENSE' @(
        '30.000 Script [Info]: LoopDefend.lua: SetupDefenseTargetsInformation - Done, there are 2 targets'
        '40.000 Script [Info]: LoopDefend.lua: Loop Defense wave: 1'
        '40.001 Script [Info]: LoopDefend.lua: Loop Defense wave: 1'
        '60.000 Script [Info]: LoopDefend.lua: move to next finished'
        '60.001 Script [Info]: LoopDefend.lua: Loop Defense wave: 2'
        '90.000 Script [Info]: LoopDefend.lua: Mission continue. Waiting for stalkers...')
    $ic = & $mode 'MT_TERRITORY' @(
        '30.000 Script [Info]: TerritoryMission.lua: Charlie has is now under Enemy control'
        '31.000 Script [Info]: TerritoryMission.lua: Alpha has is now under Enemy control'
        '40.000 Script [Info]: TerritoryMission.lua: Charlie has is now under Enemy control'
        '90.000 Script [Info]: TerritoryMission.lua: Players won - rewarding items')
    Test-Check 'Live modes (s59): Mirror Defense: waves once each, the targets moving, rewards; Interception: the points the enemy took, rounds won' {
        $mi.a.objective.mode -eq 'mirrordefense' -and $mi.d.wave -eq 2 -and $mi.d.targets -eq 2 -and $mi.d.moves -eq 1 -and $mi.d.rewards -eq 1 -and @($mi.ev | Where-Object { $_ -like 'Wave *' }).Count -eq 2 -and
        $ic.a.objective.mode -eq 'interception' -and (@($ic.d.points) -join ',') -eq 'Charlie,Alpha' -and $ic.d.enemyTook -eq 3 -and $ic.d.rounds -eq 1 }
    $al = & $mode 'MT_ALCHEMY' @(
        '30.000 Script [Info]: EntratiLabAlchemy.lua: ModeState = 3 (EntratiLabsAlchemy)'
        '31.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/EntratiAlchemy/DRadiation0100Fib'
        '40.000 Script [Info]: EntratiLabAlchemy.lua: ModeState = 4 (EntratiLabsAlchemy)'
        '41.000 Script [Info]: LotusGameRules.lua: spawned persistent enemy!'
        '45.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/EntratiAlchemy/DVentHigh0290Fib'
        '50.000 Script [Info]: LotusGameRules.lua: persistent enemy wins! leaving.'
        '60.000 Script [Info]: EntratiLabAlchemy.lua: Alchemy: Host signalling reward 1'
        '60.001 Script [Info]: EntratiLabAlchemy.lua: Gave reward tier 1'
        '60.002 Script [Info]: EntratiLabAlchemy.lua: ModeState = 3 (EntratiLabsAlchemy)')
    Test-Check 'Live modes (s59): Alchemy: the element wanted, mixing, pressure too high is an alert, a crucible counts at its reward; an Acolyte that wins and leaves got away' {
        $al.a.objective.mode -eq 'alchemy' -and $al.d.element -eq 'Radiation' -and $al.d.crucibles -eq 1 -and $al.d.phase -eq 'collect' -and ($al.notify -contains 'Pressure too high: vent it') -and
        ($al.ev -contains 'Mixing: keep the pressure right') -and $al.a.bosses[0].escaped -and ($al.ev -contains 'Acolyte got away') -and @($al.a.objective.tier).Count -le 1 -and -not $al.a.objective.tier }
    $nc = & $mode 'MT_VAULTS' @(
        '30.000 Script [Info]: EntratiVoidVaults.lua: Power Required is 200'
        '30.100 Script [Info]: EntratiVoidVaults.lua: ModeState = 1 (ModeState)'
        '40.000 Script [Info]: EntratiBurdenAuras.lua: Activating key'
        '40.000 Script [Info]: EntratiBurdenAuras.lua: Setting up EnergyDrain'
        '50.000 Script [Info]: EntratiBurdenAuras.lua: Activating key'
        '50.000 Script [Info]: EntratiBurdenAuras.lua: Adding Challenge to player'
        '60.000 Script [Info]: EntratiVoidVaults.lua: SEARCHING TERMINAL ACTIVATED '
        '60.000 Script [Info]: EntratiVoidVaults.lua: ENTRANCE DOOR ACTIVATED '
        '60.007 Script [Info]: EntratiVoidVaults.lua: ModeState = 2 (ModeState)'
        '61.000 Script [Info]: EntratiBurdenAuras.lua: ====== BLEEEEEDING ACTIVATED ======='
        '61.500 Script [Info]: EntratiBurdenAuras.lua: ====== BLEEEEEDING ACTIVATED ======='
        '70.000 Script [Info]: EntratiVoidVaults.lua: SEARCHING TERMINAL ACTIVATED '
        '80.000 Script [Info]: EntratiVoidVaults.lua: ModeState = 3 (ModeState)'
        '81.000 Script [Info]: EntratiVoidVaults.lua: Power: 10 / 200'
        '91.000 Script [Info]: EntratiVoidVaults.lua: Power: 60 / 200'
        '92.000 Script [Info]: EntratiVoidVaults.lua: ModeState = 4 (ModeState)'
        '95.000 Script [Info]: EntratiDoppelgangerSpawner.lua: Doppelganger spawned'
        '99.000 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/EntratiDoppelganger/DGrimDestroyed0400Tagfer'
        '99.500 Script [Info]: FocusBoost.lua: Awarding  10000 to AdultOperatorAvatar3900'
        '99.600 Script [Info]: NecramechSummonConsole.lua: Starting summon console cooldown: 300 sec')
    Test-Check 'Live modes (s59): Netracell: keyglyphs and their burdens (bleeding told once), search terminals (not the entrance one), the stage, Power; the Doppelganger as a boss; Focus orbs; the Necramech console''s cooldown' {
        $nc.a.objective.mode -eq 'netracell' -and $nc.d.keyglyphs -eq 2 -and (@($nc.d.burdens) -join ',') -eq 'Energy drain,Challenge' -and @($nc.notify | Where-Object { $_ -like 'Bleeding*' }).Count -eq 1 -and
        $nc.d.terminals -eq 1 -and $nc.d.state -eq 4 -and $nc.d.power -eq 60 -and $nc.d.powerMax -eq 200 -and $nc.d.dronePhases -eq 1 -and ($nc.notify -contains 'Drone phase: destroy the drones') -and
        $nc.a.bosses[0].name -eq 'Doppelganger' -and $nc.a.bosses[0].killedAt -and $nc.a.focus -eq 10000 -and $nc.a.mechReadyAt -eq ($nc.a.bosses[0].spawnedAt + 4600 + 300000) }
    # --- Plan 46 section 8: the objective lines the log already has ---
    $ol = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $ol -Lines @(
        '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
        '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: TEST (VENUS)'
        '25.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_MOBILE_DEFENSE with location SolNode999'
        '443.085 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 1 of 3 started. Time: 80 Health: 13264.3369140625'
        '523.401 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 1 of 3 done.'
        '600.000 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 2 of 3 started. Time: 80 Health: 9948.25')
    $md = (Get-PantheonLiveView -Live $ol).activity.objective
    Add-PantheonLiveLines -Live $ol -Lines @(
        '700.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: SURV (VENUS)'
        '701.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode998'
        '748.500 Script [Info]: SurvivalMission.lua: Survival: State Change: ENDLESS'
        '1188.500 Script [Info]: SurvivalMission.lua: Survival: Capsule activated at 440 seconds.'
        '1300.000 Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars used increased to: 2')
    $sv = (Get-PantheonLiveView -Live $ol).activity.objective
    Test-Check 'Objective lines (plan 46 s8): Mobile Defense terminals with their length and the target health (its first kept); Survival clock from ENDLESS and capsules with their clock time; Void Cascade pillars' {
        $md.mode -eq 'mobiledefense' -and $md.stage -eq 2 -and $md.stages -eq 3 -and $md.stageDone -eq 1 -and $md.stageSeconds -eq 80 -and $md.targetHealth -eq 9948 -and $md.targetHealthFirst -eq 13264 -and $md.stageAt -gt 0 -and
        $sv.clockAt -eq ($ol.logStartMs + 748500) -and $sv.capsules -eq 1 -and $sv.capsuleAt -eq 440 -and $sv.pillars -eq 2 -and $sv.mode -eq 'voidcascade' -and
        (@($ol.events | ForEach-Object text) -contains 'Life support capsule used (1, at 7:20)') }
    # --- Mission ledger + usage (P1) ---
    $mis = ((Invoke-TestRequest -Path "/api/missions?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json).missions
    Test-Check 'Ledger: both missions are kept for the account, newest first, with place, type, Steel Path and squad' { @($mis).Count -eq 2 -and $mis[0].name -eq 'Mantle' -and $mis[0].steelPath -eq $true -and $mis[1].name -eq 'Hydron' -and $mis[1].missionType -eq 'MT_DEFENSE' -and $mis[1].variant -match 'MadeUpGameRules' -and $mis[0].variant -eq 'normal' -and $mis[1].squadMax -eq 2 -and $mis[1].source -eq 'eelog' }
    Test-Check 'Ledger: usage splits the Warframe''s XP: one weapon (5000/2500) gives pool 2500 and 4167 from abilities' { $u = $mis[1].usage; $u.weapons -eq 1 -and $u.pool -eq 2500 -and $u.weaponKills.aaaaaaaaaaaaaaaaaaaa1002 -eq 0 -and $u.abilityOnly -eq 4167 -and $u.checks.abilityNotNegative }
    Test-Check 'Ledger: an exalted weapon mirrors the Warframe and is not counted as a weapon' { $u = $mis[0].usage; $u.weapons -eq 0 -and $u.abilityOnly -eq 3812 -and $u.checks.exaltedMirror -eq $true }
    [void](Invoke-TestRequest -Path '/api/eelog/read' -Method 'POST' -Headers $auth)
    for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 250; $r2 = (Invoke-TestRequest -Path "/api/eelog?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json; if (-not $r2.reading) { break } }
    Test-Check 'Ledger: reading the log again does not duplicate missions; ?limit= caps the list' { @(((Invoke-TestRequest -Path "/api/missions?key=$($profBody.key)" -Headers $auth).Body | ConvertFrom-Json).missions).Count -eq 2 -and @(((Invoke-TestRequest -Path "/api/missions?key=$($profBody.key)&limit=1" -Headers $auth).Body | ConvertFrom-Json).missions).Count -eq 1 }
    Test-Check 'Ledger: another account gets none; the route needs the token' { @(((Invoke-TestRequest -Path "/api/missions?key=$key1" -Headers $auth).Body | ConvertFrom-Json).missions).Count -eq 0 -and (Invoke-TestRequest -Path "/api/missions?key=$key1").Status -eq 401 }

    # --- P3: saved views of the Lachesis explorer ---
    $viewJson = { param($id, $name, $extra) '{"id":"' + $id + '","name":"' + $name + '","spec":{"period":"30","groupBy":"node","sortBy":"rewardPerHour","desc":true,"rewardKey":"MiscItems|/Lotus/Types/Items/MiscItems/Kuva","filters":[{"field":"mode","op":"is","value":"Steel Path"},{"field":"minutes","op":"atleast","value":"5"}]' + $extra + '}}' }
    $vSave = Invoke-TestRequest -Path '/api/views/save' -Method 'POST' -Headers $auth -Body (& $viewJson 'view00000001' 'Best Kuva node (SP)' '')
    [void](Invoke-TestRequest -Path '/api/views/save' -Method 'POST' -Headers $auth -Body (& $viewJson 'view00000001' 'Best Kuva node, Steel Path' ''))
    $vList = @(((Invoke-TestRequest -Path '/api/views' -Headers $auth).Body | ConvertFrom-Json).views)
    Test-Check 'P3: a view is saved with its period, filters, group, sort and reward; saving the same id replaces it' {
        $vSave.Status -eq 200 -and $vList.Count -eq 1 -and $vList[0].name -eq 'Best Kuva node, Steel Path' -and $vList[0].spec.groupBy -eq 'node' -and $vList[0].spec.period -eq '30' -and
        @($vList[0].spec.filters).Count -eq 2 -and $vList[0].spec.filters[1].value -eq '5' -and $vList[0].spec.rewardKey -like '*Kuva' -and $vList[0].savedAt -gt 0 -and (Test-Path (Join-Path $env:PANTHEON_CONFIG 'views.json'))
    }
    # (2026-12-12, the owner's ask) The EE.log watcher (dev builds only, Pantheon.LogWatch.psm1): a line's type, what the
    # live reader does with a line, the feed with each reader's mark, the log's words with their meanings, and flags.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.LogWatch.psm1') -Force
    Test-Check 'Log watcher (2026-12-12): a line''s type has no time, numbers, ids or player names' {
        (ConvertTo-PantheonLogWatchType -Line '123.456 Script [Info]: Foo.lua: Spawned 4 things at 0x1F2A for Tester01 at -12.5' -Names @('Tester01')) -eq 'Script [Info]: Foo.lua: Spawned # things at <hex> for <player> at #'
    }
    Test-Check 'Log watcher (2026-12-12): the sorter names the rule that reads a line, a rule that misses it, or nothing' {
        (Get-PantheonLiveLineRule -Line '1.0 AI [Info]: OnAgentCreated /Npc/FooAgent12 Live 3 Spawned 1') -eq 'agent' -and
        (Get-PantheonLiveLineRule -Line '1.0 Game [Info]: something took damage today') -eq 'miss:down' -and
        $null -eq (Get-PantheonLiveLineRule -Line '1.0 Sys [Info]: nothing reads this')
    }
    $lwRoot = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-logwatch-' + [guid]::NewGuid().ToString('N'))
    $lwLive = New-PantheonLiveState -Path 'none'; $lwLive.watchBuffer = New-Object System.Collections.Generic.List[string]
    $lwLive.watchBuffer.AddRange([string[]]@('1.0 Sys [Info]: ResourceLoader 0x1 found 3', '2.0 Script [Info]: MapRedux.lua: MapRedux::NodeRollOver SolNode999 - TEST MOON', '3.0 Sys [Info]: a line nothing reads 5'))
    $lwLive.offset = 10; $lwLive.fileLength = 10
    $lw = New-PantheonLogWatchState -Root $lwRoot -CatalogPath (Join-Path $repoRoot 'helper\logwatch-catalog.json')
    Update-PantheonLogWatch -Watch $lw -Live $lwLive -NowMs 1000
    $lwLive.watchBuffer.Add('4.0 Sys [Info]: a brand new kind of line 7')
    $lwLive.activity = @{ kind = 'mission'; startedAt = 500; state = 'playing'; enemies = @{ GenericDisarmed = 3; FooLancer = 2; FooNewKubrowPetThing = 1; CombatKubrow = 28; FortressCombatKubrow = 4; CorruptedCombatKubrow = 2; Kubrow = 3 } }
    Update-PantheonLogWatch -Watch $lw -Live $lwLive -NowMs 2000
    Save-PantheonLogWatchTypes -Watch $lw -NowMs 2000
    $lwFeed = @(powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'tools\Read-PantheonLogWatch.ps1') -Root $lwRoot -Reader test 2>&1 | ForEach-Object { "$_" })
    $lwAgain = @(powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'tools\Read-PantheonLogWatch.ps1') -Root $lwRoot -Reader test 2>&1 | ForEach-Object { "$_" }) -join ' '
    $lwNode = @(powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'tools\Read-PantheonLogWatch.ps1') -Root $lwRoot -Lexicon node 2>&1 | ForEach-Object { "$_" }) -join ' '
    # (2026-12-15, the owner: "more resilient to freezing") The helper's loop has the files written on a thread of their
    # own (they took it up to two seconds, once a minute): the same files as written at once.
    $lwAtOnce = [IO.File]::ReadAllText((Join-Path $lwRoot 'types.json')); $lwWords = [IO.File]::ReadAllText((Join-Path $lwRoot 'lexicon.json'))
    Remove-Item -LiteralPath (Join-Path $lwRoot 'types.json'), (Join-Path $lwRoot 'lexicon.json') -Force
    Save-PantheonLogWatchTypes -Watch $lw -NowMs 2000 -Background
    $lwStarted = $null -ne $lw['saveJob']
    $lwWaited = Wait-PantheonLogWatchSave -Watch $lw -Ms 60000
    $lwRead = { param($n) $p = Join-Path $lwRoot $n; if (Test-Path -LiteralPath $p) { [IO.File]::ReadAllText($p) } else { '' } }
    Test-Check 'Log watcher (2026-12-15): its files written on a thread of their own are the same as written at once, and no fault is kept' {
        $lwStarted -and $lwWaited -and $lwAtOnce.Length -gt 100 -and (& $lwRead 'types.json') -ceq $lwAtOnce -and (& $lwRead 'lexicon.json') -ceq $lwWords -and -not $lw['saveError'] -and $null -eq $lw['saveJob'] }
    # (2026-12-15) The watcher's two files are written every 10 minutes, not every minute, and once more when the
    # helper is stopped.
    $lsRoot = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-logwatch-save-' + [guid]::NewGuid().ToString('N'))
    try {
        $lsLive = New-PantheonLiveState -Path 'none'; $lsLive.watchBuffer = New-Object System.Collections.Generic.List[string]
        $lsLive.watchBuffer.AddRange([string[]]@('1.0 Sys [Info]: a made-up line of the first kind 5', '2.0 Sys [Info]: another made-up line 6'))
        $lsLive.offset = 10; $lsLive.fileLength = 10
        $lsWatch = New-PantheonLogWatchState -Root $lsRoot -CatalogPath (Join-Path $repoRoot 'helper\logwatch-catalog.json')
        $lsKinds = { $lsFile = Join-Path $lsRoot 'types.json'; if (Test-Path -LiteralPath $lsFile) { @(([IO.File]::ReadAllText($lsFile) | ConvertFrom-Json).types).Count } else { -1 } }
        $lsStart = [long]1000000
        Update-PantheonLogWatch -Watch $lsWatch -Live $lsLive -NowMs $lsStart          # the log read up to now: the first save
        $lsFirstJob = $null -ne $lsWatch['saveJob']; $lsFirstDone = Wait-PantheonLogWatchSave -Watch $lsWatch -Ms 60000; $lsFirst = & $lsKinds
        $lsLive.watchBuffer.Add('3.0 Sys [Info]: a made-up line of a third kind 7')
        Update-PantheonLogWatch -Watch $lsWatch -Live $lsLive -NowMs ($lsStart + 60000)    # a minute on: a save, before
        $lsMinute = @(($null -eq $lsWatch['saveJob']), [bool]$lsWatch.dirty, (& $lsKinds))
        Update-PantheonLogWatch -Watch $lsWatch -Live $lsLive -NowMs ($lsStart + 599000)
        $lsNearly = @(($null -eq $lsWatch['saveJob']), (& $lsKinds))
        Update-PantheonLogWatch -Watch $lsWatch -Live $lsLive -NowMs ($lsStart + 600000)   # ten minutes on
        $lsTenJob = $null -ne $lsWatch['saveJob']; $lsTenDone = Wait-PantheonLogWatchSave -Watch $lsWatch -Ms 60000; $lsTen = & $lsKinds
        $lsLive.watchBuffer.Add('4.0 Sys [Info]: a made-up line of a fourth kind 8')
        Update-PantheonLogWatch -Watch $lsWatch -Live $lsLive -NowMs ($lsStart + 601000)
        $lsBeforeStop = & $lsKinds
        $lsStopped = Save-PantheonLogWatchAtStop -Watch $lsWatch -NowMs ($lsStart + 602000)
        $lsAfterStop = & $lsKinds
        $lsStoppedAgain = Save-PantheonLogWatchAtStop -Watch $lsWatch -NowMs ($lsStart + 603000)
        $lsNone = Save-PantheonLogWatchAtStop -Watch $null -NowMs 1
    } finally { Remove-Item -LiteralPath $lsRoot -Recurse -Force -ErrorAction SilentlyContinue }
    Test-Check 'Log watcher (2026-12-15): its files are written when the log is read up to now and then every 10 minutes (a minute on: nothing written, the news waits); a helper that is stopped writes what is new first, and nothing when nothing is' {
        $lsFirstJob -and $lsFirstDone -and $lsFirst -eq 2 -and
        $lsMinute[0] -and $lsMinute[1] -and $lsMinute[2] -eq 2 -and $lsNearly[0] -and $lsNearly[1] -eq 2 -and
        $lsTenJob -and $lsTenDone -and $lsTen -eq 3 -and
        $lsBeforeStop -eq 3 -and $lsStopped -eq $true -and $lsAfterStop -eq 4 -and $lsStoppedAgain -eq $false -and $lsNone -eq $false -and -not $lsWatch['saveError']
    }
    Test-Check 'Log watcher (2026-12-12): catalog noise, lines nothing reads and the caught-up summary are counted' { $lw.counts.noise -eq 1 -and $lw.counts.unknown -ge 2 -and ($lwFeed -join ' ') -match 'caughtUp' }
    Test-Check 'Log watcher (2026-12-12): a new kind of line after catching up is fed with its type; the reader''s mark then shows nothing new' { ($lwFeed -join ' ') -match 'Sys \[Info\]: a brand new kind of line #' -and $lwAgain -match 'Nothing new' }
    Test-Check 'Log watcher (2026-12-12): a node''s name is taken from the star chart''s hover line' { $lwNode -match 'SolNode999\s+Test Moon' }
    Test-Check 'Log watcher (2026-12-12): a companion-like creature the page would show as an enemy is flagged once; ones the page drops (GenericDisarmed) and real enemies are not' { @($lwFeed | Where-Object { $_ -match 'flag\s+FooNewKubrowPetThing' }).Count -eq 1 -and ($lwFeed -join ' ') -notmatch 'GenericDisarmed looks|FooLancer looks' }
    # (2026-12-15) The Grineer's Drahks and a plain Kubrow are enemies, and the page shows them as such: no flag.
    Test-Check 'Log watcher (2026-12-15): a Drahk, a Kuva Drahk, a Corrupted Drahk and a plain Kubrow are enemies, not companions: none is flagged (a Kubrow is a companion only as a pet)' {
        ($lwFeed -join ' ') -notmatch '(?<![A-Za-z])(CombatKubrow|FortressCombatKubrow|CorruptedCombatKubrow|Kubrow) looks' -and @($lwFeed | Where-Object { $_ -match 'looks like a companion' }).Count -eq 1 }
    # (2026-12-15) A mission that succeeded goes on to extraction: no flag; a failed one still played is flagged.
    $lwOk = @{ activity = @{ kind = 'mission'; startedAt = 500; state = 'playing'; outcome = 'succeeded'; faction = 'Grineer'; enemyLevels = '1-5'; objective = @{} } }
    $lwBad = @{ activity = @{ kind = 'mission'; startedAt = 500; state = 'playing'; outcome = 'failed'; faction = 'Grineer'; enemyLevels = '1-5'; objective = @{} } }
    Test-Check 'Log watcher (2026-12-15): a succeeded mission on its way to extraction is not flagged; a failed one still shown as played is' {
        @(Get-PantheonLogWatchFlags -Live $lwOk -NowMs 999999 | Where-Object { $_.key -like 'outcomePlaying*' }).Count -eq 0 -and
            @(Get-PantheonLogWatchFlags -Live $lwBad -NowMs 999999 | Where-Object { $_.key -like 'outcomePlaying*' }).Count -eq 1
    }
    $lwCat = Get-PantheonLogWatchCatalog -Path (Join-Path $repoRoot 'helper\logwatch-catalog.json')
    Test-Check 'Log watcher (2026-12-15): the standing and Survival reward lines are kept to watch; the end-of-match script, navigation and loading lines are noise' {
            (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Script [Info]: EndOfMatch.lua: Initialize') -eq 'noise' -and
            (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Sys [Info]: SyndicateXP post multiplier: #') -eq 'watch' -and
            (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Sys [Info]: Initialized # NavZones in #ms') -eq 'noise' -and
            (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Sys [Info]:     Loaded: # B (# pages) at # MB/s (#s)') -eq 'noise' -and
            (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Script [Info]: SurvivalMission.lua: Survival: Host reward #') -eq 'watch' -and
            $null -eq (Get-PantheonLogWatchCatalogStatus -Catalog $lwCat -Type 'Sys [Info]: a line nothing knows')
    }
    Remove-Item -LiteralPath $lwRoot -Recurse -Force -ErrorAction SilentlyContinue
    # The helper loads the watcher in its own scope, where the live module's functions are not seen unless it imports them.
    $lwAlone = @(powershell -NoProfile -ExecutionPolicy Bypass -Command "Import-Module '$(Join-Path $repoRoot 'helper\Pantheon.LogWatch.psm1')'; `$w = New-PantheonLogWatchState -Root '$lwRoot-alone' -CatalogPath ''; Add-PantheonLogWatchLines -Watch `$w -Lines @('1.0 AI [Info]: OnAgentCreated /Npc/FooAgent1 Live') -NowMs 1 -Names @(); `$w.counts.read" 2>&1 | ForEach-Object { "$_" }) -join ' '
    Remove-Item -LiteralPath "$lwRoot-alone" -Recurse -Force -ErrorAction SilentlyContinue
    Test-Check 'Log watcher (2026-12-12): loaded alone (as in the helper), it still sorts lines with the live rules' { $lwAlone -eq '1' }
    # (2026-12-13, the owner: a game's log was lost when Warframe started again) Each launch's EE.log is mirrored as it
    # grows; a second watcher (the helper restarted) appends without repeating; a new launch packs the old mirror.
    $arRoot = $lwRoot + '-mirror'; $arLog = Join-Path $arRoot 'EE.log'
    [void](New-Item -ItemType Directory -Path $arRoot -Force)
    $arHead1 = "0.504 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]`n"
    [IO.File]::WriteAllText($arLog, $arHead1 + "1.0 Sys [Info]: first`n")
    $ar1 = New-PantheonLogWatchState -Root $arRoot -CatalogPath (Join-Path $repoRoot 'helper\logwatch-catalog.json')
    Update-PantheonLogWatchArchive -Watch $ar1 -LogPath $arLog -NowMs 10000
    [IO.File]::AppendAllText($arLog, "2.0 Sys [Info]: second`n")
    $ar2 = New-PantheonLogWatchState -Root $arRoot -CatalogPath (Join-Path $repoRoot 'helper\logwatch-catalog.json')
    Update-PantheonLogWatchArchive -Watch $ar2 -LogPath $arLog -NowMs 20000
    $arMirror = [IO.File]::ReadAllText((Join-Path $arRoot 'eelog\EE-2026-12-10_180000.log'))
    [IO.File]::WriteAllText($arLog, "0.504 Sys [Diag]: Current time: Fri Dec 11 11:00:00 2026 [UTC: Fri Dec 11 18:00:00 2026]`n1.0 Sys [Info]: new launch`n")
    Update-PantheonLogWatchArchive -Watch $ar2 -LogPath $arLog -NowMs 30000
    $arFiles = @(Get-ChildItem -LiteralPath (Join-Path $arRoot 'eelog') | ForEach-Object { $_.Name } | Sort-Object)
    Remove-Item -LiteralPath $arRoot -Recurse -Force -ErrorAction SilentlyContinue
    Test-Check 'Log watcher (2026-12-13): each launch''s EE.log is mirrored as it grows, once only across a helper restart, and packed when Warframe starts again' {
        $arMirror -eq ($arHead1 + "1.0 Sys [Info]: first`n2.0 Sys [Info]: second`n") -and ($arFiles -join ',') -eq 'EE-2026-12-10_180000.log.gz,EE-2026-12-11_180000.log' }
    # (2026-12-13) A name run straight into a capitalised word is masked too ("Fence(<name>SpawnFriendly...)").
    $lwRun = & (Get-Module Pantheon.LogWatch) { ConvertTo-PantheonLogWatchType -Line '9.0 Game [Info]: SignalMultiplayerFence(Joiner0614SpawnFriendlyAgentCrewmateBall) from 3' -Names @('Joiner0614') }
    Test-Check 'Log watcher (2026-12-13): a player name run into the next word is masked' { $lwRun -eq 'Game [Info]: SignalMultiplayerFence(<player>SpawnFriendlyAgentCrewmateBall) from #' }
    # A squad joining (the owner's Incursion, 2026-12-12): names learnt from the join lines are masked in every type after,
    # and a burst of new kinds of line is one feed entry.
    $ljRoot = $lwRoot + '-join'
    $lj = New-PantheonLogWatchState -Root $ljRoot -CatalogPath (Join-Path $repoRoot 'helper\logwatch-catalog.json'); $lj.caughtUp = $true
    Add-PantheonLogWatchLines -Watch $lj -NowMs 1 -Names @() -Lines @('1.0 Net [Info]: MatchingServiceWeb::ProcessSquadMessage received JOIN message from Joiner77, loadout: 5 bytes', '2.0 Sys [Info]: Odd thing for Joiner77 now', '3.0 Sys [Info]: odd a', '3.0 Sys [Info]: odd b', '3.0 Sys [Info]: odd c', '3.0 Sys [Info]: odd d', '4.0 Game [Info]: TennoAvatarHubTown12 tried to execute /Layer1/TalkAction2 but already running /Layer1/TalkAction2')
    $ljFeed = @(Get-Content -LiteralPath (Join-Path $ljRoot 'feed.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    Remove-Item -LiteralPath $ljRoot -Recurse -Force -ErrorAction SilentlyContinue
    Test-Check 'Log watcher (2026-12-12): a joining player''s name is masked in the types after; a burst of new types is one entry; a catalog match entry sorts a line' {
        -not (@($lj.types.Keys) -match 'Joiner77') -and $lj.types.ContainsKey('Sys [Info]: Odd thing for <player> now') -and
        $ljFeed.Count -eq 1 -and $ljFeed[0].text -like '5 new kinds of line*' -and $lj.types['Game [Info]: TennoAvatarHubTown# tried to execute /Layer#/TalkAction# but already running /Layer#/TalkAction#'].status -eq 'noise' }
    Test-Check 'P3: views with unknown fields, markup, bad numbers or too many filters are refused' {
        $bad = { param($body) (Invoke-TestRequest -Path '/api/views/save' -Method 'POST' -Headers $auth -Body $body).Status }
        (& $bad (& $viewJson 'BAD' 'x' '')) -eq 400 -and (& $bad (& $viewJson 'view00000002' 'a <b>' '')) -eq 400 -and
        (& $bad ((& $viewJson 'view00000002' 'x' '').Replace('"node"', '"password"'))) -eq 400 -and (& $bad ((& $viewJson 'view00000002' 'x' '').Replace('"atleast"', '"like"'))) -eq 400 -and
        (& $bad ((& $viewJson 'view00000002' 'x' '').Replace('"value":"5"', '"value":"five"'))) -eq 400 -and (& $bad ((& $viewJson 'view00000002' 'x' '').Replace('Items/MiscItems/Kuva', 'Items/../evil?'))) -eq 400 -and
        (& $bad ((& $viewJson 'view00000002' 'x' '').Replace('"period":"30"', '"period":"365"'))) -eq 400 -and
        (& $bad ('{"id":"view00000002","name":"x","spec":{"filters":[' + ((1..13 | ForEach-Object { '{"field":"type","op":"is","value":"MT_X"}' }) -join ',') + ']}}')) -eq 400 -and
        @(((Invoke-TestRequest -Path '/api/views' -Headers $auth).Body | ConvertFrom-Json).views).Count -eq 1
    }
    Test-Check 'P3: a view is deleted once; the view routes need the token' {
        (Invoke-TestRequest -Path '/api/views/delete' -Method 'POST' -Headers $auth -Body '{"id":"view00000001"}').Status -eq 200 -and
        (Invoke-TestRequest -Path '/api/views/delete' -Method 'POST' -Headers $auth -Body '{"id":"view00000001"}').Status -eq 404 -and
        (Invoke-TestRequest -Path '/api/views').Status -eq 401 -and (Invoke-TestRequest -Path '/api/views/save' -Method 'POST' -Body (& $viewJson 'view00000003' 'x' '')).Status -eq 401
    }
    $realUsed = @([pscustomobject]@{ slot = 'SUIT_SLOT'; itemId = 'f'; xp = 6048 }, [pscustomobject]@{ slot = 'LONG_GUN_SLOT'; itemId = 'l'; xp = 2052 }, [pscustomobject]@{ slot = 'PISTOL_SLOT'; itemId = 'p'; xp = 2052 }, [pscustomobject]@{ slot = 'MELEE_SLOT'; itemId = 'm'; xp = 4266 })
    $ru = Get-PantheonMissionUsage -Used $realUsed
    Test-Check 'Usage: three weapons with an even split: pool 2052, melee kills 2214, the rest from abilities; the split is checked' { $ru.pool -eq 2052 -and $ru.weaponKills['m'] -eq 2214 -and $ru.weaponKills['l'] -eq 0 -and $ru.abilityOnly -eq 1782 -and $ru.checks.evenSplit -eq $true -and $ru.sharedPool -eq (2052 + 3 * 2052) }

    # --- P2: rewards and the loadout per mission, from inventory snapshots around it (separate data folders) ---
    $hyd = $eeS.activities[1]; $man = $eeS.activities[5]
    $p2Inv = {
        param([long]$SyncMs, [long]$Kuva, [long]$Credits, [long]$FrameXp, [long]$GunXp, [string]$Preset)
        $o = { param($id) @{ '$oid' = $id } }
        [ordered]@{
            Created = @{ '$date' = @{ '$numberLong' = '1500000000000' } }; PlayerLevel = 20; RegularCredits = $Credits
            Suits = @(@{ ItemType = '/Lotus/Powersuits/Excalibur/Excalibur'; XP = $FrameXp; ItemId = (& $o 'aaaaaaaaaaaaaaaaaaaa1001') })
            LongGuns = @(@{ ItemType = '/Test/Weapons/Gun'; XP = $GunXp; ItemId = (& $o 'aaaaaaaaaaaaaaaaaaaa1002') })
            MiscItems = @(@{ ItemType = '/Lotus/Types/Items/MiscItems/Kuva'; ItemCount = $Kuva }, @{ ItemType = '/Test/Other'; ItemCount = 5 })
            XPInfo = @(@{ ItemType = '/Test/Weapons/Gun'; XP = 1 })
            LastInventorySync = (& $o (('{0:x8}' -f [long][Math]::Floor($SyncMs / 1000)) + '0000000000000000'))
            LoadOutPresets = @{
                NORMAL = @(@{ ItemId = (& $o 'bbbbbbbbbbbbbbbbbbbb0001'); n = '01. MADE UP'; s = @{ ItemId = (& $o 'aaaaaaaaaaaaaaaaaaaa1001'); mod = 0; cus = 0 }; l = @{ ItemId = (& $o 'aaaaaaaaaaaaaaaaaaaa1002'); mod = 1; cus = 0 } },
                           @{ ItemId = (& $o 'bbbbbbbbbbbbbbbbbbbb0002'); n = '02. OTHER'; s = @{ ItemId = (& $o 'cccccccccccccccccccc0001'); mod = 0; cus = 0 } })
                SENTINEL = @(@{ ItemId = (& $o 'bbbbbbbbbbbbbbbbbbbb0001'); n = '01. MADE UP'; s = @{ ItemId = (& $o 'dddddddddddddddddddd0001') } },
                             @{ ItemId = (& $o 'bbbbbbbbbbbbbbbbbbbb0002'); n = '02. OTHER'; s = @{ ItemId = (& $o 'dddddddddddddddddddd0002') } })
            }
            CurrentLoadOutIds = @((& $o $Preset), (& $o $Preset), (& $o '000000000000000000000001'))
        } | ConvertTo-Json -Depth 8 -Compress
    }
    $s0 = $hyd.startedAt - 60000; $s1 = $hyd.outcomeAt + 2000; $s2 = $man.outcomeAt + 2000
    $p2Run = {
        param([string]$Folder, [object[]]$Snaps)
        $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch $Folder) }
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Account.psm1') -Force
        foreach ($sn in $Snaps) { [void](Import-PantheonInventory -Settings $set -Text (& $p2Inv @sn) -Source 'aleca'); Start-Sleep -Milliseconds 5 }
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.EeLog.psm1') -Force
        [void](Update-PantheonEeLogRead -Settings $set -NowMs ($eeStart + 2000000))
        $k = @(Get-ChildItem (Join-Path $set.DataRoot 'accounts') -Directory)[0].Name
        return [pscustomobject]@{ set = $set; key = $k; missions = @(Get-PantheonMissions -Settings $set -Key $k) }
    }
    $pA = & $p2Run 'p2-full' @(@($s0, 100, 1000, 0, 0, 'bbbbbbbbbbbbbbbbbbbb0001'), @($s1, 150, 10000, 5000, 2500, 'bbbbbbbbbbbbbbbbbbbb0001'), @($s2, 160, 12200, 8812, 2500, 'bbbbbbbbbbbbbbbbbbbb0002'))
    $aH = @($pA.missions | Where-Object { $_.name -eq 'Hydron' })[0]; $aM = @($pA.missions | Where-Object { $_.name -eq 'Mantle' })[0]
    $hist = @(Get-ChildItem (Join-Path $pA.set.DataRoot "accounts\$($pA.key)\history") -Filter '*.json' | Sort-Object { [long]$_.BaseName } | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json })
    Test-Check 'P2: history records carry the game''s sync time (LastInventorySync) and the loadout only when it changed' {
        $hist.Count -eq 3 -and $hist[0].sourceTime -eq ([long][Math]::Floor($s0 / 1000) * 1000) -and $hist[0].loadout.normal.name -eq '01. MADE UP' -and
        $null -eq $hist[1].PSObject.Properties['loadout'] -and $hist[2].loadout.normal.name -eq '02. OTHER' -and $hist[2].loadout.normal.items.frame -eq 'cccccccccccccccccccc0001' -and
        $hist[1].changes.'xp|aaaaaaaaaaaaaaaaaaaa1001'[1] -eq 5000 -and (Test-Path (Join-Path $pA.set.DataRoot "accounts\$($pA.key)\loadout.json"))
    }
    Test-Check 'P2: the active preset is the NORMAL one in CurrentLoadOutIds, with items, mod config and the companion preset' {
        $lo = $hist[0].loadout; $lo.normal.id -eq 'bbbbbbbbbbbbbbbbbbbb0001' -and $lo.normal.items.frame -eq 'aaaaaaaaaaaaaaaaaaaa1001' -and $lo.normal.items.primary -eq 'aaaaaaaaaaaaaaaaaaaa1002' -and $lo.normal.configs.primary -eq 1 -and $lo.companion.name -eq '01. MADE UP' -and $null -eq $lo.PSObject.Properties['archwing']
    }
    Test-Check 'P2: a mission between its own snapshots gets what it gave (Kuva, credits), gear XP apart, and its preset' {
        $aH.confidence -eq 'full' -and $aH.windowMissions -eq 1 -and $aH.changes.'MiscItems|/Lotus/Types/Items/MiscItems/Kuva'[0] -eq 100 -and $aH.changes.'MiscItems|/Lotus/Types/Items/MiscItems/Kuva'[1] -eq 150 -and
        $aH.changes.'cur:RegularCredits'[1] -eq 10000 -and $null -eq $aH.changes.PSObject.Properties['MiscItems|/Test/Other'] -and $null -eq $aH.changes.PSObject.Properties['xp|aaaaaaaaaaaaaaaaaaaa1001'] -and
        $aH.xpGained.aaaaaaaaaaaaaaaaaaaa1001 -eq 5000 -and $aH.xpGained.aaaaaaaaaaaaaaaaaaaa1002 -eq 2500 -and $aH.loadout.preset.name -eq '01. MADE UP' -and $aH.loadout.matchesUsed -eq $true -and $aH.loadout.companion -eq '01. MADE UP' -and
        $aH.snapshots.before -eq $hist[0].sourceTime -and $aH.snapshots.after -eq $hist[1].sourceTime
    }
    Test-Check 'P2: the next mission starts from the previous after-snapshot; a preset whose Warframe was not used is flagged' {
        $aM.confidence -eq 'full' -and $aM.changes.'MiscItems|/Lotus/Types/Items/MiscItems/Kuva'[1] -eq 160 -and $aM.changes.'cur:RegularCredits'[0] -eq 10000 -and $aM.xpGained.aaaaaaaaaaaaaaaaaaaa1001 -eq 3812 -and
        $aM.loadout.preset.name -eq '02. OTHER' -and $aM.loadout.matchesUsed -eq $false
    }
    $pB = & $p2Run 'p2-shared' @(@($s0, 100, 1000, 0, 0, 'bbbbbbbbbbbbbbbbbbbb0001'), @($s2, 160, 12200, 8812, 2500, 'bbbbbbbbbbbbbbbbbbbb0001'))
    Test-Check 'P2: with no snapshot between two missions, both share the window''s gains (never split) and are marked so' {
        $b2 = @($pB.missions); $b2.Count -eq 2 -and @($b2 | Where-Object { $_.confidence -eq 'shared-window' -and $_.windowMissions -eq 2 -and $_.changes.'MiscItems|/Lotus/Types/Items/MiscItems/Kuva'[1] -eq 160 }).Count -eq 2
    }
    $pC = & $p2Run 'p2-none' @(, @($s2, 160, 12200, 8812, 2500, 'bbbbbbbbbbbbbbbbbbbb0001'))
    Test-Check 'P2: a mission with no snapshot before it gets no gains, only what EE.log knows' { @($pC.missions | Where-Object { $_.confidence -eq 'no-snapshot' -and @($_.changes.PSObject.Properties).Count -eq 0 }).Count -eq 2 }
    # --- (2026-12-15) The mission ledger's kept answer (Update-PantheonMissionLedger in Pantheon.EeLog) ---
    # An account whose ledger a call worked out without writing is not worked out again while everything that
    # working-out went by is the same. These checks use two folders with the same made-up data: the session of the
    # checks above moved to two hours ago, so that its missions are judged again at every working-out, as a player's
    # last three days are. After each change, made to both folders, the ledger is written the new way in one and the
    # old way (-Whole) in the other: the two ledger files must be the same to the letter, and the new way must have
    # worked the account out again whenever something it goes by was changed. In this run a kept answer is otherwise
    # only compared with the whole way (the table at the top of this file); `ledgerSkip` has it used here.
    $lkNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $lkDelta = [long][Math]::Floor(($lkNow - 7200000 - $eeStart) / 1000) * 1000
    $lkStart = [long]$eeStart + $lkDelta
    $lkUtf8 = New-Object System.Text.UTF8Encoding($false)
    $lkSettingsOf = { param([string]$Folder) [pscustomobject]@{ DataRoot = (Join-Path $scratch ($Folder + '\data')); ConfigRoot = (Join-Path $scratch ($Folder + '\config')) } }
    $lkBase = & $lkSettingsOf 'lk-base'
    New-Item -ItemType Directory -Path $lkBase.ConfigRoot -Force | Out-Null
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Account.psm1') -Force
    foreach ($lkSnap in @(@(($s0 + $lkDelta), 100, 1000, 0, 0, 'bbbbbbbbbbbbbbbbbbbb0001'), @(($s1 + $lkDelta), 150, 10000, 5000, 2500, 'bbbbbbbbbbbbbbbbbbbb0001'), @(($s2 + $lkDelta), 160, 12200, 8812, 2500, 'bbbbbbbbbbbbbbbbbbbb0002'))) {
        [void](Import-PantheonInventory -Settings $lkBase -Text (& $p2Inv @lkSnap) -Source 'aleca'); Start-Sleep -Milliseconds 5
    }
    $lkKey = @(Get-ChildItem (Join-Path $lkBase.DataRoot 'accounts') -Directory)[0].Name
    # the session as the checks above stored it, every time in it moved by the same amount
    $lkMove = { param([string]$Text, [long]$Near, [long]$By) [regex]::Replace($Text, '(?<![0-9])[0-9]{13}(?![0-9])', { param($m) $v = [long]$m.Value; if ([Math]::Abs($v - $Near) -lt 86400000) { [string]($v + $By) } else { $m.Value } }) }
    $lkSessionText = & $lkMove ([IO.File]::ReadAllText((Join-Path $pA.set.DataRoot ('eelog\sessions\' + [string]$eeStart + '.json')), $lkUtf8)) $eeStart $lkDelta
    $lkSessionDir = { param($set) Join-Path $set.DataRoot 'eelog\sessions' }
    $lkSessionOf = { param($set) Join-Path (& $lkSessionDir $set) ([string]$lkStart + '.json') }
    $lkAccountDir = { param($set, [string]$Key = $lkKey) Join-Path $set.DataRoot ('accounts\' + $Key) }
    $lkLedgerOf = { param($set, [string]$Key = $lkKey) Join-Path (& $lkAccountDir $set $Key) 'missions.jsonl' }
    New-Item -ItemType Directory -Path (& $lkSessionDir $lkBase) -Force | Out-Null
    [IO.File]::WriteAllText((& $lkSessionOf $lkBase), $lkSessionText, $lkUtf8)
    # a booster log that began a day before the session, so what boosted its missions is known (nothing so far)
    $lkBoosters = { param($set, [string]$Spans) [IO.File]::WriteAllText((Join-Path (& $lkAccountDir $set) 'boosters.json'), ('{"startedAt":' + [string]($lkStart - 86400000) + ',"spans":[' + $Spans + ']}'), $lkUtf8) }
    & $lkBoosters $lkBase ''

    # Reading a file for a record: the same data as the plain reading gives, with the mark of the very bytes.
    $lkFiles = Join-Path $scratch 'lk-files'; New-Item -ItemType Directory -Path $lkFiles -Force | Out-Null
    $lkAccent = [string]('"caf\u00e9"' | ConvertFrom-Json)
    $lkCases = [ordered]@{
        'plain.json' = [byte[]]$lkUtf8.GetBytes('{"a":1,"b":["x","y"],"c":{"d":null}}')
        'marked.json' = [byte[]](@(0xEF, 0xBB, 0xBF) + $lkUtf8.GetBytes('{"a":2,"n":"' + $lkAccent + '"}'))
        'accent.json' = [byte[]]$lkUtf8.GetBytes('{"n":"' + $lkAccent + '"}')
        'empty.json' = [byte[]]@()
        'broken.json' = [byte[]]$lkUtf8.GetBytes('{ "a": ')
        'word.json' = [byte[]]$lkUtf8.GetBytes('null')
    }
    $lkToldBad = New-Object System.Collections.ArrayList
    $lkSha = [System.Security.Cryptography.SHA256]::Create()
    $lkShow = { param($o) if ($null -eq $o) { '(nothing)' } else { $o | ConvertTo-Json -Depth 5 -Compress } }
    foreach ($lkName in @($lkCases.Keys)) {
        $lkPath = Join-Path $lkFiles $lkName; [IO.File]::WriteAllBytes($lkPath, [byte[]]$lkCases[$lkName])
        $lkPlain = & $lkShow (Read-PantheonJsonFile -Path $lkPath)
        $lkList = New-Object System.Collections.ArrayList; $lkTold = & $lkShow (Read-PantheonJsonFile -Path $lkPath -Told $lkList)
        $lkList2 = New-Object System.Collections.ArrayList; $lkOnly = Read-PantheonJsonFile -Path $lkPath -Told $lkList2 -TellOnly
        $lkWant = [Convert]::ToBase64String($lkSha.ComputeHash([byte[]]$lkCases[$lkName]))
        if ($lkTold -cne $lkPlain -or $lkList.Count -ne 1 -or $lkList[0]['mark'] -cne $lkWant -or $lkList[0]['path'] -cne $lkPath -or $null -ne $lkOnly -or $lkList2[0]['mark'] -cne $lkWant -or
            (& $lkShow (ConvertFrom-PantheonJsonBytes -Bytes ([byte[]]$lkList2[0]['bytes']))) -cne $lkPlain -or [Convert]::ToBase64String($lkSha.ComputeHash([byte[]]$lkList2[0]['bytes'])) -cne $lkWant) { [void]$lkToldBad.Add($lkName) }
    }
    $lkSha.Dispose()
    $lkList = New-Object System.Collections.ArrayList; $lkTold = Read-PantheonJsonFile -Path (Join-Path $lkFiles 'not-there.json') -Told $lkList
    Test-Check 'Ledger kept: a file read for a record gives the same data as the plain reading (plain, with a byte order mark, accented, empty, broken) and is marked by its very bytes; a file that is not there is marked so' {
        $lkToldBad.Count -eq 0 -and $null -eq $lkTold -and $lkList.Count -eq 1 -and $lkList[0]['mark'] -ceq 'none' -and (& $lkShow (Read-PantheonJsonFile -Path (Join-Path $lkFiles 'accent.json'))) -ceq ('{"n":"' + $lkAccent + '"}') }

    foreach ($lkFolder in 'lk-a', 'lk-b') { Copy-Item -LiteralPath (Join-Path $scratch 'lk-base') -Destination (Join-Path $scratch $lkFolder) -Recurse }
    $lkA = & $lkSettingsOf 'lk-a'; $lkB = & $lkSettingsOf 'lk-b'
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.EeLog.psm1') -Force
    $lkModule = { (Get-Command Update-PantheonMissionLedger).Module }
    $lkLast = { & (& $lkModule) { $script:EeLedgerLast } }
    # every ledger of a folder as one text, the accounts in the order of their folders' names
    $lkLedgers = { param($set) (@(Get-ChildItem -LiteralPath (Join-Path $set.DataRoot 'accounts') -Directory | Sort-Object Name | ForEach-Object { $p = Join-Path $_.FullName 'missions.jsonl'; $_.Name.Substring(0, 4) + ': ' + $(if (Test-Path -LiteralPath $p) { [IO.File]::ReadAllText($p, $lkUtf8) } else { '(no ledger)' }) }) -join '|') }
    # in a file: the text $From, where it first stands after $After, replaced by $To
    $lkEdit = {
        param([string]$Path, [string]$From, [string]$To, [string]$After = '')
        $t = [IO.File]::ReadAllText($Path, $lkUtf8)
        $at = $(if ($After) { $t.IndexOf($After, [StringComparison]::Ordinal) } else { 0 })
        if ($at -lt 0) { throw "the made-up file has no $After" }
        $i = $t.IndexOf($From, $at, [StringComparison]::Ordinal)
        if ($i -lt 0) { throw "the made-up file has no $From" }
        [IO.File]::WriteAllText($Path, ($t.Substring(0, $i) + $To + $t.Substring($i + $From.Length)), $lkUtf8)
    }
    # One round: a change (if any) made to both folders, then the new way in A and the old way in B. -Fresh: the
    # module is loaded anew first, as each reading in the helper is a new runspace (nothing in the module is left of
    # the last call, only what the process keeps).
    $lkRound = {
        param([scriptblock]$Change = $null, [switch]$Fresh)
        if ($Change) { foreach ($set in $lkA, $lkB) { & $Change $set } }
        if ($Fresh) { Import-Module (Join-Path $repoRoot 'helper\Pantheon.EeLog.psm1') -Force }
        $countA = Update-PantheonMissionLedger -Settings $lkA
        $last = & $lkLast
        $countB = Update-PantheonMissionLedger -Settings $lkB -Whole
        $textA = & $lkLedgers $lkA; $textB = & $lkLedgers $lkB
        [pscustomobject]@{ same = ($textA -ceq $textB -and $countA -eq $countB); count = $countA; did = $(if ($last) { @($last['did']) -join ',' } else { 'nothing told' }); why = $(if ($last) { [string]$last['why'] } else { '' }); text = $textA; other = $textB }
    }
    # Rounds until the new way answers from its records: three at most (after a writing: one that writes nothing, one kept).
    $lkSettle = {
        $all = $true; $r = $null
        foreach ($i in 1..3) { $r = & $lkRound; if (-not $r.same) { $all = $false }; if ($r.did -notmatch 'whole|nothing') { break } }
        [pscustomobject]@{ same = $all; did = $r.did; count = $r.count; text = $r.text }
    }
    $lkStore = { [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.LedgerKept') }
    $lkRecordOf = { param($set, [string]$Key = $lkKey) $st = & $lkStore; if ($st) { $st['ledgers'][(& $lkLedgerOf $set $Key)] } else { $null } }
    # A's record put back changed (as a new table in the old one's place, the way the module does it).
    $lkForge = {
        param([scriptblock]$Change)
        $st = & $lkStore; $p = & $lkLedgerOf $lkA
        if (-not $st -or -not $st['ledgers'][$p]) { return }   # no record to change: the check that follows says so
        $rec = $st['ledgers'][$p].Clone(); & $Change $rec
        $led = $st['ledgers'].Clone(); $led[$p] = $rec
        $new = $st.Clone(); $new['ledgers'] = $led
        [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $new)
    }
    $eeBothWays['ledgerSkip'] = $true
    try {
        [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $null)
        $lkR1 = & $lkRound -Fresh; $lkR2 = & $lkRound -Fresh; $lkR3 = & $lkRound -Fresh
        Test-Check 'Ledger kept: the new way and the old way write the same ledger file; a call that wrote nothing leaves a record, and the next call is answered from it (the same count, nothing worked out)' {
            $lkR1.same -and $lkR1.did -eq 'whole' -and $lkR1.why -eq 'no record' -and $lkR1.count -eq 2 -and $lkR1.text -match '"confidence":"full"' -and $lkR1.text -notmatch 'no-snapshot|shared-window' -and
            $lkR2.same -and $lkR2.did -eq 'whole' -and $lkR2.why -eq 'no record' -and $lkR2.text -ceq $lkR1.text -and $lkR3.same -and $lkR3.did -eq 'kept' -and $lkR3.why -eq '' -and $lkR3.count -eq 2 -and $lkR3.text -ceq $lkR1.text }
        [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $null)
        $lkR4 = & $lkRound -Fresh; $lkR5 = & $lkRound -Fresh
        Test-Check 'Ledger kept: with nothing to write, the second call in a process is already answered from the first call''s record' { $lkR4.same -and $lkR4.did -eq 'whole' -and $lkR4.why -eq 'no record' -and $lkR5.same -and $lkR5.did -eq 'kept' -and $lkR5.count -eq 2 }
        $lkRec = & $lkRecordOf $lkA
        Test-Check 'Ledger kept: a record holds marks, numbers and times only, and is good until the first mission leaves the ones judged again (three days after its start); the old way leaves none' {
            $hydStart = [long]$hyd.startedAt + $lkDelta
            $lkRec['judged'] -eq 2 -and $lkRec['count'] -eq 2 -and $lkRec['none'] -eq $false -and $lkRec['since'] -eq $hydStart -and $lkRec['until'] -eq ($hydStart + 3 * 86400000) -and $lkRec['now'] -ge $lkNow -and $lkRec['now'] -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -and
            @($lkRec.Keys | Where-Object { @('accounts', 'profile', 'sessions', 'none', 'ledger', 'count', 'waiting', 'now', 'until', 'judged', 'since', 'loadoutFrom', 'timeline', 'boosters') -notcontains $_ }).Count -eq 0 -and $lkRec['loadoutFrom'] -is [long] -and $lkRec['loadoutFrom'] -eq 0 -and
            @($lkRec.Values | Where-Object { $_ -is [string] }).Count -eq 6 -and @($lkRec.Values | Where-Object { $_ -is [string] -and $_ -notmatch '^[A-Za-z0-9+/]{43}=$' }).Count -eq 0 -and @($lkRec['waiting']).Count -eq 0 -and $null -eq (& $lkRecordOf $lkB) }

        # What the ledger takes from a session file, and what it does not.
        $lkMark = { param($s) & (& $lkModule) { param($one) Get-PantheonEeSessionMark -Session $one } $s }
        $lkM0 = & $lkMark ($lkSessionText | ConvertFrom-Json)
        $lkTurned = $lkSessionText | ConvertFrom-Json; $lkTurned.missions = @($lkTurned.missions[1], $lkTurned.missions[0])
        Test-Check 'Ledger kept: a session''s mark is of what the ledger takes from it (the name, the start, each mission and their order), not of the rest (when the log was read, what is outside its missions)' {
            $inMissions = $lkSessionText.IndexOf('"missions":['); $first = $lkSessionText.IndexOf('"creditsReward":9000'); $second = $lkSessionText.IndexOf('"creditsReward":9000', $inMissions)
            $first -gt 0 -and $first -lt $inMissions -and $second -gt $inMissions -and $lkM0 -match '^[A-Za-z0-9+/]{43}=$' -and
            (& $lkMark ($lkSessionText.Replace('"readAt":', '"readAt":1') | ConvertFrom-Json)) -ceq $lkM0 -and
            (& $lkMark (($lkSessionText.Substring(0, $first) + '"creditsReward":9001' + $lkSessionText.Substring($first + 20)) | ConvertFrom-Json)) -ceq $lkM0 -and
            (& $lkMark (($lkSessionText.Substring(0, $second) + '"creditsReward":9001' + $lkSessionText.Substring($second + 20)) | ConvertFrom-Json)) -cne $lkM0 -and
            (& $lkMark ($lkSessionText.Replace('"displayName":"MadeUpTenno"', '"displayName":"MadeUpTennp"') | ConvertFrom-Json)) -cne $lkM0 -and
            (& $lkMark ($lkSessionText.Replace(('"startedAt":' + [string]$lkStart), ('"startedAt":' + [string]($lkStart + 1))) | ConvertFrom-Json)) -cne $lkM0 -and
            (& $lkMark $lkTurned) -cne $lkM0 -and (& $lkMark $null) -ceq 'none' }

        $lkR6 = & $lkRound { param($set) & $lkEdit (& $lkSessionOf $set) '"readAt":' '"readAt":1' } -Fresh
        $lkR7 = & $lkRound { param($set) & $lkEdit (& $lkSessionOf $set) '"creditsReward":9000' '"creditsReward":9001' } -Fresh
        Test-Check 'Ledger kept: the running session''s file written again with the same missions (another reading time, a change outside its missions) is still answered from the record' {
            $lkR6.same -and $lkR6.did -eq 'kept' -and $lkR7.same -and $lkR7.did -eq 'kept' -and $lkR7.count -eq 2 -and $lkR7.text -ceq $lkR1.text }
        $lkR8 = & $lkRound { param($set) & $lkEdit (& $lkSessionOf $set) '"creditsReward":9000' '"creditsReward":9001' '"missions":[' } -Fresh
        $lkR9 = & $lkSettle
        Test-Check 'Ledger kept guard, the sessions: a mission that changed is worked out again and written, the same as the old way writes it; two calls later the answer is kept again' {
            $lkR8.same -and $lkR8.did -eq 'whole' -and $lkR8.why -eq 'the sessions' -and $lkR8.text -match '"creditsReward":9001' -and $lkR8.text -cne $lkR1.text -and $lkR9.same -and $lkR9.did -eq 'kept' -and $lkR9.text -ceq $lkR8.text }
        $lkStamp = Get-PantheonFileStamp -Path (& $lkSessionOf $lkA)
        $lkR10 = & $lkRound { param($set) $p = & $lkSessionOf $set; $at = (Get-Item -LiteralPath $p).LastWriteTimeUtc; & $lkEdit $p '"creditsReward":9001' '"creditsReward":9002' '"missions":['; (Get-Item -LiteralPath $p).LastWriteTimeUtc = $at } -Fresh
        Test-Check 'Ledger kept guard, the sessions by their bytes: a session file changed in place, with the same size and the same time of writing, is worked out again' {
            $lkStamp -ceq (Get-PantheonFileStamp -Path (& $lkSessionOf $lkA)) -and $lkR10.same -and $lkR10.did -eq 'whole' -and $lkR10.why -eq 'the sessions' -and $lkR10.text -match '"creditsReward":9002' }
        [void](& $lkSettle)
        $lkR11 = & $lkRound { param($set) & $lkEdit (& $lkLedgerOf $set) '"windowMissions":1' '"windowMissions":7' }
        Test-Check 'Ledger kept guard, the ledger''s lines: a stored line that was changed is worked out again (the old way puts it right, and so does the new)' {
            $lkR11.same -and $lkR11.did -eq 'whole' -and $lkR11.why -eq 'the ledger''s lines' -and $lkR11.text -notmatch '"windowMissions":7' }
        [void](& $lkSettle)
        $lkHistory = { param($set) @(Get-ChildItem -LiteralPath (Join-Path (& $lkAccountDir $set) 'history') -Filter '*.json' | Sort-Object { [long]$_.BaseName }) }
        $lkBefore = & $lkLedgers $lkA
        $lkR12 = & $lkRound { param($set) $f = @(& $lkHistory $set)[-1]; Copy-Item -LiteralPath $f.FullName -Destination (Join-Path $f.DirectoryName ([string]([long]$f.BaseName + 1) + '.json')) }
        $lkR13 = & $lkSettle
        $lkR14 = & $lkRound { param($set) foreach ($f in @(@(& $lkHistory $set) | Select-Object -Last 2)) { Remove-Item -LiteralPath $f.FullName -Force } }
        $lkR15 = & $lkSettle
        Test-Check 'Ledger kept guard, the snapshots: one inventory snapshot more (nothing to write) and the newest ones gone (a mission loses its gains) are both worked out again' {
            $lkR12.same -and $lkR12.did -eq 'whole' -and $lkR12.why -eq 'the snapshots' -and $lkR12.text -ceq $lkBefore -and $lkR13.same -and $lkR13.did -eq 'kept' -and
            $lkR14.same -and $lkR14.did -eq 'whole' -and $lkR14.why -eq 'the snapshots' -and $lkR14.text -match '"confidence":"no-snapshot"' -and $lkR15.same -and $lkR15.did -eq 'kept' }
        $lkSpan = { param([string]$Kind) '{"source":"own","type":"' + $Kind + '","value":2,"since":' + [string]($lkStart - 3600000) + ',"to":' + [string]($lkNow + 86400000) + '}' }
        $lkR16 = & $lkRound { param($set) & $lkBoosters $set (& $lkSpan 'credit') }
        Test-Check 'Ledger kept guard, the booster log: a booster that covers the missions, put into the log, is worked out again and written' {
            $lkR16.same -and $lkR16.did -eq 'whole' -and $lkR16.why -eq 'the booster log' -and $lkR16.text -match '"type":"credit"' }
        [void](& $lkSettle)
        $lkR17 = & $lkRound { param($set) [IO.File]::WriteAllText((Join-Path $set.ConfigRoot 'settings.json'), ('{"boosters":[{"kind":"affinity","from":' + [string]($lkStart - 3600000) + ',"to":' + [string]($lkNow + 86400000) + '}]}'), $lkUtf8) }
        Test-Check 'Ledger kept: the booster step is run before a record is believed: a booster entered by hand in the settings reaches the log and the missions in the same call' {
            $lkR17.same -and $lkR17.did -eq 'whole' -and $lkR17.why -eq 'the booster log' -and $lkR17.text -match '"type":"affinity"' -and [IO.File]::ReadAllText((Join-Path (& $lkAccountDir $lkA) 'boosters.json'), $lkUtf8) -ceq [IO.File]::ReadAllText((Join-Path (& $lkAccountDir $lkB) 'boosters.json'), $lkUtf8) }
        [void](& $lkSettle)
        $lkBefore = & $lkLedgers $lkA
        $lkR18 = & $lkRound { param($set) $p = Join-Path $set.DataRoot 'accounts\accounts.json'; [IO.File]::WriteAllText($p, ([IO.File]::ReadAllText($p, $lkUtf8) + ' '), $lkUtf8) }
        Test-Check 'Ledger kept guard, the list of accounts: accounts.json written again with other bytes is worked out again (nothing to write)' {
            $lkR18.same -and $lkR18.did -eq 'whole' -and $lkR18.why -eq 'the list of accounts' -and $lkR18.text -ceq $lkBefore }
        [void](& $lkSettle)
        $lkProfile = { param($set, [string]$Name, [string]$Key = $lkKey) [IO.File]::WriteAllText((Join-Path (& $lkAccountDir $set $Key) 'source-de-profile.json'), ('{"displayName":"' + $Name + '"}'), $lkUtf8) }
        $lkR19 = & $lkRound { param($set) & $lkProfile $set 'MadeUpTenno' }
        $lkR20 = & $lkSettle
        $lkR21 = & $lkRound { param($set) & $lkProfile $set 'AnotherTenno' }
        $lkR22 = & $lkRound
        $lkR23 = & $lkRound { param($set) & $lkProfile $set 'MadeUpTenno' }
        Test-Check 'Ledger kept guard, the file the name comes from: a profile that appears is worked out again; with another name the account has no session (nothing counted, the ledger left alone), and that answer is kept too' {
            $lkR19.same -and $lkR19.did -eq 'whole' -and $lkR19.why -eq 'the file the name comes from' -and $lkR19.count -eq 2 -and $lkR20.same -and $lkR20.did -eq 'kept' -and
            $lkR21.same -and $lkR21.did -eq 'whole' -and $lkR21.why -eq 'the file the name comes from' -and $lkR21.count -eq 0 -and $lkR21.text -ceq $lkR20.text -and
            $lkR22.same -and $lkR22.did -eq 'kept' -and $lkR22.count -eq 0 -and $lkR23.same -and $lkR23.did -eq 'whole' -and $lkR23.why -eq 'the file the name comes from' -and $lkR23.count -eq 2 }
        [void](& $lkSettle)
        & $lkForge { param($rec) $rec['until'] = [long]$rec['now'] - 1 }
        $lkR24 = & $lkRound; $lkR25 = & $lkSettle
        & $lkForge { param($rec) $rec['now'] = [long]$lkNow + 86400000 }
        $lkR26 = & $lkRound; $lkR27 = & $lkSettle
        Test-Check 'Ledger kept guard, the clock: a record whose time is up (a mission has left the ones judged again), and one from a clock that was since moved back, are not believed' {
            $lkR24.same -and $lkR24.did -eq 'whole' -and $lkR24.why -eq 'the clock' -and $lkR25.same -and $lkR25.did -eq 'kept' -and $lkR26.same -and $lkR26.did -eq 'whole' -and $lkR26.why -eq 'the clock' -and $lkR27.same -and $lkR27.did -eq 'kept' }
        # The reckoning of that moment against the filter itself, on made-up missions: two old ones (out), one two days
        # old, one ten days old that waits for its snapshot, one that was never judged.
        $lkJudge = {
            param([long]$At, [switch]$OldOnly)
            $day = [long]86400000
            $one = { param([long]$Began, $Conf) $o = [pscustomobject]@{ id = ('made-up-' + $Began); startedAt = $Began; endedAt = $Began + 600000; outcomeAt = $Began + 590000; used = @() }; if ($Conf) { $o | Add-Member -NotePropertyName confidence -NotePropertyValue $Conf }; $o }
            $ms = @((& $one ($lkNow - 5 * $day) 'full'), (& $one ($lkNow - 40 * $day) 'no-snapshot'))
            if (-not $OldOnly) { $ms += @((& $one ($lkNow - 2 * $day) 'full'), (& $one ($lkNow - 10 * $day) 'no-snapshot'), (& $one ($lkNow - 100 * $day) $null)) }
            $told = @{ timeline = (New-Object System.Collections.ArrayList); boosters = (New-Object System.Collections.ArrayList) }
            Set-PantheonMissionAttribution -Settings $lkA -Key $lkKey -Missions $ms -NowMs $At -Kept $told
            $told
        }
        Test-Check 'Ledger kept: the moment a record is good until is the last one with the same missions judged again (3 days after a start, 30 for a mission that waits for its snapshot): one millisecond later one mission fewer is judged' {
            $j0 = & $lkJudge $lkNow
            if ($j0['until'] -ne ($lkNow + 86400000)) { throw 'the moment told is not a day from now, when the two days old mission turns three' }
            $j1 = & $lkJudge ([long]$j0['until']); $j2 = & $lkJudge ([long]$j0['until'] + 1); $j3 = & $lkJudge $lkNow -OldOnly
            $j0['judged'] -eq 3 -and $j0['now'] -eq $lkNow -and $j1['judged'] -eq 3 -and $j1['until'] -eq $j0['until'] -and
            $j2['judged'] -eq 2 -and $j2['until'] -eq ($lkNow + 20 * 86400000) -and $j3['judged'] -eq 0 -and $j3['until'] -eq [long]::MaxValue }

        $lkInvasion = '5f00000000000000000000aa'
        $lkWorld = {
            param($set, [string]$Id)
            $dir = Join-Path $set.DataRoot 'cache'; New-Item -ItemType Directory -Path $dir -Force | Out-Null
            [IO.File]::WriteAllText((Join-Path $dir 'worldstate.json'), ('{"Invasions":[{"_id":{"$oid":"' + $Id + '"},"Node":"SolNode1","AttackerReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/MiscItems/MadeUpThing","ItemCount":3}]},"DefenderReward":{"countedItems":[]}}]}'), $lkUtf8)
        }
        $lkR28 = & $lkRound { param($set) & $lkEdit (& $lkSessionOf $set) '"invasion":null' ('"invasion":{"id":"' + $lkInvasion + '","side":"attacker","reward":null}') '"missions":[' }
        $lkR29 = & $lkSettle
        $lkWaitingOf = { $r = & $lkRecordOf $lkA; if ($r) { @($r['waiting']).Count } else { -1 } }
        $lkWaiting = & $lkWaitingOf
        $lkR30 = & $lkRound { param($set) & $lkWorld $set '5f00000000000000000000bb' }
        # An error met in the asking: with a world state that cannot be taken apart nothing says whether the reward is
        # there. The record is not believed, and the whole way, which meets the same error, makes none.
        $lkAsk1 = & $lkRound { param($set) [IO.File]::WriteAllText((Join-Path $set.DataRoot 'cache\worldstate.json'), '{ "Invasions": [', $lkUtf8) }
        $lkAsk2 = & $lkRound
        $lkAsk3 = & $lkRound { param($set) & $lkWorld $set '5f00000000000000000000bb' }
        $lkAsk4 = & $lkSettle
        $lkWaitingAgain = & $lkWaitingOf
        Test-Check 'Ledger kept guard, an error in the asking: with a world state that cannot be taken apart a record that waits for an invasion''s reward is not believed and none is made (every call works the account out); one is made again when the world state can be read' {
            $lkAsk1.same -and $lkAsk1.did -eq 'whole' -and $lkAsk1.why -eq 'an error on the way' -and $lkAsk2.same -and $lkAsk2.did -eq 'whole' -and $lkAsk2.why -eq 'no record' -and
            $lkAsk3.same -and $lkAsk3.did -eq 'whole' -and $lkAsk3.why -eq 'no record' -and $lkAsk4.same -and $lkAsk4.did -eq 'kept' -and $lkWaitingAgain -eq 1 -and $lkAsk4.text -ceq $lkR30.text }
        $lkR31 = & $lkRound { param($set) & $lkWorld $set $lkInvasion }
        # the two ledgers now differ in the moment the reward was read, which is the clock's: B gets A's file
        $lkMask = { param([string]$t) $t -replace '"readAt":\d+', '"readAt":0' }
        $lkR31Same = ((& $lkMask $lkR31.text) -ceq (& $lkMask $lkR31.other))
        [IO.File]::Copy((& $lkLedgerOf $lkA), (& $lkLedgerOf $lkB), $true)
        $lkR32 = & $lkSettle
        Test-Check 'Ledger kept guard, an invasion''s reward: a mission that waits for its reward keeps the record while the world state holds none for it, and is worked out again the moment it does' {
            $lkR28.same -and $lkR28.did -eq 'whole' -and $lkR28.why -eq 'the sessions' -and $lkR28.text -match '"side":"attacker","reward":null' -and $lkR29.same -and $lkR29.did -eq 'kept' -and $lkWaiting -eq 1 -and
            $lkR30.same -and $lkR30.did -eq 'kept' -and $lkR31.did -eq 'whole' -and $lkR31.why -eq 'an invasion''s reward' -and $lkR31.text -match '"itemType":"/Lotus/Types/Items/MiscItems/MadeUpThing","count":3' -and $lkR31Same -and
            $lkR32.same -and $lkR32.did -eq 'kept' -and (& $lkWaitingOf) -eq 0 }

        $lkBroken = { param($set) Join-Path (& $lkSessionDir $set) ([string]($lkStart + 1000) + '.json') }
        $lkR33 = & $lkRound { param($set) [IO.File]::WriteAllText((& $lkBroken $set), '{ "displayName": ', $lkUtf8) }
        $lkR34 = & $lkRound; $lkR35 = & $lkRound
        $lkR36 = & $lkRound { param($set) Remove-Item -LiteralPath (& $lkBroken $set) -Force }
        $lkR37 = & $lkSettle
        Test-Check 'Ledger kept guard, an error on the way: while a session file cannot be taken apart no record is made (every call works the account out); one is made again when the file is gone' {
            $lkR33.same -and $lkR33.did -eq 'whole' -and $lkR33.why -eq 'the sessions' -and $lkR34.same -and $lkR34.did -eq 'whole' -and $lkR34.why -eq 'no record' -and $lkR35.same -and $lkR35.did -eq 'whole' -and $lkR35.why -eq 'no record' -and
            $lkR36.same -and $lkR36.did -eq 'whole' -and $lkR37.same -and $lkR37.did -eq 'kept' }

        # A second account (made by hand: its line in the list, its name, a session of its own an hour earlier).
        $lkKey2 = '0123456789abcdef' * 4
        $lkSecond = {
            param($set)
            $p = Join-Path $set.DataRoot 'accounts\accounts.json'
            $doc = [IO.File]::ReadAllText($p, $lkUtf8) | ConvertFrom-Json
            $doc.accounts = @($doc.accounts) + [pscustomobject]@{ key = $lkKey2 }
            [IO.File]::WriteAllText($p, ($doc | ConvertTo-Json -Depth 4), $lkUtf8)
            New-Item -ItemType Directory -Path (& $lkAccountDir $set $lkKey2) -Force | Out-Null
            & $lkProfile $set 'SecondTenno' $lkKey2
            [IO.File]::WriteAllText((Join-Path (& $lkSessionDir $set) ([string]($lkStart - 3600000) + '.json')), (& $lkMove ($lkSessionText.Replace('MadeUpTenno', 'SecondTenno')) $lkStart (-3600000)), $lkUtf8)
        }
        $lkR38 = & $lkRound $lkSecond
        $lkR39 = & $lkSettle
        $lkR40 = & $lkRound { param($set) & $lkEdit (& $lkLedgerOf $set $lkKey2) '"squadMax":2' '"squadMax":3' }
        Test-Check 'Ledger kept, several accounts: each has its own record; a change to one account''s ledger has only that account worked out again, and the count is of both' {
            $lkR38.same -and $lkR38.did -eq 'whole,whole' -and $lkR38.count -eq 4 -and $lkR39.same -and $lkR39.did -eq 'kept,kept' -and $lkR39.count -eq 4 -and
            $lkR40.same -and $lkR40.did -eq 'kept,whole' -and $lkR40.why -eq 'the ledger''s lines' -and $lkR40.count -eq 4 -and $lkR40.text -notmatch '"squadMax":3' }
        [void](& $lkSettle)

        $lkWorldText = & (& $lkModule) { $c = New-PantheonLedgerCall; if ($c) { [string]$c['world'] } else { '' } }
        $lkSha = [System.Security.Cryptography.SHA256]::Create()
        $lkWorldWant = (@('Pantheon.EeLog.psm1', 'Pantheon.Account.psm1') | ForEach-Object { [Convert]::ToBase64String($lkSha.ComputeHash([IO.File]::ReadAllBytes((Join-Path $repoRoot ('helper\' + $_))))) }) -join '|'
        $lkSha.Dispose()
        $lkOther = & $lkStore
        if ($lkOther) { $lkOther = $lkOther.Clone(); $lkOther['world'] = 'another code'; [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $lkOther) }
        $lkR41 = & $lkRound; $lkR42 = & $lkSettle
        Test-Check 'Ledger kept guard, the code: records are of the bytes of the two module files, the culture and how errors are met; records made by another code are not believed' {
            $lkWorldText.StartsWith($lkWorldWant + '|' + [Globalization.CultureInfo]::CurrentCulture.Name + '|') -and $lkWorldText.Split('|').Count -eq 4 -and
            $lkR41.same -and $lkR41.did -eq 'whole,whole' -and $lkR41.why -eq 'no record' -and $lkR42.same -and $lkR42.did -eq 'kept,kept' }

        $lkRecBefore = & $lkRecordOf $lkA
        $lkWholeCount = Update-PantheonMissionLedger -Settings $lkA -Whole
        $lkWholeLast = & $lkLast
        $lkWholeKept = [object]::ReferenceEquals($lkRecBefore, (& $lkRecordOf $lkA))
        [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $null)
        [void](Update-PantheonMissionLedger -Settings $lkA -Whole); [void](Update-PantheonMissionLedger -Settings $lkA -Whole)
        Test-Check 'Ledger kept: -Whole is the old way: it uses no record, tells nothing of one and leaves none' { $lkWholeCount -eq 4 -and $null -eq $lkWholeLast -and $null -ne $lkRecBefore -and $lkWholeKept -and $null -eq (& $lkRecordOf $lkA) }
        [void](& $lkSettle)
    } finally { $eeBothWays.Remove('ledgerSkip') }
    # As everywhere else in this run: a kept answer is not used but compared with what the whole way then finds.
    $lkCounts = {
        [System.Threading.Monitor]::Enter($eeBothWays)
        try { @([int]$eeBothWays['ledgerCompared'], @($eeBothWays['different'] | Where-Object { [string]$_ -like 'the mission ledger:*' }).Count) } finally { [System.Threading.Monitor]::Exit($eeBothWays) }
    }
    $lkC0 = & $lkCounts
    $lkR43 = & $lkRound
    $lkC1 = & $lkCounts
    & $lkForge { param($rec) $rec['count'] = [int]$rec['count'] + 1 }
    $lkR44 = & $lkRound
    $lkC2 = & $lkCounts
    # the difference made on purpose is taken out again: the last checks of the run want none
    [System.Threading.Monitor]::Enter($eeBothWays)
    try { $eeBothWays['different'].Remove('the mission ledger: the kept answer said 3 missions, the whole way 2') } finally { [System.Threading.Monitor]::Exit($eeBothWays) }
    $lkC3 = & $lkCounts
    Test-Check 'Ledger kept, as in the rest of this run: a kept answer is not used but compared with what the whole way finds (the same); a record made wrong on purpose is caught' {
        $lkR43.same -and $lkR43.did -eq 'whole,whole' -and $lkC1[0] -ge ($lkC0[0] + 2) -and $lkC1[1] -eq $lkC0[1] -and $lkR44.same -and $lkC2[0] -ge ($lkC1[0] + 2) -and $lkC2[1] -eq ($lkC0[1] + 1) -and $lkC3[1] -eq $lkC0[1] }
    # --- (2026-12-15) The ledger's file: replaced in one step, never taken for missing while it is there ---
    # (Read-PantheonMissionLedgerLines and Save-PantheonMissionLedgerText in Pantheon.EeLog.) That a reader finds the
    # old ledger or the new one at every moment of a save cannot be shown by one look and is not tried here; it was
    # tried apart, a reader looking as fast as it could through 400 saves. These checks are of the rest: the bytes
    # written, nothing left beside the ledger, and what happens while something holds it. The tries are made short
    # where a hold is meant to outlast them.
    $lfTries = { param([int]$Count, [int]$WaitMs) & (& $lkModule) { param($c, $w) $script:EeLedgerTries = $c; $script:EeLedgerWaitMs = $w } $Count $WaitMs }
    $lfSave = { param([string]$Path, [string]$Text) & (& $lkModule) { param($p, $t) Save-PantheonMissionLedgerText -Path $p -Text $t } $Path $Text }
    $lfRead = { param([string]$Path) & (& $lkModule) { param($p) Read-PantheonMissionLedgerLines -Path $p } $Path }
    $lfBytes = { param([string]$Path) [Convert]::ToBase64String([IO.File]::ReadAllBytes($Path)) }
    $lfBeside = { param([string]$Path) @(Get-ChildItem -LiteralPath (Split-Path $Path) -File | Where-Object { $_.Name -ne (Split-Path $Path -Leaf) }).Count }
    $lfParts = { param([string]$Path) @(Get-ChildItem -LiteralPath (Split-Path $Path) -File -Filter '*.part').Count }
    $lfHoldAs = { param([string]$Path, [string]$Share) New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]$Share)) }
    $lfPath = Join-Path $scratch 'lf-files\deeper\missions.jsonl'
    $lfAccent = [string]('"caf\u00e9"' | ConvertFrom-Json)
    $lfText1 = '{"id":"made-up-1","n":"' + $lfAccent + '"}' + "`n"; $lfText2 = $lfText1 + '{"id":"made-up-2"}' + "`n"
    $lfNone = & $lfRead $lfPath
    & $lfSave $lfPath $lfText1; $lfFirst = & $lfBytes $lfPath
    & $lfSave $lfPath $lfText2; $lfSecond = & $lfBytes $lfPath
    $lfLines = & $lfRead $lfPath
    Test-Check 'Ledger file: a save makes the ledger where there was none (its folder too) and takes the place of one that is there: the very bytes of the text (UTF-8, no mark before it), nothing left beside it; it is read back as its lines; where no file is, that is "no ledger" and no error' {
        $null -eq $lfNone -and $lfFirst -ceq [Convert]::ToBase64String($lkUtf8.GetBytes($lfText1)) -and $lfSecond -ceq [Convert]::ToBase64String($lkUtf8.GetBytes($lfText2)) -and (& $lfBeside $lfPath) -eq 0 -and
        @($lfLines).Count -eq 2 -and $lfLines[0] -ceq $lfText1.TrimEnd("`n") -and $lfLines[1] -ceq '{"id":"made-up-2"}' }
    # Windows PowerShell 5.1 compiles a function in the background once it has run 32 times, and a compiled try
    # gives a failure that belongs to its third catch clause to the second (the code rule after these checks).
    # The reader is used often here, so that the checks with a held ledger below ask the compiled reader whatever
    # ran before them: written with three catch clauses it took a held ledger for "no ledger" only then.
    foreach ($lfTurn in 1..40) { [void](& $lfRead $lfPath) }
    # held as a reader holds it: others may read it, nobody may put another file in its place
    & $lfTries 3 20
    $lfSaid = ''; $lfHold = & $lfHoldAs $lfPath 'Read'
    try { try { & $lfSave $lfPath $lfText1 } catch { $lfSaid = [string]$_.Exception.Message } } finally { $lfHold.Dispose() }
    $lfHeld = @((& $lfBytes $lfPath), (& $lfBeside $lfPath))
    & $lfSave $lfPath $lfText1
    Test-Check 'Ledger file: while a reader holds the ledger a save cannot take its place: it says so, the ledger is as it was to the byte and nothing is left beside it; when the reader has let go the same save goes through' {
        $lfSaid -match 'could not be written' -and $lfHeld[0] -ceq $lfSecond -and $lfHeld[1] -eq 0 -and (& $lfBytes $lfPath) -ceq $lfFirst -and (& $lfBeside $lfPath) -eq 0 }
    # the reader lets go after three tenths of a second (from another thread); the save has ten seconds of tries
    & $lfTries 200 50
    $lfHold = & $lfHoldAs $lfPath 'Read'
    $lfShell = [powershell]::Create(); [void]$lfShell.AddScript('param($held) Start-Sleep -Milliseconds 300; $held.Dispose()').AddArgument($lfHold)
    $lfSaid = ''; $lfSw = [System.Diagnostics.Stopwatch]::StartNew(); $lfGo = $lfShell.BeginInvoke()
    try { & $lfSave $lfPath $lfText2 } catch { $lfSaid = [string]$_.Exception.Message }
    $lfSw.Stop(); try { [void]$lfShell.EndInvoke($lfGo) } catch { }; $lfShell.Dispose(); try { $lfHold.Dispose() } catch { }
    Test-Check 'Ledger file: a save that finds the ledger held by a reader waits for the reader to let go (three tenths of a second here) and then goes through' {
        $lfSaid -eq '' -and $lfSw.ElapsedMilliseconds -ge 200 -and (& $lfBytes $lfPath) -ceq $lfSecond -and (& $lfBeside $lfPath) -eq 0 }

    # As a player's ledger does, the made-up one now gets missions that no kept session tells of: a second session of
    # the same account two hours earlier is written into the ledger, and its file then taken away.
    & $lfTries 40 50
    $lfOlderStart = [long]$lkStart - 7200000
    $lfOlderOf = { param($set) Join-Path (& $lkSessionDir $set) ([string]$lfOlderStart + '.json') }
    $lfOlderIds = { param([string]$Text) ([regex]::Matches($Text, ('"id":"' + [string]$lfOlderStart + '-'))).Count }
    $lfR1 = & $lkRound { param($set) [IO.File]::WriteAllText((& $lfOlderOf $set), (& $lkMove $lkSessionText $lkStart (-7200000)), $lkUtf8) }
    $lfR2 = & $lkRound { param($set) Remove-Item -LiteralPath (& $lfOlderOf $set) -Force }
    [void](& $lkSettle)
    Test-Check 'Ledger file: missions whose session is no longer kept stay in the ledger (a second session written into it, its file then taken away): they are what there is to lose' {
        $lfR1.same -and $lfR1.count -eq 6 -and (& $lfOlderIds $lfR1.text) -eq 2 -and $lfR2.same -and $lfR2.count -eq 6 -and (& $lfOlderIds $lfR2.text) -eq 2 }
    # held so that nobody else can read it
    & $lfTries 3 20
    $lfLedger = & $lkLedgerOf $lkA
    $lfBefore = & $lfBytes $lfLedger
    $lfSaid = ''; $lfSaidPage = ''; $lfHold = & $lfHoldAs $lfLedger 'None'
    try {
        try { [void](Update-PantheonMissionLedger -Settings $lkA) } catch { $lfSaid = [string]$_.Exception.Message }
        try { [void](Get-PantheonMissions -Settings $lkA -Key $lkKey) } catch { $lfSaidPage = [string]$_.Exception.Message }
    } finally { $lfHold.Dispose() }
    $lfAfter = @((& $lfBytes $lfLedger), (& $lfParts $lfLedger))
    $lfR3 = & $lkRound
    Test-Check 'Ledger file: a ledger that is there and cannot be read is not "no ledger": the step stops and says so, the ledger keeps every byte and nothing is written beside it; the page''s reading says so too; afterwards both go on as before, the missions without a session still there' {
        $lfSaid -match 'could not be read' -and $lfSaidPage -match 'could not be read' -and $lfAfter[0] -ceq $lfBefore -and $lfAfter[1] -eq 0 -and
        $lfR3.same -and $lfR3.count -eq 6 -and (& $lfOlderIds $lfR3.text) -eq 2 -and @(Get-PantheonMissions -Settings $lkA -Key $lkKey).Count -eq 4 }
    # a changed mission to write, and a reader holding the ledger
    $lfBefore = & $lfBytes $lfLedger
    foreach ($set in $lkA, $lkB) { & $lkEdit (& $lkSessionOf $set) '"creditsReward":9002' '"creditsReward":9003' '"missions":[' }
    $lfSaid = ''; $lfHold = & $lfHoldAs $lfLedger 'Read'
    try { try { [void](Update-PantheonMissionLedger -Settings $lkA) } catch { $lfSaid = [string]$_.Exception.Message } } finally { $lfHold.Dispose() }
    $lfAfter = @((& $lfBytes $lfLedger), (& $lfParts $lfLedger))
    & $lfTries 40 50
    $lfR4 = & $lkRound; $lfR5 = & $lkSettle
    Test-Check 'Ledger file: a changed mission that cannot be written because a reader holds the ledger: the step says so, the ledger is as it was and nothing is beside it; the next call writes it, the same as the old way writes it' {
        $lfSaid -match 'could not be written' -and $lfAfter[0] -ceq $lfBefore -and $lfAfter[1] -eq 0 -and $lfR4.same -and $lfR4.text -match '"creditsReward":9003' -and $lfR4.count -eq 6 -and (& $lfOlderIds $lfR4.text) -eq 2 -and $lfR5.same }
    Test-Check 'Ledger file: after all the writing in these checks no ".part" file is left in either made-up data folder' {
        @(Get-ChildItem -LiteralPath $lkA.DataRoot, $lkB.DataRoot -Recurse -File -Filter '*.part').Count -eq 0 }

    # --- (2026-12-15) The ledger lets one kind of row go: a hub's stay that was kept as a drive on the Ringway ---
    # Up to parser 20 a stay in a hub took a drive's type and was kept as a mission. Read again, its session no
    # longer lists it, and it begins exactly where the session's stay in that hub begins: such a row is dropped.
    # Every other row a session no longer lists stays, flagged, as before. Two folders with the made-up data of
    # the checks above (one account; one session with a stay in a hub between two missions). Rows are added to both
    # ledgers by hand, then the new way writes the one and the old way (-Whole) the other.
    foreach ($hsFolder in 'hs-a', 'hs-b') { Copy-Item -LiteralPath (Join-Path $scratch 'lk-base') -Destination (Join-Path $scratch $hsFolder) -Recurse }
    $hsA = & $lkSettingsOf 'hs-a'; $hsB = & $lkSettingsOf 'hs-b'
    $hsLinesOf = { param($set) @([IO.File]::ReadAllText((& $lkLedgerOf $set), $lkUtf8) -split "`n" | Where-Object { $_.Trim() }) }
    $hsRound = {
        param([scriptblock]$Change = $null)
        if ($Change) { foreach ($set in $hsA, $hsB) { & $Change $set } }
        $countA = Update-PantheonMissionLedger -Settings $hsA
        $countB = Update-PantheonMissionLedger -Settings $hsB -Whole
        $textA = & $lkLedgers $hsA; $textB = & $lkLedgers $hsB
        $hsById = @{}; foreach ($hsLine in @(& $hsLinesOf $hsA)) { $hsRow = $hsLine | ConvertFrom-Json; $hsById[[string]$hsRow.id] = $hsRow }
        [pscustomobject]@{ same = ($textA -ceq $textB -and $countA -eq $countB); count = $countA; text = $textA; rows = $hsById }
    }
    $hs0 = & $hsRound
    $hsTemplate = [string]@(& $hsLinesOf $hsA)[0]
    $hsSession = [IO.File]::ReadAllText((& $lkSessionOf $hsA), $lkUtf8) | ConvertFrom-Json
    $hsHubAt = [long]@($hsSession.activities | Where-Object { $_.kind -eq 'hub' })[0].startedAt
    $hsShipAt = [long]@($hsSession.activities | Where-Object { $_.kind -eq 'orbiter' -and [long]$_.startedAt -gt ([long]$lkStart + 100000) })[0].startedAt
    $hsGone = [long]$lkStart - 7200000   # the start of a session that is not kept
    # a row as the ledger holds one, made from a real row of this ledger: its session, its start and its type set
    $hsMade = {
        param([long]$hsOf, [long]$hsAt, [string]$hsType)
        $hsNew = $hsTemplate | ConvertFrom-Json
        $hsNew.id = [string]$hsOf + '-' + [string]$hsAt; $hsNew.sessionStartedAt = $hsOf; $hsNew.startedAt = $hsAt; $hsNew.endedAt = $hsAt + 60000; $hsNew.durationMs = 60000
        $hsNew.missionType = $hsType; $hsNew.name = 'Made Up Road'; $hsNew.node = 'TestNode99'; $hsNew.outcome = $null; $hsNew.creditsReward = $null
        $hsNew | ConvertTo-Json -Depth 8 -Compress
    }
    $hsAdd = { param($set, [string[]]$hsNewLines) [IO.File]::AppendAllText((& $lkLedgerOf $set), (($hsNewLines -join "`n") + "`n"), $lkUtf8) }
    $hsStay = [string]$lkStart + '-' + [string]$hsHubAt              # the hub's stay, kept as a drive
    $hsShip = [string]$lkStart + '-' + [string]$hsShipAt             # a drive's row that begins where a stay on the ship begins
    $hsInside = [string]$lkStart + '-' + [string]($hsHubAt + 1000)   # one that begins a second into the hub's stay
    $hsLost = [string]$hsGone + '-' + [string]($hsGone + 810000)     # one whose session is no longer kept
    # 1: four Ringway rows no session lists. 2: a row of another type where the hub's stay begins. 3: that row as
    # round 2 left it, flagged, with the Ringway's type: a line added for its id (the later line of an id is the one
    # read); were the row not there, a made one, so that no fault stops the suite here. 4: nothing is changed.
    $hs1 = & $hsRound { param($set) & $hsAdd $set @((& $hsMade $lkStart $hsHubAt 'MT_HIGHWAY'), (& $hsMade $lkStart $hsShipAt 'MT_HIGHWAY'), (& $hsMade $lkStart ($hsHubAt + 1000) 'MT_HIGHWAY'), (& $hsMade $hsGone ($hsGone + 810000) 'MT_HIGHWAY')) }
    $hs2 = & $hsRound { param($set) & $hsAdd $set @((& $hsMade $lkStart $hsHubAt 'MT_SURVIVAL')) }
    $hsAgain = & $hsMade $lkStart $hsHubAt 'MT_HIGHWAY'
    if ($hs2.rows.ContainsKey($hsStay)) { $hsCopy = ($hs2.rows[$hsStay] | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json; $hsCopy.missionType = 'MT_HIGHWAY'; $hsAgain = $hsCopy | ConvertTo-Json -Depth 8 -Compress }
    $hs3 = & $hsRound { param($set) & $hsAdd $set @($hsAgain) }
    $hs4 = & $hsRound
    $hsFlagged = { param($hsGot, [string]$hsId) $hsRow = $hsGot.rows[$hsId]; [bool]($hsRow -and @(@($hsRow.checks) | Where-Object { $_ -and $_.rule -eq 'orphan' -and $_.action -eq 'doubt' }).Count -eq 1) }
    $hsPlain = { param($hsGot, [string]$hsId) $hsRow = $hsGot.rows[$hsId]; [bool]($hsRow -and @(@($hsRow.checks) | Where-Object { $_ -and $_.rule -eq 'orphan' }).Count -eq 0) }
    $hsOwn = @($hs0.rows.Keys)   # the session's own two missions
    Test-Check 'Ledger (2026-12-15): a Ringway row that its session, read again, no longer lists and that begins exactly where a stay in a hub begins is let go, flagged before or not (up to parser 20 a hub''s stay was kept as a drive); the new way and the old way write the same ledger, and a further call changes nothing' {
        $hs0.same -and $hs0.count -eq 2 -and $hsHubAt -gt $lkStart -and $hsShipAt -gt $lkStart -and $hsShipAt -ne $hsHubAt -and
        $hs1.same -and $hs1.count -eq 5 -and -not $hs1.rows.ContainsKey($hsStay) -and
        $hs2.same -and $hs2.count -eq 6 -and (& $hsFlagged $hs2 $hsStay) -and
        $hsAgain.Contains('"rule":"orphan"') -and $hsAgain.Contains('"missionType":"MT_HIGHWAY"') -and
        $hs3.same -and $hs3.count -eq 5 -and -not $hs3.rows.ContainsKey($hsStay) -and
        $hs4.same -and $hs4.count -eq 5 -and $hs4.text -ceq $hs3.text }
    Test-Check 'Ledger (2026-12-15): every other row a session no longer lists stays, flagged: a Ringway row that begins where a stay on the ship begins, one that begins a second into the hub''s stay, a row of another type where the hub''s stay begins; a Ringway row whose session is no longer kept is left as it is, and the session''s own missions are not touched' {
        (& $hsFlagged $hs1 $hsShip) -and (& $hsFlagged $hs1 $hsInside) -and (& $hsPlain $hs1 $hsLost) -and
        (& $hsFlagged $hs2 $hsStay) -and [string]$hs2.rows[$hsStay].missionType -eq 'MT_SURVIVAL' -and
        (& $hsFlagged $hs4 $hsShip) -and (& $hsFlagged $hs4 $hsInside) -and (& $hsPlain $hs4 $hsLost) -and [string]$hs4.rows[$hsLost].missionType -eq 'MT_HIGHWAY' -and
        $hsOwn.Count -eq 2 -and @($hsOwn | Where-Object { -not (& $hsPlain $hs4 $_) }).Count -eq 0 }
    # --- (2026-12-15) A mission's loadout when its record lies further back than the snapshots read ---
    # A loadout is written into history only when it changed, and a working-out reads the snapshots since its oldest
    # mission plus the one before it. A mission whose loadout record lay further back got no loadout, and one that
    # had it lost it once the missions before it were no longer judged again. The history records here are written
    # by hand, so that their file names (the import's time) lie in the past: three before a mission that is two days
    # old, of which only the oldest recorded a loadout, and one after it.
    $loNow = [long]$lkNow; $loHour = [long]3600000
    $loBegan = $loNow - 48 * $loHour
    $loKey = 'c' * 64
    $loFolder = { param([string]$Name) $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch ($Name + '\data')); ConfigRoot = (Join-Path $scratch ($Name + '\config')) }; [void](New-Item -ItemType Directory -Path (Join-Path $set.DataRoot ('accounts\' + $loKey + '\history')) -Force); $set }
    $loFileOf = { param($Set, [long]$At) Join-Path $Set.DataRoot ('accounts\' + $loKey + '\history\' + [string]$At + '.json') }
    $loRecord = {
        param($Set, [long]$At, [long]$Had, [long]$Has, [string]$Preset = '')
        $r = [ordered]@{ at = $At; sourceTime = $At - 1000; source = 'aleca'; first = $false; changes = [ordered]@{ 'cur:RegularCredits' = @($Had, $Has) } }
        if ($Preset) { $r.loadout = [ordered]@{ normal = [ordered]@{ id = 'bbbbbbbbbbbbbbbbbbbb0001'; name = $Preset; items = [ordered]@{ frame = 'aaaaaaaaaaaaaaaaaaaa1001' }; configs = [ordered]@{ frame = 0 } }; companion = [ordered]@{ name = $Preset } } }
        [IO.File]::WriteAllText((& $loFileOf $Set $At), ($r | ConvertTo-Json -Depth 8 -Compress), $lkUtf8)
    }
    $loMission = { param([string]$Id) [pscustomobject]@{ id = $Id; startedAt = $loBegan; endedAt = $loBegan + 600000; outcomeAt = $loBegan + 590000; used = @([pscustomobject]@{ slot = 'SUIT_SLOT'; itemId = 'aaaaaaaaaaaaaaaaaaaa1001' }) } }
    $loToldMark = { param($List) & (Get-Module Pantheon.EeLog) { param($x) Get-PantheonEeToldMark -Told $x } $List }
    $loH1 = $loBegan - 5 * $loHour; $loH2 = $loBegan - 3 * $loHour; $loH3 = $loBegan - $loHour; $loH4 = $loBegan + 660000
    $loA = & $loFolder 'lo-reach'
    & $loRecord $loA $loH1 1 2 '01. MADE UP'; & $loRecord $loA $loH2 2 3; & $loRecord $loA $loH3 3 4; & $loRecord $loA $loH4 4 9
    $loTold = @{ timeline = (New-Object System.Collections.ArrayList); boosters = (New-Object System.Collections.ArrayList) }
    $loM1 = & $loMission 'made-up-lo-1'; $loErr1 = ''
    try { Set-PantheonMissionAttribution -Settings $loA -Key $loKey -Missions @($loM1) -NowMs $loNow -Kept $loTold } catch { $loErr1 = $_.Exception.Message }
    Test-Check 'Ledger loadout (2026-12-15): a mission whose loadout was recorded further back than the snapshots read gets that loadout; the record is brought in for its loadout alone (the window and the gains are those of the snapshots around the mission), and only when the snapshot before the mission recorded none' {
        if ($loErr1) { throw $loErr1 }
        $loTl = @(Get-PantheonSnapshotTimeline -Settings $loA -Key $loKey -SinceMs $loBegan)
        $loNear = @{ loadoutFrom = 'not told' }; $loTl2 = @(Get-PantheonSnapshotTimeline -Settings $loA -Key $loKey -SinceMs ($loH1 + 1) -Found $loNear)
        $loM1.loadout -and $loM1.loadout.preset.name -eq '01. MADE UP' -and $loM1.loadout.snapshotAt -eq ($loH1 - 1000) -and $loM1.loadout.matchesUsed -eq $true -and $loM1.loadout.companion -eq '01. MADE UP' -and
        $loM1.snapshots.before -eq ($loH3 - 1000) -and $loM1.snapshots.after -eq ($loH4 - 1000) -and $loM1.confidence -eq 'full' -and $loM1.windowMissions -eq 1 -and
        @($loM1.changes.Keys).Count -eq 1 -and $loM1.changes['cur:RegularCredits'][0] -eq 4 -and $loM1.changes['cur:RegularCredits'][1] -eq 9 -and
        $loTl.Count -eq 3 -and $loTl[0].loadoutOnly -eq $true -and $loTl[0].t -eq ($loH1 - 1000) -and $null -eq $loTl[0].changes -and @($loTl | Where-Object { $_.loadoutOnly }).Count -eq 1 -and
        $loTl2.Count -eq 4 -and @($loTl2 | Where-Object { $_.loadoutOnly }).Count -eq 0 -and $loNear['loadoutFrom'] -eq '' -and
        [string]$loTold['loadoutFrom'] -eq [string]$loH1 -and $loTold['timeline'].Count -eq 3 -and [string]$loTold['timeline'][2].path -eq (& $loFileOf $loA $loH1) -and
        @($loTold['timeline'] | Where-Object { [string]$_.path -eq (& $loFileOf $loA $loH2) }).Count -eq 0
    }
    Test-Check 'Ledger loadout (2026-12-15): the kept answer reads that one record again and nothing else from before the snapshots: the same files give the same mark, a change to that record or leaving it out gives another' {
        if ($loErr1) { throw $loErr1 }
        $loAgain = { param([string]$From) $l = New-Object System.Collections.ArrayList; [void](Get-PantheonSnapshotTimeline -Settings $loA -Key $loKey -SinceMs ([long]$loTold['since']) -Told $l -TellOnly -LoadoutFrom $From); & $loToldMark $l }
        $loWas = & $loToldMark $loTold['timeline']
        $loSame = & $loAgain ([string]$loTold['loadoutFrom']); $loWithout = & $loAgain ''; $loWrong = & $loAgain ([string]$loH2)
        $loP1 = & $loFileOf $loA $loH1; $loText = [IO.File]::ReadAllText($loP1, $lkUtf8)
        [IO.File]::WriteAllText($loP1, ($loText + ' '), $lkUtf8); $loOther = & $loAgain ([string]$loTold['loadoutFrom'])
        [IO.File]::WriteAllText($loP1, $loText, $lkUtf8); $loBack = & $loAgain ([string]$loTold['loadoutFrom'])
        [long]$loTold['since'] -eq $loBegan -and $loSame -ceq $loWas -and $loWithout -cne $loWas -and $loWrong -cne $loWas -and $loOther -cne $loWas -and $loBack -ceq $loWas
    }
    $loB = & $loFolder 'lo-nobefore'
    & $loRecord $loB $loH1 1 2 '01. MADE UP'; & $loRecord $loB $loH2 2 3; & $loRecord $loB $loH4 4 9
    [IO.File]::WriteAllText((& $loFileOf $loB $loH3), '{', $lkUtf8)
    $loM2 = & $loMission 'made-up-lo-2'; $loErr2 = ''
    try { Set-PantheonMissionAttribution -Settings $loB -Key $loKey -Missions @($loM2) -NowMs $loNow } catch { $loErr2 = $_.Exception.Message }
    Test-Check 'Ledger loadout (2026-12-15): a record brought in for its loadout is no mission''s "before": with the snapshot before the mission unreadable the mission has no window and no gains, as before, and still its loadout' {
        if ($loErr2) { throw $loErr2 }
        $loM2.confidence -eq 'no-snapshot' -and $null -eq $loM2.snapshots.before -and $loM2.snapshots.after -eq ($loH4 - 1000) -and $loM2.windowMissions -eq 0 -and @($loM2.changes.Keys).Count -eq 0 -and
        $loM2.loadout -and $loM2.loadout.preset.name -eq '01. MADE UP' -and $loM2.loadout.snapshotAt -eq ($loH1 - 1000)
    }
    $loC = & $loFolder 'lo-less'
    & $loRecord $loC $loH3 3 4; & $loRecord $loC $loH4 4 9
    $loM3 = & $loMission 'made-up-lo-3'; $loM3 | Add-Member -NotePropertyName confidence -NotePropertyValue 'full'
    $loM3 | Add-Member -NotePropertyName loadout -NotePropertyValue ([pscustomobject]@{ preset = [pscustomobject]@{ id = 'bbbbbbbbbbbbbbbbbbbb0009'; name = 'KEPT' }; snapshotAt = ($loH1 - 1000); matchesUsed = $true })
    $loM4 = & $loMission 'made-up-lo-4'; $loErr3 = ''
    try { Set-PantheonMissionAttribution -Settings $loC -Key $loKey -Missions @($loM3, $loM4) -NowMs $loNow } catch { $loErr3 = $_.Exception.Message }
    Test-Check 'Ledger loadout (2026-12-15): a mission that had a loadout keeps it when history no longer shows one; a mission that never had one and finds none has none' {
        if ($loErr3) { throw $loErr3 }
        $loM3.loadout -and $loM3.loadout.preset.name -eq 'KEPT' -and $loM3.loadout.snapshotAt -eq ($loH1 - 1000) -and $loM3.windowMissions -eq 2 -and
        $null -ne $loM4.PSObject.Properties['loadout'] -and $null -eq $loM4.loadout -and $loM4.confidence -eq 'shared-window'
    }
    # The same through the ledger, in two folders with the made-up data of the kept-answer checks: the history
    # records get the names of their own times (in the past) and two records without a loadout are put between the
    # first one, which recorded the loadout, and the first mission. Each round is written the new way in the one
    # folder and the old way in the other.
    foreach ($loName in 'lo-a', 'lo-b') { Copy-Item -LiteralPath (Join-Path $scratch 'lk-base') -Destination (Join-Path $scratch $loName) -Recurse }
    $loLa = & $lkSettingsOf 'lo-a'; $loLb = & $lkSettingsOf 'lo-b'
    $loPast = {
        param($set)
        $dir = Join-Path (& $lkAccountDir $set) 'history'; $began = $null
        foreach ($f in @(& $lkHistory $set)) {
            $text = [IO.File]::ReadAllText($f.FullName, $lkUtf8); $when = [long](($text | ConvertFrom-Json).sourceTime)
            if ($null -eq $began) { $began = $when }
            [IO.File]::WriteAllText((Join-Path $dir ([string]($when + 1000) + '.json')), $text, $lkUtf8); Remove-Item -LiteralPath $f.FullName -Force
        }
        foreach ($gap in 20000, 40000) { [IO.File]::WriteAllText((Join-Path $dir ([string]($began + $gap + 1000) + '.json')), ('{"at":' + [string]($began + $gap + 1000) + ',"sourceTime":' + [string]($began + $gap) + ',"source":"aleca","first":false,"changes":{}}'), $lkUtf8) }
    }
    $loTouch = { param($set, [int]$Which) $p = @(& $lkHistory $set)[$Which].FullName; [IO.File]::WriteAllText($p, ([IO.File]::ReadAllText($p, $lkUtf8) + ' '), $lkUtf8) }
    $loRound = {
        param([scriptblock]$Change = $null)
        if ($Change) { foreach ($set in $loLa, $loLb) { & $Change $set } }
        $countA = Update-PantheonMissionLedger -Settings $loLa
        $last = & $lkLast
        $countB = Update-PantheonMissionLedger -Settings $loLb -Whole
        $textA = & $lkLedgers $loLa; $textB = & $lkLedgers $loLb
        $byName = @{}; foreach ($line in @(& $hsLinesOf $loLa)) { $row = $line | ConvertFrom-Json; $byName[[string]$row.name] = $row }
        [pscustomobject]@{ same = ($textA -ceq $textB -and $countA -eq $countB); did = $(if ($last) { @($last['did']) -join ',' } else { 'nothing told' }); why = $(if ($last) { [string]$last['why'] } else { '' }); rows = $byName }
    }
    $loSettle = {
        $all = $true; $r = $null
        foreach ($i in 1..4) { $r = & $loRound; if (-not $r.same) { $all = $false }; if ($r.did -notmatch 'whole|nothing') { break } }
        [pscustomobject]@{ same = $all; did = $r.did }
    }
    $loR1 = $null; $loR2 = $null; $loR3 = $null; $loR4 = $null; $loR5 = $null; $loT1 = [long]0; $loErr4 = ''
    try {
        $eeBothWays['ledgerSkip'] = $true
        $loR1 = & $loRound $loPast
        $loT1 = [long]@(& $lkHistory $loLa)[0].BaseName - 1000
        $loR2 = & $loSettle
        $loR3 = & $loRound { param($set) & $loTouch $set 1 }
        $loR4 = & $loRound { param($set) & $loTouch $set 0 }
        $loR5 = & $loSettle
    } catch { $loErr4 = $_.Exception.Message } finally { $eeBothWays.Remove('ledgerSkip') }
    Test-Check 'Ledger loadout (2026-12-15), through the ledger: with the loadout''s record three records before the first mission, that mission has the loadout and the snapshot just before it as its "before"; the new way and the old way write the same ledger, and the next call is answered from the kept record' {
        if ($loErr4) { throw $loErr4 }
        $loHy = $loR1.rows['Hydron']; $loMa = $loR1.rows['Mantle']
        $loR1.same -and $loR1.did -eq 'whole' -and $loHy.loadout.preset.name -eq '01. MADE UP' -and $loHy.loadout.snapshotAt -eq $loT1 -and $loHy.snapshots.before -eq ($loT1 + 40000) -and
        $loMa.loadout.preset.name -eq '02. OTHER' -and $loR2.same -and $loR2.did -eq 'kept'
    }
    Test-Check 'Ledger loadout (2026-12-15), through the ledger: a change to the loadout''s record is noticed and the account worked out again; a change to a record on the way back to it is not looked for (history records are written once); both ways write the same ledger throughout' {
        if ($loErr4) { throw $loErr4 }
        $loR3.same -and $loR3.did -eq 'kept' -and $loR4.same -and $loR4.did -eq 'whole' -and $loR4.why -eq 'the snapshots' -and $loR5.same -and $loR5.did -eq 'kept'
    }
    # --- (2026-12-15) A mission no longer judged again that has no loadout is looked at once, for its loadout alone ---
    # Made-up history: a loadout recorded ten days back ('01. OLD'), another two days back ('02. NEW'). Missions five
    # days old (no longer judged again, `confidence` set) with no loadout get the one in force at their end; one
    # older than any record gets none and is marked; one that has a loadout and one judged again are not touched by it.
    $rsDay = [long]86400000
    $rsA = & $loFolder 'rs-back'
    & $loRecord $rsA ($loNow - 10 * $rsDay) 1 2 '01. OLD'; & $loRecord $rsA ($loNow - 2 * $rsDay) 2 3 '02. NEW'
    $rsOld = { param([string]$Id, [long]$Began, $Lo = $null)
        $m = [pscustomobject]@{ id = $Id; startedAt = $Began; endedAt = $Began + 600000; outcomeAt = $Began + 590000; used = @([pscustomobject]@{ slot = 'SUIT_SLOT'; itemId = 'aaaaaaaaaaaaaaaaaaaa1001' })
            snapshots = [ordered]@{ before = $null; after = $null }; boosted = $null; confidence = 'full'; windowMissions = 1; changes = [ordered]@{ 'cur:RegularCredits' = @(5, 6) }; xpGained = [ordered]@{}; loadout = $Lo }
        $m }
    $rsM1 = & $rsOld 'made-up-rs-1' ($loNow - 5 * $rsDay)
    $rsM2 = & $rsOld 'made-up-rs-2' ($loNow - 20 * $rsDay)
    $rsM3 = & $rsOld 'made-up-rs-3' ($loNow - 5 * $rsDay) ([pscustomobject]@{ preset = [pscustomobject]@{ id = 'bbbbbbbbbbbbbbbbbbbb0009'; name = 'KEPT' }; snapshotAt = 1; matchesUsed = $true })
    $rsM4 = & $loMission 'made-up-rs-4'
    $rsWas = @($rsM1, $rsM2, $rsM3 | ForEach-Object { ($_ | Select-Object -Property * -ExcludeProperty loadout | ConvertTo-Json -Depth 8 -Compress) })
    $rsKeys1 = @($rsM1.PSObject.Properties.Name) -join ','
    $rsErr1 = ''
    try { Set-PantheonMissionAttribution -Settings $rsA -Key $loKey -Missions @($rsM1, $rsM2, $rsM3, $rsM4) -NowMs $loNow } catch { $rsErr1 = $_.Exception.Message }
    Test-Check 'Ledger loadout restored (2026-12-15): a mission no longer judged again that has no loadout gets the one in force at its end from the whole history, in place; one older than any loadout record gets none and is marked; one that has a loadout keeps it; nothing else of them changes' {
        if ($rsErr1) { throw $rsErr1 }
        $now3 = @($rsM1, $rsM2, $rsM3 | ForEach-Object { ($_ | Select-Object -Property * -ExcludeProperty loadout, loadoutLookedBack | ConvertTo-Json -Depth 8 -Compress) })
        $rsM1.loadout -and $rsM1.loadout.preset.name -eq '01. OLD' -and $rsM1.loadout.snapshotAt -eq ($loNow - 10 * $rsDay - 1000) -and $rsM1.loadout.matchesUsed -eq $true -and
        (@($rsM1.PSObject.Properties.Name) -join ',') -eq $rsKeys1 -and $null -eq $rsM1.PSObject.Properties['loadoutLookedBack'] -and
        $null -eq $rsM2.loadout -and $rsM2.loadoutLookedBack -eq $true -and
        $rsM3.loadout.preset.name -eq 'KEPT' -and $null -eq $rsM3.PSObject.Properties['loadoutLookedBack'] -and
        $now3[0] -ceq $rsWas[0] -and $now3[1] -ceq $rsWas[1] -and $now3[2] -ceq $rsWas[2] -and
        $rsM4.loadout.preset.name -eq '02. NEW' -and $rsM4.confidence -eq 'no-snapshot'
    }
    # A mission once marked is not looked at again, even when a record would now give it one.
    & $loRecord $rsA ($loNow - 30 * $rsDay) 0 1 '00. LATER FOUND'
    $rsM5 = & $rsOld 'made-up-rs-5' ($loNow - 20 * $rsDay); $rsM5 | Add-Member -NotePropertyName loadoutLookedBack -NotePropertyValue $true
    $rsM6 = & $rsOld 'made-up-rs-6' ($loNow - 20 * $rsDay)
    $rsErr2 = ''
    try { Set-PantheonMissionAttribution -Settings $rsA -Key $loKey -Missions @($rsM5, $rsM6) -NowMs $loNow } catch { $rsErr2 = $_.Exception.Message }
    Test-Check 'Ledger loadout restored (2026-12-15): a mission marked as looked back is not looked at again; an unmarked one in its place now finds the record' {
        if ($rsErr2) { throw $rsErr2 }
        $null -eq $rsM5.loadout -and $rsM5.loadoutLookedBack -eq $true -and $rsM6.loadout.preset.name -eq '00. LATER FOUND' -and $null -eq $rsM6.PSObject.Properties['loadoutLookedBack']
    }
    # (2026-12-15) The suite clears its own earlier runs: tried on a made-up tests\out inside this run's folder.
    $prRoot = Join-Path $scratch 'prune-check'; $prOut = Join-Path $prRoot 'tests\out'; $prElse = Join-Path $prRoot 'elsewhere'
    try {
        [void](New-Item -ItemType Directory -Path $prOut -Force); [void](New-Item -ItemType Directory -Path $prElse -Force)
        [IO.File]::WriteAllText((Join-Path $prElse 'kept.txt'), 'stays')
        foreach ($prTurn in 1..6) {
            $prDir = Join-Path $prOut ('run-' + (1700000000000 + $prTurn))
            [void](New-Item -ItemType Directory -Path (Join-Path $prDir 'data\deep') -Force)
            [IO.File]::WriteAllText((Join-Path $prDir 'data\deep\file.txt'), 'x')
        }
        $prOldest = Join-Path $prOut 'run-1700000000001'
        $prLocked = Join-Path $prOldest 'data\read-only.txt'; [IO.File]::WriteAllText($prLocked, 'x'); [IO.File]::SetAttributes($prLocked, [IO.FileAttributes]::ReadOnly)
        [void](New-Item -ItemType Junction -Path (Join-Path $prOldest 'data\link') -Target $prElse)
        [void](New-Item -ItemType Directory -Path (Join-Path $prOut 'run-notes') -Force); [void](New-Item -ItemType Directory -Path (Join-Path $prOut 'run-1700000000002-kept') -Force)
        [IO.File]::WriteAllText((Join-Path $prOut 'progress.json'), '{}')
        $prGone = @(Remove-TestOldRun -OutRoot $prOut -Current 'run-1700000000006')
        $prLeft = @(Get-ChildItem -LiteralPath $prOut -Force | ForEach-Object { $_.Name } | Sort-Object) -join ' '
        $prTarget = (Test-Path -LiteralPath (Join-Path $prElse 'kept.txt')) -and [IO.File]::ReadAllText((Join-Path $prElse 'kept.txt')) -eq 'stays'
        $prAgain = @(Remove-TestOldRun -OutRoot $prOut -Current 'run-1700000000006')
        $prNoFolder = @(Remove-TestOldRun -OutRoot (Join-Path $prRoot 'not-there') -Current 'run-1')
        # A file in use: the folder is left (with whatever could not go) and nothing is thrown.
        $prBusyDir = Join-Path $prOut 'run-1700000000000'; [void](New-Item -ItemType Directory -Path $prBusyDir -Force)
        $prBusy = [IO.File]::Open((Join-Path $prBusyDir 'held.txt'), 'Create', 'ReadWrite', 'None')
        try { $prHeld = @(Remove-TestOldRun -OutRoot $prOut -Current 'run-1700000000006') } finally { $prBusy.Dispose() }
        $prHeldLeft = Test-Path -LiteralPath $prBusyDir
        $prLater = @(Remove-TestOldRun -OutRoot $prOut -Current 'run-1700000000006')
    } finally { try { Remove-TestFolderTree -Path $prRoot } catch { } }
    Test-Check 'The suite clears its own earlier runs (2026-12-15): of the run folders in tests\out the newest three before this run stay and the older ones go, read-only files with them; folders not named like a run stay; a link in an old run is removed as a link (what it points at stays); a folder with a file in use is left for a later run' {
        ($prGone -join ' ') -eq 'run-1700000000002 run-1700000000001' -and
        $prLeft -eq 'progress.json run-1700000000002-kept run-1700000000003 run-1700000000004 run-1700000000005 run-1700000000006 run-notes' -and
        $prTarget -and $prAgain.Count -eq 0 -and $prNoFolder.Count -eq 0 -and $prHeld.Count -eq 0 -and $prHeldLeft -and ($prLater -join ' ') -eq 'run-1700000000000' -and -not (Test-Path -LiteralPath $prRoot)
    }
    # --- (2026-12-15) Code rule: a try has two catch clauses at most, each for one type at most ---
    # Windows PowerShell 5.1 compiles a function in the background when it has run 32 times. From then on a failure
    # that belongs to the third or a later catch clause of a try is given to the clause BEFORE it: with
    # "catch [A] { } catch [B] { } catch { }" a failure that is neither A nor B went to the catch for B, never to
    # the last one. Until the function is compiled every clause is right, so a few tries by hand show nothing.
    # Tried on twelve shapes of try and five kinds of failure: one or two clauses were right every time, three or
    # more never for the later ones. A clause for several types takes several places, so it is ruled out too.
    # Where more kinds must be told apart: one catch, and "-is" inside it (Read-PantheonMissionLedgerLines).
    $crFiles = @('helper', 'tools', 'trainer' | ForEach-Object { Join-Path $repoRoot $_ } | Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File } | Where-Object { $_.Extension -eq '.ps1' -or $_.Extension -eq '.psm1' })
    $crFound = New-Object System.Collections.ArrayList
    $crTries = 0
    $crText = New-Object System.Collections.ArrayList
    $crCmds = 0; $crCalls = 0
    foreach ($crFile in $crFiles) {
        $crTokens = $null; $crErrors = $null
        $crAst = [System.Management.Automation.Language.Parser]::ParseFile($crFile.FullName, [ref]$crTokens, [ref]$crErrors)
        foreach ($crTry in $crAst.FindAll({ param($crNode) $crNode -is [System.Management.Automation.Language.TryStatementAst] }, $true)) {
            $crTries++
            if ($crTry.CatchClauses.Count -gt 2 -or @($crTry.CatchClauses | Where-Object { $_.CatchTypes.Count -gt 1 }).Count -gt 0) {
                [void]$crFound.Add($crFile.Name + ' line ' + $crTry.Extent.StartLineNumber) }
        }
        # (2026-12-15) Text run as code, for the second rule below: the command Invoke-Expression (or its short name), a
        # script block made from text ([scriptblock]::Create, NewScriptBlock, GetScriptBlock) and text handed to the
        # engine to run or to fill in (InvokeScript, ExpandString). Looked for in the parsed script, so the words in a
        # comment or inside a text, as here, do not count.
        foreach ($crPiece in $crAst.FindAll({ param($crNode) $crNode -is [System.Management.Automation.Language.CommandAst] -or $crNode -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {
            if ($crPiece -is [System.Management.Automation.Language.CommandAst]) {
                $crCmds++
                $crName = $crPiece.GetCommandName()
                if ($crName -and @('Invoke-Expression', 'iex') -contains $crName) { [void]$crText.Add($crFile.Name + ' line ' + $crPiece.Extent.StartLineNumber + ': ' + $crName) }
                continue
            }
            $crCalls++
            $crMember = [string]$crPiece.Member.Extent.Text
            if (($crMember -eq 'Create' -and $crPiece.Static -and $crPiece.Expression.Extent.Text -match '^\[(System\.Management\.Automation\.)?scriptblock\]$') -or
                @('NewScriptBlock', 'GetScriptBlock', 'InvokeScript', 'ExpandString') -contains $crMember) {
                [void]$crText.Add($crFile.Name + ' line ' + $crPiece.Extent.StartLineNumber + ': ' + $crPiece.Expression.Extent.Text + ' ' + $crMember) }
        }
    }
    if ($crFound.Count -gt 0) { Write-Host ('      a try with more than two catch clauses, or a catch for several types: ' + ($crFound -join ', ')) }
    Test-Check 'Code rule: no try in the project''s scripts has more than two catch clauses or a catch clause for several types (once it has compiled a function, Windows PowerShell 5.1 gives a failure of the third clause to the second)' {
        $crFiles.Count -ge 40 -and $crTries -ge 300 -and $crFound.Count -eq 0 }
    # (2026-12-15) Security software takes a script that runs text as code for a loader, and it is right to: nothing
    # tells it what the text will be. Two checks of this suite did so, to reach code inside the overlay's script; that
    # code is two functions the module gives out now (Pantheon.Overlay.psm1, $script:OverlayParts). Where a check
    # needs a piece of code, the piece becomes a function and is called. A thread started with a script block that
    # is written in the file itself (AddScript) is not meant: that is how the project does its background work.
    if ($crText.Count -gt 0) { Write-Host ('      text run as code: ' + ($crText -join ', ')) }
    Test-Check 'Code rule (2026-12-15): no script of the project runs text as code: no Invoke-Expression, no script block made from text and no text handed to the engine to run (security software takes such a script for a loader; a piece of code a check needs is made a function and called)' {
        $crCmds -ge 10000 -and $crCalls -ge 3000 -and $crText.Count -eq 0 }

    # R146 option 3: the player's calls on where a gain came from, per account (reward-calls.json).
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Views.psm1') -Force
    $rcItem = 'Recipes|/Lotus/Types/Recipes/Test/MadeUpBlueprint'
    $rc1 = Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window 'mission-1' -Item $rcItem -Call 'mission'
    $rc2 = Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window '1795000000000|1795000900000' -Item 'MiscItems|/Lotus/Types/Items/MiscItems/Test' -Call 'elsewhere'
    $rcRead = Get-PantheonRewardCalls -Settings $pA.set -Key $pA.key
    $rc3 = Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window 'mission-1' -Item $rcItem -Call $null
    $rcAfter = Get-PantheonRewardCalls -Settings $pA.set -Key $pA.key
    Test-Check 'R146: calls on where a gain came from are kept per account and can be taken back' {
        $rc1.ok -and $rc2.ok -and $rcRead.Count -eq 2 -and $rcRead["mission-1|$rcItem"] -eq 'mission' -and $rcRead['1795000000000|1795000900000|MiscItems|/Lotus/Types/Items/MiscItems/Test'] -eq 'elsewhere' -and
        $rc3.ok -and $rcAfter.Count -eq 1 -and -not $rcAfter.Contains("mission-1|$rcItem") -and (Test-Path (Join-Path $pA.set.DataRoot "accounts\$($pA.key)\reward-calls.json"))
    }
    Test-Check 'R146: calls are refused for an unknown account, a bad window or item, or an unknown call' {
        -not (Set-PantheonRewardCall -Settings $pA.set -Key ('0' * 64) -Window 'm' -Item $rcItem -Call 'mission').ok -and
        -not (Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window '<b>' -Item $rcItem -Call 'mission').ok -and
        -not (Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window 'm' -Item 'cur:RegularCredits' -Call 'mission').ok -and
        -not (Set-PantheonRewardCall -Settings $pA.set -Key $pA.key -Window 'm' -Item $rcItem -Call 'maybe').ok -and
        (Get-PantheonRewardCalls -Settings $pA.set -Key '../x').Count -eq 0
    }
    Test-Check 'R146: the reward-call routes need the token; an unknown account is 404' {
        (Invoke-TestRequest -Path '/api/rewardcalls?key=x').Status -eq 401 -and (Invoke-TestRequest -Path '/api/rewardcalls/set' -Method 'POST' -Body '{}').Status -eq 401 -and
        (Invoke-TestRequest -Path '/api/rewardcalls/set' -Method 'POST' -Headers $auth -Body ('{"key":"' + ('0' * 64) + '","window":"m","item":"' + $rcItem + '","call":"mission"}')).Status -eq 404 -and
        (Invoke-TestRequest -Path '/api/rewardcalls/set' -Headers $auth).Status -eq 405 -and
        @(((Invoke-TestRequest -Path ('/api/rewardcalls?key=' + ('0' * 64)) -Headers $auth).Body | ConvertFrom-Json).calls.PSObject.Properties).Count -eq 0
    }
    # R147: Nightwave acts go into history as nwact keys holding their progress, but not on the first import that reads
    # them (else every act ever done would show as done now), and acts leaving the list (a new season) are no change.
    # Session 15.5: the game lists an act in SeasonChallengeHistory when it hands it out, so an act with no progress
    # gets no key. Each test act is @(challenge, id, progress).
    $nwSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'nw-acts') }
    $nwInv = {
        param([object[]]$Acts)
        $o = $(New-TestInventoryJson) | ConvertFrom-Json
        if ($null -ne $Acts) {
            $o | Add-Member -NotePropertyName SeasonChallengeHistory -NotePropertyValue @($Acts | ForEach-Object { [ordered]@{ challenge = $_[0]; id = $_[1] } })
            $o | Add-Member -NotePropertyName ChallengeProgress -NotePropertyValue @($Acts | ForEach-Object { [ordered]@{ Name = $_[0]; Progress = $_[2] } })
        }
        $o | ConvertTo-Json -Depth 8 -Compress
    }
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Account.psm1') -Force
    [void](Import-PantheonInventory -Settings $nwSet -Text (& $nwInv $null) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $nwSet -Text (& $nwInv @(, @('SeasonDailyCodexScan', '00190008000000000000010A', 8))) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $nwSet -Text (& $nwInv @(@('SeasonDailyCodexScan', '00190008000000000000010A', 8), @('SeasonWeeklyPermanentKillEximus16', '001900160000000000000212', 30), @('SeasonWeeklyBeastSlayer', '001900160000000000000214', 0), @('Bad Name!', '1', 1))) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $nwSet -Text (& $nwInv @(, @('SeasonDailyOther', '0019001a0000000000000001', 3))) -Source 'json')
    $nwKey = @(Get-ChildItem (Join-Path $nwSet.DataRoot 'accounts') -Directory)[0].Name
    $nwHist = @(Get-ChildItem (Join-Path $nwSet.DataRoot "accounts\$nwKey\history") -Filter '*.json' | Sort-Object { [long]$_.BaseName } | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json })
    $nwKeys = { param($r) @($r.changes.PSObject.Properties.Name | Where-Object { $_ -like 'nwact|*' }) }
    $nwInvSaved = Get-Content (Join-Path $nwSet.DataRoot "accounts\$nwKey\inventory.json") -Raw | ConvertFrom-Json
    Test-Check 's57: the chosen glyph is kept from the inventory for the home page; the Mastery Rank insignia are all there, as their sources.json says' {
        $gSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'glyph') }
        $gInv = $(New-TestInventoryJson) | ConvertFrom-Json
        $gInv | Add-Member -NotePropertyName ActiveAvatarImageType -NotePropertyValue '/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph'
        [void](Import-PantheonInventory -Settings $gSet -Text ($gInv | ConvertTo-Json -Depth 8 -Compress) -Source 'json')
        $gKey = @(Get-ChildItem (Join-Path $gSet.DataRoot 'accounts') -Directory)[0].Name
        $gSaved = Get-Content (Join-Path $gSet.DataRoot "accounts\$gKey\inventory.json") -Raw | ConvertFrom-Json
        $mDir = Join-Path $repoRoot 'app\img\mastery'
        $mSrc = Get-Content (Join-Path $mDir 'sources.json') -Raw | ConvertFrom-Json
        $mBad = @($mSrc.files.PSObject.Properties | Where-Object { $f = Join-Path $mDir $_.Name; -not (Test-Path $f) -or (Get-FileHash $f -Algorithm SHA256).Hash.ToLowerInvariant() -ne $_.Value.sha256 })
        $today = Get-Content (Join-Path $repoRoot 'app\js\today.js') -Raw
        $gSaved.ActiveAvatarImageType -eq '/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph' -and $mBad.Count -eq 0 -and @($mSrc.files.PSObject.Properties).Count -eq ([int]$mSrc.highest + 1) -and
            $today -match ('TODAY_INSIGNIA_HIGHEST = ' + [int]$mSrc.highest + ';')
    }
    Test-Check 's58 (plan 39 B): trades left, the pledged syndicate and the slot bins are kept from the inventory; gifts left are not' {
        $bSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'bins') }
        $bInv = $(New-TestInventoryJson) | ConvertFrom-Json
        $bInv | Add-Member -NotePropertyName TradesRemaining -NotePropertyValue 7
        $bInv | Add-Member -NotePropertyName GiftsRemaining -NotePropertyValue 9
        $bInv | Add-Member -NotePropertyName SupportedSyndicate -NotePropertyValue 'RedVeilSyndicate'
        $bInv | Add-Member -NotePropertyName SuitBin -NotePropertyValue ([pscustomobject]@{ Extra = 3; Slots = 1 })
        $bInv | Add-Member -NotePropertyName PveBonusLoadoutBin -NotePropertyValue ([pscustomobject]@{ Extra = 2; Slots = 2 })
        [void](Import-PantheonInventory -Settings $bSet -Text ($bInv | ConvertTo-Json -Depth 8 -Compress) -Source 'json')
        $bKey = @(Get-ChildItem (Join-Path $bSet.DataRoot 'accounts') -Directory)[0].Name
        $bSaved = Get-Content (Join-Path $bSet.DataRoot "accounts\$bKey\inventory.json") -Raw | ConvertFrom-Json
        $bSaved.TradesRemaining -eq 7 -and $bSaved.SupportedSyndicate -eq 'RedVeilSyndicate' -and $bSaved.SuitBin.Slots -eq 1 -and $bSaved.SuitBin.Extra -eq 3 -and
            $bSaved.PveBonusLoadoutBin.Extra -eq 2 -and -not $bSaved.PSObject.Properties['GiftsRemaining']
    }
    Test-Check 'R147: Nightwave acts done enter history only after a snapshot already listed acts; a season change removes nothing' {
        # Import 2 (acts read for the first time) changes nothing else, so it writes no record: 1, 3 and 4 do.
        $nwHist.Count -eq 3 -and @(& $nwKeys $nwHist[0]).Count -eq 0 -and @(& $nwKeys $nwHist[1]).Count -eq 1 -and @(& $nwKeys $nwHist[1])[0] -eq 'nwact|SeasonWeeklyPermanentKillEximus16#001900160000000000000212' -and
        [long]$nwHist[1].changes.'nwact|SeasonWeeklyPermanentKillEximus16#001900160000000000000212'[1] -eq 30 -and
        @(& $nwKeys $nwHist[2]).Count -eq 1 -and @(& $nwKeys $nwHist[2])[0] -eq 'nwact|SeasonDailyOther#0019001a0000000000000001' -and
        @($nwInvSaved.SeasonChallengeHistory).Count -eq 1 -and -not (@($nwHist | ForEach-Object { $_.changes.PSObject.Properties.Name }) -contains 'nwact-v2')
    }
    # s32: the Helminth's secretions and invigorations counter go into history (not on the first import that reads
    # them), and a Warframe's invigoration fields are kept in the saved inventory.
    $hmSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'helminth') }
    $hmInv = {
        param([int]$Applied, [int]$Bile, [bool]$Invigorated)
        $o = $(New-TestInventoryJson) | ConvertFrom-Json
        $o.PSObject.Properties.Remove('InfestedFoundry')
        if ($Applied -ge 0) {
            $o | Add-Member -NotePropertyName InfestedFoundry -NotePropertyValue ([ordered]@{ InvigorationsApplied = $Applied; Resources = @([ordered]@{ ItemType = '/Lotus/Types/Items/InfestedFoundry/HelminthBile'; Count = $Bile }) })
        }
        if ($Invigorated) {
            $o.Suits[0] | Add-Member -NotePropertyName OffensiveUpgrade -NotePropertyValue '/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationSecondaryDamage'
            $o.Suits[0] | Add-Member -NotePropertyName DefensiveUpgrade -NotePropertyValue '/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationReloadSpeed'
            $o.Suits[0] | Add-Member -NotePropertyName UpgradesExpiry -NotePropertyValue ([ordered]@{ '$date' = [ordered]@{ '$numberLong' = '1795000000000' } })
        }
        $o | ConvertTo-Json -Depth 8 -Compress
    }
    [void](Import-PantheonInventory -Settings $hmSet -Text (& $hmInv -1 0 $false) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $hmSet -Text (& $hmInv 5 860 $false) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $hmSet -Text (& $hmInv 6 310 $true) -Source 'json')
    $hmKey = @(Get-ChildItem (Join-Path $hmSet.DataRoot 'accounts') -Directory)[0].Name
    $hmHist = @(Get-ChildItem (Join-Path $hmSet.DataRoot "accounts\$hmKey\history") -Filter '*.json' | Sort-Object { [long]$_.BaseName } | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json })
    $hmSaved = Get-Content (Join-Path $hmSet.DataRoot "accounts\$hmKey\inventory.json") -Raw | ConvertFrom-Json
    $hmLogPath = Get-PantheonAccountFile -Settings $hmSet -Key $hmKey -Name 'infusions.json'
    $hmLog = $(if ($hmLogPath) { @(Get-Content $hmLogPath -Raw | ConvertFrom-Json) } else { @() })
    Test-Check 's32: Helminth secretions and the invigorations counter enter history after the first import that reads them; invigoration fields are kept' {
        # Import 2 (Helminth read for the first time) changes nothing else, so it writes no record: 1 and 3 do.
        $last = $hmHist[-1].changes
        $hmHist.Count -eq 2 -and @($hmHist[0].changes.PSObject.Properties.Name | Where-Object { $_ -like 'helminth|*' }).Count -eq 0 -and
        (@($last.'helminth|InvigorationsApplied') -join ',') -eq '5,6' -and (@($last.'helminth|/Lotus/Types/Items/InfestedFoundry/HelminthBile') -join ',') -eq '860,310' -and
        $hmSaved.Suits[0].OffensiveUpgrade -like '*OffensiveInvigorationSecondaryDamage' -and $hmSaved.Suits[0].DefensiveUpgrade -like '*UtilityInvigorationReloadSpeed' -and $null -ne $hmSaved.Suits[0].UpgradesExpiry
    }
    Test-Check 's32: the infused frame goes into the record''s invigorated list (never into changes) and into infusions.json, which the page may read' {
        $hmHist[-1].invigorated.'/Test/Powersuits/Alpha' -eq 1795000000000 -and @($hmHist[-1].changes.PSObject.Properties.Name | Where-Object { $_ -like 'invig|*' }).Count -eq 0 -and
        $hmLog.Count -eq 1 -and $hmLog[0].invigorated.'/Test/Powersuits/Alpha' -eq 1795000000000 -and (@($hmLog[0].changes.'helminth|InvigorationsApplied') -join ',') -eq '5,6' -and
        @($hmLog[0].changes.PSObject.Properties.Name | Where-Object { $_ -notlike 'helminth|*' }).Count -eq 0
    }
    # (s57) The Helminth's feeding log: an import where a secretion changed writes feedings.json with the secretions,
    # the resources, foundry builds started and shards taken out; those last keys never go into history's changes.
    $fdSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'feedings') }
    $fdInv = {
        param([int]$Oxides, [int]$Ferrite, [bool]$Building, [bool]$Shard)
        $o = $(New-TestInventoryJson) | ConvertFrom-Json
        $o.PSObject.Properties.Remove('InfestedFoundry'); $o.PSObject.Properties.Remove('PendingRecipes')
        $o | Add-Member -NotePropertyName InfestedFoundry -NotePropertyValue ([ordered]@{ InvigorationsApplied = 1; Resources = @([ordered]@{ ItemType = '/Lotus/Types/Items/InfestedFoundry/HelminthOxides'; Count = $Oxides }) })
        $o.MiscItems = @($o.MiscItems | Where-Object { $_.ItemType -ne '/Lotus/Types/Items/MiscItems/Ferrite' }) + @([pscustomobject]@{ ItemType = '/Lotus/Types/Items/MiscItems/Ferrite'; ItemCount = $Ferrite })
        if ($Building) { $o | Add-Member -NotePropertyName PendingRecipes -NotePropertyValue @([ordered]@{ ItemType = '/Lotus/Types/Recipes/Test/TestBlueprint'; CompletionDate = [ordered]@{ '$date' = [ordered]@{ '$numberLong' = '1795000000000' } } }) }
        $o.Suits[0].PSObject.Properties.Remove('ArchonCrystalUpgrades')
        if ($Shard) { $o.Suits[0] | Add-Member -NotePropertyName ArchonCrystalUpgrades -NotePropertyValue @([ordered]@{ Color = 'ACC_RED'; UpgradeType = '/Lotus/Upgrades/Invigorations/ArchonCrystalUpgrades/ArchonCrystalUpgradeWarframeAbilityStrength' }) }
        $o | ConvertTo-Json -Depth 8 -Compress
    }
    [void](Import-PantheonInventory -Settings $fdSet -Text (& $fdInv 570 100000 $false $true) -Source 'json'); Start-Sleep -Milliseconds 5
    [void](Import-PantheonInventory -Settings $fdSet -Text (& $fdInv 870 80000 $true $false) -Source 'json')
    $fdKey = @(Get-ChildItem (Join-Path $fdSet.DataRoot 'accounts') -Directory)[0].Name
    $fdHist = @(Get-ChildItem (Join-Path $fdSet.DataRoot "accounts\$fdKey\history") -Filter '*.json' | Sort-Object { [long]$_.BaseName } | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json })
    $fdPath = Get-PantheonAccountFile -Settings $fdSet -Key $fdKey -Name 'feedings.json'
    $fdLog = $(if ($fdPath) { @(Get-Content $fdPath -Raw | ConvertFrom-Json) } else { @() })
    Test-Check 's57: an import where a secretion changed writes the feeding log (secretions, resources, builds started, shards taken out), which the page may read' {
        $c = $(if ($fdLog.Count) { $fdLog[0].changes } else { $null })
        $fdLog.Count -eq 1 -and $fdLog[0].known -eq $true -and
        (@($c.'helminth|/Lotus/Types/Items/InfestedFoundry/HelminthOxides') -join ',') -eq '570,870' -and (@($c.'MiscItems|/Lotus/Types/Items/MiscItems/Ferrite') -join ',') -eq '100000,80000' -and
        (@($c.'pending|/Lotus/Types/Recipes/Test/TestBlueprint') -join ',') -eq '0,1' -and (@($c.'shard|/Test/Powersuits/Alpha|ACC_RED') -join ',') -eq '1,0' -and
        @($fdHist | ForEach-Object { $_.changes.PSObject.Properties.Name } | Where-Object { $_ -like 'pending|*' -or $_ -like 'shard|*' -or $_ -like 'hability|*' -or $_ -eq 'feedlog-v1' }).Count -eq 0
    }
    # (s57) The account's boosters and blessings: kept in inventory.json and logged with when they were seen running.
    $bsSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'boosters') }
    $bsInv = $(New-TestInventoryJson) | ConvertFrom-Json
    $bsInv | Add-Member -NotePropertyName Boosters -NotePropertyValue @([ordered]@{ ItemType = '/Lotus/Types/Boosters/AffinityBooster'; ExpiryDate = 4102444800 },
        [ordered]@{ ItemType = '/Lotus/Types/Boosters/DamageBlessing'; ExpiryDate = 4102444000 }, [ordered]@{ ItemType = '/Lotus/Types/Boosters/CreditBooster'; ExpiryDate = 1000000000 })
    [void](Import-PantheonInventory -Settings $bsSet -Text ($bsInv | ConvertTo-Json -Depth 8 -Compress) -Source 'json')
    $bsKey = @(Get-ChildItem (Join-Path $bsSet.DataRoot 'accounts') -Directory)[0].Name
    $bsSaved = Get-Content (Join-Path $bsSet.DataRoot "accounts\$bsKey\inventory.json") -Raw | ConvertFrom-Json
    $bsLog = Get-Content (Join-Path $bsSet.DataRoot "accounts\$bsKey\boosters.json") -Raw | ConvertFrom-Json
    Test-Check 's57: the account''s Boosters list is kept, and the running boosters and blessings go into the booster log (one that had run out does not)' {
        @($bsSaved.Boosters).Count -eq 3 -and $bsLog.startedAt -gt 0 -and @($bsLog.spans).Count -eq 2 -and
        @($bsLog.spans | Where-Object { $_.source -eq 'account' -and $_.type -eq '/Lotus/Types/Boosters/AffinityBooster' -and $_.to -eq 4102444800000 }).Count -eq 1 -and
        @($bsLog.spans | Where-Object { $_.type -like '*CreditBooster' }).Count -eq 0
    }
    [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"eelog":"off"}')

    # Freshness and trade platinum in the merge, with a clocked snapshot (separate data folder).
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Merge.psm1') -Force
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.EeLog.psm1') -Force   # Merge re-imports it nested; bring it back here
    $eset = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'eelog-merge') }
    $ekey = 'e0' * 32
    $edir = Join-Path $eset.DataRoot "accounts\$ekey"
    New-Item -ItemType Directory -Path $edir -Force | Out-Null
    $u8e = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $edir 'inventory.json'), '{}', $u8e)
    [IO.File]::WriteAllText((Join-Path $edir 'summary.json'), '{"cur:PremiumCredits":100,"cur:PremiumCreditsFree":5}', $u8e)
    [IO.File]::WriteAllText((Join-Path $edir 'source-de-profile.json'), '{"source":"de-profile","fetchedAt":1,"displayName":"MadeUpTenno"}', $u8e)
    [void](Update-PantheonEeLogRead -Settings $eset -NowMs ($eeStart + 2000000))
    [IO.File]::WriteAllText((Join-Path $edir 'meta.json'), ('{"key":"' + $ekey + '","source":"json","importedAt":' + $eeStart + ',"sourceTime":' + $eeStart + ',"mr":12}'), $u8e)
    $eb1 = Get-PantheonAccountBaseline -Settings $eset -Key $ekey
    Test-Check 'EE.log merge: a finished trade after the snapshot moves platinum (105 + 25); a failed one does not' { $eb1.platinum.value -eq 130 -and $eb1.platinum.source -eq 'eelog' -and $eb1.tradesSinceSnapshot -eq 1 }
    Test-Check 'EE.log merge: a game inventory refresh after the snapshot marks it stale' { $eb1.freshness.stale -and $eb1.freshness.gameRefreshedAt -eq ($eeStart + 740000) -and @($eb1.sources | Where-Object { $_.source -eq 'eelog' }).Count -eq 1 }
    [IO.File]::WriteAllText((Join-Path $edir 'meta.json'), ('{"key":"' + $ekey + '","source":"json","importedAt":' + ($eeStart + 1500000) + ',"sourceTime":' + ($eeStart + 1500000) + ',"mr":12}'), $u8e)
    $eb2 = Get-PantheonAccountBaseline -Settings $eset -Key $ekey
    Test-Check 'EE.log merge: a snapshot newer than the trades and refreshes is fresh and keeps its own platinum' { $eb2.platinum.value -eq 105 -and $eb2.platinum.source -eq 'json' -and $eb2.tradesSinceSnapshot -eq 0 -and -not $eb2.freshness.stale }

    # Saved builds (Hephaestus).
    $buildJson = { param($id, $name, $extra) '{"id":"' + $id + '","name":"' + $name + '","weapon":"/Lotus/Weapons/Tenno/Rifle/Rifle","mods":[{"id":"/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod","rank":10},null,null],"valence":{"element":"","percent":0},"conditions":{"galvanizedStacks":0,"statusTypes":2},"target":{"name":"Heavy Gunner","level":50,"steelPath":true,"strip":0}' + $extra + '}' }
    Test-Check 'no saved builds at first' { ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds.Count -eq 0 }
    $saved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'abcdefgh12345678' 'Braton test' ',"sneaky":"not stored"')
    Test-Check 'a build is saved' { $saved.Status -eq 200 -and ($saved.Body | ConvertFrom-Json).build.savedAt -gt 0 }
    $buildsFile = Join-Path $env:PANTHEON_CONFIG 'builds.json'
    Test-Check 'builds kept in the config folder, unknown fields dropped' { (Test-Path $buildsFile) -and -not ((Get-Content $buildsFile -Raw) -match 'sneaky') -and (Get-Content $buildsFile -Raw) -match 'WeaponDamageAmountMod' }
    Test-Check 'saved build keeps its slots, ranks and target' {
        $b = ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds[0]
        @($b.mods).Count -eq 8 -and $b.mods[0].rank -eq 10 -and $null -eq $b.mods[1] -and $b.target.steelPath -eq $true -and $b.conditions.statusTypes -eq 2
    }
    [void](Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'abcdefgh12345678' 'Braton renamed' ''))
    [void](Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'zzzzzzzz00000000' 'Second' ''))
    $list = ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds
    Test-Check 'saving the same id replaces it; newest first' { @($list).Count -eq 2 -and $list[0].name -eq 'Second' -and $list[1].name -eq 'Braton renamed' }
    Test-Check 'a builds file from before the level meant the level shown (version 1): a Steel Path build''s level is raised by the 100 Steel Path used to add, once; the file is written as version 2 at the next save and the level is not raised again' {
        $keep = Get-Content $buildsFile -Raw
        try {
            $wasLevel = [int]$list[0].target.level
            $isV2 = ($keep -match '"version":\s*2')
            [System.IO.File]::WriteAllText($buildsFile, ($keep -replace '"version":\s*2', '"version": 1'), (New-Object System.Text.UTF8Encoding($false)))
            $old = ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds
            [void](Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'thirdbuild000000' 'Third' ''))
            $now = Get-Content $buildsFile -Raw
            $after = ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds
            $second = @($after | Where-Object { $_.name -eq 'Second' })[0]; $third = @($after | Where-Object { $_.name -eq 'Third' })[0]
            $isV2 -and $list[0].target.steelPath -eq $true -and [int]$old[0].target.level -eq $wasLevel + 100 -and ($now -match '"version":\s*2') -and
                [int]$second.target.level -eq $wasLevel + 100 -and [int]$third.target.level -eq $wasLevel
        } finally { [System.IO.File]::WriteAllText($buildsFile, $keep, (New-Object System.Text.UTF8Encoding($false))) }
    }
    Test-Check 'bad weapon id refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'badweapon0000000' 'X' '') -replace '/Lotus/Weapons/Tenno/Rifle/Rifle', '../../evil')).Status -eq 400 }
    Test-Check 'empty build name refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'emptyname0000000' '  ' '')).Status -eq 400 }
    Test-Check 'more than 8 mods refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'ninemods00000000' 'Nine' '') -replace ',null,null\]', ',null,null,null,null,null,null,null,null]')).Status -eq 400 }
    Test-Check 'out-of-range rank refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'badrank000000000' 'Rank' '') -replace '"rank":10', '"rank":99')).Status -eq 400 }
    $rivenStat = '{"tag":"WeaponCritChanceMod","value":1.5,"curse":false,"roll":0.5}'
    $slotsExtra = ',"exilus":{"id":"/Lotus/Upgrades/Mods/Rifle/WeaponRecoilReductionMod","rank":5},"arcane":{"id":"/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill","rank":5},"riven":{"rank":8,"stats":[' + $rivenStat + ',{"tag":"WeaponClipMaxMod","value":-0.3,"curse":true,"roll":null,"sneaky":1}]}'
    $rivenSaved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'abcdefgh12345678' 'Riven build' $slotsExtra) -replace '"statusTypes":2', '"statusTypes":2,"arcaneStacks":12')
    Test-Check 'Exilus, arcane, riven and arcane stacks are kept' {
        $b = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'abcdefgh12345678' })[0]
        $rivenSaved.Status -eq 200 -and $b.exilus.rank -eq 5 -and $b.arcane.id -match 'PrimaryDamageOnKill' -and $b.riven.rank -eq 8 -and @($b.riven.stats).Count -eq 2 -and
            $b.riven.stats[0].roll -eq 0.5 -and $b.riven.stats[1].curse -eq $true -and $null -eq $b.riven.stats[1].roll -and $b.conditions.arcaneStacks -eq 12 -and -not ((Get-Content $buildsFile -Raw) -match 'sneaky')
    }
    Test-Check 'a riven with 5 stats refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'fiverivens000000' 'Five' (',"riven":{"rank":8,"stats":[' + (@($rivenStat) * 5 -join ',') + ']}'))).Status -eq 400 }
    Test-Check 'riven rank 9 and odd riven stat names refused' {
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'rivenrank0000000' 'R' (',"riven":{"rank":9,"stats":[]}'))).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'riventag00000000' 'R' (',"riven":{"rank":8,"stats":[{"tag":"../evil","value":1}]}'))).Status -eq 400
    }
    $frameExtra = ',"frameArcanes":[null,{"id":"/Lotus/Upgrades/CosmeticEnhancers/Defensive/CritChanceOnDamage","rank":5,"active":false}]'
    $frameSaved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'framearcane00000' 'Frame' $frameExtra) -replace '"statusTypes":2', '"statusTypes":2,"comboMultiplier":12')
    Test-Check 'Warframe arcanes (with on/off) and combo multiplier are kept' {
        $b = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'framearcane00000' })[0]
        $frameSaved.Status -eq 200 -and @($b.frameArcanes).Count -eq 2 -and $null -eq $b.frameArcanes[0] -and $b.frameArcanes[1].active -eq $false -and $b.frameArcanes[1].rank -eq 5 -and $b.conditions.comboMultiplier -eq 12
    }
    [void](Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framearcane00000"}')
    Test-Check 'a Warframe arcane keeps its Residual element (Theorem Demulcent); another word is refused' {
        $dem = '"id":"/Lotus/Upgrades/CosmeticEnhancers/Offensive/WeaponDamageOnResidualContact","rank":5,"active":true'
        $ok = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'residual00000000' 'Res' (',"frameArcanes":[{' + $dem + ',"residual":"Toxin"},null]'))
        $b = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'residual00000000' })[0]
        $bad = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'residual11111111' 'Res' (',"frameArcanes":[{' + $dem + ',"residual":"Void"},null]'))
        [void](Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"residual00000000"}')
        $ok.Status -eq 200 -and $b.frameArcanes[0].residual -eq 'Toxin' -and $bad.Status -eq 400
    }
    $perkSaved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'incarnonperk0000' 'Evo' ',"perks":["evo2:Paladin Virtue",null,"evo4:Survivor''s Edge"]')
    Test-Check 'Incarnon evolutions are kept, an empty tier stays empty; a build without them has none' {
        $all = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $b = @($all | Where-Object { $_.id -eq 'incarnonperk0000' })[0]
        $plain = @($all | Where-Object { $_.id -ne 'incarnonperk0000' })[0]
        $perkSaved.Status -eq 200 -and @($b.perks).Count -eq 3 -and $b.perks[0] -eq 'evo2:Paladin Virtue' -and $null -eq $b.perks[1] -and $b.perks[2] -eq "evo4:Survivor's Edge" -and @($plain.perks | Where-Object { $_ }).Count -eq 0
    }
    [void](Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"incarnonperk0000"}')
    Test-Check 'seven Incarnon evolutions, an odd name or a number refused' {
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'incarnonbad00000' 'E' ',"perks":[null,null,null,null,null,null,null]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'incarnonbad00000' 'E' ',"perks":["evo2:<script>"]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'incarnonbad00000' 'E' ',"perks":["../evil"]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'incarnonbad00000' 'E' ',"perks":[5]')).Status -eq 400
    }
    $wShardSaved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'weaponshards0000' 'Shards' ',"shards":[{"colour":"Crimson","stat":"Primary Status Chance","tauforged":true},null,{"colour":"Violet","stat":"Primary Electricity Damage"}]')
    Test-Check 'a weapon build keeps its Archon shards in their slots; odd ones are refused' {
        $b = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'weaponshards0000' })[0]
        $wShardSaved.Status -eq 200 -and @($b.shards).Count -eq 5 -and $b.shards[0].colour -eq 'Crimson' -and $b.shards[0].tauforged -eq $true -and $null -eq $b.shards[1] -and $b.shards[2].stat -eq 'Primary Electricity Damage' -and $b.shards[2].tauforged -eq $false -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'weaponshardsbad0' 'S' ',"shards":[{"colour":"Pink","stat":"Primary Status Chance"}]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'weaponshardsbad0' 'S' ',"shards":[{"colour":"Crimson","stat":"<b>"}]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'weaponshardsbad0' 'S' ',"shards":[null,null,null,null,null,null]')).Status -eq 400
    }
    [void](Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"weaponshards0000"}')
    Test-Check 'three Warframe arcanes or combo x14 refused' {
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'threeframe000000' 'F' ',"frameArcanes":[null,null,null]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'combo14000000000' 'C' '') -replace '"statusTypes":2', '"statusTypes":2,"comboMultiplier":14')).Status -eq 400
    }
    $setsBody = (& $buildJson 'setpieces0000000' 'Sets' '') -replace '"statusTypes":2', '"statusTypes":2,"setPieces":{"/Lotus/Upgrades/Mods/Sets/Gladiator/GladiatorSetMod":3,"/Lotus/Upgrades/Mods/Sets/Nira/NiraSetMod":0}'
    $setsSaved = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body $setsBody
    Test-Check 'set pieces on other gear are kept (zeros dropped)' {
        $b = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'setpieces0000000' })[0]
        $setsSaved.Status -eq 200 -and $b.conditions.setPieces.'/Lotus/Upgrades/Mods/Sets/Gladiator/GladiatorSetMod' -eq 3 -and @($b.conditions.setPieces.PSObject.Properties).Count -eq 1
    }
    [void](Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"setpieces0000000"}')
    Test-Check 'bad set id or 7 pieces refused' {
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ($setsBody -replace 'setpieces0000000', 'badset0000000000' -replace '":3', '":7')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ($setsBody -replace 'setpieces0000000', 'badset1111111111' -replace '/Lotus/Upgrades/Mods/Sets/Gladiator/GladiatorSetMod', '..\\evil')).Status -eq 400
    }
    # Saved Warframe builds (Hephaestus's Warframe tab): their own file, checked like weapon builds.
    $frameBuild = { param($id, $name, $extra) '{"id":"' + $id + '","name":"' + $name + '","frame":"/Lotus/Powersuits/Rhino/RhinoPrime","mods":[{"id":"/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod","rank":10},null,{"id":"/Lotus/Upgrades/Mods/Warframe/AvatarArmourMod","rank":3}],"aura":{"id":"/Lotus/Upgrades/Mods/Aura/PlayerMeleeDamageAuraMod","rank":5},"exilus":null,"arcanes":[{"id":"/Lotus/Upgrades/CosmeticEnhancers/Defensive/ArmourOnDamage","rank":5},null],"shards":[{"colour":"Crimson","stat":"Ability Strength","tauforged":true},null],"helminth":{"ability":"Roar","slot":3},"invigorations":{"offense":"strength","utility":""},"polarities":{"mods":["AP_DEFENSE","","AP_UMBRA"],"aura":"AP_ATTACK","exilus":""}' + $extra + '}' }
    Test-Check 'no saved Warframe builds at first' { ((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds.Count -eq 0 }
    $fbSaved = Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'framebuild000001' 'Tank Rhino' ',"sneaky":"not stored"')
    $frameBuildsFile = Join-Path $env:PANTHEON_CONFIG 'frame-builds.json'
    Test-Check 'a Warframe build is saved in its own file, unknown fields dropped, weapon builds untouched' {
        $fbSaved.Status -eq 200 -and ($fbSaved.Body | ConvertFrom-Json).build.savedAt -gt 0 -and (Test-Path $frameBuildsFile) -and -not ((Get-Content $frameBuildsFile -Raw) -match 'sneaky') -and
            (Get-Content $frameBuildsFile -Raw) -match 'RhinoPrime' -and -not ((Get-Content $buildsFile -Raw) -match 'RhinoPrime')
    }
    Test-Check 'a saved Warframe build keeps its slots, shards, Helminth, invigorations and polarities' {
        $b = ((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds[0]
        @($b.mods).Count -eq 8 -and $b.mods[0].rank -eq 10 -and $null -eq $b.mods[1] -and $b.mods[2].rank -eq 3 -and $b.aura.rank -eq 5 -and $null -eq $b.exilus -and @($b.arcanes).Count -eq 2 -and $b.arcanes[0].rank -eq 5 -and
            @($b.shards).Count -eq 5 -and $b.shards[0].colour -eq 'Crimson' -and $b.shards[0].tauforged -eq $true -and $null -eq $b.shards[1] -and $b.helminth.ability -eq 'Roar' -and $b.helminth.slot -eq 3 -and
            $b.invigorations.offense -eq 'strength' -and @($b.polarities.mods).Count -eq 8 -and $b.polarities.mods[2] -eq 'AP_UMBRA' -and $b.polarities.aura -eq 'AP_ATTACK' -and $b.frame -eq '/Lotus/Powersuits/Rhino/RhinoPrime'
    }
    [void](Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'framebuild000001' 'Tank Rhino renamed' ''))
    [void](Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'framebuild000002' 'Second' ''))
    Test-Check 'saving the same Warframe build id replaces it; newest first; the version before is kept as .prev' {
        $fl = @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $fl.Count -eq 2 -and $fl[0].name -eq 'Second' -and $fl[1].name -eq 'Tank Rhino renamed' -and (Test-Path ($frameBuildsFile + '.prev'))
    }
    Test-Check 'bad Warframe builds are refused: Warframe id, empty name, nine mods, rank, shard colour, six shards, Helminth slot, invigoration, polarity, three arcanes' {
        $bad = @(
            ((& $frameBuild 'framebad00000001' 'X' '') -replace '/Lotus/Powersuits/Rhino/RhinoPrime', '../evil'),
            (& $frameBuild 'framebad00000002' '  ' ''),
            ((& $frameBuild 'framebad00000003' 'X' '') -replace '"rank":3\}\]', '"rank":3},null,null,null,null,null,null]'),
            ((& $frameBuild 'framebad00000004' 'X' '') -replace '"rank":10', '"rank":31'),
            ((& $frameBuild 'framebad00000005' 'X' '') -replace 'Crimson', 'Pink'),
            ((& $frameBuild 'framebad00000006' 'X' '') -replace '"tauforged":true\},null\]', '"tauforged":true},null,null,null,null,null]'),
            ((& $frameBuild 'framebad00000007' 'X' '') -replace '"slot":3', '"slot":5'),
            ((& $frameBuild 'framebad00000008' 'X' '') -replace '"offense":"strength"', '"offense":"everything"'),
            ((& $frameBuild 'framebad00000009' 'X' '') -replace 'AP_UMBRA', 'AP_NOPE'),
            ((& $frameBuild 'framebad00000010' 'X' '') -replace '"rank":5\},null\],"shards"', '"rank":5},null,null],"shards"')
        )
        @($bad | Where-Object { (Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0 -and
            @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds).Count -eq 2
    }
    Test-Check 'a Warframe build keeps a second aura and the configs of its exalted weapon and other body; bad ones are refused' {
        $extra = ',"aurab":{"id":"/Lotus/Upgrades/Mods/Aura/PlayerEnergyAuraMod","rank":5},"extras":[{"item":"/Lotus/Powersuits/Excalibur/DoomSword","mods":[{"id":"/Lotus/Upgrades/Mods/Melee/WeaponMeleeDamageMod","rank":10}],"exilus":null,"arcane":{"id":"/Lotus/Upgrades/CosmeticEnhancers/Offensive/MeleeDamageOnKill","rank":5},"polarities":{"mods":["AP_ATTACK"],"aura":"","exilus":"AP_TACTIC"},"sneaky":1},{"item":"/Lotus/Powersuits/Wraith/Reaper","mods":[],"aura":{"id":"/Lotus/Upgrades/Mods/Aura/PlayerMeleeDamageAuraMod","rank":5}}]'
        $ok = Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'frameextra000001' 'With extras' $extra)
        $b = @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'frameextra000001' })[0]
        $dupe = (& $frameBuild 'frameextra000002' 'X' ',"extras":[{"item":"/Lotus/Powersuits/Excalibur/DoomSword"},{"item":"/Lotus/Powersuits/Excalibur/DoomSword"}]')
        $badId = (& $frameBuild 'frameextra000003' 'X' ',"extras":[{"item":"../evil"}]')
        $badPol = (& $frameBuild 'frameextra000004' 'X' ',"extras":[{"item":"/Lotus/Powersuits/Excalibur/DoomSword","polarities":{"mods":["AP_NOPE"]}}]')
        [void](Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"frameextra000001"}')
        $ok.Status -eq 200 -and $b.aurab.rank -eq 5 -and @($b.extras).Count -eq 2 -and $b.extras[0].item -eq '/Lotus/Powersuits/Excalibur/DoomSword' -and @($b.extras[0].mods).Count -eq 8 -and $b.extras[0].mods[0].rank -eq 10 -and
            $b.extras[0].polarities.mods[0] -eq 'AP_ATTACK' -and $b.extras[0].polarities.exilus -eq 'AP_TACTIC' -and $b.extras[0].arcane.rank -eq 5 -and $null -eq $b.extras[1].arcane -and -not $b.extras[0].PSObject.Properties['sneaky'] -and $b.extras[1].aura.rank -eq 5 -and
            @($dupe, $badId, $badPol | Where-Object { (Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0
    }
    # Plan 28 step 4 (s52): saved companion, Archwing and Necramech builds (gear-builds.json).
    $gearBuild = { param($id, $name, $more) '{"id":"' + $id + '","name":"' + $name + '","kind":"companion","item":"/Lotus/Types/Sentinels/SentinelPowersuits/CarrierPowerSuit","mods":[{"id":"/Lotus/Upgrades/Mods/Sentinel/SentinelHealthMod","rank":10},null,{"id":"/Lotus/Upgrades/Mods/Sentinel/SentinelArmorMod","rank":3}],"frame":{"health":740,"shields":555.4,"armor":480}' + $more + '}' }
    Test-Check 'companion and vehicle builds: none at first; one is saved with only its checked fields, read back, replaced by id, and deleted' {
        $none = @(((Invoke-TestRequest -Path '/api/gearbuilds' -Headers $auth).Body | ConvertFrom-Json).builds).Count
        $saved = Invoke-TestRequest -Path '/api/gearbuilds/save' -Method 'POST' -Headers $auth -Body (& $gearBuild 'gearbuild0000001' 'Carrier tank' ',"sneaky":"not stored"')
        $b = @(((Invoke-TestRequest -Path '/api/gearbuilds' -Headers $auth).Body | ConvertFrom-Json).builds)[0]
        [void](Invoke-TestRequest -Path '/api/gearbuilds/save' -Method 'POST' -Headers $auth -Body (& $gearBuild 'gearbuild0000001' 'Carrier renamed' ''))
        [void](Invoke-TestRequest -Path '/api/gearbuilds/save' -Method 'POST' -Headers $auth -Body ((& $gearBuild 'gearbuild0000002' 'Wings' '') -replace '"kind":"companion"', '"kind":"vehicle"'))
        $two = @(((Invoke-TestRequest -Path '/api/gearbuilds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $gone = Invoke-TestRequest -Path '/api/gearbuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"gearbuild0000002"}'
        $again = Invoke-TestRequest -Path '/api/gearbuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"gearbuild0000002"}'
        $one = @(((Invoke-TestRequest -Path '/api/gearbuilds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $none -eq 0 -and $saved.Status -eq 200 -and $b.name -eq 'Carrier tank' -and $b.kind -eq 'companion' -and @($b.mods).Count -eq 3 -and $b.mods[0].rank -eq 10 -and $null -eq $b.mods[1] -and $b.frame.shields -eq 555 -and
            $b.savedAt -gt 0 -and -not $b.PSObject.Properties['sneaky'] -and $two.Count -eq 2 -and @($two | Where-Object { $_.name -eq 'Carrier renamed' }).Count -eq 1 -and @($two | Where-Object { $_.kind -eq 'vehicle' }).Count -eq 1 -and
            $gone.Status -eq 200 -and $again.Status -eq 404 -and $one.Count -eq 1 -and (Test-Path -LiteralPath (Join-Path $env:PANTHEON_CONFIG 'gear-builds.json'))
    }
    Test-Check 'companion and vehicle builds: a bad id, name, kind, item, mod, rank or number is refused, as are too many mods and a GET' {
        $bad = @(
            (& $gearBuild 'BAD ID' 'X' ''), (& $gearBuild 'gearbuild0000009' '' ''), (& $gearBuild 'gearbuild0000009' '<b>x</b>' ''),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '"kind":"companion"', '"kind":"weapon"'),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '/Lotus/Types/Sentinels/SentinelPowersuits/CarrierPowerSuit', '../evil'),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '"rank":10', '"rank":99'),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '/Lotus/Upgrades/Mods/Sentinel/SentinelArmorMod', 'javascript:alert(1)'),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '"health":740', '"health":-5'),
            ((& $gearBuild 'gearbuild0000009' 'X' '') -replace '"mods":\[', ('"mods":[' + (('null,' * 12))))
        )
        @($bad | Where-Object { (Invoke-TestRequest -Path '/api/gearbuilds/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0 -and
            (Invoke-TestRequest -Path '/api/gearbuilds/save' -Headers $auth).Status -eq 405 -and (Invoke-TestRequest -Path '/api/gearbuilds/delete' -Headers $auth).Status -eq 405 -and
            @(((Invoke-TestRequest -Path '/api/gearbuilds' -Headers $auth).Body | ConvertFrom-Json).builds).Count -eq 1
    }
    # (s53, audit N10) The Operator and Railjack tabs' state is kept by the helper (benches.json).
    Test-Check 'the Operator and Railjack benches: none at first; each is kept with only its checked fields and leaves the other alone; bad ones and a GET are refused' {
        $first = ((Invoke-TestRequest -Path '/api/benches' -Headers $auth).Body | ConvertFrom-Json).benches
        $op = Invoke-TestRequest -Path '/api/benches/save' -Method 'POST' -Headers $auth -Body '{"bench":"operator","value":{"prism":"Raplak Prism","scaffold":"","whole":"","brace":"Certus Brace","ampArcanes":["Virtuos Shadow"],"opArcanes":["Magus Lockdown","Magus Repair"],"school":"Madurai","artifactMods":["Ubri-Kaneph","Omn-Evi"],"artifactArcane":"Zid-An Uskos","focusOff":true,"sneaky":1}}'
        $rj = Invoke-TestRequest -Path '/api/benches/save' -Method 'POST' -Headers $auth -Body '{"bench":"railjack","value":{"aura":[{"id":"/Lotus/Upgrades/Mods/Railjack/Aura/OrgoneTuningMatrix","rank":5}],"integrated":[null,{"id":"/Lotus/Upgrades/Mods/Railjack/Hull","rank":10}],"battle":[],"tactical":[]}}'
        $both = ((Invoke-TestRequest -Path '/api/benches' -Headers $auth).Body | ConvertFrom-Json).benches
        $bad = @(
            '{"bench":"weapon","value":{}}', '{"bench":"operator"}',
            '{"bench":"operator","value":{"prism":"<b>x</b>"}}',
            '{"bench":"operator","value":{"prism":"Raplak Prism","ampArcanes":["a","b","c"]}}',
            '{"bench":"operator","value":{"prism":"Raplak Prism","artifactMods":["a","b","c","d","e","f"]}}', '{"bench":"operator","value":{"prism":"Raplak Prism","school":"<i>"}}',
            '{"bench":"railjack","value":{"aura":[{"id":"../evil","rank":1}]}}',
            '{"bench":"railjack","value":{"aura":[{"id":"/Lotus/A","rank":99}]}}',
            '{"bench":"railjack","value":{"aura":[null,null]}}'
        )
        $refused = @($bad | Where-Object { (Invoke-TestRequest -Path '/api/benches/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0
        $after = ((Invoke-TestRequest -Path '/api/benches' -Headers $auth).Body | ConvertFrom-Json).benches
        $null -eq $first.operator -and $null -eq $first.railjack -and $op.Status -eq 200 -and $rj.Status -eq 200 -and
            $both.operator.prism -eq 'Raplak Prism' -and $both.operator.brace -eq 'Certus Brace' -and @($both.operator.ampArcanes).Count -eq 2 -and $both.operator.ampArcanes[1] -eq '' -and $both.operator.opArcanes[1] -eq 'Magus Repair' -and
            $both.operator.school -eq 'Madurai' -and @($both.operator.artifactMods).Count -eq 5 -and $both.operator.artifactMods[1] -eq 'Omn-Evi' -and $both.operator.artifactMods[4] -eq '' -and $both.operator.artifactArcane -eq 'Zid-An Uskos' -and $both.operator.focusOff -eq $true -and
            -not $both.operator.PSObject.Properties['sneaky'] -and @($both.railjack.aura).Count -eq 1 -and $both.railjack.aura[0].rank -eq 5 -and @($both.railjack.integrated).Count -eq 8 -and $null -eq $both.railjack.integrated[0] -and
            $both.railjack.integrated[1].rank -eq 10 -and @($both.railjack.battle).Count -eq 3 -and $refused -and $after.operator.prism -eq 'Raplak Prism' -and $after.railjack.aura[0].rank -eq 5 -and
            (Invoke-TestRequest -Path '/api/benches/save' -Headers $auth).Status -eq 405 -and (Test-Path -LiteralPath (Join-Path $env:PANTHEON_CONFIG 'benches.json'))
    }
    # Plan 28 (s52): loadouts made in Pantheon (loadouts.json).
    $ownLoadout = { param($id, $name, $more) '{"id":"' + $id + '","name":"' + $name + '","focus":"Zenurik","slots":{"frame":{"itemId":"aaaaaaaaaaaaaaaaaaaaaaaa","type":"","config":1},"primary":{"itemId":"","type":"/Lotus/Weapons/Tenno/Rifle/Rifle","config":null},"melee":{"itemId":"","type":""},"nonsense":{"itemId":"bbbbbbbbbbbbbbbbbbbbbbbb"}}' + $more + '}' }
    Test-Check 'Pantheon loadouts: none at first; one is saved with only its checked slots, replaced by id and deleted; bad ones are refused' {
        $none = @(((Invoke-TestRequest -Path '/api/loadouts' -Headers $auth).Body | ConvertFrom-Json).loadouts).Count
        $saved = Invoke-TestRequest -Path '/api/loadouts/save' -Method 'POST' -Headers $auth -Body (& $ownLoadout 'ownloadout000001' 'Farming' ',"sneaky":"x"')
        $l = @(((Invoke-TestRequest -Path '/api/loadouts' -Headers $auth).Body | ConvertFrom-Json).loadouts)[0]
        [void](Invoke-TestRequest -Path '/api/loadouts/save' -Method 'POST' -Headers $auth -Body (& $ownLoadout 'ownloadout000001' 'Farming renamed' ''))
        $again = @(((Invoke-TestRequest -Path '/api/loadouts' -Headers $auth).Body | ConvertFrom-Json).loadouts)
        $bad = @(
            (& $ownLoadout 'BAD' 'X' ''), (& $ownLoadout 'ownloadout000009' '<i>' ''), ((& $ownLoadout 'ownloadout000009' 'X' '') -replace 'Zenurik', 'Nope'),
            ((& $ownLoadout 'ownloadout000009' 'X' '') -replace 'aaaaaaaaaaaaaaaaaaaaaaaa', 'not-an-id'), ((& $ownLoadout 'ownloadout000009' 'X' '') -replace '/Lotus/Weapons/Tenno/Rifle/Rifle', 'javascript:x'),
            ((& $ownLoadout 'ownloadout000009' 'X' '') -replace '"config":1', '"config":99'), '{"id":"ownloadout000009","name":"Empty","focus":"","slots":{}}'
        )
        $refused = @($bad | Where-Object { (Invoke-TestRequest -Path '/api/loadouts/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0
        $gone = Invoke-TestRequest -Path '/api/loadouts/delete' -Method 'POST' -Headers $auth -Body '{"id":"ownloadout000001"}'
        $twice = Invoke-TestRequest -Path '/api/loadouts/delete' -Method 'POST' -Headers $auth -Body '{"id":"ownloadout000001"}'
        $none -eq 0 -and $saved.Status -eq 200 -and $l.name -eq 'Farming' -and $l.focus -eq 'Zenurik' -and $l.slots.frame.config -eq 1 -and $l.slots.primary.type -eq '/Lotus/Weapons/Tenno/Rifle/Rifle' -and
            -not $l.slots.PSObject.Properties['melee'] -and -not $l.slots.PSObject.Properties['nonsense'] -and -not $l.PSObject.Properties['sneaky'] -and $again.Count -eq 1 -and $again[0].name -eq 'Farming renamed' -and
            $refused -and $gone.Status -eq 200 -and $twice.Status -eq 404 -and (Invoke-TestRequest -Path '/api/loadouts/save' -Headers $auth).Status -eq 405
    }
    Test-Check 'a carried body keeps arcanes and a Helminth ability of its own (a brother of a pair); bad ones are refused' {
        $arc = '{"id":"/Lotus/Upgrades/CosmeticEnhancers/Offensive/MeleeDamageOnKill","rank":5}'
        $own = ',"extras":[{"item":"/Lotus/Powersuits/SiriusOrion/OrionSuit","mods":[],"arcanes":[null,' + $arc + '],"helminth":{"ability":"Roar","slot":2}}]'
        $ok = Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'framebrother0001' 'Brothers' $own)
        $b = @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'framebrother0001' })[0]
        $three = (& $frameBuild 'framebrother0002' 'X' (',"extras":[{"item":"/Lotus/Powersuits/SiriusOrion/OrionSuit","arcanes":[' + $arc + ',' + $arc + ',' + $arc + ']}]'))
        $badSlot = (& $frameBuild 'framebrother0003' 'X' ',"extras":[{"item":"/Lotus/Powersuits/SiriusOrion/OrionSuit","helminth":{"ability":"Roar","slot":9}}]')
        $badName = (& $frameBuild 'framebrother0004' 'X' ',"extras":[{"item":"/Lotus/Powersuits/SiriusOrion/OrionSuit","helminth":{"ability":"<b>","slot":1}}]')
        [void](Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framebrother0001"}')
        $ok.Status -eq 200 -and @($b.extras[0].arcanes).Count -eq 2 -and $null -eq $b.extras[0].arcanes[0] -and $b.extras[0].arcanes[1].rank -eq 5 -and $b.extras[0].helminth.ability -eq 'Roar' -and $b.extras[0].helminth.slot -eq 2 -and
            @($three, $badSlot, $badName | Where-Object { (Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body $_).Status -ne 400 }).Count -eq 0
    }
    Test-Check 'a carried exalted weapon keeps a stance of its own and that slot''s polarity (Garuda''s Talons); a bad polarity is refused' {
        $own = ',"extras":[{"item":"/Lotus/Powersuits/Garuda/GarudaClaws","mods":[],"stance":{"id":"/Lotus/Upgrades/Mods/Stances/ClawCmbTwoMeleeTree","rank":3},"polarities":{"mods":[],"aura":"","exilus":"","stance":"AP_ATTACK"}}]'
        $ok = Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body (& $frameBuild 'framestance00001' 'Talons' $own)
        $b = @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'framestance00001' })[0]
        $bad = (& $frameBuild 'framestance00002' 'X' ',"extras":[{"item":"/Lotus/Powersuits/Garuda/GarudaClaws","polarities":{"mods":[],"aura":"","exilus":"","stance":"AP_NOPE"}}]')
        [void](Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framestance00001"}')
        $ok.Status -eq 200 -and $b.extras[0].stance.rank -eq 3 -and $b.extras[0].polarities.stance -eq 'AP_ATTACK' -and (Invoke-TestRequest -Path '/api/framebuilds/save' -Method 'POST' -Headers $auth -Body $bad).Status -eq 400
    }
    Test-Check 'Warframe builds need the session token; one is deleted; deleting it twice says so' {
        (Invoke-TestRequest -Path '/api/framebuilds').Status -ne 200 -and
            (Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framebuild000002"}').Status -eq 200 -and
            (Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framebuild000002"}').Status -eq 404 -and
            @(((Invoke-TestRequest -Path '/api/framebuilds' -Headers $auth).Body | ConvertFrom-Json).builds).Count -eq 1
    }
    [void](Invoke-TestRequest -Path '/api/framebuilds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framebuild000001"}')
    Test-Check 'a stance and slot polarities are kept; a build without them gets empty ones' {
        $sp = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'stancepol0000000' 'Stance and polarities' ',"stance":{"id":"/Lotus/Weapons/Tenno/Melee/MeleeTrees/TestStance","rank":3,"sneaky":1},"polarities":{"mods":["AP_ATTACK","","AP_ANY"],"exilus":"AP_TACTIC","stance":"AP_ATTACK","extra":"x"}')
        $all = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $b = @($all | Where-Object { $_.id -eq 'stancepol0000000' })[0]; $plain = @($all | Where-Object { $_.id -ne 'stancepol0000000' })[0]
        $sp.Status -eq 200 -and $b.stance.id -eq '/Lotus/Weapons/Tenno/Melee/MeleeTrees/TestStance' -and $b.stance.rank -eq 3 -and -not $b.stance.PSObject.Properties['sneaky'] -and
        (@($b.polarities.mods) -join ',') -eq 'AP_ATTACK,,AP_ANY,,,,,' -and $b.polarities.exilus -eq 'AP_TACTIC' -and $b.polarities.stance -eq 'AP_ATTACK' -and -not $b.polarities.PSObject.Properties['extra'] -and
        $null -eq $plain.stance -and @($plain.polarities.mods).Count -eq 8 -and $plain.polarities.exilus -eq '' -and
        (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"stancepol0000000"}').Status -eq 200
    }
    Test-Check 'the Warframe passive is kept, an unknown one refused, a build without one gets none' {
        $fp = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'framepassive0000' 'Passive' ',"framePassive":"excalibur"')
        $all = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $fp.Status -eq 200 -and @($all | Where-Object { $_.id -eq 'framepassive0000' })[0].framePassive -eq 'excalibur' -and @($all | Where-Object { $_.id -ne 'framepassive0000' })[0].framePassive -eq '' -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'framepassive0001' 'A' ',"framePassive":"everyone"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framepassive0000"}').Status -eq 200
    }
    Test-Check 'every listed Warframe passive is accepted, with how much of a conditional one is counted' {
        $codes = @(foreach ($pv in 'mesa', 'kullervo', 'saryn', 'ash', 'qorvex', 'zephyr', 'yareli', 'styanax', 'garuda', 'valkyr', 'vauban', 'dante', 'cyte09', 'volt', 'narin', 'nyx') { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'framepassive0002' 'Passive' (',"framePassive":"' + $pv + '","framePassiveActive":3'))).Status })
        $kept = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds | Where-Object { $_.id -eq 'framepassive0002' })[0]
        @($codes | Where-Object { $_ -ne 200 }).Count -eq 0 -and $kept.framePassive -eq 'nyx' -and $kept.framePassiveActive -eq 3 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'framepassive0003' 'A' ',"framePassive":"nyx","framePassiveActive":99999')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"framepassive0002"}').Status -eq 200
    }
    Test-Check 'a build keeps its aura, which triggered effects are counted and its weak point settings; a bad switch or share is refused' {
        $sv = Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'auraflags0000000' 'Aura' ',"aura":{"id":"/Lotus/Upgrades/Mods/Aura/PlayerRifleDamageAuraMod","rank":5}').Replace('"statusTypes":2', '"statusTypes":2,"aiming":true,"weakPoint":true,"triggered":false,"weakPointShare":40,"weakPointMultiplier":1.5,"weakPointHead":false'))
        $all = @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds)
        $b = @($all | Where-Object { $_.id -eq 'auraflags0000000' })[0]; $plain = @($all | Where-Object { $_.id -ne 'auraflags0000000' })[0]
        $sv.Status -eq 200 -and $b.aura.id -like '*PlayerRifleDamageAuraMod' -and $b.aura.rank -eq 5 -and $b.conditions.aiming -eq $true -and $b.conditions.weakPoint -eq $true -and $b.conditions.triggered -eq $false -and
        $null -eq $plain.aura -and $plain.conditions.aiming -eq $false -and
        $b.conditions.weakPointShare -eq 40 -and $b.conditions.weakPointMultiplier -eq 1.5 -and $b.conditions.weakPointHead -eq $false -and $plain.conditions.weakPointShare -eq 0 -and $plain.conditions.weakPointMultiplier -eq 3 -and $plain.conditions.weakPointHead -eq $true -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'auraflags0000002' 'A' '').Replace('"statusTypes":2', '"statusTypes":2,"weakPointShare":140'))).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body ((& $buildJson 'auraflags0000001' 'A' '').Replace('"statusTypes":2', '"statusTypes":2,"aiming":"yes"'))).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"auraflags0000000"}').Status -eq 200
    }
    # Goals (Ganesha): saved in order, checked field by field.
    $goalJson = { param($id, $item, $extra) '{"id":"' + $id + '","item":"' + $item + '"' + $extra + '}' }
    $goalPost = { param($path, $body) Invoke-TestRequest -Path $path -Method 'POST' -Headers $auth -Body $body }
    Test-Check 'goals: a goal is saved with its count and note, new goals go to the end, and the list comes back in order' {
        $a = & $goalPost '/api/goals/save' (& $goalJson 'goalaaaa00000001' '/Lotus/Powersuits/Test/TestFrame' ',"count":2,"note":"for the test"')
        $b = & $goalPost '/api/goals/save' (& $goalJson 'goalbbbb00000002' '/Lotus/Weapons/Tenno/Rifle/Rifle' '')
        $list = @(((Invoke-TestRequest -Path '/api/goals' -Headers $auth).Body | ConvertFrom-Json).goals)
        $a.Status -eq 200 -and $b.Status -eq 200 -and $list.Count -eq 2 -and $list[0].id -eq 'goalaaaa00000001' -and $list[0].count -eq 2 -and $list[0].note -eq 'for the test' -and $list[0].done -eq $false -and
        $list[1].count -eq 1 -and $list[1].order -gt $list[0].order -and $list[0].createdAt -gt 0
    }
    Test-Check 'goals: the order can be changed, a goal can be marked finished and keeps when it was made, and one can be removed' {
        $before = @(((Invoke-TestRequest -Path '/api/goals' -Headers $auth).Body | ConvertFrom-Json).goals)
        $ord = @(((& $goalPost '/api/goals/order' '{"ids":["goalbbbb00000002","goalaaaa00000001"]}').Body | ConvertFrom-Json).goals)
        $fin = & $goalPost '/api/goals/save' (& $goalJson 'goalaaaa00000001' '/Lotus/Powersuits/Test/TestFrame' ',"count":2,"done":true,"order":2')
        $after = @(((Invoke-TestRequest -Path '/api/goals' -Headers $auth).Body | ConvertFrom-Json).goals)
        $made = @($before | Where-Object { $_.id -eq 'goalaaaa00000001' })[0].createdAt
        $gone = & $goalPost '/api/goals/delete' '{"id":"goalbbbb00000002"}'
        $ord[0].id -eq 'goalbbbb00000002' -and $ord[1].id -eq 'goalaaaa00000001' -and $fin.Status -eq 200 -and @($after | Where-Object { $_.id -eq 'goalaaaa00000001' })[0].done -eq $true -and
        @($after | Where-Object { $_.id -eq 'goalaaaa00000001' })[0].createdAt -eq $made -and $gone.Status -eq 200 -and (& $goalPost '/api/goals/delete' '{"id":"goalbbbb00000002"}').Status -eq 404 -and
        @(((Invoke-TestRequest -Path '/api/goals' -Headers $auth).Body | ConvertFrom-Json).goals).Count -eq 1
    }
    Test-Check 'goals: a bad id, item, count, note or done is refused; reading needs the token; saving needs POST' {
        (& $goalPost '/api/goals/save' (& $goalJson 'BAD' '/Lotus/Weapons/Tenno/Rifle/Rifle' '')).Status -eq 400 -and
        (& $goalPost '/api/goals/save' (& $goalJson 'goalcccc00000003' 'C:/not/an/item' '')).Status -eq 400 -and
        (& $goalPost '/api/goals/save' (& $goalJson 'goalcccc00000003' '/Lotus/Weapons/Tenno/Rifle/Rifle' ',"count":0')).Status -eq 400 -and
        (& $goalPost '/api/goals/save' (& $goalJson 'goalcccc00000003' '/Lotus/Weapons/Tenno/Rifle/Rifle' ',"count":1.5')).Status -eq 400 -and
        (& $goalPost '/api/goals/save' (& $goalJson 'goalcccc00000003' '/Lotus/Weapons/Tenno/Rifle/Rifle' (',"note":"' + ('x' * 301) + '"'))).Status -eq 400 -and
        (& $goalPost '/api/goals/save' (& $goalJson 'goalcccc00000003' '/Lotus/Weapons/Tenno/Rifle/Rifle' ',"done":"yes"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/goals').Status -eq 401 -and (Invoke-TestRequest -Path '/api/goals/save' -Headers $auth).Status -eq 405 -and
        (& $goalPost '/api/goals/delete' '{"id":"goalaaaa00000001"}').Status -eq 200
    }
    # Baro's visit, from the cached world state (made up here; the cache file is the helper's own).
    $wsCache = Join-Path $env:PANTHEON_HOME 'cache\worldstate.json'
    $wsKeep = if (Test-Path -LiteralPath $wsCache) { [System.IO.File]::ReadAllText($wsCache) } else { $null }
    [void](New-Item -ItemType Directory -Path (Split-Path $wsCache) -Force)
    [System.IO.File]::WriteAllText($wsCache, '{"VoidTraders":[{"Node":"TestRelayHUB","Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1700000172800"}},"Manifest":[{"ItemType":"/Lotus/StoreItems/Upgrades/Mods/Test/TestMod","PrimePrice":300,"RegularPrice":150000},{"ItemType":"not an item"}]}]}', (New-Object System.Text.UTF8Encoding($false)))
    Test-Check "traders: Baro's visit comes back with its times and the ids he brought; it needs the token" {
        $tr = @(((Invoke-TestRequest -Path '/api/traders' -Headers $auth).Body | ConvertFrom-Json).traders)
        $tr.Count -eq 1 -and $tr[0].node -eq 'TestRelayHUB' -and $tr[0].from -eq 1700000000000 -and $tr[0].to -eq 1700000172800 -and @($tr[0].items).Count -eq 1 -and
        $tr[0].items[0] -eq '/Lotus/StoreItems/Upgrades/Mods/Test/TestMod' -and (Invoke-TestRequest -Path '/api/traders').Status -eq 401
    }
    # Kairos: the checked view of the world state, and the checklist.
    $kDate = { param($ms) '{"$date":{"$numberLong":"' + $ms + '"}}' }
    $kWorld = '{"Time":1700000000,"BuildLabel":"test","Sorties":[{"Activation":' + (& $kDate 1700000000000) + ',"Expiry":' + (& $kDate 1700086400000) + ',"Boss":"SORTIE_BOSS_ALAD","Variants":[{"missionType":"MT_INTEL","modifierType":"SORTIE_MODIFIER_IMPACT","node":"SolNode53"},{"missionType":"<script>","node":"../x"}]}],' +
        '"LiteSorties":[{"Activation":' + (& $kDate 1699900000000) + ',"Expiry":' + (& $kDate 1700504800000) + ',"Boss":"SORTIE_BOSS_NIRA","Missions":[{"missionType":"MT_DEFENSE","node":"SolNode39"}]}],' +
        '"EndlessXpSchedule":[{"Activation":' + (& $kDate 1699900000000) + ',"Expiry":' + (& $kDate 1700504800000) + ',"CategoryChoices":[{"Category":"EXC_NORMAL","Choices":["Garuda","Bad Name!"]},{"Category":"EXC_HARD","Choices":["Lex"]}]}],' +
        '"VoidTraders":[{"Node":"TestRelayHUB","Activation":' + (& $kDate 1700000000000) + ',"Expiry":' + (& $kDate 1700172800000) + ',"Manifest":[{"ItemType":"/Lotus/StoreItems/Upgrades/Mods/Test/TestMod"},{"ItemType":"not an item"}]}],' +
        '"DailyDeals":[{"StoreItem":"/Lotus/StoreItems/Weapons/Test/Kunai","Expiry":' + (& $kDate 1700010000000) + ',"Discount":20,"SalePrice":140,"AmountTotal":100,"AmountSold":5}],' +
        '"GlobalUpgrades":[{"Activation":' + (& $kDate 1699000000000) + ',"ExpiryDate":' + (& $kDate 1700020000000) + ',"UpgradeType":"GAMEPLAY_PICKUP_AMOUNT","Value":2},{"UpgradeType":"bad type!","Value":9}],' +
        '"SeasonInfo":{"Season":18,"AffiliationTag":"RadioLegionIntermission16Syndicate","Expiry":' + (& $kDate 1701000000000) + ',"ActiveChallenges":[' +
            '{"_id":{"$oid":"001900160000000000000212"},"Activation":' + (& $kDate 1699900000000) + ',"Expiry":' + (& $kDate 1700504800000) + ',"Challenge":"/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyPermanentKillEximus16"},' +
            '{"_id":{"$oid":"001900160000000000000218"},"Daily":true,"Activation":' + (& $kDate 1699900000000) + ',"Expiry":' + (& $kDate 1700100000000) + ',"Challenge":"/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyKillEnemiesWithGas"},' +
            '{"_id":{"$oid":"bad"},"Challenge":"<script>"}]},' +
        '"Invasions":[{"Node":"SolNode96","Completed":true,"AttackerReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/Done","ItemCount":1}]}},{"Node":"SolNode97","Completed":false,"AttackerReward":[],"DefenderReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/EnergyComponent","ItemCount":3},{"ItemType":"nope","ItemCount":1}]}}],' +
        '"Alerts":[{"Expiry":' + (& $kDate 1700030000000) + ',"MissionInfo":{"location":"SolNode147","missionType":"MT_TERRITORY","missionReward":{"credits":10000,"items":["/Lotus/Types/Items/MiscItems/OneItem"],"countedItems":[{"ItemType":"/Lotus/Types/Items/MiscItems/UtilityUnlocker","ItemCount":1}]}}}],' +
        '"SyndicateMissions":[{"Tag":"EntratiSyndicate","Expiry":' + (& $kDate 1) + '},{"Tag":"CetusSyndicate","Expiry":' + (& $kDate 1700003000000) + '},{"Tag":"ZarimanSyndicate","Expiry":' + (& $kDate 1700004000000) + '},' +
            '{"Tag":"RedVeilSyndicate","Activation":' + (& $kDate 1699990000000) + ',"Expiry":' + (& $kDate 1700070000000) + ',"Nodes":["SolNode61","SolNode12","<bad>"]},{"Tag":"bad tag!","Nodes":["SolNode1"]}],' +
        '"ActiveMissions":[{"Modifier":"VoidT2","Hard":true,"Node":"SolNode64","MissionType":"MT_SURVIVAL","Activation":' + (& $kDate 1699999000000) + ',"Expiry":' + (& $kDate 1700005000000) + '},{"Modifier":"VoidT2","Hard":true},{"Modifier":"VoidT1","Node":"../x","MissionType":"<i>"},{"Modifier":"<b>"}]}'
    [System.IO.File]::WriteAllText($wsCache, $kWorld, (New-Object System.Text.UTF8Encoding($false)))
    Test-Check 'kairos: the world view carries the Sortie, Archon Hunt, Circuit, Baro, Darvo, boosters and Nightwave with their times' {
        $r = (Invoke-TestRequest -Path '/api/world' -Headers $auth).Body | ConvertFrom-Json; $w = $r.world
        $w.time -eq 1700000000000 -and $w.sortie.boss -eq 'SORTIE_BOSS_ALAD' -and $w.sortie.from -eq 1700000000000 -and $w.sortie.to -eq 1700086400000 -and $w.archon.boss -eq 'SORTIE_BOSS_NIRA' -and $w.archon.to -eq 1700504800000 -and
        @($w.circuit.normal).Count -eq 1 -and $w.circuit.normal[0] -eq 'Garuda' -and $w.circuit.hard[0] -eq 'Lex' -and $w.trader.node -eq 'TestRelayHUB' -and @($w.trader.items).Count -eq 1 -and
        $w.deal.item -eq '/Lotus/StoreItems/Weapons/Test/Kunai' -and $w.deal.discount -eq 20 -and $w.deal.total -eq 100 -and $w.deal.sold -eq 5 -and @($w.boosters).Count -eq 1 -and $w.boosters[0].value -eq 2 -and $w.boosters[0].to -eq 1700020000000 -and
        $w.nightwave.season -eq 18 -and $w.nightwave.to -eq 1701000000000 -and $w.cetusTo -eq 1700003000000 -and $w.zarimanTo -eq 1700004000000 -and $r.now -gt 0
    }
    Test-Check 's47: the world view lists each fissure (tier, Steel Path, node, mission, end) and the syndicates'' own missions; bad codes come through empty or not at all' {
        $w = ((Invoke-TestRequest -Path '/api/world' -Headers $auth).Body | ConvertFrom-Json).world
        $fl = @($w.fissureList); $sy = @($w.syndicates)
        $fl.Count -eq 3 -and $fl[0].tier -eq 'VoidT2' -and $fl[0].hard -eq $true -and $fl[0].node -eq 'SolNode64' -and $fl[0].type -eq 'MT_SURVIVAL' -and $fl[0].to -eq 1700005000000 -and
            $fl[2].tier -eq 'VoidT1' -and $fl[2].hard -eq $false -and $fl[2].node -eq '' -and $fl[2].type -eq '' -and $w.fissures.VoidT2Hard -eq 2 -and $w.fissures.VoidT1 -eq 1 -and
            $sy.Count -eq 1 -and $sy[0].tag -eq 'RedVeilSyndicate' -and $sy[0].to -eq 1700070000000 -and @($sy[0].nodes).Count -eq 2 -and $sy[0].nodes[1] -eq 'SolNode12'
    }
    Test-Check 's47: schedules: this hour''s arbitration and the next two, today''s six incursions; bad lines are not kept; it needs the token; the fetch is logged once' {
        $r1 = Invoke-TestRequest -Path '/api/schedules' -Headers $auth; $s = $r1.Body | ConvertFrom-Json
        $r2 = (Invoke-TestRequest -Path '/api/schedules' -Headers $auth).Body | ConvertFrom-Json
        $keptA = Get-Content (Join-Path $env:PANTHEON_HOME 'schedules\arbys.txt'); $keptI = Get-Content (Join-Path $env:PANTHEON_HOME 'schedules\sp-incursions.txt')
        $logged = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') | Where-Object { $_ -match '"url":"file"' -and $_ -match '"ok":true' })
        $a = @($s.arbitrations)
        # The suite runs for minutes: the hour or the day may have turned since the files were made.
        $hNow = [long]($a[0].from / 1000); $hk = [int](($hNow - $schedHour) / 3600); $dNow = [long]($s.incursions.from / 1000); $dk = [int](($dNow - $schedDay) / 86400)
        $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $r1.Status -eq 200 -and $a.Count -eq 3 -and $hk -ge 0 -and $hk -le 1 -and ($nowS - $hNow) -ge 0 -and ($nowS - $hNow) -lt 3700 -and $a[0].node -eq ('SolNode' + (102 + $hk)) -and $a[0].to -eq (($hNow + 3600) * 1000) -and $a[1].node -eq ('SolNode' + (103 + $hk)) -and $a[2].from -eq (($hNow + 7200) * 1000) -and
            $dk -ge 0 -and $dk -le 1 -and $s.incursions.to -eq (($dNow + 86400) * 1000) -and @($s.incursions.nodes).Count -eq 6 -and $s.incursions.nodes[0] -eq ('SolNode' + (1 + $dk)) -and $s.incursions.nodes[4] -eq ('SettlementNode' + (1 + $dk)) -and
            $s.credit -eq 'browse.wf' -and $s.problem -eq '' -and $s.fetchedAt.arbitrations -gt 0 -and $r2.fetchedAt.arbitrations -eq $s.fetchedAt.arbitrations -and
            @($keptA).Count -eq 30 -and @($keptI).Count -eq 4 -and -not (($keptA + $keptI) -match '<') -and $logged.Count -ge 2 -and (Invoke-TestRequest -Path '/api/schedules').Status -eq 401
    }
    Test-Check 's48: live extras: off by default and then nothing is asked or kept; on: the two sides'' missions and the bounties, with the bad rows dropped; it needs the token; a bad setting is refused' {
        $o0 = (Invoke-TestRequest -Path '/api/oracle' -Headers $auth).Body | ConvertFrom-Json
        $kept0 = Test-Path (Join-Path $env:PANTHEON_HOME 'oracle')
        $bad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"liveExtras":"maybe"}'
        $set = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"liveExtras":"on"}'
        $o1 = (Invoke-TestRequest -Path '/api/oracle' -Headers $auth).Body | ConvertFrom-Json
        $o2 = (Invoke-TestRequest -Path '/api/oracle' -Headers $auth).Body | ConvertFrom-Json
        $logged = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') | Where-Object { $_ -match '"url":"file"' })
        $rows = @($o1.invasions)
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"liveExtras":"off"}')
        $o3 = (Invoke-TestRequest -Path '/api/oracle' -Headers $auth).Body | ConvertFrom-Json
        $o0.setting -eq 'off' -and @($o0.invasions).Count -eq 0 -and $null -eq $o0.bounties -and -not $kept0 -and $bad.Status -eq 400 -and $set.Status -eq 200 -and
            $o1.setting -eq 'on' -and $rows.Count -eq 2 -and $rows[0].ally -eq 'FC_CORPUS' -and (@($rows[0].missions) -join ',') -eq 'Capture,Territory' -and @($rows[0].pay).Count -eq 1 -and $rows[0].pay[0].count -eq 3 -and
            (@($rows[1].missions) -join ',') -eq 'Exterminate,Defense' -and @($o1.bounties.bounties.ZarimanSyndicate).Count -eq 1 -and @($o1.bounties.bounties.HexSyndicate).Count -eq 1 -and
            $o1.bounties.bounties.HexSyndicate[0].ally -match 'AoiAllyAgent$' -and $o1.bounties.zarimanFaction -eq 'FC_GRINEER' -and $o1.bounties.rot -eq 'B' -and -not ($o1.bounties.bounties.PSObject.Properties.Name -contains 'Other') -and
            @($o2.invasions).Count -eq 2 -and $o1.problem -eq '' -and $logged.Count -ge 2 -and $o3.setting -eq 'off' -and @($o3.invasions).Count -eq 0 -and (Invoke-TestRequest -Path '/api/oracle').Status -eq 401
    }
    Test-Check 's52: trade prices: one item by its plain name, the middle price weighted by how many sold, bad rows dropped; the other spelling is tried; an unknown item has no price; a wrong shape is a problem and then nothing is asked for ten minutes; off asks nothing; it needs the token' {
        $ask = { param($n) Invoke-TestRequest -Path '/api/market/price' -Method 'POST' -Headers $auth -Body (@{ name = $n } | ConvertTo-Json -Compress) }
        $a = & $ask 'Braton Prime Barrel'; $ad = $a.Body | ConvertFrom-Json
        $b = (& $ask 'Rhino Prime Neuroptics Blueprint').Body | ConvertFrom-Json
        $c = (& $ask 'Nothing Prime Stock').Body | ConvertFrom-Json
        $bad = & $ask '../../x<script>'
        $keptFile = Join-Path $env:PANTHEON_HOME 'market\braton_prime_barrel.json'
        $kept = Test-Path $keptFile
        $logged0 = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl')).Count
        $again = (& $ask 'Braton Prime Barrel').Body | ConvertFrom-Json
        $logged1 = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl')).Count
        $odd = (& $ask 'Odd Prime Thing').Body | ConvertFrom-Json
        $paused = (& $ask 'Volt Prime Systems Blueprint').Body | ConvertFrom-Json
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"marketPrices":"off"}')
        $off = (& $ask 'Braton Prime Barrel').Body | ConvertFrom-Json
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"marketPrices":"on"}')
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Market.psm1') -Force
        $a.Status -eq 200 -and $ad.setting -eq 'on' -and $ad.known -and $ad.price.median -eq 5.5 -and $ad.price.low -eq 2 -and $ad.price.high -eq 12 -and $ad.price.volume -eq 40 -and $ad.price.days -eq 2 -and $ad.credit -eq 'warframe.market' -and
            $b.known -and $b.price.median -eq 15 -and $c.known -eq $false -and $null -eq $c.price -and $c.problem -eq '' -and $bad.Status -eq 400 -and $kept -and -not ((Get-Content $keptFile -Raw) -match 'script') -and
            $again.price.median -eq 5.5 -and $logged1 -eq $logged0 -and $odd.problem -ne '' -and $null -eq $odd.price -and $paused.problem -match 'ten minutes' -and $off.setting -eq 'off' -and $null -eq $off.price -and
            (Invoke-TestRequest -Path '/api/market/price' -Method 'POST' -Body '{"name":"Braton Prime Barrel"}').Status -eq 401 -and
            (Get-PantheonMarketUrlName -Name "Kavasa Prime Buckle") -eq 'kavasa_prime_buckle' -and (Get-PantheonMarketUrlName -Name 'a/b') -eq ''
    }
    Test-Check 's58: trade prices: a Prime part in the daily list (made-up rows) is priced from it, with or without "Blueprint", bad rows dropped; anything else asks per item; the list is kept; off skips it' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Market.psm1') -Force
        $pSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'prime-list-data') }
        $pList = Join-Path $scratch 'prime-list.json'
        [System.IO.File]::WriteAllText($pList, '[{"name":"Frost Prime Set","yesterday_vol":"57","today_vol":"27","custom_avg":"69.6"},{"name":"Zephyr Prime Chassis Blueprint","yesterday_vol":"28","custom_avg":"6.2"},{"name":"Bad Prime Part","yesterday_vol":"3","custom_avg":"lots"},{"name":"<script>","custom_avg":"5"},{"name":"Huge Prime Part","custom_avg":"9999999"}]', (New-Object System.Text.UTF8Encoding($false)))
        $keep = $env:PANTHEON_PRIME_PRICES; $env:PANTHEON_PRIME_PRICES = $pList
        try {
            $now = 1800000000000
            $f = Get-PantheonMarketPrice -Settings $pSet -Name 'Frost Prime Set' -NowMs $now -Setting 'on'
            $z = Get-PantheonMarketPrice -Settings $pSet -Name 'Zephyr Prime Chassis' -NowMs $now -Setting 'on'
            $br = Get-PantheonMarketPrice -Settings $pSet -Name 'Braton Prime Barrel' -NowMs $now -Setting 'on'
            $bad = Get-PantheonMarketPrice -Settings $pSet -Name 'Bad Prime Part' -NowMs $now -Setting 'on'
            $keptList = Join-Path $pSet.DataRoot 'market\_prime-list.json'
            $keptText = Get-Content $keptList -Raw
            Remove-Item $pList
            Import-Module (Join-Path $repoRoot 'helper\Pantheon.Market.psm1') -Force
            $again = Get-PantheonMarketPrice -Settings $pSet -Name 'Frost Prime Set' -NowMs ($now + 3600000) -Setting 'on'
            $env:PANTHEON_PRIME_PRICES = 'off'
            $off = Get-PantheonMarketPrice -Settings $pSet -Name 'Zephyr Prime Chassis Blueprint' -NowMs $now -Setting 'on'
        } finally { $env:PANTHEON_PRIME_PRICES = $keep; Import-Module (Join-Path $repoRoot 'helper\Pantheon.Market.psm1') -Force }
        $f.known -and $f.price.median -eq 69.6 -and $f.price.volume -eq 57 -and $f.price.days -eq 1 -and $f.price.from -eq 'daily' -and $f.credit -match 'WFCD' -and
            $z.price.median -eq 6.2 -and $br.price.median -eq 5.5 -and -not $br.price.Contains('from') -and $bad.known -eq $false -and
            -not (Test-Path (Join-Path $pSet.DataRoot 'market\frost_prime_set.json')) -and $keptText -notmatch 'script|lots|9999999' -and $keptText -match 'frost prime set' -and
            $again.price.median -eq 69.6 -and $off.price.from -ne 'daily' -and @(ConvertTo-PantheonPrimeList -Parsed @(@{ name = 'Ash Prime Set'; custom_avg = 40 })).Count -eq 1 -and
            $(try { [void](ConvertTo-PantheonPrimeList -Parsed ([pscustomobject]@{ a = 1 })); $false } catch { $true })
    }
    Test-Check 's47: schedules: a time the file does not reach gives nothing; a row out of place is found by its time; ''off'' fetches nothing' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Schedules.psm1') -Force
        $sSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'sched-direct') }
        $src = Join-Path $scratch 'sched-direct-source'; New-Item -ItemType Directory -Path $src -Force | Out-Null
        [System.IO.File]::WriteAllText((Join-Path $src 'arbys.txt'), "1800000000,SolNode1`n1800007200,SolNode3`n1800010800,SolNode4`n", (New-Object System.Text.UTF8Encoding($false)))
        [System.IO.File]::WriteAllText((Join-Path $src 'sp-incursions.txt'), "x`n", (New-Object System.Text.UTF8Encoding($false)))
        $keep = $env:PANTHEON_SCHEDULES; $env:PANTHEON_SCHEDULES = $src
        try {
            $g = Get-PantheonSchedules -Settings $sSet -NowMs 1800007300000      # the hour of the row that sits one place early
            $late = Get-PantheonSchedules -Settings $sSet -NowMs 1900000000000   # far past the file's end
            $env:PANTHEON_SCHEDULES = 'off'
            $off = Get-PantheonSchedules -Settings ([pscustomobject]@{ DataRoot = (Join-Path $scratch 'sched-off') }) -NowMs 1800007300000
        } finally { $env:PANTHEON_SCHEDULES = $keep }
        @($g.arbitrations).Count -eq 2 -and $g.arbitrations[0].node -eq 'SolNode3' -and $g.arbitrations[1].node -eq 'SolNode4' -and $null -eq $g.incursions -and $g.problem -match 'No usable line' -and
            @($late.arbitrations).Count -eq 0 -and @($off.arbitrations).Count -eq 0 -and $null -eq $off.incursions -and $off.problem -eq '' -and -not (Test-Path (Join-Path $scratch 'sched-off\schedules'))
    }
    Test-Check 's47: invigorations: the lookup is off until switched on, needs a name and three offers, asks once per week and set of offers, and keeps prediction and what the game offered side by side' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Invigorations.psm1') -Force
        $iSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'inv-direct') }
        $iKey = 'ab' * 32
        New-Item -ItemType Directory -Path (Join-Path $iSet.DataRoot ('accounts\' + $iKey)) -Force | Out-Null
        $w0 = 1391990400000L + 600L * 604800000L + 5000    # inside game week 600
        $offers = @('/Lotus/Powersuits/Wraith/WraithBaseSuit', '/Lotus/Powersuits/Revenant/RevenantBaseSuit', '/Lotus/Powersuits/Necro/NecroBaseSuit')
        $common = @{ Settings = $iSet; Key = $iKey; TypedName = '' }
        $off = Invoke-PantheonInvigorationLookup @common -Week 600 -Offers $offers -Setting 'off' -NowMs $w0
        $noName = Invoke-PantheonInvigorationLookup @common -Week 600 -Offers $offers -Setting 'on' -NowMs $w0
        $two = Invoke-PantheonInvigorationLookup -Settings $iSet -Key $iKey -TypedName 'Tenno.Test_1' -Week 600 -Offers @($offers[0], $offers[1]) -Setting 'on' -NowMs $w0
        $ask = Invoke-PantheonInvigorationLookup -Settings $iSet -Key $iKey -TypedName 'Tenno.Test_1#123' -Week 600 -Offers $offers -Setting 'on' -NowMs $w0
        $again = Invoke-PantheonInvigorationLookup -Settings $iSet -Key $iKey -TypedName 'Tenno.Test_1' -Week 600 -Offers $offers -Setting 'on' -NowMs ($w0 + 1000)
        # Next week the game offers what was predicted: seen, and stored beside the prediction.
        $next = Get-PantheonInvigorations @common -Week 601 -Offers $ask.weeks['601'].predicted.suits -Setting 'on' -NowMs ($w0 + 604800000L)
        $stored = Get-Content (Join-Path $iSet.DataRoot ('accounts\' + $iKey + '\invigorations.json')) -Raw
        $logs = Get-Content (Join-Path $iSet.DataRoot 'logs\requests.jsonl')
        $bad = Get-PantheonInvigorations -Settings $iSet -Key 'nope' -Week 600 -Offers $offers -Setting 'on' -TypedName '' -NowMs $w0
        $off.problem -match 'switched off' -and $noName.problem -match 'in-game name' -and $noName.hasName -eq $false -and $two.problem -match 'no three' -and
            $ask.asked -eq $true -and $ask.hasName -eq $true -and $ask.nameFrom -eq 'typed' -and $ask.week -eq 600 -and $ask.weeks['600'].actual[2] -eq $offers[2] -and
            $ask.weeks['601'].predicted.suits[0] -eq '/Lotus/Powersuits/Volt/VoltBaseSuit' -and $ask.weeks['601'].predicted.peek -eq $true -and @($ask.weeks['601'].predicted.offensive).Count -eq 3 -and @($ask.weeks['601'].predicted.utility).Count -eq 3 -and
            $ask.weeks['601'].predicted.from[0] -eq $offers[0] -and $again.asked -eq $false -and @($logs).Count -eq 1 -and @($logs)[0] -notmatch 'Tenno' -and $stored -notmatch 'Tenno' -and $stored -notmatch 'script' -and
            $next.weeks['601'].actual[1] -eq '/Lotus/Powersuits/Harlequin/HarlequinBaseSuit' -and $next.weeks['601'].predicted.suits[1] -eq '/Lotus/Powersuits/Harlequin/HarlequinBaseSuit' -and $next.week -eq 601 -and
            $bad.ok -eq $false -and (ConvertTo-PantheonInvigorationName -Value 'ab') -eq '' -and (ConvertTo-PantheonInvigorationName -Value 'Good-Name.1#42') -eq 'Good-Name.1' -and
            $null -eq (ConvertTo-PantheonInvigorationAnswer -Value ('{"suits":["/Lotus/Powersuits/Volt/VoltBaseSuit","../x","/Lotus/Powersuits/A/B"],"offensiveUpgrades":[],"defensiveUpgrades":[]}' | ConvertFrom-Json))
    }
    Test-Check 's57: invigorations: the name is the typed one, else the one in the game''s log, and the page gets its CRC-32; Pantheon''s own prediction is kept for this week or the next, once per set of offers, and a bad one is refused' {
        $nSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'inv-native') }
        $nKey = 'cd' * 32
        New-Item -ItemType Directory -Path (Join-Path $nSet.DataRoot ('accounts\' + $nKey)) -Force | Out-Null
        $w0 = 1391990400000L + 600L * 604800000L + 5000
        $P = '/Lotus/Powersuits/'
        $from = @(($P + 'Volt/VoltBaseSuit'), ($P + 'Mag/MagBaseSuit'), ($P + 'Rhino/RhinoBaseSuit'))
        $mk = { param($week, $suits) [pscustomobject]@{ week = $week; from = $from; suits = $suits
            offensive = @('/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationPrimaryCritChance', '/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationMeleeCritChance', '/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigorationPowerDuration')
            utility = @('/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationHealth', '/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationStatusResistance', '/Lotus/Upgrades/Invigorations/Utility/UtilityInvigorationReloadSpeed') } }
        $first = @(($P + 'Nyx/NyxBaseSuit'), ($P + 'IronFrame/IronFrameBaseSuit'), ($P + 'Loki/LokiBaseSuit'))
        $other = @(($P + 'Ash/AshBaseSuit'), ($P + 'Nova/NovaBaseSuit'), ($P + 'Frost/FrostBaseSuit'))
        $c = @{ Settings = $nSet; Key = $nKey; Setting = 'off'; NowMs = $w0; Week = 600; Offers = $from }
        $none = Get-PantheonInvigorations @c -TypedName ''
        $logged = Get-PantheonInvigorations @c -TypedName '' -LoggedName 'Tenno.Test_1#77'
        $typedWins = Get-PantheonInvigorations @c -TypedName 'Other.Test' -LoggedName 'Tenno.Test_1'
        $kept = Get-PantheonInvigorations @c -TypedName 'Tenno.Test_1' -Native (& $mk 601 $first)
        $twice = Get-PantheonInvigorations @c -TypedName 'Tenno.Test_1' -Native (& $mk 601 $other)
        $far = Get-PantheonInvigorations @c -TypedName 'Tenno.Test_1' -Native (& $mk 603 $first)
        $past = Get-PantheonInvigorations @c -TypedName 'Tenno.Test_1' -Native (& $mk 599 $first)
        $badNat = & $mk 600 $first; $badNat.offensive = @('/Lotus/Upgrades/Invigorations/Offensive/Nope'); $bad = Get-PantheonInvigorations @c -TypedName 'Tenno.Test_1' -Native $badNat
        $stored = Get-Content (Join-Path $nSet.DataRoot ('accounts\' + $nKey + '\invigorations.json')) -Raw
        (Get-PantheonCrc32 -Text 'Tenno.Test_1') -eq 682573766L -and (Get-PantheonCrc32 -Text '') -eq 0L -and $null -eq $none.nameCrc -and $none.nameFound -eq '' -and $kept.nameCrc -eq 682573766L -and
            $logged.nameFrom -eq 'log' -and $logged.nameFound -eq 'Tenno.Test_1' -and $logged.nameCrc -eq 682573766L -and $typedWins.nameFrom -eq 'typed' -and $typedWins.nameFound -eq '' -and
            $kept.weeks['601'].native.suits[1] -eq $first[1] -and $kept.weeks['601'].native.from[2] -eq $from[2] -and $kept.weeks['601'].native.at -eq $w0 -and @($kept.weeks['601'].native.utility).Count -eq 3 -and
            $twice.weeks['601'].native.suits[0] -eq $first[0] -and -not $far.weeks.Contains('603') -and -not $past.weeks.Contains('599') -and $null -eq $bad.weeks['600'].native -and
            $stored -match 'IronFrameBaseSuit' -and $stored -notmatch 'Tenno' -and $stored -notmatch '682573766'
    }
    Test-Check 's47: invigorations: the routes need POST and the token, refuse an unknown account, and the two settings take only what they should' {
        $g = Invoke-TestRequest -Path '/api/invigorations' -Headers $auth
        $noTok = Invoke-TestRequest -Path '/api/invigorations' -Method 'POST' -Body '{}'
        $unk = Invoke-TestRequest -Path '/api/invigorations' -Method 'POST' -Headers $auth -Body ('{"key":"' + ('0' * 64) + '","week":600,"offers":[]}')
        $unk2 = Invoke-TestRequest -Path '/api/invigorations/lookup' -Method 'POST' -Headers $auth -Body '{"key":"../x"}'
        $s1 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"invigorationLookup":"on","invigorationName":"Tenno.Test_1"}'
        $s2 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"invigorationLookup":"maybe"}'
        $s3 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"invigorationName":"<b>"}'
        $s4 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"invigorationLookup":"off","invigorationName":""}'
        $got = ($s1.Body | ConvertFrom-Json).settings; $end = ($s4.Body | ConvertFrom-Json).settings
        $g.Status -eq 405 -and $noTok.Status -eq 401 -and $unk.Status -eq 400 -and $unk2.Status -eq 400 -and $s1.Status -eq 200 -and $got.invigorationLookup -eq 'on' -and $got.invigorationName -eq 'Tenno.Test_1' -and
            $s2.Status -eq 400 -and $s3.Status -eq 400 -and $s4.Status -eq 200 -and $end.invigorationLookup -eq 'off' -and $end.invigorationName -eq ''
    }
    Test-Check 'R147: the world view carries the Nightwave season tag and its running acts with ids; a bad act is dropped' {
        $nw = ((Invoke-TestRequest -Path '/api/world' -Headers $auth).Body | ConvertFrom-Json).world.nightwave
        $nw.tag -eq 'RadioLegionIntermission16Syndicate' -and @($nw.acts).Count -eq 2 -and $nw.acts[0].id -eq '001900160000000000000212' -and -not $nw.acts[0].daily -and
        $nw.acts[0].path -eq '/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyPermanentKillEximus16' -and $nw.acts[1].daily -and $nw.acts[1].from -eq 1699900000000 -and $nw.acts[1].to -eq 1700100000000
    }
    Test-Check 'kairos: the world view keeps only checked codes and item ids, drops finished invasions, and counts fissures by tier' {
        $w = ((Invoke-TestRequest -Path '/api/world' -Headers $auth).Body | ConvertFrom-Json).world
        $w.sortie.missions[0].type -eq 'MT_INTEL' -and $w.sortie.missions[0].node -eq 'SolNode53' -and $w.sortie.missions[1].type -eq '' -and $w.sortie.missions[1].node -eq '' -and
        @($w.invasions).Count -eq 1 -and $w.invasions[0].node -eq 'SolNode97' -and @($w.invasions[0].rewards).Count -eq 1 -and $w.invasions[0].rewards[0].count -eq 3 -and
        @($w.alerts).Count -eq 1 -and $w.alerts[0].node -eq 'SolNode147' -and @($w.alerts[0].rewards).Count -eq 2 -and $w.alerts[0].to -eq 1700030000000 -and
        $w.fissures.VoidT2Hard -eq 2 -and $w.fissures.VoidT1 -eq 1 -and @($w.fissures.PSObject.Properties).Count -eq 2 -and (Invoke-TestRequest -Path '/api/world').Status -eq 401
    }
    # In progress (Kairos): invasions with both sides and Count/Goal, ended ones by id, events with milestones, construction.
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Kairos.psm1') -Force
    $progDir = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-prog-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $progDir | Out-Null
    try {
        $progFile = Join-Path $progDir 'worldstate.json'
        [IO.File]::WriteAllText($progFile, '{"Time":1700000000,"Goals":[{"_id":{"$oid":"aaaaaaaaaaaaaaaaaaaaaaaa"},"Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1700900000000"}},"Count":40,"Goal":100,"HealthPct":0.25,"Personal":true,"Desc":"/Lotus/Language/Events/MadeUpEventName","Tag":"MadeUpEvent","InterimGoals":[25,50,"x"],"InterimRewards":[{"items":["/Lotus/StoreItems/Upgrades/Mods/MadeUpA"]},{"countedItems":[{"ItemType":"/Lotus/Types/Items/MiscItems/OrokinCell","ItemCount":5}]}],"Reward":{"items":["/Lotus/StoreItems/Weapons/MadeUpWeapon","not an id"]}},{"Tag":"bad tag!","Count":-5,"HealthPct":7}],"ProjectPct":[12.5,80,0,4],"Invasions":[{"_id":{"$oid":"6B04493A24EE83C898441BBB"},"Faction":"FC_CORPUS","DefenderFaction":"FC_GRINEER","Node":"SolNode20","Count":19648,"Goal":47000,"Completed":false,"AttackerReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/EnergyComponent","ItemCount":3}]},"DefenderReward":{"countedItems":[{"ItemType":"/Lotus/Types/Items/Research/ChemComponent","ItemCount":3}]},"Activation":{"$date":{"$numberLong":"1700000000000"}}},{"_id":{"$oid":"6b0580f2154a946deb6bd296"},"Node":"SolNode6","Completed":true}],"Alerts":[{"Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1700030000000"}},"MissionInfo":{"location":"SolNode147","missionType":"MT_EXTERMINATION"}}]}', (New-Object System.Text.UTF8Encoding($false)))
        $pv = Get-PantheonWorldView -Path $progFile
        Test-Check 'kairos progress: an invasion keeps its id, both sides and their rewards, Count and Goal, its start; ended ones by id only' { $i = $pv.invasions[0]; @($pv.invasions).Count -eq 1 -and $i.id -eq '6b04493a24ee83c898441bbb' -and $i.attacker -eq 'FC_CORPUS' -and $i.defender -eq 'FC_GRINEER' -and $i.count -eq 19648 -and $i.goal -eq 47000 -and $i.from -eq 1700000000000 -and @($i.attackerRewards)[0].item -match 'EnergyComponent$' -and @($i.defenderRewards)[0].item -match 'ChemComponent$' -and @($i.rewards).Count -eq 2 -and @($pv.invasionsEnded).Count -eq 1 -and $pv.invasionsEnded[0].id -eq '6b0580f2154a946deb6bd296' -and $pv.alerts[0].from -eq 1700000000000 }
        Test-Check 'kairos progress: events keep checked numbers, milestones and rewards only; construction is capped at two plus one, by DE''s order' { $g = $pv.goals[0]; $b = $pv.goals[1]; @($pv.goals).Count -eq 2 -and $g.tag -eq 'MadeUpEvent' -and $g.desc -eq 'MadeUpEventName' -and $g.count -eq 40 -and $g.goal -eq 100 -and $g.healthPct -eq 0.25 -and $g.personal -and (@($g.interimGoals) -join ',') -eq '25,50' -and @($g.interimRewards).Count -eq 2 -and @($g.interimRewards[1])[0].count -eq 5 -and @($g.rewards).Count -eq 1 -and $g.to -eq 1700900000000 -and $b.tag -eq '' -and $null -eq $b.count -and $null -eq $b.healthPct -and (@($pv.projects) -join ',') -eq '12.5,80,0' }
        # (s58) The Descendia's week: each Infernum's mode, challenge and arena by file name; bad entries are left out.
        [IO.File]::WriteAllText($progFile, '{"Time":1700000000,"Descents":[{"Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1700600000000"}},"RandSeed":5,"Challenges":[{"Index":1,"Type":"DT_COLLECTION","Challenge":"NC_Darkness","Level":"/Lotus/Levels/DevilTower/ArenaMadeUp.level","Auras":["/x"]},{"Index":21,"Type":"DT_PROTOFRAME","Challenge":"Devil","Level":"/Lotus/Levels/DevilTower/BossArenaUriel.level"},{"Index":99,"Type":"DT_X"},{"Index":2,"Type":"not a code!","Challenge":"RaceHorse","Level":"bad"}]}]}', (New-Object System.Text.UTF8Encoding($false)))
        $dv = (Get-PantheonWorldView -Path $progFile).descendia
        Test-Check 'kairos (s58): the Descendia keeps its week and each Infernum''s mode, challenge and arena name only' { $f = @($dv.floors); $dv.from -eq 1700000000000 -and $dv.to -eq 1700600000000 -and $f.Count -eq 3 -and $f[0].floor -eq 1 -and $f[0].type -eq 'DT_COLLECTION' -and $f[0].challenge -eq 'NC_Darkness' -and $f[0].level -eq 'ArenaMadeUp' -and $f[1].level -eq 'BossArenaUriel' -and $f[2].type -eq '' -and $f[2].level -eq '' }
        [IO.File]::WriteAllText($progFile, '{"Time":1700000000,"Conquests":[{"Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1700600000000"}},"Type":"CT_LAB","Missions":[{"faction":"FC_MITW","missionType":"MT_DEFENSE","difficulties":[{"type":"CD_NORMAL","deviation":"MadeUpDeviation","risks":["MadeUpRisk"]},{"type":"CD_HARD","deviation":"MadeUpDeviation","risks":["MadeUpRisk","OtherRisk","bad code!"]}]}],"Variables":["MadeUpVariable","AnotherOne"],"RandomSeed":5}]}', (New-Object System.Text.UTF8Encoding($false)))
        $av = @((Get-PantheonWorldView -Path $progFile).archimedea)
        Test-Check 'kairos (s58): the Archimedea keeps its kind, week, missions with normal and elite deviation and risks, and its variables; codes only' { $m = @($av[0].missions)[0]; $av.Count -eq 1 -and $av[0].kind -eq 'CT_LAB' -and $av[0].to -eq 1700600000000 -and $m.type -eq 'MT_DEFENSE' -and $m.faction -eq 'FC_MITW' -and $m.normal.deviation -eq 'MadeUpDeviation' -and @($m.normal.risks).Count -eq 1 -and @($m.elite.risks).Count -eq 2 -and @($av[0].variables).Count -eq 2 }
    } finally { Remove-Item -LiteralPath $progDir -Recurse -Force -ErrorAction SilentlyContinue }
    # --- Plan 24 step 3: Ebisu's stock from the wiki, wiki pictures, the "seen" mark, Varzia's prices ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Wiki.psm1') -Force
    # --- Plan 26: the local AI is opt-in; its set-up facts and test question (a stand-in program, never the PC's own) ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Cephalon.psm1') -Force
    Test-Check 'Plan 26: free graphics memory comes from the made-up facts in a test (never the PC''s own tool); with no figure, or no AI program to ask, a question is not held back' {
        $facts = $env:PANTHEON_PC_FACTS; $keep = [System.IO.File]::ReadAllText($facts)
        $none = Get-PantheonGpuFreeGb
        [System.IO.File]::WriteAllText($facts, '{"gpu":"A made-up card","gpuGb":6,"gpuFreeGb":1.5,"ramGb":16,"diskGb":200}', (New-Object System.Text.UTF8Encoding($false)))
        $some = Get-PantheonGpuFreeGb
        $room = Test-PantheonCephalonRoom -Server 'http://127.0.0.1:47993' -Model 'made-up:1b'
        [System.IO.File]::WriteAllText($facts, $keep, (New-Object System.Text.UTF8Encoding($false)))
        $null -eq $none -and $some -eq 1.5 -and $room.ok -eq $true -and $room.loaded -eq $false -and $null -eq $room.needGb
    }
    Test-Check 'Plan 26: a model download needs one of the guide''s models and the exact typed words; with the AI program off nothing is asked' {
        $st = @{}; $was = $env:PANTHEON_OLLAMA; $env:PANTHEON_OLLAMA = 'off'
        $other = Start-PantheonCephalonPull -State $st -Model 'llama3.1:8b' -Typed 'download llama3.1:8b model'
        $loose = Start-PantheonCephalonPull -State $st -Model 'qwen2.5:7b' -Typed 'Download qwen2.5:7b model'
        $none = Start-PantheonCephalonPull -State $st -Model 'qwen2.5:7b' -Typed ''
        $off = Start-PantheonCephalonPull -State $st -Model 'qwen2.5:7b' -Typed ' download qwen2.5:7b model '
        $env:PANTHEON_OLLAMA = $was
        $other -eq 'badmodel' -and $loose -eq 'confirm' -and $none -eq 'confirm' -and $off -eq 'off' -and $null -eq (Get-PantheonCephalonPull -State $st) -and (Get-PantheonCephalonConfirmWords 'qwen2.5:3b') -eq 'download qwen2.5:3b model'
    }
    Test-Check 'Plan 26: the local AI is off at first: nothing is reported and a test question is refused; a bad switch value or model name is refused; another computer''s address is never taken' {
        $s = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json).settings
        $off = (Invoke-TestRequest -Path '/api/cephalon' -Headers $auth).Body | ConvertFrom-Json
        $refused = Invoke-TestRequest -Path '/api/cephalon/test' -Method 'POST' -Headers $auth -Body '{}'
        $bad1 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalon":"maybe"}'
        $bad2 = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalonModel":"a model; rm"}'
        $was = $env:PANTHEON_OLLAMA
        $env:PANTHEON_OLLAMA = 'http://example.com:80'; $far = Get-PantheonCephalonServer
        $env:PANTHEON_OLLAMA = 'off'; $none = Get-PantheonCephalonServer
        $env:PANTHEON_OLLAMA = $was
        $s.cephalon -eq 'off' -and $s.cephalonModel -eq '' -and $off.setting -eq 'off' -and @($off.PSObject.Properties.Name).Count -eq 1 -and $refused.Status -eq 403 -and $bad1.Status -eq 400 -and $bad2.Status -eq 400 -and
            $far -eq 'http://127.0.0.1:11434' -and $null -eq $none -and (Get-PantheonCephalonServer) -eq $was -and
            (Invoke-TestRequest -Path '/api/cephalon').Status -eq 401 -and (Invoke-TestRequest -Path '/api/cephalon' -Method 'POST' -Headers $auth).Status -eq 405
    }
    Test-Check 'Plan 26: switched on with no program on the PC: not installed, not running, the PC''s facts given; with a stand-in program: its chat models listed (a bad name dropped), a model chosen, the test question answered in the background; a turn of a question passed on and its reply given once; a turn that is not a list, has an unknown role or a bad tool is refused; switched off, questions are refused' {
        $on = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalon":"on"}'
        $bare = (Invoke-TestRequest -Path '/api/cephalon' -Headers $auth).Body | ConvertFrom-Json
        $noModel = Invoke-TestRequest -Path '/api/cephalon/test' -Method 'POST' -Headers $auth -Body '{}'
        $fake = [powershell]::Create()
        [void]$fake.AddScript({
            $l = New-Object System.Net.HttpListener; $l.Prefixes.Add('http://127.0.0.1:47994/'); $l.Start()
            try {
                for ($i = 0; $i -lt 80; $i++) {
                    $c = $l.GetContext(); $p = $c.Request.Url.AbsolutePath
                    $body = switch ($p) {
                        '/api/version' { '{"version":"0.0.1-test"}' }
                        '/api/tags' { '{"models":[{"name":"tiny:1b","size":1073741824,"details":{"family":"tiny","parameter_size":"1B"}},{"name":"nomic-embed-text:latest","size":274000000,"details":{"family":"nomic-bert","parameter_size":"137M"}},{"name":"bad name!","size":5,"details":{}}]}' }
                        '/api/chat' { '{"message":{"role":"assistant","content":"I am <b>ready</b>."}}' }
                        '/stop' { 'bye' }
                        default { '{}' }
                    }
                    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body); $c.Response.ContentType = 'application/json'; $c.Response.OutputStream.Write($bytes, 0, $bytes.Length); $c.Response.Close()
                    if ($p -eq '/stop') { break }
                }
            } finally { $l.Stop() }
        })
        $handle = $fake.BeginInvoke()
        Start-Sleep -Milliseconds 600
        $was = $env:PANTHEON_OLLAMA; $env:PANTHEON_OLLAMA = 'http://127.0.0.1:47994'
        try {
            $live = (Invoke-TestRequest -Path '/api/cephalon' -Headers $auth).Body | ConvertFrom-Json
            $pick = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalonModel":"tiny:1b"}'
            $start = Invoke-TestRequest -Path '/api/cephalon/test' -Method 'POST' -Headers $auth -Body '{}'
            $test = $null
            for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 250; $now = (Invoke-TestRequest -Path '/api/cephalon' -Headers $auth).Body | ConvertFrom-Json; if ($now.test -and -not $now.test.running) { $test = $now.test; break } }
            # A turn of a question: the messages and tools go as two JSON texts; the model's reply comes back as it is.
            $turnBody = ConvertTo-Json -Compress @{ messages = '[{"role":"system","content":"s"},{"role":"user","content":"Do I own Rhino?"}]'; tools = '[{"type":"function","function":{"name":"do_i_own","description":"d","parameters":{"type":"object","properties":{},"required":[]}}}]' }
            $ask = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body $turnBody
            $turn = $null
            for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 250; $now = (Invoke-TestRequest -Path '/api/cephalon/reply' -Headers $auth).Body | ConvertFrom-Json; if (-not $now.running) { $turn = $now; break } }
            $gone = (Invoke-TestRequest -Path '/api/cephalon/reply' -Headers $auth).Body | ConvertFrom-Json
            $badRole = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ messages = '[{"role":"boss","content":"x"}]'; tools = '' })
            $notList = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ messages = '{"role":"user","content":"x"}'; tools = '' })
            $badTool = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ messages = '[{"role":"user","content":"x"}]'; tools = '[{"type":"function","function":{"name":"Run Me!"}}]' })
            # (s57) The page sends 13 lookups now; more than 20 are refused.
            $oneTool = '{"type":"function","function":{"name":"get_x","description":"d","parameters":{"type":"object","properties":{},"required":[]}}}'
            $tooMany = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ messages = '[{"role":"user","content":"x"}]'; tools = '[' + ((1..21 | ForEach-Object { $oneTool }) -join ',') + ']' })
            # Stop with nothing out stops nothing; "free the memory" asks the program to let go of the model.
            $stopNone = (Invoke-TestRequest -Path '/api/cephalon/stop' -Method 'POST' -Headers $auth -Body '{}').Body | ConvertFrom-Json
            $unload = (Invoke-TestRequest -Path '/api/cephalon/unload' -Method 'POST' -Headers $auth -Body '{}').Body | ConvertFrom-Json
            $turnOk = $stopNone.stopped -eq $false -and $unload.ok -eq $true -and (Invoke-TestRequest -Path '/api/cephalon/stop' -Headers $auth).Status -eq 405 -and $ask.Status -eq 202 -and $turn -and $turn.ok -eq $true -and ($turn.reply | ConvertFrom-Json).message.content -eq 'I am <b>ready</b>.' -and $gone.none -eq $true -and
                $badRole.Status -eq 400 -and $notList.Status -eq 400 -and $badTool.Status -eq 400 -and $tooMany.Status -eq 400
        } finally {
            try { [void](Invoke-PantheonCephalonRequest -Server 'http://127.0.0.1:47994' -Path '/stop' -TimeoutMs 1500) } catch { }
            $env:PANTHEON_OLLAMA = $was
            try { $fake.Stop() } catch { }; $fake.Dispose()
        }
        $offAgain = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalon":"off","cephalonModel":""}'
        $askOff = Invoke-TestRequest -Path '/api/cephalon/ask' -Method 'POST' -Headers $auth -Body '{"messages":"[]","tools":""}'
        $replyOff = Invoke-TestRequest -Path '/api/cephalon/reply' -Headers $auth
        $unloadOff = Invoke-TestRequest -Path '/api/cephalon/unload' -Method 'POST' -Headers $auth -Body '{}'
        $names = @($live.models | ForEach-Object { $_.name }) -join ','
        $on.Status -eq 200 -and $bare.setting -eq 'on' -and $bare.installed -eq $false -and $bare.running -eq $false -and @($bare.models).Count -eq 0 -and $bare.pc.gpuGb -eq 6 -and $bare.pc.ramGb -eq 16 -and $noModel.Status -eq 400 -and
            $live.running -eq $true -and $live.installed -eq $true -and $live.version -eq '0.0.1-test' -and $names -eq 'tiny:1b,nomic-embed-text:latest' -and $live.models[0].chat -eq $true -and $live.models[1].chat -eq $false -and $live.models[0].sizeGb -eq 1 -and
            $pick.Status -eq 200 -and $start.Status -eq 202 -and $test -and $test.ok -eq $true -and $test.model -eq 'tiny:1b' -and $test.answer -eq 'I am  b ready /b .' -and $offAgain.Status -eq 200 -and $turnOk -and $askOff.Status -eq 403 -and $replyOff.Status -eq 403 -and $unloadOff.Status -eq 403 -and
            ((Invoke-TestRequest -Path '/api/cephalon' -Headers $auth).Body | ConvertFrom-Json).setting -eq 'off'
    }
    Test-Check 'Plan 26: the conversation trail: an exchange is kept with its lookups (fields cut to size, unknown ones dropped), a mark and note join it, the newest comes first; nothing is added while the local AI is off; a bad mark is refused; deleting empties it' {
        $entry = '{"question":"Do I own Rhino?","answer":"No.","model":"tiny:1b","page":"Athena","tab":"Now","seconds":1.26,"turns":2,"sentBack":["lookup","nonsense"],"secret":"dropped","lookups":[{"name":"do_i_own","args":"{}","found":true,"source":"account","words":["No: you do not own Rhino."]}]}'
        $whileOff = Invoke-TestRequest -Path '/api/cephalon/trail' -Method 'POST' -Headers $auth -Body $entry
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalon":"on"}')
        $a = (Invoke-TestRequest -Path '/api/cephalon/trail' -Method 'POST' -Headers $auth -Body $entry).Body | ConvertFrom-Json
        $b = (Invoke-TestRequest -Path '/api/cephalon/trail' -Method 'POST' -Headers $auth -Body ('{"question":"' + ('x' * 900) + '","answer":"y"}')).Body | ConvertFrom-Json
        $none = Invoke-TestRequest -Path '/api/cephalon/trail' -Method 'POST' -Headers $auth -Body '{"answer":"no question"}'
        $mark = Invoke-TestRequest -Path '/api/cephalon/trail/mark' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ id = $a.id; mark = 'wrong'; note = 'I do own it' })
        $badMark = Invoke-TestRequest -Path '/api/cephalon/trail/mark' -Method 'POST' -Headers $auth -Body (ConvertTo-Json -Compress @{ id = $a.id; mark = 'great'; note = '' })
        $badId = Invoke-TestRequest -Path '/api/cephalon/trail/mark' -Method 'POST' -Headers $auth -Body '{"id":"../x","mark":"right","note":""}'
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"cephalon":"off"}')
        $t = (Invoke-TestRequest -Path '/api/cephalon/trail' -Headers $auth).Body | ConvertFrom-Json
        $first = $t.entries[1]; $raw = [System.IO.File]::ReadAllText((Join-Path $env:PANTHEON_HOME 'cephalon\trail.jsonl'))
        $cleared = (Invoke-TestRequest -Path '/api/cephalon/trail/clear' -Method 'POST' -Headers $auth -Body '{}').Body | ConvertFrom-Json
        $after = (Invoke-TestRequest -Path '/api/cephalon/trail' -Headers $auth).Body | ConvertFrom-Json
        $whileOff.Status -eq 403 -and $a.id -match '^c[0-9a-f]{8,20}$' -and $b.id -and $none.Status -eq 400 -and $mark.Status -eq 200 -and $badMark.Status -eq 400 -and $badId.Status -eq 400 -and
            $t.total -eq 2 -and $t.entries[0].question.Length -eq 600 -and $first.id -eq $a.id -and $first.mark -eq 'wrong' -and $first.note -eq 'I do own it' -and $first.page -eq 'Athena' -and $first.seconds -eq 1.3 -and
            (@($first.sentBack) -join ',') -eq 'lookup' -and $first.lookups[0].words[0] -eq 'No: you do not own Rhino.' -and $raw -notmatch 'dropped' -and $cleared.cleared -eq 1 -and $after.total -eq 0 -and
            (Invoke-TestRequest -Path '/api/cephalon/trail').Status -eq 401
    }
    Test-Check 'Plan 24: the wiki''s report of Acrithis''s picks is read by default (made-up file), kept, and not asked again within three hours; bad lines are dropped; a web page is not a report' {
        $s0 = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json).settings.wikiData
        $a1 = (Invoke-TestRequest -Path '/api/ebisu/stock' -Headers $auth).Body | ConvertFrom-Json
        $a2 = (Invoke-TestRequest -Path '/api/ebisu/stock' -Headers $auth).Body | ConvertFrom-Json
        $asked = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') | Where-Object { $_ -match 'acrithis' }).Count
        $page = ConvertFrom-PantheonAcrithisReport -Text '<!DOCTYPE html><html>AcrithisObserved|2026-11-24}</html>'
        $good = ConvertFrom-PantheonAcrithisReport -Text '{{AcrithisObserved|2026-11-24}}{{AcrithisItem1|Kuva}}'
        $s0 -eq 'on' -and $a1.setting -eq 'on' -and (@($a1.acrithis.items) -join ',') -eq 'Kuva,Enigma Sense' -and $a1.acrithis.observedAt -gt 1700000000000 -and $a1.problem -eq '' -and $a1.fetchedAt -gt 0 -and
            $a2.fetchedAt -eq $a1.fetchedAt -and $asked -eq 1 -and (Test-Path (Join-Path $env:PANTHEON_HOME 'wiki\acrithis.json')) -and $null -eq $page -and $good.observedAt -eq 1795478400000 -and
            (Invoke-TestRequest -Path '/api/ebisu/stock').Status -eq 401 -and (Invoke-TestRequest -Path '/api/ebisu/stock' -Method 'POST' -Headers $auth).Status -eq 405
    }
    Test-Check 'Plan 33: the Coda and Tenet element bonus is read from the wiki''s tables (made-up files) with each page''s last edit, kept, and not asked again within 2 hours; bad rows are dropped' {
        $v1 = ((Invoke-TestRequest -Path '/api/ebisu/stock' -Headers $auth).Body | ConvertFrom-Json).valence
        $asked = @(Get-Content (Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl') | Where-Object { $_ -match 'tenet\.txt|coda\.txt|valence-edits' }).Count
        $t = @($v1.tenet.rows); $a = @($v1.coda.a); $b = @($v1.coda.b)
        $ok = $v1.problem -eq '' -and $v1.fetchedAt -gt 0 -and $t.Count -eq 1 -and $t[0].name -eq 'Tenet Madeup' -and $t[0].element -eq 'Heat' -and $t[0].pct -eq 40.5 -and $v1.tenet.editedAt -eq 1795773600000 -and
            $a.Count -eq 1 -and $a[0].name -eq 'Coda Madeup' -and $b.Count -eq 2 -and $b[1].element -eq 'Magnetic' -and $v1.coda.editedAt -eq 1795168800000 -and $asked -eq 3 -and
            (Test-Path (Join-Path $env:PANTHEON_HOME 'wiki\valence.json')) -and (ConvertFrom-PantheonValenceTable -Text '<!DOCTYPE html><html></html>').Count -eq 0
        if (-not $ok) { throw "v=$($v1 | ConvertTo-Json -Compress -Depth 5) asked=$asked" }
        $ok
    }
    Test-Check 'Plan 24: a wiki picture is given only for a file the shop table names, kept after its first use, and a web page in its place is refused' {
        $ok = Invoke-TestRequest -Path '/wikipic?file=Ruhang.png'
        $kept = @(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_HOME 'pictures\wikishop') -File -ErrorAction SilentlyContinue).Count
        $unknown = Invoke-TestRequest -Path '/wikipic?file=NotInTheTable.png'
        $escape = Invoke-TestRequest -Path '/wikipic?file=..%2F..%2Fsettings.json'
        $ok.Status -eq 200 -and $ok.Headers['Content-Type'] -eq 'image/png' -and $kept -eq 1 -and $unknown.Status -eq 404 -and $escape.Status -eq 404 -and
            (Invoke-TestRequest -Path '/wikipic?file=Ruhang.png' -Method 'POST').Status -eq 405
    }
    Test-Check 'Plan 24: with the wiki setting off nothing new is asked (a kept picture is still given, the kept report still shown); a bad value is refused' {
        $bad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"wikiData":"sometimes"}'
        $off = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"wikiData":"off"}'
        Remove-Item -LiteralPath (Join-Path $env:PANTHEON_HOME 'wiki\acrithis.json') -Confirm:$false
        $none = (Invoke-TestRequest -Path '/api/ebisu/stock' -Headers $auth).Body | ConvertFrom-Json
        $keptPic = Invoke-TestRequest -Path '/wikipic?file=Ruhang.png'
        Copy-Item -LiteralPath (Join-Path $env:PANTHEON_WIKI 'Ruhang.png') -Destination (Join-Path $env:PANTHEON_WIKI 'Peye.png')
        $newPic = Invoke-TestRequest -Path '/wikipic?file=Peye.png'
        $on = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"wikiData":"on"}'
        $again = Invoke-TestRequest -Path '/wikipic?file=Peye.png'
        $ok = $bad.Status -eq 400 -and $off.Status -eq 200 -and $none.setting -eq 'off' -and $null -eq $none.acrithis -and $keptPic.Status -eq 200 -and $newPic.Status -eq 404 -and $on.Status -eq 200 -and $again.Status -eq 200
        if (-not $ok) { throw "bad=$($bad.Status) off=$($off.Status) setting=$($none.setting) acrithis=$($null -eq $none.acrithis) kept=$($keptPic.Status) new=$($newPic.Status) on=$($on.Status) again=$($again.Status)" }
        $ok
    }
    Test-Check 'Plan 24: a web page where a picture was asked for is refused, and no new wiki picture is asked for a while after it (kept ones are still given)' {
        $page = Invoke-TestRequest -Path '/wikipic?file=Jai.png'
        Copy-Item -LiteralPath (Join-Path $env:PANTHEON_WIKI 'Ruhang.png') -Destination (Join-Path $env:PANTHEON_WIKI 'Korb.png')
        $paused = Invoke-TestRequest -Path '/wikipic?file=Korb.png'
        $page.Status -eq 404 -and $paused.Status -eq 404 -and (Invoke-TestRequest -Path '/wikipic?file=Ruhang.png').Status -eq 200 -and
            @(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_HOME 'pictures\wikishop') -File).Count -eq 2
    }
    Test-Check 'Plan 24: the "new syndicate items" mark of an account: none at first, kept as counts by game id, bad tables and unknown accounts refused' {
        $none = (Invoke-TestRequest -Path "/api/ebisu/seen?key=$key1" -Headers $auth).Body | ConvertFrom-Json
        $set = Invoke-TestRequest -Path '/api/ebisu/seen' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","seen":{"item|/Lotus/Types/Items/SyndicateDogTags/RedVeilDogTag":7,"fish|/Lotus/Types/Items/Fish/Eidolon/DayCommonFishAItem|S":4,"new|/Lotus/Types/Items/MiscItems/X":0}}')
        $got = ($set.Body | ConvertFrom-Json)
        $bad = @(('{"key":"' + $key1 + '","seen":{"item|../../x":1}}'), ('{"key":"' + $key1 + '","seen":{"item|/Lotus/A":"many"}}'), ('{"key":"' + $key1 + '","seen":[1,2]}'), ('{"key":"' + $key1 + '"}'),
            ('{"key":"' + ('0' * 64) + '","seen":{}}'), '{"key":"not-a-key","seen":{}}') | ForEach-Object { (Invoke-TestRequest -Path '/api/ebisu/seen' -Method 'POST' -Headers $auth -Body $_).Status }
        $after = (Invoke-TestRequest -Path "/api/ebisu/seen?key=$key1" -Headers $auth).Body | ConvertFrom-Json
        $unknown = (Invoke-TestRequest -Path ('/api/ebisu/seen?key=' + ('0' * 64)) -Headers $auth).Status
        $ok = $none.known -eq $false -and @($none.seen.PSObject.Properties).Count -eq 0 -and $set.Status -eq 200 -and $got.known -eq $true -and $got.seen.'item|/Lotus/Types/Items/SyndicateDogTags/RedVeilDogTag' -eq 7 -and
            @($bad | Where-Object { $_ -ne 400 }).Count -eq 0 -and @($bad).Count -eq 6 -and @($after.seen.PSObject.Properties).Count -eq 3 -and $after.at -gt 0 -and
            $unknown -eq 404 -and (Invoke-TestRequest -Path "/api/ebisu/seen?key=$key1").Status -eq 401 -and
            (Test-Path (Join-Path $env:PANTHEON_HOME "accounts\$key1\ebisu-seen.json"))
        if (-not $ok) { throw "none=$($none | ConvertTo-Json -Compress) set=$($set.Status) $($set.Body) bad=$($bad -join ',') after=$($after | ConvertTo-Json -Compress) unknown=$unknown" }
        $ok
    }
    Test-Check 'Plan 24: the shopping list of an account: empty at first, kept whole, emptied again; a bad entry or an unknown account is refused' {
        $none = (Invoke-TestRequest -Path "/api/ebisu/list?key=$key1" -Headers $auth).Body | ConvertFrom-Json
        $set = Invoke-TestRequest -Path '/api/ebisu/list' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","items":[{"tag":"CetusSyndicate","vendor":"Hok","name":"Ruhang Blueprint","cost":1000,"currency":"standing","addedAt":1800000000000,"extra":"dropped"},{"tag":"DevilsTriad","vendor":"Marie (rotating offer)","name":"15 Ren Hypercore","cost":null,"currency":""}]}')
        $got = @(($set.Body | ConvertFrom-Json).items)
        $bad = @(('{"key":"' + $key1 + '","items":[{"tag":"../x","name":"A"}]}'), ('{"key":"' + $key1 + '","items":[{"tag":"Cetus","name":"<b>A</b>"}]}'), ('{"key":"' + $key1 + '","items":[{"tag":"Cetus","name":"A","cost":"lots"}]}'),
            ('{"key":"' + $key1 + '","items":[{"tag":"Cetus"}]}'), ('{"key":"' + $key1 + '"}'), ('{"key":"' + ('0' * 64) + '","items":[]}')) | ForEach-Object { (Invoke-TestRequest -Path '/api/ebisu/list' -Method 'POST' -Headers $auth -Body $_).Status }
        $kept = @(((Invoke-TestRequest -Path "/api/ebisu/list?key=$key1" -Headers $auth).Body | ConvertFrom-Json).items)
        $empty = Invoke-TestRequest -Path '/api/ebisu/list' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","items":[]}')
        $ok = @($none.items).Count -eq 0 -and $set.Status -eq 200 -and $got.Count -eq 2 -and $got[0].key -eq 'CetusSyndicate|Hok|Ruhang Blueprint|1000|standing' -and $got[0].cost -eq 1000 -and @($got[0].PSObject.Properties.Name) -notcontains 'extra' -and
            $got[1].key -eq 'DevilsTriad|Marie (rotating offer)|15 Ren Hypercore||' -and $null -eq $got[1].cost -and @($bad | Where-Object { $_ -ne 400 }).Count -eq 0 -and @($bad).Count -eq 6 -and $kept.Count -eq 2 -and
            $empty.Status -eq 200 -and @(($empty.Body | ConvertFrom-Json).items).Count -eq 0 -and (Invoke-TestRequest -Path "/api/ebisu/list?key=$key1").Status -eq 401 -and
            (Invoke-TestRequest -Path ('/api/ebisu/list?key=' + ('0' * 64)) -Headers $auth).Status -eq 404
        if (-not $ok) { throw "none=$(@($none.items).Count) set=$($set.Status) $($set.Body) bad=$($bad -join ',') kept=$($kept.Count) empty=$($empty.Status) $($empty.Body)" }
        $ok
    }
    Test-Check 'Plan 33: the items and categories an account hid from the shops: none at first, kept whole (a key twice once), emptied again; a bad key, name or category, or an unknown account, is refused' {
        $none = (Invoke-TestRequest -Path "/api/ebisu/hidden?key=$key1" -Headers $auth).Body | ConvertFrom-Json
        $set = Invoke-TestRequest -Path '/api/ebisu/hidden' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","items":[{"key":"ruhangblueprint","name":"Ruhang Blueprint","extra":"dropped"},{"key":"ruhangblueprint","name":"Ruhang Blueprint"},{"key":"10000kuva","name":"10,000 Kuva"}],"cats":["decor","scenes","decor"]}')
        $got = $set.Body | ConvertFrom-Json
        $bad = @(('{"key":"' + $key1 + '","items":[{"key":"Ruhang","name":"A"}]}'), ('{"key":"' + $key1 + '","items":[{"key":"a","name":"<b>A</b>"}]}'), ('{"key":"' + $key1 + '","items":[{"key":"a"}]}'),
            ('{"key":"' + $key1 + '","cats":["all"]}'), ('{"key":"' + $key1 + '","items":"x"}'), ('{"key":"' + ('0' * 64) + '","items":[]}')) | ForEach-Object { (Invoke-TestRequest -Path '/api/ebisu/hidden' -Method 'POST' -Headers $auth -Body $_).Status }
        $kept = (Invoke-TestRequest -Path "/api/ebisu/hidden?key=$key1" -Headers $auth).Body | ConvertFrom-Json
        $empty = Invoke-TestRequest -Path '/api/ebisu/hidden' -Method 'POST' -Headers $auth -Body ('{"key":"' + $key1 + '","items":[],"cats":[]}')
        $ok = @($none.items).Count -eq 0 -and @($none.cats).Count -eq 0 -and $set.Status -eq 200 -and @($got.items).Count -eq 2 -and @($got.items)[1].name -eq '10,000 Kuva' -and @(@($got.items)[0].PSObject.Properties.Name) -notcontains 'extra' -and
            (@($got.cats) -join ',') -eq 'decor,scenes' -and @($bad | Where-Object { $_ -ne 400 }).Count -eq 0 -and @($kept.items).Count -eq 2 -and $empty.Status -eq 200 -and @(($empty.Body | ConvertFrom-Json).items).Count -eq 0 -and
            (Invoke-TestRequest -Path "/api/ebisu/hidden?key=$key1").Status -eq 401 -and (Invoke-TestRequest -Path ('/api/ebisu/hidden?key=' + ('0' * 64)) -Headers $auth).Status -eq 404
        if (-not $ok) { throw "set=$($set.Status) $($set.Body) bad=$($bad -join ',') kept=$($kept | ConvertTo-Json -Compress) empty=$($empty.Status)" }
        $ok
    }
    # --- Plan 24 step 5: the shop-table builder, on a made-up wiki page, item list and config (nothing goes online) ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Shops.psm1') -Force
    $sbFix = Join-Path $repoRoot 'tests\fixtures\shopbuild'
    $sbWork = Join-Path $scratch 'shopbuild'
    New-Item -ItemType Directory -Path (Join-Path $sbWork 'helper') -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $repoRoot 'helper\Pantheon.ShopBuilder.ps1'), (Join-Path $repoRoot 'helper\Pantheon.WareCategory.ps1') -Destination (Join-Path $sbWork 'helper')
    Copy-Item -LiteralPath (Join-Path $sbFix 'shops') -Destination (Join-Path $sbWork 'helper') -Recurse
    $sbBuild = { param($before) Invoke-PantheonShopBuild -HelperRoot (Join-Path $sbWork 'helper') -ExportFolder (Join-Path $sbFix 'export') -BeforeTable $before -OutTable (Join-Path $sbWork 'shops.json') -OutReport (Join-Path $sbWork 'report.json') `
        -WorkFolder (Join-Path $sbWork 'work') -ItemLists (Join-Path $sbFix 'items') -WikiSource (Join-Path $sbFix 'pages') -ProgressFile (Join-Path $sbWork 'progress.json') -NowMs 1800000000000 }
    $sb1 = & $sbBuild ''
    Test-Check 'Plan 24: a table that reads too few wares is refused and nothing is written (the table in use stays)' { -not $sb1.ok -and $sb1.problem -match 'Only 4 wares' -and -not (Test-Path (Join-Path $sbWork 'shops.json')) -and $sb1.requests -eq 0 }
    $sbDetails = Read-PantheonShopJson -Path (Join-Path $sbWork 'work\details.json')
    $sbShop = $sbDetails['MadeUpSyndicate']
    Test-Check 'Plan 24: the builder reads ranks and wares from a wiki page, links them to game ids, drops a vendor''s doubled ware and applies the hand-kept notes' {
        $wares = @($sbShop['wares']); $blade = $wares | Where-Object { $_['name'] -eq 'Made Up Blade Blueprint' }; $mod = $wares | Where-Object { $_['name'] -eq 'Made Up Mod' }; $none = $wares | Where-Object { $_['name'] -eq 'Thing Nobody Lists' }
        @($sbShop['ranks']).Count -eq 3 -and $sbShop['ranks'][0]['rank'] -eq 2 -and $sbShop['ranks'][0]['title'] -eq 'Trusted' -and $sbShop['ranks'][0]['file'] -eq 'MadeUpRankTwo.png' -and
            $wares.Count -eq 4 -and @($blade).Count -eq 1 -and $blade['vendor'] -eq 'Made Up Smith' -and $blade['cost'] -eq 1000 -and $blade['currency'] -eq 'standing' -and $blade['blueprint'] -eq $true -and
            $blade['types'][0] -eq '/Lotus/Types/Recipes/MadeUpBladeBlueprint' -and $blade['product'] -eq '/Lotus/Weapons/MadeUp/Blade' -and $mod['rank'] -eq 2 -and $mod['rankTitle'] -eq 'Trusted' -and $mod['cost'] -eq 25000 -and
            $mod['types'][0] -eq '/Lotus/Upgrades/Mods/MadeUpMod' -and $mod['vendor'] -eq 'General offerings' -and @($none['types']).Count -eq 0 -and $none['extra'] -match '^Price not published' -and
            (Get-Content (Join-Path $sbWork 'progress.json') -Raw) -match '"phase":"written"'
    }
    $sbLimits = Read-PantheonShopJson -Path (Join-Path $sbFix 'shops\purchase-limits.json'); $sbBundles = Read-PantheonShopJson -Path (Join-Path $sbFix 'shops\bundle-contents.json')
    $sbTable = ConvertTo-PantheonShopTable -Details $sbDetails -Limits $sbLimits -Bundles $sbBundles -NowMs 1800000000000
    Test-Check 'Plan 24: the table for the page keeps only what says something, and every link is checked a second way against DE''s game data (a different name and an unknown id are listed, not guessed)' {
        $w = @($sbTable.shops['MadeUpSyndicate'].wares); $mod = $w | Where-Object { $_['name'] -eq 'Made Up Mod' }; $none = $w | Where-Object { $_['name'] -eq 'Thing Nobody Lists' }
        $names = Get-PantheonExportNames -ExportFolder (Join-Path $sbFix 'export')
        $bad = @(Test-PantheonShopLinks -Details $sbDetails -ExportNames $names -Config (Read-PantheonShopJson -Path (Join-Path $sbFix 'shops\builder-config.json')))
        $names.Remove('/Lotus/Upgrades/Mods/MadeUpMod'); $pics = New-Object 'System.Collections.Generic.HashSet[string]'
        $gone = @(Test-PantheonShopLinks -Details $sbDetails -ExportNames $names -Config $null -PictureIds $pics)
        [void]$pics.Add('/Lotus/Upgrades/Mods/MadeUpMod')
        $pictured = @(Test-PantheonShopLinks -Details $sbDetails -ExportNames $names -Config $null -PictureIds $pics)
        $sbTable.counts.wares -eq 4 -and $sbTable.counts.linked -eq 3 -and -not $mod.Contains('rotation') -and -not $mod.Contains('blueprint') -and -not $none.Contains('types') -and $sbTable.limits['MadeUpSyndicate'][0]['per'] -eq 'week' -and
            $bad.Count -eq 1 -and $bad[0].kind -eq 'nameDiffers' -and $bad[0].ware -eq 'Made Up Decoration' -and $bad[0].note -match 'Something Else Entirely' -and
            @($gone | Where-Object { $_.kind -eq 'unknownId' }).Count -eq 1 -and @($pictured | Where-Object { $_.kind -eq 'unknownId' }).Count -eq 0
    }
    Test-Check 'Plan 33: the builder marks a ware Tradeable when AlecaFrame''s item list says its item is, and the table keeps the mark' {
        $dw = @($sbShop['wares']); $tw = @($sbTable.shops['MadeUpSyndicate'].wares)
        $dMod = $dw | Where-Object { $_['name'] -eq 'Made Up Mod' }; $dBlade = $dw | Where-Object { $_['name'] -eq 'Made Up Blade Blueprint' }
        $tMod = $tw | Where-Object { $_['name'] -eq 'Made Up Mod' }; $tBlade = $tw | Where-Object { $_['name'] -eq 'Made Up Blade Blueprint' }
        $dMod['trade'] -eq $true -and $null -eq $dBlade['trade'] -and $tMod['trade'] -eq $true -and $null -eq $tBlade['trade']
    }
    Test-Check 'Plan 33: the builder files every ware under a category by S&V''s rule (a mod, a weapon blueprint, a decoration), and the table keeps it' {
        $tw = @($sbTable.shops['MadeUpSyndicate'].wares); $c = @{}; foreach ($x in $tw) { $c[[string]$x['name']] = [string]$x['cat'] }
        $c['Made Up Mod'] -eq 'mods' -and $c['Made Up Blade Blueprint'] -eq 'weapons' -and $c['Made Up Decoration'] -eq 'decor' -and $c['Thing Nobody Lists'] -ne ''
    }
    Test-Check 'Plan 33: the builder writes an augment''s search words (its Warframe, "augment", the ability, its type), and the table keeps them' {
        $m = @($sbTable.shops['MadeUpSyndicate'].wares) | Where-Object { $_['name'] -eq 'Made Up Mod' }
        [string]$m['terms'] -eq 'Madeupframe augment Made Up Power Warframe Mod'
    }
    Test-Check 'Plan 24: what changed against the table before is listed, and a shop that lost most of its wares keeps its old list (the drop guard)' {
        $old = Read-PantheonShopJson -Path (& { $p = Join-Path $sbWork 'old.json'; Write-PantheonShopJson -Path $p -Data $sbTable; $p })
        $new = Read-PantheonShopJson -Path (Join-Path $sbWork 'old.json')
        $list = New-Object System.Collections.ArrayList
        foreach ($x in @($new['shops']['MadeUpSyndicate']['wares'])) { if ($x['name'] -eq 'Made Up Mod') { $x['cost'] = 30000 }; if ($x['name'] -ne 'Thing Nobody Lists') { [void]$list.Add($x) } }
        [void]$list.Add(@{ name = 'Brand New Ware'; cost = 1; currency = 'standing' })
        $new['shops']['MadeUpSyndicate']['wares'] = $list.ToArray()
        $c = Compare-PantheonShopTables -Old $old -New $new
        $big = Read-PantheonShopJson -Path (Join-Path $sbWork 'old.json')
        $big['shops']['MadeUpSyndicate']['wares'] = @(1..12 | ForEach-Object { @{ name = "Ware $_"; cost = $_; currency = 'standing' } })
        $shrunk = Read-PantheonShopJson -Path (Join-Path $sbWork 'old.json')
        $d = Compare-PantheonShopTables -Old $big -New $shrunk
        $fixed = @(Repair-PantheonShopDrops -Old $big -New $shrunk -Dropped $d.dropped)
        @($c.shops).Count -eq 1 -and @($c.shops[0].added).Count -eq 2 -and @($c.shops[0].removed).Count -eq 2 -and @($c.dropped).Count -eq 0 -and
            (@($d.dropped) -join ',') -eq 'MadeUpSyndicate' -and $fixed.Count -eq 1 -and @($shrunk['shops']['MadeUpSyndicate']['wares']).Count -eq 12
    }
    Test-Check 'Plan 24: the shop table can be built on this PC in the background; a build that reads too little is refused and the shipped table stays; with the wiki setting off no build starts' {
        $s0 = (Invoke-TestRequest -Path '/api/ebisu/shops' -Headers $auth).Body | ConvertFrom-Json
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"wikiData":"off"}')
        $off = Invoke-TestRequest -Path '/api/ebisu/shops/build' -Method 'POST' -Headers $auth
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"wikiData":"on"}')
        $env:PANTHEON_SHOP_ITEMS = Join-Path $sbFix 'items'
        $go = Invoke-TestRequest -Path '/api/ebisu/shops/build' -Method 'POST' -Headers $auth
        $s1 = $null
        for ($i = 0; $i -lt 150; $i++) { Start-Sleep -Milliseconds 400; $s1 = (Invoke-TestRequest -Path '/api/ebisu/shops' -Headers $auth).Body | ConvertFrom-Json; if (-not $s1.running -and $s1.report) { break } }
        Remove-Item Env:PANTHEON_SHOP_ITEMS -ErrorAction SilentlyContinue
        $ok = $s0.own -eq $false -and $s0.running -eq $false -and $null -eq $s0.report -and $off.Status -eq 403 -and $go.Status -eq 202 -and ($go.Body | ConvertFrom-Json).result -eq 'started' -and
            $s1.running -eq $false -and $s1.report.ok -eq $false -and $s1.report.problem -match 'wares were read' -and $s1.own -eq $false -and
            (Invoke-TestRequest -Path '/api/ebisu/shops/table' -Headers $auth).Status -eq 404 -and (Invoke-TestRequest -Path '/api/ebisu/shops').Status -eq 401 -and
            (Invoke-TestRequest -Path '/api/ebisu/shops/build' -Method 'POST').Status -eq 401 -and (Invoke-TestRequest -Path '/api/ebisu/shops/build' -Headers $auth).Status -eq 405
        if (-not $ok) { throw "s0=$($s0 | ConvertTo-Json -Compress -Depth 4) off=$($off.Status) go=$($go.Status) $($go.Body) s1=$($s1 | ConvertTo-Json -Compress -Depth 4)" }
        $ok
    }
    $vaultDir = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-vault-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $vaultDir | Out-Null
    try {
        $vaultFile = Join-Path $vaultDir 'worldstate.json'
        [IO.File]::WriteAllText($vaultFile, '{"Time":1700000000,"PrimeVaultTraders":[{"Activation":{"$date":{"$numberLong":"1700000000000"}},"Expiry":{"$date":{"$numberLong":"1702000000000"}},"EvergreenManifest":[{"ItemType":"/Lotus/StoreItems/Types/Game/Projections/T1VoidProjectionA","RegularPrice":1}],"Manifest":[{"ItemType":"/Lotus/StoreItems/Powersuits/Mag/MagPrime","PrimePrice":3},{"ItemType":"<script>","PrimePrice":3},{"ItemType":"/Lotus/StoreItems/Weapons/Boar","PrimePrice":"lots"}]}]}', (New-Object System.Text.UTF8Encoding($false)))
        $vv = (Get-PantheonWorldView -Path $vaultFile).vault
        Test-Check 'Plan 24: the world view gives Varzia''s wares with their prices (Aya or Regal Aya, always here or this rotation); a bad id is dropped' {
            @($vv.wares).Count -eq 3 -and $vv.wares[0].always -eq $true -and $vv.wares[0].regal -eq $false -and $vv.wares[0].price -eq 1 -and $vv.wares[1].item -eq '/Lotus/StoreItems/Powersuits/Mag/MagPrime' -and
            $vv.wares[1].regal -eq $true -and $vv.wares[1].price -eq 3 -and $vv.wares[1].always -eq $false -and $vv.wares[2].price -eq 0 -and $vv.to -eq 1702000000000
        }
    } finally { Remove-Item -LiteralPath $vaultDir -Recurse -Force -ErrorAction SilentlyContinue }
    $kPost = { param($path, $body) Invoke-TestRequest -Path $path -Method 'POST' -Headers $auth -Body $body }
    Test-Check 'kairos: a task is ticked with the time, unticked again, and the checklist starts empty' {
        $empty = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state
        $on = (& $kPost '/api/kairos/tick' '{"id":"archon","done":true}')
        $read = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state
        $off = ((& $kPost '/api/kairos/tick' '{"id":"archon","done":false}').Body | ConvertFrom-Json).state
        @($empty.done.PSObject.Properties).Count -eq 0 -and @($empty.custom).Count -eq 0 -and $on.Status -eq 200 -and [long]$read.done.archon -gt 1700000000000 -and @($off.done.PSObject.Properties).Count -eq 0
    }
    Test-Check 'kairos: a task of your own is added, renamed, hidden, shown again and removed with its tick' {
        $add = (& $kPost '/api/kairos/task/save' '{"id":"ownaaaa000001","name":"  Feed the kubrow ","period":"week"}')
        $ren = ((& $kPost '/api/kairos/task/save' '{"id":"ownaaaa000001","name":"Feed the kavat","period":"day"}').Body | ConvertFrom-Json).state
        [void](& $kPost '/api/kairos/tick' '{"id":"ownaaaa000001","done":true}')
        $hid = ((& $kPost '/api/kairos/hide' '{"id":"clem","hidden":true}').Body | ConvertFrom-Json).state
        $shown = ((& $kPost '/api/kairos/hide' '{"id":"clem","hidden":false}').Body | ConvertFrom-Json).state
        $gone = (& $kPost '/api/kairos/task/delete' '{"id":"ownaaaa000001"}')
        $after = ($gone.Body | ConvertFrom-Json).state
        $add.Status -eq 200 -and (@(($add.Body | ConvertFrom-Json).state.custom)[0].name -eq 'Feed the kubrow') -and @($ren.custom).Count -eq 1 -and @($ren.custom)[0].name -eq 'Feed the kavat' -and @($ren.custom)[0].period -eq 'day' -and
        @($hid.hidden).Count -eq 1 -and @($hid.hidden)[0] -eq 'clem' -and @($shown.hidden).Count -eq 0 -and $gone.Status -eq 200 -and @($after.custom).Count -eq 0 -and @($after.done.PSObject.Properties).Count -eq 0 -and
        (& $kPost '/api/kairos/task/delete' '{"id":"ownaaaa000001"}').Status -eq 404
    }
    Test-Check 'kairos: phone alerts are off until switched on with a topic; an alert goes out once, to the test file only' {
        $alertFile = $env:PANTHEON_NTFY
        $off = (& $kPost '/api/kairos/notify' '{"key":"baro:/Lotus/Test/Item:1700000000000","text":"Baro has it"}')
        $noTopic = (& $kPost '/api/kairos/phone' '{"on":true,"topic":""}')
        $badTopic = (& $kPost '/api/kairos/phone' '{"on":true,"topic":"short"}')
        $on = (& $kPost '/api/kairos/phone' '{"on":true,"topic":"made-up-topic-0001"}')
        $first = ((& $kPost '/api/kairos/notify' '{"key":"baro:/Lotus/Test/Item:1700000000000","text":"Baro has it"}').Body | ConvertFrom-Json)
        $again = ((& $kPost '/api/kairos/notify' '{"key":"baro:/Lotus/Test/Item:1700000000000","text":"Baro has it"}').Body | ConvertFrom-Json)
        $test = (& $kPost '/api/kairos/notify' '{"test":true}')
        $lines = @(Get-Content -LiteralPath $alertFile)
        $state = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state
        $log = [System.IO.File]::ReadAllText((Join-Path $env:PANTHEON_HOME 'logs\requests.jsonl'))
        $off.Status -eq 409 -and $noTopic.Status -eq 400 -and $badTopic.Status -eq 400 -and $on.Status -eq 200 -and $first.sent -eq $true -and $again.sent -eq $false -and $test.Status -eq 200 -and
        $lines.Count -eq 2 -and $lines[0] -eq "made-up-topic-0001`tBaro has it" -and $lines[1] -match 'this is a test alert' -and $state.phone.on -eq $true -and $state.phone.topic -eq 'made-up-topic-0001' -and
        $log -notmatch 'made-up-topic-0001' -and $log -match 'your topic'
    }
    Test-Check 'kairos: a bad alert key or text is refused, ticking keeps the phone setting, and switching off stops the sending' {
        $badKey = (& $kPost '/api/kairos/notify' '{"key":"a b","text":"x"}')
        $badText = (& $kPost '/api/kairos/notify' ('{"key":"alert:x:1","text":"' + ('x' * 301) + '"}'))
        [void](& $kPost '/api/kairos/tick' '{"id":"focus","done":true}')
        $kept = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state
        $offNow = (& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001"}')
        [void](& $kPost '/api/kairos/tick' '{"id":"focus","done":false}')
        $badKey.Status -eq 400 -and $badText.Status -eq 400 -and $kept.phone.on -eq $true -and @($kept.sent.PSObject.Properties).Count -eq 1 -and $offNow.Status -eq 200 -and
        (& $kPost '/api/kairos/notify' '{"key":"alert:x:2","text":"x"}').Status -eq 409 -and @(Get-Content -LiteralPath $env:PANTHEON_NTFY).Count -eq 2 -and (Invoke-TestRequest -Path '/api/kairos/phone' -Headers $auth).Status -eq 405
    }
    Test-Check 'kairos: a bad id, name, period, done or hidden is refused; reading needs the token; changing needs POST' {
        (& $kPost '/api/kairos/tick' '{"id":"BAD ID","done":true}').Status -eq 400 -and (& $kPost '/api/kairos/tick' '{"id":"archon","done":"yes"}').Status -eq 400 -and (& $kPost '/api/kairos/tick' '{"id":"archon"}').Status -eq 400 -and
        (& $kPost '/api/kairos/task/save' '{"id":"archon","name":"x","period":"day"}').Status -eq 400 -and (& $kPost '/api/kairos/task/save' '{"id":"ownaaaa000002","name":"","period":"day"}').Status -eq 400 -and
        (& $kPost '/api/kairos/task/save' ('{"id":"ownaaaa000002","name":"' + ('x' * 81) + '","period":"day"}')).Status -eq 400 -and (& $kPost '/api/kairos/task/save' '{"id":"ownaaaa000002","name":"x","period":"month"}').Status -eq 400 -and
        (& $kPost '/api/kairos/hide' '{"id":"clem","hidden":1}').Status -eq 400 -and (Invoke-TestRequest -Path '/api/kairos').Status -eq 401 -and (Invoke-TestRequest -Path '/api/kairos/tick' -Headers $auth).Status -eq 405 -and
        @(((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state.custom).Count -eq 0
    }
    # The engine tests (tests\js, about 1,300, golden values worked by hand) in the installed browser, headless, from
    # the files (2026-12-15): the page writes "PASS n" or "FAIL n of m" into its title. A throwaway profile under
    # the scratch folder; only the browser this starts is stopped. With no Chromium browser on the PC they are told
    # as not run, and PANTHEON_TEST_ENGINE=off leaves them out.
    $engPage = Join-Path $repoRoot 'tests\js\engine-tests.html'
    $engHtml = [IO.File]::ReadAllText($engPage)
    $engMissing = @([regex]::Matches($engHtml, '<script src="([^"]+)"') | ForEach-Object { $_.Groups[1].Value } |
        Where-Object { -not (Test-Path -LiteralPath (Join-Path (Split-Path $engPage) ($_ -replace '/', '\'))) })
    $engBrowser = $(if ($env:PANTHEON_TEST_ENGINE -eq 'off') { $null } else { Find-PantheonBrowser })
    $engTitle = ''; $engFails = @()
    if ($engBrowser) { try {
        $engProfile = Join-Path $scratch 'engine-browser'
        $engOut = Join-Path $scratch 'engine-tests-dom.html'
        $engUrl = 'file:///' + ($engPage -replace '\\', '/')
        $engArgs = @('--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files',
            "--user-data-dir=`"$engProfile`"", '--dump-dom', "`"$engUrl`"")
        $engProc = Start-Process -FilePath $engBrowser.exe -ArgumentList $engArgs -RedirectStandardOutput $engOut -RedirectStandardError (Join-Path $scratch 'engine-tests-err.txt') -PassThru -NoNewWindow
        if (-not $engProc.WaitForExit(120000)) { try { $engProc.Kill() } catch { } }
        # The browser's own helper processes keep the output file open a moment after it ends: read it shared.
        $engDom = ''
        for ($i = 0; $i -lt 40 -and -not $engDom; $i++) {
            try {
                $fs = [IO.File]::Open($engOut, 'Open', 'Read', 'ReadWrite')
                try { $engDom = (New-Object IO.StreamReader($fs)).ReadToEnd() } finally { $fs.Dispose() }
                if ($engDom -notmatch '</html>') { $engDom = ''; Start-Sleep -Milliseconds 250 }
            } catch { Start-Sleep -Milliseconds 250 }
        }
        $engTitle = [regex]::Match($engDom, '<title>([^<]*)</title>').Groups[1].Value
        $engFails = @($engDom -split "`n" | ForEach-Object { $_ -replace '^.*<pre[^>]*>', '' } | Where-Object { $_ -match '^FAIL ' })
        foreach ($l in ($engFails | Select-Object -First 20)) { Write-Host ('      engine test ' + [System.Net.WebUtility]::HtmlDecode($l)) }
    } catch { Write-Host ('      engine tests could not be run: ' + $_.Exception.Message) } } else { Write-Host '      engine tests not run: no Chromium browser on this PC, or PANTHEON_TEST_ENGINE=off' }
    Test-Check 'engine tests: every test file the page names is there, and in the browser every test passes (no file failed to load)' {
        $engMissing.Count -eq 0 -and (-not $engBrowser -or ($engTitle -match '^PASS \d+$' -and [int]($engTitle -replace '\D', '') -ge 1000))
    }
    # R143: the background watch runs the page's own engine files in Windows' JavaScript engine (chakra.dll).
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Watch.psm1') -Force
    $appRoot = Join-Path $repoRoot 'app'
    Test-Check 'R143: every engine file the background watch uses loads in Windows'' own JavaScript engine (no syntax it cannot read)' {
        (Test-PantheonEngineFiles -AppRoot $appRoot) -eq ''
    }
    Test-Check 'R143: an engine error comes back with its message, not as an empty answer' {
        $msg = ''; try { [void](Invoke-PantheonEngine -AppRoot $appRoot -Files @('kairos') -Globals @{} -Script 'var x = { ...{ a: 1 } };') } catch { $msg = $_.Exception.Message }
        $bad = ''; try { [void](Invoke-PantheonEngine -AppRoot $appRoot -Files @('..\x') -Globals @{} -Script '1') } catch { $bad = $_.Exception.Message }
        $msg -match 'watch step' -and $bad -match 'Not an engine file' -and (Invoke-PantheonEngine -AppRoot $appRoot -Files @() -Globals @{ __a = 'x"y' } -Script '__a + "!"') -eq 'x"y!'
    }
    Test-Check 'Portau (s59): the advice engine runs in Windows'' own JavaScript engine, as the helper calls it (made-up table)' {
        $req = [ordered]@{ board = @($null, $null, 'card', $null, $null, $null, $null, $null, 'card', $null, $null, $null, $null); mine = @('6', '10', 'Q', 'K'); theirs = @('4', '5', 'J', 'A'); myTurn = $true; locked = @() }
        $a = (Invoke-PantheonEngine -AppRoot $appRoot -Files @('portau') -Globals @{ portauState = ($req | ConvertTo-Json -Compress -Depth 3) } -Script 'JSON.stringify(PantheonPortau.advise(JSON.parse(portauState)))' -MaxMegabytes 64) | ConvertFrom-Json
        $a.play.card -eq '6' -and $a.play.points -eq 7 -and @($a.trades).Count -eq 0 -and $a.lines[0] -like 'Play 6 on 6: +7*'
    }
    # A made-up game build: a frame that needs 5 of a resource an unfinished invasion in the Kairos world above gives 3 of.
    $watchRaw = Join-Path $scratch 'watch-raw'
    [void](New-Item -ItemType Directory -Path $watchRaw -Force)
    $u8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText((Join-Path $watchRaw 'ExportRecipes.json'), '{"ExportRecipes":[{"uniqueName":"/Lotus/Test/FrameBlueprint","resultType":"/Lotus/Test/Frame","buildPrice":25000,"buildTime":60,"consumeOnUse":true,"num":1,"ingredients":[{"ItemType":"/Lotus/Types/Items/Research/EnergyComponent","ItemCount":5}]}]}', $u8)
    [System.IO.File]::WriteAllText((Join-Path $watchRaw 'ExportWarframes.json'), '{"ExportWarframes":[{"uniqueName":"/Lotus/Test/Frame","name":"Testframe"}]}', $u8)
    [System.IO.File]::WriteAllText((Join-Path $watchRaw 'ExportResources.json'), '{"ExportResources":[{"uniqueName":"/Lotus/Types/Items/Research/EnergyComponent","name":"Test Fieldron"}]}', $u8)
    [System.IO.File]::WriteAllText((Join-Path $watchRaw 'ExportRegions.json'), '{"ExportRegions":[{"uniqueName":"SolNode97","name":"Test Node","systemName":"Earth"}]}', $u8)
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Helper.psm1') -Force   # this scope's own copy, for the round
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Watch.psm1')   # the helper's -Force import reloaded it: bring it back into this scope (no -Force)
    Test-Check 'Portau: while a card is going down (on the screen, not yet steady or in the log) the advice waits, then follows the new turn' {
        # A made-up table read from made-up frames: the start card 9 (K on K advised), then this side's 6 landing while the hand still shows it.
        $helperMod = Get-Module Pantheon.Helper
        & $helperMod {
            param($AppRoot)
            $Live = New-PantheonLiveState -Path 'none'
            Add-PantheonLiveLines -Live $Live -Lines @('10.000 Script [Info]: TauBetting.lua: Message: Out: SETTINGS', '10.002 Script [Info]: TauPoker.lua: TauPoker: your turn is first')
            $script:ptSaved = @(${function:Read-PantheonPortau}, ${function:Show-PantheonPortauPanel})
            $script:ptFrame = $null; $script:ptShown = @()
            ${function:script:Read-PantheonPortau} = { param($Bitmap) $script:ptFrame }
            ${function:script:Show-PantheonPortauPanel} = { param($State, $Lines, $Window) $script:ptShown += , @($Lines) }
            $script:ptState = @{ Live = $Live; Settings = @{ AppRoot = $AppRoot } }
            $script:ptRead = {
                param([int[]]$Filled, [string[]]$Mine)
                $script:ptFrame = [pscustomobject]@{ Board = @(0..12 | ForEach-Object { if ($Filled -contains $_) { 'card' } else { '' } })
                    Mine = @($Mine | ForEach-Object { [pscustomobject]@{ Rank = $_ } }); Theirs = @('4', '5', 'J', 'A' | ForEach-Object { [pscustomobject]@{ Rank = $_ } }) }
            }
        } $appRoot
        $step = { param($ms, [int[]]$filled, [string[]]$mine) & $helperMod { param($ms, $f, $m) & $script:ptRead $f $m; Update-PantheonPortauAdvice -State $script:ptState -Bitmap $null -NowMs $ms -Window ([IntPtr]::Zero); ($script:ptShown[-1] -join ' / ') } $ms $filled $mine }
        $before = & $step 1000 @(8) @('6', '2', 'Q', 'K'); $before = & $step 1500 @(8) @('6', '2', 'Q', 'K')
        $landing = & $step 2000 @(5, 8) @('6', '2', 'Q', 'K')
        $settled = & $step 2500 @(5, 8) @('6', '2', 'Q', 'K')
        & $helperMod { ${function:script:Read-PantheonPortau} = $script:ptSaved[0]; ${function:script:Show-PantheonPortauPanel} = $script:ptSaved[1] }
        $ok = $before -match '/ Play K on K' -and $landing -match 'going down' -and $landing -notmatch 'Play|Trade' -and $settled -match 'Your opponent to play'
        if (-not $ok) { throw "before=$before landing=$landing settled=$settled" }
        $ok
    }
    $watchSettings = Get-PantheonSettings
    $watchOut = Get-PantheonWatchPath -Settings $watchSettings
    Test-Check 'R143: the watch list is worked out from the stored files: what the goals need, node names, when and from what' {
        $r = Update-PantheonWatchList -AppRoot $appRoot -RawDir $watchRaw -InventoryPath '' -GoalsJson '[{"id":"goalwatch0000001","item":"/Lotus/Test/Frame","count":1}]' -OutPath $watchOut -Signature 'test-sig' -NowMs 1700000000000
        $doc = [System.IO.File]::ReadAllText($watchOut) | ConvertFrom-Json
        $need = @($doc.list.wanted | Where-Object { $_.id -eq '/Lotus/Types/Items/Research/EnergyComponent' })
        $empty = Update-PantheonWatchList -AppRoot $appRoot -RawDir (Join-Path $scratch 'no-such-raw') -InventoryPath '' -GoalsJson '[]' -OutPath (Join-Path $scratch 'unused.json') -Signature 'x' -NowMs 1
        $r.ok -and $r.wanted -eq 3 -and $doc.signature -eq 'test-sig' -and $doc.at -eq 1700000000000 -and $doc.account -eq $false -and $need.Count -eq 1 -and $need[0].count -eq 5 -and $need[0].name -eq 'Test Fieldron' -and
        $doc.list.nodes.SolNode97 -eq 'Test Node (Earth)' -and -not $empty.ok -and $empty.problem -eq 'No game data yet' -and -not (Test-Path (Join-Path $scratch 'unused.json'))
    }
    Test-Check 'R143: the round sends what the world gives for a goal once, only while phone alerts are on, by the page''s wording' {
        $roundState = [pscustomobject]@{ Settings = $watchSettings; Watch = [pscustomobject]@{ lastSentAt = 0L } }
        $nowR = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()   # after the made-up world's booster and alert: only the invasion counts
        $before = @(Get-Content -LiteralPath $env:PANTHEON_NTFY).Count
        $whileOff = Invoke-PantheonWatchRound -State $roundState -NowMs $nowR
        [void](& $kPost '/api/kairos/phone' '{"on":true,"topic":"made-up-topic-0001"}')
        $first = Invoke-PantheonWatchRound -State $roundState -NowMs $nowR
        $again = Invoke-PantheonWatchRound -State $roundState -NowMs ($nowR + 60000)
        [void](& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001"}')
        $lines = @(Get-Content -LiteralPath $env:PANTHEON_NTFY)
        $watch = ((Invoke-TestRequest -Path '/api/kairos/watch' -Headers $auth).Body | ConvertFrom-Json).watch
        $whileOff.found -eq 1 -and $whileOff.sent -eq 0 -and $first.found -eq 1 -and $first.sent -eq 1 -and $again.sent -eq 0 -and $lines.Count -eq $before + 1 -and
        $lines[-1] -eq "made-up-topic-0001`tAn invasion at Test Node (Earth) rewards 3 Test Fieldron (3 of the 5 you still need)." -and $roundState.Watch.lastSentAt -eq $nowR -and
        $watch.listAt -eq 1700000000000 -and $watch.listWanted -eq 3 -and $watch.tray -eq $false -and (Invoke-TestRequest -Path '/api/kairos/watch').Status -eq 401
    }
    # ---------- The world job (2026-12-15): the world state's fetch and the round's working-out, in the background ----------
    # Each state below has a made-up data folder of its own, so the suite's own world state, alerts and marks are left
    # alone. The watch itself stays switched off (PANTHEON_WATCH, which the suite's own helper reads too): the checks
    # run its pass (Invoke-PantheonWatchPass) and the taking-in (Complete-PantheonWorldJob) themselves.
    $wjMod = Get-Module Pantheon.Helper
    $wjNew = {
        # A data folder with a watch list for one made-up goal and a state as the helper keeps it.
        param([string]$wjName, [bool]$wjPhone)
        $wjRoot = Join-Path $scratch ('world-job-' + $wjName)
        $wjSet = Get-PantheonSettings
        $wjSet.DataRoot = Join-Path $wjRoot 'data'; $wjSet.ConfigRoot = Join-Path $wjRoot 'config'
        $wjSet.WorldSource = Join-Path $wjRoot 'source.json'; $wjSet.PhoneTarget = Join-Path $wjRoot 'alerts.txt'
        [void](New-Item -ItemType Directory -Path (Join-Path $wjSet.DataRoot 'gamedata'), $wjSet.ConfigRoot -Force)
        [System.IO.File]::WriteAllText((Join-Path $wjSet.DataRoot 'gamedata\current.json'), '{"build":"madeupbuild","buildLabel":"made-up"}', $u8)
        [System.IO.File]::WriteAllText($wjSet.WorldSource, $kWorld, $u8)
        [System.IO.File]::WriteAllText($wjSet.PhoneTarget, '', $u8)
        $wjState = [pscustomobject]@{ Settings = $wjSet; WatchJob = $null; DataJob = $null; WorldJob = $null; WorldView = $null; WorldJobsLeft = (New-Object System.Collections.ArrayList)
            Watch = [pscustomobject]@{ checkedAt = 0L; trayAt = 0L; on = $false; worldAt = 0L; dataTriedAt = 0L; lastRound = 0L; lastFound = 0; lastSentAt = 0L; roundListAt = 0L; foundryAt = 0L; jobHandled = $true; failedSignature = ''; problem = '' } }
        $wjSig = & $wjMod { param($st) (Get-PantheonWatchSignature -State $st).text } $wjState
        $wjMade = Update-PantheonWatchList -AppRoot $appRoot -RawDir $watchRaw -InventoryPath '' -GoalsJson '[{"id":"goalwatch0000001","item":"/Lotus/Test/Frame","count":1}]' -OutPath (Get-PantheonWatchPath -Settings $wjSet) -Signature $wjSig -NowMs 1700000000000
        if (-not $wjMade.ok) { throw 'the watch list was not made' }
        if ($wjPhone) { $wjSaid = & $wjMod { param($s) Set-PantheonKairosPhone -Settings $s -On $true -Topic 'made-up-topic-0002' } $wjSet; if (-not $wjSaid.ok) { throw 'the phone setting was not kept' } }
        $wjState
    }
    $wjPass = { param($st, [long]$at = 0) & $wjMod { param($s, $n) if ($n -le 0) { $n = Get-PantheonNowMs }; Invoke-PantheonWatchPass -State $s -NowMs $n } $st $at 6>$null }
    $wjEnd = {
        # Waits for the state's world job to end (a minute at most); it is not taken in.
        param($st)
        $wjUntil = [DateTime]::UtcNow.AddSeconds(60)
        while ($st.WorldJob -and -not $st.WorldJob.Handle.IsCompleted -and [DateTime]::UtcNow -lt $wjUntil) { Start-Sleep -Milliseconds 50 }
    }
    $wjTake = { param($st) & $wjMod { param($s) Complete-PantheonWorldJob -State $s } $st 6>$null }
    $wjBusy = { & $wjMod { [bool]$script:WorldFetchBusy } }
    $wjLog = { param($st) $wjLogPath = Join-Path $st.Settings.DataRoot 'logs\requests.jsonl'; if (Test-Path -LiteralPath $wjLogPath) { @([System.IO.File]::ReadAllLines($wjLogPath) | Where-Object { $_ } | ForEach-Object { $_ | ConvertFrom-Json }) } }
    $wjKept = { param($st, [string]$wjRel) [System.IO.File]::ReadAllText((Join-Path $st.Settings.DataRoot ('cache\' + $wjRel))) }
    $wjAge = {
        # Makes the kept world state, and what the watch remembers of it and of its last round, that much older.
        param($st, [long]$wjMs)
        $wjMetaPath = Join-Path $st.Settings.DataRoot 'cache\worldstate.meta.json'
        $wjMeta = [System.IO.File]::ReadAllText($wjMetaPath) | ConvertFrom-Json
        $wjMeta.fetchedAt = [long]$wjMeta.fetchedAt - $wjMs
        [System.IO.File]::WriteAllText($wjMetaPath, ($wjMeta | ConvertTo-Json -Compress), $u8)
        $st.Watch.worldAt = [long]$st.Watch.worldAt - $wjMs
        if ($st.Watch.lastRound -gt 0) { $st.Watch.lastRound = [long]$st.Watch.lastRound - $wjMs }
    }
    $wjA = & $wjNew 'a' $true
    $wjB = & $wjNew 'b' $true
    $wjB.Settings.WorldSource = $wjA.Settings.WorldSource   # one source for both, so that what is kept of it can be compared to the letter
    Test-Check 'World job: the background watch has the world state fetched and the round worked out in a background runspace, and the next pass keeps the answer, logs the fetch and sends the alert as the fetch and the round on the helper''s own thread do' {
        # a: as it was, one thing after the other on the caller's thread
        $wjNowA = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        [void](Update-PantheonWorldState -Settings $wjA.Settings -MaxAgeMs 300000)
        $wjRoundA = Invoke-PantheonWatchRound -State $wjA -NowMs $wjNowA
        # b: the watch's pass starts the job; nothing is kept, logged or sent until it is taken in
        $wjNowB = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        & $wjPass $wjB $wjNowB
        $wjStarted = [bool]$wjB.WorldJob -and (& $wjBusy)
        & $wjEnd $wjB
        $wjEarly = (Test-Path -LiteralPath (Join-Path $wjB.Settings.DataRoot 'cache\worldstate.json')) -or @(& $wjLog $wjB).Count -gt 0 -or (Get-Item -LiteralPath $wjB.Settings.PhoneTarget).Length -gt 0
        $wjTaken = & $wjTake $wjB
        $wjMa = (& $wjKept $wjA 'worldstate.meta.json') | ConvertFrom-Json; $wjMb = (& $wjKept $wjB 'worldstate.meta.json') | ConvertFrom-Json
        $wjLa = @(& $wjLog $wjA); $wjLb = @(& $wjLog $wjB)
        $wjSentA = @([System.IO.File]::ReadAllLines($wjA.Settings.PhoneTarget)); $wjSentB = @([System.IO.File]::ReadAllLines($wjB.Settings.PhoneTarget))
        $wjKeysA = @((& $wjMod { param($s) Get-PantheonKairos -Settings $s } $wjA.Settings).sent.Keys); $wjKeysB = @((& $wjMod { param($s) Get-PantheonKairos -Settings $s } $wjB.Settings).sent.Keys)
        $wjPart = { param($o, [string[]]$wjNames) ConvertTo-Json -InputObject ($o | Select-Object -Property $wjNames) -Compress }
        $wjStarted -and -not $wjEarly -and $wjTaken -and -not $wjB.WorldJob -and -not (& $wjBusy) -and
        (& $wjKept $wjA 'worldstate.json') -ceq $kWorld -and (& $wjKept $wjB 'worldstate.json') -ceq $kWorld -and
        $wjMb.ok -eq $true -and $wjMb.buildLabel -eq 'test' -and $wjMb.bytes -eq $u8.GetByteCount($kWorld) -and [long]$wjMb.fetchedAt -ge $wjNowB -and
        (& $wjPart $wjMa 'ok', 'buildLabel', 'source', 'bytes', 'problem') -ceq (& $wjPart $wjMb 'ok', 'buildLabel', 'source', 'bytes', 'problem') -and
        # two lines in the request log each: the fetch, then the alert sent (its topic is not written there)
        $wjLa.Count -eq 2 -and $wjLb.Count -eq 2 -and $wjLb[0].ok -eq $true -and (& $wjPart $wjLa[0] 'url', 'ok', 'bytes', 'problem') -ceq (& $wjPart $wjLb[0] 'url', 'ok', 'bytes', 'problem') -and
        $wjLb[1].ok -eq $true -and (& $wjPart $wjLa[1] 'ok', 'bytes', 'problem') -ceq (& $wjPart $wjLb[1] 'ok', 'bytes', 'problem') -and (ConvertTo-Json -InputObject $wjLb -Compress) -notmatch 'made-up-topic' -and
        $wjSentA.Count -eq 1 -and $wjSentB.Count -eq 1 -and $wjSentA[0] -ceq $wjSentB[0] -and $wjSentB[0] -ceq "made-up-topic-0002`tAn invasion at Test Node (Earth) rewards 3 Test Fieldron (3 of the 5 you still need)." -and
        $wjKeysA.Count -eq 1 -and $wjKeysB.Count -eq 1 -and $wjKeysA[0] -ceq $wjKeysB[0] -and $wjRoundA.found -eq 1 -and $wjRoundA.sent -eq 1 -and
        $wjB.Watch.on -eq $true -and $wjB.Watch.lastFound -eq 1 -and $wjB.Watch.lastSentAt -eq $wjNowB -and $wjB.Watch.lastRound -eq $wjNowB -and $wjB.Watch.roundListAt -eq 1700000000000 -and
        $wjB.Watch.problem -eq '' -and $wjB.Watch.worldAt -eq [long]$wjMb.fetchedAt
    }
    Test-Check 'World job: a pass with nothing due starts nothing; a kept world state five minutes old is fetched again in the background, and whoever else asks meanwhile is given the kept copy and makes no request of their own' {
        & $wjPass $wjB
        $wjIdle = -not $wjB.WorldJob -and @(& $wjLog $wjB).Count -eq 2
        & $wjAge $wjB 301000
        $wjOldAt = [long]((& $wjKept $wjB 'worldstate.meta.json') | ConvertFrom-Json).fetchedAt
        & $wjPass $wjB
        $wjStarted = [bool]$wjB.WorldJob -and (& $wjBusy)
        $wjMean = Update-PantheonWorldState -Settings $wjB.Settings -MaxAgeMs 1000   # an asker who wants it a second old at most
        & $wjEnd $wjB
        $wjMeanwhile = [long]$wjMean.fetchedAt -eq $wjOldAt -and @(& $wjLog $wjB).Count -eq 2
        [void](& $wjTake $wjB)
        $wjNewAt = [long]((& $wjKept $wjB 'worldstate.meta.json') | ConvertFrom-Json).fetchedAt
        $wjIdle -and $wjStarted -and $wjMeanwhile -and @(& $wjLog $wjB).Count -eq 3 -and $wjNewAt -gt $wjOldAt -and $wjB.Watch.worldAt -eq $wjNewAt -and -not (& $wjBusy) -and
        @([System.IO.File]::ReadAllLines($wjB.Settings.PhoneTarget)).Count -eq 1 -and $wjB.Watch.lastFound -eq 1 -and $wjB.Watch.problem -eq ''
    }
    Test-Check 'World job: a fetch that fails in the background leaves the kept world state as it is and is logged with its reason, and the round is worked out on the kept copy; an answer that a forced fetch has overtaken is dropped, not written over the later one' {
        $wjMetaWas = & $wjKept $wjB 'worldstate.meta.json'
        $wjSource = $wjB.Settings.WorldSource
        $wjB.Settings.WorldSource = Join-Path $scratch 'world-job-b\no-such-source.json'
        & $wjAge $wjB 301000
        $wjMetaAged = & $wjKept $wjB 'worldstate.meta.json'
        & $wjPass $wjB; & $wjEnd $wjB; [void](& $wjTake $wjB)
        $wjLines = @(& $wjLog $wjB)
        $wjFailed = $wjLines.Count -eq 4 -and $wjLines[3].ok -eq $false -and $wjLines[3].bytes -eq 0 -and ([string]$wjLines[3].problem).Length -gt 0 -and $wjMetaWas -cne $wjMetaAged -and
            (& $wjKept $wjB 'worldstate.json') -ceq $kWorld -and (& $wjKept $wjB 'worldstate.meta.json') -ceq $wjMetaAged -and $wjB.Watch.lastFound -eq 1 -and $wjB.Watch.problem -eq '' -and -not (& $wjBusy)
        # the source is back; the job's fetch ends, and before it is taken in somebody forces a fetch of their own
        $wjB.Settings.WorldSource = $wjSource
        & $wjPass $wjB
        $wjStarted = [bool]$wjB.WorldJob
        & $wjEnd $wjB
        $wjForced = Update-PantheonWorldState -Settings $wjB.Settings -Force
        $wjTaken = & $wjTake $wjB
        $wjFailed -and $wjStarted -and $wjTaken -and -not $wjB.WorldJob -and -not (& $wjBusy) -and @(& $wjLog $wjB).Count -eq 5 -and $wjForced.ok -eq $true -and
        [long]((& $wjKept $wjB 'worldstate.meta.json') | ConvertFrom-Json).fetchedAt -eq [long]$wjForced.fetchedAt
    }
    Test-Check 'World job: one that does not end is left alone for two minutes and then given up on: it is told to stop, its fetch is logged as one without an answer, the kept world state stays, later fetches go on, and no fifth job is started while four hang' {
        $wjShell = [powershell]::Create(); [void]$wjShell.AddScript('Start-Sleep -Seconds 300')
        $wjAsked = & $wjMod { param($s) Get-PantheonWorldStateDue -Settings $s -Force } $wjB.Settings
        $wjNowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $wjBox = [hashtable]::Synchronized(@{ state = 'running'; startedAt = ($wjNowS - 1000); asked = $wjAsked; got = $null; round = $null; view = $null; viewOfFetch = $false; listAt = 0L; problem = '' })
        $wjB.WorldJob = [pscustomobject]@{ Shell = $wjShell; Handle = $wjShell.BeginInvoke(); Box = $wjBox }
        & $wjMod { $script:WorldFetchBusy = $true }
        $wjLeftAlone = -not (& $wjTake $wjB) -and [bool]$wjB.WorldJob
        $wjBox.startedAt = $wjNowS - 121000
        $wjLinesWere = @(& $wjLog $wjB).Count
        $wjGiven = & $wjTake $wjB
        $wjLast = @(& $wjLog $wjB)[-1]
        $wjGaveUp = $wjGiven -and -not $wjB.WorldJob -and $wjB.WorldJobsLeft.Count -eq 1 -and -not (& $wjBusy) -and @(& $wjLog $wjB).Count -eq $wjLinesWere + 1 -and $wjLast.ok -eq $false -and
            $wjLast.problem -like 'No answer in 12[1-9] s' -and $wjB.Watch.problem -like 'The check failed: it did not end in 12[1-9] s' -and (& $wjKept $wjB 'worldstate.json') -ceq $kWorld
        # told to stop, it ends: the next pass lets go of it
        $wjUntil = [DateTime]::UtcNow.AddSeconds(60)
        while (-not $wjShell.InvocationStateInfo.State.ToString().Contains('Stopped') -and [DateTime]::UtcNow -lt $wjUntil) { Start-Sleep -Milliseconds 50 }
        $wjStopped = $wjShell.InvocationStateInfo.State.ToString()
        [void](& $wjTake $wjB)
        $wjLetGo = $wjStopped -eq 'Stopped' -and $wjB.WorldJobsLeft.Count -eq 0
        # later fetches go on
        & $wjAge $wjB 301000
        & $wjPass $wjB
        $wjGoesOn = [bool]$wjB.WorldJob
        & $wjEnd $wjB; [void](& $wjTake $wjB)
        $wjGoesOn = $wjGoesOn -and @(& $wjLog $wjB)[-1].ok -eq $true -and $wjB.Watch.problem -eq ''
        # four that hang: no fifth
        foreach ($wjTurn in 1..4) { [void]$wjB.WorldJobsLeft.Add([pscustomobject]@{ Shell = $null; Handle = [pscustomobject]@{ IsCompleted = $false } }) }
        $wjFifth = & $wjMod { param($s) Start-PantheonWorldJob -State $s -Asked $null -Round 'always' -ListAt 0 -NowMs 1 } $wjB
        $wjB.WorldJobsLeft.Clear()
        $wjLeftAlone -and $wjGaveUp -and $wjLetGo -and $wjGoesOn -and -not $wjFifth -and -not $wjB.WorldJob
    }
    Test-Check 'World job: the view of the kept world state is worked out once for each kept copy (the page''s "/api/world" worked it out at every ask); the one the background job made is the one a fresh working-out gives; another copy on disk gets a view of its own' {
        $wjCache = Join-Path $wjB.Settings.DataRoot 'cache\worldstate.json'
        $wjFresh = { ConvertTo-Json -InputObject (& $wjMod { param($p) Get-PantheonWorldView -Path $p } $wjCache) -Depth 10 -Compress }
        $wjHad = $wjB.WorldView   # what the last job with a fetch left
        $wjOne = & $wjMod { param($s) Get-PantheonWorldViewKept -State $s } $wjB
        $wjTwo = & $wjMod { param($s) Get-PantheonWorldViewKept -State $s } $wjB
        $wjOnce = $null -ne $wjHad -and [object]::ReferenceEquals($wjHad.view, $wjOne) -and [object]::ReferenceEquals($wjOne, $wjTwo)
        $wjAsFresh = (ConvertTo-Json -InputObject $wjOne -Depth 10 -Compress) -ceq (& $wjFresh) -and $wjOne.sortie.boss -eq 'SORTIE_BOSS_ALAD'
        [System.IO.File]::WriteAllText($wjCache, $kWorld.Replace('SORTIE_BOSS_ALAD', 'SORTIE_BOSS_VOR'), $u8)   # as a fetch by somebody else leaves it
        $wjThree = & $wjMod { param($s) Get-PantheonWorldViewKept -State $s } $wjB
        $wjOther = -not [object]::ReferenceEquals($wjOne, $wjThree) -and $wjThree.sortie.boss -eq 'SORTIE_BOSS_VOR' -and (ConvertTo-Json -InputObject $wjThree -Depth 10 -Compress) -ceq (& $wjFresh)
        Remove-Item -LiteralPath $wjCache -Force
        $wjNone = $null -eq (& $wjMod { param($s) Get-PantheonWorldViewKept -State $s } $wjB) -and $null -eq $wjB.WorldView
        $wjOnce -and $wjAsFresh -and $wjOther -and $wjNone
    }
    $wjC = & $wjNew 'c' $false
    Test-Check 'World job: with phone alerts off the world state is still fetched in the background, a minute before anyone on the helper''s thread would fetch it (19 minutes old), and no round is worked out' {
        & $wjPass $wjC
        $wjFirst = [bool]$wjC.WorldJob
        & $wjEnd $wjC; [void](& $wjTake $wjC)
        & $wjAge $wjC (18 * 60000 + 30000)
        & $wjPass $wjC
        $wjNotYet = -not $wjC.WorldJob
        & $wjAge $wjC 60000
        $wjOnThread = Update-PantheonWorldState -Settings $wjC.Settings   # the page's ask: its 20 minutes are not over
        $wjNoRequest = $wjOnThread.ok -eq $true -and @(& $wjLog $wjC).Count -eq 1
        & $wjPass $wjC
        $wjDue = [bool]$wjC.WorldJob
        & $wjEnd $wjC; [void](& $wjTake $wjC)
        $wjFirst -and $wjNotYet -and $wjNoRequest -and $wjDue -and @(& $wjLog $wjC).Count -eq 2 -and (Get-Item -LiteralPath $wjC.Settings.PhoneTarget).Length -eq 0 -and
        $wjC.Watch.on -eq $false -and $wjC.Watch.lastRound -eq 0 -and $wjC.Watch.lastFound -eq 0 -and (& $wjKept $wjC 'worldstate.json') -ceq $kWorld
    }
    Test-Check 'World job: the helper''s loop takes a finished job in at its next pass, before the 30 seconds between two rounds are over' {
        & $wjAge $wjC (20 * 60000)
        & $wjPass $wjC
        $wjStarted = [bool]$wjC.WorldJob
        & $wjEnd $wjC
        $wjC.Watch.checkedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()   # a round was made this moment: the 30 seconds have just begun
        Update-PantheonBackgroundWatch -State $wjC 6>$null
        $wjStarted -and -not $wjC.WorldJob -and @(& $wjLog $wjC).Count -eq 3 -and -not (& $wjBusy)
    }
    $wjD = & $wjNew 'd' $true
    Test-Check 'World job: a fetched world state with a byte order mark at its head (no JSON as it is, JSON once it is kept and read back) gets in the background the view its kept file gives, and the round finds what it finds without the mark' {
        # two marks in the source file: reading a file takes the first off, as it does for any file; the second is the text's own
        $wjMark = [byte[]]@(0xEF, 0xBB, 0xBF)
        [System.IO.File]::WriteAllBytes($wjD.Settings.WorldSource, [byte[]]($wjMark + $wjMark + $u8.GetBytes($kWorld)))
        $wjFetched = [System.IO.File]::ReadAllText($wjD.Settings.WorldSource, $u8)
        $wjAsItIs = 'json'; try { $null = $wjFetched | ConvertFrom-Json } catch { $wjAsItIs = 'no json' }
        & $wjPass $wjD; & $wjEnd $wjD
        $wjViewJob = ConvertTo-Json -InputObject $wjD.WorldJob.Box.view -Depth 10 -Compress
        [void](& $wjTake $wjD)
        $wjCacheD = Join-Path $wjD.Settings.DataRoot 'cache\worldstate.json'
        $wjBytesD = [System.IO.File]::ReadAllBytes($wjCacheD)
        $wjViewFile = ConvertTo-Json -InputObject (& $wjMod { param($p) Get-PantheonWorldView -Path $p } $wjCacheD) -Depth 10 -Compress
        $wjViewPlain = ConvertTo-Json -InputObject (& $wjMod { param($t) Get-PantheonWorldView -Text $t } $kWorld) -Depth 10 -Compress
        $wjViewKeptD = ConvertTo-Json -InputObject (& $wjMod { param($s) Get-PantheonWorldViewKept -State $s } $wjD) -Depth 10 -Compress
        $wjAsItIs -eq 'no json' -and $wjFetched.Length -eq ($kWorld.Length + 1) -and $wjFetched.Substring(1) -ceq $kWorld -and
        $wjBytesD.Length -eq ($u8.GetByteCount($kWorld) + 3) -and $wjBytesD[0] -eq 0xEF -and $wjBytesD[1] -eq 0xBB -and $wjBytesD[2] -eq 0xBF -and
        $wjViewJob.Length -gt 200 -and $wjViewJob -ceq $wjViewFile -and $wjViewJob -ceq $wjViewPlain -and $wjViewKeptD -ceq $wjViewFile -and
        $wjD.Watch.lastFound -eq 1 -and $wjD.Watch.problem -eq '' -and @([System.IO.File]::ReadAllLines($wjD.Settings.PhoneTarget)).Count -eq 1
    }
    $wjF = & $wjNew 'f' $true
    Test-Check 'Foundry alerts: a build whose time has come is told to the phone once and one still being built is not, and nothing goes out while the Foundry''s alerts are off (the alert''s key held an at sign, which no alert key may hold, so none ever went out; and its name is split at the capital letters, not between every two letters)' {
        $wjAccount = 'ab' * 32
        [System.IO.File]::WriteAllText((Join-Path $wjF.Settings.ConfigRoot 'settings.json'), ('{"account":"' + $wjAccount + '"}'), $u8)
        $wjFolder = Join-Path (Join-Path $wjF.Settings.DataRoot 'accounts') $wjAccount
        [void](New-Item -ItemType Directory -Path $wjFolder -Force)
        $wjT = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $wjBuild = { param([string]$wjItem, [long]$wjDoneAt) '{"ItemType":"/Lotus/Types/Recipes/Weapons/' + $wjItem + '","CompletionDate":{"$date":{"$numberLong":"' + $wjDoneAt + '"}}}' }
        [System.IO.File]::WriteAllText((Join-Path $wjFolder 'inventory.json'), ('{"PendingRecipes":[' + (& $wjBuild 'MadeUpSwordBlueprint' ($wjT - 60000)) + ',' + (& $wjBuild 'MadeUpBowBlueprint' ($wjT + 3600000)) + ']}'), $u8)
        $wjTell = { param([long]$wjAt) & $wjMod { param($s, $n) Invoke-PantheonFoundryAlerts -State $s -NowMs $n } $wjF $wjAt }
        $wjWhileOff = & $wjTell $wjT
        $wjOffLength = (Get-Item -LiteralPath $wjF.Settings.PhoneTarget).Length
        $wjSwitched = & $wjMod { param($s) Set-PantheonKairosPhone -Settings $s -On $true -Topic 'made-up-topic-0002' -Foundry $true } $wjF.Settings
        $wjFirstTold = & $wjTell $wjT
        $wjSoon = & $wjTell ($wjT + 30000)        # within the minute: not looked at
        $wjAgain = & $wjTell ($wjT + 90000)       # looked at: told already
        $wjLater = & $wjTell ($wjT + 3700000)     # the second build's time has come
        $wjTold = @([System.IO.File]::ReadAllLines($wjF.Settings.PhoneTarget))
        $wjMarks = @((& $wjMod { param($s) Get-PantheonKairos -Settings $s } $wjF.Settings).sent.Keys)
        $wjSwitched.ok -and $wjWhileOff -eq 0 -and $wjOffLength -eq 0 -and $wjFirstTold -eq 1 -and $wjSoon -eq 0 -and $wjAgain -eq 0 -and $wjLater -eq 1 -and $wjTold.Count -eq 2 -and
        $wjTold[0] -ceq "made-up-topic-0002`tFoundry: Made Up Sword is ready to claim." -and $wjTold[1] -ceq "made-up-topic-0002`tFoundry: Made Up Bow is ready to claim." -and
        $wjMarks.Count -eq 2 -and @($wjMarks | Where-Object { $_ -notmatch '^foundry:MadeUp(Sword|Bow)Blueprint:[0-9]{13}$' -or -not (& $wjMod { param($k) Test-PantheonKairosAlertKey $k } $_) }).Count -eq 0
    }
    Test-Check 'Rotating shops (s57, opt-in): the watch list marks what the account has; the round says what Baro has on sale only when asked; the phone setting keeps the choice' {
        $shopsJson = '{"table":{"shops":{"BaroKiTeer":{"name":"Baro Ki''Teer","wares":[{"name":"Testframe","rotation":"baro","types":["/Lotus/Test/Frame"]},{"name":"Always Here","cost":1,"currency":"credits"}]}}},"config":{}}'
        $out2 = Join-Path $scratch 'watch-shops.json'
        $r = Update-PantheonWatchList -AppRoot $appRoot -RawDir $watchRaw -InventoryPath '' -GoalsJson '[]' -OutPath $out2 -Signature 'shops-sig' -NowMs 1700000000000 -ShopsJson $shopsJson
        $doc = [System.IO.File]::ReadAllText($out2) | ConvertFrom-Json
        $nowS = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $world = '{"trader":{"from":' + ($nowS - 3600000) + ',"to":' + ($nowS + 86400000) + ',"items":["/Lotus/StoreItems/Test/Frame"],"node":""}}'
        $with = Get-PantheonWatchLines -AppRoot $appRoot -WorldJson $world -ListJson ([System.IO.File]::ReadAllText($out2)) -NowMs $nowS -Shops
        $without = Get-PantheonWatchLines -AppRoot $appRoot -WorldJson $world -ListJson ([System.IO.File]::ReadAllText($out2)) -NowMs $nowS
        $line = @($with.lines | Where-Object { $_.key -like 'shop:*' })
        $p1 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","shops":true}').Body | ConvertFrom-Json).state.phone
        $p2 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001"}').Body | ConvertFrom-Json).state.phone
        $p3 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","shops":false}').Body | ConvertFrom-Json).state.phone
        $bad = (& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","shops":"yes"}').Status
        # (s57) the Foundry switch is kept the same way: on, kept when not given, off; anything but true or false refused
        $f1 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","foundry":true}').Body | ConvertFrom-Json).state.phone
        $f2 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","shops":true}').Body | ConvertFrom-Json).state.phone
        $f3 = ((& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","foundry":false}').Body | ConvertFrom-Json).state.phone
        $fbad = (& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001","foundry":1}').Status
        $bad = $(if ($f1.foundry -eq $true -and $f2.foundry -eq $true -and $f3.foundry -eq $false -and $fbad -eq 400) { $bad } else { 0 })
        Remove-Item -LiteralPath $out2 -Confirm:$false -ErrorAction SilentlyContinue
        $ok = $r.ok -and @($doc.list.shops.shops).Count -eq 1 -and $doc.list.shops.baroIds.'/Lotus/Test/Frame' -eq 'Testframe' -and $line.Count -eq 1 -and $line[0].key -eq ('shop:BaroKiTeer:' + ($nowS + 86400000)) -and
            $line[0].text -like "Baro Ki'Teer: 1 ware on sale now, 1 you do not have. The stock changes *" -and @($without.lines | Where-Object { $_.key -like 'shop:*' }).Count -eq 0 -and
            $p1.shops -eq $true -and $p2.shops -eq $true -and $p3.shops -eq $false -and $bad -eq 400
        if (-not $ok) { throw "r=$($r | ConvertTo-Json -Compress) shops=$($doc.list.shops | ConvertTo-Json -Compress -Depth 5) with=$($with.lines | ConvertTo-Json -Compress) p=$($p1.shops),$($p2.shops),$($p3.shops) bad=$bad" }
        $ok
    }
    Remove-Item -LiteralPath $watchOut -Confirm:$false -ErrorAction SilentlyContinue
    Test-Check 'R143: the tray''s Phone alerts switches them on and off (topic kept), its tip follows, and Quit stops the helper loop' {
        [void](& $kPost '/api/kairos/phone' '{"on":false,"topic":"made-up-topic-0001"}')
        $trayBox = [hashtable]::Synchronized(@{ Ended = $false; Error = ''; Quit = $false; ToggleAlerts = $true; AlertsOn = $false; AlertsReady = $false; Tip = '' })
        $trayState = [pscustomobject]@{ Settings = $watchSettings; Running = $true; Tray = [pscustomobject]@{ Box = $trayBox; Hidden = $false }
            Watch = [pscustomobject]@{ trayAt = 0L; checkedAt = 5L; lastRound = 0L } }
        Update-PantheonTrayState -State $trayState
        $onNow = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state.phone
        $tipOn = $trayBox.Tip; $readyOn = $trayBox.AlertsOn
        $trayBox.ToggleAlerts = $true
        Update-PantheonTrayState -State $trayState
        $offNow = ((Invoke-TestRequest -Path '/api/kairos' -Headers $auth).Body | ConvertFrom-Json).state.phone
        $trayBox.Quit = $true
        Update-PantheonTrayState -State $trayState
        $onNow.on -eq $true -and $onNow.topic -eq 'made-up-topic-0001' -and $readyOn -and $tipOn -eq 'Pantheon: phone alerts on' -and $offNow.on -eq $false -and $offNow.topic -eq 'made-up-topic-0001' -and
        $trayBox.AlertsReady -and -not $trayBox.AlertsOn -and $trayBox.Tip -eq 'Pantheon: phone alerts off' -and $trayState.Running -eq $false -and $trayState.Watch.checkedAt -eq 0
    }
    Test-Check 'R143: the tray''s window helper compiles, and the tray and watch stay off in this run' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Tray.psm1') -Force
        Initialize-PantheonHelperWindow
        ('Pantheon.HelperWindow' -as [type]) -ne $null -and $env:PANTHEON_NO_TRAY -eq '1' -and $env:PANTHEON_WATCH -eq 'off'
    }
    # Session 6: icons and shortcuts (scratch shortcut folders only).
    Add-Type -AssemblyName System.Drawing
    $launcher = Join-Path $repoRoot 'Start-Pantheon.cmd'
    $wsh = New-Object -ComObject WScript.Shell
    # (s57) The suite runs from a development folder, so its shortcuts are "Pantheon (dev build)".
    $lnkDesk = Join-Path $env:PANTHEON_SHORTCUT_DESKTOP 'Pantheon (dev build).lnk'
    $lnkStart = Join-Path $env:PANTHEON_SHORTCUT_STARTMENU 'Pantheon (dev build).lnk'
    Test-Check 'Session 6: each icon style is an .ico of 8 frames (16 to 256; 256 a PNG) whose 16 and 32 frames .NET loads for the tray' {
        $all = $true
        foreach ($style in 'tile', 'disc', 'temple') {
            $path = Join-Path $repoRoot "app\icons\pantheon-$style.ico"
            $bytes = [System.IO.File]::ReadAllBytes($path)
            $count = [BitConverter]::ToInt16($bytes, 4)
            $last = [BitConverter]::ToInt32($bytes, 6 + 16 * 7 + 12)
            $png = $bytes[$last + 1] -eq 0x50 -and $bytes[$last + 2] -eq 0x4E -and $bytes[$last + 3] -eq 0x47
            $i16 = New-Object System.Drawing.Icon($path, 16, 16); $i32 = New-Object System.Drawing.Icon($path, 32, 32)
            if (-not ($bytes[2] -eq 1 -and $count -eq 8 -and $bytes[6] -eq 16 -and $bytes[6 + 16 * 7] -eq 0 -and $png -and $i16.Width -eq 16 -and $i32.Width -eq 32)) { $all = $false }
            $i16.Dispose(); $i32.Dispose()
        }
        $all
    }
    Test-Check 'Session 6: the page names a favicon and the helper serves the icons as image/x-icon' {
        $page = Invoke-TestRequest -Path '/'
        $ico = Invoke-TestRequest -Path '/icons/pantheon-disc.ico'
        $page.Body -match '<link rel="icon" id="favicon" href="/icons/pantheon-tile.ico">' -and $ico.Status -eq 200 -and $ico.Headers['Content-Type'] -eq 'image/x-icon'
    }
    Test-Check 'Session 6: the first start made Desktop and Start menu shortcuts (cmd.exe running Start-Pantheon.cmd, the tile icon) and noted when' {
        $d = $wsh.CreateShortcut($lnkDesk); $s = $wsh.CreateShortcut($lnkStart)
        $user = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json)
        (Test-Path $lnkDesk) -and (Test-Path $lnkStart) -and $d.TargetPath -match '\\cmd\.exe$' -and $d.Arguments -eq ('/c "' + $launcher + '"') -and
        $d.IconLocation -eq ((Join-Path $repoRoot 'app\icons\pantheon-tile.ico') + ',0') -and $s.IconLocation -eq $d.IconLocation -and $d.WorkingDirectory -eq $repoRoot -and
        $user.settings.icon -eq 'tile' -and $user.settings.shortcutsAt -gt 0 -and @($user.icons).Count -eq 3
    }
    Test-Check 'Session 6: shortcuts are made only once: a later start leaves a removed one removed' {
        Remove-Item -LiteralPath $lnkDesk -Confirm:$false
        $again = Invoke-PantheonFirstShortcuts -State ([pscustomobject]@{ Settings = $watchSettings })
        $null -eq $again -and -not (Test-Path $lnkDesk) -and (Test-Path $lnkStart)
    }
    Test-Check 'Session 6: a test or stand-in helper (PANTHEON_HOME set) makes no first shortcuts unless both shortcut folders are overridden' {
        $keepD = $env:PANTHEON_SHORTCUT_DESKTOP; $keepS = $env:PANTHEON_SHORTCUT_STARTMENU
        try {
            $both = Test-PantheonFirstShortcutsAllowed
            $env:PANTHEON_SHORTCUT_STARTMENU = ''
            $oneOnly = Test-PantheonFirstShortcutsAllowed
            $env:PANTHEON_SHORTCUT_DESKTOP = ''
            $none = Test-PantheonFirstShortcutsAllowed
        } finally { $env:PANTHEON_SHORTCUT_DESKTOP = $keepD; $env:PANTHEON_SHORTCUT_STARTMENU = $keepS }
        $both -and -not $oneOnly -and -not $none
    }
    Test-Check 'Session 6: /api/shortcuts says what is there (needs the token); the Settings button makes them again' {
        $pin = $wsh.CreateShortcut((Join-Path $env:PANTHEON_SHORTCUT_TASKBAR 'Pantheon (2).lnk'))
        $pin.TargetPath = (Join-Path $env:SystemRoot 'System32\cmd.exe'); $pin.Arguments = '/c "' + $launcher + '"'; $pin.Save()
        $other = $wsh.CreateShortcut((Join-Path $env:PANTHEON_SHORTCUT_DESKTOP 'Other.lnk')); $other.TargetPath = (Join-Path $env:SystemRoot 'notepad.exe'); $other.Save()
        $oldName = Join-Path $env:PANTHEON_SHORTCUT_STARTMENU 'Pantheon.lnk'   # (s57) this copy's shortcut from before the dev-build name
        $old = $wsh.CreateShortcut($oldName); $old.TargetPath = (Join-Path $env:SystemRoot 'System32\cmd.exe'); $old.Arguments = '/c "' + $launcher + '"'; $old.Save()
        $before = ((Invoke-TestRequest -Path '/api/shortcuts' -Headers $auth).Body | ConvertFrom-Json)
        $made = ((Invoke-TestRequest -Path '/api/shortcuts' -Method 'POST' -Headers $auth).Body | ConvertFrom-Json)
        (Invoke-TestRequest -Path '/api/shortcuts').Status -eq 401 -and (Invoke-TestRequest -Path '/api/shortcuts' -Method 'POST').Status -eq 401 -and
        -not $before.status.desktop -and $before.status.startMenu -and $before.status.taskbar -and
        (@($made.made) -join ',') -eq 'desktop,startMenu' -and @($made.problems).Count -eq 0 -and $made.status.desktop -and (Test-Path $lnkDesk) -and
        -not (Test-Path $oldName) -and $wsh.CreateShortcut($lnkDesk).Description -match '^Pantheon \(dev build\):'
    }
    Test-Check 'Pantheon updates: a dev build is named "(dev build)"; an installed copy is "Pantheon" and its shortcuts start the install''s own launcher' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.Shortcuts.psm1') -Force
        $inst = Join-Path $scratch 'install-name'; $ver = Join-Path $inst 'versions\0.0.9\Pantheon'
        New-Item -ItemType Directory -Path $ver -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $inst 'current.txt') -Value '0.0.9'; Set-Content -LiteralPath (Join-Path $inst 'Start-Pantheon.cmd') -Value '@echo off'
        $instSettings = [pscustomobject]@{ RepoRoot = $ver }
        (Get-PantheonAppName -Settings ([pscustomobject]@{ RepoRoot = $repoRoot })) -eq 'Pantheon (dev build)' -and
        (Get-PantheonAppName -Settings $instSettings) -eq 'Pantheon' -and (Get-PantheonLauncher -Settings $instSettings) -eq (Join-Path $inst 'Start-Pantheon.cmd') -and
        (Get-PantheonLauncher -Settings ([pscustomobject]@{ RepoRoot = $repoRoot })) -eq $launcher
    }
    Test-Check 'Session 6: choosing an icon re-points every Pantheon shortcut (a taskbar pin too) and no other; an unknown icon is refused' {
        $set = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"icon":"disc"}'
        $bad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"icon":"..\\evil"}'
        $disc = (Join-Path $repoRoot 'app\icons\pantheon-disc.ico') + ',0'
        $set.Status -eq 200 -and ($set.Body | ConvertFrom-Json).settings.icon -eq 'disc' -and $bad.Status -eq 400 -and
        $wsh.CreateShortcut($lnkDesk).IconLocation -eq $disc -and $wsh.CreateShortcut($lnkStart).IconLocation -eq $disc -and
        $wsh.CreateShortcut((Join-Path $env:PANTHEON_SHORTCUT_TASKBAR 'Pantheon (2).lnk')).IconLocation -eq $disc -and
        $wsh.CreateShortcut((Join-Path $env:PANTHEON_SHORTCUT_DESKTOP 'Other.lnk')).IconLocation -notmatch 'pantheon'
    }
    # --- Plan 32 (s54): seeing a Warframe update through. Only its reading and deciding run here, on made-up logs: the
    # launcher is never started, pressed or closed in a test (PANTHEON_WATCH=off stops the helper's own loop call). ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Updater.psm1') -Force
    $updDir = Join-Path $scratch 'warframe-logs'
    New-Item -ItemType Directory -Path $updDir -Force | Out-Null
    $updWrite = { param($name, $lines) [System.IO.File]::WriteAllText((Join-Path $updDir $name), (@($lines) -join "`r`n"), (New-Object System.Text.UTF8Encoding($false))) }
    # (2026-12-15, the owner: "more resilient to freezing") Which Warframe.x64.exe is the game: Windows is asked for a
    # process's command line once (it takes a third of a second), not every time. Made-up processes, no real question.
    $wpAsked = New-Object System.Collections.ArrayList
    $wpAsk = { param($id) [void]$wpAsked.Add($id); if ($id -eq 101) { 'Warframe.x64.exe -cluster:public' } else { 'Warframe.x64.exe -silent -applet:/EE/Types/Framework/ContentUpdate' } }
    $wpBoth = { @(@{ Id = 101; Start = '5000'; Window = $true }, @{ Id = 102; Start = '6000'; Window = $false }) }
    $wp1 = Get-PantheonWarframeProcesses -List $wpBoth -Ask $wpAsk
    $wp2 = Get-PantheonWarframeProcesses -List $wpBoth -Ask $wpAsk
    $wpAfterTwo = $wpAsked.Count
    $wp3 = Get-PantheonWarframeProcesses -List { @(@{ Id = 102; Start = '6000'; Window = $false }) } -Ask $wpAsk
    $wp4 = Get-PantheonWarframeProcesses -List { @(@{ Id = 102; Start = '7000'; Window = $false }) } -Ask { param($id) [void]$wpAsked.Add($id); 'Warframe.x64.exe' }
    $wp5 = Get-PantheonWarframeProcesses -List { @(@{ Id = 103; Start = '8000'; Window = $true }) } -Ask { param($id) [void]$wpAsked.Add($id); throw 'no answer' }
    $wp6 = Get-PantheonWarframeProcesses -List { @(@{ Id = 103; Start = '8000'; Window = $false }) } -Ask { param($id) [void]$wpAsked.Add($id); throw 'no answer' }
    $wp7 = Get-PantheonWarframeProcesses -List { @() } -Ask $wpAsk
    Test-Check 'Updater (2026-12-15): which process is the game is asked of Windows once per process; the update tool is not the game; a process id given anew is asked anew; with no answer a window means the game' {
        $wp1.game -and $wp2.game -and $wpAfterTwo -eq 2 -and -not $wp3.game -and $wp4.game -and $wp5.game -and -not $wp6.game -and -not $wp7.game -and $wpAsked.Count -eq 5 }
    Test-Check 'Plan 32: the installed build is the newest "Build Label" of the game''s two logs; a build label loses what follows its date; with no log there is none' {
        $none = Get-PantheonInstalledBuild -LogDir $updDir
        & $updWrite 'EE.log' @('0.071 Sys [Diag]: Process Command-line: ', '0.071 Sys [Diag]: Build Label: 2026.10.28.09.54 Retail Windows x64 [Stripped]')
        $one = Get-PantheonInstalledBuild -LogDir $updDir
        & $updWrite 'Preprocess.log' @('0.032 Sys [Diag]: Process Command-line: -silent', '0.032 Sys [Diag]: Build Label: 2026.12.09.17.02 Retail Windows x64 [Stripped]')
        $none -eq '' -and $one -eq '2026.10.28.09.54' -and (Get-PantheonInstalledBuild -LogDir $updDir) -eq '2026.12.09.17.02' -and
            (ConvertTo-PantheonBuildStamp '2026.12.09.17.02/AbCdEf') -eq '2026.12.09.17.02' -and (ConvertTo-PantheonBuildStamp 'PantheonTestBuild') -eq ''
    }
    Test-Check 'Plan 32: the launcher''s log is read by its step lines only: the update is done at "Finished Preprocess", everything at "Total time"; a tool that returns a fault is seen; the address the launcher writes there is in nothing read' {
        $before = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Launcher.log' @('Current time: made up', '203.0.113.7', 'Made-Up Town', 'Finished ClientIP (0.1 seconds)', 'Finished Repair (0.0 seconds)', 'Hashing a file that says Finished Preprocess (but is no step line because it is long, long, long, long, long)')
        $mid = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Launcher.log' @('203.0.113.7', 'Finished ClientIP (0.1 seconds)', 'Process returned 0', 'Finished Preprocess (512.3 seconds)', 'Finished Defrag1 (0.0 seconds)', 'Total time: 530.1 seconds')
        $done = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Launcher.log' @('Finished ClientIP (0.1 seconds)', 'Process returned -1073741819')
        $bad = Get-PantheonLauncherProgress -LogDir $updDir
        -not $before.exists -and $mid.exists -and -not $mid.updateDone -and -not $mid.finished -and @($mid.steps).Count -eq 2 -and
            $done.updateDone -and $done.finished -and -not $done.updateFailed -and $done.writtenAt -gt 0 -and (($done | ConvertTo-Json -Depth 4) -notmatch '203\.0|Town') -and $bad.updateFailed -and -not $bad.updateDone
    }
    Test-Check 'Pantheon updates (s59): a launcher try that lost files is not done (the launcher says "Update failed!" and goes round again by itself); only its latest try counts; the installed build is read from the head of a log of any size' {
        $lost = @('Finished ClientIP (0.2 seconds)', 'Finished Repair (0.0 seconds)', '10.862 Sys [Error]: Fetch of /Lotus/Levels/Made/Up.level failed!', '10.863 Sys [Error]: Fetch of /Lotus/Interface/MadeUp.swf failed!', 'Process returned 0', 'Finished Preprocess (11.8 seconds)', 'Total time: 60.7 seconds')
        & $updWrite 'Launcher.log' $lost
        $failedTry = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Launcher.log' ($lost + @('Finished RetryPrompt (25.0 seconds)', 'Finished ClientIP (0.2 seconds)', 'Finished Repair (0.0 seconds)'))
        $again = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Launcher.log' ($lost + @('Finished RetryPrompt (25.0 seconds)', 'Finished ClientIP (0.2 seconds)', 'Process returned 0', 'Finished Preprocess (300.0 seconds)', 'Total time: 400.0 seconds'))
        $good = Get-PantheonLauncherProgress -LogDir $updDir
        & $updWrite 'Preprocess.log' (@('0.032 Sys [Diag]: Build Label: 2026.12.20.10.00 Retail Windows x64 [Stripped]') + @(1..30000 | ForEach-Object { "$_.000 Sys [Error]: Fetch of /Lotus/Made/Up/Path$_ failed!" }))
        $big = Get-PantheonInstalledBuild -LogDir $updDir
        Remove-Item (Join-Path $updDir 'Preprocess.log'), (Join-Path $updDir 'Launcher.log') -ErrorAction SilentlyContinue
        -not $failedTry.updateDone -and $failedTry.retrying -and $failedTry.fetchFailed -eq 2 -and
            -not $again.updateDone -and -not $again.retrying -and $again.fetchFailed -eq 0 -and $again.tries -eq 2 -and
            $good.updateDone -and $good.finished -and -not $good.retrying -and $good.fetchFailed -eq 0 -and
            $big -eq '2026.12.20.10.00'
    }
    Test-Check 'Plan 32: the optimize tool''s log gives how far it is and when it has shut down' {
        & $updWrite 'Defrag.log' @('4.389 Sys [Info]: Defragged 1085146/58346097101', '900.1 Sys [Info]: Defragged 29173048550/58346097101')
        $half = Get-PantheonDefragProgress -LogDir $updDir
        & $updWrite 'Defrag.log' @('2800.0 Sys [Info]: Defragged 58346097101/58346097101', '2803.015 Sys [Info]: Main Shutdown Complete.')
        $end = Get-PantheonDefragProgress -LogDir $updDir
        $half.percent -eq 49 -and -not $half.finished -and $end.percent -eq 100 -and $end.finished
    }
    Test-Check 'Plan 32: of the launcher''s dialog boxes only one that speaks of optimizing is answered, with its Yes (else Optimize, else OK); its Settings box, which has an Optimize button of its own, and any other box are left alone' {
        $ask = [pscustomobject]@{ title = 'Warframe'; texts = @('Your download cache is fragmented. Would you like to optimize it now?'); buttons = @('No', 'Yes') }
        $ask2 = [pscustomobject]@{ title = 'Optimise download cache'; texts = @('This may take a while.'); buttons = @('Cancel', 'OK') }
        $ask3 = [pscustomobject]@{ title = 'Warframe'; texts = @('Defragmenting the cache is recommended.'); buttons = @('Later', 'Optimize Now') }
        $settings = [pscustomobject]@{ title = 'Settings'; texts = @(); buttons = @('Verify', 'Optimize', 'Ok', 'Cancel') }
        $other = [pscustomobject]@{ title = 'Warframe'; texts = @('Could not connect. Retry?'); buttons = @('Yes', 'No') }
        $noYes = [pscustomobject]@{ title = 'Warframe'; texts = @('Optimize?'); buttons = @('Maybe') }
        # (s54) The launcher's own prompt, as it was read from the real launcher on 2026-11-30 (its size will differ).
        $real = [pscustomobject]@{ title = 'Optimize Your Install?'; texts = @("Speed up mission loading and trim wasted hard drive space (1234 MB)?`r`nWarning: it may take a while to finish."); buttons = @('Yes', 'No') }
        (Select-PantheonOptimizeButton -Dialog $real) -eq 'Yes' -and
            # (s54) The launcher is told from other programs called Launcher.exe by where it sits: the game's own copy and Steam's.
            (Test-PantheonLauncherPath 'C:\Users\someone\AppData\Local\Warframe\Downloaded\Public\Tools\Launcher.exe') -and (Test-PantheonLauncherPath 'D:\Steam\steamapps\common\Warframe\Tools\Launcher.exe') -and
            -not (Test-PantheonLauncherPath 'C:\Games\Other\Tools\Launcher.exe') -and -not (Test-PantheonLauncherPath 'C:\Warframe\Launcher.exe') -and -not (Test-PantheonLauncherPath '') -and
        (Select-PantheonOptimizeButton -Dialog $ask) -eq 'Yes' -and (Select-PantheonOptimizeButton -Dialog $ask2) -eq 'OK' -and (Select-PantheonOptimizeButton -Dialog $ask3) -eq 'Optimize Now' -and
            $null -eq (Select-PantheonOptimizeButton -Dialog $settings) -and $null -eq (Select-PantheonOptimizeButton -Dialog $other) -and $null -eq (Select-PantheonOptimizeButton -Dialog $noYes) -and $null -eq (Select-PantheonOptimizeButton -Dialog $null)
    }
    Test-Check 'Plan 32: what the updater decides, step by step: nothing while switched off, up to date, the game running or the launcher open by hand; else it starts the launcher, sees the update done, answers the optimize prompt, sees optimizing done and closes the launcher; with no prompt it closes after the update; a fault, a launcher closed early and a build tried a short while ago are each handled' {
        $t0 = 1800000000000
        $log = { param($done, $fin, $at, $bad) [pscustomobject]@{ exists = $true; writtenAt = $at; steps = @(); updateDone = [bool]$done; updateFailed = [bool]$bad; finished = [bool]$fin } }
        $df = { param($fin, $at) [pscustomobject]@{ exists = $true; writtenAt = $at; done = 5; total = 10; percent = 50; finished = [bool]$fin } }
        $facts = { param($h) $f = @{ on = $true; worldBuild = '2026.12.09.17.02/x'; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $false; log = (& $log $false $false 0 $false); defrag = (& $df $false 0); prompt = '' }; foreach ($k in $h.Keys) { $f[$k] = $h[$k] }; [pscustomobject]$f }
        $idle = @{ phase = 'idle'; build = ''; startedAt = 0; phaseAt = 0; triedBuild = ''; triedAt = 0 }
        $off = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{ on = $false })
        $same = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{ installedBuild = '2026.12.09.17.02' })
        $game = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{ gameRunning = $true })
        $hand = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{ launcherRunning = $true })
        $unknown = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{ installedBuild = '' })
        $tried = Get-PantheonUpdaterStep -Now $t0 -Record @{ phase = 'idle'; triedBuild = '2026.12.09.17.02'; triedAt = ($t0 - 60000) } -Facts (& $facts @{})
        $start = Get-PantheonUpdaterStep -Now $t0 -Record $idle -Facts (& $facts @{})
        $upd = @{ phase = 'updating'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t0 }
        $wait = Get-PantheonUpdaterStep -Now ($t0 + 60000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; log = (& $log $false $false ($t0 + 50000) $false) })
        $stale = Get-PantheonUpdaterStep -Now ($t0 + 60000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $true ($t0 - 900000) $false) })
        $done = Get-PantheonUpdaterStep -Now ($t0 + 600000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $false ($t0 + 590000) $false) })
        $fault = Get-PantheonUpdaterStep -Now ($t0 + 600000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; log = (& $log $false $false ($t0 + 590000) $true) })
        $gone = Get-PantheonUpdaterStep -Now ($t0 + 600000) -Record $upd -Facts (& $facts @{ launcherRunning = $false })
        # (s59) A try that lost files: kept open while updating, and taken back from 'updated' if the launcher goes round again.
        $lostLog = [pscustomobject]@{ exists = $true; writtenAt = ($t0 + 590000); steps = @('ClientIP', 'Preprocess'); updateDone = $false; updateFailed = $false; finished = $true; fetchFailed = 50000; retrying = $true; tries = 1 }
        $lostUpd = Get-PantheonUpdaterStep -Now ($t0 + 600000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; log = $lostLog })
        $lostAfter = Get-PantheonUpdaterStep -Now ($t0 + 640000) -Record @{ phase = 'updated'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t0 + 590000 } -Facts (& $facts @{ launcherRunning = $true; log = $lostLog })
        $played = Get-PantheonUpdaterStep -Now ($t0 + 60000) -Record $upd -Facts (& $facts @{ launcherRunning = $true; gameRunning = $true })
        $t1 = $t0 + 600000
        $after = @{ phase = 'updated'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t1 }
        $asked = Get-PantheonUpdaterStep -Now ($t1 + 15000) -Record $after -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $false $t1 $false); prompt = 'Yes' })
        $soon = Get-PantheonUpdaterStep -Now ($t1 + 15000) -Record $after -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $true $t1 $false) })
        $noAsk = Get-PantheonUpdaterStep -Now ($t1 + 30000) -Record $after -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $true $t1 $false) })
        $opt = @{ phase = 'optimizing'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t1 }
        $going = Get-PantheonUpdaterStep -Now ($t1 + 900000) -Record $opt -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $false $t1 $false); defrag = (& $df $false ($t1 + 890000)) })
        $oldDefrag = Get-PantheonUpdaterStep -Now ($t1 + 60000) -Record $opt -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $false $t1 $false); defrag = (& $df $true ($t1 - 9000000)) })
        $optDone = Get-PantheonUpdaterStep -Now ($t1 + 2800000) -Record $opt -Facts (& $facts @{ launcherRunning = $true; log = (& $log $true $true ($t1 + 2790000) $false); defrag = (& $df $true ($t1 + 2790000)) })
        $closing = @{ phase = 'closing'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t1 }
        $still = Get-PantheonUpdaterStep -Now ($t1 + 5000) -Record $closing -Facts (& $facts @{ launcherRunning = $true })
        $closed = Get-PantheonUpdaterStep -Now ($t1 + 9000) -Record $closing -Facts (& $facts @{ launcherRunning = $false })
        $off.phase -eq 'idle' -and $off.action -eq '' -and $same.action -eq '' -and $same.why -eq 'Up to date' -and $game.action -eq '' -and $game.why -match 'running' -and $hand.action -eq '' -and $unknown.action -eq '' -and $tried.action -eq '' -and
            $start.phase -eq 'updating' -and $start.action -eq 'start' -and $start.build -eq '2026.12.09.17.02' -and $start.notice -match 'has an update' -and
            $wait.phase -eq 'updating' -and $wait.action -eq '' -and $wait.notice -eq '' -and $stale.phase -eq 'updating' -and
            $done.phase -eq 'updated' -and $done.notice -eq 'The Warframe update is done.' -and $fault.phase -eq 'closing' -and $fault.action -eq 'close' -and $gone.phase -eq 'idle' -and $gone.notice -match 'closed before' -and
            $lostUpd.phase -eq 'updating' -and $lostUpd.action -eq '' -and $lostUpd.why -match 'tries again by itself' -and $lostAfter.phase -eq 'updating' -and $lostAfter.action -eq '' -and $played.phase -eq 'idle' -and $played.action -eq '' -and
            $asked.phase -eq 'optimizing' -and $asked.action -eq 'press' -and $asked.notice -match 'Optimizing now' -and $soon.phase -eq 'updated' -and $soon.action -eq '' -and $noAsk.phase -eq 'closing' -and $noAsk.action -eq 'close' -and $noAsk.notice -eq '' -and
            $going.phase -eq 'optimizing' -and $going.action -eq '' -and $going.why -eq 'Optimizing: 50%' -and $oldDefrag.phase -eq 'optimizing' -and
            $optDone.phase -eq 'closing' -and $optDone.action -eq 'close' -and $optDone.notice -eq 'Optimizing the Warframe files is done.' -and $still.action -eq 'close' -and $closed.phase -eq 'idle' -and $closed.action -eq ''
    }
    Test-Check 'Plan 32: the setting is off at first, is saved as on or off only, and the updater''s own page says so; in a test run it never acts' {
        $u0 = (Invoke-TestRequest -Path '/api/updater' -Headers $auth).Body | ConvertFrom-Json
        $on = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdater":"on"}'
        $badSet = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdater":"always"}'
        $u1 = (Invoke-TestRequest -Path '/api/updater' -Headers $auth).Body | ConvertFrom-Json
        $acted = Update-PantheonGameUpdater -Settings ([pscustomobject]@{ DataRoot = $scratch }) -On $true -WorldBuild '2099.01.01.00.00/x' -Notify $null -Clock $null
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdater":"off"}')
        $u0.setting -eq 'off' -and $u0.phase -eq 'idle' -and $on.Status -eq 200 -and $badSet.Status -eq 400 -and $u1.setting -eq 'on' -and $u1.active -eq $false -and $null -eq $acted -and
            -not (Test-Path (Join-Path $scratch 'updater.json')) -and (Invoke-TestRequest -Path '/api/updater').Status -eq 401
    }
    # --- Plan 32, part 2 (s54): waking the PC for an expected update. Only the planning runs here: no task is made,
    # the PC is never kept awake or put to sleep in a test. ---
    Test-Check 'Plan 32: the next window to wake for is the earliest one that has not ended among the announced times and the player''s own time, and never the usual hour of updates, which is a guess; each is three to five hours long and the PC is woken five minutes before; a new game build is not waited for; a missed window comes again at the same hour on the next three days' {
        $H = 3600000L; $now = 1800000000000
        $w = @([pscustomobject]@{ from = $now + 30 * $H; to = $now + 33.5 * $H; reason = 'announced'; text = 'December 9 at 11am ET'; title = 'Warframe: Tau Available December 9!' },
            [pscustomobject]@{ from = $now + 10 * $H; to = $now + 11.5 * $H; reason = 'usual hotfix time'; text = '9 of 20 at this hour' },
            [pscustomobject]@{ from = $now - 1 * $H; to = $now + 1 * $H; reason = 'new game build'; text = 'x' },
            [pscustomobject]@{ from = $now - 9 * $H; to = $now - 6 * $H; reason = 'announced'; text = 'November 1'; title = 'Update coming November 1' },
            [pscustomobject]@{ from = $now + 50 * $H; to = $now + 60 * $H; reason = 'announced'; text = 'December 11, 2026'; title = 'Hotfix arrives December 11' },
            [pscustomobject]@{ from = $now + 2 * $H; to = $now + 11 * $H; reason = 'announced'; text = 'November 30, 2026'; title = 'Movember 2026 FAQ MEGATHREAD' },
            [pscustomobject]@{ from = $now + 3 * $H; to = $now + 12 * $H; reason = 'announced'; text = 'December 31'; title = 'Update 44: Iceblade of Narin' },
            [pscustomobject]@{ from = $now + 4 * $H; to = $now + 13 * $H; reason = 'announced'; text = 'February 10'; title = 'TennoCon 2027 Tickets on Sale February 10' },
            [pscustomobject]@{ from = $now + 5 * $H; to = $now + 6.5 * $H; reason = 'usual update time'; text = '1 of 5 at this hour' })
        $first = Get-PantheonWakePlan -Now $now -Windows $w -Missed @()
        $later = Get-PantheonWakePlan -Now ($now + 14 * $H) -Windows $w -Missed @()
        $long = Get-PantheonWakePlan -Now ($now + 40 * $H) -Windows $w -Missed @()
        $inside = Get-PantheonWakePlan -Now ($now + 31 * $H) -Windows $w -Missed @()
        $missed = @([pscustomobject]@{ from = $now - 9 * $H; to = $now - 6 * $H; reason = 'announced' })
        $again = Get-PantheonWakePlan -Now ($now + 12 * $H) -Windows @() -Missed $missed
        $gone = Get-PantheonWakePlan -Now ($now + 100 * $H) -Windows @() -Missed $missed
        $own = Get-PantheonWakePlan -Now $now -Windows @([pscustomobject]@{ from = $now + 2 * $H; to = $now + 5 * $H; reason = 'your time'; text = '' }) -Missed @()
        $first.reason -eq 'announced' -and $first.from -eq $now + 30 * $H -and $first.to -eq $now + 33.5 * $H -and $first.wakeAt -eq $now + 30 * $H - 300000 -and
            $null -eq (Get-PantheonWakePlan -Now $now -Windows @($w[1], $w[8]) -Missed @()) -and
            $later.reason -eq 'announced' -and $later.to -eq $now + 33.5 * $H -and $inside.from -eq $now + 30 * $H -and $long.from -eq $now + 50 * $H -and $long.to -eq $now + 55 * $H -and
            $null -eq $again -and $null -eq $gone -and $own.reason -eq 'your time' -and
            $null -eq (Get-PantheonWakePlan -Now $now -Windows @() -Missed @()) -and $null -eq (Get-PantheonWakePlan -Now $now -Windows @($w[2]) -Missed @())
    }
    Test-Check 'Plan 32: staying awake and sleeping again: the PC is held awake from the wake to the window''s end while no update is out, and for as long as an update is seen through; when that ends it is put to sleep only if the wake found it asleep and nobody touched it since; a window that passes with no update is remembered as missed' {
        $H = 3600000L; $t = 1800000000000
        $plan = [pscustomobject]@{ wakeAt = $t - 300000; from = $t; to = $t + 3 * $H; reason = 'announced'; text = '' }
        $asleep = [pscustomobject]@{ at = $t - 290000; wasAsleep = $true }; $awake = [pscustomobject]@{ at = $t - 290000; wasAsleep = $false }
        $quiet = [pscustomobject]@{ updateOut = $false; lastInputAt = $t - 9 * $H }; $touched = [pscustomobject]@{ updateOut = $false; lastInputAt = $t + 600000 }
        $rec = { param($phase, $for, $upd) [pscustomobject]@{ phase = $phase; awakeFor = $for; updatedAt = $upd } }
        $before = Get-PantheonWakeStep -Now ($t - 600000) -Plan $plan -Wake $null -Record (& $rec 'idle' 0 0) -Facts $quiet
        $begin = Get-PantheonWakeStep -Now ($t - 280000) -Plan $plan -Wake $asleep -Record (& $rec 'idle' 0 0) -Facts $quiet
        $waiting = Get-PantheonWakeStep -Now ($t + 1 * $H) -Plan $plan -Wake $asleep -Record (& $rec 'idle' $t 0) -Facts $quiet
        $working = Get-PantheonWakeStep -Now ($t + 4 * $H) -Plan $null -Wake $asleep -Record (& $rec 'optimizing' $t ($t + 2 * $H)) -Facts $quiet
        $doneSleep = Get-PantheonWakeStep -Now ($t + 2.5 * $H) -Plan $plan -Wake $asleep -Record (& $rec 'idle' $t ($t + 2 * $H)) -Facts $quiet
        $doneAwake = Get-PantheonWakeStep -Now ($t + 2.5 * $H) -Plan $plan -Wake $awake -Record (& $rec 'idle' $t ($t + 2 * $H)) -Facts $quiet
        $doneTouched = Get-PantheonWakeStep -Now ($t + 2.5 * $H) -Plan $plan -Wake $asleep -Record (& $rec 'idle' $t ($t + 2 * $H)) -Facts $touched
        $missed = Get-PantheonWakeStep -Now ($t + 3 * $H + 1000) -Plan $null -Wake $asleep -Record (& $rec 'idle' $t 0) -Facts $quiet
        $oldWake = Get-PantheonWakeStep -Now ($t + 3 * $H + 1000) -Plan $null -Wake ([pscustomobject]@{ at = $t - 48 * $H; wasAsleep = $true }) -Record (& $rec 'idle' $t 0) -Facts $quiet
        $byHand = Get-PantheonWakeStep -Now $t -Plan $null -Wake $null -Record (& $rec 'updating' 0 0) -Facts $quiet
        -not $before.hold -and $begin.hold -and -not $begin.sleep -and $waiting.hold -and -not $waiting.done -and $working.hold -and
            $doneSleep.done -and $doneSleep.sleep -and $null -eq $doneSleep.missed -and $doneAwake.done -and -not $doneAwake.sleep -and $doneTouched.done -and -not $doneTouched.sleep -and
            $missed.done -and $missed.missed -eq $t -and $missed.sleep -and -not $missed.hold -and $oldWake.done -and -not $oldWake.sleep -and $byHand.hold
    }
    Test-Check 'Plan 32: a window whose update was seen through is not waited in again: once that hold has ended the PC is not held awake for the same window a second time, but an update under way is still seen through' {
        $H = 3600000L; $t = 1800000000000
        $plan = [pscustomobject]@{ wakeAt = $t - 300000; from = $t; to = $t + 3 * $H; reason = 'your time'; text = '' }
        $quiet = [pscustomobject]@{ updateOut = $false; lastInputAt = $t - 9 * $H }
        $rec = { param($phase, $for, $upd) [pscustomobject]@{ phase = $phase; awakeFor = $for; updatedAt = $upd } }
        $after = Get-PantheonWakeStep -Now ($t + 600000) -Plan $plan -Wake $null -Record (& $rec 'idle' 0 ($t - 200000)) -Facts $quiet
        $olderUpdate = Get-PantheonWakeStep -Now ($t + 600000) -Plan $plan -Wake $null -Record (& $rec 'idle' 0 ($t - 48 * $H)) -Facts $quiet
        $another = Get-PantheonWakeStep -Now ($t + 600000) -Plan $plan -Wake $null -Record (& $rec 'updating' 0 ($t - 200000)) -Facts $quiet
        -not $after.hold -and -not $after.done -and -not $after.sleep -and $olderUpdate.hold -and $another.hold
    }
    Test-Check 'Plan 32: starting the launcher is not the player touching the PC: input in the seconds around Pantheon''s own start of the launcher does not stop the PC being put back to sleep, and input at any other time after the wake does' {
        $H = 3600000L; $t = 1800000000000
        $plan = [pscustomobject]@{ wakeAt = $t - 300000; from = $t; to = $t + 3 * $H; reason = 'your time'; text = '' }
        $asleep = [pscustomobject]@{ at = $t - 600000; wasAsleep = $true }
        $start = $t - 240000
        $rec = [pscustomobject]@{ phase = 'idle'; awakeFor = $t; updatedAt = $start + 20000; startedAt = $start }
        $step = { param($inputAt) Get-PantheonWakeStep -Now ($t - 120000) -Plan $plan -Wake $asleep -Record $rec -Facts ([pscustomobject]@{ updateOut = $true; lastInputAt = $inputAt }) }
        (& $step ($start + 300)).sleep -and (& $step ($start + 9000)).sleep -and -not (& $step ($start + 30000)).sleep -and -not (& $step ($start - 20000)).sleep -and (& $step ($t - 9 * $H)).sleep
    }
    Test-Check 'Plan 32: the wake task is left alone around its own time: Windows wakes the PC some seconds early, and a task removed then would never run; it is made for the next window, and removed once its time is well past' {
        $M = 60000L; $t = 1800000000000
        $plan = [pscustomobject]@{ wakeAt = $t; from = $t + 5 * $M; to = $t + 185 * $M }
        $next = [pscustomobject]@{ wakeAt = $t + 24 * 60 * $M; from = $t + 24 * 60 * $M + 5 * $M; to = $t + 27 * 60 * $M }
        (Get-PantheonWakeTaskTime -Now ($t - 30 * $M) -Plan $plan -TaskAt 0) -eq $t -and
            (Get-PantheonWakeTaskTime -Now ($t - 24000) -Plan $plan -TaskAt $t) -eq $t -and
            (Get-PantheonWakeTaskTime -Now ($t + 30000) -Plan $plan -TaskAt $t) -eq $t -and
            (Get-PantheonWakeTaskTime -Now ($t + 3 * $M) -Plan $plan -TaskAt $t -Finished $true) -eq 0 -and
            (Get-PantheonWakeTaskTime -Now ($t + 3 * $M) -Plan $next -TaskAt $t) -eq $next.wakeAt -and
            (Get-PantheonWakeTaskTime -Now ($t - 30000) -Plan $plan -TaskAt 0) -eq 0 -and
            (Get-PantheonWakeTaskTime -Now $t -Plan $null -TaskAt 0) -eq 0
    }
    Test-Check 'Plan 32 (s58): the wake task runs again every 30 minutes to the window''s end, and is kept through the window as a second chance and a watchdog until the window''s update is seen through or stopped; then, or once the window has ended, it is removed' {
        $M = 60000L; $H = 3600000L; $t = 1800000000000
        $plan = [pscustomobject]@{ wakeAt = $t; from = $t + 5 * $M; to = $t + 10 * $H }
        (Get-PantheonWakeTaskTime -Now ($t + 3 * $M) -Plan $plan -TaskAt $t) -eq $t -and
            (Get-PantheonWakeTaskTime -Now ($t + 5 * $H) -Plan $plan -TaskAt $t) -eq $t -and
            (Get-PantheonWakeTaskTime -Now ($t + 5 * $H) -Plan $plan -TaskAt $t -Finished $true) -eq 0 -and
            (Get-PantheonWakeTaskTime -Now ($t + 30000) -Plan $plan -TaskAt $t -Finished $true) -eq 0 -and
            (Get-PantheonWakeTaskTime -Now ($t + 10 * $H + 1000) -Plan $plan -TaskAt $t) -eq 0 -and
            (Get-PantheonWakeTaskTime -Now ($t + 5 * $H) -Plan $plan -TaskAt 0) -eq 0 -and
            (Get-PantheonWakeRepeat -WakeAt $t -Until ($t + 10 * $H)) -eq 10 * $H -and (Get-PantheonWakeRepeat -WakeAt $t -Until ($t + 20 * $M)) -eq 0 -and
            (Get-PantheonWakeRepeat -WakeAt 0 -Until ($t + 10 * $H)) -eq 0
    }
    Test-Check 'Plan 32 (s58): the wake script keeps a note of the last 12 hours that says the PC was asleep when a later run finds it awake, and starts Pantheon when it is not running' {
        $w = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'helper\Wake-Pantheon.ps1'))
        $w -match 'if \(-not \$wasAsleep -and \(Test-Path -LiteralPath \$notePath\)\)' -and $w -match '\$old\.wasAsleep -and' -and $w -match '12 \* 3600000' -and $w -match 'if \(-not \$keep\)' -and
            $w -match 'if \(-not \$running\)'
    }
    Test-Check 'Plan 32 (s58): in a window an update is expected in, a failed try is made again after 20 minutes, three times, then waits six hours; outside a window the wait is six hours' {
        $M = 60000L; $H = 3600000L; $t = 1800000000000
        $f = [pscustomobject]@{ on = $true; worldBuild = '2026.12.09.17.02/x'; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $false; log = $null; defrag = $null; prompt = ''; lastInputAt = 0; answer = ''; worldAgeMs = 60000 }
        $r = { param($for, $tries, $ago) @{ phase = 'idle'; build = ''; startedAt = 0; phaseAt = 0; triedBuild = '2026.12.09.17.02'; triedAt = ($t - $ago); tries = $tries; awakeFor = $for } }
        $again = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - $H) 1 (25 * $M)) -Facts $f
        $wait = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - $H) 1 (10 * $M)) -Facts $f
        $third = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - $H) 2 (21 * $M)) -Facts $f
        $spent = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - $H) 3 (25 * $M)) -Facts $f
        $outside = Get-PantheonUpdaterStep -Now $t -Record (& $r 0 1 (25 * $M)) -Facts $f
        $late = Get-PantheonUpdaterStep -Now $t -Record (& $r 0 1 (7 * $H)) -Facts $f
        $again.action -eq 'start' -and $again.build -eq '2026.12.09.17.02' -and $wait.action -eq '' -and $wait.why -match 'try 2 of 3' -and $third.action -eq 'start' -and
            $spent.action -eq '' -and $spent.why -eq 'This update was tried a short while ago' -and $outside.action -eq '' -and $late.action -eq 'start'
    }
    Test-Check 'Plan 32 (s58): an update with no new log line and no disk or network work for 30 minutes is stuck: the launcher is closed and the update tried again; any sign of work keeps it going' {
        $M = 60000L; $t0 = 1800000000000
        $log = [pscustomobject]@{ exists = $true; writtenAt = $t0 + 60000; steps = @(); updateDone = $false; updateFailed = $false; finished = $false }
        $f = { param($act) [pscustomobject]@{ on = $true; worldBuild = '2026.12.09.17.02/x'; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $true; log = $log; defrag = $null; prompt = ''; lastInputAt = 0; answer = ''; activityAt = $act } }
        $upd = @{ phase = 'updating'; build = '2026.12.09.17.02'; startedAt = $t0; phaseAt = $t0 }
        $stuck = Get-PantheonUpdaterStep -Now ($t0 + 40 * $M) -Record $upd -Facts (& $f ($t0 + 5 * $M))
        $working = Get-PantheonUpdaterStep -Now ($t0 + 40 * $M) -Record $upd -Facts (& $f ($t0 + 35 * $M))
        $young = Get-PantheonUpdaterStep -Now ($t0 + 29 * $M) -Record $upd -Facts (& $f 0)
        $stuck.phase -eq 'closing' -and $stuck.action -eq 'close' -and $stuck.notice -match 'no sign of work for 30 minutes' -and
            $working.phase -eq 'updating' -and $working.action -eq '' -and $young.phase -eq 'updating' -and $young.action -eq ''
    }
    Test-Check 'Plan 32 (s58): when the build DE''s servers run has not been read for an hour of a window, the launcher is started anyway (it checks for an update itself), at most once an hour and three times a window; never outside a window, and not when the servers'' build shows the update' {
        $M = 60000L; $H = 3600000L; $t = 1800000000000
        $f = { param($world, $age) [pscustomobject]@{ on = $true; worldBuild = $world; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $false; log = $null; defrag = $null; prompt = ''; lastInputAt = 0; answer = ''; worldAgeMs = $age } }
        $r = { param($for, $bFor, $bTries, $bAgo) @{ phase = 'idle'; build = ''; startedAt = 0; phaseAt = 0; triedBuild = ''; triedAt = 0; awakeFor = $for; blindFor = $bFor; blindTries = $bTries; blindAt = ($t - $bAgo) } }
        $old = '2026.10.28.09.54/x'
        $blind = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 2 * $H) 0 0 0) -Facts (& $f $old (2 * $H))
        $never = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 2 * $H) 0 0 0) -Facts (& $f '' -1)
        $earlyWindow = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 30 * $M) 0 0 0) -Facts (& $f $old (9 * $H))
        $noWindow = Get-PantheonUpdaterStep -Now $t -Record (& $r 0 0 0 0) -Facts (& $f $old (9 * $H))
        $fresh = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 2 * $H) 0 0 0) -Facts (& $f $old (10 * $M))
        $hour = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 3 * $H) ($t - 3 * $H) 1 (30 * $M)) -Facts (& $f $old (2 * $H))
        $next = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 3 * $H) ($t - 3 * $H) 1 (61 * $M)) -Facts (& $f $old (2 * $H))
        $three = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 3 * $H) ($t - 3 * $H) 3 (2 * $H)) -Facts (& $f $old (2 * $H))
        $otherWindow = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 3 * $H) ($t - 30 * $H) 3 (28 * $H)) -Facts (& $f $old (2 * $H))
        $shows = Get-PantheonUpdaterStep -Now $t -Record (& $r ($t - 2 * $H) 0 0 0) -Facts (& $f '2026.12.09.17.02/x' (2 * $H))
        $doneRec = @{ phase = 'updating'; build = 'blind'; startedAt = $t; phaseAt = $t }
        $doneFacts = [pscustomobject]@{ on = $true; worldBuild = $old; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $true; prompt = ''; lastInputAt = 0; answer = ''; activityAt = $t + 60000
            log = [pscustomobject]@{ exists = $true; writtenAt = $t + 60000; steps = @(); updateDone = $true; updateFailed = $false; finished = $false }; defrag = $null }
        $checked = Get-PantheonUpdaterStep -Now ($t + 90000) -Record $doneRec -Facts $doneFacts
        $blind.action -eq 'start' -and $blind.build -eq 'blind' -and $blind.notice -match 'anyway' -and $never.action -eq 'start' -and $never.build -eq 'blind' -and
            $earlyWindow.action -eq '' -and $noWindow.action -eq '' -and $noWindow.why -eq 'Up to date' -and $fresh.action -eq '' -and
            $hour.action -eq '' -and $hour.why -match 'an hour after' -and $next.action -eq 'start' -and $three.action -eq '' -and $three.why -match 'three times' -and $otherWindow.action -eq 'start' -and
            $shows.action -eq 'start' -and $shows.build -eq '2026.12.09.17.02' -and
            $checked.phase -eq 'updated' -and $checked.notice -eq 'The launcher has finished its check for an update.'
    }
    Test-Check 'Pantheon updates: a wake task made by another version''s folder is seen as stale; this copy''s, or none, is not' {
        $mine = 'C:\P\versions\0.0.7\Pantheon\helper\Wake-Pantheon.ps1'
        $argsFor = { param($p) '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -DataRoot "D"' -f $p }
        (Test-PantheonWakeTaskStale -Arguments (& $argsFor 'C:\P\versions\0.0.6\Pantheon\helper\Wake-Pantheon.ps1') -ScriptPath $mine) -and
            -not (Test-PantheonWakeTaskStale -Arguments (& $argsFor $mine) -ScriptPath $mine) -and
            -not (Test-PantheonWakeTaskStale -Arguments (& $argsFor $mine.ToUpper()) -ScriptPath $mine) -and
            -not (Test-PantheonWakeTaskStale -Arguments '' -ScriptPath $mine)
    }
    Test-Check 'Pantheon updates (s59): the wake task starts Windows Script Host, which runs the wake script with no window (powershell.exe started by the task flashed its console)' {
        $u = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'helper\Pantheon.Updater.psm1'))
        $j = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'helper\Wake-Pantheon-Hidden.js'))
        $u -match "System32\\wscript\.exe" -and $u -match "//B //Nologo //E:JScript" -and $u -notmatch "New-ScheduledTaskAction -Execute 'powershell\.exe'" -and
            $u -match "-ScriptPath \(Join-Path \`$PSScriptRoot 'Wake-Pantheon-Hidden\.js'\)" -and
            $j -match "\\\\Wake-Pantheon\.ps1" -and $j -match "-DataRoot" -and $j -match "', 0, false\);" -and [regex]::Matches($j, '[^\x00-\x7F]').Count -eq 0
    }
    Test-Check 'Pantheon updates: the wake script starts an installed copy through the install''s own launcher (it follows current.txt)' {
        $w = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'helper\Wake-Pantheon.ps1'))
        $w -match "-eq 'versions'" -and $w -match "current\.txt" -and $w -match "\`$cmd = Join-Path \`$root 'Start-Pantheon\.cmd'"
    }
    Test-Check 'Plan 32: the wait for an expected update lasts until the hour of that same day the player set, at least three hours, so a late update is still fetched that day; a window that passed is not planned for a later day' {
        $H = 3600000L
        $local = New-Object DateTime 2026, 12, 9, 10, 0, 0, ([DateTimeKind]::Local)
        $ms = { param($d) [long]($d.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds }
        $from = & $ms $local
        $w = @([pscustomobject]@{ from = $from; to = $from + 2 * $H; reason = 'your time'; text = '' })
        $day = Get-PantheonWakePlan -Now ($from - $H) -Windows $w -UntilMinutes (17 * 60)
        $short = Get-PantheonWakePlan -Now ($from - $H) -Windows $w -UntilMinutes (11 * 60)
        $old = Get-PantheonWakePlan -Now ($from - $H) -Windows $w
        $late = Get-PantheonWakePlan -Now ($from + 6 * $H) -Windows $w -UntilMinutes (17 * 60)
        $after = Get-PantheonWakePlan -Now ($from + 8 * $H) -Windows $w -UntilMinutes (17 * 60)
        $nextDay = Get-PantheonWakePlan -Now ($from + 25 * $H) -Windows $w -Missed @([pscustomobject]@{ from = $from; to = $from + 7 * $H; reason = 'your time' }) -UntilMinutes (17 * 60)
        $day.to -eq (& $ms $local.Date.AddHours(17)) -and $day.wakeAt -eq $from - 300000 -and $short.to -eq $from + 3 * $H -and $old.to -eq $from + 3 * $H -and
            $late.to -eq $day.to -and $null -eq $after -and $null -eq $nextDay
    }
    Test-Check 'Plan 32: asked first when the PC is in use: with the PC touched in the last five minutes the launcher is not started but asked about for 30 seconds; Go ahead starts it at once, no answer starts it when the time is up, Not now leaves it until the PC has been untouched for ten minutes; an unused PC is not asked' {
        $t = 1800000000000; $M = 60000L
        $f = { param($inputAt, $answer) [pscustomobject]@{ on = $true; worldBuild = '2026.12.09.10.00/x'; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $false; log = $null; defrag = $null; prompt = ''; lastInputAt = $inputAt; answer = $answer } }
        $r = { param($phase, $phaseAt, $later) [pscustomobject]@{ phase = $phase; build = $(if ($phase -eq 'asking') { '2026.12.09.10.00' } else { '' }); startedAt = 0; phaseAt = $phaseAt; triedBuild = ''; triedAt = 0; stoppedBuild = ''; laterBuild = $later } }
        $unused = Get-PantheonUpdaterStep -Now $t -Record (& $r 'idle' 0 '') -Facts (& $f ($t - 20 * $M) '')
        $unknown = Get-PantheonUpdaterStep -Now $t -Record (& $r 'idle' 0 '') -Facts (& $f 0 '')
        $ask = Get-PantheonUpdaterStep -Now $t -Record (& $r 'idle' 0 '') -Facts (& $f ($t - 5000) '')
        $waiting = Get-PantheonUpdaterStep -Now ($t + 10000) -Record (& $r 'asking' $t '') -Facts (& $f ($t + 9000) '')
        $go = Get-PantheonUpdaterStep -Now ($t + 10000) -Record (& $r 'asking' $t '') -Facts (& $f ($t + 9000) 'go')
        $timeUp = Get-PantheonUpdaterStep -Now ($t + 30000) -Record (& $r 'asking' $t '') -Facts (& $f ($t + 29000) '')
        $later = Get-PantheonUpdaterStep -Now ($t + 10000) -Record (& $r 'asking' $t '') -Facts (& $f ($t + 9000) 'later')
        $stillUsed = Get-PantheonUpdaterStep -Now ($t + 30 * $M) -Record (& $r 'idle' $t '2026.12.09.10.00') -Facts (& $f ($t + 28 * $M) '')
        $leftAlone = Get-PantheonUpdaterStep -Now ($t + 30 * $M) -Record (& $r 'idle' $t '2026.12.09.10.00') -Facts (& $f ($t + 15 * $M) '')
        $gameOn = & $f ($t + 9000) ''; $gameOn.gameRunning = $true
        $game = Get-PantheonUpdaterStep -Now ($t + 10000) -Record (& $r 'asking' $t '') -Facts $gameOn
        $panel = Get-PantheonUpdaterPanel -Record ([pscustomobject]@{ phase = 'asking'; phaseAt = $t; note = ''; sleepAt = 0; awakeFor = 0; wakePlan = $null })
        $unused.action -eq 'start' -and $unknown.action -eq 'start' -and $ask.phase -eq 'asking' -and $ask.action -eq '' -and $ask.notice -match '30 seconds' -and
            $waiting.phase -eq 'asking' -and $waiting.action -eq '' -and $go.action -eq 'start' -and $go.phase -eq 'updating' -and $timeUp.action -eq 'start' -and
            $later.phase -eq 'idle' -and $later.later -and $later.action -eq '' -and $stillUsed.action -eq '' -and $stillUsed.why -match 'not now' -and $leftAlone.action -eq 'start' -and
            $game.phase -eq 'idle' -and $game.action -eq '' -and $panel.show -and $panel.step -eq 'asking' -and $panel.countdownTo -eq $t + 30000
    }
    Test-Check 'Plan 32: the time of day the wait lasts until is 17:00 at first and saved only as a time of day' {
        $s0 = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json)
        $bad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWakeUntil":"25:00"}'
        $good = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWakeUntil":"18:30"}'
        $s1 = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json)
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWakeUntil":"17:00"}')
        $u0 = $(if ($s0.PSObject.Properties.Name -contains 'settings') { $s0.settings } else { $s0 }); $u1 = $(if ($s1.PSObject.Properties.Name -contains 'settings') { $s1.settings } else { $s1 })
        $u0.gameUpdaterWakeUntil -eq '17:00' -and $bad.Status -eq 400 -and $good.Status -eq 200 -and $u1.gameUpdaterWakeUntil -eq '18:30'
    }
    Test-Check 'Plan 32: the minute before the PC is put back to sleep: it ends in sleep when nobody touches the PC, and any input after it began or Stay awake ends it without sleep' {
        $t = 1800000000000
        (Get-PantheonSleepCountdown -Now $t -SleepAt 0 -AskedAt 0 -LastInputAt $t -Stay $false) -eq 'none' -and
            (Get-PantheonSleepCountdown -Now ($t + 20000) -SleepAt ($t + 60000) -AskedAt $t -LastInputAt ($t - 500000) -Stay $false) -eq 'wait' -and
            (Get-PantheonSleepCountdown -Now ($t + 60000) -SleepAt ($t + 60000) -AskedAt $t -LastInputAt ($t - 500000) -Stay $false) -eq 'sleep' -and
            (Get-PantheonSleepCountdown -Now ($t + 60000) -SleepAt ($t + 60000) -AskedAt $t -LastInputAt ($t + 30000) -Stay $false) -eq 'cancel' -and
            (Get-PantheonSleepCountdown -Now ($t + 20000) -SleepAt ($t + 60000) -AskedAt $t -LastInputAt ($t - 500000) -Stay $true) -eq 'cancel'
    }
    Test-Check 'Plan 32: the window on top is shown while an update is seen through, while the PC is held awake for one that is expected and during the minute before sleep, each with its own words; with nothing under way it is not shown' {
        $t = 1800000000000
        $r = { param($phase, $note, $sleepAt, $awakeFor) [pscustomobject]@{ phase = $phase; note = $note; sleepAt = $sleepAt; awakeFor = $awakeFor; wakePlan = [pscustomobject]@{ to = $t + 3 * 3600000 } } }
        $idle = Get-PantheonUpdaterPanel -Record (& $r 'idle' 'Up to date' 0 0)
        $fetch = Get-PantheonUpdaterPanel -Record (& $r 'updating' '' 0 $t)
        $opt = Get-PantheonUpdaterPanel -Record (& $r 'optimizing' 'Optimizing: 40%' 0 0)
        $close = Get-PantheonUpdaterPanel -Record (& $r 'closing' '' 0 0)
        $wait = Get-PantheonUpdaterPanel -Record (& $r 'idle' '' 0 $t)
        $sleep = Get-PantheonUpdaterPanel -Record (& $r 'idle' '' ($t + 60000) 0)
        -not $idle.show -and $fetch.show -and $fetch.step -eq 'updating' -and $fetch.line -match 'Fetching' -and $opt.line -match '40%' -and $close.show -and
            $wait.show -and $wait.step -eq 'waiting' -and $wait.line -match 'keeps the PC awake until \d\d:\d\d' -and $wait.countdownTo -eq 0 -and
            $sleep.show -and $sleep.step -eq 'sleep' -and $sleep.countdownTo -eq $t + 60000
    }
    Test-Check 'Plan 32: Stop task lets go at once: the update under way is left to the player and not tried again until the switch has been off and on, the wait for its window is not taken up again, a pending sleep is called off, and with nothing under way it changes nothing' {
        $dir = Join-Path ([System.IO.Path]::GetTempPath()) ('pantheon-stop-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $dir | Out-Null
        try {
            $st = [pscustomobject]@{ DataRoot = $dir }
            $t = [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds
            $nothing = Stop-PantheonUpdaterTask -Settings $st
            $rec = Get-PantheonUpdaterRecord -Settings $st
            $rec.phase = 'optimizing'; $rec.build = '2026.12.09.10.00'; $rec.awakeFor = $t; $rec.sleepAt = $t + 60000; $rec.sleepAskedAt = $t
            $rec.wakePlan = [pscustomobject]@{ wakeAt = $t - 300000; from = $t; to = $t + 3 * 3600000; reason = 'your time'; text = '' }
            Save-PantheonUpdaterRecord -Settings $st -Record $rec
            [void](Stop-PantheonUpdaterTask -Settings $st)
            $after = Get-PantheonUpdaterRecord -Settings $st
            $facts = [pscustomobject]@{ on = $true; worldBuild = '2026.12.09.10.00/x'; installedBuild = '2026.10.28.09.54'; gameRunning = $false; launcherRunning = $true; log = $null; defrag = $null; prompt = 'Yes' }
            $step = Get-PantheonUpdaterStep -Now ($t + 30000) -Record $after -Facts $facts
            $facts.launcherRunning = $false
            $stepLater = Get-PantheonUpdaterStep -Now ($t + 8 * 3600000) -Record $after -Facts $facts
            $wake = Get-PantheonWakeStep -Now ($t + 60000) -Plan $after.wakePlan -Wake $null -Record $after -Facts ([pscustomobject]@{ updateOut = $true; lastInputAt = $t })
            $stoppedBuild = [string]$after.stoppedBuild; $after.stoppedBuild = ''
            $again = Get-PantheonUpdaterStep -Now ($t + 8 * 3600000) -Record $after -Facts $facts
            [string]$nothing.note -eq '' -and [string]$after.phase -eq 'idle' -and $stoppedBuild -eq '2026.12.09.10.00' -and [long]$after.sleepAt -eq 0 -and [long]$after.awakeFor -eq 0 -and
                [long]$after.stoppedFor -eq $t -and [string]$after.note -match '^You pressed Stop task' -and (Get-PantheonUpdaterPanel -Record $after).show -eq $false -and
                $step.action -eq '' -and $step.phase -eq 'idle' -and $stepLater.action -eq '' -and $stepLater.why -match 'You stopped this update' -and
                -not $wake.hold -and -not $wake.sleep -and $again.action -eq 'start'
        } finally { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
    }
    Test-Check 'Plan 32: the window on top starts hidden, takes what the helper tells it and ends when asked; it is never shown in a test' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.UpdaterPanel.psm1') -Force
        $panel = Start-PantheonUpdaterPanel
        try { $ready = [bool]$panel.Box.Ready; $panel.Box.Line = 'x'; Start-Sleep -Milliseconds 600; $hidden = -not [bool]$panel.Box.Visible } finally { Stop-PantheonUpdaterPanel -Panel $panel }
        $ready -and $hidden -and [bool]$panel.Box.Ended -and [string]$panel.Box.Error -eq ''
    }
    Test-Check 'Plan 32: the wake switch is off at first and saved as on or off; the player''s own time is a date and time or nothing; the updater''s page carries the wake''s state; in a test run no task is made' {
        $u0 = (Invoke-TestRequest -Path '/api/updater' -Headers $auth).Body | ConvertFrom-Json
        $ok = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWake":"on","gameUpdaterWakeAt":"2026-12-09 11:00"}'
        $bad = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWakeAt":"tomorrow"}'
        $u1 = (Invoke-TestRequest -Path '/api/updater' -Headers $auth).Body | ConvertFrom-Json
        $acted = Update-PantheonUpdateWake -Settings ([pscustomobject]@{ DataRoot = $scratch }) -On $true -Windows @() -WorldBuild '' -Notify $null
        [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"gameUpdaterWake":"off","gameUpdaterWakeAt":""}')
        $local = New-Object DateTime (2026, 12, 9, 11, 0, 0, [DateTimeKind]::Local)
        $u0.wake.setting -eq 'off' -and $ok.Status -eq 200 -and $bad.Status -eq 400 -and $u1.wake.setting -eq 'on' -and $u1.wake.when -eq '2026-12-09 11:00' -and $u1.wake.taskAt -eq 0 -and $null -eq $acted -and
            (ConvertTo-PantheonWakeTime '2026-12-09 11:00') -eq [long]($local.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds -and (ConvertTo-PantheonWakeTime 'soon') -eq 0 -and (ConvertTo-PantheonWakeTime '') -eq 0 -and
            -not (Get-ScheduledTask -TaskName 'Pantheon - wake for a Warframe update' -ErrorAction SilentlyContinue | Where-Object { $_.Actions[0].Arguments -match [regex]::Escape($scratch) })
    }
    Test-Check 'Session 6: a second start finds Pantheon already running (and opens it); a closed port is not Pantheon' {
        (Test-PantheonAlreadyRunning -Url "$base/") -and -not (Test-PantheonAlreadyRunning -Url 'http://127.0.0.1:47898/')
    }
    [void](Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"icon":"tile"}')

    # --- Plan 25: Pantheon in its own window (the window itself is never opened in a test) ---
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Window.psm1') -Force
    Test-Check 'Plan 25: own window on, keep running off and text size 100 by default; each is saved; bad values are refused and change nothing' {
        $w0 = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json)
        $set = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"ownWindow":"off","keepRunning":"on","textSize":125}'
        $got = ($set.Body | ConvertFrom-Json).settings
        $bad = @('{"ownWindow":"yes"}', '{"keepRunning":true}', '{"textSize":20}', '{"textSize":301}', '{"textSize":"big"}', '{"textSize":110.5}') | ForEach-Object { (Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body $_).Status }
        $kept = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json).settings
        $back = Invoke-TestRequest -Path '/api/settings' -Method 'POST' -Headers $auth -Body '{"ownWindow":"on","keepRunning":"off","textSize":100}'
        $w0.settings.ownWindow -eq 'on' -and $w0.settings.keepRunning -eq 'off' -and $w0.settings.textSize -eq 100 -and $w0.window.mode -eq 'none' -and -not $w0.window.open -and
            $set.Status -eq 200 -and $got.ownWindow -eq 'off' -and $got.keepRunning -eq 'on' -and $got.textSize -eq 125 -and
            @($bad | Where-Object { $_ -ne 400 }).Count -eq 0 -and $kept.textSize -eq 125 -and $kept.keepRunning -eq 'on' -and $back.Status -eq 200
    }
    Test-Check 'Plan 25: how Pantheon opens: nothing for a stand-in, the browser when the setting is off, the browser with a reason when the files or the runtime are missing, its own window otherwise' {
        $real = Get-PantheonSettings
        $quiet = [pscustomobject]@{ NoBrowser = $true }
        $open = [pscustomobject]@{ NoBrowser = $false }
        $on = @{ ownWindow = 'on' }; $off = @{ ownWindow = 'off' }
        $empty = Join-Path $scratch 'no-webview2'; New-Item -ItemType Directory -Path $empty -Force | Out-Null
        $wasDir = $env:PANTHEON_WEBVIEW2; $wasRun = $env:PANTHEON_WEBVIEW2_RUNTIME
        try {
            $env:PANTHEON_WEBVIEW2_RUNTIME = '158.0.1.2'
            $none = Get-PantheonWindowPlan -Settings $quiet -User $on
            $browser = Get-PantheonWindowPlan -Settings $open -User $off
            $window = Get-PantheonWindowPlan -Settings $open -User $on
            $env:PANTHEON_WEBVIEW2 = $empty
            $noFiles = Get-PantheonWindowPlan -Settings $open -User $on
            $env:PANTHEON_WEBVIEW2 = $wasDir
            $env:PANTHEON_WEBVIEW2_RUNTIME = 'none'
            $noRuntime = Get-PantheonWindowPlan -Settings $open -User $on
        } finally { $env:PANTHEON_WEBVIEW2 = $wasDir; $env:PANTHEON_WEBVIEW2_RUNTIME = $wasRun }
        $real.NoBrowser -and $none.mode -eq 'none' -and $browser.mode -eq 'browser' -and $browser.why -eq '' -and $window.mode -eq 'window' -and $window.why -eq '' -and
            $noFiles.mode -eq 'browser' -and $noFiles.why -match 'missing' -and $noRuntime.mode -eq 'browser' -and $noRuntime.why -match 'WebView2 runtime'
    }
    Test-Check 'Plan 25: the close rule: closing the window quits Pantheon by default; it is only put away with "keep running" on and a tray icon to bring it back' {
        (Get-PantheonCloseAction -User @{ keepRunning = 'off' } -HasTray $true) -eq 'quit' -and (Get-PantheonCloseAction -User @{ keepRunning = 'on' } -HasTray $true) -eq 'hide' -and
        (Get-PantheonCloseAction -User @{ keepRunning = 'on' } -HasTray $false) -eq 'quit' -and (Get-PantheonCloseAction -User (Get-PantheonUserSettings -Settings (Get-PantheonSettings)) -HasTray $true) -eq 'quit'
    }
    Test-Check 'Plan 25: the size and place of the window are kept and read back; a damaged or absurd one is not used' {
        $ws = Get-PantheonSettings
        $first = Get-PantheonWindowPlace -Settings $ws
        $saved = Save-PantheonWindowPlace -Settings $ws -Place @{ x = -1200; y = 40; width = 1400; height = 900; maximized = $true; extra = 'dropped' }
        $back = Get-PantheonWindowPlace -Settings $ws
        $tiny = Save-PantheonWindowPlace -Settings $ws -Place @{ x = 0; y = 0; width = 10; height = 10 }
        $text = Save-PantheonWindowPlace -Settings $ws -Place @{ x = 'left'; y = 0; width = 800; height = 600 }
        $still = Get-PantheonWindowPlace -Settings $ws
        [System.IO.File]::WriteAllText((Join-Path $ws.ConfigRoot 'window.json'), '{not json', (New-Object System.Text.UTF8Encoding($false)))
        $broken = Get-PantheonWindowPlace -Settings $ws
        Remove-Item -LiteralPath (Join-Path $ws.ConfigRoot 'window.json') -Confirm:$false
        $null -eq $first -and $saved -and $back.x -eq -1200 -and $back.width -eq 1400 -and $back.maximized -eq $true -and @($back.Keys).Count -eq 5 -and
            -not $tiny -and -not $text -and $still.height -eq 900 -and $null -eq $broken
    }
    Test-Check 'Plan 25: only web addresses outside Pantheon go to the normal browser' {
        $o = 'http://127.0.0.1:47811'
        (Test-PantheonOutsideLink -Uri 'https://wiki.warframe.com/w/Braton' -Origin $o) -and (Test-PantheonOutsideLink -Uri 'http://127.0.0.1:47812/' -Origin $o) -and
        -not (Test-PantheonOutsideLink -Uri ($o + '/') -Origin $o) -and -not (Test-PantheonOutsideLink -Uri ($o + '/js/main.js') -Origin $o) -and
        -not (Test-PantheonOutsideLink -Uri 'file:///C:/Windows/win.ini' -Origin $o) -and -not (Test-PantheonOutsideLink -Uri 'ms-settings:privacy' -Origin $o) -and -not (Test-PantheonOutsideLink -Uri '' -Origin $o)
    }
    Test-Check 'Plan 25: Pantheon started again while it runs asks the running one to show itself (one window, not two)' {
        $before = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json).window.shows
        $code = Start-PantheonHelper 6>$null
        $after = $before
        for ($i = 0; $i -lt 30 -and $after -eq $before; $i++) { Start-Sleep -Milliseconds 200; $after = ((Invoke-TestRequest -Path '/api/settings' -Headers $auth).Body | ConvertFrom-Json).window.shows }
        @($code)[-1] -eq 0 -and $after -eq ($before + 1)
    }
    Test-Check 'Plan 25: the helper loop quits when the window was closed, keeps the place of a moved window and a text size changed in the window' {
        $ws = Get-PantheonSettings
        $box = [hashtable]::Synchronized(@{ Place = @{ x = 10; y = 20; width = 1000; height = 700; maximized = $false }; PlaceChanged = $true; Zoom = 110; ZoomNow = 110; ZoomUser = 110; Closed = $false; Ended = $false; Error = ''; Hidden = $false; Show = $false })
        $fake = [pscustomobject]@{ Settings = $ws; Origin = $base; Running = $true; Tray = $null; ShowEvent = $null; Window = [pscustomobject]@{ Box = $box }; WindowPlan = [ordered]@{ mode = 'window'; why = '' }; WindowShows = 0 }
        Update-PantheonWindowState -State $fake 6>$null
        $place = Get-PantheonWindowPlace -Settings $ws
        $size = (Get-PantheonUserSettings -Settings $ws).textSize
        $stillRunning = $fake.Running
        $asked = Open-PantheonPage -State $fake
        $box.Closed = $true
        Update-PantheonWindowState -State $fake 6>$null
        Save-PantheonUserSettings -Settings $ws -Changes @{ textSize = 100 }
        Remove-Item -LiteralPath (Join-Path $ws.ConfigRoot 'window.json') -Confirm:$false
        $place.width -eq 1000 -and $size -eq 110 -and $box.ZoomUser -eq 0 -and $stillRunning -and $asked -eq 'window' -and $box.Show -eq $true -and $fake.WindowShows -eq 1 -and -not $fake.Running
    }
    Test-Check 'Plan 25: the release ships the two Microsoft files with their licence and notice, and (2026-12-12) the game prices source''s MIT notice; no other .dll or .txt' {
        Import-Module (Join-Path $PSScriptRoot 'Pantheon.Release.psm1') -Force
        $ship = @(Get-PantheonShippingFiles -RepoRoot $repoRoot)
        $odd = @($ship | Where-Object { $_ -match '\.(dll|txt|exe)$' } | Sort-Object)
        ($odd -join '|') -eq 'app/data/game/LICENSE-public-export-plus.txt|helper/webview2/LICENSE.txt|helper/webview2/Microsoft.Web.WebView2.Core.dll|helper/webview2/NOTICE.txt|helper/webview2/WebView2Loader.dll' -and $ship -contains 'helper/Pantheon.Window.psm1'
    }
    Test-Check 'every file kept under app\ ships (the Focus tree backgrounds and other .jpg pictures included)' {
        Import-Module (Join-Path $PSScriptRoot 'Pantheon.Release.psm1') -Force
        $ship = @(Get-PantheonShippingFiles -RepoRoot $repoRoot)
        @(Get-PantheonUnshippedFiles -RepoRoot $repoRoot).Count -eq 0 -and $ship -contains 'app/img/focus/bg-madurai.jpg'
    }
    if ($null -ne $wsKeep) { [System.IO.File]::WriteAllText($wsCache, $wsKeep, (New-Object System.Text.UTF8Encoding($false))) } else { Remove-Item -LiteralPath $wsCache -Confirm:$false }
    Test-Check 'unknown polarity, nine slot polarities or a bad stance id refused' {
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'badpol0000000000' 'A' ',"polarities":{"mods":["AP_NOPE"],"exilus":"","stance":""}')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'badpol0000000000' 'A' ',"polarities":{"mods":["","","","","","","","",""],"exilus":"","stance":""}')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'badpol0000000000' 'A' ',"polarities":{"mods":[],"exilus":"madurai","stance":""}')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'badpol0000000000' 'A' ',"stance":{"id":"C:\\evil","rank":1}')).Status -eq 400
    }
    Test-Check 'bad arcane id refused' { (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Headers $auth -Body (& $buildJson 'badarcane0000000' 'A' ',"arcane":{"id":"C:\\evil","rank":1}')).Status -eq 400 }
    Test-Check 'delete a build' { (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"zzzzzzzz00000000"}').Status -eq 200 -and ((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds.Count -eq 1 }
    Test-Check 'deleting an unknown build answers 404' { (Invoke-TestRequest -Path '/api/builds/delete' -Method 'POST' -Headers $auth -Body '{"id":"zzzzzzzz00000000"}').Status -eq 404 }
    Test-Check 'a damaged builds file falls back to its previous copy' {
        [System.IO.File]::WriteAllText($buildsFile, '{ broken', (New-Object System.Text.UTF8Encoding($false)))
        @(((Invoke-TestRequest -Path '/api/builds' -Headers $auth).Body | ConvertFrom-Json).builds).Count -ge 1
    }
    # Numbers from labelled Arsenal pictures (made-up label files in the test's own data folder).
    Import-Module (Join-Path $repoRoot 'helper\Pantheon.Arsenal.psm1') -Force
    $arsDir = Join-Path (Join-Path $env:PANTHEON_HOME 'trainer') 'snapshots'
    [void](New-Item -ItemType Directory -Path $arsDir -Force)
    $arsField = { param($kind, $name, $says, $x, $y) '{"kind":"' + $kind + '","name":"' + $name + '","says":"' + $says + '","read":"","origin":"owner","fx":' + $x + ',"fy":' + $y + ',"fw":0.03,"fh":0.016}' }
    $arsFields = @(
        (& $arsField 'Value' 'Selected Item Name (Primary Weapon)' 'TEST BRATON' 0.823 0.117), (& $arsField 'Value' 'Primary Weapon Rank' 'Max Rank' 0.824 0.161),
        (& $arsField 'Description' 'Primary Weapon description' 'A made-up rifle.' 0.823 0.192),
        (& $arsField 'Label' 'anything' 'AUTO' 0.823 0.503),
        (& $arsField 'Label' 'anything' 'Fire Rate' 0.823 0.522), (& $arsField 'Value' 'anything' '8.8' 0.945 0.524),
        (& $arsField 'Value' 'value stored before its label' '1.5s' 0.945 0.544), (& $arsField 'Label' 'anything' 'Reload' 0.823 0.546),
        (& $arsField 'Label' 'anything' 'Accuracy' 0.823 0.566), (& $arsField 'Value' 'anything' 'Very High' 0.927 0.566),
        (& $arsField 'Label' 'anything' 'Trigger' 0.823 0.588), (& $arsField 'Value' 'anything' 'AUTO' 0.94 0.588),
        (& $arsField 'Label' 'anything' 'DAMAGE' 0.823 0.63),
        (& $arsField 'Label' 'anything' 'Critical Chance' 0.823 0.651), (& $arsField 'Value' 'anything' '12%' 0.945 0.652),
        (& $arsField 'Label' 'anything' 'Critical Damage' 0.823 0.672), (& $arsField 'Value' 'anything' '1.6x' 0.945 0.672),
        (& $arsField 'Label' 'anything' 'Slash' 0.832 0.693), (& $arsField 'Value' 'anything' '60.5' 0.945 0.693),
        (& $arsField 'Label' 'anything' 'Total' 0.823 0.714), (& $arsField 'Value' 'anything' '2,114.5' 0.94 0.714),
        (& $arsField 'Icon or graphic' 'icon' '9' 0.823 0.735), (& $arsField 'Not text' '' '99' 0.945 0.735),
        (& $arsField 'Label' 'on the left of the window' 'Status' 0.1 0.76), (& $arsField 'Value' 'on the left of the window' '50%' 0.2 0.76),
        (& $arsField 'Button' 'button' 'EXIT' 0.938 0.925))
    $arsRecord = { param($id, $screen, $done, $fields) '{"id":"' + $id + '","at":' + $id + ',"file":"' + $id + '.png","width":1280,"height":540,"screen":"' + $screen + '","layout":"Primary stats","done":' + $done + ',"fields":[' + ($fields -join ',') + ']}' }
    $arsWrite = { param($name, $text) [System.IO.File]::WriteAllText((Join-Path $arsDir $name), $text, (New-Object System.Text.UTF8Encoding($false))) }
    & $arsWrite '1700000000001.json' (& $arsRecord '1700000000001' 'Arsenal' 'true' $arsFields)
    & $arsWrite '1700000000002.json' (& $arsRecord '1700000000002' 'Helminth' 'true' $arsFields)
    & $arsWrite '1700000000003.json' '{ broken'
    & $arsWrite '1700000000004.json' (& $arsRecord '1700000000004' 'Arsenal' 'false' @($arsFields[0], $arsFields[1], $arsFields[2]))
    & $arsWrite 'notes.json' (& $arsRecord '1700000000005' 'Arsenal' 'true' $arsFields)
    $arsAnswer = Invoke-TestRequest -Path '/api/arsenal' -Headers $auth
    $arsList = @(($arsAnswer.Body | ConvertFrom-Json).readings)
    Test-Check 'arsenal pictures: only labelled Arsenal pictures with stats are listed' { $arsAnswer.Status -eq 200 -and $arsList.Count -eq 1 -and $arsList[0].id -eq '1700000000001' -and $arsList[0].item -eq 'TEST BRATON' -and $arsList[0].slot -eq 'Primary Weapon' -and $arsList[0].confirmed -eq $true }
    Test-Check 'arsenal pictures: stats are grouped under the headings, label paired with the value on its row' {
        $s = @($arsList[0].sections)
        $s.Count -eq 2 -and $s[0].heading -eq 'AUTO' -and (@($s[0].stats | ForEach-Object { $_.key + '=' + $_.value }) -join ' ') -eq 'fireRate=8.8 reload=1.5' -and
        $s[1].heading -eq 'DAMAGE' -and (@($s[1].stats | ForEach-Object { $_.key + '=' + $_.value }) -join ' ') -eq 'critChance=12 critMultiplier=1.6 total=2114.5'
    }
    Test-Check 'arsenal pictures: words, icons, other panels and unknown stats are left out' { $arsAnswer.Body -notmatch 'Very High|Slash|"value":\s*9|"value":\s*50|EXIT|Accuracy' }
    Test-Check 'arsenal pictures: need the token' { (Invoke-TestRequest -Path '/api/arsenal').Status -eq 401 }
    Test-Check 'arsenal pictures: numbers as the game writes them' {
        (Get-PantheonArsenalValue '2,100') -eq 2100 -and (Get-PantheonArsenalValue '34%') -eq 34 -and (Get-PantheonArsenalValue '5.6x') -eq 5.6 -and (Get-PantheonArsenalValue '0.6s') -eq 0.6 -and
        $null -eq (Get-PantheonArsenalValue 'SILENT') -and $null -eq (Get-PantheonArsenalValue '') -and $null -eq (Get-PantheonArsenalValue '1e9') -and $null -eq (Get-PantheonArsenalValue 'goo')
    }
    # Hit pictures: the labelled damage numbers of a Simulacrum snapshot (labels only).
    $hitField = { param($name, $says, $read, $origin) '{"kind":"Damage number","name":"' + $name + '","says":"' + $says + '","read":"' + $read + '","origin":"' + $origin + '","fx":0.4,"fy":0.4,"fw":0.03,"fh":0.016}' }
    & $arsWrite '1700000000041.json' ((& $arsRecord '1700000000041' 'Simulacrum: hits' 'true' @((& $hitField 'Damage number (white)' '1,437' '1,437' 'reader'), (& $hitField 'Damage number (yellow)' '2.9K' '2.3K' 'reader'), (& $hitField 'Damage number (white)' '' '' 'reader'), (& $hitField 'Damage number (red)' 'x12' 'x12' 'reader'), (& $hitField 'Damage number (cyan)' '799' '' 'owner'), (& $arsField 'Label' '' 'CORRUPTED HEAVY GUNNER' 0.5 0.2))) -replace '"layout":"Primary stats"', '"layout":"Body hits"')
    Test-Check 'hit pictures: the numbers of a labelled Simulacrum picture come back with colour and who wrote them; text that is not a number is left out' {
        $hr = @(((Invoke-TestRequest -Path '/api/hits' -Headers $auth).Body | ConvertFrom-Json).readings)
        $h = @($hr | Where-Object { $_.id -eq '1700000000041' })[0]; $ns = @($h.numbers)
        $hr.Count -eq 1 -and $h.layout -eq 'Body hits' -and $h.confirmed -eq $true -and $ns.Count -eq 3 -and $ns[0].text -eq '1,437' -and $ns[0].colour -eq 'white' -and $ns[0].by -eq 'reader' -and
        $ns[1].text -eq '2.9K' -and $ns[1].colour -eq 'yellow' -and $ns[1].by -eq 'owner' -and $ns[2].text -eq '799' -and $ns[2].colour -eq 'cyan' -and $ns[2].by -eq 'owner' -and
        (Invoke-TestRequest -Path '/api/hits').Status -eq 401
    }
    Test-Check 'arsenal pictures: the Punch Through row is read' {
        $rec = (& $arsRecord '1700000000031' 'Arsenal' 'true' @((& $arsField 'Value' 'Selected Item Name (Primary Weapon)' 'TEST BOW' 0.823 0.117), (& $arsField 'Label' 'h' 'PRIMARY' 0.823 0.5), (& $arsField 'Label' 'l' 'Punch Through' 0.823 0.52), (& $arsField 'Value' 'v' '2.2' 0.945 0.52))) | ConvertFrom-Json
        $r = ConvertTo-PantheonArsenalReading -Record $rec
        $r.sections[0].stats[0].key -eq 'punchThrough' -and $r.sections[0].stats[0].value -eq 2.2
    }
    Test-Check 'arsenal pictures: a melee heavy attack is read from its own heading' {
        $rec = (& $arsRecord '1700000000009' 'Arsenal' 'false' @((& $arsField 'Value' 'Selected Item Name (Melee Weapon)' 'TEST BLADE' 0.823 0.117), (& $arsField 'Label' 'h' 'DAMAGE' 0.823 0.5), (& $arsField 'Label' 'l' 'Attack Speed' 0.823 0.52), (& $arsField 'Value' 'v' '1.63' 0.945 0.52), (& $arsField 'Label' 'h' 'HEAVY ATTACK' 0.823 0.56), (& $arsField 'Label' 'l' 'Damage' 0.823 0.58), (& $arsField 'Value' 'v' '7,534' 0.94 0.58))) | ConvertFrom-Json
        $r = ConvertTo-PantheonArsenalReading -Record $rec
        $r.confirmed -eq $false -and $r.sections[0].stats[0].key -eq 'fireRate' -and $r.sections[1].stats[0].key -eq 'heavyDamage' -and $r.sections[1].stats[0].value -eq 7534
    }
    Test-Check 'upgrade-screen pictures: the title gives the item, the left list the stats, named labels the mods' {
        $up = @((& $arsField 'Label' 'Screen title: item name and rank' 'UPGRADES/TEST BRATON [30]' 0.075 0.043), (& $arsField 'Label' 'Capacity' 'CAPACITY' 0.167 0.11),
            (& $arsField 'Label' 'h' 'AUTO' 0.166 0.158), (& $arsField 'Label' 'l' 'Fire Rate' 0.167 0.178), (& $arsField 'Value' 'v' '13.56' 0.308 0.179),
            (& $arsField 'Label' 'h' 'DAMAGE' 0.167 0.343), (& $arsField 'Label' 'l' 'Critical Chance' 0.167 0.362), (& $arsField 'Value' 'v' '12%' 0.312 0.363),
            (& $arsField 'Label' 'l' 'Total' 0.166 0.545), (& $arsField 'Value' 'v' '198.7' 0.308 0.546),
            (& $arsField 'Button' 'Config tab A (selected)' 'GRINEER' 0.443 0.115), (& $arsField 'Button' 'Config tab B' 'CORPUS' 0.498 0.115),
            (& $arsField 'Value' 'Fitted mod, slot 2' 'Split Chamber' 0.463 0.297), (& $arsField 'Value' 'Fitted mod, slot 1' 'Serration' 0.379 0.297), (& $arsField 'Value' 'Exilus mod' 'Tactical Reload' 0.755 0.36),
            (& $arsField 'Value' 'Arcane 1' 'Primary Merciless' 0.756 0.251), (& $arsField 'Value' 'Mod collection: mod name' 'Heavy Caliber' 0.183 0.81), (& $arsField 'Value' 'Mod collection: drain' '16' 0.235 0.78),
            (& $arsField 'Value' "Player's Platinum balance" '12,345' 0.867 0.052))
        $rec = ((& $arsRecord '1700000000011' 'Arsenal: Upgrade (mods)' 'true' $up) -replace 'Primary stats', 'Weapon, no hover') | ConvertFrom-Json
        $r = ConvertTo-PantheonArsenalReading -Record $rec
        $hov = ConvertTo-PantheonArsenalReading -Record (((& $arsRecord '1700000000012' 'Arsenal: Upgrade (mods)' 'false' $up) -replace 'Primary stats', 'Weapon, mod hovered') | ConvertFrom-Json)
        $r.screen -eq 'upgrade' -and $r.item -eq 'TEST BRATON' -and $r.config -eq 'GRINEER' -and $r.modsComplete -eq $true -and $hov.modsComplete -eq $false -and
        (@($r.mods | ForEach-Object { $_.slot + '=' + $_.name }) -join '; ') -eq '1=Serration; 2=Split Chamber; exilus=Tactical Reload' -and (@($r.arcanes) -join ',') -eq 'Primary Merciless' -and
        (@($r.sections | ForEach-Object { $_.heading + ':' + (@($_.stats | ForEach-Object { $_.key + '=' + $_.value }) -join ',') }) -join ' ') -eq 'AUTO:fireRate=13.56 DAMAGE:critChance=12,total=198.7' -and
        ($r | ConvertTo-Json -Depth 6) -notmatch 'Heavy Caliber|12345|CORPUS'
    }
    Test-Check 'arsenal pictures: a reading carries the reader''s version when the snapshot has one' {
        $withReader = ((& $arsRecord '1700000000021' 'Arsenal' 'true' $arsFields) -replace '"screen":', '"reader":"2026.11.23","screen":') | ConvertFrom-Json
        $badReader = ((& $arsRecord '1700000000022' 'Arsenal' 'true' $arsFields) -replace '"screen":', '"reader":"<x>","screen":') | ConvertFrom-Json
        (ConvertTo-PantheonArsenalReading -Record $withReader).reader -eq '2026.11.23' -and (ConvertTo-PantheonArsenalReading -Record $badReader).reader -eq '' -and $arsList[0].reader -eq ''
    }
    Test-Check 'upgrade-screen pictures: without a readable title nothing is given; an Arsenal reading says which screen it is' {
        $noTitle = ConvertTo-PantheonArsenalReading -Record ((& $arsRecord '1700000000013' 'Arsenal: Upgrade (mods)' 'true' @((& $arsField 'Value' 'Fitted mod, slot 1' 'Serration' 0.379 0.297))) | ConvertFrom-Json)
        $null -eq $noTitle -and $arsList[0].screen -eq 'arsenal' -and -not $arsList[0].PSObject.Properties['mods']
    }
    # Kata calibration checks.
    $checkBody = '{"id":"kata0000aaaa1111","weapon":"/Lotus/Weapons/Tenno/Rifle/Rifle","label":"Braton config A","gameBuild":"2026.11.01.00.00/PantheonTestBuild","rows":[{"key":"damage","expected":65.5875,"typed":65.6},{"key":"critChance","expected":12,"typed":12,"sneaky":1}],"extra":"dropped"}'
    $checkSaved = Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $checkBody
    $checksFile = Join-Path $env:PANTHEON_CONFIG 'checks.json'
    Test-Check 'a Kata check is saved with its numbers, unknown fields dropped' {
        $c = @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks)[0]
        $checkSaved.Status -eq 200 -and $c.label -eq 'Braton config A' -and @($c.rows).Count -eq 2 -and $c.rows[0].typed -eq 65.6 -and $c.at -gt 0 -and
            (Test-Path $checksFile) -and -not ((Get-Content $checksFile -Raw) -match 'sneaky|dropped')
    }
    # A check that keeps its build, context, tags and retake recipe.
    $checkBuild = '"build":' + (& $buildJson 'kata0000bbbb2222' 'Braton check' ',"framePassive":"","stance":null') + ',"context":{"frame":"Excalibur Umbra","config":"A (GRINEER)","screen":"upgrade","snapshot":"1795412257548","source":"picture","mode":0,"reader":"","extra":"x"},"tags":["screen:upgrade","item:braton","kind:primary","mods:1"],"recipe":"Arsenal, Braton, Upgrade, config A (GRINEER), Excalibur Umbra equipped, nothing hovered, collection at top."'
    $checkFull = '{"id":"kata0000bbbb2222","weapon":"/Lotus/Weapons/Tenno/Rifle/Rifle","label":"Braton with build","gameBuild":"2026.11.01.00.00/PantheonTestBuild","rows":[{"key":"damage","expected":65.5875,"typed":65.6}],' + $checkBuild + '}'
    $checkFullSaved = Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $checkFull
    Test-Check 'a Kata check keeps its build, the Warframe, where the numbers came from, tags and the retake recipe; an older check reads back without them' {
        $all = @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks)
        $c = @($all | Where-Object { $_.id -eq 'kata0000bbbb2222' })[0]; $old = @($all | Where-Object { $_.id -eq 'kata0000aaaa1111' })[0]
        $checkFullSaved.Status -eq 200 -and $c.build.weapon -eq '/Lotus/Weapons/Tenno/Rifle/Rifle' -and $c.build.mods[0].rank -eq 10 -and @($c.build.polarities.mods).Count -eq 8 -and
        $c.context.frame -eq 'Excalibur Umbra' -and $c.context.config -eq 'A (GRINEER)' -and $c.context.screen -eq 'upgrade' -and $c.context.snapshot -eq '1795412257548' -and $c.context.source -eq 'picture' -and
        -not $c.context.PSObject.Properties['extra'] -and (@($c.tags) -join '|') -eq 'screen:upgrade|item:braton|kind:primary|mods:1' -and $c.recipe -like 'Arsenal, Braton, Upgrade*' -and
        $null -eq $old.build -and @($old.tags).Count -eq 0 -and $old.context.frame -eq '' -and $old.recipe -eq ''
    }
    Test-Check 'a check keeps the equipped Warframe''s config, aura, arcanes and shards and the reader''s version; too many or bad ones are refused' {
        $withFrame = $checkFull.Replace('"reader":""', '"reader":"2026.11.23","frameConfig":"A (RESILIENT)","frameAura":"Steel Charge","frameArcanes":["Arcane Aegis","Molt Augmented"],"frameShards":["Crimson (tauforged): Ability Strength","Azure: Armor"]').Replace('kata0000bbbb2222', 'kata0000dddd4444')
        $saved = Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $withFrame
        $c = @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks | Where-Object { $_.id -eq 'kata0000dddd4444' })[0]
        $saved.Status -eq 200 -and $c.context.reader -eq '2026.11.23' -and $c.context.frameConfig -eq 'A (RESILIENT)' -and $c.context.frameAura -eq 'Steel Charge' -and (@($c.context.frameArcanes) -join '|') -eq 'Arcane Aegis|Molt Augmented' -and
        (@($c.context.frameShards) -join '|') -eq 'Crimson (tauforged): Ability Strength|Azure: Armor' -and
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $withFrame.Replace('["Arcane Aegis","Molt Augmented"]', '["A","B","C"]')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $withFrame.Replace('"Azure: Armor"', '"Azure <b>"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $withFrame.Replace('"reader":"2026.11.23"', '"reader":"v{1}"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/checks/delete' -Method 'POST' -Headers $auth -Body '{"id":"kata0000dddd4444"}').Status -eq 200
    }
    Test-Check 'a check whose build is bad or for another weapon, or with a bad tag, screen, snapshot or recipe, is refused' {
        $bad = { param($from, $to) (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body ($checkFull.Replace($from, $to).Replace('kata0000bbbb2222', 'kata0000cccc3333'))).Status }
        (& $bad '"weapon":"/Lotus/Weapons/Tenno/Rifle/Rifle","mods"' '"weapon":"/Lotus/Weapons/Tenno/Other/Gun","mods"') -eq 400 -and
        (& $bad '"rank":10' '"rank":99') -eq 400 -and (& $bad '"item:braton"' '"Item Braton!"') -eq 400 -and (& $bad '"screen":"upgrade"' '"screen":"foundry"') -eq 400 -and
        (& $bad '"snapshot":"1795412257548"' '"snapshot":"..\\evil"') -eq 400 -and (& $bad 'nothing hovered' '<script>') -eq 400 -and (& $bad '"frame":"Excalibur Umbra"' '"frame":"Bad{name}"') -eq 400 -and
        @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks | Where-Object { $_.id -eq 'kata0000cccc3333' }).Count -eq 0 -and
        (Invoke-TestRequest -Path '/api/checks/delete' -Method 'POST' -Headers $auth -Body '{"id":"kata0000bbbb2222"}').Status -eq 200
    }
    Test-Check 'a Kata check may carry the Punch Through row' {
        $pt = '{"id":"kata0000eeee5555","weapon":"/Lotus/Weapons/Tenno/Rifle/Rifle","label":"Braton punch through","gameBuild":"x","rows":[{"key":"punchThrough","expected":2.2,"typed":2.2}]}'
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body $pt).Status -eq 200 -and
        @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks | Where-Object { $_.id -eq 'kata0000eeee5555' })[0].rows[0].key -eq 'punchThrough' -and
        (Invoke-TestRequest -Path '/api/checks/delete' -Method 'POST' -Headers $auth -Body '{"id":"kata0000eeee5555"}').Status -eq 200
    }
    Test-Check 'Kata checks with unknown or repeated stats, or text numbers, refused' {
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body ($checkBody -replace '"key":"critChance"', '"key":"evil"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body ($checkBody -replace '"key":"critChance"', '"key":"damage"')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/checks/save' -Method 'POST' -Headers $auth -Body ($checkBody -replace '"typed":65.6', '"typed":"lots"')).Status -eq 400
    }
    Test-Check 'delete a Kata check' {
        (Invoke-TestRequest -Path '/api/checks/delete' -Method 'POST' -Headers $auth -Body '{"id":"kata0000aaaa1111"}').Status -eq 200 -and
        @(((Invoke-TestRequest -Path '/api/checks' -Headers $auth).Body | ConvertFrom-Json).checks).Count -eq 0 -and
        (Invoke-TestRequest -Path '/api/checks').Status -eq 401
    }
    # Thoth's ledger (learning set for grades).
    $sampleBuild = & $buildJson 'sample0000000001' 'Braton config A' ''
    $sampleOne = '{"id":"sample0000000001","source":"equipped","weaponClass":"Rifle","grade":"A+","metrics":{"burstDps":615.2,"modGain":2.65,"bench_grineer_sp100":120.5,"benchMean":300},"build":' + $sampleBuild + ',"sneaky":1}'
    $sampleSaved = Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body ('{"samples":[' + $sampleOne + ']}')
    $samplesFile = Join-Path $env:PANTHEON_CONFIG 'samples.json'
    Test-Check 'a ledger sample is saved with its grade and numbers, unknown fields dropped' {
        $s = @(((Invoke-TestRequest -Path '/api/samples' -Headers $auth).Body | ConvertFrom-Json).samples)[0]
        $sampleSaved.Status -eq 200 -and $s.grade -eq 'A+' -and $s.metrics.modGain -eq 2.65 -and $s.build.weapon -match 'Rifle' -and $s.gradedAt -gt 0 -and -not ((Get-Content $samplesFile -Raw) -match 'sneaky')
    }
    Test-Check 'ledger refuses unknown metrics, grades and sources' {
        (Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body ('{"samples":[' + ($sampleOne -replace '"modGain"', '"evil"') + ']}')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body ('{"samples":[' + ($sampleOne -replace '"A\+"', '"Z"') + ']}')).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body ('{"samples":[' + ($sampleOne -replace '"equipped"', '"web"') + ']}')).Status -eq 400
    }
    Test-Check 'grading a sample, and re-measuring keeps its grade' {
        $g = Invoke-TestRequest -Path '/api/samples/grade' -Method 'POST' -Headers $auth -Body '{"id":"sample0000000001","grade":"S-"}'
        [void](Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body ('{"samples":[' + ($sampleOne -replace '"grade":"A\+",', '"grade":"",') + ']}'))
        $s = @(((Invoke-TestRequest -Path '/api/samples' -Headers $auth).Body | ConvertFrom-Json).samples)[0]
        $g.Status -eq 200 -and $s.grade -eq 'S-' -and (Invoke-TestRequest -Path '/api/samples/grade' -Method 'POST' -Headers $auth -Body '{"id":"nosuchsample0000","grade":"A"}').Status -eq 404
    }
    Test-Check 'more than 100 samples in one request refused; delete works' {
        $many = '{"samples":[' + ((1..101 | ForEach-Object { $sampleOne }) -join ',') + ']}'
        (Invoke-TestRequest -Path '/api/samples/save' -Method 'POST' -Headers $auth -Body $many).Status -eq 400 -and
        (Invoke-TestRequest -Path '/api/samples/delete' -Method 'POST' -Headers $auth -Body '{"id":"sample0000000001"}').Status -eq 200 -and
        @(((Invoke-TestRequest -Path '/api/samples' -Headers $auth).Body | ConvertFrom-Json).samples).Count -eq 0 -and (Invoke-TestRequest -Path '/api/samples').Status -eq 401
    }
    # (s53, audit N9) Saved files written by an earlier Pantheon must still open. tests\fixtures\saved holds one
    # folder for each kept set: the files a run of this suite left in its config folder (made-up data), with a
    # manifest of how many entries each holds. To keep a new set (after a file's shape changes on purpose), run this
    # suite once with PANTHEON_TEST_KEEP_SAVED set to a new folder under tests\fixtures\saved.
    foreach ($m in 'Pantheon.Builds.psm1', 'Pantheon.Views.psm1', 'Pantheon.Goals.psm1') { Import-Module (Join-Path $repoRoot ('helper\' + $m)) -Force }
    $savedCount = {
        param($Root)
        $s = [pscustomobject]@{ ConfigRoot = $Root }
        $b = Get-PantheonBenches -Settings $s
        [ordered]@{ builds = @(Get-PantheonBuilds -Settings $s).Count; frameBuilds = @(Get-PantheonFrameBuilds -Settings $s).Count; gearBuilds = @(Get-PantheonGearBuilds -Settings $s).Count
            loadouts = @(Get-PantheonLoadouts -Settings $s).Count; checks = @(Get-PantheonChecks -Settings $s).Count; views = @(Get-PantheonViews -Settings $s).Count; goals = @(Get-PantheonGoals -Settings $s).Count
            benches = [int]($null -ne $b.operator) + [int]($null -ne $b.railjack) }
    }
    $savedFiles = 'builds.json', 'frame-builds.json', 'gear-builds.json', 'loadouts.json', 'checks.json', 'views.json', 'goals.json', 'benches.json'
    if ($env:PANTHEON_TEST_KEEP_SAVED) {
        # One entry of each kind is saved first (the checks above delete most of what they make), with this suite's own made-up bodies.
        foreach ($pair in @(
                @('/api/builds/save', (& $buildJson 'keptbuild0000001' 'Kept weapon build' '')), @('/api/framebuilds/save', (& $frameBuild 'keptframe0000001' 'Kept Warframe build' '')),
                @('/api/gearbuilds/save', (& $gearBuild 'keptgear00000001' 'Kept companion build' '')), @('/api/loadouts/save', (& $ownLoadout 'keptloadout00001' 'Kept loadout' '')),
                @('/api/views/save', (& $viewJson 'keptview0001' 'Kept view' '')), @('/api/goals/save', (& $goalJson 'keptgoal00000001' '/Lotus/Weapons/Tenno/Rifle/Rifle' ',"count":2,"note":"kept"')),
                @('/api/checks/save', $checkBody))) {
            [void](Invoke-TestRequest -Path $pair[0] -Method 'POST' -Headers $auth -Body $pair[1])
        }
        [void](New-Item -ItemType Directory -Path $env:PANTHEON_TEST_KEEP_SAVED -Force)
        foreach ($f in $savedFiles) { $from = Join-Path $env:PANTHEON_CONFIG $f; if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $env:PANTHEON_TEST_KEEP_SAVED $f) -Force } }
        [System.IO.File]::WriteAllText((Join-Path $env:PANTHEON_TEST_KEEP_SAVED 'manifest.json'), ((& $savedCount $env:PANTHEON_TEST_KEEP_SAVED) | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
    }
    Test-Check 'saved files written by an earlier Pantheon still open: every kept set under tests\fixtures\saved reads back with all its entries' {
        $sets = @(Get-ChildItem -LiteralPath (Join-Path $repoRoot 'tests\fixtures\saved') -Directory -ErrorAction SilentlyContinue)
        $bad = @()
        foreach ($set in $sets) {
            $copy = Join-Path $scratch ('saved-' + $set.Name)
            Copy-Item -LiteralPath $set.FullName -Destination $copy -Recurse -Force
            $want = [System.IO.File]::ReadAllText((Join-Path $copy 'manifest.json')) | ConvertFrom-Json
            $got = & $savedCount $copy
            $kinds = 0
            foreach ($p in $want.PSObject.Properties) { if ([int]$p.Value -gt 0) { $kinds++ }; if ([int]$got[$p.Name] -ne [int]$p.Value) { $bad += ($set.Name + ': ' + $p.Name + ' ' + $got[$p.Name] + ' of ' + $p.Value) } }
            if ($kinds -lt 5) { $bad += ($set.Name + ': the set holds too few kinds of file to prove anything') }
        }
        if ($bad.Count) { throw ($bad -join '; ') }
        $sets.Count -ge 1
    }
    Test-Check 'build endpoints need the token' { (Invoke-TestRequest -Path '/api/builds').Status -eq 401 -and (Invoke-TestRequest -Path '/api/builds/save' -Method 'POST' -Body '{}').Status -eq 401 }

    # (s57) Pantheon's own updates: the routes answer with the token only, the check is off in a test run, and the
    # module's version reading and its developer-folder rule hold.
    Test-Check 'Pantheon updates: /api/appupdate needs the token' { (Invoke-TestRequest -Path '/api/appupdate').Status -eq 401 }
    $upd = Invoke-TestRequest -Path '/api/appupdate' -Headers $auth
    Test-Check 'Pantheon updates: /api/appupdate answers this version and the switches (look on, install off)' {
        $j = $upd.Body | ConvertFrom-Json
        $upd.Status -eq 200 -and $j.current -eq (Get-Content (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version -and $j.check -eq 'on' -and $j.auto -eq 'off' -and $j.developer -eq $true }
    Test-Check 'Pantheon updates: looking is refused while PANTHEON_APPUPDATE is off (no request to GitHub in a test run)' { (Invoke-TestRequest -Path '/api/appupdate/check' -Method 'POST' -Headers $auth).Status -eq 409 }
    Test-Check 'Pantheon updates: versions read and compare ("v0.0.7" > "0.0.6"; "next" is not one)' {
        Import-Module (Join-Path $repoRoot 'helper\Pantheon.AppUpdate.psm1') -Force
        (ConvertTo-PantheonVersion 'v0.0.7') -gt (ConvertTo-PantheonVersion '0.0.6') -and $null -eq (ConvertTo-PantheonVersion 'next') -and (Test-PantheonDeveloperCopy -RepoRoot $repoRoot) }

    # (2026-12-15) See the top of this file: every text a reader was given in this run was read both ways.
    Test-Check 'EE.log read fast: every text the checks and the helper gave the readers in this run was also read the old way, every rule on every line, and each time the matches were the same' {
        [System.Threading.Monitor]::Enter($eeBothWays)
        try { $made = [int]$eeBothWays['compared']; $diff = @($eeBothWays['different'].ToArray()) } finally { [System.Threading.Monitor]::Exit($eeBothWays) }
        # how many comparisons the run made is kept in the run's folder
        [System.IO.File]::WriteAllText((Join-Path $scratch 'ee-both-ways.txt'), ("$made comparisons, $($diff.Count) different" + [Environment]::NewLine + ($diff -join [Environment]::NewLine)))
        if ($diff.Count -or $made -lt 300) { throw ("$made comparisons (300 at least), $($diff.Count) different: " + (@($diff | Select-Object -First 3) -join '; ')) }
        $true }

    # (2026-12-15) The same for the mission ledger: wherever in this run a kept answer was met with the table in place,
    # the account was worked out all the same and the two were compared (Set-PantheonLedgerKept in Pantheon.EeLog).
    Test-Check 'Ledger kept: all through this run every kept answer that was met was compared with what the whole way then found, and none differed' {
        [System.Threading.Monitor]::Enter($eeBothWays)
        try { $ledMade = [int]$eeBothWays['ledgerCompared']; $ledDiff = @($eeBothWays['different'] | Where-Object { [string]$_ -like 'the mission ledger:*' }) } finally { [System.Threading.Monitor]::Exit($eeBothWays) }
        [System.IO.File]::AppendAllText((Join-Path $scratch 'ee-both-ways.txt'), ([Environment]::NewLine + "$ledMade kept answers of the mission ledger compared, $($ledDiff.Count) different"))
        if ($ledDiff.Count -or $ledMade -lt 4) { throw "$ledMade kept answers compared (4 at least), $($ledDiff.Count) different" }
        $true }

    $stop = Invoke-TestRequest -Path '/api/stop' -Method 'POST' -Headers @{ 'X-Pantheon-Token' = $token }
    Test-Check 'stop with token answers 200' { $stop.Status -eq 200 }
    $finished = $handle.AsyncWaitHandle.WaitOne(5000)
    Test-Check 'helper stops after /api/stop' { $finished }
} catch {
    Write-TestProgress -State 'stopped' -Last ('stopped by an error: ' + $_.Exception.Message)
    throw
} finally {
    if (-not $handle.IsCompleted) { $runner.Stop() }
    $runner.Dispose()
    foreach ($name in 'PANTHEON_HOME', 'PANTHEON_CONFIG', 'PANTHEON_WORLDSTATE', 'PANTHEON_NTFY', 'PANTHEON_PORT', 'PANTHEON_NO_BROWSER', 'PANTHEON_DRYRUN', 'PANTHEON_NO_AUTODATA', 'PANTHEON_PICTURE_BASE', 'PANTHEON_WIKIICON_BASE', 'PANTHEON_EXPORT_INDEX', 'PANTHEON_EXPORT_BASE', 'PANTHEON_EXPORT_WANT', 'PANTHEON_DROPS_BASE', 'PANTHEON_ALECA_FILE', 'PANTHEON_PROFILE_SOURCE', 'PANTHEON_PROFILE_GAP_MS', 'PANTHEON_CONNECT_COOKIES', 'PANTHEON_EELOG', 'PANTHEON_EELOG_EVERY_MS', 'PANTHEON_WARFRAME_LOGS', 'PANTHEON_UPDATER', 'PANTHEON_NO_SCREEN', 'PANTHEON_APPUPDATE', 'PANTHEON_DE_DROPS', 'PANTHEON_NEWS_SOURCE', 'PANTHEON_NEWS_GAP_MS', 'PANTHEON_NEWS_AUTO', 'PANTHEON_NO_TRAY', 'PANTHEON_WATCH', 'PANTHEON_SHORTCUT_DESKTOP', 'PANTHEON_SHORTCUT_STARTMENU', 'PANTHEON_SHORTCUT_TASKBAR', 'PANTHEON_WIKI') {
        Remove-Item -Path ("Env:" + $name) -ErrorAction SilentlyContinue
    }
}

if ($script:failures -eq 0) {
    # Record what passed, so Build-Release.ps1 can refuse to package anything else.
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.Release.psm1') -Force
    $pass = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); checks = $script:checkNumber; treeHash = (Get-PantheonTreeHash -RepoRoot $repoRoot); version = (Get-Content (Join-Path $repoRoot 'version.json') -Raw | ConvertFrom-Json).version }
    [System.IO.File]::WriteAllText((Join-Path $repoRoot 'tests\last-pass.json'), ($pass | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
    Write-TestProgress -State 'passed' -Last 'all checks passed'
    Write-Output "All $($script:checkNumber) checks passed."
    exit 0
}
Write-TestProgress -State 'failed' -Last 'finished with failures'
Write-Output "$($script:failures) of $($script:checkNumber) checks FAILED."
exit 1
