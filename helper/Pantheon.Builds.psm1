# Pantheon saved builds (Hephaestus). Windows PowerShell 5.1.
#
# Builds live in %APPDATA%\Pantheon\builds.json (or PANTHEON_CONFIG), written atomically with a .prev copy.
# Every field is checked and copied into a fresh object, so nothing the page sends beyond the known
# fields is stored. A build holds item ids (DE uniqueNames), ranks, settings and riven stat values (and rolls).

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # (2026-12-19, step 2c) one folder per account
# (after 0.1.92, safe files) Read-PantheonFileSteady and Write-PantheonJsonFile (not -Force: whoever loaded it keeps it)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # why a save failed (Get-PantheonSaveErrorKind); Move-PantheonDamagedAside

# (normalise, 2026-12-19) The fixed game words (Focus schools, Valence elements) come from the shared vocabulary
# (app/data/vocab.json), the file the page's engine copies; this module keeps no list of its own.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Vocab.psm1')

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# ---- (after 0.1.92, safe files) The player's own files here (builds, Warframe and gear builds, benches, loadouts,
# checks, samples) are read-change-save. They were written by copying the file to .prev, then Move-Item -Force, which
# removes it and then moves (a reader in between found none, a stop in between left none), and a file another program
# held was read from its older .prev, which the next save then wrote over: the newest build lost without a word. Now:
#  - read through the moment of a move (Read-PantheonFileSteady); a file there but refused past its tries is marked
#    ($script:BuildsRefused, by its name) and its .prev given to the page as before;
#  - a save of a file whose last reading was refused is refused in plain words ($script:BuildsHeldText, answered 503
#    by the helper), so a refused read is never the base of a save; the next reading that works clears the mark;
#  - written by Write-PantheonJsonFile: in one step, the old file kept as .prev, tried again for a moment while held.
$script:BuildsRefused = @{}
$script:BuildsHeldText = 'PantheonFileHeld: Your saved builds could not be saved just now: another program has the file open. Nothing was changed; try again in a moment.'

function Read-PantheonBuildsText {
    # One candidate's text ($null: not there, or refused). -Main: the file itself (its .prev is not marked).
    param([string]$Path, [string]$Main)
    $leaf = Split-Path -Leaf $Main
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $Path }
    catch {
        # (Iris's reading of d741594e) a moment's hold (32, 33) or a file that cannot be read for good: told apart
        $ex = $_.Exception.GetBaseException()
        if ($Path -eq $Main) { $script:BuildsRefused[$leaf] = $(if ($ex -is [System.IO.IOException] -and (($ex.HResult -band 0xFFFF) -in 32, 33)) { 'held' } else { [string]$ex.GetType().Name }) }   # the kind only: a message names the Windows user's folder
        return $null
    }
    if ($Path -eq $Main) { [void]$script:BuildsRefused.Remove($leaf) }
    # (2026-12-27) A power cut can leave a file empty or full of zeros: not the text of any of these, so the .prev is read.
    if ($null -ne $text -and -not $text.TrimStart().StartsWith('{')) { return $null }
    return $text
}

function Write-PantheonBuildsFile {
    # Refused (throws $script:BuildsHeldText, nothing written) when the last reading of the file was refused, or while
    # another program holds it past the write's tries.
    param([string]$Path, [string]$Json)
    $why = $(if ($script:BuildsRefused.ContainsKey((Split-Path -Leaf $Path))) { [string]$script:BuildsRefused[(Split-Path -Leaf $Path)] } else { '' })
    if ($why -eq 'held') { throw $script:BuildsHeldText }
    if ($why) { throw ('PantheonFileHeld: Your saved builds could not be saved: their file could not be read (' + $why + '). Nothing was changed.') }
    Move-PantheonDamagedAside -Path $Path   # (2026-12-27) with both copies damaged, the next save wrote a list of one over them
    try { Write-PantheonJsonFile -Path $Path -Json $Json }
    catch {
        $ex = $_.Exception.GetBaseException()
        if ((Get-PantheonSaveErrorKind -Err $_) -in 'full', 'protected') { throw }   # (2026-12-27) no other program's doing: told as what it is
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { throw $script:BuildsHeldText }
        throw
    }
}
$script:MaxBuilds = 500
# (normalise step 6, 2026-12-19) The limits are the one build schema's (app/data/build-schema.json), which the page's
# engine/build-schema.js reads too: slots, ranks, a riven's, counts and lengths.
$script:SchemaLimits = (Get-PantheonBuildSchema).limits
$script:BuildSlots = [int]$script:SchemaLimits.modSlots
$script:RankLow = [int]$script:SchemaLimits.rank[0]; $script:RankHigh = [int]$script:SchemaLimits.rank[1]
$script:NameMax = [int]$script:SchemaLimits.name
$script:NotesMax = [int]$script:SchemaLimits.notes
# (2026-12-19) A companion carried by a Warframe (Brysko's hound Laika) has ten mod slots in a build's extras.
$script:CompanionSlots = [int]$script:SchemaLimits.carriedCompanionSlots
$script:FramePassives = @('', 'excalibur', 'mesa', 'kullervo', 'saryn', 'ash', 'qorvex', 'zephyr', 'yareli', 'nyx', 'styanax', 'garuda', 'valkyr', 'vauban', 'dante', 'cyte09', 'volt', 'narin')
# The polarities a slot can have: none, or the shared vocabulary's pickable ones.
$script:Polarities = @('') + @(Get-PantheonVocabCodes -Kind 'polarity' -Where { $_.pickable })
$script:ValenceElements = @('') + @(Get-PantheonVocabCodes -Kind 'valence')

# (2026-12-19) One slot's polarity, checked: one of the list above, or '' (none). AP_UNIVERSAL is the game's own "no
# polarity" (a slot set back to none, a Riven still veiled, DE's export and account data) and reads as none; anything
# else (AP_FUSION, the retired Koneksi that no slot has, or a name the game never used) is dropped for that slot alone.
# Before, one such value refused the whole build.
function ConvertTo-PantheonPolarity {
    param($Value)
    if ($Value -isnot [string]) { return '' }
    $upper = $Value.Trim().ToUpperInvariant()
    if ($script:Polarities -ccontains $upper) { return $upper }
    return ''
}

function Get-PantheonBuildsPath {
    param($Settings)
    return (Join-Path $Settings.ConfigRoot 'builds.json')
}

function Get-PantheonBuilds {
    # Returns the saved builds (newest first). A damaged file falls back to its .prev copy, then to none.
    param($Settings)
    $path = Get-PantheonBuildsPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            # (s54) A file of version 1 was written when Steel Path added 100 levels to the level set. The level is
            # now the one the game shows, so such a build's level is raised by that 100: it is measured against the
            # same enemy as before. The file is written as version 2 the next time a build is saved.
            $old = ([int](Get-PantheonProperty $data 'version') -lt 2)
            $list = @()
            foreach ($b in @($data.builds)) {
                $clean = ConvertTo-PantheonBuild -Value $b
                if (-not $clean) { continue }
                if ($old -and $clean.target.steelPath) { $clean.target.level = [int][Math]::Min(9999, [int]$clean.target.level + 100) }
                $list += $clean
            }
            return @($list | Sort-Object -Property @{ Expression = { $_.savedAt }; Descending = $true })
        } catch { continue }
    }
    return @()
}

