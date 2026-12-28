# Pantheon live companion, phase C1 (plan 46, s59; Windows PowerShell 5.1).
# Follows EE.log while the game writes it: every half second the new bytes since the last look are read (the game
# holds the file open; it is opened read-only with ReadWrite sharing, as everywhere in Pantheon) and each new line
# updates a live state: the activity (mission or hub), squad size, the objective's progress, the fissure, the
# persistent enemies (Acolytes, the Hokra Brothers), Black Rain, the screens the game opens, and a timeline of
# events. Nothing is written to disk here: the 30-second full read (Pantheon.EeLog.psm1) stays the record keeper.
# Never reads the game's memory, never touches the game.
Set-StrictMode -Off

Import-Module (Join-Path $PSScriptRoot 'Pantheon.Vocab.psm1')   # (normalise, 2026-12-19) the shared vocabulary (app/data/vocab.json)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed
Import-Module (Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1') -DisableNameChecking   # (s59) the trade and purchase readers, shared with the saved sessions
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Time.psm1')   # (normalise A, 2026-12-19) the shared days and resets (as app/js/engine/time.js)

$script:LiveMaxEvents = 200
$script:LiveTradeTextMax = 400000   # the trade and shop lines kept for this game session, at most this many characters
$script:LiveChunkBytes = 1048576   # at most 1 MB per look, so a long log read the first time does not hold the helper up
# (2026-12-19, the look waits) The lines read are fed in slices of this many; between two, a request waiting (the
# listener has one, Pantheon.Arrival in helper\PantheonClock.cs) stops the look and the rest is read again next time.
$script:LiveSliceLines = 250
$script:ArrivalType = $null
$script:WaitingProbe = $null

function Test-PantheonRequestWaiting {
    # Whether the helper's listener holds a request not taken yet (false where the helper's clock is not loaded).
    if ($script:WaitingProbe) { return [bool](& $script:WaitingProbe) }   # (the suite's: a request said to wait)
    if (-not $script:ArrivalType) { $script:ArrivalType = 'Pantheon.Arrival' -as [type]; if (-not $script:ArrivalType) { return $false } }
    return [bool]$script:ArrivalType::Waiting
}

# (2026-12-14, the owner's Fornax Informer notebook, The Fornax Informer at the Fonties) Each Fornax hub's clues are one
# mystery; the notebook ticks how many are found. A clue's log number ("Dialogue: Boolean Rustgarden9") names which one.
$script:LiveFornaxMysteries = [ordered]@{
    Lastbloom = @{ name = 'Scandal at the Lastbloom'; hub = 'Lastbloom Lounge'; size = 10 }
    Manifold = @{ name = "The Haulers' Debt"; hub = 'Manifold 90-BF'; size = 10 }
    Rustgarden = @{ name = 'The First Block'; hub = 'Elder Rustgarden'; size = 9 }
}

function Get-PantheonLiveClues {
    # The clues found, per mystery, as plain values (for the view and the saved file).
    param($Live)
    $out = @()
    foreach ($k in $script:LiveFornaxMysteries.Keys) {
        $my = $script:LiveFornaxMysteries[$k]
        $nums = @(); if ($Live.clues -and $Live.clues.ContainsKey($k)) { $nums = @($Live.clues[$k] | Sort-Object { [int]$_ }) }
        $out += [ordered]@{ key = $k; name = $my.name; hub = $my.hub; size = $my.size; found = $nums.Count; numbers = @($nums | ForEach-Object { [int]$_ }) }
    }
    return ,$out
}

function Merge-PantheonLiveClues {
    # Adds clues (a hashtable key -> numbers) to what is known; true when anything was new.
    param($Live, $Found)
    if (-not $Live.clues) { $Live.clues = @{} }
    $new = $false
    foreach ($k in @($Found.Keys)) {
        if (-not $script:LiveFornaxMysteries.Contains([string]$k)) { continue }
        if (-not $Live.clues.ContainsKey($k)) { $Live.clues[$k] = New-Object System.Collections.ArrayList }
        foreach ($n in @($Found[$k])) { if (-not ($Live.clues[$k] -contains [int]$n)) { [void]$Live.clues[$k].Add([int]$n); $new = $true } }
    }
    return $new
}

function New-PantheonLiveState {
    param([string]$Path)
    $live = @{
        path = $Path; offset = [long]0; carry = ''; checkedAt = [long]0; panelLookAt = [long]0; squadLookAt = [long]0; portauLookAt = [long]0; fileLength = [long]0; lastWriteMs = [long]0
        logStartMs = [long]0; build = $null; lastLineMs = [long]0
        stoppedForRequest = [long]0   # (2026-12-19, the look waits) reads stopped for a request (Update-PantheonLiveFile)
        headN = 0; headHash = ''; newLogs = 0   # (2026-12-19) the log's first bytes (up to 4 KB) and their hash: a new log is told by them
        activity = $null; previous = $null; events = New-Object System.Collections.ArrayList; nextEventId = 1; lastStepKey = $null; lastStepAt = [long]0
        screen = $null; pendingRelics = New-Object System.Collections.ArrayList; self = $null
        relicEvent = $null; openEvent = $null   # the last 'Relic chosen' and 'Relic closed' events, for the lines just after them
        # (2026-12-11) The Esc menu, open from its command until the game hands the controls back (input 'Warframe'), and
        # the last screen that can change the inventory, @{ name; at } (warframe-eelog-menus: checked in the game).
        escMenuAt = [long]0; inputSet = $null; inventoryScreen = $null
        pomAt = [long]0; pomLeftAt = [long]0   # (2026-12-25) since when the ship's 1999 computer is open (Unix ms; 0: it is not), and when it was closed
        caughtUpAt = [long]0   # (2026-12-12) when this helper first had the log read up to now
        clues = @{}; cluesDirty = $false; cluesLoaded = $false   # (2026-12-14) Fornax clues found, saved per account by the helper
        # (s59) Trades with players and purchases from vendors this game session: the lines that tell them are kept
        # (in memory only) and read with the saved sessions' readers after each batch of lines.
        tradeText = New-Object System.Text.StringBuilder; tradeOpen = $false; tradeDirty = $false
        trades = @(); purchases = @()
        portau = $null   # (s59) the Portau game being played, or the last one
        # (2026-12-12, the owner's EE.log watcher, dev only) When set, every whole line read is kept here for the watcher
        # (Pantheon.LogWatch.psm1), which takes them after each look.
        watchBuffer = $null
    }
    return $live
}

function Get-PantheonLiveNowMs { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function ConvertTo-PantheonLiveMs {
    # A log line's seconds since the game started, as unix milliseconds (0 when the log's start is not known yet).
    param($Live, [double]$Seconds)
    if (-not $Live.logStartMs) { return [long]0 }
    return [long]($Live.logStartMs + [math]::Round($Seconds * 1000))
}

# ---------- A mission's events for the map (2026-12-25) ----------
# The owner: "an option to show event data correlated to where the player is on the map", "Based on the mission type". The
# mission's own list (activity.events in the view), beside the feed: { at: Unix ms by the log's clock; kind: one of the
# codes below; text: up to 60 characters; pos: [x, y, z], only when the log gives the event's own place }. Which ones there
# are follows from the mission: the objective lines are written only by that mission type's scripts. No player is named.
#   objective  a step of the objective            wave      a round, wave, rotation or stage
#   defence    something attacked, held or lost   capture   a target caught
#   boss       a boss, an Acolyte, a Demolyst     pickup    something found or picked up
#   reward     a relic round or its reward        down      you or a squad mate downed or killed
#   revived    one of them up again               beacon    a teleport beacon, or a jump by one
#   other      all else worth a sign
# (2026-12-25, the owner: "ups and downs need to be differentiated between companions and players") A down or revived event
# also says who, in the field of that name: you, mate (a squad mate), companion, or unknown (the line can't tell). A
# companion's has owner too, you or mate, when the log ties it to a player.
# (2026-12-27) An event may also say what it is for the map's icons: mark, step and n ($script:LiveMapMarks below), who did it
# (you or mate, where the log names the player), and boss: own (the mission's) or roaming.
$script:LiveMapEventMax = 200
$script:LiveMapKinds = @{ objective = 'objective'; boss = 'boss'; relic = 'reward'; fissure = 'reward'; extra = 'pickup'; pickup = 'pickup'; gear = 'pickup'; challenge = 'other'; alert = 'other'; rain = 'other'; squad = 'squad' }
# (2026-12-27, the owner's list for the mission map: defense targets, kill zones, bosses, escorts, capsules, caches, beacons...)
# What an event of the map is about, by its own words: the first that fits. mark = the id in the shared list of map events (the
# map's icons), step = start, end, lost or once: a mark that starts stays on the map until its end. n = which of several.
$script:LiveTownOf = @{ 'Cetus' = 'Plains of Eidolon'; 'Fortuna' = 'Orb Vallis'; 'Necralisk' = 'Cambion Drift' }
$script:LiveMapMarks = @(
    # --- Bosses
    @{ rx = '^The twins: the fight begins|: the fight begins$|^Fight |^The Orowyrm fight began|^Alad V|^The Archon arrives'; mark = 'boss-fight'; step = 'start' }
    @{ rx = '^The twins defeated|: beaten$| is beaten$| defeated$|^The Orowyrm is defeated|^Profit-Taker destroyed|the fight is won$'; mark = 'boss-fight'; step = 'end' }
    @{ rx = '^The twins |^The Fragmented: phase|^The Archon fled|chase the Archon$|^Profit-Taker: |^The Archon''s arena'; mark = 'boss-fight'; step = 'once' }
    @{ rx = '^All locks are cleared'; mark = 'medusalyst-lock'; step = 'end' }
    @{ rx = '^All three control relays charged'; mark = 'thumper-relay'; step = 'end' }
    @{ rx = '^Helmet placed: (?<n>\d+)|^Deacon killed: (?<n>\d+)|^A Deacon stands here'; mark = 'archon-gateway'; step = 'once' }
    @{ rx = '^Barricade destroyed \((?<n>\d+)'; mark = 'blockade'; step = 'end' }
    @{ rx = '^Void Angel spawned'; mark = 'void-angel'; step = 'start' }
    @{ rx = '^Void Angel killed'; mark = 'void-angel'; step = 'end' }
    @{ rx = '^Thrax spawned|^Round over: the Thrax are coming'; mark = 'thrax'; step = 'once' }
    @{ rx = '^Doppelganger spawned'; mark = 'whisper'; step = 'start' }
    @{ rx = '^Doppelganger killed'; mark = 'whisper'; step = 'end' }
    @{ rx = '^Enemy Necramech'; mark = 'rogue-necramech'; step = 'once' }
    @{ rx = '^An Aristocrat Treasurer'; mark = 'treasurer'; step = 'start' }
    @{ rx = '^A Kuva Larvling'; mark = 'adversary'; step = 'once' }
    @{ rx = '\b(Lich|Sister|Coda)\b.* is here'; mark = 'adversary'; step = 'start' }
    @{ rx = '\b(Lich|Sister|Coda) (got away|was beaten)'; mark = 'adversary'; step = 'end' }
    @{ rx = 'death squad is here'; mark = 'assassin'; step = 'once' }
    @{ rx = '^The enemy took (?<n>\w)'; mark = 'tower'; step = 'lost' }
    @{ rx = '^The squad took (?<n>\w)'; mark = 'tower'; step = 'start' }
    # --- What is defended or escorted
    @{ rx = '^Wave \d+ done|^The defense is done'; mark = 'defense-target'; step = 'end' }
    @{ rx = '^Wave \d+'; mark = 'defense-target'; step = 'start' }
    @{ rx = '^The defense target was lost'; mark = 'defense-target'; step = 'lost' }
    @{ rx = '^The defense target is down'; mark = 'defense-target'; step = 'once' }
    @{ rx = '^The defense targets moved'; mark = 'mirror-side'; step = 'once' }
    @{ rx = '^Terminal (?<n>\d+) of \d+ started'; mark = 'md-terminal'; step = 'start' }
    @{ rx = '^Terminal (?<n>\d+) of \d+ done'; mark = 'md-terminal'; step = 'end' }
    @{ rx = '^The data terminal was destroyed'; mark = 'md-terminal'; step = 'lost' }
    @{ rx = '^The engineer stopped: defend it \(point (?<n>\d+)'; mark = 'md-terminal'; step = 'start' }
    @{ rx = '^Point (?<n>\d+) defended'; mark = 'md-terminal'; step = 'end' }
    @{ rx = '^The engineer moves on'; mark = 'escort'; step = 'start' }
    @{ rx = '^Engineer Defense complete|^Convoy \d+ delivered'; mark = 'escort'; step = 'end' }
    @{ rx = '^The convoy is out of fuel'; mark = 'convoy-event'; step = 'start' }
    @{ rx = '^The convoy moves again'; mark = 'convoy-event'; step = 'end' }
    @{ rx = '^Excavator (?<n>\d+) set down'; mark = 'excavator'; step = 'start' }
    @{ rx = '^Excavator out of power'; mark = 'excavator'; step = 'once' }
    @{ rx = '^Dig done'; mark = 'excavator'; step = 'end' }
    @{ rx = '^Excavator lost'; mark = 'excavator'; step = 'lost' }
    @{ rx = '^Conduit started'; mark = 'conduit'; step = 'start' }
    @{ rx = '^Conduit done'; mark = 'conduit'; step = 'end' }
    @{ rx = '^Conduit lost'; mark = 'conduit'; step = 'lost' }
    @{ rx = '^A Demolyst is out'; mark = 'demolisher'; step = 'start' }
    @{ rx = '^Demolyst killed'; mark = 'demolisher'; step = 'end' }
    @{ rx = '^A Demolyst reached conduit (?<n>\w)'; mark = 'demolisher'; step = 'once' }
    @{ rx = '^Exodamper (?<n>\w) is under attack'; mark = 'exodamper'; step = 'start' }
    @{ rx = '^Exodamper (?<n>\w) held'; mark = 'exodamper'; step = 'end' }
    @{ rx = '^An exolizer turned corrupt'; mark = 'exolizer'; step = 'start' }
    @{ rx = '^An exolizer cleansed'; mark = 'exolizer'; step = 'end' }
    @{ rx = '^A void fracture opened'; mark = 'rupture'; step = 'start' }
    @{ rx = '^Fracture closed \((?<n>\d+)'; mark = 'rupture'; step = 'end' }
    # --- Netracells
    @{ rx = '^Keyglyph (?<n>\d) of'; mark = 'keyglyph'; step = 'once' }
    @{ rx = '^Search terminal (?<n>\d) of'; mark = 'search-terminal'; step = 'once' }
    @{ rx = '^Netracell started'; mark = 'kill-zone'; step = 'start' }
    # (2026-12-28, one Netracell) The place the log gives is the drones', in the pauses; the kill zone's own is never written.
    @{ rx = '^Drone phase'; mark = 'netracell-drones'; step = 'start' }
    @{ rx = '^Drones done'; mark = 'netracell-drones'; step = 'end' }
    @{ rx = '^Vault open: search the Netracell'; mark = 'kill-zone'; step = 'end' }
    # --- Spy
    @{ rx = '^Vault (?<n>[A-Z]) alarm!'; mark = 'vault'; step = 'start' }
    @{ rx = '^Vault (?<n>[A-Z]) cracked'; mark = 'vault'; step = 'end' }
    @{ rx = '^Vault (?<n>[A-Z]) (failed|lost)'; mark = 'vault'; step = 'lost' }
    @{ rx = '^The Joker told the vault code'; mark = 'vault-jester'; step = 'once' }
    @{ rx = 'pressed a code console \((?<n>\d)'; mark = 'vault-code'; step = 'once' }
    @{ rx = 'hacked a console$|^Alarm panel hacked'; mark = 'console'; step = 'once' }
    # --- Survival and the rest (a capsule or a key nobody takes, and the rain, have no line for their end: once)
    @{ rx = '^A life support capsule has landed'; mark = 'life-support'; step = 'once' }
    @{ rx = '^Life support capsule used'; mark = 'life-support'; step = 'once' }
    @{ rx = '^Bypass key dropped'; mark = 'bypass'; step = 'once' }
    @{ rx = 'picked up a Security Bypass$|^Security Bypass picked up'; mark = 'bypass'; step = 'once' }
    @{ rx = ' used a Security Bypass'; mark = 'bypass'; step = 'once' }
    @{ rx = '^A Hell-Scrub is about to be overtaken'; mark = 'scrubber'; step = 'start' }
    @{ rx = '^Hell-Scrub overtaken'; mark = 'scrubber'; step = 'lost' }
    @{ rx = '^Stage (?<n>\d+) begins'; mark = 'bounty-stage'; step = 'start' }
    @{ rx = '^Stage (?<n>\d+) done'; mark = 'bounty-stage'; step = 'end' }
    @{ rx = '^Stage (?<n>\d+) failed'; mark = 'bounty-stage'; step = 'lost' }
    @{ rx = '^Drone hacked'; mark = 'escort'; step = 'start' }
    @{ rx = '^Drone delivered'; mark = 'escort'; step = 'end' }
    @{ rx = '^Hidden cache opened'; mark = 'resource-cache'; step = 'once' }
    @{ rx = '^A rocket launcher was dropped'; mark = 'rocket-launcher'; step = 'once' }
    @{ rx = '^A Gruzzling is here'; mark = 'gruzzling'; step = 'start' }
    @{ rx = '^Gruzzling killed'; mark = 'gruzzling'; step = 'end' }
    @{ rx = '^Hostage freed'; mark = 'escort'; step = 'start' }
    @{ rx = '^This cell is empty|^The hostage''s cell'; mark = 'prison-cell'; step = 'once' }
    @{ rx = '^Wardens are coming'; mark = 'warden-alarm'; step = 'once' }
    @{ rx = '^Syndicate medallion dropped'; mark = 'medallion'; step = 'start' }
    @{ rx = '^Syndicate medallion picked up'; mark = 'medallion'; step = 'once' }
    @{ rx = '^Jester (weapon|buff)'; mark = 'jester'; step = 'once' }
    @{ rx = '^A Kuva siphon is up|^Siphon tendril'; mark = 'kuva-siphon'; step = 'start' }
    @{ rx = '^Kuva siphon destroyed$'; mark = 'kuva-siphon'; step = 'end' }
    @{ rx = '^Kuva siphon started'; mark = 'kuva-harvester'; step = 'start' }
    @{ rx = '^Kuva siphon finished'; mark = 'kuva-harvester'; step = 'end' }
    @{ rx = '^Kuva siphon destroyed \('; mark = 'kuva-harvester'; step = 'lost' }
    @{ rx = '^Supply crate: 2 minutes'; mark = 'supply-cache'; step = 'start' }
    @{ rx = '^Supply crate opened'; mark = 'supply-cache'; step = 'end' }
    @{ rx = '^Supply crate lost'; mark = 'supply-cache'; step = 'lost' }
    @{ rx = '^A Lancer is calling paratroopers'; mark = 'scaldra-terminal'; step = 'start' }
    @{ rx = '^Paratrooper call stopped|^Paratroopers called in'; mark = 'scaldra-terminal'; step = 'end' }
    @{ rx = '^Legacyte found'; mark = 'legacyte'; step = 'start' }
    @{ rx = '^Legacyte captured'; mark = 'legacyte'; step = 'end' }
    @{ rx = '^Kalymos is tracking'; mark = 'kalymos'; step = 'once' }
    @{ rx = '^The target is running'; mark = 'capture-target'; step = 'start' }
    @{ rx = '^Target captured'; mark = 'capture-target'; step = 'end' }
    @{ rx = '^Mixing: '; mark = 'crucible'; step = 'start' }
    @{ rx = '^Scanner chosen'; mark = 'scanner'; step = 'start' }
    @{ rx = '^Scanner (charged|no longer needed)'; mark = 'scanner'; step = 'end' }
    @{ rx = '^Crucible (?<n>\d+) completed'; mark = 'crucible'; step = 'end' }
    @{ rx = '^Coolant cell removed|^Fuel cell in'; mark = 'sabotage-step'; step = 'once' }
    @{ rx = '^Reactor console hacked'; mark = 'reactor'; step = 'once' }
    @{ rx = '^A Sister beacon picked up'; mark = 'sister-beacon'; step = 'once' }
    @{ rx = '^The beacons summoned your Sister'; mark = 'sister'; step = 'start' }
    @{ rx = '^Sister of Parvos killed'; mark = 'sister'; step = 'end' }
    @{ rx = '^Ascension: hold the cave'; mark = 'escort'; step = 'start' }
    @{ rx = '^Cave cleared|^The elevator is at the top'; mark = 'escort'; step = 'end' }
    @{ rx = '^The elevator is rising'; mark = 'escort'; step = 'start' }
    @{ rx = '^District (?<n>\d+): deliver'; mark = 'racket-kin'; step = 'start' }
    @{ rx = '^District (?<n>\d+) cleared'; mark = 'racket-kin'; step = 'end' }
    @{ rx = '^Danger level \d+: a hit squad'; mark = 'hit-squad'; step = 'start' }
    @{ rx = '^Hit squad killed'; mark = 'hit-squad'; step = 'end' }
    @{ rx = '^Black Rain is falling'; mark = 'black-rain'; step = 'once' }
    @{ rx = 'reached the way out$'; mark = 'extraction-open'; step = 'end' }
    @{ rx = 'extract$|go to extraction$|^Extraction is open'; mark = 'extraction-open'; step = 'start' }
    # --- Acolytes, Stalker, Hokra brothers: last, since only what the words above leave is one of them
    @{ rx = '^(?!Elite squad|Bonus|Capture)\w[\w'' ]* spawned\b'; kind = 'boss'; mark = 'acolyte'; step = 'start' }
    @{ rx = '^\w[\w'' ]* killed( after|$)'; kind = 'boss'; mark = 'acolyte'; step = 'end' }
    @{ rx = ' got away$'; kind = 'boss'; mark = 'acolyte'; step = 'end' }
)
function Get-PantheonLiveMapMark {
    # The mark, step and n of an event's words (table above), or nothing.
    param([string]$Text, [string]$Kind, [string]$Who)
    if ($Kind -in 'down', 'revived') { if ($Who -in 'you', 'mate') { return @{ mark = 'player-down'; step = $(if ($Kind -eq 'down') { 'start' } else { 'end' }); n = '' } }; return }
    foreach ($r in $script:LiveMapMarks) {
        if ($r.ContainsKey('kind') -and $r.kind -ne $Kind) { continue }
        if ($r.rx -is [string]) { $r.rx = [regex]::new($r.rx) }   # (made once: the table is longer than .NET's own store of patterns)
        $m = $r.rx.Match($Text)
        if ($m.Success) { return @{ mark = $r.mark; step = $r.step; n = $m.Groups['n'].Value } }
    }
}
function Get-PantheonLiveBossFrom {
    # (2026-12-27, for the map's tiles) Whether a boss event is about the mission's own boss ('own': its tile is the arena) or
    # about one that comes wherever the squad is ('roaming': Acolytes, Hokra brothers, Liches, death squads); '' where
    # that isn't known. A Void Angel is the mission's own only in Void Armageddon.
    param([string]$Text, [string]$Mode)
    if ($Text -match '^(The )?Void Angel\b') { return $(if ($Mode -eq 'armageddon') { 'own' } else { '' }) }
    # (A Demolyst dies wherever it is met on its way to a conduit: no arena of its own.)
    if ($Text -match '^(Thrax|Elite squad|Ethereal Angel|Doppelganger|(A )?Demolyst)\b|came aboard') { return '' }
    if ($Text -match '^The (twins|Orowyrm|Fragmented)|: the fight begins$|: beaten$| is beaten$| defeated$|^Fight |^The Archon |chase the Archon$|^Profit-Taker|Thumper|^A boss drops in') { return 'own' }
    if ($Text -match "\b(Lich|Sister|Coda|Larvling)\b|death squad| spawned\b| killed\b| got away$|: core shattered$") { return 'roaming' }
    return ''
}
function Add-PantheonLiveMapEvent {
    # One event on the mission's list. The same words within 5 s are one event, unless they have two places (not with -Each: two squad mates can do the same). A full list lets go of the oldest event
    # of the lesser kinds first (other, then pickup), then of the oldest.
    param($Live, [long]$At, [string]$Kind, [string]$Text, $Pos, [string]$Who, [string]$Owner, [switch]$Each)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -eq 'ended' -or -not $At -or $At -lt [long]$a.startedAt - 5000) { return }
    $full = $Text
    if ($Text.Length -gt 60) { $Text = $Text.Substring(0, 57).TrimEnd(' ', ',', ';', ':') + '...' }
    if (-not $a.Contains('mapEvents')) { $a['mapEvents'] = New-Object System.Collections.ArrayList }
    $list = $a['mapEvents']
    for ($i = $list.Count - 1; -not $Each -and $i -ge 0 -and $i -ge $list.Count - 10; $i--) { if ($list[$i].text -ceq $Text -and [math]::Abs($At - [long]$list[$i].at) -le 5000 -and -not ($Pos -and $list[$i].Contains('pos') -and ($list[$i]['pos'] -join ',') -ne (@($Pos) -join ','))) { return } }
    $e = [ordered]@{ at = $At; kind = $Kind; text = $Text }
    $is = Get-PantheonLiveMapMark -Text $full -Kind $Kind -Who $Who
    # One guarded target: a wave is fought at its place.
    if ($is -and $is.mark -eq 'defense-target' -and -not $e.Contains('pos') -and $a.Contains('guarded') -and @($a['guarded'] | ForEach-Object { $_.pos -join ',' } | Select-Object -Unique).Count -eq 1) { $e['pos'] = @($a['guarded'][0].pos) }
    # A player who bleeds out was downed first: the death is told once, and the fall stays open until they are back.
    if ($is -and $is.mark -eq 'player-down' -and $is.step -eq 'start' -and $full -match ' killed\b') {
        $was = @($list | Where-Object { $_.Contains('mark') -and $_['mark'] -eq 'player-down' -and $_['who'] -eq $Who -and $_['step'] -ne 'once' })
        if ($was.Count -and $was[-1]['step'] -eq 'start') { $is.step = 'once' }
    }
    if ($is) { $e['mark'] = $is.mark; $e['step'] = $is.step; if ($is.n) { $e['n'] = $is.n } }
    if ($Kind -eq 'boss' -or ($is -and $is.mark -eq 'boss-fight')) { $from = Get-PantheonLiveBossFrom -Text $full -Mode $(if ($a.objective) { [string]$a.objective.mode } else { '' }); if ($from) { $e['boss'] = $from } }
    if ($Pos) { $e['pos'] = @($Pos) }
    if ($Who) { $e['who'] = $Who }
    if ($Owner) { $e['owner'] = $Owner }
    # Kept in order of time (a line can come a little after a later one).
    $i = $list.Count; while ($i -gt 0 -and [long]$list[$i - 1].at -gt $At) { $i-- }
    $list.Insert($i, $e)
    if ($list.Count -gt $script:LiveMapEventMax) {
        $out = 0
        foreach ($k in 'other', 'pickup') { $n = -1; for ($i = 0; $i -lt $list.Count; $i++) { if ($list[$i].kind -eq $k) { $n = $i; break } }; if ($n -ge 0) { $out = $n; break } }
        $list.RemoveAt($out)
    }
}
function Set-PantheonLiveMapField {
    # (2026-12-27, for the map's tiles, which learn what they are from what happened there) More about an event just put on the
    # mission's list, found by its first words: who did it (you, mate), pos (the thing's own place). What is there already stays.
    param($Live, [long]$At, [string]$Starts, [hashtable]$Fields)
    $a = $Live.activity
    if (-not $a -or -not $a.Contains('mapEvents')) { return }
    $list = $a['mapEvents']
    for ($i = $list.Count - 1; $i -ge 0 -and $i -ge $list.Count - 10; $i--) {
        $e = $list[$i]
        if ([math]::Abs($At - [long]$e.at) -gt 5000 -or -not $e.text.StartsWith($Starts, [StringComparison]::Ordinal)) { continue }
        foreach ($k in $Fields.Keys) { if ($Fields[$k] -and -not $e.Contains($k)) { $e[$k] = $Fields[$k] } }
        return
    }
}
function Set-PantheonLivePopupTier {
    # "Gave reward tier 1" or "Popup reward tier 1", within a few ms of its popup, mostly just after: that popup was no pickup.
    param($Live, [string]$Line)
    $sm = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if (-not $sm.Success) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture))
    $Live['rewardTierAt'] = $at; $n = $Live['pickupLines'].Count
    if ($n -and -not $Live['pickupLines'][$n - 1].what -and $at - [long]$Live['pickupLines'][$n - 1].at -le 200) { $Live['pickupLines'][$n - 1].what = 'other' }
}
function Add-PantheonLiveRewardPopup {
    # One reward popup of a mission: a medallion's is told, by the picture loaded just before it.
    param($Live, [long]$At)
    $icon = $(if ($Live['rewardIcon'] -and $At - [long]$Live['rewardIcon'].at -le 200) { [string]$Live['rewardIcon'].name } else { '' }); $Live['rewardIcon'] = $null
    if ($icon -match 'DogTag') {
        Add-PantheonLiveEvent -Live $Live -At $At -Kind 'pickup' -Text 'Syndicate medallion picked up'
        if ([int]$Live.activity.squad -eq 1) { Set-PantheonLiveMapField -Live $Live -At $At -Starts 'Syndicate medallion picked up' -Fields @{ who = 'you' } }
    }
    # Every popup for the sound to judge: the medallion's name, 'other' (something else is named beside it), or ''.
    if ($null -ne $Live['pickupLines']) { [void]$Live['pickupLines'].Add(@{ at = [long]$At; what = $(if ($icon -match 'DogTag') { $icon } elseif ($icon -or ($Live['rewardTierAt'] -and $At - [long]$Live['rewardTierAt'] -le 200)) { 'other' } else { '' }) }) }
}
function Add-PantheonLiveConsolePlace {
    # The line after "IntelHackAction": where the hands were, so where the vault's data console stands. The vault is the one
    # whose data was taken 5 s before the hands left it; another vault may have been cracked since.
    param($Live, [string]$Line)
    $off = [long]$Live['consolePosAt']; $Live['consolePosAt'] = [long]0
    $a = $Live.activity
    $pm = [regex]::Match($Line, '^\s*pos: \((?<p>[^)]*)\)')
    if (-not $pm.Success -or -not $a -or $a.kind -ne 'mission' -or -not $a.Contains('spy') -or -not $a['spy'].Contains('data')) { return }
    $pos = @($pm.Groups['p'].Value -split ',' | Select-Object -First 3 | ForEach-Object { [math]::Round([double]::Parse($_.Trim(), [Globalization.CultureInfo]::InvariantCulture), 2) })
    if ($pos.Count -ne 3) { return }
    foreach ($v in @($a['spy']['data'].Keys)) {
        $x = $a['spy']['data'][$v]
        if ([math]::Abs($off - [long]$x.at - 5000) -gt 500) { continue }
        Set-PantheonLiveMapField -Live $Live -At ([long]$x.at) -Starts "Vault $([char](64 + $v)) cracked" -Fields @{ pos = $pos }
        if ($x.who -eq 'you') { Add-PantheonLivePlace -Activity $a -At ([long]$x.at) -Pos $pos }
        return
    }
}
function Add-PantheonLivePlace {
    # A place of the log where the player stood (ownPositions, at most 200) or, with -Near, the player or a squad mate
    # (nearPositions, at most 300): the map learns from them how the log's coordinates lie on it.
    param($Activity, [long]$At, [double[]]$Pos, [switch]$Near)
    $k = $(if ($Near) { 'nearPositions' } else { 'ownPositions' })
    if (-not $Activity.Contains($k)) { $Activity[$k] = New-Object System.Collections.ArrayList }
    if ($Activity[$k].Count -lt $(if ($Near) { 300 } else { 200 })) { [void]$Activity[$k].Add(@{ at = $At; pos = $Pos }) }
}
function Add-PantheonLiveWokeLine {
    # (2026-12-28, for the fixed open-world maps) Out in the open the game wakes small groups of enemies and animals round the
    # squad and writes where: "ENCMGR: Encounter <path> started at /DynamicRandomEncounterHint5 at pos [(x, y, z, 0)]". The
    # middle of a few is about where the squad is (engine/world-map.js). The newest 600 of the mission (wokePositions).
    param($Live, [string]$Line)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission') { return }
    $m = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(?<t>\d+\.\d+)\s.*ENCMGR: Encounter \S+ started at \S*/DynamicRandomEncounterHint\d* at pos ?\[\((?<p>[^)]*)\)')
    if (-not $m.Success) { return }
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($m.Groups['t'].Value, $inv))
    $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | Select-Object -First 3 | ForEach-Object { [math]::Round([double]::Parse($_.Value, $inv), 1) })
    if (-not $at -or $pos.Count -ne 3) { return }
    if (-not $a.Contains('wokePositions')) { $a['wokePositions'] = New-Object System.Collections.ArrayList }
    [void]$a['wokePositions'].Add(@{ at = [long]$at; pos = $pos })
    if ($a['wokePositions'].Count -gt 600) { $a['wokePositions'].RemoveAt(0) }
}
function Get-PantheonLiveBodyWho {
    # Whether a body of the log ("TennoAvatar3080") is you or a squad mate: 'you', 'mate', or '' where the log can't tell.
    param($Live, [string]$Body)
    $a = $Live.activity
    if ($a -and [int]$a.squad -eq 1) { return 'you' }
    $who = (Get-PantheonLiveBodyPlayer -Live $Live -Body $Body); $self = ([string]$Live.self -replace '[\uE000-\uF8FF]', '').Trim()
    if (-not $who -or -not $self) { return '' }
    return $(if ($who -ceq $self) { 'you' } else { 'mate' })
}
function Add-PantheonLiveMapEventOf {
    # The feed's event as the map's: its kind put in the map's words, every squad member's name taken out. A line about the
    # squad is kept only when it says that the player, a squad mate or a companion went down or came back up.
    param($Live, [long]$At, [string]$Kind, [string]$Text)
    $a = $Live.activity
    $to = $script:LiveMapKinds[$Kind]
    if (-not $to -or -not $a -or $a.kind -ne 'mission') { return }
    $strip = '[\uE000-\uF8FF]'; $self = ([string]$Live.self -replace $strip, '').Trim()
    foreach ($n in @(@($a.players) + @($a.avatars.Values) | Where-Object { $_ } | ForEach-Object { ([string]$_ -replace $strip, '').Trim() } | Where-Object { $_ -and $_ -cne $self } | Sort-Object Length -Descending -Unique)) {
        $Text = $Text -creplace ('(?<!\w)' + [regex]::Escape($n) + '(?!\w)'), 'a squad mate'
    }
    if ($self) { $Text = $Text -creplace ('(?<!\w)' + [regex]::Escape($self) + '(?!\w)'), 'you' }
    if ($Text -cmatch '^[a-z]') { $Text = $Text.Substring(0, 1).ToUpperInvariant() + $Text.Substring(1) }
    if ($to -eq 'squad') {
        if ($Text -cnotmatch "^(?<w>You|A squad mate|(?:A|Your|A squad|A squad mate's) companion|Someone)(?<n> \([^)]*\))? (?:(?<up>(?:was|were) revived|came back|respawned)\b|(?:was|were) (?:downed|killed)|died)\b") { return }
        $w = $Matches['w']; $to = $(if ($Matches['up']) { 'revived' } else { 'down' })
        # A name in brackets stays off the map where it could be a player's or one a player gave (a mission's map can be posted for friends); a type's stays.
        $given = $(if ($Matches['n']) { $Matches['n'].Trim(' ', '(', ')') } else { '' })
        if ($given -and $given -cnotmatch $script:LiveCompanionKind) { $Text = $w + $Text.Substring($w.Length + $given.Length + 3) }
        Add-PantheonLiveMapEvent -Live $Live -At $At -Kind $to -Text $Text -Who $(switch ($w) { 'You' { 'you' } 'A squad mate' { 'mate' } 'Someone' { 'unknown' } default { 'companion' } }) -Owner $(switch ($w) { 'Your companion' { 'you' } "A squad mate's companion" { 'mate' } default { '' } })
        return
    }
    elseif ($Text -match '^(Relic chosen|Relic refined)| bonus gear\b|^A life support capsule is on its way') { return }
    elseif ($a.Contains('openJob') -and $Text -match '^Stage \d+( of \d+)?: ') { return }   # (told as it begins, with its place)   # (the hour's Arbitration is news, not this mission's)
    elseif ($to -eq 'objective') {
        if ($Text -match '^A Demolyst') { $to = 'boss' }
        elseif ($Text -match '^(Round|Wave|Rotation|Stage)\b') { $to = 'wave' }
        elseif ($Text -match 'under attack|\bheld\b|\blost\b|defend') { $to = 'defence' }
        elseif ($Text -match 'captured') { $to = 'capture' }
    }
    elseif ($Kind -eq 'alert' -and $Text -match 'death squad') { $to = 'boss' }
    Add-PantheonLiveMapEvent -Live $Live -At $At -Kind $to -Text $Text
}
function Get-PantheonLiveBodyPlayer {
    # (2026-12-25) The player a body is, by its name in the log ("TennoAvatar3080"), or nothing.
    param($Live, [string]$Body)
    if (-not $Body -or -not $Live.Contains('bodies')) { return '' }
    return [string]$Live['bodies'][$Body]
}
function Get-PantheonLivePetOwner {
    # (2026-12-25, the owner: "Is there a way to differentiate between my companion and the squad mate's companions?") The
    # player whose companion went down: by its body's number, tied to a Warframe as it was made ("setting owner Avatar
    # to", "got creator change"); one written by its given name, by the companion that died at the same moment. Or nothing.
    param($Live, [string]$Who, [long]$At)
    if (-not $Live.Contains('petOwners')) { return '' }
    $id = $(if ($Who -match 'Avatar(?<n>\d+)$') { $Matches['n'] } else { '' })
    if ($id) { return $(if ($Live['petOwners'].ContainsKey($id)) { Get-PantheonLiveBodyPlayer -Live $Live -Body $Live['petOwners'][$id].body } else { '' }) }
    # A sentinel, a kavat, a vulpaphyla or a kubrow is written by its type alone: its owner is told when only one player of
    # the squad has a body of that kind out now. (Kept logs: 57 of 87 such downs, and each of the 25 a revive then named
    # was right. The same type can be another's the next time, so nothing is carried over.)
    $kind = Get-PantheonLivePetKind -Who $Who
    if ($kind) {
        $a = $Live.activity
        $out = @(foreach ($p in $Live['petOwners'].Values) { if ($p.kind -ceq $kind -and -not $p.gone -and $a -and $p.at -ge [long]$a.startedAt - 5000) { $o = Get-PantheonLiveBodyPlayer -Live $Live -Body $p.body; if ($o -and -not ($a.left -contains $o)) { $o } } }) | Select-Object -Unique
        return $(if (@($out).Count -eq 1) { [string]@($out)[0] } else { '' })
    }
    # An ability's copy ("Laika", "Venari Prime"): the one that died at that moment.
    if ($Live.Contains('petDied') -and [math]::Abs($At - [long]$Live['petDied'].at) -le 100 -and $Live['petOwners'].ContainsKey($Live['petDied'].id)) { return (Get-PantheonLiveBodyPlayer -Live $Live -Body $Live['petOwners'][$Live['petDied'].id].body) }
    return ''
}
function Get-PantheonLivePetKind {
    # The body a companion written by its type has, as the log names bodies (without "Avatar"), or nothing.
    param([string]$Who)
    if ($Who -cmatch ' (Vulpaphyla|Kavat)$') { return 'CatbrowPet' }
    if ($Who -cmatch ' Kubrow$') { return 'KubrowPet' }
    if ($Who -cmatch $script:LiveSentinelKind) { return 'Sentinel' }
    return ''
}
function Set-PantheonLiveDownOwner {
    # A companion's owner, known a little after its down: the down's lines in the feed and on the map's list say it too.
    param($Live, $A, $Down, [string]$Owner)
    if (-not $Owner -or $Down.owner) { return }
    $was = Get-PantheonLiveFallenName -Live $Live -A $A -Down $Down
    $Down.owner = $Owner
    $now = Get-PantheonLiveFallenName -Live $Live -A $A -Down $Down; $mine = ($Live.self -and $Owner -eq $Live.self)
    foreach ($e in $Live.events) { if ($e.at -eq $Down.at -and $e.kind -eq 'squad' -and $e.text.StartsWith("$was ") -and -not ($e.Contains('count') -and $e.count -gt 1)) { $e.text = $now + $e.text.Substring($was.Length) } }
    if ($A.Contains('mapEvents')) {
        foreach ($e in $A['mapEvents']) {
            if ($e.at -ne $Down.at -or $e['who'] -ne 'companion' -or $e['owner'] -or $e.text -cnotmatch '^(A squad companion|A companion)(?<n> \([^)]*\))?(?<rest> .*)$') { continue }
            $e.text = $(if ($mine) { $now } else { "A squad mate's companion$($Matches['n'])" }) + $Matches['rest']; $e['owner'] = $(if ($mine) { 'you' } else { 'mate' })
            if ($e.text.Length -gt 60) { $e.text = $e.text.Substring(0, 57).TrimEnd(' ', '.') + '...' }
        }
    }
}
function Complete-PantheonLiveRespawn {
    # A player down is back in a new body: that down is over, and so is the companion's that was down (it is made anew).
    param($Live, $A, [string]$Who, [long]$At)
    $was = $false
    foreach ($x in $A.downs) {
        if ($x.revivedAt -or $x.at -gt $At) { continue }
        if ($x.what -eq 'player' -and $x.who -eq $Who) { $x.revivedAt = $At; $was = $true } elseif ($x.what -eq 'companion' -and $x.how -eq 'downed' -and $x.owner -eq $Who) { $x.revivedAt = $At }
    }
    if ($was) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'squad' -Text $(if ($Live.self -and $Who -eq $Live.self) { 'You respawned' } else { "$Who respawned" }) }
}
function Get-PantheonLiveFallenName {
    # How the feed names one of $Live.activity.downs.
    param($Live, $A, $Down)
    if ($Down.what -eq 'player') { return $(if ($Live.self -and $Down.who -eq $Live.self) { 'You' } else { $Down.who }) }
    if ($Down.what -eq 'unknown') { return "Someone ($($Down.who))" }
    # (2026-12-18, the play watch: "A companion (Atomicycle) was downed" as he rode off from a Hell-Scrub) Hollvania's
    # motorbike has a body that is downed and killed too: told as the bike, not a companion.
    if ($Down.who -eq 'Atomicycle') { return $(if ($A.squad -gt 1) { 'An Atomicycle' } else { 'Your Atomicycle' }) }
    $named = $(if ($Down.who -match 'Avatar\d+$') { '' } else { " ($($Down.who))" })
    if ($Down.owner) { return $(if ($Live.self -and $Down.owner -eq $Live.self) { 'Your companion' } else { "$($Down.owner)'s companion" }) + $named }
    return $(if ($named -and $A.squad -gt 1) { 'A squad companion' } else { 'A companion' }) + $named
}
$script:LiveTitleSmall = @('of', 'the', 'and', 'from', 'to', 'a', 'in')
function Format-PantheonLiveTitle {
    # (2026-12-26, the owner: "make sure mission/log derived labels are proper english, not weird code labels") The capitals
    # the game puts after a mission's name in the usual case, and its double spaces: "Coral  (Perita) - THE STEEL PATH" ->
    # "Coral (Perita) - The Steel Path". The activity's own name keeps them (it is compared). Page: PantheonLabels.mission.
    param([string]$Text)
    if ($Text.Contains('  ')) { $Text = [regex]::Replace($Text, ' {2,}', ' ') }
    # A mission's own name in capitals, only where a mission is named (a player may be called anything).
    if ($Text -cmatch "(?:chosen: |started: |Heading to |^Back in .{1,60}: )[A-Z][A-Z' -]+[A-Z](?= \(| - |$)") {
        $Text = [regex]::Replace($Text, "(?<=(?:chosen: |started: |Heading to |^Back in .{1,60}: ))([A-Z][A-Z' -]+[A-Z])(?= \(| - |$)( \([A-Z' -]+\))?", { param($m) [Globalization.CultureInfo]::InvariantCulture.TextInfo.ToTitleCase($m.Value.ToLowerInvariant()) })
    }
    if ($Text -cnotmatch " - [A-Z][A-Z' -]{3,}[A-Z](?![a-z])") { return $Text }
    return [regex]::Replace($Text, "( - )([A-Z][A-Z' -]{3,}[A-Z])(?![a-z])", {
        param($m)
        $n = 0
        $m.Groups[1].Value + (@([regex]::Split($m.Groups[2].Value.ToLowerInvariant(), '( |-)') | ForEach-Object { if (($n++ -and $script:LiveTitleSmall -contains $_) -or -not $_) { $_ } else { $_.Substring(0, 1).ToUpperInvariant() + $_.Substring(1) } }) -join '')
    })
}

function Add-PantheonLiveEvent {
    # (2026-12-14, the owner's ask: fold repeats) -Fold: the event's subject and what happened ("A companion (Laika)
    # died"), the start of its text. One with the same Fold in the last 2 minutes (among the last 20 events) is taken out
    # and this one counts it: "A companion (Laika) died (x5), the last by ...", newest at the end.
    # -FoldKey: what makes two events the same (one companion, not any; defaults to Fold).
    param($Live, [long]$At, [string]$Kind, [string]$Text, [switch]$Notify, [string]$Fold, [string]$FoldKey)
    $Text = Format-PantheonLiveTitle -Text $Text
    if ($Fold) { $Fold = Format-PantheonLiveTitle -Text $Fold }
    if ($Fold -and -not $FoldKey) { $FoldKey = $Fold }
    Add-PantheonLiveMapEventOf -Live $Live -At $At -Kind $Kind -Text $Text
    $count = 1
    if ($Fold -and $Text.StartsWith($Fold)) {
        $lo = [math]::Max(0, $Live.events.Count - 20)
        for ($i = $Live.events.Count - 1; $i -ge $lo; $i--) {
            $o = $Live.events[$i]
            if ($o.Contains('foldKey') -and $o.foldKey -eq $FoldKey -and ($At - [long]$o.foldLast) -le 120000) { $count = [int]$o.count + 1; $Live.events.RemoveAt($i); break }
        }
        if ($count -gt 1) {
            $rest = $Text.Substring($Fold.Length)
            $Text = "$Fold (" + [char]0xD7 + "$count)" + $(if ($rest -match '^ by ') { ', the last' + $rest } else { $rest })
        }
    }
    $e = [ordered]@{ id = $Live.nextEventId; at = $At; kind = $Kind; text = $Text; notify = [bool]$Notify }
    if ($Fold) { $e['foldKey'] = $FoldKey; $e['foldLast'] = $At; $e['count'] = $count }
    $Live.nextEventId++
    [void]$Live.events.Add($e)
    while ($Live.events.Count -gt $script:LiveMaxEvents) { $Live.events.RemoveAt(0) }
    if ($Live.activity) { $Live.activity.eventCount++ }
}

function New-PantheonLiveActivity {
    param([string]$Kind, [string]$Name, [long]$At)
    if ($script:LiveKillSharesNext) { Set-PantheonLiveKillShares -Shares $script:LiveKillSharesNext }
    return @{
        kind = $Kind; name = $Name; node = $null; missionType = $null; steelPath = $false; fissure = $false
        startedAt = $At; endedAt = [long]0; state = 'loading'; outcome = $null; squad = 0; players = New-Object System.Collections.ArrayList
        objective = @{ mode = $null; wave = $null; waveTotal = $null; tier = $null; tierAt = $null; clockAt = [long]0; capsules = 0; capsuleAt = $null; stage = 0; stages = 0; stageSeconds = 0; stageAt = [long]0; stageDone = 0; targetHealth = $null; targetHealthFirst = $null; pillars = 0; detail = @{} }
        relics = New-Object System.Collections.ArrayList; relicRounds = 0
        relicRolls = New-Object System.Collections.ArrayList; relicsOpened = 0   # the player's own relic's reward each round; relics opened
        bosses = New-Object System.Collections.ArrayList; pendingBossLevel = $null; lastBark = $null
        blackRain = @{ possible = $false; starts = 0; lastStart = [long]0; lastSign = [long]0; lastLength = $null }
        screens = @{}; eventCount = 0
        # C2 (s59): downs and deaths (players and companions), revives, players who left, host migrations, Jesters,
        # Bypass keys, and the gear that gained XP (the player's own, at the mission's end).
        downs = New-Object System.Collections.ArrayList; left = New-Object System.Collections.ArrayList
        migrations = 0; jesters = 0; bypassKeys = 0; bypassUsed = 0; secondChances = 0; companionDeaths = 0
        used = New-Object System.Collections.ArrayList
        # (2026-12-12) Endless missions: the squad's continue-or-leave votes at each reward stop (player numbers from
        # CreatePlayerForClient), and the standing the game counted so far ('SyndicateXP base for mission').
        ids = @{}; vote = $null; votes = 0; standing = $null; standingAt = [long]0
        # (2026-12-12) Every creature the mission makes, by kind ("OnAgentCreated /Npc/HMTauDaxArcherAgent45": the host's
        # log, so all of them when you host): kind -> how many. Companions and mounts are in it too; the page sorts them out.
        enemies = @{}
        # (2026-12-16, asked: "can you calculate kill rate based on how fast enemies are spawned in") The host's count of
        # creatures, from each "OnAgentCreated ... Live 7 Spawned 135 ... AllyLive 2" (before the new one is counted):
        # enemies alive (Live less AllyLive) and enemies gone (Spawned less those alive: killed, or now and then taken
        # away), and the gone count over time (samples, the last 5 minutes). Defense's waves give the exact count instead
        # (Get-PantheonLiveKillRate).
        pop = @{ spawned = 0; alive = 0; gone = 0; firstAt = [long]0; samples = New-Object System.Collections.ArrayList }
        # (2026-12-12) What a Defense mission's wave script wrote as it queued each creature ("WaveDefend.lua: Next spawn
        # (...): L131 Elite Lancer EXIMUS"; the creature is made right after): kind -> @{ name; eximus; levelMin; levelMax }.
        # lastKind: the creature made last (a converted Lich's "ally encounter" follows its own). Kuva siphons in a Kuva
        # Survival ("Survival: Kuva: Extractor setup started... / defense completed / destroyed").
        enemyInfo = @{}; nextSpawn = $null; lastKind = $null
        siphons = @{ started = 0; done = 0; lost = 0 }
        # (2026-12-12, the owner's ask: a ring with each running siphon's health) Each running siphon in the order it
        # started, its health read from the objective panel (Add-PantheonLiveSiphonSample): @{ value; max; y; at; seen; seenAt }.
        siphonBars = New-Object System.Collections.ArrayList
        # (2026-12-12) Which player each Warframe in the mission is ("TennoAvatar3080 with ID 3080 [...] has new player:
        # <name>"): a Security Bypass picked up names the avatar. bypassMine: the ones the player picked up.
        avatars = @{}; bypassMine = 0
        # (2026-12-13, the owner's ask) Each Warframe's kind, by avatar: "TennoAvatar1917 - changing anim controller to
        # DemonFrameAnimController" (the game's folder name for the Warframe). Only Warframes with their own animation set
        # write it (5 of 6 seen); a Prime cannot be told from its base Warframe.
        frames = @{}
        # (2026-12-13) A second source, by player: the Warframe passive the game loads while that player joins (host only:
        # "Starting load for <name>" ... "Spot-loading /Lotus/Powersuits/MonkeyKing/MonkeyKingPassive.lua" ... "Load
        # complete for <name>"). Nothing is loaded when another player already brought the same Warframe.
        framesByPlayer = @{}
        # A Security Bypass put in the console: Lotus's "bypass used" line, sent to the player who used it. In the owner's
        # Kuva survival (2026-12-12) the reward round it was used in took 246 s against 306-307 s: the clock ran at double
        # speed for about a minute. Uses stack for time, not speed (owner): each adds about a minute to the end (fastUntil).
        bypassSpent = 0; bypassSpentAt = [long]0; fastUntil = [long]0
        babau = 0; scrubberWarnings = 0   # Hell-Scrubs overtaken (each a Techrot Babau), and Amir's warnings before
        forecastWarned = @{ boss = [long]0; rain = [long]0 }   # the window each 'is due' warning was given for (its start)
        gruzzlings = 0; focus = [long]0; mechReadyAt = [long]0   # (s59) Gruzzlings seen, Focus from orbs, when the Necramech console is ready again
        barSpans = New-Object System.Collections.ArrayList   # (s59) the boss bar seen on screen: when it showed and went
        # (s59) Challenges: each step the game showed (Fornax node challenges, Nightwave), each finished one, and a
        # bounty's own challenge. The log gives no counts or targets, only that a step was reached.
        challenges = New-Object System.Collections.ArrayList; job = $null
    }
}

# When the next boss (an Acolyte or a Hokra Brother) and the next Black Rain usually come, in seconds: the earliest,
# the typical and the latest. From the logs of missions hosted between 2026-12-10 and 2026-12-26.
# A boss: from the last one killed to the next announced ('Spawning Stalker', about 12 s before it appears), 201-528 s;
# the busiest minute is 230 to 290 (19 of 44). The first in Fornax and the rest of Tau: 153-235 s from the mission's
# start (19 of 21 within 153-213), 150-231 s on the survival clock. The first in a Steel Path mission elsewhere:
# 189-450 s from the start, half of them 266-304; the survival clock tells no more there.
# Black Rain: from one start to the next 266-494 s, median about 390 (the Twins' arena once 134); the first 121-156 s
# from the mission's start (6 of 7), 102-124 s on the survival clock.
# (2026-12-26) Until then the first boss and the first rain without a survival clock used one wide guess or none, and
# the likely minute after a kill was 282 to 342: in 7 of that evening's 12 the boss was there before it.
$script:LiveForecast = @{
    bossAfterKill = @(200, 260, 530); bossFirstClock = @(145, 180, 235); bossFirstTau = @(150, 183, 235); bossFirstStart = @(190, 275, 450)
    rainAfterStart = @(265, 390, 500); rainFirstClock = @(100, 115, 130); rainFirstStart = @(120, 142, 160)
    # Every gap seen, in seconds, for the page's chance of a boss in the next minute.
    bossGapsAfterKill = @(224, 230, 231, 232, 241, 242, 248, 255, 268, 271, 274, 281, 298, 301, 301, 302, 307, 307, 308, 309, 314, 329, 342, 347, 356, 390, 393, 402, 413, 431, 476, 528,
        283, 294, 238, 230, 314, 244, 285, 233, 201, 267, 232, 215)   # (2026-12-26)
    bossGapsFirstClock = @(150, 165, 166, 173, 195, 219, 231)   # 150: the owner's Tau cascade, 2026-12-11
    bossGapsFirstTau = @(213, 205, 156, 176, 159, 167, 182, 235, 185, 180, 185, 187, 156, 153, 183, 154, 188, 155, 168, 216, 181)
    bossGapsFirstStart = @(275, 304, 233, 266, 192, 281, 189, 450, 240, 304, 195, 298, 217)
    rainGapsFirstStart = @(121, 124, 133, 151, 155, 156)
}

function Test-PantheonLiveRailJob {
    # Whether the mission is The Kuva Wytch or Scoria's Angel: by its node or name, else once its first stage was told (some
    # 6 seconds in: on the owner's two runs the ring for a boss's chance showed until then).
    param($Activity)
    return [bool]([string]$Activity['name'] -match '^(The )?Kuva Wytch\b|^Scoria.s Angel\b' -or [string]$Activity['node'] -match '^CrewBattleNode56[01](?!\d)' -or ($Activity['objective'] -and $Activity['objective'].mode -eq 'railjob'))
}

function Get-PantheonLiveForecast {
    # The windows for the next boss and the next Black Rain in a mission being played: @{ boss; rain }, each $null or
    # @{ from; likely; to; after } (times in ms; after: 'kill', 'start', 'clock' or 'mission'). No boss window while one
    # is announced or alive; none before the first boss unless the mission has them (Steel Path, Fornax). No rain
    # window unless the mission can have rain.
    param($Activity)
    $a = $Activity
    $out = @{ boss = $null; rain = $null }
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return $out }
    # (2026-12-27) A time of day, moved on by the pauses since (the survival clock's start has them already).
    $since = { param([long]$t) $t + $(if ($a.Contains('pauses')) { Get-PantheonLivePausedMs -Activity $a -From $t -To ([long]$a['pauses'][$a['pauses'].Count - 1].to) } else { [long]0 }) }
    # likelyFrom..likelyTo: the one minute most come in (after a kill, 230-290 s: 19 of the 44 bosses seen).
    $win = { param([long]$base, $s, [string]$after) @{ from = $base + 1000 * $s[0]; likely = $base + 1000 * $s[1]; to = $base + 1000 * $s[2]; likelyFrom = $base + 1000 * $s[1] - 30000; likelyTo = $base + 1000 * $s[1] + 30000; after = $after } }
    $alive = @($a.bosses | Where-Object { -not $_.killedAt }).Count -gt 0
    # (2026-12-13, the owner: field bosses, the Acolytes and the Hakra, do not spawn on assassination missions.)
    $noBoss = [string]$a['missionType'] -in @('MT_ASSASSINATION', 'MT_ASCENSION')   # (2026-12-13, the owner: no Acolytes in Ascension)
    # (2026-12-14) A Nightwalk (a Ringway leg on foot with Laika: "There will be no combat") has no bosses either.
    if ($a.Contains('nightwalk') -and $a['nightwalk']) { $noBoss = $true }
    # (2026-12-25, the owner: "the boss meter needs to get removed. From the Railjack missions I just did. ... The boss
    # spawns anyway") The Kuva Wytch and Scoria's Angel end with their own boss: no chance to work out.
    if (Test-PantheonLiveRailJob -Activity $a) { $noBoss = $true }
    # (2026-12-27) A Mobile Defense or an Exterminate is over before a second one comes (1 of 22 times in the logs kept).
    if ($a.bosses.Count -and [string]$a['missionType'] -in @('MT_MOBILE_DEFENSE', 'MT_EXTERMINATION')) { $noBoss = $true }
    if (-not $alive -and $null -eq $a.pendingBossLevel -and -not $noBoss) {
        $last = $(if ($a.bosses.Count) { $a.bosses[$a.bosses.Count - 1] } else { $null })
        if ($last) { $base = & $since ([long]$last.killedAt); $out.boss = & $win $base $script:LiveForecast.bossAfterKill 'kill'; $out.boss.base = $base; $out.boss.gaps = $script:LiveForecast.bossGapsAfterKill }
        else {
            $tau = $a.node -match '^Tau' -or $a.name -match 'FORNAX|PERITA'
            # Only Tau's first boss keeps to the survival clock; elsewhere the mission's start tells as much.
            $first = $(if ($tau -and $a.objective.clockAt) { 'Clock' } elseif (-not $a.startedAt) { $null } elseif ($tau) { 'Tau' } elseif ($a.steelPath) { 'Start' } else { $null })
            if ($first) {
                $base = [long]$(if ($first -eq 'Clock') { $a.objective.clockAt } else { & $since ([long]$a.startedAt) })
                $out.boss = & $win $base $script:LiveForecast["bossFirst$first"] $(if ($first -eq 'Clock') { 'clock' } else { 'mission' })
                $out.boss.base = $base; $out.boss.gaps = $script:LiveForecast["bossGapsFirst$first"]
            }
        }
    }
    if ($a.blackRain.possible) {
        $rw = $null; $rb = [long]0; $rainAfter = $null
        if ($a.blackRain.lastStart) { $rb = & $since ([long]$a.blackRain.lastStart); $rw = $script:LiveForecast.rainAfterStart; $rainAfter = 'start' }
        elseif ($a.objective.clockAt) { $rb = [long]$a.objective.clockAt; $rw = $script:LiveForecast.rainFirstClock; $rainAfter = 'clock' }
        # (2026-12-26) A mission without a survival clock: from its start. The ring stood at 0% until the first rain.
        elseif ($a.startedAt) { $rb = & $since ([long]$a.startedAt); $rw = $script:LiveForecast.rainFirstStart; $rainAfter = 'mission' }
        if ($rw) {
            $out.rain = & $win $rb $rw $rainAfter
            $out.rain.Remove('likelyFrom'); $out.rain.Remove('likelyTo')   # rains are too spread out for one likely minute
            # (2026-12-12) For the ring's chance: the window's own points as the gaps, where the rain's gaps are not kept.
            $out.rain.base = $rb
            $out.rain.gaps = $(if ($rainAfter -eq 'mission') { $script:LiveForecast.rainGapsFirstStart } else { @($rw[0], (($rw[0] + $rw[1]) / 2), $rw[1], $rw[1], (($rw[1] + $rw[2]) / 2), $rw[2]) })
        }
    }
    return $out
}

function Update-PantheonLiveBossBar {
    # (2026-12-14, the owner: "assassination health bars should never go back up. Each display update should be verified
    # by multiple screen comparisons.") One read of the boss bar off the screen. Activity.bossBar moves only when the last
    # reads agree (one colour, within 4%): 2 of them for a small step down, 3 for a stage's first value, 4 for a drop of
    # more than 15%; and only down. It starts over when the boss's phase changes (the twins' bar fills again outside).
    # (2026-12-14, "still broken": a red cutscene read as a 60% red bar and stayed) No read counts during a cutscene or
    # the 5 after one. (2026-12-14, the twins' adds break) A grey bar is the boss unhurtable for now, its health still
    # in the bar (the lighter grey part): a read like any other, in grey.
    # (2026-12-25, the owner on an Archon Hunt: "it didn't track the changes to his health bar. During phase two") Reads
    # that agree within 4% need a bar that nearly stands still: a fight of 6 to 20 s never gave them. So a bar that keeps
    # falling counts too: 3 reads in a row (4 for a drop of more than 15%), one colour, none higher than the one before,
    # give the first of them, which the others confirm as "no more than this". The
    # reads skipped after a cutscene are forgotten after 4 s (they were carried into the next fight).
    # Archon Amar heals in his second fight (the log's AmarCloneHeal.lua, written too late to help): only his bar may go
    # up again, once 4 reads in a row are higher.
    param($Activity, [double]$Fill, [string]$Colour, [long]$NowMs)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $Fill -lt 0 -or -not $Colour) { return $false }
    if ($a.Contains('cinemaOn') -and $a['cinemaOn']) { if ($a.Contains('bossBarReads')) { $a['bossBarReads'].list.Clear() }; $a['bossBarSkip'] = 5; $a['bossBarSkipAt'] = $NowMs; return $false }
    if ($a.Contains('bossBarSkipAt') -and ($NowMs - [long]$a['bossBarSkipAt']) -gt 4000) { $a['bossBarSkip'] = 0 }
    if ($a.Contains('bossBarSkip') -and [int]$a['bossBarSkip'] -gt 0) { $a['bossBarSkip'] = [int]$a['bossBarSkip'] - 1; return $false }
    # (2026-12-15) The boss has left the fight for now (the Archon between its two fights): a bar on screen is not its.
    if ($a.Contains('assassinBoss') -and $a['assassinBoss']['away']) { return $false }
    $a['bossBarReadAt'] = $NowMs
    $stage = $(if ($a.Contains('assassinBoss') -and $a['assassinBoss']['stage']) { [int]$a['assassinBoss']['stage'] } else { 1 })
    if (-not $a.Contains('bossBarReads') -or [int]$a['bossBarReads'].stage -ne $stage) { $a['bossBarReads'] = @{ stage = $stage; list = (New-Object System.Collections.ArrayList) } }
    $l = $a['bossBarReads'].list
    [void]$l.Add(@{ fill = $Fill; colour = $Colour })
    while ($l.Count -gt 8) { $l.RemoveAt(0) }
    $cur = $(if ($a.Contains('bossBar') -and [int]$a['bossBar'].stage -eq $stage) { $a['bossBar'] } else { $null })
    $put = {
        param([double]$To)
        $a['bossBar'] = @{ fill = $To; colour = $Colour; at = $NowMs; stage = $stage }
        # (2026-12-25) Kept as it changes, with the guarded things' health (Get-PantheonLiveTargetHealth).
        if ($a.Contains('assassinBoss')) { Add-PantheonLiveHealthPoint -Activity $a -Key 'boss' -At $NowMs -Value ([math]::Round(100.0 * $To)) }
    }
    # A falling bar: the longest run of reads up to this one that never rises, looked at from its newest 3 and 4.
    foreach ($k in 3, 4) {
        if ($l.Count -lt $k) { break }
        $run = @($l | Select-Object -Last $k); $falls = $true
        for ($i = 0; $i -lt $k; $i++) { if ($run[$i].colour -ne $Colour -or ($i -and [double]$run[$i].fill -gt [double]$run[$i - 1].fill + 0.01)) { $falls = $false; break } }
        if (-not $falls) { break }
        $v = [double]$run[0].fill
        if ($v - $Fill -lt 0.04 -or ($cur -and $v -ge [double]$cur.fill)) { continue }
        if ($k -eq 3 -and $cur -and $v -lt [double]$cur.fill - 0.15) { continue }
        & $put $v; return $true
    }
    if ($cur -and $stage -eq 2 -and $a.Contains('assassinBoss') -and [string]$a['assassinBoss']['name'] -eq 'Archon Amar' -and $l.Count -ge 4) {
        $run = @($l | Select-Object -Last 4)
        if (-not @($run | Where-Object { $_.colour -ne $Colour -or [double]$_.fill -lt [double]$cur.fill + 0.05 }).Count) {
            & $put (@($run | ForEach-Object { [double]$_.fill }) | Measure-Object -Minimum).Minimum; return $true
        }
    }
    # (2026-12-26) The bar is read by its exact colour now, within 2 points on 123 pictures of three fights, so fewer reads
    # are enough (they were 4, 6 and 3). A first value too low would stay, as the bar only falls: still 3 for that.
    $need = $(if (-not $cur) { 3 } elseif ($Fill -lt [double]$cur.fill - 0.15) { 4 } else { 2 })
    # (2026-12-14, the twins' adds break: a steady grey 60% stayed "checking" for a minute) Enough of the recent reads
    # agreeing, not every one in a row: $need of the last $need + 2 within 4% of this read, in its colour (a flash
    # over the bar now and then no longer starts the count again).
    if ($l.Count -lt $need) { return $false }
    $win = @($l | Select-Object -Last ($need + 2))
    $ok = @($win | Where-Object { $_.colour -eq $Colour -and [math]::Abs([double]$_.fill - $Fill) -le 0.04 })
    if ($ok.Count -lt $need) { return $false }
    $v = (@($ok | ForEach-Object { [double]$_.fill }) | Measure-Object -Maximum).Maximum
    if ($cur -and $v -ge [double]$cur.fill -and $Colour -eq $cur.colour) { return $false }
    & $put $(if ($cur) { [math]::Min($v, [double]$cur.fill) } else { $v })
    return $true
}

function Get-PantheonLiveAssassinRings {
    # The ring of an Assassination's boss (Get-PantheonLiveAssassinRingCore), and how sure its number is.
    # (2026-12-14, the owner's ask: confidence states) When the number comes off the boss bar: 'confirmed' (the last
    # reads agree with it), 'pending' (the newest reads say something else, not yet agreed: note "checking the bar") or
    # 'stale' (no read counted for 8 s: a cutscene, a menu, the HUD gone: note "last seen N s ago"). NowMs 0: no stale.
    param($Activity, [long]$NowMs = 0)
    $r = Get-PantheonLiveAssassinRingCore -Activity $Activity
    if (-not $r) { return $null }
    $r['state'] = 'confirmed'
    if (-not $r['fromBar']) { return $r }
    $a = $Activity
    $bar = $(if ($a.Contains('bossBar')) { $a['bossBar'] } else { $null })
    $readAt = $(if ($a.Contains('bossBarReadAt')) { [long]$a['bossBarReadAt'] } else { [long]0 })
    $reads = $(if ($a.Contains('bossBarReads')) { $a['bossBarReads'].list } else { $null })
    if ($NowMs -gt 0 -and $readAt -gt 0 -and ($NowMs - $readAt) -gt 8000) {
        $r['state'] = 'stale'; $r['note'] = 'last seen ' + [int][math]::Floor(($NowMs - $readAt) / 1000) + ' s ago'
    } elseif (-not $bar) {
        $r['state'] = 'pending'; $r['note'] = 'reading its bar'
    } elseif ($reads -and $reads.Count) {
        $x = $reads[$reads.Count - 1]
        $xf = [double]$x.fill
        if ([math]::Abs($xf - [double]$bar.fill) -gt 0.04 -or ($x.colour -ne $bar.colour -and $xf -lt [double]$bar.fill)) { $r['state'] = 'pending'; $r['note'] = 'checking the bar' }
    }
    return $r
}

function Get-PantheonLiveAssassinRingCore {
    # (2026-12-14, the owner's ask) An Assassination's boss once it has come in, for the rest of the mission: one ring.
    # Outside, its health (the boss bar the screen shows, Activity.bossBar @{ fill; colour; at }, in the bar's own colour:
    # gold armour, red health); for Kigah's Thumper, inside it, its 9 armour plates in segments (as the screen shows them,
    # Activity.bossPlates @{ left; at }, else from the mines in the log). Once beaten it stays, "defeated" (the owner).
    # @{ pct; title; sub; colour; label; inner } (inner: @{ pct; segments; colour } or $null), or $null when no such boss.
    param($Activity)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing' -or -not $a.Contains('assassinBoss')) { return $null }
    $bo = $a['assassinBoss']
    $mines = $(if ($a.Contains('thumperMines')) { [int]$a['thumperMines'] } else { 0 })
    if ($a.Contains('thumperWon')) { $bo['done'] = $true }
    $n = [int]$bo['plates']
    $grey = @(150, 152, 150); $silver = @(205, 210, 220)
    if ($bo['done']) {
        return @{ pct = 0; title = [string]$bo.name; sub = 'defeated'; colour = $grey; label = 'Dead'; inner = $(if ($n) { @{ pct = 0; segments = $n; colour = $silver } } else { $null }) }
    }
    $bar = $(if ($a.Contains('bossBar')) { $a['bossBar'] } else { $null })
    $seen = $(if ($a.Contains('bossPlates')) { $a['bossPlates'] } else { $null })
    $cols = @{ armour = @(217, 163, 54); health = @(214, 48, 48); shield = @(0, 200, 240); overshield = @(170, 90, 220); grey = $grey }
    # Phase 1 is over once the plates are being broken (shown, or a mine in), or the bar has gone grey.
    $p1done = [bool]$n -and ($mines -gt 0 -or $seen -or ($bar -and $bar.colour -eq 'grey'))
    $hp = $(if ($p1done) { 0 } elseif ($bar) { [int][math]::Round(100.0 * [math]::Max(0.0, [math]::Min(1.0, [double]$bar.fill))) } else { 100 })
    $hc = $(if ($p1done) { $grey } elseif ($bar -and $cols.ContainsKey([string]$bar.colour)) { $cols[[string]$bar.colour] } else { $cols.armour })
    # (2026-12-14, the owner: "This last boss should also have double rings since it has two phases") A boss with two
    # health phases (the twins): phase 1 outside, phase 2 inside, each its own bar.
    if (-not $n -and [int]$bo['phases'] -eq 2) {
        $st = [int]$bo['stage']; $ph = $(if ($bo['phase']) { [string]$bo['phase'] } else { 'its health' })
        $cur = $(if ($bar -and [int]$bar.stage -eq [math]::Max(1, $st)) { $bar } else { $null })
        $v = $(if ($ph -eq 'execute') { 0 } elseif ($cur) { [int][math]::Round(100.0 * [math]::Max(0.0, [math]::Min(1.0, [double]$cur.fill))) } else { 100 })
        $vc = $(if ($cur -and $cols.ContainsKey([string]$cur.colour)) { $cols[[string]$cur.colour] } else { $cols.health })
        if ($st -ge 2) { return @{ pct = 0; title = [string]$bo.name; sub = "phase 2: $ph"; colour = $grey; label = "$v%"; inner = @{ pct = $v; segments = 0; colour = $vc }; fromBar = ($ph -ne 'execute' -and -not $bo['away']) } }
        return @{ pct = $v; title = [string]$bo.name; sub = "phase 1: $ph"; colour = $vc; label = "$v%"; inner = @{ pct = 100; segments = 0; colour = $vc }; fromBar = $true }
    }
    if (-not $n) { return @{ pct = $hp; title = [string]$bo.name; sub = $(if ($bo['phase']) { [string]$bo['phase'] } else { 'its health' }); colour = $hc; label = "$hp%"; inner = $null; fromBar = $true } }
    $left = $(if ($seen) { [math]::Min($n, [int]$seen.left) } else { [math]::Max(0, $n - $mines) })
    $inner = @{ pct = [int][math]::Round(100.0 * $left / $n); segments = $n; colour = $silver }
    if ($p1done) { return @{ pct = 0; title = [string]$bo.name; sub = "plates: $left of $n left, hit its mines back"; colour = $hc; label = "$left/$n"; inner = $inner } }
    return @{ pct = $hp; title = [string]$bo.name; sub = "phase 1: its health"; colour = $hc; label = "$hp%"; inner = $inner; fromBar = $true }
}

# (2026-12-27, the owner: "Pantheon needs to know when the player has the pause menu up so that it doesn't skew life
# support estimates and kills per minute calculations, as well as other life estimates") Alone, the Esc menu stops the
# game, and the log's clock runs on: two stays of 58 and 94 s had not one enemy, capsule or timer in them. In a squad the
# mission goes on. A stay runs from 'CmdShowPauseMenu' (once TopMenu.swf is made) to "HudRedux.lua: DBG: HudVis 0", by the log's own times (that
# second line is read 2 to 5 s late); without it, to the controls going back to the player for good. Nothing says that
# the game stopped: an enemy made more than 2 s after the menu opened means that it did not, and the stay is dropped.
$script:LivePauseSlackMs = 2000
# What is measured from a time the log gave, or runs up to one: moved on by the stay's length, so that every time since
# or left worked out from them leaves the stay out. Times that are shown or kept as times of day are not among them.
$script:LivePauseMoves = @{
    objective = @('clockAt', 'stageAt', 'nextWaveAt')
    detail = @('digAt', 'roundAt', 'stormAt', 'crateAt', 'crateUntil', 'twinPhaseAt', 'squadAt', 'stateAt', 'activeAt', 'attackedAt')
    job = @('clockFrom'); mission = @('fastUntil', 'mechReadyAt')
}

function Open-PantheonLivePause {
    param($Activity, [long]$At)
    $a = $Activity
    if (-not $a -or -not $At -or $a.kind -ne 'mission' -or $a.state -ne 'playing' -or [int]$a.squad -gt 1) { return }
    if ($a.Contains('pausedAt') -and $a['pausedAt']) {
        if (-not $a['pauseLeftAt']) { return }
        Close-PantheonLivePause -Activity $a -At ([long]$a['pauseLeftAt'])
    }
    $a['pausedAt'] = $At; $a['pauseLeftAt'] = [long]0
}

function Close-PantheonLivePause {
    # -At: when the stay ended; -Drop: the game was not stopped.
    param($Activity, [long]$At = 0, [switch]$Drop)
    $a = $Activity
    if (-not $a -or -not $a.Contains('pausedAt') -or -not $a['pausedAt']) { return }
    $from = [long]$a['pausedAt']; $a['pausedAt'] = [long]0; $a['pauseLeftAt'] = [long]0
    if ($Drop -or $At -le $from) { return }
    if (-not $a.Contains('pauses')) { $a['pauses'] = New-Object System.Collections.ArrayList }
    [void]$a['pauses'].Add(@{ from = $from; to = $At })
    foreach ($set in @(@{ of = $a.objective; keys = $script:LivePauseMoves.objective }, @{ of = $a.objective['detail']; keys = $script:LivePauseMoves.detail }, @{ of = $a.job; keys = $script:LivePauseMoves.job }, @{ of = $a; keys = $script:LivePauseMoves.mission })) {
        if (-not $set.of) { continue }
        foreach ($k in $set.keys) { if ($set.of.Contains($k) -and $set.of[$k]) { $set.of[$k] = [long]$set.of[$k] + $At - $from } }
    }
}

function Get-PantheonLivePausedMs {
    # How long the game stood still between two times, a stay still open included.
    param($Activity, [long]$From, [long]$To)
    $a = $Activity; $ms = [long]0
    if (-not $a) { return $ms }
    if ($a.Contains('pauses')) { foreach ($p in $a['pauses']) { $ms += [Math]::Max([long]0, [Math]::Min($To, [long]$p.to) - [Math]::Max($From, [long]$p.from)) } }
    if ($a.Contains('pausedAt') -and $a['pausedAt']) {
        $end = $(if ($a['pauseLeftAt']) { [Math]::Min($To, [long]$a['pauseLeftAt']) } else { $To })
        $ms += [Math]::Max([long]0, $end - [Math]::Max($From, [long]$a['pausedAt']))
    }
    return $ms
}

function Get-PantheonLivePlayMs {
    # The time played between two times: the clock's, less the pauses.
    param($Activity, [long]$From, [long]$To)
    return ($To - $From - (Get-PantheonLivePausedMs -Activity $Activity -From $From -To $To))
}

function Get-PantheonLiveBossRing {
    # (2026-12-12, the owner's ask: "stay on screen during eligible missions, and say how quickly the boss was killed")
    # What the boss ring over the game shows, for the whole of a mission bosses come in: @{ pct; title; sub; note } or
    # $null when none can come. A boss up: full, its name and how long it has been up; announced: full, on its way;
    # otherwise the chance in the next minute (0 while it cannot be worked out). note: the last boss's kill time.
    param($Activity, [long]$NowMs, $Chance)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return $null }
    # (2026-12-13, the owner: "non-steel path missions should have the boss meter removed") Steel Path only.
    if (-not $a.steelPath) { return $null }
    $mmss = { param([double]$s) $s = [math]::Max(0, [math]::Round($s)); '{0}:{1:00}' -f [int][math]::Floor($s / 60), [int]($s % 60) }
    $up = $null; $done = $null
    for ($i = $a.bosses.Count - 1; $i -ge 0; $i--) { $b = $a.bosses[$i]; if (-not $b.killedAt) { if (-not $up) { $up = $b } } elseif (-not $done) { $done = $b } }
    $note = $null
    if ($done) { $note = $(if ($done.escaped) { "Last got away after $(& $mmss ((Get-PantheonLivePlayMs -Activity $a -From $done.spawnedAt -To $done.killedAt) / 1000))" } elseif ($done.spawnedAt) { "Last killed in $(& $mmss ((Get-PantheonLivePlayMs -Activity $a -From $done.spawnedAt -To $done.killedAt) / 1000))" } else { $null }) }
    if ($up) {
        if ($script:LiveBossWarnings.ContainsKey([string]$up.name)) { $note = 'Beware: ' + $script:LiveBossWarnings[[string]$up.name] }
        # (2026-12-14, the owner: "more resilient to freezing") clocks: the overlay counts the time itself from these, so it
        # keeps going while the helper is busy.
        $since = [long]$up.spawnedAt + (Get-PantheonLivePausedMs -Activity $a -From ([long]$up.spawnedAt) -To $NowMs)
        return @{ pct = 100; title = [string]$up.name; sub = "up for $(& $mmss (($NowMs - $since) / 1000))"; note = $note; clocks = @(@{ field = 'sub'; text = 'up for {t}'; from = $since }) }
    }
    if ($null -ne $a.pendingBossLevel) { return @{ pct = 100; title = 'Boss'; sub = 'on its way'; note = $note } }
    $f = Get-PantheonLiveForecast -Activity $a
    if (-not $f.boss -and (-not $a.bosses.Count -or (Test-PantheonLiveRailJob -Activity $a))) { return $null }
    $pct = $(if ($Chance) { [int][math]::Round(100 * $Chance.now) } else { 0 })
    # (2026-12-18, the play watch: "0% Boss / in the next minute" right after a kill, while the forecast still put it
    # minutes away) Until the likely minute the ring says when it is ("likely in m:ss", counted by the overlay); from then on the
    # ring's share is the chance in the next minute, and it says so.
    if ($f.boss -and $f.boss['likelyFrom'] -and $NowMs -lt [long]$f.boss.likelyFrom) {
        return @{ pct = $pct; title = 'Boss'; sub = "likely in $(& $mmss (([long]$f.boss.likelyFrom - $NowMs) / 1000))"; note = $note; clocks = @(@{ field = 'sub'; text = 'likely in {t}'; to = [long]$f.boss.likelyFrom; after = 'chance in the next minute' }) }
    }
    return @{ pct = $pct; title = 'Boss'; sub = 'chance in the next minute'; note = $note }
}

function Get-PantheonLiveRainRing {
    # (2026-12-12, the owner's ask: the boss ring's things for Black Rain) In a mission rain can fall in: falling, for
    # how long, or the chance in the next minute; note: when the next is likely. The log has no end: it is taken
    # as 30 s after the last sign (a Vulchie spawning, an enemy dying in its enrage), and never under a minute. The
    # owner's Fornax survival, 2026-12-12: signs from 13816 to 13885 (log seconds), the rain seen to stop at about
    # 13908, so 92 s. (2026-12-26) Signs of one rain came up to 28 s apart, and once 57 s right after its first: with 25 s
    # the ring fell to 0% in the middle of a rain and came back.
    param($Activity, [long]$NowMs, $Chance)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing' -or -not $a.Contains('blackRain') -or -not $a.blackRain.possible) { return $null }
    $r = $a.blackRain
    $mmss = { param([double]$s) $s = [math]::Max(0, [math]::Round($s)); '{0}:{1:00}' -f [int][math]::Floor($s / 60), [int]($s % 60) }
    $falling = $r.lastStart -and $r['lastSign'] -and (($NowMs - [long]$r.lastSign) -lt 30000 -or ($NowMs - [long]$r.lastStart) -lt 60000)
    # (2026-12-12, the owner: "we don't need estimations for how long it lasted, just when it happens and next time it
    # will happen") note: when the next is likely, from the forecast's window (no fixed timer: 266 to 494 s apart).
    $note = $null
    $f = Get-PantheonLiveForecast -Activity $a
    if ($f.rain) {
        $note = $(if ($NowMs -lt $f.rain.likely) { "Next in about $(& $mmss (($f.rain.likely - $NowMs) / 1000))" } elseif ($NowMs -lt $f.rain.to) { 'Next any moment' } else { 'Next overdue' })
    }
    # (2026-12-14, the owner: "more resilient to freezing") clocks: the overlay counts these itself (see the boss ring).
    $clocks = New-Object System.Collections.ArrayList
    if ($f.rain -and $NowMs -lt $f.rain.likely) { [void]$clocks.Add(@{ field = 'note'; text = 'Next in about {t}'; to = [long]$f.rain.likely; after = 'Next any moment' }) }
    if ($falling) { [void]$clocks.Add(@{ field = 'sub'; text = 'falling for {t}'; from = [long]$r.lastStart }); return @{ pct = 100; title = 'Black Rain'; sub = "falling for $(& $mmss (($NowMs - [long]$r.lastStart) / 1000))"; note = $note; clocks = @($clocks) } }
    $pct = $(if ($Chance) { [int][math]::Round(100 * $Chance.now) } else { 0 })
    # (2026-12-18, the play watch: "in the next minute" read as a time while the note said "Next in about m:ss") The
    # share is a chance, and the line says so.
    return @{ pct = $pct; title = 'Black Rain'; sub = 'chance in the next minute'; note = $note; clocks = @($clocks) }
}

# (2026-12-15) A chance curve goes by its gaps and their smoothing alone, not by the moment its window began: each is
# worked out once and kept for as long as the helper runs (five sets of gaps in all). Before, a curve was worked out
# again for every boss, 0.7 s each. Nobody changes a curve once made.
$script:LiveChanceCurves = @{}

function Get-PantheonLiveLeftShare {
    # (2026-12-15) The share of the gaps still to come $T seconds after the window's base, each gap smoothed by $Bw
    # seconds (the share of a normal curve above a point; Abramowitz and Stegun 7.1.26). The arithmetic of
    # Get-PantheonLiveBossChance's three script blocks, to the operation, in one loop: calling each other they took
    # 6 ms at every look, twice a second, and 0.7 s for a curve.
    param([double]$T, $Gaps, [double]$Bw)
    $s = 0.0
    $root = [Math]::Sqrt(2)
    foreach ($x in $Gaps) {
        [double]$z = ($T - $x) / $Bw
        $u = 1 / (1 + 0.3275911 * [Math]::Abs($z) / $root)
        $y = 1 - (((((1.061405429 * $u - 1.453152027) * $u) + 1.421413741) * $u - 0.284496736) * $u + 0.254829592) * $u * [Math]::Exp(-$z * $z / 2)
        if ($z -ge 0) { $s += 1 - ((1 + $y) / 2) } else { $s += 1 - ((1 - $y) / 2) }
    }
    return $s / $Gaps.Count
}

function Get-PantheonLiveBossChance {
    # (2026-12-13, the owner: the ring should near full as a spawn becomes imminent; over 10 s it stayed near 20%.)
    # The chance a boss comes in the next minute (as heimdall.js's heimdallBossChance): from the gaps seen (seconds
    # from the window's base), each smoothed by 25 s, the share of those still to come that come within 10 s, kept
    # rising. Returns @{ now (0..1); at (seconds since the base); end; curve (every 5 s) } or $null. Curve: a cached one
    # (same base), as it only changes when a boss comes.
    param($Window, [long]$NowMs, $Curve)
    if (-not $Window -or -not $Window['gaps'] -or -not $Window['base']) { return $null }
    $gaps = @($Window.gaps); $bw = 25.0
    # (Max(0.0, ...): with an int 0, PowerShell picks the whole-number Max and every chance came out 0.)
    $p = { param([double]$t) $l = Get-PantheonLiveLeftShare -T $t -Gaps $gaps -Bw $bw; if ($l -lt 1e-4) { 0.99 } else { [Math]::Min(0.99, [Math]::Max(0.0, ($l - (Get-PantheonLiveLeftShare -T ($t + 60) -Gaps $gaps -Bw $bw)) / $l)) } }
    $end = ($gaps | Measure-Object -Maximum).Maximum + 60
    if (-not $Curve) {
        $curveKey = "$bw|" + ($gaps -join ',')
        if ($script:LiveChanceCurves.ContainsKey($curveKey)) { $Curve = $script:LiveChanceCurves[$curveKey] }
        else {
            $top = 0.0; $Curve = @(for ($t = 0; $t -le $end; $t += 5) { $top = [Math]::Max($top, (& $p $t)); $top })
            $script:LiveChanceCurves[$curveKey] = $Curve
        }
    }
    $at = [Math]::Max(0.0, ($NowMs - [long]$Window.base) / 1000.0)   # (0.0: a whole-number 0 made the seconds whole too)
    $i = [int][Math]::Min($Curve.Count - 1, [Math]::Floor($at / 5))
    return @{ now = [Math]::Max([double]$Curve[$i], (& $p $at)); at = $at; end = $end; curve = $Curve }
}

function Format-PantheonLiveMinutes {
    # Seconds in words for the timeline: "40 s", "4 min", "6½ min".
    param([double]$Seconds)
    if ($Seconds -lt 90) { return "$([math]::Max(0, [math]::Round($Seconds))) s" }
    $half = [math]::Round($Seconds / 30) / 2
    return $(if ($half -ne [math]::Floor($half)) { "$([math]::Floor($half))$([char]0x00BD) min" } else { "$half min" })
}

function Update-PantheonLiveForecast {
    # Once a window opens, a warning over the game (once per window): the next boss or Black Rain is due. Only once
    # the log is read up to now: while an old log is read, a window that seems open is long past.
    param($Live, [long]$NowMs)
    if ([long]$Live.offset -lt [long]$Live.fileLength) { return }
    if (-not $Live.caughtUpAt) { $Live.caughtUpAt = $NowMs }
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return }
    # (2026-12-15) A relic reward screen whose rewards have not come after it opened. (2026-12-26) 90 s, was 30: they
    # came after 20, 42 and 60 s in 3 of 18 rounds, and the log's line of them can be written 15 s late.
    if ($a.Contains('relicScreenAt') -and $a['relicScreenAt'] -and -not $a['relicScreenWarned'] -and [long]$a['relicScreenAt'] -ge [long]$Live.caughtUpAt - 90000 -and ($NowMs - [long]$a['relicScreenAt']) -ge 90000) {
        $a['relicScreenWarned'] = $true
        Add-PantheonLiveEvent -Live $Live -At $NowMs -Kind 'fissure' -Text 'The relic reward screen opened but its rewards never came (a game bug; the squad may be stuck)' -Notify
    }
    $f = Get-PantheonLiveForecast -Activity $a
    # (2026-12-12) A window already open when this helper caught up was warned of by the helper before it (Pantheon
    # restarted, or updated, mid-mission): it is not warned of again. Like the toasts, nothing from before is shown.
    if ($f.boss -and $f.boss.likelyFrom -lt $Live.caughtUpAt) { $a.forecastWarned.boss = $f.boss.from }
    if ($f.rain -and $f.rain.from -lt $Live.caughtUpAt) { $a.forecastWarned.rain = $f.rain.from }
    if ($f.boss -and $NowMs -ge $f.boss.likelyFrom -and $NowMs -lt $f.boss.likelyTo -and $a.forecastWarned.boss -ne $f.boss.from) {
        $a.forecastWarned.boss = $f.boss.from
        Add-PantheonLiveEvent -Live $Live -At $NowMs -Kind 'forecast' -Text 'A boss is most likely to spawn in the next minute' -Notify
    }
    # (2026-12-13) A timed bounty: warned at 1 minute and at 30 seconds left (each once; not for a time already past when
    # this helper caught up).
    $bc = Get-PantheonLiveBountyClock -Activity $a -NowMs $NowMs
    if ($bc) {
        # A warning is given only near its moment (within 10 s): one long past, as when the helper starts late, is skipped.
        foreach ($w in 60, 30) {
            if ($bc.seconds -le $w -and (-not [int]$a.job.warned -or [int]$a.job.warned -gt $w)) {
                $a.job.warned = $w
                if ($bc.seconds -gt $w - 10) { Add-PantheonLiveEvent -Live $Live -At $NowMs -Kind 'alert' -Text ('Bounty: ' + $(if ($w -eq 60) { '1 minute' } else { '30 seconds' }) + ' left to finish') -Notify }
            }
        }
    }
    if ($f.rain -and $NowMs -ge $f.rain.from -and $NowMs -lt $f.rain.to -and $a.forecastWarned.rain -ne $f.rain.from) {
        $a.forecastWarned.rain = $f.rain.from
        Add-PantheonLiveEvent -Live $Live -At $NowMs -Kind 'forecast' -Text "Black Rain is due: it usually starts within $(Format-PantheonLiveMinutes (($f.rain.to - $NowMs) / 1000))" -Notify
    }
}

function Close-PantheonLiveActivity {
    param($Live, [long]$At)
    if (-not $Live.activity) { return }
    if (-not $Live.activity.endedAt) { $Live.activity.endedAt = $At }
    if ($Live.activity.state -ne 'ended') { $Live.activity.state = 'ended' }
    $Live.previous = $Live.activity
    $Live.activity = $null
}

function ConvertTo-PantheonLiveFactionName {
    # A faction as the game codes it (FC_ taken off), in words: the shared vocabulary's name (normalise A, 2026-12-19:
    # was its own list); a code it does not know yet in words of its own.
    param([string]$Code)
    $name = [string](Get-PantheonVocabName faction ('FC_' + $Code))
    if ($name) { return $name }
    return (Get-Culture).TextInfo.ToTitleCase(($Code -replace '_', ' ').ToLower())
}

function Start-PantheonLiveActivity {
    param($Live, [string]$Kind, [string]$Name, [long]$At)
    if ($Live.activity) { Close-PantheonLiveActivity -Live $Live -At $At }
    # A new place loaded: a Portau game still open was left without the log saying so (the owner's game of 2026-12-11,
    # left at 0-2 before a mission: the table was looked for and the panel shown through the whole mission).
    if ($Live.portau -and $Live.portau.on -and $At -gt [long]$Live.portau.startedAt) { $Live.portau.on = $false; $Live.portau.endedAt = $At; $Live.portau.outcome = 'left' }
    $Live.activity = New-PantheonLiveActivity -Kind $Kind -Name $Name -At $At
    # (2026-12-18) A level that finished loading just before (a client's mission, a hub: the line that starts the place
    # comes under a second after its level's) is this place's: it moves over, as its first level.
    if ($Live.Contains('level') -and $Live.level -and $At -ge [long]$Live.level.at -and ($At - [long]$Live.level.at) -le 5000) {
        $Live.level.activity = $Kind
        $Live.activity['levels'] = New-Object System.Collections.ArrayList
        [void]$Live.activity['levels'].Add(@{ seq = $Live.level.seq; at = [long]$Live.level.at; path = $Live.level.path; name = $Live.level.name })
        if ($Live.previous -and $Live.previous.Contains('levels') -and $Live.previous['levels'].Count -and [int]$Live.previous['levels'][$Live.previous['levels'].Count - 1].seq -eq [int]$Live.level.seq) { $Live.previous['levels'].RemoveAt($Live.previous['levels'].Count - 1) }
    }
    # (2026-12-15) A client's MissionInfo, read just before (its faction and enemy levels).
    if ($Kind -eq 'mission') { Use-PantheonLiveClientInfo -Live $Live -A $Live.activity -At $At }
    return $Live.activity
}

function Use-PantheonLiveClientInfo {
    # (2026-12-15) A client's MissionInfo (its faction and enemy levels), read within the last 2 min, given to the
    # mission: when it starts, or when it begins play (a bounty's "Mission name" line starts it before that is read).
    # Its lines have no time of their own, so they carry an earlier line's: a bounty's came 40 s after its name.
    param($Live, $A, [long]$At)
    if (-not $A -or -not $Live.Contains('clientInfo') -or -not $Live.clientInfo -or ($At - [long]$Live.clientInfo.at) -gt 120000) { return }
    $ci = $Live.clientInfo; $Live['clientInfo'] = $null
    $A['client'] = -not ($ci.Contains('host') -and $ci['host'])   # only a client's log has its MissionInfo in JSON (a hub start's is the host's own)
    # (2026-12-18) The players whose Warframes came just before the start (the host's, a moment before): in the squad.
    if ($Live.Contains('preAvatars') -and $A.Contains('players')) {
        foreach ($pa in @($Live['preAvatars'])) { if (($At - [long]$pa.at) -le 30000 -and -not ($A.players -contains $pa.who)) { [void]$A.players.Add($pa.who) } }
        $A.squad = $A.players.Count
    }
    if ($Live.Contains('preAvatars')) { $Live['preAvatars'] = @() }
    # (2026-12-18) The Steel Path's level aura in it: named as the star chart names it ("Silica (Perita) - THE STEEL PATH").
    if ($ci.Contains('sp') -and $ci['sp']) {
        $A.steelPath = $true
        if ($A.name -and ([string]$A.name) -notmatch 'STEEL PATH') { $A.name = "$($A.name) - THE STEEL PATH" }
    }
    if ($ci.faction) { $A.faction = ConvertTo-PantheonLiveFactionName -Code $ci.faction }
    # (2026-12-16) Levels of 999 are no levels (Icebind's MissionInfo says 999 for every enemy).
    if ($null -ne $ci.min -and [int]$ci.min -lt 999) { $A.enemyLevels = @{ min = $ci.min; max = $(if ($null -ne $ci.max) { $ci.max } else { $ci.min }) } }
    # (2026-12-16) Icebind: its MissionInfo's metadata (JSON in a string) says KuvaPath and what the run holds.
    if ($ci.Contains('meta') -and $ci.meta) {
        $md = $null
        try { $md = ([string]$ci.meta -replace '\\"', '"') | ConvertFrom-Json } catch { $md = $null }
        if ($md -and $md.PSObject.Properties['KuvaPath'] -and $md.KuvaPath) { Set-PantheonLiveIcebind -Live $Live -A $A -Md $md -Tiles ([string]$ci['kp']) -Type $(if ($A.missionType) { [string]$A.missionType } else { [string]$ci['mt'] }) -At $At }
    }
}

# (2026-12-23, the owner's Elite Deep Archimedea) Archimedea chains as the log tells them. The chain's missions after
# the first are named as the game names the first ("Mission name: Deep Archimedea (Deimos)").
$script:LiveConquestNames = @{ CT_LAB = 'Deep Archimedea (Deimos)'; CT_HEX = ('"Temporal Archimedea (H\u00F6llvania)"' | ConvertFrom-Json) }
# A risk variable's class, as the log names it when the mission loads ("Game [Info]: /Lotus/Types/Gameplay/EntratiLab/
# LabConquest/MissionConditions/BlackHoleEMPConditionAura"), to its code in conquestData. Only pairs seen in one log
# (2026-12-22, an Elite Temporal and an Elite Deep chain, host): the class loaded at each later mission was the code its
# CD_HARD lists and CD_NORMAL does not (Quicksand, BalloonFest, EMPBlackHole), or one both list (JadeSpring,
# AntiMaterialWeapons). (2026-12-23) The owner's next Elite Deep chain, mission 3: DeflectorsConditionAura (Deflectors,
# CD_HARD only) and ExplosiveCrawlersConditionItem (both lists). A class not here says nothing.
$script:LiveConquestRiskClasses = @{
    AntimaterialWeaponsConditionItem = 'AntiMaterialWeapons'; BlackHoleEMPConditionAura = 'EMPBlackHole'
    QuicksandConditionItem = 'Quicksand'; JadeSpringAura = 'JadeSpring'; BalloonFestConditionAura = 'BalloonFest'
    DeflectorsConditionAura = 'Deflectors'; ExplosiveCrawlersConditionItem = 'ExplosiveCrawlers'
}
# The chain in a "Host loading {...}" line: its conquestData (JSON in a string) as { type; tier; missions: [{ type;
# faction; deviation; normal: risks; hard: risks }] }, or $null when it cannot be read.
function Read-PantheonLiveConquestChain {
    param([string]$Json)
    try {
        $o = ('{' + $Json + '}') | ConvertFrom-Json
        $cd = ([string]$o.conquestData) | ConvertFrom-Json
        $ms = @(@($cd.Missions) | ForEach-Object {
            $n = @($_.difficulties | Where-Object { $_.type -eq 'CD_NORMAL' })[0]; $h = @($_.difficulties | Where-Object { $_.type -eq 'CD_HARD' })[0]
            @{ type = [string]$_.missionType; faction = [string]$_.faction; deviation = $(if ($h) { [string]$h.deviation } elseif ($n) { [string]$n.deviation } else { '' })
               normal = @($(if ($n) { @($n.risks) })); hard = @($(if ($h) { @($h.risks) })) } })
        $tier = $(if ($o.PSObject.Properties['labTier']) { $o.labTier } elseif ($o.PSObject.Properties['hexTier']) { $o.hexTier } else { $null })
        return @{ type = [string]$cd.Type; tier = $tier; missions = $ms }
    } catch { return $null }
}
# An Archimedea mission's place in its chain ("Host - Setting Netvar CurrentMissionCount: 1" is the second) and, where
# the log shows it, whether the chain is Elite: a risk only its Elite (CD_HARD) list has was loaded with the mission, or
# (Temporal only) its enemies' levels are those the game's screen gives Elite (475 - 500) or not (350 - 375), as
# app/js/engine/archimedea.js has them. Else it is not said: the first mission loads no risk classes, and a Deep
# Archimedea's normal levels are not known.
function Set-PantheonLiveArchimedea {
    param($A, [string]$Kind, [int]$N)
    if (-not $A.Contains('archimedea') -or -not $A['archimedea']) { $A['archimedea'] = @{ kind = $Kind; n = $N; of = 3; elite = $null; deviation = $null; risks = @() } }
    $ar = $A['archimedea']; $ar.n = $N
    $cq = $(if ($A.Contains('conquest')) { $A['conquest'] } else { $null })
    $ms = $(if ($cq -and $cq.chain) { @($cq.chain.missions) } else { @() })
    if ($ms.Count) { $ar.of = $ms.Count }
    $mi = $(if ($N -ge 1 -and $N -le $ms.Count) { $ms[$N - 1] } else { $null })
    if ($mi) {
        $ar.deviation = $mi.deviation
        $hardOnly = @($mi.hard | Where-Object { $mi.normal -notcontains $_ })
        $seen = @($cq.loaded | ForEach-Object { $(if ($script:LiveConquestRiskClasses.ContainsKey([string]$_)) { $script:LiveConquestRiskClasses[[string]$_] }) } | Where-Object { $_ })
        if (@($hardOnly | Where-Object { $seen -contains $_ }).Count) { $ar.elite = $true; $ar.risks = @($mi.hard) }
    }
    if ($null -eq $ar.elite -and $Kind -eq 'CT_HEX' -and $A.Contains('enemyLevels') -and $A.enemyLevels) {
        if ([int]$A.enemyLevels.min -ge 475) { $ar.elite = $true } elseif ([int]$A.enemyLevels.max -le 375) { $ar.elite = $false }
    }
    if ($mi -and $null -ne $ar.elite -and -not @($ar.risks).Count) { $ar.risks = @($(if ($ar.elite) { $mi.hard } else { $mi.normal })) }
}

# (2026-12-18) Whether a settings line belongs to the settings of a job or drive started in a hub ('plainsInfo'), kept
# for it: within 2 min of its "Host entering plains" line, while no mission is being played (a mission picked in the hub
# and still loading may be a pick left for the drive; the drive's own start takes them).
function Test-PantheonLiveHubStartInfo {
    param($Live, $A, [long]$At)
    # (2026-12-23) An Archimedea chain's next mission's block ('conquestInfo') is written while the last one may still
    # be the one played: it is the next one's all the same.
    return [bool]($Live.Contains('clientInfo') -and $Live.clientInfo -and $Live.clientInfo['host'] -and ($At - [long]$Live.clientInfo.at) -le 120000 -and ($Live.clientInfo['conquest'] -or -not ($A -and $A.kind -eq 'mission' -and $A.state -eq 'playing')))
}

# (2026-12-16) A code's words: "VoidEnergyOverload" "Void Energy Overload", "OrokinTowerDerelict" "Orokin Tower Derelict".
function ConvertTo-PantheonLiveWords {
    param([string]$Code)
    $labels = Get-PantheonLiveLabels
    if ($Code -and $labels.ContainsKey($Code)) { return $labels[$Code] }
    return ((ConvertTo-PantheonBareCode -Code $Code) -creplace '([a-z0-9])([A-Z])', '$1 $2' -creplace '([A-Z]+)([A-Z][a-z])', '$1 $2').Trim()
}

# (2026-12-16, asked: "The icebind can be any changing set of mission faction and objective types on any tileset";
# "Keep the whole squad's personal complications too") An Icebind run from the Yuvan Peak relay, as a client's
# MissionInfo gives it: named by its objective, faction and tileset ("Icebind: Survival, Corpus (Orokin Moon)", the
# tileset from its level, /Lotus/Levels/Proc/KuvaPath/KPOrokinMoonSurvival, the objective's word taken off), and its
# metadata kept on the mission (icebind: events, complications, each player's personal modifiers, the player's own as
# you) and told on the timeline. Players' names are kept only here, as the downs' are.
function Set-PantheonLiveIcebind {
    param($Live, $A, $Md, [string]$Tiles, [string]$Type, [long]$At)
    # (2026-12-16, review) Its own name ($Type and $type are one variable), in words the same in every culture.
    $objName = [Globalization.CultureInfo]::InvariantCulture.TextInfo.ToTitleCase(($Type -replace '^MT_', '' -replace '_', ' ').ToLowerInvariant())
    $tile = ''
    if ($Tiles) {
        $tw = @((ConvertTo-PantheonLiveWords -Code $Tiles) -split ' ')
        $last = [string]$tw[-1]
        if ($tw.Count -gt 1 -and $last.Length -ge 4 -and ($objName -replace ' ', '').ToLowerInvariant().Contains($last.Substring(0, [Math]::Min(5, $last.Length)).ToLowerInvariant())) { $tw = @($tw[0..($tw.Count - 2)]) }
        $tile = $tw -join ' '
        # (2026-12-26, asked: "proper english, not weird code labels") Its place on the star chart where its rooms have one:
        # "Lua", which the game's code calls the Orokin Moon.
        $labels = Get-PantheonLiveLabels; $own = $tile -replace ' ', ''
        if ($labels.ContainsKey($own)) { $tile = $labels[$own] }
    }
    $parts = @(@($objName, [string]$A['faction']) | Where-Object { $_ })
    $A.name = 'Icebind' + $(if ($parts.Count) { ': ' + ($parts -join ', ') } else { '' }) + $(if ($tile) { " ($tile)" } else { '' })
    $ev = @(@($Md.PSObject.Properties['Events'] | ForEach-Object { $_.Value }) | ForEach-Object { $_ } | Where-Object { $_ } | ForEach-Object { ConvertTo-PantheonLiveWords -Code ([string]$_) })
    $cx = @(@($Md.PSObject.Properties['Complications'] | ForEach-Object { $_.Value }) | ForEach-Object { $_ } | Where-Object { $_ } | ForEach-Object { ConvertTo-PantheonLiveWords -Code ([string]$_) })
    $who = [ordered]@{}
    if ($Md.PSObject.Properties['PersonalModifiers'] -and $Md.PersonalModifiers) {
        foreach ($p in $Md.PersonalModifiers.PSObject.Properties) {
            foreach ($n in @($p.Value)) { $nm = ([string]$n -replace '\p{Co}', '').Trim(); if (-not $nm) { continue }; if (-not $who.Contains($nm)) { $who[$nm] = New-Object System.Collections.ArrayList }; [void]$who[$nm].Add((ConvertTo-PantheonLiveWords -Code $p.Name)) }
        }
    }
    $me = $(if ($Live.self) { ([string]$Live.self -replace '\p{Co}', '').Trim() } else { '' })
    $squad = @(foreach ($k in $who.Keys) { @{ name = $k; modifiers = @($who[$k]); you = [bool]($me -and $k -eq $me) } })
    $mine = @($squad | Where-Object { $_.you } | ForEach-Object { $_.modifiers } | ForEach-Object { $_ })
    $A['icebind'] = @{ type = $objName; tileset = $tile; events = $ev; complications = $cx; squad = $squad; you = $mine }
    if ($ev.Count) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text ('Icebind events: ' + ($ev -join ', ')) }
    if ($cx.Count) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text ('Complications: ' + ($cx -join ', ')) }
    if ($mine.Count) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text ('Your modifier: ' + ($mine -join ', ')) }
    $others = @($squad | Where-Object { -not $_.you } | ForEach-Object { "$($_.name): $($_.modifiers -join ', ')" })
    if ($others.Count) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'squad' -Text ('Squad modifiers: ' + ($others -join '; ')) }
}

# A companion's body as the log names it (Brysko's hound is an ability, Railjack crew are not companions).
$script:LiveCompanionBody = '^(?!Brysko)\w*(Sentinel|Pet|Kubrow|Kavat|Moa|Hound|Predasite|Vulpaphyla)Avatar\d+$'
# (2026-12-14, the owner's Racket) A companion can also be written by its kind's name in two words ("Panzer Vulpaphyla").
# (2026-12-25) A sentinel is written by its type, "Prime" and all ("Carrier Prime"); Khora's Venari likewise.
$script:LiveSentinelKind = '^(?:Prisma )?(?:Carrier|Dethcube|Diriga|Djinn|Helios|Nautilus|Oxylus|Shade|Taxon|Wyrm)(?: Prime)?$'
$script:LiveCompanionKind = '^[A-Z][a-z]+ (Vulpaphyla|Predasite|Kubrow|Kavat|Hound|Moa)$|^Venari Prime$|' + $script:LiveSentinelKind

# (s59) Words for the game's internal names, which have no text in the game data.
# A mission named by a language key, as the Fornax bounties are ("/Lotus/Language/TauMafiaBounties/
# Challenge_TauKillBlackRainEnemiesChallenge_Name"): the key's last part, in words ("Bounty: Kill Black Rain Enemies").
# Any other name is kept as written.
function ConvertTo-PantheonLiveMissionName {
    param([string]$Name)
    if ($Name -notmatch '^/Lotus/Language/') { return $Name }
    $leaf = ($Name -split '/')[-1] -replace '_Name$', '' -replace '^Challenge_', '' -replace 'Challenge$', '' -replace '^Tau(?=[A-Z])', ''
    $labels = Get-PantheonLiveLabels
    $words = $(if ($leaf -and $labels.ContainsKey($leaf)) { $labels[$leaf] } else { ($leaf -replace '_', ' ' -creplace '([a-z0-9])([A-Z])', '$1 $2').Trim() })
    if (-not $words) { return $Name }
    return $(if ($Name -match 'Bount') { "Bounty: $words" } else { $words })
}
# A challenge as the log names it, in words: "CasinoNodeBChallenge" -> "Casino node B" (a Fornax node's challenge);
# "SeasonWeeklyHardHighGround" -> "Nightwave elite weekly: High Ground"; "TauKillEximusEasyChallenge" -> "Kill Eximus
# (easy)" (a bounty's own). The game data has no names or targets for them.
# (s59) The Fornax Ante screen (TauFornaxProgression), read on the owner's game 2026-12-11 by hovering each rank: three
# hubs of five Ante ranks, each locked by one challenge. "<Hub>Node<Letter>Challenge" is that hub's Ante 1-5 (A-E);
# every count on the screen matched the account file's ChallengeProgress. Tasks and targets are the screen's own, for
# the ranks still locked then; a rank already done shows only its upgrades, so its target is not known.
$script:LiveAnteHubs = @{ Casino = 'Lastbloom Lounge'; Docks = 'Manifold 90-BF'; Junkyard = 'Elder Rustgarden' }
$script:LiveAnteTasks = @{
    CasinoNodeCChallenge   = @('Complete Spy Vaults without being detected', 15)
    CasinoNodeDChallenge   = @('Win games of Portau', 10)
    DocksNodeAChallenge    = @('Collect chips on the Fornax Ringway', 100000)
    DocksNodeBChallenge    = @('Mercy kill Aerolysts or Alkonosts', 25)
    DocksNodeCChallenge    = @('Complete bounties', 20)
    DocksNodeEChallenge    = @('Complete Assassinate missions', 10)
    JunkyardNodeAChallenge = @('Destroy Vehiculysts on the Ringway', 100)
    JunkyardNodeBChallenge = @('Destroy Dowagers', 50)
    JunkyardNodeCChallenge = @('Grapple to Anchors', 100)
    JunkyardNodeEChallenge = @('Kill Vomvalysts', 100)
}
# A challenge's target as the Ante screen gives it; $null when not known.
# (2026-12-13, the owner: name them as the game's banner does) A Nightwave act's name and task by its log key
# ("SeasonWeeklyPermanentKillEximus19" -> Eximus Eliminator XIX, "Kill 30 Eximus"), from the wiki's act table the app
# ships; acts the table lacks, as the owner's screen named them.
$script:LiveNightwaveActs = $null
$script:LiveNightwaveExtra = @{ seasonweeklyrifleoffense = @{ name = 'Rifle Offense'; task = 'Kill 150 enemies with a Primary Rifle' } }
function Get-PantheonLiveNightwaveAct {
    param([string]$Key)
    if ($null -eq $script:LiveNightwaveActs) {
        $script:LiveNightwaveActs = @{}
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\app\data\wiki\nightwave-acts.json') -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($p in $j.byPath.PSObject.Properties) { $script:LiveNightwaveActs[$p.Name] = @{ name = [string]$p.Value.name; task = [string]$p.Value.task; required = $p.Value.required } }
        } catch { Add-PantheonFault -Step 'Live: the Nightwave acts'' table' -Err $_ }
    }
    $k = $Key.ToLowerInvariant()
    if ($script:LiveNightwaveActs.ContainsKey($k)) { return $script:LiveNightwaveActs[$k] }
    if ($script:LiveNightwaveExtra.ContainsKey($k)) { return $script:LiveNightwaveExtra[$k] }
    return $null
}
# (2026-12-18) A 1999 calendar challenge ("CalendarDestroyPropsEasy") by the game's own name and task ("Starve the beast",
# "Destroy 75 Containers"; its banner reads "STARVE THE BEAST - Destroy n/75 Containers"), from the calendar table the
# app ships. The banner's count is the challenge's own so far; the feed counts this mission's steps.
$script:LiveCalendar = $null
$script:LiveHexNames = @{}   # (2026-12-25) the same table's Hex Overrides: code -> @{ name; member; kind }
function Get-PantheonLiveCalendarChallenge {
    param([string]$Key)
    if ($null -eq $script:LiveCalendar) {
        $script:LiveCalendar = @{}
        try {
            $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\app\data\wiki\calendar.json') -Raw -Encoding UTF8 | ConvertFrom-Json
            foreach ($p in $j.data.challenges.PSObject.Properties) { $script:LiveCalendar[$p.Name.ToLowerInvariant()] = @{ name = [string]$p.Value.name; task = [string]$p.Value.task } }
            foreach ($p in $j.data.overrides.PSObject.Properties) { $script:LiveHexNames[$p.Name.ToLowerInvariant()] = @{ name = [string]$p.Value.name; member = [string]$p.Value.member; kind = [string]$p.Value.kind } }
        } catch { Add-PantheonFault -Step 'Live: the calendar''s table' -Err $_ }
    }
    $k = $Key.ToLowerInvariant()
    if ($script:LiveCalendar.ContainsKey($k)) { return $script:LiveCalendar[$k] }
    return $null
}
# (2026-12-18, the play watch: "Bought Achimedean Task C") A store item bought from a hub's own shop window, which writes
# only its path: a syndicate's commission ("/Packages/Tasks/Zariman/AchimedeanTaskC", the game's own spelling of
# Archimedean Yonta) as "Archimedean Yonta's task C"; a ware named in the shop tables the app ships by its name there
# ("SumpDaxBowSkin": "Dazannah Bow Skin"); else its path's last part in words.
$script:LivePurchaseNames = $null
$script:LiveTaskGivers = @{ Achimedean = 'Archimedean Yonta' }
function ConvertTo-PantheonLivePurchaseName {
    param([string]$Item)
    if ($Item -cmatch '/Packages/Tasks/\w+/(?<who>[A-Z][a-z]+)Task(?<l>[A-Z])$') {
        $who = $(if ($script:LiveTaskGivers.ContainsKey($Matches.who)) { $script:LiveTaskGivers[$Matches.who] } else { $Matches.who })
        return "$who's task $($Matches.l)"
    }
    if ($null -eq $script:LivePurchaseNames) {
        $script:LivePurchaseNames = @{}
        foreach ($f in 'shops-seen.json', 'wiki\shops.json') {
            try {
                $j = Get-Content -LiteralPath (Join-Path $PSScriptRoot "..\app\data\$f") -Raw -Encoding UTF8 | ConvertFrom-Json
                foreach ($s in $j.shops.PSObject.Properties) { foreach ($w in @($s.Value.wares)) { foreach ($t in @($w.types)) { if ($t -and $w.name -and -not $script:LivePurchaseNames.ContainsKey([string]$t)) { $script:LivePurchaseNames[[string]$t] = [string]$w.name } } } }
            } catch { Add-PantheonFault -Step 'Live: the wares'' names' -Err $_ }
        }
    }
    $type = $Item -replace '^/Lotus/StoreItems/', '/Lotus/'
    # (2026-12-27: "Affinity Booster3Day Store Item") The curated names first, by the plain id (codex.js looseIdOf); the
    # wiki marks some wares with a star for its own footnotes.
    $labels = Get-PantheonLiveLabels; $loose = $type -replace '^/Lotus/Types/StoreItems/', '/Lotus/Types/'
    if ($labels.ContainsKey($loose)) { return $labels[$loose] }
    if ($script:LivePurchaseNames.ContainsKey($type)) { return $script:LivePurchaseNames[$type].TrimEnd('*', ' ') }
    $leaf = ($Item -split '/')[-1]
    if ($leaf -and $labels.ContainsKey($leaf)) { return $labels[$leaf] }
    return ((ConvertTo-PantheonBareCode -Code $leaf) -creplace '([a-z])([A-Z])', '$1 $2')
}
function Get-PantheonLiveChallengeTarget {
    param([string]$Key)
    if ($script:LiveAnteTasks.ContainsKey($Key)) { return [long]$script:LiveAnteTasks[$Key][1] }
    # (2026-12-27) An act's own target where the table has it: the words' first number isn't always it ("Kill 20 enemies in
    # 5 seconds" is done once).
    if ($Key -cmatch '^Season') { $act = Get-PantheonLiveNightwaveAct -Key $Key; if ($act -and $act['required']) { return [long]$act['required'] }; if ($act -and $act.task -match '(\d[\d,]*)') { return [long]($Matches[1] -replace ',', '') } }
    if ($Key -cmatch '^Calendar') { $cc = Get-PantheonLiveCalendarChallenge -Key $Key; if ($cc -and $cc.task -match '(\d[\d,]*)') { return [long]($Matches[1] -replace ',', '') } }
    return $null
}
function ConvertTo-PantheonLiveItemName {
    # A reward's store name in words: "BurstonPrimeBarrel" -> "Burston Prime Barrel". The Paris Prime's parts are
    # stored as "PrimeBow...".
    param([string]$Key)
    $k = $Key -replace '^PrimeBow', 'ParisPrime'
    return (($k -creplace '(?<=[a-z0-9])(?=[A-Z])', ' ') -creplace '(?<=[A-Z])(?=[A-Z][a-z])', ' ').Trim()
}

# (2026-12-13, the owner's ask) Bounty challenges with a time limit, in seconds. The log names the challenge but not its
# limit: each comes from the game's own objective line ("Complete the mission in 6 minutes", the owner's Fornax Racket).
# The clock runs from the mission's start (its "Sub Mission failed!" came 360 s after the level was up, 329 s after the
# challenge's own line). A timed challenge not here is flagged by the log watcher.
# (2026-12-13, the owner) The Assassination one runs 6 minutes from reaching the twins, not from the mission's start:
# its clock starts at the twins' first arena line ('twins').
$script:LiveJobLimits = @{ TauFastCompleteVeryHardChallenge = 360; TauFastCompleteHardChallenge = 360; TauAssassinationFastCompleteVeryHardChallenge = 360 }
$script:LiveJobClockFrom = @{ TauAssassinationFastCompleteVeryHardChallenge = 'twins' }

function Get-PantheonLiveBountyClock {
    # A timed bounty challenge's time left: @{ seconds; limit; key } while it runs (not done, not failed); $null otherwise.
    param($Activity, [long]$NowMs)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing' -or -not $a.job) { return $null }
    $j = $a.job
    if (-not $j['limit'] -or $j['doneAt'] -or $j['failedAt'] -or -not $j['clockFrom']) { return $null }
    $still = Get-PantheonLivePausedMs -Activity $a -From $(if ($a.Contains('pausedAt') -and $a['pausedAt']) { [long]$a['pausedAt'] } else { $NowMs }) -To $NowMs   # (those before have moved clockFrom)
    $left = [double]$j.limit - ($NowMs - $still - [long]$j.clockFrom) / 1000.0
    return @{ seconds = [int][math]::Max(0, [math]::Ceiling($left)); limit = [int]$j.limit; key = $j.key; until = [long]$j.clockFrom + [long](1000 * [double]$j.limit) }
}

# (2026-12-13) Warframe names by the game's folder name ("DemonFrame" -> "Uriel"), set by the helper from the game data.
$script:LiveFrameNames = @{}
# (2026-12-16) Weapons by their path, "Opticor" for /Lotus/Weapons/Corpus/LongGuns/CrpBFG/CrpBFG, set by the helper from
# the game data (ExportWeapons): the Arbitration's and the Archon Hunt's bonus gear.
$script:LiveWeaponNames = @{}
function Set-PantheonLiveWeaponNames { param([hashtable]$Names) $script:LiveWeaponNames = $Names }

# (2026-12-25, the owner: the kill counter's "margin for error has to be reduced and accounted for") How many of each enemy
# type made the game counts as kills, set by the helper (Pantheon.KillCheck.psm1): @{ types: @{ type: @(made, counted) };
# never: types that are no kill at all (companions, decoys); alias: the log's name -> the profile's }.
$script:LiveKillShares = @{ types = @{}; never = @{}; alias = @{} }
# Companions and decoys (the log watcher's list, Pantheon.LogWatch.psm1): made in the mission, never kills.
$script:LiveNoKills = '^(\w+Ally|Excavator|LichHair|ZanukaPet|VoidClone\w*|BryskoHound|\w*HoundPickupGuide|GenericDisarmed|AllyNemesis|\w*Sentinel\w*|\w*KubrowPet\w*|\w*Kavat\w*|\w*Predasite\w*|\w*Vulpaphyla\w*|\w*MoaPet\w*|\w*Helminth\w*)$'
$script:LiveKillShareOf = @{}   # (2026-12-26) each type's share, worked out once: asked for every enemy made
$script:LiveKillSharesNext = $null
function Set-PantheonLiveKillShares {
    # -Next (2026-12-27): from the next mission on. What is learned while one is played must not change its count.
    param([hashtable]$Shares, [switch]$Next)
    if ($Next) { $script:LiveKillSharesNext = $Shares; return }
    $script:LiveKillShares = $Shares; $script:LiveKillShareOf = @{}; $script:LiveKillSharesNext = $null
}

function Get-PantheonLiveKillShare {
    # One enemy type as the log writes it: @{ share: the part of those made that count as kills; n: how many it was
    # learned from, 0 when never seen (its share is then 1: nothing is taken off without a reason) }.
    param([string]$Type)
    $t = $Type -creplace '(?<=.)Agent(NoCover.*)?$', ''
    if ($script:LiveKillShares.alias.ContainsKey($t)) { $t = $script:LiveKillShares.alias[$t] }
    $s = $script:LiveKillShares.types[$t]
    if (-not $s -or [int]$s[0] -lt 1) { return @{ share = 1.0; n = 0 } }
    # Most enemies count 98 times in 100 (measured): a type seen only a few times is held near that.
    return @{ share = ([int]$s[1] + 2.94) / ([int]$s[0] + 3.0); n = [int]$s[0] }
}

function Add-PantheonLiveKillMade {
    # One enemy made. Those the host's "Spawned" count leaves out ("Ignored": an Acolyte, a crawler) are kept apart: the
    # count of enemies gone never has them, though many are kills.
    param($Activity, [string]$Type, [bool]$Ignored)
    $p = $Activity.pop
    # Disarmed enemies made again, companions and allies: the host's count does not have them (looked at line by line in
    # two missions), so there is nothing to take off or add.
    $bare = $Type -creplace '(?<=.)Agent(NoCover.*)?$', ''
    if ($bare -match $script:LiveNoKills -or $script:LiveKillShares.never.ContainsKey($bare)) { return }
    if (-not $p.Contains('made')) { $p['made'] = @{}; $p['extra'] = @{}; $p['madeN'] = 0; $p['lost'] = 0.0; $p['more'] = 0.0 }
    $s = $script:LiveKillShareOf[$Type]; if (-not $s) { $s = Get-PantheonLiveKillShare -Type $Type; $script:LiveKillShareOf[$Type] = $s }
    if ($Ignored) {
        $p['extra'][$Type] = [int]$p['extra'][$Type] + 1
        # A type never compared may be a kill or a helper of the player's: counted as half, and the margin holds both.
        $p['more'] += $(if ($s.n) { $s.share } else { 0.5 })
    } else { $p['made'][$Type] = [int]$p['made'][$Type] + 1; $p['madeN'] = [int]$p['madeN'] + 1; $p['lost'] += 1.0 - $s.share }
}

function Get-PantheonLiveKillEstimate {
    # The host's count of enemies gone, put right by what the game counts: less those that die uncounted, plus the ones
    # "Spawned" leaves out, each in step with how many of the enemies made are gone. Never less than it was.
    param($Activity)
    $p = $Activity.pop
    $n = [double]$p.gone
    if ($p.Contains('made') -and $p.spawned -gt 0) { $n += ($p['more'] - $p['lost']) * [Math]::Min(1.0, $p.gone / [double]$p.spawned) }
    $k = [Math]::Max(0, [int][Math]::Round($n))
    if ($p.Contains('best') -and [int]$p['best'] -gt $k) { return [int]$p['best'] }
    $p['best'] = $k
    return $k
}

function Get-PantheonLiveKillMargin {
    # How far the count may be off, 9 times in 10: per type, how much its share can differ from what was learned and by
    # chance in this mission. At least 1.
    param($Activity)
    $p = $Activity.pop
    if (-not $p.Contains('made') -or $p.spawned -lt 1) { return 1 }
    $var = 0.0
    foreach ($set in 'made', 'extra') {
        foreach ($t in $p[$set].Keys) {
            $m = [double]$p[$set][$t]; $s = Get-PantheonLiveKillShare -Type $t
            if ($set -eq 'extra' -and -not $s.n) { $var += [Math]::Pow($m * 0.5 / 1.645, 2); continue }
            $q = $(if ($s.n) { $s.share } else { 0.98 })
            $var += $q * (1.0 - $q) * ($m + $m * $m / ($s.n + 4.0))
        }
    }
    return [Math]::Max(1, [int][Math]::Ceiling(1.645 * [Math]::Sqrt($var) * [Math]::Min(1.0, $p.gone / [double]$p.spawned)))
}

function Add-PantheonLivePopulation {
    # (2026-12-16) One "OnAgentCreated" count: enemies alive and gone (never less than before), and a sample of the
    # gone count (one a second at most, the last 5 minutes kept).
    param($Activity, [long]$At, [int]$LiveCount, [int]$Spawned, [int]$Allies)
    $p = $Activity.pop
    $alive = [Math]::Max(0, $LiveCount - $Allies)
    # (2026-12-16, review) The host's count can start again mid-mission (a host migration, a mission that loads a new
    # level): the kills before it are kept and the new count added to them.
    # (2026-12-18, the play watch) Only a real start again: the count also dips by a few within a mission (its "Spawned"
    # count falls back a little in a squad Survival) and each dip had been taken as one, adding the whole count so far
    # again (many times the enemies there had been). A start again falls to under half the highest count; a dip keeps it.
    if ($p.Contains('raw') -and $Spawned -lt ([int]$p['raw'] / 2)) { $p['base'] = [int]$p.gone; $p['raw'] = $Spawned }
    elseif (-not $p.Contains('raw') -or $Spawned -gt [int]$p['raw']) { $p['raw'] = $Spawned }
    $base = $(if ($p.Contains('base')) { [int]$p['base'] } else { 0 })
    # (2026-12-25) Gone is the count now less those alive now: in a dip both fall by the enemies taken away (left behind in
    # another part of the level), and the highest count less those alive counted these as killed.
    $now = $Spawned
    $p.alive = $alive; if ($base + $Spawned -gt $p.spawned) { $p.spawned = $base + $Spawned }
    $gone = $base + [Math]::Max(0, $now - $alive)
    if ($gone -gt $p.gone) { $p.gone = $gone }
    if ($Spawned -gt 0 -and -not $p.firstAt -and $At) { $p.firstAt = $At }
    if ($At) { Add-PantheonLiveKillSample -Activity $Activity -At $At }
}

function Get-PantheonLiveKillCount {
    # (2026-12-16) The kills so far: Defense's exact count for the squad (the waves done, all killed, and the wave under
    # way less what it has left), else the host's count of enemies gone. @{ kills; exact } or $null.
    param($Activity)
    $o = $Activity.objective
    if ($o -and $o.mode -eq 'defense' -and $null -ne $o.waveTotal -and $o.Contains('waveLeft')) {
        return @{ kills = [int]$o['killsDone'] + [Math]::Max(0, [int]$o.waveTotal - [int]$o['waveLeft']); exact = $true }
    }
    # (2026-12-25) An Exterminate: the game's own count off the screen, and what the log's count rose since that look.
    if ($o -and $o.Contains('killsSeen')) {
        $s = $o['killsSeen']; $est = $(if ($Activity.Contains('pop') -and $Activity.pop.spawned -gt 0) { Get-PantheonLiveKillEstimate -Activity $Activity } else { 0 })
        $since = [Math]::Max(0, $est - [int]$s.base)
        return @{ kills = [int]$s.value + $since; exact = $false; seen = [int]$s.value; since = $since; share = $(if ($est) { $since / [double]$est } else { 0.0 }) }
    }
    if ($Activity.Contains('pop') -and $Activity.pop.spawned -gt 0) { return @{ kills = (Get-PantheonLiveKillEstimate -Activity $Activity); exact = $false } }
    # (2026-12-27) Someone else hosted: the squad's count that the host's game handed over at the end (see 'migrationKills').
    if ($Activity.Contains('killsTold')) { return @{ kills = [int]$Activity['killsTold']; exact = $true } }
    return $null
}

function Add-PantheonLiveKillsSeen {
    # (2026-12-25, the owner: "it shows in the top left how many enemies you've killed up until the objective has been
    # completed. So that can be used.") One look at an Exterminate's counter ("23/93"): taken only when its target is the
    # log's, or a little over (it can grow on the way: 93 to 95 on the owner's run of 2026-12-18). The count only rises: a look a little higher is taken at once, any other once a second look agrees. base: the log's count of
    # the same moment (Add-PantheonLiveKillSample moves it while older lines still come in, as the log is read late).
    param($Activity, [long]$At, [int]$Value, [int]$Of)
    $o = $Activity.objective
    if (-not $o.Contains('exTarget') -or $Of -lt [int]$o['exTarget'] -or $Of -gt 5 + 1.15 * [int]$o['exLog']) { return }
    $was = $(if ($o.Contains('killsSeen')) { $o['killsSeen'] } else { $null })
    $try = $(if ($o.Contains('killsTry')) { $o['killsTry'] } else { $null }); $o['killsTry'] = @{ value = $Value; at = $At }
    if ($was -and $Value -lt [int]$was.value) { return }
    $near = { param($p) $p -and $Value -ge [int]$p.value -and ($Value - [int]$p.value) -le 10 + 5 * ($At - [long]$p.at) / 1000.0 }
    if (-not (& $near $was) -and -not (& $near $try)) { return }
    $o['exTarget'] = $Of
    $o['killsSeen'] = @{ value = $Value; at = $At; base = $(if ($Activity.Contains('pop') -and $Activity.pop.spawned -gt 0) { Get-PantheonLiveKillEstimate -Activity $Activity } else { 0 }) }
}

function Add-PantheonLiveKillSample {
    # A sample of the kill count, for the rate: one a second at most (the latest in that second kept), 5 minutes kept.
    param($Activity, [long]$At)
    if (-not $At -or -not $Activity.Contains('pop')) { return }
    if ($Activity.objective.Contains('killsSeen') -and $At -le [long]$Activity.objective['killsSeen'].at -and $Activity.pop.spawned -gt 0) { $Activity.objective['killsSeen'].base = Get-PantheonLiveKillEstimate -Activity $Activity }
    $c = Get-PantheonLiveKillCount -Activity $Activity
    if (-not $c) { return }
    $s = $Activity.pop.samples
    if ($s.Count -and ($At - [long]$s[$s.Count - 1].at) -lt 1000) { $s[$s.Count - 1] = @{ at = [long]$s[$s.Count - 1].at; kills = $c.kills; exact = $c.exact } }
    else { [void]$s.Add(@{ at = $At; kills = $c.kills; exact = $c.exact }) }
    # The count's first sample is kept apart (the samples go after 5 minutes), for the mission's average.
    if (-not $Activity.pop.Contains('killsFrom') -or -not $Activity.pop['killsFrom'] -or $Activity.pop['killsExact'] -ne $c.exact) { $Activity.pop['killsFrom'] = $At; $Activity.pop['killsExact'] = $c.exact; $Activity.pop['killsBase'] = $c.kills }
    while ($s.Count -gt 2 -and ($At - [long]$s[0].at) -gt 300000 -and (Get-PantheonLivePlayMs -Activity $Activity -From ([long]$s[0].at) -To $At) -gt 300000) { $s.RemoveAt(0) }
}

function Get-PantheonLiveKillRate {
    # (2026-12-16, asked: "can you calculate kill rate ... this is especially useful against endless or longer types of
    # missions") The kills so far and their rate: the mission's average since the first kill could be counted, and the
    # last minute's. Defense: the squad's exact kills ("Squad kills 312"); elsewhere the host's enemies gone ("Kills
    # ~130"), which counts the few the game takes away too. $null before there is a count (a client's log has none).
    param($Activity, [long]$NowMs)
    if (-not $Activity -or -not $Activity.Contains('pop')) { return $null }
    $c = Get-PantheonLiveKillCount -Activity $Activity
    if (-not $c -or $c.kills -lt 1) { return $null }
    # (2026-12-25) A mission that has ended: those alive at the last count may have been killed since (no later enemy, no
    # later count; in two missions compared nearly all were). Half of them are counted, and the margin holds the rest.
    $over = $Activity.Contains('endedAt') -and $Activity['endedAt']
    # (2026-12-27) Not in a Survival, where the player leaves with many still there: two compared were 28 and 46 too high.
    # Nor in a Spy, Rescue or Capture, which the player can finish past most of them: in two real Spy missions it added far too many.
    if ($over -and -not $c.exact -and [string]$Activity.objective.mode -notin 'survival', 'voidcascade' -and [string]$Activity['missionType'] -notin 'MT_INTEL', 'MT_RESCUE', 'MT_CAPTURE') { $c.kills += [int][Math]::Floor([int]$Activity.pop.alive / 2) }
    $s = @($Activity.pop.samples | Where-Object { [bool]$_.exact -eq $c.exact })
    $from = $(if ($Activity.pop['killsFrom']) { [long]$Activity.pop['killsFrom'] } else { [long]0 })
    $last = $(if ($s.Count) { $s[-1] } else { $null })
    $avg = $null; $recent = $null
    # (2026-12-18, the owner: "Yes, add it") The host's count moves only when an enemy is made (its "OnAgentCreated"
    # line): the log writes no line for a death, so kills made while none spawn (a bounty's stage, a Spy vault) come in
    # one step at the next spawn. With no count for 20 s in a mission still under way the box says so, in place of a
    # last minute of 0, and the average runs to the last count.
    $waiting = $false
    if ($last -and -not $c.exact -and -not ($Activity.Contains('endedAt') -and $Activity['endedAt']) -and (Get-PantheonLivePlayMs -Activity $Activity -From ([long]$last.at) -To $NowMs) -ge 20000) {
        $waiting = $true; $NowMs = [long]$last.at
    }
    if ($last) {
        # (2026-12-16, review) The mission's average from the count's first sample, kept apart: the samples themselves
        # go after 5 minutes, and an average from them was the last 5 minutes'.
        if ($from -and $Activity.pop.Contains('killsBase')) {
            $mins = (Get-PantheonLivePlayMs -Activity $Activity -From $from -To $NowMs) / 60000.0
            if ($mins -ge 0.5) { $avg = [int][Math]::Round(($c.kills - [int]$Activity.pop['killsBase']) / $mins) }
        }
        # The last minute: from the latest sample a minute or more back (or the first) to now.
        $i = $s.Count - 1; while ($i -gt 0 -and ([long]$s[$i].at -gt $NowMs - 60000 -or (Get-PantheonLivePlayMs -Activity $Activity -From ([long]$s[$i].at) -To $NowMs) -lt 60000)) { $i-- }
        $back = $s[$i]
        $span = (Get-PantheonLivePlayMs -Activity $Activity -From ([long]$back.at) -To $NowMs) / 60000.0
        if (-not $waiting -and $span -ge 0.33) { $recent = [int][Math]::Round(($c.kills - [int]$back.kills) / $span) }
    }
    $o = $Activity.objective
    # (2026-12-16, asked: "exterminate's target") Exterminate: the kills against the target.
    # (2026-12-16) Replayed on the 7 Exterminates kept, the host's count ends 15 to 25% over the target (enemies that
    # are not the target's: disarmed ones made anew, the Kuva Larvling, drones and the like): past the target it reads
    # "108+ of 108", not a count the mission cannot have.
    # (2026-12-25) With how far it may be off ("Kills ~130 +- 4").
    $margin = $(if ($c.exact) { 0 } else { $mg = Get-PantheonLiveKillMargin -Activity $Activity; if ($waiting -or $over) { $mg = [int][Math]::Ceiling([Math]::Sqrt($mg * $mg + [Math]::Pow([int]$Activity.pop.alive / 2, 2))) }; $mg })
    # (2026-12-25) Railjack: craft and boss minions gone are often no kills. Set against the profile, the count of the owner's
    # two runs was 29% too high, 16% once their own types were learned: at least 30% either way.
    if (-not $c.exact -and [string]$Activity['missionType'] -eq 'MT_RAILJACK') { $margin = [Math]::Max($margin, [int][Math]::Ceiling(0.3 * $c.kills)) }
    # (2026-12-25) Counted off the screen: exact so far, and only what came since may be off.
    if ($c.Contains('seen')) { $margin = $(if ($c.since -or $over) { [Math]::Max(1, [int][Math]::Ceiling($margin * [Math]::Max($c.share, 0.05))) } else { 0 }) }
    $pm = $(if ($c.Contains('seen') -and -not $margin) { "$($c.kills)" } else { "~$($c.kills) $([char]0xB1)$margin" })
    $head = $(if ($c.exact) { "Squad kills $($c.kills)" } elseif ($c.Contains('seen') -and $c.seen -ge [int]$o['exTarget']) { "Kills $pm, the $($o['exTarget']) asked for done" } elseif ($o -and $o.Contains('exTarget') -and $o['exTarget']) { $(if ($c.kills -ge [int]$o['exTarget']) { "Kills $($o['exTarget'])+ of $($o['exTarget'])" } else { "Kills $pm of $($o['exTarget'])" }) } else { "Kills $pm" })
    $parts = @($head)
    if ($null -ne $avg) { $parts += "$avg/min" }
    if ($null -ne $recent) { $parts += "last min $recent" }
    if ($waiting -and -not ($c.Contains('seen') -and -not $c.since)) { $parts += 'counts at the next spawn' }
    if ($Activity.Contains('crossfire') -and -not ($c.Contains('seen') -and -not $c.since)) { $parts += 'with those the other faction killed' }
    # (2026-12-16, asked: "Defense wave details") Defense: what the game's own screen does not show of the wave: how many
    # can be up at once and the eximus chance, the higher chance of its last part once that is being made.
    if ($c.exact -and $o) {
        $wv = @()
        if ($o.Contains('waveCap') -and $null -ne $o['waveCap']) { $wv += "$($o['waveCap']) at once" }
        if ($o.Contains('waveEximus') -and $null -ne $o['waveEximus']) { $wv += "$($o['waveEximus'])% eximus" }
        $rush = $(if ($o.Contains('waveRush')) { $o['waveRush'] } else { $null })
        if ($rush -and $o.Contains('waveSpawned') -and [int]$o['waveSpawned'] -ge ([int]$o.waveTotal - [int]$rush.n)) { $wv += "rush $($rush.chance)% eximus" }
        if ($wv.Count) { $parts += "wave $($o.wave): $($wv -join ', ')" }
    }
    return @{ text = ($parts -join ' | '); kills = $c.kills; margin = $margin; exact = $c.exact; perMin = $avg; lastMin = $recent }
}

function Get-PantheonLiveKillOverlay {
    # (2026-12-16, asked: "for the kill rate overlay ... I want it to only display for survival and void cascade. For
    # defense I want it to display per wave: N enemies + N% eximus / N killed / N% eximus rush") What the overlay's kill
    # box shows: Survival and Void Cascade, the kills and their rate (Get-PantheonLiveKillRate); Defense, the wave under
    # way in lines; nothing in other missions. @{ text (lines joined by newlines); exact } or $null.
    param($Activity, [long]$NowMs)
    if (-not $Activity) { return $null }
    $o = $Activity.objective
    $mode = $(if ($o -and $o.mode) { [string]$o.mode } else { Get-PantheonLiveObjectiveMode -MissionType ([string]$Activity['missionType']) })
    # (2026-12-26) The pollen Defense of Perita too: its waves run into each other, and no line counts their kills.
    if ($mode -in @('survival', 'voidcascade') -or ($mode -eq 'defense' -and $o -and $o.detail -and $o.detail.floraWave)) {
        $kr = Get-PantheonLiveKillRate -Activity $Activity -NowMs $NowMs
        if (-not $kr) { return $null }
        return @{ text = [string]$kr.text; exact = [bool]$kr.exact }
    }
    if ($mode -eq 'defense' -and $o -and $null -ne $o.waveTotal -and $o.Contains('waveLeft')) {
        $total = [int]$o.waveTotal
        $first = "$total enemies"
        if ($o.Contains('waveEximus') -and $null -ne $o['waveEximus']) { $first += " + $($o['waveEximus'])% eximus" }
        $dead = [Math]::Max(0, $total - [int]$o['waveLeft'])
        $lines = @($first, "$(if ($o['waveGuess'] -and $dead) { '~' })$dead killed")
        $rush = $(if ($o.Contains('waveRush')) { $o['waveRush'] } else { $null })
        if ($rush) { $lines += "$($rush.chance)% eximus rush" }
        return @{ text = ($lines -join "`n"); exact = $true }
    }
    return $null
}
function Set-PantheonLiveFrameNames { param([hashtable]$Names) $script:LiveFrameNames = $Names }
# (2026-12-15, a Stropha joined a Spy as a client: shown as "TauNode122") Nodes by their code, "Coral (Perita)", set by
# the helper from the game data: for a mission with no "Mission name" line (a client's). A node the data names only by
# its mission type ("SPY") is that type in words.
$script:LiveNodeNames = @{}
function Set-PantheonLiveNodeNames { param([hashtable]$Names) $script:LiveNodeNames = $Names }
function Get-PantheonLiveNodeNames { return $script:LiveNodeNames }   # { SolNode1 = "Name (Place)" }, for the map's tiles (Get-PantheonTilePlace)
# (2026-12-16) Places the game data's nodes do not have, by their level's code: Icebind, from the Yuvan Peak relay
# ("SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location KuvaPathMission"; no "Mission name" line).
$script:LivePlaceNames = @{ KuvaPathMission = 'Icebind' }
function ConvertTo-PantheonLiveNodeName {
    # One node of the game data (ExportRegions) as a mission's name: "Coral (Perita)", "Spy (Fornax)"; $null if none.
    param([string]$Name, [string]$System)
    $n = ($Name -replace '\s+', ' ').Trim()
    if (-not $n) { return $null }
    if ($n -cmatch '^[A-Z ]+$') { $n = (Get-Culture).TextInfo.ToTitleCase($n.ToLower()) }
    return $(if ($System) { "$n ($($System.Trim()))" } else { $n })
}

function Get-PantheonLiveSquadFrames {
    # Each player's Warframe (by name), from the avatars the mission made for them: @{ player = name }.
    param($Activity)
    $out = [ordered]@{}
    $a = $Activity
    if (-not $a -or -not $a.Contains('frames') -or -not $a.Contains('avatars')) { return $out }
    foreach ($av in @($a.avatars.Keys)) {
        $k = $a.frames[$av]; $who = ([string]$a.avatars[$av] -replace '[\uE000-\uF8FF]', '').Trim()
        if (-not $k -or -not $who) { continue }
        $out[$who] = $(if ($script:LiveFrameNames.ContainsKey($k)) { $script:LiveFrameNames[$k] } else { ($k -creplace '([a-z])([A-Z])', '$1 $2') })
    }
    if ($a.Contains('framesByPlayer')) {
        foreach ($who in @($a.framesByPlayer.Keys)) {
            if ($out.Contains($who)) { continue }
            $k = $a.framesByPlayer[$who]
            $out[$who] = $(if ($script:LiveFrameNames.ContainsKey($k)) { $script:LiveFrameNames[$k] } else { ConvertTo-PantheonLiveWords -Code $k })
        }
    }
    return $out
}

function ConvertTo-PantheonLiveChallengeName {
    param([string]$Key)
    $words = { param($s) ($s -creplace '([a-z0-9])([A-Z])', '$1 $2').Trim() }
    if ($Key -cmatch '^(?<hub>[A-Z]\w*?)Node(?<n>[A-E])Challenge$') {
        $hub = $(if ($script:LiveAnteHubs.ContainsKey($Matches.hub)) { $script:LiveAnteHubs[$Matches.hub] } else { & $words $Matches.hub })
        # (2026-12-13) The game's banner calls each one a "Fornax Ante Challenge".
        $name = "$hub Fornax Ante $([int][char]$Matches.n - 64)"
        return $(if ($script:LiveAnteTasks.ContainsKey($Key)) { "${name}: $($script:LiveAnteTasks[$Key][0])" } else { $name })
    }
    if ($Key -cmatch '^(?<hub>[A-Z]\w*?)Node(?<n>[A-Z0-9])Challenge$') { return "$(& $words $Matches.hub) node $($Matches.n)" }
    if ($Key -cmatch '^Season(?<when>Daily|WeeklyHard|Weekly)(?<rest>\w+)$') {
        $when = @{ Daily = 'daily'; WeeklyHard = 'elite weekly'; Weekly = 'weekly' }[$Matches.when]
        $act = Get-PantheonLiveNightwaveAct -Key $Key
        return "Nightwave ${when}: $(if ($act) { $act.name } else { & $words $Matches.rest })"
    }
    if ($Key -cmatch '^Calendar') { $cc = Get-PantheonLiveCalendarChallenge -Key $Key; if ($cc) { return "Calendar: $($cc.name) ($($cc.task))" } }
    $k = $Key -creplace '^Tau(?=[A-Z])', '' -creplace 'Challenge$', ''
    $labels = Get-PantheonLiveLabels
    if ($k -and $labels.ContainsKey($k)) { return $labels[$k] }
    if ($k -cmatch '^(?<rest>\w+?)(?<level>VeryHard|Hard|Medium|Easy)$') { $rest = $Matches.rest; $lv = (& $words $Matches.level).ToLower(); return $(if ($labels.ContainsKey($rest)) { $labels[$rest] } else { & $words $rest }) + " ($lv)" }
    return (& $words $k)
}
# What an attacker used, as the log names it ("TscSoldatoQuadPistols"): in words with their article ("pistols"), from the
# patterns of app\data\labels.json. The log's codes for enemies' weapons are often another weapon's, so most are told by
# their kind; '' for one whose kind can't be told, never the code (2026-12-26). Page: PantheonLabels.weapon. Its body
# ("TscEsoptrolystSuitC", "TscVulchieUnclePowerSuit") is no weapon and says no more than its name: none.
function ConvertTo-PantheonLiveWeaponText {
    param([string]$With)
    $With = ([string]$With).Trim()
    if (-not $With -or $With -cmatch 'Suit[A-Z]?$') { return '' }
    $labels = Get-PantheonLiveLabels
    # (2026-12-16) An Icebind event's hazard ("AntiVoidSurgeEventScriptTrigger"): "the Entropy Orb event".
    if ($With -cmatch '^(?<e>.+?) ?Event(?: ?Script)?(?: ?Trigger)?$') {
        $e = $Matches['e']; $k = $e -replace ' ', ''
        return 'the ' + $(if ($labels.ContainsKey($k)) { $labels[$k] } else { ConvertTo-PantheonReadableName -Code $e }) + ' event'
    }
    foreach ($w in $script:LiveWeaponWords) { if ($With -cmatch $w[0]) { return $w[1] } }
    return ''
}

# The lines the companion reads, tried in order on each line that holds the quick key (a plain substring, cheap).
$script:LiveRules = @(
    @{ key = 'Current time:'; rx = 'Sys \[Diag\]: Current time: .*\[UTC: (?<utc>[^\]]+)\]'; name = 'start' }
    @{ key = 'Build Label:'; rx = 'Sys \[Diag\]: Build Label: (?<build>\S+)'; name = 'build' }
    # (s59) Portau, the Fornax casino's card game: 'Message: Out|In: SETTINGS' starts a game ('TauBetting.lua' when a
    # stake was chosen first), 'TauPoker: your turn is first' when the player starts, 'OPPONENT_CARD_HOVER card: <id>
    # slot: <1-13>' then 'PLAY_CARD' a placement (Out the player, In the other side), 'EXCHANGE_CARD' a trade. The
    # result screen (MatchResultTauPoker.swf) ends it. MatchResultTauPoker.lua and NonDiegeticUITauPoker.lua lines
    # hold the same key and are told apart by the file name. (2026-12-25) The first line below is a game against the casino's
    # House, SETTINGS from TauPoker.lua one against a person (5 of 5 games each): 'house' in the game's record.
    @{ key = 'TauBetting.lua: Message: Out: SETTINGS'; rx = 'Message: Out: SETTINGS'; name = 'portau' }
    @{ key = 'TauPoker.lua: '; rx = '(?<f>\w*?)TauPoker\.lua: (?<t>.+?)\s*$'; name = 'portau' }
    @{ key = 'Mission name:'; rx = 'ThemedSquadOverlay\.lua: Mission name: (?<name>.+?)\s*$'; name = 'missionName' }
    # (2026-12-18, the EE.log watcher) The squad's pick cleared: a mission picked in a hub and not entered is left (see 'squadReset').
    @{ key = 'ThemedSquadOverlay.lua: ResetSquadMission'; rx = 'ThemedSquadOverlay\.lua: ResetSquadMission'; name = 'squadReset' }
    @{ key = 'SyncAutoPopulatedConsumables'; rx = 'SyncAutoPopulatedConsumables for mission (?<mt>MT_\w+) with location ?(?<loc>\S*)'; name = 'sync' }
    # (2026-12-12, the owner's squad survival on Ooid) At each reward stop every player's choice is written by number
    # ('player 0' the host, then each as they joined), then the host's own ('Host wants to continue!' when the host goes on
    # though others leave), then the squad's ('Everyone wants to continue playing!' or 'Everyone wants to cancel!').
    # 'SyndicateXP base for mission' comes with each reward stop's 'Mission Succeeded' and at the end: the standing so far.
    @{ key = 'Received continue response from player'; rx = 'Received continue response from player (?<id>\d+) wants to continue\? (?<v>[01])'; name = 'vote' }
    @{ key = 'Host wants to continue'; rx = 'Host wants to continue(?<force>!)?'; name = 'voteHost' }
    @{ key = 'Everyone wants to '; rx = 'Everyone wants to (?<w>continue|cancel)'; name = 'voteResult' }
    @{ key = 'SyndicateXP base for mission'; rx = 'SyndicateXP base for mission: (?<n>\d+)'; name = 'standing' }
    # (2026-12-12, the owner's Steel Meridian mission on E Gate) A syndicate mission's own lines in the MissionInfo the
    # host loads: the syndicate, the standing it gives on success and the rank it asks for ({rank,rank}).
    @{ key = '    syndicateTag='; rx = '^\s+syndicateTag=(?<s>\w+?)(Syndicate)?\s*$'; name = 'syndicateTag' }
    @{ key = '    syndicateXP='; rx = '^\s+syndicateXP=(?<n>\d+)'; name = 'syndicateXP' }
    @{ key = '    syndicateTitle='; rx = '^\s+syndicateTitle=\{(?<r>\d+)'; name = 'syndicateTitle' }
    # (2026-12-12, the EE.log watcher's flag) The mission's faction and its enemies' levels, from the same block.
    @{ key = '    faction='; rx = '^\s+faction=FC_(?<f>\w+)\s*$'; name = 'faction' }
    # Missions often write no faction (hubs do): the enemy spec names it ("CorpusGasExterminateMixed"), as the saved
    # missions' reader does (Pantheon.EeLog.psm1).
    @{ key = 'nemySpec='; rx = '^\s+(?<x>extraE|e)nemySpec=\S*?(?<f>(?i:Grineer|Corpus|Infested|Corrupted|Orokin|Sentient|Narmer|Murmur|Scaldra|Techrot|Anarch))'; name = 'enemySpec' }
    # (2026-12-18) A job's or drive's settings when it starts in a hub: the same block, after this line (see 'plainsInfo').
    @{ key = 'EidolonMP.lua: Host entering plains with MissionInfo'; rx = 'EidolonMP\.lua: Host entering plains with MissionInfo'; name = 'plainsInfo' }
    # (2026-12-25) A Railjack mission's settings, once its ship is in the warp tunnel: its node is told only here.
    @{ key = 'StreamMission.lua: Host streaming {'; rx = 'StreamMission\.lua: Host streaming \{[^\r\n]*"name":"(?<node>\w+?)(?:_Hard)?"'; name = 'railjackInfo' }
    # (2026-12-25, the owner on The Kuva Wytch and Scoria's Angel: "They should have unique events happening in each of
    # their own missions") Pontis Tower's two Railjack missions, read on the owner's run of each: the stages (A, B, C, E),
    # the characters' calls (each step has its own file, whichever variant of a space job was drawn), the ships boarded
    # by their mode's number (its script's name can be wrong in the line, so the mode is the key), and the security
    # nodes, which are counted. The start line of a stage gives its place in space. A boss's end is told by the call.
    @{ key = 'Encounters/AshMissionStage'; rx = '(?:(?<go>ENCMGR: Encounter )\S*|New State: (?<n>\d+) for \S*)Encounters/(?<w>Ash)MissionStage(?<p>[A-E]) (?:started at .*? at pos ?\[\((?<x>[^)]*)\)|on )'; name = 'mode'; what = 'rjStage' }
    @{ key = 'Encounters/GarudaMissionStage'; rx = '(?:(?<go>ENCMGR: Encounter )\S*|New State: (?<n>\d+) for \S*)Encounters/(?<w>Garuda)MissionStage(?<p>[A-E]) (?:started at .*? at pos ?\[\((?<x>[^)]*)\)|on )'; name = 'mode'; what = 'rjStage' }
    @{ key = '/JS2Railjack/D'; rx = '/JS2Railjack/D(?:[AG][A-E])?(?<v>[A-Z][A-Za-z]+)'; name = 'mode'; what = 'rjCall' }
    @{ key = '(JS2MGarudaShipGameMode)'; rx = 'ModeState = (?<n>\d+) \((?<f>JS2MGarudaShip)GameMode\)'; name = 'mode'; what = 'rjShip' }
    @{ key = '(JS2MAshShipGameMode)'; rx = 'ModeState = (?<n>\d+) \((?<f>JS2MAshShip)GameMode\)'; name = 'mode'; what = 'rjShip' }
    @{ key = 'Security Node destroyed, total = '; rx = 'Security Node destroyed, total = (?<n>\d+) of (?<t>\d+)'; name = 'mode'; what = 'rjNode' }
    @{ key = 'Nemesis Ascension - Spawned agent: /Npc/CoHKuvaLich'; name = 'mode'; what = 'rjLich' }
    # (2026-12-23, the owner's Elite Deep Archimedea) An Archimedea chain's second and third missions have no "Mission
    # name" line: the chain's script writes "Host loading {... conquestData ...} with MissionInfo:" and the mission's
    # block after it (see 'conquestInfo'); the chain's place in it (0, 1, 2) when each begins ('conquestCount'); and the
    # mission's risk variables load as classes ('conquestCondition', for Elite: see $script:LiveConquestRiskClasses).
    @{ key = 'Conquest.lua: Host loading {'; rx = '(?<k>Lab|Hex)Conquest\.lua: Host loading \{(?<j>.*)\} with MissionInfo'; name = 'conquestInfo' }
    @{ key = 'Conquest.lua: Host - Setting Netvar CurrentMissionCount: '; rx = '(?<k>Lab|Hex)Conquest\.lua: Host - Setting Netvar CurrentMissionCount: (?<n>\d+)'; name = 'conquestCount' }
    # (2026-12-28, two bounties of Cetus, hosted) A bounty of the open worlds: its stages in order as the level loads (not for one
    # taken out there, which loads none), each stage as it is given, where and when its encounter begins, its end and bonus.
    @{ key = 'EidolonMissions.lua - Starting job '; rx = 'EidolonMissions\.lua - Starting job (?<w>.+?)\s*$'; name = 'openJob'; what = 'start' }
    @{ key = 'EidolonMissions.lua - Completed job '; rx = 'EidolonMissions\.lua - Completed job (?<w>.+?)\s*$'; name = 'openJob'; what = 'done' }
    @{ key = ' Job primed @ '; rx = 'EidolonMissions\.lua -- \S*/Encounters/(?:\w+/)*(?<w>\w+) Job primed'; name = 'openJob'; what = 'stage' }
    @{ key = ' started at /DynamicRandomEncounterHint'; rx = 'ENCMGR: Encounter \S*/Encounters/(?:\w+/)*(?<w>\w+) started at \S+ at pos ?\[\((?<p>[^)]*)\)'; name = 'openJob'; what = 'begin' }
    @{ key = 'ENCMGR: PrimedMission status change on hint '; rx = 'to status ES_(?<w>SUCCEEDED|FAILED)\b'; name = 'openJob'; what = 'end' }
    @{ key = 'QualifiedForBountyBonus = '; rx = 'QualifiedForBountyBonus = (?<w>true|false)'; name = 'openJob'; what = 'bonus' }
    @{ key = 'DynamicHijack.lua: Creating Hacked Drone'; name = 'openJob'; what = 'step'; say = 'Drone hacked: bring it to its goal' }
    @{ key = 'DynamicHijack.lua: Dynamic Hijack: Succeeded'; name = 'openJob'; what = 'step'; say = 'Drone delivered' }
    @{ key = 'DynamicResourceTheft.lua::SetModeState - New State: 4'; name = 'openJob'; what = 'step'; say = 'Data taken: put it in the console' }
    @{ key = 'DynamicResourceTheft.lua::SetModeState - New State: 5'; name = 'openJob'; what = 'step'; say = 'Console running: defend it' }
    @{ key = 'DynamicDefend.lua::SetModeState - New State: 3'; name = 'openJob'; what = 'step'; say = 'The camp''s defense begins' }
    @{ key = 'Encounter: Caches:Update hud and net var end with '; rx = 'end with (?<w>\d+) opened'; name = 'openJob'; what = 'cache' }
    # The squad's LOAD_LEVEL message for a chain's first mission carries the same conquestData (just after it starts).
    @{ key = 'received LOAD_LEVEL message mission={"hubMission":"'; rx = 'received LOAD_LEVEL message mission=\{(?<j>.*"conquestData".*)\} teamId='; name = 'conquestLoadLevel' }
    @{ key = '/MissionConditions/'; rx = 'Game \[Info\]: /Lotus/Types/Gameplay/\S+/MissionConditions/(?<c>\w+)\s*$'; name = 'conquestCondition' }
    @{ key = '    minEnemyLevel='; rx = '^\s+minEnemyLevel=(?<n>\d+)'; name = 'minEnemyLevel' }
    @{ key = '    maxEnemyLevel='; rx = '^\s+maxEnemyLevel=(?<n>\d+)'; name = 'maxEnemyLevel' }
    # (2026-12-15) A client's MissionInfo is written as JSON ("faction" : "FC_TAU_SENTIENT", "minEnemyLevel" : 170).
    # It comes before the line that starts the mission: kept, and given to the mission when it starts.
    # (2026-12-16) A relay blessing given ("LotusProfileData::SendHubBlessing .../AffinityBlessingStoreItem", the giver
    # has it too) or received ("AddPendingHubBlessing .../NarinBlessingStoreItem", Yuvan Peak's sword): kept for the
    # booster column, as the account copy has it only once AlecaFrame reads the account again.
    @{ key = 'LotusProfileData::SendHubBlessing /Lotus/Types/StoreItems/Boosters/'; rx = 'SendHubBlessing /Lotus/Types/StoreItems/Boosters/(?<t>\w+Blessing)StoreItem'; name = 'blessing' }
    @{ key = 'LotusProfileData::AddPendingHubBlessing /Lotus/Types/StoreItems/Boosters/'; rx = 'AddPendingHubBlessing /Lotus/Types/StoreItems/Boosters/(?<t>\w+Blessing)StoreItem'; name = 'blessing' }
    # (2026-12-16) An Icebind run's level (its tileset) and its metadata (events, complications, personal modifiers).
    @{ key = '    "missionType" : "MT_'; rx = '^\s+"missionType" : "(?<mt>MT_\w+)"'; name = 'clientInfo'; what = 'mt' }
    # (2026-12-16, asked: "the eliteAlert is the arbitration mission and the gear that gets buffed ... The other buffed
    # gear is gyre, vesper 77, cinta, and cycron. this is for the archon hunt.") On the ship the game writes each set of
    # bonus gear ("EliteAlert: generated boosts for <player>: suitType=/Lotus/Powersuits/Trapper/Trapper wepTypes=...,
    # ..."), the Arbitration's last, at once followed by its node ("EliteAlertMission at SolNode72 (Pluto - Outer
    # Terminus)"); the one before it is the Archon Hunt's.
    @{ key = 'EliteAlert: generated boosts for '; rx = 'EliteAlert: generated boosts for \S+: suitType=(?<s>\S+) wepTypes=(?<w>.*?)[,\s]*$'; name = 'eliteGear'; what = 'boost' }
    @{ key = 'EliteAlertMission at '; rx = 'EliteAlertMission at (?<node>\w+) \((?<p>[^-)]+?) - (?<n>[^)]+)\)'; name = 'eliteGear'; what = 'node' }
    # (2026-12-16, asked) An Icebind run's events as they go ("AntiVoidSurgeEvent.lua: ModeState = START (AntiVoidSurge)":
    # WAITING, START, RUNNING, HACKED, KEYS_DROPPED, UNLOCKED, COMPLETED, CLEARED), its treasure room at the end
    # ("Valid ExtractionTrigger for KuvaPath with tag TreasureRoomExtractionTrigger") and its reward screens
    # ("Created /Lotus/Interface/SurvivalReward.swf"), told on the timeline.
    @{ key = 'Event.lua: ModeState = '; rx = 'Script \[Info\]: \w+Event\.lua: ModeState = (?<s>[A-Z_]+) \((?<k>\w+)\)'; name = 'icebindStep'; what = 'event' }
    # (2026-12-26, the owner's three Icebinds) The run's own steps: CREATE_EVENTS, MISSION, FINALE, GET_TREASURE, COMPLETED.
    @{ key = 'KuvaPath.lua: ModeState = '; rx = 'KuvaPath\.lua: ModeState = (?<s>FINALE|GET_TREASURE|COMPLETED)\b'; name = 'icebindStep'; what = 'phase' }
    @{ key = 'ExtractionTrigger for KuvaPath with tag TreasureRoom'; rx = 'ExtractionTrigger for KuvaPath with tag TreasureRoom'; name = 'icebindStep'; what = 'treasure' }
    @{ key = 'Created /Lotus/Interface/SurvivalReward.swf'; rx = 'Created /Lotus/Interface/SurvivalReward\.swf'; name = 'icebindStep'; what = 'reward' }
    @{ key = '    "levelOverride" : "/Lotus/Levels/Proc/KuvaPath/KP'; rx = '^\s+"levelOverride" : "/Lotus/Levels/Proc/KuvaPath/KP(?<t>\w+)"'; name = 'clientInfo'; what = 'kp' }
    @{ key = '    "metadata" : "{'; rx = '^\s+"metadata" : "(?<j>\{.*\})",?\s*$'; name = 'clientInfo'; what = 'meta' }
    @{ key = '    "faction" : "FC_'; rx = '^\s+"faction" : "FC_(?<f>\w+)"'; name = 'clientInfo'; what = 'faction' }
    @{ key = '    "minEnemyLevel" : '; rx = '^\s+"minEnemyLevel" : (?<n>\d+)'; name = 'clientInfo'; what = 'min' }
    @{ key = '    "maxEnemyLevel" : '; rx = '^\s+"maxEnemyLevel" : (?<n>\d+)'; name = 'clientInfo'; what = 'max' }
    # (2026-12-15, a Stropha joined a Profit-Taker bounty as a client) A client's log has no MissionInfo level lines; the
    # bounty's "Client loaded {...}" line gives its enemy levels and its stages (the Profit-Taker's: CamperHeistOrbFight).
    @{ key = 'Sys [Info]: Client loaded {'; rx = 'Client loaded \{(?:.*"jobMinEnemyLevel":(?<lo>\d+),"jobMaxEnemyLevel":(?<hi>\d+)|(?=.*"minEnemyLevel":(?<lo>\d+))(?=.*"maxEnemyLevel":(?<hi>\d+))|)(?<rest>.*)$'; name = 'clientJob' }
    @{ key = 'CreatePlayerForClient'; rx = 'CreatePlayerForClient\. id=(?<id>\d+), user name=(?<who>.+?)\s*$'; name = 'player' }
    @{ key = 'EndOfMatch.lua: Mission '; rx = 'EndOfMatch\.lua: Mission (?<res>Succeeded|Failed)'; name = 'result' }
    # (2026-12-13) The squad at extraction: the success that follows is the end (a solo endless run has no leave vote).
    @{ key = 'EOM: All players extracting'; name = 'extracting' }
    # (2026-12-26) The game saves the mission, 0.3 s after its real end and never after a reward round.
    @{ key = 'EndOfMatch.lua: DbUpdateComplete'; name = 'saved' }
    # (2026-12-25, asked: the map shows where the spawn and the extraction are) The game's rules begin: the players are in
    # the mission. The trail's first place after it is the spawn, its place at 'extracting' the extraction.
    @{ key = ' to SS_STARTED'; rx = 'GameRulesImpl - changing state from \w+ to SS_STARTED'; name = 'spawned' }
    # (2026-12-25, for the map's scale) Where a player stands as their Operator comes out (141 in 6 of 13 kept logs), with
    # the name: "OperatorTransference.lua: Creating OperatorAvatar ... at Vector(x, y, z) for <name>". Only the player's
    # own are kept (ownPositions).
    # (2026-12-25, the owner: "there's a teleport beacon that spawns, and so the player can end up teleporting back") The
    # Zariman's beacon, read on the owner's Exterminate of 2026-12-24: its trigger is made as the objective is done, and
    # "TeleportAndFade: 16 TennoAvatar12 -> Vector(-40, -0.96876, -21.75)" is a player put there. The same script moves
    # pickups and squad mates: only the player's own avatar counts (jumps).
    @{ key = 'TeleportToElevatorScriptTrigger'; name = 'beaconUp' }
    # (2026-12-28, for the map's scale and turn) More places where a player stood: a grapple's two ends on Fornax, a zone left, the
    # Archon's teleport, a tear picked up (Deep Archimedea). Pickups the script moves, enemies' spawns and lifts are none.
    @{ key = 'LaunchActionClone.lua: Starting grapple for: '; rx = 'Starting grapple for: (?<av>TennoAvatar\d+) .*?from Vector\((?<p>[^)]*)\) to '; name = 'stoodAt'; what = 'grapple' }
    @{ key = 'LaunchActionClone.lua: [Grapple] finished'; rx = ', pos = Vector\((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'grappleEnd' }
    @{ key = 'EIDOLONMP: Avatar left the zone: '; rx = 'left the zone: (?<av>TennoAvatar\d+), player pos: Vector\((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'own' }
    @{ key = 'NarmerSortieArchonMission.lua: Teleported TennoAvatar'; rx = 'Teleported (?<av>TennoAvatar\d+) to Vector\((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'own' }
    # (2026-12-28, for the fixed open-world maps) The game's own list of the squad's bodies, and a rider getting off (it names nobody).
    @{ key = ' PlayerAv TennoAvatar'; rx = ' PlayerAv (?<av>TennoAvatar\d+) human \S+ id \d+ pos \((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'listed' }
    @{ key = 'Rider avatar at start of detach is Pos:('; rx = 'start of detach is Pos:\((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'rider' }
    @{ key = 'EntratiSwarmMission.lua: Collected 1 tear at Vector('; rx = 'Collected 1 tear at Vector\((?<p>[^)]*)\)'; name = 'stoodAt'; what = 'near' }
    @{ key = 'TeleportAndFade: '; rx = 'TeleportAndFade: \d+ (?<av>TennoAvatar\d+) -> Vector\((?<p>[^)]*)\)'; name = 'jumped' }
    # On leaving a level the game lets go of its streamed tiles by name ("/Lotus/Levels/Zariman/<tile>/Scope"), the only
    # list of a level's tiles in the log; it gives no places (tileNames).
    # (2026-12-28) They come in the level's own order: on Fornax the place in it, from 0, is the N of the paths "/Layer255/LayerN/..."
    # (checked against the lines that name a layer and its tile together). Not so in the open worlds, whose landscape is 0 while its camps are under Layer1 (tileList).
    @{ key = 'Removing streamed layer: /Lotus/Levels/'; rx = 'Removing streamed layer: /Lotus/Levels/(?<set>\w+)/(?<sub>(?:\w+/)+)?(?<t>\w+)/Scope\b'; name = 'tileGone' }
    # Where the squad starts: "Trying to spawn at player-spawn /Layer255/Layer1/Layer12/Prefab10/...Spawn0" (startPath).
    @{ key = 'Trying to spawn at player-spawn /Layer'; rx = 'at player-spawn (?<p>/Layer[\w/]+)'; name = 'startPath' }
    # (2026-12-28, the owner on the map's tiles: "like spy consoles") A Spy vault's data console: 5.0 s after the hack (nearly always, on
    # Fornax) the player's hands leave it, told over three lines, the last two without a time: "ActionEndPosRot was set for
    # ...WarframeAnimTrees/... but never used:", "/Lotus/Types/Actions/IntelHackAction, ...", "pos: (x, y, z, 0) rot: ...".
    # Enemies write the same about their own actions.
    # (2026-12-28) It is night on the Plains and the Teralyst has come up. And a stay's end at a door with no trigger of its own in the
    # log (a Nightwalk, an open world): the first player at it. Touched and left again is told by "TownTriggerEmptied".
    @{ key = 'TeralystEncounter.lua: Teralyst spawned'; rx = 'Teralyst spawned'; name = 'teralyst' }
    @{ key = 'EIDOLONMP: TownTriggerFirstTouched'; rx = 'TownTriggerFirstTouched'; name = 'townDoor' }
    @{ key = 'ActionEndPosRot was set for /Lotus/Types/'; rx = 'was set for /Lotus/Types/\S*WarframeAnimTrees/'; name = 'handsOff' }
    @{ key = '/Lotus/Types/Actions/IntelHackAction, '; rx = 'IntelHackAction, '; name = 'handsOffData' }
    # (2026-12-28, the owner on the map: "where syndicate medallions are picked up") The game's reward popup, for anything given: a
    # medallion's has its picture ("...DogTag...") loaded 19 to 49 ms before, but only the first of its kind in a mission; the
    # next has nothing beside it, which only its sound tells (pickupLines, development builds). Nor is it said who took it.
    @{ key = ': Resource load completed 0x'; rx = '\(/Lotus/Interface/Icons/StoreIcons/\S*?(?<p>\w+)\.png\)'; name = 'rewardIcon' }
    # A Mobile Defense's terminal by its path, 15 to 19 ms after its stage starts: "/Layer1/Layer13/Prefab6/ReplicatedHitSwitch0"
    # among the "Destroyed entities:".
    @{ key = '/ReplicatedHitSwitch'; rx = '^[^/]*(?<p>/Layer[\w/]+/ReplicatedHitSwitch\d+)\s*$'; name = 'terminalPath' }
    @{ key = 'OperatorTransference.lua: Creating OperatorAvatar'; rx = 'Creating OperatorAvatar .*?at Vector\((?<p>[^)]*)\) for (?<who>.+?)\s*$'; name = 'operatorOut' }
    # The intro film's end on a host (1.5 to 15 s later: from then on the player can move), and the other way out: a road
    # on Fornax or the Zariman left on foot writes no "All players extracting" but the hub's layer 0 coming in, with
    # where the player stands (another layer: gone back into the mission). See Pantheon.EeLog.psm1, parser 24.
    @{ key = 'Cinematic cleared'; name = 'filmEnd' }
    @{ key = 'EIDOLONMP: Start streaming to layer '; rx = 'EIDOLONMP: Start streaming to layer (?<n>\d+), player position: Vector\((?<p>[^)]*)\)'; name = 'layerIn' }
    # (2026-12-13, the owner left a Spy from the menu) The abort: the ship that follows is 'abandoned', not 'over'.
    @{ key = 'TopMenu.lua: Abort'; name = 'aborted' }
    # (2026-12-13, the owner's Fornax Spy) The vaults: "Intel.lua: Spy: Vault 2 data console hacked.", "Popup reward
    # tier 1", "Vault Status: 3 total, 2 cracked, 0 failed.", "Mission complete, extraction marked."
    @{ key = 'Intel.lua: Spy: '; rx = 'Intel\.lua: Spy: (?<t>.+?)\.?\s*$'; name = 'spy' }
    # Fornax's Jesters (slot machines): a weapon ("SlotMachine weapon picked up by", then its ammo) or a buff, seen only
    # when the game first builds that buff in the session ("Spot-building .../SlotMachine/SlotMachineAbilityEfficiencyBuff").
    @{ key = 'SingleUseWeaponAmmo in the inventory set to'; rx = 'SingleUseWeaponAmmo in the inventory set to (?<n>\d+)'; name = 'jester'; what = 'weapon' }
    @{ key = 'SlotMachine weapon picked up by'; name = 'mode'; what = 'none' }
    @{ key = 'SlotMachine/SlotMachine'; rx = 'SlotMachine/SlotMachine(?<k>\w+)'; name = 'jester'; what = 'buff' }
    # Gear: Air Support (Ordis: "support incoming"), an On Call crewmate, and the crewmate's calls.
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/PlayerShip/AirSupport/'; rx = 'AirSupport/\w+/D(?<k>[A-Za-z]+)'; name = 'gear'; what = 'airSupport' }
    # (2026-12-13, the owner's Fornax Spy) Liset Air Support's find: "Liset air support Golden Instinct found 3 rare pickups in range(150)".
    # (2026-12-14, the owner's quest item pickup on a Fornax bounty) A hub's numbered pickup sets a dialogue flag (Manifold8)
    # while TauMafiaTitleCard shows; the bare hub name (no number) is a visit, nothing to tell.
    @{ key = 'Dialogue: Boolean '; rx = 'Dialogue: Boolean (?<hub>Lastbloom|Manifold|Rustgarden)(?<n>\d*)\s*$'; name = 'questItem' }
    @{ key = 'LisetAirSupport.lua: Liset air support '; rx = 'Liset air support (?<k>.+?) found (?<n>\d+) rare pickups'; name = 'gear'; what = 'airFind' }
    @{ key = 'CrewMember.lua: Setup crew member'; name = 'gear'; what = 'crewmate' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/RailjackCrew/'; rx = 'RailjackCrew/\w+/DRJCrew(?<k>[A-Za-z]+?)RJ'; name = 'gear'; what = 'crewCall' }
    # (2026-12-13, the owner) A Hokra brother's sword spin: shooting the blue core on his back breaks it.
    @{ key = 'SiphonGuardAbility.lua: Shattering Core'; name = 'coreBroken' }
    # (2026-12-13, the owner's H-09 tank hunt) The ship loading: a mission that wrote no MISSION_SCORE (an assassination
    # whose end screen closed itself, straight to the ship) is over; the player is on the ship.
    @{ key = 'FrameworkCmd::OpenLevel - /Lotus/Levels/Proc/PlayerShip'; rx = 'OpenLevel - /Lotus/Levels/Proc/PlayerShip'; name = 'ship' }
    @{ key = 'MISSION_SCORE'; rx = 'Sys \[Info\]: MISSION_SCORE (?<node>\S+)'; name = 'score' }
    # (2026-12-25, the owner: "I'm doing an exterminate against the Scaldra ... There's a unique EE log event") The supply
    # crate of a Hollvania Exterminate: 1 not begun, 2 its keys can be taken (two in the one run seen), 3 opened, 4 lost:
    # written 120.0 s after 2 on the run the owner let fail, so that is its limit (Steel Path; no line says it).
    @{ key = 'EscalationExtermination.lua: ModeState = '; rx = 'EscalationExtermination\.lua: ModeState = (?<n>\d+)'; name = 'mode'; what = 'crateState' }
    @{ key = 'EscalationExtermination.lua: Picked up: SupplyCrateKeyPickup'; name = 'mode'; what = 'crateKey' }
    @{ key = 'EscalationExtermination.lua: Sabotage Cache: Gave cache reward'; name = 'mode'; what = 'crateOpen' }
    @{ key = 'ActivateAPCEncounter.lua: Activating Encounter'; name = 'mode'; what = 'apc' }
    @{ key = '/ScaldraExterminate/DExtermComplete'; name = 'mode'; what = 'exterDone' }
    # (2026-12-27, Perita) The same words in other factions' Exterminates ("DExtermComp0140Catulast", "DExtermObjCompRetreatLotus").
    @{ key = 'new transmission: DExterm'; rx = 'Queuing new transmission: DExterm(?:Comp\d|Complete\d|ObjComp)'; name = 'mode'; what = 'exterDone' }
    # (2026-12-27) An Exterminate's elite squad, written as Convoy's and the engineer's are; enemies brought by dropship; a safe whose key lies somewhere in the level.
    @{ key = 'ExterminateMissionFlowManager.lua: SpawnEliteEnemy '; rx = 'SpawnEliteEnemy (?<role>Leader|Squad \w+): /Npc/(?:HM)?(?<agent>\w+?)Agent\d*\s+Spawned'; name = 'convoyElite' }
    @{ key = 'DropshipReinforcement.lua: Dropship Spanwed'; name = 'mode'; what = 'dropship' }
    @{ key = 'LockedSafe.lua: Key spawn: '; name = 'mode'; what = 'safeKey' }
    # (2026-12-25, the owner's Excavation) An excavator set down (written twice, by its body's number) and a dig paid out.
    # Its health, shields and place are in no line: the panel has them. Lotus says when its power is full
    # (the panel then writes FULL, no number) and when it has run out. A dig takes 100 s from there, and the time without
    # power on top (4 digs: 100.1, 145.6, 123.5 and 100.0 s; the two long ones ran out of power twice each).
    @{ key = '/DExcavUnpower'; name = 'mode'; what = 'exUnpowered' }
    @{ key = '/DExcavFullPower'; name = 'mode'; what = 'exFull' }
    @{ key = 'ExcavationMission.lua: SetObjective ExcavatorAvatar'; rx = 'ExcavationMission\.lua: SetObjective ExcavatorAvatar(?<n>\d+)'; name = 'mode'; what = 'exDeployed' }
    @{ key = 'ExcavationMission.lua: Survival: Gave reward tier'; rx = 'ExcavationMission\.lua: Survival: Gave reward tier (?<n>\d+)'; name = 'mode'; what = 'exReward' }
    # (2026-12-28, an Excavation with an end) No reward line there: the first of two excavators left its site 'killed' by the site
    # itself, 102.5 s after it was set down; the last wrote nothing, the extraction opened as its 100 s were over. Killed by
    # anyone else it is lost (four seen in the Duviri, in other words: not yet in a mission of its own).
    @{ key = 'Game [Info]: Excavator was killed by '; rx = 'Excavator was killed by [\d,]+ / [\d,]+ damage(?: from (?:an? )?(?<src>.+?))?\s*$'; name = 'mode'; what = 'exEnded' }
    @{ key = 'Survival: Gave reward tier'; rx = 'SurvivalMission\.lua: Survival: Gave reward tier (?<tier>\d+) at (?<el>[\d.]+)'; name = 'survivalTier' }
    # (s59) Survival's clock starts at ENDLESS; a capsule used is written with the clock's second. Mobile Defense
    # writes each terminal's stage with its length and the target's health then. Void Cascade counts pillars.
    @{ key = 'State Change: ENDLESS'; rx = 'SurvivalMission\.lua: (?<vc>Zariman Survival \(Void Cascade\)|Survival): State Change: ENDLESS'; name = 'survivalClock' }
    # (2026-12-12) A converted Lich or Sister: the line after its creature says it fights for the player (renamed
    # 'AllyNemesis', so not counted as an enemy). Kuva siphons in a Kuva Survival.
    @{ key = 'SetupNemesis.lua: ally encounter'; rx = 'SetupNemesis\.lua: ally encounter'; name = 'nemesisAlly' }
    # (2026-12-25, the owner: "This log shows a special enemy that spawned in from another player") A Lich, Sister or Coda
    # comes for one player, whom the host's log names (whether a client's does is not known); its bodies are set up as it
    # stands there; a stab ends it: a good one that is the last beats it for good, a wrong one lets it go (that one
    # writes no "final stab" line). A second one waits until the first is over.
    @{ key = 'NemesisMission.lua: target player: '; rx = 'NemesisMission\.lua: target player: (?<who>.+?)\s*$'; name = 'nemesis'; what = 'target' }
    @{ key = 'SetupNemesis.lua: setting up nemesis '; rx = 'setting up nemesis (?<k>\w+?)Avatar\d+'; name = 'nemesis'; what = 'body' }
    @{ key = 'is the primary lich'; rx = 'SetupNemesis\.lua: (?<k>\w+?)Avatar\d+ is the primary lich'; name = 'nemesis'; what = 'here' }
    @{ key = 'KuvaLichFinisher.lua: lich finisher success'; rx = 'final stab: (?<s>true|false) flees: (?<f>true|false)'; name = 'nemesis'; what = 'stab' }
    @{ key = 'encounter for good stab'; name = 'nemesis'; what = 'good' }
    @{ key = 'encounter for wrong stab'; name = 'nemesis'; what = 'wrong' }
    @{ key = 'Queuing nemesis encounter'; name = 'nemesis'; what = 'queue' }
    @{ key = 'Survival: Kuva: Extractor'; rx = 'Survival: Kuva: Extractor (?<s>setup started|defense completed|destroyed)'; name = 'siphon' }
    @{ key = 'Capsule activated at'; rx = 'SurvivalMission\.lua: Survival: Capsule activated at (?<s>\d+) seconds'; name = 'capsule' }
    @{ key = 'Defense stage'; rx = 'MobileDefense\.lua: Mobile Defense: Defense stage (?<n>\d+) of (?<of>\d+) (?<what>started|done)(?:\. Time: (?<t>\d+) Health: (?<hp>[\d.]+))?'; name = 'mdStage' }
    # (2026-12-11, the owner's cascade on Tau) The game's panel reads 'Round: 2 | Exolizers retired: 5': 'Pillars used' is the
    # exolizers retired, and 'Difficulty increasing to: N' is round N beginning (with 'Gave reward tier N-1' just before).
    @{ key = 'Difficulty increasing to'; rx = 'Void Cascade\): Difficulty increasing to: (?<n>\d+)'; name = 'cascadeRound' }
    # (2026-12-25, 206 lines in 4 kept logs) Which exolizer the Thrax took ("corrupt") or was cleansed, by its place:
    # "ZarimanSurvivalWraithSpawner.lua: CLIENT: Past while for corrupt. Pillar at Vector(x, y, z)", the host's with HOST.
    # The two words' meaning is from the wording; a map can show them.
    @{ key = 'ZarimanSurvivalWraithSpawner.lua: '; rx = 'WraithSpawner\.lua: (?:HOST|CLIENT): .*?for (?<s>corrupt|cleanse)d?(?:ed)?\.? [Pp]illar at Vector\((?<p>[^)]*)\)'; name = 'exolizer' }
    @{ key = 'Pillars used increased'; rx = 'Void Cascade\): Pillars used increased to: (?<n>\d+)'; name = 'pillars' }
    # (2026-12-12, the owner's Steel Path survival on Ooid, Perita) The sandstorm survival of Tau's high moon: no 'Gave reward
    # tier' line; every 5 minutes the sandstorm manager writes 'Round Completed' and pushes the storm back (the reward screen
    # follows), then names the next storm. 'Host ApplySandstormDebuff script' / 'RemoveSandstormDebuff script' come in pairs as
    # the player goes in and out of the storm (written by the host: in a squad, anyone's). Tornadoes come and go with a running
    # count. Each round's bonus: a crystal spawns, is picked up and deposited, an elite squad comes, its commander killed drops
    # a syndicate medallion. Life support capsules are written as 'incoming' when one is on its way.
    @{ key = 'SandstormManager Init'; rx = 'SurvivalMissionSandstormManager\.lua: SandstormManager Init'; name = 'mode'; what = 'ssInit' }
    @{ key = 'SandstormManager.lua: Round Completed'; rx = 'SurvivalMissionSandstormManager\.lua: Round Completed'; name = 'mode'; what = 'ssRound' }
    @{ key = 'Host ApplySandstormDebuff script'; rx = 'Host ApplySandstormDebuff script running'; name = 'mode'; what = 'ssIn' }
    @{ key = 'Host RemoveSandstormDebuff script'; rx = 'Host RemoveSandstormDebuff script running'; name = 'mode'; what = 'ssOut' }
    # (2026-12-12, the owner's squad run on Ooid) Each entry is followed by who went in (the name with its platform glyph):
    # the leaving line names no one, so in a squad only the entries can be told apart; yours are counted by name.
    @{ key = 'ApplySandstormDebuff instigator'; rx = 'ApplySandstormDebuff instigator Avatar: player Name: (?<who>\S+)'; name = 'mode'; what = 'ssWho' }
    @{ key = 'Active Tornado Count:'; rx = 'SurvivalMissionTornadoManager\.lua: Active Tornado Count: (?<n>\d+)'; name = 'mode'; what = 'ssTornado' }
    @{ key = 'Bonus Objective State Changed:'; rx = 'SurvivalMissionBonusObjective\.lua: Bonus Objective State Changed: (?<s>[A-Z_]+)'; name = 'mode'; what = 'ssBonus' }
    @{ key = 'Enemy Squad Commander Killed'; rx = 'SurvivalMissionBonusObjective\.lua: Enemy Squad Commander Killed'; name = 'mode'; what = 'ssCommander' }
    @{ key = 'Syndicate Medallion Spawned'; rx = 'SurvivalMissionBonusObjective\.lua: Syndicate Medallion Spawned'; name = 'mode'; what = 'ssMedallion' }
    # (2026-12-27) It has landed and can be used, 31 s after 'incoming' (30.2 to 41.5 s, 114 pairs); those that stood there from the start have no 'incoming'.
    @{ key = 'Spawned usable life support capsule'; rx = 'SurvivalMission\.lua: Survival: Spawned usable life support capsule'; name = 'mode'; what = 'ssCapsuleReady' }
    # (2026-12-27) A client's log has neither line: there the voice tells it, on Tau and in Hollvania (5 of 5 the same moment as
    # 'usable' in a solo mission; on Tau 31 s after its 'incoming'). The voice leaves some capsules out. Only "Received":
    # the line after it names the same sound again.
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/TauSurvival/DTauSurvivalLifeSuppIncoming'; name = 'mode'; what = 'ssVoiceIncoming' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/TauSurvival/DTauSurvivalInterimCap'; name = 'mode'; what = 'ssVoiceReady' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DFirstLife'; name = 'mode'; what = 'ssVoiceReady' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/1999/ScaldraSurvival/DIntCapsule'; name = 'mode'; what = 'ssVoiceReady' }
    # (2026-12-27) An endless mission may be left: the voice says so with the first reward (18 missions of 7 kept logs). Not
    # the calls to leave now ("DExtractUrgent"), nor "DFirstRaidSuccess", which comes at other moments too.
    @{ key = 'SurvivalExtractionReady'; name = 'mode'; what = 'mayLeave' }
    @{ key = '/DExtraction'; rx = '/DExtraction\d'; name = 'mode'; what = 'mayLeave' }
    @{ key = '/DTauSurvivalExtractionEndless'; name = 'mode'; what = 'mayLeave' }
    @{ key = '/DTauCascadeExtractEndless'; name = 'mode'; what = 'mayLeave' }
    @{ key = '/DExcavExtraction'; name = 'mode'; what = 'mayLeave' }
    @{ key = '/DFloraDefenseExtraction'; name = 'mode'; what = 'mayLeave' }
    # (2026-12-27) A Capture's target; the Moon's Sentient scouts, about 5 s before they come; a mission's hidden caches;
    # an Excavation's dig sites; Icebind's next event, 3 to 55 s before it starts; the focus an Operator's kill gives.
    @{ key = 'CaptureNew.lua: Capture: Target '; rx = 'CaptureNew\.lua: Capture: Target (?<k>fleeing|Captured)(?:\. Total: (?<t>\d+), Captured: (?<n>\d+), Escaped: (?<x>\d+))?'; name = 'mode'; what = 'capTarget' }
    @{ key = 'THEY ARE INCOMING'; rx = 'SentientTrooperSpawnScript\.lua:\s+THEY ARE INCOMING'; name = 'mode'; what = 'sentientsComing' }
    @{ key = 'SabotageCaches.lua: Sabotage: Spawned '; rx = 'SabotageCaches\.lua: Sabotage: Spawned (?<n>\d+) caches'; name = 'mode'; what = 'caches' }
    @{ key = ' extractors found'; rx = 'ExcavationMission\.lua: (?<n>\d+) extractors found'; name = 'mode'; what = 'digSites' }
    @{ key = 'Waiting for event to start: '; rx = 'Waiting for event to start: (?<k>\w+?)EventScriptTrigger'; name = 'mode'; what = 'icebindNext' }
    @{ key = 'RewardFocus.lua: '; rx = 'RewardFocus\.lua: \S+ killed \S+, rewarding (?<n>\d+) focus XP'; name = 'mode'; what = 'focusKill' }
    # (2026-12-28) Life support at zero. The
    # power at which a Netracell's drones come, told as it starts ("Disruptions 1st at 68 2nd at 131"); an area scanned
    # in The Fragmented's Assassination.
    @{ key = 'Survival: Host - first reward'; rx = 'Host - first reward'; name = 'mode'; what = 'ssFirstReward' }
    @{ key = 'Life support ran out at '; rx = 'SurvivalMission\.lua: Survival: Life support ran out at (?<s>[\d.]+)'; name = 'mode'; what = 'ssRanOut' }
    @{ key = 'EntratiVoidVaults.lua: Disruptions 1st at '; rx = 'Disruptions 1st at (?<n>\d+) 2nd at (?<b>\d+)'; name = 'mode'; what = 'ncDrones' }
    @{ key = 'Cleared area/round '; rx = 'EntratiSwarmMission\.lua: .*?Cleared area/round (?<n>\d+)'; name = 'mode'; what = 'swarmArea' }
    @{ key = 'Spawned incoming life support capsule'; rx = 'SurvivalMission\.lua: Survival: Spawned incoming life support capsule'; name = 'mode'; what = 'ssCapsule' }
    @{ key = 'Starting wave'; rx = 'WaveDefend\.lua: Starting wave (?<wave>\d+(?:\.\d+)?), spawning a total of (?<total>\d+)(?: tier-(?<tier>\d+) enemies)?(?:[^(]*\((?<cap>\d+) simultaneous(?:, (?<ex>[\d.]+)% chance of eximus)?)?'; name = 'wave' }
    # (2026-12-16, asked: "Defense wave details") The wave's last part, where eximus come more often ("Eximus Rush
    # parameters: last 25% of the wave = 11 enemies, with a chance of 20% to spawn as eximus"), and each enemy made
    # ("Spawned a /Npc/RifleLancer4 @ ..., total spawned in current wave: 12").
    @{ key = 'Eximus Rush parameters'; rx = 'WaveDefend\.lua: Eximus Rush parameters: last (?<pct>\d+)% of the wave = (?<n>\d+) enemies, with a chance of (?<ch>[\d.]+)%'; name = 'waveRush' }
    @{ key = 'total spawned in current wave:'; rx = 'WaveDefend\.lua: Spawned a .*total spawned in current wave: (?<n>\d+)'; name = 'waveSpawned' }
    # (2026-12-16, asked: "exterminate's target and length") "TriggerAlarm.lua: Exterminate: 108 enemies over 1225m
    # (difficulty: 1)", written as the mission sets up.
    @{ key = 'Exterminate: '; rx = 'TriggerAlarm\.lua: Exterminate: (?<n>\d+) enemies over (?<m>\d+)m(?: \(difficulty: (?<d>[\d.]+)\))?'; name = 'exterminate' }
    # (2026-12-16) Defense's count of a wave's enemies still to kill, every 10 s or so ("WaveDefend: num enemies left 23").
    @{ key = 'num enemies left'; rx = 'WaveDefend\.lua: WaveDefend: num enemies left (?<n>\d+)'; name = 'waveLeft' }
    # (2026-12-25) Between Defense's waves: "_SleepBetweenWaves(6)" ends a wave, and the next came that many seconds later
    # (11 of 11); "SpawnLoopDone (2)", the wave's last enemy is made; a boss asked for in a wave drops in about 4 s later.
    @{ key = 'WaveDefend.lua: _SleepBetweenWaves('; rx = '(?<!HMFlora)WaveDefend\.lua: _SleepBetweenWaves\((?<n>\d+)'; name = 'waveRest' }
    @{ key = 'WaveDefend.lua: SpawnLoopDone'; rx = '(?<!HMFlora)WaveDefend\.lua: SpawnLoopDone'; name = 'waveAllOut' }
    @{ key = 'Scripted boss spawn requested in wave'; rx = 'WaveDefend\.lua: \d*defense - Scripted boss spawn requested in wave (?<n>\d+)'; name = 'waveBoss' }
    @{ key = 'Spawning Stalker'; rx = 'LotusGameRules\.lua: Spawning Stalker, Max Enemy Level: (?<lvl>\d+)'; name = 'bossComing' }
    @{ key = 'spawned persistent enemy'; rx = 'LotusGameRules\.lua: spawned persistent enemy'; name = 'bossSpawned' }
    @{ key = 'persistent enemy was killed'; rx = 'LotusGameRules\.lua: persistent enemy was killed'; name = 'bossKilled' }
    @{ key = 'BbSpawnHokra'; rx = 'Received Transmission: \S*BbSpawnHokra(?<who>[A-Z][a-z]+)'; name = 'hokraName' }
    @{ key = 'TauBlackRainWeather'; rx = 'SpawnWeatherEffect: \S*TauBlackRainWeather'; name = 'rainPossible' }
    # (s59) Challenges. A step reached: "Display Progress: CasinoNodeBChallenge", written twice as the game's pop-up
    # opens. Finished: "NotifyWorldStateChallengeCompleted for faction upgrade challenge /Lotus/Types/Challenges/
    # FactionUpgrades/CasinoNodeBChallenge". A bounty's own: "TauChallengeMgr.lua: Beginning challenge mission:
    # /Lotus/Types/Challenges/Tau/TauKillEximusEasyChallenge", then "Setting JobChallengeState to 1. 'COMPLETE'".
    @{ key = 'Display Progress: '; rx = 'Sys \[Info\]: Display Progress: (?<key>\w+)\s*$'; name = 'challengeStep' }
    @{ key = 'NotifyWorldStateChallengeCompleted'; rx = 'NotifyWorldStateChallengeCompleted for .*?/(?<key>\w+)\s*$'; name = 'challengeDone' }
    @{ key = 'Beginning challenge mission:'; rx = 'TauChallengeMgr\.lua: Beginning challenge mission: \S*/(?<key>\w+)\s*$'; name = 'jobChallenge' }
    @{ key = 'Tau Challenges: Sub Mission failed'; rx = 'TauChallengeMgr\.lua: Tau Challenges: Sub Mission failed'; name = 'jobChallengeFailed' }
    @{ key = 'Setting JobChallengeState to 1'; rx = 'TauChallengeMgr\.lua: Setting JobChallengeState to 1\b'; name = 'jobChallengeDone' }
    @{ key = '_RainCheck'; rx = '_RainCheck'; name = 'rainSign' }
    @{ key = 'TscVulchieAgent'; rx = 'OnAgentCreated /Npc/TscVulchieAgent'; name = 'rainSign' }
    # (2026-12-13, the owner joined a Racket in Black Rain as a client) A client's log has no OnAgentCreated or _RainCheck:
    # the Vulchies' animation warnings are its sign. (2026-12-26) The state set on joining is 2 in every client's Fornax mission
    # (8 of 8), raining or not: it only says that it can rain there. It was told as a rain 3 to 5 s into each.
    @{ key = 'BlackRainState=2'; rx = 'SetNetPersistentVar called on the client: BlackRainState=2'; name = 'rainPossible' }
    @{ key = 'TscVulchieAnimTreeController'; rx = 'TscVulchie/TscVulchieAnimTreeController'; name = 'rainSign' }
    @{ key = "during it's enrage"; rx = "was destroyed during it's enrage"; name = 'rainSign' }
    @{ key = 'Relic for this mission'; rx = 'want to equip (?<relic>.+? Relic) for this mission'; name = 'relic' }
    @{ key = 'ProjectionRewardChoice.lua: Got rewards'; rx = 'ProjectionRewardChoice\.lua: Got rewards'; name = 'relicRound' }
    # (2026-12-15, the owner's Convoy: the reward screen opened, its rewards never came and the whole squad was stuck) The
    # screen opening; its rewards mostly come within 6 s ("Got rewards"); none 90 s later is told.
    @{ key = 'VoidProjections: OpenVoidProjectionRewardScreen'; rx = 'VoidProjections: OpenVoidProjectionRewardScreen'; name = 'relicScreen' }
    # (2026-12-26) One line for each reward shown, within 2 ms of "Got rewards" (18 reward screens of 8 days); then what
    # ends the screen: the choice's countdown, or the host's own close. The shut-down line can come minutes later.
    @{ key = 'ProjectionRewardChoice.lua: Missing icon data'; rx = 'ProjectionRewardChoice\.lua: Missing icon data'; name = 'relicReward' }
    @{ key = 'ProjectionRewardChoice.lua: Selection countdown done'; rx = 'ProjectionRewardChoice\.lua: Selection countdown done'; name = 'relicClosed' }
    @{ key = 'ProjectionRewardChoice.lua: Relic reward screen shut down'; rx = 'ProjectionRewardChoice\.lua: Relic reward screen shut down'; name = 'relicClosed' }
    @{ key = 'VoidProjections: CloseVoidProjectionRewardScreen'; rx = 'VoidProjections: CloseVoidProjectionRewardScreen'; name = 'relicClosed' }
    # (2026-12-15) Convoy (Tau, MT_CONVOY_DEFENSE): an elite squad (the game's banner "Elite Enemy Squad Spawned"), the
    # vehicle at its end (a delivery: a relic round follows in a Fissure), and the Egg Mines on the road (hacked, shot, gone off).
    @{ key = 'ConvoyDefense.lua: SpawnEliteEnemy '; rx = 'SpawnEliteEnemy (?<role>Leader|Squad \w+): /Npc/(?:HM)?(?<agent>\w+?)Agent\d*\s+Spawned'; name = 'convoyElite' }
    # (2026-12-15, the owner's second Convoy) Out of fuel: its state goes to 100 or 110 (Catulast's "outta fuel" call with it);
    # 30 again: moving.
    @{ key = 'ConvoyDefense.lua: ModeState = '; rx = 'ConvoyDefense\.lua: ModeState = (?<n>\d+)'; name = 'convoyState' }
    # (2026-12-15) A hub picked from the star chart ("Confirm sector PeritaHub_HUB"), just before its name comes as a mission's.
    @{ key = 'GenericMenu.lua: Confirm sector '; rx = 'GenericMenu\.lua: Confirm sector (?<s>\w+)'; name = 'sector' }
    # (2026-12-15) The level a "Mission name" loads, in the same moment: a hub's ends in "_HUB".
    @{ key = 'ThemedSquadOverlay.lua: Host loading {'; rx = 'ThemedSquadOverlay\.lua: Host loading \{.*"name":"(?<s>[^"]+)"'; name = 'hostLoading' }
    # (2026-12-14, the owner's Silica, a Steel Path Incursion) Engineer Defense (Tau, MT_MOBILE_DEFENSE, EngineerDefense.lua): the
    # engineer walks to a point (GO_TO_NEXT), stops to be defended (DEFEND), the point is done (DEFEND_COMPLETED); three points,
    # then COMPLETED. Its elite squads come as Convoy's do; Syndicate medallions are marked on the map; a stuck engineer is moved.
    # (2026-12-14, the owner: "that script error caused a noticeable drop in frames") A burst of one game script's errors
    # (Follie's Ink Clone threw 32 in about a second): told once a minute at most, as the likely cause of a stutter.
    @{ key = 'Script [Error]: Script Error: '; rx = 'Script \[Error\]: Script Error: (?<path>/Lotus/\S+?)\.lua'; name = 'scriptError' }
    # (2026-12-14, the owner's Garnet Assassination) Kigah's Thumper (Perita's boss): its laser (5 in the fight).
    # (2026-12-14, the owner: "the mines are a key function of the boss fight") A Warframe hits one of the Thumper's mines
    # and it flies into the boss, breaking one of the 9 plates its armoured phase shows (the owner's second fight: 9 into it, 9 plates;
    # the first logged 8); one knocked at a spot ("target pos = ") is not counted ("... Minehit by TennoAvatar440, target = HMPrimeThumperBossAvatar480"): counted, by player.
    @{ key = 'ThumperBossTargetedMineProjectile.lua: '; rx = 'Minehit by (?<av>\w+?Avatar\d+), target = \w*ThumperBoss'; name = 'thumperMine' }
    # (2026-12-14, the owner: "the attacks that send out the mines onto the field") No line names the attack; its mines
    # landing do: a burst of "Projectile::Die() twice on HMThumperTargetedMineProjectile" (11, 3 and 9 within a second in the
    # owner's fight, his hits on the boss a few seconds after). Five within 2 s is told, once in 8 s.
    @{ key = 'Projectile::Die() twice on HMThumperTargetedMineProjectile'; rx = 'Projectile::Die\(\) twice on HMThumperTargetedMineProjectile'; name = 'thumperVolley' }
    # (2026-12-14, the owner, going through a numbered frame of each attack) The Thumper's wind-up (an animation behaviour
    # started, about 10 s, then the Supernova explosion) is its Supernova every time; its intro cutscene starts once the
    # three control relays are charged (the game writes no line for a relay done).
    @{ key = 'HMPrimeThumperBossAgent'; rx = 'HMPrimeThumperBossAgent\d+ UsePowerSuitAbilitiesBehavior started child script behavior PlayAnimationBehavior'; name = 'thumperNova' }
    @{ key = 'Thumper/ThumperBossIntro'; rx = 'Cinematic \S+ Start, .*Thumper/ThumperBossIntro\w*_cin'; name = 'thumperIntro' }
    # (2026-12-18, asked for the movement trail: a new map page per level) A level loaded: "Client finished loading
    # /Lotus/Levels/Proc/<region>/<tileset>/<seed>.lp. Sending CMSG_LOAD_COMPLETE to server." comes once per load, for
    # the ship, a hub and a mission alike, the host's game and a client's ("...lp(255) finished loading resources" is
    # beside it each time). A level a hub's map loads into (a Nightwalk) writes only "<level>.lp(255) finished loading
    # resources (client)" and "..., connect mode=1": those are read too, and a load already read is not counted again.
    # See 'levelLoaded' below for what it keeps.
    @{ key = 'Client finished loading /Lotus/Levels/'; rx = 'Client finished loading (?<p>/Lotus/Levels/\S+?)\.lp\b'; name = 'levelLoaded' }
    @{ key = '.lp(255) finished loading resources'; rx = '(?<p>/Lotus/Levels/\S+?)\.lp\(\d+\) finished loading resources'; name = 'levelLoaded' }
    # (2026-12-14, the owner: "make the boss ring show for assassination missions when the boss is activated") An
    # Assassination's boss comes in with its intro cutscene (a "...Boss...Intro..._cin" scene).
    @{ key = '_cin.fbx'; rx = 'Cinematic \S+ Start, .*first: \S*Boss\S*Intro\S*_cin\.fbx'; name = 'assassinIntro' }
    # (2026-12-25, the owner's Psamathe) The Hyena Pack: both beaten.
    @{ key = 'DoubleFeatureBoss.lua: VIPs killed'; name = 'assassinDone' }
    # The Lotus's call once an assassination's target is dead (Lephantis and the Hyena Pack, one run of each).
    @{ key = 'ObjectiveCompleteAssassinateTransmission'; name = 'assassinDone' }
    # (2026-12-25, the owner: "I just released a Fortuna prisoner during this mission. I want to see if the EE log catches
    # that") On a Corpus ship the log has no word of a prisoner, only a picker for a token, and once one is given a
    # checkpoint of kind 8 and a pop-up of standing. Seen once: told as likely.
    @{ key = 'GreedTokenSelect.lua: DBG: HudVis'; name = 'tokenPicker' }
    # (2026-12-25, asked: "see or know when I'm at the 1999 computer") The ship's 1999 computer (the Pom-2) opens with 1 and
    # closes with 0. The log names none of its pages: the calendar is told from the picture (Pantheon.CalendarOwned.psm1).
    @{ key = 'RetroMessenger.lua: DBG: HudVis '; rx = 'RetroMessenger\.lua: DBG: HudVis (?<v>\d+)'; name = 'pomScreen' }
    @{ key = 'CommitInventoryCheckpointToDB(8,'; name = 'tokenGiven' }
    # (2026-12-14) A cutscene playing and ending: the boss bar is not read while one plays.
    @{ key = 'Sys [Info]: Cinematic /'; rx = 'Cinematic \S+ (?<ev>Play|Stop)\('; name = 'cinema' }
    @{ key = 'Clear Cinematic this:'; rx = '(?<ev>Clear) Cinematic this:'; name = 'cinema' }
    @{ key = 'ThumperBossLaserAbility.lua: ACTIVATING LASER'; rx = 'ThumperBossLaserAbility\.lua: ACTIVATING LASER'; name = 'thumperLaser' }
    @{ key = 'EngineerDefense.lua: SpawnEliteEnemy '; rx = 'SpawnEliteEnemy (?<role>Leader|Squad \w+): /Npc/(?:HM)?(?<agent>\w+?)Agent\d*\s+Spawned'; name = 'convoyElite' }
    @{ key = 'EngineerDefense.lua: Mode State Changed: '; rx = 'EngineerDefense\.lua: Mode State Changed: (?<s>\w+)'; name = 'engineerState' }
    @{ key = 'EngineerDefense.lua: Attach marker to HMSyndicateMedallion'; rx = 'Attach marker to HMSyndicateMedallion(?<l>\w)Pickup'; name = 'engineerMedallion' }
    @{ key = 'EngineerDefense.lua: EngineerDefense.lua engineer teleported'; rx = 'engineer teleported'; name = 'engineerStuck' }
    @{ key = 'ConvoyDefense.lua: Vehicle reached Terminus'; rx = 'ConvoyDefense\.lua: Vehicle reached Terminus'; name = 'convoyDelivered' }
    @{ key = 'EggMine.lua: '; rx = 'EggMine\.lua: (?:userdata: \S+: )?(?<how>Disarmed successfully|Destroyed via damage|Detonated)\s*$'; name = 'convoyMine' }
    # (2026-12-25) "local player gets reward NULL": a round shown in which the player's own relic gave nothing.
    @{ key = 'local player gets reward NULL'; name = 'relicNone' }
    # The player's own relic's reward each round (the others' come only as account ids), the relic's refinement as it
    # loads after it is chosen, each relic closed (all 10 reactant in: the Gambler's line), and the buff it gives. The buff is named
    # only the first time its kind loads in a game session, and only by the gear it is for, never by its effect.
    @{ key = 'local player gets reward'; rx = 'VoidProjections: local player gets reward \S*/(?<item>\w+)\s*$'; name = 'relicRoll' }
    @{ key = '/Lotus/Types/Game/Projections/T'; rx = 'ResourceLoader \S+ \(/Lotus/Types/Game/Projections/T(?<tier>\d)\w*?(?<ref>Bronze|Silver|Gold|Platinum)\)'; name = 'relicRefine' }
    # (2026-12-14, the owner's Void Traces) A relic refined at the Void Relics screen: the game's yes/no ("Refine Axi K14 Relic
    # to RADIANT? It will cost 100."), then the relic list filled again when it is done.
    # (2026-12-14, the owner's ask) A syndicate rank-up: the game's confirm (its last line "and 100,000 to earn the title of
    # Celebrity with Fornax Alliance?") and the title screen that follows a yes.
    @{ key = ' to earn the title of '; rx = '(?<cost>[\d,]+) to earn the title of (?<title>.+?) with (?<syn>.+?)\?, title='; name = 'rankAsk' }
    @{ key = 'SyndicateTitleEarned.swf'; rx = 'Created \S*SyndicateTitleEarned\.swf'; name = 'rankDone' }
    # (2026-12-14, the owner's ask) A mystery's wrong accusation: the game's "WRONG CULPRIT ... please wait until daily reset".
    @{ key = 'Dialog::CreateOk(description=You are on a Nightwalk'; rx = 'You are on a Nightwalk'; name = 'nightwalk' }
    @{ key = '>WRONG CULPRIT<'; rx = 'WRONG CULPRIT'; name = 'wrongCulprit' }
    @{ key = '>CULPRIT IDENTIFIED!<'; rx = 'CULPRIT IDENTIFIED'; name = 'wrongCulprit'; right = $true }
    @{ key = 'Dialog::CreateOkCancel(description=Refine '; rx = 'description=Refine (?<relic>\w+ \w+) Relic to (?<tier>[A-Z]+)\? It will cost (?<cost>[\d,]+)'; name = 'relicUpgradeAsk' }
    @{ key = 'ThemedProjectionManager.lua: PopulateInventoryGrid'; rx = 'PopulateInventoryGrid\s*$'; name = 'relicUpgradeDone' }
    # (2026-12-14, the owner claimed Nightwave standing) EpisodeChallenges.lua: OnSyndicateLevelUp(true, {"AffiliationTag":
    # "RadioLegionIntermission16Syndicate","Level":46,"LevelIncrease":2,"InventoryChanges":{"MiscItems":[{ItemType, ItemCount}]}}).
    @{ key = 'OnSyndicateLevelUp('; rx = '"AffiliationTag":"RadioLegion\w*","Level":(?<lvl>\d+),"LevelIncrease":(?<inc>\d+)'; name = 'nightwaveRank' }
    @{ key = 'DVRCOpened'; rx = 'Received Transmission: \S*/DVRCOpened'; name = 'relicOpened' }
    @{ key = 'PickUps/VoidTearSealerBuff'; rx = 'Spot-building /Lotus/Types/PickUps/VoidTearSealerBuff(?<kind>[A-Za-z]+)'; name = 'relicBonus' }
    @{ key = 'Revive completed on '; rx = 'Revive completed on (?<full>(?<avatar>\w+?)\d*)$'; name = 'revive' }
    @{ key = 'Logged in '; rx = 'Sys \[Info\]: Logged in (?<who>\S+)'; name = 'self' }
    # "<who> was downed by 315 / 314 damage from a level 155 Entropic using a DarkKuvaEximusGuidedProj" (the "from"
    # and "level" parts are not always there); "was killed by" is the same shape.
    # (2026-12-13) A Loop Defense's 'Scheduling simulated damage' is not a down: caught first and left alone.
    @{ key = 'Scheduling simulated damage'; name = 'mode'; what = 'none' }
    @{ key = ' - set damage controller: '; name = 'mode'; what = 'none' }
    # (2026-12-15) Two keys, so a line that only says "damaged" ("Camper can now be damaged!") is not taken for one.
    @{ key = ' was downed by '; rx = 'Game \[Info\]: (?<who>.+?) was (?<how>downed|killed) by [\d,]+ / [\d,]+ damage(?: from (?:an? )?(?:level (?<lvl>\d+) )?(?<src>.+?))?(?: using an? (?<with>\S+))?\s*$'; name = 'down' }
    @{ key = ' was killed by '; rx = 'Game \[Info\]: (?<who>.+?) was (?<how>downed|killed) by [\d,]+ / [\d,]+ damage(?: from (?:an? )?(?:level (?<lvl>\d+) )?(?<src>.+?))?(?: using an? (?<with>\S+))?\s*$'; name = 'down' }
    # (2026-12-27) Where a Fornax mission's way out is, from its start on (host or alone; 7 of 7 times the player stood 11 to 16 m
    # from it at the end), who reached it, and who worked a console. A hub's own trigger is a TennoAvatarHubTown's.
    @{ key = 'EIDOLONMP: Created dynamic town trigger at Vector('; rx = 'EIDOLONMP: Created dynamic town trigger at Vector\((?<p>[^)]*)\) /Lotus/Types/TauFornax/'; name = 'wayOut' }
    @{ key = 'MultiAvatarTrigger: /Layer255/'; rx = 'MultiAvatarTrigger: /Layer255/\S*StreamingTrigger\d* avatar: (?<av>TennoAvatar\d+) entered'; name = 'wayOutIn' }
    @{ key = 'CipherAction::DoPostAction for '; rx = 'CipherAction::DoPostAction for (?<av>TennoAvatar\d+)\b'; name = 'hackedBy' }
    # Things named with their own place (2026-12-27): a Netracell's area (its place comes on the next lines), a Treasurer, a Deacon,
    # a dropped rocket launcher, a Necramech, a Gruzzling.
    @{ key = 'EntratiVoidVaults.lua: ----[Drone] - Area marker spawned'; name = 'areaMarked' }
    @{ key = 'EntratiVoidVaults.lua: Vector('; rx = 'EntratiVoidVaults\.lua: Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'area' }
    @{ key = 'Aristocrat Treasurer Spawned at Vector('; rx = 'Aristocrat Treasurer Spawned at Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'treasurer' }
    @{ key = 'Spawning Deacon Marker at Vector('; rx = 'Spawning Deacon Marker at Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'deacon' }
    @{ key = 'Rocket Launcher dropped at Vector('; rx = 'Rocket Launcher dropped at Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'launcher' }
    # A Defense's last wave has no end of its own: won, this comes just before the result (3 of 3, and never in the middle of a
    # mission, as "Mission Succeeded" does); lost, its target is killed.
    @{ key = 'LotusGameRules::EndMissionRMI(0)'; name = 'defenseEnd'; say = 'The defense is done' }
    @{ key = 'LoopDefend.lua: Loop Defense target avatar killed'; name = 'defenseEnd'; say = 'The defense target was lost' }
    # Rescue (2026-12-27, one mission of an Archon Hunt): the timer, a wrong cell, the hostage's. Its cell's number is written at the
    # start ("Hostage cell=4"), but not which door that is.
    @{ key = 'Rescue.lua: Rescue: '; rx = 'Rescue\.lua: Rescue: (?<k>SaveHostageTimer|No hostage in this cell|Hostage found)'; name = 'rescue' }
    # Deep Archimedea's Assassination (2026-12-27): scanners to charge, each named by its place. The last
    # round's are no longer needed when the boss comes; no line has the boss's own place.
    @{ key = 'EntratiSwarmMission.lua: Scanner at Vector('; rx = 'Scanner at Vector\((?<p>[^)]*)\) switching state from \w+ to (?<k>SELECTED|CHARGED|AVAILABLE)\b'; name = 'thingAt'; what = 'scanner' }
    @{ key = 'Entrati Swarm - State Change: BOSS_PHASE'; name = 'swarmBoss'; say = 'The Fragmented: the fight begins' }
    @{ key = 'Entering Octopede Boss State: OctopedePhase2'; name = 'swarmBoss'; say = 'The Fragmented: phase 2 of 2' }
    @{ key = 'Entering Octopede Boss State: Complete'; name = 'swarmBoss'; say = 'The Fragmented defeated' }
    @{ key = 'Teleporting all players to a point near Vector('; rx = 'NarmerSortieArchonMission\.lua: Teleporting all players to a point near Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'arena' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/Twins/DTwinsMedusaLocksCleared'; name = 'mapVoice'; say = 'All locks are cleared' }
    @{ key = 'NecramechControl.lua: Successfully spawned mech from spawner'; rx = 'NpcSpawnPoint\d+ \(Vector\((?<p>[^)]*)\)\)'; name = 'thingAt'; what = 'mech' }
    @{ key = 'Gruzling Spawned at Vector('; rx = 'Gruzling Spawned at Vector\((?<p>[^)]*)\)'; name = 'thingAt'; what = 'gruzzling' }
    @{ key = '1999Defense.lua: Moving defense avatar from start pos'; rx = 'Moving defense avatar from start pos = Vector\([^)]*\) to \S+ @ Vector\((?<p>[^)]*)\)'; name = 'guarded' }
    # (2026-12-25) Where a Defense's target stands ("LoopDefend.lua: Defense avatar was spawned at position (187.75, ...)").
    @{ key = 'Defense avatar was spawned at position ('; rx = 'Defense avatar was spawned at position \((?<p>[^)]*)\)'; name = 'guarded' }
    # (2026-12-25) Whose a companion is: written as its body is made, at every load and after every respawn, each time with
    # a new number; and a companion's death by that number, a moment before the line with its given name ("Laika").
    @{ key = ' setting owner Avatar to TennoAvatar'; rx = 'Avatar(?<id>\d+) setting owner Avatar to (?<owner>TennoAvatar\d+)'; name = 'petOwner' }
    @{ key = 'LotusSentinelAvatar with ID '; rx = 'LotusSentinelAvatar with ID (?<id>\d+) (?:got creator change\..*NewCreator: (?:(?<owner>TennoAvatar\d+)|(?<gone>NULL))|(?<died>died\b))'; name = 'petOwner' }
    # The kind of body behind a number ("SentinelAvatar: registering CatbrowPetAvatar2040"): before the creator line on a
    # host, after it on a client.
    @{ key = 'SentinelAvatar: registering '; rx = 'SentinelAvatar: registering (?<kind>\w+?)Avatar(?<id>\d+)'; name = 'petOwner' }
    # A down that ends in one of the player's revives writes no "Revive completed", only this; the companion is made anew.
    @{ key = 'Applying revive penalty to '; rx = 'Applying revive penalty to (?<who>\S+)'; name = 'respawn' }
    # (2026-12-25) Second Chance's clock and how it ended. The lines say "Player", never who: it is the player who went
    # down just before. The clock is no exact end: a rescue came 23 s after a clock of 13 s.
    @{ key = 'FocusSecondChanceMeter.lua: time until drain:'; rx = 'FocusSecondChanceMeter\.lua: time until drain: (?<n>\d+)'; name = 'chanceClock' }
    @{ key = 'after failing Second Chance'; rx = 'FocusSecondChanceMeter\.lua: Player went back into bleedout after failing Second Chance'; name = 'chanceFailed' }
    # (2026-12-25) The level's alarm: 0 calm, 1 alarm, 2 lockdown. "Panic button activated" alone is no alarm: a Mirage's
    # trap or a reset writes it too. A Railjack's boarders can be written twice, about 1 s apart.
    @{ key = 'Triggering panic events, current status = '; rx = 'Alarm System: Triggering panic events, current status = \d+, new status = (?<n>[012])\b'; name = 'levelAlarm' }
    @{ key = 'Boarding Party Squad Spawned'; rx = 'RailjackBordingParty\.lua: Boarding Party Squad Spawned'; name = 'boarders' }
    @{ key = 'using Second Chance'; rx = 'Player revived using Second Chance'; name = 'secondChance' }
    @{ key = 'NotifyDied'; rx = 'Sentinel with ID (?<id>\d+) owned by (?<who>[^/\s]+)'; name = 'companionDied' }
    @{ key = 'change=UNREGISTERED'; rx = 'PlayersChanged\. Player=(?<who>[^,]+), change=UNREGISTERED'; name = 'playerLeft' }
    # (2026-12-18, the play watch: a Void Cascade became "TauNode105") A host migration: it starts with "InitializeHostMigration"
    # (also written when a mission ends and the squad goes back to a hub), the level loads again with its own sync line, and
    # "FinalizeHostMigration" gives the enemies killed so far, then "- complete" (see 'migrationStart', 'sync', 'migrationKills').
    @{ key = 'AIDIR: InitializeHostMigration'; rx = 'AIDIR: InitializeHostMigration'; name = 'migrationStart' }
    @{ key = 'FinalizeHostMigration - num killed agents:'; rx = 'FinalizeHostMigration - num killed agents: (?<n>\d+)'; name = 'migrationKills' }
    @{ key = 'FinalizeHostMigration - complete'; rx = 'FinalizeHostMigration - complete'; name = 'migration' }
    # (2026-12-14) Written only on the host's machine: the host extracts while someone else stays on.
    @{ key = "Host doesn't want to continue, but someone else wants"; rx = "Game \[Info\]: Host doesn't want to continue, but someone else wants"; name = 'hostLeaves' }
    @{ key = 'RngSentSlotMachine instances'; rx = 'Spawned (?<n>\d+) RngSentSlotMachine instances'; name = 'jesters' }
    # (2026-12-12, the owner's Kuva Fortress survival) A Security Bypass picked up, by whom (the action line after it is
    # the same pick-up); the alarm panel hacked at the start of a Kuva survival.
    @{ key = 'Sending /Lotus/Sounds/Dialog/GenericMissions/SurvivalSecurityBypass/DSurvivalSecurityBypassUsed'; rx = 'DSurvivalSecurityBypassUsed\w* to (?<who>\S+)'; name = 'bypassSpent' }
    # (2026-12-12, the owner's ask) A Kuva Larvling (its mercy makes a Kuva Lich): its creature, with the Queen's guard's
    # transmission ("KuvaLich/LichTeaseEvent/...") at the same moment.
    # (2026-12-12, the owner's Earth exterminate) A syndicate's death squad: its warning transmission
    # ("Dialog/Syndicates/NewLoka/DConsequence0930NewLoka"), then 9 s later its drop table loads with the squad (five
    # Infested Ancients there, all of one type in the log: their kinds and deaths are not written).
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/Syndicates/'; rx = 'Dialog/Syndicates/(?<s>\w+)/DConsequence'; name = 'deathSquad' }
    @{ key = 'SpectreBPDropTable'; rx = 'Spot-loading /Lotus/Types/DropTables/(?<s>\w+?)SpectreBPDropTable'; name = 'deathSquadHere' }
    @{ key = 'OnAgentCreated /Npc/KuvaLarvling'; rx = 'OnAgentCreated /Npc/KuvaLarvling'; name = 'larvling' }
    @{ key = 'Security Bypass picked up by'; rx = 'Security Bypass picked up by (?<av>\S+)'; name = 'bypassPick' }
    @{ key = 'Survival: Alarm panel hacked'; rx = 'Survival: Alarm panel hacked'; name = 'alarmHacked' }
    @{ key = 'Spawned SecurityCredentialsPickup'; rx = 'Spawned SecurityCredentialsPickup(?: at pos: Vector\((?<p>[^)]*)\))?'; name = 'bypassKey' }
    @{ key = 'TauSurvivalSecurityCredentialsAction'; rx = 'TauSurvivalSecurityCredentialsAction'; name = 'bypassUsed' }
    @{ key = 'has gained'; rx = 'Weapon in slot (?<slot>\w+) with ID (?<id>[0-9a-fA-F]{24}) has gained (?<xp>\d+) XP'; name = 'xp' }
    # Hell-Scrub survival (Hollvania): Amir warns 'LastChance' about 15 s before a Hell-Scrub is overtaken; 'SpawnedEnemy'
    # as it is, when a Techrot Babau comes out of it (the owner's mission of 2026-12-11: 14 of 14 Babau so).
    @{ key = '/DScrubber'; rx = 'Received Transmission: \S*/DScrubber(?<what>LastChance|SpawnedEnemy)'; name = 'scrubber' }
    @{ key = 'Created /Lotus/Interface/'; rx = 'Created /Lotus/Interface/(?:\w+/)*(?<swf>\w+)\.swf'; name = 'screen' }
    # (s59) Each mode's progress, as the owner's gauntlet logged it (2026-12-10; planning note 46). Read by
    # Add-PantheonLiveModeLine; `what` says which line it is. Keys are chosen so no rule above takes the line first.
    # (s59) Fornax's own modes, from the owner's runs of 2026-12-11. Racket: districts open (TauRacketMission ModeState 3),
    # chips are delivered in loads of up to 2,000 at a recipient (TauRacketDepositAvatar), the district clears (4), and
    # 7 is the extraction. Mayhem: destruction scores points ('Awarding N value'), each danger level sends a hit squad
    # (KILL_HIT_SQUAD, back to MISSION_START when it is dead), EXTRACT at the end. Before the generic 'ModeState = '.
    @{ key = 'TauRacketMission.lua: ModeState = '; rx = 'TauRacketMission\.lua: ModeState = (?<n>\d+)'; name = 'mode'; what = 'rkState' }
    @{ key = 'TauRacketDepositAvatar.lua: Racket Debug - Deposit Ended'; rx = 'Amount Deposited: (?<amt>[\d.]+)'; name = 'mode'; what = 'rkDeposit' }
    # (2026-12-13) A client's deposits say 0 chips: it is told it is a client, and counts the deliveries from the radio.
    @{ key = 'TauRacketMission.lua: Racket: Client:'; rx = 'Racket: Client:'; name = 'mode'; what = 'rkClient' }
    @{ key = 'FornaxMissions/Racket/DRacket'; rx = 'Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/Racket/DRacket(?:First)?ChipsDelivered'; name = 'mode'; what = 'rkDelivered' }
    @{ key = 'Racket Debug - Deposit Cap Updated'; rx = 'Deposit Cap Updated: (?<cap>\d+) - Player Cap Updated: (?<carry>\d+)'; name = 'mode'; what = 'rkCap' }
    # The twins beaten, for the host and a squad member alike (a member's log has none of the arena's states).
    @{ key = 'TauTwinsAssassination.lua: ModeState = 4'; rx = 'TauTwinsAssassination\.lua: ModeState = (?<s>4)\b'; name = 'mode'; what = 'twArena' }
    @{ key = 'SentientTwinArenaScript.lua: New Arena State:'; rx = 'SentientTwinArenaScript\.lua: New Arena State:\s+(?<s>.+?)\s*$'; name = 'mode'; what = 'twArena' }
    @{ key = 'TauHighwayMission.lua: entered group id'; rx = 'TauHighwayMission\.lua: entered group id (?<n>\d+)'; name = 'mode'; what = 'hwGroup' }
    @{ key = 'BalloonConsoleControl.lua: Paratrooper Console: '; rx = 'Paratrooper Console: (?<k>Attaching marker|Console interact failed|Completed paratrooper)'; name = 'mode'; what = 'paraConsole' }
    @{ key = 'AssassinateTankMission.lua: Setting '; rx = 'Setting (?<lvl>primary|secondary) objective text: \S*/(?<k>\w+)'; name = 'mode'; what = 'tankObj' }
    @{ key = 'AssassinateTankMission.lua: Clearing secondary objective'; rx = 'Clearing secondary objective'; name = 'mode'; what = 'tankHintClear' }
    @{ key = 'AssassinateTankMission.lua: Barricade destroyed'; rx = 'Barricade destroyed'; name = 'mode'; what = 'tankBarricade' }
    @{ key = 'Remaining health of barricade: '; rx = 'Remaining health of barricade: (?<n>\d+)'; name = 'mode'; what = 'tankBarHp' }
    @{ key = 'LasrianTankAvatarScript.lua: Weakpoint Destroyed'; rx = 'Weakpoint Destroyed'; name = 'mode'; what = 'tankWeak' }
    @{ key = 'WaveDefend.lua: Giving '; rx = 'WaveDefend\.lua: Giving (?<n>\d+) of (?<item>\S+) to player'; name = 'mode'; what = 'waveGive' }
    @{ key = 'MayhemMission.lua: Awarding'; rx = 'MayhemMission\.lua: Awarding (?<n>\d+) value'; name = 'mode'; what = 'mhScore' }
    @{ key = 'MayhemMission.lua: Reached danger level'; rx = 'MayhemMission\.lua: Reached danger level (?<n>\d+)'; name = 'mode'; what = 'mhLevel' }
    @{ key = 'MayhemMission.lua: Spawning hit squad'; rx = 'Spawning hit squad: num=(?<n>\d+), level=Range\[(?<lo>\d+), (?<hi>\d+)\]'; name = 'mode'; what = 'mhSquad' }
    @{ key = 'MayhemMission.lua: ModeState = '; rx = 'MayhemMission\.lua: ModeState = (?<s>[A-Z_]+)'; name = 'mode'; what = 'mhState' }
    @{ key = 'Pillars corrupted increased'; rx = 'Void Cascade\): Pillars corrupted increased to: (?<n>\d+)'; name = 'mode'; what = 'vcCorrupted' }
    # Disruption
    # (2026-12-13, the owner's Legacyte Harvest, MT_ENDLESS_CAPTURE) Kalymos comes, tracks a Legacyte, the fight, the capture.
    # (2026-12-13, the owner's Ascension on Brutus, with a Sister of Parvos at the top) The cave, the pod, the elevator's ride
    # (an assault squad boards every 31 s or so), the Sister, extraction.
    @{ key = 'AscensionMission.lua: Changing state to: '; rx = 'Changing state to: (?<k>CAVE PHASE|POD INTO ELEVATOR PHASE|ELEVATOR PHASE|SISTER_FIGHT|EXTRACTION PHASE)'; name = 'mode'; what = 'asState' }
    @{ key = 'AscensionMission.lua: Starting Assault Elevator'; name = 'mode'; what = 'asAssault' }
    # (2026-12-16, asked: "I'm also talking about log data that calls out what's happening in the mission") Duviri's
    # Lone Story: its plan is written at the start (each stage's encounter), then each encounter's start and end, the
    # reward of each stage (a portal stage writes no end, only its reward), the revives used, the Orowyrm.
    @{ key = 'DuviriMissionSetup.lua: Stage '; rx = 'DuviriMissionSetup\.lua: Stage (?<n>\d+)\s*$'; name = 'mode'; what = 'dvStage' }
    @{ key = 'DuviriMissionSetup.lua: Selected encounter: '; rx = 'Selected encounter: (?<e>\S+)'; name = 'mode'; what = 'dvPlan' }
    @{ key = 'ENCMGR: Encounter '; rx = 'ENCMGR: Encounter \[?(?<p>/Lotus/Types/Gameplay/Duviri/Encounters/[^\]\s]+)\]? (?<k>started|has completed)'; name = 'mode'; what = 'dvEnc' }
    @{ key = 'Giving Duviri rewards - tier:bonus '; rx = 'Giving Duviri rewards - tier:bonus (?<n>\d+)'; name = 'mode'; what = 'dvReward' }
    @{ key = 'DuviriStoryQuestLib::Revive -- Avatar '; rx = 'num revives: (?<t>\d+), revives used: (?<n>\d+)'; name = 'mode'; what = 'dvRevive' }
    # (2026-12-13, the owner: "the three beacons are used to summon a sister of parvos at the top ... optional") The log
    # has no line per beacon: Ordis's 'DSisBeacon' line is his warning when the first is picked up (the owner, 2026-12-13): all
    # three summon the Sister at the top.
    @{ key = 'Main Elevator reach the top'; name = 'mode'; what = 'asTop' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/JadeShadows/Ascension/DSisBeacon'; name = 'mode'; what = 'asBeacon' }
    @{ key = 'Sister of Parvos died on Ascension'; name = 'mode'; what = 'asSister' }
    # (2026-12-13, the owner's Kuva Flood on a reactor Sabotage, Gradivus) The reactor's steps, and the Kuva siphon told by
    # the Lotus's and the Worm Queen's lines (the log has no other trace of it).
    @{ key = 'Sabotage: Coolant Cells Removed: '; rx = 'Coolant Cells Removed: (?<n>\d+) / (?<t>\d+)'; name = 'mode'; what = 'sbCoolant' }
    @{ key = 'Sabotage: Fuel cell added'; name = 'mode'; what = 'sbFuel' }
    @{ key = 'Sabotage: Console hacked'; name = 'mode'; what = 'sbHacked' }
    @{ key = 'Elemental Layers: Level-wide '; rx = 'Level-wide (?<k>\w+) event'; name = 'mode'; what = 'sbHazard' }
    @{ key = 'Received Transmission: /Lotus/Sounds/Dialog/KuvaSiphons/DKS'; rx = 'KuvaSiphons/DKS(?<k>ApproachSiphon|BraidDestroyed|SiphonDestroyed)'; name = 'mode'; what = 'kfSiphon' }
    @{ key = 'InfestedCapture.lua: Changing state to: '; rx = 'Changing state to: (?<k>WAITING FOR KALYMOS|LOCATING THE ENEMY|FIGHT PHASE)'; name = 'mode'; what = 'lhState' }
    @{ key = 'due to round Scaling'; rx = 'Adjusted InfestedCapture(?<k>\w+?)''s health due to round Scaling: \d+, adjustedHealth: (?<n>\d+)'; name = 'mode'; what = 'lhFoe' }
    @{ key = 'InfestedCapture.lua: CompleteCapture'; name = 'mode'; what = 'lhCaught' }
    @{ key = 'State change: ARTIFACT_ROUND'; rx = 'Disruption: State change: ARTIFACT_ROUND(?<done>_DONE)?\s*$'; name = 'mode'; what = 'dsRound' }
    # (2026-12-25) Each round draws one good effect and three bad ones for its four conduits as it starts (6 of 6 rounds),
    # long before a conduit is opened. The codes' names are in no line, and the numbers are not the letters A to D (the one
    # line with a letter pairs it with another number each round), so an effect is told only as its conduit opens.
    @{ key = 'Disruption: Randomized '; rx = 'Disruption: Randomized (?<w>buff|debuff) for area (?<n>\d+)'; name = 'mode'; what = 'dsEffect' }
    @{ key = 'Starting defense for artifact'; rx = 'Disruption: Starting defense for artifact (?<n>\d+)'; name = 'mode'; what = 'dsStart' }
    @{ key = 'Completed defense for artifact'; rx = 'Disruption: Completed defense for artifact (?<n>\d+)'; name = 'mode'; what = 'dsDone' }
    @{ key = 'Failed defense for artifact'; rx = 'Disruption: Failed defense for artifact (?<n>\d+)'; name = 'mode'; what = 'dsLost' }
    @{ key = 'reached conduit'; rx = 'Disruption: Demolyst reached conduit (?<c>\w+)'; name = 'mode'; what = 'dsReached' }
    @{ key = 'Boss Killed for artifact'; rx = 'Disruption: Boss Killed for artifact (?<n>\d+)'; name = 'mode'; what = 'dsDemolyst' }
    @{ key = 'Total score is'; rx = 'Disruption: Total score is (?<n>\d+)'; name = 'mode'; what = 'dsScore' }
    @{ key = 'complete so far this mission'; rx = 'Disruption: Total artifacts complete so far this mission: (?<n>\d+)'; name = 'mode'; what = 'dsTotal' }
    # Void Flood
    @{ key = 'Report Event: New round'; rx = 'ZarimanCorruptionMission\.lua: \|\s+Report Event: New round'; name = 'mode'; what = 'vfRound' }
    @{ key = 'Corruption Meter:'; rx = 'ZarimanCorruptionMission\.lua: \|\s+Corruption Meter: (?<p>[\d.]+)% of (?<max>[\d.]+)'; name = 'mode'; what = 'vfMeter' }
    @{ key = 'new closed count is'; rx = 'Void fracture closed, new closed count is (?<n>\d+)'; name = 'mode'; what = 'vfClosed' }
    @{ key = 'New void fracture spawned'; rx = 'New void fracture spawned with id (?<n>\d+)'; name = 'mode'; what = 'vfOpened' }
    @{ key = 'New State: End of round'; rx = 'ZarimanCorruptionMission\.lua: New State: End of round'; name = 'mode'; what = 'vfRoundEnd' }
    @{ key = 'Spawned wraith squad member'; rx = 'Spawned wraith squad member (?<n>\d+)'; name = 'mode'; what = 'vfThrax' }
    @{ key = 'Debuff level '; rx = 'Debuff level (?<dir>increased|decreased) to level (?<lvl>\d+), (?:added|removed) debuff \S*?CorruptionMissionDebuff(?<id>\w+)'; name = 'mode'; what = 'vfCondition' }
    # Void Armageddon (the exodampers are the branches' barracks; the Void Angel is its boss)
    @{ key = 'Active branch is'; rx = 'DynamicAssassinateEndless\.lua: Active branch is (?<b>\w+), target is'; name = 'mode'; what = 'vaAttack' }
    @{ key = 'Clearing target'; rx = 'DynamicAssassinateEndless\.lua: Clearing target \S+ in\s+branch (?<b>\w+)'; name = 'mode'; what = 'vaDefended' }
    @{ key = 'Angel branch:'; rx = 'DynamicAssassinateEndless\.lua: Angel branch: (?<b>\w+)'; name = 'mode'; what = 'vaAngelComing' }
    @{ key = 'All angels were spawned'; rx = 'DynamicAssassinateEndless\.lua: All angels were spawned'; name = 'mode'; what = 'vaAngel' }
    @{ key = 'Ethereal Angel destroyed'; rx = 'VoidAngel\.lua: Ethereal Angel destroyed'; name = 'mode'; what = 'vaEthereal' }
    # (2026-12-12, the owner's Zariman Void Flood) The Zariman's opt-in Void Angel, in any Zariman mission: up when
    # its body is enabled, killed with its own line. Its Ethereal Angels are destroyed the same way as Armageddon's.
    @{ key = 'ANGL Enabling Angel Avatar'; rx = 'ZarimanHandleVoidAngelSpawns\.lua: ANGL Enabling Angel Avatar'; name = 'mode'; what = 'zaAngel' }
    # (2026-12-25) The angel's changes of phase, twice an angel, 6 to 16 s each.
    @{ key = 'ANGL CheckDarkKuvaEximusSpawn Phase change'; rx = 'ZarimanHandleVoidAngelSpawns\.lua: ANGL CheckDarkKuvaEximusSpawn Phase change (?<w>Start|Recovered)\b'; name = 'mode'; what = 'zaAngelPhase' }
    @{ key = 'Players cleansed all corrupted pillars'; rx = 'ZarimanSurvivalMission\.lua: Log: Players cleansed all corrupted pillars'; name = 'mode'; what = 'zaPillarsClean' }
    @{ key = 'ANGL Opt-In Void Angel Killed'; rx = 'ZarimanHandleVoidAngelSpawns\.lua: ANGL Opt-In Void Angel Killed'; name = 'mode'; what = 'zaAngelKilled' }
    @{ key = 'Killed all the angels'; rx = 'DynamicAssassinateEndless\.lua: Killed all the angels'; name = 'mode'; what = 'vaAngelKilled' }
    # (2026-12-15) The Archon Hunt's last mission (NarmerSortieArchonMission.lua): the Archon in two
    # fights; after the first it flees, two Deacons are killed and their helmets placed to open its door, it is chased,
    # and the second fight ends in a finisher, then extraction. Its intro cinematic is not a "Boss...Intro" one.
    @{ key = 'NarmerSortieArchonMission.lua: Beginning Boss Fight Phase'; rx = 'NarmerSortieArchonMission\.lua: Beginning Boss Fight Phase (?<n>\d+)'; name = 'mode'; what = 'arPhase' }
    # (2026-12-26, the owner's Themisto) Alad V as he comes in: his Assassination has no intro film that names him.
    @{ key = 'OnAgentCreated /Npc/AladBossAgent'; name = 'mode'; what = 'aladCame' }
    @{ key = 'OnAgentCreated /Npc/Archon'; rx = 'OnAgentCreated /Npc/Archon(?<w>[A-Z][a-z]+)Agent'; name = 'mode'; what = 'arName' }
    @{ key = 'NarmerSortieArchonMission.lua: Playing Archon Struggle'; rx = 'NarmerSortieArchonMission\.lua: Playing Archon Struggle Cinematic'; name = 'mode'; what = 'arFled' }
    @{ key = 'NarmerSortieArchonMission.lua: Starting Sub Objective: Kill'; rx = 'NarmerSortieArchonMission\.lua: Starting Sub Objective: Kill (?<n>\d+) Deacons'; name = 'mode'; what = 'arDeacons' }
    @{ key = 'NarmerSortieArchonMission.lua: Deacon Defeated'; rx = 'NarmerSortieArchonMission\.lua: Deacon Defeated'; name = 'mode'; what = 'arDeacon' }
    @{ key = 'NarmerSortieArchonMission.lua: Helmet Placed'; rx = 'NarmerSortieArchonMission\.lua: Helmet Placed - total: (?<n>\d+)'; name = 'mode'; what = 'arHelmet' }
    @{ key = 'NarmerSortieArchonMission.lua: Beginning Boss Chase'; rx = 'NarmerSortieArchonMission\.lua: Beginning Boss Chase'; name = 'mode'; what = 'arChase' }
    @{ key = 'NarmerSortieArchonMission.lua: Enabling Extraction'; rx = 'NarmerSortieArchonMission\.lua: Enabling Extraction'; name = 'mode'; what = 'arDone' }
    # The Archon's finisher (some 5 s before extraction): the kill.
    @{ key = 'FinisherAction::Execute for explicit finisher /Lotus/Types/Enemies/NewWar/Archons/'; rx = 'FinisherAction::Execute for explicit finisher /Lotus/Types/Enemies/NewWar/Archons/Archon\w*Finisher'; name = 'mode'; what = 'arDone' }
    # (2026-12-15) The Profit-Taker (the game's "Camper"): its shields down, the pylons a client is told of, its death.
    @{ key = 'Camper->StartVulnerable()'; rx = 'Camper->StartVulnerable\(\)'; name = 'mode'; what = 'ptVuln' }
    @{ key = 'SetNetPersistentVar called on the client: PylonsDestroyed='; rx = 'SetNetPersistentVar called on the client: PylonsDestroyed=(?<n>\d+)\s*$'; name = 'mode'; what = 'ptPylons' }
    @{ key = 'ArachnoidCamperScript.lua: CamperPreDeath'; rx = 'ArachnoidCamperScript\.lua: CamperPreDeath'; name = 'mode'; what = 'ptDead' }
    @{ key = 'NarmerSortieArchonMission.lua: Spawning a Deacon'; rx = 'NarmerSortieArchonMission\.lua: Spawning a Deacon$'; name = 'mode'; what = 'arDeaconUp' }
    @{ key = 'ParalyzingScreamPNW.lua: make '; rx = 'ParalyzingScreamPNW\.lua: make \w+ (?<s>invulnerable|weak)$'; name = 'mode'; what = 'arGuard' }
    @{ key = 'after Round'; rx = 'DynamicAssassinateEndless\.lua: Gave reward tier (?<tier>\d+) after Round (?<r>\d+)'; name = 'mode'; what = 'vaRound' }
    # (2026-12-15) The pollen Defense of Perita (HMFloraWaveDefend.lua, HMFloraDefenseArea.lua): rounds of waves until
    # the squad has deposited the pollen ("Deposit -> 2/3"); "Starting wave" there gives a difficulty (1, 2, 2.5, 3...),
    # "Defense wave: N" the count of waves.
    @{ key = 'FLORA: Deposit -> '; rx = 'HMFloraDefenseArea\.lua: FLORA: Deposit -> (?<n>\d+)/(?<of>\d+)'; name = 'mode'; what = 'floraDeposit' }
    @{ key = 'FloraDefense_PollinateAccomplished'; rx = 'HMFloraWaveDefend\.lua: FLORA: Transmission \(Global\):FloraDefense_PollinateAccomplished'; name = 'mode'; what = 'floraDone' }
    @{ key = 'HMFloraWaveDefend.lua: Defense wave:'; rx = 'HMFloraWaveDefend\.lua: Defense wave: (?<n>\d+)'; name = 'mode'; what = 'floraWave' }
    # (2026-12-15) At login the ship is loaded with this line alone (no FrameworkCmd line), so Heimdall had no place
    # until the first level change; after a mission it follows the FrameworkCmd line, and the ship rule does nothing then.
    @{ key = 'ServerFramework:OpenLevel - /Lotus/Levels/Proc/PlayerShip'; rx = 'ServerFramework:OpenLevel - /Lotus/Levels/Proc/PlayerShip'; name = 'ship' }
    # Mirror Defense
    @{ key = 'Loop Defense wave:'; rx = 'LoopDefend\.lua: Loop Defense wave: (?<n>\d+)'; name = 'mode'; what = 'mdWave' }
    @{ key = 'move to next finished'; rx = 'LoopDefend\.lua: move to next finished'; name = 'mode'; what = 'mdMoved' }
    @{ key = 'Waiting for stalkers'; rx = 'LoopDefend\.lua: Mission continue\. Waiting for stalkers'; name = 'mode'; what = 'mdRewards' }
    @{ key = 'SetupDefenseTargetsInformation - Done, there are '; rx = 'LoopDefend\.lua: SetupDefenseTargetsInformation - Done, there are (?<n>\d+) targets'; name = 'mode'; what = 'mdTargets' }
    # Interception. The log names the sides the other way round (2026-12-27, an Archon Hunt's Interception: Lotus says that a tower is
    # captured at each "Enemy control", that all are at the fourth, and that one is lost at "Tenno control"; both rounds were won so).
    @{ key = 'is now under Enemy control'; rx = 'TerritoryMission\.lua: (?<p>\w+)(?: has)? is now under Enemy control'; name = 'mode'; what = 'icTaken' }
    @{ key = 'is now under Tenno control'; rx = 'TerritoryMission\.lua: (?<p>\w+)(?: has)? is now under Tenno control'; name = 'mode'; what = 'icLost' }
    @{ key = 'Players won - rewarding'; rx = 'TerritoryMission\.lua: Players won - rewarding items'; name = 'mode'; what = 'icRound' }
    # Alchemy (ModeState 3 collecting, 4 mixing; MeltdownMode is the pressure while it mixes, 9 when done)
    @{ key = 'Host signalling reward'; rx = 'EntratiLabAlchemy\.lua: Alchemy: Host signalling reward (?<n>\d+)'; name = 'mode'; what = 'alCrucible' }
    @{ key = 'EntratiAlchemy/D'; rx = 'Received Transmission: /Lotus/Sounds/Dialog/EntratiAlchemy/D(?<v>[A-Za-z]+?)\d{4}'; name = 'mode'; what = 'alVoice' }
    # Netracell (ModeState 1 keyglyphs, 2 find the cell, 3 eliminations, 4 drones, 5 vault open, 6 looted)
    # (2026-12-15) One key per script: a shared 'ModeState = ' made every other mode's state line (Convoy's, Survival's
    # bonus objective's) a miss of this rule.
    @{ key = 'EntratiLabAlchemy.lua: ModeState = '; rx = '(?<f>EntratiLabAlchemy)\.lua: ModeState = (?<n>\d+)'; name = 'mode'; what = 'state' }
    @{ key = 'EntratiVoidVaults.lua: ModeState = '; rx = '(?<f>EntratiVoidVaults)\.lua: ModeState = (?<n>\d+)'; name = 'mode'; what = 'state' }
    @{ key = 'MeltdownMode.lua: ModeState = '; rx = '(?<f>MeltdownMode)\.lua: ModeState = (?<n>\d+)'; name = 'mode'; what = 'state' }
    @{ key = 'Power Required is'; rx = 'EntratiVoidVaults\.lua: Power Required is (?<n>\d+)'; name = 'mode'; what = 'ncPowerMax' }
    @{ key = 'Power: '; rx = 'EntratiVoidVaults\.lua: Power: (?<n>\d+) / (?<max>\d+)'; name = 'mode'; what = 'ncPower' }
    @{ key = 'Activating key'; rx = 'EntratiBurdenAuras\.lua: Activating key'; name = 'mode'; what = 'ncKey' }
    @{ key = 'EntratiBurdenAuras.lua: Setting up '; rx = 'EntratiBurdenAuras\.lua: Setting up (?<k>[A-Za-z ]+?)\s*$'; name = 'mode'; what = 'ncBurden' }
    @{ key = 'Adding Challenge to player'; rx = 'EntratiBurdenAuras\.lua: Adding Challenge to player'; name = 'mode'; what = 'ncChallenge' }
    @{ key = 'BLEEEEEDING ACTIVATED'; rx = 'EntratiBurdenAuras\.lua: =+ BLE+DING ACTIVATED'; name = 'mode'; what = 'ncBleed' }
    @{ key = 'SEARCHING TERMINAL ACTIVATED'; rx = 'EntratiVoidVaults\.lua: SEARCHING TERMINAL ACTIVATED'; name = 'mode'; what = 'ncTerminal' }
    @{ key = 'DCellReached'; rx = 'Received Transmission: \S*EntratiNetracells/DCellReached'; name = 'mode'; what = 'ncFound' }
    # Extras: the Doppelganger (a boss), Gruzzlings, enemy Necramechs, the player's own Necramech, Focus orbs
    @{ key = 'Doppelganger spawned'; rx = 'EntratiDoppelgangerSpawner\.lua: Doppelganger spawned'; name = 'mode'; what = 'dpSpawned' }
    @{ key = 'DGrimDestroyed'; rx = 'Received Transmission: \S*DGrimDestroyed'; name = 'mode'; what = 'dpKilled' }
    @{ key = 'MITWTreasureBoxAgent'; rx = 'OnAgentCreated /Npc/MITWTreasureBoxAgent'; name = 'mode'; what = 'gruzzling' }
    @{ key = 'GruzzlingVocaPickup'; rx = 'Snapping pickup to ground \(GruzzlingVocaPickup\)'; name = 'mode'; what = 'gruzzlingKilled' }
    @{ key = 'OnAgentCreated /Npc/Necramech'; rx = 'OnAgentCreated /Npc/Necramech(?<k>VoidRig|Voidrig|Bonewidow)Agent'; name = 'mode'; what = 'necramech' }
    @{ key = 'summon console cooldown'; rx = 'NecramechSummonConsole\.lua: Starting summon console cooldown: (?<s>\d+) sec'; name = 'mode'; what = 'ownMech' }
    @{ key = 'persistent enemy wins'; rx = 'LotusGameRules\.lua: persistent enemy wins! leaving'; name = 'mode'; what = 'bossLeft' }
    # (2026-12-18, Wave B, a kept log's failed Mobile Defense) The data terminal destroyed: the mission fails (the outcome
    # comes from EndOfMatch two seconds later; this says why).
    @{ key = 'Mobile Defense: Defense avatar health reached 0'; rx = 'Mobile Defense: Defense avatar health reached 0\s*$'; name = 'mode'; what = 'mdTerminalLost' }
    @{ key = 'FocusBoost.lua: Awarding'; rx = 'FocusBoost\.lua: Awarding\s+(?<n>\d+)'; name = 'mode'; what = 'focus' }
    # (2026-12-11, checked by opening every menu in the game) The Esc menu is 'CmdShowPauseMenu'; the controls going back
    # to the player are 'ActivateActionSet: Warframe' (a Portau table and every screen are 'Menu', and a screen loading
    # flickers Menu/Warframe/Menu in one moment, so the last one read counts). The screens where the inventory changes
    # (building, buying, selling, refining relics, ranking up mods) each write 'Created /Lotus/Interface/<file>.swf', read
    # by the 'screen' rule above (one rule per key: the first rule whose key a line has is the only one tried).
    @{ key = 'CmdShowPauseMenu'; rx = 'Commands/CmdShowPauseMenu'; name = 'escMenu' }
    @{ key = 'HudRedux.lua: DBG: HudVis 0'; name = 'hudBack' }
    @{ key = 'ActivateActionSet: '; rx = 'ActivateActionSet: (?<set>\w+)'; name = 'inputSet' }
)

# (s59) The names the screen gives Void Flood's conditions, where the log's own name differs (owner's gauntlet).
# The rules' keys as plain strings, in the rules' order: looking them up in each rule's hashtable for every line was
# most of the time a long log took to read (s59).
# (2026-12-11) The screens where the inventory changes, by the file the log names, and what the game calls them.
$script:LiveInventoryScreens = @{ DiegeticFoundry = 'Foundry'; StoreRedux = 'Market'; InventoryTest = 'Inventory'; ThemedProjectionManager = 'Void Relics'; DiegeticArtifactCards = 'Mods' }
$script:LiveKeys = [string[]]@($script:LiveRules | ForEach-Object { $_.key })
# (2026-12-19) Which rule's key a line holds first: the loop below in C#, the same steps (String.Contains, the first in
# the list): tried in PowerShell for each of the 257 keys, on the many lines that hold none, it was most of the live
# reader's time (about 0.1 ms a line). (2026-12-26: in one pass, see Finder.) $script:LiveKeysInPs (the suite's) takes the loop as it was.
$script:LiveKeysInPs = $false
$script:LiveKeyFinder = $null
try {
    if (-not ('Pantheon.LiveKeys' -as [type])) {
        Add-Type -TypeDefinition @'
namespace Pantheon {
    public static class LiveKeys {
        public static int First(string line, string[] keys) {
            if (line == null) return -1;
            Finder f = Of(keys);
            if (f != null && f.next != null) return f.Look(line);
            return Each(line, keys);
        }
        public static int Each(string line, string[] keys) {
            for (int k = 0; k < keys.Length; k++) if (line.Contains(keys[k])) return k;
            return -1;
        }
        // (2026-12-26) All keys looked for in one pass over the line (Aho and Corasick's automaton), not one after the
        // other: a tenth of the time, and it was about a quarter of the live reader's. Made at a list's second use, so a list
        // made anew for each call costs nothing; the last few lists are remembered by the array itself.
        static Finder[] kept = new Finder[0];
        static Finder Of(string[] keys) {
            Finder[] all = kept;
            for (int i = 0; i < all.Length; i++) if (object.ReferenceEquals(all[i].keys, keys)) { if (!all[i].made) all[i].Make(); return all[i]; }
            var n = new Finder[System.Math.Min(4, all.Length + 1)];
            n[0] = new Finder(keys);
            for (int i = 1; i < n.Length; i++) n[i] = all[i - 1];
            kept = n;
            return null;
        }
        sealed class Finder {
            public readonly string[] keys; public volatile bool made; public volatile int[] next;   // next[state * width + sign]
            int[] best; byte[] sign; int width;
            public Finder(string[] k) { keys = k; }
            // Not made for a key that is empty or holds a character past 127: such a list is looked through as before.
            public void Make() {
                lock (this) {
                    if (made) return;
                    var sg = new byte[128]; int w = 1, most = 1;
                    foreach (string k in keys) {
                        if (string.IsNullOrEmpty(k)) { made = true; return; }
                        most += k.Length;
                        foreach (char c in k) { if (c > 127) { made = true; return; } if (sg[c] == 0) sg[c] = (byte)w++; }
                    }
                    var to = new int[most * w]; var bs = new int[most]; int states = 1;
                    for (int i = 0; i < most; i++) bs[i] = int.MaxValue;
                    for (int k = 0; k < keys.Length; k++) {
                        int s = 0;
                        foreach (char c in keys[k]) { int at = s * w + sg[c]; if (to[at] == 0) to[at] = states++; s = to[at]; }
                        if (k < bs[s]) bs[s] = k;
                    }
                    var fail = new int[states]; var queue = new System.Collections.Generic.Queue<int>();
                    for (int c = 0; c < w; c++) if (to[c] != 0) queue.Enqueue(to[c]);
                    while (queue.Count > 0) {
                        int s = queue.Dequeue(); if (bs[fail[s]] < bs[s]) bs[s] = bs[fail[s]];
                        for (int c = 0; c < w; c++) {
                            int t = to[s * w + c], f = to[fail[s] * w + c];
                            if (t == 0) to[s * w + c] = f; else { fail[t] = f; queue.Enqueue(t); }
                        }
                    }
                    var cut = new int[states * w]; System.Array.Copy(to, cut, cut.Length);
                    best = bs; sign = sg; width = w; next = cut; made = true;
                }
            }
            public int Look(string line) {
                int[] n = next; int s = 0, found = int.MaxValue, w = width;
                for (int i = 0; i < line.Length; i++) {
                    char c = line[i]; s = c > 127 ? 0 : n[s * w + sign[c]];
                    if (best[s] < found) { found = best[s]; if (found == 0) break; }
                }
                return found == int.MaxValue ? -1 : found;
            }
        }
    }
}
'@
    }
    $script:LiveKeyFinder = [Pantheon.LiveKeys]
} catch { $script:LiveKeyFinder = $null }
# What takes a line beside the rules (Get-PantheonLiveLineRule): the words looked for, in order, and the name of what takes it.
# (2026-12-27: each word stands with its name; as two lists, words added to one alone gave every later line a wrong name.)
$script:LiveLineOtherRows = @(@(' trade', 'trade'), @('Purchase', 'trade'), @('want to give', 'trade'), @('GiftSuccess', 'trade'), @('Conversation option', 'trade'), @('Vendor.swf', 'trade'),
    @('GenericVendor.lua: DBG', 'trade'), @('ItemBrowsing.lua: DBG', 'trade'), @('DialogWithCards', 'trade'), @('TreasureBoxReveal', 'trade'), @('Manifest) starting', 'trade'),
    @('OnAgentCreated /Npc/', 'agent'), @('Queueing enemy resource load for: /Lotus/Types/Enemies/', 'simEnemy'), @(' has new player: ', 'newPlayer'),
    @(' - changing anim controller to ', 'frameKind'), @(' from a level ', 'acolyteLevel'), @('WaveDefend.lua: Next spawn', 'nextSpawn'))
$script:LiveLineOther = [string[]]@(foreach ($r in $script:LiveLineOtherRows) { $r[0] })
$script:LiveLineOtherIs = [string[]]@(foreach ($r in $script:LiveLineOtherRows) { $r[1] })
# (2026-12-13) Each Acolyte by its body's type.
# (2026-12-13, the owner's ask: "each acolyte/hokra should have a warning") What to watch for, told when one spawns and
# shown on the ring while it is up. The Acolytes from the wiki's pages (2026-12-13); the Hokra brothers have no wiki page
# yet, so only what the log has shown (Zef hit 8 times with EsoptrolystDashTrigger); the others get theirs when seen.
# Any boss: if it downs you it escapes, and its Steel Essence goes with it.
$script:LiveBossWarnings = @{
    'Angst'      = 'her scream drains everyone''s health, map-wide: kill her fast'
    'Malice'     = 'his Magnetize bubble turns your own damage back on you: stop shooting, roll out'
    'Mania'      = 'hooks you from range; his shield stops bullets: melee or blast him'
    'Misery'     = 'knocks you down from range; less damage the harder you hit'
    'Torment'    = 'her barrage stacks Corrosive and staggers: get out of its line'
    'Violence'   = 'Silence within 10 m for 10 s: keep away, or Silence him first'
    'Hokra Zef'  = 'he dashes into you: keep moving sideways'
    'Hokra Skoth' = 'he dashes into you; in his sword spin, shoot the blue core on his back to break it'
    # (2026-12-14, the owner, who fought him) Sten's body is the Esoptrolyst's (TscEsoptrolystSuitB), fire damage.
    'Hokra Sten' = 'a heavy rapid-fire artillery barrage from the big ring on his head: get behind cover'
    # (2026-12-18, the play watch: Vekk was told with no warning; wiki.warframe.com Hokra-Vekk) A back-line fighter.
    'Hokra Vekk' = 'he hangs back behind the fight and fires slow-charging Sentient volleys: look for him at the back'
}
# (2026-12-13) A brother whose bark names him otherwise than his body does ("BbSpawnHokraSkrot", "Hokra-Skoth").
# (2026-12-14, the owner's Survival) "BbSpawnHokraGef": the game's bar and his portrait (HokraZefPortrait) say ZEF.
# (2026-12-14, the owner's ask; wiki.warframe.com Void Fissure and Affinity Booster) The Endless Fissure Bonus: each relic
# round of an endless fissure raises one of four boosters for the rest of the mission, in groups of five rounds: the first
# four raise Affinity, Credit, Resource and Resource Drop Chance in turn (1.25x in the first group, 1.5x, 1.75x, then 2x, the
# cap: Affinity at rounds 1, 6, 11, 16), the fifth gives a random relic (Exceptional, Flawless, then Radiant). Nothing in the
# log says so: told from the round count, in endless mission types only.
$script:LiveFissureBonusOrder = @('Affinity', 'Credit', 'Resource', 'Resource Drop Chance')
# (2026-12-15) Interception's code is MT_TERRITORY (Pantheon's own table, from DE's data; MT_INTERCEPTION was a guess and
# is kept only in case). Convoy (MT_CONVOY_DEFENSE, Tau) goes on after each delivery with a relic round: seen 12-15.
# (normalise, 2026-12-19) The endless types are marked in the shared vocabulary (missionType, endless: true).
$script:LiveEndlessTypes = @(Get-PantheonVocabCodes -Kind 'missionType' -Where { $_.PSObject.Properties['endless'] -and $_.endless })
# (2026-12-15, asked: "the active boosters (mod, resource, resource drop chance, affinity, etc) displayed on the
# right side of the screen's overlay in a vertical orientation, each in their own circles with their timers under them.
# This is for when I'm in a mission. This should include the relic boosters when doing an endless fissure mission")
# What the column shows: the booster log's spans running now (Pantheon.Account.psm1: the account's boosters and
# blessings, the world's event boosters, those entered by hand), one per source and type (the one that ends last), and
# an endless fissure's relic boosters for the rest of the mission. Each: @{ kind; icon (a picture of app/img/core);
# short; mult (its words: "2x", "+25%"); to (unix ms; 0: the rest of the mission); ring ('booster', 'blessing',
# 'event', 'relic') }, in the order of the kinds.
$script:LiveBoostKinds = @(
    @{ id = 'affinity'; short = 'Af'; account = 'AffinityBooster'; blessing = 'AffinityBlessing'; codes = @('GAMEPLAY_KILL_XP_AMOUNT'); relic = 'Affinity' }
    @{ id = 'credit'; short = 'Cr'; account = 'CreditBooster'; blessing = 'CreditBlessing'; codes = @('GAMEPLAY_MONEY_REWARD_AMOUNT', 'GAMEPLAY_MONEY_PICKUP_AMOUNT'); relic = 'Credit' }
    @{ id = 'resource'; short = 'Re'; account = 'ResourceAmountBooster'; blessing = $null; codes = @('GAMEPLAY_PICKUP_AMOUNT'); relic = 'Resource' }
    @{ id = 'resourcechance'; short = 'Rd'; account = 'ResourceDropChanceBooster'; blessing = 'ResourceDropChanceBlessing'; codes = @('GAMEPLAY_PICKUP_RATE'); relic = 'Resource Drop Chance' }
    @{ id = 'modchance'; short = 'Md'; account = 'ModDropChanceBooster'; blessing = $null; codes = @(); relic = $null }
    @{ id = 'damage'; short = 'Dm'; account = $null; blessing = 'DamageBlessing'; codes = @(); relic = $null }
    @{ id = 'health'; short = 'He'; account = $null; blessing = 'HealthBlessing'; codes = @(); relic = $null }
    @{ id = 'shield'; short = 'Sh'; account = $null; blessing = 'ShieldBlessing'; codes = @(); relic = $null }
    @{ id = 'narin'; short = 'Nr'; account = $null; blessing = 'NarinBlessing'; codes = @(); relic = $null }
)
# The words a hand-entered booster's kind has in the settings (app/js/engine/boosters.js) to the kinds here.
$script:LiveBoostOwnKinds = @{ affinity = 'affinity'; credit = 'credit'; resource = 'resource'; resourceChance = 'resourcechance'; modChance = 'modchance' }
# (2026-12-16) The blessings the log has seen given or received, as the booster log's spans: a relay blessing lasts
# 3 hours (the True Master's Font; Yuvan Peak's Narin taken as the same).
function Get-PantheonLiveBlessingSpans {
    param($Live)
    $out = @()
    if (-not $Live -or -not $Live.Contains('blessings') -or -not $Live.blessings) { return ,$out }
    foreach ($t in @($Live.blessings.Keys)) {
        $since = [long]$Live.blessings[$t]
        $out += [pscustomobject]@{ source = 'account'; type = "/Lotus/Types/Boosters/$t"; value = 0; since = $since; to = $since + 10800000 }
    }
    return $out
}
function Get-PantheonLiveBoosterColumn {
    param($Spans, [long]$NowMs, $Activity)
    $best = @{}
    foreach ($s in @($Spans | Where-Object { $_ })) {
        $since = [long]$s.since; $to = [long]$s.to
        if ($since -gt $NowMs -or $to -le $NowMs) { continue }
        $k = [string]$s.source + '|' + [string]$s.type
        if (-not $best.ContainsKey($k) -or $to -gt [long]$best[$k].to) { $best[$k] = $s }
    }
    $items = New-Object System.Collections.ArrayList
    $accountKinds = @{}
    foreach ($kd in $script:LiveBoostKinds) {
        foreach ($s in @($best.Values)) {
            $src = [string]$s.source; $type = [string]$s.type; $leaf = ($type -split '/')[-1]
            if ($src -eq 'account' -and $kd.account -and $leaf -eq $kd.account) {
                [void]$items.Add(@{ kind = $kd.id; icon = "booster-$($kd.id).png"; short = $kd.short; mult = '2x'; to = [long]$s.to; ring = 'booster'; order = 0 })
                if (-not $accountKinds.ContainsKey($kd.id) -or [long]$s.to -gt $accountKinds[$kd.id]) { $accountKinds[$kd.id] = [long]$s.to }
            }
        }
    }
    foreach ($kd in $script:LiveBoostKinds) {
        foreach ($s in @($best.Values)) {
            $src = [string]$s.source; $type = [string]$s.type
            # (normalise A, 2026-12-19) As PantheonBoosters.active: one entered by hand is left out only when the account
            # shows that kind running as long or longer (it covers a booster started since AlecaFrame last read the account).
            # The column has one booster circle a kind: one that outlasts the account's gives that circle its later end.
            if ($src -eq 'own' -and $script:LiveBoostOwnKinds[$type] -eq $kd.id -and -not ($accountKinds.ContainsKey($kd.id) -and $accountKinds[$kd.id] -ge [long]$s.to)) {
                $was = @($items | Where-Object { $_.ring -eq 'booster' -and $_.kind -eq $kd.id })
                if ($was.Count) { foreach ($w in $was) { $w.to = [long]$s.to }; $accountKinds[$kd.id] = [long]$s.to; continue }
                [void]$items.Add(@{ kind = $kd.id; icon = "booster-$($kd.id).png"; short = $kd.short; mult = '2x'; to = [long]$s.to; ring = 'booster'; order = 0 })
            }
        }
    }
    foreach ($kd in $script:LiveBoostKinds) {
        foreach ($s in @($best.Values)) {
            $src = [string]$s.source; $leaf = ([string]$s.type -split '/')[-1]
            if ($src -eq 'account' -and $kd.blessing -and $leaf -eq $kd.blessing) {
                [void]$items.Add(@{ kind = $kd.id; icon = "blessing-$($kd.id).png"; short = $kd.short; mult = $(if ($kd.id -eq 'narin') { 'cold' } else { '+25%' }); to = [long]$s.to; ring = 'blessing'; order = 1 })
            }
        }
    }
    foreach ($kd in $script:LiveBoostKinds) {
        foreach ($s in @($best.Values)) {
            if ([string]$s.source -ne 'event' -or [string]$s.type -notin $kd.codes) { continue }
            $v = $(if ($s.PSObject.Properties['value']) { [double]$s.value } elseif ($s -is [System.Collections.IDictionary] -and $s.Contains('value')) { [double]$s['value'] } else { 0 })
            $m = $(if ($v -gt 1 -and $v -le 10) { ('{0:0.##}x' -f $v) } elseif ($v -gt 10) { ('+{0:0}%' -f $v) } else { 'event' })
            [void]$items.Add(@{ kind = $kd.id; icon = "booster-$($kd.id).png"; short = $kd.short; mult = $m; to = [long]$s.to; ring = 'event'; order = 2 })
        }
    }
    $a = $Activity
    if ($a -and $a.kind -eq 'mission' -and [int]$a.relicRounds -gt 0 -and [string]$a.missionType -in $script:LiveEndlessTypes) {
        $fb = Get-PantheonLiveFissureBonus -Rounds ([int]$a.relicRounds)
        foreach ($kd in $script:LiveBoostKinds) {
            if (-not $kd.relic -or [double]$fb.boosters[$kd.relic] -le 1) { continue }
            [void]$items.Add(@{ kind = $kd.id; icon = "booster-$($kd.id).png"; short = $kd.short; mult = ('{0:0.##}x' -f [double]$fb.boosters[$kd.relic]); to = [long]0; ring = 'relic'; order = 3 })
        }
    }
    # (2026-12-16, asked: "the blessings to be in their own column directly to the left of the boosters, with matching
    # blessings parallel to the corresponding booster") Each circle's place: a row per kind (Affinity, Credit, ...: the
    # kinds' order), a column per ring, right to left: boosters, blessings, event boosters, relic boosters (only those
    # there are). So a kind's booster, blessing, event and relic boost sit side by side, and a fissure's relic boosters add
    # no rows (eleven rows made every circle too small). A blessing with no other circle of its kind (Damage, Narin) takes
    # a row below the rest. One circle a cell: an event's second code of a kind (credits picked up and from missions) is
    # left out.
    $cols = @(@('booster', 'blessing', 'event', 'relic') | Where-Object { $r = $_; @($items | Where-Object { $_.ring -eq $r }).Count })
    $rowOf = @{}; $row = 0
    foreach ($kd in $script:LiveBoostKinds) { if (@($items | Where-Object { $_.kind -eq $kd.id -and $_.ring -ne 'blessing' }).Count) { $rowOf[$kd.id] = $row; $row++ } }
    foreach ($kd in $script:LiveBoostKinds) { if (-not $rowOf.ContainsKey($kd.id) -and @($items | Where-Object { $_.kind -eq $kd.id }).Count) { $rowOf[$kd.id] = $row; $row++ } }
    $taken = @{}; $out = New-Object System.Collections.ArrayList
    foreach ($it in $items) {
        $it.row = $rowOf[$it.kind]; $it.col = [Array]::IndexOf($cols, $it.ring)
        $cell = "$($it.row),$($it.col)"
        if ($taken.ContainsKey($cell)) { continue }
        $taken[$cell] = $true; [void]$out.Add($it)
    }
    return $out.ToArray()
}

function Get-PantheonLiveBoosterColumnKept {
    # (2026-12-25, memory) The column's circles for the loop, which asks twice a second: worked out again only when a booster
    # or blessing starts or ends, the booster log was read again (-Log, State.BoostLog: @{ at; spans }, where the answer is
    # kept), a blessing or a relic round came, or the mission type changed. Each working out makes about a megabyte of garbage.
    param($Log, $Live, [long]$NowMs, $Activity)
    $blessings = $(if ($Live -and $Live.Contains('blessings') -and $Live.blessings) { @(foreach ($t in $Live.blessings.Keys) { "$t=$($Live.blessings[$t])" }) -join ',' } else { '' })
    $key = "$blessings|$($Activity.kind)|$($Activity.relicRounds)|$($Activity.missionType)"
    $kept = $Log['kept']
    if ($kept -and $kept.key -ceq $key -and $NowMs -ge $kept.from -and $NowMs -lt $kept.until) { return $kept.items }
    $spans = @(@($Log.spans) + @(Get-PantheonLiveBlessingSpans -Live $Live) | Where-Object { $_ })
    $until = [long]::MaxValue
    foreach ($s in $spans) { foreach ($t in [long]$s.since, [long]$s.to) { if ($t -gt $NowMs -and $t -lt $until) { $until = $t } } }
    $items = @(Get-PantheonLiveBoosterColumn -Spans $spans -NowMs $NowMs -Activity $Activity)
    $Log['kept'] = @{ key = $key; from = $NowMs; until = $until; items = $items }
    return $items
}

# (2026-12-25, asked: "next to the in mission like resource buffs or boosters that you have active, I want it to show the
# active hex overrides and other buffs when you're doing missions in 1999 missions") The Hex Overrides work in
# Hollvania missions only, from the day they are taken to the end of the calendar year, and one taken twice stacks
# (wiki.warframe.com/w/1999_Calendar, read 2026-12-25).
function Test-PantheonLive1999Mission {
    # Whether the activity is a Hollvania mission: by a level it loaded, or by its node's name (not every mission type's
    # level folder has been seen). VaniaTailorShop is no mission's: the game loads it beside hubs and unrelated missions.
    param($Activity)
    $a = $Activity
    if (-not $a -or [string]$a['kind'] -ne 'mission') { return $false }
    $lv = @($(if ($a.Contains('levels')) { $a['levels'] }) | Where-Object { $_ })
    if (@($lv | Where-Object { [string]$_.path -match '^/Lotus/Levels/Proc/Vania/(?!VaniaTailorShop)' }).Count) { return $true }
    return ([string]$a['name'] -match 'H.{1,2}llvania')
}
function Get-PantheonLiveHexOverrides {
    # What the list says: $null outside a 1999 mission, else @{ rows = @(@{ name; member; kind; count }); note }.
    # Taken: Get-PantheonCalendarTaken's answer; Calendar: the world view's calendar. The rows are shown only when the
    # account's calendar year is the running one. When that can't be told the note says so and there are no rows: an old
    # year's overrides are never shown as active. Boosts (always on) come before factors (they need a trigger).
    param($Activity, $Taken, $Calendar, [long]$NowMs)
    if (-not (Test-PantheonLive1999Mission -Activity $Activity)) { return $null }
    $unknown = @{ rows = @(); note = 'Hex Overrides: not known yet' }
    if (-not $Taken -or -not $Calendar -or [int]$Calendar.year -le 0 -or [int]$Taken.year -ne [int]$Calendar.year) { return $unknown }
    # A kept world state whose season is over: the year goes on, except after its last season.
    if ([long]$Calendar.to -le $NowMs -and [string]$Calendar.season -in @('CST_FALL', 'CST_AUTUMN')) { return $unknown }
    [void](Get-PantheonLiveCalendarChallenge -Key 'x')   # reads the shipped table once
    $by = [ordered]@{}
    foreach ($u in @($Taken.upgrades)) {
        $code = ([string]$u -split '/')[-1]; if (-not $code) { continue }
        $k = $code.ToLowerInvariant()
        if ($by.Contains($k)) { $by[$k].count++; continue }
        $n = $(if ($script:LiveHexNames.ContainsKey($k)) { $script:LiveHexNames[$k] } else { @{ name = (ConvertTo-PantheonLiveWords -Code $code); member = ''; kind = 'boost' } })
        $by[$k] = @{ name = $n.name; member = $n.member; kind = $(if ($n.kind -eq 'factor') { 'factor' } else { 'boost' }); count = 1 }
    }
    $rows = @(@($by.Values | Where-Object { $_.kind -eq 'boost' }) + @($by.Values | Where-Object { $_.kind -eq 'factor' }))
    # The account copy lags the game: an override taken since is not in it, so an old copy says how old it is.
    $note = $(if (-not $rows.Count) { 'No Hex Overrides taken' } else { '' })
    $hours = [int][math]::Floor(($NowMs - [long]$Taken.at) / 3600000.0)
    if ($hours -ge 24) { $note = ($note + ' (as of ' + [int][math]::Floor($hours / 24) + 'd ago)').Trim() }
    elseif ($hours -ge 2) { $note = ($note + " (as of $($hours)h ago)").Trim() }
    return @{ rows = $rows; note = $note }
}

function Get-PantheonLiveFissureBonus {
    # The bonus after Rounds relic rounds: each booster's multiplier (1 when not raised yet), and what the last round gave.
    param([int]$Rounds)
    $b = [ordered]@{}; foreach ($c in $script:LiveFissureBonusOrder) { $b[$c] = 1.0 }
    $last = ''
    for ($r = 1; $r -le $Rounds; $r++) {
        $grp = [math]::Floor(($r - 1) / 5); $pos = ($r - 1) % 5
        if ($pos -lt 4) {
            $c = $script:LiveFissureBonusOrder[$pos]; $x = [math]::Min(2.0, 1.25 + 0.25 * $grp)
            $last = $(if ($x -gt $b[$c]) { "$c Booster $($x)x" } else { '' }); $b[$c] = $x
        } else { $last = 'a random ' + @('Exceptional', 'Flawless', 'Radiant')[[math]::Min(2, $grp)] + ' relic' }
    }
    return [ordered]@{ boosters = $b; last = $last }
}
$script:LiveHokraBarkNames = @{ Skrot = 'Skoth'; Gef = 'Zef' }
# (2026-12-18, the play watch) An Assassination's boss by the word its intro's file uses ("BossIntro/GolemStageOneIntro01").
$script:LiveAssassinIntroNames = @{ Golem = 'Lephantis'; Hyena = 'The Hyena Pack' }
$script:LiveAcolyteNames = @{ Striker = 'Angst'; Heavy = 'Malice'; Rogue = 'Mania'; AreaCaster = 'Misery'; Control = 'Torment'; Duellist = 'Violence' }
# (2026-12-13) Names of resources a Defense wave hands out, by the last part of their path (ExportResources.json).
$script:LiveWaveGiveNames = @{ '1999ResourceDefense' = 'Beating Heartstrings' }

$script:LiveConditionNames = @{ Chaos = 'Chaotic Vitoplast'; RiotMoas = 'Riot Moas'; Damaging = 'Hazardous Vitoplast' }
$script:LiveElements = @((Get-PantheonDamageTypes).elemental) + @('Void')   # (normalise, 2026-12-19) the shared damage list

function Get-PantheonLiveDuviriEncounterName {
    # (2026-12-16) A Duviri story encounter's name as the game shows it, from its type.
    param([string]$Type)
    $known = @{ DuviriHiddenChestEncounterStory = 'Hidden chest'; ShrineAssembleEncounterStory = 'Shrine'; DynamicPortalEncounterAlchemy = 'Alchemy portal'
        DuviriHorseTimeTrialEncounterStory = 'Kaithe race'; DuviriTrappedChestEncounterStory = 'Trapped chest'; DynamicPortalEncounterVoidFlood = 'Void flood portal'
        DuviriPowerGridEncounterStory = 'Power grid'; DynamicPortalEncounterExcavation = 'Excavation portal'; CombatPatrolChestEncounterStory = 'Patrol chest'
        DuviriDefendPrisonerCPEncounterStory = 'Defend the prisoner'; MazePowerLockPuzzleEncounterStory = 'Power lock maze'; DuviriPortalEncounterStory = 'Mirror portal'
        DynamicPortalEncounterAssassinationJackal = 'Jackal portal'; DuviriDragonSummonEncounterStory = 'Summon the Orowyrm'; DuviriKullervoBossEncounterStory = 'Kullervo' }
    if ($known.ContainsKey($Type)) { return $known[$Type] }
    $t = $Type -replace '^Duviri', '' -replace 'EncounterStory$', '' -replace 'Encounter$', '' -replace '^DynamicPortalEncounter', 'Portal: '
    return (($t -creplace '([a-z])([A-Z])', '$1 $2') -replace '\s+', ' ').Trim()
}

# (2026-12-25) Pontis Tower's two Railjack missions (rules rjStage, rjCall, rjShip, rjNode, rjLich): whom you help tells which
# one it is. Their stages by the log's letter (neither wrote a D), and what each call or step asks for. A call the table
# does not have changes nothing. "Third" cargo is the last: the game has no call for a second one.
$script:LiveRailStages = @{
    Ash    = [ordered]@{ A = 'The space battle'; B = 'The minelayer'; C = 'The Ice Moon'; E = "Garuda's ship" }
    Garuda = [ordered]@{ A = 'The satellites'; B = 'The cargo'; C = 'The Comet Shredder'; E = "Ash's ship" }
}
$script:LiveRailCalls = @{
    MineObjective = 'Mine the asteroid'; CollectAsteroid = 'Collect what you mined'; DefeatBoarders = 'Defeat the boarders'; DestroyFighters = 'Destroy the fighters and crewships'
    GoToMinelayer = 'Fly to the minelayer'; DestroyMinelayerTurrets = "Destroy the minelayer's turrets"; UseArtillery = 'Use the artillery on the minelayer'
    FindWeapon = 'Find the weapon'; KillEnemies = 'Kill the enemies'; OpenDoor = 'Open the door'; KillBoss = '!Kill the boss'
    KillToOpen = 'Kill enemies to open the way'; GarudaDefeat = '!Garuda is beaten'
    DestroySatellites = 'Destroy the satellites'; IntruderInfested = 'Defeat the infested intruders'; IntruderEliminated = 'Destroy the security nodes'
    TargetCargo = 'Destroy the cargo'; FirstCargoDestroyed = 'First cargo destroyed'; ThirdCargoDestroyed = 'Last cargo destroyed'
    UnvielCometShredder = 'Fly to the Comet Shredder'; BoardCometShredder = 'Board the Comet Shredder'
    Escort = 'Escort on the Comet Shredder'; HackThirty = 'Hack at 30%'; HackSixty = 'Hack at 60%'; HackComplete = 'Hack complete'; GateOpened = 'The gate is open'
    Captain = "!Kill the Comet Shredder's captain"; CaptainEnd = '!The captain is beaten'; GrabLab = 'Grab the lab'; GetToRamsled = 'Get to the ramsled'; LaunchRamsled = 'Launch the ramsled'
    Breached = "Aboard Ash's ship"; DisableLocks = 'Disable the locks'; AshFightStartExchange = '!Fight Ash'; FinaleExchange = '!The last of Ash'; AshDeath = '!Ash is beaten'
}
$script:LiveRailSteps = @{ 'JS2MGarudaShip 1' = 'Find Garuda'; 'JS2MGarudaShip 5' = '!Kill the mini-boss'; 'JS2MGarudaShip 7' = '!Fight Garuda'; 'JS2MGarudaShip 8' = '!Garuda is beaten'; 'JS2MAshShip 4' = 'Fight your way to Ash'; 'JS2MAshShip 6' = '!Fight Ash'; 'JS2MAshShip 11' = '!The last of Ash'; 'JS2MAshShip 15' = '!Ash is beaten' }

# The kinds of a bounty's stage in the open worlds, by the name of its encounter; another kind is its code in words.
$script:LiveOpenStageNames = @{
    Exterminate = 'kill the enemies'; Assassinate = 'kill the target'; Hijack = 'hijack a drone'; DroneDefense = 'defend the drone'; ResourceTheft = 'steal the data'; Defend = 'free the camp'
    Capture = 'capture the target'; Rescue = 'rescue the hostage'; Sabotage = 'sabotage'; HiddenResourceCaches = 'find the hidden caches'; HiddenResourceCachesCave = 'find the hidden caches in a cave'
}
function Get-PantheonLiveOpenStageName {
    param([string]$Leaf)
    $k = $Leaf -creplace '^(?:Narmer)?Dynamic', ''
    if ($script:LiveOpenStageNames.ContainsKey($k)) { return $script:LiveOpenStageNames[$k] }
    return (ConvertTo-PantheonLiveWords -Code $k).ToLowerInvariant()
}
function Add-PantheonLiveOpenJobPlan {
    # A bounty's stages in order, for the line that starts it. Not one of the rules: a line has one rule, and "Client loaded {...}", which
    # carries the stages too, gives a client the bounty's enemy levels and the Profit-Taker ('clientJob').
    param($Live, [string]$Line)
    # (Written again during a stay, it still holds the first bounty's stages, not those of one taken since.)
    if ($Live.activity -and $Live.activity.Contains('openJob')) { return }
    $m = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(?<t>\d+\.\d+)\s.*"jobStages":\[(?<j>[^\]]*)\]'); if (-not $m.Success) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($m.Groups['t'].Value, [Globalization.CultureInfo]::InvariantCulture))
    $Live['openJobPlan'] = @{ at = $at; kinds = @([regex]::Matches($m.Groups['j'].Value, '(?<w>\w+)"') | ForEach-Object { $_.Groups['w'].Value }) }
}
function Add-PantheonLiveOpenJobLine {
    # (2026-12-28) One line of a bounty in the open worlds: activity.openJob = @{ name; at; doneAt; planned (kinds, in order, when
    # the log gave them); stages = @{ kind; name; at; beganAt; doneAt; failed; bonus; pos } }. The Profit-Taker's heists
    # have events of their own: their stages are left alone. No number of stages is told where the log gave none.
    param($Live, $Rule, $M, [long]$At)
    $w = $M.Groups['w'].Value
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission') { return }
    if ($Rule.what -eq 'start') {
        $name = (Format-PantheonLiveTitle -Text "Bounty started: $w") -replace '^Bounty started: ', ''
        $name = [regex]::Replace($name, '(?<= )(?:The|Of|And|In|On|For|To|From|A)(?= )', { param($x) $x.Value.ToLowerInvariant() })
        $plan = $Live['openJobPlan']; $Live['openJobPlan'] = $null
        $a['openJob'] = @{ name = $name; at = $At; doneAt = [long]0; planned = @(if ($plan -and $At - [long]$plan.at -le 300000) { $plan.kinds }); stages = (New-Object System.Collections.ArrayList) }
        Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Bounty started: $name"
        return
    }
    $job = $a['openJob']
    if (-not $job -or $job.doneAt) { return }
    $n = $job.stages.Count; $st = $(if ($n) { $job.stages[$n - 1] } else { $null }); $open = $st -and -not $st.doneAt
    switch ($Rule.what) {
        'done' { $job.doneAt = $At; Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Bounty complete: $($job.name)" -Notify }
        'stage' {
            if ($M.Value -match '/Heists/') { return }
            $of = $(if ($job.planned.Count -gt $n) { " of $($job.planned.Count)" } else { '' })
            $st = @{ kind = $w; name = (Get-PantheonLiveOpenStageName -Leaf $w); at = $At; beganAt = [long]0; doneAt = [long]0; failed = $false; bonus = $null; pos = $null }
            [void]$job.stages.Add($st)
            Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Stage $($n + 1)${of}: $($st.name)"
        }
        'begin' {
            # Animals, reinforcements and the like begin at such places too: only the stage's own encounter counts.
            if (-not $open -or $st.beganAt -or $st.kind -cne $w) { return }
            $pos = @($M.Groups['p'].Value -split ',' | Select-Object -First 3 | ForEach-Object { [math]::Round([double]::Parse($_.Trim(), [Globalization.CultureInfo]::InvariantCulture), 2) })
            $st.beganAt = $At; $st.pos = $pos
            Add-PantheonLiveMapEvent -Live $Live -At $At -Kind 'wave' -Text "Stage $n begins: $($st.name)" -Pos $pos
        }
        'end' {
            if (-not $open) { return }
            $st.doneAt = $At; $st.failed = $w -eq 'FAILED'
            if ($st.failed) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Stage $n failed: $($st.name)" -Notify } else { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Stage $n done: $($st.name)" }
            if ($st.pos) { Set-PantheonLiveMapField -Live $Live -At $At -Starts "Stage $n " -Fields @{ pos = $st.pos } }
        }
        'bonus' {
            if (-not $st -or $open -or $null -ne $st.bonus) { return }
            $st.bonus = $w -eq 'true'
            if (-not $st.bonus -and -not $st.failed) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'challenge' -Text "No bonus for stage $n" }
        }
        'step' { if ($open) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text $Rule.say } }
        'cache' { if ($open -and [int]$w -gt 0) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text "Hidden cache opened ($w)" } }
    }
}

function Add-PantheonLiveModeLine {
    # (s59, plan 46 section 8) One line of a mode's progress: updates objective.detail (plain values) and the timeline.
    param($Live, $A, $M, [string]$What, [long]$At)
    $o = $A.objective; $d = $o.detail
    $ev = { param([string]$Kind, [string]$Text, [switch]$Notify) if ($Notify) { Add-PantheonLiveEvent -Live $Live -At $At -Kind $Kind -Text $Text -Notify } else { Add-PantheonLiveEvent -Live $Live -At $At -Kind $Kind -Text $Text } }
    $n = $(if ($M.Groups['n'].Success) { [int]$M.Groups['n'].Value } else { 0 })
    $set = { param([string]$Mode) $o.mode = $Mode }
    # (the thing's own place, when its line came first)
    $placed = { param([string]$Starts, [string]$Key) if ($A.Contains($Key) -and [math]::Abs($At - [long]$A[$Key].at) -le 5000) { Set-PantheonLiveMapField -Live $Live -At $At -Starts $Starts -Fields @{ pos = $A[$Key].pos } } }
    # A dig begun or paid out: the numbers read before it are the last excavator's. (The line comes late: newer ones stay.)
    $exClear = { if ($o.panel) { foreach ($k in @($o.panel.Keys)) { if ($k -like 'excavator*' -and [long]$o.panel[$k].at -le $At) { foreach ($h in 'panel', 'panelSeen', 'panelAlerted') { $o[$h].Remove($k) } } } } }
    switch ($What) {
        'none' { }
        # --- (2026-12-25) The Kuva Wytch and Scoria's Angel: their stages and steps, each told once
        { $_ -in 'rjStage', 'rjCall', 'rjShip', 'rjNode', 'rjLich' } {
            $step = {
                # A step ("!" in front: a boss's), once: the characters repeat their calls.
                param([string]$Text)
                $boss = $Text.StartsWith('!'); $Text = $Text.TrimStart('!')
                if (-not $Text -or $d.rjTold[$Text]) { return }
                $d.rjTold[$Text] = $At; $d.rjStep = $Text; $d.rjStepAt = $At
                & $ev $(if ($boss) { 'boss' } else { 'objective' }) $Text
                # (2026-12-25, the owner: "Those are assassination missions with a boss fight at the end, and I do want the
                # boss fights health to be tracked") The last fight has an Assassination's ring, its bar read off the screen.
                if ($Text -match '^Fight (Ash|Garuda)$') {
                    $A['assassinBoss'] = @{ name = $Matches[1]; at = $At; plates = 0 }
                    [void]$A.bosses.Add(@{ name = $Matches[1]; level = $null; spawnedAt = $At; killedAt = [long]0 })
                } elseif ($Text -eq 'The last of Ash' -and $A.Contains('assassinBoss')) {
                    # A new body comes in for his last stage: its bar is read anew, as a second phase's.
                    $A['assassinBoss']['phases'] = 2; $A['assassinBoss']['stage'] = 2; $A['assassinBoss']['phase'] = 'its last stage'
                } elseif ($Text -match '^(Ash|Garuda) is beaten$') {
                    if ($A.Contains('assassinBoss')) { $A['assassinBoss']['done'] = $true }
                    foreach ($b in $A.bosses) { if ($b.name -eq $Matches[1] -and -not $b.killedAt) { $b.killedAt = $At } }
                }
            }
            if ($What -eq 'rjStage') {
                $who = $M.Groups['w'].Value; $p = $M.Groups['p'].Value; $names = $script:LiveRailStages[$who]
                if (-not $names.Contains($p)) { return }
                & $set 'railjob'
                if (-not $d.rjTold) { $d.rjTold = @{} }
                if (-not $d.rjStages) { $d.rjWith = $who; $d.rjStages = @($names.Keys | ForEach-Object { @{ key = $_; name = $names[$_]; at = $null; doneAt = $null; pos = $null } }) }
                $i = [Array]::IndexOf(@($d.rjStages | ForEach-Object { $_.key }), $p); $stage = $d.rjStages[$i]
                if ($M.Groups['go'].Success) {
                    $pos = @($M.Groups['x'].Value -split ',' | Select-Object -First 3 | ForEach-Object { $v = 0.0; if ([double]::TryParse($_.Trim(), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { [math]::Round($v, 2) } })
                    if ($pos.Count -eq 3) { $stage.pos = $pos }
                }
                elseif ($n -eq 2 -and -not $stage.at) {
                    # Under way: the stages before it are done (each closes with a number of its own).
                    for ($j = 0; $j -lt $i; $j++) { if ($d.rjStages[$j].at -and -not $d.rjStages[$j].doneAt) { $d.rjStages[$j].doneAt = $At } }
                    $stage.at = $At; $d.rjStep = $null; $d.rjStepAt = $null
                    $text = 'Stage {0} of {1}: {2}' -f ($i + 1), $d.rjStages.Count, $stage.name
                    if ($stage.pos) { Add-PantheonLiveMapEvent -Live $Live -At $At -Kind 'wave' -Text $text -Pos $stage.pos }   # (the feed's own words: the event below joins this one)
                    & $ev 'objective' $text
                }
                elseif ($n -ge 4 -and $i -eq $d.rjStages.Count - 1 -and $stage.at -and -not $stage.doneAt) { $stage.doneAt = $At }
                return
            }
            if (-not $d.rjStages) { return }
            switch ($What) {
                'rjCall' { & $step ([string]$script:LiveRailCalls[$M.Groups['v'].Value]) }
                'rjShip' { & $step ([string]$script:LiveRailSteps["$($M.Groups['f'].Value) $n"]) }
                'rjNode' { $d.rjNodes = $n; $d.rjNodesOf = [int]$M.Groups['t'].Value; & $step "Security node destroyed ($n of $($d.rjNodesOf))" }
                'rjLich' { & $step '!A Kuva Lich came aboard' }
            }
            return
        }
        # --- (2026-12-13) Ascension: the cave, the pod, the elevator's ride, the Sister at the top, extraction
        'asState' {
            & $set 'ascension'; $d.stateAt = $At
            $mmss = { param([long]$ms) $sec = [int][math]::Floor($ms / 1000); '{0}:{1:00}' -f [int][math]::Floor($sec / 60), ($sec % 60) }
            switch ($M.Groups['k'].Value) {
                'CAVE PHASE' { $d.state = 'cave'; & $ev 'objective' 'Ascension: hold the cave' }
                'POD INTO ELEVATOR PHASE' { $d.state = 'pod'; & $ev 'objective' 'Cave cleared: get the pod into the elevator' }
                'ELEVATOR PHASE' { $d.state = 'elevator'; $d.rideAt = $At; & $ev 'objective' 'The elevator is rising: hold it until the top' -Notify }
                'SISTER_FIGHT' { $d.state = 'sister'; $d.sisterAt = $At; & $ev 'objective' 'The beacons summoned your Sister of Parvos: kill her' -Notify }
                'EXTRACTION PHASE' { $d.state = 'extract'; & $ev 'objective' 'Ascension done: extract' }
            }
        }
        'asTop' {
            & $set 'ascension'; $d.topAt = $At
            $sec = $(if ($d.rideAt) { [int][math]::Floor(($At - [long]$d.rideAt) / 1000) } else { 0 })
            & $ev 'objective' ('The elevator is at the top' + $(if ($sec) { ' after {0}:{1:00}' -f [int][math]::Floor($sec / 60), ($sec % 60) } else { '' }))
        }
        'asBeacon' { & $set 'ascension'; if (-not $d.beacons) { $d.beacons = $At; & $ev 'objective' 'A Sister beacon picked up: all three summon your Sister of Parvos at the top' } }
        # --- (2026-12-16) Duviri's Lone Story: the plan, each stage begun and done (with its reward), revives, the Orowyrm
        'dvStage' { & $set 'duviri'; $d.dvPlanAt = $n }
        'dvPlan' { if (-not $d.dvPlan) { $d.dvPlan = @{} }; if ($d.dvPlanAt) { $d.dvPlan[[int]$d.dvPlanAt] = $M.Groups['e'].Value } }
        'dvEnc' {
            & $set 'duviri'
            $leaf = ($M.Groups['p'].Value -split '/')[-1]; $done = ($M.Groups['k'].Value -ne 'started')
            if ($leaf -eq 'VoidDragonEncounter') { if ($done) { & $ev 'objective' 'The Orowyrm is defeated' -Notify } else { & $ev 'objective' 'The Orowyrm fight began' -Notify }; return }
            if (-not $d.dvPlan) { return }
            $keys = @($d.dvPlan.Keys | ForEach-Object { [int]$_ } | Sort-Object)
            $total = $keys.Count - 1
            $k = 0
            if ($done -and $d.dvNow -and $d.dvPlan[[int]$d.dvNow] -eq $leaf) { $k = [int]$d.dvNow }
            else { foreach ($key in $keys) { if ($d.dvPlan[$key] -eq $leaf -and $key -gt [int]$d.dvDone) { $k = $key; break } } }
            if (-not $k) { return }
            if ($k -eq $keys[0]) {
                if (-not $done -and -not $d.dvPlanTold) {
                    $d.dvPlanTold = $true
                    $list = @($keys | Select-Object -Skip 1 | ForEach-Object { "$($_ - 1) $(Get-PantheonLiveDuviriEncounterName $d.dvPlan[$_])" })
                    & $ev 'objective' ('Lone Story plan: ' + ($list -join ', '))
                }
                return
            }
            $name = Get-PantheonLiveDuviriEncounterName $leaf
            if ($done) {
                if ($k -le [int]$d.dvDone) { return }
                $d.dvDone = $k; $d.dvDoneAt = $At; $d.dvDoneText = ('Stage {0}/{1} done: {2}' -f ($k - 1), $total, $name)
                & $ev 'objective' $d.dvDoneText
            } else { $d.dvNow = $k; & $ev 'objective' ('Stage {0}/{1}: {2}' -f ($k - 1), $total, $name) }
        }
        'dvReward' {
            & $set 'duviri'
            if ($d.dvPlan -and $d.dvNow -and [int]$d.dvNow -gt [int]$d.dvDone) {
                $k = [int]$d.dvNow; $d.dvDone = $k
                & $ev 'objective' ('Stage {0}/{1} done: {2} (reward tier {3})' -f ($k - 1), ($d.dvPlan.Count - 1), (Get-PantheonLiveDuviriEncounterName $d.dvPlan[$k]), $n)
            } elseif ($d.dvDoneText -and $d.dvDoneAt -and ($At - [long]$d.dvDoneAt) -le 3000) {
                # The stage's end written before its reward (a chest): the reward joins the stage's line.
                for ($i = $Live.events.Count - 1; $i -ge [math]::Max(0, $Live.events.Count - 10); $i--) { if ($Live.events[$i].text -eq $d.dvDoneText) { $Live.events[$i].text = "$($d.dvDoneText) (reward tier $n)"; break } }
                $d.dvDoneText = $null
            } else { & $ev 'objective' "Reward chest: tier $n" }
        }
        'dvRevive' {
            if ($n -gt [int]$d.dvRevives) { $d.dvRevives = $n; & $ev 'objective' ('Revive used: {0} of {1}' -f $n, $M.Groups['t'].Value) -Notify }
        }
        'asAssault' { & $set 'ascension'; $d.assaults = [int]$d.assaults + 1; if ($d.assaults -eq 1) { & $ev 'objective' 'An assault squad is boarding the elevator' } }
        'asSister' {
            & $set 'ascension'; $d.sisterDone = $At
            $tt = $(if ($d.sisterAt) { $sec = [int][math]::Floor(($At - [long]$d.sisterAt) / 1000); ' in {0}:{1:00}' -f [int][math]::Floor($sec / 60), ($sec % 60) } else { '' })
            & $ev 'objective' "Sister of Parvos killed$tt" -Notify
        }
        # --- (2026-12-13) A reactor Sabotage's steps, and a Kuva siphon outside a Kuva Survival (a Kuva Flood)
        'sbCoolant' { $d.coolant = $n; $d.coolantOf = [int]$M.Groups['t'].Value; & $ev 'objective' "Coolant cell removed ($n of $($d.coolantOf))" }
        'sbFuel' { $d.fuel = [int]$d.fuel + 1; & $ev 'objective' 'Fuel cell in' }
        'sbHacked' { $d.hacked = $At; & $ev 'objective' 'Reactor console hacked: it is going critical' -Notify }
        'sbHazard' { $d.hazard = $M.Groups['k'].Value.ToLower(); & $ev 'objective' "A $($d.hazard) hazard across the map" }
        'kfSiphon' {
            if ($o.mode -ne 'survival') {
                switch ($M.Groups['k'].Value) {
                    'ApproachSiphon' { if (-not $d.siphonAt) { $d.siphonAt = $At; & $ev 'objective' 'A Kuva siphon is up: destroy its tendrils' -Notify } }
                    'BraidDestroyed' { $d.braids = [int]$d.braids + 1; & $ev 'objective' "Siphon tendril destroyed ($($d.braids) so far)" }
                    'SiphonDestroyed' { if (-not $d.siphonDone) { $d.siphonDone = $At; & $ev 'objective' 'Kuva siphon destroyed' -Notify } }
                }
            }
        }
        # --- (2026-12-13) Legacyte Harvest: Kalymos comes, tracks a Legacyte, the fight, the capture (a reward each)
        'lhState' {
            & $set 'legacyte'
            switch ($M.Groups['k'].Value) {
                'WAITING FOR KALYMOS' { $d.state = 'wait'; $d.stateAt = $At; if (-not $d.caught) { & $ev 'objective' 'Legacyte Harvest: waiting for Kalymos' } }
                'LOCATING THE ENEMY' { $d.state = 'locate'; $d.stateAt = $At; & $ev 'objective' 'Kalymos is tracking a Legacyte' }
                'FIGHT PHASE' {
                    $d.state = 'fight'; $d.stateAt = $At; $d.fightAt = $At
                    & $ev 'objective' ('Legacyte found' + $(if ($d.foe) { ": $($d.foe)" } else { '' }) + ': fight it') -Notify
                }
            }
        }
        'lhFoe' { & $set 'legacyte'; $d.foe = ($M.Groups['k'].Value -creplace '([a-z])([A-Z])', '$1 $2'); $d.foeHealth = $n }
        'lhCaught' {
            & $set 'legacyte'; $d.caught = [int]$d.caught + 1; $d.state = 'caught'; $d.stateAt = $At
            $secs = $(if ($d.fightAt) { [int][math]::Floor(($At - [long]$d.fightAt) / 1000) } else { 0 }); $d.lastFight = $secs
            $tt = $(if ($secs) { ' in {0}:{1:00}' -f [int][math]::Floor($secs / 60), ($secs % 60) } else { '' })
            & $ev 'objective' "Legacyte captured$tt ($($d.caught) this mission)" -Notify
        }
        # --- Disruption: rounds of four conduits; each conduit's Demolyst
        'dsRound' {
            & $set 'disruption'
            if ($M.Groups['done'].Success) { & $ev 'objective' ("Round $($d.round) done: $($d.roundDone) of 4 conduits") }
            else { $d.round = [int]$d.round + 1; $d.roundDone = 0; $d.roundLost = 0; $d.active = $null; $d.good = $null; & $ev 'objective' ("Round $($d.round) started") }
        }
        'crateState' {
            if ($n -eq 2 -and [int]$d.crateState -lt 2) { $d.crateAt = $At; $d.crateUntil = $At + 120000; $d.crateKeys = 0; & $ev 'objective' 'Supply crate: 2 minutes to collect its keys and open it' -Notify }
            elseif ($n -eq 4 -and [int]$d.crateState -ne 4) { & $ev 'objective' 'Supply crate lost: time ran out' }
            $d.crateState = $n
        }
        'crateKey' { $d.crateKeys = [int]$d.crateKeys + 1; & $ev 'objective' "Supply crate: key $($d.crateKeys) picked up" }
        'crateOpen' { if (-not $d.crateDoneAt) { $d.crateDoneAt = $At; & $ev 'objective' 'Supply crate opened' } }
        'apc' { & $ev 'objective' 'A Scaldra vehicle brings troops' }
        'dropship' { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text 'A dropship brought enemies' -Fold 'A dropship brought enemies' }
        'safeKey' { if (-not $d.safeKey) { $d.safeKey = $true; & $ev 'objective' 'There is a locked safe here, and its key is somewhere in the level' } }
        'exterDone' { if (-not $d.exterDone) { $d.exterDone = $true; & $ev 'objective' 'All enemies killed: go to extraction' -Notify } }
        'exDeployed' {
            & $set 'excavation'
            if (-not $d.excavators) { $d.excavators = @{} }
            if (-not $d.excavators[[string]$n]) { $d.excavators[[string]$n] = $true; & $exClear; $d.digAt = $At; $d.exPower = $null; $d.exOut = $false; $d.exRunning = @(@($d.exRunning | Where-Object { $_ }) + $At); $d.deployed = [int]$d.deployed + 1; & $ev 'objective' ("Excavator $($d.deployed) set down") }
        }
        'exUnpowered' {
            & $set 'excavation'
            if ($d.exPower -ne 'out' -or $At - [long]$d.exPowerAt -gt 5000) { $d.exPower = 'out'; $d.exPowerAt = $At; $d.exOut = $true; & $ev 'objective' 'Excavator out of power: bring a power cell' -Notify }
        }
        'exFull' { & $set 'excavation'; $d.exPower = 'full'; $d.exPowerAt = $At }
        'exReward' { & $set 'excavation'; $d.exTier = $true; if ($n -gt [int]$d.digs) { $d.digs = $n; $d.exRunning = @($d.exRunning | Where-Object { $_ } | Select-Object -Skip 1); $d.digDoneAt = $At; & $exClear; $d.digAt = $null; $d.exPower = $null; & $ev 'objective' ("Dig done ($n so far)") } }
        'exEnded' {
            if ([string]$o.mode -ne 'excavation') { return }
            $sitePath = $(if ($M.Groups['src'].Value -match '(?<p>/Layer[\w/]+)/LotusExcavationState\d') { $Matches['p'] } else { '' })
            if ($M.Groups['src'].Value -match 'LotusExcavationState') {
                if ($d.digDoneAt -and $At - [long]$d.digDoneAt -le 3000) { Set-PantheonLiveMapField -Live $Live -At $At -Starts 'Dig done' -Fields @{ path = $sitePath }; return }   # (its reward line came first)
                $d.digs = [int]$d.digs + 1; $d.digDoneAt = $At; $say = "Dig done ($($d.digs) so far)"
            } else { $say = 'Excavator lost' }
            $d.exRunning = @($d.exRunning | Where-Object { $_ } | Select-Object -Skip 1); & $exClear; $d.exPower = $null
            if (-not $d.exRunning.Count) { $d.digAt = $null }
            if ($say -eq 'Excavator lost') { & $ev 'objective' $say -Notify } else { & $ev 'objective' $say; Set-PantheonLiveMapField -Live $Live -At $At -Starts 'Dig done' -Fields @{ path = $sitePath } }
        }
        'dsEffect' {
            & $set 'disruption'
            if ($M.Groups['w'].Value -eq 'buff') { $d.good = $n; $d.goodOpened = $false }
        }
        'dsStart' { & $set 'disruption'; $d.active = $n; $d.activeAt = $At
            $d.effect = $(if (-not $d.good) { $null } elseif ($d.good -eq $n) { 'good' } else { 'bad' })
            if ($d.effect -eq 'good') { $d.goodOpened = $true }
            & $ev 'objective' ("Conduit started$(if ($d.effect) { " with a $($d.effect) effect" }): a Demolyst is coming")
        }
        'dsDone' { & $set 'disruption'; $d.roundDone = [int]$d.roundDone + 1; $d.done = [int]$d.done + 1; $d.active = $null; & $ev 'objective' ("Conduit done ($($d.roundDone) this round)") }
        'dsLost' { & $set 'disruption'; $d.roundLost = [int]$d.roundLost + 1; $d.lost = [int]$d.lost + 1; $d.active = $null; & $ev 'objective' 'Conduit lost' -Notify }
        'dsReached' { & $set 'disruption'; & $ev 'objective' ("A Demolyst reached conduit $($M.Groups['c'].Value)") -Notify }
        'dsDemolyst' { & $set 'disruption'; $d.demolysts = [int]$d.demolysts + 1; Add-PantheonLiveMapEvent -Live $Live -At $At -Kind 'boss' -Text 'Demolyst killed' }
        'dsScore' { & $set 'disruption'; $d.score = $n }
        'dsTotal' { & $set 'disruption'; $d.done = $n }
        # --- Void Flood: fractures closed, the corruption meter, the Thrax at a round's end, conditions
        'vfRound' { & $set 'voidflood'; $d.round = [int]$d.round + 1; if ($d.round -gt 1) { & $ev 'objective' ("Round $($d.round) started") } }
        'vfMeter' { & $set 'voidflood'; $d.meter = [double]::Parse($M.Groups['p'].Value, [Globalization.CultureInfo]::InvariantCulture); $d.meterMax = [double]::Parse($M.Groups['max'].Value, [Globalization.CultureInfo]::InvariantCulture); $d.meterAt = $At }
        'vfClosed' { & $set 'voidflood'; $d.closed = $n; $d.open = [math]::Max(0, [int]$d.open - 1); & $ev 'objective' ("Fracture closed ($n so far)") }
        'vfOpened' { & $set 'voidflood'; $d.open = [int]$d.open + 1; Add-PantheonLiveMapEvent -Live $Live -At $At -Kind 'objective' -Text 'A void fracture opened' }
        'vfRoundEnd' { & $set 'voidflood'; & $ev 'objective' 'Round over: the Thrax are coming' }
        'vfThrax' { & $set 'voidflood'; $d.thrax = [int]$d.thrax + 1; & $ev 'boss' 'Thrax spawned' -Notify }
        'vfCondition' {
            & $set 'voidflood'
            $id = $M.Groups['id'].Value; $nm = $(if ($script:LiveConditionNames.ContainsKey($id)) { $script:LiveConditionNames[$id] } else { $id -creplace '([a-z])([A-Z])', '$1 $2' })
            if (-not $d.conditions) { $d.conditions = New-Object System.Collections.ArrayList }
            if ($M.Groups['dir'].Value -eq 'increased') { if (-not ($d.conditions -contains $nm)) { [void]$d.conditions.Add($nm) }; & $ev 'objective' ("Condition added: $nm") -Notify }
            else { [void]$d.conditions.Remove($nm); & $ev 'objective' ("Condition removed: $nm") }
        }
        # --- Void Armageddon: which exodamper is attacked, the Void Angel, rounds
        'vaAttack' { & $set 'armageddon'; $b = $(if ($M.Groups['b'].Value -eq 'Alpha') { 'A' } else { 'B' }); $d.attacked = $b; $d.attackedAt = $At; & $ev 'objective' ("Exodamper $b is under attack") -Notify }
        'vaDefended' { & $set 'armageddon'; $b = $(if ($M.Groups['b'].Value -eq 'Alpha') { 'A' } else { 'B' }); $d.defended = [int]$d.defended + 1; $d.attacked = $null; & $ev 'objective' ("Exodamper $b held") }
        'vaAngelComing' { & $set 'armageddon'; & $ev 'boss' ('The Void Angel is coming (exodamper ' + $(if ($M.Groups['b'].Value -eq 'Alpha') { 'A' } else { 'B' }) + "'s side)") -Notify }
        'vaAngel' {
            & $set 'armageddon'
            [void]$A.bosses.Add(@{ name = 'Void Angel'; level = $A.pendingBossLevel; spawnedAt = $At; killedAt = [long]0 })
            & $ev 'boss' 'Void Angel spawned' -Notify
        }
        'vaEthereal' { & $ev 'boss' 'Ethereal Angel destroyed: the Void Angel lost its buff' }   # Zariman missions have them too: not a mode
        'zaAngel' {
            if (-not @($A.bosses | Where-Object { $_.name -eq 'Void Angel' -and -not $_.killedAt }).Count) {
                [void]$A.bosses.Add(@{ name = 'Void Angel'; level = $null; spawnedAt = $At; killedAt = [long]0 })
                & $ev 'boss' 'Void Angel spawned' -Notify
            }
        }
        'zaAngelPhase' {
            foreach ($b in $A.bosses) {
                if ($b.name -ne 'Void Angel' -or $b.killedAt) { continue }
                if ($M.Groups['w'].Value -eq 'Start') { $b['phaseAt'] = $At; & $ev 'boss' 'Void Angel changes phase' }
                elseif ($b['phaseAt']) { $b['phaseAt'] = [long]0; & $ev 'boss' 'Void Angel is back' }
            }
        }
        'zaPillarsClean' { & $ev 'objective' 'All pillars are clean' }
        'zaAngelKilled' {
            foreach ($b in $A.bosses) { if ($b.name -eq 'Void Angel' -and -not $b.killedAt) { $b.killedAt = $At } }
            & $ev 'boss' 'Void Angel killed'
        }
        'vaAngelKilled' {
            & $set 'armageddon'
            foreach ($b in $A.bosses) { if ($b.name -eq 'Void Angel' -and -not $b.killedAt) { $b.killedAt = $At } }
            & $ev 'boss' 'Void Angel killed'
        }
        'vaRound' { & $set 'armageddon'; $d.round = [int]$M.Groups['r'].Value; & $ev 'objective' ("Round $($d.round) done: reward $($M.Groups['tier'].Value)") }
        # --- (2026-12-15) The Archon Hunt's last mission: the Archon as an Assassination's boss with two fights (its ring:
        # the first fight outside, the second inside), what the squad must do between them as the ring's line
        'aladCame' {
            if ([string]$A.missionType -eq 'MT_ASSASSINATION' -and -not ($A.Contains('assassinBoss') -and $A['assassinBoss']['name'] -ne 'Boss')) {
                if ($A.Contains('assassinBoss')) { $A['assassinBoss']['name'] = 'Alad V' } else { $A['assassinBoss'] = @{ name = 'Alad V'; at = $At; plates = 0 } }
                & $ev 'boss' 'Alad V: the fight begins' -Notify
            }
        }
        'arName' {
            $nm = 'Archon ' + $M.Groups['w'].Value
            $A['archonName'] = $nm
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['name'] = $nm }
            foreach ($b in $A.bosses) { if ($b.name -eq 'The Archon') { $b.name = $nm } }
        }
        'arPhase' {
            & $set 'assassination'
            $nm = $(if ($A.Contains('archonName')) { [string]$A['archonName'] } else { 'The Archon' })
            if (-not $A.Contains('assassinBoss')) { $A['assassinBoss'] = @{ name = $nm; at = $At; plates = 0; phases = 2; stage = 1 } }
            $A['assassinBoss']['stage'] = [math]::Max(1, [math]::Min(2, $n)); $A['assassinBoss']['phase'] = 'its health'; $A['assassinBoss']['away'] = $false
            if (-not @($A.bosses | Where-Object { -not $_.killedAt -and $_.name -in $nm, 'The Archon' }).Count) {
                [void]$A.bosses.Add(@{ name = $nm; level = $A.pendingBossLevel; spawnedAt = $At; killedAt = [long]0 })
            }
            & $ev 'boss' ("The Archon arrives: fight $n of 2") -Notify
        }
        'arFled' {
            # (2026-12-15: "The first bar should be at 0%, because that's the end of the first phase. Second bar is for the
            # second encounter") Its flight ends the first fight: the outer ring empty, the inner one full until the second
            # fight's bar is read. Away until then: no bar on screen is read for it (the Deacons may show one).
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['stage'] = 2; $A['assassinBoss']['away'] = $true; $A['assassinBoss']['phase'] = 'fled' }
            & $ev 'boss' 'The Archon fled: kill the Deacons and place their helmets to reach it' -Notify
        }
        'arDeacons' { $d.deacons = 0; $d.deaconsOf = $n; if ($A.Contains('assassinBoss')) { $A['assassinBoss']['phase'] = "fled, Deacons 0 of $n" } }
        'arDeacon' {
            $d.deacons = [int]$d.deacons + 1; $of = $(if ($d.deaconsOf) { [int]$d.deaconsOf } else { 2 })
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['phase'] = "fled, Deacons $($d.deacons) of $of" }
            & $ev 'objective' ("Deacon killed: $($d.deacons) of $of")
        }
        'ptVuln' {
            Add-PantheonLiveProfitTaker -Live $Live -A $A -At $At
            if ($A['assassinBoss']['lastVulnAt'] -ne $At) {
                $A['assassinBoss']['lastVulnAt'] = $At; $A['assassinBoss']['phase'] = 'shields down'
                & $ev 'boss' 'Profit-Taker: shields down'
            }
        }
        'ptPylons' {
            Add-PantheonLiveProfitTaker -Live $Live -A $A -At $At
            if ($n -gt [int]$d.pylons) { $d.pylons = $n; $A['assassinBoss']['phase'] = "pylons destroyed: $n" }
        }
        'ptDead' {
            Add-PantheonLiveProfitTaker -Live $Live -A $A -At $At
            if (-not $A['assassinBoss']['done']) {
                $A['assassinBoss']['done'] = $true
                foreach ($b in $A.bosses) { if ($b.name -eq 'Profit-Taker' -and -not $b.killedAt) { $b.killedAt = $At } }
                & $ev 'boss' 'Profit-Taker destroyed' -Notify
            }
        }
        'arDeaconUp' {
            $of = $(if ($d.deaconsOf) { [int]$d.deaconsOf } else { 2 })
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['phase'] = "fled, Deacon $([int]$d.deacons + 1) of $of up" }
        }
        'arHelmet' {
            $d.helmets = $n
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['phase'] = "fled, helmets $n of 2" }
            & $ev 'objective' ("Helmet placed: $n of 2")
        }
        'arChase' { if ($A.Contains('assassinBoss')) { $A['assassinBoss']['phase'] = 'fled, give chase' }; & $ev 'boss' 'The door is open: chase the Archon' }
        'arGuard' {
            if ($A.Contains('assassinBoss') -and [int]$A['assassinBoss']['stage'] -ge 2) {
                $A['assassinBoss']['phase'] = $(if ($M.Groups['s'].Value -eq 'invulnerable') { 'invulnerable for now' } else { 'its health' })
            }
        }
        'arDone' {
            $nm = $(if ($A.Contains('archonName')) { [string]$A['archonName'] } else { 'The Archon' })
            if ($A.Contains('assassinBoss') -and $A['assassinBoss']['done']) { break }
            if ($A.Contains('assassinBoss')) { $A['assassinBoss']['done'] = $true }
            foreach ($b in $A.bosses) { if (-not $b.killedAt -and $b.name -in $nm, 'The Archon') { $b.killedAt = $At } }
            & $ev 'boss' "$nm defeated" -Notify
            Add-PantheonLiveMapEvent -Live $Live -At $At -Kind 'objective' -Text 'Extraction is open'
        }
        # --- (2026-12-15) The pollen Defense of Perita: deposits, rounds done, the count of waves
        'floraDeposit' { & $set 'defense'; $d.pollen = $n; $d.pollenOf = [int]$M.Groups['of'].Value; & $ev 'objective' ("Pollen deposited: $n of $($d.pollenOf)") }
        'floraDone' { & $set 'defense'; $d.rounds = [int]$d.rounds + 1; $d.pollen = 0; & $ev 'objective' ("Pollination done: round $($d.rounds)") -Notify }
        'floraWave' { & $set 'defense'; $d.floraWave = $n }
        # --- Mirror Defense: waves, the targets moving, rewards
        'mdTargets' { & $set 'mirrordefense'; $d.targets = $n }
        'mdWave' { & $set 'mirrordefense'; if ([int]$d.wave -ne $n) { $d.wave = $n; $d.waveAt = $At; & $ev 'objective' ("Wave $n") } }
        'mdMoved' { & $set 'mirrordefense'; $d.moves = [int]$d.moves + 1; & $ev 'objective' 'The defense targets moved' }
        'mdRewards' { & $set 'mirrordefense'; $d.rewards = [int]$d.rewards + 1; & $ev 'objective' ("Rewards after wave $($d.wave)") }
        # --- Interception: the towers the squad holds, how often one was lost, rounds won (the towers start anew then)
        'icTaken' {
            & $set 'interception'; $p = $M.Groups['p'].Value
            if (-not $d.points -or $d.pointsOver) { $d.points = New-Object System.Collections.ArrayList; $d.pointsOver = $false }
            if (-not ($d.points -contains $p)) { [void]$d.points.Add($p); & $ev 'objective' ("The squad took $p") }
        }
        'icLost' {
            & $set 'interception'; $p = $M.Groups['p'].Value
            if ($d.points) { $d.points.Remove($p) }
            $d.enemyTook = [int]$d.enemyTook + 1; & $ev 'objective' ("The enemy took $p") -Notify
        }
        'icRound' { & $set 'interception'; $d.rounds = [int]$d.rounds + 1; $d.pointsOver = $true; & $ev 'objective' ("Round $($d.rounds) won") }
        # --- Alchemy: collecting, mixing, the pressure, the element wanted, crucibles done (at the reward)
        # (2026-12-27) A crucible is done at MeltdownMode's 9 ('state'); its reward's line can come only at the mission's end.
        'alCrucible' { & $set 'alchemy'; if ([int]$d.crucibles -lt $n) { $d.crucibles = $n; $d.phase = 'collect'; & $ev 'objective' ("Crucible $n completed") } }
        'alVoice' {
            & $set 'alchemy'; $v = $M.Groups['v'].Value
            if ($script:LiveElements -contains $v) { $d.element = $v; & $ev 'objective' ("Element wanted: $v") }
            elseif ($v -eq 'VentHigh') { $d.pressure = 'high'; $d.pressureAt = $At; & $ev 'objective' 'Pressure too high: vent it' -Notify }
            elseif ($v -eq 'VentStart') { $d.pressure = 'building'; $d.pressureAt = $At }
            elseif ($v -eq 'VentChange') { $d.pressure = 'changed'; $d.pressureAt = $At }
            elseif ($v -eq 'ElementCreated') { $d.pressure = $null }
        }
        'state' {
            $f = $M.Groups['f'].Value
            if ($f -eq 'EntratiLabAlchemy') {
                & $set 'alchemy'
                if ($n -eq 3) { $d.phase = 'collect' } elseif ($n -eq 4) { $d.phase = 'mix'; $d.mixAt = $At; & $ev 'objective' 'Mixing: keep the pressure right' }
            } elseif ($f -eq 'MeltdownMode') {
                if ($o.mode -eq 'alchemy' -and $n -eq 9) { $d.pressure = $null; if ($d.phase -eq 'mix') { $d.crucibles = [int]$d.crucibles + 1; $d.phase = 'collect'; & $ev 'objective' ("Crucible $($d.crucibles) completed") } }
            } else {
                & $set 'netracell'; $prev = [int]$d.state; $d.state = $n; $d.stateAt = $At
                switch ($n) {
                    2 { if ($prev -lt 2) { $d.entranceAt = $At; & $ev 'objective' 'Entrance open: find the Netracell' } }
                    3 { if ($prev -lt 3) { & $ev 'objective' 'Netracell started: eliminations charge the door' } elseif ($prev -eq 4) { & $ev 'objective' 'Drones done: back to eliminations'; if ($Live.activity['dronesAt']) { Set-PantheonLiveMapField -Live $Live -At $At -Starts 'Drones done' -Fields @{ pos = $Live.activity['dronesAt'].pos }; $Live.activity['dronesAt'] = $null } } }
                    4 { $d.dronePhases = [int]$d.dronePhases + 1; & $ev 'objective' 'Drone phase: destroy the drones' -Notify; $da = $Live.activity['dronesAt']; if ($da -and [math]::Abs($At - $da.at) -le 2000) { Set-PantheonLiveMapField -Live $Live -At $At -Starts 'Drone phase' -Fields @{ pos = $da.pos } } }
                    5 { & $ev 'objective' 'Vault open: search the Netracell' }
                    6 { & $ev 'objective' 'Netracell looted' }
                }
            }
        }
        # --- Netracell
        'ncPowerMax' { & $set 'netracell'; $d.powerMax = $n }
        'ncPower' {
            & $set 'netracell'
            if ($null -eq $d.powerFirstAt) { $d.powerFirstAt = $At; $d.powerFirst = $n }
            $d.power = $n; $d.powerMax = [int]$M.Groups['max'].Value; $d.powerAt = $At
        }
        # (2026-12-26) A fifth line came 71 s after the fourth: there are four keyglyphs.
        'ncKey' { & $set 'netracell'; if ([int]$d.keyglyphs -ge 4) { return }; $d.keyglyphs = [int]$d.keyglyphs + 1; $d.keyAt = $At; & $ev 'objective' ("Keyglyph $($d.keyglyphs) of 4 claimed") }   # (not $d.keys: a hashtable's own Keys)
        'ncBurden' {
            & $set 'netracell'; $k = $M.Groups['k'].Value.Trim() -replace ' Burden$', ''
            $k = $(if ($k -eq 'EnergyDrain') { 'Energy drain' } else { $k -creplace '([a-z])([A-Z])', '$1 $2' })
            if (-not $d.burdens) { $d.burdens = New-Object System.Collections.ArrayList }
            [void]$d.burdens.Add($k); & $ev 'objective' ("Burden: $k")
        }
        'ncChallenge' { & $set 'netracell'; if (-not $d.burdens) { $d.burdens = New-Object System.Collections.ArrayList }; [void]$d.burdens.Add('Challenge') }
        'ncBleed' { & $set 'netracell'; if (-not $d.bleeding) { $d.bleeding = $true; & $ev 'objective' 'Bleeding burden active' -Notify } }
        'ncTerminal' {
            & $set 'netracell'
            # The entrance terminal writes this too, just before the entrance opens (ModeState 2): only later ones are search terminals.
            if ([int]$d.state -ge 2 -and $d.entranceAt -and ($At - $d.entranceAt) -gt 1000) { $d.terminals = [int]$d.terminals + 1; & $ev 'objective' ("Search terminal $($d.terminals) of 3: the search area narrows") }
        }
        'ncFound' { & $set 'netracell'; $d.foundAt = $At; & $ev 'objective' 'Netracell found' }
        # --- Racket (Fornax): districts, chips delivered at the recipients
        'rkCap' { & $set 'racket'; $d.loadCap = [int]$M.Groups['cap'].Value; $d.carryCap = [int]$M.Groups['carry'].Value }
        'rkState' {
            & $set 'racket'; $prev = [int]$d.state; $d.state = $n; $d.stateAt = $At
            if ($n -eq 3 -and $prev -ne 3) { $d.district = [int]$d.district + 1; $d.districtChips = 0; $d.districtDeliveries = 0; $d.districtAt = $At; & $ev 'objective' ("District $($d.district): deliver the chips") }
            elseif ($n -eq 4 -and $prev -eq 3) { $d.cleared = [int]$d.cleared + 1; & $ev 'objective' ("District $($d.district) cleared (" + $(if ($d.client) { "$([int]$d.districtDeliveries) deliveries" } else { ([long]$d.districtChips).ToString('N0') + ' chips' }) + ')') }
            elseif ($n -eq 7 -and $prev -ne 7) { & $ev 'objective' 'Racket done: extract' -Notify }
        }
        'rkClient' { & $set 'racket'; $d.client = $true }
        'rkDelivered' {
            if ($d.client) {
                & $set 'racket'; $d.deposits = [int]$d.deposits + 1; $d.districtDeliveries = [int]$d.districtDeliveries + 1
                & $ev 'objective' ("Chips delivered (delivery $($d.districtDeliveries) this district)")
            }
        }
        'rkDeposit' {
            $amt = [math]::Round([double]::Parse($M.Groups['amt'].Value, [Globalization.CultureInfo]::InvariantCulture))
            if ($amt -gt 0) {
                & $set 'racket'; $d.chips = [long]$d.chips + $amt; $d.districtChips = [long]$d.districtChips + $amt; $d.deposits = [int]$d.deposits + 1
                & $ev 'objective' ('Chips delivered: ' + ([long]$amt).ToString('N0') + ' (' + ([long]$d.districtChips).ToString('N0') + ' this district)')
            }
        }
        # --- Mayhem (Fornax): destruction points, danger levels, hit squads
        'mhScore' { & $set 'mayhem'; $d.score = [long]$d.score + $n }
        # --- (2026-12-13, the owner's Ringway drive) A highway leg: the stretch of road reached (the legs are 6 to 8 long,
        # and the log does not say how many in advance).
        'hwGroup' { & $set 'highway'; if ($n -gt [int]$d.stretch) { $d.stretch = $n; $d.stretchAt = $At } }
        # --- (2026-12-13, the owner's Assassination bounty) The twins of Fornax (Jeldrin and Zoff): the arena's phase,
        # from its own state lines, and the moments worth telling.
        # --- (2026-12-13, the owner's Hell-Scrub) A Lasrian Lancer at the paratrooper console: told while he works it,
        # and whether he was stopped or the paratroopers came.
        'paraConsole' {
            $k = $M.Groups['k'].Value
            if ($k -like 'Attaching*') { & $ev 'objective' 'A Lancer is calling paratroopers at a console: stop him' -Notify }
            elseif ($k -like 'Console interact failed*') { & $ev 'objective' 'Paratrooper call stopped' }
            elseif ($k -like 'Completed*' -and -not $Live.activity.endedAt) { $d.paraCalls = [int]$d.paraCalls + 1; & $ev 'objective' "Paratroopers called in ($($d.paraCalls) this mission)" -Notify }
        }
        # --- (2026-12-13, the owner's Assassinate: H-09 Tank on Hollvania) The tank hunt: the objective the game shows
        # (find the tank, break the barricades with a rocket launcher, one taken from a paratrooper), each barricade's
        # health and its end, and the tank's weakpoints destroyed.
        'tankObj' {
            & $set 'tank'
            $k = $M.Groups['k'].Value
            $txt = switch ($k) {
                'AssassinationFindTank' { 'Find the tank'; break }
                'AssassinationDestroyBarricade' { 'Destroy the barricade'; break }
                'AssassinationShootBarricade' { 'Shoot the barricade with a rocket launcher'; break }
                'AssassinationAcquireRPG' { 'Get a rocket launcher: kill a paratrooper'; break }
                'AssassinationTankBoss' { 'Kill the tank: shoot its weakpoints'; break }
                'AssassinationFindAccessCard' { 'Find the access card'; break }
                'AssassinationHackConsole' { 'Hack the console'; break }
                default { ($k -creplace '^Assassination', '' -creplace '([a-z])([A-Z])', '$1 $2').Trim() }
            }
            if ($M.Groups['lvl'].Value -eq 'primary') {
                if ($d.tankStep -ne $txt) { $d.tankStep = $txt; $d.tankStepAt = $At; & $ev 'objective' "Tank: $($txt.ToLower())" }
            }
            # The game clears the hint and sets it again often: told only when it differs from the last one told, or a
            # barricade has fallen since (the same hint for the next barricade).
            else {
                $d.tankHint = $txt
                if ($d.tankHintTold -ne $txt -or [int]$d.tankHintBarricades -ne [int]$d.barricades) { $d.tankHintTold = $txt; $d.tankHintBarricades = [int]$d.barricades; & $ev 'objective' $txt }
            }
        }
        'tankHintClear' { $d.tankHint = $null }
        'tankBarHp' { & $set 'tank'; $d.barricadeHealth = $n }
        'tankBarricade' { & $set 'tank'; $d.barricades = [int]$d.barricades + 1; $d.barricadeHealth = $null; & $ev 'objective' "Barricade destroyed ($($d.barricades))" }
        'tankWeak' { & $set 'tank'; $d.weakpoints = [int]$d.weakpoints + 1; & $ev 'objective' "Tank weakpoint destroyed ($($d.weakpoints) of 16)" }   # 16 on the H-09 (two runs, 2026-12-13)
        # --- (2026-12-13, the owner's Stage Defense on Hollvania) A wave's resource handed out: "Giving 9 of
        # .../1999ResourceDefense to player(s) <name>," (Beating Heartstrings), the total this mission kept.
        'waveGive' {
            $item = $M.Groups['item'].Value -replace '^.*/', ''
            $nm = $(if ($script:LiveWaveGiveNames.ContainsKey($item)) { $script:LiveWaveGiveNames[$item] } else { ($item -creplace '^\d*Resource', '' -creplace '([a-z])([A-Z])', '$1 $2').Trim() })
            if (-not $d.Contains('given')) { $d.given = @{} }
            $d.given[$nm] = [int]$d.given[$nm] + $n
            & $ev 'objective' "Wave reward: $n $nm ($($d.given[$nm]) this mission)"
        }
        'twArena' {
            $s = ($M.Groups['s'].Value -replace '\s+', ' ').Trim()
            $phase = switch -Regex ($s) {
                '^TWIN BOSS ENCOUNTER STARTING|^SPAWNING BOSS: INTERIOR|^INTRO CIN|^SPAWNING TWIN AVATARS' { 'The fight begins'; break }
                '^BOX HIDE AND SEEK' { 'Hide and seek: find the twins'; break }
                '^TOGGLING TWIN AVATARS BACK ON|INTERIOR PHASE$' { 'Inside: fight the twins'; break }
                'ADDS INTERMISSION$' { 'Adds: clear the twins'' summons'; break }
                'MIDPOINT$|^TRANSITION CINEMATIC' { 'Halfway: moving outside'; break }
                'EXTERIOR BERSERK PHASE$' { 'Outside: the twins berserk'; break }
                'EXECUTE$' { 'Execute: finish them'; break }
                '^BOSS DEFEATED|ENCOUNTER COMPLETE$|^4$' { 'Defeated'; break }
                default { $null }
            }
            if ($phase) {
                $o.mode = $(if ($o.mode) { $o.mode } else { 'assassination' })
                $first = -not $d.twinPhase
                if ($d.twinPhase -ne $phase) {
                    $d.twinPhase = $phase; $d.twinPhaseAt = $At
                    # (2026-12-14, the owner's ask) The twins are an Assassination's boss: their ring from the fight's start, its
                    # stage as the ring's line, "defeated" once beaten.
                    $ta = $Live.activity
                    if ($ta -and $ta.kind -eq 'mission') {
                        if (-not $ta.Contains('assassinBoss')) { $ta['assassinBoss'] = @{ name = 'Jeldrin & Zoff'; at = $At; plates = 0; phases = 2; stage = 1 } }
                        if ($phase -match '^(Halfway|Outside|Execute)') { $ta['assassinBoss']['stage'] = 2 }
                        if ($phase -eq 'Defeated') { $ta['assassinBoss']['done'] = $true } else { $ta['assassinBoss']['phase'] = ($phase -replace ':.*$', '').ToLower() }
                    }
                    # A bounty timed from reaching the twins starts its clock now.
                    $jb = $Live.activity.job
                    if ($first -and $jb -and $jb['limit'] -and -not $jb['clockFrom'] -and $script:LiveJobClockFrom[[string]$jb.key] -eq 'twins') {
                        $jb.clockFrom = $At
                        & $ev 'challenge' ('Bounty clock started: ' + (Format-PantheonLiveMinutes $jb.limit) + ' to kill the twins')
                    }
                    if ($first) { & $ev 'objective' 'The twins: the fight begins' }
                    elseif ($phase -eq 'Outside: the twins berserk') { & $ev 'objective' 'The twins have gone berserk outside' -Notify }
                    elseif ($phase -eq 'Execute: finish them') { & $ev 'objective' 'The twins are down: finish them' -Notify }
                    elseif ($phase -eq 'Defeated') { & $ev 'objective' 'The twins defeated' }
                }
            }
        }
        'mhLevel' { & $set 'mayhem'; $d.level = $n; $d.levelAt = $At; & $ev 'objective' ("Danger level $($n): a hit squad is coming") -Notify }
        'mhSquad' { & $set 'mayhem'; $d.squads = [int]$d.squads + 1; $d.squadSize = $n; $d.squadLevel = "$($M.Groups['lo'].Value)-$($M.Groups['hi'].Value)" }
        'mhState' {
            & $set 'mayhem'; $s = $M.Groups['s'].Value; $prev = $d.state; $d.state = $s
            if ($s -eq 'KILL_HIT_SQUAD') { $d.squadAt = $At }
            elseif ($s -eq 'MISSION_START' -and $prev -eq 'KILL_HIT_SQUAD') { $d.squadsKilled = [int]$d.squadsKilled + 1; $d.squadAt = $null; & $ev 'objective' 'Hit squad killed: keep wrecking' }
            elseif ($s -eq 'EXTRACT') { $d.squadAt = $null; & $ev 'objective' 'Mayhem done: extract' -Notify }
        }
        # --- (2026-12-12) Sandstorm survival (Tau's high moon): rounds, the storm, tornadoes, the bonus crystal and its squad
        'ssInit' { & $set 'survival'; $d.sandstorm = $true }
        'ssRound' {
            & $set 'survival'; $d.sandstorm = $true; $d.rounds = [int]$d.rounds + 1; $d.roundAt = $At
            if ([int]$o.tier -lt $d.rounds) { $o.tier = $d.rounds; $o.tierAt = $(if ($o.clockAt) { [math]::Round(($At - $o.clockAt) / 1000) } else { $null }) }
            & $ev 'objective' ("Round $($d.rounds) done: reward, and the sandstorm is pushed back")
        }
        'ssIn' { & $set 'survival'; $d.sandstorm = $true; $d.inStorm = $true; $d.stormAt = $At; $d.stormEntries = [int]$d.stormEntries + 1 }
        'ssOut' { & $set 'survival'; if ($d.inStorm -and $d.stormAt) { $d.stormMs = [long]$d.stormMs + ($At - [long]$d.stormAt) }; $d.inStorm = $false; $d.stormAt = $null }
        'ssWho' {
            $strip = { param([string]$s) ($s -replace '[\uE000-\uF8FF]', '' -replace '\u00EE[\u0080-\u00BF][\u0080-\u00BF]', '').Trim() }
            $me = $(if ($Live.self) { & $strip ([string]$Live.self) } else { '' })
            if ($me -and (& $strip $M.Groups['who'].Value) -eq $me) { $d.myEntries = [int]$d.myEntries + 1 }
        }
        'ssTornado' { & $set 'survival'; $d.sandstorm = $true; $d.tornadoes = $n; if ($n -gt [int]$d.tornadoesMax) { $d.tornadoesMax = $n } }
        'ssBonus' {
            & $set 'survival'; $d.sandstorm = $true; $s = $M.Groups['s'].Value; $d.bonus = $s; $d.bonusAt = $At
            switch ($s) {
                'WAIT_FOR_PICK_UP' { $d.crystals = [int]$d.crystals + 1; & $ev 'objective' 'Bonus crystal spawned: pick it up' }
                'WAIT_FOR_DEPOSIT' { & $ev 'objective' 'Crystal picked up: take it to the deposit' }
                'COMBAT' { $d.squads = [int]$d.squads + 1; & $ev 'objective' 'Elite squad: kill its mounted commander' -Notify }
            }
        }
        'ssCommander' { & $set 'survival'; $d.commanders = [int]$d.commanders + 1; & $ev 'objective' 'Squad commander killed' }
        'ssMedallion' { & $set 'survival'; $d.medallions = [int]$d.medallions + 1; & $ev 'objective' ("Syndicate medallion dropped ($($d.medallions) so far): pick it up") -Notify }
        'ssCapsuleReady' { $d['capsuleLineAt'] = $At; if ($d['capsuleIncomingAt']) { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text 'A life support capsule has landed' -Fold 'A life support capsule has landed'; & $placed 'A life support capsule has landed' 'capsuleKeyAt' } }
        'mayLeave' {
            # The last dig of an Excavation with an end: the only sign that it is done.
            $last = @($d['exRunning'] | Where-Object { $_ })
            if ([string]$o.mode -eq 'excavation' -and -not $d['mayLeaveAt'] -and -not $d['exTier'] -and $last.Count -eq 1 -and $At - [long]$last[0] -ge 95000) {
                $d.digs = [int]$d.digs + 1; $d.digDoneAt = $At; $d.exRunning = @(); $d.digAt = $null; $d.exPower = $null; & $exClear; & $ev 'objective' "Dig done ($($d.digs) so far)"
            }
            if (-not $d['mayLeaveAt'] -and [string]$o.mode -in 'survival', 'voidcascade', 'excavation', 'defense') { $d['mayLeaveAt'] = $At; & $ev 'objective' 'Extraction is open: leave when you like' -Notify }
        }
        'capTarget' {
            if ($M.Groups['k'].Value -eq 'fleeing') { if (-not $d['capFled']) { $d['capFled'] = $At; & $ev 'objective' 'The target is running: catch it' } }
            else {
                $left = $(if ($M.Groups['t'].Success) { [int]$M.Groups['t'].Value - $n - [int]$M.Groups['x'].Value } else { 0 })
                & $ev 'objective' $(if ($left -gt 0) { "Target captured: $left more to catch" } else { 'Target captured: go to extraction' }) -Notify
            }
        }
        'sentientsComing' { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text 'Sentients are on their way' -Fold 'Sentients are on their way' }
        'caches' { if ($n -gt 0 -and -not $d['caches']) { $d['caches'] = $n; & $ev 'objective' $(if ($n -eq 1) { 'There is a hidden cache here' } else { "There are $n hidden caches here" }) } }
        'digSites' { if ($n -gt 0 -and -not $d['digSites']) { $d['digSites'] = $n; & $ev 'objective' "This level has $n dig site$(if ($n -ne 1) { 's' })" } }
        'icebindNext' {
            $next = $M.Groups['k'].Value
            if ([string]$d['icebindNext'] -ne $next) { $d['icebindNext'] = $next; & $ev 'objective' ('Icebind, coming next: ' + (ConvertTo-PantheonLiveWords -Code $next)) }
        }
        'focusKill' {
            # Alone only: whose it is in a squad is not known.
            if ([int]$A.squad -le 1) { $d['focusKills'] = $n + [int]$d['focusKills']; Add-PantheonLiveEvent -Live $Live -At $At -Kind 'gear' -Text ('Focus from kills: ' + ([int]$d['focusKills']).ToString('N0', [Globalization.CultureInfo]::InvariantCulture) + ' so far') -Fold 'Focus from kills' }
        }
        # The voice counts only where the capsules' own lines are missing: they come every 93 s, so none for 2 minutes.
        { $_ -in 'ssVoiceIncoming', 'ssVoiceReady' } {
            if (-not $d['capsuleLineAt'] -or $At - [long]$d['capsuleLineAt'] -gt 120000) {
                if ($What -eq 'ssVoiceIncoming') { $d['capsulesIncoming'] = [int]$d['capsulesIncoming'] + 1; $d['capsuleIncomingAt'] = $At; $say = 'A life support capsule is on its way: about 30 s' }
                else { $say = 'A life support capsule has landed' }
                Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text $say -Fold $say
            }
        }
        'ssFirstReward' { & $set 'survival'; $d['firstReward'] = $true }
        'ssRanOut' { & $set 'survival'; if (-not $d['ranOutAt'] -or $At - [long]$d['ranOutAt'] -gt 60000) {
                # After the first reward the game leaves 5 minutes to extract; before it the mission is lost at once.
                & $ev 'objective' $(if ($d['firstReward']) { 'Life support ran out: extract within 5 minutes' } else { 'Life support ran out before the first reward' }) -Notify
            }
            $d['ranOutAt'] = $At
        }
        'ncDrones' { & $set 'netracell'; $d['dronesAtPower'] = @($n, [int]$M.Groups['b'].Value) }
        'swarmArea' { & $ev 'objective' "Scan area $n cleared" }
        'ssCapsule' { Add-PantheonLiveEvent -Live $Live -At $At -Kind 'objective' -Text 'A life support capsule is on its way: about 30 s' -Fold 'A life support capsule is on its way: about 30 s'; & $set 'survival'; $d['capsuleLineAt'] = $At; $d.capsulesIncoming = [int]$d.capsulesIncoming + 1; $d.capsuleIncomingAt = $At }
        # --- Void Cascade: exolizers come in (one every 30 s, each held by the Thrax until cleansed); the retired ones are
        # counted by the 'pillars' rule
        'vcCorrupted' { & $set 'voidcascade'; $d.corrupted = $n }
        # --- Extras
        'dpSpawned' { [void]$A.bosses.Add(@{ name = 'Doppelganger'; level = $null; spawnedAt = $At; killedAt = [long]0 }); & $ev 'boss' 'Doppelganger spawned' -Notify }
        'dpKilled' { foreach ($b in $A.bosses) { if ($b.name -eq 'Doppelganger' -and -not $b.killedAt) { $b.killedAt = $At; & $ev 'boss' 'Doppelganger killed: its Grimoire is destroyed' } } }
        'gruzzling' { $A.gruzzlings = [int]$A.gruzzlings + 1; & $ev 'extra' 'A Gruzzling is here: catch it before it runs' -Notify; & $placed 'A Gruzzling is here' 'gruzzlingAt' }
        'gruzzlingKilled' { & $ev 'extra' 'Gruzzling killed: its drop is on the ground' }
        'necramech' { $k = $(if ($M.Groups['k'].Value -match 'Bone') { 'Bonewidow' } else { 'Voidrig' }); & $ev 'extra' ("Enemy Necramech: $k") -Notify; & $placed 'Enemy Necramech' 'mechAt' }
        'ownMech' { $A.mechReadyAt = $At + [long]$M.Groups['s'].Value * 1000; & $ev 'extra' ('Your Necramech is coming; the console is ready again in ' + [math]::Round([int]$M.Groups['s'].Value / 60) + ' min') }
        'bossLeft' {
            # The Acolyte got away (it wins when it is not killed in time; owner's Alchemy, 2026-12-10).
            # (2026-12-18, the play watch) It also wins by downing the player: "<you> was downed by ... from a level n Mania"
            # a moment before "persistent enemy wins! leaving.": told as "Mania downed you and left".
            for ($i = $A.bosses.Count - 1; $i -ge 0; $i--) {
                $b = $A.bosses[$i]; if ($b.killedAt) { continue }
                $b.killedAt = $At; $b.escaped = $true
                $dn = $(if ($A.downs -and $A.downs.Count) { $A.downs[$A.downs.Count - 1] } else { $null })
                $byIt = $dn -and $dn.what -eq 'player' -and $dn.how -eq 'downed' -and ($At - [long]$dn.at) -le 3000 -and $dn.by -eq $b.name
                if ($byIt) { $b['downedPlayer'] = $true }
                $whom = $(if ($byIt -and $Live.self -and $dn.who -eq $Live.self) { 'you' } elseif ($byIt) { $dn.who } else { $null })
                & $ev 'boss' $(if ($whom) { "$($b.name) downed $whom and left" } else { $b.name + ' got away' })
                break
            }
        }
        'focus' { $A.focus = [long]$A.focus + $n; Add-PantheonLiveEvent -Live $Live -At $At -Kind 'extra' -Text ([string]::Format([Globalization.CultureInfo]::InvariantCulture, "Focus orb: +{0:n0} Focus", $n)) -Fold 'Focus orb' }
        'mdTerminalLost' { & $ev 'objective' 'The data terminal was destroyed: the mission fails' -Notify }
    }
}


function Get-PantheonLiveObjectiveMode {
    # The objective's kind from the log's mission type (MT_MOBILE_DEFENSE before MT_DEFENSE).
    param([string]$MissionType)
    if (-not $MissionType) { return $null }
    if ($MissionType -match 'MOBILE_DEFENSE') { return 'mobiledefense' }
    if ($MissionType -match 'VOID_CASCADE') { return 'voidcascade' }
    if ($MissionType -match 'SURVIVAL') { return 'survival' }
    if ($MissionType -match 'DEFENSE') { return 'defense' }
    if ($MissionType -match 'EXCAVAT') { return 'excavation' }
    return ($MissionType -replace '^MT_', '').ToLower()
}

# (2026-12-18, labels: the owner, "There's too many items and NPCs with bad labelling in Pantheon.") Hub and place
# names come from the one curated table the page uses too (app\data\labels.json, each name with its public source);
# a code the table does not know is shown as words ("NatahgasaHub" -> "Natahgasa"), never as the code itself.
$script:LiveLabels = $null
$script:LiveWeaponWords = @()   # labels.json's "weapons": @(pattern, words), filled with the names
function Get-PantheonLiveLabels {
    if ($null -ne $script:LiveLabels) { return $script:LiveLabels }
    $map = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::OrdinalIgnoreCase)
    try {
        $doc = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\labels.json'), (New-Object System.Text.UTF8Encoding($false))) | ConvertFrom-Json
        foreach ($p in $doc.names.PSObject.Properties) { if ($p.Value.name) { $map[[string]$p.Name] = [string]$p.Value.name } }
        foreach ($p in $doc.plain.PSObject.Properties) { if (-not $map.ContainsKey([string]$p.Name)) { $map[[string]$p.Name] = [string]$p.Value } }
        $script:LiveWeaponWords = @(foreach ($w in $doc.weapons) { , @([string]$w[0], [string]$w[1]) })
    } catch { Add-PantheonFault -Step 'Live: the places'' names' -Err $_ }
    $script:LiveLabels = $map
    return $map
}

function ConvertTo-PantheonBareCode {
    # (2026-12-26) A code without the letters that only say which part of the game made it ("HMTau...", "PNW...") or what
    # kind of object it is ("...Agent", "...Avatar12", "...DamageTrigger"). PantheonLabels.bare on the page is the same.
    param([string]$Code)
    $Code = $Code -creplace '^SentBryskoShotgun(?=[A-Z]|$)', 'Vondar' -creplace '^SentEntTonfa(?=[A-Z]|$)', 'Dabormu'   # two weapons whose parts the files name otherwise
    foreach ($rx in '^(?:HMTau|HM|Tsc|PNW|JS2M|MITW|EV)(?=[A-Z][a-z])', '(?:Agent|Avatar)(?:PNW|MITW)?\d*$', '(?:PNW|MITW)$', '(?:Damage|Script)*Trigger$', 'F[Xx]$', 'N(?:PC|pc)$') {
        $t = $Code -creplace $rx, ''; if ($t) { $Code = $t }
    }
    return $Code
}

function ConvertTo-PantheonReadableName {
    # A code as words, as PantheonLabels.readable does on the page: the last part of a path, DE's MT_/FC_ prefixes
    # dropped, CamelCase and CODE_CASE split ("PraghasaVendor" -> "Praghasa Vendor", "MT_DEFENSE" -> "Defense").
    param([string]$Code)
    $s = ([string]$Code -replace '\\+/', '/').TrimEnd('/', '\'); $s = $s.Substring($s.LastIndexOf('/') + 1) -replace '^(MT|FC|SC|CMC|ACC)_', ''
    if (-not $s) { return '' }
    $s = ConvertTo-PantheonBareCode -Code $s
    if ($s -cmatch '^[A-Z0-9_]+$' -and $s -cmatch '[A-Z]{2}') { $parts = @($s -split '_+' | Where-Object { $_ } | ForEach-Object { $_.Substring(0, 1) + $_.Substring(1).ToLowerInvariant() }) }
    else { $parts = @([regex]::Matches(($s -replace '_', ' '), '[A-Z]+(?=[A-Z][a-z]|\d|\b)|[A-Z]?[a-z]+|[A-Z]+|\d+') | ForEach-Object { $w = $_.Value; $w.Substring(0, 1).ToUpperInvariant() + $w.Substring(1) }) }
    $kept = @($parts | Where-Object { @('Lotus', 'Types', 'Type', 'Store', 'Items', 'Item', 'Tn', 'Tenno', 'Player', 'Base', 'Default', 'Gameplay', 'Resources', 'Misc') -cnotcontains $_ })
    if (-not $kept.Count) { $kept = $parts }
    $out = ($kept -join ' ').Trim()
    if ($out) { return $out } else { return $s }
}

function ConvertTo-PantheonLiveCodeName {
    # (2026-12-26) Any code of the log by its name in labels.json, else as words.
    param([string]$Code)
    $labels = Get-PantheonLiveLabels
    foreach ($k in $Code, ($Code -creplace '(?:Agent|Avatar)(?:PNW|MITW)?\d*$', ''), (ConvertTo-PantheonBareCode -Code $Code)) { if ($k -and $labels.ContainsKey($k)) { return $labels[$k] } }
    return (ConvertTo-PantheonReadableName -Code $Code)
}

function Get-PantheonLiveHubKey {
    # (2026-12-18, labels) The hub code the curated table gives this place name ("Natahgasa" -> PraghasaHUB3), or $null.
    # Only hub codes count (a key with "hub" in it, not the relays' shared level).
    param([string]$Name)
    if (-not $Name) { return $null }
    $labels = Get-PantheonLiveLabels
    foreach ($k in $labels.Keys) { if ($k -match '(?i)hub' -and $k -ne 'LotusHub' -and $labels[$k] -eq $Name) { return $k } }
    return $null
}

function Get-PantheonLiveHubName {
    # -KnownOnly: $null for a hub the table does not name, so the caller can use the name the game's own line gave
    # ("Natahgasa (Fornax)", "Dojo") before falling back to the code's words.
    # -Live: (2026-12-25) since the Tau war the Sanctum Anatomica writes the Necralisk's code: the level last loaded tells.
    param([string]$Location, [switch]$KnownOnly, $Live = $null, [long]$At = 0)
    if ($Location -eq 'DeimosHub' -and $Live -and $Live.Contains('level') -and $Live.level -and [string]$Live.level.path -match '/EntratiLabHub') { $Location = 'EntratiLabHub' }
    $base = $Location -replace '(?i)_HUB$', ''
    $labels = Get-PantheonLiveLabels
    foreach ($k in @($Location, $base)) { if ($k -and $labels.ContainsKey($k)) { return $labels[$k] } }
    if ($KnownOnly) { return $null }
    if (-not $base) { return $base }
    # An unknown hub: its code without the "Hub" word and number, as words.
    $words = ConvertTo-PantheonReadableName -Code ($base -replace '(?i)Hub\d*$', '')
    if ($words) { return $words } else { return (ConvertTo-PantheonReadableName -Code $base) }
}

# (s59) Portau. A card's log id: 1-52 four suits of A..K, 53-56 Jokers. Slots 1-13 are A..K.
$script:PortauRanks = @('A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K')

function ConvertTo-PantheonPortauCard {
    param($Id)
    $n = 0; if (-not [int]::TryParse([string]$Id, [ref]$n) -or $n -lt 1 -or $n -gt 56) { return $null }
    if ($n -gt 52) { return 'JK' }
    return $script:PortauRanks[($n - 1) % 13]
}

function Get-PantheonPortauPoints {
    # What a card on this empty slot scores: the nearest filled slots each side (a Joker counts): one side 2, both 4,
    # both at equal gaps 7.
    param([object[]]$Board, [int]$Slot)
    $l = -1; for ($i = $Slot - 1; $i -ge 0; $i--) { if ($Board[$i]) { $l = $i; break } }
    $r = -1; for ($i = $Slot + 1; $i -lt 13; $i++) { if ($Board[$i]) { $r = $i; break } }
    if ($l -lt 0 -and $r -lt 0) { return 0 }
    if ($l -lt 0 -or $r -lt 0) { return 2 }
    if (($Slot - $l) -eq ($r - $Slot)) { return 7 }
    return 4
}

function Get-PantheonPortauState {
    # The board ($null, 'card' or 'joker' per slot), both scores and whose turn it is, from the game's placements and
    # trades. The starting card is not in the log: Start is its slot once the screen has shown it (-1 before).
    param($Game)
    $board = New-Object object[] 13
    if ($Game.start -ge 0) { $board[$Game.start] = 'card' }
    $score = @{ me = -[int]$Game.trades.me; them = -[int]$Game.trades.them }
    foreach ($m in $Game.moves) {
        $pts = $(if ($board[$m.slot] -eq 'joker' -and $m.card -ne 'JK') { 0 } elseif ($board[$m.slot]) { 0 } else { Get-PantheonPortauPoints -Board $board -Slot $m.slot })
        $m.points = $pts
        $score[$m.who] += $pts
        $board[$m.slot] = $(if ($m.card -eq 'JK') { 'joker' } else { 'card' })
    }
    # (2026-12-25) Who acted last, a turn ended with no card (DISCARD_CARD) included.
    $last = $(if ($Game['lastWho']) { $Game['lastWho'] } elseif ($Game.moves.Count) { $Game.moves[$Game.moves.Count - 1].who } else { $null })
    $myTurn = $(if ($last) { $last -eq 'them' } else { $Game.first -eq 'me' })
    return @{ board = $board; me = $score.me; them = $score.them; myTurn = [bool]$myTurn }
}

function Add-PantheonLivePortauLine {
    param($Live, [string]$File, [string]$Text, [long]$At)
    $g = $Live.portau
    # (2026-12-25) The result screen closed: its names are not looked for any more (Update-PantheonPortauResult).
    if ($File -eq 'MatchResult') { if ($g -and -not $g.on -and $Text -eq 'Message: Out: END_GAME') { $g['resultClosed'] = $true }; return }
    if ($Text -match '^Message: (In|Out): SETTINGS$') {
        # (2026-12-25) The game before goes to the ones waiting to be kept (Pantheon.PortauGames.psm1), whether it was over
        # or left: the log comes in bursts, and a rematch can begin in the burst that ends a game.
        if ($g -and $g['steps'] -and $g['steps'].Count) {
            if ($g.on) { $g.on = $false; $g.endedAt = $At; $g.outcome = 'left' }
            if (-not $Live['portauOver']) { $Live['portauOver'] = New-Object System.Collections.ArrayList }
            [void]$Live['portauOver'].Add($g)
        }
        $Live.portau = @{ on = $true; startedAt = $At; endedAt = [long]0; first = $null; start = -1; moves = (New-Object System.Collections.ArrayList)
            trades = @{ me = 0; them = 0 }; turnTrades = 0; passes = 0; hover = @{ In = $null; Out = $null }; outcome = $null; mine = @(); theirs = @(); seenAt = [long]0; advice = @(); turnHand = $null; lastKey = $null; adviceFor = $null
            placed = 0; screenFilled = 0; wasMyTurn = $false; screenBoard = $null; screenTurn = $null; landingAt = [long]0; panelScore = $null; tableAt = [long]0
            steps = (New-Object System.Collections.ArrayList); looks = (New-Object System.Collections.ArrayList); tips = (New-Object System.Collections.ArrayList)   # (2026-12-25) the game move by move, for its replay
            # (2026-12-25) A game against The House starts from its stake's screen (TauBetting.lua), one against a player from
            # the table itself (TauPoker.lua, In or Out): 5 of 5 each. The log never names the player: 'opponent' comes from
            # the result screen (Update-PantheonPortauResult).
            house = ($File -eq 'TauBetting'); opponent = $null }
        return
    }
    if (-not $g -or -not $g.on) { return }
    if ($File -eq 'NonDiegeticUI' -and $Text -match 'FORCE_END_GAME') { $g.on = $false; $g.endedAt = $At; $g.outcome = 'left'; return }
    if ($Text -match 'your turn is first') { if (-not $g.moves.Count) { $g.first = 'me' }; return }
    $m = [regex]::Match($Text, '^Message: (?<dir>In|Out): (?<what>OPPONENT_CARD_HOVER card: (?<card>\d+) slot: (?<slot>\d+)|PLAY_CARD|EXCHANGE_CARD|DISCARD_CARD)')
    if (-not $m.Success) { return }
    $dir = $m.Groups['dir'].Value; $who = $(if ($dir -eq 'Out') { 'me' } else { 'them' })
    if ($m.Groups['card'].Success) { $g.hover[$dir] = @{ card = $m.Groups['card'].Value; slot = [int]$m.Groups['slot'].Value }; return }
    if ($m.Groups['what'].Value -eq 'EXCHANGE_CARD') { [void]$g.steps.Add(@{ at = $At; who = $who; do = 'trade' }); $g.trades[$who]++; if ($who -eq 'me') { $g.turnTrades++ }; return }
    # 'Trade all & end turn' (DISCARD_CARD): a turn with no card placed. Uncounted, it put the turn out by one
    # (House game 8 of 2026-12-11: the hand and the turn were read wrong after it).
    if ($m.Groups['what'].Value -eq 'DISCARD_CARD') { [void]$g.steps.Add(@{ at = $At; who = $who; do = 'turnin' }); $g.passes++; $g['lastWho'] = $who; $g.hover[$dir] = $null; $g.turnTrades = 0; return }
    $h = $g.hover[$dir]; $g['lastWho'] = $who
    if (-not $g.moves.Count -and -not $g.first) { $g.first = $who }
    $card = $(if ($h) { ConvertTo-PantheonPortauCard $h.card } else { $null })
    $named = $card -and $h.slot -ge 1 -and $h.slot -le 13
    if ($named) { [void]$g.moves.Add(@{ who = $who; card = $card; slot = $h.slot - 1; at = $At; points = 0 }) }
    [void]$g.steps.Add(@{ at = $At; who = $who; do = 'play'; card = $(if ($named) { $card } else { $null }); slot = $(if ($named) { $h.slot - 1 } else { -1 }); suit = $(if ($named -and [int]$h.card -le 52) { [int][Math]::Floor(([int]$h.card - 1) / 13) } else { -1 }) })   # suit: 0 to 3 in the log's own order of its ids, -1 for a Joker
    $g.hover[$dir] = $null
    $g.turnTrades = 0
}

function Close-PantheonLivePortau {
    param($Live, [long]$At)
    $g = $Live.portau
    if (-not $g -or -not $g.on) { return }
    $g.on = $false; $g.endedAt = $At
    # (2026-12-25) The first card not seen on the screen: a game that was played out fills all 13 slots, so it lies on the
    # one slot no card was put on. Without it the scores were a little off, and the winner could be wrong.
    if ($g.start -lt 0) {
        $bare = @(0..12 | Where-Object { @($g.moves | ForEach-Object { $_.slot }) -notcontains $_ })
        if ($bare.Count -eq 1) { $g.start = $bare[0] }
    }
    $s = Get-PantheonPortauState -Game $g
    $g.outcome = $(if ($s.me -gt $s.them) { 'won' } elseif ($s.me -lt $s.them) { 'lost' } else { 'tie' })
    $note = $(if ($g.start -lt 0) { ' (from the log; the first card unseen)' } else { '' })
    Add-PantheonLiveEvent -Live $Live -At $At -Kind 'portau' -Text ("Portau: $($g.outcome) $($s.me)-$($s.them)$note")
}

function Get-PantheonLiveLineWords {
    # (2026-12-26, memory) Every word without which Get-PantheonLiveLineRule has nothing to say of a line: the log watcher
    # looks for them itself (Pantheon.LiveKeys::First) and asks only for a line that holds one.
    return , [string[]]($script:LiveKeys + $script:LiveLineOther)
}

function Get-PantheonLiveLineRule {
    # (2026-12-12, the owner's EE.log watcher) What the live reader does with one line: the name of the rule or special
    # case that takes it ('mode:ssTornado', 'agent', ...), 'miss:<rule>' when a rule's key is in the line but its pattern
    # does not match (a line shape the rule does not know), or $null when nothing takes it. Mirrors Add-PantheonLiveLines.
    param([string]$Line)
    if (-not $Line) { return $null }
    # The rules come first (the special cases below do not stop them).
    $k = -1; $miss = $null
    if ($script:LiveKeyFinder -and -not $script:LiveKeysInPs) { $k = $script:LiveKeyFinder::First($Line, $script:LiveKeys) }
    else { for ($i = 0; $i -lt $script:LiveKeys.Length; $i++) { if ($Line.Contains($script:LiveKeys[$i])) { $k = $i; break } } }
    if ($k -ge 0) {
        $rule = $script:LiveRules[$k]
        $nm = $(if ($rule.Contains('what')) { "$($rule.name):$($rule.what)" } else { $rule.name })
        if ([regex]::IsMatch($Line, $rule.rx)) { return $nm }
        $miss = "miss:$nm"
    }
    for ($i = 0; $i -lt $script:LiveLineOther.Length; $i++) { if ($Line.Contains($script:LiveLineOther[$i])) { return $script:LiveLineOtherIs[$i] } }
    return $miss
}

function Complete-PantheonLiveRounds {
    # (2026-12-26) The real end of a mission with reward rounds: what was told as a round (or not at all, after an earlier
    # round's outcome) was the end. The last result, at most -Within ms old, says how it went. Told once.
    param($Live, $A, [long]$At, [int]$Within)
    if (-not $A -or $A.kind -ne 'mission' -or $A['endTold'] -or -not $A['rewardRound']) { return }
    $lr = $A['lastResult']
    if (-not $lr -or ($At - [long]$lr.at) -gt $Within) { return }
    # The "Rewards given" of the same moment says nothing more.
    for ($i = $Live.events.Count - 1; $i -ge 0 -and $i -ge $Live.events.Count - 5; $i--) { if ($Live.events[$i].text -eq 'Rewards given' -and ($At - [long]$Live.events[$i].at) -le 2000) { $Live.events.RemoveAt($i); break } }
    $A['endTold'] = $true; $A.outcome = $(if ($lr.res -eq 'Succeeded') { 'succeeded' } else { 'failed' })
    Add-PantheonLiveEvent -Live $Live -At $At -Kind 'result' -Text "Mission $($A.outcome)"
}

function Complete-PantheonLiveResult {
    # The end of match told (or, in an endless mission, a reward round): see the 'result' rule, which holds it first.
    param($Live, $a, [long]$at, [string]$Res)
    if ($a -and $a.kind -eq 'mission') { $a['lastResult'] = @{ res = $Res; at = $at } }   # (2026-12-26) for the end of an endless mission: 'score'
    # (2026-12-13, the owner's solo Hell-Scrub) After a reward round has set the outcome, the success at extraction
    # is still told as the end.
    if ($a -and $a.kind -eq 'mission' -and (-not $a.outcome -or ($a['extracting'] -and $a['rewardRound'] -and -not $a['endTold']))) {
        # Endless missions write this at each rotation too: it is the outcome so far; the mission ends at MISSION_SCORE.
        $a.outcome = $(if ($Res -eq 'Succeeded') { 'succeeded' } else { 'failed' })
        # An Assassination won is its boss beaten, also where the log has no line for it (the twins, 2026-12-25).
        if ($Res -eq 'Succeeded' -and [string]$a['missionType'] -eq 'MT_ASSASSINATION' -and $a.Contains('assassinBoss')) { $a['assassinBoss']['done'] = $true }
        # An endless mission's clock has started: this is a reward round, not the end (it read 'Mission succeeded'
        # in the middle of the owner's cascade, 2026-12-11).
        # (2026-12-13, the owner's Arbitration) A Defense with waves under way is a reward round too.
        $endless = $a.objective.clockAt -or ($a.objective.mode -eq 'defense' -and $a.objective.wave) -or ($a.objective.mode -eq 'legacyte' -and $a.objective.detail.caught)
        # (2026-12-26) The last round's rewards are written the same way and may be the end: 'score' tells (see there).
        # A success after the squad voted to leave is the end, not a reward round.
        if ($a.Contains('vote') -and $a.vote -and $a.vote['result'] -eq 'leave') { $endless = $false }
        if ($a['extracting'] -or $a['saving']) { $endless = $false }
        if ($endless -and $a.outcome -eq 'succeeded') { $a['rewardRound'] = $true; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Rewards given' }
        else { $a['endTold'] = $true; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'result' -Text "Mission $($a.outcome)" }
    }
}

function Add-PantheonLiveCaveLine {
    # (2026-12-16, plan 47, asked: "Yes, build seen days") The Duviri Cave's offers as the game writes them when the star
    # chart or Duviri rolls them: "<path> generated as an owned|unowned Cave selection for category: <c>" for each of
    # the 13, then the roll's "Duviri Seed: <n>" (a cached roll writes its seed alone). Each seed seen is put in
    # cave.found as { at, seed, picks: [{ path, category, owned }] } for the helper to keep (Save-PantheonDuviriSeen):
    # the Spiral Forecast marks the days whose offers the game showed, and where they differed from the forecast.
    param($Live, [string]$Line)
    if (-not $Live.ContainsKey('cave')) { $Live['cave'] = @{ picks = New-Object System.Collections.ArrayList; found = New-Object System.Collections.ArrayList } }
    $cv = $Live['cave']
    if ($Line.Contains('RollDuviriOffers - Generating') -or $Line.Contains('RollDuviriOffers - Using')) { $cv.picks.Clear(); return }
    $pm = [regex]::Match($Line, ': (?<p>/Lotus/\S+) generated as an (?<o>owned|unowned) Cave selection for category: (?<c>\d+)')
    if ($pm.Success) {
        if ($cv.picks.Count -lt 20) { [void]$cv.picks.Add([ordered]@{ path = $pm.Groups['p'].Value; category = [int]$pm.Groups['c'].Value; owned = ($pm.Groups['o'].Value -eq 'owned') }) }
        return
    }
    $sm = [regex]::Match($Line, '^\D{0,3}\s*(?<t>\d+\.\d+)\s.*Duviri Seed: (?<s>\d+)')
    if (-not $sm.Success) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]$sm.Groups['t'].Value)
    if ($at) { [void]$cv.found.Add([ordered]@{ at = $at; seed = $sm.Groups['s'].Value; picks = @($cv.picks) }) }
    $cv.picks = New-Object System.Collections.ArrayList
    while ($cv.found.Count -gt 100) { $cv.found.RemoveAt(0) }
}

function Add-PantheonLiveFusionLine {
    # (2026-12-25, asked: "track when I rank up mods") A mod ranked up: the game asks "Applying this fusion will cost:", the
    # Endo and the credits on lines of their own with no time, up to the one with "leftItem=", then writes the answer:
    # SendResult(4) is yes (5 of 5 seen; a no has not been seen, so any other answer, or another question, is none). No line
    # names the mod or its rank. Each one goes into $Live['fusions'] { at, endo, credits } for Save-PantheonFusions.
    param($Live, [string]$Line)
    $ask = $Live['fusionAsk']
    if ($Line.Contains('CreateOkCancel(')) {
        $Live.Remove('fusionAsk')
        if (-not $Line.Contains('Applying this fusion will cost')) { return }
        $ask = @{ open = $true; endo = [long]0; credits = [long]0 }; $Live['fusionAsk'] = $ask
    }
    if (-not $ask) { return }
    if ($ask.open) {
        foreach ($p in @('endo', '<FUSION_POINTS>\s*(\d[\d,]{0,11})'), @('credits', '<CREDITS>\s*(\d[\d,]{0,14})')) {
            $n = [regex]::Match($Line, $p[1]); if ($n.Success) { $ask[$p[0]] = [long]($n.Groups[1].Value -replace ',', '') }
        }
        if ($Line.Contains('leftItem=')) { $ask.open = $false }
        return
    }
    $m = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s.*Dialog::SendResult\((\w+)\)')
    if (-not $m.Success) { return }
    $Live.Remove('fusionAsk')
    if ($m.Groups[2].Value -ne '4' -or $ask.endo -lt 1) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture))
    if (-not $at) { return }
    if (-not $Live['fusions']) { $Live['fusions'] = New-Object System.Collections.ArrayList }
    [void]$Live['fusions'].Add([ordered]@{ at = [long]$at; endo = $ask.endo; credits = $ask.credits })
    while ($Live['fusions'].Count -gt 500) { $Live['fusions'].RemoveAt(0) }
    $n0 = { param([long]$V) $V.ToString('N0', [Globalization.CultureInfo]::InvariantCulture) }
    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fusion' -Text ('Ranked up a mod: ' + (& $n0 $ask.endo) + ' Endo, ' + (& $n0 $ask.credits) + ' credits')
}

function Add-PantheonLiveVoiceLine {
    # (2026-12-27) A dialogue line named by the log. Kept on the mission for its radio log (Add-PantheonLiveRadioLine), and, for the
    # learning of dialogue lines, as { id; at; toldAt; started } in $Live['voiceLines'], a list that only a build which learns the lines makes. "Received Transmission: <path>/<code>" comes in missions, once for each
    # line, up to 10 s late or with no voice at all; "Updated pulled nextQueued" comes as the line begins (started).
    param($Live, [string]$Line)
    $started = $Line.Contains('Updated pulled nextQueued')
    if (-not $started -and -not $Line.Contains('Received Transmission: ')) { return }
    $m = $(if ($started) { [regex]::Match($Line, 'nextQueued: /Lotus/(?:\S*/)?(?<id>[A-Za-z][A-Za-z0-9_]{2,90})\s*$') } else { [regex]::Match($Line, 'Received Transmission: (?:\S*/)?(?<id>[A-Za-z][A-Za-z0-9_]{2,90})\s*$') })
    $s = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s')
    if (-not $m.Success -or -not $s.Success) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($s.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture))
    if (-not $at) { return }
    Add-PantheonLiveRadioLine -Live $Live -Id $m.Groups['id'].Value -At ([long]$at) -Started $started
    if ($null -eq $Live['voiceLines']) { return }
    [void]$Live['voiceLines'].Add(@{ id = $m.Groups['id'].Value; at = [long]$at; toldAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); started = $started })
    while ($Live['voiceLines'].Count -gt 60) { $Live['voiceLines'].RemoveAt(0) }
}

$script:LiveRadioMax = 400       # the lines kept of one mission
$script:LiveRadioJoinMs = 12000   # "Received" and "nextQueued" of one line are at most some 10 s apart
function Add-PantheonLiveRadioLine {
    # (2026-12-28, the owner: a dialogue log for each mission) One radio line of the mission being played, into its 'radio' list:
    # { id; at; heard }. The log names most lines twice, once as received and once as the voice begins: that is one line,
    # at the time its voice began (heard). The same line several times within 3 s ("a heavy enemy is near") is one too. Pantheon.Radio.psm1 gives them words. Hubs and the ship are left out.
    param($Live, [string]$Id, [long]$At, [bool]$Started)
    $a = $Live.activity
    # (the last word often comes a moment after the end)
    if (-not $a -or $a.kind -ne 'mission' -or ($a.state -eq 'ended' -and -not ($a.endedAt -and $At -ge [long]$a.endedAt -and $At - [long]$a.endedAt -le 8000))) { return }
    if (-not $a.Contains('radio')) { $a['radio'] = New-Object System.Collections.ArrayList }
    $list = $a['radio']
    for ($i = $list.Count - 1; $i -ge 0 -and $i -ge $list.Count - 12; $i--) {
        $l = $list[$i]
        if ($l.id -ceq $Id -and [math]::Abs($At - [long]$l.at) -le $(if ($l.heard -ne $Started) { $script:LiveRadioJoinMs } else { 3000 })) {
            if ($Started) { $l.at = $At; $l.heard = $true; while ($i + 1 -lt $list.Count -and [long]$list[$i + 1].at -le $At) { $list[$i] = $list[$i + 1]; $i++; $list[$i] = $l } }   # (kept in the order they were said)
            return
        }
    }
    if ($list.Count -ge $script:LiveRadioMax) { return }
    [void]$list.Add(@{ id = $Id; at = $At; heard = $Started })
}

function Add-PantheonLivePressLine {
    # (2026-12-27) A console pressed in a Fornax Spy vault, for the learning of its sound: { at; what } into $Live['pressLines'], a list
    # that only a build which learns it makes. "CipherAction::DoPostAction for <console>": exact in time, but written up to many
    # seconds late. What: the last part of a path of the game's own; anything else could be a player's name and is left out.
    param($Live, [string]$Line)
    $m = [regex]::Match($Line, '^[^\d\s]{0,3}\s*(?<t>\d+\.\d+)\s.*CipherAction::DoPostAction for\s*(?<w>/Lotus/\S+)?')
    if (-not $m.Success) { return }
    $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($m.Groups['t'].Value, [Globalization.CultureInfo]::InvariantCulture))
    if (-not $at) { return }
    $what = [regex]::Match($m.Groups['w'].Value, '[A-Za-z0-9_]{1,60}$').Value
    [void]$Live['pressLines'].Add(@{ at = [long]$at; what = $what })
    while ($Live['pressLines'].Count -gt 40) { $Live['pressLines'].RemoveAt(0) }
}

function Add-PantheonLiveLines {
    # Feeds whole lines to the live state. Lines are "<seconds> <Category> [<Level>]: <text>".
    # (2026-12-19, the look waits) -NoTrades: the trades are made after the last slice (Update-PantheonLiveFile).
    param($Live, [string[]]$Lines, [switch]$NoTrades)
    # (2026-12-23, the lead) A line that throws is named for Update-PantheonLiveFile (the very string, so it is found in
    # its slice even when another line has the same text), which skips it and feeds the rest. A trap costs nothing
    # until one throws.
    trap { $Live['badLine'] = $line; break }
    $line = $null
    $keyFinder = $(if ($script:LiveKeysInPs) { $null } else { $script:LiveKeyFinder })
    $press = $null -ne $Live['pressLines']
    foreach ($line in $Lines) {
        if (-not $line) { continue }
        if ($line.Contains('ransmission')) { Add-PantheonLiveVoiceLine -Live $Live -Line $line }
        if ($press -and $line.Contains('CipherAction::DoPostAction')) { Add-PantheonLivePressLine -Live $Live -Line $line }
        if ($line.Contains('/DynamicRandomEncounterHint')) { Add-PantheonLiveWokeLine -Live $Live -Line $line }
        if ($line.Contains('"jobStages":[')) { Add-PantheonLiveOpenJobPlan -Live $Live -Line $line }
        if ($line.Contains('Cave selection') -or $line.Contains('Duviri Seed: ') -or $line.Contains('RollDuviriOffers - ')) { Add-PantheonLiveCaveLine -Live $Live -Line $line }
        if ($line.Contains('Applying this fusion') -or ($Live['fusionAsk'] -and ($Live['fusionAsk'].open -or $line.Contains('Dialog::')))) { Add-PantheonLiveFusionLine -Live $Live -Line $line }
        # (s59) Trade and shop lines are kept for Update-PantheonLiveTrades. A trade's question runs over several
        # lines (what is given, then what is got) up to "leftItem=" (", title= leftItem=" on the owner's log, 2026-12-12).
        if ($Live.tradeOpen -or $line.Contains(' trade') -or $line.Contains('Purchase') -or $line.Contains('want to give') -or $line.Contains('GiftSuccess') -or $line.Contains('Conversation option') -or $line.Contains('Vendor.swf') -or $line.Contains('GenericVendor.lua: DBG') -or $line.Contains('ItemBrowsing.lua: DBG') -or $line.Contains('EventVendor.lua: Queuing') -or $line.Contains('VoidTrader.lua: Queuing') -or $line.Contains('DialogWithCards') -or $line.Contains('TreasureBoxReveal') -or $line.Contains('Manifest) starting') -or ($line.Contains('Starting dialogue ') -and $line.Contains('Vendor'))) {   # (2026-12-23) a vendor named only by its dialogue ("Starting dialogue HelamekVendor")
            [void]$Live.tradeText.AppendLine($line); $Live.tradeDirty = $true
            if ($line.Contains('accept this trade')) { $Live.tradeOpen = -not $line.Contains('leftItem=') }
            elseif ($Live.tradeOpen -and $line.Contains('leftItem=')) { $Live.tradeOpen = $false }
        }
        if ($line.Contains('OnAgentCreated /Npc/')) {
            $ag = $Live.activity
            if ($ag -and $ag.kind -eq 'mission') {
                # A lettered type keeps its letter ("TscEsoptrolystAgentD" is "TscEsoptrolystD": each letter is another Hokra brother).
                $am = [regex]::Match($line, 'OnAgentCreated /Npc/(?<k>[A-Za-z_][A-Za-z0-9_]*?)(?:Agent(?<v>[A-Z])?)?\d*\s')
                if ($am.Success) {
                    $kk = $am.Groups['k'].Value + $am.Groups['v'].Value; $ag.enemies[$kk] = [int]$ag.enemies[$kk] + 1; $ag.lastKind = $kk
                    $popM = [regex]::Match($line, ' Live (?<l>\d+) Spawned (?<s>\d+) .*?AllyLive (?<al>\d+)')
                    $popTm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(?<t>\d+\.\d+)\s')
                    # (2026-12-27) A Demolyst has Disruption in its kind (so has an enemy of 1999's Defense: only in a Disruption).
                    if ([string]$ag.missionType -eq 'MT_ARTIFACT' -and $kk.Contains('Disruption') -and $popTm.Success -and $Live.logStartMs) { Add-PantheonLiveMapEvent -Live $Live -At ([long]($Live.logStartMs + [math]::Round([double]$popTm.Groups['t'].Value * 1000))) -Kind 'boss' -Text 'A Demolyst is out' }
                    if ($popM.Success -and $ag.Contains('pop')) { Add-PantheonLiveKillMade -Activity $ag -Type $kk -Ignored ($line.Contains(' Ignored Ticking ')) }
                    if ($popM.Success -and $popTm.Success -and $ag.Contains('pop')) {
                        # (the time worked out here, not by ConvertTo-PantheonLiveMs: a call for every enemy made)
                        $popAt = $(if ($Live.logStartMs) { [long]($Live.logStartMs + [math]::Round([double]$popTm.Groups['t'].Value * 1000)) } else { [long]0 })
                        if ($popAt -and $ag.Contains('pausedAt') -and $ag['pausedAt'] -and $popAt - [long]$ag['pausedAt'] -gt $script:LivePauseSlackMs) {
                            if ($ag['pauseLeftAt']) { Close-PantheonLivePause -Activity $ag -At ([long]$ag['pauseLeftAt']) } else { Close-PantheonLivePause -Activity $ag -Drop }
                        }
                        Add-PantheonLivePopulation -Activity $ag -At $popAt -LiveCount ([int]$popM.Groups['l'].Value) -Spawned ([int]$popM.Groups['s'].Value) -Allies ([int]$popM.Groups['al'].Value)
                    }
                    if ($ag.nextSpawn) {
                        $ns = $ag.nextSpawn; $ag.nextSpawn = $null
                        if (-not $ag.enemyInfo.ContainsKey($kk)) { $ag.enemyInfo[$kk] = @{ name = $ns.name; eximus = 0; levelMin = $ns.level; levelMax = $ns.level } }
                        $gi = $ag.enemyInfo[$kk]
                        if ($ns.eximus) { $gi.eximus++ }
                        if ($ns.level -lt $gi.levelMin) { $gi.levelMin = $ns.level }; if ($ns.level -gt $gi.levelMax) { $gi.levelMax = $ns.level }
                    }
                }
            }
        }
        # (plan 62, the owner's "Accept proposal" of 2026-12-18) In the Simulacrum the game names each enemy type it loads
        # ("Queueing enemy resource load for: /Lotus/Types/Enemies/..."): kept once each, for Hephaestus's hit check to offer.
        if ($line.Contains('Queueing enemy resource load for: /Lotus/Types/Enemies/')) {
            $sa = $Live.activity
            if ($sa -and $sa.kind -eq 'hub' -and $sa.name -eq 'Simulacrum') {
                $qm = [regex]::Match($line, 'Queueing enemy resource load for:\s*(?<p>/Lotus/Types/Enemies/[A-Za-z0-9_/]{3,200})')
                if ($qm.Success) {
                    if (-not $sa.Contains('simEnemies')) { $sa['simEnemies'] = New-Object System.Collections.ArrayList }
                    $qp = $qm.Groups['p'].Value
                    if ($sa['simEnemies'].Count -lt 200 -and -not @($sa['simEnemies'] | Where-Object { $_.path -eq $qp }).Count) {
                        $qat = [long]0; $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if ($sm.Success) { $qat = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)) }
                        [void]$sa['simEnemies'].Add(@{ path = $qp; at = $qat })
                    }
                }
            }
        }
        if ($Live.activity -and $Live.activity.Contains('framesByPlayer')) {
            if ($line.Contains('Starting load for ')) { $lm = [regex]::Match($line, 'Sys \[Info\]: Starting load for (?<who>\S+)\s*$'); if ($lm.Success) { $Live['joinLoading'] = $lm.Groups['who'].Value } }
            elseif ($line.Contains('Load complete for ')) { $Live['joinLoading'] = $null }
            elseif ($Live['joinLoading'] -and $line.Contains('Spot-loading /Lotus/Powersuits/')) {
                $pm = [regex]::Match($line, 'Spot-loading /Lotus/Powersuits/(?<k>[A-Za-z]+)/\k<k>Passive\.lua')
                $jw = ([string]$Live['joinLoading'] -replace '[\uE000-\uF8FF]', '').Trim()
                if ($pm.Success -and $jw -and -not $Live.activity.framesByPlayer.ContainsKey($jw)) { $Live.activity.framesByPlayer[$jw] = $pm.Groups['k'].Value }
            }
        }
        if ($line.Contains(' - changing anim controller to ') -and $Live.activity) {
            $fm = [regex]::Match($line, '(?<av>TennoAvatar\d+) - changing anim controller to (?<k>\w+?)AnimController\b')
            if ($fm.Success -and $fm.Groups['k'].Value -ne 'Tenno' -and $Live.activity.Contains('frames')) { $Live.activity.frames[$fm.Groups['av'].Value] = $fm.Groups['k'].Value }
        }
        if ($line.Contains(' has new player: ')) {
            # (2026-12-28) The body the player is in now, the Operator's too: a teleport can move the one left behind.
            $bm = [regex]::Match($line, ' (?<av>\w+Avatar\d+) with ID \d+ \[[^\]]*\] has new player: (?<who>\S+)')
            if ($bm.Success -and $Live.self -and ($bm.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim() -ceq ([string]$Live.self -replace '[\uE000-\uF8FF]', '').Trim()) { $Live['bodyNow'] = $bm.Groups['av'].Value }
            $am = [regex]::Match($line, '(?<av>TennoAvatar\d+) with ID \d+ \[[^\]]*\] has new player: (?<who>\S+)')
            if ($am.Success) { if (-not $Live.Contains('bodies')) { $Live['bodies'] = @{} }; $Live['bodies'][$am.Groups['av'].Value] = ($am.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim() }
            if ($am.Success -and $Live.activity -and $Live.activity.kind -eq 'mission') {
                # (2026-12-25) A client's log has no revive penalty line: a player who was down and has a new Warframe is back.
                # (2026-12-28) The same Warframe as before is only the way back from the Operator: "Revive completed" tells.
                # A Warframe of two bodies (Sirius and Orion) changes its number at will: down, it is back only after a death.
                $rw = $Live['bodies'][$am.Groups['av'].Value]; $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s')
                $old = ([string]$Live.activity.avatars[$am.Groups['av'].Value] -replace '[\uE000-\uF8FF]', '').Trim()
                $twoBodies = $Live.activity.Contains('frames') -and @($Live.activity.frames.Keys | Where-Object { $Live.activity.frames[$_] -match 'Orion' -and (Get-PantheonLiveBodyPlayer -Live $Live -Body $_) -ceq $rw }).Count
                $dead = @($Live.activity.downs | Where-Object { $_.what -eq 'player' -and $_.who -eq $rw -and $_.how -eq 'killed' -and -not $_.revivedAt }).Count
                if ($sm.Success -and $old -cne $rw -and (-not $twoBodies -or $dead) -and @($Live.activity.downs | Where-Object { $_.what -eq 'player' -and $_.who -eq $rw -and -not $_.revivedAt }).Count) {
                    Complete-PantheonLiveRespawn -Live $Live -A $Live.activity -Who $rw -At (ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)))
                }
            }
            if ($am.Success -and $Live.activity) { $Live.activity.avatars[$am.Groups['av'].Value] = $am.Groups['who'].Value }
            # (2026-12-13, the owner joined a Racket as a client) Only the host writes CreatePlayerForClient: a client's squad
            # is the players its mission makes Warframes for (TennoAvatar, not the hub's TennoAvatarHubTown). Those already
            # there when the mission is joined come together in its first 20 s and are not announced.
            $ga = $Live.activity
            if ($am.Success -and $ga.kind -eq 'mission' -and $am.Groups['av'].Value -match '^TennoAvatar\d+$') {
                $who = ($am.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                if ($who -and -not ($ga.players -contains $who)) {
                    [void]$ga.players.Add($who); $ga.squad = $ga.players.Count
                    $pat = [long]0; $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if ($sm.Success) { $pat = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)) }
                    if ($ga.players.Count -gt 1 -and $pat -and $ga.startedAt -and ($pat - [long]$ga.startedAt) -gt 20000) { Add-PantheonLiveEvent -Live $Live -At $pat -Kind 'squad' -Text "$who joined" }
                }
            }
            # (2026-12-18, the play watch: a joined squad of four told as three) The host's Warframe comes a moment before the
            # line that starts a joined mission, while the place is still the ship: kept, and counted when the mission starts
            # (Use-PantheonLiveClientInfo).
            elseif ($am.Success -and $am.Groups['av'].Value -match '^TennoAvatar\d+$' -and -not ($ga -and $ga.kind -eq 'mission')) {
                $who = ($am.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                $pat = [long]0; $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if ($sm.Success) { $pat = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)) }
                if ($who -and $pat) { $pv = @(@($(if ($Live.Contains('preAvatars')) { $Live['preAvatars'] } else { @() })) + @(@{ who = $who; at = $pat })); $Live['preAvatars'] = @($pv | Select-Object -Last 8) }
            }
        }
        # (2026-12-12) An Acolyte's real name and level: the spawn line's level is the mission's ("Spawning Stalker, Max
        # Enemy Level: 137"), but when it hurts something of the player's the game names it with its own level ("Maggot was
        # killed by 1,000 / 7,471 damage from a level 147 Misery using a EtherScytheWeapon"): the latest boss not yet killed
        # takes both.
        # (2026-12-13, the owner's Disruption: Malice killed in 11 s, before it hurt anything, was told only as "Acolyte")
        # The Acolyte's body names it when it is made: "OnAgentCreated /Npc/HeavyAcolyteAgent169" (Control is Torment, seen
        # with its hits; the others by the game's own names for them).
        if ($line.Contains('OnAgentCreated /Npc/') -and $line.Contains('AcolyteAgent')) {
            $ag = $Live.activity
            $am = [regex]::Match($line, 'OnAgentCreated /Npc/(?<t>Striker|Heavy|Rogue|AreaCaster|Control|Duellist)AcolyteAgent')
            if ($ag -and $am.Success) {
                # The body comes a moment before 'spawned persistent enemy': named as the Hokra brothers' bark is.
                $pat = [long]0; $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if ($sm.Success) { $pat = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)) }
                $ag.lastBark = @{ name = $script:LiveAcolyteNames[$am.Groups['t'].Value]; at = $pat }
            }
        }
        # (2026-12-13, the owner: no boss ring on a Steel Path bounty) A bounty's name never says THE STEEL PATH; its
        # MissionInfo carries the Steel Path's level aura.
        # (2026-12-18, the play watch) A squad joined as a client: its MissionInfo, aura included, comes before the line
        # that starts the mission, while the place is still the ship. Kept with the client's MissionInfo and given to the
        # mission when it starts (Use-PantheonLiveClientInfo); it had been read as a normal Silica on the Steel Path.
        if ($line.Contains('DirectorMods/HardModeLevelAura')) {
            if (Test-PantheonLiveHubStartInfo -Live $Live -A $Live.activity -At $at) { $Live.clientInfo['sp'] = $true }   # (2026-12-18) a hub start's, see 'plainsInfo'
            elseif ($Live.activity -and $Live.activity.kind -eq 'mission') { $Live.activity.steelPath = $true }
            elseif ($Live.Contains('clientInfo') -and $Live.clientInfo -and ($at - [long]$Live.clientInfo.at) -le 120000) { $Live.clientInfo['sp'] = $true }
        }
        if ($line.Contains(' from a level ')) {
            $ag = $Live.activity
            $am = [regex]::Match($line, ' from a level (?<lv>\d+) (?<who>Angst|Malice|Mania|Misery|Torment|Violence) using ')
            if ($ag -and $am.Success -and $ag.bosses.Count) {
                $b = $null; for ($i = $ag.bosses.Count - 1; $i -ge 0; $i--) { if (-not $ag.bosses[$i].killedAt) { $b = $ag.bosses[$i]; break } }
                if ($b -and $b.name -in @('Acolyte', $am.Groups['who'].Value)) { $b.name = $am.Groups['who'].Value; $b.level = [int]$am.Groups['lv'].Value }
            }
        }
        elseif ($line.Contains('WaveDefend.lua: Next spawn')) {
            $ag = $Live.activity
            $nm = [regex]::Match($line, 'Next spawn \([^)]*\): L(?<lv>\d+) (?<nm>.+?)(?<ex> EXIMUS)?\s*$')
            if ($ag -and $ag.kind -eq 'mission' -and $nm.Success) {
                $ag.nextSpawn = @{ name = $nm.Groups['nm'].Value; level = [int]$nm.Groups['lv'].Value; eximus = $nm.Groups['ex'].Success }
                # (2026-12-16) The eximus the wave has queued (a queued enemy that could not be placed is tried again, so
                # it can be counted more than once).
                if ($nm.Groups['ex'].Success -and $ag.objective.Contains('waveEximusQueued')) { $ag.objective['waveEximusQueued'] = [int]$ag.objective['waveEximusQueued'] + 1 }
            }
        }
        $pa = $Live.activity
        if ($pa -and $pa['pendingResult']) {
            $pr = $pa['pendingResult']
            # A real end: the inventory committed, or the level going away (a level loaded, the town's rules, the game ended, an abort).
            if ($line.Contains('EndOfMatch.lua: DbUpdateComplete')) { $pa['saving'] = $true }
            if ($pa['saving'] -or $line.Contains('CommitInventoryChangesToDB') -or $line.Contains('EOM missionLocationUnlocked') -or $line.Contains('finished loading resources') -or $line.Contains('Init town game rules') -or $line.Contains('to SS_ENDED') -or $line.Contains('TopMenu.lua: Abort') -or $line.Contains('FrameworkCmd::OpenLevel') -or $line.Contains('ExtractionTimer.lua')) { $pa['pendingResult'] = $null; Complete-PantheonLiveResult -Live $Live -a $pa -at $pr.at -Res $pr.res }
            elseif ($line.Contains('EndOfMatch.lua: DBG: HudVis 0')) { $pa['pendingResult'] = $null }
            else {
                $ps = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s')
                if ($ps.Success -and (ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($ps.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture))) -ge $pr.at + 8000) { $pa['pendingResult'] = $null; Complete-PantheonLiveResult -Live $Live -a $pa -at $pr.at -Res $pr.res }
            }
        }
        try {
        if ($null -ne $Live['pickupLines'] -and $line.Contains('eward tier ')) { Set-PantheonLivePopupTier -Live $Live -Line $line }
        if ($Live['consolePosAt']) { Add-PantheonLiveConsolePlace -Live $Live -Line $line }
        $rule = $null
        if ($keyFinder) { $k = $keyFinder::First($line, $script:LiveKeys); if ($k -ge 0) { $key = $script:LiveKeys[$k]; $rule = $script:LiveRules[$k] } }
        else { $k = 0; foreach ($key in $script:LiveKeys) { if ($line.Contains($key)) { $rule = $script:LiveRules[$k]; break }; $k++ } }
        if (-not $rule) { continue }
        $m = [regex]::Match($line, $rule.rx)
        if (-not $m.Success) { continue }
        # (2026-12-14) A line the game wrote over another can start with a stray mark ("!5034.623 Script [Info]: ..."): up to
        # three are skipped. A line with no time at all takes the last line's time, not the log's start (a kill "after -5014 s").
        $sec = $(if ($Live.Contains('lastSec')) { [double]$Live['lastSec'] } else { 0.0 }); $sm = [regex]::Match($line, '^[^\d\s]{0,3}\s*(\d+\.\d+)\s'); if ($sm.Success) { $sec = [double]::Parse($sm.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture); $Live['lastSec'] = $sec }
        $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds $sec
        if ($at) { $Live.lastLineMs = $at }
        $a = $Live.activity
        switch ($rule.name) {
            'start' {
                # A new game session: the log starts again.
                $utc = $m.Groups['utc'].Value -replace '\s+', ' '
                $dt = [DateTime]::MinValue
                if ([DateTime]::TryParseExact($utc, 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal, [ref]$dt)) {
                    $Live.logStartMs = [long]([DateTimeOffset]::new($dt, [TimeSpan]::Zero).ToUnixTimeMilliseconds() - [math]::Round($sec * 1000))
                }
                foreach ($gone in 'bodies', 'petOwners', 'petDied', 'fusionAsk') { $Live.Remove($gone) }
                $Live.activity = $null; $Live.previous = $null; $Live.screen = $null; $Live.pendingRelics.Clear(); $Live.pomAt = [long]0; $Live.pomLeftAt = [long]0
                [void]$Live.tradeText.Clear(); $Live.tradeOpen = $false; $Live.tradeDirty = $false; $Live.trades = @(); $Live.purchases = @()
                Add-PantheonLiveEvent -Live $Live -At $Live.logStartMs -Kind 'game' -Text 'The game started'
            }
            'build' { $Live.build = $m.Groups['build'].Value }
            'missionName' {
                # (2026-12-15) one space between words: a node named with a space at its end in the game's data
                # ("Coral ") comes out as "Coral  (Perita)"
                $name = (ConvertTo-PantheonLiveMissionName -Name $m.Groups['name'].Value) -replace '\s{2,}', ' '
                # (2026-12-18, Wave B: "World-Seeder Oasis" was shown as a mission for 9 s) A hub chosen on the star chart
                # writes "Confirm sector <hub>_HUB" a few seconds before its "Mission name" line, and its level loads after
                # it: the hub starts here, loading, and its "for mission MT_PVP" line makes it a stay (see 'sync').
                $hs = $(if ($Live.Contains('sector')) { $Live['sector'] } else { $null })
                if ($hs -and $hs.name -match '^(?<n>\w+)_HUB$' -and ($at - [long]$hs.at) -lt 60000 -and $m.Groups['name'].Value -notmatch '\bRelay \(') {
                    $hn = $Matches['n']
                    $hubName = Get-PantheonLiveHubName -Location $hn -KnownOnly
                    if (-not $hubName) { $hubName = $name }
                    $act = Start-PantheonLiveActivity -Live $Live -Kind 'hub' -Name $hubName -At $at
                    $act.node = $hn; $act.state = 'loading'
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'mission' -Text ($(if ($name -match '^Dojo\b') { 'Heading to the Dojo' } else { "Heading to $name" }))
                    break
                }
                # (2026-12-18, labels: Natahgasa showed as a mission loading for 5 s) A hub reached with no "Confirm sector"
                # line before its "Mission name" (Natahgasa from another Fornax hub): a place the curated table names as a
                # hub is a hub trip from here, so nothing that starts with a mission fires. Its arrival lines find it.
                $hk = Get-PantheonLiveHubKey -Name (($name -replace '\s*-\s*THE STEEL PATH$', '') -replace '\s*\([^()]*\)\s*$', '')
                if ($hk -and $name -notmatch '\bRelay \(') {
                    $act = Start-PantheonLiveActivity -Live $Live -Kind 'hub' -Name (Get-PantheonLiveHubName -Location $hk) -At $at
                    $act.node = $hk; $act.state = 'loading'
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'mission' -Text ($(if ($name -match '^Dojo\b') { 'Heading to the Dojo' } else { "Heading to $name" }))
                    break
                }
                # (2026-12-28, a second bounty taken out on the Plains) An open world named again while the player is in it: the
                # same stay goes on, no level loads. (Its next bounty comes with its own "Starting job" line.)
                # (Taken in its town it has the town's name, out there the land's.)
                $place = { param([string]$Of) $p = ($Of -replace '\s+[-(].*$', '').Trim(); if ($script:LiveTownOf[$p]) { $script:LiveTownOf[$p] } else { $p } }
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $a.Contains('openJob') -and $a['openJob'] -and (& $place $a.name) -eq (& $place $name)) { break }
                $fromNode = $(if ($a -and $a.kind -eq 'hub') { [string]$a.node } else { $null })
                $act = Start-PantheonLiveActivity -Live $Live -Kind 'mission' -Name $name -At $at
                $act.fromNode = $fromNode
                $act.steelPath = $name -match 'STEEL PATH'
                $act.fissure = $name -match 'Fissure'
                foreach ($r in $Live.pendingRelics) { [void]$act.relics.Add($r); $act.fissure = $true }
                $Live.pendingRelics.Clear()
                # (2026-12-13) A relay is a hub the star chart sends you to, not a mission.
                $sec = $(if ($Live.Contains('sector')) { $Live['sector'] } else { $null })
                $toHub = $sec -and $sec.name -match '_HUB$' -and ($at - $sec.at) -lt 60000
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'mission' -Text $(if ($name -match '^Dojo\b') { 'Heading to the Dojo' } elseif ($name -match '\bRelay \(' -or $toHub) { "Heading to $name" } else { "Mission chosen: $name" })
            }
            'squadReset' {
                # (2026-12-18, the EE.log watcher) A mission picked at a hub's board shows as loading from its "Mission name"
                # line. Left there (the pick cleared, none of its levels loaded), the player never went: the hub stay goes on.
                # The squad's pick is also cleared at every mission's end; only a pick still loading is undone.
                $p = $Live.previous
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'loading' -and $a.Contains('fromNode') -and $a['fromNode'] -and
                    $p -and $p.kind -eq 'hub' -and [string]$p.node -eq [string]$a['fromNode'] -and -not ($a.Contains('levels') -and $a['levels'].Count)) {
                    $Live.activity = $p; $Live.previous = $null; $p.state = 'playing'; $p.endedAt = [long]0
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'hub' -Text "Back in $($p.name): $($a.name) was not started"
                }
            }
            'sync' {
                $mt = $m.Groups['mt'].Value; $loc = $m.Groups['loc'].Value
                if (-not $loc) {
                    # (2026-12-13, the owner at Simaris's) The Simulacrum: an Assassination with no location, entered from a
                    # relay's Sanctuary without a "Mission name" line. A place to try builds, not a mission.
                    if (-not $a -or $a.kind -ne 'hub' -or $a.name -ne 'Simulacrum') {
                        $act = Start-PantheonLiveActivity -Live $Live -Kind 'hub' -Name 'Simulacrum' -At $at
                        $act.node = 'Simulacrum'; $act.state = 'playing'
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'hub' -Text 'In the Simulacrum'
                    }
                }
                elseif ($mt -eq 'MT_PVP') {
                    # Every hub writes "for mission MT_PVP" when the game sets it up (parser 17): a hub stay.
                    # (2026-12-13, the owner's bounties) A loadout changed during a mission's countdown re-syncs the hub the
                    # mission was chosen in ("LoadOutRedux.lua: OnSaveLoadOutCompleteCommon", then this line): the mission
                    # still loads, it is not a return to the hub.
                    if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'loading' -and $a.Contains('fromNode') -and $a['fromNode'] -and $a['fromNode'] -eq $loc) { break }
                    $levelSeq = $(if ($Live.Contains('level') -and $Live.level) { [int]$Live.level.seq } else { 0 })
                    # (2026-12-15) The hub its loading line already made a hub stay ('hostLoading'): it has arrived.
                    if ($a -and $a.kind -eq 'hub' -and $a.state -eq 'loading' -and [string]$a.node -eq $loc) {
                        $a.state = 'playing'; $a['hubLevel'] = $levelSeq
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'hub' -Text ('In ' + $(if ($a.name -eq 'Dojo') { 'the Dojo' } else { $a.name }))
                        break
                    }
                    # (2026-12-27) The same line a second time: the same stay, however much later. The game writes it again with each
                    # change of loadout or companion; a real return has loaded a level.
                    if ($a -and $a.kind -eq 'hub' -and $a.state -eq 'playing' -and [string]$a.node -eq $loc -and ($at -le [long]$a.startedAt + 10000 -or [int]$a['hubLevel'] -eq $levelSeq)) { break }
                    $hub = Get-PantheonLiveHubName -Location $loc -KnownOnly -Live $Live -At $at
                    # (2026-12-12, the EE.log watcher) A hub without a name of ours keeps the name its "Mission name" line
                    # gave ("Dojo"); a clan dojo's location is the clan's id. (2026-12-18, labels) Else its code as words.
                    if (-not $hub) {
                        if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'loading' -and $a.name -and $a.name -ne $loc) { $hub = $a.name }
                        elseif ($loc -match '^[0-9a-f]{24}$') { $hub = 'Dojo' }
                        else { $hub = Get-PantheonLiveHubName -Location $loc }
                    }
                    $act = Start-PantheonLiveActivity -Live $Live -Kind 'hub' -Name $hub -At $at
                    $act.node = $loc; $act.state = 'playing'; $act['hubLevel'] = $levelSeq
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'hub' -Text ('In ' + $(if ($hub -eq 'Dojo') { 'the Dojo' } else { $hub }))
                } else {
                    # (2026-12-18, the play watch) The level loaded again in a host migration: the same mission goes on (its
                    # name, fissure, counts, and the trail's and recorder's mission), not a new one named by its node.
                    $mig = $(if ($Live.Contains('migrating')) { $Live['migrating'] } else { $null })
                    if ($mig -and ($at - [long]$mig) -lt 120000 -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $a.missionType -eq $mt) {
                        if (-not $a.node) { $a.node = $loc }
                        break
                    }
                    # (2026-12-18, Wave B) A drive is never picked at a board: one that starts while a mission picked in its
                    # hub is still loading is a drive from that hub, the pick left (the saved records' reader does the same).
                    $dropPick = $mt -eq 'MT_HIGHWAY' -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'loading' -and $a.Contains('fromNode') -and $a['fromNode'] -and $Live.previous -and $Live.previous.kind -eq 'hub'
                    if ($dropPick) { $a = $Live.previous }
                    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'loading') {
                        # (2026-12-13, the owner's Ringway drive) A highway leg driven on from a hub has no "Mission name"
                        # line: it is named from the hub it leaves.
                        $nm = $(if ($mt -eq 'MT_HIGHWAY' -and $a -and $a.kind -eq 'hub' -and $a.name) { "Highway from $($a.name)" } elseif ($script:LivePlaceNames.ContainsKey($loc)) { $script:LivePlaceNames[$loc] } elseif ($script:LiveNodeNames.ContainsKey($loc)) { $script:LiveNodeNames[$loc] } else { $loc })
                        # (2026-12-23) An Archimedea chain's next mission is named as the chain, not by its node.
                        $cq = $(if ($Live.Contains('conquestNext') -and $Live['conquestNext'] -and ($at - [long]$Live['conquestNext'].at) -le 120000) { $Live['conquestNext'] } else { $null })
                        if ($cq) { $nm = $script:LiveConquestNames[$cq.kind] }
                        $a = Start-PantheonLiveActivity -Live $Live -Kind 'mission' -Name $nm -At $at
                        if ($cq) { $a['conquest'] = $cq; $Live['conquestNext'] = $null }
                    }
                    $a.missionType = $mt; if ($loc -ne 'CrewShipGenericTunnel' -or -not $a.node) { $a.node = $loc }; $a.state = 'playing'; $a.startedAt = $at
                    if ($Live['spawnedAt'] -and ($at - [long]$Live['spawnedAt']) -lt 5000) { $a['spawnedAt'] = [long]$Live['spawnedAt']; $a['gameAt'] = $a['spawnedAt'] }
                    $Live['spawnedAt'] = $null
                    Use-PantheonLiveClientInfo -Live $Live -A $a -At $at
                    # (2026-12-18, the owner: a Nightwalk is "Not Steel Path") The road between two Fornax hubs walked with
                    # Laika, no combat, is a kind of its own: the game names it " - THE STEEL PATH" when the star chart is on
                    # the Steel Path, but it has no level aura and its enemies' levels are a normal mission's. Not Steel
                    # Path, and named without those words.
                    if ($mt -eq 'MT_NIGHT_WALK') { $a['nightwalk'] = $true; $a.steelPath = $false; $a.name = ([string]$a.name -replace ' - THE STEEL PATH$', '') }
                    $a.objective.mode = Get-PantheonLiveObjectiveMode -MissionType $mt
                    # (2026-12-13, the owner) A highway leg between hubs is a drive, not a mission: told as the Ringway.
                    $started = $(if ($mt -eq 'MT_HIGHWAY' -and ([string]$a.name).StartsWith('Highway from ')) { 'On the Ringway from ' + ([string]$a.name).Substring(13) } else { "Mission started: $($a.name)" })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'mission' -Text $started
                }
            }
            'player' {
                # One line per player the mission (or hub) makes a body for; the squad is how many names were seen.
                if ($a) {
                    $who = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()   # the game adds a platform symbol (a private-use character) after the name
                    if ($who -and $m.Groups['id'].Success) { $a.ids[$m.Groups['id'].Value] = $who }
                    if ($who -and -not ($a.players -contains $who)) {
                        [void]$a.players.Add($who); $a.squad = $a.players.Count
                        if ($a.kind -eq 'mission' -and $a.players.Count -gt 1) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$who joined" }
                    }
                }
            }
            'vote' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.vote -or $a.vote.closed) { $a.vote = @{ at = $at; choices = [ordered]@{}; result = $null; closed = $false; hostOn = $false }; $a.votes = [int]$a.votes + 1 }
                    $id = $m.Groups['id'].Value; $who = $(if ($a.ids.ContainsKey($id)) { $a.ids[$id] } else { "Player $id" })
                    $me = ([string]$Live.self -replace '[\uE000-\uF8FF]', '').Trim()
                    if ($me -and $who -eq $me) { $who = 'You' }
                    $stay = $m.Groups['v'].Value -eq '1'
                    $was = $(if ($a.vote.choices.Contains($who)) { $a.vote.choices[$who] } else { $null })
                    $a.vote.choices[$who] = $stay
                    if (-not $stay -and $was -ne $false -and $who -ne 'You') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$who votes to leave" -Notify }
                    elseif ($stay -and $was -eq $false -and $who -ne 'You') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$who changed to stay" }
                }
            }
            # 'Host wants to continue!' (with the '!') ends a stop where the host goes on and others leave: no 'Everyone' line follows.
            'voteHost' {
                if ($a -and $a.vote -and -not $a.vote.closed -and $m.Groups['force'].Success) {
                    $a.vote.hostOn = $true; $a.vote.closed = $true; $a.vote.result = 'continue'
                    $going = @($a.vote.choices.Keys | Where-Object { -not $a.vote.choices[$_] -and $_ -ne 'You' })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $(if ($going.Count) { 'You go on; ' + ($going -join ', ') + ' ' + $(if ($going.Count -eq 1) { 'leaves' } else { 'leave' }) } else { 'You go on' })
                }
            }
            'voteResult' {
                if ($a -and $a.vote -and -not $a.vote.closed) {
                    $a.vote.closed = $true; $a.vote.result = $(if ($m.Groups['w'].Value -eq 'cancel') { 'leave' } else { 'continue' })
                    $going = @($a.vote.choices.Keys | Where-Object { -not $a.vote.choices[$_] -and $_ -ne 'You' })
                    $text = $(if ($a.vote.result -eq 'leave') { 'The squad votes to leave: extracting' } elseif ($a.vote.hostOn -and $going.Count) { 'You go on; ' + ($going -join ', ') + ' leave' + $(if ($going.Count -eq 1) { 's' } else { '' }) } else { 'The squad votes to go on' })
                    if ($a.vote.result -eq 'leave') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $text -Notify } else { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $text }
                }
            }
            'syndicateTag' {
                if ($a -and $a.kind -eq 'mission') {
                    $a.syndicate = @{ name = (ConvertTo-PantheonSyndicateName $m.Groups['s'].Value); bonus = $null; rank = $null }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "A $($a.syndicate.name) mission"
                }
            }
            'syndicateXP' { if ($a -and $a.Contains('syndicate') -and $a.syndicate) { $a.syndicate.bonus = [int]$m.Groups['n'].Value } }
            'faction' {
                if (Test-PantheonLiveHubStartInfo -Live $Live -A $a -At $at) { $Live.clientInfo.faction = $m.Groups['f'].Value }   # (2026-12-18) a hub start's, see 'plainsInfo'
                elseif ($a -and $a.kind -eq 'mission') {
                    $a.faction = ConvertTo-PantheonLiveFactionName -Code $m.Groups['f'].Value
                }
            }
            'eliteGear' {
                if ($rule.what -eq 'boost') {
                    if (-not $Live.Contains('eliteDraft') -or -not $Live.eliteDraft -or ($at - [long]$Live.eliteDraft.at) -gt 5000) { $Live['eliteDraft'] = @{ at = $at; sets = New-Object System.Collections.ArrayList } }
                    $Live.eliteDraft.at = $at
                    $fk = [regex]::Match($m.Groups['s'].Value, '^/Lotus/Powersuits/(?<k>\w+)/').Groups['k'].Value
                    $frame = $(if ($fk -and $script:LiveFrameNames.ContainsKey($fk)) { $script:LiveFrameNames[$fk] } else { ConvertTo-PantheonLiveWords -Code $fk })
                    $weps = @(@($m.Groups['w'].Value -split ',\s*') | Where-Object { $_ } | ForEach-Object { $p = $_.Trim(); $(if ($script:LiveWeaponNames.ContainsKey($p)) { $script:LiveWeaponNames[$p] } else { ConvertTo-PantheonLiveWords -Code (($p -split '/')[-1] -creplace 'Weapon$', '') }) })
                    [void]$Live.eliteDraft.sets.Add(@{ frame = $frame; weapons = $weps })
                    break
                }
                if (-not $Live.Contains('eliteDraft') -or -not $Live.eliteDraft -or ($at - [long]$Live.eliteDraft.at) -gt 5000 -or -not $Live.eliteDraft.sets.Count) { break }
                $sets = @($Live.eliteDraft.sets); $Live['eliteDraft'] = $null
                $arb = $sets[-1]; $arb['node'] = "$($m.Groups['n'].Value.Trim()) ($($m.Groups['p'].Value.Trim()))"
                $arch = $(if ($sets.Count -gt 1) { $sets[-2] } else { $null })
                $key = "$($arb.node)|$($arb.frame)|$($arb.weapons -join ',')|$(if ($arch) { "$($arch.frame)|$($arch.weapons -join ',')" })"
                if ($Live.Contains('elite') -and $Live.elite -and $Live.elite.key -eq $key) { break }
                # (2026-12-23) The game writes both sets at every level it loads; each is told when it changes, on its own
                # (the Arbitration's changes every hour, the Archon Hunt's every week).
                $archKey = $(if ($arch) { "$($arch.frame)|$($arch.weapons -join ',')" } else { '' })
                $arbSame = $Live.Contains('elite') -and $Live.elite -and $Live.elite.key.StartsWith("$($arb.node)|$($arb.frame)|$($arb.weapons -join ',')|")
                $lastArch = $(if ($Live.Contains('elite') -and $Live.elite -and $Live.elite['archKey']) { [string]$Live.elite['archKey'] } else { '' })
                $archSame = $archKey -and $archKey -eq $lastArch
                $Live['elite'] = @{ key = $key; at = $at; arbitration = $arb; archon = $arch; archKey = $(if ($archKey) { $archKey } else { $lastArch }) }
                if (-not $arbSame) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'extra' -Text ("Arbitration bonus gear, $($arb.node): " + (@(@($arb.frame) + @($arb.weapons) | Where-Object { $_ }) -join ', ')) }
                if ($arch -and -not $archSame) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'extra' -Text ('Archon Hunt bonus gear: ' + (@(@($arch.frame) + @($arch.weapons) | Where-Object { $_ }) -join ', ')) }
            }
            'icebindStep' {
                if (-not $a -or $a.kind -ne 'mission') { break }
                switch ($rule.what) {
                    'event' {
                        $st = $m.Groups['s'].Value
                        if ($st -eq 'WAITING') { break }
                        $key = $m.Groups['k'].Value + '|' + $st
                        if (-not $a.Contains('icebindSeen') -or -not $a.icebindSeen) { $a['icebindSeen'] = @{} }
                        if ($a.icebindSeen.ContainsKey($key)) { break }
                        $a.icebindSeen[$key] = $at
                        $words = @{ START = 'started'; RUNNING = 'running'; HACKED = 'hacked'; KEYS_DROPPED = 'keys dropped'; UNLOCKED = 'unlocked'; COMPLETED = 'completed'; CLEARED = 'cleared'; FAILED = 'failed' }
                        $sw = $(if ($words.ContainsKey($st)) { $words[$st] } else { ($st -replace '_', ' ').ToLower() })
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ((ConvertTo-PantheonLiveWords -Code $m.Groups['k'].Value) + ': ' + $sw)
                    }
                    'phase' {
                        $st = 'run|' + $m.Groups['s'].Value
                        if (-not $a.Contains('icebindSeen') -or -not $a.icebindSeen) { $a['icebindSeen'] = @{} }
                        if ($a.icebindSeen.ContainsKey($st)) { break }
                        $a.icebindSeen[$st] = $at
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text @{ FINALE = 'Icebind: the finale'; GET_TREASURE = 'Icebind: get the treasure'; COMPLETED = 'Icebind: completed' }[$m.Groups['s'].Value] -Notify
                    }
                    'treasure' {
                        if ($a.Contains('treasureAt') -and $a.treasureAt) { break }
                        $a['treasureAt'] = $at
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Entered the treasure room' -Notify
                    }
                    'reward' {
                        # (2026-12-16, review) The reward screen is a screen in every mission: kept as the screen rule keeps
                        # it (this rule takes the line first).
                        $Live.screen = @{ name = 'SurvivalReward'; at = $at }
                        if ($a.screens.ContainsKey('SurvivalReward')) { $a.screens['SurvivalReward']++ } else { $a.screens['SurvivalReward'] = 1 }
                        Add-PantheonLiveRewardPopup -Live $Live -At $at
                        if (-not ($a.Contains('icebind') -and $a.icebind)) { break }
                        $a['rewardScreens'] = 1 + $(if ($a.Contains('rewardScreens')) { [int]$a.rewardScreens } else { 0 })
                        # Every 30 s to a minute in a run: one line, counted (folded while they come within 2 minutes).
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Reward screen' -Fold 'Reward screen'
                    }
                }
            }
            'blessing' {
                if (-not $Live.Contains('blessings') -or -not $Live.blessings) { $Live['blessings'] = @{} }
                $Live.blessings[$m.Groups['t'].Value] = $at
            }
            'clientInfo' {
                if (-not $Live.Contains('clientInfo') -or -not $Live.clientInfo -or ($at - [long]$Live.clientInfo.at) -gt 120000) { $Live['clientInfo'] = @{ at = $at; faction = $null; min = $null; max = $null; kp = $null; meta = $null; mt = $null } }
                $ci = $Live.clientInfo
                switch ($rule.what) { 'mt' { $ci['mt'] = $m.Groups['mt'].Value } 'kp' { $ci['kp'] = $m.Groups['t'].Value } 'meta' { $ci['meta'] = $m.Groups['j'].Value } 'faction' { $ci.faction = $m.Groups['f'].Value } 'min' { $ci.min = [int]$m.Groups['n'].Value } 'max' { $ci.max = [int]$m.Groups['n'].Value } }
            }
            'enemySpec' {
                # (2026-12-25, the owner: "It's a crossfire, and crossfire includes like fighting both factions, Grenier and
                # Corpus, at the same time") No line has the word: the settings name a second kind of enemy, and one of the
                # two is Grineer, the other Corpus. (A second kind of the same faction is no Crossfire.)
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('specs')) { $a['specs'] = @{} }
                    $a['specs'][$m.Groups['x'].Value] = $m.Groups['f'].Value.ToLowerInvariant()
                    $two = @($a['specs'].Values | Sort-Object -Unique) -join ' '
                    if ($two -eq 'corpus grineer' -and -not $a.Contains('crossfire')) {
                        $a['crossfire'] = $true; $a.faction = 'Grineer and Corpus'
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Crossfire: Grineer and Corpus fight each other and you'
                    }
                }
                # (normalise A) The spec's word to the shared vocabulary's faction (Corrupted is FC_OROKIN, Murmur FC_MITW);
                # a word it does not know (Anarch) in words of its own.
                if ($a -and $a.kind -eq 'mission' -and -not ($a.Contains('faction') -and $a.faction)) {
                    $fw = $m.Groups['f'].Value; $fc = [string](ConvertTo-PantheonVocabCode faction $fw)
                    $a.faction = $(if ($fc) { [string](Get-PantheonVocabName faction $fc) } else { (Get-Culture).TextInfo.ToTitleCase($fw.ToLowerInvariant()) })
                }
            }
            'clientJob' {
                if ($a -and $a.kind -eq 'mission') {
                    # (2026-12-25) A line without "job" before its levels, and one with none (20 of 20 on the kept logs)
                    if ($m.Groups['hi'].Success -and -not ($a.Contains('enemyLevels') -and $a.enemyLevels)) { $a.enemyLevels = @{ min = [int]$m.Groups['lo'].Value; max = [int]$m.Groups['hi'].Value } }
                    if ($m.Groups['rest'].Value -match 'CamperHeistOrbFight') { Add-PantheonLiveProfitTaker -Live $Live -A $a -At $at }
                }
            }
            'conquestInfo' {
                # (2026-12-23) An Archimedea chain's next mission: its MissionInfo follows (faction, levels: kept as a hub
                # start's are), and its sync line starts it named as the chain (see 'sync').
                $kind = $(if ($m.Groups['k'].Value -eq 'Lab') { 'CT_LAB' } else { 'CT_HEX' })
                $Live['conquestNext'] = @{ at = $at; kind = $kind; chain = (Read-PantheonLiveConquestChain -Json $m.Groups['j'].Value); loaded = New-Object System.Collections.ArrayList }
                $Live['clientInfo'] = @{ at = $at; faction = $null; min = $null; max = $null; kp = $null; meta = $null; mt = $null; host = $true; conquest = $true }
            }
            'conquestLoadLevel' {
                if ($a -and $a.kind -eq 'mission' -and -not ($a.Contains('conquest') -and $a['conquest']) -and ($at - [long]$a.startedAt) -le 30000) {
                    $ch = Read-PantheonLiveConquestChain -Json $m.Groups['j'].Value
                    if ($ch) { $a['conquest'] = @{ at = $at; kind = $ch.type; chain = $ch; loaded = New-Object System.Collections.ArrayList } }
                    if ($ch -and $a.Contains('archimedea') -and $a['archimedea']) { Set-PantheonLiveArchimedea -A $a -Kind $a['archimedea'].kind -N $a['archimedea'].n }   # its place came first
                }
            }
            'conquestCondition' {
                $cq = $(if ($Live.Contains('conquestNext') -and $Live['conquestNext'] -and ($at - [long]$Live['conquestNext'].at) -le 120000) { $Live['conquestNext'] } elseif ($a -and $a.kind -eq 'mission' -and $a.Contains('conquest') -and $a['conquest']) { $a['conquest'] } else { $null })
                if ($cq) { [void]$cq.loaded.Add($m.Groups['c'].Value) }
            }
            'conquestCount' {
                if ($a -and $a.kind -eq 'mission') { Set-PantheonLiveArchimedea -A $a -Kind $(if ($m.Groups['k'].Value -eq 'Lab') { 'CT_LAB' } else { 'CT_HEX' }) -N ([int]$m.Groups['n'].Value + 1) }
            }
            'plainsInfo' {
                # (2026-12-18, Wave B: the Ringway's drives had no Steel Path, faction or levels live) A job or drive started
                # in a hub writes its settings after its level has loaded and before its "for mission" line, while the
                # place is still the hub: kept as a client's MissionInfo is, and given to it when it starts. A block written
                # again during the run (at each reward stop) goes to the mission itself, as a host's always did.
                if (-not ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing')) { $Live['clientInfo'] = @{ at = $at; faction = $null; min = $null; max = $null; kp = $null; meta = $null; mt = $null; host = $true } }
            }
            # (2026-12-26) Not on a mission that has ended: it stays the current one until the next is named, and these lines
            # are the next one's (its node and levels were kept as the ended mission's).
            'railjackInfo' { if ($a -and $a.kind -eq 'mission' -and $a.state -ne 'ended') { $a.node = $m.Groups['node'].Value } }
            'minEnemyLevel' {
                if (Test-PantheonLiveHubStartInfo -Live $Live -A $a -At $at) { $Live.clientInfo.min = [int]$m.Groups['n'].Value }
                elseif ($a -and $a.kind -eq 'mission' -and $a.state -ne 'ended') { $a.enemyLevels = @{ min = [int]$m.Groups['n'].Value; max = [int]$m.Groups['n'].Value } }
            }
            'maxEnemyLevel' {
                if (Test-PantheonLiveHubStartInfo -Live $Live -A $a -At $at) { $Live.clientInfo.max = [int]$m.Groups['n'].Value }
                elseif ($a -and $a.kind -eq 'mission' -and $a.state -ne 'ended' -and $a.Contains('enemyLevels') -and $a.enemyLevels) { $a.enemyLevels.max = [int]$m.Groups['n'].Value }
            }
            'syndicateTitle' { if ($a -and $a.Contains('syndicate') -and $a.syndicate) { $a.syndicate.rank = [int]$m.Groups['r'].Value } }
            'standing' {
                if ($a -and $a.kind -eq 'mission') {
                    $n = [long]$m.Groups['n'].Value
                    # (2026-12-13) A Ringway leg gives none: "Standing so far: 0" is not told.
                    if ($n -ne $a.standing -and ($n -gt 0 -or $a.standing)) { $a.standing = $n; $a.standingAt = $at; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ('Standing so far: ' + $n.ToString('N0', [Globalization.CultureInfo]::InvariantCulture)) }
                }
            }
            'result' {
                # (2026-12-13, the owner: pressing P shows the mission's progress) The game opens its end-of-match screen as a
                # preview too, with the same 'Mission Succeeded' and 'GiveMissionRewards. success=true'. So it is held: a real end
                # commits the inventory at once ('CommitInventoryChangesToDB', 'EOM missionLocationUnlocked'); a preview just
                # closes ('EndOfMatch.lua: DBG: HudVis 0') and play goes on. Neither within 8 s: told anyway (Add-PantheonLiveLines).
                if ($a -and $a.kind -eq 'mission') {
                    if ($a['pendingResult']) { $pr0 = $a['pendingResult']; $a['pendingResult'] = $null; Complete-PantheonLiveResult -Live $Live -a $a -at $pr0.at -Res $pr0.res }
                    $a['pendingResult'] = @{ res = $m.Groups['res'].Value; at = [long]$at }
                }
            }
            'extracting' { if ($a -and $a.kind -eq 'mission') { $a['extracting'] = $true; if (-not $a['extractAt']) { $a['extractAt'] = [long]$at } } }
            'filmEnd' { if ($a -and $a.kind -eq 'mission' -and $a['spawnedAt'] -and $a['gameAt'] -and ($at - [long]$a['gameAt']) -le 16000) { $a['spawnedAt'] = [long]$at } }
            'layerIn' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and (-not $a['extractAt'] -or $a['extractPos'])) {
                    $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
                    if ($pos.Count -eq 3) { Add-PantheonLivePlace -Activity $a -At $at -Pos $pos -Near }
                    $out = $m.Groups['n'].Value -eq '0' -and $pos.Count -eq 3
                    $a['extractAt'] = $(if ($out) { [long]$at } else { $null }); $a['extractPos'] = $(if ($out) { $pos } else { $null })
                }
            }
            # The first one only: a host migration writes it again. One written just before the line that starts the
            # mission waits for it ('sync').
            'spawned' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing') { if (-not $a['spawnedAt']) { $a['spawnedAt'] = [long]$at; $a['gameAt'] = [long]$at } }
                else { $Live['spawnedAt'] = [long]$at }
            }
            'spy' {
                if ($a -and $a.kind -eq 'mission') {
                    $t = $m.Groups['t'].Value
                    if (-not $a.Contains('spy')) { $a['spy'] = @{ vault = $null; tier = $null; total = 0; cracked = 0; failed = 0 } }
                    $sp = $a['spy']
                    if (-not $sp.Contains('alarm')) { $sp['alarm'] = @{} }
                    # (2026-12-13, the owner's wrong code) An alarm: the data must be taken before its timer runs out. The
                    # countdown and the timer stopping by the hack say nothing more.
                    if ($t -match '^Vault (\d+) alarm triggered') { $sp['alarm'][[int]$Matches[1]] = $true; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ('Vault ' + [string][char](64 + [int]$Matches[1]) + ' alarm! Get the data before the timer runs out') -Notify }
                    # (2026-12-26, twice in the owner's Fornax Spies, 30 s after the alarm) The timer ran out: the vault's data is lost.
                    elseif ($t -match '^Vault (\d+) alarm timer ran out') {
                        if (-not $sp.Contains('ranOut')) { $sp['ranOut'] = @{} }
                        if (-not $sp['ranOut'][[int]$Matches[1]]) { $sp['ranOut'][[int]$Matches[1]] = [long]$at; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ('Vault ' + [string][char](64 + [int]$Matches[1]) + ' lost: the alarm timer ran out') -Notify }
                    }
                    elseif ($t -match '^Vault (\d+) (countdown starting|alarm timer interrupted)') { }
                    elseif ($t -match '^Vault (\d+) data console hacked(?: at (\d+))?') {
                        $sp.vault = [int]$Matches[1]; $sp.tier = $null
                        if (-not $sp.Contains('data')) { $sp['data'] = @{} }
                        $sp['data'][$sp.vault] = @{ at = [long]$at; who = $(if ($a.Contains('hackedBy') -and [math]::Abs($at - [long]$a['hackedBy'].at) -le 1000) { $a['hackedBy'].who } else { '' }) }
                        if ($Matches[2] -and $sp['alarm'][$sp.vault]) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ('Vault ' + [string][char](64 + $sp.vault) + ': data taken with ' + $Matches[2] + ' s left') }
                    }
                    elseif ($t -match '^Popup reward tier (\d+)') {
                        # (2026-12-15, a Stropha's Spy joined as a client: "The screen capture doesn't go away when I finish a
                        # vault as a client") A client's log has no "Vault Status" line; the reward popup comes after each
                        # vault (tiers 0, 1, 2) for host and client alike, not saying which: counted, and told for a
                        # client only (a host's "Vault Status" follows it and is told).
                        $sp.tier = [int]$Matches[1]; $sp['popups'] = [int]$sp['popups'] + 1
                        # ("when all three vaults are done the overlay should turn off for sure") A Fornax Spy has three.
                        if ([int]$sp['popups'] -ge 3) { $sp['allDone'] = $true }
                        if ($a.Contains('client') -and $a['client'] -and -not $sp['statusSeen']) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Vault done (reward tier $($sp.tier))" -Notify }
                    }
                    elseif ($t -match '^Vault Status: (\d+) total, (\d+) cracked, (\d+) failed') {
                        $was = $sp.cracked; $wasF = $sp.failed; $sp['statusSeen'] = $true
                        $sp.total = [int]$Matches[1]; $sp.cracked = [int]$Matches[2]; $sp.failed = [int]$Matches[3]
                        if ($sp.total -gt 0 -and ($sp.cracked + $sp.failed) -ge $sp.total) { $sp['allDone'] = $true }
                        $v = $(if ($sp.vault) { ' ' + [string][char](64 + $sp.vault) } else { '' })
                        $tail = " ($($sp.cracked) of $($sp.total)" + $(if ($sp.failed) { ", $($sp.failed) failed" } else { '' }) + ')'
                        if ($sp.cracked -gt $was) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ("Vault$v cracked" + $(if ($sp.vault -and $sp['alarm'][$sp.vault]) { ' after the alarm' } else { ' undetected' }) + $tail) -Notify }   # (2026-12-14, the owner's Casino run) The game's "reward tier" is only the vault's place (0, 1, 2): not told.
                        elseif ($sp.failed -gt $wasF -and -not ($sp.Contains('ranOut') -and @($sp['ranOut'].Values | Where-Object { [math]::Abs($at - $_) -le 15000 }).Count)) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Vault$v failed$tail" -Notify }
                        # (the hack that took the data, just before)
                        if ($sp.cracked -gt $was -and $a.Contains('hackedBy') -and [math]::Abs($at - [long]$a['hackedBy'].at) -le 3000) { Set-PantheonLiveMapField -Live $Live -At $at -Starts "Vault$v cracked" -Fields @{ who = $a['hackedBy'].who } }
                        $sp.vault = $null; $a['codePress'] = 0
                    }
                    elseif ($t -match '^Mission complete, extraction marked') { $sp['allDone'] = $true; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'All vaults done: extract' -Notify }
                }
            }
            'jester' {
                if ($a -and $a.kind -eq 'mission') {
                    if ($rule.what -eq 'weapon') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'pickup' -Text "Jester weapon: $($m.Groups['n'].Value) shots" }
                    elseif ($m.Groups['k'].Value -match '^(?<b>\w+)Buff$') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'pickup' -Text ('Jester buff: ' + ($Matches['b'] -creplace '([a-z])([A-Z])', '$1 $2')) }
                }
            }
            # In a hub or a mission alike (2026-12-14: the owner's second one was in Elder Rustgarden).
            # A bare mystery name (no clue number: "Dialogue: Boolean Manifold", logged as an accusation is made) says which
            # mystery the next WRONG CULPRIT is for.
            'questItem' { if (-not $m.Groups['n'].Value) { $Live['mysteryAt'] = @{ key = $m.Groups['hub'].Value; at = $at } } else {
                $ck = $m.Groups['hub'].Value; $my = $script:LiveFornaxMysteries[$ck]
                if (Merge-PantheonLiveClues -Live $Live -Found @{ $ck = @([int]$m.Groups['n'].Value) }) { $Live.cluesDirty = $true }
                $got = @($Live.clues[$ck]).Count
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'gear' -Text "Clue found: $($my.name) ($($my.hub)), $got of $($my.size)$(if ($got -ge $my.size) { ': all found' })" -Notify
            } }
            'gear' {
                if ($a -and $a.kind -eq 'mission') {
                    switch ($rule.what) {
                        'airSupport' { if ($m.Groups['k'].Value -like 'SupportIncoming*') { $a['airSupport'] = 1 + [int]$a['airSupport']; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'gear' -Text "Air Support called ($($a['airSupport']) this mission)" } }
                        'airFind' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'gear' -Text "Air Support: $($m.Groups['k'].Value) found $($m.Groups['n'].Value) rare pickup$(if ($m.Groups['n'].Value -ne '1') { 's' })" }
                        'crewmate' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'gear' -Text 'A crewmate joined you' -Fold 'A crewmate joined you' }
                        'crewCall' { if ($m.Groups['k'].Value -eq 'NearDeath') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'down' -Text 'Your crewmate is nearly down' -Notify } }
                    }
                }
            }
            'coreBroken' {
                if ($a) {
                    $b = $null; for ($i = $a.bosses.Count - 1; $i -ge 0; $i--) { if (-not $a.bosses[$i].killedAt) { $b = $a.bosses[$i]; break } }
                    $who = $(if ($b) { $b.name } else { 'The Hokra brother' })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$who's sword spin broken: core shattered"
                }
            }
            'aborted' { if ($a -and $a.kind -eq 'mission' -and -not $a.outcome) { $a.outcome = 'abandoned' } }
            'ship' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -ne 'ended') {
                    $a.state = 'ended'; $a.endedAt = $at
                    if ($a.outcome -eq 'abandoned' -or -not $a['endTold']) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'result' -Text $(if ($a.outcome -eq 'abandoned') { 'Mission abandoned' } else { 'Mission over' }) }
                }
                if (-not $a -or $a.kind -ne 'hub' -or $a.name -ne 'Your ship') {
                    $act = Start-PantheonLiveActivity -Live $Live -Kind 'hub' -Name 'Your ship' -At $at
                    $act.node = 'PlayerShip'; $act.state = 'playing'
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'hub' -Text 'On your ship'
                }
            }
            'saved' { Complete-PantheonLiveRounds -Live $Live -A $a -At $at -Within 5000 }
            'score' {
                if ($a -and $a.kind -eq 'mission') {
                    if ($m.Groups['node'].Value -match '_HM$') { $a.steelPath = $true }
                    $a.state = 'ended'; $a.endedAt = $at
                    # A result still held is told first (the score can come milliseconds after it).
                    if ($a['pendingResult']) { $pr0 = $a['pendingResult']; $a['pendingResult'] = $null; $a['saving'] = $true; Complete-PantheonLiveResult -Live $Live -a $a -at $pr0.at -Res $pr0.res }
                    # (2026-12-26, four endless missions of one evening) What was told as a reward round, or not at all after an
                    # earlier round's outcome, was the end: the last result within the minute says how it went.
                    Complete-PantheonLiveRounds -Live $Live -A $a -At $at -Within 60000
                    if (-not $a['endTold']) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'result' -Text 'Mission over' }   # (told already how it ended)
                }
            }
            'survivalTier' {
                if ($a) {
                    $a.objective.mode = 'survival'; $a.objective.tier = [int]$m.Groups['tier'].Value
                    $a.objective.tierAt = [double]::Parse($m.Groups['el'].Value, [Globalization.CultureInfo]::InvariantCulture)
                    $mins = [math]::Round($a.objective.tierAt / 60)
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Survival reward $($a.objective.tier) ($mins min)"
                }
            }
            'mode' { if ($a -and $a.kind -eq 'mission') { Add-PantheonLiveModeLine -Live $Live -A $a -M $m -What $rule.what -At $at } }
            'survivalClock' { if ($a) { $a.objective.mode = $(if ($m.Groups['vc'].Value -ne 'Survival') { 'voidcascade' } else { 'survival' }); if (-not $a.objective.clockAt) { $a.objective.clockAt = $at } } }
            'cascadeRound' {
                if ($a) {
                    $a.objective.mode = 'voidcascade'; $n = [int]$m.Groups['n'].Value; $a.objective.tier = $n - 1
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Round $($n - 1) done (rewards given): round $n begins"
                }
            }
            'nemesis' {
                if (-not $a -or $a.kind -ne 'mission') { break }
                if (-not $a.Contains('nemeses')) { $a['nemeses'] = New-Object System.Collections.ArrayList }
                $ns = $a['nemeses']; $e = $(if ($ns.Count) { $ns[$ns.Count - 1] } else { $null })
                if ($rule.what -eq 'target') {
                    $who = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                    $mine = [bool]($Live.self -and $who -eq $Live.self)
                    [void]$ns.Add(@{ who = $who; mine = $mine; kind = 'Lich, Sister or Coda'; names = (New-Object System.Collections.ArrayList); comingAt = $at; hereAt = [long]0; endedAt = [long]0; fled = $false })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text ('A Lich, Sister or Coda is hunting ' + $(if ($mine) { 'you' } else { $who })) -Notify
                    break
                }
                if ($rule.what -eq 'queue') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text 'Another Lich, Sister or Coda is waiting its turn'; break }
                if (-not $e -or $e.endedAt) { break }   # no player's hunter: a converted one, or a mission's own
                if ($rule.what -eq 'stab') { $e['final'] = $m.Groups['s'].Value -eq 'true' -and $m.Groups['f'].Value -ne 'true'; break }
                if ($rule.what -in 'good', 'wrong') {
                    $fled = $rule.what -eq 'wrong' -or -not $e['final']
                    $e.endedAt = $at; $e.fled = $fled
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text ($(if ($e.mine) { 'Your ' } else { "$($e.who)'s " }) + $e.kind + $(if ($rule.what -eq 'wrong') { ' got away: wrong stab' } elseif ($fled) { ' got away' } else { ' was beaten for good' }))
                    break
                }
                $k = $m.Groups['k'].Value
                if ($k -cmatch '^InfestedLich(\w+)$') {
                    # The band's members as the game shows them (wiki.warframe.com/w/Technocyte_Coda).
                    $nm = $(switch ($Matches[1]) { 'HardDrive' { 'Harddrive' } 'DJRom' { 'DJ RoM' } 'DrillBit' { 'Drillbit' } default { $_ } })
                    $e.kind = 'Coda'
                    if ($e.names -cnotcontains $nm) { [void]$e.names.Add($nm) }
                }
                if ($rule.what -eq 'here' -and -not $e.hereAt) {
                    $e.hereAt = $at
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text ($(if ($e.mine) { 'Your ' } else { "$($e.who)'s " }) + $e.kind + ' is here' + $(if ($e.names.Count) { ': ' + ($e.names -join ' and ') } else { '' })) -Notify
                }
            }
            'nemesisAlly' {
                if ($a -and $a.lastKind -and [int]$a.enemies[$a.lastKind] -gt 0) {
                    $lk = $a.lastKind; $a.enemies[$lk] = [int]$a.enemies[$lk] - 1; if ($a.enemies[$lk] -le 0) { $a.enemies.Remove($lk) }
                    $a.enemies['AllyNemesis'] = [int]$a.enemies['AllyNemesis'] + 1; $a.lastKind = $null
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Your converted Lich came in to fight for you'
                }
            }
            'siphon' {
                if ($a) {
                    $sp = $a.siphons
                    switch ($m.Groups['s'].Value) {
                        'setup started' { $sp.started++; [void]$a.siphonBars.Add(@{ value = $null; max = 0; y = 0; at = 0; seen = $null; seenAt = 0 }) }
                        # A defense lasts the same time for each, so the one that finishes is the oldest; the one destroyed
                        # is taken to be the one with the least health read.
                        'defense completed' { $sp.done++; if ($a.siphonBars.Count) { $a.siphonBars.RemoveAt(0) } }
                        'destroyed' {
                            $sp.lost++
                            if ($a.siphonBars.Count) {
                                $lo = 0; for ($i = 1; $i -lt $a.siphonBars.Count; $i++) { if ($null -ne $a.siphonBars[$i].value -and ($null -eq $a.siphonBars[$lo].value -or $a.siphonBars[$i].value / [math]::Max(1, $a.siphonBars[$i].max) -lt $a.siphonBars[$lo].value / [math]::Max(1, $a.siphonBars[$lo].max))) { $lo = $i } }
                                $a.siphonBars.RemoveAt($lo)
                            }
                        }
                    }
                    $run = $sp.started - $sp.done - $sp.lost; if ($run -lt 0) { $run = 0 }
                    $txt = switch ($m.Groups['s'].Value) { 'setup started' { "Kuva siphon started ($run running)" } 'defense completed' { "Kuva siphon finished ($($sp.done) done, $($sp.lost) lost)" } default { "Kuva siphon destroyed ($($sp.done) done, $($sp.lost) lost)" } }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind $(if ($m.Groups['s'].Value -eq 'destroyed') { 'alert' } else { 'objective' }) -Text $txt -Notify:($m.Groups['s'].Value -eq 'destroyed')
                }
            }
            'capsule' {
                if ($a) {
                    $o = $a.objective; $o.capsules++; $o.capsuleAt = [int]$m.Groups['s'].Value; $o['capsuleLineAt'] = [long]$at   # (its own time, Unix ms)
                    $clock = '{0}:{1:00}' -f [math]::Floor($o.capsuleAt / 60), ($o.capsuleAt % 60)
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Life support capsule used ($($o.capsules), at $clock)"
                }
            }
            'mdStage' {
                if ($a) {
                    $o = $a.objective; $o.mode = 'mobiledefense'; $o.stage = [int]$m.Groups['n'].Value; $o.stages = [int]$m.Groups['of'].Value
                    if ($m.Groups['what'].Value -eq 'started') {
                        $o.stageAt = $at; $o.stageSeconds = $(if ($m.Groups['t'].Success) { [int]$m.Groups['t'].Value } else { 0 })
                        if ($m.Groups['hp'].Success) {
                            $o.targetHealth = [math]::Round([double]::Parse($m.Groups['hp'].Value, [Globalization.CultureInfo]::InvariantCulture))
                            if ($null -eq $o.targetHealthFirst) { $o.targetHealthFirst = $o.targetHealth }
                        }
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Terminal $($o.stage) of $($o.stages) started ($($o.stageSeconds) s, target health $($o.targetHealth))"
                    } else {
                        $o.stageDone = $o.stage; $o.stageAt = [long]0
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Terminal $($o.stage) of $($o.stages) done"
                    }
                }
            }
            'operatorOut' {
                $strip = '[\uE000-\uF8FF]'   # the platform's sign after a name
                $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3 -and $Live.self -and ($m.Groups['who'].Value -replace $strip, '').Trim() -ceq ([string]$Live.self -replace $strip, '').Trim()) {
                    Add-PantheonLivePlace -Activity $a -At $at -Pos $pos
                }
            }
            'beaconUp' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and -not $a['beaconAt']) {
                    # The line has no time of its own (it goes on from a physics warning): the time of the line above it.
                    if (-not $sm.Success) {
                        $all = @($Lines)
                        for ($i = [array]::IndexOf($all, $line) - 1; $i -ge 0; $i--) {
                            $up = [regex]::Match([string]$all[$i], '^[^\d\s]{0,3}\s*(\d+\.\d+)\s')
                            if ($up.Success) { $at = ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($up.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)); break }
                        }
                    }
                    $a['beaconAt'] = [long]$at
                    Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'beacon' -Text 'A teleport beacon back to the start appears'
                }
            }
            'jumped' {
                # Whose avatar it is comes from the squad's lines; one the log has not named is the player's when alone.
                $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3) {
                    $strip = '[\uE000-\uF8FF]'; $av = $m.Groups['av'].Value
                    $mine = $(if ($a.avatars.Contains($av)) { $Live.self -and ([string]$a.avatars[$av] -replace $strip, '').Trim() -ceq ([string]$Live.self -replace $strip, '').Trim() } else { @($a.players).Count -le 1 -and [int]$a.squad -le 1 })
                    if ($mine -and $Live['bodyNow'] -and $a.avatars.Contains($av) -and $Live['bodyNow'] -cne $av) { $mine = $false }   # (the Warframe left behind, or a Warframe's other body)
                    if ($mine) {
                        Add-PantheonLivePlace -Activity $a -At $at -Pos $pos
                        if (-not $a.Contains('jumps')) { $a['jumps'] = New-Object System.Collections.ArrayList }
                        if ($a['jumps'].Count -lt 200) { [void]$a['jumps'].Add(@{ at = [long]$at; pos = $pos }) }
                        $byBeacon = (Get-PantheonLiveTileset -Activity $a) -like 'Zariman*'
                        Add-PantheonLiveMapEvent -Live $Live -At $at -Kind $(if ($byBeacon) { 'beacon' } else { 'other' }) -Text $(if ($byBeacon) { 'You took the teleport beacon' } else { 'You were moved to another place' }) -Pos $pos
                    }
                }
            }
            'stoodAt' {
                # A place where a player stood: the player's own where the log names the body, else near (a tear names nobody).
                $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | Select-Object -First 3 | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3) {
                    if ($rule.what -eq 'rider') { Add-PantheonLivePlace -Activity $a -At $at -Pos $pos -Near:([int]$a.squad -ne 1) }
                    elseif ($rule.what -eq 'near') { Add-PantheonLivePlace -Activity $a -At $at -Pos $pos -Near }
                    elseif ($rule.what -eq 'grappleEnd') {
                        # The line names no body, and a squad mate's is written at once, before they arrive: only after one's own start.
                        if ($a['grappleAt'] -and $at -ge [long]$a['grappleAt'] -and $at - [long]$a['grappleAt'] -le 5000) { Add-PantheonLivePlace -Activity $a -At $at -Pos $pos }
                        $a['grappleAt'] = [long]0
                    } else {
                        $mine = (Get-PantheonLiveBodyWho -Live $Live -Body $m.Groups['av'].Value) -eq 'you'
                        if ($rule.what -eq 'grapple') { $a['grappleAt'] = $(if ($mine) { [long]$at } else { [long]0 }) }
                        if ($mine) { Add-PantheonLivePlace -Activity $a -At $at -Pos $pos }
                    }
                }
            }
            'tileGone' {
                # (a mission still loading: these are the tiles of the place just left)
                if ($a -and $a.kind -eq 'mission' -and $a.state -ne 'loading') {
                    if (-not $a.Contains('tileNames')) { $a['tileNames'] = [ordered]@{} }
                    # The walls that close open ends ("TauFornax/SafeCaps/...") are no rooms, but have a number like one.
                    if ($a['tileNames'].Count -lt 200 -and -not $m.Groups['sub'].Success) { $a['tileNames'][$m.Groups['t'].Value] = 1 }
                    # In order, a tile used twice twice; a level let go of later starts the list again.
                    if (-not $a.Contains('tileList') -or $at - [long]$a['tileList'].at -gt 5000) { $a['tileList'] = @{ at = [long]$at; set = $m.Groups['set'].Value; names = New-Object System.Collections.ArrayList } }
                    if ($a['tileList'].names.Count -lt 200) { [void]$a['tileList'].names.Add($m.Groups['t'].Value) }
                }
            }
            'startPath' { if ($a -and $a.kind -eq 'mission' -and -not $a.Contains('startPath')) { $a['startPath'] = $m.Groups['p'].Value } }
            'teralyst' { if ($a -and $a.kind -eq 'mission') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text 'The Teralyst is out' } }
            'townDoor' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $a.missionType -in 'MT_NIGHT_WALK', 'MT_LANDSCAPE') {
                    $w = $(if ([int]$a.squad -eq 1) { 'you' } else { '' })
                    Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text $(if ($w) { 'You reached the way out' } else { 'Someone reached the way out' }) -Who $w -Pos $(if ($a.Contains('wayOut')) { $a['wayOut'].pos } else { $null })
                }
            }
            'rewardIcon' { $Live['rewardIcon'] = @{ at = [long]$at; name = $m.Groups['p'].Value }
                # (Some pictures come up to 0.2 s after their popup: none seen for a medallion.)
                if ($null -ne $Live['pickupLines'] -and $Live['pickupLines'].Count -and $m.Groups['p'].Value -notmatch 'DogTag') { $pl = $Live['pickupLines'][$Live['pickupLines'].Count - 1]; if (-not $pl.what -and $at - [long]$pl.at -le 200) { $pl.what = 'other' } }
            }
            'handsOff' { $Live['handsOffAt'] = [long]$at; $Live['consolePosAt'] = [long]0 }
            'handsOffData' { $Live['consolePosAt'] = [long]$Live['handsOffAt'] }
            'terminalPath' {
                if ($a -and $a.kind -eq 'mission' -and $a.objective -and $a.objective.mode -eq 'mobiledefense' -and $a.objective.stageAt -and [math]::Abs($at - [long]$a.objective.stageAt) -le 1000) {
                    Set-PantheonLiveMapField -Live $Live -At ([long]$a.objective.stageAt) -Starts "Terminal $($a.objective.stage) of " -Fields @{ path = $m.Groups['p'].Value }
                }
            }
            'exolizer' {
                # One entry a place, with its latest state: @{ pos = [x, y, z]; state = 'corrupt' | 'cleanse'; at }.
                $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 1) })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3) {
                    if (-not $a.Contains('exolizers')) { $a['exolizers'] = [ordered]@{} }
                    $was = $a['exolizers'][($pos -join ',')]
                    if (-not $was -or $was.state -ne $m.Groups['s'].Value) { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text $(if ($m.Groups['s'].Value -eq 'corrupt') { 'An exolizer turned corrupt' } else { 'An exolizer cleansed' }) -Pos $pos }
                    $a['exolizers'][($pos -join ',')] = @{ pos = $pos; state = $m.Groups['s'].Value; at = [long]$at }
                }
            }
            'pillars' {
                if ($a) { $a.objective.mode = 'voidcascade'; $a.objective.pillars = [int]$m.Groups['n'].Value; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Exolizers retired: $($a.objective.pillars)" }
            }
            'wave' {
                if ($a) {
                    # (2026-12-16, asked: "for defense you should be able to give an exact kill count total for the squad
                    # since you can see exactly how many spawn in a wave") A wave ends when its every enemy is dead: the
                    # one before this one is all killed.
                    # Not the pollen Defense of Perita (HMFloraWaveDefend.lua), whose "waves" are difficulties.
                    # A wave's start written twice is one wave.
                    $waveFlora = $line.Contains('HMFloraWaveDefend')
                    $waveNow = $(if ($waveFlora -and $a.objective.detail -and $a.objective.detail.floraWave) { [string]$a.objective.detail.floraWave } else { $m.Groups['wave'].Value })
                    $waveRepeat = $a.objective.mode -eq 'defense' -and [string]$a.objective.wave -eq $waveNow
                    if (-not $waveFlora -and -not $waveRepeat) {
                        if ($a.objective.mode -eq 'defense' -and $null -ne $a.objective.waveTotal -and $a.objective.Contains('waveLeft')) { $a.objective['killsDone'] = [int]$a.objective['killsDone'] + [int]$a.objective.waveTotal }
                        $a.objective['waveLeft'] = [int]$m.Groups['total'].Value
                        $a.objective['waveGuess'] = $true   # the kills are worked out until the wave's own count comes ('waveSpawned')
                        $a.objective['waveCap'] = $(if ($m.Groups['cap'].Success) { [int]$m.Groups['cap'].Value } else { $null })
                        # (2026-12-16, asked: "Defense wave details") Its enemies' tier, its eximus chance, and (from the
                        # lines after) its eximus rush, the enemies made so far and the eximus queued.
                        $a.objective['waveTier'] = $(if ($m.Groups['tier'].Success) { [int]$m.Groups['tier'].Value } else { $null })
                        $a.objective['waveEximus'] = $(if ($m.Groups['ex'].Success) { [double]::Parse($m.Groups['ex'].Value, [Globalization.CultureInfo]::InvariantCulture) } else { $null })
                        $a.objective['waveRush'] = $null; $a.objective['waveSpawned'] = 0; $a.objective['waveEximusQueued'] = 0
                    }
                    $a.objective['nextWaveAt'] = [long]0; if (-not $waveRepeat) { $a.objective['waveAllOut'] = $false }
                    $a.objective.mode = 'defense'; $a.objective.wave = $m.Groups['wave'].Value
                    # (2026-12-26, the owner's Coral) "Starting wave 8.5" there is its fifteenth: the count comes just before it.
                    if ($waveFlora -and $a.objective.detail -and $a.objective.detail.floraWave) { $a.objective.wave = [string]$a.objective.detail.floraWave }
                    $a.objective.waveTotal = [int]$m.Groups['total'].Value
                    Add-PantheonLiveKillSample -Activity $a -At $at
                    if (-not $waveRepeat) {
                        $wd = @("$($a.objective.waveTotal) enemies" + $(if (-not $waveFlora -and $null -ne $a.objective['waveTier']) { " (tier $($a.objective['waveTier']))" } else { '' }))
                        if (-not $waveFlora -and $null -ne $a.objective['waveCap']) { $wd += "$($a.objective['waveCap']) at once" }
                        if (-not $waveFlora -and $null -ne $a.objective['waveEximus']) { $wd += "$($a.objective['waveEximus'])% eximus" }
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Wave $($a.objective.wave): $($wd -join ', ')"
                    }
                }
            }
            'waveRush' {
                if ($a -and $a.objective.mode -eq 'defense' -and -not $line.Contains('HMFloraWaveDefend')) {
                    $a.objective['waveRush'] = @{ pct = [int]$m.Groups['pct'].Value; n = [int]$m.Groups['n'].Value; chance = [double]::Parse($m.Groups['ch'].Value, [Globalization.CultureInfo]::InvariantCulture) }
                }
            }
            'waveSpawned' {
                if ($a -and $a.objective.mode -eq 'defense' -and -not $line.Contains('HMFloraWaveDefend')) {
                    $a.objective['waveSpawned'] = [int]$m.Groups['n'].Value
                    # (2026-12-25, the owner on a Defense: "it's updating way too slow") "num enemies left" comes only once
                    # the wave is all out, 29 to 46 s into it, and then every 10 s. Until its first the wave's kills are the
                    # enemies made less those alive: the last "OnAgentCreated" count without the allies, and the one just
                    # made, which it leaves out. 0 to 1 beside the game's own count in 12 waves, up to 4 in Archimedea's 6.
                    if ($a.objective['waveGuess'] -and $a.Contains('pop') -and $a.pop.spawned -gt 0) {
                        $left = [Math]::Max(0, [int]$a.objective.waveTotal - [Math]::Max(0, [int]$a.objective['waveSpawned'] - [int]$a.pop.alive - 1))
                        if ($left -lt [int]$a.objective['waveLeft']) { $a.objective['waveLeft'] = $left; Add-PantheonLiveKillSample -Activity $a -At $at }
                    }
                }
            }
            'exterminate' {
                if ($a) {
                    $a.objective['exTarget'] = [int]$m.Groups['n'].Value; $a.objective['exLog'] = $a.objective['exTarget']; $a.objective['exLength'] = [int]$m.Groups['m'].Value
                    $a.objective['exDifficulty'] = $(if ($m.Groups['d'].Success) { $m.Groups['d'].Value } else { $null })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ([string]::Format([Globalization.CultureInfo]::InvariantCulture, "Exterminate: {0} enemies to kill, a level about {1:n0} m long", $a.objective['exTarget'], $a.objective['exLength']))
                }
            }
            'waveLeft' {
                if ($a -and $a.objective.mode -eq 'defense' -and $null -ne $a.objective.waveTotal -and $a.objective.Contains('waveLeft') -and -not $line.Contains('HMFloraWaveDefend')) {
                    $a.objective['waveLeft'] = [Math]::Min([int]$m.Groups['n'].Value, [int]$a.objective.waveTotal); $a.objective['waveGuess'] = $false
                    Add-PantheonLiveKillSample -Activity $a -At $at
                }
            }
            'waveRest' {
                if ($a -and $a.objective.mode -eq 'defense' -and $null -ne $a.objective.waveTotal) {
                    # The wave is over, so its every enemy is dead: "num enemies left 0" is not always written.
                    if ($a.objective.Contains('waveLeft')) { $a.objective['waveLeft'] = 0; $a.objective['waveGuess'] = $false; Add-PantheonLiveKillSample -Activity $a -At $at }
                    $a.objective['nextWaveAt'] = $at + 1000 * [int]$m.Groups['n'].Value
                    # (2026-12-27) Written once more as the squad leaves: no next wave then.
                    if (-not $a.endedAt -and -not $a['extracting']) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Wave $($a.objective.wave) done: the next in $($m.Groups['n'].Value) s" }
                }
            }
            'waveAllOut' {
                if ($a -and $a.objective.mode -eq 'defense') {
                    $a.objective['waveAllOut'] = $true
                    # (2026-12-25) The announced number is often not reached (53 of 61 made): the wave's enemies are those made.
                    $made = [int]$a.objective['waveSpawned']; $of = [int]$a.objective.waveTotal
                    if ($made -gt 0 -and $made -lt $of -and $a.objective.Contains('waveLeft')) {
                        $a.objective['waveLeft'] = [Math]::Max(0, $made - ($of - [int]$a.objective['waveLeft'])); $a.objective.waveTotal = $made
                    }
                }
            }
            'waveBoss' { if ($a) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "A boss drops in with wave $($m.Groups['n'].Value)" } }
            'levelAlarm' {
                if ($a) {
                    $was = $(if ($a.Contains('alarm')) { [int]$a['alarm'] } else { 0 }); $now = [int]$m.Groups['n'].Value; $a['alarm'] = $now
                    if ($now -ne $was) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text $(switch ($now) { 0 { 'Alarm switched off' } 1 { $(if ($was -eq 2) { 'Lockdown over, the alarm is still on' } else { 'Alarm raised' }) } 2 { 'Lockdown' } }) }
                }
            }
            'boarders' {
                if ($a -and -not ($a.Contains('boardersAt') -and [math]::Abs($at - [long]$a['boardersAt']) -le 5000)) {
                    $a['boardersAt'] = $at
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text 'Boarders are on your ship' -Notify
                }
            }
            'chanceClock' {
                if ($a) {
                    $d = @($a.downs | Where-Object { $_.what -eq 'player' -and $_.how -eq 'downed' -and -not $_.revivedAt -and ($at - [long]$_.at) -ge 0 -and ($at - [long]$_.at) -le 6000 })
                    if ($d.Count) {
                        $d[-1]['chance'] = @{ at = $at; seconds = [int]$m.Groups['n'].Value; failedAt = [long]0 }
                        $own = $Live.self -and $d[-1].who -eq $Live.self
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text ("$(if ($own) { 'You have' } else { "$($d[-1].who) has" }) about $($m.Groups['n'].Value) s of Second Chance")
                    }
                }
            }
            'chanceFailed' {
                if ($a) {
                    # Whose it was is sure only with one clock running.
                    $d = @($a.downs | Where-Object { $_['chance'] -and -not $_['chance'].failedAt -and -not $_.revivedAt })
                    if ($d.Count -eq 1) {
                        $d[0]['chance'].failedAt = $at
                        $own = $Live.self -and $d[0].who -eq $Live.self
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$(if ($own) { 'Your' } else { "$($d[0].who)'s" }) Second Chance ran out: bleeding out"
                    }
                }
            }
            'bossComing' { if ($a) { $a.pendingBossLevel = [int]$m.Groups['lvl'].Value } }
            'escMenu' { $Live.escMenuAt = $at }
            'hudBack' { Close-PantheonLivePause -Activity $a -At $at }
            'pomScreen' { if ([int]$m.Groups['v'].Value -gt 0) { $Live.pomAt = [long]$at; $Live.pomLeftAt = [long]0 } elseif ($Live.pomAt) { $Live.pomAt = [long]0; $Live.pomLeftAt = [long]$at } }
            'inputSet' {
                $Live.inputSet = $m.Groups['set'].Value
                if ($Live.inputSet -ne 'Menu') { $Live.escMenuAt = [long]0 }
                if ($a -and $a.Contains('pausedAt') -and $a['pausedAt']) { $a['pauseLeftAt'] = $(if ($Live.inputSet -ne 'Menu') { [long]$at } else { [long]0 }) }
            }
            'bossSpawned' {
                if ($a) {
                    $who = $(if ($a.node -match '^Tau' -or $a.name -match 'FORNAX|PERITA') { 'Hokra Brother' } else { 'Acolyte' })
                    if ($a.lastBark -and $at -and ($at - $a.lastBark.at) -lt 20000) { $who = $a.lastBark.name }   # announced just before the spawn
                    # (2026-12-18, the play watch: the game's bars against "Spawning Stalker, Max Enemy Level") Each boss
                    # after the mission's first comes 10 levels above that line, one more ten for each, as the game's bars
                    # showed for three Hokra in one Survival and two Acolytes in a Hell-Scrub; a fourth Hokra's first hit, 30 above,
                    # in another Survival (a kept log of 2026-12-15) shows it holds past the third.
                    $lvGuess = $(if ($a.pendingBossLevel) { [int]$a.pendingBossLevel + 10 * $a.bosses.Count } else { $null })
                    $b = @{ name = $who; level = $lvGuess; spawnedAt = $at; killedAt = [long]0 }
                    [void]$a.bosses.Add($b); $a.pendingBossLevel = $null
                    $lvl = $(if ($b.level) { " (level $($b.level))" } else { '' })
                    $warn = $(if ($script:LiveBossWarnings.ContainsKey($who)) { ': beware, ' + $script:LiveBossWarnings[$who] } else { '' })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$who spawned$lvl$warn" -Notify
                }
            }
            'hokraName' {
                # The Esoptrolyst announces which brother is coming, a few seconds either side of the spawn.
                if ($a) {
                    $bk = $m.Groups['who'].Value; if ($script:LiveHokraBarkNames.ContainsKey($bk)) { $bk = $script:LiveHokraBarkNames[$bk] }
                    $who = 'Hokra ' + $bk
                    $a.lastBark = @{ name = $who; at = $at }
                    $b = $null; for ($i = $a.bosses.Count - 1; $i -ge 0; $i--) { if (-not $a.bosses[$i].killedAt) { $b = $a.bosses[$i]; break } }
                    if ($b -and $b.name -eq 'Hokra Brother') { $b.name = $who; foreach ($e in $Live.events) { if ($e.kind -eq 'boss' -and $e.at -eq $b.spawnedAt -and $e.text -like 'Hokra Brother spawned*') { $e.text = $e.text -replace '^Hokra Brother', $who } } }
                }
            }
            'bossKilled' {
                if ($a) {
                    $b = $null; for ($i = $a.bosses.Count - 1; $i -ge 0; $i--) { if (-not $a.bosses[$i].killedAt) { $b = $a.bosses[$i]; break } }
                    if ($b) {
                        $b.killedAt = $at
                        $secs = $(if ($b.spawnedAt -and $at) { [math]::Round(($at - $b.spawnedAt) / 1000) } else { $null })
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text ("$($b.name) killed" + $(if ($null -ne $secs) { " after $secs s" } else { '' }))
                        $w = $script:LiveForecast.bossAfterKill
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'forecast' -Text "Next boss most likely in $(Format-PantheonLiveMinutes ($w[1] - 30)) to $(Format-PantheonLiveMinutes ($w[1] + 30)) (it can be $(Format-PantheonLiveMinutes $w[0]) to $(Format-PantheonLiveMinutes $w[2]))"
                    }
                }
            }
            'rainPossible' { if ($a) { $a.blackRain.possible = $true } }
            'challengeStep' {
                $key = $m.Groups['key'].Value
                $c = $(if ($a -and $a.kind -eq 'mission') { ($a.challenges | Where-Object { $_.key -eq $key } | Select-Object -First 1) } else { $null })
                # The two lines of one pop-up are one step.
                if ($c -and ($at - $c.lastStepAt) -lt 1500) { break }
                if (-not $c -and $a -and $a.kind -eq 'mission') { $c = @{ key = $key; name = (ConvertTo-PantheonLiveChallengeName -Key $key); target = (Get-PantheonLiveChallengeTarget -Key $key); steps = 0; lastStepAt = [long]0; doneAt = [long]0 }; [void]$a.challenges.Add($c) }
                if ($c) { $c.steps++; $c.lastStepAt = $at }
                elseif ($Live.lastStepKey -eq $key -and ($at - $Live.lastStepAt) -lt 1500) { break }
                $Live.lastStepKey = $key; $Live.lastStepAt = $at
                $name = ConvertTo-PantheonLiveChallengeName -Key $key
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'challenge' -Text $(if ($c -and $c.steps -gt 1) { "Challenge step: $name (step $($c.steps) in this mission)" } else { "Challenge step: $name" })
            }
            'challengeDone' {
                $key = $m.Groups['key'].Value
                if ($a -and $a.kind -eq 'mission') {
                    $c = ($a.challenges | Where-Object { $_.key -eq $key } | Select-Object -First 1)
                    if (-not $c) { $c = @{ key = $key; name = (ConvertTo-PantheonLiveChallengeName -Key $key); target = (Get-PantheonLiveChallengeTarget -Key $key); steps = 0; lastStepAt = [long]0; doneAt = [long]0 }; [void]$a.challenges.Add($c) }
                    $c.doneAt = $at
                }
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'challenge' -Text "Challenge complete: $(ConvertTo-PantheonLiveChallengeName -Key $key)"
            }
            'jobChallenge' {
                if ($a -and $a.kind -eq 'mission') {
                    $key = $m.Groups['key'].Value
                    $a.job = @{ key = $key; name = (ConvertTo-PantheonLiveChallengeName -Key $key); startedAt = $at; doneAt = [long]0; failedAt = [long]0; limit = $null; clockFrom = [long]0; warned = 0 }
                    if ($script:LiveJobLimits.ContainsKey($key)) {
                        $a.job.limit = $script:LiveJobLimits[$key]
                        $a.job.clockFrom = $(if ($script:LiveJobClockFrom.ContainsKey($key)) { [long]0 } elseif ($a.startedAt -and $a.startedAt -le $at) { [long]$a.startedAt } else { $at })
                    }
                    $lim = $(if ($a.job.limit) { ' (' + (Format-PantheonLiveMinutes $a.job.limit) + $(if ($script:LiveJobClockFrom[$key] -eq 'twins') { ' from reaching the twins)' } else { ' to finish)' }) } else { '' })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'challenge' -Text "Bounty challenge: $($a.job.name)$lim"
                }
            }
            'jobChallengeFailed' {
                if ($a -and $a.kind -eq 'mission' -and $a.job -and -not $a.job.doneAt -and -not $a.job['failedAt']) {
                    $a.job.failedAt = $at
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text "Bounty challenge failed: $($a.job.name)" -Notify
                }
            }
            'jobChallengeDone' {
                if ($a -and $a.kind -eq 'mission' -and $a.job -and -not $a.job.doneAt) {
                    $a.job.doneAt = $at
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'challenge' -Text "Bounty challenge done: $($a.job.name)"
                }
            }
            'rainSign' {
                # Enemies turning hive-drowned and Vulchies arriving come only with the rain; a sign more than two
                # minutes after the last start is a new rain (s59: starts were 6 to 7.5 minutes apart).
                # (2026-12-12) The log has no end: a rain is taken to last from its first sign to its last (over once
                # the signs stop for 45 s, Get-PantheonLiveRainRing).
                if ($a -and $a.kind -eq 'mission' -and $at -and ($at - $a.blackRain.lastStart) -gt 120000) {
                    if ($a.blackRain.lastStart -and $a.blackRain.lastSign -ge $a.blackRain.lastStart) { $a.blackRain.lastLength = ($a.blackRain.lastSign - $a.blackRain.lastStart) / 1000.0 + 25 }
                    $a.blackRain.starts++; $a.blackRain.lastStart = $at; $a.blackRain.possible = $true
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'rain' -Text 'Black Rain is falling' -Notify
                    $w = $script:LiveForecast.rainAfterStart
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'forecast' -Text "Next Black Rain usually in about $(Format-PantheonLiveMinutes $w[1]) ($(Format-PantheonLiveMinutes $w[0]) to $(Format-PantheonLiveMinutes $w[2]))"
                }
                # After the start check: a new rain's first sign must not end the last one (it said 7:18, the gap between
                # the two starts, in the owner's Fornax survival).
                if ($a -and $a.kind -eq 'mission' -and $at -and $a.Contains('blackRain')) { $a.blackRain.lastSign = [long]$at }
            }
            'relic' {
                # The first relic is picked on the star chart, before the mission is named: it waits for the mission.
                $relic = $m.Groups['relic'].Value
                if ($a -and $a.kind -eq 'mission') { $a.fissure = $true; [void]$a.relics.Add($relic) } else { [void]$Live.pendingRelics.Add($relic) }
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text "Relic chosen: $relic"
                $Live.relicEvent = $Live.events[$Live.events.Count - 1]
            }
            'relicScreen' {
                if ($a -and $a.kind -eq 'mission') {
                    $a['relicScreenAt'] = [long]$at; $a['relicScreenWarned'] = $false
                    # (2026-12-26) What the log says of this screen, for the helper's looks at it (Pantheon.RelicScreen.psm1).
                    # The same screen can be opened by two lines (the host's and a client's).
                    $o = $(if ($a.Contains('relicOpen')) { $a['relicOpen'] } else { $null })
                    if (-not $o -or $o.got -or $o.closed -or [long]$at -gt $o.at + 120000) { $a['relicOpen'] = @{ at = [long]$at; got = 0L; rewards = 0; iconAt = 0L; closed = 0L } }
                }
            }
            'relicReward' {
                $o = $(if ($a -and $a.Contains('relicOpen')) { $a['relicOpen'] } else { $null })
                if ($o -and -not $o.closed -and (-not $o.got -or [long]$at -le $o.got + 1000)) {
                    if (-not $o.iconAt -or [long]$at -gt $o.iconAt + 1000) { $o.rewards = 0 }
                    $o.rewards++; $o.iconAt = [long]$at
                }
            }
            'relicClosed' {
                $o = $(if ($a -and $a.Contains('relicOpen')) { $a['relicOpen'] } else { $null })
                if ($o -and $o.got -and -not $o.closed) { $o.closed = [long]$at }
            }
            'convoyElite' {
                if ($a -and $a.kind -eq 'mission') {
                    $who = (($m.Groups['agent'].Value -replace '^Tau', '') -creplace '(?<=[a-z])(?=[A-Z])', ' ')
                    # (2026-12-18, the play watch: the game's banner "Sump Captor Incoming" as "Abductor" spawned) The game's
                    # name where the body's differs.
                    if ($who -eq 'Abductor') { $who = 'Sump Captor' }
                    elseif ($who -cmatch '^Dax Mounted (?<k>\w+)(?<c> Commander)?$') { $who = 'Mounted Dax' + $(if ($Matches['c']) { ' commander' } else { '' }) + " ($($Matches['k'].ToLowerInvariant()))" }
                    $le = $(if ($a.Contains('eliteEvent')) { $a['eliteEvent'] } else { $null })
                    if ($m.Groups['role'].Value -eq 'Leader' -or -not $le -or ($at - $le.at) -gt 20000) {
                        if (-not $a.Contains('elites')) { $a['elites'] = 0 }
                        $a['elites']++
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "Elite squad $($a['elites']) spawned: $who" -Notify
                        $a['eliteEvent'] = $Live.events[$Live.events.Count - 1]
                    } else { $le.text += ", $who" }
                }
            }
            'convoyState' {
                if ($a -and $a.kind -eq 'mission') {
                    $n = [int]$m.Groups['n'].Value
                    if ($n -in @(100, 110) -and -not $a['convoyOut']) { $a['convoyOut'] = $true; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text 'The convoy is out of fuel: refuel it' -Notify }
                    elseif ($n -eq 30 -and $a['convoyOut']) { $a['convoyOut'] = $false; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'The convoy moves again' }
                }
            }
            'sector' { $Live['sector'] = @{ name = $m.Groups['s'].Value; at = [long]$at } }
            'hostLoading' {
                # (2026-12-15) A hub picked from the star chart comes with a "Mission name" line and then this one, its
                # level ending in "_HUB": the place is a hub stay from here, not a mission for the seconds its level
                # loads. Changed in place, so no mission is left behind; its sync line then finds it (see 'sync').
                $lvl = $m.Groups['s'].Value
                if ($lvl -match '^(?<loc>\w+)_HUB$' -and $a -and $a.kind -eq 'mission' -and $a.state -eq 'loading' -and ($at - [long]$a.startedAt) -lt 60000) {
                    $loc = $Matches['loc']
                    $hub = Get-PantheonLiveHubName -Location $loc -KnownOnly
                    if (-not $hub) { $hub = $(if ($a.name) { ($a.name -replace '\s*\([^()]*\)\s*$', '') } else { Get-PantheonLiveHubName -Location $loc }) }
                    $a.kind = 'hub'; $a.name = $hub; $a.node = $loc
                }
            }
            'scriptError' {
                $se = $(if ($Live.Contains('scriptErrors')) { $Live['scriptErrors'] } else { $null })
                if (-not $se -or ($at - $se.first) -gt 3000) { $se = @{ first = [long]$at; n = 0; told = $(if ($se) { $se.told } else { [long]-1 }) }; $Live['scriptErrors'] = $se }
                $se.n++
                if ($se.n -eq 5 -and ($se.told -lt 0 -or ($at - $se.told) -gt 60000)) {
                    $se.told = [long]$at
                    $path = $m.Groups['path'].Value
                    $what = $(if ($path -match '^/Lotus/Powersuits/(?<f>[^/]+)/(?:.*/)?(?<s>[^/]+)$') {
                        $f = $(if ($script:LiveFrameNames.ContainsKey($Matches.f)) { $script:LiveFrameNames[$Matches.f] } else { $Matches.f -creplace '([a-z])([A-Z])', '$1 $2' })
                        "$f's " + (($Matches.s -replace 'Ability$', '') -creplace '([a-z])([A-Z])', '$1 $2')
                    } else { ($path -split '/')[-1] -creplace '([a-z])([A-Z])', '$1 $2' })
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text "$what script is failing over and over: the game may stutter"
                }
            }
            'thumperVolley' {
                if ($a -and $a.kind -eq 'mission') {
                    $tv = $(if ($a.Contains('thumperVolley')) { $a['thumperVolley'] } else { $null })
                    if (-not $tv -or ($at - $tv.first) -gt 2000) { $tv = @{ first = [long]$at; n = 0; told = $(if ($tv) { $tv.told } else { [long]-1 }) }; $a['thumperVolley'] = $tv }
                    $tv.n++
                    # Not once the ninth mine is in: the boss's death throws its last mines out.
                    if ($tv.n -eq 5 -and ($tv.told -lt 0 -or ($at - $tv.told) -gt 8000) -and -not $a.Contains('thumperWon')) {
                        $tv.told = [long]$at
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text 'The Thumper scattered its mines: knock them back into it'
                    }
                }
            }
            'cinema' {
                if ($a -and $a.kind -eq 'mission') { $a['cinemaOn'] = ($m.Groups['ev'].Value -eq 'Play') }
            }
            'assassinDone' {
                if ($a -and $a.Contains('assassinBoss') -and -not $a['assassinBoss']['done']) {
                    $a['assassinBoss']['done'] = $true
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$($a['assassinBoss'].name): beaten"
                }
            }
            'tokenPicker' { if ($a -and $a.kind -eq 'mission') { $a['tokenAt'] = [long]$at } }
            'tokenGiven' {
                if ($a -and $a.kind -eq 'mission' -and $a.Contains('tokenAt') -and ($at - [long]$a['tokenAt']) -le 120000) {
                    $a.Remove('tokenAt')
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'A crown was given, most likely for a prisoner: freed, with standing'
                }
            }
            'assassinIntro' {
                if ($a -and $a.kind -eq 'mission' -and [string]$a.missionType -eq 'MT_ASSASSINATION' -and -not $a.Contains('assassinBoss')) {
                    # (2026-12-18, the play watch: a Steel Path Lephantis told only as "Boss", with no word of the fight) The
                    # intro's file names the boss by the game's own word for it ("BossIntro/GolemStageOneIntro01_cin":
                    # Lephantis): named, and the fight told.
                    $nm = 'Boss'
                    $im = [regex]::Match($m.Value, 'BossIntro/(?<w>[A-Z][a-z]+)')
                    if ($im.Success -and $script:LiveAssassinIntroNames.ContainsKey($im.Groups['w'].Value)) { $nm = $script:LiveAssassinIntroNames[$im.Groups['w'].Value] }
                    $a['assassinBoss'] = @{ name = $nm; at = [long]$at; plates = 0 }
                    if ($nm -ne 'Boss') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$($nm): the fight begins" -Notify }
                }
            }
            'thumperNova' {
                if ($a -and $a.kind -eq 'mission' -and -not $a.Contains('thumperWon')) {
                    $tn = $(if ($a.Contains('thumperNovaAt')) { [long]$a['thumperNovaAt'] } else { [long]-1 })
                    if ($tn -lt 0 -or ($at - $tn) -gt 8000) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text 'The Thumper charges its Supernova: get clear of it (about 10 s)' -Notify }
                    $a['thumperNovaAt'] = [long]$at
                }
            }
            'levelLoaded' {
                # (2026-12-18) The level event, for a reader that follows the player's map (the movement trail starts a
                # new page per level). $Live.level is the latest load: @{ seq; at; path; region; name; activity } where
                # seq goes up by one at each load and never back (a reader keeps the last seq it saw: a higher one is a
                # new level), path is the level's code without its seed ("/Lotus/Levels/Proc/Vania/VaniaSurvivalTechrotWinterSnow"),
                # region its folder ("Vania"), name the level in words ("Your ship" for the ship) and activity the kind of
                # place being loaded into ('mission', 'hub', ... or $null when the log has not said yet). Each activity
                # also lists its own loads in .levels (@{ seq; at; path; name }): a mission that loads a second level
                # (one on the Ringway, Railjack's) has two. No event is told: nothing for the player to read.
                $lp = $m.Groups['p'].Value
                # The same load written two or three ways (above): once, by its level's code with its seed, within 30 s.
                if ($Live.Contains('level') -and $Live.level -and $Live.level['lp'] -eq $lp -and ([long]$at - [long]$Live.level.at) -le 30000) { break }
                $code = ($lp -replace '/[^/]+$', '')
                $parts = @($code -split '/' | Where-Object { $_ })
                $region = $(if ($parts.Count -ge 4) { $parts[3] } else { $null })
                $tile = $(if ($parts.Count -ge 5) { $parts[$parts.Count - 1] } else { $null })
                $lname = $(if ($code -match '/PlayerShip$') { 'Your ship' } elseif ($tile) { ConvertTo-PantheonLiveWords -Code ($tile -creplace '^HM(?=[A-Z][a-z])', '') } else { $null })
                $seq = $(if ($Live.Contains('level') -and $Live.level) { [int]$Live.level.seq + 1 } else { 1 })
                $Live['level'] = @{ seq = $seq; at = [long]$at; lp = $lp; path = $code; region = $region; name = $lname; activity = $(if ($a) { [string]$a.kind } else { $null }) }
                if ($a) {
                    if (-not $a.Contains('levels')) { $a['levels'] = New-Object System.Collections.ArrayList }
                    [void]$a['levels'].Add(@{ seq = $seq; at = [long]$at; path = $code; name = $lname })
                }
            }
            'thumperIntro' {
                if ($a -and $a.kind -eq 'mission' -and -not $a.Contains('thumperIntro')) {
                    $a['thumperIntro'] = $true
                    $a['assassinBoss'] = @{ name = "Kigah's Thumper"; at = [long]$at; plates = 9 }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "All three control relays charged: Kigah's Thumper arrives" -Notify
                }
            }
            'thumperMine' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('thumperMines')) { $a['thumperMines'] = 0 }
                    $a['thumperMines']++
                    $mw = $(if ($a.Contains('avatars') -and $a.avatars.Contains($m.Groups['av'].Value)) { ([string]$a.avatars[$m.Groups['av'].Value] -replace '[\uE000-\uF8FF]', '').Trim() } else { '' })
                    # (2026-12-14) A companion, or a clone of one (VoidCloneMoaPetAvatar, a Warframe's ink clone of the MOA), knocks
                    # mines in too: one of the owner's 9 plates fell to his MOA's clone.
                    $avn = $m.Groups['av'].Value
                    $mw = $(if ($mw) { $(if ($Live.self -and $mw -eq $Live.self) { 'You' } else { $mw }) } elseif ($avn -match '^TennoAvatar') { 'A Warframe' } elseif ($avn -match 'Clone') { 'A clone' } elseif ($avn -match 'Pet|Sentinel|Kubrow|Kavat|Moa|Predasite|Vulpaphyla|Hound') { 'A companion' } else { 'An ally' })
                    # (2026-12-14, the owner: "assume the ninth mine is the one that ends the bossfight")
                    # (2026-12-14, the owner: the plates "isn't counting right") Not every mine in the log breaks a plate: while the
                    # screen still shows more than one plate, the ninth is only counted, and the win is told at the mine after.
                    $seen = $(if ($a.Contains('bossPlates')) { $a['bossPlates'] } else { $null })
                    $won = $a['thumperMines'] -ge 9 -and -not ($seen -and [int]$seen.left -gt 1)
                    if ($a.Contains('thumperWon')) { }
                    elseif ($won) { $a['thumperWon'] = $true; if ($a.Contains('assassinBoss')) { $a['assassinBoss']['done'] = $true }; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$mw broke the Thumper's last plate: the fight is won" }
                    else { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "$mw sent a mine into the Thumper ($($a['thumperMines']) so far: its armour has 9 plates)" }
                }
            }
            'thumperLaser' {
                if ($a -and $a.kind -eq 'mission') {
                    $tl = $(if ($a.Contains('thumperLaserAt')) { [long]$a['thumperLaserAt'] } else { [long]-1 })
                    if ($tl -lt 0 -or ($at - $tl) -gt 10000) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text "The Thumper fires its laser: get out of its line" -Notify }
                    $a['thumperLaserAt'] = [long]$at
                }
            }
            'engineerState' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('engPoints')) { $a['engPoints'] = 0 }
                    # (2026-12-26) On the way between points: see Test-PantheonLivePanelAlert.
                    if ($m.Groups['s'].Value -eq 'DEFEND') { $a['engWalks'] = $false; $a['engStoodAt'] = [long]$at } else { $a['engWalks'] = $true }
                    switch ($m.Groups['s'].Value) {
                        'STARTED' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Engineer Defense: escort the engineer to each point and defend it there' }
                        'GO_TO_NEXT' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'The engineer moves on: follow it' }
                        'DEFEND' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "The engineer stopped: defend it (point $($a['engPoints'] + 1))" }
                        'DEFEND_COMPLETED' { $a['engPoints']++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Point $($a['engPoints']) defended" }
                        'COMPLETED' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Engineer Defense complete ($($a['engPoints']) point$(if ($a['engPoints'] -ne 1) { 's' }))" }
                    }
                }
            }
            'engineerMedallion' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('medalsMarked')) { $a['medalsMarked'] = 0 }
                    $a['medalsMarked']++
                    # (2026-12-18, the play watch: Silica on the Steel Path) The marked pickups are the bonus objective's
                    # Rare Specimens ("(BONUS OBJECTIVE) COLLECT THE RARE SPECIMEN: 0 / 2"), not syndicate medallions; a pair
                    # comes with each defense point and the bonus stays two in all. Told once per point.
                    $pt = $(if ($a.Contains('engPoints')) { [int]$a['engPoints'] } else { 0 })
                    if (-not $a.Contains('medalsToldAt') -or [int]$a['medalsToldAt'] -ne $pt) {
                        $a['medalsToldAt'] = $pt
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Rare Specimens marked on the map: collect 2 for the bonus'
                    }
                }
            }
            'engineerStuck' {
                if ($a -and $a.kind -eq 'mission' -and -not $a.outcome) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'The engineer got stuck: the game moved it on' }
            }
            'convoyDelivered' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('convoys')) { $a['convoys'] = 0 }
                    $a['convoys']++
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Convoy $($a['convoys']) delivered"
                }
            }
            'convoyMine' {
                if ($a -and $a.kind -eq 'mission') {
                    if (-not $a.Contains('mines')) { $a['mines'] = @{ disarmed = 0; shot = 0; detonated = 0 } }
                    $k = @{ 'Disarmed successfully' = 'disarmed'; 'Destroyed via damage' = 'shot'; 'Detonated' = 'detonated' }[$m.Groups['how'].Value]
                    $a['mines'][$k]++
                }
            }
            'relicRound' {
                if ($a) {
                    # (2026-12-18, the owner: "by itself for both relic screen and rivens") The rewards are on the screen
                    # from now on (Pantheon.RelicScreen.psm1). (2026-12-26) This line often reaches the disk only when
                    # the screen closes, so the helper no longer waits for it: it judges by it what it has read.
                    $o = $(if ($a.Contains('relicOpen')) { $a['relicOpen'] } else { $null })
                    if ($o -and -not $o.got -and -not $o.closed) { $o.got = [long]$at; if ($o.iconAt -lt [long]$at - 1000) { $o.rewards = 0 } }
                    $a['relicScreenAt'] = $null
                    $a.fissure = $true; $a.relicRounds++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text "Relic round $($a.relicRounds): rewards shown"
                    if ([string]$a.missionType -in $script:LiveEndlessTypes) {
                        $fb = Get-PantheonLiveFissureBonus -Rounds $a.relicRounds
                        $up = @($fb.boosters.Keys | Where-Object { $fb.boosters[$_] -gt 1 } | ForEach-Object { "$_ $($fb.boosters[$_])x" })
                        if ($fb.last) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text ("Fissure bonus: $($fb.last)" + $(if ($up.Count) { ' (now ' + ($up -join ', ') + ')' } else { '' })) }
                    }
                }
            }
            'relicNone' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text 'No reward from a relic of your own this round' }
            'relicRoll' {
                $item = ConvertTo-PantheonLiveItemName -Key $m.Groups['item'].Value
                if ($a -and $a.kind -eq 'mission') { [void]$a.relicRolls.Add($item) }
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text "Your relic's reward: $item"
            }
            'relicRefine' {
                # The chosen relic loads within a few seconds of the choice; a later load is another player's.
                # The era must match too (T1 Lith .. T6 Omnia, the shared vocabulary's relicEra): the others' relics load at
                # the same time. (normalise A, 2026-12-19: was its own list of four, so Requiem gave none and Omnia "Lith".)
                $e = $Live.relicEvent
                $era = [string](Get-PantheonVocabName relicEra ('T' + $m.Groups['tier'].Value))
                if ($e -and ($at - $e.at) -lt 15000 -and $e.text -notmatch '\)$' -and $era -and $e.text -like "Relic chosen: $era *") {
                    $e.text += ' (' + (Get-PantheonVocabName relicRefinement $m.Groups['ref'].Value) + ')'
                }
            }
            'rankAsk' { $Live['rankAsk'] = @{ title = $m.Groups['title'].Value.Trim(); syn = $m.Groups['syn'].Value.Trim(); cost = $m.Groups['cost'].Value; at = $at } }
            'rankDone' {
                $rk = $(if ($Live.Contains('rankAsk')) { $Live['rankAsk'] } else { $null })
                if ($rk -and ($at - [long]$rk.at) -le 60000) { $Live['rankAsk'] = $null; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Ranked up with $($rk.syn): $($rk.title) ($($rk.cost) standing)" }
                else { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Ranked up with a syndicate: a new title' }
            }
            'nightwalk' { if ($a -and $a.kind -eq 'mission') { $a['nightwalk'] = $true } }
            'wrongCulprit' {
                # Which mystery: the name logged just before, else the hub the player stands in. The next try opens at the
                # daily reset, 00:00 UTC, worked out from the line's own time.
                $mk = $(if ($Live.Contains('mysteryAt') -and $Live['mysteryAt'] -and ($at - [long]$Live['mysteryAt'].at) -le 15000) { $Live['mysteryAt'].key } else { $null })
                if (-not $mk -and $a) { foreach ($k in $script:LiveFornaxMysteries.Keys) { if ($script:LiveFornaxMysteries[$k].hub -eq $a.name) { $mk = $k } } }
                $mn = $(if ($mk) { " for $($script:LiveFornaxMysteries[$mk].name)" } else { '' })
                if ($rule.right) {
                    if ($mk -and $Live.Contains('accuseLock') -and $Live['accuseLock'].Contains($mk)) { $Live['accuseLock'].Remove($mk) }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Culprit identified$($mn): you can now confront the guilty party" -Notify
                }
                else {
                $wait = ''
                if ($at -gt 0) {
                    # (normalise A) The reset from the shared time module (as the page's PantheonTime.nextUtcDay).
                    $left = [TimeSpan]::FromMilliseconds((Get-PantheonNextUtcDay $at) - $at)
                    $wait = ' (in {0} h {1} min)' -f [int][math]::Floor($left.TotalHours), $left.Minutes
                    if ($mk) { if (-not $Live.Contains('accuseLock')) { $Live['accuseLock'] = @{} }; $Live['accuseLock'][$mk] = [long]($at + $left.TotalMilliseconds) }
                }
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Wrong culprit$($mn): you can accuse again after the daily reset$wait" -Notify
                }
            }
            'relicUpgradeAsk' { $Live['refineAsk'] = @{ relic = $m.Groups['relic'].Value; tier = $m.Groups['tier'].Value; cost = [int]($m.Groups['cost'].Value -replace ',', ''); at = $at } }
            'relicUpgradeDone' {
                $ra = $(if ($Live.Contains('refineAsk')) { $Live['refineAsk'] } else { $null })
                if ($ra -and ($at - $ra.at) -le 15000) {
                    $Live['refineAsk'] = $null
                    if (-not $Live.Contains('refines')) { $Live['refines'] = @{ count = 0; traces = 0 } }
                    $Live.refines.count++; $Live.refines.traces += $ra.cost
                    $tier = (Get-Culture).TextInfo.ToTitleCase($ra.tier.ToLower())
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'relic' -Text "Relic refined: $($ra.relic) to $tier, $($ra.cost) Void Traces ($($Live.refines.count) this session, $('{0:N0}' -f $Live.refines.traces) traces)"
                }
            }
            'nightwaveRank' {
                $got = @([regex]::Matches($line, '"ItemType":"(?<t>[^"]+)","ItemCount":(?<n>\d+)') | ForEach-Object {
                    $k = ($_.Groups['t'].Value -split '/')[-1]
                    $nm = $(if ($k -match '^Nora\w*Creds?$') { "Nora's Creds" } else { ConvertTo-PantheonLiveItemName -Key $k })
                    "$($_.Groups['n'].Value) $nm" })
                $inc = [int]$m.Groups['inc'].Value
                Add-PantheonLiveEvent -Live $Live -At $at -Kind 'challenge' -Notify -Text ("Nightwave rank $($m.Groups['lvl'].Value) reached" + $(if ($inc -gt 1) { " (+$inc)" } else { '' }) + $(if ($got.Count) { ': ' + ($got -join ', ') } else { '' }))
            }
            'relicOpened' {
                if ($a -and $a.kind -eq 'mission') {
                    $a.relicsOpened++
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'fissure' -Text "Relic closed ($($a.relicsOpened) this mission): you got a buff"
                    $Live.openEvent = $Live.events[$Live.events.Count - 1]
                }
            }
            'relicBonus' {
                $e = $Live.openEvent
                $gear = @{ Primary = 'you got a primary weapon buff'; Secondary = 'secondary weapon: more damage and unlimited ammo'; Melee = 'you got a melee weapon buff'; Warframe = 'ability range and strength doubled' }[$m.Groups['kind'].Value]   # the Warframe one in the game's words
                if ($e -and $gear -and ($at - $e.at) -lt 5000) { $e.text = $e.text -replace 'you got a buff$', $gear }
            }
            'self' { $Live.self = $m.Groups['who'].Value }
            'wayOut' {
                $pos = @($m.Groups['p'].Value -split ',' | ForEach-Object { $v = 0.0; if ([double]::TryParse($_.Trim(), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { [math]::Round($v, 2) } })
                if ($a -and $a.kind -eq 'mission' -and $a.state -ne 'ended' -and $pos.Count -eq 3) { $a['wayOut'] = @{ at = [long]$at; pos = $pos } }
            }
            'wayOutIn' {
                # Each player's first time only: they step out and in again while they wait.
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing') {
                    if (-not $a.Contains('wayOutIn')) { $a['wayOutIn'] = @{} }
                    if (-not $a['wayOutIn'].ContainsKey($m.Groups['av'].Value)) {
                        $w = Get-PantheonLiveBodyWho -Live $Live -Body $m.Groups['av'].Value; $a['wayOutIn'][$m.Groups['av'].Value] = $w
                        Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text $(switch ($w) { 'you' { 'You reached the way out' } 'mate' { 'A squad mate reached the way out' } default { 'Someone reached the way out' } }) -Each -Who $w -Pos $(if ($a.Contains('wayOut')) { $a['wayOut'].pos } else { $null })
                    }
                }
            }
            'hackedBy' {
                if ($a -and $a.kind -eq 'mission') {
                    $w = Get-PantheonLiveBodyWho -Live $Live -Body $m.Groups['av'].Value
                    $a['hackedBy'] = @{ at = [long]$at; who = $w }
                    $one = $(switch ($w) { 'you' { 'You' } 'mate' { 'A squad mate' } default { 'Someone' } })
                    # A Fornax vault takes three presses for its code, then the data's own console (told with the vault).
                    if ($a.missionType -eq 'MT_INTEL') {
                        $a['codePress'] = [int]$a['codePress'] + 1
                        if ($a['codePress'] -le 3) { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'other' -Text "$one pressed a code console ($($a['codePress']))" -Who $w }
                    }
                    else { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'other' -Text "$one hacked a console" -Who $w }
                }
            }
            'thingAt' {
                # A thing the game names with its own place (the rule says which).
                $pos = @($m.Groups['p'].Value -split ',' | ForEach-Object { $v = 0.0; if ([double]::TryParse($_.Trim(), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { [math]::Round($v, 2) } })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3) {
                    switch ($rule.what) {
                        'area' {
                            # The places come on lines of their own, just after the marker's; the first is the area's.
                            if ($a.Contains('areaAt') -and $a['areaAt'] -and [math]::Abs($at - [long]$a['areaAt']) -le 2000) { $a['areaAt'] = [long]0; $a['dronesAt'] = @{ at = [long]$at; pos = $pos }; Set-PantheonLiveMapField -Live $Live -At $at -Starts 'Drone phase' -Fields @{ pos = $pos } }
                        }
                        'treasurer' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'boss' -Text 'An Aristocrat Treasurer is here' -Pos $pos }
                        'deacon' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'boss' -Text 'A Deacon stands here' -Pos $pos }
                        'scanner' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text $(if ($m.Groups['k'].Value -eq 'CHARGED') { 'Scanner charged' } elseif ($m.Groups['k'].Value -eq 'AVAILABLE') { 'Scanner no longer needed' } else { 'Scanner chosen: charge it here' }) -Pos $pos }
                        'arena' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'boss' -Text "The Archon's arena" -Pos $pos }
                        'launcher' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'pickup' -Text 'A rocket launcher was dropped' -Pos $pos }
                        'mech' { Set-PantheonLiveMapField -Live $Live -At $at -Starts 'Enemy Necramech' -Fields @{ pos = $pos }; $a['mechAt'] = @{ at = [long]$at; pos = $pos } }
                        'gruzzling' { Set-PantheonLiveMapField -Live $Live -At $at -Starts 'A Gruzzling is here' -Fields @{ pos = $pos }; $a['gruzzlingAt'] = @{ at = [long]$at; pos = $pos } }
                    }
                }
            }
            'swarmBoss' { if ($a -and $a.kind -eq 'mission') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text $rule.say -Notify } }
            'openJob' { Add-PantheonLiveOpenJobLine -Live $Live -Rule $rule -M $m -At $at }
            'defenseEnd' { if ($a -and [string]$a.missionType -eq 'MT_DEFENSE') { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'defence' -Text $rule.say } }
            'mapVoice' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text $rule.say }
            'rescue' {
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing') {
                    switch ($m.Groups['k'].Value) {
                        'SaveHostageTimer' { if (-not $a.Contains('wardensAt')) { $a['wardensAt'] = [long]$at; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Wardens are coming: free the hostage before the timer runs out" -Notify } }
                        'No hostage in this cell' { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'This cell is empty: the hostage is in another' }
                        'Hostage found' { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'objective' -Text "The hostage's cell"; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Hostage freed: lead them to extraction' }
                    }
                }
            }
            'areaMarked' { if ($a -and $a.kind -eq 'mission') { $a['areaAt'] = [long]$at } }
            'guarded' {
                $pos = @($m.Groups['p'].Value -split ',' | ForEach-Object { $v = 0.0; if ([double]::TryParse($_.Trim(), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$v)) { [math]::Round($v, 2) } })
                if ($a -and $a.kind -eq 'mission' -and $pos.Count -eq 3) {
                    if (-not $a.Contains('guarded')) { $a['guarded'] = New-Object System.Collections.ArrayList }
                    if ($m.Value -match '^Moving' -and $a['guarded'].Count) { $a['guarded'][$a['guarded'].Count - 1] = @{ at = $at; pos = $pos } }   # (1999: the same target, let down to where it is defended)
                    elseif ($a['guarded'].Count -lt 20) { [void]$a['guarded'].Add(@{ at = $at; pos = $pos }) }
                }
            }
            'petOwner' {
                if ($m.Groups['died'].Success) { $Live['petDied'] = @{ id = $m.Groups['id'].Value; at = $at } }
                else {
                    if (-not $Live.Contains('petOwners')) { $Live['petOwners'] = @{} }
                    $id = $m.Groups['id'].Value; $pet = $Live['petOwners'][$id]
                    if (-not $pet) { $pet = @{ body = ''; kind = ''; gone = $false; at = $at }; $Live['petOwners'][$id] = $pet }
                    if ($m.Groups['kind'].Success) { $pet.kind = $m.Groups['kind'].Value }
                    if ($m.Groups['owner'].Success) { $pet.body = $m.Groups['owner'].Value; $pet.gone = $false; $pet.at = $at }
                    if ($m.Groups['gone'].Success) { $pet.gone = $true }
                    elseif ($pet.kind -ceq 'CatbrowPet' -and $pet.body -and $a -and $a.kind -eq 'mission') {
                        # A vulpaphyla that went into its small form is whole again, in a new body.
                        $o = Get-PantheonLiveBodyPlayer -Live $Live -Body $pet.body
                        $d = @($a.downs | Where-Object { $o -and $_.owner -eq $o -and $_.how -eq 'downed' -and -not $_.revivedAt -and $_.at -lt $at -and $_.who -cmatch ' Vulpaphyla$' })
                        if ($d.Count) { foreach ($x in $d) { $x.revivedAt = $at }; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$(Get-PantheonLiveFallenName -Live $Live -A $a -Down $d[-1]) came back" }
                    }
                }
            }
            'respawn' {
                if ($a -and $a.kind -eq 'mission') {
                    Complete-PantheonLiveRespawn -Live $Live -A $a -Who ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim() -At $at
                }
            }
            'down' {
                if ($a -and $a.kind -eq 'mission') {
                    $who = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                    # (2026-12-25) A player bled out is written by the body ("TennoAvatar3080 was killed by").
                    if ($who -match '^TennoAvatar\d+$') { $body = Get-PantheonLiveBodyPlayer -Live $Live -Body $who; if ($body) { $who = $body } }
                    $isPlayer = ($a.players -contains $who) -or ($Live.self -and $who -eq $Live.self)
                    # Enemies turned to the player's side (a Drowner Soldato, Railjack crew) are written the same way: only
                    # players and companions are kept. A companion is any other name: an "...Avatar12" or its given name.
                    if (-not $isPlayer -and (($who -match ' ' -and $who -cnotmatch $script:LiveCompanionKind) -or ($who -match 'Avatar\d+$' -and $who -notmatch $script:LiveCompanionBody))) { break }
                    # (2026-12-28) An excavator leaves its site "killed" by the site itself: no companion.
                    if (-not $isPlayer -and $who -ceq 'Excavator') { break }
                    $what = $(if ($isPlayer) { 'player' } else { 'companion' })
                    # (2026-12-25) Where a target is guarded, a name that is no player and no companion's type is that target's
                    # ("Vitreum was killed by 98 / 100 damage": the mission failed a millisecond later).
                    if (-not $isPlayer -and $a.Contains('guarded') -and $who -notmatch 'Avatar\d+$' -and $who -cnotmatch $script:LiveCompanionKind -and $who -cnotmatch '^(Atomicycle|Laika|Venari|Hound)$') {
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text $(if ($m.Groups['how'].Value -eq 'killed') { 'The defense target was lost' } else { 'The defense target is down: defend it' }) -Notify
                        break
                    }
                    # (2026-12-25) A bare name is a companion's given name only once every player is known by name: else
                    # it is not told whose it is.
                    if (-not $isPlayer -and $who -notmatch 'Avatar\d+$' -and $who -cnotmatch $script:LiveCompanionKind -and $who -cnotmatch '^(Atomicycle|Laika|Venari|Hound)$' -and
                        (-not $Live.self -or -not $a.players.Count)) { $what = 'unknown' }
                    # (2026-12-25) As a companion dies the game also writes its owner as killed, with no attacker: when the
                    # companion's own line came first, this one is let go (the other order: see 'companionDied').
                    $pd = $(if ($Live.Contains('lastPetDeath')) { $Live['lastPetDeath'] } else { $null })
                    if ($pd -and $pd.owner -eq $who -and $m.Groups['how'].Value -eq 'killed' -and -not $m.Groups['src'].Success -and -not $m.Groups['with'].Success -and [math]::Abs($at - $pd.at) -le 1000) { break }
                    $by = $m.Groups['src'].Value -replace '\|ENEMY\|', '' -replace '\s+', ' '
                    $by = $by.Trim(); $with = $m.Groups['with'].Value -creplace '^HMTau\s+(?=[A-Z])', ''
                    if ($by -cmatch '^using an? (?<w>\S+)$') { $by = ''; $with = $Matches['w'] }   # (an attacker written with no name at all)
                    # (2026-12-27) Hurt by one's own weapon or ability: the line names the same player twice.
                    if ($isPlayer -and $by -and ($by -replace '[\uE000-\uF8FF]', '').Trim() -eq $who) { $by = $(if ($Live.self -and $who -eq $Live.self) { 'your own damage' } else { 'their own damage' }) }
                    # (2026-12-14) The game writes a Hokra as "Hokra-Sten" here; everywhere else Heimdall says "Hokra Sten".
                    $by = $by -creplace '^Hokra-(?=[A-Z])', 'Hokra '
                    # (2026-12-14) A hazard of the level, named by its place in it ("/Layer2/Layer38/Prefab13/DamageTrigger1", with
                    # "Damage Trigger"): told as a hazard, its path and weapon dropped.
                    if ($by -match '^/\S*DamageTrigger\d*$') { $by = 'a hazard in the level'; $with = '' }
                    elseif ($by -match '^/(Layer|Lotus)') { $by = '' }   # (any other path of the level says nothing to a player)
                    # (2026-12-18, the play watch: "with Chemical Type AScript Damage Trigger", "with Toxin Eximus Fumes Damage
                    # Trigger") A cloud's trigger in words: the Hell-Scrub's Techrot gas, a Toxic Eximus's fumes.
                    $dtWords = @{ 'ChemicalTypeAScriptDamageTrigger' = 'Techrot gas'; 'ToxinEximusFumesDamageTrigger' = 'its toxic fumes' }
                    if ($dtWords.ContainsKey($with.Trim())) { $with = ''; if ($by) { $by = "$by, $($dtWords[$m.Groups['with'].Value.Trim()])" } else { $by = $dtWords[$m.Groups['with'].Value.Trim()] } }
                    # (2026-12-13, Hell-Scrub) An enemy's own body ("Infested1999 Ancient Powersuit") is not a weapon: dropped.
                    # (2026-12-16, asked: "Disruption Nox Rifle" should read "Nox Rifle") A Disruption Demolyst's weapon is
                    # named by its mission ("DisruptionNoxRifle"): the mission's word taken off.
                    if ($with -cmatch '^Disruption(?=[A-Z])') { $with = $with.Substring(10) }
                    if ($with -match 'Powersuit\s*$') { $with = '' }
                    # An enemy's own avatar ("InfestedBabau1999AvatarLeader"): the attack is that enemy's, named in words.
                    elseif ($with -cmatch '^[A-Z]\w*?Avatar(Leader)?\d*\s*$') {
                        $owner = ($with.Trim() -creplace '(Avatar(Leader)?)?\d*$', '' -creplace '\d+', '' -creplace '([a-z])([A-Z])', '$1 $2').Trim()
                        # (2026-12-26) An owner that only says the attacker again is left out ("Sump Interdictor from a HMTau
                        # Interdictor", "Liminus from a Vampyric Liminus", the twins from "a Sentient Twin").
                        $owner = ($owner -creplace '^HMTau\s*', '').Trim()
                        $again = $owner -match '^Sentient Twin' -or @($owner -split ' ' | Where-Object { $by -match ('\b' + [regex]::Escape($_) + '\b') }).Count -gt 0
                        if ($owner -and -not $again) { $named = ConvertTo-PantheonLiveCodeName -Code ($owner -replace ' ', ''); $by = $(if ($by) { "$by from an $named" } else { "an $named" }) -creplace '(?<=^| )an (?=[^AEIOUaeiou])', 'a ' }
                        $with = ''
                    }
                    # (2026-12-13, the twins of Fornax) An attack named by its code ("SentientTwinSavageLeapBeamTrig", the
                    # same as its "using"): in words, and the "with" dropped.
                    # (2026-12-14) "HMThumperProximityMineProjectile", the Thumper's mine: its "HM" prefix dropped first.
                    # (2026-12-26) "HMTau Interdictor": a Fornax enemy's name with its code's prefix.
                    $by = $by -creplace '^HMTau\s+(?=[A-Z])', '' -creplace '^JELDRIN & ZOFF$', 'Jeldrin & Zoff'
                    if ($by -cmatch '^HM(?=[A-Z][a-z])') { if ($with -eq $by) { $with = '' }; $by = $by.Substring(2) }
                    if ($by -cmatch '^[A-Z][a-z]+(?:[A-Z][a-z0-9]*){2,}$') {
                        if ($with -eq $by) { $with = '' }
                        $by = ($by -creplace '(?<=.)(ScriptTrigger|Trig|Trigger|Proj|Projectile|Damage|Fx)+$', '' -creplace '^SentientTwins?', 'Twins ' -creplace '^Tsc(?=[A-Z])', '' -creplace '([a-z0-9])([A-Z])', '$1 $2').Trim()
                        $by = $(if ($by -cmatch '^Twins ') { "the twins' " + $by.Substring(6).ToLower() } elseif ($by -cmatch 'Valve|Gas Container|Gas Canister|Vial|Flame Wall') { $with = ''; ConvertTo-PantheonLiveWeaponText -With ($by -replace ' ', '') }
                            else { $bn = ConvertTo-PantheonLiveCodeName -Code ($by -replace ' ', ''); $(if ($bn -cmatch '^[AEIO]') { 'an ' } else { 'a ' }) + $bn })
                    }
                    $d = @{ who = $who; what = $what; how = $m.Groups['how'].Value; at = $at; by = $by; level = $(if ($m.Groups['lvl'].Success) { [int]$m.Groups['lvl'].Value } else { $null }); with = $with; revivedAt = [long]0; owner = $(if ($what -eq 'companion') { Get-PantheonLivePetOwner -Live $Live -Who $who -At $at } else { '' }) }
                    [void]$a.downs.Add($d)
                    if ($d.owner -and $d.how -eq 'killed' -and $pd -and $pd.owner -eq $d.owner -and [math]::Abs($at - $pd.at) -le 1000) {
                        # Its owner's line came first, without the name: this one says more and takes its place.
                        foreach ($list in $Live.events, $a['mapEvents']) { if ($list) { for ($j = $list.Count - 1; $j -ge 0; $j--) { if ($list[$j].at -eq $pd.at -and $list[$j].text -cmatch "(^Your|'s) companion died$") { $list.RemoveAt($j); break } } } }
                    }
                    # (2026-12-15, the owner: "I don't have a Smeeta equipped") The line names a companion by its kind only, never whose:
                    # told as the squad's, not as the player's, unless other lines tie it to its owner.
                    $name = Get-PantheonLiveFallenName -Live $Live -A $a -Down $d
                    $verb = $(if ($d.how -eq 'killed') { $(if ($what -ne 'companion') { $(if ($name -eq 'You') { 'were killed' } else { 'was killed' }) } elseif ($by) { 'was killed' } else { 'died' }) } else { $(if ($name -eq 'You') { 'were downed' } else { 'was downed' }) })
                    if ($name -like '*Atomicycle' -and $d.how -eq 'killed') { $verb = 'was wrecked' }
                    $src = New-Object System.Collections.ArrayList   # (a list built step by step: PS 5.1 drops an @() of empty $(if) parts)
                    if ($d.level) { [void]$src.Add("level $($d.level)") }; if ($by) { [void]$src.Add($by) }
                    $withText = ConvertTo-PantheonLiveWeaponText -With $with
                    $text = "$name $verb" + $(if ($src.Count) { ' by ' + ($src -join ' ') } else { '' }) + $(if ($withText) { " (with $withText)" } else { '' })
                    $notify = ($what -eq 'player' -and $name -ne 'You')
                    # (2026-12-13, the owner's tank hunt) A named copy of a companion (a clone, "Laika", "Hound") dies outright
                    # over and over: its death is told once a minute at most (each is still kept in downs).
                    $quiet = $false
                    if ($what -eq 'companion' -and $d.how -eq 'killed' -and $who -notmatch 'Avatar\d+$') {
                        if (-not $a.Contains('copyDeathAt')) { $a['copyDeathAt'] = @{} }
                        $quiet = $a['copyDeathAt'].ContainsKey($who) -and ($at - [long]$a['copyDeathAt'][$who]) -lt 60000
                        if (-not $quiet) { $a['copyDeathAt'][$who] = $at }
                    }
                    # (2026-12-14, the owner's ask) Repeats folded into one line with a count (the once-a-minute rule above
                    # no longer drops a copy's deaths: each is counted).
                    $quiet = $false
                    if ($notify) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $text -Notify -Fold "$name $verb" -FoldKey "$who|$($d.owner)|$verb" } else { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $text -Fold "$name $verb" -FoldKey "$who|$($d.owner)|$verb" }
                }
            }
            'revive' {
                # Only a revive that ends a down is told: the game also writes one when a body is set up again.
                if ($a -and $a.kind -eq 'mission') {
                    $tenno = $m.Groups['avatar'].Value -eq 'TennoAvatar'
                    # (2026-12-14, the owner hosting) Whose body it is, from the avatar list: that player's down is the one closed.
                    $rwho = $(if ($tenno -and $a.avatars.Contains($m.Groups['full'].Value)) { ([string]$a.avatars[$m.Groups['full'].Value] -replace '[\uE000-\uF8FF]', '').Trim() } else { '' })
                    $Live['lastRevive'] = @{ at = $at; who = $rwho; event = $null }
                    $d = $null; $body = $m.Groups['full'].Value
                    $same = @($a.downs | Where-Object { $_.how -eq 'downed' -and -not $_.revivedAt -and $_.who -eq $body })
                    if ($same.Count) { $d = $same[-1] }
                    # (2026-12-25) A companion written by its type: its body's kind and owner tell which one is up, and whose it was.
                    $bodyOwner = ''; $bodyKind = ''
                    if (-not $tenno -and $body -match '^(?<k>\w+?)Avatar\d+$') { $bodyKind = $Matches['k']; $bodyOwner = Get-PantheonLivePetOwner -Live $Live -Who $body -At $at }
                    if (-not $d -and $bodyOwner) {
                        $open = @($a.downs | Where-Object { $_.what -eq 'companion' -and $_.how -eq 'downed' -and -not $_.revivedAt -and (Get-PantheonLivePetKind -Who $_.who) -ceq $bodyKind })
                        $his = @($open | Where-Object { $_.owner -eq $bodyOwner }); $free = @($open | Where-Object { -not $_.owner })
                        if ($his.Count) { $d = $his[-1] } elseif ($free.Count -eq 1) { $d = $free[0]; Set-PantheonLiveDownOwner -Live $Live -A $a -Down $d -Owner $bodyOwner }
                    }
                    for ($i = $a.downs.Count - 1; -not $d -and $i -ge 0; $i--) {
                        $x = $a.downs[$i]
                        if ($bodyOwner -and $x.owner -and $x.owner -ne $bodyOwner) { continue }
                        if ($bodyKind -and $x.what -eq 'companion' -and $(if ($x.who -match 'Avatar\d+$') { $true } else { $xk = Get-PantheonLivePetKind -Who $x.who; $xk -and $xk -cne $bodyKind })) { continue }
                        if ($x.how -eq 'downed' -and -not $x.revivedAt -and ($x.what -eq 'unknown' -or ($x.what -eq 'player') -eq $tenno) -and (-not $rwho -or $x.who -eq $rwho)) { $d = $x; break }
                    }
                    if ($d) {
                        $d.revivedAt = $at
                        if ($d.what -eq 'unknown') { $d.what = $(if ($tenno) { 'player' } else { 'companion' }) }   # (the body revived tells)
                        $name = Get-PantheonLiveFallenName -Live $Live -A $a -Down $d
                        $rv ="$name " + $(if ($name -eq 'You') { 'were' } else { 'was' }) + ' revived'
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $rv -Fold $rv -FoldKey "$($d.who)|$($d.owner)|revived"
                        $Live.lastRevive.event = $Live.events[$Live.events.Count - 1]
                    }
                }
            }
            'secondChance' {
                if ($a) {
                    # (2026-12-14, the owner hosting) The host's log has every player's Second Chance: right after a revive of
                    # another player's body (the same moment), it is theirs: that revive's line says so, and no "You" line.
                    $lr = $(if ($Live.Contains('lastRevive')) { $Live['lastRevive'] } else { $null })
                    if ($lr -and $lr.who -and -not ($Live.self -and $lr.who -eq $Live.self) -and ($at - $lr.at) -le 200) {
                        if ($lr.event) { $lr.event.text = "$($lr.who) came back with Second Chance" } else { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$($lr.who) came back with Second Chance" }
                    } else {
                        $a.secondChances++
                        for ($i = $a.downs.Count - 1; $i -ge 0; $i--) { $x = $a.downs[$i]; if ($x.what -eq 'player' -and $Live.self -and $x.who -eq $Live.self -and -not $x.revivedAt) { $x.revivedAt = $at; break } }
                        Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text 'You came back with Second Chance'
                    }
                }
            }
            'companionDied' {
                # (2026-12-14) The game can write one death twice (the same ID, 11 ms apart): told once.
                $pd = $(if ($Live.Contains('lastPetDeath')) { $Live['lastPetDeath'] } else { $null })
                if ($pd -and $pd.id -eq $m.Groups['id'].Value -and ($at - $pd.at) -le 2000) { break }
                $owner = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                $Live['lastPetDeath'] = @{ id = $m.Groups['id'].Value; at = $at; owner = $owner }
                if ($a -and $a.kind -eq 'mission') {
                    # (2026-12-25) About a second after its down a vulpaphyla turns into its small form, written as a death with
                    # its owner's name: no loss, but it tells whose it is.
                    $vulp = @($a.downs | Where-Object { $_.how -eq 'downed' -and -not $_.revivedAt -and $_.who -cmatch ' Vulpaphyla$' -and ($at - $_.at) -ge 500 -and ($at - $_.at) -le 1500 -and (-not $_.owner -or $_.owner -eq $owner) })
                    if ($vulp.Count) { Set-PantheonLiveDownOwner -Live $Live -A $a -Down $vulp[-1] -Owner $owner; break }
                    $a.companionDeaths++
                    # The game also writes the owner as "killed" at the same moment, with no attacker: that was the companion.
                    for ($i = $a.downs.Count - 1; $i -ge 0; $i--) {
                        $x = $a.downs[$i]
                        if ($x.who -eq $owner -and $x.how -eq 'killed' -and -not $x.by -and -not $x.with -and [math]::Abs($at - $x.at) -le 1000) {
                            $a.downs.RemoveAt($i)
                            if ($a.Contains('mapEvents')) { for ($j = $a['mapEvents'].Count - 1; $j -ge 0; $j--) { $me = $a['mapEvents'][$j]; if ($me.at -eq $x.at -and $me.kind -eq 'down' -and $me['who'] -in 'you', 'mate') { $a['mapEvents'].RemoveAt($j); break } } }
                            for ($j = $Live.events.Count - 1; $j -ge 0; $j--) { if ($Live.events[$j].at -eq $x.at -and $Live.events[$j].kind -eq 'squad') { $Live.events.RemoveAt($j); break } }
                            break
                        }
                    }
                    # (2026-12-25) Told already by the line with its given name and what killed it (either can come first).
                    if (@($a.downs | Where-Object { $_.what -eq 'companion' -and $_.how -eq 'killed' -and $_.owner -eq $owner -and [math]::Abs($at - $_.at) -le 1000 }).Count) { break }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text $(if ($Live.self -and $owner -eq $Live.self) { 'Your companion died' } else { "$owner's companion died" })
                }
            }
            'playerLeft' {
                $who = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '').Trim()
                # The game unregisters the player's own body at every load: only another player leaving a mission is told.
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $who -and $who -ne $Live.self -and ($a.players -contains $who) -and -not ($a.left -contains $who)) {
                    [void]$a.left.Add($who)
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text "$who left the squad" -Notify
                }
            }
            'hostLeaves' {
                if ($a -and $a.kind -eq 'mission') { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text 'You leave as host; the squad goes on, and hosting passes to one of them' }
            }
            'migrationStart' { $Live['migrating'] = $at }
            'migrationKills' {
                # (2026-12-27) As a client leaves, the host's game hands over too, up to 1.1 s after the mission is closed (6 of 7
                # such missions in the kept logs): the squad's kills, the only count a client's log has.
                $mk = $(if ($a -and $a.kind -eq 'mission') { $a } else { $Live.previous }); $mn = [int]$m.Groups['n'].Value
                if ($mn -gt 0 -and $mk -and $mk.kind -eq 'mission' -and $mk.Contains('pop') -and $mk.pop -and [int]$mk.pop.spawned -eq 0 -and (-not $mk.endedAt -or ($at - [long]$mk.endedAt) -le 5000)) {
                    $mk['killsTold'] = $mn
                    if ($mk.endedAt) { $mk.pop.gone = $mn; break }
                }
                # The kills so far, as the new host's game counts them: the count goes on from there (it never goes back).
                if ($Live.Contains('migrating') -and $Live['migrating'] -and $a -and $a.kind -eq 'mission' -and $a.Contains('pop') -and $a.pop) {
                    $n = [int]$m.Groups['n'].Value
                    if ($n -gt [int]$a.pop.gone) { $a.pop.gone = $n; Add-PantheonLiveKillSample -Activity $a -At $at }
                }
            }
            'migration' {
                $Live['migrating'] = $null
                # The game writes this a few seconds after every level load too: only one well into a mission counts.
                if ($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $at -and $a.startedAt -and ($at - $a.startedAt) -gt 30000) { $a.migrations++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'squad' -Text 'Host migration' -Notify }
            }
            'jesters' {
                if ($a) { $a.jesters = [int]$m.Groups['n'].Value; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "$($a.jesters) Jesters in this mission" }
            }
            'scrubber' {
                if ($a -and $a.kind -eq 'mission') {
                    if ($m.Groups['what'].Value -eq 'LastChance') { $a.scrubberWarnings++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'A Hell-Scrub is about to be overtaken: a Techrot Babau in about 15 s' -Notify }
                    else { $a.babau++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Hell-Scrub overtaken: a Techrot Babau spawned ($($a.babau) this mission)" }
                }
            }
            'bypassKey' {
                # (2026-12-25) Its place, with the life support capsule it comes from ("... Created by Capsule ID3"): for the map.
                $pos = @([regex]::Matches($m.Groups['p'].Value, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
                if ($a -and $a.endedAt) { break }
                if ($a -and $pos.Count -eq 3) { Add-PantheonLiveMapEvent -Live $Live -At $at -Kind 'pickup' -Text "Bypass key dropped ($([int]$a.bypassKeys + 1))" -Pos $pos }   # (the feed's own words: the event below joins this one)
                # (2026-12-28) The key comes out of the capsule as it opens for use: the one place of a capsule in the log.
                if ($a -and $pos.Count -eq 3) { $a['keysAt'] = @(@($a['keysAt'] | Where-Object { $_ }) + , $pos) }
                if ($a -and $pos.Count -eq 3 -and $line.Contains(' Created by Capsule ')) { $a['capsuleKeyAt'] = @{ at = [long]$at; pos = $pos }; Set-PantheonLiveMapField -Live $Live -At $at -Starts 'A life support capsule has landed' -Fields @{ pos = $pos } }
                if ($a) { $a.bypassKeys++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text "Bypass key dropped ($($a.bypassKeys))" }
            }
            'bypassUsed' {
                # The Tau survival's line for a bypass picked up; once or twice within seconds for one. (Read as a use until
                # 2026-12-12: the Kuva survival writes the same action line with its "Security Bypass picked up by" line.)
                if ($a -and (-not $a.bypassLastAt -or ($at - $a.bypassLastAt) -gt 30000)) { $a.bypassUsed++; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Security Bypass picked up' }
                if ($a) { $a.bypassLastAt = $at }
            }
            'bypassPick' {
                if ($a) {
                    $a.bypassUsed++; $a.bypassLastAt = $at
                    $who = $a.avatars[$m.Groups['av'].Value]
                    $strip = { param([string]$s) ($s -replace '[\uE000-\uF8FF]', '' -replace '\u00EE[\u0080-\u00BF][\u0080-\u00BF]', '').Trim() }
                    $mine = $who -and $Live.self -and (& $strip $who) -eq (& $strip ([string]$Live.self))
                    if ($mine) { $a.bypassMine++ }
                    # (2026-12-28) With one key lying about, the player who takes it stands at its place: one more for the map's coordinates.
                    $lying = @($a['keysAt'] | Where-Object { $_ })
                    if ($mine -and $lying.Count -eq 1) { Add-PantheonLivePlace -Activity $a -At $at -Pos $lying[0] }
                    if ($mine -and $lying.Count -gt 1) { Add-PantheonLivePlace -Activity $a -At $at -Pos $lying[-1] -Near }   # (the newest, as in 2 of 2: likely)
                    $a['keysAt'] = $(if ($lying.Count -le 1) { @() } else { $lying })   # (which of several was taken isn't known: none tells a place any more)
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text $(if ($mine) { 'You picked up a Security Bypass' } elseif ($who) { (& $strip $who) + ' picked up a Security Bypass' } else { 'Security Bypass picked up' })
                    if ($who) { foreach ($t in 'You picked up a Security', 'A squad mate picked up a Security') { Set-PantheonLiveMapField -Live $Live -At $at -Starts $t -Fields @{ who = $(if ($t[0] -eq 'Y') { 'you' } else { 'mate' }) } } }
                }
            }
            'bypassSpent' {
                if ($a -and (-not $a.bypassSpentAt -or ($at - $a.bypassSpentAt) -gt 5000)) {
                    $a.bypassSpent++
                    $a.fastUntil = [math]::Max([long]$a.fastUntil, [long]$at) + 60000
                    $left = [math]::Round(($a.fastUntil - $at) / 60000.0)
                    $strip = { param([string]$s) ($s -replace '[\uE000-\uF8FF]', '' -replace '\u00EE[\u0080-\u00BF][\u0080-\u00BF]', '').Trim() }
                    $who = & $strip $m.Groups['who'].Value
                    $mine = $Live.self -and $who -eq (& $strip ([string]$Live.self))
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text ($(if ($mine) { 'You used' } else { "$who used" }) + ' a Security Bypass: the reward clock runs at double speed for about ' + $(if ($left -le 1) { 'a minute' } else { "$left minutes" }))
                }
                if ($a) { $a.bypassSpentAt = $at }
            }
            'deathSquad' {
                if ($a) {
                    $syn = ConvertTo-PantheonSyndicateName $m.Groups['s'].Value
                    $a.deathSquads = [int]$a.deathSquads + 1
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text "$syn sent a death squad: it arrives in about 9 s" -Notify
                }
            }
            'deathSquadHere' {
                if ($a) { Add-PantheonLiveEvent -Live $Live -At $at -Kind 'alert' -Text "$(ConvertTo-PantheonSyndicateName $m.Groups['s'].Value)'s death squad is here" }
            }
            'larvling' {
                if ($a) { $a.larvlings = [int]$a.larvlings + 1; Add-PantheonLiveEvent -Live $Live -At $at -Kind 'boss' -Text 'A Kuva Larvling is here: a mercy on it makes a Kuva Lich' -Notify }
            }
            'alarmHacked' {
                if ($a) {
                    # The console hacked at the same moment is this panel: one event on the map, with who did it.
                    if ($a.Contains('mapEvents') -and $a['mapEvents']) {
                        for ($i = $a['mapEvents'].Count - 1; $i -ge 0 -and $at - [long]$a['mapEvents'][$i].at -le 1000; $i--) { if ($a['mapEvents'][$i].text -cmatch ' hacked a console$') { $a['mapEvents'].RemoveAt($i); break } }
                    }
                    Add-PantheonLiveEvent -Live $Live -At $at -Kind 'objective' -Text 'Alarm panel hacked'
                    if ($a.Contains('hackedBy') -and $a['hackedBy'] -and $at - [long]$a['hackedBy'].at -le 1000) { Set-PantheonLiveMapField -Live $Live -At $at -Starts 'Alarm panel hacked' -Fields @{ who = $a['hackedBy'].who } }
                }
            }
            'xp' {
                if ($a -and $a.kind -eq 'mission') {
                    $id = $m.Groups['id'].Value.ToLowerInvariant(); $slot = $m.Groups['slot'].Value; $xp = [int]$m.Groups['xp'].Value
                    $u = $null; foreach ($x in $a.used) { if ($x.itemId -eq $id) { $u = $x } }
                    if ($u) { $u.xp += $xp } else { [void]$a.used.Add(@{ slot = $slot; itemId = $id; xp = $xp }) }
                }
            }
            'portau' { Add-PantheonLivePortauLine -Live $Live -File $(if ($m.Groups['f'].Success) { $m.Groups['f'].Value } else { 'TauBetting' }) -Text $(if ($m.Groups['t'].Success) { $m.Groups['t'].Value } else { 'Message: Out: SETTINGS' }) -At $at }
            'screen' {
                $swf = $m.Groups['swf'].Value
                if ($swf -eq 'MatchResultTauPoker') { Close-PantheonLivePortau -Live $Live -At $at }
                $Live.screen = @{ name = $swf; at = $at }
                # The menu itself, made right after the command: that one is written now and then with no menu coming.
                if ($swf -eq 'TopMenu' -and $Live.escMenuAt -and $at - [long]$Live.escMenuAt -le 2000) { Open-PantheonLivePause -Activity $a -At ([long]$Live.escMenuAt) }
                if ($script:LiveInventoryScreens.ContainsKey($swf)) { $Live.inventoryScreen = @{ name = $script:LiveInventoryScreens[$swf]; at = $at } }
                if ($a) { if ($a.screens.ContainsKey($swf)) { $a.screens[$swf]++ } else { $a.screens[$swf] = 1 } }
                # (The game builds SurvivalReward and EndOfMatch many times inside a mission, so screens are counted, not put on the timeline.)
            }
        }
        } catch { }   # a line the rules cannot take is skipped; the lines after it are still read
    }
    if ($Live.tradeDirty -and -not $NoTrades) { Update-PantheonLiveTrades -Live $Live }
}

function Update-PantheonLiveTrades {
    # (s59, owner: "keep track of trades, both with vendors and players") Reads the kept trade and shop lines again
    # with the saved sessions' readers; a trade or purchase newly finished goes on the timeline.
    param($Live)
    $Live.tradeDirty = $false
    if ($Live.tradeText.Length -gt $script:LiveTradeTextMax -and -not $Live.tradeOpen) {
        $keep = $Live.tradeText.ToString(); $cut = $keep.IndexOf("`n", $keep.Length - [int]($script:LiveTradeTextMax / 2))
        [void]$Live.tradeText.Clear(); [void]$Live.tradeText.Append($keep.Substring($cut + 1))
    }
    if (-not $Live.logStartMs) { return }
    $text = $Live.tradeText.ToString()
    $key = { param($x) [string]$x.at + '|' + [string]$x.item + [string]$x.name }
    $before = @{}; foreach ($x in @($Live.trades) + @($Live.purchases)) { if ($x -and $x.outcome -eq 'done') { $before[(& $key $x)] = 1 } }
    try {
        $Live.trades = @(ConvertFrom-PantheonEeTrades -Text $text -StartMs $Live.logStartMs)
        $Live.purchases = @(ConvertFrom-PantheonEePurchases -Text $text -StartMs $Live.logStartMs)
    } catch { return }
    $side = {
        param($items, $plat, $credits)
        $bits = @(@($items) | Where-Object { $_ } | ForEach-Object { $_.name + $(if ($_['of']) { ' (' + $_['of'] + ')' } else { '' }) + $(if ($_.count -gt 1) { ' x' + $_.count } else { '' }) })
        if ($plat) { $bits += "$plat platinum" }
        if ($credits) { $bits += ([long]$credits).ToString('N0', [Globalization.CultureInfo]::InvariantCulture) + ' credits' }
        if ($bits.Count) { $bits -join ', ' } else { 'nothing' }
    }
    foreach ($tr in $Live.trades) {
        if ($tr.outcome -ne 'done' -or $before.ContainsKey((& $key $tr))) { continue }
        Add-PantheonLiveEvent -Live $Live -At $(if ($tr.doneAt) { $tr.doneAt } else { $tr.at }) -Kind 'trade' -Text ('Trade done' + $(if ($tr['with']) { ' with ' + $tr['with'] } else { '' }) + ': gave ' + (& $side $tr.gave $tr.platinumGave $tr.creditsGave) + '; got ' + (& $side $tr.got $tr.platinumGot $tr.creditsGot))
    }
    foreach ($pu in $Live.purchases) {
        if ($pu.outcome -ne 'done' -or $before.ContainsKey((& $key $pu))) { continue }
        $what = $(if ($pu.name) { $pu.name } else { ConvertTo-PantheonLivePurchaseName -Item ([string]$pu.item) })
        # (2026-12-18, the play watch: "Bought Kuva") A shop window of a hub's own look writes no amount and no price:
        # said so for a resource, whose amount matters.
        if ($pu.count -le 1) { $what = $what -creplace '^additional (?=.*\bslot)', 'an additional ' }   # ("Bought an additional mod config slot")
        if (-not $pu.name -and -not $pu.priceAmount -and [string]$pu.item -match '/MiscItems/') { $what += ' (the log gives no amount)' }
        Add-PantheonLiveEvent -Live $Live -At $pu.at -Kind 'purchase' -Text ($(if ($pu['gift']) { 'Given as a gift: ' } else { 'Bought ' }) + $(if ($pu.count -gt 1) { "$($pu.count) x " } else { '' }) + $what + $(if ($pu.priceAmount -and $pu.priceCurrency) { " for $([long]$pu.priceAmount * $(if ($pu['gift']) { [int]$pu.count } else { 1 })) $($pu.priceCurrency)" } else { '' }))
    }
}

# ---------- The boss bar on screen (plan 46, s59) ----------
# The helper looks at the game window about twice a second while a boss is coming, alive or just killed (from the
# log), and gives each look here: seen or not, and the bar's coloured length in pixels. A run of looks with the bar
# is a span: it opens at the first look that sees it and closes when it has not been seen for 2 seconds (the close
# time is the last look that saw it). Spans are matched to the log's bosses in Get-PantheonLiveView.

# ---------- (s59, plan 46) The objective panel's numbers, read from the screen ----------
# The log does not say life support, the targets' health, the glyphs, reactant or the Netracell's alert level: the
# panel at the top left shows them. PantheonVision.cs cuts the panel into characters and reads its numbers with
# shapes taught from the owner's pictures (helper\panel-glyphs.json); here they become each mode's values. A value is
# taken once two looks in a row agree (a misread character seldom repeats). Health-like values alert at 75, 50 and
# 25%, and more strongly under 20% (owner, 2026-12-10).
$script:PanelModes = @('survival', 'defense', 'mobiledefense', 'extermination', 'mirrordefense', 'interception', 'armageddon', 'alchemy', 'netracell', 'disruption', 'excavation', 'sabotage')
$script:PanelAlertSteps = @(75, 50, 25)
$script:PanelAlertLow = 20

function Test-PantheonLivePanelWindow {
    # Whether the panel is worth a look: a mission being played in a mode whose panel is read.
    param($Live)
    $a = $Live.activity
    return [bool]($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $a.objective.mode -in $script:PanelModes)
}

function ConvertTo-PantheonPanelValues {
    # One look's tokens (kind percent/fraction/timer/number; value, of; x, y in 1080-high pixels; after: on a line
    # that starts with words) as the mode's values: name -> @{ value; of }.
    param([string]$Mode, $Tokens)
    $t = @($Tokens | Sort-Object { $_.y }, { $_.x })
    $v = [ordered]@{}
    switch ($Mode) {
        'survival' {
            $p = @($t | Where-Object { $_.kind -eq 'percent' -and $_.x -lt 200 -and $_.value -le 100 })
            # The one at its usual place first (2026-12-25): a speck above it was taken for it. Elsewhere (some modes draw it
            # lower) one digit alone is a speck: 9 of 9 on the kept pictures.
            # Under the small map (2026-12-27) its place is that much lower.
            $usual = { param($d) @($p | Where-Object { $_.x -ge 104 -and $_.x -le 126 -and $_.y -ge 136 + $d -and $_.y -le 156 + $d }) }
            $p = @(@(& $usual 0) + @(& $usual 148) + @($p | Where-Object { $_.value -ge 10 }))
            if ($p.Count) { $v.lifeSupport = @{ value = $p[0].value; x = $p[0].x; y = $p[0].y; sure = [bool]$p[0]['sure'] } }
        }
        { $_ -in 'defense', 'mobiledefense', 'sabotage' } {
            # (2026-12-12, the owner's E Gate defense) The Warframe Cryopod: its shields (cyan) and health (red) drawn
            # touching on one line under WAVES REMAINING, no percentage; the reader tells them apart by colour.
            # Each is taken alone too (a look often reads one of them only); with both, the red one must follow the cyan.
            $r = @($t | Where-Object { $_.kind -eq 'number' -and $_.hue -eq 'red' -and $_.value -ge 100 -and $_.x -lt 300 })
            # Shields under 10 (spent: "0192178" on the owner's Steel Path run) only with the red health right after them;
            # a lone small cyan number is a speck.
            $c = @($t | Where-Object { $_.kind -eq 'number' -and $_.hue -eq 'cyan' -and $_.x -lt 130 -and $(if ($_.value -ge 10) { $true } else { $cx = $_; @($r | Where-Object { $_.x -gt $cx.x -and $_.x -lt $cx.x + 25 -and [math]::Abs($_.y - $cx.y) -le 6 }).Count -gt 0 }) })
            # (2026-12-27: 2221 read at y 107 as well as y 143, and the health beside the lower one was left out) The one with a health on its line first.
            if ($c.Count -gt 1 -and $r.Count) { $c = @(@($c | Where-Object { $cc = $_; @($r | Where-Object { $_.x -gt $cc.x -and $_.x -lt $cc.x + 160 -and [math]::Abs($_.y - $cc.y) -le 6 }).Count }) + $c) }
            if ($c.Count -and $r.Count) { $r = @($r | Where-Object { $_.x -gt $c[0].x -and $_.x -lt $c[0].x + 160 -and [math]::Abs($_.y - $c[0].y) -le 6 }) }
            if ($c.Count) { $v.cryopodShields = @{ value = $c[0].value; x = $c[0].x; y = $c[0].y } }
            if ($r.Count) { $v.cryopodHealth = @{ value = $r[0].value; x = $r[0].x; y = $r[0].y } }
            # Its health bar's share full (the reader's 'bar' token on its line), for its full health.
            if ($r.Count) { $bar = @($t | Where-Object { $_.kind -eq 'bar' -and [math]::Abs($_.y - $r[0].y) -le 3 } | Select-Object -First 1); if ($bar.Count) { $v.cryopodBar = @{ value = [double]$bar[0].value; x = 89; y = $r[0].y } } }
            # (2026-12-25, the owner: "I want defense of all types, defense health to be more accurate") Mobile Defense's
            # terminal draws the same line: shields (cyan) and health (red) touching. Its full health is in the log.
            # (2026-12-26, two kept pictures) What a Sabotage has the squad guard is drawn the same way.
            if ($Mode -in 'mobiledefense', 'sabotage') {
                $v.Remove('cryopodBar')
                foreach ($k in @(@('cryopodShields', 'targetShields'), @('cryopodHealth', 'target'))) { if ($v.Contains($k[0])) { $v[$k[1]] = $v[$k[0]]; $v.Remove($k[0]) } }
            }
        }
        'excavation' {
            # (2026-12-25, the owner: "I'm doing an excavation right now, and it's not showing the excavation points health")
            # Each running excavator has a block: its letter, "Excavator", shields (cyan, x 180) and health (red, x 198 to
            # 234, further left with fewer digits before it); 25 to 30 rows under them "Time: 01:29  Power: 30%". The block
            # stands lower after the first dig, so any row counts. A second excavator's block is taken as the next one down
            # (not seen yet). A minute or more is not read as a timer; "FULL" in place of the power is no number.
            $below = { param($h, $lo, $hi) @($t | Where-Object { $_.y - $h.y -ge 18 -and $_.y - $h.y -le 38 -and $_.x -ge $lo -and $_.x -le $hi }) }
            $i = 0; $lastY = -100
            foreach ($h in @($t | Where-Object { $_.kind -eq 'number' -and $_.hue -ne 'cyan' -and $_.value -ge 100 -and $_.value -lt 1e7 -and $_.x -ge 188 -and $_.x -le 262 -and $_.y -ge 165 })) {
                if ($i -ge 2 -or $h.y - $lastY -lt 45) { continue }
                $c = @($t | Where-Object { $_.kind -eq 'number' -and $_.hue -eq 'cyan' -and $_.x -ge 168 -and $_.x -le 192 -and $_.x -lt $h.x -and [math]::Abs($_.y - $h.y) -le 6 })
                $tm = @(& $below $h 124 150 | Where-Object { $_.kind -eq 'timer' -and $_.value -le 600 })
                $pw = @(& $below $h 250 290 | Where-Object { $_.kind -in 'percent', 'number' -and $_.value -le 100 })
                if (-not ($c.Count -or ($h.hue -eq 'red' -and ($tm.Count -or $pw.Count)))) { continue }
                $i++; $lastY = $h.y; $nm = $(if ($i -eq 1) { 'excavator' } else { "excavator$i" })
                $v["$($nm)Health"] = @{ value = $h.value; x = $h.x; y = $h.y }
                if ($c.Count) { $v["$($nm)Shields"] = @{ value = $c[0].value; x = $c[0].x; y = $c[0].y } }
                if ($pw.Count) { $v["$($nm)Power"] = @{ value = $pw[0].value; plain = $pw[0].kind -eq 'number' } }
                if ($tm.Count) { $v["$($nm)Time"] = @{ value = $tm[0].value } }
            }
            # (2026-12-26) Its health not read: the shields place the block, when only one stands there with a time or power under it.
            if (-not $i) {
                $c = @($t | Where-Object { $_.kind -eq 'number' -and $_.hue -eq 'cyan' -and $_.x -ge 168 -and $_.x -le 192 -and $_.y -ge 165 })
                if ($c.Count -eq 1) {
                    $tm = @(& $below $c[0] 124 150 | Where-Object { $_.kind -eq 'timer' -and $_.value -le 600 }); $pw = @(& $below $c[0] 250 290 | Where-Object { $_.kind -eq 'percent' -and $_.value -le 100 })
                    if ($tm.Count -or $pw.Count) {
                        $v['excavatorShields'] = @{ value = $c[0].value; x = $c[0].x; y = $c[0].y }
                        if ($pw.Count) { $v['excavatorPower'] = @{ value = $pw[0].value; plain = $false } }
                        if ($tm.Count) { $v['excavatorTime'] = @{ value = $tm[0].value } }
                    }
                }
            }
        }
        'extermination' {
            # (2026-12-25, the owner: "for enemy count during exterminate missions, it shows in the top left how many enemies
            # you've killed up until the objective has been completed") Killed of the target; the caller checks the target.
            $f = @($t | Where-Object { $_.kind -eq 'fraction' -and $_.value -le $_.of })
            if ($f.Count) { $v.killed = @{ value = $f[0].value; of = $f[0].of } }
        }
        'mirrordefense' {
            $f = @($t | Where-Object { $_.kind -eq 'fraction' -and $_.value -le $_.of -and $_.of -le 200 })
            if ($f.Count) { $v.glyphs = @{ value = $f[0].value; of = $f[0].of } }
            # The target's health is under the glyph counter (y 180 against 130): a number up there is the counter misread (7/50 as 7150).
            $n = @($t | Where-Object { $_.kind -eq 'number' -and -not $_.after -and $_.hue -ne 'violet' -and $_.value -ge 1000 -and $_.value -lt 1e7 -and $_.y -ge 160 })
            # (2026-12-25) The health is red; the overguard before it is purple, and the two can touch and read as one number.
            $n = @(@($n | Where-Object { $_.hue -eq 'red' }) + @($n | Where-Object { $_.hue -ne 'red' }))
            if ($n.Count) { $v.target = @{ value = $n[0].value } }
        }
        'interception' {
            $f = @($t | Where-Object { $_.kind -eq 'fraction' -and $_.value -le $_.of })
            if ($f.Count) { $v.reactant = @{ value = $f[0].value; of = $f[0].of } }
            # The squad's share above, the opponent's (red) about 47 rows below it. (2026-12-25) Told apart by colour: with the
            # upper one missed, the opponent's was taken for the squad's.
            $p = @($t | Where-Object { $_.kind -eq 'percent' -and $_.x -ge 250 -and $_.x -le 305 -and $_.value -le 100 })
            $theirs = @($p | Where-Object { $_['hue'] -eq 'red' }); $ours = @($p | Where-Object { $_['hue'] -ne 'red' })
            if (-not $theirs.Count -and $ours.Count -ge 2) { $theirs = @($ours[1]) }
            if ($ours.Count) { $v.tenno = @{ value = $ours[0].value }; $theirs = @($theirs | Where-Object { [math]::Abs($_.y - $ours[0].y - 47) -le 8 }) }
            if ($theirs.Count) { $v.opponent = @{ value = $theirs[0].value } }
        }
        'armageddon' {
            # ETERNAL RELIC n, then the exodampers A and B, each a line of words ending in its health. The panel moves
            # up and down, but A is about 40 and B about 78 rows under the relic's line (owner's run, 2026-12-10); a
            # look without the relic's line is not placed.
            # (2026-12-25, the kept pictures) The read by colour sees only the red numbers, not the words before them, so its
            # numbers never came "after words" and nearly every look was thrown away (relic 1 of 18): a red number where the
            # panel's words end (x 235 to 306) counts too.
            $n = @($t | Where-Object { $_.kind -eq 'number' -and ($_.after -or ($_.hue -eq 'red' -and $_.x -ge 215 -and $_.x -le 340)) -and $_.value -ge 100 })
            # The relic's line is the top one; a single number could be any of the three, so it is not placed. Nor is a top
            # number that does not begin left of the next one: "ETERNAL RELIC" is the shortest name, so that is exodamper A.
            $n = @($n | Sort-Object { $_.y })
            # A number far left of the panel's (x 98) was a stray one before a word. The relic's number begins at x 235 to 237,
            # exodamper A's at 294, B's at 274 to 278: one at the relic's place is the relic's, also alone.
            $n = @($n | Where-Object { $_.x -ge 200 })
            $relic = @($n | Where-Object { $_.value -ge 1000 } | Select-Object -First 1)
            # A relic's number with a digit that could as well be another is left out: on 268 kept pictures that took 25 of
            # its 36 wrong readings away. (The exodampers' lost right ones by it.)
            $sure = $relic.Count -and ($null -eq $relic[0]['lead'] -or $relic[0]['lead'] -gt 4)
            $under = @($(if ($relic.Count) { $n | Where-Object { $_.y - $relic[0].y -ge 25 } }) | Select-Object -First 1)
            if ($relic.Count -and $(if ($under.Count) { $relic[0].x -lt $under[0].x - 10 } else { $relic[0].x -le 243 })) {
                $r = $relic[0]; if ($sure) { $v.relic = @{ value = $r.value } }
                $ea = @($n | Where-Object { $_.y - $r.y -ge 25 -and $_.y - $r.y -le 55 }); if ($ea.Count) { $v.exodamperA = @{ value = $ea[0].value } }
                $eb = @($n | Where-Object { $_.y - $r.y -ge 62 -and $_.y - $r.y -le 95 }); if ($eb.Count) { $v.exodamperB = @{ value = $eb[0].value } }
            }
        }
        'alchemy' {
            # (2026-12-25) While mixing, the crucible's two elements have a percentage each, left and right of the circle; the
            # conversion's comes later, at another place. The first of them was told as the conversion before.
            $p = @($t | Where-Object { $_.kind -eq 'percent' -and $_.value -le 100 })
            foreach ($q in $p) {
                $k = $(if ($q.x -ge 106 -and $q.x -le 124 -and $q.y -ge 198 -and $q.y -le 216) { 'conversion' } elseif ($q.x -ge 40 -and $q.x -le 68 -and $q.y -ge 203 -and $q.y -le 219) { 'elementLeft' } elseif ($q.x -ge 236 -and $q.x -le 268 -and $q.y -ge 212 -and $q.y -le 228) { 'elementRight' })
                if ($k -and -not $v.Contains($k)) { $v[$k] = @{ value = $q.value } }
            }
        }
        'netracell' {
            # Only at its place: a speck elsewhere was told as the alert before the alert's line was there.
            $p = @($t | Where-Object { $_.kind -eq 'percent' -and $_.value -le 100 -and $_.x -ge 180 -and $_.x -le 212 -and $_.y -ge 243 -and $_.y -le 261 })
            if ($p.Count) { $v.alert = @{ value = $p[0].value } }
        }
        'disruption' {
            # DISRUPTION, ROUND: n, the four conduits, and under them a line of words with a timer while a conduit runs
            # (2:00 down; ELECTRIFIED CONDUITS 01:24 in the owner's run, 2026-12-10). The round and the conduits are in
            # the log. (Void Flood's panel has RUPTURES CLOSED: n, also in the log, and read less surely on its
            # bright backgrounds: not read.)
            $tm = @($t | Where-Object { $_.kind -eq 'timer' -and $_.after -and $_.y -ge 150 -and $_.value -le 600 })
            if ($tm.Count) { $v.conduitTime = @{ value = $tm[0].value } }
        }
    }
    return $v
}

function Test-PantheonLiveDigitSlip {
    # Whether two readings differ as a misread digit does: as long as each other, one digit apart, and not in the last two
    # (29400 as 23400, 25000 as 26000). A health that falls changes its last digits nearly always.
    param([double]$A, [double]$B)
    $x = ([long]$A).ToString(); $y = ([long]$B).ToString()
    if ($x.Length -ne $y.Length -or $x.Length -lt 4) { return $false }
    $apart = @(for ($i = 0; $i -lt $x.Length; $i++) { if ($x[$i] -ne $y[$i]) { $i } })
    return $apart.Count -eq 1 -and $apart[0] -lt $x.Length - 2
}

function Test-PantheonLiveLifeSupportSlip {
    # Whether two percentages differ only in digits that life support's own reader takes for each other: 5 and 6, 6 and 8,
    # 3 and 8 (every wrong one on real pictures so far: 55 as 65, 38 as 36, 37 as 87).
    param([double]$A, [double]$B)
    $x = ([long]$A).ToString(); $y = ([long]$B).ToString()
    if ($x.Length -ne $y.Length -or $x -eq $y) { return $false }
    for ($i = 0; $i -lt $x.Length; $i++) {
        if ($x[$i] -ne $y[$i] -and ((@([string]$x[$i], [string]$y[$i]) | Sort-Object) -join '') -notin '56', '68', '38') { return $false }
    }
    return $true
}

function Merge-PantheonLiveLifeSupport {
    # (2026-12-26) One look's tokens with life support's percentage as its own reader has it (NumberAt in PantheonVision.cs):
    # Seen at its usual place, Low where it stands once the way out is open ($null: not looked at). Measured on 59 real pictures
    # of one mission: 50 right, none wrong, 9 missed (the panel's reader alone: 34, 4 and 21), and 9 of 9 newer ones right.
    # A reading counts when it fits well and its % does too; one that is hardly surer than the next number only when the
    # panel's reader says the same. When the two differ, neither counts unless one is plainly surer: a 5 can pass for a 6.
    # Down: how much lower the whole panel stands (NumberAt.UnderMap while the small map is shown); Seen and Low are from there then.
    param($Tokens, $Seen, $Low, [int]$Down = 0)
    $there = { param($t) $t.kind -eq 'percent' -and $t.x -ge 104 -and $t.x -le 126 -and $t.y -ge 136 + $Down -and $t.y -le 156 + $Down }
    $was = @($Tokens | Where-Object { & $there $_ } | Sort-Object { -[double]$_.lead })
    $rest = @($Tokens | Where-Object { -not (& $there $_) })
    $good = { param($r, $min) $r -and $r.Value -ge 0 -and $r.Score -ge $min -and $r.Sign -ge 0.45 }
    $as = { param($r) @{ kind = 'percent'; value = [int]$r.Value; of = $null; x = [int]$r.X; y = [int]$r.Y + 7; after = $true; lead = [math]::Round(100 * $r.Lead, 1); hue = ''; sure = $r.Lead -ge 0.02 -or ($was.Count -and $was[0].lead -gt 6 -and $was[0].value -eq $r.Value) } }
    if (-not $was.Count) {
        if ((& $good $Seen 0.6) -and $Seen.Lead -ge 0.01) { return @($rest) + (& $as $Seen) }
        if ((& $good $Low 0.65) -and $Low.Lead -ge 0.01) {
            # (2026-12-26, one kept picture: 93 read here, 98 by the panel's reader, and the 98 was told) What the panel's reader
            # has at the low place gives way to it, by the same rule as at the usual one.
            $under = { param($t) $t.kind -eq 'percent' -and $t.x -ge 104 -and $t.x -le 126 -and $t.y -ge 176 + $Down -and $t.y -le 196 + $Down }
            $had = @($rest | Where-Object { & $under $_ } | Sort-Object { -[double]$_.lead })
            $rest = @($rest | Where-Object { -not (& $under $_) })
            if ($had.Count -and $Low.Value -ne $had[0].value -and $had[0].lead -gt 6 -and $Low.Lead -lt 0.03) { return $rest }
            return @($rest) + (& $as $Low)
        }
        return $rest
    }
    $old = $was[0]
    if (& $good $Seen 0.6) {
        # (2026-12-27, a window of another shape: 69 read as 9 in 12 of 15 pictures) What is only the end of the longer number the
        # panel's reader has there was read from its second digit on: it never counts, however well it fits.
        if (([string][int]$old.value).Length -gt ([string][int]$Seen.Value).Length -and ([string][int]$old.value).EndsWith([string][int]$Seen.Value)) { if ($old.lead -gt 6) { return @($rest) + $old }; return $rest }
        # (2026-12-27, pictures made smaller: 45 as 46, 55 as 65, 65 as 66, each with a lead under 0.005 and another number there.)
        # (2026-12-28, a Survival: 68 read right here and refused for a 65 with a lead of 6.65, 60 for a 40 with 6.42) A little over
        # the 6 the panel's reader still gives way, unless the two differ only as this reader's own faults do: 5, 3 and 8 taken
        # for each other or for a 6 (55 as 65, 37 as 87 with a score of 0.85, so a good fit alone proves nothing). A value taken
        # so is not "sure" by a small lead: later looks have to agree before it is shown.
        $clear = $old.lead -lt 7.5 -and $Seen.Score -ge 0.7 -and $Seen.Lead -ge 0.01 -and -not (Test-PantheonLiveLifeSupportSlip $old.value $Seen.Value)
        if ($Seen.Value -eq $old.value -or ($old.lead -le 6 -and $Seen.Lead -ge 0.005) -or $clear -or $Seen.Lead -ge 0.03) { return @($rest) + (& $as $Seen) }
        return $rest
    }
    if ($old.lead -gt 6) { return @($rest) + $old }
    return $rest
}

function Get-PantheonLiveNumberWants {
    # (2026-12-26) The other panel numbers a look should read at their own place as well (NumberAt in PantheonVision.cs), after
    # the panel's reader gave its tokens. Places, forms and limits measured on real pictures, nearly always of one mission a
    # mode: of 335 numbers there 219 right, 25 wrong and 91 missed without this step, 307, 0 and 28 with it (2026-12-27, single looks,
    # tools\Measure-PantheonPanel.ps1; the same pictures made smaller and larger: 10 and 5 wrong).
    # Long numbers have no sign to end them and are asked for only when missed, a digit off the value taken before, or while
    # none is taken yet, and only at the five digits they had. Each place costs 2 to 30 ms.
    # Stage 2: what needs a stage 1 answer to be placed or judged (Reads, as Merge-PantheonLiveNumbers takes them).
    # Gives [{ name, left, top, slack, rows, forms, heights, score, lead, kind, of, hue, after, pick }], in the order to read. pick:
    # which of one name's good answers counts: 'long' the first (longest) sure one that fits nearly as well as the best, 'whole' that one
    # whether it is sure or not (and none when it is not), 'first', 'best'.
    param($Activity, $Tokens, [int]$Stage = 1, $Reads = @())
    $o = $Activity.objective; $mode = [string]$o.mode
    $taken = { param($name) if ($o.panel -and $o.panel[$name]) { [double]$o.panel[$name].value } else { 0.0 } }
    $want = { param($name, $left, $top, $slack, $rows, $forms, $heights, $kind, $more)
        $w = @{ name = $name; left = $left; top = $top; slack = $slack; rows = $rows; forms = @($forms); heights = @($heights); score = 0.6; lead = 0.01; kind = $kind; of = $null; hue = ''; after = $true; pick = 'long' }
        if ($more) { foreach ($k in $more.Keys) { $w[$k] = $more[$k] } }; $w }
    # What a misread of the value taken before can be: one digit another (also in the last two: 25009 for 25000), or a part of it.
    $near = { param($was, $had) $p = [string][long]$was; $q = [string][long]$had
        if ($p -eq $q) { return $false }; if ($p.Length -ne $q.Length) { return $q.Length -ge 2 -and $p.Contains($q) }
        @(for ($i = 0; $i -lt $p.Length; $i++) { if ($p[$i] -ne $q[$i]) { $i } }).Count -eq 1 }
    # A long number: with five digits taken before, or none yet where Fresh says five is what it has.
    $long = { param($name, $had, $fresh) $was = & $taken $name
        $(if ($was) { $was -ge 12000 -and $was -lt 100000 } else { $fresh }) -and ($null -eq $had -or $(if ($was) { & $near $was $had } else { $had -ge 10000 -or $mode -in 'excavation', 'defense' }) -or ([string][long]$had).Length -gt 5) }
    $v = ConvertTo-PantheonPanelValues -Mode $mode -Tokens $Tokens
    $had = { param($name) if ($v.Contains($name)) { $v[$name].value } else { $null } }
    # (2026-12-27) What a Mobile Defense or a Sabotage has the squad guard is drawn as Defense's target, on another line. Asked for
    # when missed, near the value taken before, or while none is; its lengths: one digit more or less than taken before.
    $guard = $mode -in 'mobiledefense', 'sabotage'
    $asks = { param($name) $was = & $taken $name; $h0 = & $had $name; $null -eq $h0 -or -not $was -or (& $near $was $h0) }
    $lengths = { param($name, $least) $was = & $taken $name; $l = ([string][long]$was).Length
        foreach ($k in 5, 4, 3, 2, 1) { if ($k -ge $least -and (-not $was -or [math]::Abs($k - $l) -le 1)) { '#' * $k } } }
    # Armageddon's two exodampers, under the relic's line: A 40 rows, B 78.
    $damp = { param($row)
        if (& $long 'exodamperA' (& $had 'exodamperA') $true) { & $want 'exodamperA' 287 ($row + 38) 9 4 '#####' @(13, 14) 'number' @{ hue = 'red' } }
        if (& $long 'exodamperB' (& $had 'exodamperB') $true) { & $want 'exodamperB' 253 ($row + 76) 27 4 '#####' @(13, 14) 'number' @{ hue = 'red' } } }
    if ($Stage -eq 2) {
        if ($mode -eq 'armageddon') {
            # The panel's reader had none of the three, so stage 1 looked at every row: the relic found there gives the line,
            # else the last one known (the panel may have moved since).
            if (-not $o['relicAll']) { return }
            $good = Select-PantheonLiveNumber -Reads @(@($Reads) | Where-Object { $_.want.name -eq 'relic' })
            if ($good) { $o['relicRow'] = [int]$good.read.Y }
            if ($o['relicRow']) { & $damp ([int]$o['relicRow']) }
            return
        }
        if ($mode -ne 'excavation' -and $mode -notin 'defense', 'mobiledefense', 'sabotage') { return }
        # The health touches the shields before it, so it begins where they end: by how many digits they have.
        $h = $(if ($mode -eq 'defense') { 'cryopodHealth' } else { 'excavatorHealth' }); $s = $h -replace 'Health$', 'Shields'
        if ($guard) { $h = 'cryopodHealth'; $s = 'cryopodShields'; if (-not (& $asks 'target')) { return } }
        elseif (-not (& $long $h (& $had $h) $true)) { return }
        $sv = & $had $(if ($guard) { 'targetShields' } else { $s }); $top = 0
        $good = Select-PantheonLiveNumber -Reads @(@($Reads) | Where-Object { $_.want.name -eq $s })
        if ($good) { $top = [int]$good.read.Y; $sv = $good.read.Value } elseif ($null -ne $sv) { $top = [int]$v[$(if ($guard) { 'targetShields' } else { $s })].y - 7 }
        if (-not $top -or $sv -ge $(if ($guard) { 100000 } else { 10000 })) { return }
        $n = ([string][long]$sv).Length - 1
        if ($guard) {
            # (Any length: each by itself, the longest that fits nearly as well judged; never above the full health the log gave.)
            foreach ($f in & $lengths 'target' 3) { & $want $h @(88, 99, 111, 123, 136)[$n] ($top) 3 5 $f @(13, 14) 'number' @{ hue = 'red'; after = $false; score = 0.7; pick = 'whole'; max = [double]$o['targetHealth'] } }
        }
        elseif ($mode -eq 'defense') { & $want $h @(88, 99, 111, 123)[$n] ($top) @(2, 3, 2, 2)[$n] 5 '#####' @(13, 14) 'number' @{ hue = 'red'; after = $false; score = 0.7; lead = 0.005 } }
        else { & $want $h @(197, 209, 221, 233)[$n] ($top) @(3, 3, 3, 2)[$n] 5 '#####' @(13, 14) 'number' @{ hue = 'red'; after = $false; score = 0.8; lead = 0.005 } }
        return
    }
    switch ($mode) {
        'armageddon' {
            # The relic's line from any of the three numbers the panel's reader has.
            $row = 0
            foreach ($t in @($Tokens | Where-Object { $_.kind -eq 'number' -and $_['hue'] -eq 'red' -and $_.value -ge 1000 })) {
                $under = $(if ($t.x -ge 232 -and $t.x -le 240) { 0 } elseif ($t.x -ge 286 -and $t.x -le 297) { 40 } elseif ($t.x -ge 252 -and $t.x -le 281) { 78 } else { -1 })
                if ($under -ge 0) { $row = [int]$t.y - 7 - $under; break }
            }
            if ($row -ge 140 -and $row -le 215) { $o['relicRow'] = $row } else { $row = 0 }
            $o['relicAll'] = -not $row
            # (Of 23 relics the right ones fitted near 0.9; scenery read as 11141 fitted 0.73, and a doubtful 15309 as 15909 0.70.)
            if (& $long 'relic' (& $had 'relic') $true) { foreach ($top in $(if ($row) { @($row) } else { @(151, 188, 207) })) { & $want 'relic' 234 ($top - 1) 4 4 '#####' @(13, 14) 'number' @{ hue = 'red'; score = 0.8; lead = 0.005; pick = 'best' } } }
            if ($row) { & $damp $row }
        }
        'mirrordefense' {
            # The glyphs' total is known (50 as far as seen).
            $of = $(if ($o.Contains('panelOf') -and $o['panelOf']['glyphs'] -and [int]$o['panelOf']['glyphs'].looks -ge 6) { [int]$o['panelOf']['glyphs'].of } else { 50 })
            & $want 'glyphs' 112 133 3 3 @("#/$of", "##/$of") @(13, 14) 'fraction' @{ of = $of; after = $false }
            # With overguard the target's health stands right of it (x 124), where the overguard's own number is at 77: so 124 first.
            if (& $long 'target' (& $had 'target') $true) { foreach ($at in @(123, 181), @(76, 178)) { & $want 'target' $at[0] $at[1] 2 3 '#####' @(13, 14) 'number' @{ hue = 'red'; after = $false; lead = 0.005; pick = 'first' } } }
        }
        'interception' {
            # The squad's share stands at one of three rows, the opponent's 48 rows under it (seen from there: the check is in
            # ConvertTo-PantheonPanelValues). Both end at the same place, so each length begins at its own.
            $p = @($Tokens | Where-Object { $_.kind -eq 'percent' -and $_.x -ge 250 -and $_.x -le 305 -and $_['hue'] -ne 'red' } | Select-Object -First 1)
            $rows = @(130, 143, 206); if ($p.Count) { $near = @($rows | Where-Object { [math]::Abs($_ + 9 - $p[0].y) -le 6 }); if ($near.Count) { $rows = $near } }
            foreach ($who in @('tenno', 0, ''), @('opponent', 48, 'red')) { foreach ($f in @('100%', 264, 3), @('##%', 275, 5), @('#%', 288, 4)) { foreach ($top in $rows) { & $want $who[0] $f[1] ($top + $who[1]) $f[2] 4 $f[0] @(15, 16, 17) 'percent' @{ hue = $who[2]; lead = 0.005 } } } }
        }
        'alchemy' {
            foreach ($f in @('100%', 43, 242), @('##%', 50, 250), @('#%', 58, 258)) { $sl = $(if ($f[0] -eq '100%') { 5 } elseif ($f[0] -eq '##%') { 4 } else { 3 }); & $want 'elementLeft' $f[1] 201 $sl 3 $f[0] @(17, 18) 'percent' $null; & $want 'elementRight' $f[2] 209 $sl 4 $f[0] @(17, 18) 'percent' $null }
            & $want 'conversion' 113 200 3 3 @('#%', '##%', '100%') @(13, 14) 'percent' $null
        }
        'extermination' {
            # (2026-12-27: 15 of 15 on a real run; the panel's reader took the total 163 for 194 and 14, or found nothing) The
            # count with the total known; the total grows now and then, so the one the panel's reader has is tried as well.
            if (-not $o.Contains('exTarget')) { return }
            $of = [int]$o['exTarget']; $ofs = @($of); if ($v.Contains('killed') -and $v.killed.of -gt $of -and $v.killed.of -le 5 + 1.15 * [int]$o['exLog']) { $ofs += [int]$v.killed.of }
            # (Each height by itself: they fit alike, and together each made the other look doubtful.)
            foreach ($hh in 13, 14) { & $want 'killed' 150 144 3 4 @(foreach ($t in $ofs) { "#/$t"; "##/$t"; "###/$t" }) @($hh) 'fraction' @{ of = $ofs[-1]; lead = 0.005; after = $false } }
        }
        'netracell' { foreach ($f in @('100%', 185, 5), @('##%', 193, 4), @('#%', 200, 3)) { & $want 'alert' $f[1] 242 $f[2] 3 $f[0] @(16, 17) 'percent' $null } }
        # (It follows the conduit's name, so it begins anywhere from x 230 to 325.)
        'disruption' { & $want 'conduitTime' 225 276 102 5 '##:##' @(13, 14) 'timer' $null }
        'excavation' {
            # The block stands at one of two rows as far as seen (a second excavator's was not). The health read says which, not
            # where: its own row wanders by three or four, and shields then came out cut (1734 as 17).
            $rows = @(185, 232); if ($v.Contains('excavatorHealth')) { $near = @($rows | Where-Object { [math]::Abs($_ + 8 - $v.excavatorHealth.y) -le 12 }); if ($near.Count) { $rows = $near } }
            foreach ($top in $rows) {
                if ((& $taken 'excavatorShields') -lt 10000) { foreach ($f in '####', '###', '##', '#') { & $want 'excavatorShields' 178 ($top) 4 4 $f @(13, 14) 'number' @{ hue = 'cyan'; after = $false; score = 0.7; pick = 'whole' } } }
                if ($null -eq (& $had 'excavatorTime')) { & $want 'excavatorTime' 134 ($top + 23) 3 4 '0#:##' @(13, 14) 'timer' $null }
                # (FULL stands there once it has all its power: read as 61% at 0.61, and as 3 by the panel's reader.)
                & $want 'excavatorPower' 268 ($top + 28) 4 4 @('#%', '##%', '100%') @(13, 14) 'percent' @{ score = 0.7; only = $true }
            }
        }
        { $_ -in 'mobiledefense', 'sabotage' } {
            if (((& $taken 'target') -or $v.Contains('target') -or $v.Contains('targetShields')) -and (& $asks 'targetShields')) {
                $at = $(if ($mode -eq 'sabotage') { @(75, 188) } else { @(77, 113) })
                foreach ($f in & $lengths 'targetShields' 1) { & $want 'cryopodShields' $at[0] $at[1] 3 3 $f @(13, 14) 'number' @{ hue = 'cyan'; after = $false; pick = 'whole' } }
            }
        }
        'defense' { if ((& $taken 'cryopodShields') -lt 10000 -and ((& $taken 'cryopodHealth') -or $v.Contains('cryopodHealth') -or $v.Contains('cryopodShields'))) { foreach ($f in '####', '###', '##', '#') { & $want 'cryopodShields' 76 135 3 3 $f @(13, 14) 'number' @{ hue = 'cyan'; after = $false; pick = 'whole' } } } }
    }
}

function Select-PantheonLiveNumberLongest {
    # Of one number's fits in several lengths, longest first, the one that is the whole number: the longest that fits nearly as well as the
    # best. (2026-12-27) The first digits of a number always fit a little better than all of it (14 in 14795), so a longer one that
    # begins like the best is taken too when the digits it adds fit well by themselves.
    param($Fits)
    $best = $null; foreach ($f in $Fits) { if (-not $best -or $f.read.Score -gt $best.read.Score) { $best = $f } }
    foreach ($f in $Fits) {
        if ($f.read.Score -ge $best.read.Score - 0.05) { return $f }
        $n = ([string]$f.read.Text).Length; $m = ([string]$best.read.Text).Length
        if ($f.want.kind -eq 'number' -and $n -gt $m -and ([string]$f.read.Text).StartsWith([string]$best.read.Text) -and [math]::Abs($f.read.X - $best.read.X) -le 2 -and
            ($n * $f.read.Score - $m * $best.read.Score) / ($n - $m) -ge 0.7) { return $f }
    }
}

function Select-PantheonLiveNumber {
    # Of one name's reads the one that counts, or none: a good fit, surer than the next number by the want's lead.
    param($Reads)
    # A percentage's short form fits the end of a longer one (7% in 97%), and the start of shields (1 in 1106): the longest that fits nearly as well is the one judged.
    $fits = @(@($Reads) | Where-Object { $_ -and $_.read -and $_.read.Value -ge 0 -and $_.read.Score -ge $_.want.score })
    if ($fits.Count -and ($fits[0].want.kind -eq 'percent' -or $fits[0].want.pick -eq 'whole')) {
        $fits = Select-PantheonLiveNumberLongest -Fits $fits
    }
    # (2026-12-27) One that fits very well needs half the lead (13264 at 0.913 was missed with 0.0066).
    $good = @(@($fits) | Where-Object { $_.read.Lead -ge $(if ($_.read.Score -ge 0.85) { [math]::Min(0.005, $_.want.lead) } else { $_.want.lead }) -and (-not $_.want['max'] -or $_.read.Value -le $_.want.max) -and
        ($_.want.kind -ne 'fraction' -or $_.read.Value -le $_.want.of) -and ($_.want.kind -ne 'percent' -or $_.read.Value -le 100) -and ($_.want.kind -ne 'timer' -or $_.read.Text -match '^\d\d?:[0-5]\d$') })
    if (-not $good.Count) { return $null }
    if ($good[0].want.pick -eq 'first') { return $good[0] }
    $best = ($good | ForEach-Object { $_.read.Score } | Measure-Object -Maximum).Maximum
    if ($good[0].want.pick -eq 'best') { return @($good | Where-Object { $_.read.Score -eq $best })[0] }
    return @($good | Where-Object { $_.read.Score -ge $best - 0.05 })[0]
}

function Merge-PantheonLiveNumbers {
    # (2026-12-26) One look's tokens with the numbers read at their own places. Reads: [{ want; read }]. What the panel's reader
    # has at a number's place goes; with no good answer the tokens stay.
    param($Tokens, $Reads)
    # A number of the panel's reader at the place of a read, as long as it but another one.
    $other = { param($t, $f) $t.kind -eq 'number' -and [math]::Abs($t.y - $f.read.Y - 7) -le 8 -and [math]::Abs($t.x - $f.read.X) -le 8 -and [long]$t.value -ne [long]$f.read.Value -and ([string][long]$t.value).Length -eq ([string][long]$f.read.Value).Length }
    # Such a one goes; Armageddon's relic only gets a lead of 0, which keeps its value from being taken: its line places the exodampers.
    $doubt = { param($tokens, $f) foreach ($t in @($tokens)) { if (-not (& $other $t $f)) { $t } elseif ($f.want.name -eq 'relic') { $t = $t.Clone(); $t.lead = 0; $t } } }
    $out = @($Tokens); $names = @(@($Reads) | ForEach-Object { $_.want.name } | Select-Object -Unique)
    foreach ($name in $names) {
        $of1 = @(@($Reads) | Where-Object { $_.want.name -eq $name }); $r = Select-PantheonLiveNumber -Reads $of1
        if (-not $r) {
            # (2026-12-27: 14795 read as 1479) Too doubtful to take, but it shows that what the panel's reader has is only a part of
            # a longer number: that goes, and the next look may have it whole.
            $fit = @($of1 | Where-Object { $_.want.pick -eq 'whole' -and $_.read.Value -ge 0 -and $_.read.Score -ge $_.want.score })
            if ($fit.Count) {
                $f = Select-PantheonLiveNumberLongest -Fits $fit
                $out = @($out | Where-Object { -not ($_.kind -eq 'number' -and $_['hue'] -eq $f.want.hue -and [math]::Abs($_.y - $f.read.Y - 7) -le 8 -and $_.x -ge $f.read.X - 6 -and $_.x -le $f.read.X + 45 -and
                    ([string][long]$_.value).Length -lt ([string][long]$f.read.Value).Length -and ([string][long]$f.read.Value).Contains([string][long]$_.value)) })
            }
            # Where only this reader counts, what the panel's has goes too.
            foreach ($w in @($of1 | ForEach-Object { $_.want } | Where-Object { $_['only'] })) { $out = @($out | Where-Object { -not ($_.kind -in $w.kind, 'number' -and $_.x -ge $w.left - 8 -and $_.x -le $w.left + 40 -and [math]::Abs($_.y - $w.top - 8) -le 10) }) }
            # The two readers have two different numbers of one length, and this one is not sure enough: neither counts.
            foreach ($f in @($of1 | Where-Object { $_.want.kind -eq 'number' -and $_.read.Score -ge 0.7 -and $_.read.Lead -ge 0.003 })) { $out = & $doubt $out $f }
            continue
        }
        $w = $r.want; $n = $r.read
        # (28632: read as 28532 here and as 28637 there.) A weak fit does not win against another number of the panel's reader.
        if ($w.kind -eq 'number' -and $n.Score -lt 0.8 -and $n.Lead -lt 0.02 -and @($out | Where-Object { & $other $_ $r }).Count) { $out = & $doubt $out $r; continue }
        $x = [int]$n.X; $y = [int]$n.Y + [int][math]::Ceiling($w.heights[0] / 2.0)
        # (The target's two places are one number: whatever the panel's reader had on that line goes.)
        $x0 = $(if ($name -eq 'target') { 60 } elseif ($name -eq 'conduitTime') { 0 } else { $x - 6 }); $x1 = $(if ($name -eq 'target') { 200 } elseif ($w.kind -eq 'number') { $x + 8 } else { $x + 45 })
        # (And its own end, read without its first digits: 5469 of 15469.)
        $out = @($out | Where-Object { -not ($_.kind -in 'number', 'fraction', 'percent', 'timer' -and [math]::Abs($_.y - $y) -le 8 -and (($_.x -ge $x0 -and $_.x -le $x1) -or
            ($w.kind -eq 'number' -and $_.kind -eq 'number' -and $_.x -gt $x -and $_.x -le $x + 45 -and $_.value -ge 10 -and ([string][long]$n.Value).EndsWith([string][long]$_.value)))) })
        $value = $(if ($w.kind -eq 'timer') { $m = ([string]$n.Text).Split(':'); 60 * [int]$m[0] + [int]$m[1] } else { [int]$n.Value })
        $of = $(if ($w.kind -eq 'fraction' -and $n.PSObject.Properties['Text'] -and [string]$n.Text -match '/(\d+)$') { [int]$Matches[1] } else { $w.of })
        $out += @{ kind = $w.kind; value = $value; of = $of; x = $x; y = $y; after = $w.after; lead = [math]::Max(5.0, [math]::Round(100 * $n.Lead, 1)); hue = $w.hue }
    }
    return $out
}

function Get-PantheonLiveLifeSupportNeed {
    # (2026-12-26) How many agreeing looks a life support percentage needs before it is taken, by what life support can do.
    # Old, Secs: the value taken last and the seconds since. It falls slowly (up to 1.5 points a second here, and 3 for a step
    # taken late) and rises at once with a capsule. The reader's faults go one way: 7 as 1, 5 as 6, 6 as 8, 3 as 2 or 8, and the same digit
    # look after look, so two or three equal looks proved little (78 shown as 18, with its alert).
    # A rise: 3 looks for one of more than 15 points (3 more for each second), else 2. One that is just what a misread of the
    # present value would show (65 as 85) needs 5, unless the log told of a capsule in the last 15 s (Capsule).
    # A fall: 2 looks to where life support can be now; 12 when a misread of a likelier value would show the same; 8 when it is
    # faster than life support falls, or long enough to be a misread of the value after a capsule.
    # Sure: how many of the last looks running were plainly surer than the next number by its own reader (NumberAt, a lead of
    # 0.02 or more), or read alike by both readers; no wrong one on 79 real pictures. Three then do for any fall: a true one
    # under 20 % is told in time. Two do for a rise (2026-12-27: 64 was held for 17 s while the panel said 81).
    param([double]$Old, [double]$New, [double]$Secs, [bool]$Capsule, [int]$Sure)
    if ($Sure -ge 2 -and $New -gt $Old) { return 2 }
    if ($Sure -ge 3) { return $(if ($New -lt $Old - 3 - 1.5 * $Secs) { 3 } else { 2 }) }
    $low = $Old - 3 - 1.5 * $Secs; $high = $Old + 2; $likely = $Old - 0.5 * $Secs
    $may = @('')   # every number that the reader can show as New
    foreach ($c in ([string][long]$New).ToCharArray()) {
        $from = @([string]$c) + @(switch ([string]$c) { '1' { '7' } '2' { '3' } '6' { '5' } '8' { '6'; '3' } })
        $may = @(foreach ($m in $may) { foreach ($d in $from) { $m + $d } })
    }
    $may = @($may | ForEach-Object { [double]$_ } | Where-Object { [math]::Abs($_ - $New) -ge 5 })
    $slip = @($may | Where-Object { $_ -ge $low -and $_ -le $high -and [math]::Abs($_ - $likely) -lt [math]::Abs($New - $likely) }).Count -gt 0
    if ($New -gt $Old) { return $(if ($slip -and -not $Capsule) { 5 } elseif ($New - $Old -gt 15 + 3 * $Secs) { 3 } else { 2 }) }
    if ($slip) { return 12 }
    if ($New -lt $low -or ($New -lt $likely - 10 -and @($may | Where-Object { $_ -gt $high }).Count)) { return 8 }
    return 2
}

function Add-PantheonLivePanelSample {
    # One look at the panel. Values agreed by two looks in a row go to objective.panel; health-like ones alert.
    param($Live, [long]$At, $Tokens)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.objective.mode -notin $script:PanelModes) { return }
    $o = $a.objective
    if (-not $o.panel) { $o.panel = @{}; $o.panelSeen = @{}; $o.panelMax = @{}; $o.panelAlerted = @{} }
    $vals = ConvertTo-PantheonPanelValues -Mode $o.mode -Tokens $Tokens
    # (2026-12-12, the owner's defense on Belenus) The cryopod's full health, from its bar: its health over the bar's
    # share, kept from the last 9 looks with the bar between 10% and 92% (thinner or fuller, a pixel is too much).
    if ($vals.Contains('cryopodBar')) {
        $bf = [double]$vals['cryopodBar'].value; $vals.Remove('cryopodBar')
        if ($vals.Contains('cryopodHealth') -and $bf -ge 0.1 -and $bf -le 0.92) {
            if (-not $o.Contains('cryoFull')) { $o.cryoFull = New-Object System.Collections.ArrayList }
            [void]$o.cryoFull.Add([double]$vals['cryopodHealth'].value / $bf)
            while ($o.cryoFull.Count -gt 9) { $o.cryoFull.RemoveAt(0) }
        }
    }
    # (2026-12-25) A new terminal in Mobile Defense: another target, at the full health the log gave.
    if ($o.mode -eq 'mobiledefense' -and [int]$o['panelStage'] -ne [int]$o.stage) {
        $o['panelStage'] = [int]$o.stage
        foreach ($k in 'target', 'targetShields') { foreach ($h in 'panel', 'panelSeen', 'panelMax', 'panelAlerted') { $o[$h].Remove($k) } }
        if ($o.targetHealth) { $o.panelMax['target'] = [double]$o.targetHealth }
    }
    if ($vals.Contains('killed')) { Add-PantheonLiveKillsSeen -Activity $a -At $At -Value ([int]$vals['killed'].value) -Of ([int]$vals['killed'].of); $vals.Remove('killed') }
    if ($o.mode -eq 'survival' -and $a.Contains('siphonBars') -and $a.siphonBars.Count) { Add-PantheonLiveSiphonSample -A $a -At $At -Tokens $Tokens }
    foreach ($name in @($vals.Keys)) {
        $nv = $vals[$name]
        # (2026-12-26, two of 15 kept pictures: 49/50 read as 49/60) A counter's total seldom changes while it is counted: one
        # that is a digit off the total known is a misread until it was seen as often as that (6 looks are enough).
        if ($nv['of']) {
            if (-not $o.Contains('panelOf')) { $o['panelOf'] = @{} }
            $k = $o['panelOf'][$name]; $n0 = ([long]$nv.of).ToString(); $k0 = $(if ($k) { ([long]$k.of).ToString() } else { '' })
            if (-not $k) { $o['panelOf'][$name] = @{ of = $nv.of; looks = 1; other = $null; seen = 0 } }
            elseif ($n0 -eq $k0) { $k.looks++; $k.seen = 0 }
            else {
                if ($k.other -eq $nv.of) { $k.seen++ } else { $k.other = $nv.of; $k.seen = 1 }
                $apart = $(if ($n0.Length -eq $k0.Length) { @(for ($i = 0; $i -lt $n0.Length; $i++) { if ($n0[$i] -ne $k0[$i]) { $i } }).Count } else { 9 })
                if ($apart -eq 1 -and $nv.value -le $k.of -and $k.seen -lt [math]::Min(6, $k.looks + 1)) { $nv.of = $k.of }
                else { $o['panelOf'][$name] = @{ of = $nv.of; looks = 1; other = $null; seen = 0 } }
            }
        }
        # Two numbers that refill or fall between looks: the cryopod's and the Mobile Defense terminal's.
        $moves = $name -in 'cryopodShields', 'cryopodHealth', 'targetShields', 'excavatorShields', 'excavator2Shields' -or ($name -eq 'target' -and $o.mode -in 'mobiledefense', 'sabotage')
        # (2026-12-25, the kept pictures in a row) Thin red digits are misread the same way look after look (exodamper B at 23400
        # for 29400 for 46 s), and a health under fire is another number at each look (exodamper A stood still for 372 s).
        $falls = $name -in 'relic', 'exodamperA', 'exodamperB', 'excavatorHealth', 'excavator2Health' -or ($name -eq 'target' -and $o.mode -eq 'mirrordefense')
        # (2026-12-25, today's looks run again) "FULL" is read as a 1: a small power without its % only goes on a fall.
        if ($name -like 'excavator*Power' -and $nv.plain -and $nv.value -lt 5 -and -not ($o.panel[$name] -and $o.panel[$name].value -gt $nv.value -and $o.panel[$name].value -le 15)) { continue }
        # An excavator's shields fall and refill faster than looks can agree: taken at once while the health beside them is
        # read right or a digit off, unless a digit seems lost (839 for 3839) or it is more than ever seen.
        if ($name -like 'excavator*Shields' -and $o.panel[$name]) {
            $hk = $name -replace 'Shields$', 'Health'; $hn = $vals[$hk]; $ho = $o.panel[$hk]; $so = $o.panel[$name]
            if ($hn -and $ho -and ([math]::Abs($hn.value - $ho.value) -le 0.05 * [double]$ho.value -or (Test-PantheonLiveDigitSlip $ho.value $hn.value) -or ([string][long]$ho.value).EndsWith([string][long]$hn.value)) -and $nv.value -le [double]$o.panelMax[$name] -and
                ($nv.value -eq 0 -or -not (@($so.value, $o.panelMax[$name]) | Where-Object { $_ -ne $nv.value -and ([string][long]$_).EndsWith([string][long]$nv.value) })) -and -not (Test-PantheonLiveDigitSlip $so.value $nv.value)) {
                $o.panelSeen[$name] = @{ value = $nv.value; of = $null; at = $At; agree = 1 }
                $so.value = $nv.value; $so.at = $At; $so.x = $nv.x; $so.y = $nv.y; continue
            }
        }
        # An alert waits for a later look near the accepted value (a misread can repeat once: 30% read twice as 3%).
        $acc = $o.panel[$name]
        if ($acc -and $At -gt $acc.since -and [math]::Abs([double]$nv.value - [double]$acc.value) -le [math]::Max(3, 0.03 * [double]$acc.value)) { Test-PantheonLivePanelAlert -Live $Live -A $a -Name $name -Value ([double]$acc.value) -At $At }
        $seen = $o.panelSeen[$name]
        # A countdown (the conduit's timer) agrees when it fell by the time between the looks (2 s either way). Life support
        # agrees within 2 points: it moves a point every few seconds, faster while a capsule fills it, and with a look
        # missed now and then two equal looks were rare (the owner's Kuva survival, 2026-12-12: held at 76% with 95% shown).
        # The Defense cryopod's shields and health agree within 15% of the highest seen: its shields refill between looks.
        $agree = $(if ($seen -and ($At - $seen.at) -le 6000 -and $(if ($name -eq 'conduitTime' -or $name -like 'excavator*Time') { [math]::Abs(($seen.value - $nv.value) - ($At - $seen.at) / 1000.0) -le 2 } elseif ($name -eq 'lifeSupport') { [math]::Abs($seen.value - $nv.value) -le 2 } elseif ($name -like 'excavator*Power') { [math]::Abs($seen.value - $nv.value) -le 5 -or ($o.panel[$name] -and [math]::Min($seen.value, $nv.value) -gt $o.panel[$name].value + 5) } elseif ($moves) { [math]::Abs($seen.value - $nv.value) -le [math]::Max(50, 0.15 * [math]::Max([double]$seen.value, [double]$o.panelMax[$name])) } elseif ($falls -and $nv.value -lt $seen.value) { ($seen.value - $nv.value) -le 0.08 * [math]::Max([double]$seen.value, [double]$o.panelMax[$name]) -and -not (Test-PantheonLiveDigitSlip $seen.value $nv.value) } else { $seen.value -eq $nv.value })) { $seen.agree + 1 } else { 1 })
        $o.panelSeen[$name] = @{ value = $nv.value; of = $nv.of; at = $At; agree = $agree; sure = $(if (-not $nv['sure']) { 0 } elseif ($agree -gt 1) { [int]$seen['sure'] + 1 } else { 1 }) }
        $old = $o.panel[$name]
        if ($old -and $old.value -eq $nv.value) {
            $old.at = $At; $old['looks'] = [int]$old['looks'] + 1
            if ($nv['of']) { $old.of = $nv.of }
            if ($null -ne $nv['y']) { $old.y = $nv.y }   # the block can move while its number stays
            continue
        }
        # One digit off the value taken: a misread of one of the two. The one seen in more looks stands.
        if ($old -and $falls -and (Test-PantheonLiveDigitSlip $old.value $nv.value)) {
            if (-not $old['slips']) { $old['slips'] = @{} }
            $old['slips'][[string]$nv.value] = [int]$old['slips'][[string]$nv.value] + 1
            if ($old['slips'][[string]$nv.value] -le [int]$old['looks']) { continue }
        }
        # (2026-12-12, the owner's Steel Path defense) The cryopod's numbers on a busy scene: about 4 looks in 10 miss, so
        # two good looks in a row were rare and the ring went stale. A look near the value taken in the last 10 s is
        # taken at once (a misread is rarely that near).
        if ($old -and $moves -and ($At - [long]$old.at) -le 10000 -and [math]::Abs($nv.value - $old.value) -le [math]::Max(50, 0.15 * [math]::Max([double]$old.value, [double]$o.panelMax[$name]))) {
            $old.value = $nv.value; $old.at = $At; $old.x = $nv.x; $old.y = $nv.y
            if ($name -like '*Shields' -and $nv.value -gt [double]$o.panelMax[$name]) { $o.panelMax[$name] = $nv.value }
            if ($name -notlike '*Shields') { Test-PantheonLivePanelAlert -Live $Live -A $a -Name $name -Value ([double]$nv.value) -At $At -Rearm }
            continue
        }
        # Two looks in a row; three for a jump faster than the panel can move (15 points of a %, or 15% of a health,
        # and 3 points or 5% more for each second since the last value), which a misread can make.
        $secs = $(if ($old) { [math]::Max(0.0, ($At - $old.at) / 1000.0) } else { 0 })
        $big = $old -and $(if ($name -in 'lifeSupport', 'tenno', 'opponent', 'conversion', 'elementLeft', 'elementRight', 'alert', 'excavatorPower', 'excavator2Power') { [math]::Abs($nv.value - $old.value) -gt 15 + 3 * $secs } else { [math]::Abs($nv.value - $old.value) -gt (0.15 + 0.05 * $secs) * [math]::Max([double]$old.value, [double]$o.panelMax[$name]) })
        # A power cell put in, or shields higher than any seen yet: two looks that are both higher will do.
        if ($big -and $name -match '^excavator2?(Power|Shields)$' -and $nv.value -gt $old.value) { $big = $false }
        # Back up to what it had before the last value: that one was the misread.
        if ($big -and $falls -and $old['was'] -and $nv.value -gt $old.value -and $nv.value -le $old['was']) { $big = $false }
        $need = $(if ($name -eq 'lifeSupport' -and $old) { Get-PantheonLiveLifeSupportNeed -Old $old.value -New $nv.value -Secs $secs -Capsule ([bool]$o['capsuleLineAt'] -and [math]::Abs($At - [long]$o['capsuleLineAt']) -le 15000) -Sure ([int]$o.panelSeen[$name].sure) } elseif ($big) { 3 } else { 2 })
        if ($agree -lt $need) { continue }
        $o.panel[$name] = @{ value = $nv.value; of = $nv.of; at = $At; since = $At; x = $nv.x; y = $nv.y; looks = $agree; was = $(if ($old) { $old.value } else { $null }) }
        # The cryopod's shields are not alerted on; their highest is kept here for its ring (its health's by the alerts).
        if ($name -like '*Shields' -and (-not $o.panelMax[$name] -or $nv.value -gt $o.panelMax[$name])) { $o.panelMax[$name] = $nv.value }
        # Life support's steps, for the time it has left (Get-PantheonLiveLifeSupportLeft).
        if ($name -eq 'lifeSupport') {
            if (-not $o.Contains('lsSteps')) { $o.lsSteps = New-Object System.Collections.ArrayList }
            [void]$o.lsSteps.Add(@{ at = $At; value = [double]$nv.value })
            while ($o.lsSteps.Count -gt 60) { $o.lsSteps.RemoveAt(0) }
        }
        Test-PantheonLivePanelAlert -Live $Live -A $a -Name $name -Value ([double]$nv.value) -At $At -Rearm

    }
    # An excavator's timer stands still without power: one that falls between two looks has it again.
    if ($vals.Contains('excavatorTime') -and $o.detail -and $o.detail.exPower -eq 'out') {
        $was = $o['exTimeWas']; $tv = [double]$vals['excavatorTime'].value; $gap = $(if ($was) { ($At - [long]$was.at) / 1000.0 } else { 0 })
        if ($gap -ge 1.5 -and $gap -le 6 -and [long]$was.at -gt [long]$o.detail.exPowerAt -and $was.value - $tv -ge 0.5 * $gap -and $was.value - $tv -le $gap + 2) { $o.detail.exPower = $null }
        $o['exTimeWas'] = @{ at = $At; value = $tv }
    }
    foreach ($name in @($vals.Keys)) { if ($o.panel[$name] -and $script:LiveHealthNames.Contains($name)) { Add-PantheonLiveHealthPoint -Activity $a -Key $name -At ([long]$o.panel[$name].at) -Value ([double]$o.panel[$name].value) } }
}

# (2026-12-25, the owner: "I want the replay data from the mission to also include like defense targets health", "As it
# changes") What the mission guards, over time: every value the panel's reader took (looked at every 2 s, a value taken
# once looks agree), a point each time it changed. The log has no such thing: Mobile Defense writes the target's full
# health at each terminal's start (the same number every time), and a target's end is one line (see 'down').
$script:LiveHealthNames = [ordered]@{ cryopodHealth = 'Cryopod'; cryopodShields = 'Cryopod shields'; target = 'Defense target'; targetShields = 'Defense target shields'; exodamperA = 'Exodamper A'; exodamperB = 'Exodamper B'; lifeSupport = 'Life support'; excavatorHealth = 'Excavator'; excavatorShields = 'Excavator shields'; excavator2Health = 'Second excavator'; excavator2Shields = 'Second excavator shields'; boss = 'Boss' }
$script:LiveHealthMax = 2000

function Add-PantheonLiveHealthPoint {
    param($Activity, [string]$Key, [long]$At, [double]$Value)
    if (-not $Activity.Contains('healthLog')) { $Activity['healthLog'] = @{} }
    $log = $Activity['healthLog']
    if (-not $log[$Key]) { $log[$Key] = New-Object System.Collections.ArrayList }
    $p = $log[$Key]; $last = $(if ($p.Count) { $p[$p.Count - 1] } else { $null })
    if ($last -and ($last.value -eq $Value -or $At -lt $last.at)) { $last['until'] = [math]::Max([long]$last['until'], $At); return }
    [void]$p.Add(@{ at = $At; value = $Value; until = $At })
    # Too long: every second point of the older half goes (its start and end stay).
    if ($p.Count -gt $script:LiveHealthMax) { for ($i = [int]($p.Count / 2); $i -ge 1; $i -= 2) { $p.RemoveAt($i) } }
}

function Get-PantheonLiveTargetHealth {
    # The guarded things' health over time, for the mission's playback: [{ key; name; unit (health, shield or percent);
    # max: the full value as far as it was seen; points: [{ at: first read, until: last read the same (Unix ms); value }] }].
    # Not in the live view: it is long, and the page asks every second.
    param($Activity)
    if (-not $Activity -or -not $Activity.Contains('healthLog')) { return @() }
    $o = $Activity['objective']
    return @(foreach ($key in $script:LiveHealthNames.Keys) {
        $p = $Activity['healthLog'][$key]; if (-not $p) { continue }
        $most = ($p | ForEach-Object { $_.value } | Measure-Object -Maximum).Maximum
        $name = $script:LiveHealthNames[$key]
        # (Convoy's vehicle has the cryopod's panel; a Hell-Scrub's gauge is survivability.)
        if ($key -like 'cryopod*' -and [string]$Activity['missionType'] -eq 'MT_CONVOY_DEFENSE') { $name = $name -replace '^Cryopod', 'Convoy' }
        if ($key -eq 'lifeSupport' -and [string]$Activity['name'] -match 'Hell-Scrub') { $name = 'Survivability' }
        if ($key -eq 'boss' -and $Activity.Contains('assassinBoss')) { $name = [string]$Activity['assassinBoss'].name }
        [ordered]@{ key = $key; name = $name; unit = $(if ($key -in 'lifeSupport', 'boss') { 'percent' } elseif ($key -like '*Shields') { 'shield' } else { 'health' })
            max = $(if ($key -in 'lifeSupport', 'boss') { 100 } elseif ($key -eq 'cryopodHealth') { Get-PantheonLiveCryopodFull -Objective $o -Health $most } elseif ($key -eq 'target' -and [double]$o['targetHealth'] -gt $most) { [double]$o['targetHealth'] } else { $most })
            points = @($p | ForEach-Object { [ordered]@{ at = [long]$_.at; until = [long]$_['until']; value = $_.value } }) }
    })
}

function ConvertTo-PantheonSyndicateName {
    # The syndicates' names as the game's paths write them (NewLoka, ArbitersOfHexis, Perrin...) in words.
    param([string]$Key)
    # (normalise, 2026-12-19) The shared vocabulary's syndicates know these words as aliases.
    $named = Get-PantheonVocabName -Kind 'syndicate' -Word $Key
    if ($named) { return $named }
    return ($Key -creplace '(?<=[a-z])(?=[A-Z])', ' ')
}

function Get-PantheonLiveCryopodFull {
    # (2026-12-12) The cryopod's full health: the highest seen, unless its bar says otherwise (the median of 3 looks or
    # more, more than 12% away): Pantheon started after the cryopod was hit (the highest seen is too low), or a misread
    # was taken. Its health shown now is the least it can be.
    param($Objective, [double]$Health)
    $o = $Objective
    $seen = [double]$o.panelMax['cryopodHealth']
    if ($o.Contains('cryoFull') -and $o.cryoFull.Count -ge 3) {
        $s = @($o.cryoFull | Sort-Object); $med = [double]$s[[int][math]::Floor($s.Count / 2)]
        if ($seen -le 0 -or [math]::Abs($seen - $med) / $med -gt 0.12) { return [math]::Max($med, $Health) }
    }
    return [math]::Max($seen, $Health)
}

function Get-PantheonLiveCryopodRing {
    # (2026-12-12, the owner's ask) The Defense cryopod's ring: its health over the highest seen (pct), and whether it
    # has shields (shield: $true / $false, the blue ring outside; $null when not read in the last 15 s, as they are
    # missed more often), at its line (1080-high rows). $null unless its health was read in the last 10 s (a busy scene
    # misses looks for several seconds; the health moves slowly, owner's Steel Path defense).
    param($Activity, [long]$NowMs)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or -not $a.objective -or $a.objective.mode -ne 'defense' -or -not $a.objective.panel) { return $null }
    $o = $a.objective; $s = $o.panel['cryopodShields']; $h = $o.panel['cryopodHealth']
    if (-not $h -or ($NowMs - [long]$h.at) -gt 10000) { return $null }
    if ($s -and ($NowMs - [long]$s.at) -gt 15000) { $s = $null }
    $mh = Get-PantheonLiveCryopodFull -Objective $o -Health ([double]$h.value)
    if ($mh -le 0) { return $null }
    return @{ pct = [int][math]::Round(100 * $h.value / $mh); y = [int]$h.y; shield = $(if ($s) { [double]$s.value -gt 0 } else { $null }); shields = $(if ($s) { $s.value } else { $null }); health = $h.value }
}

function Get-PantheonLiveExcavatorRings {
    # (2026-12-25) Each running excavator's ring, as the cryopod's: @{ pct; y; shield }, health read in the last 10 s.
    param($Activity, [long]$NowMs)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or -not $a.objective -or $a.objective.mode -ne 'excavation' -or -not $a.objective.panel) { return @() }
    $o = $a.objective
    return @(foreach ($nm in 'excavator', 'excavator2') {
        $h = $o.panel["$($nm)Health"]; $s = $o.panel["$($nm)Shields"]
        if (-not $h -or ($NowMs - [long]$h.at) -gt 10000) { continue }
        if ($s -and ($NowMs - [long]$s.at) -gt 15000) { $s = $null }
        $full = [math]::Max([double]$o.panelMax["$($nm)Health"], [double]$h.value)
        if ($full -gt 0) { @{ pct = [int][math]::Round(100 * $h.value / $full); y = [int]$h.y; shield = $(if ($s) { [double]$s.value -gt 0 } else { $null }) } }
    })
}

function Get-PantheonLiveLifeSupportLeft {
    # (2026-12-12, the owner's ask: "an overlay next to the life support percentage indicator that indicates estimated
    # time left") The log says when life support's icons change, never its percentage: the time left comes from the
    # panel's readings. The rate is how fast it fell since it last rose (a capsule), over 6 s at least; the time left is
    # what was read last over that rate, less the time since. $null when there is no fall to go by or the reading is
    # older than 30 s (on a pale background the percentage is read only every 10 s or so: Mot, 2026-12-12; the time left counts down in between). @{ seconds; pct; x; y } (x, y: the percentage's place, in 1080-high rows).
    param($Activity, [long]$NowMs)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or -not $a.objective -or $a.objective.mode -ne 'survival') { return $null }
    $o = $a.objective
    if (-not $o.Contains('lsSteps') -or -not $o.panel -or -not $o.panel.lifeSupport) { return $null }
    $ls = $o.panel.lifeSupport
    if ((Get-PantheonLivePlayMs -Activity $a -From ([long]$ls.at) -To $NowMs) -gt 30000) { return $null }
    $st = $o.lsSteps; $n = $st.Count
    if ($n -lt 2) { return $null }
    # A capsule: a rise of 3 points or more. A point either way is the reader's wobble (73, 74, 73 on the owner's
    # Fornax survival, 2026-12-12), which kept starting the stretch again so the time left never showed.
    $j = 0; for ($i = $n - 1; $i -ge 1; $i--) { if ($st[$i].value -ge $st[$i - 1].value + 3) { $j = $i; break } }
    $last = $st[$n - 1]
    # (2026-12-27) By the time played: a stay in the pause menu drained nothing.
    $since = Get-PantheonLivePlayMs -Activity $a -From ([long]$last.at) -To $NowMs; $held = $NowMs - [long]$last.at - $since
    # Too short a stretch since the last capsule: the rate from the last stretch that had one (kept on the objective).
    $useKept = { if ($o.Contains('lsRate') -and $o.lsRate -gt 0) { return @{ seconds = [int][math]::Min(2147483647.0, [math]::Max(0.0, [math]::Round($last.value / $o.lsRate - $since / 1000.0))); pct = $last.value; x = $ls.x; y = $ls.y; until = [long]($last.at + $held + 1000.0 * $last.value / $o.lsRate) } }; return $null }
    # A line fitted through every step since the top, over 15 s at least: on a bright background the panel is read on
    # few looks, a step is taken late, and two steps alone gave 1:44 for several minutes (the owner's fissure Kuva
    # survival, 2026-12-12: 93% held 20 s, then 85, 81, 80 within 7 s, the screen going 88 down steadily).
    $pts = @(for ($i = $j; $i -lt $n; $i++) { $st[$i] })
    if ($pts.Count -lt 3) { return (& $useKept) }
    $played = @(foreach ($p in $pts) { (Get-PantheonLivePlayMs -Activity $a -From ([long]$pts[0].at) -To ([long]$p.at)) / 1000.0 })
    $span = $played[-1]
    if ($span -lt 15) { return (& $useKept) }
    $mt = 0.0; $mv = 0.0; for ($i = 0; $i -lt $pts.Count; $i++) { $mt += $played[$i]; $mv += $pts[$i].value }; $mt /= $pts.Count; $mv /= $pts.Count
    $sxy = 0.0; $sxx = 0.0; for ($i = 0; $i -lt $pts.Count; $i++) { $dt = $played[$i] - $mt; $sxy += $dt * ($pts[$i].value - $mv); $sxx += $dt * $dt }
    if ($sxx -le 0) { return $null }
    $rate = -$sxy / $sxx
    # Not draining (held at full by capsules, 2026-12-12: 99 and 100 for half a minute gave 382:18): nothing shown.
    if ($rate -lt 0.1) { return $null }
    $o['lsRate'] = $rate
    $left = $last.value / $rate - $since / 1000.0
    if ($left -gt 900) { return $null }
    # (2026-12-15) until: when it runs out (Unix ms), for the overlay to count down by itself between the helper's looks.
    return @{ seconds = [int][math]::Min(2147483647.0, [math]::Max(0.0, [math]::Round($left))); pct = $last.value; x = $ls.x; y = $ls.y; until = [long]($last.at + $held + 1000.0 * $last.value / $rate) }
}

function Add-PantheonLiveSiphonSample {
    # (2026-12-12, the owner's Kuva survival) Each running siphon has a block in the objective panel, under life support:
    # its health (a red number alone on its line, 9300 full in that run, 8383 in another), a red bar, KUVA HARVESTER
    # and its timer. Blocks stack in the order the siphons started; when one ends the others move up. A block's number
    # is taken when two looks in a row agree (the second at most 2% over and 25% under the first: a siphon under fire
    # loses health between looks); its first value is its 100% (the panel shows no maximum).
    param($A, [long]$At, $Tokens)
    $bars = $A.siphonBars
    $nums = @($Tokens | Where-Object { $_.kind -eq 'number' -and -not $_.after -and $_.value -ge 1000 -and $_.value -lt 1000000 -and $_.x -lt 130 -and $_.y -ge 200 } | Sort-Object { $_.y })
    # Blocks are about 85 rows apart: a number closer under another is not a block (a damage number).
    $blocks = New-Object System.Collections.ArrayList
    foreach ($n in $nums) { if (-not $blocks.Count -or $n.y - $blocks[$blocks.Count - 1].y -ge 55) { [void]$blocks.Add($n) } }
    for ($i = 0; $i -lt [math]::Min($blocks.Count, $bars.Count); $i++) {
        $b = $bars[$i]; $v = [double]$blocks[$i].value
        $ok = $null -ne $b.seen -and ($At - $b.seenAt) -le 6000 -and $v -le $b.seen * 1.02 + 1 -and $v -ge $b.seen * 0.75 -and ($b.max -eq 0 -or $v -le $b.max * 1.02)
        $b.seen = $v; $b.seenAt = $At
        if (-not $ok) { continue }
        $b.value = $v; $b.at = $At; $b.y = [int]$blocks[$i].y
        if ($v -gt $b.max) { $b.max = $v }
    }
}

function Test-PantheonLivePanelAlert {
    # Health-like values: life support (a %), the defended targets' and exodampers' health (a number, as a share of
    # the highest seen: a new target or a refill raises it). Each step alerts once until the value climbs back over it.
    # -Rearm: only clear the steps the value has climbed back over (a value just taken, before a look confirms it).
    param($Live, $A, [string]$Name, [double]$Value, [long]$At, [switch]$Rearm)
    $o = $A.objective
    $what = @{ lifeSupport = 'Life support'; target = 'The defense target'; exodamperA = 'Exodamper A'; exodamperB = 'Exodamper B'; cryopodHealth = 'The cryopod'; excavatorHealth = 'The excavator'; excavator2Health = 'The second excavator' }[$Name]
    if (-not $what) { return }
    # (2026-12-15, the owner's Convoy) Convoy's vehicle has the cryopod's health panel: "The cryopod at 70%" was the convoy.
    if ($Name -eq 'cryopodHealth' -and [string]$A['missionType'] -eq 'MT_CONVOY_DEFENSE') { $what = 'The convoy' }
    # (2026-12-18, the play watch) A Hell-Scrub's gauge is "SURVIVABILITY" on its panel, and it rocks round 50% as the
    # scrubbing refills it: "Life support at 50%" was told again and again. Its word, and a step is told
    # again only once the gauge has climbed 15 points back over it (5 elsewhere).
    $climb = 5; $again = 0
    # (2026-12-26, a Temporal Archimedea) "Life support at 50%" was told four times in 99 s as capsules refilled it: 15 points
    # and a minute for every Survival.
    if ($Name -eq 'lifeSupport') { $climb = 15; $again = 60000 }
    if ($Name -eq 'lifeSupport' -and ([string]$A['name']) -match 'Hell-Scrub') { $again = 0; $what = 'Survivability' }
    if ($Name -eq 'lifeSupport') { $pct = $Value }
    else {
        # (2026-12-26, the owner's Silica) While the Tau engineer walks between its points its health stood at 53,699 instead
        # of 8,332, for half a minute each time: taken as the full health, it made two false warnings at the next point. The
        # full health only rises while it is being defended (4 s in, once the panel shows it again).
        $walks = $Name -eq 'target' -and $A.Contains('engWalks') -and ($A['engWalks'] -or $At - [long]$A['engStoodAt'] -lt 4000)
        if (-not $o.panelMax[$Name] -or ($Value -gt $o.panelMax[$Name] -and -not $walks)) { $o.panelMax[$Name] = $Value; $o.panelAlerted[$Name] = @{} }
        $pct = $(if ($Name -eq 'cryopodHealth') { 100.0 * $Value / (Get-PantheonLiveCryopodFull -Objective $o -Health $Value) } else { 100.0 * $Value / $o.panelMax[$Name] })
    }
    if (-not $o.panelAlerted[$Name]) { $o.panelAlerted[$Name] = @{} }
    $done = $o.panelAlerted[$Name]
    $low = [string]$script:PanelAlertLow
    # (the last warning, under 20%, is given again as soon as it was over 35% in between: the minute is for the others)
    foreach ($k in @($done.Keys)) { if ($pct -gt [double]$k + $climb -and ($k -eq $low -or ($At - [long]$done[$k]) -ge $again)) { $done.Remove($k) } }
    if ($Rearm) { return }
    if ($pct -lt $script:PanelAlertLow) {
        if (-not $done[$low]) { $done[$low] = $At; foreach ($s in $script:PanelAlertSteps) { $done[[string]$s] = $At }; Add-PantheonLiveEvent -Live $Live -At $At -Kind 'alert' -Text ("$what is under 20%: " + [math]::Round($pct) + '%!') -Notify }
        return
    }
    foreach ($s in ($script:PanelAlertSteps | Sort-Object)) {   # (the lowest one it is under: 48% was told twice, for 75 and for 50)
        if ($pct -le $s -and -not $done[[string]$s]) {
            foreach ($s2 in $script:PanelAlertSteps) { if ($s2 -ge $s) { $done[[string]$s2] = $At } }
            Add-PantheonLiveEvent -Live $Live -At $At -Kind 'alert' -Text ("$what at " + [math]::Round($pct) + '%') -Notify
            break
        }
    }
}

function Test-PantheonLiveSquadWindow {
    # (s59) Whether the squad panel's reactant counts are worth a look: a fissure mission being played, with others.
    param($Live)
    $a = $Live.activity
    return [bool]($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing' -and $a.fissure -and $a.squad -gt 1)
}

function Add-PantheonLiveSquadSample {
    # (s59, owner: "keep track of void trace count for player, and in squads for the whole team. If a teammate's
    # void traces are going up, and the player hasn't collected as much in a similar time, tell player that xx other
    # player is where the traces are.") The count the game shows in a mission is the reactant (the drops a fissure's
    # corrupted enemies leave, up to 10 each, turned into Void Traces at the end): the player's from the objective
    # panel, each teammate's from the squad panel's rows (Rows: top to bottom, each @{ y; text }). A row's count is
    # taken at two agreeing looks; it only climbs in a mission, so a lower one needs three. Rows are the teammates in
    # the order they joined.
    # Own: the ring around the panel's drop icon (Interception; -1 when not read), else the panel's 'n/10'.
    param($Live, [long]$At, $Rows, [int]$Own = -1)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission') { return }
    if (-not $a.reactant) { $a.reactant = @{ rows = @{}; own = New-Object System.Collections.ArrayList; hinted = @{}; ring = @{ value = $null; seenValue = $null; seenAt = 0; agree = 0 } } }
    $st = $a.reactant
    if ($Own -ge 0 -and $Own -le 10) {
        $rg = $st.ring
        $rg.agree = $(if ($rg.seenValue -eq $Own -and ($At - $rg.seenAt) -le 6000) { $rg.agree + 1 } else { 1 })
        $rg.seenValue = $Own; $rg.seenAt = $At
        if ($rg.value -ne $Own -and $rg.agree -ge $(if ($null -ne $rg.value -and $Own -lt $rg.value) { 3 } else { 2 })) { $rg.value = $Own }
    }
    $ownNow = $(if ($null -ne $st.ring.value) { [int]$st.ring.value } elseif ($a.objective.panel.reactant) { [int]$a.objective.panel.reactant.value } else { $null })
    if ($null -ne $ownNow) { $oh = $st.own; if ($oh.Count -eq 0 -or $oh[$oh.Count - 1].value -ne $ownNow) { [void]$oh.Add(@{ at = $At; value = $ownNow }) } }
    $mates = @($a.players | Where-Object { $_ -ne $Live.self -and -not ($a.left -contains $_) })
    # (2026-12-27) A row is a teammate by its height, not by its number: with the first drop faded away the second teammate's count
    # was taken for the first's. The first stands at y 192, each further one 55 lower (11 of 11 pictures of one mission). Where
    # no count stands at such a height, the order counts as before.
    $place = { param($y) $i = [int][math]::Round(($y - 192) / 55.0); if ($i -ge 0 -and $i -le 2 -and [math]::Abs($y - 192 - 55 * $i) -le 8) { $i } else { -1 } }
    $placed = @(@($Rows) | Where-Object { $_ -and "$($_.text)" -match '^\d{1,2}$' -and (& $place $_.y) -ge 0 }).Count -gt 0
    $n = -1
    foreach ($r in @($Rows)) {
        $n++; $k = $(if ($placed) { & $place $r.y } else { $n }); if ($k -lt 0) { continue }
        if ("$($r.text)" -notmatch '^\d{1,2}$' -or [int]$r.text -gt 10) { continue }
        $v = [int]$r.text
        $row = $st.rows["$k"]
        if (-not $row) { $row = @{ value = $null; seenValue = $null; seenAt = 0; agree = 0; hist = New-Object System.Collections.ArrayList }; $st.rows["$k"] = $row }
        $row.agree = $(if ($row.seenValue -eq $v -and ($At - $row.seenAt) -le 6000) { $row.agree + 1 } else { 1 })
        $row.seenValue = $v; $row.seenAt = $At
        if ($row.value -eq $v) { continue }
        if ($row.agree -lt $(if ($null -ne $row.value -and $v -lt $row.value) { 3 } else { 2 })) { continue }
        $row.value = $v; [void]$row.hist.Add(@{ at = $At; value = $v })
        # The hint: this teammate gained 3 or more in the last minute and the player at least 3 fewer.
        $name = $(if ($k -lt $mates.Count) { $mates[$k] } else { 'A teammate' })
        $gain = { param($h) $now = $(if ($h.Count) { $h[$h.Count - 1].value } else { 0 }); $then = 0; foreach ($e in $h) { if ($e.at -le $At - 60000) { $then = $e.value } }; $now - $then }
        $mg = & $gain $row.hist; $og = & $gain $st.own
        # Only with the player's own count read: unread it counted as 0, and the hint came with the relic already full
        # (the owner's Omnia survival of 2026-12-11: 'you +0' at 10 of 10).
        if ($mg -ge 3 -and $og -le $mg - 3 -and $null -ne $ownNow -and [int]$ownNow -lt 10 -and ($At - [long]$st.hinted[$name]) -ge 120000) {
            $st.hinted[$name] = $At
            Add-PantheonLiveEvent -Live $Live -At $At -Kind 'hint' -Text "$name is where the reactant is: +$mg in the last minute, you +$og" -Notify
        }
    }
}

function Add-PantheonLiveProfitTaker {
    # (2026-12-15) The Profit-Taker as the mission's boss, once: its ring (health from the boss bar on screen) and a boss
    # entry, from the bounty's stage line or its first line of its own.
    param($Live, $A, [long]$At)
    if ($A.Contains('assassinBoss')) { return }
    $A['assassinBoss'] = @{ name = 'Profit-Taker'; at = $At; plates = 0; phase = 'its shields' }
    [void]$A.bosses.Add(@{ name = 'Profit-Taker'; level = $null; spawnedAt = $At; killedAt = [long]0 })
    Add-PantheonLiveEvent -Live $Live -At $At -Kind 'boss' -Text 'Profit-Taker: the fight begins' -Notify
}

function Test-PantheonLiveBossWindow {
    # Whether the screen is worth a look: a mission, and a boss announced, alive, killed in the last 15 s, or a bar
    # span still open.
    param($Live, [long]$NowMs)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'playing') { return $false }
    if ($a.pendingBossLevel) { return $true }
    if ($a.Contains('assassinBoss') -and -not $a['assassinBoss']['done']) { return $true }
    foreach ($b in $a.bosses) { if (-not $b.killedAt -or ($NowMs - $b.killedAt) -lt 15000) { return $true } }
    $last = $(if ($a.barSpans.Count) { $a.barSpans[$a.barSpans.Count - 1] } else { $null })
    return [bool]($last -and -not $last.goneAt)
}

function Add-PantheonLiveBarSample {
    # Fill: the health or armour left (0..1, the green part not counted); Grey: the boss can't be hurt now.
    param($Live, [long]$At, [bool]$Seen, [double]$Fill = -1, [bool]$Grey = $false, [double]$Shield = -1)
    $a = $Live.activity
    if (-not $a -or $a.kind -ne 'mission') { return }
    $span = $(if ($a.barSpans.Count) { $a.barSpans[$a.barSpans.Count - 1] } else { $null })
    if ($span -and -not $span.goneAt -and ($At - $span.lastSeen) -gt 2000) { $span.goneAt = $span.lastSeen }
    if (-not $Seen) { return }
    if (-not $span -or $span.goneAt) {
        $span = @{ shownAt = $At; lastSeen = $At; goneAt = [long]0; greyMs = [long]0; lastGrey = $false; samples = New-Object System.Collections.ArrayList }
        [void]$a.barSpans.Add($span)
        while ($a.barSpans.Count -gt 50) { $a.barSpans.RemoveAt(0) }
    }
    if ($span.lastGrey -and $Grey) { $span.greyMs += $At - $span.lastSeen }
    $span.lastSeen = $At; $span.lastGrey = $Grey
    if ($span.samples.Count -lt 600) { [void]$span.samples.Add(@($At, [math]::Round($Fill, 3), $Grey, [math]::Round($Shield, 3))) }
}

function Get-PantheonLiveBarFor {
    # The bar on screen for a boss: every span overlapping its life (20 s of slack either side, for the bar showing
    # before the log's "spawned" line and lingering after "killed"), joined: a boss that leaves the screen and comes
    # back has several. $null when none.
    param($Activity, $Boss)
    $from = $Boss.spawnedAt - 20000
    $to = $(if ($Boss.killedAt) { $Boss.killedAt + 20000 } else { [long]::MaxValue })
    $hits = @($Activity.barSpans | Where-Object { $_.shownAt -le $to -and $(if ($_.goneAt) { $_.goneAt } else { $_.lastSeen }) -ge $from })
    if (-not $hits.Count) { return $null }
    $first = $hits[0]; $last = $hits[$hits.Count - 1]
    $on = 0; $grey = 0; $looks = 0
    foreach ($h in $hits) { $on += $(if ($h.goneAt) { $h.goneAt } else { $h.lastSeen }) - $h.shownAt; $grey += $h.greyMs; $looks += $h.samples.Count }
    $lastS = $(if ($last.samples.Count) { $last.samples[$last.samples.Count - 1] } else { $null })
    return [ordered]@{
        shownAt = $first.shownAt; goneAt = $last.goneAt; onScreenMs = $on; spans = $hits.Count
        shownAfterSpawnMs = $first.shownAt - $Boss.spawnedAt
        goneAfterKillMs = $(if ($Boss.killedAt -and $last.goneAt) { $last.goneAt - $Boss.killedAt } else { $null })
        fill = $(if ($lastS -and $lastS[1] -ge 0) { $lastS[1] } else { $null })
        shield = $(if ($lastS -and $lastS[3] -ge 0) { $lastS[3] } else { $null })
        greyNow = $(if ($lastS) { [bool]$lastS[2] } else { $false })
        greyMs = $grey
        looks = $looks
    }
}
$script:LiveHeadBytes = 4096
function Get-PantheonLiveHeadHash {
    # The hash of a file's first N bytes, or '' when they cannot be read (or there are fewer).
    param([string]$Path, [int]$N)
    $fs = $null
    try {
        $fs = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        $b = New-Object byte[] $N; $got = 0
        while ($got -lt $N) { $k = $fs.Read($b, $got, $N - $got); if ($k -le 0) { break }; $got += $k }
        if ($got -lt $N) { return '' }
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [Convert]::ToBase64String($sha.ComputeHash($b)) } finally { $sha.Dispose() }
    } catch { return '' } finally { if ($fs) { $fs.Dispose() } }
}
function Update-PantheonLiveClock {
    # (2026-12-25, the owner: "the placement data needs to be correlated or accounting for proper delays in EE log reading")
    # An event's time is the line's own, never when it was read (the game writes the file in blocks: a line can come 30 s
    # late). What is left is the clock's: the log says when it began in whole seconds, so every time in it is up to a
    # second early. No line is read before it is written, so the least (read - written) over the session's lines is the
    # most the log can be early: Live.clockSeen. One line a read is enough, the last with a time.
    param($Live, [string[]]$Lines, [long]$ReadMs)
    if (-not $Live.logStartMs) { return }
    for ($i = $Lines.Count - 1; $i -ge 0 -and $i -ge $Lines.Count - 20; $i--) {
        $t = [regex]::Match([string]$Lines[$i], '^\s*!?(\d+\.\d+) ')
        if (-not $t.Success) { continue }
        $late = $ReadMs - (ConvertTo-PantheonLiveMs -Live $Live -Seconds ([double]::Parse($t.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)))
        if ($null -eq $Live['clockSeen'] -or $late -lt [long]$Live['clockSeen']) { $Live['clockSeen'] = [long]$late }
        return
    }
}
function Get-PantheonLiveClockOff {
    # How much to add to the log's times for the PC's clock (ms, 0 to 1000), or $null when no line was read soon enough
    # after it was written to tell (then up to a second either way is not known).
    param($Live)
    if ($null -eq $Live['clockSeen'] -or [long]$Live['clockSeen'] -gt 1500) { return $null }
    return [int][math]::Max(0, [math]::Min(1000, [long]$Live['clockSeen']))
}
function Reset-PantheonLiveLog {
    # A new log: read from its start, with nothing of the old one's game carried over (its own start line, read again,
    # says when this game started).
    param($Live)
    $Live['clockSeen'] = $null; $Live.Remove('fusionAsk')
    $Live.offset = 0; $Live.carry = ''; $Live.headN = 0; $Live.headHash = ''; $Live.newLogs = [int]$Live.newLogs + 1
    $Live.activity = $null; $Live.previous = $null; $Live.screen = $null; $Live.pendingRelics.Clear(); $Live.logStartMs = [long]0; $Live.build = $null; $Live.pomAt = [long]0; $Live.pomLeftAt = [long]0
    [void]$Live.tradeText.Clear(); $Live.tradeOpen = $false; $Live.tradeDirty = $false; $Live.trades = @(); $Live.purchases = @()
}
function Update-PantheonLiveFile {
    # Reads what the game added to EE.log since the last look. A new game session's log is told by a file shorter than
    # what was read of it, or (2026-12-19) by first bytes that are not the ones read: the game started again and wrote
    # a log already as long as the old one was read when the helper looked (a small old log, the helper held up).
    # (2026-12-28) MaxBytes, MaxMs: how much one look reads at most and how long it feeds lines, for the helper's loop; the rest
    # comes with the next look, and the trades are made once the log is read to its end. 0: the usual piece, for as long as it takes.
    param($Live, [int]$MaxBytes = 0, [int]$MaxMs = 0)
    $fed = [System.Diagnostics.Stopwatch]::StartNew()
    $path = $Live.path
    if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    $info = Get-Item -LiteralPath $path
    if (-not $info) { return $false }   # (bug hunt 8) gone between the two
    $Live.lastWriteMs = [long]([DateTimeOffset]::new($info.LastWriteTimeUtc).ToUnixTimeMilliseconds())
    if ($info.Length -lt $Live.offset -or ($Live.headN -gt 0 -and $info.Length -lt $Live.headN)) { Reset-PantheonLiveLog -Live $Live }
    elseif ($Live.headN -gt 0) {
        $h = Get-PantheonLiveHeadHash -Path $path -N $Live.headN
        if ($h -and $h -cne $Live.headHash) { Reset-PantheonLiveLog -Live $Live }
    }
    # the first bytes kept: up to 4 KB, more of them as the log grows to it (the ones kept were just found the same)
    $want = [int][math]::Min($script:LiveHeadBytes, $info.Length)
    if ($want -gt $Live.headN) { $h = Get-PantheonLiveHeadHash -Path $path -N $want; if ($h) { $Live.headN = $want; $Live.headHash = $h } }
    $Live.fileLength = $info.Length
    if ($info.Length -eq $Live.offset) {
        if ($Live.tradeDirty -and -not (Test-PantheonRequestWaiting)) { Update-PantheonLiveTrades -Live $Live }   # (one left for a request, below)
        return $false
    }
    $fs = $null
    try {
        $fs = [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        [void]$fs.Seek($Live.offset, [IO.SeekOrigin]::Begin)
        $want = [int][math]::Min($(if ($MaxBytes -gt 0) { $MaxBytes } else { $script:LiveChunkBytes }), $info.Length - $Live.offset)
        $buf = New-Object byte[] $want
        $got = 0
        while ($got -lt $want) { $n = $fs.Read($buf, $got, $want - $got); if ($n -le 0) { break }; $got += $n }
    } catch { return $false } finally { if ($fs) { $fs.Dispose() } }
    $readMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($got -le 0) { return $false }
    # (Bug hunt 8) A character cut by the end of the read (the 1 MB limit, or the game writing half a line) is left for
    # the next one: decoded on its own each half became U+FFFD, and a player's name with a platform icon (3 bytes) lost
    # it. Only the bytes after the last whole character are left; a byte that starts nothing is decoded as before.
    $c = 0; while ($c -lt 3 -and $c -lt $got -and ($buf[$got - 1 - $c] -band 0xC0) -eq 0x80) { $c++ }
    if ($c -lt $got) {
        $lead = $buf[$got - 1 - $c]
        $need = $(if (($lead -band 0xF8) -eq 0xF0) { 4 } elseif (($lead -band 0xF0) -eq 0xE0) { 3 } elseif (($lead -band 0xE0) -eq 0xC0) { 2 } else { 1 })
        if ($c + 1 -lt $need) { $got = $got - 1 - $c }
    }
    if ($got -le 0) { return $false }
    $Live.offset += $got
    $text = $Live.carry + [Text.Encoding]::UTF8.GetString($buf, 0, $got)
    $cut = $text.LastIndexOf("`n")
    if ($cut -lt 0) { $Live.carry = $text; return $true }
    $Live.carry = $text.Substring($cut + 1)
    # (2026-12-19) The "\r" of a CR LF line end before that last "\n" is not part of the last line: it was, at the end of
    # each read of a log written so (and a rule ending in $ missed that line). The lines are as many, so a stop below
    # still finds where to read again by counting the bytes 10.
    $end = $(if ($cut -gt 0 -and $text[$cut - 1] -eq "`r") { $cut - 1 } else { $cut })
    $lines = $text.Substring(0, $end) -split "`r?`n"
    # (2026-12-19, the look waits) Fed in slices (Add-PantheonLiveLines takes lines in any batches: the game writes
    # them so). A request waiting stops it after a slice: the log is read again from the end of the last line fed,
    # found in the bytes read (byte 10 ends a line and is never inside a character; the carry has none).
    Update-PantheonLiveClock -Live $Live -Lines $lines -ReadMs $readMs
    $done = 0
    while ($done -lt $lines.Count) {
        $n = [math]::Min($script:LiveSliceLines, $lines.Count - $done)
        $slice = $(if ($done -eq 0 -and $n -eq $lines.Count) { $lines } else { [string[]]$lines[$done..($done + $n - 1)] })
        # (2026-12-23, the lead) A line that throws no longer loses the rest of its slice (the offset has moved on):
        # it is skipped and noted (Live.badLines: the message only, never the line, which can name other players),
        # and the rest is fed, again after each one that throws. The usual path is the one call, as before.
        $rest = $slice
        while ($rest.Count) {
            $Live['badLine'] = $null
            try { Add-PantheonLiveLines -Live $Live -Lines $rest -NoTrades; break }
            catch {
                $bad = $Live['badLine']; $at = -1
                if ($null -ne $bad) { for ($i = 0; $i -lt $rest.Count; $i++) { if ([object]::ReferenceEquals($rest[$i], $bad)) { $at = $i; break } } }
                $Live['badLineCount'] = [long]$Live['badLineCount'] + 1   # (read by index: safe for a Live made anywhere, under any StrictMode)
                if ($null -eq $Live['badLines']) { $Live['badLines'] = New-Object System.Collections.ArrayList }
                # the message with its quoted parts folded: it can quote a piece of the line (a player's name)
                if ($Live['badLines'].Count -lt 20) { [void]$Live['badLines'].Add(([string]$_.Exception.Message -replace "'[^']*'", "'...'" -replace '"[^"]*"', '"..."')) }
                if ($at -lt 0) { break }   # not one line's fault: the rest of the slice is left, as before
                $rest = $(if ($at + 1 -lt $rest.Count) { [string[]]$rest[($at + 1)..($rest.Count - 1)] } else { [string[]]@() })
            }
        }
        if ($null -ne $Live.watchBuffer) { $Live.watchBuffer.AddRange([string[]]$slice) }
        $done += $n
        if ($done -ge $lines.Count) { break }
        $asked = Test-PantheonRequestWaiting
        if ($asked -or ($MaxMs -gt 0 -and $fed.ElapsedMilliseconds -ge $MaxMs)) {
            $pos = -1
            for ($i = 0; $i -lt $done; $i++) { $pos = [Array]::IndexOf($buf, [byte]10, $pos + 1) }
            $Live.offset = $Live.offset - $got + $pos + 1; $Live.carry = ''
            if ($asked) { $Live.stoppedForRequest = [long]$Live.stoppedForRequest + 1 }
            break
        }
    }
    # (made again from all the session's trade lines: on a made-up log with 438 trades 0.4 s and more, so with a
    # request waiting it is left for the next look)
    if ($MaxBytes -gt 0 -and $Live.offset -lt $Live.fileLength) { return $true }
    if ($Live.tradeDirty -and -not (Test-PantheonRequestWaiting)) { Update-PantheonLiveTrades -Live $Live }
    return $true
}

# (2026-12-18) How long the last Get-PantheonLiveView's parts took (ms): the helper records them for /api/perf.
$script:LiveViewTimes = [System.Collections.ArrayList]::new()
function Get-PantheonLiveViewTimes { return @($script:LiveViewTimes) }

function Get-PantheonLiveTileset {
    # (2026-12-25, for the map's tiles) The tileset a mission is played in: the folder after /Proc/ of the newest level it
    # loaded ("/Lotus/Levels/Proc/TauFornax/DocksToCasinoSpy/<seed>.lp" -> "TauFornax"), '' when none was loaded. The ship
    # and the hubs are left out: the way home loads while the mission is still the latest place.
    param($Activity)
    if (-not $Activity -or $Activity.kind -ne 'mission' -or -not $Activity.Contains('levels')) { return '' }
    $set = ''
    foreach ($l in $Activity['levels']) { if ([string]$l.path -match '^/Lotus/Levels/Proc/(?!PlayerShip|Hub/)(?<set>\w+)/') { $set = $Matches.set } }
    return $set
}

function Get-PantheonLiveView {
    # What the companion page is sent: plain values only.
    param($Live, [long]$NowMs = 0)
    if (-not $NowMs) { $NowMs = Get-PantheonLiveNowMs }
    $script:LiveViewTimes = [System.Collections.ArrayList]::new()
    $vSw = [System.Diagnostics.Stopwatch]::StartNew()
    $vTime = { param([string]$Part) [void]$script:LiveViewTimes.Add(@{ name = $Part; ms = [int]$vSw.ElapsedMilliseconds }); $vSw.Restart() }
    $shape = {
        param($a)
        if (-not $a) { return $null }
        [ordered]@{
            kind = $a.kind; name = $a.name; node = $a.node; missionType = $a.missionType; steelPath = ([bool]$a.steelPath -and -not ($a.Contains('nightwalk') -and $a['nightwalk'])); nightwalk = [bool]($a.Contains('nightwalk') -and $a['nightwalk']); fissure = [bool]$a.fissure
            state = $a.state; outcome = $a.outcome; startedAt = $a.startedAt; endedAt = $a.endedAt; spawnedAt = $a['spawnedAt']; extractAt = $a['extractAt']; extractPos = $a['extractPos']; wayOutPos = $(if ($a.Contains('wayOut')) { $a['wayOut'].pos } else { $null }); pausedAt = $(if ($a.Contains('pausedAt') -and $a['pausedAt'] -and -not $a['pauseLeftAt'] -and -not $a.endedAt) { $a['pausedAt'] } else { $null }); pausedMs = (Get-PantheonLivePausedMs -Activity $a -From ([long]$a.startedAt) -To $(if ($a.endedAt) { [long]$a.endedAt } elseif ($a.Contains('pausedAt') -and $a['pausedAt']) { [long]$a['pausedAt'] } else { $NowMs })); tileset = (Get-PantheonLiveTileset -Activity $a); squad = $a.squad; players = @($a.players); frames = (Get-PantheonLiveSquadFrames -Activity $a)
            # (2026-12-23) An Archimedea chain's mission: kind (CT_LAB | CT_HEX), n of `of`, elite ($true, $false, or $null
            # when the log does not say), its deviation and risks as codes (the ones applied, when Elite is known).
            archimedea = $(if ($a.Contains('archimedea') -and $a['archimedea']) { $ar = $a['archimedea']; [ordered]@{ kind = $ar.kind; n = $ar.n; of = $ar.of; elite = $ar.elite; deviation = $ar.deviation; risks = @($ar.risks) } } else { $null })
            faction = $(if ($a.Contains('faction')) { $a.faction } else { $null }); crossfire = $a.Contains('crossfire'); enemyLevels = $(if ($a.Contains('enemyLevels') -and $a.enemyLevels) { [ordered]@{ min = $a.enemyLevels.min; max = $a.enemyLevels.max } } else { $null })
            objective = [ordered]@{ mode = $a.objective.mode; wave = $a.objective.wave; waveTotal = $a.objective.waveTotal; tier = $a.objective.tier; tierAt = $a.objective.tierAt; clockAt = $a.objective.clockAt; capsules = $a.objective.capsules; capsuleAt = $a.objective.capsuleAt; stage = $a.objective.stage; stages = $a.objective.stages; stageSeconds = $a.objective.stageSeconds; stageAt = $a.objective.stageAt; stageDone = $a.objective.stageDone; targetHealth = $a.objective.targetHealth; targetHealthFirst = $a.objective.targetHealthFirst; pillars = $a.objective.pillars; detail = $a.objective.detail
                # (2026-12-25) Defense: enemies left of an ordinary wave, whether all of them are out, when the next wave starts.
                waveLeft = $a.objective['waveLeft']; waveAllOut = [bool]$a.objective['waveAllOut']; nextWaveAt = $(if ($a.objective['nextWaveAt']) { $a.objective['nextWaveAt'] } else { $null })
                panel = $(if ($a.objective.panel) { $pv = [ordered]@{}; foreach ($k in ($a.objective.panel.Keys | Sort-Object)) { $x = $a.objective.panel[$k]; $pv[$k] = [ordered]@{ value = $x.value; of = $x.of; at = $x.at; max = $a.objective.panelMax[$k] } }; $pv } else { $null })
                # (2026-12-12) Life support's readings and drain rate behind the time left, to check it against the screen.
                lifeSupportSteps = $(if ($a.objective.Contains('lsSteps')) { @($a.objective.lsSteps | Select-Object -Last 20 | ForEach-Object { "$($_.at):$($_.value)" }) } else { $null })
                lifeSupportRate = $(if ($a.objective.Contains('lsRate')) { $a.objective.lsRate } else { $null }) }
            vote = $(if ($a.vote) { [ordered]@{ at = $a.vote.at; result = $a.vote.result; hostOn = [bool]$a.vote.hostOn; choices = @($a.vote.choices.Keys | ForEach-Object { [ordered]@{ who = $_; stay = [bool]$a.vote.choices[$_] } }) } } else { $null }); votes = $a.votes
            standing = $a.standing; standingAt = $a.standingAt
            enemies = @($a.enemies.Keys | Sort-Object { -$a.enemies[$_] }, { $_ } | ForEach-Object { [ordered]@{ kind = $_; count = $a.enemies[$_] } })
            # (2026-12-16) The kills and their rate (Get-PantheonLiveKillRate).
            kills = $(if ($a.Contains('pop')) { $kr = Get-PantheonLiveKillRate -Activity $a -NowMs $(if ($a.Contains('endedAt') -and $a['endedAt']) { [long]$a['endedAt'] } else { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }); if ($kr) { [ordered]@{ kills = $kr.kills; margin = $kr.margin; exact = $kr.exact; perMin = $kr.perMin; lastMin = $kr.lastMin; text = $kr.text } } else { $null } } else { $null })
            # (plan 62) The enemy types the Simulacrum loaded, first first: [{ path; at }].
            simEnemies = $(if ($a.Contains('simEnemies')) { @($a['simEnemies'] | ForEach-Object { [ordered]@{ path = $_.path; at = $_.at } }) } else { $null })
            enemyInfo = $(if ($a.enemyInfo -and $a.enemyInfo.Count) { $ei = [ordered]@{}; foreach ($k in ($a.enemyInfo.Keys | Sort-Object)) { $x = $a.enemyInfo[$k]; $ei[$k] = [ordered]@{ name = $x.name; eximus = $x.eximus; levelMin = $x.levelMin; levelMax = $x.levelMax } }; $ei } else { $null })
            siphons = $(if ($a.siphons -and $a.siphons.started) { [ordered]@{ started = $a.siphons.started; done = $a.siphons.done; lost = $a.siphons.lost } } else { $null })
            # The running siphons' health, oldest first (pct $null until read); larvlings: Kuva Larvlings seen.
            siphonHealth = $(if ($a.Contains('siphonBars') -and $a.siphonBars.Count) { @($a.siphonBars | ForEach-Object { [ordered]@{ pct = $(if ($null -ne $_.value -and $_.max) { [int][math]::Round(100 * $_.value / $_.max) } else { $null }); value = $_.value; y = $_.y; at = $_.at } }) } else { $null })
            larvlings = $(if ($a.Contains('larvlings')) { $a.larvlings } else { 0 })
            nemeses = @($(if ($a.Contains('nemeses')) { $a['nemeses'] | ForEach-Object { [ordered]@{ who = $_.who; mine = $_.mine; kind = $_.kind; names = @($_.names); comingAt = $_.comingAt; hereAt = $_.hereAt; endedAt = $_.endedAt; fled = $_.fled } } }))
            deathSquads = $(if ($a.Contains('deathSquads')) { $a.deathSquads } else { 0 })
            syndicate = $(if ($a.Contains('syndicate') -and $a.syndicate) { [ordered]@{ name = $a.syndicate.name; bonus = $a.syndicate.bonus; rank = $a.syndicate.rank } } else { $null })
            fissureBonus = $(if ($a.relicRounds -and [string]$a.missionType -in $script:LiveEndlessTypes) { (Get-PantheonLiveFissureBonus -Rounds $a.relicRounds).boosters } else { $null })
            relics = @($a.relics); relicRounds = $a.relicRounds; relicRolls = @($a.relicRolls); relicsOpened = $a.relicsOpened
            # (2026-12-18) Each reward screen as read by itself: rewards with platinum and Ducats, the pick (RelicScreen.psm1).
            relicReads = $(if ($a.Contains('relicReads')) { @($a['relicReads']) } else { @() })
            bosses = @($a.bosses | ForEach-Object { [ordered]@{ name = $_.name; level = $_.level; spawnedAt = $_.spawnedAt; killedAt = $_.killedAt; escaped = [bool]$_.escaped; pausedMs = $(if ($_.killedAt) { Get-PantheonLivePausedMs -Activity $a -From ([long]$_.spawnedAt) -To ([long]$_.killedAt) } else { 0 }); phaseAt = $(if ($_['phaseAt']) { $_['phaseAt'] } else { $null }); bar = (Get-PantheonLiveBarFor -Activity $a -Boss $_) } })
            ownPositions = @(if ($a.Contains('ownPositions')) { $a['ownPositions'] | ForEach-Object { [ordered]@{ at = $_.at; pos = $_.pos } } })
            nearPositions = @(if ($a.Contains('nearPositions')) { $a['nearPositions'] | ForEach-Object { [ordered]@{ at = $_.at; pos = $_.pos } } })
            clockOffMs = (Get-PantheonLiveClockOff -Live $Live)
            events = @(if ($a.Contains('mapEvents')) { $a['mapEvents'] })
            # (2026-12-28) What was said on the radio, once Pantheon.Radio.psm1 has given it words: the newest 80.
            radio = @(if ($a.Contains('radio')) { $a['radio'] | Select-Object -Last 80 | Where-Object { $_.Contains('text') -and -not $_.Contains('repeat') -and [long]$_.at -ge [long]$a.startedAt } | ForEach-Object { [ordered]@{ at = $_.at; text = $_.text; topic = $_.topic; who = $_.who; words = $_['words']; told = $_.Contains('told') } } })
            jumps = @(if ($a.Contains('jumps')) { $a['jumps'] | ForEach-Object { [ordered]@{ at = $_.at; pos = $_.pos } } }); beaconAt = $a['beaconAt']
            guarded = @(if ($a.Contains('guarded')) { $a['guarded'] | ForEach-Object { [ordered]@{ at = $_.at; pos = $_.pos } } })   # where a Defense's targets stand
            # The level's tiles in its own order (index 0 first), and the path of the squad's start: on Fornax the start's tile is
            # names[N] of "/Layer255/LayerN/".
            tileList = $(if ($a.Contains('tileList')) { [ordered]@{ set = $a['tileList'].set; names = @($a['tileList'].names) } } else { $null }); startPath = $a['startPath']
            tileNames = @(if ($a.Contains('tileNames')) { $a['tileNames'].Keys })
            openJob = $(if ($a.Contains('openJob') -and $a['openJob']) { [ordered]@{ name = $a['openJob'].name; at = $a['openJob'].at; doneAt = $a['openJob'].doneAt; planned = @($a['openJob'].planned | ForEach-Object { Get-PantheonLiveOpenStageName -Leaf $_ })
                    stages = @($a['openJob'].stages | ForEach-Object { [ordered]@{ name = $_.name; at = $_.at; beganAt = $_.beganAt; doneAt = $_.doneAt; failed = $_.failed; bonus = $_.bonus; pos = $_.pos } }) } } else { $null })
            exolizers = @(if ($a.Contains('exolizers')) { $a['exolizers'].Values | ForEach-Object { [ordered]@{ pos = $_.pos; state = $_.state; at = $_.at } } })
            blackRain = [ordered]@{ possible = [bool]$a.blackRain.possible; starts = $a.blackRain.starts; lastStart = $a.blackRain.lastStart }
            screens = @($a.screens.Keys | Sort-Object | ForEach-Object { [ordered]@{ name = $_; count = $a.screens[$_] } })
            downs = @($a.downs | ForEach-Object { [ordered]@{ who = $_.who; what = $_.what; how = $_.how; at = $_.at; by = $_.by; level = $_.level; with = $_.with; revivedAt = $_.revivedAt; owner = $(if ($_['owner']) { $_['owner'] } else { $null }); chance = $(if ($_['chance']) { [ordered]@{ at = $_['chance'].at; seconds = $_['chance'].seconds; failedAt = $_['chance'].failedAt } } else { $null }) } })
            left = @($a.left); migrations = $a.migrations; jesters = $a.jesters; bypassKeys = $a.bypassKeys; bypassUsed = $a.bypassUsed; bypassMine = $a.bypassMine; bypassSpent = $a.bypassSpent; fastUntil = $a.fastUntil
            secondChances = $a.secondChances; companionDeaths = $a.companionDeaths; gruzzlings = $a.gruzzlings; babau = $a.babau; scrubberWarnings = $a.scrubberWarnings; forecast = (Get-PantheonLiveForecast -Activity $a); focus = $a.focus; mechReadyAt = $a.mechReadyAt
            used = @($a.used | ForEach-Object { [ordered]@{ slot = $_.slot; itemId = $_.itemId; xp = $_.xp } })
            challenges = @($a.challenges | ForEach-Object { [ordered]@{ key = $_.key; name = $_.name; target = $_.target; steps = $_.steps; lastStepAt = $_.lastStepAt; doneAt = $_.doneAt } })
            job = $(if ($a.job) { [ordered]@{ key = $a.job.key; name = $a.job.name; startedAt = $a.job.startedAt; doneAt = $a.job.doneAt; failedAt = $a.job['failedAt']; limit = $a.job['limit']; clockFrom = $a.job['clockFrom'] } } else { $null })
            # (s59) Reactant in a fissure: the player's (objective panel) and each teammate's (squad panel), in join order.
            reactant = $(if ($a.reactant) { $mates = @($a.players | Where-Object { $_ -ne $Live.self -and -not ($a.left -contains $_) }); [ordered]@{ own = $(if ($null -ne $a.reactant.ring.value) { [int]$a.reactant.ring.value } elseif ($a.objective.panel.reactant) { [int]$a.objective.panel.reactant.value } else { $null }); mates = @($a.reactant.rows.Keys | Sort-Object { [int]$_ } | ForEach-Object { $r = $a.reactant.rows[$_]; if ($null -ne $r.value) { [ordered]@{ name = $(if ([int]$_ -lt $mates.Count) { $mates[[int]$_] } else { 'Teammate ' + ([int]$_ + 1) }); value = $r.value; at = $r.hist[$r.hist.Count - 1].at } } }) } } else { $null })
        }
    }
    $writing = ($Live.lastWriteMs -gt 0) -and (($NowMs - $Live.lastWriteMs) -lt 120000)
    # each part made apart, in the answer's order, so that each is timed
    $vActivity = & $shape $Live.activity; & $vTime 'the activity'
    $vPrevious = & $shape $Live.previous; & $vTime 'the activity before'
    $vClues = Get-PantheonLiveClues -Live $Live; & $vTime 'the clues'
    $view = [ordered]@{
        found = [bool]($Live.fileLength -gt 0); self = $Live.self; writing = [bool]$writing; build = $Live.build; logStartMs = $Live.logStartMs
        lastLineMs = $Live.lastLineMs; caughtUp = [bool]($Live.offset -ge $Live.fileLength); escMenu = [bool]$Live.escMenuAt; inputSet = $Live.inputSet; inventoryScreen = $(if ($Live.inventoryScreen) { [ordered]@{ name = $Live.inventoryScreen.name; at = $Live.inventoryScreen.at } } else { $null })
        activity = $vActivity; previous = $vPrevious
        clues = $vClues
        screen = $(if ($Live.screen) { [ordered]@{ name = $Live.screen.name; at = $Live.screen.at } } else { $null })
        # (s59) This game session's trades with players (who with, 2026-12-12) and purchases from vendors.
        trades = @($Live.trades | ForEach-Object { [ordered]@{ at = $_.at; doneAt = $_.doneAt; outcome = $_.outcome; with = $_['with']; gave = @($_.gave); got = @($_.got); platinumGave = $_.platinumGave; platinumGot = $_.platinumGot; creditsGave = $_.creditsGave; creditsGot = $_.creditsGot } })
        purchases = @($Live.purchases | ForEach-Object { [ordered]@{ at = $_.at; item = $_.item; name = $_.name; priceCurrency = $_.priceCurrency; priceAmount = $_.priceAmount; count = $_.count; via = $_.via; vendor = $_.vendor; outcome = $_.outcome } })
        # (s59) Portau: the game being played or the last one, with the advice the helper worked out from the screen.
        portau = $(if ($Live.portau) { $g = $Live.portau; $st = Get-PantheonPortauState -Game $g; [ordered]@{ on = [bool]$g.on; startedAt = $g.startedAt; endedAt = $g.endedAt; outcome = $g.outcome; me = $st.me; them = $st.them; myTurn = $(if ($null -ne $g.screenTurn) { [bool]$g.screenTurn } else { $st.myTurn })
            board = @($(if ($g.screenBoard) { $g.screenBoard } else { $st.board }) | ForEach-Object { $_ }); moves = @($g.moves | ForEach-Object { [ordered]@{ who = $_.who; card = $_.card; slot = $_.slot; points = $_.points; at = $_.at } }); tradesMe = $g.trades.me; tradesThem = $g.trades.them
            # (2026-12-25) the suit of the card on each slot, 0 to 3 by the log's ids; -1: not known (the first card, a Joker, a card the log has not told yet)
            boardSuits = @(foreach ($i in 0..12) { $on = @($g['steps'] | Where-Object { $_ -and $_.do -eq 'play' -and $_.slot -eq $i }); if ($on.Count) { [int]$on[-1].suit } else { -1 } })
            mine = @($g.mine); theirs = @($g.theirs); mineSuits = @($g['mineSuits'] | Where-Object { $_ }); theirSuits = @($g['theirSuits'] | Where-Object { $_ }); seenAt = $g.seenAt; advice = @($g.advice); marks = $g['marks']; house = [bool]$g['house']; opponent = $g['opponent'] } } else { $null })
        events = @($Live.events | Select-Object -Last 60 | ForEach-Object { [ordered]@{ id = $_.id; at = $_.at; kind = $_.kind; text = $_.text; notify = $_.notify } })
    }
    & $vTime 'the rest (trades, purchases, Portau, events)'
    return $view
}

Export-ModuleMember -Function Add-PantheonLiveEvent, Add-PantheonLiveMapEvent, Set-PantheonLiveMapField, Get-PantheonLivePausedMs, Merge-PantheonLiveLifeSupport, Get-PantheonLiveNumberWants, Select-PantheonLiveNumber, Merge-PantheonLiveNumbers, Get-PantheonLiveBoosterColumnKept, Get-PantheonLiveClockOff, Get-PantheonLiveNodeNames, Get-PantheonLiveTileset, Set-PantheonLiveKillShares, Test-PantheonLive1999Mission, Get-PantheonLiveHexOverrides, Test-PantheonRequestWaiting, Add-PantheonLiveCaveLine, Update-PantheonLiveBossBar, Get-PantheonLiveKillRate, Get-PantheonLiveKillOverlay, Set-PantheonLiveWeaponNames, ConvertTo-PantheonLiveWords, Get-PantheonLiveBoosterColumn, Get-PantheonLiveBlessingSpans, Set-PantheonLiveNodeNames, ConvertTo-PantheonLiveNodeName, New-PantheonLiveState, Get-PantheonLiveFissureBonus, Get-PantheonLiveClues, Merge-PantheonLiveClues, Set-PantheonLiveFrameNames, Get-PantheonLiveSquadFrames, Get-PantheonLiveBountyClock, Get-PantheonLiveLineRule, Get-PantheonLiveLineWords, Get-PantheonLiveLifeSupportLeft, Get-PantheonLiveCryopodRing, Get-PantheonLiveExcavatorRings, Get-PantheonPortauState, Get-PantheonPortauPoints, ConvertTo-PantheonPortauCard, ConvertTo-PantheonLiveMissionName, ConvertTo-PantheonLiveWeaponText, ConvertTo-PantheonLiveChallengeName, Get-PantheonLiveChallengeTarget, Add-PantheonLiveLines, Update-PantheonLiveFile, Get-PantheonLiveView, Get-PantheonLiveViewTimes, Test-PantheonLiveBossWindow, Add-PantheonLiveBarSample, Test-PantheonLivePanelWindow, Add-PantheonLivePanelSample, ConvertTo-PantheonPanelValues, Test-PantheonLiveSquadWindow, Add-PantheonLiveSquadSample, Get-PantheonLiveForecast, Update-PantheonLiveForecast, Format-PantheonLiveMinutes, ConvertTo-PantheonLiveItemName, Get-PantheonLiveBossChance, Get-PantheonLiveBossRing, Get-PantheonLiveRainRing, Get-PantheonLiveAssassinRings, Get-PantheonLiveTargetHealth
