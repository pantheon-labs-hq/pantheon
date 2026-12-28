// The forge's loadout (PantheonLoadout, plan 28 step 1, session s52): a whole loadout as the game's Arsenal lays it
// out, filled from one of your in-game loadouts or from what your last missions used. Pure: the saved loadouts come
// from PantheonAccount.presets, the missions from the mission history (the EE.log ledger's records).
//
// A loadout: { source ('' | 'preset' | 'last' | 'own'), name, presetId, at (unix ms of the newest mission, for
// 'last'), slots: { <slot>: { itemId (your copy's arsenal id, '' for something you do not own), type (its game id,
// when known), config (0-based, null = not known), configFrom (the in-game loadout the config was read from),
// at (unix ms the slot was last used, for 'last'), older (true: not from the newest mission) } } }.
// The owner's decisions (2026-11-27): "last used" is filled slot by slot from the last mission that used that slot;
// a config that is not known is left for the player to pick; any slot may hold something the account does not own.
'use strict';

(function () {
  // The Arsenal's four tabs (the owner's list). `ready`: Pantheon reads and builds these slots today (step 1).
  const TABS = [
    { id: 'main', name: 'Warframe and weapons', short: 'Warframe', ready: true, groups: [{ name: '', slots: ['frame', 'primary', 'secondary', 'melee', 'focus', 'exalted', 'exalted2', 'exalted3', 'parazon'] }] },
    { id: 'companion', name: 'Companion', short: 'Companion', ready: true, groups: [{ name: '', slots: ['companion', 'companionWeapon', 'companionClaws'] }] },
    { id: 'archgun', name: 'Arch-gun on land', short: 'Arch-gun', ready: true, groups: [{ name: '', slots: ['archgun'] }] },
    { id: 'vehicles', name: 'Archwing, Necramech and K-Drive', short: 'Vehicles', ready: true, groups: [
      { name: 'Archwing', slots: ['archwing', 'archwingGun', 'archwingMelee'] },
      { name: 'Necramech', slots: ['necramech', 'necramechGun', 'necramechExalted'] },
      { name: 'K-Drive', slots: ['kdrive'] }] }
  ];
  const SLOT_LABEL = { frame: 'Warframe', primary: 'Primary', secondary: 'Secondary', melee: 'Melee', focus: 'Focus school', exalted: 'Exalted', exalted2: 'Exalted', exalted3: 'Exalted', parazon: 'Parazon',
    companion: 'Companion', companionWeapon: 'Companion weapon', companionClaws: 'Claws', archgun: 'Arch-gun', archwing: 'Archwing', archwingGun: 'Arch-gun', archwingMelee: 'Arch-melee',
    necramech: 'Necramech', necramechGun: 'Arch-gun', necramechExalted: 'Exalted weapon', kdrive: 'K-Drive' };
  // The slots that hold an item with mod configs of its own, and the inventory lists each is filled from (step 2:
  // every slot but the Focus school; the lists are those the owner's own loadouts point into, 2026-11-27).
  const ITEM_SLOTS = { frame: ['Suits'], primary: ['LongGuns'], secondary: ['Pistols'], melee: ['Melee'], exalted: ['SpecialItems'], exalted2: ['SpecialItems'], exalted3: ['SpecialItems'], parazon: ['DataKnives'],
    companion: ['Sentinels', 'KubrowPets', 'MoaPets'], companionWeapon: ['SentinelWeapons', 'SpecialItems'], companionClaws: ['SpecialItems'], archgun: ['SpaceGuns'],
    archwing: ['SpaceSuits'], archwingGun: ['SpaceGuns'], archwingMelee: ['SpaceMelee'], necramech: ['MechSuits'], necramechGun: ['SpaceGuns'], necramechExalted: ['SpecialItems'], kdrive: ['Motorcycles'] };
  // Slots that come with something else and are never chosen by themselves: shown only when filled.
  // (companionClaws: a beast's own weapon, with its Claws mods. The game keeps the last beast's claws on a loadout
  // after the companion is changed, so the page shows the slot only beside a beast.)
  const GIVEN = ['exalted', 'exalted2', 'exalted3', 'necramechExalted', 'parazon', 'companionClaws'];
  // What a loadout carries besides the Warframe and its weapons (PantheonAccount.presets' `more`), and what is the
  // same for every loadout (PantheonAccount.vehicles).
  const MORE_SLOTS = ['companion', 'companionWeapon', 'companionClaws', 'parazon', 'archwing', 'archwingGun', 'archwingMelee'];
  const VEHICLE_SLOTS = ['necramech', 'necramechGun', 'necramechExalted', 'kdrive', 'archwing', 'archwingGun', 'archwingMelee'];
  // The mission history's own slot names (seen in the owner's records, 2026-11-27: these six; SPECIAL_C by the
  // saved loadouts' third exalted item). (2026-12-19) HEAVY_GUN_SLOT too, the Arch-gun a mission was flown with: the
  // history records it (app/js/engine/play.js and refractory.js read it), and "Display last used equipment" left it out.
  const LOG_SLOT = { SUIT_SLOT: 'frame', LONG_GUN_SLOT: 'primary', PISTOL_SLOT: 'secondary', MELEE_SLOT: 'melee', HEAVY_GUN_SLOT: 'archgun', SPECIAL_A_SLOT: 'exalted', SPECIAL_B_SLOT: 'exalted2', SPECIAL_C_SLOT: 'exalted3' };
  const EXALTED = ['exalted', 'exalted2', 'exalted3'];
  const ALL_SLOTS = [].concat.apply([], TABS.map(function (t) { return [].concat.apply([], t.groups.map(function (g) { return g.slots; })); }));

  function low(x) { return String(x || '').toLowerCase(); }
  function empty() { return { source: '', name: '', presetId: '', at: 0, focus: '', slots: {} }; }
  function slotOf(itemId, config, from, more) { return Object.assign({ itemId: low(itemId), type: '', config: Number.isInteger(config) ? config : null, configFrom: Number.isInteger(config) ? from : '', at: 0, older: false }, more || {}); }
  // The rest of a loadout, from the in-game loadout it is (or matches): companion, its weapon, the Parazon, the
  // Archwing set, the Focus school; then what every loadout shares (the Necramech set, the K-Drive, and the Archwing
  // set that is on when the loadout has none of its own). `more`: marks put on each slot filled here.
  function addRest(out, preset, vehicles, more) {
    const pm = (preset && preset.more) || {}, pi = pm.items || {}, pc = pm.configs || {};
    for (const slot of MORE_SLOTS) if (pi[slot] && !out.slots[slot]) out.slots[slot] = slotOf(pi[slot], pc[slot], String((preset && preset.name) || ''), more);
    if (preset && preset.focus) out.focus = String(preset.focus);
    const vi = (vehicles && vehicles.items) || {}, vc = (vehicles && vehicles.configs) || {};
    for (const slot of VEHICLE_SLOTS) if (vi[slot] && !out.slots[slot]) out.slots[slot] = slotOf(vi[slot], vc[slot], '', Object.assign({ shared: true }, more || {}));
  }
  function filled(lo) { return !!lo && Object.keys(lo.slots || {}).some(function (k) { return !!lo.slots[k]; }); }
  function tabOf(slot) { const t = TABS.find(function (x) { return x.groups.some(function (g) { return g.slots.indexOf(slot) >= 0; }); }); return t ? t.id : 'main'; }

  // One of your in-game loadouts (PantheonAccount.presets' shape) -> a loadout.
  function fromPreset(preset, vehicles) {
    const out = empty();
    if (!preset) return out;
    out.source = 'preset'; out.name = String(preset.name || ''); out.presetId = String(preset.id || '');
    const items = preset.items || {}, configs = preset.configs || {};
    for (const slot of Object.keys(ITEM_SLOTS)) {
      if (!items[slot]) continue;
      out.slots[slot] = slotOf(items[slot], configs[slot], out.name);
    }
    addRest(out, preset, vehicles, null);
    return out;
  }

  // Which config of an item a slot uses, read from the in-game loadouts that hold the same item in the same slot:
  // the loadout `best` first (the one that matches most of the loadout), then the one you have on, then the game's
  // order. { config, from } or null when no loadout says.
  function configFor(presets, slot, itemId, best) {
    const want = low(itemId);
    const hits = (presets || []).filter(function (p) { return p && p.items && low(p.items[slot]) === want && p.configs && Number.isInteger(p.configs[slot]); });
    if (!hits.length) return null;
    const hit = (best && hits.find(function (p) { return p.id === best.id; })) || hits.find(function (p) { return p.active; }) || hits[0];
    return { config: hit.configs[slot], from: String(hit.name || '') };
  }
  // In-game loadouts, the one you have on first.
  function onFirst(presets) { const all = (presets || []).filter(function (p) { return p && p.items; }); return all.filter(function (p) { return p.active; }).concat(all.filter(function (p) { return !p.active; })); }
  // Your own copy's config to open when nothing says which: the one an in-game loadout has it on (own: an arsenal entry,
  // { id, builds: [{ config }] }), else its first with mods; null when it has none.
  function usedConfig(presets, own) {
    const builds = (own && Array.isArray(own.builds) ? own.builds : []).filter(Boolean), want = low(own && own.id);
    for (const p of want ? onFirst(presets) : []) for (const part of [p, p.more]) {
      const slot = part && part.items ? Object.keys(part.items).find(function (s) { return low(part.items[s]) === want; }) : null;
      const hit = slot ? builds.find(function (b) { return b.config === (part.configs || {})[slot]; }) : null;
      if (hit) return hit;
    }
    return builds[0] || null;
  }
  // Which config an exalted item (or a companion that is part of a Warframe) is on in your in-game loadouts with this
  // Warframe on this config (frameConfig null: any): { config, name (the loadout's) }, or null when none says.
  function carriedConfig(presets, frameId, frameConfig, itemId) {
    if (!low(frameId) || !low(itemId)) return null;
    for (const p of onFirst(presets)) {
      if (low(p.items.frame) !== low(frameId) || (frameConfig != null && (p.configs || {}).frame !== frameConfig)) continue;
      const slot = EXALTED.find(function (s) { return low(p.items[s]) === low(itemId); }), n = slot ? (p.configs || {})[slot] : null;
      if (Number.isInteger(n)) return { config: n, name: String(p.name || '') };
    }
    return null;
  }
  // (2026-12-28, the owner: "loadouts don't include the Warframe's exalted items") The loadout with what its Warframe
  // brings: its exalted weapons, its companion and that one's weapon, its other body. An in-game loadout names them
  // itself, but a Warframe picked by hand, a loadout from a friend or a link, or a last mission may not.
  // things: [{ id (game id), own (your copy, or null), build (the saved-build shape it came with, or null) }] in order;
  // typeOf(slot record) -> the game id in a slot, '' when it cannot be told. What a loadout names itself is never
  // changed. A slot filled here is marked `comes` and worked out afresh each time, until its config is chosen by hand.
  // Its config: the one an in-game loadout with this Warframe config has it on, else the one with the Warframe's letter,
  // else the first with mods. Gives back `lo` itself when nothing changes.
  function withCarried(lo, things, presets, typeOf) {
    if (!lo || !lo.slots || !lo.slots.frame) return lo;
    const frame = lo.slots.frame, slots = Object.assign({}, lo.slots);
    for (const s of EXALTED) if (slots[s] && slots[s].comes) delete slots[s];
    const held = EXALTED.filter(function (s) { return slots[s]; }).map(function (s) { return typeOf(slots[s]); });
    const missing = (things || []).filter(function (x) { return x && x.id && held.indexOf(x.id) < 0; });
    // (An item that cannot be told may be one of the missing ones: it keeps its place, and one fewer is added.)
    missing.length = Math.max(0, missing.length - held.filter(function (t) { return !t; }).length);
    for (const x of missing) {
      const slot = EXALTED.find(function (s) { return !slots[s]; });
      if (!slot) break;
      const s = { itemId: '', type: String(x.id), config: null, configFrom: '', at: 0, older: false, comes: true };
      if (x.build) s.build = x.build;
      else if (x.own && x.own.id && frame.itemId) {
        const builds = (Array.isArray(x.own.builds) ? x.own.builds : []).filter(Boolean), said = carriedConfig(presets, frame.itemId, frame.config, x.own.id);
        const cfg = said ? null : builds.find(function (b) { return b.config === frame.config; }) || builds[0];
        s.itemId = low(x.own.id);
        if (said) { s.config = said.config; s.configFrom = said.name; } else if (cfg) s.config = cfg.config;
      }
      slots[slot] = s;
    }
    const same = EXALTED.every(function (s) { return JSON.stringify(slots[s] || null) === JSON.stringify(lo.slots[s] || null); });
    return same ? lo : Object.assign({}, lo, { slots: slots });
  }
  // The in-game loadout that holds most of these slots' items (the same Warframe counts double); null when none
  // holds any.
  function bestPreset(presets, slots) {
    let best = null, top = 0;
    for (const p of presets || []) {
      if (!p || !p.items) continue;
      let n = 0;
      for (const slot of Object.keys(slots)) if (slots[slot] && low(p.items[slot]) === slots[slot].itemId) n += slot === 'frame' ? 2 : 1;
      if (n > top || (n === top && n > 0 && p.active && !(best && best.active))) { best = p; top = n; }
    }
    return top > 0 ? best : null;
  }

  // What your last missions used. missions: the mission history, any order ([{ endedAt, startedAt, used: [{ slot,
  // itemId }] }]); presets: your in-game loadouts (for the configs). Each slot comes from the newest mission that
  // used it; the exalted slots only from a mission flown with the same Warframe (they belong to it).
  // The mission history records the Warframe, the three weapons, the Arch-gun and the exalted items (2026-12-19: the
  // Arch-gun too). The rest (companion, Parazon, Archwing set, Focus school, and the Arch-gun when no mission had one)
  // is taken from the in-game loadout with the same Warframe that holds most of the same gear, and marked `assumed`.
  function lastUsed(missions, presets, vehicles) {
    const out = empty();
    const when = function (m) { return Number(m && (m.endedAt || m.startedAt)) || 0; };
    const list = (missions || []).filter(function (m) { return m && Array.isArray(m.used) && m.used.some(function (u) { return u && LOG_SLOT[u.slot] && /^[0-9a-f]{24}$/.test(low(u.itemId)); }); })
      .slice().sort(function (a, b) { return when(b) - when(a); });
    if (!list.length) return out;
    out.source = 'last'; out.at = when(list[0]);
    const idOf = function (m, slot) { const u = m.used.find(function (x) { return x && LOG_SLOT[x.slot] === slot && /^[0-9a-f]{24}$/.test(low(x.itemId)); }); return u ? low(u.itemId) : ''; };
    for (const slot of Object.keys(LOG_SLOT).map(function (k) { return LOG_SLOT[k]; })) {
      const frameId = out.slots.frame ? out.slots.frame.itemId : '';
      const m = list.find(function (x) { return idOf(x, slot) && (EXALTED.indexOf(slot) < 0 || (frameId && idOf(x, 'frame') === frameId)); });
      if (!m) continue;
      out.slots[slot] = { itemId: idOf(m, slot), type: '', config: null, configFrom: '', at: when(m), older: when(m) < out.at };
    }
    const best = bestPreset(presets, out.slots);
    for (const slot of Object.keys(out.slots)) {
      const c = configFor(presets, slot, out.slots[slot].itemId, best);
      if (c) { out.slots[slot].config = c.config; out.slots[slot].configFrom = c.from; }
    }
    out.name = best && Object.keys(out.slots).every(function (s) { return low(best.items[s]) === out.slots[s].itemId; }) ? String(best.name || '') : '';
    const same = best && out.slots.frame && low(best.items.frame) === out.slots.frame.itemId ? best : null;
    if (same && same.items.archgun && !out.slots.archgun) out.slots.archgun = slotOf(same.items.archgun, (same.configs || {}).archgun, String(same.name || ''), { assumed: true });
    out.restFrom = same ? String(same.name || '') : '';
    addRest(out, same, vehicles, { assumed: true });
    return out;
  }

  // Puts one thing in a slot by hand (the picker): your own copy (itemId) or anything in the game (type alone).
  function put(lo, slot, thing) {
    const out = { source: lo && lo.source ? lo.source : 'own', name: lo ? lo.name : '', presetId: lo ? lo.presetId : '', at: lo ? lo.at : 0, focus: (lo && lo.focus) || '', restFrom: (lo && lo.restFrom) || '', slots: Object.assign({}, lo ? lo.slots : {}) };
    if (ALL_SLOTS.indexOf(slot) < 0) return out;
    if (!thing || (!thing.itemId && !thing.type)) delete out.slots[slot];
    else out.slots[slot] = { itemId: low(thing.itemId), type: String(thing.type || ''), config: Number.isInteger(thing.config) ? thing.config : null, configFrom: '', at: 0, older: false };
    // A loadout changed by hand is no longer the in-game one it started as.
    if (out.source === 'preset' || out.source === 'last') { out.source = 'own'; out.presetId = ''; }
    // Another Warframe does not carry the first one's exalted items.
    if (slot === 'frame') for (const x of EXALTED) delete out.slots[x];
    if (slot === 'necramech') delete out.slots.necramechExalted;
    if (slot === 'companion') delete out.slots.companionClaws;
    return out;
  }

  // (s57) A slot may carry its own build (a loadout read from an Overframe link): the saved-build shape of its kind.
  // (normalise step 6, 2026-12-19) The shape is the one build schema (app/data/build-schema.json), cleaned by
  // engine/build-schema.js, which every edge that brings a build in uses; cleanBuild is that function.
  const cleanBuild = b => PantheonBuildSchema.clean(b);
  // A build as the config shape the account gives an item's configs (PantheonAccount: mods by game path), so the
  // loadout screen lists, counts and opens it as it does one of yours.
  function configOf(b) {
    const c = cleanBuild(b);
    if (!c) return null;
    const t = r => (r ? { type: r.id, rank: r.rank, riven: null } : null);
    const mods = (c.mods || []).map(t);
    return { config: null, name: 'from the link', fromLink: true, mods: mods.slice(0, 8), extra: mods.slice(8).filter(Boolean), exilus: t(c.exilus), stance: t(c.stance), aura: t(c.aura),
      arcanes: (c.arcanes || [c.arcane]).filter(Boolean).map(t), helminth: c.helminth || null, missing: 0 };
  }
  // What is kept in the browser between visits, and read back checked (ids and game paths only).
  function toSaved(lo, view) {
    const slots = {};
    for (const slot of ALL_SLOTS) {
      const s = lo && lo.slots && lo.slots[slot];
      if (s) { slots[slot] = { itemId: s.itemId || '', type: s.type || '', config: Number.isInteger(s.config) ? s.config : null, configFrom: s.configFrom || '', at: Number(s.at) || 0, older: !!s.older, assumed: !!s.assumed, shared: !!s.shared };
        if (s.comes) slots[slot].comes = true;
        const kb = s.build ? cleanBuild(s.build) : null; if (kb) slots[slot].build = kb; }
    }
    return { v: 1, source: (lo && lo.source) || '', name: (lo && lo.name) || '', presetId: (lo && lo.presetId) || '', at: (lo && Number(lo.at)) || 0, slots: slots,
      focus: (lo && lo.focus) || '', restFrom: (lo && lo.restFrom) || '',
      tab: (view && view.tab) || 'main', selected: (view && view.selected) || '' };
  }
  function fromSaved(raw) {
    const out = { loadout: empty(), tab: 'main', selected: '' };
    if (!raw || typeof raw !== 'object' || raw.v !== 1) return out;
    const lo = out.loadout;
    lo.source = ['preset', 'last', 'own'].indexOf(raw.source) >= 0 ? raw.source : '';
    lo.name = typeof raw.name === 'string' ? raw.name.slice(0, 80) : '';
    lo.presetId = /^[0-9a-f]{24}$/.test(low(raw.presetId)) ? low(raw.presetId) : '';
    lo.at = Number(raw.at) > 0 ? Number(raw.at) : 0;
    const slots = raw.slots && typeof raw.slots === 'object' ? raw.slots : {};
    for (const slot of ALL_SLOTS) {
      const s = slots[slot];
      if (!s || typeof s !== 'object') continue;
      const itemId = /^[0-9a-f]{24}$/.test(low(s.itemId)) ? low(s.itemId) : '', type = typeof s.type === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(s.type) ? s.type : '';
      if (!itemId && !type) continue;
      lo.slots[slot] = { itemId: itemId, type: type, config: Number.isInteger(s.config) && s.config >= 0 && s.config < 12 ? s.config : null,
        configFrom: typeof s.configFrom === 'string' ? s.configFrom.slice(0, 80) : '', at: Number(s.at) > 0 ? Number(s.at) : 0, older: !!s.older, assumed: !!s.assumed, shared: !!s.shared };
      if (s.comes === true && EXALTED.indexOf(slot) >= 0) lo.slots[slot].comes = true;
      const kb = s.build ? cleanBuild(s.build) : null; if (kb) lo.slots[slot].build = kb;
    }
    lo.focus = ['Madurai', 'Vazarin', 'Naramon', 'Zenurik', 'Unairu'].indexOf(raw.focus) >= 0 ? raw.focus : '';
    lo.restFrom = typeof raw.restFrom === 'string' ? raw.restFrom.slice(0, 80) : '';
    if (!filled(lo)) { lo.source = ''; lo.name = ''; lo.presetId = ''; lo.at = 0; lo.focus = ''; lo.restFrom = ''; }
    out.tab = TABS.some(function (t) { return t.id === raw.tab; }) ? raw.tab : 'main';
    out.selected = ALL_SLOTS.indexOf(raw.selected) >= 0 ? raw.selected : '';
    return out;
  }

  // ---- Step 3: what the rest of a loadout gives one weapon -----------------------------------------------------
  // The gear whose set mods count together in the game: the Warframe, its weapons and exalted items, the companion
  // and the companion's weapon.
  const SET_SLOTS = ['frame', 'primary', 'secondary', 'melee', 'exalted', 'exalted2', 'exalted3', 'companion', 'companionWeapon'];
  // gear: [{ slot, name, sets: [the set id of each set mod fitted, one entry a mod] }]; own: the slot being worked
  // out (its own pieces are counted by the weapon maths itself), or null for the whole loadout.
  // Returns { pieces: { <set id>: n }, from: { <set id>: [{ slot, name, n }] } }: the pieces on the other gear.
  // (2026-12-28) An exalted weapon and the regular weapons never count for each other: since Update 38.5 set bonuses go by
  // the active weapon ("three Set Mods on your Warframe, three on your Melee weapon, and none on your Exalted Melee": only
  // the Warframe's three; https://wiki.warframe.com/w/Exalted_Weapons, read 2026-12-28). An exalted weapon gets the
  // Warframe's and the companion's.
  function setPieces(gear, own) {
    const pieces = {}, from = {}, exalted = EXALTED.indexOf(own) >= 0;
    const apart = slot => !!own && (exalted ? slot !== 'frame' && slot !== 'companion' : own !== 'frame' && EXALTED.indexOf(slot) >= 0);
    for (const g of gear || []) {
      if (!g || g.slot === own || SET_SLOTS.indexOf(g.slot) < 0 || apart(g.slot)) continue;
      const mine = {};
      for (const s of g.sets || []) if (s) mine[s] = (mine[s] || 0) + 1;
      for (const s of Object.keys(mine)) { pieces[s] = (pieces[s] || 0) + mine[s]; (from[s] = from[s] || []).push({ slot: g.slot, name: String(g.name || ''), n: mine[s] }); }
    }
    return { pieces: pieces, from: from };
  }
  // The buffs a Warframe's abilities give its weapons (s52, the owner: "worked out one ability at a time"; wave E
  // round 1, 2026-12-18: every ability that buffs weapons, as asked: "Cue up all the items you listed and do them in
  // the most appropriate sequence").
  // Each ability's numbers are read from the wiki snapshot (app/data/wiki/abilities.json, its rows by label) at rank 4
  // and raised by Ability Strength when the row scales with it; the Helminth's own numbers when it is subsumed. How the
  // game applies each one is from its WARFRAME Wiki page (https://wiki.warframe.com/w/<Ability>, read 2026-12-18;
  // what each page says is in the notes folder, developer/ability-buffs.md). The ways (how):
  //   faction:  a bonus like a Bane mod: it multiplies the hit, and damage over time a second time (Roar: "the bonus
  //             is used twice in the calculation of status damage").
  //   base:     beside the base damage mods, like Serration (Vex Armor, Amp, Symphony of Mercy, Shooting Gallery,
  //             Metamorphosis, Metronome's Forte: "stacks additively with base damage mods").
  //   final:    a multiplier of its own on the whole hit (Eclipse: "multiplicative with almost all other flat damage
  //             buffs"; Parasitic Link: "multiplicative to other damage bonus sources").
  //   instance: a second hit of one type, a share of the whole hit (Xata's Whisper: "a separate damage instance";
  //             Toxic Lash, Silken Stride, Resupply, Demonium's runes).
  //   element:  one type as a share of the base damage, like an elemental mod, kept apart from the weapon's own
  //             elements (Nourish: "additive with existing elemental and IPS mods"; Electric Shield: "applied to the
  //             weapon's base damage"; Ripper's Wail: "additive with mods", makes no Gas or Blast).
  //   vulnerable: the enemies it touches take more damage from everything: a multiplier on hits against them.
  //   headshot / weakPoint: more damage on headshots (Prowl, "stacks additively with other headshot bonuses") or on
  //             weak points (Seek), worked out on the share of hits that land there.
  //   critFlat: critical chance added after the mods (Wrathful Advance, Covenant: "a flat value applied after mods";
  //             Overdrive: final critical chance on the enemies it hits).
  //   critMod:  critical chance beside the mods (Cathode Grace: "additive to the bonus from mods such as Point Strike").
  //   critDmgMod: critical damage beside the mods (Grave Spirit: "stacks additively with critical damage mods").
  //   critDmgFinal: critical damage multiplying every other source (Electric Shield).
  //   critMultFlat: points added to the critical multiplier after the mods (Shroud of Dynar's "flat" bonus).
  //   speed / multishot / statusFlat / reload: fire rate and attack speed, multishot, flat status chance and reload
  //             speed beside the mods of that kind.
  // An effect's points: the moments a build can choose between where an ability has a low and a high value (Amp's
  // quiet and loud fight, Grave Spirit on a Doomed enemy, Redline's battery); the first is taken until another is
  // picked. assumed: the page does not say how it adds, so Pantheon's way is a guess (said beside it).
  // only: 'melee' or 'gun'. enemy: it works on the enemies it touches, not on your weapon.
  const WIKI = 'https://wiki.warframe.com/w/';
  const firstRow = (field, unit) => rows => rows.find(r => r.scalesWith === field && r.unit === unit && !r.label);
  const BUFF_RULES = {
    'Roar': [{ kind: 'damage', how: 'faction', row: firstRow('strength', '%'), hrow: /^damage bonus$/ }],
    'Eclipse': [{ kind: 'damage', how: 'final', row: /weapon and melee damage bonus/, hrow: /^damage bonus$/ }],
    'Vex Armor': [{ kind: 'damage', how: 'base', row: /Fury max damage bonus/, points: [{ id: 'max', label: 'Fury at its most' }, { id: 'half', label: 'Fury half built up', x: 0.5 }] }],
    'Amp': [{ kind: 'damage', how: 'base', row: /max damage buff/, points: [{ id: 'max', label: 'a loud fight (its most)' }, { id: 'min', label: 'a quiet one (its least)', row: /min damage buff/ }] }],
    "Xata's Whisper": [{ kind: 'damage', how: 'instance', type: 'Void', row: /Void damage bonus/ }],
    // (The page: the extra hit is doubled for melee strikes, 30% guns and 60% melee at rank 4.)
    'Toxic Lash': [{ kind: 'damage', how: 'instance', type: 'Toxin', sure: true, row: /added gun damage/, melee: /added melee damage/ }],
    'Nourish': [{ kind: 'damage', how: 'element', type: 'Viral', row: /Viral damage buff/, hrow: /Viral weapon bonus/ }],
    'Wrathful Advance': [{ kind: 'critChance', how: 'critFlat', only: 'melee', row: /melee final critical chance/, hrow: /melee critical chance bonus/ }],
    // (Covenant: 5% to begin with, 1.5% for every 100 damage it soaked up, to 50% on the body; weak points count it
    // four times, to 200%, which is said and not worked out.)
    'Covenant': [{ kind: 'critChance', how: 'critFlat', row: /^base critical chance/, points: [{ id: 'cap', label: 'after it soaks enough damage (its 50% cap)', row: /bodyshot critical chance cap/ }, { id: 'none', label: 'with nothing soaked up' }] }],
    'Overdrive': [{ kind: 'critChance', how: 'critFlat', enemy: true, row: /^Critical Chance$/, points: [{ id: 'plain', label: 'cast off the beat' }, { id: 'beat', label: 'cast on the Backbeat (doubled)', x: 2 }] }],
    'Cathode Grace': [{ kind: 'critChance', how: 'critMod', row: /weapon crit chance/ }],
    'Grave Spirit': [{ kind: 'critDamage', how: 'critDmgMod', row: /^critical damage bonus/, points: [{ id: 'plain', label: 'on any enemy' }, { id: 'doom', label: 'on a Doomed enemy', row: /Doom critical damage bonus/ }] }],
    // (Electric Shield's numbers do not change with Ability Strength; shots fired through it only.)
    'Electric Shield': [{ key: 'elec', kind: 'damage', how: 'element', type: 'Electricity', only: 'gun', row: /Electricity Damage/ }, { key: 'crit', kind: 'critDamage', how: 'critDmgFinal', only: 'gun', row: /^Critical Damage$/ }],
    'Symphony of Mercy': [{ kind: 'damage', how: 'base', row: /Deathbringer weapon damage bonus/, words: 'while Deathbringer is the song playing' }],
    'Shooting Gallery': [{ kind: 'damage', how: 'base', row: /^damage bonus$/, words: 'on the one ally who has it at the time; it moves round the squad' }],
    'Parasitic Link': [{ kind: 'damage', how: 'final', row: /^damage bonus$/, words: 'for Nidus and the ally linked to him' }],
    'Metamorphosis': [{ kind: 'damage', how: 'base', only: 'gun', row: /^damage bonus$/, points: [{ id: 'avg', label: 'on average (it fades to nothing over its time)', x: 0.5 }, { id: 'peak', label: 'just cast' }], words: 'Day form' }],
    'Metronome': [{ key: 'forte', kind: 'damage', how: 'base', only: 'melee', row: /melee damage bonus/, points: [{ id: 'full', label: 'in time with the beat' }, { id: 'half', label: 'half in time', x: 0.5 }], words: 'Forte' },
      { key: 'opera', kind: 'multishot', how: 'multishot', only: 'gun', row: /multishot bonus/, points: [{ id: 'full', label: 'in time with the beat' }, { id: 'half', label: 'half in time', x: 0.5 }], words: 'Opera' }],
    // (Hall of Mirrors: the holograms fire too, 40% of your gun's damage each from two of them, 20% of your melee from
    // four; their critical and status chances are lower, which is not counted.)
    'Hall of Mirrors': [{ kind: 'damage', how: 'final', row: /ranged weapon damage/, melee: /melee weapon damage/, times: true, assumed: true, words: 'the holograms\' hits on the same enemies, their lower critical and status chances not counted' }],
    "Ripper's Wail": [{ kind: 'damage', how: 'element', type: 'Heat', row: /^Heat Damage$/, points: [{ id: 'cast', label: 'just cast' }, { id: 'cap', label: 'built up on the Backbeat to its cap', row: /Heat Damage Cap/ }] }],
    'Silken Stride': [{ kind: 'damage', how: 'instance', type: 'Toxin', only: 'gun', row: /^Toxin Weapon Damage/, points: [{ id: 'plain', label: 'on the ground' }, { id: 'wall', label: 'latched to a wall', row: /Wall Latch Toxin Weapon Damage/ }] }],
    // (Resupply: the extra hit is the element of the pack you took; twice as much on a sniper rifle. Which elements the
    // packs offer is from the page's words, to be checked in the game.)
    'Resupply': [{ kind: 'damage', how: 'instance', only: 'gun', row: /^weapon damage bonus/, points: PantheonDamage.PRIMARY.map(t => ({ id: t.toLowerCase(), label: t + ' pack', type: t }))
      .concat(PantheonDamage.PRIMARY.map(t => ({ id: 'sniper' + t, label: t + ' pack on a sniper rifle', type: t, row: /sniper damage bonus/ }))) }],
    'Plunder': [{ kind: 'damage', how: 'element', type: 'Corrosive', assumed: true, row: /^Corrosive bonus damage per enemy$/, cap: /Corrosive bonus damage cap/, points: [{ id: 'five', label: 'five enemies in view', x: 5 }, { id: 'cap', label: 'at its cap', row: /Corrosive bonus damage cap/ }] }],
    // (Absorb: the page's worked example takes the square root, (0.025% x Strength x damage absorbed) ^ 0.5, which its
    // 400% cap at 64,000 damage agrees with; its formula line leaves the root out. Pantheon follows the example.)
    'Absorb': [{ kind: 'damage', how: 'base', assumed: true, row: /damage converted to weapon damage bonus/, cap: /weapon damage bonus cap/, points: [
      { id: 'd10', label: '10,000 damage soaked up', soak: 10000 }, { id: 'd20', label: '20,000 damage soaked up', soak: 20000 }, { id: 'cap', label: 'at its 400% cap', row: /weapon damage bonus cap/ }] }],
    'Demonium': [{ key: 'vuln', kind: 'damage', how: 'vulnerable', enemy: true, assumed: true, row: /^Damage Vulnerability$/ }, { key: 'rate', kind: 'fireRate', how: 'speed', only: 'gun', row: /Vythelas Rune Fire Rate/, words: 'one Vythelas rune picked up' }, { key: 'heat', kind: 'damage', how: 'instance', type: 'Heat', row: /Vythelas Rune Bonus Heat Damage/, words: 'one Vythelas rune picked up' }],
    'Reservoirs': [{ key: 'gun', kind: 'fireRate', how: 'speed', only: 'gun', assumed: true, row: /^fire rate$/, words: 'Haste mote' }, { key: 'melee', kind: 'fireRate', how: 'speed', only: 'melee', assumed: true, row: /^attack speed$/, words: 'Haste mote' }],
    'Prowl': [{ kind: 'damage', how: 'headshot', row: /headshot bonus/, words: 'while invisible' }],
    'Warcry': [{ kind: 'fireRate', how: 'speed', only: 'melee', row: /attack speed buff/, hrow: /attack speed bonus/ }],
    'Penance': [{ key: 'rate', kind: 'fireRate', how: 'speed', assumed: true, row: /fire rate and attack speed bonus/ }, { key: 'reload', kind: 'reload', how: 'reload', assumed: true, row: /reload speed bonus/ }],
    // (Redline: by the battery's charge, from the low number to the high one; not raised by Ability Strength.)
    'Redline': [{ key: 'gun', kind: 'fireRate', how: 'speed', only: 'gun', assumed: true, row: /fire rate buff/, points: [{ id: 'full', label: 'a full battery', max: true }, { id: 'low', label: 'a low battery' }] },
      { key: 'melee', kind: 'fireRate', how: 'speed', only: 'melee', assumed: true, row: /attack speed buff/, points: [{ id: 'full', label: 'a full battery', max: true }, { id: 'low', label: 'a low battery' }] },
      { key: 'reload', kind: 'reload', how: 'reload', assumed: true, row: /reload speed buff/, points: [{ id: 'full', label: 'a full battery', max: true }, { id: 'low', label: 'a low battery' }] }],
    'Speed': [{ key: 'melee', kind: 'fireRate', how: 'speed', only: 'melee', row: /^speed buff$/ }, { key: 'reload', kind: 'reload', how: 'reload', only: 'gun', row: /^reload speed buff$/ }],
    'Elemental Ward': [{ kind: 'damage', how: 'base', row: /^Holster damage$/, words: 'Toxin ward: a weapon for 3 s after it is put away' }],
    // (Shroud of Dynar: on melee for 3 s after the invisibility ends; how its flat numbers meet the mods is not said.)
    'Shroud of Dynar': [{ key: 'cc', kind: 'critChance', how: 'critFlat', only: 'melee', assumed: true, row: /^flat critical chance$/, words: 'for 3 s after the invisibility ends' },
      { key: 'cd', kind: 'critDamage', how: 'critMultFlat', only: 'melee', assumed: true, row: /flat melee critical damage bonus/, words: 'for 3 s after the invisibility ends' },
      { key: 'sc', kind: 'status', how: 'statusFlat', only: 'melee', assumed: true, row: /^flat status chance$/, words: 'for 3 s after the invisibility ends' }],
    // (Sonar: hits on a spot it shows are multiplied; the share of your hits that land on one is yours to pick.)
    'Sonar': [{ kind: 'damage', how: 'vulnerable', enemy: true, assumed: true, row: firstRow('strength', 'x'), points: [{ id: 'quarter', label: 'a quarter of hits on a Sonar spot', share: 0.25 }, { id: 'all', label: 'every hit on a Sonar spot', share: 1 }] }],
    'Seek': [{ kind: 'damage', how: 'weakPoint', enemy: true, assumed: true, row: /^weak point damage/ }]
  };
  // An ability with a damage vulnerability row and no rule above (Molecular Prime, Blazing Chakram, Mass Vitrify ...):
  // the enemies it touches take that much more from everything, counted as a multiplier on hits against them; how
  // two vulnerabilities from different abilities meet is not said on their pages (taken as multiplying, assumed).
  const VULN_ROW = /damage vulnerability|non-Whipclaw/i, NOT_VULN = /finisher|cold|void|drone|operator|status/i, NOT_FRAMES = /^(Railjack|Atomicycle|Operator|Drifter|Bonewidow|Voidrig)$/;
  // What an ability does that is not a buff to your weapon's own numbers, said in words (wave E round 1).
  const ABILITY_NOTES = {
    'Link': 'Link sends the damage Trinity takes to linked enemies; it does not change what her weapons deal.',
    'Parasitic Link': 'Parasitic Link on an enemy sends part of the damage Nidus takes to it; only the link to an ally raises weapon damage (counted above when ticked).',
    'Marked For Death': 'Marked For Death passes a share of your next hit on the marked enemy to the enemies around it; the hit itself is not raised.',
    'Smite': 'Smite strips the target\'s armour and Overguard and deals its own damage; your weapon\'s numbers stay the same.',
    'Mind Control': 'Mind Control stores the damage dealt to the controlled enemy and lets it out at the end; it does not raise your weapon\'s damage.',
    'Gloom': 'Gloom slows enemies and gives life steal on hits; it adds no weapon damage.',
    'Pillage': 'Pillage strips shields and armour; that helps every hit against armoured enemies, but your weapon\'s numbers stay the same.',
    'Ballistic Battery': 'Ballistic Battery stores gun damage and adds it to one later shot; not counted.',
    'Hakchum': 'Hakchum makes enemies take more Cold damage only; not counted.',
    'The Vast Untime': 'The Vast Untime makes enemies take more Void damage only; not counted.',
    'Paralysis': 'Paralysis makes enemies take more melee damage (counted for melee when ticked).',
    'Molt': 'Molt Augmented is an arcane that raises Ability Strength, not a weapon buff.'
  };
  const HOW_WORDS = {
    faction: 'counts as faction damage: it multiplies the hit, and damage over time a second time',
    base: 'adds to the base damage mods, so it is worth less beside Serration and the like',
    final: 'its own multiplier on the whole hit',
    instance: 'a second hit worth this share of the whole hit',
    element: 'added like an elemental mod, kept apart from the weapon\'s own elements',
    vulnerable: 'the enemies it touches take this much more from every hit',
    headshot: 'more damage on headshots, beside other headshot bonuses',
    weakPoint: 'more damage on weak points, beside weak point damage mods',
    critFlat: 'critical chance added after the mods',
    critMod: 'critical chance added beside the mods, like Point Strike',
    critDmgMod: 'critical damage added beside the mods, like Vital Sense',
    critDmgFinal: 'critical damage multiplied on top of every other source',
    critMultFlat: 'added to the critical multiplier after the mods',
    speed: 'adds to fire rate and attack speed mods',
    multishot: 'adds to multishot mods',
    statusFlat: 'status chance added after the mods',
    statusMod: 'status chance added beside the mods, like Rifle Aptitude',
    reload: 'adds to reload speed mods'
  };
  // A row of an ability (its wiki entry's stats, or its Helminth numbers) by a label pattern or a finder.
  function rowOf(list, find) {
    if (!find || !Array.isArray(list)) return null;
    return typeof find === 'function' ? find(list) || null : list.find(r => r && find.test(String(r.label || ''))) || null;
  }
  // A row's number at rank 4 (the last given), raised by Ability Strength when it scales with it. % rows as a share.
  function rowValue(row, strength, side, times) {
    if (!row) return null;
    const vals = side === 'max' && Array.isArray(row.maxValues) ? row.maxValues : row.values;
    if (!Array.isArray(vals) || !vals.length || !Number.isFinite(Number(vals[vals.length - 1]))) return null;
    let v = Number(vals[vals.length - 1]) * (row.scalesWith === 'strength' ? strength : 1);
    if (times && Array.isArray(row.times) && row.times.length) v *= Number(row.times[row.times.length - 1]) || 1;
    return row.unit === '%' ? v / 100 : v;
  }
  // One effect of a rule as a buff, from the ability's wiki entry and the build's Ability Strength. null: no number.
  function ruleBuff(name, eff, m) {
    const strength = m.stats && Number(m.stats.strength) > 0 ? Number(m.stats.strength) : 1;
    const own = (m.ability && m.ability.stats) || [], helm = m.helminth && m.ability && m.ability.helminth && Array.isArray(m.ability.helminth.numbers) ? m.ability.helminth.numbers : null;
    const hr = helm && eff.hrow ? rowOf(helm, eff.hrow) : null;
    const main = hr || rowOf(own, eff.row);
    let value = rowValue(main, strength, '', eff.times);
    if (value == null || !(value > 0)) return null;
    const capRow = eff.cap ? rowOf(own, eff.cap) : null, cap = capRow ? rowValue(capRow, strength) : null;
    const clip = v => (cap != null && v > cap ? cap : v);
    const meleeRow = eff.melee ? rowOf(own, eff.melee) : null, meleeValue = meleeRow ? rowValue(meleeRow, strength, '', eff.times) : null;
    // (A Sonar-like multiplier row is a factor: x5 is 4 more.)
    const asBonus = v => (eff.how === 'vulnerable' && main.unit === 'x' ? v - 1 : v);
    const pointAmount = p => {
      if (p.row) return clip(rowValue(rowOf(own, p.row), strength) || 0);
      if (p.max) return clip(rowValue(main, strength, 'max') || 0);
      if (p.soak) return clip(Math.sqrt(value * p.soak));   // (0.025% x Strength x damage soaked, its square root)
      if (p.share != null) return asBonus(value) * p.share;
      return clip(asBonus(value) * (p.x != null ? p.x : 1));
    };
    const points = (eff.points || []).map(p => ({ id: p.id, label: p.label, amount: pointAmount(p), type: p.type || eff.type || '' })).filter(p => p.amount > 0);
    const first = points[0];
    const out = { id: name + '|' + (eff.key || eff.kind), ability: name, helminth: !!m.helminth, kind: eff.kind, how: eff.how, sure: !!eff.sure, amount: first ? first.amount : clip(asBonus(value)), type: first ? first.type : eff.type || '',
      only: eff.only || '', assumed: !!eff.assumed, enemy: !!eff.enemy, words: HOW_WORDS[eff.how] + (eff.words ? '; ' + eff.words : ''), src: WIKI + encodeURIComponent(name.replace(/ /g, '_')).replace(/%27/g, "'") };
    if (meleeValue > 0) out.amountMelee = clip(meleeValue);
    if (points.length > 1) { out.points = points; out.point = first.id; }
    return out;
  }
  // [{ id, ability, helminth, kind ('damage' | 'fireRate' | 'critChance' | 'critDamage' | 'multishot' | 'status' |
  // 'reload'), amount (0.5 = +50%), amountMelee (when melee gets another), how, type, only, assumed, enemy, words,
  // points [{ id, label, amount, type }] and point (the one chosen) }].
  // measures: one per ability of the kit, PantheonAbilityMeasures.measure's result with { helminth, ability (its wiki
  // entry), stats (the build's stats for it: strength ...) }. Without the wiki entry the measure's own numbers are used,
  // by the rule's way when there is one.
  function abilityBuffs(measures) {
    const out = [];
    for (const m of measures || []) {
      if (!m) continue;
      const name = String(m.name || ''), rule = BUFF_RULES[name] || null;
      if (rule && m.ability && Array.isArray(m.ability.stats)) {
        for (const eff of rule) { const b = ruleBuff(name, eff, m); if (b) out.push(b); }
        continue;
      }
      if (!rule && m.ability && Array.isArray(m.ability.stats) && !NOT_FRAMES.test(String(m.ability.frame || ''))) {
        // An enemy vulnerability without a rule of its own.
        const strength = m.stats && Number(m.stats.strength) > 0 ? Number(m.stats.strength) : 1;
        const row = m.ability.stats.find(r => r && r.unit === '%' && VULN_ROW.test(String(r.label || '')) && !NOT_VULN.test(String(r.label || '')));
        const v = rowValue(row, strength);
        if (v > 0) {
          out.push({ id: name + '|vulnerable', ability: name, helminth: !!m.helminth, kind: 'damage', how: 'vulnerable', amount: v, type: '', only: /melee/i.test(row.label) ? 'melee' : '', assumed: true, enemy: true,
            words: HOW_WORDS.vulnerable + '; how it meets another vulnerability is not said', src: WIKI + encodeURIComponent(name.replace(/ /g, '_')).replace(/%27/g, "'") });
          continue;
        }
      }
      // The measure's own numbers (no wiki entry given, or an ability without a rule).
      const pick = kinds => (rule || []).find(e => kinds.indexOf(e.kind) >= 0) || null;
      for (const p of m.parts || []) {
        if (!p || p.part !== 'Weapon buffs') continue;
        const base = { ability: name, helminth: !!m.helminth };
        if (p.unit === 'x weapon damage' && Number(p.multiplier) > 1) {
          const e = pick(['damage']);
          if (rule && !e) continue;
          const how = e ? e.how : 'final';
          out.push(Object.assign(base, { id: name + '|damage', kind: 'damage', amount: Number(p.multiplier) - 1, how: how, type: (e && e.type) || '', only: (e && e.only) || '', assumed: !e || !!e.assumed, enemy: !!(e && e.enemy), words: HOW_WORDS[how] }));
        } else if (p.unit === 'x fire rate' && Number(p.value) > 1) {
          const e = pick(['fireRate']);
          if (rule && !e) continue;
          out.push(Object.assign(base, { id: name + '|fireRate', kind: 'fireRate', amount: Number(p.value) - 1, how: 'speed', type: '', only: (e && e.only) || '', assumed: !!(e && e.assumed), enemy: false, words: HOW_WORDS.speed }));
        }
        // A critical buff is counted only for an ability whose rule says how it adds.
        else if (p.unit === 'critical chance added' && Number(p.value) > 0) { const e = pick(['critChance']); if (e) out.push(Object.assign(base, { id: name + '|critChance', kind: 'critChance', amount: Number(p.value), how: e.how, type: '', only: e.only || '', assumed: !!e.assumed, enemy: !!e.enemy, words: HOW_WORDS[e.how] })); }
        else if (p.unit === 'critical damage added' && Number(p.value) > 0) { const e = pick(['critDamage']); if (e) out.push(Object.assign(base, { id: name + '|critDamage', kind: 'critDamage', amount: Number(p.value), how: e.how, type: '', only: e.only || '', assumed: !!e.assumed, enemy: !!e.enemy, words: HOW_WORDS[e.how] })); }
      }
    }
    return out;
  }
  // What the kit's abilities do that is not a weapon buff, in words: [{ ability, words }].
  function abilityNotes(names) {
    const out = [];
    for (const n of names || []) { const w = ABILITY_NOTES[n] || AUGMENT_NOTES[n]; if (w && !out.some(x => x.ability === n)) out.push({ ability: n, words: w }); }
    return out;
  }
  // ---- (Wave E round 2, 2026-12-18) Warframe augment mods that buff weapons ----
  // Each from its wiki page, read that day (sources and what is assumed: pantheon-notes developer\weapon-mods-r2.md).
  // The number is read from the mod's own words at the rank fitted (re: its first group a percent; the second, when
  // there is one, a stack count), times Ability Strength when the page says it scales (str). Off until ticked, like
  // the ability buffs. points: as for abilities (x: how many stacks or enemies); cap: the most it gives (a share).
  // only: 'gun', 'melee', 'primary' or 'secondary'.
  const P = '(\\d+(?:\\.\\d+)?)';
  const AUG_ELEM = (type, by) => [{ kind: 'damage', how: 'element', type, re: new RegExp('additional ' + P + '% ' + type + ' Damage', 'i'), str: true,
    words: 'beside the weapon\'s own elements, never combining with them (Update 38); ' + by + ' and allies within 15 m, 40 s' }];
  const AUGMENT_RULES = {
    'Shock Trooper': AUG_ELEM('Electricity', 'Volt'), 'Venom Dose': AUG_ELEM('Corrosive', 'Saryn'), 'Smite Infusion': AUG_ELEM('Radiation', 'Oberon'),
    'Freeze Force': AUG_ELEM('Cold', 'Frost'), 'Fireball Frenzy': AUG_ELEM('Heat', 'Ember'),
    // (Thermal Transfer: a tap cast gives Cold, a held one Heat; both together a Blast buff worth their sum.)
    'Thermal Transfer': [{ kind: 'damage', how: 'element', re: new RegExp('gain ' + P + '% bonus Elemental Damage', 'i'), str: true, words: 'beside the weapon\'s own elements; allies in range too, 30 s',
      points: [{ id: 'cold', label: 'a tap cast (Cold)', type: 'Cold' }, { id: 'heat', label: 'a held cast (Heat)', type: 'Heat' }, { id: 'both', label: 'both (Blast, their sum)', type: 'Blast', x: 2 }] }],
    'Valence Formation': [{ kind: 'damage', how: 'element', re: new RegExp('as a ' + P + '% bonus to your weapons', 'i'), assumed: true, words: 'the element of the ability cast, one at a time, 20 s; whether Ability Strength raises it is not said',
      points: [{ id: 'heat', label: 'after a Heat ability', type: 'Heat' }, { id: 'cold', label: 'after a Cold ability', type: 'Cold' }, { id: 'elec', label: 'after an Electricity ability', type: 'Electricity' }, { id: 'toxin', label: 'after a Toxin ability', type: 'Toxin' }] }],
    // (Gastroparesis: the wiki says an Extra Hit of Gas worth a share of each pellet's damage, which cannot crit.)
    'Gastroparesis': [{ kind: 'damage', how: 'instance', type: 'Gas', only: 'gun', re: new RegExp('adds ' + P + '% Extra Gas Damage', 'i'), words: 'primary and secondary weapons, not Arch-guns',
      points: [{ id: 'five', label: 'five enemies eaten (75%, its most)', x: 5 }, { id: 'one', label: 'one enemy eaten', x: 1 }] }],
    'Thrall Pact': [{ kind: 'damage', how: 'base', only: 'primary', re: new RegExp('\\+' + P + '% Primary Weapon Damage for each active Thrall', 'i'), str: true, words: 'for each Thrall you have; how many at most is not said',
      points: [{ id: 'one', label: 'one Thrall', x: 1 }, { id: 'three', label: 'three Thralls', x: 3 }] }],
    'Teeming Virulence': [{ kind: 'critChance', how: 'critMod', only: 'primary', re: new RegExp('grants ' + P + '% Primary Weapon Critical Chance', 'i'), str: true, words: 'for 15 s after Virulence hits four enemies' }],
    "Champion's Blessing": [{ kind: 'critChance', how: 'critMod', only: 'gun', re: new RegExp('up to ' + P + '%', 'i'), assumed: true, words: 'at its cap, primary and secondary; how much each percent healed gives is not said' }],
    'Critical Surge': [{ kind: 'critChance', how: 'critMod', only: 'primary', re: new RegExp('Maximum ' + P + '% Critical Chance', 'i'), words: 'at its cap (10% a metre teleported, raised by Ability Strength), 9 s' }],
    'Airburst Rounds': [{ kind: 'damage', how: 'base', only: 'secondary', re: new RegExp('increases secondary damage by ' + P + '%', 'i'), str: true, cap: 5, words: 'for each enemy Airburst hits, to +500%, 14 s',
      points: [{ id: 'three', label: 'three enemies hit', x: 3 }, { id: 'one', label: 'one enemy hit', x: 1 }, { id: 'cap', label: 'its cap (+500%)', x: 1000 }] }],
    'Merulina Guardian': [{ key: 'rate', kind: 'fireRate', how: 'speed', only: 'secondary', re: new RegExp('\\+' + P + '% Reload Speed and Fire Rate on Secondary', 'i'), assumed: true, words: '20 s after Merulina is healed' },
      { key: 'reload', kind: 'reload', how: 'reload', only: 'secondary', re: new RegExp('\\+' + P + '% Reload Speed and Fire Rate on Secondary', 'i'), assumed: true, words: '20 s after Merulina is healed' }],
    'Furious Javelin': [{ kind: 'damage', how: 'final', only: 'melee', re: new RegExp('Melee Damage by ' + P + '%', 'i'), str: true, words: 'for each enemy Radial Javelin hits, 16 s; a new cast replaces it',
      points: [{ id: 'five', label: 'five enemies hit', x: 5 }, { id: 'one', label: 'one enemy hit', x: 1 }, { id: 'ten', label: 'ten enemies hit', x: 10 }] }],
    'Undying Rampage': [{ kind: 'damage', how: 'base', only: 'melee', re: new RegExp('gain ' + P + '% Melee Damage', 'i'), assumed: true, cap: 8, words: 'for each melee kill, each costing 2% of Inaros\'s health, to 40 (the wiki\'s page is a stub)',
      points: [{ id: 'ten', label: 'ten kills', x: 10 }, { id: 'one', label: 'one kill', x: 1 }, { id: 'cap', label: '40 kills (its most)', x: 40 }] }],
    'Blazing Glory': [{ kind: 'damage', how: 'element', type: 'Heat', only: 'melee', re: new RegExp('add ' + P + '% Melee Heat Damage', 'i'), str: true, cap: 2.5, assumed: true, words: 'for each Glory on High kill, to 250%, 25 s after Glory ends; how it joins the mods is not said',
      points: [{ id: 'ten', label: 'ten kills', x: 10 }, { id: 'one', label: 'one kill', x: 1 }, { id: 'cap', label: 'its cap (250%)', x: 1000 }] }],
    'Tharros Lethality': [{ kind: 'critDamage', how: 'critDmgMod', enemy: true, re: new RegExp('Increases Critical Damage by ' + P + '%', 'i'), str: true, words: 'on enemies Tharros Strike hit; doubled for spearguns (not told apart here)' }],
    'Shadow Haze': [{ kind: 'critChance', how: 'critFlat', enemy: true, re: new RegExp('Increase Critical Chance by ' + P + '%', 'i'), str: true, words: 'on enemies under Reap or Death\'s Harvest; not area attacks' }],
    'Prey of Dynar': [{ kind: 'damage', how: 'vulnerable', enemy: true, re: new RegExp('Damage Vulnerability by ' + P + '%', 'i'), str: true, assumed: true, words: 'on the enemy under Shroud of Dynar; how it meets Shroud\'s own is not said' }],
    'Beguiling Lantern': [{ kind: 'damage', how: 'vulnerable', enemy: true, re: new RegExp('take ' + P + '% more Weapon Damage', 'i'), str: true, words: 'on enemies Lantern draws in; every weapon since Update 32.2' }],
    // (Biting Frost: the game's words give +100% critical damage, the wiki +200%; the words are used.)
    'Biting Frost': [{ key: 'cc', kind: 'critChance', how: 'critMod', enemy: true, re: new RegExp('\\+' + P + '% Critical Chance', 'i'), words: 'against frozen enemies (10 Cold stacks); not raised by Ability Strength' },
      { key: 'cd', kind: 'critDamage', how: 'critDmgMod', enemy: true, re: new RegExp('\\+' + P + '% Critical Damage', 'i'), words: 'against frozen enemies; the wiki says +200%, the game\'s words +100%' }],
    'Smoke Shadow': [{ kind: 'critChance', how: 'critMod', re: new RegExp('grants ' + P + '% Critical Chance while invisible', 'i'), assumed: true, words: 'while invisible; whether Ability Strength raises it is not said' }],
    'Elusive Retribution': [{ key: 'speed', kind: 'fireRate', how: 'speed', only: 'melee', re: new RegExp('by ' + P + '% up to ' + P + ' stacks', 'i'), str: true, words: 'for each attack Elude dodged, 6 s each',
      points: [{ id: 'max', label: 'six stacks', x: 6 }, { id: 'one', label: 'one stack', x: 1 }] },
      { key: 'cd', kind: 'critDamage', how: 'critDmgMod', only: 'melee', re: new RegExp('by ' + P + '% up to ' + P + ' stacks', 'i'), str: true, words: 'for each attack Elude dodged, 6 s each',
        points: [{ id: 'max', label: 'six stacks', x: 6 }, { id: 'one', label: 'one stack', x: 1 }] }],
    'Rift Torrent': [{ kind: 'damage', how: 'base', re: new RegExp('deals ' + P + '% Extra Damage for each enemy', 'i'), str: true, words: 'for each enemy under Rift Surge, while Limbo is in the rift',
      points: [{ id: 'three', label: 'three enemies', x: 3 }, { id: 'one', label: 'one enemy', x: 1 }, { id: 'six', label: 'six enemies', x: 6 }] }],
    'Conductive Sphere': [{ kind: 'damage', how: 'element', type: 'Electricity', only: 'gun', re: new RegExp('\\+' + P + '% Electricity Damage', 'i'), str: true, assumed: true, words: 'shots that pass through Arcsphere only; their sure Electricity status is not counted' }],
    // (2026-12-20, weapon-coded abilities B4) The augments for an exalted weapon: exalted names the weapons (a Prime
    // one counts as its plain one) and buffSum leaves them out of every other weapon. Each page read 2026-12-20.
    // (Primal Rage: +15% a kill, raised by Ability Strength, added to the crit mods, the bonus capped at +150%, which
    // mods do not raise; it decays 1% a second after 5 s without a kill.)
    'Primal Rage': [{ kind: 'critChance', how: 'critMod', exalted: ['Iron Staff'], re: new RegExp('Critical Chance by \\+?' + P + '%', 'i'), str: true, cap: 1.5, words: 'a kill each, capped at +150%; Iron Staff only',
      points: [{ id: 'cap', label: 'its cap (+150%)', x: 1000 }, { id: 'five', label: 'five kills', x: 5 }, { id: 'one', label: 'one kill', x: 1 }] }],
    // (Enraged: +350% damage and critical chance, added to Pressure Point and True Steel; mods do not raise them;
    // Hysteria is fixed at 15 s with a matching cooldown.)
    'Enraged': [{ key: 'damage', kind: 'damage', how: 'base', exalted: ['Valkyr Talons'], re: new RegExp('Damage increased by \\+?' + P + '%', 'i'), words: 'while Hysteria is out (15 s, then as long a cooldown); Valkyr Talons only' },
      { key: 'crit', kind: 'critChance', how: 'critMod', exalted: ['Valkyr Talons'], re: new RegExp('Critical Chance increased by \\+?' + P + '%', 'i'), words: 'while Hysteria is out; Valkyr Talons only' }],
    // (Razorwing Blitz: +25% a cast, raised by Ability Strength at the cast, to four stacks; Dex Pixia's fire rate and
    // Diwata's attack speed, added to Gunslinger and Fury.)
    'Razorwing Blitz': [{ kind: 'fireRate', how: 'speed', exalted: ['Dex Pixia', 'Diwata'], re: new RegExp('Fire Rate increased by \\+?' + P + '%', 'i'), str: true, words: 'a stack for each ability cast while in Razorwing, to four',
      points: [{ id: 'four', label: 'four stacks (its most)', x: 4 }, { id: 'one', label: 'one stack', x: 1 }] }],
    // (Chromatic Blade: +300% status chance, raised by Ability Strength, added to the status mods. Its element change
    // is in AUGMENT_NOTES.)
    'Chromatic Blade': [{ kind: 'status', how: 'statusMod', exalted: ['Exalted Blade'], re: new RegExp('Status Chance is increased by \\+?' + P + '%', 'i'), str: true, words: 'Exalted Blade only' }]
  };
  // Augments that change a weapon in some other way, in words.
  const AUGMENT_NOTES = {
    'Empowered Quiver': 'Empowered Quiver gives allies on Dashwire +100% critical damage; Ivara herself does not get it.',
    'Piercing Navigator': 'Piercing Navigator: the projectile you steer gains +50% critical chance for each enemy it hits, to +250%; only that shot.',
    'Rousing Plunder': 'Rousing Plunder: the wiki gives Plunder a flat +100% Corrosive with it, where the words say 50%; Plunder is counted without it.',
    'Hall of Malevolence': 'Hall of Malevolence makes the doppelgangers stronger with each kill (to +50%); your own weapon is the same.',
    'Radiant Finish': 'Radiant Finish: blinded enemies take +300% finisher damage (x4 at 100% Ability Strength), multiplying other finisher bonuses; not counted.',
    'Savage Silence': 'Savage Silence: silenced enemies take +300% finisher damage, multiplying other finisher bonuses; not counted.',
    'Spectral Spirit': 'Spectral Spirit lets weapons apply Doom, which stores part of each hit and lets it out later; the hit itself is not raised.',
    'Ballistic Bullseye': 'Ballistic Bullseye adds final critical chance to Ballistic Battery\'s shot; not counted.',
    'Razorwing Blitz': 'Razorwing Blitz also raises Titania\'s flight and sprint speed in Razorwing by the same 25% a stack.',
    'Chromatic Blade': 'Chromatic Blade also turns Exalted Blade\'s damage into one element by Excalibur\'s primary emissive colour (Cold, Electricity, Heat or Toxin), and physical damage mods stop counting on it; not counted.'
  };
  // mods: the Warframe's fitted mods, [{ name, text (its words at the rank fitted) }]; strengthOf(ability name) -> the
  // build's Ability Strength for that ability (1 = 100%), or ctx.strength for all. -> buffs shaped as abilityBuffs's.
  function augmentBuffs(mods, ctx) {
    const out = [];
    for (const md of mods || []) {
      const name = md && String(md.name || ''), rules = AUGMENT_RULES[name];
      if (!rules) continue;
      const text = String(md.text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
      const of = /^\s*([A-Z][\w' ]+?) Augment\s*:/.exec(text);
      const s0 = ctx && typeof ctx.strengthOf === 'function' && of ? Number(ctx.strengthOf(of[1])) : NaN;
      const strength = s0 > 0 ? s0 : ctx && Number(ctx.strength) > 0 ? Number(ctx.strength) : 1;
      for (const eff of rules) {
        const m = eff.re.exec(text);
        if (!m || !(Number(m[1]) > 0)) continue;
        const one = Number(m[1]) / 100 * (eff.str ? strength : 1), clip = v => (eff.cap != null && v > eff.cap ? eff.cap : v);
        const points = (eff.points || []).map(p => ({ id: p.id, label: p.label, amount: clip(one * (p.x != null ? p.x : 1)), type: p.type || eff.type || '' }));
        const first = points[0];
        const b = { id: 'aug|' + name + '|' + (eff.key || eff.kind), ability: name, augment: true, of: of ? of[1] : '', helminth: false, kind: eff.kind, how: eff.how,
          amount: first ? first.amount : clip(one), type: first ? first.type : eff.type || '', only: eff.only || '', assumed: !!eff.assumed, enemy: !!eff.enemy,
          words: HOW_WORDS[eff.how] + (eff.words ? '; ' + eff.words : '') + (eff.str ? '' : '; not raised by Ability Strength'), src: WIKI + encodeURIComponent(name.replace(/ /g, '_')).replace(/%27/g, "'") };
        if (points.length > 1) { b.points = points; b.point = first.id; }
        if (eff.exalted) b.exalted = eff.exalted.slice();
        out.push(b);
      }
    }
    return out;
  }
  // (B4) Whether a buff reaches a weapon by name: a buff with no exalted list reaches any; one with a list only the
  // weapons named (a Prime or Umbra one as its plain one).
  function exaltedFits(b, weaponName) {
    if (!b || !Array.isArray(b.exalted)) return true;
    const plain = String(weaponName || '').replace(/\b(Prime|Umbra) /g, '').replace(/ Prime$/, '');
    return !!plain && b.exalted.indexOf(plain) >= 0;
  }
  // (B4) A buff list split: rest (for any weapon) and exalted (for named exalted weapons only), as given.
  function splitExalted(list) {
    const rest = [], exalted = [];
    for (const b of list || []) (b && Array.isArray(b.exalted) ? exalted : rest).push(b);
    return { rest, exalted };
  }
  // A buff's amount and type at the point chosen, for melee or not.
  function buffAt(b, melee) {
    const p = b && Array.isArray(b.points) ? b.points.find(x => x.id === b.point) || b.points[0] : null;
    const amount = p ? p.amount : melee && b.amountMelee > 0 ? b.amountMelee : b.amount;
    return { amount: Number(amount), type: (p && p.type) || b.type || '' };
  }
  // The buffs that are switched on, as the weapon maths' outside sums. opts.melee: the weapon swings (a buff for
  // melee alone is left out for a gun). Faction buffs add to one another, final ones and vulnerabilities multiply one
  // another, and all multiply; base ones add to the damage mods; speed, multishot and reload add up like their mods.
  function buffSum(buffs, opts) {
    const melee = !!(opts && opts.melee), slot = (opts && opts.slot) || '';
    let statusMod = 0, faction = 0, mult = 1, rate = 0, base = 0, crit = 0, critMod = 0, critDmg = 0, critDmgFinal = 1, physical = 0, multishot = 0, status = 0, reload = 0, critFlat = 0, head = 0, weak = 0;
    const extra = {};
    for (const b of buffs || []) {
      if (!b || !b.on) continue;
      // (B4) A buff for named exalted weapons only (opts.weapon: the weapon's name).
      if (!exaltedFits(b, opts && opts.weapon)) continue;
      if (b.only === 'melee' && !melee) continue;
      if (b.only === 'gun' && melee) continue;
      // (Wave E round 2) An augment for one kind of gun: opts.slot 'primary' or 'secondary' (left out when not given).
      if ((b.only === 'primary' || b.only === 'secondary') && (melee || slot !== b.only)) continue;
      const at = buffAt(b, melee), a = at.amount;
      if (!(a > 0)) continue;
      if (b.kind === 'fireRate') rate += a;
      else if (b.kind === 'multishot') multishot += a;
      else if (b.kind === 'status') { if (b.how === 'statusMod') statusMod += a; else status += a; }
      else if (b.kind === 'reload') reload += a;
      else if (b.kind === 'critChance') { if (b.how === 'critMod') critMod += a; else crit += a; }
      else if (b.kind === 'critDamage') { if (b.how === 'critDmgFinal') critDmgFinal *= 1 + a; else if (b.how === 'critMultFlat') critFlat += a; else critDmg += a; }
      else if (b.kind === 'damage') {
        if (b.how === 'faction') faction += a;
        else if (b.how === 'physical') physical += a;   // (s57) every physical type, like IPS mods (Phoenix Talons)
        else if (b.how === 'base') base += a;
        else if (b.how === 'headshot') head += a;
        else if (b.how === 'weakPoint') weak += a;
        else if ((b.how === 'instance' || b.how === 'element') && at.type) { const k = (b.how === 'instance' ? 'extra' : 'elem') + at.type; extra[k] = (extra[k] || 0) + a; if (b.sure) extra['extraSure' + at.type] = 1; }
        else mult *= 1 + a;
      }
    }
    const out = {}, whole = (1 + faction) * mult;
    if (whole > 1) out.finalDamage = whole - 1;
    if (faction > 0) out.dotExtra = faction;
    if (base > 0) out.damage = base;
    if (rate > 0) out.fireRate = rate;
    if (multishot > 0) out.multishot = multishot;
    if (status > 0) out.statusChanceFlat = status;
    if (statusMod > 0) out.statusChance = statusMod;
    if (reload > 0) out.reloadSpeed = reload;
    if (crit > 0) out.critChanceFlat = crit;
    if (critMod > 0) out.critChance = critMod;
    if (critDmg > 0) out.critDamage = critDmg;
    if (critDmgFinal > 1) out.critDamageFinal = critDmgFinal - 1;
    if (critFlat > 0) out.critMultiplierFlat = critFlat;
    if (head > 0) out.headshotDamage = head;
    if (weak > 0) out.weakPointDamage = weak;
    if (physical > 0) out.physicalAll = physical;
    for (const k of Object.keys(extra)) out[k] = extra[k];
    return out;
  }

  // ---- The loadout picker's order and search (s53) ----
  // entries: [{ name, frame: { name } | null, active, kind ('preset' | 'own'), order (the game's own order) }].
  // 'name': by the loadout's name, as the game's own list is by default (capitals and small letters alike, numbers
  // by their value so "2." comes before "10."); 'frame': by the Warframe's name, then the loadout's; 'game': the
  // order the game keeps them in; 'on': the one you have on first, then by name. A search keeps the loadouts
  // whose name or Warframe holds every word typed.
  const PICK_SORTS = [{ id: 'name', label: 'Name' }, { id: 'frame', label: 'Warframe' }, { id: 'game', label: 'Order made in the game' }, { id: 'on', label: 'The one I have on first' }];
  function pickOrder(entries, sort, query) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const text = e => (String(e.name || '') + ' ' + String((e.frame && e.frame.name) || '')).toLowerCase();
    const cmp = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { numeric: true, sensitivity: 'base' });
    const byName = (a, b) => cmp(a.name, b.name) || (a.order || 0) - (b.order || 0);
    const list = (entries || []).filter(e => e && words.every(w => text(e).indexOf(w) >= 0));
    if (sort === 'game') return list.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    if (sort === 'frame') return list.slice().sort((a, b) => cmp((a.frame && a.frame.name) || '\uffff', (b.frame && b.frame.name) || '\uffff') || byName(a, b));
    if (sort === 'on') return list.slice().sort((a, b) => Number(!!b.active) - Number(!!a.active) || byName(a, b));
    return list.slice().sort(byName);
  }

  // (2026-12-19) The slot polarities and their check are the build schema's (from the shared vocabulary).
  const POLARITIES = PantheonBuildSchema.POLARITIES, cleanPol = PantheonBuildSchema.polarity;
  // ---- (2026-12-20, weapon-coded abilities B5) Ability buffs that reach ability damage ----
  // Which of the buffs above also raise the damage of abilities, and whose (pantheon-notes planning\weapon-coded-
  // abilities.md section 4; each page read 2026-12-20). reach(target, wc): target { name, frame, helminth, area };
  // wc: PantheonAbilities.weaponCoded's answer for the target (its row in weapon-coded.json). count: false for a buff
  // that reaches it but is not counted (critical chance: the ability tables give no critical chance for most
  // abilities). Faction-type bonuses add with one another; all other sources multiply (W Universal_Weapon_Bonuses).
  const UWB = WIKI + 'Universal_Weapon_Bonuses';
  const ABILITY_DAMAGE_REACH = {
    'Roar': { reach: () => true, src: WIKI + 'Roar', words: 'all ability damage, as a faction-type bonus' },
    'Vex Armor': { reach: (t, wc) => (t.frame === 'Chroma' && !t.helminth) || wc.takes('universalDamage'), src: WIKI + 'Vex_Armor', words: 'Chroma\'s own abilities and the abilities that take weapon damage bonuses' },
    'Eclipse': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'the abilities that take weapon damage bonuses (the Universal Weapon Bonuses list)' },
    'Sonar': { reach: t => !!t.area, assumed: true, src: WIKI + 'Sonar', words: 'area abilities hitting a Sonar spot (the page: many area abilities; which ones is not listed)' },
    'Plunder': { reach: t => !t.helminth, assumed: true, src: WIKI + 'Plunder', words: 'Corrosive on ability damage too, not on Helminth abilities; added like an elemental bonus' },
    'Covenant': { reach: (t, wc) => wc.takes('flatCrit'), count: false, crit: true, src: WIKI + 'Covenant', words: 'its critical chance reaches the abilities that can take flat critical chance; counted in their damage with crits, not in this factor' },
    // (2026-12-20, weapon-coded abilities B6) The kit buffs the Universal Weapon Bonuses page lists as reaching its
    // "Weapon Damage Abilities" (weapon-coded.json: universalDamage, universalElemental), each by its group there:
    // base damage (Elemental Ward's Toxin ward, Metamorphosis, Deathbringer, Shooting Gallery, Absorb, Octavia's Amp,
    // Rift Torrent), a multiplier (Parasitic Link), and elemental (Nourish, Valence Formation; not Spectral Scream).
    // How an elemental bonus raises a hit of one element is counted like an elemental mod: x(1 + bonus).
    'Elemental Ward': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'the Toxin ward\'s damage bonus on the abilities that take weapon damage bonuses' },
    'Metamorphosis': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'the abilities that take weapon damage bonuses (it decays)' },
    'Symphony of Mercy': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'Deathbringer, on the abilities that take weapon damage bonuses' },
    'Shooting Gallery': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'the abilities that take weapon damage bonuses, of the ally who has it' },
    'Absorb': { reach: (t, wc) => wc.takes('universalDamage'), assumed: true, src: UWB, words: 'the abilities that take weapon damage bonuses' },
    'Amp': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'Octavia\'s Amp on the abilities that take weapon damage bonuses' },
    'Rift Torrent': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'the abilities that take weapon damage bonuses, an enemy in Rift Surge each' },
    'Parasitic Link': { reach: (t, wc) => wc.takes('universalDamage'), src: UWB, words: 'a multiplier on the abilities that take weapon damage bonuses' },
    'Nourish': { reach: (t, wc) => wc.takes('universalElemental'), src: UWB, words: 'Viral on the abilities that take elemental weapon bonuses (not Spectral Scream)' },
    'Valence Formation': { reach: (t, wc) => wc.takes('universalElemental'), src: UWB, words: 'its element on the abilities that take elemental weapon bonuses' },
    // (2026-12-26) A Warframe arcane, given as a buff by arcaneDamageBuffs below, not by abilityBuffs.
    'Arcane Thermodynamic': { reach: (t, wc) => wc.takes('universalElemental'), src: WIKI + 'Arcane_Thermodynamic', words: 'Heat from Health Orbs and Cold from Energy Orbs at 10 stacks each, on the abilities that take elemental weapon bonuses' },
    'Cathode Grace': { reach: t => t.frame === 'Gyre' && !t.helminth, count: false, src: WIKI + 'Cathode_Grace', words: 'critical chance on Gyre\'s abilities; not counted (the table gives no critical numbers for Gyre\'s abilities)' }
  };
  // buffs: abilityBuffs' list (only those switched on count); target: { name, frame, helminth, area (it hits an
  // area) }; wc: PantheonAbilities.weaponCoded's answer for target.name (or null). -> { factor, used: [{ id, ability,
  // factor, words, assumed, src }], listed: [{ id, ability, words, src }] (reaching, not counted) }.
  // (2026-12-26) Elemental bonuses add with one another, as they do on a weapon ("additive with existing elemental
  // mods"): Nourish +75% and Arcane Thermodynamic +480% make x6.55, not x1.75 x 5.8.
  function abilityDamageBuffs(buffs, target, wc) {
    const t = target || {}, w = wc && typeof wc.takes === 'function' ? wc : { takes: () => false };
    const used = [], listed = [];
    let faction = 0, element = 0, mult = 1;
    for (const b of buffs || []) {
      const r = b && b.on !== false ? ABILITY_DAMAGE_REACH[b.ability] : null;
      if (!r || !r.reach(t, w)) continue;
      if (r.count === false) { if (!listed.some(x => x.ability === b.ability)) listed.push({ id: b.id, ability: b.ability, words: r.words, src: r.src }); continue; }
      if (b.kind !== 'damage') continue;
      const amount = buffAt(b, false).amount;
      if (!(amount > 0)) continue;
      if (b.how === 'faction') faction += amount; else if (b.how === 'element') element += amount; else mult *= 1 + amount;
      used.push({ id: b.id, ability: b.ability, factor: 1 + amount, words: r.words, assumed: !!(r.assumed || b.assumed), src: r.src });
    }
    return { factor: (1 + faction) * (1 + element) * mult, used, listed };
  }
  // (2026-12-26) The Warframe's arcanes that add elements to weapons (Arcane Thermodynamic) as buffs on ability damage.
  // Kept out of abilityBuffs: a weapon already gets them as a Warframe arcane and would count them twice.
  // list: [{ name, elements (PantheonWeapon.frameArcaneElements), on }]. Its Heat and Cold are one buff, worth their sum.
  function arcaneDamageBuffs(list) {
    return (list || []).filter(a => a && a.elements && ABILITY_DAMAGE_REACH[a.name]).map(a => ({ id: 'arcane|' + a.name, ability: a.name, kind: 'damage', how: 'element', type: '',
      amount: Object.values(a.elements).reduce((s, v) => s + v, 0), elements: a.elements, on: !!a.on }));
  }
  // ---- (2026-12-20, the owner: "Account for that gap for weapon coded abilities") Ability critical hits ----
  // crit: a weapon-coded.json row's crit ({ chance, multiplier, canCrit, flatCrit, parts, source }); buffs: abilityBuffs'
  // list (a switched-on Covenant counts at its point); arcanes: [{ name, rank, on }] (the Warframe's arcanes, on: the
  // player counts it as active). Flat critical chance adds points to the ability's own (W Universal_Weapon_Bonuses:
  // "add a flat amount of critical chance, allowing abilities with a base critical chance of 0% to land critical
  // hits"; Covenant: "Both the headshot crit and the normal crit apply to weapon damage abilities"). Arcane Avenger:
  // +7.5% at rank 0 to +45% at rank 5 (W Arcane_Avenger), taken as 7.5% a rank (the steps between are inferred).
  // The average hit is base x (1 + CC x (CD - 1)): above 100% each tier (orange, red) adds one more (CD - 1), and the
  // average of the tiers is the same line (W Critical_Hit). Critical damage bonuses (Arcane Crepuscular and others the
  // page lists) are not counted: which of them reach abilities the page does not say. -> null (no row), or
  // { canCrit, modelled, chance, multiplier, factor, tier, used: [{ ability, amount, src, assumed }], note, src }.
  const ABILITY_CRIT_ARCANES = { 'Arcane Avenger': { perRank: 0.075, src: WIKI + 'Arcane_Avenger', words: 'while active (it starts on being hit)' } };
  function abilityCrit(crit, buffs, arcanes) {
    if (!crit) return null;
    const src = crit.source || UWB;
    if (!crit.canCrit) return { canCrit: false, modelled: true, factor: 1, used: [], note: 'cannot land critical hits, even with flat critical chance', src };
    if (crit.parts || !(crit.multiplier >= 1) || typeof crit.chance !== 'number') return { canCrit: true, modelled: false, factor: 1, used: [], note: crit.parts ? 'its parts crit differently (' + crit.parts.map(p => p.part + ' ' + Math.round(p.chance * 100) + '% at ' + p.multiplier.toFixed(1) + 'x').join(', ') + '); not worked out for the whole ability' : 'its critical numbers are not given', src };
    const used = [];
    if (crit.flatCrit) {
      for (const b of buffs || []) {
        const r = b && b.on !== false && b.kind === 'critChance' ? ABILITY_DAMAGE_REACH[b.ability] : null;
        if (!r || !r.crit || used.some(u => u.ability === b.ability)) continue;
        const amount = buffAt(b, false).amount;
        if (amount > 0) used.push({ ability: b.ability, amount, src: r.src, assumed: !!b.assumed });
      }
      for (const a of arcanes || []) {
        const r = a && a.on ? ABILITY_CRIT_ARCANES[a.name] : null;
        if (!r || used.some(u => u.ability === a.name)) continue;
        const rank = Math.max(0, Math.min(5, Math.round(Number(a.rank) || 0)));
        used.push({ ability: a.name, amount: Math.round(r.perRank * (rank + 1) * 1000) / 1000, src: r.src, words: r.words, assumed: rank > 0 && rank < 5 });
      }
    }
    const chance = crit.chance + used.reduce((s, u) => s + u.amount, 0), mult = crit.multiplier;
    const factor = 1 + chance * (mult - 1);
    return { canCrit: true, modelled: true, chance, multiplier: mult, factor, tier: Math.floor(chance), used, src,
      note: !crit.flatCrit ? 'flat critical chance does not reach it' : mult === 1 ? 'at a 1.0x critical multiplier a critical hit does no more damage' : '' };
  }
  const api = { withCarried: withCarried, arcaneDamageBuffs: arcaneDamageBuffs, ABILITY_CRIT_ARCANES: ABILITY_CRIT_ARCANES, abilityCrit: abilityCrit, splitExalted: splitExalted, exaltedFits: exaltedFits, ABILITY_DAMAGE_REACH: ABILITY_DAMAGE_REACH, abilityDamageBuffs: abilityDamageBuffs, POLARITIES: POLARITIES, cleanPol: cleanPol, cleanBuild: cleanBuild, configOf: configOf, PICK_SORTS: PICK_SORTS, pickOrder: pickOrder, SET_SLOTS: SET_SLOTS, setPieces: setPieces, abilityBuffs: abilityBuffs, abilityNotes: abilityNotes, augmentBuffs: augmentBuffs, AUGMENT_RULES: AUGMENT_RULES, AUGMENT_NOTES: AUGMENT_NOTES, buffAt: buffAt, buffSum: buffSum, BUFF_RULES: BUFF_RULES, ABILITY_NOTES: ABILITY_NOTES, GIVEN: GIVEN, MORE_SLOTS: MORE_SLOTS, VEHICLE_SLOTS: VEHICLE_SLOTS, TABS: TABS, SLOT_LABEL: SLOT_LABEL, ITEM_SLOTS: ITEM_SLOTS, LOG_SLOT: LOG_SLOT, EXALTED: EXALTED, ALL_SLOTS: ALL_SLOTS, empty: empty, filled: filled, tabOf: tabOf,
    fromPreset: fromPreset, configFor: configFor, usedConfig: usedConfig, carriedConfig: carriedConfig, bestPreset: bestPreset, lastUsed: lastUsed, put: put, toSaved: toSaved, fromSaved: fromSaved };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonLoadout = api;
})();