function Get-PantheonProperty {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { return $Object[$Name] }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Test-PantheonNumber {
    param($Value, [double]$Min, [double]$Max)
    if ($null -eq $Value -or $Value -is [bool]) { return $false }
    $n = 0.0
    if (-not [double]::TryParse([string]$Value, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return $false }
    return ($n -ge $Min -and $n -le $Max -and -not [double]::IsNaN($n))
}

# A Kitgun or Zaw is named by Pantheon's own id of its three parts (engine/modular.js: letters, digits and spaces), so a
# build of one saves, and opens on another account from the id alone (PantheonModular.fromId). Weapon builds and checks.
$script:ModularIdPattern = '^/Pantheon/Modular/((Shotgun|Zaw)/)?[A-Za-z0-9][A-Za-z0-9 ]{0,39}/[A-Za-z0-9][A-Za-z0-9 ]{0,39}/[A-Za-z0-9][A-Za-z0-9 ]{0,39}\z'

function ConvertTo-PantheonBuild {
    # Checks one build and returns a clean copy, or $null with the reason in $script:LastBuildProblem.
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad build id') }
    $name = ([string](Get-PantheonProperty $Value 'name')).Trim()
    if ($name.Length -lt 1 -or $name.Length -gt $script:NameMax) { return (& $fail 'Build names are 1 to 60 characters') }
    $weapon = [string](Get-PantheonProperty $Value 'weapon')
    if ($weapon -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$' -and $weapon -cnotmatch $script:ModularIdPattern) { return (& $fail 'Bad weapon id') }
    $mods = @(Get-PantheonProperty $Value 'mods')
    if ($mods.Count -gt $script:BuildSlots) { return (& $fail "At most $($script:BuildSlots) mods") }
    $cleanMods = @()
    for ($i = 0; $i -lt $script:BuildSlots; $i++) {
        $m = $null
        if ($i -lt $mods.Count) { $m = $mods[$i] }
        if ($null -eq $m) { $cleanMods += $null; continue }
        $modId = [string](Get-PantheonProperty $m 'id')
        $rank = Get-PantheonProperty $m 'rank'
        if ($modId -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail 'Bad mod id') }
        if (-not (Test-PantheonNumber $rank $script:RankLow $script:RankHigh)) { return (& $fail 'Mod ranks are 0 to 30') }
        $cleanMods += [ordered]@{ id = $modId; rank = [int]$rank }
    }
    $val = Get-PantheonProperty $Value 'valence'
    $element = [string](Get-PantheonProperty $val 'element')
    $percent = Get-PantheonProperty $val 'percent'
    # (2026-12-19) An element the game does not give as a Valence bonus (Puncture or Slash, which an Overframe link can
    # name) is dropped, not the whole build: DE's export lists the seven of $script:ValenceElements only (InnateDamage).
    if ($script:ValenceElements -notcontains $element) { $element = ''; $percent = 0 }
    if ($null -eq $percent) { $percent = 0 }
    if (-not (Test-PantheonNumber $percent $script:SchemaLimits.valencePercentKept[0] $script:SchemaLimits.valencePercentKept[1])) { return (& $fail 'Bonus percent is 0 to 100') }
    # Exilus slot, arcane, an Arch-gun's second (Secondary) arcane (s57) and (melee) stance: { id, rank } or nothing.
    $extra = [ordered]@{}
    # (2026-12-19) aura2: a Warframe with two aura slots (Jade), its second aura.
    foreach ($slotName in 'exilus', 'arcane', 'arcane2', 'stance', 'aura', 'aura2') {
        $s = Get-PantheonProperty $Value $slotName
        if ($null -eq $s) { $extra[$slotName] = $null; continue }
        $sId = [string](Get-PantheonProperty $s 'id')
        $sRank = Get-PantheonProperty $s 'rank'
        if ($sId -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail "Bad $slotName id") }
        if (-not (Test-PantheonNumber $sRank $script:RankLow $script:RankHigh)) { return (& $fail 'Mod ranks are 0 to 30') }
        $extra[$slotName] = [ordered]@{ id = $sId; rank = [int]$sRank }
    }
    # (2026-12-19) Whether the second aura slot is shown (true or false; missing = false), and the page's switches for
    # what of the Warframe counts with the weapon: evo (the Incarnon evolutions), frame (the Warframe's aura, arcanes
    # and passive), shards (its Archon shards); each true, false or null (null: the page decides).
    $twoAuras = Get-PantheonProperty $Value 'twoAuras'
    if ($null -ne $twoAuras -and $twoAuras -isnot [bool]) { return (& $fail 'Two auras is true or false') }
    $useIn = Get-PantheonProperty $Value 'use'
    $cleanUse = [ordered]@{ evo = $null; frame = $null; shards = $null }
    if ($null -ne $useIn) {
        if ($useIn -isnot [pscustomobject] -and $useIn -isnot [System.Collections.IDictionary]) { return (& $fail 'The switches must be an object') }
        foreach ($k in @($cleanUse.Keys)) {
            $uv = Get-PantheonProperty $useIn $k
            if ($null -ne $uv -and $uv -isnot [bool]) { return (& $fail 'The switches are true, false or null') }
            $cleanUse[$k] = $uv
        }
    }
    # Slot polarities: { mods: up to 8, exilus, stance }, each '' (none) or one of the game's polarity names.
    $polIn = Get-PantheonProperty $Value 'polarities'
    $polMods = @(for ($i = 0; $i -lt $script:BuildSlots; $i++) { '' }); $polExtra = [ordered]@{ exilus = ''; stance = '' }
    if ($null -ne $polIn) {
        $pm = @(Get-PantheonProperty $polIn 'mods')
        if ($pm.Count -gt $script:BuildSlots) { return (& $fail "At most $($script:BuildSlots) slot polarities") }
        for ($i = 0; $i -lt $pm.Count; $i++) { $polMods[$i] = ConvertTo-PantheonPolarity $pm[$i] }
        foreach ($slotName in 'exilus', 'stance') { $polExtra[$slotName] = ConvertTo-PantheonPolarity (Get-PantheonProperty $polIn $slotName) }
    }
    # The Warframe passive counted with the weapon: '' or a known key.
    $framePassive = [string](Get-PantheonProperty $Value 'framePassive')
    if ($script:FramePassives -notcontains $framePassive) { return (& $fail 'Unknown Warframe passive') }
    $framePassiveActive = Get-PantheonProperty $Value 'framePassiveActive'; if ($null -eq $framePassiveActive) { $framePassiveActive = 0 }
    if (-not (Test-PantheonNumber $framePassiveActive 0 5000)) { return (& $fail 'Warframe passive amount is 0 to 5000') }
    # Riven: rank 0-8 and at most 4 stats { tag, value, curse, roll }.
    $riven = Get-PantheonProperty $Value 'riven'
    $cleanRiven = $null
    if ($null -ne $riven) {
        $rRank = Get-PantheonProperty $riven 'rank'
        if (-not (Test-PantheonNumber $rRank $script:SchemaLimits.rivenRank[0] $script:SchemaLimits.rivenRank[1])) { return (& $fail 'Riven rank is 0 to 8') }
        $rStats = @(Get-PantheonProperty $riven 'stats' | Where-Object { $null -ne $_ })
        if ($rStats.Count -gt [int]$script:SchemaLimits.rivenStats) { return (& $fail 'A riven has at most 4 stats') }
        $cleanStats = @()
        foreach ($st in $rStats) {
            $tag = [string](Get-PantheonProperty $st 'tag')
            $v = Get-PantheonProperty $st 'value'
            $curse = Get-PantheonProperty $st 'curse'
            $roll = Get-PantheonProperty $st 'roll'
            if ($tag -notmatch '^[A-Za-z]{1,80}$') { return (& $fail 'Bad riven stat') }
            if (-not (Test-PantheonNumber $v -1000 1000)) { return (& $fail 'Riven values are -1000 to 1000') }
            if ($null -ne $curse -and $curse -isnot [bool]) { return (& $fail 'Riven negative flag is true or false') }
            if ($null -ne $roll -and -not (Test-PantheonNumber $roll 0 1)) { return (& $fail 'Riven roll is 0 to 1') }
            $cleanStats += [ordered]@{ tag = $tag; value = [double]$v; curse = [bool]$curse; roll = $(if ($null -eq $roll) { $null } else { [double]$roll }) }
        }
        # (s57) Its own polarity (DE's AP_ name, or none), for its drain and for an Overframe link.
        $rPol = ConvertTo-PantheonPolarity (Get-PantheonProperty $riven 'polarity')
        $cleanRiven = [ordered]@{ rank = [int]$rRank; stats = $cleanStats; polarity = $rPol }
    }
    # Warframe arcanes: two slots, each { id, rank, active } or nothing. residual (optional): for Theorem Demulcent,
    # the element of the Residual arcane whose zone is meant (Heat, Cold, Electricity or Toxin); for Arcane Thermodynamic,
    # Heat or Cold when only that half is counted.
    $frameIn = @(Get-PantheonProperty $Value 'frameArcanes')
    if ($frameIn.Count -gt [int]$script:SchemaLimits.frameArcanes) { return (& $fail 'At most 2 Warframe arcanes') }
    $cleanFrame = @($null, $null)
    for ($i = 0; $i -lt $frameIn.Count; $i++) {
        $fa = $frameIn[$i]
        if ($null -eq $fa) { continue }
        $faId = [string](Get-PantheonProperty $fa 'id')
        $faRank = Get-PantheonProperty $fa 'rank'
        $faOn = Get-PantheonProperty $fa 'active'
        if ($faId -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail 'Bad Warframe arcane id') }
        if (-not (Test-PantheonNumber $faRank $script:RankLow $script:RankHigh)) { return (& $fail 'Mod ranks are 0 to 30') }
        if ($null -ne $faOn -and $faOn -isnot [bool]) { return (& $fail 'Arcane active is true or false') }
        $cleanFrame[$i] = [ordered]@{ id = $faId; rank = [int]$faRank; active = ($null -eq $faOn -or [bool]$faOn) }
        $faRes = Get-PantheonProperty $fa 'residual'
        if ($null -ne $faRes) {
            if ($faRes -isnot [string] -or @((Get-PantheonDamageTypes).primary) -cnotcontains $faRes) { return (& $fail 'Residual is Heat, Cold, Electricity or Toxin') }
            $cleanFrame[$i].residual = $faRes
        }
    }
    # Incarnon evolutions chosen, one per tier that has a choice: "evo<tier>:<name>" or nothing; at most 6.
    $perksRaw = Get-PantheonProperty $Value 'perks'
    $perksIn = @(); if ($null -ne $perksRaw) { $perksIn = @($perksRaw) }
    if ($perksIn.Count -gt [int]$script:SchemaLimits.perks) { return (& $fail 'At most 6 Incarnon evolutions') }
    $cleanPerks = @()
    foreach ($pk in $perksIn) {
        if ($null -eq $pk) { $cleanPerks += $null; continue }
        if ($pk -isnot [string] -or $pk -notmatch "^evo[2-9]:[A-Za-z0-9 '&.,-]{1,60}$") { return (& $fail 'Bad Incarnon evolution') }
        $cleanPerks += [string]$pk
    }
    # The Warframe's Archon shards that act on the weapon: five slots, each { colour, stat, tauforged } or nothing.
    $wShardRaw = Get-PantheonProperty $Value 'shards'
    $wShardIn = @(); if ($null -ne $wShardRaw) { $wShardIn = @($wShardRaw) }
    if ($wShardIn.Count -gt [int]$script:SchemaLimits.shards) { return (& $fail 'At most 5 Archon shards') }
    $cleanWShards = @($null, $null, $null, $null, $null)
    for ($i = 0; $i -lt $wShardIn.Count; $i++) {
        $sh = $wShardIn[$i]
        if ($null -eq $sh) { continue }
        $colour = [string](Get-PantheonProperty $sh 'colour')
        $stat = [string](Get-PantheonProperty $sh 'stat')
        $tau = Get-PantheonProperty $sh 'tauforged'
        if ($script:ShardColours -cnotcontains $colour) { return (& $fail 'Unknown Archon shard colour') }
        if ($stat -notmatch '^[A-Za-z][A-Za-z ]{0,39}$') { return (& $fail 'Bad Archon shard stat') }
        if ($null -ne $tau -and $tau -isnot [bool]) { return (& $fail 'Tauforged is true or false') }
        $cleanWShards[$i] = [ordered]@{ colour = $colour; stat = $stat; tauforged = [bool]$tau }
    }
    $cond = Get-PantheonProperty $Value 'conditions'
    # Set pieces worn on other gear: { "<set uniqueName>": 0-6 }, at most 20 sets.
    $piecesIn = Get-PantheonProperty $cond 'setPieces'
    $cleanPieces = [ordered]@{}
    if ($null -ne $piecesIn) {
        $props = @()
        if ($piecesIn -is [System.Collections.IDictionary]) { $props = @($piecesIn.Keys | ForEach-Object { [pscustomobject]@{ Name = $_; Value = $piecesIn[$_] } }) }
        elseif ($piecesIn -is [pscustomobject]) { $props = @($piecesIn.PSObject.Properties) }
        else { return (& $fail 'Set pieces must be an object') }
        if ($props.Count -gt 20) { return (& $fail 'At most 20 sets') }
        foreach ($pp in $props) {
            if ([string]$pp.Name -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail 'Bad set id') }
            if (-not (Test-PantheonNumber $pp.Value 0 6)) { return (& $fail 'Set pieces are 0 to 6') }
            if ([int]$pp.Value -gt 0) { $cleanPieces[[string]$pp.Name] = [int]$pp.Value }
        }
    }
    $combo = Get-PantheonProperty $cond 'comboMultiplier'; if ($null -eq $combo) { $combo = 1 }
    if (-not (Test-PantheonNumber $combo 1 13)) { return (& $fail 'Combo multiplier is 1 to 13') }
    $stacks = Get-PantheonProperty $cond 'galvanizedStacks'; if ($null -eq $stacks) { $stacks = 0 }
    $types = Get-PantheonProperty $cond 'statusTypes'; if ($null -eq $types) { $types = 0 }
    $arcStacks = Get-PantheonProperty $cond 'arcaneStacks'; if ($null -eq $arcStacks) { $arcStacks = 0 }
    if (-not (Test-PantheonNumber $stacks 0 99) -or -not (Test-PantheonNumber $types 0 99) -or -not (Test-PantheonNumber $arcStacks 0 99)) { return (& $fail 'Conditions are 0 to 99') }
    # Tau stacks something else keeps on the enemy (0 to 10; missing = 0).
    $tau = Get-PantheonProperty $cond 'tauStacks'; if ($null -eq $tau) { $tau = 0 }
    if (-not (Test-PantheonNumber $tau 0 10)) { return (& $fail 'Tau stacks are 0 to 10') }
    # Which triggered mod effects are counted: aiming, a weak point hit, every other trigger (true or false; missing = false).
    $flags = [ordered]@{}
    foreach ($fl in 'aiming', 'weakPoint', 'triggered') { $fv = Get-PantheonProperty $cond $fl; if ($null -ne $fv -and $fv -isnot [bool]) { return (& $fail 'Condition switches are true or false') }; $flags[$fl] = [bool]$fv }
    # Weak points: the share of hits on one (percent), its multiplier, and whether it is a head (missing = 0, 3, a head).
    $wpShare = Get-PantheonProperty $cond 'weakPointShare'; if ($null -eq $wpShare) { $wpShare = 0 }
    $wpMult = Get-PantheonProperty $cond 'weakPointMultiplier'; if ($null -eq $wpMult) { $wpMult = 3 }
    $wpHead = Get-PantheonProperty $cond 'weakPointHead'; if ($null -eq $wpHead) { $wpHead = $true }
    if (-not (Test-PantheonNumber $wpShare 0 100) -or -not (Test-PantheonNumber $wpMult 1 10) -or $wpHead -isnot [bool]) { return (& $fail 'Weak point settings: share 0 to 100, multiplier 1 to 10, head true or false') }
    $target = Get-PantheonProperty $Value 'target'
    $tName = [string](Get-PantheonProperty $target 'name')
    $level = Get-PantheonProperty $target 'level'; if ($null -eq $level) { $level = 1 }
    $strip = Get-PantheonProperty $target 'strip'; if ($null -eq $strip) { $strip = 0 }
    $sp = Get-PantheonProperty $target 'steelPath'
    if ($tName.Length -gt 80) { return (& $fail 'Target name too long') }
    if (-not (Test-PantheonNumber $level 1 9999) -or -not (Test-PantheonNumber $strip 0 100)) { return (& $fail 'Target level is 1 to 9999, armour removed 0 to 100') }
    if ($null -ne $sp -and $sp -isnot [bool]) { return (& $fail 'Steel Path is true or false') }
    $notes = [string](Get-PantheonProperty $Value 'notes')
    if ($notes.Length -gt $script:NotesMax) { return (& $fail 'Notes are at most 2,000 characters') }
    $savedAt = Get-PantheonProperty $Value 'savedAt'
    if (-not (Test-PantheonNumber $savedAt 0 9e15)) { $savedAt = 0 }
    return [pscustomobject][ordered]@{
        id = $id; name = $name; weapon = $weapon; mods = $cleanMods
        valence = [ordered]@{ element = $element; percent = [double]$percent }
        exilus = $extra['exilus']; arcane = $extra['arcane']; arcane2 = $extra['arcane2']; stance = $extra['stance']; aura = $extra['aura']; aura2 = $extra['aura2']; twoAuras = [bool]$twoAuras; use = $cleanUse
        polarities = [ordered]@{ mods = $polMods; exilus = $polExtra['exilus']; stance = $polExtra['stance'] }
        framePassive = $framePassive; framePassiveActive = [int]$framePassiveActive; frameArcanes = $cleanFrame; perks = $cleanPerks; shards = $cleanWShards; riven = $cleanRiven
        conditions = [ordered]@{ galvanizedStacks = [int]$stacks; statusTypes = [int]$types; arcaneStacks = [int]$arcStacks; tauStacks = [int]$tau; comboMultiplier = [int]$combo; setPieces = $cleanPieces; aiming = $flags.aiming; weakPoint = $flags.weakPoint; triggered = $flags.triggered; weakPointShare = [double]$wpShare; weakPointMultiplier = [double]$wpMult; weakPointHead = [bool]$wpHead }
        target = [ordered]@{ name = $tName; level = [int]$level; steelPath = [bool]$sp; strip = [int]$strip }
        notes = $notes; savedAt = [long]$savedAt
    }
}

