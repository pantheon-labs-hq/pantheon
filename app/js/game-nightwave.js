// The game's NIGHTWAVE screens as Kairos's Nightwave tab (from Muninn 2026-12-18; s57, Plan 36; seen in the running game on 2026-12-05:
// pantheon-notes/design/nightwave-in-game.md, captures in nightwave-compare/). Two pages as in the game: ACTS (the
// season's bar, the PRESTIGE TIERS row and the DAILY/WEEKLY ACTS grid) and CRED OFFERINGS (the season's store).
//
// Laid out on the same 1920 x 1080 stage as the Helminth screen (game-helminth.js: ghPos, ghFit), each piece at the
// game's measured place and size: the panel hangs from the left (x 417), the buttons from the right. The decorative
// pieces are drawn here (the act emblems' frames, the done tiles' gold pattern, the tick rings, the rank diamond, the
// refresh ring) or cut from the captures (app/img/nightwave: the act-kind icons, the standing mark, the lock, the
// tier wings, the season emblem, the sound-wave strip, the Nightwave logo, the Cred mark).
// Pantheon claims and buys nothing: CLAIM, the wares' purchase and TUNE IN are the game's.
// Reads: the account, Kairos's world view and its acts (kairosNightwave), app/data/wiki/nightwave.json (the ranks'
// rewards), Ebisu's shop table (the Cred Offerings: PantheonShops.tiles through ebisuContext), PantheonScreens.
'use strict';

