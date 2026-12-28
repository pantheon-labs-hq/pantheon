# What Pantheon keeps on your PC

Everything Pantheon writes is on this list: whose it is, how large it may get and what removes it. A check fails when Pantheon would write something that is not here, or when a kind passes its limit.

- **Yours** is what you made or what is about you: settings, builds, missions, accounts. Pantheon never deletes it to save space. The size is only what is expected.
- **Fetched again** can go at any time. Pantheon gets it again when it needs it.
- **Browser** is what the built-in browser windows keep. Only their page cache and parts Pantheon never uses are cleared, never a sign-in.
- **Log** is what Pantheon did, for finding faults.
- **Development only** is never written by a released Pantheon.

`tools\Measure-PantheonData.ps1` shows the sizes on a PC. The tables below are made from `helper\data-kinds.json` (`tools\Measure-PantheonData.ps1 -Docs`).

Outside these folders Pantheon makes only its shortcuts, and, when you switch them on, the `pantheon://` link and the task that wakes the PC. **Uninstall-Pantheon.cmd** removes all of it (see INSTALL.md).

## %LOCALAPPDATA%\Pantheon

| File or folder | What it is | Kind | At most | What removes it | Kept in order by |
|---|---|---|---|---|---|
| `accounts` | Each account: inventory, missions, events, goals reached, saved maps | Yours | 400 MB expected | Yours: never deleted by itself. Of its maps the newest 300 missions and those of the last seven days stay, 500 at most (their big maps 60 MB at most), and its raw answers keep the newest ones. Of a list that was damaged, the newest four damaged copies stay (.unreadable). | `Pantheon.Account` |
| `accounts\*\archimedea-weeks.jsonl*` | Your suggested gear and bonuses in past weeks of Deep and Temporal Archimedea | Yours | 1 MB expected | The newest 208 of each account: two years of both. | `Pantheon.ArchimedeaWeeks` |
| `accounts\*\events\*.jsonl.bad` | Event lines that could not be read, set aside | Log | 1 MB | Past 1 MB the oldest lines go, at the next start. | `Pantheon.Events` |
| `accounts\*\fusions.json*` | What each rank-up cost and when, from the game's log | Yours | 1 MB expected | The newest 1,000 of each account. | `Pantheon.Fusions` |
| `accounts\*\mission-radio.jsonl*` | What was said on the radio in each mission, as the game's codes with their times | Yours | 5 MB expected | The newest 500 missions of each account. | `Pantheon.Radio` |
| `accounts\*\mod-ranks.json*` | The rank of each mod in your newest inventory copy, to tell the next rank-up | Yours | 2 MB expected | Replaced at every inventory copy. | `Pantheon.Account` |
| `accounts\*\portau-games.jsonl*` | Portau games you played, move by move, with the opponent's name | Yours | 20 MB expected | The newest 200 games of each account. | `Pantheon.PortauGames` |
| `accounts\*\portau-record.jsonl*` | Who you played Portau against, and how each game ended | Yours | 2 MB expected | The newest 5,000 games of each account; you can take out one opponent or all. | `Pantheon.PortauGames` |
| `accounts\*\rankups.json*` | Mods and arcanes you ranked up | Yours | 2 MB expected | The newest 3,000 rank-ups of each account. | `Pantheon.Account` |
| `accounts\*\self-check.json*` | Up to where Pantheon has compared its own mission results | Yours | 1 MB expected | Replaced at every check. | `Pantheon.SelfCheck` |
| `appupdate.json*` | When a new version was last looked for | Fetched again | 1 MB | Replaced each time. | `Pantheon.AppUpdate` |
| `backups` | A copy of what an update moved or reshaped | Yours | 100 MB expected | Yours: never deleted by itself. One copy for each change of shape. | `Pantheon.Migrate` |
| `cache` | The current world state, and digests of game sessions | Fetched again | 110 MB | Digests: 200 files, 100 MB, those of older rules first. | `Pantheon.EeLog` |
| `cephalon` | Cephalon's own record of its answers | Log | 45 MB | At 20 MB a new file is started; one older file is kept. | `Pantheon.Cephalon` |
| `connect-browser` | The browser of a sign-in with the profile | Browser | 250 MB | Deleted when the sign-in ends; one left by a run that was cut off, at the next start. | `Pantheon.Connect` |
| `dev-helper-out.txt*` | Development builds: the helper's last words | Development only | 2 MB | Replaced at each start. | `Start-PantheonDevKeeper` |
| `dev-keeper.log*` | Development builds: what the keeper that restarts Pantheon did | Development only | 2 MB | Past 2 MB the oldest lines go, at the next start. | `Start-PantheonDevKeeper` |
| `dev-logwatch` | Development builds: log lines, memory figures, Portau games as text | Development only | 150 MB | The newest 12 logs; the rest by each file's own limit. | `Pantheon.LogWatch` |
| `dev-logwatch\corner` | Development builds: the corner minimap | Development only | 20 MB | Kept until its tile is built and checked; on hold, no age limit until then. 18 pictures at most: 3 of each size of the minimap, 12 in all, and 6 without one, which go as soon as two show it. Saved from its pictures: the minimap's place and size (in the name). | `Pantheon.CornerKeep` |
| `dev-logwatch\duviri` | Development builds: Duviri rolls and decree screens | Development only | 100 MB | A decree screen's pictures go once the decrees offered are read and saved: the newest 3 such screens stay as examples, and the newest 10 not read. The rolls, as text, stay while they are studied. Saved from its pictures: the decrees' names read (decrees.jsonl). | `Pantheon.DuviriRolls` |
| `dev-logwatch\duviri\account-seeds.jsonl` | Development builds: Duviri seeds of the account | Development only | 2 MB | Past 2 MB the oldest lines go, at the next start. | `Pantheon.DuviriRolls` |
| `dev-logwatch\duviri\decrees.jsonl` | Development builds: decrees offered, as text | Development only | 5 MB | Past 5 MB the oldest lines go, at the next start. | `Pantheon.DuviriRolls` |
| `dev-logwatch\duviri\owned` | Development builds: what you owned at each Duviri roll | Development only | 10 MB | The oldest go first. | `Pantheon.DuviriRolls` |
| `dev-logwatch\duviri\rolls.jsonl` | Development builds: Duviri rolls, as text | Development only | 20 MB | Past 20 MB (about eight months) the oldest lines go, at the next start. | `Pantheon.DuviriRolls` |
| `dev-logwatch\joker.jsonl` | Development builds: how soon each Spy vault's Joker was heard and shown, and how its consoles were pressed and followed, as numbers | Development only | 1 MB | Past 64 KB the newest 200 lines stay. | `Pantheon.Helper` |
| `dev-logwatch\panels` | Development builds: the objective panel and the boss bar | Development only | 105 MB | Once a mission is over, only examples stay of its pictures: of each mode and screen shape one surely read for each fifth of the value and the newest 20 doubtful, of each boss one for each third of the bar and 10 doubtful. Those from before 26 December 2026, 14:00 UTC stay until gone through by hand. Full at 90 MB: no new ones, 15 MB more only for the boss bar and two excavators at once; the list of looks is cut at 5 MB. Saved from its pictures: numbers read (looks.jsonl). | `Pantheon.PanelKeep` |
| `dev-logwatch\portau` | Development builds: Portau hands and boards | Development only | 70 MB | Kept until packed into labelled cards and checked (then tools\Measure-PortauCards.ps1 -Delete), or until the card reader is proven; on hold, no age limit until then. Full at 60 MB of pictures: no new ones; the list of looks stops at 10 MB. Saved from its pictures: each look's reading (looks.jsonl). | `Pantheon.PortauKeep` |
| `dev-logwatch\portau-cards` | Development builds: small labelled pictures of Portau cards | Development only | 60 MB | Kept: the card reader is taught and tested on them. Made by hand (tools\Measure-PortauCards.ps1 -Pack), one set for each game. Saved from its pictures: each card's label (labels.json). | `Measure-PortauCards` |
| `dev-logwatch\portau-kept-*` | Development builds: Portau pictures set aside to teach the reader | Development only | 400 MB | Kept until the reader is settled on small crops; on hold, no age limit until the card reader is proven (then 14 days). Saved from its pictures: card labels and small crops. | `Pantheon.DevClean` |
| `dev-logwatch\screens` | Development builds: squad reactant counts, the 1999 calendar, the Spy vault's Joker code and its consoles | Development only | 120 MB | 116 pictures at most: 32 of a vault with its consoles, 24 of the counts (without the names beside them), 10 of the calendar, 50 of the code (20 of them with a symbol not told); no more once a kind is full. On hold, no age limit, until each one's reader is proven; then 3 days. Saved from its pictures: the counts, whether the calendar was found, how surely the code was, and the consoles told (in the name). | `Pantheon.ScreenKeep` |
| `dev-logwatch\vendor` | Development builds: vendor panels not read surely, and ten that were, to test on | Development only | 20 MB | Kept until its reader gives the same results on them before and after; on hold, no age limit until then (then tools\Measure-VendorPanels.ps1 -Delete). Full at 20 MB: no new ones. Saved from its pictures: wares and prices read (panels.jsonl). | `Pantheon.VendorKeep` |
| `dev-playwatch` | Development builds: recordings the trail reader is tested on | Development only | 400 MB | Kept until the trail reader is proven in play; on hold, no age limit until then. Its set of clips: 200 MB, the oldest out first. Saved from its pictures: the way walked and its times. | `Pantheon.Trail` |
| `dev-tiles` | Development builds: map tiles tried out | Development only | 20 MB | Deleted by hand when a trial ends. | `Pantheon.Tiles` |
| `devupdate.json*` | Development builds: the same | Development only | 1 MB | Replaced each time. | `Pantheon.DevUpdate` |
| `dialogue` | Development builds: dialogue lines learned in play, their words, your answers, and each line's pattern of tones (no recording); how loud a Spy console's sound and a syndicate medallion's hum are, as numbers | Yours | 10 MB expected | At most 1,000 lines; past that the least heard go, never one you answered. The newest 16 pressed Spy consoles. One round of each tileset's medallion hum, and the newest 100 reward popups. Pictures of a line's box: at most 200, each deleted with your answer. Saved from its pictures: words and speaker (lines.json). | `Pantheon.Dialogue` |
| `eelog` | What was read from each game session | Yours | 100 MB expected | The newest 50 sessions of each account. | `Pantheon.EeLog` |
| `errors` | Whether the notice about error reports was answered, and which kinds of error were reported | Yours | 1 MB expected | One small file, written over each time; at most 300 kinds of error, each as a short code. | `Pantheon.ErrorReports` |
| `friends` | Friends you added by file | Yours | 10 MB expected | Yours: never deleted by itself. Of a damaged list, the newest four damaged copies stay (.unreadable). | `Pantheon.Friends` |
| `gamedata` | Game data from Digital Extremes | Fetched again | 150 MB | The current build, the one before it and two snapshots. | `Pantheon.Data` |
| `input-learn` | Development builds: a trial of reading the controls | Development only | 10 MB | Deleted by hand when the trial ends. | `Pantheon.DevClean` |
| `kairos-watch.json*` | What the schedule watcher last saw | Fetched again | 1 MB | Replaced each time. | `Pantheon.Kairos` |
| `logs` | What Pantheon asked the internet for | Log | 4 MB | Past 4 MB the oldest lines go, at the next start. | `Pantheon.Storage` |
| `market` | Prices from warframe.market | Fetched again | 10 MB | The oldest go first, and are asked again when you want them. | `Pantheon.Storage` |
| `migrations.json*` | Which changes of shape were made | Yours | 1 MB expected | Yours: never deleted by itself. | `Pantheon.Migrate` |
| `news` | News posts and their pictures | Fetched again | 60 MB | The oldest posts go first. | `Pantheon.Storage` |
| `news-browser` | The browser that reads the forum | Browser | 250 MB | As the window's. | `Pantheon.BrowserFiles` |
| `oracle` | Cycle times | Fetched again | 2 MB | Replaced each time. | `Pantheon.Oracle` |
| `overframe` | Builds read from Overframe | Fetched again | 30 MB | The newest 100. | `Pantheon.Overframe` |
| `overframe-browser` | The browser that reads Overframe | Browser | 250 MB | As the window's. | `Pantheon.BrowserFiles` |
| `pictures` | The list of item pictures | Fetched again | 40 MB | One list, replaced with each game build. | `Pantheon.Pictures` |
| `pictures\files` | Item pictures from Digital Extremes | Fetched again | 260 MB | Past 250 MB those not shown for longest go, down to 200 MB. | `Pantheon.Pictures` |
| `pictures\wiki*` | Pictures from the wiki | Fetched again | 30 MB | The oldest go first, and are fetched again when shown. | `Pantheon.Storage` |
| `problems` | Steps of Pantheon that failed, and when it started and stopped | Log | 1 MB | Past 1 MB the oldest lines go, at the next start. | `Pantheon.Helper` |
| `readers` | Word lists of the screen readers, and what the vendors' price panels' heading looks like | Fetched again | 20 MB | Those of the current game build. | `Pantheon.VendorPrices` |
| `schedules` | Rotation schedules | Fetched again | 10 MB | Replaced each time. | `Pantheon.Schedules` |
| `shops` | Shop tables made on this PC | Fetched again | 20 MB | Replaced each time. | `Pantheon.Shops` |
| `site-browser` | Iris: pages, sign-ins and its lists | Browser | 300 MB | As the window's. Clear browsing data in Iris deletes the rest. | `Pantheon.BrowserFiles` |
| `social` | Mitra: your key, posts, friends' posts and messages | Yours | 260 MB expected | Friends' posts: the oldest go past 200 MB; messages after 30 days. Of a damaged friend list or card, the newest four damaged copies stay (.unreadable). | `Pantheon.Social` |
| `tiles` | Map tiles learned from your missions | Yours | 150 MB expected | At most 1,200 tiles; the maps kept by older versions stay until they are no longer needed, and no new ones are added. How the last mission's map went is one small file, written over each time. Development builds also keep what the newest two missions' maps were made of (lines and places, up to 40 MB each), the newest 10 maps as they were cut into tiles with the way you walked, and the corrections made by hand (at most 2,000; the last 20 can be undone). What happens in each tile (tags.json) is counts by mission type, without dates or missions: at most 16 tags a tile, 32 places a tag (16 of them learned) and 6,000 tiles. Development builds also note which kept missions were read for them, by their start (spots-read.txt, the last 1,000). The rooms other players' maps agree on (tiles\common, 20 MB at most) are replaced by each newer set, and deleted once a new version of Pantheon brings a newer one. | `Pantheon.Tiles` |
| `trainer` | Trainer: recordings and labels you made | Yours | 800 MB expected | Labels and answers: only when you delete them. Whole pictures go once what they show is saved and checked; those waiting have limits (500 MB of recordings, 300 MB of others). None goes for its age while a reader it is an example for is not proven, or its reading is missing or doubtful. Those from before 2026-12-27 (UTC) are on hold: only the limit of the whole folder takes them. That limit is kept a minute after a start and when the trainer opens: second copies go at once, then the least needed pictures, the oldest first; never answers, labels or answered crops. Saved from its pictures: icons, numbers, screens and words with your answers (dataset, screens.jsonl), menu labels (snapshots), what was seen (frames.jsonl). | `Pantheon.Trainer` |
| `trainer\errors.log` | What went wrong in the trainer | Log | 1 MB | Past 1 MB the oldest lines go, at the next start. | `Pantheon-Trainer` |
| `updater.json*` | When Warframe's updates came | Fetched again | 1 MB | Replaced each time. | `Pantheon.Updater` |
| `updates` | A download of a new version | Fetched again | 150 MB | One at most; deleted once it is installed, refused or replaced by a newer one. | `Pantheon.AppUpdate` |
| `vendors` | Vendor prices you have seen, what a shop asked when you bought, and prices you set yourself | Yours | 10 MB expected | 60 weeks, 3,000 rows; 2,000 prices set by you; each file with the one before it. | `Pantheon.VendorPrices` |
| `videos` | Lists of the channels you follow | Fetched again | 20 MB | 30 days after a video leaves its channel's list. | `Pantheon.Videos` |
| `wake.json*` | When Pantheon last woke the PC | Fetched again | 1 MB | Replaced each time. | `Pantheon.Updater` |
| `wiki` | The wiki's stock report | Fetched again | 5 MB | Replaced each time. | `Pantheon.Ebisu` |
| `window` | Pantheon's own window (WebView2) | Browser | 250 MB | Its page cache is kept near 50 MB and cleared at the next start past 75 MB; parts Pantheon never uses and crash reports past 20 MB are deleted. Sign-ins and settings stay. | `Pantheon.BrowserFiles` |