function Save-PantheonBuildList {
    param($Settings, $Builds)
    $path = Get-PantheonBuildsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 2; builds = @($Builds) }) -Depth 8
    Write-PantheonBuildsFile -Path $path -Json $json
}

function Save-PantheonBuild {
    # Adds or replaces a build by id. Returns @{ ok; build | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonBuild -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $clean.savedAt = $NowMs
    $list = @(Get-PantheonBuilds -Settings $Settings | Where-Object { $_.id -ne $clean.id })
    if ($list.Count -ge $script:MaxBuilds) { return [ordered]@{ ok = $false; error = "At most $($script:MaxBuilds) saved builds" } }
    Save-PantheonBuildList -Settings $Settings -Builds (@($clean) + $list)
    return [ordered]@{ ok = $true; build = $clean }
}

function Remove-PantheonBuild {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonBuilds -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonBuildList -Settings $Settings -Builds $rest
    return $true
}

# ---------- Saved Warframe builds (Hephaestus's Warframe tab) ----------
# %APPDATA%\Pantheon\frame-builds.json, beside builds.json and by the same rules: every field checked and copied
# into a fresh object, atomic write with a .prev copy. A Warframe build holds the Warframe's id, mod, aura, Exilus
# and arcane ids with ranks, up to five Archon shards, a Helminth ability, two invigorations and the slot polarities.
$script:MaxFrameBuilds = 500
# (normalise, 2026-12-19) The shared vocabulary's Archon shard colours.
$script:ShardColours = @(Get-PantheonVocabCodes -Kind 'shardColour')
$script:InvigorationOffense = @('', 'strength', 'duration', 'range')
$script:InvigorationUtility = @('', 'efficiency', 'health', 'armor', 'energy', 'sprint', 'healthRegen', 'energyRegen')

function Get-PantheonFrameBuildsPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'frame-builds.json') }

