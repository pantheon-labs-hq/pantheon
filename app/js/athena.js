// Athena: your builds against each kind of enemy (session s48; roadmap M5, feature C2 "Panoply coverage map", a first
// version). Every build saved in Hephaestus and every config on your own weapons (Omoikane's list) is measured against
// one enemy of each faction (the weapon planner's targets) at the level and mode chosen here: how long it takes
// to kill it with direct hits (Hephaestus's own number: ledgerTools(w).evaluate). The page says which build is best
// against each, names the gaps, and lists every build with its time against each. Nothing is stored. Not here yet: the
// briefing for this week's missions (C1), weekly modifiers (Eximus and Overguard: s57, the Eximus switch), status effects, Warframe builds.
// Uses main.js (el, account, wiki, loadWiki, gameDataWaiting, plainDetails, swapMain), hephaestus.js, ledger-ui.js,
// omoikane.js (omoikaneBuildList, omoikaneEquippedSaved), planner-ui.js (PLANNER_TARGETS) and thoth.js (thothOpen).
'use strict';

const athenaState = { key: '', rows: null, running: null, level: 200, steelPath: true, status: true, eximus: false, sort: 0, filter: '', wikiAsked: false, asked: false, mods: [] };
// (s52) What the picked Netracell and Deep Archimedea modifiers do to a time to kill (PantheonAthena.modifiers).
function athenaModFactor() { return typeof PantheonAthena !== 'undefined' && PantheonAthena.modifiers ? PantheonAthena.modifiers(athenaState.mods).factor : 1; }
// The pick-list: every keyglyph, deviation and risk variable the wiki lists, each with what it does; the ones that
// change the times below are marked.
function athenaModifierSection() {
  const g = wiki && wiki.gear;
  if (!g || !g.archimedea || typeof PantheonAthena === 'undefined' || !PantheonAthena.modifiers) return null;
  const rules = PantheonAthena.MODIFIER_RULES, picked = new Set(athenaState.mods), m = PantheonAthena.modifiers(athenaState.mods);
  const row = x => { const cb = el('input', { type: 'checkbox', 'data-athena-mod': x.name }); cb.checked = picked.has(x.name);
    cb.addEventListener('change', () => { const s = new Set(athenaState.mods); if (cb.checked) s.add(x.name); else s.delete(x.name); athenaState.mods = [...s]; athenaRedraw(); });
    return el('li', { class: 'no-names' }, el('label', {}, cb, ' ', el('b', {}, x.name), rules[x.name] ? el('span', { class: 'badge' }, 'counted') : null, ': ' + x.effect + (x.missions && x.missions !== 'All' ? ' (' + x.missions + ' only)' : ''))); };
  const group = (title, list) => (list && list.length ? [el('h3', {}, title), el('ul', { class: 'plain' }, ...list.map(row))] : []);
  const said = m.counted.length ? 'Counted in the times below: ' + m.counted.map(c => c.name + ' (' + c.words + ')').join('; ') + '. Together the times are multiplied by ' + (Math.round(m.factor * 100) / 100) + '.' : '';
  return plainDetails('athena.mods', 'Netracell and Deep Archimedea modifiers' + (athenaState.mods.length ? ' (' + athenaState.mods.length + ' picked)' : ''),
    el('p', { class: 'dim' }, 'Tick the modifiers of the run you are getting ready for. Three of them change how long one enemy takes to kill and are counted; the others change how you must play, and are listed so you can read them beside your builds.'),
    said ? el('p', { role: 'status', 'data-athena-mods': String(m.factor) }, said) : null,
    m.uncounted.length ? el('p', { class: 'dim' }, 'Picked but not in the numbers: ' + m.uncounted.join(', ') + '.') : null,
    ...group('Deep Archimedea: risk variables', g.archimedea.risks), ...group('Deep Archimedea: deviations', g.archimedea.deviations), ...group('Netracells: keyglyphs', (g.netracell || {}).keyglyphs),
    el('p', { class: 'dim' }, 'The list is the WARFRAME Wiki\'s. Which modifiers a week holds is not in the game\'s live info, so Pantheon cannot tick them for you.'));
}
const ATHENA_GAP_SECONDS = 10;   // a faction with no build that kills its enemy this fast is named as a gap

function athenaRedraw() { if (typeof current !== 'undefined' && current === 'athena') { const main = document.getElementById('main'); swapMain(main, renderAthena(), 'athena'); } }
// (2026-12-19, polish pass 2) An enemy after "a level 200": "a level 200 Steel Path Hollow Vein", not "... The Hollow Vein".
function athenaNoArticle(n) { return typeof PantheonLabels !== 'undefined' && PantheonLabels.noArticle ? PantheonLabels.noArticle(n) : n; }
function athenaTargets() { return (typeof PLANNER_TARGETS !== 'undefined' ? PLANNER_TARGETS : []).filter(t => wiki && wiki.enemies && wiki.enemies[t.name]); }
function athenaTime(s) {
  if (s == null || !isFinite(s)) return '—';
  if (s < 1) return 'under 1 s';
  if (s < 60) return (s < 10 ? Math.round(s * 10) / 10 : Math.round(s)) + ' s';
  if (s < 600) return Math.round(s / 6) / 10 + ' min';
  return 'over 10 min';
}

