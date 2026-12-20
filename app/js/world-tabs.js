// The world state tabs in the header, right of the boosters icon (session s47; the owner's request, after the game's
// own row of tabs: a symbol and a count each). Left to right, as in the game: Events, Quests, Alerts, Steel Path
// incursions, Invasions, Syndicate, Void fissures, Sortie, Archon Hunt. What each holds is worked out by
// PantheonWorldTabs (app/js/engine/world-tabs.js) from the helper's view of the world state, which boosters.js already
// asks for (boosterState.world), with the names from the game data and, for an imported account, what it shows done
// (Kairos's own readers: kairosNode, kairosItemName, kairosGame). A tab with nothing in it is not drawn. Pointing at a
// tab or clicking it lists what it counts; a click pins the list, Escape or a click elsewhere closes it.
// The symbols are CSS masks, so they take the theme's colour. Six are the game's own, from the wiki, in the shipped
// core set (app/img/core/world-*.png: Quests, incursions, Invasions, fissures, Sortie, Archon Hunt;
// tools/data/update_core_symbols.py --only world-). The wiki has none for Alerts and Syndicate, and the game's Events
// tab shows each running event's own picture in turn (not in the public data): those three are Pantheon's drawings
// (app/img/world).
'use strict';

// `steel`: which fissures are shown, kept on this PC until the other is clicked (the owner, 2026-11-27).
// `arbNext`: the start time of the next arbitration while "Show next" is on (0: the current one is shown).
// `openGroups`: the syndicates unfolded in the Syndicate tab (all start folded).
const WORLD_TABS_STEEL_KEY = 'pantheon.world.steel';
const worldTabsState = { extras: null, extrasAt: 0, schedule: null, pinned: '', steel: false, arbNext: 0, openGroups: new Set(), held: '', tick: null, wake: null, started: false, asked: false, factions: null, factionsFor: null };
try { worldTabsState.steel = localStorage.getItem(WORLD_TABS_STEEL_KEY) === '1'; } catch (e) { /* no storage: starts on Normal */ }
// ExportRegions' factionIndex (checked against the nodes of each: Caloris 0, Orb Vallis 1, Apollodorus 2, Teshub 3,
// The Ropalolyst 5, Effervo 7, Hell-Scrub: Scaldra 8, Legacyte Harvest 9).
const WORLD_TAB_FACTIONS = { 0: 'Grineer', 1: 'Corpus', 2: 'Infested', 3: 'Corrupted', 5: 'Sentient', 7: 'The Murmur', 8: 'Scaldra', 9: 'Techrot' };

// ExportRegions' missionIndex (checked against a node of each: Tolstoj 0, M Prime 1, Apollodorus 2, Caloris 3,
// Terminus 4, Elion 5, Suisei 7, Lares 8, Boethius 9, Odin 13, Ludi 14, Naeglar 15, Kiliken 17, Oestrus 21, Pandora 24,
// Kepler 25, Koro 26, Caracol 27, Olympus 33, Everview Arc 34, Tuvul Commons 35, Oro Works 36, Cambire 38).
const WORLD_TAB_MISSIONS = { 0: 'Assassination', 1: 'Exterminate', 2: 'Survival', 3: 'Rescue', 4: 'Sabotage', 5: 'Capture', 7: 'Spy', 8: 'Defense', 9: 'Mobile Defense',
  13: 'Interception', 14: 'Hijack', 15: 'Hive', 17: 'Excavation', 21: 'Infested Salvage', 24: 'Pursuit', 25: 'Rush', 26: 'Assault', 27: 'Defection', 33: 'Disruption',
  34: 'Void Flood', 35: 'Void Cascade', 36: 'Void Armageddon', 38: 'Alchemy' };