function ConvertTo-PantheonFrameBuild {
    # Checks one Warframe build and returns a clean copy, or $null with the reason in $script:LastBuildProblem.
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $idPattern = '^/Lotus/[A-Za-z0-9_/]{1,200}$'
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad build id') }
    $name = ([string](Get-PantheonProperty $Value 'name')).Trim()
    if ($name.Length -lt 1 -or $name.Length -gt $script:NameMax) { return (& $fail 'Build names are 1 to 60 characters') }
    $frame = [string](Get-PantheonProperty $Value 'frame')
    if ($frame -notmatch $idPattern) { return (& $fail 'Bad Warframe id') }
    # One slot: { id, rank } or nothing.
    $slot = {
        param($s, $what)
        if ($null -eq $s) { return @{ ok = $true; value = $null } }
        $sId = [string](Get-PantheonProperty $s 'id')
        $sRank = Get-PantheonProperty $s 'rank'
        if ($sId -notmatch $idPattern) { return @{ ok = $false; why = "Bad $what id" } }
        if (-not (Test-PantheonNumber $sRank $script:RankLow $script:RankHigh)) { return @{ ok = $false; why = 'Ranks are 0 to 30' } }
        return @{ ok = $true; value = [ordered]@{ id = $sId; rank = [int]$sRank } }
    }
    $mods = @(Get-PantheonProperty $Value 'mods')
    if ($mods.Count -gt $script:BuildSlots) { return (& $fail "At most $($script:BuildSlots) mods") }
    $cleanMods = @()
    for ($i = 0; $i -lt $script:BuildSlots; $i++) {
        $m = $null
        if ($i -lt $mods.Count) { $m = $mods[$i] }
        $r = & $slot $m 'mod'
        if (-not $r.ok) { return (& $fail $r.why) }
        $cleanMods += $r.value
    }
    $single = [ordered]@{}
    foreach ($slotName in 'aura', 'aurab', 'exilus') {
        $r = & $slot (Get-PantheonProperty $Value $slotName) $slotName
        if (-not $r.ok) { return (& $fail $r.why) }
        $single[$slotName] = $r.value
    }
    # The configs of what the Warframe carries besides itself (exalted weapons, another body): up to 8, each
    # { item, mods (up to 8), aura, exilus, arcane, polarities { mods, aura, exilus } }. A body with arcanes and a
    # Helminth ability of its own (a brother of Sirius & Orion) also has arcanes (two) and helminth { ability, slot }.
    $extraIn = @(Get-PantheonProperty $Value 'extras' | Where-Object { $null -ne $_ })
    if ($extraIn.Count -gt 8) { return (& $fail 'At most 8 exalted configs') }
    $cleanExtras = @()
    $seenItems = @{}
    foreach ($ex in $extraIn) {
        $item = [string](Get-PantheonProperty $ex 'item')
        if ($item -notmatch $idPattern -or $seenItems.ContainsKey($item)) { return (& $fail 'Bad exalted item id') }
        $seenItems[$item] = $true
        $exMods = @(Get-PantheonProperty $ex 'mods')
        if ($exMods.Count -gt $script:CompanionSlots) { return (& $fail "At most $($script:CompanionSlots) mods") }
        $exSlots = [Math]::Max($script:BuildSlots, $exMods.Count)
        $exClean = @()
        for ($i = 0; $i -lt $exSlots; $i++) {
            $m = $null
            if ($i -lt $exMods.Count) { $m = $exMods[$i] }
            $r = & $slot $m 'mod'
            if (-not $r.ok) { return (& $fail $r.why) }
            $exClean += $r.value
        }
        $exSingle = [ordered]@{}
        foreach ($slotName in 'aura', 'exilus', 'arcane', 'stance') {
            $r = & $slot (Get-PantheonProperty $ex $slotName) $slotName
            if (-not $r.ok) { return (& $fail $r.why) }
            $exSingle[$slotName] = $r.value
        }
        $exPolIn = Get-PantheonProperty $ex 'polarities'
        # (2026-12-19) The slot polarities are counted on their own, up to a companion's ten: a config with its last
        # mod slots empty (fewer mods sent) keeps the polarities of those slots.
        $pm = @(); if ($null -ne $exPolIn) { $pm = @(Get-PantheonProperty $exPolIn 'mods') }
        if ($pm.Count -gt $script:CompanionSlots) { return (& $fail "At most $($script:CompanionSlots) slot polarities") }
        $exPolSlots = [Math]::Max($exSlots, $pm.Count)
        $exPolMods = @(for ($i = 0; $i -lt $exPolSlots; $i++) { '' }); $exPol = [ordered]@{ aura = ''; exilus = '' }
        if ($null -ne $exPolIn) {
            for ($i = 0; $i -lt $pm.Count; $i++) { $exPolMods[$i] = ConvertTo-PantheonPolarity $pm[$i] }
            foreach ($slotName in 'aura', 'exilus') { $exPol[$slotName] = ConvertTo-PantheonPolarity (Get-PantheonProperty $exPolIn $slotName) }
        }
        $exOut = [ordered]@{ item = $item; mods = $exClean; aura = $exSingle['aura']; exilus = $exSingle['exilus']; arcane = $exSingle['arcane']; polarities = [ordered]@{ mods = $exPolMods; aura = $exPol['aura']; exilus = $exPol['exilus'] } }
        $exArcIn = @(Get-PantheonProperty $ex 'arcanes')
        if ($exArcIn.Count -gt 2) { return (& $fail 'At most 2 arcanes') }
        if ($exArcIn.Count -gt 0) {
            $exArc = @($null, $null)
            for ($i = 0; $i -lt $exArcIn.Count; $i++) {
                $r = & $slot $exArcIn[$i] 'arcane'
                if (-not $r.ok) { return (& $fail $r.why) }
                $exArc[$i] = $r.value
            }
            $exOut.arcanes = $exArc
        }
        # An exalted melee weapon with a stance slot of its own (Garuda's Talons): its stance and that slot's polarity.
        if ($null -ne $exSingle['stance']) { $exOut.stance = $exSingle['stance'] }
        if ($null -ne $exPolIn) {
            $pv = ConvertTo-PantheonPolarity (Get-PantheonProperty $exPolIn 'stance')
            if ($pv) { $exOut.polarities.stance = $pv }
        }
        $exHelm = Get-PantheonProperty $ex 'helminth'
        if ($null -ne $exHelm) {
            $exAbility = ([string](Get-PantheonProperty $exHelm 'ability')).Trim()
            $exSlot = Get-PantheonProperty $exHelm 'slot'
            if ($exAbility.Length -lt 1 -or $exAbility.Length -gt 60 -or $exAbility -match '[^\w ''&.:-]') { return (& $fail 'Bad Helminth ability') }
            if (-not (Test-PantheonNumber $exSlot 1 4)) { return (& $fail 'A Helminth ability replaces ability 1 to 4') }
            $exOut.helminth = [ordered]@{ ability = $exAbility; slot = [int]$exSlot }
        }
        $cleanExtras += $exOut
    }
    $arcIn = @(Get-PantheonProperty $Value 'arcanes')
    if ($arcIn.Count -gt 2) { return (& $fail 'At most 2 arcanes') }
    $cleanArcanes = @($null, $null)
    for ($i = 0; $i -lt $arcIn.Count; $i++) {
        $r = & $slot $arcIn[$i] 'arcane'
        if (-not $r.ok) { return (& $fail $r.why) }
        $cleanArcanes[$i] = $r.value
    }
    # Archon shards: five slots, each { colour, stat, tauforged } or nothing.
    $shardIn = @(Get-PantheonProperty $Value 'shards')
    if ($shardIn.Count -gt 5) { return (& $fail 'At most 5 Archon shards') }
    $cleanShards = @($null, $null, $null, $null, $null)
    for ($i = 0; $i -lt $shardIn.Count; $i++) {
        $sh = $shardIn[$i]
        if ($null -eq $sh) { continue }
        $colour = [string](Get-PantheonProperty $sh 'colour')
        $stat = [string](Get-PantheonProperty $sh 'stat')
        $tau = Get-PantheonProperty $sh 'tauforged'
        if ($script:ShardColours -cnotcontains $colour) { return (& $fail 'Unknown Archon shard colour') }
        if ($stat -notmatch '^[A-Za-z][A-Za-z ]{0,39}$') { return (& $fail 'Bad Archon shard stat') }
        if ($null -ne $tau -and $tau -isnot [bool]) { return (& $fail 'Tauforged is true or false') }
        $cleanShards[$i] = [ordered]@{ colour = $colour; stat = $stat; tauforged = [bool]$tau }
    }
    # Helminth: the ability put in and which of the four it replaces, or nothing.
    $helmIn = Get-PantheonProperty $Value 'helminth'
    $cleanHelm = $null
    if ($null -ne $helmIn) {
        $ability = ([string](Get-PantheonProperty $helmIn 'ability')).Trim()
        $hSlot = Get-PantheonProperty $helmIn 'slot'
        if ($ability.Length -lt 1 -or $ability.Length -gt 60 -or $ability -match '[^\w ''&.:-]') { return (& $fail 'Bad Helminth ability') }
        if (-not (Test-PantheonNumber $hSlot 1 4)) { return (& $fail 'A Helminth ability replaces ability 1 to 4') }
        $cleanHelm = [ordered]@{ ability = $ability; slot = [int]$hSlot }
    }
    $invIn = Get-PantheonProperty $Value 'invigorations'
    $offense = [string](Get-PantheonProperty $invIn 'offense'); $utility = [string](Get-PantheonProperty $invIn 'utility')
    if ($script:InvigorationOffense -cnotcontains $offense -or $script:InvigorationUtility -cnotcontains $utility) { return (& $fail 'Unknown invigoration') }
    # Slot polarities: { mods: up to 8, aura, exilus }.
    $polIn = Get-PantheonProperty $Value 'polarities'
    $polMods = @(for ($i = 0; $i -lt $script:BuildSlots; $i++) { '' }); $polExtra = [ordered]@{ aura = ''; aurab = ''; exilus = '' }
    if ($null -ne $polIn) {
        $pm = @(Get-PantheonProperty $polIn 'mods')
        if ($pm.Count -gt $script:BuildSlots) { return (& $fail "At most $($script:BuildSlots) slot polarities") }
        for ($i = 0; $i -lt $pm.Count; $i++) { $polMods[$i] = ConvertTo-PantheonPolarity $pm[$i] }
        foreach ($slotName in 'aura', 'aurab', 'exilus') { $polExtra[$slotName] = ConvertTo-PantheonPolarity (Get-PantheonProperty $polIn $slotName) }
    }
    $notes = [string](Get-PantheonProperty $Value 'notes')
    if ($notes.Length -gt $script:NotesMax) { return (& $fail 'Notes are at most 2,000 characters') }
    $savedAt = Get-PantheonProperty $Value 'savedAt'
    if (-not (Test-PantheonNumber $savedAt 0 9e15)) { $savedAt = 0 }
    return [pscustomobject][ordered]@{
        id = $id; name = $name; frame = $frame; mods = $cleanMods; aura = $single['aura']; aurab = $single['aurab']; exilus = $single['exilus']; arcanes = $cleanArcanes; shards = $cleanShards
        helminth = $cleanHelm; invigorations = [ordered]@{ offense = $offense; utility = $utility }
        polarities = [ordered]@{ mods = $polMods; aura = $polExtra['aura']; aurab = $polExtra['aurab']; exilus = $polExtra['exilus'] }
        extras = $cleanExtras
        notes = $notes; savedAt = [long]$savedAt
    }
}

function Get-PantheonFrameBuilds {
    # Returns the saved Warframe builds (newest first). A damaged file falls back to its .prev copy, then to none.
    param($Settings)
    $path = Get-PantheonFrameBuildsPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $list = @()
            foreach ($b in @($data.builds)) { $clean = ConvertTo-PantheonFrameBuild -Value $b; if ($clean) { $list += $clean } }
            return @($list | Sort-Object -Property @{ Expression = { $_.savedAt }; Descending = $true })
        } catch { continue }
    }
    return @()
}

function Save-PantheonFrameBuildList {
    param($Settings, $Builds)
    $path = Get-PantheonFrameBuildsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; builds = @($Builds) }) -Depth 10
    Write-PantheonBuildsFile -Path $path -Json $json
}

function Save-PantheonFrameBuild {
    # Adds or replaces a Warframe build by id. Returns @{ ok; build | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonFrameBuild -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $clean.savedAt = $NowMs
    $list = @(Get-PantheonFrameBuilds -Settings $Settings | Where-Object { $_.id -ne $clean.id })
    if ($list.Count -ge $script:MaxFrameBuilds) { return [ordered]@{ ok = $false; error = "At most $($script:MaxFrameBuilds) saved Warframe builds" } }
    Save-PantheonFrameBuildList -Settings $Settings -Builds (@($clean) + $list)
    return [ordered]@{ ok = $true; build = $clean }
}

