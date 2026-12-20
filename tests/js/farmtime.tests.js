// Tests for farming time (app/js/engine/farmtime.js), over made-up places, chances and missions. Every number is
// worked by hand in the comment beside it.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('farmtime: ' + name, fn);
  const F = window.PantheonFarmTime;
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
  // Made-up drop tables: a part from a Survival's rotation C (10%), a Capture (5%) and an Intact relic (11%); the
  // relic from the same Capture (50%); a resource only from enemies; a mod bought with standing.
  const SRC = {
    'Test Part': [{ kind: 'Mission', where: 'Testa, Ceres (Survival)', rotation: 'C', chance: 10, amount: 1 }, { kind: 'Mission', where: 'Probe, Mars (Capture)', rotation: null, chance: 5, amount: 1 },
      { kind: 'Relic', where: 'Lith Z1 (Intact)', relic: 'Lith Z1', chance: 11, amount: 1 }, { kind: 'Relic', where: 'Lith Z1 (Radiant)', relic: 'Lith Z1', chance: 20, amount: 1 }],
    'Lith Z1 Relic': [{ kind: 'Mission', where: 'Probe, Mars (Capture)', rotation: null, chance: 50, amount: 1 }],
    'Test Ore': [{ kind: 'Enemy', where: 'A Made-Up Grunt', chance: 3 }],
    'Test Mod': [{ kind: 'Syndicate', where: 'Made Up Syndicate', chance: null }],
    'Old Part': [{ kind: 'Relic', where: 'Axi Q9 (Intact, vaulted)', relic: 'Axi Q9', chance: 2, vaulted: true }],
    'Test Cells': [{ kind: 'Mission', where: 'Testa, Ceres (Survival)', rotation: 'A', chance: 50, amount: 3 }]
  };
  const sources = n => SRC[n] || [];
  const probe = ms => ({ name: 'Probe', planet: 'Mars', missionType: 'MT_CAPTURE', outcome: 'succeeded', durationMs: ms });

  T('tries: one success at 10% takes 10 on average and 22 for nine players in ten; three at 50% take 6 and 9; certain drops take exactly k', () => {
    // 1 - 0.9^21 = 0.891 < 0.9, 1 - 0.9^22 = 0.902. Three at 50%: P(<3 in 8) = 37/256 = 0.145, in 9 = 46/512 = 0.090.
    const a = F.tries(1, 0.1), b = F.tries(3, 0.5), c = F.tries(4, 1);
    return a.expected === 10 && a.pessimistic === 22 && b.expected === 6 && b.pessimistic === 9 && c.expected === 4 && c.pessimistic === 4 && F.tries(1, 0) === null;
  });

  T('a place is read from the drop table\'s words, and the game log\'s mission types name the same modes', () => {
    const p = F.placeOf('Hydron, Sedna (Defense)');
    return p.node === 'Hydron' && p.planet === 'Sedna' && p.mode === 'Defense' && F.placeOf('Sortie') === null &&
      F.modeOf({ missionType: 'MT_DEFENSE' }) === 'Defense' && F.modeOf({ missionType: 'MT_INTEL' }) === 'Spy' && F.modeOf({}) === '';
  });

  T('(2026-12-19) mission types are named as Kairos names them, from its one map: MT_PURIFY is Infested Salvage (timed as an endless mode), MT_SALVAGE the Ayatan Treasure Hunt', () => {
    const K = window.PantheonKairos;
    const codes = Object.keys(K.MISSION_TYPES).concat(['MT_CAPTURE', 'MT_SURVIVAL', 'MT_MOBILE_DEFENSE', 'MT_ALCHEMY', 'MT_MADE_UP_MODE']);
    return F.modeOf({ missionType: 'MT_PURIFY' }) === 'Infested Salvage' && F.modeOf({ missionType: 'MT_SALVAGE' }) === 'Ayatan Treasure Hunt' &&
      K.missionType('MT_SALVAGE') === 'Ayatan Treasure Hunt' && !!F.TYPICAL['Infested Salvage'].reward &&
      codes.every(c => F.modeOf({ missionType: c }) === K.missionType(c)) && F.modeOf({ missionType: 'MT_DEFAULT' }) === '';
  });

  T('without missions of your own, typical values: a Survival\'s rotation C is one try in 20 minutes (a reward every 5, C once in A A B C)', () => {
    const len = F.tryLength(SRC['Test Part'][0], { missions: [] });
    const cap = F.tryLength(SRC['Test Part'][1], { missions: [] });
    const rotA = F.tryLength(SRC['Test Cells'][0], { missions: [] });
    // Capture typical 3 minutes; rotation A twice a cycle: 20 / 2 = 10 minutes a try.
    return len.ms === 20 * MIN && len.from === 'typical' && /typical Survival/.test(len.note) && cap.ms === 3 * MIN && cap.from === 'typical' && rotA.ms === 10 * MIN;
  });

  T('your own runs of the node set the length (the middle of them); failed runs and Steel Path do not count; two runs of the type stand in for the node', () => {
    const own = F.ownLength([probe(120000), probe(180000), probe(600000), Object.assign(probe(5000), { outcome: 'failed' }), Object.assign(probe(1000), { steelPath: true })], { node: 'Probe', planet: 'Mars', mode: 'Capture' });
    const byType = F.ownLength([{ name: 'Elsewhere', planet: 'Venus', missionType: 'MT_CAPTURE', outcome: 'succeeded', durationMs: 100000 }, { name: 'Other', planet: 'Earth', missionType: 'MT_CAPTURE', outcome: 'succeeded', durationMs: 200000 }], { node: 'Probe', planet: 'Mars', mode: 'Capture' });
    const oneOfType = F.ownLength([{ name: 'Elsewhere', missionType: 'MT_CAPTURE', outcome: 'succeeded', durationMs: 100000 }], { node: 'Probe', planet: 'Mars', mode: 'Capture' });
    // Endless: a 20-minute Survival in which the log counted 4 rewards is a reward every 5 minutes.
    const endless = F.ownLength([{ name: 'Testa', planet: 'Ceres', missionType: 'MT_SURVIVAL', outcome: 'succeeded', durationMs: 20 * MIN, endless: { rotations: ['A', 'A', 'B', 'C'] } }], { node: 'Testa', planet: 'Ceres', mode: 'Survival' });
    return own.ms === 180000 && own.from === 'node' && own.runs === 3 && byType.ms === 150000 && byType.from === 'type' && oneOfType === null && endless.ms === 5 * MIN;
  });

  T('the quickest source wins: Capture 2.5 minutes x 20 tries = 50 minutes beats Survival C (200) and the relic (fissure 5 + relic 5, x 9.1 = 91)', () => {
    const r = F.farmOne({ id: '/x/part', name: 'Test Part', count: 1 }, { sources, missions: [probe(120000), probe(180000)] });
    // Relic route: the relic at 50% from a 2.5-minute Capture = 5 minutes; fissure 5 typical; 10 minutes / 0.11.
    const relic = F.tryLength(SRC['Test Part'][2], { missions: [] }, () => ({ expectedMs: 5 * MIN }));
    return r.best.where === 'Probe, Mars (Capture)' && r.from === 'yours' && near(r.expectedMs, 50 * MIN) && near(r.pessimisticMs, 45 * 2.5 * MIN) &&
      relic.ms === 10 * MIN && /farm the relic/.test(relic.note) && F.tryLength(SRC['Test Part'][3], { missions: [] }) === null && F.tryLength(SRC['Old Part'][0], { missions: [] }) === null;
  });

  T('a drop of 3 counts as 3: 7 wanted needs 3 drops, at 50% 6 tries of 10 minutes on average', () => {
    const r = F.farmOne({ id: '/x/cells', name: 'Test Cells', count: 7 }, { sources, missions: [] });
    return r.best.amount === 3 && r.best.tries.expected === 6 && near(r.expectedMs, 60 * MIN) && r.from === 'typical';
  });

  T('what cannot be timed says why: enemies only, bought with standing, vaulted relics, no place known', () => {
    const ctx = { sources, missions: [] };
    const ore = F.farmOne({ name: 'Test Ore', count: 100 }, ctx), mod = F.farmOne({ name: 'Test Mod' }, ctx), old = F.farmOne({ name: 'Old Part' }, ctx), none = F.farmOne({ name: 'Nothing' }, ctx);
    return ore.expectedMs === null && /only from enemies/.test(ore.why) && /standing/.test(mod.why) && /vaulted/.test(old.why) && /no place/.test(none.why);
  });

  T('your own pace of gathering times what drops cannot: 300 at 100 a day is 3 days, 4.5 pessimistic; a doubled Resource Booster for one day makes it 2 days', () => {
    const ctx = { sources, missions: [], pace: id => (id === '/x/ore' ? 100 : null) };
    const plain = F.farmOne({ id: '/x/ore', name: 'Test Ore', count: 300 }, ctx);
    // Boosted: day 1 at 200 = 200, then 100 left at 100 a day = 1 more day.
    const boosted = F.farmOne({ id: '/x/ore', name: 'Test Ore', count: 300 }, Object.assign({ boosters: [{ kind: 'resource', value: 2, left: DAY, name: 'Resource Booster' }] }, ctx));
    return plain.from === 'pace' && near(plain.expectedMs, 3 * DAY) && near(plain.pessimisticMs, 4.5 * DAY) && near(boosted.expectedMs, 2 * DAY) && boosted.pace.boosted[0] === 'Resource Booster';
  });

  T('boosters for gathering: amount and chance multiply, a blessing adds a quarter to the chance, an affinity booster does nothing here', () => {
    const b = F.gatherBoost([{ kind: 'resource', value: 2, left: 5 * HOUR }, { kind: 'resourceChance', value: 2, left: 2 * HOUR }, { kind: 'resourceChance', blessing: true, left: 3 * HOUR }, { kind: 'affinity', value: 2, left: DAY }]);
    return near(b.factor, 2 * 2.25) && b.untilMs === 2 * HOUR && b.names.length === 3 && F.gatherBoost(null).factor === 1 && F.boostedTime(10, 0, b) === null;
  });

  T('a goal adds its things one after another; untimed things are listed; the plan runs farming and credits side by side, then the builds', () => {
    const g = F.farmGoal([{ id: '/x/part', name: 'Test Part', count: 1 }, { id: '/x/cells', name: 'Test Cells', count: 7 }, { name: 'Test Ore', count: 5 }], { sources, missions: [probe(120000), probe(180000)] });
    // 50 + 60 minutes expected; 112.5 + the cells' pessimistic (3 drops at 50%: 9 tries x 10 = 90) = 202.5.
    const all = F.planTime(g, 3 * HOUR, 3600), cheap = F.planTime(g, 0, 0), noPace = F.planTime(g, null, 0);
    return g.timed === 2 && g.untimed.length === 1 && g.untimed[0].name === 'Test Ore' && near(g.expectedMs, 110 * MIN) && near(g.pessimisticMs, 202.5 * MIN) &&
      g.yours === 1 && g.typical === 1 && near(all.expectedMs, 4 * HOUR) && near(all.pessimisticMs, (202.5 + 60) * MIN) && !all.complete && near(cheap.expectedMs, 110 * MIN) && !noPace.complete;
  });

  T('times in words', () => F.duration(40 * MIN) === '40 minutes' && F.duration(3.5 * HOUR) === '3.5 hours' && F.duration(3 * DAY) === '3 days' && F.duration(0) === '1 minute' && F.duration(25 * DAY) === '25 days');
})(window.PantheonTest);
