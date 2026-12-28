// Hephaestus for Warframes (workshop stage "Hephaestus for Warframes"; plan 22 step 4): a Warframe build page beside
// the weapon one. Pick a Warframe; put mods, an aura and an Exilus mod in its slots, arcanes, Archon shards, a
// Helminth ability and invigorations; see its capacity on the Warframe's real slot polarities and what the build does
// (the Warframe planner's own measures: PantheonFramePlanner.measure, its survival, uptime and ability cards).
// A build the Warframe planner suggests can be opened here, changed and saved.
// The tab's pages (subTabs 'hephaestus.frame'): the Warframe's upgrades, one for each thing it carries (exalted weapons,
// Brysko's Laika and her weapon, another body), what the build does, and the appearance.
// Saved Warframe builds are kept by the helper in their own file, frame-builds.json, beside the weapon builds'
// builds.json (GET /api/framebuilds, POST /api/framebuilds/save and /delete; helper/Pantheon.Builds.psm1).
// Uses main.js (el, account, wiki, loadWiki, plainDetails), hephaestus.js (buildForgeIndex, saved slot polarities),
// frame-planner-ui.js (framePlannerFrames, frameSlotPolarities, framePlannerCtx, framePlannerCandidates) and blocks.js.
'use strict';

const FRAME_SHARD_SLOTS = 5;
const frameForge = {
  frameId: '', buildId: '', name: '',
  mods: new Array(8).fill(null), aura: null, exilus: null, arcanes: [null, null],   // each { id, rank } or null
  shards: new Array(FRAME_SHARD_SLOTS).fill(null),                                    // each { colour, stat, tauforged } or null
  helminth: null,                                                                     // { ability, slot } or null
  invigorations: { offense: '', utility: '' },
  polarities: { mods: new Array(8).fill(''), aura: '', exilus: '' }, polaritiesFrom: 'none',
  aurab: null,       // the second aura of a Warframe with two aura slots (Jade): { id, rank } or null
  // The configs of what the Warframe carries besides itself (its exalted weapons, its other body), by game id:
  // { mods x8, aura, exilus, polarities { mods, aura, exilus }, from, open, config } (frameForgeExtra).
  extras: {},
  ownedOnly: null,   // "Only what I own": null = on when an account is loaded
  config: null,      // which of your own configs is open (its number), or null
  open: null,        // the slot whose configuration overlay is open (a build grid slot key), or null
  openPage: '',      // the page of the tab to open at the next drawing ('mods', 'does', 'look' or frameItemPage(id)); '' = the one it was on
  lookOf: '',        // whose appearance the Appearance page shows: the game id of something the Warframe carries, '' = the Warframe
  message: ''
};
// Polarities Pantheon placed itself (the Warframe's own from the wiki, your Forma from the account) follow the mods as
// they are put in; once you set one, open a build or have a remembered correction, they stay as they are.
const FRAME_AUTO_POLARITIES = ['wiki', 'account', 'none'];
let frameForgeWrap = null;
let frameBuilds = null;   // the saved Warframe builds from the helper, newest first; null = not asked yet
async function loadFrameBuilds() {
  try { frameBuilds = (await api('/api/framebuilds')).builds || []; readDone('frameBuilds', true); }
  catch (e) { frameBuilds = frameBuilds || []; frameForge.message = 'Couldn\'t read your saved Warframe builds.'; readDone('frameBuilds', false, async () => { await loadFrameBuilds(); if (!readFailed('frameBuilds')) { frameForge.message = ''; readShow('hephaestus'); } }); }
}

function frameForgeFrame() { return frameForge.frameId ? framePlannerFrames().find(f => f.id === frameForge.frameId) || null : null; }
function frameForgeEmpty() {
  Object.assign(frameForge, { buildId: '', name: '', notes: '', mods: new Array(8).fill(null), aura: null, exilus: null, arcanes: [null, null],
    shards: new Array(FRAME_SHARD_SLOTS).fill(null), helminth: null, invigorations: { offense: '', utility: '' }, config: null, open: null, message: '', aurab: null, extras: {}, swapped: false,
    openPage: 'mods', lookOf: '' });
}
// The config of one thing the Warframe carries (made empty the first time it is asked for).
function frameForgeExtra(id) {
  // (arcanes: another body's own two arcanes; helminth: a brother's own Helminth ability; an exalted weapon has `arcane`.)
  return frameForge.extras[id] || (frameForge.extras[id] = frameExtraEmpty());
}
function frameExtraEmpty() {
  return { mods: new Array(8).fill(null), aura: null, exilus: null, arcane: null, arcanes: [null, null], helminth: null, stance: null,
    polarities: { mods: new Array(8).fill(''), aura: '', exilus: '', stance: '' }, from: 'none', open: null, config: null };
}

// ---- What a Warframe carries (exalted weapons, a companion of its own and that companion's weapon, another body) ----
// Each has a page of its own on the Warframe tab, and comes on with the config you use (asked: "It shouldn't load blank").
// The page's id in the row of pages, from the thing's game id.
function frameItemPage(id) { return 'item-' + String(id || '').split('/').pop().toLowerCase().replace(/[^a-z0-9]+/g, '-'); }
// The things themselves (PantheonAbilities.associated), with DE's own list of the Warframe's exalted items and the
// companions' export: Brysko's Corecracker, his hound Laika and her Stena-Zix.
function frameForgeCarried(f) {
  if (!f || !wiki || !wiki.abilities) return [];
  const de = forgeList('ExportWarframes').find(z => z && z.uniqueName === f.id);
  return PantheonAbilities.associated(wiki.abilities, Object.assign({}, f, { exalted: de && Array.isArray(de.exalted) ? de.exalted : [] }), forgeList('ExportWeapons').concat(forgeList('ExportSentinels')));
}
// Your copy of one of them, or null.
function frameCarriedOwn(id) { return (typeof account !== 'undefined' && account && Array.isArray(account.arsenal) ? account.arsenal.find(a => a.type === id) : null) || null; }
// An exalted weapon's record as the bench takes it (its kind of weapon from the wiki's slot). A companion's weapon
// DE's export leaves out (Laika's Stena-Zix) brings its own record.
function frameCarriedWeapon(x) {
  const e = forgeList('ExportWeapons').find(z => z.uniqueName === x.id) || x.record || null;
  return { listed: e, weapon: Object.assign({}, e || { name: x.name, uniqueName: x.id }, { productCategory: { Primary: 'LongGuns', Secondary: 'Pistols', Melee: 'Melee' }[x.slot] }) };
}
// A carried companion as PantheonCompanion takes it: a Hound as the Companion tab's Hounds are kept; a beast (Khora's
// Venari) as DE's own record, known by its `venari` mark.
function frameCarriedCompanion(x) {
  return Object.assign({ name: x.name, uniqueName: x.id, health: x.health, shield: x.shield, armor: x.armor }, x.robot ? { productCategory: 'MoaPets', robot: x.robot } : { productCategory: 'SpecialItems', venari: !!x.venari });
}
// The class of stance an exalted weapon's own stance slot takes (Garuda's Talons; a beast's claws take a posture), or
// null; and whether a stance goes in it (DE: a posture is a Claws stance of polarity AP_PRECEPT).
function frameCarriedStanceClass(x) {
  if (x.kind !== 'weapon') return null;
  if (x.posture) return 'Claws';
  return x.slot === 'Melee' && !PantheonCapacity.builtInStance(x.name, wiki.stances) ? PantheonCapacity.exaltedStanceClass(x.name) : null;
}
function frameCarriedStanceFits(x, m) { return !!m && m.compatName === frameCarriedStanceClass(x) && (x.posture ? m.polarity === 'AP_PRECEPT' : m.polarity !== 'AP_PRECEPT'); }
// One of your configs of a carried thing onto its page. bodies: the two brothers' names, for a Warframe of two bodies.
// (x.stateId: with the brothers swapped, the body on the page is the first one, kept under the other's key.)
// into: read it into this instead of the page's own (frameExtraEmpty(), for the Loadout tab and a shared loadout).
function frameForgeCarriedConfig(idx, x, cfg, bodies, into) {
  const st = into || frameForgeExtra(x.stateId || x.id), top = PantheonBlocks.maxRank;
  const ref = (slot, byId, fits) => { const m = slot && byId.get(slot.type); return m && (!fits || fits(m)) ? { id: m.uniqueName, rank: Math.min(Number(slot.rank) || 0, top(m)) } : null; };
  if (x.kind === 'companion') {
    // A companion's ten slots, in the game's order: the account reads all ten in reverse of the file (account.js
    // `equipped`); anything past them is kept in `extra`.
    // (A build from a friend's loadout: its ninth and tenth mods are in `extra`, PantheonLoadout.configOf.)
    const c = frameCarriedCompanion(x), all = (cfg.mods || []).concat(cfg.fromLink ? cfg.extra || [] : []).slice(0, 10);
    while (all.length < 10) all.push(null);
    st.mods = all.map(z => ref(z, idx.modById, m => PantheonCompanion.modFits(m, c)));
  } else if (x.kind === 'body') {
    frameForgeBodyConfig(idx, st, cfg);
    if (!bodies) st.helminth = null;
  } else {
    // Past the eight mods the layout is not known: an Exilus mod is told by being one, a stance (or a beast's posture)
    // by being one, and an arcane by its path wherever it sits: the first that fits the weapon.
    const w = frameCarriedWeapon(x).weapon, rest = [cfg.aura, cfg.exilus].concat(cfg.extra || []).filter(Boolean);
    st.mods = Array.from({ length: 8 }, (_, i) => ref((cfg.mods || [])[i], idx.modById));
    st.aura = null;
    st.exilus = ref(rest.find(s => { const m = idx.modById.get(s.type); return m && m.isUtility; }), idx.modById);
    st.arcane = ref((cfg.arcanes || []).find(a => { const d = idx.arcaneById.get(a.type); return d && PantheonWeapon.arcaneFits(d, w); }), idx.arcaneById);
    if (frameCarriedStanceClass(x)) st.stance = ref([cfg.stance].concat(rest).filter(Boolean).find(s => frameCarriedStanceFits(x, idx.stanceById.get(s.type))), idx.stanceById);
  }
  st.config = cfg.config; st.from = 'none'; st.note = '';
}
// Which of your configs of a carried thing goes with this Warframe config: { cfg (null: that config has nothing fitted
// in the game), words (where it came from) }, or null when nothing of yours says. In this order: the loadout on the
// Loadout tab, one of your in-game loadouts with this Warframe on this config (the one you have on first), the config
// with the same letter, the first one with mods.
function frameCarriedChoice(x, own, cfg) {
  const low = v => String(v || '').toLowerCase(), letter = n => CONFIG_LETTERS[n] || String(n + 1);
  if (typeof forgeLoadoutLoad === 'function') {
    forgeLoadoutLoad();
    const slots = (forgeLoadout.lo && forgeLoadout.lo.slots) || {}, fs = slots.frame;
    if (fs && (own ? low(fs.itemId) === low(own.id) : !fs.itemId) && (!cfg || fs.config == null || fs.config === cfg.config)) {
      for (const slot of PantheonLoadout.EXALTED) {
        const t = slots[slot] ? forgeLoadoutThing(slot) : null;
        if (!t || t.type !== x.id || (t.s.config == null && !t.s.build)) continue;   // (no config named: the rules below)
        const c = forgeLoadoutCfgOf(t), said = forgeLoadout.lo.name ? 'the loadout “' + forgeLoadout.lo.name + '”' : 'the loadout';
        if (c) return { cfg: c, words: c.fromLink ? 'The mods ' + said + ' brought with it.' : 'Config ' + letter(c.config) + ', from ' + said + '.' };
        if (t.s.config != null) return { cfg: null, words: 'In ' + said + ' it is on config ' + letter(t.s.config) + ', which has nothing fitted in the game.' };
      }
    }
  }
  const mine = frameCarriedOwn(x.id), builds = (mine && Array.isArray(mine.builds) ? mine.builds : []).filter(Boolean);
  if (!own || !mine) return null;
  const said = PantheonLoadout.carriedConfig(account.presets, own.id, cfg ? cfg.config : null, mine.id);
  if (said) {
    const c = builds.find(b => b.config === said.config) || null, n = letter(said.config);
    return { cfg: c, words: c ? 'Config ' + n + ', as your in-game loadout “' + said.name + '” uses it.' : 'Your in-game loadout “' + said.name + '” has it on config ' + n + ', which has nothing fitted.' };
  }
  const c = (cfg && builds.find(b => b.config === cfg.config)) || builds[0] || null;
  return c ? { cfg: c, words: 'Config ' + letter(c.config) + ' of yours: no in-game loadout with this Warframe config says which one goes with it.' } : null;
}
// Every carried thing gets the config that goes with the Warframe's (own: your copy, cfg: its config; either may be
// null). What a saved build already set stays.
function frameForgeFillCarried(idx, f, own, cfg) {
  const row = (wiki && wiki.abilities && wiki.abilities.frames[f.name]) || {}, bodies = Array.isArray(row.bodies) && row.bodies.length === 2 ? row.bodies : null;
  for (const x of frameForgeCarried(f)) {
    const has = frameForge.extras[x.id];
    if (has && (has.mods.some(Boolean) || has.exilus || has.aura || has.arcane)) continue;
    const got = frameCarriedChoice(x, own, cfg);
    if (!got) continue;
    if (got.cfg) frameForgeCarriedConfig(idx, x, got.cfg, bodies);
    frameForgeExtra(x.id).note = got.words;
  }
}
// A Warframe picked by name: one of yours comes on with the config your in-game loadouts use (else its first), and what
// it carries with theirs; any other comes on empty.
function frameForgePickOwn(id) {
  frameForgePick(id);
  const f = frameForgeFrame(), own = f && wiki ? framePlannerOwnedFrame(f.name) : null;
  if (!own) return;
  const idx = buildForgeIndex(), cfg = forgeUsedConfig(own);
  if (!cfg) { frameForgeFillCarried(idx, f, own, null); return; }
  const notes = frameForgeFromConfig(idx, f, own, cfg);
  frameForge.message = notes.length ? 'Left out: ' + notes.join('; ') + '.' : '';
}
// Swap brothers (a Warframe of two bodies: Sirius & Orion): the bench and the other body's config change places
// (mods, aura, Exilus, the two arcanes, the Helminth ability, the slot polarities, the open config), and
// frameForge.swapped says the second body is the one on the bench. Each brother has his own of all of those (the
// owner, 2026-11-26); only the Archon shards are the pair's and stay. otherId: the other body's game id.
function frameForgeSwapBodies(otherId) {
  const st = frameForgeExtra(otherId), p = frameForge.polarities || {}, eight = a => { const out = (a || []).slice(0, 8).map(v => v || ''); while (out.length < 8) out.push(''); return out; };
  const two = a => [(a || [])[0] || null, (a || [])[1] || null];
  const mine = { mods: frameForge.mods, aura: frameForge.aura, exilus: frameForge.exilus, config: frameForge.config, arcanes: two(frameForge.arcanes), helminth: frameForge.helminth || null, polarities: { mods: eight(p.mods), aura: p.aura || '', exilus: p.exilus || '' } };
  frameForge.mods = st.mods; frameForge.aura = st.aura; frameForge.exilus = st.exilus; frameForge.config = st.config;
  frameForge.arcanes = two(st.arcanes); frameForge.helminth = st.helminth || null;
  frameForge.polarities = { mods: eight(st.polarities.mods), aura: st.polarities.aura || '', exilus: st.polarities.exilus || '', aurab: p.aurab || '' };
  Object.assign(st, mine, { from: 'changed', open: null, arcane: null });
  frameForge.polaritiesFrom = 'changed'; frameForge.open = null; frameForge.swapped = !frameForge.swapped;
}
// (s52) One of a body's own configs (the account's config of the second brother, a special item in the game) into
// `target`: the bench itself (frameForge, while that brother is the one shown) or his state below it. Past the eight
// mods the layout is not known: an aura is told by being one, an Exilus mod by being one.
function frameForgeBodyConfig(idx, target, cfg) {
  const B = PantheonBlocks, ref = (slot, byId) => { const m = slot && byId.get(slot.type); return m ? { id: m.uniqueName, rank: Math.min(Number(slot.rank) || 0, B.maxRank(m)) } : null; };
  target.mods = Array.from({ length: 8 }, (_, i) => ref((cfg.mods || [])[i], idx.modById));
  const rest = [cfg.aura, cfg.exilus].concat(cfg.extra || []).filter(Boolean);
  target.aura = ref(rest.find(s => idx.auraById.get(s.type)), idx.auraById);
  target.exilus = ref(rest.find(s => { const m = idx.modById.get(s.type); return m && m.isUtility; }), idx.modById);
  const arcs = (cfg.arcanes || []).map(a => ref(a, idx.arcaneById)).filter(Boolean);
  target.arcanes = [arcs[0] || null, arcs[1] || null];
  const known = cfg.helminth && cfg.helminth.ability ? PantheonAbilities.helminth(wiki.abilities).find(a => a.name.toLowerCase() === String(cfg.helminth.ability).toLowerCase()) : null;
  target.helminth = known ? { ability: known.name, slot: cfg.helminth.slot || 1 } : null;
  target.config = cfg.config; target.open = null;
}
// Whether the Warframe has a second aura slot, and that slot's polarity (the wiki's frame slots list both: Jade).
function frameForgeSecondAura(f) {
  const row = f && wiki && wiki.frameSlots && wiki.frameSlots[f.id];
  return row && Array.isArray(row.auras) && row.auras.length > 1 ? { polarity: row.auras[1] && row.auras[1] !== 'AP_UNIVERSAL' ? row.auras[1] : '' } : null;
}
// The polarity of the mod in each of the eight slots (null = empty), for placing the Warframe's own polarities.
function frameForgeModPols() {
  const idx = buildForgeIndex();
  return frameForge.mods.map(s => { const m = s && idx.modById.get(s.id); return m ? (m.polarity || '') : null; });
}
// The Warframe's slot polarities: your saved correction, else your Forma from the account and the Warframe's own
// from the wiki, each of those under a mod it fits (frameSlotPolarities with the mods in the build).
function frameForgeTakePolarities(f) {
  const sp = frameSlotPolarities(f.id, framePlannerOwnedFrame(f.name), frameForgeModPols());
  const mods = sp.mods.slice(0, 8);
  while (mods.length < 8) mods.push('');
  const second = frameForgeSecondAura(f);
  frameForge.polarities = { mods, aura: sp.aura || '', exilus: sp.exilus || '', aurab: second ? second.polarity : '' };
  frameForge.polaritiesFrom = sp.from;
}
function frameForgePick(id) {
  frameForge.frameId = id;
  frameForgeEmpty();
  const f = frameForgeFrame();
  if (f) frameForgeTakePolarities(f);
}

