// Ganesha: goals and what they cost. Uses the page's shared helpers and data from main.js (el, api, postJson,
// catalogue, catalogueById, gameFiles, account, dropIndex) and the engines PantheonGoals, PantheonGameData, PantheonDrops.
'use strict';

let ganeshaGoals = null;      // /api/goals, in their order; null = not loaded yet
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { ganeshaGoals = null; ganeshaGoalsTurn++; });   // (2026-12-19, step 2e) the goals are the account's: asked again after a switch
let ganeshaSearch = '';       // what is typed in the "add a goal" box
let ganeshaOpen = {};         // goal id -> its "what it takes" table is open
let ganeshaMessage = '';
// (2026-12-27) How many readings in a row have failed (0: the goals are read). While it isn't 0 an empty ganeshaGoals doesn't
// mean "no goals": nothing may be called spare or fine to sell for lack of a goal that needs it (goalsRead below).
let ganeshaGoalsUnread = 0, ganeshaGoalsTimer = 0, ganeshaGoalsTurn = 0;
const goalsRead = () => Array.isArray(ganeshaGoals) && !ganeshaGoalsUnread;
let ganeshaIndexFor = null, ganeshaIndex = null;   // the recipe index of the loaded game data
let ganeshaVendors = null;    // where things are sold (app/data/wiki/vendors.json); null = not asked yet, false = being read or not there
let ganeshaVendorsFile = null; // that file's data (its shops' names)
let ganeshaMarket = null;     // the Market's prices by name (app/data/wiki/market.json); null = not asked yet, false = being read or not there
let ganeshaBaro = null;       // Baro's visit from the world state (/api/traders); null = not asked yet, false = none
let ganeshaResearch = null;   // clan dojo research by name (app/data/wiki/research.json); null = not asked yet, false = being read or not there
// (BH3-012) The tables being read now (vendors, acq, gameShops): a read sets its value to false while it runs, the same
// as a failed read, so ganeshaNoWay asks this to tell "still reading" from "not there".
const ganeshaPending = new Set();
// Waits until the shop list and the wiki's lines are read (asking for them if no page has), for a page that plans goals
// once and does not draw itself again (Cephalon): its plan then never says "no known way" for a table still on its way.
const ganeshaReads = {};
function ganeshaTablesRead() {
  if (ganeshaVendors === null || ganeshaPending.has('vendors')) ganeshaReads.vendors = ganeshaReads.vendors && ganeshaPending.has('vendors') ? ganeshaReads.vendors : loadGaneshaVendors();
  if (ganeshaAcqFile === null || ganeshaPending.has('acq')) ganeshaReads.acq = ganeshaReads.acq && ganeshaPending.has('acq') ? ganeshaReads.acq : loadGaneshaAcquisition();
  // (2026-12-27) The prices a plan's credits need too.
  return Promise.all([ganeshaReads.vendors, ganeshaReads.acq, ganeshaMarket === null ? loadGaneshaMarket() : null, ganeshaResearch === null ? loadGaneshaResearch() : null].filter(Boolean)).then(() => true, () => true);
}
async function loadGaneshaResearch() {
  ganeshaResearch = false;
  try { const a = await fetch('/data/wiki/research.json'); if (a.ok) ganeshaResearch = (await a.json()).data || false; } catch (e) { ganeshaResearch = false; }
  return ganeshaResearch;
}
async function loadGaneshaMarket() {
  ganeshaMarket = false;
  try { const a = await fetch('/data/wiki/market.json'); if (a.ok) ganeshaMarket = (await a.json()).data || false; } catch (e) { ganeshaMarket = false; }
  return ganeshaMarket;
}
// ("Read the wiki lines too", 2026-12-18) How gear nothing makes and no shop sells is got: the wiki's Acquisition
// lines (app/data/wiki/acquisition.json); null = not asked yet, false = being read or not there. Indexed by
// PantheonGoals.acquisitionIndex against the loaded catalogue's gear.
let ganeshaAcqFile = null, ganeshaAcq = null, ganeshaAcqFor = null;
async function loadGaneshaAcquisition() {
  ganeshaAcqFile = false; ganeshaPending.add('acq');
  try { const a = await fetch('/data/wiki/acquisition.json'); if (a.ok) ganeshaAcqFile = (await a.json()) || false; } catch (e) { ganeshaAcqFile = false; } finally { ganeshaPending.delete('acq'); }
  return ganeshaAcqFile;
}
function ganeshaAcquisition() {
  if (!ganeshaAcqFile || typeof catalogue === 'undefined' || !catalogue) return null;
  // ("Any item can be a goal") Every piece of gear, companion weapons too: their lines say what they come with.
  if (ganeshaAcqFor !== catalogue) { ganeshaAcq = PantheonGoals.acquisitionIndex(ganeshaAcqFile, catalogue.filter(r => GANESHA_GEAR.test(r.category))); ganeshaAcqFor = catalogue; }
  return ganeshaAcq;
}
// ("Any item can be a goal", 2026-12-18) What gear comes with other gear (Artax with Taxon): PantheonGoals.comesWithIndex
// over the catalogue and the wiki's lines; PantheonGoals.plan's opts.comesWith.
let ganeshaWithIdx = null, ganeshaWithFor = null;
function ganeshaComesWith(id) {
  if (typeof catalogue === 'undefined' || !catalogue) return null;
  const key = ganeshaAcqFile ? 'wiki' : 'game';
  if (!ganeshaWithFor || ganeshaWithFor.cat !== catalogue || ganeshaWithFor.key !== key) { ganeshaWithIdx = PantheonGoals.comesWithIndex(catalogue, ganeshaAcqFile || null); ganeshaWithFor = { cat: catalogue, key }; }
  return ganeshaWithIdx.get(PantheonGoals.plainId(id)) || null;
}
// The game's own shop list (app/data/game/vendor-prices.json's items), shared with main.js's purchaseGameData; null = not
// asked yet, false = being read or not there.
let ganeshaGameShops = null;
async function loadGaneshaGameShops() {
  ganeshaGameShops = false; ganeshaPending.add('gameShops');
  try {
    if (typeof purchaseGameData !== 'undefined' && purchaseGameData) ganeshaGameShops = purchaseGameData.items || false;
    else { const a = await fetch('/data/game/vendor-prices.json'); if (a.ok) ganeshaGameShops = ((await a.json()) || {}).items || false; }
  } catch (e) { ganeshaGameShops = false; } finally { ganeshaPending.delete('gameShops'); }
  return ganeshaGameShops;
}
// The wiki's shop names by tag, for the game list's offers.
function ganeshaShopNames() { return ganeshaVendorsFile && ganeshaVendorsFile.shops ? Object.fromEntries(Object.entries(ganeshaVendorsFile.shops).map(([k, v]) => [k, v && v.name])) : null; }
// Every way a thing is got (PantheonGoals.waysOf), from every table the page has read.
function ganeshaWays(id) {
  const plain = PantheonGoals.plainId(id);
  const drops = typeof dropIndex !== 'undefined' && dropIndex ? n => PantheonDrops.sourcesFor(dropIndex, n) : null;
  // A trade price only when Seshat's "Get prices" asked one this visit: Ganesha never asks the trade site itself.
  const trade = typeof seshatPrices !== 'undefined' && seshatPrices ? n => seshatPrices[n] || null : null;
  return PantheonGoals.waysOf(plain, { name: ganeshaName(plain), index: ganeshaIndex, vendors: ganeshaVendors || null, gameShops: ganeshaGameShops || null,
    comesWith: ganeshaComesWith, bought: ganeshaBought, how: ganeshaHowTo, drops, quests: typeof wiki !== 'undefined' && wiki && wiki.unlocks ? wiki.unlocks.quests : null,
    market: ganeshaMarket || null, trade });
}
// The ways the page does not word elsewhere (what it comes with, quests, the game's shop list, platinum, trading), as text.
function ganeshaOtherWays(id, ways) {
  const shown = new Set(['build', 'buy', 'drop', 'vaulted', 'how']);
  return (ways || ganeshaWays(id)).filter(w => !shown.has(w.kind) && !(w.offer)).map(w => PantheonGoals.wayText(w, ganeshaName, ganeshaShopNames())).filter(Boolean)
    .filter((t, i, a) => a.indexOf(t) === i).slice(0, 4).join('; ');
}
// Gear nothing makes that the Market sells built for credits: { each, text } (PantheonGoals.plan's opts.bought).
function ganeshaBought(id) { const a = ganeshaAcquisition(); return (a && a.buy.get(PantheonGoals.plainId(id))) || null; }
// Any other wiki line on how it is got: { text, gone (only Founders had it) }.
function ganeshaHowTo(id) { const a = ganeshaAcquisition(); return (a && a.how.get(PantheonGoals.plainId(id))) || null; }
// The wiki line itself, with where it is from and its licence.
function ganeshaWikiLine(label, text) {
  const licence = String((ganeshaAcqFile && ganeshaAcqFile._licence) || '').split(':')[0];
  return el('p', { class: 'dim goal-how', 'data-goal-how': '' }, el('b', {}, label + ': '), '\u201c' + text + '\u201d' + (licence ? ' (' + licence + ')' : ''));
}
// A part that only comes with or goes into other gear, by the game data's own marks: a modular part (Zaw and Kitgun
// pieces, amp parts, companion cores and heads: a weapon entry with no slot) or a weapon that comes with its sentinel or
// companion (sentinel: true). With no recipe or shop of its own it is not offered as a goal.
function ganeshaPartOnly(r) { return !!(r && (r.file === 'ExportWeapons' || r.list === 'ExportWeapons') && r.entry && (r.entry.slot === undefined || r.entry.sentinel)); }
async function loadGaneshaBaro() {
  ganeshaBaro = false;
  try { const t = ((await api('/api/traders')).traders || [])[0]; ganeshaBaro = PantheonGoals.baroNow(t, Date.now()) || false; } catch (e) { ganeshaBaro = false; }
  return ganeshaBaro;
}
// Every offer for a thing: the shops' (by its id, or for a blueprint by what it builds), then the Market's blueprint.
function ganeshaOffers(id) {
  const recipe = ganeshaIndex && ganeshaIndex.byId.get(id);
  const offers = ganeshaVendors ? PantheonGoals.offersFor(ganeshaVendors, id, recipe ? recipe.resultType : null).slice() : [];
  // (A thing a clan dojo researches is bought at the dojo, not in the Market: its price is said with the research.)
  const made = recipe ? ganeshaName(PantheonGoals.plainId(recipe.resultType)) : '';
  if (recipe && ganeshaMarket && !(ganeshaResearch && ganeshaResearch[made])) { const m = PantheonGoals.marketOffer(ganeshaMarket, made); if (m) offers.unshift(m); }
  return ganeshaReadOffers(offers);
}
// (2026-12-25) An offer with no published price, or one that only rotates: with the price read from that shop's panel in
// its present stock it is on sale now at a known price, so it counts in the costs like one always sold (seenAt says so).
function ganeshaReadOffers(offers) {
  if (typeof ebisuReadIndex !== 'function' || !offers.some(o => !o.market && (o.cost == null || o.when === 'rotating'))) return offers;
  if (typeof ebisuConfig === 'undefined') return offers;
  if (ebisuConfig === null && typeof ebisuLoad === 'function') Promise.resolve(ebisuLoad()).then(ganeshaRedraw);   // (how often each vendor's stock changes)
  if (!ebisuConfig) return offers;
  const read = ebisuReadIndex();
  if (!read.size) return offers;
  const tags = (ganeshaVendorsFile && ganeshaVendorsFile.shops) || {}, now = Date.now();
  return offers.map(o => {
    if (o.market || (o.cost != null && o.when !== 'rotating')) return o;
    const tag = Object.keys(tags).find(t => (tags[t].name || t) === o.shop);
    const seen = PantheonShops.readPrice(o, { tag, name: o.shop }, read, ebisuConfig, now);
    if (!seen || (o.cost != null && (seen.parts.length > 1 || o.cost !== seen.parts[0].cost || o.currency !== seen.parts[0].currency))) return o;
    return Object.assign({}, o, { cost: seen.parts[0].cost, currency: seen.parts[0].currency, also: seen.parts.slice(1), when: '', seenAt: seen.at });
  });
}
// A Baro offer, with what the world state says today.
function ganeshaOfferText(o, id) {
  let text = PantheonGoals.offerText(o) + (o.seenAt ? ' (on sale now; price read from your screen ' + formatLocal(o.seenAt) + ')' : '');
  if (o.when === 'baro' && ganeshaBaro) {
    text += ganeshaBaro.here ? (ganeshaBaro.has(id) ? ' (he is here now and has it, until ' + formatLocal(ganeshaBaro.to) + ')' : ' (he is here now, without it)')
      : ' (he is not here; next visit ' + formatLocal(ganeshaBaro.from) + ')';
  }
  return text;
}
async function loadGaneshaVendors() {
  ganeshaVendors = false; ganeshaPending.add('vendors');
  try { const a = await fetch('/data/wiki/vendors.json'); if (a.ok) { ganeshaVendorsFile = (await a.json()).data; ganeshaVendors = PantheonGoals.vendorIndex(ganeshaVendorsFile); } } catch (e) { ganeshaVendors = false; } finally { ganeshaPending.delete('vendors'); }
  return ganeshaVendors;
}

