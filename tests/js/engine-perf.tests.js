// Tests for the performance pass (2026-12-18): the engine keeps what it worked out once (a mod's reading per rank, a
// kit's triggers, an ability's base duration, a player's own mission lengths, a slot's drain in the Forma planner) or
// works it out once per call. Each answer is compared with the one worked out afresh, or with the function as it was
// before the pass (copied below from master 3e7862a, renamed ref...), over made-up mods, kits, missions and builds
// drawn from a seeded random list. Sends nothing anywhere.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('performance pass: ' + name, fn);
  const W = window.PantheonWeapon, C = window.PantheonCapacity, F = window.PantheonFarmTime, S = window.PantheonSustain, U = window.PantheonUptime;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = list => list[Math.floor(rnd() * list.length)];

  // ---- The functions as they were (master 3e7862a), with the helpers they used ----
  const drain = C.drain;
  const key = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const modeOf = F.modeOf;
  const median = list => { const s = list.filter(v => v > 0).sort((a, b) => a - b); if (!s.length) return null; const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
  const isEndless = mode => !!(F.TYPICAL[mode] && F.TYPICAL[mode].reward);
  function refBestSlots(slotPols, mods) {
    const list = (mods || []).slice(0, 10), n = list.length;
    const pol = i => ((slotPols || [])[i] && slotPols[i] !== 'AP_UNIVERSAL' ? slotPols[i] : '');
    const cost = (j, i) => { const m = list[j], d = m && m.mod ? drain(m.mod, m.rank, pol(i)) : null; return d ? d.drain : 0; };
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

  function refSharedLayout(o) {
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
    const walk = (i, cost) => {
      if (best && cost > best.forma) return;
      if (leaves > 300000) { partial = true; return; }
      if (i === ids.length) {
        leaves++;
        const r = room(layout), tight = Math.min.apply(null, r.map(x => x.remaining).concat([Infinity]));
        if (tight < 0) return;
        if (!best || cost < best.forma || tight > best.tight) best = { forma: cost, tight, layout: Object.assign({}, layout), builds: r };
        return;
      }
      for (const p of choices[i]) { layout[ids[i]] = p; walk(i + 1, cost + (p === now(ids[i]) ? 0 : 1)); }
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

  function refOwnLength(missions, place) {
    if (!place || !Array.isArray(missions) || !missions.length) return null;
    const endless = isEndless(place.mode);
    const one = m => {
      if (!m || m.outcome !== 'succeeded' || !(m.durationMs > 0)) return 0;
      if (!endless) return m.durationMs;
      const n = m.endless && Array.isArray(m.endless.rotations) ? m.endless.rotations.length : 0;
      return n > 0 ? m.durationMs / n : 0;
    };
    const atNode = missions.filter(m => m && key(m.name) === key(place.node) && (!m.planet || key(m.planet) === key(place.planet)) && !m.steelPath).map(one).filter(Boolean);
    if (atNode.length) return { ms: median(atNode), from: 'node', runs: atNode.length };
    const ofType = missions.filter(m => m && modeOf(m) === place.mode && !m.steelPath && !m.fissure).map(one).filter(Boolean);
    if (ofType.length >= 2) return { ms: median(ofType), from: 'type', runs: ofType.length };
    return null;
  }

  function refOwnFissure(missions) {
    const runs = (missions || []).filter(m => m && m.fissure && m.outcome === 'succeeded' && m.durationMs > 0).map(m => m.durationMs);
    return runs.length ? { ms: median(runs), runs: runs.length } : null;
  }

  // ---- Made-up Forma planner builds ----
  const POL = ['AP_ATTACK', 'AP_DEFENSE', 'AP_TACTIC', 'AP_POWER', 'AP_WARD', 'AP_UMBRA', 'AP_ANY', 'AP_UNIVERSAL', ''];
  const mod = drainNow => ({ baseDrain: drainNow, polarity: pick(POL), fusionLimit: 10 });
  T('bestSlots: the same order, moves and drains as before, over 300 made-up slot rows (empty slots, any and Umbra polarities, auras)', () => {
    for (let k = 0; k < 300; k++) {
      const n = 1 + Math.floor(rnd() * 10), pols = Array.from({ length: n }, () => pick(POL));
      const mods = Array.from({ length: n }, () => (rnd() < 0.2 ? null : { mod: mod(rnd() < 0.1 ? -(2 + Math.floor(rnd() * 5)) : 2 + Math.floor(rnd() * 12)), rank: Math.floor(rnd() * 11) }));
      if (!same(C.bestSlots(pols, mods), refBestSlots(pols, mods))) return false;
    }
    return true;
  });
  T('sharedLayout: the same layout, Forma count, changes and room as before, over 80 made-up sets of builds (fitting, not fitting, cut short)', () => {
    const IDS = ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'exilus', 'aura', 3];
    let fits = 0, not = 0;
    for (let k = 0; k < 80; k++) {
      const ids = IDS.slice(0, 3 + Math.floor(rnd() * 6)), builds = [];
      for (let b = 0, nb = 1 + Math.floor(rnd() * 3); b < nb; b++) builds.push({ name: 'Build ' + b, slots: ids.filter(() => rnd() < 0.85).map(id => ({ slot: id, mod: id === 'aura' ? mod(-(3 + Math.floor(rnd() * 5))) : rnd() < 0.05 ? { name: 'no drain' } : mod(2 + Math.floor(rnd() * 12)), rank: Math.floor(rnd() * 11) })) });
      const start = {};
      for (const id of ids) if (rnd() < 0.4) start[id] = pick(POL.slice(0, 6));
      const o = { base: 30 + Math.floor(rnd() * 60), start, builds };
      const a = C.sharedLayout(o), r = refSharedLayout(o);
      if (!same(a, r)) return false;
      if (a.ok) fits++; else not++;
    }
    return fits > 5 && not > 5;
  });

  // ---- Made-up missions ----
  const NODES = [['Probe', 'Mars'], ['Testa', 'Ceres'], ['Hollow', 'Venus'], ['Spire', 'Eris']];
  const TYPES = ['MT_CAPTURE', 'MT_SURVIVAL', 'MT_EXTERMINATION', 'MT_DEFENSE', 'MT_INTEL'];
  const missions = n => Array.from({ length: n }, () => { const [name, planet] = pick(NODES); return { name, planet: rnd() < 0.1 ? '' : planet, missionType: pick(TYPES), outcome: rnd() < 0.85 ? 'succeeded' : 'failed',
    durationMs: rnd() < 0.05 ? 0 : 60000 + Math.floor(rnd() * 900000), fissure: rnd() < 0.2, steelPath: rnd() < 0.1, endless: rnd() < 0.4 ? { rotations: new Array(1 + Math.floor(rnd() * 4)).fill('A') } : null }; });
  const places = ['Probe, Mars (Capture)', 'Testa, Ceres (Survival)', 'Hollow, Venus (Exterminate)', 'Spire, Eris (Defense)', 'Nowhere, Pluto (Spy)'].map(F.placeOf);
  T('your own mission lengths: the same as before for every place, asked once, asked again, and after the list grows or is replaced', () => {
    for (let k = 0; k < 40; k++) {
      const list = missions(Math.floor(rnd() * 60));
      for (let ask = 0; ask < 2; ask++) for (const p of places) if (!same(F.ownLength(list, p), refOwnLength(list, p))) return false;
      if (!same(F.ownFissure(list), refOwnFissure(list))) return false;
      list.push(...missions(3));                                    // the same list, grown
      for (const p of places) if (!same(F.ownLength(list, p), refOwnLength(list, p))) return false;
      if (!same(F.ownFissure(list), refOwnFissure(list))) return false;
      list[0] = missions(1)[0];                                     // its newest mission replaced
      for (const p of places) if (!same(F.ownLength(list, p), refOwnLength(list, p))) return false;
      if (!same(F.ownFissure(list), refOwnFissure(list))) return false;
    }
    return F.ownLength([], places[0]) === null && F.ownFissure([]) === null && F.ownFissure(null) === null;
  });

  // ---- Made-up mods ----
  const LINES = ['+165% Damage', '+90% Multishot', '+60% <DT_FIRE_COLOR>Heat', '+120% Critical Chance', '-30% Reload Speed', '+40% Status Chance', '+15% Fire Rate',
    'On Kill:\n+60% Critical Chance for 20s. Stacks up to 2x.', '+30% Critical Chance when Aiming', 'On Headshot:\n+100% Damage', 'a line no rule reads'];
  const madeUp = k => ({ name: 'Made Up ' + k, uniqueName: '/Test/Perf/Mod' + k, levelStats: Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({ stats: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => pick(LINES)) })) });
  T('modEffects: the kept reading is the same as a fresh one at every rank, a caller changing its copy changes nothing after, and new text is read again', () => {
    for (let k = 0; k < 120; k++) {
      const m = madeUp(k), n = m.levelStats.length;
      for (let r = -1; r <= n; r++) {
        const first = W.modEffects(m, r), again = W.modEffects(m, r), fresh = W.modEffects(JSON.parse(JSON.stringify(m)), r);
        if (!same(first, again) || !same(first, fresh)) return false;
        first.always.push({ stat: 'damage', value: 9 }); first.conditional.forEach(c => c.effects.push({ stat: 'damage', value: 9 })); if (again.always[0]) again.always[0].value = -1;
        if (!same(W.modEffects(m, r), fresh)) return false;
      }
    }
    const m = { name: 'Changing', uniqueName: '/Test/Perf/Changing', levelStats: [{ stats: ['+100% Damage'] }] };
    const before = W.modEffects(m, 0);
    m.levelStats[0].stats = ['+50% Multishot'];
    const after = W.modEffects(m, 0);
    return before.always[0].stat === 'damage' && after.always[0].stat === 'multishot' && after.always.length === 1;
  });

  // ---- A made-up kit ----
  const row = (field, label, values, unit, scalesWith, extra) => Object.assign({ field, label, values, unit, scalesWith }, extra || {});
  const table = {
    frames: { Kitframe: { type: 'Warframe', abilities: ['Spark', 'Shell', 'Mend', 'Blade'] } },
    abilities: {
      Spark: { cost: 25, stats: [row('energy', null, [25], '', 'efficiency'), row('damage', 'Damage', [100, 200, 300, 400], '', 'strength', { damageTypes: ['Electricity'] })] },
      Shell: { cost: 50, stats: [row('energy', null, [50], '', 'efficiency'), row('duration', null, [10, 12, 15, 20], 's', 'duration')] },
      Mend: { cost: 75, stats: [row('energy', null, [75], '', 'efficiency'), row('heal', 'Heal', [50, 75, 100, 150], '%', 'strength')] },
      Blade: { cost: 25, channelled: true, exalted: ['Test Blade'], stats: [row('energy', null, [25], '', 'efficiency')] },
      Gift: { cost: 50, stats: [row('energy', null, [50], '', 'efficiency'), row('duration', 'Buff duration', [8, 10, 12, 15], 's', 'duration'), row('damage', 'Damage', [50], '', 'strength', { damageTypes: ['Toxin'] })] }
    },
    weapons: { 'Test Blade': { slot: 'melee', attacks: [{ damage: { Slash: 100, Heat: 50 } }] } }
  };
  const plain = met => ({ keys: [...met.keys].sort(), statuses: [...met.statuses].sort(), abilityStatuses: [...met.abilityStatuses].sort(), why: met.why });
  T('kitTriggers: the kept answer is the same as one worked out on a copy of the table, for each Helminth choice, weapons and switches', () => {
    const kits = [{}, { helminth: { ability: 'Gift', slot: 2 } }, { helminth: { ability: 'Gift', slot: 4 } }, { weapons: [{ name: 'Test Gun', statuses: ['Viral'], melee: false }] },
      { companion: true, operator: false }, { exaltedStatuses: ['Radiation'] }];
    for (let ask = 0; ask < 2; ask++) for (const k of kits) {
      const kept = S.kitTriggers(Object.assign({ table, frame: 'Kitframe' }, k)), fresh = S.kitTriggers(Object.assign({ table: JSON.parse(JSON.stringify(table)), frame: 'Kitframe' }, k));
      if (!same(plain(kept), plain(fresh))) return false;
    }
    const gift = S.kitTriggers({ table, frame: 'Kitframe', helminth: { ability: 'Gift', slot: 2 } }), none = S.kitTriggers({ table, frame: 'Kitframe' });
    return gift.abilityStatuses.has('Toxin') && !none.abilityStatuses.has('Toxin') && gift !== none;
  });
  T('abilityNeed: the same need as worked out on a copy of the ability, for every ability, Duration and want', () => {
    for (const name of Object.keys(table.abilities)) for (const dur of [0, 0.5, 1.3]) for (const want of ['auto', 'cast']) {
      const stats = { duration: dur, efficiency: 0.3, strength: 0.2 };
      const a = U.abilityNeed(Object.assign({ name }, table.abilities[name]), stats, { want }), b = U.abilityNeed(JSON.parse(JSON.stringify(Object.assign({ name }, table.abilities[name]))), stats, { want });
      if (!same(a, b)) return false;
    }
    return U.abilityNeed(Object.assign({ name: 'Shell' }, table.abilities.Shell), {}, {}).duration > 0;
  });
})(window.PantheonTest);
