// Omoikane's Warframe planner (plan 20 step 2f part 2; docs/planning/20b-warframe-measures.md). The player uses the
// profile set in the build planner above (six spokes, sliders and minimums), plus the Energy and uptime slider here,
// and Pantheon suggests Warframe builds: mods, aura, Exilus, arcanes, Archon shards, a Helminth ability and the
// invigorations, each scored twice (against the best found in the game and on the account). Uses main.js (el, account,
// wiki, loadWiki, gameFiles, catalogueBuild, frameBaseFor), hephaestus.js (buildForgeIndex), planner-ui.js (planner,
// plannerStore, plannerRadar, plannerOwnedRank, plannerScoreText, PLANNER_PLAIN_SPOKE, PLANNER_PLAIN_SOURCE) and the
// engines PantheonFramePlanner, PantheonSustain, PantheonCapacity, PantheonWeapon, PantheonOmoikane.
'use strict';

const FRAME_SENS_TOP = 4;
const framePlanner = {
  frame: '', owned: false, squad: true, helminthOn: true, invigOn: true, shardsOn: true, forma: true, rankBy: 'game', focusOn: true,
  bodyShare: (typeof plannerStore !== 'undefined' && plannerStore.get('frameBodyShare', false)),   // percent of the time played as the other body (plan 23)
  anchorMods: [], anchorArcanes: [], anchorHelminth: '', keep: [],
  scoring: (typeof plannerStore !== 'undefined' && plannerStore.get('frameScoring', null)) || null,
  running: null, results: null, message: '', bests: {}, sens: null, sweep: null, showAdvanced: false
};
if (!framePlanner.scoring && typeof PantheonFramePlanner !== 'undefined') framePlanner.scoring = PantheonFramePlanner.baseline();

try { localStorage.removeItem('pantheon.planner.frameBests'); } catch (e) { /* a private window */ }   // the store before s48 (never pruned)
function framePlannerRedraw() { if (typeof omoikaneRedraw === 'function') omoikaneRedraw(); }
function framePlannerSave() { plannerStore.set('frameScoring', framePlanner.scoring); framePlanner.results = null; framePlannerRedraw(); }

// Every Warframe in DE's export that the wiki ability table knows, by name.
function framePlannerFrames() {
  const list = (gameFiles && gameFiles.ExportWarframes && gameFiles.ExportWarframes.ExportWarframes) || [];
  const table = (wiki && wiki.abilities && wiki.abilities.frames) || {};
  return list.filter(e => e && e.productCategory === 'Suits' && e.name && table[e.name] && (table[e.name].abilities || []).length)
    .map(e => ({ name: e.name, id: e.uniqueName, base: PantheonFrameStats.forRow(e) })).filter(f => f.base).sort((a, b) => a.name.localeCompare(b.name));
}
function framePlannerMine() { return account && Array.isArray(account.arsenal) ? account.arsenal.filter(a => a.source === 'Suits') : []; }
function framePlannerOwnedFrame(name) { return framePlannerMine().filter(a => a.name === name).sort((a, b) => (b.xp || 0) - (a.xp || 0))[0] || null; }
// The sustain sweep (energy, health, shield and Overguard sources), worked out once per game data.
function framePlannerEntries() {
  const key = catalogueBuild;
  if (framePlanner.sweep && framePlanner.sweep.key === key) return framePlanner.sweep.entries;
  let entries = [];
  try { entries = PantheonSustain.sweep({ ExportUpgrades: gameFiles.ExportUpgrades, ExportRelicArcane: gameFiles.ExportRelicArcane }, wiki.abilities, { kit: window.PantheonSustainKit }).entries; } catch (e) { entries = []; }
  framePlanner.sweep = { key, entries };
  return entries;
}
// Helminth abilities: every one Helminth can give, or (only what I own) the Helminth's own and those of the frames
// the account has fed it.
function framePlannerHelminth(ownedOnly) {
  if (!framePlanner.helminthOn) return [];
  const all = PantheonAbilities.helminth(wiki.abilities);
  if (!ownedOnly) return all.map(a => a.name);
  const fed = new Set(((account && account.summary && account.summary.helminth && account.summary.helminth.subsumed) || []).map(n => String(n).replace(/ Prime$/, '')));
  return all.filter(a => a.frame === 'Helminth' || fed.has(a.frame)).map(a => a.name);
}
function framePlannerHelminthOwned() {
  if (!account) return null;
  return new Set(framePlannerHelminth(true));
}
// What a frame can take, at top rank (everything) or the account's highest owned rank (only what I own).
// (2026-12-23, the Warframe tab's redraw) Kept for the index (buildForgeIndex makes a new one when the catalogue, the
// account's mods or arsenal, or the wiki's tables change) and the account's list of mods (new on every import, merge,
// switch and EE.log reading), by frame and owned-only; each call gets lists and entries of its own, so a caller that
// changes one changes nothing kept.
let framePlannerCandidateMemo = null;   // { idx, mods: account.mods or null, byKey: Map 'frame|owned' -> lists }
function framePlannerCandidates(idx, frame, ownedOnly) {
  const mods = typeof account !== 'undefined' && account && Array.isArray(account.mods) ? account.mods : null;   // (the engine tests' page has no account)
  if (!framePlannerCandidateMemo || framePlannerCandidateMemo.idx !== idx || framePlannerCandidateMemo.mods !== mods) framePlannerCandidateMemo = { idx, mods, byKey: new Map() };
  const key = frame + '|' + (ownedOnly ? 1 : 0);
  let kept = framePlannerCandidateMemo.byKey.get(key);
  if (!kept) { kept = framePlannerCandidatesFresh(idx, frame, ownedOnly); framePlannerCandidateMemo.byKey.set(key, kept); }
  const copy = l => l.map(c => ({ mod: c.mod, rank: c.rank }));
  return { mods: copy(kept.mods), exilus: copy(kept.exilus), auras: copy(kept.auras), arcanes: copy(kept.arcanes) };
}
function framePlannerCandidatesFresh(idx, frame, ownedOnly) {
  const base = PantheonCodex.frameBaseOf(frame);
  const top = m => Math.max(0, (m.levelStats || []).length - 1);
  const rankOf = m => (ownedOnly ? plannerOwnedRank(m.uniqueName) : top(m));
  const mods = [], exilus = [], auras = [], arcanes = [];
  for (const m of idx.mods) {
    const k = PantheonWeapon.frameModSlot(m, base);
    if (k !== 'mod' && k !== 'exilus') continue;
    const r = rankOf(m);
    if (r == null) continue;
    (k === 'exilus' ? exilus : mods).push({ mod: m, rank: r });
  }
  for (const m of idx.auras) { const r = rankOf(m); if (r != null) auras.push({ mod: m, rank: r }); }
  for (const a of idx.arcanes) {
    if (PantheonWeapon.arcaneType(a) !== 'Warframe' || !(a.levelStats || []).length) continue;   // only the arcanes a Warframe's own two slots take
    const r = rankOf(a);
    if (r != null) arcanes.push({ mod: a, rank: r });
  }
  return { mods, exilus, auras, arcanes };
}
// What a Warframe's slots carry: { mods: [polarities, anywhere], exilus, aura, from }. from: 'account' (your Forma
// from the account file, the slots it does not list given the frame's own polarities from the wiki), 'wiki' (the
// frame's own, wiki/frame-slots.json) or 'none' (the table is not loaded or does not list the frame). own: the owned
// frame (framePlannerOwnedFrame) or null.
// modPols (optional): the polarity of the mod in each of the eight slots (null = empty); with it the Warframe's own
// polarities, which the wiki lists without their slots, go under the mods they fit (PantheonCapacity.placeOwn).
function frameSlotPolarities(frameId, own, modPols) {
  const C = PantheonCapacity, shown = p => (p && p !== 'AP_UNIVERSAL') ? p : '';
  const row = (frameId && typeof wiki !== 'undefined' && wiki && wiki.frameSlots && wiki.frameSlots[frameId]) || null;
  const w = row || {};
  // A correction saved on the Warframe build page (Hephaestus) comes first, as a weapon's does.
  const fixed = frameId && typeof savedSlotPolarities === 'function' ? savedSlotPolarities(frameId) : null;
  if (fixed) return { mods: fixed.mods.map(shown), exilus: shown(fixed.exilus), aura: shown(fixed.aura), from: 'saved' };
  const sp = own && (own.polarity || []).length ? C.slotPolarities(own.polarity, 'Suits') : null;
  const mods = C.placeOwn(sp ? sp.mods : new Array(8).fill(null), w.mods || [], modPols || null).mods.map(shown);
  return {
    mods, exilus: sp && sp.exilus !== null ? shown(sp.exilus) : (w.exilus || ''), aura: sp && sp.aura !== null ? shown(sp.aura) : (w.aura || ''),
    from: sp ? 'account' : row ? 'wiki' : 'none'
  };
}