// The build as the planner's engine takes it.
function frameForgeEngineBuild(idx) {
  const b = PantheonFramePlanner.emptyBuild();
  const slot = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; };
  b.mods = frameForge.mods.map(s => slot(s, idx.modById));
  b.aura = slot(frameForge.aura, idx.auraById);
  b.aura2 = slot(frameForge.aurab, idx.auraById);   // a second aura slot (Jade); for a pair of brothers the page puts the other brother's aura here
  b.exilus = slot(frameForge.exilus, idx.modById);
  b.arcanes = frameForge.arcanes.map(s => slot(s, idx.arcaneById));
  b.shards = frameForge.shards.filter(Boolean).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  b.helminth = frameForge.helminth && frameForge.helminth.ability ? { ability: frameForge.helminth.ability, slot: frameForge.helminth.slot || 1 } : null;
  b.invigorations = { offense: frameForge.invigorations.offense || null, utility: frameForge.invigorations.utility || null };
  return b;
}
// Opening a build the Warframe planner suggested: its mods in the planner's order, each slot given the polarity the
// planner fitted it to (its Forma included), so the capacity here is the planner's.
function frameForgeFromPlanner(frame, build, grid) {
  frameForge.frameId = frame.id;
  frameForgeEmpty();
  const ref = s => (s && s.mod && s.mod.uniqueName ? { id: s.mod.uniqueName, rank: s.rank } : null);
  const b = PantheonFramePlanner.normal(build);
  frameForge.mods = b.mods.slice(0, 8).map(ref);
  while (frameForge.mods.length < 8) frameForge.mods.push(null);
  frameForge.aura = ref(b.aura); frameForge.exilus = ref(b.exilus);
  frameForge.arcanes = [ref(b.arcanes[0]), ref(b.arcanes[1])];
  frameForge.shards = b.shards.slice(0, FRAME_SHARD_SLOTS).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  while (frameForge.shards.length < FRAME_SHARD_SLOTS) frameForge.shards.push(null);
  frameForge.helminth = b.helminth ? { ability: b.helminth.ability, slot: b.helminth.slot } : null;
  frameForge.invigorations = { offense: b.invigorations.offense || '', utility: b.invigorations.utility || '' };
  frameForgeTakePolarities(frame);
  if (grid) {
    frameForge.polarities = { mods: frameForge.mods.map((s, i) => (grid.mods[i] && grid.mods[i].polarity) || (s ? '' : frameForge.polarities.mods[i] || '')),
      aura: (grid.aura && grid.aura.polarity) || frameForge.polarities.aura, exilus: (grid.exilus && grid.exilus.polarity) || frameForge.polarities.exilus };
    frameForge.polaritiesFrom = 'planner';
  }
  frameForge.name = frame.name + ' (from the planner)';
}

// One of your own configs of this Warframe (the account's "builds": mods in the game's slot order, aura, Exilus,
// arcanes, the config's Helminth ability) with the Warframe's fitted Archon shards. Returns what could not be placed.
function frameForgeFromConfig(idx, f, own, cfg) {
  const notes = [], B = PantheonBlocks;
  frameForgeEmpty();
  const ref = (slot, byId, what) => {
    if (!slot) return null;
    const m = byId.get(slot.type);
    if (!m) { notes.push((what || 'a mod') + ' not in this game data (' + String(slot.type).split('/').pop() + ')'); return null; }
    return { id: m.uniqueName, rank: Math.min(Number(slot.rank) || 0, B.maxRank(m)) };
  };
  frameForge.mods = Array.from({ length: 8 }, (_, i) => ref((cfg.mods || [])[i], idx.modById));
  frameForge.aura = ref(cfg.aura, idx.auraById, 'an aura');
  frameForge.exilus = ref(cfg.exilus, idx.modById);
  // A second aura sits past the layout Pantheon knows: it is told by being an aura.
  const second = (cfg.extra || []).find(s => s && idx.auraById.get(s.type));
  if (second && frameForgeSecondAura(f)) frameForge.aurab = ref(second, idx.auraById, 'an aura');
  const arcs = (cfg.arcanes || []).map(a => ref(a, idx.arcaneById, 'an arcane')).filter(Boolean);
  frameForge.arcanes = [arcs[0] || null, arcs[1] || null];
  frameForge.shards = Array.from({ length: FRAME_SHARD_SLOTS }, (_, i) => { const s = (own.shards || [])[i]; return s && s.colour ? { colour: s.colour, stat: s.stat, tauforged: !!s.tauforged } : null; });
  if (cfg.helminth && cfg.helminth.ability) {
    const known = PantheonAbilities.helminth(wiki.abilities).find(a => a.name.toLowerCase() === String(cfg.helminth.ability).toLowerCase());
    if (known) frameForge.helminth = { ability: known.name, slot: cfg.helminth.slot || 1 };
    else notes.push('its Helminth ability (' + cfg.helminth.ability + '), which Pantheon\'s ability table does not have');
  }
  if (cfg.missing) notes.push(cfg.missing + ' mod' + (cfg.missing > 1 ? 's' : '') + ' no longer in your inventory');
  // The Warframe's Helminth invigoration, while it still runs (s48): filled in when it is one the Warframe's own
  // numbers count (Strength, Duration, Range; Efficiency, health, armour, energy, sprint, regeneration).
  const inv = own.invigoration && PantheonAccount.invigorationActive(own.invigoration, Date.now()) ? own.invigoration : null;
  if (inv) {
    const KEY = { PowerStrength: 'strength', PowerRange: 'range', PowerDuration: 'duration', PowerEfficiency: 'efficiency', MovementSpeed: 'sprint', Health: 'health', Energy: 'energy', HealthRegen: 'healthRegen', Armor: 'armor', EnergyRegen: 'energyRegen' };
    const keyOf = x => (x && x.type ? KEY[String(x.type).split('Invigoration').pop()] || '' : ''), known = PantheonFramePlanner.INVIGORATION;
    const off = keyOf(inv.offensive), ut = keyOf(inv.utility);
    frameForge.invigorations = { offense: known.offense[off] ? off : '', utility: known.utility[ut] ? ut : '' };
    for (const [x, ok] of [[inv.offensive, known.offense[off]], [inv.utility, known.utility[ut]]]) if (x && !ok) notes.push('its invigoration "' + x.name + '" (it acts on weapons or movement, not on these numbers)');
  }
  frameForge.config = cfg.config;
  frameForge.name = f.name + ' (your config ' + (cfg.name || CONFIG_LETTERS[cfg.config] || cfg.config + 1) + ')';
  frameForgeTakePolarities(f);
  frameForgeFillCarried(idx, f, own, cfg);
  return notes;
}

// Capacity as the game counts it, each mod in the slot it sits in here.
function frameForgeCapacity(idx, f) {
  const own = framePlannerOwnedFrame(f.name);
  const at = (s, byId, pol) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank, polarity: pol || '' } : null; };
  const slots = frameForge.mods.map((s, i) => at(s, idx.modById, frameForge.polarities.mods[i]))
    .concat([at(frameForge.aura, idx.auraById, frameForge.polarities.aura), at(frameForge.aurab, idx.auraById, frameForge.polarities.aurab), at(frameForge.exilus, idx.modById, frameForge.polarities.exilus)]).filter(Boolean);
  return { own, cap: PantheonCapacity.capacity({ rank: own ? own.rank : 30, masteryRank: account && account.summary ? account.summary.mr : 0,
    doubled: own ? (own.features || []).includes('Catalyst/Reactor') : true, slots }) };
}

// A saved Warframe build, as the helper keeps it (it checks every field and drops what it does not know).
function frameForgeSnapshot() {
  return { id: frameForge.buildId || 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0'), name: frameForge.name, notes: String(frameForge.notes || '').slice(0, 2000), frame: frameForge.frameId,
    mods: frameForge.mods, aura: frameForge.aura, exilus: frameForge.exilus, arcanes: frameForge.arcanes, shards: frameForge.shards, helminth: frameForge.helminth,
    invigorations: frameForge.invigorations, polarities: frameForge.polarities, aurab: frameForge.aurab,
    // Only the configs that hold something are kept: a mod, an arcane, a Helminth ability, or (2026-12-19) a slot
    // polarity (Forma on an exalted weapon you have not modded yet).
    extras: Object.entries(frameForge.extras).filter(([, x]) => x.aura || x.exilus || x.arcane || x.stance || x.mods.some(Boolean) || (x.arcanes || []).some(Boolean) || x.helminth
      || (x.polarities && (((x.polarities.mods || []).some(Boolean)) || x.polarities.aura || x.polarities.exilus || x.polarities.stance)))
      .map(([item, x]) => Object.assign({ item, mods: x.mods, aura: x.aura, exilus: x.exilus, arcane: x.arcane || null, polarities: x.polarities }, x.stance ? { stance: x.stance } : {},
        (x.arcanes || []).some(Boolean) ? { arcanes: [x.arcanes[0] || null, x.arcanes[1] || null] } : {}, x.helminth && x.helminth.ability ? { helminth: x.helminth } : {})).slice(0, 8) };
}
function frameForgeOpenSaved(b) {
  const ref = s => (s && typeof s.id === 'string' ? { id: s.id, rank: Number(s.rank) || 0 } : null);
  const eight = a => { const out = (Array.isArray(a) ? a : []).slice(0, 8); while (out.length < 8) out.push(null); return out; };
  // A carried companion (Brysko's Laika) keeps its ten slots; everything else has eight.
  const slotsOf = a => { const n = Math.max(8, Math.min(10, Array.isArray(a) ? a.length : 0)), out = (Array.isArray(a) ? a : []).slice(0, n); while (out.length < n) out.push(null); return out; };
  frameForge.frameId = String(b.frame || '');
  frameForgeEmpty();
  Object.assign(frameForge, { buildId: b.id, name: b.name || '', notes: typeof b.notes === 'string' ? b.notes : '', mods: eight(b.mods).map(ref), aura: ref(b.aura), exilus: ref(b.exilus),
    arcanes: [ref((b.arcanes || [])[0]), ref((b.arcanes || [])[1])],
    shards: Array.from({ length: FRAME_SHARD_SLOTS }, (_, i) => { const s = (b.shards || [])[i]; return s && s.colour ? { colour: s.colour, stat: s.stat, tauforged: !!s.tauforged } : null; }),
    helminth: b.helminth && b.helminth.ability ? { ability: b.helminth.ability, slot: Number(b.helminth.slot) || 1 } : null,
    invigorations: { offense: (b.invigorations && b.invigorations.offense) || '', utility: (b.invigorations && b.invigorations.utility) || '' } });
  const p = b.polarities || {};
  frameForge.polarities = { mods: eight(p.mods).map(x => x || ''), aura: p.aura || '', exilus: p.exilus || '', aurab: p.aurab || '' };
  frameForge.aurab = ref(b.aurab);
  for (const x of Array.isArray(b.extras) ? b.extras : []) {
    if (!x || typeof x.item !== 'string') continue;
    const xp = x.polarities || {};
    Object.assign(frameForgeExtra(x.item), { mods: slotsOf(x.mods).map(ref), aura: ref(x.aura), exilus: ref(x.exilus), arcane: ref(x.arcane),
      stance: ref(x.stance), arcanes: [ref((x.arcanes || [])[0]), ref((x.arcanes || [])[1])], helminth: x.helminth && x.helminth.ability ? { ability: String(x.helminth.ability), slot: Number(x.helminth.slot) || 1 } : null,
      polarities: { mods: slotsOf(xp.mods).map(v => v || ''), aura: xp.aura || '', exilus: xp.exilus || '', stance: xp.stance || '' }, from: 'build' });
  }
  frameForge.polaritiesFrom = 'build';
}

// The page (Hephaestus's Warframe tab). It draws itself again after every change.
// The saved Warframe builds, for Hephaestus's "Saved builds" tab: open one (onOpen: then show the Warframe tab) or
// delete it. The section draws itself again after a change.
function frameSavedBuildsSection(onOpen) {
  const box = el('section', { class: 'section' });
  let note = '';
  const draw = () => {
    const saved = frameBuilds || [], frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
    const rows = saved.map(b => {
      const fr = frames.find(x => x.id === b.frame);
      return el('tr', {},
        el('td', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { frameForgeOpenSaved(b); if (onOpen) onOpen(b); } }, b.name || 'Build')),
        el('td', { class: 'dim' }, b.notes ? String(b.notes).slice(0, 120) + (String(b.notes).length > 120 ? '…' : '') : ''),
        el('td', {}, el('span', { class: 'saved-frame' }, itemPicture(b.frame, 's', ''), fr ? fr.name : 'Unknown Warframe (not in this game data)')),
        el('td', {}, (n => n + PantheonFormat.word(n, ' mod', ' mods'))(Array.isArray(b.mods) ? b.mods.filter(Boolean).length : 0)),
        el('td', {}, b.savedAt && typeof formatLocalMinute === 'function' ? formatLocalMinute(b.savedAt) : ''),
        el('td', {}, el('button', { class: 'btn btn-destructive', type: 'button', 'aria-label': 'Delete ' + (b.name || 'build'), onclick: async () => {
          if (!confirm('Delete the build "' + (b.name || 'Build') + '"? This cannot be undone.')) return;
          try { await postJson('/api/framebuilds/delete', { id: b.id }); frameBuilds = (frameBuilds || []).filter(x => x.id !== b.id); if (frameForge.buildId === b.id) frameForge.buildId = ''; note = ''; }
          catch (e) { note = 'Couldn\'t delete the build. Try again.'; }
          draw();
        } }, 'Delete')));
    });
    box.replaceChildren(...[el('h2', {}, 'Warframe builds (' + saved.length + ')'),
      rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Build'), el('th', {}, 'Notes'), el('th', {}, 'Warframe'), el('th', {}, 'Mods'), el('th', {}, 'Saved'), el('th', {}, '')), ...rows))
        : readFailed('frameBuilds') ? el('p', { class: 'dim', role: 'status' }, 'Your saved Warframe builds ' + READ_FAILED_WORDS)
        : el('p', { class: 'dim' }, 'No saved Warframe builds yet. Save one with the "Save build" button on the Warframe tab, on the line with the Warframe\'s name.'),
      note ? el('p', { class: 'dim', role: 'status' }, note) : null].filter(Boolean));
  };
  if (frameBuilds === null) { frameBuilds = []; loadFrameBuilds().then(draw); }
  draw();
  return box;
}

// The buffs this Warframe's abilities give its own exalted weapons, on the build on the bench (plan 28, s52): worked
// out once per build, each off until ticked (frameForge.buffsOn, by ability and kind). The same rule and the same
// rules as on a loadout's weapon (PantheonLoadout.BUFF_RULES); a buff with a low and a high point keeps the one picked
// (frameForge.buffPoints, by the buff's id).
const frameForgeBuffCache = { key: '', list: [] };
function frameForgeAbilityBuffs(idx, f) {
  if (typeof PantheonLoadout === 'undefined' || typeof PantheonAbilityMeasures === 'undefined' || !wiki || !wiki.abilities || !f) return [];
  const key = JSON.stringify([f.id, frameForge.mods, frameForge.aura, frameForge.aurab, frameForge.exilus, frameForge.arcanes, frameForge.shards, frameForge.helminth, frameForge.invigorations,
    typeof frameFocus === 'function' && frameFocus() ? frameFocusKept.key : '']);
  if (frameForgeBuffCache.key !== key) {
    let list = [], kitNames = [];
    try {
      const b = frameForgeEngineBuild(idx), built = PantheonFramePlanner.measure(framePlannerCtx(f), b).detail.abilityStats;
      const kit = PantheonKitSynergy.kitOf(PantheonAbilities, wiki.abilities, f.name, b.helminth).filter(k => k.ability && !k.ability.missing);
      // (s57) Each ability with its own slot's bonuses (Precision Intensify: the 4th).
      list = PantheonLoadout.abilityBuffs(kit.map(k => Object.assign(PantheonAbilityMeasures.measure(k.ability, PantheonAbilities.statsForKey(built, k.key), { helminth: !!k.helminth, share: 1 }), { helminth: !!k.helminth, ability: k.ability, stats: PantheonAbilities.statsForKey(built, k.key) })));
      // (Wave E round 2) With the augment mods fitted that buff weapons.
      const aug = typeof forgeAugmentBuffs === 'function' ? forgeAugmentBuffs(b, kit, built) : { list: [], names: [] };
      list = list.concat(aug.list);
      kitNames = kit.map(k => k.ability.name).filter(Boolean).concat(aug.names);
    } catch (e) { list = []; }
    frameForgeBuffCache.key = key; frameForgeBuffCache.list = list; frameForgeBuffCache.names = kitNames;
  }
  const on = frameForge.buffsOn || {}, points = frameForge.buffPoints || {};
  // (s57) With what the Focus school gives the Warframe's own weapons (exalted ones): ticks like the ability buffs.
  const focus = typeof frameFocusWeaponBuffs === 'function' ? frameFocusWeaponBuffs() : [];
  const keyOf = b => b.id || b.ability + '|' + b.kind;
  return frameForgeBuffCache.list.concat(focus).map(b => Object.assign({}, b, { on: !!on[keyOf(b)] }, b.points && points[keyOf(b)] ? { point: points[keyOf(b)] } : {}));
}
// (2026-12-20, weapon-coded abilities C) What the wiki says reaches an exalted weapon: its rows in weapon-coded.json
// (wiki.weaponCoded), by the weapon's name (a Prime or Umbra one as the plain one) or the ability that gives it, with
// the abilities that borrow it (Slash Dash and Exalted Blade). -> [{ kind, takes (words), notes, source, read, tag }].
const WEAPON_CODED_KIND = { exalted: 'An exalted weapon with its own mods', pseudoExalted: 'An ability with its own melee mods', borrowsEquipped: 'An ability that uses this weapon',
  weaponDamageAbility: 'Ability damage that takes weapon bonuses', notWeaponDamage: 'Takes no weapon bonuses', buffsWeapons: 'Buffs your weapons' };
