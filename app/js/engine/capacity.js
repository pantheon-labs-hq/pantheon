// Pantheon engine: mod capacity and slot polarities, as the game's upgrade screen works them out.
// Pure code (no page, no network). Checked against the owner's upgrade-screen snapshots (2026-11-23):
//   Braton, 8 mods + Exilus, shows 0/60; Mesa with Energy Siphon in a matching aura slot shows 9/74;
//   Skana with Crimson Dervish in a matching stance slot shows 4/70.
// Rules used:
//   a mod's drain is its base drain plus its rank;
//   in a slot of its own polarity the drain is halved, rounded up;
//   in a slot of another polarity it is raised by a quarter, rounded to the nearest whole;
//   an aura or stance has a negative drain: it adds capacity, doubled in a slot of its own polarity and cut by a
//   fifth (rounded to the nearest whole) in a slot of another polarity. [The two "other polarity" roundings are
//   from the wiki's description, not yet seen on a snapshot.]
//   capacity is the item's rank (to 40 for the few items that go that far; never less than the player's mastery rank,
//   to 30), doubled by a Catalyst or Reactor.
'use strict';

(function () {
  const POLARITY = { AP_ATTACK: 'Madurai', AP_DEFENSE: 'Vazarin', AP_TACTIC: 'Naramon', AP_POWER: 'Zenurik', AP_WARD: 'Unairu', AP_PRECEPT: 'Penjaga', AP_UMBRA: 'Umbra', AP_ANY: 'Any', AP_UNIVERSAL: '' };
  // Short marks for the polarities (the game draws symbols; these are letters people use for them).
  const MARK = { AP_ATTACK: 'V', AP_DEFENSE: 'D', AP_TACTIC: '—', AP_POWER: '=', AP_WARD: 'R', AP_PRECEPT: 'Y', AP_UMBRA: 'U', AP_ANY: '✱', AP_UNIVERSAL: '' };
  const PICKABLE = ['AP_ATTACK', 'AP_DEFENSE', 'AP_TACTIC', 'AP_POWER', 'AP_WARD', 'AP_PRECEPT', 'AP_UMBRA', 'AP_ANY'];
  // Extra slots after the eight mod slots, in the account file's order (see account.js EXTRA_LAYOUT).
  const EXTRA = { LongGuns: ['exilus'], Pistols: ['exilus'], SpaceGuns: ['exilus'], Melee: ['stance', 'exilus'], Suits: ['aura', 'exilus'] };

  function polarityName(p) { return POLARITY[p] || ''; }
  function polarityMark(p) { return MARK[p] || ''; }

  // 'match', 'mismatch' or 'neutral' for a mod of polarity modPol in a slot of polarity slotPol.
  // A slot without a polarity is neutral, also for an Omni mod. The Omni ("any") polarity matches every polarity, on
  // the slot or on the mod (owner, 2026-11-26: an Omni mod fits a slot of any polarity and the other way round, and a
  // slot with no polarity gives it nothing). Umbra stays apart, as before: Omni and Umbra do not match.
  function fit(slotPol, modPol) {
    if (!slotPol || slotPol === 'AP_UNIVERSAL' || !modPol || modPol === 'AP_UNIVERSAL') return 'neutral';
    if (slotPol === 'AP_ANY' || modPol === 'AP_ANY') return (slotPol === 'AP_ANY' ? modPol : slotPol) === 'AP_UMBRA' ? 'neutral' : 'match';
    return slotPol === modPol ? 'match' : 'mismatch';
  }

  // What a mod costs (positive) or gives (negative: an aura or stance) at a rank in a slot.
  // Returns { drain, fit } or null when the mod has no base drain.
  function drain(mod, rank, slotPol) {
    if (!mod || typeof mod.baseDrain !== 'number') return null;
    const size = Math.abs(mod.baseDrain) + Math.max(0, Number(rank) || 0);
    const how = fit(slotPol, mod.polarity);
    if (mod.baseDrain < 0) {
      const gives = how === 'match' ? size * 2 : how === 'mismatch' ? Math.round(size * 0.8) : size;
      return { drain: -gives, fit: how };
    }
    const costs = how === 'match' ? Math.ceil(size / 2) : how === 'mismatch' ? Math.round(size * 1.25) : size;
    return { drain: costs, fit: how };
  }

  // The capacity an item has before its aura or stance.
  function baseCapacity(rank, masteryRank, doubled) {
    const r = Math.max(0, Math.min(40, Number(rank) || 0), Math.min(30, Number(masteryRank) || 0));
    return doubled ? r * 2 : r;
  }

  // slots: [{ mod, rank, polarity }] (empty slots may be left out or have no mod).
  // Returns { total, used, remaining, bonus } as the upgrade screen shows them ("remaining/total").
  function capacity(opts) {
    let used = 0, bonus = 0;
    for (const s of (opts && opts.slots) || []) {
      const d = s && s.mod ? drain(s.mod, s.rank, s.polarity) : null;
      if (!d) continue;
      if (d.drain < 0) bonus -= d.drain; else used += d.drain;
    }
    const total = baseCapacity(opts && opts.rank, opts && opts.masteryRank, !opts || opts.doubled !== false) + bonus;
    return { total, used, remaining: total - used, bonus };
  }

  // The account file's slot polarities for one item -> the game's slots.
  // list: the item's Polarity entries [{ Slot, Value }]; they hold the slots Forma changed (a changed slot may be
  // listed as AP_UNIVERSAL: polarity removed). File slots 0-7 are the mod slots in REVERSE of the game's order
  // (file slot 0 is the game's slot 8), like the mods themselves; then the extra slots (see EXTRA).
  // Shown by the owner's AX-52 and Braton snapshots: with this order every green (halved) drain sits on a matching
  // slot. A slot the file does not list keeps the item's own polarity, which the file does not say: null here.
  // (2026-12-19) A companion has ten mod slots and a Necramech twelve, all of them in reverse (file slot 0 is the
  // game's last), with nothing after them (account.js `equipped`). An exalted item (SpecialItems) is laid out as the
  // thing it is: kind (its slot or category: 'Primary', 'Secondary', 'Melee', 'LongGuns', 'Pistols', 'Suits', or
  // 'body' for another body, 'companion' for a Hound or Kavat that is part of a Warframe), or { kind, stance: false }
  // for a melee one with no stance slot (Whipclaw, Shattered Lash, Landslide Fists, Shadow Clones: Exilus at 8). One
  // with no kind given keeps only its eight mod slots, as before.
  const MANY = { Sentinels: 10, KubrowPets: 10, MoaPets: 10, MechSuits: 12 };
  const KIND_OF = { Primary: 'LongGuns', Secondary: 'Pistols', LongGuns: 'LongGuns', Pistols: 'Pistols', Melee: 'Melee', Suits: 'Suits', body: 'Suits', companion: 'companion' };
  function layoutOf(category, kind) {
    if (category !== 'SpecialItems') return { slots: MANY[category] || 8, extra: EXTRA[category] || [] };
    const k = kind && typeof kind === 'object' ? kind : { kind };
    const as = KIND_OF[k.kind] || null;
    if (as === 'companion') return { slots: 10, extra: [] };
    if (as === 'Melee' && k.stance === false) return { slots: 8, extra: ['exilus'] };
    return { slots: 8, extra: as ? EXTRA[as] : [] };
  }
  function slotPolarities(list, category, kind) {
    const lay = layoutOf(category, kind), n0 = lay.slots;
    const out = { mods: new Array(n0).fill(null), exilus: null, stance: null, aura: null };
    const extra = lay.extra;
    for (const e of list || []) {
      const n = Number(e && e.Slot), v = e && e.Value;
      if (!Number.isInteger(n) || n < 0 || typeof v !== 'string' || !(v in POLARITY)) continue;
      if (n < n0) out.mods[n0 - 1 - n] = v;
      else if (extra[n - n0]) out[extra[n - n0]] = v;
    }
    return out;
  }

  // The item's own polarities (it comes with them; the wiki lists which, not on which slots) placed on the slots the
  // account file does not list. slots: the mod slots' polarities, null = not listed (the item's own or none);
  // own: the item's own polarities ['AP_ATTACK', ...]; modPols: the polarity of the mod in each slot ('' = none).
  // A player puts mods where they fit, so each own polarity goes first under a mod of that polarity, then on an empty
  // slot, then under a mod it does not change (no polarity), and only last under a mod of another polarity.
  // Returns { mods: [polarity or ''], placed: [slot indexes given an own polarity] }. A slot Forma changed may once
  // have carried an own polarity: the file does not say, so such a polarity is still placed (one too many).
  function placeOwn(slots, own, modPols) {
    const out = (slots || []).map(p => (p == null ? null : p)), placed = [];
    const left = (own || []).filter(p => p && p !== 'AP_UNIVERSAL');
    const mp = i => (modPols && modPols[i]) || '';
    const tiers = [
      (i, p) => mp(i) === p || (p === 'AP_ANY' && mp(i) && mp(i) !== 'AP_UMBRA' && mp(i) !== 'AP_UNIVERSAL') || (mp(i) === 'AP_ANY' && p !== 'AP_UMBRA'),
      i => modPols && modPols[i] == null,
      i => !mp(i) || mp(i) === 'AP_UNIVERSAL',
      () => true
    ];
    for (const ok of tiers) for (let k = 0; k < left.length; k++) {
      const i = out.findIndex((p, j) => p === null && ok(j, left[k]));
      if (i < 0) continue;
      out[i] = left[k]; placed.push(i); left.splice(k, 1); k--;
    }
    return { mods: out.map(p => p || ''), placed: placed.sort((a, b) => a - b) };
  }

  // A build on an item whose slot polarities are known but whose mods may go in any slot (the build planner):
  // o.pool = the mod slots' polarities (where they are does not matter), o.exilus = the Exilus slot's, o.mods = each
  // mod's polarity, o.exilusMod = the Exilus mod's, o.forma = Forma allowed. The pool's polarities go under the mods
  // they fit (placeOwn); with Forma, each mod still without a matching slot gets one Forma, as do the Exilus and (a
  // Warframe) the aura: o.aura = the aura slot's polarity, o.auraMod = the aura's.
  // Returns { mods: [slot polarity per mod], exilus, aura, forma: how many Forma }.
  function fitBuild(o) {
    const pool = ((o && o.pool) || []).filter(p => p && p !== 'AP_UNIVERSAL');
    const mp = ((o && o.mods) || []).map(p => p || '');
    const n = Math.max(8, mp.length, pool.length);
    const r = placeOwn(new Array(n).fill(null), pool, mp.concat(new Array(n - mp.length).fill(null)));
    const slots = r.mods.slice(0, mp.length);
    let forma = 0, ex = (o && o.exilus) || '', aura = (o && o.aura) || '';
    if (o && o.forma) {
      slots.forEach((s, i) => { const p = mp[i]; if (p && p !== 'AP_UNIVERSAL' && fit(s, p) !== 'match') { slots[i] = p; forma++; } });
      const p = o.exilusMod;
      if (p && p !== 'AP_UNIVERSAL' && fit(ex, p) !== 'match') { ex = p; forma++; }
      const a = o.auraMod;
      if (a && a !== 'AP_UNIVERSAL' && fit(aura, a) !== 'match') { aura = a; forma++; }
    }
    return { mods: slots, exilus: ex, aura, forma };
  }

  // The mods moved to the slots where they drain least, the slots' polarities staying as they are (the Warframe
  // build page's "Put mods on their best slots"). slotPols: each slot's polarity ('' = none); mods: what sits in each
  // slot now ({ mod, rank } or null). Exact (every arrangement is weighed, by subsets); between arrangements that
  // drain the same, the one that moves the fewest mods wins.
  // Returns { order: [for each slot, the index of the mod that goes there], moved, before, after (total drain) }.
  function bestSlots(slotPols, mods) {
    const list = (mods || []).slice(0, 10), n = list.length;
    const pol = i => ((slotPols || [])[i] && slotPols[i] !== 'AP_UNIVERSAL' ? slotPols[i] : '');
    const costOf = (j, i) => { const m = list[j], d = m && m.mod ? drain(m.mod, m.rank, pol(i)) : null; return d ? d.drain : 0; };
    // (Performance pass, 2026-12-18) Each mod's drain in each slot, worked out once (the walk below asked it n x 2^n
    // times); the same numbers, added in the same order.
    const table = list.map((_, j) => Array.from({ length: n }, (__, i) => costOf(j, i)));
    const cost = (j, i) => table[j][i];
    const full = (1 << n) - 1, best = new Array(full + 1).fill(Infinity), pick = new Array(full + 1).fill(-1);
    best[0] = 0;
    for (let mask = 0; mask < full; mask++) {
      if (best[mask] === Infinity) continue;
      let i = 0;
      for (let b = mask; b; b &= b - 1) i++;          // the next slot to fill is the number of mods placed so far
      for (let j = 0; j < n; j++) {
        if (mask & (1 << j)) continue;
        const to = mask | (1 << j), c = best[mask] + cost(j, i) + (j === i ? 0 : 1e-6);
        if (c < best[to]) { best[to] = c; pick[to] = j; }
      }
    }
    const order = new Array(n).fill(0);
    for (let mask = full, i = n - 1; i >= 0; i--) { order[i] = pick[mask]; mask &= ~(1 << pick[mask]); }
    const total = o => o.reduce((t, j, i) => t + cost(j, i), 0);
    return { order, moved: order.filter((j, i) => j !== i && (list[j] || list[i])).length, before: total(list.map((_, i) => i)), after: total(order) };
  }

  // The stance built into an exalted melee weapon (Exalted Blade, Valkyr's Talons with Hysteria, Iron Staff with Primal
  // Fury, Shadow Claws with Ravenous Wraith, Desert Wind with Serene Storm). DE's export has no such stance mods; the
  // wiki's stance table (stances.json) lists them under the weapon's own name as their class, or as the stance's name.
  // It sits in the weapon's stance slot on a matching polarity and cannot be taken out, so it always gives a rank 3
  // stance's capacity doubled: 10 (the owner, 2026-11-26: "built-in bespoke stances (with matching polarities) that
  // increase their capacity"). weaponName: "Exalted Prime Blade", "Valkyr Prime Talons" (Prime and Umbra are dropped).
  // Returns { name, capacity: 10, mod (a stand-in stance mod for capacity() and the build grid), rank: 3, polarity }
  // or null for a weapon with none (or when the table is not loaded).
  const BUILT_IN_STANCE_POLARITY = 'AP_ATTACK';
  // Built-in stances the wiki's table does not list: Titania's Diwata has its own (the owner, 2026-11-27).
  const BUILT_IN_UNLISTED = { Diwata: 'Diwata' };
  function builtInStance(weaponName, stances) {
    const base = String(weaponName || '').replace(/\b(Prime|Umbra)\b/g, '').replace(/\s+/g, ' ').trim();
    if (!base) return null;
    const table = Object.values(stances || {});
    if (table.length && BUILT_IN_UNLISTED[base] && !table.some(s => s && (s.class === base || s.name === base))) table.push({ name: BUILT_IN_UNLISTED[base], class: base });
    for (const s of table) {
      if (!s || s.conclaveOnly || s.stancelessStance || s.uniqueToWeapon || !(s.class === base || s.name === base)) continue;
      const words = 'Built into ' + base + ': it cannot be changed. Its polarity matches the slot, so it adds 10 capacity.';
      const mod = { name: s.name, uniqueName: '', type: 'STANCE', compatName: base, polarity: BUILT_IN_STANCE_POLARITY, baseDrain: -2, fusionLimit: 3, rarity: 'RARE', builtIn: true,
        levelStats: [0, 1, 2, 3].map(() => ({ stats: [words] })) };
      return { name: s.name, capacity: 10, mod, rank: 3, polarity: BUILT_IN_STANCE_POLARITY };
    }
    return null;
  }

  // An exalted melee weapon whose stance slot takes a normal stance of a weapon class (not a built-in one): Garuda's
  // Talons take claws stances (the owner's file holds Four Riders in that slot, 2026-11-26). Returns the stance mods'
  // compatName ('Claws') or null.
  function exaltedStanceClass(weaponName) {
    return /^Garuda (Prime )?Talons$/.test(String(weaponName || '')) ? 'Claws' : null;
  }

  // The Forma planner (plan 27 item 3, s50; roadmap D1): one item that carries several builds. Finds the polarity
  // for each slot that lets every build fit its capacity with the fewest Forma. Each build keeps its mods in the
  // slots they are in (nothing is moved).
  //   o.base: the capacity before an aura or stance (baseCapacity(...)).
  //   o.start: { slot id: polarity now ('' none) }; a slot not listed has none.
  //   o.builds: [{ name, slots: [{ slot, mod: { baseDrain, polarity }, rank }] }].
  // A slot may keep its polarity or take the polarity of a mod that one of the builds has in it (one Forma; an Umbra
  // polarity is an Umbra Forma, counted in `umbra` as well). Among layouts with the same Forma count, the one that
  // leaves the most room in its tightest build wins.
  // Returns { ok: true, forma, umbra, layout, changes: [{ slot, from, to }], builds: [{ name, used, total, remaining }] },
  // or { ok: false, alone: [{ name, fits }] }: no layout fits them all; `fits` says whether that build could fit by
  // itself with every slot matching its own mods. `partial: true` when the search was cut short (very many slots).
  function sharedLayout(o) {
    const base = Number(o && o.base) || 0, start = (o && o.start) || {}, builds = ((o && o.builds) || []).filter(b => b && Array.isArray(b.slots));
    const ids = [];
    for (const b of builds) for (const s of b.slots) if (s && s.slot != null && s.mod && typeof s.mod.baseDrain === 'number' && ids.indexOf(s.slot) < 0) ids.push(s.slot);
    const now = id => start[id] || '';
    const room = layout => builds.map(b => {
      let used = 0, bonus = 0;
      for (const s of b.slots) { const d = s && s.mod ? drain(s.mod, s.rank, layout[s.slot] == null ? now(s.slot) : layout[s.slot]) : null; if (!d) continue; if (d.drain < 0) bonus -= d.drain; else used += d.drain; }
      return { name: b.name || '', used, total: base + bonus, remaining: base + bonus - used };
    });
    const choices = ids.map(id => {
      const list = [now(id)];
      for (const b of builds) for (const s of b.slots) { const p = s && s.slot === id && s.mod ? s.mod.polarity : ''; if (p && p !== 'AP_UNIVERSAL' && p !== 'AP_ANY' && list.indexOf(p) < 0) list.push(p); }
      return list;
    });
    let best = null, leaves = 0, partial = false;
    const layout = {};
    // (Performance pass, 2026-12-18) At a full layout every slot's drain is one of a few, known before the walk: each
    // build's slots get their drain for every polarity their slot is tried with, worked out once (the walk worked them
    // out again at every layout it reached, up to 300,000). The room is added up from them in the same order, and
    // room() itself still gives the answer's numbers.
    const at = {};
    ids.forEach((id, i) => { at[id] = i; });
    const cur = new Array(ids.length).fill(0);
    const pre = builds.map(b => b.slots.filter(sl => sl && sl.mod).map(sl => {
      const i = Object.prototype.hasOwnProperty.call(at, sl.slot) ? at[sl.slot] : -1;
      const val = p => { const d = drain(sl.mod, sl.rank, p); return d ? d.drain : null; };
      return i < 0 ? { i, v: val(now(sl.slot)) } : { i, vals: choices[i].map(val) };
    }));
    const tightNow = () => {
      let tight = Infinity;
      for (const list of pre) {
        let used = 0, bonus = 0;
        for (const e of list) { const v = e.i < 0 ? e.v : e.vals[cur[e.i]]; if (v == null) continue; if (v < 0) bonus -= v; else used += v; }
        tight = Math.min(tight, base + bonus - used);
      }
      return tight;
    };
    const walk = (i, cost) => {
      if (best && cost > best.forma) return;
      if (leaves > 300000) { partial = true; return; }
      if (i === ids.length) {
        leaves++;
        const tight = tightNow();
        if (tight < 0) return;
        if (!best || cost < best.forma || tight > best.tight) best = { forma: cost, tight, layout: Object.assign({}, layout), builds: room(layout) };
        return;
      }
      for (let c = 0; c < choices[i].length; c++) { const p = choices[i][c]; layout[ids[i]] = p; cur[i] = c; walk(i + 1, cost + (p === now(ids[i]) ? 0 : 1)); }
      delete layout[ids[i]];
    };
    walk(0, 0);
    if (!best) {
      // Could each build fit by itself, every slot matching its own mod?
      const alone = builds.map(b => {
        const own = {};
        for (const s of b.slots) if (s && s.mod && s.mod.polarity && s.mod.polarity !== 'AP_UNIVERSAL' && s.mod.polarity !== 'AP_ANY') own[s.slot] = s.mod.polarity;
        let used = 0, bonus = 0;
        for (const s of b.slots) { const d = s && s.mod ? drain(s.mod, s.rank, own[s.slot] || now(s.slot)) : null; if (!d) continue; if (d.drain < 0) bonus -= d.drain; else used += d.drain; }
        return { name: b.name || '', fits: used <= base + bonus };
      });
      return { ok: false, alone, partial };
    }
    const changes = ids.filter(id => best.layout[id] !== now(id)).map(id => ({ slot: id, from: now(id), to: best.layout[id] }));
    return { ok: true, forma: best.forma, umbra: changes.filter(c => c.to === 'AP_UMBRA').length, layout: best.layout, changes, builds: best.builds, partial };
  }

  // (Wave G [56], plan 27 item 3, 2026-12-18) The Forma planner with mods free to move between the mod slots (m0, m1,
  // ...): in the game a mod can go in any mod slot, so what counts there is how many slots carry each polarity, not
  // which. The Exilus, stance and aura slots keep their mods, as in sharedLayout.
  //   o: as sharedLayout's (base, start, builds), and o.slots: how many mod slots (8 by default).
  // Searches by the number of Forma (0, 1, 2, ...): which polarities to give up on the mod slots and which to put on
  // (each change one Forma), every build's mods then placed where they drain least (bestSlots); the first count at
  // which every build fits wins, and among those the layout with the most room in its tightest build; the slots that
  // change are the ones where the most builds already hold a mod of the new polarity, and each build's mods move as
  // little as they can on that layout (bestSlots). Returns sharedLayout's answer plus, per build, `moves: [{ from, to }]` (slot ids) and
  // `order` (for each mod slot, the slot its mod comes from, or null), and `moved` (all moves added up).
  function sharedLayoutMoving(o) {
    const base = Number(o && o.base) || 0, start = (o && o.start) || {}, builds = ((o && o.builds) || []).filter(b => b && Array.isArray(b.slots));
    const isMod = id => /^m\d+$/.test(String(id)), idx = id => Number(String(id).slice(1));
    let n = Math.max(1, Number(o && o.slots) || 8);
    for (const b of builds) for (const s of b.slots) if (s && isMod(s.slot)) n = Math.max(n, idx(s.slot) + 1);
    n = Math.min(n, 10);
    const now = id => start[id] || '', clean = p => (p && p !== 'AP_UNIVERSAL' ? p : '');
    const startMods = Array.from({ length: n }, (_, i) => clean(now('m' + i)));
    // Each build: its mods in mod-slot order (null where empty) and its fixed slots.
    const prep = builds.map(b => {
      const mods = new Array(n).fill(null), fixed = [];
      for (const s of b.slots) { if (!s || !s.mod || typeof s.mod.baseDrain !== 'number') continue; if (isMod(s.slot)) mods[idx(s.slot)] = { mod: s.mod, rank: s.rank }; else fixed.push(s); }
      return { name: b.name || '', mods, fixed };
    });
    const fixedIds = [];
    for (const b of prep) for (const s of b.fixed) if (fixedIds.indexOf(s.slot) < 0) fixedIds.push(s.slot);
    const fixedChoices = fixedIds.map(id => {
      const list = [now(id)];
      for (const b of prep) for (const s of b.fixed) { const p = s.slot === id ? s.mod.polarity : ''; if (p && p !== 'AP_UNIVERSAL' && p !== 'AP_ANY' && list.indexOf(p) < 0) list.push(p); }
      return list;
    });
    const fixedRoom = (b, layout) => { let used = 0, bonus = 0; for (const s of b.fixed) { const d = drain(s.mod, s.rank, layout[s.slot] == null ? now(s.slot) : layout[s.slot]); if (!d) continue; if (d.drain < 0) bonus -= d.drain; else used += d.drain; } return { used, bonus }; };
    // The polarities the mod slots could take: those of the builds' mods there.
    const wants = [];
    for (const b of prep) for (const m of b.mods) { const p = m && m.mod.polarity; if (p && p !== 'AP_UNIVERSAL' && p !== 'AP_ANY' && wants.indexOf(p) < 0) wants.push(p); }
    // The least a build's mods drain on a set of polarities (order does not matter): kept per build and set.
    const kept = prep.map(() => new Map());
    const least = (bi, pols) => { const key = pols.slice().sort().join(','); const k = kept[bi]; if (k.has(key)) return k.get(key); const v = bestSlots(pols, prep[bi].mods).after; k.set(key, v); return v; };
    const counts = arr => { const m = new Map(); for (const p of arr) m.set(p, (m.get(p) || 0) + 1); return m; };
    const startCount = counts(startMods), startVals = Array.from(startCount.keys());
    // Every multiset of size k from vals with at most cap[v] of each (cap undefined: no limit).
    const multisets = (vals, k, cap) => {
      const out = [], cur = [];
      const go = (i, left) => { if (left === 0) { out.push(cur.slice()); return; } if (i >= vals.length) return; const most = Math.min(left, cap ? cap.get(vals[i]) || 0 : left); for (let c = most; c >= 0; c--) { for (let j = 0; j < c; j++) cur.push(vals[i]); go(i + 1, left - c); cur.length -= c; } };
      go(0, k); return out;
    };
    let evals = 0, partial = false, best = null;
    const fixedLayouts = [];
    const walkFixed = (i, layout, cost) => { if (i === fixedIds.length) { fixedLayouts.push({ layout: Object.assign({}, layout), cost }); return; } for (const p of fixedChoices[i]) { layout[fixedIds[i]] = p; walkFixed(i + 1, layout, cost + (p === now(fixedIds[i]) ? 0 : 1)); } };
    walkFixed(0, {}, 0);
    for (let total = 0; total <= n + fixedIds.length && !best; total++) {
      for (const fl of fixedLayouts) {
        const k = total - fl.cost;
        if (k < 0 || k > n) continue;
        const gives = multisets(startVals, k, startCount), adds = k ? multisets(wants, k) : [[]];
        for (const give of gives) for (const add of adds) {
          if (add.some(p => give.indexOf(p) >= 0)) continue;   // giving a polarity up only to put it back
          if (++evals > 60000) { partial = true; break; }
          const left = startMods.slice();
          for (const p of give) left.splice(left.indexOf(p), 1);
          const pols = left.concat(add);
          let tight = Infinity;
          const rooms = prep.map((b, bi) => { const f = fixedRoom(b, fl.layout), used = least(bi, pols) + f.used, total2 = base + f.bonus; tight = Math.min(tight, total2 - used); return { used, total: total2 }; });
          if (tight < 0) continue;
          if (!best || tight > best.tight) best = { forma: total, tight, give, add, fixed: fl.layout, rooms };
        }
        if (partial) break;
      }
      if (partial) break;
    }
    if (!best) {
      const alone = prep.map(b => { const pols = b.mods.map(m => (m && m.mod.polarity && m.mod.polarity !== 'AP_ANY' ? clean(m.mod.polarity) : '')); const f = { used: 0, bonus: 0 };
        for (const s of b.fixed) { const d = drain(s.mod, s.rank, clean(s.mod.polarity) && s.mod.polarity !== 'AP_ANY' ? s.mod.polarity : now(s.slot)); if (!d) continue; if (d.drain < 0) f.bonus -= d.drain; else f.used += d.drain; }
        return { name: b.name, fits: bestSlots(pols, b.mods).after + f.used <= base + f.bonus }; });
      return { ok: false, alone, partial, moving: true };
    }
    // Which slots change: for each polarity put on, a slot carrying one the plan gives up, where the most builds
    // already hold a mod of the new polarity (so fewer mods move).
    const layoutMods = startMods.slice(), free = best.give.slice(), changedAt = [];
    for (const p of best.add) {
      let pick = -1, score = -1;
      for (let i = 0; i < n; i++) {
        if (changedAt.indexOf(i) >= 0 || free.indexOf(startMods[i]) < 0) continue;
        const sc = prep.filter(b => b.mods[i] && b.mods[i].mod.polarity === p).length;
        if (sc > score) { score = sc; pick = i; }
      }
      free.splice(free.indexOf(startMods[pick]), 1); layoutMods[pick] = p; changedAt.push(pick);
    }
    const layout = Object.assign({}, best.fixed);
    for (let i = 0; i < n; i++) layout['m' + i] = layoutMods[i];
    const changes = Object.keys(layout).filter(id => layout[id] !== now(id)).map(id => ({ slot: id, from: now(id), to: layout[id] }));
    let moved = 0;
    const out = prep.map((b, bi) => {
      const r = bestSlots(layoutMods, b.mods), moves = [], order = r.order.map(j => (b.mods[j] ? j : null));
      r.order.forEach((j, i) => { if (j !== i && b.mods[j]) moves.push({ from: 'm' + j, to: 'm' + i }); });
      moved += moves.length;
      return { name: b.name, used: best.rooms[bi].used, total: best.rooms[bi].total, remaining: best.rooms[bi].total - best.rooms[bi].used, moves, order };
    });
    return { ok: true, forma: best.forma, umbra: changes.filter(c => c.to === 'AP_UMBRA').length, layout, changes, builds: out, moved, partial, moving: true };
  }

  const api = { builtInStance, exaltedStanceClass, POLARITY, PICKABLE, polarityName, polarityMark, fit, drain, baseCapacity, capacity, slotPolarities, placeOwn, fitBuild, bestSlots, sharedLayout, sharedLayoutMoving };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonCapacity = api;
})();
