// Cephalon Metis, Pantheon's assistant: the page side (plan 26 steps 2 and 3, session s50).
// (2026-12-27) It answers in one of two ways. Built-in answers: basic questions by fixed rules (engine/metis-basic.js),
// on for everyone, with no AI, no program to install and nothing kept or sent. And the local AI, once the player set one
// up in Settings: it takes any wording, and the built-in answers stand in when it can't answer. Both read the same lookups.
// The page holds the conversation and runs the lookups (PantheonCephalonTools, over what Pantheon already holds);
// the helper only passes each turn to the local AI program on this PC (/api/cephalon/ask, /api/cephalon/reply).
// Nothing here changes a build, a goal or a setting. Uses main.js (el, api, postJson, account, catalogue, wiki,
// plainDetails), kairos.js (kairosIn), planner-ui.js (plannerWhereFrom), ganesha.js (ganeshaGoals), boosters.js.
'use strict';

const cephalonChat = { about: null, q: '', busy: false, stop: false, step: '', last: null, problem: '', itemsFor: null, items: null, shops: null, shopsAsked: false };
const CEPHALON_ROUNDS = 7;
const CEPHALON_KIND = { Warframe: 'Warframe', Mod: 'Mod', Resource: 'Resource', Primary: 'Weapon', Secondary: 'Weapon', Melee: 'Weapon', 'Arch-gun': 'Weapon', 'Arch-melee': 'Weapon', 'Companion weapon': 'Weapon', Arcane: 'Arcane', Companion: 'Companion', Archwing: 'Archwing', Necramech: 'Necramech' };