// A node's row of the game data (ExportRegions): its faction, its mission type and its enemy levels.
function worldTabsRegion(code) {
  if (typeof gameFiles === 'undefined' || !gameFiles) return null;
  if (!worldTabsState.factions || worldTabsState.factionsFor !== gameFiles) {
    worldTabsState.factions = new Map(); worldTabsState.factionsFor = gameFiles;
    for (const r of (gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || []) worldTabsState.factions.set(r.uniqueName, r);
  }
  return worldTabsState.factions.get(code) || null;
}
// (s57) Names learned from the live world state for numbers the lists above do not know (a new faction or kind of
// mission after an update), kept on this PC: PantheonWorldTabs.learnNames.
const WORLD_TABS_LEARNED_KEY = 'pantheon.world.learned';
function worldTabsLearned() {
  if (!worldTabsState.learned) {
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(WORLD_TABS_LEARNED_KEY) || 'null'); } catch (e) { kept = null; }
    const clean = m => { const o = {}; for (const k of Object.keys((m && typeof m === 'object') ? m : {}).slice(0, 100)) if (/^\d{1,3}$/.test(k) && typeof m[k] === 'string' && m[k].length <= 60) o[k] = m[k]; return o; };
    worldTabsState.learned = { factions: clean(kept && kept.factions), missions: clean(kept && kept.missions) };
  }
  return worldTabsState.learned;
}
// Learns from a world state (called when one is drawn); keeps what is new.
function worldTabsLearn(world) {
  if (!world || typeof PantheonWorldTabs === 'undefined' || !PantheonWorldTabs.learnNames) return;
  const have = worldTabsLearned();
  const known = { factions: Object.assign({}, WORLD_TAB_FACTIONS, have.factions), missions: Object.assign({}, WORLD_TAB_MISSIONS, have.missions) };
  const got = PantheonWorldTabs.learnNames(world, worldTabsRegion, known);
  if (!Object.keys(got.factions).length && !Object.keys(got.missions).length) return;
  Object.assign(have.factions, got.factions); Object.assign(have.missions, got.missions);
  try { localStorage.setItem(WORLD_TABS_LEARNED_KEY, JSON.stringify(have)); } catch (e) { /* this visit only */ }
}
function worldTabsFaction(code) { const r = worldTabsRegion(code); return r ? WORLD_TAB_FACTIONS[r.factionIndex] || worldTabsLearned().factions[String(r.factionIndex)] || '' : ''; }
function worldTabsMission(code) { const r = worldTabsRegion(code); return r ? WORLD_TAB_MISSIONS[r.missionIndex] || worldTabsLearned().missions[String(r.missionIndex)] || '' : ''; }
function worldTabsLevel(code) {
  const r = worldTabsRegion(code), lo = r ? Number(r.minEnemyLevel) : NaN, hi = r ? Number(r.maxEnemyLevel) : NaN;
  return lo > 0 && hi >= lo ? [lo, hi] : null;
}
// This hour's arbitration (and the next two) and today's Steel Path incursions, from the helper (/api/schedules:
// browse.wf's schedule files, kept for a week). Asked again every half hour, so the next hours are always in hand.
async function worldTabsLoadSchedule() {
  try { const a = await api('/api/schedules'); if (a && Array.isArray(a.arbitrations)) worldTabsState.schedule = a; } catch (e) { /* keep the last one */ }
  worldTabsDraw();
}
// Live extras (s48, opt-in): invasion mission types and the Zariman, Cavia and Hex bounties, from the helper
// (/api/oracle: browse.wf's live service, asked at most every ten minutes and only with the setting on).
function worldTabsExtrasOn() { return typeof userSettings !== 'undefined' && !!userSettings && userSettings.liveExtras === 'on'; }
async function worldTabsLoadExtras() {
  if (!worldTabsExtrasOn()) { if (worldTabsState.extras) { worldTabsState.extras = null; worldTabsDraw(); } return; }
  worldTabsState.extrasAt = Date.now();
  try { const a = await shared('/api/oracle', () => api('/api/oracle')); if (a && a.setting) worldTabsState.extras = a; } catch (e) { /* keep the last one */ }
  worldTabsDraw();
}
async function worldTabsSetExtras(on) {
  if (typeof saveSettings !== 'function') return;
  await saveSettings({ liveExtras: on ? 'on' : 'off' });
  await worldTabsLoadExtras();
  worldTabsDraw();
}
function worldTabsOptions(world, now) {
  const safe = fn => x => { try { return fn(x) || ''; } catch (e) { return ''; } };
  const acc = typeof account !== 'undefined' && account ? account : null;
  const opts = {
    nodeName: safe(c => typeof kairosNode === 'function' ? kairosNode(c) : ''),
    nodeFaction: safe(worldTabsFaction), nodeMission: safe(worldTabsMission),
    nodeLevel: c => { try { return worldTabsLevel(c); } catch (e) { return null; } },
    schedule: worldTabsState.schedule || null,
    // (s58, plan 40 phase 4) The Arbitration's bonus gear, from the newest EE.log session that wrote it.
    arbitrationBonus: (() => { const ss = (typeof accountPlay !== 'undefined' && accountPlay && Array.isArray(accountPlay.sessions)) ? accountPlay.sessions : [];
      const s = ss.find(x => x && x.arbitration && x.arbitration.node); return s ? s.arbitration : null; })(),
    extras: worldTabsExtrasOn() ? worldTabsState.extras || null : null,
    itemName: safe(id => typeof kairosItemName === 'function' ? kairosItemName(id) : ''),
    syndicateName: safe(tag => typeof PantheonAccount !== 'undefined' ? PantheonAccount.syndicateName(tag) : ''),
    game: null, quests: null, allied: null
  };
  try { if (acc && typeof kairosGame === 'function') opts.game = kairosGame(world, now); } catch (e) { /* no account facts */ }
  // The Sortie's reward chances from the drop tables (loaded with the game data), and what the account got from this
  // very Sortie and Archon Hunt (its last reward carries the id of the Sortie it was for).
  try { if (typeof communityDrops !== 'undefined' && communityDrops && Array.isArray(communityDrops.sortieRewards)) opts.sortieRewards = communityDrops.sortieRewards; } catch (e) { /* no drop tables */ }
  // The mission history (EE.log reading, when it is on): which of today's incursions were done.
  try { if (acc && typeof accountMissions !== 'undefined' && Array.isArray(accountMissions) && accountMissions.length) opts.missions = accountMissions; } catch (e) { /* no history */ }
  const facts = acc && acc.kairos ? acc.kairos : null;
  if (facts && world) {
    opts.received = {
      sortie: world.sortie && world.sortie.id && facts.lastSortie === world.sortie.id ? facts.lastSortieItem || '' : '',
      archon: world.archon && world.archon.id && facts.lastArchon === world.archon.id ? facts.lastArchonItem || '' : ''
    };
  }
  try {
    if (acc && typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportKeys && typeof PantheonProgress !== 'undefined') opts.quests = PantheonProgress.quests(gameFiles.ExportKeys.ExportKeys || [], acc).list;
  } catch (e) { /* no quest list */ }
  // The owner (2026-11-27): the syndicates the account stands well with first, the neutral ones next, the hostile
  // ones last. Hostile is a rank below zero or standing below zero; friendly a rank or standing above zero; a
  // syndicate the account has nothing with yet is neutral. Without an account the game's order is kept.
  // (The account keeps standing under `summary`. This line read `progress.standing`, which does not exist, since
  // s47: so the account's standing was never used, every syndicate was listed in the game's order and all were
  // counted. Found from the owner's screenshot, 2026-11-27.)
  const standing = acc && acc.summary && Array.isArray(acc.summary.standing) ? acc.summary.standing : null;
  if (standing && typeof PantheonAccount !== 'undefined') {
    const of = new Map(standing.map(s => {
      const rank = Number(s.rank) || 0, st = Number(s.standing) || 0;
      return [s.name, rank < 0 || st < 0 ? 'hostile' : rank > 0 || st > 0 ? 'friendly' : 'neutral'];
    }));
    opts.stance = tag => of.get(PantheonAccount.syndicateName(tag)) || 'neutral';
  }
  // Your own wins in each invasion, from the mission history (the same count Kairos shows).
  try {
    if (opts.missions && typeof PantheonAudit !== 'undefined') {
      const ledger = PantheonAudit.invasionLedger(opts.missions);
      opts.invasionMine = id => ledger.invasions.find(i => i.id === id) || null;
    }
  } catch (e) { /* no invasion count */ }
  return opts;
}
function worldTabsList() {
  const world = typeof boosterState !== 'undefined' ? boosterState.world : null, now = Date.now();
  if (world && world !== worldTabsState.learnedFrom) { worldTabsState.learnedFrom = world; worldTabsLearn(world); }
  return PantheonWorldTabs.tabs(world, now, worldTabsOptions(world, now));
}
function worldTabsLeft(row, now) {
  const B = PantheonBoosters;
  if (row.from > now) return 'in ' + B.leftText(row.from - now);
  return row.to > now ? B.leftText(row.to - now) : '';
}
function worldTabsBar(share, label) {
  const p = Math.round(share * 1000) / 10;
  return el('span', { class: 'world-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(p) }, el('i', { style: 'width:' + p + '%' }));
}
function worldTabsPct(share) { return (Math.round(share * 1000) / 10) + '%'; }
// An invasion's two sides: the attacking faction on the left, the defending one on the right, each with its emblem,
// its share, its reward and (with the live extras on) its missions.
function worldTabsSides(r) {
  const half = (s, role, cls) => {
    const badge = typeof factionBadge === 'function' ? factionBadge(s.name, 's') : el('b', {}, s.name);
    const share = s.share == null ? null : el('b', { class: 'world-share' }, worldTabsPct(s.share));
    return el('span', { class: 'world-half ' + cls },
      el('span', { class: 'world-half-head' }, badge, share),
      el('span', { class: 'dim' }, role),
      s.rewards ? el('span', {}, s.rewards) : null,
      s.missions ? el('span', { class: 'dim' }, s.missions) : null);
  };
  return el('span', { class: 'world-sides' }, half(r.sides.attacker, 'attacking', 'world-half-a'), half(r.sides.defender, 'defending', 'world-half-d'));
}
// `extra`: a button that belongs to the row (the arbitration's "Show next").
function worldTabsRow(r, now, extra) {
  const mark = r.done === true ? el('span', { class: 'world-done world-done-yes', 'aria-label': 'done' }, '✓')
    : r.done === false ? el('span', { class: 'world-done world-done-no', 'aria-label': 'not done yet' }) : null;
  const what = r.sides
    ? el('span', { class: 'world-what' }, el('b', {}, r.text), worldTabsSides(r), r.bar == null ? null : worldTabsBar(r.bar, r.text + ': the attackers\' share'), r.you ? el('span', { class: 'dim' }, r.you) : null)
    : el('span', { class: 'world-what' }, el('b', {}, r.text), r.detail ? el('span', { class: 'dim' }, r.detail) : null, r.bar == null ? null : worldTabsBar(r.bar, r.text));
  return el('li', { class: 'world-row' + (r.done === true ? ' world-row-done' : '') }, what,
    el('span', { class: 'world-side' }, extra || null, el('span', { class: 'world-left', 'data-to': String(r.to || 0), 'data-from': String(r.from || 0) }, worldTabsLeft(r, now)), mark));
}
// The Syndicate tab: one folded line a syndicate (the owner, 2026-11-27: all start folded), with its emblem, how
// many missions are left and how you stand with it; unfolding lists its missions.
function worldTabsFold(name, rows, now, redraw) {
  const open = worldTabsState.openGroups.has(name);
  const left = rows.filter(r => r.done !== true).length, stance = rows[0].stance || '';
  const B = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks : null;
  const title = B && B.syndicateEmblemId(name) && typeof syndicateBadge === 'function' ? syndicateBadge(name, 's') : el('b', {}, name);
  const words = [left === rows.length ? rows.length + PantheonFormat.word(rows.length, ' mission', ' missions') : left + ' of ' + rows.length + ' left', stance === 'hostile' ? 'hostile, not counted' : stance].filter(Boolean).join(' · ');
  const to = rows[0].to || 0;
  const head = el('button', { class: 'world-fold', type: 'button', 'aria-expanded': String(open),
    onclick: e => { e.stopPropagation(); if (open) worldTabsState.openGroups.delete(name); else worldTabsState.openGroups.add(name); redraw(); } },
    el('span', { class: 'world-fold-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), title, el('span', { class: 'dim world-fold-words' }, words),
    to ? el('span', { class: 'world-left', 'data-to': String(to), 'data-from': '0' }, worldTabsLeft({ to, from: 0 }, now)) : null);
  const box = el('div', { class: 'world-group' + (stance ? ' world-group-' + stance : '') }, head);
  if (open) { const list = el('ul', { class: 'world-list' }); for (const r of rows) list.append(worldTabsRow(r, now)); box.append(list); }
  return box;
}
// A tab's list: rows under their group headings; the fissures tab shows the ordinary or the Steel Path ones, with a
// switch between them.
function worldTabsPanel(t, now, redraw) {
  const parts = [];
  let rows = t.rows;
  if (t.id === 'fissures') {
    const normal = rows.filter(r => !r.hard), steel = rows.filter(r => r.hard);
    const count = list => list.reduce((s, r) => s + (r.n || 1), 0);
    const pick = (label, on, n, value) => el('button', { class: 'world-pick', type: 'button', 'aria-pressed': String(on), onclick: e => {
      e.stopPropagation(); worldTabsState.steel = value;
      try { localStorage.setItem(WORLD_TABS_STEEL_KEY, value ? '1' : '0'); } catch (err) { /* not kept: this visit only */ }
      redraw();
    } }, label + ' (' + n + ')');
    parts.push(el('div', { class: 'world-picks', role: 'group', 'aria-label': 'Which fissures' }, pick('Normal', !worldTabsState.steel, count(normal), false), pick('Steel Path', worldTabsState.steel, count(steel), true)));
    rows = worldTabsState.steel ? steel : normal;
    if (!rows.length) parts.push(el('p', { class: 'dim' }, 'None open right now.'));
  }
  // Alerts: one arbitration at a time, this hour's unless "Show next" was pressed (it goes back by itself when the
  // hour turns, since the next one is then another).
  let swap = null, swapFor = null;
  if (t.id === 'alerts') {
    const cur = rows.find(r => r.arb === 'now'), next = rows.find(r => r.arb === 'next');
    const showNext = !!next && (!cur || worldTabsState.arbNext === next.from);
    if (!showNext) worldTabsState.arbNext = 0;
    swapFor = showNext ? next : cur;
    rows = rows.filter(r => !r.arb || r === swapFor);
    if (cur && next) swap = el('button', { class: 'world-pick', type: 'button', onclick: e => { e.stopPropagation(); worldTabsState.arbNext = showNext ? 0 : next.from; redraw(); } }, showNext ? 'Show current' : 'Show next');
  }
  if (t.id === 'syndicates') {
    const groups = [];
    for (const r of rows) { const g = groups[groups.length - 1]; if (g && g.name === r.group) g.rows.push(r); else groups.push({ name: r.group, rows: [r] }); }
    // The syndicates you are hostile to are kept out of the list itself (the owner, 2026-11-27): they sit behind
    // one folded line at the bottom, for whoever wants to look.
    const hostile = groups.filter(g => g.rows[0].stance === 'hostile');
    for (const g of groups.filter(x => !hostile.includes(x))) parts.push(worldTabsFold(g.name || 'Missions', g.rows, now, redraw));
    if (hostile.length) {
      const open = worldTabsState.openGroups.has('|hostile');
      parts.push(el('div', { class: 'world-group world-group-hostile' }, el('button', { class: 'world-fold', type: 'button', 'aria-expanded': String(open),
        onclick: e => { e.stopPropagation(); if (open) worldTabsState.openGroups.delete('|hostile'); else worldTabsState.openGroups.add('|hostile'); redraw(); } },
        el('span', { class: 'world-fold-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), el('b', {}, 'Hostile to you'),
        el('span', { class: 'dim world-fold-words' }, hostile.length + PantheonFormat.word(hostile.length, ' syndicate', ' syndicates') + ', not counted')),
        open ? el('div', { class: 'world-hostile-list' }, ...hostile.map(g => worldTabsFold(g.name || 'Missions', g.rows, now, redraw))) : null));
    }
    rows = [];
  }
  // Invasions: the two construction projects on one line, the Fomorian on the left and the Razorback Armada on the
  // right, each with its progress as a ring (the owner, 2026-11-27).
  let projects = [];
  if (t.id === 'invasions') { projects = rows.filter(r => r.project); rows = rows.filter(r => !r.project); }
  let list = null, group = null;
  for (const r of rows) {
    if (!list || r.group !== group) {
      group = r.group;
      list = el('ul', { class: 'world-list' });
      if (group && (t.id === 'sortie' || t.id === 'archon')) {
        // The Sortie's and the Archon Hunt's reward lists start folded (the owner, 2026-11-27): one line each,
        // saying what you got when the account knows.
        const key = t.id + '|' + group, open = worldTabsState.openGroups.has(key), mine = rows.filter(x => x.group === group), got = mine.find(x => x.done === true);
        parts.push(el('div', { class: 'world-group' }, el('button', { class: 'world-fold', type: 'button', 'aria-expanded': String(open),
          onclick: e => {
            e.stopPropagation(); if (open) worldTabsState.openGroups.delete(key); else worldTabsState.openGroups.add(key);
            // (2026-12-18, lazy data) The Sortie's reward chances come from the drop tables, read when first needed.
            if (!open && typeof communityDrops !== 'undefined' && !communityDrops && typeof loadDrops === 'function') loadDrops().catch(() => {});
            redraw();
          } },
          el('span', { class: 'world-fold-mark', 'aria-hidden': 'true' }, open ? '▾' : '▸'), el('b', {}, group),
          el('span', { class: 'dim world-fold-words' }, got ? 'you got ' + got.text : mine.length + PantheonFormat.word(mine.length, ' reward', ' rewards'))), open ? list : null));
        list.append(worldTabsRow(r, now));
        continue;
      }
      if (group) parts.push(el('h3', {}, group));
      parts.push(list);
    }
    list.append(worldTabsRow(r, now, r === swapFor ? swap : null));
  }
  if (projects.length) {
    const half = (p, cls) => el('span', { class: 'world-project ' + cls },
      el('span', { class: 'world-ring', role: 'progressbar', 'aria-label': p.project + ' construction', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(p.bar * 1000) / 10), style: '--p:' + (Math.round(p.bar * 1000) / 10) }),
      el('span', { class: 'world-project-text' }, el('b', {}, p.project), el('span', { class: 'dim' }, p.detail)));
    parts.push(el('ul', { class: 'world-list' }, el('li', { class: 'world-row world-projects' }, half(projects[0], 'world-project-a'), projects[1] ? half(projects[1], 'world-project-b') : null)));
  }
  if (t.note) parts.unshift(el('p', { class: 'world-note' }, t.note));
  // The switch for the live extras, under the two lists they add to.
  if ((t.id === 'invasions' || t.id === 'syndicates') && typeof saveSettings === 'function') {
    const on = worldTabsExtrasOn(), what = t.id === 'invasions' ? 'Which missions each side asks for' : 'Zariman, Cavia and Hex bounties';
    const ex = worldTabsState.extras;
    // (perf pass 3) with an answer read earlier still shown, the page says so
    const problem = on && ex && ex.problem ? ' Not read just now: ' + ex.problem + '.' + ((ex.invasions && ex.invasions.length) || ex.bounties ? ' What was read earlier is shown.' : '') : '';
    parts.push(el('p', { class: 'world-note' }, what + (on ? ': on, from browse.wf\'s live service.' + problem + ' ' : ': off. The game\'s own live info does not have them; browse.wf\'s live service does. Switching it on asks that service every ten minutes; nothing about you is sent. '),
      // (a11y pass) an action button: its words say what it does, so it is not also a toggle ("Switch off, pressed")
      el('button', { class: 'world-pick', type: 'button', onclick: e => { e.stopPropagation(); worldTabsSetExtras(!on); } }, on ? 'Switch off' : 'Switch on')));
  }
  const head = el('h2', {}, t.name, t.to ? el('span', { class: 'world-left world-head-left', 'data-to': String(t.to), 'data-from': '0' }, worldTabsLeft({ to: t.to, from: 0 }, now)) : null);
  return el('div', { class: 'world-panel', role: 'group', 'aria-label': t.name, 'data-panel': t.id }, head, ...parts);
}

function worldTabsDraw() {
  const box = document.getElementById('worldTabs');
  if (!box || typeof PantheonWorldTabs === 'undefined') return;
  const now = Date.now(), list = worldTabsList();
  if (worldTabsState.pinned && !list.some(t => t.id === worldTabsState.pinned)) worldTabsState.pinned = '';
  const focusId = box.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.tab : '';
  // A list that is scrolled stays where it is over a redraw (the lists are redrawn when the account or the mission
  // history changes, and when a syndicate is unfolded).
  const scrolled = {};
  for (const p of box.querySelectorAll('.world-panel')) if (p.scrollTop > 0) scrolled[p.dataset.panel] = p.scrollTop;
  // A list open because the pointer is on it must stay open over a redraw: the new nodes are not "pointed at" until
  // the pointer next moves, and by then the list would be gone from under it (the owner, 2026-11-27: every click
  // inside a list closed it). The tab pointed at is held open (`held`) until the pointer leaves or goes to another.
  const pointed = box.querySelector('.world-tab:hover > .world-panel');
  if (pointed) worldTabsState.held = pointed.dataset.panel;
  // In the desktop's world state list a row shows its name and count, so it has no hover tip: the tip would lie
  // across the way to the row's own list.
  const inList = !!box.closest('#deskWorldPop');
  const nodes = list.map(t => {
    const open = worldTabsState.pinned === t.id;
    // Nothing left because you did it all: a tick in place of the number.
    const shown = t.count === 0 && t.allDone ? '✓' : String(t.count);
    const label = t.name + ': ' + (t.count === 0 && t.allDone ? 'done' : t.count);
    return el('div', { class: 'world-tab' + (open ? ' open' : '') + (worldTabsState.held === t.id ? ' hold' : '') },
      el('button', { class: 'world-button', type: 'button', 'data-tab': t.id, 'aria-expanded': String(open), 'aria-label': label + '. Open the list',
        onclick: () => { const was = worldTabsState.pinned === t.id; worldTabsState.pinned = was ? '' : t.id; if (was) worldTabsState.held = ''; worldTabsDraw(); const b = box.querySelector('[data-tab="' + t.id + '"]'); if (b) b.focus(); } },
        el('span', { class: 'world-ico world-ico-' + t.id, 'aria-hidden': 'true' }), el('span', { class: 'world-count' + (shown === '✓' ? ' world-count-done' : ''), 'aria-hidden': 'true' }, shown),
        el('span', { class: 'world-name', 'aria-hidden': 'true' }, t.name)),   // shown only in the desktop's world state list
      worldTabsPanel(t, now, worldTabsDraw));
  });
  box.replaceChildren(...nodes);
  for (const p of box.querySelectorAll('.world-panel')) if (scrolled[p.dataset.panel]) p.scrollTop = scrolled[p.dataset.panel];
  if (focusId) { const b = box.querySelector('[data-tab="' + focusId + '"]'); if (b) b.focus(); }
  clearTimeout(worldTabsState.wake);
  const at = PantheonWorldTabs.nextChange(list, now);
  if (at) worldTabsState.wake = setTimeout(worldTabsDraw, Math.min(Math.max(at - now + 500, 1000), 6 * 3600000));
}

// Every second while a list is open (pinned, pointed at or holding the keyboard): the time-left cells.
function worldTabsTick() {
  const box = document.getElementById('worldTabs');
  if (!box || !(worldTabsState.pinned || box.matches(':hover') || box.contains(document.activeElement))) return;
  const now = Date.now();
  for (const cell of box.querySelectorAll('.world-left')) {
    const text = worldTabsLeft({ to: Number(cell.dataset.to), from: Number(cell.dataset.from) }, now);
    if (cell.textContent !== text) cell.textContent = text;
  }
}

function startWorldTabs() {
  if (worldTabsState.started || !document.getElementById('worldTabs') || typeof PantheonWorldTabs === 'undefined') return;
  worldTabsState.started = true;
  worldTabsDraw();
  // (0.1.89) The clock and the two reads sleep while Pantheon is not in use, and are done once when it is back if one
  // fell due meanwhile (PantheonActive).
  worldTabsState.tick = PantheonActive.every(1000, worldTabsTick);
  // The live extras, when they are on: now (once the settings are read) and every ten minutes.
  setTimeout(worldTabsLoadExtras, 1500);
  PantheonActive.every(10 * 60000, () => { if (worldTabsExtrasOn()) return worldTabsLoadExtras(); });
  worldTabsLoadSchedule();
  PantheonActive.every(30 * 60000, worldTabsLoadSchedule);
  const box = document.getElementById('worldTabs');
  // The names come with the game data, which a page loads when it needs it (the Home page does not): ask for it the
  // first time a list is about to be looked at, and draw again with the names once it is there.
  const wantNames = () => {
    if (worldTabsState.asked || (typeof gameFiles !== 'undefined' && gameFiles)) return;
    if (typeof loadCatalogue !== 'function' || !(typeof dataStatus !== 'undefined' && dataStatus && dataStatus.current)) return;
    worldTabsState.asked = true;
    Promise.resolve().then(() => loadCatalogue()).then(() => worldTabsDraw()).catch(() => { worldTabsState.asked = false; });
  };
  box.addEventListener('mouseenter', () => { wantNames(); if (!worldTabsState.pinned && !box.contains(document.activeElement)) worldTabsDraw(); });
  box.addEventListener('focusin', wantNames);
  // Using a list keeps it open (the owner, 2026-11-27): a click anywhere inside a list pins it, as a click on its
  // tab does, before the click's own handler redraws. It then closes by a click elsewhere, its tab, or Escape.
  box.addEventListener('click', e => {
    const p = e.target && e.target.closest ? e.target.closest('.world-panel') : null;
    if (!p || !p.dataset.panel || worldTabsState.pinned === p.dataset.panel) return;
    worldTabsState.pinned = p.dataset.panel;
    for (const t of box.querySelectorAll('.world-tab')) t.classList.toggle('open', t === p.parentElement);
    for (const b of box.querySelectorAll('.world-button')) b.setAttribute('aria-expanded', String(b.dataset.tab === p.dataset.panel));
  }, true);
  // The hold over a redraw ends when the pointer leaves the tabs or goes to another tab.
  const letGo = () => { worldTabsState.held = ''; for (const t of box.querySelectorAll('.world-tab.hold')) t.classList.remove('hold'); };
  box.addEventListener('mouseleave', letGo);
  box.addEventListener('mouseover', e => {
    if (!worldTabsState.held) return;
    const tab = e.target && e.target.closest ? e.target.closest('.world-tab') : null, b = tab ? tab.querySelector('.world-button') : null;
    if (b && b.dataset.tab !== worldTabsState.held) letGo();
  });
  document.addEventListener('click', e => { if (worldTabsState.pinned && !box.contains(e.target) && document.contains(e.target)) { worldTabsState.pinned = ''; worldTabsDraw(); } });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !worldTabsState.pinned) return;
    const id = worldTabsState.pinned; worldTabsState.pinned = ''; worldTabsDraw();
    const b = box.querySelector('[data-tab="' + id + '"]'); if (b) b.focus();
  });
}