function Remove-PantheonFrameBuild {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonFrameBuilds -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonFrameBuildList -Settings $Settings -Builds $rest
    return $true
}

# ---------- Saved companion, Archwing and Necramech builds (plan 28 step 4, session s52) ----------
# gear-builds.json in the config folder, beside frame-builds.json and by the same rules: every field checked and
# copied into a fresh object, atomic write with a .prev copy. A build holds its kind ('companion' or 'vehicle'), the
# item's game id, up to twelve mod slots (ids with ranks) and, for a companion, the Warframe's health, shields and
# armour typed or taken from a loadout (plain numbers, for the Link mods).
$script:MaxGearBuilds = 500
$script:GearSlots = 12
$script:GearKinds = @('companion', 'vehicle')

function Get-PantheonGearBuildsPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'gear-builds.json') }

function ConvertTo-PantheonGearBuild {
    # Checks one build and returns a clean copy, or $null with the reason in $script:LastBuildProblem.
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $idPattern = '^/Lotus/[A-Za-z0-9_/]{1,200}$'
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad build id') }
    $name = ([string](Get-PantheonProperty $Value 'name')).Trim()
    if ($name.Length -lt 1 -or $name.Length -gt $script:NameMax) { return (& $fail 'Build names are 1 to 60 characters') }
    if ($name -match '[<>]') { return (& $fail 'Build names cannot hold < or >') }
    $kind = [string](Get-PantheonProperty $Value 'kind')
    if ($script:GearKinds -notcontains $kind) { return (& $fail 'Bad kind of build') }
    $item = [string](Get-PantheonProperty $Value 'item')
    if ($item -notmatch $idPattern) { return (& $fail 'Bad item id') }
    $mods = @(Get-PantheonProperty $Value 'mods')
    if ($mods.Count -gt $script:GearSlots) { return (& $fail "At most $($script:GearSlots) mods") }
    $cleanMods = @()
    foreach ($m in $mods) {
        if ($null -eq $m) { $cleanMods += $null; continue }
        $mId = [string](Get-PantheonProperty $m 'id')
        $mRank = Get-PantheonProperty $m 'rank'
        if ($mId -notmatch $idPattern) { return (& $fail 'Bad mod id') }
        if (-not (Test-PantheonNumber $mRank $script:RankLow $script:RankHigh)) { return (& $fail 'Ranks are 0 to 30') }
        $cleanMods += [ordered]@{ id = $mId; rank = [int]$mRank }
    }
    $frame = [ordered]@{ health = 0; shields = 0; armor = 0 }
    $given = Get-PantheonProperty $Value 'frame'
    if ($null -ne $given) {
        foreach ($k in 'health', 'shields', 'armor') {
            $n = Get-PantheonProperty $given $k
            if ($null -eq $n) { continue }
            if (-not (Test-PantheonNumber $n 0 1000000)) { return (& $fail 'The Warframe numbers are 0 to 1,000,000') }
            $frame[$k] = [int][Math]::Round([double]$n)
        }
    }
    # (s52) A MOA's parts: the names of its core and gyro, plain letters only.
    $parts = [ordered]@{ core = ''; gyro = '' }
    $givenParts = Get-PantheonProperty $Value 'parts'
    if ($null -ne $givenParts) {
        foreach ($k in 'core', 'gyro') {
            $n = [string](Get-PantheonProperty $givenParts $k)
            if ($n -ne '' -and $n -notmatch '^[A-Za-z]{2,20}$') { return (& $fail 'Part names are plain letters') }
            $parts[$k] = $n
        }
    }
    # (s57) The companion's weapon, kept with its build: { id (a Sentinel, MOA or Hound weapon's game id; '' for a beast's
    # claws), mods (its slots: ids with ranks) }, or none.
    $cleanWeapon = $null
    $givenWeapon = Get-PantheonProperty $Value 'weapon'
    if ($null -ne $givenWeapon) {
        $wId = [string](Get-PantheonProperty $givenWeapon 'id')
        if ($wId -ne '' -and $wId -notmatch $idPattern) { return (& $fail 'Bad weapon id') }
        $cleanWMods = @()
        $givenWMods = Get-PantheonProperty $givenWeapon 'mods'
        if ($null -ne $givenWMods) {
            $wList = @($givenWMods)
            if ($wList.Count -gt $script:GearSlots) { return (& $fail "At most $($script:GearSlots) weapon mods") }
            foreach ($m in $wList) {
                if ($null -eq $m) { $cleanWMods += $null; continue }
                $mId = [string](Get-PantheonProperty $m 'id')
                $mRank = Get-PantheonProperty $m 'rank'
                if ($mId -notmatch $idPattern) { return (& $fail 'Bad mod id') }
                if (-not (Test-PantheonNumber $mRank $script:RankLow $script:RankHigh)) { return (& $fail 'Ranks are 0 to 30') }
                $cleanWMods += [ordered]@{ id = $mId; rank = [int]$mRank }
            }
        }
        $cleanWeapon = [ordered]@{ id = $wId; mods = @($cleanWMods) }
    }
    # (2026-12-19) The item's slot polarities, one a mod slot (up to twelve), each '' (none) or one of the game's
    # polarity names; as long as its mod slots when fewer are given. A build saved before this has none ([]).
    $cleanPols = @()
    $givenPols = Get-PantheonProperty $Value 'polarities'
    if ($null -ne $givenPols) {
        if ($givenPols -is [string] -or $givenPols -isnot [System.Collections.IEnumerable]) { return (& $fail 'Slot polarities are a list') }
        $polList = @($givenPols)
        if ($polList.Count -gt $script:GearSlots) { return (& $fail "At most $($script:GearSlots) slot polarities") }
        foreach ($pv in $polList) { $cleanPols += ConvertTo-PantheonPolarity $pv }
        while ($cleanPols.Count -lt $cleanMods.Count) { $cleanPols += '' }
    }
    $savedAt = Get-PantheonProperty $Value 'savedAt'
    return [ordered]@{ id = $id; name = $name; kind = $kind; item = $item; mods = @($cleanMods); polarities = @($cleanPols); weapon = $cleanWeapon; frame = $frame; parts = $parts
        savedAt = $(if (Test-PantheonNumber $savedAt 0 9999999999999) { [long]$savedAt } else { [long]0 }) }
}

function Get-PantheonGearBuilds {
    # Returns the saved builds (newest first). A damaged file falls back to its .prev copy, then to none.
    param($Settings)
    $path = Get-PantheonGearBuildsPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $list = @()
            foreach ($b in @($data.builds)) { $clean = ConvertTo-PantheonGearBuild -Value $b; if ($clean) { $list += $clean } }
            return @($list | Sort-Object -Property @{ Expression = { $_.savedAt }; Descending = $true })
        } catch { continue }
    }
    return @()
}

function Save-PantheonGearBuildList {
    param($Settings, $Builds)
    $path = Get-PantheonGearBuildsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; builds = @($Builds) }) -Depth 10
    Write-PantheonBuildsFile -Path $path -Json $json
}

function Save-PantheonGearBuild {
    # Adds or replaces a build by id. Returns @{ ok; build | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonGearBuild -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $clean.savedAt = $NowMs
    $list = @(Get-PantheonGearBuilds -Settings $Settings | Where-Object { $_.id -ne $clean.id })
    if ($list.Count -ge $script:MaxGearBuilds) { return [ordered]@{ ok = $false; error = "At most $($script:MaxGearBuilds) saved companion and vehicle builds" } }
    Save-PantheonGearBuildList -Settings $Settings -Builds (@($clean) + $list)
    return [ordered]@{ ok = $true; build = $clean }
}

function Remove-PantheonGearBuild {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonGearBuilds -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonGearBuildList -Settings $Settings -Builds $rest
    return $true
}

# ---------- The Operator and Railjack benches (session s53, audit finding N10) ----------
# benches.json in the config folder: what is set on Hephaestus's Operator and Amp tab and on its Railjack tab, one
# entry each (they are not lists of named builds). Before this they lived in the browser alone and were lost with
# its site data. Same rules as the build files: every field checked and copied into a fresh object, atomic write
# with a .prev copy.
$script:BenchNamePattern = "^[A-Za-z0-9 '&.\-]{0,60}\z"
$script:PlexusGroups = [ordered]@{ aura = 1; integrated = 8; battle = 3; tactical = 3 }

# (2026-12-19, data convergence step 2c) One benches file per account (<config>\accounts\<key>\benches.json, the
# account chosen in Pantheon; Pantheon.AccountStores.psm1). Saved builds and loadouts stay shared by every account.
function Get-PantheonBenchesPath {
    param($Settings, [switch]$Read)
    if ($Read) { return (Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'benches.json') }
    return (Get-PantheonAccountStorePath -Settings $Settings -Name 'benches.json')
}

