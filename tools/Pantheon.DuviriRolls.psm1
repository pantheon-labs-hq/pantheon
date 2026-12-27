Set-StrictMode -Version Latest
Add-Type -AssemblyName System.Numerics
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
# Pantheon Duviri Cave roll recorder (2026-12-16, asked: "the dev build needs a duviri roll recorder, I don't want you
# to have to do it by hand. We need all of the associated and contextual data on this compiled so we can crack the
# formula on equipment rolls."). Developer only: it is under tools\ (never packed for players) and the helper loads it
# only in a dev build, beside the EE.log watcher (helper\Pantheon.LogWatch.psm1).
#
# When the star chart is opened, MapRedux.lua writes the Duviri offers:
#   Duviri: rolled mood Sorrow mood
#   RollDuviriOffers - Generating new Duviri offers            (or "Using cached duviri offers")
#   <path> generated as an owned|unowned Cave selection for category: 3   (13 of them, only when generated anew)
#   Found 0 overrides.
#   RollDuviriOffers - Duviri Seed: 6467123137618096269
#   Generated weapons:
#   1> 1> <path>                                              (the 8 weapons: order, category, path)
# Each roll is kept as one JSON line in <dev-logwatch>\duviri\rolls.jsonl with what may bear on the draw: the time,
# the 2-hour Spiral and the seed the known formula gives for it (seed = Spiral * 0x80A4CC6BE8FB3920 +
# 0x9970E909829DE38D mod 2^64, Spiral = floor((unix ms - 52000) / 7,200,000)), the mood, the 13 picks in the order
# written (category, owned or not), the 8 weapons' order, the overrides, the roll's own lines and the lines before
# it, and (for a roll seen live) the account as AlecaFrame last copied it: DuviriInfo (its own Seed, NumCompletions),
# EndlessXP (The Circuit), and every Warframe, primary, secondary and melee owned or ever ranked (XPInfo) with its
# XP, in owned\<hash>.json (one file per different set). A roll read again (the helper restarted, an old log read
# with tools\Get-PantheonDuviriRolls.ps1 -Import) is not kept twice. Local only: the account and the lines hold ids
# and names.

$script:DuviriSlots = @{ '0' = 'secondary'; '1' = 'primary'; '3' = 'Warframe'; '5' = 'melee' }
$script:DuviriMoods = @('Sorrow', 'Fear', 'Joy', 'Anger', 'Envy')
$script:DuviriBeforeLines = 25

function New-PantheonDuviriRecorder {
    # The recorder's state, with the rolls already kept (their keys), so none is kept twice.
    param([string]$Root, [string]$AccountsRoot = '')
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    $rec = @{
        root = $Root; accountsRoot = $AccountsRoot; known = @{}; names = @{}
        startMs = [long]0; block = $null; before = New-Object System.Collections.Generic.Queue[string]
        found = New-Object System.Collections.ArrayList   # rolls made since the last Get-PantheonDuviriRollsFound
        space = $null; jobs = New-Object System.Collections.ArrayList; lastError = ''
        queue = New-Object System.Collections.Queue   # (2026-12-16, review) rolls waiting for the save before them
        # (2026-12-16) The account's own Duviri seed, kept each time the account copy changes (account-seeds.jsonl):
        # when it was copied, the Spiral then, the seed and runs done; a line per different Spiral, seed or runs.
        seedKeys = @{}; seedLast = $null; seedCheckedAt = [long]0; seedFileTicks = [long]0
    }
    $sf = Join-Path $Root 'account-seeds.jsonl'
    if (Test-Path -LiteralPath $sf) {
        foreach ($ln in [IO.File]::ReadAllLines($sf)) {
            if (-not $ln.Trim()) { continue }
            try { $j = $ln | ConvertFrom-Json; $rec.seedKeys[[string]$j.key] = $true; $rec.seedLast = $j } catch { }
        }
    }
    $fp = Join-Path $Root 'rolls.jsonl'
    if (Test-Path -LiteralPath $fp) {
        foreach ($ln in [IO.File]::ReadAllLines($fp)) {
            if (-not $ln.Trim()) { continue }
            try { $j = $ln | ConvertFrom-Json; $rec.known[[string]$j.key] = $true } catch { }
        }
    }
    return $rec
}

function Set-PantheonDuviriNames {
    # Item names by game path (the helper's game data), for the picks' names; a path with none keeps its name empty.
    param($Rec, [hashtable]$Names)
    $Rec.names = $Names
}

function Get-PantheonDuviriSpiral {
    # The 2-hour Spiral a time (unix ms) falls in, its start, its mood and the seed the formula gives for it.
    param([long]$AtMs)
    $sp = [long][math]::Floor(($AtMs - 52000) / 7200000.0)
    $big = [System.Numerics.BigInteger]
    $m = $big::Pow([System.Numerics.BigInteger]2, 64)
    $mul = $big::Parse('9269758696877668640')   # 0x80A4CC6BE8FB3920
    $add = $big::Parse('11056593312249930637')  # 0x9970E909829DE38D
    $seed = $big::Remainder($big::Add($big::Multiply([System.Numerics.BigInteger]$sp, $mul), $add), $m)
    return @{ spiral = $sp; startMs = [long]($sp * 7200000 + 52000); mood = $script:DuviriMoods[[int]($sp % 5)]; seed = $seed.ToString() }
}

function ConvertFrom-PantheonDuviriLogTime {
    # A "Current time" line's UTC as unix ms, less the line's own seconds: the log's start. 0 when it is not one.
    param([string]$Line)
    $m = [regex]::Match($Line, '^(?<s>\d+\.\d+) .*Current time: .*?\[UTC: (?<u>[^\]]+)\]')
    if (-not $m.Success) { return [long]0 }
    try {
        $dt = [datetime]::ParseExact(($m.Groups['u'].Value -replace '\s+', ' ').Trim(), 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture)
        return [long]([DateTimeOffset]::new($dt, [TimeSpan]::Zero).ToUnixTimeMilliseconds() - [math]::Round([double]$m.Groups['s'].Value * 1000))
    } catch { return [long]0 }
}

