# Version history

## 0.1.94
- Mitra: what others send you is now unpacked only up to a limit, 32 MB for a friend's share and 64 KB for a friend request from someone new. Before, there was no limit, and a small message could take hundreds of MB of memory. We know of no such message. Nothing else differs from 0.1.93.

## 0.1.93
- Portau: working out the advice can no longer close Pantheon. For some tables, mostly early in a game with Jokers in both hands, it needed far more memory than Pantheon allows it (up to 145 MB in our test with 240 made-up tables; the limit was 64), and Windows' own JavaScript engine can close the whole program when it runs out. That happened once while we tested the next version, which looks ahead in the same way. The advice now needs less than 10 MB, and it is the same as before, word for word, on 3,000 made-up tables.

## 0.1.92
- The Cephalon (the local AI) never uses a model that runs on Ollama's servers. Before, such a model could be chosen, and then your questions and what Pantheon looked up for them (your account's details among them) went to Ollama's servers instead of staying on your PC. Now Pantheon uses a model only when Ollama shows its model file on your PC: any other is not offered, and one chosen before is refused, with a sentence saying why.
- Tab out of Warframe as much as you like: Pantheon reads only the game's own window, also while other programs are in front. The alerts and rings over the game stay in place while you are tabbed out, and hide while the game is minimised. "Warframe must be in front" is gone everywhere, Looks' **Take a picture** included.
- The boss and Black Rain rings move under Discord's voice list when its overlay is over them (or beside it when there is no room), and move back up 20 seconds after the list goes.
- Deep and Temporal Archimedea in Heimdall: the second and third missions keep the run's name, place, faction and enemy levels, and the Objective card says "Mission 2 of 3", with the mission type, deviation and risks. Elite or Normal is shown only when the game's log proves which.
- The Arbitration's and the Archon Hunt's bonus gear are told in Heimdall only when they change, not again at every level.
- The last mission's map, big: click the map on Lachesis's last mission to open it with each level in its own panel. **Show where I went** draws your path from start to end, and **Save as picture** saves it as a PNG. It needs **Movement trail on the map** switched on before the mission.
- The map keeps each level whole, also the parts you left far behind. Maps saved before this version kept only the part around you, so the beginning of a long level may be missing. The map says so.
- Daedalus, a new page (Reference): Pantheon learns Warframe's levels from the maps of your missions, one level at a time in the background while the game is closed, and stops as soon as you start the game. For now it shows only how many levels it has learned. Rooms are not shown yet, because Pantheon cannot yet tell them apart reliably.
- Vendor prices from the screen (new, off by default): at vendors whose prices change, Pantheon can read each confirm panel you open as you buy and list the prices in Ebisu's Shops tab. This version has not been tried in the real game yet, so it stays off until you switch it on in Heimdall's settings. It never clicks, and never asks you to open a panel.
- Mesa's Regulators: Peacemaker's bonus now adds beside the damage mods, as the game's stats screen shows (with no mods it read 400, the game 125). Choose the full ramp (sustained fire, the default) or the first burst; the page says which one it shows.
- Abilities that can crit are counted with their crits on the Warframe tab, and the Warframe planner scores a ticked Arcane Avenger.
- Mímir says when this game version's drop tables were never downloaded, with **Update game data now**, instead of "Doesn't drop" on every item. Ganesha's goals say the same. An item's page no longer spins forever while the drop tables load: it fills in when they arrive, and says so with **Try again** if they fail or don't answer within a minute.
- When the friends relay has trouble, Mitra says what is wrong in plain words (can't be reached, didn't answer, busy, having trouble, may have moved).
- A slow or unreachable friends relay no longer holds up the rest of Pantheon: before, each call the friends pages made could freeze every page for up to 20 seconds.
- For the relay's moderators only: a Moderation tab in Mitra, shown only on a PC with a moderator key file chosen in Settings. It needs a relay update that is not out yet. Players see no change.
- Faster:
  - The mission ledger's first pass after a start takes about 16 seconds instead of about 45 in our test. A Pantheon update no longer makes it start over.
  - The mission ledger skips a whole pass after each finished mission and import, and its credits check takes a fifth of the time in our test.
  - While the game is loading a level, Pantheon waits before it works out the ledger or the memory clean-up after an import, three minutes at most.
  - Looks builds a folded appearance config only when you open it, and the Warframe tab redraws faster.
- Less memory at busy moments: a large game log no longer takes about 65 MB extra while its lines are counted, and the pages take about 15 MB less while they load. The foundry alerts no longer read your whole inventory again every minute. After its start, after reading a whole game log and after a long idle time, Pantheon hands back the memory it no longer needs, at a quiet moment and never during a mission.
- A trade the game's log words in an unexpected way no longer slows down every reading of the log, or gets mixed up with the next trade. Pantheon leaves it out and reads the next one right. In our test with 40 such trades, one reading took minutes before and takes about 3 seconds now.
- Quitting Pantheon never hangs on a stuck window: each of its windows gets 5 seconds to close.
- If one of the live parts over the game (alerts, rings, the kill rate, the trail) runs into a fault, the others keep working. Before, one fault stopped the parts after it until the next tick.
- Portau: when Pantheon fails to work out its advice for a table, it tries again, three times at most, and then says it could not. Before, that table got no advice at all.
- Muninn's Things mastered: when Pantheon can't work the count out, it says "Not known yet" and when it asks again, instead of showing 0.
- Settings survive a crash: if Pantheon or the PC stops while settings are being saved, they come back as they were before your last change, from the copy Pantheon keeps, and Pantheon says so. Before, every setting could go back to its default. When another program has the settings file open, a change says it could not be saved instead of being lost quietly.
- Fewer settings lost: the site browser's settings (where Iris opens, ad blocking, its lists and the sites where you allow ads) are no longer reset to the defaults when they can't be read for a moment. The public profile's history and the invigorations history are saved in one step, so a crash can't lose them. With several accounts, a settings file open in another program no longer switches you to the account imported last.
- Account imports take turns: an AlecaFrame import and an import from a file at the same moment no longer lose one of them (a file is sent again by itself, up to 5 times 2 seconds apart, and only then are you asked to send it again; AlecaFrame's is tried again), and an import that fails part way is undone. A damaged account list is mended from its copy or from the accounts' own folders, so no account drops out of the list. When another program has the list open, an import says so, and AlecaFrame's is tried again a little later.
- The security page lists every address Pantheon contacts, with the friends relay, YouTube and the check for new Pantheon versions among those it left out before. It also says what the relay can and cannot see. Mitra's Relay card now says before you connect that players who know your exact in-game name can find your friend card, and how to stop that.

## 0.1.91
- Your friends identity is kept safe when Windows can't unlock it: Pantheon says so, with a Try again button, and never offers to make a new one or writes over the old one. Before, it showed the "make your identity" screen, and making one could later lose your old identity.
- Pantheon opens about three times faster from a cold start: the page now fetches its scripts in a few bundles instead of 190 separate files.
- Looks: each part sits where it attaches on the body (with weapon and companion layouts), and every appearance config is listed with the loadouts that wear it; the one your current loadout wears opens first. Loadouts now read their appearance separately from their mods.
- Connect and the news browser no longer leave Chrome's extension downloads (Acrobat, Docs Offline and others) in your Temp folder each time they open.
- Weapon-coded abilities: the Warframe planner counts the buffs ticked on the bench, augments count only on their exalted weapons, Slash Dash counts its combo even without a build, weapon-damage abilities take the Universal Weapon Bonuses, and Ironbride scales with the Necramech's Ability Strength.

## 0.1.90
- Friends in Mitra: send and answer friend requests (by friend code, with the whispered name check so you know it is really them), block or mute anyone, and choose who may ask you for things. Before your first request you agree once to the friends rules: be decent, no sexual content or risk to children, no scams or real-money trades, no sharing others' details, keep it about Warframe.
- See which friends are online and where (in a mission, in a hub, in Warframe or only in Pantheon), with /invite and /w lines to copy; off until you choose who sees yours.
- Help from friends: relic matching (who has the relics you want to crack together), squad posts, help with goals ("4 of 6 have Lavos"), and trades between friends without prices.
- Squad plans and group goals on the Help tab: a plan has a time, a mission and roles with who brings what, friends answer it, and a quiet line reminds you 10 minutes before. Edits made close together go as one, and a group change is sent to each member once.
- People you played with: the Friends tab lists the players from your squads over the last 30 days, read from the game's log and kept on this PC only, with a /w line to copy; untick it to keep none.
- Report a friend, a request or a squad post (with a reason and a note, and block in the same step), choose "Don't list my name", export what the relay holds about you as a file, or ask the relay to forget you.
- No more ".NET Framework" error box when you quit, pop Iris back in or update while the PC is busy: Pantheon's windows note such errors in the log instead, and are given time to close.
- An account import (AlecaFrame or a file) works out the mission ledger in about a tenth of the time and memory it took: about 6 to 11 seconds instead of over a minute, with the same ledger written.
- Weapon-coded abilities: a table of 61 abilities and exalted weapons says which weapon bonuses reach each, with its wiki source. Each exalted weapon in Hephaestus lists the buffs that reach it.
- Ability damage on the Warframe tab counts the frame's own buffs that reach it (Roar, Vex Armor, Eclipse and others), e.g. "Stomp: about 800 → 1,200 damage a cast (Roar ×1.5)".
- Slash Dash strikes with your modded Exalted Blade's average hit and its combo; Primal Rage, Enraged, Razorwing Blitz and Chromatic Blade count on their exalted weapons and on no other.
- Glory's alternate fire no longer takes base damage, multishot or fire rate mods, as in the game.
- Pantheon asks its helper about the game less often while the friends features are on: one shared check instead of up to three. A mail check asks the relay about all your friends' feeds in one call instead of one call each.

## 0.1.89
- Mitra can connect to Pantheon's relay (relay.pantheon-labs-hq.com) when you choose to: sealed mail with your friends, their shared feeds, live updates while Pantheon is in view, and linking a second PC of yours with a QR picture and a 6-digit code shown on both screens. Nothing is sent until you press Connect.
- A relay that is down or slow no longer holds Pantheon up: the mail check runs in the background, gives up on a call after 5 s, stops at its first failure and waits longer each time before trying again (Check now still works at once); a failed share no longer stops mail, and linking a PC stays within the relay's limits.
- The update window never takes the keyboard from the game, not even when you click Not now or Go ahead.
- Pantheon's catalogue is ready about a second sooner at start: the wiki files are asked for all at once, and only once.
- An account import (AlecaFrame or a file) makes about a quarter less garbage and finishes sooner, with the same files written.
- Every picture a page draws is kept by the browser, named by build, so a reload asks the helper for none of them again.
- Heimdall costs about half as much while a game runs: it draws the page again only when something on it changed (not for each line the game writes), and a new line in What happened is one row put in, not every row written again.
- Pantheon opens again faster: the pictures and fonts its pages' styles use are kept by the browser like its scripts, named by build, so a restart or reload no longer asks for about 110 of them each time.
- Pantheon costs less while it sits open: the themes' drifting dust moves in small steps (8 a second, not 60) and stops after half a minute without a touch of the mouse or keys, a desktop window minimised or wholly behind others (Heimdall's board) stops redrawing until it is seen again, and the page's own scripts and styles are kept by WebView2 between starts instead of being asked for one by one each time.
- The helper starts lighter: twelve of its parts that only some pages, apps or jobs use (Videos, Cephalon, the shops, Ebisu, Kairos, the Colosseum, saved views, expected items, the Arsenal readings, friends, the social folder and the updater panel) are loaded the first time they are needed, not at start, which keeps up to about 7 MB less in memory while they are not used.
- Hephaestus's Warframe, weapon and companion screens have a Look panel: each saved appearance of your own copy, its parts by name with their pictures, and its colours as swatches with hex values. Each colour says where it is in the game's palettes ("Classic, row 3, column 2", yours first, up to three), or "custom". Muninn's Arsenal tab lists the items with a look of their own and shows the one you pick. Each look can be copied as a short code (PANL1, game paths and colours only, nothing about your account); pasting a friend's code shows their look with the parts you don't have marked, each opening its Mímir page. A part you don't have says where it comes from when the wiki's shop table knows: Baro, Event, or the shop's name. A friend's page (Mitra) has a Looks tab: the looks saved on what they shared, with the parts you don't have marked. An account read from DE's public profile shows the look its profile shows for each equipped item, and "Equipped looks" (off at first) can be shared with friends. Shares leave out each config's own name. The Look panel can keep a picture of each config: press **Take a picture**, bring Warframe to the front on the Arsenal, and Pantheon keeps the middle of the game window with its background cut out by a small AI model on this PC (nothing is sent; a switch keeps the background instead).
- The mastered count from your inventory and DE's profile is counted by the very rule Lugh uses (the helper runs Lugh's own code), so modular gear counts the same everywhere: Zaws by their strike, Kitguns by their chamber, Amps by their prism, MOAs and Hounds by their model, K-Drives by their deck, and the Plexus
- You and the Timeline, looked at: a platform name that is your in-game name is not told twice, a new account says nothing is read yet (not "0 things"), the inventory's age shows without the account record, the Timeline's Helminth filter has infusions too, and a pending timeline says so once
- Muninn's overview starts with You: your in-game name, platforms, clan and Mastery Rank, what you own and have mastered, DE's lifetime numbers, your most played Warframes and weapons, the enemies you kill most and the abilities you use most, the last twelve weeks of missions and hours, what is left to master by kind, and how fresh each source is; the share file's text has the same summary
- Janus has a Timeline: everything that happened to your account in one list, newest first, in plain words: inventory copies, DE's readings and daily numbers, missions (with Steel Path, bounty standing and affinity), trades, purchases, the Descendia, the Helminth and boosters, a filter by kind, older pages on request
- Playing updates your progress before the next inventory copy: missions won add to the star chart (and its Steel Path), bounties add their standing (marked as an estimate); DE's per-weapon, per-enemy, per-ability and scan numbers are kept, with one copy a day
- Pantheon's record of your account notices when its files are damaged (a crash or a full disk cut one short) and builds itself again from the account's other files, losing nothing; missions the game's log gave no end time are kept with their end worked out from how long they ran
- One account record: every value (Mastery Rank, XP, star chart, standing, currencies, weekly records) is chosen by one rule set over the inventory copy, DE's profile and what the game's log saw since, with where it came from, how old it is and how sure; it is rebuilt from an event log of everything Pantheon learns about the account, and the phone alerts read it as the page does
- An item's page in Mímir has a "Your copy" part: whether you own it and how many, each copy's rank, Forma and name, whether it is mastered or was levelled before, and your saved builds that use it. Every page counts "owned" by one rule, as it does "mastered".
- The "Go to" box, the Foundry and Ebisu's shop wares say owned and mastered by the same rule as everywhere else: a built Zaw or Kitgun counts for its part, and gear you levelled and sold still reads mastered.
- Lugh counts what gives mastery as the game does: K-Drive boards and the Plexus (the Atomicycle and the Kaithe give none); an Amp once for its prism, not for each scaffold and brace (9 Amps, not 45); Zaws by their strike and Kitguns by their chamber; MOAs and Hounds by their model; Venari, Laika and the Hounds' weapons; and the Grimoire once. It lists its kinds in Mímir's order.
- Lugh's "what is left" is one list with views: Still to get, Can build now (you hold its blueprint), Still levelling, Owned, Mastered and Everything, for one kind or all; each thing is a card that opens its page.
- Lugh remembers the view and kind you last picked, for each account on this PC; the Circuit forecast says mastered by the same rule as Lugh.
- Muninn's Arsenal and Lugh's cards open the item's page and show the same chips as Mímir's search; Hephaestus's weapon list marks the weapons you have "(yours)".
- An item's "Where to get it" table says for each relic whether it still drops, is vaulted, or is at Varzia now.
- An enemy's page in Mímir says what it drops, from the same tables Lachesis counts a mission's drops from.
- Settings > Look > Numbers and dates picks how every number and date in Pantheon is written; it follows this PC unless you choose another.
- When the helper does not answer, Hephaestus, Bragi's videos and Huginn's news stop asking for a while and offer Try again, instead of asking over and over.
- Trade prices and the item catalogue keep the copy before the last one, so a damaged file falls back to it.
- Pantheon's pages stop asking the helper while Pantheon isn't in use, and catch up the moment you come back. Heimdall keeps going while Pantheon is still on screen beside the game, and rests while it is minimised or covered.
- Closing the recovery kit window in Mitra before you press Done asks first, so the code on screen isn't lost without a word. If a kit file was already saved, Mitra says to delete it, since it can't be opened without that code.

## 0.1.88
**In short**
- Iris shows your Warframe sites inside Pantheon, with Pop out for a window of their own
- Iris blocks ads and trackers; a shield counts them and can allow ads on a site you choose
- Khora's Venari and Brysko's hound Laika are on their Warframe screens, with their mods and Forma
- Railjack starts from your own Plexus, and saved builds and companions keep more of your setup
- Two accounts on one PC each keep their own goals, trails, relic reads and page settings
- "Mastered" means the same on every page, and your Mastery Rank comes from the newest reading
- Item pages and search are clearer: one card per thing, Vaulted and Varzia marked, no false "Doesn't drop"
- DE's public profile is read every two hours after you play, instead of once a day
- Pantheon uses almost no CPU while you're in the game: its background effects pause when it isn't in front

