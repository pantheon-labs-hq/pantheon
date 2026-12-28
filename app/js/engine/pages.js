// Pantheon engine: the list of pages, how they are grouped in the sidebar and the "Go to" panel, and the "Go to" search over
// them. Pure functions; the page shell (main.js) draws from this.
// Each page: id, menu (the button's label: what the page is for, s57), name (its own name, the page's title), job (a few plain words: what the page is for, shown under the name in the top
// row and in the browser tab), does (a plain line for the panel), row (it sits in the top row), words (more words a
// player might type to find it, the page's old title among them).
'use strict';

(function (global) {
  const GROUPS = [
    { id: 'play', name: 'Play', pages: [
      { id: 'kairos', menu: 'World', name: 'Kairos', job: 'What is on', does: 'What is on in the game now', row: true, words: 'timing today fissures sortie invasions alerts baro cycles events nightwave dark refractory archimedea helminth invigorations' },
      { id: 'heimdall', menu: 'Live', name: 'Heimdall', job: 'Live mission', does: 'The mission you are playing, live', words: 'live now companion squad objective boss black rain fissure relic second screen watch' },
      { id: 'lachesis', menu: 'Missions', name: 'Lachesis', job: 'Your missions', does: 'Your missions', row: true, words: 'fortune missions log rewards history last mission' },
      { id: 'janus', menu: 'Your stats', name: 'Janus', job: 'Your stats', does: 'Your week, month, year and all time, your year in review, and what changed', words: 'stats week month year all time recap year in review replay wrapped hours played norns timeline changes history between imports' }
    ] },
    { id: 'build', name: 'Build', pages: [
      { id: 'hephaestus', menu: 'Build', name: 'Hephaestus', job: 'Build gear', does: 'Build a weapon or a Warframe', row: true, words: 'forge mods damage weapon warframe companion bench arcane riven' },
      { id: 'athena', menu: 'Enemies', name: 'Athena', job: 'Against enemies', does: 'Your builds against each enemy', row: true, words: 'war enemy faction time to kill best build' },
      { id: 'thoth', menu: 'Build check', name: 'Thoth', job: 'Build faults', does: 'What is wrong with each build', words: 'grades check faults mistakes review' }
    ] },
    { id: 'collect', name: 'Collect', pages: [
      { id: 'ganesha', menu: 'Goals', name: 'Ganesha', job: 'Goals and costs', does: 'Goals and what they cost', row: true, words: 'paths missing buy foundry parts farm need' },
      { id: 'omoikane', menu: 'Next steps', name: 'Omoikane', job: 'What to do next', does: 'What to do next, and why', words: 'counsel advice next plan order rank up' },
      { id: 'muninn', menu: 'Inventory', name: 'Muninn', job: 'What you own', does: 'What you own', words: 'memory account inventory arsenal import alecaframe resources rivens' },
      { id: 'lugh', menu: 'Mastery', name: 'Lugh', job: 'Mastery', does: 'Mastery and progress', words: 'mastery rank quests star chart syndicates progress' },
      { id: 'ebisu', menu: 'Shops', name: 'Ebisu', job: 'Shops, standing', does: 'Shops and standing', row: true, words: 'trade vendor syndicate buy standing trade-in wares' },
      { id: 'seshat', menu: 'Ledger', name: 'Seshat', job: 'The ledger', does: 'Costs, sales and earnings', words: 'ledger credits platinum sell spare earned' }
    ] },
    { id: 'community', name: 'Community', pages: [
      { id: 'friends', menu: 'Friends', name: 'Mitra', job: 'Friends', does: 'Your friends\' accounts, from their files', words: 'friends share shared account file compare friend import' },
      { id: 'huginn', menu: 'News', name: 'Huginn', job: 'News', does: 'News and update notes', words: 'news patch notes hotfix update devstream workshop' },
      { id: 'videos', menu: 'Videos', name: 'Bragi', job: 'Videos', does: 'YouTube channels and videos, sorted your way', words: 'videos youtube channels creators builds guides watch tags' },
      { id: 'sites', menu: 'Websites', name: 'Iris', job: 'Warframe websites', does: 'Warframe websites in a browser of their own', words: 'browser web sites websites internet bookmarks forums wiki market overframe steamdb tabs' }
    ] },
    { id: 'reference', name: 'Reference', pages: [
      { id: 'mimir', menu: 'Look up', name: 'Mímir', job: 'Look up an item', does: 'Look up any item', words: 'mimir knowledge search item drops enemies abilities game data patch almanac' },
      { id: 'tiles', menu: 'Tiles', name: 'Daedalus', job: 'Level tiles', does: 'The level tiles Pantheon has learned from your missions', words: 'tiles tileset rooms map level connectors labyrinth layout' },
      { id: 'hermes', menu: 'Sources', name: 'Hermes', job: 'Data sources', does: 'Where the data comes from', words: 'connections sources wiki out of date' },
      { id: 'settings', menu: 'Settings', name: 'Settings', job: '', does: 'Themes, switches, updates', words: 'theme text size window updates phone warframe updates about' }
    ] }
  ];
  const HOME = { id: 'home', name: 'Pantheon', job: 'Home', does: 'Home', words: 'home start' };

  // (Plan 49) Each page's tabs, for the "Go to" search: the id the page's code gives the tab, its label, and more words
  // a player might type to find it. inside: the tab of the page it sits under (Hephaestus's weapon views sit under its
  // Weapon tab, and remember their own tab as 'hephaestus.weapon'). Tabs made from data (a syndicate, a news post's
  // versions) are not listed. tests/js/search.tests.js checks this list against the pages' code.
  const TABS = {
    hephaestus: [
      { id: 'loadout', label: 'Loadout', words: 'loadout gear set equipped' },
      { id: 'build', label: 'Weapon', words: 'weapon build mods primary secondary melee' },
      { id: 'frame', label: 'Warframe', words: 'warframe build frame abilities helminth shards exalted weapon appearance' },
      { id: 'companion', label: 'Companion', words: 'companion sentinel kavat kubrow moa hound pet' },
      { id: 'vehicle', label: 'Archwing and Necramech', words: 'archwing necramech vehicle mech' },
      { id: 'operator', label: 'Operator and Amp', words: 'operator amp focus drifter' },
      { id: 'railjack', label: 'Railjack', words: 'railjack ship plexus' },
      { id: 'saved', label: 'Saved builds', words: 'saved builds library share code' },
      { id: 'mods', label: 'Mods', words: 'weapon mods slots', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'damage', label: 'Damage', words: 'damage numbers dps crit status', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'grade', label: 'Grade and cost', words: 'grade cost forma', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'kata', label: 'Check against the game', words: 'check game arsenal compare', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'hits', label: 'Hit check', words: 'hits check', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'notes', label: 'Patch notes', words: 'patch notes changes weapon', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'look', label: 'Appearance', words: 'look cosmetics skins colours colors fashion appearance', inside: 'build', key: 'hephaestus.weapon' },
      { id: 'weapons', label: 'Weapon builds', words: 'saved weapon builds library', inside: 'saved', key: 'hephaestus.saved' },
      { id: 'frames', label: 'Warframe builds', words: 'saved warframe builds library', inside: 'saved', key: 'hephaestus.saved' },
      { id: 'gear', label: 'Companion and vehicle builds', words: 'saved companion archwing necramech builds', inside: 'saved', key: 'hephaestus.saved' },
      { id: 'forma', label: 'Forma plan', words: 'forma polarity several builds', inside: 'saved', key: 'hephaestus.saved' },
      { id: 'share', label: 'Share or add a build', words: 'share code overframe text import build', inside: 'saved', key: 'hephaestus.saved' }
    ],
    athena: [
      { id: 'best', label: 'Your best against each', words: 'best build each enemy faction' },
      { id: 'week', label: 'This week\'s missions', words: 'week missions sortie archon' },
      { id: 'frames', label: 'Your Warframes, role by role', words: 'roles warframes' },
      { id: 'every', label: 'Every build', words: 'all builds' }
    ],
    thoth: [
      { id: 'weapons', label: 'Weapons', words: 'weapon faults' },
      { id: 'frames', label: 'Warframes', words: 'warframe faults' },
      // (plan 62) Only where the Pantheon Trainer has been used (thoth-colosseum.js); elsewhere Thoth opens on its first tab.
      { id: 'colosseum', label: 'Colosseum', words: 'trainer lessons progress recordings' }
    ],
    ganesha: [
      { id: 'goals', label: 'Goals', words: 'goals targets' },
      { id: 'missing', label: 'Missing', words: 'missing parts need' },
      { id: 'drops', label: 'Drops', words: 'drops drop chance rates runs farming luck' },
      { id: 'buy', label: 'Buy', words: 'buy platinum market' },
      { id: 'finished', label: 'Finished', words: 'done finished goals' }
    ],
    omoikane: [
      { id: 'next', label: 'Do next', words: 'next advice' },
      { id: 'goals', label: 'Goals', words: 'goals order' },
      { id: 'weapon', label: 'Weapon planner', words: 'weapon plan' },
      { id: 'frame', label: 'Warframe planner', words: 'warframe plan' },
      { id: 'ladder', label: 'Rank up next', words: 'rank mastery ladder' },
      { id: 'synergy', label: 'Synergies', words: 'synergy combos' },
      { id: 'compare', label: 'Compare builds', words: 'compare builds side by side' }
    ],
    seshat: [
      { id: 'costs', label: 'Costs', words: 'costs credits' },
      { id: 'aside', label: 'Set aside', words: 'set aside keep reserve' },
      { id: 'flows', label: 'Income and spending', words: 'income spending earned spent' },
      { id: 'sell', label: 'Selling', words: 'sell spare platinum ducats' }
    ],
    kairos: [
      { id: 'now', label: 'Now', words: 'now live fissures alerts' },
      { id: 'checklist', label: 'Checklist', words: 'checklist dailies weeklies to do' },
      { id: 'week', label: 'This week', words: 'week weekly reset' },
      // (2026-12-18) The game's weekly and rotating screens, moved from Muninn: they follow the world state.
      { id: 'nightwave', label: 'Nightwave', words: 'nightwave acts season cred offerings' },
      { id: 'refractory', label: 'Dark Refractory', words: 'dark refractory descendia perita rebellion tower' },
      { id: 'archimedea', label: 'Archimedea', words: 'archimedea deep temporal elite weekly' },
      { id: 'helminth', label: 'Helminth', words: 'helminth infuse feed archon shards invigorations subsumed secretions' },
      { id: 'ahead', label: 'Coming up', words: 'coming upcoming baro events' },
      { id: 'calendar', label: '1999 calendar', words: 'calendar 1999 hex' },
      { id: 'path', label: 'Guided path', words: 'guided path unlocks junctions what opens next' },
      { id: 'spiral', label: 'Spiral Forecast', words: 'spiral forecast descendia' },
      { id: 'alerts', label: 'Alerts', words: 'phone alerts notifications tell me arbitration steel path incursions circuit teshin vendor items' }
    ],
    ebisu: [
      { id: 'standing', label: 'Standing', words: 'standing syndicates daily limit' },
      { id: 'shops', label: 'Shops', words: 'shops vendors wares' },
      { id: 'list', label: 'Shopping list', words: 'shopping list buy' },
      { id: 'nightwave', label: 'Nightwave', words: 'nightwave cred offerings' },
      { id: 'operations', label: 'Operations', words: 'operations events' }
    ],
    videos: [
      { id: 'all', label: 'All videos', words: 'videos list filter tag' },
      { id: 'creators', label: 'Creators', words: 'creators youtubers channels browse uploads creator program' },
      { id: 'channels', label: 'Your channels', words: 'channels by creator by type' },
      { id: 'follow', label: 'Follow and add', words: 'follow channel add video link' }
    ],
    huginn: [
      { id: 'latest', label: 'Latest', words: 'latest news posts' },
      { id: 'updates', label: 'Updates', words: 'updates hotfixes patch notes releases what changed' },
      { id: 'checks', label: 'Checks', words: 'news checks' },
      { id: 'settings', label: 'Settings', words: 'news settings' }
    ],
    muninn: [
      { id: 'overview', label: 'Overview', words: 'overview summary account you profile play style most played lifetime what is left' },
      { id: 'arsenal', label: 'Arsenal', words: 'arsenal weapons warframes owned' },
      { id: 'mods', label: 'Mods and Rivens', words: 'mods rivens collection' },
      { id: 'resources', label: 'Resources', words: 'resources materials' },
      { id: 'foundry', label: 'Foundry', words: 'foundry blueprints crafting' },
      { id: 'relics', label: 'Void Relics', words: 'void relics' },
      { id: 'focus', label: 'Focus', words: 'focus schools points operator' },
      { id: 'standing', label: 'Standing and Intrinsics', words: 'standing intrinsics' }
    ],
    lugh: [
      { id: 'mastery', label: 'Mastery', words: 'mastery rank mastered levelling' },
      { id: 'quests', label: 'Quests', words: 'quests' },
      { id: 'chart', label: 'Star chart', words: 'star chart nodes steel path' },
      { id: 'more', label: 'Syndicates and more', words: 'syndicates more' },
      { id: 'records', label: 'Records', words: 'records' },
      { id: 'breadth', label: 'Breadth', words: 'breadth systems not used helminth shards arcanes incarnon rivens what opens builds' }
    ],
    lachesis: [
      { id: 'last', label: 'Last mission', words: 'last mission' },
      { id: 'replays', label: 'Map replays', words: 'map replay replays playback video clip export share trail last week' },
      { id: 'rewards', label: 'Rewards', words: 'rewards drops' },
      { id: 'types', label: 'By mission type', words: 'mission types' },
      { id: 'loadouts', label: 'Loadouts', words: 'loadouts used' },
      { id: 'enemies', label: 'Enemies and drops', words: 'enemies drops' },
      { id: 'explore', label: 'Explore', words: 'explore' },
      { id: 'bounties', label: 'Bounties', words: 'bounties' },
      { id: 'adversaries', label: 'Adversaries', words: 'adversaries lich sister technocyte coda' }
    ],
    janus: [
      { id: 'week', label: 'Week', words: 'week weekly this week' },
      { id: 'month', label: 'Month', words: 'month monthly' },
      { id: 'year', label: 'Year', words: 'year yearly annual' },
      { id: 'review', label: 'Year in review', words: 'year in review replay wrapped recap highlights streak most played share picture' },
      { id: 'all', label: 'All time', words: 'all time lifetime total' },
      { id: 'changed', label: 'Changes (Norns)', words: 'norns changes came in went out history' },
      { id: 'timeline', label: 'Timeline', words: 'timeline everything that happened missions trades purchases helminth boosters log' },
      { id: 'rankups', label: 'Mods ranked up', words: 'mods arcanes rivens ranked up rank fusion endo upgraded' },
      { id: 'played', label: 'Where you played', words: 'played missions places' }
    ],
    mimir: [
      { id: 'search', label: 'Search', words: 'search items' },
      { id: 'tags', label: 'Warframes by tag', words: 'warframes tags' },
      { id: 'abilities', label: 'Abilities', words: 'abilities' },
      { id: 'factions', label: 'Factions', words: 'factions enemies' },
      { id: 'data', label: 'Game data', words: 'game data download' }
    ],
    hermes: [
      { id: 'game', label: 'The game', words: 'game files' },
      { id: 'wiki', label: 'Wiki tables', words: 'wiki tables' },
      { id: 'yours', label: 'Your data', words: 'your data' }
    ],
    friends: [
      // (Social step 1) Mitra's own top tabs (key 'mitra'); the rest are a friend's account, open on its own.
      { id: 'feed', label: 'Feed', words: 'feed posts post timeline friends playing online squad find a squad finder', key: 'mitra' },   // (social step 4) feed.js
      { id: 'friends', label: 'Friends', words: 'friends list add friend link qr picture share file', key: 'mitra' },
      { id: 'trade', label: 'Trade', words: 'trade list surplus spare extra give away link inventory friend wants haves board drop chance', key: 'mitra' },   // trade-link.js, trade-board.js
      { id: 'you', label: 'You', words: 'identity friend code my link my qr recovery kit restore devices key backup', key: 'mitra' },
      { id: 'requests', label: 'Requests', words: 'friend requests share file not a friend block ignore', key: 'mitra' },
      { id: 'help', label: 'Help', words: 'help friends relics radshare squad goals farm together trades wishlist', key: 'mitra' },   // (social step 3) help.js
      { id: 'sharing', label: 'Sharing', words: 'sharing who reads what share file seal parts friends anyone old format shared folder', key: 'mitra' },
      { id: 'with', label: 'Sharing with them', words: 'stop sharing with friend parts' },
      { id: 'overview', label: 'Overview', words: 'friend summary mastery rank' },
      { id: 'arsenal', label: 'Arsenal', words: 'friend arsenal weapons warframes' },
      { id: 'looks', label: 'Looks', words: 'friend looks skins colours colors fashion appearance' },
      { id: 'mods', label: 'Mods', words: 'friend mods arcanes' },
      { id: 'quests', label: 'Quests and star chart', words: 'friend quests star chart' },
      { id: 'standing', label: 'Standing', words: 'friend standing syndicates' },
      { id: 'more', label: 'More', words: 'friend resources helminth focus credits platinum' },
      { id: 'stats', label: 'Their stats', words: 'friend stats week month year hours missions' },
      { id: 'compare', label: 'Compare with mine', words: 'compare friend versus mine difference' }
    ],
    settings: [
      { id: 'look', label: 'Look', words: 'look theme motion performance' },
      { id: 'desktop', label: 'Desktop', words: 'desktop layout pages windows taskbar start menu wallpaper clock notifications to do pin icons' },
      { id: 'window', label: 'Window', words: 'window text size' },
      { id: 'data', label: 'Data and sites', words: 'data sites wiki trade prices site browser websites sign out' },
      { id: 'updates', label: 'Warframe updates', words: 'warframe updates' },
      { id: 'ai', label: 'Cephalon Metis', words: 'local ai metis model ollama assistant questions' },
      { id: 'update', label: 'Update', words: 'pantheon update version' },
      { id: 'about', label: 'About', words: 'about' },
      { id: 'glance', label: 'All at a glance', words: 'every switch on off overview' }
    ]
  };


  // (2026-12-27) A page of the development build only: players have nothing to review yet. The helper names the build in the
  // page's head.
  const REVIEW = { id: 'review', menu: 'Review', name: 'Forseti', job: 'Check what Pantheon learned', does: 'Say whether what Pantheon saw and heard is right', words: 'review dialogue lines transmissions voice right wrong correct learn' };
  function addDevPages() { const g = GROUPS.find(x => x.id === 'reference'); if (!g.pages.includes(REVIEW)) g.pages.splice(2, 0, REVIEW); }
  const build = typeof document !== 'undefined' && document.querySelector ? document.querySelector('meta[name="pantheon-build"]') : null;
  if (build && build.content === 'dev') addDevPages();

  // Every page, home first, each knowing its group's name.
  function all() {
    const out = [Object.assign({ group: '' }, HOME)];
    for (const g of GROUPS) for (const p of g.pages) out.push(Object.assign({ group: g.name, tabs: TABS[p.id] || [] }, p));
    return out;
  }
  // The pages of the top row, in the row's order.
  const ROW_ORDER = ['hephaestus', 'athena', 'ganesha', 'kairos', 'lachesis', 'ebisu'];
  function row() { const byId = {}; for (const p of all()) byId[p.id] = p; return ROW_ORDER.map(id => byId[id]); }

  // Letters without their accents, lower case: "Mímir" is found by "mimir".
  function plain(text) { return String(text == null ? '' : text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  // The ids of the pages a "Go to" text finds, best first: a name that starts with it, then a name that holds it,
  // then what the page does, then its group and other words. Every word typed must be found. '' finds every page
  // (home left out: the panel does not list it).
  function find(query) {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const pages = all().filter(p => p.id !== 'home');
    if (!words.length) return pages.map(p => p.id);
    const scored = [];
    pages.forEach((p, order) => {
      // (A page's menu label counts as a second name: "World" finds Kairos.)
      const names = [plain(p.name), plain(p.menu || '')].filter(Boolean), does = plain(p.job + ' ' + p.does), rest = plain(p.group + ' ' + p.words);
      let score = 0;
      for (const w of words) {
        const s = names.some(n => n.startsWith(w)) ? 4 : names.some(n => n.includes(w)) ? 3 : does.includes(w) ? 2 : rest.includes(w) ? 1 : 0;
        if (!s) return;
        score += s;
      }
      scored.push({ id: p.id, score, order });
    });
    return scored.sort((a, b) => b.score - a.score || a.order - b.order).map(s => s.id);
  }

  const api = { GROUPS, HOME, TABS, REVIEW, all, row, find, plain, addDevPages };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPages = api;
})(typeof window !== 'undefined' ? window : globalThis);