function ConvertTo-PantheonBench {
    # Checks one bench ('operator', 'railjack' or 'focus') and returns a clean copy, or $null with the reason in
    # $script:LastBuildProblem.
    param([string]$Bench, $Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    if ($null -eq $Value) { return (& $fail 'Nothing to keep') }
    if ($Bench -eq 'operator') {
        $out = [ordered]@{}
        foreach ($k in 'prism', 'scaffold', 'whole', 'brace') {
            $s = [string](Get-PantheonProperty $Value $k)
            if ($s -notmatch $script:BenchNamePattern) { return (& $fail 'Part names are plain words of up to 60 characters') }
            $out[$k] = $s
        }
        foreach ($k in 'ampArcanes', 'opArcanes') {
            $given = @(Get-PantheonProperty $Value $k)
            if ($given.Count -gt 2) { return (& $fail 'Two arcanes at most') }
            $list = @()
            for ($i = 0; $i -lt 2; $i++) {
                $s = if ($i -lt $given.Count) { [string]$given[$i] } else { '' }
                if ($s -notmatch $script:BenchNamePattern) { return (& $fail 'Arcane names are plain words of up to 60 characters') }
                $list += $s
            }
            $out[$k] = @($list)
        }
        # (s54) The Tektolyst Artifact: its school, its five mods and its arcane, by name; and whether the Focus ways
        # are counted. A bench kept before these existed has none of them.
        foreach ($k in 'school', 'artifactArcane') {
            $s = [string](Get-PantheonProperty $Value $k)
            if ($s -notmatch $script:BenchNamePattern) { return (& $fail 'Names are plain words of up to 60 characters') }
            $out[$k] = $s
        }
        $given = @(Get-PantheonProperty $Value 'artifactMods')
        if ($given.Count -gt 5) { return (& $fail 'Five artifact mods at most') }
        $list = @()
        for ($i = 0; $i -lt 5; $i++) {
            $s = if ($i -lt $given.Count) { [string]$given[$i] } else { '' }
            if ($s -notmatch $script:BenchNamePattern) { return (& $fail 'Mod names are plain words of up to 60 characters') }
            $list += $s
        }
        $out['artifactMods'] = @($list)
        $out['focusOff'] = ((Get-PantheonProperty $Value 'focusOff') -eq $true)
        # (2026-12-19) Whether the four arcanes are counted as if each had just triggered (the tab's "Count the arcanes").
        $arcOn = Get-PantheonProperty $Value 'arcanesOn'
        $out['arcanesOn'] = ($arcOn -is [bool] -and $arcOn)
        return $out
    }
    if ($Bench -eq 'railjack') {
        $out = [ordered]@{}
        foreach ($g in @($script:PlexusGroups.Keys)) {
            $n = [int]$script:PlexusGroups[$g]
            $given = @(Get-PantheonProperty $Value $g)
            if ($given.Count -gt $n) { return (& $fail 'Too many mods for a part of the Plexus') }
            $list = @()
            for ($i = 0; $i -lt $n; $i++) {
                $m = if ($i -lt $given.Count) { $given[$i] } else { $null }
                if ($null -eq $m) { $list += $null; continue }
                $mId = [string](Get-PantheonProperty $m 'id')
                $mRank = Get-PantheonProperty $m 'rank'
                if ($mId -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}\z') { return (& $fail 'Bad mod id') }
                if (-not (Test-PantheonNumber $mRank $script:RankLow $script:RankHigh)) { return (& $fail 'Ranks are 0 to 30') }
                $list += [ordered]@{ id = $mId; rank = [int]$mRank }
            }
            $out[$g] = @($list)
        }
        # (2026-12-19) The ship under the Plexus, as picked on the tab ('' = as your ship has it): each part and the
        # reactor a House and Mk ("Zetki|Mk III"), each gun seat a gun's game id, the Gunnery Intrinsic's rank (0-10 or
        # none), the enemy shot at (its name) and its level (1-9999 or none). A bench kept before this has none.
        $shipIn = Get-PantheonProperty $Value 'ship'
        if ($null -ne $shipIn) {
            if ($shipIn -isnot [pscustomobject] -and $shipIn -isnot [System.Collections.IDictionary]) { return (& $fail 'The ship must be an object') }
            $ship = [ordered]@{}
            foreach ($k in 'shield', 'engines', 'plating', 'reactor') {
                $s = Get-PantheonProperty $shipIn $k
                if ($null -eq $s) { $s = '' }
                if ($s -isnot [string] -or ($s -ne '' -and $s -cnotmatch '^(Zetki|Vidar|Lavan|Sigma)\|Mk (I|II|III)\z')) { return (& $fail 'A part is a House and Mk') }
                $ship[$k] = $s
            }
            foreach ($k in 'pilot', 'ordnance', 'port', 'starboard') {
                $s = Get-PantheonProperty $shipIn $k
                if ($null -eq $s) { $s = '' }
                if ($s -isnot [string] -or ($s -ne '' -and $s -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}\z')) { return (& $fail 'Bad gun id') }
                $ship[$k] = $s
            }
            $gun = Get-PantheonProperty $shipIn 'gunnery'
            if ($gun -is [string] -and $gun -eq '') { $gun = $null }
            if ($null -ne $gun -and -not (Test-PantheonNumber $gun 0 10)) { return (& $fail 'The Gunnery rank is 0 to 10') }
            $ship['gunnery'] = $(if ($null -eq $gun) { $null } else { [int]$gun })
            $foe = Get-PantheonProperty $shipIn 'enemy'
            if ($null -eq $foe) { $foe = '' }
            if ($foe -isnot [string] -or $foe.Length -gt 80 -or $foe -match '[<>\x00-\x1f]') { return (& $fail 'Bad enemy name') }
            $ship['enemy'] = $foe
            $lvl = Get-PantheonProperty $shipIn 'level'
            if ($null -ne $lvl -and -not (Test-PantheonNumber $lvl 1 9999)) { return (& $fail 'The enemy level is 1 to 9999') }
            $ship['level'] = $(if ($null -eq $lvl) { $null } else { [int]$lvl })
            $out['ship'] = $ship
        }
        return $out
    }
    if ($Bench -eq 'focus') {
        # (Wave G [55], 2026-12-18) The Focus plans: per school the rank to reach for each way (0-3, the game's Level)
        # and the waybound ways to make universal, by name; and whether the plans are counted in the numbers.
        $out = [ordered]@{ plans = [ordered]@{}; count = ((Get-PantheonProperty $Value 'count') -eq $true) }
        $plans = Get-PantheonProperty $Value 'plans'
        foreach ($school in @(Get-PantheonVocabCodes -Kind 'focusSchool')) {
            $p = $(if ($null -ne $plans) { Get-PantheonProperty $plans $school } else { $null })
            if ($null -eq $p) { continue }
            $want = [ordered]@{}
            $given = Get-PantheonProperty $p 'want'
            if ($null -ne $given) {
                $wayNames = @($given.PSObject.Properties | ForEach-Object { $_.Name })
                if ($wayNames.Count -gt 20) { return (& $fail 'Twenty ways a school at most') }
                foreach ($wayName in $wayNames) {
                    if ($wayName.Length -lt 1 -or $wayName -notmatch $script:BenchNamePattern) { return (& $fail 'Way names are plain words of up to 60 characters') }
                    $wayRank = $given.$wayName
                    if (-not (Test-PantheonNumber $wayRank 0 3)) { return (& $fail 'Ranks are 0 to 3') }
                    $want[$wayName] = [int]$wayRank
                }
            }
            $unbind = @()
            foreach ($wayName in @(Get-PantheonProperty $p 'unbind')) {
                if ($null -eq $wayName) { continue }
                if ([string]$wayName -notmatch $script:BenchNamePattern -or $unbind.Count -ge 4) { return (& $fail 'Bad list of waybound ways') }
                $unbind += [string]$wayName
            }
            if ($want.Count -gt 0 -or $unbind.Count -gt 0) { $out.plans[$school] = [ordered]@{ want = $want; unbind = @($unbind) } }
        }
        return $out
    }
    return (& $fail 'Bad bench')
}

function Get-PantheonBenches {
    # Returns @{ operator; railjack }, each $null until it was kept once. A damaged file falls back to its .prev
    # copy, then to nothing.
    param($Settings)
    $path = Get-PantheonBenchesPath -Settings $Settings -Read
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $out = [ordered]@{ operator = $null; railjack = $null; focus = $null }
            foreach ($b in 'operator', 'railjack', 'focus') {
                $given = Get-PantheonProperty $data $b
                if ($null -ne $given) { $out[$b] = ConvertTo-PantheonBench -Bench $b -Value $given }
            }
            return $out
        } catch { continue }
    }
    return [ordered]@{ operator = $null; railjack = $null; focus = $null }
}

function Save-PantheonBench {
    # Keeps one bench, leaving the other as it was. Returns @{ ok; bench | error }.
    param($Settings, [string]$Bench, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonBench -Bench $Bench -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $all = Get-PantheonBenches -Settings $Settings
    $all[$Bench] = $clean
    $path = Get-PantheonBenchesPath -Settings $Settings
    $folder = Split-Path $path
    if (-not (Test-Path -LiteralPath $folder)) { [void](New-Item -ItemType Directory -Path $folder -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; savedAt = $NowMs; operator = $all.operator; railjack = $all.railjack; focus = $all.focus }) -Depth 10
    Write-PantheonBuildsFile -Path $path -Json $json
    return [ordered]@{ ok = $true; bench = $clean }
}

# ---------- Pantheon loadouts (plan 28, session s52) ----------
# loadouts.json in the config folder, by the rules of the build files. A loadout made in Pantheon: a name, a Focus
# school, and per slot of the loadout screen the player's own copy (its 24-hex arsenal id), or a game id for
# something not owned, with the config it uses.
$script:MaxLoadouts = 300
$script:LoadoutSlots = @('frame', 'primary', 'secondary', 'melee', 'exalted', 'exalted2', 'exalted3', 'parazon', 'companion', 'companionWeapon', 'companionClaws', 'archgun',
    'archwing', 'archwingGun', 'archwingMelee', 'necramech', 'necramechGun', 'necramechExalted', 'kdrive')
$script:FocusSchools = @('') + @(Get-PantheonVocabCodes -Kind 'focusSchool')

function Get-PantheonLoadoutsPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'loadouts.json') }