function Add-PantheonDuviriRollLines {
    # Reads log lines in order. A roll is complete at the first line after its weapons list; it is then kept (when new)
    # and returned. -StartMs: the log's start when its "Current time" line is not among the lines (a helper restarted
    # mid-log is given the live reader's). -Source: where the lines are from ("live", or an old log's file name).
    # -NoAccount: no account copy with the roll (an old log: the account then is not known).
    param($Rec, [string[]]$Lines, [long]$StartMs = 0, [string]$Source = 'live', [switch]$NoAccount)
    if ($StartMs -and -not $Rec.startMs) { $Rec.startMs = $StartMs }
    $made = New-Object System.Collections.ArrayList
    foreach ($line in $Lines) {
        if (-not $line) { continue }
        if ($line.Contains('Current time:')) { $t0 = ConvertFrom-PantheonDuviriLogTime -Line $line; if ($t0) { $Rec.startMs = $t0 } }
        $b = $Rec.block
        # (2026-12-16) The offers are written by the star chart (MapRedux.lua) and, in Duviri itself, by its game rules as
        # the Cave is set up (LotusDuviriGameRules.lua: the same lines without the mood line before them).
        $dvScript = $(if ($line.Contains('MapRedux.lua')) { 'MapRedux.lua' } elseif ($line.Contains('LotusDuviriGameRules.lua')) { 'LotusDuviriGameRules.lua' } else { '' })
        if (-not $dvScript) {
            if ($b -and $b.inWeapons) { $r = Complete-PantheonDuviriRoll -Rec $Rec -Source $Source -NoAccount:$NoAccount; if ($r) { [void]$made.Add($r) } }
            elseif ($b) { [void]$b.lines.Add($line) }
            $Rec.before.Enqueue($line); while ($Rec.before.Count -gt $script:DuviriBeforeLines) { [void]$Rec.before.Dequeue() }
            continue
        }
        $sec = 0.0; $sm = [regex]::Match($line, '^(?<s>\d+\.\d+) '); if ($sm.Success) { $sec = [double]$sm.Groups['s'].Value }
        $m = [regex]::Match($line, 'Duviri: rolled mood (?<m>\w+)')
        # A block starts at the mood line, or at "RollDuviriOffers - Generating/Using" with none open for it (the game rules').
        $dvStart = $m.Success -or ($line.Contains('RollDuviriOffers - ') -and ($line.Contains('Generating new') -or $line.Contains('Using cached')) -and (-not $b -or $b.inWeapons -or $null -ne $b.fresh -or $b.script -ne $dvScript))
        if ($dvStart) {
            if ($b -and $b.inWeapons) { $r = Complete-PantheonDuviriRoll -Rec $Rec -Source $Source -NoAccount:$NoAccount; if ($r) { [void]$made.Add($r) } }
            $Rec.block = @{ mood = $(if ($m.Success) { $m.Groups['m'].Value } else { $null }); script = $dvScript; sec = $sec; fresh = $null; picks = New-Object System.Collections.ArrayList
                weapons = New-Object System.Collections.ArrayList; overrides = $null; seed = $null; inWeapons = $false
                lines = New-Object System.Collections.ArrayList; before = @($Rec.before.ToArray()) }
            [void]$Rec.block.lines.Add($line)
            if (-not $m.Success) { $Rec.block.fresh = $line.Contains('Generating new') }
            continue
        }
        if (-not $b) { continue }
        if ($b.inWeapons) {
            $wm = [regex]::Match($line, '(?:MapRedux|LotusDuviriGameRules)\.lua: (?<n>\d+)> (?<c>\d+)> (?<p>\S+)\s*$')
            if ($wm.Success) { [void]$b.weapons.Add([ordered]@{ order = [int]$wm.Groups['n'].Value; category = [int]$wm.Groups['c'].Value; path = $wm.Groups['p'].Value }); [void]$b.lines.Add($line); continue }
            $r = Complete-PantheonDuviriRoll -Rec $Rec -Source $Source -NoAccount:$NoAccount; if ($r) { [void]$made.Add($r) }
            $Rec.before.Enqueue($line); while ($Rec.before.Count -gt $script:DuviriBeforeLines) { [void]$Rec.before.Dequeue() }
            continue
        }
        [void]$b.lines.Add($line)
        if ($line.Contains('Generating new Duviri offers')) { $b.fresh = $true; continue }
        if ($line.Contains('Using cached duviri offers')) { $b.fresh = $false; continue }
        $pm = [regex]::Match($line, '(?:MapRedux|LotusDuviriGameRules)\.lua: (?<p>\S+) generated as an (?<o>owned|unowned) Cave selection for category: (?<c>\d+)')
        if ($pm.Success) {
            $c = $pm.Groups['c'].Value
            [void]$b.picks.Add([ordered]@{ order = $b.picks.Count + 1; category = [int]$c; slot = $(if ($script:DuviriSlots.ContainsKey($c)) { $script:DuviriSlots[$c] } else { "category $c" })
                owned = ($pm.Groups['o'].Value -eq 'owned'); path = $pm.Groups['p'].Value; name = $(if ($Rec.names.ContainsKey($pm.Groups['p'].Value)) { [string]$Rec.names[$pm.Groups['p'].Value] } else { '' }) })
            continue
        }
        $om = [regex]::Match($line, 'Found (?<n>\d+) overrides'); if ($om.Success) { $b.overrides = [int]$om.Groups['n'].Value; continue }
        $dm = [regex]::Match($line, 'Duviri Seed: (?<s>\d+)'); if ($dm.Success) { $b.seed = $dm.Groups['s'].Value; continue }
        if ($line.Contains('Generated weapons:')) { $b.inWeapons = $true; continue }
    }
    return @($made)
}

function Complete-PantheonDuviriRoll {
    # The roll being read is done: kept when it is a new one (generated anew, or a seed not kept yet), and returned.
    param($Rec, [string]$Source, [switch]$NoAccount)
    $b = $Rec.block; $Rec.block = $null
    if (-not $b -or -not $b.seed) { return $null }
    $pickKey = @($b.picks | ForEach-Object { $_.path }) -join ','
    $wepKey = @($b.weapons | ForEach-Object { $_.path }) -join ','
    $key = "$($b.seed)|$pickKey|$wepKey"
    if ($Rec.known.ContainsKey($key)) { return $null }
    # A cached roll is kept only when its seed was never kept (its generated lines were missed).
    if ($b.fresh -eq $false -and @($Rec.known.Keys | Where-Object { $_.StartsWith("$($b.seed)|") }).Count) { $Rec.known[$key] = $true; return $null }
    $Rec.known[$key] = $true
    $at = $(if ($Rec.startMs) { [long]($Rec.startMs + [math]::Round($b.sec * 1000)) } else { [long]0 })
    $sp = $(if ($at) { Get-PantheonDuviriSpiral -AtMs $at } else { $null })
    # The clock's Spiral can be off near its turn (a roll at 04:00:19 UTC was already the next Spiral's, 33 s before
    # the formula's turn at xx:00:52): the Spiral is the one whose formula seed is the roll's, when one near is.
    $spiralBy = 'clock'; $clockSpiral = $(if ($sp) { $sp.spiral } else { $null })
    if ($sp -and $sp.seed -ne $b.seed) {
        foreach ($d in @(1, -1, 2, -2)) {
            $near = Get-PantheonDuviriSpiral -AtMs ([long]($sp.startMs + 1000 + $d * 7200000))
            if ($near.seed -eq $b.seed) { $sp = $near; $spiralBy = 'seed'; break }
        }
    }
    $roll = [ordered]@{
        key = $key; recordedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); source = $Source
        at = $at; atUtc = $(if ($at) { [DateTimeOffset]::FromUnixTimeMilliseconds($at).ToString('yyyy-MM-ddTHH:mm:ss.fffZ') } else { '' }); logSeconds = $b.sec
        spiral = $(if ($sp) { $sp.spiral } else { $null }); spiralStartUtc = $(if ($sp) { [DateTimeOffset]::FromUnixTimeMilliseconds($sp.startMs).ToString('yyyy-MM-ddTHH:mm:ssZ') } else { '' })
        seed = $b.seed; seedByFormula = $(if ($sp) { $sp.seed } else { '' }); seedMatchesFormula = $(if ($sp) { $sp.seed -eq $b.seed } else { $null })
        spiralBy = $spiralBy; clockSpiral = $clockSpiral
        mood = $b.mood; moodBySpiral = $(if ($sp) { $sp.mood } else { '' }); script = $b.script
        generatedAnew = $b.fresh; overrides = $b.overrides
        picks = @($b.picks); weapons = @($b.weapons)
        lines = @($b.lines); linesBefore = @($b.before)
        account = $null
    }
    [void]$Rec.found.Add($roll)
    if ($NoAccount -or -not $Rec.accountsRoot) { Write-PantheonDuviriRoll -Rec $Rec -Roll $roll; return $roll }
    Start-PantheonDuviriRollSave -Rec $Rec -Roll $roll
    return $roll
}