## %APPDATA%\Pantheon

| File or folder | What it is | Kind | At most | What removes it | Kept in order by |
|---|---|---|---|---|---|
| `*.unreadable-*` | A list of yours that was damaged, kept aside when a fresh one was started | Yours | 5 MB expected | The newest four of each list. | `Pantheon.FilePlace` |
| `accounts` | Goals and benches of each account | Yours | 20 MB expected | Yours: never deleted by itself. Of a damaged list, the newest four damaged copies stay (.unreadable). | `Pantheon.AccountStores` |
| `alerts.json*` | Your alerts | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Alerts` |
| `benches.json*` | Benches from before accounts had their own | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Goals` |
| `builds.json*` | Your builds | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `checks.json*` | Your damage checks | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `expected-changes.json*` | Changes you said to expect | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Expected` |
| `frame-builds.json*` | Your Warframe builds | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `gear-builds.json*` | Your companion and other gear builds | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `goals.json*` | Goals from before accounts had their own | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Goals` |
| `kairos.json*` | Your tasks and phone alerts | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Kairos` |
| `loadouts.json*` | Your loadouts | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `relay.json*` | Your relay choice | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Relay` |
| `samples.json*` | Your damage samples | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Builds` |
| `settings.json*` | Your settings | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Helper` |
| `site-browser.json*` | Iris's settings and bookmarks | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.SiteBrowser` |
| `videos-key.json*` | Your YouTube key | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Videos` |
| `videos.json*` | The channels you follow | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Videos` |
| `views.json*` | Your saved views | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Views` |
| `window.json*` | Where the window was | Yours | 5 MB expected | Yours: never deleted by itself. | `Pantheon.Window` |