function ConvertTo-PantheonLoadout {
    # Checks one loadout and returns a clean copy, or $null with the reason in $script:LastBuildProblem.
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad loadout id') }
    $name = ([string](Get-PantheonProperty $Value 'name')).Trim()
    if ($name.Length -lt 1 -or $name.Length -gt 60) { return (& $fail 'Loadout names are 1 to 60 characters') }
    if ($name -match '[<>]') { return (& $fail 'Loadout names cannot hold < or >') }
    $focus = [string](Get-PantheonProperty $Value 'focus')
    if ($script:FocusSchools -notcontains $focus) { return (& $fail 'Bad Focus school') }
    $given = Get-PantheonProperty $Value 'slots'
    $slots = [ordered]@{}
    foreach ($slot in $script:LoadoutSlots) {
        $s = $(if ($null -ne $given) { Get-PantheonProperty $given $slot } else { $null })
        if ($null -eq $s) { continue }
        $itemId = [string](Get-PantheonProperty $s 'itemId'); $type = [string](Get-PantheonProperty $s 'type'); $config = Get-PantheonProperty $s 'config'
        if ($itemId -and $itemId -notmatch '^[0-9a-f]{24}$') { return (& $fail 'Bad item id') }
        if ($type -and $type -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { return (& $fail 'Bad game id') }
        if (-not $itemId -and -not $type) { continue }
        if ($null -ne $config -and -not (Test-PantheonNumber $config 0 11)) { return (& $fail 'Configs are 0 to 11') }
        $slots[$slot] = [ordered]@{ itemId = $itemId; type = $type; config = $(if ($null -ne $config) { [int]$config } else { $null }) }
    }
    if ($slots.Count -eq 0) { return (& $fail 'A loadout needs something in a slot') }
    $savedAt = Get-PantheonProperty $Value 'savedAt'
    return [ordered]@{ id = $id; name = $name; focus = $focus; slots = $slots; savedAt = $(if (Test-PantheonNumber $savedAt 0 9999999999999) { [long]$savedAt } else { [long]0 }) }
}

function Get-PantheonLoadouts {
    param($Settings)
    $path = Get-PantheonLoadoutsPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $list = @()
            foreach ($b in @($data.loadouts)) { $clean = ConvertTo-PantheonLoadout -Value $b; if ($clean) { $list += $clean } }
            return @($list | Sort-Object -Property @{ Expression = { $_.savedAt }; Descending = $true })
        } catch { continue }
    }
    return @()
}

function Save-PantheonLoadoutList {
    param($Settings, $Loadouts)
    $path = Get-PantheonLoadoutsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; loadouts = @($Loadouts) }) -Depth 10
    Write-PantheonBuildsFile -Path $path -Json $json
}

function Save-PantheonLoadout {
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonLoadout -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $clean.savedAt = $NowMs
    $list = @(Get-PantheonLoadouts -Settings $Settings | Where-Object { $_.id -ne $clean.id })
    if ($list.Count -ge $script:MaxLoadouts) { return [ordered]@{ ok = $false; error = "At most $($script:MaxLoadouts) Pantheon loadouts" } }
    Save-PantheonLoadoutList -Settings $Settings -Loadouts (@($clean) + $list)
    return [ordered]@{ ok = $true; loadout = $clean }
}

function Remove-PantheonLoadout {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonLoadouts -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonLoadoutList -Settings $Settings -Loadouts $rest
    return $true
}

# ---------- Kata calibration checks (feature D3) ----------
# %APPDATA%\Pantheon\checks.json: what Pantheon expected on the arsenal screen and what the player typed from the
# game, per stat. Same rules as builds: every field checked and copied, atomic write with a .prev copy.
$script:MaxChecks = 1000
$script:CheckKeys = @('damage', 'damage2', 'damage3', 'damage4', 'critChance', 'critMultiplier', 'statusChance', 'fireRate', 'multishot', 'magazine', 'reload', 'heavyDamage', 'punchThrough')

function Get-PantheonChecksPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'checks.json') }

function ConvertTo-PantheonCheck {
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad check id') }
    $weapon = [string](Get-PantheonProperty $Value 'weapon')
    if ($weapon -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$' -and $weapon -cnotmatch $script:ModularIdPattern) { return (& $fail 'Bad weapon id') }
    $label = ([string](Get-PantheonProperty $Value 'label')).Trim()
    if ($label.Length -gt 80) { return (& $fail 'Labels are at most 80 characters') }
    $gameBuild = [string](Get-PantheonProperty $Value 'gameBuild')
    if ($gameBuild.Length -gt 80 -or $gameBuild -match '[^\w./ -]') { return (& $fail 'Bad game build') }
    $rowsIn = @(Get-PantheonProperty $Value 'rows' | Where-Object { $null -ne $_ })
    if ($rowsIn.Count -lt 1 -or $rowsIn.Count -gt $script:CheckKeys.Count) { return (& $fail 'A check has 1 to 13 numbers') }
    $rows = @()
    $seen = @{}
    foreach ($r in $rowsIn) {
        $key = [string](Get-PantheonProperty $r 'key')
        $expected = Get-PantheonProperty $r 'expected'
        $typed = Get-PantheonProperty $r 'typed'
        if ($script:CheckKeys -notcontains $key -or $seen.ContainsKey($key)) { return (& $fail 'Unknown or repeated stat') }
        $seen[$key] = $true
        if (-not (Test-PantheonNumber $expected -1e12 1e12) -or -not (Test-PantheonNumber $typed -1e12 1e12)) { return (& $fail 'Numbers only') }
        $rows += [ordered]@{ key = $key; expected = [double]$expected; typed = [double]$typed }
    }
    $at = Get-PantheonProperty $Value 'at'
    if (-not (Test-PantheonNumber $at 0 9e15)) { $at = 0 }
    # The build that was checked (optional; checks saved before 2026-11-23 have none): checked like a saved build.
    # With it a check can be worked out again after the calculation changes, without the game.
    $cleanBuild = $null
    $buildIn = Get-PantheonProperty $Value 'build'
    if ($null -ne $buildIn) {
        $cleanBuild = ConvertTo-PantheonBuild -Value $buildIn
        if (-not $cleanBuild) { $why = $script:LastBuildProblem; return (& $fail ('The check''s build: ' + $why)) }
        if ($cleanBuild.weapon -ne $weapon) { return (& $fail 'The check''s build is for another weapon') }
    }
    # What was not in the numbers: the Warframe equipped, the config, where the numbers came from.
    $ctxIn = Get-PantheonProperty $Value 'context'
    $ctx = [ordered]@{ frame = ''; config = ''; screen = ''; snapshot = ''; source = ''; mode = 0; reader = ''; frameConfig = ''; frameAura = ''; frameArcanes = @(); frameShards = @() }
    if ($null -ne $ctxIn) {
        foreach ($k in 'frame', 'config', 'frameConfig', 'frameAura') { $v = ([string](Get-PantheonProperty $ctxIn $k)).Trim(); if ($v.Length -gt 60 -or $v -match '[^\w .,''()&+/-]') { return (& $fail "Bad $k") }; $ctx[$k] = $v }
        # The equipped Warframe's arcanes (two at most) and Archon shards (five at most), as short lines of text.
        foreach ($pair in @(@('frameArcanes', 2, 60), @('frameShards', 5, 80))) {
            $listIn = @(Get-PantheonProperty $ctxIn $pair[0] | Where-Object { $null -ne $_ })
            if ($listIn.Count -gt $pair[1]) { return (& $fail ("Too many in " + $pair[0])) }
            $clean = @(); foreach ($it in $listIn) { $v = ([string]$it).Trim(); if (-not $v -or $v.Length -gt $pair[2] -or $v -match '[^\w .,''()&+/:%-]') { return (& $fail ("Bad " + $pair[0])) }; $clean += $v }
            $ctx[$pair[0]] = [object[]]$clean
        }
        $v = [string](Get-PantheonProperty $ctxIn 'screen'); if (@('', 'arsenal', 'upgrade') -notcontains $v) { return (& $fail 'Unknown screen') }; $ctx.screen = $v
        $v = [string](Get-PantheonProperty $ctxIn 'source'); if (@('', 'typed', 'picture') -notcontains $v) { return (& $fail 'Unknown source') }; $ctx.source = $v
        $v = [string](Get-PantheonProperty $ctxIn 'snapshot'); if ($v -and $v -notmatch '^\d{6,16}$') { return (& $fail 'Bad snapshot id') }; $ctx.snapshot = $v
        $v = [string](Get-PantheonProperty $ctxIn 'reader'); if ($v.Length -gt 40 -or $v -match '[^\w.+ -]') { return (& $fail 'Bad reader version') }; $ctx.reader = $v
        $v = Get-PantheonProperty $ctxIn 'mode'; if ($null -eq $v) { $v = 0 }; if (-not (Test-PantheonNumber $v 0 20)) { return (& $fail 'Fire mode is 0 to 20') }; $ctx.mode = [int]$v
    }
    $tagsIn = @(Get-PantheonProperty $Value 'tags' | Where-Object { $null -ne $_ })
    if ($tagsIn.Count -gt 24) { return (& $fail 'At most 24 tags') }
    $tags = @()
    foreach ($tg in $tagsIn) { $tv = [string]$tg; if ($tv -cnotmatch '^[a-z0-9][a-z0-9 :+._''-]{0,39}$') { return (& $fail 'Bad tag') }; if ($tags -notcontains $tv) { $tags += $tv } }
    $recipe = ([string](Get-PantheonProperty $Value 'recipe')).Trim()
    if ($recipe.Length -gt 300 -or $recipe -match '[\x00-\x1f<>]') { return (& $fail 'Bad retake recipe') }
    return [pscustomobject][ordered]@{ id = $id; weapon = $weapon; label = $label; gameBuild = $gameBuild; rows = $rows; at = [long]$at
        build = $cleanBuild; context = $ctx; tags = [object[]]$tags; recipe = $recipe }
}

function Get-PantheonChecks {
    param($Settings)
    $path = Get-PantheonChecksPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $list = @()
            foreach ($c in @($data.checks)) { $clean = ConvertTo-PantheonCheck -Value $c; if ($clean) { $list += $clean } }
            return @($list | Sort-Object -Property @{ Expression = { $_.at }; Descending = $true })
        } catch { continue }
    }
    return @()
}

function Save-PantheonCheckList {
    param($Settings, $Checks)
    $path = Get-PantheonChecksPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; checks = @($Checks) }) -Depth 10
    Write-PantheonBuildsFile -Path $path -Json $json
}

function Save-PantheonCheck {
    # Adds a check (newest first; the oldest go once there are 1,000). Returns @{ ok; check | error }.
    param($Settings, $Value, [long]$NowMs)
    $clean = ConvertTo-PantheonCheck -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
    $clean.at = $NowMs
    $list = @(@($clean) + @(Get-PantheonChecks -Settings $Settings | Where-Object { $_.id -ne $clean.id }))
    if ($list.Count -gt $script:MaxChecks) { $list = $list[0..($script:MaxChecks - 1)] }
    Save-PantheonCheckList -Settings $Settings -Checks $list
    return [ordered]@{ ok = $true; check = $clean }
}