// The seconds a build takes to kill one enemy at a level, in the mode set (null: could not be worked out). With
// Eximus on (s57): the enemy is its Eximus, with the Eximus's larger health and shields, and its Overguard is broken
// first by the weapon's raw damage a second (PantheonAthena: no armour, every type neutral but Void). The damage a
// second against the health and shields is the one against the plain enemy, as the Eximus has the same armour.
function athenaKill(build, tools, name, level) {
  const ev = tools.evaluate(build, { name, level, steelPath: athenaState.steelPath, status: athenaState.status });
  if (!ev || !(ev.dps > 0)) return null;
  const rec = wiki.enemies[name], A = PantheonAthena;
  const e = PantheonWeapon.scaleEnemy(athenaState.eximus ? A.eximusRecord(rec, level) : rec, level, athenaState.steelPath), hp = (Number(e.health) || 0) + (Number(e.shield) || 0);
  if (!(hp > 0)) return null;
  let s = hp / ev.dps;
  if (athenaState.eximus) {
    const raw = tools.evaluate(build, null), og = A.overguardSeconds(A.eximusOverguard(level), raw && raw.dps, A.voidShare(raw && raw.result));
    if (og == null) return null;
    s += og;
  }
  return s * athenaModFactor();
}
// One build against every target: { entry, label, weapon, times: [seconds | null] } (null: could not be worked out).
function athenaMeasure(idx, entry, targets) {
  const row = { entry, label: entry.label, weapon: entry.weapon, times: [] };
  let build = null, tools = null;
  try { build = ledgerEngineBuild(idx, entry.weapon, entry.saved || omoikaneEquippedSaved(idx, entry)); tools = ledgerTools(entry.weapon); } catch (e) { build = null; }
  for (const t of targets) {
    let seconds = null;
    try { if (build) seconds = athenaKill(build, tools, t.name, athenaState.level); } catch (e) { seconds = null; }
    row.times.push(seconds);
  }
  return row;
}

// How far a build goes: the highest level (in the mode set) at which it still kills the enemy within the gap time.
// 0: not even at level 1; ATHENA_TOP: at every level the page allows; null: could not be worked out.
const ATHENA_TOP = 9999;
function athenaReach(idx, entry, name) {
  let build = null, tools = null;
  try { build = ledgerEngineBuild(idx, entry.weapon, entry.saved || omoikaneEquippedSaved(idx, entry)); tools = ledgerTools(entry.weapon); } catch (e) { return null; }
  const fast = level => {
    try { const s = athenaKill(build, tools, name, level); return s != null && s <= ATHENA_GAP_SECONDS; } catch (e) { return false; }
  };
  return PantheonAthena.reach(fast, ATHENA_TOP);
}

// (s53, audit N7: the first run took 18 seconds for 938 builds.) Each build's times are kept in this browser with
// a mark of what the build was made of, so a later visit measures only the builds that are new or changed. All of
// it is thrown away when the game data, Pantheon's version, the level, the mode or the picked modifiers change.
// Bump ATHENA_MEMO_VERSION when the weapon maths changes in a way a version number does not show.
const ATHENA_MEMO_KEY = 'pantheon.athena.times', ATHENA_MEMO_VERSION = 3;   // 3 (2026-12-27): the damage check and negative riven stats; 2 (s54): the level is the one the game shows; Steel Path no longer adds 100 to it
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { athenaMemo = null; });   // (2026-12-19) one per account
let athenaMemo = null;   // { settings, times: { <the build's key>: [mark, seconds or null for each enemy] } }
function athenaHash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
// What a build is made of, as a short mark: a saved build's whole record, or a config of yours with the weapon's own state.
function athenaMark(e) {
  try { const o = e.owned || {}; return athenaHash(JSON.stringify(e.saved || [e.cfg, o.rank, o.xp, o.features, o.polarized, o.valence, o.incarnon, o.upgradeType, o.fingerprint])); } catch (x) { return ''; }
}
function athenaMemoFor(settings) {
  if (!athenaMemo) { try { athenaMemo = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(ATHENA_MEMO_KEY)) || 'null'); } catch (e) { athenaMemo = null; } }
  if (!athenaMemo || athenaMemo.settings !== settings || !athenaMemo.times || typeof athenaMemo.times !== 'object') athenaMemo = { settings: settings, times: {} };
  return athenaMemo;
}
function athenaMemoKeep() { try { localStorage.setItem(PantheonAccountStorage.name(ATHENA_MEMO_KEY), JSON.stringify(athenaMemo)); } catch (e) { /* this visit only */ } }
function athenaRun(idx, list, targets, key) {
  athenaState.key = key; athenaState.rows = []; athenaState.running = { done: 0, total: list.length, kept: 0 };
  // Saved builds first: they are the ones a player made on purpose.
  const todo = list.slice().sort((a, b) => (a.saved ? 0 : 1) - (b.saved ? 0 : 1));
  const settings = [ATHENA_MEMO_VERSION, typeof lastStatus !== 'undefined' && lastStatus ? lastStatus.version : '', catalogueBuild, athenaState.level, athenaState.steelPath ? 'sp' : '', athenaState.status ? 'st' : '', athenaState.eximus ? 'ex' : '',
    athenaState.mods.slice().sort().join('+'), targets.map(t => t.name).join('+')].join('|');
  const memo = athenaMemoFor(settings);
  const one = e => {
    const mark = athenaMark(e), kept = mark ? memo.times[e.key] : null;
    if (Array.isArray(kept) && kept[0] === mark && kept.length === targets.length + 1) { athenaState.running.kept++; return { entry: e, label: e.label, weapon: e.weapon, times: kept.slice(1) }; }
    const row = athenaMeasure(idx, e, targets);
    if (mark) memo.times[e.key] = [mark].concat(row.times.map(t => (t == null || !isFinite(t) ? null : Math.round(t * 1000) / 1000)));
    return row;
  };
  const step = () => {
    if (athenaState.key !== key) return;
    const t0 = Date.now();
    while (todo.length && Date.now() - t0 < WORK_SLICE_MS) { athenaState.rows.push(one(todo.shift())); athenaState.running.done++; }
    if (todo.length) {
      const bar = document.getElementById('athena-progress');
      if (bar) bar.textContent = 'Measuring your builds: ' + athenaState.running.done + ' of ' + athenaState.running.total + '…';
      setTimeout(step, 0);
      return;
    }
    // Builds that are gone leave the kept times too.
    const live = new Set(list.map(e => e.key));
    for (const k of Object.keys(memo.times)) if (!live.has(k)) delete memo.times[k];
    athenaMemoKeep();
    athenaState.lastRun = { total: list.length, kept: athenaState.running.kept };
    athenaState.running = null;
    athenaRedraw();
  };
  setTimeout(step, 0);
}