function Write-PantheonDuviriRoll {
    # One roll, one line of rolls.jsonl.
    param($Rec, $Roll)
    $fp = Join-Path $Rec.root 'rolls.jsonl'
    [IO.File]::AppendAllText($fp, (($Roll | ConvertTo-Json -Compress -Depth 8) + "`n"), (New-Object Text.UTF8Encoding $false))
}

# Reads the account copy AlecaFrame last gave (the newest account folder's inventory.json, 2 to 3 MB) and writes the
# roll with it. Run on a thread of its own, from its text, so it uses nothing of this module.
$script:DuviriSaveScript = {
    param($a)
    try {
        $enc = New-Object Text.UTF8Encoding $false
        $roll = $a.roll
        $dirs = @(Get-ChildItem -LiteralPath $a.accountsRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[0-9a-f]{64}$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'inventory.json')) } |
            Sort-Object { (Get-Item -LiteralPath (Join-Path $_.FullName 'inventory.json')).LastWriteTimeUtc } | Select-Object -Last 1)
        if ($dirs.Count) {
            $invPath = Join-Path $dirs[0].FullName 'inventory.json'
            $text = [IO.File]::ReadAllText($invPath)
            $acc = [ordered]@{ inventoryWrittenUtc = (Get-Item -LiteralPath $invPath).LastWriteTimeUtc.ToString('yyyy-MM-ddTHH:mm:ssZ'); importedAt = $null; duviriInfo = ''; duviriSeed = ''; numCompletions = $null; endlessXP = $null; ownedFile = ''; counts = [ordered]@{} }
            $metaPath = Join-Path $dirs[0].FullName 'meta.json'
            if (Test-Path -LiteralPath $metaPath) { try { $acc.importedAt = ([IO.File]::ReadAllText($metaPath) | ConvertFrom-Json).importedAt } catch { } }
            # (2026-12-16) Whether the copy was made in the roll's Spiral (after its turn): a copy from before it has the
            # Spiral before's account, whose Duviri seed may not be the roll's.
            $acc['copiedInSpiral'] = $(if ($acc.importedAt -and $null -ne $roll.spiral) { [long]$acc.importedAt -ge ([long]$roll.spiral * 7200000 + 52000) } else { $null })
            # The account's own Duviri seed is a 64-bit number: read from the text, as a number it would lose digits.
            $dm = [regex]::Match($text, '"DuviriInfo"\s*:\s*(?<j>\{[^{}]*\})')
            if ($dm.Success) {
                $acc.duviriInfo = $dm.Groups['j'].Value
                $sm = [regex]::Match($dm.Groups['j'].Value, '"Seed"\s*:\s*(?:\{\s*"\$numberLong"\s*:\s*")?(?<s>-?\d+)'); if ($sm.Success) { $acc.duviriSeed = $sm.Groups['s'].Value }
                $nm = [regex]::Match($dm.Groups['j'].Value, '"NumCompletions"\s*:\s*(?<n>\d+)'); if ($nm.Success) { $acc.numCompletions = [int]$nm.Groups['n'].Value }
            }
            $inv = $text | ConvertFrom-Json
            if ($inv.PSObject.Properties['EndlessXP']) { $acc.endlessXP = $inv.EndlessXP }
            $owned = [ordered]@{}
            foreach ($bin in @('Suits', 'LongGuns', 'Pistols', 'Melee', 'XPInfo')) {
                if (-not $inv.PSObject.Properties[$bin]) { continue }
                $owned[$bin] = @(@($inv.$bin) | ForEach-Object { [ordered]@{ t = [string]$_.ItemType; xp = $(if ($_.PSObject.Properties['XP']) { $_.XP } else { $null }) } } | Sort-Object { $_.t })
                $acc.counts[$bin] = $owned[$bin].Count
            }
            $ownedText = $owned | ConvertTo-Json -Compress -Depth 5
            $sha = [Security.Cryptography.SHA1]::Create()
            $hash = (($sha.ComputeHash($enc.GetBytes($ownedText)) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 16)
            $ownedDir = Join-Path $a.root 'owned'
            if (-not (Test-Path -LiteralPath $ownedDir)) { [void](New-Item -ItemType Directory -Path $ownedDir -Force) }
            $ownedPath = Join-Path $ownedDir "$hash.json"
            if (-not (Test-Path -LiteralPath $ownedPath)) { [IO.File]::WriteAllText($ownedPath, $ownedText, $enc) }
            $acc.ownedFile = "owned\$hash.json"
            $roll.account = $acc
        }
    } catch { $a.error = [string]$_.Exception.Message }
    try { [IO.File]::AppendAllText((Join-Path $a.root 'rolls.jsonl'), (($a.roll | ConvertTo-Json -Compress -Depth 8) + "`n"), (New-Object Text.UTF8Encoding $false)) }
    catch { $a.error = "$($a.error) | $($_.Exception.Message)" }
    $a.done = $true
}

