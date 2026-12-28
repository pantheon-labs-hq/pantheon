// Hephaestus's loadout screen (plan 28 step 1, session s52; the owner's request, after the game's Arsenal): the
// selected loadout on top, the Arsenal's four tabs, each tab's slots as cards, and the picked slot's mod config
// beside them. It starts with nothing equipped; "Display last used equipment" fills the slots from the mission
// history, and the top button from one of your in-game loadouts. A slot's mod screen is the Weapon or the Warframe
// tab as they were, opened on that item and config, with a way back.
// The working out is PantheonLoadout (app/js/engine/loadout.js). Step 1 reads and builds the first tab: Warframe,
// primary, secondary, melee, the exalted items, with the Focus school shown and the Parazon named. The other three
// tabs show their slots and say they are not read yet (step 2).
'use strict';

const LOADOUT_KEY = 'pantheon.loadout';
// lo: the loadout; tab: the Arsenal tab open; selected: the slot whose config is shown; picker: the slot being
// chosen for; listOpen: the list of in-game loadouts is open; back: a mod screen was opened from here.
const forgeLoadout = { lo: null, tab: 'main', selected: '', picker: '', listOpen: false, query: '', message: '', back: false, wrap: null, loaded: false, wikiAsked: false, seenWeapon: null, seenFrame: null };
// (2026-12-18, page memory) The loadout screen's box and Hephaestus's tab bar are held weakly (dom.js): they kept the
// last Hephaestus page, all of it, after its window was closed.
weakNodeFields(forgeLoadout, 'wrap', 'tabs');
// (2026-12-19) Kept one per account (PantheonAccountStorage): read again for the account switched to.
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { forgeLoadout.loaded = false; forgeLoadout.lo = null; });