// Capacity at rank 30 with a Reactor (an owned frame: its own rank and Reactor). The slots carry the frame's real
// polarities (frameSlotPolarities); mods go where they fit (PantheonCapacity.fitBuild). With Forma allowed, each mod,
// aura or Exilus still without a matching slot takes one Forma. Returns { room(build), forma(build), from }.
function framePlannerRoom(frame, ownedOnly) {
  const C = PantheonCapacity;
  const own = ownedOnly ? framePlannerOwnedFrame(frame.name) : null;
  const rank = own ? own.rank : 30, doubled = own ? (own.features || []).includes('Catalyst/Reactor') : true;
  const mr = account && account.summary ? account.summary.mr : 0;
  const sp = frameSlotPolarities(frame.id, own);
  const fitOf = b => {
    const list = (b.mods || []).filter(Boolean);
    const f = C.fitBuild({ pool: sp.mods, exilus: sp.exilus, aura: sp.aura, mods: list.map(s => s.mod.polarity),
      exilusMod: b.exilus ? b.exilus.mod.polarity : '', auraMod: b.aura ? b.aura.mod.polarity : '', forma: framePlanner.forma });
    return { f, slots: list.map((s, i) => ({ mod: s.mod, rank: s.rank, polarity: f.mods[i] }))
      .concat(b.exilus ? [{ mod: b.exilus.mod, rank: b.exilus.rank, polarity: f.exilus }] : [], b.aura ? [{ mod: b.aura.mod, rank: b.aura.rank, polarity: f.aura }] : []) };
  };
  return {
    room: b => C.capacity({ rank, masteryRank: mr, doubled, slots: fitOf(b).slots }).remaining,
    forma: b => fitOf(b).f.forma,
    // The build as the build grid draws it (plan 22 step 4), with the capacity the planner counted.
    grid: b => { const x = fitOf(b); return Object.assign(PantheonBlocks.gridFromBuild(b, x.f, 2), { capacity: C.capacity({ rank, masteryRank: mr, doubled, slots: x.slots }) }); },
    from: sp.from
  };
}
// A suggested Warframe build as mod cards, laid out like the upgrade screen: aura and Exilus, the mods, the arcanes,
// the Archon shards.
function framePlannerBuildGrid(r) {
  const g = framePlannerRoom(r.frame, r.ownedOnly).grid(r.build);
  return buildGrid({ kind: 'warframe', capacity: g.capacity, aura: g.aura, exilus: g.exilus, mods: g.mods, arcanes: g.arcanes, shards: g.shards, width: 118 });
}
// (s52) The kinds of status this Warframe's abilities can inflict, for Arcane Impetus: its kit's own, and, while it is
// the Warframe on Hephaestus's bench, its Helminth ability and what its exalted weapons deal as they are modded there
// (every kind when one carries Secondary Encumber, which adds a second, random status).
function framePlannerStatusTypes(f) { return framePlannerImpetus(f).kinds; }
// (s53) The same with what gives each kind and what else the wiki's Arcane Impetus page says (PantheonAbilities.impetus).
function framePlannerImpetus(f) {
  const A = PantheonAbilities, onBench = typeof frameForge !== 'undefined' && frameForge.frameId === f.id, extra = [];
  const o = { extra, encumber: false, afflictions: false, otherStatuses: null, fitted: [], companionMods: [], companionWeaponTypes: null, syndicate: [] };
  if (onBench && typeof buildForgeIndex === 'function') {
    try {
      const idx = buildForgeIndex(), list = typeof forgeList === 'function' ? forgeList('ExportWeapons') : [];
      for (const [id, st] of Object.entries(frameForge.extras || {})) {
        const w = list.find(x => x.uniqueName === id);
        if (!w || !Array.isArray(w.damagePerShot)) continue;
        // (Its ability was replaced by a Helminth ability and nothing else summons it: it is not there.)
        if (A.exaltedUsable && !A.exaltedUsable(wiki.abilities, f.name, frameForge.helminth, w.name)) continue;
        const arc = st.arcane && idx.arcaneById.get(st.arcane.id);
        if (arc && arc.name === 'Secondary Encumber') { o.encumber = true; continue; }
        if (arc && arc.name === 'Melee Afflictions') o.afflictions = true;
        const mods = (st.mods || []).concat([st.exilus]).map(s => { const m = s && idx.modById.get(s.id); return m ? { mod: m, rank: s.rank } : null; });
        // (2026-12-26: Arcane Thermodynamic beside Arcane Impetus gives an exalted weapon Heat and Cold status.)
        const r = PantheonWeapon.computeWeapon({ weapon: w, mods, frameArcanes: frameForgeWeaponArcanes(idx, w, true), modSets: idx.modSets, conditions: {} });
        for (const [type, v] of Object.entries((r && r.perType) || {})) if (v > 0) extra.push(type);
      }
      o.fitted = (frameForge.mods || []).concat([frameForge.exilus]).map(s => { const m = s && idx.modById.get(s.id); return m ? m.name : ''; }).filter(Boolean);
      // The loadout this Warframe is in, when it is the one on the Loadout tab: its other weapons' kinds of status
      // (for Melee Afflictions) and its companion's mods.
      const gear = typeof forgeLoadoutGearForFrame === 'function' ? forgeLoadoutGearForFrame(idx, f.id) : null;
      if (gear) {
        o.otherStatuses = [];
        for (const g of gear.list || []) if (!g.companion && !g.exalted && g.status > 0) for (const k of Object.keys(g.types || {})) if (o.otherStatuses.indexOf(k) < 0) o.otherStatuses.push(k);
        o.companionMods = gear.companion ? (gear.companion.fitted || []).map(m => m && m.name).filter(Boolean) : [];
        // (Manifold Bond) what the companion's own weapon deals, as it is modded.
        // (The owner, 2026-11-27: this goes for every ability mod on the companion, and for the weapon's own
        // statuses as well as the ones its mods add.) The build's types hold both; with no build read, the
        // weapon's own types alone.
        const cw = (gear.list || []).find(g => g.companion && g.typesKnown) || (gear.list || []).find(g => g.companion);
        if (cw) { o.companionWeaponTypes = Object.keys(cw.typesKnown ? cw.types || {} : cw.innate || {}); o.companionWeapon = cw.name; o.companionWeaponOwnOnly = !cw.typesKnown; }
        // Syndicate radial effects: a Syndicate's own gun, or an augment mod fitted on a weapon.
        const words = m => (typeof PantheonNeeds !== 'undefined' ? PantheonNeeds.textOf(m) : '');
        if (A.syndicateEffects) o.syndicate = A.syndicateEffects((gear.list || []).filter(g => !g.companion).map(g => ({ name: g.name, melee: g.melee, fitted: (g.fitted || []).map(m => ({ name: m.name, text: words(m) })) })));
      }
    } catch (e) { /* the kit's own kinds stand */ }
  }
  if (!A.impetus) return { kinds: A.kitStatusTypes(wiki.abilities, f.name, onBench ? frameForge.helminth : null, extra), by: {}, count: 0, seconds: 20, notes: [] };
  return A.impetus(wiki.abilities, f.name, onBench ? frameForge.helminth : null, o);
}
// The box under the Warframe bench when Arcane Impetus is fitted: how many kinds, what gives each, how long it lasts.
function framePlannerImpetusBox(idx, f) {
  if (typeof frameForge === 'undefined' || frameForge.frameId !== f.id) return null;
  const has = (frameForge.arcanes || []).some(s => { const a = s && idx.arcaneById.get(s.id); return a && a.name === 'Arcane Impetus'; });
  if (!has) return null;
  const m = framePlannerImpetus(f);
  const groups = {};
  for (const k of m.kinds) (groups[m.by[k]] = groups[m.by[k]] || []).push(k);
  return el('div', { class: 'needs-box lo-gifts', role: 'note', 'data-impetus': String(m.count) },
    el('b', {}, 'Arcane Impetus: ' + (m.count ? m.count + PantheonFormat.word(m.count, ' kind', ' kinds') + ' of status from your abilities' : 'no status from your abilities, so it gives nothing here')),
    m.kinds.length ? el('ul', { class: 'needs-list' }, ...Object.keys(groups).map(why => el('li', {}, groups[why].join(', ') + ': ', el('span', { class: 'dim no-names' }, why)))) : null,
    el('p', { class: 'dim' }, 'Each kind adds its stack the moment your abilities first inflict it. The stacks last ' + m.seconds + ' seconds, and any damage from an ability starts the ' + m.seconds + ' seconds again. If they run out, every stack is lost. The "all on" column counts every kind listed here' + (m.kinds.length > m.count ? ', up to the most there can be (' + m.count + ')' : '') + '.'),
    ...m.notes.map(n => el('p', { class: 'dim' }, n)));
}
function framePlannerCtx(f) {
  return { table: wiki.abilities, frame: f.name, frameRow: f.base, entries: framePlannerEntries(), squad: framePlanner.squad, scoring: framePlanner.scoring, statusCount: Math.max(1, framePlannerStatusTypes(f).length),
    focusEffects: frameFocus().effects, damageBuffs: framePlannerDamageBuffs(f), weaponCoded: wiki.weaponCoded || null, critArcanes: framePlannerCritArcanes(f) };
}
// (2026-12-20, weapon-coded abilities B5) The ability buffs ticked on Hephaestus's Warframe bench that reach ability
// damage (Roar on all of it ...: PantheonLoadout.ABILITY_DAMAGE_REACH), for the Warframe on the bench only: the
// planner's ability damage measure counts them (PantheonFramePlanner.measure's damageBuffs). null with none ticked,
// for another Warframe, or while the bench is working its buffs out (that work measures the Warframe itself).
let framePlannerDmgBusy = false;
function framePlannerDamageBuffs(f) {
  if (framePlannerDmgBusy || !f || typeof frameForge === 'undefined' || frameForge.frameId !== f.id || typeof frameForgeAbilityBuffs !== 'function' ||
    typeof PantheonLoadout === 'undefined' || !PantheonLoadout.ABILITY_DAMAGE_REACH || !Object.values(frameForge.buffsOn || {}).some(Boolean)) return null;
  framePlannerDmgBusy = true;
  try {
    // (2026-12-26) With the bench's Arcane Thermodynamic while ticked as active.
    const idx = buildForgeIndex(), list = frameForgeAbilityBuffs(idx, f).concat(frameForgeArcaneDamageBuffs(idx)).filter(b => b.on && PantheonLoadout.ABILITY_DAMAGE_REACH[b.ability]);
    return list.length ? list : null;
  } catch (e) { return null; } finally { framePlannerDmgBusy = false; }
}
// (2026-12-20, ability crits) The bench's arcanes that give abilities flat critical chance (Arcane Avenger:
// PantheonLoadout.ABILITY_CRIT_ARCANES), each ticked as active on the bench (frameForge.buffsOn['arcane|<name>']), for
// the Warframe on the bench only: the planner's ability damage counts them in its crits. null with none ticked.
function framePlannerCritArcanes(f) {
  if (!f || typeof frameForge === 'undefined' || frameForge.frameId !== f.id || typeof PantheonLoadout === 'undefined' || !PantheonLoadout.ABILITY_CRIT_ARCANES ||
    typeof buildForgeIndex !== 'function') return null;
  try {
    const idx = buildForgeIndex(), on = frameForge.buffsOn || {};
    const list = (frameForge.arcanes || []).map(s => { const a = s && idx.arcaneById && idx.arcaneById.get(s.id); return a && PantheonLoadout.ABILITY_CRIT_ARCANES[a.name] && on['arcane|' + a.name] ? { name: a.name, rank: Number(s.rank) || 0, on: true } : null; }).filter(Boolean);
    return list.length ? list : null;
  } catch (e) { return null; }
}
// (s57) The planner's search, scores and results: with the Focus school's ways counted while its box is ticked.
function framePlannerScoreCtx(f) { return Object.assign(framePlannerCtx(f), { focusOn: !!framePlanner.focusOn }); }
// (s57, the owner: "account for what each focus school provides a loadout") The Focus school counted on a Warframe and
// its weapons: 'auto' (the loadout's own school when one is open, else the account's active one), 'none', or a school.
// Kept in this browser. What it gives is PantheonAmp.focusForWarframe: the account's unlocked ways at their ranks;
// nothing with none unlocked or no account read. None of it shows in the game's Arsenal, so it counts in
// "All on" (and a weapon's Focus buffs while ticked).
let frameFocusChoice = (() => { try { return localStorage.getItem('pantheon.frameFocus') || 'auto'; } catch (e) { return 'auto'; } })();
const frameFocusKept = { key: '', value: null };
function frameFocusSchool() {
  const A = typeof PantheonAmp !== 'undefined' ? PantheonAmp : null;
  if (!A || frameFocusChoice === 'none') return '';
  if (A.SCHOOLS.includes(frameFocusChoice)) return frameFocusChoice;
  const lo = typeof forgeLoadout !== 'undefined' && forgeLoadout && forgeLoadout.lo && typeof PantheonLoadout !== 'undefined' && PantheonLoadout.filled(forgeLoadout.lo) ? forgeLoadout.lo.focus : '';
  const acc = typeof account !== 'undefined' && account && account.summary && account.summary.focus ? account.summary.focus.active : '';
  return A.SCHOOLS.includes(lo) ? lo : A.SCHOOLS.includes(acc) ? acc : '';
}
function frameFocus() {
  const A = typeof PantheonAmp !== 'undefined' ? PantheonAmp : null, school = frameFocusSchool();
  const table = typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportUpgrades ? gameFiles.ExportUpgrades.ExportFocusUpgrades || [] : [];
  // (s57, the owner: "Focus with nothing unlocked should not count") Only the ways the account has unlocked count, at
  // their ranks. No way unlocked, or no account read (no Focus list known), counts nothing.
  const known = typeof account !== 'undefined' && account && account.summary && account.summary.focus && Array.isArray(account.summary.focus.ways) ? account.summary.focus.ways : null;
  // (Wave G [55]) With "count my plans" on (the Operator tab's Focus plan, focus-tree.js), the school's plan as if done.
  const plan = typeof focusPlanCounting === 'function' && focusPlanCounting(school);
  const ways = typeof focusWaysCounted === 'function' ? focusWaysCounted(table, known, school) : (known || []);
  const key = school + '|' + table.length + '|' + (known ? known.length + ':' + known.reduce((n, w) => n + (Number(w.level) || 0), 0) : 'none') + '|' + (plan ? focusPlanSig() : '');
  if (frameFocusKept.key !== key) { frameFocusKept.key = key; frameFocusKept.value = A && school && table.length ? Object.assign(A.focusForWarframe(table, ways, school), { fromAccount: !!known, fromPlan: plan }) : { school: '', effects: [], words: [], fromAccount: false, fromPlan: false }; }
  return frameFocusKept.value;
}
function frameFocusPick(v) {
  frameFocusChoice = v || 'auto';
  try { localStorage.setItem('pantheon.frameFocus', frameFocusChoice); } catch (e) { /* this page only */ }
  framePlanner.results = null;
}
// What the school gives a weapon, as buffs to tick (off at first, as the game's Arsenal shows none): Naramon's melee
// critical chance (a mod's percent), Madurai's Phoenix Talons (every physical type, like IPS mods).
function frameFocusWeaponBuffs() {
  // (Wave G: Void Fuel's ammo efficiency is a weapon number with no buff to tick: given in words, not here.)
  // (Wave E round 4) Lethal Levitation: weapon damage beside the base damage mods (the wiki: "additive to mods like Serration").
  return frameFocus().effects.filter(e => e.target === 'weapon' && (e.stat === 'critChance' || e.stat === 'physical' || e.stat === 'damage')).map(e => e.stat === 'damage'
    ? { ability: e.name, kind: 'damage', how: 'base', amount: e.value, only: e.only || '', on: false, words: 'Focus way, ' + (e.note || 'while it is up') + '; added to the base damage mods' }
    : e.stat === 'critChance'
    ? { ability: e.name, kind: 'critChance', how: 'critMod', amount: e.value, only: e.only || '', on: false, words: 'Focus way' + (e.note ? ', ' + e.note : '') + ', added to the mods\' critical chance' }
    : { ability: e.name, kind: 'damage', how: 'physical', amount: e.value, only: e.only || '', on: false, words: 'Focus way, all mission long; added to the physical mods' });
}
// What the school gives, in words, one line a way: "Stone Skin (Unairu): +200 armour, all mission long".
function frameFocusLine(e) {
  const pct = v => '+' + Math.round(v * 1000) / 10 + '%';
  const what = e.stat === 'armor' ? '+' + Math.round(e.value) + ' armour' : e.stat === 'energy' ? '+' + Math.round(e.value) + ' energy' : e.stat === 'energyRegen' ? '+' + e.value + ' energy a second'
    : e.stat === 'strength' ? pct(e.value) + ' Ability Strength' : e.stat === 'duration' ? pct(e.value) + ' Ability Duration' : e.stat === 'castSpeed' ? pct(e.value) + ' casting speed'
    : e.stat === 'critChance' ? pct(e.value) + ' melee critical chance' : e.stat === 'physical' ? pct(e.value) + ' physical damage on its weapons (not abilities)'
    // (Wave G [55]) The five ways that were words only.
    : e.stat === 'shieldRegen' ? pct(e.value) + ' shield regeneration' : e.stat === 'shieldDelay' ? Math.round(e.value * 1000) / 10 + '% shield regeneration delay'
    : e.stat === 'ammoEfficiency' ? pct(e.value) + ' ammo efficiency' : e.stat === 'firstAbilityDamage' ? pct(e.value) + ' damage on the first ability'
    : e.stat === 'freeCast' ? 'an ability cast free every ' + e.value + ' s' : e.stat === 'energyPickup' ? pct(e.value) + ' energy from each energy pickup'
    // (Wave E round 4) The last seven.
    : e.stat === 'damage' ? pct(e.value) + ' damage on every weapon' : e.stat === 'comboGain' ? 'twice the combo gain' : e.stat === 'comboDecay' ? 'the combo drops ' + e.value + ' at a time out of combat, not all at once'
    : e.stat === 'ccImmunity' ? 'no slow, stagger or knockdown for ' + e.value + ' s' : e.stat === 'invulnerable' ? 'the Warframe invulnerable for ' + e.value + ' s'
    : e.stat === 'revive' ? 'the Warframe revived after ' + e.value + ' kills' : e.stat === 'allyImmunity' ? 'no damage taken for ' + e.value + ' s'
    : pct(e.value) + ' ' + e.stat;
  return e.name + ': ' + what + (e.note ? ' (' + e.note + ')' : '') + (e.always ? ', all mission long' : ', while it is up');
}
// The Warframe tab's Focus row: the school chosen and what it gives, with the ways not turned into numbers in words.
function frameFocusBox(redraw) {
  const A = typeof PantheonAmp !== 'undefined' ? PantheonAmp : null;
  if (!A) return null;
  const fx = frameFocus(), school = frameFocusSchool();
  const autoName = (() => { const c = frameFocusChoice; frameFocusChoice = 'auto'; const s = frameFocusSchool(); frameFocusChoice = c; return s; })();
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Focus school counted' }, el('option', { value: 'auto' }, 'Focus school: ' + (autoName ? autoName + ' (the one in use)' : 'the one in use (none)')),
    el('option', { value: 'none' }, 'No Focus school'), ...A.SCHOOLS.map(s => el('option', { value: s }, s)));
  pick.value = frameFocusChoice;
  pick.addEventListener('change', () => { frameFocusPick(pick.value); redraw(); });
  const lines = fx.effects.map(e => el('li', {}, frameFocusLine(e)));
  return el('div', { class: 'bench-note focus-box', 'data-focus-school': school || 'none' }, el('div', { class: 'bench-heading' }, 'FOCUS SCHOOL'), el('div', { class: 'row-actions' }, pick),
    school ? (lines.length ? el('ul', { class: 'lo-extra' }, ...lines) : el('p', { class: 'dim' }, (fx.fromAccount ? 'None of ' + school + '\'s ways you have unlocked changes these numbers.' : 'Nothing is counted: no unlocked way is known.'))) : null,
    school && fx.words.length ? el('details', { class: 'dim' }, el('summary', {}, 'Also from ' + school + ', not in the numbers (' + fx.words.length + ')'), el('ul', { class: 'lo-extra' }, ...fx.words.map(w => el('li', {}, el('b', {}, w.name + ': '), w.text)))) : null,
    school ? el('p', { class: 'dim' }, 'Counted in "All on", not in "Arsenal": the game\'s upgrade screen shows no Focus way. ' + (fx.fromPlan ? 'Your Focus plan for ' + school + ', as if it were done (the Operator tab\'s plan; untick "Count my plans" there to count only what you have).' : fx.fromAccount ? 'Only the ways you have unlocked, at their ranks.' : 'Pantheon has no list of your unlocked ways (the account read has none), so nothing is counted.')) : null);
}
// The search options for one frame. kind: 'best' (one spoke's own climb), 'pick' (a quick fit) or 'wide'.
function framePlannerOpts(idx, f, ownedOnly, extra) {
  const F = PantheonFramePlanner, c = framePlannerCandidates(idx, f.name, ownedOnly), cap = framePlannerRoom(f, ownedOnly);
  const own = ownedOnly ? framePlannerOwnedFrame(f.name) : null;
  // Only what I own: the frame's own shards stay as they are (the account doesn't list loose shards).
  const build = F.emptyBuild();
  if (own && framePlanner.shardsOn) build.shards = (own.shards || []).slice(0, 5).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
  const held = framePlanner.frame === f.name;
  return Object.assign({
    // (s57) With the Focus school's ways counted in the scores when its box is ticked (measure's focusOn).
    ctx: framePlannerScoreCtx(f), build, mods: c.mods, exilus: c.exilus, auras: c.auras, arcanes: c.arcanes,
    shards: framePlanner.shardsOn && !ownedOnly ? F.SHARDS : [],
    helminth: framePlannerHelminth(ownedOnly), abilities: wiki.abilities.frames[f.name].abilities,
    invigorations: framePlanner.invigOn ? { offense: Object.keys(F.INVIGORATION.offense), utility: Object.keys(F.INVIGORATION.utility) } : null,
    anchors: held ? { mods: framePlanner.anchorMods, arcanes: framePlanner.anchorArcanes, keep: framePlanner.keep,
      helminth: framePlanner.anchorHelminth ? { ability: framePlanner.anchorHelminth.split('@')[0], slot: Number(framePlanner.anchorHelminth.split('@')[1]) || 1 } : null } : {},
    room: cap.room, conflicts: list => PantheonWeapon.modConflicts(list), scoring: framePlanner.scoring
  }, extra || {});
}

