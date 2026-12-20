# Rules for agents working on Pantheon

Pantheon is a Warframe build planner and account companion for Windows (Linux later). Read this file before changing anything. The maintainer decides what goes in; a contributor or agent builds, tests, documents and asks.

## Constraints
- **C1 Anyone's PC.** No paths, names, tokens or data from the maintainer's machine in the repo or the app. Per-user data lives under the user's own profile folders.
- **C2 AlecaFrame is optional.** Every feature works with JSON import or manual entry. Work toward full independence from AlecaFrame.
- **C3 The game.** Screenshots of the game window are allowed. Never send clicks or keys to the game, never read or hook its process or memory. EE.log is read-only.
- **C4 Security software.** No new .exe. Readable scripts run by Windows' own `powershell.exe`. In scripts: no words built from `[char]` codes, no hidden PowerShell child processes, no `-EncodedCommand`. Background work uses runspaces.
- **C5 Scope switch.** "My account" vs "all content" everywhere.
- **C6 Sources.** Every game number in data tables carries its source URL, read date and tag ([V] verified / [S] summary / [K] unsourced / [?] unknown).
- **C7 AI restricted.** AI is used only by a feature whose purpose is AI, never to supply other functionality. Data refreshes are scripts.

## Repository
- This repository is public. No names, accounts, addresses, tokens, real inventories or tracker links, ever. Test data is made up. The small crops of the game's screen under `tests/fixtures/plates` and `tests/fixtures/maps` are the one exception: they show no account details.
- Before any commit, search the diff for `C:\Users\`, `/home/`, private addresses (`100.`, `192.168.`), tokens and real account data.
- Commit or push only when the maintainer asks. Subject: `Pantheon <version>: <what users get>`.

## Layout
| Path | Holds |
|---|---|
| `Start-Pantheon.cmd` | The launcher users double-click |
| `helper/` | The local helper (PowerShell 5.1): serves the page on `127.0.0.1`, reads local files, fetches public data |
| `app/` | The page: HTML, CSS, JS. Pure engine code goes in `app/js/engine/` (no file or network access) |
| `tools/` | Developer scripts: tests, version bump, data tools |
| `tests/fixtures/` | Made-up inputs for tests |
| `docs/` | The player's docs: user guide, security and privacy, troubleshooting, version history, data sources |

## Where Pantheon writes (each has a test override)
| What | Default | Override |
|---|---|---|
| Game data, caches, logs, account snapshots | `%LOCALAPPDATA%\Pantheon` | `PANTHEON_HOME` |
| User settings, builds, goals | `%APPDATA%\Pantheon` | `PANTHEON_CONFIG` |
| AlecaFrame inventory file (read only) | `%LOCALAPPDATA%\AlecaFrame\lastData.dat` | `PANTHEON_ALECA_FILE` |
| EE.log (read only) | `%LOCALAPPDATA%\Warframe\EE.log` | `PANTHEON_EELOG` |
| World state source | `https://api.warframe.com/cdn/worldState.php` | `PANTHEON_WORLDSTATE` (URL or file) |
| DE public profile (read only, by account id) | `https://api.warframe.com/cdn/getProfileViewingData.php?playerId=<id>` (other platforms: `api-ps4`, `api-xb1`, `api-swi`, `api-mob`, `api-and`) | `PANTHEON_PROFILE_SOURCE` (URL template with `{id}`, or a folder of `<id>.json` / `<id>.status` for tests); limits `PANTHEON_PROFILE_MIN_AGE_MS` (default 1 h per account), `PANTHEON_PROFILE_GAP_MS` (default 2 min between lookups); no answer or HTTP 5xx is retried up to 3 times after 1, 2, 4 times the longer of the two, within both limits |
| DE export index / files | `https://origin.warframe.com/PublicExport/index_en.txt.lzma`, `https://content.warframe.com/PublicExport/Manifest/` | `PANTHEON_EXPORT_INDEX`, `PANTHEON_EXPORT_BASE` (URL or folder), `PANTHEON_EXPORT_WANT` (comma list) |

| Drop tables | `https://drops.warframestat.us/data/` (`all.json`, `info.json`) | `PANTHEON_DROPS_BASE` (URL or folder; `off` to skip) |
| Trade prices, one item (Seshat "Get prices" only) | `https://api.warframe.market/v1/items/<item>/statistics` | `PANTHEON_MARKET` (URL or a folder of `<item>.json`; `off` to skip) |
| Daily Prime price list (same button) | `https://api.warframestat.us/wfinfo/prices`, kept 12 h | `PANTHEON_PRIME_PRICES` (file or `off`); unset with `PANTHEON_MARKET` a folder, it reads `<folder>\wfinfo-prices.json`, so tests never fetch it |
| DE's own drop tables (reward audit) | `https://www.warframe.com/droptables` (redirects to DE's asset host), parsed into `DeDrops.json`; a failure is a warning only | `PANTHEON_DE_DROPS` (URL or file; `off` to skip). Tests point it at `tests/fixtures/de-drops/droptables.html` and never fetch the live page |
| DE's news (Huginn) | Forum RSS feeds `https://forums.warframe.com/forum/{3-pc-update-notes,123-developer-workshop-update-notes,170-announcements-events}.xml/`; the world state's `Events`; older posts from `https://web.archive.org` (CDX index, `id_` copies) and `https://archive.org/wayback/available`. The forum's HTML pages sit behind a bot check: never try to get past it | `PANTHEON_NEWS_SOURCE` (a folder: each URL read from the file `Get-PantheonNewsFixtureName` names, `.status` / `.etag` beside it), `PANTHEON_NEWS_GAP_MS` (Wayback gap, default 2000), `PANTHEON_NEWS_AUTO=0` (no automatic runs). Tests use `tests/fixtures/news` and `news-bad` and never fetch the live sites |
| A build saved on Overframe (Hephaestus > Saved builds, "Add a build from an Overframe link"; Go to) | The one page the player names, `https://overframe.gg/build/<number>/`, opened in the player's installed Chromium browser off the screen with its own profile (`<PANTHEON_HOME>\overframe-browser`, sound muted); one page per press, kept a day in `<PANTHEON_HOME>\overframe\<number>.json`. A browser check ("Just a moment...") brings the window on screen for the player: Pantheon never answers it. "?bs=" links are read without any request | `PANTHEON_OVERFRAME_FAKE` (a folder holding `pages.js` from `tests/fixtures/overframe` and `mode.txt`: open, check or closed; no browser starts), `PANTHEON_NEWS_CHECK_WAIT_MS` (how long a check waits for the player) |