function forgeLoadoutLoad() {
  if (forgeLoadout.loaded) return;
  forgeLoadout.loaded = true;
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(LOADOUT_KEY)) || 'null'); } catch (e) { raw = null; }
  const got = PantheonLoadout.fromSaved(raw);
  forgeLoadout.lo = got.loadout; forgeLoadout.tab = got.tab; forgeLoadout.selected = got.selected;
}
function forgeLoadoutKeep() {
  try { localStorage.setItem(PantheonAccountStorage.name(LOADOUT_KEY), JSON.stringify(PantheonLoadout.toSaved(forgeLoadout.lo, forgeLoadout))); } catch (e) { /* not kept: this visit only */ }
}
function forgeLoadoutRedraw() {
  forgeLoadoutKeep();
  if (forgeLoadout.wrap && forgeLoadout.wrap.isConnected) forgeLoadout.wrap.replaceWith(renderForgeLoadout());
}
function forgeLoadoutDay(ms) {
  try { return new Date(ms).toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'short' }); } catch (e) { return ''; }
}
function forgeLoadoutOwn(itemId) {
  const want = String(itemId || '').toLowerCase();
  if (!want || !account) return null;
  if (account.parazon && account.parazon.id && String(account.parazon.id).toLowerCase() === want) return account.parazon;
  return Array.isArray(account.arsenal) ? account.arsenal.find(a => a.id && String(a.id).toLowerCase() === want) || null : null;
}
// Everything in the game that can go in a slot, by name: the Warframes for the Warframe slot, else DE's lists of
// weapons, companions and vehicles filtered to the slot's kinds. [{ type, name }].
function forgeLoadoutAll(slot) {
  const sources = PantheonLoadout.ITEM_SLOTS[slot] || [];
  if (slot === 'frame') return (typeof framePlannerFrames === 'function' && wiki ? framePlannerFrames() : []).map(f => ({ type: f.id, name: f.name }));
  const out = [], seen = new Set();
  for (const file of ['ExportWeapons', 'ExportSentinels', 'ExportWarframes']) {
    for (const x of forgeList(file)) {
      if (!x || !x.name || !x.uniqueName || !sources.includes(x.productCategory) || seen.has(x.uniqueName)) continue;
      if (x.productCategory === 'SpecialItems') continue;   // exalted items come with their Warframe
      seen.add(x.uniqueName); out.push({ type: x.uniqueName, name: String(x.name).replace(/^<ARCHWING> /, '') });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
// What sits in a slot: { slot, s (the loadout's record), own (your copy, or null), type, name, plain (its name without the
// one you gave your copy), picture, weapon (its
// entry in the forge's weapon list), frame (its entry in the Warframe list) }; null for an empty slot.
function forgeLoadoutThing(slot) {
  const s = forgeLoadout.lo && forgeLoadout.lo.slots[slot];
  if (!s) return null;
  const idx = buildForgeIndex(), own = forgeLoadoutOwn(s.itemId), type = own ? own.type : s.type;
  const frames = typeof framePlannerFrames === 'function' && wiki ? framePlannerFrames() : [];
  // (s57) A Kitgun or Zaw: its record from its parts (forgeModularWeapon), which the index holds too.
  const modular = own && typeof forgeModularWeapon === 'function' ? forgeModularWeapon(own.parts) : null;
  // (s57) A beast's claws: the claws record of the loadout's beast (forgeClawsWeapons), which has a mod screen.
  const beast = slot === 'companionClaws' && forgeLoadout.lo.slots.companion ? (forgeLoadoutOwn(forgeLoadout.lo.slots.companion.itemId) || {}).type || forgeLoadout.lo.slots.companion.type : '';
  const claws = beast ? idx.byId.get(beast + '#claws') || null : null;
  const weapon = claws || (modular && (idx.byId.get(modular.uniqueName) || modular)) || idx.byId.get(type) || (own && idx.byId.get(own.picture)) || null;
  const frame = frames.find(f => f.id === type) || null;
  const listed = !own && !weapon && !frame && type ? forgeLoadoutAll(slot).find(x => x.type === type) : null;
  // (2026-12-19) An item the game data has no name for comes from the account with its type's last part ("Reaper" for
  // Sevagoth's Shadow, "BryskoHoundWeapon"): the wiki's name for it, else its words spaced out.
  const loFrame = (() => { const fs = forgeLoadout.lo.slots.frame, fo = fs ? forgeLoadoutOwn(fs.itemId) : null, ft = fo ? fo.type : fs && fs.type; return ft ? frames.find(f => f.id === ft) || null : null; })();
  const better = n => (forgeLoadoutInternalName(n, type) ? forgeLoadoutWikiName(type, loFrame, typeof wiki !== 'undefined' && wiki ? wiki.abilities : null, forgeList('ExportWeapons'), typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null) || forgeLoadoutSpaced(n) : n);
  const carried = !own && type && loFrame && PantheonLoadout.EXALTED.includes(slot) ? frameForgeCarried(loFrame).find(x => x.id === type) || null : null;
  const name = carried ? carried.name : own ? better(own.name) + (own.customName ? ' “' + own.customName + '”' : '') : weapon ? weapon.name : frame ? frame.name : listed ? listed.name : type ? forgeLoadoutWikiName(type, loFrame, typeof wiki !== 'undefined' && wiki ? wiki.abilities : null, forgeList('ExportWeapons'), typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null) : '';
  // (A beast's claws have no name of their own in the game data: "SmeetaPetWeapon" reads "Smeeta claws".)
  if (slot === 'companionClaws' && /PetWeapon$/.test(name)) return { slot, s, own, type, name: name.replace(/PetWeapon$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') + ' claws', picture: own ? own.picture : type, weapon, frame, missing: !!s.itemId && !own };
  return { slot, s, own, type, plain: carried ? carried.name : own ? better(own.name) : name, name: name || 'Something Pantheon cannot name', picture: own ? own.picture : type, weapon, frame, missing: !!s.itemId && !own };
}
// (2026-12-19) Whether a name is the game id's last part (what the account gives an item the game data does not name).
function forgeLoadoutInternalName(name, type) {
  const n = String(name || ''), tail = String(type || '').split('/').pop();
  return !!n && !!tail && n.toLowerCase() === tail.toLowerCase();
}
// "BryskoHoundWeapon" -> "Brysko Hound Weapon".
function forgeLoadoutSpaced(n) { return String(n || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2'); }
// (2026-12-19) A name for an item of a Warframe's from the wiki: its table of Warframes (a second body: "Sevagoth's
// Shadow", partOf Sevagoth), then what goes with the loadout's Warframe (PantheonAbilities.associated: its exalted
// weapons, its bodies), then DE's weapon list. table: wiki.abilities; frame: { id, name } of the loadout's Warframe or
// null; exported: ExportWeapons; A: PantheonAbilities. '' when none names it.
function forgeLoadoutWikiName(type, frame, table, exported, A) {
  if (!type) return '';
  for (const [n, f] of Object.entries((table && table.frames) || {})) if (f && f.id === type) return n;
  try { const a = frame && A && A.associated ? A.associated(table || {}, frame, exported || []).find(x => x && x.id === type && x.name) : null; if (a) return a.name; } catch (e) { /* next */ }
  const w = (exported || []).find(x => x && x.uniqueName === type && x.name);
  return w ? String(w.name).replace(/^<ARCHWING> /, '') : '';
}
// (2026-12-19) An exalted weapon's or another special item's record for the loadout's checks: DE's own (ExportWeapons
// files them as SpecialItems), else one PantheonAbilities.associated gives with a record (an item DE's export lacks).
// null when neither has it.
function forgeLoadoutSpecialRecord(type, frame, table, exported, A) {
  if (!type) return null;
  const w = (exported || []).find(x => x && x.uniqueName === type);
  if (w) return w;
  try { const a = frame && A && A.associated ? A.associated(table || {}, frame, exported || []).find(x => x && x.id === type && x.record) : null; if (a) return a.record; } catch (e) { /* none */ }
  return null;
}
// (the owner, 2026-11-27) A Warframe of two bodies that swap in a mission (Sirius & Orion): the second brother is a
// Warframe, not an exalted item. He stands right under the first on the loadout screen. Returns { pair (the
// Warframe's name), names: [first, second], otherId (the second brother's game id), slot (the loadout slot that
// holds him: the game files him with the exalted items; null when the loadout has none) } or null.
function forgeLoadoutBrother() {
  const E = PantheonLoadout, lo = forgeLoadout.lo, f = (forgeLoadoutThing('frame') || {}).frame;
  const frames = typeof wiki !== 'undefined' && wiki && wiki.abilities ? wiki.abilities.frames || {} : {}, row = f ? frames[f.name] : null;
  if (!row || !Array.isArray(row.bodies) || row.bodies.length !== 2) return null;
  const second = row.bodies.find(n => frames[n] && frames[n].id && frames[n].id !== f.id), first = row.bodies.find(n => n !== second) || row.bodies[0];
  if (!second) return null;
  const otherId = frames[second].id;
  const slot = E.EXALTED.find(s => { const t = lo.slots[s] && forgeLoadoutThing(s); return !!t && t.type === otherId; }) || null;
  return { pair: f.name, names: [first, second], otherId, slot };
}
// The words on a slot: a brother's slot reads as a Warframe's.
function forgeLoadoutLabel(slot, bro) { return bro && (slot === 'frame' || slot === bro.slot) ? 'Warframe (' + bro.pair + ')' : PantheonLoadout.SLOT_LABEL[slot]; }
function forgeLoadoutShownName(slot, thing, bro) { return bro && slot === 'frame' ? bro.names[0] : bro && slot === bro.slot ? bro.names[1] : thing.name; }
// The second brother's card when the loadout holds no item for him (a loadout put together by hand): he still comes
// with the Warframe, and a click opens him on the Warframe tab.
function forgeLoadoutBrotherCard(bro) {
  if (bro.slot) return forgeLoadoutSlotCard(bro.slot);
  return el('button', { class: 'lo-slot', type: 'button', 'data-slot': 'brother', onclick: () => forgeLoadoutOpen('brother') },
    el('span', { class: 'lo-slot-text no-names' }, el('span', { class: 'lo-slot-label' }, 'Warframe (' + bro.pair + ')'), el('b', {}, bro.names[1]), el('span', { class: 'dim' }, 'comes with ' + bro.names[0] + ' \u00b7 click to open his mods')),
    el('span', { class: 'lo-slot-pic' }, itemPicture(bro.otherId, 'm', '')));
}
// (2026-12-28) A loadout with what its Warframe brings (PantheonLoadout.withCarried): exalted weapons, Khora's Venari and
// her claws, Sevagoth's Shadow, Orion. Yours come with your configs; a Warframe you don't own, or a friend's, brings them
// bare or with the mods its build has. One whose ability the Helminth replaced is not brought. `lo` itself when there is
// nothing to add, also while the wiki tables or the game data are not here yet.
function forgeLoadoutCarried(lo) {
  const s = lo && lo.slots && lo.slots.frame;
  if (!s || typeof wiki === 'undefined' || !wiki || !wiki.abilities) return lo;
  const own = forgeLoadoutOwn(s.itemId), type = own ? own.type : s.type, f = framePlannerFrames().find(x => x.id === type);
  if (!f) return lo;
  const de = forgeList('ExportWarframes').find(z => z && z.uniqueName === f.id), bodies = (wiki.abilities.frames[f.name] || {}).bodies;
  const cfg = s.build || (own && (s.config != null ? (own.builds || []).find(b => b.config === s.config) : forgeUsedConfig(own))) || null, helminth = cfg && cfg.helminth && cfg.helminth.ability ? cfg.helminth : null;
  // (Of two brothers the first is the Warframe itself.)
  const things = frameForgeCarried(f).filter(x => !(Array.isArray(bodies) && x.kind === 'body' && x.name === bodies[0]) && PantheonAbilities.exaltedUsable(wiki.abilities, f.name, helminth, x.name))
    .map(x => ({ id: x.id, own: own ? frameCarriedOwn(x.id) : null, build: forgeLoadoutExtraBuild(s.build, x) }));
  // What DE lists with the Warframe and Pantheon has no page for (Yareli's Merulina), when your copy has mods on it.
  const known = new Set(frameForgeCarried(f).map(x => x.id));
  for (const id of own && de && Array.isArray(de.exalted) ? de.exalted : []) { const mine = known.has(id) ? null : frameCarriedOwn(id); if (mine && (mine.builds || []).length) things.push({ id, own: mine, build: null }); }
  return PantheonLoadout.withCarried(lo, things, (account && account.presets) || [], x => { const o = forgeLoadoutOwn(x.itemId); return o ? o.type : x.type; });
}
// An exalted weapon's mods kept in a Warframe build (its extras) as a build of their own; null when it has none.
function forgeLoadoutExtraBuild(build, x) {
  const e = build && x.kind === 'weapon' && Array.isArray(build.extras) ? build.extras.find(z => z && z.item === x.id) : null;
  return e ? PantheonLoadout.cleanBuild({ weapon: x.id, mods: e.mods, exilus: e.exilus, stance: e.stance, arcane: e.arcane, polarities: e.polarities }) : null;
}
// What one of them is fitted with, as the saved-build shape of its kind (a weapon, a companion or a second body): for a
// loadout shared with friends. What sits past the eight mods is told as on the Warframe tab (frameForgeCarriedConfig).
function forgeLoadoutCarriedBuild(slot) {
  const thing = forgeLoadoutThing(slot), f = (forgeLoadoutThing('frame') || {}).frame;
  if (!thing || !thing.type) return null;
  if (thing.s.build) return thing.s.build;
  const x = f ? frameForgeCarried(f).find(z => z.id === thing.type) : null, cfg = forgeLoadoutCfgOf(thing), st = frameExtraEmpty();
  const bodies = f && (wiki.abilities.frames[f.name] || {}).bodies;
  if (x && cfg) frameForgeCarriedConfig(buildForgeIndex(), x, cfg, bodies, st);
  else if (cfg) st.mods = (cfg.mods || []).map(m => (m && !m.riven ? { id: m.type, rank: Number(m.rank) || 0 } : null));
  if (x && x.kind === 'body') return { frame: thing.type, mods: st.mods, aura: st.aura, exilus: st.exilus, arcanes: st.arcanes, helminth: st.helminth || undefined };
  if (x && x.kind === 'companion') return { kind: 'companion', item: thing.type, mods: st.mods };
  return { weapon: thing.type, mods: st.mods, exilus: st.exilus, stance: st.stance, arcane: st.arcane };
}
// The configs of your copy that have anything fitted, and the one the slot uses (null: not known and more than one).
function forgeLoadoutConfig(thing) {
  // (2026-12-28) A config put on the slot for one calculation (loadout-panel.js: the same config with one thing left out).
  if (thing && thing.s && thing.s.over) return { builds: [thing.s.over], cfg: thing.s.over, empty: false };
  // (s57) A slot with a build of its own (a loadout read from an Overframe link): that build, as a config.
  if (thing && thing.s && thing.s.build) { const own = PantheonLoadout.configOf(thing.s.build); return { builds: own ? [own] : [], cfg: own, empty: !own }; }
  const builds = thing && thing.own && Array.isArray(thing.own.builds) ? thing.own.builds : [];
  const cfg = thing.s.config != null ? builds.find(c => c.config === thing.s.config) || null : builds.length === 1 ? builds[0] : null;
  return { builds, cfg, empty: thing.s.config != null && !cfg };
}
function forgeLoadoutSet(lo, more) {
  forgeLoadout.lo = forgeLoadoutCarried(lo);
  Object.assign(forgeLoadout, { picker: '', listOpen: false, query: '', message: '', linkMsg: '' }, more || {});
  if (forgeLoadout.selected && !lo.slots[forgeLoadout.selected]) forgeLoadout.selected = '';
  forgeLoadoutRedraw();
}
function forgeLoadoutClear() {
  forgeLoadout.lo = PantheonLoadout.empty();
  Object.assign(forgeLoadout, { tab: 'main', selected: '', picker: '', listOpen: false, query: '', message: '', back: false, pantheonId: '', saveName: '', saveMsg: '' });
  forgeLoadoutKeep();
  if (typeof current !== 'undefined' && current === 'hephaestus') { forgeOpenTab = 'loadout'; redrawForge(); }
}

// ---- Opening a slot's mod screen --------------------------------------------------------------------------------
// The Warframe parts under a weapon's mods (aura, arcanes, shards, set pieces, passive) from the loadout's own
// Warframe and its config, so the weapon is worked out as this loadout carries it.
function forgeLoadoutFrameOnto(idx, w) {
  const fr = forgeLoadoutThing('frame'), who = forgeLoadoutWearer(fr);
  if (!who) return;
  const c = forgeLoadoutConfig(fr), fcfg = c.cfg || (fr.s.config == null ? c.builds[0] : null);
  const got = forgeFromFrame(idx, w, fcfg || { mods: [], exilus: null, aura: null, arcanes: [] }, who);
  forge.framePassive = PantheonWeapon.passiveForFrame(who.name);
  forge.frameFrom = { presetId: forgeLoadout.lo.presetId || '', preset: forgeLoadout.lo.name || 'the loadout on the Loadout tab', frame: who.name,
    config: fcfg && fcfg.config != null ? CONFIG_LETTERS[fcfg.config] : '', emptyConfig: !fcfg, got, choices: [] };
}
// (2026-12-28) Who carries the loadout's weapons, as forgeFromFrame takes a Warframe: yours with its Archon shards, else
// the Warframe of a link or a friend's loadout, with the shards its build names. null without a Warframe.
function forgeLoadoutWearer(fr) {
  if (!fr || (!fr.own && !fr.frame)) return null;
  const s = fr.s || {};
  return { id: fr.own ? fr.own.id : null, type: fr.type, name: fr.own ? fr.own.name : fr.frame.name, shards: s.shards || (fr.own ? fr.own.shards : s.build && s.build.shards) || [] };
}
// ---- Step 3: what the rest of the loadout gives a weapon ----------------------------------------------------------
// The config a slot's item is on, for counting: the chosen one, else the only or first one when none is chosen.
// Your own copy's config to open when nothing says which one is used here: the one your in-game loadouts have it on (the
// loadout you have on first), else its first with mods; null when it has none.
function forgeUsedConfig(own) {
  return PantheonLoadout.usedConfig(typeof account !== 'undefined' && account ? account.presets : [], own);
}
function forgeLoadoutCfgOf(thing) {
  if (thing && thing.s && thing.s.over) return thing.s.over;
  if (thing && thing.s && thing.s.build) return PantheonLoadout.configOf(thing.s.build);
  if (!thing || !thing.own) return null;
  const c = forgeLoadoutConfig(thing);
  return c.cfg || (thing.s.config == null ? forgeUsedConfig(thing.own) : null);
}
// Every item of the loadout whose set mods count together, with the set of each set mod fitted on it.
function forgeLoadoutGear(idx) {
  const out = [];
  for (const slot of PantheonLoadout.SET_SLOTS) {
    const thing = forgeLoadoutThing(slot), cfg = forgeLoadoutCfgOf(thing);
    if (!cfg) continue;
    const sets = (cfg.mods || []).concat([cfg.exilus, cfg.stance, cfg.aura], cfg.extra || []).map(s => { const m = s && idx.modById.get(s.type); return m && m.modSet ? m.modSet : null; }).filter(Boolean);
    out.push({ slot, name: thing.name, sets });
  }
  return out;
}
// ---- Plan 29 (s53): the loadout as the conditions check sees it ---------------------------------------------------
// The owner's answer 2: the Warframe and its abilities, its exalted weapons as they are modded, the three weapons,
// the companion and its weapon, the Arch-gun, the Operator and Amp. (Archwing and Necramech gear is not carried
// beside the Warframe and stays out.)
const LO_COND_SLOTS = ['primary', 'secondary', 'melee', 'exalted', 'exalted2', 'exalted3', 'archgun', 'companionWeapon'];
// The mods and arcanes fitted on one of your configs, as the game data's own entries.
function forgeLoadoutFitted(idx, cfg) {
  if (!cfg) return [];
  const def = s => (s && s.type ? idx.modById.get(s.type) || idx.auraById.get(s.type) || idx.arcaneById.get(s.type) || null : null);
  return (cfg.mods || []).concat([cfg.exilus, cfg.stance, cfg.aura], cfg.extra || [], cfg.arcanes || []).map(def).filter(Boolean);
}
// A slot's weapon for the description: its record, the weapon maths' answer for the config it is on, what is fitted.
// A Kitgun or Zaw has no record of its own (its numbers come from its parts): it is taken as able to do whatever
// its kind of weapon can, so nothing is called unmet because of it.
function forgeLoadoutGearItem(idx, slot) {
  const thing = forgeLoadoutThing(slot);
  if (!thing) return null;
  const cfg = forgeLoadoutCfgOf(thing), fitted = forgeLoadoutFitted(idx, cfg);
  // (2026-12-19) An exalted weapon (or the companion's weapon) the bench's list leaves out: its own record, so the checks
  // count it, as "What this loadout satisfies" says they do.
  let weaponRec = thing.weapon;
  if (!weaponRec && (PantheonLoadout.EXALTED.includes(slot) || slot === 'companionWeapon')) {
    const fr = forgeLoadoutThing('frame');
    weaponRec = forgeLoadoutSpecialRecord(thing.type, fr && fr.frame ? { id: fr.frame.id, name: fr.frame.name } : null, typeof wiki !== 'undefined' && wiki ? wiki.abilities : null, forgeList('ExportWeapons'), typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null);
  }
  if (!weaponRec) {
    const cat = slot === 'melee' ? 'Melee' : slot === 'primary' ? 'LongGuns' : slot === 'secondary' ? 'Pistols' : '';
    if (!cat) return null;
    const stub = { name: thing.name, uniqueName: thing.type || '', productCategory: cat, criticalChance: 0.01, procChance: 0.01 };
    if (cat === 'Melee') Object.assign(stub, { heavyAttackDamage: 1, slamRadialDamage: 1 }); else Object.assign(stub, { trigger: 'AUTO', reloadTime: 1, magazineSize: 1 });
    return { slot, name: thing.name, weapon: stub, result: null, fitted };
  }
  let result = null;
  if (cfg) {
    try {
      const sl = s => { const m = s && idx.modById.get(s.type); return m ? { mod: m, rank: Number(s.rank) || 0 } : null; };
      const arc = (cfg.arcanes || []).map(a => { const m = a && idx.arcaneById.get(a.type); return m ? { mod: m, rank: Number(a.rank) || 0 } : null; }).filter(Boolean)[0] || null;
      // (2026-12-26) Arcane Thermodynamic on the loadout's Warframe gives its weapons Heat and Cold, so a mod waiting for
      // either status is met. Not the companion's weapon: the wiki doesn't say it gets them.
      const ft = slot === 'companionWeapon' ? null : forgeLoadoutThing('frame'), fcfg = ft && forgeLoadoutCfgOf(ft);
      const frameArcanes = ((fcfg && fcfg.arcanes) || []).map(a => { const d = a && idx.arcaneById.get(a.type), rank = Number(a && a.rank) || 0; return d && PantheonWeapon.frameArcaneElements(d, rank) && PantheonWeapon.frameArcaneFits(d, weaponRec) ? { mod: d, rank, active: true } : null; });
      result = PantheonWeapon.computeWeapon({ weapon: weaponRec, mods: (cfg.mods || []).map(sl), exilus: sl(cfg.exilus), arcane: arc, frameArcanes, modSets: idx.modSets, conditions: {} });
    } catch (e) { result = null; }
  }
  return { slot, name: thing.name, weapon: weaponRec, result, fitted };
}
// The parts PantheonNeeds.describe takes, for the loadout on the Loadout tab; null when it is empty.
function forgeLoadoutParts(idx) {
  forgeLoadoutLoad();
  if (typeof PantheonNeeds === 'undefined' || !PantheonNeeds.describe || !PantheonLoadout.filled(forgeLoadout.lo)) return null;
  let items = LO_COND_SLOTS.map(slot => forgeLoadoutGearItem(idx, slot)).filter(Boolean);
  // (the owner, 2026-11-27) An exalted weapon whose ability the loadout's Warframe config has subsumed off is not
  // there, unless another of its abilities still summons it (PantheonAbilities.exaltedUsable).
  try {
    const fr = forgeLoadoutThing('frame'), fcfg = fr ? forgeLoadoutCfgOf(fr) : null, h = fcfg && fcfg.helminth && fcfg.helminth.ability ? fcfg.helminth : null;
    if (fr && fr.frame && h && typeof wiki !== 'undefined' && wiki && wiki.abilities && typeof PantheonAbilities !== 'undefined' && PantheonAbilities.exaltedUsable)
      items = items.filter(it => !/^exalted/.test(it.slot) || PantheonAbilities.exaltedUsable(wiki.abilities, fr.frame.name, h, it.name));
  } catch (e) { /* every exalted weapon stays */ }
  const comp = forgeLoadoutThing('companion');
  const companion = comp ? { name: comp.name, kind: (comp.own && comp.own.source) || '', fitted: forgeLoadoutFitted(idx, forgeLoadoutCfgOf(comp)) } : null;
  const amp = !!(account && Array.isArray(account.arsenal) && account.arsenal.some(a => a.source === 'OperatorAmps'));
  return { whole: true, items, companion, operator: !!account, amp };
}
// The loadout's description with one bench's weapon in its own place (the build on the bench, which may differ from
// the config the loadout uses): { gear, self (the weapon's slot) }, or null when the weapon on the bench is not
// one this loadout carries.
function forgeLoadoutGearWith(idx, w, mine) {
  const parts = forgeLoadoutParts(idx);
  if (!parts || !w) return null;
  const at = parts.items.findIndex(x => x.weapon && x.weapon.uniqueName === w.uniqueName);
  if (at < 0) return null;
  const slot = parts.items[at].slot;
  parts.items[at] = Object.assign({ slot }, mine);
  return { gear: PantheonNeeds.describe(parts), self: slot };
}
// The same for the Warframe bench: the whole loadout, when its Warframe is the one on the bench; else null.
function forgeLoadoutGearForFrame(idx, frameId) {
  const fr = forgeLoadoutThing('frame');
  if (!fr || !fr.frame || fr.frame.id !== frameId) return null;
  const parts = forgeLoadoutParts(idx);
  return parts ? PantheonNeeds.describe(parts) : null;
}
// (Plan 29 step 8) On the Warframe tab: what the arcanes on this loadout's weapons give the Warframe, each with
// whether the loadout can set it off. Shown beside the numbers, not added into them. null when the Warframe on the
// bench is not the loadout's, or nothing gives anything.
function forgeLoadoutGiftsBox(idx, frameId) {
  if (typeof PantheonNeeds === 'undefined' || !PantheonNeeds.weaponGifts || typeof needsFrameContext !== 'function') return null;
  const gear = forgeLoadoutGearForFrame(idx, frameId);
  if (!gear) return null;
  const fr = forgeLoadoutThing('frame'), fcfg = forgeLoadoutCfgOf(fr);
  const ctx = needsFrameContext({ id: fr.frame.id, name: fr.frame.name }, fcfg && fcfg.helminth && fcfg.helminth.ability ? fcfg.helminth : null, forgeLoadoutFitted(idx, fcfg));
  ctx.gear = gear;
  const gifts = PantheonNeeds.weaponGifts(ctx);
  if (!gifts.length) return null;
  const amount = x => (x.most == null ? x.what : (x.what === 'shields restored' ? x.value + '% of your shields restored' : '+' + x.most.toLocaleString(PantheonFormat.locale()) + ' ' + x.what + (x.stacks > 1 ? ' at ' + x.stacks + ' stacks' : '')));
  return el('div', { class: 'needs-box lo-gifts', role: 'note', 'data-gifts': String(gifts.length) }, el('b', {}, 'From your weapons, when their condition is met:'),
    el('ul', { class: 'needs-list' }, ...gifts.map(x => el('li', {}, el('b', { class: 'no-names' }, x.name), el('span', { class: 'dim' }, ' on ' + x.from + ': '), amount(x) + '. ',
      x.verdict === 'notMet' ? x.why : x.verdict === 'met' ? (x.by ? 'This loadout can set it off (' + x.by + ').' : 'Nothing more is needed.') : 'Pantheon cannot tell whether this loadout sets it off.'))),
    el('p', { class: 'dim' }, 'These are not added into the numbers on this tab.'));
}
// "What this loadout satisfies" (plan 29 step 5): every fitted mod and arcane that waits for something, with what
// in the loadout meets it or would. One line an item and condition, grouped by verdict.
function forgeLoadoutConditions(idx) {
  const parts = forgeLoadoutParts(idx);
  if (!parts || typeof needsFrameContext !== 'function') return null;
  const gear = PantheonNeeds.describe(parts), entries = [];
  const fr = forgeLoadoutThing('frame'), fcfg = fr ? forgeLoadoutCfgOf(fr) : null, frameItems = forgeLoadoutFitted(idx, fcfg);
  const base = needsFrameContext(fr && fr.frame ? { id: fr.frame.id, name: fr.frame.name } : null, fcfg && fcfg.helminth && fcfg.helminth.ability ? fcfg.helminth : null, frameItems);
  base.gear = gear;
  for (const it of frameItems) entries.push({ where: fr.name, item: it, ctx: Object.assign({}, base, { self: '' }) });
  for (const g of parts.items) {
    const r = g.result;
    const weapon = r ? { name: g.name, types: r.perType || {}, statusChance: r.statusChance } : null;
    for (const it of g.fitted || []) entries.push({ where: g.name, item: it, ctx: Object.assign({}, base, { self: g.slot, weapon }) });
  }
  if (!entries.length) return el('section', { class: 'lo-conditions', 'data-conditions': '0' }, el('h3', {}, 'What this loadout satisfies'), el('p', { class: 'dim' }, 'Nothing here has mods or arcanes Pantheon can read: pick a config for a slot, or use one of your own loadouts.'));
  const L = PantheonNeeds.loadoutList(entries);
  const line = x => el('li', {}, el('b', { class: 'no-names' }, x.name), el('span', { class: 'dim' }, ' on ' + x.where + ': '), x.why ? x.why : (x.words ? 'needs ' + x.words + '. ' : '') + (x.by ? 'Met by ' + x.by + '.' : ''));
  const group = (title, list, cls, note) => (list.length ? el('div', { class: 'lo-cond-group ' + cls }, el('h4', {}, title + ' (' + list.length + ')'), note ? el('p', { class: 'dim' }, note) : null, el('ul', { class: 'lo-extra' }, ...list.map(line))) : null);
  const total = L.met.length + L.notMet.length + L.cannotTell.length;
  const bad = new Set(L.notMet.map(x => x.where + '|' + x.name)).size;
  return el('section', { class: 'lo-conditions', 'data-conditions': String(total), 'data-not-met': String(L.notMet.length) },
    el('h3', {}, 'What this loadout satisfies'),
    el('p', {}, !total ? 'Nothing fitted here waits for anything the loadout must supply.'
      : bad ? bad + PantheonFormat.word(bad, ' fitted thing has', ' fitted things have') + ' something this loadout cannot give ' + PantheonFormat.word(bad, 'it', 'them') + '. ' + L.met.length + PantheonFormat.word(L.met.length, ' condition is met.', ' conditions are met.')
        : 'Everything Pantheon could check is met (' + L.met.length + ').'),
    group('Not met', L.notMet, 'lo-cond-bad', 'Their triggered bonuses are left out of the numbers when you open the weapon or the Warframe from here.'),
    group('Met', L.met, 'lo-cond-ok'),
    group('Cannot tell', L.cannotTell, 'lo-cond-unknown', 'Pantheon could not look at what these need: a weapon with no config chosen, a Kitgun or Zaw, or an exalted gun whose class is not in the game data. They are counted as before.'),
    plainDetails('loadout.conditions', 'How we worked it out',
      el('p', { class: 'dim' }, 'Each mod and arcane is read in the game\'s own words. "Met" means something in this loadout can do it, not how often it happens. Looked at: the Warframe and its abilities, its exalted weapons as they are modded, the three weapons, the Arch-gun, the companion. A companion\'s own weapon does not count as your kill or hit.'),
      el('p', { class: 'dim' }, L.plain + ' fitted ' + PantheonFormat.word(L.plain, 'thing needs', 'things need') + ' no check: they are always on, or wait for something anyone can do in any loadout (taking damage, casting, jumping, a pickup), or are about squadmates, which Pantheon leaves out.')));
}
function forgeLoadoutSetName(id) { return String(id || '').split('/').pop().replace(/SetMod$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'); }
// The buffs the loadout's Warframe gives its weapons with its abilities, on the config the loadout uses (its mods,
// arcanes, shards and Helminth ability decide the numbers). Worked out once for what is on it, not for its id: the
// account read again can hold other mods on the same config.
const forgeLoadoutBuffCache = { key: '', list: [] };
function forgeLoadoutAbilityBuffs(idx) {
  const fr = forgeLoadoutThing('frame'), who = forgeLoadoutWearer(fr);
  if (!who || !fr.frame || typeof wiki === 'undefined' || !wiki || !wiki.abilities || typeof PantheonFramePlanner === 'undefined' || typeof PantheonAbilityMeasures === 'undefined') return [];
  const cfg = forgeLoadoutCfgOf(fr), key = [who.id || who.type, catalogueBuild, JSON.stringify([cfg || null, who.shards]), typeof frameFocus === 'function' && frameFocus() ? frameFocusKept.key : ''].join('|');
  if (forgeLoadoutBuffCache.key === key) return forgeLoadoutBuffCache.list;
  forgeLoadoutBuffCache.frame = null;
  let list = [];
  try {
    const b = PantheonFramePlanner.emptyBuild(), slot = (s, byId) => { const m = s && byId.get(s.type); return m ? { mod: m, rank: Math.min(Number(s.rank) || 0, PantheonBlocks.maxRank(m)) } : null; };
    if (cfg) {
      b.mods = Array.from({ length: 8 }, (_, i) => slot((cfg.mods || [])[i], idx.modById));
      b.aura = slot(cfg.aura, idx.auraById); b.aura2 = slot((cfg.extra || []).find(s => s && idx.auraById.get(s.type)), idx.auraById); b.exilus = slot(cfg.exilus, idx.modById);
      const arcs = (cfg.arcanes || []).map(a => slot(a, idx.arcaneById)).filter(Boolean);
      b.arcanes = [arcs[0] || null, arcs[1] || null];
      if (cfg.helminth && cfg.helminth.ability) {
        const known = PantheonAbilities.helminth(wiki.abilities).find(a => a.name.toLowerCase() === String(cfg.helminth.ability).toLowerCase());
        if (known) b.helminth = { ability: known.name, slot: cfg.helminth.slot || 1 };
      }
    }
    b.shards = who.shards.filter(s => s && s.colour).slice(0, 5).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
    const measured = PantheonFramePlanner.measure(framePlannerCtx(fr.frame), b), built = measured.detail.abilityStats;
    // (Kept for the Companion tab: the Warframe's own health, shields and armour on this config, for the Link mods.)
    const fsStats = (measured.detail.frameStats && measured.detail.frameStats.stats) || {};
    forgeLoadoutBuffCache.frame = { name: fr.name, health: Number(fsStats.health) || 0, shields: Number(fsStats.shields != null ? fsStats.shields : fsStats.shield) || 0, armor: Number(fsStats.armor) || 0, energy: Number(fsStats.energy) || 0 };
    const kit = PantheonKitSynergy.kitOf(PantheonAbilities, wiki.abilities, fr.frame.name, b.helminth).filter(k => k.ability && !k.ability.missing);
    // (s57) Each ability with its own slot's bonuses (Precision Intensify: the 4th).
    list = PantheonLoadout.abilityBuffs(kit.map(k => Object.assign(PantheonAbilityMeasures.measure(k.ability, PantheonAbilities.statsForKey(built, k.key), { helminth: !!k.helminth, share: 1 }), { helminth: !!k.helminth, ability: k.ability, stats: PantheonAbilities.statsForKey(built, k.key) })));
    // (Wave E round 2) The Warframe's augment mods that buff weapons, with the Ability Strength of their own ability.
    const aug = forgeAugmentBuffs(b, kit, built);
    list = list.concat(aug.list);
    forgeLoadoutBuffCache.names = kit.map(k => k.name || (k.ability && k.ability.name) || '').filter(Boolean).concat(aug.names);
  } catch (e) { list = []; }
  forgeLoadoutBuffCache.key = key; forgeLoadoutBuffCache.list = list;
  return list;
}
// (Wave E round 2) The augment mods fitted on a Warframe build (b.mods and b.exilus: [{ mod, rank }]) as weapon buffs
// (PantheonLoadout.augmentBuffs), each with the Ability Strength of the ability it augments. -> { list, names } (names:
// every augment fitted, for the notes said in words).
function forgeAugmentBuffs(b, kit, built) {
  if (typeof PantheonLoadout === 'undefined' || !PantheonLoadout.augmentBuffs || !b) return { list: [], names: [] };
  const mods = [].concat(b.mods || [], [b.exilus]).filter(s => s && s.mod && Array.isArray(s.mod.levelStats) && s.mod.levelStats.length).map(s => {
    const L = s.mod.levelStats, r = Math.max(0, Math.min(L.length - 1, Math.round(Number(s.rank) || 0)));
    return { name: s.mod.name, text: (L[r].stats || []).join(' ') };
  });
  const strengthOf = n => { const k = (kit || []).find(x => x.ability && String(x.ability.name).toLowerCase() === String(n).toLowerCase()); const st = k && built ? PantheonAbilities.statsForKey(built, k.key) : null; return st && Number(st.strength) > 0 ? Number(st.strength) : (built && built.stats && Number(built.stats.strength) > 0 ? Number(built.stats.strength) : 1); };
  return { list: PantheonLoadout.augmentBuffs(mods, { strengthOf }), names: mods.map(m => m.name) };
}
// (Wave E round 1) A buff in words, at the point chosen (Amp's loud or quiet fight ...), with what melee gets when that differs.
function forgeLoadoutBuffText(b) {
  const at = typeof PantheonLoadout !== 'undefined' && PantheonLoadout.buffAt ? PantheonLoadout.buffAt(b, false) : { amount: b.amount, type: b.type };
  const pct = '+' + Math.round(at.amount * 100) + '%';
  const what = b.kind === 'fireRate' ? pct + (b.only === 'melee' ? ' attack speed' : b.only === 'gun' ? ' fire rate' : ' fire rate and attack speed') : b.kind === 'critChance' ? pct + ' critical chance'
    : b.kind === 'critDamage' ? (b.how === 'critMultFlat' ? '+' + (Math.round(at.amount * 100) / 100) + 'x critical multiplier' : pct + ' critical damage') : b.kind === 'multishot' ? pct + ' multishot' : b.kind === 'status' ? pct + ' status chance'
    : b.kind === 'reload' ? pct + ' reload speed' : b.how === 'physical' ? pct + ' physical damage (Impact, Puncture and Slash)' : b.how === 'instance' || b.how === 'element' ? pct + ' ' + at.type + ' damage'
    : b.how === 'base' ? pct + ' damage' : b.how === 'headshot' ? pct + ' headshot damage' : b.how === 'weakPoint' ? pct + ' weak point damage' : b.how === 'vulnerable' ? 'enemies take ' + pct + ' damage' : '×' + (Math.round((1 + at.amount) * 100) / 100) + ' weapon damage';
  const melee = b.amountMelee > 0 && !b.points ? ' (' + Math.round(b.amountMelee * 100) + '% on melee)' : '';
  const only = b.only === 'melee' ? '; melee only' : b.only === 'gun' ? '; guns only' : b.only === 'primary' ? '; primary weapons only' : b.only === 'secondary' ? '; secondary weapons only' : '';
  return b.ability + (b.helminth ? ' (Helminth)' : '') + (b.augment ? ' (augment' + (b.of && b.of !== 'Passive' ? ' of ' + b.of : '') + ')' : '') + ': ' + what + melee + (b.words ? ' (' + (b.assumed ? 'assumed: ' : '') + b.words + only + ')' : '');
}
// (Wave E round 1) The picker for a buff with a low and a high point; onpick(id) keeps the choice.
function forgeBuffPointPick(b, onpick) {
  if (!b || !Array.isArray(b.points) || b.points.length < 2) return null;
  const s = el('select', { class: 'field lo-buff-point', 'aria-label': b.ability + ': which moment to count' }, ...b.points.map(p => el('option', { value: p.id }, p.label)));
  s.value = b.point || b.points[0].id;
  s.addEventListener('change', () => onpick(s.value));
  return s;
}
// (Wave E round 1) What the Warframe's abilities do that is not a weapon buff (Link, Marked For Death ...), in words.
function forgeBuffNotes(names) {
  const n = typeof PantheonLoadout !== 'undefined' && PantheonLoadout.abilityNotes ? PantheonLoadout.abilityNotes(names) : [];
  return n.length ? el('ul', { class: 'dim lo-buff-notes' }, ...n.map(x => el('li', {}, x.words))) : null;
}
// (s57) What the loadout's Focus school gives the Warframe, its abilities and its weapons (the ways you have unlocked),
// for the Focus slot's side panel.
function forgeLoadoutFocusGives() {
  if (typeof frameFocus !== 'function') return null;
  const fx = frameFocus(), school = frameFocusSchool();
  if (!school) return el('p', { class: 'dim' }, 'No Focus school is counted on the Warframe tab (its Focus box says "No Focus school").');
  return el('div', { 'data-lo-focus-gives': school },
    el('p', {}, el('b', {}, 'What ' + school + ' gives this loadout'), el('span', { class: 'dim' }, ' (counted in "All on" on the Warframe tab; a weapon\'s buffs to tick on its mod screen)')),
    fx.effects.length ? el('ul', { class: 'lo-extra' }, ...fx.effects.map(e => el('li', {}, frameFocusLine(e)))) : el('p', { class: 'dim' }, (fx.fromAccount ? 'None of the ways you have unlocked changes the Warframe\'s or a weapon\'s numbers.' : 'Nothing is counted: no unlocked way is known.')),
    fx.words.length ? el('p', { class: 'dim' }, 'Not in the numbers: ' + fx.words.map(w => w.name + ' (' + w.text + ')').join('; ') + '.') : null);
}
// (s57) What the loadout's Focus school gives its weapons (Naramon's Killer's Rush and Void Stalker: melee critical
// chance, as a mod's percent), as buffs to tick like the Warframe's ability buffs (off at first).
function forgeLoadoutFocusBuffs() { return typeof frameFocusWeaponBuffs === 'function' ? frameFocusWeaponBuffs() : []; }
// (2026-12-20, weapon-coded abilities B4) The buffs a loadout's weapon can get: an augment for an exalted weapon
// (Primal Rage: Iron Staff; PantheonLoadout.exaltedFits) counts on that weapon only, on the Warframe tab, so it is not
// offered here. forgeLoadoutExaltedOnly: those left out, to say so.
function forgeLoadoutWeaponBuffs(list) { return PantheonLoadout.splitExalted(list).rest; }
function forgeLoadoutExaltedOnly(list) { return PantheonLoadout.splitExalted(list).exalted; }
// The loadout's other weapons and its companion for forgeGearGifts, against the weapon on the bench.
function forgeLoadoutGifts(idx, slot) {
  const w = idx.byId.get(forge.weaponId), list = [];
  if (!w) return [];
  for (const key of ['primary', 'secondary', 'melee', 'companion']) {
    const thing = key === slot ? null : forgeLoadoutThing(key), cfg = forgeLoadoutCfgOf(thing);
    if (!cfg) continue;
    const one = { key, name: thing.plain, cfg };
    if (key === 'companion') { one.benchId = PantheonCompanion.benchId({ type: thing.type, picture: thing.picture }); one.claws = forgeLoadoutCfgOf(forgeLoadoutThing('companionClaws')); }
    list.push(one);
  }
  return forgeGearGifts(idx, w, list);
}
// Puts the loadout's set pieces and ability buffs on the weapon bench (after the Warframe's own parts are there).
// buffs: false for a weapon the Warframe does not hold itself (the companion's): its ability buffs are not offered.
function forgeLoadoutGiveTo(idx, slot, buffs) {
  const sp = PantheonLoadout.setPieces(forgeLoadoutGear(idx), slot);
  forge.conditions = Object.assign({}, forge.conditions, { setPieces: sp.pieces });
  forge.abilityBuffs = buffs === false ? [] : forgeLoadoutWeaponBuffs(forgeLoadoutAbilityBuffs(idx)).map(b => Object.assign({ on: false }, b)).concat(forgeLoadoutFocusBuffs());
  forge.loadoutGave = { loadout: forgeLoadout.lo.name || '', slot, sets: sp.from };
  // (2026-12-28) What the mods of the other weapons and the companion give this one, as when the weapon is opened by
  // itself (forgeFromLoadout): it was left out here.
  if (buffs !== false && forge.frameFrom) { const gifts = forgeLoadoutGifts(idx, slot); forge.frameFrom.gifts = gifts; if (forge.frameFrom.got) forge.frameFrom.got.gifts = gifts; }
  // (Plan 29 step 8) The Warframe's own armour and energy on the config the loadout uses, for the weapon arcanes that
  // read them (Primary Bulwark, Primary Overcharge).
  const fs = buffs === false ? null : forgeLoadoutBuffCache.frame;
  forge.frameStats = fs && (fs.armor || fs.energy) ? { name: fs.name, armor: fs.armor, energy: fs.energy } : null;
}
// On the Weapon tab, under "Back to the loadout": what of the loadout is counted in this weapon's numbers, and the
// Warframe's ability buffs to switch on.
function forgeLoadoutGaveBox(idx) {
  const g = forge.loadoutGave;
  if (!g || !forge.weaponId) return null;
  const lines = [];
  const sets = Object.keys(g.sets || {});
  if (forge.frameFrom && forge.frameFrom.got) lines.push(el('li', {}, el('span', { class: 'dim' }, 'From ' + forge.frameFrom.frame + (forge.frameFrom.config ? ' (config ' + forge.frameFrom.config + ')' : '') + ': '), forgeFrameGotText(forge.frameFrom.got) + '.'));
  for (const s of sets) lines.push(el('li', {}, el('span', { class: 'dim' }, forgeLoadoutSetName(s) + ' set pieces on your other gear: '), g.sets[s].reduce((t, x) => t + x.n, 0) + ' (' + g.sets[s].map(x => x.name + ' ' + x.n).join(', ') + ').'));
  if (!sets.length) lines.push(el('li', { class: 'dim' }, 'No set mods on the other gear of this loadout.'));
  const buffs = forge.abilityBuffs || [];
  const ticks = buffs.map((b, i) => el('label', { class: 'lo-buff' }, el('input', { type: 'checkbox', checked: b.on ? 'checked' : null, 'aria-label': 'Count ' + b.ability,
    onchange: () => { forge.abilityBuffs = forge.abilityBuffs.map((x, j) => (j === i ? Object.assign({}, x, { on: !x.on }) : x)); forgeOpenTab = 'build'; redrawForge(); } }), ' ' + forgeLoadoutBuffText(b),
    forgeBuffPointPick(b, id => { forge.abilityBuffs = forge.abilityBuffs.map((x, j) => (j === i ? Object.assign({}, x, { point: id }) : x)); forgeOpenTab = 'build'; redrawForge(); })));
  return el('div', { class: 'lo-gave', role: 'note' },
    el('b', {}, 'Counted from ' + (g.loadout ? 'the loadout “' + g.loadout + '”' : 'the loadout') + ':'), el('ul', { class: 'lo-extra' }, ...lines),
    buffs.length ? el('div', {}, el('span', { class: 'dim' }, 'Ability buffs of its Warframe, counted only while ticked (the Arsenal\'s own numbers never include them): '), ...ticks,
      el('p', { class: 'dim' }, 'Each buff is counted the way the game applies it, said in brackets. Where an ability gives more at one moment than another, pick the moment to count. One marked "assumed" is counted in a way its wiki page does not spell out: its real gain can differ.'),
      forgeBuffNotes(forgeLoadoutBuffCache.names)) : null);
}
// On the Loadout tab: what a weapon's mod screen will count from the rest of the loadout.
function forgeLoadoutSummary(idx) {
  if (!PantheonLoadout.filled(forgeLoadout.lo)) return null;
  const all = PantheonLoadout.setPieces(forgeLoadoutGear(idx), null), sets = Object.keys(all.from), allBuffs = forgeLoadoutAbilityBuffs(idx), buffs = forgeLoadoutWeaponBuffs(allBuffs), exOnly = forgeLoadoutExaltedOnly(allBuffs);
  const fr = forgeLoadoutThing('frame');
  const bits = [];
  if (forgeLoadoutWearer(fr)) bits.push('the aura, arcanes and Archon shards of ' + fr.name + ' that act on the weapon');
  bits.push(sets.length ? 'set mods across the loadout (' + sets.map(s => forgeLoadoutSetName(s) + ' ' + all.pieces[s] + ': ' + all.from[s].map(x => x.name + ' ' + x.n).join(', ')).join('; ') + ')' : 'set mods on the other gear (none fitted now)');
  if (buffs.length) bits.push('and, when you tick them there, its ability buffs (' + buffs.map(forgeLoadoutBuffText).join('; ') + ')');
  const exNames = [...new Set(exOnly.map(b => b.ability + ' (' + b.exalted.join(', ') + ')'))];
  return el('p', { class: 'dim lo-counted no-names' }, 'A weapon opened from here is worked out as this loadout carries it: ' + bits.join(', ') + '.' +
    (exNames.length ? ' ' + exNames.join(', ') + (exNames.length > 1 ? ' count' : ' counts') + ' on its exalted weapon only, on the Warframe tab.' : ''));
}

// Which config a slot opened with, in words (shown beside the way back).
function forgeLoadoutOpenedWith(thing, cfg) {
  const letter = n => CONFIG_LETTERS[n] || String(n + 1);
  if (thing.s.build) return 'Opened with the build its link gave.';
  if (!thing.own) return 'You do not own this ' + thing.name + ', so it opened without mods.';
  if (cfg) return 'Opened ' + thing.name + ' with config ' + letter(cfg.config) + (thing.s.config != null ? ', the one this loadout uses.' : ': the loadout does not say which one it uses.');
  return thing.s.config != null ? 'This loadout uses config ' + letter(thing.s.config) + ' of ' + thing.name + ', which has nothing fitted in the game.' : 'None of the configs of your ' + thing.name + ' has anything fitted in the game.';
}
// Opens a slot on its mod screen with the config the loadout uses; look: on its Appearance page instead.
async function forgeLoadoutOpen(slot, look) {
  const E = PantheonLoadout, asked = slot;
  forgeLoadout.openNote = null;
  // (s57) A companion's weapon (a beast's claws, a robot's weapon) is worked out on the Companion tab, under the
  // companion's own mods.
  if ((slot === 'companionClaws' || slot === 'companionWeapon') && forgeLoadout.lo && forgeLoadout.lo.slots.companion) slot = 'companion';
  if (typeof wiki === 'undefined' || !wiki) { try { await loadWiki(); } catch (e) { /* the screens say what is missing */ } }
  const idx = buildForgeIndex();
  // (A second brother opens the Warframe tab with him on the bench: 'brother' when the loadout holds no item for him.)
  const bro = slot === 'brother' || E.EXALTED.includes(slot) ? forgeLoadoutBrother() : null, asBrother = !!bro && (slot === 'brother' || slot === bro.slot);
  const asFrame = slot === 'frame' || slot === 'brother' || E.EXALTED.includes(slot);
  const thing = forgeLoadoutThing(asFrame ? 'frame' : slot);
  if (!thing) return;
  try {
    if (slot === 'companion') {
      // The companion's own tab: its mods from the config the loadout uses, and the loadout's Warframe for the Link mods.
      // (2026-12-19) Your MOA or Hound is filed under a generic type: the bench knows it by its head part (benchId).
      const compId = PantheonCompanion.benchId({ type: thing.type, picture: thing.picture });
      const comp = typeof companionForgeList === 'function' ? companionForgeList().find(c => c.uniqueName === compId) : null;
      if (!comp) { forgeLoadout.message = 'Pantheon has no mod screen for ' + thing.name + ' yet.'; forgeLoadoutRedraw(); return; }
      const cfg = forgeLoadoutCfgOf(thing);
      // Its weapon: the beast's claws (the Claws slot), else the robot's weapon (the companion weapon slot), with its config.
      const wt = forgeLoadoutThing(PantheonCompanion.kindOf(comp) === 'beast' ? 'companionClaws' : 'companionWeapon');
      const weaponOn = wt ? { type: wt.own ? wt.own.type : wt.type, cfg: forgeLoadoutCfgOf(wt) } : null;
      const left = companionForgeFromConfig(idx, comp, cfg, 'From ' + (forgeLoadout.lo.name ? 'the loadout “' + forgeLoadout.lo.name + '”' : 'the loadout') + (cfg ? (cfg.fromLink ? ', its mods from the Overframe link' : ', config ' + (CONFIG_LETTERS[cfg.config] || cfg.config + 1)) : '') + '.', weaponOn,
        { own: thing.own, polarities: thing.s.build ? thing.s.build.polarities : null });
      if (left.length) companionForge.from += ' Left out, since Pantheon does not place them on a companion: ' + left.join(', ') + '.';
      forgeLoadoutAbilityBuffs(idx);   // works the Warframe out, which also keeps its health, shields and armour
      const hasFrame = !!forgeLoadoutWearer(forgeLoadoutThing('frame'));
      companionForge.frame = hasFrame && forgeLoadoutBuffCache.frame ? Object.assign({}, forgeLoadoutBuffCache.frame) : { name: '', health: 0, shields: 0, armor: 0 };
      companionForge.openPage = look ? 'look' : asked === 'companion' ? 'mods' : 'weapon';
      companionForge.lookOf = asked === 'companion' ? '' : 'weapon';
      forgeOpenTab = 'companion';
    } else if (slot === 'archwing' || slot === 'necramech') {
      const v = typeof vehicleBench !== 'undefined' ? vehicleBench.list().find(c => c.uniqueName === thing.type) : null;
      if (!v) { forgeLoadout.message = 'Pantheon has no mod screen for ' + thing.name + ' yet.'; forgeLoadoutRedraw(); return; }
      const cfg = forgeLoadoutCfgOf(thing);
      const left = vehicleBench.fromConfig(idx, v, cfg, (thing.s.shared ? (slot === 'necramech' ? 'Your account\'s Necramech' : 'The Archwing your account has on') : 'From ' + (forgeLoadout.lo.name ? 'the loadout “' + forgeLoadout.lo.name + '”' : 'the loadout')) + (cfg ? (cfg.fromLink ? ', its mods from the Overframe link' : ', config ' + (CONFIG_LETTERS[cfg.config] || cfg.config + 1)) : '') + '.', null,
        { own: thing.own, polarities: thing.s.build ? thing.s.build.polarities : null });
      if (left.length) vehicleForge.from += ' Left out, since Pantheon does not place them here: ' + left.join(', ') + '.';
      vehicleForge.openPage = look ? 'look' : 'mods';
      forgeOpenTab = 'vehicle';
    } else if (asFrame) {
      if (!thing.frame || typeof frameForgePick !== 'function') { forgeLoadout.message = 'Pantheon has no mod screen for ' + thing.name + ' yet.'; forgeLoadoutRedraw(); return; }
      frameForgePick(thing.frame.id);
      const cfg = forgeLoadoutCfgOf(thing);
      if (thing.s.build && typeof frameForgeOpenSaved === 'function') { frameForgeOpenSaved(Object.assign({}, thing.s.build, { id: '' })); frameForge.message = 'From the loadout' + (forgeLoadout.lo.name ? ' “' + forgeLoadout.lo.name + '”' : '') + ': the build its link gave.'; frameForgeFillCarried(idx, thing.frame, thing.own, null); }
      else if (thing.own && cfg) {
        const notes = frameForgeFromConfig(idx, thing.frame, thing.own, cfg);
        frameForge.message = notes.length ? 'Left out: ' + notes.join('; ') + '.' : '';
      } else frameForgeFillCarried(idx, thing.frame, thing.own, null);   // (its own config is empty; what it carries may not be)
      if (asBrother && typeof frameForgeSwapBodies === 'function') {
        // His own config (the loadout's, else the one with the first brother's letter, else his first), then the swap.
        const his = bro.slot ? forgeLoadoutThing(bro.slot) : null, hc = his ? forgeLoadoutConfig(his) : null;
        const hisCfg = (hc && hc.cfg) || (his && his.own && (his.own.builds || []).find(b => b.config === frameForge.config)) || (his && his.own && (his.own.builds || [])[0]) || null;
        if (hisCfg) frameForgeBodyConfig(idx, frameForgeExtra(bro.otherId), hisCfg);
        if (!frameForge.swapped) frameForgeSwapBodies(bro.otherId);
      }
      // What was clicked is what opens: the page of the exalted weapon or companion in that slot, else the Warframe's own.
      const it = E.EXALTED.includes(asked) && !asBrother ? forgeLoadoutThing(asked) : null, on = it && frameForgeCarried(thing.frame).find(x => x.id === it.type);
      frameForge.openPage = look ? 'look' : on ? frameItemPage(on.id) : 'mods';
      frameForge.lookOf = on ? on.id : asBrother ? bro.otherId : '';
      forgeLoadout.openNote = { tab: 'frame', text: forgeLoadoutOpenedWith(thing, cfg) };
      forgeOpenTab = 'frame';
    } else {
      // (s52) A Kitgun, a Zaw or another weapon put together from parts: its numbers come from the parts together,
      // which are in no table Pantheon has, so there is no mod screen; the slot still shows its mods.
      if (!thing.weapon && thing.own && Array.isArray(thing.own.parts) && thing.own.parts.length) { forgeLoadout.message = thing.name + ' is put together from parts (' + thing.own.parts.join(', ') + '). Its numbers come from those parts together, which Pantheon does not work out yet, so it has no mod screen. Its mods are listed on the right.'; forgeLoadoutRedraw(); return; }
      if (!thing.weapon) { forgeLoadout.message = 'Pantheon has no mod screen for ' + thing.name + ' yet.'; forgeLoadoutRedraw(); return; }
      const cfg = forgeLoadoutCfgOf(thing);
      forgeReset();
      forge.weaponId = thing.weapon.uniqueName;
      if (thing.s.build) forgeFromSaved(Object.assign({}, thing.s.build, { id: null, weapon: thing.weapon.uniqueName }));
      else if (thing.own && cfg) forgeFromEquipped(idx, thing.weapon, thing.own, cfg);
      // The Warframe's parts count for what it carries itself, not for an Archwing's or a Necramech's gun.
      if (['primary', 'secondary', 'melee', 'archgun'].includes(slot)) { forgeLoadoutFrameOnto(idx, thing.weapon); forgeLoadoutGiveTo(idx, slot); }
      else {
        forge.frameFrom = null; forge.frameKit = null; forge.framePassive = ''; forge.aura = null; forge.frameArcanes = [null, null]; forge.shards = [null, null, null, null, null]; forge.conditions = Object.assign({}, forge.conditions, { setPieces: {} });
        // The companion's weapon is part of the loadout's sets (its set mods count with the rest of the gear).
        if (slot === 'companionWeapon') forgeLoadoutGiveTo(idx, slot, false);
      }
      forgeLoadout.openNote = { tab: 'build', text: forgeLoadoutOpenedWith(thing, cfg) };
      forgeOpenTab = look ? 'look' : 'mods';   // (views of the Weapon tab)
    }
  } catch (e) { forgeLoadout.message = 'That could not be opened (' + ((e && e.message) || e) + ').'; forgeLoadoutRedraw(); return; }
  forgeLoadout.back = true;
  forgeLoadoutKeep();
  redrawForge();
}
// The line above a mod screen that was opened from the loadout: the way back, and which config was opened (tab: the
// tab it stands on).
function forgeLoadoutBackBar(tab) {
  forgeLoadoutLoad();
  if (!PantheonLoadout.filled(forgeLoadout.lo)) return null;
  return el('p', { class: 'lo-back' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { if (forgeLoadout.tabs) forgeLoadout.tabs.showTab('loadout'); } }, '◂ Back to the loadout'),
    forgeLoadout.lo.name ? el('span', { class: 'dim' }, ' ' + forgeLoadout.lo.name) : null,
    forgeLoadout.openNote && forgeLoadout.openNote.tab === tab ? el('span', { class: 'dim', 'data-opened-with': '' }, ' · ' + forgeLoadout.openNote.text) : null);
}

// ---- The screen -------------------------------------------------------------------------------------------------
function forgeLoadoutSlotCard(slot) {
  const E = PantheonLoadout, thing = forgeLoadoutThing(slot), sel = forgeLoadout.selected === slot || forgeLoadout.picker === slot;
  const bro = slot === 'frame' || E.EXALTED.includes(slot) ? forgeLoadoutBrother() : null;
  const label = el('span', { class: 'lo-slot-label' }, forgeLoadoutLabel(slot, bro));
  if (slot === 'focus') {
    // The school the loadout itself names (each in-game loadout has its own), else the one your account has on.
    const f = account && account.summary ? account.summary.focus : null, school = forgeLoadout.lo.focus || (f && f.active) || '';
    return el('button', { class: 'lo-slot' + (sel ? ' sel' : ''), type: 'button', 'data-slot': slot, onclick: () => { Object.assign(forgeLoadout, { selected: slot, picker: '' }); forgeLoadoutRedraw(); } },
      el('span', { class: 'lo-slot-text' }, label, el('b', {}, school || (account ? 'None chosen' : 'Not known')),
        el('span', { class: 'dim' }, forgeLoadout.lo.focus ? 'this loadout\'s school' : f ? 'the school you have on' : 'needs your account')));
  }
  if (slot === 'parazon' && !thing) {
    return el('button', { class: 'lo-slot' + (sel ? ' sel' : ''), type: 'button', 'data-slot': slot, onclick: () => { Object.assign(forgeLoadout, { selected: slot, picker: '' }); forgeLoadoutRedraw(); } },
      el('span', { class: 'lo-slot-text' }, label, el('b', {}, 'Parazon'), el('span', { class: 'dim' }, 'comes with an in-game loadout')));
  }
  if (!thing) {
    const can = !!E.ITEM_SLOTS[slot] && !E.GIVEN.includes(slot);
    return el('button', { class: 'lo-slot lo-slot-empty' + (sel ? ' sel' : ''), type: 'button', 'data-slot': slot, disabled: can ? null : 'disabled',
      onclick: () => { Object.assign(forgeLoadout, { picker: slot, selected: '', query: '' }); forgeLoadoutRedraw(); } },
      el('span', { class: 'lo-slot-text' }, label, el('b', {}, 'Empty'), el('span', { class: 'dim' }, can ? 'click to choose' : '')));
  }
  const c = forgeLoadoutConfig(thing);
  const bits = [];
  if (thing.own && thing.own.rank != null) bits.push(thing.own.rank >= thing.own.maxRank ? 'Max rank' : 'Rank ' + thing.own.rank);
  else if (!thing.own) bits.push(thing.missing ? (slot === 'parazon' ? 'read with your next account update' : 'no longer in your arsenal') : E.EXALTED.includes(slot) ? 'comes with ' + ((forgeLoadoutThing('frame') || {}).name || 'the Warframe') : 'you do not own it');
  if (c.cfg) bits.push(c.cfg.fromLink ? 'mods from a link or a friend' : 'config ' + (CONFIG_LETTERS[c.cfg.config] || c.cfg.config + 1));
  // (s57, checked in the game) the loadout names a config the file holds no mods for: the game shows it empty
  else if (thing.s && thing.s.config != null && Number.isInteger(thing.s.config)) bits.push('config ' + (CONFIG_LETTERS[thing.s.config] || thing.s.config + 1) + ' · no mods');
  else if (c.builds.length > 1) bits.push('pick a config');
  if (thing.s.older && thing.s.at) bits.push('used ' + forgeLoadoutDay(thing.s.at));
  return el('button', { class: 'lo-slot' + (sel ? ' sel' : ''), type: 'button', 'data-slot': slot, 'aria-haspopup': 'dialog', onclick: () => { Object.assign(forgeLoadout, { selected: slot, picker: '' }); forgeLoadoutRedraw(); forgeLoadoutPanel(slot); } },
    el('span', { class: 'lo-slot-text no-names' }, label, el('b', {}, forgeLoadoutShownName(slot, thing, bro)), el('span', { class: 'dim' }, bits.join(' · '))),
    // The item's picture, to the right of its name, while the slot is pointed at or selected (the owner, 2026-11-27,
    // as the game's Arsenal does).
    el('span', { class: 'lo-slot-pic' }, itemPicture(thing.picture, 'm', '')));
}

// The panel of one item of the loadout on this tab (loadout-panel.js): its mods, its numbers and what the rest of the
// loadout adds. Its buttons are those of the slot's side box, which stays selected behind it.
function forgeLoadoutPanel(slot) {
  const E = PantheonLoadout;
  loadoutPanelOpen(forgeLoadout.lo, slot, { buttons: (s, close) => [
    s === 'parazon' ? null : el('button', { class: 'btn btn-main', type: 'button', onclick: () => { close(); Object.assign(forgeLoadout, { selected: s, picker: '' }); forgeLoadoutOpen(s); } }, 'Open the mod screen'),
    E.GIVEN.includes(s) ? null : el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { close(); Object.assign(forgeLoadout, { tab: E.tabOf(s) || forgeLoadout.tab, picker: s, query: '' }); forgeLoadoutRedraw(); } }, 'Change')].filter(Boolean) });
}

// A config's mods as small cards, in the game's slot order, then what else is fitted.
function forgeLoadoutMods(idx, cfg) {
  const cards = [], extra = [];
  const card = slot => {
    if (!slot) return el('span', { class: 'lo-mod-hole', 'aria-label': 'empty slot' });
    if (slot.riven) return el('span', { class: 'lo-mod-text' }, 'Riven');
    const m = idx.modById.get(slot.type) || idx.stanceById.get(slot.type) || idx.auraById.get(slot.type);
    if (!m) return el('span', { class: 'lo-mod-text' }, PantheonLabels.name(slot.type));
    // Pointed at, it grows into its open card, as on the game's upgrade screen (s57).
    try { const rank = Math.min(Number(slot.rank) || 0, PantheonBlocks.maxRank(m)); return modGrows(modCard(m, rank, { compact: true, width: 118 }), m, rank); } catch (e) { return el('span', { class: 'lo-mod-text' }, m.name); }
  };
  for (const s of cfg.mods || []) cards.push(card(s));
  // What sits past the eight mods on something whose layout Pantheon has not seen (a companion's ninth and tenth
  // mod, a Parazon's): shown after them, in the file's order.
  for (const s of cfg.extra || []) cards.push(card(s));
  const named = (what, s, byId) => { if (!s) return; const m = byId.get(s.type); extra.push(el('li', {}, el('span', { class: 'dim' }, what + ': '), m ? m.name : PantheonLabels.name(s.type))); };
  named('Aura', cfg.aura, idx.auraById); named('Stance', cfg.stance, idx.stanceById); named('Exilus', cfg.exilus, idx.modById);
  for (const a of cfg.arcanes || []) named('Arcane', a, idx.arcaneById);
  if (cfg.helminth && cfg.helminth.ability) extra.push(el('li', {}, el('span', { class: 'dim' }, 'Helminth: '), cfg.helminth.ability));
  if (cfg.missing) extra.push(el('li', { class: 'dim' }, cfg.missing + ' mod' + (cfg.missing > 1 ? 's' : '') + ' no longer in your inventory'));
  return [el('div', { class: 'lo-mods' }, ...cards), extra.length ? el('ul', { class: 'lo-extra' }, ...extra) : null];
}

// The picked slot's side: what it is, its configs, the chosen config's mods, and the buttons.
function forgeLoadoutSide(idx) {
  const E = PantheonLoadout, slot = forgeLoadout.selected;
  if (forgeLoadout.picker) return forgeLoadoutPicker(idx, forgeLoadout.picker);
  if (!slot) {
    return el('div', { class: 'lo-side' }, el('p', { class: 'dim' }, PantheonLoadout.filled(forgeLoadout.lo)
      ? 'Click a slot to see its mod config.'
      : 'Nothing is equipped yet. Pick one of your in-game loadouts with the button above, press "Display last used equipment", or click a slot to choose what goes in it.'));
  }
  if (slot === 'focus') {
    const f = account && account.summary ? account.summary.focus : null, own = forgeLoadout.lo.focus;
    if (!f && !own) return el('div', { class: 'lo-side' }, el('h3', {}, 'Focus school'), el('p', { class: 'dim' }, 'Your Focus school comes from your account. Load it in Inventory.'));
    const pts = ((f && f.points) || []).filter(p => p.points > 0).sort((a, b) => b.points - a.points);
    return el('div', { class: 'lo-side' }, el('h3', {}, 'Focus school'),
      el('p', {}, own ? 'This loadout uses ' + own + '.' : f.active ? 'The school you have on is ' + f.active + '.' : 'No school is chosen.', f ? ' ' + f.waysUnlocked + PantheonFormat.word(f.waysUnlocked, ' way', ' ways') + ' unlocked in all.' : ''),
      pts.length ? el('ul', { class: 'lo-extra' }, ...pts.map(p => el('li', {}, el('span', { class: 'dim' }, p.school + ': '), Number(p.points).toLocaleString(PantheonFormat.locale()) + ' Focus to spend'))) : null,
      forgeLoadoutFocusGives(),
      // (s57) The school's tree of ways, as in the game (focus-tree.js).
      (() => { const sc = own || (f && f.active) || ''; return sc && typeof focusTreeScreen === 'function' ? focusTreeScreen(sc, { compact: true }) : null; })(),
      // (Wave G [55]) Choosing ways is the Operator tab's Focus plan.
      (() => { const sc = own || (f && f.active) || ''; return sc && typeof focusPlanBox === 'function' && typeof operatorForge !== 'undefined' ? el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-quiet', type: 'button', 'data-lo-focus-plan': sc,
        onclick: () => { operatorForge.school = sc; operatorForge.openPage = 'focus'; if (typeof operatorForgeKeep === 'function') operatorForgeKeep(); forgeOpenTab = 'operator'; forgeLoadout.back = true; forgeLoadoutKeep(); redrawForge(); } }, 'Plan ' + sc + '\'s ways on the Operator tab')) : null; })(),
      el('p', { class: 'dim' }, 'The Operator tab plans which ways to unlock and what they cost. What each way does is in Mímir.'));
  }
  const thing = forgeLoadoutThing(slot);
  if (slot === 'parazon' && (!thing || !thing.own)) {
    return el('div', { class: 'lo-side' }, el('h3', {}, 'Parazon'), el('p', { class: 'dim' }, thing
      ? 'Pantheon started keeping the Parazon\'s mods only now. They show here after your account is next read from AlecaFrame.'
      : 'The Parazon comes with an in-game loadout: pick one with the button above.'));
  }
  if (!thing) return el('div', { class: 'lo-side' });
  const c = forgeLoadoutConfig(thing), parts = [];
  const facts = [];
  if (thing.own) {
    if (thing.own.rank != null) facts.push(thing.own.rank >= thing.own.maxRank ? 'Max rank' : 'Rank ' + thing.own.rank);
    if (thing.own.forma) facts.push(thing.own.forma + ' Forma');
    // (s58, plan 39 B) Config slots bought, and the other half of a weapon with a second mode.
    const cs = thing.own.configSlots;
    if (cs && cs.modsBought) facts.push(cs.mods + ' mod configs (' + cs.modsBought + ' bought)');
    if (cs && cs.looksBought) facts.push(cs.looks + ' appearance configs (' + cs.looksBought + ' bought)');
    const alt = thing.own.altMode && typeof account !== 'undefined' && account ? (account.arsenal || []).find(a => a.id === thing.own.altMode) : null;
    if (alt) facts.push('Second mode: ' + alt.name);
  } else facts.push(thing.missing ? 'This copy is no longer in your arsenal.' : E.EXALTED.includes(slot) ? 'Comes with the Warframe.' : 'You do not own this.');
  parts.push(el('div', { class: 'lo-side-head' }, itemPicture(thing.picture, 'l', ''), el('div', { class: 'no-names' }, el('span', { class: 'lo-slot-label' }, forgeLoadoutLabel(slot, slot === 'frame' || E.EXALTED.includes(slot) ? forgeLoadoutBrother() : null)), el('h3', {}, forgeLoadoutShownName(slot, thing, slot === 'frame' || E.EXALTED.includes(slot) ? forgeLoadoutBrother() : null)), el('p', { class: 'dim' }, facts.join(' · ')))));
  if (thing.s.at) parts.push(el('p', { class: 'dim' }, 'Last used ' + forgeLoadoutDay(thing.s.at) + (thing.s.older ? ', in an earlier mission than your last one.' : ', in your last mission.')));
  if (thing.s.assumed) parts.push(el('p', { class: 'dim' }, 'The mission history does not record this slot. It is shown as ' + (thing.s.shared ? 'your account has it now.' : 'your in-game loadout “' + (forgeLoadout.lo.restFrom || thing.s.configFrom) + '” has it.')));
  else if (thing.s.shared) parts.push(el('p', { class: 'dim' }, slot.startsWith('archwing') ? 'This loadout has no Archwing set of its own: this is the one you have on.' : 'The same for every loadout: the game keeps one of these for your account.'));
  if (c.builds.length) {
    const pickCfg = n => { forgeLoadout.lo.slots[slot] = Object.assign({}, thing.s, { config: n, configFrom: '', comes: false }); forgeLoadoutRedraw(); };
    parts.push(el('div', { class: 'row-actions', role: 'group', 'aria-label': 'Config' }, el('span', { class: 'dim' }, 'Config'),
      ...c.builds.map(b => el('button', { class: 'world-pick', type: 'button', 'aria-pressed': String(!!c.cfg && c.cfg.config === b.config), onclick: () => pickCfg(b.config) },
        (CONFIG_LETTERS[b.config] || b.config + 1) + (b.name ? ' · ' + b.name : '')))));
    if (c.cfg && thing.s.configFrom) parts.push(el('p', { class: 'dim' }, 'Config ' + (CONFIG_LETTERS[c.cfg.config] || '') + ', as your in-game loadout “' + thing.s.configFrom + '” uses it.'));
    else if (!c.cfg && c.empty) parts.push(el('p', { class: 'dim' }, 'The loadout uses config ' + (CONFIG_LETTERS[thing.s.config] || thing.s.config + 1) + ', which has nothing fitted.'));
    else if (!c.cfg) parts.push(el('p', {}, 'Pantheon cannot tell which config you used. Pick one.'));
  } else if (thing.own) parts.push(el('p', { class: 'dim' }, 'None of its configs has anything fitted.'));
  if (c.cfg) parts.push(...forgeLoadoutMods(idx, c.cfg).filter(Boolean));
  const onFrame = E.EXALTED.includes(slot), exalted = E.GIVEN.includes(slot), canOpen = onFrame || slot === 'frame' ? !!(forgeLoadoutThing('frame') || {}).frame
    : slot === 'companion' ? typeof companionForgeList === 'function' && companionForgeList().some(c => c.uniqueName === PantheonCompanion.benchId({ type: thing.type, picture: thing.picture }))
    : slot === 'archwing' || slot === 'necramech' ? typeof vehicleBench !== 'undefined' && vehicleBench.list().some(c => c.uniqueName === thing.type) : !!thing.weapon;
  parts.push(el('div', { class: 'row-actions' },
    canOpen ? el('button', { class: 'btn btn-main', type: 'button', 'data-open': slot, onclick: () => forgeLoadoutOpen(slot) }, 'Open the mod screen') : el('span', { class: 'dim' }, 'Pantheon has no mod screen for this yet: what is fitted is shown, without numbers.'),
    // (2026-12-25, asked: "I want to see open appearance") Only for something of yours: the looks are your copy's.
    canOpen && thing.own ? el('button', { class: 'btn btn-secondary', type: 'button', 'data-open-look': slot, onclick: () => forgeLoadoutOpen(slot, true) }, 'Open appearance') : null,
    exalted ? null : el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { Object.assign(forgeLoadout, { picker: slot, query: '' }); forgeLoadoutRedraw(); } }, 'Change'),
    exalted ? null : el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => forgeLoadoutSet(E.put(forgeLoadout.lo, slot, null)) }, 'Empty this slot')));
  return el('div', { class: 'lo-side' }, ...parts);
}