// How many things two builds differ in (a swap counts 2): mods, aura, Exilus, arcanes, shards, Helminth, invigorations.
function framePlannerParts(b) {
  const n = s => (s && s.mod ? s.mod.name : null);
  return [].concat((b.mods || []).map(n), [n(b.aura) && 'aura:' + n(b.aura), n(b.exilus) && 'ex:' + n(b.exilus)], (b.arcanes || []).map(n),
    (b.shards || []).map(s => 'shard:' + s.colour + s.stat + (s.tauforged ? 'T' : '')), [b.helminth && 'hel:' + b.helminth.ability + b.helminth.slot],
    [b.invigorations && b.invigorations.offense && 'inv:' + b.invigorations.offense, b.invigorations && b.invigorations.utility && 'inv:' + b.invigorations.utility]).filter(Boolean);
}
function framePlannerDiff(a, b) {
  const left = framePlannerParts(a), right = framePlannerParts(b);
  let d = 0;
  for (const x of left) { const i = right.indexOf(x); if (i >= 0) right.splice(i, 1); else d++; }
  return d + right.length;
}

// ---- Plan 23 step 5 (s48): the Warframe's exalted weapons, fitted after the Warframe ----
// For each suggestion shown, every exalted weapon the Warframe carries gets its own mods from the weapon planner's
// search (the most damage against the weapon planner's target), at the Ability Strength of that Warframe build. The
// best of them joins the build's Ability damage as a part of its own, "Exalted weapon", weighted by how often the
// build can keep the ability going, and scored against the best exalted weapon found in the game at 100% Strength
// (and on the account, with its own mods): the pair is scored together.
const FRAME_EXALTED_KEY = 'Exalted weapon \u00b7 damage a second to the target';
const FRAME_EXALTED_ROUNDS = 3;   // (wave E round 4 [19]) Warframe and exalted weapon searched in turn, at most this often
function framePlannerExaltedOf(f) {
  const A = PantheonAbilities;
  if (!A.exaltedWeapon || typeof plannerExaltedMake !== 'function' || !wiki.enemies || !wiki.enemies[planner.target]) return [];
  return A.associated(wiki.abilities, f, forgeList('ExportWeapons')).filter(x => x.kind === 'weapon');
}
function framePlannerExaltedSearch(idx, w, ownedOnly, wide) {
  return plannerSearchOne(idx, w, ownedOnly, { beam: wide ? 2 : 1, shortlist: wide ? 24 : 14, keep: 1, status: false, objective: PantheonPlanner.spokeObjective('weaponPower') }).results[0] || null;
}
function framePlannerFitExalted(idx, r, x) {
  const strength = Number(r.detail.abilityStats.stats.strength) > 0 ? Number(r.detail.abilityStats.stats.strength) : 1;
  const w = plannerExaltedMake(x, { strength });
  const s = w ? framePlannerExaltedSearch(idx, w, r.ownedOnly, true) : null;
  if (!s || !s.measures.weaponPower) return;
  let bare = 0;
  try { const ev = plannerEvaluator(w, false, r.ownedOnly)({ weapon: w, mods: new Array(8).fill(null), exilus: null, arcane: null, valence: null, frameArcanes: [], modSets: idx.modSets, conditions: Object.assign({}, planner.scoring.fight) }); bare = ev ? ev.dps : 0; } catch (e) { bare = 0; }
  (r.exalted = r.exalted || []).push({ weapon: w, build: s.build, dps: s.measures.weaponPower.value, bare, forma: s.forma, strength, item: x });
}
// Plan 23, the Warframe and its exalted weapon together (s48). The first pass picks the Warframe's mods without the
// weapon, so it does not know that Ability Strength makes the weapon hit harder. Here the Warframe is searched once
// more with the weapon counted: the weapon's damage a second with its mods, found at the first build's Strength,
// times how much the weapon's base damage changes at the tried build's Strength (the mods multiply the base, so the
// weapon's own mods need no new search to know this), weighted by how often the build keeps the ability going. A
// build that fits the profile better with the weapon counted takes the first one's place, and its weapon is fitted
// again at the new Strength. Returns true when the build changed.
function framePlannerRefineWithExalted(idx, r, bests, xb, prof) {
  const F = PantheonFramePlanner;
  const top = (r.exalted || []).slice().sort((a, b) => b.dps - a.dps)[0];
  if (!top || !top.item || !top.weapon || top.weapon.exalted.plain || !(top.weapon.totalDamage > 0) || !(top.dps > 0)) return false;
  const ctx = framePlannerCtx(r.frame), base0 = top.weapon.totalDamage, memo = new Map();
  const scaleAt = S => {
    const k = Math.round(S * 1000);
    if (!memo.has(k)) { const w = plannerExaltedMake(top.item, { strength: S }); memo.set(k, w && w.totalDamage > 0 ? w.totalDamage / base0 : 1); }
    return memo.get(k);
  };
  // A build's measures with the weapon's part added (on copies: the planner keeps some of these objects for reuse).
  const withWeapon = b => {
    const mm = F.measure(ctx, b), m = Object.assign({}, mm.measures);
    if (!m.abilityDamage) return m;
    const S = Number(mm.detail.abilityStats.stats.strength) > 0 ? Number(mm.detail.abilityStats.stats.strength) : 1, share = mm.detail.share == null ? 1 : mm.detail.share;
    const dps = top.dps * scaleAt(S);
    m.abilityDamage = Object.assign({}, m.abilityDamage, { parts: Object.assign({}, m.abilityDamage.parts, { [FRAME_EXALTED_KEY]: { part: 'Exalted weapon', unit: 'damage a second to the target', value: dps * share, raw: dps, lines: [] } }) });
    return m;
  };
  const refs = framePlannerWithExalted({ exalted: r.exalted, measures: withWeapon(r.build), detail: r.detail }, bests, xb);
  const found = F.searchFrame(framePlannerOpts(idx, r.frame, r.ownedOnly, { profile: prof, refs: refs.game, keep: 1, evaluate: withWeapon })).results[0];
  if (!found || framePlannerDiff(found.build, r.build) === 0) return false;
  const fitOf = b => { const x = F.rate(withWeapon(b), refs, prof, framePlanner.scoring); return (framePlanner.rankBy === 'account' ? x.fitAccount : x.fitGame); };
  const now = fitOf(r.build), then = fitOf(found.build);
  if (!(then.ok >= now.ok && then.fit > now.fit + 1e-6)) return false;
  const before = { strength: top.strength, dps: top.dps };
  const mm = F.measure(ctx, found.build);
  r.build = found.build; r.measures = mm.measures; r.detail = mm.detail;
  Object.assign(r, F.rate(r.measures, bests, prof, framePlanner.scoring));
  const cap = framePlannerRoom(r.frame, r.ownedOnly); r.forma = cap.forma(r.build); r.polFrom = cap.from;
  const items = r.exalted.map(x => x.item).filter(Boolean);
  r.exalted = [];
  for (const x of items) { try { framePlannerFitExalted(idx, r, x); } catch (e) { /* that weapon is left out */ } }
  const after = (r.exalted || []).slice().sort((a, b) => b.dps - a.dps)[0];
  r.together = { from: before, to: after ? { strength: after.strength, dps: after.dps } : null };
  return true;
}
// ---- Plan 23 step 6 (s48): a Warframe's other body (Sevagoth's Shadow, Orion beside Sirius) ----
// It has mods of its own and shares the Warframe's Archon shards and invigorations. For each suggestion shown, the
// body gets its own search for the same profile (its shards and invigorations held to the Warframe's, no Helminth
// ability of its own chosen), and is scored on its own against the same bests. The two are then weighed into one
// fit by how much of the time each is played (`framePlanner.bodyShare`, the player's own number, half and half until
// they set it; PantheonFramePlanner.weighBodies, s50). The list's order still goes by the Warframe itself.
function framePlannerBodiesOf(f) {
  const A = PantheonAbilities, rows = forgeList('ExportWarframes');
  return A.associated(wiki.abilities, f, []).filter(x => x.kind === 'body').map(x => {
    const e = rows.find(z => z.uniqueName === x.id), base = e ? PantheonFrameStats.forRow(Object.assign({}, e, { productCategory: 'Suits' })) : null;
    return base && wiki.abilities.frames[x.name] ? { name: x.name, id: x.id, base } : null;
  }).filter(Boolean);
}
// The bodies a Warframe has that this game data cannot measure (no base stats for them): named on the card.
function framePlannerBodiesUnknown(f) {
  const known = new Set(framePlannerBodiesOf(f).map(b => b.id));
  return PantheonAbilities.associated(wiki.abilities, f, []).filter(x => x.kind === 'body' && !known.has(x.id)).map(x => x.name);
}
function framePlannerFitBody(idx, r, body, prof, bests) {
  const F = PantheonFramePlanner;
  const start = Object.assign(F.emptyBuild(), { shards: (r.build.shards || []).slice(), invigorations: Object.assign({ offense: null, utility: null }, r.build.invigorations || {}) });
  const found = F.searchFrame(framePlannerOpts(idx, body, r.ownedOnly, { build: start, shards: [], helminth: [], invigorations: null, anchors: {}, profile: prof, refs: bests.game, beam: 2, keep: 1 })).results[0];
  if (!found) return;
  const cap = framePlannerRoom(body, r.ownedOnly);
  (r.bodies = r.bodies || []).push(Object.assign({ frame: body, build: found.build, measures: found.measures, forma: cap.forma(found.build) }, F.rate(found.measures, bests, prof, framePlanner.scoring)));
}
// The guard (plan 27 item 4, s50): a suggestion's Helminth ability that comes from another Warframe, and what
// getting it uses up (PantheonGuard.subsumeCheck); Archon shards that differ from the ones fitted.
function framePlannerGuardLine(r) {
  if (typeof PantheonGuard === 'undefined' || !r || !r.build) return null;
  const out = [];
  const h = r.build.helminth;
  if (h && h.ability) {
    const a = PantheonAbilities.helminth(wiki.abilities).find(x => x.name === h.ability);
    if (a) {
      const mine = account ? framePlannerMine().map(x => ({ name: x.name, builds: (x.builds || []).filter(c => (c.mods || []).some(Boolean)).length, forma: Number(x.forma) || 0 })) : null;
      const c = PantheonGuard.subsumeCheck({ ability: a.name, frame: a.frame, subsumed: (account && account.summary && account.summary.helminth && account.summary.helminth.subsumed) || [], owned: mine, keep: (typeof userSettings !== 'undefined' && userSettings && userSettings.keep) || [] });
      if (c.text) out.push(el('p', { class: c.level === 'warn' ? 'inv-warning' : 'dim', role: c.level === 'warn' ? 'alert' : null }, el('b', {}, c.needed ? 'Cannot be undone: ' : 'Helminth: '), c.text));
    }
  }
  const own = account ? framePlannerOwnedFrame(r.frame.name) : null, fitted = own ? (own.shards || []).filter(s => s && s.colour) : [];
  if (fitted.length && !r.ownedOnly) {
    const key = s => s.colour + '|' + s.stat + '|' + (s.tauforged ? 't' : ''), want = (r.build.shards || []).map(key);
    const out2 = fitted.filter(s => { const i = want.indexOf(key(s)); if (i < 0) return true; want.splice(i, 1); return false; });
    if (out2.length) out.push(el('p', { class: 'dim' }, el('b', {}, 'Your shards: '), 'this build swaps ' + out2.length + ' of the ' + fitted.length + ' Archon shards on your ' + r.frame.name + '. ' + PantheonGuard.step('shardRemove').loses));
  }
  return out.length ? el('div', {}, ...out) : null;
}
// The two bodies as one fit, with the share of the time as the other body in a box the player sets.
function framePlannerBodiesTogether(r) {
  if (!(r.bodies || []).length) return null;
  const side = b => (framePlanner.rankBy === 'account' ? b.fitAccount : b.fitGame), names = r.bodies.map(b => b.frame.name).join(' and ');
  // (Wave E round 4, A14) Until the player sets a number: the game's rule where it has one (Sevagoth's Death Well), else half and half.
  const set = framePlanner.bodyShare !== false && framePlanner.bodyShare != null && Number(framePlanner.bodyShare) >= 0, game = PantheonFramePlanner.bodyShare(r.frame.name);
  const share = Math.max(0, Math.min(100, set ? Number(framePlanner.bodyShare) : Math.round(game.share)));
  const w = PantheonFramePlanner.weighBodies(side(r), r.bodies.map(b => ({ name: b.frame.name, fit: side(b) })), share);
  const box = el('input', { class: 'field field-small', type: 'number', min: '0', max: '100', step: '5', value: String(share), 'aria-label': 'Percent of the time played as ' + names });
  box.addEventListener('change', () => { framePlanner.bodyShare = Math.max(0, Math.min(100, Number(box.value) || 0)); plannerStore.set('frameBodyShare', framePlanner.bodyShare); framePlannerRedraw(); });
  const missed = w.below.filter(x => x.body).map(x => x.body + ': ' + (x.spoke === 'uptime' ? 'Energy and uptime' : PLANNER_PLAIN_SPOKE[x.spoke]) + ' ' + plannerScoreText(x.score) + ', you asked for ' + x.floor);
  return el('p', {}, el('b', {}, 'Both together: '), plannerScoreText(w.fit) + ', with ', box, ' % of the time played as ' + names + (set ? ' (your own number).' : ' (' + game.how + '; set your own).')
    + (missed.length ? ' Below your minimum as ' + missed.join('; ') + '.' : '') + ' The list\'s order goes by ' + r.frame.name + ' alone.');
}
// What 10 means for the "Exalted weapon" part: the most damage any exalted weapon was found to do at 100% Strength.
function framePlannerExaltedBestKey() {
  const s = planner.scoring;
  return ['x2', catalogueBuild, planner.target, planner.level, planner.steelPath ? 'sp' : '', JSON.stringify(PantheonPlanner.crowdOf(planner.profile)), JSON.stringify(s.fight), account ? account.mods.length : 0].join('|');
}
// The build's measures with its best exalted weapon as a part of Ability damage, and the bests with that part's best.
function framePlannerWithExalted(r, bests, xb) {
  const top = (r.exalted || []).slice().sort((a, b) => b.dps - a.dps)[0];
  if (!top || !r.measures.abilityDamage) return bests;
  const share = r.detail.share == null ? 1 : r.detail.share, n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  r.measures.abilityDamage.parts[FRAME_EXALTED_KEY] = { part: 'Exalted weapon', unit: 'damage a second to the target', value: top.dps * share, raw: top.dps,
    lines: [top.weapon.name + ' with its own mods: ' + n(top.dps) + ' damage a second'] };
  const add = (b, v) => { const out = Object.assign({}, b || {}, { parts: Object.assign({}, (b && b.parts) || {}) }); out.parts.abilityDamage = Object.assign({}, out.parts.abilityDamage || {}, { [FRAME_EXALTED_KEY]: Math.max(v || 0, 1) }); return out; };
  return { game: add(bests.game, xb.game), account: add(bests.account, xb.account || xb.game) };
}