async function loadGaneshaGoals() {
  const turn = ganeshaGoalsTurn;
  try {
    const got = (await shared('/api/goals', () => api('/api/goals'))).goals || [];
    if (turn !== ganeshaGoalsTurn) return loadGaneshaGoals();   // the account was changed meanwhile: these are the other one's
    ganeshaGoals = got; ganeshaGoalsUnread = 0;
  } catch (e) {
    if (turn !== ganeshaGoalsTurn) return loadGaneshaGoals();
    if (!Array.isArray(ganeshaGoals)) ganeshaGoals = [];
    ganeshaMessage = plainProblem('Couldn\'t read your goals.', e);
    ganeshaGoalsRetry();
  }
  return ganeshaGoals;
}
// After a reading that failed: again in 5 s, then more slowly, up to once in 5 minutes, until it works.
function ganeshaGoalsRetry() {
  ganeshaGoalsUnread++;
  clearTimeout(ganeshaGoalsTimer);
  ganeshaGoalsTimer = setTimeout(() => {
    if (!ganeshaGoalsUnread) return;
    loadGaneshaGoals().then(() => { if (!ganeshaGoalsUnread) { ganeshaMessage = ''; ganeshaRedraw(); if (typeof seshatRedraw === 'function') seshatRedraw(); if (typeof linkSoonRedraw === 'function') linkSoonRedraw(); } });
  }, Math.min(300000, 5000 * Math.pow(3, ganeshaGoalsUnread - 1)));
}
function ganeshaRedraw() { if (typeof current !== 'undefined' && current === 'ganesha') { const main = document.getElementById('main'); swapMain(main, renderGanesha(), 'ganesha'); } }
const ganeshaShopAsked = { shops: false, list: '' };   // (s53) Ebisu's shop table and shopping list, asked for once from here
// A plain resource that the drop tables list is gathered, not built from its Foundry recipe. (BH2-003) Shared with
// Home's "Closest goals", so both pages count a goal the same way.
function ganeshaGathered(id) { const row = catalogueById && catalogueById.get(id); return !!(row && row.category === 'Resource' && dropIndex && PantheonDrops.sourcesFor(dropIndex, row.name).length); }
// (2026-12-18, the owner: "Offer marked, fill later") Gear Pantheon knows no way to get: DE's export has no recipe that
// makes it and no shop in vendors.json sells it (the Market's credit blueprints, MK1 weapons, quest rewards, some
// companions). It can be a goal, marked so, with no cost Pantheon would have to invent; owning it finishes it.
// (2026-12-18, "The new mods from this update are missing in Pantheon") A thing no drop table, shop or wiki line Pantheon
// has names (a mod from a new update before the tables catch up) stays in the list and says so, rather than reading as
// if it had no source at all.
const GANESHA_NO_SOURCE = 'Source not known yet: no drop table or shop Pantheon has lists it';
// (2026-12-22) A thing with no source found: when this build's drop tables were never downloaded (main.js dropsMissing),
// that is said instead of "no drop table lists it" or "No drop listed".
function ganeshaNoSource(blueprint) {
  if (typeof dropsMissing !== 'undefined' && dropsMissing) return 'Where it drops isn\u2019t known: this game build\u2019s drop tables aren\u2019t downloaded (Update game data now, in M\u00edmir)';
  return blueprint ? 'No drop listed: usually the Market, a dojo lab, a quest or a vendor' : GANESHA_NO_SOURCE;
}
const GANESHA_GEAR = /^(Warframe|Primary|Secondary|Melee|Companion|Companion weapon|Archwing|Arch-gun|Arch-melee|Necramech|Amp)$/;
const GANESHA_NO_WAY = 'No known way to get it yet';
// ("Any item can be a goal") Kinds of things that are never goals: places, tables, abilities and other things no one
// holds. Blueprints are left out too: a goal is the thing a blueprint builds.
const GANESHA_NOT_ITEM = /^(Blueprint|Star chart node|Reward table|Helminth ability|Mod set|Focus way|Nightwave act|Endo)$/;
// Kinds offered as goals even with no way Pantheon knows (marked so): what a player holds and counts. Others (cosmetics,
// relic refinements, quest keys) are offered only with a way to get them.
const GANESHA_HELD = /^(Warframe|Primary|Secondary|Melee|Companion|Companion weapon|Archwing|Arch-gun|Arch-melee|Necramech|Amp|Mod|Arcane|Resource|Component|Gear|Railjack weapon|Railjack avionic)$/;
// ("Any item can be a goal", 2026-12-18) Known now means any way Pantheon can follow (PantheonGoals.reachable): built,
// bought, sold (always or when Baro, an event or Nightwave has it), dropped, a quest's reward, with other gear, the
// Market's platinum or a trade price. What only the wiki's line describes, or what can no longer be got, stays unknown.
function ganeshaNoWay(id) {
  // Not known until the recipes, shops and wiki lines are read: nothing is decided while they are asked for or being read.
  if (!ganeshaIndex || ganeshaVendors === null || ganeshaAcqFile === null || ganeshaPending.has('vendors') || ganeshaPending.has('acq') || ganeshaPending.has('gameShops')) return false;
  return !PantheonGoals.reachable(ganeshaWays(id));
}
// How a thing is got, in a few words, for the "add a goal" list.
function ganeshaWayText(id) {
  const ways = ganeshaWays(id), has = k => ways.find(w => w.kind === k);
  if (has('build')) return '';
  if (has('buy')) return 'bought built from the Market';
  if (has('with')) return 'comes with ' + ganeshaOr(has('with').ids.map(ganeshaName));
  if (has('shop')) return 'sold, not built';
  if (has('quest')) return 'a quest reward (' + has('quest').quest + ')';
  if (has('drop')) return 'drops';
  if (has('vaulted')) return 'only in vaulted relics';
  if (has('baro')) return 'Baro Ki’Teer brings it';
  if (has('timed')) return 'sold only now and then (events, Nightwave)';
  if (has('plat')) return 'the Market, for platinum';
  if (has('trade')) return 'traded by players';
  const h = ways.find(w => w.kind === 'gone' || w.kind === 'how');
  return h ? (h.kind === 'gone' ? 'Can no longer be got' : 'Got another way (the wiki says how); the path is unknown') : GANESHA_NO_WAY;
}
// Whether a catalogue row is offered in "Add a goal".
// ("Offer marked, fill later") Gear with no recipe and no shop is offered too, marked.
// ("Read the wiki lines too") Gear the Market sells built counts as known.
// ("Any item can be a goal", 2026-12-18) Any thing a player can hold: every kind with a way Pantheon knows (dropped, a
// quest's reward, with other gear, Baro, Nightwave and the rest), and gear, mods, resources and the like without one,
// marked. Not offered: a part that only comes with a companion of its own name (a Predasite's claws) or goes into other
// gear (a Zaw's strike); a copy of something offered under the same name and kind with no way of its own (a Conclave
// copy, a second Grimoire); and, without a way, an orbiter decoration or display (offered like cosmetics, with a way).
let ganeshaTwins = null, ganeshaTwinsFor = null;
function ganeshaOffered(r) {
  if (!r || r.category === 'Blueprint') return false;
  const plain = PantheonGoals.plainId(r.id);
  // (What the Foundry builds is offered whatever its kind, as before: the Tauron Strikes are Focus ways.)
  if (ganeshaIndex && ganeshaIndex.byResult.has(plain)) return true;
  const ways = ganeshaWays(r.id);
  // (Kinds no one holds, such as reward tables or nodes, only when a shop sells something by that name, as before.)
  if (GANESHA_NOT_ITEM.test(r.category)) return ways.some(w => w.offer || w.kind === 'buy');
  // (A part a shop sells, or the Market sells built, is offered as before.)
  if (ganeshaPartOnly(r) && !ways.some(w => w.offer || w.kind === 'buy')) { const w = ways.find(x => x.kind === 'with'); if (!(w && w.ids.some(p => ganeshaName(p) !== r.name))) return false; }
  if (PantheonGoals.reachable(ways)) return true;
  if (!GANESHA_HELD.test(r.category) || /\/(ShipDecos|PhotoBooth)\//.test(r.id)) return false;
  // A copy: another row of this name and kind has a recipe or a way.
  if (typeof catalogue !== 'undefined' && catalogue && ganeshaTwinsFor !== catalogue) {
    ganeshaTwins = new Map();
    for (const x of catalogue) { const k = x.category + '|' + x.name; ganeshaTwins.set(k, (ganeshaTwins.get(k) || []).concat([x])); }
    ganeshaTwinsFor = catalogue;
  }
  const twins = ganeshaTwins && ganeshaTwinsFor === catalogue ? (ganeshaTwins.get(r.category + '|' + r.name) || []).filter(x => x !== r) : [];
  return !twins.some(x => (ganeshaIndex && ganeshaIndex.byResult.has(PantheonGoals.plainId(x.id))) || PantheonGoals.reachable(ganeshaWays(x.id)));
}
// A goal of a plan (PantheonGoals.plan) that is still open and has no known way to get it.
function ganeshaUnknownGoal(g) { return !!(g && g.goal && g.tree && !g.done && !g.coming && !g.tree.recipe && !g.tree.via && !g.tree.market && ganeshaNoWay(g.goal.item)); }
// A plan's "still to get" without what only the unknown goals ask for (their item has no known way or cost), and how
// many such goals there are. The goals' credits need no change: a goal with no recipe adds none.
function ganeshaKnownMissing(plan) {
  const unk = new Map();
  for (const g of (plan && plan.goals) || []) if (ganeshaUnknownGoal(g)) { const u = unk.get(g.tree.id) || { count: 0, goals: 0 }; u.count += g.tree.missing; u.goals++; unk.set(g.tree.id, u); }
  const missing = ((plan && plan.missing) || []).map(m => unk.has(m.id) ? Object.assign({}, m, { count: m.count - unk.get(m.id).count, goals: m.goals - unk.get(m.id).goals }) : m).filter(m => m.count > 0);
  let unknown = 0;
  for (const u of unk.values()) unknown += u.goals;
  return { missing, unknown };
}
// (BH3-033) The figures of one Omoikane counsel row (PantheonOmoikane.counsel's rows) in words: a goal with no known way
// shows "—" for what is still to get and its credits, and never the done look (it is not done, only not known).
// Returns { unknown, count ('—', '✓' or the number), word (after count), still (the table's cell), credits, full (the done look) }.
function ganeshaCounselFigures(r) {
  const unknown = !!(r && r.stage === 'unknown'), n = (r && r.missingKinds) || 0;
  return { unknown, count: unknown ? '—' : n ? String(n) : '✓', word: unknown ? ' no known cost' : n ? (n === 1 ? ' thing to get' : ' things to get') : ' nothing to get',
    still: unknown ? '—' : n ? n + (n === 1 ? ' thing' : ' things') : 'nothing',
    credits: unknown ? '—' : ganeshaNumber(r && r.credits) + (r && r.creditsShort ? ' (' + ganeshaNumber(r.creditsShort) + ' short)' : ''), full: !unknown && !n };
}
// (BH3-056) What a plan buys built from the Market (the goal itself, or a part inside a recipe: the Aklex's Lex), summed
// per thing: [{ id, count, credits, goals }] (most credits first). These are bought, not built, and are part of the
// goals' credits.
function ganeshaMarketBuys(plan) {
  const out = new Map();
  for (const g of (plan && plan.goals) || []) {
    if (!g || !g.tree || g.done) continue;
    const seen = new Set();
    const walk = n => { if (!n) return; if (n.market && n.missing > 0) { const m = out.get(n.id) || { id: n.id, count: 0, credits: 0, goals: 0 }; m.count += n.missing; m.credits += n.market.credits; if (!seen.has(n.id)) { m.goals++; seen.add(n.id); } out.set(n.id, m); return; } (n.children || []).forEach(walk); };
    walk(g.tree);
  }
  return [...out.values()].sort((a, b) => b.credits - a.credits);
}
// Said once wherever goals are summed: "1 goal with no known cost" (no recipe or shop Pantheon knows; the wiki may say how).
function ganeshaUnknownNote(n) { return n ? n + (n === 1 ? ' goal' : ' goals') + ' with no known cost' : ''; }
function ganeshaNewId() { let s = ''; for (let i = 0; i < 16; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]; return s; }
function ganeshaNumber(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
function ganeshaOr(list) { const a = (list || []).slice(); return a.length > 1 ? a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1] : a.join(''); }
function ganeshaName(id) {
  const row = typeof catalogueById !== 'undefined' && catalogueById && (catalogueById.get(id) || catalogueById.get(PantheonCodex.storeIdOf(id)));
  return row ? row.name : ((typeof guessedName === 'function' && guessedName(id)) || PantheonLabels.name(id));
}
// What a missing blueprint costs in credits, when buying it is the way to get it: { each }, or null. (2026-12-27: the
// goals' credits left out the 35,000 the Market asks for Rhino's.) The cheapest offer that is always there counts, as on
// the Buy tab, or the dojo's price for a blueprint researched there. No price for one that drops or that a quest gives,
// nor for one sold for standing or another currency.
function ganeshaBlueprintPrice(id) {
  const recipe = ganeshaIndex && ganeshaIndex.byId.get(id);
  if (!recipe) return null;
  const made = ganeshaName(PantheonGoals.plainId(recipe.resultType));
  if (typeof dropIndex !== 'undefined' && dropIndex && PantheonDrops.sourcesFor(dropIndex, ganeshaName(id)).some(s => s.kind !== 'Syndicate')) return null;
  if (typeof wiki !== 'undefined' && wiki && wiki.unlocks && PantheonGoals.questGiving(wiki.unlocks.quests, ganeshaName(id))) return null;
  const offer = ganeshaOffers(id).find(o => !o.when && !o.set && o.cost != null);
  if (offer) return offer.currency === 'credits' && offer.cost > 0 && !(offer.also || []).length ? { each: offer.cost } : null;
  const dojo = ganeshaResearch && ganeshaResearch[made] && ganeshaMarket && ganeshaMarket[made] ? Number(ganeshaMarket[made].bp) || 0 : 0;
  return dojo > 0 ? { each: dojo } : null;
}
// The price tables a plan's credits need, asked for once by any page that shows them; redraw runs as each comes in.
function ganeshaWantPrices(redraw) {
  if (ganeshaMarket === null) loadGaneshaMarket().then(redraw);
  if (ganeshaResearch === null) loadGaneshaResearch().then(redraw);
}
// Where a missing thing is sold: the first two offers (always-sold and cheapest first), as short text.
function ganeshaSold(id) {
  const offers = ganeshaOffers(id);
  // A blueprint a clan dojo researches (the Market does not sell those).
  const recipe = ganeshaIndex && ganeshaIndex.byId.get(id);
  const madeName = recipe ? ganeshaName(PantheonGoals.plainId(recipe.resultType)) : '';
  const lab = recipe && ganeshaResearch ? PantheonGoals.researchText(ganeshaResearch, madeName, ganeshaMarket && ganeshaMarket[madeName] ? ganeshaMarket[madeName].bp : 0) : '';
  if (!offers.length) return lab;
  return (lab ? lab + '; ' : '') + offers.slice(0, 2).map(o => ganeshaOfferText(o, id)).join('; ') + (offers.length > 2 ? '; and ' + (offers.length - 2) + ' more offer' + (offers.length === 3 ? '' : 's') : '');
}
// Where a missing thing comes from: where it is sold, then the first few drop sources by chance, as short text.
function ganeshaSources(id) {
  const sold = ganeshaSold(id);
  const dropped = ganeshaDrops(id);
  // ("Any item can be a goal") Then the other ways: what it comes with, a quest, the game's shop list, platinum, trading.
  const other = ganeshaIndex ? ganeshaOtherWays(id) : '';
  return [[sold, dropped].filter(Boolean).join('. Drops: '), other].filter(Boolean).join('. ');
}
function ganeshaDrops(id) {
  if (!dropIndex) return '';
  // (2026-12-27) A shop's line is left out once the shop list has the thing: "Sold by" says it already, with the vendor.
  const sold = ganeshaOffers(id).length > 0;
  const list = PantheonDrops.sourcesFor(dropIndex, ganeshaName(id)).filter(s => !(sold && s.kind === 'Syndicate')).sort((a, b) => (a.vaulted ? 1 : 0) - (b.vaulted ? 1 : 0) || (Number(b.chance) || 0) - (Number(a.chance) || 0));
  if (!list.length) return '';
  // (s52) Only vaulted relics hold it: said, since no mission gives those relics now.
  if (list.every(s => s.vaulted)) return 'only in vaulted relics, which no mission gives now (' + list.slice(0, 3).map(s => s.relic).filter((x, i, a) => a.indexOf(x) === i).join(', ') + '): trade for it or the relic, or wait for Varzia\'s Prime Resurgence';
  const text = list.slice(0, 3).map(s => s.where + (s.rotation ? ' (rotation ' + s.rotation + ')' : '') + (s.chance != null ? ' ' + (Math.round(Number(s.chance) * 100) / 100) + '%' : '')).join('; ');
  // (Index plan step 4) The name beside this text opens its item page, which lists every source.
  return text + (list.length > 3 ? '; and ' + (list.length - 3) + ' more (click its name for all)' : '');
}

// A goal's headline (plain pages, s38): where it stands in one line, one fact per part.
function ganeshaHeadline(g) {
  if (g.done) return 'You have it. Mark it finished, or raise the count.';
  if (g.coming) return 'Being built in the Foundry.';
  if (ganeshaUnknownGoal(g)) {
    const h = ganeshaHowTo(g.goal.item), mr = g.mastery.short ? ' · Needs Mastery Rank ' + g.mastery.needed + ' (you are ' + g.mastery.have + ')' : '';
    if (h && h.gone) return 'It can no longer be got: the wiki says only Founders had it' + mr + '. Pantheon counts no cost for it; owning it finishes the goal.';
    return (h ? 'Got another way: how is below' : GANESHA_NO_WAY) + mr + '. Pantheon shows no cost it cannot know; owning it finishes the goal.';
  }
  const bits = [];
  // ("Any item can be a goal") It comes with other gear: that gear is the path.
  if (g.tree && g.tree.via) bits.push('Comes with ' + ganeshaOr((g.tree.viaAll || [g.tree.via]).map(ganeshaName)) + ': owning ' + ((g.tree.viaAll || []).length > 1 ? 'one' : 'it') + ' finishes this goal');
  // Nothing builds it: it is got as it is (dropped, sold, a quest's reward); where from is on the path below.
  else if (g.tree && !g.tree.recipe && !g.tree.market && g.missing.length) bits.push('Get it as it is: ' + (ganeshaWayText(g.goal.item) || 'see the path below'));
  if (g.mastery.short) bits.push('Needs Mastery Rank ' + g.mastery.needed + ' (you are ' + g.mastery.have + ')');
  // ("Read the wiki lines too") Gear the Market sells built: a purchase, with no build.
  if (g.tree && g.tree.market) bits.push('Buy it built from the Market: ' + ganeshaNumber(g.tree.market.credits) + ' credits');
  else if (g.ready) bits.push('Ready to build: you have every part');
  else if (g.missing.length && (g.tree.recipe || g.tree.via)) bits.push(g.missing.length + (g.missing.length === 1 ? ' thing' : ' things') + ' to get');
  // (BH3-004) Parts the Market sells built are bought before the build: said, since they are not in hand.
  const toBuy = g.tree && !g.tree.market ? PantheonGoals.nextSteps(g.tree).buy || [] : [];
  if (toBuy.length) bits.push('Buy ' + toBuy.map(n => (n.missing > 1 ? ganeshaNumber(n.missing) + ' × ' : '') + ganeshaName(n.id)).join(', ') + ' built from the Market first');
  if (g.creditsShort) bits.push(ganeshaNumber(g.creditsShort) + ' credits short');
  if (g.seconds) bits.push(PantheonGoals.duration(g.seconds) + ' to build');
  return bits.join(' · ');
}

function renderGanesha() {
  const parts = [el('h1', {}, 'Ganesha'), el('p', { class: 'lead' }, 'Set goals and see what they take: what you have, what\'s missing, and where to get it.')];
  if (!gameFiles || !gameFiles.ExportRecipes || !catalogue) {
    parts.push(gameDataWaiting());
    return parts;
  }
  if (ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
  const index = ganeshaIndex;
  if (ganeshaVendors === null) loadGaneshaVendors().then(ganeshaRedraw);
  if (ganeshaMarket === null) loadGaneshaMarket().then(ganeshaRedraw);
  if (ganeshaAcqFile === null) loadGaneshaAcquisition().then(ganeshaRedraw);
  if (ganeshaBaro === null) loadGaneshaBaro().then(ganeshaRedraw);
  if (ganeshaResearch === null) loadGaneshaResearch().then(ganeshaRedraw);
  if (ganeshaGameShops === null) loadGaneshaGameShops().then(ganeshaRedraw);
  if (ganeshaGoals === null) { loadGaneshaGoals().then(ganeshaRedraw); parts.push(el('p', { class: 'dim' }, 'Reading your goals…')); return parts; }

  if (!account) parts.push(noAccountLine('No account loaded, so Pantheon counts everything as missing.'));
  if (ganeshaMessage) parts.push(plainStatus(ganeshaMessage));

  // Plan 22 (s48): the page is picture-led. A thing's picture by its game id (a quiet blank when the game has none).
  const pic = (id, size, label) => (typeof itemPicture === 'function' ? itemPicture(id, size, label) : null);
  // ---------- Add a goal ----------
  const box = el('input', { class: 'field', type: 'search', placeholder: 'Any item: a Warframe, a weapon, a mod, a resource…', 'aria-label': 'Find something to set as a goal', value: ganeshaSearch });
  const results = el('div', {});
  const drawResults = () => {
    const text = box.value.trim();
    if (text.length < 2) { results.replaceChildren(); return; }
    // (BH2-002) Every match, ranked as "Go to" ranks (the name itself, then names that start with the text), before the
    // first 12 are kept: in name order "Lex" never reached the list behind Aklex and its skins.
    const hits = PantheonGameData.rankByName(PantheonGameData.search(catalogue, text, 100000).filter(ganeshaOffered), text).slice(0, 12);
    if (!hits.length) { results.replaceChildren(el('p', { class: 'dim' }, 'Nothing you can hold matches "' + text + '", or Pantheon knows no way to get it.')); return; }
    results.replaceChildren(el('ul', { class: 'goal-hits' }, ...hits.map(r => el('li', {}, pic(r.id, 's', r.name), ' ', r.name + ' · ' + r.category + (index.byResult.has(PantheonGoals.plainId(r.id)) ? '' : ' · ' + ganeshaWayText(r.id)) + ' ',
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Set ' + r.name + ' as a goal', onclick: async () => {
        try { await postJson('/api/goals/save', { id: ganeshaNewId(), item: PantheonGoals.plainId(r.id), count: 1 }); ganeshaSearch = ''; ganeshaMessage = r.name + ' is now a goal.'; await loadGaneshaGoals(); }
        catch (e) { ganeshaMessage = plainProblem('Couldn\'t save the goal.', e); }
        ganeshaRedraw();
      } }, 'Set as a goal')))));
  };
  box.addEventListener('input', () => { ganeshaSearch = box.value; drawResults(); });
  // (s58, plan 39 D) The things on your in-game Market wishlist, offered as goals: none becomes a goal until you pick it.
  const goalIds = new Set(ganeshaGoals.map(g => g.item));
  const wished = ((account && account.wishlist) || []).map(w => PantheonGoals.plainId(w.id)).filter((id, i, a) => a.indexOf(id) === i && !goalIds.has(id));
  const wishBox = wished.length ? el('details', { class: 'diff section goal-wish' }, el('summary', {}, 'From your Market wishlist (' + wished.length + ')'),
    el('p', { class: 'dim' }, 'The things you marked in the game\'s Market. Pantheon does not set them as goals by itself: pick the ones you want.'),
    el('ul', { class: 'goal-hits' }, ...wished.slice(0, 40).map(id => el('li', {}, pic(id, 's', ''), ' ', ganeshaName(id) + ' ',
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Set ' + ganeshaName(id) + ' as a goal', onclick: async () => {
        try { await postJson('/api/goals/save', { id: ganeshaNewId(), item: id, count: 1 }); ganeshaMessage = ganeshaName(id) + ' is now a goal.'; await loadGaneshaGoals(); }
        catch (e) { ganeshaMessage = plainProblem('Couldn\'t save the goal.', e); }
        ganeshaRedraw();
      } }, 'Set as a goal'))))) : null;
  const addSection = el('section', { class: 'section' }, el('h2', {}, 'Add a goal'), box, results);
  drawResults();

  // ---------- The goals ----------
  const active = ganeshaGoals.filter(g => !g.done), finished = ganeshaGoals.filter(g => g.done);
  // A plain resource that the drop tables list is gathered, not built from its Foundry recipe.
  const gathered = ganeshaGathered;
  // The mastery rank a thing asks for, from the game data.
  const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
  const plan = PantheonGoals.plan(active, index, account, { gathered, masteryOf, bought: ganeshaBought, comesWith: ganeshaComesWith, blueprintPrice: ganeshaBlueprintPrice });
  const save = async (goal, change) => {
    try { await postJson('/api/goals/save', Object.assign({}, goal, change)); await loadGaneshaGoals(); ganeshaMessage = ''; } catch (e) { ganeshaMessage = plainProblem('Couldn\'t save the goal.', e); }
    ganeshaRedraw();
  };
  const move = async (goal, step) => {
    const ids = active.map(g => g.id), i = ids.indexOf(goal.id), j = i + step;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    try { ganeshaGoals = (await postJson('/api/goals/order', { ids: ids.concat(finished.map(g => g.id)) })).goals || ganeshaGoals; } catch (e) { ganeshaMessage = plainProblem('Couldn\'t move the goal.', e); }
    ganeshaRedraw();
  };
  // (Redesign, s57) Drag a goal by its picture onto another goal: it takes that goal's place in the order.
  const moveTo = async (fromId, toId) => {
    const ids = active.map(g => g.id), i = ids.indexOf(fromId), j = ids.indexOf(toId);
    if (i < 0 || j < 0 || i === j) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    try { ganeshaGoals = (await postJson('/api/goals/order', { ids: ids.concat(finished.map(g => g.id)) })).goals || ganeshaGoals; } catch (e) { ganeshaMessage = plainProblem('Couldn\'t move the goal.', e); }
    ganeshaRedraw();
  };
  const remove = async goal => {
    try { await postJson('/api/goals/delete', { id: goal.id }); await loadGaneshaGoals(); ganeshaMessage = 'Goal removed.'; } catch (e) { ganeshaMessage = plainProblem('Couldn\'t remove the goal.', e); }
    ganeshaRedraw();
  };

  const known = ganeshaKnownMissing(plan);
  const cards = plan.goals.map((g, i) => {
    const goal = g.goal, name = ganeshaName(goal.item), noWay = ganeshaUnknownGoal(g);
    const steps = g.tree ? PantheonGoals.nextSteps(g.tree) : { build: [], gather: [] };
    const state = ganeshaHeadline(g);
    const count = el('input', { class: 'field field-small', type: 'number', min: '1', max: '100000', value: String(goal.count), 'aria-label': 'How many of ' + name });
    count.addEventListener('change', () => save(goal, { count: Math.max(1, Math.min(100000, Math.round(Number(count.value) || 1))) }));
    const next = [];
    if (steps.build.length) next.push(el('p', {}, el('b', {}, 'You can build now: '), steps.build.map(n => ganeshaName(n.id) + (n.recipe.crafts > 1 ? ' ×' + n.recipe.crafts : '')).join(', ') + '.'));
    const open = !!ganeshaOpen[goal.id];
    const toggle = noWay ? null : el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(open), onclick: () => { ganeshaOpen[goal.id] = !open; ganeshaRedraw(); } }, open ? 'Hide what it takes' : 'Show what it takes');
    let table = null;
    if (open && g.tree) {
      table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'What it takes'), el('th', {}, 'Need'), el('th', {}, 'Have'), el('th', {}, 'Missing'), el('th', {}, 'Where from')));
      for (const row of PantheonGoals.rows(g.tree)) {
        const n = row.node;
        const where = n.missing <= 0 ? '' : n.via ? 'Comes with ' + ganeshaOr((n.viaAll || [n.via]).map(ganeshaName)) + ': get ' + ganeshaName(n.via) : n.market ? 'Buy it built from the Market: ' + ganeshaNumber(n.market.credits) + ' credits' : n.recipe ? 'Build it: ' + ganeshaNumber(n.recipe.credits) + ' credits, ' + PantheonGoals.duration(n.recipe.seconds) + (n.recipe.crafts > 1 ? ' each, ' + n.recipe.crafts + ' builds' : '')
          : (ganeshaSources(n.id) || ganeshaNoSource(n.blueprint)) + (n.alsoBuildable ? ' (the Foundry can also build it)' : '');
        table.append(el('tr', {}, el('td', {}, '   '.repeat(row.depth), itemPageName(n.id, ganeshaName(n.id), 's')), el('td', {}, ganeshaNumber(n.need)), el('td', {}, ganeshaNumber(n.have)),
          el('td', {}, n.missing > 0 ? ganeshaNumber(n.missing) : n.building ? 'in the Foundry' : '✓'), el('td', { class: 'dim' }, where)));
      }
    }
    // (s52) The guided path: the goal as numbered steps, with where you are.
    let pathBox = null;
    if (g.tree && !g.done && !noWay && PantheonGoals.path) {
      const lockCtx = { unlocks: wiki && wiki.unlocks, account, nameOf: ganeshaName, masteryRank: account && account.summary ? Number(account.summary.mr) : null,
        // (s58, plan 39 B) the slot the finished thing needs, from the account's slot bins
        slotFor: id => { const row = typeof catalogueById !== 'undefined' && catalogueById ? PantheonWatch.rowOf(catalogueById, id) : null; return row && account && account.summary ? PantheonAccount.slotFor(account.summary.slots, row.category) : null; } };
      const p = PantheonGoals.path(g, lockCtx), words = s => (s.kind === 'slot' ? 'Free or buy a slot: your ' + s.label + ' slots are full, and ' + ganeshaName(g.tree.id) + ' needs one' + (s.price ? ' (the market sells ' + (s.price.slots === 1 ? 'one' : s.price.slots) + ' for ' + s.price.platinum + ' platinum)' : '')
        : s.kind === 'mastery' ? 'Reach Mastery Rank ' + s.needed + (s.have != null ? ' (you are ' + s.have + ')' : '') + (s.quest ? ', which ' + s.quest + ' asks' : '')
        : s.kind === 'quest' ? 'Do the quest ' + s.name + (s.gives ? ': it gives the ' + s.gives + ' blueprint' : ' (it comes before the next quest)')
        : s.kind === 'junction' ? (s.resource ? 'Reach ' + ganeshaOr(s.planets) + ' on the Star Chart: ' + ganeshaName(s.resource) + ' drops only on planets you have not reached'
          : 'Open the ' + s.planets[0] + ' Junction on the Star Chart' + (s.quest ? ' (' + s.quest + ' asks it)' : ''))
        : s.kind === 'credits' ? 'Earn ' + ganeshaNumber(s.count) + ' more credits'
        : s.kind === 'with' ? ganeshaName(s.id) + ' comes with ' + ganeshaOr([s.from].concat(s.also || []).map(ganeshaName)) + ': owning ' + (s.also && s.also.length ? 'one' : 'it') + ' finishes this goal'
        : s.kind === 'wait' ? 'Wait for ' + ganeshaName(s.id) + ': it is in the Foundry'
        : s.kind === 'buy' ? 'Buy ' + (s.count > 1 ? ganeshaNumber(s.count) + ' \u00d7 ' : '') + ganeshaName(s.id) + ' built from the Market for ' + ganeshaNumber(s.credits) + ' credits'
        : s.kind === 'get' ? 'Get ' + (s.count > 1 ? ganeshaNumber(s.count) + ' \u00d7 ' : '') + ganeshaName(s.id) + (s.blueprint && !/blueprint/i.test(ganeshaName(s.id)) ? ' (blueprint)' : '')
        : 'Build ' + ganeshaName(s.id) + (s.count > 1 ? ' \u00d7' + s.count : '') + ' in the Foundry (' + ganeshaNumber(s.credits) + ' credits, ' + PantheonGoals.duration(s.seconds) + ')');
      const from = s => (s.kind === 'get' ? (ganeshaSources(s.id) || (s.blueprint ? 'usually the Market, a dojo lab, a quest or a vendor' : '')) : '');
      if (p.steps.length) pathBox = plainDetails('ganesha.path.' + goal.id, 'The path, step by step (' + p.steps.length + (p.steps.length === 1 ? ' step)' : ' steps)'),
        el('ol', { class: 'goal-path', 'data-goal-path': String(p.steps.length) }, ...p.steps.map((s, k) => el('li', { class: s.state === 'here' ? 'goal-path-here' : s.state === 'later' ? 'dim' : '' },
          s.id ? pic(s.id, 's', '') : null, ' ' + words(s) + (s.state === 'here' ? ' ' : ''), s.state === 'here' ? el('span', { class: 'badge' }, 'You are here') : null,
          s.state === 'now' && s.kind === 'build' ? el('span', { class: 'dim' }, ' (can be built now)') : null, from(s) ? el('div', { class: 'dim' }, from(s)) : null))),
        el('p', { class: 'dim' }, 'Each part comes after what goes into it. Greyed steps wait for the steps above them. ' + (wiki && wiki.unlocks && account ? 'Quests and junctions on the way come from the wiki and your account; syndicate ranks and other locks are not shown.' : 'Without an account Pantheon cannot tell which quests and junctions you have done, so the path leaves them out.')));
    }
    // How far along: of the things under the goal (blueprints, parts, resources), how many are already in hand.
    const under = g.tree && !noWay ? PantheonGoals.rows(g.tree).filter(r => r.depth > 0) : [];
    const inHand = under.filter(r => r.node.missing <= 0).length;
    const ring = typeof PantheonCharts !== 'undefined' && under.length ? PantheonCharts.scoreRing(inHand, under.length, { label: 'of ' + under.length + ' in hand', size: 64, digits: 0 }) : null;
    // What is still missing, as small pictures with counts (the first six; the table has them all).
    const lack = (noWay ? [] : g.missing || []).slice().sort((a, b) => (a.blueprint ? 0 : 1) - (b.blueprint ? 0 : 1));
    const chips = lack.length ? el('div', { class: 'need-chips', role: 'list', 'aria-label': 'Still to get for ' + name },
      ...lack.slice(0, 6).map(m => el('span', { class: 'need-chip', role: 'listitem' }, pic(m.id, 's', ''), ganeshaName(m.id) + (m.count > 1 ? ' ×' + ganeshaNumber(m.count) : ''))),
      lack.length > 6 ? el('span', { class: 'dim' }, 'and ' + (lack.length - 6) + ' more') : null) : null;
    // (s53, audit N11) A shop sells it: said on the goal, with a button that puts the ware on Ebisu's shopping
    // list or takes it off. The shop table and the list are Ebisu's own, read once when a goal card first needs them.
    let shopLine = null;
    try {
      if (!g.done && typeof PantheonShops !== 'undefined' && typeof ebisuShops !== 'undefined') {
        if (!ebisuShops && typeof ebisuWantShops === 'function' && !ganeshaShopAsked.shops) { const p = ebisuWantShops(); if (p) { ganeshaShopAsked.shops = true; p.then(ganeshaRedraw); } }
        const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
        if (meta && meta.key && typeof ebisuKeptStore === 'function' && ebisuList.wanted(meta.key) && ganeshaShopAsked.list !== meta.key) { ganeshaShopAsked.list = meta.key; ebisuList.load(meta.key).then(ganeshaRedraw); }
        const hits = ebisuShops ? PantheonShops.waresFor(goal.item, { table: ebisuShops }) : [];
        if (hits.length) {
          const h = hits[0], on = typeof ebisuOnList === 'function' && ebisuOnList(h.tag, h.ware);
          const seen = h.ware.cost == null && ebisuConfig && typeof ebisuReadIndex === 'function' ? PantheonShops.readPrice(h.ware, { tag: h.tag, name: h.shop }, ebisuReadIndex(), ebisuConfig, Date.now()) : null;
          const price = h.ware.cost != null && h.ware.currency ? ', for ' + ganeshaNumber(h.ware.cost) + ' ' + h.ware.currency : seen ? ', now for ' + PantheonShops.priceText({ options: [seen.parts] }) + ' (read from your screen)' : '';
          const button = meta && meta.key && typeof ebisuToggleList === 'function' ? el('button', { class: 'btn btn-quiet', type: 'button', 'data-goal-shop': on ? 'on' : 'off', 'aria-pressed': String(!!on),
            onclick: async () => { ganeshaMessage = (await ebisuToggleList(h.tag, h.ware)) ? '' : ebisuKeepProblem; ganeshaRedraw(); } }, on ? '\u2713 On your shopping list' : '+ Shopping list') : null;
          shopLine = el('p', { class: 'dim goal-shop' }, 'A shop sells ' + (/blueprint/i.test(h.ware.name || '') && !/blueprint/i.test(name) ? 'its blueprint' : 'it') + ': ' + h.shop + (h.ware.vendor ? ' (' + h.ware.vendor + ')' : '') + price +
            (hits.length > 1 ? ', and ' + (hits.length - 1) + (hits.length === 2 ? ' other place' : ' other places') : '') + '. ', button);
        }
      }
    } catch (e) { shopLine = null; }
    // (Redesign, s57) The figures of a goal as small cards: what is left to get, credits, build time, Foundry, mastery.
    const fig = (title, value, note) => el('div', { class: 'figure goal-fig' }, el('div', { class: 'figure-name' }, title), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
    // A goal with no known way shows only what is known of it (its mastery rank): no parts, credits or build time.
    const figs = noWay ? (g.mastery.needed > 0 ? el('div', { class: 'goal-figs' }, fig('Mastery', 'Rank ' + g.mastery.needed, g.mastery.short ? 'you are ' + g.mastery.have : g.mastery.have == null ? '' : 'you have it')) : null)
      : g.tree && !g.done ? el('div', { class: 'goal-figs' },
      g.tree.market ? null : fig('Still to get', String((g.missing || []).length), (g.missing || []).length ? 'things' : 'nothing'),
      fig('Credits', ganeshaNumber(g.credits), g.creditsShort ? ganeshaNumber(g.creditsShort) + ' short' : g.tree.market && !g.crafts ? 'to buy it built' : g.blueprintCredits ? 'builds and blueprints' : 'over ' + g.crafts + (g.crafts === 1 ? ' build' : ' builds')),
      g.seconds ? fig('Build time', PantheonGoals.duration(g.seconds), 'the longest chain') : null,
      g.building ? fig('In the Foundry', String(g.building), g.building === 1 ? 'part' : 'parts') : null,
      g.mastery.needed > 0 ? fig('Mastery', 'Rank ' + g.mastery.needed, g.mastery.short ? 'you are ' + g.mastery.have : g.mastery.have == null ? '' : 'you have it') : null) : null;
    const handle = el('div', { class: 'goal-side goal-handle', 'aria-description': active.length > 1 ? 'Drag onto another goal to put it in that place' : null }, pic(goal.item, 'l', name), ring);
    const card = el('section', { class: 'section goal-card' },
      handle,
      el('div', { class: 'goal-body' },
      el('h3', {}, (i + 1) + '. ' + name + (goal.count > 1 ? ' ×' + goal.count : '')),
      el('p', { role: 'status', class: 'goal-state' }, state),
      typeof todayParts === 'function' && g.tree && !g.done && !noWay ? todayParts(g.tree) : null,
      figs,
      chips,
      ...next,
      pathBox,
      // ("Read the wiki lines too") Where Pantheon has it from: the wiki's own line.
      !g.done && g.tree && g.tree.market && g.tree.market.text ? ganeshaWikiLine('From the wiki', g.tree.market.text) : null,
      noWay && ganeshaHowTo(goal.item) ? ganeshaWikiLine('How to get it', ganeshaHowTo(goal.item).text) : null,
      shopLine,
      !g.done && !noWay && typeof helpGoalLine === 'function' ? helpGoalLine(g.missing) : null,   // (social step 3, piece 11, help-goals.js) friends who can help
      ...(!g.done && ganeshaMarket && ganeshaMarket[name] && ganeshaMarket[name].plat ? [el('p', { class: 'dim' }, 'Or buy it ready-made in the Market: ' + ganeshaNumber(ganeshaMarket[name].plat * goal.count) + ' platinum.')] : []),
      el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'How many'), count, toggle,
        // (BH2-016) The first goal cannot go up, nor the last down.
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Move ' + name + ' up', disabled: i === 0 ? '' : null, onclick: () => move(goal, -1) }, 'Up'),
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Move ' + name + ' down', disabled: i >= active.length - 1 ? '' : null, onclick: () => move(goal, 1) }, 'Down'),
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Mark ' + name + ' finished', onclick: () => save(goal, { done: true }) }, 'Finished'),
        // (Plan 56) Ask the local AI about this goal (no button while the AI is off).
        typeof askAboutButton === 'function' ? askAboutButton({ kind: 'goal', name: name + (goal.count > 1 ? ' x' + goal.count : ''), facts: [{ what: 'State', value: state },
          { what: 'Known way to get it', value: noWay ? 'none known yet' : '' }, { what: 'Things still to get', value: noWay ? '' : (g.missing || []).length },
          { what: 'Missing', value: noWay ? '' : (g.missing || []).slice(0, 5).map(m => ganeshaName(m.id) + (m.count > 1 ? ' x' + m.count : '')).join(', ') },
          { what: 'Credits', value: noWay ? '' : g.credits || 0 }, { what: 'Credits short', value: noWay ? '' : g.creditsShort || 0 }, { what: 'Build time', value: g.seconds && !noWay ? PantheonGoals.duration(g.seconds) : '' }] }) : null,
        el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Remove the goal ' + name, onclick: () => remove(goal) }, 'Remove')),
      ...(table ? [el('div', { class: 'table-wrap' }, table)] : [])));
    if (active.length > 1 && typeof dragSource === 'function') {
      dragSource(handle, () => ({ goal: goal.id, name }));
      dropTarget(card, { cls: 'goal-drop', accept: what => !!what.goal && what.goal !== goal.id, drop: what => moveTo(what.goal, goal.id) });
    }
    return card;
  });
  // (Redesign, s57) The goals at a glance: how many, how many can be built now, credits needed against held.
  const summary = active.length ? (() => {
    const ready = plan.goals.filter(g => g.ready).length, unknownNote = ganeshaUnknownNote(known.unknown), longest = Math.max(0, ...plan.goals.map(g => g.seconds || 0));
    const need = plan.credits.needed, held = plan.credits.held || 0, share = need > 0 ? Math.min(1, held / need) : 1;
    return el('div', { class: 'hero' },
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Your goals'),
        el('div', { class: 'hero-num' }, el('b', {}, String(active.length)), el('span', {}, ready ? ready + ' ready to build or buy' : 'none ready to build or buy yet')),
        el('div', { class: 'hero-sub' }, known.missing.length + (known.missing.length === 1 ? ' thing' : ' things') + ' still to get' + (longest ? ' \u00b7 the longest build ' + PantheonGoals.duration(longest) : '')),
        unknownNote ? el('div', { class: 'hero-sub', 'data-goal-unknown': String(known.unknown) }, unknownNote + ': ' + (known.unknown === 1 ? 'it adds' : 'they add') + ' nothing to these sums') : null),
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Credits for every build and purchase'),
        el('div', { class: 'hero-num' }, el('b', {}, ganeshaNumber(need)), el('span', {}, plan.credits.short ? ganeshaNumber(plan.credits.short) + ' short' : 'you have enough')),
        el('div', { class: 'meter', role: 'img', 'aria-label': 'You have ' + Math.round(share * 100) + '% of the credits' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' })),
        el('div', { class: 'hero-sub' }, 'You have ' + ganeshaNumber(held))));
  })() : null;
  // (Plan 56) The numbers at the top, for the assistant's card of this page.
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('ganesha', { numbers: active.length ? [{ what: 'Ready to build or buy', value: plan.goals.filter(g => g.ready).length },
    { what: 'Things still to get', value: known.missing.length }, { what: 'Credits for every build and purchase', value: plan.credits.needed }, { what: 'Credits short', value: plan.credits.short || 0 }] : [] });
  const goalsTab = [addSection, el('section', { class: 'section' }, el('h2', {}, 'Your goals'), summary,
    active.length ? el('p', { class: 'dim' }, 'The top goal gets your resources first. Drag a goal by its picture onto another to put it in that place, or use Up and Down.')
      : el('p', { class: 'dim' }, 'No goals yet. Find something above and set it as a goal.'),
    ...cards), wishBox];
  // The wishlist comes after the goals, open only while there are none.
  if (wishBox && !active.length) wishBox.open = true;
  let missingTab = [el('p', { class: 'dim' }, active.length ? 'Nothing is missing: every goal can be built or bought with what you own.' : 'Nothing to get yet: set a goal first.')];
  let buyTab = [el('p', { class: 'dim' }, 'Nothing still missing is always for sale in a shop.')];
  let finishedTab = [el('p', { class: 'dim' }, 'No finished goals yet. "Finished" on a goal moves it here.')];

  // ---------- Everything still missing ----------
  if (known.missing.length || plan.credits.needed) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Still to get'), el('th', {}, 'How many'), el('th', {}, 'For'), el('th', {}, 'Where from')));
    for (const m of known.missing.slice(0, 200)) {
      t.append(el('tr', {}, el('td', {}, itemPageName(m.id, ganeshaName(m.id), 's')), el('td', {}, ganeshaNumber(m.count)), el('td', {}, m.goals + (m.goals === 1 ? ' goal' : ' goals')),
        el('td', { class: 'dim' }, ganeshaSources(m.id) || ganeshaNoSource(m.blueprint))));
    }
    // (Redesign, s57) Each thing still to get as a card: its picture, how many, for how many goals, where from.
    // (Review 0.1.92, #10) Drop tables never downloaded: the cards say so too, as the table beside them does.
    const whereOf = m => (m.goals > 1 ? 'for ' + m.goals + ' goals · ' : '') + (ganeshaSources(m.id) || (typeof dropsMissing !== 'undefined' && dropsMissing ? ganeshaNoSource(m.blueprint)
      : m.blueprint ? 'usually the Market, a dojo lab, a quest or a vendor' : 'source not known yet'));
    const missCards = el('div', { class: 'miss-cards no-names' }, ...known.missing.slice(0, 120).map(m => el('div', { class: 'figure miss-card', title: ganeshaName(m.id) + ': ' + whereOf(m) },
      el('span', { class: 'miss-pic' }, pic(m.id, 'm', '')),
      el('div', { class: 'figure-name' }, ganeshaName(m.id)),
      el('div', { class: 'figure-value' }, '\u00d7' + ganeshaNumber(m.count)),
      el('div', { class: 'figure-note miss-where' }, whereOf(m)))));
    missingTab = [el('section', { class: 'section' }, el('h2', {}, 'Everything still missing'),
      el('p', {}, 'Credits: ' + ganeshaNumber(plan.credits.needed) + ' needed · you have ' + ganeshaNumber(plan.credits.held) + (plan.credits.short ? ' · ' + ganeshaNumber(plan.credits.short) + ' short' : ' · enough')),
      known.unknown ? el('p', { class: 'dim' }, ganeshaUnknownNote(known.unknown) + ': not listed here.') : null,
      known.missing.length ? missCards : el('p', { class: 'dim' }, 'Nothing is missing: every goal can be built or bought with what you own.'),
      known.missing.length ? plainDetails('ganesha.missingTable', 'As a table', el('div', { class: 'table-wrap' }, t)) : null)];
  }

  // ---------- Buying what is sold ----------
  const buy = PantheonGoals.purchases(plan, ganeshaOffers, account);
  // (BH3-056) What the goals buy built from the Market: listed first, since it is part of the goals' credits.
  const marketBuys = ganeshaMarketBuys(plan);
  const marketSection = marketBuys.length ? el('section', { class: 'section', 'data-goal-market-buys': String(marketBuys.length) }, el('h2', {}, 'Bought built from the Market'),
    el('p', { class: 'dim' }, 'Nothing builds these: the Market sells them for credits, and their credits are counted in your goals\' credits.'),
    el('ul', { class: 'goal-hits' }, ...marketBuys.map(m => el('li', {}, pic(m.id, 's', ''), ' ', ganeshaName(m.id) + (m.count > 1 ? ' ×' + ganeshaNumber(m.count) : '') + ': ' + ganeshaNumber(m.credits) + ' credits' + (m.goals > 1 ? ' (for ' + m.goals + ' goals)' : ''))))) : null;
  if (marketSection) buyTab = [marketSection];
  if (buy.lines.length) {
    const bt = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Currency'), el('th', {}, 'Cost'), el('th', {}, 'You have'), el('th', {}, 'Rank')));
    for (const t of buy.totals) {
      const rank = !t.rank ? '' : t.rank.have >= t.rank.needed ? 'Rank ' + (t.rank.title || t.rank.needed) + ' needed: you have it' : 'Needs rank ' + (t.rank.title || t.rank.needed) + ' (' + t.rank.needed + ') · you are rank ' + t.rank.have;
      bt.append(el('tr', {}, el('td', {}, t.shop ? t.shop + ' standing' : t.currency), el('td', {}, ganeshaNumber(t.amount)),
        el('td', {}, t.held == null ? 'not known' : ganeshaNumber(t.held) + (t.short ? ' (' + ganeshaNumber(t.short) + ' short)' : '')), el('td', { class: 'dim' }, rank)));
    }
    const lt = el('ul', { class: 'goal-hits' }, ...buy.lines.slice(0, 60).map(l => el('li', {}, pic(l.id, 's', ''), ' ', ganeshaName(l.id) + (l.count > 1 ? ' ×' + ganeshaNumber(l.count) : '') + ': ' + ganeshaOfferText(l.offer, l.id).replace(/^Sold by /, '') + (l.count > 1 ? ' each' : ''))));
    // (Redesign, s57) Each currency as a card: what it all costs, and a bar of how much of it you have.
    const costCards = el('div', { class: 'figures' }, ...buy.totals.map(t => {
      const share = t.held == null || !(t.amount > 0) ? null : Math.min(1, t.held / t.amount);
      return el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, t.shop ? t.shop + ' standing' : t.currency), el('div', { class: 'figure-value' }, ganeshaNumber(t.amount)),
        share == null ? el('div', { class: 'figure-note' }, 'what you have is not known') : el('div', { class: 'meter', role: 'img', 'aria-label': 'You have ' + Math.round(share * 100) + '%' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' })),
        el('div', { class: 'figure-note' }, (t.held == null ? '' : 'you have ' + ganeshaNumber(t.held) + (t.short ? ' \u00b7 ' + ganeshaNumber(t.short) + ' short' : '')) + (t.rank && t.rank.have < t.rank.needed ? ' \u00b7 needs rank ' + (t.rank.title || t.rank.needed) : '')));
    }));
    buyTab = [marketSection, el('section', { class: 'section' }, el('h2', {}, 'Or buy what\'s always for sale'),
      el('p', { class: 'dim' }, 'Buying is optional: many of these also drop. Each is at its cheapest shop price. A blueprint you can only buy for credits is in your goals\' credits already.'),
      costCards, lt, plainDetails('ganesha.buyTable', 'Costs as a table', el('div', { class: 'table-wrap' }, bt)))];
  }

  // ---------- Finished ----------
  if (finished.length) {
    finishedTab = [el('section', { class: 'section' }, el('h2', {}, 'Finished'), el('ul', { class: 'goal-hits' }, ...finished.map(goal => el('li', {}, pic(goal.item, 's', ''), ' ', ganeshaName(goal.item) + (goal.count > 1 ? ' ×' + goal.count : '') + ' ',
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => save(goal, { done: false }) }, 'Make it a goal again'), ' ',
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => remove(goal) }, 'Remove')))))];
  }
  // The page's five sub-tabs (plan 22); the open one is remembered.
  if (typeof subTabs === 'function') parts.push(subTabs('ganesha', [
    { id: 'goals', label: 'Goals', count: active.length, draw: () => [clearSelection('ganesha')].filter(Boolean).concat(goalsTab) },
    { id: 'missing', label: 'Missing', count: known.missing.length, draw: () => missingTab },
    { id: 'drops', label: 'Drops', draw: () => dropTrackTab(known.missing) },   // (2026-12-25) droptrack-ui.js
    { id: 'buy', label: 'Buy', count: buy.lines.length + marketBuys.length, draw: () => buyTab.filter(Boolean) },
    { id: 'finished', label: 'Finished', count: finished.length, draw: () => finishedTab }]));
  else parts.push(...goalsTab, ...missingTab, ...buyTab.filter(Boolean), ...finishedTab);
  parts.push(plainDetails('ganesha.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'What Ganesha counts: the game\'s own recipes (blueprint, parts, credits, build time), the price of a blueprint that is only sold for credits, what your account holds, and the drop tables and the wiki\'s shop pages for where a missing thing drops or is sold.'),
    el('p', { class: 'dim' }, 'Goals are served in order: the first takes what it needs from what you own, the next takes from what is left, so nothing is counted twice. Build time is the longest chain of builds, since a part has to finish before what it goes into.'),
    el('p', { class: 'dim' }, 'Buying: each thing still missing that a shop always sells is priced at its cheapest always-sold offer. Offers that come and go (Baro, events, rotations) are shown but left out of the sums.'),
    el('p', { class: 'dim' }, 'Any item can be a goal, by the way it is really got: built, bought from the Market, sold in a shop (Baro, events and Nightwave only when they have it), dropped (where is shown), a quest\'s reward, or with other gear (a sentinel\'s weapon comes with the sentinel: owning that finishes the goal). Platinum and trade prices are shown, not added up.'),
    el('p', { class: 'dim' }, 'Where Pantheon\'s data says nothing, the wiki\'s own line is shown and the path is unknown: such a goal adds nothing to the sums. Gear that can no longer be got (Founders) says so.'),
    el('p', { class: 'dim' }, 'Not counted yet: how long gathering takes, and what a quest has to unlock first.')));
  return parts;
}