// Choosing what goes in a slot: your own copies first, then everything in the game (the owner: any slot may hold
// something you do not own).
function forgeLoadoutPicker(idx, slot) {
  const E = PantheonLoadout, sources = (E.ITEM_SLOTS[slot] || []).filter(s => s !== 'SpecialItems');
  const mine = (account && account.arsenal ? account.arsenal : []).filter(a => sources.includes(a.source) && a.id);
  const all = forgeLoadoutAll(slot);
  const box = el('input', { class: 'field', type: 'search', placeholder: 'Type a name', 'aria-label': 'Find something for the ' + E.SLOT_LABEL[slot] + ' slot', value: forgeLoadout.query });
  const list = el('div', { class: 'lo-pick-list' });
  const choose = thing => forgeLoadoutSet(E.put(forgeLoadout.lo, slot, thing), { selected: slot });
  const draw = () => {
    const q = box.value.trim().toLowerCase(), rows = [];
    const hit = name => !q || String(name).toLowerCase().includes(q);
    for (const a of mine.filter(a => hit(a.name) || hit(a.customName || '')).slice(0, 40)) {
      const one = (a.builds || []).length === 1 ? a.builds[0].config : null;
      rows.push(el('button', { class: 'lo-pick no-names', type: 'button', onclick: () => choose({ itemId: a.id, type: a.type, config: one }) }, itemPicture(a.picture, 's', ''),
        el('span', {}, el('b', {}, a.name + (a.customName ? ' “' + a.customName + '”' : '')), el('span', { class: 'dim' }, ' yours · ' + (a.rank >= a.maxRank ? 'max rank' : 'rank ' + a.rank)))));
    }
    const held = new Set(mine.map(a => a.type));
    for (const x of all.filter(x => hit(x.name)).slice(0, q ? 60 : 25)) {
      rows.push(el('button', { class: 'lo-pick no-names', type: 'button', onclick: () => choose({ type: x.type }) }, itemPicture(x.type, 's', ''),
        el('span', {}, el('b', {}, x.name), el('span', { class: 'dim' }, held.has(x.type) ? ' a fresh one, without your mods' : ' you do not own it'))));
    }
    list.replaceChildren(...(rows.length ? rows : [el('p', { class: 'dim' }, 'Nothing by that name.')]));
  };
  box.addEventListener('input', () => { forgeLoadout.query = box.value; draw(); });
  draw();
  if (slot === 'frame' && !wiki && !forgeLoadout.wikiAsked) { forgeLoadout.wikiAsked = true; loadWiki().then(forgeLoadoutRedraw).catch(() => {}); }
  return el('div', { class: 'lo-side' }, el('h3', {}, 'Choose the ' + E.SLOT_LABEL[slot].toLowerCase()),
    el('div', { class: 'row-actions' }, box, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { forgeLoadout.picker = ''; forgeLoadoutRedraw(); } }, 'Cancel')),
    el('p', { class: 'dim' }, account ? 'Your own first, then everything in the game. Type to narrow it down.' : 'Everything in the game. Type to narrow it down.'), list);
}

