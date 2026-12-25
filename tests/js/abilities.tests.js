// Tests for the ability engine (app/js/engine/abilities.js) over a made-up ability table shaped like
// app/data/wiki/abilities.json. Golden values worked by hand in the comments.
'use strict';

(function (T) {
  const B = window.PantheonAbilities;
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  const table = {
    frames: {
      Rhino: { type: 'Warframe', id: '/Lotus/Powersuits/Rhino/Rhino', abilities: ['Rhino Charge', 'Iron Skin', 'Roar', 'Rhino Stomp'], passive: 'Heavy landing makes a shockwave.' },
      'Rhino Prime': { type: 'Warframe', id: '/Lotus/Powersuits/Rhino/RhinoPrime', abilities: ['Rhino Charge', 'Iron Skin', 'Roar', 'Rhino Stomp'] }
    },
    abilities: {
      Roar: { frame: 'Rhino', key: 3, id: '/Lotus/Powersuits/Rhino/Abilities/RhinoRoarAbility', cost: 75, subsumable: true, stats: [
        { field: 'energy', scalesWith: 'efficiency', values: [75], unit: '' },
        { field: 'strength', scalesWith: 'strength', values: [10, 15, 25, 50], unit: '%' },
        { field: 'range', scalesWith: 'range', values: [15, 20, 22, 25], unit: 'm' },
        { field: 'duration', scalesWith: 'duration', values: [30], unit: 's' },
        { field: 'misc', scalesWith: null, values: [100], unit: '%', label: 'status chance' }],
        flags: [{ kind: 'cap', text: 'x' }, { kind: 'stacks', text: 'y' }, { kind: 'stacks', text: 'z' }] },
      'Rhino Stomp': { frame: 'Rhino', key: 4, stats: [{ field: 'misc', scalesWith: null, values: [150, 300], unit: '%', label: 'two caps' }] },
      Fireball: { frame: 'Ember', key: 1, stats: [
        { field: 'energy', scalesWith: 'efficiency', min: 25, max: 50, unit: '' },
        { field: 'strength', scalesWith: 'strength', values: [100, 200, 350, 500], maxValues: [300, 600, 1050, 1500], unit: '', damageTypes: ['Heat'] },
        { field: 'misc', scalesWith: null, values: null, effect: true, text: 'Stagger on hit' },
        { field: 'misc', scalesWith: 'duration', values: [1.25, 1.5, 1.75, 2.25], unit: 's', from: 'page text' }] },
      'Fire Blast': { frame: 'Ember', key: 3, stats: [] },
      Accelerant: { frame: 'Ember', key: 2, stats: [] },
      Pillar: { frame: 'Helminth', key: 1, stats: [] },
      Drain: { frame: 'Nidus', key: 2, channelled: true, stats: [{ field: 'energy', scalesWith: 'efficiency', values: [5], unit: '/s' }] }
    }
  };

  T('abilities: a four-rank number gives that rank; one number is the same at every rank; ranks are kept within 0-3', () => {
    const s = table.abilities.Roar.stats;
    return B.valueAt(s[1], 0) === 10 && B.valueAt(s[1], 3) === 50 && B.valueAt(s[1], 9) === 50 && B.valueAt(s[1], -2) === 10 &&
      B.valueAt(s[3], 0) === 30 && B.valueAt(s[3], 3) === 30;
  });
  T('abilities: Roar at rank 3 with Strength 150%, Range 130%, Duration 200%: 75% bonus, 32.5 m, 60 s; misc stays', () => {
    // 50 x 1.5 = 75; 25 x 1.3 = 32.5; 30 x 2 = 60; status chance 100% does not scale.
    const r = B.scaled(table.abilities.Roar, 3, { strength: 1.5, range: 1.3, duration: 2 }).rows;
    return close(r[1].value, 75) && r[1].base === 50 && close(r[2].value, 32.5) && close(r[3].value, 60) && r[4].value === 100 && r[4].factor === 1;
  });
  T('abilities: cost = base x max(2 - Efficiency, 0.25), never above 1.75x', () => {
    // 190% Efficiency: 75 x 0.25 = 18.75. 130%: 75 x 0.7 = 52.5. 10%: 2 - 0.1 = 1.9, held at 1.75: 131.25.
    const at = e => B.scaled(table.abilities.Roar, 3, { efficiency: e }).rows[0].value;
    return close(at(1.9), 18.75) && close(at(1.3), 52.5) && close(at(0.1), 131.25) && close(at(1), 75);
  });
  T('abilities: a cost range scales both ends; per-rank damage ranges give the rank\'s min and max', () => {
    // Fireball 25-50 energy at 175% Efficiency: x0.25 = 6.25-12.5. Rank 2 damage 350-1050 at Strength 200% = 700-2100.
    const r = B.scaled(table.abilities.Fireball, 2, { efficiency: 1.75, strength: 2 }).rows;
    return close(r[0].value, 6.25) && close(r[0].valueMax, 12.5) && r[1].base === 350 && r[1].baseMax === 1050 && close(r[1].value, 700) && close(r[1].valueMax, 2100) &&
      r[1].damageTypes[0] === 'Heat';
  });
  T('abilities: a misc number the page text tags with Duration scales with it; an effect with no number stays empty', () => {
    // Rank 3: 2.25 s x 1.4 = 3.15.
    const r = B.scaled(table.abilities.Fireball, 3, { duration: 1.4 }).rows;
    return r[2].value === null && r[2].effect === true && close(r[3].value, 3.15) && r[3].from === 'page text';
  });
  T('abilities: a list that is not per rank keeps all its numbers', () => {
    const r = B.scaled(table.abilities['Rhino Stomp'], 1, { strength: 2 }).rows[0];
    return r.baseValues.length === 2 && r.values[0] === 150 && r.values[1] === 300 && r.factor === 1;
  });
  T('abilities: stats at or below 0% and Efficiency above 175% give warnings; missing stats count as 100%', () => {
    const w = B.modifiers({ strength: 0, efficiency: 2 }).warnings, n = B.modifiers({});
    return w.length === 2 && /Strength/.test(w[0]) && /175%/.test(w[1]) && n.strength === 1 && n.cost === 1 && n.warnings.length === 0;
  });
  T('abilities: a channelled ability\'s cost row says drain follows Efficiency too', () => {
    const r = B.scaled(table.abilities.Drain, 0, { efficiency: 1.5 }).rows[0];
    return close(r.value, 2.5) && /channelled/.test(r.note);
  });
  T('abilities: a frame\'s abilities in its own order; a frame with no entry falls back to key order; unknown names are marked', () => {
    const rhino = B.forFrame(table, 'Rhino').map(a => a.name + (a.missing ? '?' : '')).join(',');
    const ember = B.forFrame(table, 'Ember').map(a => a.name).join(',');
    return rhino === 'Rhino Charge?,Iron Skin?,Roar,Rhino Stomp' && ember === 'Fireball,Accelerant,Fire Blast';
  });
  T('abilities: a catalogue row finds its frame by DE id first, then by name', () => {
    const byId = B.frameOf(table, { id: '/Lotus/Powersuits/Rhino/RhinoPrime', name: 'Something else' });
    const byName = B.frameOf(table, { id: '/x', name: 'Rhino' });
    return byId.name === 'Rhino Prime' && byName.name === 'Rhino' && B.frameOf(table, { id: '/x', name: 'Nobody' }) === null;
  });
  T('abilities: Helminth list = the Helminth\'s own plus subsumable ones; ids index abilities', () => {
    const h = B.helminth(table).map(a => a.name).join(',');
    return h === 'Pillar,Roar' && B.byId(table).get('/Lotus/Powersuits/Rhino/Abilities/RhinoRoarAbility').name === 'Roar';
  });
  T('abilities: a frame marked subsumable on every ability keeps only the one with a Helminth section', () => {
    const t = { abilities: { A1: { frame: 'Newframe', subsumable: true }, A2: { frame: 'Newframe', subsumable: true, helminth: { text: 'x' } },
      A3: { frame: 'Newframe', subsumable: true }, B1: { frame: 'Other', subsumable: true }, H: { frame: 'Helminth' } } };
    return B.helminth(t).map(a => a.name).join(',') === 'A2,B1,H';
  });
  T('abilities: summary counts the stats an ability follows and its flagged rules', () => {
    const s = B.summary(table.abilities.Roar);
    return s.follows.strength === 1 && s.follows.range === 1 && s.follows.duration === 1 && s.follows.efficiency === 1 && s.flags.stacks === 2 && s.flags.cap === 1;
  });

  // ---- M4 step 3: rules written from the wiki pages (app/js/engine/ability-rules.js) ----------------------------
  // Each ability below carries the rows of app/data/wiki/abilities.json that its rule reads (same labels and numbers,
  // from the wiki pages read 2026-11-24). Golden values worked by hand from the page's own formulas.
  const st = (field, scalesWith, values, label, extra) => Object.assign({ field, scalesWith, values, unit: '', label }, extra || {});
  const ab = (name, stats) => ({ name, stats });
  const fireball = ab('Fireball', [st('strength', 'strength', [300, 500, 600, 800], 'Heat damage on impact'), st('strength', 'strength', [100, 200, 250, 300], 'Heat area damage'),
    st('duration', 'duration', [1.5], 'combo window')]);
  const immolation = ab('Immolation', [st('strength', 'strength', [10, 20, 30, 40], 'damage reduction', { maxValues: [50, 65, 75, 85], unit: '%' }),
    { field: 'misc', scalesWith: null, min: 50, max: 90, unit: '%', label: 'damage reduction cap' }]);
  const fireBlast = ab('Fire Blast', [{ field: 'strength', scalesWith: 'strength', min: 50, max: 100, unit: '%', label: 'armor reduction' }]);
  const nullStar = ab('Null Star', [st('strength', 'strength', [150, 200, 250, 300], 'Blast damage'), st('strength', 'strength', [5], 'damage reduction per particle', { unit: '%' }),
    st('duration', 'duration', [12], 'particles'), st('misc', null, [90], 'damage reduction cap', { unit: '%' })]);
  const mprime = ab('Molecular Prime', [st('strength', 'strength', [35, 40, 45, 50], 'slow/speed-up', { unit: '%' }), st('misc', null, [75], 'slow/speed cap', { unit: '%' })]);
  const link = ab('Parasitic Link', [st('strength', 'strength', [20, 30, 40, 50], 'damage redirection', { unit: '%' })]);
  const virulence = ab('Virulence', [st('strength', 'strength', [150, 160, 175, 200], 'Puncture Damage Initial Hit Damage'), st('strength', 'strength', [75, 80, 87.5, 100], 'Viral Damage Lingering Field Damage')]);
  const ravenous = ab('Ravenous', [st('strength', 'strength', [100, 110, 125, 150], 'explosion Blast damage'), st('misc', null, [10], 'Maggot Toxin damage')]);
  const larva = ab('Larva', [st('strength', 'strength', [50], 'Mutation stack chance', { unit: '%' }), st('range', 'range', [8, 9, 10, 12], 'grab radius', { unit: 'm' }),
    { field: 'range', scalesWith: 'range', values: [5.33, 6, 6.67, 8], unit: 'm' }, { field: 'range', scalesWith: 'range', values: null, effect: true, label: 'grab radius for subsumed version' },
    st('duration', 'duration', [4, 5, 6, 7], undefined, { unit: 's' })]);
  const mfd = ab('Marked For Death', [st('strength', 'strength', [35, 45, 60, 75], 'damage', { unit: '%' }), st('misc', null, [150], 'maximum damage', { unit: '%' })]);
  const vora = ab('Voracious Metastasis', [st('strength', 'strength', [200, 300, 400, 500], 'health restored'), st('duration', 'duration', [16, 14, 12, 10], undefined, { unit: 's' })]);
  const bladeStorm = ab('Blade Storm', [st('strength', 'strength', [562, 750, 1125, 1500], 'Finisher damage')]);
  const extra = (res, re) => res.extra.find(x => re.test(x.label));

  T('ability rules: Fireball combo: rank 3, three casts before, full heat = 12x, 400 x 13 = 5200 direct, 150 x 13 = 1950 area', () => {
    // Wiki: "Fireball base damage at max combo and Heat is equal to 13 * 400 = 5200 direct hit damage and 13 * 150 = 1950 AoE".
    const r = B.withRules(fireball, 3, {}, { conditions: { chain: 3, heat: 100 } });
    return r.rule && close(extra(r, /multiplier/).value, 12) && close(extra(r, /Direct/).value, 5200) && close(extra(r, /Area/).value, 1950);
  });
  T('ability rules: Fireball first cast at no heat equals the page\'s number; 75% heat adds 3x; Strength multiplies; chain is held to 0-3', () => {
    // Rank 0, no chain, no heat: 150 x (1 + 1) = 300 (the page's 300). Rank 3, 75% heat: 1 + 3 = 4x -> 400 x 5 = 2000; at
    // 200% Strength 4000. Chain 9 is held at 3: 8x -> 400 x 9 = 3600 (wiki's "9 * 400 = 3600").
    const a = B.withRules(fireball, 0, {}, {}), b = B.withRules(fireball, 3, { strength: 2 }, { conditions: { heat: 75 } }), c = B.withRules(fireball, 3, {}, { conditions: { chain: 9 } });
    return close(extra(a, /Direct/).value, 300) && close(extra(a, /Area/).value, 100) && close(extra(b, /multiplier/).value, 4) && close(extra(b, /Direct/).value, 4000) &&
      close(extra(c, /Direct/).value, 3600) && c.conditions.find(x => x.key === 'chain').value === 3;
  });
  T('ability rules: Immolation DR ends capped at 50% / 90%; blended by heat: 62.5% at 50% heat, 70% at 130% Strength', () => {
    // Rank 3 at 125% Strength: 40 x 1.25 = 50 (cap 50), 85 x 1.25 = 106.25 -> 90. Heat 50%, Strength 100%: 0.5 x 85 + 0.5 x 40
    // = 62.5. Strength 130%: 0.5 x min(90, 110.5) + 0.5 x min(50, 52) = 45 + 25 = 70.
    const a = B.withRules(immolation, 3, { strength: 1.25 }), row = a.rows[0];
    const b = B.withRules(immolation, 3, {}, { conditions: { heat: 50 } }), c = B.withRules(immolation, 3, { strength: 1.3 }, { conditions: { heat: 50 } });
    return close(row.value, 50) && close(row.valueMax, 90) && close(row.uncappedMax, 106.25) && row.uncapped === undefined && close(extra(a, /at this heat/).value, 90) &&
      close(extra(b, /at this heat/).value, 62.5) && close(extra(c, /at this heat/).value, 70);
  });
  T('ability rules: Fire Blast armour strip capped at 100% per cast, 75% for the Helminth version', () => {
    // 150% Strength: 50-100 x 1.5 = 75-150 -> 75-100. Helminth: both ends held at 75.
    const e = B.withRules(fireBlast, 3, { strength: 1.5 }).rows[0], h = B.withRules(fireBlast, 3, { strength: 1.5 }, { helminth: true });
    return close(e.value, 75) && close(e.valueMax, 100) && close(e.uncappedMax, 150) && close(h.rows[0].value, 75) && close(h.rows[0].valueMax, 75) && /75%/.test(h.notes.join(' '));
  });
  T('ability rules: Null Star: 12 particles x 5% = 60%; 150% Strength or 150% Duration reach 90%; Helminth caps at 75%', () => {
    // Page tip: "90% damage reduction can be achieved with 150% strength or duration". 12 x 7.5 = 90; 18 x 5 = 90.
    // 200% Strength: 12 x 10 = 120 -> 90 (Helminth 75). 4 launched at 100%: 8 x 5 = 40.
    const dr = r => extra(r, /Damage reduction/).value;
    const a = B.withRules(nullStar, 3, {}), s = B.withRules(nullStar, 3, { strength: 1.5 }), d = B.withRules(nullStar, 3, { duration: 1.5 });
    const big = B.withRules(nullStar, 3, { strength: 2 }), h = B.withRules(nullStar, 3, { strength: 2 }, { helminth: true }), used = B.withRules(nullStar, 3, {}, { conditions: { used: 4 } });
    return close(dr(a), 60) && close(dr(s), 90) && close(dr(d), 90) && extra(d, /Particles/).value === 18 && close(dr(big), 90) && close(extra(big, /Damage reduction/).uncapped, 120) &&
      close(dr(h), 75) && close(dr(used), 40);
  });
  T('ability rules: Molecular Prime slow capped at 75% (150% Strength); Parasitic Link redirection at 90% (180%)', () => {
    // 50 x 1.5 = 75; 50 x 2 = 100 -> 75. Link: 50 x 1.8 = 90; x 2 = 100 -> 90; x 1.5 = 75 stays.
    const m15 = B.withRules(mprime, 3, { strength: 1.5 }).rows[0], m2 = B.withRules(mprime, 3, { strength: 2 }).rows[0];
    const l2 = B.withRules(link, 3, { strength: 2 }).rows[0], l15 = B.withRules(link, 3, { strength: 1.5 }).rows[0];
    return close(m15.value, 75) && m15.capped === undefined && close(m2.value, 75) && close(m2.uncapped, 100) && close(l2.value, 90) && close(l2.uncapped, 100) && close(l15.value, 75) &&
      B.withRules(mprime, 3, {}).notes.length === 3;
  });
  T('ability rules: Virulence with 100 Mutation stacks at 145% Strength: the wiki\'s 200 x 1.45 x 101 = 29,290', () => {
    // Wiki example: "200 x (1 + 0.15 + 0.3) x (1 + 100)" = 29,290; lingering field 100 x 1.45 x 101 = 14,645.
    // 300 stacks are held at 200 without Abundant Mutation: 200 x 1 x 201 = 40,200; with it 200 x 301 = 60,200.
    const r = B.withRules(virulence, 3, { strength: 1.45 }, { conditions: { stacks: 100 } });
    const cap = B.withRules(virulence, 3, {}, { conditions: { stacks: 300 } }), ab2 = B.withRules(virulence, 3, {}, { conditions: { stacks: 300, abundant: 1 } });
    return extra(r, /Initial/).value === 29290 && extra(r, /Lingering/).value === 14645 && extra(cap, /Initial/).value === 40200 && extra(ab2, /Initial/).value === 60200;
  });
  T('ability rules: Ravenous counts stacks after its cost of 3: 103 stacks at 145% = 150 x 1.45 x 101 rounded down; latch 10 x 101', () => {
    // 150 x 1.45 = 217.5 x 101 = 21,967.5 -> 21,967. Latch: 10 x 101 = 1,010 (Strength not in the page's formula).
    // 200 stacks: 197 counted (the page's "not possible above 197").
    const r = B.withRules(ravenous, 3, { strength: 1.45 }, { conditions: { stacks: 103 } }), top = B.withRules(ravenous, 3, {}, { conditions: { stacks: 400 } });
    return extra(r, /explosion/).value === 21967 && extra(r, /latch/).value === 1010 && extra(top, /counted/).value === 197 && extra(B.withRules(ravenous, 3, {}, { conditions: { stacks: 2 } }), /counted/).value === 0;
  });
  T('ability rules: Larva shows Nidus\' grab radius, or the Helminth version\'s 5.33 / 6 / 6.67 / 8 m', () => {
    // Rank 3 at 150% Range: Nidus 12 x 1.5 = 18 m; Helminth 8 x 1.5 = 12 m. The page's extra Helminth rows are folded in.
    const n = B.withRules(larva, 3, { range: 1.5 }), h = B.withRules(larva, 3, { range: 1.5 }, { helminth: true });
    const g = r => r.rows.find(x => x.label === 'grab radius');
    return close(g(n).value, 18) && close(g(h).value, 12) && n.rows.length === 3 && h.rows.length === 3 && /5\.33/.test(h.notes.join(' '));
  });
  T('ability rules: Marked For Death capped at 150% (200% Strength); Voracious Metastasis per second = total / duration', () => {
    // 75 x 2.5 = 187.5 -> 150. Voracious rank 3: 500 / 10 s = 50/s; 200% Duration: 500 / 20 = 25/s; 150% Strength: 750 / 10 = 75/s.
    const m = B.withRules(mfd, 3, { strength: 2.5 }).rows[0];
    const per = s => extra(B.withRules(vora, 3, s), /per second/).value;
    return close(m.value, 150) && close(m.uncapped, 187.5) && close(per({}), 50) && close(per({ duration: 2 }), 25) && close(per({ strength: 1.5 }), 75);
  });
  T('ability rules: Blade Storm finisher per hit x combo: 1500 x 12 = 18,000; 1500 x 1.3 x 4 = 7,800', () => {
    const at = (s, c) => extra(B.withRules(bladeStorm, 3, s, { conditions: { combo: c } }), /Finisher/).value;
    return close(at({}, 12), 18000) && close(at({ strength: 1.3 }, 4), 7800) && close(at({}, 0), 1500);
  });
  T('ability rules: an ability with no rule is passed through as scaled(); a reviewed one has a rule with no changes', () => {
    const plain = B.withRules(table.abilities.Roar, 3, { strength: 2 }), rev = B.withRules({ name: 'Wormhole', stats: [] }, 0, {});
    return plain.rule === false && close(plain.rows[1].value, 100) && plain.extra.length === 0 && rev.rule === true && rev.extra.length === 0 && rev.notes.length === 0;
  });

  // ---- Batch 2: Follie, Qorvex, Chroma, Excalibur, Dante, Jade, Atlas (pages read 2026-11-24) ----------------------
  const pleinAir = ab('Plein Air', [st('strength', 'strength', [35, 40, 45, 50], 'Defense Reduction', { unit: '%' })]);
  const portrait = ab('Self Portrait', [st('strength', 'strength', [35, 40, 45, 50], 'maximum damage reduction', { unit: '%' }), st('misc', null, [10], 'starting damage reduction', { unit: '%' })]);
  const crucible = ab('Crucible Blast', [st('strength', 'strength', [200, 300, 400, 500], 'Radiation base damage per explosion'), st('strength', 'strength', [100, 150, 200, 250], 'Radiation extra damage per status')]);
  const scream = ab('Spectral Scream', [st('range', 'range', [4, 5, 6.5, 10], 'cone length', { unit: 'm' })]);
  const vex = ab('Vex Armor', [st('strength', 'strength', [0.5, 0.625, 0.75, 0.875], '/SP Scorn armor bonus per shield point lost'), st('strength', 'strength', [7, 10, 12, 15], 'Scorn armor bonus per melee weapon kill'),
    st('strength', 'strength', [200, 250, 300, 350], 'Scorn max armor bonus'), st('strength', 'strength', [2, 2.25, 2.5, 2.75], '/HP Fury damage bonus per health point lost'),
    st('strength', 'strength', [7, 10, 12, 15], 'Fury damage bonus per ranged weapon kill'), st('strength', 'strength', [200, 225, 250, 275], 'Fury max damage bonus')]);
  const lightVerse = ab('Light Verse', [st('strength', 'strength', [200, 250, 300, 350], 'Overguard gain'), st('strength', 'strength', [7500, 10000, 12500, 15000], 'Overguard cap')]);
  const glory = ab('Glory on High', [st('strength', 'strength', [20, 25, 30, 35], 'damage reduction', { unit: '%' })]);
  const ophanim = ab('Ophanim Eyes', [st('strength', 'strength', [4, 6, 8, 10], 'armor and shield strip per second', { unit: '%' }), st('misc', null, [6, 9, 12, 15], 'slow per second', { unit: '%' })]);
  const symphony = ab('Symphony of Mercy', [st('strength', 'strength', [10, 15, 20, 25], 'Power of The Seven bonus', { unit: '%' }), st('strength', 'strength', [-10], 'Spirit of Resilience shield recharge delay reduction', { unit: '%' })]);
  const landslide = ab('Landslide', [st('energy', 'efficiency', [25]), st('strength', 'strength', [100, 200, 300, 350], 'Impact damage')]);
  const petrify = ab('Petrify', [{ field: 'duration', scalesWith: 'duration', values: [5, 10, 15, 20], unit: 's' }]);

  T('ability rules: Plein Air strips all defences at 200% Strength, no further; Self Portrait DR climbs (max - 10%) / 15 per kill', () => {
    // Plein Air 50 x 2 = 100 (no cap needed); x 2.5 = 125 -> 100. Self Portrait rank 3 at 100%: 10 + 6 x 40 / 15 = 26; 15 kills = 50.
    // 180% Strength: max 90, 15 kills = 90. Helminth at 200%: max held at 75: 10 + 3 x 65 / 15 = 23; 15 kills = 75; the max row shows 75.
    const p2 = B.withRules(pleinAir, 3, { strength: 2 }).rows[0], p25 = B.withRules(pleinAir, 3, { strength: 2.5 }).rows[0];
    const dr = (s, k, h) => extra(B.withRules(portrait, 3, s, { conditions: { kills: k }, helminth: h }), /Damage reduction/).value;
    const hRow = B.withRules(portrait, 3, { strength: 2 }, { helminth: true }).rows[0];
    return close(p2.value, 100) && p2.capped === undefined && close(p25.value, 100) && close(p25.uncapped, 125) &&
      close(dr({}, 6), 26) && close(dr({}, 15), 50) && close(dr({}, 40), 50) && close(dr({ strength: 1.8 }, 15), 90) && close(dr({ strength: 2 }, 3, true), 23) && close(dr({ strength: 2 }, 15, true), 75) &&
      close(hRow.value, 75) && close(hRow.uncapped, 100);
  });
  T('ability rules: Crucible Blast chain explosion = (500 + 250 x statuses) x Strength; Disometric Guard 10% a status up to 100%', () => {
    // Rank 3, 4 statuses: 500 + 1000 = 1500; no status at 150%: 750. Disometric: 3 statuses = 30%; 12 = 100%.
    const c = (s, n) => extra(B.withRules(crucible, 3, s, { conditions: { statuses: n } }), /Chain/).value;
    const d = n => extra(B.withRules({ name: 'Disometric Guard', stats: [] }, 3, {}, { conditions: { statuses: n } }), /Chance/).value;
    return close(c({}, 4), 1500) && close(c({ strength: 1.5 }, 0), 750) && d(3) === 30 && d(12) === 100;
  });
  T('ability rules: Spectral Scream\'s cone = length x cube root of Range: the page\'s 7.0 m at 34%, 14.1 m at 280%', () => {
    const at = r => B.withRules(scream, 3, { range: r }).rows[0].value;
    return Math.abs(at(0.34) - 7.0) < 0.05 && Math.abs(at(2.8) - 14.1) < 0.05 && close(at(1), 10) && close(B.scaled(scream, 3, { range: 2.8 }).rows[0].value, 28);
  });
  T('ability rules: Vex Armor at 130% Strength: Scorn held at 350 x 1.3 = 455%; 10 melee kills 195%; Fury 50 health 178.75%, 100 kills held at 357.5%', () => {
    // Scorn: 0.875 x 1000 x 1.3 = 1137.5 -> 455. 15 x 10 x 1.3 = 195. Fury: 2.75 x 50 x 1.3 = 178.75; 15 x 100 x 1.3 = 1950 -> 275 x 1.3 = 357.5.
    const v = c => B.withRules(vex, 3, { strength: 1.3 }, { conditions: c });
    const a = v({ shields: 1000 }), b = v({ meleeKills: 10, health: 50 }), f = v({ rangedKills: 100 });
    return close(extra(a, /Scorn/).value, 455) && close(extra(a, /Scorn/).uncapped, 1137.5) && close(extra(b, /Scorn/).value, 195) && close(extra(b, /Fury/).value, 178.75) &&
      close(extra(f, /Fury/).value, 357.5) && extra(b, /Scorn/).capped === undefined;
  });
  T('ability rules: Light Verse Overguard = 350 x casts up to 15,000 (both x Strength)', () => {
    // Rank 3: 10 casts = 3500; 50 casts = 17,500 -> 15,000. 200% Strength, 50 casts: 35,000 -> 30,000.
    const o = (s, n) => extra(B.withRules(lightVerse, 3, s, { conditions: { casts: n } }), /Overguard/).value;
    return close(o({}, 10), 3500) && close(o({}, 50), 15000) && close(o({ strength: 2 }, 50), 30000);
  });
  T('ability rules: Jade: Glory on High DR 50% cap (143%); Ophanim Eyes strips all in 10 s; Symphony caps 150% and -80%', () => {
    // Glory 35 x 1.43 = 50.05 -> 50; 35 x 1.4 = 49. Ophanim rank 3: 100 / 10 = 10 s, at 200% 5 s; slow 90 / 15 = 6 s.
    // Symphony: 25 x 6 = 150 (no cap); x 7 = 175 -> 150. Delay -10 x 8 = -80; x 10 = -100 -> -80.
    const g = s => B.withRules(glory, 3, { strength: s }).rows[0];
    const o = s => B.withRules(ophanim, 3, { strength: s }), sy = s => B.withRules(symphony, 3, { strength: s }).rows;
    return close(g(1.43).value, 50) && close(g(1.4).value, 49) && g(1.4).capped === undefined && close(extra(o(1), /strip/).value, 10) && close(extra(o(2), /strip/).value, 5) &&
      close(extra(o(1), /slow cap/).value, 6) && close(sy(6)[0].value, 150) && close(sy(7)[0].value, 150) && close(sy(8)[1].value, -80) && sy(8)[1].capped === undefined &&
      close(sy(10)[1].value, -80) && close(sy(10)[1].uncapped, -100);
  });
  T('ability rules: Landslide x combo (350 x 12 = 4200) and its cheaper 2nd / 3rd punch; Petrify lasts half as long at the far end', () => {
    // 350 x 1.3 x 4 = 1820. Energy: punch 2 at 100% Efficiency 25 x 0.5 = 12.5; punch 3 at 130%: 25 x 0.7 x 0.25 = 4.375.
    // Petrify rank 3 at 150% Duration: 20 x 1.5 x 0.5 = 15 s.
    const l = (s, c) => B.withRules(landslide, 3, s, { conditions: c });
    return close(extra(l({}, { combo: 12 }), /Impact/).value, 4200) && close(extra(l({ strength: 1.3 }, { combo: 4 }), /Impact/).value, 1820) &&
      close(extra(l({}, { punch: 2 }), /Energy/).value, 12.5) && close(extra(l({ efficiency: 1.3 }, { punch: 3 }), /Energy/).value, 4.375) &&
      close(extra(B.withRules(petrify, 3, { duration: 1.5 }), /far end/).value, 15);
  });

  // ---- Batch 3: Frost, Koumei, Volt, Oberon, Valkyr, Gara, Banshee (pages read 2026-11-24) ------------------------
  const iceWave = ab('Ice Wave', [st('range', 'range', [30, 35, 40, 45], 'angle')]);
  const kumihimo = ab('Kumihimo', [st('strength', 'strength', [10, 15, 20, 25], 'dice roll star bounce and thread contact damage', { unit: 'x' }), st('range', 'range', [5, 8, 10, 15], 'threads formed')]);
  const eShield = ab('Electric Shield', [st('misc', null, [50], 'Electricity Damage', { unit: '%' })]);
  const speed = ab('Speed', [st('strength', 'strength', [75], 'speed buff', { unit: '%' })]);
  const reckoning = ab('Reckoning', [st('strength', 'strength', [10, 20, 30, 60], 'armor reduction', { unit: '%' }), st('strength', 'strength', [4, 6, 8, 10], 'bonus armor per enemy'),
    st('strength', 'strength', [2, 3, 4, 5], 'bonus armor per Radiation status effect')]);
  const renewal = ab('Renewal', [st('strength', 'strength', [20, 30, 40, 50], 'armor buff', { unit: '%' }), st('duration', 'duration', [20, 25, 35, 45], 'bleedout slow', { unit: '%' })]);
  const smite = ab('Smite', [st('strength', 'strength', [20, 25, 30, 35], 'percentage damage', { unit: '%' }), st('strength', 'strength', [10], 'AoE percentage damage', { unit: '%' })]);
  const paralysis = ab('Paralysis', [st('strength', 'strength', [15, 20, 25, 30], 'Slow', { unit: '%' })]);
  const ripLine = ab('Rip Line', [st('energy', 'efficiency', [25]), st('strength', 'strength', [300, 400, 500, 600], 'Slash damag'), st('duration', 'duration', [1], 'combo window', { unit: 's' })]);
  const warcry = Object.assign(ab('Warcry', [st('strength', 'strength', [15, 20, 25, 50], 'attack speed buff', { unit: '%' })]), { helminth: { numbers: [{ scalesWith: 'strength', values: [9, 12, 15, 30], label: 'attack speed bonus' }] } });
  const vitrify = ab('Mass Vitrify', [st('strength', 'strength', [500, 750, 1000, 1600], 'ring segment base health')]);
  const lash = ab('Shattered Lash', [st('strength', 'strength', [250, 300, 350, 400], 'Puncture and Slash damage')]);
  const splinter = ab('Splinter Storm', [st('strength', 'strength', [25, 30, 50, 70], 'damage reduction', { unit: '%' })]);
  const sonar = ab('Sonar', [st('strength', 'strength', [2, 3, 4, 5], undefined, { unit: 'x' })]);

  T('ability rules: Ice Wave angle held at 60°; Kumihimo bounce = 25 x Strength x dice total, threads held at 30', () => {
    // Ice Wave 45 x 1.5 = 67.5 -> 60. Kumihimo rank 3: 25 x 30 = 750; 25 x 1.5 x 10 = 375. Threads 15 x 2 = 30 (no cap); x 2.5 = 37.5 -> 30.
    const k = (s, d) => extra(B.withRules(kumihimo, 3, s, { conditions: { dice: d } }), /bounce/).value;
    const t2 = B.withRules(kumihimo, 3, { range: 2 }).rows[1], t25 = B.withRules(kumihimo, 3, { range: 2.5 }).rows[1];
    return close(B.withRules(iceWave, 3, { range: 1.5 }).rows[0].value, 60) && close(k({}, 30), 750) && close(k({ strength: 1.5 }, 10), 375) &&
      close(t2.value, 30) && t2.capped === undefined && close(t25.value, 30) && close(t25.uncapped, 37.5);
  });
  T('ability rules: Volt: 3 Electric Shields add 150% Electricity; Speed is capped at 150% for allies only', () => {
    // Speed 75 x 2.5 = 187.5 -> 150 for allies; 75 x 1.3 = 97.5 stays.
    const sp = s => extra(B.withRules(speed, 0, { strength: s }), /allied/);
    return close(extra(B.withRules(eShield, 3, {}, { conditions: { shields: 3 } }), /through/).value, 150) && close(sp(2.5).value, 150) && close(sp(2.5).uncapped, 187.5) && close(sp(1.3).value, 97.5);
  });
  T('ability rules: Oberon: Reckoning strip 100% at 167%, bonus armour up to 1000; Renewal caps 100% / 90%; Smite caps 75% / 30% (Helminth 50% / 20%)', () => {
    // Reckoning 60 x 1.67 = 100.2 -> 100. Armour: (10 x 20 + 5 x 10) x 1 = 250; (10 x 60) x 2 = 1200 -> 1000.
    // Renewal 50 x 2.5 = 125 -> 100; bleedout 45 x 2.5 = 112.5 -> 90. Smite 35 x 2.15 = 75.25 -> 75; Helminth 35 x 2 = 70 -> 50; AoE 10 x 3 = 30, Helminth -> 20.
    const ar = (s, c) => extra(B.withRules(reckoning, 3, s, { conditions: c }), /bonus armour/).value;
    const rn = B.withRules(renewal, 3, { strength: 2.5, duration: 2.5 }).rows;
    const sm = (s, h) => B.withRules(smite, 3, { strength: s }, { helminth: h }).rows;
    return close(B.withRules(reckoning, 3, { strength: 1.67 }).rows[0].value, 100) && close(ar({}, { enemies: 20, procs: 10 }), 250) && close(ar({ strength: 2 }, { enemies: 60 }), 1000) &&
      close(rn[0].value, 100) && close(rn[1].value, 90) && close(sm(2.15)[0].value, 75) && close(sm(2, true)[0].value, 50) && close(sm(3)[1].value, 30) && sm(3)[1].capped === undefined && close(sm(3, true)[1].value, 20);
  });
  T('ability rules: Valkyr: Paralysis slow 75% cap; Rip Line 2x / 4x for 1/2 / 1/4 the energy, window never under 0.5 s; Helminth Warcry 30% at rank 3', () => {
    // Paralysis 30 x 3 = 90 -> 75. Rip Line rank 3: 600 x 4 = 2400, 25 x 0.25 = 6.25; at 150% one before: 600 x 1.5 x 2 = 1800, 12.5.
    // Window 1 s x 0.3 = 0.3 -> 0.5. Warcry at 130%: 50 x 1.3 = 65; Helminth 30 x 1.3 = 39.
    const rl = (s, c) => B.withRules(ripLine, 3, s, { conditions: { chain: c } });
    const w = rl({ duration: 0.3 }, 0).rows[2];
    return close(B.withRules(paralysis, 3, { strength: 3 }).rows[0].value, 75) && close(extra(rl({}, 2), /Damage/).value, 2400) && close(extra(rl({}, 2), /Energy/).value, 6.25) &&
      close(extra(rl({ strength: 1.5 }, 1), /Damage/).value, 1800) && close(extra(rl({}, 1), /Energy/).value, 12.5) && close(w.value, 0.5) && close(w.uncapped, 0.3) &&
      close(B.withRules(warcry, 3, { strength: 1.3 }).rows[0].value, 65) && close(B.withRules(warcry, 3, { strength: 1.3 }, { helminth: true }).rows[0].value, 39);
  });
  T('ability rules: Gara: Mass Vitrify radius 2R + 9RD (11 m at 100%), segment (1600 + 5 x 320) x 1.3 = 4160; Lash x combo; Splinter Storm DR 90% cap', () => {
    // 2 + 9 = 11 (the page's rank-3 11 m); Range 150%, Duration 120%: 3 + 16.2 = 19.2. Page example: (1600 + 5 x 160 x 2) x 1.3 = 4160.
    // Shattered Lash 400 x 12 = 4800. Splinter Storm 70 x 1.29 = 90.3 -> 90.
    const v = (s, c) => B.withRules(vitrify, 3, s, { conditions: c });
    return close(extra(v({}, {}), /radius/).value, 11) && close(extra(v({ range: 1.5, duration: 1.2 }, {}), /radius/).value, 19.2) && extra(v({ strength: 1.3 }, { armor: 320 }), /segment/).value === 4160 &&
      close(extra(B.withRules(lash, 3, {}, { conditions: { combo: 12 } }), /combo/).value, 4800) && close(B.withRules(splinter, 3, { strength: 1.29 }).rows[0].value, 90);
  });
  T('ability rules: Snow Globe health = (3500 + 5 x 630) x 1.3 = 8,645 (the page\'s example); absorbed damage adds; held at 1,000,000', () => {
    // Page: { 3500 + 5 x [315 x (1 + 1)] } x (1 + 0.3) = 8645. Plus 20,000 absorbed = 28,645. Strength 100%, 999,000 absorbed: 3500 + 999,000 -> 1,000,000.
    const globe = ab('Snow Globe', [st('strength', 'strength', [5], 'armor multiplier', { unit: 'x' }), st('strength', 'strength', [1500, 2500, 3000, 3500], 'base health')]);
    const h = (s, c) => extra(B.withRules(globe, 3, s, { conditions: c }), /Globe health/);
    return close(h({ strength: 1.3 }, { armor: 630 }).value, 8645) && close(h({ strength: 1.3 }, { armor: 630, absorbed: 20000 }).value, 28645) &&
      close(h({}, { absorbed: 999000 }).value, 1000000) && close(h({}, { absorbed: 999000 }).uncapped, 1002500) && close(h({}, {}).value, 3500);
  });
  T('ability rules: Sonar spots on one body part multiply: (5 x 2)^2 = 100x', () => {
    const s = (st2, n) => extra(B.withRules(sonar, 3, st2, { conditions: { nodes: n } }), /multiplier/).value;
    return close(s({ strength: 2 }, 2), 100) && close(s({}, 1), 5) && close(s({}, 3), 125);
  });

  // ---- Batch 4: Kullervo, Nyx, Octavia, Trinity, Garuda, Harrow, Revenant, Cyte-09, Ivara (pages read 2026-11-24) ----
  const pc = { unit: '%' };
  T('ability rules: Kullervo: Wrathful Advance 25% + 200% = 225% (Helminth 125%, 12.5 m); Recompense strikes min(10, 3 x enemies); Curse 100% cap; Ukko ticks', () => {
    // Page: a 25% weapon becomes 225% at rank 3. Helminth rank 3: 25 + 100 = 125, range 12.5 m.
    // Recompense rank 3, 2 enemies: 6 strikes, 6 x 500 = 3000 Slash, 6 x 325 = 1950 healed, 4 return x 35 = 140 drained.
    // Collective Curse 50 x 2.2 = 110 -> 100. Storm of Ukko 2500 x 1.3 / 2 = 1625 per tick; 2 x 15 x 1.2 = 36 combo hits.
    const wa = Object.assign(ab('Wrathful Advance', [st('strength', 'strength', [50, 100, 150, 200], 'melee final critical chance', pc), st('range', 'range', [20, 22, 23, 25], 'teleport distance', { unit: 'm' })]),
      { helminth: { numbers: [{ scalesWith: 'range', values: [10, 11, 11.5, 12.5], label: 'range' }, { scalesWith: 'strength', values: [25, 50, 75, 100], label: 'melee critical chance bonus' }] } });
    const rc = ab('Recompense', [st('strength', 'strength', [200, 300, 400, 500], 'Slash damage per dagger hit'), st('strength', 'strength', [250, 275, 300, 325], 'or Overguard per dagger hit'), st('misc', null, [10], 'daggers')]);
    const cc = ab('Collective Curse', [st('strength', 'strength', [20, 30, 40, 50], 'damage redirection', pc)]);
    const uk = ab('Storm of Ukko', [st('strength', 'strength', [1000, 1500, 2000, 2500], 'Slash damage per second'), st('duration', 'duration', [10, 12, 13, 15], undefined, { unit: 's' })]);
    const w = B.withRules(wa, 3, {}), wh = B.withRules(wa, 3, {}, { helminth: true });
    const r = (c) => B.withRules(rc, 3, {}, { conditions: c });
    const u = B.withRules(uk, 3, { strength: 1.3, duration: 1.2 });
    return close(extra(w, /critical/).value, 225) && close(extra(wh, /critical/).value, 125) && close(wh.rows[0].value, 100) && close(wh.rows[1].value, 12.5) &&
      extra(r({ enemies: 4 }), /strike/).value === 10 && extra(r({ enemies: 2 }), /strike/).value === 6 && close(extra(r({ enemies: 2 }), /Slash/).value, 3000) &&
      close(extra(r({ enemies: 2 }), /gained/).value, 1950) && close(extra(r({ enemies: 2 }), /Drained/).value, 140) &&
      close(B.withRules(cc, 3, { strength: 2.2 }).rows[0].value, 100) && close(extra(u, /tick/).value, 1625) && extra(u, /Combo/).value === 36;
  });
  T('ability rules: Nyx: Mind Control 750% + sqrt(0.06% x 10,000); Psychic Bolts caps 100% / 80% and steal caps; Absorb radius, 400% bonus, invulnerability', () => {
    // Mind Control (page): 750 + 100 x sqrt(6) = 994.949. Bolts: 80 x 1.3 = 104 -> 100; 20 x 5 = 100 -> 80; armour 25 x 6 = 150;
    // 25 x 50 = 1250 -> 1000; at 200% 2500 -> 2000; Overguard 500 x 20 = 10,000 -> 7500.
    // Absorb: 130% and 20,000 -> 100 x sqrt(6.5) = 254.95% (page); 64,000 -> exactly 400%; 100,000 -> 500 -> 400.
    // Radius rank 3: 15 + sqrt(100,000) / 50 = 21.3246; maxed Stretch (145%) at 400,000: 21.75 + 28.28 = 50.03 -> 50 (page: about 400,000).
    // Invulnerability 20,000 / 5000 = 4 s; 40,000 -> 8 -> 6. Blast with nothing absorbed: 1500 x 1.3 = 1950.
    const mc = ab('Mind Control', [st('misc', null, [750], 'initial damage bonus', pc), st('misc', null, [0.06], 'damage conversion rate', pc)]);
    const pb = ab('Psychic Bolts', [st('strength', 'strength', [20, 40, 60, 80], 'defense reduction', pc), st('strength', 'strength', [5, 10, 15, 20], 'Infested speed penalty', pc),
      st('strength', 'strength', [25], 'armor steal'), st('strength', 'strength', [75], 'shield steal'), st('strength', 'strength', [500], 'Overguard steal'),
      st('strength', 'strength', [1000], 'armor steal cap'), st('strength', 'strength', [7500], 'Overguard steal cap')]);
    const absorb = ab('Absorb', [st('strength', 'strength', [800, 900, 1000, 1500], 'minimum Magnetic damage'), st('strength', 'strength', [0.025], 'damage converted to weapon damage bonus', pc),
      st('range', 'range', [6, 9, 12, 15], 'minimum radius', { unit: 'm' }), st('misc', null, [50], 'maximum radius'), st('misc', null, [400], 'weapon damage bonus cap', pc),
      st('misc', null, [5000], 'invulnerability absorb threshold'), st('misc', null, [6], 'invulnerability duration cap')]);
    const b = (s, n) => B.withRules(pb, 3, s, { conditions: { enemies: n } });
    const a = (s, d) => B.withRules(absorb, 3, s, { conditions: { absorbed: d } });
    return close(extra(B.withRules(mc, 0, {}, { conditions: { damage: 10000 } }), /bonus/).value, 750 + 100 * Math.sqrt(6)) &&
      close(b({ strength: 1.3 }, 0).rows[0].value, 100) && close(b({ strength: 5 }, 0).rows[1].value, 80) && close(extra(b({}, 6), /Armour/).value, 150) &&
      close(extra(b({}, 50), /Armour/).value, 1000) && close(extra(b({ strength: 2 }, 50), /Armour/).value, 2000) && close(extra(b({}, 20), /Overguard/).value, 7500) &&
      close(extra(a({ strength: 1.3 }, 20000), /Weapon/).value, 100 * Math.sqrt(6.5)) && close(extra(a({}, 64000), /Weapon/).value, 400) && extra(a({}, 64000), /Weapon/).capped === undefined &&
      close(extra(a({}, 100000), /Weapon/).uncapped, 500) && close(extra(a({}, 20000), /radius/).value, 15 + Math.sqrt(100000) / 50) &&
      close(extra(a({ range: 1.45 }, 400000), /radius/).value, 50) && extra(a({}, 20000), /Invulner/).value === 4 && extra(a({}, 40000), /Invulner/).value === 6 &&
      close(extra(a({ strength: 1.3 }, 0), /Blast damage/).value, 1950);
  });
  T('ability rules: Octavia: Resonator 125 / 25 beats x 10 enemies = 50 per beat (the page\'s example); Amp adds to Serration', () => {
    // Amp rank 3 with Serration 165%: 1 + 1.65 + 2 = 4.65 at full sound, 1 + 1.65 + 0.25 = 2.9 in silence.
    const rs = ab('Resonator', [st('strength', 'strength', [25, 50, 75, 125], 'Blast total damage per song loop, per enemy in range')]);
    const amp = ab('Amp', [st('strength', 'strength', [10, 15, 20, 25], 'min damage buff', pc), st('strength', 'strength', [125, 150, 175, 200], 'max damage buff', pc)]);
    const m = B.withRules(amp, 3, {}, { conditions: { mods: 165 } });
    return close(extra(B.withRules(rs, 3, {}, { conditions: { beats: 25, charmed: 10 } }), /per beat/).value, 50) && close(extra(m, /full sound/).value, 4.65) && close(extra(m, /silence/).value, 2.9);
  });
  T('ability rules: Trinity: Energy Vampire interval never grows (4 pulses at 9 s / 2.25 s, 8 at 200%); Link rounds down; Blessing 75% cap; Helminth Well 120 s', () => {
    // EV rank 3: D 100% 9 / 2.25 = 4 pulses, 4 x 25 = 100 energy; D 200% 18 / 2.25 = 8, 200; D 50% 4.5 / 1.125 = 4.
    // Link 3 x 1.3 = 3.9 -> 3; x 1.34 = 4.02 -> 4. Blessing 50 x 1.6 = 80 -> 75.
    const ev = ab('Energy Vampire', [st('strength', 'strength', [10, 15, 20, 25], 'energy restored per pulse'), st('duration', 'duration', [5, 6, 7, 9], 'duration', { unit: 's' }),
      st('duration', 'duration', [1.25, 1.5, 1.75, 2.25], 'pulse interval', { unit: 's' })]);
    const link = ab('Link', [st('strength', 'strength', [1, 2, 2, 3], 'affected enemies')]);
    const bl = ab('Blessing', [st('strength', 'strength', [25, 30, 40, 50], 'damage reduction', pc)]);
    const well = ab('Well of Life', [st('misc', null, [60], 'revive cooldown', { unit: 's' })]);
    const e = d => B.withRules(ev, 3, { duration: d });
    return extra(e(1), /Pulses/).value === 4 && close(extra(e(1), /Energy/).value, 100) && extra(e(2), /Pulses/).value === 8 && close(extra(e(2), /Energy/).value, 200) &&
      close(e(2).rows[2].value, 2.25) && extra(e(0.5), /Pulses/).value === 4 && close(e(0.5).rows[2].value, 1.125) &&
      B.withRules(link, 3, { strength: 1.3 }).rows[0].value === 3 && B.withRules(link, 3, { strength: 1.34 }).rows[0].value === 4 &&
      close(B.withRules(bl, 3, { strength: 1.6 }).rows[0].value, 75) && B.withRules(well, 3, {}).rows[0].value === 60 && B.withRules(well, 3, {}, { helminth: true }).rows[0].value === 120;
  });
  T('ability rules: Garuda: Blood Altar heals 25% of missing health rounded up; Bloodletting 40% / (2 - 130%); Seeking Talons 100% cap and 12 + targets', () => {
    // Altar rank 3: 1000 x 25% = 250; 333 x 25% = 83.25 -> 84. Bloodletting at 130% Efficiency: 40 / 0.7 = 57.142857%,
    // x 300 = 171.43 energy; at 25% health half: 28.571%. Talons 75 x 1.34 = 100.5 -> 100; 5 enemies: 17 talons, 3 each at least.
    const alt = ab('Blood Altar', [st('strength', 'strength', [15, 17, 20, 25], 'health per sec', pc)]);
    const bld = ab('Bloodletting', [st('energy', 'efficiency', [0]), st('efficiency', null, [18, 22, 30, 40], 'energy gain', pc)]);
    const tal = ab('Seeking Talons', [st('strength', 'strength', [75], 'Slash status chance', pc), st('misc', null, [12], 'initial projectile count')]);
    const h = m => extra(B.withRules(alt, 3, {}, { conditions: { missing: m } }), /restored/).value;
    const bl = c => B.withRules(bld, 3, { efficiency: 1.3 }, { conditions: c });
    const t = B.withRules(tal, 3, { strength: 1.34 }, { conditions: { targets: 5 } });
    return h(1000) === 250 && h(333) === 84 && close(extra(bl({}), /% of maximum/).value, 40 / 0.7) && close(extra(bl({ maxEnergy: 300 }), /^Energy restored$/).value, 120 / 0.7) &&
      close(extra(bl({ health: 25 }), /% of maximum/).value, 20 / 0.7) && close(t.rows[0].value, 100) && extra(t, /^Talons/).value === 17 && extra(t, /Hits/).value === 3;
  });
  T('ability rules: Harrow: Penance 4 + 1.54 s per 100 shields up to 120 s; Thurible 7.9643 per kill (the page\'s example); Covenant 50% / 200% caps', () => {
    // Penance rank 3, 1000 shields: 4 + 15.4 = 19.4 s, heal 500; 10,000 at 150%: (4 + 154) x 1.5 = 237 -> 120.
    // Thurible (page): 1 + 25 x 15% / 0.7 x 1.3 = 7.9643, weak point x4 = 31.857. Covenant: 1000 prevented: 5 + 15 = 20%, x4 = 80%;
    // 3000: 50% and 200% exactly; 200% Strength, 1000: 40% and 160%; 5000: 80 -> 50, 320 -> 200. Condemn 5 x 150 = 750.
    const pen = ab('Penance', [st('strength', 'strength', [50], 'initial heal', pc), st('duration', 'duration', [4], 'base time', { unit: 's' }),
      st('duration', 'duration', [1.25, 1.33, 1.43, 1.54], 'bonus per 100 shields', { unit: 's' }), st('misc', null, [120], 'max duration', { unit: 's' })]);
    const th = ab('Thurible', [st('strength', 'strength', [10, 10.83, 12.5, 15], 'energy convert', pc), st('misc', null, [4], 'Weak Point multiplier')]);
    const cov = ab('Covenant', [st('strength', 'strength', [5], 'base critical chance', pc), st('strength', 'strength', [1.5], 'critical chance per 100 damage', pc),
      st('misc', null, [50], 'bodyshot critical chance cap', pc), st('misc', null, [200], 'weak point critical chance cap', pc)]);
    const con = ab('Condemn', [st('strength', 'strength', [100, 110, 125, 150], 'shields per enemy')]);
    const p = (s, sh) => B.withRules(pen, 3, s, { conditions: { shields: sh } });
    const tr = B.withRules(th, 3, { strength: 1.3, efficiency: 1.3 });
    const c = (s, d) => B.withRules(cov, 0, s, { conditions: { prevented: d } });
    return close(extra(p({}, 1000), /Duration/).value, 19.4) && close(extra(p({}, 1000), /Health/).value, 500) && close(extra(p({ duration: 1.5 }, 10000), /Duration/).value, 120) &&
      close(extra(p({ duration: 1.5 }, 10000), /Duration/).uncapped, 237) && Math.abs(extra(tr, /per kill/).value - 7.9643) < 1e-4 && Math.abs(extra(tr, /weak point/).value - 31.857) < 1e-3 &&
      close(extra(c({}, 1000), /body/).value, 20) && close(extra(c({}, 1000), /weak/).value, 80) && close(extra(c({}, 3000), /body/).value, 50) && extra(c({}, 3000), /weak/).capped === undefined &&
      close(extra(c({ strength: 2 }, 1000), /weak/).value, 160) && close(extra(c({}, 5000), /body/).value, 50) && close(extra(c({}, 5000), /weak/).value, 200) &&
      close(extra(B.withRules(con, 3, {}), /Shields/).value, 750);
  });
  T('ability rules: Revenant: Mesmer Skin charges round up (255%: 15.3 -> 16, the page\'s example)', () => {
    const ms = ab('Mesmer Skin', [st('strength', 'strength', [3, 4, 5, 6], 'number of charges')]);
    return B.withRules(ms, 3, { strength: 2.55 }).rows[0].value === 16 && B.withRules(ms, 3, {}).rows[0].value === 6;
  });
  T('ability rules: Cyte-09: Seek adds to the weak point sum ((1.25 + 3.5 + 0.75) on a Drahk head); Evade 10 kills to its cap (Helminth 3); Neutralizer 318.75', () => {
    // Seek page: 1.25 + 3.5 + 0.75 = 5.5 (x 1.5 on the page). Evade: (30 - 10) / 2 = 10 at any Duration; Helminth (15 - 10) / 2 = 2.5 -> 3,
    // its cap row 15 x 1.2 = 18 s. Neutralize rank 3: 255 x 1.25 = 318.75; last ricochet x 0.8^4 = 130.56; grenade 20 x 1.25 = 25.
    const sk = ab('Seek', [st('strength', 'strength', [30, 45, 60, 75], 'weak point damage', pc)]);
    const ev = ab('Evade', [st('duration', 'duration', [10], 'invisible duration', { unit: 's' }), st('duration', 'duration', [2], 'duration extend', { unit: 's' }),
      st('duration', 'duration', [30], 'duration cap', { unit: 's' })]);
    ev.helminth = { numbers: [{ scalesWith: 'duration', values: [15], label: 'maximum duration' }] };
    const nz = ab('Neutralize', [st('strength', 'strength', [1, 1.08, 1.16, 1.25], 'damage multiplier', { unit: 'x' }), st('misc', null, [4], 'number of ricochets'),
      st('misc', null, [20], 'damage loss per ricochet', pc)]);
    const n = B.withRules(nz, 3, {}), eh = B.withRules(ev, 0, { duration: 1.2 }, { helminth: true });
    return close(extra(B.withRules(sk, 3, {}, { conditions: { part: 1.25, other: 350 } }), /sum/).value, 5.5) &&
      extra(B.withRules(ev, 0, { duration: 1.7 }), /kills/).value === 10 && extra(eh, /kills/).value === 3 && close(eh.rows[2].value, 18) &&
      close(extra(n, /Shot/).value, 318.75) && close(extra(n, /ricochet/).value, 318.75 * 0.4096) && close(extra(n, /Grenade/).value, 25);
  });
  T('ability rules: Ivara: Navigator growth / Duration (1 / 1.3 a second, the page\'s example); Prowl 500 x (1 + 0.4 x 1.3) = 760 and steal time 2.5 / 1.3', () => {
    // Navigator rank 3 at 130% Duration and Strength: growth 0.76923/s; after 3 s 1 + 2.3077 = 3.3077x; max 6.5x after 5.5 x 1.3 = 7.15 s.
    // Prowl (page): 1 + 0.4 x 1.3 = 1.52, so 500 -> 760; steal 2.5 / 1.3 = 1.923 s; loot chance 100 x 1.5 -> 100.
    const nav = ab('Navigator', [st('strength', 'strength', [2, 3, 4, 5], 'maximum multiplier', { unit: 'x' }), st('duration', 'duration', [0.25, 0.5, 0.75, 1], '-1 multiplier growth', { unit: 'x' })]);
    const pr = ab('Prowl', [st('strength', 'strength', [10, 20, 30, 40], 'headshot bonus', pc), st('strength', 'strength', [100], 'loot chance', pc),
      st('duration', 'duration', [4, 3.5, 3, 2.5], 'steal time', { unit: 's' })]);
    const nv = B.withRules(nav, 3, { strength: 1.3, duration: 1.3 }, { conditions: { seconds: 3 } });
    const p = B.withRules(pr, 3, { strength: 1.3, duration: 1.3 });
    return close(nv.rows[1].value, 1 / 1.3) && close(extra(nv, /after/).value, 1 + 3 / 1.3) && close(extra(nv, /to the maximum/).value, 7.15) &&
      close(500 * extra(p, /Headshot/).value, 760) && close(p.rows[2].value, 2.5 / 1.3) && close(B.withRules(pr, 3, { strength: 1.5 }).rows[1].value, 100);
  });

  // ---- Re-evaluation of what batches 1-4 had left open (pages re-read 2026-11-24) ------------------------------------
  T('ability rules: Molecular Prime wave 5 + 5 x 6 x 150% = 50 m (page); Slash Dash max(1, 0.25 x (combo - 1)) = 2.75x at 12x, 3.0x at 13x; Kumihimo triple sixes 2,781.25 x dice', () => {
    const mp = ab('Molecular Prime', [st('duration', 'duration', [2, 3, 4, 6], 'wave duration', { unit: 's' }), st('misc', null, [5], 'starting wave radius'), st('misc', null, [5], 'wave speed')]);
    const sd = c => extra(B.withRules(ab('Slash Dash', []), 0, {}, { conditions: { combo: c } }), /Combo/).value;
    const ku = ab('Kumihimo', [st('strength', 'strength', [10, 15, 20, 25], 'dice roll star bounce and thread contact damage', { unit: 'x' })]);
    const k = r => B.withRules(ku, r, {}, { conditions: { dice: 10, sixes: 1 } });
    return close(extra(B.withRules(mp, 3, { duration: 1.5 }), /Wave radius/).value, 50) && close(sd(12), 2.75) && close(sd(13), 3) && close(sd(6), 1.25) && close(sd(3), 1) &&
      close(extra(k(3), /triple/).value, 27812.5) && !extra(k(2), /triple/);
  });
  // Tabbed abilities: their numbers are the table's rows tagged with a tab (the page's `sub =` tabs), so these tests read
  // the real table (synchronously, as the real-table test does).
  let realCache = null;
  const real = () => {
    if (!realCache) { const x = new XMLHttpRequest(); x.open('GET', '../../app/data/wiki/abilities.json', false); x.send(); realCache = JSON.parse(x.responseText); }
    return realCache;
  };
  const realAb = name => Object.assign({ name }, JSON.parse(JSON.stringify(real().abilities[name])));
  T('ability rules: Elemental Ward\'s page examples from its tabs in the table: Health floor(370 x 2.715) = 1004, Shields 884, arc 100 x 10 x 1.3 = 1300, Armor 1437; Toxin chance capped at 100%', () => {
    const ew = realAb('Elemental Ward');
    const w = (e, s, c, a) => B.withRules(a || ew, 3, s, { conditions: Object.assign({ element: e }, c || {}) });
    // The rule follows the table: a Heat tab whose Health bonus reads 100% at rank 3 gives floor(370 x (1 + 1 + 1)) = 1110.
    const edited = realAb('Elemental Ward');
    edited.stats.find(s => s.tab === 'Heat' && s.label === 'Health bonus').values = [1, 1, 1, 100];
    return extra(w(1, { strength: 1.3 }), /Health with/).value === 1004 && extra(w(2, { strength: 1.3 }), /Shield with/).value === 884 && close(extra(w(2, { strength: 1.3 }), /Arc discharge/).value, 1300) &&
      close(extra(w(2, {}, { lost: 5 }), /Arc discharge/).value, 200) && extra(w(4, { strength: 1.3 }), /Armor with/).value === 1437 &&
      close(extra(w(3, { strength: 2.5 }), /Chance every/).value, 100) && close(extra(w(3, { duration: 1.2 }), /Reload/).value, 42) &&
      extra(w(1, {}, {}, edited), /Health with/).value === 1110 && Number.isNaN(extra(w(1, {}, {}, ab('Elemental Ward', [])), /Health bonus/).value);
  });
  T('abilities: a row from a page tab keeps its tab name through scaled()', () => {
    const r = B.scaled(realAb('Final Verse'), 3, {}).rows.find(x => x.label === 'Overguard gain');
    return r && r.tab === 'Triumph' && r.value === 3000;
  });
  T('ability rules: Final Verse stories from its tabs in the table: Triumph 3000 / 15,000, Tragedy 6500 + 3 x remaining DoT (1 billion cap), Pageflight 300', () => {
    // Rank 3, 100%: Tragedy with 10,000 still to tick: 6500 + 30,000 = 36,500. Pageflight vulnerability 30 s x 1.2 = 36 s.
    const fv = (s, c) => B.withRules(realAb('Final Verse'), 3, s, { conditions: c });
    return close(extra(fv({}, { story: 1 }), /on cast/).value, 3000) && close(extra(fv({}, { story: 1 }), /cap/).value, 15000) && close(extra(fv({}, { story: 2, dot: 10000 }), /Tragedy/).value, 36500) &&
      close(extra(fv({}, { story: 2, dot: 1e9 }), /Tragedy/).value, 1e9) && close(extra(fv({}, { story: 4 }), /Paragrimm/).value, 300) && close(extra(fv({ duration: 1.2 }, { story: 4 }), /Vulnerability duration/).value, 36);
  });
  T('ability rules: Mallet stores a hit x (1 + rest beats) x 2.5 (the page\'s 8x example) and decays 1/N before each pulse; one percussive beat deals nothing', () => {
    // 100 with 7 rests at rank 3: 100 x 8 x 2.5 = 2000; 8 percussive beats: first pulse 2000 x 7/8 = 1750; two pulses 1750 + 1531.25 = 3281.25.
    const ml = ab('Mallet', [st('strength', 'strength', [1, 1.5, 2, 2.5], 'damage multiplier', { unit: 'x' })]);
    const m = c => B.withRules(ml, 3, {}, { conditions: Object.assign({ hit: 100, rests: 7, beats: 8 }, c) });
    return close(extra(m({}), /Stored/).value, 2000) && close(extra(m({}), /first pulse/).value, 1750) && close(extra(m({ pulses: 2 }), /pulses over/).value, 3281.25) &&
      extra(m({ beats: 1 }), /pulses over/).value === 0;
  });
  T('ability rules: Resonator radius 6 -> 15 m over 10 charmed (equal steps); Navigator drain 50/s at 23.5 s, 12.5 at the 25% floor, x2 at 50% Duration', () => {
    // Resonator rank 3: 5 charmed 6 + 9 x 0.5 = 10.5; 20 charmed at 150% Range 22.5. Navigator: (3 + 47) = 50; 175% Efficiency 0.25 -> 12.5;
    // 50% Duration (2 - 1) / 0.5 = 2: (3 + 10) x 2 = 26 at 5 s; spent over 10 s at 100%: 25 + 30 + 100 = 155.
    const rs = ab('Resonator', [st('strength', 'strength', [25, 50, 75, 125], 'Blast total damage per song loop, per enemy in range'), st('range', 'range', [3, 4, 5, 6], 'min charm radius'),
      st('range', 'range', [8, 10, 12, 15], 'max charm radius'), st('misc', null, [10], 'enemies to max out charm radius')]);
    const nav = ab('Navigator', [st('energy', 'efficiency', [25]), st('strength', 'strength', [2, 3, 4, 5], 'maximum multiplier'), st('duration', 'duration', [0.25, 0.5, 0.75, 1], '-1 multiplier growth')]);
    const r = (s, n) => extra(B.withRules(rs, 3, s, { conditions: { charmed: n } }), /Charm radius/).value;
    const n = (s, t) => B.withRules(nav, 3, s, { conditions: { seconds: t } });
    return close(r({}, 5), 10.5) && close(r({ range: 1.5 }, 20), 22.5) && close(extra(n({}, 23.5), /drain/).value, 50) && close(extra(n({}, 30), /drain/).value, 50) &&
      close(extra(n({ efficiency: 1.75 }, 23.5), /drain/).value, 12.5) && close(extra(n({ duration: 0.5 }, 5), /drain/).value, 26) && close(extra(n({}, 10), /spent/).value, 155);
  });
  T('ability rules: Neutralizer adds its multiplier to Serration (255 x 2.9 = 739.5); Dread Mirror Heart (100 + 1000) x 2 = 2200, x4 after 3 s of charging', () => {
    // Dread Mirror rank 3: a 500-health victim counts as 1000 -> 10% = 100; instant kill of 50,000: 20% = 10,000 x 2 = 20,000.
    const nz = ab('Neutralize', [st('strength', 'strength', [1, 1.08, 1.16, 1.25], 'damage multiplier', { unit: 'x' }), st('misc', null, [4], 'number of ricochets'), st('misc', null, [20], 'damage loss per ricochet', pc)]);
    const dm = ab('Dread Mirror', [st('strength', 'strength', [1, 1.5, 1.75, 2], 'damage capture multiplier', { unit: 'x' }), st('misc', null, [10], 'health to Heart damage', pc),
      st('misc', null, [20], 'health to Heart damage on instant kill', pc), st('misc', null, [100], 'charge damage per sec', pc)]);
    const d = c => B.withRules(dm, 3, {}, { conditions: c });
    return close(extra(B.withRules(nz, 3, {}, { conditions: { mods: 165 } }), /Shot/).value, 739.5) && close(extra(d({ health: 500, blocked: 1000 }), /stored/).value, 2200) &&
      close(extra(d({ health: 500, blocked: 1000, charge: 3 }), /explosion/).value, 8800) && close(extra(d({ health: 50000, killed: 1 }), /stored/).value, 20000);
  });

  // ---- Batch 5: Mesa, Nokko, Wukong, Dagath, Mirage, Sevagoth, Voruna, Xaku, Narin, Equinox, Oraxia (pages read 2026-11-24) ----
  T('ability rules: Mesa: Ballistic Battery Lanka 300 x 2.65 + 5000 = 5795 (page); Shooting Gallery Lex 130 x 3.525 = 458.25 (page); Shatter Shield 95%; Peacemaker 782.8 on burst 8 (page)', () => {
    // Battery rank 3: 100-damage hits store min(140, 70) = 70 each; 100 hits = 7000 -> 5000. Peacemaker page example: Intensify,
    // Hornet Strike 220%, Convulsion 90%, burst 8: 50 x 1.6 x (1 + 1.5 x 1.3 + 2.2) x 1.9 = 782.8. Focus ring at 400% Range: atan(2 tan 15°) = 28.187°.
    const bb = ab('Ballistic Battery', [st('strength', 'strength', [40, 50, 60, 70], 'damage percentage', pc), st('strength', 'strength', [20, 50, 90, 140], 'max damage per instance'),
      st('strength', 'strength', [2000, 3000, 4000, 5000], 'max stored damage')]);
    const sg = ab('Shooting Gallery', [st('strength', 'strength', [10, 15, 20, 25], 'damage bonus', pc)]);
    const ss = ab('Shatter Shield', [st('strength', 'strength', [50, 60, 70, 80], 'damage reduction', pc)]);
    const pm = ab('Peacemaker', [st('strength', 'strength', [100, 115, 133, 150], 'base damage bonus', pc), st('range', 'range', [15], 'minimum FoV'), st('misc', null, [50], 'base damage'),
      st('misc', null, [150], 'ramp up damage bonus', pc)]);
    const b = B.withRules(bb, 3, {}, { conditions: { hit: 100, hits: 100, weapon: 300, mods: 165 } });
    return close(extra(b, /per hit/).value, 70) && close(extra(b, /after/).value, 5000) && close(extra(b, /Next shot/).value, 5795) &&
      close(130 * extra(B.withRules(sg, 3, { strength: 1.3 }, { conditions: { mods: 220 } }), /multiplier/).value, 458.25) && close(B.withRules(ss, 3, { strength: 1.19 }).rows[0].value, 95) &&
      Math.abs(extra(B.withRules(pm, 3, { strength: 1.3 }, { conditions: { burst: 8, mods: 220, elemental: 90 } }), /Damage per shot/).value - 782.8) < 1e-9 &&
      Math.abs(extra(B.withRules(pm, 3, { range: 4 }), /focus ring/).value - 28.1867) < 1e-3 && close(extra(B.withRules(pm, 3, {}), /focus ring/).value, 15);
  });
  T('ability rules: Nokko: Brightbonnet Strength bonus capped at 150% (300% invigorated; Helminth 20% at rank 3); Sporespring 2500 x 1.5^2 x 2 = 11,250 (page)', () => {
    const bn = Object.assign(ab('Brightbonnet', [st('strength', 'strength', [10, 12, 13, 15], 'Energy restore'), st('strength', 'strength', [15, 20, 25, 30], 'bonus', pc), st('misc', null, [150, 300], 'Ability Strength bonus caps', pc)]),
      { helminth: { numbers: [{ scalesWith: 'strength', values: [6.67, 8, 8.67, 10], label: 'energy restore' }] } });
    const sp = ab('Sporespring', [st('strength', 'strength', [1750, 2000, 2250, 2500], 'Toxin damage'), st('misc', null, [1.5], 'Bounce Damage Multiplier'), st('misc', null, [75], 'Initial Critical Chance', pc),
      st('misc', null, [2], 'Critical Damage'), st('misc', null, [25], 'Flat Critical Chance per Bounce', pc)]);
    const s = (st2, c, h) => B.withRules(bn, 3, st2, { conditions: c, helminth: h });
    const p = B.withRules(sp, 3, {}, { conditions: { bounce: 2 } });
    return close(extra(s({ strength: 1.3 }, {}), /Strength bonus/).value, 39) && close(extra(s({ strength: 6 }, {}), /Strength bonus/).value, 150) &&
      close(extra(s({ strength: 6 }, { invigorated: 1 }), /Strength bonus/).value, 180) && close(extra(s({}, {}, true), /Strength bonus/).value, 20) && close(s({}, {}, true).rows[0].value, 10) &&
      close(extra(p, /Critical hit/).value, 11250) && close(extra(p, /Critical chance/).value, 125);
  });
  T('ability rules: Wukong: Defy spin 500 + 1000 x 7.5 = 8000, armour 100-1500 (Helminth 750); Primal Fury +5.5 m at 12x; Cloud Walker 1% a meter', () => {
    const df = ab('Defy', [st('strength', 'strength', [4, 5, 6, 7.5], 'damage multiplier', { unit: 'x' }), st('strength', 'strength', [0.8, 1, 1.2, 1.5], 'armor multiplier', { unit: 'x' }),
      st('misc', null, [500], 'minimum damage'), st('misc', null, [100], 'min. armor bonus'), st('misc', null, [1500], 'armor bonus cap')]);
    const d = (a, h) => B.withRules(df, 3, {}, { conditions: { absorbed: a }, helminth: h });
    const pf = ab('Primal Fury', [st('misc', null, [0.5], 'range increase per combo level', { unit: 'm' })]);
    const cw = ab('Cloud Walker', [st('strength', 'strength', [0.5, 0.6, 0.8, 1], 'health / meter', pc)]);
    return close(extra(d(1000), /Spin/).value, 8000) && close(extra(d(1000), /Armour/).value, 1500) && extra(d(1000), /Armour/).capped === undefined && close(extra(d(50), /Armour/).value, 100) &&
      close(extra(d(2000), /Armour/).uncapped, 3000) && close(extra(d(2000, true), /Armour/).value, 750) &&
      close(extra(B.withRules(pf, 3, {}, { conditions: { combo: 12 } }), /range/).value, 9) && close(extra(B.withRules(cw, 3, {}, { conditions: { meters: 20 } }), /Health/).value, 20);
  });
  T('ability rules: Dagath: Wyrd Scythes slow 95% (Helminth 26% x 3 -> 71%); Doom stores 35% up to 100% (286%); Grave Spirit adds to Vital Sense: 2 x 2.7 = 5.4', () => {
    const ws = Object.assign(ab('Wyrd Scythes', [st('strength', 'strength', [20, 25, 30, 35], 'slow', pc)]), { helminth: { numbers: [{ scalesWith: 'strength', values: [15, 18, 22, 26], label: 'slow' }] } });
    const dm = ab('Doom', [st('strength', 'strength', [35], 'Phantom Wrath damage stored per damage instance', pc)]);
    const gs = ab('Grave Spirit', [st('strength', 'strength', [35, 40, 45, 50], 'critical damage bonus', pc), st('strength', 'strength', [70, 80, 90, 100], 'Doom critical damage bonus', pc)]);
    const g = B.withRules(gs, 3, {}, { conditions: { crit: 2, mods: 120 } });
    return close(B.withRules(ws, 3, { strength: 3 }).rows[0].value, 95) && close(B.withRules(ws, 3, { strength: 3 }, { helminth: true }).rows[0].value, 71) &&
      close(extra(B.withRules(dm, 0, {}, { conditions: { dealt: 10000 } }), /Wrath/).value, 3500) && close(extra(B.withRules(dm, 0, { strength: 3 }, { conditions: { dealt: 10000 } }), /Wrath/).value, 10000) &&
      close(extra(g, /^Critical multiplier$/).value, 5.4) && close(extra(g, /Doomed/).value, 6.4);
  });
  T('ability rules: Mirage: Hall of Mirrors 2 x 40% gun, 4 x 20% melee at rank 3, chances back to 100% at 250%; Eclipse DR 90% (Helminth 75%), Solar 1 + 2 x 1.3 (Helminth 1.39)', () => {
    const hm = ab('Hall of Mirrors', [st('strength', 'strength', [5, 10, 15, 20], 'melee weapon damage', { unit: '%', times: [1, 2, 3, 4] }), st('strength', 'strength', [5, 20, 22.5, 40], 'ranged weapon damage', { unit: '%', times: [1, 1, 2, 2] }),
      st('strength', 'strength', [0.05, 0.2, 0.225, 0.4], 'Modified Critical and Status Chance'), st('misc', null, [1, 2, 3, 4], 'holograms')]);
    const ec = Object.assign(ab('Eclipse', [st('strength', 'strength', [25, 40, 60, 75], 'damage reduction', pc), st('strength', 'strength', [50, 100, 150, 200], 'weapon and melee damage bonus', pc)]),
      { helminth: { numbers: [{ scalesWith: 'strength', values: [2, 9, 15, 30], label: 'damage bonus' }] } });
    const h = s => B.withRules(hm, 3, { strength: s });
    return close(extra(h(1), /per firing/).value, 40) && close(extra(h(1), /Gun damage of all/).value, 80) && close(extra(h(1), /Melee/).value, 80) && close(extra(h(1), /chance/).value, 40) &&
      close(extra(h(3), /chance/).value, 100) && close(B.withRules(ec, 3, { strength: 1.3 }).rows[0].value, 90) && close(B.withRules(ec, 3, { strength: 1.3 }, { helminth: true }).rows[0].value, 75) &&
      close(extra(B.withRules(ec, 3, { strength: 1.3 }), /Solar/).value, 3.6) && close(extra(B.withRules(ec, 3, { strength: 1.3 }, { helminth: true }), /Solar/).value, 1.39);
  });
  T('ability rules: Sevagoth: Sow full to half range, 25% at the edge (2500 -> 625); Gloom drains 0.75 an enemy, 10 at most (7.5/s, 1.875 at the 25% floor)', () => {
    const sw = ab('Sow', [st('strength', 'strength', [100, 150, 200, 250], 'True damage per second'), st('duration', 'duration', [5, 8, 11, 10], undefined, { unit: 's' })]);
    const gl = ab('Gloom', [st('strength', 'strength', [25, 30, 33, 35], 'slow', pc)]);
    const s = d => extra(B.withRules(sw, 3, {}, { conditions: { distance: d } }), /True damage/).value;
    const g = (st2, n) => extra(B.withRules(gl, 3, st2, { conditions: { enemies: n } }), /drain/).value;
    return close(s(0), 2500) && close(s(50), 2500) && close(s(75), 1562.5) && close(s(100), 625) && close(g({}, 10), 7.5) && close(g({}, 20), 7.5) && close(g({}, 4), 3) && close(g({ efficiency: 1.75 }, 10), 1.875) &&
      close(B.withRules(gl, 3, { strength: 3 }).rows[0].value, 95);
  });
  T('ability rules: Voruna: Lycath\'s Hunt 8 kills to 60 s (Helminth orbs 50%); Ulfrun\'s Descent 526,500 and 1,105,650 over 6 s (the page\'s example)', () => {
    const lh = ab('Lycath\'s Hunt', [st('duration', 'duration', [8, 12, 16, 20], 'duration', { unit: 's' }), st('duration', 'duration', [2, 3, 4, 5], 'extra time per conditional kill', { unit: 's' }),
      st('misc', null, [100], 'health orb drop chance on melee kill', pc), st('misc', null, [60], 'duration cap', { unit: 's' })]);
    const ud = ab('Ulfrun\'s Descent', [st('strength', 'strength', [2000, 3000, 4000, 5000], 'Slash damage on target'), st('misc', null, [20], 'critical chance', pc), st('misc', null, [1.5], 'critical damage multiplier', { unit: 'x' }),
      st('misc', null, [100], 'bonus damage from status effect', pc), st('misc', null, [200], 'damage bonus on kill', pc), st('misc', null, [5], 'critical chance bonus on kill', pc),
      st('misc', null, [0.1], 'critical damage multiplier bonus on kill', { unit: 'x' })]);
    const u = B.withRules(ud, 3, { strength: 1.3 }, { conditions: { kills: 4, shroud: 2.6, status: 1 } });
    return extra(B.withRules(lh, 3, {}), /Kills/).value === 8 && B.withRules(lh, 3, {}, { helminth: true }).rows[2].value === 50 &&
      close(extra(u, /lunge damage/).value, 526500) && close(extra(u, /Slash status/).value, 1105650) && close(extra(u, /Critical chance/).value, 40);
  });
  T('ability rules: Xaku: Grasp of Lohk 50 x 1.3 x level 100 = 6500 (page), weapons 6 at 115% and 7 at 130% (page); Deny 4000 x 1.3 x 7 x 1.5 = 54,600 (page); Gaze strip 100%', () => {
    const gl = ab('Grasp of Lohk', [st('strength', 'strength', [20, 30, 40, 50], 'Void scaling damage'), st('range', 'range', [3, 4, 5, 6], 'max targets')]);
    const lost = realAb('The Lost');
    const gaze = B.withRules(lost, 3, { strength: 2.5 }).rows.find(r => r.tab === 'Gaze' && r.label === 'defense reduction');
    return close(extra(B.withRules(gl, 3, { strength: 1.3 }, { conditions: { level: 100 } }), /Void/).value, 6500) && B.withRules(gl, 3, { range: 1.15 }).rows[1].value === 6 &&
      B.withRules(gl, 3, { range: 1.3 }).rows[1].value === 7 && close(extra(B.withRules(lost, 3, { strength: 1.3 }, { conditions: { replicas: 6, untime: 1 } }), /Deny/).value, 54600) &&
      close(gaze.value, 100) && close(gaze.uncapped, 125);
  });
  T('ability rules: Narin: Naraemagi 20 x 75 = 1500; Hakchum 2.5x Cold, storm 250/s; Nurinarim marked frozen slash 80,000, explosion 20,000, strip 50%', () => {
    const nm = ab('Naraemagi', [st('strength', 'strength', [40, 50, 60, 75], 'Shields Restored or Overguard granted')]);
    const hk = ab('Hakchum', [st('strength', 'strength', [100], 'Cold Damage per second'), st('strength', 'strength', [120, 130, 140, 150], 'Cold Damage Vulnerability', pc)]);
    const nr = ab('Nurinarim', [st('strength', 'strength', [12500, 15000, 17500, 20000], 'Cold Icy Slash Damage'), st('strength', 'strength', [6250, 7500, 8750, 10000], 'Cold Explosion Damage'),
      st('strength', 'strength', [2, 3, 4, 5], 'Shield and Armor Reduction per Cold Status Effect when hit', pc), st('duration', 'duration', [20], 'Maximum Duration', { unit: 's' })]);
    const n = c => B.withRules(nr, 3, {}, { conditions: c });
    return close(extra(B.withRules(nm, 3, {}, { conditions: { stacks: 20 } }), /Shields/).value, 1500) && close(extra(B.withRules(hk, 3, {}), /multiplier/).value, 2.5) &&
      close(extra(B.withRules(hk, 3, {}), /Storm/).value, 250) && close(extra(n({}), /removed/).value, 50) && close(extra(n({}), /Slash damage/).value, 80000) &&
      close(extra(n({}), /Explosion/).value, 20000) && close(extra(n({ cold: 5, marked: 0 }), /Slash damage/).value, 20000) && extra(n({ cold: 5 }), /Explosion/).value === 0 &&
      close(extra(n({ unmarked: 10 }), /duration/).value, 16);
  });
  T('ability rules: Equinox (tabs from the table): Pacify 1 - 0.5 / 1.3 = 61.54% inner, 30.77% outer (page); Provoke 26%, capped 50%; Rage 250 x 1.65 = 412.5 (page); Maim falloff', () => {
    const pp = realAb('Pacify & Provoke'), rr = realAb('Rest & Rage');
    const p = (s, c) => B.withRules(pp, 3, s, { conditions: c });
    const mm = ab('Mend & Maim', []);
    const m = c => B.withRules(mm, 3, {}, { conditions: c });
    return close(extra(p({ strength: 1.3 }, { ring: 1 }), /Pacify/).value, 100 * (1 - 0.5 / 1.3)) && close(extra(p({ strength: 1.3 }, { ring: 4 }), /Pacify/).value, 50 * (1 - 0.5 / 1.3)) &&
      close(extra(p({ strength: 1.3 }, {}), /Provoke/).value, 26) && close(extra(p({ strength: 3 }, {}), /Provoke/).value, 50) && close(extra(p({ strength: 3 }, { augment: 1 }), /Provoke/).value, 60) &&
      close(250 * extra(B.withRules(rr, 3, { strength: 1.3 }), /enraged/).value, 412.5) && close(extra(m({ stored: 10000, distance: 50 }), /Maim/).value, 5000) &&
      close(extra(m({ stored: 10000, allies: 3 }), /Mend/).value, 2500);
  });
  T('ability rules: Oraxia: Scuttler 188.6 at level 30 and below (page); Silken Stride (675 x 5.4) x 2.3 = 8383.5, blast radius 10 m cap; Helminth web 6.67 m; Metronome adds to mods', () => {
    const wb = ab('Widow\'s Brood', [st('misc', null, [50], 'Toxin damage Scuttler damage')]);
    const ss = ab('Silken Stride', [st('strength', 'strength', [1.25, 1.5, 1.75, 2], 'Health Bonus', { unit: 'x' }), st('range', 'range', [5], 'Explosion Radius', { unit: 'm' })]);
    const we = Object.assign(ab('Webbed Embrace', [st('range', 'range', [5, 7, 8, 10], 'Radius', { unit: 'm' })]), { helminth: { numbers: [{ scalesWith: 'range', values: [6.67], label: 'range' }] } });
    const mt = ab('Metronome', [st('strength', 'strength', [12, 20, 25, 30], 'multishot bonus', pc), st('strength', 'strength', [20, 25, 25, 30], 'melee damage bonus', pc)]);
    const w = l => extra(B.withRules(wb, 0, {}, { conditions: { level: l } }), /Scuttler/).value;
    const mtr = B.withRules(mt, 3, {}, { conditions: { multishot: 90 } });
    return Math.abs(w(30) - 188.6) < 0.05 && close(w(10), w(30)) && w(100) > w(30) &&
      close(extra(B.withRules(ss, 3, { strength: 1.3 }, { conditions: { base: 675, mods: 440 } }), /Health/).value, 675 * 5.4 * 2.3) && close(B.withRules(ss, 3, { range: 2.5 }).rows[1].value, 10) &&
      close(B.withRules(we, 3, {}, { helminth: true }).rows[0].value, 6.67) && close(extra(mtr, /Multishot/).value, 2.2) && close(extra(mtr, /Melee/).value, 1.3);
  });

  // ---- Batch 6 (real table rows; worked by hand) ----
  T('ability rules: Baruuk: Desolate Hands 8 x 1.3 -> 10 daggers, 90% (100% uncapped), ally 5 -> 50%; Serene Storm 325 / 975 / 650 / 5200 / 20800, DR capped 40%; Elude 360°', () => {
    const dh = realAb('Desolate Hands'), ss = realAb('Serene Storm'), el = realAb('Elude');
    const d = (s, c) => B.withRules(dh, 3, s, { conditions: c || {} });
    const dr = extra(d({ strength: 1.3 }), /Damage reduction with/);
    const s = B.withRules(ss, 3, { strength: 1.3 });
    // 250 x 1.3 = 325; wall 3x = 975; aerial 2x = 650; ground finisher 16x = 5200; prompted 64x = 20800. DR 25 x 2 = 50 -> 40.
    return extra(d({ strength: 1.3 }), /Daggers \(/).value === 10 && dr.value === 90 && dr.uncapped === 100 && extra(d({ strength: 1.3 }), /ally can carry/).value === 5 &&
      extra(d({}), /Damage reduction with/).value === 80 && extra(d({}, { used: 3 }), /Damage reduction with/).value === 50 && extra(d({}), /Damage reduction of an ally/).value === 40 &&
      close(extra(s, /Normal attack/).value, 325) && close(extra(s, /Wall/).value, 975) && close(extra(s, /Aerial/).value, 650) && close(extra(s, /Slam/).value, 325) &&
      close(extra(s, /Ground finisher/).value, 5200) && close(extra(s, /Prompted/).value, 20800) &&
      B.withRules(ss, 3, { strength: 2 }).rows.find(r => r.label === 'damage reduction').value === 40 && B.withRules(el, 3, { range: 2.5 }).rows.find(r => r.label === 'evasion angle').value === 360;
  });
  T('ability rules: Saryn: Spores (10 + 2 x 7 x 30) = 430/s, 3 spores 1290, Miasma 5160, 100,000 cap, decay 5% floors; Toxic Lash 200 x 0.3 x 1.3 = 78, ticks 39 (page); Molt 1150; Miasma 900', () => {
    const sp = realAb('Spores'), tl = realAb('Toxic Lash'), mo = realAb('Molt'), mi = realAb('Miasma');
    const s = (st2, c) => B.withRules(sp, 3, st2, { conditions: c || {} });
    const big = extra(s({ strength: 2 }, { seconds: 3600 }), /per spore/);
    const row = (r, l) => r.rows.find(x => x.label === l).value;
    const t = c => B.withRules(tl, 3, { strength: 1.3 }, { conditions: c });
    // Reset decay 20 - 10 x (S - 1): 20 at 100%, 17 at 130%, 5 at 250%; decay 10 / Duration: 5 at 200%. Status 50 x 2.5 -> 100.
    return close(extra(s({}), /per spore/).value, 430) && close(extra(s({}), /enemy with 3 spores/).value, 1290) && close(extra(s({}), /Miasma/).value, 5160) &&
      big.value === 100000 && close(big.uncapped, 100820) && close(row(s({}), 'reset decay'), 20) && close(row(s({ strength: 1.3 }), 'reset decay'), 17) && close(row(s({ strength: 2.5 }), 'reset decay'), 5) &&
      close(row(s({ duration: 2 }), 'damage decay rate'), 5) && close(row(s({}), 'damage decay rate'), 10) && row(s({ strength: 2.5 }), 'Corrosive status chance') === 100 &&
      close(extra(t({}), /Extra Toxin/).value, 78) && close(extra(t({}), /per tick/).value, 39) && close(extra(t({ melee: 1, spored: 1 }), /Extra Toxin/).value, 312) &&
      close(extra(B.withRules(mo, 3, { strength: 1.3 }, { conditions: { absorbed: 100 } }), /Decoy/).value, 1150) &&
      close(extra(B.withRules(mi, 3, {}), /over the cast/).value, 900) && close(extra(B.withRules(mi, 3, {}), /spored/).value, 600);
  });
  T('ability rules: Titania and Vauban: Razorwing 10 flies, 80 x 1.3 x 1.75 = 182; Minelayer nail 300 x 1.3 x 11 = 4290 (page), pad 1.325x; Photon Strike 2500 x 1.3 x 1.25 x 11 (page); Bastille 600 armour in 5 s', () => {
    const rw = realAb('Razorwing'), ml = realAb('Minelayer'), ps = realAb('Photon Strike'), bs = realAb('Bastille');
    const m = (lv, s) => B.withRules(ml, 3, s || { strength: 1.3 }, { conditions: { level: lv } });
    const p = B.withRules(ps, 3, { strength: 1.3 }, { conditions: { level: 101, held: 1 } });
    // Bastille: 20 a second x (2 x 3 armoured) = 120 a second, 600 in 5 s, cap 1500 in 12.5 s; strip 10% a second, all in 10 s.
    const b = B.withRules(bs, 3, {}, { conditions: { armored: 3, enemies: 0, seconds: 5 } });
    return extra(B.withRules(rw, 3, {}, { conditions: { tributes: 4 } }), /Razorflies/).value === 10 && extra(B.withRules(rw, 3, {}, { conditions: { tributes: 9 } }), /Razorflies/).value === 10 &&
      close(extra(B.withRules(rw, 3, { strength: 1.3 }, { conditions: { moon: 1 } }), /Razorfly hit/).value, 182) &&
      close(extra(m(101), /nail/).value, 4290) && close(extra(m(10), /nail/).value, 390) && close(extra(m(11), /nail/).value, 780) && close(extra(m(1), /Pad weapon/).value, 1.325) &&
      close(extra(m(1), /Pad movement/).value, 32.5) && close(extra(p, /Explosion/).value, 2500 * 1.3 * 1.25 * 11) && close(extra(p, /Overguard/).value, 2 * 2500 * 1.3 * 1.25 * 11) &&
      close(extra(b, /Armour bonus/).value, 600) && close(extra(b, /armour cap/).value, 12.5) && close(extra(b, /armour removed/).value, 50) && close(extra(b, /strip all/).value, 10) &&
      close(extra(b, /Vortex/).value, 50);
  });
  T('ability rules: Khora and Hildryn: Whipclaw 150 x 1.3 x 12 x 2 = 4680, dome 2340, radius cap 10 m; Venari 1.3x and 3500; Strangledome 500/s; Aegis Storm 15 m/100 low, 4.5 m/600 high; Pillage 100% cap', () => {
    const wc = realAb('Whipclaw'), ve = realAb('Venari'), sd = realAb('Strangledome'), ae = realAb('Aegis Storm'), pi = realAb('Pillage');
    const w = B.withRules(wc, 3, { strength: 1.3 }, { conditions: { combo: 12, ensnared: 1 } });
    const v = B.withRules(ve, 3, { strength: 2 });
    const a = h => B.withRules(ae, 3, {}, { conditions: { height: h } });
    return close(extra(w, /Hit at/).value, 4680) && close(extra(w, /captives/).value, 2340) && B.withRules(wc, 3, { range: 2.5 }).rows.find(r => r.label === 'explosion radius').value === 10 &&
      close(v.rows.find(r => r.label === 'movement speed multiplier').value, 1.3) && close(extra(v, /Snare/).value, 3500) && close(extra(B.withRules(sd, 3, {}), /captive/).value, 500) &&
      close(extra(a(0), /radius/).value, 15) && close(extra(a(0), /Radiation/).value, 100) && close(extra(a(100), /radius/).value, 4.5) && close(extra(a(100), /Radiation/).value, 600) &&
      B.withRules(pi, 3, { strength: 5 }).rows.find(r => /drain per enemy/.test(r.label)).value === 100;
  });
  T('ability rules: Gyre and Grendel: Cathode Grace 91.25% / 65 points / 38 s, 18 kills to 60 s; Feast 17,300 (page); Nourish 2.3x (Helminth 1.78x, Viral 58.5%); Pulverize 2600 / 650 (page); Regurgitate 6467 (page)', () => {
    const cg = realAb('Cathode Grace'), fe = realAb('Feast'), no = realAb('Nourish'), pu = realAb('Pulverize'), rg = realAb('Regurgitate');
    const c = k => B.withRules(cg, 3, { strength: 1.3 }, { conditions: { crit: 25, mods: 200, kills: k } });
    const n = h => B.withRules(no, 3, { strength: 1.3 }, { helminth: h });
    const p = B.withRules(pu, 3, { strength: 1.3 }, { conditions: { eaten: 5 } });
    // Cathode Grace: 25 x (1 + 2 + 0.5 x 1.3) = 91.25; (8 + 3 x 10) = 38 s; 20 kills = 68 -> 60; (60 - 8) / 3 = 17.3 -> 18.
    return close(extra(c(10), /Weapon critical/).value, 91.25) && close(extra(c(10), /Ability critical/).value, 65) && close(extra(c(10), /Duration after/).value, 38) &&
      extra(c(20), /Duration after/).value === 60 && extra(c(0), /Kills to reach/).value === 18 &&
      extra(B.withRules(fe, 3, {}, { conditions: { eaten: 5, level: 101 } }), /Vomit/).value === 17300 && extra(B.withRules(fe, 3, {}, { conditions: { eaten: 5, level: 101 } }), /Armour/).value === 1250 &&
      close(n(false).rows.find(r => r.label === 'energy multiplier').value, 2.3) && close(n(true).rows.find(r => r.label === 'energy multiplier').value, 1.78) &&
      close(n(true).rows.find(r => r.label === 'Viral damage buff').value, 58.5) && close(extra(n(false), /eaten enemy/).value, 2600) &&
      close(extra(p, /Collision/).value, 2600) && close(extra(p, /Ground slam damage/).value, 650) && close(extra(B.withRules(pu, 3, { strength: 1.3 }), /Collision/).value, 650) &&
      close(extra(B.withRules(rg, 3, { strength: 1.3 }, { conditions: { health: 38670 } }), /Impact/).value, 6467) &&
      B.withRules(rg, 3, { strength: 1.34 }).rows.find(r => r.label === 'armor strip').value === 100;
  });
  T('ability rules: Citrine: Preserving Shell 52% + 3 a kill + 2 an assist, 90% cap, two shells 80%; Fractured Blast Helminth 325 / 32% / 13%; Prismatic Gem 40% status', () => {
    const ps = realAb('Preserving Shell'), fb = realAb('Fractured Blast'), pg = realAb('Prismatic Gem');
    const s = (st2, c) => B.withRules(ps, 3, st2, { conditions: c });
    const h = B.withRules(fb, 3, { strength: 1.3 }, { helminth: true });
    // 40 x 1.3 = 52; 3 x 1.3 = 3.9 -> 3; 1 x 1.3 -> 2 (rounded up); 52 + 30 + 10 = 92 -> 90. At 100%: 40 + 18 + 2 = 60, with a 50% shell 1 - 0.4 x 0.5 = 80%.
    return extra(s({ strength: 1.3 }, {}), /Starting/).value === 52 && extra(s({ strength: 1.3 }, {}), /Per kill/).value === 3 && extra(s({ strength: 1.3 }, { kills: 10, assists: 5 }), /After/).value === 90 &&
      close(extra(s({}, { kills: 6, assists: 2, others: 50 }), /other Citrine/).value, 80) && s({ strength: 2.5 }, {}).rows.find(r => r.label === 'initial damage reduction').value === 90 &&
      close(h.rows.find(r => r.label === 'Impact and Slash damage').value, 325) && extra(h, /Health orb/).value === 32 && extra(h, /Energy orb/).value === 13 &&
      extra(B.withRules(fb, 3, { strength: 2.1 }), /Health orb/).value === 105 && close(extra(B.withRules(pg, 3, {}, { conditions: { chance: 20, mods: 0 } }), /status chance/).value, 40);
  });
  T('ability rules: Gauss: Thermal Sunder Blast 1260 x 6 + 570 = 8130 (page), full battery (12000 x D + 750) x S (page), Helminth 450 / 900; Kinetic Plating 84% at 80% (page), 50% floor cap; Redline 75% / 15%, 10 s', () => {
    const ts = realAb('Thermal Sunder'), kp = realAb('Kinetic Plating'), rl = realAb('Redline');
    const t = (s, c, h) => B.withRules(ts, 3, s, { conditions: c, helminth: h });
    const k = (s, b) => extra(B.withRules(kp, 3, s, { conditions: { battery: b } }), /Damage reduction at/).value;
    const r = b => B.withRules(rl, 3, {}, { conditions: { battery: b } });
    return close(extra(t({}, { battery: 70, heatBattery: 80, left: 6 }), /Blast/).value, 8130) &&
      close(extra(t({ strength: 1.3, duration: 2 }, { battery: 100, heatBattery: 100, left: 16 }), /Blast/).value, (12000 * 2 + 750) * 1.3) &&
      close(extra(t({ duration: 2 }, { battery: 100 }), /Status duration/).value, 16) && close(extra(t({}, {}, true), /Cold cast/).value, 450) && close(extra(t({}, {}, true), /Heat cast/).value, 900) &&
      close(k({}, 80), 84) && close(k({ strength: 3 }, 0), 50) && close(k({ strength: 3 }, 100), 100) &&
      close(extra(r(100), /Fire rate/).value, 75) && close(extra(r(0), /Fire rate/).value, 15) && close(extra(r(100), /counter fills/).value, 10);
  });
  T('ability rules: Rhino and Inaros: Rhino Charge 2600 / 18 m / 6.25, Streamline 8.75 (page); Iron Skin (1200 + 2.5 x 480) x 1.3 = 3120 (page); Roar 1.65x, 1.8x with Bane, Helminth 75.9% (page); Scarab Swarm 15,000', () => {
    const rc = realAb('Rhino Charge'), is = realAb('Iron Skin'), ro = realAb('Roar'), sw = realAb('Scarab Swarm');
    const c = (s, i) => B.withRules(rc, 3, s, { conditions: { chain: i } });
    const x = B.withRules(sw, 3, {}, { conditions: { health: 5000 } });
    return close(extra(c({}, 2), /Damage/).value, 2600) && close(extra(c({}, 2), /range/).value, 18) && close(extra(c({}, 2), /Energy/).value, 6.25) &&
      close(extra(c({ efficiency: 1.3 }, 1), /Energy/).value, 8.75) && close(extra(B.withRules(is, 3, { strength: 1.3 }, { conditions: { armor: 480 } }), /Overguard/).value, 3120) &&
      close(extra(B.withRules(ro, 3, { strength: 1.3 }), /Faction/).value, 1.65) && close(extra(B.withRules(ro, 3, {}, { conditions: { bane: 30 } }), /Faction/).value, 1.8) &&
      close(extra(B.withRules(ro, 3, { strength: 2.53 }, { helminth: true }), /Faction/).value, 1.759) && close(extra(x, /half second/).value, 500) && close(extra(x, /Over the swarm/).value, 15000);
  });

  // ---- Batch 7 (real table rows; worked by hand) ----
  T('ability rules: Zephyr and Itzal: Airburst 500 / 675 / 850 = 2025 (page); Tail Wind 0.2 x 15 x 4500 = 13,500 (page); Tornado 3200; Arch Line 4x and the 6.25 floor (page)', () => {
    const ab2 = realAb('Airburst'), tw = realAb('Tail Wind'), to = realAb('Tornado'), al = realAb('Arch Line');
    const a = B.withRules(ab2, 3, {}, { conditions: { enemies: 3 } });
    const t = h => extra(B.withRules(tw, 3, {}, { conditions: { height: h } }), /Dive bomb/).value;
    // Arch Line with System Reroute (+55%): 25 x 0.45 x 0.5 = 5.625, held at 6.25.
    return close(extra(a, /Hit on enemy/).value, 850) && close(extra(a, /All 3/).value, 2025) && close(t(15), 13500) && close(t(2), 4500) &&
      close(extra(B.withRules(to, 3, {}), /held enemy/).value, 3200) && close(extra(B.withRules(al, 3, { efficiency: 1.55 }, { conditions: { chain: 1 } }), /Energy/).value, 6.25) &&
      close(extra(B.withRules(al, 3, {}, { conditions: { chain: 2 } }), /Damage/).value, 2400);
  });
  T('ability rules: Limbo, Amesha, Protea: Cataclysm shrinks 2 x 16 / 90 a second; Benevolent Decoy 3x cap, 1500 healing; Warding Grace 80%; Blaze Artillery 2000 / 835 (page), 9 shots; Temporal Anchor 25,000; Dispensary Helminth 12.5 s', () => {
    const ca = realAb('Cataclysm'), bd = realAb('Benevolent Decoy'), wg = realAb('Warding Grace'), ba = realAb('Blaze Artillery'), ta = realAb('Temporal Anchor'), di = realAb('Dispensary');
    const c = B.withRules(ca, 3, {}, { conditions: { seconds: 0, average: 10000 } });
    const b = (s, h) => B.withRules(ba, 3, s, { conditions: { hits: h } });
    return close(extra(c, /Shrinks/).value, 32 / 90) && close(extra(c, /Radius after/).value, 16) && close(extra(c, /Collapse bonus/).value, 250) &&
      close(extra(B.withRules(bd, 3, {}, { conditions: { casts: 5, damage: 1000 } }), /Bubble duration/).value, 75) && close(extra(B.withRules(bd, 3, {}, { conditions: { damage: 1000 } }), /Healing/).value, 1500) &&
      B.withRules(wg, 3, { strength: 2 }).rows.find(r => r.label === 'Slow').value === 80 &&
      close(extra(b({}, 3), /Next shot/).value, 2000) && close(extra(b({ strength: 1.67 }, 0), /Next shot/).value, 835) && extra(b({}, 0), /Shots in/).value === 9 &&
      close(extra(b({}, 0), /All its shots/).value, 22500) && close(extra(B.withRules(ta, 3, {}, { conditions: { dealt: 100000 } }), /Implosion/).value, 25000) &&
      close(B.withRules(di, 3, {}, { helminth: true }).rows.find(r => r.field === 'duration').value, 12.5);
  });
  T('ability rules: Sirius & Orion: Celestial Clash 2.5x / 11.5x (page), 25,000, 350% crit; Light\'s Sanctuary 75% cap at 167% and 100% start at 667% (page), 30% / 40 at 5 s; Event Horizon +5 s cap; Gravitic Slash 100%', () => {
    const cc = realAb('Celestial Clash'), ls = realAb("Light's Sanctuary"), eh = realAb('Event Horizon'), gs = realAb('Gravitic Slash');
    const c = k => B.withRules(cc, 3, {}, { conditions: { matched: k } });
    const l = (s, t) => B.withRules(ls, 3, s, { conditions: { seconds: t } });
    return close(extra(c(1), /multiplier/).value, 2.5) && close(extra(c(7), /multiplier/).value, 11.5) && close(extra(c(1), /^Hit$/).value, 25000) && extra(c(7), /Critical/).value === 350 &&
      close(extra(l({ strength: 1.67 }, 10), /Damage reduction/).value, 75) && close(extra(l({ strength: 6.67 }, 0), /Damage reduction/).value, 100) &&
      close(extra(l({}, 5), /Damage reduction/).value, 30) && close(extra(l({}, 5), /Healing/).value, 40) &&
      close(extra(B.withRules(eh, 3, { duration: 0.8 }), /Time added/).value, 4) && close(extra(B.withRules(eh, 3, { duration: 2 }), /Time added/).value, 5) &&
      B.withRules(gs, 3, { strength: 2.5 }).rows.find(r => r.label === 'defense reduction').value === 100;
  });
  T('ability rules: Loki, Nekros, Stalker: Decoy 550 / 1700; Shadows 100 x 2.95 and 200 x 2.3 (page), decay 1.5%/s at 200% Duration; Terrify 100%; Marked 13,000, 150% cap, 5 at 5 left; Punishment 7500', () => {
    const de = realAb('Decoy'), sh = realAb('Shadows of the Dead'), te = realAb('Terrify'), mk = realAb('Marked'), pu = realAb('Punishment');
    const d = B.withRules(de, 3, {}, { conditions: { shields: 1000, health: 10000 } });
    const s = B.withRules(sh, 3, { strength: 1.3 }, { conditions: { damage: 100, health: 200 } });
    const m = (st2, c) => extra(B.withRules(mk, 3, st2, { conditions: c }), /others/).value;
    return close(extra(d, /shields/).value, 550) && close(extra(d, /health/).value, 1700) && close(extra(s, /damage per attack/).value, 295) && close(extra(s, /Shadow health/).value, 460) &&
      close(B.withRules(sh, 3, { duration: 2 }).rows.find(r => r.label === 'health decay per sec').value, 1.5) &&
      B.withRules(te, 3, { strength: 2 }).rows.find(r => r.label === 'armor reduction').value === 100 &&
      close(m({ strength: 1.3 }, { dealt: 10000, left: 1000000 }), 13000) && close(m({ strength: 2 }, { dealt: 10000, left: 1000000 }), 15000) && close(m({}, { dealt: 100, left: 5 }), 5) &&
      close(extra(B.withRules(pu, 3, {}, { conditions: { absorbed: 1000 } }), /projectile/).value, 7500);
  });
  T('ability rules: Yareli, Hydroid, Wisp: Riptide 11,375 and Sea Snares 23,575.5 (page); Merulina 8333; Plunder 400 / 100%, caps 750 / 200% x Strength; Sol Gate 49,500 at full ramp; Breach Surge spark 30,000, 5,000,000 cap', () => {
    const rt = realAb('Riptide'), ss = realAb('Sea Snares'), me = realAb('Merulina'), pl = realAb('Plunder'), sg = realAb('Sol Gate'), bs = realAb('Breach Surge');
    const p = (st2, c) => B.withRules(pl, 3, st2, { conditions: c });
    const b = (st2, h) => extra(B.withRules(bs, 3, st2, { conditions: { hit: h } }), /Spark/);
    // Sea Snares, rank 3 with Intensify and Continuity (130% each): d = 15.6; 15.6 x 250 x 1.3 + (15.6² - 15.6) x 125 x 1.3 / 2.
    return close(extra(B.withRules(rt, 3, { strength: 1.3 }, { conditions: { enemies: 5 } }), /Burst/).value, 11375) &&
      close(extra(B.withRules(ss, 3, { strength: 1.3, duration: 1.3 }), /full snare/).value, 23575.5) && Math.abs(extra(B.withRules(me, 3, {}), /before it breaks/).value - 8333.33) < 0.01 &&
      close(extra(p({}, { enemies: 10, statuses: 0 }), /Armour/).value, 400) && close(extra(p({}, { enemies: 10, statuses: 0 }), /Corrosive/).value, 100) &&
      extra(p({}, { enemies: 20, statuses: 10 }), /Armour/).value === 750 && extra(p({}, { enemies: 20, statuses: 10 }), /Corrosive/).value === 200 &&
      extra(p({ strength: 2 }, { enemies: 20, statuses: 10 }), /Armour/).value === 1500 &&
      close(extra(B.withRules(sg, 3, {}, { conditions: { seconds: 10, boosted: 1, motes: 2 } }), /Damage per second/).value, 49500) &&
      close(b({}, 10000).value, 30000) && b({ strength: 2 }, 10000000).value === 5000000;
  });

  // ---- Table additions (s28): Hall of Mirrors' counts, the pages' Helminth parts, exalted weapons ----
  T('ability table: Hall of Mirrors reads "40%×2" as a share and a count (rank 3: 2 firing at 40%, 4 x 20% melee); scaled() keeps the count', () => {
    const hm = realAb('Hall of Mirrors');
    const r = B.withRules(hm, 3, {}), r1 = B.withRules(hm, 1, {});
    return close(extra(r, /Gun damage of all/).value, 80) && close(extra(r, /Melee damage of all/).value, 80) && close(extra(r1, /Gun damage of all/).value, 20) &&
      r.rows.find(x => x.label === 'ranged weapon damage').times === 2 && close(r.rows.find(x => x.label === 'melee weapon damage').value, 20);
  });
  T('ability table: Helminth numbers come from the pages\' Helminth parts (Roar 2-30%, Eclipse, Nourish 1.6x, Fractured Blast 250 / 25% / 10%, Dispensary 12.5 s, Warcry 30%, Evade 15 s)', () => {
    const h = (n, re) => { const s = (realAb(n).helminth.numbers || []).find(x => re.test(x.label)); return s ? s.values : null; };
    const same = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => close(v, b[i]));
    return same(h('Roar', /^damage bonus$/), [2, 9, 15, 30]) && same(h('Eclipse', /damage bonus/), [2, 9, 15, 30]) && same(h('Nourish', /energy multiplier/), [1.3, 1.39, 1.48, 1.6]) &&
      same(h('Fractured Blast', /^damage$/), [125, 150, 200, 250]) && same(h('Fractured Blast', /Health Orb/), [25]) && same(h('Dispensary', /duration/), [5, 7.5, 10, 12.5]) &&
      same(h('Warcry', /attack speed/), [9, 12, 15, 30]) && same(h('Evade', /maximum duration/), [15]) && typeof realAb('Roar').helminth.text === 'string' &&
      close(extra(B.withRules(realAb('Nourish'), 3, { strength: 1.3 }, { helminth: true }), /eaten enemy/).value, 2600);
  });
  T('ability table: exalted weapons from the wiki\'s weapon modules: Exalted Blade 250 a swing (325 at 130%), Prime and Umbra variants by frame, Razorwing\'s two weapons', () => {
    const t = real(), eb = realAb('Exalted Blade');
    const w = B.exaltedFor(t, eb, 'Excalibur'), rows = B.exaltedRows(w[0], { strength: 1.3 });
    const normal = rows.find(x => /Normal/.test(x.name));
    return w.length === 1 && w[0].name === 'Exalted Blade' && close(normal.total, 250) && close(normal.withStrength, 325) && close(normal.critChance, 15) && close(normal.critMultiplier, 2) &&
      B.exaltedFor(t, eb, 'Excalibur Prime')[0].name === 'Exalted Prime Blade' && B.exaltedFor(t, eb, 'Excalibur Umbra')[0].name === 'Exalted Umbra Blade' &&
      B.exaltedFor(t, realAb('Razorwing'), 'Titania').map(x => x.name).join() === 'Dex Pixia,Diwata' && B.exaltedFor(t, realAb('Razorwing'), 'Titania Prime').map(x => x.name).join() === 'Dex Pixia Prime,Diwata Prime' &&
      B.exaltedFor(t, realAb('Fireball'), 'Ember').length === 0 && Object.values(t.weapons).length >= 30;
  });
  // ---- Ability stats from a build (s32; DE's own mod/arcane text, the wiki's shard and invigoration numbers) ----
  const modOf = (name, lines, extra) => Object.assign({ name, uniqueName: '/Test/' + name.replace(/\W/g, ''), levelStats: [{ stats: lines }] }, extra || {});
  T('build stats: DE\'s text read: +30% plain; Molt Augmented 0.24% x 250 = 60% (conditional); Arcane Bellicose up to 72%; Power Donation loses 30% (squadmates\' part left out); Precision Intensify for the 4th only; Arcane Sculptor\'s set value not counted', () => {
    const L = x => B.statLines([x]);
    const molt = L('On Kill:\n+0.24% Ability Strength. Stacks up to 250x.\n+1 Arcane Revive')[0], don = L('You lose <LOWER_IS_BETTER>30% Ability Strength\r\nSquadmates gain 30% Ability Strength');
    const ice = L('On Enemy Frozen: Gain +2% Ability Strength and +2% Ability Duration for 15s. Stacks up to 20x.');
    return close(L('+30% Ability Strength')[0].value, 0.3) && !L('+30% Ability Strength')[0].conditional &&
      close(molt.value, 0.6) && molt.conditional && close(L('Gain 6% Ability Strength for every 250 Max Health up to 72%.')[0].value, 0.72) &&
      don.length === 1 && close(don[0].value, -0.3) && !don[0].conditional && L('+90% Ability Strength for your 4th Ability')[0].onlyKey === 4 &&
      L('On creating an object with abilities: casts have 175% Ability Efficiency for 12s. ')[0].stat === null &&
      ice.length === 2 && close(ice[0].value, 0.4) && ice[1].stat === 'duration' && close(ice[1].value, 0.4) &&
      close(L('While Shields are Active: Gain 6% Ability Duration per second, up to a maximum of 36%')[0].value, 0.36);
  });
  T('build stats: three Umbral mods boost Umbral Intensify 44% x 1.75 = 77%; + Transient Fortitude (+55% / -27.5% Duration), a Tauforged Crimson Strength shard (+15%), a Strength invigoration (+200%): Strength 447%, Duration 72.5%; Precision Intensify +90% for ability 4 only; Molt Augmented counted only when ticked', () => {
    const set = '/Lotus/Upgrades/Mods/Sets/Umbra/UmbraSetMod';
    const umbral = (n, lines, v) => modOf(n, lines, { modSet: set, modSetValues: v });
    const mods = [
      { mod: umbral('Umbral Intensify', ['+44% Ability Strength', '+11% <DT_SENTIENT>Tau Resistance'], [0.25, 0.75]), rank: 10 },
      { mod: umbral('Umbral Vitality', ['+100% Health', '+11% <DT_SENTIENT>Tau Resistance'], [0.3, 0.8]), rank: 10 },
      { mod: umbral('Umbral Fiber', ['+100% Armor', '+11% <DT_SENTIENT>Tau Resistance'], [0.3, 0.8]), rank: 10 },
      { mod: modOf('Transient Fortitude', ['+55% Ability Strength', '-27.5% Ability Duration']), rank: 5 },
      { mod: modOf('Precision Intensify', ['+90% Ability Strength for your 4th Ability']), rank: 5 }];
    const arcanes = [{ arcane: modOf('Molt Augmented', ['On Kill:\n+0.24% Ability Strength. Stacks up to 250x.\n+1 Arcane Revive']), rank: 5 }];
    const shards = [{ colour: 'Crimson', tauforged: true, stat: 'Ability Strength' }, { colour: 'Azure', tauforged: false, stat: 'Health' }];
    const r = B.buildStats({ mods, arcanes, shards, invigoration: 'strength' });
    const molt = r.sources.find(s => s.kind === 'arcane');
    const r2 = B.buildStats({ mods, arcanes, shards, invigoration: 'strength', use: { [molt.id]: true } });
    return close(r.stats.strength, 4.47) && close(r.stats.duration, 0.725) && close(r.stats.range, 1) && close(r.byKey[4].strength, 0.9) &&
      close(B.statsForKey(r, 4).strength, 5.37) && close(B.statsForKey(r, 1).strength, 4.47) && molt.conditional && !molt.counted &&
      close(r2.stats.strength, 5.07) && r.sources.filter(s => s.kind === 'shard').length === 1 && close(B.buildStats({ invigoration: 'efficiency' }).stats.efficiency, 1.75);
  });
  T('build stats: two invigorations at once (offense +200% Strength, utility +75% Efficiency) give 300% and 175%; the same one twice counts once', () => {
    // (s54) An Oberon: Primed Continuity +55%, Transient Fortitude -27.5%, a Tauforged Crimson shard +15%:
    // the game shows 143%. The plain sum is 1.4249999999999998, which showed as 142%.
    const m3 = (name, line) => ({ mod: { name, uniqueName: '/Test/Mods/' + name, levelStats: [{ stats: [line] }] }, rank: 0 });
    const ob = B.buildStats({ mods: [m3('PC', '+55% Ability Duration'), m3('TF', '-27.5% Ability Duration')], shards: [{ colour: 'Crimson', stat: 'Ability Duration', tauforged: true }] });
    if (!(ob.stats.duration === 1.425 && Math.round(ob.stats.duration * 100) === 143)) return false;
    const r = B.buildStats({ invigorations: ['strength', 'efficiency'] }), d = B.buildStats({ invigorations: ['duration', 'duration'] });
    return close(r.stats.strength, 3) && close(r.stats.efficiency, 1.75) && r.sources.length === 2 && close(d.stats.duration, 2) && d.sources.length === 1;
  });
  // ---- Tags (s32; the wiki's ability lists, page categories and row labels) ----
  T('tags: Fireball Damage (wiki list); Snow Globe Crowd Control (category Slow), not Debuff for "invulnerability"; Iron Skin Survival; Molecular Prime Debuff (Damage Vulnerability); Smoke Screen Stealth and Perception; Renewal Survival and Support, no Crowd Control from "bleedout slow"; Roar Support (Buff & Debuff)', () => {
    const tg = n => B.tags(realAb(n)).map(x => x.tag);
    const has = (n, list) => list.every(x => tg(n).includes(x)), not = (n, x) => !tg(n).includes(x);
    return has('Fireball', ['Damage']) && has('Snow Globe', ['Crowd Control']) && not('Snow Globe', 'Debuff') && has('Iron Skin', ['Survival']) && not('Iron Skin', 'Debuff') &&
      has('Molecular Prime', ['Debuff', 'Crowd Control', 'Damage']) && has('Smoke Screen', ['Stealth', 'Perception']) &&
      has('Renewal', ['Survival', 'Support']) && not('Renewal', 'Crowd Control') && tg('Roar').join() === 'Support' &&
      B.tags(realAb('Fireball'))[0].why.includes('wiki list: Damage');
  });
  T('tags: Rhino\'s wiki playstyle Survival and Crowd Control; Iron Skin among its Survival abilities; Stealth frames by playstyle or ability include Ivara, Ash and Loki, Ivara first', () => {
    const t = real(), ft = B.frameTags(t, 'Rhino'), st = B.framesWithTag(t, 'Stealth', 1).map(x => x.frame);
    return ft.playstyle.includes('Survival') && ft.playstyle.includes('Crowd Control') && ft.abilities.find(x => x.tag === 'Survival').abilities.includes('Iron Skin') &&
      ['Ivara', 'Ash', 'Loki'].every(f => st.includes(f)) && st[0].startsWith('Ivara') && !st.includes('Operator');
  });
  // ---- Exalted weapons per ability rank (s32; the pages' own numbers) ----
  const exAt = (abName, frameName, weaponIndex, rank, stats) => B.exaltedRows(B.exaltedFor(real(), realAb(abName), frameName)[weaponIndex], stats || {}, realAb(abName), rank);
  const atk = (rows, re) => rows.find(x => re.test(x.name));
  T('exalted per rank: Exalted Blade 100 / 125 / 200 / 250 (rank 0 swing 100: 15 Impact, 15 Puncture, 70 Slash; rank 2 at 130% = 260); slams follow it, assumed; the Prime blade too', () => {
    const r0 = exAt('Exalted Blade', 'Excalibur', 0, 0), r2 = exAt('Exalted Blade', 'Excalibur', 0, 2, { strength: 1.3 }), r1 = exAt('Exalted Blade', 'Excalibur', 0, 1);
    const n0 = atk(r0, /^Normal/), slam0 = atk(r0, /^Slam/);
    return close(n0.total, 100) && close(n0.damage.Impact, 15) && close(n0.damage.Slash, 70) && close(n0.listed, 250) && !n0.assumed && n0.follows.kind === 'scale' &&
      close(atk(r1, /^Normal/).total, 125) && close(atk(r2, /^Normal/).withStrength, 260) && close(slam0.total, 200) && slam0.assumed &&
      close(atk(exAt('Exalted Blade', 'Excalibur Prime', 0, 0), /^Normal/).total, 100) && close(atk(exAt('Exalted Blade', 'Excalibur', 0, undefined), /^Normal/).total, 250) &&
      close(B.exaltedRows(B.exaltedFor(real(), realAb('Exalted Blade'), 'Excalibur')[0], {})[0].total, 250);
  });
  T('exalted per rank: Balefire 100 / 200 / 350 / 500 uncharged and 300 / 600 / 1050 / 1500 charged (rank 1: 200 and 600); Noctua 175 and 2,000 at rank 0 (800 Impact, 1,200 Radiation); Glory 100 and 1,000 at rank 1', () => {
    const b = exAt('Balefire', 'Hildryn', 0, 1), n = exAt('Noctua', 'Dante', 0, 0), g = exAt('Glory on High', 'Jade', 0, 1);
    const alt = atk(n, /^Active/);
    return close(atk(b, /^Uncharged/).total, 200) && close(atk(b, /^Charged/).total, 600) && !atk(b, /^Charged/).assumed &&
      close(atk(n, /^Normal/).total, 175) && close(alt.total, 2000) && close(alt.damage.Impact, 800) && close(alt.damage.Radiation, 1200) && !alt.assumed &&
      close(atk(g, /^Normal/).total, 100) && close(atk(g, /^Alternate/).total, 1000);
  });
  T('exalted per rank: Razorwing rank 0 gun 50 and sword 150; Exalted Shadow rank 1 150 (45 Impact, 30 Puncture, 75 Slash); Whipclaw rank 1 112; Artemis Bow rank 0 75 a arrow, its headshot explosion assumed (156.25)', () => {
    const shadow = atk(exAt('Exalted Shadow', 'Sevagoth', 0, 1), /^Normal/), art = exAt('Artemis Bow', 'Ivara', 0, 0), exp = atk(art, /Uncharged Headshot Explosion/);
    return close(exAt('Razorwing', 'Titania', 0, 0)[0].total, 50) && close(exAt('Razorwing', 'Titania', 1, 0)[0].total, 150) &&
      close(shadow.total, 150) && close(shadow.damage.Impact, 45) && close(shadow.damage.Puncture, 30) && close(shadow.damage.Slash, 75) &&
      close(exAt('Whipclaw', 'Khora', 0, 1)[0].total, 112) && close(atk(art, /^Base Uncharged/).total, 75) && close(exp.total, 156.25) && exp.assumed;
  });
  T('exalted per rank: Lizzie 85 x 1.08 = 91.8 at rank 1, 85 x 1.25 x 130% = 138.125 at rank 3, a sigil 100 at rank 0; Neutralizer 255 x 1.25 = 318.75 at rank 3 (as its rule); Regulators 50 x (1 + 150%) = 125 at rank 3, 50 x (1 + 100% x 130%) = 115 at rank 0', () => {
    const l1 = exAt('Exalted Solo', 'Temple', 0, 1), l3 = exAt('Exalted Solo', 'Temple', 0, 3, { strength: 1.3 });
    const reg3 = exAt('Peacemaker', 'Mesa', 0, 3)[0], reg0 = exAt('Peacemaker', 'Mesa', 0, 0, { strength: 1.3 })[0];
    return close(atk(l1, /^Normal/).total, 91.8) && atk(l1, /^Normal/).follows.kind === 'multiply' && close(atk(l3, /^Normal/).withStrength, 138.125) && close(atk(exAt('Exalted Solo', 'Temple', 0, 0), /Viral/).total, 100) &&
      close(atk(exAt('Neutralize', 'Cyte-09', 0, 3), /^Normal/).total, 318.75) &&
      close(reg3.total, 125) && close(reg3.withStrength, 125) && reg3.follows.kind === 'bonus' && close(reg0.withStrength, 115);
  });

  // ---- Plan 23 (s48): an exalted weapon as a weapon the weapon engine can mod ----
  // DE-shaped stand-ins for the export's entries (its inner damage numbers differ from what the ability deals).
  const exExport = [
    { name: 'Exalted Blade', uniqueName: '/Lotus/Powersuits/Excalibur/DoomSword', productCategory: 'SpecialItems', damagePerShot: [5.25, 5.25, 24.5], totalDamage: 35, criticalChance: 0.15, criticalMultiplier: 2, procChance: 0.15, fireRate: 0.8333, range: 2.8, followThrough: 1, heavyAttackDamage: 175 },
    { name: 'Regulators', uniqueName: '/Lotus/Powersuits/Cowgirl/SlingerPistols', productCategory: 'SpecialItems', damagePerShot: [25, 12.5, 12.5], totalDamage: 50, criticalChance: 0.25, criticalMultiplier: 3, procChance: 0.1, fireRate: 14.8 },
    { name: 'Garuda Talons', uniqueName: '/Lotus/Powersuits/Garuda/GarudaTalons', productCategory: 'SpecialItems', damagePerShot: [0, 62, 186], totalDamage: 248, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.3, fireRate: 1 }
  ];
  T('exalted as a weapon: Exalted Blade is 250 a swing at the top rank and 325 at 130% (37.5 x 1.3 Impact, 227.5 Slash), 100 at rank 0, a melee weapon that keeps DE\'s range and its heavy attack at DE\'s 5 times a swing (1,625); Regulators 50 x (1 + 150% x 130%) = 147.5 as a pistol (its base 50, the +195% beside the damage mods, B1); the Prime blade is Excalibur Prime\'s', () => {
    const t = real(), eb = B.exaltedWeapon(t, exExport, { name: 'Exalted Blade', id: '/Lotus/Powersuits/Excalibur/DoomSword', slot: 'Melee' }, { strength: 1.3 });
    const eb0 = B.exaltedWeapon(t, exExport, { name: 'Exalted Blade', id: '/Lotus/Powersuits/Excalibur/DoomSword', slot: 'Melee' }, { rank: 0 });
    const reg = B.exaltedWeapon(t, exExport, { name: 'Regulators', id: '/Lotus/Powersuits/Cowgirl/SlingerPistols', slot: 'Secondary' }, { strength: 1.3 });
    const prime = B.exaltedList(t).find(x => x.name === 'Exalted Prime Blade');
    const w = eb.weapon;
    return close(w.totalDamage, 325) && close(w.damagePerShot[0], 48.75) && close(w.damagePerShot[2], 227.5) && w.productCategory === 'Melee' && w.range === 2.8 && close(w.criticalChance, 0.15) && close(w.heavyAttackDamage, 1625) &&
      w.exalted.frame === 'Excalibur' && w.exalted.ability === 'Exalted Blade' && w.exalted.rank === 3 && close(w.exalted.base, 250) && w.exalted.attacks === 3 && eb.sources.some(s => s.kind === 'judgement' && /only Exalted Blade's Normal Attack/.test(s.what)) &&
      close(eb0.weapon.totalDamage, 100) && eb0.weapon.exalted.rank === 0 &&
      // A gun's other attack: Balefire's charged shot (1,500 Electricity at the top rank) in place of the uncharged one (500).
      close(B.exaltedWeapon(t, [], { name: 'Balefire Charger', slot: 'Secondary' }, {}).weapon.totalDamage, 500) &&
      (c => close(c.weapon.totalDamage, 1500) && close(c.weapon.damagePerShot[5], 1500) && c.weapon.exalted.attack === 'Charged Shot' && c.weapon.exalted.attackIndex === 1 && c.weapon.exalted.attackNames.length === 3 && c.sources.some(s => /Uncharged Shot/.test(s.what) && s.kind === 'judgement'))(B.exaltedWeapon(t, [], { name: 'Balefire Charger', slot: 'Secondary' }, { attack: 1 })) &&
      close(reg.weapon.totalDamage, 50) && close(reg.weapon.innateDamage, 1.95) && close(window.PantheonWeapon.computeWeapon({ weapon: reg.weapon, mods: [], conditions: {} }).perShot, 147.5) && reg.weapon.productCategory === 'Pistols' && close(reg.weapon.fireRate, 14.8) && reg.weapon.exalted.frame === 'Mesa' &&
      prime && prime.frame === 'Excalibur Prime' && prime.slot === 'Melee' && prime.ability === 'Exalted Blade';
  });
  T('exalted as a weapon: Blade Storm\'s Shadow Clones deal 1,500 that ignores armour (True damage); Garuda\'s Talons are DE\'s entry as it is (a passive: Ability Strength changes nothing); the list holds no Necramech weapon; one neither source knows is null', () => {
    const t = real(), sc = B.exaltedWeapon(t, [], { name: 'Shadow Clones', slot: 'Melee' }, { strength: 2 });
    const gt = B.exaltedWeapon(t, exExport, { name: 'Garuda Talons', id: '/Lotus/Powersuits/Garuda/GarudaTalons', slot: 'Melee' }, { strength: 2 });
    const names = B.exaltedList(t).map(x => x.name);
    return close(sc.weapon.damagePerShot[19], 3000) && close(sc.weapon.totalDamage, 3000) && sc.weapon.exalted.frame === 'Ash' &&
      close(gt.weapon.totalDamage, 248) && gt.weapon.exalted.plain === true && gt.weapon.productCategory === 'Melee' &&
      !names.includes('Arquebex') && !names.includes('Ironbride') && names.includes('Dex Pixia') && names.includes('Whipclaw') &&
      B.exaltedWeapon(t, exExport, { name: 'No Such Blade', id: '/x', slot: 'Melee' }) === null;
  });
  // (2026-12-20, weapon-coded abilities B2) https://wiki.warframe.com/w/Glory, read 2026-12-20: the alternate fire "Is
  // not affected by: Base Damage (Hornet Strike, Secondary Merciless, Deathbringer's weapon damage bonus)", nor Multishot
  // or Fire Rate; it is affected by elemental mods. Golden numbers: 1,500 Heat at the top rank and 100% Strength.
  // (2026-12-21, B1) The owner's in-game check: Regulators' stats screen at 100% Strength (Madurai off): no mods, Total
  // 125; a maxed Hornet Strike, Total 235 = 50 x (1 + 1.5 + 2.2). Peacemaker's base damage bonus adds beside the damage
  // mods (Pantheon gave 400 = 125 x 3.2).
  T('exalted Regulators (B1, in game): at 100% Strength 125 a shot with no mods and 235 with a maxed Hornet Strike (+220%), the Peacemaker bonus added beside the damage mods (not 400); at 130%, 147.5 and 257.5', () => {
    const W = window.PantheonWeapon, t = real();
    const hs = [{ mod: { name: 'Hornet Strike', uniqueName: '/T/Hornet Strike', levelStats: [{ stats: ['+220% Damage'] }] }, rank: 0 }];
    const reg = o => B.exaltedWeapon(t, exExport, { name: 'Regulators', id: '/Lotus/Powersuits/Cowgirl/SlingerPistols', slot: 'Secondary' }, o).weapon;
    const at = (o, mods) => W.computeWeapon({ weapon: reg(o), mods, conditions: {} }).perShot;
    const v = [at({}, []), at({}, hs), at({ strength: 1.3 }, []), at({ strength: 1.3 }, hs)];
    return close(v[0], 125) && close(v[1], 235) && close(v[2], 147.5) && close(v[3], 257.5) || v.join(' ');
  });
  // (2026-12-22) The Peacemaker ramp on the Regulators as a weapon, the owner's field tests (2026-12-21): the ramp
  // multiplies apart from the mods, x1.075 at the first burst and x2.5 at full, so full / first = 2.33 with and without
  // Hornet Strike (242 to 563 with no mods, 375 to 872 with it). Made-up builds; the ratios are what is pinned.
  T('exalted Regulators ramp: the first burst x1.075 and the full ramp x2.5 of the stats screen\'s number (125 -> 134.375 / 312.5 with no mods; 235 -> 252.625 / 587.5 with Hornet Strike), full / first 2.33 both ways as in the field; the same rule as the Peacemaker card (RULES.Peacemaker.ramp); no ramp asked, none; the fire rate\'s ramp said, not counted; the planner\'s words take its hit with no mods from the same calculation (200 at 200% Strength)', () => {
    const W = window.PantheonWeapon, t = real();
    const hs = [{ mod: { name: 'Hornet Strike', uniqueName: '/T/Hornet Strike', levelStats: [{ stats: ['+220% Damage'] }] }, rank: 0 }];
    const reg = o => B.exaltedWeapon(t, exExport, { name: 'Regulators', id: '/Lotus/Powersuits/Cowgirl/SlingerPistols', slot: 'Secondary' }, o);
    const at = (o, mods) => W.computeWeapon({ weapon: reg(o).weapon, mods, conditions: {} }).perShot;
    const none = [at({}, []), at({}, hs)], first = [at({ ramp: 'first' }, []), at({ ramp: 'first' }, hs)], full = [at({ ramp: 'full' }, []), at({ ramp: 'full' }, hs)];
    const R = B.RULES.Peacemaker, pmAb = Object.assign({ name: 'Peacemaker' }, t.abilities.Peacemaker);
    const card = burst => { const r = B.withRules(pmAb, 3, { strength: 1 }, { conditions: { burst, mods: 0, elemental: 0 } }); return (r.extra || r.rows || []).concat(r.rows || []).find(x => /^Damage per shot on burst/.test(x.label || '')); };
    const c1 = card(1), c20 = card(20), fw = reg({ ramp: 'full' });
    const okN = close(none[0], 125) && close(none[1], 235) && close(first[0], 134.375) && close(first[1], 252.625) && close(full[0], 312.5) && close(full[1], 587.5);
    const okR = close(full[0] / first[0], 2.5 / 1.075) && close(full[1] / first[1], 2.5 / 1.075) && Math.abs(full[0] / first[0] - 563 / 242) < 0.01 && Math.abs(full[1] / first[1] - 872 / 375) < 0.01;
    const okRule = typeof R.ramp === 'function' && close(R.ramp(pmAb, 1), 1.075) && close(R.ramp(pmAb, 20), 2.5) && close(R.ramp(pmAb, 40), 2.5) && c1 && c20 && close(c20.value / c1.value, 2.5 / 1.075);
    const okW = fw.weapon.exalted.rampable && fw.weapon.exalted.ramp.kind === 'full' && close(fw.weapon.rampFactor, 2.5) && fw.sources.some(s => /full ramp \(20 bursts\)/.test(s.what)) &&
      /fire rate also ramps/.test(fw.weapon.exalted.fireRateRamp) && reg({}).weapon.rampFactor === undefined && reg({}).weapon.exalted.ramp === null &&
      B.exaltedWeapon(t, exExport, { name: 'Exalted Blade', id: '/Lotus/Powersuits/Excalibur/DoomSword', slot: 'Melee' }, { ramp: 'full' }).weapon.rampFactor === undefined;
    // (2026-12-23, review 0.1.92 #6) The planner's words take the hit with no mods from the scoring calculation (bareHit):
    // 125 at 100% Strength, 50 x (1 + 1.5 x 2) = 200 at 200% (the listed 50 was said before), and the ramp chosen.
    const okBare = close(W.bareHit(reg({}).weapon), none[0]) && close(W.bareHit(reg({ strength: 2 }).weapon), 200) && close(W.bareHit(reg({ ramp: 'full' }).weapon), full[0]) &&
      close(W.bareHit(reg({ ramp: 'first' }).weapon), first[0]) && W.bareHit(null) === 0;
    return okN && okR && okRule && okW && okBare || [none, first, full, c1 && c1.value, c20 && c20.value, okN, okR, okRule, okW, okBare].join(' ');
  });
  T('exalted Glory: the alternate fire (1,500 Heat) takes no Hornet Strike, Barrel Diffusion or Lethal Torrent (nor a base damage buff) but takes Heated Charge: 1,500 x 1.9 = 2,850, 2,859.375 once the game rounds each type to 1/16 of the base (93.75), 1 shot, 1.67 a second; the primary fire takes them all (150 x 3.2 = 480)', () => {
    const W = window.PantheonWeapon, t = real();
    const m = (name, text) => ({ mod: { name, uniqueName: '/T/' + name, levelStats: [{ stats: [text] }] }, rank: 0 });
    const mods = [m('Hornet Strike', '+220% Damage'), m('Barrel Diffusion', '+120% Multishot'), m('Lethal Torrent', '+60% Fire Rate'), m('Heated Charge', '+90% <DT_FIRE_COLOR>Heat')];
    const alt = B.exaltedWeapon(t, [], { name: 'Glory', slot: 'Secondary' }, { attack: 1 }), pri = B.exaltedWeapon(t, [], { name: 'Glory', slot: 'Secondary' }, {});
    const a = W.computeWeapon({ weapon: alt.weapon, mods, conditions: {}, extraSum: { damage: 1 } });
    const p = W.computeWeapon({ weapon: pri.weapon, mods: [mods[0]], conditions: {} });
    return close(a.perShot, 2859.375) && close(a.multishot, 1) && close(a.fireRate, 1.67) && alt.weapon.exalted.attack === 'Alternate Fire' &&
      alt.sources.some(s => s.kind === 'wiki' && /no base damage/.test(s.what)) && !pri.weapon.unaffected && close(p.perShot, 480) || [a.perShot, a.multishot, a.fireRate, p.perShot].join(' ');
  });
  T('exalted weapons refuse: Riven Mods; heavy attack and block mods and an Exilus slot on Whipclaw, Shattered Lash, Landslide Fists and Shadow Clones; Melee Crescendo on the first three; Tennokai on Diwata; "when aiming" on Regulators (not Aim Glide); Energizing Shot on Glory', () => {
    const mod = (name, text, id) => ({ name, uniqueName: id || '/T/' + name, levelStats: [{ stats: ['x'] }, { stats: [text] }] });
    const heavy = mod('Killing Blow', '+120% Melee Damage on Heavy Attack'), plain = mod('Pressure Point', '+120% Melee Damage');
    return /Riven/.test(B.exaltedRefuses('Exalted Blade', mod('Riven', '', '/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare'))) &&
      B.exaltedRefuses('Exalted Blade', heavy) === '' && /heavy attack/.test(B.exaltedRefuses('Whipclaw Prime', heavy)) && B.exaltedRefuses('Whipclaw', plain) === '' &&
      B.exaltedSlots('Landslide Fists Prime').exilus === false && B.exaltedSlots('Exalted Umbra Blade').exilus === true &&
      /finishers/.test(B.exaltedRefuses('Shattered Lash', mod('Melee Crescendo', 'On Finisher Kill: +1 Initial Combo'))) && B.exaltedRefuses('Shadow Clones', mod('Melee Crescendo', 'On Finisher Kill: +1 Initial Combo')) === '' &&
      /Tennokai/.test(B.exaltedRefuses('Diwata Prime', mod('Discipline\'s Merit', 'Opportunities for Tennokai occur every 4 melee hits'))) &&
      /aimed/.test(B.exaltedRefuses('Regulators Prime', mod('Hydraulic Crosshairs', 'On Headshot: +135% Critical Chance when Aiming for 9s'))) &&
      B.exaltedRefuses('Regulators', mod('Air Recon', '-100% Recoil during Aim Glide')) === '' && B.exaltedRefuses('Dex Pixia', mod('Hydraulic Crosshairs', 'On Headshot: +135% Critical Chance when Aiming for 9s')) === '' &&
      /area/.test(B.exaltedRefuses('Glory', mod('Energizing Shot', 'x'))) && B.exaltedRefuses('Regulators', mod('Energizing Shot', 'x')) === '';
  });
  T('carried weapon: Temple\'s Lizzie, which DE\'s export does not list, gets the wiki\'s numbers (85 Heat x 1.25 at the top rank = 106.25 a hit, 35% crit, 8 a second, a primary); a companion\'s weapon brings its own record; DE\'s entry alone stays as it is; nothing known is null', () => {
    const table = { frames: {}, abilities: { 'Exalted Solo': { frame: 'Temple', exalted: ['Lizzie'], stats: [{ field: 'strength', scalesWith: 'strength', values: [1, 1.08, 1.15, 1.25], unit: 'x', label: 'damage multiplier' }] } },
      weapons: { Lizzie: { slot: 'Primary', id: '/Lotus/Powersuits/Temple/ExaltedGuitar', attacks: [{ name: 'Normal Attack', damage: { Heat: 85 }, critChance: 0.35, critMultiplier: 2.3, statusChance: 0.35, fireRate: 8, multishot: 1 }] } } };
    const liz = B.carriedWeapon(table, [], { name: 'Lizzie', id: '/Lotus/Powersuits/Temple/ExaltedGuitar', slot: 'Primary' });
    const rec = { name: 'Made Up Bite', uniqueName: '/T/Bite', productCategory: 'Melee', damagePerShot: [10, 0, 30], totalDamage: 40, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 1 };
    const bite = B.carriedWeapon(table, [], { name: 'Made Up Bite', id: '/T/Bite', slot: 'Melee', record: rec });
    const de = B.carriedWeapon(table, [{ name: 'Made Up Claws', uniqueName: '/T/Claws', productCategory: 'SpecialItems', damagePerShot: [5, 5, 5], totalDamage: 15 }], { name: 'Made Up Claws', id: '/T/Claws', slot: 'Melee' });
    return !!liz && close(liz.weapon.totalDamage, 106.25) && liz.weapon.criticalChance === 0.35 && liz.weapon.fireRate === 8 && liz.weapon.productCategory === 'LongGuns' && liz.weapon.name === 'Lizzie' &&
      bite.weapon.totalDamage === 40 && bite.weapon.productCategory === 'Melee' && de.weapon.totalDamage === 15 && de.weapon.productCategory === 'Melee' &&
      B.carriedWeapon(table, [], { name: 'Nothing', id: '/T/None', slot: 'Melee' }) === null;
  });
  T('exalted weapons refuse a mod only when its main effect is a heavy attack, block or parry: Galvanized Steel, Melee Elementalist and Focus Energy (which only mention heavy attacks) fit Whipclaw, Shattered Lash, Landslide Fists and Shadow Clones; Killing Blow, Reflex Coil, Life Strike and Parry do not', () => {
    const mod = (name, stats, description) => ({ name, uniqueName: '/T/' + name, description: description || '', levelStats: [{ stats: ['x'] }, { stats }] });
    const galv = mod('Galvanized Steel', ['+110% Critical Chance (x2 for Heavy Attacks)', 'On Melee Kill:\r\n+30% Critical Damage for 20s. Stacks up to 4x.']);
    const elem = mod('Melee Elementalist', ['+90% Status Damage', '+60% Heavy Attack Wind Up Speed']);
    const focus = mod('Focus Energy', ['+40% Heavy Attack Efficiency', '+60% <DT_ELECTRICITY_COLOR>Electricity']);
    const refused = [mod('Killing Blow', ['+120% Melee Damage on Heavy Attack', '+60% Heavy Attack Wind Up Speed']), mod('Reflex Coil', ['+60% Heavy Attack Efficiency']),
      mod('Life Strike', ['+20% Life Steal on Heavy Attack']), mod('Parry', ['+96% chance to open enemies to Finisher Attacks after Warframe blocks Melee'])];
    const plain = { name: 'Plain', uniqueName: '/T/Plain', description: ['Blocking does nothing here'], levelStats: [{ stats: [] }] };
    return ['Whipclaw', 'Shattered Lash Prime', 'Landslide Fists', 'Shadow Clones'].every(w => [galv, elem, focus].every(m => B.exaltedRefuses(w, m) === '')
      && refused.every(m => /heavy attack/.test(B.exaltedRefuses(w, m)))) && /heavy attack/.test(B.exaltedRefuses('Whipclaw', plain)) && B.exaltedRefuses('Exalted Blade', refused[0]) === '';
  });

  // ---- Batch 8 (real table rows; worked by hand) ----
  T('ability rules: the last one-line abilities: Crush 3,380 a tick (page), shields capped per enemy; Infernalis 10,250, Catenach 95%; Tharros 100%; Thumper 500 x 4, 135 blasts; Vial Rush 4000; Warding Halo 4,127.5 (page)', () => {
    const cr = realAb('Crush'), inf = realAb('Infernalis'), th = realAb('Tharros Strike'), tu = realAb('Thumper'), vr = realAb('Vial Rush'), wh = realAb('Warding Halo');
    const c = B.withRules(cr, 3, { strength: 1.3 }, { conditions: { target: 1, magnetize: 2, enemies: 5 } });
    const t = (s, k) => B.withRules(tu, 3, s, { conditions: { stacked: k } });
    // Crush shields at 100%: min(75, 25 x 3) = 75 an enemy, x 5 = 375; at 50%: 12.5 x 3 = 37.5 an enemy.
    return close(extra(c, /per tick/).value, 3380) && close(extra(c, /3 ticks/).value, 10140) && close(extra(B.withRules(cr, 3, {}, { conditions: { enemies: 5 } }), /Shields/).value, 375) &&
      close(extra(B.withRules(cr, 3, { strength: 0.5 }, { conditions: { enemies: 1 } }), /Shields/).value, 37.5) &&
      close(extra(B.withRules(inf, 3, {}), /whole duration/).value, 10250) && B.withRules(inf, 3, { strength: 2 }).rows.find(r => r.label === 'Catenach Slow').value === 95 &&
      B.withRules(th, 3, { strength: 2.5 }).rows.find(r => r.label === 'defense reduction').value === 100 &&
      close(extra(t({}, 1), /Each explosion/).value, 500) && close(extra(t({}, 4), /Each explosion/).value, 2000) && close(extra(t({}, 1), /Explosions over/).value, 135) &&
      close(extra(t({ duration: 2 }, 1), /Explosions over/).value, 540) && close(extra(B.withRules(vr, 3, {}), /one pool/).value, 4000) &&
      close(extra(B.withRules(wh, 3, { strength: 1.3 }, { conditions: { armor: 870 } }), /Halo health/).value, 4127.5);
  });
  T('ability rules: on the real table every flagged ability now has a rule (M4 step 3 complete)', () => {
    const x = new XMLHttpRequest();
    x.open('GET', '../../app/data/wiki/abilities.json', false); x.send();
    const cov = B.ruleCoverage(JSON.parse(x.responseText));
    if (cov.missing.length) throw new Error('no rule: ' + cov.missing.join(', '));
    return cov.flagged > 0 && cov.ruled === cov.flagged;
  });

  // The real table (app/data/wiki/abilities.json): every flagged ability of the frames done has a rule, and every rule
  // finds the rows it reads (a wiki refresh that renames a label shows up here). Synchronous read: the harness is.
  T('ability rules: on the real table, the done frames are covered and every rule\'s rows and caps resolve', () => {
    const x = new XMLHttpRequest();
    x.open('GET', '../../app/data/wiki/abilities.json', false); x.send();
    const real = JSON.parse(x.responseText), DONE = ['Nidus', 'Ember', 'Nova', 'Helminth', 'Ash', 'Follie', 'Qorvex', 'Chroma', 'Excalibur', 'Dante', 'Jade', 'Atlas',
      'Frost', 'Koumei', 'Volt', 'Oberon', 'Valkyr', 'Gara', 'Banshee', 'Kullervo', 'Nyx', 'Octavia', 'Trinity', 'Garuda', 'Harrow', 'Revenant', 'Cyte-09', 'Ivara',
      'Mesa', 'Nokko', 'Wukong', 'Dagath', 'Mirage', 'Sevagoth', 'Voruna', 'Xaku', 'Narin', 'Equinox', 'Oraxia',
      'Baruuk', 'Saryn', 'Titania', 'Vauban', 'Khora', 'Hildryn', 'Gyre', 'Grendel', 'Citrine', 'Gauss', 'Rhino', 'Inaros',
      'Zephyr', 'Itzal', 'Limbo', 'Amesha', 'Protea', 'Sirius & Orion', 'Sirius', 'Orion', 'Loki', 'Nekros', 'Stalker', 'Yareli', 'Hydroid', 'Wisp',
      'Mag', 'Uriel', 'Odonata', 'Styanax', 'Elytron', 'Lavos', 'Nezha'];
    const missing = B.ruleCoverage(real).missing.filter(n => DONE.includes(real.abilities[n].frame));
    const bad = [];
    for (const name of Object.keys(B.RULES)) {
      const a = real.abilities[name];
      if (!a) { bad.push(name + ': not in the table'); continue; }
      for (const c of B.RULES[name].caps || []) if (!a.stats.some(s => c.row.test(s.label || ''))) bad.push(name + ': cap row');
      for (const h of [false, true]) {
        const r = B.withRules(Object.assign({ name }, a), 3, { strength: 1.3, duration: 1.2, range: 1.1 }, { helminth: h });
        for (const e of r.extra) if (e.value != null && !Number.isFinite(e.value)) bad.push(name + ': ' + e.label);
        for (const e of r.extra) if (e.value == null) bad.push(name + ': ' + e.label + ' empty');
      }
    }
    if (missing.length || bad.length) throw new Error('missing ' + missing.join(', ') + ' | ' + bad.join('; '));
    return true;
  });

  // ---- Session s31: Railjack battle avionics, the Operator and the Drifter ----------------------------------------
  T('abilities: a Railjack rank table (perRank, ranks 0..N) gives that rank at any length; past the end the last; rankCount', () => {
    const row = { values: [7, 8, 10, 12, 15, 17, 19, 22, 23, 24, 25], perRank: true };
    const six = { values: [1, 2, 3, 4, 5, 6], perRank: true }, list = { values: [1, 2, 3, 4, 5, 6] };
    return B.valueAt(row, 0) === 7 && B.valueAt(row, 10) === 25 && B.valueAt(row, 14) === 25 && B.valueAt(six, 4) === 5 &&
      B.valuesAt(six, 2).join() === '3' && B.valuesAt(list, 2).join() === '1,2,3,4,5,6' &&
      B.rankCount({ ranks: 11 }) === 11 && B.rankCount({}) === 4;
  });
  T('ability rules: Railjack avionics on the real table (page rank tables): Seeker Volley 25 x 3000 at rank 10; Countermeasures 5 -> 20 -> 40; Void Hole, Phoenix Blaze, Shatter Burst, Particle Ram', () => {
    const ex = (name, rank, stats, cond, re) => extra(B.withRules(realAb(name), rank, stats || {}, { conditions: cond || {} }), re);
    const pb = B.withRules(realAb('Phoenix Blaze'), 10, { duration: 2 }).rows.find(r => r.label === 'Energy Drain/s');
    const cm = (c, r) => ex('Countermeasures', r, {}, { casts: c }, /Energy cost of this cast/).value;
    // Void Hole rank 10: 200 a second x 1.2 Strength x 20 s x 1.5 Duration = 7200. Shatter Burst rank 5: 10 x 5 s = 50
    // explosions, edge 6000 x 50% = 3000. Particle Ram rank 10: 1000 x 1.5 = 1500 (assumed reading). Seeker at rank 3: 12 x 1000.
    return ex('Seeker Volley', 10, {}, {}, /whole volley/).value === 75000 && ex('Seeker Volley', 3, {}, {}, /whole volley/).value === 12000 &&
      cm(0, 3) === 5 && cm(2, 3) === 20 && cm(9, 3) === 40 && cm(0, 10) === 5 &&
      close(ex('Void Hole', 10, { strength: 1.2, duration: 1.5 }, {}, /Damage over/).value, 7200) &&
      close(pb.value, 2.5) && close(ex('Shatter Burst', 5, {}, {}, /Explosions over/).value, 50) && close(ex('Shatter Burst', 5, {}, {}, /edge/).value, 3000) &&
      close(ex('Particle Ram', 10, {}, {}, /Vector/).value, 1500);
  });
  T('ability table: the Railjack lists its 9 battle avionics, each with a rank table as long as its ranks; numbers follow the stats the page notes name', () => {
    const t = real(), rj = t.frames.Railjack;
    if (!rj || rj.abilities.length !== 9) throw new Error('Railjack: ' + JSON.stringify(rj));
    for (const n of rj.abilities) {
      const a = t.abilities[n];
      if (a.statsFrom !== 'railjack' || !(a.ranks >= 4)) throw new Error(n + ': ranks');
      for (const s of a.stats) if (s.perRank && s.values.length !== a.ranks) throw new Error(n + ': ' + s.label);
    }
    const sv = t.abilities['Seeker Volley'], cm = t.abilities.Countermeasures;
    const by = (a, l) => a.stats.find(s => s.label === l);
    return by(sv, 'Damage').scalesWith === 'strength' && by(sv, 'Missiles Fired').scalesWith === null && by(cm, 'Duration').scalesWith === 'duration' &&
      by(t.abilities['Blackout Pulse'], 'Electricity Damage').scalesWith === 'strength' && t.abilities.Tether.ranks === 6;
  });
  T('ability table: the Operator (Void Sling 25 energy, 30 m charged; Void Mode 5 a second; 75 Focus ways, a First and a Second Ability per school) and the Drifter', () => {
    const t = real(), A = t.abilities, op = t.frames.Operator, dr = t.frames.Drifter;
    const v = (n, l) => A[n].stats.find(s => s.label === l).values[0];
    const focus = op.focus.map(n => A[n]);
    const per = k => ['Madurai', 'Vazarin', 'Naramon', 'Unairu', 'Zenurik'].every(sc => focus.filter(a => a.school === sc && a.focus === k).length === 1);
    const ws = A.Wellspring.stats.find(s => /Energy\/s$/.test(s.label));
    return op.abilities.join() === 'Void Sling,Void Mode,Void Beam,Transference' && v('Void Sling', 'energy cost') === 25 && v('Void Sling', 'distance, fully charged') === 30 &&
      v('Void Mode', 'energy drain') === 5 && op.focus.length === 75 && per('first') && per('second') && per('tauron') &&
      ws.values.join() === '3,4,4,5' && A.Wellspring.focus === 'first' && A['Hardened Wellspring'].focus === 'way' &&
      dr.abilities.includes('Transference Surge') && dr.abilities.includes('Smoke Screen (Duviri)') && dr.riding.join() === 'Hoof Stomp,Steadfast Dismount' &&
      v('Transference Surge', 'Warframe summoned for') === 10 && A['Smoke Screen (Duviri)'].shownAs === 'Smoke Screen';
  });
  T('ability table: Ash\'s Smoke Screen is Ash\'s again (the Drifter\'s two Smoke Screens shared its name and took its entry)', () => {
    const a = real().abilities['Smoke Screen'];
    return a.frame === 'Ash' && a.key === 2 && /Ninja/.test(a.id) && a.cost === 35;
  });

  // ---- Session s31, follow-ups: DE's own text, Railjack battle stats, Amp parts and arcanes, Focus labels -------------
  T('abilities: exportCheck finds the wiki numbers DE\'s text does not carry at that rank (Rain of Arrows: wiki 0.3, game 0.35)', () => {
    const way = { stats: [{ label: 'cooldown between arrows', values: [0.5, 0.45, 0.4, 0.3], unit: 's' }, { label: 'duration', values: [30], unit: 's' }] };
    const ls = [0.5, 0.45, 0.4, 0.35].map(v => ({ stats: ['On dealing damage, fire an arrow at an enemy with ' + v + 's cooldown between arrows. 30s duration.'] }));
    const ok = B.exportCheck(way, ls, 1), bad = B.exportCheck(way, ls, 3);
    const words = B.exportCheck(way, [{ stats: ['Fires a volley of homing missiles.'] }], 0);
    return ok.differs.length === 0 && bad.differs.length === 1 && bad.differs[0].wiki === 0.3 && /0\.35s/.test(bad.text) &&
      words.numbers.length === 0 && words.differs.length === 0 && B.exportCheck(way, null, 0) === null;
  });
  T('abilities: Railjack battle stats from a reactor (the wiki\'s ranges) and the Tactical Intrinsic: Zetki Mk III high end = Strength 160%, Range 140%; rank 6 = Efficiency 125%', () => {
    const t = real();
    const hi = B.railjackStats(t, { mark: 'Mk III', house: 'Zetki', roll: 1 }, 6), lo = B.railjackStats(t, { mark: 'Mk III', house: 'Zetki', roll: 0 }, 5);
    const typed = B.railjackStats(t, { strength: 47, duration: 12 }, null), none = B.railjackStats(t, null, null);
    // Seeker Volley at rank 10 with that reactor: 25 missiles x 3000 x 1.6 = 120,000.
    const sv = extra(B.withRules(realAb('Seeker Volley'), 10, hi.stats), /whole volley/).value;
    return close(hi.stats.strength, 1.6) && close(hi.stats.range, 1.4) && close(hi.stats.duration, 1) && close(hi.stats.efficiency, 1.25) &&
      close(lo.stats.strength, 1.4) && close(lo.stats.range, 1.2) && lo.stats.efficiency === 1 && hi.from === 'Zetki Mk III' &&
      close(typed.stats.strength, 1.47) && close(typed.stats.duration, 1.12) && typed.stats.range === 1 && typed.from === 'typed' &&
      none.stats.strength === 1 && none.from === 'none' && close(sv, 120000);
  });
  T('ability table: the Operator\'s Amp parts (16: prisms, scaffolds, Mote Amp, Sirocco) and arcanes (Magus and Virtuos), the reactor ranges, and Focus labels that say what a duration is', () => {
    const t = real(), amps = t.amps || {}, arc = t.operatorArcanes || {};
    const parts = Object.values(amps).map(a => a.part);
    const types = new Set(Object.values(arc).map(a => a.type));
    const vs = t.abilities['Void Strike'].stats[0].label, th = t.abilities['Thara Tauron Strike'].stats[0];
    return Object.keys(amps).length >= 14 && parts.includes('prism') && parts.includes('scaffold') && amps['Mote Amp'].part === 'whole' &&
      amps['Cantic Prism'].attacks[0].damage.Void > 0 && Object.keys(arc).length >= 30 && types.has('Operator') && types.has('Amp') &&
      t.railjack.reactors['Mk III'].Zetki.strength.join() === '40,60' && t.railjack.tacticalEfficiency.rank === 6 &&
      /^duration \(/.test(vs) && th.unit === 's' && /^duration/.test(th.label);
  });

  T('abilities: Railjack battle stats from a reactor\'s own rolls: Zetki Mk III, Strength at the top, Range half way = +60% / +30%; a stat with no roll at its low end', () => {
    const t = real();
    const r = B.railjackStats(t, { mark: 'Mk III', house: 'Zetki', rolls: { strength: 1, range: 0.5 } }, 6);
    const lav = B.railjackStats(t, { mark: 'Mk III', house: 'Lavan', rolls: { duration: 0.25 } }, null);
    return close(r.stats.strength, 1.6) && close(r.stats.range, 1.3) && r.stats.duration === 1 && close(r.stats.efficiency, 1.25) && /its rolls/.test(r.from) &&
      close(lav.stats.duration, 1.45) && close(lav.stats.strength, 1.2);
  });
})(window.PantheonTest);
