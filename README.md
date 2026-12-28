# Pantheon

Version: 0.1.97 (in development)

A free companion planner for Warframe on Windows. Pantheon reads what you own, shows how strong your builds are against each enemy faction, works out what any build or goal would cost and how long it would take, tracks your account's progress and your missions, and keeps your daily and weekly to-dos in one place. While you play, Heimdall follows the mission live and can put small alerts and gauges over the game.

It never clicks, types or reads the game's memory. Every number traces back to a source.

## Download
**[Download the latest Pantheon](https://github.com/pantheon-labs-hq/pantheon/releases/latest)**

1. On that page, under **Assets**, download **Pantheon-<version>.zip**.
2. Right-click the zip, choose **Properties**, tick **Unblock** if it is there, then **OK**.
3. Right-click the zip, **Extract All…**, and pick a folder you will keep, for example `Documents\Pantheon`.
4. In that folder, double-click **Start-Pantheon.cmd**. If Windows SmartScreen asks, choose **More info**, then **Run anyway**. If Windows 11 blocks it with no **Run anyway** (its Smart App Control does that to downloaded scripts), delete the folder, do step 2, and extract the zip again.

Pantheon needs Windows 10 or 11. It needs no installer and no administrator rights. Every version, with a checksum file to check the zip against, is on the [Releases page](https://github.com/pantheon-labs-hq/pantheon/releases). `INSTALL.md` has the full steps, and how to update or remove it.

## Help and contact
| Where | What for |
|---|---|
| [pantheon-labs-hq.com](https://pantheon-labs-hq.com) | Pantheon's website, with the download |
| [Help](https://pantheon-labs-hq.com/help) | Common questions, with a search box |
| [Discord](https://pantheon-labs-hq.com/discord) | Ask other players and hear about new versions |
| [Report a problem](https://pantheon-labs-hq.com/report) | A private form; the same as **Settings > About > Report a problem** |
| [Share an idea](https://pantheon-labs-hq.com/idea) | A private form; the same as **Settings > About > Share an idea** |

The forms run at Tally (tally.so). The [privacy notice](https://relay.pantheon-labs-hq.com/privacy) says what happens to what you send, on the website, in the forms and on the Discord server.

## What it does
Pantheon is a set of pages, each with one job and named after a mythic figure.

| Page | What you use it for |
|---|---|
| **Hephaestus** | Try a weapon or Warframe build and see what it does. It opens on a whole loadout, laid out like the game's Arsenal, and says which mods and arcanes your loadout can actually set off. |
| **Omoikane** | Ask for the best build for a weapon or Warframe against an enemy, from what you own or from everything in the game. |
| **Athena** | See which of your builds handles each enemy faction, and where you have a gap. |
| **Thoth** | Have every build you own checked at once. |
| **Ganesha** | Set a goal and see everything it still takes and where to get it. |
| **Seshat** | See what your goals cost, what is free to spend, and what your spare parts sell for. |
| **Kairos** | See what is on in the game now, what ends soon, and your daily and weekly to-dos. |
| **Ebisu** | Syndicate standing, the shops, and a shopping list. |
| **Lachesis** | Your missions: what you played, how long it took and what you earned. |
| **Heimdall** | The mission you are playing, live, for a second screen: the objective, your squad, bosses and Black Rain with when the next is likely, syndicate death squads, Kuva Larvlings, Security Bypasses and fissure reactant. It can also show alerts over the game, a ring with the chance of a boss (and of Black Rain), a health ring on each Kuva siphon, and the time life support has left. |
| **Muninn, Norns, Lugh** | What you own, what changed between reads of your account, and how far along you are. |
| **Mímir, Huginn, Hermes** | Look up any item or ability, read what a game update changed, and see where each number comes from. |

`docs/user-guide.md` explains each page.

## What it reads and what it sends
- **Your account** comes from AlecaFrame's inventory file on your PC, read only, or from an inventory file you choose. Pantheon works without AlecaFrame.
- **Nothing about your account leaves your PC** unless you switch a feature on that says so. Pantheon asks Digital Extremes for the public game data and the world state, and a few community sites for public tables, and looks for its own updates on GitHub.
- **The game's log and screen**, only if you switch them on: Heimdall and Lachesis read the game's log file `EE.log` (read only), and Heimdall can look at the game's window while it is in front (a boss's health bar, the mission panel's numbers), reading each picture on your PC and throwing it away at once. In a Fornax Spy mission it also listens to Warframe's own sound, and no other program's, for the chime of a vault's Joker, and keeps none of it. Its alerts and gauges over the game are windows of its own that clicks go through.
- **Map tiles**: the shapes of the rooms your missions drew, with what happens in them, go to Pantheon's server without your name or account, and the rooms other players mapped come to you. Pantheon tells you before the first one goes; in Europe it asks.
- **Errors** in Pantheon are reported to the same server, after a notice, with an off switch. Settings shows the exact words that would be sent.
- **It never touches the game**: no clicks, no keys, no reading of the game's memory.

`docs/security.md` lists every request Pantheon makes and every file it reads or writes.

## Status
In development, made by one person (the version is at the top of this page). The numbers are worked out from Digital Extremes' game data and the WARFRAME Wiki's formulas. In 0.0.2 to 0.0.4 the bench's numbers for a set of real builds were checked against the game's Arsenal; many others have not been checked against the game yet, and the pages say where a number is an estimate. Expect rough edges.

Windows will warn on the first start, because Pantheon is plain scripts and not a signed program. `INSTALL.md` says what to press.

## Building on it
`AGENTS.md` holds the rules for changing the code, where Pantheon writes its files, and how to run the tests (`tools\Test-Pantheon.ps1` for the helper, `tests/js/engine-tests.html` for the page's maths).

## Credits
Game data comes from Digital Extremes' Public Export and world state, drop tables parsed by the WFCD community (warframe-drop-data, from Digital Extremes' official drop tables), and the WARFRAME Wiki (CC BY-NC-SA; enemy and damage tables, see `app/data/wiki/README.md`). Vendor prices are read from the game's files by warframe-public-export-plus (Calamity, Inc. and contributors, MIT licence; see `app/data/game/LICENSE-public-export-plus.txt`). Pantheon is free and non-commercial. Warframe and related assets are property of Digital Extremes Ltd; Pantheon is not affiliated with or endorsed by them. AlecaFrame's inventory file format: thanks to AlecaFrame and to the WFHelper project, whose open-source reader showed how it is stored.