// The list of your in-game loadouts under the top button: the one you have on first, then the game's order.
// ---- The loadout picker (s53, the owner's screenshot of the game's Change Loadout screen, 2026-11-28) ----------
// A tile for each loadout with its Warframe's picture and the loadout's name, sorted by name unless another order
// is chosen. Pressing a tile shows what the loadout holds in a panel on the right (the Warframe and its weapons,
// then the companion and its weapon); "Use this loadout" puts it on the Loadout tab, as does a double click.
// Loadouts made in Pantheon are tiles of the same kind, after the in-game ones.
// PantheonLoadoutPick (below) holds the order and the search, so they can be tested without a page.
const forgeLoadoutPick = { sort: 'name', query: '', preview: '' };   // preview: 'p:<in-game loadout id>' or 'o:<Pantheon loadout id>'
function forgeLoadoutPickEntries() {
  const out = [];
  for (const p of (account && account.presets) || []) out.push({ key: 'p:' + p.id, kind: 'preset', name: p.name || 'Unnamed loadout', active: !!p.active, preset: p, frame: forgeLoadoutOwn(p.items.frame), order: out.length });
  for (const L of pantheonLoadouts || []) { const x = L.slots && L.slots.frame; out.push({ key: 'o:' + L.id, kind: 'own', name: L.name || 'Unnamed loadout', active: false, own: L, frame: x ? forgeLoadoutOwn(x.itemId) : null, frameType: x ? x.type : '', order: out.length }); }
  return out;
}
// What one loadout holds, slot by slot, as names: [{ slot, label, name, rank }].
function forgeLoadoutPickHolds(e, slots) {
  const idx = buildForgeIndex(), out = [];
  // (The exalted items: also those the loadout doesn't name, as the Loadout tab adds them.)
  const carried = slots.some(s => PantheonLoadout.EXALTED.includes(s)) ? forgeLoadoutCarried(e.kind === 'preset' ? PantheonLoadout.fromPreset(e.preset, null) : { slots: e.own.slots || {} }) : null;
  const cf = carried && carried.slots.frame, cfType = cf ? (forgeLoadoutOwn(cf.itemId) || {}).type || cf.type : '', cfFrame = cfType && wiki ? framePlannerFrames().find(f => f.id === cfType) : null;
  for (const slot of slots) {
    let own = null, type = '';
    if (PantheonLoadout.EXALTED.includes(slot)) {
      const x = carried.slots[slot];
      if (!x) continue;
      own = forgeLoadoutOwn(x.itemId); type = own ? own.type : x.type;
      const known = cfFrame ? frameForgeCarried(cfFrame).find(z => z.id === type) : null, name = known ? known.name : own ? own.name : '';
      if (name) out.push({ slot, label: PantheonLoadout.SLOT_LABEL[slot], name, rank: own && own.rank != null ? own.rank : null, picture: own ? own.picture : type });
      continue;
    }
    if (e.kind === 'preset') own = forgeLoadoutOwn(e.preset.items[slot] || ((e.preset.more || {}).items || {})[slot]);
    else { const x = e.own.slots && e.own.slots[slot]; if (x) { own = forgeLoadoutOwn(x.itemId); type = x.type || ''; } }
    let name = own ? own.name + (own.customName ? ' \u201c' + own.customName + '\u201d' : '') : '';
    if (!name && type) { const w = idx.byId.get(type) || (typeof framePlannerFrames === 'function' && wiki ? framePlannerFrames().find(f => f.id === type) : null); name = w ? w.name : ''; }
    if (name) out.push({ slot, label: PantheonLoadout.SLOT_LABEL[slot] || slot, name, rank: own && own.rank != null ? own.rank : null, picture: own ? own.picture : type });
  }
  return out;
}
function forgeLoadoutListPicker() {
  const S = forgeLoadoutPick;
  if (pantheonLoadouts === null) { pantheonLoadouts = []; loadPantheonLoadouts().then(forgeLoadoutRedraw); }
  const all = forgeLoadoutPickEntries();
  if (!all.length) return el('div', { class: 'lo-list' }, el('p', { class: 'dim' }, readFailed('loadouts') ? 'The loadouts you made in Pantheon ' + READ_FAILED_WORDS : !account ? 'Your in-game loadouts come from your account. Load it in Inventory; until then you can fill the slots by hand and save them as a Pantheon loadout.'
    : 'Your account has no saved loadouts, and you have made none in Pantheon. Fill the slots, give the loadout a name and save it.'));
  const shown = PantheonLoadout.pickOrder(all, S.sort, S.query);
  const use = e => {
    if (e.kind === 'preset') forgeLoadoutSet(PantheonLoadout.fromPreset(e.preset, account.vehicles), { selected: '', tab: 'main', pantheonId: '', saveName: '', saveMsg: '' });
    else forgeLoadoutOpenOwn(e.own);
  };
  const isOn = e => (e.kind === 'preset' ? forgeLoadout.lo.presetId === e.preset.id : forgeLoadout.pantheonId === e.own.id);
  const cur = all.find(e => e.key === S.preview) || null;
  // The controls: order and search.
  const sortBox = el('select', { class: 'field', 'aria-label': 'Order of the loadouts' }, ...PantheonLoadout.PICK_SORTS.map(o => el('option', { value: o.id }, o.label)));
  sortBox.value = S.sort;
  sortBox.addEventListener('change', () => { S.sort = sortBox.value; forgeLoadoutRedraw(); });
  const search = el('input', { class: 'field', type: 'search', placeholder: 'Search\u2026', 'aria-label': 'Search the loadouts by name or Warframe', value: S.query });
  const tilesWrap = el('div', { class: 'lo-tiles', role: 'list' });
  const countBox = el('span', { class: 'dim', role: 'status' });
  const drawTiles = () => {
    const list = PantheonLoadout.pickOrder(all, S.sort, S.query);
    countBox.textContent = forgeLoadoutCountText(list.length, all.length);
    tilesWrap.replaceChildren(...(list.length ? list.map(e => {
      const pic = e.frame ? itemPicture(e.frame.picture || e.frame.type, 'l', '') : e.frameType ? itemPicture(e.frameType, 'l', '') : pictureBlank('l', '');
      const tile = el('button', { class: 'lo-tile no-names' + (isOn(e) ? ' lo-tile-on' : ''), type: 'button', role: 'listitem', 'data-lo-tile': e.key, 'aria-pressed': String(S.preview === e.key),
        'aria-label': e.name + (e.frame ? ', ' + e.frame.name : '') + (e.kind === 'own' ? ', made in Pantheon' : '') + (e.active ? ', the loadout you have on in the game' : ''),
        onclick: () => { S.preview = e.key; forgeLoadoutRedraw(); }, ondblclick: () => use(e) },
        pic, el('span', { class: 'lo-tile-name' }, e.name + (e.frame && e.frame.rank != null ? ' [' + e.frame.rank + ']' : '')),
        e.active ? el('span', { class: 'lo-tile-mark' }, 'on now') : e.kind === 'own' ? el('span', { class: 'lo-tile-mark lo-tile-own' }, 'Pantheon') : null);
      return tile;
    }) : [el('p', { class: 'dim' }, 'No loadout by that name.')]));
  };
  search.addEventListener('input', () => { S.query = search.value; drawTiles(); });
  drawTiles();
  // The panel: what the chosen loadout holds.
  let panel;
  if (!cur) panel = el('div', { class: 'lo-pick-panel' }, el('p', { class: 'dim' }, 'Press a loadout to see what it holds. Press it twice to use it.'));
  else {
    const main = forgeLoadoutPickHolds(cur, ['frame'].concat(PantheonLoadout.EXALTED, ['primary', 'secondary', 'melee', 'archgun'])), comp = forgeLoadoutPickHolds(cur, ['companion', 'companionWeapon']);
    const lines = list => el('ul', { class: 'lo-pick-holds no-names' }, ...list.map(x => el('li', {}, el('button', { class: 'linklike', type: 'button', 'aria-haspopup': 'dialog', 'data-lo-look': x.slot, onclick: () => loadoutPanelOpen(cur.kind === 'preset' ? PantheonLoadout.fromPreset(cur.preset, account.vehicles) : forgeLoadoutOfOwn(cur.own), x.slot, {}) }, x.name + (x.rank != null ? ' [' + x.rank + ']' : '')), el('span', { class: 'dim' }, ' \u00b7 ' + x.label))));
    const del = cur.kind === 'own' ? el('button', { class: 'btn btn-destructive btn-tiny', type: 'button', 'aria-label': 'Delete ' + cur.name, onclick: async () => {
      if (!confirm('Delete the Pantheon loadout "' + cur.name + '"? This cannot be undone.')) return;
      try { await postJson('/api/loadouts/delete', { id: cur.own.id }); if (forgeLoadout.pantheonId === cur.own.id) forgeLoadout.pantheonId = ''; S.preview = ''; await loadPantheonLoadouts(); } catch (err) { forgeLoadout.message = 'Not deleted: ' + ((err && err.message) || err); }
      forgeLoadoutRedraw();
    } }, 'Delete') : null;
    const framePic = cur.frame ? itemPicture(cur.frame.picture || cur.frame.type, 'l', '') : cur.frameType ? itemPicture(cur.frameType, 'l', '') : null;
    panel = el('div', { class: 'lo-pick-panel', 'data-lo-preview': cur.key },
      el('div', { class: 'lo-pick-head' }, framePic, el('div', {}, el('h3', { class: 'no-names' }, cur.name), el('p', { class: 'dim' }, cur.kind === 'own' ? 'Made in Pantheon' : cur.active ? 'In-game loadout, the one you have on' : 'In-game loadout'), del)),
      main.length ? el('h4', {}, 'Warframe and weapons') : null, main.length ? lines(main) : el('p', { class: 'dim' }, 'Pantheon can name nothing in this loadout: its items are not in your account as it was last read.'),
      comp.length ? el('h4', {}, 'Companion') : null, comp.length ? lines(comp) : null,
      cur.kind === 'preset' && cur.preset.focus ? el('p', { class: 'dim' }, 'Focus school: ' + cur.preset.focus) : null,
      el('button', { class: 'btn btn-secondary', type: 'button', 'data-lo-use': cur.key, onclick: () => use(cur) }, isOn(cur) ? 'Show this loadout again' : 'Use this loadout'),
      cur.kind === 'preset' ? el('p', { class: 'dim' }, 'This shows the loadout in Pantheon. It changes nothing in the game.') : null);
  }
  return el('div', { class: 'lo-picker', 'data-lo-picker': String(shown.length) },
    el('div', { class: 'lo-pick-left' }, el('div', { class: 'row-actions' }, sortBox, search, countBox), tilesWrap),
    panel);
}
// (2026-12-19, walkthrough) The loadout picker's count: "20 loadouts", or "3 of 20 loadouts" while a search leaves some out.
function forgeLoadoutCountText(shown, all) {
  const n = Math.max(0, Math.floor(Number(all) || 0)), s = Number(shown);
  const words = PantheonFormat.word(n, ' loadout', ' loadouts');
  return Number.isFinite(s) && s >= 0 && s < n ? Math.floor(s) + ' of ' + n + words : n + words;
}
function forgeLoadoutList() {
  const presets = (account && account.presets) || [];
  if (!account) return el('div', { class: 'lo-list' }, el('p', { class: 'dim' }, 'Your in-game loadouts come from your account. Load it in Inventory; until then you can fill the slots by hand.'));
  if (!presets.length) return el('div', { class: 'lo-list' }, el('p', { class: 'dim' }, 'Your account has no saved loadouts.'));
  const rows = presets.slice().sort((a, b) => Number(!!b.active) - Number(!!a.active)).map(p => {
    const names = ['frame', 'primary', 'secondary', 'melee'].map(s => { const o = forgeLoadoutOwn(p.items[s]); return o ? o.name : ''; }).filter(Boolean);
    const fr = forgeLoadoutOwn(p.items.frame);
    return el('button', { class: 'lo-preset no-names', type: 'button', 'aria-pressed': String(forgeLoadout.lo.presetId === p.id),
      onclick: () => forgeLoadoutSet(PantheonLoadout.fromPreset(p, account.vehicles), { selected: '', tab: 'main', pantheonId: '', saveName: '', saveMsg: '' }) },
      fr ? itemPicture(fr.picture, 's', '') : pictureBlank('s', ''), el('span', {}, el('b', {}, p.name), p.active ? el('span', { class: 'lo-on' }, ' on now') : null, el('span', { class: 'dim' }, ' ' + names.join(', '))));
  });
  return el('div', { class: 'lo-list' }, ...rows);
}

