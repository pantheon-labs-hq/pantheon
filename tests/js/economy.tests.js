// Tests for a loadout's survival and resource economy and what each slot adds (app/js/engine/economy.js, s57). A
// stand-in Warframe (the planner tests' Testframe with Roar) and three made-up sustain entries in DE's wording as the
// sweep reads it. Event rates are the uptime engine's BASELINE: 2 Energy Orbs and 3 Health Orbs a minute, the companion
// acting 10 times a minute; an Energy Orb gives 25, a Health Orb 50.
'use strict';

(function (T) {
  const E = window.PantheonEconomy;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps == null ? 1e-6 : eps);
  const row = (field, label, values, unit, scalesWith) => ({ field, label, values, unit, scalesWith });
  const table = { frames: { Testframe: { type: 'Warframe', abilities: ['Roar'] } }, abilities: { Roar: { frame: 'Rhino', key: 3, cost: 75, description: 'Roar.', stats: [
    row('energy', null, [75], '', 'efficiency'), row('strength', null, [10, 15, 25, 50], '%', 'strength'), row('range', null, [15, 20, 22, 25], 'm', 'range'), row('duration', null, [30], 's', 'duration')] } } };
  const frameRow = { name: 'Testframe', rank30: { health: 300, shield: 300, armor: 300, energy: 150, sprint: 1 } };
  const entries = [
    { id: 'eq', name: 'Equilibrium', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'energy-pickup', general: true },
      gives: [{ resource: 'energy', amount: 110, unit: 'percent', from: 'Health pickup' }, { resource: 'health', amount: 110, unit: 'percent', from: 'Energy pickup' }] },
    { id: 'sd', name: 'Synth Deconstruct', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'companion', general: false },
      gives: [{ resource: 'orb', orb: 'health', amount: 25, unit: 'orb-chance' }] },
    { id: 'md', name: 'Medi-Ray', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'companion', general: false },
      gives: [{ resource: 'health', amount: 12, unit: 'percent-max' }] },
    // (s57) Made-up shield and Overguard entries: a companion that restores 50 shields, one that grants 100 Overguard, and
    // an Augur-like mod that turns 40% of the energy spent into shields.
    { id: 'sb', name: 'Shield Boost Test', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'companion', general: false },
      gives: [{ resource: 'shield', amount: 50, unit: 'flat' }] },
    { id: 'og', name: 'Guard Test', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'companion', general: false },
      gives: [{ resource: 'overguard', amount: 100, unit: 'flat' }] },
    { id: 'au', name: 'Augur Test', kind: 'mod', scope: 'self', settled: true, trigger: { key: 'always', general: true },
      gives: [{ resource: 'shield', amount: 40, unit: 'convert', from: 'Energy spent' }] },
    // So much for each energy point spent (Molt Reconstruct's wording), and an ability's Overguard pool (Iron Skin's).
    { id: 'mr', name: 'Per Point Test', kind: 'arcane', scope: 'self', settled: true, trigger: { key: 'energy-spent', general: false },
      gives: [{ resource: 'health', amount: 6, unit: 'convert', from: 'Energy spent (per point)' }] },
    { id: 'rs', name: 'Roar', kind: 'ability', frame: 'Testframe', scope: 'self', settled: true, trigger: { key: 'ability-active', general: false },
      gives: [{ resource: 'overguard', amount: 1200, unit: 'flat' }] }
  ];
  const ctx = extra => Object.assign({ table, frame: 'Testframe', frameRow, entries }, extra || {});
  const mod = name => ({ mod: { name, uniqueName: '/Mods/' + name, levelStats: [{ stats: [] }] }, rank: 0 });

  T('economy: a bare loadout gets 3 Health Orbs a minute (2.5 health a second) and 2 Energy Orbs (0.833 energy a second), and the planner\'s survival', () => {
    const r = E.measure(ctx(), {});
    return near(r.health, 2.5) && near(r.energy, 50 / 60) && near(r.survival, 1200) && r.healthSources.length === 1;
  });

  T('economy: Equilibrium turns the 3 Health Orbs into 110% of 50 energy each (2.75 a second) and the 2 Energy Orbs into 110% of 25 health each (0.917 a second)', () => {
    const r = E.measure(ctx(), { mods: [mod('Equilibrium')] });
    return near(r.energy, 50 / 60 + 2.75) && near(r.health, 2.5 + 1.1 * 25 * 2 / 60);
  });

  T('economy: the chain: Synth Deconstruct on the companion adds 2.5 Health Orbs a minute (25% of 10), which are health on their own and energy through Equilibrium; taking it out shows both on its bar, and Equilibrium\'s bar holds all the energy it makes', () => {
    const c = ctx({ companionMods: ['Synth Deconstruct'] }), b = { mods: [mod('Equilibrium')] };
    const r = E.measure(c, b);
    const s = E.slotShares(c, b, [{ key: 'mod0', name: 'Equilibrium' }, { key: 'comp0', name: 'Synth Deconstruct', page: 'slot0' }]);
    const eq = s.list[0], sd = s.list[1];
    const orbs = 5.5, energy = 50 / 60 + 1.1 * 50 * orbs / 60, health = orbs * 50 / 60 + 1.1 * 25 * 2 / 60;
    return near(r.energy, energy) && near(r.health, health)
      && near(sd.energy, 1.1 * 50 * 2.5 / 60) && near(sd.health, 2.5 * 50 / 60) && sd.page === 'slot0'
      && near(eq.energy, 1.1 * 50 * orbs / 60) && near(eq.health, 1.1 * 25 * 2 / 60) && near(eq.energyShare, eq.energy / energy);
  });

  T('economy: a share of the maximum a second counts for as long as it lasts after each trigger (12% of 300 health a second for 3 s, 10 times a minute: 18 a second), and never for more than all the time', () => {
    const with3s = seconds => ctx({ companionMods: ['Medi-Ray'], entries: entries.map(e => (e.name === 'Medi-Ray' ? Object.assign({}, e, { duration: seconds, gives: [Object.assign({ rate: true }, e.gives[0])] }) : e)) });
    return near(E.measure(with3s(3), {}).health - 2.5, 0.12 * 300 * 0.5) && near(E.measure(with3s(20), {}).health - 2.5, 0.12 * 300);
  });
  T('economy: a companion mod only counts with a companion: Medi-Ray heals 12% of 300 health each of 10 times a minute (6 a second) when it is on the companion, nothing when it is not', () => {
    const on = E.measure(ctx({ companionMods: ['Medi-Ray'] }), {}), off = E.measure(ctx(), {});
    return near(on.health - off.health, 0.12 * 300 * 10 / 60) && near(off.health, 2.5);
  });

  T('economy: a slot that adds nothing shows 0; `without` takes out the slot asked for and leaves the build it was given alone', () => {
    const b = { mods: [mod('Equilibrium'), mod('Nothing At All')], shards: [{ colour: 'Violet', stat: 'Energy from Health pickups' }] };
    const s = E.slotShares(ctx(), b, [{ key: 'mod1', name: 'Nothing At All' }]);
    const w = E.without(ctx(), b, 'shard0'), m = E.without(ctx(), b, 'mod0');
    return near(s.list[0].energy, 0) && near(s.list[0].health, 0) && s.list[0].energyShare === 0
      && w.build.shards.length === 0 && b.shards.length === 1 && m.build.mods[0] === null && b.mods[0] !== null;
  });

  // Shields and Overguard (s57, the owner: "Shields and overguard").
  T('economy: shields recharge on their own (15 + 5% of 300 = 30 a second) for the quarter of the time out of fire: 7.5 a second; no Overguard', () => {
    const r = E.measure(ctx(), {});
    return near(r.shield, 7.5) && r.shieldSources.length === 1 && /recharge/i.test(r.shieldSources[0].name) && near(r.overguard, 0) && near(r.maxShield, 300);
  });
  T('economy: a companion that restores 50 shields 10 times a minute adds 8.33 shields a second, and its bar shows it', () => {
    const c = ctx({ companionMods: ['Shield Boost Test'] });
    const r = E.measure(c, {}), s = E.slotShares(c, {}, [{ key: 'comp0', name: 'Shield Boost Test' }]);
    return near(r.shield, 7.5 + 50 * 10 / 60) && near(s.list[0].shield, 50 * 10 / 60) && near(s.list[0].shieldShare, (50 * 10 / 60) / r.shield) && near(s.list[0].health, 0);
  });
  T('economy: Overguard gained a second is counted on its own: 100 ten times a minute is 16.7 a second, and only that slot holds it', () => {
    const c = ctx({ companionMods: ['Guard Test', 'Medi-Ray'] });
    const r = E.measure(c, {}), s = E.slotShares(c, {}, [{ key: 'comp0', name: 'Guard Test' }, { key: 'comp1', name: 'Medi-Ray' }]);
    return near(r.overguard, 100 * 10 / 60) && near(s.list[0].overguard, 100 * 10 / 60) && near(s.list[0].overguardShare, 1) && near(s.list[1].overguard, 0) && near(r.shield, 7.5);
  });
  T('economy: 40% of the energy spent becomes shields: Roar kept up spends 75 every 30 s (150 a minute), so 1 shield a second more', () => {
    const r = E.measure(ctx(), { mods: [mod('Augur Test')] }), bare = E.measure(ctx(), {});
    return near(r.shield - bare.shield, 0.4 * 150 / 60) && near(r.energyNeeded, 2.5);
  });
  T('economy: "for each Energy point spent" is so much a point (6 health x 150 a minute = 15 a second), not a share', () => {
    const r = E.measure(ctx(), { arcanes: [{ mod: { name: 'Per Point Test', uniqueName: '/Arcanes/PerPoint', levelStats: [{ stats: [] }] }, rank: 0 }] }), bare = E.measure(ctx(), {});
    return near(r.health - bare.health, 6 * 150 / 60);
  });
  T('economy: an ability\'s Overguard is a pool recast when it breaks, not a stream: no Overguard a second from it', () => {
    const r = E.measure(ctx(), {});
    return near(r.overguard, 0) && !r.overguardSources.some(s => s.name === 'Roar');
  });
})(window.PantheonTest);