function frameWeaponCodedReach(weaponName, abilityName) {
  const data = wiki && wiki.weaponCoded;
  if (!data || !Array.isArray(data.rows)) return [];
  const plain = String(weaponName || '').replace(/\b(Prime|Umbra) /g, '').replace(/ Prime$/, '');
  const cls = data.classes || {};
  return data.rows.filter(r => r && ((plain && r.weapon === plain) || (abilityName && r.ability === abilityName && r.kind !== 'weaponDamageAbility')))
    .map(r => ({ ability: r.ability, kind: WEAPON_CODED_KIND[r.kind] || r.kind, takes: (r.takes || []).map(c => cls[c] || c), notes: r.notes, source: r.source, read: r.read, tag: r.tag }));
}
function frameWeaponCodedBox(weaponName, abilityName, frameName) {
  const rows = frameWeaponCodedReach(weaponName, abilityName);
  if (!rows.length) return null;
  return el('div', { class: 'extra-reach', role: 'group', 'aria-label': 'What reaches ' + weaponName },
    el('div', { class: 'bg-more-title' }, 'Buffs that reach this'),
    el('ul', { class: 'dim lo-buff-notes' }, ...rows.map(r => el('li', {}, r.ability + ' \u00b7 ' + r.kind + (r.takes.length ? ': ' + r.takes.join('; ') : '') + '. ' + r.notes + ' ',
      el('a', { href: r.source, target: '_blank', rel: 'noopener noreferrer' }, 'The wiki, read ' + r.read + (r.tag === 'V' ? '' : ' (' + r.tag + ')'))))),
    el('p', { class: 'dim bench-note' }, 'Counted here: its own mods and arcane, and ' + (frameName || 'the Warframe') + '\'s own arcanes, aura, shards, Focus school and the ability buffs ticked below. Another Warframe\'s buffs (an ally\'s Roar or Eclipse) are not counted.'));
}
// (2026-12-20, weapon-coded abilities B3) Slash Dash with the Exalted Blade on the bench: its average hit with these
// mods (PantheonWeapon.computeWeapon on the weapon's build wb), times Slash Dash's combo multiplier at its rule's
// default combo (PantheonAbilityMeasures.borrowedHit, measure's borrowed). stats: the Warframe's ability stats.
function frameSlashDashLine(wb, stats) {
  const ab = wiki && wiki.abilities && wiki.abilities.abilities ? wiki.abilities.abilities['Slash Dash'] : null;
  if (!ab || typeof PantheonAbilityMeasures === 'undefined' || !PantheonAbilityMeasures.borrowedHit) return null;
  let line = null;
  try {
    const hit = PantheonAbilityMeasures.borrowedHit(PantheonWeapon.computeWeapon(wb), 'Exalted Blade');
    const m = hit && PantheonAbilityMeasures.measure(Object.assign({ name: 'Slash Dash' }, ab), stats || {}, { share: 1, borrowed: { 'Slash Dash': hit } });
    const p = m && m.parts.find(q => q.spoke === 'Ability damage' && q.part === 'Direct and area damage');
    if (p) line = 'Slash Dash strikes with this Exalted Blade: its average hit ' + Math.round(hit.avgHit).toLocaleString(PantheonFormat.locale()) + ' (with these mods and its critical hits) x its combo multiplier (2.75 at 12x combo): about ' + Math.round(p.perCast).toLocaleString(PantheonFormat.locale()) + ' a strike. ';
  } catch (e) { line = null; }
  return line ? el('p', { class: 'dim bench-note', 'data-slash-dash': '' }, line, el('a', { href: 'https://wiki.warframe.com/w/Slash_Dash', target: '_blank', rel: 'noopener noreferrer' }, 'The wiki, read 2026-12-20')) : null;
}
// (2026-12-26) The bench's Warframe arcanes that a weapon takes, as computeWeapon wants them. onlyElements: just those
// that add elements (Arcane Thermodynamic), for what asks only which statuses a weapon can deal.
function frameForgeWeaponArcanes(idx, w, onlyElements) {
  return (frameForge.arcanes || []).map(a => { const d = a && idx.arcaneById.get(a.id); return d && PantheonWeapon.frameArcaneFits(d, w) && (!onlyElements || PantheonWeapon.frameArcaneElements(d, a.rank)) ? { mod: d, rank: a.rank, active: true } : null; });
}
// (2026-12-26) The bench's Arcane Thermodynamic as a buff on ability damage, on while ticked as active
// (frameForge.buffsOn['arcane|Arcane Thermodynamic']); [] without it. Not part of frameForgeAbilityBuffs: the exalted
// weapons already count the Warframe's arcanes.
function frameForgeArcaneDamageBuffs(idx) {
  if (!idx || !idx.arcaneById || !PantheonLoadout.arcaneDamageBuffs) return [];
  return PantheonLoadout.arcaneDamageBuffs((frameForge.arcanes || []).map(s => { const a = s && idx.arcaneById.get(s.id); return a ? { name: a.name, elements: PantheonWeapon.frameArcaneElements(a, Number(s.rank) || 0), on: !!(frameForge.buffsOn || {})['arcane|' + a.name] } : null; }));
}
// (2026-12-20, weapon-coded abilities B5) This kit's ability damage with the ability buffs that reach it (Roar on all
// ability damage, Vex Armor on Chroma's own, Eclipse on the abilities that take weapon damage bonuses, ...:
// PantheonLoadout.ABILITY_DAMAGE_REACH): the same ticks as on the exalted weapons (frameForge.buffsOn). kit: the four
// abilities as on the bench ([{ ability, helminth }]); stats: the build's ability stats. null when no buff of the
// kit reaches ability damage.
function frameAbilityDamageBox(idx, f, kit, stats, redraw) {
  if (typeof PantheonLoadout === 'undefined' || !PantheonLoadout.abilityDamageBuffs || typeof PantheonAbilityMeasures === 'undefined' || !PantheonAbilityMeasures.withDamageBuffs) return null;
  // (The arcane only when an ability of this kit takes elemental weapon bonuses: its tick would do nothing.)
  const takesElements = (kit || []).some(k => k && k.ability && !k.ability.missing && wiki.weaponCoded && PantheonAbilities.weaponCoded(wiki.weaponCoded, k.ability.name).takes('universalElemental'));
  const buffs = frameForgeAbilityBuffs(idx, f).filter(b => PantheonLoadout.ABILITY_DAMAGE_REACH[b.ability]).concat(takesElements ? frameForgeArcaneDamageBuffs(idx) : []);
  if (!buffs.length) return null;
  const hitOf = m => (m && m.parts || []).find(p => p.spoke === 'Ability damage' && p.part === 'Direct and area damage');
  const n0 = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  const lines = [];
  for (const k of kit || []) {
    const ab = k && k.ability;
    if (!ab || ab.missing) continue;
    let m = null, r = null;
    try { m = PantheonAbilityMeasures.measure(ab, stats, { helminth: !!k.helminth, share: 1 }); r = PantheonAbilityMeasures.withDamageBuffs(m, ab, buffs, wiki.weaponCoded, !!k.helminth); } catch (e) { r = null; }
    const d = r && r.damageBuffs, h0 = hitOf(m), h1 = hitOf(r);
    if (!d) continue;
    if (h0 && d.used.length) lines.push(ab.name + ': about ' + n0(h0.perCast) + ' \u2192 ' + n0(h1.perCast) + ' damage a cast (' + d.used.map(u => u.ability + ' x' + (Math.round(u.factor * 100) / 100) + (u.assumed ? ', assumed' : '')).join(', ') + ')');
    for (const x of d.listed) lines.push(ab.name + ': ' + x.ability + ' reaches it (' + x.words + ')');
  }
  const ticks = buffs.map(b => el('label', { class: 'lo-buff' }, el('input', { type: 'checkbox', checked: b.on ? 'checked' : null, 'aria-label': 'Count ' + b.ability + ' on ability damage',
    onchange: () => { const k = b.id || b.ability + '|' + b.kind; frameForge.buffsOn = Object.assign({}, frameForge.buffsOn || {}); frameForge.buffsOn[k] = !frameForge.buffsOn[k]; redraw(); } }),
    ' ' + b.ability + ' (' + PantheonLoadout.ABILITY_DAMAGE_REACH[b.ability].words + ')'));
  return el('div', { class: 'dim bench-note', role: 'group', 'aria-label': 'Ability damage with ' + f.name + '\'s buffs', 'data-ability-damage-buffs': '' },
    el('div', {}, 'Ability damage with ' + f.name + '\'s own buffs, counted only while ticked (the same ticks count them on its exalted weapons; those always count its arcanes under "All on"): ', ...ticks),
    lines.length ? el('ul', { class: 'lo-buff-notes' }, ...lines.map(t => el('li', {}, t))) : null);
}
// (2026-12-20, ability crits; the owner: "Account for that gap for weapon coded abilities") The kit's abilities that
// do weapon damage, each with its damage a cast "with crits" beside it (PantheonAbilityMeasures.withCrits, after the
// ticked buffs that reach ability damage), or why there is none (it cannot crit, its numbers are not given). The flat
// critical chance counted: a ticked Covenant (frameForgeAbilityBuffs), and Arcane Avenger from this build's arcanes
// while ticked as active (frameForge.buffsOn['arcane|Arcane Avenger']). -> the box, or null when no ability has a row.
function frameAbilityCritBox(idx, f, kit, stats, redraw) {
  const M = typeof PantheonAbilityMeasures !== 'undefined' ? PantheonAbilityMeasures : null, L = typeof PantheonLoadout !== 'undefined' ? PantheonLoadout : null;
  if (!M || !M.withCrits || !L || !L.abilityCrit || !wiki.weaponCoded || typeof PantheonAbilities === 'undefined') return null;
  const hitOf = m => (m && m.parts || []).find(p => p.spoke === 'Ability damage' && p.part === 'Direct and area damage');
  // (Review 0.1.92, #10) Every number here follows the Numbers and dates setting (the percent and the multiplier used a
  // full stop under every locale).
  const n0 = v => PantheonFormat.num(Math.round(v), 0), pct = v => PantheonFormat.pct(v, 1), times = v => PantheonFormat.num(v, 1, 1) + 'x';
  const buffs = frameForgeAbilityBuffs(idx, f).filter(b => L.ABILITY_DAMAGE_REACH[b.ability]).concat(frameForgeArcaneDamageBuffs(idx));
  const arcanes = (frameForge.arcanes || []).map(s => { const a = s && idx.arcaneById && idx.arcaneById.get(s.id); return a && L.ABILITY_CRIT_ARCANES[a.name] ? { name: a.name, rank: Number(s.rank) || 0, on: !!(frameForge.buffsOn || {})['arcane|' + a.name] } : null; }).filter(Boolean);
  const link = (href, words) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, words);
  const items = [];
  for (const k of kit || []) {
    const ab = k && k.ability;
    if (!ab || ab.missing) continue;
    let r = null;
    try {
      const m = M.measure(ab, stats, { helminth: !!k.helminth, share: 1 });
      r = M.withCrits(M.withDamageBuffs ? M.withDamageBuffs(m, ab, buffs, wiki.weaponCoded, !!k.helminth) : m, ab, buffs, wiki.weaponCoded, arcanes);
    } catch (e) { r = null; }
    const c = r && r.crit;
    if (!c) continue;
    const h = hitOf(r), src = link(c.src, 'The wiki, read 2026-12-20');
    let text;
    if (!c.canCrit) text = ab.name + ': ' + c.note + '. ';
    else if (!c.modelled) text = ab.name + ': critical hits not counted: ' + c.note + '. ';
    else {
      // A chance of a whole 100% or 200% makes every hit that tier: "in part" only when the chance is between tiers.
      const how = pct(c.chance - c.used.reduce((s, u) => s + u.amount, 0)) + ' at ' + times(c.multiplier) + c.used.map(u => ' + ' + u.ability + ' ' + pct(u.amount) + (u.assumed ? ' (assumed)' : '')).join('') +
        (c.used.length ? ' = ' + pct(c.chance) : '') + (c.tier >= 1 && c.chance > c.tier ? ', tier ' + (c.tier + 1) + ' crits in part' : '');
      text = ab.name + ': ' + (h && h.withCrits != null ? 'about ' + n0(h.perCast) + ' damage a cast, with crits about ' + n0(h.withCrits) : 'with crits x' + PantheonFormat.num(c.factor, 3)) + ' (' + how + (c.note ? '; ' + c.note : '') + '). ';
    }
    items.push(el('li', {}, text, src));
  }
  if (!items.length) return null;
  const ticks = arcanes.map(a => el('label', { class: 'lo-buff' }, el('input', { type: 'checkbox', checked: a.on ? 'checked' : null, 'aria-label': 'Count ' + a.name + ' as active on ability crits',
    onchange: () => { frameForge.buffsOn = Object.assign({}, frameForge.buffsOn || {}); frameForge.buffsOn['arcane|' + a.name] = !frameForge.buffsOn['arcane|' + a.name]; redraw(); } }),
    ' ' + a.name + ' ' + L.ABILITY_CRIT_ARCANES[a.name].words + ' ', link(L.ABILITY_CRIT_ARCANES[a.name].src, 'wiki')));
  return el('div', { class: 'dim bench-note', role: 'group', 'aria-label': 'Ability damage with crits', 'data-ability-crits': '' },
    el('div', {}, 'Ability damage with crits: each ability\'s own critical chance and multiplier, plus the flat critical chance that reaches it (Covenant while ticked above' + (arcanes.length ? '; this build\'s arcane while ticked as active' : '') + '):'), ...ticks,
    el('ul', { class: 'lo-buff-notes' }, ...items),
    el('div', {}, 'Critical damage bonuses (Arcane Crepuscular and others) are not counted on abilities: the wiki doesn\'t say which reach them.'));
}
// (2026-12-22, the Peacemaker ramp) An exalted weapon whose ability ramps its damage while firing (w.exalted.rampable,
// PantheonAbilities.exaltedWeapon): a choice of the first burst or the full ramp (frameForge.exRamp, 'full' by
// default: sustained fire), the numbers' ramp in words, and what is not counted (the fire rate's ramp). -> null else.
function frameRampBox(w, redraw) {
  const x = w && w.exalted;
  if (!x || !x.rampable) return null;
  const sel = el('select', { class: 'field field-small', 'aria-label': 'Ramp shown' }, el('option', { value: 'full' }, 'the full ramp (sustained fire)'), el('option', { value: 'first' }, 'the first burst'));
  sel.value = frameForge.exRamp === 'first' ? 'first' : 'full';
  sel.addEventListener('change', () => { frameForge.exRamp = sel.value === 'first' ? 'first' : 'full'; redraw(); });
  const r = x.ramp;
  return el('div', { class: 'dim bench-note', 'data-ramp': '' }, el('p', {}, 'Damage at ', sel, '. ',
    r ? 'These numbers are at ' + (r.kind === 'full' ? 'the full ramp (' + r.bursts + ' bursts), x' : 'the first burst, x') + (Math.round(r.factor * 1000) / 1000) + ': ' + r.words + '.' : 'These numbers are before the ramp.'),
    x.fireRateRamp ? el('p', {}, x.fireRateRamp) : null);
}
// (2026-12-19, walkthrough B5) The stance slot of an exalted melee weapon whose stance is built in (Valkyr's Talons):
// the built-in stance at its rank, on the polarity Forma (or a saved build) gave the slot, else the stance's own. The
// stance's own polarity used to win over the account's Forma. stance: PantheonCapacity.builtInStance's answer; held:
// the slot's polarity as the bench holds it ('' for none). -> the slot, or null with no stance.
function frameBuiltInStanceSlot(stance, held) {
  if (!stance || !stance.mod) return null;
  const p = typeof held === 'string' && /^AP_[A-Z]+$/.test(held) && held !== 'AP_UNIVERSAL' ? held : '';
  return { mod: stance.mod, rank: stance.rank, polarity: p || stance.polarity || '' };
}
// (2026-12-20, weapon-coded abilities B4) The buffs that reach one exalted weapon: an augment for named exalted
// weapons (Primal Rage: Iron Staff) only on those, handed on as any buff (PantheonLoadout.buffSum leaves out a buff
// with an exalted list unless told the weapon).
function frameForgeBuffsFor(idx, f, weaponName) {
  const all = frameForgeAbilityBuffs(idx, f), L = typeof PantheonLoadout !== 'undefined' ? PantheonLoadout : null;
  return all.filter(b => !L || !L.exaltedFits || L.exaltedFits(b, weaponName)).map(b => (Array.isArray(b.exalted) ? Object.assign({}, b, { exalted: null }) : b));
}
function frameForgeBuffTicks(idx, f, redraw, weaponName) {
  const buffs = weaponName ? frameForgeBuffsFor(idx, f, weaponName) : frameForgeAbilityBuffs(idx, f);
  if (!buffs.length) return null;
  return el('div', { class: 'dim bench-note' }, 'Ability buffs, counted only while ticked: ', ...buffs.map(b => el('label', { class: 'lo-buff' }, el('input', { type: 'checkbox', checked: b.on ? 'checked' : null, 'aria-label': 'Count ' + b.ability,
    onchange: () => { const k = b.id || b.ability + '|' + b.kind; frameForge.buffsOn = Object.assign({}, frameForge.buffsOn || {}); frameForge.buffsOn[k] = !frameForge.buffsOn[k]; redraw(); } }),
    ' ' + (typeof forgeLoadoutBuffText === 'function' ? forgeLoadoutBuffText(b) : b.ability),
    typeof forgeBuffPointPick === 'function' ? forgeBuffPointPick(b, id => { frameForge.buffPoints = Object.assign({}, frameForge.buffPoints || {}); frameForge.buffPoints[b.id] = id; redraw(); }) : null)),
    ' Each is counted the way the game applies it; where an ability gives more at one moment than another, pick the moment. One marked "assumed" is counted in a way its wiki page does not spell out.',
    typeof forgeBuffNotes === 'function' ? forgeBuffNotes(frameForgeBuffCache.names) : null);
}