// The game's items the lookups can name, once per game data: one row a name (the first of its kind wins).
function cephalonItems() {
  if (cephalonChat.itemsFor === catalogueBuild && cephalonChat.items) return cephalonChat.items;
  const seen = new Set(), out = [];
  // (2026-12-27) DE lists the weaker copies of some mods under the same name (Serration to rank 3 and 5): the full one is told of.
  const lesser = id => /\/(Beginner|Intermediate)\/|\/PvPMods\//i.test(id), full = new Set((catalogue || []).filter(r => r.category === 'Mod' && !lesser(r.id)).map(r => String(r.name).toLowerCase()));
  for (const kindWanted of ['Warframe', 'Weapon', 'Mod', 'Arcane', 'Companion', 'Archwing', 'Necramech', 'Resource']) {
    for (const row of catalogue || []) {
      const kind = CEPHALON_KIND[row.category];
      if (kind !== kindWanted || !row.name) continue;
      const key = String(row.name).toLowerCase();
      if (seen.has(key) || (kind === 'Mod' && lesser(row.id) && full.has(key))) continue;
      seen.add(key); out.push({ name: row.name, kind, entry: row.entry || {} });
    }
  }
  cephalonChat.itemsFor = catalogueBuild; cephalonChat.items = out;
  return out;
}
// The shop table as plain rows (the one that ships with Pantheon), asked for once.
async function cephalonShops() {
  if (cephalonChat.shops || cephalonChat.shopsAsked) return cephalonChat.shops || [];
  cephalonChat.shopsAsked = true;
  try {
    const doc = await (await fetch('/data/wiki/shops.json')).json(), rows = [];
    try { const s = await fetch('/data/shops-seen.json'); if (s.ok && typeof PantheonShops !== 'undefined') PantheonShops.addSeen(doc, await s.json()); } catch (e) { /* without the Tau vendors */ }
    for (const shop of Object.values(doc.shops || {})) for (const w of shop.wares || []) if (w && w.name) rows.push({ shop: shop.name, ware: w.name, cost: w.cost == null ? null : w.cost, currency: w.currency || '', rank: w.rank == null ? null : w.rank, turn: w.rotation || (/event$/i.test(shop.name) ? 'event' : ''), index: w.rotIndex });
    cephalonChat.shops = rows;
  } catch (e) { cephalonChat.shops = []; }
  return cephalonChat.shops;
}
// (s52) A page describes itself: sentences about what is set on it right now, which its text alone may not say.
// cephalonDescribe(page id, () => [sentences]); get_page hands them to the model as "the page says about itself".
const cephalonDescribers = {};
function cephalonDescribe(page, fn) { if (page && typeof fn === 'function') cephalonDescribers[page] = fn; }
cephalonDescribe('hephaestus', () => {
  const out = [], idx = typeof buildForgeIndex === 'function' && gameFiles ? buildForgeIndex() : null;
  if (idx && typeof forge !== 'undefined' && forge.weaponId) { const w = idx.byId.get(forge.weaponId); if (w) out.push('The weapon on the bench is ' + w.name + (forge.name ? ', in the build "' + forge.name + '"' : '') + ', with ' + forge.mods.filter(Boolean).length + ' of 8 mod slots filled.'); }
  if (typeof frameForge !== 'undefined' && frameForge.frameId && typeof frameForgeFrame === 'function') { const f = frameForgeFrame(); if (f) out.push('The Warframe on the bench is ' + f.name + (frameForge.name ? ', in the build "' + frameForge.name + '"' : '') + ', with ' + frameForge.mods.filter(Boolean).length + ' of 8 mod slots filled.'); }
  if (typeof forgeLoadout !== 'undefined' && forgeLoadout && forgeLoadout.lo && forgeLoadout.lo.name) out.push('The loadout shown is "' + forgeLoadout.lo.name + '".');
  return out;
});
cephalonDescribe('ganesha', () => { const g = (typeof ganeshaGoals !== 'undefined' && ganeshaGoals) || []; return ['Ganesha lists your goals: ' + g.filter(x => !x.done).length + ' open, ' + g.filter(x => x.done).length + ' finished. The "get_goal_needs" lookup says what each still needs.']; });
cephalonDescribe('seshat', () => ['Seshat shows what your goals cost, what is set aside for them, what you earned and spent, and what your spare Prime parts would sell for. Trade prices are only on this page: no lookup holds them.']);
// (s57) Every other page too: what it is for, what is set on it now, and which lookup holds its facts.
cephalonDescribe('athena', () => {
  if (typeof athenaState === 'undefined') return [];
  const s = athenaState, out = ['Athena measures how many seconds each of your builds takes to kill one enemy of each faction, at level ' + s.level + (s.steelPath ? ' on the Steel Path' : '') + (s.eximus ? ', each enemy as its Eximus with Overguard' : '') + (s.status ? ', status effects counted' : ', direct hits only') + '. Under ' + ATHENA_GAP_SECONDS + ' seconds is good enough; slower than that for every build is a gap.'];
  const t = typeof athenaTargets === 'function' ? athenaTargets() : [], rows = s.rows || [];
  if (t.length && rows.length) {
    const best = t.map((x, i) => { const b = rows.filter(r => r.times[i] != null).sort((p, q) => p.times[i] - q.times[i])[0]; return x.name + ': ' + (b ? b.label + ', ' + athenaTime(b.times[i]) : 'no build'); });
    out.push('Your fastest build against each: ' + best.join('; ') + '.');
  }
  return out;
});
cephalonDescribe('thoth', () => (typeof thothState === 'undefined' ? [] : ['Thoth checks each of your builds for faults (wasted slots, mods that do nothing, a better mod you own) and grades them against a ' + thothState.target + '.']));
cephalonDescribe('omoikane', () => ['Omoikane gives counsel on what to do next and why, and holds the weapon and Warframe planners that suggest builds. Its advice is worked out from your account and goals: "get_goal_needs" and "get_account" hold the facts behind it.']);
cephalonDescribe('kairos', () => ['Kairos shows what is on in the game now: resets, the Sortie, the Archon Hunt, fissures, Baro Ki\'Teer, events and the open-world cycles. The "get_world" lookup holds the same facts. Its tabs also show the game\'s Nightwave, Dark Refractory, Archimedea and Helminth screens; "get_helminth" holds the Helminth\'s facts (what was fed, the infusions, the Archon Shards).']);
cephalonDescribe('ebisu', () => ['Ebisu lists the shops and syndicates, what each sells, the standing you have with each and what you can trade in for standing. The "get_item" lookup says which shops sell an item and whether your rank there is high enough; "get_account" holds your standing.']);
cephalonDescribe('huginn', () => (typeof huginnFilter === 'undefined' ? [] : ['Huginn lists the game\'s news and update notes, each checked against the game files where it can be.' + (huginnFilter.q ? ' It is filtered to "' + huginnFilter.q + '".' : '') + ' No lookup holds the news: only the page text.']));
cephalonDescribe('muninn', () => [account ? 'Muninn shows what your account owns, read from AlecaFrame. The "get_account" and "do_i_own" lookups hold the same facts.' : 'Muninn is where an account is loaded; none is loaded now, so no lookup knows what you own.']);
cephalonDescribe('lugh', () => ['Lugh shows Mastery Rank progress: what you have mastered, what is left, and your quests, star chart and syndicate ranks. "get_account" holds your Mastery Rank and syndicate ranks.']);
cephalonDescribe('lachesis', () => ['Lachesis lists your recent missions and what each gave you. No lookup holds them: only the page text.']);
cephalonDescribe('janus', () => ['Janus shows your week, month, year and all time, and (on its Changes tab, once the Norns page) what changed in your account between one reading and the next. No lookup holds it: only the page text.']);
cephalonDescribe('mimir', () => {
  const o = typeof mimirState !== 'undefined' && mimirState.open, name = o && (o.name || o.title);
  return ['Mímir looks up any item in the game data: stats, drops, the enemies and abilities.' + (name ? ' The item open now is ' + name + '; "get_item" and "get_drops" hold its facts.' : (typeof mimirState !== 'undefined' && mimirState.query ? ' The search box holds "' + mimirState.query + '".' : ''))];
});
cephalonDescribe('hermes', () => ['Hermes lists where Pantheon\'s data comes from (DE\'s game data, the WARFRAME Wiki, AlecaFrame) and how old each part is.']);
cephalonDescribe('settings', () => ['Settings holds the themes, the switches, updates and the local AI\'s own set-up.']);
cephalonDescribe('home', () => ['The home page shows today at a glance: what is done, what is next, your account in short and the last mission.']);
// The page the player is on, for the get_page lookup: its name and job, the open sub-tab, what is picked in its
// boxes, and the start of the text it shows (the panel's own text left out).
function cephalonPage() {
  const main = document.getElementById('main'), titled = (typeof DAILY !== 'undefined' ? DAILY.concat(MORE) : []).find(m => m.id === current);
  const tab = main ? main.querySelector('.subtab[aria-selected="true"]') : null, picked = [];
  if (main) for (const c of main.querySelectorAll('select, input[type="search"], input[type="number"]')) {
    if (picked.length >= 8) break;
    const label = c.getAttribute('aria-label') || '', value = c.tagName === 'SELECT' ? (c.selectedOptions[0] ? c.selectedOptions[0].textContent : '') : c.value;
    if (label && value && c.value !== '' && !/\u2026$/.test(value)) picked.push({ what: label.slice(0, 60), value: String(value).slice(0, 80) });
  }
  return { name: current === 'home' ? 'Home' : current === 'settings' ? 'Settings' : titled ? titled.name : current, job: titled && titled.job ? titled.job : '',
    says: (() => { try { return cephalonDescribers[current] ? (cephalonDescribers[current]() || []).slice(0, 8) : []; } catch (e) { return []; } })(),
    tab: tab ? tab.textContent.replace(/\s*\(?\d+\)?\s*$/, '').trim() : '', picked, item: cephalonPageItem(),
    // (Plan 56) The context card of the window in front (app/js/page-context.js), cleaned.
    card: typeof pageContextNow === 'function' ? pageContextNow() : null, text: main ? String(main.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1500) : '' };
}
// (s57) The Warframe or weapon open on the page ('' when none): what "this Warframe" means to get_gear.
function cephalonPageItem() {
  try {
    if (current === 'hephaestus') {
      const tab = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('hephaestus') : '';
      if (tab === 'frame' && typeof frameForge !== 'undefined' && frameForge.frameId) { const f = frameForgeFrame(); return f ? f.name : ''; }
      if (tab === 'build' && typeof forge !== 'undefined' && forge.weaponId && typeof buildForgeIndex === 'function') { const w = buildForgeIndex().byId.get(forge.weaponId); return w ? w.name : ''; }
    }
  } catch (e) { /* none */ }
  return '';
}
// (s52) The saved weapon and Warframe builds, as names: [{ item, name, from, mods: [mod names] }].
async function cephalonBuilds() {
  const out = [];
  try {
    if (typeof buildForgeIndex !== 'function' || !gameFiles) return out;
    if (typeof forgeBuilds !== 'undefined' && forgeBuilds === null && typeof loadForgeBuilds === 'function') await loadForgeBuilds();
    if (typeof frameBuilds !== 'undefined' && frameBuilds === null && typeof loadFrameBuilds === 'function') await loadFrameBuilds();
    const idx = buildForgeIndex(), frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
    const names = b => (b.mods || []).concat([b.exilus, b.aura, b.stance]).filter(s => s && s.id).map(s => (idx.modById.get(s.id) || idx.auraById.get(s.id) || idx.stanceById.get(s.id) || {}).name || (/\/Randomized\//.test(s.id) ? 'a Riven' : '')).filter(Boolean);
    for (const b of (typeof forgeBuilds !== 'undefined' && forgeBuilds) || []) { const w = idx.byId.get(b.weapon); if (w) out.push({ item: w.name, name: b.name || 'Build', from: 'saved', mods: names(b) }); }
    for (const b of (typeof frameBuilds !== 'undefined' && frameBuilds) || []) { const f = frames.find(x => x.id === b.frame); if (f) out.push({ item: f.name, name: b.name || 'Build', from: 'saved', mods: names(b) }); }
    // (s57) The configs on your own Warframes and weapons in the game (A, B, C), read from the account.
    const typed = s => (s && s.type ? Object.assign({ id: s.type }, s) : null);
    for (const a of (account && account.arsenal) || []) for (const c of a.builds || []) {
      const mods = names({ mods: (c.mods || []).map(typed), exilus: typed(c.exilus), aura: typed(c.aura), stance: typed(c.stance) });
      if (mods.length) out.push({ item: a.name, name: c.name || 'config ' + 'ABCDEFGH'.charAt(Number(c.config) || 0), from: 'game', mods });
    }
  } catch (e) { /* no builds to tell of */ }
  return out;
}
// (BH3-012) Cephalon plans once per question: it waits until Ganesha's shop list and wiki lines are read, so a goal
// is not called "no known way" only because they were still being read.
async function cephalonGoalNeedsRead() {
  if (typeof ganeshaTablesRead === 'function') { try { await ganeshaTablesRead(); } catch (e) { /* planned with what is there */ } }
  return cephalonGoalNeeds();
}
// (s52) What each open goal still needs, from the same plan Ganesha and Seshat show.
function cephalonGoalNeeds() {
  try {
    if (!account || !gameFiles || !gameFiles.ExportRecipes || typeof ganeshaGoals === 'undefined' || !ganeshaGoals || typeof PantheonSeshat === 'undefined') return [];
    const active = ganeshaGoals.filter(g => !g.done), index = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []);
    const gathered = id => { const row = catalogueById && catalogueById.get(id); return !!(row && row.category === 'Resource' && dropIndex && PantheonDrops.sourcesFor(dropIndex, row.name).length); };
    const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
    // ("Offer marked, fill later") A goal with no known recipe or shop says so, with nothing listed as missing. Ganesha's
    // helpers (ganesha.js, loaded before this file) need its recipe index and shop list: read here if no page has yet.
    const helps = typeof ganeshaUnknownGoal === 'function';
    if (helps && ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = index; ganeshaIndexFor = catalogueBuild; }
    const plan = PantheonGoals.plan(active, index, account, { gathered, masteryOf, bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined,
      blueprintPrice: typeof ganeshaBlueprintPrice === 'function' ? ganeshaBlueprintPrice : undefined }), costs = PantheonSeshat.costs(plan);
    if (helps && ganeshaVendors === null && typeof loadGaneshaVendors === 'function') loadGaneshaVendors();
    if (helps && typeof ganeshaAcqFile !== 'undefined' && ganeshaAcqFile === null && typeof loadGaneshaAcquisition === 'function') loadGaneshaAcquisition();
    return costs.rows.map((r, i) => {
      const g = (plan.goals || [])[i], missing = new Map();
      if (helps && ganeshaUnknownGoal(g)) return { goal: ganeshaName(r.goal.item) + (r.goal.count > 1 ? ' x' + r.goal.count : ''), state: (typeof ganeshaHowTo === 'function' && ganeshaHowTo(r.goal.item) ? (ganeshaHowTo(r.goal.item).gone ? 'can no longer be got (only Founders had it)' : 'got another way: ' + ganeshaHowTo(r.goal.item).text) : 'no known way to get it yet') + ', so Pantheon cannot say what it takes', creditsShort: 0, missing: [], unknown: true };
      // ("Read the wiki lines too") Gear the Market sells built is bought with credits, not missing.
      const walk = n => { if (!n || n.market) return; if (n.missing > 0 && !(n.children || []).length) missing.set(n.id, (missing.get(n.id) || 0) + n.missing); for (const c of n.children || []) walk(c); };
      walk(g && g.tree);
      return { goal: ganeshaName(r.goal.item) + (r.goal.count > 1 ? ' x' + r.goal.count : ''), state: g && g.tree && g.tree.market ? 'bought built from the Market for ' + ganeshaNumber(g.tree.market.credits) + ' credits' + (r.creditsShort ? '' : ', which you hold') : r.state, creditsShort: r.creditsShort || 0, missing: [...missing].map(([id, count]) => ({ name: ganeshaName(id), count })).sort((a, b) => b.count - a.count) };
    });
  } catch (e) { return []; }
}
// ---------- (2026-12-27) What the built-in answers read besides the lookups' own context ----------
const cephalonRowMemo = { for: null, by: null };
// The catalogue's rows by name, made once per game data: the thing itself before its blueprint or a skin of that name.
function cephalonRowByName(name) {
  if (cephalonRowMemo.for !== catalogue) {
    const by = new Map(), rank = r => (CEPHALON_KIND[r.category] ? 0 : /^(Relic|Blueprint)$/.test(r.category) ? 1 : 2);
    for (const r of catalogue || []) { const k = PantheonCodex.nameKey(r.name), was = by.get(k); if (!was || rank(r) < rank(was)) by.set(k, r); }
    cephalonRowMemo.for = catalogue; cephalonRowMemo.by = by;
  }
  const hit = cephalonRowMemo.by.get(PantheonCodex.nameKey(name));
  if (hit || !/ blueprint$/i.test(String(name))) return hit || null;
  // A blueprint the list doesn't name: the recipe of the thing it makes.
  const of = cephalonRowMemo.by.get(PantheonCodex.nameKey(String(name).replace(/ blueprint$/i, ''))), index = of && cephalonRecipes(), rec = index && (index.byResult.get(PantheonGoals.plainId(of.id)) || [])[0];
  return rec ? { id: rec.uniqueName, name: String(name), category: 'Blueprint' } : null;
}
// The recipe index of the loaded game data, shared with Ganesha.
function cephalonRecipes() {
  if (!gameFiles || !gameFiles.ExportRecipes) return null;
  if (ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
  return ganeshaIndex;
}
// The tables behind the questions about enemies, places and quests (engine/metis-places.js), each made once per data.
const cephalonPlaceMemo = { drops: null, given: null, foesFor: null, foes: null, nodesFor: null, nodes: null };
// What each enemy and mission gives: the drop tables' lines the other way round (relics, bounties and shops left out).
function cephalonGiven() {
  const index = typeof dropIndex !== 'undefined' ? dropIndex : null, K = PantheonMetisBasic.key;
  if (!index) return new Map();
  if (cephalonPlaceMemo.drops !== index) {
    const out = new Map();
    for (const e of index.values()) for (const s of e.sources) {
      if (s.kind !== 'Enemy' && s.kind !== 'Mission') continue;
      const name = s.kind === 'Mission' ? String(s.where).split(', ')[0].replace(/ \((Extra|Caches)\)$/, '') : String(s.where), k = K(name);
      if (!out.has(k)) out.set(k, { name, kind: s.kind, where: s.where, rows: [] });
      // An enemy and a mission of one name are kept apart by who came first; none is known.
      if (out.get(k).kind === s.kind) out.get(k).rows.push({ item: (s.amount > 1 ? s.amount.toLocaleString(PantheonFormat.locale()) + ' ' : '') + e.name, chance: s.chance, rotation: s.rotation || '' });
    }
    cephalonPlaceMemo.drops = index; cephalonPlaceMemo.given = out;
  }
  return cephalonPlaceMemo.given;
}
function cephalonFoes() {
  const all = (wiki && wiki.enemies) || null;
  if (!all) return [];
  if (cephalonPlaceMemo.foesFor !== all) {
    cephalonPlaceMemo.foesFor = all;
    cephalonPlaceMemo.foes = Object.keys(all).map(name => {
      const g = all[name].General || {}, t = all[name].Stats || {}, list = v => (Array.isArray(v) ? v.map(String) : []);
      return { name, faction: PantheonDrops.enemyFaction(all[name]).display.replace(/^Unknown$/, ''), type: String(g.Type || ''), planets: list(g.Planets), missions: list(g.Missions), health: Number(t.Health) || 0, shield: Number(t.Shield) || 0, armor: Number(t.Armor) || 0 };
    });
  }
  return cephalonPlaceMemo.foes;
}
function cephalonNodes() {
  const all = (gameFiles && gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || null;
  if (!all) return [];
  if (cephalonPlaceMemo.nodesFor !== all) {
    cephalonPlaceMemo.nodesFor = all;
    cephalonPlaceMemo.nodes = all.filter(r => r && r.name && r.systemName).map(r => ({ name: r.name, planet: r.systemName, mission: worldTabsMission(r.uniqueName), faction: worldTabsFaction(r.uniqueName), low: Number(r.minEnemyLevel) || 0, high: Number(r.maxEnemyLevel) || 0 }));
  }
  return cephalonPlaceMemo.nodes;
}
async function cephalonBasicContext(page) {
  const ctx = await cephalonContext(page), index = cephalonRecipes(), now = Date.now();
  // The Market's and the dojo's tables: read here when no page has yet, so the first answer is a whole one.
  try { await Promise.all([ganeshaMarket === null ? loadGaneshaMarket() : null, ganeshaResearch === null ? loadGaneshaResearch() : null, ganeshaGameShops === null ? loadGaneshaGameShops() : null]); } catch (e) { /* told without them */ }
  let stock = null;
  const counts = () => { if (!stock) stock = PantheonGoals.stockOf(account, index).counts; return stock; };
  const num = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  const world = typeof boosterState !== 'undefined' && boosterState ? boosterState.world : null, trader = world && world.trader;
  let tabs = null, teshin = null;
  // Wares that come and go (turn): only what Baro has now and Teshin's offer of this week are for sale now.
  const baroNow = new Set(trader && Number(trader.from) <= now && Number(trader.to) > now ? (trader.items || []).map(i => PantheonCodex.nameKey(kairosItemName(i))) : []);
  const week = PantheonShops.steelIndex(now), offer = ctx.shops.find(w => w.turn === 'steelpath' && Number(w.index) === week);
  if (offer) teshin = { name: offer.ware, cost: offer.cost, currency: offer.currency };
  ctx.shops = ctx.shops.map(w => (!w.turn ? w : Object.assign({}, w, { now: w.turn === 'baro' ? baroNow.has(PantheonCodex.nameKey(w.ware)) : w.turn === 'steelpath' ? w === offer : null })));
  return Object.assign(ctx, {
    rivens: account && Array.isArray(account.rivens) ? { names: account.rivens.map(r => r.name || r.weapon || 'Riven'), veiled: (account.veiledRivens || []).reduce((n, v) => n + (Number(v && v.count) || 1), 0) } : null,
    damageTypes: wiki && wiki.damage && wiki.damage.Types, teshin,
    enemyFaction: name => {
      const want = PantheonCodex.nameKey(name), hit = Object.keys((wiki && wiki.enemies) || {}).find(n => PantheonCodex.nameKey(n) === want);
      return hit ? { name: hit, faction: PantheonDrops.enemyFaction(wiki.enemies[hit]).damageClass } : null;
    },
    missionTypes: () => [...new Set(PantheonVocab.list('missionType').map(x => x.name).filter(Boolean))],
    // The Nightwave acts now; without an account nothing is said to be done.
    acts: () => {
      const mine = account && account.nightwave, a = world && (mine ? kairosNightwave(world, now) : PantheonKairos.nightwaveActs(world, { history: [], progress: {} }, now, kairosActInfo, null));
      return a ? { daily: a.daily, weekly: a.weekly, known: !!mine } : null;
    },
    given: cephalonGiven, foes: cephalonFoes, nodes: cephalonNodes,
    quests: () => { const T = guidedTableNow(); return T ? T.quests : {}; },
    unlocks: () => { const T = guidedTableNow(); return T ? PantheonUnlocks.evaluate(T, PantheonUnlocks.facts(account), guidedAnswers()) : null; },
    planetResources: () => (wiki && wiki.unlocks && wiki.unlocks.regionResources) || {},
    // A Prime part or a relic the list doesn't name is judged by the same rule, by its name.
    tradable: name => {
      const r = cephalonRowByName(name), relic = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard) \S+ Relic$/i.test(name);
      return r ? helpTradable(r.id, r.name) : relic ? helpTradable('/Projections/', name) : / Prime .+/.test(name) ? helpTradable('', name) : null;
    },
    countOf: name => { const r = cephalonRowByName(name); return account && r ? counts().get(PantheonGoals.plainId(r.id)) || 0 : null; },
    waysFor: name => {
      const r = cephalonRowByName(name), lines = [];
      if (!r || !index) return null;
      // A Lich's, a Sister's or a Coda's weapon is won, whatever recipe the game data lists for it.
      const won = /^(Kuva|Tenet|Coda) /.test(r.name) ? ctx.whereFrom(r.name) : '';
      if (won) return { lines: [won.replace(/ Needs Mastery Rank \d+\.$/, '')], made: false };
      const ways = ganeshaWays(r.id), made = ways.some(w => w.kind === 'build') && !ganeshaGathered(r.id), m = ganeshaMarket ? ganeshaMarket[r.name] : null;
      if (made) {
        const lab = ganeshaResearch ? PantheonGoals.researchText(ganeshaResearch, r.name, m ? m.bp : 0) : '';
        lines.push(lab || (m && m.bp ? 'It is built in the Foundry; its blueprint is in the Market for ' + num(m.bp) + ' credits' : 'It is built in the Foundry'));
      }
      for (const w of ways) {
        // (The shops the lookup itself lists are told by it.)
        const t = w.kind === 'buy' ? 'The Market sells it built for ' + num(w.each) + ' credits' : w.kind === 'how' ? w.text : w.kind === 'trade' ? '' : PantheonGoals.wayText(w, ganeshaName, ganeshaShopNames());
        if (t && !lines.includes(t)) lines.push(t);
      }
      return { lines, made };
    },
    recipeFor: name => {
      const r = cephalonRowByName(name), x = r && index && (index.byResult.get(PantheonGoals.plainId(r.id)) || [])[0];
      if (!x) return null;
      return { credits: Number(x.buildPrice) || 0, seconds: Number(x.buildTime) || 0, makes: Number(x.num) || 1,
        parts: (x.ingredients || []).map(i => ({ name: ganeshaName(i.ItemType), count: Number(i.ItemCount) || 1, have: account ? counts().get(PantheonGoals.plainId(i.ItemType)) || 0 : null })) };
    },
    relic: name => {
      const want = PantheonCodex.nameKey(String(name).replace(/ relic$/i, '')), r = (catalogue || []).find(x => x.entry && Array.isArray(x.entry.relicRewards) && x.entry.relicRewards.length && PantheonCodex.nameKey(String(x.name).replace(/ (Relic|Intact|Exceptional|Flawless|Radiant)\b/gi, '')) === want);
      if (!r) return null;
      return { name: String(r.name).replace(/ (Intact|Exceptional|Flawless|Radiant)$/i, ''), rewards: PantheonRelics.rewards(r, 'Intact', { row: id => catalogueById.get(id) || catalogueById.get(PantheonGoals.plainId(id)) }).map(x => ({ name: /\s/.test(x.name) ? x.name : ganeshaName(PantheonGoals.plainId(x.id)).replace(/ \(guessed\)$/, ''), rarity: x.rarity.toLowerCase() })) };
    },
    worldRows: id => {
      if (!tabs) tabs = typeof worldTabsList === 'function' ? worldTabsList() : [];
      const t = tabs.find(x => x.id === id);
      return t ? t.rows.filter(r => !(r.from > now) && !(r.to > 0 && r.to <= now)).map(r => ({ text: r.text, detail: r.detail || '', group: r.group || '', hard: !!r.hard, left: r.to > now ? PantheonKairos.span(r.to - now) : '' })) : [];
    },
    baro: trader && Number(trader.to) > now ? { here: Number(trader.from) <= now, items: (trader.items || []).map(i => ({ name: kairosItemName(i) })) } : null
  });
}
// ---------- (s57) The player's own gear, what each part of a build adds, the Helminth and the Foundry ----------
const cephalonTypeName = t => { const r = t && typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(t) : null; return r && r.name ? r.name : /\/Randomized\//.test(String(t || '')) ? 'a Riven mod' : ''; };
// Your copy of an item by its name (the highest ranked when you have several), or null.
function cephalonOwnedItem(name) {
  const want = String(name || '').toLowerCase().trim();
  const mine = ((account && account.arsenal) || []).filter(a => String(a.name || '').toLowerCase() === want || String(a.customName || '').toLowerCase() === want);
  return mine.sort((a, b) => (b.rank || 0) - (a.rank || 0) || (b.builds || []).length - (a.builds || []).length)[0] || null;
}
// Which config of your item the loadout you have on uses (its number), or null when that loadout does not carry it.
function cephalonConfigInUse(item) {
  const id = String((item && item.id) || '').toLowerCase(), p = ((account && account.presets) || []).find(x => x.active);
  if (!id || !p) return null;
  for (const set of [p, p.more || {}]) for (const [k, v] of Object.entries(set.items || {})) if (String(v).toLowerCase() === id) return set.configs && set.configs[k] != null ? set.configs[k] : 0;
  return null;
}
const cephalonLetter = c => 'ABCDEFGH'.charAt(Number(c) || 0);
function cephalonGear(name) {
  const a = cephalonOwnedItem(name);
  if (!a) return null;
  // The Warframe's own ability an infused one stands in for (the game data's list, in slot order).
  const ownAbility = n => { const r = catalogueById && catalogueById.get(a.type), list = (r && r.entry && r.entry.abilities) || []; return (list[n - 1] && list[n - 1].abilityName) || ''; };
  const use = cephalonConfigInUse(a), slot = s => (s && s.type ? { name: cephalonTypeName(s.type) || 'an unknown mod', rank: s.rank != null ? Number(s.rank) : null } : null);
  const configs = (a.builds || []).map(c => ({ label: 'Config ' + cephalonLetter(c.config) + (c.name ? ' ("' + c.name + '")' : ''), inUse: use != null && use === c.config,
    mods: (c.mods || []).map(slot).filter(Boolean), aura: slot(c.aura), exilus: slot(c.exilus), stance: slot(c.stance),
    arcanes: (c.arcanes || []).map(x => cephalonTypeName(x && x.type)).filter(Boolean), helminth: c.helminth && c.helminth.ability ? { ability: c.helminth.ability, slot: Number(c.helminth.slot) || 1, replaces: ownAbility(Number(c.helminth.slot) || 1) } : null }))
    .filter(c => c.mods.length || c.aura || c.exilus || c.stance || c.arcanes.length || c.helminth);
  const inv = a.invigoration, active = inv && typeof PantheonAccount !== 'undefined' && PantheonAccount.invigorationActive(inv, Date.now()) ? [inv.offensive, inv.utility].filter(Boolean).map(x => x.name) : [];
  return { name: a.name, kind: a.group === 'Warframes' ? 'Warframe' : a.group, rank: a.rank, forma: a.forma || 0, shards: (a.shards || []).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged })),
    invigoration: active.join(' and '), configs };
}
// A Warframe's numbers with these parts: { health, shield, armor, energy, strength, duration, efficiency, range }
// (the last four as percentages). parts: { mods: [{ type, rank }], arcanes: [{ type, rank }], shards }.
function cephalonFrameNumbers(frameType, parts) {
  const row = catalogueById && catalogueById.get(frameType);
  if (!row || typeof PantheonFrameStats === 'undefined' || typeof PantheonAbilities === 'undefined') return null;
  const entry = t => { const r = t && catalogueById.get(t); return r ? r.entry : null; };
  const mods = (parts.mods || []).filter(Boolean).map(x => ({ mod: entry(x.type), rank: x.rank })).filter(x => x.mod);
  const arcanes = (parts.arcanes || []).filter(Boolean).map(x => ({ arcane: entry(x.type), rank: x.rank })).filter(x => x.arcane);
  const fr = PantheonFrameStats.build(PantheonFrameStats.forRow(row), { mods, arcanes, shards: parts.shards || [], invigorations: [] });
  const ab = PantheonAbilities.buildStats({ mods, arcanes, shards: parts.shards || [], invigorations: [], use: {}, statusCount: 0 });
  const p = v => Math.round((Number(v) || 0) * 1000) / 10;
  // (s57) Bonuses for one ability only (Precision Intensify: +90% Ability Strength for the 4th), as "slot4.strength".
  const one = {};
  for (const [key, extra] of Object.entries(ab.byKey || {})) for (const [stat, v] of Object.entries(extra || {})) one['slot' + key + '.' + stat] = p(v);
  return Object.assign({ health: Number(fr.stats.health) || 0, shield: Number(fr.stats.shield) || 0, armor: Number(fr.stats.armor) || 0, energy: Number(fr.stats.energy) || 0,
    strength: p(ab.stats.strength), duration: p(ab.stats.duration), efficiency: p(ab.stats.efficiency), range: p(ab.stats.range) }, one);
}
const CEPHALON_STAT_WORDS = { strength: 'Ability Strength', duration: 'Ability Duration', range: 'Ability Range', efficiency: 'Ability Efficiency' };
// The Warframe's ability in a slot (1-4), with an infused one in its place.
function cephalonSlotAbility(frameType, slot, helminth) {
  if (helminth && helminth.ability && Number(helminth.slot) === slot) return helminth.ability;
  const r = catalogueById && catalogueById.get(frameType), list = (r && r.entry && r.entry.abilities) || [];
  return (list[slot - 1] && list[slot - 1].abilityName) || 'its ' + ['first', 'second', 'third', 'fourth'][slot - 1] + ' ability';
}
const CEPHALON_FRAME_STATS = [['health', 'health', ''], ['shield', 'shields', ''], ['armor', 'armor', ''], ['energy', 'energy', ''], ['strength', 'Ability Strength', '%'], ['duration', 'Ability Duration', '%'], ['efficiency', 'Ability Efficiency', '%'], ['range', 'Ability Range', '%']];
// Each part taken out in turn: [{ name, adds: [text], size }] most first, and the names that change nothing.
function cephalonEachOut(parts, numbersOf, describe) {
  const all = numbersOf(null), rows = [], nothing = [];
  if (!all) return null;
  parts.forEach((p, i) => {
    const without = numbersOf(i);
    if (!without) return;
    const d = describe(all, without);
    if (d.adds.length) rows.push({ name: p.name, adds: d.adds, size: d.size }); else nothing.push(p.name);
  });
  rows.sort((a, b) => b.size - a.size);
  return { all, rows: rows.map(r => ({ name: r.name, adds: r.adds })), nothing };
}
function cephalonFrameValues(item, frameType, parts, where) {
  const list = [].concat(parts.mods.map(x => ({ x, kind: 'mods' })), parts.arcanes.map(x => ({ x, kind: 'arcanes' })), parts.shards.map(x => ({ x, kind: 'shards' })))
    .filter(p => p.x).map(p => Object.assign(p, { name: p.kind === 'shards' ? (p.x.tauforged ? 'Tauforged ' : '') + p.x.colour + ' shard (' + p.x.stat + ')' : cephalonTypeName(p.x.type) || 'an unknown mod' }));
  const out = cephalonEachOut(list, skip => cephalonFrameNumbers(frameType, { mods: parts.mods.filter(x => skip == null || list[skip].x !== x), arcanes: parts.arcanes.filter(x => skip == null || list[skip].x !== x), shards: parts.shards.filter(x => skip == null || list[skip].x !== x) }),
    (all, without) => {
      const adds = [], n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
      let size = 0;
      for (const [k, label, unit] of CEPHALON_FRAME_STATS) {
        const d = all[k] - without[k];
        if (Math.abs(d) < (unit ? 0.05 : 0.5)) continue;
        adds.push((d > 0 ? '+' : '') + (unit ? Math.round(d * 10) / 10 + '% ' : n(d) + ' ') + label);
        size += unit ? Math.abs(d) / 100 : Math.abs(d) / Math.max(1, without[k]);
      }
      // (s57) A bonus for one ability only (Precision Intensify): named with that ability, and weighed as a quarter
      // of the kit when ranking.
      for (const k of new Set(Object.keys(all).concat(Object.keys(without)).filter(x => /^slot\d\./.test(x)))) {
        const d = (all[k] || 0) - (without[k] || 0);
        if (Math.abs(d) < 0.05) continue;
        const [slot, stat] = k.slice(4).split('.');
        adds.push((d > 0 ? '+' : '') + Math.round(d * 10) / 10 + '% ' + (CEPHALON_STAT_WORDS[stat] || stat) + ' for ' + cephalonSlotAbility(frameType, Number(slot), parts.helminth) + ' only');
        size += Math.abs(d) / 400;
      }
      return { adds, size };
    });
  if (!out) return { problem: 'Pantheon could not work out the numbers for ' + item + '.' };
  const a = out.all, n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  return { item, kind: 'Warframe', where, rows: out.rows, nothing: out.nothing,
    measure: 'with everything on, ' + n(a.health) + ' health, ' + n(a.shield) + ' shields, ' + n(a.armor) + ' armor, ' + n(a.energy) + ' energy, ' + a.strength + '% Ability Strength, ' + a.duration + '% Duration, ' + a.efficiency + '% Efficiency and ' + a.range + '% Range. Effects that are not numbers (such as an augment\'s or a set\'s) are not measured here.' };
}
function cephalonWeaponValues(item, idx, w, saved, where) {
  if (typeof forgeEngineBuild !== 'function' || typeof PantheonWeapon === 'undefined') return { problem: 'Pantheon\'s weapon calculations are not loaded.' };
  const { build } = forgeEngineBuild(idx, w, saved);
  const dps = b => { try { const r = PantheonWeapon.computeWeapon(PantheonWeapon.arsenalBuild(b)); return Number(r.burstDps) || 0; } catch (e) { return null; } };
  const list = [];
  (build.mods || []).forEach((x, i) => { if (x && x.mod) list.push({ name: x.mod.name || 'a Riven mod', without: () => Object.assign({}, build, { mods: build.mods.map((y, j) => (j === i ? null : y)) }) }); });
  for (const k of ['exilus', 'arcane']) if (build[k] && build[k].mod) list.push({ name: build[k].mod.name, without: () => Object.assign({}, build, { [k]: null }) });
  const out = cephalonEachOut(list, skip => dps(skip == null ? build : list[skip].without()), (all, without) => {
    const d = all - without, share = all > 0 ? d / all : 0;
    return Math.abs(share) < 0.0005 ? { adds: [], size: 0 } : { adds: [(d > 0 ? '+' : '') + Math.round(share * 1000) / 10 + '% of the damage per second (' + (d > 0 ? '+' : '') + Math.round(d).toLocaleString(PantheonFormat.locale()) + ')'], size: Math.abs(share) };
  });
  if (!out) return { problem: 'Pantheon could not work out the numbers for ' + item + '.' };
  const riven = (saved.mods || []).some(s => s && /\/Randomized\//.test(s.id || '')) && !saved.riven;
  return { item, kind: 'Weapon', where, rows: out.rows, nothing: out.nothing,
    measure: 'about ' + Math.round(out.all).toLocaleString(PantheonFormat.locale()) + ' damage per second with direct hits, nothing triggered (as the Arsenal counts it: no stacks, no status damage over time, no enemy armor).' + (riven ? ' Its Riven mod is not measured: its stats are not in your account copy.' : '') };
}
// What each part of a build adds. name '' = the build open on the Hephaestus page.
function cephalonModValues(name) {
  if (typeof buildForgeIndex !== 'function' || !gameFiles) return { problem: 'Pantheon\'s game data is not loaded.' };
  const idx = buildForgeIndex(), ref = s => (s && (s.id || s.type) ? { type: s.id || s.type, rank: Number(s.rank) || 0 } : null);
  if (!name) {
    const tab = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('hephaestus') : '';
    if (current === 'hephaestus' && tab === 'frame' && typeof frameForge !== 'undefined' && frameForge.frameId) {
      const f = frameForgeFrame(); if (!f) return null;
      return cephalonFrameValues(f.name, f.id, { mods: frameForge.mods.concat([frameForge.aura, frameForge.aurab, frameForge.exilus]).map(ref), arcanes: frameForge.arcanes.map(ref), shards: frameForge.shards.filter(Boolean), helminth: frameForge.helminth }, 'the Warframe build open on the Hephaestus page (' + f.name + (frameForge.name ? ', "' + frameForge.name + '"' : '') + ')');
    }
    if (current === 'hephaestus' && tab === 'build' && typeof forge !== 'undefined' && forge.weaponId) {
      const w = idx.byId.get(forge.weaponId); if (!w) return null;
      return cephalonWeaponValues(w.name, idx, w, forge, 'the weapon build open on the Hephaestus page (' + w.name + (forge.name ? ', "' + forge.name + '"' : '') + ')');
    }
    return null;
  }
  const a = cephalonOwnedItem(name);
  if (!a) return { problem: 'You do not own ' + name + ', so there is no build of yours to measure. Open a build of it on the Hephaestus page and ask again without a name.' };
  const use = cephalonConfigInUse(a), builds = a.builds || [], c = builds.find(b => use != null && b.config === use) || builds.find(b => (b.mods || []).some(Boolean)) || null;
  if (!c) return { problem: 'Your ' + a.name + ' has no mods fitted in any config.' };
  const where = 'config ' + cephalonLetter(c.config) + ' on your ' + a.name + (use != null && use === c.config ? ' (the one the loadout you have on uses)' : '');
  if (a.group === 'Warframes') return cephalonFrameValues(a.name, a.type, { mods: (c.mods || []).concat([c.aura, c.exilus]).map(ref), arcanes: (c.arcanes || []).map(ref), shards: a.shards || [], helminth: c.helminth }, where);
  const w = idx.byId.get(a.type);
  if (!w) return { problem: 'Pantheon measures Warframes and weapons; ' + a.name + ' is neither in its game data.' };
  const r2 = s => (s && s.type ? { id: s.type, rank: Number(s.rank) || 0 } : null);
  return cephalonWeaponValues(a.name, idx, w, { mods: (c.mods || []).map(r2), exilus: r2(c.exilus), arcane: r2((c.arcanes || [])[0]), stance: r2(c.stance) }, where);
}
// The Helminth for get_helminth (the feed table is read first when no page has read it yet).
async function cephalonHelminth() {
  const h = account && account.summary && account.summary.helminth;
  if (!h || typeof ghFeedTable !== 'function') return null;
  if (gameHelminthFeed === null) ghFeedTable(() => {});
  for (let i = 0; i < 30 && gameHelminthFeed === undefined; i++) await new Promise(r => setTimeout(r, 100));
  const xp = Number(h.xp) || 0, rank = typeof GH_RANK_XP !== 'undefined' ? GH_RANK_XP.filter(x => xp >= x).length - 1 : null;
  const tired = [], names = new Map();
  if (gameHelminthFeed && gameHelminthFeed.table) for (const list of Object.values(gameHelminthFeed.table.secretions || {})) for (const r of list || []) names.set(PantheonScreens.feedKey(r.name), r.name);
  let plan = [];
  try {
    for (const [key, a] of ghAppetite()) if (a && a.state && a.state !== 'liked') tired.push({ name: names.get(key) || key, state: a.state, upIn: a.upAt ? ghWhen(a.upAt) : '' });
    plan = (ghPlan() || []).map(p => ({ secretion: p.secretion, pick: p.pick ? p.pick.name : '', feeds: p.feeds || 0, full: !p.pick && p.percent != null }));
  } catch (e) { /* told without them */ }
  return { rank, secretions: (h.secretions || []).map(s => ({ name: s.name, percent: s.percent })), subsumed: (h.subsumed || []).length, tired, plan, offers: (h.invigorationOffers || []).slice(0, 6) };
}
// The Foundry for get_foundry: [{ name, ready, left }].
function cephalonFoundry() {
  const now = Date.now(), list = (account && account.progress && account.progress.building) || [];
  return list.map(b => {
    const r = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(b.type) : null;
    const recipe = gameFiles && gameFiles.ExportRecipes ? (gameFiles.ExportRecipes.ExportRecipes || []).find(x => x.uniqueName === b.type) : null;
    const made = recipe && cephalonTypeName(recipe.resultType), name = made ? (recipe.num > 1 ? recipe.num + ' x ' : '') + made : (r && r.name) || PantheonLabels.name(b.type);
    const ready = !(b.doneAt > now);
    return { name, ready, left: ready ? '' : (typeof kairosIn === 'function' ? kairosIn(b.doneAt, now) : 'later') };
  });
}

// (Roadmap 59) The trade prices for get_prices: what the Seshat page asked on this visit and its spare Prime parts, as copies.
function cephalonPrices(now) {
  const off = typeof userSettings !== 'undefined' && userSettings && userSettings.marketPrices === 'off';
  const asked = typeof seshatPrices !== 'undefined' && seshatPrices ? Object.assign({}, seshatPrices) : {};
  const spare = typeof seshatSpareNow !== 'undefined' && Array.isArray(seshatSpareNow) ? seshatSpareNow.map(r => Object.assign({}, r)) : null;
  return { off, now: now || Date.now(), asked, spare };
}
// What the lookups read: a plain copy of what Pantheon holds right now. page: the page as it was when Ask was pressed
// (BH3-045: read before the slow look-ups below, so a window raised meanwhile is not the one described).
async function cephalonContext(page) {
  // (2026-12-18, lazy data) The drop tables, for where things drop: read when first needed (main.js loadDrops).
  try { if (typeof loadDrops === 'function') await loadDrops(); } catch (e) { /* answered without them */ }
  const shown = page || cephalonPage();
  const now = Date.now(), world = typeof boosterState !== 'undefined' && boosterState ? boosterState.world : null, K = typeof PantheonKairos !== 'undefined' ? PantheonKairos : null;
  const s = (account && account.summary) || {};
  // (s52) Goals not read yet on this visit are read first, so the goal lookups do not say "no goals" wrongly.
  if (typeof ganeshaGoals !== 'undefined' && ganeshaGoals === null && typeof loadGaneshaGoals === 'function') { try { await loadGaneshaGoals(); } catch (e) { /* told as no goals */ } }
  const goals = ((typeof ganeshaGoals !== 'undefined' && ganeshaGoals) || []).filter(g => g && !g.finishedAt && !g.done).map(g => g.name || (catalogueById && catalogueById.get(g.item) || {}).name || '').filter(Boolean);
  const byName = new Map(cephalonItems().map(it => [it.name, it]));
  const live = !!(world && K && (world.sortie || world.archon || world.trader || world.cetusTo || world.vault || world.deal));
  return {
    has: { account: !!account, world: live },
    masteryRank: s.mr, credits: s.credits, platinum: s.platinum, endo: s.endo,
    owned: ((account && account.arsenal) || []).map(a => ({ name: a.name, kind: a.group === 'Warframes' ? 'Warframe' : a.group, rank: a.rank, forma: a.forma, builds: (a.builds || []).length })),
    standing: (s.standing || []).map(x => ({ name: x.name, rank: x.rank, standing: x.standing })),
    goals, items: cephalonItems(), shops: await cephalonShops(),
    whereFrom: name => { const it = byName.get(name); return it && it.kind === 'Weapon' && typeof plannerWhereFrom === 'function' ? plannerWhereFrom(it.entry) : ''; },
    events: live ? K.timeline(world, now).map(e => ({ name: e.name, detail: e.detail, when: e.from ? kairosIn(e.from, now) : 'ends ' + kairosIn(e.to, now) })) : [],
    cycles: live ? K.cycles(world, now).map(c => ({ name: c.name, state: c.state, next: c.next, changes: kairosIn(c.to, now) })) : [],
    page: shown,
    dropsFor: name => (typeof dropIndex !== 'undefined' && dropIndex ? PantheonDrops.sourcesFor(dropIndex, name) : []),
    builds: await cephalonBuilds(), goalNeeds: await cephalonGoalNeedsRead(),
    // (s57) The player's own things.
    gear: cephalonGear, modValues: cephalonModValues, helminth: await cephalonHelminth(), foundry: cephalonFoundry(),
    // (roadmap 59) The trade prices Seshat holds (asked only when the player pressed "Get prices"; nothing is asked here).
    prices: cephalonPrices(now)
  };
}

// One turn to the local AI through the helper: the model's message, or a throw with a plain reason.
async function cephalonTurn(messages, tools) {
  if (cephalonChat.stop) throw new Error('stopped');
  // (s52: the helper holds a question back (507) when the model is not loaded and the graphics card has too little
  // free memory for it. Asking again within two minutes sends it all the same.)
  const force = !!cephalonChat.noRoomAt && Date.now() - cephalonChat.noRoomAt < 120000;
  try { await postJson('/api/cephalon/ask', { messages: JSON.stringify(messages), tools: JSON.stringify(tools), force }); }
  catch (e) { if (/HTTP 507/.test(String((e && e.message) || ''))) cephalonChat.noRoomAt = Date.now(); throw e; }
  cephalonChat.noRoomAt = 0;
  for (let i = 0; i < 600; i++) {
    await new Promise(r => setTimeout(r, 300));
    // Stop pressed just as a turn went out: the helper is told again, so the turn that is out now ends too.
    if (cephalonChat.stop && i % 3 === 0) { try { await postJson('/api/cephalon/stop', {}); } catch (e) { /* it ends by itself */ } }
    const t = await api('/api/cephalon/reply');
    if (t.running) continue;
    if (!t.ok) throw new Error(t.problem || 'no answer');
    const message = (JSON.parse(t.reply) || {}).message;
    if (!message) throw new Error('empty');
    return { message, seconds: t.seconds, model: t.model };
  }
  throw new Error('timeout');
}
// A question asked and answered: { question, answer, results: [{ name, args, result }], check, seconds, model }.
// ctx: the lookups' context (made here when left out); onStep(text): what is happening, for the page.
// about: the card "Ask about this" was pressed on ({ kind, name, facts }), or null.
async function cephalonAsk(question, ctx, onStep, before, about, page) {
  const T = PantheonCephalonTools, context = ctx || await cephalonContext(page);
  // The exchange before this one goes along, so that "and its Prime?" can be understood; lookups are made afresh.
  // (Plan 56) What is on screen now: the front window's card and the card asked about, as a second system message.
  const screen = typeof PantheonPageContext !== 'undefined' ? PantheonPageContext.prompt(context.page && context.page.card, about) : '';
  const messages = [{ role: 'system', content: T.SYSTEM }].concat(screen ? [{ role: 'system', content: screen }] : [], before ? [{ role: 'user', content: String(before.q).slice(0, 300) }, { role: 'assistant', content: String(before.answer).slice(0, 500) }] : [],
    [{ role: 'user', content: String(question).slice(0, 600) }]), results = [];
  let seconds = 0, model = '', answer = '', nudged = false, nudgedItem = false;
  const sentBack = [];
  let turns = 0;
  for (let round = 0; round < CEPHALON_ROUNDS; round++) {
    turns++;
    if (onStep) onStep(round ? 'Reading what Pantheon looked up…' : 'Thinking…');
    const turn = await cephalonTurn(messages, T.TOOLS);
    seconds += Number(turn.seconds) || 0; model = turn.model || model;
    messages.push(turn.message);
    const calls = Array.isArray(turn.message.tool_calls) ? turn.message.tool_calls : [];
    if (!calls.length) {
      // An answer with nothing looked up: ask once more for a lookup first (in the trial a model now and then said
      // "no data" for something a lookup holds). The second answer stands, lookup or not.
      if (!results.length && !nudged) { nudged = true; sentBack.push('lookup'); messages.push({ role: 'user', content: 'Look this up with one of your tools before you answer. Only if no tool can hold it, say that Pantheon has no data for it.' }); continue; }
      // An item the question names that was never looked up (the AI answered from another lookup): ask once more.
      const skipped = T.notLookedUp(question, results, context);
      if (skipped.length && !nudgedItem) { nudgedItem = true; sentBack.push('item'); messages.push({ role: 'user', content: 'You have not looked up ' + skipped.map(n => '"' + n + '"').join(' and ') + '. Call get_item for ' + PantheonFormat.word(skipped.length, 'it', 'each') + ', then answer again.' }); continue; }
      answer = String(turn.message.content || '').trim(); break;
    }
    for (const c of calls.slice(0, 4)) {
      const name = String(c && c.function && c.function.name || ''), args = (c && c.function && c.function.arguments) || {};
      const result = T.run(name, typeof args === 'string' ? (() => { try { return JSON.parse(args); } catch (e) { return {}; } })() : args, context);
      results.push({ name, args, result });
      messages.push({ role: 'tool', tool_name: name, content: JSON.stringify(result) });
    }
  }
  if (!answer) answer = 'The AI did not settle on an answer.';
  return { question, answer, results, check: T.check(answer, results, question, context), seconds: Math.round(seconds * 10) / 10, model, turns, sentBack, followsUp: !!before };
}

const CEPHALON_LOOKUP = { get_gear: a => 'Read your own ' + (a.name || 'gear on the page'), get_mod_values: a => 'Measured what each mod adds' + (a.name ? ' on your ' + a.name : ''), get_helminth: () => 'Read your Helminth', get_foundry: () => 'Read your Foundry', get_prices: a => 'Read the trade prices Pantheon holds' + (a.name ? ' for "' + a.name + '"' : ''), get_item:a => 'Looked up the item "' + (a.name || '') + '"', do_i_own: a => 'Checked whether you own "' + (a.name || '') + '"', get_account: () => 'Read your account', get_world: () => 'Read the game\'s live info', search_items: a => 'Searched item names for "' + (a.words || a.query || a.name || '') + '"', get_page: () => 'Read the page you are on' };
function cephalonProblemWords(p) {
  if (/stopped/.test(p)) return 'Stopped.';
  if (/HTTP 409/.test(p)) return 'The AI is still busy with the last question. Try again in a moment.';
  if (/HTTP 403/.test(p)) return 'The local AI is switched off in Settings.';
  if (/HTTP 42[24]/.test(p) && typeof PantheonCephalon !== 'undefined') return PantheonCephalon.trouble({ ok: false, problem: p }, null);
  if (/HTTP 507/.test(p)) return 'Not asked: your graphics card does not have enough free memory for the model right now (the game or another program is using it), and a model that does not fit stops answering. Close something and ask again. To try anyway, ask the same question again within two minutes.';
  if (typeof PantheonCephalon !== 'undefined') { const t = PantheonCephalon.trouble({ ok: false, problem: p, model: userSettings.cephalonModel }, null); if (t) return t; }
  return 'The question could not be answered (' + p + ').';
}

// ---- The floating panel (plan 26 step 3, s50): a mark in a corner of every page that opens the question panel ----
// Shown while the built-in answers are on (they are at first) or the local AI is set up. It can be folded away and
// moved to the other side; with the local AI it has Stop (ends the question that is out) and "Free the memory" (the
// model leaves the graphics card at once). The conversation lives in this page only: it is gone when Pantheon closes.
const cephalonPanel = { open: false, side: 'right', log: [], note: '' };
try { if (localStorage.getItem('pantheon.cephalon.side') === 'left') cephalonPanel.side = 'left'; } catch (e) { /* a private window */ }
// (2026-12-27) The built-in answers: on at first (Settings > Cephalon Metis); the local AI answers instead once it is set up.
function cephalonBasicOn() { return typeof PantheonMetisBasic !== 'undefined' && typeof PantheonCephalonTools !== 'undefined' && !!userSettings && userSettings.metisBasic !== 'off'; }
const CEPHALON_EXAMPLES = ['What am I looking at on this page?', 'When does Baro Ki\'Teer arrive?', 'Which syndicates am I hostile with?'];
function cephalonAiOn() { return typeof userSettings !== 'undefined' && userSettings && userSettings.cephalon === 'on' && !!userSettings.cephalonModel && typeof PantheonCephalonTools !== 'undefined'; }
// Whether Metis can be asked at all: by the local AI or with the built-in answers.
function cephalonOn() { return cephalonAiOn() || (typeof userSettings !== 'undefined' && cephalonBasicOn()); }
async function cephalonBasicAsk(q, page, before, about) {
  return PantheonMetisBasic.answer(q, await cephalonBasicContext(page), { before: (before && before.result && before.result.understood) || null, about });
}
async function cephalonSend(question) {
  const C = cephalonChat, q = String(question || '').trim();
  if (!q || C.busy) return;
  const entry = { q, answer: '', problem: '', result: null, about: C.about };
  const page = cephalonPage();   // (BH3-045) the window in front when Ask is pressed
  C.about = null;   // the card asked about goes with this question only
  cephalonPanel.log.push(entry); cephalonPanel.log = cephalonPanel.log.slice(-20);
  const ai = cephalonAiOn();
  C.busy = true; C.stop = false; C.q = ''; C.step = ai ? 'Thinking…' : 'Looking it up…'; cephalonPanel.note = '';
  cephalonMount();
  const before = cephalonPanel.log.length > 1 ? cephalonPanel.log[cephalonPanel.log.length - 2] : null;
  if (!ai) {
    // The built-in answers: worked out here, kept nowhere but in this conversation.
    try { entry.result = await cephalonBasicAsk(q, page, before, entry.about); entry.answer = entry.result.answer; }
    catch (e) { entry.problem = 'Pantheon could not look that up. Try again in a moment.'; }
    C.busy = false; cephalonMount();
    return;
  }
  try {
    entry.result = await cephalonAsk(q, null, text => { C.step = text; const s = document.getElementById('cephalon-step'); if (s) s.textContent = text; }, before && before.answer ? { q: before.q, answer: before.answer } : null, entry.about, page);
    entry.answer = entry.result.answer;
  } catch (e) { entry.problem = cephalonProblemWords(String((e && e.message) || '')); }
  // The AI could not answer (not running, no room on the graphics card): the built-in answer, when there is one, under
  // the reason. The trail keeps the AI's failure as it was.
  if (entry.problem && entry.problem !== 'Stopped.' && cephalonBasicOn()) {
    try { const b = await cephalonBasicAsk(q, page, before, entry.about); if (b.known) entry.basic = b; } catch (e) { /* only the reason is shown */ }
  }
  // The conversation trail: every exchange is kept on this PC, so answers can be looked over and improved later.
  try {
    const kept = PantheonCephalonTools.trailEntry(entry.result || { question: q, problem: entry.problem, model: userSettings.cephalonModel, followsUp: !!(before && before.answer) }, page);
    entry.id = (await postJson('/api/cephalon/trail', kept)).id || '';
    cephalonTrail.list = null;   // the viewer in Settings reads it afresh
  } catch (e) { entry.id = ''; }
  C.busy = false; C.stop = false;
  cephalonMount();
}
// Opens the page an answer points to: { page, tab, key (what its tab is remembered under), inside (the tab it sits in) }.
function cephalonGo(to) {
  if (to.tab) { if (to.inside) PantheonBlocks.rememberTab(to.page, to.inside); PantheonBlocks.rememberTab(to.key || to.page, to.tab); }
  show(to.page);
}
function cephalonEntry(e) {
  const r = e.result, kids = [el('p', { class: 'ceph-q' }, el('b', {}, 'You: '), e.q, e.about ? el('span', { class: 'dim' }, ' (about ' + e.about.name + ')') : null)];
  if (e.answer) kids.push(el('p', { class: 'ceph-a' }, e.answer));
  if (e.problem) kids.push(el('p', { class: 'ceph-a ' + (e.problem === 'Stopped.' ? 'dim' : 'inv-warning') }, e.problem));
  if (e.basic) kids.push(el('p', { class: 'dim' }, 'The built-in answer instead:'), el('p', { class: 'ceph-a' }, e.basic.answer));
  if (r && r.check.warning) kids.push(el('p', { class: 'inv-warning', role: 'note' }, r.check.warning));
  const b = r && r.basic ? r : e.basic;
  if (b && (b.go || b.asks.length)) kids.push(el('div', { class: 'ceph-next' },
    b.go ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => cephalonGo(b.go) }, b.go.label) : null,
    ...b.asks.map(a => el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => cephalonSend(a) }, a))));
  if (r && (!r.basic || r.results.length)) kids.push(el('details', { class: 'ceph-looked' }, el('summary', {}, 'What Pantheon looked up (' + r.results.length + ')' + (r.basic ? '' : ' · ' + r.seconds + ' s')),
    ...(r.results.length ? r.results.map(x => el('div', {}, el('p', {}, el('b', {}, (CEPHALON_LOOKUP[x.name] ? CEPHALON_LOOKUP[x.name](x.args || {}) : r.basic ? 'Read Pantheon\'s tables' : 'Tried "' + x.name + '"') + ':')),
      el('ul', { class: 'dim' }, ...((x.result && x.result.inWords) || ['(nothing came back)']).slice(0, 12).map(t => el('li', {}, String(t).slice(0, 400)))),
      x.result && x.result.source ? el('p', { class: 'dim' }, 'From: ' + x.result.source + '.') : null)) : [el('p', { class: 'dim' }, 'Nothing: the AI answered without a lookup.')])));
  if (e.id) kids.push(cephalonMarkRow(e, () => cephalonMount()));
  return el('div', { class: 'ceph-entry' }, ...kids);
}