// The key the bests are kept under (the game's side is the same key less its last part, the account's).
function framePlannerBestsKey(mineNames) {
  return ['v4', catalogueBuild, JSON.stringify(framePlanner.scoring), framePlanner.squad, framePlanner.helminthOn, framePlanner.invigOn, framePlanner.shardsOn, framePlanner.forma, account ? account.mods.length + '/' + mineNames.size : 'none'].join('|');
}
// The bests in the game the planner last worked out and kept, or null when it has not run with these settings
// (Athena scores your own Warframe configs against them, s50).
function framePlannerKeptGameBests() {
  const key = framePlannerBestsKey(new Set(framePlannerMine().map(a => a.name))), gkey = key.slice(0, key.lastIndexOf('|'));
  return framePlanner.bests['frameBestsGame' + gkey] || plannerCacheGet('frameBestsGame', gkey) || null;
}
function framePlannerRun() {
  const F = PantheonFramePlanner, idx = buildForgeIndex(), prof = planner.profile;
  const all = framePlannerFrames();
  if (!all.length) { framePlanner.message = 'The game data has no Warframes yet.'; framePlannerRedraw(); return; }
  const mineNames = new Set(framePlannerMine().map(a => a.name));
  const held = framePlanner.frame ? all.filter(f => f.name === framePlanner.frame) : null;
  // v2: the wiki's table of mods that cannot be fitted together (bests found with such pairs, as Umbral Fiber with
  // Steel Fiber, are stale). v3: the frame's own slot polarities and the aura slot's (capacity changed).
  // v4 (s48): bests are searched only on the Warframes whose kit has a part in the spoke.
  const key = framePlannerBestsKey(mineNames);
  // The game's side and the account's are kept apart (s48 audit): a new mod on the account no longer sends the
  // planner through every Warframe in the game again (about 700 searches), only through your own.
  const gkey = key.slice(0, key.lastIndexOf('|')), keptOf = (name, k) => (framePlanner.bests[name + k] || plannerCacheGet(name, k));
  let gameB = keptOf('frameBestsGame', gkey), accB = account ? keptOf('frameBestsAccount', key) : { survival: 0, parts: {} };
  const saveBests = () => {
    framePlanner.bests['frameBestsGame' + gkey] = bests.game; plannerCacheSet('frameBestsGame', gkey, bests.game, 6);
    if (account) { framePlanner.bests['frameBestsAccount' + key] = bests.account; plannerCacheSet('frameBestsAccount', key, bests.account, 6); }
  };
  let bests = gameB && accB ? { game: gameB, account: accB } : null;
  const found = { game: [], account: [] }, picks = [], results = [];
  const jobs = [];
  const spokes = ['survival', 'abilityDamage', 'weaponPower', 'crowdControl', 'utility'].concat(framePlanner.squad ? ['support'] : []);
  // A Warframe whose own kit does nothing for a spoke is not searched for that spoke's best (s48 audit: a third of
  // the first run's searches). It could only reach one through a Helminth ability, which the Warframes that do have
  // a part there can take as well; and a wider search that still finds more raises the best afterwards.
  const kitParts = new Map();
  const worthIt = (f, s) => {
    if (s === 'survival') return true;
    if (!kitParts.has(f.name)) { let m = null; try { m = F.measure(framePlannerScoreCtx(f), F.emptyBuild()).measures; } catch (e) { m = null; } kitParts.set(f.name, m); }
    const m = kitParts.get(f.name);
    return !m || !!(m[s] && Object.keys(m[s].parts || {}).length);
  };
  if (!gameB) for (const f of all) for (const s of spokes) if (worthIt(f, s)) jobs.push({ kind: 'best', f, s, ownedOnly: false });
  if (!accB) for (const f of all.filter(f => mineNames.has(f.name))) for (const s of spokes) if (worthIt(f, s)) jobs.push({ kind: 'best', f, s, ownedOnly: true });
  let phase = 'finding the best in the game and on your account', done = 0, total = jobs.length, stage = bests ? 'pick' : 'bests';
  framePlanner.results = null; framePlanner.sens = null; framePlanner.message = '';
  const show = () => {
    framePlanner.running = { phase, done, total };
    const bar = document.getElementById('frame-planner-progress');
    if (bar) bar.textContent = 'Working: ' + phase + ', ' + done + ' of ' + total + '…';
  };
  const queue = () => {
    if (stage === 'bests') {
      bests = { game: gameB || F.bests(found.game), account: accB || F.bests(found.account) };
      saveBests();
      stage = 'pick';
    }
    if (stage === 'pick') {
      stage = 'wide';
      if (!held) {
        const pool = all.filter(f => !framePlanner.owned || mineNames.has(f.name));
        for (const f of pool) jobs.push({ kind: 'pick', f });
        phase = 'choosing the Warframes that fit your profile'; done = 0; total = jobs.length;
        if (jobs.length) return true;
      }
    }
    if (stage === 'wide') {
      stage = 'done';
      picks.sort((a, b) => b.objective - a.objective);
      const list = held || picks.slice(0, 5).map(p => p.f);
      for (const f of list) jobs.push({ kind: 'wide', f });
      phase = held ? 'searching ' + held[0].name : 'searching the best five widely'; done = 0; total = jobs.length;
      return jobs.length > 0;
    }
    return false;
  };
  const step = () => {
    const t0 = Date.now();
    while (jobs.length && Date.now() - t0 < WORK_SLICE_MS) {
      const j = jobs.shift();
      try {
        if (j.kind === 'best') {
          const r = F.searchFrame(framePlannerOpts(idx, j.f, j.ownedOnly, { objective: F.spokeObjective(j.s), beam: 1, keep: 1, shortlist: { mods: 10, auras: 4, exilus: 4, arcanes: 6, helminth: 6 }, anchors: {} }));
          if (r.results[0]) (j.ownedOnly ? found.account : found.game).push(r.results[0].measures);
        } else if (j.kind === 'pick') {
          const r = F.searchFrame(framePlannerOpts(idx, j.f, framePlanner.owned, { profile: prof, refs: bests.game, beam: 1, keep: 1, shortlist: { mods: 10, auras: 4, exilus: 4, arcanes: 6, helminth: 6 } }));
          if (r.results[0]) picks.push({ f: j.f, objective: r.results[0].objective });
        } else {
          const r = F.searchFrame(framePlannerOpts(idx, j.f, framePlanner.owned, { profile: prof, refs: bests.game, keep: held ? 5 : 2 }));
          for (const x of r.results) results.push(Object.assign(x, { frame: j.f, ownedOnly: framePlanner.owned }));
        }
      } catch (e) { /* a frame the maths cannot work out is skipped */ }
      done++;
    }
    show();
    if (jobs.length || queue()) { setTimeout(step, 0); return; }
    // A wider search can beat a best from the quick pass: the best found is raised to it (and kept).
    let raised = false;
    for (const r of results) raised = F.raise(bests, r.measures, r.ownedOnly) || raised;
    if (raised) saveBests();
    for (const r of results) {
      Object.assign(r, F.rate(r.measures, bests, prof, framePlanner.scoring));
      r.detail = F.measure(framePlannerScoreCtx(r.frame), r.build).detail;
      const cap = framePlannerRoom(r.frame, r.ownedOnly); r.forma = cap.forma(r.build); r.polFrom = cap.from;
    }
    const by = r => (framePlanner.rankBy === 'account' ? r.fitAccount : r.fitGame);
    results.sort((a, b) => (by(b).ok - by(a).ok) || by(b).fit - by(a).fit);
    // Variety: a build one change away from a shown one of the same frame is folded under it, and at most two builds of
    // a frame are shown (a held frame: any number).
    const shown = [];
    for (const r of results) {
      const same = shown.filter(s => s.frame.name === r.frame.name);
      const near = same.find(s => framePlannerDiff(s.build, r.build) <= 2);
      if (near) { (near.folded = near.folded || []).push(r); continue; }
      if (!held && same.length >= 2) continue;
      shown.push(r);
      if (shown.length >= 8) break;
    }
    // Exalted weapons (plan 23 step 5): fitted for the builds shown, in steps so the page stays usable; then the rest.
    const xkey = framePlannerExaltedBestKey();
    let xb = framePlanner.exaltedBests && framePlanner.exaltedBests.key === xkey ? framePlanner.exaltedBests : null;
    const xjobs = [];
    let withX = false;
    try {
      for (const r of shown) for (const x of framePlannerExaltedOf(r.frame)) { xjobs.push({ r, x }); withX = true; }
      for (const r of shown) { for (const body of framePlannerBodiesOf(r.frame)) xjobs.push({ r, body }); r.bodiesUnknown = framePlannerBodiesUnknown(r.frame); }
      if (withX && !xb) {
        xb = { key: xkey, game: 0, account: 0 };
        const ids = new Set(forgeList('ExportWeapons').map(w => w.uniqueName)), mineIds = new Set(account && account.arsenal ? account.arsenal.map(a => a.type) : []);
        for (const x of PantheonAbilities.exaltedList(wiki.abilities).filter(x => ids.has(x.id))) { xjobs.unshift({ best: x, ownedOnly: false }); if (mineIds.has(x.id)) xjobs.unshift({ best: x, ownedOnly: true }); }
      }
    } catch (e) { xjobs.length = 0; withX = false; }
    phase = 'fitting what the Warframes carry'; done = 0; total = xjobs.length;
    const stepX = () => {
      const t0 = Date.now();
      while (xjobs.length && Date.now() - t0 < WORK_SLICE_MS) {
        const j = xjobs.shift();
        try {
          if (j.best) {
            const w = plannerExaltedMake(j.best, { strength: 1 }), s = w ? framePlannerExaltedSearch(idx, w, j.ownedOnly, false) : null;
            const v = s && s.measures.weaponPower ? s.measures.weaponPower.value : 0;
            if (v > xb.game) xb.game = v;
            if (j.ownedOnly && v > xb.account) xb.account = v;
          } else if (j.body) framePlannerFitBody(idx, j.r, j.body, prof, bests);
          else framePlannerFitExalted(idx, j.r, j.x);
        } catch (e) { /* a weapon the maths cannot work out is left out */ }
        done++;
      }
      if (xjobs.length) { show(); setTimeout(stepX, 0); return; }
      // The Warframes that carry an exalted weapon, searched once more with the weapon counted (one a step).
      const rjobs = withX && xb ? shown.filter(r => r.exalted && r.exalted.length) : [];
      if (!rjobs.length) { finish(); return; }
      phase = 'choosing each Warframe\'s mods with its exalted weapon counted'; done = 0; total = rjobs.length;
      const stepR = () => {
        const r = rjobs.shift();
        // (Wave E round 4 [19]) Round after round until the build stops changing (at most FRAME_EXALTED_ROUNDS): each
        // round's build fits the weapon again at its Strength, and the next round searches the Warframe with that
        // weapon's new mods, so the two settle together instead of after one pass.
        try {
          let rounds = 0, from = null;
          while (rounds < FRAME_EXALTED_ROUNDS && framePlannerRefineWithExalted(idx, r, bests, xb, prof)) { if (!from && r.together) from = r.together.from; rounds++; }
          if (rounds && from && r.together) r.together = Object.assign({}, r.together, { from, rounds });
        } catch (e) { /* the build found so far stays */ }
        done++;
        if (rjobs.length) { show(); setTimeout(stepR, 0); return; }
        // Two suggestions of a Warframe that became the same build are one; one change apart, the later is folded.
        for (let i = shown.length - 1; i > 0; i--) {
          const near = shown.slice(0, i).find(s => s.frame.name === shown[i].frame.name && framePlannerDiff(s.build, shown[i].build) <= 2);
          if (!near) continue;
          const gone = shown.splice(i, 1)[0];
          if (framePlannerDiff(near.build, gone.build) > 0) (near.folded = near.folded || []).push(gone);
        }
        finish();
      };
      show(); setTimeout(stepR, 0);
    };
    const finish = () => {
    let shownBests = bests;
    if (withX && xb) {
      framePlanner.exaltedBests = xb;
      for (const r of shown) {
        if (!r.exalted || !r.exalted.length) continue;
        const b2 = framePlannerWithExalted(r, bests, xb);
        Object.assign(r, F.rate(r.measures, b2, prof, framePlanner.scoring));
        shownBests = b2;
      }
      shown.sort((a, b) => (by(b).ok - by(a).ok) || by(b).fit - by(a).fit);
    }
    // Sensitivity (E1): the top few measured again with each guessed setting at half and double.
    const tested = shown.slice(0, FRAME_SENS_TOP);
    if (tested.length > 1) {
      try {
        const s = F.sensitivity(tested.map(r => ({ ctx: framePlannerScoreCtx(r.frame), build: r.build })), bests, prof, framePlanner.scoring, framePlanner.rankBy);
        tested.forEach((r, i) => { r.sens = Object.assign({ rank: i + 1 }, s.cards[i]); });
        framePlanner.sens = { steady: s.steady, n: tested.length, variants: s.variants };
      } catch (e) { framePlanner.sens = null; }
    }
    framePlanner.results = shown;
    framePlanner.bestsShown = shownBests;
    framePlanner.running = null;
    framePlannerRedraw();
    };
    if (xjobs.length) { show(); setTimeout(stepX, 0); } else finish();
  };
  if (!jobs.length) queue();
  show(); framePlannerRedraw();
  setTimeout(step, 0);
}