**All changes**
- Pantheon's theme effects (Dune's sun, the drifting motes and the rest) pause while another program is in front or covers Pantheon, now on by default (Settings > Look > Performance; a choice you saved is kept): Pantheon's page then uses about no CPU instead of about a fifth of a core, and the friend-link and forum-check checks wait until you are back
- Iris pauses its pages a few seconds after another program covers Pantheon or its pop-out window (not only when minimised), shows a still picture in their place, and brings the live page back as soon as you return; a page brought back from its own window no longer stays empty, and the shield's hover says that Windows' tracking prevention blocks more than it counts
- Iris shows your Warframe sites inside its own window in Pantheon, with its own tabs, Back, Forward, Reload, Home and the address; Pop out moves the tabs to a window of their own and Bring it back returns them; Settings > Data and sites > Site browser chooses which
- A Prime part or Prime gear no relic in the drop tables gives any more reads "Vaulted"; while Varzia sells its relics (Prime Resurgence) it reads "Vaulted · at Varzia now", or "until" the day her rotation ends when that is known.
- When Pantheon's helper isn't answering, pages wait instead of asking again and again: Heimdall says live data is paused and tries again after 5 s, 15 s, then every minute (back to every second at the first answer); Mímir's search and Settings' shortcuts say they couldn't read it, with a Try again button, and wait 15 s before asking by themselves.
- An item's page never says "Doesn't drop" while the drop tables are still being read: it says it is reading them, or that they couldn't be read with a Try again button; a part of the page that can't be worked out says so in its place and the rest stands; a thing Pantheon doesn't know shows as "Unknown item", on its page and on its card
- One broken entry in the game data no longer loses all of it: the entry is left out and counted, and every other page keeps working; when the shop table can't be read, Ebisu says so with a Try again button and tries again by itself after a minute (three times), instead of asking on every redraw
- A game thing is the same thing on every page: one rule for its id (with or without the shop part), one for comparing names (accents count as their plain letters, so "Mímir" finds "Mimir"), one for what a Prime or Vandal is of, and a thing Pantheon doesn't know shows as "Unknown item", never a raw path; the names DE's export leaves out, the things it does not list (Peely Pix, old precepts) and the log's names for a few enemies are in one list with their sources (app/data/aliases.json), read before the game data is put together, and a mod knows the one frame or weapon it is an augment for
- One set of kinds for game things, the game's Codex order (Equipment, Mods, Arcanes, Void Relics, Resources, Enemies, Quests, Places, Cosmetics and other): Mímir's search tabs use it, with narrower kinds under Equipment and Resources and the game's mod tabs under Mods; a blueprint is listed with what it builds; Mitra lists a friend's arsenal in that order
- A game thing's name opens its page in Mímir from Ganesha's and Seshat's tables, the Foundry's cards and a relic's rewards; Ebisu's wares keep their wiki link and have a Page button beside it
- One card for a game thing in every list: its picture, name, kind, its state for you (Owned, Mastered, Blueprint, Vaulted and the rest, each worded once) and one fact; a click opens its page. Mímir's search results use it, and Mitra shows a friend's arsenal as these cards
- DE's public profile is read every two hours after you've played on this PC instead of once a day; Settings > Data and sites sets the interval (1.5 hours at the shortest), and the day's report is updated with each read
- Iris blocks ads and trackers: EasyList, EasyPrivacy and uBlock Origin's fixes (downloaded at most once a day) and a small built-in list, checked on every request, ad frames and pop-ups stopped, leftover ad boxes hidden, strict tracking prevention, third-party cookies blocked and no autoplay; a shield in its bar counts what was blocked and allows ads on a site you choose, and Settings > Data and sites > Site browser has the switches
- Iris no longer stops Pantheon with an error box when a page's process fails, pauses a page shortly after you switch to another program (no more CPU spent on a hidden site), and keeps the chosen tab, Back and Forward and all tabs when pages move to their own window and back; "Address copied." goes when you press Home
- Brysko on his Warframe screen: his abilities and passive from the wiki, his Corecracker, and his hound Laika with her Stena-Zix, each with its own mods and your configs; Laika shows her ten mods in the game's order, your Forma on her slots, a capacity bar and her rank as a companion's
- Khora's Venari (Venari Prime for Khora Prime) on her Warframe screen: Venari with her ten companion, beast and Kavat mods, and her claws with their eight mods and a posture, each with your configs and Forma
- Railjack: the tab starts from your own Plexus, its mods count in your ship's numbers, and the ship you pick under the Plexus is remembered
- Iris opens again when Pantheon's own window was opened first
- Saved builds keep more: a weapon build keeps Jade's second aura and the Incarnon, Warframe and Archon shard switches; a companion's weapon build keeps its notes, riven, polarities, Exilus and arcane; companion, Archwing and Necramech builds keep their slot polarities; a Warframe build keeps all ten of a companion's polarities and the Forma of an exalted weapon you have not modded; a build with a Puncture or Slash Valence bonus (which the game never gives) saves without it, and Overframe links agree
- Companion tab: your MOAs and Hounds open as yours, with their configs and built parts; Predasites and Vulpaphylas keep their own precepts and their kind's mods, with Swipe or Mecha Overdrive on their claws; Warrior, Striker and Scan Aquatic Lifeforms are named and fit their Sentinels; Archwing augments fit their Archwing (Odonata Prime takes Energy Field); companion, Archwing and Necramech Forma is shown, saved and counted in capacity
- Loadout tab: the card names a Warframe's second body and exalted items; the satisfies check counts exalted weapons; saving a loadout from an Overframe link says its mods are not kept and offers to save the slot builds; "Display last used equipment" fills the Arch-gun, and an Arch-gun's config fills both arcane slots
- Warframe tab: Forma on an exalted weapon's Exilus and stance slots shows; Temple's Lizzie shows her damage; Whipclaw, Shattered Lash, Landslide Fists and Shadow Clones take Galvanized Steel, Melee Elementalist and Focus Energy; Stena-Zix, Sevagoth's Shadow, Predasites and Vulpaphylas show their game names; a Necramech's twelve mods are read in the game's order
- Weapon tab: Garuda Talons are among the exalted weapons, the Mausolon is listed once, Vinquibus's melee half has its own entry, the stance picker lists the stances of the weapon's class, Noctua takes the Tome mods, Shadow Clones the dagger mods and the Deconstructors the Thrown Melee mods, and an exalted weapon's Exilus and stance Forma show
- The weapon tables read again from the wiki: Rain & Shine, Dabormu, Vondar, the Mandonel and the Deconstructors have their rows, and Wyrm and Wyrm Prime each their own
- Operator tab: it starts from the Amp your Operator carries, your Mote Amp opens there (and is called the Mote Amp, not "Mote Brace"), and "Count the arcanes" is remembered
- Your Mastery Rank and mastered count are taken from the newest reading by when the game made it, so an old AlecaFrame file read today no longer beats a newer reading of DE's profile
- Mastered means one thing everywhere: at the rank that gives full mastery (40 for Kuva, Tenet, Coda, Paracesis and Necramechs). Muninn's ring and count, Lugh and the account baseline all count by it
- Janus's All time shows DE's lifetime missions and hours played instead of only the missions since tracking began, and each figure says whether it comes from Pantheon's mission log or DE's totals
- Muninn's Mastery Rank and the note under it come from the same reading; when another source says otherwise, the note says what it says
- A new reading of DE's profile is recorded in the account's own record (meta.json) too, so nothing goes on comparing an older reading
- Each EE.log session is kept with its account when it is read, also without a DE profile linked, and 50 are kept per account instead of 50 for the whole PC
- Relic reward reads, Duviri offers seen, movement trails, Ganesha's goals and Hephaestus's benches are kept with each account (moved once, with a backup); two accounts on one PC no longer share them, and a switch shows the other account's. Saved builds stay shared
- What the page keeps in the browser for one player (Guided path answers, Focus plans, Foundry and relics seen, Athena's times, Hephaestus's loadout, Operator, Railjack and slot polarities) is kept per account, moved once with a backup; switching accounts shows the other account's at once
- After an account switch Ganesha's goals, the Spiral Forecast's seen offers and Lachesis's trails are asked again, so they show the new account's
- The per-account move keeps each .prev copy beside the moved file, never rewrites a store or session file that does not read (and says so), keeps its backup in backups\account-stores-<ms>; reading the sessions writes nothing, and the browser's backup copies go at the next start
- The overlay starts and stops with time limits: a thread that does not answer no longer holds the helper (or the test suite) for ever
- The DE check report is kept again: with a real profile time every save failed, so no report was ever saved
- Weapon tab: a heavy attack's and a slam's damage types show the right "was ▸ now" (each type was compared with the attack's total)
- Companion and Archwing tabs: your own MOA, Hound, Archwing or Necramech picked from the list comes with its parts, Forma and first config, as from the Loadout tab, and both tabs have the capacity bar
- Warframe tab: Forma on the stance slot of an exalted melee weapon with a built-in stance (Valkyr's Talons) is used, and counted in its capacity
- An info card no longer stays on the screen: it closes when the page or the box under it scrolls, and when its stat is drawn away or hidden (another Warframe, another tab)
- Warframe tab: the "Ability buffs" ticks of an exalted or carried melee weapon (Stena-Zix, Venari's claws, Whipclaw) no longer run under its slots
- Companion tab: a slot's Forma polarity mark sits inside the slot's corner instead of half over its top edge
- Weapon tab: the kill-time summary now says it counts status effects and reloads, and gives the hits-only time beside it
- Loadout tab: while a search filters the list, the count says how many it shows ("3 of 20 loadouts")
- An ability card tells apart two numbers the wiki names the same (Brysko's Deadman's Hand: "Electricity Hit Damage (1 of 2)" and "(2 of 2)")
- A picture Pantheon has none of (beast claws, Lizzie, Yareli's board) is asked for once a page, not on every view, and shows its stand-in at once
- The mod picker lays the cards a search found out in full rows instead of two to a row
- Goals and purchases count Cavia's Archon Shards against your Cavia standing, and Roathe's Honorias and the credit-priced wares of Cephalon Simaris and Baro Ki'Teer against your credits (the shop tables spelled standing and credits two ways)
- Farming times for Infested Salvage drops are measured from your own Infested Salvage runs, no longer from Ayatan Treasure Hunts (the two places named a mission type two ways)
- Builds read from an Overframe link keep an Omni polarity (Dante's aura slot, an Omni or Stance Forma) instead of losing it, an aura with no polarity goes back to Overframe as none rather than Omni, and a build carrying a polarity no slot can have is saved without that one polarity instead of being refused

## 0.1.87
- A desktop of windows: search finds goals, quests, nodes and news and runs typed commands; pages pin to the taskbar; windows redraw when the game data or account arrives
- Home is made of widgets you arrange (drag or keys, sizes, hide, reset), with Lifetime stats, Build of the day and the DE check line kept current
- A tour guide walks through the main parts with a spoken voice, offered once at first run and in the Start menu
- Bragi, the Videos app: follow YouTube channels with your own key, add videos by link, tag them, browse 22 Warframe creators, with thumbnails
- Each page tells the local AI what it shows; "Ask about this" keeps a half-typed question and comes or goes at once with the AI switch
- Any item can be a goal, with a path true to how it is got (built, bought, Market-built like the Lex, dropped, a quest's reward, or with other gear); gear with no known way is marked and left out of sums
- Focus ways planned with their cost per school; Amp and Operator arcanes, Amp energy and enemy numbers; a Warframe's ability buffs on weapons for 49 abilities, augments and weapon arcanes
- The Forma planner moves mods between slots, takes your own configs and warns about Forma on a Warframe a saved build would subsume
- Builds read from an Overframe link; relic rewards and rivens read from screenshots; Kitgun and Zaw builds save and share across accounts
- The movement trail (setting liveTrail, off by default): the last 10 seconds and the whole mission drawn on the game's map, kept for Lachesis
- Railjack: reactor, turret heat and reload, forward artillery, enemies; Lugh's Breadth tab; Kairos's Guided path shows what unlocks next
- Seshat's Selling tab: Ducats, spare arcanes, standing into platinum, Endo from spare mods; farming time for each plan
- Live reading: squads joined as a client, Nightwalks, 1999 calendar challenges, hub shop buys, the boss level step, Mobile Defense failure, Hell-Scrub gauges
- Older game versions kept as snapshots; reads of DE's content retried on 5xx or timeouts; Mímir's expected-changes list; Hermes counts the log's kinds of line
- Faster: EE.log read in parts with kept sessions, unchanged answers not sent again (304), lighter engine work
- Fixes from bug hunts 2 and 3 (imports, share codes, search, themes, the DE check, Home, the tour, Bragi)
- Cephalon answers price questions from the trade prices Pantheon already holds: an item's price, where it came from and how old it is, and your spare Prime parts summed, dearest first; a price not held is said to be missing
- Thoth's Colosseum tab: the Trainer's lessons and how far each has come, shown only where the Trainer has been used
- In the Simulacrum, the hit check offers the enemies the game loaded there; one click makes one the target
- The relic reward screen is read by itself: each reward's platinum and Ducats shown beside the screen, kept with the mission and in the Missions table
- A Riven shows what it could be spliced into: the splice recipes for the 18 spliced traits, from DE's patch notes
- The movement trail starts a fresh map after 3 seconds lost (a map begun during a mission's arrival scene could leave it lost for the whole mission)
- A hub pick never started is undone: a bounty picked and left reads as back in the hub
- Faster again: the first EE.log reading after a mission about four times quicker; a source that does not answer gives up in 10-15 s and is left alone 10 minutes, with pages saying they show an older copy
- Mitra, the Friends page (step 1, no network): your identity and friend code, a recovery kit, adding friends by link, QR or file, and choosing per part what each friend sees; links can open Pantheon with an opt-in pantheon:// switch
- The kill box says when its count waits for the next spawn instead of showing 0 a minute
- Iris, the Warframe websites browser (Start menu > Websites, or its desktop icon): a window of its own with tabs that opens only the sites on your list (Settings > Data and sites > Site browser), over https; any other link goes to your normal browser, downloads are stopped, and its sign-ins are kept apart from your normal browser
- Iris lets a site on your list sign you in through Steam, Google or Discord: that tab may use their sign-in pages until you are back on your site, for 5 minutes at most
- Iris and Pantheon's own window locked down after a security review: links leave only after your click and only for public web addresses, pop-ups nobody clicked and requests for your camera, microphone, location or notifications are refused, links that would start other programs are off, and the developer tools are off; the helper caps what a request may send and refuses network and device paths
- Kairos takes the weekly game screens: Nightwave, Dark Refractory, Archimedea and the Helminth moved there from Muninn, with "In Kairos" on the taskbar's World state list
- Easier to read: no text under 10 px, every theme's words clear on its panels (Watercolour's and 1999's colours a step darker, the dark themes' red a step lighter), narrow windows keep the mod grids and pages inside the window, tips stay inside the game screens, and DE's text markers never show as raw text
- Keyboard and screen readers: the desktop's windows, pop-ups, menu and bell, every row of tabs, Home's cards and the game screens' dialogs work by keyboard, with the keyboard's place shown and kept; pickers and number boxes are named; colour is never the only sign (polarity fit, gaps, goal parts); "Reduced" motion stops everything that moves; links in text are underlined
- Fixes from bug hunts 4, 5 and 6 (Kairos and the Helminth screen, lists that lost your place, the account history and drop tables when a page opens first, "Where you played", Thoth's grade letters and pills, the Archimedea tips)
- Faster again: each reading of EE.log copies a session's text once instead of three times, the play sessions are made from kept parts (about half the memory), and "Where you played" no longer makes the helper build the sessions again
- The helper refuses requests from other web pages, request bodies sent without a length or over the size limit, and files on network shares (\\server\share)
- Faster under load: Pages no longer wait behind the live reader and the log watcher (the slowest request about 0.7 s, was 3.7 s); the first session list after a start in about 0.6 s (was 15 s); the EE.log reading on your ship in about 1 s (was 4 to 7 s) with a quarter of the memory
- A new game's EE.log is noticed even when it is already longer than the old one, and the old game's mission, build and start time are cleared
- A session save that landed during a reading is no longer lost; names with platform icons no longer break when a reading ends mid-character
- The movement trail finds you in more looks (about 51%, was 43%), breaks its line less often and costs less to match and to draw; Pantheon's console window never comes to the front by itself
- Fixes from bug hunts 7 and 8 and four polish passes: times to the minute without a leading zero, long times in minutes and hours, "Reading your account..." instead of a false "No account loaded" at start, Heimdall in time order with each trade once, lengths with units, Seshat's spare arcanes 20 at a time, the tour's Start-menu stops and the keyboard never landing on another row

## 0.1.86
- Boss and Black Rain rings over the game for the whole of a mission they come in: the chance in the next 10 seconds, a boss on its way or up (and for how long), the last kill time; Black Rain falling and for how long, and how long the last one lasted. Boss and Black Rain alerts slide out of their ring. Life support's Time Left sits beside its percentage and keeps counting down on pale maps; Pantheon no longer reads its own boxes on the screen.

## 0.1.85
- Life support's time left sits right of LIFE SUPPORT SYSTEM (it covered the title, and the screen reader lost the percentage under it); life support is read every second and follows the screen closely (it could stick on an old value)

## 0.1.84
- A syndicate's death squad is told at its warning, about 9 s before it arrives, and when it is here

## 0.1.83
- Over the game in a Kuva survival: a ring with each running Kuva siphon's health, read from the objective panel (several at once); in any survival, life support's time left beside its percentage; a Kuva Larvling is told when it arrives

## 0.1.82
- An Acolyte on Heimdall takes its own name and level from the first hit it lands (the spawn line gives only the mission's level); Security Bypasses picked up and used, and by whom, with the double-speed time each use adds, in any survival (pick-ups were read as uses before), and the alarm panel hacked

## 0.1.81
- Enemy lists: one name per type, your pets and converted Lich and the objectives kept apart, Grineer turrets and cameras named, a Defense's own names with Eximus and levels, and Kuva siphons counted

## 0.1.80
- Every enemy type is named: the Fornax Drowners, the Hokra brothers by their letter, and a readable name for types not named anywhere yet

## 0.1.79
- Every mission record keeps the enemies it made; Lachesis shows them and what they can drop for any mission

## 0.1.78
- Heimdall page: the enemies each mission makes, matched to the drop tables, and what they can drop, rarest first

## 0.1.77
- Endless missions: each player's continue-or-leave choice at a reward stop, the squad's decision, and the standing so far

## 0.1.76
- Sandstorm survival in a squad: your own trips into the storm are counted apart from the squad's

## 0.1.75
- Heimdall follows Tau's sandstorm survival: rounds and the next one, time in the storm, tornadoes, the bonus crystal, its squad and medallions, life support sent

## 0.1.74
- Traded items matched to the game's own ids, as AlecaFrame does; Seshat shows each with its picture

## 0.1.73
- Trades with players read as the game writes them (they were missed before), with who each was with; Seshat lists them with the platinum in and out

## 0.1.72
- Vendor prices from the game's own files (warframe-public-export-plus), the wiki as backup; prices in several currencies, rolled ranges and Loid's commission lists; each purchase checked against your inventory before and after it

## 0.1.71
- Boss and Black Rain warnings are not given again when Pantheon restarts or updates in the middle of a mission. Heimdall's Void Cascade card says how many more exolizers to retire for the next round (a new round every 4).

## 0.1.70
- The boss chance gauge over the game steps aside while the Esc menu is open (it sits where the menu's items are) and comes back when you are playing again; the game's log tells both, a few seconds late. Muninn's account line says when you were in the Foundry, Market, Inventory, Void Relics or Mods after AlecaFrame last saved your inventory, so the counts may be out of date until it saves again.

## 0.1.69

- The chance of a boss in the next 10 seconds is shown over the game too: a small gauge at the left edge with the percentage, a bar and how the chance rises since the last boss. It shows while a boss can come and Warframe is in front, and goes while a boss is announced or alive.
- Void Cascade in the game's words: exolizers retired (the log calls them pillars used), and each round as it ends (one every 4 exolizers). The cascade's own survival clock now counts for the first boss forecast.
- A reward round in an endless mission no longer shows as 'Mission succeeded' on the timeline.

## 0.1.68
- Heimdall's Bosses card shows the chance of a boss in the next 10 seconds, as a percentage and a bar, over a strip of how the chance rises from the last boss on, with a mark at now. It rises the longer a boss has not come and starts again when one does. It is worked out from every gap between bosses seen so far.

## 0.1.67
- Bosses: the forecast gives the one minute a boss most likely spawns in (after a kill, about 4½ to 5½ minutes later: 11 of the 24 bosses seen came in it), and the warning over the game comes when that minute starts. Heimdall's Bosses card shows the minute by the clock.
- Fissures: the Warframe buff from closing a relic is told in the game's words, 'ability range and strength doubled'.

## 0.1.66
- Fissures: the timeline says 'Relic closed' when all 10 reactant are in, with the buff it gave when the game's log names it (primary, secondary or melee weapon).
- Black Rain's window opens at 4½ minutes after the last rain began, not 5½: one came after 4:46.

## 0.1.65
- Fissures: Heimdall's timeline has your own relic's reward each round, the chosen relic's refinement, and each relic opened with the gear its bonus pickup is for (primary, secondary, melee or Warframe) when the game's log names it. The log names a bonus only the first time its kind appears in a game session, and never its effect. The Void Fissure card lists your rewards.

## 0.1.64
- Fixes 0.1.63, where the helper's check for an open boss or Black Rain window failed on every pass and stopped the screen reads after it (the boss bar, the objective and squad panels, Portau's advice over the game). The 'is due' warnings now come too.

## 0.1.63
- Missions: Heimdall estimates when the next boss (Acolyte or Hokra Brother) and the next Black Rain usually come, from the times seen in nine missions: a boss about 5 minutes after the last one dies (4 to 9), Black Rain about 6½ minutes after the last began (5½ to 8½), the first of each from the survival clock. The timeline says so after each kill and rain, the Bosses and Black Rain cards show the window, and a warning comes over the game once a window opens.

## 0.1.62
- Fissures: the 'teammate is where the reactant is' hint only comes when your own reactant count was read (unread it counted as 0, so the hint came with your relic already full).
- The live mission summary has the Hell-Scrub Babau count and warnings.

## 0.1.61
- Hell-Scrub survival: a warning over the game when a Hell-Scrub is about to be overtaken (about 15 seconds before its Techrot Babau comes out), and each Babau that does on the mission's timeline, counted.

## 0.1.60
- Portau: a game left without the log saying so now closes when you choose a mission or load somewhere else, or after two minutes without the table. Heimdall kept looking for the table through a whole mission.

## 0.1.59
- Portau: while a card is going down, Heimdall waits for the table instead of showing advice for the turn just played (for a few seconds after each play it advised trading the card just placed).

## 0.1.58
- Portau: once your lead is safe (your opponent can't catch up even scoring every open slot at its best), Heimdall advises no more trades, and with no card to place it advises the free 'Trade all & end turn'. In 40,000 simulated games against the House it won 0.7% more often and lost no game it won before.

## 0.1.57
- Portau: Heimdall says what kind of play it advises: offensive (the most points this turn), defensive (keeps your opponent off a slot it could score on) or setup (fewer points now for a better play later), and why.

## 0.1.56
- Portau: after 'Trade all & end turn', Heimdall keeps counting turns right (it read the next turns and hands wrong).

## 0.1.55
- Portau: Heimdall no longer trades for a card that would only take back a Joker with nowhere left to go.

## 0.1.54
- Portau: Heimdall trades a card only when a new one is worth a full point; in 10,000 simulated games per setting this scored higher.

## 0.1.53
- Portau: Heimdall no longer advises trades before the card that ends the game, stops calling a card locked when it was drawn last turn, and no longer mistakes a card just placed for a Joker.

## 0.1.52
- Portau: Heimdall reads more cards right (an 8 was often read as a 6, a 4 as a Q).

## 0.1.51
- Portau: Heimdall spots a Joker on the board from A to 10 as soon as it lands (a Joker there has picture art), so its advice about taking Jokers back is right.

## 0.1.50
- Portau: Heimdall counts every card the opponent can trade for in the endgame, no longer values a Joker left in hand once the board is full, and keeps a Joker on the board marked as a Joker.

## 0.1.49
- Portau: Heimdall reads more cards right (a 5 was often read as a 3, a K as a J), and counts a Joker in your hand as filling a slot, so it no longer trades cards that couldn't help.

## 0.1.48
- Portau: Heimdall tells the House's red Jacks from Jokers and reads more cards right, and trades a card only when a new one could fill a slot your hand can't.

## 0.1.47
- Portau: the card reader is taught from a game against another player, so more cards in your hand are read right (an 8, 10, 6, 4 or 2 was often read as another rank).

## 0.1.46
- Portau: the card reader is taught from another game, so cards it often misread there in some colours (a 2, 3, 5, 8, A or 10, read as a K, J, 6 or Q) are read right; the advice no longer suggests a trade at 0 points, which the game refuses, and suggests no more trades than your points allow.

## 0.1.45
- Portau: the card reader reads every card by the rank in its corner (Jokers too, in both hands and on the board); the table's turn is followed on the screen when the game's log is late; the advice weighs the cards your opponent can draw, so a 7 only you can fill is taken now rather than held.

## 0.1.44
- Portau advice: at a Fornax casino table Pantheon reads the board and both hands off the game window, follows each placement and trade in the game's log, and shows the turn's advice over the game and in Heimdall: which dead cards to trade first, which card to put where and what it scores, and any midpoint it would open for The House.

## 0.1.43
- Heimdall follows Fornax's own missions. Racket: each district, the chips delivered (per delivery and per district), districts cleared and the extraction. Mayhem: destruction points, each danger level with its hit squad (an alert), squads killed and the extraction. Void Cascade on Fornax is recognised from the start and shows the pillars the Thrax corrupted.

## 0.1.42
- Heimdall names the Fornax Ante challenges as the game's Fornax Ante screen does: hub, rank and task ('Elder Rustgarden Ante 5: Kill Vomvalysts' rather than 'Junkyard node E'), for Lastbloom Lounge, Manifold 90-BF and Elder Rustgarden. Where the screen gives a target, the Challenges card shows your count against it ('40/100'). Ranks already finished show no target, since the screen then shows only their upgrades.

## 0.1.41
- Heimdall's Challenges card adds each challenge's count so far from your account file ('Casino node B: complete (12 steps this mission) · 350 in all at the account read of 21:10'), with when the file was read, since the count can be from before the mission. The file has no targets, so none are shown.

## 0.1.40
- Heimdall follows your challenges as the game shows them: each step of a Fornax node challenge or a Nightwave challenge as its pop-up comes up ('Casino node B'), each one finished, and a bounty's own challenge ('Kill Eximus (easy)') and when it is done. A Challenges card sums them up for the mission, and the timeline lists each step. The game's log gives no counts or targets, so none are shown. A mission the log names only by its node now shows its place in words.

## 0.1.39
- Alerts over the game now show. Since 0.1.36 the helper's first look at the screen stopped with an error (a flag read before it was ever set), so no alert came up over the game, and the boss health bar, the mission panel's numbers and teammates' reactant were never read either. All of these work again. A new check loads the screen reader in a fresh helper, as it starts for real.

## 0.1.38
- Heimdall's labels for the Fornax missions: a bounty is named in words ('Bounty: Kill Black Rain Enemies', not the game's language key), the place is the node's name ('Racket (FORNAX)', not 'TauNode120'), Brysko's three exalted slots are labelled Exalted, an item the game data has no name for is written in words ('Brysko Hound Weapon'), and a down names the attacker's weapon in words ('with Soldato Quad Pistols') or, when the game gives only the enemy's body, just the enemy.

## 0.1.37
- Bind, Marrow and Rend now follow the Tau update's own notes. Bind (pull within 5 m, 1 m more a stack) and Rend (20% Health orb and 5% Energy orb a stack) are exact, each up to 10 stacks. Marrow takes the notes' 15%, up to 8 stacks and 80% at most across all enemies; how much each stack adds is not in the notes, so it stays marked as an estimate and says so. A weapon with no physical damage of its own (the Haalvu, a Grimoire) now makes no combination, as the notes say. Still estimates, since the notes do not say: whether the Tau damage becomes the new type, which physical mod decides when several are fitted, and what happens to a weapon's own Tau damage.

## 0.1.36
- Alerts over the game: when a teammate goes down, a boss or Black Rain comes, something you defend gets low, or a
  teammate is finding reactant faster, a short note shows near the top of the game for a few seconds. Clicks go
  through it. It shows with the game in borderless or windowed mode, not in exclusive full screen. Turn it off on the
  Heimdall page ("Alerts over the game"), where reading the game's screen can now be turned off too.
- Reading the game's screen at other screen sizes: checked at heights from 720 to 2160 and on 16:9 screens as well
  as wide ones. The boss bar, your reactant ring and the teammates' reactant counts read the same at every size; the
  objective panel's numbers mostly do, and a value is only taken when two looks agree.
- Teammates' reactant counts read more surely (the 6, 8 and 9 are taught too).
- Disruption: the conduit's timer shows on Heimdall's Objective card while a conduit runs.

## 0.1.35
- Heimdall (menu Live) is new: while you play (with reading the game's log on), it follows the log and shows the mission or hub you are in,
  the squad with its downs, revives and players who left, companions, the objective's progress, gear affinity,
  fissure relics, bosses, Black Rain, the screens you opened and a timeline of what happened.
- Each mode's progress from the log: Survival's clock and capsules, Defense waves, Mobile Defense terminals, Void
  Cascade pillars, Disruption, Void Flood, Void Armageddon, Mirror Defense, Interception, Alchemy and the Netracell;
  also the Doppelganger, Gruzzlings, enemy Necramechs, your Necramech's cooldown, Focus orbs and an Acolyte that gets
  away.
- While Warframe is in front, Heimdall also reads a few things from the game's screen, never keeping a picture: a boss's health bar (health left, shields, status damage still to come, and when it can't be hurt); the
  objective panel's numbers (life support, a defense target's health, the exodampers, Interception's points,
  Alchemy's conversion, the Netracell alert level); and in a fissure, your reactant and each teammate's.
- Alerts when something you defend drops to 75%, 50% and 25% of its health, and a stronger one under 20%. In a
  fissure, Heimdall tells you when a teammate is picking up reactant much faster than you ("... is where the
  reactant is").
- Trades with players and purchases from vendors are followed as they happen and listed in Heimdall (never a
  partner's name).
- Screen reading is taught at one screen size so far; at other sizes some numbers may not be read yet.
## 0.1.34
- Bounties are read from the game's log (when reading it is on): the bounty, its syndicate, tier and hub, and each
  stage's objective, when it was given, how long its fight took, whether its bonus was earned and the standing so
  far. A bounty's line in the mission records says what it came to.
- Lachesis has a Bounties tab: the records (fastest full bounty, most standing, most bonuses, the fastest of each
  kind of stage), grouped by bounty, hub, squad size, mode, loadout or Warframe; the bounties played, each opening
  to its stages; and each kind of stage over all of them. Squad sizes are always kept apart.

## 0.1.33
- Fixes 0.1.32: a game session with a Recall mission was saved under the name of a Prime met in it instead of the
  player's, so none of that session's missions reached the mission records. Sessions saved that way are read again
  with the player's name (the one the other sessions share).

## 0.1.32
- The Dark Refractory's Recall missions are read from the game's log (when reading it is on): each objective in
  order with its time (the game picks them), the Commandeered Primes sent in during them, the Focus school and its
  upgrades, the war timer, and the finale round by round with its Primes. A Recall's line in the mission records
  says what it came to.
- A MISSION RECORDS button on the Perita Rebellion opens every Recall run on one page, in five tabs: Bests (fastest
  run, most objectives, fastest finale, most Commandeered Primes, fastest time for each objective), Runs (sortable,
  records marked), Objectives, Primes and Loadouts. Runs can be grouped by squad size, Recall, Steel Path, Focus
  school, saved loadout or Warframe, with squad sizes always kept apart. Runs from before this version count toward
  totals, times and loadouts only.

## 0.1.31
- The Perita Rebellion's Focus School bar shows each school's own symbol (Madurai, Vazarin, Naramon, Unairu,
  Zenurik), as the game does, instead of the mod polarity of the same name.

## 0.1.30
- Pantheon notices what you buy from vendors (when reading the game's log is on): what, when, at which shop, and for
  relic packs how many (one card reveal a pack). It is priced from the shop tables, or with the game's own price
  when the game asks it in words (Eleanor's Coda weapons). Seshat's Income and spending tab lists the purchases with
  totals per currency, and Muninn lists those since AlecaFrame's last copy. Seen so far at Roathe, the syndicates,
  Teshin and Eleanor; other vendors may need a look at their log lines (one helper update).
- The Void Relics screen has a NEW tab: what came in between AlecaFrame's copies, batch by batch, where it came from
  (vendors, missions, a trade, or mixed, from what the game's log saw then), what was bought, and whether every pack
  card is accounted for (three a pack, each a relic or Aya). New relics carry a "+n NEW" mark until marked seen.
- The Void Relics search also finds relics by what they drop. A FILTERS panel adds refinement, vaulted or not (what
  Varzia sells counts as not vaulted), Prime set, how many owned, recently added (from vendors or missions) and
  "rewards I still need"; each filter in use is a chip that removes it. New sorts: recently added, rewards still
  needed, Ducats a run, the rare reward's Ducats, and era. A view (era, search, sort and filters) can be saved under
  a name.
- Marie's card on The Descendia shows the game's own open picture of her.

## 0.1.29
- Between AlecaFrame's copies, Pantheon now follows the game's own log (when EE.log reading is on): The Descendia's
  checkpoints, Sortie and Archon Hunt missions, Steel Path incursions, Maroo's and Clem's weeklies and elite alerts
  count as soon as you finish them, and item ranks include the affinity the game logged (marked "from the game's
  log", an estimate until AlecaFrame's next copy, since the log does not show a Forma). The log only adds what came
  after the copy, never lowers it, and a newer copy always takes over. Muninn lists what the log added.
- Play sessions read from the game's log were not matched to an account whose name carries a platform symbol, so for
  those players the Archimedea screens showed no loadout options, and trades and the "newer than the copy" note were
  missing. They are matched now (one helper update).
- The Descendia's tower pictures are stored without loss, so its stone keeps the game's fine detail.

## 0.1.28
- The Descendia is drawn from the game's own pictures, layer by layer: the rock wall, the lit tower, the crown and its light, the rings at Marie and Lyon, the closed base, the floor, the floating rocks and the game's 40-frame fire. Each starting point opens where the game's does, the screen opens on your deepest unlocked start, and claimed rewards show the game's white tick.
- Only the next reward to claim is open; the later ones keep the game's lock pin.
- The Perita Rebellion's card no longer has a dark notch in its lower left corner.
- Settings > Look has a Performance section. The moving effects (sparks, embers, fire, glows and the theme's dust)
  can run at 30 or 15 frames a second instead of smoothly, and can pause while Pantheon is not in front; the
  re-created game screens can be scaled a lighter way. Each starts as Pantheon has always drawn; on The Descendia
  15 a second uses about 40 per cent of the CPU, and pausing almost none (one helper update).

## 0.1.27
- The Dark Refractory looks more like the game's: the hub's two portals are the game's own pictures, on a soft teal
  marble with the cyan shards that drift and flicker as the game's do; The Descendia's cards show the game's
  picture of The Precipice and, while locked, the chained cards of Marie, Lyon and Roathe; The Perita Rebellion's
  three Recall cards show the game's battle scenes.
- The Archimedea screens stand in the game's rooms: the Necraloid behind Deep Archimedea, Kaya Velasco behind
  Temporal Archimedea. Opening a screen no longer fades up from black: the room stays lit and the dark veil behind
  the panels sweeps in from the left, as the game's does. Pointing at an empty part of the screen no longer dims the
  panels.

## 0.1.26
- Muninn has an Archimedea tab drawn like the game's Deep Archimedea and Temporal Archimedea screens: this week's
  three missions with their deviations and risk variables, the Personal Modifiers, the countdown, the enemy level and
  the restrictions, all named as the game names them, with the game's tooltips. The Elite bar and the modifier and
  loadout diamonds count the Research Points as the game does and light the rewards you would reach; each screen's
  reward pools are listed. The pointer effects, the opening and the fire in the Research Points bar move with the
  timings measured on the game frame by frame. The helper reads the week from the world state (one helper update).
- The Archimedea screens use the game's own icons, cut from the game's screens: the mission glyphs, the Elite
  sigil, the clock, the restriction icons, the reward chests, the Peely Pix slot and the crest behind Search Pulses.
  The glyphs of four modes not seen in the game yet (Survival, Alchemy and Disruption in Deep, Exterminate in
  Temporal) come from the WARFRAME Wiki's screenshots. The rewards' Lanthorn, Vosfor, Peely Pak and Pix Chips are the
  game's own pictures of them.
- The Archimedea screens' loadout rows show this week's three suggested Warframes and weapons for you, with the
  game's pictures, and each row's Equipped Bonus in its tooltip. The game writes them only to its log (EE.log), the
  first time each screen is opened in a week, so they show once you have opened the screen in the game with mission
  tracking on; Pantheon keeps them for the rest of the week (one helper update).
- Seeing a Warframe update through is sturdier while the PC is woken for an expected update. The wake task runs again
  every 30 minutes until the wait ends, so a wake that failed gets another chance and Pantheon is started again if it
  is not running; it is removed once the update is seen through, so a PC put back to sleep stays asleep. In that
  wait, an update that did not go through is tried again after 20 minutes (three times), an update that shows no
  sign of work for 30 minutes is closed and tried again, and when the version DE's servers run cannot be read for an
  hour the launcher is started anyway, since it checks for an update itself. The optimize prompt is still only
  answered when the launcher shows it (one helper update).
- The 1999 calendar is drawn as the game draws Autumn: the tan days, the AUTUMN title and the strip of pumpkins,
  leaves and mushrooms along the top, checked against the running game. The Hex members' lines on each To Do are the
  ones the game gives this season (they change from season to season), the new To Dos (Ex-Eximus, Even the Odds,
  Electronic Waste Disposal) have the game's emblems, and November's Hex Overrides (Powered Shields, Copy & Paste and
  Dynamo Jump) have their names and what they do.

## 0.1.25
- Lachesis shows what each Defense, Disruption and Spy mission's objective came to: the wave reached and the
  enemies sent in, the conduits held (with rounds, Demolysts killed and the score), or the vaults cracked and
  failed; on the last mission, in a column of its own in the Missions list, and per mode (best and average wave, the share of conduits
  held, vaults cracked), with solo runs and each squad size kept apart. Defense and Disruption also show
  the reward rotation reached (A, B or C) and, in full, how many rewards of each. Read from the game's log
  on missions you host.
- The same for Survival, Excavation, Void Cascade (with the pillars used), Void Armageddon (with its rounds)
  and Alchemy: the rewards paid and each one's rotation, as the game's log writes them. Defense rotations now
  come every 3 waves, as the game gives them (two reward screens in a 6-wave run). Disruption counts lost
  conduits. A Void Fissure run lists the relic rounds, the squad's relics with their refinement and what your
  relic gave. The Alerts tab shows your bonus Warframe and weapons for the Arbitration, read from the game's
  log (each player gets their own). An Arbitration's Defense rewards go A, A, B, B, then C every time after.
  Disruption's reward each round now goes by the round and how many of its four conduits were held, as the
  game gives it (round 1 with all four held is B; from round 4 on, three or four held is C).
  Mission types the game names by code now read as the game does: Arena (it said Rathuum), Void Armageddon,
  Deception, Sanctuary Onslaught and Netracells.
- Muninn shows your slots per kind (held, free, bought), and a Ganesha goal whose kind has no free slot starts
  with freeing or buying one. Seshat and Ebisu show the trades left today; Ebisu also names the syndicate you
  are pledged to; Lugh shows unspent Railjack and Drifter intrinsic points and which next ranks they pay for.
  A full Warframe or weapon bin says what the market sells a slot for. Ebisu marks the pledged syndicate's card,
  and a card shows a free rank gift not taken yet or a Relay syndicate not initiated. Hephaestus's loadout
  side panel shows the config slots bought for an item and, for a weapon with a second mode, the other mode.
  These need one new inventory read after updating.
- Cosmetics (glyphs, palettes, UI backgrounds, skins and other store cosmetics) are named from DE's game
  data instead of showing their internal ids, and Endo stacks given as rewards are named by their Endo value
  ("400 Endo"). Both come from two more game data files, fetched with the next game data update.
- The last mission also shows how long it took to reach extraction. Mission tracking notes when the game
  committed the rewards, and takes the mission type and name from two more lines of the log when the usual
  ones are missing.
- Muninn has a Dark Refractory tab drawn like the game's: the Refractory with its two portals, The Descendia
  tower with this week's 21 Infernums (each one's mission, its Penance, the boss on the last), the rewards on
  their medallions with which you have claimed, the four starting points with what unlocks each, and the
  Normal or Steel Path switch; and The Perita Rebellion's three Recall memories with how often you ran each,
  the Focus bar with each school's Tauron Strike and Initiative bonus, and the Steel Path toggle. The tower
  comes from the world state; the rewards show once your account is read after you open The Descendia.
- The Perita Rebellion's missions read by name: "The Perita Rebellion" and, for its treasure hunt memory,
  "Ayatan Treasure Hunt".
- Lachesis has an Adversaries tab like the game's Codex list: your Kuva Liches, Sisters of Parvos and
  Technocyte Codas by kind, with a search box; each one's status, the Warframe that made it, its element,
  where it was born, when you met it, its rank and earlier owners. Each tile shows the game's own sigil for the
  kind, tinted by the element as the Codex does (a Coda, which has none, keeps a drawn crest). Their names stay in the game's Codex
  (Pantheon cannot read the tables the game names them from). Below: Requiem relics held, death marks on you,
  and weapons left with adversaries you gave up.
- Lugh has a Records tab: collections scanned, Simaris research, bounties finished by place and job chains,
  your Railjack crew's skills, Duviri runs and your Specters' gear. Hephaestus's companion page lists your
  Kubrows and Kavats with their traits (shown and hidden), size, imprints left and whether they are in stasis.
- Ganesha offers the things on your in-game Market wishlist as goals; none becomes a goal until you pick it.
- These need one new inventory read after updating.

## 0.1.24
- Trades read from the game's log (mission tracking) are more exact: copies of one item listed on several lines
  are added up, credits count as credits rather than an item, a mod's or arcane's rank is shown apart from its
  name, the platform symbols in some lines are dropped, and a cancelled trade is shown as cancelled.
- Seshat's "Get prices" is much quicker: Prime parts are priced from the daily list of Prime prices WFCD
  publishes (yesterday's average on warframe.market), one download kept for twelve hours, instead of one
  request a part. Parts the list doesn't have are still asked from warframe.market.
- Mission tracking marks a mission you leave with the menu's Abort as aborted (leaving a relay or other hub the
  same way still counts as just leaving).
- Mission tracking follows missions you join in progress (named from the game's cached mission name, and marked
  as joined in progress), and reads a mission's details when you are in someone else's squad rather than hosting.
  Both use the log lines other tools read from real logs; neither has been seen on a real log here yet.

## 0.1.23
- Archon Shards on weapons follow the game's rules more closely. A Violet shard's Primary Electricity bonus grows
  by 10% (15% Tauforged) for each Crimson, Azure or Violet shard fitted and combines with your mods' elements. A
  Violet shard's melee critical damage doubles when the Warframe has more than 500 energy (it says so when the
  energy isn't known). A Topaz shard's secondary critical chance counts when the enemy has Heat status. Shards
  that do nothing for the weapon in hand are listed apart.

## 0.1.22
- The home page's account card shows your glyph (the one you chose in the game, read from your account) and your
  Mastery Rank insignia beside the rank. Before the account is read again, it shows the Warframe with the most
  affinity, now named as such. The 52 insignia (ranks 0 to 51) come from the WARFRAME Wiki
  (`tools/data/update_mastery_insignia.py`).

## 0.1.21
- Next invigorations fills in your in-game name by itself: the name you last logged in with, from the game's log
  on this PC (when mission tracking is on). A name you type still comes first. The name stays on this PC.
- The weeks there are dated on your own clock (the reset is Monday 00:00 UTC: Sunday afternoon in the Americas).
- Fixed: Muninn's Connect (sign in at warframe.com to fill in your account id) always said you were not signed
  in: Pantheon misread the browser's list of cookies. It reads the id again.

## 0.1.20
- **Pantheon predicts the Helminth's invigoration offers itself** (Muninn > Helminth > Next invigorations), on this
  PC. It uses the game's published rule: the week, your in-game name and last week's three Warframes, over every
  Warframe in Digital Extremes' own game data. Pantheon refreshes that data when the game updates, so a new Warframe
  joins the draw by itself. Your name stays on this PC.
  - Why: browse.wf's prediction can miss a Warframe because its copy of the game data lacks Narin. Rolled over the
    current game data, the weeks it missed come out as the game offered them.
  - Each prediction is kept and checked against what the game offers when its week comes. Earlier weeks are worked
    out afterwards and marked as such. A wrong one, or a game-data change that alters a kept answer, is shown as a
    warning.
  - Asking browse.wf is now an optional second opinion, under "How this is worked out". Its answer is shown beside
    Pantheon's, with a warning if the two differ.

## 0.1.19
- **Muninn > Mods and Rivens is now the game's INVENTORY / MODS screen** (seen in the running game, 2026-12-06):
  - The counts line (TOTAL, DUPLICATES, RIVEN CAPACITY: the Rivens held of the most you may hold, 15, 30 more at
    Mastery Rank 30, and the slots bought or given), SEARCH, the game's 21 kind tabs with their icons (Warframe, Aura,
    Augment, Primary... Riven, Parazon, Tome, Duplicates, Incomplete), SORT BY with all eight of the game's sorts
    (Recent: newest first; Price: what each card sells for, lowest first) and FILTER (show maxed, rarity, polarity,
    game mode: universal, only cooperative, only Conclave).
  - Three rows of the game's compact cards that scroll sideways, each with how many you own, its drain and polarity
    and its rank; a mod's unranked copies, its copies at each rank, and an unranked copy installed in a build (with
    the game's mark under it) are separate cards, as in the game. Tome holds the Grimoire's Canticles and Invocations
    and Grimoire Rivens. Stickers, which the game's Mods screen does not show, are left out. A card pointed at opens
    as in the game. The game's FUSION, TRANSMUTE, SELL and DISSOLVE are words only: Pantheon changes nothing.
  - Arcanes, which the game keeps on a screen of their own, are listed under it.
  - Each tab holds what the game's does (checked tab by tab in the game): WARFRAME lists auras and augments too, a
    Riven is also under its weapon's tab (PRIMARY, SECONDARY, MELEE, ARCHGUN), DUPLICATES shows every card of a mod
    you have more than one of, INCOMPLETE every card of a mod with no copy at its top rank. A copy installed in a
    build, ranked or not, is a card of its own with the game's mark.
  - GAME MODE works as the game's: ONLY CONCLAVE shows the mods Conclave takes, marked as the game marks them (a
    diamond for both modes, crossed swords for Conclave only), ONLY COOPERATIVE leaves out the Conclave-only ones, and
    the counts line and the tabs follow the mode. Which mod is which comes from the wiki's mod data
    (`tools/data/update_conclave.py`).
- **The other re-created screens' tabs are the game's icons and do what the game's do** (checked in the game):
  - Foundry: the 15 kind icons and IN PROGRESS, the open one with its name. A weapon's parts are now under
    MISCELLANEOUS, as in the game (a Warframe's stay under WARFRAME); baits and Luminous Dye are under FISHING, the
    Dragon Keys under KEYS, Mutagens and Antigens under MODULAR. Helmets, skins and extractors get their names from two
    more of DE's files, read with the next game-data update.
  - Void Relics: the five era icons, the label naming the one open or pointed at, and COLLECTED and RADIANT for that era.
  - Nightwave Cred Offerings: the game's six categories with their icons (Mods, Appearance, Miscellaneous, Recovered
    Artifacts, Decorations, Weapons & Weapon Cosmetics), and the sort works (DEFAULT, NAME, PRICE).
  - Helminth: INFUSE's filters work (ALL, and INCOMPLETE: the abilities not unlocked yet); FEED's are the game's icons,
    and its sort works (NAME, COUNT, MOST FEEDABLE). The ability and resource pictures are now their full size, as in
    the game (they had been drawn at a third of it).
  - Hephaestus's mod tray (the upgrade screen's): the game's filter row over the cards, with only the kinds the
    fitting mods include (Aura, Augment, Exilus, each polarity), its label naming the filter open or pointed at, and the
    game's sort (NAME, RANK, DRAIN, POLARITY, RARITY; DRAIN first).
- **Mod cards wear their kind's own frame, as in the game:**
  - Antique mods their white, red or blue frame; the Grimoire's Canticles and Invocations their gold Tome frame; the
    Parazon's Requiem mods (Fass, Lohk, ...) their dark stone card, the antivirus mods (Anti-V, ByteRyte, ...) their
    cyan card and the Potency mods (Immuno Shield, ...) their portrait card. These frames are cut from the WARFRAME
    Wiki's card pictures.
  - Railjack avionics their chrome frame with its crest (WFCD genesis-assets' frame parts).
  - The Archon set mods (Amar's, Boreal's, Nira's) carry their set's crest, as the other set mods already did.
  - Rivens on the Mods screen wear the game's own Riven card: its crystal frame, crest, drain tab, MR and reroll bar
    and rank stars, folded to its top and bottom in the grid as the game does.
  - A spliced Riven (one with a stat only a Riven Splicer gives: Blast, Viral, Weak Point Damage, Status Damage and the
    like) wears the game's ice crystals over that frame, shimmering a little, and its spliced stat has a padlock before
    it and says so when pointed at.
  - The Tektolyst Artifacts' arcanes (Zid-An Asheir, Haras, Osbok, Sek-Eel and Uskos) sit on their own device, with
    their names (they showed as guessed names).
- **Rivens are named and read as the game shows them:**
  - Each Riven has its game name (the weapon's, then the Riven's own, as "Braton Vexitis"); its stats read as the
    game's card does ("+12.5% Fire Rate") where they read "+WeaponFireRateMod 18%".
  - Untouched veiled Rivens are counted, by kind (Melee, Rifle, Pistol and so on); before, only those with a
    challenge under way were.
  - A card's corner shows its drain and polarity as the game's does, and a veiled one its challenge.
- **Nightwave acts are named and show their progress again.** DE has taken its Nightwave file out of its public game data,
  so every act showed its game id ("SeasonDailyDeployAirSupport"), no standing and no progress:
  - Acts are now named from their game path, with WFCD's open names (warframe-worldstate-data, MIT licence), and from
    the wiki's Nightwave/Acts table for an act too new for those: "Air It Out", "Short Circuit", "Mission Complete XVII".
  - Each tile shows its standing as the game does (1,000 daily, 4,500 weekly, 7,000 elite) and an act under way shows
    how far it has come ("34/150"), with its bar filled to match.
  - Pointing at an act shows its name, standing and kind, its words ("Kill 150 Enemies with Electricity Damage") and
    its progress.
  - Kairos's act list gets the same names, and the matching icons appear for acts that had none.
- **Settings > Look > Re-created game screens:** "As in the game" (as before) or "In this theme". In this theme, the
  screens Pantheon draws as the game does take the theme's own panels, lines, text and accent:
  - the Helminth and Archon Shards, Nightwave, the Foundry and Void Relics;
  - the 1999 calendar with its Overrides and POM-2 windows, the Focus tree and the Plexus;
  - the upgrade bench, its mod tray and the REMOVE ALL question.
  Their layout stays the game's. Greens and reds keep their meaning, and the game's pictures are unchanged.
  `tools/make_game_themed_css.py` makes the stylesheet from those screens' own styles.
- **Condition Overload, Galvanized Aptitude / Savvy / Shot and the like now work as the WARFRAME Wiki's "Condition
  Overload (Mechanic)" page says, attack by attack** (its catalog of 201 attacks and its stance table ship with
  Pantheon; `tools/data/update_condition_overload.py` reads them again):
  - **Explosions:** an explosion no longer gets the bonus; only the enemy hit directly does (Ogris, Tonkor, Kuva Bramma,
    Acceltra, an Incarnon form's radial attack).
  - **Projectiles that multiply:** most projectile attacks the page lists multiply the bonus with Serration instead of
    adding to it (Arca Plasmor, Latron's and Paris's Incarnon forms: ×3.4 where it was ×1.91 with Serration and
    Galvanized Aptitude at three status types).
  - **Final multipliers:** where the bonus adds, Eclipse, Hall of Mirrors, Parasitic Link and the like no longer raise it.
  - **Charged shots and bows:** the bonus comes from the uncharged base (Cernos and Paris charged shots: 50%).
  - **Exalted weapons:** Artemis Bow takes it from 75 an arrow and Noctua from its fixed 200 and 2,500, not with Ability
    Strength.
  - **Stances:** a melee weapon's normal and heavy hits take the stance's share (Blind Justice: 58% on its neutral combo).
  - Status damage over time no longer takes the bonus: the game calls it "Direct Damage".

## 0.1.18
- **Cephalon Metis:** the local AI assistant has a name, Metis, everywhere it shows.
- **It answers more about your own things.** Questions it could not answer before now have a lookup:
  - **Your gear:** the mods and their ranks, aura, Exilus, arcanes and the Helminth ability in each config of a Warframe
    or weapon you own (with the ability it replaces), its Archon Shards, invigoration, rank and Forma, and which config
    the loadout you have on uses. "Which ability did I infuse on Dante?" names every config's.
  - **What each mod adds:** each mod, arcane and shard taken out in turn. A Warframe shows the health, shields, armor,
    energy and ability stats each one adds; a weapon, its share of the damage per second. It says which adds the
    least, and names the ones whose effect Pantheon cannot measure instead of calling them useless. It works on the
    build open on the Hephaestus page, or on the config in use on your own copy.
  - **The Helminth:** what to feed it now (or why nothing fits), its rank and secretions, which resources give less
    right now and when they recover, and this week's invigoration offers.
  - **The Foundry:** what is ready to claim and what is still building, with the time left.
- "This Warframe" or "this weapon" means the one open on the Hephaestus page.
- **Every Warframe ability checked** (291 across 72 Warframes) for what Pantheon's planner credits it with:
  - Damage rows with no damage type now count (Radial Javelin, Effigy, Danse Macabre, Sol Gate); things the wiki files
    beside damage no longer do (Naraemagi's Overguard cap was read as 18,565 damage a second).
  - Damage over time lasts its own duration, per-tick and per-half-second numbers become per second, and "per javelin"
    counts the javelins (Fusion Strike was 307,666 a second; now 11,300).
  - A cast, teleport or throw range is no longer the area hit, and a cone counts its share of the circle.
  - Armour, shields and health an ability gives count in survival (Night Form, Scarab Shell, Haven, Warcry, Renewal,
    Elemental Ward); dodging or redirecting gunfire (Elude, Turbulence) and drawing fire (Decoy, Molt, Mallet) count
    as damage avoided, on stated assumptions.
  - Toxic Lash, Day Form, Shooting Gallery, Prowl and Navigator buff your weapons; Provoke, Power of The Seven,
    Brightbonnet and Parasitic Link give allies Ability Strength.
  - Exalted weapons (Artemis Bow, Peacemaker, Exalted Solo) count their own damage.
  - A few abilities whose pages give no plain number (Fusion Strike's streams, Slash Dash, Kumihimo, Spores) count on
    a stated judgement, shown on the card.
- **Precision Intensify** (+90% Ability Strength for the 4th ability) now counts wherever Pantheon works out what an
  ability does, not only on the ability cards: the Warframe planner's measures (damage, crowd control, survival from
  the kit), the ability buffs a Warframe gives its weapons on the Hephaestus Warframe and Loadout pages, and Cephalon
  Metis' "what each mod adds", which names it "+90% Ability Strength for Final Verse only" (Dante's 4th ability, or
  the Helminth ability infused there). It adds to the build's own Strength, as in the game: 155% with it fitted
  makes 245% for that ability.
- The assistant gives no advice the lookups do not give, and says so when a config is not in use or a part cannot
  be measured.
## 0.1.17
- Checked against your account and the running game, and fixed:
  - **Archon Shards:** each shard sits in its own slot, as in the game. Before, a Warframe with one shard in the third
    slot showed it in the first.
  - **Foundry:**
    - A reusable blueprint (10 X Cipher and 98 others) reads "REUSABLE BLUEPRINT"; none did before.
    - A blueprint being built counts as used, as the game counts it (Forma: 3 in the account, 2 left).
    - Ciphers and other gear show how many you own.
  - **Companions:** all ten mod slots are read, in the game's order. The mods in a companion's last two
    slots were read last, after the other eight.
  - **K-Drive:** the K-Drive slot takes only a real K-Drive board. Your Atomicycle, which the account keeps in the same
    place, no longer shows there; the game shows NONE.
  - **Loadout tab:** a loadout that uses an empty config says so ("config E · no mods") instead of "pick a config".
  - **Helminth feeding:** the first feeding-log record after an update can't see shards taken out or abilities infused,
    so a feed there is only counted at its least. Before, it could be read as a feed of 15% and mark the resource red.
  - **FEED:** a resource the Helminth wants shows the game's green arrow. The planner no longer says "mark it".
  - **Octavia's Amp** adds to weapons beside Serration (the base damage mods), as the wiki says, not as a multiplier
    of its own.
  - **Conditions:** Melee Exposure and Strain Infection need a melee weapon. Fractalized Reset, Eject Magazine, Lock
    and Load and Tactical Reload need a weapon that reloads. Blood For Ammo needs a gun. Eximus Advantage and Deadly
    Maneuvers need a gun for their headshots.
- **Helminth:** the panel's head reads "15TH METAMORPHOSIS" with VIEW UNLOCKS, as in the game. VIEW UNLOCKS opens the
  list of every rank, ticked when reached, with what each unlocks (the wiki's Metamorphosis table). Pointing at a
  secretion shows the game's own words for it.
- **Phone alerts:** a new switch, "Also tell me when something in my Foundry is ready to claim" (Kairos > Phone
  alerts, off unless ticked): one alert per build when its time is up.

## 0.1.16
- Muninn's game screens, checked again in the running game:
  - **Archon Shards:**
    - The stats panel uses the config the Warframe has on in the loadout you have on, not its first saved config.
      The page opens on that Warframe.
    - Every filled slot has the same red-orange bars; only the middle takes the shard's colour.
    - An empty slot is a plain navy hexagon.
    - Under each filled slot sits its colour's emblem, faint and large.
    - In a bonus, the numbers are white.
    - Pointing at an embedded shard shows the game's card: what taking it out costs. That is 15% of one secretion,
      or 30% for a Tauforged shard (Crimson: Oxides, Amber: Bile, Azure: Synthetics, Emerald: Biotics, Topaz:
      Pheromones, Violet: Calx). The card shows how much of that secretion you have.
    - Picking an embedded shard shows the game's question before it comes out. Pantheon removes nothing.
  - **Helminth:**
    - The ability count matches the game's (80 abilities). Nokko, Oraxia and Uriel each give one ability, not four.
    - FEED lists the secretions in the game's order: Oxides, Calx, Biotics, Synthetics, Pheromones, Bile.
    - FEED knows what each resource feeds, from the WARFRAME Wiki's table: 111 resources and the Sentient ones.
      - Pointing at a resource shows its secretion, how much one feed takes and how many feeds you hold.
      - The secretion filters work: All, the six secretions, and Sentient Appetite.
    - **Feed planner** (new, under the FEED screen): for each secretion it picks the resource you can feed most
      often, and says how many feeds fit under 100%. It counts each feed at the most it can give, so the plan never
      wastes a resource.
      - Two more resources are offered to spread the feeds out.
      - When a secretion is nearly full, it says so. It also names the resource that fits if the game shows no arrow
        on it.
      - It lists the Sentient Appetite resources you hold.
      - The picks are starred on the screen.
      - It puts the Helminth's appetite first. Your account file does not say what the Helminth wants, so Pantheon
        works it out from your imports:
        - Every resource starts wanted. When an import shows a secretion rose while a resource that feeds it fell by
          a whole number of feeds, Pantheon counts it as a feeding.
        - It first takes off what the foundry builds you started used, and what a vendor purchase cost in that
          resource.
        - The secretion's change has to agree. It allows for what a shard taken out (15% or 30%), an infused ability
          or an invigoration spent from the secretions in the same import.
        - It measures what each feed gave when it can tell, and takes the resource a step lower for each feed. A
          24-hour timer then starts. When it runs out, the resource goes a step back up, and another 24 hours start
          until it is green (wanted) again, as in the game.
        - The helper keeps a log of every import where a secretion changed (`feedings.json`). It holds the foundry
          builds started, the abilities infused and the shards taken out. Pantheon notes feedings from the first such
          import after this version.
        - "Feedings Pantheon found" lists them, and any resource drop it did not count, with the reason.
      - An arrow at a tile's top right shows a resource Pantheon found fed: a dash for no arrow, red for tired of
        it. Pointing at it shows when it goes a step back up. A resource with no arrow there is wanted.
      - The planner picks the resource the Helminth wants most, and never one it is tired of. Among equals, it takes
        the one you can feed most often.
      - Each pick also names what to feed instead if the game shows no arrow on it.
    - Pointing at the Helminth's XP shows its rank.
  - **Foundry:** the extra tab while something builds is named IN PROGRESS, as in the game.
  - **Nightwave:** the permanent weekly acts (Mission Complete XVII and the like) find their icons and are labelled
    Permanent Weekly.

- **Boosters:** the boosters list starts with "N Items Ready To Claim", as the game's notices do: Foundry builds that
  have finished but are not claimed yet, as AlecaFrame last saw your account. A red pip on the boosters icon marks a
  newly finished item; opening the list clears it.
- **Boosters:** like the game's notices icon, the boosters icon turns through what it lists, one at a time: Foundry
  items ready to claim (the game's own icon), then each running booster and blessing. Each shows for about 4.4
  seconds, then fades out and the next fades in. With motion turned down in Settings (or by the system) it stays on
  the first.
- **Boosters:** you can no longer add a booster by hand. Pantheon shows your boosters and blessings from your
  account, and the event boosters. Boosters you had entered by hand are cleared.

## 0.1.15
- Muninn has two new tabs that copy the game's screens, as seen in the running game:
  - **Foundry**:
    - Every blueprint you own is a card, as in the game's Foundry: the item with its OWNED and MASTERED marks, what
      it takes (what you have against what it needs, with a tick when there is enough), the credits, the build time,
      blueprints left (or REUSABLE BLUEPRINT), then BUILD or NOT ENOUGH COMPONENTS. A card shows "BUILDING" with the
      time left, or READY TO CLAIM.
    - The game's tabs (Ready to Build, Warframe, Primary, ...), search, and its four sorts.
    - Pointing at a card shows the item's description and the names of what it takes.
  - **Void Relics**:
    - The relics you own as the game's tiles, each with its count and refinement.
    - The era filters, COLLECTED and RADIANT counts, the game's three sorts, and search.
    - Picking a relic shows its six rewards by rarity, each with its chance at the refinement you choose, how many
      you own and its Ducats, plus your Void Traces.
  - Pantheon builds and refines nothing; it only shows.
  - A blueprint being built shows the game's progress bar: the time left, the percent and the rush price. When it is
    done, it reads READY TO CLAIM. While something builds there is a BUILDING tab. A quest you already have reads ITEM
    ALREADY OWNED.
- Muninn copies three more of the game's screens:
  - **Nightwave** (a new tab), laid out like the game's on the same scaled full screen as the Helminth:
    - **ACTS:** the season's bar (its emblem, your rank in its diamond, the name, the standing to the next rank, the
      sound wave and the Nightwave logo); the PRESTIGE TIERS row of reward tiles with their wings and rank diamonds
      (reached ones edged red and ticked, the rest locked), scrolled to your next rank; and the DAILY/WEEKLY ACTS
      grid: each act's tile with its kind, its emblem, its standing, the time left and its bar, done ones in the
      game's gold with a tick.
    - **CRED OFFERINGS** (its button) opens the game's store page: the wares always on sale as the game's tiles
      (what you own with a tick, or the price in Cred; mods as their cards), with kinds, search, the time to the
      weekly refresh and HIDE OWNED.
  - **Helminth**, at the top of the Helminth and Focus tab, with the game's HELMINTH and ARCHON SHARDS tabs:
    - **HELMINTH:** every ability the Helminth can infuse, with its icon. Locked ones are dimmed until you subsume their
      Warframe, and "INFUSED IN" marks the ones in use. Pointing at an ability gives its words, energy and augments.
      Search and the unlocked count are there too, with the six secretions as round marks with their percent, and this
      week's Invigorations.
    - **ARCHON SHARDS:** a Warframe's five hexagonal shard slots with each shard's bonus, the shards you hold per colour
      (plain and Tauforged), and each colour's bonuses on pointing.
  - The Helminth screen is laid out like the game's: every piece is at the game's measured place and size on a full
    screen, scaled to fit the page. It has the game's long hexagonal tabs, the Metamorphosis emblem, the ability tiles,
    and the Invigoration diamonds over a band with ten diamonds counting Invigorations towards the Override. The
    shard slots are nested hexagons in a shallow W joined by thin lines, and the shards lie on the game's diagonal.
    Tauforged shards look as they do in the game: smooth, glowing and whiter, with the game's own wisps and gleams
    over them, where plain ones stay crisp and cracked. Their bonus carries the game's Tauforged mark, and
    the counts sit under each colour's emblem. The Warframe's stats panel shows its first saved config with its
    shards. FEED HELMINTH opens the feed page: your resources, and the six secretions in rings filled to their
    percent.
  - Pantheon feeds, infuses, fuses and claims nothing. These screens only show.
- The game's menus move with the pointer as an immersion effect; Pantheon's copies stay still.
- Nightwave acts show their own emblems, as the game draws them (from the WARFRAME Wiki's Nightwave Acts page),
  red-orange, or gold once done.
- Arcanes are drawn on the device of their rarity wherever Pantheon shows one (the Nightwave tiers, Mímir, the shops,
  and so on), as the game draws them. Before, only the arcane's symbol showed, with no background.
- The 1999 calendar shows a finished season the way the game does, as seen in the running game with all of Summer done. The date is the season's last day, every day of every month is grey and none is today, and each month's tab is a page with a green tick. Clicking a day shows nothing. The right panel shows the next season instead: its sprites (Autumn's pumpkins ripening), its name, the time left, "TO DO LIST COMPLETE!" and its two lines. The taskbar holds only the apps. Done days lose the green ✓ that Pantheon had drawn, and their pictures go fully grey, as in the game. The OVERRIDES button's text is black once an override has been taken.
- The calendar's OVERRIDES button opens the game's Overrides window over the calendar, as seen in the running game. The window shows how many overrides you have taken from each Hex member and the total. Under that, your overrides are in two lists, HEX BOOST and HEX FACTOR. Point at one to see its member's portrait, its name and what it does. The close box shuts the window.

## 0.1.14
- The 1999 calendar's Pom-2 has its Settings, as in the game: the tools in its taskbar open POM-2 Settings, where you pick one of the game's four desktop backgrounds (the grassy hill, the ship's wheel, the Hex mascot, the keyboard). Pantheon remembers your pick; the game keeps its own where Pantheon cannot read it.
- Hephaestus's upgrade screens look and behave more like the game's Arsenal:
  - The mods under a build are the game's collection: their cards in two rows that scroll sideways (the mouse wheel scrolls them too), with arcanes after the mods.
  - A card you point at, in a slot or in the collection, grows into its full card in place, as in the game.
  - While you drag a mod, the slots whose polarity it does not match show that polarity in red, and the slot under the pointer shows what the mod would cost there (green when the polarity matches, red when it does not). What you drag is the mod's picture with its drain.
  - Empty slots are panes of frosted glass with their polarity in the corner.
  - The capacity bar shows what is left, as in the game: full on an empty build, shorter with every mod.
  - The same on the other parts of a loadout: the Companion (and its weapon or claws), Archwing and Necramech, the Operator's Tektolyst artifact (its mods and arcanes) and the Railjack's Plexus show their mods as cards in the same collection, with glass slots and cards that grow when pointed at. The Railjack's Plexus now takes mods by drag and drop too, each into a slot of its own kind (an aura only in the aura slot, a Battle mod only in a Battle slot); clicking a slot still opens it for its rank. The mods shown for each config on the Loadout tab grow when pointed at too.
  - Each kind of gear has the game's own layout, checked against the running game: an Archwing's eight slots in two rows of four, a Necramech's twelve in three rows of four, a companion's ten in two rows of five. A beast's claws have the game's posture slot over their eight (the postures are in their tray; a posture is saved with the build and does not change the numbers). A companion's weapon's mods are in two rows of four.
  - An Arch-gun has no Exilus slot and the game's two arcane slots, Primary and Secondary, each taking its own kind of arcane; the second one is counted in the numbers and kept with saved builds. An Arch-melee has its eight mod slots only.
  - The Railjack's Plexus has the game's three tabs: Integrated (the aura slot on the left of the eight Integrated slots), Battle and Tactical (three slots each), each showing how many of its slots are filled; the tray shows the open tab's mods.
  - On the Operator tab the Operator's arcanes come before the Amp's, as in the game, and both are tiles with the arcane's picture, filled from a tray of arcane cards by drag and drop or a click (the lists they replace are gone).
  - The Plexus's Battle and Tactical slots each take one type, as in the game: Defensive, Offensive, Super, in that order, each slot and each card wearing its type's mark.
  - An Arch-gun's PRIMARY and SECONDARY arcane slots take what the game's own lists offer (13 and 17 arcanes; no Primary Plated Round or Akimbo arcanes). A share code carries both arcanes.
  - A Helminth Charger's claws show their UNIQUE TRAIT, Toxic Injection, in the game's words (the other beasts' traits are in neither the game data nor the wiki, so they are not shown yet).
  - A changed stat reads as the game writes it: "370 ▸ 740", the number with nothing fitted, an arrow, the number now (Warframe and weapon tables).
  - The config in use is red-orange in the config tabs, as in the game.
  - Every mod screen has the game's REMOVE ALL, which asks first in the game's own question box (gold lines out to both sides, OK and CANCEL). It takes off the mods, aura, Exilus mod and stance; arcanes and shards stay.

## 0.1.13
- The 1999 calendar uses Roboto, bundled with Pantheon, so its text matches the game's exactly.
- Its prizes carry the game's names, pictures and tooltips: the calendar's own packs (Arcane Enhancements, Arcane Enhancements: Double Pack, 2000 x Kuva, 6,000 Endo) no longer show guessed names or broken pictures. A prize tile turns yellow when pointed at, and its tooltip gives the item's words, as in the game.
- The calendar fits the page: it no longer showed at full size with a scrollbar when its tab was opened.
- The day pictures no longer carry bits of the game's day numbers.

## 0.1.12
- Kairos has a 1999 calendar tab that copies the game's Pom-2 calendar, down to its colours, its graphics and the desktop behind it (close the window, open it again from the taskbar): the season's months with a picture on each event day, the days you are past in grey and today framed. Click a day for its To Do (named as the game names it, with your count), its prizes (marked when a goal needs one), its Hex Overrides (whose they are and what they do) or whose birthday it is; *Overrides* lists the ones you took this year.

## 0.1.11
- Events and operations read as the game names them: "Thermia Fractures", not "Heat Fissures Event Name"; the Tau operations are named too ("Operation: Blood of Perita", "Epoch Operation: Taubound").
- A reward on the world pages (Baro, invasions, alerts, events, the Circuit) that the game's lists do not name yet gets its guessed name, marked "(guessed)", instead of its code in words.
- The boosters icon now shows your own boosters and Relay blessings by itself, read from your account: Affinity, Credit, Resource, Resource Drop Chance and Mod Drop Chance Boosters, and the Affinity, Credits, Resource Drop Chance, Damage, Health, Shield and Iceblade of Narin Blessings. Each shows the game's own symbol, its name and the time left; click the name to see what it gives and how it works. Entering a booster by hand is still there for one started since AlecaFrame last read your account.
- Every mission now says whether its haul was boosted, and by what: your boosters and Relay blessings, event boosters and any you entered by hand, with their symbols. The Last mission card names them; the mission list shows their symbols (named when you point at them). A booster that ran out during the mission is marked as covering only part of it. Missions played before this version are not judged.
- Boosters read alike on every page ("Double resources picked up", "Double resource drop chance").

## 0.1.10
- New things the game's own item lists do not name yet get a guessed name, worked out from how the game names the things it already knows, and marked "(guessed)" wherever they appear. Mimir's "After a game update" lists every such thing you hold, with its guess and how sure it is.
- Mission types read as the game names them on every page: Spy missions no longer show as "Intel", and Interception, Hijack, Defection, Disruption, Exterminate and Legacyte Harvest are named right.
- Sortie conditions, Sortie bosses and factions read as the game names them ("Enemy Elemental Enhancement: Heat", "General Sargas Ruk", "Infested", "The Murmur").
- Simaris's daily target is named by the enemy's name.

## 0.1.9
- Things your account holds that the game's own item lists leave out now show by name: the 25 Peely Pix from Temporal Archimedea, the Legendary Core, the Jordas Golem key, the Vay Hek Frequency Triangulator blueprint, the Kaithe, the Plexus and the old sentinel precepts (Swift Deth, Striker, Warrior).
- The Helminth's ability blueprints are named after the ability each one gives, such as "Shuriken (Helminth ability)".

## 0.1.8
- Overframe: a build link from overframe.gg can be pasted into Hephaestus and its mods, arcanes, slot polarities, Helminth ability, Valence element, Incarnon evolutions and riven come in; any saved build can be turned into an Overframe link. A whole loadout link works too: every item in it comes in with its own build, and a loadout can be sent to Overframe the same way. Exalted weapons, Hounds and MOAs and beast claws are included.
- Hephaestus, Railjack tab: your Railjack's own Shield Array, Engines and Plating, where each part's rolls fall in its range, and the guns in their seats with their innate bonus; the ship's hull, armour, shields, recharge, speed and boost with the Plexus counted, and each gun's damage a second and shots before it overheats.
- Ganesha: the path, step by step, now has the quests and junctions on the way. A blueprint a quest gives comes after that quest, the quests before it you have not done and the junctions they ask; a resource that drops only on planets you have not reached asks you to reach one of them.
- Athena: a switch counts each enemy as its Eximus, with its Overguard, from the wiki's scaling rules.
- Cephalon: every page describes itself to the assistant, and asking for builds also finds the configs you made in the game.
- Seshat: a How long column for each goal, and on the Selling tab the Endo your Ayatan treasures are worth, filled or not.
## 0.1.7
- Focus: once you have a school's Tektolyst Artifact, its tree shows the game's own larger background, as the game does.
- Focus: pointing at a way plays the game's hover: the way turns red-orange, its icon grows a little, and a pale smoke is painted on behind it in layers.
- Fixed: the Focus tree backgrounds were missing from 0.1.6's download.

## 0.1.6
- Hephaestus: a weapon's Unique Trait is shown over its mod slots, where the game's upgrade screen shows it, with the trait's name when it has one. Most are in the game's own words, read in the Arsenal; for the rest the box gives the wiki's notes and says so.
- Focus: the ways' icons are updated.

## 0.1.5
- Companion tab: every companion's weapon is modded right under its own mods. A Sentinel or a MOA picks from the Sentinel and MOA weapons, which both carry (a Verglas on a Carrier or a MOA alike); the Deconstructor is the Helios's own, and a Helios carries the others too; a Hound picks from the Hound weapons. A beast's weapon is its claws, with eight slots for the Claws mods. The weapon and its mods are saved with the companion's build, and a loadout's companion, companion weapon or Claws slot opens it there. Companion weapons left the Weapon tab.
- A robot's weapon can be saved on its own as a weapon build, apart from any companion: it is on the Saved builds tab, can be shared as a code, and any companion that can carry it offers it.
- Kitguns and Zaws are known as yours everywhere: the Weapon tab shows your configs, the weapon planner, Omoikane's upgrade ladder and Seshat's config list take them. A saved build or share code of one opens on an account without those parts.
- Focus: only the ways you have unlocked count; with none unlocked, or no list of them, nothing is counted.
- Operator tab: Unairu's artifact (Cogron) was checked in the game: its slots are in the order Pantheon draws them.

## 0.1.4
- Hephaestus: Kitguns and Zaws checked against the game's Arsenal. A beam Kitgun fires 12 times a second, Rattleguts holds what the game shows, and a Zaw takes its heavy, slide and slam attacks from its class.
- Beast claws: a Kubrow's, Kavat's or Helminth Charger's claws are on the Weapon tab with their own mod screen (claw mods only, no stance).
- Operator tab: each Tektolyst Artifact's slot screen is laid out as in the Arsenal, and the artifact's mods keep the slots you gave them in the game.
- Focus: the Warframe tab shows what your Focus school gives a loadout (armor, Ability Strength, energy regen, casting speed and more) and lets you pick another school. Phoenix Talons, Killer's Rush and Void Stalker can be ticked as weapon buffs, and the loadout line and Omoikane's planner scores count the school.
- Casting speed: the Warframe tab has a Cast speed row, from the school and from mods that give it.
- Focus trees: the Operator tab and the Focus slot show each school's tree of ways as in the game, with the game's icons, the ways you have unlocked lit, and the ways each way gives when clicked.

## 0.1.3
- Hephaestus: Kitguns and Zaws have full numbers, worked out from their parts with the WARFRAME Wiki's part table; yours are on the Weapon tab and open from a loadout slot, and they take Kitgun or Zaw arcanes.
- Operator tab: the Tektolyst Artifact is a slot screen (five mod slots and an arcane slot, filled by dragging or clicking). The Loadout tab has an Operator tab with your Amp, artifact and arcanes, and a button that opens them on the Operator tab.
- Weapon numbers: Cathode Grace, Grave Spirit, Electric Shield (guns) and Overdrive count as crit buffs; an Adarza Kavat's Cat's Eye adds its critical chance. Tau and Void statuses are counted, and the Electricity status when Magnetic breaks shields.
- Add a build from text: reads ranks after a mod ("R8", "Rank 8", "(8)", "8/10"), a polarity on a mod's line, arcanes, and on a Warframe its Archon shards and its exalted weapon's mods. The Forma planner counts Jade's second aura slot and lists exalted weapons as items of their own.
- Kairos: a second tick box (off at first) sends a phone alert once per rotation when a rotating shop has wares you lack. A vaulted relic Varzia sells this rotation says "Varzia sells it now".
- Ebisu, Nightwave: the season's rewards are one sideways row that goes on into the prestige ranks, starting at your next reward.
- Update warnings now also cover passives, mods, arcanes and weapons with hand-written rules, and the status cards; new places, factions and missions are learned from the world state.

## 0.1.2
- Ebisu, Standing: the Open shop buttons line up on every card. Cards in a row are the same height, and a card grows only when its text needs more room.

## 0.1.1
- Ebisu: every syndicate and vendor shows its own picture (dark ones on a light tile), on its card, its shop, in search and beside standing prices.
- Ebisu, Standing: all cards are the same size. Trade-ins, currencies and a card's notes are small buttons that open over the card.
- Ebisu, Shops: right-click a category's symbol to leave that category out of All; right-click it again to bring it back.
- Ebisu, Nightwave: redrawn. The season's rank and creds side by side, and the rank rewards as cards with pictures, ticked when reached and the next one marked.

## 0.1.0
- Ebisu's shops now work like the Syndicates & Vendors tool's. Every syndicate and vendor (Baro, Varzia, Teshin and the rest too) has a card on the Standing tab that opens its shop, with how much of it you own.
- Shop tiles: symbols down the side for the kind of item, tradeable, built (blue) or not yet (grey), reusable blueprint and mastery (gold when mastered); badges for the rank needed, NOW or ? and the buy limit; prices with each currency's picture; a tick or a count in the corner and a link to the item's wiki page. Green when you own it, blue when you have what a blueprint makes. Click a tile for your mod copies at each rank or what a blueprint builds.
- Shop screens: your rank and standing in a line at the top; vendors with their currency and a count; category tabs (Mods, Weapons, Cosmetics, Decorations and more, plus Tradeable and Rotating); Accepts (the trade-ins it takes, and what you hold); a currency button with every currency the wares cost; one summary line, live countdowns, and when buy limits reset.
- Search finds shops, vendors, trade-ins and currencies too, ranks the item's own name first, forgives plurals and small typos, finds augments by their Warframe, and takes several searches separated by commas. A list under the box suggests items as you type; the category symbols browse a whole category; a result opens its shop at the item.
- Hide an item everywhere (in shops, search and Can buy now), or a whole category from All; kept for your account, with a Hidden list to show them again.
- Kairos: Shops this rotation, with what each rotating shop has on sale and what you lack. The new syndicate items notice opens the shop that takes an item.
- Coda and Tenet weapons show this turn's element bonus, which players report on the WARFRAME Wiki (read at most every two hours; Settings > WARFRAME Wiki turns it off).

## 0.0.9
- Armor and other stats: a number the game writes with a thousands comma, such as Arcane Tanker's and Arcane Ultimatum's "+1,200 Armor" at rank 5, is now read whole. Before, Pantheon counted only "+200".

## 0.0.8
- Warframe updates, waking the PC: a wake that was set before Pantheon updated itself now starts the new version of Pantheon, not the old one, and Pantheon moves the wake over to its new version.

## 0.0.7
- Every page redrawn with pictures: rings, bars, cards and figures in place of long lists. A new **Today** page brings the next reset, the day's rings and the closest goals together; goals can be dragged into order.
- Hephaestus: the Build page leads with three damage figures, each saying what it counts, and mods, auras and arcanes can be dragged on every build. Warframe and companion mods show what they add to survival, energy and health; shields, Overguard (Warframe by Warframe, with their augments and arcanes) and mod set bonuses are counted.
- Build check grades each weapon build on one enemy, a group, its reach and its status share.
- Settings has tabs, and a new **Update** tab: Pantheon looks on GitHub for a newer version every 6 hours, the Cephalon says so in the corner with a red mark, and with **Install updates by themselves** switched on it installs it, checked against its published checksum, and starts again on it. Your settings and account data are kept.
- A copy run from a development folder is named **Pantheon (dev build)** on its shortcuts, window and tray.

## 0.0.6
- Getting around: the six pages used most are in the top row, each with a few plain words for what it does. **All pages** opens every page sorted into five groups (Build, Goals, Now, Account, Reference), with a **Go to** box that finds a page by its name or by what you want to do. Ctrl+K opens it from anywhere, and the name Pantheon opens Home.
- Hephaestus: the row of tabs says what you are building, with Saved builds at its right end. A picked weapon is named in a strip, and its six views (Mods, Damage, Grade and cost, Check against the game, Hit check, Patch notes) sit under it; no view is empty any more.
- Muninn: six tabs, each a whole view of the account: Overview, Arsenal, Mods and Rivens, Resources, Helminth and Focus, Standing and Intrinsics.
- Athena: its four parts are tabs: Your best against each, This week's missions, Your Warframes role by role, Every build.
- Norns: the glance list stays at the side and a row jumps to its read. **Find** leaves only the reads an item is in, and **Show** leaves what came in, what went out or what ranked up. Where you played is a tab of its own.

## 0.0.5
- Warframe updates: while Pantheon is at work on an update, a small window in the corner of the screen, on top of other windows, says what it is doing. Its **Stop task** button makes Pantheon let go at once: nothing more is pressed, the launcher is left open for you, and the PC is not put to sleep.
- Warframe updates: if you are using the PC when an update is out, Pantheon asks first. The window gives you 30 seconds to choose **Go ahead** or **Not now**, then starts the launcher; after Not now it waits until the PC has been left alone for ten minutes.
- Warframe updates, waking the PC: after the update the PC is put back to sleep as promised (in 0.0.4 it stayed awake), and only after a minute's countdown that any key, any mouse movement or **Stay awake** ends.
- Warframe updates, waking the PC: Pantheon waits for an expected update until a time of day you set (17:00 at first), so an update that comes late is still fetched the same day. It no longer tries again on the days after.

## 0.0.4
- Warframe updates (Settings): a new switch, **See a Warframe update through**, off at first. When the game's servers run a newer build than the one installed, Pantheon starts the Warframe launcher so it fetches the update, answers Yes if the launcher asks to optimize the game files, closes the launcher and tells you at each step. It does nothing while Warframe is running and never starts the game. Each step was tried on the real launcher; a whole update from start to end has not been seen yet.
- Warframe updates: a second switch, **Wake the PC when an update is expected**, off at first. Pantheon asks Windows to wake the PC five minutes before a date or time DE announced for an update in its news, or a time you enter (never a guess from the hour updates usually come at), sees the update through, and puts the PC back to sleep only if it was asleep and nobody has touched it since.
- Hephaestus, Operator: the tab takes the Tektolyst Artifact (its school, five mods and arcane), counted on the Amp and on the Operator's health, shields and armour. It offers the artifact configs, the Operator's or Drifter's arcanes and the Amp's arcanes you have fitted in the game, and counts the Focus ways you have unlocked where they are always on.
- Hephaestus, melee: the bench lists a melee weapon's slide attack as the game's Arsenal does (a Skana 120), and a thrown weapon's throws and their explosions with their own critical and status numbers (a Glaive Prime).
- Hephaestus: a Fulmin's Full Auto mode fires from its whole battery (60 shots, a Fulmin Prime 80), where it had the Semi-Auto mode's 6.

## 0.0.3
- More of the game's Arsenal checked: bows, sniper rifles, companions, Arch-guns, a Necramech, Amps.
- Hephaestus, bows and charged weapons: a bow's uncharged shot has its own numbers; the bench shows Charge Time where the game does, the full charge's (a Lanka 1 s); a charged shot has its own critical chance and multiplier (a Velocitus); charge rate mods count.
- Hephaestus, fire rate: a Cannonade mod fixes the fire rate; every burst weapon shows bursts a second (a Perigale 2, a Battacor 2.5).
- Hephaestus, explosions: when the game data's damage is the main hit's alone, the explosion keeps its own on top (a Mausolon, Castanas, a Zhuge Prime, a Kompressa). A Necramech's Arquebex and a companion's gun (a Helstrum) show their hit and their explosion apart.
- Hephaestus, Arch-guns: each has its numbers on the ground and in a Necramech's hands as fire modes of their own, named "(on the ground)", with their reload.
- Hephaestus, companions: a bond mod counts only when its condition holds, where Pantheon can tell; Sepsis Claws counts. A MOA's numbers are a gilded MOA's. A Hound has health, shields and armour, from the core and bracket you choose.
- Hephaestus, vehicles: a Necramech's and an Archwing's health, shields and energy are the full-rank ones.
- Hephaestus, Operator: an Amp's brace can be chosen and is counted.

## 0.0.2
- Numbers checked against the game's Arsenal on real builds, and ready for a game update.
- Mímir: **After a game update** says what an update brought that Pantheon does not understand yet (new kinds of thing, a new damage type, mod and arcane lines it cannot read, weapons that wait for the wiki), which abilities changed, and which of your builds give other numbers. An ability with hand-written maths warns on its page when the game or the wiki has changed it since. **Keep this version to compare with later** holds one game version through any number of updates. Damage of a type newer than Pantheon is counted and marked, never dropped. Ready for the Tau update: Tau mods are read, and a Tau mod with an Impact, Puncture or Slash mod makes Bind, Marrow or Rend, marked as an estimate until the update's notes are read.
- Hephaestus: numbers checked against the game's Arsenal on real builds. Now as the game shows them: Incarnon forms and their evolutions (guns and melee), explosions (their Total, their radius with blast radius mods), elemental mods on Kuva, Tenet and Coda weapons (the bonus element counts in their base), a second mod of an element already combined, an evolution's reload speed, Arcane Battery's energy, and an ability stat that ends in a half. A melee weapon's damage cards speak of hits. Thoth no longer lists reload and magazine mods as faults. Home no longer shows a stray "null".
- Hephaestus: a weapon opened with its loadout takes what the other gear gives it: the companion's Tenacious Bond and Reinforced Bond, and Amalgam mods on another weapon (Amalgam Furax Body Count's fire rate on the secondary). Weapons that load one shell at a time (the Strun family, Corinth, Felarx, Zarr) reload longer with a larger magazine. A gunblade's heavy attack and a burst weapon's fire rate read as the game's Arsenal lists them. Quick Thinking is back in builds, and things the game data leaves unnamed (a companion's claws, the Drifter's Duviri weapons) carry their names.

## 0.0.1
- First foundations: the launcher, the local helper and a start page that shows the current game build.
- Themes: Vitruvian Blueprint (default), Pantheon, Nocturne, Dune, Tide, Watercolour and Quiet, chosen in Settings, with a background-motion setting.
- Mímir: game data downloads from Digital Extremes after each game update, with checks, a search across every item, and a patch almanac that shows what a game update changed.
- Mímir: drop tables (where every item drops, with chances and amounts), enemy stats and faction weaknesses, and a data review.
- Muninn: your account from AlecaFrame's file (read automatically when it changes) or an inventory JSON file, with the full arsenal, resources, mods, rivens, standing, Helminth and focus; several accounts per PC.
- Norns: what changed between imports.
- Hephaestus: a first weapon build editor with damage by type, crit and status, DPS and time to kill against any enemy at any level.
- Hephaestus: save, open, copy and delete named builds with notes.
- Hephaestus: riven slot (fill from your rivens or type the card's numbers, with each stat's possible range), Exilus slot and weapon arcane slot with stacks.
- Hephaestus: two Warframe arcane slots (Fury, Avenger, Acceleration...), melee combo, Blood Rush and Weeping Wounds, and heavy attacks (hit, crit, wind-up, combo kept, heavies to kill).
- Hephaestus: mod set bonuses (Gladiator, Vigilante, Sacrificial, Nira's) with pieces on other gear, and slam / heavy slam hits.
- Hephaestus: open the builds you have equipped in the game (each config, with riven, Exilus and arcane), and take set pieces and Warframe arcanes from one of your Warframe configs.
- Hephaestus: check Pantheon against the game (Kata): type what the arsenal screen shows, see what matches, and keep the checks.
- Hephaestus: the mods are laid out like the game's upgrade screen: config tabs with your own names, capacity (left / total) and the arsenal's numbers on the left, the eight slots in two rows, stance, Exilus and arcanes around them, and each slot's polarity with what its mod drains there.
- Hephaestus: a Warframe passive that is always on can be counted with the weapon. First one: Excalibur's 10% damage and 10% attack speed with swords, found by checking a Skana against the game. Kata offers it when the game's numbers show it.
- Mímir: a mod audit in the data review: how many weapon mods Pantheon counts fully, partly or not at all, with the text it does not understand grouped by kind. Hephaestus now also lists every mod line it leaves out of a build's numbers.
- Hephaestus: many more mods are counted. Bonuses that need aiming, a weak point hit or another trigger (Argon Scope, Galvanized Scope, Bladed Rounds and the like) count when you set the three new switches under Conditions; Hunter Munitions and Internal Bleeding apply their Slash statuses in the fight calculation; Charged Chamber's first shot is spread over the magazine; and there is a slot for the Warframe's aura (Rifle Amp, Steel Charge, Dead Eye...).
- Hephaestus: weak points. Under Conditions, say what share of your hits land on a weak point, its multiplier and whether it is a head; the damage per second and the fight then count it, with Primary and Pistol Acuity, Target Acquired, Meticulous Aim, the Deadhead arcanes and Cyte-09's passive. An Acuity mod keeps multishot at the weapon's own.
- Hephaestus: weapon arcanes. Twenty more arcanes count for the Arcane stacks you set, among them Melee Duplicate, Melee Retaliation, Melee Animosity, Melee Exposure, Melee Doughty, Secondary Shiver, Secondary Enervate, Secondary Outburst, Primary Plated Round and Cascadia Empowered; a line under the results says what a stack stands for with the arcane you fitted.
- Hephaestus: melee outside a normal hit. New cards for the slide attack (with Maiming Strike), the Tennokai heavy attack (with the six Tennokai mods), how fast combo builds (Quickening, True Punishment), finisher damage (Covert Lethality, Finishing Touch), range (Reach, Primed Reach) and the armour Shattering Impact takes off, which the fight calculation now uses.
- Hephaestus: explosions, flat bonuses and ammo. Thunderbolt, Concealed Explosives and Entropy Spike add their explosion to the fight; Entropy Burst and Napalm Grenades add their flat status chance; Stinging Truth adds its flat rounds; ammo efficiency lengthens the magazine in the sustained figure; syndicate weapon mods now count in full; and a warning names mods the game will not let you fit together.
- Muninn: Invigoration offers from before the weekly reset are now called last week's, with what to do to get this week's, instead of being shown as current (workshop R135).
- Huginn: For you puts first the gear you took on recorded missions (Lachesis), the most used first, saying on how many (Huginn N-D).
- Hermes: Possibly out of date, the wiki rows (abilities, weapon attacks and slots, enemies) that a newer kept patch note changed a number on (Huginn N-D). Each change is dated by its own post, so an update's changes are not flagged against a table read before its hotfix; a table from several wiki pages counts as old as its oldest page; weapon attacks are flagged only for damage numbers and a frame only for its passive; the section says what it cannot see.
- Mímir and Hephaestus: an item's page, and the weapon in Hephaestus, show what the kept patch notes changed on it, release by release, newest first (Huginn N-D).
- Huginn: For you, in an open release: the items the notes name that you own, have fitted or infused, or that your goals hold or still need, the closest first, with why, their number changes and lines (Huginn N-D). A frame named before its ability in one line now also lists the ability.
- Fix: Omoikane no longer calls two mods "working against each other" when they add separate damage (Hunter Munitions' bleeds beside Infected Clip): only when each adds less damage beside the other.
- Omoikane: a third measure, against a Steel Path Heavy Gunner with status effects (R132): the upgrade ladder and the synergies use the simulated fight, reloads included. The fight is also worked out about six times faster, with the same answers.
- Hephaestus: Blast statuses in the simulated fight (R132): each goes off 1.5 s after it lands for 30% of the modded base damage (faction counted twice, status damage and crits count, element mods do not), or all at once when ten build up.
- Kairos: From the news. The next 30 days from the news Huginn keeps: announced dates and times, in-game news items starting and ending, and when Huginn is watching the feeds closely, each with a button to read the post (Huginn N-E).
- Omoikane: synergies and conflicts in a weapon build. Each pair of fitted mods is measured with and without the other, and rules check what the game forbids or wastes and the pairings the codex names (critical chance and damage, statuses per type, merged elements against the target, Viral with Slash, faction mods, combo, sets).
- Omoikane: counsel about your goals. What to do next and why (build this now, start these parts, buy this with what you hold, this is in the world right now, this only needs credits), the goals compared by how near each is to done, and whether another order of the goals would let you build more now, with a button to use it. Also an upgrade ladder for a weapon build (one saved in Hephaestus, or a config on your own weapon): which mod to rank up next, in order of damage gained per Endo, with the Endo and credits each step costs and how far your Endo reaches. The ladder never offers a rank that does not fit the weapon's capacity, and lists what would gain but lacks the room.
- Names: a small (i) beside each page's mythological name opens a note on where the name comes from and what it stands for in Pantheon; the same words show when you hover a name in the tabs or the menu.
- Seshat: the ledger. What your goals cost side by side with totals (credits, builds, build time, platinum to rush), what the goals hold in reserve of what you own and what is left free, and what came in and went out between inventory snapshots (credits, Endo, platinum; what moved most in the last 7 days).
- Huginn: number changes in DE's patch notes ("from 25 to 32", "20% → 24%", "Was / Now"), each tied to its item with buff or nerf, and checked against DE's own data between the last two game builds: confirmed, other numbers, or in the notes only; changes in DE's data the notes never mention are listed. Mímir's patch almanac now shows the numbers that changed and what the notes said about them.
- Ganesha: a goal card no longer shows the word "nullnull" (lines with nothing to say were printed as the word null; fixed for every page).
- Kairos: a task of your own can be renamed (a Rename button).
- Kairos: phone alerts (off until you switch them on, through ntfy), a Today card on Home, Varzia's Prime Resurgence matched to your goals (also by what her relics can hold), a Zariman clock, the checklist's tasks taken from the wiki's list of resets, and the clocks checked against the community's world-state tools.
- Kairos: timing. A daily and weekly checklist you tick yourself (with your own tasks, and hiding the ones you do not do); what in the world right now gives something your goals need; clocks for the open worlds and Duviri; what ends when this week (Sortie, Archon Hunt, The Circuit, Baro, Darvo, boosters, Nightwave); and the weeks ahead (Archon Hunt order, Baro's visits).
- Lugh: account progress. Mastery by kind of gear (mastered, owned and still levelling, not owned yet, with a button to set one as a goal), quests finished, star chart nodes done per planet with the Steel Path, syndicate ranks and standing.
- Hermes: where Pantheon's data comes from. Every source with what it gives, whether it was read and how old it is; the full index is docs/reference/data-sources.md.
- Ganesha: prerequisites. A goal says the mastery rank it needs and holds back when yours is lower; things the Foundry is already building count as on their way; a blueprint a clan dojo researches says which lab, what has to be researched first and what it costs there.
- Ganesha: goals and what they cost. Set a Warframe, weapon or anything else the Foundry builds as a goal; Pantheon shows everything it takes down to the last resource, what you already hold, what is missing and where it drops, the credits and the build time, and what you can build right now. Goals are served in order, so a resource is never counted twice. For a missing thing that a syndicate or vendor sells, it says who sells it, for what, and the rank it needs.
- Ganesha: the Market, buying, and things that are only sold. A blueprint the Market sells shows its credit price, and a goal says what the Market asks in platinum for the built thing. Mods, arcanes and anything else a shop sells can now be goals. A new section, Buying what is sold, adds up what the always-sold parts would cost by currency, against what you hold, and says when your rank with a syndicate is too low. A Baro offer says whether he is here today and has it.
- Hephaestus: hit check (Simulacrum). Under Kata, Pantheon lists every damage number one hit of your build can show over the chosen enemy (body and head, plain and critical, heavy and slide for melee) and matches the numbers you type, or the numbers of a picture taken in the trainer, against them. Trainer: a new snapshot menu, "Simulacrum: hits", reads the damage numbers on the picture.
- Hephaestus: a saved Kata check keeps its build, the Warframe you had equipped, where the numbers came from, tags worked out from them and a line on how to take the picture again. *Work out every saved check again* re-runs them all after a change and says which numbers broke or were fixed.
- Trainer: a check picture. Once a snapshot is marked done, its full picture (several megabytes) can be replaced by a small preview; its labels stay and Pantheon reads the same numbers from it. About 25 to 45 times smaller.
- Hephaestus: Warframe passives that change a weapon's numbers: Excalibur, Mesa, Kullervo, Saryn and Ash (always on; Ash's makes bleeds stronger and longer in the fight calculation), Zephyr, Yareli, Nyx, Styanax, Garuda, Valkyr, Vauban, Dante, Cyte-09, Narin and Volt (counted when you say how much of their condition is met), and Qorvex's punch through. Kata gained a Punch Through row (the weapon's own value comes from the wiki), and Narin's Sangodae now also puts a Cold status on every hit. Naming the equipped Warframe in Kata picks its passive, and a check also records that Warframe's aura, arcanes and shards and which reader read the picture.
- Hephaestus: the Kata check can be filled from a labelled picture taken in the trainer, of the Arsenal or of the weapon's upgrade screen, instead of typing the numbers. An upgrade-screen picture also shows whether its mods are the ones in the build.
- Trainer: the upgrade screen has a layout map. A snapshot of it is read into named fields by itself: item, open config, the stat list, every fitted mod, exilus, aura and arcanes, with misread mod names corrected from the game's own list.
- Trainer: a snapshot of the Arsenal or of an upgrade screen is filed under the menu and layout the picture shows, even when another menu was still chosen as it was taken. The note under the picture says what it was taken as.
- Fix (R127): equipped builds opened with mods 1-8 in reverse order, which also combined elements wrongly. Mods 1-8 now show as the game's two rows of four.
- Trainer (R133): Start-Trainer.cmd opens a trainer window; with Start/Stop it records the Warframe window while it is in front and reads the enemy health bar, saving frames and a log locally for Pantheon's screen readers to learn from. The window tells the player what to record next (trainer/curriculum.json), what it sees them doing, and their progress over all recordings. After the owner's first recording: nearly empty bars, the green part (damage the DoTs will still deal) as a share and in HP, status icons with stacks, enemy name, level and faction, better death detection (one enemy followed frame to frame), green damage tallied by damage-over-time status, and a Review icons tab where the owner corrects the icons it caught. Then: the armour integrity icon, keeping only frames with reference points that changed (plate readings, deaths, red-outlined enemies, damage numbers, menus; near-duplicates and empty gameplay skipped, a thin sample kept), and a Clean up tab that sorts and removes useless saved frames. Then: frames keep only the areas of interest (top right widening with active effects, bottom right, aim reticle, enemy plate; about 7 times smaller), with menus and one gameplay frame a minute kept whole; the Clean up tab checks on opening and can shrink saved frames the same way. Then: the minimap corner is kept, and the large map is found and its player arrow read (which way the character faces). Then: arrows looked for at their fixed spots (any direction), red enemy markers on the large map, the minimap arrow, the purple bar part named overshields, and timed runs with a live score and a best-run history. Then (second recording): overguard read from the Eximus stripes, the bar read across the Eximus emblem, Eximus names, the minimap arrow's spot confirmed. Then (first timed run): finished enemies counted when another plate takes over a nearly empty one, likely deaths counted apart, only icon-sized shapes counted as new status icons, Guardian Eximus. Then: the clean-up check picks up where it last finished (everything again only when its rules changed or on request), and estimated DPS from the damage numbers: numbers found by colour (white normal, yellow / orange / red crit tiers with their exclamation marks, cyan on shields including crits, a status icon after the number), read in both display modes (abbreviated 1.3K and full 1,437), each hit worked back through the enemy's weakness, level-scaled armour with Heat and Corrosive strips, and Viral / Magnetic stacks; the weapon and its real fire rate from the bottom-right HUD (magazine falling), and estimated DPS = average hit x shots a second x multishot, next to the bar's figure per fight. Then: a DPS audit tab - the pictures the damage numbers were read from, each number boxed and numbered, where the owner says whether a box is one number, what it says, its kind and status; the answers give a corrected DPS and a score for the reading; older recordings can have their numbers found again; in the abbreviated display a plain number of four or more digits is left out as a misread. Then: the owner's answers are measured and teach the reader - a reading score in Review icons and DPS audit (each recording tested only on what was learned from the other recordings), and digit shapes learned from the DPS audit answers read damage numbers next to OCR (the closer reading wins). Then: trainer tasks show one count each, seen this session (since Start or Reset), with a Reset button, instead of progress toward a target. Then (plan 15, P1): an Export tab replaces Clean up - recordings are exported into the trainer's dataset (icon and number pictures with answers, 10 whole frames picked for variety, logs) before their frames are deleted, with a 14-day / 3 GB automatic expiry; recordings keep a whole frame every 10 s. Then (P2): a benchmark of every reader on the owner's answers with a baseline rule and a score history (tools/Measure-PantheonReaders.ps1), and Review icons opens on a short Helps most batch. Then (P3): the context watcher - which screen the game shows, from a small picture matched to the owner's labelled screens and hints from EE.log - with a Screens tab for one-click labels; screens with sub-screens and your own additions, and Not damage in the DPS audit; boxes drawn, redrawn and removed by hand in the DPS audit; a Pause menu screen; damage numbers sampled and audited only on in-mission screens. Then: a faster, lighter trainer - recording on a background thread, scores cached, tabs and pictures loaded when needed (start 14.7 s -> about 2 s). Then: clearer button names with hover help, Save and continue instead of Refresh, a crash with one row in a list fixed, faults shown instead of closing the window. Then: smart recording (2 s buffer and 5 s bursts on E, Q, Esc and clicks, duplicates skipped) and a moving review threshold per status and screen, with accepted items still viewable. Then: answer fields as grouped, numbered menus (type a number, Space to pick) with your own categories in every field, new entries under any entry, Archon shards under Helminth, and the DPS audit limited to combat (In a mission: Combat). Then: scenario recordings, screen runs, keyboard-only review, learned EE.log and Combat guesses, a next-recording checklist and an after-Stop summary, category management, DPS audit repeats shown once with a moving threshold, an update notice, and a window smoke test in the checks. Then: the DPS audit laid out in three columns with the DPS card folded, a resizable window, Delete selected box (and the Delete key) removing any box, and several statuses per hit. Then: a kind is learned when its score is proven to a target (95% status icons and damage numbers, 90% screens; the low end of a 95% interval) with answers from 3 recordings, instead of fixed counts; the benchmark says about how many more answers would prove it, and marks kinds that more answers cannot get there (the reader needs work, asked last); that verdict needs 30+ answers each tested on 5+ examples from other recordings (Toxin, 43 answers in one recording and 1 in another, had been called a reader fault). Then: the DPS audit becomes the OCR audit - every picture with readable text (damage numbers on any screen, and text pictures from a Windows OCR scan of the whole frames, kept when the words on screen change), text boxes answered as what they are, what they say and their kind, boxes drawn on any picture (a damage number on a text picture too), and which screen each picture is (the guess saved unless changed) so text is matched to the screen; the DPS figures move to a DPS tab (combat only); pan and zoom in OCR audit and Review icons; reverse review (answered items, least sure first) in Review icons, Screens and OCR audit; a Text (OCR) field in the benchmark (95% target); the window smoke test now runs on a temporary copy of the trainer folder (it had been saving picks into the real answers). Then: suggestions follow the answers - unanswered icons and screens matched again with all answers when a tab opens and, after each answer, the items nearest to it re-guessed at once; damage numbers re-read with the digit shapes learned so far; text boxes pre-filled from earlier text answers (same line, same words with other digits, learned word corrections); a text picture's screen suggested from its words. Then: one answer list for every OCR audit box (damage number, UI text with a role, icon or graphic, noise; value type worked out from what it says), boxes sorted by screen first (the number finder's boxes on menus start as UI text and stay out of the damage-number queue, digit learning and DPS), menu repeats answered once (same place, same reading, same screen within two minutes), dropping a picture with a reason (and restoring it), several boxes selected and answered together; fixed: the category manager and the new drop menu listed every choice as one row, and 2.3M was taken for a time. Then: OCR measurements - the finder's precision, recall and box overlap per kind of picture, the character error rate by role, screen and background, snapping misread words to known words (game export names plus answers from other recordings) and screen layouts (fields and how steady they are); the Text (OCR) benchmark field shows the character error rate. Then (step 1 of making the trainer serve Pantheon): the context watcher votes with three signals - nearest pictures, the EE.log interface learned from labels, and the words on screen (OCR once per screen change, cached per picture); on the owner's 156 labels a visit it has not seen is now 54% right (79% right group) against 30% for the picture alone; the benchmark and Screens tab show that visit score next to the strict one. Then (step 2): the first Pantheon reader in the plan's shape - H1 Invigoration offers: find (title, names), read (Windows OCR of the whole screenshot), check (names against the game export's 120 Warframes, buffs against the offence and utility lists, values against each buff), pair (each name gets its nearest buffs, independent of layout and resolution), confidence per field; a Readers tab with its gold set (screenshots from recordings or files, labelled by confirming the reading) and a measurement against the 99% target; the H1 benchmark field measures it. Then (UI audit, stability and speed): every button and list pressed by the window smoke test (questions answered and launches only noted by the test, never shown or started), on a copy of the owner's data and on a six-times load copy; long work moved to a background worker (benchmark, number and text scores, OCR measurements, screen words, both scans, exports and the startup expiry, reverse review, reader measurement) so the window never waits; screen scores computed from one set of examples (188 s to 8 s at six times the data); icon matching stops early; list pictures load only for rows on screen; answer counts and lookups kept instead of scanned (one icon answer 7 s to 1 s at six times the data); Save and continue keeps what is loaded. Fixed: exports failed at their last step since older dataset records had no screens count; the Record tab's buttons and handlers were defined after the self-test, so never tested; a recording folder not named as a real date broke the Export tab and expiry. Then: the Invigoration reader rebuilt for the real screen from the owner's first three screenshots (8 of 27 fields before, 9 of 9 after): the selected frame read from "Invigoration for X" (panel and box title), its two buffs under the box title, the game's "Heal Rate" wording and OCR's letter-O zeros handled, one offer per screenshot, the gold set measuring the shown offer, and a week put together from its screenshots. Also fixed: smart-recording burst frames (no bar in their log line) crashed text scans and exports; changes on an OCR audit picture are saved when moving to another picture, recording or tab, or closing (they were lost without Save); the box list held wrapped rows, so selections made in code missed them.
- Trainer (R133): Snapshots tab. Menus are now collected as labelled snapshots: one whole screenshot taken with a key you choose, labelled as it is taken (menu, layout, picks, display settings), then checked at once - the reader's fields are corrected and missed ones are marked by dragging on the picture. The trainer says which picture it needs next, working through the menus in order of importance, and shows how often the reader was right on each layout. Fixed: the trainer window did not open on a folder with no files in it. Each field shows its piece of the picture enlarged above its text; what a finished snapshot taught (what a field is, its name, your corrected answer, fields you had to mark) is filled in on the next snapshot of the same menu; the display settings are the game's own options (UI theme, UI background, menu scale, colour-blind compensation, display mode, HDR in the game and in Windows, upscaling); the reader's score counts every character. Invigoration reader: it now takes a second look at the offer's box alone, so a buff line that the reading of the whole screen dropped is found (seen on a real offer, +250% Melee Damage). Snapshots tab: the boxes over the picture are thin lines that stay one pixel wide at every zoom (two for the picked field); a field's small picture shows its box and can be dragged to move the box; each field has Width and Height - / + buttons (one pixel, hold to repeat), so a box is adjusted without redrawing it. Layout maps: how a menu is laid out is now taught once and kept apart from what a picture says and from how it is read. The Arsenal has the first map: the trainer places and names its fields (slots, item, each stat paired with its value under its heading), reads short values the plain reading drops, and scores the layout apart from the reading. On 14 labelled Arsenal snapshots 96% of text fields came out the same as the saved labels. Fixed: a reading placed up to 120 pixels off when Windows judged the text slightly turned.
- Hephaestus: status effects in a simulated fight (R132): procs, stacks, damage over time, armour strip, Viral and Magnetic bonuses, Cold and Puncture crits, reloads; time to kill with status.
- Hephaestus: a learning set for grades (S+ to F): rate builds, add all your equipped weapon builds, see what each grade looks like in numbers, and get a suggested grade once 12 builds are rated.
- Hephaestus: Thoth's scales, a build audit: what each slot adds against the target, weak or empty slots, resisted and missing damage types, duplicates, and reliance on triggered effects.
- Fix (R129): Void Angels showed as "Enemy (Unknown)"; they are now Zariman (with their Void weakness), the two named "Void Angel" are told apart ("Ethereal Void Angel"), and the Deep Archimedea Void Angel has its Update 40 health (25,000). Mimir enemy pages also show type, faction, weaknesses, where it is found, spawn level and description.
- Hephaestus: weapons with several attacks (direct hit + explosion, alt fire) are worked out per attack; the arsenal check now counts multishot in the total and lists each attack, and matched the owner's Acceltra screen on all eight numbers.
- Settings → About Pantheon, with a check that every installed file matches the package; install guide for players.
- Lachesis: every mission's loadout now has a preset name. Where the snapshot recorded none (older missions) or the active preset was another, the gear you used is matched against your saved presets ("by gear", or "closest" when some weapons differ) (workshop R145).
- Lachesis: a gain that DE's drop tables place somewhere else (an item from a relay or a bounty caught between the same two snapshots) is moved out of the mission's rewards into "Not from this mission", saying where it drops; the check against the tables still lists it (workshop R146).
- Nightwave: standing reads "Nightwave standing (Intermission 16)" instead of the game's internal tag, and the act it came from is named beside it. Kairos ticks the Nightwave daily and weekly tasks itself from the acts your inventory lists as done, with each running act's progress, and Mímir now downloads DE's Nightwave export for the act names (optional: a season break never fails the update) (workshop R147).
- Huginn and Mímir: what changed in DE's drop tables. Pantheon reads DE's drop page again once a day while it runs (and on request in Mímir), keeps the copy a change replaced, and shows every new, removed or changed drop; Huginn's For you lists those that touch your goals, what you gain on recorded missions and the nodes you play (Huginn N-D).
- Fix (R146): a reward from a fissure's relic, a sortie or Archon Hunt, a bounty stage or an activity such as Arbitrations is no longer moved out of a mission's rewards. Only a gain that drops solely on other nodes' mission tables is; one that could be such a reward is kept and marked "may be a fissure, sortie, bounty or activity reward", and counts as explained when the mission's name or reward deck says what it was.
- Lachesis: gains on none of DE's drop tables are no longer counted as a mission's reward or thrown out. They wait under "Unclear where it came from" (and in a new "Gains to sort" list) until you say "From the mission" or "Not from it"; Pantheon remembers the call for that mission. Any gain the tables moved out can be put back with "It was from the mission", and every call can be undone (workshop R146).
- Kairos: the checklist ticks itself from your inventory wherever the game records it: Sortie and Archon Hunt missions, daily standing and focus left, Steel Path incursions, the daily tribute, The Circuit (each tier marked, Incarnon adapters as diamonds), The Descendia, Helminth Invigorations, Maroo, Clem, Acrithis and the 1999 calendar (now counted per season). Tasks you have not unlocked yet are left off (plan 21).
- The header: a boosters icon (event boosters from the game's live info, and your own, which you enter and Pantheon counts down) and, right of it, the game's nine tabs: Events, Quests, Alerts, Steel Path incursions, Invasions, Syndicate, Void fissures, Sortie and Archon Hunt, each with a count and a list. Arbitrations and today's Steel Path incursions come from browse.wf's schedules; an arbitration says how good its place is (tier S to F, the Arbitration Goons' list).
- Hephaestus opens on a Loadout tab laid out like the game's Arsenal: pick one of your in-game loadouts or press Display last used equipment, click a slot to see its config and mods, and open its mod screen from there. Any slot can hold something you do not own. All four tabs are filled: Warframe and weapons, Companion, Arch-gun, and Vehicles (Archwing, Necramech, K-Drive), with the Parazon's mods and each loadout's own Focus school. Companions, vehicles and the Parazon show their mods without numbers for now.
- A weapon opened from a loadout counts the set mods on the loadout's other gear and its Warframe's aura, arcanes and shards by itself, says what it counted, and lets you tick the Warframe's ability buffs on.
- Hephaestus's weapon bench takes companion weapons and Arch-melee, with the mods that fit each.
- Companion, Archwing and Necramech builds can be named and saved, and opened or deleted later.
- Hephaestus has an Archwing and Necramech tab: their mod slots, with health, shields, armour, energy and ability stats.
- Hephaestus has a Companion tab: ten mod slots for a Sentinel or a beast, with its health, shields and armour (Link mods use your Warframe's numbers).
- Fix: a mod the game keeps only as a count (never ranked up) was reported as "no longer in your inventory" on a config; it is now read.
- The header's tabs: counts drop as you finish missions (a finished Sortie or Archon Hunt shows a tick); Alerts lists the arbitration first with a Show next button, then Baro Ki'Teer, then the alerts; invasions show the attacker on the left and the defender on the right, the Infested with their emblem; the Syndicate tab is folded, friendly syndicates first and hostile ones last; the six relay syndicates wear their own emblems; Void fissures remembers Normal or Steel Path.
- Muninn: next week's Helminth invigorations, predicted by browse.wf's server once you switch the lookup on, with every prediction checked against what the game then offered.
- Omoikane, the weapon planner: you can build around an exalted weapon (Exalted Blade, Regulators, Dex Pixia and the rest). Pantheon works it out at the Warframe's Ability Strength you set (or takes it from the build open in Hephaestus), at the ability's rank, and for a gun for the attack you pick; it leaves out the mods exalted weapons refuse, says what the weapon costs in energy, and puts the build on the Warframe in Hephaestus.
- Omoikane, the Warframe planner: a suggestion for a Warframe with an exalted weapon now comes with that weapon's own mods and counts them in its score; a Warframe with another body (Sevagoth's Shadow, Orion) gets that body's build beside it. Its first run is more than twice as fast, and neither planner starts over when your mod collection changes.
- Omoikane, the weapon planner: "Enemy armour already removed" (for Corrosive Projection or an armour-stripping ability); the statuses your Warframe's abilities deal can be taken from the Warframe; a suggestion says how a weapon you do not own is got, and what its Incarnon form still needs (with this week's Circuit).
- Hephaestus: an exalted weapon's numbers on the Warframe tab are now what the ability deals (they were several times too low) and follow the build's Ability Strength; the weapon box finds exalted weapons; one of your own Warframe configs brings its active invigoration.
- Pictures and sub-tabs: Home leads with your own things (account, today, top goal, last mission); Ganesha's goals are cards with pictures, a progress ring and what is missing as chips; Muninn's arsenal is a picture grid (the table is one click away); Lugh, Seshat, Kairos, Lachesis, Huginn and Hermes are split into sub-tabs; Kairos shows reward pictures, faction emblems and a ring on each clock; Mímir's item page shows a weapon's own numbers, what a thing is built from and what it goes into.
- Live extras (off until you switch them on in the Invasions or Syndicate tab): which missions each side of an invasion asks for, and the Zariman, Cavia and Hex bounties, from browse.wf's live service.
- Muninn: Kitguns, Zaws, Amps and other modular gear go by their main part's name (Catchmoon, Balla, Raplak Prism) instead of a game code.
- Fix: on a fresh install, before any game data was downloaded, Mímir would not open and Hermes stayed on "Looking at the sources…". Pages that need the game data now say it is not downloaded yet, with a button to Mímir.
- Fix: a damaged inventory file (an empty entry in a list) no longer stops the whole account from loading; Muninn says when an account on file could not be read.
- Fix: mods for semi-automatic weapons only (the Semi Cannonade mods) are no longer suggested for other weapons. Checklists no longer show a bullet beside each tick box.
- Thoth: its own page. Every build you saved and every config on your own weapons is checked at once, the ones with something to fix first, each opening in Hephaestus.
- Athena: a first page. Every build you have against one enemy of each faction at the level you set: your best against each, the gaps, and every build's five times.
- Athena: this week's Sortie and Archon Hunt, each mission with the build of yours that is fastest there.
- Fixed: 27 primary weapons were sorted into the wrong class (Tigris Prime, Kuva Kohm, Strun Prime and other shotguns, and Rubico Prime, Vectis Prime and Lanka, were treated as rifles; the Buzlok and Ambassador as snipers), so the wrong mods and arcanes were offered for them. The class now comes from the wiki's weapon table.
- Fixed: mods made for one kind of weapon were never offered: the glaive mods (Quick Return, Volatile Rebound), Covert Lethality and Heartseeker on daggers, the Archon Contempt mods, Concealed Explosives on thrown secondaries and the pages of the Grimoire. Rifle Ammo Mutation and the other rifle-only mods were offered for a third of the rifles only; now for all of them.
- Fixed: Kuva Ghoulsaw, Quassus Prime, Enkaus, the Grimoire and the Dark Split-Sword had lost their own slot polarities, stances and attack lists (the wiki files them under another internal name).
- Athena: each best build now says up to which enemy level it still kills in under 10 seconds.
- Fixed: Mending Shot and Energizing Shot are offered for rifles and pistols with no area attack (they were offered for nothing).
- Athena: the times now count status effects (bleeds, burns, Viral and the rest) and reloads, with a switch to see direct hits alone.
- Fixed: the Grimoire was listed twice in the weapon lists (the second was an enemy copy with other numbers).
- Athena: a gap has a button that opens the weapon planner on that enemy.
- Athena and the weapon planner: three more enemies to measure against, one each for the Murmur (The Hollow Vein), Scaldra (Scaldra Dedicant) and Techrot (Techrot Scaart).
- Thoth: pick the enemy the builds are checked against (one of each faction).
- Fixed: the build check (Thoth, and Hephaestus's "Grade and cost") called Hunter Munitions, Internal Bleeding and other mods that work through status effects, and mods whose effect is not a number, things "to fix". They are now notes.
- Fixed: the build check no longer calls Condition Overload, Blood Rush, Weeping Wounds, Killing Blow or Firestorm things "to fix" (they need a combo, statuses on the enemy, a heavy attack or a blast to show). Adhesive Blast is offered for launchers.
- Fixed: Hephaestus showed the word "null" above the stats of every weapon with one fire mode.
- Thoth: a Warframes tab that looks over every config on your own Warframes.
- Warframe builds: a mod that only affects your shields (Redirection, Fast Deflection, Catalyzing Shields, Brief Respite, Augur Accord) is now marked on a Warframe that has no shields.
- Warframe planner: a Warframe with an exalted weapon (Excalibur, Mesa, Wukong and the others) now gets its mods chosen with that weapon counted, so the builds lean on Ability Strength where it pays.
- Thoth: the Warframes tab also looks over the Warframe builds saved in Hephaestus.
- Huginn: older posts are now fetched a year back by default (was 6 months). If you changed the number before, set it in Huginn's settings.
- Pantheon now opens in its own window, with its own taskbar button, in place of a browser tab (Settings > Window switches it off). Closing the window quits Pantheon; a setting keeps it running in the background instead. Outside links open in your browser; the window remembers its size, place and text size. Where the window cannot open, Pantheon uses the browser as before and says why.
- Every game name now carries its picture: wherever a Warframe, weapon, mod, arcane, ability, resource, damage type, faction or syndicate is named, in lists, tables and sentences alike.
- A "Clear selection" button on every view that fills in when you pick something (Hephaestus, both planners, Thoth, Athena, Mímir, Lachesis, Ganesha): it empties the view and forgets the pick.
- Kairos: the clocks are dials now. Lachesis: rewards as picture chips. Norns: a timeline at a glance above the cards. Huginn: posts as cards.
- New page Ebisu (in the top row): your standing with every syndicate, today's limit and what is left of it, how far to max, and what your medallions, gems, fish and tokens are worth, with tips on where to spend them. The shops follow.
- Ebisu: the Shops tab. Every shop's wares with prices, what you own or have built, what you can pay for now, rank locks, buy limits and rotating stock, with a search across all shops.
- Ebisu: rotating stock (Baro and Varzia live, Teshin, Bird 3, Coda, Acrithis from the wiki's weekly report), an Operations tab while an event runs or is announced, and a "new syndicate items" notice with Mark as seen. Wiki pictures for wares and rank insignia the game has no picture of. Settings > WARFRAME Wiki turns the wiki reads off.
- Ebisu: a shopping list ("+ List" on any ware) with what it still costs, the goals a shop sells, and "Can buy now"; a Nightwave tab with your rank, creds and the season's rewards; a Trade tile on Home.
- Ebisu's shop table is now built by Pantheon itself from the WARFRAME Wiki, with every ware's link to a game item checked a second time against the game's own data; Pantheon needs nothing from the Syndicates & Vendors tool.
- Ebisu: "Read the shops again from the wiki" rebuilds the shop table on your own PC, in the background, and keeps the old one if the new one does not pass its checks.
- Warframe planner: a Warframe with a second body (Sevagoth and his Shadow) gets one score for both, by how much of the time you play each (your own number).
- Weapon planner: what an Incarnon adapter costs to install and its evolution challenges; how many Valence Fusions a different or higher bonus element takes.
- Athena: a Sortie's armour, shield and resistance conditions are counted; your Warframe configs are shown role by role, with gaps once the Warframe planner has run.
- Weapon planner: for about 30 weapons Pantheon's own data says nothing about (starter, event and quest weapons), "Getting it" now quotes the WARFRAME Wiki. The Dark Split-Sword is measured on its real numbers (it showed 10 damage).
- Hephaestus: share a saved build with a friend as a line of text, and add a friend's build from their code.
- Omoikane: "Compare builds" puts two to four of your weapon builds side by side.
- Hephaestus: "Forma for several builds on one weapon" finds the slot polarities that fit all your builds of a weapon with the fewest Forma.
- The planners now say "Cannot be undone" beside a step that uses something up: subsuming a Warframe for a Helminth ability, Valence Fusion, swapping Archon shards.
- Kairos: "Your week" lays out what is left to do day by day until the weekly reset.
- Settings: "Local AI (Cephalon)", an optional switch with a step-by-step guide for setting up an AI that runs on your own PC (Ollama), model choices for your PC and a test question.
- Local AI: a first question box in Settings. It answers from Pantheon's own data (your account, items, shops, the game's live info), shows what it looked up, and warns when an answer is not backed by a lookup.
- The Cephalon: with the local AI switched on, a mark in the corner of every page opens a question panel that knows which page you are on, with Stop and "Free the memory".
- The Cephalon keeps a conversation trail on your PC: mark any answer Right or Wrong, and look the trail over in Settings.
- Hephaestus: your own loadouts. Name the loadout on the Loadout tab and save it; saved ones are listed under the game's loadouts.
- Settings: "Things to keep", a list of names Pantheon must never call safe to use up or sell. Subsuming a Warframe on the list is warned about, and Seshat leaves the listed things out of what you could sell.
- Settings: a model for the local AI can be downloaded from the guide, after you type "download <the model's name> model".
- Seshat: a "Selling" tab with your spare Prime parts and, when you press "Get prices", what players paid for each on warframe.market over the last week. A switch in Settings turns the price lookup off.
- Hephaestus: "Add a build from text" on the Saved builds tab: paste the text of a build (from a website or a message) and Pantheon reads the weapon or Warframe and its mods. Build sites do not let a program read their pages, so a link cannot be fetched.
- Hephaestus: Arch-melee weapons and a companion's blade are worked out as melee weapons (attack speed, the combo counter on Arch-melee). A companion weapon's riven is read with the stat list of its kind of weapon.
- Hephaestus: the Forma planner takes Warframe builds as well as weapon builds.
- Omoikane: "Compare Warframe builds", two to four saved Warframe builds side by side.
- Hephaestus: the Dark Split-Sword takes its Heavy Blade numbers when a Heavy Blade stance is in its stance slot.
- Hephaestus: "What its Incarnon costs" under the mods of a weapon that has an Incarnon: each thing against what you hold, with a button that makes goals of what is short.
- Ganesha and Mímir: relics that no mission gives any more are marked "vaulted" and listed after the ones you can still get.
- Ebisu: a notice when the game data is newer than the shop table; Credits and Platinum have a picture.
- Thoth: each Warframe config shows a line of strength numbers: the damage it can take in a minute, that against the bare Warframe, how much of the time its energy keeps its abilities up, and its four ability stats.
- The Cephalon: three more lookups (where an item drops, your saved builds, what your goals still need), and Hephaestus, Ganesha and Seshat tell it what is set on them.
- Hephaestus: ability buffs are counted the way the game applies each one: Roar as faction damage, Vex Armor with the base damage mods, Eclipse and Amp as their own multiplier, Xata's Whisper and Toxic Lash as a second hit, Nourish like an elemental mod, Wrathful Advance and Covenant as flat critical chance. An ability with no rule yet is marked "assumed".
- Hephaestus, Companion and Archwing and Necramech tabs: capacity against the slot polarities, with each mod counted on its best slot; a beast's own attacks; a companion's own precepts in their words.
- Hephaestus, Companion tab: MOAs, with health, shields and armour from the core and gyro you pick; Hounds, with mods but no numbers.
- Hephaestus: a Necramech's own weapons, the Arquebex and the Ironbride, on the Weapon tab and from a loadout's slot.
- Hephaestus: a new Operator and Amp tab: an Amp from a prism and a scaffold (or one of your own Amps) with each attack's numbers, and the Amp and Operator arcanes in their words.
- Hephaestus: a new Railjack tab: the Plexus slot by slot, with what the Integrated mods and the aura add up to.
- Ganesha: each goal has "The path, step by step", with the step you are on marked.
- Athena: Netracell and Deep Archimedea modifiers to tick; three of them change the kill times, the rest are listed in their own words.
- Hephaestus, Loadout tab: a Kitgun or a Zaw in a slot says why it has no mod screen.
- Hephaestus: on the Loadout tab the second brother of Sirius & Orion stands right under the first as a Warframe, not with the exalted items.
- Fix: after "Swap brothers" the Warframe tab showed the first brother's config tabs, and opening one swapped back. It now shows the brother on the bench's own configs.
- Hephaestus: abilities of several parts (Final Verse, The Lost and twelve more) have a hover card page for each part; an augment's addition is set inside a bracket.
- Hephaestus: Arcane Impetus counts every kind of status the Warframe's abilities and exalted weapons can inflict.
- Hephaestus, Loadout tab: "What this loadout satisfies". Every fitted mod and arcane that waits for something (a melee kill, a headshot, a critical hit, a status effect) is checked against the whole loadout: the Warframe and its abilities, its exalted weapons as they are modded, the three weapons, the Arch-gun and the companion. A bonus nothing in the loadout can set off keeps its warning and is left out of the weapon's and the Warframe's numbers.
- Hephaestus, Warframe tab: what the arcanes on the loadout's weapons give the Warframe is listed. Primary Bulwark and Primary Overcharge are counted from the loadout's own Warframe.
- Arch-melee no longer builds a combo in Pantheon's numbers (the wiki lists no combo time for it).
- The Operator and Amp tab and the Railjack tab are kept with your saved builds, not only in the browser.
- Hephaestus: the tabs that need a weapon say so when none is picked. Home, Hephaestus and Lachesis say when no account is loaded.
- Athena remembers each build's times between visits, so only new or changed builds are measured again.
- Melee weapons: heavy, slide and slam damage, reach and wind-up now come from the wiki's weapon table (259 weapons). Thrown weapons show no heavy attack number.
- Hephaestus: finisher damage is worked out (stealth, ground, back and front), by the wiki's Finisher tables.
- Ganesha and Ebisu: a goal that a shop sells says so and can be put on the shopping list from its card; a listed ware can be made a goal, and says when it is one.
- Every hover text is now one of Pantheon's own cards; a long one is cut into pages, turned with Tab.
- The weapon planner, Thoth and Athena leave out a bonus the weapon can never set off by itself.
- Mímir's data review counts what every mod and arcane waits for, and lists any wording Pantheon does not understand.
- Charged weapons (bows and the like): damage a second now counts the time each shot is held. The Arsenal's fire rate is still shown.
- A beam that uses half a round a tick has twice the shots in its magazine.
- Damage over time follows the wiki's rule: each tick adds a fixed 1 to the hit before its multipliers. Ten Blast stacks going off at once deal 300 percent each.
- Arcane Impetus follows the wiki's page: which abilities add no stack, Void only with an exalted weapon and Xata's Whisper, Magnetic bringing Electricity, Melee Afflictions, and a box on the Warframe tab that says what gives each kind and how long the stacks last. Syndicate radial effects (from a Syndicate's own gun or an augment mod) and the companion mods that feed it are counted by the kind of status each gives.
- Hephaestus, Loadout tab: choosing a loadout is now a grid of tiles like the game's own, each with its Warframe's picture and the loadout's name, in order of name. Pressing a tile shows the Warframe, its weapons, and the companion with its weapon; a search and three other orders are beside it. Loadouts made in Pantheon are tiles too.