function Update-PantheonDuviriAccountSeed {
    # (2026-12-16, asked: "Continue with the duviri equipment rolls") The account's own Duviri seed (DuviriInfo), kept
    # each time the account copy changes (looked at every 30 s at most): does it change at each Spiral's turn, and after
    # a Circuit run? The draw most likely uses it (duviri-pick-draw.md). One line of account-seeds.jsonl per different
    # Spiral, seed or runs done. Returns a line for the feed when the seed or the runs done changed, else nothing.
    param($Rec, [long]$NowMs = 0, [switch]$Force)
    if (-not $Rec.accountsRoot -or -not (Test-Path -LiteralPath $Rec.accountsRoot)) { return }
    if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    if (-not $Force -and ($NowMs - [long]$Rec.seedCheckedAt) -lt 30000) { return }
    $Rec.seedCheckedAt = $NowMs
    $dir = @(Get-ChildItem -LiteralPath $Rec.accountsRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[0-9a-f]{64}$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'inventory.json')) } |
        Sort-Object { (Get-Item -LiteralPath (Join-Path $_.FullName 'inventory.json')).LastWriteTimeUtc } | Select-Object -Last 1)
    if (-not $dir.Count) { return }
    $invPath = Join-Path $dir[0].FullName 'inventory.json'
    $ticks = (Get-Item -LiteralPath $invPath).LastWriteTimeUtc.Ticks
    if ($ticks -eq [long]$Rec.seedFileTicks) { return }
    $Rec.seedFileTicks = $ticks
    $text = [IO.File]::ReadAllText($invPath)
    $dm = [regex]::Match($text, '"DuviriInfo"\s*:\s*(?<j>\{[^{}]*\})')
    if (-not $dm.Success) { return }
    $j = $dm.Groups['j'].Value
    $sm = [regex]::Match($j, '"Seed"\s*:\s*(?:\{\s*"\$numberLong"\s*:\s*")?(?<s>-?\d+)'); $nm = [regex]::Match($j, '"NumCompletions"\s*:\s*(?<n>\d+)')
    $seed = $(if ($sm.Success) { $sm.Groups['s'].Value } else { '' }); $runs = $(if ($nm.Success) { [int]$nm.Groups['n'].Value } else { $null })
    $copied = [long]([DateTimeOffset]::new((Get-Item -LiteralPath $invPath).LastWriteTimeUtc).ToUnixTimeMilliseconds())
    $metaPath = Join-Path $dir[0].FullName 'meta.json'
    if (Test-Path -LiteralPath $metaPath) { try { $ia = ([IO.File]::ReadAllText($metaPath) | ConvertFrom-Json).importedAt; if ($ia) { $copied = [long]$ia } } catch { } }
    $sp = Get-PantheonDuviriSpiral -AtMs $copied
    $key = "$($sp.spiral)|$seed|$runs"
    if ($Rec.seedKeys.ContainsKey($key)) { return }
    $prev = $Rec.seedLast
    $row = [ordered]@{
        key = $key; recordedAt = [DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        copiedAt = $copied; copiedUtc = [DateTimeOffset]::FromUnixTimeMilliseconds($copied).ToString('yyyy-MM-ddTHH:mm:ssZ')
        spiral = $sp.spiral; mood = $sp.mood; spiralSeed = $sp.seed; duviriSeed = $seed; numCompletions = $runs; duviriInfo = $j
        seedChanged = $(if ($prev) { [string]$prev.duviriSeed -ne $seed } else { $null }); runsChanged = $(if ($prev) { $prev.numCompletions -ne $runs } else { $null })
        previousSpiral = $(if ($prev) { $prev.spiral } else { $null })
    }
    try { [IO.File]::AppendAllText((Join-Path $Rec.root 'account-seeds.jsonl'), (($row | ConvertTo-Json -Compress) + "`n"), (New-Object Text.UTF8Encoding $false)) }
    catch { $Rec.lastError = "account seed: $($_.Exception.Message)"; return }
    $Rec.seedKeys[$key] = $true; $Rec.seedLast = [pscustomobject]$row
    if (-not $prev) { return "Duviri account seed first kept (Spiral $($sp.spiral), $($sp.mood); runs done $runs)" }
    if ($row.seedChanged -or $row.runsChanged) {
        return "Duviri account seed $(if ($row.seedChanged) { 'changed' } else { 'kept' }) (Spiral $($prev.spiral) to $($sp.spiral)$(if ($row.runsChanged) { "; runs done $($prev.numCompletions) to $runs" }))"
    }
    return "Duviri account seed unchanged into Spiral $($sp.spiral) ($($sp.mood))"
}

function Start-PantheonDuviriRollSave {
    # The roll is written with the account on a thread of its own (reading the account copy takes a second or two).
    param($Rec, $Roll)
    # One at a time on the one thread: a roll waits in the queue for the one before it (2026-12-16, review: never on
    # the helper's own thread), and is started by Complete-PantheonDuviriRollSaves once that one is done.
    if (-not $Rec.Contains('queue') -or $null -eq $Rec.queue) { $Rec['queue'] = New-Object System.Collections.Queue }
    Complete-PantheonDuviriRollSaves -Rec $Rec
    if ($Rec.jobs.Count -or $Rec.queue.Count) { $Rec.queue.Enqueue($Roll); return }
    Invoke-PantheonDuviriRollSave -Rec $Rec -Roll $Roll
}

function Invoke-PantheonDuviriRollSave {
    param($Rec, $Roll)
    $arg = @{ root = $Rec.root; accountsRoot = $Rec.accountsRoot; roll = $Roll; error = ''; done = $false }
    if (-not $Rec.space) { $rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $Rec.space = $rs }
    $ps = [powershell]::Create(); $ps.Runspace = $Rec.space
    [void]$ps.AddScript($script:DuviriSaveScript.ToString()).AddArgument($arg)
    [void]$Rec.jobs.Add(@{ Shell = $ps; Handle = $ps.BeginInvoke(); Arg = $arg })
}

function Complete-PantheonDuviriRollSaves {
    # Lets go of saves that ended (-Wait: waits up to 60 s for each); what went wrong is kept in lastError.
    # The next roll waiting is started once the thread is free (-Wait: all of them, the helper stopping).
    param($Rec, [switch]$Wait)
    $hasQueue = $Rec.Contains('queue') -and $null -ne $Rec.queue
    do {
        foreach ($job in @($Rec.jobs)) {
            if (-not $job.Handle.IsCompleted) { if ($Wait) { [void]$job.Handle.AsyncWaitHandle.WaitOne(60000) } else { continue } }
            try { if ($job.Handle.IsCompleted) { [void]$job.Shell.EndInvoke($job.Handle) } else { $job.Shell.Stop() } } catch { }
            try { $job.Shell.Dispose() } catch { }
            if ($job.Arg.error) { $Rec.lastError = [string]$job.Arg.error }
            $Rec.jobs.Remove($job)
        }
        if (-not $Rec.jobs.Count -and $hasQueue -and $Rec.queue.Count) { Invoke-PantheonDuviriRollSave -Rec $Rec -Roll $Rec.queue.Dequeue() }
    } while ($Wait -and ($Rec.jobs.Count -or ($hasQueue -and $Rec.queue.Count)))
}

function Stop-PantheonDuviriRecorder {
    # (2026-12-16, review) The recorder let go of: its saves finished and its thread closed (the watcher turned off and on
    # makes a new one).
    param($Rec)
    if (-not $Rec) { return }
    Complete-PantheonDuviriRollSaves -Rec $Rec -Wait
    Stop-PantheonDuviriDecrees -Rec $Rec
    if ($Rec.space) { try { $Rec.space.Close(); $Rec.space.Dispose() } catch { }; $Rec.space = $null }
}