// One suggestion's card (20b sections 1-3: headline, plain card, "How we worked it out").
function framePlannerCard(r, i, prof) {
  const F = PantheonFramePlanner, bests = framePlanner.bestsShown || {};
  const fit = framePlanner.rankBy === 'account' ? r.fitAccount : r.fitGame;
  const own = framePlannerOwnedFrame(r.frame.name);
  const head = F.headline(r, { detail: r.detail, bests: bests.game, scoring: framePlanner.scoring, forma: r.forma, build: r.build });
  const cards = F.cards(r, r.detail, { side: framePlanner.rankBy, scoring: framePlanner.scoring });
  const missing = r.ownedOnly || !account ? [] : F.missing(r.build, { modRank: plannerOwnedRank, helminth: framePlannerHelminthOwned(), shards: null });
  const scoreLine = sc => F.SPOKES.filter(s => sc[s] != null).map(s => (s === 'weaponPower' ? 'Weapon buffs' : PLANNER_PLAIN_SPOKE[s]) + ' ' + plannerScoreText(sc[s])).join(' · ');
  const src = PantheonPlanner.sourcesByKind(F.sourcesOf(r.detail, framePlanner.scoring));
  const kitLines = Object.entries(cards.kit).filter(([k]) => k !== 'how').map(([spoke, c]) => el('p', {}, el('b', {}, spoke + ': '), c.lines.slice(0, 3).join(' · ')));
  const sens = r.sens && framePlanner.sens && framePlanner.sens.n > 1
    ? (r.sens.steady ? el('p', {}, el('b', {}, '✓ Solid pick: '), 'stays #' + r.sens.rank + ' even if your missions play out differently.')
      : el('p', {}, el('b', {}, '⚠ Close call: '), (r.sens.flips[0].to > r.sens.flips[0].from ? 'drops to #' : 'moves up to #') + r.sens.flips[0].to + ' ' + (r.sens.flips[0].plain || 'with ' + r.sens.flips[0].text) + '.'))
    : '';
  const maths = el('details', { ontoggle: e => { r.showMaths = e.target.open; } }, el('summary', {}, 'How we worked it out'),
    el('p', { class: 'dim' }, el('b', {}, 'Survival: '), cards.survival.how.join(' ')),
    el('p', { class: 'dim' }, el('b', {}, 'Energy and uptime: '), cards.uptime.how.join(' ')),
    el('p', { class: 'dim' }, el('b', {}, 'Abilities: '), (cards.kit.how || []).join(' ')),
    ...cards.how.map(t => el('p', { class: 'dim' }, t)),
    r.exalted && r.exalted.length ? el('p', { class: 'dim' }, el('b', {}, 'Exalted weapons: '), 'each gets the mods that do the most damage against the weapon planner\'s target (' + planner.target + ' level ' + planner.level + (planner.steelPath ? ', Steel Path' : '')
      + '), worked out on the wiki\'s damage at the ability\'s top rank times this build\'s Ability Strength. The strongest counts in Ability damage as "Exalted weapon", for the share of the time the build can keep it going, against the best exalted weapon found in the game at 100% Strength. The Warframe\'s mods are chosen first without the weapon, then once more with it counted (its damage follows the build\'s Ability Strength); the build that fits better is shown. The close-call check does not count this part; the energy the weapon drains is in Energy and uptime.') : '',
    r.together ? el('p', { role: 'status' }, 'Chosen with the exalted weapon counted: Ability Strength ' + Math.round(r.together.from.strength * 100) + '% \u2192 ' + (r.together.to ? Math.round(r.together.to.strength * 100) + '%' : 'changed')
      + (r.together.to ? ', the weapon\'s damage a second ' + Math.round(r.together.from.dps).toLocaleString(PantheonFormat.locale()) + ' \u2192 ' + Math.round(r.together.to.dps).toLocaleString(PantheonFormat.locale()) : '') + (r.together.rounds > 1 ? ' (the Warframe and the weapon searched in turn, ' + r.together.rounds + ' rounds)' : '') + '.') : '',
    el('p', { class: 'dim' }, 'Capacity: ' + (r.forma ? r.forma + ' Forma (for the mods, aura or Exilus the Warframe has no slot of their polarity for).' : 'fits without Forma.') + ' Slot polarities: '
      + (r.polFrom === 'saved' ? 'your correction saved in Hephaestus.' : r.polFrom === 'account' ? 'your Forma from your account and the Warframe\'s own (wiki).' : r.polFrom === 'wiki' ? 'the Warframe\'s own (wiki).' : 'none known, every slot taken as blank.')),
    el('p', { class: 'dim' }, 'Match with what you asked for: ' + plannerScoreText(r.fitGame.fit) + ' against the best in the game, ' + plannerScoreText(r.fitAccount.fit) + ' against your own best. Per spoke against your own best: ' + scoreLine(r.account) + '.'),
    r.sens && r.sens.flips && r.sens.flips.length ? el('p', { class: 'dim' }, 'Close calls (each estimate moved to half and double, the top ' + framePlanner.sens.n + ' worked out again): ' + r.sens.flips.map(f => '#' + f.from + ' → #' + f.to + ' with ' + f.text).join('; ') + '.') : '',
    el('p', { class: 'dim' }, el('b', {}, 'Where the numbers come from')),
    el('ul', {}, ...PantheonPlanner.SOURCE_KINDS.filter(k => src[k].length).map(k => el('li', {}, el('b', {}, (k === 'judgement' ? '⚑ ' : '') + PLANNER_PLAIN_SOURCE[k] + ': '), src[k].map(s => s.what + (s.page ? ' (' + s.page + ')' : '')).join('; ') + '.'))));
  if (r.showMaths) maths.open = true;
  return el('div', { class: 'card', style: 'margin:8px 0;padding:8px' }, el('div', { style: 'display:flex;gap:16px;flex-wrap:wrap' },
    plannerRadar(prof.sliders, r.game, r.account, 200),
    el('div', { style: 'flex:1;min-width:260px' },
      // (Redesign, s57) The head of a suggestion: its place, picture and name, how well it fits what you asked for as a
      // ring, what it is as a pill, and its scores (with energy) as bars out of 10.
      el('div', { class: 'pl-head' },
        el('span', { class: 'om-num' }, String(i + 1)),
        typeof itemPicture === 'function' ? itemPicture(r.frame.id, 'm', '') : null,
        el('h3', {}, r.frame.name + (own ? ' (yours)' : '')),
        typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(fit.fit || 0, 10, { size: 64, digits: 1, label: 'fits what you asked for', colour: fit.ok ? 'var(--ok)' : 'var(--wait)' }) : null),
      el('div', { class: 'world-chips' }, el('span', { class: 'world-task lugh-started' }, head.text || 'An all-rounder')),
      fit.below.length ? el('p', {}, 'Below your minimum: ' + fit.below.map(b => (b.spoke === 'uptime' ? 'Energy and uptime' : PLANNER_PLAIN_SPOKE[b.spoke]) + ' ' + plannerScoreText(b.score) + ', you asked for ' + b.floor).join('; ') + '.') : '',
      typeof PantheonCharts !== 'undefined' ? PantheonCharts.bars(F.SPOKES.filter(s => r.game[s] != null).map(s => ({ label: s === 'weaponPower' ? 'Weapon buffs' : PLANNER_PLAIN_SPOKE[s], value: r.game[s], text: plannerScoreText(r.game[s]) + (prof.sliders && prof.sliders[s] != null ? ' · you want ' + prof.sliders[s] : '') }))
        .concat([{ label: 'Energy and uptime', value: r.uptime || 0, text: plannerScoreText(r.uptime || 0) }]), { label: 'Scores out of 10 against the best in the game', max: 10 })
        : el('p', { class: 'dim' }, scoreLine(r.game) + ' · Energy and uptime ' + plannerScoreText(r.uptime || 0)),
      sens,
      framePlannerBuildGrid(r),
      el('ul', { class: 'dim' }, ...cards.build.map(t => el('li', {}, t))),
      (r.bodiesUnknown || []).length ? el('p', { class: 'dim' }, r.bodiesUnknown.join(' and ') + PantheonFormat.word(r.bodiesUnknown.length, ' has', ' have') + ' mods of its own, but your game data has no base stats for it, so it isn\'t planned here. Newer game data (M\u00edmir) should bring them.') : null,
      // Its other body with mods of its own (plan 23 step 6), scored on its own.
      ...(r.bodies || []).map(b => el('div', {},
        el('p', {}, el('b', {}, b.frame.name + ': '), 'its own mods for the same wishes (it shares ' + r.frame.name + '\'s Archon shards and invigorations). On its own it fits what you asked for ' + plannerScoreText((framePlanner.rankBy === 'account' ? b.fitAccount : b.fitGame).fit)
          + (b.forma ? ' \u00b7 ' + b.forma + ' Forma' : '') + '.'),
        el('p', { class: 'dim' }, scoreLine(b.game)),
        framePlannerBuildGrid({ frame: b.frame, build: b.build, ownedOnly: r.ownedOnly }))),
      framePlannerGuardLine(r),
      framePlannerBodiesTogether(r),
      // Its exalted weapons with the mods fitted for this build (plan 23 step 5).
      ...(r.exalted || []).map(x => el('div', {},
        el('p', {}, el('b', {}, x.weapon.name + ': '), Math.round(x.dps).toLocaleString(PantheonFormat.locale()) + ' damage a second against a level ' + planner.level + ' ' + planner.target + (planner.steelPath ? ' (Steel Path)' : '') + ' with these mods'
          + (x.bare > 0 ? ' (' + Math.round(x.bare).toLocaleString(PantheonFormat.locale()) + ' with none)' : '') + (x.weapon.exalted.plain ? '' : ', at this build\'s ' + Math.round(x.strength * 100) + '% Ability Strength') + (x.forma ? ' \u00b7 ' + x.forma + ' Forma' : '') + '.'),
        plannerBuildGrid({ weapon: x.weapon, build: x.build }))),
      el('p', {}, cards.survival.lines.slice(0, 2).join(' · ')),
      el('p', {}, cards.uptime.lines.slice(0, 2).join(' · ')),
      ...kitLines,
      el('p', { class: 'dim' }, 'Based on the game files and the wiki. ' + src.judgement.length + ' numbers are estimates (listed under "How we worked it out").'),
      r.folded && r.folded.length ? el('p', { class: 'dim' }, r.folded.length + ' almost the same build' + PantheonFormat.s(r.folded.length) + ' (one change away) left out.') : '',
      typeof frameForgeFromPlanner === 'function' ? el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Open this build on Hephaestus\'s Warframe tab, to change it and save it.', onclick: () => {
        frameForgeFromPlanner(r.frame, r.build, framePlannerRoom(r.frame, r.ownedOnly).grid(r.build));
        // Its exalted weapons' builds go into their own configs there.
        if (typeof plannerFillExtra === 'function') for (const x of r.exalted || []) plannerFillExtra(x.weapon, x.build);
        // Its other body's build goes into that body's config (mods, aura, Exilus, its two arcanes).
        for (const b of r.bodies || []) {
          const st = frameForgeExtra(b.frame.id), ref = s => (s && s.mod && s.mod.uniqueName ? { id: s.mod.uniqueName, rank: s.rank } : null), nb = PantheonFramePlanner.normal(b.build);
          const g = framePlannerRoom(b.frame, r.ownedOnly).grid(b.build);
          st.mods = Array.from({ length: 8 }, (_, i) => ref(nb.mods[i])); st.aura = ref(nb.aura); st.exilus = ref(nb.exilus); st.arcanes = [ref(nb.arcanes[0]), ref(nb.arcanes[1])];
          st.polarities = { mods: Array.from({ length: 8 }, (_, i) => (g.mods[i] && g.mods[i].polarity) || ''), aura: (g.aura && g.aura.polarity) || '', exilus: (g.exilus && g.exilus.polarity) || '', stance: '' };
          st.from = 'planner'; st.config = null; st.open = null;
        }
        PantheonBlocks.rememberTab('hephaestus', 'frame');
        show('hephaestus');
      } }, 'Open in Hephaestus')) : '',
      missing.length ? el('p', {}, el('b', {}, 'You don\'t have: '), missing.map(m => m.name + (m.have == null ? '' : ' (yours is rank ' + m.have + ', this wants ' + m.rank + ')')).join(', ') + '.') : '',
      maths)));
}