Other switches: `PANTHEON_PORT`, `PANTHEON_NO_BROWSER=1`, `PANTHEON_DRYRUN=1`, `PANTHEON_NO_AUTODATA=1` (no game-data download on start), `PANTHEON_CONNECT_COOKIES` (test only: a JSON cookie file the "Connect account by login" flow reads instead of launching a real browser), `PANTHEON_EELOG_EVERY_MS` (how often a changed EE.log is re-read; default 30000). `PANTHEON_EELOG_MAX_MS` (how long one reading of EE.log for the session records may run before it is taken as hung and stopped, the next one starting afresh; default 600000). `PANTHEON_LOCALAPPDATA` (test only: the folder the game's log and AlecaFrame's file are looked for under, instead of `%LOCALAPPDATA%`; more folders after a `;` stand for a redirected one, `helper/Pantheon.GameFiles.psm1`), `PANTHEON_PICK_FILE` (test only: answers the Game files Choose button with that path, or `cancel`, instead of Windows' Open window). `PANTHEON_SNAPSHOT_KEEP` (how many older game versions are kept by themselves as `gamedata\snap-*` snapshots when a newer one comes; default 3, 0 = none). `PANTHEON_RETRY_MS` (the waits, in ms, between tries when DE's servers answer 5xx or not in time, for the Public Export, the drop tables, the world state and the news, `helper/Pantheon.Retry.psm1`; a comma list, `0` = one try only; tests set it short). DE's public profile lookup does not try again yet. EE.log reading (`helper/Pantheon.EeLog.psm1`, setting `eelog`) is opt-in and off by default; tests point `PANTHEON_EELOG` at `tests/fixtures/eelog/EE.log` and never read the maintainer's log.

"Connect account by login" (`helper/Pantheon.Connect.psm1`) launches the user's best **installed** Chromium browser in a throwaway profile under `%LOCALAPPDATA%\Pantheon\connect-browser`, pointed only at warframe.com, to read the account id from the `user-info` cookie. Supported and ranked best-first for this task (`$script:BrowserCatalog`): Chrome, Edge, Chromium, Brave, Vivaldi, Opera; Pantheon uses the lowest-ranked one present. Firefox/Safari can't be driven (no DevTools cookie protocol) → manual paste. It ships no browser (keeps C4), never touches the user's normal browser profile, never sees the password, keeps only the 24-hex account id (never the cookie/session), kills only the PID it started, and deletes the throwaway profile after. Tests must use `PANTHEON_CONNECT_COOKIES` and never launch a real browser.

Wiki-derived tables (`app/data/wiki/`) are a committed snapshot; Pantheon never contacts the wiki at run time. Refresh them with `py -3 -I tools/data/update_wiki_tables.py` (developer only; Python 3 standard library) and review `sources.json` warnings before committing. `--abilities` also reads each ability's page through `api.php` (about ten calls, one a second); check its `report` (missing pages, pages without the ability box) before committing. After any refresh, and before committing it, run `py -3 -I tools/data/compare_wiki_tables.py`: it compares the new tables with the last commit and writes `app/data/wiki/changes.json`, which makes the app warn on every ability whose numbers changed and whose maths was written by hand. Go over that maths, then clear the entry with `--reviewed "Name"`.

## Testing
- `tools\Test-Pantheon.ps1` runs the suite against a scratch folder and fixtures. It never touches real user data, never opens a browser, and stops only what it started.
- On a branch, `tools\Test-Pantheon.ps1 -Changed` runs the checks outside blocks and the blocks your changes touch; a merge into master needs the full run (the only one that writes `tests\last-pass.json`).
- Tagging: add a check inside the block it belongs to (`if (Test-Block 'tag') {` ... `} # Test-Block end`), or outside every block, where it always runs. A new block or a new file gets its tags in `tools\test-map.json`, and a block that uses another block's values names it under `needs`.
- Agents never start the maintainer's copy of Pantheon or other apps of the maintainer from their shell.
- Say plainly what was tested on made-up data and what a person has confirmed in the game.

## Releasing
- Run `tools\Test-Pantheon.ps1`, then `tools\Build-Release.ps1`. The release script refuses files that differ from the last passing run and any private details in shipping files. Only `helper/`, `app/`, the launcher, `version.json` and the player docs ship (never tests or tools).
- Handing a zip to anyone is the maintainer's decision; build it, then ask.

## Style
- Times are unix milliseconds, shown in local time. JSON, UTF-8. Scripts stay ASCII; accented text goes in JSON escapes.
- PowerShell: Verb-Noun function names, distinct variable names (case-insensitive), absolute paths for `[IO.File]`.
- Every file starts with a comment saying what it is for, what it sends where, and what it refuses.
- Name alternatives whenever a third-party tool is mentioned in docs.