function Get-PantheonDuviriRollsFound {
    # The rolls made since the last call (for the watcher's feed), and forgets them.
    param($Rec)
    $out = @($Rec.found.ToArray()); $Rec.found.Clear()
    return $out
}

function Format-PantheonDuviriRoll {
    # A roll in one line: "Spiral 249640 (Sorrow): Warframe: Garuda Prime, ...; melee: ...".
    param($Roll)
    $groups = [ordered]@{}
    foreach ($p in @($Roll.picks)) {
        $nm = $(if ($p.name) { $p.name } else { ($p.path -split '/')[-1] }) + $(if (-not $p.owned) { ' (not owned)' } else { '' })
        if (-not $groups.Contains($p.slot)) { $groups[$p.slot] = New-Object System.Collections.ArrayList }
        [void]$groups[$p.slot].Add($nm)
    }
    $parts = @($groups.Keys | ForEach-Object { "${_}: $($groups[$_] -join ', ')" })
    $head = "Spiral $($Roll.spiral) ($($Roll.mood))" + $(if ($Roll.seedMatchesFormula -eq $false) { ', seed not the formula''s' } else { '' }) + $(if ($Roll.generatedAnew -eq $false) { ', cached' } else { '' })
    return "${head}: " + $(if ($parts.Count) { $parts -join '; ' } else { "$(@($Roll.weapons).Count) weapons" })
}

# ---------------------------------------------------------------------------------------------------------------------
# Decree screens (2026-12-16, asked: "I noticed in duviri that if I quit halfway and started again ... even the decree
# choices are the same. Are they tied to the seed as well? Can the decrees be predicted?" then "Yes, record them").
# The log writes when the decree screen opens ("Created /Lotus/Interface/BoonSelection.swf") and the decrees whose data
# is loaded while it is up (the one looked at or taken, the first time in a game only), never the three offered. So
# the screen is pictured (the helper takes the pictures: Get-PantheonDuviriDecreeShotDue says when) and the cards read
# by Windows' own text reader on a thread of its own. Each screen is one JSON line in <dev-logwatch>\duviri\
# decrees.jsonl: when, the Spiral, the seed last written, the Duviri mission, the screen's place in the run, the decrees
# loaded while it was up, and each picture's text lines (place and size in rows of a 1080-high screen) with the decree
# names found in them. The pictures are kept beside it (decrees\<key>-<n>.jpg). Local only.

# The decree names (the wiki's Decree page, 2026-12-16): the cards' titles are matched to these.
$script:DecreeNames = @("Majestic Strike", "Sweeping Blow", "Venomous Touch", "Shattering Frost", "Luscinia's Suffering", "Lodun's Rage",
    "Deadly Momentum", "Tumbling Frost", "Duelist's Advantage", "Temporal Acceleration", "Assassin's Rush", "Persistent Attrition",
    "Irresistible Bombardment", "Hammer of Retribution", "Royal Wrath", "Smoldering Strike", "Rising Agony", "Bounce Back", "Twofold Torment",
    "Ranger's Reload", "Dueler's Outburst", "Morale Boost", "Tactical Repositioning", "Killer's Confidence", "Nourishing Terror",
    "Toxic Approach", "Close Contagion", "Fearsome Bonanza", "Envious Economy", "Proficient Fighter", "Fleet-footed", "Critical Roll",
    "Between the Eyes", "Evasive Tremors", "Critical Frost", "Vicious Barb", "Bombastine's Malice", "Greedy Heal", "Serpent's Path",
    "Blazing Bombardment", "Nimble Gunner", "Tamm's Fortune", "Brimon's Nerve", "Wyrmling's Aid", "Corrosive Grit", "Molten Mettle",
    "Salted Wound", "Fortified Will", "Scornful Cast", "Stable Stance", "Swooping Miasma", "Kexat's Pounce", "Baneful Harmony",
    "Bountiful Harvest", "Paragrimm's Wisdom", "Marauder's Nerve", "Fault Finder", "Grim Armory", "Rain of Vitality", "Storm Caller",
    "Sythel's Outburst", "Dominus Temper", "Mercurial Bent", "Fragile Vanity", "Churlish Chatter", "King's Collateral", "Inner Absorption",
    "Good Governance", "Cloak and Dagger", "Consuming Rage")
# Pictures after the screen is seen (ms): the cards come in over the first second; a decree taken fast closes it.

function ConvertTo-PantheonDecreeKey {
    # Letters only, upper case: how a title and a name are compared.
    param([string]$Text)
    return ($Text.ToUpperInvariant() -replace '[^A-Z]', '')
}

function Get-PantheonDecreeDistance {
    # The edit distance of two strings (for a title read with a letter or two wrong).
    param([string]$A, [string]$B)
    $n = $A.Length; $m = $B.Length
    if (-not $n) { return $m }; if (-not $m) { return $n }
    $prev = New-Object int[] ($m + 1); $cur = New-Object int[] ($m + 1)
    for ($j = 0; $j -le $m; $j++) { $prev[$j] = $j }
    for ($i = 1; $i -le $n; $i++) {
        $cur[0] = $i
        for ($j = 1; $j -le $m; $j++) {
            $cost = $(if ($A[$i - 1] -eq $B[$j - 1]) { 0 } else { 1 })
            $cur[$j] = [Math]::Min([Math]::Min($prev[$j] + 1, $cur[$j - 1] + 1), $prev[$j - 1] + $cost)
        }
        $tmp = $prev; $prev = $cur; $cur = $tmp
    }
    return $prev[$m]
}

function Find-PantheonDecreeNames {
    # The decree names in a picture's text lines, left to right: a line (or two lines next to each other, a title
    # broken in two) whose letters are a name's with at most one wrong in six.
    param($Lines)
    $keys = @{}; foreach ($n in $script:DecreeNames) { $keys[(ConvertTo-PantheonDecreeKey -Text $n)] = $n }
    $found = New-Object System.Collections.ArrayList
    $ls = @($Lines | Where-Object { $_ })
    $cands = New-Object System.Collections.ArrayList
    foreach ($l in $ls) { [void]$cands.Add(@{ text = [string]$l.text; x = [double]$l.x; y = [double]$l.y }) }
    for ($i = 0; $i -lt $ls.Count; $i++) {
        for ($j = 0; $j -lt $ls.Count; $j++) {
            if ($i -eq $j) { continue }
            $a = $ls[$i]; $b = $ls[$j]
            if ([Math]::Abs([double]$a.x - [double]$b.x) -lt 60 -and [double]$b.y -gt [double]$a.y -and [double]$b.y - [double]$a.y -lt 2.2 * [Math]::Max(10, [double]$a.h)) {
                [void]$cands.Add(@{ text = "$($a.text) $($b.text)"; x = [double]$a.x; y = [double]$a.y })
            }
        }
    }
    foreach ($c in $cands) {
        $k = ConvertTo-PantheonDecreeKey -Text $c.text
        if ($k.Length -lt 5) { continue }
        $best = $null; $bestD = 99
        foreach ($nk in $keys.Keys) {
            if ([Math]::Abs($nk.Length - $k.Length) -gt 3) { continue }
            $d = Get-PantheonDecreeDistance -A $k -B $nk
            if ($d -lt $bestD) { $bestD = $d; $best = $nk }
        }
        if ($best -and $bestD -le [Math]::Floor($best.Length / 6)) {
            $name = $keys[$best]
            if (-not @($found | Where-Object { $_.name -eq $name }).Count) { [void]$found.Add(@{ name = $name; x = $c.x; y = $c.y; read = $c.text }) }
        }
    }
    return @($found | Sort-Object { $_.x })
}