// Plan 22 rule 2: every goal's "what it takes" table closed again, and nothing typed in the add box.
function ganeshaClear() { ganeshaOpen = {}; ganeshaSearch = ''; ganeshaRedraw(); }
if (typeof clearPlace === 'function') clearPlace({
  id: 'ganesha', page: 'ganesha', label: 'Ganesha: the goals whose details are open, and the add box',
  picked: () => Object.values(ganeshaOpen || {}).some(Boolean) || !!String(ganeshaSearch || '').trim(),
  clear: ganeshaClear,
  pick: async () => {
    show('ganesha');
    await new Promise(r => setTimeout(r, 400));
    clearSweepTab(/^Goals/i);
    if (ganeshaGoals && ganeshaGoals.length) ganeshaOpen[ganeshaGoals[0].id] = true; else ganeshaSearch = 'braton';
    ganeshaRedraw();
  }
});

// (Plan 56) Ganesha's context card for the assistant (app/js/engine/page-context.js): the goals in order, the add box.
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('ganesha', () => {
  const g = ganeshaGoals || [], open = g.filter(x => !x.done);
  return { title: 'Ganesha (goals)', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('ganesha') : '', filters: [{ what: 'Add-a-goal box', value: ganeshaSearch }],
    numbers: [{ what: 'Open goals', value: open.length }, { what: 'Finished goals', value: g.length - open.length }],
    notes: open.length ? ['Open goals, first first: ' + open.slice(0, 8).map(x => ganeshaName(x.item) + (x.count > 1 ? ' x' + x.count : '')).join(', ') + '.'] : [] };
});