function Remove-PantheonCheck {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonChecks -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonCheckList -Settings $Settings -Checks $rest
    return $true
}

# ---------- Thoth's ledger: the learning set behind build grades ----------
# %APPDATA%\Pantheon\samples.json: builds (the same shape as saved builds), their measured numbers and the owner's
# grade. Every field is checked and copied; 5,000 samples at most (the oldest unrated go first).
$script:MaxSamples = 5000
$script:Grades = @('', 'S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F')
$script:SampleSources = @('equipped', 'build', 'manual')
$script:WeaponClasses = @('', 'Rifle', 'Shotgun', 'Bow', 'Sniper', 'Pistol', 'Melee', 'Archgun')
$script:MetricPattern = '^(burstDps|sustainedDps|modGain|critChance|critMultiplier|statusChance|avgCrit|filledSlots|findingsBad|findingsWarn|benchMean|bench_(grineer|corpus|infested|orokin)_(50|sp100))$'

function Get-PantheonSamplesPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'samples.json') }

function ConvertTo-PantheonSample {
    param($Value)
    $script:LastBuildProblem = $null
    $fail = { param($why) $script:LastBuildProblem = $why; return $null }
    $id = [string](Get-PantheonProperty $Value 'id')
    if ($id -notmatch '^[a-z0-9]{8,32}$') { return (& $fail 'Bad sample id') }
    $source = [string](Get-PantheonProperty $Value 'source')
    if ($script:SampleSources -notcontains $source) { return (& $fail 'Unknown sample source') }
    $grade = [string](Get-PantheonProperty $Value 'grade')
    if ($script:Grades -cnotcontains $grade) { return (& $fail 'Grades are S+ to F') }
    $class = [string](Get-PantheonProperty $Value 'weaponClass')
    if ($script:WeaponClasses -notcontains $class) { return (& $fail 'Unknown weapon class') }
    $build = ConvertTo-PantheonBuild -Value (Get-PantheonProperty $Value 'build')
    if (-not $build) { return (& $fail ('Build: ' + $script:LastBuildProblem)) }
    $metricsIn = Get-PantheonProperty $Value 'metrics'
    $metrics = [ordered]@{}
    if ($null -ne $metricsIn) {
        $props = @()
        if ($metricsIn -is [System.Collections.IDictionary]) { $props = @($metricsIn.Keys | ForEach-Object { [pscustomobject]@{ Name = $_; Value = $metricsIn[$_] } }) }
        elseif ($metricsIn -is [pscustomobject]) { $props = @($metricsIn.PSObject.Properties) }
        if ($props.Count -gt 40) { return (& $fail 'Too many metrics') }
        foreach ($p in $props) {
            if ([string]$p.Name -notmatch $script:MetricPattern) { return (& $fail ('Unknown metric ' + $p.Name)) }
            if (-not (Test-PantheonNumber $p.Value -1e15 1e15)) { return (& $fail 'Metrics are numbers') }
            $metrics[[string]$p.Name] = [double]$p.Value
        }
    }
    $at = Get-PantheonProperty $Value 'at'; if (-not (Test-PantheonNumber $at 0 9e15)) { $at = 0 }
    $gradedAt = Get-PantheonProperty $Value 'gradedAt'; if (-not (Test-PantheonNumber $gradedAt 0 9e15)) { $gradedAt = 0 }
    return [pscustomobject][ordered]@{ id = $id; source = $source; weapon = $build.weapon; weaponClass = $class; label = $build.name; build = $build; metrics = $metrics; grade = $grade; gradedAt = [long]$gradedAt; at = [long]$at }
}

# The checked list is kept in memory while samples.json is unchanged (same size and write time): with a
# thousand builds, re-checking every field on each request took seconds.
$script:SampleCache = $null

function Get-PantheonSampleStamp {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return '' }
    $i = Get-Item -LiteralPath $Path
    return [string]$i.Length + ':' + [string]$i.LastWriteTimeUtc.Ticks
}

function Get-PantheonSamples {
    param($Settings)
    $path = Get-PantheonSamplesPath -Settings $Settings
    $stamp = $path + '|' + (Get-PantheonSampleStamp -Path $path)
    if ($script:SampleCache -and $script:SampleCache.stamp -eq $stamp) { return @($script:SampleCache.list) }
    # The kept list is of another version of the file: let go, so Get-PantheonSamplesJson never answers with its text
    # (nor writes this reading's text into it) when what is read now is not kept.
    $script:SampleCache = $null
    foreach ($candidate in @($path, ($path + '.prev'))) {
        $text = Read-PantheonBuildsText -Path $candidate -Main $path
        if ($null -eq $text) { continue }
        try {
            $data = $text | ConvertFrom-Json
            $list = New-Object System.Collections.ArrayList
            foreach ($s in @($data.samples)) { $clean = ConvertTo-PantheonSample -Value $s; if ($clean) { [void]$list.Add($clean) } }
            # (after 0.1.92) a .prev given for a refused file is not kept for the file's stamp: read again next time
            if (-not $script:BuildsRefused.ContainsKey((Split-Path -Leaf $path))) { $script:SampleCache = @{ stamp = $stamp; list = @($list); json = $null } }
            return @($list)
        } catch { continue }
    }
    return @()
}

function Get-PantheonSamplesJson {
    # The GET /api/samples answer, built once per version of the file.
    param($Settings)
    $list = @(Get-PantheonSamples -Settings $Settings)
    if ($script:SampleCache -and $null -ne $script:SampleCache.json) { return $script:SampleCache.json }
    $json = ConvertTo-Json -InputObject ([ordered]@{ samples = $list }) -Depth 10 -Compress
    if ($script:SampleCache) { $script:SampleCache.json = $json }
    return $json
}

function Save-PantheonSampleList {
    param($Settings, $Samples)
    $path = Get-PantheonSamplesPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; samples = @($Samples) }) -Depth 10 -Compress
    # Let go before the write: a grade is set on the kept list's own entries, so a refused write ("Nothing was changed")
    # would leave the unsaved grade in the kept list, shown and then saved with the next change.
    $script:SampleCache = $null
    Write-PantheonBuildsFile -Path $path -Json $json
    $script:SampleCache = @{ stamp = $path + '|' + (Get-PantheonSampleStamp -Path $path); list = @($Samples); json = $null }
}

function Save-PantheonSamples {
    # Adds or replaces samples by id (a re-measured build keeps the grade it already had unless a grade is sent).
    param($Settings, $Values, [long]$NowMs)
    $incoming = @($Values)
    if ($incoming.Count -lt 1 -or $incoming.Count -gt 100) { return [ordered]@{ ok = $false; error = 'Send 1 to 100 samples' } }
    $byId = [ordered]@{}
    foreach ($s in @(Get-PantheonSamples -Settings $Settings)) { $byId[$s.id] = $s }
    $saved = 0
    foreach ($v in $incoming) {
        $clean = ConvertTo-PantheonSample -Value $v
        if (-not $clean) { return [ordered]@{ ok = $false; error = $script:LastBuildProblem } }
        $clean.at = $NowMs
        if ($byId.Contains($clean.id) -and -not $clean.grade) { $clean.grade = $byId[$clean.id].grade; $clean.gradedAt = $byId[$clean.id].gradedAt }
        if ($clean.grade -and -not $clean.gradedAt) { $clean.gradedAt = $NowMs }
        $byId[$clean.id] = $clean
        $saved++
    }
    $list = @($byId.Values)
    if ($list.Count -gt $script:MaxSamples) {
        $ungraded = @($list | Where-Object { -not $_.grade } | Sort-Object -Property at)
        $drop = @{}
        foreach ($u in $ungraded[0..([Math]::Min($ungraded.Count, $list.Count - $script:MaxSamples) - 1)]) { $drop[$u.id] = $true }
        $list = @($list | Where-Object { -not $drop.ContainsKey($_.id) })
        if ($list.Count -gt $script:MaxSamples) { return [ordered]@{ ok = $false; error = "At most $($script:MaxSamples) rated samples" } }
    }
    Save-PantheonSampleList -Settings $Settings -Samples $list
    return [ordered]@{ ok = $true; saved = $saved; total = $list.Count }
}

function Set-PantheonSampleGrade {
    param($Settings, [string]$Id, [string]$Grade, [long]$NowMs)
    if ($script:Grades -cnotcontains $Grade) { return [ordered]@{ ok = $false; error = 'Grades are S+ to F' } }
    $all = @(Get-PantheonSamples -Settings $Settings)
    $hit = $all | Where-Object { $_.id -eq $Id } | Select-Object -First 1
    if (-not $hit) { return [ordered]@{ ok = $false; error = 'No such sample'; missing = $true } }
    $hit.grade = $Grade; $hit.gradedAt = $(if ($Grade) { $NowMs } else { 0 })
    Save-PantheonSampleList -Settings $Settings -Samples $all
    return [ordered]@{ ok = $true }
}

function Remove-PantheonSample {
    param($Settings, [string]$Id)
    $all = @(Get-PantheonSamples -Settings $Settings)
    $rest = @($all | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq $all.Count) { return $false }
    Save-PantheonSampleList -Settings $Settings -Samples $rest
    return $true
}

Export-ModuleMember -Function Get-PantheonBuilds, Save-PantheonBuild, Remove-PantheonBuild, ConvertTo-PantheonBuild, ConvertTo-PantheonPolarity,
    Get-PantheonFrameBuilds, Save-PantheonFrameBuild, Remove-PantheonFrameBuild, ConvertTo-PantheonFrameBuild,
    Get-PantheonGearBuilds, Save-PantheonGearBuild, Remove-PantheonGearBuild, ConvertTo-PantheonGearBuild,
    Get-PantheonBenches, Save-PantheonBench, ConvertTo-PantheonBench,
    Get-PantheonLoadouts, Save-PantheonLoadout, Remove-PantheonLoadout, ConvertTo-PantheonLoadout, Get-PantheonChecks, Save-PantheonCheck, Remove-PantheonCheck,
    Get-PantheonSamples, Get-PantheonSamplesJson, Save-PantheonSamples, Set-PantheonSampleGrade, Remove-PantheonSample
