# Pantheon: index of data sources

Every place Pantheon gets Warframe information from, which part reads it, what it gives and how the sources are joined. The page **Hermes** shows the same list with each source's live state. Written 2026-11-23; keep it current when a source is added.

## Ground rules

- **Never touch the game.** No clicks, keys, hooks or memory reading. Screenshots are allowed.
- **The page never goes online.** Only the helper fetches: from Digital Extremes' public servers, and for Huginn's back-fill from the Internet Archive's Wayback Machine (archived copies of DE's own forum posts). Wiki content is shipped as snapshots that a developer refreshes; Pantheon never contacts the wiki while it runs.
- **Nothing of the player's leaves the PC.**
- **Everything joins on game ids** (DE's `uniqueName`, such as `/Lotus/Weapons/Tenno/Rifle/Rifle`). A source without ids is joined by name once, at build time or in one named place, and that place is listed below.
- **DE's game data decides what is in the game** (owner, 2026-11-23). Other sources add detail to things it lists. A wiki entry is *in the game* when its game id is in DE's data (or it is played as bodies that are), *part of something in the game* when it is not but belongs to a released thing (Sevagoth's Shadow; an ability of a released frame), and *not confirmed in the game* when it is tied to nothing there and DE's own update or hotfix notes (kept by Huginn) do not name it as released ("New Warframe: Narin", "Citrine Prime Access"; announcements, Workshops and plain mentions do not count; the notes confirm what the game data on this PC does not have yet); those are never shown as real things. Kinds DE's data does not list (Operator and Drifter, Railjack, K-Drives) are not judged. The wiki's own marks are hints only (`_wiki`: `hidden` from `_IgnoreEntry`, `tba`, `placeholder`): `_IgnoreEntry` marks unreleased entries such as Brysko but also the parts of released frames, and "TBA" on an enemy usually means only that its date is unknown. Written by the shared reader in `tools/data/update_wiki_tables.py` (`release_hints`, `link_frame_parts`), decided by `app/js/engine/release.js` (`PantheonRelease`); Mímir's data review lists what is not confirmed and why.

## At a glance

| # | Source | Kind | Read by | Gives |
|---|---|---|---|---|
| 1 | DE public export | web, by the helper | `helper/Pantheon.Data.psm1` | items, mods, arcanes, recipes, quests, star chart nodes |
| 2 | Drop tables, community list | web, by the helper | `Pantheon.Data.psm1`, `app/js/engine/drops.js` | where things drop and how often |
| 3 | Drop tables, DE's own page | web, by the helper | `Pantheon.Data.psm1`, `app/js/engine/audit.js` | the same, from DE; checks source 2 |
| 4 | DE world state | web, by the helper | `helper/Pantheon.Helper.psm1`, `helper/Pantheon.Kairos.psm1` | game build, Baro's visit and stock, and what Kairos shows (see section 4) |
| 5 | WARFRAME Wiki data modules | snapshot in the repo | `tools/data/update_wiki_tables.py` | enemies, damage types, weapon attacks and slots, Market prices, dojo research, abilities (numbers per rank from each ability's page) |
| 6 | Wiki shop pages, via Syndicates & Vendors | snapshot in the repo | `tools/data/update_vendor_table.py` | what shops sell, price, currency, rank |
| 7 | The player's account | local | `helper/Pantheon.Account.psm1`, `Pantheon.Profile.psm1`, `Pantheon.Merge.psm1` | inventory, ranks, standing, mastery, quests, nodes |
| 8 | The game's log (EE.log) | local, optional | `helper/Pantheon.EeLog.psm1` | missions played, rewards, gear used |
| 9 | Labelled pictures | local | `trainer/`, `helper/Pantheon.Arsenal.psm1` | numbers read from screenshots |
| 10 | DE's news: forum feeds, in-game news, Wayback Machine copies | web, by the helper | `helper/Pantheon.News.psm1` | patch notes, Developer Workshops, announcements, in-game news (Huginn) |
| 11 | browse.wf (a community site, open source, MIT) | web, by the helper; one list in the repo | `helper/Pantheon.Schedules.psm1`, `Pantheon.Invigorations.psm1`, `Pantheon.Oracle.psm1`, `app/js/engine/world-tabs.js` | arbitration and Steel Path incursion schedules; opt-in: next invigorations, invasion mission types, bounties; the arbitration tier list |
| 12 | warframe.market (a community trading site) | web, by the helper | `helper/Pantheon.Market.psm1` | what players paid for a tradeable item over the last week (Seshat's Selling tab) |
| 13 | Ad and tracker filter lists (EasyList, EasyPrivacy, uBlock Origin's Unbreak, Peter Lowe's list) | web, by the helper, to each PC; never in the repo | `helper/Pantheon.SiteBrowser.psm1`, `helper/PantheonAdFilter.cs` | what Iris, the site browser, blocks and hides (see section 13) |

## 1. DE public export

- Downloaded by the helper from DE's content servers into the data folder, one folder per game build, with checks. Mimir shows each file and runs the update.
- Files used: `ExportWarframes`, `ExportWeapons`, `ExportSentinels`, `ExportUpgrades` (mods), `ExportRelicArcane`, `ExportRecipes`, `ExportResources`, `ExportGear`, `ExportKeys` (quests), `ExportRegions` (star chart), `ExportSortieRewards`; and, where the update works without them, `ExportNightwave` (the season's acts), `ExportCustoms` and `ExportDrones` (names of skins, helmets and extractors), `ExportFlavour` (names of glyphs, palettes, UI backgrounds and other cosmetics) and `ExportFusionBundles` (each Endo stack's Endo value).
- The page builds one catalogue from them (`app/js/engine/gamedata.js`); `catalogueById` maps a game id to its row.
- Colour palettes (Hephaestus's Look panel, `PantheonLooks.palettes`): `ExportFlavour`'s `hexColours` lists (`[{ value: '0x00RRGGBB' }]`), the colours of 74 palettes in the build read 2026-12-19, tag [V]. Each is listed row by row; the 90-colour palettes are 5 colours wide (checked that day against the grids on https://wiki.warframe.com/w/Color_Palettes, CC BY-NC-SA 3.0, used only to confirm the layout, nothing copied). The Operator skin tones (108, 55 and 40 colours) have no confirmed width, so their colours are named by position. Which palettes the player owns: the inventory's `FlavourItems` (source 7).
- What it does not carry, and where Pantheon gets it instead: Market prices and dojo research (source 5), shop wares (source 6), a weapon's slot polarities and punch through (source 5), which attack a damage type belongs to (source 5), drop locations (sources 2 and 3).

## 2 and 3. Drop tables

- `dropIndex` holds every item name with its sources (`PantheonDrops.buildDropIndex(copy, de)`). DE's own page (`DeDrops`) is used where it is downloaded (2026-12-27): the community list (`Drops`) leaves out the Fornax bounties (`tauRewards`), relics from enemies and some enemies' items, and folds two missions of one node into one. The community list stands in when DE's page isn't there, and is the only one with syndicate offerings. **Joined by name** (`PantheonDrops.norm`), because drop tables have no ids. Names that match nothing are listed in Mimir's data review.
- DE's own page is also what rewards are audited against (Lachesis).
- The helper's alerts (`app/js/engine/watch.js`) still read the community list alone.
- Known oddity: the community list files syndicate offerings as "drops", so a thing a syndicate sells can show under both "Sold by" and "Drops" in Ganesha.

## 4. DE world state

- Fetched by the helper, cached in `cache/worldstate.json` for up to 20 minutes.
- Used: `BuildLabel` (is the game data older than the game), `VoidTraders` (route `/api/traders`: Baro's arrival, leaving and the ids he brought).
- Used by Kairos through `/api/world` (`Get-PantheonWorldView`, a checked view): `Sorties`, `LiteSorties` (Archon Hunt), `EndlessXpSchedule` (The Circuit's choices), `VoidTraders`, `PrimeVaultTraders` (Varzia's offers by game id; her relics are matched by the game data's `relicRewards`), `DailyDeals` (Darvo), `GlobalUpgrades` (boosters), `SeasonInfo` (Nightwave), `KnownCalendarSeasons`, `Invasions` and `Alerts` (rewards by game id), `ActiveMissions` (fissures counted by tier), and the `CetusSyndicate` and `ZarimanSyndicate` entries of `SyndicateMissions` (their expiries are the end of a night, for the Plains and Cambion Drift clocks, and the Zariman changing hands). Joined to goals by game id (`/Lotus/StoreItems/` and `/Lotus/` forms treated as one); The Circuit's choices are short names, joined by name.
- Kairos's other two sources are not data files but things read once and written into the code (`app/js/engine/kairos.js`, 2026-11-23): the list of what resets daily and weekly (the wiki's Reset page, CC BY-NC-SA) and the clocks' starting points and lengths (the WFCD open-source world-state parser). Re-read both when the game adds weekly content or a clock looks wrong.
- Not used yet: what Varzia's packs contain beyond their own ids, events (`Goals`), news, Arbitrations, Conquests (`Conquests`), Descents.

## 5. WARFRAME Wiki data modules (`app/data/wiki/`)

Converted from the wiki's Lua data modules by `tools/data/update_wiki_tables.py`; `sources.json` records each module's URL, read date and checksum. Licence CC BY-NC-SA 3.0.

| File | Module | Joined by | Used by |
|---|---|---|---|
| `../world-maps.json` (by hand, 2026-12-28) | the interactive maps `Map:Plains_of_Eidolon`, `Map:Orb_Vallis`, `Map:Cambion_Drift`, `Map:Duviri`: places and names; the shapes are traced and simplified from their pictures | the mission's level, else its name | Lachesis' mission maps (app/js/engine/world-map.js), the helper's saving of a mission's trail |
| `damage-types.json` | `Module:DamageTypes/data` | health class name | Hephaestus, Mimir |
| `enemies.json` | `Module:Enemies/data/<faction>` | enemy name | Hephaestus targets, Mimir |
| `weapon-attacks.json` | `Module:Weapons/data/*` | game id (`InternalName`) | Hephaestus |
| `weapon-melee.json` (`--melee`, s53) | `Module:Weapons/data/melee, archwing, companion` | game id | the weapon maths: heavy, slide and slam damage, reach, combo time, wind-up, class |
| `weapon-rates.json` (`--rates`, s53) | `Module:Weapons/data/primary, secondary, archwing` | game id | the weapon maths: a charged shot's charge time, rounds used a shot; a burst's count and delay (kept, not used) |
| `finishers.json` (by hand, s53) | the page `Finisher`, its three tables (page revision 2026-09-23) | the wiki's weapon class; three weapons by name | the weapon maths: finisher damage |
| `weapon-slots.json` (`--slots`) | `Module:Weapons/data/*` | game id | Hephaestus |
| `weapon-traits.json` (s57) | the game's Arsenal (Unique Trait text, read by hand on the upgrade screen) and the weapon pages' notes for weapons not read there | game id | Hephaestus: the Unique Trait box over the mod slots; a weapon read in the game with no trait has no entry |
| `weapon-extras.json` (`--extras`) | `Module:Weapons/data/primary, secondary, melee` | game id | Omoikane build planner (Incarnon charges, melee form length, spread, class) |
| `modular.json` (`--modular`) | `Module:Modular/data` | part name | Kitgun and Zaw numbers from their parts (app/js/engine/modular.js), worked out as the wiki's Module:Modular does |
| `stances.json` (`--stances`) | `Module:Stances/data` | stance name | Omoikane build planner (stance combos) |
| `market.json` (`--market`) | `Module:Blueprints/data` | **name** of what the blueprint builds | Ganesha |
| `research.json` (`--research`) | `Module:Research/data`; Dagath's Hollow, which the module lacks, from warframe-public-export-plus (`ExportDojoRecipes.json`, 0.6.15) | **name** of the thing researched | Ganesha |
| `nightwave-acts.json` (`update_nightwave_acts.py`) | the wiki's Nightwave/Acts page (icons); names, tasks, targets and standing from warframe-public-export-plus (`ExportNightwave.json`, `dict.en.json`), older acts from WFCD's `languages.json` | the last part of the act's game id | Kairos, when DE's index has no `ExportNightwave`; the live feed |
| `abilities.json` (`--abilities`) | `Module:Ability/data`, `Module:Warframes/data`, each ability's page (`AbilityU10.3`) | game id (`InternalName`), then name | Mimir (a frame's abilities), the ability engine |

`corrections.json` holds sourced fixes applied on top.

### Is it still what the game says?

`tools/data/check_game_data.py` (developer only; no release holds it) compares these tables with the game's own files and names what is new since a person last looked: weapon, melee, Railjack and companion stats, ability costs, the Operator's arcanes, Kitgun and Zaw parts, the Helminth, standing, shops, what can be traded, Market prices, research, enemies, quests, places, Nightwave and the 1999 calendar. It also lists what a game update added.

- The game's files come from **warframe-public-export-plus** (MIT, by the makers of browse.wf), a package made from the game after each update, from `registry.npmjs.org` with its SHA-512 checked. Digital Extremes' own public export has a part of it only. Both leave out how strong a faction is against a damage type, the names of bounty stages and how long the open worlds' days last, so those are not compared.
- `tools/data/game-data-known.json` holds the differences somebody has looked at and left. Many are the wiki's word against a placeholder in the game's files (exalted weapons, thrown weapons' heavy attacks, archwing melee reach).
- `tools/data/game-fixes.json` holds the values the game's files prove wrong in a table, each with its reason. After a table is read afresh, `check_game_data.py --fix` puts them in again, and says so when the wiki has changed the value itself.
- GitHub runs the comparison every Thursday (`.github/workflows/game-data.yml`). The run fails when something new differs, and its summary names it.

## 6. Shop wares (`app/data/wiki/vendors.json`)

- Made by `tools/data/update_vendor_table.py` from Pantheon's own shop table, `app/data/wiki/shops.json`, so the two cannot drift apart (until 2026-12-27 it came from the owner's Syndicates & Vendors tool and was a month behind). Run it after every change to `shops.json`; `--check` says whether it is up to date, and the cloud tests ask. Pantheon keeps only linked wares and only shop, vendor, price, currency, rank, rotation kind and note.
- Joined by game id, with store-item ids folded to the plain form (`vendorKey` in `app/js/engine/goals.js`). A blueprint ware is also found by what it builds.
- The Tradeable mark in `shops.json` (`trade`) follows the game's own flags where it has one (mods, arcanes, weapons, cosmetics), by way of `game-fixes.json`.

## 7. The player's account

- Several sources feed one account, each value with where it came from: AlecaFrame's saved file (the full inventory, optional), DE's public profile (public fields), a file the player imports. See `docs/planning/17-account-sources.md` for the sources and how one is chosen per value.
- DE's public profile (`getProfileViewingData.php`) is read by Muninn's profile button and, with the DE check on (setting `deCheck`), by the helper by itself (`Update-PantheonDeWatch`, `helper/Pantheon.DeCheck.psm1`): every two hours after the game was played on this PC, or at the player's interval (`deCheckMinutes`, 90 to 1440 minutes, 120 at first). Played means the EE.log's time of writing (looked at once a minute, never its text unless EE.log reading is on) or, with EE.log reading on, the newest kept session's start or last line after the last read; with no log file found and EE.log reading off, the interval alone decides. `Pantheon.Profile.psm1`'s limits hold either way (one lookup an hour per account, 2 minutes between any two, 6 hours' pause after a 403 or 429). The page's comparison is kept one report a day (`accounts/<key>/de-checks/<day>.json`, a later read that day replacing it, 60 days kept).
- The helper stores a trimmed copy (an allow-list of fields; mail, clan and settings are dropped) and a history of changes. Since 2026-11-25 the list includes `CrewShips` and `CrewShipWeaponSkins`: the Railjack's fitted parts and the repaired parts' rolls, for the reactor's battle stats (`PantheonAccount.railjack`). Since 2026-12-19 it also keeps `CrewShipHarnesses`, the Plexus, trimmed to its game id and each config's fitted mod ids (the configs' names are dropped), so Hephaestus's Railjack tab starts from the Plexus the account has.
- The page turns it into `account` (`app/js/engine/account.js`): `summary` (mastery rank, credits, standing, focus, intrinsics, Helminth), `arsenal` (owned gear with ranks and builds), `resources`, `blueprints`, `mods`, `rivens`, and `progress` (mastery XP per item, quests, star chart nodes, what the Foundry is building).
- Rules learned in the Syndicates & Vendors tool that apply here too: a mission save is wrapped and has to be unwrapped; an empty save is never trusted; a thing mastered and sold stays mastered.

**Which time means what** (2026-12-19; the one place these are defined, `helper/Pantheon.Account.psm1` and `Pantheon.Merge.psm1` follow it):

| Field | Where | Means |
|---|---|---|
| `sourceTime` | `meta.json`, each `history/<ms>.json`, `infusions.json`, `feedings.json` | When the data was made: the game's own sync time (`LastInventorySync`) when the inventory carries it, else the file's time, else the import's time. The same value in the meta and in the history record of one import |
| `fileTime` | `meta.json` | The file's own time (AlecaFrame's file; 0 for a pasted or imported text) |
| `importedAt` | `meta.json`, `accounts.json`; `at` in history | When Pantheon read it. Used only to tell one import from the next, never to choose between sources |
| `fetchedAt` | `source-de-profile.json` | When DE's profile was read; DE answers with the account as it is then, so it is also when that data was made |
| `profileAt` | `meta.json` and `accounts.json` | When DE's profile was last read for this account (the same as `fetchedAt`) |

The merge (`Get-PantheonAccountBaseline`) compares readings by when their data was made: an inventory copy by its `sourceTime` (a meta from before it was kept: `importedAt`), DE's profile by its `fetchedAt`. So an old AlecaFrame file imported today does not beat a newer reading of DE's profile.

**What "mastered" means** (2026-12-19, one rule everywhere): a thing is mastered once its mastery XP reaches the XP of the rank that gives its full mastery: XP a rank squared (1,000 for Warframes, Archwings, Necramechs and companions, 500 for weapons and amps) times the top rank squared. The top rank is the game data's `maxLevelCap` when it gives one (every Kuva, Tenet and Coda weapon and the Paracesis: 40), 40 for Necramechs, else 30. Lugh's rule is the reference: `PantheonProgress.masteryRule` / `arsenalRule` / `isMastered` in `app/js/engine/progress.js`, used by Lugh, by Muninn's count and ring, and by the arsenal's `mastered` (`PantheonAccount`); the helper's copy is `helper/Pantheon.Mastery.psm1`, used by the merge's `masteredCount` for the inventory copy and for DE's profile alike. The XP is the account's `XPInfo`, raised to the gear item's own XP when higher (which carries what EE.log saw since the copy). Hidden things, arena copies and modular parts are not counted; a thing the game data on this PC does not list yet is judged by its path in the helper only. Summary's `count:mastered` stays what it always was, every thing that ever gained XP, and history shows it as "Items levelled".

**What is kept with each account** (2026-12-19, `helper/Pantheon.AccountStores.psm1`): besides the account's own folder above, these stores hold one player's things and are kept per account, so two accounts on one PC never mix and a switch shows the other's.

| Store | Where | Which account |
|---|---|---|
| Relic reward screens read | `<data>\accounts\<key>\relic-reads.jsonl` | Written for the account playing, read for the one chosen. A screen that could not be read is a line without rewards |
| Duviri Cave offers seen | `<data>\accounts\<key>\duviri-seen.jsonl` | Written for the account playing, read for the one chosen |
| Movement trails | `<data>\accounts\<key>\trails\` | Written for the account playing, read for the one chosen |
| Fornax's clues | `<data>\accounts\<key>\fornax-clues.json` | The account playing |
| Ganesha's goals | `<config>\accounts\<key>\goals.json` | The one chosen |
| Hephaestus's Operator, Railjack and Focus benches | `<config>\accounts\<key>\benches.json` | The one chosen |
| Page memory: the Guided path's answers, Focus plans, Foundry and relics marked seen, Athena's times, Hephaestus's loadout, Operator, Railjack and slot polarities | This browser's storage, each name followed by `:<key>` (`app/js/engine/account-storage.js`) | The one chosen; moved once from the old names to the first account the page is told of, each old value copied to `pantheon.backup.<name>` first, and those copies removed at the next start that reads the new names |

"The one chosen" is the account picked in Pantheon (`settings.json`'s `account`; with none, the only account, else the one read last). "The account playing" is told from the logged-in name by the rule EE.log's sessions use (section 8), else the one chosen. Saved builds and loadouts stay shared by every account on the PC. With no account yet, the stores stay in the old place (`<data>\relic-reads.jsonl`, `<config>\goals.json` and so on). **The move**: once, when the helper starts (or at the first write, when the first account came while it ran), each store still in its old place is copied to `<data>\backups\account-stores-<ms>\` (the config folder's in its `config\`) and moved to the chosen account, its `.prev` copy beside it; lines and trails the account already had are kept with the old ones added, and `accounts\stores-moved.json` records that it was done. A store that does not read (JSON, or a line of a .jsonl) is never rewritten: moved as it is when the account has none, else left where it was, and said on the helper's console. A session file that does not read whole is not given its account key either. Reading the sessions writes nothing: the session index is written only by a reading of EE.log and at the helper's start. Until then, readers read the old place.

**The account's event log** (2026-12-19, `helper/Pantheon.Events.psm1`): everything Pantheon learns about an account is also kept as events, one JSON line each, in `<data>\accounts\<key>\events\<yyyy-mm>.jsonl` (the month, UTC, of when the data was made). An event is `{ v, id, at, kind, source, sourceTime, data, aside }` and is never changed once written; the same event read twice (its `id`, from its kind, source and what it is) is written once. The kinds: `import` (an inventory copy, as what changed since the last: the history record, plus the facts the history does not keep), `de-read` (a reading of DE's profile, likewise), `de-stats` (DE's lifetime numbers, one a day), `de-check` (the day's DE check), `ee-mission`, `ee-trade`, `ee-checkpoint`, `ee-purchase` (what EE.log saw), `feeding`, `infusion`, `booster`, `invigoration`. Facts are named as in the summary (`cur:PlayerLevel`, `xp|<item id>`, `standing|<syndicate>`, ...) plus `mxp|<type>` (mastery XP), `node|<tag>` and `tier|<tag>` (star chart), `title|<syndicate>`, `loadout|<slot>`, `stat|<name>`, `descent|<mode>|<week end>`, `sortie|<id>` and `periodic|<tag>`. A part of a store that cannot be read is set aside in the event's `aside` with the reason. The helper brings the log up to date in the background (once a minute, only when a store has changed, reading only what is new since `events\sync.json`'s cursor); a month file is written whole to a part file and moved into place, the last one kept as `.prev`; a line cut short is skipped with a note, a file that cannot be read at all is read from its `.prev`, and a file written by a newer Pantheon is read as far as this one knows and never written.

A damaged log mends itself (2026-12-19, found by a dry run on a copy of real data): `events\sync.json` keeps each month file's size and SHA-256, and each month file has a `.prev` copy from its first write. A month that is no longer as it was written (cut short, changed, gone), or one that holds a line that cannot be read, makes the next sync read every store again from the start; an event already in the log is known by its id and not added twice. A mission ledger with fewer lines than the last sync read is read whole. A ledger mission with no end time is kept with its end worked out from its start and duration (`endEstimated`); one with neither waits, with a note. A sync that finds nothing new leaves `sync.json` as it was.

**The account record** (2026-12-19, `Get-PantheonAccountRecord` in `helper/Pantheon.Merge.psm1`, served at `/api/account/record?key=`, which answers `syncing` while the helper adds what is new to the event log in the background): one value per fact, made by replaying the event log, each as `{ value, source, at, chain, sure, alternatives }`. `sure` is `read` (a source said it), `worked-out` (the copy plus what EE.log saw since, as item XP and platinum after trades) or `estimate` (XP of an item the copy does not have). One rule set chooses, the rules the DE check's fill and the EE.log overlay used apart before:

- the latest inventory copy is the base; DE's profile and what EE.log saw after the copy are laid over it;
- facts that only go up (Mastery Rank, mastery and item XP, star chart nodes and Steel Path, syndicate rank, DE's lifetime numbers, the weekly records): a newer reading that is higher wins; a newer one that is lower never lowers it (kept as `lower`); an older one that is higher is a disagreement (kept as `disagree`, never applied);
- the others (standing, currencies, loadout, counts): the newer reading wins;
- a fact only one source has is filled whatever its age; equally new, the shorter chain wins (the merge's tie rule);
- with `deFill` off, DE's readings stay alternatives (`off`).

The page lays the record's winners over the copy (`PantheonAccount.fromRecord`, `app/js/engine/account.js`) and builds the account from that; the helper's watch list does the same (`Update-PantheonWatchList -RecordJson`), so the phone and the page agree. A record made from an older copy than the one in hand is not used, and before an account's log is first made the answer says `pending`: the copy is then laid as before (`PantheonDeCheck.fill`, then `PantheonAccount.withEeLog`). Muninn names where the Mastery Rank and platinum came from and how old they are, and lists the record's sources. The Foundry alerts read the copy's builds as before: no other source tells of them.

**Play updates progress** (2026-12-19, data convergence step 4): after the copy, each mission EE.log saw won on a node adds one completion to it (`node|<tag>`: the copy's count plus the wins, worked out; a node the copy never had, an estimate), and a won Steel Path mission marks the node's Steel Path (`tier|<tag>`). A bounty's standing total (the last standing line of the job) goes to the syndicate of the open world it was played in (the job id's hub: Solaris United, Ostron, Entrati, Cavia, The Holdfasts, The Hex), only for a syndicate the copy already has, as an estimate (the daily cap and rank limits are not known from the log). Activity standing (`standingXp`) is never used. Mission events keep each bounty's hub from 2026-12-19; earlier ones give no standing.

**DE's lists** (2026-12-19, `Save-PantheonProfileLists` in `helper/Pantheon.Profile.psm1`): the profile's lists per weapon, enemy, ability and scan are kept in `<data>\accounts\<key>\profile-lists.json` (each entry its game path and its numbers only; an entry with no readable path is counted in `aside`; at most 5,000 a list), its last copy as `.prev`, and one packed copy a day as `profile-lists\<day>.json.gz` (the day's later read replacing its earlier one, the newest 120 days kept; `Read-PantheonProfileListsDay` reads one). Mission high scores, races and PvP items stay only in the raw pull.

**The account's timeline** (2026-12-19, data convergence step 5, `helper/Pantheon.Timeline.psm1`, served at `/api/account/timeline?key=&before=&limit=&kinds=`, shown in Janus's Timeline tab): every event of the account's log in plain words, newest first: inventory copies, DE's readings, its lifetime numbers (as the change since the day before), the DE checks, missions (won, failed, left; Steel Path, bounty standing, affinity, time), trades, purchases, Descendia floors, the Helminth's feedings and infusions, boosters, invigorations and mods ranked up. Each entry is `{ at, kind, source, summary, refs }`: `at` is when it happened (the event's `sourceTime`, else when it was seen); a thing it names is a game path in `refs` (node, item, frame, booster), which the page names, never in `summary`. Paged by `before` (the `next` of the page before; 0 at the end), 50 an ask (1-200). Made once for each state of the log and kept in memory.

**Mods ranked up** (2026-12-25, `Update-PantheonRankUpsFromInventory` in `helper/Pantheon.Account.psm1`, worked out for the page by `app/js/engine/rankups.js`, shown in Janus's Mods ranked up tab and as `mod-rank` in the timeline): told by comparing each inventory copy's `Upgrades` (a ranked card: `ItemId`, `ItemType`, `lvl` in `UpgradeFingerprint`) and `RawUpgrades` (unranked stacks) with the copy before, kept in `<data>\accounts\<key>\mod-ranks.json`. A higher `lvl` on the same `ItemId` is a rank-up. A new `ItemId` with a rank is one only when a copy left that mod's unranked stack; else it was traded for or given. The first eight hex digits of a new `ItemId` are the unix second it was made, taken as the moment when it lies between the two copies. Written to `rankups.json` (the newest 3,000): `{ id, item, from, to, at, sourceTime, since, when, early }`. `early` marks a first rank-up found once in the newest 60 history records from before this was kept: its `to` is the rank seen later. The cost is Omoikane's `rankCost` (the wiki's fusion table [S]); arcanes and Tektolyst mods have none. The game's log tells each rank-up as it is confirmed, but never the mod or its rank: a question "Applying this fusion will cost:" with `<FUSION_POINTS>` and `<CREDITS>` lines, then `Dialog::SendResult(4)` for yes (seen in five real rank-ups by 2026-12-25; a no has not been seen). `Add-PantheonLiveFusionLine` (`helper/Pantheon.Live.psm1`) reads it and `helper/Pantheon.Fusions.psm1` keeps `fusions.json` (`{ at, endo, credits }`, the newest 1,000). The page puts the two together by time and by cost: 10 x rarity (1 to 4) x (2^new - 2^old) Endo.

**You** (2026-12-19, data convergence step 6, `app/js/engine/you.js`, drawn at the top of Muninn's overview by `app/js/muninn-you.js`): one summary of the player from the sources above: who (DE's display name, platforms and clan from `source-de-profile.json`; Mastery Rank from the account record, else the copy, else DE), what is owned and mastered (the account), what is left to master by kind (Lugh's count over the game data), DE's lifetime numbers (the newest line of `profile-stats.jsonl`), how they play (the most used Warframes and weapons by DE's equip time, the enemies most killed and the abilities most used, from `profile-lists.json`, which `/api/account/file` now serves), the last twelve weeks (missions, kills and hours as the change between DE's daily copies), and a line with each source's age. A part whose source is missing says so; it never shows 0, and a thing with no name is counted, never shown as its game path. The share file's readable text has the same lines as its You part when the arsenal is shared (`PantheonYou.lines`).

**One mastery rule, run in two places** (0.1.89): the helper's mastered count (`helper/Pantheon.Mastery.psm1`, used by the merge for the inventory and DE's profile alike) no longer keeps a copy of Lugh's rule. It runs `app/js/engine/progress.js` itself (`PantheonProgress.masteryRule` over `PantheonGameData.buildCatalogue` of the build's raw `Export*.json`) in Windows' own JavaScript engine, once per game build and engine code, and keeps the table in `<data>\gamedata\<build>\mastery-rule.json` (with a `.prev`). So modular gear counts as on the page: a Zaw by its strike, a Kitgun by its chamber, an Amp by its prism, a MOA or Hound by its model, a K-Drive by its deck, and the Plexus. A thing the game data does not list is judged by the engine's rule for an id with no row. A table the engine cannot make is told on the helper's console (`Get-PantheonMasteryNotes`) and the count falls back to that rule. The background watch loads `progress.js` too, so the arsenal's ranks there come from `PantheonProgress.rankOf` (account.js no longer works them out itself), and the arsenal's groups take their kinds from `PantheonKinds` (`engine/kinds.js`).

## 8. The game's log

- Read only when the player turns it on. Gives missions, what they rewarded and which gear was used; no inventory. See `docs/planning/18-play-analytics.md`.
- **Each session is kept with its account** (2026-12-19): `accountKey` in the session file (`<data>\eelog\sessions\<start>.json`) and an index beside them, `<data>\eelog\session-accounts.json` (each session's login name and account, and the login names learned for an account). The account is decided when the log is read (`Resolve-PantheonEeAccountKey` in `helper/Pantheon.EeLog.psm1`): the account whose DE profile has that display name; else the key the session file carries, or the account the name was learned for, or, with only one account, that one (and the name is learned for it), but never an account whose DE profile names someone else. DE's profile is the truth: the placing is done again as profiles are linked or change, and a file's key is rewritten when its account changes. A session none of these places is kept without an account and placed later; the sessions kept before 2026-12-19 are placed and their files given the key the same way. The newest 50 are kept per account (and 50 not yet placed), not 50 for the whole PC. Fornax's clues (`accounts/<key>/fornax-clues.json`) pick their account by the same rule.

## 9. Labelled pictures

- The trainer saves screenshots the player takes and the labels on them. The helper reads only the labels: Arsenal and upgrade-screen numbers (`/api/arsenal`, Kata) and Simulacrum damage numbers (`/api/hits`, the hit check).

## 10. DE's news: forum feeds, in-game news, the Wayback Machine (Huginn)

- Read by `helper/Pantheon.News.psm1`, shown by `app/js/huginn.js` (plan `docs/planning/19-official-news.md`).
- **Forum feeds (RSS, Digital Extremes):** PC Update Notes `forum/3-pc-update-notes.xml/`, Developer Workshops `forum/123-developer-workshop-update-notes.xml/`, Announcements `forum/170-announcements-events.xml/` on `forums.warframe.com`. Each lists the 25 posts with the most recent activity, each with the whole post as HTML. Joined by the forum topic id (post id `forum-<topic>`). Announcements are filtered by a word rule (awards, merchandise, contests left out) that the player can override per post.
- **The forum feeds through the player's browser (opt-in, `helper/Pantheon.NewsBrowser.psm1`):** since 2026-12-02 the three feeds answer plain requests with 403 and Cloudflare's "Just a moment..." check (`cf-mitigated: challenge`), which only a real browser passes. With Huginn > Settings > Read the forum through your browser on, the helper starts the player's installed Chromium browser (the one Connect would use) with a lasting profile in `<data>\news-browser`, off the screen, opens the first feed, waits until the title leaves "Just a moment...", then reads every feed with `fetch(url, {credentials: 'include'})` in that tab (the page itself is Chrome's XML viewer, not the feed as served), hands the XML to the same parser, and closes only that browser. Cloudflare's `cf_clearance` cookie lasts a year there (DE's setting, 2026-12-14). When Cloudflare's checkbox shows instead, the Cephalon panel shows pictures of the tab (`Page.captureScreenshot`, memory only) and the player's click is passed on with `Input.dispatchMouseEvent`; Pantheon never clicks by itself. Requests are logged with `"via":"browser"`.
- **Steam announcements (Digital Extremes, through Steam):** `api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=230410&count=20&maxlength=0&feeds=steam_community_announcements`, public, no key. The 20 newest posts in BBCode (headings, bold, lists, `[img]{STEAM_CLAN_IMAGE}/...`, videos), read as blocks; post id `steam-<gid>`, linked to `store.steampowered.com/news/app/230410/view/<gid>`. They are mostly the forum's Announcements posts: one with the same title within 3 days of a forum copy is left out of the list.
- **In-game news:** the world state's `Events` (source 4), already cached by the helper: English message, link, date (post id `world-<oid>`). A link to a forum topic is kept as `topic`.
- **The Wayback Machine (Internet Archive, a third party):** the forum's own pages answer automated readers with a Cloudflare bot check, so older posts come from archived copies: the CDX index lists copies of each board's list page within the back-fill window, those pages give topic addresses, `archive.org/wayback/available` gives each topic's newest copy, read with `id_`. Such posts are marked `via: wayback` with the snapshot date; a feed copy always wins over an archived one.
- The forums' `robots.txt` content signal (2026-11-23): search=yes, ai-train=no, use=reference. Posts are kept on the player's PC for reference, link to the original, and are never committed or shipped.

## 11. browse.wf (a community site)

The game's public world state lacks several things the game shows. browse.wf (open source, MIT, Calamity, Inc.; its about page asks only for credit) works them out. Pantheon uses four of them, each read by its own helper module and said in Hermes and `docs/security.md`:

- **Schedules** (`helper/Pantheon.Schedules.psm1`, `/api/schedules`): `https://browse.wf/arbys.txt` (one arbitration an hour) and `sp-incursions.txt` (six Steel Path incursions a day), plain files kept for a week. Shown in the header's Alerts and Steel Path incursions tabs. Nothing about the player is sent.
- **Arbitration tiers** (`ARBITRATION_TIERS` in `app/js/engine/world-tabs.js`): 41 nodes rated S to D by the Arbitration Goons (arbi.guide), as browse.wf's repository publishes them (`supplemental-data/arbyTiers.js`, read 2026-11-27); anything else is F. A list shipped with Pantheon: no request.
- **Next invigorations, opt-in** (`helper/Pantheon.Invigorations.psm1`, `/api/invigorations`): browse.wf's server predicts next week's Helminth offers from the player's in-game name and the three Warframes offered before. Off until the player switches it on in Muninn; every prediction is kept beside what the game then offered.
- **Live extras, opt-in** (`helper/Pantheon.Oracle.psm1`, `/api/oracle`): `https://oracle.browse.wf/invasions` (the two missions each side of an invasion asks for) and `/bounty-cycle` (the Zariman, Cavia and Hex bounties). The service states no terms, so nothing is asked until the player switches "live extras" on under the header's Invasions or Syndicate list; then at most every ten minutes, with nothing about the player sent.

## Standard forms (normalise plan, 2026-12-19)

Every source is read by an adapter, which turns it into one of the standard forms below. After that, nothing
re-spells it. Each form has one home file, shared by the page and the helper.

| Form | Home | Page | Helper |
|---|---|---|---|
| Polarities, Focus schools, rarities, mission types, factions, syndicates, currencies, Valence elements, shard colours | `app/data/vocab.json` | `PantheonVocab` (`engine/vocab.js`, a copy kept in step by `tools/data/Write-Vocab.ps1`) | `Pantheon.Vocab.psm1` |
| Damage types (slots, physical, primary, combined, the combining rules) | `app/data/vocab.json` (`damage`) | `PantheonDamage` (`engine/damage.js`) | `Get-PantheonDamageTypes` |
| A saved build (frame, weapon, companion, vehicle) and its limits | `app/data/build-schema.json` | `PantheonBuildSchema.clean` (`engine/build-schema.js`) | `Get-PantheonBuildSchema`, `Pantheon.Builds.psm1` |
| Days, weeks and the game's resets (local day, UTC day, Monday 00:00 UTC) | `engine/time.js` | `PantheonTime` | `Pantheon.Time.psm1` |
| How numbers, shares, lengths of time, dates and plurals are written, in one locale (setting `locale`) | `app/js/engine/format.js` | `PantheonFormat` | (the helper writes no numbers for people) |
| The version of each file the player keeps, and the migrations between versions | `helper/Pantheon.Migrate.psm1` | n/a | `<data>\migrations.json`; backups in `<data>\backups\migrations\<id>` |

A term the game spells several ways ("Ostrons" or "Ostron", `ACC_RED` or "Crimson", `DistillPoints` or
Vosfor) is folded to its code with `PantheonVocab.code(kind, text)` or `ConvertTo-PantheonVocabCode`. The
same made-up spellings are run through both sides: the fixtures are in `tests/fixtures/vocab`, `tests/fixtures/time`
and `tests/fixtures/builds`. `tools/data/Test-Guards.ps1` fails the suite when a file gains a hand-written copy of
one of these forms.

Relic eras (`relicEra`) and refinements (`relicRefinement`) are vocabulary kinds as well, read by the page's
mission text and the helper's live log.

**The catalogue** (every game id with its name and kind) is built only by `PantheonGameData.buildCatalogue`
(`engine/gamedata.js`). For each id, the sources are merged in this order:

1. DE's export, which is the base.
2. The wiki tables, which fill gaps only and never override.
3. The `catalogue` part of `app/data/wiki/corrections.json`, which wins over both.
4. The aliases (`app/data/aliases.json`), which add lookup names and never change the name shown.

The helper runs that engine once for each game version (`helper/Pantheon.Catalogue.psm1`, through
`Invoke-PantheonEngine`) and keeps the result in `<data>\gamedata\<build>\catalogue.json`:

- It is written atomically, with a version, its build and a `.prev`.
- Its rows are `{ id, name, kind, source, wikiAt }`, sorted by id. `source` says where the name came from: `export`,
  `labels` (Pantheon's curated names), `alias` (the alias list), `wiki`, `correction`, or `readable` (made from the id).
- It also records the wiki tables read more than 30 days ago, and the engine's report: rows skipped (with the first
  reasons), rows hidden by a correction, corrections for unknown ids, names that differ from the wiki's, and wiki rows
  it could not place.
- Fixes to the catalogue are the `catalogue` part of `app/data/wiki/corrections.json`: by DE id, `{ name, kind, hide,
  why, at }`. They win over the export and the wiki. An id the export lacks is added only with a kind and a name.

`GET /api/catalogue` serves it. With no cache, or one of another version, readers fall back to the page's own build.

## What each module leans on

| Module | Sources |
|---|---|
| Mimir | 1, 2, 3, 5 |
| Hephaestus | 1, 5, 7, 9 |
| Muninn, Norns | 7 |
| Lachesis | 8, 2, 3 |
| Ganesha | 1 (recipes, mastery rank needed), 2, 4, 5 (Market, research), 6, 7 |
| Kairos | 4 (the world view), 1 (item and node names), the goals (Ganesha) |
| Lugh | 1, 7 |
| Huginn | 10, 4 (the in-game news and the game build) |
| Hermes | shows all of them |

## 5b. The gear table (`app/data/wiki/gear.json`, session s52)

`py -3 -I tools/data/update_wiki_tables.py --gear` reads Module:Companions/data and three pages (MOA (Companion), Netracells, Deep Archimedea) and writes one file:

- `companions` by DE's internal name: name, type, `polarities` (which polarities its slots carry, not which slots), a beast's `attacks`. MOA and Hound models are in the list with no figures.
- `moa`: the base health, shields and armour (350 each) and the percent each core and gyro adds, read from the page's part galleries. The page's Hound figures are commented out there, so none are taken.
- `netracell.keyglyphs`, `archimedea.deviations`, `archimedea.risks`: name and effect from the pages' tables.

Run once on 2026-11-27 (one module, one page query). Archwing and Necramech polarities were already in `frame-slots.json`.

## 11b. Deep and Temporal Archimedea (`app/js/engine/archimedea.js`)

- **What a week is drawn from, and how often each mission type came** (`POOLS`): counted over 63 weeks of each (13 October 2025 to 28 December 2026, one week missing) in the public archive of DE's world state, https://github.com/calamity-inc/warframe-worldstate-history, read 2026-12-28 [V]. To count again: take each `Conquests` entry once by its `Type` and `Activation`, then its `Missions` and `Variables`.
- **Names and descriptions**: the game's own texts by their language keys, in https://github.com/calamity-inc/wf.browse.oracle (`dicts/en.json`, commit afb0f4b), read 2026-12-28 [V]. What Update 44 added, two numbers the game fills in itself and the bonuses' figures: https://wiki.warframe.com/w/Deep_Archimedea, read 2026-12-28 [S].
- **Can the next week be told?** No way was found. The weeks don't depend on those before, the archive never holds a week before it starts, and the week's published number (`RandomSeed`) gives its picks by none of the rules tried.
- **Your own gear and bonuses** are fixed for the week by that number and your player name: the log's line names both (`seed: a + b`; a is `RandomSeed`, b the CRC-32 of the name). How the game goes from there to the picks is not known yet.
- The wiki says the four Personal Modifiers come one from each of four groups. The archive says no: 15 of 126 draws fit, about as many as chance gives (13).

## 12. warframe.market (a community trading site)

What players pay each other is in no data from DE. warframe.market publishes the finished trades of every tradeable item; Pantheon reads one address, `https://api.warframe.market/v1/items/<item>/statistics` (`payload.statistics_closed["90days"]`: one row a day with `volume`, `median`, `min_price`, `max_price`; checked live 2026-11-27 with `braton_prime_set`).

- **Where**: `helper/Pantheon.Market.psm1`, `POST /api/market/price { name }`, used by Seshat's Selling tab (`seshatGetPrices` in `app/js/seshat.js`): spare Prime parts, and since wave F spare arcanes and a syndicate's tradeable standing wares (each asked only by its own button).
- **The item's address** is its name in lower case with `_` for spaces ("Rhino Prime Neuroptics Blueprint" becomes `rhino_prime_neuroptics_blueprint`). When that is not listed, the same name with or without `_blueprint` at the end is tried once.
- **The price kept**: over the last seven days with trades, the day's middle price weighted by how many sold, with the lowest and highest price and the number sold. A mod's or arcane's figures come once a rank: only rank 0 rows are read.
- **Limits**: asked only when the player presses "Get prices", with the setting on (`marketPrices`); one item a request, 0.4 seconds apart; an answer kept six hours in `<data>\market\`, "no such item" a day; ten minutes of silence after a failure; an answer over 1 MB or of another shape is refused; every request is in `logs\requests.jsonl`.
- **Tests** never reach the site: `PANTHEON_MARKET` points at a folder of made-up answers, or is `off`.
- **Standard form** (normalise, 2026-12-19). An item is placed on DE's game id through one slug-to-id table, made from
  the kept catalogue:
  - A set is a variant of the item it makes.
  - A relic is placed on its Intact id.
  - A name no item has, or two items share, is kept aside with the reason (`unmatched`), never guessed.

  Each answer's `form` holds:
  - prices in platinum for each mod or arcane rank (0-based), with the window in the field name (`median7d`,
    `volume7d`; `1d` for WFCD's daily list);
  - the source and the read time in ms.

  The kept files have a version and a `.prev`. Order types, platforms and player states are the vocabulary's
  `marketOrder`, `marketPlatform` and `marketStatus`. The made-up answers are in `tests/fixtures/market`.
- **Its terms** (warframe.market/tos, section 11 "API", read 2026-12-18 in a browser; the page refuses plain programs): requests no faster than 3 a second for listings (Pantheon: 0.4 s apart, so 2.5 a second at most, one item at a time); API data may be used for personal use, or else only to provide features the site does not have; site staff should be contacted before an application using the API is made public; applications may be blocked at the developers' discretion. Pantheon sends no copy/paste trade message, so that rule does not apply. **Before Pantheon is shared publicly, the maintainer should contact warframe.market's staff** (their Discord, named in the terms).

## Considered and not used

- Game files and game memory: never.
- warframe.market: used for one thing since session s52 (section 12).
- Community APIs for world state: not used; it comes straight from DE.

## Focus costs
`app/js/engine/focus-plan.js` holds what each Focus way's ranks cost, from the WARFRAME Wiki's Focus page and its five school pages (https://wiki.warframe.com/w/Focus, read 2026-12-18, [S]: the wiki's tables, not checked in the game): three tiers by distance from the school's central way (25,000 / 50,000 / 105,000 / 200,000; 60,000 / 105,000 / 215,000 / 400,000; 95,000 / 160,000 / 325,000 / 600,000), the Tektolyst Artifact's ways at the same Focus plus 2 / 3 / 5 / 6 Lyroic Bridge, Ren Hypercore or Ascaris Prime, the Tauron Strike (the artifact, then 160,000 / 325,000 / 600,000 and 2 / 3 / 4 of one resource), unbinding a waybound way (750,000 and a Brilliant Eidolon Shard), opening a school (50,000) and the daily cap (250,000 plus 5,000 a Mastery Rank). The wiki's row for Void Fuel mixes two tiers (95,000 then 105,000 / 215,000 / 400,000); Pantheon takes the outer tier for all four ranks, as its place on the tree gives. A way needs a way next to it that is closer to the middle (the wiki's words on the tree's lines).

## Focus way icons and tree layouts
`app/img/focus/` holds, from the WARFRAME Wiki (read 2026-12-03): one glyph per Focus way (75: the school pages' `Focus<Way>(xBlack).png`, made 128 px), the three node frames (`FocusNodeHex`, `FocusNodeRing`, `FocusNodeUlt`: `frame-hex.png` and the rest) and each school's tree background (`bg-<school>.jpg`: the wiki's `<School>FocusTree3.0.png` with the ways, lines and names taken out and filled in from the picture around them; and `bg-<school>-artifact.jpg`, the game's own larger picture shown once the school's Tektolyst Artifact is in the inventory, from screenshots of the game's Focus screen taken 2026-12-04, cropped to the with-artifact layout's frame and cleaned the same way). The page colours the glyphs and frames itself. `app/js/focus-tree.js` holds two layouts a school: without the Tektolyst Artifact (`FOCUS_BASE`, read off the wiki's tree pictures) and with it (`FOCUS_TREES`, read off the game's Focus screen on 2026-12-03), and which five ways the artifact opens (the wiki's school pages: the Tauron Strike costs the artifact, and the four ways listed after it change the Tauron Strike). A way the game adds or moves needs the layouts read again, and its icon fetched from the wiki.

## Eximus units and their Overguard (Athena)
From the WARFRAME Wiki, read 2026-12-04: Enemy Level Scaling (an Eximus's larger base health and shields by level, and its Overguard: 12 x a level curve blended between levels 45 and 50, the same for every Eximus) and Overguard (every damage type is neutral to it except Void, +50%; armour does not reduce it). `app/js/engine/athena.js` (`eximusRecord`, `overguardSeconds`) and `app/js/engine/overguard.js` (`eximusOverguard`). Not counted: Magnetic's extra damage to Overguard and damage over time on it.

## Ayatan treasures for Endo (Seshat)
From the WARFRAME Wiki's Ayatan Treasures page, read 2026-12-04: each sculpture's base Endo, sockets and multiplier, the formula `Endo = (B + 50C + 100A) x (1 + M x (C + A) / S)`, and loose stars at 50 (Cyan) and 100 (Amber). `app/js/engine/seshat.js` (`AYATAN`, `ayatanWorth`). The account's `FusionTreasures` gives how many sockets are filled, not with which colour.

## Overframe build links (Hephaestus)
`app/data/overframe/ids.json` pairs overframe.gg's own item numbers with DE's unique names (2,699: Warframes, weapons, Archwings, Necramechs, mods and arcanes), read 2026-12-04 from the item data overframe.gg's build page carries. overframe.gg cannot be asked by a program (a browser check), so the list is shipped and must be read again in a browser when Overframe adds items; a number the list lacks is named as unknown, never guessed. The link format (`app/js/engine/overframe.js`) was worked out on Overframe's build page: see the planning note on Overframe links. Pantheon sends nothing to overframe.gg.

## The Railjack's parts and guns (Hephaestus, Railjack tab)
`app/data/wiki/railjack.json` (`tools/data/update_wiki_tables.py --railjack`): the Shield Array, Engines and Plating pages' tier tables (each stat's least and most per Mk and House; Shield Array and Plating give the Railjack's totals, Engines their own bonus) and `Module:Weapons/data/railjack` (153 guns and ordnance by DE's path, first attack). The bare ship (hull 1,050, armour 650, shields 1,000, 5% recharge after 5 s, 150 m/s, x1.25 boost) and the Engines formulas are the wiki's Railjack and Engines pages; a gun's innate bonus of 30-60% is the Armaments page's. The account gives each part's and gun's roll (`CrewShipWeaponSkins`, `CrewShipWeapons`, the ship's `Weapon` seats). `app/js/engine/railship.js` puts them together with the Plexus's always-on lines.

## Quests, junctions and each planet's resources (Ganesha's path)
`app/data/wiki/unlocks.json` (`tools/data/update_wiki_tables.py --unlocks`): every quest the wiki's Quest page lists (43 on 2026-12-04), each from its own page's QuestInfobox: DE's key (`internalname`), the quests and junctions its `requirement` names (a quest named without a link counts too), a Mastery Rank it asks, and its `reward` lines, with the blueprints it gives by name (a line "X Blueprint", "X blueprint and parts", "X Neuroptics"). `Module:Missions/data`'s `RegionResources` gives the resources each planet drops. The account's `QuestKeys` (done or not) and `Missions` (a junction's tag, "EarthToMarsJunction", says the planet is reached) say where the player is. A quest without a key on the wiki (The Teacher) gets one from `unlock-gates.json` (below) since roadmap item 29; one still without a key cannot be checked and counts as done; planets that open by quests (Lua, Deimos, the Void, the Zariman, Kuva Fortress, Höllvania) are not judged.

## What unlocks what (Kairos's Guided path)
`app/data/wiki/unlock-gates.json` (`py -3 -I tools/data/update_unlock_gates.py --gamedata <folder holding DE's ExportKeys.json>`, roadmap item 29, read 2026-12-18): the 13 Star Chart Junctions from `Module:Missions/data` (DE's node tag, "CeresToJupiterJunction", says where each sits and what it opens; the module files the Jupiter Junction under Deimos, so the tag wins) with each `<Planet> Junction` page's task table (a task "Complete Quest: X" becomes a quest need; the others are listed, since no account data shows them). The hubs, syndicates, systems and Mastery Rank locks are written by hand in `tools/data/unlock-gates-hand.json`, 57 gates on 2026-12-18, each with the wiki page that says it and a line quoted from that page's source; the script looks for the quote on the live page and tags the gate [V] when found, [?] when not. It also adds needs the quest table does not read from the wiki's words ("Own an Amp", "Observer rank with The Quills"), the Tau quest (newer than the quest table), and DE's key for the 12 quests the wiki gives none, from DE's export by name ([V]) or by hand for the quests DE splits into parts (Prelude to War, Prologue to Tau: [S], done when the last part is). It refuses to write when a cited page is missing or a gate names a quest, gate or planet the table lacks, and keeps in `checks` the quotes not found, the wiki links in the cited texts that lead to no page and the keys DE's export lacks (all 0 on 2026-12-18). The account's quests, Junction nodes, Mastery Rank, syndicate ranks, Railjack intrinsics and its Steel Path, Helminth and Archimedea flags say what is done; a need the account does not show is asked, never guessed. Ganesha's goal paths use the added quest keys too. The file's `unknown` list says what is not known.

## The systems in Lugh's Breadth tab
The systems, the wiki line each is read from (with its page, the read date 2026-12-18 and the tag [V]: the line was found on the page that day) and the Guided path gate that opens each are in the engine itself (`app/js/engine/breadth.js`, `SYSTEMS`). Everything else is the player's account. The numbers it uses (5 shard slots a Warframe, two arcanes) are the quoted lines' own.

## Things accounts hold that the Public Export does not list
A short list in `app/js/engine/gamedata.js` (`UNLISTED`) names them: the 25 Peely Pix (Temporal Archimedea stickers), each matched by the icon file in the game's package files (calamity-inc/warframe-packages-bin-data, `StickerNN.png`) to the same icon in the wiki's Temporal Archimedea table, with the numbers checked against it; the Legendary Core, the Jordas Golem key, the Vay Hek Frequency Triangulator blueprint, the Kaithe and the Plexus by the game's own text for their tags (Public Export Plus, SpaceNinjaServer's dictionary); the old sentinel attack precepts Swift Deth, Striker and Warrior by their wiki pages (Taxon's has no name found). The Helminth's ability recipes are named after the ability each makes (`HELMINTH_RECIPES` in `app/js/engine/account.js`: Public Export Plus, MIT, ExportRecipes' resultType; 79 recipes).

## Guessed names for things no list names yet
`app/js/engine/namer.js` learns DE's naming from the catalogue itself (no other source): the kind of thing each folder of internal paths holds, the code words of Warframes, weapons and other things that new things are made from ("Mummy" is Inaros), word and phrase swaps per folder ("Helmet" is Neuroptics among the Warframe blueprints), a relic's era by its T number. A thing the catalogue does not name is shown with its guess, marked "(guessed: kind)", and Mimir's "After a game update" lists every such thing the account holds. Measured on 2026-12-04 by hiding a fifth of the catalogue (19,932 rows): the kind right 90%; the exact name for 73% of blueprints and a third of Railjack guns, almost none of mods, arcanes and cosmetics, whose names are not in their codes.

## The world state's codes as the game names them
`app/js/engine/kairos.js` (`MISSION_TYPES`, `FACTIONS`, `SORTIE_BOSSES`, `CONDITIONS`): mission types, factions, Sortie bosses and Sortie conditions, from WFCD's warframe-worldstate-data (`data/missionTypes.json`, `factionsData.json`, `sortieData.json`, read 2026-12-04), with two of the owner's: Exterminate as the Star Chart words it, and FC_MITW as The Murmur. Every page names them from there; a code not listed (a new mode or faction) reads as its words. Simaris's daily target is named from the wiki's enemy table (`InternalName`).

Events and operations (`EVENT_NAMES`, `eventName`): the world state names an event by a language key ("/Lotus/Language/G1Quests/HeatFissuresEventName"), and the game's text for it is not in the Public Export. The names are the game's, from WFCD's warframe-worldstate-data (`data/languages.json`, read 2026-12-04: 23 events, "Thermia Fractures", "Operation: Blood of Perita"); a key not listed reads as its words without "Event Name". A reward on the world pages that the catalogue does not name gets the guessed name above before its code in words.

## Your own boosters and Relay blessings
The account copy's `Boosters` list (AlecaFrame's file; kept by the helper since s57): one entry per kind ever used, `{ ItemType: "/Lotus/Types/Boosters/AffinityBooster", ExpiryDate: unix seconds }`, kept after it runs out; one running has its end in the future. Boosters: `AffinityBooster`, `CreditBooster`, `ResourceAmountBooster`, `ResourceDropChanceBooster`, `ModDropChanceBooster`; Relay blessings: `AffinityBlessing`, `CreditBlessing`, `ResourceDropChanceBlessing`, `DamageBlessing`, `HealthBlessing`, `ShieldBlessing`, `NarinBlessing` (the Iceblade of Narin Blessing, Yuvan Peak only). What each does: the wiki's five booster pages and its True Master's Font page (read 2026-12-04), in `app/js/engine/boosters.js` (`KINDS`, `BLESSINGS`). Symbols: the game's own, by way of the wiki (`booster-*.png`: the booster pages' icons; `blessing-*.png`: the MasteryRankBlessing files), shipped in `app/img/core` by `tools/data/update_core_symbols.py`. The copy is as fresh as AlecaFrame's last read of the account. Boosters can no longer be entered by hand (the form was taken out in s57, the owner's choice; `app/js/boosters.js` clears any kept in the settings file from before).

Which boosters covered a mission (Lachesis, the "Boosted" line): the helper keeps a booster log per account (`accounts/<key>/boosters.json`, `helper/Pantheon.Account.psm1`): each account booster or blessing from the first snapshot that showed it running to its end (a new end seen while it still ran is the same run), and the world state's `GlobalUpgrades` events (a booster entered by hand before s57 and still in the settings file, `source: 'own'`, is read too until the page clears it). When missions are matched to their snapshots (`Set-PantheonMissionAttribution`), each gets `boosted`: the ones running at its end (for an account booster: already shown by the first snapshot after the mission) and the ones that ran out during it (`whole` false). A mission from before the log began is not judged.

## The 1999 calendar (Kairos)
The season comes from the world state's `KnownCalendarSeasons` (`Get-PantheonWorldView`: each day as the day of the year 1999, 185 = July 4, with its events: a To Do challenge, a prize, a Hex Override; a day with none is a birthday). Your progress is the account's `CalendarProgress` (the last day done, an index into the season's days; the To Do challenges started; the Hex Overrides taken this year) and the calendar challenges' counts in `ChallengeProgress`. Names: `app/data/wiki/calendar.json` (`tools/data/update_calendar_table.py`): the To Do tasks and Hex Overrides in the game's words from WFCD's warframe-worldstate-data (`data/languages.json`), each override's Hex member and kind and the birthdays from the WARFRAME Wiki's 1999 Calendar page (read 2026-12-04: 34 tasks, 29 overrides, 10 birthdays). The look follows the game's own calendar, seen in the running game (design notes, 1999-calendar-in-game). The window copies the game's own Pom-2 Calendar, measured on full-resolution captures of the running game (2026-12-04): its layout, colours and states, and its graphics (the day pictures, the To Do emblems seen so far, the banners, the Hex members' pixel portraits, the season sprites' four poses, the desktop's wallpaper and taskbar icons) are cut from those captures (`app/img/calendar`, its `sources.json`). Each To Do's emblem, speaker and line are known only for the tasks seen in the game; others show the clipboard. Only Summer's sprites have been seen. Prizes are named and pictured from DE's item lists, except the calendar's own packs, which those lists lack: their names, words and pictures were read from the game's prize tiles and tooltips (`CAL_PRIZE_SEEN` in `app/js/calendar.js`). The text is set in Roboto (`app/fonts`, Fontsource's @fontsource/roboto 5.3.0, SIL Open Font License 1.1, its licence in `OFL-Roboto.md`), the font the game's Pom-2 uses.

Over the game, in 1999 missions, the Hex Overrides in force are listed (`Get-PantheonLiveHexOverrides`, `helper/Pantheon.Live.psm1`). Each import keeps the ones taken in `accounts/<key>/calendar.json` (the calendar year, the snapshot's time, the paths); they count while that year (`CalendarProgress.Iteration`) is the world state's `YearIteration`, else the list says "not known yet". That they work in Hollvania missions only, last until the next Winter 1999 and stack when taken twice is from https://wiki.warframe.com/w/1999_Calendar, read 2026-12-25 [S]. The game's log has no known line for a pick, so the list is as fresh as the account's last reading.

How many you have of the calendar's prizes, over the game (`helper/Pantheon.CalendarOwned.psm1`, `helper/PantheonCalendar.cs`): the log says when the ship's 1999 computer opens and closes (`RetroMessenger.lua: DBG: HudVis 1` and `0`; no line names the calendar or a day), a picture of the game's window gives the month (told by its blank cells) and the day picked, the world state's day gives the two prizes, and the account's kept `inventory.json` gives the counts (`MiscItems`, `Recipes`, `Consumables`, `FusionPoints`, `Boosters`). The places and colours were measured on the game's calendar in July 1999 of December 2026; winter's and spring's look, and a day already claimed, have not been seen [?]. The prizes' order on the screen is taken from the world state, checked against the blue ground of a blueprint's tile [?]. Prize pool: https://wiki.warframe.com/w/1999_Calendar, read 2026-12-25 [S].

The numbers under a Fornax Spy vault's code (`helper/PantheonVault.cs`): the order of the five terminals (moon, hook, cross in a ring, star, flower, from left to right) comes from the maintainer and one full picture of a vault, 2026-12-27 [S]. The small pictures the symbols are told by are means of real ones from that day's play.

The marks on that vault's consoles (`helper/Pantheon.VaultMarks.psm1`, `VaultSigns` and `VaultSteps` in `helper/PantheonVault.cs`): the consoles stand in a row, a V or a diamond, each symbol once (the maintainer, 2026-12-27) [S]. The first press puts a small sign of its symbol, turned to the left, over the pillar, the second an upright one beside it (one full picture, code star, flower, cross) [S]. `EE.log` has a line for each press (`CipherAction::DoPostAction`, 6 vaults of 6), but the game writes it in blocks, too late to go by. A right press also has a sound of its own (the maintainer, 2026-12-27): the marks can take one from a listener (`Add-PantheonVaultPress`), but nothing tells that sound yet.

The sound of a console pressed in that vault (development builds, `helper/PantheonPressCue.cs`): that there is one comes from the maintainer (2026-12-27) [S]. When each press was comes from the game's log (`CipherAction::DoPostAction for`, three presses and a fourth for the data, 6 of 6 vaults), exact but late; the sound itself is learned from Warframe's own sound around those times. The first real Spy (2026-12-28, three vaults, 12 presses): 0.26 to 0.36 s after each press comes a rush of high tones, and its loudness in three bands (about 4,600, 7,700 and 12,500 Hz, every 32 ms) takes the same course each time to within about 1 dB, apart from the last press of one vault; pairs of tones, tried first, found nothing the presses share. That is the rule now: a course two presses share is the sound, unless it also comes without a press. Played again from those numbers under noise, it is known about a quarter of a second after it begins; on 78 minutes of two other games' music and effects one false hearing came near enough. Not yet used in a real vault.

The hum of a syndicate medallion (development builds, `helper/PantheonPickupCue.cs`): that medallions hum on Fornax and in Albrecht's Laboratories, each tileset with its own sound and a wavering in it, comes from the maintainer (2026-12-28) [S]. In the first nightwalk listened to (Fornax, 2026-12-28) it was one recording that begins anew every 17.8 seconds and ends with the pickup. The game's log opens its reward popup at each pickup (`Created /Lotus/Interface/SurvivalReward.swf`), but for many other rewards too, and loads the medallion's picture (`TauFornaxDogTagJack` and the like) only the first time in a mission: a named one teaches the hum when the player stood beside it for two rounds, and the hum tells the others. On that nightwalk 88 to 100 % of the numbers fitted the hum just before each of the seven popups (the player counted six medallions), at most 82 % at 160 other moments; the limit, 86 %, comes from the same nightwalk, so a second one must confirm it. Albrecht's Laboratories has not been listened to yet.

The Riven check (`helper/Pantheon.RivenScreen.psm1`, `/api/riven-check`, `app/js/riven-check.js`): the card's text comes from the Warframe window (Windows' own text recognition) and is read by `rivens()` in `app/js/engine/screenread.js`. The stats and their bases are DE's `ExportUpgrades` Riven entries, the weapons DE's `ExportWeapons` with the wiki's classes (`app/data/wiki/weapon-slots.json`, `weapon-extras.json`), kept cut down once per game build in `readers/riven2-<build>.json`. A roll is where the value stands in the Riven formula's range (`app/js/engine/riven.js`). Readings are compared with the inventory copy's own rolls (`compareRead`) and written nowhere. How well the stats suit the weapon (`app/js/engine/riven-suit.js`, `app/js/riven-suit-page.js`) is Pantheon's own calculation with the same mods, weapons and enemy data Hephaestus uses; a Kitgun's and a Zaw's numbers come from their parts (`modular.json`), and the rules of combo and heavy attacks from the wiki's Melee Combo page (read 2026-12-27); no outside Riven list or price is used.

## 13. Ad and tracker filter lists (Iris)

Iris, the site browser, blocks ads and trackers with community filter lists that the helper downloads to each PC. They are never in the repository and never shipped with Pantheon, so their licences are not mixed with Pantheon's. They are kept in `%LOCALAPPDATA%\Pantheon\site-browser\filters`, read as rules (never run), and checked at most once a day.

| List | Address | Licence | On at first |
|---|---|---|---|
| EasyList (ads) | `https://easylist.to/easylist/easylist.txt` | GPL v3 or later, or CC BY-SA 3.0 or later, at the user's choice; the EasyList authors, easylist.to | yes |
| EasyPrivacy (trackers) | `https://easylist.to/easylist/easyprivacy.txt` | the same | yes |
| uBlock filters: Unbreak (exceptions that fix pages the lists break) | `https://ublockorigin.github.io/uAssets/filters/unbreak.txt` | GPL v3 (uBlock Origin's uAssets) | yes |
| Peter Lowe's list (ad and tracker hosts) | `https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext` | none stated; its page lets anyone combine the list with others and republish it | no |

Pantheon also has a small built-in list (`$script:SbBuiltInFilters` in `helper/Pantheon.SiteBrowser.psm1`), written for Pantheon from well-known ad, tracker and analytics host names, not copied from any list. It is used on the first start, on a PC without the internet, and when a downloaded list is broken and its previous copy is too.

What is read from the lists: blocking rules (`||host^`, address patterns with `*` and `^`, `/regular expressions/`), with the options `third-party`, `first-party`, `script`, `image`, `stylesheet`, `xmlhttprequest`, `subdocument`, `media`, `font`, `websocket`, `ping`, `other`, `popup`, `document`, `domain=`, `match-case`, `important` and `badfilter`; `@@` exceptions, including `$document`, `$elemhide` and `$generichide`; and the element-hiding rules `##` and `#@#`. Rules that need more than a WebView2 view can do (procedural hiding `#?#`, scriptlets `##+js`, `$redirect`, `$csp`, `$removeparam` and the like), and rules so broad that they would block ordinary pages, are left out and counted; Settings shows how many and why. Alternatives that apply the full lists: uBlock Origin or AdGuard in a normal browser.