const gameNightwaveState = { view: 'acts', cat: 'all', words: '', hideOwned: false, sort: 'default' };
let gameNightwaveTable = null;   // app/data/wiki/nightwave.json's seasons; false when it could not be read
// (s57, the owner: "Fix the icons for the acts. Check the wiki for them.") Each act's emblem as the game draws it, from
// the WARFRAME Wiki's Nightwave/Acts page (tools/data/update_nightwave_acts.py: app/data/wiki/nightwave-acts.json and
// the white icons in app/img/nightwave/acts), tinted as the game tints them: red-orange, gold once done.
let gameNightwaveActs = null;    // { byName, byStem } once read; false when it could not be read
function gnActIcons(redraw) {
  if (gameNightwaveActs === null) {
    gameNightwaveActs = undefined;
    fetch('/data/wiki/nightwave-acts.json').then(r => (r.ok ? r.json() : null)).then(d => {
      const byName = new Map(), byStem = new Map();
      for (const [name, a] of Object.entries((d && d.acts) || {})) if (a && a.file) {
        byName.set(gnActKey(name), a.file);
        byStem.set(a.file.replace(/\.png$/i, '').toLowerCase().replace(/[^a-z0-9]/g, ''), a.file);
      }
      gameNightwaveActs = { byName, byStem }; redraw();
    }).catch(() => { gameNightwaveActs = false; });
  }
  return gameNightwaveActs || null;
}
// An act's name compared loosely (seen against this week's acts in the game, s57): letters only, doubled letters as one
// (the wiki's "Grafitti" is the game's "Graffiti"), and a Permanent Weekly act's numeral dropped ("Mission Complete
// XVII" is the wiki's "Mission Complete").
function gnActKey(name) { return String(name || '').replace(/\s+[IVXLC]+$/, '').toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1'); }
// An act's icon file: by its name, else by its game path ("SeasonWeeklyHardKillEximus" -> "KillEximus").
function gnActIconFile(icons, a) {
  if (!icons) return null;
  const byName = icons.byName.get(gnActKey(a.name));
  if (byName) return byName;
  const stem = String(a.short || '').replace(/^Season(Daily|WeeklyHard|WeeklyPermanent|Weekly)?/, '').replace(/(Easy|Medium|Hard|\d+)$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return stem ? icons.byStem.get(stem) || null : null;
}
const GN_IMG = '/img/nightwave/';
function gnImg(name, cls) { return el('img', { class: cls || '', src: pictureStamp(GN_IMG + name + '.png'), alt: '', decoding: 'async' }); }
function gnLeft(ms) { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
// A tick in a ring (the game's claimed and done mark), orange; red while an act is only partly done.
function gnTick(size, colour) {
  return ghSvg('<svg viewBox="0 0 40 40" width="' + size + '" height="' + size + '"><circle cx="20" cy="20" r="16.5" fill="none" stroke="' + (colour || '#ff8a00') + '" stroke-width="3.2"/><path d="M11.5 20.5 L18 27 L29 14" fill="none" stroke="' + (colour || '#ff8a00') + '" stroke-width="3.6"/></svg>', 'gn-tick');
}
// An act's emblem: the game's frame (a diamond shield with a crown of spikes and bands of stripes) with a mark of the
// kind of act in the middle (kills, abilities, relics, mods, missions...). Red-orange, gold once the act is done.
const GN_MARKS = [[/Relic|Fissure/i, 'hex'], [/Kill|Eximus|Enemies|Slay/i, 'cross'], [/Abilit|Power/i, 'bolt'], [/Radiation|Element|Damage/i, 'atom'],
  [/Mod|Fusion|Endo/i, 'card'], [/Sortie|Mission|Complete|Bounty|Nightmare|Spy|Rescue|Survival|Defense/i, 'sun'], [/Glyph|Graffit|Emote|Photo/i, 'star']];
function gnEmblem(name, done) {
  const c = done ? '#ff9a10' : '#ff3a10', k = (GN_MARKS.find(m => m[0].test(name || '')) || [null, 'ring'])[1];
  const mark = {
    hex: '<polygon points="70,58 92,70 92,94 70,106 48,94 48,70" fill="' + c + '"/><polygon points="70,68 82,75 82,89 70,96 58,89 58,75" fill="#101722"/>',
    cross: '<circle cx="70" cy="82" r="22" fill="none" stroke="' + c + '" stroke-width="6"/><path d="M70 52 V112 M40 82 H100" stroke="' + c + '" stroke-width="5"/>',
    bolt: '<circle cx="70" cy="82" r="24" fill="' + c + '"/><path d="M74 62 L60 86 H72 L66 104 L82 78 H70 Z" fill="#101722"/>',
    atom: '<circle cx="70" cy="82" r="24" fill="' + c + '"/><circle cx="70" cy="82" r="6" fill="#101722"/><path d="M70 82 L58 62 A24 24 0 0 1 82 62 Z M70 82 L94 86 A24 24 0 0 1 82 104 Z M70 82 L58 104 A24 24 0 0 1 46 86 Z" fill="#101722"/>',
    card: '<rect x="52" y="62" width="36" height="44" fill="' + c + '"/><rect x="58" y="70" width="24" height="16" fill="#101722"/>',
    sun: '<circle cx="70" cy="82" r="20" fill="' + c + '"/><path d="M70 50 V60 M70 104 V114 M38 82 H48 M92 82 H102 M48 60 L55 67 M85 97 L92 104 M92 60 L85 67 M55 97 L48 104" stroke="' + c + '" stroke-width="5"/>',
    star: '<polygon points="70,58 77,75 95,76 81,87 86,104 70,95 54,104 59,87 45,76 63,75" fill="' + c + '"/>',
    ring: '<circle cx="70" cy="82" r="20" fill="none" stroke="' + c + '" stroke-width="7"/>'
  }[k];
  let stripes = '';
  for (let i = 0; i < 4; i++) stripes += '<line x1="' + (48 + i * 4) + '" y1="' + (40 + i * 6) + '" x2="' + (92 - i * 4) + '" y2="' + (40 + i * 6) + '"/>';
  return ghSvg('<svg viewBox="0 0 140 150" width="140" height="150"><g fill="none" stroke="' + c + '" stroke-width="3">' +
    '<polygon points="70,14 124,74 70,142 16,74"/><polygon points="70,26 112,74 70,128 28,74" stroke-width="1.6"/>' +
    '<path d="M50 22 L70 6 L90 22 M30 44 L16 36 M110 44 L124 36 M40 110 L30 120 M100 110 L110 120" stroke-width="2.6"/><g stroke-width="2">' + stripes + '</g></g>' + mark + '</svg>', 'gn-emblem');
}
// A done act's tile: big gold diamonds and bands of stripes over the tile (seen on every done act).
function gnDoneBg() {
  let s = '';
  for (let i = 0; i < 9; i++) s += '<line x1="' + (40 + i * 6) + '" y1="' + (140 + i * 8) + '" x2="' + (188 - i * 6) + '" y2="' + (140 + i * 8) + '"/>';
  return ghSvg('<svg viewBox="0 0 228 217" width="228" height="217" preserveAspectRatio="none"><g fill="none" stroke="#c87814" stroke-opacity=".7">' +
    '<polygon points="114,6 226,112 114,214 2,112" stroke-width="3"/><polygon points="114,26 206,112 114,196 22,112" stroke-width="1.5"/>' +
    '<path d="M0 60 L60 0 M228 60 L168 0" stroke-width="2"/><g stroke-width="3.2" stroke-opacity=".55">' + s + '</g></g></svg>', 'gn-done-bg');
}

function nightwaveScreen(redraw) {
  if (gameNightwaveTable === null) {
    gameNightwaveTable = undefined;
    fetch('/data/wiki/nightwave.json').then(r => (r.ok ? r.json() : null)).then(d => { gameNightwaveTable = (d && d.seasons) || false; redraw(); }).catch(() => { gameNightwaveTable = false; redraw(); });
  }
  if (!account) return el('p', { class: 'dim' }, 'Nightwave shows once your account is loaded.');
  const s = gameNightwaveState, cred = s.view === 'cred';
  const world = typeof kairosWorld !== 'undefined' && kairosWorld && kairosWorld.world ? kairosWorld.world : null;
  const table = gameNightwaveTable || {};
  const season = PantheonScreens.nightwaveSeason(account.nightwave, table, world && world.nightwave && world.nightwave.tag);
  const stage = el('div', { class: 'gh-stage gn-stage gn-' + s.view + ' no-names' });
  // The season's Cred held: the resource whose name is the season's name and "Cred" (seen: "Amir's Shockwave Cred").
  const credRow = season ? (account.resources || []).find(r => { const n = (gameScreenRow(r.type) || {}).name || r.name || ''; return /cred/i.test(n) && n.toLowerCase().indexOf(String(season.name).toLowerCase().split(':')[0]) === 0; }) : null;
  stage.append(
    ghPos(el('span', { class: 'gh-box' }), 95, 47, 42, 42), ghPos(el('span', { class: 'gh-box gh-plus' }, '+'), 145, 47, 42, 42),
    ghPos(el('div', { class: 'gh-title' }, el('span', { class: 'gh-title-a' }, 'NIGHTWAVE/'), el('span', { class: 'gh-title-b' }, cred ? 'CRED OFFERINGS' : 'ACTS')), 192, 40),
    ghPos(el('span', { class: 'gh-rule' }), 0, 100, cred ? 960 : 690, 2),
    ghPos(el('div', { class: 'gh-money' }, el('span', {}, '¤ ' + Number(account.summary.credits || 0).toLocaleString(PantheonFormat.locale())), el('span', {}, '◈ ' + Number(account.summary.platinum || 0).toLocaleString(PantheonFormat.locale())),
      el('span', { class: 'gn-money-cred' }, gnImg('cred'), (credRow ? credRow.count : 0).toLocaleString(PantheonFormat.locale()))), 1428, 47, 392, 42),
    ghPos(el('span', { class: 'gn-glow', 'aria-hidden': 'true' }), 1560, 140, 360, 840));
  if (cred) gnCred(stage, redraw); else gnActs(stage, redraw, season, table, world);
  const fit = el('div', { class: 'gh-fit' }, stage);
  if (ghFitWatch) ghFitWatch.observe(fit); else requestAnimationFrame(() => ghFit(fit));
  return fit;
}

function gnActs(stage, redraw, season, table, world) {
  const ladder = PantheonScreens.nightwaveLadder(season, table);
  const now = Date.now();
  // the season's bar: its emblem, the rank in a diamond, its name, the standing into the next rank, the sound wave, the logo
  stage.append(ghPos(el('div', { class: 'gn-bar' }), 417, 126, 1195, 74),
    ghPos(gnImg('season-emblem'), 418, 127, 72, 72),
    ghPos(ghSvg('<svg viewBox="0 0 80 72" width="80" height="72"><polygon points="40,6 72,36 40,66 8,36" fill="#141c28" stroke="#ff8a00" stroke-width="2.4"/><path d="M8 36 L0 30 M8 36 L0 42 M72 36 L80 30 M72 36 L80 42 M28 10 L40 0 L52 10" stroke="#ff8a00" stroke-width="2" fill="none"/></svg>', 'gn-rank-frame'), 497, 128, 80, 72),
    ghPos(el('div', { class: 'gn-rank' }, season ? String(season.rank) : '?'), 497, 150, 80),
    ghPos(el('div', { class: 'gn-name' }, season ? season.name.toUpperCase() : 'NO SEASON READ YET'), 578, 137),
    ladder ? ghPos(el('div', { class: 'gn-standing' }, gnImg('standing', 'gn-st'), el('span', {}, ladder.into.toLocaleString(PantheonFormat.locale())), el('b', {}, '/' + ladder.perRank.toLocaleString(PantheonFormat.locale()))), 578, 164) : el('span'),
    ghPos(gnImg('wave'), 880, 128, 612, 70), ghPos(gnImg('logo'), 1494, 127, 118, 72),
    ghPos(el('div', { class: 'gn-label' }, 'PRESTIGE TIERS'), 419, 210));
  // the tiers: 168 px tiles 205.6 apart, joined by a red line with dots, scrolled to a few before the next rank
  const tiers = ladder ? ladder.tiers : [];
  const row = ghPos(el('div', { class: 'gn-tiers', role: 'list', 'aria-label': 'Prestige tiers' }), 417, 240, 1195, 212);
  tiers.forEach((t, i) => {
    const pic = gnRewardPic(t, season);
    row.append(el('div', { class: 'gn-tier' + (t.claimed ? ' claimed' : ''), role: 'listitem', tabindex: '0', title: (t.prestige ? 'PRESTIGE ' : 'RANK ') + t.rank + '\n' + t.reward.toUpperCase() + (t.claimed ? '\nReached' : '') },
      i ? el('span', { class: 'gn-join', 'aria-hidden': 'true' }) : null,
      t.claimed ? gnTick(26) : gnImg('lock', 'gn-lock'),
      pic || el('span', { class: 'gn-tier-text' }, t.reward),
      gnImg(t.claimed ? 'wings-left-red' : 'wings-left-gold', 'gn-wing l'), gnImg(t.claimed ? 'wings-right-red' : 'wings-right-gold', 'gn-wing r'),
      el('span', { class: 'gn-diamond', 'aria-hidden': 'true' }), el('span', { class: 'gn-num' }, String(t.rank))));
  });
  stage.append(tiers.length ? row : ghPos(el('p', { class: 'gn-note' }, gameNightwaveTable === false ? 'The season table could not be read.' : 'Loading the season\'s ranks…'), 419, 300));
  const at = Math.max(0, tiers.findIndex(t => t.next));
  requestAnimationFrame(() => { const n = row.children[Math.max(0, at - 4)]; if (n) row.scrollLeft = n.offsetLeft; });
  row.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  // the acts
  const acts = typeof kairosNightwave === 'function' && world ? kairosNightwave(world, now) : null;
  const icons = gnActIcons(redraw);
  const weeklyEnds = acts && acts.weekly.length ? Math.min(...acts.weekly.map(a => a.to)) : null;
  stage.append(ghPos(el('div', { class: 'gn-label' }, gnImg('kind-weekly', 'gn-label-pic'), 'DAILY/WEEKLY ACTS' + (weeklyEnds ? ' (WEEKLY REFRESHES IN ' + gnLeft(weeklyEnds - now) + ')' : '')), 419, 465));
  const list = acts ? acts.daily.map(a => [a, true]).concat(acts.weekly.map(a => [a, false])) : [];
  list.slice(0, 10).forEach(([a, daily], i) => {
    const x = 417 + (i % 5) * 238, y = 497 + Math.floor(i / 5) * 238;
    const share = a.done ? 1 : a.required ? Math.min(1, a.progress / a.required) : 0;
    stage.append(ghPos(el('div', { class: 'gn-act' + (a.done ? ' done' : ''), tabindex: '0',
      title: a.name.toUpperCase() + '\n' + (a.standing ? a.standing.toLocaleString(PantheonFormat.locale()) + ' standing · ' : '') + (daily ? 'Daily' : a.elite ? 'Elite Weekly' : /Permanent/.test(a.short || '') || /\s[IVXLC]+$/.test(a.name || '') ? 'Permanent Weekly' : 'Weekly') + (a.task ? '\n' + a.task : '') + (a.required ? '\n' + Math.min(a.progress, a.required).toLocaleString(PantheonFormat.locale()) + ' / ' + a.required.toLocaleString(PantheonFormat.locale()) : '') + (a.done ? '\nDone' : '') },
      a.done ? gnDoneBg() : ghSvg('<svg viewBox="0 0 228 217" width="228" height="217"><polygon points="114,14 214,110 114,206 14,110" fill="none" stroke="#2a3a50" stroke-width="1.5"/></svg>', 'gn-act-bg'),
      gnImg(daily ? 'kind-daily' : a.elite ? 'kind-elite' : 'kind-weekly', 'gn-kind'),
      daily && !a.done ? el('span', { class: 'gn-left' }, gnLeft(a.to - now)) : null,
      // done: the tick in its ring (an act under way shows only its bar filling, as in the game)
      a.done ? gnTick(38) : null,
      (() => { const f = gnActIconFile(icons, a); return f ? el('span', { class: 'gn-act-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + pictureStamp(GN_IMG + 'acts/' + encodeURIComponent(f)) + ');mask-image:url(' + GN_IMG + 'acts/' + encodeURIComponent(f) + ')' }) : gnEmblem(a.short || a.name, a.done); })(),
      // (s57, the owner: progress values on the tiles) how far an act under way has come, over its standing
      !a.done && a.required > 1 ? el('span', { class: 'gn-act-progress' }, Math.min(a.progress, a.required).toLocaleString(PantheonFormat.locale()) + '/' + a.required.toLocaleString(PantheonFormat.locale())) : null,
      a.done ? null : el('span', { class: 'gn-act-standing' }, gnImg('standing', 'gn-st'), a.standing ? a.standing.toLocaleString(PantheonFormat.locale()) : '—')), x, y, 228, 217),
      ghPos(el('span', { class: 'gn-act-bar' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' })), x, y + 217, 228, 7));
  });
  if (!acts) stage.append(ghPos(el('p', { class: 'gn-note' }, 'The acts show once the live game info and your account are loaded.'), 419, 520));
  stage.append(ghPos(el('div', { class: 'gh-buttons' }, el('span', { class: 'gh-i' }, 'i'),
    el('span', { class: 'gh-btn gn-radio' }, '☑ ORBITER RADIO'),
    el('button', { class: 'gh-btn', type: 'button', onclick: () => { gameNightwaveState.view = 'cred'; redraw(); } }, 'CRED OFFERINGS'),
    el('span', { class: 'gh-btn' }, 'TUNE IN')), 1110, 990, 710, 36));
}
// A tier's reward picture: the item the season table names (its target or its words), found in the game data by name;
// a prestige rank's 15 Cred is the season's Cred. null when nothing is found (the reward's words show instead).
function gnRewardPic(t, season) {
  if (typeof catalogueById === 'undefined' || !catalogueById) return null;
  // (wave F [27]) the names the reward may go by, best first (PantheonScreens.nightwaveRewardNames: the reward's own
  // words before the table's target, counts and "- Emote" taken off); 278 of 555 season tiers found a picture before, 481 now.
  const hit = PantheonScreens.nightwaveRewardId(t, season, catalogueById);
  return hit ? gameScreenPic(hit, 'l', t.reward) : null;
}

// The game's Cred Offerings category for a ware (s57, its six categories seen in the game, 2026-12-06), from the ware's
// game path: Mods; Appearance (Warframe helmets, armour, syandanas); Recovered Artifacts (Nitain, Kuva, Catalyst and
// Reactor, the Warframe and landing-craft blueprints, Wolf Beacon); Decorations (ship decorations); Weapons & Weapon
// Cosmetics (weapon blueprints and skins, a seasonal skin whose first word is a weapon's name, melee dangles);
// Miscellaneous (the rest: glyphs, sigils, emotes, emblems, the Drifter's and companions' cosmetics).
let gnWeaponNames = null;
function gnCredKind(t) {
  const id = String((t.ids && t.ids[0]) || ''), r = id ? gameScreenRow(id) : null, name = String((t.ware && t.ware.name) || '');
  if (r && r.category === 'Mod') return 'mods';
  if (/\/ShipDecos\/|\/QuartersWallpapers\//.test(id)) return 'decorations';
  if (/\/MiscItems\/(Alertium|Kuva|OrokinCatalyst|OrokinReactor)$|\/WarframeRecipes\/|\/LandingCraftRecipes\/|\/Consumable\/AssassinBait/.test(id)) return 'artifacts';
  if (/\/Recipes\/Helmets\/|\/Skins\/Armor\/|\/Skins\/Scarves\//.test(id)) return 'appearance';
  if (/\/Recipes\/Weapons\/|\/Skins\/MeleeDangles\//.test(id)) return 'weapons';
  // (a blueprint that builds a weapon: Dark Sword Blueprint is filed outside /Recipes/Weapons/)
  const built = r && r.entry && r.entry.resultType ? gameScreenRow(r.entry.resultType) : null;
  if (built && /^(Primary|Secondary|Melee|Arch-gun|Arch-melee|Companion weapon)$/.test(built.category)) return 'weapons';
  if (/\b(Polearm|Sword|Dagger|Glaive|Staff|Scythe|Rifle|Pistol|Shotgun|Bow)\b.*\bSkin$/i.test(name)) return 'weapons';
  if (/\/Upgrades\/Skins\/(Halloween|Nightwave)\/.*Skin$/.test(id)) {
    if (!gnWeaponNames && typeof catalogueById !== 'undefined' && catalogueById) {
      gnWeaponNames = new Set();
      for (const [, row] of catalogueById) if (row && /^(Primary|Secondary|Melee|Arch-gun|Arch-melee|Companion weapon)$/.test(row.category)) gnWeaponNames.add(String(row.name).toLowerCase());
    }
    const first = name.split(' ')[0].toLowerCase();
    if (gnWeaponNames && gnWeaponNames.has(first)) return 'weapons';
  }
  return 'misc';
}

// CRED OFFERINGS: the season's wares as the game's tiles (owned count with a tick, or the price in Cred; the picture
// or the mod's card; the name), with its kinds, sort and search, the time to the weekly refresh, and HIDE OWNED.
function gnCred(stage, redraw) {
  const s = gameNightwaveState;
  let tiles = [];
  try {
    if (typeof ebisuWantShops === 'function') { const p = ebisuWantShops(); if (p) p.then(() => redraw()); }
    if (typeof ebisuShops !== 'undefined' && ebisuShops && typeof ebisuReport === 'function') tiles = PantheonShops.tiles('NightwaveShop', ebisuContext(ebisuReport()));
  } catch (e) { tiles = []; }
  const kindOf = t => gnCredKind(t);
  // (s57, seen in the game: the category icons and their names, cut from a capture into app/img/nightwave/cred)
  const KINDS = [['all', 'All'], ['mods', 'Mods'], ['appearance', 'Appearance'], ['misc', 'Miscellaneous'], ['artifacts', 'Recovered Artifacts'],
    ['decorations', 'Decorations'], ['weapons', 'Weapons & Weapon Cosmetics']];
  const words = s.words.toLowerCase().trim();
  // The game lists only what is on sale: the wares always on sale and the rotation in stock now. Ebisu's table knows the
  // first; rotating wares whose turn it cannot tell ('unknown') are left out rather than shown as if on sale.
  const onSale = tiles.filter(t => t.state === 'perm' || t.state === 'now');
  const shown = onSale.filter(t => (s.cat === 'all' || kindOf(t) === s.cat) && (!words || String(t.ware.name).toLowerCase().includes(words)) && !(s.hideOwned && (t.owned || t.count > 0)));
  // SORT: DEFAULT (the shop's own order), NAME, PRICE (lowest first), as the game's menu
  if (s.sort === 'name') shown.sort((a, b) => String(a.ware.name).localeCompare(String(b.ware.name)));
  else if (s.sort === 'price') shown.sort((a, b) => (Number(a.ware.cost) || 0) - (Number(b.ware.cost) || 0) || String(a.ware.name).localeCompare(String(b.ware.name)));
  const catName = k => (KINDS.find(x => x[0] === k) || KINDS[0])[1].toUpperCase();
  const catLabel = el('div', { class: 'gh-all' }, catName(s.cat));
  stage.append(ghPos(catLabel, 95, 112));
  KINDS.forEach(([k, label], i) => {
    const icon = pictureStamp('/img/nightwave/cred/' + k + '.png');
    const b = el('button', { class: 'gh-filter gh-filter-pic' + (s.cat === k ? ' on' : ''), type: 'button', 'aria-label': label, 'aria-pressed': String(s.cat === k), onclick: () => { s.cat = k; redraw(); } },
      el('span', { class: 'gh-filter-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + icon + ');mask-image:url(' + icon + ')' }));
    b.addEventListener('mouseenter', () => { catLabel.textContent = catName(k); });
    b.addEventListener('mouseleave', () => { catLabel.textContent = catName(s.cat); });
    stage.append(ghPos(b, 96 + i * 40, 145, 36, 36));
  });
  const search = el('input', { class: 'gh-search', type: 'search', placeholder: 'SEARCH...', value: s.words, 'aria-label': 'Search the Cred Offerings' });
  search.addEventListener('change', () => { s.words = search.value; redraw(); });
  const sortPick = el('select', { class: 'gh-sort gh-sort-pick', 'aria-label': 'Sort' }, ...[['default', 'DEFAULT'], ['name', 'NAME'], ['price', 'PRICE']].map(([v, l]) => { const o = el('option', { value: v }, l); if ((s.sort || 'default') === v) o.selected = true; return o; }));
  sortPick.addEventListener('change', () => { s.sort = sortPick.value; redraw(); });
  stage.append(ghPos(sortPick, 1400, 150, 235, 33),
    ghPos(el('div', { class: 'gh-search-box' }, search, el('span', { class: 'gh-mag', 'aria-hidden': 'true' }, '⌕')), 1650, 150, 235, 33));
  const grid = ghPos(el('div', { class: 'gn-wares', role: 'list', 'aria-label': 'Cred Offerings' }), 96, 202, 1800, 650);
  for (const t of shown) {
    const w = t.ware, id = t.ids && t.ids[0], row = id ? gameScreenRow(id) : null, mod = row && row.category === 'Mod';
    const have = t.count > 0 || t.owned;
    grid.append(el('div', { class: 'gn-ware' + (mod ? ' mod' : ''), role: 'listitem', tabindex: '0',
      title: String(w.name).toUpperCase() + (w.cost != null ? '\n' + Number(w.cost).toLocaleString(PantheonFormat.locale()) + ' ' + (w.currency || 'Cred') : '') + (have ? '\n' + (t.count || 1).toLocaleString(PantheonFormat.locale()) + ' owned' : '') + (row && row.entry && row.entry.description ? '\n' + String(row.entry.description).replace(/<[^>]*>/g, '') : '') },
      el('span', { class: 'gn-ware-top' }, ...(have ? [gnTick(26), el('span', {}, (t.count || 1).toLocaleString(PantheonFormat.locale()))] : [gnImg('cred', 'gn-ware-cred'), el('span', {}, w.cost != null ? Number(w.cost).toLocaleString(PantheonFormat.locale()) : '?')])),
      mod && typeof modCard === 'function' ? el('span', { class: 'gn-ware-card' }, modCard(row.entry, 0, { compact: true, width: 160, name: String(w.name) }))
        : el('span', { class: 'gn-ware-pic' }, id ? gameScreenPic(id, 'l', String(w.name)) : null),
      mod ? null : el('span', { class: 'gn-ware-name' }, String(w.name))));
  }
  if (!shown.length) grid.append(el('p', { class: 'gn-note' }, tiles.length ? 'Nothing here.' : 'The Cred Offerings show once Ebisu\'s shop table is read.'));
  const now = Date.now(), reset = typeof PantheonKairos !== 'undefined' ? PantheonKairos.periodEnd('week', now) : 0, ms = Math.max(0, reset - now);
  const frac = 1 - ms / (7 * 86400000);
  const left = Math.floor(ms / 86400000) + 'd ' + Math.floor(ms % 86400000 / 3600000) + 'h ' + Math.floor(ms % 3600000 / 60000) + 'm ' + Math.floor(ms % 60000 / 1000) + 's';
  const a = frac * 2 * Math.PI, x = 38 + 30 * Math.sin(a), y = 38 - 30 * Math.cos(a);
  stage.append(grid,
    ghPos(ghSvg('<svg viewBox="0 0 76 76" width="76" height="76"><circle cx="38" cy="38" r="34" fill="none" stroke="#3a4a60" stroke-width="3"/><path d="M38 38 L38 8 A30 30 0 ' + (frac > 0.5 ? 1 : 0) + ' 1 ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' Z" fill="#3a4a60"/></svg>'), 95, 890, 76, 76),
    ghPos(el('div', { class: 'gn-refresh' }, el('div', {}, 'WARES REFRESH IN'), el('b', {}, left)), 178, 893),
    ghPos(el('div', { class: 'gh-buttons' },
      el('button', { class: 'gh-btn', type: 'button', 'aria-pressed': String(s.hideOwned), onclick: () => { s.hideOwned = !s.hideOwned; redraw(); } }, 'HIDE OWNED ' + (s.hideOwned ? '☑' : '☐')),
      el('button', { class: 'gh-btn', type: 'button', onclick: () => { gameNightwaveState.view = 'acts'; redraw(); } }, 'BACK')), 1440, 990, 380, 36));
}