// ---- The briefing (roadmap C1, a first version): this week's Sortie and Archon Hunt, mission by mission ----
// For each mission: where it is, its faction (the node's, from the game data), its level range, a weapon rule the
// Sortie's condition sets ("Secondary only"), and the build of yours that kills that faction's enemy fastest at the top
// of the range. A faction Athena has no enemy for (the Murmur, Scaldra, Techrot) is said, not guessed.
const athenaBrief = { key: '', rows: null, running: false };
function athenaMissions() {
  const world = typeof boosterState !== 'undefined' && boosterState ? boosterState.world : null;
  const W = typeof PantheonWorldTabs !== 'undefined' ? PantheonWorldTabs : null;
  return PantheonAthena.missions(world, { sortie: W ? W.SORTIE_LEVELS : [], archon: W ? W.ARCHON_LEVELS : [] }, Date.now()).map(m => Object.assign(m, {
    type: typeof PantheonKairos !== 'undefined' ? PantheonKairos.missionType(m.type) : m.type,
    place: (typeof kairosNode === 'function' && kairosNode(m.node)) || m.node, faction: typeof worldTabsFaction === 'function' ? worldTabsFaction(m.node) : '' }));
}
function athenaBriefRun(idx, list, missions, key) {
  athenaBrief.key = key; athenaBrief.rows = []; athenaBrief.running = true;
  const todo = [];
  for (const m of missions) {
    const enemy = PantheonAthena.ENEMY[m.faction], only = m.only;
    const row = Object.assign({}, m, { enemy: enemy || '', only: only ? only.words : '', best: null, seconds: null, tried: 0 });
    athenaBrief.rows.push(row);
    if (enemy && wiki.enemies[enemy] && m.top > 0) for (const e of list) if (PantheonAthena.allows(only, e.weapon.productCategory, PantheonWeapon.weaponClass(e.weapon))) todo.push({ row, e });
  }
  const made = new Map();
  const step = () => {
    if (athenaBrief.key !== key) return;
    const t0 = Date.now();
    while (todo.length && Date.now() - t0 < WORK_SLICE_MS) {
      const { row, e } = todo.shift();
      try {
        if (!made.has(e.key)) made.set(e.key, { build: ledgerEngineBuild(idx, e.weapon, e.saved || omoikaneEquippedSaved(idx, e)), tools: ledgerTools(e.weapon) });
        const b = made.get(e.key), ev = b.tools.evaluate(b.build, { name: row.enemy, level: row.top, steelPath: false, status: athenaState.status, condition: row.condition });
        const t = PantheonAthena.conditionTarget(PantheonWeapon.scaleEnemy(wiki.enemies[row.enemy], row.top, false), row.condition), hp = (Number(t.health) || 0) + (Number(t.shield) || 0);
        const seconds = ev && ev.dps > 0 && hp > 0 ? hp / ev.dps : null;
        row.tried++;
        if (seconds != null && (row.seconds == null || seconds < row.seconds)) { row.seconds = seconds; row.best = e; }
      } catch (err) { /* a build the maths cannot work out is left out */ }
    }
    if (todo.length) { setTimeout(step, 0); return; }
    athenaBrief.running = false;
    athenaRedraw();
  };
  setTimeout(step, 0);
}
function athenaBriefSection(idx, list) {
  // (2026-12-27) The live info not read is not a week without missions.
  if (typeof boosterState !== 'undefined' && !boosterState.world) return el('section', { class: 'section' }, el('h2', {}, 'This week\'s missions'), el('p', { class: 'dim' }, 'The game\'s live info hasn\'t been read yet. This week\'s Sortie and Archon Hunt show here once it has.'));
  const missions = athenaMissions();
  if (!missions.length) return el('section', { class: 'section' }, el('h2', {}, 'This week\'s missions'), el('p', { class: 'dim' }, 'The game\'s live info shows no Sortie or Archon Hunt right now.'));
  const key = [athenaState.key, missions.map(m => m.title + m.n + m.node + m.modifier + m.to).join(',')].join('|');
  if (athenaBrief.key !== key) athenaBriefRun(idx, list, missions, key);
  if (athenaBrief.running) return el('section', { class: 'section' }, el('h2', {}, 'This week\'s missions'), el('p', { class: 'dim', role: 'status' }, 'Working out your best build for each mission\u2026'));
  const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Mission'), el('th', {}, 'Where'), el('th', {}, 'Enemies'), el('th', {}, 'Your best build'), el('th', {}, '')));
  for (const r of athenaBrief.rows || []) {
    const mod = r.modifier && typeof PantheonKairos !== 'undefined' ? PantheonKairos.sortieCondition(r.modifier) : '';
    const best = !r.enemy ? el('span', { class: 'dim' }, r.faction ? 'Athena has no ' + r.faction + ' enemy to measure against yet' : 'The faction here is not known')
      : r.best ? el('span', {}, el('b', {}, r.best.label), ': kills a level ' + r.top + ' ' + r.enemy + ' in ' + athenaTime(r.seconds))
      : el('span', { class: 'dim' }, r.only ? 'You have no build that fits "' + r.only + '"' : 'None of your builds could be measured');
    table.append(el('tr', {}, el('td', {}, r.title + ' ' + r.n + ': ' + (r.type || 'mission')), el('td', {}, r.place),
      el('td', {}, (r.faction && typeof factionBadge === 'function' ? factionBadge(r.faction, 's') : r.faction || ''), r.range ? ' level ' + r.range : '', mod ? el('div', { class: 'dim' }, 'Condition: ' + mod + (r.only ? ' (kept to)' : r.condition ? ' (counted: ' + r.condition.words + ')' : r.uncounted ? ' (not counted: ' + r.uncounted + ')' : ' (not counted)')) : null),
      el('td', {}, best), el('td', {}, r.best && typeof thothOpen === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Open ' + r.best.label + ' in Hephaestus', onclick: () => thothOpen(idx, { entry: r.best }) }, 'Open') : null)));
  }
  // (Redesign, s57) A card per mission: what and where, its enemies and condition as chips, your best build and time.
  const cards = el('div', { class: 'cov-cards' }, ...(athenaBrief.rows || []).map(r => {
    const mod = r.modifier && typeof PantheonKairos !== 'undefined' ? PantheonKairos.sortieCondition(r.modifier) : '';
    return el('section', { class: 'figure cov-card' + (r.best && r.seconds > ATHENA_GAP_SECONDS ? ' cov-gap' : '') },
      el('div', { class: 'figure-name' }, r.title + ' ' + r.n + ': ' + (r.type || 'mission')),
      el('div', { class: 'figure-note' }, r.place),
      el('div', { class: 'world-chips' }, r.faction ? el('span', { class: 'world-task' }, typeof factionBadge === 'function' ? factionBadge(r.faction, 's') : r.faction) : null, r.range ? el('span', { class: 'world-task' }, 'level ' + r.range) : null,
        mod ? el('span', { class: 'world-task', title: r.only ? 'kept to' : r.condition ? 'counted: ' + r.condition.words : 'not counted' + (r.uncounted ? ': ' + r.uncounted : '') }, mod + (r.only || r.condition ? '' : ' (not counted)')) : null),
      r.best ? el('div', { class: 'hero-num' }, el('b', {}, athenaTime(r.seconds)), el('span', {}, 'to kill a level ' + r.top + ' ' + r.enemy)) : null,
      // (a11y pass) a gap is said in words, as on the faction cards: it was the red border alone
      r.best && r.seconds > ATHENA_GAP_SECONDS ? el('div', { class: 'figure-note' }, 'A gap: slower than the gap line') : null,
      el('div', { class: 'cov-build no-names' }, r.best && r.best.weapon && typeof itemPicture === 'function' ? itemPicture(r.best.weapon.uniqueName, 's', '') : null,
        el('span', {}, r.best ? r.best.label : !r.enemy ? (r.faction ? 'Athena has no ' + r.faction + ' enemy to measure against yet' : 'The faction here is not known') : r.only ? 'You have no build that fits "' + r.only + '"' : 'None of your builds could be measured'),
        r.best && typeof thothOpen === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Open ' + r.best.label + ' in Hephaestus', onclick: () => thothOpen(idx, { entry: r.best }) }, 'Open') : null));
  }));
  return el('section', { class: 'section' }, el('h2', {}, 'This week\'s missions'),
    el('p', { class: 'dim' }, 'The Sortie and the Archon Hunt, with the build of yours that kills that faction\'s enemy fastest at the top of the mission\'s level range. A condition that allows one kind of weapon only is kept to; more armour or shields and a resistance to physical or elemental damage are counted (WARFRAME Wiki); any other condition is named as not counted.'),
    cards, plainDetails('athena.weekTable', 'As a table', el('div', { class: 'table-wrap' }, table)));
}

// ---- Warframe builds on the coverage map (s50) ----
// Every config on your own Warframes that has something fitted, measured as the Warframe planner measures a build
// (PantheonFramePlanner.measure), and for each role the config that scores highest. Against the best in the game
// when the Warframe planner has worked those out and kept them; until then the configs are only ranked.
const ATHENA_ROLE_FLOOR = 6;
const ATHENA_ROLES = ['survival', 'abilityDamage', 'weaponPower', 'crowdControl', 'support', 'utility', 'uptime'];
const ATHENA_ROLE_WORDS = { survival: 'Survival', abilityDamage: 'Ability damage', weaponPower: 'Buffs your weapons', crowdControl: 'Crowd control', support: 'Support', utility: 'Utility', uptime: 'Energy and uptime' };
const athenaFrames = { key: '', rows: null, running: null };
function athenaFrameBuild(idx, own, cfg) {
  const F = PantheonFramePlanner, B = PantheonBlocks, b = F.emptyBuild();
  const slot = (s, byId) => { const m = s && byId.get(s.type); return m ? { mod: m, rank: Math.min(Number(s.rank) || 0, B.maxRank(m)) } : null; };
  b.mods = Array.from({ length: 8 }, (_, i) => slot((cfg.mods || [])[i], idx.modById));
  b.aura = slot(cfg.aura, idx.auraById);
  b.exilus = slot(cfg.exilus, idx.modById);
  b.arcanes = (cfg.arcanes || []).map(a => slot(a, idx.arcaneById)).filter(Boolean).slice(0, 2);
  b.shards = (own.shards || []).filter(s => s && s.colour).slice(0, 5).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  if (cfg.helminth && cfg.helminth.ability) {
    const known = PantheonAbilities.helminth(wiki.abilities).find(a => a.name.toLowerCase() === String(cfg.helminth.ability).toLowerCase());
    if (known) b.helminth = { ability: known.name, slot: cfg.helminth.slot || 1 };
  }
  return b;
}
function athenaFrameRun(idx, key) {
  const F = PantheonFramePlanner, frames = framePlannerFrames(), todo = [], letters = typeof CONFIG_LETTERS !== 'undefined' ? CONFIG_LETTERS : 'ABCDEFGH';
  for (const own of framePlannerMine()) { const f = frames.find(x => x.name === own.name); if (f) for (const cfg of own.builds || []) todo.push({ own, f, cfg }); }
  athenaFrames.key = key; athenaFrames.rows = []; athenaFrames.running = { done: 0, total: todo.length };
  const step = () => {
    if (athenaFrames.key !== key) return;
    const t0 = Date.now();
    while (todo.length && Date.now() - t0 < WORK_SLICE_MS) {
      const { own, f, cfg } = todo.shift();
      athenaFrames.running.done++;
      try {
        const build = athenaFrameBuild(idx, own, cfg);
        if (!build.mods.some(Boolean) && !build.aura && !build.exilus && !build.arcanes.length) continue;   // nothing fitted: not a build yet
        const measures = F.measure(framePlannerCtx(f), build).measures;
        athenaFrames.rows.push({ label: own.name + ' (your config ' + (cfg.name || letters[cfg.config] || cfg.config + 1) + ')', own, cfg, frameId: f.id, measures });
      } catch (e) { /* a config the measures cannot work out is left out */ }
    }
    if (todo.length) { const bar = document.getElementById('athena-frames-progress'); if (bar) bar.textContent = 'Measuring your Warframe configs: ' + athenaFrames.running.done + ' of ' + athenaFrames.running.total + '\u2026'; setTimeout(step, 0); return; }
    athenaFrames.running = null;
    athenaRedraw();
  };
  setTimeout(step, 0);
}
function athenaFrameSection(idx) {
  const title = el('h2', {}, 'Your Warframes, role by role');
  if (typeof PantheonFramePlanner === 'undefined' || typeof framePlannerFrames !== 'function' || typeof framePlannerCtx !== 'function' || !wiki || !wiki.abilities) return null;
  if (!account) return el('section', { class: 'section' }, title, el('p', { class: 'dim' }, 'Load your account in Inventory to see your Warframe configs here.'));
  const F = PantheonFramePlanner;
  const key = [catalogueBuild, omoikaneAccountMark(), JSON.stringify(framePlanner.scoring), framePlanner.squad].join('|');
  if (athenaFrames.key !== key) athenaFrameRun(idx, key);
  if (athenaFrames.running) return el('section', { class: 'section' }, title, el('p', { id: 'athena-frames-progress', class: 'dim', role: 'status' }, 'Measuring your Warframe configs\u2026'));
  const rows = athenaFrames.rows || [];
  if (!rows.length) return el('section', { class: 'section' }, title, el('p', { class: 'dim' }, 'None of your Warframes has a config with mods fitted yet.'));
  const game = typeof framePlannerKeptGameBests === 'function' ? framePlannerKeptGameBests() : null;
  const refs = game || F.bests(rows.map(r => r.measures));
  const scored = rows.map(r => Object.assign({}, r, { scores: Object.assign({}, F.spokeScores(r.measures, refs, framePlanner.scoring), { uptime: r.measures.uptime ? r.measures.uptime.score : null }) }));
  const cov = PantheonAthena.roleCoverage(scored, ATHENA_ROLES, game ? ATHENA_ROLE_FLOOR : null);
  const toPlanner = () => { PantheonBlocks.rememberTab('omoikane', 'frame'); show('omoikane'); };
  const tiles = cov.map(c => el('section', { class: 'card' + (c.gap ? ' cov-gap' : '') },
    el('h2', {}, ATHENA_ROLE_WORDS[c.role]),
    el('div', { class: 'value' }, c.best ? c.best.label : 'No config'),
    el('div', { class: 'note' }, !c.best ? 'none of your configs does anything for this'
      : c.role === 'uptime' ? plannerScoreText(c.score) + ' for keeping its abilities going' + (c.gap ? ': a gap' : '')
      : game ? plannerScoreText(c.score) + ' against the best in the game' + (c.gap ? ': a gap' : '') : 'your strongest config for this'),
    el('div', { class: 'row-actions' },
      c.best && typeof thothOpenFrame === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Open ' + c.best.label + ' in Hephaestus', onclick: () => thothOpenFrame(idx, c.best) }, 'Open') : null,
      c.gap ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Plan a Warframe for ' + ATHENA_ROLE_WORDS[c.role], onclick: toPlanner }, 'Plan a Warframe for this') : null)));
  const gaps = cov.filter(c => c.gap).map(c => ATHENA_ROLE_WORDS[c.role]);
  return el('section', { class: 'section' }, title,
    el('p', { class: 'dim' }, rows.length + PantheonFormat.word(rows.length, ' config', ' configs') + ' on your own Warframes, measured the way the Warframe planner measures a build. For each role, the config that scores highest.'),
    el('div', { class: 'cards' }, ...tiles),
    game ? el('p', { role: 'status' }, gaps.length ? 'Gaps: no config of yours reaches ' + ATHENA_ROLE_FLOOR + ' / 10 in ' + (gaps.length > 1 ? gaps.slice(0, -1).join(', ') + ' or ' + gaps[gaps.length - 1] : gaps[0]) + '.' : 'No gaps: for every role you have a config that reaches ' + ATHENA_ROLE_FLOOR + ' / 10.')
      : el('p', { class: 'dim' }, 'These are only ranked among your own configs. To score them against the best in the game, and see gaps, run the Warframe planner once: ', el('button', { class: 'btn btn-quiet', type: 'button', onclick: toPlanner }, 'Open the Warframe planner'), ' It keeps what it finds, and this section then uses it.'));
}

function renderAthena() {
  const parts = [el('h1', {}, 'Athena'), el('p', { class: 'lead' }, 'Your builds against each kind of enemy: which one handles what, and where you have a gap.')];
  if (typeof ledgerTools !== 'function' || typeof omoikaneBuildList !== 'function' || typeof PantheonAthena === 'undefined') { parts.push(el('p', { class: 'dim' }, 'The build measures are not loaded.')); return parts; }
  if (!gameFiles || !catalogue) { parts.push(gameDataWaiting()); return parts; }
  if (!wiki) { if (!athenaState.wikiAsked) { athenaState.wikiAsked = true; loadWiki().then(athenaRedraw); } parts.push(el('p', { class: 'dim' }, 'Reading the tables…')); return parts; }
  if (typeof forgeBuilds !== 'undefined' && forgeBuilds === null && !athenaState.asked) { athenaState.asked = true; loadForgeBuilds().then(athenaRedraw); }
  const targets = athenaTargets();
  if (!targets.length) { parts.push(el('p', { class: 'dim' }, 'The enemy table lists none of the enemies Athena measures against.')); return parts; }
  const idx = buildForgeIndex(), list = omoikaneBuildList(idx);

  // The enemy's level and mode.
  const lvl = el('input', { class: 'field field-small', type: 'number', min: '1', max: '9999', value: String(athenaState.level), 'aria-label': 'Enemy level' });
  lvl.addEventListener('change', () => { athenaState.level = Math.max(1, Math.min(9999, Math.round(Number(lvl.value) || 100))); athenaRedraw(); });
  const sp = el('input', { type: 'checkbox' }); sp.checked = athenaState.steelPath;
  sp.addEventListener('change', () => { athenaState.steelPath = sp.checked; athenaRedraw(); });
  const stat = el('input', { type: 'checkbox' }); stat.checked = athenaState.status;
  stat.addEventListener('change', () => { athenaState.status = stat.checked; athenaRedraw(); });
  const exi = el('input', { type: 'checkbox', 'data-athena-eximus': '' }); exi.checked = athenaState.eximus;
  exi.addEventListener('change', () => { athenaState.eximus = exi.checked; athenaRedraw(); });
  parts.push(el('p', {}, 'Enemies at level ', lvl, ' ', el('label', {}, sp, ' Steel Path'), ' ', el('label', {}, stat, ' Count status effects (bleeds, burns, Viral and the rest)'), ' ', el('label', {}, exi, ' Eximus (with Overguard)')));
  if (athenaState.eximus && typeof PantheonAthena !== 'undefined') parts.push(el('p', { class: 'dim', 'data-athena-overguard': String(Math.round(PantheonAthena.eximusOverguard(athenaState.level))) },
    'Each enemy is its Eximus: larger health and shields, and ' + Math.round(PantheonAthena.eximusOverguard(athenaState.level)).toLocaleString(PantheonFormat.locale()) + ' Overguard at level ' + athenaState.level + ' (the same for every Eximus; the Steel Path does not raise it). The Overguard goes first, worn down by the weapon\'s damage without armour or type modifiers, Void doing half again as much (WARFRAME Wiki, Overguard and Enemy Level Scaling). Not counted: Magnetic\'s extra damage to Overguard and damage over time on it.'));

  if (forgeBuilds === null && readFailed('forgeBuilds')) parts.push(el('p', { class: 'dim', role: 'status' }, 'The builds you saved in Hephaestus ' + READ_FAILED_WORDS));
  if (!list.length) {
    parts.push(el('p', { role: 'status' }, account ? 'No builds to measure yet. Save one on the Build page, or fit mods on a weapon in the game.' : 'No builds to measure yet. Save one on the Build page, or load your account in Inventory: the configs on your own weapons are measured here.'));
    return parts;
  }
  const modBox = athenaModifierSection();
  if (modBox) parts.push(modBox);
  const key = [catalogueBuild, athenaState.level, athenaState.steelPath ? 'sp' : '', athenaState.status ? 'st' : '', athenaState.eximus ? 'ex' : '', athenaState.mods.slice().sort().join('+'), omoikaneBuildsMark(list)].join('|');
  if (athenaState.key !== key) athenaRun(idx, list, targets, key);
  if (athenaState.running) { parts.push(el('p', { id: 'athena-progress', role: 'status' }, 'Measuring your builds: ' + athenaState.running.done + ' of ' + athenaState.running.total + '…')); return parts; }
  const rows = athenaState.rows || [];
  const who = 'a level ' + athenaState.level + (athenaState.steelPath ? ' Steel Path ' : ' ');

  // Best against each, and the gaps.
  const best = targets.map((t, i) => rows.filter(r => r.times[i] != null).sort((a, b) => a.times[i] - b.times[i])[0] || null);
  // (2026-12-18, page speed pass) The reach of each enemy's best build (a search over enemy levels, some 100 ms each)
  // is worked out after the page is drawn, an enemy a slice, and the page drawn again with it; before, all of them ran
  // inside the draw, one stall of 250-400 ms. A reach not worked out yet shows nothing in its place.
  if (athenaState.reachKey !== key) {
    athenaState.reachKey = key; athenaState.reach = targets.map(() => null);
    const todo = targets.map((t, i) => i).filter(i => best[i]);
    const step = () => {
      if (athenaState.reachKey !== key) return;
      const t0 = Date.now();
      while (todo.length && Date.now() - t0 < WORK_SLICE_MS) { const i = todo.shift(); athenaState.reach[i] = athenaReach(idx, best[i].entry, targets[i].name); }
      if (todo.length) setTimeout(step, 0); else athenaRedraw();
    };
    if (todo.length) setTimeout(step, 0);
  }
  const reachText = n => (n == null ? '' : n <= 0 ? 'Not under ' + ATHENA_GAP_SECONDS + ' seconds at any level.' : n >= ATHENA_TOP ? 'Under ' + ATHENA_GAP_SECONDS + ' seconds at every level.' : 'Under ' + ATHENA_GAP_SECONDS + ' seconds up to level ' + n + '.');
  const tiles = targets.map((t, i) => {
    const b = best[i], gap = !b || b.times[i] > ATHENA_GAP_SECONDS;
    // (Redesign, s57) A card per faction: the time large, the build under it with its weapon's picture, and a bar
    // of the time against twice the gap line (the line itself marked), red when it is a gap.
    const secs = b ? b.times[i] : null, share = secs == null ? 1 : Math.min(1, secs / (2 * ATHENA_GAP_SECONDS));
    return el('section', { class: 'figure cov-card' + (gap ? ' cov-gap' : '') },
      el('div', { class: 'figure-name' }, typeof factionBadge === 'function' ? factionBadge(t.label.split(' (')[0], 's') : t.label.split(' (')[0]),
      el('div', { class: 'hero-num' }, el('b', {}, b ? athenaTime(secs) : '\u2014'), el('span', {}, b ? 'to kill' : 'no build')),
      el('div', { class: 'cov-meter' + (gap ? ' cov-meter-gap' : ''), role: 'img', 'aria-label': b ? athenaTime(secs) + ' against a gap line of ' + ATHENA_GAP_SECONDS + ' s' : 'no build' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' }), el('b', { class: 'cov-line' })),
      el('div', { class: 'cov-build no-names' }, b && typeof itemPicture === 'function' ? itemPicture(b.weapon.uniqueName, 's', '') : null, el('span', {}, b ? b.label : 'Nothing of yours could be measured against it')),
      el('div', { class: 'figure-note' }, b ? who + athenaNoArticle(t.name) + (gap ? ': a gap' : '') : ''),
      b && athenaState.reach && athenaState.reach[i] != null ? el('div', { class: 'note' }, reachText(athenaState.reach[i])) : null,
      // A gap: Omoikane's weapon planner opens on this enemy, at this level and mode.
      gap && typeof planner !== 'undefined' && typeof PantheonBlocks !== 'undefined' ? el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Plan a build against ' + t.name,
        onclick: () => { planner.target = t.name; planner.level = athenaState.level; planner.steelPath = athenaState.steelPath; planner.results = null; PantheonBlocks.rememberTab('omoikane', 'weapon'); show('omoikane'); } }, 'Plan a build for this')) : null);
  });
  // (s54, the owner's pick of 2026-11-30) The page's four parts are tabs, the answer first; before, they followed
  // one another down one long page. What each tab holds is gathered here.
  const tab = { best: [], week: [], frames: [], every: [] };
  tab.best.push(el('section', { class: 'section' }, el('h2', {}, 'Your best against each'), el('div', { class: 'cov-cards' }, ...tiles),
    el('p', { class: 'dim' }, 'The mark on each bar is the gap line, ' + ATHENA_GAP_SECONDS + ' s; a full bar is ' + (2 * ATHENA_GAP_SECONDS) + ' s or more.')));
  const gaps = targets.filter((t, i) => !best[i] || best[i].times[i] > ATHENA_GAP_SECONDS);
  tab.best.push(el('p', { role: 'status' }, gaps.length ? 'Gaps: nothing of yours kills ' + who + (gaps.length > 2 ? gaps.slice(0, -1).map(t => athenaNoArticle(t.name)).join(', ') + ' or ' + athenaNoArticle(gaps[gaps.length - 1].name) : gaps.map(t => athenaNoArticle(t.name)).join(' or ')) + ' in under ' + ATHENA_GAP_SECONDS + ' seconds. Omoikane\'s weapon planner can suggest a build for that enemy.'
    : 'No gaps: for every faction you have a build that kills its enemy in under ' + ATHENA_GAP_SECONDS + ' seconds.'));

  // The briefing: this week's Sortie and Archon Hunt missions, each with your best build for it.
  tab.week.push(athenaBriefSection(idx, list));
  // Your Warframe configs, role by role (s50).
  try { const frames = athenaFrameSection(idx); if (frames) tab.frames.push(frames); } catch (e) { /* the Warframe measures are not loaded */ }

  // Every build, its time against each enemy; sorted by the chosen enemy.
  const filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter by weapon or build name', 'aria-label': 'Filter the builds', value: athenaState.filter });
  const wrap = el('div', { class: 'table-wrap' });
  const draw = () => {
    const words = filter.value.trim().toLowerCase(), s = athenaState.sort;
    if (typeof clearSpot !== 'undefined' && clearSpot) clearSpot.refresh();
    const shown = rows.filter(r => !words || r.label.toLowerCase().includes(words)).sort((a, b) => (a.times[s] == null ? Infinity : a.times[s]) - (b.times[s] == null ? Infinity : b.times[s]));
    const head = el('tr', {}, el('th', {}, 'Build'), ...targets.map((t, i) => el('th', { 'aria-sort': i === s ? 'ascending' : 'none' },
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Sort by ' + t.label, onclick: () => { athenaState.sort = i; draw(); } }, t.label.split(' (')[0] + (i === s ? ' ▲' : '')))), el('th', {}, ''));
    const table = el('table', { class: 'data cov-table' }, head);
    for (const r of shown.slice(0, 120)) {
      table.append(el('tr', {}, el('td', {}, typeof itemPicture === 'function' ? itemPicture(r.weapon.uniqueName, 's', '') : null, ' ' + r.label),
        // (Redesign, s57) A heatmap: each time shaded by how it stands against the gap line.
        ...r.times.map((x, i) => el('td', { class: 'cov-heat ' + (x == null ? 'cov-h0' : x <= ATHENA_GAP_SECONDS / 2 ? 'cov-h4' : x <= ATHENA_GAP_SECONDS ? 'cov-h3' : x <= 3 * ATHENA_GAP_SECONDS ? 'cov-h2' : 'cov-h1') + (best[i] === r ? ' cov-best' : '') }, athenaTime(x) + (best[i] === r ? ' \u2713' : ''))),   // (a11y pass) the best marked by more than an outline, as in Omoikane
        el('td', {}, typeof thothOpen === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Open ' + r.label + ' in Hephaestus', onclick: () => thothOpen(idx, r) }, 'Open') : null)));
    }
    wrap.replaceChildren(table, shown.length > 120 ? el('p', { class: 'dim' }, 'The fastest 120 of ' + shown.length + ' are shown; filter to see the others.') : '');
  };
  const clearSpot = clearSelectionSpot('athena');
  filter.addEventListener('input', () => { athenaState.filter = filter.value; draw(); });
  draw();
  tab.every.push(el('section', { class: 'section' }, el('h2', {}, 'Every build'), el('p', { class: 'dim' }, 'Time to kill one enemy of each faction. Click a faction to sort by it. The brighter a cell, the faster: under ' + (ATHENA_GAP_SECONDS / 2) + ' s, under ' + ATHENA_GAP_SECONDS + ' s, under ' + (3 * ATHENA_GAP_SECONDS) + ' s, slower. A ring and a \u2713 mark the best against each.'), el('div', { class: 'row-actions' }, filter, clearSpot), wrap));
  parts.push(subTabs('athena', [
    { id: 'best', label: 'Your best against each', draw: () => tab.best },
    { id: 'week', label: 'This week\'s missions', draw: () => tab.week },
    ...(tab.frames.length ? [{ id: 'frames', label: 'Your Warframes, role by role', draw: () => tab.frames }] : []),
    { id: 'every', label: 'Every build', count: rows.length, draw: () => tab.every }
  ]));
  parts.push(plainDetails('athena.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'The builds: every build saved in Hephaestus and every config on your own primary, secondary and melee weapons that has mods fitted.'),
    el('p', { class: 'dim' }, 'The enemies: one of each faction, the same ones the weapon planner uses (' + targets.map(t => t.label).join(', ') + '), scaled to the level and mode you set, from the wiki\'s enemy table.'),
    el('p', { class: 'dim' }, 'The time: with status effects counted, the fight Hephaestus shows, shot by shot, with reloads, damage over time and what Viral, Corrosive, Heat, Cold and Magnetic do to the hits after them; an enemy still standing after 30 seconds is timed by the damage dealt in those 30 seconds. Without them, the enemy\'s health and shields divided by the build\'s damage a second from direct hits. Either way: the enemy\'s armour, what its faction resists or is weak to, and the build\'s conditions as saved.'),
    el('p', { class: 'dim' }, '"Under ' + ATHENA_GAP_SECONDS + ' seconds up to level N": the highest level, in the mode you set, at which that build still kills that enemy within ' + ATHENA_GAP_SECONDS + ' seconds.'),
    el('p', { class: 'dim' }, 'This week\'s missions: the Sortie and Archon Hunt from the game\'s live info; a mission\'s faction is its place\'s in the game data (an Archon Hunt\'s Narmer troops are measured as that faction), its level the top of the game\'s range for that mission, and a "one kind of weapon only" condition narrows the builds. Other conditions (enemy armour, elemental boosts, energy drain) are named, not counted.'),
    el('p', { class: 'dim' }, 'Netracell and Deep Archimedea modifiers: three are counted (Bolstered Belligerents, Bold Venture, Sealed Armor), each as a plain multiple of the time to kill; the rest are listed in their own words. The weekly briefing above is not changed by them.'),
    el('p', { class: 'dim' }, 'Not here yet: the enemies those two modes really send (the Murmur and the rest are measured as the factions above), and a mission you pick yourself. Warframe configs are scored by role (survival, ability damage and the rest), not against one enemy.')));
  return parts;
}

// Plan 22 rule 2: Athena's table of every build back to its start: sorted by the first faction, no filter.
function athenaClear() {
  athenaState.sort = 0; athenaState.filter = '';
  const main = document.getElementById('main');
  if (main) main.dataset.view = '';
  athenaRedraw();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'athena', page: 'athena', label: 'Athena: the faction the builds are sorted by, and the filter',
  picked: () => athenaState.sort !== 0 || !!athenaState.filter,
  clear: athenaClear,
  pick: async () => { show('athena'); await new Promise(r => setTimeout(r, 300)); athenaState.sort = 1; athenaState.filter = 'a'; const main = document.getElementById('main'); main.dataset.view = ''; athenaRedraw(); }
});