function Initialize-PantheonDuviriDecrees {
    param($Rec)
    if ($Rec.Contains('decreeShots')) { return }
    $Rec['decree'] = $null; $Rec['decreeShots'] = New-Object System.Collections.ArrayList; $Rec['decreeJobs'] = New-Object System.Collections.ArrayList
    $Rec['decreeDone'] = New-Object System.Collections.ArrayList; $Rec['decreeSpace'] = $null
    $Rec['decreeRun'] = @{ mission = ''; screen = 0; seed = '' }; $Rec['decreeFocus'] = $true
    # (2026-12-16) The screens already kept: the helper reads the whole log again when it starts, and a screen is
    # written once.
    $Rec['decreeKeys'] = @{}
    [void](Limit-PantheonDuviriDecrees -Root $Rec.root)
    $file = Join-Path $Rec.root 'decrees.jsonl'
    if (Test-Path -LiteralPath $file) {
        foreach ($ln in [IO.File]::ReadAllLines($file)) { try { $Rec.decreeKeys[[string](($ln | ConvertFrom-Json).key)] = $true } catch { } }
    }
}

function Limit-PantheonDuviriDecrees {
    # (2026-12-26, the owner: "whenever pantheon gets what it needs from image data, the images should be gotten ridof") A
    # decree screen's pictures go once its line with the decrees offered is saved: the newest 3 such screens stay as examples,
    # and the newest 10 whose decrees weren't read (three cards at least; no picture with a fault). Gives how many files went.
    param([Parameter(Mandatory = $true)][string]$Root)
    $list = Join-Path $Root 'decrees.jsonl'; $dir = Join-Path $Root 'decrees'
    if (-not [IO.File]::Exists($list) -or -not [IO.Directory]::Exists($dir)) { return 0 }
    $files = @([IO.Directory]::GetFiles($dir, '*.jpg'))
    if (-not $files.Count) { return 0 }
    $items = @(foreach ($l in [IO.File]::ReadAllLines($list)) {
        $o = $null; try { $o = ConvertFrom-Json -InputObject $l } catch { continue }
        if (-not $o -or $null -eq $o.PSObject.Properties['key']) { continue }
        $when = [long]0; [void][long]::TryParse([string]$o.key, [ref]$when)   # (the key is the screen's time; a log without one gives s<second>)
        $own = @($files | Where-Object { [IO.Path]::GetFileName($_).StartsWith([string]$o.key + '-', [StringComparison]::Ordinal) })
        if (-not $own.Count) { continue }
        $offered = @($(if ($null -ne $o.PSObject.Properties['offered']) { $o.offered }) | Where-Object { $_ })
        $bad = @($(if ($null -ne $o.PSObject.Properties['pictures']) { $o.pictures }) | Where-Object { $_ -and $null -ne $_.PSObject.Properties['error'] -and $_.error }).Count
        @{ at = $when; kind = 'decrees'; done = ($offered.Count -ge 3 -and -not $bad); files = $own; mark = '"key":"' + [string]$o.key + '"' }
    })
    return (Limit-PantheonExamples -Root $dir -Items $items -Data $list -PerKind 3 -Doubtful 10).files
}

function Add-PantheonDuviriDecreeLines {
    # Reads log lines in order for the decree screens: a screen opens at "Created .../BoonSelection.swf" and closes when
    # a decree is taken (its Boons resource loaded while the menu has the controls, then the game's action set back),
    # else at the decree notice after it, the next screen or a new mission. (2026-12-16, asked: "you should be looking
    # for data lines that indicate mission activity and context") The log says when the menu has the controls
    # ("ActivateActionSet: Menu") and when the game has the focus ("WM_ACTIVATEAPP 1"): pictures are taken only then,
    # for a screen whose line is new (within 15 s of -NowMs). Returns the feed's texts for screens written.
    param($Rec, [string[]]$Lines, [long]$NowMs)
    Initialize-PantheonDuviriDecrees -Rec $Rec
    $run = $Rec.decreeRun
    foreach ($line in $Lines) {
        if (-not $line) { continue }
        if ($line.Contains('Current time:')) { $t0 = ConvertFrom-PantheonDuviriLogTime -Line $line; if ($t0) { $Rec.startMs = $t0 } }
        $sec = 0.0; $sm = [regex]::Match($line, '^(?<s>\d+\.\d+) '); if ($sm.Success) { $sec = [double]$sm.Groups['s'].Value }
        $lineMs =$(if ($Rec.startMs -and $sm.Success) { [long]($Rec.startMs + [math]::Round($sec * 1000)) } else { [long]0 })
        $fa = [regex]::Match($line, 'WM_ACTIVATEAPP (?<f>[01])')
        if ($fa.Success) {
            $Rec.decreeFocus = ($fa.Groups['f'].Value -eq '1')
            if ($Rec.decreeFocus -and $Rec.decree -and $Rec.decree.live) { $Rec.decree.nextShot = [long]($NowMs + 1500) }
            continue
        }
        $as = [regex]::Match($line, 'ActivateActionSet: (?<a>\w+)')
        if ($as.Success) {
            $s = $Rec.decree
            if ($s) {
                if ($as.Groups['a'].Value -eq 'Menu') { $s.menu = $true; if ($s.live) { $s.nextShot = [long]($NowMs + 800) } }
                else { $s.menu = $false; if ($s.taken) { Close-PantheonDuviriDecreeScreen -Rec $Rec } }
            }
            continue
        }
        $mn = [regex]::Match($line, 'Mission name: (?<n>.+?)\s*$')
        if ($mn.Success) {
            Close-PantheonDuviriDecreeScreen -Rec $Rec
            $run.mission = $(if ($mn.Groups['n'].Value.Contains('(Duviri)')) { $mn.Groups['n'].Value } else { '' }); $run.screen = 0
            continue
        }
        $sd = [regex]::Match($line, 'RollDuviriOffers - Duviri Seed: (?<s>\d+)'); if ($sd.Success) { $run.seed = $sd.Groups['s'].Value; continue }
        $sb = [regex]::Match($line, 'Giving out (?<n>\d+) starting boons'); if ($sb.Success) { $run.screen = 0; $run['starting'] = [int]$sb.Groups['n'].Value; continue }
        if ($line.Contains('Created /Lotus/Interface/BoonSelection.swf')) {
            Close-PantheonDuviriDecreeScreen -Rec $Rec
            $run.screen = [int]$run.screen + 1
            $sp = $(if ($lineMs) { Get-PantheonDuviriSpiral -AtMs $lineMs } else { $null })
            $key = $(if ($lineMs) { "$lineMs" } else { "s$sec" })
            $Rec.decree = [ordered]@{ key = $key; at = $(if ($lineMs) { [DateTimeOffset]::FromUnixTimeMilliseconds($lineMs).UtcDateTime.ToString('o') } else { $null }); atMs = $lineMs; logSecond = $sec
                spiral = $(if ($sp) { $sp.spiral } else { $null }); mood = $(if ($sp) { $sp.mood } else { $null }); seed = $run.seed; mission = $run.mission
                screen = $run.screen; startingDecrees = $run['starting']; loaded = New-Object System.Collections.ArrayList; pictures = New-Object System.Collections.ArrayList
                closed = $false; pending = 0; sets = New-Object System.Collections.ArrayList; menu = $true; taken = $null; shots = 0; missed = 0
                live = [bool]($lineMs -and $NowMs -and [Math]::Abs($NowMs - $lineMs) -lt 15000); nextShot = [long]($NowMs + 800) }
            continue
        }
        $s = $Rec.decree
        if (-not $s) { continue }
        $ld = [regex]::Match($line, 'ResourceLoader 0x[0-9A-Fa-f]+ \((?<p>/Lotus/Upgrades/Boons/[^)\s]+)\)')
        if ($ld.Success) {
            if (-not $s.loaded.Contains($ld.Groups['p'].Value)) { [void]$s.loaded.Add($ld.Groups['p'].Value) }
            if ($s.menu) { $s.taken = $ld.Groups['p'].Value }
            continue
        }
        if ($line.Contains('Created /Lotus/Interface/BoonNotification.swf')) { Close-PantheonDuviriDecreeScreen -Rec $Rec; continue }
    }
    return @(Complete-PantheonDuviriDecreeReads -Rec $Rec)
}