function renderFrameForge() {
  frameForgeWrap = el('div', { class: 'frame-forge' });
  frameForgeDraw();
  return frameForgeWrap;
}
function frameForgeDraw() {
  const wrap = frameForgeWrap;
  if (!wrap) return;
  if (typeof PantheonFramePlanner === 'undefined' || typeof framePlannerFrames !== 'function') { wrap.replaceChildren(el('p', { class: 'dim' }, 'The Warframe page isn\'t loaded.')); return; }
  if (!wiki) { loadWiki().then(frameForgeDraw); wrap.replaceChildren(el('p', { class: 'dim' }, 'Reading the tables…')); return; }
  // Keep the box being used in focus across the redraw.
  const active = document.activeElement && wrap.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
  const F = PantheonFramePlanner, C = PantheonCapacity, B = PantheonBlocks, idx = buildForgeIndex();
  const frames = framePlannerFrames(), f = frameForgeFrame();
  const redraw = () => frameForgeDraw();
  const parts = [];
  if (f && FRAME_AUTO_POLARITIES.includes(frameForge.polaritiesFrom)) frameForgeTakePolarities(f);
  // Only what I own: the lists offer what the account has, at the highest rank it has. On by default with an account.
  const ownedOnly = account ? (frameForge.ownedOnly == null ? true : !!frameForge.ownedOnly) : false;

  // ---- The Warframe, and saved builds ----
  const pick = el('select', { class: 'field', 'aria-label': 'Warframe' }, el('option', { value: '' }, '— pick a Warframe —'),
    ...frames.map(x => el('option', { value: x.id }, x.name + (framePlannerOwnedFrame(x.name) ? ' (yours)' : ''))));
  pick.value = frameForge.frameId;
  pick.addEventListener('change', () => { frameForgePickOwn(pick.value); redraw(); });
  if (frameBuilds === null) { frameBuilds = []; loadFrameBuilds().then(frameForgeDraw); }
  const saved = frameBuilds;
  const nameBox = el('input', { class: 'field', type: 'text', placeholder: 'Build name', 'aria-label': 'Warframe build name', maxlength: '60' });
  nameBox.value = frameForge.name;
  nameBox.addEventListener('input', () => { frameForge.name = nameBox.value; });
  // What the build is for, in your own words (kept with the saved build, like a weapon build's notes).
  const notesBox = el('textarea', { class: 'field forge-notes', maxlength: '2000', rows: '2', placeholder: 'Notes (optional)', 'aria-label': 'Warframe build notes' });
  notesBox.value = frameForge.notes || '';
  notesBox.addEventListener('input', () => { frameForge.notes = notesBox.value; });
  const save = el('button', { class: 'btn btn-main', type: 'button', onclick: async () => {
    if (!f) return;
    // (BH2-015) A build is saved with a name, as on the Weapon and Companion tabs.
    if (!String(frameForge.name || '').trim()) { frameForge.message = 'Give the build a name.'; redraw(); return; }
    // (Saved with the first body in the bench's place, whichever brother is shown.)
    const back = frameForge.swapped && otherBody ? otherBody.id : null;
    if (back) frameForgeSwapBodies(back);
    const snap = frameForgeSnapshot();
    if (back) frameForgeSwapBodies(back);
    snap.name = snap.name.trim().slice(0, 60);
    save.disabled = true;
    const held = frameForge.buildId;
    try {
      const kept = (await postJson('/api/framebuilds/save', snap)).build;
      frameBuilds = [kept].concat((frameBuilds || []).filter(x => x.id !== kept.id));
      // (Another build opened while this one was being saved keeps its own id: saving it must not write over this one.)
      if (frameForge.buildId === held && frameForge.frameId === snap.frame && frameForge.name) { frameForge.buildId = kept.id; frameForge.name = kept.name; frameForge.notes = kept.notes || ''; }
      frameForge.message = 'Saved.';
    } catch (e) { frameForge.message = 'Couldn\'t save the build. Try again.'; }
    redraw();
  } }, frameForge.buildId ? 'Save changes' : 'Save build');
  if (!f) save.disabled = true;
  const fresh = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { const id = frameForge.frameId; frameForgePick(id); redraw(); } }, 'New build');
  // (The saved Warframe builds are listed on Hephaestus's "Saved builds" tab: frameSavedBuildsSection.)
  // Naming and saving this build: a box under the bench's title line, opened by the button at its far right.
  const message = frameForge.message;
  const saveBtn = el('button', { class: 'btn btn-secondary bench-save-btn', type: 'button', 'aria-expanded': String(!!frameForge.saveOpen), 'aria-description': 'Name this build, describe it and save it. Saved builds are on the "Saved builds" tab.',
    onclick: () => { frameForge.saveOpen = !frameForge.saveOpen; redraw(); } }, frameForge.buildId ? 'Saved build: rename, describe' : 'Save build: name, describe');
  const saveForm = frameForge.saveOpen ? el('div', { class: 'bench-save', role: 'group', 'aria-label': 'Save this Warframe build' },
    el('div', { class: 'row-actions' }, nameBox, save, fresh), notesBox) : null;
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Warframe'),
    el('div', { class: 'item-head' }, f ? itemPicture(f.id, 'l', f.name) : null,
      el('div', { class: 'item-head-text' }, el('div', { class: 'row-actions' }, pick),
        f ? el('p', {}, el('strong', {}, 'At rank 30, no mods: '), typeof frameStatsLine === 'function' ? frameStatsLine(f.base.rank30) : '') : el('p', { class: 'dim' }, 'Pick a Warframe to build it.')))));
  frameForge.message = '';
  if (!f) { wrap.replaceChildren(...parts); return; }

  // What the Warframe carries besides itself (its exalted weapons, its other body), each with a config of its own.
  const carried = frameForgeCarried(f);
  // A Warframe of two bodies that swap in a mission (Sirius & Orion: the table's `bodies`): the bench shows one of
  // them, the other is further down, and "swap brothers" (left of the aura) changes which is which.
  const tableRow = wiki.abilities.frames[f.name] || {};
  const otherBody = Array.isArray(tableRow.bodies) && tableRow.bodies.length === 2 ? carried.find(x => x.kind === 'body') || null : null;
  const bodies = otherBody ? tableRow.bodies : null;
  // A body's own base stats from DE's export (the second body is listed there as a special item, not a Warframe).
  const bodyFrameOf = x => {
    const e = (typeof forgeList === 'function' ? forgeList('ExportWarframes') : []).find(z => z.uniqueName === x.id);
    const base = e ? PantheonFrameStats.forRow(Object.assign({}, e, { productCategory: 'Suits' })) : null;
    return base ? { name: x.name, id: x.id, base } : null;
  };
  const otherFrame = otherBody ? bodyFrameOf(otherBody) : null;
  const swapped = !!(frameForge.swapped && otherBody && otherFrame);
  const shownFrame = swapped ? otherFrame : f, shownName = bodies ? bodies[swapped ? 1 : 0] : f.name;

  // ---- Upgrades: the build grid, and the slot that is open ----
  const cand = framePlannerCandidates(idx, f.name, ownedOnly);
  const top = m => B.maxRank(m);
  // What the account lacks of a mod or arcane at a rank: '' (has it), 'not owned' or 'yours is rank N'.
  const lack = (id, rank) => {
    if (!account) return '';
    const have = plannerOwnedRank(id);
    return have == null ? 'not owned' : have < rank ? 'yours is rank ' + have : '';
  };
  const used = new Set([frameForge.aura, frameForge.aurab, frameForge.exilus].concat(frameForge.mods, frameForge.arcanes).filter(Boolean).map(s => s.id));
  const second = frameForgeSecondAura(f);
  const { own, cap } = frameForgeCapacity(idx, f);
  const gs = (s, byId, pol) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank, polarity: pol || '', lacking: lack(m.uniqueName, s.rank) } : (pol ? { polarity: pol } : null); };
  // What each fitted mod and arcane needs, against this Warframe's kit (its abilities with the Helminth one, its
  // passive, the other things fitted) and, for a Warframe of yours, the weapons of the loadouts it is in.
  const warnings = (() => {
    if (typeof PantheonNeeds === 'undefined' || typeof needsFrameContext !== 'function') return {};
    const defs = [{ key: 'aura', item: frameForge.aura && idx.auraById.get(frameForge.aura.id) }, { key: 'aurab', item: frameForge.aurab && idx.auraById.get(frameForge.aurab.id) }, { key: 'exilus', item: frameForge.exilus && idx.modById.get(frameForge.exilus.id) }]
      .concat(frameForge.mods.map((s, i) => ({ key: 'mod' + i, item: s && idx.modById.get(s.id) })), frameForge.arcanes.map((s, i) => ({ key: 'arcane' + i, item: s && idx.arcaneById.get(s.id) })));
    const ctx = needsFrameContext({ id: f.id, name: f.name }, frameForge.helminth, defs.map(d => d.item).filter(Boolean));
    const mine = framePlannerOwnedFrame(f.name);
    ctx.loadout = mine && mine.id ? needsLoadoutContext(idx, mine.id, null) : { known: false };
    // (Plan 29, s53) When this Warframe is the one on the Loadout tab, the whole loadout is looked at: its weapons
    // as they are modded, its exalted weapons, its companion.
    let lg = null;
    try { lg = typeof forgeLoadoutGearForFrame === 'function' ? forgeLoadoutGearForFrame(idx, f.id) : null; } catch (e) { lg = null; }
    // (s53, the owner's Dante: Archon Stretch was marked though Noctua on this very bench was modded for
    // Electricity.) The exalted weapons as they are modded on this bench are always looked at, loadout or not: they
    // are what the page shows, so they stand in for the loadout's own copies of them.
    let benchEx = [];
    try {
      const weapons = typeof forgeList === 'function' ? forgeList('ExportWeapons') : [];
      for (const [id, st] of Object.entries(frameForge.extras || {})) {
        // (2026-12-19) A carried weapon with no entry in DE's export (Temple's Lizzie, Laika's Stena-Zix) is looked at
        // too, on its own record or the wiki's numbers (carriedWeapon).
        const de = weapons.find(x => x.uniqueName === id), cx = carried.find(x => x.id === id && x.kind === 'weapon');
        const w = de && Array.isArray(de.damagePerShot) ? de : cx && PantheonAbilities.carriedWeapon ? (PantheonAbilities.carriedWeapon(wiki.abilities, weapons, cx) || {}).weapon : null;
        if (!w || !Array.isArray(w.damagePerShot)) continue;
        // (the owner, 2026-11-27) An exalted weapon whose ability was subsumed off meets nothing, unless another
        // ability of the kit still summons it (Dante's Final Verse and Noctua).
        if (PantheonAbilities.exaltedUsable && !PantheonAbilities.exaltedUsable(wiki.abilities, f.name, frameForge.helminth, w.name)) continue;
        const slot = s => { const m = s && idx.modById.get(s.id); return m ? { mod: m, rank: s.rank } : null; };
        const arc = st.arcane && idx.arcaneById.get(st.arcane.id);
        let result = null;
        try { result = PantheonWeapon.computeWeapon({ weapon: w, mods: (st.mods || []).map(slot), exilus: slot(st.exilus), arcane: arc ? { mod: arc, rank: st.arcane.rank } : null, frameArcanes: frameForgeWeaponArcanes(idx, w, true), modSets: idx.modSets, conditions: {} }); } catch (e) { result = null; }
        benchEx.push({ slot: 'exalted:' + id, name: w.name, weapon: w, result, fitted: (st.mods || []).concat([st.exilus]).map(s => s && idx.modById.get(s.id)).concat([arc]).filter(Boolean) });
      }
    } catch (e) { benchEx = []; }
    if (benchEx.length && PantheonNeeds.describe) {
      const mine = PantheonNeeds.describe({ whole: false, items: benchEx });
      if (lg) lg = Object.assign({}, lg, { list: (lg.list || []).filter(x => !x.exalted).concat(mine.list) });
      else lg = mine;
    } else if (lg && PantheonAbilities.exaltedUsable) {
      // No exalted weapon is usable on this bench: the loadout's copies of them do not count either.
      lg = Object.assign({}, lg, { list: (lg.list || []).filter(x => !x.exalted || PantheonAbilities.exaltedUsable(wiki.abilities, f.name, frameForge.helminth, x.name)) });
    }
    if (lg) ctx.gear = lg;
    const found = PantheonNeeds.audit(defs, ctx);
    // The names go to the "all on" numbers, which leave their conditional lines off.
    frameForge.unmet = defs.filter(d => d.item && found[d.key]).map(d => d.item.name);
    return found;
  })();
  frameForge.warnings = warnings;
  // Swap brothers: the bench takes the other body's config and numbers, and the one it showed goes below.
  const swapIcon = !otherBody || !otherFrame ? null : infoTip(el('button', { class: 'bg-swap', type: 'button', 'aria-label': 'Swap brothers', 'aria-pressed': String(swapped),
    onclick: () => {
      infoCard.hide();
      // (s52) The other brother comes onto the bench with his own config: when nothing was set for him yet, the one of
      // his configs with the same letter as the config open here, else his first.
      const st = frameForgeExtra(otherBody.id), his = !frameForge.swapped && account ? account.arsenal.find(a => a.type === otherBody.id) : null;
      if (his && (his.builds || []).length && st.config == null && !st.mods.some(Boolean) && !st.aura && !st.exilus) frameForgeBodyConfig(idx, st, his.builds.find(c => c.config === frameForge.config) || his.builds[0]);
      frameForgeSwapBodies(otherBody.id); redraw();
    } }, el('span', { class: 'bg-swap-glyph', 'aria-hidden': 'true' }, '\u21c4'),
    // The pair's fourth ability is the swap's own picture in the game.
    (() => {
      const clash = (wiki.abilities.abilities || {})['Celestial Clash'], src = clash && clash.id ? PantheonPictures.pictureUrl(clash.id) : '';
      if (!src) return null;
      const pic = el('img', { class: 'bg-swap-pic', src, alt: '', draggable: 'false' });
      pic.addEventListener('load', () => { if (pic.parentNode) pic.parentNode.classList.add('bg-swap-has-pic'); }, { once: true });
      pic.addEventListener('error', () => pic.remove(), { once: true });
      return pic;
    })()),
    () => ({ title: 'SWAP BROTHERS', sub: bodies[0] + ' \u21c4 ' + bodies[1], pages: [[infoP('Showing ' + shownName + '. Click to put ' + bodies[swapped ? 0 : 1] + ' on the bench: his mods, aura, Exilus, arcanes and Helminth ability, and his numbers on the left. ' + shownName + ' goes below, with the exalted weapons.'),
      infoP('Each brother has his own mods, aura, Exilus, arcanes and Helminth ability, as in the game. They share the Archon shards. Each has his own aura slot, and both benefit from both auras.')]] }));
  // Drag and drop (redesign, s57), by the shared rule (PantheonBlocks.dropIntoSlots): mods swap among the eight slots
  // and the Exilus slot (which takes only Exilus mods), auras between the aura slots, arcanes between the two arcane
  // slots; the tray under the grid holds every mod, aura and arcane that fits and is not fitted yet. A slot's polarity
  // stays with the slot.
  const rankIn = new Map(), exilusIds = new Set(cand.exilus.map(c => c.mod.uniqueName));
  for (const c of cand.mods.concat(cand.exilus, cand.auras, cand.arcanes)) if (!rankIn.has(c.mod.uniqueName)) rankIn.set(c.mod.uniqueName, c.rank);
  const frameKeys = ['aura'].concat(second ? ['aurab'] : [], ['exilus'], frameForge.mods.map((_, i) => 'mod' + i), frameForge.arcanes.map((_, i) => 'arcane' + i));
  const slotNo = k => Number(/\d+$/.exec(k)[0]);
  const isMod = id => idx.modById.has(id) && !idx.auraById.has(id);
  const frameRule = { keys: frameKeys,
    get: k => (k === 'aura' || k === 'aurab' || k === 'exilus' ? frameForge[k] : /^mod/.test(k) ? frameForge.mods[slotNo(k)] : frameForge.arcanes[slotNo(k)]) || null,
    set: (k, v) => { if (k === 'aura' || k === 'aurab' || k === 'exilus') frameForge[k] = v; else if (/^mod/.test(k)) frameForge.mods[slotNo(k)] = v; else frameForge.arcanes[slotNo(k)] = v; },
    fits: (k, s) => (/^aura/.test(k) ? idx.auraById.has(s.id) : /^arcane/.test(k) ? idx.arcaneById.has(s.id) : k === 'exilus' ? exilusIds.has(s.id) || !!((idx.modById.get(s.id) || {}).isUtility) : isMod(s.id)),
    make: id => (rankIn.has(id) ? { id, rank: rankIn.get(id) } : null) };
  const frameDrop = (to, what) => { if (PantheonBlocks.dropIntoSlots(to, what, frameRule)) { frameForge.open = null; redraw(); } };
  const frameTray = modTray({ label: 'Mods, auras and arcanes',
    items: [...rankIn.keys()].map(id => { const item = idx.modById.get(id) || idx.auraById.get(id) || idx.arcaneById.get(id); return { id, name: (item || { name: id }).name, item, rank: rankIn.get(id), kind: idx.arcaneById.has(id) && !idx.modById.has(id) ? 'arcane' : 'mod' }; }).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'arcane' ? 1 : -1) || a.name.localeCompare(b.name)),   // mods and auras first, then the arcanes
    taken: used, query: { get: () => frameForge.trayQuery || '', set: v => { frameForge.trayQuery = v; } },
    onPick: id => { const v = frameRule.make(id), k = v && frameKeys.find(x => !frameRule.get(x) && frameRule.fits(x, v)); if (k) frameDrop(k, { item: id }); },
    onRemove: k => frameDrop(null, { remove: k }),
    // (s57) The game's REMOVE ALL: every mod, aura and Exilus mod comes off (arcanes and shards stay).
    onRemoveAll: () => { frameForge.mods = frameForge.mods.map(() => null); frameForge.aura = null; frameForge.aurab = null; frameForge.exilus = null; frameForge.open = null; redraw(); } });
  const grid = buildGrid({ kind: 'warframe', capacity: cap, selected: frameForge.open, auras: second ? 2 : undefined, warnings, beforeTop: swapIcon,
    canDrag: k => frameKeys.includes(k), canDrop: k => frameKeys.includes(k), onDrop: frameDrop,
    accepts: (k, what) => { const v = what.slot != null ? frameRule.get(what.slot) : what.item != null ? frameRule.make(what.item) : null; return !!v && frameRule.fits(k, v); },
    aurab: second ? gs(frameForge.aurab, idx.auraById, frameForge.polarities.aurab) : null,
    aura: gs(frameForge.aura, idx.auraById, frameForge.polarities.aura), exilus: gs(frameForge.exilus, idx.modById, frameForge.polarities.exilus),
    mods: frameForge.mods.map((s, i) => gs(s, idx.modById, frameForge.polarities.mods[i])),
    arcanes: frameForge.arcanes.map(s => { const a = s && idx.arcaneById.get(s.id); return a ? { arcane: a, rank: s.rank } : null; }),
    shards: frameForge.shards,
    onSlot: key => { for (const x of Object.values(frameForge.extras)) x.open = null; frameForge.open = key; redraw(); },
    // The polarity and name under a slot change that slot's polarity.
    onPolarity: (key, p) => {
      const n = /^mod(\d+)$/.exec(key);
      if (n) frameForge.polarities.mods[Number(n[1])] = p; else frameForge.polarities[key] = p;
      frameForge.polaritiesFrom = 'changed'; redraw();
    } });
  // What each slot adds to the loadout (redesign, s57; PantheonEconomy): S survival, E energy a second, H health a
  // second, with the companion on the Companion tab counted as the loadout's (its mods feed the Warframe: Synth
  // Deconstruct's orbs, Equilibrium's conversions). Worked out just after the page is drawn. Not for a pair of brothers
  // while the other one is on the bench (the planner's context is the first one's).
  // (econBars: called when the Warframe's own page is shown, so the bars are there on coming back from another page.)
  let econBars = null;
  if (typeof PantheonEconomy !== 'undefined' && typeof framePlannerCtx === 'function' && !swapped) {
    const comp = typeof companionBench !== 'undefined' ? companionBench.now() : null;
    const compMods = comp ? (companionForge.mods || []).map(s => { const m = s && idx.modById.get(s.id); return m ? m.name : null; }) : [];
    const shardPos = []; frameForge.shards.forEach((s, i) => { if (s) shardPos.push(i); });
    const nameOfId = id => (idx.modById.get(id) || idx.auraById.get(id) || idx.arcaneById.get(id) || { name: id }).name;
    const econSlots = frameKeys.filter(k => frameRule.get(k)).map(k => ({ key: k === 'aurab' ? 'aura2' : k, page: k, name: nameOfId(frameRule.get(k).id) }))
      .concat(shardPos.map((i, n) => ({ key: 'shard' + n, page: 'shard' + i, name: frameForge.shards[i].colour + ' Archon shard' })));
    // (s57, the owner: "Connect secondary fortifier to Hephaestus") The Loadout tab's secondary: its arcane and the damage
    // a second its config does (sustained, reloads counted), for Secondary Fortifier; and whether the loadout carries an
    // Archgun, for the Archgun Deployer's Overguard (with no loadout set, one is taken as carried).
    let secondary = null, archgun;
    try {
      if (typeof forgeLoadoutGearItem === 'function') {
        const g = forgeLoadoutGearItem(idx, 'secondary');
        if (g && (g.fitted || []).some(m => m && m.name === 'Secondary Fortifier')) secondary = { arcane: 'Secondary Fortifier', name: g.name, dps: g.result ? Number(g.result.sustainedDps != null ? g.result.sustainedDps : g.result.burstDps) || 0 : 0 };
      }
      if (typeof forgeLoadoutThing === 'function' && forgeLoadout && forgeLoadout.lo) archgun = !!forgeLoadoutThing('archgun');
    } catch (e) { secondary = null; }
    // (s57) The loadout in a mission: its Focus school's ways count (frameFocus), so its energy a second has Wellspring.
    const econCtx = Object.assign({}, framePlannerCtx(f), { companionMods: compMods, secondary, archgun, focusOn: true });
    const econFocus = typeof frameFocusSchool === 'function' && frameFocus().effects.length ? frameFocusSchool() : '';
    const econBuild = frameForgeEngineBuild(idx);
    let drawn = false;
    econBars = () => setTimeout(() => {
      if (!grid.isConnected || drawn) return;
      drawn = true;
      let r = null;
      try { r = PantheonEconomy.slotShares(econCtx, econBuild, econSlots); } catch (e) { r = null; }
      if (!r) return;
      const b = r.base, one = v => (Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale());
      // (Archon shards sit in a tight V: what each adds is said in words under the grid instead of bars under it.)
      const signed = v => (v >= 0 ? '+' : '−') + one(Math.abs(v));
      // (s57, the owner: "Shields and overguard") Shields a second on every slot (Sh); Overguard a second (O) only when the
      // loadout gains any, so a build without it shows no empty row.
      // (s57) Overguard as two figures, each shown only when the loadout has it: the pool held at once (Og: Iron Skin, and
      // what multiplies it, such as armour mods and Ironclad Charge), and what adds or regenerates a second (O/s).
      const hasOg = b.overguard > 1e-9, hasHeld = b.overguardHeld > 1e-9;
      const shardWords = r.list.filter(x => /^shard/.test(x.page)).map(x => x.name + ': survival ' + PantheonLadder.shareText(x.survivalShare) + ', energy ' + signed(x.energy) + '/s, health ' + signed(x.health) + '/s, shields ' + signed(x.shield) + '/s'
        + (hasHeld ? ', Overguard held ' + signed(x.overguardHeld) : '') + (hasOg ? ', Overguard ' + signed(x.overguard) + '/s' : ''));
      slotBars(grid, r.list.filter(x => !/^shard/.test(x.page)).map(x => Object.assign({}, x, { overguardShare: hasOg ? x.overguardShare : null, overguardHeldShare: hasHeld ? x.overguardHeldShare : null })), [
        { key: 'survivalShare', letter: 'S', name: 'Survival' },
        { key: 'energyShare', abs: 'energy', letter: 'E', name: 'Energy', unit: 'energy a second', short: '/s' },
        { key: 'healthShare', abs: 'health', letter: 'H', name: 'Health', unit: 'health a second', short: '/s' },
        { key: 'shieldShare', abs: 'shield', letter: 'Sh', name: 'Shields', unit: 'shields a second', short: '/s' }]
        .concat(hasHeld ? [{ key: 'overguardHeldShare', abs: 'overguardHeld', letter: 'Og', name: 'Overguard held', unit: 'Overguard held at once', short: '', digits: 0 }] : [])
        .concat(hasOg ? [{ key: 'overguardShare', abs: 'overguard', letter: 'O/s', name: 'Overguard a second', unit: 'Overguard a second', short: '/s' }] : []),
        x => grid.querySelector('[data-slot="' + x.page + '"]'),
        'The loadout: survival ' + Math.round(b.survival).toLocaleString(PantheonFormat.locale()) + ', ' + one(b.energy) + ' energy a second' + (b.runsOn === 'energy' && b.energyNeeded ? ' (its abilities want ' + one(b.energyNeeded) + ')' : '') + ', ' + one(b.health) + ' health a second'
          + ', ' + one(b.shield) + ' shields a second' + (b.maxShield ? ' (of ' + Math.round(b.maxShield).toLocaleString(PantheonFormat.locale()) + ')' : '')
          + (hasOg ? ', ' + one(b.overguard) + ' Overguard a second' : '') + (hasHeld ? ', ' + Math.round(b.overguardHeld).toLocaleString(PantheonFormat.locale()) + ' Overguard held' : '')
          + (econFocus ? ', with what ' + econFocus + ' gives counted' : '')
          // Each Overguard source: how it is worked out and how it refills.
          + (b.overguardPlan || []).map(s => '. ' + s.name + ': ' + s.how + ' (' + s.refill + (s.multipliers && s.multipliers.length ? '; ' + s.multipliers.join('; ') : '') + ')').join('')
          + (comp ? ', with ' + companionBench.nameOf(comp) + '’s mods from the Companion tab' : '; put a companion on the Companion tab to count its mods') + '.'
          + (shardWords.length ? ' ' + shardWords.join('; ') + '.' : ''));
    }, 30);
  }
  // What the overlay of the open slot holds, set by whichever grid has a slot open (the Warframe's or a carried thing's).
  let overlay = null;

  // What a slot's overlay holds: everything that fits it as cards to click, the rank pips under the one in the slot.
  // list: [{ mod, rank }] that fit it (rank: the rank it is put in at: its top rank, or with "only what I own" your
  // highest, which is then the highest the pips go); get / set the slot.
  // usedIds: the ids already in that build (the Warframe's own by default), so nothing is offered twice.
  const modEditor = (label, list, get, set, byId, pol, usedIds) => {
    const cur = get(), item = cur && byId.get(cur.id);
    const opts = list.filter(c => !(usedIds || used).has(c.mod.uniqueName) || (cur && cur.id === c.mod.uniqueName)).sort((a, b) => a.mod.name.localeCompare(b.mod.name));
    // What is in the slot stays in the list, also when it is not one of yours (a build opened with "only what I own" on).
    if (item && !opts.some(c => c.mod.uniqueName === cur.id)) opts.unshift({ mod: item, rank: cur.rank });
    return slotPicker({ kind: byId === idx.arcaneById ? 'arcane' : 'mod', label,
      items: opts.map(c => ({ id: c.mod.uniqueName, item: c.mod, rank: c.rank, max: ownedOnly ? Math.max(c.rank, cur && cur.id === c.mod.uniqueName ? cur.rank : 0) : null })),
      current: item ? { id: cur.id, rank: cur.rank } : null,
      onPick: id => { const c = id && opts.find(x => x.mod.uniqueName === id); set(c ? { id: c.mod.uniqueName, rank: c.rank } : null); redraw(); },
      onRank: r => { const s = get(); if (s) { s.rank = r; redraw(); } } });
  };
  const shardEditor = i => {
    const cur = frameForge.shards[i];
    // The shards to pick from: the ones the Warframe's own numbers count, then the ones that act on a weapon it holds
    // (its exalted weapons show those of them that act on them). A shard of yours that is neither is kept as it is.
    const onWeapons = PantheonWeapon.WEAPON_SHARDS.filter(z => !F.SHARDS.some(s => s.colour === z.colour && s.stat === z.stat));
    // (Each with what it gives, in numbers: a tauforged one's when this slot's shard is tauforged.)
    const gives = s => B.shardGives({ colour: s.colour, stat: s.stat, tauforged: !!(cur && cur.tauforged) }).words;
    const all = F.SHARDS.map(s => ({ colour: s.colour, stat: s.stat, label: s.colour + ': ' + gives(s) })).concat(onWeapons.map(z => ({ colour: z.colour, stat: z.stat, label: z.colour + ': ' + gives(z) + ' (acts on weapons' + (z.sum || z.rule ? '' : '; ' + (z.note || 'not counted yet')) + ')' })));
    const at = cur ? all.findIndex(s => s.colour === cur.colour && s.stat === cur.stat) : -1;
    const sel = el('select', { class: 'field', 'aria-label': 'Archon shard ' + (i + 1) }, el('option', { value: '' }, '\u2014 empty \u2014'), ...all.map((s, k) => el('option', { value: String(k) }, s.label)),
      cur && at < 0 ? el('option', { value: 'kept' }, cur.colour + ': ' + B.shardGives(cur).words + ' (not counted)') : null);
    sel.value = cur ? (at < 0 ? 'kept' : String(at)) : '';
    sel.addEventListener('change', () => { if (sel.value === 'kept') return; const s = all[Number(sel.value)]; frameForge.shards[i] = sel.value !== '' && s ? { colour: s.colour, stat: s.stat, tauforged: !!(cur && cur.tauforged) } : null; redraw(); });
    const tau = el('input', { type: 'checkbox', 'aria-label': 'Archon shard ' + (i + 1) + ' is tauforged' });
    tau.checked = !!(cur && cur.tauforged); tau.disabled = !cur;
    tau.addEventListener('change', () => { if (frameForge.shards[i]) { frameForge.shards[i].tauforged = tau.checked; redraw(); } });
    return el('div', { class: 'bench-card' + (cur ? '' : ' bench-empty') }, el('div', { class: 'bench-top' }, el('span', { class: 'dim bench-label' }, 'Archon shard ' + (i + 1))), sel,
      el('label', { class: 'dim' }, tau, ' Tauforged (half as much again)'));
  };
  const editors = { aura: () => modEditor('Aura', cand.auras, () => frameForge.aura, v => { frameForge.aura = v; }, idx.auraById, { get: () => frameForge.polarities.aura, set: v => { frameForge.polarities.aura = v; } }),
    exilus: () => modEditor('Exilus', cand.exilus, () => frameForge.exilus, v => { frameForge.exilus = v; }, idx.modById, { get: () => frameForge.polarities.exilus, set: v => { frameForge.polarities.exilus = v; } }) };
  for (let i = 0; i < 8; i++) editors['mod' + i] = () => modEditor('Slot ' + (i + 1), cand.mods.concat(cand.exilus), () => frameForge.mods[i], v => { frameForge.mods[i] = v; }, idx.modById,
    { get: () => frameForge.polarities.mods[i], set: v => { frameForge.polarities.mods[i] = v; } });
  for (let i = 0; i < 2; i++) editors['arcane' + i] = () => modEditor('Arcane ' + (i + 1), cand.arcanes, () => frameForge.arcanes[i], v => { frameForge.arcanes[i] = v; }, idx.arcaneById, null);
  for (let i = 0; i < FRAME_SHARD_SLOTS; i++) editors['shard' + i] = () => shardEditor(i);
  if (second) editors.aurab = () => modEditor('Second aura', cand.auras, () => frameForge.aurab, v => { frameForge.aurab = v; }, idx.auraById, { get: () => frameForge.polarities.aurab, set: v => { frameForge.polarities.aurab = v; } });
  if (!editors[frameForge.open]) frameForge.open = null;
  if (frameForge.open) overlay = { title: B.slotLabel(frameForge.open) + ' · ' + f.name, card: grid.openCard(frameForge.open, 190), pickers: editors[frameForge.open](), closed: () => { frameForge.open = null; redraw(); } };

  // Helminth and invigorations.
  const abilities = ((wiki.abilities.frames[bodies ? shownName : f.name] || {}).abilities || []);
  // Only what I own: the Helminth's own abilities and those of the Warframes you have fed it.
  const fed = new Set(((account && account.summary && account.summary.helminth && account.summary.helminth.subsumed) || []).map(n => String(n).replace(/ Prime$/, '')));
  const helmHave = a => a.frame === 'Helminth' || fed.has(a.frame);
  const helm = PantheonAbilities.helminth(wiki.abilities).filter(a => !ownedOnly || helmHave(a) || (frameForge.helminth && frameForge.helminth.ability === a.name));
  const helmSel = el('select', { class: 'field', 'aria-label': 'Helminth ability' }, el('option', { value: '' }, 'No Helminth ability'), ...helm.map(a => el('option', { value: a.name }, a.name + (a.frame && a.frame !== 'Helminth' ? ' (' + a.frame + ')' : ''))));
  helmSel.value = frameForge.helminth ? frameForge.helminth.ability : '';
  const slotSel = el('select', { class: 'field field-small', 'aria-label': 'Ability the Helminth one replaces' }, ...[1, 2, 3, 4].map(n => el('option', { value: String(n) }, 'replaces ' + n + (abilities[n - 1] ? ': ' + (abilities[n - 1].name || abilities[n - 1]) : ''))));
  slotSel.value = String(frameForge.helminth ? frameForge.helminth.slot : 1);
  slotSel.disabled = !frameForge.helminth;
  helmSel.addEventListener('change', () => { frameForge.helminth = helmSel.value ? { ability: helmSel.value, slot: Number(slotSel.value) || 1 } : null; redraw(); });
  slotSel.addEventListener('change', () => { if (frameForge.helminth) { frameForge.helminth.slot = Number(slotSel.value) || 1; redraw(); } });
  const invSel = kind => {
    const s = el('select', { class: 'field field-small', 'aria-label': (kind === 'offense' ? 'Offensive' : 'Utility') + ' invigoration' }, el('option', { value: '' }, 'No ' + (kind === 'offense' ? 'offensive' : 'utility') + ' invigoration'),
      ...Object.entries(F.INVIGORATION[kind]).map(([k, text]) => el('option', { value: k }, text)));
    s.value = frameForge.invigorations[kind] || '';
    s.addEventListener('change', () => { frameForge.invigorations[kind] = s.value; redraw(); });
    return s;
  };

  // Slot polarities: where they came from, and remembering a correction (the Warframe planner uses it too).
  const mine = savedSlotPolarities(f.id);
  const sameAsSaved = mine && mine.mods.join() === frameForge.polarities.mods.map(p => p || '').join() && (mine.exilus || '') === (frameForge.polarities.exilus || '') && (mine.aura || '') === (frameForge.polarities.aura || '');
  const fromText = { saved: 'your correction for ' + f.name + ' (saved in this browser)', account: 'your Forma from your account, and the Warframe\'s own put under the mods they fit', wiki: 'the Warframe\'s own (wiki), put under the mods they fit',
    none: 'none known for this Warframe', planner: 'as the planner fitted them, its Forma included', build: 'as saved with this build', changed: 'changed by you' }[frameForge.polaritiesFrom] || '';
  const remember = el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Keep these slot polarities for ' + f.name + ' in this browser. This page starts from them, and the Warframe planner counts capacity and Forma with them.',
    onclick: () => { frameForge.message = saveSlotPolarities(f.id, frameForge.polarities) ? '' : 'Couldn\'t save: this browser keeps no site data.'; frameForge.polaritiesFrom = 'saved'; redraw(); } }, mine ? 'Remember these instead' : 'Remember these slot polarities');
  const forget = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { saveSlotPolarities(f.id, null); frameForgeTakePolarities(f); redraw(); } }, 'Forget my correction');
  // Your own configs of this Warframe, as tabs (read from your account file; nothing is sent anywhere).
  // (s52) With the brothers swapped the bench holds the second brother, so the tabs are HIS configs (his own item in
  // the account), and opening one fills the bench without changing which brother is shown.
  const benchOwn = swapped ? ((account && account.arsenal.find(a => a.type === otherBody.id)) || null) : own;
  const configs = (benchOwn && benchOwn.builds) || [];
  const configTabs = el('div', { class: 'bench-tabs', role: 'group', 'data-config-of': swapped ? otherBody.id : f.id, 'aria-label': 'Your equipped configs of ' + (bodies ? shownName : 'this Warframe') },
    ...(configs.length ? configs.map(cfg => el('button', { class: 'bench-tab', type: 'button', 'aria-pressed': String(frameForge.config === cfg.config),
      'aria-description': 'Open the build you have on config ' + CONFIG_LETTERS[cfg.config] + ' in the game.', onclick: () => {
        if (swapped) { frameForgeBodyConfig(idx, frameForge, cfg); frameForge.polaritiesFrom = 'changed'; frameForge.message = ''; redraw(); return; }
        const notes = frameForgeFromConfig(idx, f, own, cfg);
        frameForge.message = notes.length ? 'Left out: ' + notes.join('; ') + '.' : '';
        redraw();
      } }, (cfg.name || 'Config ' + CONFIG_LETTERS[cfg.config]).toUpperCase()))
      : [el('span', { class: 'dim' }, account ? 'Not in your arsenal: no configs of yours to open.' : 'Load your account in Inventory to open your own configs here.')]));
  // Only what I own.
  const ownTick = el('input', { type: 'checkbox', 'aria-label': 'Only what I own' });
  ownTick.checked = ownedOnly; ownTick.disabled = !account;
  ownTick.addEventListener('change', () => { frameForge.ownedOnly = ownTick.checked; redraw(); });
  // The mods moved to the slots where they drain least; the slots' polarities stay as they are.
  const slotMods = frameForge.mods.map(s => { const m = s && idx.modById.get(s.id); return m ? { mod: m, rank: s.rank } : null; });
  const arrange = el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Moves the mods between the eight slots so they drain as little as they can on the polarities the slots have now. No polarity is changed.', onclick: () => {
    const r = C.bestSlots(frameForge.polarities.mods, slotMods);
    if (!r.moved || r.after >= r.before) { frameForge.message = 'The mods already sit on their best slots.'; redraw(); return; }
    const before = cap.remaining;
    frameForge.mods = r.order.map(j => frameForge.mods[j]);
    // Polarities Pantheon placed follow the mods; here the mods are fitted to the polarities as they stand.
    if (FRAME_AUTO_POLARITIES.includes(frameForge.polaritiesFrom)) frameForge.polaritiesFrom = 'changed';
    frameForge.message = 'Moved ' + r.moved + ' mod' + PantheonFormat.s(r.moved) + ': capacity left ' + before + ' → ' + frameForgeCapacity(idx, f).cap.remaining + '.';
    redraw();
  } }, 'Put mods on their best slots');
  if (slotMods.filter(Boolean).length < 2) arrange.disabled = true;
  const auraItem = frameForge.aura && idx.auraById.get(frameForge.aura.id), exItem = frameForge.exilus && idx.modById.get(frameForge.exilus.id);
  const forma = C.fitBuild({ pool: frameForge.polarities.mods, exilus: frameForge.polarities.exilus, aura: frameForge.polarities.aura, mods: slotMods.filter(Boolean).map(s => s.mod.polarity || ''),
    exilusMod: exItem ? exItem.polarity || '' : '', auraMod: auraItem ? auraItem.polarity || '' : '', forma: true }).forma;
  // What the account lacks for this build (shown with "Only what I own" off).
  const engineBuild = frameForgeEngineBuild(idx);
  // The two brothers fight side by side: each one's aura acts on the other as well.
  const otherAura = otherBody ? (() => { const a = frameForgeExtra(otherBody.id).aura, m = a && idx.auraById.get(a.id); return m ? { mod: m, rank: a.rank } : null; })() : null;
  if (otherAura) engineBuild.aura2 = otherAura;
  const lacking = account && !ownedOnly ? F.missing(engineBuild, { modRank: plannerOwnedRank, helminth: new Set(PantheonAbilities.helminth(wiki.abilities).filter(helmHave).map(a => a.name)), shards: null }) : [];
  // The build's numbers, on the left of the mods as on the game's upgrade screen.
  // A body's numbers with a build, as the column left of its mods: the Warframe on the bench, and its other body
  // further down. fr: { name, id, base } (the body the numbers are of); build: the planner engine's build; cfg: what is
  // fitted ({ mods, exilus, aura, aurab, arcanes, helminth } as the page keeps them); opt: { own (the account's item),
  // heading, kit (the ability table's name for this body's four abilities, when it is not fr.name) }.
  const statsFor = (fr, build, cfg, opt) => {
    let measured = null;
    try { measured = F.measure(framePlannerCtx(fr), build); } catch (e) { measured = null; }
    const statsBox = el('div', { class: 'bench-stats' });
    if (measured) {
      const d0 = measured.detail, s0 = (d0.frameStats && d0.frameStats.stats) || {}, a0 = (d0.abilityStats && d0.abilityStats.stats) || {};
      const n0 = v => Math.round(Number(v) || 0).toLocaleString(PantheonFormat.locale()), pc = v => Math.round((Number(v) || 0) * 100) + '%';
      const table = el('table', { class: 'bench-table' });
      // Every stat has its info card, shown while it is pointed at (infocards.js); the mark beside a name says so.
      const fittedAll = cfg.mods.concat([cfg.exilus]).map(x => { const m = x && idx.modById.get(x.id); return m ? { mod: m, rank: x.rank } : null; }).filter(Boolean);
      const namesAll = fittedAll.map(x => x.mod.name).concat([cfg.aura, cfg.aurab, cfg.aura2].map(x => { const m = x && idx.auraById.get(x.id); return m ? m.name : null; }), cfg.arcanes.map(x => { const m = x && idx.arcaneById.get(x.id); return m ? m.name : null; })).filter(Boolean);
      const tipCtx = { stats: s0, ability: a0, survival: d0.survival, frame: fr.name, adaptation: PantheonInfo.adaptationOf(fittedAll),
        regen: PantheonInfo.regenSources({ entries: framePlannerEntries(), frame: fr.name, names: namesAll, base: d0.healPerSecond }) };
      // Two numbers a row: the arsenal's (no conditional counted) and the same with every conditional source of the
      // build on (a mod or arcane line with a trigger, stacks at their most). The second is dimmed when nothing changes it.
      let on = null;
      try { on = F.allOn(Object.assign(framePlannerCtx(fr), { unmet: frameForge.unmet || [] }), build); } catch (e) { on = null; }
      const s1 = on ? on.frameStats.stats : null, a1 = on ? on.abilityStats.stats : null;
      let ehp1 = null, sv1 = null;
      try {
        const sm0 = d0.survival.shieldMods || {};
        sv1 = s1 ? PantheonSurvival.evaluate(s1, d0.survival.parts, { frame: fr.name, catalyzing: d0.survival.gate.catalyzing, rechargeBonus: sm0.rechargeBonus, delayReduction: sm0.delayReduction }) : null;
        ehp1 = sv1 ? sv1.effectiveHealth : null;
      } catch (e) { ehp1 = null; sv1 = null; }
      // The cards show both ends too.
      tipCtx.on = on && on.turnedOn.length ? { stats: s1, ability: a1, survival: sv1 } : null;
      // And what adds to each stat, at both ends.
      tipCtx.castSpeed = [d0.abilityStats.castSpeed || 1, on ? on.abilityStats.castSpeed || 1 : null];
      tipCtx.sources = { frame: d0.frameStats.sources, frameOn: on ? on.frameStats.sources : d0.frameStats.sources, ability: d0.abilityStats.sources, abilityOn: on ? on.abilityStats.sources : d0.abilityStats.sources, base: d0.frameStats.base };
      const sprintText = v => String(Math.round((Number(v) || 0) * 100) / 100), none = v => (v ? n0(v) : 'none');
      // (s57) A changed stat as the game shows it: its value with nothing fitted, an arrow, its value now (wasNow). The
      // Warframe's own numbers at its rank, and 100% for the four ability stats.
      const fb = (d0.frameStats && d0.frameStats.base) || {};
      const wasOf = { health: fb.health, shield: fb.shield, armor: fb.armor, energy: fb.energy, sprint: fb.sprint, strength: 1, duration: 1, range: 1, efficiency: 1 };
      table.append(el('tr', { class: 'bench-cols' }, el('th', {}, ''), el('th', { title: 'What the game\'s arsenal shows: no conditional counted.' }, 'Arsenal'), el('th', { title: 'With every conditional of this build turned on.' }, 'All on')));
      for (const [key, label, v, w, text] of [['health', 'Health', s0.health, s1 && s1.health, n0], ['shield', 'Shields', s0.shield, s1 && s1.shield, none], ['armor', 'Armour', s0.armor, s1 && s1.armor, n0], ['energy', 'Energy', s0.energy, s1 && s1.energy, none],
        ['sprint', 'Sprint speed', s0.sprint, s1 && s1.sprint, sprintText], ['effective', 'Effective health', d0.survival.effectiveHealth, ehp1, n0],
        ['strength', 'Strength', a0.strength, a1 && a1.strength, pc], ['duration', 'Duration', a0.duration, a1 && a1.duration, pc], ['range', 'Range', a0.range, a1 && a1.range, pc], ['efficiency', 'Efficiency', a0.efficiency, a1 && a1.efficiency, pc],
        // (s57) Casting speed (not on the game's upgrade screen): mods such as Natural Talent, and the Focus school.
        ['castSpeed', 'Cast speed', d0.abilityStats.castSpeed || 1, on ? on.abilityStats.castSpeed || 1 : null, pc]]) {
        const same = w == null || Math.abs(Number(w) - Number(v)) < 5e-4 * Math.max(1, Math.abs(Number(v)));
        table.append(infoTip(el('tr', key === 'strength' ? { class: 'bench-dmg-first' } : {}, el('td', {}, label), el('td', {}, wasNow(wasOf[key], v, text)), el('td', { class: 'bench-full' + (same ? ' bench-same' : '') }, w == null ? '\u2014' : text(w))), () => frameStatInfo(key, tipCtx)));
      }
      const onNote = on && on.turnedOn.length ? ' "All on" counts: ' + on.turnedOn.join(', ') + '.' : ' Nothing on this build is conditional, so "All on" is the same.';
      // Rank bonuses, then the passive and the four abilities: each shows its card while pointed at. An ability's card
      // has its numbers at top rank with what this build makes of them, and a part for each of its augments fitted.
      const rankRow = infoTip(el('div', { class: 'bench-rank' }, el('span', { class: 'bench-rank-i', 'aria-hidden': 'true' }, 'i'), 'RANK BONUSES'), () => rankBonusInfo(fr.base && fr.base.gains, opt.own ? opt.own.rank : 30));
      const frameRec = wiki.abilities.frames[opt.kit || fr.name] || {};
      const fitted = cfg.mods.concat([cfg.exilus]).map(x => { const m = x && idx.modById.get(x.id); return m ? { mod: m, rank: x.rank } : null; }).filter(Boolean);
      const helm = cfg.helminth && cfg.helminth.ability ? cfg.helminth : null;
      const kit = PantheonAbilities.forFrame(wiki.abilities, opt.kit || fr.name).slice(0, 4).map((ab, i) => {
        const swap = helm && Number(helm.slot) === i + 1 ? wiki.abilities.abilities[helm.ability] : null;
        return swap ? { ability: Object.assign({ name: helm.ability }, swap), helminth: true } : { ability: ab, helminth: false };
      });
      const icons = el('div', { class: 'bench-kit', role: 'group', 'aria-label': 'Passive and abilities' },
        infoTip(el('div', { class: 'bench-kit-icon bench-kit-passive', role: 'img', 'aria-label': 'Passive' }, passiveGlyph()), () => passiveInfo(opt.kit || fr.name, frameRec.passive)),
        ...kit.map((k, i) => {
          const ab = k.ability, id = ab.id || null;
          const pic = id && PantheonPictures.pictureUrl(id) ? el('img', { class: 'bench-kit-pic', src: PantheonPictures.pictureUrl(id), alt: '', loading: 'lazy', draggable: 'false' }) : null;
          if (pic) pic.addEventListener('error', () => pic.remove(), { once: true });
          const augments = fitted.filter(x => (ab.augments || []).includes(x.mod.name));
          return infoTip(el('div', { class: 'bench-kit-icon' + (k.helminth ? ' bench-kit-helminth' : '') + (augments.length ? ' bench-kit-augmented' : ''), role: 'img', 'aria-label': 'Ability ' + (i + 1) + ': ' + ab.name },
            el('span', { class: 'bench-kit-mark', 'aria-hidden': 'true' }, String(i + 1)), pic), () => (ab.missing ? { title: String(ab.name).toUpperCase(), pages: [[el('p', {}, 'The wiki table has no numbers for this ability.')]] }
              : abilityInfo({ ability: ab, stats: a0, statsOn: on && on.turnedOn.length ? a1 : null, augments, helminth: k.helminth })));
        }));
      // (2026-12-20, B5) The kit's damage with its own buffs that reach ability damage, on the bench's main body.
      const dmgBox = fr.name === f.name || opt.kit ? frameAbilityDamageBox(idx, f, kit, a0, () => frameForgeDraw()) : null;
      // (2026-12-20, ability crits) Each weapon-damage ability's damage a cast with crits, after the buffs above.
      let critBox = null;
      try { critBox = fr.name === f.name || opt.kit ? frameAbilityCritBox(idx, f, kit, a0, () => frameForgeDraw()) : null; } catch (e) { critBox = null; }
      statsBox.append(el('div', { class: 'bench-heading' }, opt.heading || 'WARFRAME'), table, rankRow, icons, ...(dmgBox ? [dmgBox] : []), ...(critBox ? [critBox] : []),
        el('p', { class: 'dim bench-note' }, (opt.own ? 'Rank ' + opt.own.rank + ' (from your arsenal).' : 'Rank 30.') + ' With this build\'s mods, arcanes, shards and invigorations.' + onNote + ' Point at a number, the rank bonuses or an ability for its card.'));
    } else statsBox.append(el('p', { class: 'dim bench-note' }, 'Pantheon couldn\'t work this Warframe out.'));
    return { box: statsBox, measured };
  };
  const mainStats = statsFor(shownFrame, engineBuild, Object.assign({}, frameForge, { aura2: otherBody ? frameForgeExtra(otherBody.id).aura : null }), { own, heading: bodies ? shownName.toUpperCase() : 'WARFRAME', kit: bodies ? shownName : null });
  const measured = mainStats.measured, statsBox = mainStats.box;
  // (s57) The Focus school counted in "All on" (frame-planner-ui.js frameFocusBox), under the main body's numbers.
  if (typeof frameFocusBox === 'function') { const fb = frameFocusBox(frameForgeDraw); if (fb) statsBox.append(fb); }
  const conflicts = PantheonWeapon.modConflicts([frameForge.aura, frameForge.exilus].concat(frameForge.mods).map((s, i) => s && (i === 0 ? idx.auraById : idx.modById).get(s.id)).filter(Boolean));
  const upgrades = el('section', { class: 'section' }, el('h2', {}, 'Upgrades'),
    el('div', { class: 'bench' }, el('div', { class: 'bench-title' }, el('span', { class: 'bench-name' }, 'UPGRADES / ' + (bodies ? shownName.toUpperCase() + ' (' + f.name.toUpperCase() + ')' : f.name.toUpperCase()), el('span', { class: 'bench-rank-tag', title: own ? 'Its rank, from your arsenal.' : 'Not yours: taken at rank 30.' }, '[' + (own ? own.rank : 30) + ']')), clearSelection('heph-frame'), own ? fittingsStrip(own, 'warframe') : null,
        own ? null : el('span', { class: 'dim' }, 'Not in your arsenal: taken at rank 30 with a Reactor.'), message ? el('span', { class: 'dim bench-save-msg', role: 'status' }, message) : null, saveBtn),
      ...[saveForm, el('div', { class: 'bench-body' }, statsBox, el('div', { class: 'bench-center' }, ...[configTabs, grid, frameTray, typeof needsList === 'function' ? needsList(warnings, k => B.slotLabel(k)) : null, (() => { try { return typeof forgeLoadoutGiftsBox === 'function' ? forgeLoadoutGiftsBox(idx, f.id) : null; } catch (e) { return null; } })(), (() => { try { return typeof framePlannerImpetusBox === 'function' ? framePlannerImpetusBox(idx, f) : null; } catch (e) { return null; } })()].filter(Boolean)))].filter(Boolean)),
    conflicts.length ? el('p', { role: 'status' }, '⚠ The game won\'t let you fit these together: ' + conflicts.join('; ') + '.') : null,
    // (s57) This Warframe's abilities or passive that the last game update (or the wiki) changed after Pantheon's own
    // maths for them was written: the bench's numbers for them may be out of date.
    (() => {
      if (typeof updateFrameWarnings !== 'function') return null;
      const names = PantheonAbilities.forFrame(wiki.abilities, shownName || f.name).slice(0, 4).map(a => a.name);
      const w = updateFrameWarnings(shownName || f.name, names);
      return w.length ? el('p', { role: 'status', 'data-stale-frame': f.name }, '⚠ ' + w.map(x => x.ability).join(', ') + ': changed since Pantheon\'s own maths for ' + PantheonFormat.word(w.length, 'it', 'them') + ' was written, so ' + PantheonFormat.word(w.length, 'its', 'their') + ' numbers here may be out of date. Point at ' + PantheonFormat.word(w.length, 'it', 'one') + ' for more.') : null;
    })(),
    second && frameForge.aurab ? el('p', { class: 'dim' }, f.name + ' has two aura slots: both auras are counted.') : null,
    bodies ? el('p', { class: 'dim' }, 'Each brother has his own aura slot, and both benefit from both auras: ' + bodies[0] + '\'s and ' + bodies[1] + '\'s numbers each count the two. They share the Archon shards; arcanes and the Helminth ability are each brother\'s own.') : null,
    lacking.length ? el('p', {}, el('b', {}, 'You don\'t have: '), lacking.map(m => m.name + (m.have == null ? '' : ' (yours is rank ' + m.have + ', this wants ' + m.rank + ')')).join(', ') + '.') : null,
    el('div', { class: 'row-actions' }, el('label', { 'aria-description': account ? 'On: the lists offer only the mods and arcanes you own, at your highest rank, and the Helminth abilities yours has. Off: everything, and what you lack is marked.' : 'Load your account in Inventory to use this.' }, ownTick, ' Only what I own'),
      arrange, forma ? el('span', { class: 'dim' }, 'Giving every mod a slot of its own polarity would take ' + forma + ' Forma.') : el('span', { class: 'dim' }, 'Every mod sits on a slot of its own polarity.')),
    el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Helminth'), helmSel, slotSel),
    frameForge.helminth && typeof guardSubsumeNote === 'function' ? guardSubsumeNote(frameForge.helminth.ability) : null,
    el('div', { class: 'row-actions' }, el('span', { class: 'dim', 'aria-description': 'This week\'s Helminth invigoration, if this Warframe has one.' }, 'Invigorations'), invSel('offense'), invSel('utility')),
    el('div', { class: 'row-actions' }, el('span', {}, 'Slot polarities: ' + fromText + '. If they differ from the game, click the name under a slot to set its polarity, then remember them. '),
      ...(mine && sameAsSaved ? [] : [remember]), ...(mine ? [forget] : [])),
    plainDetails('frameforge.upgrades', 'How the upgrade screen works',
      el('p', { class: 'dim' }, 'Click a slot to fill it. Any Exilus mod also fits a normal slot. The same mod cannot be fitted twice.'),
      el('p', { class: 'dim' }, 'Capacity is worked out as the game does: a mod of the slot\'s polarity drains half, another polarity a quarter more; an aura adds capacity, twice as much on a matching slot. '
        + 'A Warframe\'s own polarities come from the wiki, which does not say which slots they are on: each is put under a mod of that polarity where the build has one (where you would put it in the game), else on an empty slot, and moves as you add mods, until you set a slot\'s polarity yourself. Your account lists only the slots Forma changed.'),
      el('p', { class: 'dim' }, '"Put mods on their best slots" weighs every arrangement of the mods on the slots\' polarities as they stand and takes the one that drains least, moving as few mods as it can.')));

  // ---- Exalted weapons and other bodies: each has a mod config of its own in the game ----
  const pad8 = list => { const out = (list || []).slice(0, 8).map(p => p || ''); while (out.length < 8) out.push(''); return out; };
  const drawExtra = x => {
    // (x.stateId: with the brothers swapped, the body shown here is the first one, kept under the other's key.)
    const st = frameForgeExtra(x.stateId || x.id), body = x.kind === 'body';
    const mine = frameCarriedOwn(x.id);
    // What fits it: a body takes Warframe mods, an aura and two arcanes of its own; an exalted weapon the mods
    // of its kind, an Exilus mod and one arcane of its kind (no stance).
    let w = null, list, exList, auraList = [], arcList = [];
    if (body) { const c = framePlannerCandidates(idx, x.name, ownedOnly); list = c.mods.concat(c.exilus); exList = c.exilus; auraList = c.auras; }
    else {
      const cw = frameCarriedWeapon(x), e = cw.listed;
      w = cw.weapon;
      // Plan 23 (s48): its damage as the ability deals it (the wiki's attack at the ability's top rank, times this
      // build's Ability Strength), not the inner number of DE's entry; the planner works on the same record.
      const A = PantheonAbilities, strength = mainStats && mainStats.measured && mainStats.measured.detail && mainStats.measured.detail.abilityStats ? Number(mainStats.measured.detail.abilityStats.stats.strength) : NaN;
      // (2026-12-19) Also with no entry in DE's export (Temple's Lizzie): the wiki's numbers alone (carriedWeapon).
      const xr = A.carriedWeapon ? A.carriedWeapon(wiki.abilities, e ? [e] : [], x, { strength: Number.isFinite(strength) && strength > 0 ? strength : 1, ramp: frameForge.exRamp === 'first' ? 'first' : 'full' }) : null;
      if (xr && xr.weapon.totalDamage > 0) w = xr.weapon;
      const refused = m => !!(A.exaltedRefuses && A.exaltedRefuses(x.name, m));
      list = idx.mods.filter(m => m.type !== 'STANCE' && m.type !== 'AURA' && PantheonWeapon.modFits(m, w) && !refused(m)).map(m => ({ mod: m, rank: ownedOnly ? plannerOwnedRank(m.uniqueName) : top(m) })).filter(c => c.rank != null);
      exList = list.filter(c => c.mod.isUtility);
      arcList = idx.arcanes.filter(a => PantheonWeapon.arcaneFits(a, w)).map(a => ({ mod: a, rank: ownedOnly ? plannerOwnedRank(a.uniqueName) : top(a) })).filter(c => c.rank != null);
    }
    // Polarities Pantheon placed (the wiki's own, your Forma) follow the mods, as on the Warframe.
    if (FRAME_AUTO_POLARITIES.includes(st.from)) {
      const modPols = st.mods.map(s => { const m = s && idx.modById.get(s.id); return m ? (m.polarity || '') : null; });
      const sp = body ? frameSlotPolarities(x.id, mine, modPols) : weaponSlotPolarities(w, modPols);
      // (2026-12-19) Your Forma on its Exilus and stance slots: the account's exalted item laid out as the weapon it
      // is (a gun's Exilus at 8; a melee weapon's stance at 8 and Exilus at 9, or its Exilus at 8 with no stance slot).
      if (!body && sp.from === 'account' && mine && (mine.polarity || []).length) {
        const lay = C.slotPolarities(mine.polarity, mine.source, { kind: x.slot, stance: x.slot !== 'Melee' || PantheonAbilities.exaltedSlots(x.name).exilus });
        const shown = p => (p && p !== 'AP_UNIVERSAL' ? p : '');
        if (lay.exilus !== null) sp.exilus = shown(lay.exilus);
        if (lay.stance !== null) sp.stance = shown(lay.stance);
      }
      st.polarities = { mods: pad8(sp.mods), aura: body ? sp.aura || '' : '', exilus: sp.exilus || '', stance: st.polarities.stance || sp.stance || '' };
      st.from = sp.from === 'saved' ? 'saved' : sp.from;
    }
    const at = (s, byId, pol) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank, polarity: pol || '', lacking: lack(m.uniqueName, s.rank) } : (pol ? { polarity: pol } : null); };
    const slots = st.mods.map((s, i) => at(s, idx.modById, st.polarities.mods[i]));
    const auraSlot = body ? at(st.aura, idx.auraById, st.polarities.aura) : null, exSlot = at(st.exilus, idx.modById, st.polarities.exilus);
    // An exalted melee weapon's own stance is built in, on a matching polarity: it adds capacity like any stance.
    // (2026-12-19) A beast's claws that are part of the Warframe (Khora's Venari: associated()'s `posture`) have a
    // posture slot over their eight mods, as on the Companion tab, and no Exilus or arcane slot.
    const posture = !body && !!x.posture;
    const stance = !body && x.slot === 'Melee' && !posture ? C.builtInStance(x.name, wiki.stances) : null;
    // Garuda's Talons have a real stance slot instead (claws stances), picked like any stance; a beast's claws a posture
    // (DE: a Claws stance of polarity AP_PRECEPT).
    const stanceClass = frameCarriedStanceClass(x);
    const stanceFits = m => frameCarriedStanceFits(x, m);
    const ownStance = stanceClass && st.stance ? idx.stanceById.get(st.stance.id) : null;
    const stanceSlot = stance ? frameBuiltInStanceSlot(stance, st.polarities.stance)
      : stanceClass ? (ownStance ? { mod: ownStance, rank: st.stance.rank, polarity: st.polarities.stance || '' } : (st.polarities.stance ? { polarity: st.polarities.stance } : null)) : null;
    const capX = C.capacity({ rank: mine ? mine.rank : 30, masteryRank: account && account.summary ? account.summary.mr : 0, doubled: mine ? (mine.features || []).includes('Catalyst/Reactor') : true,
      slots: slots.concat([auraSlot, exSlot, stanceSlot]).filter(s => s && s.mod) });
    const arcItem = !body && st.arcane && idx.arcaneById.get(st.arcane.id);
    // An exalted gun is laid out as a gun (the arcane, and the Exilus slot under it, beside the mods), an exalted melee
    // weapon as a melee weapon with no stance slot.
    const g = buildGrid({ kind: body ? 'warframe' : x.slot === 'Melee' ? 'melee' : 'gun', noStance: !stance && !stanceClass, noExilus: posture, stance: stanceSlot, capacity: capX, aura: auraSlot, exilus: posture ? null : exSlot, mods: slots,
      // (Another body has two arcane slots of its own: a brother of Sirius & Orion, and Sevagoth's Shadow; the owner, 2026-11-26.)
      arcanes: body ? [0, 1].map(i => { const s = (st.arcanes || [])[i], a = s && idx.arcaneById.get(s.id); return a ? { arcane: a, rank: s.rank } : null; }) : posture ? [] : [arcItem ? { arcane: arcItem, rank: st.arcane.rank } : null], selected: st.open, width: 130,
      // Another body has the Warframe's own Archon shards (the brothers, and Sevagoth's Shadow: the owner, 2026-11-26): it shows the same five.
      shards: body ? frameForge.shards : [], shardsHead: body ? 'Archon shards (shared with ' + (bodies ? shownName : f.name) + ')' : null,
      onSlot: key => { if (key === 'stance' && !stanceClass) return; if (/^shard/.test(key)) { for (const o of Object.values(frameForge.extras)) o.open = null; frameForge.open = key; redraw(); return; } frameForge.open = null; for (const o of Object.values(frameForge.extras)) o.open = null; st.open = key; redraw(); },
      onPolarity: (key, p) => { if (key === 'stance' && !stanceClass) return; const n = /^mod(\d+)$/.exec(key); if (n) st.polarities.mods[Number(n[1])] = p; else st.polarities[key] = p; st.from = 'changed'; redraw(); } });
    // Its numbers, left of its mods as on the bench above: a body's like a Warframe's (with the pair's arcanes, shards
    // and invigorations), an exalted weapon's like a weapon's (with the Warframe's arcanes and aura that buff it and
    // the shards that act on it; Ability Strength is not in them).
    let stats = null, extraTicks = null;
    if (body) {
      const fr = x.stateId ? { name: x.name, id: x.id, base: f.base } : bodyFrameOf(x);
      if (fr) {
        const bb = F.emptyBuild(), sl = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; }, main = frameForgeEngineBuild(idx);
        bb.mods = st.mods.map(s => sl(s, idx.modById)); bb.aura = sl(st.aura, idx.auraById); bb.exilus = sl(st.exilus, idx.modById);
        bb.arcanes = [0, 1].map(i => sl((st.arcanes || [])[i], idx.arcaneById)); bb.shards = main.shards; bb.invigorations = main.invigorations;
        if (bodies && st.helminth && st.helminth.ability) bb.helminth = { ability: st.helminth.ability, slot: st.helminth.slot || 1 };
        // A brother also has the aura of the brother on the bench.
        if (bodies) bb.aura2 = main.aura;
        stats = statsFor(fr, bb, { mods: st.mods, exilus: st.exilus, aura: st.aura, aurab: null, aura2: bodies ? frameForge.aura : null, arcanes: [(st.arcanes || [])[0] || null, (st.arcanes || [])[1] || null], helminth: bodies ? st.helminth : null }, { own: mine, heading: x.name.toUpperCase(), kit: x.name }).box;
      } else stats = el('div', { class: 'bench-stats' }, el('p', { class: 'dim bench-note' }, 'The game data has no base stats for ' + x.name + ', so its numbers cannot be worked out.'));
    } else if (typeof weaponStatsBox === 'function') {
      const sl = (s, byId) => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; };
      const auraDef = frameForge.aura && idx.auraById.get(frameForge.aura.id), auraDef2 = second && frameForge.aurab && idx.auraById.get(frameForge.aurab.id);
      const wb = { weapon: w, mods: st.mods.map(s => sl(s, idx.modById)), exilus: sl(st.exilus, idx.modById), arcane: sl(st.arcane, idx.arcaneById), modSets: idx.modSets,
        frameArcanes: frameForgeWeaponArcanes(idx, w),
        aura: auraDef && PantheonWeapon.auraFits(auraDef, w) ? { mod: auraDef, rank: frameForge.aura.rank } : null,
        aura2: auraDef2 && PantheonWeapon.auraFits(auraDef2, w) ? { mod: auraDef2, rank: frameForge.aurab.rank } : null,   // Jade's second
        // (s52: with the Warframe's own ability buffs that are ticked under the numbers, as on a loadout's weapon.)
        extraSum: forgeExtraSum(PantheonWeapon.shardSum(frameForge.shards.filter(Boolean), w, { maxEnergy: mainStats && mainStats.measured && mainStats.measured.detail && mainStats.measured.detail.frameStats && mainStats.measured.detail.frameStats.stats ? mainStats.measured.detail.frameStats.stats.energy : null }).sum, frameForgeBuffsFor(idx, f, w.name), w),
        conditions: { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false } };
      stats = weaponStatsBox(w, wb, st, redraw, [(mine ? 'Rank ' + mine.rank + ' (from your arsenal).' : 'Rank 30.') + (w.exalted && !w.exalted.plain && w.innateDamage > 0 ? ' Its damage is ' + (Math.round(w.exalted.listed * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' a hit, with ' + w.exalted.ability + '\'s bonus times ' + f.name + '\'s Ability Strength in this build (+' + Math.round(w.innateDamage * 100) + '%) added to these mods\' damage, as the game adds it.'
        : w.exalted && !w.exalted.plain ? ' Its damage is the ability\'s at its top rank (' + (Math.round(w.exalted.base * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' a hit) times ' + f.name + '\'s Ability Strength in this build (' + Math.round(w.exalted.strength * 100) + '%), then these mods.'
        : ' The weapon\'s own numbers with these mods, as an upgrade screen lists them: ' + f.name + '\'s Ability Strength is not in them.') + ' "All on" also counts ' + f.name + '\'s arcanes and aura that buff it.'
        + (stance ? ' Its stance, ' + stance.name + ', is built in and adds ' + stance.capacity + ' capacity.' : '')]);
      // (2026-12-19, walkthrough B4) The ticks are a row of their own under the numbers and the slots: in the numbers'
      // column a long tick ran on under the taller melee grid's slots 5 to 8 (Stena-Zix, Venari's claws).
      extraTicks = frameForgeBuffTicks(idx, f, redraw, w.name);
      // (2026-12-20, weapon-coded abilities C) What the wiki says reaches it, with sources.
      const reach = frameWeaponCodedBox(x.name, x.ability || x.from || '', f.name);
      if (reach) extraTicks = extraTicks ? el('div', {}, reach, extraTicks) : reach;
      // (2026-12-22) A weapon that ramps while firing (Peacemaker's Regulators): which ramp the numbers are at.
      const ramp = frameRampBox(w, redraw);
      if (ramp) extraTicks = extraTicks ? el('div', {}, ramp, extraTicks) : ramp;
      // (2026-12-20, weapon-coded abilities B3) Slash Dash strikes with this Exalted Blade as built.
      const dash = (x.ability || x.from) === 'Exalted Blade' ? frameSlashDashLine(wb, mainStats && mainStats.measured && mainStats.measured.detail && mainStats.measured.detail.abilityStats && mainStats.measured.detail.abilityStats.stats) : null;
      if (dash) extraTicks = extraTicks ? el('div', {}, dash, extraTicks) : dash;
    }
    if (!Array.isArray(st.arcanes)) st.arcanes = [null, null];
    const mineIds = new Set([st.aura, st.exilus, st.arcane].concat(st.mods, body ? st.arcanes : []).filter(Boolean).map(s => s.id));
    const touched = () => { st.from = 'changed'; };
    const eds = { exilus: () => modEditor(x.name + ': Exilus', exList, () => st.exilus, v => { st.exilus = v; }, idx.modById, { get: () => st.polarities.exilus, set: v => { st.polarities.exilus = v; }, touched }, mineIds) };
    if (!body) eds.arcane0 = () => modEditor(x.name + ': arcane', arcList, () => st.arcane, v => { st.arcane = v; }, idx.arcaneById, null, mineIds);
    if (stanceClass) eds.stance = () => modEditor(x.name + ': stance', idx.stances.filter(stanceFits).map(m => ({ mod: m, rank: ownedOnly ? plannerOwnedRank(m.uniqueName) : top(m) })).filter(c => c.rank != null),
      () => st.stance, v => { st.stance = v; }, idx.stanceById, { get: () => st.polarities.stance || '', set: v => { st.polarities.stance = v; }, touched }, mineIds);
    if (body) for (let i = 0; i < 2; i++) eds['arcane' + i] = () => modEditor(x.name + ': arcane ' + (i + 1), cand.arcanes, () => st.arcanes[i], v => { st.arcanes[i] = v; }, idx.arcaneById, null, mineIds);
    if (body) eds.aura = () => modEditor(x.name + ': aura', auraList, () => st.aura, v => { st.aura = v; }, idx.auraById, { get: () => st.polarities.aura, set: v => { st.polarities.aura = v; }, touched }, mineIds);
    for (let i = 0; i < 8; i++) eds['mod' + i] = () => modEditor(x.name + ': slot ' + (i + 1), list, () => st.mods[i], v => { st.mods[i] = v; }, idx.modById, { get: () => st.polarities.mods[i], set: v => { st.polarities.mods[i] = v; }, touched }, mineIds);
    if (!eds[st.open]) st.open = null;
    if (st.open && !overlay) overlay = { title: B.slotLabel(st.open) + ' · ' + x.name, card: g.openCard(st.open, 190), pickers: eds[st.open](), closed: () => { st.open = null; redraw(); } };
    // Your own configs of it (the account's exalted items), as tabs.
    const cfgs = (mine && mine.builds) || [];
    const tabs = cfgs.length ? el('div', { class: 'bench-tabs', role: 'group', 'aria-label': 'Your configs of ' + x.name }, ...cfgs.map(cfg => el('button', { class: 'bench-tab', type: 'button', 'aria-pressed': String(st.config === cfg.config), onclick: () => {
      frameForgeCarriedConfig(idx, x, cfg, bodies);
      redraw();
    } }, (cfg.name || 'Config ' + CONFIG_LETTERS[cfg.config]).toUpperCase()))) : null;
    return el('div', { class: 'bench extra-build' },
      el('div', { class: 'bench-title extra-head' }, itemPicture(x.id, 'm', x.name), el('span', { class: 'bench-name' }, x.name.toUpperCase(), el('span', { class: 'bench-rank-tag' }, '[' + (mine ? mine.rank : 30) + ']')),
        el('span', { class: 'dim' }, body ? (bodies ? 'The other brother of ' + f.name : 'Another body of ' + f.name) : x.of ? x.of + '\'s weapon' : 'Exalted weapon' + (x.from ? ' · from ' + x.from : '')),
        mine ? fittingsStrip(mine, body ? 'warframe' : x.slot.toLowerCase()) : null),
      el('div', { class: 'bench-body' }, stats, el('div', { class: 'bench-center' }, tabs, g, body && bodies ? (() => {
        // This brother's own Helminth ability (each brother has his own).
        const names = ((wiki.abilities.frames[x.name] || {}).abilities || []);
        const sel = el('select', { class: 'field', 'aria-label': x.name + ': Helminth ability' }, el('option', { value: '' }, 'No Helminth ability'), ...helm.map(a => el('option', { value: a.name }, a.name + (a.frame && a.frame !== 'Helminth' ? ' (' + a.frame + ')' : ''))));
        sel.value = st.helminth ? st.helminth.ability : '';
        const slot = el('select', { class: 'field field-small', 'aria-label': x.name + ': ability the Helminth one replaces' }, ...[1, 2, 3, 4].map(n => el('option', { value: String(n) }, 'replaces ' + n + (names[n - 1] ? ': ' + (names[n - 1].name || names[n - 1]) : ''))));
        slot.value = String(st.helminth ? st.helminth.slot : 1); slot.disabled = !st.helminth;
        sel.addEventListener('change', () => { st.helminth = sel.value ? { ability: sel.value, slot: Number(slot.value) || 1 } : null; redraw(); });
        slot.addEventListener('change', () => { if (st.helminth) { st.helminth.slot = Number(slot.value) || 1; redraw(); } });
        return el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Helminth'), sel, slot);
      })() : body ? null : (() => {
        // The Warframe's own Archon shards that act on this exalted weapon (nothing to set here: they are fitted on the
        // Warframe above).
        const acting = PantheonWeapon.shardsFor(w), mineShards = frameForge.shards.filter(sh => sh && acting.some(z => z.colour === sh.colour && z.stat === sh.stat));
        const wordsOf = sh => { const z = acting.find(y => y.colour === sh.colour && y.stat === sh.stat); return z.words + (sh.tauforged ? ' (Tauforged: half as much again)' : '') + (z.sum || z.rule ? '' : ' \u00b7 ' + (z.note || 'not counted yet')); };
        return el('div', { class: 'extra-shards', role: 'group', 'aria-label': f.name + '\'s Archon shards that act on ' + x.name },
          el('div', { class: 'bg-more-title' }, 'Archon shards from ' + f.name),
          mineShards.length ? el('div', { class: 'extra-shard-list' }, ...mineShards.map(sh => el('span', { class: 'extra-shard' }, shardPicture(sh, 's'), el('span', {}, wordsOf(sh)))))
            : el('span', { class: 'dim' }, 'None of ' + f.name + '\'s shards acts on this weapon.'));
      })())), extraTicks ? el('div', { class: 'extra-buffs' }, extraTicks) : null);
  };
  // (2026-12-19) A companion that is part of the Warframe (Brysko's hound Laika, Khora's Venari): ten slots of companion
  // mods (the ones a Hound or a Kavat takes), its numbers from DE's entry with these mods, and your configs of it as tabs.
  const drawCompanionExtra = x => {
    const st = frameForgeExtra(x.id), CP = PantheonCompanion;
    while (st.mods.length < 10) st.mods.push(null);
    while (st.polarities.mods.length < 10) st.polarities.mods.push('');
    const c = frameCarriedCompanion(x);
    const mine = frameCarriedOwn(x.id);
    const list = idx.mods.filter(m => CP.modFits(m, c)).map(m => ({ mod: m, rank: ownedOnly ? plannerOwnedRank(m.uniqueName) : top(m) })).filter(z => z.rank != null);
    const at = (z, pol) => { const m = z && idx.modById.get(z.id); return m ? { mod: m, rank: z.rank, polarity: pol || '', lacking: lack(m.uniqueName, z.rank) } : (pol ? { polarity: pol } : null); };
    // (2026-12-19) Your Forma on its slots, from the account (its ten mod slots in reverse, as a companion's), until you
    // set a slot's polarity yourself; the wiki lists no polarities of its own for it.
    if (FRAME_AUTO_POLARITIES.includes(st.from)) {
      const sp = mine && (mine.polarity || []).length ? C.slotPolarities(mine.polarity, mine.source, 'companion') : null;
      st.polarities.mods = Array.from({ length: 10 }, (_, i) => { const p = sp ? sp.mods[i] : null; return p && p !== 'AP_UNIVERSAL' ? p : ''; });
      st.from = sp ? 'account' : 'none';
    }
    const slots = st.mods.map((z, i) => at(z, st.polarities.mods[i]));
    // Its capacity as the Companion tab counts a companion's: rank 30, doubled by its Orokin Reactor (yours: only when it
    // has one), against these slots' polarities.
    const capX = C.capacity({ rank: 30, masteryRank: 0, doubled: mine ? (mine.features || []).includes('Catalyst/Reactor') : true, slots: slots.filter(z => z && z.mod) });
    const g = buildGrid({ kind: 'plain', mods: slots, arcanes: [], selected: st.open, width: 104, capacity: capX,
      onSlot: key => { frameForge.open = null; for (const o of Object.values(frameForge.extras)) o.open = null; st.open = key; redraw(); },
      onPolarity: (key, pol) => { const n = /^mod(\d+)$/.exec(key); if (n) { st.polarities.mods[Number(n[1])] = pol; st.from = 'changed'; redraw(); } } });
    const mineIds = new Set(st.mods.filter(Boolean).map(z => z.id));
    const eds = {};
    for (let i = 0; i < 10; i++) eds['mod' + i] = () => modEditor(x.name + ': slot ' + (i + 1), list, () => st.mods[i], v => { st.mods[i] = v; }, idx.modById, { get: () => st.polarities.mods[i], set: v => { st.polarities.mods[i] = v; }, touched: () => { st.from = 'changed'; } }, mineIds);
    if (!eds[st.open]) st.open = null;
    if (st.open && !overlay) overlay = { title: B.slotLabel(st.open) + ' · ' + x.name, card: g.openCard(st.open, 190), pickers: eds[st.open](), closed: () => { st.open = null; redraw(); } };
    const ev = CP.evaluate(c, st.mods.map(z => { const m = z && idx.modById.get(z.id); return m ? { mod: m, rank: z.rank } : null; }), null);
    const stats = el('div', { class: 'bench-stats' }, el('table', { class: 'bench-table' }, el('tbody', {},
      ...Object.values(ev.stats).map(v => el('tr', {}, el('td', {}, v.label), el('td', {}, Math.round(v.value).toLocaleString(PantheonFormat.locale())))))),
      el('p', { class: 'dim bench-note' }, 'Its own numbers from the game data with these mods' + (ev.needsFrame ? ', without what it takes from ' + f.name : '') + '.'));
    const cfgs = (mine && mine.builds) || [];
    const tabs = cfgs.length ? el('div', { class: 'bench-tabs', role: 'group', 'aria-label': 'Your configs of ' + x.name }, ...cfgs.map(cfg => el('button', { class: 'bench-tab', type: 'button', 'aria-pressed': String(st.config === cfg.config), onclick: () => {
      frameForgeCarriedConfig(idx, x, cfg, bodies);
      redraw();
    } }, (cfg.name || 'Config ' + CONFIG_LETTERS[cfg.config]).toUpperCase()))) : null;
    return el('div', { class: 'bench extra-build' },
      el('div', { class: 'bench-title extra-head' }, itemPicture(x.id, 'm', x.name), el('span', { class: 'bench-name' }, x.name.toUpperCase(), el('span', { class: 'bench-rank-tag' }, '[' + (mine ? mine.rank : 30) + ']')),
        el('span', { class: 'dim' }, 'Companion of ' + f.name)),
      el('div', { class: 'bench-body' }, stats, el('div', { class: 'bench-center' }, tabs, g)));
  };
  // (2026-12-25, asked: "each section should be a separate page", with what a Warframe carries as "separate mod screens
  // under" it) The pages: the Warframe's own mods, one for each thing it carries, what the build does, the appearance.
  // All but the appearance are made here, so every slot's polarities and overlay are ready whichever page is shown.
  const extraPages = carried.map(x => {
    const shown = swapped && x === otherBody ? Object.assign({}, x, { name: bodies[0], id: f.id, stateId: x.id }) : x, st = frameForgeExtra(x.id);
    const body = x.kind === 'companion' ? drawCompanionExtra(shown) : drawExtra(shown);
    return { id: frameItemPage(x.id), label: shown.name, node: el('section', { class: 'section', 'data-carried': x.id }, el('h2', {}, shown.name),
      el('p', { class: 'dim' }, (st.note ? st.note + ' ' : '') + 'It has a mod config of its own and is saved with this ' + f.name + ' build. Its numbers are beside its mods; they are not counted in "What it does".'), body) };
  });

  // ---- What the build does ----
  const build = engineBuild;
  let does;
  if (!measured) does = el('section', { class: 'section' }, el('h2', {}, 'What it does'), el('p', { class: 'dim' }, 'Pantheon couldn\'t work this Warframe out.'));
  else {
    const d = measured.detail, st = (d.frameStats && d.frameStats.stats) || {}, ab = (d.abilityStats && d.abilityStats.stats) || {};
    const n0 = v => Math.round(Number(v) || 0).toLocaleString(PantheonFormat.locale()), pc = v => Math.round((Number(v) || 0) * 100) + '%';
    // Scores need the best found in the game, which the Warframe planner works out: shown once it has run.
    const bests = typeof framePlanner !== 'undefined' ? framePlanner.bestsShown : null;
    const r = { build, measures: measured.measures };
    if (bests) Object.assign(r, F.rate(measured.measures, bests, planner.profile, framePlanner.scoring));
    const cards = F.cards(r, d, { scoring: framePlanner.scoring });
    const head = bests ? F.headline(r, { detail: d, bests: bests.game, scoring: framePlanner.scoring, build }) : null;
    const rings = bests ? el('div', { class: 'ring-row' }, ...F.SPOKES.filter(s => r.game[s] != null).map(s => PantheonCharts.scoreRing(Math.round(r.game[s] * 10) / 10, 10, { label: s === 'weaponPower' ? 'Weapon buffs' : PLANNER_PLAIN_SPOKE[s], size: 64 })),
      r.uptime != null ? PantheonCharts.scoreRing(Math.round(r.uptime * 10) / 10, 10, { label: 'Energy and uptime', size: 64 }) : null) : null;
    const kitLines = Object.entries(cards.kit).filter(([k]) => k !== 'how').map(([spoke, c]) => el('p', {}, el('b', {}, spoke + ': '), [...new Set(c.lines)].slice(0, 3).join(' · ')));
    does = el('section', { class: 'section' }, el('h2', {}, 'What it does'),
      head && head.text ? el('p', { class: 'forge-headline' }, el('b', {}, head.text)) : null,
      rings || el('p', { class: 'dim' }, 'Scores out of 10 against the best in the game show here after the Warframe planner (Omoikane) has run once.'),
      rings ? el('p', { class: 'dim' }, '10 is the best build Pantheon found in the game for that side of a Warframe.') : null,
      el('p', {}, el('b', {}, 'Survival: '), cards.survival.lines.join(' · ')),
      el('p', {}, el('b', {}, 'Energy and uptime: '), cards.uptime.lines.join(' · ')),
      ...kitLines,
      plainDetails('frameforge.how', 'How we worked it out',
        el('p', { class: 'dim' }, el('b', {}, 'Survival: '), cards.survival.how.join(' ')),
        el('p', { class: 'dim' }, el('b', {}, 'Energy and uptime: '), cards.uptime.how.join(' ')),
        el('p', { class: 'dim' }, el('b', {}, 'Abilities: '), (cards.kit.how || []).join(' ')),
        el('p', { class: 'dim' }, 'These are the Warframe planner\'s own measures of this exact build, with its settings (Omoikane, Warframe planner): the squad setting, the kills and hits a minute it assumes, and the estimates listed there.')));
  }
  // (Looks, step 1) The saved looks of your Warframe, or of something it carries (picked by its name on top).
  const lookPage = () => {
    const box = el('div', {}), who = [{ id: '', name: bodies ? bodies[0] : f.name, own }].concat(carried.map(x => ({ id: x.id, name: x.name, own: frameCarriedOwn(x.id) })).filter(x => x.own));
    const draw = () => {
      const at = who.find(x => x.id === frameForge.lookOf) || who[0];
      box.replaceChildren(...[who.length > 1 ? el('div', { class: 'row-actions', role: 'group', 'aria-label': 'Whose appearance to show' },
        ...who.map(x => el('button', { class: 'world-pick', type: 'button', 'data-look-of': x.id, 'aria-pressed': String(x === at), onclick: () => { frameForge.lookOf = x.id; draw(); } }, x.name))) : null,
      typeof looksSection === 'function' ? looksSection(at.own || null) : null].filter(Boolean));
    };
    draw();
    return box;
  };
  const openPage = frameForge.openPage || undefined;
  frameForge.openPage = '';
  parts.push(subTabs('hephaestus.frame', [
    { id: 'mods', label: shownName, draw: () => { if (econBars) econBars(); return [upgrades]; } },
    ...extraPages.map(p => ({ id: p.id, label: p.label, draw: () => [p.node] })),
    { id: 'does', label: 'What it does', draw: () => [does] },
    { id: 'look', label: 'Appearance', draw: () => [lookPage()] }
  ], { open: openPage }));
  wrap.replaceChildren(...parts);
  // The open slot's overlay (only while Hephaestus is the page shown).
  if (overlay && typeof current !== 'undefined' && current === 'hephaestus') slotOverlay.show(slotOverlayContent(overlay.title, overlay.card, overlay.pickers), overlay.closed);
  else slotOverlay.close();
  if (active) { const again = [...wrap.querySelectorAll('select, input')].find(n => n.getAttribute('aria-label') === active); if (again) again.focus({ preventScroll: true }); }
}

// Plan 22 rule 2: empties the Warframe bench: no Warframe, no build.
function frameForgeClear() {
  frameForge.frameId = '';
  frameForgeEmpty();
  const main = typeof document !== 'undefined' ? document.getElementById('main') : null;
  if (main && typeof show === 'function' && typeof current !== 'undefined' && current === 'hephaestus') { main.dataset.view = ''; show('hephaestus'); }
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'heph-frame', page: 'hephaestus', label: 'Hephaestus: the Warframe on the bench',
  picked: () => !!frameForge.frameId, clear: frameForgeClear,
  pick: async () => {
    frameForgePick(framePlannerFrames()[0].id);
    PantheonBlocks.rememberTab('hephaestus', 'frame');
    const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus');
  }
});