// ---- Pantheon loadouts (plan 28, s52): loadouts made here, kept by the helper (/api/loadouts: loadouts.json) ----
// Listed under the in-game ones; the loadout on the screen is saved under a name, opened again, or deleted.
let pantheonLoadouts = null;   // newest first; null = not asked yet
async function loadPantheonLoadouts() {
  try { pantheonLoadouts = (await api('/api/loadouts')).loadouts || []; readDone('loadouts', true); }
  catch (e) { pantheonLoadouts = pantheonLoadouts || []; readDone('loadouts', false, async () => { await loadPantheonLoadouts(); if (!readFailed('loadouts')) readShow('hephaestus'); }); }
}
function forgeLoadoutOfOwn(L) {
  const lo = PantheonLoadout.empty();
  lo.source = 'own'; lo.name = L.name; lo.focus = L.focus || '';
  for (const slot of PantheonLoadout.ALL_SLOTS) {
    const s = L.slots && L.slots[slot];
    if (s && (s.itemId || s.type)) lo.slots[slot] = { itemId: String(s.itemId || '').toLowerCase(), type: s.type || '', config: Number.isInteger(s.config) ? s.config : null, configFrom: '', at: 0, older: false };
  }
  return lo;
}
function forgeLoadoutOpenOwn(L) { forgeLoadoutSet(forgeLoadoutOfOwn(L), { selected: '', tab: 'main', pantheonId: L.id, saveName: L.name, saveMsg: '' }); }
async function forgeLoadoutSaveOwn(asNew) {
  const lo = forgeLoadout.lo, typed = forgeLoadout.saveName, wasId = forgeLoadout.pantheonId, name = String(typed || '').trim();
  if (!name) { forgeLoadout.saveMsg = 'Give the loadout a name.'; forgeLoadoutRedraw(); return; }
  const id = asNew || !forgeLoadout.pantheonId ? newBuildId() : forgeLoadout.pantheonId, slots = {};
  for (const slot of Object.keys(lo.slots)) { const s = lo.slots[slot]; if (s) slots[slot] = { itemId: s.itemId || '', type: s.type || '', config: Number.isInteger(s.config) ? s.config : null }; }
  try {
    const kept = (await postJson('/api/loadouts/save', { id, name, focus: lo.focus || '', slots })).loadout;
    // (2026-12-19) Said again where the result shows: a link's mods are not in the saved loadout.
    const links = forgeLoadoutLinkBuilds(lo, PantheonLoadout.SLOT_LABEL);
    // What is on the bench by now: the same loadout, perhaps with a slot changed since, keeps its slots. Another one
    // opened meanwhile, or another account's, is not touched.
    const now = forgeLoadout.lo;
    if (now && (now === lo || (now.name === lo.name && forgeLoadout.saveName === typed && forgeLoadout.pantheonId === wasId))) {
      forgeLoadout.pantheonId = kept.id; forgeLoadout.lo = Object.assign({}, now, { source: 'own', name: kept.name });
    }
    forgeLoadout.saveMsg = 'Saved ' + formatLocalMinute(kept.savedAt) + '.' + (links.length ? ' Its items only: the mods that came with it are not in it (save the slot builds below to keep them).' : '');
    await loadPantheonLoadouts();
  } catch (e) { forgeLoadout.saveMsg = 'Not saved (' + ((e && e.message) || e) + ').'; }
  forgeLoadoutRedraw();
}
// (2026-12-19) The builds a loadout read from an Overframe link holds on its slots, which a Pantheon loadout does not
// keep (it keeps which item goes in each slot): [{ slot, label, kind ('W' weapon, 'F' Warframe, 'G' companion or
// vehicle), save (the helper's address), mods (how many are fitted), build }].
function forgeLoadoutLinkBuilds(lo, labels) {
  const out = [];
  for (const slot of Object.keys((lo && lo.slots) || {})) {
    const s = lo.slots[slot], b = s && s.build;
    if (!b || typeof b !== 'object') continue;
    const kind = typeof b.frame === 'string' ? 'F' : b.kind === 'companion' || b.kind === 'vehicle' ? 'G' : typeof b.weapon === 'string' ? 'W' : '';
    if (!kind) continue;
    out.push({ slot, label: (labels && labels[slot]) || slot, kind, save: kind === 'W' ? '/api/builds/save' : kind === 'G' ? '/api/gearbuilds/save' : '/api/framebuilds/save', mods: (b.mods || []).filter(Boolean).length, build: b });
  }
  return out;
}
// One of those as a saved build of its own: a new id, a name (the build's, else "<loadout> · <slot>"), and a companion's
// or vehicle's slot polarities as the array the helper keeps.
function forgeLoadoutLinkBuildToSave(x, loName, id) {
  const b = Object.assign({}, x.build, { id, name: String(x.build.name || ((loName || 'Overframe loadout') + ' · ' + x.label)).replace(/[<>]/g, ' ').slice(0, 60) });
  if (x.kind === 'G') b.polarities = PantheonCompanion.heldPolarities(x.build.polarities, Math.max(8, (x.build.mods || []).length));
  if (x.kind !== 'G' && !b.notes) b.notes = 'From an Overframe link or a friend\'s loadout.';
  return b;
}
async function forgeLoadoutSaveLinkBuilds() {
  const list = forgeLoadoutLinkBuilds(forgeLoadout.lo, PantheonLoadout.SLOT_LABEL), saved = [], failed = [];
  for (const x of list) {
    try { await postJson(x.save, forgeLoadoutLinkBuildToSave(x, forgeLoadout.lo.name, newBuildId())); saved.push(x.label); } catch (e) { failed.push(x.label + ' (' + ((e && e.message) || e) + ')'); }
  }
  try { if (typeof loadForgeBuilds === 'function') await loadForgeBuilds(); if (typeof loadGearBuilds === 'function') await loadGearBuilds(); if (typeof loadFrameBuilds === 'function') await loadFrameBuilds(); } catch (e) { /* the lists come with the next visit */ }
  forgeLoadout.linkMsg = (saved.length ? 'Saved ' + saved.length + PantheonFormat.word(saved.length, ' build', ' builds') + ' on the Saved builds tab: ' + saved.join(', ') + '.' : '') + (failed.length ? ' Not saved: ' + failed.join('; ') + '.' : '');
  forgeLoadoutRedraw();
}
// The name box and Save button, shown while the screen holds a loadout.
function forgeLoadoutSaveRow() {
  if (!PantheonLoadout.filled(forgeLoadout.lo)) return null;
  // (2026-12-19) A loadout from an Overframe link: its slots' mods are not kept by a Pantheon loadout. Said here, with a
  // button that keeps them as builds of their own.
  const links = forgeLoadoutLinkBuilds(forgeLoadout.lo, PantheonLoadout.SLOT_LABEL);
  const warn = links.length ? el('div', { class: 'lo-message lo-link-warn', role: 'status', 'data-lo-link-builds': String(links.length) },
    el('p', {}, el('b', {}, 'Saving this loadout does not keep its mods. '), links.length + PantheonFormat.word(links.length, ' slot holds', ' slots hold') + ' mods from an Overframe link or a friend\'s loadout (' + links.map(x => x.label + ': ' + x.mods + PantheonFormat.word(x.mods, ' mod', ' mods')).join(', ') + '). A Pantheon loadout keeps which item goes in each slot, so it opens again without them. Save the slot builds to keep the mods: each becomes a build of its own on the Saved builds tab.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', 'data-lo-save-link-builds': String(links.length), onclick: forgeLoadoutSaveLinkBuilds }, links.length === 1 ? 'Save the slot build' : 'Save the ' + links.length + ' slot builds'),
      el('span', { class: 'dim', role: 'status' }, forgeLoadout.linkMsg || ''))) : null;
  const box = el('input', { class: 'field lo-save-name', type: 'text', maxlength: '60', placeholder: 'Name for a Pantheon loadout', 'aria-label': 'Pantheon loadout name', value: forgeLoadout.saveName || '' });
  box.addEventListener('input', () => { forgeLoadout.saveName = box.value; });
  const row = el('div', { class: 'row-actions' }, box,
    el('button', { class: 'btn btn-secondary', type: 'button', 'data-lo-save': '1', onclick: () => forgeLoadoutSaveOwn(false) }, forgeLoadout.pantheonId ? 'Save' : 'Save as a Pantheon loadout'),
    forgeLoadout.pantheonId ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => forgeLoadoutSaveOwn(true) }, 'Save as new') : null,
    el('span', { class: 'dim', role: 'status' }, forgeLoadout.saveMsg || ''));
  return warn ? el('div', {}, row, warn) : row;
}