function Close-PantheonDuviriDecreeScreen {
    # The open screen is closed: written once its pictures are read (Complete-PantheonDuviriDecreeReads).
    param($Rec)
    $s = $Rec.decree
    if (-not $s) { return }
    $s.closed = $true; $Rec.decree = $null
    [void]$Rec.decreeDone.Add($s)
}

function Get-PantheonDuviriDecreeShotDue {
    # A picture to take now (the helper takes it), or $null: while a new screen's menu has the controls and the game
    # the focus, the first 0.8 s after the menu opens (1.5 s after the focus comes back), then one every 2 s; each new
    # set of cards (a reroll) is kept. At most 150 a screen.
    param($Rec, [long]$NowMs)
    if (-not $Rec.Contains('decreeShots')) { return $null }
    $s = $Rec.decree
    if (-not $s -or -not $s.live -or -not $s.menu -or -not $Rec.decreeFocus -or $NowMs -lt [long]$s.nextShot -or [int]$s.shots -ge 150) { return $null }
    $s.shots = [int]$s.shots + 1; $s.nextShot = [long]($NowMs + 2000); $s.pending = [int]$s.pending + 1
    return @{ n = $s.shots; screen = $s }
}

function Skip-PantheonDuviriDecreeShot {
    # A picture that could not be taken (Warframe not in front): tried again a second later while the menu is up.
    param($Rec, $Shot, [long]$NowMs = 0)
    if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $Shot.screen.pending = [int]$Shot.screen.pending - 1; $Shot.screen.missed = [int]$Shot.screen.missed + 1
    $Shot.screen.shots = [int]$Shot.screen.shots - 1
    if (-not $Shot.screen.closed) { $Shot.screen.nextShot = [long]($NowMs + 1000) }
}