// ---- The conversation trail (the owner, 2026-11-27): each exchange is kept by the helper; here the player marks an
// answer right or wrong, and Settings shows the trail for looking over. ----
const cephalonTrail = { list: null, total: 0, file: '', loading: false, show: 'look', note: '', noteFor: '' };
async function cephalonMark(e, mark, note) {
  try { await postJson('/api/cephalon/trail/mark', { id: e.id, mark, note: note || '' }); e.mark = mark; e.note = note || ''; cephalonTrail.list = null; } catch (err) { /* the mark is not kept */ }
}
// "Was this right?" under an answer: Right, Wrong (with a note on what was wrong), and the mark taken back by pressing it again.
function cephalonMarkRow(e, redraw) {
  const T = cephalonTrail;
  const b = (mark, label) => el('button', { class: 'btn btn-quiet' + (e.mark === mark ? ' ceph-marked' : ''), type: 'button', 'aria-pressed': String(e.mark === mark), onclick: async () => {
    if (mark === 'wrong' && e.mark !== 'wrong') { T.noteFor = e.id; await cephalonMark(e, 'wrong', e.note || ''); }
    else { T.noteFor = ''; await cephalonMark(e, e.mark === mark ? '' : mark, ''); }
    redraw();
  } }, label);
  const kids = [el('span', { class: 'dim' }, 'Was this right? '), b('right', 'Right'), b('wrong', 'Wrong')];
  if (e.mark === 'wrong' && T.noteFor === e.id) {
    const box = el('input', { class: 'field', type: 'text', maxlength: '300', placeholder: 'What was wrong? (optional)', 'aria-label': 'What was wrong with this answer', value: e.note || '' });
    const save = async () => { T.noteFor = ''; await cephalonMark(e, 'wrong', box.value.trim()); redraw(); };
    box.addEventListener('keydown', ev => { if (ev.key === 'Enter') save(); });
    kids.push(el('div', { class: 'ceph-ask' }, box, el('button', { class: 'btn btn-secondary', type: 'button', onclick: save }, 'Save note')));
  } else if (e.mark === 'wrong' && e.note) kids.push(el('span', { class: 'dim' }, ' Note: ' + e.note));
  return el('div', { class: 'ceph-mark-row' }, ...kids);
}
async function cephalonTrailLoad(byItself) {
  const T = cephalonTrail;
  if (T.loading) return;
  T.loading = true;
  try { const t = await api('/api/cephalon/trail'); T.list = t.entries || []; T.total = t.total || 0; T.file = t.file || ''; readDone('trail', true); }
  catch (e) { T.list = T.list || []; readDone('trail', false, () => cephalonTrailLoad(true)); }
  T.loading = false;
  if (byItself) readShow('settings');
  else if (current === 'settings') show('settings');
}
// The trail in Settings: the numbers, what is worth a look, each exchange with its lookups, copy and clear.
function cephalonTrailSection() {
  const T = cephalonTrail, E = PantheonCephalonTools;
  if (T.list === null) { cephalonTrailLoad(); return el('div', {}, el('h3', {}, 'Conversation trail'), el('p', { class: 'dim', role: 'status' }, 'Reading the trail…')); }
  const s = E.trailSummary(T.list), redraw = () => { if (current === 'settings') show('settings'); };
  const kids = [el('h3', {}, 'Conversation trail'),
    el('p', { class: 'dim' }, 'Every question you put to the local AI is kept on this PC with its answer and what Pantheon looked up, so answers can be looked over and improved. Nothing of it is sent anywhere. Questions the built-in answers take are not kept.')];
  if (readFailed('trail')) kids.push(el('p', { class: 'dim', role: 'status' }, 'Your trail ' + READ_FAILED_WORDS));
  if (!T.total && readFailed('trail')) return el('div', {}, ...kids);
  if (!T.total) { kids.push(el('p', { class: 'dim' }, 'No questions have been asked yet.')); return el('div', {}, ...kids); }
  kids.push(el('p', { role: 'status' }, el('b', {}, T.total + PantheonFormat.word(T.total, ' question kept. ', ' questions kept. ')),
    'Of the ' + s.total + ' shown: ' + s.right + ' marked right, ' + s.wrong + ' marked wrong, ' + s.unmarked + ' not marked. ' + s.flagged + ' worth a look (' + s.warned + ' with a warning, ' + s.failed + ' failed, ' + s.noLookup + ' with no lookup, ' + s.sentBack + ' sent back for a lookup). A usual answer takes ' + s.seconds + ' seconds.'));
  if (s.byLookup.length) kids.push(el('p', { class: 'dim' }, 'Lookups used: ' + s.byLookup.map(l => (CEPHALON_LOOKUP[l.name] ? l.name : l.name) + ' ' + l.count).join(', ') + '.'
    + (s.byModel.length > 1 ? ' By model: ' + s.byModel.map(m => (m.model || 'unknown') + ' ' + m.total + ' (' + m.right + ' right, ' + m.wrong + ' wrong)').join('; ') + '.' : '')));
  const pick = (id, label) => el('button', { class: 'btn ' + (T.show === id ? 'btn-main' : 'btn-quiet'), type: 'button', 'aria-pressed': String(T.show === id), onclick: () => { T.show = id; redraw(); } }, label);
  const shown = T.list.filter(e => (T.show === 'all' ? true : T.show === 'wrong' ? e.mark === 'wrong' : T.show === 'unmarked' ? !e.mark : E.trailFlags(e).length > 0));
  const copy = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const text = E.trailText(shown);
    try { await navigator.clipboard.writeText(text); T.note = 'Copied ' + shown.length + PantheonFormat.word(shown.length, ' exchange', ' exchanges') + ' as text.'; } catch (e) { T.note = 'Could not copy. The trail is the file named below.'; }
    redraw();
  } }, 'Copy these as text');
  const clear = el('button', { class: 'btn btn-destructive', type: 'button', onclick: async () => {
    if (!confirm('Delete the whole conversation trail (' + T.total + ' questions)? This cannot be undone.')) return;
    try { await postJson('/api/cephalon/trail/clear', {}); T.note = 'The trail is deleted.'; } catch (e) { T.note = 'The trail could not be deleted.'; }
    T.list = null; redraw();
  } }, 'Delete the trail');
  kids.push(el('div', { class: 'row-actions' }, pick('look', 'Worth a look (' + s.flagged + ')'), pick('wrong', 'Marked wrong (' + s.wrong + ')'), pick('unmarked', 'Not marked (' + s.unmarked + ')'), pick('all', 'All (' + s.total + ')'), copy, clear));
  if (T.note) kids.push(el('p', { class: 'dim', role: 'status' }, T.note));
  if (!shown.length) kids.push(el('p', { class: 'dim' }, 'Nothing here.'));
  for (const e of shown.slice(0, 60)) {
    const flags = E.trailFlags(e);
    kids.push(el('div', { class: 'ceph-trail-entry' },
      el('p', { class: 'dim' }, (typeof formatLocal === 'function' ? formatLocal(e.at) : '') + ' · ' + (e.model || '') + (e.page ? ' · on ' + e.page + (e.tab ? ' / ' + e.tab : '') : '') + ' · ' + e.seconds + ' s' + (flags.length ? ' · ' + flags.join(', ') : '')),
      el('p', {}, el('b', {}, 'Q: '), e.question),
      e.problem ? el('p', { class: 'inv-warning' }, 'Failed: ' + e.problem) : el('p', {}, el('b', {}, 'A: '), e.answer),
      e.warning ? el('p', { class: 'dim' }, 'Warning shown: ' + e.warning) : null,
      el('details', { class: 'ceph-looked' }, el('summary', {}, 'What Pantheon looked up (' + (e.lookups || []).length + ')'),
        ...((e.lookups || []).length ? e.lookups.map(l => el('div', {}, el('p', {}, el('b', {}, l.name + ' '), el('code', {}, l.args || '')), el('ul', { class: 'dim' }, ...((l.words || []).length ? l.words : ['(nothing came back)']).map(w => el('li', {}, w))))) : [el('p', { class: 'dim' }, 'Nothing.')])),
      cephalonMarkRow(e, redraw)));
  }
  if (shown.length > 60) kids.push(el('p', { class: 'dim' }, 'The newest 60 of ' + shown.length + ' are shown. "Copy these as text" takes them all.'));
  if (T.file) kids.push(el('p', { class: 'dim' }, 'The trail is this file on your PC: ', el('code', {}, T.file)));
  return el('div', { class: 'no-names' }, ...kids.filter(Boolean));
}
// Huginn's forum check. It is not AI and never goes through the AI (AGENTS.md C7): the panel is only the place it is
// shown, so it opens even with Metis off. While Huginn reads the forum through the player's own browser
// (Settings > Huginn, opt-in) and the forum asks to confirm a human, the panel shows a live picture of that browser's
// tab, which sits off the screen. The player's click on the picture is passed on once to the same spot in the tab.
// Pantheon never clicks by itself. "Show the forum window" brings the window itself on screen instead.
const cephalonCheck = { state: 'none', frame: '', note: '', until: 0, fadeUntil: 0, fast: null, busy: false };
function cephalonCheckActive() { return cephalonCheck.state === 'needed' || cephalonCheck.fadeUntil > Date.now(); }
function cephalonCheckFast(on) {
  if (on && !cephalonCheck.fast) cephalonCheck.fast = PantheonActive.every(500, cephalonCheckPoll);
  if (!on && cephalonCheck.fast) { cephalonCheck.fast.stop(); cephalonCheck.fast = null; }
}
async function cephalonCheckPoll() {
  const K = cephalonCheck;
  if (K.busy) return;
  if (typeof pantheonActiveNow === 'function' && !pantheonActiveNow()) return;   // (0.1.88) asked again once Pantheon is in use
  const wanted = typeof userSettings !== 'undefined' && userSettings && userSettings.newsBrowser === 'on';
  if (!wanted && K.state !== 'needed') return;
  K.busy = true;
  let r = null;
  try { r = await api('/api/news/human' + (K.state === 'needed' ? '?frame=1' : '')); } catch (e) { r = null; }
  K.busy = false;
  if (!r) return;
  const was = K.state;
  K.state = r.state || 'none';
  if (r.until) K.until = r.until;
  if (r.frame) {
    K.frame = r.frame;
    const pic = document.getElementById('cephCheckPic');
    if (pic) { pic.src = 'data:image/jpeg;base64,' + r.frame; pic.hidden = false; }
  }
  if (K.state === 'needed' && was !== 'needed') { K.note = ''; cephalonPanel.open = true; cephalonCheckFast(true); cephalonMount(); }
  else if (was === 'needed' && K.state !== 'needed') {
    cephalonCheckFast(false); K.frame = '';
    K.note = K.state === 'passed' ? 'Thanks, the forum is open again. Huginn is reading it now.'
      : K.state === 'gaveup' ? 'The forum\'s check ran out of time. Huginn will ask again at its next check.' : '';
    K.fadeUntil = K.note ? Date.now() + 8000 : 0;
    cephalonMount();
    if (K.fadeUntil) setTimeout(cephalonMount, 8100);
  }
}
// (0.1.89) Both looks sleep while Pantheon is not in use and look once when it is back (PantheonActive).
PantheonActive.every(5000, cephalonCheckPoll);
function cephalonCheckCard() {
  const K = cephalonCheck;
  if (K.state !== 'needed') return el('div', { class: 'ceph-check', role: 'status' }, el('p', {}, K.note));
  const pic = el('img', { id: 'cephCheckPic', class: 'ceph-check-pic', alt: 'A live picture of the forum\'s check in Pantheon\'s browser window. Click the box in it.', src: K.frame ? 'data:image/jpeg;base64,' + K.frame : null });
  pic.hidden = !K.frame;
  const note = el('p', { id: 'cephCheckNote', class: 'dim', role: 'status' }, K.note || (K.frame ? '' : 'Waiting for the picture…'));
  const say = text => { K.note = text; note.textContent = text; };
  pic.addEventListener('click', async e => {
    const b = pic.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const fx = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), fy = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
    try { await postJson('/api/news/human/click', { fx, fy }); say('Your click was passed on. Waiting for the forum…'); }
    catch (err) { say('The click could not be passed on. Try "Show the forum window".'); }
  });
  const minutes = K.until ? Math.max(0, Math.ceil((K.until - Date.now()) / 60000)) : 0;
  return el('div', { class: 'ceph-check' },
    el('p', {}, el('strong', {}, 'The Warframe forum wants you to confirm you\'re human. Click the box below.')),
    pic, note,
    el('p', { class: 'ceph-check-buttons' },
      el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Bring Pantheon\'s browser window on screen, to click the box there', onclick: async () => {
        try { await postJson('/api/news/human/show', {}); say('The forum\'s window is on your screen now. Click the box there.'); } catch (err) { say('The window could not be shown.'); }
      } }, 'Show the forum window'),
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'Skip it this time: Huginn tries again later', onclick: async () => {
        try { await postJson('/api/news/human/cancel', {}); } catch (err) { /* it times out by itself */ }
      } }, 'Not now')),
    el('p', { class: 'dim' }, 'Huginn reads the forum\'s update notes through your browser, out of sight. Pantheon passes on only your own click and never clicks by itself.' + (minutes ? ' It waits ' + (minutes === 1 ? 'about a minute' : 'up to ' + minutes + ' minutes') + '.' : '')));
}
function cephalonCheckPanel(root, P) {
  // The panel with the check alone, when Metis is off.
  const redraw = () => cephalonMount();
  if (!P.open) {
    root.replaceChildren(el('button', { class: 'ceph-mark', type: 'button', 'aria-label': 'Open Huginn\'s message: the Warframe forum asks you to confirm you are human', onclick: () => { P.open = true; redraw(); } }, '◈'));
    return;
  }
  root.replaceChildren(el('section', { class: 'ceph-panel', role: 'dialog', 'aria-label': 'Huginn: the Warframe forum asks you to confirm you are human' },
    el('div', { class: 'ceph-head' }, el('strong', {}, '◈ Huginn'),
      el('span', { class: 'ceph-head-buttons' },
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Fold away', onclick: () => { P.open = false; redraw(); } }, '✕'))),
    cephalonCheckCard()));
}
// (Plan 56) The question box's hint names the page in front. When another window or page comes to the front while
// the panel is open, only the hint changes (the event comes from page-context.js; what is typed stays).
function cephalonHint() { return typeof PantheonPageContext !== 'undefined' ? PantheonPageContext.hint(typeof pageContextNow === 'function' ? pageContextNow() : null) : 'Ask about your account, an item, or the game right now'; }
if (typeof window !== 'undefined') window.addEventListener('pantheon:front', () => { const i = document.getElementById('cephalonInput'); if (i) i.placeholder = cephalonHint(); });
function cephalonMount() {
  if (typeof pageContextAiChanged === 'function') pageContextAiChanged();   // (BH3-036) the AI switched on or off: the windows drawn again
  let root = document.getElementById('cephalonRoot');
  const checkOn = cephalonCheckActive();
  if (!cephalonOn() && !checkOn) { if (root) root.replaceChildren(); return; }
  if (!root) { root = el('div', { id: 'cephalonRoot' }); document.body.append(root); }
  const P = cephalonPanel, C = cephalonChat;
  root.className = 'ceph-root ceph-' + P.side;
  if (!cephalonOn()) { cephalonCheckPanel(root, P); return; }
  const redraw = () => cephalonMount();
  if (!P.open) {
    root.replaceChildren(el('button', { class: 'ceph-mark', type: 'button', 'aria-label': 'Open Cephalon Metis, Pantheon\'s assistant', onclick: () => { P.open = true; redraw(); const i = document.getElementById('cephalonInput'); if (i) i.focus(); } }, '◈'));
    return;
  }
  const input = el('input', { id: 'cephalonInput', class: 'field', type: 'text', maxlength: '300', placeholder: cephalonHint(), 'aria-label': 'Your question for Cephalon Metis', value: C.q });
  input.addEventListener('input', () => { C.q = input.value; });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') cephalonSend(C.q); else if (e.key === 'Escape') { P.open = false; redraw(); } });
  const ai = cephalonAiOn(), examples = ai ? CEPHALON_EXAMPLES : PantheonMetisBasic.EXAMPLES;
  const ask = C.busy && !ai ? el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Ask') : C.busy
    ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { C.stop = true; try { await postJson('/api/cephalon/stop', {}); } catch (e) { /* the question ends by itself */ } } }, 'Stop')
    : el('button', { class: 'btn btn-main', type: 'button', onclick: () => cephalonSend(C.q) }, 'Ask');
  const free = el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'The AI model leaves your graphics card now. It loads again with your next question.', onclick: async () => {
    try { const r = await postJson('/api/cephalon/unload', {}); P.note = r.ok ? 'The model has left your graphics card. It loads again with your next question.' : 'The model could not be taken out of memory (' + (r.problem || 'no answer') + ').'; }
    catch (e) { P.note = 'The model could not be taken out of memory.'; }
    redraw();
  } }, 'Free the memory');
  const log = el('div', { class: 'ceph-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Your questions and the answers' },
    ...(P.log.length ? P.log.map(cephalonEntry) : [el('p', { class: 'dim' }, 'Ask about your account, a Warframe, weapon or mod, the game right now, or the page you are on. For example:'),
      ...examples.map(q => el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => cephalonSend(q) }, q)))]),
    C.busy ? el('p', { id: 'cephalon-step', class: 'dim', role: 'status' }, C.step) : null);
  root.replaceChildren(el('section', { class: 'ceph-panel', role: 'dialog', 'aria-label': 'Cephalon Metis, Pantheon\'s assistant' },
    el('div', { class: 'ceph-head' }, el('strong', {}, '◈ Cephalon Metis'), el('span', { class: 'dim' }, ai ? ' ' + userSettings.cephalonModel : ' Basic questions'),
      el('span', { class: 'ceph-head-buttons' },
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Move Cephalon Metis to the ' + (P.side === 'right' ? 'left' : 'right') + ' side', onclick: () => { P.side = P.side === 'right' ? 'left' : 'right'; try { localStorage.setItem('pantheon.cephalon.side', P.side); } catch (e) { /* not kept */ } redraw(); } }, '⇄'),
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Fold Cephalon Metis away', 'aria-keyshortcuts': 'Escape', onclick: () => { P.open = false; redraw(); } }, '✕'))),
    checkOn ? cephalonCheckCard() : null,
    log,
    P.note ? el('p', { class: 'dim ceph-note', role: 'status' }, P.note) : null,
    // (Plan 56) The card "Ask about this" was pressed on: it goes with the next question; the cross drops it.
    C.about ? el('p', { class: 'ceph-about', role: 'status' }, el('span', { class: 'dim' }, 'Asking about: '), C.about.name + ' ',
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Ask without ' + C.about.name, onclick: () => { C.about = null; redraw(); } }, '\u2715')) : null,
    el('div', { class: 'ceph-ask' }, input, ask),
    ai ? el('p', { class: 'dim ceph-foot' }, 'It answers from what Pantheon looks up and only reads. It can be wrong: open "What Pantheon looked up" to check. ', free)
      : el('p', { class: 'dim ceph-foot' }, 'Answers come from Pantheon\'s own data, without AI, and nothing you ask leaves your PC.')));
  // Again once the pictures beside the names are in: they make the answer longer.
  log.scrollTop = log.scrollHeight;
  setTimeout(() => { log.scrollTop = log.scrollHeight; }, 120);
}