function forgeLoadoutLast() {
  const missions = typeof accountMissions !== 'undefined' && Array.isArray(accountMissions) ? accountMissions : [];
  const lo = PantheonLoadout.lastUsed(missions, (account && account.presets) || [], account ? account.vehicles : null);
  if (!PantheonLoadout.filled(lo)) {
    const on = ((account && account.presets) || []).find(p => p.active);
    forgeLoadout.message = (account ? 'Pantheon has no record of a mission with your gear. It reads them from the game\'s log on this PC while the mission history is switched on (Lachesis).' : 'There is no account loaded, so there is no mission history.')
      + (on ? ' The loadout you have on in the game is “' + on.name + '”: pick it with the button above.' : '');
    forgeLoadoutRedraw();
    return;
  }
  forgeLoadoutSet(lo, { selected: '', tab: 'main', pantheonId: '', saveName: '', saveMsg: '' });
}

// (s57) The Operator's gear as the account has it on now: the Amp, the Tektolyst Artifact of the Focus school in use
// (that school's config in use) and the Operator's two arcanes. The game keeps one set for every loadout. A button
// puts it on the Operator tab (its numbers and its artifact screen).
function forgeLoadoutOperator() {
  const A = typeof PantheonAmp !== 'undefined' ? PantheonAmp : null, op = account && account.summary ? account.summary.operator : null;
  if (!A || !op) return [el('p', { class: 'dim lo-tab-note' }, 'Load your account in Inventory to see your Operator\'s Amp, Tektolyst Artifact and arcanes here.')];
  const table = typeof wiki !== 'undefined' && wiki && wiki.abilities ? wiki.abilities : {}, amps = table.amps || {}, arcTable = table.operatorArcanes || {};
  const ampItem = op.amp ? ((account.arsenal || []).find(a => a.source === 'OperatorAmps' && a.id === op.amp) || null) : null;
  const amp = ampItem && Object.keys(amps).length ? A.fromOwned(amps, ampItem.parts || [], ampItem.name) : null;
  const ampWords = amp ? (amp.whole || [amp.prism, amp.scaffold].filter(Boolean).join(' + ')) + (amp.brace ? ', with the ' + amp.brace : '') : ampItem ? ampItem.name : 'none on';
  const up = (typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportUpgrades) || {}, antiques = A.artifactMods(up.ExportUpgrades || []);
  // (Wave G, open-gaps "the Operator tab follows the account's active school, not a loadout's own") The loadout's own
  // Focus school when it names one (each in-game loadout keeps its own), else the one the account has on.
  const focus = account.summary.focus || null, loSchool = forgeLoadout && forgeLoadout.lo && A.SCHOOLS.includes(forgeLoadout.lo.focus) ? forgeLoadout.lo.focus : '';
  const school = loSchool || (focus && A.SCHOOLS.includes(focus.active) ? focus.active : '');
  const art = school && antiques.length ? A.artifactFromAccount(op, antiques, school) : null;
  const opArcs = (op.arcanes || []).map(s => { const hit = A.arcanes(arcTable, 'Operator').find(x => x.id === s.type); return hit ? hit.name : ''; }).filter(Boolean);
  const row = (label, value) => el('p', {}, el('b', {}, label + ': '), value);
  const open = el('button', { class: 'btn btn-main', type: 'button', 'data-lo-operator': '1', onclick: () => {
    if (typeof operatorForge === 'undefined') return;
    Object.assign(operatorForge, amp ? { prism: amp.prism || '', scaffold: amp.scaffold || '', whole: amp.whole || '', brace: amp.brace || '' } : {}, school ? { school } : {}, art ? { school: art.school, artifactMods: art.artifactMods, artifactArcane: art.artifactArcane } : {},
      opArcs.length ? { opArcanes: [opArcs[0] || '', opArcs[1] || ''] } : {}, { from: 'From your loadout screen: the Operator\'s gear as your account has it on.' });
    if (typeof operatorForgeKeep === 'function') operatorForgeKeep();
    forgeOpenTab = 'operator'; forgeLoadout.back = true; forgeLoadoutKeep(); redrawForge();
  } }, 'Open on the Operator tab');
  return [el('div', { class: 'lo-operator', 'data-lo-operator-tab': '1' },
    row(op.drifter ? 'Drifter' : 'Operator', op.drifter ? 'the Drifter is the one you play' : 'the Operator is the one you play'),
    row('Amp', ampWords),
    row('Focus school', school ? school + (loSchool ? ' (this loadout\'s)' : ' (the one you have on)') : 'none in use'),
    // (s58, roadmap [25]) The Amp's numbers with its brace and the artifact's mods (no Focus, no arcanes: the Operator
    // tab counts those), and the Operator's own health, shields and armour under the artifact.
    (() => { if (!amp) return null;
      const fitted = art ? art.artifactMods.map(n => antiques.find(x => x.name === n)).filter(Boolean).map(x => ({ mod: x.record, rank: A.artifactRank(op, x) })) : [];
      const O = A.operatorSum(fitted, []), sum = fitted.length ? O.sum : null, b = A.build(amps, Object.assign({}, amp, { sum })), best = b.best, st = A.operatorStats(sum), n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
      const e = b.main || b.alt;
      return el('div', { 'data-lo-amp-numbers': '1' },
        best ? row('Amp numbers', 'best attack ' + best.name + ' ' + n(best.dps) + ' a second' + (best.sustainedDps != null ? ' (about ' + n(best.sustainedDps) + ' counting the wait to refill)' : '') + (e && e.energy != null ? ', ' + n(e.energy) + ' energy' : '')) : null,
        row('Operator', n(st.health) + ' health, ' + n(st.shields) + ' shields, ' + n(st.armor) + ' armour' + (fitted.length ? ' with the artifact\'s mods' : '')));
    })(),
    row('Tektolyst Artifact', art ? school + ': ' + (art.artifactMods.filter(Boolean).join(', ') || 'no mods') + (art.artifactArcane ? '; ' + art.artifactArcane : '') : school ? 'none fitted for ' + school : 'no Focus school in use'),
    row('Arcanes', opArcs.length ? opArcs.join(', ') : 'none'),
    el('div', { class: 'row-actions' }, open),
    el('p', { class: 'dim lo-tab-note' }, 'The game keeps one Amp and one pair of Operator arcanes for every loadout; the Tektolyst Artifact shown is the one of this loadout\'s Focus school.'))];
}