$script:DecreeReadScript = {
    param($arg)
    try {
        Add-Type -AssemblyName System.Drawing
        $bmp = $arg.bitmap
        try {
            $enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
            $ps = New-Object System.Drawing.Imaging.EncoderParameters 1
            $ps.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]88)
            $bmp.Save($arg.path, $enc, $ps)
            $arg.height = $bmp.Height
        } finally { $bmp.Dispose() }
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
        $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
        $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
        $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
        $await = { param($op, [Type]$t) $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); if (-not $task.Wait(20000)) { throw 'the text reader took too long' }; $task.Result }
        $file = & $await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($arg.path)) ([Windows.Storage.StorageFile])
        $stream = & $await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        try {
            $dec = & $await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $sbm = & $await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
            if (-not $eng) { throw 'no text reader for this language' }
            $res = & $await ($eng.RecognizeAsync($sbm)) ([Windows.Media.Ocr.OcrResult])
            $k = 1080.0 / [Math]::Max(1, [int]$arg.height)
            $out = New-Object System.Collections.ArrayList
            foreach ($l in $res.Lines) {
                $ws = @($l.Words); if (-not $ws.Count) { continue }
                $x0 = ($ws | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
                $y0 = ($ws | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
                $x1 = ($ws | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
                $y1 = ($ws | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
                [void]$out.Add([ordered]@{ text = [string]$l.Text; x = [Math]::Round($x0 * $k, 1); y = [Math]::Round($y0 * $k, 1); w = [Math]::Round(($x1 - $x0) * $k, 1); h = [Math]::Round(($y1 - $y0) * $k, 1) })
            }
            $arg.lines = @($out)
        } finally { $stream.Dispose() }
    } catch { $arg.error = $_.Exception.Message }
    $arg.done = $true
}

function Start-PantheonDuviriDecreeRead {
    # A picture taken (-Bitmap, handed over: disposed on the thread) is saved and read on the recorder's reading thread.
    param($Rec, $Shot, $Bitmap)
    $dir = Join-Path $Rec.root 'decrees'
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $arg = @{ bitmap = $Bitmap; path = (Join-Path $dir ("{0}-{1}.jpg" -f $Shot.screen.key, $Shot.n)); lines = @(); height = 0; error = ''; done = $false }
    if (-not $Rec.decreeSpace) { $rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $Rec.decreeSpace = $rs }
    $ps = [powershell]::Create(); $ps.Runspace = $Rec.decreeSpace
    [void]$ps.AddScript($script:DecreeReadScript.ToString()).AddArgument($arg)
    # One thread: each read waits for the one before it.
    $prev = @($Rec.decreeJobs | Select-Object -Last 1)
    $job = @{ Shell = $ps; Handle = $null; Arg = $arg; Shot = $Shot; Started = $false }
    if (-not $prev.Count) { $job.Handle = $ps.BeginInvoke(); $job.Started = $true }
    [void]$Rec.decreeJobs.Add($job)
}

function Complete-PantheonDuviriDecreeReads {
    # Pictures read are put with their screen; a closed screen with all its pictures read is written. Returns the feed's
    # texts. -Wait: everything finished (the helper stopping).
    param($Rec, [switch]$Wait)
    if (-not $Rec.Contains('decreeJobs')) { return @() }
    $texts = New-Object System.Collections.ArrayList
    do {
        foreach ($job in @($Rec.decreeJobs)) {
            if (-not $job.Started) { if (@($Rec.decreeJobs)[0] -eq $job) { $job.Handle = $job.Shell.BeginInvoke(); $job.Started = $true } else { continue } }
            if (-not $job.Handle.IsCompleted) { if ($Wait) { [void]$job.Handle.AsyncWaitHandle.WaitOne(30000) } else { continue } }
            try { if ($job.Handle.IsCompleted) { [void]$job.Shell.EndInvoke($job.Handle) } else { $job.Shell.Stop() } } catch { }
            try { $job.Shell.Dispose() } catch { }
            $a = $job.Arg; $s = $job.Shot.screen
            $found = @(Find-PantheonDecreeNames -Lines $a.lines | ForEach-Object { $_.name })
            # (2026-12-16, a real screen) Only a picture of the menu (its heading, 'Choose your decree'): the HUD names a
            # decree taken in its own text.
            if (-not @($a.lines | Where-Object { [string]$_.text -match 'choose.{0,6}decree' }).Count) { $found = @() }
            # A picture with no decree names, or the same cards as the set before, is not kept (its file let go).
            # (2026-12-16, a real screen) A picture missing a card (a card moving) is the same cards, not a reroll: cards
            # all among the last set are the same; a fuller read of the last set takes its place.
            $last = @($(if ($s.Contains('sets') -and $s.sets.Count) { ([string]$s.sets[$s.sets.Count - 1]) -split '\|' }) | Where-Object { $_ })
            $key = ($found -join '|')
            $sub = ($found.Count -and @($found | Where-Object { $last -notcontains $_ }).Count -eq 0)
            if ($found.Count -and $last.Count -and -not $sub -and @($last | Where-Object { $found -notcontains $_ }).Count -eq 0) { $s.sets.RemoveAt($s.sets.Count - 1) }
            if (-not $a.error -and (-not $found.Count -or $sub)) {
                try { if (Test-Path -LiteralPath $a.path) { Remove-Item -LiteralPath $a.path -Force } } catch { }
                [void]$s.pictures.Add([ordered]@{ n = $job.Shot.n; same = [bool]$found.Count; none = (-not $found.Count) })
            } else {
                if ($found.Count -and $s.Contains('sets')) { [void]$s.sets.Add($key) }
                [void]$s.pictures.Add([ordered]@{ n = $job.Shot.n; file = [IO.Path]::GetFileName($a.path); error = $(if ($a.error) { [string]$a.error } else { $null }); lines = @($a.lines); decrees = $found })
            }
            $s.pending = [int]$s.pending - 1
            $Rec.decreeJobs.Remove($job)
        }
    } while ($Wait -and $Rec.decreeJobs.Count)
    foreach ($s in @($Rec.decreeDone)) {
        if ([int]$s.pending -gt 0 -and -not $Wait) { continue }
        $Rec.decreeDone.Remove($s)
        $t = Write-PantheonDuviriDecreeScreen -Rec $Rec -Screen $s
        if ($t) { [void]$texts.Add($t) }
    }
    return @($texts)
}

function Write-PantheonDuviriDecreeScreen {
    # One screen as a JSON line in decrees.jsonl; the feed's text back (the names read, the decrees loaded).
    param($Rec, $Screen)
    if ($Rec.Contains('decreeKeys')) {
        if ($Rec.decreeKeys.ContainsKey([string]$Screen.key)) { return $null }
        $Rec.decreeKeys[[string]$Screen.key] = $true
    }
    # The sets of cards in the order seen: the first offered, then each reroll's.
    # (2026-12-16) A list of lists built by hand: one set alone was unrolled into its names, each taken for a set.
    $sets = New-Object System.Collections.ArrayList
    if ($Screen.Contains('sets')) { foreach ($one in $Screen.sets) { [void]$sets.Add([string[]](([string]$one) -split '\|')) } }
    $names = @($(if ($sets.Count) { $sets[0] }))
    $rerolls = New-Object System.Collections.ArrayList
    for ($ri = 1; $ri -lt $sets.Count; $ri++) { [void]$rerolls.Add($sets[$ri]) }
    $o = [ordered]@{ key = $Screen.key; at = $Screen.at; logSecond = $Screen.logSecond; spiral = $Screen.spiral; mood = $Screen.mood; seed = $Screen.seed
        mission = $Screen.mission; screen = $Screen.screen; startingDecrees = $Screen.startingDecrees; taken = $(if ($Screen.Contains('taken')) { $Screen.taken } else { $null }); offered = @($names); rerolls = $rerolls; loaded = @($Screen.loaded); pictures = @($Screen.pictures); missed = $(if ($Screen.Contains('missed')) { [int]$Screen.missed } else { 0 }) }
    [IO.File]::AppendAllText((Join-Path $Rec.root 'decrees.jsonl'), ($o | ConvertTo-Json -Depth 8 -Compress) + "`n")
    if (-not $Screen.pictures.Count) { return $null }
    [void](Limit-PantheonDuviriDecrees -Root $Rec.root)
    $short = @($Screen.loaded | ForEach-Object { ($_ -split '/')[-1] })
    return "Duviri decree screen $($Screen.screen)" + $(if ($Screen.mission) { " ($($Screen.mission))" } else { '' }) + ': ' +
        $(if ($sets.Count) { (@($sets | ForEach-Object { @($_) -join ', ' }) -join ' / then ') } else { 'no names read' }) + $(if ($short.Count) { " | loaded: $($short -join ', ')" } else { '' })
}

function Stop-PantheonDuviriDecrees {
    param($Rec)
    if (-not $Rec -or -not $Rec.Contains('decreeJobs')) { return }
    if ($Rec.decree) { Close-PantheonDuviriDecreeScreen -Rec $Rec }
    foreach ($sh in @($Rec.decreeShots)) { $sh.screen.pending = [int]$sh.screen.pending - 1 }; $Rec.decreeShots.Clear()
    [void](Complete-PantheonDuviriDecreeReads -Rec $Rec -Wait)
    if ($Rec.decreeSpace) { try { $Rec.decreeSpace.Close(); $Rec.decreeSpace.Dispose() } catch { }; $Rec.decreeSpace = $null }
}

Export-ModuleMember -Function New-PantheonDuviriRecorder, Stop-PantheonDuviriRecorder, Update-PantheonDuviriAccountSeed, Set-PantheonDuviriNames, Get-PantheonDuviriSpiral, ConvertFrom-PantheonDuviriLogTime, Add-PantheonDuviriRollLines, Complete-PantheonDuviriRollSaves, Get-PantheonDuviriRollsFound, Format-PantheonDuviriRoll, Add-PantheonDuviriDecreeLines, Get-PantheonDuviriDecreeShotDue, Skip-PantheonDuviriDecreeShot, Start-PantheonDuviriDecreeRead, Complete-PantheonDuviriDecreeReads, Stop-PantheonDuviriDecrees, Find-PantheonDecreeNames
