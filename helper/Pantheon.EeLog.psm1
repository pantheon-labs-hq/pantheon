# Pantheon EE.log source (S3, Hermes). Windows PowerShell 5.1.
#
# What it is: reads the game's own log, %LOCALAPPDATA%\Warframe\EE.log, read-only and shared (the game keeps
# writing it), and keeps a short record of each play session for the account that logged in. Opt-in: the
# 'eelog' setting is off until the player turns it on (planning Q10).
#
# What EE.log can and cannot give (checked on the owner's log, build 2026.10.28.09.54, 2026-11-23, including
# the owner's own normal and Steel Path runs of Mantle, Earth):
# - It does NOT write item drops (the end screen says "WRONG NUM REWARDS" and lists no items); those still come
#   from the inventory before and after a mission.
# - It does write: the session's wall-clock start ("Current time: ... [UTC: ...]"), the build label, the
#   login name ("Logged in <name>"), each time the game fetched the inventory from DE ("OnInventoryResults"),
#   every level it loads (orbiter, relays and hubs, dojo, Railjack, open worlds, Duviri, quests, missions),
#   the mission's name and planet ("Mission name: X (Planet)", "... - THE STEEL PATH" on Steel Path), its node
#   ("Host loading {...name...}", "_Hard" added on Steel Path), its settings block ("info={ missionType,
#   missionReward={ randomizedItems=<reward deck> }, enemySpec, minEnemyLevel, maxEnemyLevel, tier,
#   levelAuras={ HardMode... } ... }"), hub joins, squad size ("squadCount=N"), mission state changes
#   (SS_STARTED ... SS_ENDED: time actually in the mission), the screens used (interface .swf files), and at
#   the end of a mission: the outcome ("Mission Succeeded"), the credits reward ("MISSION_REWARD_CREDITS: N"),
#   standing ("SyndicateXP base for mission: N") and, for every loadout slot, the item's inventory id and the XP
#   it gained ("Weapon in slot SUIT_SLOT with ID <24 hex> has gained N XP") — i.e. the loadout actually used.
# - A mission started from a hub (Fornax, seen 2026-12-13 to 15: a job's door, a drive on the Ringway) is not
#   loaded by a "Host loading" line. Its level loads, then "EidolonMP.lua: Host entering plains with MissionInfo:"
#   brings the same settings block. A job has its pick written before, in the hub ("Cached mission name=SPY (FORNAX)
#   - <the job's name> (TauNode122)"). A drive has nothing before it: its settings (missionType=MT_HIGHWAY,
#   hubLevelTag=TauHighwayMission) and "for mission MT_HIGHWAY with location <the road's id>" say what it is, and
#   it ends in the next hub with "SyndicateXP base for mission: 0" and, as a rule, no outcome line (one drive
#   wrote "Mission Succeeded").
# - Trades are written as the accept dialog ("Are you sure you want to accept this trade? You are offering
#   ... and will receive from <name> the following: ...") then "The trade was successful!" (the two lines
#   AlecaFrame's trade popup keys on). The item list format inside the dialog is the commonly documented one
#   ("Name", "Name x N", "Platinum x N"), one item a line (planning note 38, 2026-12-07). Seen on the owner's log
#   2026-12-12: "You are offering:", a blank line before "and will receive from <name> the following:", a mod's rank
#   as "(UNCOMMON RANK 0)", and the dialog closed by ", title= leftItem=" (not ", leftItem=" as other tools' tests).
# - Invasions (owner's three Telesto runs, 2026-11-24): the node carries "_InvasionDefender" or
#   "_InvasionAttacker" (the side the player fights for), the mission name ends " - INVASION (Grineer)", and the
#   settings carry "invasionId=<24 hex>", the world state's invasion id. The "Host loading {...}" line also has a
#   "quest" field, empty on every mission seen so far; a quest mission is expected to name its quest there [?].
# - (s58) Deep and Temporal Archimedea: the first opening of each screen in a week writes the player's setup (the
#   four Equipped Bonuses, three suggested items a loadout slot, the missions' deviations); see
#   ConvertFrom-PantheonEeConquests. Kept as the session's `conquests`, without the player's name or the seed.
#
# Writes: <DataRoot>\eelog\sessions\<session start unix ms>.json (newest 50 kept per account, step 2a; and
#   <DataRoot>\eelog\session-accounts.json, which account each belongs to). Each holds its account key, the start and
#   end time, build, the player's own display name, inventory refresh times, the activity timeline (kind,
#   level, node, mission name, planet, mission type, faction, rule set, reward deck, tier, enemy levels, Steel
#   Path with its evidence, hub, squad size, outcome, credits, standing, items used with XP, time there, time
#   in the mission, screens used, the settings block, and (s58) the objective: Defense waves and enemies,
#   Disruption conduits (lost ones too), Demolysts, rounds and score, Spy vaults, Void Cascade pillars; endless
#   rewards paid with their rotations; a Void Fissure's relics, relic rounds and the player's own relic rewards; the
#   rewards committed; the time the squad reached extraction; since parser 18, every creature it made, by type), the missions among them, the Arbitration's bonus
#   gear, and trades (items and
#   platinum given and received, outcome). Never stored: chat, other players' names (trade partners and
#   squadmates included; only the squad count), the raw log. Sends nothing anywhere. Never writes EE.log.
# Override: PANTHEON_EELOG (a log file path, for tests).

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # Read/Write-PantheonJsonFile, accounts
Import-Module (Join-Path $PSScriptRoot 'Pantheon.ArchimedeaWeeks.psm1')   # (2026-12-28) a session's Archimedea setups, kept when the session goes
Import-Module (Join-Path $PSScriptRoot 'Pantheon.LineKinds.psm1') -Force   # (2026-12-18, update readiness 2) the kinds of line counted after each read
Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Save-PantheonMissionLedgerText)

$script:EeUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:EeKeepSessions = 50
$script:EeMaxBytes = 256MB
# The settings block the game writes after "Host loading {...}": info={ missionType=... faction=... gameRules=...
# difficulty=... missionReward={ randomizedItems=... } location=... levelOverride=... minEnemyLevel=...
# maxEnemyLevel=... tier=... levelAuras={ a, b } ... } — blocks nest, so it is read by counting braces.
$script:EeInfoStartRx = [regex]'\G[^\r\n]*\r?\n\s*info=\{'

# Every EE.log line the parser uses, one alternative per kind of line (shared with the evidence extract, layer 4).
# (parser 31) "!" before the time: the game writes about one line in 150 so, of any kind (Silica's extraction among them).
$script:EeLineRx = '(?m)^\s*!?(\d+\.\d+)\s(?:' +
        '.*?(?<level>/Lotus/Levels/[^\s(]+)\(\d+\) finished loading resources' +
        '|.*?Client finished loading (?<level>/Lotus/Levels/\S+?\.lp)\. ' +
        '|.*?Mission name: (?<mname>.+?) \((?<planet>[^)\r\n]+)\)(?: - (?<msuffix>[^\r\n]+?))?\s*$' +
        '|.*?(?:Host loading|(?<client>Client loaded)) \{[^}\r\n]*"name":"(?<host>[^"]+)"(?:[^}\r\n]*"quest":"(?<quest>[^"\r\n]*)")?' +
        '|.*?EidolonMP\.lua: (?:Host|(?<plainsclient>Client)) (?<plains>entering plains) with MissionInfo' +
        # (2026-12-25) A Railjack mission's own settings, once its ship is in the warp tunnel (seen on The Kuva Wytch).
        '|.*?StreamMission\.lua: Host (?<plains>streaming) \{[^\r\n]*\} with MissionInfo' +
        '|.*?Cached mission name=(?<cname>.+?) \((?<cplanet>[^)\r\n]+)\)(?: - (?<csuffix>[^\r\n(]+?))? \((?<cnode>[A-Za-z][A-Za-z0-9_]*)\)\s*$' +
        '|.*?Client joining mission in-progress: \{[^}\r\n]*"name":"(?<joinnode>[^"]+)"' +
        '|.*?for mission (?<mtype>MT_\w+) with location (?<loc>\S+)' +
        '|.*?HMSG_JOIN:.*?location=(?<hub>\S+)' +
        '|.*?Init town game rules - hub level name: (?<town>\S+)' +
        '|.*?changing state from \w+ to (?<state>SS_\w+)' +
        # (parser 29) An Archimedea mission's place in its run of three, 0 for the first (written by the host's game).
        '|.*?(?<cqk>Lab|Hex)Conquest\.lua: Host - Setting Netvar CurrentMissionCount: (?<cqn>\d+)' +
        '|.*?(?<inv>OnInventoryResults)' +
        '|.*?Subscribing for /Lotus/Interface/(?<iface>[A-Za-z0-9_/]+)\.swf' +
        '|.*?EndOfMatch\.lua: Mission (?<outcome>Succeeded|Failed|Aborted)' +
        # (parser 27) The game saves the mission: within 5 s of a real "Mission Succeeded" (62 of 62), never after one the menu's
        # progress screen writes.
        '|.*?EndOfMatch\.lua: (?<saved>DbUpdateComplete)' +
        # (parser 31) The squad's host left and the game carries on with another: the mission's level is loaded once more.
        '|.*?(?<migr>InitializeHostMigration)' +
        '|.*?TopMenu\.lua: Abort: (?<abort>[^\r\n]*)' +
        '|.*?NotifyTagMultiple\(MISSION_REWARD_CREDITS\): (?<credits>\d+)' +
        '|.*?SyndicateXP base for mission: (?<synd>\d+)' +
        '|.*?Weapon in slot (?<slot>\w+) with ID (?<wid>[0-9a-fA-F]{24}) has gained (?<wxp>\d+) XP' +
        '|.*?squadCount=(?<squad>\d+)' +
        # (s58, plan 40) What a mission's objective came to, from the mission scripts (owner's log, 2026-12-07: one
        # Defense, one Disruption, one Spy run, all hosted by him; a squad member's log may not have them [?]).
        '|.*?WaveDefend\.lua: Defense wave: (?<dwave>\d+)' +
        '|.*?WaveDefend\.lua: Starting wave (?<dsw>\d+(?:\.\d+)?), spawning a total of (?<dtotal>\d+) tier-\d+ enemies \(\d+ simultaneous, (?<dex>\d+(?:\.\d+)?)% chance of eximus\)' +
        '|.*?Disruption: (?<art>Starting defense|Completed defense|Failed defense|Boss Killed) for artifact (?<artn>\d+)' +
        '|.*?Disruption: State change: (?<artround>ARTIFACT_ROUND_DONE)' +
        '|.*?Disruption: Total score is (?<artscore>\d+)' +
        '|.*?Spy: Vault Status: (?<spytotal>\d+) total, (?<spycracked>\d+) cracked, (?<spyfailed>\d+) failed' +
        # (s58, plan 40 phase 2) the end and its parts: rewards committed, extraction, and fallbacks for type and name.
        '|.*?EndOfMatch\.lua: GiveMissionRewards\. success=(?<given>true|false)' +
        '|.*?EOM: (?<extract>All players extracting)' +
        # (parser 24, from kept logs) The other way out: on Fornax's roads and the Zariman the player walks out of
        # the mission into the hub, and no "All players extracting" comes. The level streams the hub's layer 0 in and
        # writes where the player stands: "EidolonMP.lua: EIDOLONMP: Start streaming to layer 0, player position:
        # Vector(-40, -1, -3)" (29 of 29, 3 to 76 s before the result; another layer: gone back in). And the intro film's
        # end on a host, 1.5 to 15 s after SS_STARTED: from then on the player can move.
        '|.*?EIDOLONMP: Start streaming to layer (?<layer>\d+), player position: Vector\((?<layerpos>[^)\r\n]*)\)' +
        '|.*?(?<filmend>Cinematic cleared)' +
        '|.*?OnStateStarted, mission type=(?<smtype>MT_\w+)' +
        '|.*?MissionIntro\.lua: MissionName: (?<intro>[^\r\n]+?)\s*$' +
        # (s58, plan 40, the owner's evening runs 2026-12-07) Endless rewards, written by the mode's own script as
        # it pays out: "SurvivalMission.lua: Survival: Gave reward tier 2 at 600.1" (Survival; Excavation writes the
        # same through ExcavationMission.lua), "ZarimanSurvivalMission.lua: Gave reward tier 3 at 477.09" (Void
        # Cascade), "DynamicAssassinateEndless.lua: Gave reward tier 4 after Round 4" (Void Armageddon): the count
        # so far. With each, "SurvivalReward.lua: RewardUtilities: Gave reward tier K": the rotation, 0 = A, 1 = B,
        # 2 = C (Void Cascade's five: 0 0 1 2 0). EndOfMatch.lua repeats the RewardUtilities line at the end: not read.
        '|.*?[A-Za-z]+\.lua: (?:Survival: )?Gave reward tier (?<endn>\d+)(?: at (?<endsec>\d+(?:\.\d+)?)| after Round (?<endround>\d+))?' +
        '|.*?SurvivalReward\.lua: RewardUtilities: Gave reward tier (?<rot>\d+)' +
        '|.*?Void Cascade\): Pillars used increased to: (?<pillars>\d+)' +
        # Void Fissures (Omnia Fissure in Void Cascade, squad of 4): each relic the squad brings is loaded by type
        # ("Resloader 0x... (/Lotus/Types/Game/Projections/T2VoidProjectionGyrePrimeABronze) starting"), each relic
        # round writes "ProjectionRewardChoice.lua: Got rewards" once ("Relic rewards initialized" comes twice), and the host's own relic reward is
        # "VoidProjections: <24 hex> gets reward <item path or NULL>" (only the host's id on the owner's log). The id
        # is an account id: never kept.
        '|.*?Resloader 0x[0-9A-Fa-f]+ \((?<relic>/Lotus/Types/Game/Projections/[A-Za-z0-9]+)\) starting' +
        '|.*?ProjectionRewardChoice\.lua: (?<fisround>Got rewards)' +
        '|.*?VoidProjections: [0-9a-fA-F]{24} gets reward (?<fisreward>\S+)' +
        # The Arbitration's bonus gear: "Background.lua: EliteAlert: generated boosts for <name>: suitType=<path>
        # wepTypes=<path>, <path>, ..." written twice, then "EliteAlertMission at SolNode87 (Jupiter - Ganymede)".
        # The second boosts line is the bonus (owner, 2026-12-07: Harrow at Ganymede). The name is never captured.
        '|.*?Background\.lua: EliteAlert: generated boosts for [^:\r\n]*: suitType=(?<arbsuit>\S+) wepTypes=(?<arbweps>[^\r\n]*)' +
        '|.*?Background\.lua: EliteAlertMission at (?<arbnode>[A-Za-z0-9_]+) \((?<arbname>[^)\r\n]+)\)' +
        # (s59, plan 43) The Descendia: one line each time a checkpoint is claimed, "CommitInventoryCheckpointToDB(1, 6, 0)"
        # (the floor claimed, as AlecaFrame's next copy confirmed in DescentRewards' FloorClaimed).
        '|.*?CommitInventoryCheckpointToDB\((?<cpa>\d+), *(?<cpfloor>\d+), *(?<cpc>\d+)\)' +
        # (2026-12-25) A Nightwave act finished: the game's line for a finished challenge, with the act's own key at its end
        # ("NotifyWorldStateChallengeCompleted for ... /SeasonDailyPlayEmote"). Read after the loop.
        '|.*?NotifyWorldStateChallengeCompleted for [^\r\n]*?/(?<nwact>Season[A-Za-z0-9_]+)(?![A-Za-z0-9_/])' +
        # (s59) Buying from a vendor: the conversation option that opened the shop ("Conversation option selected:
        # /Lotus/Language/CircleOfHell/BrowseCosmetics"), the shop screen, the item the purchase window shows
        # ("ThemedDetailedPurchaseDialog.lua: PopulateInfo-><store item>"), the confirmation ("PurchaseInProgress") and
        # the game's purchased screen ("Created /Lotus/Interface/PurchaseCelebration.swf"). Seen 2026-12-09; read after the loop.
        '|.*?Conversation option selected: (?<conv>/Lotus/Language/[A-Za-z0-9_/]+|[A-Za-z][A-Za-z0-9 &,.\-]{0,79}(?=\s*$))' +
        '|.*?Created /Lotus/Interface/(?<vscreen>[A-Za-z]*Vendor)\.swf' +
        # (parser 32) the Market's window (2 and more: open) and a shop's own
        '|.*?ItemBrowsing\.lua: DBG: HudVis (?<vmark>\d+)' +
        '|.*?GenericVendor\.lua: DBG: HudVis (?<vgen>\d+)' +
        '|.*?PurchaseDialog\.lua: PopulateInfo->(?<pitem>/Lotus/[A-Za-z0-9_/]+)' +
        '|.*?Dialog::CreateOkCancel\(description=Purchase (?<pask>[^\r\n?]{1,80}?) for (?:(?<pcur>[^\r\n?]{1,40}?) x |(?<picon>[^ -~\r\n?]{1,3}))(?<pamt>[0-9,]{1,9})\?' +
        '|.*?description=/Lotus/Language/Menu/(?<pprog>PurchaseInProgress)' +
        # (parser 35) A gift from the Market: "Are you sure you want to give a <item> x 3 for <icon>20 each to <player>?", then "GiftSuccess".
        '|.*?Dialog::CreateOkCancel\(description=Are you sure you want to give an? (?<gwhat>[^\r\n?]{1,80}?)(?: x (?<gnum>\d{1,5}))? for (?<gicon>[^ -~\r\n?]{1,3})(?<geach>[0-9,]{1,9})(?: each)? to ' +
        '|.*?description=/Lotus/Language/Menu/(?<gdone>GiftSuccess)' +
        '|.*?Created /Lotus/Interface/(?<pdone>PurchaseCelebration|DialogWithCards|TreasureBoxReveal)\.swf' +
        # the shop's list loading names the shop: "Resloader 0x... (/Lotus/Syndicates/SteelMeridianManifest) starting"
        '|.*?Resloader 0x[0-9A-Fa-f]+ \((?<vman>/Lotus/(?:Syndicates/[A-Za-z0-9_]+Manifest|Types/Game/VendorManifests/[A-Za-z0-9_/]+))\) starting' +
        # (2026-12-25) The vendor who speaks as the shop opens ("EventVendor.lua: Queuing new transmission:
        # DPeelyPixOpenStore0350Kaya", "DHunhowOpenWares0310Hunhow"): the letters after the line's number.
        # (parser 28) Baro Ki'Teer greets by his own script ("VoidTrader.lua: Queuing new transmission: DGreetPoorBaro").
        '|.*?(?:EventVendor\.lua: Queuing new transmission: \w*\d|VoidTrader\.lua: Queuing new transmission: \w*?(?=Baro\s*$))(?<vwho>[A-Z][A-Za-z]{2,30})(?=\s*$)' +
        # (s59) The Dark Refractory's Recall missions (MT_TAU_WAR), as the game's mission script writes them (seen
        # 2026-12-09 in a Recall): the script starting ("TauBattleMission.lua: MasterInit!"), its
        # states ("ModeState = TIMER_START (TauMission)", SELECT_OBJECTIVE, DEFEAT_PRIME, TIMER_EXPIRED, FINALE,
        # COMPLETED), each objective started ("Objective started: /Layer4/Layer23/SupplyBeaconObjective0") and done
        # ("Objective Complete"), the Focus upgrades counted ("NetVar FocusUpgradesRewarded set to 3") and which one
        # ("Added focus upgrade /Lotus/Upgrades/Tau/TauBattleZenurikUpgrade to <avatar> of <player>": the name is not
        # read), the finale ("TauBattleMissionFinale, selected boss battle tag: PrimeWarframeArenaLogic") and its arena's
        # states ("PrimeWarframeArenaScript.lua: New Arena State:  ROUND 2 ACTIVE"), and each Prime that comes in, mid-
        # mission ("OnAgentCreated /Npc/MesaPrimeTMWAgent453") or in a finale round ("/Npc/MesaPrimeBossAgent955").
        # Read after the loop.
        '|.*?TauBattleMission\.lua: (?<tauinit>MasterInit)!' +
        '|.*?TauBattleMission\.lua: ModeState = (?<taustate>[A-Z_]+) \(TauMission\)' +
        '|.*?TauBattleMission\.lua: Objective started: (?<tauobj>/[A-Za-z0-9_/]+)' +
        '|.*?TauBattleMission\.lua: (?<taudone>Objective Complete)' +
        '|.*?TauBattleMission\.lua: NetVar FocusUpgradesRewarded set to (?<taufocus>\d+)' +
        '|.*?TauBattleMission\.lua: Added focus upgrade (?<tauupg>/Lotus/Upgrades/Tau/[A-Za-z0-9_]+) to ' +
        '|.*?TauBattleMissionFinale, selected boss battle tag: (?<taufin>[A-Za-z0-9_]+)' +
        '|.*?(?<tauarenas>[A-Za-z]+)ArenaScript\.lua: New Arena State: +(?<tauarena>[A-Z0-9][A-Z0-9 ]*[A-Z0-9])' +
        '|.*?OnAgentCreated /Npc/(?<tauprime>[A-Za-z]+Prime)(?<tauprimek>TMW|Boss)Agent\d+' +
        # (2026-12-12) Every other creature a mission makes, by type ("OnAgentCreated /Npc/HMTauDaxArcherAgent45 Live 30
        # ..."): the mission's enemies (companions and mounts too), counted per type. The host's log has all of them.
        '|.*?OnAgentCreated /Npc/(?<agent>[A-Za-z_][A-Za-z0-9_]*?)(?:Agent(?<agentv>[A-Z])?)?\d*\s' +
        # (parser 20) A Defense mission's wave script names each creature it queues, with its level ("WaveDefend.lua: Next
        # spawn (enemy #51, attempt #1, spawnTable[51]): L131 Elite Lancer EXIMUS"; the creature is made right after); a
        # converted Lich or Sister ("SetupNemesis.lua: ally encounter" after its creature); Kuva siphons in a Kuva Survival.
        '|.*?WaveDefend\.lua: Next spawn \(enemy #(?<nsno>\d+)[^)\r\n]*\): L(?<nslv>\d+) (?<nsname>[^\r\n]+?)(?<nsex> EXIMUS)?[ \t\r]*$' +
        '|.*?SetupNemesis\.lua: (?<nemally>ally encounter)' +
        '|.*?Survival: Kuva: Extractor (?<siphon>setup started|defense completed|destroyed)' +
        # (s59) Bounties (seen 2026-12-09 in a Fortuna bounty): the job chosen at the board ("Active jobId set to
        # /Lotus/Types/Gameplay/Venus/Jobs/Narmer/NarmerVenusCullJobAssassinate_6_SolarisUnitedHub1_<world-state id>"),
        # its start in the open world ("EidolonMissions.lua - Starting job MASTER'S VOICE (NARMER)"), each stage given
        # ("EidolonMissions.lua -- /Lotus/Types/Gameplay/Venus/Encounters/Narmer/NarmerDynamicDroneDefense Job primed @
        # <hint>"), its encounter starting ("ENCMGR: Encounter <same path> started at <hint> at pos[...], parent hint :
        # ..."), its end ("ENCMGR: PrimedMission status change on hint <hint> to status ES_SUCCEEDED") and its bonus
        # ("QualifiedForBountyBonus = true"); the standing so far is the "SyndicateXP base" line after it. Read after the loop.
        '|.*?Active jobId set to (?<jobid>/Lotus/Types/Gameplay/[A-Za-z0-9_/]+)' +
        '|.*?EidolonMissions\.lua - Starting job (?<jobname>[^\r\n]+?)\s*$' +
        '|.*?EidolonMissions\.lua -- (?<jobstage>/Lotus/Types/Gameplay/[A-Za-z0-9_/]+) Job primed' +
        '|.*?ENCMGR: Encounter (?<jobenc>/Lotus/Types/Gameplay/[A-Za-z0-9_/]*Dynamic[A-Za-z0-9_]*) started at [^\r\n]*parent hint' +
        '|.*?ENCMGR: PrimedMission status change on hint \S+ to status (?<jobst>ES_[A-Z_]+)' +
        '|.*?QualifiedForBountyBonus = (?<jobbonus>true|false)' +
        ')'

# ---------------------------------------------------------------------------------------------------------------
# Trying a pattern only on the lines that can match it.
# (2026-12-15, the owner: "more resilient to freezing"; then asked whether the log is read in a smart way) One whole
# reading took 55 s of processor time at 13.7 MB (124,000 lines), and in a hub one reading ran after the other. It
# was measured: nearly all of it went into trying every rule on every line. The pattern above searches a line once
# for each of its rules (62 of them) and was gone through twice (the session, the evidence), six more patterns
# further down went through the whole log again, and only about one line in ten holds anything. Now:
#  - every rule has a word: fixed text that any line it matches must hold ("OnAgentCreated /Npc/", "Mission name: ").
#    Get-PantheonEeRules reads the words out of the pattern itself, so a new rule needs nothing written here;
#  - the log is searched for each word with a plain text search (about 6 ms a word at 15 MB), which gives the lines
#    that hold one; on such a line only the rules whose word is there are tried, in the pattern's own order.
# What comes out is what [regex]::Matches gives, match for match (Get-PantheonEeMatches says why). Measured on ten
# logs of 1 to 22 MB: 505 s before, 13 s now, the same records to the letter. A pattern written in a way
# Get-PantheonEeRules does not know is tried on every line as before, and so is every pattern when -EveryLine is
# given: the old way is kept so that the test suite can read a log both ways and compare.

# One step of a pattern: an escape, a set, the start of a group, a repeat, a stretch of plain text, or one sign.
$script:EeRuleStepRx = [regex]'\\[\s\S]|\[\^?(?:\\[\s\S]|[^\]\\\[])+\]|\(\?<[A-Za-z][A-Za-z0-9_]*>|\(\?[:=!]|[*+?]\??|\{\d+(?:,\d*)?\}\??|[^\\\[\]().|^$*+?{}\x00-\x1F]+|[\s\S]'
$script:EeRules = New-Object System.Collections.Hashtable       # pattern -> its rules ($null: tried on every line)
# (0.1.89, the helper's memory) A pattern's rx table (its rules' regexes, one for each set of words a line was found to
# hold) grew with every new set a log showed, and was kept for as long as the reader's runspace: about 20 MB on a made-up
# log with noise lines. It is emptied when it reaches this many, as EeFamilyOf and EeKindOf are; a regex let go is made
# again when next needed (the same text, the same matches).
$script:EeRuleRxMax = 256
$script:EeRuleRxCleared = 0   # how many times one was emptied (for the checks)
$script:EeEveryLinePatterns = New-Object System.Collections.ArrayList   # the patterns that had to be tried on every line (the test suite wants none)
$script:EeEveryLineWhy = New-Object System.Collections.Hashtable         # such a pattern -> what in it could not be read
$script:EeScanFor = $null                                       # the text the lines below were found in (held weakly: not kept in memory by this)
$script:EeScanLines = New-Object System.Collections.Hashtable   # word -> where each line that holds it starts

function Get-PantheonEeRules {
    # A line pattern taken apart: @{ head; alts; tail; altWords; words; gap; rx }, or $null when it cannot be (it is
    # then tried on every line). The pattern must begin "(?m)^\s*(\d+\.\d+)" (or "(?ms)"; "!?" may stand before the time) and go on with either one rule,
    # or steps that end in "(?:rule|rule|...)". head + the rules joined by "|" + tail is the pattern again, letter for
    # letter.
    #   words     the fixed texts searched for; altWords[n] says which of them rule n needs (one of them, at least)
    #   gap       'one' / 'many' when white space right after the time ("\s", "\s+") may take the rule to a later line
    #   rx        the pattern with only some of its rules, made when first needed (Get-PantheonEeMatches)
    # A rule's word is a stretch of fixed text every match of the rule must hold, with nothing before it in the rule
    # that could take in a line feed: so it is on the line the rule is tried on. Fixed text is plain characters and
    # escaped signs, also inside a group that has one way only and no repeat; a group with several ways gives one word
    # a way. Everything that could not be told for sure (an escape, a kind of group or a set written in a way not
    # listed below) makes the whole pattern unreadable here: slow, never wrong.
    param([string]$Pattern)
    if ($script:EeRules.ContainsKey($Pattern)) { return $script:EeRules[$Pattern] }
    $rules = $null
    try {
        $start = [regex]::Match($Pattern, '^\(\?(m|ms|sm)\)\^\\s\*(?:!\?)?\(\\d\+\\\.\\d\+\)')
        if (-not $start.Success) { throw 'not a line pattern' }
        $dotAll = $start.Groups[1].Value.Contains('s')   # "." then stands for a line feed too
        $rest = $Pattern.Substring($start.Length)
        # A repeat belongs to the step before it; of plain text, to its last character, which is fixed text no more.
        $repeat = {
            param($list)
            if ($list.Count -eq 0) { throw 'a repeat of nothing, or a group of a kind not read' }
            $n = $list.Count - 1; $was = $list[$n]
            if ($was -isnot [string]) { $was.q = $true; return }
            if ($was.Length -gt 1) { $list[$n] = $was.Substring(0, $was.Length - 1); [void]$list.Add(@{ k = 'set'; nl = $false; q = $true; ws = $false }) }
            else { $list[$n] = @{ k = 'set'; nl = $false; q = $true; ws = $false } }
        }
        # The steps, read into lists: plain text stays a string; every other step is a table { k: kind; nl: can take in
        # a line feed; q: has a repeat; ws: is "\s" }, a group also { cap; seqs: its ways; bars; open; close }.
        $root = @{ k = 'root'; seqs = ([System.Collections.ArrayList]::new()) }; [void]$root.seqs.Add(([System.Collections.ArrayList]::new()))
        $stack = [System.Collections.Stack]::new(); $cur = $root; $numbered = $false
        foreach ($t in $script:EeRuleStepRx.Matches($rest)) {
            $v = $t.Value; $seq = $cur.seqs[$cur.seqs.Count - 1]; $sign = $v.Substring(0, 1)
            if (-not '()|.^$[]{}*+?\'.Contains($sign)) {
                if ([int][char]$sign -lt 32) { throw 'a control character' }
                [void]$seq.Add($v)   # plain text
            }
            elseif ($sign -ceq '\') {
                if ($v.Length -ne 2) { throw 'a backslash at the end' }
                $e = $v.Substring(1)
                if ($e -cmatch '^[dwS]$') { [void]$seq.Add(@{ k = 'set'; nl = $false; q = $false; ws = $false }) }
                elseif ($e -ceq 's') { [void]$seq.Add(@{ k = 'set'; nl = $true; q = $false; ws = $true }) }
                elseif ($e -cmatch '^[DW]$') { [void]$seq.Add(@{ k = 'set'; nl = $true; q = $false; ws = $false }) }
                elseif ([char]::IsLetterOrDigit($e, 0) -or [int][char]$e -lt 32) { throw "the escape $v is not read" }
                else { [void]$seq.Add($e) }   # an escaped sign: plain text
            }
            elseif ($sign -ceq '[') {
                # A set of characters. Can it take in a line feed? "\s", "\D", "\W" and "\n" hold it; a set that
                # starts with "^" holds what its list does not.
                if ($v.Length -lt 3 -or $v -ceq '[^]') { throw 'a set not read' }
                $body = $v.Substring(1, $v.Length - 2); $not = $false
                if ($body.StartsWith('^', [StringComparison]::Ordinal)) { $not = $true; $body = $body.Substring(1) }
                $items = @([regex]::Matches($body, '\\[\s\S]|[\s\S]') | ForEach-Object { $_.Value }); $holds = $false
                for ($n = 0; $n -lt $items.Count; $n++) {
                    $it = $items[$n]
                    if ($it.Length -eq 2) {
                        $e = $it.Substring(1)
                        if ($e -cmatch '^[sDWn]$') { $holds = $true }
                        elseif ($e -cmatch '^[dwSrt]$') { }
                        elseif ([char]::IsLetterOrDigit($e, 0) -or [int][char]$e -lt 32) { throw "the escape $it in a set is not read" }
                    }
                    elseif ([int][char]$it -lt 32) { throw 'a control character in a set' }
                    # a range from or to an escape ("\t-\r") could span the line feed: not read
                    elseif ($it -ceq '-' -and $n -gt 0 -and $n -lt $items.Count - 1 -and ($items[$n - 1].Length -eq 2 -or $items[$n + 1].Length -eq 2)) { throw 'a range with an escape in a set' }
                }
                [void]$seq.Add(@{ k = 'set'; nl = $(if ($not) { -not $holds } else { $holds }); q = $false; ws = $false })
            }
            elseif ($sign -ceq '(') {
                # "(" (a group known by its number), "(?<name>", "(?:", and the look-aheads "(?=" and "(?!"
                $g = @{ k = $(if ($v -ceq '(?=' -or $v -ceq '(?!') { 'look' } else { 'group' }); nl = $false; q = $false; ws = $false; cap = $(if ($v -ceq '(?:') { ':' } else { $v })
                    seqs = ([System.Collections.ArrayList]::new()); bars = ([System.Collections.ArrayList]::new()); open = ($t.Index + $t.Length); close = 0 }
                if ($v.Length -eq 1) { $numbered = $true }
                [void]$g.seqs.Add(([System.Collections.ArrayList]::new())); $stack.Push($cur); $cur = $g
            }
            elseif ($sign -ceq ')') {
                if ($stack.Count -eq 0) { throw 'a group ends that never began' }
                $g = $cur; $g.close = $t.Index; $cur = $stack.Pop()
                # a look-ahead takes nothing in; any other group can take in a line feed when a step inside it can
                if ($g.k -ceq 'group') { foreach ($way in $g.seqs) { foreach ($a in $way) { if ($a -isnot [string] -and $a.nl) { $g.nl = $true } } } }
                [void]$cur.seqs[$cur.seqs.Count - 1].Add($g)
            }
            elseif ($sign -ceq '|') { if ($cur.k -ceq 'root') { throw 'several ways outside a group' }; [void]$cur.bars.Add($t.Index); [void]$cur.seqs.Add(([System.Collections.ArrayList]::new())) }
            elseif ($sign -ceq '.') { [void]$seq.Add(@{ k = 'set'; nl = $dotAll; q = $false; ws = $false }) }
            elseif ($sign -ceq '^' -or $sign -ceq '$') { [void]$seq.Add(@{ k = 'zero'; nl = $false; q = $false; ws = $false }) }
            elseif ($sign -ceq '*' -or $sign -ceq '+' -or $sign -ceq '?' -or $v.Length -gt 1) { & $repeat $seq }   # also "*?", "{2,5}"
            else { throw "'$v' on its own is not read" }   # "]", "{", "}"
        }
        if ($stack.Count -ne 0) { throw 'a group that does not end' }
        $top = $root.seqs[0]
        if ($top.Count -eq 0) { throw 'nothing after the time' }
        # The rules: the ways of the group the pattern ends in, or the one rule the whole pattern is.
        $alts = [System.Collections.ArrayList]::new(); $ruleSteps = [System.Collections.ArrayList]::new()
        $last = $top[$top.Count - 1]
        if ($last -isnot [string] -and $last.k -ceq 'group' -and $last.cap -ceq ':' -and -not $last.q -and $last.seqs.Count -gt 1) {
            if ($numbered) { throw 'a group without a name among several rules (its number would change)' }
            $before = [System.Collections.ArrayList]::new()
            for ($n = 0; $n -lt $top.Count - 1; $n++) { [void]$before.Add($top[$n]) }
            for ($n = 0; $n -lt $last.seqs.Count; $n++) {
                $from = $(if ($n -eq 0) { $last.open } else { $last.bars[$n - 1] + 1 }); $to = $(if ($n -eq $last.seqs.Count - 1) { $last.close } else { $last.bars[$n] })
                [void]$alts.Add($rest.Substring($from, $to - $from)); [void]$ruleSteps.Add(@(@($before) + @($last.seqs[$n])))
            }
            $headText = $Pattern.Substring(0, $start.Length + $last.open); $tailText = $rest.Substring($last.close)
        } else { [void]$alts.Add($rest); [void]$ruleSteps.Add(@($top)); $headText = $Pattern.Substring(0, $start.Length); $tailText = '' }
        if (($headText + ($alts -join '|') + $tailText) -cne $Pattern) { throw 'the pieces do not make the pattern again' }
        $walk = $null; $best = $null
        $walk = {
            # Along a rule's steps: each stretch of fixed text is noted, until a step that can take in a line feed.
            param($steps, $st)
            foreach ($a in $steps) {
                if (-not $st.ok) { return }
                if ($a -is [string]) { $st.run += $a; continue }
                if ($a.k -ceq 'group' -and -not $a.q -and $a.seqs.Count -eq 1) { & $walk $a.seqs[0] $st; continue }   # one way, no repeat: the text goes on through it
                if ($st.run) { [void]$st.sets.Add(@($st.run)); $st.run = '' }
                if ($a.k -ceq 'group' -and -not $a.q) {
                    # several ways: a match goes one of them, so each way must give a word
                    $ways = [System.Collections.ArrayList]::new()
                    foreach ($way in $a.seqs) { $w = & $best $way 0; if (-not $w) { $ways = $null; break }; $ways.AddRange(@($w)) }
                    if ($ways) { [void]$st.sets.Add(@($ways)) }
                }
                if ($a.nl) { $st.ok = $false }
            }
        }
        $best = {
            # The words of a run of steps: of the stretches noted, the one whose shortest word is longest (3 letters at
            # least, not white space only). $null when there is none.
            param($steps, [int]$skip)
            $st = @{ run = ''; ok = $true; sets = ([System.Collections.ArrayList]::new()) }
            $part = [System.Collections.ArrayList]::new()
            for ($n = $skip; $n -lt $steps.Count; $n++) { [void]$part.Add($steps[$n]) }
            & $walk $part $st
            if ($st.run) { [void]$st.sets.Add(@($st.run)) }
            $pick = $null; $score = 0
            foreach ($set in $st.sets) {
                $low = [int]::MaxValue
                foreach ($w in $set) { if ($w -cnotmatch '\S') { $low = 0 } elseif ($w.Length -lt $low) { $low = $w.Length } }
                if ($low -ge 3 -and $low -gt $score) { $pick = $set; $score = $low }
            }
            return , $pick
        }
        $words = [System.Collections.ArrayList]::new(); $wordAt = [System.Collections.Generic.Dictionary[string,int]]::new()
        $altWords = [System.Collections.ArrayList]::new(); $gap = ''
        foreach ($steps in $ruleSteps) {
            # White space right after the time ("\s", "\s+") is the one step that may cross to a later line before the word.
            $skip = 0
            if ($steps.Count -gt 0 -and $steps[0] -isnot [string] -and $steps[0].ws) { $skip = 1; if ($steps[0].q) { $gap = 'many' } elseif (-not $gap) { $gap = 'one' } }
            $set = & $best $steps $skip
            if (-not $set) { throw 'a rule without a word' }
            $ids = @()
            foreach ($w in $set) { if (-not $wordAt.ContainsKey($w)) { $wordAt[$w] = $words.Count; [void]$words.Add($w) }; $ids += $wordAt[$w] }
            [void]$altWords.Add($ids)
        }
        $rules = @{ head = $headText; tail = $tailText; alts = @($alts); altWords = @($altWords); words = @($words); gap = $gap; rx = ([System.Collections.Hashtable]::new()) }
    } catch { $rules = $null; $script:EeEveryLineWhy[$Pattern] = $_.Exception.Message }
    if (-not $rules) { [void]$script:EeEveryLinePatterns.Add($Pattern) }
    $script:EeRules[$Pattern] = $rules
    return $rules
}

function Get-PantheonEeKnownWords {
    # (2026-12-18, update readiness 2) The fixed words of every line pattern the readers have used in this process (their
    # rules, Get-PantheonEeRules): a log line holding one of them is of a kind some reader looks for. Patterns that could
    # not be taken apart give none, so a line only they read counts as not known.
    $all = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($r in @($script:EeRules.Values)) { if ($r) { foreach ($w in @($r.words)) { if ($w -and $w.Trim().Length -ge 3) { [void]$all.Add($w) } } } }
    return @($all)
}

function Get-PantheonEeWordLines {
    # Where each line of -Text that holds -Word starts (character offsets, rising; a line counted once). Lines end at a
    # line feed. Kept for the text last asked about: the two readers of one log (the session, the evidence) and their
    # patterns share the searches.
    param([string]$Text, [string]$Word)
    # (2026-12-18, incremental reading) The log as just read (Read-PantheonEeLogTextKept): the lines of the part read
    # before that were whole then are taken from that reading, and only the rest of the text is searched.
    $log = $script:EeLogScan
    if ($log -and [object]::ReferenceEquals($Text, $log.text)) {
        if ($log.lines.ContainsKey($Word)) { return , $log.lines[$Word] }
        $lf = [char]"`n"; $exact = [StringComparison]::Ordinal
        $at = [System.Collections.Generic.List[int]]::new()
        $p = 0
        if ($log.base -and $log.base.lines.ContainsKey($Word)) {
            $old = $log.base.lines[$Word]; $cut = [int]$log.base.settled
            $k = [array]::BinarySearch($old, $cut); if ($k -lt 0) { $k = -bnot $k }
            $seg = New-Object int[] $k; [array]::Copy($old, $seg, $k); $at.AddRange($seg)
            $p = $cut
        }
        while ($p -lt $Text.Length -and ($p = $Text.IndexOf($Word, $p, $exact)) -ge 0) {
            $at.Add($Text.LastIndexOf($lf, $p) + 1)
            $p = $Text.IndexOf($lf, $p)
            if ($p -lt 0) { break }
        }
        $lines = $at.ToArray()
        $log.lines[$Word] = $lines
        return , $lines
    }
    $kept = $(if ($script:EeScanFor) { $script:EeScanFor.Target } else { $null })
    if ($null -eq $kept -or -not [string]::Equals($kept, $Text)) { $script:EeScanFor = [System.WeakReference]::new($Text); $script:EeScanLines = [System.Collections.Hashtable]::new() }
    if ($script:EeScanLines.ContainsKey($Word)) { return , $script:EeScanLines[$Word] }
    $lf = [char]"`n"; $exact = [StringComparison]::Ordinal
    $at = [System.Collections.Generic.List[int]]::new()
    $p = 0
    while (($p = $Text.IndexOf($Word, $p, $exact)) -ge 0) {
        $at.Add($Text.LastIndexOf($lf, $p) + 1)
        $p = $Text.IndexOf($lf, $p)   # on to the next line
        if ($p -lt 0) { break }
    }
    $lines = $at.ToArray()
    $script:EeScanLines[$Word] = $lines
    return , $lines
}

# ---------------------------------------------------------------------------------------------------------------
# (2026-12-18, the lead's roadmap: incremental EE.log reading) The game only adds to EE.log while it runs. A reading
# took the whole log apart every time (13 MB, a second and 400 MB made, most of it searching lines read before). The
# log as last read is kept (Read-PantheonEeLogTextKept): when the file still begins with the same bytes and still holds
# the same bytes where the last reading's whole lines ended, only what came after is read from the file, and the
# searches keep what they found in the part read before (Get-PantheonEeWordLines, Get-PantheonEeMatches). The record
# made from it is the one a reading of the whole log makes, to the letter (the test suite reads logs both ways and
# compares). The whole log is read again when the file is shorter, begins otherwise (a new game start), was changed
# where it was read, cannot be decoded in parts, or the parser changed.
$script:EeLogKept = $null   # @{ path; bytes (read up to the last line feed); head; tail (the bytes there); text; cut (characters up to the last line feed); version }
$script:EeLogScan = $null   # @{ text; settled (where its whole lines end); lines (word -> line starts); matches (pattern -> what was found up to a cut); base (the same of the reading before) }
$script:EeLastRead = $null   # (2026-12-27) the last reading that went well: how far it came and what it told (Test-PantheonEeLogNothingNew)
$script:EeKindsTo = $null    # (2026-12-27) how far the log was looked at since, with nothing new in it
$script:EeParseKept = $null   # (2026-12-18, step 2) the parse's state where the last reading stopped (ConvertFrom-PantheonEeLog)
$script:EeParseStats = @{ resumed = 0; whole = 0 }; $script:EeParseLast = ''; $script:EeParseWhy = ''; $script:EeCopyFast = $null; $script:EeCopyFail = ''
$script:EeLogBytes = [long]0   # (2026-12-25) the log's size at the last reading
$script:EeLogScanId = 0   # (2026-12-18, step 2) each text read gets a number: a parse kept from one text is resumed only on the text read after it
$script:EeLogStats = @{ full = 0; part = 0; kept = 0; missed = 0; again = 0; kindsKept = 0; kindsRead = 0 }   # whole readings, readings of the new part, patterns that kept their matches, patterns that found them changed, searches answered from the reading's own (2026-12-19)
$script:EeReach = [System.Collections.Hashtable]::new()
$script:EeReachWhy = New-Object System.Collections.Hashtable   # a pattern that keeps nothing -> why

function Get-PantheonEeReach {
    # How far a match of a line pattern tried on one line can read on, told from the pattern: @{ ws; stops }, or $null
    # when it cannot be told (then nothing is kept for the pattern).
    #   ws     how many white-space steps (\s) come after the time: such a step takes a match over line feeds only
    #          through white space, to the next line that is not blank
    #   stops  one text for each set that takes in a line feed and stops only at its own characters ("[^"]+" stops at
    #          the next "): such a step reads on to the next of them
    # Every other step stays on its line. $null for "." with the s option, a set holding a line feed otherwise (\s,
    # \D, \W, a range), an escape not read, white space or such a set repeating inside a group, or a pattern not read.
    param([string]$Pattern)
    if ($script:EeReach.ContainsKey($Pattern)) { return $script:EeReach[$Pattern] }
    $reach = $null
    try {
        $start = [regex]::Match($Pattern, '^\(\?(m|ms|sm)\)\^\\s\*(?:!\?)?\(\\d\+\\\.\\d\+\)')
        if (-not $start.Success) { throw 'not a line pattern' }
        $dotAll = $start.Groups[1].Value.Contains('s')
        $toks = @($script:EeRuleStepRx.Matches($Pattern.Substring($start.Length)) | ForEach-Object { $_.Value })
        $ws = 0; $stops = [System.Collections.ArrayList]::new()
        $open = [System.Collections.Stack]::new()   # each group not yet closed: how many such steps it holds
        $more = { if ($open.Count) { $open.Push([int]$open.Pop() + 1) } }
        for ($i = 0; $i -lt $toks.Count; $i++) {
            $v = $toks[$i]; $sign = $v.Substring(0, 1)
            if ([int][char]$sign -lt 32) { throw 'a control character' }
            if ($sign -ceq '\') {
                if ($v.Length -ne 2) { throw 'a backslash at the end' }
                $e = $v.Substring(1)
                if ($e -ceq 's') { $ws++; & $more; continue }
                if ($e -cmatch '^[dwS]$') { continue }
                if ([char]::IsLetterOrDigit($e, 0)) { throw "the escape $v" }   # \D, \W, \r, \n and the rest
                continue
            }
            if ($sign -ceq '[') {
                if ($v.Length -lt 3) { throw 'a set not read' }
                $body = $v.Substring(1, $v.Length - 2); $not = $body.StartsWith('^', [StringComparison]::Ordinal)
                if ($not) { $body = $body.Substring(1) }
                $items = @([regex]::Matches($body, '\\[\s\S]|[\s\S]') | ForEach-Object { $_.Value })
                $nl = $false; $plain = $true; $sb = [System.Text.StringBuilder]::new()
                for ($n = 0; $n -lt $items.Count; $n++) {
                    $it = $items[$n]
                    if ($it.Length -eq 2) {
                        $e = $it.Substring(1)
                        if ($e -cmatch '^[snDW]$') { $nl = $true; if ($e -cmatch '^[DW]$') { $plain = $false }; continue }
                        if ($e -ceq 'r') { [void]$sb.Append("`r"); continue }
                        if ($e -ceq 't') { [void]$sb.Append("`t"); continue }
                        if ($e -cmatch '^[dwS]$') { $plain = $false; continue }
                        if ([char]::IsLetterOrDigit($e, 0)) { throw "the escape $it in a set" }
                        [void]$sb.Append($e); continue
                    }
                    if ($it -ceq '-' -and $n -gt 0 -and $n -lt $items.Count - 1) { $plain = $false }   # a range
                    [void]$sb.Append($it)
                }
                if (-not $not) { if ($nl) { throw 'a set that holds a line feed' }; continue }
                if ($nl) { continue }   # "[^...\n...]": never a line feed
                if (-not $plain -or $sb.Length -eq 0) { throw 'a set that holds a line feed' }
                [void]$stops.Add($sb.ToString()); & $more
                continue
            }
            if ($sign -ceq '.') { if ($dotAll) { throw '. takes in a line feed' }; continue }
            if ($sign -ceq '(') { $open.Push(0); continue }
            if ($sign -ceq ')') {
                if ($open.Count -eq 0) { throw 'a group ends that never began' }
                $inner = [int]$open.Pop()
                $next = $(if ($i + 1 -lt $toks.Count) { $toks[$i + 1] } else { '' })
                if ($inner -gt 0 -and ($next -match '^[*+]' -or $next -match '^\{\d+,')) { throw 'a step that crosses lines repeats in a group' }
                if ($open.Count) { $open.Push([int]$open.Pop() + $inner) }
                continue
            }
        }
        if ($open.Count -ne 0) { throw 'a group that does not end' }
        $reach = @{ ws = $ws; stops = @($stops) }
    } catch { $reach = $null; $script:EeReachWhy[$Pattern] = $_.Exception.Message }
    $script:EeReach[$Pattern] = $reach
    return $reach
}

function Get-PantheonEeReadEnd {
    # Where a match tried on the line at -From (a line's start) has read up to at most, by -Reach (Get-PantheonEeReach),
    # in any order of its steps that cross lines: [int]::MaxValue when it could read to the end of the text.
    param([string]$Text, [int]$From, $Reach)
    $max = [int]::MaxValue; $lf = [char]"`n"
    $lineEnd = { param([int]$x) if ($x -ge $Text.Length) { return $max }; $q = $Text.IndexOf($lf, $x); if ($q -lt 0) { return $max }; return ($q + 1) }
    # white space: from a line's start on to the end of the next line that is not blank
    $nb = { param([int]$x) if ($x -eq $max) { return $max }; $e = $x
        while ($true) { $le = & $lineEnd $e; if ($le -eq $max) { return $max }; if (-not [string]::IsNullOrWhiteSpace($Text.Substring($e, $le - $e))) { return $le }; $e = $le } }
    # a set: on to the end of the line of the next of its characters (any set, the farthest)
    $st = { param([int]$x) if ($x -eq $max) { return $max }; $far = $x
        foreach ($s in $Reach.stops) { $q = $Text.IndexOfAny($s.ToCharArray(), [Math]::Min($x, $Text.Length)); if ($q -lt 0) { return $max }; $le = & $lineEnd $q; if ($le -gt $far) { $far = $le } }
        return $far }
    $w = [int]$Reach.ws; $k = @($Reach.stops).Count
    $b = New-Object 'int[,]' ($w + 1), ($k + 1)
    for ($i = 0; $i -le $w; $i++) {
        for ($j = 0; $j -le $k; $j++) {
            $v = $(if ($i -eq 0 -and $j -eq 0) { & $lineEnd $From } else { 0 })
            if ($i -gt 0) { $c = & $nb $b[($i - 1), $j]; if ($c -gt $v) { $v = $c } }
            if ($j -gt 0) { $c = & $st $b[$i, ($j - 1)]; if ($c -gt $v) { $v = $c } }
            $b[$i, $j] = $v
        }
    }
    return $b[$w, $k]
}

function Get-PantheonEeSettledCut {
    # A line's start before -Settled (where the text's whole lines end) from which no match tried before it can read
    # past -Settled (Get-PantheonEeReadEnd): matches found before it stay what they are, whatever is added to the text.
    # -1 when none is found close enough.
    param([string]$Text, [int]$Settled, $Reach)
    $lf = [char]"`n"
    $back = { param([int]$end, [int]$lines)
        $n = 0
        while ($end -gt 0) {
            $ls = $(if ($end -ge 2) { $Text.LastIndexOf($lf, $end - 2) + 1 } else { 0 })
            if (-not [string]::IsNullOrWhiteSpace($Text.Substring($ls, $end - $ls))) { $n++ }
            if ($n -ge $lines) { return $ls }
            $end = $ls
        }
        return -1 }
    $need = [int]$Reach.ws + @($Reach.stops).Count + 2
    $c = & $back $Settled $need
    for ($t = 0; $t -lt 64 -and $c -gt 0; $t++) {
        if ((Get-PantheonEeReadEnd -Text $Text -From $c -Reach $Reach) -le $Settled) { return $c }
        # back before the last character each set stops at, and the lines after it
        $p = $c
        foreach ($s in $Reach.stops) { $q = $Text.LastIndexOfAny($s.ToCharArray(), [Math]::Max(0, $c - 1)); if ($q -lt 0) { return -1 }; if ($q -lt $p) { $p = $q } }
        $ls = $Text.LastIndexOf($lf, [Math]::Max(0, $p - 1)) + 1
        $c = $(if ($p -eq $c) { & $back $c 1 } else { & $back $ls ($need - 1) })
    }
    return -1
}

function Get-PantheonEeMatches {
    # The matches of a line pattern in a text: what ([regex]::new($Pattern)).Matches($Text) gives, in the same order, each
    # from the same place to the same place with the same groups (by name; a group by number where the pattern is one
    # rule), found without trying every line.
    # -EveryLine: the old way, [regex]::Matches itself.
    # Why it is the same:
    #  - A match starts at the start of a line, and its time is the first thing on a line that is not empty (lines of
    #    white space before that line only make the match start earlier). So it is enough to try the pattern for each
    #    line that could hold the time of a match, going down the text, from the first line of white space before it,
    #    and to skip a line that starts before the last match ended: that is what going through the whole text does.
    #  - "Tried at one place" is the same pattern behind "\G" (here and nowhere else), on the whole text.
    #  - The rule that matches needs its word on the line the rule is tried on: the time's own line, or, when white
    #    space after the time ran on over line ends ('gap'), the line that white space ended on. So the lines to try are
    #    those that hold a word, and with a gap also the line of a number that only white space parts from such a line.
    #  - On a line, a rule whose word is not there cannot match, so leaving it out changes nothing: the first of the
    #    other rules that matches is the one that matched before, with the same text in the same groups.
    # (2026-12-18, incremental reading) On the log as just read (Read-PantheonEeLogTextKept), a pattern whose matches
    # cannot reach past a few lines (Get-PantheonEeReach) keeps what it found in the part read before: the matches up
    # to a line well before where that reading's whole lines ended (Get-PantheonEeSettledCut), and where the search
    # stood there. They are found again on the new text with the same rules at the same places (each one checked:
    # where it starts and ends) and the search goes on from there, as it would have gone through the whole text: a
    # match tried on a line before that point reads nothing past the lines it was kept for. Anything that does not
    # agree: the whole text is searched again.
    # (2026-12-19, the pauses) On the log as just read, each pattern is searched once a reading: the parse and the
    # evidence extract both search the line pattern, and the second search found the same matches again (12,000 on a
    # 30 MB made-up log, each found again at its place: 0.1-0.2 s, and as many new objects for the helper to collect).
    # The second is answered with the first's matches (the same list; no caller changes it), and the count the first
    # kept from the reading before is told again (the parse goes by it). The scan is new at each reading, so a search
    # is never answered from another text. With the test suite's table (Pantheon.EeLog.BothWays) the search is also
    # done again and the two compared.
    param([string]$Text, [string]$Pattern, [switch]$EveryLine, [switch]$Again)
    $scan = $script:EeLogScan
    if (-not $EveryLine -and -not $Again -and $scan -and $scan.ContainsKey('found') -and [object]::ReferenceEquals($Text, $scan.text)) {
        $c = $null
        if ($scan.found.TryGetValue($Pattern, [ref]$c)) {
            $script:EeLogStats.again++
            $both = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays')
            if ($both) { Compare-PantheonEeSearchAgain -Store $both -Text $Text -Pattern $Pattern -Kept $c.found }
            if ($null -ne $c.resumed) { $scan.resumed[$Pattern] = $c.resumed } elseif ($scan.resumed.ContainsKey($Pattern)) { $scan.resumed.Remove($Pattern) }
            return , $c.found
        }
        $res = Get-PantheonEeMatches -Text $Text -Pattern $Pattern -Again
        $scan.found[$Pattern] = @{ found = $res; resumed = $(if ($scan.resumed.ContainsKey($Pattern)) { $scan.resumed[$Pattern] } else { $null }) }
        return , $res
    }
    $rules = $(if ($EveryLine) { $null } else { Get-PantheonEeRules -Pattern $Pattern })
    if ($rules) {
        try {
            $lf = [char]"`n"
            $getRx = {
                param([string]$key)
                $rx = $rules.rx[$key]
                if (-not $rx) {
                    # the pattern with only the rules that have a word on this line, in their order
                    $has = @{}; foreach ($w in ($key -split ',')) { $has[[int]$w] = $true }
                    $some = [System.Collections.ArrayList]::new()
                    for ($n = 0; $n -lt $rules.alts.Count; $n++) { foreach ($w in $rules.altWords[$n]) { if ($has.ContainsKey($w)) { [void]$some.Add($rules.alts[$n]); break } } }
                    $rx = New-Object regex ('\G(?:' + $rules.head + ($some -join '|') + $rules.tail + ')')
                    if ($rules.rx.Count -ge $script:EeRuleRxMax) { $rules.rx.Clear(); $script:EeRuleRxCleared++ }
                    $rules.rx[$key] = $rx
                }
                return $rx
            }
            $log = $script:EeLogScan; $inc = $false; $reach = $null
            if ($log -and [object]::ReferenceEquals($Text, $log.text)) { $reach = Get-PantheonEeReach -Pattern $Pattern; $inc = ($null -ne $reach) }
            $found = [System.Collections.ArrayList]::new()
            $desc = [System.Collections.ArrayList]::new()   # where each match was tried from and with which rules
            $fromCut = 0; $pos = 0
            if ($inc -and $log.base -and $log.base.matches.ContainsKey($Pattern)) {
                $was = $log.base.matches[$Pattern]; $ok = $true
                foreach ($d in $was.found) {
                    $rx = $rules.rx[$d.key]; if (-not $rx) { $rx = & $getRx $d.key }
                    $m = $rx.Match($Text, $d.from)
                    if (-not $m.Success -or $m.Index -ne $d.index -or $m.Length -ne $d.length) { $ok = $false; break }
                    [void]$found.Add($m); [void]$desc.Add($d)
                }
                if ($ok) { $fromCut = [int]$was.cut; $pos = [int]$was.pos; $script:EeLogStats.kept++; $log.resumed[$Pattern] = $found.Count }   # (step 2: how many were kept, for the parse)
                else { $found.Clear(); $desc.Clear(); $script:EeLogStats.missed++ }
            }
            # which words each line holds: the line's start -> the words' numbers, rising ("3,41")
            $keyOf = [System.Collections.Generic.Dictionary[int,string]]::new()
            for ($i = 0; $i -lt $rules.words.Count; $i++) {
                $wl = Get-PantheonEeWordLines -Text $Text -Word $rules.words[$i]
                $j = 0
                if ($fromCut -gt 0) { $j = [array]::BinarySearch($wl, $fromCut); if ($j -lt 0) { $j = -bnot $j } }
                for (; $j -lt $wl.Length; $j++) {
                    $ls = $wl[$j]
                    $k = $null
                    if ($keyOf.TryGetValue($ls, [ref]$k)) { $keyOf[$ls] = $k + ',' + $i } else { $keyOf[$ls] = [string]$i }
                }
            }
            if ($rules.gap) {
                # The time may stand on an earlier line: a number, then only white space up to this line.
                foreach ($ls in @($keyOf.Keys)) {
                    $q = $ls - 2   # (the character before a line's start is the line feed)
                    if ($rules.gap -eq 'many') { while ($q -ge 0 -and [char]::IsWhiteSpace($Text[$q])) { $q-- } }
                    if ($q -lt 0 -or -not [char]::IsDigit($Text[$q])) { continue }
                    $numberLine = $Text.LastIndexOf($lf, $q) + 1
                    if ($numberLine -lt $fromCut) { continue }   # tried in the part read before: kept above
                    $k = $null
                    if ($keyOf.TryGetValue($numberLine, [ref]$k)) { $keyOf[$numberLine] = (@(@($k -split ',') + @($keyOf[$ls] -split ',') | ForEach-Object { [int]$_ } | Sort-Object -Unique) -join ',') }
                    else { $keyOf[$numberLine] = $keyOf[$ls] }
                }
            }
            $starts = New-Object int[] $keyOf.Count
            $keyOf.Keys.CopyTo($starts, 0)
            [array]::Sort($starts)
            # Where the search will stand for the next reading: a line with enough lines after it that are whole now.
            $newCut = $(if ($inc) { Get-PantheonEeSettledCut -Text $Text -Settled ([int]$log.settled) -Reach $reach } else { -1 })
            $snap = $null
            foreach ($ls in $starts) {
                if ($inc -and -not $snap -and $newCut -ge $fromCut -and $ls -ge $newCut) { $snap = @{ pos = $pos; n = $found.Count } }
                if ($ls -lt $pos) { continue }   # inside the last match
                $key = $keyOf[$ls]
                $rx = $rules.rx[$key]; if (-not $rx) { $rx = & $getRx $key }   # (a script block called for every line costs more than the search)
                # Lines of white space before this one belong to the match: it starts at the first of them that starts
                # at or after the last match's end, as it does when every line is tried.
                $from = $ls; $q = $ls - 1
                while ($q -ge $pos -and [char]::IsWhiteSpace($Text[$q])) { $q-- }
                if ($q + 1 -lt $ls) { $from = $(if ($q -lt 0 -or $Text[$q] -eq $lf) { $q + 1 } else { $Text.IndexOf($lf, $q + 1) + 1 }) }
                $m = $rx.Match($Text, $from)
                if ($m.Success) {
                    [void]$found.Add($m); $pos = $m.Index + $m.Length
                    if ($inc) { [void]$desc.Add(@{ from = $from; key = $key; index = $m.Index; length = $m.Length }) }
                }
            }
            if ($inc -and $newCut -ge $fromCut) {
                if (-not $snap) { $snap = @{ pos = $pos; n = $found.Count } }
                $log.matches[$Pattern] = @{ cut = $newCut; pos = $snap.pos; found = $desc.GetRange(0, $snap.n).ToArray() }
            }
            $both = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays')   # only the test suite puts a table there
            if ($both) { Compare-PantheonEeBothWays -Store $both -Text $Text -Pattern $Pattern -Found $found }
            return , $found
        } catch {
            # (not expected) the old way then, and the test suite is told
            [void]$script:EeEveryLinePatterns.Add($Pattern); $script:EeEveryLineWhy[$Pattern] = $_.Exception.Message
            $both = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays')
            if ($both) { Compare-PantheonEeBothWays -Store $both -Text $Text -Pattern $Pattern -Found $null -Failed $_.Exception.Message }
        }
    }
    return , ([regex]::new($Pattern)).Matches($Text)
}

function Compare-PantheonEeSearchAgain {
    # (2026-12-19) For the test suite, as Compare-PantheonEeBothWays: a search answered from the reading's own first one
    # (Get-PantheonEeMatches) is done again, and the two compared (how many, where each starts and ends, its groups). What
    # the search tells as it goes (the matches kept for the next reading, the count it kept) is put back as it was.
    # Noted in -Store: againCompared, and a difference in `different`.
    param($Store, [string]$Text, [string]$Pattern, $Kept)
    $scan = $script:EeLogScan; $what = $null
    $hadM = $scan.matches.ContainsKey($Pattern); $wasM = $scan.matches[$Pattern]; $hadR = $scan.resumed.ContainsKey($Pattern); $wasR = $scan.resumed[$Pattern]
    $st = @{}; foreach ($k in @($script:EeLogStats.Keys)) { $st[$k] = $script:EeLogStats[$k] }
    try {
        $fresh = Get-PantheonEeMatches -Text $Text -Pattern $Pattern -Again
        if ($fresh.Count -ne $Kept.Count) { $what = "$($Kept.Count) matches answered again, $($fresh.Count) searched again" }
        else {
            $names = @(([regex]$Pattern).GetGroupNames())
            for ($i = 0; $i -lt $fresh.Count -and -not $what; $i++) {
                $a = $Kept[$i]; $b = $fresh[$i]
                if ($a.Index -ne $b.Index -or $a.Length -ne $b.Length) { $what = "match $i answered again at $($a.Index)+$($a.Length), searched again at $($b.Index)+$($b.Length)"; break }
                foreach ($n in $names) { $ga = $a.Groups[$n]; $gb = $b.Groups[$n]; if ($ga.Success -ne $gb.Success -or ($gb.Success -and ($ga.Index -ne $gb.Index -or $ga.Length -ne $gb.Length))) { $what = "match $i answered again: its group '$n' is not the same"; break } }
            }
        }
        if (-not $what -and $hadM -and $scan.matches.ContainsKey($Pattern)) {
            $x = $scan.matches[$Pattern]
            if ($x.cut -ne $wasM.cut -or $x.pos -ne $wasM.pos -or @($x.found).Count -ne @($wasM.found).Count) { $what = 'the matches kept for the next reading are not the same searched again' }
        }
        if (-not $what -and $hadR -and ([string]$scan.resumed[$Pattern] -cne [string]$wasR)) { $what = 'the count kept from the reading before is not the same searched again' }
    } catch { $what = 'searched again, it failed: ' + $_.Exception.Message }
    finally {
        if ($hadM) { $scan.matches[$Pattern] = $wasM } elseif ($scan.matches.ContainsKey($Pattern)) { $scan.matches.Remove($Pattern) }
        if ($hadR) { $scan.resumed[$Pattern] = $wasR } elseif ($scan.resumed.ContainsKey($Pattern)) { $scan.resumed.Remove($Pattern) }
        foreach ($k in @($st.Keys)) { $script:EeLogStats[$k] = $st[$k] }
    }
    [System.Threading.Monitor]::Enter($Store)
    try {
        $Store['againCompared'] = [int]$Store['againCompared'] + 1
        if ($what) { [void]$Store['different'].Add($what + ' (pattern "' + $Pattern.Substring(0, [Math]::Min(48, $Pattern.Length)) + '...")') }
    } finally { [System.Threading.Monitor]::Exit($Store) }
}

function Compare-PantheonEeBothWays {
    # (2026-12-15) For the test suite. When the process holds a table under the name 'Pantheon.EeLog.BothWays'
    # (tools\Test-Pantheon.ps1 puts one there before its first check; the app never does), the matches just found the
    # fast way are found the old way too and compared: how many there are, where each starts and ends, which groups
    # took part and where. So every made-up log of every check is read both ways, also those of rules no real log at
    # hand has a line for. A difference is noted in the table, never thrown: -Store is @{ compared = how many times;
    # different = a list of what was different } (no text of the log is put in it, only places and names).
    # -Failed: the fast way did not get through (its error); that is noted as a difference too.
    param($Store, [string]$Text, [string]$Pattern, $Found, [string]$Failed = '')
    $what = $null
    if ($Failed) { $what = 'the fast way failed: ' + $Failed }
    else { try {
        $slow = ([regex]::new($Pattern)).Matches($Text)
        if ($slow.Count -ne $Found.Count) { $what = "$($Found.Count) matches the fast way, $($slow.Count) the old way" }
        else {
            $names = @(([regex]$Pattern).GetGroupNames())
            for ($i = 0; $i -lt $slow.Count -and -not $what; $i++) {
                $a = $Found[$i]; $b = $slow[$i]
                if ($a.Index -ne $b.Index -or $a.Length -ne $b.Length) { $what = "match $i is at $($a.Index)+$($a.Length) the fast way, at $($b.Index)+$($b.Length) the old way"; break }
                foreach ($n in $names) {
                    $ga = $a.Groups[$n]; $gb = $b.Groups[$n]
                    if ($ga.Success -ne $gb.Success -or ($gb.Success -and ($ga.Index -ne $gb.Index -or $ga.Length -ne $gb.Length))) { $what = "match $i at $($b.Index): its group '$n' is not the same"; break }
                }
            }
        }
    } catch { $what = 'the comparison itself failed: ' + $_.Exception.Message } }
    [System.Threading.Monitor]::Enter($Store)
    try {
        $Store['compared'] = [int]$Store['compared'] + 1
        if ($what) { [void]$Store['different'].Add($what + ' (pattern "' + $Pattern.Substring(0, [Math]::Min(48, $Pattern.Length)) + '...")') }
    } finally { [System.Threading.Monitor]::Exit($Store) }
}

# (2026-12-18, the session-records rework) Where a block that opened just before -From ends: the place after its
# closing brace, or -1 when the text ends first. Braces are counted as they come, as the readers counted them a
# character at a time (each character a PowerShell step: about 600 KB made for one settings block of a mission).
$script:EeBraces = [char[]]@([char]'{', [char]'}')
$script:EeJsonStops = [char[]]@([char]'"', [char]'{', [char]'}')
$script:EeJsonStringStops = [char[]]@([char]'\', [char]'"')
function Get-PantheonEeBlockEnd {
    param([string]$Text, [int]$From)
    $depth = 1; $j = $From
    while ($depth -gt 0) {
        if ($j -ge $Text.Length) { return -1 }
        $q = $Text.IndexOfAny($script:EeBraces, $j)
        if ($q -lt 0) { return -1 }
        if ($Text[$q] -eq [char]'{') { $depth++ } else { $depth-- }
        $j = $q + 1
    }
    return $j
}
# The same for a JSON object: braces inside its quoted texts do not count, and a backslash there takes the character
# after it along.
function Get-PantheonEeJsonBlockEnd {
    param([string]$Text, [int]$From)
    $depth = 1; $j = $From; $inStr = $false
    while ($depth -gt 0) {
        if ($j -ge $Text.Length) { return -1 }
        if ($inStr) {
            $q = $Text.IndexOfAny($script:EeJsonStringStops, $j)
            if ($q -lt 0) { return -1 }
            if ($Text[$q] -eq [char]'\') { $j = $q + 2 } else { $inStr = $false; $j = $q + 1 }
            continue
        }
        $q = $Text.IndexOfAny($script:EeJsonStops, $j)
        if ($q -lt 0) { return -1 }
        $c = $Text[$q]
        if ($c -eq [char]'"') { $inStr = $true } elseif ($c -eq [char]'{') { $depth++ } else { $depth-- }
        $j = $q + 1
    }
    return $j
}

# (2026-12-18, the session-records rework) A settings value is read where it stands, with no PowerShell call (a call is
# about 30 KB made; a settings block has a value on most of its lines): a whole number, a decimal, true or false, else
# the text. A number too large for a whole number stays text.
$script:EeIntRx = New-Object regex '^-?\d+$', 'IgnoreCase'
$script:EeDecRx = New-Object regex '^-?\d+\.\d+$', 'IgnoreCase'
$script:EeInv = [Globalization.CultureInfo]::InvariantCulture
# (parser 23, 2026-12-18) A squad member's settings after "Client loaded {...} with MissionInfo:" are a JSON object
# ("{", then "    "missionType" : "MT_MOBILE_DEFENSE",", ..., "}"), not the host's "info={ ... }" (seen on the
# owner's log: a Steel Path mission he joined). Read as JSON and written back in the host's form with only the keys
# the parser uses, so the reader and the evidence extract take it as they take a host's (and nothing else of it,
# such as a key's owner id, is kept). '' when the line is not followed by such an object.
$script:EeJsonInfoStartRx = [regex]'\G[^\r\n]*with MissionInfo:[ \t]*\r?\n\{[ \t]*\r?\n'
$script:EeJsonInfoKeys = @('missionType', 'faction', 'gameRules', 'difficulty', 'location', 'levelOverride', 'minEnemyLevel', 'maxEnemyLevel', 'maxWaveNum', 'tier', 'nightmare', 'levelAuras', 'invasionId', 'alertId', 'alertTag', 'enemySpec', 'extraEnemySpec', 'vipAgent', 'goalTag', 'sortieId', 'sortieTag')
function ConvertFrom-PantheonEeJsonInfo {
    param([string]$Text, [int]$From)
    $s = $script:EeJsonInfoStartRx.Match($Text, $From)
    if (-not $s.Success) { return '' }
    $open = $s.Index + $s.Length - 1
    while ($open -gt 0 -and $Text[$open] -ne '{') { $open-- }
    $j = Get-PantheonEeJsonBlockEnd -Text $Text -From ($open + 1)
    if ($j -lt 0) { return '' }
    try { $o = $Text.Substring($open, $j - $open) | ConvertFrom-Json } catch { return '' }
    $sb = [System.Text.StringBuilder]::new()
    [void]$sb.Append("info={`n")
    $val = { param($v) if ($v -is [bool]) { $(if ($v) { 'true' } else { 'false' }) } else { [string]$v } }
    foreach ($k in $script:EeJsonInfoKeys) {
        $p = $o.PSObject.Properties[$k]
        if (-not $p -or $null -eq $p.Value) { continue }
        $v = $p.Value
        if ($v -is [array]) {
            $items = @($v | Where-Object { $null -ne $_ -and "$_" -ne '' } | ForEach-Object { & $val $_ })
            if (-not $items.Count) { continue }
            [void]$sb.Append("    $k={`n")
            for ($i = 0; $i -lt $items.Count; $i++) { [void]$sb.Append('        ').Append($items[$i]).Append($(if ($i -lt $items.Count - 1) { ',' } else { '' })).Append("`n") }
            [void]$sb.Append("    }`n")
        } elseif ($v -is [System.Management.Automation.PSCustomObject]) { continue }
        elseif ("$v" -ne '') { [void]$sb.Append("    $k=").Append((& $val $v)).Append("`n") }
    }
    $mr = $o.PSObject.Properties['missionReward']
    if ($mr -and $mr.Value -and $mr.Value.PSObject.Properties['randomizedItems'] -and [string]$mr.Value.randomizedItems) {
        [void]$sb.Append("    missionReward={`n        randomizedItems=").Append([string]$mr.Value.randomizedItems).Append("`n    }`n")
    }
    [void]$sb.Append('}')
    return $sb.ToString()
}

function Get-PantheonEeInfoBlockReach {
    # (2026-12-18, step 2) How far Get-PantheonEeInfoBlock at -From reads the text, at most: [int]::MaxValue when what it
    # gives could change as more text comes (it read to the text's end). Each step as Get-PantheonEeInfoBlock and
    # ConvertFrom-PantheonEeJsonInfo take it; where a step's exact end is not worked out, one past it is given (a
    # reach too far only makes the parse kept for the next reading end sooner).
    param([string]$Text, [int]$From)
    $max = [int]::MaxValue; $lf = [char]"`n"
    $nl1 = $Text.IndexOf($lf, $From); if ($nl1 -lt 0) { return $max }
    $s = $script:EeInfoStartRx.Match($Text, $From)
    if ($s.Success) {
        $depth = 1; $j = $s.Index + $s.Length
        while ($depth -gt 0) {
            if ($j -ge $Text.Length) { return $max }
            $q = $Text.IndexOfAny($script:EeBraces, $j); if ($q -lt 0) { return $max }
            if ($Text[$q] -eq [char]'{') { $depth++ } else { $depth-- }
            $j = $q + 1
        }
        return $j
    }
    # the brace form failed: it read on to the first character after the line that is not white space, and "info={"
    $q = $nl1 + 1; while ($q -lt $Text.Length -and [char]::IsWhiteSpace($Text[$q])) { $q++ }
    if ($q + 6 -gt $Text.Length) { return $max }
    $reach = $q + 6
    # the JSON form: this line and the next, then its block
    $nl2 = $Text.IndexOf($lf, $nl1 + 1); if ($nl2 -lt 0) { return $max }
    if ($nl2 + 1 -gt $reach) { $reach = $nl2 + 1 }
    $js = $script:EeJsonInfoStartRx.Match($Text, $From)
    if (-not $js.Success) { return $reach }
    $open = $js.Index + $js.Length - 1
    while ($open -gt 0 -and $Text[$open] -ne '{') { $open-- }
    $je = Get-PantheonEeJsonBlockEnd -Text $Text -From ($open + 1)
    if ($je -lt 0) { return $max }
    if ($je -gt $reach) { $reach = $je }
    return $reach
}

function Get-PantheonEeInfoBlock {
    # Reads the "info={ ... }" block that starts right after the line at -From. Returns an ordered dictionary
    # (nested blocks become dictionaries when they hold key=value lines, lists when they hold bare values), or
    # $null when there is no block. (parser 23) A squad member's JSON settings are read in the same form.
    param([string]$Text, [int]$From)
    $s = $script:EeInfoStartRx.Match($Text, $From)
    if (-not $s.Success) {
        $conv = ConvertFrom-PantheonEeJsonInfo -Text $Text -From $From
        if ($conv) { return (Get-PantheonEeInfoBlock -Text ("x`n" + $conv) -From 0) }
        return $null
    }
    $i = $s.Index + $s.Length
    # where the block ends (Get-PantheonEeBlockEnd's steps, here: no call)
    $depth = 1; $j = $i
    while ($depth -gt 0) {
        if ($j -ge $Text.Length) { return $null }
        $q = $Text.IndexOfAny($script:EeBraces, $j)
        if ($q -lt 0) { return $null }
        if ($Text[$q] -eq [char]'{') { $depth++ } else { $depth-- }
        $j = $q + 1
    }
    # (2026-12-18, the session-records rework) Each nested block is put in its final form when it closes (a block of
    # key=value lines a dictionary; one of bare values its values: none, the one, or a list), not by a script block
    # called again for each block afterwards. The result is the same.
    $root = [ordered]@{ keys = [ordered]@{}; items = [System.Collections.ArrayList]::new() }
    $stack = [System.Collections.Stack]::new(); $names = [System.Collections.Stack]::new()
    $node = $root
    foreach ($raw in ($Text.Substring($i, $j - $i - 1) -split "`r?`n")) {
        $ln = $raw.Trim()
        if (-not $ln) { continue }
        if ($ln -match '^([A-Za-z0-9_]+)=\{$') { $child = [ordered]@{ keys = [ordered]@{}; items = [System.Collections.ArrayList]::new() }; $node.keys[$Matches[1]] = $child; $stack.Push($node); $names.Push($Matches[1]); $node = $child; continue }
        # (parser 34) A list's own blocks have no name: "countedItems={", then "{ ItemCount=1 ItemType=... }," for each
        # item. Read into the list's block they overwrote one another, and an alert's reward kept its first item only.
        if ($ln -eq '{') { $child = [ordered]@{ keys = [ordered]@{}; items = [System.Collections.ArrayList]::new() }; $stack.Push($node); $names.Push(''); $node = $child; continue }
        if ($ln -match '^\},?$') {
            if ($stack.Count) {
                $parent = $stack.Pop(); $nm = $names.Pop()
                if (-not $nm) { [void]$parent.items.Add($(if ($node.keys.Count) { $node.keys } else { $node.items.ToArray() })) }
                elseif ($node.keys.Count -eq 0) { $c = $node.items.Count; $parent.keys[$nm] = $(if ($c -eq 0) { $null } elseif ($c -eq 1) { $node.items[0] } else { $node.items.ToArray() }) }
                else { $parent.keys[$nm] = $node.keys }
                $node = $parent
            }
            continue
        }
        # The value, read in place: no call for each line.
        $vk = $null; $raw = $ln
        if ($ln -match '^([A-Za-z0-9_]+)=(.*)$') { $vk = $Matches[1]; $raw = $Matches[2] }
        $v = $raw.Trim().TrimEnd(',').Trim(); $val = $v
        if ($script:EeIntRx.IsMatch($v)) { $n = [long]0; if ([long]::TryParse($v, [Globalization.NumberStyles]::Integer, $script:EeInv, [ref]$n)) { $val = $n } }
        elseif ($script:EeDecRx.IsMatch($v)) { $d = [double]0; if ([double]::TryParse($v, [Globalization.NumberStyles]'Float, AllowThousands', $script:EeInv, [ref]$d)) { $val = $d } }
        if ($val -is [string]) { if ($v -eq 'true') { $val = $true } elseif ($v -eq 'false') { $val = $false } }
        if ($null -ne $vk) { $node.keys[$vk] = $val } else { [void]$node.items.Add($val) }
    }
    # blocks the text left open: closed here, the innermost first
    while ($stack.Count) {
        $parent = $stack.Pop(); $nm = $names.Pop()
        if (-not $nm) { [void]$parent.items.Add($(if ($node.keys.Count) { $node.keys } else { $node.items.ToArray() })) }
        elseif ($node.keys.Count -eq 0) { $c = $node.items.Count; $parent.keys[$nm] = $(if ($c -eq 0) { $null } elseif ($c -eq 1) { $node.items[0] } else { $node.items.ToArray() }) }
        else { $parent.keys[$nm] = $node.keys }
        $node = $parent
    }
    if ($root.keys.Count -eq 0) { return $root.items }
    return $root.keys
}

function ConvertFrom-PantheonEeConquests {
    # (s58) Deep and Temporal Archimedea: opening either screen makes the game write the week's setup for this
    # player, once a week per screen (later openings say "Lab Conquest - No need to update"):
    #   ConquestSetup.lua: Selected weapon buffs for player <name> (seed: a + b): WarframeRange WeaponDamage ...
    #   ConquestSetup.lua: Mission Chain:
    #   <tab>Defense - The Murmur - LabConquest_LostInTranslation          (one line a mission: mode, faction, deviation)
    #   <tab>Conditions: ... / Suit Suggestions: ids / Pistol Suggestions / Long Gun Suggestions / Melee Suggestions / Variables
    # The loadout (three suggestions a slot, differing per player) and the four Equipped Bonuses are written nowhere
    # else: not in the world state, not in the inventory. Returns one record a block, oldest first:
    # @{ at; kind CT_LAB | CT_HEX; buffs = @(4 codes, in the game's order); suits / pistols / longGuns / melee = @(ids,
    # /StoreItems/ taken out); missions = @(@{ type; faction; deviation }); variables = @(codes) }. Never the name or seed.
    param([string]$Text, [long]$StartMs, [switch]$EveryLine)
    $out = [System.Collections.ArrayList]::new()
    if (-not $Text) { return @() }
    $rx = $script:EeConquestRx
    $chainRx = [regex]'(?m)^\s*!?\d+\.\d+\s+Script \[Info\]: ConquestSetup\.lua: Mission Chain:\s*\r?\n((?:\t[^\r\n]*\r?\n?)+)'
    $ids = { param([string]$s) @(($s -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^/Lotus/[A-Za-z0-9_/]+$' } | ForEach-Object { $_ -replace '^/Lotus/StoreItems/', '/Lotus/' }) }
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $rx -EveryLine:$EveryLine)) {
        $c = $chainRx.Match($Text, $m.Index + $m.Length)
        # The chain follows within a few lines (Temporal writes its faction swaps first).
        if (-not $c.Success -or ($c.Index - ($m.Index + $m.Length)) -gt $script:EeConquestReach) { continue }
        $rec = [ordered]@{ at = ($StartMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)); kind = $null
            buffs = @($m.Groups[2].Value -split '\s+' | Where-Object { $_ -match '^[A-Za-z]+$' }); suits = @(); pistols = @(); longGuns = @(); melee = @(); missions = @(); variables = @() }
        $missions = [System.Collections.ArrayList]::new()
        foreach ($line in ($c.Groups[1].Value -split '\r?\n')) {
            $l = $line.Trim(); if (-not $l) { continue }
            $kv = [regex]::Match($l, '^(Conditions|Suit Suggestions|Pistol Suggestions|Long Gun Suggestions|Melee Suggestions|Variables):\s*(.*)$')
            if ($kv.Success) {
                switch ($kv.Groups[1].Value) {
                    'Suit Suggestions' { $rec.suits = @(& $ids $kv.Groups[2].Value) }
                    'Pistol Suggestions' { $rec.pistols = @(& $ids $kv.Groups[2].Value) }
                    'Long Gun Suggestions' { $rec.longGuns = @(& $ids $kv.Groups[2].Value) }
                    'Melee Suggestions' { $rec.melee = @(& $ids $kv.Groups[2].Value) }
                    'Variables' { $rec.variables = @(($kv.Groups[2].Value -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^[A-Za-z0-9_]+$' }) }
                }
                continue
            }
            $mm = [regex]::Match($l, '^([A-Za-z]+) - ([^\r\n]+?) - (LabConquest|HexConquest)_([A-Za-z0-9_]+)$')
            if ($mm.Success) {
                [void]$missions.Add([ordered]@{ type = $mm.Groups[1].Value; faction = $mm.Groups[2].Value; deviation = $mm.Groups[4].Value })
                if (-not $rec.kind) { $rec.kind = $(if ($mm.Groups[3].Value -eq 'LabConquest') { 'CT_LAB' } else { 'CT_HEX' }) }
            }
        }
        $rec.missions = @($missions)
        if ($rec.kind) { [void]$out.Add($rec) }
    }
    return @($out)
}

function Get-PantheonEeLogPath {
    # (2026-12-18, plan 62, the owner: "Pantheon able to work on other peoples' computer setups") The test switch, then
    # the log the helper found or the player chose (Pantheon.GameFiles.psm1 keeps it for every runspace), then the usual place.
    if ($env:PANTHEON_EELOG) { return $env:PANTHEON_EELOG }
    $inUse = [string][AppDomain]::CurrentDomain.GetData('Pantheon.GameFile.eelog')
    $real = Join-Path $env:LOCALAPPDATA 'Warframe\EE.log'
    $path = $(if ($inUse) { $inUse } else { $real })
    # (0.1.89) A test run (PANTHEON_TEST, set by tools\Test-Pantheon.ps1 and the scratch harnesses) never reads the
    # player's own log: tests use made-up data only.
    if ($env:PANTHEON_TEST -and [string]::Equals([IO.Path]::GetFullPath($path).TrimEnd('\'), [IO.Path]::GetFullPath($real), [StringComparison]::OrdinalIgnoreCase)) { throw 'test run reading the real EE.log' }
    return $path
}

function Read-PantheonEeLogText {
    # The whole log, read with shared access (the game holds it open). $null when missing or unreadable.
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try {
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try {
            if ($fs.Length -gt $script:EeMaxBytes) { return $null }
            $sr = New-Object System.IO.StreamReader($fs, $script:EeUtf8)
            return $sr.ReadToEnd()
        } finally { $fs.Dispose() }
    } catch { return $null }
}

function Read-PantheonEeBytes {
    # -Count bytes of a stream from -At (all of them: a read may give fewer at a time).
    param($Stream, [long]$At, [int]$Count)
    $buf = New-Object byte[] $Count
    [void]$Stream.Seek($At, [System.IO.SeekOrigin]::Begin)
    $got = 0
    while ($got -lt $Count) { $n = $Stream.Read($buf, $got, $Count - $got); if ($n -le 0) { throw 'the file ended early' }; $got += $n }
    return , $buf
}

# (2026-12-25, the reader's memory) The patterns of the other readers of a log beside $script:EeLineRx and EeTradeRx, in one
# place: the lines a reading keeps are told from them (Get-PantheonEeLinePicker).
$script:EeConquestRx = '(?m)^\s*!?(\d+\.\d+)\s+Script \[Info\]: ConquestSetup\.lua: Selected weapon buffs for player [^\r\n]*?\(seed:[^)\r\n]*\):\s*([A-Za-z ]*?)\s*$'
$script:EeConquestReach = 2000   # characters from a setup's first line within which its chain is looked for
$script:EeCheckpointRx = '(?m)^\s*!?(\d+\.\d+)[^\r\n]*?CommitInventoryCheckpointToDB\((\d+), *(\d+), *(\d+)\)'
$script:EeActRx = '(?m)^\s*!?(\d+\.\d+)[^\r\n]*?NotifyWorldStateChallengeCompleted for [^\r\n]*?/(Season[A-Za-z0-9_]+)(?![A-Za-z0-9_/])'   # (the key, not the folder Seasons before it)
$script:EeTauRx = '(?m)^\s*!?(\d+\.\d+)[^\r\n]*?(?:TauBattleMission\.lua: (?<tauinit>MasterInit)!|TauBattleMission\.lua: ModeState = (?<taustate>[A-Z_]+) \(TauMission\)|TauBattleMission\.lua: Objective started: (?<tauobj>/[A-Za-z0-9_/]+)|TauBattleMission\.lua: (?<taudone>Objective Complete)|TauBattleMission\.lua: NetVar FocusUpgradesRewarded set to (?<taufocus>\d+)|TauBattleMission\.lua: Added focus upgrade (?<tauupg>/Lotus/Upgrades/Tau/[A-Za-z0-9_]+) to |TauBattleMissionFinale, selected boss battle tag: (?<taufin>[A-Za-z0-9_]+)|(?<tauarenas>[A-Za-z]+)ArenaScript\.lua: New Arena State: +(?<tauarena>[A-Z0-9][A-Z0-9 ]*[A-Z0-9])|OnAgentCreated /Npc/(?<tauprime>[A-Za-z]+Prime)(?<tauprimek>TMW|Boss)Agent\d+)'
$script:EeJobRx = '(?m)^\s*!?(\d+\.\d+)[^\r\n]*?(?:Active jobId set to (?<jobid>/Lotus/Types/Gameplay/[A-Za-z0-9_/]+)|EidolonMissions\.lua - Starting job (?<jobname>[^\r\n]+?)\s*$|EidolonMissions\.lua -- (?<jobstage>/Lotus/Types/Gameplay/[A-Za-z0-9_/]+) Job primed|ENCMGR: Encounter (?<jobenc>/Lotus/Types/Gameplay/[A-Za-z0-9_/]*Dynamic[A-Za-z0-9_]*) started at [^\r\n]*parent hint|ENCMGR: PrimedMission status change on hint \S+ to status (?<jobst>ES_[A-Z_]+)|QualifiedForBountyBonus = (?<jobbonus>true|false)|SyndicateXP base for mission: (?<synd>\d+)|EndOfMatch\.lua: Mission (?<outcome>Succeeded|Failed|Aborted))'
$script:EePurchaseRx = '(?m)^\s*!?(\d+\.\d+)[^\r\n]*?(?:Conversation option selected: (?<conv>/Lotus/Language/[A-Za-z0-9_/]+|[A-Za-z][A-Za-z0-9 &,.\-]{0,79}(?=\s*$))|Created /Lotus/Interface/(?<vscreen>[A-Za-z]*Vendor)\.swf|ItemBrowsing\.lua: DBG: HudVis (?<vmark>\d+)|GenericVendor\.lua: DBG: HudVis (?<vgen>\d+)|PurchaseDialog\.lua: PopulateInfo->(?<pitem>/Lotus/[A-Za-z0-9_/]+)|Dialog::CreateOkCancel\(description=Purchase (?<pask>[^\r\n?]{1,80}?) for (?:(?<pcur>[^\r\n?]{1,40}?) x |(?<picon>[^ -~\r\n?]{1,3}))(?<pamt>[0-9,]{1,9})\?|description=/Lotus/Language/Menu/(?<pprog>PurchaseInProgress)|Dialog::CreateOkCancel\(description=Are you sure you want to give an? (?<gwhat>[^\r\n?]{1,80}?)(?: x (?<gnum>\d{1,5}))? for (?<gicon>[^ -~\r\n?]{1,3})(?<geach>[0-9,]{1,9})(?: each)? to |description=/Lotus/Language/Menu/(?<gdone>GiftSuccess)|Created /Lotus/Interface/(?<pdone>PurchaseCelebration|DialogWithCards|TreasureBoxReveal)\.swf|Resloader 0x[0-9A-Fa-f]+ \((?<vman>/Lotus/(?:Syndicates/[A-Za-z0-9_]+Manifest|Types/Game/VendorManifests/[A-Za-z0-9_/]+))\) starting|(?:EventVendor\.lua: Queuing new transmission: \w*\d|VoidTrader\.lua: Queuing new transmission: \w*?(?=Baro\s*$))(?<vwho>[A-Z][A-Za-z]{2,30})(?=\s*$))'
$script:EeTradeOutWords = @('The trade was successful', 'The trade failed', 'The trade was cancelled', 'The trade was canceled', 'accept this trade?')

# (2026-12-25, the reader's memory) Which lines of the log a reading keeps. A reading took the whole log as text: on a
# made-up 40 MB evening log 80 MB, kept between readings and made again, whole, at each of them, which was most of what
# the helper's memory grew by between collections. The readers use few of the lines, so the log's bytes are now read a
# piece at a time and only these lines become text (helper/PantheonLogLines.cs says which, and why leaving the others out
# changes nothing the readers find). The words are the ones each pattern needs on its line (Get-PantheonEeRules, which
# Get-PantheonEeMatches searches by) and the few the readers look for by themselves. $null, and the whole log is read as
# before, when the step cannot be compiled, a pattern has no word, a word is not plain text, or a match could read on
# over lines in a way the step does not allow for (Get-PantheonEeReach: only a quoted text may; a trade's question holds
# its lines together itself, see EeTradeRx).
$script:EePickLines = $true    # $false: every reading takes the whole log (the test suite compares the two)
$script:EeLinePicker = $null; $script:EeLinePickerWhy = ''; $script:EeLinePickerTried = $false
$script:EeLinePatterns = @()
# (2026-12-27, memory in play) Words that stand on many lines no pattern takes: the game loads something, or makes a screen.
# On the ship they were most of the lines with a word. Every pattern with one of them reads its own line only.
$script:EeCommonWords = @('Resloader 0x', 'Created /Lotus/Interface/')

function Get-PantheonEeLinePicker {
    if (-not $script:EePickLines) { return $null }
    if ($script:EeLinePickerTried) { return $script:EeLinePicker }
    $script:EeLinePickerTried = $true
    try {
        $patterns = @($script:EeLineRx, $script:EeTradeRx, $script:EeConquestRx, $script:EeCheckpointRx, $script:EeActRx, $script:EeTauRx, $script:EeJobRx, $script:EePurchaseRx)
        $words = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($p in $patterns) {
            $rules = Get-PantheonEeRules -Pattern $p
            if (-not $rules) { throw 'a pattern without words' }
            foreach ($w in $rules.words) { [void]$words.Add([string]$w) }
            if ($p -ceq $script:EeTradeRx) { continue }
            $reach = Get-PantheonEeReach -Pattern $p
            if (-not $reach) { throw 'a pattern whose reach is not known' }
            foreach ($x in @($reach.stops)) { if ($x -cne '"') { throw 'a pattern that reads on over lines' } }
        }
        # what the readers look for without a line pattern: the log's start and build, the login, the hubs' names, a trade's outcome, a setup's chain
        foreach ($w in @('Current time: ', 'Build Label: ', 'Logged in ', 'Cached mission name=', 'ConquestSetup.lua: Mission Chain:') + $script:EeTradeOutWords) { [void]$words.Add($w) }
        foreach ($w in $words) { if ($w -cnotmatch '^[\x20-\x7E]{3,}$') { throw 'a word that is not plain text' } }
        if (-not ('Pantheon.LogLines' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonLogLines.cs'), $script:EeUtf8)) -Language CSharp }
        # (the hold counts bytes, at most 4 for a character)
        $script:EeLinePicker = [Pantheon.LogLines]::new([string[]]@($words), 'Selected weapon buffs for player', [long](4 * $script:EeConquestReach + 4096), [string[]]$script:EeCommonWords)
        $script:EeLinePatterns = $patterns
    } catch { $script:EeLinePicker = $null; $script:EeLinePickerWhy = $_.Exception.Message }
    return $script:EeLinePicker
}

function Test-PantheonEeLogNothingNew {
    # (2026-12-27, memory in play) Whether the log has only grown by lines no reader uses since the reading -Kept tells of
    # (Update-PantheonEeLogRead): the session, its extract and everything told from them would come out the same. On the
    # ship the game writes all the time, and every half minute the whole reading was made again for it, over 100 MB
    # thrown away each time. Told by the line picker (PantheonLogLines.cs, Used). What the last reading kept is left as it
    # is, so the next one that finds something reads these lines again, as if this look had not been. $false whenever it
    # cannot tell, and once the last whole reading is ten minutes old (the session's own time of reading stays near).
    param($Settings, [string]$Path, $Kept, [long]$NowMs)
    $k = $script:EeLogKept
    if (-not $Kept -or -not $k -or -not $k['lines'] -or $k.path -cne $Path -or $k.version -ne $script:EeParserVersion) { return $false }
    if ($Kept.root -cne [string]$Settings.DataRoot -or $Kept.bytes -ne $k.bytes -or $NowMs -lt $Kept.at -or ($NowMs - $Kept.at) -gt 600000 -or -not [IO.File]::Exists($Kept.file)) { return $false }
    $picker = Get-PantheonEeLinePicker
    if (-not $picker) { return $false }
    try {
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try {
            $len = $fs.Length
            if ($len -lt $k.bytes -or $len -gt $script:EeMaxBytes) { return $false }
            if ([Convert]::ToBase64String((Read-PantheonEeBytes -Stream $fs -At 0 -Count $k.head.Length)) -cne [Convert]::ToBase64String($k.head)) { return $false }
            if ([Convert]::ToBase64String((Read-PantheonEeBytes -Stream $fs -At ($k.bytes - $k.tail.Length) -Count $k.tail.Length)) -cne [Convert]::ToBase64String($k.tail)) { return $false }
            $r = $picker.Read($fs, [long]$k.bytes, $len, $k.lines)
            if ($r.Used -ne 0) { return $false }
            # (a line of the common words alone: used when any pattern takes it)
            foreach ($l in $r.Maybe) { foreach ($p in $script:EeLinePatterns) { if ([regex]::IsMatch($l, $p)) { return $false } } }
            # the count of the line kinds goes this far all the same (Update-PantheonEeLineKindsNow)
            $tl = [int][Math]::Min(4096, $r.Bytes)
            $script:EeKindsTo = @{ of = [long]$k.bytes; bytes = [long]$r.Bytes; tail = (Read-PantheonEeBytes -Stream $fs -At ($r.Bytes - $tl) -Count $tl) }
            $script:EeLogBytes = [long]$len
            return $true
        } finally { $fs.Dispose() }
    } catch { return $false }   # the reading itself tells of a log it cannot read
}

function Test-PantheonEeLinesEnough {
    # Whether the reading just made of picked lines searched only for patterns the picker knows. $false when a reader
    # used another (a pattern added and not listed in Get-PantheonEeLinePicker): the lines are then picked no more in
    # this runspace, and the log is read again whole.
    $scan = $script:EeLogScan
    if (-not $scan -or -not $script:EeLogKept -or -not $script:EeLogKept['lines']) { return $true }
    foreach ($p in @($scan.found.Keys)) {
        if ($script:EeLinePatterns -ccontains $p) { continue }
        $script:EeLinePicker = $null; $script:EeLinePickerWhy = 'a pattern not listed'
        $script:EeLogKept = $null; $script:EeLogScan = $null; $script:EeParseKept = $null
        return $false
    }
    return $true
}

function Read-PantheonEeLogTextKept {
    # (2026-12-18, incremental reading) EE.log as Read-PantheonEeLogText gives it, the same text, reading from the file
    # only what was added since the last reading of the same log (see $script:EeLogKept). The searches of the text it
    # gives keep what they found before (Get-PantheonEeMatches). $null when missing or unreadable.
    # (2026-12-25) -Lines: only the lines the readers use (Get-PantheonEeLinePicker), as the readings for the session
    # records take it; the whole text when they cannot be picked. A text kept one way is never gone on from the other way.
    param([string]$Path, [switch]$Lines)
    $picker = $(if ($Lines) { Get-PantheonEeLinePicker } else { $null })
    $k = $script:EeLogKept; $script:EeLogKept = $null
    if ($k -and [bool]$k['lines'] -ne [bool]$picker) { $k = $null }
    $prev = $script:EeLogScan; $script:EeLogScan = $null
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $text = $null; $same = $false; $keep = $null
    try {
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try {
            $len = $fs.Length
            if ($len -gt $script:EeMaxBytes) { return $null }
            if ($k -and $k.path -ceq $Path -and $k.version -eq $script:EeParserVersion -and $k.bytes -gt 0 -and $len -ge $k.bytes) {
                $same = ([Convert]::ToBase64String((Read-PantheonEeBytes -Stream $fs -At 0 -Count $k.head.Length)) -ceq [Convert]::ToBase64String($k.head)) -and
                    ([Convert]::ToBase64String((Read-PantheonEeBytes -Stream $fs -At ($k.bytes - $k.tail.Length) -Count $k.tail.Length)) -ceq [Convert]::ToBase64String($k.tail))
            }
            $picked = $null
            if ($same -and $picker) {
                # only the lines picked from what was added, put after those kept
                $r = $picker.Read($fs, [long]$k.bytes, $len, $k.lines)
                $text = [string]::Concat($(if ($k.text.Length -eq $k.cut) { $k.text } else { $k.text.Substring(0, $k.cut) }), $r.Text)
                $tl = [int][Math]::Min(4096, $r.Bytes)
                $keep = @{ bytes = [long]$r.Bytes; head = $k.head; lines = $r.Next; tail = $(if ($r.Bytes -eq $k.bytes) { $k.tail } else { Read-PantheonEeBytes -Stream $fs -At ($r.Bytes - $tl) -Count $tl }) }
                $script:EeLogStats.part++; $picked = $r
            } elseif ($picker -and -not $same) {
                # the first bytes tell UTF-8, with its mark or without, as below; another mark: the whole log, below
                $h = Read-PantheonEeBytes -Stream $fs -At 0 -Count ([int][Math]::Min(4, $len))
                $off = $(if ($h.Length -ge 3 -and $h[0] -eq 0xEF -and $h[1] -eq 0xBB -and $h[2] -eq 0xBF) { 3 } else { 0 })
                $marked = ($h.Length -ge 2 -and (($h[0] -eq 0xFE -and $h[1] -eq 0xFF) -or ($h[0] -eq 0xFF -and $h[1] -eq 0xFE))) -or ($h.Length -ge 4 -and $h[0] -eq 0 -and $h[1] -eq 0 -and $h[2] -eq 0xFE -and $h[3] -eq 0xFF)
                if (-not $marked) {
                    $r = $picker.Read($fs, [long]$off, $len, $null)
                    $text = $r.Text
                    if ($r.Bytes -gt $off) {
                        $hl = [int][Math]::Min(4096, $r.Bytes)
                        $keep = @{ bytes = [long]$r.Bytes; head = (Read-PantheonEeBytes -Stream $fs -At 0 -Count $hl); lines = $r.Next; tail = (Read-PantheonEeBytes -Stream $fs -At ($r.Bytes - $hl) -Count $hl) }
                    }
                    $script:EeLogStats.full++; $picked = $r
                }
            }
            if ($picked) {
            } elseif ($same) {
                $more = Read-PantheonEeBytes -Stream $fs -At $k.bytes -Count ([int]($len - $k.bytes))
                $rest = $script:EeUtf8.GetString($more)   # it begins after a line feed: on a character's first byte
                # (2026-12-18, helper memory) Joined straight into the one new text: a StringBuilder the log's size and then
                # its copy made two (a 54 MB made-up log: 110 MB each, at every reading). The same characters.
                # (2026-12-18, the session-records rework) The text kept usually ends at a line's end: then it is joined as it
                # is, with no copy of its whole lines first; when a line was still being written, that part goes first.
                $text = $(if ($k.text.Length -eq $k.cut) { [string]::Concat($k.text, $rest) } else { [string]::Concat($k.text.Substring(0, $k.cut), $rest) })
                $lastLf = [array]::LastIndexOf($more, [byte]10)
                $bytes = $(if ($lastLf -ge 0) { $k.bytes + $lastLf + 1 } else { $k.bytes })
                $keep = @{ bytes = $bytes; head = $k.head; tail = $(if ($bytes -eq $k.bytes) { $k.tail } else { Read-PantheonEeBytes -Stream $fs -At ($bytes - [Math]::Min(4096, $bytes)) -Count ([int][Math]::Min(4096, $bytes)) }) }
                $script:EeLogStats.part++
            } else {
                $all = Read-PantheonEeBytes -Stream $fs -At 0 -Count ([int]$len)
                # (2026-12-18, the session-records rework) A log with no byte order mark, or UTF-8's, is decoded in one
                # step: the text read as Read-PantheonEeLogText's reader reads it (that reader detects the marks), without
                # its buffer of the same size again. Another mark: that reader, as before. So is a log that ends inside a
                # character (read while the game wrote it): that reader never finishes its last character, and leaves
                # those bytes out; told by counting the characters both ways.
                $utf8 = $true; $text = $null; $off = 0
                if ($all.Length -ge 3 -and $all[0] -eq 0xEF -and $all[1] -eq 0xBB -and $all[2] -eq 0xBF) { $off = 3 }
                elseif ($all.Length -ge 2 -and (($all[0] -eq 0xFE -and $all[1] -eq 0xFF) -or ($all[0] -eq 0xFF -and $all[1] -eq 0xFE))) { $utf8 = $false }
                elseif ($all.Length -ge 4 -and $all[0] -eq 0 -and $all[1] -eq 0 -and $all[2] -eq 0xFE -and $all[3] -eq 0xFF) { $utf8 = $false }
                if ($utf8 -and $script:EeUtf8.GetDecoder().GetCharCount($all, $off, $all.Length - $off, $false) -eq $script:EeUtf8.GetCharCount($all, $off, $all.Length - $off)) {
                    $text = $script:EeUtf8.GetString($all, $off, $all.Length - $off)
                }
                if ($null -eq $text) {
                    $sr = New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $all)), $script:EeUtf8)   # as Read-PantheonEeLogText reads it
                    $text = $sr.ReadToEnd()
                    $utf8 = ($sr.CurrentEncoding.CodePage -eq 65001)
                }
                # Kept only for UTF-8 (a log in another encoding, by its byte order mark, is read whole each time).
                if ($utf8) {
                    $bytes = [array]::LastIndexOf($all, [byte]10) + 1
                    if ($bytes -gt 0) {
                        $hl = [int][Math]::Min(4096, $bytes); $head = New-Object byte[] $hl; [array]::Copy($all, 0, $head, 0, $hl)
                        $tail = New-Object byte[] $hl; [array]::Copy($all, $bytes - $hl, $tail, 0, $hl)
                        $keep = @{ bytes = [long]$bytes; head = $head; tail = $tail }
                    }
                }
                $script:EeLogStats.full++
            }
        } finally { $fs.Dispose() }
        $script:EeLogBytes = [long]$len
    } catch { return $null }
    $cut = $text.LastIndexOf([char]"`n") + 1
    if ($keep) { $keep.path = $Path; $keep.text = $text; $keep.cut = $cut; $keep.version = $script:EeParserVersion; $script:EeLogKept = $keep }
    $base = $null
    if ($same -and $prev -and [object]::ReferenceEquals($prev.text, $k.text) -and [int]$prev.settled -eq [int]$k.cut) { $base = @{ settled = $prev.settled; lines = $prev.lines; matches = $prev.matches; evidence = $prev.evidence; hubs = $(if ($prev.ContainsKey('hubs')) { $prev.hubs } else { $null }) } }
    $script:EeLogScanId++
    $script:EeLogScan = @{ text = $text; settled = $cut; lines = @{}; matches = @{}; base = $base; id = $script:EeLogScanId; baseId = $(if ($base) { $prev.id } else { 0 }); resumed = @{}; evidence = $null; hubs = $null
        found = [System.Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal) }
    return $text
}

# (2026-12-23, the reader's tail, step 2) Each hub's name and planet as the log names them first ("Cached mission
# name=Elder Rustgarden (FORNAX) (FornaxJunkyardHub2)"): name -> @(name, planet). Before, the whole text was searched
# at every reading. On the text as the log was last read (Read-PantheonEeLogTextKept), the names found on the whole
# lines of the reading before are kept (EeLogScan.hubs) and only the text from where those lines ended is searched:
# a match lies on one line (no step of the pattern takes in a line feed; "$" is a line's end), so the matches on those
# lines are what they were, and the first name of each hub stays the first. Another text, or -EveryLine: the whole
# text, as before. With the test suite's table (Pantheon.EeLog.BothWays) the whole text is searched too and compared.
$script:EeHubNameRx = [regex]::new('Cached mission name=(.+?) \(([^)\r\n]+)\) \(([A-Za-z][A-Za-z0-9_]*)\)\r?$', 'Multiline')
function Get-PantheonEeLogPlaceNames {
    param([string]$Text, [switch]$EveryLine)
    $names = @{}
    if (-not $Text) { return $names }
    $log = $script:EeLogScan
    $onScan = (-not $EveryLine) -and $log -and [object]::ReferenceEquals($Text, $log.text)
    $from = 0; $kept = $null
    if ($onScan) {
        $was = $(if ($log.base -and $log.base.ContainsKey('hubs')) { $log.base.hubs } else { $null })
        if ($was -and [int]$was.upTo -eq [int]$log.base.settled -and [int]$was.upTo -le $Text.Length) {
            $from = [int]$was.upTo
            foreach ($k in $was.names.Keys) { $names[$k] = $was.names[$k] }
        }
        $kept = @{ upTo = [int]$log.settled; names = @{} }
        foreach ($k in $names.Keys) { $kept.names[$k] = $names[$k] }
    }
    foreach ($pm in $script:EeHubNameRx.Matches($Text, $from)) {
        $k = $pm.Groups[3].Value
        if ($names.ContainsKey($k)) { continue }
        $v = @($pm.Groups[1].Value.Trim(), $pm.Groups[2].Value.Trim())
        $names[$k] = $v
        if ($kept -and $pm.Index -lt $kept.upTo) { $kept.names[$k] = $v }
    }
    if ($onScan) {
        $log['hubs'] = $kept
        $both = $(if ($from -gt 0) { [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays') } else { $null })
        if ($both) {
            $whole = @{}
            foreach ($pm in $script:EeHubNameRx.Matches($Text)) { $k = $pm.Groups[3].Value; if (-not $whole.ContainsKey($k)) { $whole[$k] = @($pm.Groups[1].Value.Trim(), $pm.Groups[2].Value.Trim()) } }
            $what = $null
            if ($whole.Count -ne $names.Count) { $what = "$($names.Count) hub names kept and searched on, $($whole.Count) from the whole text" }
            else { foreach ($k in $whole.Keys) { if (-not $names.ContainsKey($k) -or ((@($names[$k]) -join "`n") -cne (@($whole[$k]) -join "`n"))) { $what = "the hub name '$k' is not the same kept and searched on as from the whole text"; break } } }
            Add-PantheonEeBothWaysNote -Store $both -What $what
        }
    }
    return $names
}

function Add-PantheonEeBothWaysNote {
    # (2026-12-23) For the test suite: one comparison of something kept with the same made whole, noted in the table
    # as Compare-PantheonEeBothWays notes its own (-What: the difference, or empty when the two are the same).
    param($Store, [string]$What)
    [System.Threading.Monitor]::Enter($Store)
    try {
        $Store['compared'] = [int]$Store['compared'] + 1
        if ($What) { [void]$Store['different'].Add($What) }
    } finally { [System.Threading.Monitor]::Exit($Store) }
}

function Get-PantheonEeLogReadStats {
    # (2026-12-18) For the test suite: how the log was read so far in this runspace (see $script:EeLogStats). -Reset
    # also forgets the log kept.
    param([switch]$Reset)
    if ($Reset) { $script:EeLogKept = $null; $script:EeLastRead = $null; $script:EeLogScan = $null; $script:EeParseKept = $null; $script:EeParseStats.resumed = 0; $script:EeParseStats.whole = 0; foreach ($n in @($script:EeLogStats.Keys)) { $script:EeLogStats[$n] = 0 } }
    # (2026-12-18, step 2) resumed: parses that went on from the last reading's; whole: parses that had one kept and read
    # it all (why: the last reason, or why no state could be kept)
    return [pscustomobject]@{ full = $script:EeLogStats.full; part = $script:EeLogStats.part; kept = $script:EeLogStats.kept; missed = $script:EeLogStats.missed; again = $script:EeLogStats.again; kindsKept = $script:EeLogStats.kindsKept; kindsRead = $script:EeLogStats.kindsRead
        resumed = $script:EeParseStats.resumed; whole = $script:EeParseStats.whole; last = $script:EeParseLast; why = $script:EeParseWhy }
}

function ConvertFrom-PantheonEeTradeItems {
    # "Name", "Name x N", "Platinum x N", "Credits x N" lines -> @{ items = @(@{ name; count; rank }); platinum; credits }
    # The game writes one item a line, a stack as "Name x N", and a non-stacking item once a line for each copy
    # (format confirmed by WFHelper's tests from real logs and QuantFrame's parser, read 2026-12-07; planning note
    # 38). Copies of one item are added up. A mod's or arcane's rank comes in brackets after its name; any number
    # in the brackets is taken as the rank (the exact wording is not confirmed on the owner's log [?]); brackets
    # without a number (a fish's size, an Ayatan's state) stay part of the name. Platform glyphs (the game's
    # private-use characters, or their latin-1 form when read as bytes) are dropped, and a line of only glyphs is
    # no item.
    param([string]$Block)
    $items = [System.Collections.ArrayList]::new()
    $byKey = @{}
    $plat = [long]0; $credits = [long]0
    foreach ($raw in ($Block -split "`r?`n")) {
        $line = ($raw -replace '^\s*!?\d+\.\d+\s+\S+\s+\[\w+\]:\s*', '')
        $line = ($line -replace '[\uE000-\uF8FF]', '' -replace '\u00EE[\u0080-\u00BF][\u0080-\u00BF]', '').Trim().TrimEnd(',').Trim()
        if (-not $line -or $line -match '^:$') { continue }
        $name = $line; $count = [long]1; $rank = $null
        # (2026-12-18) A companion imprint is written "Imprint of <the pet's name>" (QuantFrame's trade reader, read
        # 2026-12-18; never on the owner's log [?]): one item each, named "Companion imprint", the pet's name kept
        # apart (`of`) and read as written, no count or rank taken from it.
        if ($line -match '^(?i)imprint of\s+(?<pet>.+)$') {
            $item = [ordered]@{ name = 'Companion imprint'; count = [long]1; of = $Matches['pet'].Trim() }
            [void]$items.Add($item); continue
        }
        $m = [regex]::Match($line, '^(.*?)\s*[xX]\s*(\d+)$')
        if ($m.Success -and $m.Groups[1].Value.Trim()) { $name = $m.Groups[1].Value.Trim(); $count = [long]$m.Groups[2].Value }
        $r = [regex]::Match($name, '^(.*\S)\s*\(\D*?(\d+)\D*?\)$')
        if ($r.Success) { $name = $r.Groups[1].Value.Trim(); $rank = [int]$r.Groups[2].Value }
        if ($name -match '^(?i)platinum$') { $plat += $count; continue }
        if ($name -match '^(?i)credits$') { $credits += $count; continue }
        $key = $name.ToLowerInvariant() + '|' + $rank
        if ($byKey.ContainsKey($key)) { $byKey[$key].count += $count; continue }
        $item = [ordered]@{ name = $name; count = $count }
        if ($null -ne $rank) { $item.rank = $rank }
        $byKey[$key] = $item
        [void]$items.Add($item)
    }
    return [pscustomobject]@{ items = @($items); platinum = $plat; credits = $credits }
}

# (s59) Player trades in a stretch of the log (the whole log, or the lines Heimdall keeps while following it): when,
# the outcome, the items and platinum or credits given and got, and who with (`with`, the name the game shows; owner
# 2026-12-12: "what did it contain and who was it with?"). The name stays in the session file on this PC: the
# evidence extract keeps no trade lines, and nothing with a name is ever shipped.
# (2026-12-23) A trade's question: its time's line, then lines that are not log lines up to ", leftItem=". The lists
# stop at a line that starts as a log line does ("<time> <Word> [<Level>]:"), so a question that never ends that way
# costs its own lines, not the rest of the log.
$script:EeTradeRx = '(?ms)^\s*!?(\d+\.\d+)[^\r\n]*?Dialog::CreateOkCancel\(description=Are you sure you want to accept this trade\?\s*You are offering:?((?:(?![\r]?[\n]\s*!?\d+\.\d+ [A-Za-z]+ \[[A-Za-z]+\]:).)*?)and will receive from (?<who>[^\r\n]*?) the following:?((?:(?![\r]?[\n]\s*!?\d+\.\d+ [A-Za-z]+ \[[A-Za-z]+\]:).)*?),\s*(?:title=[^\r\n,]*?\s*)?leftItem='
function ConvertFrom-PantheonEeTrades {
    param([string]$Text, [long]$StartMs, [switch]$EveryLine)
    $at = { param([string]$secs) return ($StartMs + [long][Math]::Round([double]::Parse($secs, [Globalization.CultureInfo]::InvariantCulture) * 1000)) }
    $trades = [System.Collections.ArrayList]::new()
    # (2026-12-23) The two lists are read up to the next log line ("<time> <Word> [<Level>]:"), never past it: a question
    # without "and will receive from" (cut off, or written some other way) went on to the end of the text, at every
    # reading (seconds and GBs made on a 43 MB log), or was joined with the next trade's end and its lists.
    $tradeRx = $script:EeTradeRx
    # (2026-12-23) The outcome: the first line after the question that holds the time and one of these. Tried only on
    # the lines a plain search finds them on, in order (this pattern tried on every line, to the end of a 38 M character
    # log, took 15 s for a trade with no outcome and no question after it); only its two groups are read.
    $outRx = [regex]'(?m)\G^\s*!?(\d+\.\d+)[^\r\n]*?(The trade was successful|The trade failed|The trade was cancell?ed|accept this trade\?)'
    $outWords = $script:EeTradeOutWords
    $lineOf = {
        # where the first line at or after $at that holds $w starts (-1: none)
        param([string]$w, [int]$at)
        $q = $Text.IndexOf($w, $at, [StringComparison]::Ordinal)
        while ($q -ge 0) {
            $ls = $(if ($q -eq 0) { 0 } else { $Text.LastIndexOf([char]10, $q - 1) + 1 })
            if ($ls -ge $at) { return $ls }
            $q = $Text.IndexOf($w, $q + 1, [StringComparison]::Ordinal)
        }
        return -1
    }
    $findOutcome = {
        param([int]$from)
        $at = @{}; foreach ($w in $outWords) { $at[$w] = & $lineOf $w $from }
        while ($true) {
            $ls = -1; foreach ($v in $at.Values) { if ($v -ge 0 -and ($ls -lt 0 -or $v -lt $ls)) { $ls = $v } }
            if ($ls -lt 0) { return $null }
            $m = $outRx.Match($Text, $ls); if ($m.Success) { return $m }
            $nl = $Text.IndexOf([char]10, $ls); if ($nl -lt 0) { return $null }
            foreach ($w in @($at.Keys)) { if ($at[$w] -eq $ls) { $at[$w] = & $lineOf $w ($nl + 1) } }
        }
    }
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $tradeRx -EveryLine:$EveryLine)) {
        $gave = ConvertFrom-PantheonEeTradeItems -Block $m.Groups[2].Value
        $got = ConvertFrom-PantheonEeTradeItems -Block $m.Groups[3].Value
        $outcome = 'open'; $doneAt = $null
        $next = & $findOutcome ($m.Index + $m.Length)
        if ($next -and $next.Success -and $next.Groups[2].Value -ne 'accept this trade?') {
            $outcome = $(if ($next.Groups[2].Value -eq 'The trade was successful') { 'done' } elseif ($next.Groups[2].Value -match 'cancel') { 'cancelled' } else { 'failed' })
            $doneAt = $StartMs + [long][Math]::Round([double]::Parse($next.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)
        }
        $who = ($m.Groups['who'].Value -replace '[\uE000-\uF8FF]', '' -replace '\u00EE[\u0080-\u00BF][\u0080-\u00BF]', '').Trim()
        [void]$trades.Add([ordered]@{ at = ($StartMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)); doneAt = $doneAt; outcome = $outcome; with = $(if ($who) { $who } else { $null }); gave = @($gave.items); got = @($got.items); platinumGave = $gave.platinum; platinumGot = $got.platinum; creditsGave = $gave.credits; creditsGot = $got.credits })
    }
    return @($trades)
}

# (s59) Purchases from vendors in a stretch of the log (see below).
function ConvertFrom-PantheonEePurchases {
    param([string]$Text, [long]$StartMs, [switch]$EveryLine)
    $at = { param([string]$secs) return ($StartMs + [long][Math]::Round([double]::Parse($secs, [Globalization.CultureInfo]::InvariantCulture) * 1000)) }
    # (s59) Purchases from vendors. Two purchase windows are seen (2026-12-09):
    #  - the shop window names the store item ("ThemedDetailedPurchaseDialog.lua: PopulateInfo-><store item>"); the
    #    count and the price are not in the log (the price is looked up in the shop table);
    #  - a plain question names the item, the price and its currency ("Dialog::CreateOkCancel(description=Purchase <item>
    #    for <currency> x <amount>?", as Eleanor's Coda weapons): kept as name, priceCurrency, priceAmount.
    #    (2026-12-25) Or the currency is an icon right before the amount ("Purchase additional appearance config slot for
    #    this item for <icon>20?", seen 2026-12-21 and 24). The icon is a private-use character and another one in each
    #    log, so it names no currency: priceCurrency stays null, but for config slots, which the game sells for platinum.
    # Either is confirmed ("PurchaseInProgress") and followed by the game's purchased screen, or for packs by their card
    # reveals (DialogWithCards), one screen a pack (checked against the packs bought, 2026-12-09, and Loid's arcane packs bought 10 at a time: one confirmation, 10 screens, 2026-12-10): outcome 'done', and
    # `count` is the number of card screens (1 otherwise). (parser 28) Baro's sealed box (Void Surplus) shows TreasureBoxReveal.
    # Confirmed but never followed by it (the next window opened,
    # or the log ended): 'unconfirmed' (a failed purchase is not seen in the log yet [?]). A window closed without
    # confirming is no purchase. The vendor (`via`) is whichever came last before it: a conversation option (a game
    # path, as /Lotus/Language/CircleOfHell/BrowseCosmetics, or the option's own words, as the Tau vendors write them:
    # "Trade for Fornax Alliance Portau Cards", parser 15) or a shop's list loading (/Lotus/Syndicates/<X>Manifest).
    # (parser 35, 2026-12-27) A gift: the question names the item, how many and the price of one, "GiftSuccess" that it was
    # sent. Gifts are sold for platinum only. Kept with gift = $true; whom it went to is not kept.
    $purchases = [System.Collections.ArrayList]::new()
    $gift = $null
    $pRx = $script:EePurchaseRx
    # (2026-12-25) `vendor` is who spoke as the shop opened, for shops whose option names nobody (Kaya's
    # "OstronCrafting/Crafting_Favors", Hunhow's "JS2MHunhowShop"); $null when the log does not say.
    $conv = $null; $screen = $null; $open = $null; $cards = $null; $vendor = $null
    # (parser 32, 2026-12-26: an Omni Forma Bundle bought in the Market was kept as Nightwave's) In the Market no shop's list
    # names the shop, unless the shop's own window opens within 2 s of it.
    $market = $false; $list = $null; $listAt = [long]0
    $close = { param($o, [string]$How) $o.outcome = $How; [void]$purchases.Add($o) }
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $pRx -EveryLine:$EveryLine)) {
        $pt = $StartMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)   # (& $at, inline: a call a line is about 30 KB made)
        # (s59, parser 15) Another vendor talked to (a conversation option): a purchase window left without confirming was closed without buying (it
        # must not take the next vendor's confirmation, seen 2026-12-09 at the Tau vendors).
        if ($m.Groups['conv'].Success) { $conv = [string]$m.Groups['conv'].Value; $vendor = $null; $cards = $null; if ($open -and -not $open.confirmedAt) { $open = $null }; continue }
        if ($m.Groups['vmark'].Success) {
            $market = [int]$m.Groups['vmark'].Value -ge 2
            if ($market) { $conv = $null; $vendor = $null; $screen = $null }
            continue
        }
        if ($m.Groups['vgen'].Success) { if ([int]$m.Groups['vgen'].Value -ge 1 -and $list -and ($pt - $listAt) -le 2000) { $conv = $list; $market = $false }; continue }
        if ($m.Groups['vman'].Success) { $list = [string]$m.Groups['vman'].Value; $listAt = $pt; if (-not $market) { $conv = $list }; $cards = $null; continue }   # a shop list also loads in the background (Nightwave's RadioLegionVendorScreenLauncher whenever the market opens): it closes no window
        if ($m.Groups['vwho'].Success) { $vendor = [string]$m.Groups['vwho'].Value; if ($open -and -not $open.confirmedAt) { $open.vendor = $vendor }; continue }
        if ($m.Groups['vscreen'].Success) { $screen = [string]$m.Groups['vscreen'].Value; continue }
        # (2026-12-27) The Market's window for a ware with a blueprint names both within some ms, the ware first
        # (a Gravimag given as a gift: the game's question named the ware): the blueprint's line opens no window of its own.
        # (No new parser version: a session read again would put such a purchase into the event log a second time.)
        if ($m.Groups['pitem'].Success -and $open -and $open.item -and -not $open.confirmedAt -and ($pt - $open.at) -le 100 -and $m.Groups['pitem'].Value -match '/Recipes/\w+(?:/\w+)*Blueprint$') { continue }
        if ($m.Groups['pitem'].Success -or $m.Groups['pask'].Success) {
            $cards = $null
            if ($open -and $open.confirmedAt) { & $close $open 'unconfirmed' }
            $open = [ordered]@{ at = $pt; item = $null; name = $null; priceCurrency = $null; priceAmount = $null; count = 1; via = $conv; vendor = $vendor; screen = $screen; confirmedAt = $null; outcome = $null }
            if ($m.Groups['pitem'].Success) { $open.item = [string]$m.Groups['pitem'].Value }
            else { $open.name = $m.Groups['pask'].Value.Trim(); $open.priceCurrency = $(if ($m.Groups['pcur'].Success) { $m.Groups['pcur'].Value.Trim() } elseif ($open.name -match ' config slot ') { 'Platinum' } else { $null }); $open.priceAmount = [long]($m.Groups['pamt'].Value -replace ',', '') }
            continue
        }
        if ($m.Groups['gwhat'].Success) {
            $gift = [ordered]@{ at = $pt; item = $null; name = $m.Groups['gwhat'].Value.Trim(); priceCurrency = 'Platinum'; priceAmount = [long]($m.Groups['geach'].Value -replace ',', ''); count = $(if ($m.Groups['gnum'].Success) { [Math]::Max(1, [int]$m.Groups['gnum'].Value) } else { 1 }); via = $null; vendor = $null; screen = $null; confirmedAt = $pt; outcome = $null; gift = $true }
            continue
        }
        if ($m.Groups['gdone'].Success) { if ($gift) { $gift.at = $pt; & $close $gift 'done'; $gift = $null }; continue }
        if ($m.Groups['pprog'].Success) { if ($open -and -not $open.confirmedAt) { $open.confirmedAt = $pt }; continue }
        if ($m.Groups['pdone'].Success) {
            if ($open -and $open.confirmedAt) {
                $open.at = $pt; & $close $open 'done'
                $cards = $(if ($m.Groups['pdone'].Value -eq 'DialogWithCards') { $open } else { $null }); $open = $null
            }
            elseif ($cards -and $m.Groups['pdone'].Value -eq 'DialogWithCards') { $cards.count = [int]$cards.count + 1 }
        }
    }
    if ($open -and $open.confirmedAt) { & $close $open 'unconfirmed' }
    return @($purchases)
}

function ConvertFrom-PantheonEeLog {
    # Parses a whole EE.log into one session record. Returns $null when the log has no start time yet.
    # -EveryLine: every pattern is tried on every line, as before 2026-12-15 (see Get-PantheonEeMatches). The record
    # is the same; it only takes far longer. For the test suite's comparison of the two ways.
    param([string]$Text, [switch]$EveryLine)
    if (-not $Text) { return $null }
    $start = ([regex]::new('Current time: [^\[\r\n]*\[UTC: ([A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\]')).Match($Text)
    if (-not $start.Success) { return $null }
    $utc = [DateTime]::ParseExact(($start.Groups[1].Value -replace '\s+', ' '), 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal')
    $startMs = ([DateTimeOffset]$utc).ToUnixTimeMilliseconds()
    $at = { param([string]$secs) return ($startMs + [long][Math]::Round([double]::Parse($secs, [Globalization.CultureInfo]::InvariantCulture) * 1000)) }

    $build = $null; $b = ([regex]::new('Build Label: (\S+)')).Match($Text); if ($b.Success) { $build = $b.Groups[1].Value }
    $who = $null; $w = ([regex]::new('(?m)^\s*!?\d+\.\d+ Sys \[Info\]: Logged in (\S+)\s*$')).Match($Text); if ($w.Success) { $who = $w.Groups[1].Value }

    # Activity timeline: every level the game loads starts a new activity (orbiter, hub, dojo, Railjack, open
    # world, Duviri, quest, mission). Identity lines written just before a load ("Mission name: X (Planet)",
    # "Host loading {...name...}") belong to the next activity; lines just after ("for mission MT_X with
    # location N", "HMSG_JOIN location=H", mission state, screens used) belong to the current one.
    $refreshes = [System.Collections.ArrayList]::new()
    $activities = [System.Collections.ArrayList]::new()
    $cur = $null
    $pending = @{ name = $null; planet = $null; node = $null; info = $null; sp = @(); mode = $null; alertNode = $false; side = $null; quest = $null; joined = $false; hosted = $false }
    $lastT = $startMs
    $squadNow = 1
    $nextSpawn = $null; $lastAgent = $null   # (parser 20) the wave script's last queued name; the creature made last
    $lastBoost = $null; $arbitration = $null   # (s58, plan 40 phase 4) the Arbitration's bonus gear, the latest written
    $awaiting = $null; $awaitingUntil = [long]0   # the mission whose end-of-mission results may still come
    # (parser 21) For a drive, which begins in a hub: the mission level the stay loaded last (the drive's road), a
    # squad member's settings that wait for the drive's own line, the drive the player is on, and every drive of the log.
    $road = $null; $held = $null; $drive = $null; $lastLoad = $null
    $drives = [System.Collections.ArrayList]::new()
    $noPick = @{ side = $null; alertNode = $false; hosted = $false }
    # (s59) Each hub's name and planet as the game names them anywhere in this log ("Cached mission name=Elder
    # Rustgarden (FORNAX) (FornaxJunkyardHub2)"), for a hub reached by a Ringway ride, which names nothing.
    $placeNames = Get-PantheonEeLogPlaceNames -Text $Text -EveryLine:$EveryLine
    foreach ($k in $script:EeHubNames.Keys) { if (-not $placeNames.ContainsKey($k)) { $placeNames[$k] = $script:EeHubNames[$k] } }   # the log's own name first
    $rx = $script:EeLineRx
    $close = {
        param($a, [long]$t)
        if (-not $a) { return }
        if ($a.missionStartedAt) { $a.inMissionMs += ($t - $a.missionStartedAt); $a.missionStartedAt = $null }
        $a.endedAt = $t; $a.durationMs = $t - $a.startedAt
    }
    # A place's settings block (and what was pending from the lines before it) into its fields. Used when the place
    # starts, and (s58) when a squad member's "Client loaded" settings come after the level has loaded.
    $applyInfo = {
        param($c, $info, $pend)
        if ($info) {
            if ($info.Contains('missionType')) { $c.missionType = [string]$info['missionType'] }
            if ($info.Contains('faction')) { $c.faction = [string]$info['faction'] }
            if ($info.Contains('gameRules')) { $c.gameRules = [string]$info['gameRules'] }
            if ($info.Contains('minEnemyLevel')) { $c.minEnemyLevel = $info['minEnemyLevel'] }
            if ($info.Contains('maxEnemyLevel')) { $c.maxEnemyLevel = $info['maxEnemyLevel'] }
            if ($info.Contains('tier')) { $c.tier = $info['tier'] }
            # Missions don't write a faction (hubs do); the enemy spec names it (e.g. ForestGrineerSquadOne).
            if (-not $c.faction) {
                # (2026-12-18) A loop, not two cmdlets in a pipeline; the culture read in place of Get-Culture's.
                $specParts = [System.Collections.ArrayList]::new()
                foreach ($sk in @('enemySpec', 'extraEnemySpec', 'vipAgent')) { if ($info.Contains($sk)) { [void]$specParts.Add([string]$info[$sk]) } }
                $spec = $specParts.ToArray() -join ' '
                $fm = [regex]::Match($spec, '(?i)(Grineer|Corpus|Infested|Corrupted|Orokin|Sentient|Narmer|Murmur|Scaldra|Techrot|Anarch)')
                if ($fm.Success) { $c.faction = [Globalization.CultureInfo]::CurrentCulture.TextInfo.ToTitleCase($fm.Groups[1].Value.ToLowerInvariant()) }
            }
            # (parser 26) A Crossfire: one of the two kinds of enemy is Grineer, the other Corpus (no line has the word).
            if ($info.Contains('enemySpec') -and $info.Contains('extraEnemySpec')) {
                $two = "$($info['enemySpec']) | $($info['extraEnemySpec'])"
                if ($two -match 'Grineer[^|]*\|[^|]*Corpus' -or $two -match 'Corpus[^|]*\|[^|]*Grineer') { $c.faction = 'Grineer and Corpus' }
            }
            $mr = $(if ($info.Contains('missionReward') -and $info['missionReward'] -is [System.Collections.IDictionary]) { $info['missionReward'] } else { $null })
            if ($mr -and $mr.Contains('randomizedItems')) { $c.rewardDeck = [string]$mr['randomizedItems'] }
            # A fixed reward (alerts, some events): credits and counted items the mission always gives, e.g.
            # missionReward={ credits=10000 countedItems={ ItemCount=200000 ItemType=/Lotus/.../Kuva } }.
            # The first item reward EE.log gives; random drops are still not written.
            if ($mr -and ($mr.Contains('credits') -or $mr.Contains('countedItems') -or $mr.Contains('items'))) {
                $fixedItems = [System.Collections.ArrayList]::new()
                foreach ($key in 'countedItems', 'items') {
                    if (-not $mr.Contains($key)) { continue }
                    $v = $mr[$key]
                    $list = $(if ($v -is [System.Collections.IDictionary]) { @($v) } else { @($v) })
                    foreach ($e in $list) {
                        if ($e -is [System.Collections.IDictionary] -and $e.Contains('ItemType')) { [void]$fixedItems.Add([ordered]@{ itemType = [string]$e['ItemType']; count = $(if ($e.Contains('ItemCount')) { [long]$e['ItemCount'] } else { [long]1 }) }) }
                        elseif ($e -is [string] -and $e -match '^/') { [void]$fixedItems.Add([ordered]@{ itemType = $e; count = [long]1 }) }
                    }
                }
                $c.fixedReward = [ordered]@{ credits = $(if ($mr.Contains('credits')) { [long]$mr['credits'] } else { $null }); items = @($fixedItems) }
            }
            if ($info.Contains('maxWaveNum')) { $c.maxWaves = [int]$info['maxWaveNum'] }
            # Nightmare: the settings say nightmare=1 (with periodicMissionTag=NightmareRegionN), even when the
            # mission name line is missing.
            if ($info.Contains('nightmare') -and [string]$info['nightmare'] -eq '1' -and -not $c.mode) { $c.mode = 'Nightmare' }
            # The settings name the node without suffixes; prefer it.
            if ($info.Contains('location') -and [string]$info['location'] -match '^[A-Za-z0-9]+$') { $c.node = [string]$info['location'] }
            if ($info.Contains('alertId') -or $info.Contains('alertTag')) {
                $c.alert = [ordered]@{ id = $(if ($info.Contains('alertId')) { [string]$info['alertId'] } else { $null }); tag = $(if ($info.Contains('alertTag')) { [string]$info['alertTag'] } else { $null }) }
            }
            # R146 4a: an invasion names the world state's invasion; the node's suffix says which side.
            if ($info.Contains('invasionId') -and [string]$info['invasionId'] -match '^[0-9a-fA-F]{24}$') {
                $c.invasion = [ordered]@{ id = ([string]$info['invasionId']).ToLowerInvariant(); side = $pend.side; reward = $null }
            }
        }
        if (-not $c.invasion -and $pend.side) { $c.invasion = [ordered]@{ id = $null; side = $pend.side; reward = $null } }
        if (-not $c.alert -and $pend.alertNode) { $c.alert = [ordered]@{ id = $null; tag = $null } }
        if ($info) {
            # Steel Path marker 3 of 3: the Steel Path level auras in the settings.
            if ($info.Contains('levelAuras') -and (@($info['levelAuras']) -join ' ') -match 'HardMode') { $c.steelPathEvidence += 'level auras' }
        }
        # Steel Path (confirmed on the owner's own normal and Steel Path runs of Mantle, Earth, 2026-11-23):
        # the mission name ends " - THE STEEL PATH", the node carries "_Hard", and the settings carry the
        # HardMode level auras (enemies +100, difficulty 1, tier 1). Any one is enough; a mission with none of
        # them is a normal run. Places that are not missions get no answer.
        # (parser 21) "None of them" needs the mission's start to have been read: its loading line (whose node would
        # carry "_Hard") or its settings. A mission picked in a hub has neither until its settings come, and a kept
        # extract from before parser 21 never has them: such a mission gets no answer, not "a normal run".
        if (@($c.steelPathEvidence).Count -gt 0) { $c.steelPath = $true } elseif ($c.node -and ($info -or $pend.hosted)) { $c.steelPath = $false }
    }
    # (parser 21) A hub the game has set up (its own "for mission MT_PVP" line, or the hub join). A place whose level
    # only looks like a hub's (a mission tile named like one) is not meant.
    $hubSetUp = { param($c) ($c.family -eq 'hub') -and ($c.missionType -eq 'MT_PVP' -or $c.hub) }
    # (parser 21) A drive on the Ringway begins in such a hub with no pick for a level load to take (every drive on
    # the owner's logs of 2026-12-13 to 15). The stay ends where the road's level loaded (at most 30 s before; else
    # now) and the drive is a place of its own, which is given back. Before parser 21 the stay itself took the
    # drive's type: a whole hub stay was kept as one mission.
    # Only a drive (MT_HIGHWAY) is begun so. A quest played in a hub writes "for mission MT_ANY" into its stay (a
    # quest on Fornax, 2026-12-09): tried for every type, that quest was cut in two. No other type was written into
    # a hub's stay in the kept sessions looked at.
    $startFromHub = {
        param($stay, [long]$now, [string]$typeOf, [string]$locOf)
        $from = $now; $roadLvl = ''
        if ($road -and [object]::ReferenceEquals($road.stay, $stay) -and ($now - [long]$road.at) -le 30000) {
            $from = [long]$road.at; $roadLvl = [string]$road.level
            $stay.levels = @($stay.levels | Where-Object { $_ -ne $roadLvl })
        }
        & $close $stay $from
        return [ordered]@{ kind = $null; family = 'mission'; ended = $false; resultLines = 0; startedAt = $from; endedAt = $null; durationMs = $null; level = $roadLvl; levels = @($(if ($roadLvl) { $roadLvl }))
            node = $(if ($locOf) { $locOf } else { $null }); name = $null; planet = $null; missionType = $typeOf; hub = $null
            faction = $null; gameRules = $null; rewardDeck = $null; tier = $null; minEnemyLevel = $null; maxEnemyLevel = $null
            steelPath = $null; steelPathEvidence = @(); info = $null
            alert = $null; fixedReward = $null; maxWaves = $null; mode = $null; invasion = $null; quest = $null
            outcome = $null; outcomeAt = $null; creditsReward = $null; standingXp = $null; used = @(); squadMax = $squadNow
            inMissionMs = [long]0; missionStartedAt = $null; spawnedAt = $null; extractPos = $null; screens = @{}; objective = $null; rewardsGiven = $null; extractAt = $null; endless = $null; fissure = $null }
    }
    # (parser 21) A place a level load made from a pick, which its own lines show to be a drive: the pick was for
    # another mission. (Seen 2026-12-13: a mission picked at the board and not entered, then several legs of the
    # Ringway in a row. They were kept as one mission under the picked mission's name.) The place is at
    # most 30 s old, has no settings yet, and the drive's lines name another place than the pick's.
    $notThePick = { param($c, [long]$now, [string]$locOf) ($c.family -eq 'mission') -and -not $c.ended -and -not $c.info -and $c.node -and $locOf -and
        (([string]$c.node -replace '_[A-Za-z][A-Za-z0-9_]*$', '') -ne $locOf) -and (($now - [long]$c.startedAt) -le 30000) -and (-not $c.missionType -or $c.missionType -eq 'MT_HIGHWAY') }
    $dropPick = {
        param($c, [string]$locOf)
        $c.node = $locOf; $c.name = $null; $c.planet = $null; $c.mode = $null; $c.quest = $null
        $c.steelPath = $null; $c.steelPathEvidence = @(); $c.alert = $null; $c.invasion = $null
        if ($c.Contains('joinedInProgress')) { $c.Remove('joinedInProgress') }
    }
    # (2026-12-18, the session-records rework, step 2) The loop over the lines goes on from where the last reading of the
    # same log stopped. A reading keeps the loop's state (copied: the passes after the loop change the places) as it
    # stood before the first match that the next reading's search will look for again (Get-PantheonEeMatches keeps
    # the ones before it, proved the same), or before an earlier match whose settings block was read up to the text's
    # end (it could read differently with more text). The next reading of that log, when its search kept exactly those
    # matches, the log's start time is the same and the hub names the whole text gives are too, takes the state and
    # goes on from that match. The loop's only other reading of the text is those settings blocks. Anything else, or a
    # copy that cannot be made: the whole log, as before. The result is the same (the test suite compares the two).
    $allM = Get-PantheonEeMatches -Text $Text -Pattern $rx -EveryLine:$EveryLine
    $fromMi = 0; $snapAt = -1; $checkFrom = 0; $scanId = 0
    # (only for the text as the log was last read: a parse of another text, an older log's or a test's, leaves it be)
    $kept = $null
    $log = $script:EeLogScan
    if (-not $EveryLine -and $log -and [object]::ReferenceEquals($Text, $log.text) -and $log.ContainsKey('id')) {
        $kept = $script:EeParseKept; $script:EeParseKept = $null
        $script:EeParseLast = 'whole'; $script:EeParseWhy = ''   # (each reading of the log tells its own)
        $scanId = [int]$log.id
        if ($log.matches.ContainsKey($rx)) { $snapAt = @($log.matches[$rx].found).Count }
        if ($kept) {
            $why = $null
            if ($kept.version -ne $script:EeParserVersion) { $why = 'parser version' }
            elseif (-not $log.base -or [int]$log.baseId -ne [int]$kept.scanId) { $why = 'not the text read after it' }
            # (2026-12-18) The search must have kept at least the matches the state was kept before (each one proved the same
            # at the same place); more cannot change what the state was kept from. It was "exactly as many". (Not why the
            # parse never went on live: that was the copy, helper/PantheonCopy.cs.)
            elseif (-not $log.resumed.ContainsKey($rx) -or [int]$log.resumed[$rx] -lt [int]$kept.n -or $allM.Count -lt [int]$kept.n) { $why = 'matches not kept' }
            elseif ([long]$kept.startMs -ne $startMs) { $why = 'start time' }
            else {
                if ($kept.places.Count -ne $placeNames.Count) { $why = 'hub names' }
                else { foreach ($pk in $placeNames.Keys) { $pv = $kept.places[$pk]; if ($null -eq $pv -or @($pv).Count -ne @($placeNames[$pk]).Count -or ((@($pv) -join "`n") -cne (@($placeNames[$pk]) -join "`n"))) { $why = 'hub names'; break } } }
            }
            if (-not $why) {
                $ks = $kept.state
                $refreshes = $ks.refreshes; $activities = $ks.activities; $cur = $ks.cur; $pending = $ks.pending; $lastT = $ks.lastT; $squadNow = $ks.squadNow
                $nextSpawn = $ks.nextSpawn; $lastAgent = $ks.lastAgent; $lastBoost = $ks.lastBoost; $arbitration = $ks.arbitration
                $awaiting = $ks.awaiting; $awaitingUntil = $ks.awaitingUntil; $road = $ks.road; $held = $ks.held; $drive = $ks.drive; $lastLoad = $ks.lastLoad; $drives = $ks.drives
                $fromMi = [int]$kept.n; $checkFrom = [int]$kept.n; $script:EeParseLast = 'resumed'; $script:EeParseStats.resumed++
            } else { $script:EeParseLast = 'whole: ' + $why; $script:EeParseStats.whole++ }
        }
        # the first settings block from here on that was read up to the text's end (a reach past its whole lines)
        if ($snapAt -ge 0) {
            for ($bi = $checkFrom; $bi -lt $snapAt -and $bi -lt $allM.Count; $bi++) {
                $bm = $allM[$bi]; $bg = $null
                if ($bm.Groups['host'].Success) { $bg = $bm.Groups['host'] } elseif ($bm.Groups['plains'].Success) { $bg = $bm.Groups['plains'] }
                if ($bg -and (Get-PantheonEeInfoBlockReach -Text $Text -From $bg.Index) -gt [int]$log.settled) { $snapAt = $bi; break }
            }
        }
    }
    $keepAt = {
        param([int]$n)
        if ($null -eq $script:EeCopyFast) {
            $script:EeCopyFast = $false
            try {
                if (-not ('Pantheon.StateCopy' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonCopy.cs'), $script:EeUtf8)) -Language CSharp }
                $script:EeCopyFast = $true
            } catch { $script:EeCopyFail = $_.Exception.Message }
        }
        if (-not $script:EeCopyFast) { $script:EeParseWhy = 'copy not compiled: ' + [string]$script:EeCopyFail; return }
        try {
            $state = [Pantheon.StateCopy]::Copy(@{ refreshes = $refreshes; activities = $activities; cur = $cur; pending = $pending; lastT = $lastT; squadNow = $squadNow
                nextSpawn = $nextSpawn; lastAgent = $lastAgent; lastBoost = $lastBoost; arbitration = $arbitration; awaiting = $awaiting; awaitingUntil = $awaitingUntil
                road = $road; held = $held; drive = $drive; lastLoad = $lastLoad; drives = $drives })
            $script:EeParseKept = @{ version = $script:EeParserVersion; scanId = $scanId; n = $n; startMs = $startMs; places = $placeNames.Clone(); state = $state }
        } catch { $ex = $_.Exception; while ($ex.InnerException) { $ex = $ex.InnerException }; $script:EeParseWhy = 'not copied: ' + $ex.Message }
    }
    for ($mi = $fromMi; $mi -lt $allM.Count; $mi++) {
        if ($mi -eq $snapAt) { & $keepAt $mi }
        $m = $allM[$mi]
        $t = $startMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)   # (& $at, inline: a call a line is about 30 KB made)
        $lastT = $t
        if ($m.Groups['level'].Success) {
            $lvl = $m.Groups['level'].Value
            # (parser 23, 2026-12-18) A squad member who joins a mission writes its load only as "Client finished loading
            # <level>.lp" (the owner's joined Steel Path runs were kept as time on his ship, with no mission). That line
            # is read too; the host and a solo player write it just before "<level>.lp(n) finished loading resources", and
            # some loads write the latter twice: the same level loaded again within 5 s is one load.
            if ($lastLoad -and $lastLoad.lvl -eq $lvl -and ($t - [long]$lastLoad.t) -le 5000) { continue }
            $lastLoad = @{ lvl = $lvl; t = $t }
            # A new activity only when the player goes somewhere: a load that carries a destination (mission
            # name or node written just before it), a return to the orbiter, or a dojo. Other loads (dioramas,
            # prefabs, a hub's or a mission's sub-levels, the Railjack interior) belong to the current place.
            # Layer 1 (2026-11-24, the owner's Tuvul Commons run went straight on to the Chrysalith): a hub, an
            # open world or the dry dock is a place of its own too, when the family of place changes. A star-chart
            # mission is only left that way once it has ended (an outcome or SS_ENDED), so a mission tile that
            # happens to be named like a hub never splits a running mission.
            $fam = $null; if (-not $script:EeFamilyOf.TryGetValue($lvl, [ref]$fam)) { $fam = Get-PantheonEePlaceFamily -Level $lvl; if ($script:EeFamilyOf.Count -gt 20000) { $script:EeFamilyOf.Clear() }; $script:EeFamilyOf[$lvl] = $fam }
            $moves = $cur -and @('hub', 'drydock', 'openworld') -contains $fam -and $fam -ne $cur.family -and ($cur.family -ne 'mission' -or $cur.ended)
            # (parser 31, 2026-12-26) The host left and the same mission goes on: the game writes its name and node again and
            # loads its level again (the owner's Coral was kept as two missions). A success written before it was a reward
            # round's.
            # (parser 33) Lines kept by an older version don't have the change of host, and the log itself is gone once the
            # game has started again. There the same is told from the rest: joined as a squad member, the very same level
            # again with no place between, no new mission's settings, and the mission neither lost, left nor saved. A success
            # counts as not saved only where the log has shown the saving before.
            $sameAgain = $cur -and $cur.family -eq 'mission' -and $cur.level -eq $lvl -and (-not $pending.node -or -not $cur.node -or $pending.node -eq $cur.node) -and -not $cur['savedAt']
            if ($sameAgain -and -not $pending['migratedAt']) {
                $sameAgain = $cur['asClient'] -and -not $pending.hosted -and ($pending.name -or $pending.node) -and @('failed', 'aborted') -notcontains $cur.outcome
                if ($sameAgain -and $cur.outcome) { $sameAgain = $false; foreach ($sa in $activities) { if ($sa['savedAt']) { $sameAgain = $true; break } } }
            }
            elseif ($sameAgain) { $sameAgain = ($t - [long]$pending['migratedAt']) -le 60000 }
            if ($sameAgain) {
                $cur.outcome = $null; $cur.outcomeAt = $null; $cur.ended = $false
                if ($cur.missionStartedAt) { $cur.inMissionMs += ($t - $cur.missionStartedAt); $cur.missionStartedAt = $null }
                foreach ($e in @($pending.sp)) { if ($e -and @($cur.steelPathEvidence) -notcontains $e) { $cur.steelPathEvidence += $e; $cur.steelPath = $true } }
                if (-not $cur.name) { $cur.name = $pending.name; $cur.planet = $pending.planet }
                $pending = @{ name = $null; planet = $null; node = $null; info = $null; sp = @(); mode = $null; alertNode = $false; side = $null; quest = $null; joined = $false; hosted = $false }
                continue
            }
            # (parser 31) An Icebind run is begun in its relay with no name or node written: its level says it (three runs were
            # kept as one hour in the relay).
            $icebind = $cur -and $cur.family -eq 'hub' -and $lvl -match '/Levels/Proc/KuvaPath/KP'
            if ($icebind) { $pending.name = 'Icebind' }
            $goes = (-not $cur) -or $pending.name -or $pending.node -or ($fam -eq 'ship') -or ($fam -eq 'dojo') -or $moves
            if (-not $goes) {
                if ($cur.levels -notcontains $lvl) { $cur.levels += $lvl }
                # (parser 21) The mission level a hub stay loads: where a drive begins (see $startFromHub). The game
                # writes the load twice within a millisecond: the first one counts.
                if ($cur.family -eq 'hub' -and $fam -eq 'mission' -and (-not $road -or -not [object]::ReferenceEquals($road.stay, $cur) -or $road.level -ne $lvl -or ($t - [long]$road.at) -gt 5000)) { $road = @{ stay = $cur; level = $lvl; at = $t } }
                continue
            }
            $leftPlace = $cur
            # ($close's steps, in place: a level load that starts a place is the commonest close)
            if ($cur) { if ($cur.missionStartedAt) { $cur.inMissionMs += ($t - $cur.missionStartedAt); $cur.missionStartedAt = $null }; $cur.endedAt = $t; $cur.durationMs = $t - $cur.startedAt }
            # The mission just left may still have its results to come (they are written on the end screen, which
            # can show after the next place has loaded): they go to it for a while yet.
            if ($cur -and $awaiting -and [object]::ReferenceEquals($cur, $awaiting)) { $awaitingUntil = $t + $script:EeResultsGraceMs }
            $info = $pending.info
            $cur = [ordered]@{ kind = $null; family = $fam; ended = $false; resultLines = 0; startedAt = $t; endedAt = $null; durationMs = $null; level = $lvl; levels = @($lvl)
                node = $pending.node; name = $pending.name; planet = $pending.planet; missionType = $null; hub = $null
                faction = $null; gameRules = $null; rewardDeck = $null; tier = $null; minEnemyLevel = $null; maxEnemyLevel = $null
                steelPath = $null; steelPathEvidence = @($pending.sp); info = $info
                alert = $null; fixedReward = $null; maxWaves = $null; mode = $pending.mode; invasion = $null; quest = $pending.quest
                outcome = $null; outcomeAt = $null; creditsReward = $null; standingXp = $null; used = @(); squadMax = $squadNow
                inMissionMs = [long]0; missionStartedAt = $null; spawnedAt = $null; extractPos = $null; screens = @{}; objective = $null; rewardsGiven = $null; extractAt = $null; endless = $null; fissure = $null }
            & $applyInfo $cur $info $pending
            if ($pending.joined) { $cur.joinedInProgress = $true }
            if ($pending['client']) { $cur['asClient'] = $true }
            [void]$activities.Add($cur)
            # (parser 21) A drive that had its outcome before the hub's level loaded has arrived with this load.
            if ($drive -and [object]::ReferenceEquals($leftPlace, $drive.ride)) { if ($fam -eq 'hub') { $drive.to = $cur }; $drive = $null }
            # Only a place that can end with results waits for them (a hub's settings say MT_PVP: it does not).
            if (@('mission', 'openworld') -contains $fam -or (Test-PantheonEeMissionEvidenceOwn $cur)) { $awaiting = $cur; $awaitingUntil = [long]::MaxValue }
            $pending = @{ name = $null; planet = $null; node = $null; info = $null; sp = @(); mode = $null; alertNode = $false; side = $null; quest = $null; joined = $false; hosted = $false }
            continue
        }
        if ($m.Groups['town'].Success) {
            # The game sets up a hub ("Init town game rules - hub level name: ZarimanHub_HUB"). Going back to a hub
            # whose level is still loaded writes no level load at all (the owner's second Tuvul Commons run,
            # 2026-11-24: straight back to the Chrysalith, only this line and the hub join), so after a finished
            # mission this line is the arrival in the hub. In a hub already, or in a mission still running, it
            # changes nothing.
            # (parser 21) A drive ends here too: its road leads into the hub, and the game writes no state or outcome
            # line for it. Its stay is made the way a ride's always was (below): the hub's level, loaded just before,
            # goes to the stay, the node is the hub's without "_HUB", and the stay is marked.
            $arrived = [bool]($cur -and $drive -and [object]::ReferenceEquals($cur, $drive.ride))
            if ($cur -and ($cur.ended -or $arrived) -and @('mission', 'openworld', 'drydock') -contains $cur.family) {
                $hubLevel = $null
                if ($arrived -and @($cur.levels).Count -gt 1 -and (Get-PantheonEePlaceFamily -Level $cur.levels[-1]) -eq 'hub') { $hubLevel = $cur.levels[-1]; $cur.levels = @($cur.levels | Select-Object -First (@($cur.levels).Count - 1)) }
                & $close $cur $t
                if ($awaiting -and [object]::ReferenceEquals($cur, $awaiting)) { $awaitingUntil = $t + $script:EeResultsGraceMs }
                $back = $placeNames[($m.Groups['town'].Value -replace '_HUB$', '')]   # (s59) the hub's name: this log's, or the Tau table's
                $cur = [ordered]@{ kind = $null; family = 'hub'; ended = $false; resultLines = 0; startedAt = $t; endedAt = $null; durationMs = $null; level = $(if ($hubLevel) { $hubLevel } else { '' }); levels = @($(if ($hubLevel) { $hubLevel }))
                    node = $(if ($arrived) { $m.Groups['town'].Value -replace '_HUB$', '' } else { $m.Groups['town'].Value }); name = $(if ($back) { $back[0] } else { $null }); planet = $(if ($back) { $back[1] } else { $null }); missionType = $null; hub = $null
                    faction = $null; gameRules = $null; rewardDeck = $null; tier = $null; minEnemyLevel = $null; maxEnemyLevel = $null
                    steelPath = $null; steelPathEvidence = @(); info = $null
                    alert = $null; fixedReward = $null; maxWaves = $null; mode = $null; invasion = $null; quest = $null
                    outcome = $null; outcomeAt = $null; creditsReward = $null; standingXp = $null; used = @(); squadMax = $squadNow
                    inMissionMs = [long]0; missionStartedAt = $null; spawnedAt = $null; extractPos = $null; screens = @{}; objective = $null; rewardsGiven = $null; extractAt = $null; endless = $null; fissure = $null }
                [void]$activities.Add($cur)
                if ($arrived) {
                    $ix = 0; foreach ($key in @($cur.Keys)) { $ix++; if ($key -eq 'info') { break } }
                    $cur.Insert($ix, 'viaRingway', $true)
                    $drive.to = $cur; $drive = $null
                }
            }
            # (parser 21: a drive is a mission of its own now, begun by its settings or its "for mission" line. What
            # follows is left for a ride that wrote neither.)
            # (s59) A Ringway ride between Tau's Fornax hubs (Manifold 90-BF, Elder Rustgarden, Lastbloom Lounge) loads
            # the ride ("/Lotus/Levels/Proc/TauFornax/DocksToJunkyardRingway/...") and the next hub with no
            # destination written, then sets the hub up: "Init town game rules - hub level name: FornaxJunkyardHub2_HUB".
            # A town line naming another hub than the stay's, after a Ringway level, is the arrival there: the stay
            # ends and the new hub's starts, with the hub's level (loaded just before) moved to it.
            elseif ($cur -and $cur.family -eq 'hub' -and $cur.node) {
                $town = $m.Groups['town'].Value -replace '_HUB$', ''
                $rode = @($cur.levels | Where-Object { $_ -match '/[A-Za-z]+To[A-Za-z]+Ringway/' })
                if ($rode.Count -and ($town -ne ($cur.node -replace '_HUB$', ''))) {
                    $hubLevel = $null
                    if (@($cur.levels).Count -gt 1 -and $cur.levels[-1] -notmatch 'Ringway') { $hubLevel = $cur.levels[-1]; $cur.levels = @($cur.levels | Select-Object -First (@($cur.levels).Count - 1)) }
                    & $close $cur $t
                    $known = $placeNames[$town]
                    $cur = [ordered]@{ kind = $null; family = 'hub'; ended = $false; resultLines = 0; startedAt = $t; endedAt = $null; durationMs = $null; level = $(if ($hubLevel) { $hubLevel } else { '' }); levels = @($(if ($hubLevel) { $hubLevel }))
                        node = $town; name = $(if ($known) { $known[0] } else { $null }); planet = $(if ($known) { $known[1] } else { $null }); missionType = $null; hub = $null
                        faction = $null; gameRules = $null; rewardDeck = $null; tier = $null; minEnemyLevel = $null; maxEnemyLevel = $null
                        steelPath = $null; steelPathEvidence = @(); info = $null; viaRingway = $true
                        alert = $null; fixedReward = $null; maxWaves = $null; mode = $null; invasion = $null; quest = $null
                        outcome = $null; outcomeAt = $null; creditsReward = $null; standingXp = $null; used = @(); squadMax = $squadNow
                        inMissionMs = [long]0; missionStartedAt = $null; spawnedAt = $null; extractPos = $null; screens = @{}; objective = $null; rewardsGiven = $null; extractAt = $null; endless = $null; fissure = $null }
                    [void]$activities.Add($cur)
                }
            }
            continue
        }
        if ($m.Groups['mname'].Success) {
            $pending.name = $m.Groups['mname'].Value.Trim(); $pending.planet = $m.Groups['planet'].Value.Trim()
            # Suffixes seen on the owner's runs: " - THE STEEL PATH", " - ALERT" (Gift From The Lotus, 2026-11-23),
            # " - Nightmare" (Galatea, Neptune). Kept as written in `mode`.
            $pending.mode = $null
            if ($m.Groups['msuffix'].Success) {
                $suffix = $m.Groups['msuffix'].Value.Trim()
                $pending.mode = $suffix
                if ($suffix -eq 'THE STEEL PATH') { $pending.sp += 'mission name' }
                if ($suffix -eq 'ALERT') { $pending.alertNode = $true }
            }
            continue
        }
        if ($m.Groups['host'].Success) {
            $node = $m.Groups['host'].Value
            # Suffixes on the node: "_Alert" for an alert's copy of a node (owner's 200k Kuva alert, 2026-11-23:
            # "SolNode177_Alert"), "_Nightmare" (Galatea, "SolNode1_Nightmare"), "_Hard" on Steel Path. The plain
            # node is what DE's region list knows.
            if ($node -match '^(.+)_Alert$') { $node = $Matches[1]; $pending.alertNode = $true }
            if ($node -match '^(.+)_Nightmare$') { $node = $Matches[1]; if (-not $pending.mode) { $pending.mode = 'Nightmare' } }
            # "_HardDaily" (Steel Path Incursions: Grimaldi and Tuvul Commons, 2026-11-24) and any other "_Hard..."
            if ($node -match '^(.+)_Hard[A-Za-z]*$') { $node = $Matches[1]; $pending.sp += 'node' }
            # "_InvasionDefender" / "_InvasionAttacker" (owner's Telesto runs, 2026-11-24): the side fought for.
            if ($node -match '^(.+)_Invasion(Attacker|Defender)$') { $node = $Matches[1]; $pending.side = $Matches[2].ToLowerInvariant() }
            # Layer 1: any other suffix not seen yet ("SolNode12_Something") is cut too; the plain node is what the
            # star chart knows. The settings block's location, when there is one, still wins below.
            if ($node -match '^((?:SolNode|ClanNode|SettlementNode|CrewBattleNode|EventNode|PvpNode)\d+)_[A-Za-z][A-Za-z0-9_]*$') { $node = $Matches[1] }
            $pending.node = $node
            $pending.quest = $null
            if ($m.Groups['quest'].Success -and $m.Groups['quest'].Value.Trim()) { $pending.quest = $m.Groups['quest'].Value.Trim() }
            # The mission's settings block written right after this line: "info={ ... }" (nested blocks inside).
            $pending.info = Get-PantheonEeInfoBlock -Text $Text -From $m.Groups['host'].Index
            $pending['client'] = $m.Groups['client'].Success
            $pending.hosted = $true   # (parser 21) the mission's start was read: with no Steel Path sign it is a normal run
            # s58: a squad member (not the host) gets "Client loaded {...} with MissionInfo:" instead of "Host
            # loading" (WFHelper's tests from real logs; on the owner's log first on 2026-12-18, its settings JSON, see
            # ConvertFrom-PantheonEeJsonInfo). When it comes after the mission's level has already loaded (a mission joined), the
            # settings go to that mission (started at most two minutes before, still running, settings not read)
            # instead of waiting for the next place.
            if ($m.Groups['client'].Success -and $cur -and @('mission', 'openworld') -contains $cur.family -and -not $cur.ended -and -not $cur.info -and ($t - $cur.startedAt) -le 120000) {
                if ($pending.node) { $cur.node = $pending.node }
                if ($pending.quest) { $cur.quest = $pending.quest }
                if ($pending.mode -and -not $cur.mode) { $cur.mode = $pending.mode }
                foreach ($e in @($pending.sp)) { if ($e -and @($cur.steelPathEvidence) -notcontains $e) { $cur.steelPathEvidence += $e } }
                $cur.info = $pending.info
                if ($pending.joined) { $cur.joinedInProgress = $true }
                $cur['asClient'] = $true
                & $applyInfo $cur $pending.info $pending
                $pending = @{ name = $null; planet = $null; node = $null; info = $null; sp = @(); mode = $null; alertNode = $false; side = $null; quest = $null; joined = $false; hosted = $false }
            }
            continue
        }
        if ($m.Groups['plains'].Success) {
            # (parser 21) A mission started from a hub: "EidolonMP.lua: Host entering plains with MissionInfo:" and the
            # settings block, a second or two after the mission's level has loaded (on the owner's logs of 2026-12-13
            # to 15: after every job and every drive, the owner the host in all of them). No "Host loading" line
            # comes for these, so before parser 21 they had no settings at all: no faction, no enemy levels, and
            # Steel Path jobs were kept as normal runs.
            # [?] What a squad member's log has in its place is not known. A line that says "Client" for "Host" is
            # read and kept in the extract, but it never begins a place or drops a pick: its settings only go to a
            # mission that is already there, or wait for the "for mission" line.
            $plainsHost = -not $m.Groups['plainsclient'].Success
            $plainsInfo = Get-PantheonEeInfoBlock -Text $Text -From $m.Groups['plains'].Index
            if (-not $plainsInfo -or -not $cur) { continue }
            $plainsType = $(if ($plainsInfo.Contains('missionType')) { [string]$plainsInfo['missionType'] } else { '' })
            $plainsLoc = $(if ($plainsInfo.Contains('location') -and [string]$plainsInfo['location'] -match '^[A-Za-z0-9]+$') { [string]$plainsInfo['location'] } else { '' })
            if ($plainsType -eq 'MT_PVP') { continue }
            if (& $hubSetUp $cur) {
                # In a hub the game has set up, a drive begins (see $startFromHub). Other settings here are left
                # unread, as they were before parser 21. A squad member's [?] wait for the drive's own "for mission"
                # line.
                if ($plainsType -ne 'MT_HIGHWAY') { continue }
                if (-not $plainsHost) { $held = @{ stay = $cur; info = $plainsInfo; at = $t }; continue }
                $stayLeft = $cur
                $cur = & $startFromHub $stayLeft $t $plainsType $plainsLoc
                [void]$activities.Add($cur); $awaiting = $cur; $awaitingUntil = [long]::MaxValue
                $drive = @{ ride = $cur; from = $stayLeft; to = $null }; [void]$drives.Add($drive)
            }
            elseif ($plainsHost -and $plainsType -eq 'MT_HIGHWAY' -and (& $notThePick $cur $t $plainsLoc)) {
                & $dropPick $cur $plainsLoc
                $placeBefore = $(if ($activities.Count -gt 1) { $activities[$activities.Count - 2] } else { $null })
                $drive = @{ ride = $cur; from = $(if ($placeBefore -and $placeBefore.family -eq 'hub') { $placeBefore } else { $null }); to = $null }; [void]$drives.Add($drive)
            }
            # The settings go to the mission that has just loaded (as a squad member's "Client loaded" settings do),
            # when they are for its place (in all 15 jobs seen the settings' location is the picked node).
            # (parser 30) A Deep Archimedea is picked under one node and its first mission played at another (picked
            # SolNode722, settings SolNode715, the owner's log of 2026-12-25): the goalTag says the settings are the
            # Archimedea's, and the type, when it is known, must be the same. Before, that mission lost its place, its
            # enemy levels and its faction, and with the place its kills and downs.
            $plainsRun = $plainsInfo.Contains('goalTag') -and [string]$plainsInfo['goalTag'] -cmatch '^(Lab|Hex)Conquest(_|$)' -and (-not $cur.missionType -or [string]$cur.missionType -eq $plainsType)
            if (@('mission', 'openworld') -contains $cur.family -and -not $cur.ended -and -not $cur.info -and ($t - $cur.startedAt) -le 120000 -and
                ($plainsRun -or -not $plainsLoc -or -not $cur.node -or (([string]$cur.node -replace '_[A-Za-z][A-Za-z0-9_]*$', '') -eq $plainsLoc))) {
                $cur.info = $plainsInfo
                & $applyInfo $cur $plainsInfo $noPick
            }
            continue
        }
        if ($m.Groups['cname'].Success) {
            # s58: "Cached mission name=Elara (Jupiter) - Archon Hunt (SolNode100)" (on the owner's log, with a hub
            # too: "Kronia Relay (Saturn) (SaturnHUB)"). It comes before "Mission name:", which wins; a mission
            # joined in progress writes no "Mission name:" (WFHelper), so this names it.
            if (-not $pending.name) {
                $pending.name = $m.Groups['cname'].Value.Trim(); $pending.planet = $m.Groups['cplanet'].Value.Trim()
                if ($m.Groups['csuffix'].Success) {
                    $suffix = $m.Groups['csuffix'].Value.Trim(); $pending.mode = $suffix
                    if ($suffix -eq 'THE STEEL PATH' -and @($pending.sp) -notcontains 'mission name') { $pending.sp += 'mission name' }
                }
            }
            if (-not $pending.node) {
                $cn = $m.Groups['cnode'].Value
                if ($cn -match '^((?:SolNode|ClanNode|SettlementNode|CrewBattleNode|EventNode|PvpNode)\d+)_[A-Za-z][A-Za-z0-9_]*$') { $cn = $Matches[1] }
                $pending.node = $cn
            }
            continue
        }
        if ($m.Groups['joinnode'].Success) {
            # s58: "Client joining mission in-progress: {"name":"SolNode308_EliteAlert"}" (WFHelper's tests from real
            # logs): the player joined a squad whose mission had already started. The mission is marked so.
            $jn = $m.Groups['joinnode'].Value
            if ($jn -match '^((?:SolNode|ClanNode|SettlementNode|CrewBattleNode|EventNode|PvpNode)\d+)_[A-Za-z][A-Za-z0-9_]*$') { $jn = $Matches[1] }
            # Written after the mission's level loaded: it belongs to that mission, not to the next place.
            if ($cur -and @('mission', 'openworld') -contains $cur.family -and -not $cur.ended -and ($t - $cur.startedAt) -le 120000) {
                $cur.joinedInProgress = $true
                if (-not $cur.node) { $cur.node = $jn }
                continue
            }
            $pending.joined = $true
            if (-not $pending.node) { $pending.node = $jn }
            continue
        }
        if ($m.Groups['inv'].Success) { [void]$refreshes.Add($t); continue }
        if ($m.Groups['cpfloor'].Success -or $m.Groups['nwact'].Success) { continue }   # (s59) the Descendia's checkpoints, and Nightwave acts, are read after the loop
        # (s59) the Recalls' objectives, Primes and finale are read after the loop
        if ($m.Groups['tauinit'].Success -or $m.Groups['taustate'].Success -or $m.Groups['tauobj'].Success -or $m.Groups['taudone'].Success -or $m.Groups['taufocus'].Success -or
            $m.Groups['tauupg'].Success -or $m.Groups['taufin'].Success -or $m.Groups['tauarena'].Success -or $m.Groups['tauprime'].Success) {
            # (parser 19) a Prime that comes in is one of the mission's creatures too ("MesaPrimeTMW": Commandeered Mesa Prime)
            if ($m.Groups['tauprime'].Success -and $cur) { if (-not $cur.Contains('enemies')) { $cur['enemies'] = [ordered]@{} }; $en = $cur['enemies']; $ak = $m.Groups['tauprime'].Value + $m.Groups['tauprimek'].Value; $en[$ak] = [int]$en[$ak] + 1 }
            continue
        }
        # (s59) the bounties' stages are read after the loop
        if ($m.Groups['jobid'].Success -or $m.Groups['jobname'].Success -or $m.Groups['jobstage'].Success -or $m.Groups['jobenc'].Success -or $m.Groups['jobst'].Success -or $m.Groups['jobbonus'].Success) { continue }
        if ($m.Groups['conv'].Success -or $m.Groups['vman'].Success -or $m.Groups['vwho'].Success -or $m.Groups['vscreen'].Success -or $m.Groups['vmark'].Success -or $m.Groups['vgen'].Success -or $m.Groups['pitem'].Success -or $m.Groups['pask'].Success -or $m.Groups['pprog'].Success -or $m.Groups['pdone'].Success -or $m.Groups['gwhat'].Success -or $m.Groups['gdone'].Success) { continue }   # (s59) purchases: after the loop
        # (s58, plan 40 phase 4) The Arbitration's bonus gear: the boosts line written just before the
        # "EliteAlertMission at" line (written on login and on each return to the orbiter or a hub).
        if ($m.Groups['arbsuit'].Success) {
            $weps = @(([string]$m.Groups['arbweps'].Value -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^/Lotus/\S+$' })
            $lastBoost = [ordered]@{ suit = $m.Groups['arbsuit'].Value; weapons = $weps }
            continue
        }
        if ($m.Groups['arbnode'].Success) {
            $arbitration = [ordered]@{ at = $t; node = $m.Groups['arbnode'].Value; place = $m.Groups['arbname'].Value.Trim()
                suit = $(if ($lastBoost) { $lastBoost.suit } else { $null }); weapons = $(if ($lastBoost) { @($lastBoost.weapons) } else { @() }) }
            $lastBoost = $null
            continue
        }
        if ($m.Groups['squad'].Success) { $squadNow = [int]$m.Groups['squad'].Value; if ($cur -and $squadNow -gt $cur.squadMax) { $cur.squadMax = $squadNow }; continue }
        if ($m.Groups['agent'].Success) {
            if ($cur) {
                if (-not $cur.Contains('enemies')) { $cur['enemies'] = [ordered]@{} }; $en = $cur['enemies']; $ak = $m.Groups['agent'].Value + $m.Groups['agentv'].Value; $en[$ak] = [int]$en[$ak] + 1; $lastAgent = $ak
                if ($nextSpawn) {
                    if (-not $cur.Contains('enemyInfo')) { $cur['enemyInfo'] = [ordered]@{} }
                    $ei = $cur['enemyInfo']
                    if (-not $ei.Contains($ak)) { $ei[$ak] = [ordered]@{ name = $nextSpawn.name; eximus = 0; levelMin = $nextSpawn.level; levelMax = $nextSpawn.level } }
                    $gi = $ei[$ak]
                    if ($nextSpawn.eximus) { $gi['eximus'] = [int]$gi['eximus'] + 1 }
                    if ($nextSpawn.level -lt $gi['levelMin']) { $gi['levelMin'] = $nextSpawn.level }; if ($nextSpawn.level -gt $gi['levelMax']) { $gi['levelMax'] = $nextSpawn.level }
                }
            }
            $nextSpawn = $null
            continue
        }
        # (parser 30) Its number counts the creatures of the wave sent in so far (a creature that found no place is tried
        # again under the same number). "Starting wave" announces a few more than come: 411 for 406 and 282 for 263 on
        # the owner's logs of 2026-12-25. The highest number is what the wave came to.
        if ($m.Groups['nsname'].Success -and $cur -and $cur.objective -and $cur.objective.kind -eq 'defense' -and $cur.objective.waveNow) {
            $no = [int]$m.Groups['nsno'].Value; $wk = $cur.objective.waveNow
            if ($no -gt [int]$cur.objective.waveSent[$wk]) { $cur.objective.waveSent[$wk] = $no }
        }
        if ($m.Groups['nsname'].Success) { $nextSpawn = @{ name = $m.Groups['nsname'].Value; level = [int]$m.Groups['nslv'].Value; eximus = $m.Groups['nsex'].Success }; continue }
        if ($m.Groups['nemally'].Success) {
            if ($cur -and $lastAgent -and $cur.Contains('enemies') -and [int]$cur['enemies'][$lastAgent] -gt 0) {
                $en = $cur['enemies']; $en[$lastAgent] = [int]$en[$lastAgent] - 1; if ($en[$lastAgent] -le 0) { $en.Remove($lastAgent) }
                $en['AllyNemesis'] = [int]$en['AllyNemesis'] + 1; $lastAgent = $null
            }
            continue
        }
        if ($m.Groups['siphon'].Success) {
            if ($cur) {
                if (-not $cur.Contains('siphons')) { $cur['siphons'] = [ordered]@{ started = 0; done = 0; lost = 0 } }
                $sk = @{ 'setup started' = 'started'; 'defense completed' = 'done'; 'destroyed' = 'lost' }[$m.Groups['siphon'].Value]
                $cur['siphons'][$sk] = [int]$cur['siphons'][$sk] + 1
            }
            continue
        }
        if (-not $cur) { continue }
        # s58: "Abort" from the game's menu (WFHelper's run parser ends a run on it; planning note 38). On the
        # owner's log (2026-12-07) it was written as "TopMenu.lua: Abort: in hub (1)" when leaving a hub, so only
        # an abort away from the orbiter, hubs, dry dock and dojo, and not "in hub", makes a mission aborted, and
        # only when the mission has no outcome yet.
        if ($m.Groups['abort'].Success) {
            # (parser 27) A success the game never saved is the menu's progress screen, and leaving after it is no success.
            # Only in a log that has shown it writes the saving (lines kept by an older version do not have it).
            $unsaved = $false
            if ($cur.outcome -eq 'succeeded' -and -not $cur['savedAt']) { foreach ($sa in $activities) { if ($sa['savedAt']) { $unsaved = $true; break } } }
            if (@('ship', 'hub', 'drydock', 'dojo') -notcontains $cur.family -and $m.Groups['abort'].Value -notmatch '^\s*in hub' -and (-not $cur.outcome -or $unsaved)) {
                $cur.outcome = 'aborted'; $cur.outcomeAt = $t; $cur.ended = $true; $cur.resultLines++
            }
            continue
        }
        # Layer 1: end-of-mission results belong to the mission that earned them. While the player is in a
        # place that is not a mission (the orbiter, a hub, the dry dock) and the last mission's end screen is
        # still open (a grace period after leaving it), they go to that mission, wherever the game writes them.
        $res = $cur
        if ($awaiting -and -not [object]::ReferenceEquals($cur, $awaiting) -and @('ship', 'hub', 'drydock', 'dojo') -contains $cur.family -and $t -le $awaitingUntil) { $res = $awaiting }
        # outcomeAt: the last outcome line (Galatea's capture wrote "Mission Succeeded" twice, the second at the
        # extraction; Tuvul Commons wrote it again on the end screen in the Chrysalith). AlecaFrame writes its
        # snapshot within seconds of it, so it marks a mission's "after" (P2).
        if ($m.Groups['outcome'].Value -eq 'Failed' -and $res.extractPos) { $res.extractAt = $null; $res.extractPos = $null }   # (parser 24) a failed mission was not walked out of
        if ($m.Groups['outcome'].Success) { $res.outcome = $m.Groups['outcome'].Value.ToLowerInvariant(); $res.outcomeAt = $t; $res.ended = $true; $res.resultLines++; continue }
        # (parser 29) Written soon after the mission's level has loaded (12 of 12 starts in the owner's logs).
        if ($m.Groups['cqn'].Success) { if (@('ship', 'hub', 'drydock', 'dojo') -notcontains $cur.family -and -not $cur.ended) { $cur['conquest'] = [ordered]@{ kind = $(if ($m.Groups['cqk'].Value -eq 'Lab') { 'CT_LAB' } else { 'CT_HEX' }); n = [int]$m.Groups['cqn'].Value + 1 } }; continue }
        if ($m.Groups['migr'].Success) { $pending['migratedAt'] = $t; continue }
        if ($m.Groups['saved'].Success) {
            if ($res.outcomeAt -and ($t - [long]$res.outcomeAt) -le 5000) {
                $res['savedAt'] = $t
                # (parser 31) A mission with no extraction to stand in (Tau's Defense and Survival, or one player left outside)
                # writes no "All players extracting": its end is the success the game saves at once (3 ms apart where both are).
                if ($res.outcome -eq 'succeeded' -and $res.family -eq 'mission' -and ($t - [long]$res.outcomeAt) -le 1000 -and (-not $res.extractAt -or $res['endByResult'])) { $res.extractAt = $res.outcomeAt; $res['endByResult'] = $true }
            }
            continue
        }
        # (s58, plan 40) "EndOfMatch.lua: GiveMissionRewards. success=true": the game committed the rewards (written
        # right after "Mission Succeeded" on all three of the owner's missions). Kept as its own fact; it does not
        # set the outcome.
        if ($m.Groups['given'].Success) { $res.rewardsGiven = ($m.Groups['given'].Value -eq 'true'); $res.resultLines++; continue }
        # "ExtractionTimer.lua: EOM: All players extracting": the squad reached extraction (before the end screen).
        if ($m.Groups['extract'].Success) { if ($null -eq $res.extractAt) { $res.extractAt = $t }; continue }
        # (parser 24) Walked out: the latest time the hub's layer 0 came in, with the place. The player gone back into the
        # mission (another layer) takes it back.
        if ($m.Groups['layer'].Success) {
            if (-not $cur.extractAt -or $cur.extractPos -or $cur['endByResult']) {
                if ($cur['endByResult']) { if ($m.Groups['layer'].Value -ne '0') { continue }; $cur.Remove('endByResult') }
                $pos = $(if ($m.Groups['layer'].Value -eq '0') { ConvertFrom-PantheonEeVector $m.Groups['layerpos'].Value } else { $null })
                $cur.extractAt = $(if ($pos) { $t } else { $null }); $cur.extractPos = $pos
            }
            continue
        }
        if ($m.Groups['filmend'].Success) { if ($cur.missionStartedAt -and ($t - $cur.missionStartedAt) -le $script:EeIntroFilmMs) { $cur.spawnedAt = $t }; continue }
        if ($m.Groups['credits'].Success) { $res.creditsReward = [long]$m.Groups['credits'].Value; $res.resultLines++; continue }
        # (parser 21) The last figure. The game writes the standing so far at each reward stop and again at the end
        # (3 to 9 lines a mission on the owner's logs of 2026-12-13 to 15, rising, the last one often after the
        # mission's end). Parser 20 kept the first: far too low in an endless mission.
        if ($m.Groups['synd'].Success) { $res.standingXp = [long]$m.Groups['synd'].Value; $res.resultLines++; continue }
        if ($m.Groups['slot'].Success) {
            # What was used: each loadout slot's item (by its inventory id) and the XP it earned this mission.
            # A slot written twice (the end screen shown again) is kept once, with the last figure.
            $slot = $m.Groups['slot'].Value; $wid = $m.Groups['wid'].Value.ToLowerInvariant()
            # (2026-12-18) The list rebuilt with a loop, not a filter (a cmdlet: about 50 KB made for each slot): the same
            # entries in the same order.
            $keepUsed = [System.Collections.ArrayList]::new()
            foreach ($u in @($res.used)) { if (-not ($u.slot -eq $slot -and $u.itemId -eq $wid)) { [void]$keepUsed.Add($u) } }
            [void]$keepUsed.Add([ordered]@{ slot = $slot; itemId = $wid; xp = [long]$m.Groups['wxp'].Value })
            $res.used = $keepUsed.ToArray()
            $res.resultLines++
            continue
        }
        if ($m.Groups['mtype'].Success) {
            $typeNow = $m.Groups['mtype'].Value; $locNow = $m.Groups['loc'].Value
            # (2026-12-25) "for mission MT_RAILJACK with location CrewShipGenericTunnel": the ship leaves. The player's place
            # is still the one it was picked in (a hub, the dojo), whose type this is not; the mission's place begins with
            # the tunnel's level, some seconds on. (Pontis Tower's stay became a mission by it, 2026-12-24.)
            if ($locNow -eq 'CrewShipGenericTunnel' -and $cur -and @('ship', 'hub', 'drydock', 'dojo') -contains $cur.family) { continue }
            # (parser 21) In a hub the game has set up, the type of a drive begins the drive (see $startFromHub): it
            # is all that a kept extract from before parser 21 has of one, and what a squad member's settings [?]
            # wait for. Any other type goes to the stay as it always did. A place made from a pick that this line
            # shows to be a drive: see $notThePick.
            if ($typeNow -eq 'MT_HIGHWAY' -and (& $hubSetUp $cur)) {
                $stayLeft = $cur
                $cur = & $startFromHub $stayLeft $t $typeNow $locNow
                [void]$activities.Add($cur); $awaiting = $cur; $awaitingUntil = [long]::MaxValue
                $drive = @{ ride = $cur; from = $stayLeft; to = $null }; [void]$drives.Add($drive)
                if ($held -and [object]::ReferenceEquals($held.stay, $stayLeft) -and ($t - [long]$held.at) -le 10000) { $cur.info = $held.info; & $applyInfo $cur $held.info $noPick }
                $held = $null
            }
            elseif ($typeNow -eq 'MT_HIGHWAY' -and (& $notThePick $cur $t $locNow)) {
                & $dropPick $cur $locNow
                $placeBefore = $(if ($activities.Count -gt 1) { $activities[$activities.Count - 2] } else { $null })
                $drive = @{ ride = $cur; from = $(if ($placeBefore -and $placeBefore.family -eq 'hub') { $placeBefore } else { $null }); to = $null }; [void]$drives.Add($drive)
            }
            $cur.missionType = $typeNow; if (-not $cur.node) { $cur.node = $locNow }; continue
        }
        if ($m.Groups['hub'].Success) { $cur.hub = $m.Groups['hub'].Value; continue }
        # (s58, plan 40) "OnStateStarted, mission type=MT_X" (every mission on the owner's log, just after "for
        # mission MT_X with location N"): only fills a type nothing else gave.
        if ($m.Groups['smtype'].Success) { if (-not $cur.missionType -and -not ($m.Groups['smtype'].Value -eq 'MT_RAILJACK' -and @('ship', 'hub', 'drydock', 'dojo') -contains $cur.family)) { $cur.missionType = $m.Groups['smtype'].Value }; continue }
        # "MissionIntro.lua: MissionName: DARK SECTOR COBA": the node's name in capitals, only when no other line
        # named the mission (relays write it too; only missions and open worlds take it).
        if ($m.Groups['intro'].Success) {
            if (-not $cur.name -and @('mission', 'openworld') -contains $cur.family) { $cur.name = (Get-Culture).TextInfo.ToTitleCase($m.Groups['intro'].Value.Trim().ToLowerInvariant()) }
            continue
        }
        # (s58, plan 40) The objective, while the mission runs. Only the kind seen is written.
        if ($m.Groups['dwave'].Success -or $m.Groups['dsw'].Success) {
            if (-not $cur.objective -or $cur.objective.kind -ne 'defense') { $cur.objective = [ordered]@{ kind = 'defense'; waves = 0; enemies = 0; eximusPct = $null; waveTotals = @{}; waveSent = @{}; waveNow = '' } }
            $o = $cur.objective
            if ($m.Groups['dwave'].Success) { $wv = [int]$m.Groups['dwave'].Value; if ($wv -gt $o.waves) { $o.waves = $wv } }
            else {
                $wk = $m.Groups['dsw'].Value; $wv = [int][math]::Floor([double]::Parse($wk, [Globalization.CultureInfo]::InvariantCulture)); if ($wv -gt $o.waves) { $o.waves = $wv }   # Perita writes half waves ("wave 2.5"), each its own spawn batch
                $o.waveTotals[$wk] = [int]$m.Groups['dtotal'].Value   # a wave written twice counts once
                $o.waveNow = $wk
                $o.eximusPct = [double]::Parse($m.Groups['dex'].Value, [Globalization.CultureInfo]::InvariantCulture)
            }
            continue
        }
        if ($m.Groups['art'].Success -or $m.Groups['artround'].Success -or $m.Groups['artscore'].Success) {
            if (-not $cur.objective -or $cur.objective.kind -ne 'disruption') { $cur.objective = [ordered]@{ kind = 'disruption'; conduitsStarted = 0; conduitsHeld = 0; conduitsLost = 0; demolysts = 0; rounds = 0; heldByRound = @(); score = $null } }
            $o = $cur.objective
            if ($m.Groups['art'].Success) {
                # "Failed defense for artifact N" (owner's Ganymede Arbitration, 2026-12-07, after "Demolyst reached
                # conduit M!"): a conduit lost.
                switch ($m.Groups['art'].Value) { 'Starting defense' { $o.conduitsStarted++ } 'Completed defense' { $o.conduitsHeld++ } 'Failed defense' { $o.conduitsLost++ } 'Boss Killed' { $o.demolysts++ } }
            } elseif ($m.Groups['artround'].Success) {
                # (s58) The conduits held in each round, for its reward rotation (the wiki's Disruption table: the
                # round and how many of its four were held). A round's conduits are the ones held since the last
                # ROUND_DONE (WFHelper reads a round as ARTIFACT_ROUND .. ARTIFACT_ROUND_DONE) [?] not yet seen per
                # round on the owner's log.
                $o.rounds++
                $before = 0; foreach ($h in @($o.heldByRound)) { $before += [int]$h }
                $o.heldByRound = @(@($o.heldByRound) + [Math]::Max(0, $o.conduitsHeld - $before))
            }
            else { $o.score = [long]$m.Groups['artscore'].Value }
            continue
        }
        # (s58, plan 40) Endless rewards as paid out: the count, the rotation of each (A, B, C), and the time or
        # round of the last. Kept apart from the objective, which they go with.
        if ($m.Groups['endn'].Success -or $m.Groups['rot'].Success) {
            if (-not $cur.endless) { $cur.endless = [ordered]@{ rewards = 0; rotations = @(); lastAtSec = $null; rounds = $null } }
            $e = $cur.endless
            if ($m.Groups['rot'].Success) { $k = [int]$m.Groups['rot'].Value; $e.rotations = @($e.rotations) + @($(if ($k -ge 0 -and $k -le 2) { 'ABC'[$k].ToString() } else { '?' })) }
            else {
                $n = [int]$m.Groups['endn'].Value; if ($n -gt $e.rewards) { $e.rewards = $n }
                if ($m.Groups['endsec'].Success) { $e.lastAtSec = [int][Math]::Floor([double]::Parse($m.Groups['endsec'].Value, [Globalization.CultureInfo]::InvariantCulture)) }
                if ($m.Groups['endround'].Success) { $e.rounds = [int]$m.Groups['endround'].Value }
            }
            continue
        }
        if ($m.Groups['pillars'].Success) {
            $p = [int]$m.Groups['pillars'].Value
            if (-not $cur.objective -or $cur.objective.kind -ne 'cascade') { $cur.objective = [ordered]@{ kind = 'cascade'; pillars = 0 } }
            if ($p -gt $cur.objective.pillars) { $cur.objective.pillars = $p }
            continue
        }
        if ($m.Groups['relic'].Success -or $m.Groups['fisround'].Success -or $m.Groups['fisreward'].Success) {
            # Only inside a mission: the orbiter's relic screens load relics too.
            if (@('ship', 'hub', 'drydock', 'dojo') -contains $cur.family) { continue }
            if (-not $cur.fissure) { $cur.fissure = [ordered]@{ relics = @(); rounds = 0; rewards = @() } }
            $f = $cur.fissure
            if ($m.Groups['relic'].Success) { $r = $m.Groups['relic'].Value; if (@($f.relics) -notcontains $r) { $f.relics = @($f.relics) + @($r) } }
            elseif ($m.Groups['fisround'].Success) { $f.rounds++ }
            elseif ($m.Groups['fisreward'].Value -match '^/Lotus/') { $f.rewards = @($f.rewards) + @($m.Groups['fisreward'].Value) }
            continue
        }
        if ($m.Groups['spytotal'].Success) {
            # Written after each vault; the last one is the mission's total.
            $cur.objective = [ordered]@{ kind = 'spy'; vaults = [int]$m.Groups['spytotal'].Value; cracked = [int]$m.Groups['spycracked'].Value; failed = [int]$m.Groups['spyfailed'].Value }
            continue
        }
        if ($m.Groups['state'].Success) {
            $st = $m.Groups['state'].Value
            if ($st -eq 'SS_STARTED') { $cur.missionStartedAt = $t; if ($null -eq $cur.spawnedAt) { $cur.spawnedAt = $t } }   # (parser 24) the first one: the players are in
            elseif ($st -eq 'SS_ENDED') { $cur.ended = $true; if ($cur.missionStartedAt) { $cur.inMissionMs += ($t - $cur.missionStartedAt); $cur.missionStartedAt = $null } }
            continue
        }
        if ($m.Groups['iface'].Success) {
            # (2026-12-18) The last part of the screen's path, cut out in place (Split-Path is a cmdlet: about 50 KB made
            # for each screen); a path of only slashes still goes to Split-Path, which reads it otherwise.
            $iv = $m.Groups['iface'].Value; $tv = $iv.TrimEnd([char]'/')
            $leaf = $(if ($tv.Length -gt 0) { $tv.Substring($tv.LastIndexOf([char]'/') + 1) } else { Split-Path $iv -Leaf })
            if ($cur.screens.ContainsKey($leaf)) { $cur.screens[$leaf]++ } else { $cur.screens[$leaf] = 1 }
        }
    }
    if ($snapAt -ge 0 -and $snapAt -eq $allM.Count -and $snapAt -ge $fromMi) { & $keepAt $snapAt }
    # (2026-12-18) why the next reading will have nothing to go on from, for /api/perf (Update-PantheonEeLogRead)
    if ($scanId -gt 0 -and -not $script:EeParseKept -and -not $script:EeParseWhy) { $script:EeParseWhy = $(if ($snapAt -lt 0) { 'nothing kept: the search kept no matches' } else { 'nothing kept' }) }
    # The last activity is still running when the log was read: its time so far counts up to the last line.
    if ($cur -and $cur.missionStartedAt) { $cur.inMissionMs += ($lastT - $cur.missionStartedAt); $cur.missionStartedAt = $null }
    if ($cur) { $cur.durationMs = $lastT - $cur.startedAt }
    foreach ($a in $activities) {
        # (2026-12-18, the session-records rework 1b) Two calls a place were most of this pass (a call is about 30 KB
        # made; on a 54 MB log 2,758 places, 200 MB): the evidence test is read in place (the same steps as
        # Test-PantheonEeMissionEvidence on a dictionary), and the kind kept by what it is worked out from (the level,
        # node, mission type, hub and evidence: Get-PantheonEeActivityKind reads nothing else).
        $ev = $false
        $v = $null; if ($a.Contains('missionType')) { $v = $a['missionType'] }; $tv = [string]$v
        if ($tv -ne 'MT_PVP' -and [regex]::IsMatch($tv, '^MT_\w+$', 'IgnoreCase')) { $ev = $true }
        if (-not $ev) { $v = $null; if ($a.Contains('info')) { $v = $a['info'] }
            if ($v -is [System.Collections.IDictionary] -and $v.Contains('missionType')) { $tv = [string]$v['missionType']; if ($tv -ne 'MT_PVP' -and [regex]::IsMatch($tv, '^MT_\w+$', 'IgnoreCase')) { $ev = $true } } }
        if (-not $ev) { $v = $null; if ($a.Contains('outcome')) { $v = $a['outcome'] }; if ($v) { $ev = $true } }
        if (-not $ev) { $v = $null; if ($a.Contains('creditsReward')) { $v = $a['creditsReward'] }; if ($null -ne $v) { $ev = $true } }
        if (-not $ev -and $a.Contains('used')) { foreach ($u in $a['used']) { if ($u) { $ev = $true; break } } }
        $kk = [string]$a.level + "`n" + [string]$a.node + "`n" + [string]$a.missionType + "`n" + [string]$a.hub + "`n" + $(if ($ev) { '1' } else { '0' })
        $kind = $null
        if (-not $script:EeKindOf.TryGetValue($kk, [ref]$kind)) {
            $kind = Get-PantheonEeActivityKind -Level $a.level -Node $a.node -MissionType $a.missionType -Hub $a.hub -Evidence $ev
            if ($script:EeKindOf.Count -gt 20000) { $script:EeKindOf.Clear() }; $script:EeKindOf[$kk] = $kind
        }
        $a.kind = $kind
        if (@('orbiter', 'hub', 'dojo', 'other') -contains $a.kind) { $a.steelPath = $null }
        # (parser 22) A Nightwalk is not Steel Path (the owner's word), though the game names it " - THE STEEL PATH" when
        # the star chart is on the Steel Path: it has no level aura, and its enemies' levels are a normal mission's.
        if ($a.kind -eq 'nightwalk') { $a.steelPath = $false; $a.steelPathEvidence = @(); if ($a.mode -eq 'THE STEEL PATH') { $a.mode = $null } }
        # (2026-12-18) Most places have no screen or one: no pipeline for them (three cmdlets, about 150 KB made).
        $sc = $a.screens.Count
        if ($sc -eq 0) { $a.screens = @() }
        elseif ($sc -eq 1) { foreach ($e in $a.screens.GetEnumerator()) { $a.screens = @([ordered]@{ name = $e.Key; count = [int]$e.Value }) } }
        else { $a.screens = @($a.screens.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 12 | ForEach-Object { [ordered]@{ name = $_.Key; count = [int]$_.Value } }) }
        $a.Remove('missionStartedAt')
        if ($a.objective -and $a.objective.kind -eq 'defense') {
            # (parser 30) what each wave sent in; what it announced where the log has no numbers (Perita's Defense, a
            # squad member's log, an extract kept before parser 30, which wrote every number as 0)
            # (parser 32) enemiesAnnounced marks a sum with an announced number in it: the page says "announced" then.
            $sum = 0; $said = $false
            foreach ($wk in $a.objective.waveTotals.Keys) { $sent = [int]$a.objective.waveSent[$wk]; if ($sent -gt 0) { $sum += $sent } else { $sum += [int]$a.objective.waveTotals[$wk]; $said = $true } }
            $a.objective.enemies = $sum; if ($said -and $sum -gt 0) { $a.objective['enemiesAnnounced'] = $true }
            foreach ($wk in 'waveTotals', 'waveSent', 'waveNow') { $a.objective.Remove($wk) }
        }
    }
    # Layer 2: the checks every read runs over its own result, correcting what the evidence settles and
    # flagging what it does not (each activity's `checks`).
    $checkSummary = Repair-PantheonEeActivities -Activities $activities -LogEndedAt $lastT
    # (s59) Every hub writes "for mission MT_PVP" when the game sets it up: that is not the stay's mission type.
    foreach ($a in $activities) { $a.Remove('ended'); $a.Remove('resultLines'); if ($a.kind -eq 'hub' -and $a.missionType -eq 'MT_PVP') { $a.missionType = $null }
        # (s59) A hub stay the game did not name (after a mission, a Ringway ride, a return from the star chart): this log's name, or the Tau table's.
        if ($a.kind -eq 'hub' -and -not $a.name -and $a.node) { $hubCode = [string]$a.node -replace '_HUB$', ''; if ($hubCode -eq 'DeimosHub' -and [string]$a.level -match '/EntratiLabHub') { $hubCode = 'EntratiLabHub' }; $nm = $placeNames[$hubCode]; if ($nm) { $a.name = $nm[0]; $a.planet = $nm[1] } } }
    # (parser 21) A drive is named after the two hubs its road joins ("Manifold 90-BF to Lastbloom Lounge"). It has no
    # node on the star chart (the owner, 2026-12-15: "They are 'missions', but they traverse players between hubs on
    # Fornax"; DE's region list has none either) and the game writes no name for it; `node` holds the road's own id
    # from its settings. The road's level says which hubs they are (".../TauFornax/DocksToCasinoRingway/..." for
    # FornaxDocksHub1 and FornaxCasinoHub; on the owner's logs of 2026-12-13 to 15 every drive left the first and
    # came out in the second). A road not named so is named after the stay before it and the stay after it. A drive
    # with an end that neither tells keeps no name.
    foreach ($drv in $drives) {
        $ride = $drv.ride
        if ($ride.name) { continue }
        $hubA = $null; $hubB = $null
        $roadWords = [regex]::Match([string]$ride.level, '/([A-Za-z]+?)To([A-Z][A-Za-z]*?)Ringway/')
        if ($roadWords.Success) {
            foreach ($hubKey in @($placeNames.Keys)) {
                if ($hubKey -cmatch ('^[A-Za-z]*' + $roadWords.Groups[1].Value + 'Hub\d*$')) { $hubA = $placeNames[$hubKey] }
                if ($hubKey -cmatch ('^[A-Za-z]*' + $roadWords.Groups[2].Value + 'Hub\d*$')) { $hubB = $placeNames[$hubKey] }
            }
        }
        if (-not $hubA -and $drv.from -and $drv.from.name) { $hubA = @($drv.from.name, $drv.from.planet) }
        if (-not $hubB -and $drv.to -and $drv.to.name) { $hubB = @($drv.to.name, $drv.to.planet) }
        if ($hubA -and $hubB) { $ride.name = [string]$hubA[0] + ' to ' + [string]$hubB[0]; $ride.planet = $(if ($hubA[1]) { $hubA[1] } else { $hubB[1] }) }
    }
    # Missions: activities away from the orbiter and hubs (star chart, Railjack, open worlds, Duviri, quests).
    # (rework 1b) A loop, not a filter (a filter's call for each place is about 30 KB made): the same places in order.
    $ml = [System.Collections.ArrayList]::new(); foreach ($a in $activities) { if ($script:EeMissionKinds -contains $a.kind) { [void]$ml.Add($a) } }
    $missions = @($ml)

    $trades = @(ConvertFrom-PantheonEeTrades -Text $Text -StartMs $startMs -EveryLine:$EveryLine)

    # (s59, plan 43) The Descendia's checkpoints: when, the floor, and whether the run it belongs to (the last
    # MT_DESCENT mission started before it) was on the Steel Path. The line's other two numbers are kept as written [?].
    $checkpoints = [System.Collections.ArrayList]::new()
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $script:EeCheckpointRx -EveryLine:$EveryLine)) {
        # (parser 26) Kind 8 is a crown given in a mission, most likely for a Solaris prisoner on a Corpus ship: it counts for
        # the mission, and is no floor of the Descendia.
        $crown = $m.Groups[2].Value -eq '8'
        $cpAt = $startMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)   # (& $at, inline: a call a line is about 30 KB made)
        $run = $null
        if ($crown) {
            foreach ($a in $missions) { if ($null -ne $a['startedAt'] -and [long]$a['startedAt'] -le $cpAt -and (-not $a['endedAt'] -or $cpAt -le [long]$a['endedAt'])) { $run = $a } }
            if ($run) { $run['prisonersFreed'] = [int]$run['prisonersFreed'] + 1 }
            continue
        }
        # (parser 27) Other missions save their own way (kind 6 in Railjack, 2026-12-24): the Descendia's kind is 1; another
        # kind counts only when the last mission begun is a Descendia run.
        $lastBegun = $null
        foreach ($a in $activities) {
            if ($null -eq $a['startedAt'] -or [long]$a['startedAt'] -gt $cpAt) { continue }
            if ($a['missionType'] -eq 'MT_DESCENT') { $run = $a }
            if ($script:EeMissionKinds -contains $a.kind) { $lastBegun = $a }
        }
        if ($m.Groups[2].Value -ne '1' -and (-not $lastBegun -or $lastBegun['missionType'] -ne 'MT_DESCENT')) { continue }
        [void]$checkpoints.Add([ordered]@{ at = $cpAt; floor = [int]$m.Groups[3].Value; a = [int]$m.Groups[2].Value; c = [int]$m.Groups[4].Value
            steelPath = $(if ($run) { [bool]$run['steelPath'] } else { $null }) })
    }

    # (s59) The Recall missions' runs, one from each "MasterInit!" (see the pattern): { at, timerStartAt, timerEndAt,
    # objectives: [{ kind ("SupplyBeacon", from the objective's path), startedAt, doneAt, primes }], primeFights (the
    # DEFEAT_PRIME states' times), focusUpgrades (the last count), upgrade (/Lotus/Upgrades/Tau/...), finale: { tag,
    # startedAt, rounds: [{ name ("ROUND 1", "FINAL ROUND"), startedAt, endedAt, bosses }], completeAt }, completedAt }.
    # A Prime is kept with the objective that was running when it came in (TMW) or with its finale round (Boss).
    # Each run is then laid on the mission it happened in (`tau` on the activity).
    $recallRuns = [System.Collections.ArrayList]::new()
    $run = $null; $obj = $null; $round = $null
    $tauRx = $script:EeTauRx
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $tauRx -EveryLine:$EveryLine)) {
        $tt = $startMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)   # (& $at, inline: a call a line is about 30 KB made)
        if ($m.Groups['tauinit'].Success) {
            $run = [ordered]@{ at = $tt; timerStartAt = $null; timerEndAt = $null; objectives = ([System.Collections.ArrayList]::new()); primeFights = ([System.Collections.ArrayList]::new())
                focusUpgrades = 0; upgrade = $null; finale = $null; completedAt = $null }
            [void]$recallRuns.Add($run); $obj = $null; $round = $null; continue
        }
        if (-not $run) { continue }
        if ($m.Groups['taustate'].Success) {
            switch ($m.Groups['taustate'].Value) {
                'TIMER_START' { if (-not $run.timerStartAt) { $run.timerStartAt = $tt } }
                'TIMER_EXPIRED' { $run.timerEndAt = $tt }
                'DEFEAT_PRIME' { [void]$run.primeFights.Add($tt) }
                'COMPLETED' { $run.completedAt = $tt }
            }
            continue
        }
        if ($m.Groups['tauobj'].Success) {
            $kind = (($m.Groups['tauobj'].Value -split '/')[-1]) -replace '\d+$', '' -replace 'Objective$', ''
            $obj = [ordered]@{ kind = $kind; startedAt = $tt; doneAt = $null; primes = ([System.Collections.ArrayList]::new()) }
            [void]$run.objectives.Add($obj); continue
        }
        if ($m.Groups['taudone'].Success) { if ($obj -and -not $obj.doneAt) { $obj.doneAt = $tt }; continue }
        if ($m.Groups['taufocus'].Success) { $run.focusUpgrades = [Math]::Max([int]$run.focusUpgrades, [int]$m.Groups['taufocus'].Value); continue }
        if ($m.Groups['tauupg'].Success) { if (-not $run.upgrade) { $run.upgrade = [string]$m.Groups['tauupg'].Value }; continue }
        if ($m.Groups['taufin'].Success) { $run.finale = [ordered]@{ tag = [string]$m.Groups['taufin'].Value; startedAt = $tt; rounds = ([System.Collections.ArrayList]::new()); completeAt = $null }; continue }
        if ($m.Groups['tauarena'].Success) {
            if (-not $run.finale) { $run.finale = [ordered]@{ tag = $null; startedAt = $tt; rounds = ([System.Collections.ArrayList]::new()); completeAt = $null } }
            $st = $m.Groups['tauarena'].Value
            if ($st -match '^((?:FINAL )?ROUND(?: \d+)?) STARTING$') { $round = [ordered]@{ name = $matches[1]; startedAt = $tt; endedAt = $null; bosses = ([System.Collections.ArrayList]::new()) }; [void]$run.finale.rounds.Add($round) }
            elseif ($st -match ' ENDING$') { if ($round) { $round.endedAt = $tt } }
            elseif ($st -eq 'ENCOUNTER COMPLETE') { $run.finale.completeAt = $tt; $round = $null }
            continue
        }
        if ($m.Groups['tauprime'].Success) {
            # (not $who: that holds the player's name from the login line, kept as the session's displayName)
            $prime = [string]$m.Groups['tauprime'].Value
            if ($m.Groups['tauprimek'].Value -eq 'Boss') { if ($round -and -not $round.endedAt -and -not $round.bosses.Contains($prime)) { [void]$round.bosses.Add($prime) } }
            elseif ($obj -and -not $obj.primes.Contains($prime)) { [void]$obj.primes.Add($prime) }
        }
    }
    foreach ($r in $recallRuns) {
        $r.objectives = @($r.objectives | ForEach-Object { $_.primes = @($_.primes); $_ }); $r.primeFights = @($r.primeFights)
        if ($r.finale) { $r.finale.rounds = @($r.finale.rounds | ForEach-Object { $_.bosses = @($_.bosses); $_ }) }
        $hit = $null
        foreach ($a in $activities) { if ($a['missionType'] -eq 'MT_TAU_WAR' -and $null -ne $a['startedAt'] -and [long]$a['startedAt'] -le [long]$r.at + 60000) { $hit = $a } }
        if ($hit) { $hit['tau'] = $r }
    }

    # (s59) Bounties, one from each "Starting job" (see the pattern): { at, name ("MASTER'S VOICE (NARMER)"), job (its
    # game path, without the tier, hub and world-state id), syndicate (the folder after Jobs/), tier, hub, stages: [{
    # kind ("DroneDefense": the encounter's name after "Dynamic"), path, primedAt, startedAt (its encounter starting),
    # doneAt, status ('succeeded', 'failed' or the game's ES_ word), bonus (true/false), standing (the running total
    # after it) }], standing (the last) }. Each is laid on the mission it was played in (`jobs` on the activity: an
    # open-world visit can hold more than one bounty).
    $bounties = [System.Collections.ArrayList]::new()
    # The bounty's total is the standing line after its mission's end (or its last stage's): a later mission's own
    # standing lines must not change it (0.1.34 let an Archon Hunt played after a bounty overwrite its total).
    $job = $null; $stage = $null; $chosen = $null; $ending = $false; $ended = $false
    $jobRx = $script:EeJobRx
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $jobRx -EveryLine:$EveryLine)) {
        $jt = $startMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)   # (& $at, inline: a call a line is about 30 KB made)
        if ($m.Groups['jobid'].Success) {
            $id = [string]$m.Groups['jobid'].Value
            $chosen = [ordered]@{ job = $id; tier = $null; hub = $null }
            if ($id -match '^(.+?)_(\d+)_([A-Za-z][A-Za-z0-9]*)(?:_[0-9A-Fa-f]+)?$') { $chosen = [ordered]@{ job = $matches[1]; tier = [int]$matches[2]; hub = $matches[3] } }
            continue
        }
        if ($m.Groups['jobname'].Success) {
            $syn = $null
            if ($chosen -and $chosen.job -match '/Jobs/([A-Za-z0-9_]+)/') { $syn = $matches[1] }
            $job = [ordered]@{ at = $jt; name = ([string]$m.Groups['jobname'].Value).Trim(); job = $(if ($chosen) { $chosen.job } else { $null }); syndicate = $syn
                tier = $(if ($chosen) { $chosen.tier } else { $null }); hub = $(if ($chosen) { $chosen.hub } else { $null }); stages = ([System.Collections.ArrayList]::new()); standing = $null }
            [void]$bounties.Add($job); $stage = $null; $ending = $false; $ended = $false; continue
        }
        if (-not $job) { continue }
        if ($m.Groups['outcome'].Success) { if (-not $ended) { $ending = $true }; continue }
        if ($m.Groups['jobstage'].Success) {
            $path = [string]$m.Groups['jobstage'].Value; $leaf = ($path -split '/')[-1]
            $kind = $(if ($leaf -match 'Dynamic([A-Za-z0-9_]+)$') { $matches[1] } else { $leaf })
            $stage = [ordered]@{ kind = $kind; path = $path; primedAt = $jt; startedAt = $null; doneAt = $null; status = $null; bonus = $null; standing = $null }
            [void]$job.stages.Add($stage); continue
        }
        if (-not $stage) { continue }
        if ($m.Groups['jobenc'].Success) { if (-not $stage.startedAt -and $m.Groups['jobenc'].Value -eq $stage.path) { $stage.startedAt = $jt }; continue }
        if ($m.Groups['jobst'].Success) {
            if (-not $stage.status) {
                $st = [string]$m.Groups['jobst'].Value
                $stage.status = $(switch ($st) { 'ES_SUCCEEDED' { 'succeeded' } 'ES_FAILED' { 'failed' } default { $st } }); $stage.doneAt = $jt
            }
            continue
        }
        if ($m.Groups['jobbonus'].Success) { if ($stage.status -and $null -eq $stage.bonus) { $stage.bonus = ($m.Groups['jobbonus'].Value -eq 'true') }; continue }
        if ($m.Groups['synd'].Success) {
            if ($ended) { continue }
            if ($stage.doneAt -and $null -eq $stage.standing) { $stage.standing = [int]$m.Groups['synd'].Value; $job.standing = $stage.standing }
            if ($ending) { $job.standing = [int]$m.Groups['synd'].Value; $ending = $false; $ended = $true }
        }
    }
    foreach ($b in $bounties) {
        $b.stages = @($b.stages)
        $hit = $null
        foreach ($a in $activities) { if ($a['missionType'] -and $a['missionType'] -ne 'MT_PVP' -and $null -ne $a['startedAt'] -and [long]$a['startedAt'] -le [long]$b.at + 60000) { $hit = $a } }
        if ($hit) {
            if (-not $hit.Contains('jobs') -or -not $hit['jobs']) { $hit['jobs'] = ([System.Collections.ArrayList]::new()) }
            [void]$hit['jobs'].Add($b)
        }
    }
    foreach ($a in $activities) { if ($a.Contains('jobs') -and $a['jobs']) { $a['jobs'] = @($a['jobs']) } }

    $purchases = @(ConvertFrom-PantheonEePurchases -Text $Text -StartMs $startMs -EveryLine:$EveryLine)
    # (2026-12-25) The Nightwave acts finished: { key (SeasonDailyPlayEmote), at }, for Kairos's checklist until the
    # account's next copy has them.
    $acts = [System.Collections.ArrayList]::new()
    foreach ($m in (Get-PantheonEeMatches -Text $Text -Pattern $script:EeActRx -EveryLine:$EveryLine)) {
        [void]$acts.Add([ordered]@{ key = $m.Groups[2].Value; at = ($startMs + [long][Math]::Round([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)) })
    }

    return [pscustomobject]@{ startedAt = $startMs; endedAt = $lastT; build = $build; displayName = $who; inventoryRefreshes = @($refreshes); activities = @($activities); missions = @($missions); trades = @($trades)
        parserVersion = $script:EeParserVersion; checks = $checkSummary; arbitration = $arbitration
        conquests = @(ConvertFrom-PantheonEeConquests -Text $Text -StartMs $startMs -EveryLine:$EveryLine)
        checkpoints = @($checkpoints); purchases = @($purchases); recalls = @($recallRuns); bounties = @($bounties); acts = @($acts) }
}

# (s59) The Tau hubs' names and planets as the game writes them in "Cached mission name=Elder Rustgarden (FORNAX)
# (FornaxJunkyardHub2)" (the owner's logs, 2026-12-08/09). A hub is named so only when it is picked on the star chart,
# and DE's ExportRegions has no Tau hubs, so a stay reached after a mission or a Ringway ride is named from here when
# the log itself does not name it.
# (2026-12-18, the session-records rework) The names come from Pantheon's curated table, app\data\labels.json, the one
# the page and the live reader name places from (each name there has its public source); only the planet, as the log
# writes it in a hub's "Cached mission name" line, is kept here. When the table cannot be read, no hub is named from
# here (the log's own names still are). Natahgasa's hub (PraghasaHUB3, Update 45) is written "(Fornax)" in its line
# (pantheon-notes design/vendor-natahgasa.md).
function Get-PantheonEeHubLabel {
    param($Names, [string]$Code)
    if ($Names -and $Names.PSObject.Properties[$Code] -and $Names.$Code.name) { return [string]$Names.$Code.name }
    return $null
}
$script:EeHubNames = @{}
try {
    $eeLabels = ([IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\labels.json'), [System.Text.UTF8Encoding]::new($false)) | ConvertFrom-Json).names
    $script:EeHubNames = @{ FornaxDocksHub1 = @((Get-PantheonEeHubLabel $eeLabels 'FornaxDocksHub1'), 'FORNAX'); FornaxJunkyardHub2 = @((Get-PantheonEeHubLabel $eeLabels 'FornaxJunkyardHub2'), 'FORNAX'); FornaxCasinoHub = @((Get-PantheonEeHubLabel $eeLabels 'FornaxCasinoHub'), 'FORNAX'); PeritaHub = @((Get-PantheonEeHubLabel $eeLabels 'PeritaHub'), 'Perita'); PraghasaHUB3 = @((Get-PantheonEeHubLabel $eeLabels 'PraghasaHUB3'), 'Fornax')
        # (2026-12-25) Hubs whose stays were kept without a name when come back to after a mission; the log gives no planet then.
        ZarimanHub = @((Get-PantheonEeHubLabel $eeLabels 'ZarimanHub'), $null); EntratiLabHub = @((Get-PantheonEeHubLabel $eeLabels 'EntratiLabHub'), 'Deimos'); '1999Hub' = @((Get-PantheonEeHubLabel $eeLabels '1999Hub'), $null); JadeShadows2HUB = @((Get-PantheonEeHubLabel $eeLabels 'JadeShadows2HUB'), 'Uranus') }
    foreach ($k in @($script:EeHubNames.Keys)) { if (-not $script:EeHubNames[$k][0]) { $script:EeHubNames.Remove($k) } }
} catch { $script:EeHubNames = @{} }
Remove-Variable -Name eeLabels -Scope Script -ErrorAction SilentlyContinue
$script:EeParserVersion = 35         # 35 (2026-12-27): a gift bought in the Market is kept as a purchase, with how many and its price. 34 (2026-12-27): every item of an alert's fixed reward, not the first alone; a purchase whose item is written without /StoreItems/ (Kuva at the Circuit's shop). 33 (2026-12-26): a Defense's enemies are marked when they are the announced number; a squad member's mission whose host left is joined from the kept lines too, where they don't name the change of host. 32 (2026-12-26): what is bought in the Market is no longer given to the shop whose list loads behind it. 31 (2026-12-26): a mission whose host left stays one mission; each Icebind run is a mission; the end of a mission with no extraction line; lines that begin with "!" are read. 30 (2026-12-26): a Deep Archimedea's first mission takes its settings though it was picked under another node; a Defense's enemies are those sent in, not those announced. 29 (2026-12-26): a Deep or Temporal Archimedea mission's run and its place in it (conquest), and an Archon Hunt's step (sortieTag). 28 (2026-12-25): Baro Ki'Teer's sealed box ends with its own screen (TreasureBoxReveal) and is a purchase done; Baro is named as the vendor. 27 (2026-12-25): a mission left after the menu's progress screen wrote "Mission Succeeded" is aborted, and a Railjack mission's saves are no Descendia floors. 26 (2026-12-25): a Crossfire names both factions (Grineer and Corpus); a crown given for a prisoner is counted (prisonersFreed) and is no Descendia floor. 25 (2026-12-25): a Railjack mission's warp tunnel is no dojo, and enemy types with a number in their name (JS2MIceCaveMaw) are counted; a purchase's vendor when the log has only the voice line that opens the shop; the Chrysalith, the Sanctum Anatomica, the Hollvania mall and Pontis Tower named when come back to. 24 (2026-12-25): when the players were in the mission (spawnedAt: the first SS_STARTED, or the intro film's end) and a mission left on foot (extractAt, extractPos), for the map. 23 (2026-12-18): a squad member's "Client finished loading" is a level load (a joined mission was time on the ship). 22 (2026-12-18): a Nightwalk (MT_NIGHT_WALK) is a kind of its own and not Steel Path. 21 (2026-12-15): a mission started from a hub gets its settings ("Host entering plains": Steel Path, faction, enemy levels), a drive on the Ringway is a mission of its own named after its two hubs, standing is the last figure written, and a mission whose start was not read has no Steel Path answer. 20 (2026-12-12): Defense names and levels (enemyInfo), allied Lich, Kuva siphons. 19: a lettered type keeps its letter (the Hokra brothers), Primes counted. 18: every creature a mission makes, by type (enemies). 17 (s59): a Defense half wave ("Starting wave 2.5", Perita) counts its enemies; a Tau hub is named when the log does not name it ($script:EeHubNames), and a hub stay keeps no MT_PVP; 16 (s59): a Ringway ride between Fornax hubs ends the stay, and each hub gets its own; 15 (s59): store items under /Lotus/Types/StoreItems/ seen, and a purchase window closed without buying no longer takes the next vendor's purchase; 14 (s59): a bounty's total standing no longer taken from a later mission; 13 (s59): the bounties, stage by stage; 12 (s59): the player's name no longer overwritten by a Recall's Primes (0.1.32 saved such sessions under a Prime's name, so they matched no account); 11 (s59): the Recalls' objectives, Primes and finale; 10 (s59): pack counts and the priced purchase question; 9 (s59): purchases from vendors; 8 (s59, plan 43): the Descendia's checkpoints; 7 (s58): the Archimedea setup (conquests); 1: before the five layers (2026-11-24); 3: a hub reached without a level load; 4 (s58): objectives, rewards committed, extraction; 5 (s58): endless rewards and rotations, Void Cascade, fissures, lost conduits, the Arbitration bonus; 6 (s58): Disruption conduits held per round; a saved session older than this is read again
$script:EeIntroFilmMs = 16000       # (parser 24) an intro film ends this soon after SS_STARTED at the latest (14.8 s seen)
$script:EeResultsGraceMs = 180000   # results written up to 3 minutes after leaving a mission still belong to it
$script:EeMissionKinds = @('mission', 'open world', 'railjack', 'duviri', 'quest', 'nightwalk')
# (2026-12-25) A Railjack mission starts in its warp tunnel, "/Lotus/Levels/Railjack/TC19Demo/VoidRMWarpTunnelDojo":
# no dojo (the mission was kept as one, and its result given to the hub before it).
$script:EeDojoLevelRx = '(?i)/Clan|(?<!WarpTunnel)Dojo'
$script:EeHubLevelRx = '/Hub/|HUB|Hub\.level|LabHub|(?i)/[A-Za-z]*Hub/'
$script:EeNotHubLevelRx = '(?i)/Hub/Prefabs/|SolarMap'   # the orbiter's dioramas and star chart load from /Levels/Hub/

# (2026-12-18, the session-records rework) Each level's family, by its name as written: a log loads the same levels
# again and again, and each reading reads them all again.
$script:EeFamilyOf = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::Ordinal)
$script:EeKindOf = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::Ordinal)   # (rework 1b) a place's kind by what it is worked out from
function Get-PantheonEePlaceFamily {
    # Layer 1: the family of place a level belongs to (ship, dojo, drydock, hub, openworld, mission). A change of
    # family away from a finished mission is a new place, even with no mission name written before it.
    param([string]$Level)
    $l = [string]$Level
    if ($l -match '/PlayerShip/') { return 'ship' }
    if ($l -match $script:EeDojoLevelRx) { return 'dojo' }
    if ($l -match '(?i)DryDock') { return 'drydock' }
    if ($l -match $script:EeHubLevelRx -and $l -notmatch $script:EeNotHubLevelRx) { return 'hub' }
    if ($l -match '(?i)Landscape|Eidolon|OrbVallis|CambionDrift|ZarimanOpen') { return 'openworld' }
    return 'mission'
}

function Test-PantheonEeMissionEvidence {
    # Layer 1: whether an activity carries a mission's own evidence: a mission type from its settings or its
    # "for mission MT_X" line (hubs write MT_PVP there: not evidence), or end-of-mission results.
    param($Activity)
    $a = $Activity
    if ($a -is [System.Collections.Specialized.OrderedDictionary] -or $a -is [hashtable]) {
        # (2026-12-18, the session-records rework) The parser's own places: the same steps, each field read from the
        # dictionary in place (Get-PantheonEeField, and a filter, cost a call each: about 30 KB made, for every place).
        $v = $null; if ($a.Contains('missionType')) { $v = $a['missionType'] }
        $types = @([string]$v)
        $info = $null; if ($a.Contains('info')) { $info = $a['info'] }
        if ($info -is [System.Collections.IDictionary] -and $info.Contains('missionType')) { $types += [string]$info['missionType'] }
        foreach ($t in $types) { if ($t -match '^MT_\w+$' -and $t -ne 'MT_PVP') { return $true } }
        $v = $null; if ($a.Contains('outcome')) { $v = $a['outcome'] }; if ($v) { return $true }
        $v = $null; if ($a.Contains('creditsReward')) { $v = $a['creditsReward'] }; if ($null -ne $v) { return $true }
        if ($a.Contains('used')) { foreach ($u in $a['used']) { if ($u) { return $true } } }
        return $false
    }
    $types = @([string](Get-PantheonEeField $a 'missionType'))
    $info = Get-PantheonEeField $a 'info'
    if ($info -is [System.Collections.IDictionary] -and $info.Contains('missionType')) { $types += [string]$info['missionType'] }
    foreach ($t in $types) { if ($t -match '^MT_\w+$' -and $t -ne 'MT_PVP') { return $true } }
    if (Get-PantheonEeField $a 'outcome') { return $true }
    if ($null -ne (Get-PantheonEeField $a 'creditsReward')) { return $true }
    if (@(Get-PantheonEeField $a 'used' | Where-Object { $_ }).Count -gt 0) { return $true }
    return $false
}

function Add-PantheonEeCheck {
    param($Activity, [string]$Rule, [string]$Action, [string]$Text)
    $Activity.checks = @(@($Activity.checks | Where-Object { $_ -and $_.rule -ne $Rule }) + @([ordered]@{ rule = $Rule; action = $Action; text = $Text }))
}

function Repair-PantheonEeActivities {
    # Layer 2: checks run over every read's own result. Each rule corrects what the evidence settles (action
    # 'corrected') and flags what it does not ('doubt'), on the activity's `checks`. Returns the counts.
    #   results-moved       end-of-mission results on a place that is not a mission go back to the mission before it
    #   kind-from-evidence  a place with a mission's own evidence (settings, results) is a mission, not a hub
    #   node                a node the star chart cannot know (a suffix left on it) is taken from the settings
    #   no-result           a mission the log went on past without any result (outcome, credits, XP) for it
    param($Activities, [long]$LogEndedAt = 0)
    $list = @($Activities)
    foreach ($a in $list) { if (-not $a.Contains('checks')) { $a.checks = @() } }
    # (2026-12-18, the session-records rework) "Is a mission" and "has results" are read in place, not by script
    # blocks called for every place (a call is about 30 KB made, a filter more): the same tests.
    #   a mission:    $script:EeMissionKinds -contains $x.kind
    #   has results:  an outcome, credits, standing, a gear entry that is something, or rewards given (true or false)
    for ($i = 0; $i -lt $list.Count; $i++) {
        $a = $list[$i]
        if ($script:EeMissionKinds -contains $a.kind) { continue }
        $res = [bool]($a.outcome -or $null -ne $a.creditsReward -or $null -ne $a.standingXp)
        if (-not $res) { foreach ($u in $a.used) { if ($u) { $res = $true; break } } }
        if (-not $res -and $a.Contains('rewardsGiven') -and $null -ne $a['rewardsGiven']) { $res = $true }
        if (-not $res) { continue }
        # Results on the orbiter, a hub or a dojo: they are the last mission's (its end screen).
        $target = $null
        for ($j = $i - 1; $j -ge 0; $j--) { if ($script:EeMissionKinds -contains $list[$j].kind) { $target = $list[$j]; break } }
        if ($target -and -not (Test-PantheonEeMissionEvidenceOwn $a)) {
            # Fill what the mission lacks; what it already has wins (the place's copy is the end screen again).
            $moved = $false
            if (-not $target.outcome -and $a.outcome) { $target.outcome = $a.outcome; $target.outcomeAt = $a.outcomeAt; $moved = $true }
            if ($null -eq $target.creditsReward -and $null -ne $a.creditsReward) { $target.creditsReward = $a.creditsReward; $moved = $true }
            if ($null -eq $target.standingXp -and $null -ne $a.standingXp) { $target.standingXp = $a.standingXp; $moved = $true }
            if (-not @($target.used | Where-Object { $_ }).Count -and @($a.used | Where-Object { $_ }).Count) { $target.used = @($a.used); $moved = $true }
            if ($null -eq (Get-PantheonEeField $target 'rewardsGiven') -and $null -ne (Get-PantheonEeField $a 'rewardsGiven')) { $target.rewardsGiven = $a.rewardsGiven; $moved = $true }
            $a.outcome = $null; $a.outcomeAt = $null; $a.creditsReward = $null; $a.standingXp = $null; $a.used = @()
            if ($a.Contains('rewardsGiven')) { $a.rewardsGiven = $null }
            if ($moved) { Add-PantheonEeCheck $target 'results-moved' 'corrected' ('Its end-of-mission results were written while in the next place (a ' + $a.kind + '); moved back to it.') }
        } elseif (-not (Test-PantheonEeMissionEvidenceOwn $a)) {
            Add-PantheonEeCheck $a 'results-moved' 'doubt' ('End-of-mission results on a ' + $a.kind + ' with no mission before it to give them to.')
        }
    }
    foreach ($a in $list) {
        if ($script:EeMissionKinds -contains $a.kind) { continue }
        # (rework 1b) The evidence test read in place for a dictionary (the parser's places), as in its B2 pass: the same
        # steps as Test-PantheonEeMissionEvidence, without a call for every place.
        $ev = $false
        if ($a -is [System.Collections.Specialized.OrderedDictionary] -or $a -is [hashtable]) {
            $v = $null; if ($a.Contains('missionType')) { $v = $a['missionType'] }; $tv = [string]$v
            if ($tv -ne 'MT_PVP' -and [regex]::IsMatch($tv, '^MT_\w+$', 'IgnoreCase')) { $ev = $true }
            if (-not $ev) { $v = $null; if ($a.Contains('info')) { $v = $a['info'] }
                if ($v -is [System.Collections.IDictionary] -and $v.Contains('missionType')) { $tv = [string]$v['missionType']; if ($tv -ne 'MT_PVP' -and [regex]::IsMatch($tv, '^MT_\w+$', 'IgnoreCase')) { $ev = $true } } }
            if (-not $ev) { $v = $null; if ($a.Contains('outcome')) { $v = $a['outcome'] }; if ($v) { $ev = $true } }
            if (-not $ev) { $v = $null; if ($a.Contains('creditsReward')) { $v = $a['creditsReward'] }; if ($null -ne $v) { $ev = $true } }
            if (-not $ev -and $a.Contains('used')) { foreach ($u in $a['used']) { if ($u) { $ev = $true; break } } }
        } else { $ev = Test-PantheonEeMissionEvidence $a }
        if (-not $ev) { continue }
        $was = $a.kind
        $a.kind = Get-PantheonEeActivityKind -Level $a.level -Node $a.node -MissionType $a.missionType -Hub $a.hub -Evidence $true
        if ($script:EeMissionKinds -contains $a.kind) { Add-PantheonEeCheck $a 'kind-from-evidence' 'corrected' ('Read as a ' + $was + ' at first; its own mission settings or results make it a ' + $a.kind + '.') }
        else { Add-PantheonEeCheck $a 'kind-from-evidence' 'doubt' ('A ' + $a.kind + ' with a mission''s settings or results.') }
    }
    foreach ($a in $list) {
        if (-not ($script:EeMissionKinds -contains $a.kind) -or -not $a.node -or [string]$a.node -match '^[A-Za-z]+\d*$') { continue }
        $loc = $(if ($a.info -is [System.Collections.IDictionary] -and $a.info.Contains('location')) { [string]$a.info['location'] } else { '' })
        if ($loc -match '^[A-Za-z]+\d*$') { $old = $a.node; $a.node = $loc; Add-PantheonEeCheck $a 'node' 'corrected' ('Node "' + $old + '" taken from its settings as ' + $loc + '.') }
        else { Add-PantheonEeCheck $a 'node' 'doubt' ('Node "' + $a.node + '" is not one the star chart knows.') }
    }
    for ($i = 0; $i -lt $list.Count - 1; $i++) {
        $a = $list[$i]
        if (-not ($script:EeMissionKinds -contains $a.kind) -or -not ($a.inMissionMs -gt 0)) { continue }
        $res = [bool]($a.outcome -or $null -ne $a.creditsReward -or $null -ne $a.standingXp)
        if (-not $res) { foreach ($u in $a.used) { if ($u) { $res = $true; break } } }
        if (-not $res -and $a.Contains('rewardsGiven') -and $null -ne $a['rewardsGiven']) { $res = $true }
        if ($res) { continue }
        Add-PantheonEeCheck $a 'no-result' 'doubt' 'The log went on past this mission without any result for it (no outcome, credits or XP).'
    }
    $c = 0; $d = 0
    foreach ($a in $list) { foreach ($k in @($a.checks)) { if ($k.action -eq 'corrected') { $c++ } else { $d++ } } }
    return [ordered]@{ corrected = $c; doubts = $d }
}

function Test-PantheonEeMissionEvidenceOwn {
    # A mission type of its own (settings or "for mission MT_X", not MT_PVP): results alone don't count here.
    param($Activity)
    if ($Activity -is [System.Collections.Specialized.OrderedDictionary] -or $Activity -is [hashtable]) {
        # (2026-12-18) The parser's own places: the fields read in place, as in Test-PantheonEeMissionEvidence.
        $v = $null; if ($Activity.Contains('missionType')) { $v = $Activity['missionType'] }
        $types = @([string]$v)
        $info = $null; if ($Activity.Contains('info')) { $info = $Activity['info'] }
        if ($info -is [System.Collections.IDictionary] -and $info.Contains('missionType')) { $types += [string]$info['missionType'] }
        foreach ($t in $types) { if ($t -match '^MT_\w+$' -and $t -ne 'MT_PVP') { return $true } }
        return $false
    }
    $types = @([string](Get-PantheonEeField $Activity 'missionType'))
    $info = Get-PantheonEeField $Activity 'info'
    if ($info -is [System.Collections.IDictionary] -and $info.Contains('missionType')) { $types += [string]$info['missionType'] }
    foreach ($t in $types) { if ($t -match '^MT_\w+$' -and $t -ne 'MT_PVP') { return $true } }
    return $false
}

function Get-PantheonEeActivityKind {
    # What kind of activity a loaded level was. Order matters: the most specific signs first.
    # Evidence (layer 1): the activity carries a mission's own evidence; a hub (a join, a hub-like node or level)
    # then never decides its kind, so a mission that ends straight into a hub stays a mission.
    param([string]$Level, [string]$Node, [string]$MissionType, [string]$Hub, [bool]$Evidence = $false)
    $l = [string]$Level
    if ($l -match '/PlayerShip/') { return 'orbiter' }
    if ($l -match $script:EeDojoLevelRx) { return 'dojo' }
    if ($l -match '(?i)Duviri' -or $Node -match '(?i)Duviri') { return 'duviri' }
    if ($Node -match '(?i)^CrewBattleNode') { return 'railjack' }
    # (parser 22, the owner: a Nightwalk is "Not Steel Path") The road between two Fornax hubs walked with Laika, no
    # combat (MT_NIGHT_WALK, a level ".../<HubA>To<HubB>NightWalk"): a kind of its own, before a hub, as it starts in one.
    if ($MissionType -eq 'MT_NIGHT_WALK' -or $l -match '(?i)NightWalk') { return 'nightwalk' }
    if (-not $Evidence -and ($Hub -or ($Node -match '(?i)hub(_hub)?$') -or ($l -match $script:EeHubLevelRx -and $l -notmatch $script:EeNotHubLevelRx))) { return 'hub' }
    # The dry dock without a mission in it is a place to stand, like a hub (a Railjack mission ends there).
    if ($l -match '(?i)DryDock' -and -not $Evidence) { return 'hub' }
    if ($l -match '(?i)RailjackInterior|DryDock') { return 'railjack' }
    if ($l -match '(?i)Landscape|Eidolon|OrbVallis|CambionDrift|ZarimanOpen') { return 'open world' }
    if ($l -match '(?i)Railjack|CrewShip') { return 'railjack' }
    if ($l -match '(?i)/Quest|QuestLevel|Cinematic') { return 'quest' }
    if (($MissionType -and $MissionType -ne 'MT_PVP') -or $l -match '/Proc/|/Levels/') { return 'mission' }
    return 'other'
}

function Get-PantheonEeSessionsDir { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'eelog') 'sessions') }
function Get-PantheonEeEvidenceDir { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'eelog') 'evidence') }

# ---------------------------------------------------------------------------------------------------------------
# (2026-12-19, data convergence step 2a) Each session belongs to an account, decided when it is read and kept with it:
# the session record's `accountKey`, and an index beside the sessions, <DataRoot>\eelog\session-accounts.json:
#   { v: 1, sessions: { "<startedAt>": { name, key, file } }, names: { "<login name, plain>": key } }
# `name` is the session's login name, `key` the account it is placed with now ('' while none can be told), `file` the
# key the session file itself carries ('' none). `names` are the login names learned for an account (below). The
# accounts are those Pantheon has (the list, and each account folder). Where a session goes
# (Resolve-PantheonEeAccountKey), in this order:
#   1. the account whose DE profile has that display name (compared without the platform symbol and spaces): DE's
#      name is the truth, and wins over the rules below;
#   2. else the key the session file carries (it was placed when it was read), else the account that login name was
#      learned for, else, when there is only one account, that one (and the name is learned for it, so a second
#      account added later does not take its sessions) -- but never an account whose DE profile names someone else.
# The placing is done again whenever the index is brought up to the files, so a profile linked, changed or put back
# moves a session as it says. A session no rule places keeps key '' (it is looked at again each time). Nothing is
# dropped: the newest 50 are kept per account, and 50 of those with no account. The index is a cache of what the
# session files hold and is made again from them when it is lost. Fornax's clues (Pantheon.Helper.psm1) use the
# same rule.
$script:EeIndexCache = $null   # @{ stamp; data }
$script:EeSessionKeyProblems = @{}   # session files Update-PantheonEeSessionAccounts found damaged (said once each)

function ConvertTo-PantheonEePlainName {
    # A login or display name compared as the game writes it in EE.log: no platform symbol (a private-use character), no
    # spaces, lower case.
    param([string]$Name)
    if (-not $Name) { return '' }
    $pua = '[\uE000-\uF8FF\s]'
    return (($Name -replace $pua, '').ToLowerInvariant())
}

function Get-PantheonEeIndexPath { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'eelog') 'session-accounts.json') }

function Read-PantheonEeIndex {
    # The index as @{ sessions = @{ startedAt -> @{ name; key; file } }; names = @{ plain -> key } } (empty when none).
    param($Settings)
    $path = Get-PantheonEeIndexPath -Settings $Settings
    $stamp = $path + '|' + (Get-PantheonFileStamp -Path $path)
    if ($script:EeIndexCache -and $script:EeIndexCache.stamp -ceq $stamp) { return $script:EeIndexCache.data }
    $data = @{ sessions = @{}; names = @{} }
    $doc = Read-PantheonJsonFile -Path $path
    if ($doc) {
        if ($null -ne $doc.PSObject.Properties['sessions'] -and $doc.sessions) {
            foreach ($p in $doc.sessions.PSObject.Properties) {
                if ($p.Name -notmatch '^\d+$') { continue }
                $v = $p.Value; $k = [string](Get-PantheonEeField $v 'key'); $fk = [string](Get-PantheonEeField $v 'file')
                $data.sessions[$p.Name] = @{ name = [string](Get-PantheonEeField $v 'name'); key = $(if ($k -match '^[0-9a-f]{64}$') { $k } else { '' }); file = $(if ($fk -match '^[0-9a-f]{64}$') { $fk } else { '' }); broken = [bool](Get-PantheonEeField $v 'broken') }
            }
        }
        if ($null -ne $doc.PSObject.Properties['names'] -and $doc.names) {
            foreach ($p in $doc.names.PSObject.Properties) { if ([string]$p.Value -match '^[0-9a-f]{64}$') { $data.names[$p.Name] = [string]$p.Value } }
        }
    }
    $script:EeIndexCache = @{ stamp = $stamp; data = $data }
    return $data
}

function Save-PantheonEeIndex {
    param($Settings, $Index)
    $path = Get-PantheonEeIndexPath -Settings $Settings
    $dir = Split-Path $path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $s = [ordered]@{}; foreach ($k in @($Index.sessions.Keys | Sort-Object { [long]$_ })) { $e = $Index.sessions[$k]; $s[$k] = [ordered]@{ name = $e.name; key = $e.key; file = $e.file; broken = [bool]$e.broken } }
    $n = [ordered]@{}; foreach ($k in @($Index.names.Keys | Sort-Object)) { $n[$k] = $Index.names[$k] }
    Write-PantheonJsonFile -Path $path -Json (([ordered]@{ v = 1; sessions = $s; names = $n }) | ConvertTo-Json -Depth 4 -Compress)
    $script:EeIndexCache = @{ stamp = ($path + '|' + (Get-PantheonFileStamp -Path $path)); data = $Index }
}

function Get-PantheonEePlaceContext {
    # What the placing goes by: the accounts Pantheon has (the list and the account folders) and the display name each
    # one's DE profile gives. -Told: a list told each profile read (the mission ledger's kept answer goes by them);
    # -TellOnly: told only, not taken apart (no names then).
    param($Settings, $Told = $null, [switch]$TellOnly)
    $keys = New-Object System.Collections.Generic.List[string]
    foreach ($a in @(Get-PantheonAccounts -Settings $Settings)) { if ($a -and [string]$a.key -match '^[0-9a-f]{64}$' -and -not $keys.Contains([string]$a.key)) { $keys.Add([string]$a.key) } }
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (Test-Path -LiteralPath $root) { foreach ($d in (New-Object IO.DirectoryInfo $root).GetDirectories()) { if ($d.Name -match '^[0-9a-f]{64}$' -and -not $keys.Contains($d.Name)) { $keys.Add($d.Name) } } }
    $byKey = @{}; $byName = @{}
    foreach ($k in $keys) {
        $plain = ConvertTo-PantheonEePlainName (Get-PantheonAccountDisplayName -Settings $Settings -Key $k -Told $Told -TellOnly:$TellOnly)
        if (-not $plain) { continue }
        $byKey[$k] = $plain
        $byName[$plain] = $(if ($byName.ContainsKey($plain)) { '' } else { $k })   # two accounts with one name: neither by rule 1
    }
    return @{ keys = @($keys); byKey = $byKey; byName = $byName }
}

function Resolve-PantheonEeAccountKey {
    # The account a login name belongs to ('' when none can be told), by the rules above. -Hint: the key the session
    # file carries. -Index: the index to learn into (the caller saves it); without it the index this runspace holds is
    # learned into, and saved only where the index is written (a reading of EE.log, Update-PantheonEeSessionAccounts):
    # placing a name never writes. -Context: Get-PantheonEePlaceContext's, when placing many.
    param($Settings, [string]$DisplayName, $Index = $null, [string]$Hint = '', $Context = $null)
    $plain = ConvertTo-PantheonEePlainName $DisplayName
    $ctx = $(if ($Context) { $Context } else { Get-PantheonEePlaceContext -Settings $Settings })
    if ($ctx.keys.Count -eq 0) { return '' }
    # A session with no login name (an old or hand-made one) is the only account's when it has no DE profile (as before
    # step 2a); none is learned for it.
    if (-not $plain) { if ($ctx.keys.Count -eq 1 -and -not $ctx.byKey.ContainsKey([string]$ctx.keys[0])) { return [string]$ctx.keys[0] }; return '' }
    if ($ctx.byName.ContainsKey($plain) -and $ctx.byName[$plain]) { return [string]$ctx.byName[$plain] }
    $own = ($null -eq $Index)
    if ($own) { $Index = Read-PantheonEeIndex -Settings $Settings }
    $k = ''; $learn = $false
    if ($Hint -match '^[0-9a-f]{64}$' -and $ctx.keys -contains $Hint) { $k = $Hint }
    elseif ($Index.names.ContainsKey($plain) -and $ctx.keys -contains $Index.names[$plain]) { $k = [string]$Index.names[$plain] }
    elseif ($ctx.keys.Count -eq 1) { $k = [string]$ctx.keys[0]; $learn = $true }
    if (-not $k) { return '' }
    if ($ctx.byKey.ContainsKey($k) -and $ctx.byKey[$k] -cne $plain) { return '' }   # that account's profile names someone else
    if ($learn) { $Index.names[$plain] = $k }
    return $k
}

function Read-PantheonEeSessionHead {
    # The login name and account key a session file holds, read from its first few KB (both sit near its start):
    # @{ name; key }, or $null when the file cannot be read.
    param([string]$Path)
    try {
        $fs = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        try { $buf = New-Object char[] 8192; $sr = New-Object IO.StreamReader($fs, $script:EeUtf8); $n = $sr.Read($buf, 0, $buf.Length); $head = New-Object string($buf, 0, $n) } finally { $fs.Dispose() }
    } catch { return $null }
    $name = ''
    $m = [regex]::Match($head, '"displayName"\s*:\s*("(?:[^"\\]|\\.)*")')
    if ($m.Success) { try { $name = [string]($m.Groups[1].Value | ConvertFrom-Json) } catch { $name = '' } }
    $k = [regex]::Match($head, '"accountKey"\s*:\s*"([0-9a-f]{64})"')
    return @{ name = $name; key = $(if ($k.Success) { $k.Groups[1].Value } else { '' }) }
}

function Update-PantheonEeSessionIndex {
    # Brings the index up to the session files: a file not in it is read (its first few KB), a session file gone leaves
    # it, and every session is placed again (a profile linked or changed moves it). Returns the index (held in this
    # runspace). -Save: written when anything changed (only the writers ask it: the reading of EE.log and
    # Update-PantheonEeSessionAccounts; a reader such as Get-PantheonEeSessionFileList never writes). -Context: as
    # Resolve-PantheonEeAccountKey's.
    param($Settings, $Context = $null, [switch]$Save)
    $index = Read-PantheonEeIndex -Settings $Settings
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    $files = @(); if (Test-Path -LiteralPath $dir) { $files = @((New-Object IO.DirectoryInfo $dir).GetFiles('*.json') | Where-Object { $_.BaseName -match '^\d+$' }) }
    $changed = $false
    $here = @{}
    foreach ($f in $files) {
        $here[$f.BaseName] = $true
        $was = $index.sessions[$f.BaseName]
        if ($was -and -not $was.broken) { continue }
        $h = Read-PantheonEeSessionHead -Path $f.FullName
        if (-not $h) { continue }
        # A file with no login name is taken apart once to tell an old nameless session from a damaged file: a damaged one
        # is looked at again each time, and every account's list holds it (it is met, and its error with it, as before).
        $broken = $false
        if (-not $h.name) { try { $null = [IO.File]::ReadAllText($f.FullName, $script:EeUtf8) | ConvertFrom-Json } catch { $broken = $true } }
        if ($was -and $was.name -ceq $h.name -and $was.file -ceq $h.key -and [bool]$was.broken -eq $broken) { continue }
        $index.sessions[$f.BaseName] = @{ name = $h.name; key = $h.key; file = $h.key; broken = $broken }
        $changed = $true
    }
    foreach ($k in @($index.sessions.Keys)) { if (-not $here.ContainsKey($k)) { $index.sessions.Remove($k); $changed = $true } }
    if ($index.sessions.Count -gt 0) {
        $ctx = $(if ($Context) { $Context } else { Get-PantheonEePlaceContext -Settings $Settings })
        $placed = @{}
        foreach ($k in @($index.sessions.Keys)) {
            $e = $index.sessions[$k]
            $memo = $e.name + '|' + $e.file
            if (-not $placed.ContainsKey($memo)) { $before = $index.names.Count; $placed[$memo] = Resolve-PantheonEeAccountKey -Settings $Settings -DisplayName $e.name -Index $index -Hint $e.file -Context $ctx; if ($index.names.Count -ne $before) { $changed = $true } }
            if ($e.key -ne $placed[$memo]) { $e.key = $placed[$memo]; $changed = $true }
        }
    }
    # (2026-12-23) the index is worked out from the session files again next time when it cannot be written now
    if ($changed -and $Save) { try { Save-PantheonEeIndex -Settings $Settings -Index $index } catch { Write-Host ('EE.log session index not saved this time: ' + $_.Exception.Message) } }
    return $index
}

function Get-PantheonEeSessionFileList {
    # The session files, newest first: the newest -Limit of all, or with -Key the newest -Limit of that account's.
    param($Settings, [string]$Key = '', [int]$Limit = 50, $Context = $null)
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $all = @((New-Object IO.DirectoryInfo $dir).GetFiles('*.json') | Where-Object { $_.BaseName -match '^\d+$' } | Sort-Object { [long]$_.BaseName } -Descending)
    if (-not $Key) { return @($all | Select-Object -First $Limit) }
    $index = Update-PantheonEeSessionIndex -Settings $Settings -Context $Context
    return @($all | Where-Object { $e = $index.sessions[$_.BaseName]; $e -and ($e.key -eq $Key -or $e.broken) } | Select-Object -First $Limit)
}

function Update-PantheonEeSessionAccounts {
    # Writes the account key into each kept session file placed with an account it does not carry yet (the sessions
    # read before 2026-12-19, once each; or one DE's profile moved). Run by the helper at start and after each reading.
    # Returns how many were written. A file that does not read whole (cut short, say) is never rewritten: it is said
    # once on the helper's console (and in $script:EeSessionKeyProblems) and left as it is.
    param($Settings)
    $index = Update-PantheonEeSessionIndex -Settings $Settings -Save
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    $n = 0; $changed = $false
    foreach ($k in @($index.sessions.Keys)) {
        $e = $index.sessions[$k]
        if (-not $e.key -or $e.file -eq $e.key) { continue }
        $path = Join-Path $dir ($k + '.json')
        try { $text = [IO.File]::ReadAllText($path, $script:EeUtf8) } catch { continue }
        $head = $text.Substring(0, [Math]::Min(512, $text.Length))   # (0.1.89, see Set-PantheonEeSessionSameAs: the regex cache held the text)
        $had = [regex]::Match($head, '^\s*\{\s*"source"\s*:\s*"eelog"\s*,\s*"accountKey"\s*:\s*(?:"[0-9a-f]{64}"|null)\s*,')
        $m = $(if ($had.Success) { $had } else { [regex]::Match($head, '^\s*\{\s*"source"\s*:\s*"eelog"\s*,') })
        if (-not $m.Success) { continue }
        $readsWhole = $true; try { $null = $text | ConvertFrom-Json } catch { $readsWhole = $false }
        if (-not $readsWhole) {
            if (-not $script:EeSessionKeyProblems.ContainsKey($path)) { $script:EeSessionKeyProblems[$path] = $true; Write-Host ("EE.log session $k.json does not read whole: its account key was not written into it") }
            continue
        }
        $text = '{"source":"eelog","accountKey":"' + $e.key + '",' + $text.Substring($m.Length)
        Write-PantheonJsonFile -Path $path -Json $text
        $prev = $path + '.prev'; if (Test-Path -LiteralPath $prev) { Remove-Item -LiteralPath $prev -Force }
        $e.file = $e.key; $changed = $true; $n++
    }
    if ($changed) { Save-PantheonEeIndex -Settings $Settings -Index $index }
    return $n
}

function Get-PantheonEeInfoBlockText {
    # The raw "info={ ... }" block right after the line at -From, as written ('' when there is none).
    param([string]$Text, [int]$From)
    $s = $script:EeInfoStartRx.Match($Text, $From)
    if (-not $s.Success) { return (ConvertFrom-PantheonEeJsonInfo -Text $Text -From $From) }   # (parser 23) a squad member's JSON, in the host's form
    $open = $Text.LastIndexOf('info={', $s.Index + $s.Length)
    $j = Get-PantheonEeBlockEnd -Text $Text -From ($s.Index + $s.Length)
    if ($j -lt 0 -or $open -lt 0) { return '' }
    return $Text.Substring($open, $j - $open)
}

$script:EeEvidenceStats = @{ kept = 0; made = 0 }   # (2026-12-19) the extract's lines taken as kept, and made (the suite looks)

function Get-PantheonEeEvidence {
    # Layer 4: the evidence extract of a log: only the lines the parser uses, rewritten in a fixed shape the same
    # parser reads back to the same activities (places, mission names and settings, results, hub joins, states,
    # screens, inventory refreshes, squad size), plus the session's start time and build. Never the login name,
    # chat, trades or anyone else's name: those lines are not among them, and each kept line is rebuilt from the
    # parts the parser takes, not copied. Returns '' for a log with no session start.
    # -EveryLine: as in ConvertFrom-PantheonEeLog (the same text, found the slow way).
    param([string]$Text, [switch]$EveryLine)
    if (-not $Text) { return '' }
    $start = ([regex]::new('Current time: [^\[\r\n]*\[UTC: [A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}\]')).Match($Text)
    if (-not $start.Success) { return '' }
    $sb = [System.Text.StringBuilder]::new()
    [void]$sb.Append('0.000 Sys [Diag]: ').Append($start.Value).Append("`n")
    $b = ([regex]::new('Build Label: (\S+)')).Match($Text); if ($b.Success) { [void]$sb.Append('0.001 Sys [Info]: Build Label: ').Append($b.Groups[1].Value).Append("`n") }
    # (2026-12-19, the save step) The lines of the matches the line search kept from the reading before are taken as
    # they were then: on the log as just read (Read-PantheonEeLogTextKept) the text up to where the last reading's whole
    # lines ended is that reading's text, and each kept match was found again at the same place with the same rules, so
    # its groups, and the line made of them, are the same. A line with a settings block reads on past its match: it is
    # taken as it was only when its block read no further than that end (Get-PantheonEeInfoBlockReach, as the parse
    # does), and the lines after the first one that did are made again. So the extract is the same text, made in a
    # tenth of the time (its 21,692 lines on a 30 MB made-up log were made again at every reading, 0.4-0.5 s). With the
    # test suite's table (Pantheon.EeLog.BothWays) it is also made whole each time and the two compared.
    $log = $script:EeLogScan
    $onScan = (-not $EveryLine) -and $log -and [object]::ReferenceEquals($Text, $log.text)
    $pat = $script:EeLineRx
    $hadResumed = $false; $wasResumed = $null
    if ($onScan) { $hadResumed = $log.resumed.ContainsKey($pat); $wasResumed = $log.resumed[$pat]; [void]$log.resumed.Remove($pat) }
    $all = Get-PantheonEeMatches -Text $Text -Pattern $pat -EveryLine:$EveryLine
    $take = 0; $was = $null
    if ($onScan) {
        $keptN = $(if ($log.resumed.ContainsKey($pat)) { [int]$log.resumed[$pat] } else { 0 })
        if (-not $log.resumed.ContainsKey($pat) -and $hadResumed) { $log.resumed[$pat] = $wasResumed }
        if ($log.base -and $log.base.evidence) { $was = $log.base.evidence }
        if ($was -and $keptN -gt 0) {
            $take = [Math]::Min($keptN, [int]$was.n)
            foreach ($bl in $was.blocks) { if ($bl.i -ge $take) { break }; if ($bl.reach -gt [int]$log.base.settled) { $take = $bl.i; break } }
        }
    }
    $both = $(if ($onScan) { [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays') } else { $null })
    $passes = @($take); if ($both -and $take -gt 0) { $passes += 0 }
    $bodies = @{}; $made = $null
    foreach ($first in $passes) {
    $body = [System.Text.StringBuilder]::new()
    $ends = [System.Collections.Generic.List[int]]::new(); $blocks = [System.Collections.Generic.List[object]]::new()
    if ($first -gt 0) {
        [void]$body.Append($was.body, 0, $was.ends[$first - 1])
        for ($i = 0; $i -lt $first; $i++) { $ends.Add($was.ends[$i]) }
        foreach ($bl in $was.blocks) { if ($bl.i -ge $first) { break }; $blocks.Add($bl) }
    }
    for ($mi = $first; $mi -lt $all.Count; $mi++) {
        $m = $all[$mi]
        $s = $m.Groups[1].Value; $g = $m.Groups
        $line = $null
        if ($g['level'].Success) { $line = "$s Sys [Info]: $($g['level'].Value)(0) finished loading resources" }
        elseif ($g['mname'].Success) { $line = "$s Script [Info]: Mission name: $($g['mname'].Value) ($($g['planet'].Value))" + $(if ($g['msuffix'].Success) { ' - ' + $g['msuffix'].Value } else { '' }) }
        elseif ($g['host'].Success) {
            $q = $(if ($g['quest'].Success) { ',"quest":"' + $g['quest'].Value + '"' } else { '' })
            $word = $(if ($g['client'].Success) { 'Client loaded' } else { 'Host loading' })
            $line = "$s Script [Info]: $word {""name"":""$($g['host'].Value)""$q} with MissionInfo:"
            $block = Get-PantheonEeInfoBlockText -Text $Text -From $g['host'].Index
            if ($block) { $line += "`n" + $block }
            if ($onScan) { $blocks.Add(@{ i = $mi; reach = (Get-PantheonEeInfoBlockReach -Text $Text -From $g['host'].Index) }) }
        }
        elseif ($g['plains'].Success) {
            # (parser 21) a mission started from a hub: its settings, kept as after a host line
            $line = "$s Script [Info]: EidolonMP.lua: $(if ($g['plainsclient'].Success) { 'Client' } else { 'Host' }) entering plains with MissionInfo:"
            $block = Get-PantheonEeInfoBlockText -Text $Text -From $g['plains'].Index
            if ($block) { $line += "`n" + $block }
            if ($onScan) { $blocks.Add(@{ i = $mi; reach = (Get-PantheonEeInfoBlockReach -Text $Text -From $g['plains'].Index) }) }
        }
        elseif ($g['mtype'].Success) { $line = "$s Sys [Info]: for mission $($g['mtype'].Value) with location $($g['loc'].Value)" }
        elseif ($g['hub'].Success) { $line = "$s Sys [Info]: LotusHub HMSG_JOIN: location=$($g['hub'].Value)" }
        elseif ($g['town'].Success) { $line = "$s Game [Info]: Init town game rules - hub level name: $($g['town'].Value)" }
        elseif ($g['state'].Success) { $line = "$s Net [Info]: GameRulesImpl - changing state from SS_X to $($g['state'].Value)" }
        elseif ($g['cqn'].Success) { $line = "$s Script [Info]: $($g['cqk'].Value)Conquest.lua: Host - Setting Netvar CurrentMissionCount: $($g['cqn'].Value)" }
        elseif ($g['inv'].Success) { $line = "$s Sys [Info]: OnInventoryResults" }
        elseif ($g['iface'].Success) { $line = "$s Input [Info]: Subscribing for /Lotus/Interface/$($g['iface'].Value).swf" }
        elseif ($g['outcome'].Success) { $line = "$s Script [Info]: EndOfMatch.lua: Mission $($g['outcome'].Value)" }
        elseif ($g['migr'].Success) { $line = "$s AI [Info]: NpcManager::InitializeHostMigration" }
        elseif ($g['saved'].Success) { $line = "$s Script [Info]: EndOfMatch.lua: DbUpdateComplete" }
        elseif ($g['abort'].Success) { $line = "$s Script [Info]: TopMenu.lua: Abort: $($g['abort'].Value)" }
        elseif ($g['cname'].Success) { $line = "$s Script [Info]: ThemedSquadOverlay.lua: Cached mission name=$($g['cname'].Value) ($($g['cplanet'].Value))" + $(if ($g['csuffix'].Success) { ' - ' + $g['csuffix'].Value } else { '' }) + " ($($g['cnode'].Value))" }
        elseif ($g['joinnode'].Success) { $line = "$s Script [Info]: ThemedSquadOverlay.lua: LoadLevelMsg received. Client joining mission in-progress: {""name"":""$($g['joinnode'].Value)""}" }
        elseif ($g['credits'].Success) { $line = "$s Script [Info]: EndOfMatch.lua: NotifyTagMultiple(MISSION_REWARD_CREDITS): $($g['credits'].Value)" }
        elseif ($g['synd'].Success) { $line = "$s Sys [Info]: SyndicateXP base for mission: $($g['synd'].Value)" }
        elseif ($g['slot'].Success) { $line = "$s Sys [Info]: Weapon in slot $($g['slot'].Value) with ID $($g['wid'].Value) has gained $($g['wxp'].Value) XP" }
        elseif ($g['squad'].Success) { $line = "$s Sys [Info]: squadCount=$($g['squad'].Value)" }
        # (s58, plan 40) objectives and end; numbers only, never the player's name (EndOfMatch writes it elsewhere).
        elseif ($g['dwave'].Success) { $line = "$s Script [Info]: WaveDefend.lua: Defense wave: $($g['dwave'].Value)" }
        elseif ($g['dsw'].Success) { $line = "$s Script [Info]: WaveDefend.lua: Starting wave $($g['dsw'].Value), spawning a total of $($g['dtotal'].Value) tier-0 enemies (0 simultaneous, $($g['dex'].Value)% chance of eximus)" }
        elseif ($g['art'].Success) { $line = "$s Script [Info]: SentientArtifactMission.lua: Disruption: $($g['art'].Value) for artifact $($g['artn'].Value)" }
        elseif ($g['artround'].Success) { $line = "$s Script [Info]: SentientArtifactMission.lua: Disruption: State change: ARTIFACT_ROUND_DONE" }
        elseif ($g['artscore'].Success) { $line = "$s Script [Info]: SentientArtifactMission.lua: Disruption: Total score is $($g['artscore'].Value)" }
        elseif ($g['spytotal'].Success) { $line = "$s Script [Info]: Intel.lua: Spy: Vault Status: $($g['spytotal'].Value) total, $($g['spycracked'].Value) cracked, $($g['spyfailed'].Value) failed." }
        elseif ($g['given'].Success) { $line = "$s Script [Info]: EndOfMatch.lua: EndOfMatch.lua: GiveMissionRewards. success=$($g['given'].Value)" }
        elseif ($g['extract'].Success) { $line = "$s Script [Info]: ExtractionTimer.lua: EOM: All players extracting" }
        elseif ($g['layer'].Success) { $line = "$s Script [Info]: EidolonMP.lua: EIDOLONMP: Start streaming to layer $($g['layer'].Value), player position: Vector($($g['layerpos'].Value))" }
        elseif ($g['filmend'].Success) { $line = "$s Sys [Info]: Cinematic cleared" }
        elseif ($g['smtype'].Success) { $line = "$s Game [Info]: OnStateStarted, mission type=$($g['smtype'].Value)" }
        elseif ($g['intro'].Success) { $line = "$s Script [Info]: MissionIntro.lua: MissionName: $($g['intro'].Value)" }
        elseif ($g['endn'].Success) { $line = "$s Script [Info]: Mission.lua: Gave reward tier $($g['endn'].Value)" + $(if ($g['endsec'].Success) { ' at ' + $g['endsec'].Value } elseif ($g['endround'].Success) { ' after Round ' + $g['endround'].Value } else { '' }) }
        elseif ($g['rot'].Success) { $line = "$s Script [Info]: SurvivalReward.lua: RewardUtilities: Gave reward tier $($g['rot'].Value)" }
        elseif ($g['pillars'].Success) { $line = "$s Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): Pillars used increased to: $($g['pillars'].Value)" }
        elseif ($g['relic'].Success) { $line = "$s Sys [Info]: Resloader 0x0 ($($g['relic'].Value)) starting" }
        elseif ($g['fisround'].Success) { $line = "$s Script [Info]: ProjectionRewardChoice.lua: Got rewards" }
        # (the account id in the reward line is replaced by zeros)
        elseif ($g['fisreward'].Success) { $line = "$s Sys [Info]: VoidProjections: 000000000000000000000000 gets reward $($g['fisreward'].Value)" }
        # (the player's name in the boosts line is not kept)
        elseif ($g['arbsuit'].Success) { $line = "$s Script [Info]: Background.lua: EliteAlert: generated boosts for player: suitType=$($g['arbsuit'].Value) wepTypes=$($g['arbweps'].Value)" }
        elseif ($g['arbnode'].Success) { $line = "$s Script [Info]: Background.lua: EliteAlertMission at $($g['arbnode'].Value) ($($g['arbname'].Value))" }
        elseif ($g['nwact'].Success) { $line = "$s Sys [Info]: LotusProfileData::NotifyWorldStateChallengeCompleted for a challenge /$($g['nwact'].Value)" }
        elseif ($g['cpfloor'].Success) { $line = "$s Sys [Info]: CommitInventoryCheckpointToDB($($g['cpa'].Value), $($g['cpfloor'].Value), $($g['cpc'].Value))" }
        # (s59) purchases: game paths only
        elseif ($g['conv'].Success) { $line = "$s Script [Info]: Conversation.lua: Conversation option selected: $($g['conv'].Value)" }
        elseif ($g['vmark'].Success) { $line = "$s Script [Info]: ItemBrowsing.lua: DBG: HudVis $($g['vmark'].Value)" }
        elseif ($g['vgen'].Success) { $line = "$s Script [Info]: GenericVendor.lua: DBG: HudVis $($g['vgen'].Value)" }
        elseif ($g['vscreen'].Success) { $line = "$s Sys [Info]: Created /Lotus/Interface/$($g['vscreen'].Value).swf" }
        elseif ($g['pitem'].Success) { $line = "$s Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->$($g['pitem'].Value)" }
        elseif ($g['pask'].Success) { $line = "$s Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Purchase $($g['pask'].Value) for $(if ($g['picon'].Success) { $g['picon'].Value } else { $g['pcur'].Value + ' x ' })$($g['pamt'].Value)?, title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)" }
        elseif ($g['gwhat'].Success) { $line = "$s Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to give a $($g['gwhat'].Value)$(if ($g['gnum'].Success) { ' x ' + $g['gnum'].Value }) for $($g['gicon'].Value)$($g['geach'].Value) each to a player?, title= leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)" }   # (never the player's name)
        elseif ($g['gdone'].Success) { $line = "$s Script [Info]: Dialog.lua: Dialog::CreateOk(description=/Lotus/Language/Menu/GiftSuccess, title= leftItem=/Menu/Confirm_Item_Ok)" }
        elseif ($g['pprog'].Success) { $line = "$s Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)" }
        elseif ($g['pdone'].Success) { $line = "$s Sys [Info]: Created /Lotus/Interface/$($g['pdone'].Value).swf" }
        elseif ($g['vwho'].Success) { $line = "$s Script [Info]: EventVendor.lua: Queuing new transmission: D0$($g['vwho'].Value)" }
        elseif ($g['vman'].Success) { $line = "$s Sys [Info]: Resloader 0x0 ($($g['vman'].Value)) starting" }
        # (s59) the Recalls: game paths and states only; the player's name in the upgrade line is not kept
        elseif ($g['tauinit'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: MasterInit!" }
        elseif ($g['taustate'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: ModeState = $($g['taustate'].Value) (TauMission)" }
        elseif ($g['tauobj'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: Objective started: $($g['tauobj'].Value)" }
        elseif ($g['taudone'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: Objective Complete" }
        elseif ($g['taufocus'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: NetVar FocusUpgradesRewarded set to $($g['taufocus'].Value)" }
        elseif ($g['tauupg'].Success) { $line = "$s Script [Info]: TauBattleMission.lua: Added focus upgrade $($g['tauupg'].Value) to TennoAvatar0 of player" }
        elseif ($g['taufin'].Success) { $line = "$s Script [Info]: LiminalBossArenaScript.lua: TauBattleMissionFinale, selected boss battle tag: $($g['taufin'].Value)" }
        elseif ($g['tauarena'].Success) { $line = "$s Script [Info]: $($g['tauarenas'].Value)ArenaScript.lua: New Arena State:  $($g['tauarena'].Value)" }
        elseif ($g['agent'].Success) { $line = "$s AI [Info]: OnAgentCreated /Npc/$($g['agent'].Value)Agent$($g['agentv'].Value)0 Live 0" }
        elseif ($g['nsname'].Success) { $line = "$s Script [Info]: WaveDefend.lua: Next spawn (enemy #$($g['nsno'].Value), attempt #1, spawnTable[0]): L$($g['nslv'].Value) $($g['nsname'].Value)" + $(if ($g['nsex'].Success) { ' EXIMUS' } else { '' }) }
        elseif ($g['nemally'].Success) { $line = "$s Script [Info]: SetupNemesis.lua: ally encounter" }
        elseif ($g['siphon'].Success) { $line = "$s Script [Info]: SurvivalMission.lua: Survival: Kuva: Extractor $($g['siphon'].Value)" }
        elseif ($g['tauprime'].Success) { $line = "$s AI [Info]: OnAgentCreated /Npc/$($g['tauprime'].Value)$($g['tauprimek'].Value)Agent0 Live 0" }
        # (s59) bounties: game paths, the bounty's name and the game's states
        elseif ($g['jobid'].Success) { $line = "$s Script [Info]: ThemedSquadOverlay.lua: Active jobId set to $($g['jobid'].Value)" }
        elseif ($g['jobname'].Success) { $line = "$s Script [Info]: EidolonMissions.lua: EidolonMissions.lua - Starting job $($g['jobname'].Value)" }
        elseif ($g['jobstage'].Success) { $line = "$s Script [Info]: EidolonMissions.lua: EidolonMissions.lua -- $($g['jobstage'].Value) Job primed @ hint" }
        elseif ($g['jobenc'].Success) { $line = "$s AI [Info]: ENCMGR: Encounter $($g['jobenc'].Value) started at hint at pos[(0, 0, 0, 0)], parent hint : hint" }
        elseif ($g['jobst'].Success) { $line = "$s AI [Info]: ENCMGR: PrimedMission status change on hint hint to status $($g['jobst'].Value)" }
        elseif ($g['jobbonus'].Success) { $line = "$s Script [Info]: EidolonMissions.lua: QualifiedForBountyBonus = $($g['jobbonus'].Value)" }
        if ($line) { [void]$body.Append($line).Append("`n") }
        $ends.Add($body.Length)
    }
    $bodies[$first] = $body.ToString()
    if ($first -eq $take) { $made = @{ body = $bodies[$first]; ends = $ends.ToArray(); blocks = $blocks.ToArray(); n = $all.Count } }
    }
    if ($onScan) {
        $log.evidence = $made
        $script:EeEvidenceStats.kept += $take; $script:EeEvidenceStats.made += ($all.Count - $take)
        if ($both -and $take -gt 0) {
            [System.Threading.Monitor]::Enter($both)
            try {
                $both['evidenceCompared'] = [int]$both['evidenceCompared'] + 1
                if ($bodies[$take] -cne $bodies[0]) { [void]$both['different'].Add("the evidence extract: the lines of $take kept matches and the lines made whole differ") }
            } finally { [System.Threading.Monitor]::Exit($both) }
        }
    }
    [void]$sb.Append($made.body)
    # (s58) The Archimedea setup, rebuilt from what was read: no player name, no seed.
    $t0 = ([regex]::new('Current time: [^\[\r\n]*\[UTC: ([A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\]')).Match($Text)
    $utc0 = [DateTime]::ParseExact(($t0.Groups[1].Value -replace '\s+', ' '), 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal')
    $ms0 = ([DateTimeOffset]$utc0).ToUnixTimeMilliseconds()
    foreach ($q in @(ConvertFrom-PantheonEeConquests -Text $Text -StartMs $ms0 -EveryLine:$EveryLine)) {
        $sec = (([double]($q.at - $ms0)) / 1000).ToString('0.000', [Globalization.CultureInfo]::InvariantCulture)
        $pre = $(if ($q.kind -eq 'CT_LAB') { 'LabConquest_' } else { 'HexConquest_' })
        [void]$sb.Append("$sec Script [Info]: ConquestSetup.lua: Selected weapon buffs for player - (seed: 0): $(@($q.buffs) -join ' ')`n")
        [void]$sb.Append("$sec Script [Info]: ConquestSetup.lua: Mission Chain:`n")
        foreach ($mi in @($q.missions)) { [void]$sb.Append("`t$($mi.type) - $($mi.faction) - $pre$($mi.deviation)`n") }
        foreach ($pair in @(@('Suit Suggestions', $q.suits), @('Pistol Suggestions', $q.pistols), @('Long Gun Suggestions', $q.longGuns), @('Melee Suggestions', $q.melee), @('Variables', $q.variables))) {
            [void]$sb.Append("`t$($pair[0]):`t`t$(@($pair[1]) -join ', ')`n")
        }
    }
    return $sb.ToString()
}

function Set-PantheonMissionCheck {
    # A check on a stored mission (PSCustomObject from the ledger): sets it, or with no -Action removes it.
    # (2026-12-18) The other checks kept by a loop, not a pipeline: it runs twice for every mission of the ledger at
    # each working-out.
    param($Mission, [string]$Rule, [string]$Action = '', [string]$Text = '')
    $others = [System.Collections.ArrayList]::new()
    foreach ($c in @(Get-PantheonEeField $Mission 'checks')) { if ($c -and $c.rule -ne $Rule) { [void]$others.Add($c) } }
    $list = $others.ToArray()
    if ($Action) { $list += [pscustomobject]@{ rule = $Rule; action = $Action; text = $Text } }
    $Mission | Add-Member -NotePropertyName checks -NotePropertyValue @($list) -Force
}

function Test-PantheonMissionCredits {
    # Layer 3: EE.log's credits reward against what AlecaFrame saw. In each snapshot window the credits gained
    # must be at least the rewards EE.log says its succeeded missions paid (boosters and pickups only add);
    # less means a mission, its window or its reward was read wrong. Flags every mission of such a window.
    # (after 0.1.89, the ledger's cost) Set-PantheonMissionCheck called only when taking the credits check off changes
    # what the list holds (no checks yet, a credits check, an empty entry); otherwise the list is only laid on again last,
    # as its Add-Member did (the field goes to the end of the line written).
    # (2026-12-23, the ledger's cost) A mission's fields read from its properties once (no script block called for each
    # field), and the credits check taken off an object in place, as Set-PantheonMissionCheck does it (the other checks,
    # laid on last): it runs for every mission of the ledger at each working-out (made-up ledger of 2,400 missions: ~350 MB).
    # A dictionary still goes through Get-PantheonEeField and Set-PantheonMissionCheck.
    param($Missions)
    $byWindow = @{}
    foreach ($m in @($Missions)) {
        $isDict = $m -is [System.Collections.IDictionary]
        $props = $null; if (-not $isDict) { $props = $m.PSObject.Properties }   # (not in $(...): that would list the properties out)
        if ($isDict -or -not $props['pantheonStill']) {
            if ($isDict) { Set-PantheonMissionCheck -Mission $m -Rule 'credits' }
            else {
                $cp = $props['checks']
                $takeOff = $true
                if ($cp -and $null -ne $cp.Value) {
                    $takeOff = $false
                    foreach ($c in @($cp.Value)) { if (-not $c -or $c.rule -eq 'credits') { $takeOff = $true; break } }
                }
                if ($takeOff) {
                    # what Set-PantheonMissionCheck -Rule 'credits' (no action) does to an object: the other checks, laid on last
                    $others = [System.Collections.ArrayList]::new()
                    if ($cp) { foreach ($c in @($cp.Value)) { if ($c -and $c.rule -ne 'credits') { [void]$others.Add($c) } } }
                    $list = $others.ToArray()
                    if ($cp) { $props.Remove('checks') }
                    $props.Add([System.Management.Automation.PSNoteProperty]::new('checks', @($list)))
                } else { $props.Remove('checks'); $props.Add([System.Management.Automation.PSNoteProperty]::new('checks', @($cp.Value))) }
            }
        }
        if ($isDict) { $conf = [string](Get-PantheonEeField $m 'confidence'); $snap = Get-PantheonEeField $m 'snapshots' }
        else { $p = $props['confidence']; $conf = $(if ($p) { [string]$p.Value } else { '' }); $p = $props['snapshots']; $snap = $(if ($p) { $p.Value } else { $null }) }
        if (($conf -ne 'full' -and $conf -ne 'shared-window') -or -not $snap) { continue }
        $k = [string]$snap.before + '|' + [string]$snap.after
        if (-not $byWindow.ContainsKey($k)) { $byWindow[$k] = [System.Collections.ArrayList]::new() }
        [void]$byWindow[$k].Add($m)
    }
    foreach ($k in @($byWindow.Keys)) {
        $ms = @($byWindow[$k])
        $paid = [long]0
        foreach ($m in $ms) {
            if ($m -is [System.Collections.IDictionary]) { $out = Get-PantheonEeField $m 'outcome'; $cr = Get-PantheonEeField $m 'creditsReward' }
            else { $pr = $m.PSObject.Properties; $p = $pr['outcome']; $out = $(if ($p) { $p.Value } else { $null }); $p = $pr['creditsReward']; $cr = $(if ($p) { $p.Value } else { $null }) }
            if ($out -eq 'succeeded' -and $null -ne $cr) { $paid += [long]$m.creditsReward }
        }
        $ch = Get-PantheonEeField $ms[0] 'changes'
        $pair = Get-PantheonEeField $ch 'cur:RegularCredits'
        if ($paid -le 0 -or $null -eq $pair -or @($pair).Count -lt 2 -or $null -eq $pair[0]) { continue }
        $gain = [long]$pair[1] - [long]$pair[0]
        if ($gain -lt $paid) {
            foreach ($m in $ms) { Set-PantheonMissionCheck -Mission $m -Rule 'credits' -Action 'doubt' -Text ('AlecaFrame saw ' + $gain.ToString('N0', [Globalization.CultureInfo]::InvariantCulture) + ' credits gained around it, less than the ' + $paid.ToString('N0', [Globalization.CultureInfo]::InvariantCulture) + ' the game''s log says was paid.') }
        }
    }
}

function ConvertTo-PantheonEeSessionJson {
    # (2026-12-19, the pauses) `$Record | ConvertTo-Json -Depth 10 -Compress`, made by Pantheon.SaveJson (helper\PantheonJson.cs)
    # when it is sure to give the same (ConvertTo-Json made about fifteen times the session's JSON in memory at every
    # reading), else by ConvertTo-Json. $script:EeSaveInPs (the suite's) takes ConvertTo-Json always.
    param($Record)
    if (-not $script:EeSaveInPs -and (Initialize-PantheonEeSessionJson)) {
        $j = [Pantheon.SaveJson]::Write($Record, 10)
        if ($null -ne $j) { return $j }
    }
    return ($Record | ConvertTo-Json -Depth 10 -Compress)
}

function Save-PantheonEeSession {
    # Stores (or replaces) one session record; keeps the newest sessions only.
    # Evidence (layer 4): the log's evidence extract, kept beside the session so a later parser can read it again.
    # (2026-12-19, step 2a) -AccountKey: the account it belongs to (a session read again keeps its own); without it, the
    # account the login name places it with (Resolve-PantheonEeAccountKey), or '' for none yet.
    param($Settings, $Session, [long]$ReadAt, [string]$Evidence = '', [string]$AccountKey = $null)
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $index = Update-PantheonEeSessionIndex -Settings $Settings
    if ($AccountKey -notmatch '^[0-9a-f]{64}$') { $AccountKey = Resolve-PantheonEeAccountKey -Settings $Settings -DisplayName ([string]$Session.displayName) -Index $index }
    $record = [ordered]@{ source = 'eelog'; accountKey = $(if ($AccountKey) { $AccountKey } else { $null }); readAt = $ReadAt; startedAt = $Session.startedAt; endedAt = $Session.endedAt; build = $Session.build; displayName = $Session.displayName
        inventoryRefreshes = @($Session.inventoryRefreshes); activities = @($Session.activities); missions = @($Session.missions); trades = @($Session.trades)
        parserVersion = (Get-PantheonEeField $Session 'parserVersion'); checks = (Get-PantheonEeField $Session 'checks')
        arbitration = (Get-PantheonEeField $Session 'arbitration')   # s58 (plan 40 phase 4): the Arbitration's bonus gear
        conquests = @(Get-PantheonEeField $Session 'conquests' | Where-Object { $_ })   # s58: the week's Archimedea setup
        checkpoints = @(Get-PantheonEeField $Session 'checkpoints' | Where-Object { $_ })   # s59 (plan 43): the Descendia's checkpoints
        purchases = @(Get-PantheonEeField $Session 'purchases' | Where-Object { $_ })   # s59: purchases from vendors
        acts = @(Get-PantheonEeField $Session 'acts' | Where-Object { $_ })   # 2026-12-25: Nightwave acts finished
        recalls = @(Get-PantheonEeField $Session 'recalls' | Where-Object { $_ })   # s59: the Recalls' objectives and finale (also on their missions as `tau`)
        bounties = @(Get-PantheonEeField $Session 'bounties' | Where-Object { $_ }) }   # s59: the bounties' stages (also on their missions as `jobs`)
    # ConvertTo-Json, not the .NET serializer: pipeline output here is wrapped in PSObject, which that one cannot write.
    # (s59) Depth 10: a Recall's finale rounds and their bosses sit eight levels down (record, activities, tau, finale, rounds).
    $sessionPath = Join-Path $dir ([string]$Session.startedAt + '.json')
    $json = ConvertTo-PantheonEeSessionJson -Record $record
    Write-PantheonJsonFile -Path $sessionPath -Json $json
    Set-PantheonEeSessionSameAs -Path $sessionPath -Json $json
    # (2026-12-18, wave C) A session read by today's parser is not taken apart again to see so (Update-PantheonEeReread).
    $pv = Get-PantheonEeField $Session 'parserVersion'
    if ($null -ne $pv -and [int]$pv -ge $script:EeParserVersion) { Set-PantheonEeSessionCurrent -Path $sessionPath }
    $evDir = Get-PantheonEeEvidenceDir -Settings $Settings
    if ($Evidence) {
        if (-not (Test-Path -LiteralPath $evDir)) { New-Item -ItemType Directory -Path $evDir -Force | Out-Null }
        $evPath = Join-Path $evDir ([string]$Session.startedAt + '.txt')
        $part = $evPath + '.part'
        [IO.File]::WriteAllText($part, $Evidence, $script:EeUtf8)
        try { Move-PantheonFileOver -From $part -To $evPath } catch { Write-Host "EE.log: a session's evidence was not saved, the one before stays: $($_.Exception.Message)" }   # (the session itself is saved)
    }
    $index.sessions[[string]$Session.startedAt] = @{ name = [string]$Session.displayName; key = [string]$AccountKey; file = [string]$AccountKey; broken = $false }
    # (step 2a) The newest 50 kept for each account, and 50 of the sessions no account is known for yet (before, 50 in
    # all, shared by every account on the PC).
    $groups = @{}
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' } | Sort-Object { [long]$_.BaseName } -Descending)) {
        $e0 = $index.sessions[$f.BaseName]; $g = $(if ($e0) { [string]$e0.key } else { '' })
        if (-not $groups.ContainsKey($g)) { $groups[$g] = 0 }
        $groups[$g]++
        if ($groups[$g] -gt $script:EeKeepSessions) {
            # (2026-12-28) Its Archimedea setups stay (Pantheon.ArchimedeaWeeks.psm1). When that fails the session goes all the same.
            if ($g) { try { [void](Save-PantheonArchimedeaWeeks -Settings $Settings -Key $g -Setups (Get-PantheonEeField (Read-PantheonEeSessionFile -Path $f.FullName) 'conquests')) } catch { Add-PantheonFault -Step 'EE.log: Archimedea setups kept' -Err $_ } }
            Remove-Item -LiteralPath $f.FullName -Force; $index.sessions.Remove($f.BaseName)
        }
    }
    Save-PantheonEeIndex -Settings $Settings -Index $index
    @(Get-ChildItem -LiteralPath $dir -Filter '*.prev' -ErrorAction SilentlyContinue) | Remove-Item -Force
    # An extract is kept exactly as long as its session.
    if (Test-Path -LiteralPath $evDir) {
        @(Get-ChildItem -LiteralPath $evDir -Filter '*.txt' | Where-Object { -not (Test-Path -LiteralPath (Join-Path $dir ($_.BaseName + '.json'))) }) | Remove-Item -Force
    }
}

# (2026-12-18, wave C) Session files known to be read by today's parser: path -> the mark of their bytes as they were then
# (Get-PantheonEeFileMark). Kept in this runspace (the helper's EE.log readings run in one kept runspace since that day).
$script:EeSessionCurrent = @{}

function Get-PantheonEeFileMark {
    # A file's bytes as a mark (SHA-256), read through a stream so that no large buffer is made; $null when it cannot be
    # read. The same mark, the same bytes, whatever its size and time of writing say.
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $fs = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)
        try { return [Convert]::ToBase64String($sha.ComputeHash($fs)) } finally { $fs.Dispose() }
    } catch { return $null } finally { $sha.Dispose() }
}

function Set-PantheonEeSessionCurrent {
    # Notes a session file as read by today's parser, as its bytes are now (-Mark, or Get-PantheonEeFileMark).
    param([string]$Path, [string]$Mark = '')
    if (-not $Mark) { $Mark = Get-PantheonEeFileMark -Path $Path }
    if (-not $Mark) { return }
    if ($script:EeSessionCurrent.Count -ge 500) { $script:EeSessionCurrent.Clear() }
    $script:EeSessionCurrent[$Path] = $Mark
}

$script:EeRereadProblem = ''   # (2026-12-23) the last reread's save that failed, for the reading's answer

function Update-PantheonEeReread {
    # Layer 4: every kept session read by an older parser is read again from its evidence extract with today's
    # rules (the game overwrites EE.log at each start, so the extract is all that is left of it). What the extract
    # does not hold is carried over: the login name, trades, when it was read. Returns how many were read again.
    param($Settings)
    $dir = Get-PantheonEeSessionsDir -Settings $Settings; $evDir = Get-PantheonEeEvidenceDir -Settings $Settings
    $script:EeRereadProblem = ''
    if (-not (Test-Path -LiteralPath $dir) -or -not (Test-Path -LiteralPath $evDir)) { return 0 }
    $n = 0
    # (2026-12-18, wave C) Which sessions an older parser read, first: a file known to be read by today's parser (by the
    # mark of its bytes, Set-PantheonEeSessionCurrent) is not taken apart again. Until that day every reading of the log
    # took every kept session file apart twice (fifty files, about 16 MB) to find none to read again.
    $todo = [System.Collections.ArrayList]::new()
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' })) {
        $mark = Get-PantheonEeFileMark -Path $f.FullName
        if ($mark -and $script:EeSessionCurrent[$f.FullName] -ceq $mark) { continue }
        $old = Read-PantheonJsonFile -Path $f.FullName
        if (-not $old) { continue }
        $ver = 1; $v = Get-PantheonEeField $old 'parserVersion'; if ($null -ne $v) { $ver = [int]$v }
        if ($ver -ge $script:EeParserVersion) { if ($mark) { Set-PantheonEeSessionCurrent -Path $f.FullName -Mark $mark }; continue }
        [void]$todo.Add([pscustomobject]@{ f = $f; old = $old })
    }
    if ($todo.Count -eq 0) { return 0 }
    # (s59) 0.1.32 saved a session with a Recall under the name of the last Prime met in it (the Primes overwrote the
    # player's name, fixed in parser 12), so it matched no account. Such a name (one of the session's own Primes) is
    # replaced by the name every other session agrees on; when they do not agree (more than one player on the PC),
    # by none.
    $primeNames = { param($o) @(@(Get-PantheonEeField $o 'recalls') | Where-Object { $_ } | ForEach-Object { @(Get-PantheonEeField $_ 'objectives') | ForEach-Object { @(Get-PantheonEeField $_ 'primes') }
        $fin = Get-PantheonEeField $_ 'finale'; if ($fin) { @(Get-PantheonEeField $fin 'rounds') | ForEach-Object { @(Get-PantheonEeField $_ 'bosses') } } }) | Where-Object { $_ } }
    $agreed = $null
    $named = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' } | ForEach-Object { Read-PantheonJsonFile -Path $_.FullName } | Where-Object { $_ } |
        Where-Object { $nm = [string](Get-PantheonEeField $_ 'displayName'); $nm -and (@(& $primeNames $_) -notcontains $nm) } | ForEach-Object { [string](Get-PantheonEeField $_ 'displayName') } | Sort-Object -Unique)
    if ($named.Count -eq 1) { $agreed = $named[0] }
    foreach ($t in $todo) {
        $f = $t.f; $old = $t.old
        $evPath = Join-Path $evDir ($f.BaseName + '.txt')
        if (-not (Test-Path -LiteralPath $evPath)) { continue }
        $s = ConvertFrom-PantheonEeLog -Text ([IO.File]::ReadAllText($evPath, $script:EeUtf8))
        if (-not $s -or [string]$s.startedAt -ne $f.BaseName) { continue }
        $s.displayName = Get-PantheonEeField $old 'displayName'
        if ($s.displayName -and (@(& $primeNames $old) -contains [string]$s.displayName)) { $s.displayName = $agreed }
        $s.trades = @(Get-PantheonEeField $old 'trades' | Where-Object { $_ })
        $readAt = [long]0; $r = Get-PantheonEeField $old 'readAt'; if ($null -ne $r) { $readAt = [long]$r }
        # (2026-12-23) one that cannot be saved now is left as it was (read by the older parser), so it is read again next time
        try { Save-PantheonEeSession -Settings $Settings -Session $s -ReadAt $readAt -AccountKey ([string](Get-PantheonEeField $old 'accountKey')) }
        catch { $script:EeRereadProblem = 'a session read again could not be saved: ' + $_.Exception.Message; continue }
        $n++
    }
    return $n
}

# (2026-12-15, the owner: "more resilient to freezing") A kept session as read from its file, by the file's path, with
# the file's size and time of writing. Reading all fifty (1.4 MB of JSON) took a third of a second each time the page
# asked, and the helper does one thing at a time: the overlay's news waited. A file is now read again only when it has
# changed. What is given out is shared between calls: its readers only read it.
$script:EeSessionFiles = @{}
# (0.1.89, the helper's memory) When a kept session was last asked for (Get-PantheonEeSessions, the answer's parts). They
# held about 3.4 times their JSON (65 MB for 19 MB of made-up sessions) for as long as the helper ran; they are let go
# once unused for a while (Clear-PantheonEeSessionFilesIdle, from the helper's watch of EE.log), and read again when next
# asked for (about 0.3 s for fifty files; /api/eelog answers from the parts kept on disk meanwhile).
$script:EeSessionFilesUsedAt = [long]0
# (2026-12-18, the lead's roadmap) The sessions kept here took about fifteen times their JSON in memory as
# ConvertFrom-Json's objects, and more each time one was turned into JSON again (an answer to the page): 25 made-up
# files of 14 MB held 210 MB, and each session sent took 13 MB more. They are now read by helper/PantheonJson.cs
# (Read-PantheonEeSessionFile): dictionaries with names compared without case, in the same order, each name and text
# kept once, that read and turn into JSON again as the objects did (the test suite compares). When it cannot be
# compiled, the files are read as before.
$script:EeSessionJson = $null   # $true: compiled; $false: could not be
$script:EeSessionReadFile = $false
$script:EeSessionReadWhole = $false   # (2026-12-19) the suite's switch: each file read whole by Read, to compare
$script:EeSaveInPs = $false   # (2026-12-19) and its switch for ConvertTo-PantheonEeSessionJson: ConvertTo-Json always

function Initialize-PantheonEeSessionJson {
    # Compiles helper\PantheonJson.cs once; $true when its types can be used.
    if ($null -eq $script:EeSessionJson) {
        $script:EeSessionJson = $false
        try {
            if (-not ('Pantheon.SessionJson' -as [type])) {
                $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonJson.cs'), $script:EeUtf8)
                Add-Type -TypeDefinition $source -Language CSharp -ReferencedAssemblies 'System.Web.Extensions'
            }
            $script:EeSessionJson = $true
            # (2026-12-19, the pauses) ReadFile reads a file in one pass, the same dictionaries, and SaveJson writes a
            # record as ConvertTo-Json does; a copy compiled before they were there (the types stay loaded in a
            # process) is used as before.
            $script:EeSessionReadFile = $null -ne [Pantheon.SessionJson].GetMethod('ReadFile')
            if (-not ('Pantheon.SaveJson' -as [type])) { $script:EeSaveInPs = $true }
        } catch { Add-PantheonFault -Step 'EE.log: the fast session reader' -Err $_ }
    }
    return [bool]$script:EeSessionJson
}

function Read-PantheonEeSessionFile {
    # A kept session file as the light form above; as Read-PantheonJsonFile reads it when that cannot be had. $null
    # when the file cannot be read.
    param([string]$Path)
    if (-not (Initialize-PantheonEeSessionJson)) { return (Read-PantheonJsonFile -Path $Path) }
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    if ($script:EeSessionReadFile -and -not $script:EeSessionReadWhole) { try { return [Pantheon.SessionJson]::ReadFile($Path, $script:EeUtf8) } catch { return $null } }
    try { return [Pantheon.SessionJson]::Read([System.IO.File]::ReadAllText($Path, $script:EeUtf8)) } catch { return $null }
}

function Get-PantheonEeSessions {
    # (2026-12-15) -Told: a list that is told what was read (see Read-PantheonJsonFile), for the mission ledger's kept
    # answer. Every file is then read afresh: what is kept by a file's size and time of writing is not used, because a
    # file written again with the same size in the same instant must count as changed there. Each entry also gets the
    # session read from its file (`data`). With -TellOnly the files are read and told but not taken apart.
    # (2026-12-25, memory) With -TellOnly a file whose bytes were met before (its mark, taken from the file a piece at a
    # time) is told with the digest kept for it (`digest`, Get-PantheonEeKnownDigest) and without its bytes: before, every
    # kept session's file was held in memory whole at every reading of EE.log, twice when the ledger was worked out.
    # (2026-12-19, step 2a) -Key: that account's newest -Limit sessions (Get-PantheonEeSessionFileList), not the newest of all.
    param($Settings, [int]$Limit = 50, $Told = $null, [switch]$TellOnly, [string]$Key = '')
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $script:EeSessionFilesUsedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $out = [System.Collections.ArrayList]::new()
    $seen = @{}
    foreach ($f in @(Get-PantheonEeSessionFileList -Settings $Settings -Key $Key -Limit $Limit)) {
        if ($null -ne $Told) {
            if ($TellOnly -and $script:EeSessionDigests.Count) {
                $one = [System.Collections.ArrayList]::new()
                [void](Read-PantheonJsonFile -Path $f.FullName -Told $one -MarkOnly)
                $digest = Get-PantheonEeKnownDigest -Mark ([string]$one[0].mark)
                if ($digest) { $one[0].digest = $digest; [void]$Told.Add($one[0]); $seen[$f.FullName] = $true; continue }
            }
            $data = Read-PantheonJsonFile -Path $f.FullName -Told $Told -TellOnly:$TellOnly
            $Told[$Told.Count - 1].data = $data
            $seen[$f.FullName] = $true
            if ($data) { [void]$out.Add($data) }
            continue
        }
        $stamp = "$($f.Length):$($f.LastWriteTimeUtc.Ticks)"
        $kept = $script:EeSessionFiles[$f.FullName]
        $data = $(if ($kept -and $kept.stamp -ceq $stamp) { $kept.data } else { $null })
        if (-not $data) {
            $data = Read-PantheonEeSessionFile -Path $f.FullName
            # A file that could not be read just now is not kept as such: it is tried again next time.
            if ($data) { $script:EeSessionFiles[$f.FullName] = @{ stamp = $stamp; data = $data } }
        }
        $seen[$f.FullName] = $true
        if ($data) { [void]$out.Add($data) }
    }
    # Files that have gone (or another folder's, in the checks) are dropped once there are more than the fifty kept
    # and a few (a parsed session takes about a third of a megabyte).
    if ($script:EeSessionFiles.Count -gt 60) { foreach ($k in @($script:EeSessionFiles.Keys)) { if (-not $seen.ContainsKey($k)) { $script:EeSessionFiles.Remove($k) } } }
    return @($out)
}

function Clear-PantheonEeSessionFilesIdle {
    # (0.1.89, the helper's memory) Lets the kept sessions go when none was asked for in the last -IdleMs (ms) up to
    # -NowMs. Returns how many were let go (0: none kept, or one was asked for lately). What was given out stays good: its
    # readers hold it, and the next ask reads the files again.
    param([long]$NowMs, [long]$IdleMs = 600000)
    if ($script:EeSessionFiles.Count -eq 0) { return 0 }
    if (($NowMs - $script:EeSessionFilesUsedAt) -lt $IdleMs) { return 0 }
    $n = $script:EeSessionFiles.Count
    $script:EeSessionFiles = @{}
    return $n
}

function Get-PantheonEeCacheCounts {
    # (2026-12-23, a long-running helper's memory) What the reader's module keeps in this runspace, as counts and
    # lengths it already has (no kept object is walked), for the development builds' memory line
    # (Write-PantheonDevMemoryLine). The reader's own runspace (Get-PantheonEeReader) keeps its own: not counted here.
    $kept = $script:EeLogKept
    return [ordered]@{
        sessionFiles = $script:EeSessionFiles.Count; sessionsCurrent = $script:EeSessionCurrent.Count; sessionDigests = $script:EeSessionDigests.Count
        ledgerRowLines = $(if ($script:EeMissionRows) { $script:EeMissionRows.Count } else { 0 }); ledgerRowsAccounts = $script:EeLedgerRows.Count
        logKeptChars = $(if ($kept -and $kept['text']) { [long]([string]$kept['text']).Length } else { [long]0 })
        parseKept = [bool]$script:EeParseKept; indexKept = [bool]$script:EeIndexCache
    }
}

function Get-PantheonFileStamp {
    # A file's size and time of writing ("none" when it is not there): the same text, the same file.
    param([string]$Path)
    $fi = New-Object IO.FileInfo $Path
    if (-not $fi.Exists) { return 'none' }
    return "$($fi.Length):$($fi.LastWriteTimeUtc.Ticks)"
}

function Get-PantheonEeSessionsStamp {
    # (2026-12-15) What the kept sessions are right now, without reading them: the name, size and time of writing of
    # each file Get-PantheonEeSessions would read. With -Key also the list of accounts and the account's own name
    # file, which Get-PantheonEeSessionsForAccount goes by. The same text: the same sessions.
    param($Settings, [string]$Key = '', [int]$Limit = 50)
    $sb = [System.Text.StringBuilder]::new()
    # (step 2a) with -Key, the account's own sessions, and the index that says which they are
    foreach ($f in @(Get-PantheonEeSessionFileList -Settings $Settings -Key $Key -Limit $Limit)) {
        [void]$sb.Append("$($f.Name):$($f.Length):$($f.LastWriteTimeUtc.Ticks)|")
    }
    if ($Key) {
        [void]$sb.Append('index:' + (Get-PantheonFileStamp -Path (Get-PantheonEeIndexPath -Settings $Settings)) + '|')
        $root = Get-PantheonAccountsRoot -Settings $Settings
        [void]$sb.Append('accounts:' + (Get-PantheonFileStamp -Path (Join-Path $root 'accounts.json')) + '|')
        # (step 2a) every account's profile places sessions (a reading does not write the index, so it is not enough)
        if (Test-Path -LiteralPath $root) { foreach ($d in @((New-Object IO.DirectoryInfo $root).GetDirectories() | Where-Object { $_.Name -match '^[0-9a-f]{64}$' } | Sort-Object Name)) { [void]$sb.Append('name:' + $d.Name.Substring(0, 8) + ':' + (Get-PantheonFileStamp -Path (Join-Path $d.FullName 'source-de-profile.json')) + '|') } }
    }
    return $sb.ToString()
}

function Get-PantheonMissionsStamp {
    # (2026-12-15) The account's mission ledger as a file: the same text, the same missions.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return 'none' }
    return (Get-PantheonFileStamp -Path (Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key))
}

$script:EeDisplayNames = @{}   # (2026-12-15) the profile file's path -> @{ stamp; name }

function Get-PantheonAccountDisplayName {
    # The display name Pantheon knows for an account (from its DE profile), or $null.
    # (2026-12-15) Kept by the profile file's size and time of writing: the file is 90 KB, and reading it for the one
    # name took a tenth of a second in every answer about the account's sessions.
    # (2026-12-15) -Told, -TellOnly: a list that is told what was read, and reading without taking apart (see
    # Read-PantheonJsonFile), for the mission ledger's kept answer: the file is then read afresh, and what is kept by
    # its size and time of writing is neither used nor replaced.
    param($Settings, [string]$Key, $Told = $null, [switch]$TellOnly)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $path = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'source-de-profile.json'
    $stamp = Get-PantheonFileStamp -Path $path
    $kept = $script:EeDisplayNames[$path]
    if ($null -eq $Told -and $kept -and $kept.stamp -ceq $stamp) { return $kept.name }
    $p = Read-PantheonJsonFile -Path $path -Told $Told -TellOnly:$TellOnly
    $name = $null
    if ($p -and ($null -ne $p.PSObject.Properties['displayName']) -and $p.displayName) { $name = [string]$p.displayName }
    # Kept when the file was read, or is not there; a file that could not be read just now is tried again.
    if ($null -eq $Told -and ($p -or $stamp -eq 'none')) {
        if ($script:EeDisplayNames.Count -gt 50) { $script:EeDisplayNames.Clear() }
        $script:EeDisplayNames[$path] = @{ stamp = $stamp; name = $name }
    }
    return $name
}

function Get-PantheonEeSessionsForAccount {
    # The account's own sessions: those whose account key is this account's (step 2a, 2026-12-19: kept on each session
    # when it is read, Resolve-PantheonEeAccountKey; before, picked here by the login name each time).
    # (2026-12-15) -Told: @{ sessions; profile; accounts }, three lists that are told what was read (see
    # Read-PantheonJsonFile), for the mission ledger's kept answer.
    # (2026-12-18) -Digests: each session as its digest (Get-PantheonEeSessionDigests), for the mission ledger; picked
    # by the same login name.
    param($Settings, [string]$Key, [int]$Limit = 50, $Told = $null, [switch]$Digests)
    $toldSessions = $null; $toldProfile = $null; $toldAccounts = $null
    if ($null -ne $Told) { $toldSessions = $Told['sessions']; $toldProfile = $Told['profile']; $toldAccounts = $Told['accounts'] }
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @() }
    # (the kept answer of the ledger goes by the profiles and the list of accounts too: the account a session is placed
    # with depends on them; each account's profile is told, the list as before)
    if ($null -ne $toldProfile) { [void](Get-PantheonEePlaceContext -Settings $Settings -Told $toldProfile) } else { [void](Get-PantheonAccountDisplayName -Settings $Settings -Key $Key) }
    if ($null -ne $toldAccounts) { [void](Get-PantheonAccounts -Settings $Settings -Told $toldAccounts) }
    if ($Digests) { return @(Get-PantheonEeSessionDigests -Settings $Settings -Limit $Limit -Told $toldSessions -Key $Key) }
    return @(Get-PantheonEeSessions -Settings $Settings -Limit $Limit -Told $toldSessions -Key $Key)
}

function Update-PantheonEeLineKindsNow {
    # (0.1.89, line kinds off the reading's path) The count a reading left due (Set-PantheonEeLineKindsDue): EE.log read
    # again (shared, as the reader reads it), its kinds counted from where the last count ended, at below-normal
    # priority. Nothing when no count is due. Returns the count's result, or $null.
    param($Settings)
    $due = Get-PantheonEeLineKindsDue -Settings $Settings
    if (-not $due) { return $null }
    $thread = [Threading.Thread]::CurrentThread; $was = $thread.Priority
    try { $thread.Priority = [Threading.ThreadPriority]::BelowNormal } catch { }
    try {
        # (2026-12-23, the reading's memory) The text the last reading kept, when it is of this log: the count runs in the
        # readings' runspace after the reading, and that text is the file as the reading saw it (lines written since are
        # counted next time, from where this count ends). Read again from the file only when none is kept (no reading
        # yet, the idle clear, a log not in UTF-8): before, each count read the whole file again (a whole-log string,
        # 2 bytes a byte of the log, on the large object heap).
        # (2026-12-25) A reading that kept only the lines the readers use: the count reads what the reading saw from the file,
        # a piece at a time, and only from where the last count ended (Update-PantheonEeLineKinds -Log).
        $kept = $script:EeLogKept; $text = $null; $logRead = $null
        $keptIt = [bool]($kept -and $kept.text -and $kept.version -eq $script:EeParserVersion -and [string]::Equals([string]$kept.path, [string]$due.log, [StringComparison]::OrdinalIgnoreCase))
        if ($keptIt -and $kept['lines']) {
            $to = $script:EeKindsTo; if (-not $to -or $to.of -ne $kept.bytes) { $to = $kept }   # (2026-12-27) and what was looked at since
            $logRead = Update-PantheonEeLineKinds -Settings $Settings -Log @{ path = [string]$kept.path; bytes = [long]$to.bytes; head = $kept.head; tail = $to.tail } -Build ([string]$due.build) -KnownWords @($due.words) -Names @($due.names) -NowMs ([long]$due.readAt)
            if ($logRead) { $script:EeLogStats.kindsKept++ }
        }
        if ($logRead) { $kept = $null; Complete-PantheonEeLineKindsDue -Settings $Settings -Due $due; return $logRead }
        if ($keptIt -and -not $kept['lines']) {
            $text = $kept.text; $script:EeLogStats.kindsKept++
        } else {
            $text = Read-PantheonEeLogText -Path ([string]$due.log); $script:EeLogStats.kindsRead++
        }
        $kept = $null
        if ($null -eq $text) { Complete-PantheonEeLineKindsDue -Settings $Settings -Due $due; return [pscustomobject]@{ ok = $false; problem = 'EE.log was not found or could not be read' } }
        $r = Update-PantheonEeLineKinds -Settings $Settings -Text $text -Build ([string]$due.build) -KnownWords @($due.words) -Names @($due.names) -NowMs ([long]$due.readAt)
        $text = $null
        Complete-PantheonEeLineKindsDue -Settings $Settings -Due $due
        return $r
    } catch {
        # A count that fails lets its note go (Hermes would otherwise be told "counting" forever); the next reading leaves a new one.
        Complete-PantheonEeLineKindsDue -Settings $Settings -Due $due
        return [pscustomobject]@{ ok = $false; problem = $_.Exception.Message }
    } finally { try { Clear-PantheonEeLineKindTexts } catch { }; try { $thread.Priority = $was } catch { } }
}

function Clear-PantheonEeRegexTexts {
    # (0.1.89, the helper's memory) A regex keeps the last text it searched (the runner it keeps holds it). Those this
    # module keeps (`$script:` regexes such as EeInfoStartRx, and the line rules' tables, EeRules) held a reading's whole
    # log text after it, so through the next reading the last text stayed beside the new one; the 'line rules' of the
    # memory diagnosis (20 MB) were that text. Each searches an empty text in its place. Called when a reading is done.
    if ($null -eq $script:EeRegexNames) { $script:EeRegexNames = @(Get-Variable -Scope Script | Where-Object { $_.Value -is [regex] } | ForEach-Object { $_.Name }) }
    foreach ($n in $script:EeRegexNames) { $x = Get-Variable -Scope Script -Name $n -ValueOnly -ErrorAction SilentlyContinue; if ($x -is [regex]) { [void]$x.Match('') } }
    foreach ($r in @($script:EeRules.Values)) { if ($r) { foreach ($x in @($r.rx.Values)) { [void]$x.Match('') } } }
}
$script:EeRegexNames = $null

function Compare-PantheonEeLinesPicked {
    # (2026-12-25) For the test suite, as Compare-PantheonEeBothWays: what a reading made of the picked lines (-Session,
    # -Evidence) against the same made of the whole log, taken from the file up to where that reading's lines ended.
    param($Store, [string]$Path, $Session, [string]$Evidence)
    $scan = $script:EeLogScan; $parse = $script:EeParseKept; $last = $script:EeParseLast; $why = $script:EeParseWhy
    $what = $null
    try {
        $script:EeLogScan = $null
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try { $all = Read-PantheonEeBytes -Stream $fs -At 0 -Count ([int]$script:EeLogBytes) } finally { $fs.Dispose() }
        $whole = (New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $all)), $script:EeUtf8)).ReadToEnd()
        $s2 = ConvertFrom-PantheonEeLog -Text $whole
        # (screens used equally often come in either order when a parse goes on from the last one's: put by name here)
        $flat = {
            param($o)
            $o = (ConvertTo-Json -InputObject $o -Depth 12 -Compress) | ConvertFrom-Json
            foreach ($x in @($o.activities) + @($o.missions)) { if ($x -and $x.PSObject.Properties['screens']) { $x.screens = @($x.screens | Sort-Object { [string]$_.name }) } }
            ConvertTo-Json -InputObject $o -Depth 12 -Compress
        }
        if ((ConvertTo-Json -InputObject $Session -Depth 12 -Compress) -cne (ConvertTo-Json -InputObject $s2 -Depth 12 -Compress) -and (& $flat $Session) -cne (& $flat $s2)) { $what = 'the session read from the picked lines is not the whole log''s' }
        elseif ($Evidence -cne (Get-PantheonEeEvidence -Text $whole)) { $what = 'the evidence extract of the picked lines is not the whole log''s' }
    } catch { $what = 'the whole log read beside the picked lines failed: ' + $_.Exception.Message }
    finally { $script:EeLogScan = $scan; $script:EeParseKept = $parse; $script:EeParseLast = $last; $script:EeParseWhy = $why }
    $Store['linesCompared'] = [int]$Store['linesCompared'] + 1
    Add-PantheonEeBothWaysNote -Store $Store -What $what
}

function Update-PantheonEeLogRead {
    # Reads EE.log now and stores its session. Returns @{ ok; startedAt; missions; trades; problem }.
    param($Settings, [long]$NowMs = 0)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMsA })
    # (2026-12-18, the session-records rework) How the reading went, for the helper's /api/perf: the log's size, whether
    # the text was read whole or only its new part, how many searches kept what they found before, and each step's ms.
    $st0 = [ordered]@{ full = $script:EeLogStats.full; part = $script:EeLogStats.part; kept = $script:EeLogStats.kept; missed = $script:EeLogStats.missed; again = $script:EeLogStats.again }
    $sw = [System.Diagnostics.Stopwatch]::StartNew(); $ms = [ordered]@{}
    # (2026-12-19, the pauses) and the memory each step made (MB, all threads), when the helper counts it (its pause
    # clock turns AppDomain monitoring on): what makes the full collections that stop the helper
    $mb = [ordered]@{}; $mbOn = [AppDomain]::MonitoringIsEnabled; $mbAt = $(if ($mbOn) { [AppDomain]::CurrentDomain.MonitoringTotalAllocatedMemorySize } else { 0 })
    $mbStep = { param([string]$n) if ($mbOn) { $x = [AppDomain]::CurrentDomain.MonitoringTotalAllocatedMemorySize; $mb[$n] = [math]::Round(($x - $mbAt) / 1MB, 1); $mbAt = $x } }
    $path = Get-PantheonEeLogPath
    # (2026-12-27, memory in play) Nothing a reader uses was added since the last reading that went well: its session stands.
    # What does not come from the log (whose session it is, one to read again, the ledger's other sources) is looked at as ever.
    $was = $script:EeLastRead
    if (Test-PantheonEeLogNothingNew -Settings $Settings -Path $path -Kept $was -NowMs $now) {
        $ms.read = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'read'
        $ms.parse = 0; $mb.parse = 0
        try { [void](Update-PantheonEeSessionAccounts -Settings $Settings) } catch { Add-PantheonFault -Step 'EE.log: whose session it was' -Err $_ }
        $ms.save = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'save'
        try { Set-PantheonEeLineKindsDue -Settings $Settings -LogPath $path -Build $was.build -KnownWords (Get-PantheonEeKnownWords) -Names @($was.name) -ReadAt $now } catch { Add-PantheonFault -Step 'EE.log: the line kinds' -Err $_ }
        $ms.kinds = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'kinds'
        $reread = Update-PantheonEeReread -Settings $Settings
        $ms.reread = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'reread'
        $ledger = Update-PantheonMissionLedger -Settings $Settings
        $ms.ledger = $sw.ElapsedMilliseconds; . $mbStep 'ledger'
        $how = [ordered]@{ chars = $was.chars; read = 'none'; bytes = $script:EeLogBytes; parse = 'nothing new'; parseWhy = ''; keptNext = 'kept'
            ledgerDid = [string]$(if ($script:EeLedgerLast) { @($script:EeLedgerLast.did) -join ',' } else { '' }); ledgerWhy = [string]$(if ($script:EeLedgerLast) { ([string]$script:EeLedgerLast.why -split ': ', 2)[0] } else { '' }); kept = 0; missed = 0; again = 0; ms = $ms }
        if ($mbOn) { $how.mb = $mb }
        return [pscustomobject]@{ ok = $true; startedAt = $was.startedAt; missions = $was.missions; trades = $was.trades; ledgerMissions = $ledger; problem = ''; saveProblem = ''; rereadProblem = $script:EeRereadProblem
            checks = $was.checks; reread = $reread; how = $how }
    }
    $script:EeLastRead = $null; $script:EeKindsTo = $null
    $text = Read-PantheonEeLogTextKept -Path $path -Lines   # (2026-12-18) only what was added since the last reading is read; (2026-12-25) and only the lines the readers use
    $ms.read = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'read'
    if ($null -eq $text) { return [pscustomobject]@{ ok = $false; startedAt = $null; missions = 0; trades = 0; problem = 'EE.log was not found or could not be read' } }
    $how = [ordered]@{ chars = $text.Length; read = $(if ($script:EeLogStats.full -gt $st0.full) { 'whole' } elseif ($script:EeLogStats.part -gt $st0.part) { 'part' } else { 'none' }); bytes = $script:EeLogBytes }
    $session = ConvertFrom-PantheonEeLog -Text $text
    $evidence = $(if ($session) { Get-PantheonEeEvidence -Text $text } else { '' })
    if (-not (Test-PantheonEeLinesEnough)) {
        # (2026-12-25) a reader searched for something the picked lines were not picked for: the whole log then
        $text = Read-PantheonEeLogTextKept -Path $path -Lines
        if ($null -eq $text) { return [pscustomobject]@{ ok = $false; startedAt = $null; missions = 0; trades = 0; problem = 'EE.log was not found or could not be read' } }
        $how.chars = $text.Length; $session = ConvertFrom-PantheonEeLog -Text $text
        $evidence = $(if ($session) { Get-PantheonEeEvidence -Text $text } else { '' })
    }
    $bothRead = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays')   # only the test suite puts a table there
    if ($bothRead -and $script:EeLogKept -and $script:EeLogKept['lines']) { Compare-PantheonEeLinesPicked -Store $bothRead -Path $path -Session $session -Evidence $evidence }
    $ms.parse = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'parse'
    $how.parse = $(if ($script:EeParseLast -eq 'resumed') { 'resumed' } else { 'whole' })   # (step 2) the parse went on from the last reading's, or read it all
    # (2026-12-18) why it read it all ('' when it went on, or for a first reading): the last reading's state refused
    # ("whole: matches not kept", ...) or none kept; and what it found about the next one ("nothing kept", a copy refused)
    $how.parseWhy = [string]$(if ($script:EeParseLast -like 'whole: *') { $script:EeParseLast.Substring(7) } elseif ($script:EeParseLast -eq 'whole') { 'none kept' } else { '' })
    # (the words only: an exception's message stays in the reader, Get-PantheonEeLogReadStats; a type the copy refused is told)
    $how.keptNext = [string]$(if ($script:EeParseKept) { 'kept' } elseif ($script:EeParseWhy -cmatch '^not copied: a [A-Za-z0-9_.`+\[\], ]{1,200}$') { $script:EeParseWhy } elseif ($script:EeParseWhy) { ($script:EeParseWhy -split ': ', 2)[0] } else { 'none' })
    if (-not $session) { Clear-PantheonEeRegexTexts; return [pscustomobject]@{ ok = $false; startedAt = $null; missions = 0; trades = 0; problem = 'EE.log has no session start yet' } }
    # (2026-12-23, the account import race) A session file held open (a reader, a backup) or a drive refusing the write:
    # before, the write failed quietly; now it throws, so it is caught here, said in the answer (saveProblem, a step error
    # in the helper) and the reading goes on. The index is written only after the session file, so it never says read
    # for a session not saved, and the helper reads the log again at its next watch, saving the session then.
    $saveProblem = ''
    try { Save-PantheonEeSession -Settings $Settings -Session $session -ReadAt $now -Evidence $evidence }
    catch { $saveProblem = 'the session could not be saved: ' + $_.Exception.Message }
    # (2026-12-19, step 2a) kept sessions an account can now be told for carry its key from now on
    try { [void](Update-PantheonEeSessionAccounts -Settings $Settings) } catch { Add-PantheonFault -Step 'EE.log: whose session it was' -Err $_ }
    $ms.save = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'save'
    # (0.1.89, line kinds off the reading's path) the count is left for a quiet moment, or for when the page asks
    # (Update-PantheonEeLineKindsNow): a note of what it goes by
    try { Set-PantheonEeLineKindsDue -Settings $Settings -LogPath $path -Build ([string]$session.build) -KnownWords (Get-PantheonEeKnownWords) -Names @([string]$session.displayName) -ReadAt $now } catch { Add-PantheonFault -Step 'EE.log: the line kinds' -Err $_ }
    $ms.kinds = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'kinds'
    $reread = Update-PantheonEeReread -Settings $Settings
    $ms.reread = $sw.ElapsedMilliseconds; $sw.Restart(); . $mbStep 'reread'
    $ledger = Update-PantheonMissionLedger -Settings $Settings
    $ms.ledger = $sw.ElapsedMilliseconds; . $mbStep 'ledger'
    # (2026-12-18) whether the ledger was answered from its kept record or worked out the whole way, and why not kept
    # (the words only: an unexpected error's message stays out); live after a mission it was the whole way each reading
    $lgLast = $script:EeLedgerLast
    $how.ledgerDid = [string]$(if ($lgLast) { @($lgLast.did) -join ',' } else { '' })
    $how.ledgerWhy = [string]$(if ($lgLast) { ([string]$lgLast.why -split ': ', 2)[0] } else { '' })
    $how.kept = $script:EeLogStats.kept - $st0.kept; $how.missed = $script:EeLogStats.missed - $st0.missed; $how.again = $script:EeLogStats.again - $st0.again; $how.ms = $ms
    if ($mbOn) { $how.mb = $mb }
    if (-not $saveProblem -and $script:EeLogKept) {
        $script:EeLastRead = @{ root = [string]$Settings.DataRoot; at = $now; bytes = [long]$script:EeLogKept.bytes; chars = $text.Length; build = [string]$session.build; name = [string]$session.displayName; startedAt = $session.startedAt; missions = @($session.missions).Count; trades = @($session.trades).Count; checks = $session.checks
            file = (Join-Path (Get-PantheonEeSessionsDir -Settings $Settings) ([string]$session.startedAt + '.json')) }
    }
    Clear-PantheonEeRegexTexts   # (0.1.89) the regexes kept let go of this reading's text
    return [pscustomobject]@{ ok = $true; startedAt = $session.startedAt; missions = @($session.missions).Count; trades = @($session.trades).Count; ledgerMissions = $ledger; problem = ''; saveProblem = $saveProblem; rereadProblem = $script:EeRereadProblem
        checks = $session.checks; reread = $reread; how = $how }
}

# ---------------------------------------------------------------------------------------------------------------
# Mission ledger (P1, docs/planning/18-play-analytics.md): every mission ever read, kept forever per account in
# accounts/<key>/missions.jsonl (one JSON line per mission, oldest first). Sessions are kept only 50 deep; the
# ledger is how missions outlive them. Written from the account's sessions after each EE.log read; a mission
# still running when the log was read is replaced when it finishes (the id is the session start + its start).

$script:EeWeaponSlots = @('LONG_GUN_SLOT', 'PISTOL_SLOT', 'MELEE_SLOT', 'HEAVY_GUN_SLOT')

function Get-PantheonMissionUsage {
    # Splits a mission's per-slot XP into its sources (Warframe affinity rules, plan §2.2): the even-split pool
    # each weapon got, each weapon's own-kill XP, the Warframe's ability-only XP, and the shared pool. Exalted
    # weapons (SPECIAL_A/B) mirror the Warframe and are never counted as their own usage.
    param($Used)
    $u = @($Used)
    $frame = @($u | Where-Object { $_.slot -eq 'SUIT_SLOT' }) | Select-Object -First 1
    $exalted = @($u | Where-Object { $_.slot -match '^SPECIAL_' })
    $weapons = @($u | Where-Object { $script:EeWeaponSlots -contains $_.slot })
    $other = @($u | Where-Object { $_.slot -ne 'SUIT_SLOT' -and $_.slot -notmatch '^SPECIAL_' -and $script:EeWeaponSlots -notcontains $_.slot })
    $frameXp = $(if ($frame) { [long]$frame.xp } else { $null })
    $n = $weapons.Count
    $pool = $null; $poolExact = $false; $weaponKills = [ordered]@{}; $frameGeneral = [long]0; $sharedPool = [long]0
    if ($n -gt 0) {
        $pool = [long](($weapons | ForEach-Object { [long]$_.xp } | Measure-Object -Minimum).Minimum)
        $poolExact = (@($weapons | Where-Object { [long]$_.xp -eq $pool }).Count -ge 2)
        foreach ($w in $weapons) { $weaponKills[[string]$w.itemId] = [long]$w.xp - $pool }
        $frameGeneral = [long][Math]::Round($pool * $n / 3.0)
        $sharedPool = $frameGeneral + $pool * $n
    }
    $killSum = [long](($weaponKills.Values | Measure-Object -Sum).Sum)
    $abilityOnly = $(if ($null -ne $frameXp) { $frameXp - $frameGeneral - $killSum } else { $null })
    $evenSplit = $(if ($n -ge 2) { $poolExact } else { $null })
    $mirror = $(if ($exalted.Count -gt 0 -and $null -ne $frameXp) { [bool](@($exalted | Where-Object { [long]$_.xp -ne $frameXp }).Count -eq 0) } else { $null })
    return [ordered]@{
        frameItemId = $(if ($frame) { [string]$frame.itemId } else { $null })
        weapons     = $n
        pool        = $pool
        poolExact   = $poolExact
        weaponKills = $weaponKills
        abilityOnly = $abilityOnly
        sharedPool  = $sharedPool
        otherSlots  = @($other | ForEach-Object { [string]$_.slot })
        checks      = [ordered]@{ evenSplit = $evenSplit; exaltedMirror = $mirror; abilityNotNegative = $(if ($null -ne $abilityOnly) { $abilityOnly -ge 0 } else { $null }) }
    }
}

function Get-PantheonEeField {
    # A field of an activity that may be missing: sessions saved before a field existed are read back without it.
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    # (2026-12-18) A kept session's dictionaries (Read-PantheonEeSessionFile) have ContainsKey, not Contains.
    if ($Object -is [System.Collections.Generic.Dictionary[string, object]]) { if ($Object.ContainsKey($Name)) { return $Object[$Name] }; return $null }
    if ($Object -is [System.Collections.IDictionary]) { if ($Object.Contains($Name)) { return $Object[$Name] }; return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Get-PantheonEeInvasionRewards {
    # R146 4a: every invasion in the cached world state (open or completed) by id ->
    # @{ node; attacker = @(@{ itemType; count }); defender = @(...) }. Empty when there is no readable copy.
    param([string]$Path)
    $out = @{}
    if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return $out }
    try { $ws = [IO.File]::ReadAllText($Path, $script:EeUtf8) | ConvertFrom-Json } catch { return $out }
    if (-not $ws -or -not $ws.PSObject.Properties['Invasions']) { return $out }
    $rows = {
        param($r)
        $list = @()
        if ($null -eq $r) { return ,$list }
        if ($r.PSObject.Properties['countedItems']) {
            foreach ($c in @($r.countedItems)) {
                if ($c -and $c.PSObject.Properties['ItemType'] -and [string]$c.ItemType -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') {
                    $n = 1L; if ($c.PSObject.Properties['ItemCount']) { [void][long]::TryParse([string]$c.ItemCount, [ref]$n) }
                    if ($n -lt 1 -or $n -gt 1000000) { $n = 1L }
                    $list += [ordered]@{ itemType = [string]$c.ItemType; count = $n }
                }
            }
        }
        if ($r.PSObject.Properties['items']) {
            foreach ($i in @($r.items)) { if ($i -is [string] -and $i -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $list += [ordered]@{ itemType = $i; count = 1L } } }
        }
        return ,$list
    }
    foreach ($inv in @($ws.Invasions | Where-Object { $_ } | Select-Object -First 200)) {
        $id = $null
        if ($inv.PSObject.Properties['_id']) { $o = $inv._id; $id = $(if ($o -is [string]) { $o } elseif ($o -and $o.PSObject.Properties['$oid']) { [string]$o.'$oid' } else { $null }) }
        if (-not $id -or $id -notmatch '^[0-9a-fA-F]{24}$') { continue }
        $att = $(if ($inv.PSObject.Properties['AttackerReward']) { $inv.AttackerReward } else { $null })
        $def = $(if ($inv.PSObject.Properties['DefenderReward']) { $inv.DefenderReward } else { $null })
        # An attacker side with no reward is written as an empty list.
        if ($att -is [array]) { $att = $null }
        $out[$id.ToLowerInvariant()] = @{ node = $(if ($inv.PSObject.Properties['Node']) { [string]$inv.Node } else { $null }); attacker = (& $rows $att); defender = (& $rows $def) }
    }
    return $out
}

function Set-PantheonMissionInvasionReward {
    # R146 4a: the reward of the side the player fought for, from the world state, on an invasion mission that
    # has none yet. Kept once found (the invasion leaves the world state when it ends).
    param($Mission, $Invasions, [long]$NowMs)
    $inv = Get-PantheonEeField $Mission 'invasion'
    if (-not $inv -or (Get-PantheonEeField $inv 'reward')) { return }
    $id = [string](Get-PantheonEeField $inv 'id'); $side = [string](Get-PantheonEeField $inv 'side')
    if (-not $id -or -not $Invasions.ContainsKey($id) -or @('attacker', 'defender') -notcontains $side) { return }
    $items = @($Invasions[$id][$side])
    if ($items.Count -eq 0) { return }
    $inv | Add-Member -NotePropertyName reward -NotePropertyValue ([pscustomobject]@{ items = @($items | ForEach-Object { [pscustomobject]$_ }); readAt = $NowMs }) -Force
}

function ConvertFrom-PantheonEeVector {
    # "-40, -1.5, 3" (inside the game's "Vector(...)") as three numbers, or $null.
    param([string]$Text)
    $n = @([regex]::Matches($Text, '-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?') | ForEach-Object { [math]::Round([double]::Parse($_.Value, [Globalization.CultureInfo]::InvariantCulture), 2) })
    if ($n.Count -ne 3) { return $null }
    return , $n
}

function Get-PantheonEeEndTiles {
    # (2026-12-25) The tiles a mission begins and ends in, as the log names them, or $null for each it does not tell. The
    # log never lists a level's tiles (13 logs looked through), and a tileset loaded fresh names pieces this level does not
    # have ("HMSpawn01", "HMSpawn02" and "HMExit01" together), so such names are not used. Two places tell it surely:
    #  - a road on Fornax: its level names both ends ("DocksToCasinoSpy": LandmarkDocks to LandmarkCasino);
    #  - the Zariman left on foot: the lift to the hub (HubMissionsElevator, 3 units from the player in 3 of 3).
    param($Activity)
    $level = [string](Get-PantheonEeField $Activity 'level')
    $road = [regex]::Match($level, '/TauFornax/(?<a>Docks|Junkyard|Casino)To(?<b>Docks|Junkyard|Casino)[A-Z]')
    if ($road.Success) { return @{ spawn = 'Landmark' + $road.Groups['a'].Value; extract = 'Landmark' + $road.Groups['b'].Value } }
    if ($level -match '/Zariman/' -and (Get-PantheonEeField $Activity 'extractPos')) { return @{ spawn = $null; extract = 'HubMissionsElevator' } }
    return $null
}

function ConvertTo-PantheonMissionRecord {
    param($Session, $Activity)
    $variant = $(if ($Activity.gameRules) { Split-Path ([string]$Activity.gameRules) -Leaf } elseif ($Activity.alert) { 'alert' } elseif ($Activity.mode -and $Activity.mode -ne 'THE STEEL PATH') { ([string]$Activity.mode).ToLowerInvariant() } else { 'normal' })
    return [ordered]@{
        id = ([string]$Session.startedAt + '-' + [string]$Activity.startedAt)
        source = 'eelog'; build = $Session.build; sessionStartedAt = $Session.startedAt
        startedAt = $Activity.startedAt; endedAt = $Activity.endedAt; durationMs = $Activity.durationMs; inMissionMs = $Activity.inMissionMs
        kind = $Activity.kind; name = $Activity.name; planet = $Activity.planet; node = $Activity.node; missionType = $Activity.missionType
        faction = $Activity.faction; variant = $variant; rewardDeck = $Activity.rewardDeck; tier = $Activity.tier
        enemyLevels = [ordered]@{ min = $Activity.minEnemyLevel; max = $Activity.maxEnemyLevel }
        steelPath = $Activity.steelPath; steelPathEvidence = @($Activity.steelPathEvidence)
        alert = $Activity.alert; fixedReward = $Activity.fixedReward; maxWaves = $Activity.maxWaves; mode = $Activity.mode
        invasion = (Get-PantheonEeField $Activity 'invasion'); quest = (Get-PantheonEeField $Activity 'quest')
        joinedInProgress = [bool](Get-PantheonEeField $Activity 'joinedInProgress')   # s58: joined a squad mid-mission
        # s58 (plan 40): what the objective came to (defense / disruption / spy), the rewards committed, extraction
        prisonersFreed = (Get-PantheonEeField $Activity 'prisonersFreed')   # (parser 26)
        objective = (Get-PantheonEeField $Activity 'objective'); rewardsGiven = (Get-PantheonEeField $Activity 'rewardsGiven'); extractAt = (Get-PantheonEeField $Activity 'extractAt')
        spawnedAt = (Get-PantheonEeField $Activity 'spawnedAt')   # parser 24: the player can move (startedAt is its level loading)
        extractPos = (Get-PantheonEeField $Activity 'extractPos')   # parser 24: where the player walked out ([x, y, z], the game's units), $null when not written
        spawnTile = $(if ($ends = Get-PantheonEeEndTiles -Activity $Activity) { $ends.spawn } else { $null }); extractTile = $(if ($ends) { $ends.extract } else { $null })
        # s58 (plan 40): endless rewards paid out with their rotations; a fissure's relics, relic rounds and own rewards
        endless = (Get-PantheonEeField $Activity 'endless'); fissure = (Get-PantheonEeField $Activity 'fissure')
        tau = (Get-PantheonEeField $Activity 'tau')   # s59: a Recall's objectives, Primes, Focus upgrades and finale
        enemyInfo = (Get-PantheonEeField $Activity 'enemyInfo'); siphons = (Get-PantheonEeField $Activity 'siphons')   # parser 20
        enemies = (Get-PantheonEeField $Activity 'enemies')   # 2026-12-12: every creature the mission made, type -> count
        jobs = @(Get-PantheonEeField $Activity 'jobs' | Where-Object { $_ })   # s59: the bounties played in it, stage by stage
        checks = @(Get-PantheonEeField $Activity 'checks' | Where-Object { $_ })   # layer 2 (and 3, 4 at the ledger)
        squadMax = $Activity.squadMax; outcome = $Activity.outcome; outcomeAt = $Activity.outcomeAt; creditsReward = $Activity.creditsReward; standingXp = $Activity.standingXp
        used = @($Activity.used); usage = (Get-PantheonMissionUsage -Used $Activity.used)
        # (data convergence, step 3) The weekly and daily missions the account record lays over the copy (plan 43): a
        # sortie's or Archon Hunt's id ("<node>_<id>"), a periodic mission's tag and cooldown (seconds), from the settings.
        periodic = (Get-PantheonMissionPeriodic -Activity $Activity)
        archimedea = (Get-PantheonMissionArchimedea -Activity $Activity)   # parser 29: which Archimedea run it belongs to, and its place in it
    }
}

function Get-PantheonMissionArchimedea {
    # A Deep or Temporal Archimedea mission: { kind CT_LAB | CT_HEX; deviation; n }, $null for any other. (2026-12-26, the
    # owner: the three missions "tracked together as a group"; app/js/engine/mission-groups.js puts them together.)
    # kind and deviation from the settings' goalTag ("LabConquest_<deviation>"), which every mission of a run has its own
    # of; n (1 to 3) from the host's count line, $null when it was not written (a squad member's log may lack it).
    param($Activity)
    $info = Get-PantheonEeField $Activity 'info'; $count = Get-PantheonEeField $Activity 'conquest'
    $goal = $(if ($null -ne $info) { Get-PantheonEeField $info 'goalTag' } else { $null })
    $tag = [regex]::Match("$goal", '^(?<k>Lab|Hex)Conquest(?:_(?<d>[A-Za-z0-9_]{1,60}))?$')
    $kind = $(if ($tag.Success) { $(if ($tag.Groups['k'].Value -eq 'Lab') { 'CT_LAB' } else { 'CT_HEX' }) } elseif ($null -ne $count) { [string](Get-PantheonEeField $count 'kind') } else { '' })
    if ($kind -ne 'CT_LAB' -and $kind -ne 'CT_HEX') { return $null }
    $n = $(if ($null -ne $count) { [int](Get-PantheonEeField $count 'n') } else { 0 })
    return [ordered]@{ kind = $kind; deviation = $(if ($tag.Success -and $tag.Groups['d'].Success) { $tag.Groups['d'].Value } else { $null }); n = $(if ($n -ge 1 -and $n -le 9) { $n } else { $null }) }
}

function Get-PantheonMissionPeriodic {
    # A mission's sortie id and periodic tag from its settings ($null when it has neither): { sortieId; step; tag; cooldown }.
    # step (parser 29): which of the sortie's or Archon Hunt's three it is, from its sortieTag (Mission1, Mission2, Final:
    # 10 Archon Hunt missions in the owner's logs), else $null.
    param($Activity)
    $info = Get-PantheonEeField $Activity 'info'
    if ($null -eq $info) { return $null }
    $sid = [string](Get-PantheonEeField $info 'sortieId'); $tag = [string](Get-PantheonEeField $info 'periodicMissionTag')
    if ($sid -notmatch '^[A-Za-z0-9_]+_[0-9a-f]{24}$') { $sid = '' }
    if ($tag -notmatch '^[A-Za-z0-9_]{1,40}$') { $tag = '' }
    if (-not $sid -and -not $tag) { return $null }
    $cd = [long]0; $c0 = Get-PantheonEeField $info 'periodicMissionCooldown'; if ($null -ne $c0) { [void][long]::TryParse([string]$c0, [ref]$cd) }
    $step = $(if ($sid) { switch ([string](Get-PantheonEeField $info 'sortieTag')) { 'Mission1' { 1 } 'Mission2' { 2 } 'Final' { 3 } default { $null } } } else { $null })
    return [ordered]@{ sortieId = $(if ($sid) { $sid } else { $null }); step = $step; tag = $(if ($tag) { $tag } else { $null }); cooldown = $cd }
}

function Copy-PantheonMissionKept {
    # What a stored mission keeps of its attribution until it is worked out again (Set-PantheonMissionAttribution), laid
    # over the mission just made from its session (-To), in this order, each field the stored one has.
    # (2026-12-18) In one Add-Member: one for each field took about 2.6 ms a mission, the same in one 0.4 ms, and it
    # runs for every mission of the ledger at each working-out. -To never has these fields (a record has none).
    # (0.1.89, wave C [70]) In the order the attribution lays them (Set-PantheonMissionAttribution: snapshots, boosted,
    # confidence, ...): with 'boosted' after 'loadout' here, a mission's line came out with the same fields in another
    # order once the attribution let it go (3 days after it), so each was written once more, and right after a ledger was
    # first made every line older than 3 days was (246 of 300 on made-up data).
    param($From, $To)
    $add = [ordered]@{}
    foreach ($f in 'snapshots', 'boosted', 'confidence', 'windowMissions', 'changes', 'xpGained', 'loadout', 'loadoutLookedBack') {
        if ($From.PSObject.Properties[$f]) { $add[$f] = $From.$f }
    }
    if ($add.Count) { $To | Add-Member -NotePropertyMembers $add -Force }
}

function Get-PantheonMissionLedgerPath {
    param($Settings, [string]$Key)
    return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'missions.jsonl')
}

# (2026-12-15) The ledger's file is replaced in one step, and is never taken for missing while it is there. Before,
# the new text was written beside the ledger, the ledger removed, and the new file moved into its place: for a
# moment there was no ledger. Whoever looked just then (the other of the two jobs that write it, or the next start
# after a kill at that moment) took the account for one without a ledger and wrote it again from the 50 kept
# sessions alone: every older mission gone for good, and nothing said. Two savers at once also left their ".part"
# files behind (the second one's move found the place taken). Tried on a made-up file, a reader looking as fast as
# it could while the file was saved 400 times: not there in 2,158 of its 5,267 looks the old way, in none of 20,727
# this way.
# Now the new text is written beside the ledger and through to the disk, then put in the ledger's place by Windows'
# own replacing move (MoveFileEx, which the framework's FileSystem.MoveFile calls when told to overwrite): at every
# moment a reader finds the old ledger or the new one, whole. Windows refuses that move while anyone has the
# ledger open, and refuses a reader in the moment of the move, so both try again for a while (EeLedgerTries times,
# EeLedgerWaitMs apart: two seconds). If it still cannot be done the step THROWS: the ledger stays as it was, with
# nothing beside it, and the next reading works the account out again. A ledger that is there and cannot be read
# is never the same as no ledger.
$script:EeLedgerTries = 40
$script:EeLedgerWaitMs = 50

function Read-PantheonMissionLedgerLines {
    # The ledger's lines as they stand; $null when there is no ledger file. Throws when the file is there and could
    # not be read in -Tries tries (0: the module's own count).
    # ONE catch, and the kind of failure looked at inside it. Written first with a catch for each kind (no such
    # file, no such folder, the rest) it read a ledger in use as "no ledger" once it had run for a while: Windows
    # PowerShell 5.1 compiles a function in the background when it has run 32 times, and from then on a failure
    # that belongs to the third or a later catch clause of a try is given to the clause before it (tried on twelve
    # shapes of try and five kinds of failure, 2026-12-15; one or two clauses were right every time). The suite
    # holds every script of the project to two clauses.
    # (2026-12-25, memory) -Told: a table that is told the mark of the file's bytes ('none' when there is no ledger), taken
    # a piece at a time while nobody can write the file; the lines given are of those very bytes. -Known: @{ mark; lines }
    # of an earlier reading, whose lines are given when the mark is the same. -MarkOnly, with -Told: the mark, no lines.
    param([string]$Path, [int]$Tries = 0, $Told = $null, $Known = $null, [switch]$MarkOnly)
    if ($Tries -le 0) { $Tries = [int]$script:EeLedgerTries }
    if ($null -ne $Told) { $Told['mark'] = 'none' }
    $why = ''
    for ($try = 1; $try -le $Tries; $try++) {
        if (-not [IO.File]::Exists($Path)) { return $null }
        try {
            if ($null -eq $Told) { $read = [IO.File]::ReadAllLines($Path, $script:EeUtf8); return ,$read }
            $stream = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read, 16384)
            try {
                $mark = Get-PantheonStreamMark -Stream $stream
                $read = $null
                if (-not $MarkOnly) {
                    if ($null -ne $Known -and $null -ne $Known['lines'] -and [string]$Known['mark'] -ceq $mark) { $read = $Known['lines'] }
                    else {
                        $list = [System.Collections.Generic.List[string]]::new()
                        $stream.Position = 0
                        $reader = New-Object System.IO.StreamReader($stream, $script:EeUtf8, $true)
                        while ($null -ne ($one = $reader.ReadLine())) { $list.Add($one) }
                        $read = $list.ToArray()
                    }
                }
            } finally { $stream.Dispose() }
            $Told['mark'] = $mark
            return ,$read
        } catch {
            $met = $_.Exception.GetBaseException()
            if ($met -is [System.IO.FileNotFoundException] -or $met -is [System.IO.DirectoryNotFoundException]) { return $null }
            $why = $met.GetType().Name
            if ($try -lt $Tries) { Start-Sleep -Milliseconds ([int]$script:EeLedgerWaitMs) }
        }
    }
    throw "The mission ledger is there and could not be read ($why). It was left as it is."
}

function Save-PantheonMissionLedgerText {
    # Puts -Text in the ledger's place, whole or not at all (see above). Throws when it could not: the ledger is
    # then as it was, and nothing is left beside it.
    # (2026-12-25, memory) -Lines instead: the lines, each with a line end after it, written one at a time (the same
    # bytes as their text in one piece, which took three copies of the whole ledger). -Told: a table told the mark of the
    # bytes written, as Read-PantheonMissionLedgerLines -Told tells it.
    param([string]$Path, [string]$Text, $Lines = $null, $Told = $null)
    $dir = Split-Path $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $part = $Path + '.' + [guid]::NewGuid().ToString('N') + '.part'   # the EE.log and AlecaFrame jobs both write it
    $moved = $false; $why = ''
    try {
        $stream = New-Object System.IO.FileStream($part, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None, 16384)
        try {
            if ($null -ne $Lines) {
                foreach ($one in $Lines) { $bytes = $script:EeUtf8.GetBytes([string]$one + "`n"); $stream.Write($bytes, 0, $bytes.Length) }
            } else { $bytes = $script:EeUtf8.GetBytes($Text); $stream.Write($bytes, 0, $bytes.Length) }
            $bytes = $null
            $stream.Flush($true)
            if ($null -ne $Told) { $stream.Position = 0; $Told['mark'] = Get-PantheonStreamMark -Stream $stream }
        } finally { $stream.Dispose() }
        for ($try = 1; $try -le [int]$script:EeLedgerTries -and -not $moved; $try++) {
            try { [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($part, $Path, $true); $moved = $true }
            catch { $why = $_.Exception.GetBaseException().GetType().Name; if ($try -lt [int]$script:EeLedgerTries) { Start-Sleep -Milliseconds ([int]$script:EeLedgerWaitMs) } }
        }
    } catch { $why = $_.Exception.GetBaseException().GetType().Name }
    finally { if (-not $moved) { try { if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) } } catch { } } }
    if (-not $moved) { throw "The mission ledger could not be written ($why). It was left as it was." }
}

# (2026-12-18, the session-records rework) The page's two big answers were made whole each time they changed: every
# reading that changes the log saves the current session, and the page asks for the sessions every ten seconds, so
# after nearly every reading the helper turned 20 sessions (all their places) and every trade, purchase and conquest
# of 50 into JSON again, on its own thread: on 20 made-up sessions of 2.2 MB, 532 MB made in 1.8 s for 47 MB of JSON.
# The mission ledger's answer was made the same way at each mission's end. Now each item's JSON is made once and
# kept: a kept session's (and its trades', purchases' and conquests') with the item itself, which stays the same
# object while its file is the same (Get-PantheonEeSessions keeps it so, and nothing changes it), and a ledger row's
# with its line. The answers are the same bytes: inside an answer such an item is two levels down (the answer, its
# list), and ConvertTo-Json -Depth 10 writes it there as it writes the item alone with -Depth 8 (the test suite
# compares the two ways).
$script:EeJsonOfItem = [System.Runtime.CompilerServices.ConditionalWeakTable[object,string]]::new()
$script:EeMissionRows = $null   # (2026-12-25) the ledger rows' JSON, kept as bytes by line (Pantheon.MissionRows, see Get-PantheonMissionsBody); $false: could not be compiled
$script:EeJsonStats = @{ made = 0; kept = 0 }   # items whose JSON was made, and taken as kept (the suite looks)

function ConvertTo-PantheonEeAnswerJson {
    # The JSON `$Data | ConvertTo-Json -Compress -Depth 10` gives, where the fields named in -Lists are lists of kept
    # items, each item's JSON taken as kept (see above). -Data: an ordered dictionary.
    param($Data, [string[]]$Lists = @())
    $shell = [ordered]@{}; $parts = [ordered]@{}
    foreach ($k in @($Data.Keys)) {
        if ($Lists -contains $k) { $tok = '@@pantheon-list-' + $k + '-' + [guid]::NewGuid().ToString('N') + '@@'; $parts[$tok] = $Data[$k]; $shell[$k] = $tok }
        else { $shell[$k] = $Data[$k] }
    }
    $json = $shell | ConvertTo-Json -Compress -Depth 10
    # each list's items' JSON, then the answer put together once, in the order the lists stand in it
    $texts = @{}; $at = [System.Collections.Generic.List[object]]::new(); $size = [long]$json.Length
    foreach ($tok in @($parts.Keys)) {
        $js = [System.Collections.Generic.List[string]]::new()
        foreach ($it in @($parts[$tok])) {
            $j = $null
            if ($null -eq $it) { $j = 'null' }
            elseif ($script:EeJsonOfItem.TryGetValue($it, [ref]$j)) { $script:EeJsonStats.kept++ }
            else { $j = ConvertTo-Json -InputObject $it -Compress -Depth 8; $script:EeJsonOfItem.Add($it, $j); $script:EeJsonStats.made++ }
            $js.Add($j); $size += $j.Length + 1
        }
        $texts[$tok] = $js
        $at.Add([pscustomobject]@{ tok = $tok; i = $json.IndexOf('"' + $tok + '"', [StringComparison]::Ordinal) })
    }
    $sb = [System.Text.StringBuilder]::new([int][Math]::Min($size + 16, [int]::MaxValue))
    $from = 0
    foreach ($p in @($at | Sort-Object i)) {
        [void]$sb.Append($json, $from, $p.i - $from); [void]$sb.Append('[')
        $js = $texts[$p.tok]
        for ($k = 0; $k -lt $js.Count; $k++) { if ($k) { [void]$sb.Append(',') }; [void]$sb.Append($js[$k]) }
        [void]$sb.Append(']'); $from = $p.i + $p.tok.Length + 2
    }
    [void]$sb.Append($json, $from, $json.Length - $from)
    return $sb.ToString()
}

function Get-PantheonEeItemJson {
    # One item's JSON as ConvertTo-PantheonEeAnswerJson writes it in a list: made once and kept with the item ('null'
    # for $null).
    param($Item)
    if ($null -eq $Item) { return 'null' }
    $j = $null
    if ($script:EeJsonOfItem.TryGetValue($Item, [ref]$j)) { $script:EeJsonStats.kept++; return $j }
    $j = ConvertTo-Json -InputObject $Item -Compress -Depth 8; $script:EeJsonOfItem.Add($Item, $j); $script:EeJsonStats.made++
    return $j
}

# (2026-12-19, the pauses) The helper stops whole now and then (a quarter to half a second on made-up logs, longer on
# a long day) to collect its memory, and the more it makes and drops, the more often: what it made for /api/eelog was
# about half of it. The answer was made again twice for each reading of EE.log (when a reading starts and when it
# ends): the 50 kept sessions' conquests, purchases and trades gathered through PowerShell's pipeline, each item's
# kept JSON looked up and joined in a text, the text copied once more and turned into bytes; on 20 made-up sessions
# of 5.3 MB of answer, 100 MB made each time when no session had changed and 190 MB after a reading. Now each kept
# session's part of the answer is made once and kept with it (Get-PantheonEeAnswerParts), as each item's JSON is: its
# conquests', purchases' and trades' JSON, each list joined, and its light copy's; and the answer is written once,
# straight into its bytes (ConvertTo-PantheonEeAnswerBody). The same bytes: the suite compares them with
# ConvertTo-PantheonEeAnswerJson's.
$script:EeAnswerPartsOf = [System.Runtime.CompilerServices.ConditionalWeakTable[object,object]]::new()

function Get-PantheonEeAnswerParts {
    # A kept session's part of /api/eelog, kept with it: per list name (conquests, purchases, trades) the JSON of the
    # items the answer takes from it (`@(Get-PantheonEeField $s <name>) | Where-Object { $_ }`, as the helper gathers
    # them), joined with ',' ('' for none), and (light) the JSON of what Get-PantheonEeSessionLight gives for it, each
    # joined the same way.
    param($Session)
    # (a null session, which the readers never give: as the pipeline took it, nothing)
    if ($null -eq $Session) { return @{ conquests = ''; purchases = ''; trades = ''; light = '' } }
    $p = $null
    if ($script:EeAnswerPartsOf.TryGetValue($Session, [ref]$p)) { return $p }
    $p = @{}
    foreach ($n in 'conquests', 'purchases', 'trades') {
        $items = @(@(Get-PantheonEeField $Session $n) | Where-Object { $_ })
        $p[$n] = [string]::Join(',', [string[]]@(foreach ($it in $items) { Get-PantheonEeItemJson -Item $it }))
    }
    $lights = @(Get-PantheonEeSessionLight -Session $Session)
    $p.light = [string]::Join(',', [string[]]@(foreach ($it in $lights) { Get-PantheonEeItemJson -Item $it }))
    $script:EeAnswerPartsOf.Add($Session, $p)
    return $p
}

# (2026-12-19, the cold answer) The first /api/eelog after a start read every kept session file (50 of 2 MB on a long
# made-up week: seconds) to make their parts. Each part is now also kept on disk beside its session, in
# sessions\parts\<start>.part, with what it was made from: the session file's size and time of writing, and the size and
# time of writing of the code that made it (this file and helper\PantheonJson.cs, which reads the sessions). A part is
# taken from there only while all of these are the same; else the session is read and its part made and kept again.
# The file holds eight lines: a heading, the session file's stamp, the code's stamp, the session's displayName (JSON,
# for the account it belongs to), and the parts' light, conquests, purchases and trades (JSON, which has no line breaks).
$script:EePartsHead = 'pantheon-answer-part 1'
$script:EeCodeStamp = $null
$script:EeDiskParts = @{}   # path -> @{ stamp; part }: the parts taken from disk this run

function Get-PantheonEeCodeStamp {
    if (-not $script:EeCodeStamp) {
        $script:EeCodeStamp = (Get-PantheonFileStamp -Path $PSCommandPath) + '+' + (Get-PantheonFileStamp -Path (Join-Path $PSScriptRoot 'PantheonJson.cs'))
    }
    return $script:EeCodeStamp
}

function Read-PantheonEePartFile {
    # A part kept on disk, when it was made from a file with -Stamp by this code: @{ conquests; purchases; trades;
    # light; displayName }; else $null.
    param([string]$Path, [string]$Stamp)
    try {
        if (-not [System.IO.File]::Exists($Path)) { return $null }
        $l = [System.IO.File]::ReadAllText($Path, $script:EeUtf8).Split([char]10)
        if ($l.Count -ne 9 -or $l[8] -ne '' -or $l[0] -cne $script:EePartsHead -or $l[1] -cne $Stamp -or $l[2] -cne (Get-PantheonEeCodeStamp)) { return $null }
        $dn = $(if ($l[3] -ceq 'null') { $null } else { ConvertFrom-Json -InputObject $l[3] })
        return @{ light = $l[4]; conquests = $l[5]; purchases = $l[6]; trades = $l[7]; displayName = $dn }
    } catch { return $null }
}

function Save-PantheonEePartFile {
    # Keeps a part on disk (see above); a part with a line break in it (which JSON never has) is not kept.
    param([string]$Path, [string]$Stamp, $Part, $DisplayName)
    $tmp = $null
    try {
        $dn = $(if ($null -eq $DisplayName) { 'null' } else { ConvertTo-Json -InputObject ([string]$DisplayName) -Compress })
        $lines = @($script:EePartsHead, $Stamp, (Get-PantheonEeCodeStamp), $dn, [string]$Part.light, [string]$Part.conquests, [string]$Part.purchases, [string]$Part.trades)
        foreach ($x in $lines) { if ($x.Contains([string][char]10) -or $x.Contains([string][char]13)) { return } }
        $dir = Split-Path -Parent $Path
        if (-not [System.IO.Directory]::Exists($dir)) { [void][System.IO.Directory]::CreateDirectory($dir) }
        $tmp = $Path + '.tmp'
        [System.IO.File]::WriteAllText($tmp, ([string]::Join([string][char]10, [string[]]$lines) + [char]10), $script:EeUtf8)
        Move-PantheonFileOver -From $tmp -To $Path
    } catch {
        # (Bug hunt 8) A write that failed (the disk full) leaves no .tmp behind: nothing else would ever take it away.
        if ($tmp) { try { [System.IO.File]::Delete($tmp) } catch { } }
    }
}

function Get-PantheonEeAnswerKeptParts {
    # The parts of the kept sessions /api/eelog sends: the files Get-PantheonEeSessions reads, in its order, and with
    # -Key only those Get-PantheonEeSessionsForAccount keeps (the same login name rule). Each part from the session read
    # this run (kept with it, Get-PantheonEeAnswerParts), else from its copy on disk while that is still good, else from
    # the file read now (its part then kept on disk). The same parts, so the same bytes (the suite compares them).
    param($Settings, [string]$Key = '', [int]$Limit = 50)
    $dir = Get-PantheonEeSessionsDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { return , @() }
    $partsDir = Join-Path $dir 'parts'
    $out = [System.Collections.ArrayList]::new()
    $files = @(Get-PantheonEeSessionFileList -Settings $Settings -Key $Key -Limit $Limit)   # (step 2a) with -Key, the account's own
    $wrote = $false
    $script:EeSessionFilesUsedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    foreach ($f in $files) {
        $stamp = "$($f.Length):$($f.LastWriteTimeUtc.Ticks)"
        $pp = Join-Path $partsDir ($f.BaseName + '.part')
        $kept = $script:EeSessionFiles[$f.FullName]
        $part = $null
        if ($kept -and $kept.stamp -ceq $stamp) {
            $part = Get-PantheonEeAnswerParts -Session $kept.data
            $part = @{ light = $part.light; conquests = $part.conquests; purchases = $part.purchases; trades = $part.trades; displayName = (Get-PantheonEeField $kept.data 'displayName') }
        } else {
            $d = $script:EeDiskParts[$f.FullName]
            if ($d -and $d.stamp -ceq $stamp) { $part = $d.part }
            else {
                $part = Read-PantheonEePartFile -Path $pp -Stamp $stamp
                if (-not $part) {
                    $data = Read-PantheonEeSessionFile -Path $f.FullName
                    if (-not $data) { continue }   # (as Get-PantheonEeSessions: a file that cannot be read is left out, and tried again next time)
                    $script:EeSessionFiles[$f.FullName] = @{ stamp = $stamp; data = $data }
                    $made = Get-PantheonEeAnswerParts -Session $data
                    $part = @{ light = $made.light; conquests = $made.conquests; purchases = $made.purchases; trades = $made.trades; displayName = (Get-PantheonEeField $data 'displayName') }
                    Save-PantheonEePartFile -Path $pp -Stamp $stamp -Part $part -DisplayName $part.displayName; $wrote = $true
                }
                $script:EeDiskParts[$f.FullName] = @{ stamp = $stamp; part = $part }
            }
        }
        [void]$out.Add($part)
    }
    # parts of sessions no longer kept go (once something was written: the folder is not looked at on every answer)
    if ($wrote -and [System.IO.Directory]::Exists($partsDir)) {
        foreach ($pf in [System.IO.Directory]::GetFiles($partsDir, '*.part')) { if (-not [System.IO.File]::Exists((Join-Path $dir ([System.IO.Path]::GetFileNameWithoutExtension($pf) + '.json')))) { try { [System.IO.File]::Delete($pf) } catch { } } }
    }
    if ($script:EeDiskParts.Count -gt 60) { $keep = @{}; foreach ($f in $files) { $keep[$f.FullName] = $true }; foreach ($k in @($script:EeDiskParts.Keys)) { if (-not $keep.ContainsKey($k)) { $script:EeDiskParts.Remove($k) } } }
    return , @($out)
}

function ConvertTo-PantheonEeAnswerBody {
    # /api/eelog's answer as UTF-8 bytes (no byte order mark): the bytes of the JSON ConvertTo-PantheonEeAnswerJson
    # gives for -Head's fields (in their order) and then sessions (the first -First of -Kept, each as its light copy),
    # conquests, purchases and trades (from all of -Kept), as the helper gathered them for it. Written once, into an
    # array of the answer's size.
    # -Parts: (2026-12-19, the cold answer) the kept sessions' parts already had (Get-PantheonEeAnswerKeptParts), in
    # place of -Kept.
    param($Head, $Kept, [int]$First = 20, $Parts = $null)
    if ($null -ne $Parts) { $parts = [object[]]@($Parts) }
    else {
        # (no sessions: the helper's $( ) hands an empty list on as $null, which the pipeline took as nothing)
        $Kept = $(if ($null -eq $Kept) { ,@() } else { ,@($Kept) })
        $parts = [object[]]::new($Kept.Count)
        for ($i = 0; $i -lt $Kept.Count; $i++) { $parts[$i] = Get-PantheonEeAnswerParts -Session $Kept[$i] }
    }
    $Kept = $parts   # (only counted below)
    $shell = [ordered]@{}; foreach ($k in @($Head.Keys)) { $shell[$k] = $Head[$k] }
    $names = @('sessions', 'conquests', 'purchases', 'trades'); $toks = @{}
    foreach ($n in $names) { $toks[$n] = '@@pantheon-list-' + $n + '-' + [guid]::NewGuid().ToString('N') + '@@'; $shell[$n] = $toks[$n] }
    $json = $shell | ConvertTo-Json -Compress -Depth 10
    # the pieces in order: the shell's text between the lists, and each list's kept parts (those that are not empty)
    $pieces = [System.Collections.Generic.List[string]]::new()
    $at = @($names | ForEach-Object { [pscustomobject]@{ n = $_; i = $json.IndexOf('"' + $toks[$_] + '"', [StringComparison]::Ordinal) } } | Sort-Object i)
    $from = 0
    foreach ($a in $at) {
        $pieces.Add($json.Substring($from, $a.i - $from)); $pieces.Add('[')
        $field = $(if ($a.n -eq 'sessions') { 'light' } else { $a.n }); $upTo = $(if ($a.n -eq 'sessions') { [Math]::Min($First, $Kept.Count) } else { $Kept.Count })
        $any = $false
        for ($i = 0; $i -lt $upTo; $i++) { $t = [string]$parts[$i][$field]; if ($t.Length) { if ($any) { $pieces.Add(',') }; $pieces.Add($t); $any = $true } }
        $pieces.Add(']'); $from = $a.i + $toks[$a.n].Length + 2
    }
    $pieces.Add($json.Substring($from))
    $enc = New-Object System.Text.UTF8Encoding($false)
    $size = 0; foreach ($t in $pieces) { $size += $enc.GetByteCount($t) }
    $body = [byte[]]::new($size); $o = 0
    foreach ($t in $pieces) { $o += $enc.GetBytes($t, 0, $t.Length, $body, $o) }
    return , $body
}

# (2026-12-19, the sessions answer split) /api/eelog sent every kept session whole, its places (`activities`) with it:
# nearly every reading saves the current session, so the page took all twenty again (47 MB on twenty made-up sessions
# of 2.2 MB) and read it, every ten seconds while playing. Only "Where you played" shows the places; the session's
# missions are counted on the page (two headings), and the void relics' recent additions read the start and end of each
# place but the hubs (of the missions when a session has no places). Each session is now sent as its light copy: every
# field as it was, in its place, but `activities` given as `places` (how many) and `stays`, and `missions` as
# `missionCount` (how many). `stays` is what the relics read: each place (or, with no places, each mission) but the
# hubs and nulls, its startedAt, endedAt and outcomeAt; it stands where the places stood (or after the count of
# missions). One session's places come from /api/eelog/places, when its table is opened. The light copy is made once for
# a kept session (which stays the same object while its file is the same) and its JSON kept with it, as the session's.
$script:EeLightOf = [System.Runtime.CompilerServices.ConditionalWeakTable[object,object]]::new()

function Get-PantheonEeSessionLight {
    # A kept session's light copy (see above); the session itself when it has neither `activities` nor `missions`.
    param($Session)
    if ($null -eq $Session) { return $null }
    $got = $null
    if ($script:EeLightOf.TryGetValue($Session, [ref]$got)) { return $got }
    # each field read as it is (not through a function, which would hand an empty list back as nothing and a list of
    # one as its item)
    $isDict = $Session -is [System.Collections.IDictionary]
    $names = @($(if ($isDict) { @($Session.Keys) } else { @($Session.PSObject.Properties | ForEach-Object { $_.Name }) }) | ForEach-Object { [string]$_ })
    $hasActs = @($names | Where-Object { $_ -ceq 'activities' }).Count -eq 1
    $hasMissions = @($names | Where-Object { $_ -ceq 'missions' }).Count -eq 1
    if (-not $hasActs -and -not $hasMissions) { return $Session }
    # (the values are taken by assignment, never as a block's output, which would unroll a list)
    $vals = [System.Collections.Generic.Dictionary[string, object]]::new([StringComparer]::Ordinal)
    foreach ($n in $names) { if ($isDict) { $vals[$n] = $Session[$n] } else { $vals[$n] = $Session.PSObject.Properties[$n].Value } }
    # what the relics read: the places, or with none (null or no field) the missions, as `activities || missions` on the page
    $from = $null
    if ($hasActs) { $from = $vals['activities'] }
    if ($null -eq $from -and $hasMissions) { $from = $vals['missions'] }
    $stays = $null
    if ($null -ne $from) {
        $list = [System.Collections.ArrayList]::new()
        # (each place's fields read in place: a call each cost about 0.4 s on a session of 1,540 places)
        foreach ($a in @($from)) {
            if ($null -eq $a) { continue }
            $k = $null; $s0 = $null; $e0 = $null; $o0 = $null
            if ($a -is [System.Collections.Generic.Dictionary[string, object]]) {
                [void]$a.TryGetValue('kind', [ref]$k); [void]$a.TryGetValue('startedAt', [ref]$s0); [void]$a.TryGetValue('endedAt', [ref]$e0); [void]$a.TryGetValue('outcomeAt', [ref]$o0)
            } else {
                $k = Get-PantheonEeField $a 'kind'; $s0 = Get-PantheonEeField $a 'startedAt'; $e0 = Get-PantheonEeField $a 'endedAt'; $o0 = Get-PantheonEeField $a 'outcomeAt'
            }
            if ([string]$k -ceq 'hub') { continue }
            [void]$list.Add([ordered]@{ startedAt = $s0; endedAt = $e0; outcomeAt = $o0 })
        }
        $stays = $list.ToArray()
    }
    $light = [ordered]@{}
    foreach ($n in $names) {
        if ($n -ceq 'activities') {
            $v = $vals[$n]
            $light['places'] = $(if ($null -eq $v) { 0 } else { @($v).Count })
            $light['stays'] = $stays
        } elseif ($n -ceq 'missions') {
            $v = $vals[$n]
            $light['missionCount'] = $(if ($null -eq $v) { 0 } else { @($v).Count })
            if (-not $hasActs) { $light['stays'] = $stays }
        } else { $light[$n] = $vals[$n] }
    }
    $script:EeLightOf.Add($Session, $light)
    return $light
}

function Get-PantheonEePlacesJson {
    # /api/eelog/places' answer for one kept session: {"activities":[...]}, each place's JSON the bytes it had inside the
    # whole session's (the session and this answer are both made at -Depth 8 from their own top, and the places stand
    # one field down in each).
    param($Session)
    $acts = $null
    if ($Session -is [System.Collections.Generic.Dictionary[string, object]]) { if ($Session.ContainsKey('activities')) { $acts = $Session['activities'] } }
    elseif ($Session -is [System.Collections.IDictionary]) { if ($Session.Contains('activities')) { $acts = $Session['activities'] } }
    elseif ($null -ne $Session) { $p = $Session.PSObject.Properties['activities']; if ($p) { $acts = $p.Value } }
    return (ConvertTo-Json -InputObject ([ordered]@{ activities = $acts }) -Compress -Depth 8)
}

function Get-PantheonMissionRowStore {
    # The ledger rows' JSON, kept by line (Pantheon.MissionRows), compiled the first time; $false where it does not compile.
    if ($null -eq $script:EeMissionRows) {
        try {
            if (-not ('Pantheon.MissionRows' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonMissionRows.cs'), $script:EeUtf8)) -Language CSharp }
            $script:EeMissionRows = [Pantheon.MissionRows]::new()
        } catch { $script:EeMissionRows = $false }
    }
    return $script:EeMissionRows
}

function Add-PantheonMissionRows {
    # Makes the JSON of the ledger lines that have none kept yet. -Ms: stops after about so long (0: makes them all).
    # $true when none is left to make.
    param($Kept, [string[]]$Lines, [int]$Ms = 0)
    if ($Kept.Count -gt 100000) { $Kept.Clear() }
    $sw = [System.Diagnostics.Stopwatch]::StartNew(); $made = 0
    $missing = $Kept.Ask($Lines)
    foreach ($i in $missing) {
        if ($Ms -gt 0 -and $made -gt 0 -and $sw.ElapsedMilliseconds -ge $Ms) { break }
        # the line read as Get-PantheonMissions reads it (a line that is blank, is not JSON, or reads as nothing, is no row)
        $rows = @($(if ($Lines[$i].Trim()) { $Lines[$i] | ForEach-Object { try { $_ | ConvertFrom-Json } catch { } } | Where-Object { $_ } }))
        $at = [long[]]@(foreach ($r in $rows) { $t = $(if ($r.PSObject.Properties['startedAt']) { $r.startedAt } else { $null }); try { [long]$t } catch { [long]::MinValue } })
        $Kept.Keep($i, $at, [string[]]@(foreach ($r in $rows) { ConvertTo-Json -InputObject $r -Compress -Depth 8 }))
        $made++
    }
    $script:EeJsonStats.made += $made; $script:EeJsonStats.kept += $Lines.Length - $missing.Length
    return ($made -eq $missing.Length)
}

function Update-PantheonMissionRowsAhead {
    # (2026-12-27) After a start the page's first ask for the missions had to make every ledger row's JSON at once: 1.7 s
    # for a ledger of some hundred missions, with nothing else answered meanwhile. The loop makes them ahead, about -Ms at a pass, for
    # the ledger written last (the account that plays). What is not made when the page asks is made then, as before.
    # $true when there is nothing left to do.
    param($Settings, [int]$Ms = 150)
    $root = Get-PantheonAccountsRoot -Settings $Settings; $path = ''; $newest = [DateTime]::MinValue
    if ([System.IO.Directory]::Exists($root)) {
        foreach ($d in [System.IO.Directory]::GetDirectories($root)) {
            $p = Join-Path $d 'missions.jsonl'
            if ([System.IO.File]::Exists($p)) { $t = [System.IO.File]::GetLastWriteTimeUtc($p); if ($t -gt $newest) { $newest = $t; $path = $p } }
        }
    }
    if (-not $path) { return $true }
    $kept = Get-PantheonMissionRowStore
    if (-not $kept) { return $true }
    $ledgerLines = Read-PantheonMissionLedgerLines -Path $path -Tries 1
    if ($null -eq $ledgerLines) { return $true }
    return (Add-PantheonMissionRows -Kept $kept -Lines ([string[]]@($ledgerLines)) -Ms $Ms)
}

function Get-PantheonMissionsBody {
    # /api/missions' answer, as its UTF-8 bytes: the JSON of [ordered]@{ missions = @(Get-PantheonMissions ...) } as
    # ConvertTo-Json -Compress -Depth 10 gives it, each row's JSON kept with its ledger line (a line is a row, and the same
    # line the same row). (2026-12-25, the helper's memory) The rows are kept, put in order and joined as bytes by
    # helper/PantheonMissionRows.cs; without it (it cannot be compiled) the answer is made whole each time.
    param($Settings, [string]$Key, [int]$Limit = 0)
    $none = $script:EeUtf8.GetBytes('{"missions":[]}')
    if ($Key -notmatch '^[0-9a-f]{64}$') { return , $none }
    $kept = Get-PantheonMissionRowStore
    if (-not $kept) { return , $script:EeUtf8.GetBytes((ConvertTo-Json -InputObject ([ordered]@{ missions = @(Get-PantheonMissions -Settings $Settings -Key $Key -Limit $Limit) }) -Compress -Depth 10)) }
    $ledgerLines = Read-PantheonMissionLedgerLines -Path (Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key) -Tries 4
    if ($null -eq $ledgerLines) { return , $none }
    [void](Add-PantheonMissionRows -Kept $kept -Lines ([string[]]@($ledgerLines)))
    return , $kept.Answer($Limit)
}

function Get-PantheonMissionsJson {
    # The same answer as text.
    param($Settings, [string]$Key, [int]$Limit = 0)
    return $script:EeUtf8.GetString((Get-PantheonMissionsBody -Settings $Settings -Key $Key -Limit $Limit))
}

function Get-PantheonMissions {
    # The account's ledger, newest first. -Limit 0 = all.
    param($Settings, [string]$Key, [int]$Limit = 0)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @() }
    $path = Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key
    # (2026-12-15) A few short tries only: a page asks for this on the helper's own thread.
    $ledgerLines = Read-PantheonMissionLedgerLines -Path $path -Tries 4
    if ($null -eq $ledgerLines) { return @() }
    $rows = @($ledgerLines | Where-Object { $_.Trim() } | ForEach-Object { try { $_ | ConvertFrom-Json } catch { } } | Where-Object { $_ })
    # (2026-12-25) Missions that started at the same moment stay in the ledger's order, as in Get-PantheonMissionsBody: Windows
    # PowerShell's Sort-Object puts equal ones in either order, so their place in the ledger is the second key.
    $place = @(0)
    $rows = @($rows | Sort-Object -Property @{ Expression = { [long]$_.startedAt }; Descending = $true }, @{ Expression = { ($place[0]++) }; Descending = $false })
    if ($Limit -gt 0) { $rows = @($rows | Select-Object -First $Limit) }
    return $rows
}

# ---------------------------------------------------------------------------------------------------------------
# P2: what a mission gave, and the loadout it was played with, from the inventory snapshots around it
# (plan 18 §3). AlecaFrame writes its snapshot within seconds of "Mission Succeeded" (owner's runs, 2026-11-23),
# and each history record carries the game's own sync time (sourceTime). "Before" = the newest snapshot at or
# before the mission's start; "after" = the first one from its outcome on (10 s early allowed), before the next
# mission starts. When other missions fall in the same before..after window the gains belong to the window
# (confidence 'shared-window', never split or counted twice); with no snapshot on either side, 'no-snapshot'.

$script:AttributeRecentMs = 3 * 86400000   # missions newer than this are worked out again on every write
$script:AfterSlackMs = 10000

function Get-PantheonSnapshotTimeline {
    # History records as { t, first, changes, loadout, loadoutOnly }, oldest first: those imported since -SinceMs,
    # plus the newest one before it (the "before" of the oldest mission).
    # (2026-12-15) -Told, -TellOnly: a list that is told what was read, and reading without taking apart (see
    # Read-PantheonJsonFile): with both, which files a reading would go through and what they hold is told, and no
    # record is given back.
    # (2026-12-15) A loadout is written into history only when it changed, so the one a mission was played with can
    # be any number of records back. When the newest record before -SinceMs recorded none, the newest before it that
    # did is given as well, for its loadout alone (loadoutOnly: it is no mission's "before" and gives no gains).
    # Without it a mission whose loadout record lay further back than the records read got no loadout, and one that
    # had it lost it at the next working-out (found on a player's ledger: missions three days old lost theirs as the
    # ones before them left the missions judged again). The records on the way back are looked at as text first (one
    # without the word has no loadout) and are not told; the record taken is. -Found: a table that is told that
    # record's file ('loadoutFrom', its name without the ending; '' when none was taken). -LoadoutFrom, with
    # -TellOnly: that name from an earlier reading; the file is read again and told, and nothing else before
    # -SinceMs is looked at. History records are written once and named by their time, so none appears or changes
    # between that record and the ones read.
    param($Settings, [string]$Key, [long]$SinceMs, $Told = $null, [switch]$TellOnly, [string]$LoadoutFrom = '', $Found = $null)
    if ($null -ne $Found) { $Found['loadoutFrom'] = '' }
    $dir = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'history'
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $files = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' } | Sort-Object { [long]$_.BaseName })
    $from = 0
    for ($i = 0; $i -lt $files.Count; $i++) { if ([long]$files[$i].BaseName -lt $SinceMs) { $from = $i } else { break } }
    $out = [System.Collections.ArrayList]::new()
    $fromHas = $false
    for ($i = $from; $i -lt $files.Count; $i++) {
        # (after 0.1.89, the ledger's cost) A history record is written once and named by its time, so one read before
        # with the same size and time of writing is given as it was taken apart then, and told with the mark its bytes
        # had (made-up ledger of 600 snapshots: every file read and taken apart again at each working-out, ~2.7 s and
        # ~310 MB). Only for a reading that is told (the ledger's) and gives records back; kept in this runspace, at
        # most 4,000 files.
        $r = $null
        if ($null -ne $Told -and -not $TellOnly) {
            $hf = $files[$i]; $hStamp = [string]$hf.Length + ':' + [string]$hf.LastWriteTimeUtc.Ticks
            $hKept = $script:EeHistoryKept[$hf.FullName]
            if ($hKept -and $hKept.stamp -ceq $hStamp) {
                $r = $hKept.rec
                [void]$Told.Add(@{ path = $hf.FullName; mark = $hKept.mark; bytes = $null; data = $null })
            } else {
                $hOne = [System.Collections.ArrayList]::new()
                $r = Read-PantheonJsonFile -Path $hf.FullName -Told $hOne
                foreach ($e in $hOne) { [void]$Told.Add($e) }
                if ($r -and $hOne.Count -eq 1 -and -not ([string]$hOne[0].mark).StartsWith('unread:') -and [string]$hOne[0].mark -cne 'none') {
                    if ($script:EeHistoryKept.Count -ge 4000) { $script:EeHistoryKept.Clear() }
                    $script:EeHistoryKept[$hf.FullName] = @{ stamp = $hStamp; rec = $r; mark = [string]$hOne[0].mark }
                }
            }
        } elseif ($null -ne $Told) {
            # (2026-12-25, memory) told only: the kept record's mark by the same rule as above, else the mark alone
            $hf = $files[$i]; $hKept = $script:EeHistoryKept[$hf.FullName]
            if ($hKept -and $hKept.stamp -ceq ([string]$hf.Length + ':' + [string]$hf.LastWriteTimeUtc.Ticks)) { [void]$Told.Add(@{ path = $hf.FullName; mark = $hKept.mark; bytes = $null; data = $null }) }
            else { [void](Read-PantheonJsonFile -Path $hf.FullName -Told $Told -MarkOnly) }
        } else { $r = Read-PantheonJsonFile -Path $files[$i].FullName -Told $Told -TellOnly:$TellOnly }
        if (-not $r) { continue }
        $t = $(if ($r.PSObject.Properties['sourceTime'] -and [long]$r.sourceTime -gt 0) { [long]$r.sourceTime } else { [long]$r.at })
        $own = $(if ($r.PSObject.Properties['loadout']) { $r.loadout } else { $null })
        if ($i -eq $from -and $own) { $fromHas = $true }
        [void]$out.Add([pscustomobject]@{ t = $t; first = [bool]($r.PSObject.Properties['first'] -and $r.first); changes = $r.changes; loadout = $own; loadoutOnly = $false })
    }
    if ($TellOnly) {
        if ($LoadoutFrom -match '^\d+$') {
            $hit = @($files | Where-Object { [string]$_.BaseName -eq $LoadoutFrom })
            [void](Read-PantheonJsonFile -Path $(if ($hit.Count) { $hit[0].FullName } else { Join-Path $dir ($LoadoutFrom + '.json') }) -Told $Told -TellOnly)
        }
    }
    elseif ($from -gt 0 -and -not $fromHas) {
        for ($j = $from - 1; $j -ge 0; $j--) {
            $one = [System.Collections.ArrayList]::new()
            [void](Read-PantheonJsonFile -Path $files[$j].FullName -Told $one -TellOnly)
            if ($one.Count -ne 1 -or -not $one[0].bytes) { continue }
            if ([System.Text.Encoding]::UTF8.GetString($one[0].bytes).IndexOf('"loadout"', [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
            $older = ConvertFrom-PantheonJsonBytes -Bytes $one[0].bytes
            if (-not ($older -and $older.PSObject.Properties['loadout'] -and $older.loadout)) { continue }
            $one[0].bytes = $null
            if ($null -ne $Told) { [void]$Told.Add($one[0]) }
            $t = $(if ($older.PSObject.Properties['sourceTime'] -and [long]$older.sourceTime -gt 0) { [long]$older.sourceTime } else { [long]$older.at })
            [void]$out.Add([pscustomobject]@{ t = $t; first = $false; changes = $null; loadout = $older.loadout; loadoutOnly = $true })
            if ($null -ne $Found) { $Found['loadoutFrom'] = [string]$files[$j].BaseName }
            break
        }
    }
    return @($out | Sort-Object t)
}

# (0.1.89) What went wrong in the ledger's workings-out that it worked round (the booster log not read), the last 50
# (the suite reads them), each also told to the event notes (Write-PantheonEventNote) when those are loaded.
$script:EeLedgerNotes = New-Object System.Collections.ArrayList

function Add-PantheonMissionLedgerNote {
    param([string]$Text)
    [void]$script:EeLedgerNotes.Add([ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); text = $Text })
    while ($script:EeLedgerNotes.Count -gt 50) { $script:EeLedgerNotes.RemoveAt(0) }
    $ev = Get-Command Write-PantheonEventNote -ErrorAction SilentlyContinue
    if ($ev) { try { [void](& $ev ('Mission ledger: ' + $Text)) } catch { } }
    Write-Host "Mission ledger: $Text"
}

function Get-PantheonMissionJudging {
    # Which missions Set-PantheonMissionAttribution works out (again) at -NowMs: new missions (no `confidence`), recent
    # ones (started in the last 3 days), and ones still waiting for a snapshot (up to 30 days). @{ todo; until }:
    # -All's missions let in, in -All's order, and with -Until, `until`:
    # (2026-12-15) Which missions the filter lets in is a matter of the clock alone: a mission that has a `confidence`
    # is in while the clock is not past its start + 3 days (+ 30 days while it waits for a snapshot), one that has none
    # is always in. So the same missions are in from now until the first such moment that is still to come: `until`.
    # The count says whether this reckoning and the filter agree; when they do not, or a start cannot be read, no moment
    # is told ($null) and the ledger keeps nothing. A change to the filter must be made in the reckoning too.
    param($All, [long]$NowMs, [switch]$Until)
    # (2026-12-22) A plain loop, not a Where-Object pipeline: the same missions in the same order (the pipeline ran a
    # script block for each of thousands of missions on every working-out). As in the pipeline, a mission whose start
    # cannot be read is left out with its error written, and the rest go on.
    $recentFrom = $NowMs - $script:AttributeRecentMs; $waitFrom = $NowMs - 30 * 86400000
    $keep = New-Object System.Collections.Generic.List[object]
    foreach ($x in $All) {
        try {
            if (-not $x.PSObject.Properties['confidence'] -or [long]$x.startedAt -ge $recentFrom -or
                ($x.confidence -eq 'no-snapshot' -and [long]$x.startedAt -ge $waitFrom)) { $keep.Add($x) }
        } catch { Write-Error -ErrorRecord $_ }
    }
    $todo = $keep.ToArray()
    $at = $null
    if ($Until) {
        try {
            $u = [long]::MaxValue; $inNow = 0
            foreach ($x in @($All)) {
                if (-not $x.PSObject.Properties['confidence']) { $inNow++; continue }
                $lastIn = [long]$x.startedAt + [long]$script:AttributeRecentMs
                if ($x.confidence -eq 'no-snapshot' -and ([long]$x.startedAt + [long](30 * 86400000)) -gt $lastIn) { $lastIn = [long]$x.startedAt + [long](30 * 86400000) }
                if ($lastIn -ge $NowMs) { $inNow++; if ($lastIn -lt $u) { $u = $lastIn } }
            }
            if ($inNow -eq $todo.Count) { $at = $u }
        } catch { $at = $null }
    }
    return @{ todo = $todo; until = $at }
}

function Set-PantheonMissionAttribution {
    # Adds snapshots, confidence, windowMissions, changes ({ key: [before, after] } as in history, gear XP left
    # out), xpGained ({ itemId: xp }) and loadout (the active preset at the mission's end, and whether its
    # Warframe is the one EE.log says was used) to recent missions, in place.
    # (2026-12-15) -Kept: a table for the mission ledger's kept answer (Update-PantheonMissionLedger). It is told what
    # this working-out went by: `now` (the clock as taken here), `judged` (how many missions were worked out again),
    # `until` (see below), `since`, and what was read (its lists `timeline` and `boosters` are handed to the readers,
    # see Read-PantheonJsonFile). Nothing else is different with it.
    param($Settings, [string]$Key, $Missions, [long]$NowMs = 0, $Kept = $null)
    if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $all = @($Missions | Sort-Object { [long]$_.startedAt })
    # Worked out (again): new missions, recent ones, and ones still waiting for a snapshot (up to 30 days).
    # (after 0.1.89, K) The filter and its `until` are Get-PantheonMissionJudging's: the ledger's kept answer after a
    # working-out that wrote asks it of the rows written.
    $judgingNow = Get-PantheonMissionJudging -All $all -NowMs $NowMs -Until:($null -ne $Kept)
    $todo = $judgingNow.todo
    $toldTimeline = $null; $toldBoosters = $null
    if ($null -ne $Kept) {
        $toldTimeline = $Kept['timeline']; $toldBoosters = $Kept['boosters']
        $Kept['now'] = $NowMs; $Kept['judged'] = $todo.Count; $Kept['until'] = $judgingNow.until
    }
    $endOf ={ param($m) $(if ($m.outcomeAt) { [long]$m.outcomeAt } elseif ($m.endedAt) { [long]$m.endedAt } else { [long]$m.startedAt }) }
    # (2026-12-26, the check of a night's missions) From when on a snapshot holds a mission's rewards: the same moment its
    # own "after" snapshot is looked for from. The game's inventory time is cut to the whole second and is often just
    # before the result line (in about half of all missions, by less than a second). The count of a window's missions went by the
    # result alone, so the mission before, whose rewards were already in the window's first snapshot, was counted into the
    # next one: most missions of that night were said to share their rewards, when few did.
    $rewardedFrom = { param($m, [long]$began) [Math]::Max($began, $(if ($m.outcomeAt) { [long]$m.outcomeAt } elseif ($m.endedAt) { [long]$m.endedAt } else { $began }) - $script:AfterSlackMs) }
    # The loadout as a mission keeps it, from a history record that holds one ({ t, loadout }); matched against the
    # Warframe EE.log says was used.
    $loadoutOf = {
        param($m, $rec)
        $normal = $rec.loadout.normal
        # (2026-12-18) by a loop, not a pipeline (every used item looked at, the first Warframe's id kept, as before)
        $frameUsed = $null; $framesUsed = @(foreach ($u in @($m.used)) { if ($u.slot -eq 'SUIT_SLOT') { [string]$u.itemId } }); if ($framesUsed.Count) { $frameUsed = $framesUsed[0] }
        $presetFrame = $(if ($normal.PSObject.Properties['items'] -and $normal.items.PSObject.Properties['frame']) { [string]$normal.items.frame } else { $null })
        [ordered]@{
            preset    = [ordered]@{ id = $normal.id; name = $normal.name }
            items     = $(if ($normal.PSObject.Properties['items']) { $normal.items } else { $null })
            configs   = $(if ($normal.PSObject.Properties['configs']) { $normal.configs } else { $null })
            companion = $(if ($rec.loadout.PSObject.Properties['companion']) { $rec.loadout.companion.name } else { $null })
            archwing  = $(if ($rec.loadout.PSObject.Properties['archwing']) { $rec.loadout.archwing.name } else { $null })
            snapshotAt = $rec.t
            matchesUsed = $(if ($frameUsed -and $presetFrame) { $frameUsed -eq $presetFrame } else { $null })
        }
    }
    # (2026-12-15) A mission no longer judged again that has no loadout is looked at once more, for its loadout
    # alone, with the whole history in view: the rule below, as it would have gone with every record read. Until
    # that day the attribution read too few records back, so a mission could lose its loadout or never get one (the
    # owner: "Yes restore them"). One that finds none is marked `loadoutLookedBack` and not looked at again, so the
    # history is read only while such a mission is there. Nothing else of the mission changes.
    # (2026-12-18) the same tests, the one that goes through every mission judged last
    # (2026-12-25, memory) a loop that reads the two fields off each mission, not a script block with two calls for each
    $back = @(foreach ($m in $all) {
        $p = $m.PSObject.Properties; $lo = $p['loadout']; $lb = $p['loadoutLookedBack']
        if (-not ($lo -and $lo.Value) -and -not ($lb -and $lb.Value) -and $todo -notcontains $m) { $m }
    })
    if ($back.Count) {
        $withLo = [System.Collections.ArrayList]::new()
        $histDir = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'history'
        if (Test-Path -LiteralPath $histDir) {
            foreach ($hf in @(Get-ChildItem -LiteralPath $histDir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d+$' })) {
                $one = [System.Collections.ArrayList]::new()
                [void](Read-PantheonJsonFile -Path $hf.FullName -Told $one -TellOnly)
                if ($one.Count -ne 1 -or -not $one[0].bytes) { continue }
                if ([System.Text.Encoding]::UTF8.GetString($one[0].bytes).IndexOf('"loadout"', [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
                $hr = ConvertFrom-PantheonJsonBytes -Bytes $one[0].bytes
                if (-not ($hr -and $hr.PSObject.Properties['loadout'] -and $hr.loadout -and $hr.loadout.PSObject.Properties['normal'])) { continue }
                $ht = $(if ($hr.PSObject.Properties['sourceTime'] -and [long]$hr.sourceTime -gt 0) { [long]$hr.sourceTime } else { [long]$hr.at })
                [void]$withLo.Add([pscustomobject]@{ t = $ht; loadout = $hr.loadout })
            }
        }
        $withLo = @($withLo | Sort-Object t)
        foreach ($m in $back) {
            $afterT = Get-PantheonEeField (Get-PantheonEeField $m 'snapshots') 'after'
            $limit = $(if ($null -ne $afterT) { [long]$afterT } else { (& $endOf $m) + $script:AfterSlackMs })
            $lo = @($withLo | Where-Object { $_.t -le $limit } | Select-Object -Last 1)
            # in place where the field is there (Add-Member -Force would move it to the end, and the ledger would be
            # written a second time with the fields in their usual order)
            if ($lo.Count -and $m.PSObject.Properties['loadout']) { $m.loadout = (& $loadoutOf $m $lo[0]) }
            elseif ($lo.Count) { $m | Add-Member -NotePropertyName 'loadout' -NotePropertyValue (& $loadoutOf $m $lo[0]) }
            else { $m | Add-Member -NotePropertyName 'loadoutLookedBack' -NotePropertyValue $true -Force }
        }
    }
    # (2026-12-26) Older missions, not judged again, that were counted together by that mistake: their window counted once
    # more from the missions themselves (no history is read). One alone in its window has it for itself; the others keep
    # what they have. Those put right are 'full' from then on, so a later working-out finds nothing to change. A row left
    # as it was (a stand-in, which has pantheonStill) was looked at when it was last made the whole way.
    # The missions stand in the order they began: one is alone when the next began after its window and none before it
    # has rewards that came after the window's first snapshot (the latest such moment so far is carried along).
    $lastFrom = [long]::MinValue
    for ($i = 0; $i -lt $all.Count; $i++) {
        $m = $all[$i]; $p = $m.PSObject.Properties; $earlier = $lastFrom
        $from = & $rewardedFrom $m ([long]$m.startedAt); if ($from -gt $lastFrom) { $lastFrom = $from }
        if (-not $p['confidence'] -or $m.confidence -ne 'shared-window' -or $p['pantheonStill'] -or -not $p['snapshots'] -or -not $m.snapshots) { continue }
        $b = $m.snapshots.before; $e = $m.snapshots.after
        if (-not $b -or -not $e -or $earlier -gt [long]$b -or ($i + 1 -lt $all.Count -and [long]$all[$i + 1].startedAt -lt [long]$e) -or $todo -contains $m) { continue }
        $m.confidence = 'full'; $m.windowMissions = 1
    }
    if ($todo.Count -eq 0) { return }
    $since = [long](($todo | ForEach-Object { [long]$_.startedAt } | Measure-Object -Minimum).Minimum)
    if ($null -ne $Kept) { $Kept['since'] = $since }
    $brought = @{}
    $snaps = @(Get-PantheonSnapshotTimeline -Settings $Settings -Key $Key -SinceMs $since -Told $toldTimeline -Found $brought)
    if ($null -ne $Kept) { $Kept['loadoutFrom'] = [string]$brought['loadoutFrom'] }
    # A record given for its loadout alone marks no window: "before", "after" and the gains go by the others.
    $marks = @($snaps | Where-Object { -not $_.loadoutOnly })
    # (s57) (0.1.89) A booster log that cannot be read is read from its .prev (Get-PantheonBoosterLog); when neither
    # can be, a mission keeps the boosters it was judged with (before, every one judged now got none), and either is noted
    # (Add-PantheonMissionLedgerNote).
    $boostLog = $(try { Get-PantheonBoosterLog -Settings $Settings -Key $Key -Told $toldBoosters } catch { @{ startedAt = 0L; spans = @(); read = 'bad'; problem = $_.Exception.Message } })
    $boostKeepHad = $boostLog['read'] -eq 'bad'
    if ($boostLog['read'] -eq 'prev') { Add-PantheonMissionLedgerNote -Text ("The booster log could not be read ($($boostLog['problem'])); the copy kept before its last save was used.") }
    elseif ($boostKeepHad) { Add-PantheonMissionLedgerNote -Text ("The booster log could not be read ($($boostLog['problem'])), nor the copy before it; the missions judged now kept the boosters they had.") }
    $windowCounts = @{}; $windowStarts = $null; $windowEnds = $null
    $windowGains = @{}   # (after 0.1.89) each window's changes and XP gained, worked out once (see below)
    foreach ($m in $todo) {
        $start = [long]$m.startedAt; $end = & $endOf $m
        # (2026-12-18) The snapshots around it found by loops, not pipelines (the same tests, the same one kept): this
        # runs for every mission judged, and each pipeline took a few milliseconds.
        $before = @(); foreach ($mk in $marks) { if ($mk.t -le $start) { $before = @($mk) } }
        # No cut at the next mission's start: when AlecaFrame missed the gap, both missions share the window
        # and are marked so (owner's two Mantle runs and the Kuva alert, 00:15 -> 04:55, 2026-11-23).
        $after = @(); foreach ($mk in $marks) { if ($mk.t -ge [Math]::Max($start, $end - $script:AfterSlackMs)) { $after = @($mk); break } }
        # (2026-12-18) What is set on the mission is gathered and laid on it in one Add-Member at the end, in the order it
        # was set (each field at most once; nothing below reads a field after setting it): one for each field took
        # most of the time a mission judged took.
        $sets = [ordered]@{}
        $set = { param($n, $v) $sets[$n] = $v }
        & $set 'snapshots' ([ordered]@{ before = $(if ($before.Count) { $before[0].t } else { $null }); after = $(if ($after.Count) { $after[0].t } else { $null }) })
        # (s57) The boosters and blessings that covered it; a mission already judged keeps what it had when the log
        # now knows less (an event the world state no longer lists is still in the log, so this is rare).
        $boost = Get-PantheonMissionBoosts -Log $boostLog -Start $start -End $end -AfterSnapshot $(if ($after.Count) { $after[0].t } else { $null })
        $had = Get-PantheonEeField $m 'boosted'
        # (0.1.89) set either way, what it had when that is kept: a field not set here stayed where it was on the record,
        # before 'snapshots' (laid on again here), and the line came out in another order (written again)
        $keepHad = [bool]($had -and ($boostKeepHad -or @(Get-PantheonEeField $had 'list').Count -gt @($boost.list).Count))
        & $set 'boosted' $(if ($keepHad) { $had } else { $boost })
        if (-not $before.Count -or -not $after.Count) {
            & $set 'confidence' 'no-snapshot'; & $set 'windowMissions' 0; & $set 'changes' ([ordered]@{}); & $set 'xpGained' ([ordered]@{})
        } else {
            $b = $before[0].t; $e = $after[0].t
            # (2026-12-18) Counted once for each window: every mission was gone through for each mission judged (on a
            # made-up ledger of 2,184 missions, 252 of them judged: 23 s of a working-out). Nothing in this loop
            # changes a start or an end, so the count is the window's. Each mission's start, and its end when the start
            # is in the window, are worked out once, by the same statements as before.
            $windowKey = [string]$b + '|' + [string]$e
            if (-not $windowCounts.ContainsKey($windowKey)) {
                if ($null -eq $windowStarts) { $windowStarts = @($all | ForEach-Object { [long]$_.startedAt }); $windowEnds = New-Object 'object[]' $all.Count }
                $inCount = 0
                for ($wi = 0; $wi -lt $all.Count; $wi++) {
                    if ($windowStarts[$wi] -lt $e) {
                        if ($null -eq $windowEnds[$wi]) { $windowEnds[$wi] = & $rewardedFrom $all[$wi] $windowStarts[$wi] }
                        if ($windowEnds[$wi] -gt $b) { $inCount++ }
                    }
                }
                $windowCounts[$windowKey] = $inCount
            }
            $inWindow = $windowCounts[$windowKey]
            & $set 'confidence' $(if ($inWindow -gt 1) { 'shared-window' } else { 'full' })
            & $set 'windowMissions' $inWindow
            # (after 0.1.89, the ledger's cost) Worked out once for each window, like its count above: the snapshots
            # between its ends are found by a loop (the same tests the pipeline had) and their changes added up the same
            # way; each mission of the window gets its own copy (made-up ledger of 2,400 missions and 600 snapshots:
            # ~3.6 s and ~800 MB a working-out, each mission judged going through every snapshot).
            if (-not $windowGains.ContainsKey($windowKey)) {
                $first = @{}; $last = @{}
                foreach ($s in $marks) {
                    if (-not ($s.t -gt $b -and $s.t -le $e -and -not $s.first)) { continue }
                    if (-not $s.changes) { continue }
                    foreach ($p in $s.changes.PSObject.Properties) {
                        $pair = @($p.Value)
                        if (-not $first.ContainsKey($p.Name)) { $first[$p.Name] = $pair[0] }
                        $last[$p.Name] = $pair[1]
                    }
                }
                $wChanges = [ordered]@{}; $wXp = [ordered]@{}
                foreach ($k in @($first.Keys | Sort-Object)) {
                    $o = $first[$k]; $n = $last[$k]
                    if ($k -like 'xp|*') { if ($null -ne $o -and [long]$n -ne [long]$o) { $wXp[$k.Substring(3)] = [long]$n - [long]$o } ; continue }
                    if (($null -eq $o -and [long]$n -eq 0) -or ($null -ne $o -and [long]$o -eq [long]$n)) { continue }
                    $wChanges[$k] = @($o, $n)
                }
                $windowGains[$windowKey] = @($wChanges, $wXp)
            }
            $changes = [ordered]@{}; $xp = [ordered]@{}
            foreach ($kv in $windowGains[$windowKey][0].GetEnumerator()) { $changes[$kv.Key] = @($kv.Value[0], $kv.Value[1]) }
            foreach ($kv in $windowGains[$windowKey][1].GetEnumerator()) { $xp[$kv.Key] = $kv.Value }
            & $set 'changes' $changes; & $set 'xpGained' $xp
        }
        # The loadout in effect at the mission's end (presets can't change mid-mission), from the newest
        # snapshot that recorded one; matched against the Warframe EE.log says was used.
        $limit = $(if ($after.Count) { $after[0].t } else { $end + $script:AfterSlackMs })
        $lo = @(); foreach ($sn in $snaps) { if ($sn.loadout -and $sn.t -le $limit) { $lo = @($sn) } }   # (2026-12-18) a loop, as above
        if ($lo.Count -and $lo[0].loadout.PSObject.Properties['normal']) {
            & $set 'loadout' (& $loadoutOf $m $lo[0])
        } else {
            # (2026-12-15) A mission already judged keeps the loadout it had when history now shows less (as with
            # its boosters): what it was played with is not made unknown by a record that can no longer be read.
            $hadLo = Get-PantheonEeField $m 'loadout'
            & $set 'loadout' $(if ($hadLo) { $hadLo } else { $null })
        }
        $m | Add-Member -NotePropertyMembers $sets -Force
    }
}

# (s57) The boosters for everyone and the ones entered by hand, as spans for the booster log (Pantheon.Account):
# the world state's GlobalUpgrades (cache/worldstate.json) and the settings file's `boosters` ({ kind, from, to }).
function Get-PantheonOtherBoosterSpans {
    param($Settings)
    $out = @()
    $ms = {
        param($v)
        if ($null -eq $v) { return 0L }
        $d = $(if ($v.PSObject.Properties['$date']) { $v.'$date' } else { $v })
        if ($d -and $d.PSObject.Properties['$numberLong']) { $d = $d.'$numberLong' }
        $n = 0L; if ([long]::TryParse([string]$d, [ref]$n) -and $n -gt 0) { return $n }; return 0L
    }
    $wsPath = Join-Path (Join-Path $Settings.DataRoot 'cache') 'worldstate.json'
    if (Test-Path -LiteralPath $wsPath) {
        try { $ws = [IO.File]::ReadAllText($wsPath, $script:EeUtf8) | ConvertFrom-Json } catch { $ws = $null }
        if ($ws -and $ws.PSObject.Properties['GlobalUpgrades']) {
            foreach ($g in @($ws.GlobalUpgrades | Where-Object { $_ } | Select-Object -First 20)) {
                $type = $(if ($g.PSObject.Properties['UpgradeType']) { [string]$g.UpgradeType } else { '' })
                if ($type -notmatch '^[A-Z0-9_]{3,60}$') { continue }
                $value = 0.0; if ($g.PSObject.Properties['Value']) { [void][double]::TryParse([string]$g.Value, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$value) }
                if ($value -lt 0 -or $value -gt 1000) { $value = 0.0 }
                $from = & $ms $(if ($g.PSObject.Properties['Activation']) { $g.Activation } else { $null })
                $to = & $ms $(if ($g.PSObject.Properties['ExpiryDate']) { $g.ExpiryDate } else { $null })
                if ($from -gt 0 -and $to -gt $from) { $out += @{ source = 'event'; type = $type; value = $value; since = $from; to = $to } }
            }
        }
    }
    $root = $(if ($Settings.PSObject.Properties['ConfigRoot']) { $Settings.ConfigRoot } elseif ($Settings -is [System.Collections.IDictionary] -and $Settings.Contains('ConfigRoot')) { $Settings['ConfigRoot'] } else { $null })
    $setPath = $(if ($root) { Join-Path $root 'settings.json' } else { $null })
    # (2026-12-23, the file never missing) read through the moment a settings save puts the file in place
    if ($setPath -and -not (Test-PantheonFileGone -Path $setPath)) {
        $saved = $null
        try { $st = Read-PantheonFileSteady -Path $setPath; if ($null -ne $st) { $saved = $st | ConvertFrom-Json } } catch { $saved = $null }
        if ($saved -and $saved.PSObject.Properties['boosters']) {
            foreach ($b in @($saved.boosters | Where-Object { $_ } | Select-Object -First 10)) {
                if (-not $b.PSObject.Properties['kind'] -or [string]$b.kind -notmatch '^[A-Za-z]{3,20}$') { continue }
                $from = 0L; $to = 0L
                if (-not [long]::TryParse([string]$b.from, [ref]$from) -or -not [long]::TryParse([string]$b.to, [ref]$to)) { continue }
                if ($from -gt 0 -and $to -gt $from) { $out += @{ source = 'own'; type = [string]$b.kind; value = 2; since = $from; to = $to } }
            }
        }
    }
    return $out
}

function Get-PantheonMissionBoosts {
    # Which boosters covered a mission, from the booster log: @{ known; list = @(@{ source; type; value; whole }) }.
    # A booster counts when it ran at the mission's end (as the game pays a Credit Booster), or ran out during it
    # (whole = $false). An account booster is taken as running at the end when the first snapshot after the mission
    # (or a minute after its end, with none) already showed it. `known`: the log began before the mission, so an empty
    # list means none was running; a mission from before the log is not judged.
    param($Log, [long]$Start, [long]$End, $AfterSnapshot)
    $limit = $(if ($AfterSnapshot) { [Math]::Max([long]$AfterSnapshot, $End + 60000) } else { $End + 60000 })
    $list = @(); $seen = @{}
    foreach ($s in @($Log.spans | Sort-Object { [long]$_.to } -Descending)) {
        $since = [long]$s.since; $to = [long]$s.to; $src = [string]$s.source
        $atEnd = ($to -gt $End) -and ($(if ($src -eq 'account') { $since -le $limit } else { $since -le $End }))
        $ranOut = ($to -gt $Start) -and ($to -le $End) -and ($since -le $End)
        if (-not $atEnd -and -not $ranOut) { continue }
        $k = $src + '|' + [string]$s.type
        if ($seen.ContainsKey($k)) { continue }
        $seen[$k] = $true
        $whole = $atEnd -and ($src -eq 'account' -or $since -le $Start)
        $list += [ordered]@{ source = $src; type = [string]$s.type; value = $(if ($s.PSObject.Properties['value']) { [double]$s.value } else { 0 }); whole = [bool]$whole }
    }
    # (2026-12-15) The list in a fixed order, by source and type: the spans are gone through by their ends, and a
    # booster made longer moved its entry, so every recent mission's line was written again with the same entries.
    $list = @($list | Sort-Object -Property @{ Expression = { [string]$_['source'] } }, @{ Expression = { [string]$_['type'] } })
    return [ordered]@{ known = ([long]$Log.startedAt -gt 0 -and [long]$Log.startedAt -le $Start); list = @($list) }
}

# (2026-12-15, the owner: "more resilient to freezing") The ledger's kept answer. Working an account's ledger out
# took about four seconds of every reading of EE.log (fifty sessions and the whole ledger read, every mission turned
# to JSON and back, the missions of the last three days judged again), and nearly every time it ended with nothing
# to write. Now a working-out that wrote nothing leaves a record of everything it went by, and while all of that is
# the same the account is not worked out again:
# - the list of accounts and the file the account's name comes from, by their bytes;
# - the session files, by what the ledger takes from each (the login name, the session's start, each mission's id
#   and record as JSON: Get-PantheonEeSessionMark), so the running session's file, written again at every reading,
#   counts as the same while its missions are; what a file gave is kept by the mark of its bytes;
# - the ledger's file, by its bytes;
# - the history files the snapshot timeline is read from and the booster log, by their bytes;
# - the clock: only until the moment a mission would leave the ones judged again (Set-PantheonMissionAttribution
#   tells it), because a mission that leaves them has its line written anew;
# - the invasion missions still waiting for their reward: the world state as it is now must still hold none for them
#   (asked of Set-PantheonMissionInvasionReward itself);
# - the code (both module files' bytes), the culture texts are compared by and how errors are met.
# A working-out during which any error was met, caught or not, leaves no record, and an asking that meets one is not
# believed: a file that cannot be read or a line that cannot be taken apart means the whole way each time.
# The booster step is not part of the record: it reads the world state and the settings and may write the log, so
# it is run each time as it stands in the whole way (once in a call), and the log is looked at after it.
# Every reading that feeds a record marks the very bytes it takes apart; a file with the same size and time of
# writing but other bytes is another file here. The records live in this process only (never in a file), are never
# changed once they are put there (a new table takes the old one's place), and hold marks, numbers and times, no
# name and no line. Anything unexpected on the way means the whole way.
$script:EeLedgerLast = $null   # what the last call in this runspace did, for the checks: @{ did = 'kept' or 'whole' for each account; why }
$script:EeCodeMark = $null     # the bytes of the code a record was made by
try {
    $script:EeCodeMark = (Get-PantheonBytesMark -Bytes ([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')))) + '|' +
        (Get-PantheonBytesMark -Bytes ([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'Pantheon.Account.psm1'))))
} catch { $script:EeCodeMark = $null }

function Get-PantheonEeErrorMark {
    # Where the runspace's list of errors stands now (caught ones are listed too).
    $list = $global:Error
    return @{ count = $list.Count; top = $(if ($list.Count) { $list[0] } else { $null }) }
}

function Test-PantheonEeErrorMark {
    # Whether no error was met since the mark was taken.
    param($Mark)
    $list = $global:Error
    if ($null -eq $Mark -or $list.Count -ne $Mark.count) { return $false }
    return ($list.Count -eq 0 -or [object]::ReferenceEquals($list[0], $Mark.top))
}

function Get-PantheonEeTextMark {
    # A mark of a text: the same mark, the same text, letter for letter (the SHA-256 of its UTF-16 code units, so no
    # character is replaced on the way).
    param([string]$Text)
    $chars = $Text.ToCharArray()
    $bytes = New-Object byte[] ($chars.Length * 2)
    [System.Buffer]::BlockCopy($chars, 0, $bytes, 0, $bytes.Length)
    return (Get-PantheonBytesMark -Bytes $bytes)
}

function Get-PantheonEeToldMark {
    # One mark for a list of what was read (Read-PantheonJsonFile -Told): which files, in which order, with which bytes.
    param($Told)
    $sb = [System.Text.StringBuilder]::new()
    foreach ($one in @($Told)) { [void]$sb.Append([string]$one.path).Append('|').Append([string]$one.mark).Append("`n") }
    return (Get-PantheonEeTextMark -Text $sb.ToString())
}

function Get-PantheonEeSessionMark {
    # A mark of everything the mission ledger takes from one session (as read from its file): the login name the
    # account is found by, the session's start, and of each mission its id and its record as JSON, made with the
    # ledger's own statements. Two files with the same mark are the same session to the ledger, whatever else
    # differs in them (when the log was read, its other activities). 'none' for a file that gave no session.
    # (2026-12-18) Worked out with the rest of the session's digest (New-PantheonEeSessionDigest).
    param($Session)
    if (-not $Session) { return 'none' }
    return [string](New-PantheonEeSessionDigest -Session $Session).mark
}

# (2026-12-18, the reading after a mission) What the ledger takes from a kept session file, by the mark of the file's
# bytes and the culture (Get-PantheonEeSessionDigest). Until that day each working-out of the ledger took every kept
# session file apart again (ConvertFrom-Json) and turned each of their missions into a record and the record into JSON
# twice, once for the session's mark and once for the ledger. On a made-up ledger of 2,184 missions in 26 sessions that
# was about 40 s of the 90 s a working-out took, after every mission. A file whose bytes were met before is now not
# taken apart again. Kept in this runspace only (the helper's kept reader), at most 120 files; strings only.
$script:EeSessionDigests = @{}
# (after 0.1.89) History records as Get-PantheonSnapshotTimeline took them apart, by path, with their size and time of
# writing and the mark of their bytes (see there).
$script:EeHistoryKept = @{}
# (2026-12-19, the reading after a mission) Each mission's record and its JSON, by a mark of what they are made from:
# the session's start and build as the file has them (ConvertTo-PantheonMissionRecord reads those of the session) and
# the mission's own text in the file, letter for letter (helper/PantheonSlice.cs finds it). The running session's file
# is written again at every reading (when it was read, the stay it is in), so its digest was made again each time,
# every mission's record with it: about 7 ms a mission, 3 s a reading beside a session of 440 missions on the ship,
# for the rest of the game. A mission whose text was met before gives what it gave then. Kept in this runspace;
# strings only; emptied past 20,000. Set to $false, nothing is kept (the checks compare both ways).
$script:EeMissionRecordJson = @{}
$script:EeMissionRecordCache = $true
$script:EeSliceReady = $null

function Get-PantheonEeMissionTexts {
    # The text of each mission of a session file's bytes, as it stands in the file; $null when it cannot be told.
    param([byte[]]$Bytes)
    if ($null -eq $Bytes -or -not $script:EeMissionRecordCache) { return $null }
    if ($null -eq $script:EeSliceReady) {
        $script:EeSliceReady = $false
        try {
            if (-not ('Pantheon.JsonSlice' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonSlice.cs'), $script:EeUtf8)) -Language CSharp }
            $script:EeSliceReady = $true
        } catch { }   # (told by nobody: the slower way below gives the same)
    }
    if (-not $script:EeSliceReady) { return $null }
    # the text as Read-PantheonJsonFile takes it from the bytes (Get-PantheonBytesText in Pantheon.Account: a byte order
    # mark honoured and left out)
    try {
        $reader = New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $Bytes)), $script:EeUtf8, $true)
        try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
        $list = [Pantheon.JsonSlice]::TopList($text, 'missions'); if ($null -eq $list) { return $null }; return ,$list
    } catch { return $null }
}

function New-PantheonEeSessionDigest {
    # What the mission ledger takes from one session (as read from its file), worked out once: the login name as the
    # account's sessions are picked by (a displayName field only when the session has one), the session's start as
    # text, each mission's id and record as JSON (ConvertTo-PantheonMissionRecord at depth 8, as the ledger writes
    # it), the missions' ids and the hubs' starts as the ledger looks for them, and the session's mark
    # (Get-PantheonEeSessionMark). The same statements the ledger and the mark ran on the session itself. $null for
    # no session.
    # -Texts: each mission's text in the file the session was read from (Get-PantheonEeMissionTexts), when known.
    param($Session, $Texts = $null)
    if (-not $Session) { return $null }
    $digest = New-Object psobject
    if ($Session -is [System.Collections.IDictionary] -or $Session.PSObject.Properties['displayName']) { $digest | Add-Member -NotePropertyName displayName -NotePropertyValue (Get-PantheonEeField $Session 'displayName') }
    $records = [System.Collections.ArrayList]::new()
    $sb = [System.Text.StringBuilder]::new()
    $parts = [System.Collections.ArrayList]::new()
    # the name as Get-PantheonEeSessionsForAccount asks for it: whether it counts as one, and its text
    $nameIs = 'no name'; $nameText = ''
    try { $nameIs = 'name ' + [string][bool]$Session.displayName; $nameText = [string]$Session.displayName } catch { $nameIs = 'no name'; $nameText = '' }
    [void]$parts.Add($nameIs); [void]$parts.Add($nameText)
    [void]$parts.Add([string]$Session.startedAt)
    $missions = @($Session.missions)
    $mTexts = $Texts
    $byText = ($script:EeMissionRecordCache -and $null -ne $mTexts -and @($mTexts).Count -eq $missions.Count)
    if ($byText) {
        # the session's start and build as they are (their kind too: a record writes them as they are)
        $recHead = [string]$Session.startedAt + '|' + $(if ($null -ne $Session.startedAt) { $Session.startedAt.GetType().FullName }) + '|' + [string]$Session.build + '|' + $(if ($null -ne $Session.build) { $Session.build.GetType().FullName }) + '|' + [Globalization.CultureInfo]::CurrentCulture.Name + '|'
    }
    for ($mi = 0; $mi -lt $missions.Count; $mi++) {
        $a = $missions[$mi]
        $recKey = $null; $one = $null
        if ($byText) {
            $recKey = Get-PantheonEeTextMark -Text ($recHead + [string]$mTexts[$mi])
            $one = $script:EeMissionRecordJson[$recKey]
        }
        if (-not $one) {
            $errorsAt = $(if ($recKey) { Get-PantheonEeErrorMark })
            $rec = ConvertTo-PantheonMissionRecord -Session $Session -Activity $a
            $one = [pscustomobject]@{ id = [string]$rec.id; json = [string]($rec | ConvertTo-Json -Depth 8 -Compress) }
            if ($recKey -and (Test-PantheonEeErrorMark -Mark $errorsAt)) {
                if ($script:EeMissionRecordJson.Count -ge 20000) { $script:EeMissionRecordJson.Clear() }
                $script:EeMissionRecordJson[$recKey] = $one
            }
        }
        [void]$records.Add([pscustomobject]@{ id = $one.id; json = $one.json })
        [void]$parts.Add($one.id)
        [void]$parts.Add($one.json)
    }
    $ids = @(@($Session.missions) | ForEach-Object { [string]$Session.startedAt + '-' + [string]$_.startedAt })
    foreach ($id in $ids) { [void]$parts.Add([string]$id) }
    foreach ($p in $parts) { [void]$sb.Append($p.Length).Append(':').Append($p) }   # each part with its length before it: no two lists of parts make the same text
    $hubs = @(@(Get-PantheonEeField $Session 'activities') | Where-Object { $_ -and [string](Get-PantheonEeField $_ 'kind') -eq 'hub' } | ForEach-Object { [string](Get-PantheonEeField $_ 'startedAt') })
    $digest | Add-Member -NotePropertyName start -NotePropertyValue ([string]$Session.startedAt)
    $digest | Add-Member -NotePropertyName records -NotePropertyValue $records.ToArray()
    $digest | Add-Member -NotePropertyName ids -NotePropertyValue $ids
    $digest | Add-Member -NotePropertyName hubStarts -NotePropertyValue $hubs
    $digest | Add-Member -NotePropertyName mark -NotePropertyValue (Get-PantheonEeTextMark -Text $sb.ToString())
    return $digest
}

# (2026-12-19, the reading on the ship) The running session's file is written again at every reading, and on a quiet
# ship only its time of reading (readAt) changes in it: new bytes, so the ledger's kept answer took the file apart
# again and made its digest again (about 1.4 s a reading beside a session of 440 missions). Each file written here is
# noted by the mark of its bytes and the mark of its text without readAt's digits; a file whose text differs from the
# one written before it at that place only in those digits is the same session to the digest, which never reads
# readAt (Get-PantheonEeSessionDigest takes the earlier file's digest). The file and every answer made from it are
# as they were. Kept in this runspace, at most 200 places and 400 notes.
$script:EeSessionLastWrite = @{}
$script:EeSessionSameAs = @{}

$script:EeSameAsHeadRx = [regex]'^\{"source":"eelog",("accountKey":(?:"[0-9a-f]{64}"|null),)?"readAt":-?[0-9]+,'

function Set-PantheonEeSessionSameAs {
    # Notes a session file just written (-Json: its text, as Write-PantheonJsonFile wrote it). Never throws.
    param([string]$Path, [string]$Json)
    try {
        # (bug hunt 6) The text made into bytes once, and both marks taken from those bytes: the file's of them all, the
        # rest's of those after its time of reading (the head is plain ASCII, so its letters are its bytes). Before, a
        # second copy of the text was made, with the head cut off, and then a third as UTF-16 bytes, for each write:
        # some four times the session's size in memory at every reading.
        # (step 2a) the account key, when the file carries one, sits before readAt: it counts with the rest
        # (0.1.89, the helper's memory) A regex of its own, told an empty text after: a static [regex]::Match keeps its
        # regex in .NET's process-wide cache, and the regex the last text it searched, here a whole session's JSON (11.8
        # million characters, 23 MB, found by the memory diagnosis). The other static calls on the log's whole text or a
        # session's are made with a regex of their own for the same.
        $m = $script:EeSameAsHeadRx.Match($Json); [void]$script:EeSameAsHeadRx.Match('')
        if (-not $m.Success) { $script:EeSessionLastWrite.Remove($Path); return }
        $bytes = $script:EeUtf8.GetBytes($Json)
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $fileMark = [Convert]::ToBase64String($sha.ComputeHash($bytes)); $rest = [Convert]::ToBase64String($sha.ComputeHash($bytes, $m.Length, $bytes.Length - $m.Length)) + '|' + $m.Groups[1].Value } finally { $sha.Dispose() }
        $last = $script:EeSessionLastWrite[$Path]
        if ($last -and [string]$last.rest -ceq $rest -and [string]$last.file -cne $fileMark) {
            # the earliest file of the run of such writes: the one whose digest was made. (Bug hunt 5) Found before the
            # notes are cleared to make room: found after, it was the file before this one, whose digest was never kept
            # under its own mark, so the next reading of a quiet ship made the whole digest again every 400 notes.
            $root = $script:EeSessionSameAs[[string]$last.file]; if (-not $root) { $root = [string]$last.file }
            if ($script:EeSessionSameAs.Count -ge 400) { $script:EeSessionSameAs.Clear() }
            $script:EeSessionSameAs[$fileMark] = $root
        }
        if ($script:EeSessionLastWrite.Count -ge 200) { $script:EeSessionLastWrite.Clear() }
        $script:EeSessionLastWrite[$Path] = @{ rest = $rest; file = $fileMark }
    } catch { }
}

function Get-PantheonEeTextBytesMark {
    # The mark Read-PantheonJsonFile -Told gives a file that holds this text as Write-PantheonJsonFile writes it (UTF-8,
    # no byte order mark): the SHA-256 of those bytes, as Get-PantheonBytesMark.
    param([string]$Text)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToBase64String($sha.ComputeHash($script:EeUtf8.GetBytes($Text))) } finally { $sha.Dispose() }
}

function Get-PantheonEeSessionDigest {
    # The digest (New-PantheonEeSessionDigest) of a session file as Read-PantheonJsonFile -Told told it (-One: its
    # entry, with the file's bytes or the session read from them); the kept one when the same bytes were met before.
    # A digest made while an error was met (caught or not) is not kept. $null for a file that gave no session.
    param($One)
    $fileMark = [string]$One.mark
    $known = ($fileMark -cne 'none' -and -not $fileMark.StartsWith('unread:'))
    $key = $fileMark + '|' + [Globalization.CultureInfo]::CurrentCulture.Name
    if ($known -and $script:EeSessionDigests.ContainsKey($key)) { return $script:EeSessionDigests[$key] }
    $rootKey = $null
    if ($known -and $script:EeSessionSameAs.ContainsKey($fileMark)) {
        # the same file as one written before it but for its time of reading (Set-PantheonEeSessionSameAs): that
        # file's digest; made from this one, it is kept for that one too
        $rootKey = [string]$script:EeSessionSameAs[$fileMark] + '|' + [Globalization.CultureInfo]::CurrentCulture.Name
        if ($script:EeSessionDigests.ContainsKey($rootKey)) { return $script:EeSessionDigests[$rootKey] }
    }
    # (after 0.1.89, D) the digest kept on disk by an earlier runspace, when there is one (Read-PantheonEeDigestFile)
    $diskKey = $(if ($rootKey) { $rootKey } else { $key })
    $diskPath = $(if ($One -is [System.Collections.IDictionary] -and $One.Contains('path')) { [string]$One['path'] } else { '' })
    if ($known) {
        $digest = Read-PantheonEeDigestFile -Key $diskKey -Path $diskPath
        if ($digest) {
            if ($script:EeSessionDigests.Count -ge 120) { $script:EeSessionDigests.Clear() }
            $script:EeSessionDigests[$key] = $digest
            if ($rootKey) { $script:EeSessionDigests[$rootKey] = $digest }
            return $digest
        }
    }
    $errorsAt = Get-PantheonEeErrorMark
    $texts = $null
    if ($null -ne $One.bytes) { $data = ConvertFrom-PantheonJsonBytes -Bytes $One.bytes; if ($data) { $texts = Get-PantheonEeMissionTexts -Bytes $One.bytes } } else { $data = $One.data }
    $digest = New-PantheonEeSessionDigest -Session $data -Texts $texts
    if ($known -and (Test-PantheonEeErrorMark -Mark $errorsAt)) {
        if ($script:EeSessionDigests.Count -ge 120) { $script:EeSessionDigests.Clear() }
        $script:EeSessionDigests[$key] = $digest
        if ($rootKey) { $script:EeSessionDigests[$rootKey] = $digest }
        if ($digest) { Write-PantheonEeDigestFile -Key $diskKey -Path $diskPath -Digest $digest }
    }
    return $digest
}

# (after 0.1.89, D) Session digests kept on disk. A digest is made from the session file's bytes alone, by this module's
# code, in a culture: so it is kept by those, in <DataRoot>\cache\ledger-digests (Update-PantheonMissionLedger names the
# folder), one file a session file, and a new runspace (after a start of the helper, a reading that hung, or the quiet
# spell after which the readings' runspace is let go) reads it instead of making the digest again: on made-up data of
# 2,400 missions in 10 sessions the first working-out in a new runspace made them all, ~55-70 s and ~8.8 GB. The files
# hold what the ledger's lines hold (each mission's record as JSON, its id, the session's start and mark, the hubs'
# starts, the login name a session has) and nothing else; they stay in the data folder, and the folder can be deleted
# whole. Anything in doubt is a miss: a file is named by the code's mark (every file of other code is a miss, and is
# deleted at the first tidying of a runspace) and the key, and holds both, checked on reading; a file that cannot be
# read or is not as written is deleted and the digest made again. At most 200 files and 100 MB, the least used
# deleted first (Limit-PantheonEeDigestFiles).
# (2026-12-23) Kept by the digests' own rules, not by the whole code's bytes: before, any change to this module or
# Pantheon.Account (every update of Pantheon) was "other code", so the first working-out after each update made every
# digest again (~8.9 GB and 40 s on made-up data of 2,400 missions, against ~3.7 GB with them). A digest is made by the
# few functions Get-PantheonEeDigestCode lists (and the tables they read), and only they decide what is in it. -n is
# raised by hand whenever what they make could change; -code is the mark of their text (Get-PantheonEeDigestCode), and
# the test suite fails when the text and this mark differ, or when this number already went with another mark: so
# their code cannot change without a new number. Windows PowerShell's version is in the mark too (ConvertTo-Json
# writes the records). Anything in doubt stays a miss, as before.
# (2026-12-23, rules 3) One file a session file's path (and culture), not one a reading of it: the running session's file
# changes at every reading of EE.log, and each reading wrote a whole new digest file that was never read again, until
# the tidying (by write time) deleted the older sessions' files first. Now a digest written for a path takes the place of
# that path's earlier one (written beside it, then moved over it: the old one stays until the new one is whole). A file
# for the path that holds another reading's key is not bad, only behind: a miss, left for the write to replace. A file
# that cannot be opened (busy: another runspace moving one into place) is a miss and left as it is; only a file that was
# read and is not as written is deleted.
$script:EeDigestRules = @{ n = 6; code = '91a5a2b57e060813' }
$script:EeDigestMark = 'digest rules ' + [string]$script:EeDigestRules.n + '|' + [string]$PSVersionTable.PSVersion
$script:EeDigestDir = $null
$script:EeDigestStats = @{ read = 0; written = 0; bad = 0; pruned = 0; behind = 0; busy = 0 }

function Get-PantheonEeKnownDigest {
    # (2026-12-25, memory) The digest kept in this runspace for a session file with these bytes (-Mark), as
    # Get-PantheonEeSessionDigest finds it: under the file's own mark, or under that of the file it differs from only in
    # its time of reading. $null when none is kept. Apart from that function, so that the digests' code stays as it is
    # (Get-PantheonEeDigestCode).
    param([string]$Mark)
    if ($Mark -ceq 'none' -or $Mark.StartsWith('unread:')) { return $null }
    $culture = '|' + [Globalization.CultureInfo]::CurrentCulture.Name
    $digest = $script:EeSessionDigests[$Mark + $culture]
    if (-not $digest -and $script:EeSessionSameAs.ContainsKey($Mark)) { $digest = $script:EeSessionDigests[[string]$script:EeSessionSameAs[$Mark] + $culture] }
    return $digest
}

function Get-PantheonEeDigestCode {
    # The mark of the code a digest is made and kept by (for the test suite; never called on the way): the text of the
    # functions below and of every function they call, found in the helper's modules (-Root: the folder), with the
    # statements that set the script tables they read, as PowerShell's tokens without comments, and the bytes of
    # PantheonSlice.cs. Returns @{ code; functions; tables }.
    param([string]$Root = $PSScriptRoot)
    $start = @('New-PantheonEeSessionDigest', 'Get-PantheonEeMissionTexts', 'ConvertFrom-PantheonJsonBytes', 'Get-PantheonEeSessionDigest',
        'Get-PantheonEeDigestFile', 'Get-PantheonEeDigestSerializer', 'Read-PantheonEeDigestFile', 'Write-PantheonEeDigestFile')
    $defs = @{}; $sets = @{}; $tokensOf = @{}
    foreach ($file in @(Get-ChildItem -LiteralPath $Root -Filter '*.psm1' | Sort-Object Name)) {
        $tokens = $null; $errs = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errs)
        # the tokens that count (no comments, no line ends), and where each starts, to find a function's by halving
        $keep = [System.Collections.Generic.List[object]]::new(); $at = [System.Collections.Generic.List[int]]::new()
        foreach ($tk in $tokens) { $k = [string]$tk.Kind; if ($k -ne 'Comment' -and $k -ne 'NewLine' -and $k -ne 'LineContinuation' -and $k -ne 'EndOfInput') { $keep.Add($tk); $at.Add($tk.Extent.StartOffset) } }
        $tokensOf[$file.FullName] = @{ list = $keep; at = $at.ToArray() }
        foreach ($fn in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true)) {
            if (-not $defs.ContainsKey($fn.Name)) { $defs[$fn.Name] = @{ ast = $fn; file = $file.FullName } }
        }
        foreach ($as in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left -is [System.Management.Automation.Language.VariableExpressionAst] -and $n.Left.VariablePath.IsScript }, $false)) {
            $name = $as.Left.VariablePath.UserPath
            if ($name -in 'script:EeDigestRules', 'script:EeDigestMark') { continue }
            if (-not $sets.ContainsKey($name)) { $sets[$name] = [System.Collections.ArrayList]::new() }
            [void]$sets[$name].Add(@{ ast = $as; file = $file.FullName })
        }
    }
    $textOf = { param($node, $path)
        $s = $node.Extent.StartOffset; $e = $node.Extent.EndOffset
        $t = $tokensOf[$path]; $i = [Array]::BinarySearch($t.at, $s); if ($i -lt 0) { $i = -bnot $i }
        $out = [System.Text.StringBuilder]::new()
        for (; $i -lt $t.list.Count -and $t.list[$i].Extent.EndOffset -le $e; $i++) { [void]$out.Append($t.list[$i].Text.Replace("`r", '')).Append(' ') }
        $out.ToString() }
    $seen = [ordered]@{}; $tables = [ordered]@{}
    $todo = [System.Collections.Queue]::new(); foreach ($s in $start) { $todo.Enqueue($s) }
    while ($todo.Count) {
        $n = $todo.Dequeue()
        if ($seen.Contains($n) -or -not $defs.ContainsKey($n)) { continue }
        $seen[$n] = $true
        $fn = $defs[$n].ast
        foreach ($c in $fn.FindAll({ param($x) $x -is [System.Management.Automation.Language.CommandAst] }, $true)) { $cn = $c.GetCommandName(); if ($cn -and $defs.ContainsKey($cn)) { $todo.Enqueue($cn) } }
        foreach ($v in $fn.FindAll({ param($x) $x -is [System.Management.Automation.Language.VariableExpressionAst] -and $x.VariablePath.IsScript }, $true)) { $tables[$v.VariablePath.UserPath] = $true }
    }
    $sb = [System.Text.StringBuilder]::new()
    foreach ($n in @($seen.Keys | Sort-Object)) { [void]$sb.Append("function $n`n").Append((& $textOf $defs[$n].ast $defs[$n].file)).Append("`n") }
    foreach ($t in @($tables.Keys | Sort-Object)) {
        if ($t -in 'script:EeDigestRules', 'script:EeDigestMark') { continue }
        foreach ($as in @($sets[$t])) { if ($as) { [void]$sb.Append("table $t`n").Append((& $textOf $as.ast $as.file)).Append("`n") } }
    }
    $slice = Join-Path $Root 'PantheonSlice.cs'
    if ([IO.File]::Exists($slice)) { [void]$sb.Append("slice`n").Append([IO.File]::ReadAllText($slice).Replace("`r", '')) }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $code = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($sb.ToString()))).Replace('-', '').Substring(0, 16).ToLowerInvariant() } finally { $sha.Dispose() }
    return @{ code = $code; functions = @($seen.Keys | Sort-Object); tables = @($tables.Keys | Sort-Object | Where-Object { $_ -notin 'script:EeDigestRules', 'script:EeDigestMark' }) }
}
$script:EeDigestTidiedAt = [long]0
$script:EeDigestSerializer = $null

function Get-PantheonEeDigestFile {
    # The file a digest of -Key (a session file's mark and the culture) is kept in; $null when none is kept (no folder
    # named, or no code mark). (2026-12-23) -Path: the session file's path; its file is named by the path and the culture
    # (one a session file, whatever reading of it), and only without a path by the key.
    param([string]$Key, [string]$Path = '')
    if (-not $script:EeDigestDir -or -not $script:EeDigestMark) { return $null }
    $what = 'key ' + $Key
    if ($Path) {
        # by its place in the data folder (the digests' folder is <DataRoot>\cache\ledger-digests): the same data in
        # another folder (a copy, a moved PANTHEON_HOME) keeps the same names
        $full = $Path; try { $full = [IO.Path]::GetFullPath($Path) } catch { }
        $root = ''; try { $root = [IO.Path]::GetFullPath((Split-Path (Split-Path $script:EeDigestDir))).TrimEnd('\') + '\' } catch { $root = '' }
        if ($root -and $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { $full = $full.Substring($root.Length) }
        $what = 'path ' + $full.ToLowerInvariant() + "`n" + [Globalization.CultureInfo]::CurrentCulture.Name
    }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $code = [BitConverter]::ToString($sha.ComputeHash($script:EeUtf8.GetBytes([string]$script:EeDigestMark))).Replace('-', '').Substring(0, 12).ToLowerInvariant()
        $name = [BitConverter]::ToString($sha.ComputeHash($script:EeUtf8.GetBytes($what + "`n" + [string]$script:EeDigestMark))).Replace('-', '').Substring(0, 40).ToLowerInvariant()
    } finally { $sha.Dispose() }
    return (Join-Path $script:EeDigestDir ($code + '-' + $name + '.json'))
}

function Get-PantheonEeDigestSerializer {
    if (-not $script:EeDigestSerializer) {
        Add-Type -AssemblyName System.Web.Extensions
        $s = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $s.MaxJsonLength = [int]::MaxValue; $s.RecursionLimit = 16
        $script:EeDigestSerializer = $s
    }
    return $script:EeDigestSerializer
}

function Read-PantheonEeDigestFile {
    # The digest kept for -Key, as New-PantheonEeSessionDigest made it (the same fields in the same order, every value
    # the text it was); $null when none is kept or the file is not one this code wrote (then deleted). (2026-12-23) -Path:
    # the session file's path (Get-PantheonEeDigestFile). A file that cannot be read now (busy) is left as it is, and one
    # of another reading of that path (another key) is behind, not bad: both a miss, neither deleted.
    param([string]$Key, [string]$Path = '')
    $path = Get-PantheonEeDigestFile -Key $Key -Path $Path
    if (-not $path -or -not [IO.File]::Exists($path)) { return $null }
    $text = $null
    try { $text = [IO.File]::ReadAllText($path, $script:EeUtf8) } catch { $script:EeDigestStats.busy++; return $null }
    $d = $null; $behind = $false
    try {
        $d = (Get-PantheonEeDigestSerializer).DeserializeObject($text)
        $ok = ($d -is [System.Collections.Generic.Dictionary[string, object]] -and $d.ContainsKey('v') -and [string]$d['v'] -ceq '1' -and
            $d['key'] -is [string] -and $d['code'] -is [string] -and [string]$d['code'] -ceq [string]$script:EeDigestMark -and
            $d['hasName'] -is [bool] -and ($null -eq $d['name'] -or $d['name'] -is [string]) -and $d['start'] -is [string] -and $d['mark'] -is [string] -and
            $d['ids'] -is [object[]] -and $d['hubs'] -is [object[]] -and $d['recs'] -is [object[]])
        if ($ok) {
            foreach ($x in $d['ids']) { if (-not ($x -is [string])) { $ok = $false; break } }
            foreach ($x in $d['hubs']) { if (-not ($x -is [string])) { $ok = $false; break } }
            foreach ($x in $d['recs']) { if (-not ($x -is [object[]] -and $x.Length -eq 2 -and $x[0] -is [string] -and $x[1] -is [string])) { $ok = $false; break } }
        }
        if (-not $ok) { $d = $null }
        elseif ([string]$d['key'] -cne $Key) { $behind = $true }
    } catch { $d = $null }
    if ($behind) { $script:EeDigestStats.behind++; return $null }
    if ($null -eq $d) {
        $script:EeDigestStats.bad++
        try { [IO.File]::Delete($path) } catch { }
        return $null
    }
    $digest = New-Object psobject
    if ($d['hasName']) { $digest | Add-Member -NotePropertyName displayName -NotePropertyValue $d['name'] }
    $records = [System.Collections.ArrayList]::new()
    foreach ($x in $d['recs']) { [void]$records.Add([pscustomobject]@{ id = [string]$x[0]; json = [string]$x[1] }) }
    $digest | Add-Member -NotePropertyName start -NotePropertyValue ([string]$d['start'])
    $digest | Add-Member -NotePropertyName records -NotePropertyValue $records.ToArray()
    $digest | Add-Member -NotePropertyName ids -NotePropertyValue ([object[]]@(foreach ($x in $d['ids']) { [string]$x }))
    $digest | Add-Member -NotePropertyName hubStarts -NotePropertyValue ([object[]]@(foreach ($x in $d['hubs']) { [string]$x }))
    $digest | Add-Member -NotePropertyName mark -NotePropertyValue ([string]$d['mark'])
    $script:EeDigestStats.read++
    try { [IO.File]::SetLastWriteTimeUtc($path, [DateTime]::UtcNow) } catch { }   # used: the last to be deleted
    return $digest
}

function Write-PantheonEeDigestFile {
    # Keeps -Digest for -Key on disk (see above), whole or not at all; one whose values are not all text is not kept.
    # Never throws. (2026-12-23) -Path: the session file's path; its earlier digest is replaced only by the move of the
    # whole new one over it.
    param([string]$Key, $Digest, [string]$Path = '')
    try {
        $path = Get-PantheonEeDigestFile -Key $Key -Path $Path
        if (-not $path) { return }
        $p = $Digest.PSObject.Properties
        $hasName = [bool]$p['displayName']
        $name = $(if ($hasName) { $p['displayName'].Value } else { $null })
        if ($null -ne $name -and -not ($name -is [string])) { return }
        foreach ($n in 'start', 'mark') { if (-not ($p[$n] -and $p[$n].Value -is [string])) { return } }
        $ids = [System.Collections.ArrayList]::new(); foreach ($x in @($Digest.ids)) { if (-not ($x -is [string])) { return }; [void]$ids.Add($x) }
        $hubs = [System.Collections.ArrayList]::new(); foreach ($x in @($Digest.hubStarts)) { if (-not ($x -is [string])) { return }; [void]$hubs.Add($x) }
        $recs = [System.Collections.ArrayList]::new()
        foreach ($r in @($Digest.records)) { if (-not ($r.id -is [string] -and $r.json -is [string])) { return }; [void]$recs.Add([object[]]@($r.id, $r.json)) }
        $d = [ordered]@{ v = 1; key = $Key; code = [string]$script:EeDigestMark; hasName = $hasName; name = $name; start = [string]$Digest.start; mark = [string]$Digest.mark
            ids = $ids.ToArray(); hubs = $hubs.ToArray(); recs = $recs.ToArray() }
        $text = (Get-PantheonEeDigestSerializer).Serialize($d)
        if (-not [IO.Directory]::Exists($script:EeDigestDir)) { [void][IO.Directory]::CreateDirectory($script:EeDigestDir) }
        $part = $path + '.' + [guid]::NewGuid().ToString('N') + '.part'
        try {
            [IO.File]::WriteAllText($part, $text, $script:EeUtf8)
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($part, $path, $true)
            $script:EeDigestStats.written++
        } finally { if ([IO.File]::Exists($part)) { try { [IO.File]::Delete($part) } catch { } } }
    } catch { }
}

function Limit-PantheonEeDigestFiles {
    # Tidies the digests' folder, at most once in 10 minutes a runspace (-Force: now): files of other code deleted, then
    # the least used until at most -MaxFiles files and -MaxBytes bytes are left; pieces left by a write that did not end
    # deleted after an hour. Never throws. How many files it deleted.
    param([switch]$Force, [int]$MaxFiles = 200, [long]$MaxBytes = 100MB)
    $gone = 0
    try {
        if (-not $script:EeDigestDir -or -not $script:EeDigestMark -or -not [IO.Directory]::Exists($script:EeDigestDir)) { return 0 }
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        if (-not $Force -and ($now - $script:EeDigestTidiedAt) -lt 600000) { return 0 }
        $script:EeDigestTidiedAt = $now
        $code = [IO.Path]::GetFileName((Get-PantheonEeDigestFile -Key '')).Substring(0, 13)
        $keep = [System.Collections.ArrayList]::new()
        foreach ($fi in ([IO.DirectoryInfo]$script:EeDigestDir).GetFiles()) {
            if ($fi.Name.EndsWith('.part')) { if (($now - ([DateTimeOffset]$fi.LastWriteTimeUtc).ToUnixTimeMilliseconds()) -gt 3600000) { try { $fi.Delete(); $gone++ } catch { } }; continue }
            if (-not $fi.Name.EndsWith('.json')) { continue }
            if (-not $fi.Name.StartsWith($code, [StringComparison]::Ordinal)) { try { $fi.Delete(); $gone++ } catch { }; continue }
            [void]$keep.Add($fi)
        }
        $sorted = @($keep | Sort-Object LastWriteTimeUtc -Descending)
        $files = 0; $bytes = [long]0
        foreach ($fi in $sorted) {
            $files++; $bytes += $fi.Length
            if ($files -gt $MaxFiles -or $bytes -gt $MaxBytes) { try { $fi.Delete(); $gone++ } catch { } }
        }
    } catch { }
    $script:EeDigestStats.pruned += $gone
    return $gone
}

function Get-PantheonEeSessionDigests {
    # The kept sessions as Get-PantheonEeSessions -Told reads them (the same files, newest first, -Limit; -Told is
    # told each file and keeps its bytes, or its digest when that is known), each as its digest (Get-PantheonEeSessionDigest). Files that gave no
    # session are left out, as there.
    param($Settings, [int]$Limit = 50, $Told = $null, [string]$Key = '')
    if ($null -eq $Told) { $Told = [System.Collections.ArrayList]::new() }
    $from = $Told.Count
    [void](Get-PantheonEeSessions -Settings $Settings -Limit $Limit -Told $Told -TellOnly -Key $Key)
    $out = [System.Collections.ArrayList]::new()
    for ($i = $from; $i -lt $Told.Count; $i++) {
        $digest = $(if ($Told[$i]['digest']) { $Told[$i]['digest'] } else { Get-PantheonEeSessionDigest -One $Told[$i] })
        if ($digest) { [void]$out.Add($digest) }
    }
    return @($out)
}

function Get-PantheonEeSessionsMark {
    # One mark for the session files a working-out of the ledger goes through, in their order: each file's
    # Get-PantheonEeSessionMark. -Told: the list Get-PantheonEeSessions filled (entries with the session read, or
    # with the file's bytes). A file whose bytes were met before is not taken apart again.
    param($Call, $Told)
    $sb = [System.Text.StringBuilder]::new()
    foreach ($one in @($Told)) {
        $fileMark = [string]$one.mark; $m = $null
        $known = ($fileMark -cne 'none' -and -not $fileMark.StartsWith('unread:'))
        if ($known) {
            $m = $Call.seen[$fileMark]
            if (-not $m -and $Call.store) { $m = $Call.store['sessions'][$fileMark] }
        }
        # a file that was there but could not be read: a mark no other reading has, so nothing is taken as the same
        if ($fileMark.StartsWith('unread:')) { $m = $fileMark }
        if (-not $m) {
            # (2026-12-18) by the file's digest, which the working-out itself then uses (Get-PantheonEeSessionDigest)
            $digest = $(if ($one['digest']) { $one['digest'] } else { Get-PantheonEeSessionDigest -One $one })
            $m = $(if ($digest) { [string]$digest.mark } else { 'none' })
            if ($known) { $Call.fresh[$fileMark] = $m }
        }
        if ($known) { $Call.seen[$fileMark] = $m }
        [void]$sb.Append($m).Append("`n")
    }
    return (Get-PantheonEeTextMark -Text $sb.ToString())
}

function Get-PantheonLedgerKeptOf {
    # (0.1.89, suite isolation) The process's kept table for one world: the table itself when it is of that world, else
    # the one kept for it under 'others'. Readings of another world (the helper's own runspaces, where errors are met
    # otherwise than in the test suite's) no longer put the table of this one out: before, each save of another world
    # left only its own, and the next call of this world found no record.
    param($Main, [string]$World)
    if (-not ($Main -is [System.Collections.Hashtable])) { return $null }
    if ([string]$Main['world'] -ceq $World) { return $Main }
    $o = $Main['others']
    if ($o -is [System.Collections.Hashtable] -and $o[$World] -is [System.Collections.Hashtable] -and [string]$o[$World]['world'] -ceq $World) { return $o[$World] }
    return $null
}

function New-PantheonLedgerCall {
    # What one call of Update-PantheonMissionLedger goes by for its kept answers; $null when nothing can be kept.
    try {
        if (-not $script:EeCodeMark) { return $null }
        $world = $script:EeCodeMark + '|' + [Globalization.CultureInfo]::CurrentCulture.Name + '|' + [string]$ErrorActionPreference
        $store = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.LedgerKept')
        $store = Get-PantheonLedgerKeptOf -Main $store -World $world
        # The test suite (see Compare-PantheonEeBothWays): with its table in place a kept answer is not used but
        # compared with what the whole way then finds; a check that wants the kept answer used sets `ledgerSkip`.
        $both = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays')
        if ($both -and $both['ledgerSkip']) { $both = $null }
        return @{ world = $world; store = $store; compare = $both; expect = $null; why = ''; errors = $null; invasions = $null
            accounts = ([System.Collections.ArrayList]::new()); accountsMark = $null; sessionsMarks = @{}
            seen = ([System.Collections.Hashtable]::new()); fresh = ([System.Collections.Hashtable]::new())
            records = ([System.Collections.Hashtable]::new()); boosted = ([System.Collections.Hashtable]::new()); did = ([System.Collections.ArrayList]::new()) }
    } catch { return $null }
}

function Get-PantheonLedgerKept {
    # How many missions the account's ledger holds, when working it out now would write nothing: a working-out in
    # this process wrote nothing and everything it went by is the same (see "The ledger's kept answer"). $null
    # otherwise ($Call.why says what was not the same). Runs the booster step when it gets that far ($Call.boosted).
    param($Settings, [string]$Key, $Call)
    try {
        $Call.why = 'no record'
        $path = Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key
        if (-not $Call.store) { return $null }
        $rec = $Call.store['ledgers'][$path]
        if (-not $rec) { return $null }
        $errorsAt = Get-PantheonEeErrorMark
        $Call.why = 'the list of accounts'
        if ($null -eq $Call.accountsMark) { $Call.accountsMark = Get-PantheonEeToldMark -Told $Call.accounts }
        if ([string]$rec['accounts'] -cne $Call.accountsMark) { return $null }
        $Call.why = 'the file the name comes from'
        $list = [System.Collections.ArrayList]::new()
        [void](Get-PantheonEePlaceContext -Settings $Settings -Told $list -TellOnly)   # (step 2a) every account's profile places sessions
        if ((Get-PantheonEeToldMark -Told $list) -cne [string]$rec['profile']) { return $null }
        $Call.why = 'the sessions'
        # (step 2a) each account has sessions of its own now: one mark for each account in this call
        if (-not $Call.sessionsMarks.ContainsKey($Key)) {
            $list = [System.Collections.ArrayList]::new()
            [void](Get-PantheonEeSessions -Settings $Settings -Limit 50 -Told $list -TellOnly -Key $Key)
            $Call.sessionsMarks[$Key] = Get-PantheonEeSessionsMark -Call $Call -Told $list
        }
        if ($Call.sessionsMarks[$Key] -cne [string]$rec['sessions']) { return $null }
        if ($rec['none']) {
            # the account has no session: the whole way does nothing for it
            if (-not (Test-PantheonEeErrorMark -Mark $errorsAt)) { $Call.why = 'an error on the way'; return $null }
            $Call.why = ''; return 0
        }
        $Call.why = 'the ledger''s lines'
        $ledgerTold = @{}
        [void](Read-PantheonMissionLedgerLines -Path $path -Told $ledgerTold -MarkOnly)   # (2026-12-25) by the file's bytes
        if ([string]$ledgerTold['mark'] -cne [string]$rec['ledger']) { return $null }
        if ($rec['judged'] -gt 0) {
            $Call.why = 'the snapshots'
            $list = [System.Collections.ArrayList]::new()
            [void](Get-PantheonSnapshotTimeline -Settings $Settings -Key $Key -SinceMs ([long]$rec['since']) -Told $list -TellOnly -LoadoutFrom $(if ([long]$rec['loadoutFrom'] -gt 0) { [string][long]$rec['loadoutFrom'] } else { '' }))
            if ((Get-PantheonEeToldMark -Told $list) -cne [string]$rec['timeline']) { return $null }
        }
        if (@($rec['waiting']).Count -gt 0) {
            # Invasion missions that had no reward yet: the whole way would ask the world state again for each. It is
            # asked here the same way, of the same function, on a stand-in with the mission's invasion and side.
            $Call.why = 'an invasion''s reward'
            if ($null -eq $Call.invasions) { $Call.invasions = Get-PantheonEeInvasionRewards -Path (Join-Path (Join-Path $Settings.DataRoot 'cache') 'worldstate.json') }
            foreach ($w in @($rec['waiting'])) {
                $standIn = [pscustomobject]@{ invasion = [pscustomobject]@{ id = [string]$w[0]; side = [string]$w[1]; reward = $null } }
                Set-PantheonMissionInvasionReward -Mission $standIn -Invasions $Call.invasions -NowMs 1
                if ($null -ne $standIn.invasion.reward) { return $null }
            }
        }
        # The booster step as the whole way has it at this place; whatever comes after, it is not run again in this call.
        try { [void](Add-PantheonBoosterSpans -Settings $Settings -Key $Key -New @(Get-PantheonOtherBoosterSpans -Settings $Settings)) } catch { Add-PantheonFault -Step 'EE.log: the boosters' -Err $_ }
        $Call.boosted[$Key] = $true
        $Call.why = 'the clock'
        $now = Get-PantheonLedgerNow
        if ($now -lt [long]$rec['now'] -or $now -gt [long]$rec['until']) { return $null }
        if ($rec['judged'] -gt 0) {
            $Call.why = 'the booster log'
            $list = [System.Collections.ArrayList]::new()
            [void](Get-PantheonBoosterLog -Settings $Settings -Key $Key -Told $list -TellOnly)
            if ((Get-PantheonEeToldMark -Told $list) -cne [string]$rec['boosters']) { return $null }
        }
        if (-not (Test-PantheonEeErrorMark -Mark $errorsAt)) { $Call.why = 'an error on the way'; return $null }
        $Call.why = ''
        return [int]$rec['count']
    } catch { $Call.why = 'not expected: ' + $_.Exception.Message; return $null }
}

function Set-PantheonLedgerKept {
    # After an account's ledger was worked out the whole way: when nothing was written, a record of what that went
    # by is made for the call's end to keep; otherwise the account's record is forgotten. -None: the account had no
    # session. Never throws: without a record the next call works the account out again.
    param($Call, $Settings, [string]$Key, $Told, $Judging = $null, [string]$LedgerMark = '', [bool]$Changed = $false, [int]$Count = 0, $Waiting = $null, [switch]$None)
    $path = $null
    try {
        $path = Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key
        $Call.records[$path] = $null
        [void]$Call.did.Add('whole')
        if ($Call.compare -and $null -ne $Call.expect) {
            # the test suite: the kept answer said "nothing to write, this many missions"; the whole way has just been gone
            $what = $null
            if ($None) { if ([int]$Call.expect -ne 0) { $what = 'the kept answer told of missions, the whole way found no session' } }
            elseif ($Changed) { $what = 'the kept answer said nothing to write, the whole way wrote' }
            elseif ([int]$Call.expect -ne $Count) { $what = "the kept answer said $([int]$Call.expect) missions, the whole way $Count" }
            [System.Threading.Monitor]::Enter($Call.compare)
            try {
                $Call.compare['ledgerCompared'] = [int]$Call.compare['ledgerCompared'] + 1
                if ($what) { [void]$Call.compare['different'].Add('the mission ledger: ' + $what) }
            } finally { [System.Threading.Monitor]::Exit($Call.compare) }
        }
        if ($Changed) { return }
        if (-not (Test-PantheonEeErrorMark -Mark $Call.errors)) { return }   # an error on the way, caught or not: no record
        if ($null -eq $Call.accountsMark) { $Call.accountsMark = Get-PantheonEeToldMark -Told $Call.accounts }
        if ($Told['accounts'].Count -gt 0 -and (Get-PantheonEeToldMark -Told $Told['accounts']) -cne $Call.accountsMark) { return }
        $rec = [System.Collections.Hashtable]::new()
        $rec['accounts'] = [string]$Call.accountsMark
        $rec['profile'] = [string](Get-PantheonEeToldMark -Told $Told['profile'])
        $rec['sessions'] = [string](Get-PantheonEeSessionsMark -Call $Call -Told $Told['sessions'])
        $rec['none'] = [bool]$None
        if (-not $None) {
            if ($null -eq $Judging['until'] -or $null -eq $Judging['now'] -or -not $LedgerMark) { return }
            $rec['ledger'] = $LedgerMark
            $rec['count'] = [int]$Count
            $rec['waiting'] = @($Waiting | ForEach-Object { , ([string[]]@([string]$_[0], [string]$_[1])) })
            $rec['now'] = [long]$Judging['now']; $rec['until'] = [long]$Judging['until']; $rec['judged'] = [int]$Judging['judged']
            if ($rec['judged'] -gt 0) {
                # the record a loadout was brought in from, by the time in its name (0: none was)
                $rec['since'] = [long]$Judging['since']; $rec['loadoutFrom'] = $(if ([string]$Judging['loadoutFrom'] -match '^\d+$') { [long]$Judging['loadoutFrom'] } else { [long]0 })
                $rec['timeline'] = [string](Get-PantheonEeToldMark -Told $Judging['timeline'])
                $rec['boosters'] = [string](Get-PantheonEeToldMark -Told $Judging['boosters'])
            }
        }
        $Call.records[$path] = $rec
    } catch { if ($path) { $Call.records[$path] = $null } }
}

function Set-PantheonLedgerKeptAfterWrite {
    # (after 0.1.89, K) After an account's ledger was worked out the whole way and written (and the next working-out would
    # judge the same missions, see below): a record of what the next
    # working-out would go by, as Set-PantheonLedgerKept makes after one that wrote nothing, so that the next one meets
    # the kept answer and not the whole way (before, every working-out that wrote was followed by one more that wrote
    # nothing, only to leave a record: on made-up data of 2,400 missions, 6-11 s and ~1.2 GB after every finished
    # mission and every AlecaFrame import). The record stands for "the whole way now would write nothing": it holds
    # when the working-out just done is one a second would leave as it is, which the test suite's comparison of every
    # kept answer met with the whole way checks (Set-PantheonLedgerKept, -Compare).
    # What differs from a record after a working-out that wrote nothing: the ledger's mark is that of the bytes written
    # (-LedgerMark, of -Lines: Save-PantheonMissionLedgerText -Told), and the missions the next would
    # work out again are found among the rows written (-Missions) by the same filter (Get-PantheonMissionJudging), at
    # the same clock (-NowMs). Their snapshots and booster log are told again when they start elsewhere than this
    # working-out's did. No record when an error was met on the way, when invasion missions wait for a reward (the world
    # state changes outside the files), or when anything is not as expected. Never throws.
    param($Call, $Settings, [string]$Key, $Told, $Judging, [string[]]$Lines, [string]$LedgerMark, $Missions, [long]$NowMs, $Waiting)
    $path = $null
    try {
        $path = Get-PantheonMissionLedgerPath -Settings $Settings -Key $Key
        $Call.records[$path] = $null
        if ($null -eq $Judging -or $null -eq $Lines -or -not $LedgerMark) { return }
        if (@($Waiting).Count -gt 0) { return }
        if (-not (Test-PantheonEeErrorMark -Mark $Call.errors)) { return }
        if ($null -eq $Call.accountsMark) { $Call.accountsMark = Get-PantheonEeToldMark -Told $Call.accounts }
        if ($Told['accounts'].Count -gt 0 -and (Get-PantheonEeToldMark -Told $Told['accounts']) -cne $Call.accountsMark) { return }
        $next = Get-PantheonMissionJudging -All @($Missions) -NowMs $NowMs -Until
        if ($null -eq $next.until) { return }
        # Only when the next working-out would judge the very missions this one did (it can only judge fewer: the rows
        # written have every judged mission's `confidence`, the clock is the same). A mission judged here that leaves
        # the judged set is then one whose loadout the next working-out looks back for (Set-PantheonMissionAttribution),
        # and that one writes again: so after a ledger made new, where every mission is judged (made-up data of 2,400
        # missions: the next working-out added loadoutLookedBack to 2,190 of them), and after missions older than 3 days
        # met for the first time. A mission just played stays judged for 3 days, so the record is made after it.
        if (@($next.todo).Count -ne [int]$Judging['judged']) { return }
        $rec = [System.Collections.Hashtable]::new()
        $rec['accounts'] = [string]$Call.accountsMark
        $rec['profile'] = [string](Get-PantheonEeToldMark -Told $Told['profile'])
        $rec['sessions'] = [string](Get-PantheonEeSessionsMark -Call $Call -Told $Told['sessions'])
        $rec['none'] = $false
        $rec['from'] = 'write'
        $rec['ledger'] = $LedgerMark
        $rec['count'] = [int]@($Lines).Count
        $rec['waiting'] = @()
        $rec['now'] = [long]$NowMs; $rec['until'] = [long]$next.until; $rec['judged'] = [int]@($next.todo).Count
        if ($rec['judged'] -gt 0) {
            $since = [long]::MaxValue; foreach ($m in @($next.todo)) { if ([long]$m.startedAt -lt $since) { $since = [long]$m.startedAt } }
            $rec['since'] = $since
            if ([int]$Judging['judged'] -gt 0 -and $null -ne $Judging['since'] -and [long]$Judging['since'] -eq $since) {
                $rec['loadoutFrom'] = $(if ([string]$Judging['loadoutFrom'] -match '^\d+$') { [long]$Judging['loadoutFrom'] } else { [long]0 })
                $rec['timeline'] = [string](Get-PantheonEeToldMark -Told $Judging['timeline'])
                $rec['boosters'] = [string](Get-PantheonEeToldMark -Told $Judging['boosters'])
            } else {
                # told as Set-PantheonMissionAttribution tells them: the snapshots read from $since (the record a loadout
                # is brought in from found the same way), the booster log as it stands
                $tl = [System.Collections.ArrayList]::new(); $found = @{}
                [void](Get-PantheonSnapshotTimeline -Settings $Settings -Key $Key -SinceMs $since -Told $tl -Found $found)
                $bl = [System.Collections.ArrayList]::new()
                [void](Get-PantheonBoosterLog -Settings $Settings -Key $Key -Told $bl -TellOnly)
                $rec['loadoutFrom'] = $(if ([string]$found['loadoutFrom'] -match '^\d+$') { [long]$found['loadoutFrom'] } else { [long]0 })
                $rec['timeline'] = [string](Get-PantheonEeToldMark -Told $tl)
                $rec['boosters'] = [string](Get-PantheonEeToldMark -Told $bl)
            }
        }
        if (-not (Test-PantheonEeErrorMark -Mark $Call.errors)) { return }
        $Call.records[$path] = $rec
    } catch { if ($path) { $Call.records[$path] = $null } }
}

function Save-PantheonLedgerCall {
    # At a call's end: what it found worth keeping goes into the process's table, as a new table in the old one's
    # place (another reading may be going by the old one). At most a few ledgers and the session files of late.
    param($Call)
    try {
        $script:EeLedgerLast = @{ did = @($Call.did.ToArray()); why = [string]$Call.why }
        if ($Call.records.Count -eq 0 -and $Call.fresh.Count -eq 0) { return }
        # One save at a time in the process (the helper's readings and its account job may end together): each takes the
        # table as the last save left it, so neither drops what the other just kept.
        $lock = New-Object Threading.Mutex($false, ('Local\PantheonLedgerKept-' + [Diagnostics.Process]::GetCurrentProcess().Id))
        $held = $false
        try { $held = $lock.WaitOne(5000) } catch [Threading.AbandonedMutexException] { $held = $true }
        try {
        $main = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.LedgerKept')
        $old = Get-PantheonLedgerKeptOf -Main $main -World ([string]$Call.world)
        $sessions = [System.Collections.Hashtable]::new(); $ledgers = [System.Collections.Hashtable]::new()
        if ($old) {
            if ($old['sessions'].Count -le 150) { foreach ($k in @($old['sessions'].Keys)) { $sessions[$k] = $old['sessions'][$k] } }
            if ($old['ledgers'].Count -le 8) { foreach ($k in @($old['ledgers'].Keys)) { $ledgers[$k] = $old['ledgers'][$k] } }
        }
        foreach ($k in @($Call.seen.Keys)) { $sessions[$k] = [string]$Call.seen[$k] }
        foreach ($k in @($Call.records.Keys)) { if ($Call.records[$k]) { $ledgers[$k] = $Call.records[$k] } else { $ledgers.Remove($k) } }
        $new = [System.Collections.Hashtable]::new()
        $new['world'] = [string]$Call.world; $new['sessions'] = $sessions; $new['ledgers'] = $ledgers
        # The other worlds' tables are kept beside it (three at most, each without its own others).
        $others = [System.Collections.Hashtable]::new()
        if ($main -is [System.Collections.Hashtable]) {
            if ($main['others'] -is [System.Collections.Hashtable]) { foreach ($k in @($main['others'].Keys)) { if ([string]$k -cne [string]$Call.world -and $others.Count -lt 3) { $others[$k] = $main['others'][$k] } } }
            $mw = [string]$main['world']
            if ($mw -and $mw -cne [string]$Call.world) {
                $bare = $main.Clone(); $bare.Remove('others')
                if ($others.Count -ge 3) { $others.Remove(@($others.Keys)[0]) }
                $others[$mw] = $bare
            }
        }
        if ($others.Count) { $new['others'] = $others }
        [AppDomain]::CurrentDomain.SetData('Pantheon.EeLog.LedgerKept', $new)
        } finally { if ($held) { $lock.ReleaseMutex() }; $lock.Dispose() }
    } catch { }
}

# --- (2026-12-18, the session-records rework) Rows left as they were. A working-out made every row of the ledger again:
# each stored line and each session record taken apart, the attribution's and the credits' steps over all of them,
# each turned into JSON again (a made-up ledger of 3,152 missions: about 25 s and 6 GB made, at every mission's end).
# A row comes out of it as the line it was stored as when everything it is made from is what it was the last time:
# its stored line is the line the last working-out wrote or kept, its session's record is the one it was made from,
# and the attribution leaves it alone (a mission older than three days with a confidence and not waiting for a
# snapshot, with a loadout or looked back for one; the clock only moves on, so a mission out of the attribution's
# reach stays out), it waits for no invasion reward, and its orphan and credits checks come out as they did. Such a
# row takes part as a stand-in that holds only what the other missions' steps read of it (its start and end, its
# window and confidence, its outcome and credits, the credits change of its window); its stored line is kept as it
# is. After the steps each stand-in is checked: nothing was laid on it, its orphan flag is as it was, and its credits
# check is the same; when one is not, the account is worked out again the whole way. In this process only; -Whole
# never uses it. ---
# ledger path -> @{ idOf (line -> id); rows (id -> stand-in); rec (id -> its session record's JSON); mark, lines (the file as it
# was left: its bytes' mark and its lines, mostly the very texts of idOf, so that it is not read again while it is the same) }
$script:EeLedgerRows = @{}
$script:EeLedgerRowsStats = @{ left = 0; made = 0; again = 0 }
$script:EeLedgerClockMs = 0   # the test suite and the proofs only: the clock a working-out goes by (0: the real one)
$script:EeLedgerRowFields = 16   # the fields of a stand-in (New-PantheonLedgerRowStandIn)

function Get-PantheonLedgerNow {
    # The clock, read once for a working-out of an account (its rows, its invasions and its attribution go by the same
    # moment) and for the kept answer's clock; $script:EeLedgerClockMs instead when a test sets it.
    if ($script:EeLedgerClockMs -gt 0) { return [long]$script:EeLedgerClockMs }
    return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}

function Test-PantheonMissionReplaced {
    # (2026-12-26) Whether a stored mission that its session, read again, no longer lists (-Row) is part of one that it
    # does list (-Listed, the session's own missions), or holds one: more than half of the shorter one's time is the
    # other's too. So it was when a parser fix put two halves of a mission together (the squad's host had left) or took
    # one long stay apart into its missions (Icebind): the old row stood beside the new ones and counted twice.
    param($Row, $Listed)
    $span = { param($m) $from = [long](Get-PantheonEeField $m 'startedAt'); $to = [long](Get-PantheonEeField $m 'endedAt'); if (-not $to) { $to = [long](Get-PantheonEeField $m 'outcomeAt') }; @($from, [Math]::Max($from, $to)) }
    $a = & $span $Row
    foreach ($m in @($Listed)) {
        if ($null -eq $m) { continue }
        $b = & $span $m
        $shared = [Math]::Min($a[1], $b[1]) - [Math]::Max($a[0], $b[0])
        if ($shared -gt 0 -and 2 * $shared -gt [Math]::Min($a[1] - $a[0], $b[1] - $b[0])) { return $true }
    }
    return $false
}

function New-PantheonLedgerRowStandIn {
    # The stand-in of a mission just written (see above): what the other missions' steps read of it, and what it came out as.
    # (A mission here is a PSCustomObject from ConvertFrom-Json: its fields read as Get-PantheonEeField reads them,
    # without a call for each.)
    param($Mission)
    $p = $Mission.PSObject.Properties
    $f = @{}
    foreach ($n in 'startedAt', 'outcomeAt', 'endedAt', 'confidence', 'snapshots', 'outcome', 'creditsReward', 'changes', 'checks', 'invasion', 'loadout', 'loadoutLookedBack', 'sessionStartedAt', 'missionType') {
        $x = $p[$n]; $f[$n] = $(if ($x) { $x.Value } else { $null })
    }
    $cc = $null
    $ch = $f['changes']
    if ($null -ne $ch) { $x = $ch.PSObject.Properties['cur:RegularCredits']; if ($x -and $null -ne $x.Value) { $cc = [pscustomobject]@{ 'cur:RegularCredits' = $x.Value } } }
    $orphan = $false; $cred = ''; $replaced = $false
    foreach ($c in @($f['checks'])) { if ($c -and $c.rule -eq 'orphan') { if ($c.action -eq 'doubt') { $orphan = $true } elseif ($c.action -eq 'replaced') { $replaced = $true } }; if ($c -and $c.rule -eq 'credits') { $cred = [string]$c.text } }
    $inv = $f['invasion']; $reward = $null
    if ($null -ne $inv) { $x = $inv.PSObject.Properties['reward']; if ($x) { $reward = $x.Value } }
    $still = [bool]($p['confidence'] -and ($f['loadout'] -or $f['loadoutLookedBack']) -and -not ($inv -and -not $reward))
    return [pscustomobject]@{ startedAt = $f['startedAt']; outcomeAt = $f['outcomeAt']; endedAt = $f['endedAt']
        confidence = $f['confidence']; snapshots = $f['snapshots']; outcome = $f['outcome']; creditsReward = $f['creditsReward']
        changes = $cc; loadout = $true; checks = @(); sessionStartedAt = $f['sessionStartedAt']; missionType = $f['missionType']
        pantheonOrphan = $orphan; pantheonReplaced = $replaced; pantheonCredits = $cred; pantheonStill = $still }
}

function Test-PantheonLedgerRowStill {
    # Whether a stand-in may stand in now: the attribution's filter (Set-PantheonMissionAttribution) does not let it in.
    param($Row, [long]$NowMs)
    if (-not $Row.pantheonStill) { return $false }
    $st = [long]$Row.startedAt
    if ($st -ge ($NowMs - $script:AttributeRecentMs)) { return $false }
    if ($Row.confidence -eq 'no-snapshot' -and $st -ge ($NowMs - 30 * 86400000)) { return $false }
    return $true
}

function Set-PantheonLedgerRows {
    # After a working-out: each row's line, its stand-in and its session record, for the next one.
    # A row made the whole way may stand in next time only when it came out as the line read for it (what that
    # working-out laid on it is what the line held) and the attribution had already let it go: then the same line,
    # the same record and the same checks make it come out the same again.
    param([string]$Path, $ById, $Objs, $StandIns, $RecOf, $ReadLine, [long]$NowMs, $Kept, [string]$Mark = '', $Lines = $null)
    try {
        $idOf = [System.Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        $rows = [System.Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
        $rec = [System.Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
        foreach ($id in @($ById.Keys)) {
            $line = [string]$ById[$id]
            if ($idOf.ContainsKey($line)) { $rows.Remove($idOf[$line]); continue }   # two rows of the same line: neither is left as it was
            $si = $null
            if ($StandIns.ContainsKey($id)) { $si = $Kept.rows[$id] }
            elseif ($ReadLine.ContainsKey($id) -and $line -ceq [string]$ReadLine[$id]) {
                # first the attribution's filter on the row as it is (the same test the stand-in gets below)
                $o = $Objs[$id]; $st = $o.PSObject.Properties['startedAt']; $cf = $o.PSObject.Properties['confidence']
                if (-not $cf -or -not $st -or [long]$st.Value -ge ($NowMs - $script:AttributeRecentMs)) { continue }
                $si = New-PantheonLedgerRowStandIn -Mission $o
                if (-not (Test-PantheonLedgerRowStill -Row $si -NowMs $NowMs)) { $si = $null }
            }
            if ($null -eq $si) { continue }
            $idOf[$line] = $id; $rows[$id] = $si
            $rec[$id] = $(if ($RecOf.ContainsKey($id)) { [string]$RecOf[$id] } else { '' })   # '': made from no record
        }
        if ($script:EeLedgerRows.Count -ge 8 -and -not $script:EeLedgerRows.ContainsKey($Path)) { $script:EeLedgerRows.Clear() }
        $script:EeLedgerRows[$Path] = @{ idOf = $idOf; rows = $rows; rec = $rec; mark = $Mark; lines = $Lines }
    } catch { $script:EeLedgerRows.Remove($Path) }
}

function Update-PantheonMissionLedger {
    # Writes every account's missions from its EE.log sessions into its ledger (adding new ones, replacing ones
    # that changed). Returns how many missions the ledgers hold in all.
    # (2026-12-15) An account that a call in this process worked out without writing is not worked out again while
    # everything that went by is the same (see "The ledger's kept answer" above). -Whole: the old way, every account
    # worked out, nothing kept and nothing kept used. The lines marked "kept answer" below only tell or ask; the
    # working-out itself is the same statements either way.
    param($Settings, [switch]$Whole)
    $total = 0
    $invasions = $null   # the world state's invasions, read once when an invasion mission needs its reward
    $script:EeLedgerLast = $null
    # (after 0.1.89, D) where the session digests are kept on disk (Read-PantheonEeDigestFile), and tidied
    $script:EeDigestDir = $(if ($Settings -and $Settings.DataRoot) { Join-Path (Join-Path ([string]$Settings.DataRoot) 'cache') 'ledger-digests' } else { $null })
    $call = $null; $toldAccounts = $null   # kept answer
    if (-not $Whole) { $call = New-PantheonLedgerCall; if ($call) { $toldAccounts = $call.accounts } }
    foreach ($acc in @(Get-PantheonAccounts -Settings $Settings -Told $toldAccounts)) {
        $key = [string]$acc.key
        if ($key -notmatch '^[0-9a-f]{64}$') { continue }
        $told = $null; $judging = $null; $waiting = $null
        if ($call) {
            # kept answer: nothing to write for this account, or lists that are told what the working-out goes by
            $same = Get-PantheonLedgerKept -Settings $Settings -Key $key -Call $call
            if ($null -ne $same -and -not $call.compare) { $total += $same; [void]$call.did.Add('kept'); continue }
            $call.expect = $same
            $told = @{ sessions = ([System.Collections.ArrayList]::new()); profile = ([System.Collections.ArrayList]::new()); accounts = ([System.Collections.ArrayList]::new()) }
            $judging = @{ timeline = ([System.Collections.ArrayList]::new()); boosters = ([System.Collections.ArrayList]::new()) }
            $waiting = [System.Collections.ArrayList]::new()
            $call.errors = Get-PantheonEeErrorMark
        }
        # (2026-12-18) Each session as its digest (Get-PantheonEeSessionDigest): its missions' records as JSON, made once
        # for a file's bytes, instead of the session taken apart and each record made again at every working-out.
        $sessions = @(Get-PantheonEeSessionsForAccount -Settings $Settings -Key $key -Limit 50 -Told $told -Digests)
        if ($sessions.Count -eq 0) { if ($call) { Set-PantheonLedgerKept -Call $call -Settings $Settings -Key $key -Told $told -None }; continue }
        $path = Get-PantheonMissionLedgerPath -Settings $Settings -Key $key
        # (2026-12-18, the session-records rework) Rows left as they were (see "Rows left as they were" above): the first
        # try takes them as stand-ins; when one of them does not come out as it did, the account is worked out again
        # the whole way, the second try.
        $rowsKept = $null
        if (-not $Whole) { $rowsKept = $script:EeLedgerRows[$path] }
        $boostedHere = $false
        # the test suite (its table, see New-PantheonLedgerCall): a working-out with rows left as they were is done the
        # whole way too, and the two must come out the same to the letter (not when a check sets `ledgerSkip`)
        $rowsCheck = [AppDomain]::CurrentDomain.GetData('Pantheon.EeLog.BothWays'); $lightOut = $null
        if ($rowsCheck -and $rowsCheck['ledgerSkip']) { $rowsCheck = $null }
        for ($try = 0; $try -lt 2; $try++) {
        $light = ($try -eq 0 -and $null -ne $rowsKept)
        if ($try -gt 0) {
            if ($null -ne $waiting) { $waiting.Clear() }
            if ($null -ne $judging) { $judging = @{ timeline = ([System.Collections.ArrayList]::new()); boosters = ([System.Collections.ArrayList]::new()) } }
            if ($null -eq $lightOut) { $script:EeLedgerRowsStats.again++ }
        }
        $byId = [ordered]@{}
        # Every mission as an object: what was stored, with this read's EE.log fields laid over it (a mission's
        # attribution is kept until it is worked out again below).
        # (2026-12-18) A stored line is taken apart once (it was taken apart twice: for its id, then again).
        $objs = [ordered]@{}
        $standIns = @{}; $recOf = @{}; $readLine = @{}; $redo = $false
        $nowRows = Get-PantheonLedgerNow
        $ledgerTold = @{}   # kept answer: the mark of the bytes the lines were read from
        $ledgerRead = Read-PantheonMissionLedgerLines -Path $path -Told $ledgerTold -Known $rowsKept   # (2026-12-15) $null: no ledger yet; throws when it is there and cannot be read
        if ($null -ne $ledgerRead) {
            foreach ($line in $ledgerRead) {
                if (-not $line.Trim()) { continue }
                $kid = $null; $si = $null
                if ($light -and $rowsKept.idOf.TryGetValue($line, [ref]$kid) -and $rowsKept.rows.TryGetValue($kid, [ref]$si) -and
                    (Test-PantheonLedgerRowStill -Row $si -NowMs $nowRows)) {
                    $byId[$kid] = $line; $objs[$kid] = $si; $standIns[$kid] = $line; $readLine[$kid] = $line
                    continue
                }
                try { $o = ConvertFrom-Json -InputObject $line; $byId[[string]$o.id] = $line; $objs[[string]$o.id] = $o; $standIns.Remove([string]$o.id); $readLine[[string]$o.id] = $line } catch { }
            }
        }
        $changed = $false
        foreach ($s in $sessions) {
            foreach ($rec in @($s.records)) {
                $recOf[$rec.id] = $rec.json
                if ($standIns.ContainsKey($rec.id)) {
                    # a row left as it was: its session's record is the one it was made from
                    if ([string]$rowsKept.rec[$rec.id] -ne '' -and $rowsKept.rec[$rec.id] -ceq $rec.json) { continue }
                    $objs[$rec.id] = ConvertFrom-Json -InputObject $standIns[$rec.id]; $standIns.Remove($rec.id)
                }
                $fresh = ConvertFrom-Json -InputObject $rec.json
                if ($objs.Contains($rec.id)) {
                    Copy-PantheonMissionKept -From $objs[$rec.id] -To $fresh
                    $oldReward = Get-PantheonEeField (Get-PantheonEeField $objs[$rec.id] 'invasion') 'reward'
                    if ($oldReward -and $fresh.invasion) { $fresh.invasion | Add-Member -NotePropertyName reward -NotePropertyValue $oldReward -Force }
                }
                if ($fresh.invasion -and -not $fresh.invasion.reward) {
                    if ($null -eq $invasions) { $invasions = Get-PantheonEeInvasionRewards -Path (Join-Path (Join-Path $Settings.DataRoot 'cache') 'worldstate.json') }
                    Set-PantheonMissionInvasionReward -Mission $fresh -Invasions $invasions -NowMs $nowRows
                    # kept answer: which invasion and side the world state was asked for
                    if ($null -ne $waiting) { [void]$waiting.Add(@([string](Get-PantheonEeField $fresh.invasion 'id'), [string](Get-PantheonEeField $fresh.invasion 'side'))) }
                }
                $objs[$rec.id] = $fresh
            }
        }
        # a row left as it was that no session record was laid over now: it was made from none either
        # ('' for none: a dictionary of strings keeps $null as '')
        foreach ($kid in @($standIns.Keys)) { if (-not $recOf.ContainsKey($kid) -and [string]$rowsKept.rec[$kid] -ne '') { $objs[$kid] = ConvertFrom-Json -InputObject $standIns[$kid]; $standIns.Remove($kid) } }
        # Layer 4: a stored mission its own (kept) session no longer lists is kept, and flagged until a read
        # finds it again (a parser fix, read again from the extract, brings it back and clears the flag).
        # (2026-12-15) One kind of row is let go instead, the only one the ledger ever drops (the owner: "Yes,
        # remove them"): a drive on the Ringway (MT_HIGHWAY) that its session, read again, no longer lists and that
        # begins exactly where a stay in a hub begins in that session. Up to parser 20 a hub's stay took a drive's
        # type and was kept as a mission; such a row was never a mission, and the stay is still in its session as
        # what it is. A drive's row that begins anywhere else, a row of any other type and a row whose session is
        # no longer kept are treated as before.
        $inSession = @{}; $hubStarts = @{}
        foreach ($s in $sessions) {
            # (2026-12-18) both lists from the session's digest, made with these same statements
            $inSession[$s.start] = @($s.ids)
            $hubStarts[$s.start] = @($s.hubStarts)
        }
        # (2026-12-26) Such a row that is part of a mission the session does list (or holds one) is kept too, marked
        # 'replaced' instead of a doubt: no count has it (Test-PantheonMissionReplaced; the page: engine/play.js, apart).
        $replaced = @{}
        foreach ($id in @($objs.Keys)) {
            $o = $objs[$id]; $sk = [string](Get-PantheonEeField $o 'sessionStartedAt')
            $lone = [bool]($sk -and $inSession.ContainsKey($sk) -and $inSession[$sk] -notcontains $id)
            $isPart = $lone -and (Test-PantheonMissionReplaced -Row $o -Listed @(foreach ($lid in $inSession[$sk]) { if ($objs.Contains($lid)) { $objs[$lid] } }))
            # one whose session is no longer kept stays marked as it was
            if (-not $lone -and $sk -and -not $inSession.ContainsKey($sk)) { $isPart = $(if ($standIns.ContainsKey($id)) { [bool]$o.pantheonReplaced } else { [bool]@(foreach ($c in @(Get-PantheonEeField $o 'checks')) { if ($c -and $c.rule -eq 'orphan' -and $c.action -eq 'replaced') { $c } }).Count }) }
            if ($isPart) { $replaced[$id] = $true }
            if ($standIns.ContainsKey($id)) {
                # a row left as it was is flagged as it was (its session's lists are what they were for it), and never let go
                if (($lone -and -not $isPart) -ne [bool]$o.pantheonOrphan -or [bool]$isPart -ne [bool]$o.pantheonReplaced -or ($lone -and [string]$o.missionType -eq 'MT_HIGHWAY' -and $hubStarts[$sk] -contains [string]$o.startedAt)) { $redo = $true; break }
                continue
            }
            if ($lone) {
                if ([string](Get-PantheonEeField $o 'missionType') -eq 'MT_HIGHWAY' -and $hubStarts[$sk] -contains [string](Get-PantheonEeField $o 'startedAt')) {
                    $objs.Remove($id); if ($byId.Contains($id)) { $byId.Remove($id); $changed = $true }
                    continue
                }
                if ($isPart) { Set-PantheonMissionCheck -Mission $o -Rule 'credits'; Set-PantheonMissionCheck -Mission $o -Rule 'orphan' -Action 'replaced' -Text 'Its play session, read again, has this time in another mission''s record; kept, and not counted.' }
                else { Set-PantheonMissionCheck -Mission $o -Rule 'orphan' -Action 'doubt' -Text 'Its play session, read again, no longer shows this mission; kept as it was first read.' }
            }
            elseif (-not $isPart) { Set-PantheonMissionCheck -Mission $o -Rule 'orphan' }
        }
        if ($redo) { continue }
        # (s57) Event boosters and the ones entered by hand into the booster log, before the missions are judged.
        # (2026-12-15) Not a second time in one call: the kept answer's asking has run it when it got that far.
        if (-not ($call -and $call.boosted.ContainsKey($key)) -and -not $boostedHere) { $boostedHere = $true; try { [void](Add-PantheonBoosterSpans -Settings $Settings -Key $key -New @(Get-PantheonOtherBoosterSpans -Settings $Settings)) } catch { Add-PantheonFault -Step 'EE.log: the boosters' -Err $_ } }
        foreach ($kid in @($standIns.Keys)) { $objs[$kid].checks = @() }
        # (2026-12-26) a replaced row is judged no more, and no window counts it
        $judgedRows = @(if ($replaced.Count) { foreach ($id in @($objs.Keys)) { if (-not $replaced.ContainsKey($id)) { $objs[$id] } } } else { $objs.Values })
        Set-PantheonMissionAttribution -Settings $Settings -Key $key -Missions $judgedRows -Kept $judging -NowMs $nowRows
        Test-PantheonMissionCredits -Missions $judgedRows
        # each row left as it was: nothing laid on it, and its credits check as it was
        foreach ($kid in @($standIns.Keys)) {
            $si = $objs[$kid]
            $cr = ''; foreach ($c in @($si.checks)) { if ($c.rule -eq 'credits') { $cr = [string]$c.text } }
            if (@($si.PSObject.Properties).Count -ne $script:EeLedgerRowFields -or $cr -cne [string]$si.pantheonCredits) { $redo = $true; break }
        }
        if ($redo) { continue }
        foreach ($id in @($objs.Keys)) {
            if ($standIns.ContainsKey($id)) { continue }   # its stored line, as it was
            $json = $objs[$id] | ConvertTo-Json -Depth 8 -Compress
            if (-not $byId.Contains($id) -or $byId[$id] -ne $json) { $byId[$id] = $json; $changed = $true }
        }
        if ($light -and $rowsCheck -and $standIns.Count -gt 0) {
            $lightOut = [string]$changed + '|' + (@(foreach ($id in @($byId.Keys)) { [string]$id + '=' + [string]$byId[$id] }) -join "`n")
            continue
        }
        if ($null -ne $lightOut) {
            $wholeOut = [string]$changed + '|' + (@(foreach ($id in @($byId.Keys)) { [string]$id + '=' + [string]$byId[$id] }) -join "`n")
            [System.Threading.Monitor]::Enter($rowsCheck)
            try {
                $rowsCheck['ledgerRowsCompared'] = [int]$rowsCheck['ledgerRowsCompared'] + 1
                if ($lightOut -cne $wholeOut) { [void]$rowsCheck['different'].Add('the mission ledger: rows left as they were did not come out as the whole way made them') }
            } finally { [System.Threading.Monitor]::Exit($rowsCheck) }
        }
        break
        }
        $script:EeLedgerRowsStats.left += $standIns.Count; $script:EeLedgerRowsStats.made += ($byId.Count - $standIns.Count)
        # kept answer: a record of what this working-out went by, when it wrote nothing
        if ($call) { Set-PantheonLedgerKept -Call $call -Settings $Settings -Key $key -Told $told -Judging $judging -LedgerMark ([string]$ledgerTold['mark']) -Changed $changed -Count $byId.Count -Waiting $waiting }
        if ($changed) {
            # (2026-12-18) Each line by the start of the mission it was just written from (it was taken apart again for it):
            # every line is that object as JSON, or the stored line it matched.
            $lines = @(@($byId.Keys | ForEach-Object { [pscustomobject]@{ mission = $objs[$_]; line = $byId[$_] } }) | Sort-Object { [long]$_.mission.startedAt } | ForEach-Object { $_.line })
            # (2026-12-15) in one step; throws, the ledger as it was, when that cannot be done
            Save-PantheonMissionLedgerText -Path $path -Lines $lines -Told $ledgerTold
            $ledgerRead = [string[]]$lines
            # (after 0.1.89, K) what the next working-out goes by, so that it meets the kept answer
            if ($call) { Set-PantheonLedgerKeptAfterWrite -Call $call -Settings $Settings -Key $key -Told $told -Judging $judging -Lines $ledgerRead -LedgerMark ([string]$ledgerTold['mark']) -Missions $judgedRows -NowMs $nowRows -Waiting $waiting }
        }
        # what the next working-out may leave as it was (never with -Whole)
        if (-not $Whole) { Set-PantheonLedgerRows -Path $path -ById $byId -Objs $objs -StandIns $standIns -RecOf $recOf -ReadLine $readLine -NowMs $nowRows -Kept $rowsKept -Mark ([string]$ledgerTold['mark']) -Lines $ledgerRead }
        $total += $byId.Count
    }
    if ($call) { Save-PantheonLedgerCall -Call $call }   # kept answer
    [void](Limit-PantheonEeDigestFiles)
    return $total
}

Export-ModuleMember -Function Get-PantheonEeCacheCounts, Update-PantheonMissionRowsAhead, Get-PantheonMissionsBody, Update-PantheonEeLineKindsNow, Clear-PantheonEeSessionFilesIdle, Resolve-PantheonEeAccountKey, Update-PantheonEeSessionIndex, Update-PantheonEeSessionAccounts, Get-PantheonEeSessionFileList, Read-PantheonEeIndex, ConvertTo-PantheonEePlainName, ConvertTo-PantheonEeAnswerJson, ConvertTo-PantheonEeAnswerBody, Get-PantheonEeAnswerKeptParts, Get-PantheonEeSessionLight, Get-PantheonEePlacesJson, Get-PantheonMissionsJson, Get-PantheonEeKnownWords, Read-PantheonEeSessionFile, Read-PantheonEeLogTextKept, Get-PantheonEeLogReadStats, Get-PantheonEeReach, Get-PantheonFileStamp, Get-PantheonEeSessionsStamp, Get-PantheonMissionsStamp, ConvertFrom-PantheonEeTrades, ConvertFrom-PantheonEePurchases, Get-PantheonMissionBoosts, Get-PantheonOtherBoosterSpans, ConvertFrom-PantheonEeLog, Update-PantheonEeLogRead, Get-PantheonEeSessions, Get-PantheonEeSessionsForAccount, Get-PantheonEeLogPath, Get-PantheonAccountDisplayName, Get-PantheonMissionUsage, Get-PantheonMissions, Update-PantheonMissionLedger, Set-PantheonMissionAttribution, Get-PantheonSnapshotTimeline, Get-PantheonEeInvasionRewards, Set-PantheonMissionInvasionReward, Get-PantheonEeEvidence, Update-PantheonEeReread, Repair-PantheonEeActivities, Test-PantheonMissionCredits, Get-PantheonEePlaceFamily, Set-PantheonMissionCheck, Get-PantheonEeField