function renderForgeLoadout() {
  forgeLoadoutLoad();
  // What the Warframe brings, again on each drawing: its config or the account may have changed, or the tables just came.
  const brought = forgeLoadoutCarried(forgeLoadout.lo);
  if (brought !== forgeLoadout.lo) { forgeLoadout.lo = brought; if (forgeLoadout.selected !== 'focus' && !brought.slots[forgeLoadout.selected]) forgeLoadout.selected = ''; forgeLoadoutKeep(); }
  const E = PantheonLoadout, idx = buildForgeIndex(), lo = forgeLoadout.lo;
  forgeLoadout.seenWeapon = forge.weaponId || null;
  forgeLoadout.seenFrame = (typeof frameForge !== 'undefined' && frameForge.frameId) || null;
  // Warframe names come with the wiki tables: asked for once, the screen drawn again when they are here.
  if ((typeof wiki === 'undefined' || !wiki) && !forgeLoadout.wikiAsked) { forgeLoadout.wikiAsked = true; loadWiki().then(forgeLoadoutRedraw).catch(() => {}); }
  const title = lo.source === 'preset' ? lo.name : lo.source === 'last' ? 'Last used equipment' : lo.source === 'own' ? (lo.name ? lo.name + ', changed' : 'Your own choice') : 'None selected';
  const top = el('div', { class: 'row-actions lo-top' },
    el('button', { class: 'btn btn-secondary lo-top-button', type: 'button', 'aria-expanded': String(forgeLoadout.listOpen), onclick: () => { forgeLoadout.listOpen = !forgeLoadout.listOpen; forgeLoadoutRedraw(); } },
      el('span', { class: 'dim' }, 'Loadout: '), el('b', { class: 'no-names' }, title), ' ▾'),
    el('button', { class: 'btn btn-secondary', type: 'button', 'data-last': '1', onclick: forgeLoadoutLast }, 'Display last used equipment'),
    typeof clearSelection === 'function' ? clearSelection('heph-loadout') : null);
  const parts = [top];
  if (forgeLoadout.listOpen) parts.push(forgeLoadoutListPicker());
  const saveRow = forgeLoadoutSaveRow();
  if (saveRow) parts.push(saveRow);
  if (forgeLoadout.message) parts.push(el('p', { class: 'lo-message', role: 'status' }, forgeLoadout.message));
  if (lo.source === 'last') {
    const some = Object.values(lo.slots).some(s => s && s.older);
    parts.push(el('p', { class: 'dim' }, 'From your mission of ' + forgeLoadoutDay(lo.at) + (lo.name ? ', which matches your in-game loadout “' + lo.name + '”' : '') + '.'
      + (some ? ' A slot that mission did not use shows what it last held, with the date.' : '') + ' Only missions played on this PC are known.'));
  }
  // (s57) The Operator and Amp: one set for the whole account in the game, so a tab of the page's own beside the four.
  const TABS = E.TABS.concat([{ id: 'operator', name: 'Operator and Amp (the same in every loadout)', short: 'Operator', groups: [] }]);
  const tab = TABS.find(t => t.id === forgeLoadout.tab) || TABS[0];
  const tabBar = el('div', { class: 'lo-tabs', role: 'group', 'aria-label': 'Loadout tabs' }, ...TABS.map(t => el('button', { class: 'lo-tab', type: 'button', 'aria-pressed': String(t.id === tab.id),
    // (bug hunt 4) The name starts with the words shown ("Vehicles"), so a voice command that says them finds it.
    'aria-label': t.name.toLowerCase().startsWith(t.short.toLowerCase()) ? t.name : t.short + ': ' + t.name,
    onclick: () => { Object.assign(forgeLoadout, { tab: t.id, selected: '', picker: '' }); forgeLoadoutRedraw(); } }, t.short)));
  const slots = [];
  for (const g of tab.groups) {
    if (g.name) slots.push(el('h3', { class: 'lo-group' }, g.name));
    // (the owner, 2026-11-27) The second brother of a Warframe of two stands right under the first, not with the exalted items.
    const bro = tab.id === 'main' ? forgeLoadoutBrother() : null;
    for (const slot of g.slots) {
      // A slot that comes with something else (an exalted item) is there only when filled; the Parazon always is.
      if (E.GIVEN.includes(slot) && slot !== 'parazon' && !lo.slots[slot]) continue;
      if (bro && slot === bro.slot) continue;
      // A beast's claws: only beside a beast (the game leaves the last beast's claws on the loadout).
      if (slot === 'companionClaws' && ((forgeLoadoutThing('companion') || {}).own || {}).source !== 'KubrowPets' && !(lo.slots.companionClaws && lo.slots.companionClaws.build)) continue;
      slots.push(forgeLoadoutSlotCard(slot));
      if (bro && slot === 'frame') slots.push(forgeLoadoutBrotherCard(bro));
    }
  }
  if (tab.id === 'operator') slots.push(...forgeLoadoutOperator());
  else if (tab.id !== 'main') slots.push(el('p', { class: 'dim lo-tab-note' }, 'What is fitted is shown here. Pantheon works out no numbers for ' + (tab.id === 'companion' ? 'companions' : tab.id === 'archgun' ? 'an Arch-gun on land beyond its own mod screen' : 'Archwings, Necramechs and K-Drives') + ' yet.'));
  const body = el('div', { class: 'lo-grid' }, el('div', { class: 'lo-left' }, tabBar, el('div', { class: 'lo-slots' }, ...slots)), forgeLoadoutSide(idx));
  parts.push(body);
  parts.push(forgeLoadoutSummary(idx));
  // (Plan 29 step 5) The one list of what the loadout satisfies. A fault here never takes the loadout screen down.
  try { parts.push(forgeLoadoutConditions(idx)); } catch (e) { parts.push(el('p', { class: 'dim' }, 'The list of what this loadout satisfies could not be drawn (' + ((e && e.message) || e) + ').')); }
  if (typeof PantheonOverframe !== 'undefined') parts.push(forgeLoadoutOverframe(idx));
  forgeLoadout.wrap = el('section', { class: 'section lo-screen' }, ...parts);
  return forgeLoadout.wrap;
}