function framePlannerSection() {
  const kids = [el('h2', {}, 'Warframe planner')];
  const wrap = () => el('section', { class: 'section' }, ...kids);
  if (typeof PantheonFramePlanner === 'undefined' || typeof PantheonSustain === 'undefined' || typeof planner === 'undefined') { kids.push(el('p', { class: 'dim' }, 'The Warframe planner is not loaded.')); return wrap(); }
  if (!wiki || !wiki.abilities) { if (!omoikaneWikiAsked) { omoikaneWikiAsked = true; loadWiki().then(omoikaneRedraw); } kids.push(el('p', { class: 'dim' }, 'Reading the tables…')); return wrap(); }
  const F = PantheonFramePlanner, prof = planner.profile, sc = framePlanner.scoring;
  const frames = framePlannerFrames(), mine = new Set(framePlannerMine().map(a => a.name));
  kids.push(el('p', { class: 'dim' }, 'Pantheon suggests Warframe builds for what you asked for on the Weapon planner tab (its sliders and minimums): mods, arcanes, Archon shards, a Helminth ability and invigorations.'));
  if (!frames.length) { kids.push(el('p', { class: 'dim' }, 'The game data is not loaded yet.')); return wrap(); }
  const reset = () => { framePlanner.results = null; framePlannerRedraw(); };
  const box = (label, get, set) => { const cb = el('input', { type: 'checkbox' }); cb.checked = get(); cb.addEventListener('change', () => { set(cb.checked); reset(); }); return el('label', {}, cb, ' ' + label); };

  // ---- Which Warframe, and the limits ----
  const fSel = el('select', { class: 'field', 'aria-label': 'Warframe to build' }, el('option', { value: '' }, 'Any Warframe (Pantheon picks)'),
    ...frames.filter(f => !framePlanner.owned || mine.has(f.name)).map(f => el('option', { value: f.name }, f.name + (mine.has(f.name) ? ' (yours)' : ''))));
  fSel.value = framePlanner.frame;
  fSel.addEventListener('change', () => { framePlanner.frame = fSel.value; framePlanner.anchorMods = []; framePlanner.anchorArcanes = []; framePlanner.anchorHelminth = ''; framePlanner.keep = []; reset(); });
  kids.push(el('p', {}, 'Build ', fSel, ' ', clearSelection('planner-frame')),
    el('p', {}, box('Only what I own', () => framePlanner.owned, v => { framePlanner.owned = v; framePlanner.frame = ''; }), ' · ',
      box('Playing in a squad', () => framePlanner.squad, v => { framePlanner.squad = v; }), ' · ',
      box('Helminth abilities', () => framePlanner.helminthOn, v => { framePlanner.helminthOn = v; }), ' · ',
      box('Invigorations', () => framePlanner.invigOn, v => { framePlanner.invigOn = v; }), ' · ',
      box('Archon shards', () => framePlanner.shardsOn, v => { framePlanner.shardsOn = v; }), ' · ',
      box('Forma allowed', () => framePlanner.forma, v => { framePlanner.forma = v; }), ' · ',
      // (s57) The Focus school's ways in the scores (frameFocus: the school in use, or the Warframe tab's choice).
      box('Focus school' + (frameFocusSchool() ? ' (' + frameFocusSchool() + ')' : ''), () => framePlanner.focusOn, v => { framePlanner.focusOn = v; })),
    framePlanner.owned ? el('p', { class: 'dim' }, 'Only what you own: your mods at the ranks you have, the Helminth abilities you have fed, and your Warframe\'s own Archon shards as they are.') : '');

  // ---- Held fixed (a chosen frame): mods, arcanes, the Helminth ability, abilities to keep ----
  if (framePlanner.frame) {
    const idx = buildForgeIndex(), c = framePlannerCandidates(idx, framePlanner.frame, framePlanner.owned);
    const abilities = wiki.abilities.frames[framePlanner.frame].abilities || [];
    const modSel = el('select', { class: 'field', 'aria-label': 'Hold a mod fixed' }, el('option', { value: '' }, 'Hold a mod fixed…'),
      ...c.mods.concat(c.exilus).filter(x => !framePlanner.anchorMods.includes(x.mod.uniqueName)).sort((a, b) => a.mod.name.localeCompare(b.mod.name)).map(x => el('option', { value: x.mod.uniqueName }, x.mod.name)));
    modSel.addEventListener('change', () => { if (modSel.value) framePlanner.anchorMods.push(modSel.value); reset(); });
    const arcSel = el('select', { class: 'field', 'aria-label': 'Hold an arcane fixed' }, el('option', { value: '' }, 'Hold an arcane fixed…'),
      ...c.arcanes.filter(x => !framePlanner.anchorArcanes.includes(x.mod.uniqueName)).map(x => el('option', { value: x.mod.uniqueName }, x.mod.name)));
    arcSel.addEventListener('change', () => { if (arcSel.value && framePlanner.anchorArcanes.length < 2) framePlanner.anchorArcanes.push(arcSel.value); reset(); });
    const helSel = el('select', { class: 'field', 'aria-label': 'Helminth ability' }, el('option', { value: '' }, 'Any Helminth ability (or none)'),
      ...framePlannerHelminth(framePlanner.owned).filter(n => !abilities.includes(n)).sort().map(n => el('optgroup', { label: n }, ...abilities.map((a, k) => el('option', { value: n + '@' + (k + 1) }, n + ' in place of ' + a)))));
    helSel.value = framePlanner.anchorHelminth;
    helSel.addEventListener('change', () => { framePlanner.anchorHelminth = helSel.value; reset(); });
    const names = id => { const m = idx.modById.get(id) || idx.arcaneById.get(id); return m ? m.name : id; };
    const held = framePlanner.anchorMods.concat(framePlanner.anchorArcanes).map(id => el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Let go of ' + names(id), onclick: () => {
      framePlanner.anchorMods = framePlanner.anchorMods.filter(x => x !== id); framePlanner.anchorArcanes = framePlanner.anchorArcanes.filter(x => x !== id); reset(); } }, names(id) + ' ✕'));
    const keepBoxes = abilities.map(a => box(a, () => framePlanner.keep.includes(a), v => { framePlanner.keep = v ? framePlanner.keep.concat([a]) : framePlanner.keep.filter(x => x !== a); }));
    kids.push(el('p', {}, 'Held fixed: ', ...(held.length ? held : [el('span', { class: 'dim' }, 'nothing ')]), ' ', modSel, ' ', arcSel),
      framePlanner.helminthOn ? el('p', {}, 'Helminth: ', helSel) : '',
      el('p', {}, 'Abilities Helminth must not replace: ', ...keepBoxes.map(b => el('span', { style: 'margin-right:10px' }, b))));
  }

  // ---- Energy and uptime (its own slider, plan 20 §4b) ----
  prof.floors = prof.floors || {};
  const up = el('input', { type: 'range', min: '0', max: '10', step: '1', value: String(prof.uptime == null ? 5 : prof.uptime), 'aria-label': 'Energy and uptime: how much it matters' });
  const upNum = el('span', {}, ' ' + (prof.uptime == null ? 5 : prof.uptime));
  up.addEventListener('input', () => { upNum.textContent = ' ' + up.value; });
  up.addEventListener('change', () => { prof.uptime = Number(up.value); prof.preset = null; plannerStore.set('profile', prof); reset(); });
  const upFloor = el('input', { class: 'field', type: 'number', min: '0', max: '10', step: '0.5', value: prof.floors.uptime == null ? '' : String(prof.floors.uptime), placeholder: 'none', style: 'width:5em', 'aria-label': 'Energy and uptime minimum' });
  upFloor.addEventListener('change', () => { prof.floors.uptime = upFloor.value === '' ? null : Math.max(0, Math.min(10, Number(upFloor.value))); plannerStore.set('profile', prof); reset(); });
  kids.push(el('p', {}, el('b', {}, 'Energy and uptime: '), up, upNum, ' · minimum ', upFloor),
    el('p', { class: 'dim' }, '10: everything stays up all the time without help. 0: you can only cast now and then. The other sliders are the ones on the Weapon planner tab.'));

  // ---- Advanced settings: the estimates ----
  {
    const R = sc.rates = sc.rates || {};
    const n = (label, get, set, attrs) => { const i = el('input', Object.assign({ class: 'field', type: 'number', style: 'width:6em', value: String(get()), 'aria-label': label }, attrs || {})); i.addEventListener('change', () => { set(Number(i.value)); framePlannerSave(); }); return el('span', {}, label + ' ', i, ' '); };
    const def = (k, eng) => (R[k] != null ? R[k] : eng);
    const adv = el('details', { ontoggle: e => { framePlanner.showAdvanced = e.target.open; } }, el('summary', {}, 'Advanced settings'),
      el('p', {}, n('Kills a minute', () => def('killsPerMinute', PantheonUptime.BASELINE.killsPerMinute), v => { R.killsPerMinute = Math.max(1, v || 30); }, { min: '1', step: '5' }),
        n('Energy Orbs a minute', () => def('energyOrbsPerMinute', PantheonUptime.BASELINE.energyOrbsPerMinute), v => { R.energyOrbsPerMinute = Math.max(0, v || 0); }, { min: '0', step: '0.5' }),
        n('Casts a minute', () => def('castsPerMinute', PantheonUptime.BASELINE.castsPerMinute), v => { R.castsPerMinute = Math.max(1, v || 6); }, { min: '1', step: '1' })),
      el('p', {}, n('Enemy hits a second', () => def('hitsPerSecond', PantheonSurvival.BASELINE.hitsPerSecond), v => { R.hitsPerSecond = Math.max(0.1, v || 2); }, { min: '0.1', step: '0.5' }),
        n('Damage of one hit', () => sc.hitDamage, v => { sc.hitDamage = Math.max(1, v || 100); }, { min: '1', step: '50' }),
        n('Enemies a square metre', () => def('enemiesPerSquareMetre', PantheonAbilityMeasures.BASELINE.enemiesPerSquareMetre), v => { R.enemiesPerSquareMetre = Math.max(0.001, v || 0.02); }, { min: '0.001', step: '0.005' })),
      el('p', {}, n('Halvings from the best to 0', () => sc.doublings, v => { sc.doublings = Math.max(1, Math.round(v || 6)); }, { min: '1', step: '1' }),
        n('Weaker parts of a spoke count', () => Math.round(sc.restShare * 100), v => { sc.restShare = Math.max(0, Math.min(100, v || 0)) / 100; }, { min: '0', max: '100', step: '5' }), '%'),
      el('p', { class: 'dim' }, 'The game publishes none of these. They are estimates: change them to match how you play. Each suggestion is also checked with each one at half and double.'),
      el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { framePlanner.scoring = F.baseline(); framePlannerSave(); } }, 'Back to the baseline')));
    if (framePlanner.showAdvanced) adv.open = true;
    kids.push(adv);
  }

  // ---- Run ----
  const rankSel = el('select', { class: 'field', 'aria-label': 'Rank suggestions by' }, el('option', { value: 'game' }, 'Compare with the best in the game'), el('option', { value: 'account' }, 'Compare with my own best gear'));
  rankSel.value = framePlanner.rankBy;
  rankSel.addEventListener('change', () => {
    framePlanner.rankBy = rankSel.value;
    if (framePlanner.results) { const by = r => (framePlanner.rankBy === 'account' ? r.fitAccount : r.fitGame); framePlanner.results.sort((a, b) => (by(b).ok - by(a).ok) || by(b).fit - by(a).fit); }
    framePlannerRedraw();
  });
  const go = el('button', { class: 'btn', type: 'button', onclick: () => framePlannerRun() }, 'Suggest Warframe builds');
  if (framePlanner.running) go.setAttribute('disabled', 'disabled');
  kids.push(el('p', {}, go, ' ', rankSel),
    el('p', { id: 'frame-planner-progress', role: 'status', class: 'dim' }, framePlanner.running ? 'Working…' : framePlanner.message || ''),
    !framePlanner.running && !framePlanner.results ? el('p', { class: 'dim' }, 'The first run works out the best in the game for every Warframe and takes a few minutes; it is kept until the game data or these settings change.') : '');

  // ---- Suggestions ----
  if (framePlanner.results) {
    if (!framePlanner.results.length) kids.push(el('p', {}, 'Nothing fits. Lower a minimum, or let go of something held fixed.'));
    const s = framePlanner.sens;
    if (s && s.n > 1) kids.push(el('p', {}, s.steady ? el('b', {}, '✓ These suggestions hold up even if your missions play out differently.')
      : el('span', {}, el('b', {}, '⚠ Some of these are close calls. '), 'Which is best depends on how your missions play out; each card says what would change it.')));
    framePlanner.results.forEach((r, i) => kids.push(framePlannerCard(r, i, prof)));
    kids.push(el('p', { class: 'dim' }, 'Scores are out of 10: 10 is the best Pantheon found in the game for that thing. These are the best builds Pantheon found, not a promise that nothing better exists.'),
      el('details', {}, el('summary', {}, 'How the Warframe planner works'), el('p', { class: 'dim' }, 'Each Warframe is measured with the game\'s numbers: health, shields and armour at rank 30 with the mods, shards and invigorations; how much energy the abilities need against what the build makes; and what each ability does for damage, crowd control, buffs to weapons, the squad and utility, counted as often as the build can keep it going. 10 on a spoke is the best found for that spoke alone on any Warframe with every mod at its top rank (the game), or on your own Warframes with your own mods (your account); those bests are kept until the game data or the settings change. Then every Warframe that may be suggested gets a quick search for your profile, and the best five a wider one. The top ' + FRAME_SENS_TOP + ' are worked out again with each estimate at half and double. Not counted yet: damage against a chosen enemy\'s armour, shields refilled while under fire, healing from abilities.')));
  }
  return wrap();
}

// Plan 22 rule 2: the Warframe planner back to "any Warframe", with nothing held and no suggestions.
function framePlannerClear() {
  if (framePlanner.running && typeof framePlanner.running.stop === 'function') { try { framePlanner.running.stop(); } catch (e) { /* already stopped */ } }
  Object.assign(framePlanner, { frame: '', anchorMods: [], anchorArcanes: [], anchorHelminth: '', keep: [], results: null, sens: null, sweep: null, message: '' });
  framePlannerRedraw();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'planner-frame', page: 'omoikane', label: 'Omoikane: the Warframe planner\'s Warframe and held mods',
  picked: () => !!(framePlanner.frame || framePlanner.anchorMods.length || framePlanner.anchorArcanes.length || framePlanner.anchorHelminth || framePlanner.keep.length),
  clear: framePlannerClear,
  pick: async () => {
    show('omoikane');
    await new Promise(r => setTimeout(r, 300));
    clearSweepTab(/Warframe planner/i);
    framePlanner.frame = framePlannerFrames()[0].name;
    framePlannerRedraw();
  }
});