// ---- (s57) The loadout as an Overframe link, and one read from a link ---------------------------------------------
// Overframe's build page keeps a whole loadout in its link (PantheonOverframe.parseLoadout). Read in, each item's
// build goes on its slot as the slot's own build (PantheonLoadout keeps it), so the slot shows and opens those mods.
// Written out, a slot gives its own build, else the config the loadout uses on your copy, else the item bare.
const forgeLoadoutOf = { text: '', note: '', link: '' };
// A slot's build for the link (the saved-build shape of its kind), or null for an empty slot.
function forgeLoadoutSlotBuild(slot) {
  const thing = forgeLoadoutThing(slot);
  if (!thing || !thing.type) return null;
  if (thing.s.build) return thing.s.build;
  const cfg = forgeLoadoutCfgOf(thing) || { mods: [], arcanes: [] };
  const ref = s => (s && s.type && !s.riven ? { id: s.type, rank: Number(s.rank) || 0 } : null), mods = (cfg.mods || []).map(ref);
  const S = PantheonOverframe.SLOTS.find(x => x.slot === slot);
  if (!S) return null;
  // (s57) Your copy's slot polarities (its Forma from the account, and the item's own polarities under the mods they
  // fit), as the mod screens show them.
  const idx = buildForgeIndex(), own = thing.own, C = PantheonCapacity, shown = p => (p && p !== 'AP_UNIVERSAL' ? p : '');
  const modPols = (cfg.mods || []).slice(0, 8).map(s => { if (!s) return null; const m = idx.modById.get(s.type); return (m && m.polarity) || ''; });
  if (S.kind === 'F') {
    const sp = own && typeof frameSlotPolarities === 'function' ? frameSlotPolarities(thing.type, own, modPols) : null;
    return { frame: thing.type, mods, aura: ref(cfg.aura), exilus: ref(cfg.exilus), arcanes: (cfg.arcanes || []).slice(0, 2).map(ref), helminth: cfg.helminth && cfg.helminth.ability ? { ability: cfg.helminth.ability, slot: cfg.helminth.slot || 1 } : undefined,
      polarities: sp ? { mods: sp.mods.slice(0, 8), aura: sp.aura || '', exilus: sp.exilus || '' } : undefined };
  }
  if (S.kind === 'C' || S.kind === 'V') {
    // A Hound or MOA is the head part it was built with: Overframe names it so, as Pantheon's companion screen does.
    // (The account keeps a modular companion's parts by name and its head part's path as its picture.)
    const head = own && /PetPartHead|MoaPetHead/.test(String(own.picture || '')) ? { type: own.picture } : null;
    // Its Forma: the account's slot numbers are Overframe's, the mods in reverse (Pantheon's slot k is n - 1 - k).
    const n = S.kind === 'C' ? 10 : slot === 'necramech' ? 12 : 8, pm = new Array(n).fill('');
    for (const e of (own && own.polarity) || []) if (Number.isInteger(e.Slot) && e.Slot < n) pm[n - 1 - e.Slot] = shown(e.Value);
    return { kind: S.kind === 'C' ? 'companion' : 'vehicle', item: head ? head.type : thing.type, mods: mods.concat((cfg.extra || []).map(ref)), polarities: { mods: pm } };
  }
  const w = thing.weapon, b = { weapon: thing.type, mods, exilus: ref(cfg.exilus), stance: ref(cfg.stance), arcane: ref((cfg.arcanes || [])[0]) };
  if (w && own) {
    const sp = C.slotPolarities(own.polarity || [], own.source), ownSlots = typeof forgeOwnSlots === 'function' ? forgeOwnSlots(w) : {};
    const placed = C.placeOwn(sp.mods, ownSlots.mods || [], modPols).mods.map(shown);
    b.polarities = { mods: placed, exilus: sp.exilus !== null ? shown(sp.exilus) : (ownSlots.exilus || ''), stance: sp.stance !== null ? shown(sp.stance) : (ownSlots.stance || '') };
    if (own.valence && own.valence.element) b.valence = { element: own.valence.element, percent: Number(own.valence.percent) || 0 };
    // Its riven, from your account: the riven type in its slot and the riven's stats with their exact rolls.
    const ri = (cfg.mods || []).findIndex(s => s && s.riven), owned = ri >= 0 && account && account.rivens ? account.rivens.find(x => x.id === cfg.mods[ri].riven) : null, rt = owned && typeof forgeRivenType === 'function' ? forgeRivenType(idx, w) : null;
    if (owned && rt) {
      b.mods = b.mods.slice(); b.mods[ri] = { id: rt.uniqueName, rank: 0 };
      b.riven = { rank: owned.rank == null ? 8 : owned.rank, polarity: owned.polarity || '', mr: owned.mr, rerolls: owned.rerolls, stats: PantheonRiven.decode(owned, rt.upgradeEntries, owned.rank == null ? 8 : owned.rank) };
    }
    // Its Incarnon evolutions as you chose them in the game.
    const perks = typeof forgeOwnPerks === 'function' ? forgeOwnPerks(w, own) : null;
    if (perks) { b.perks = perks; b.use = { evo: true, frame: null, shards: null }; }
  }
  return b;
}
function forgeLoadoutOverframe(idx) {
  const O = PantheonOverframe, tbl = forgeOverframeTable(forgeLoadoutRedraw), box = el('section', { class: 'section lo-overframe' }, el('h3', {}, 'Overframe'));
  if (!tbl) { box.append(el('p', { class: 'dim' }, 'Reading the list of Overframe\'s items…')); return box; }
  const lo = forgeLoadout.lo, ctx = forgeOverframeCtx(idx);
  // Out.
  if (PantheonLoadout.filled(lo)) {
    const builds = {};
    for (const S of O.SLOTS) { const b = forgeLoadoutSlotBuild(S.slot); if (b) builds[S.slot] = b; }
    const frame = forgeLoadoutThing('frame'), r = O.toLoadoutLink(builds, tbl, { slug: frame ? frame.name : 'loadout', perkTiers: ctx.perkTiers, exaltedKind: ctx.exaltedKind, rivenRoll: ctx.rivenRoll });
    if (r.ok) {
      const out = el('input', { class: 'field', type: 'text', readonly: 'readonly', 'aria-label': 'This loadout as an Overframe link', 'data-overframe-loadout': String(r.items) });
      out.value = r.url;
      box.append(el('div', { class: 'row-actions' }, out, el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { out.focus(); out.select(); try { await navigator.clipboard.writeText(r.url); forgeLoadoutOf.note = 'Copied the Overframe link.'; } catch (e) { forgeLoadoutOf.note = 'The link is selected: press Ctrl+C to copy it.'; } note.textContent = forgeLoadoutOf.note; } }, 'Copy the Overframe link')),
        el('p', { class: 'dim' }, 'This loadout as one Overframe link: ' + r.items + PantheonFormat.word(r.items, ' item', ' items') + ', each with its mods, ranks and arcanes (a slot of yours with the config the loadout uses on it; slot polarities only where the loadout came from a link).'
          + (r.skipped.length ? ' Not in the link (Overframe\'s list, as Pantheon holds it, lacks them, or Overframe has no such slot): ' + r.skipped.map(s => PantheonLoadout.SLOT_LABEL[s]).join(', ') + '.' : '')
          + (r.missing.length ? ' Mods left out, as Overframe\'s list lacks them: ' + r.missing.map(m => ctx.nameOf(m) || PantheonLabels.name(m)).join(', ') + '.' : '')
          + ' Not carried: the Focus school, Parazon and Archon shards, which an Overframe link has no place for.'));
    } else box.append(el('p', { class: 'dim' }, 'No Overframe link for this loadout: ' + r.error));
  }
  // In.
  const area = el('textarea', { class: 'field forge-notes', rows: '2', placeholder: 'Paste an Overframe build link with a loadout (overframe.gg/build/new/…?bs=…&slot=…&loadout=…)', 'aria-label': 'An Overframe loadout link' });
  area.value = forgeLoadoutOf.text;
  area.addEventListener('input', () => { forgeLoadoutOf.text = area.value; });
  const read = el('button', { class: 'btn btn-main', type: 'button', 'data-overframe-loadout-read': '', onclick: () => {
    const got = O.parseLoadout(forgeLoadoutOf.text);
    if (!got.ok) { forgeLoadoutOf.note = got.error; forgeLoadoutRedraw(); return; }
    const out = PantheonLoadout.empty(), said = [], skipped = [];
    out.source = 'own'; out.name = 'From Overframe';
    for (const it of got.items) {
      // A link of one build names no slot: its slot is the one its item goes in.
      let of = it.of;
      if (!of) { const path = tbl.byId.get(it.parsed.itemId), k = path ? ctx.kindOf(path) : null; of = k === 'F' ? 'Suits' : k === 'M' ? 'Melee' : ''; if (!of && path) { const w = idx.byId.get(path); of = w && w.productCategory === 'Pistols' ? 'Pistols' : w && w.productCategory === 'SpaceGuns' ? 'HeavyWeapons' : w ? 'LongGuns' : ''; } }
      const r = of ? O.itemBuild(of, it.parsed, tbl, ctx) : { ok: false, error: 'an item Pantheon cannot place' };
      if (!r.ok) { skipped.push(r.error); continue; }
      out.slots[r.slot] = { itemId: '', type: r.item, config: null, configFrom: '', at: 0, older: false, build: PantheonLoadout.cleanBuild(r.build) };
      said.push(PantheonLoadout.SLOT_LABEL[r.slot] + ' ' + (ctx.nameOf(r.item) || PantheonLabels.name(r.item)) + ' (' + r.placed.length + PantheonFormat.word(r.placed.length, ' mod', ' mods') + (r.unknown.length ? ', ' + r.unknown.length + ' not in the list' : '') + ')');
    }
    // An exalted weapon's mods also go on the Warframe's own build, so opening the Warframe shows them (the bench's extras).
    if (out.slots.frame && out.slots.frame.build) {
      const extras = PantheonLoadout.EXALTED.map(s => out.slots[s] && out.slots[s].build).filter(Boolean).map(b => ({ item: b.weapon, mods: b.mods, exilus: b.exilus, stance: b.stance, arcane: b.arcane, polarities: b.polarities }));
      if (extras.length) out.slots.frame.build = PantheonLoadout.cleanBuild(Object.assign({}, out.slots.frame.build, { extras }));
    }
    if (!said.length) { forgeLoadoutOf.note = 'Nothing in that link could be placed' + (skipped.length ? ': ' + skipped.join(' ') : '.'); forgeLoadoutRedraw(); return; }
    forgeLoadoutOf.text = '';
    forgeLoadoutOf.note = 'Read from the link: ' + said.join('; ') + '.' + (skipped.length ? ' Left out: ' + skipped.join(' ') : '') + ' Click a slot to open its mods. Saved as a Pantheon loadout it keeps the items, not these mods: use "Save the slot builds" by the Save button to keep them.';
    forgeLoadout.linkMsg = '';
    forgeLoadoutSet(out, { tab: 'main', selected: '' });
    forgeLoadoutKeep();
  } }, 'Use this loadout');
  const note = el('p', { class: 'dim', role: 'status', 'data-overframe-loadout-note': '' }, forgeLoadoutOf.note);
  box.append(el('p', { class: 'dim' }, 'Paste a link from Overframe\'s build page to make it this loadout (it replaces what is here). The link holds every item with its mods, so nothing is asked of Overframe.'), area, el('div', { class: 'row-actions' }, read), note);
  return box;
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'heph-loadout', page: 'hephaestus', label: 'Hephaestus: the loadout',
  picked: () => { forgeLoadoutLoad(); return PantheonLoadout.filled(forgeLoadout.lo); }, clear: forgeLoadoutClear,
  pick: async () => {
    forgeLoadoutLoad();
    const w = forgeList('ExportWeapons').find(x => x.productCategory === 'LongGuns' && x.name === 'Braton') || forgeList('ExportWeapons').find(x => x.productCategory === 'LongGuns');
    forgeLoadout.lo = PantheonLoadout.put(forgeLoadout.lo, 'primary', { type: w.uniqueName });
    forgeLoadoutKeep();
    forgeOpenTab = 'loadout';
    const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus');
  }
});
