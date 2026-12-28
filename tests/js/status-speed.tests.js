// Tests for the status simulation's speed pass (2026-12-18): the fight gives the same numbers as before the pass, to the
// last bit. Forty made-up fights (drawn from a seeded random list: one or two parts, every kind of status rule, shields,
// armour, Blast, Magnetic breaking shields, delayed ticks) are run and every number of each result is taken into a
// fingerprint, compared with the fingerprints the simulation gave before the pass (master 8a8b9c0).
// When the model changes on purpose, the fingerprints change with it: work them out again with the new engine (the
// function between the two marker lines below runs as it is in node or a page) and put the new string in EXPECTED.
// Sends nothing anywhere.
'use strict';

(function (T) {
  const S = window.PantheonStatus, W = window.PantheonWeapon;

  // ---- fights ----
  function statusFingerprints(S, W) {
    let seed = 20261218;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = list => list[Math.floor(rnd() * list.length)];
    const TYPES = ['Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Corrosive', 'Gas', 'Magnetic', 'Radiation', 'Viral', 'Tau', 'Void'];
    const RULES = [
      { stat: 'procCombined', stacks: 10, value: 1 }, { stat: 'procOnCrit', type: 'Slash', value: 0.3 },
      { stat: 'procOnProc', from: 'Impact', type: 'Slash', value: 0.35, lowFactor: 2, lowRate: 2.5 }, { stat: 'damageOnProc', value: 750 },
      { stat: 'procRandom', value: 0.26 }, { stat: 'procOnProc', from: 'Puncture', type: 'Cold', value: 1, times: 3 },
      { stat: 'damageOnHit', type: 'Blast', value: 250, chance: 0.3 }, { stat: 'procOnHit', type: 'Electricity', value: 0.2, scaled: true },
      { stat: 'procRandomHit', value: 0.15, count: 7 }, { stat: 'procOnHit', type: 'Impact', value: 1, stacks: 4 },
      { stat: 'procOnProc', from: 'Impact', type: 'Magnetic', value: 1 }];
    const part = () => {
      const types = [], perType = {}, statusWeights = {};
      const nTypes = 1 + Math.floor(rnd() * 5);
      while (types.length < nTypes) { const t = pick(TYPES); if (!types.includes(t)) types.push(t); }
      let sum = 0;
      for (const t of types) { perType[t] = 5 + rnd() * 120; sum += perType[t]; }
      for (const t of types) statusWeights[t] = perType[t] / sum;
      const p = { perType, statusWeights, baseTotal: sum / (1 + rnd() * 3), damageBonus: rnd() * 3.5, critChance: rnd() * 1.2, critMultiplier: 1.5 + rnd() * 2.5,
        statusChance: rnd() * 2.5, multishot: 1 + rnd() * 8, fireRate: 0.8 + rnd() * 20, magazine: Math.floor(5 + rnd() * 200), reload: 0.5 + rnd() * 3,
        statusDuration: rnd() < 0.5 ? 0 : rnd() * 1.2, statusDamage: rnd() < 0.5 ? 0 : rnd() * 1.5, elementBonus: {} };
      for (const t of ['Heat', 'Toxin', 'Electricity', 'Gas']) if (rnd() < 0.5) p.elementBonus[t] = rnd() * 1.8;
      if (rnd() < 0.3) p.bleedDamage = rnd() * 0.5;
      if (rnd() < 0.3) p.bleedDuration = rnd() * 0.5;
      if (rnd() < 0.2) p.finalMultiplier = 1 + rnd();
      if (rnd() < 0.2) p.dotExtra = rnd() * 0.5;
      if (rnd() < 0.3) p.aimFactor = 0.5 + rnd() * 1.5;
      if (rnd() < 0.25) p.armorPerHit = rnd() * 3;
      if (rnd() < 0.3) p.weak = { share: rnd(), bodyFactor: 0.5 + rnd() * 0.5, multiplier: 1.5 + rnd() * 2, critChance: rnd() * 0.5 };
      if (rnd() < 0.5) { p.ruleProcs = []; for (let i = 1 + Math.floor(rnd() * 2); i > 0; i--) p.ruleProcs.push(Object.assign({}, pick(RULES))); }
      if (rnd() < 0.3) { p.forcedProcs = {}; p.forcedProcs[pick(TYPES)] = rnd() * 0.8; }
      if (rnd() < 0.2) p.magazineShots = Math.floor(3 + rnd() * 80);
      if (rnd() < 0.2) p.statusModFactor = 1 + rnd() * 2;
      return p;
    };
    const dt = { Types: {} };
    for (const f of ['Grineer', 'Corpus', 'Infested']) { dt.Types[f] = {}; for (const t of TYPES) if (rnd() < 0.3) dt.Types[f][t] = 0.5 + rnd(); }
    const tm = (d, type, cls) => W.typeMultiplier(d, type, cls);
    const hash = text => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(16).padStart(8, '0'); };
    const out = [];
    for (let i = 0; i < 40; i++) {
      const parts = [part()];
      if (rnd() < 0.3) parts.push(part());
      const health = 2000 + rnd() * 3e6;
      const target = { faction: pick(['Grineer', 'Corpus', 'Infested']), health, shield: rnd() < 0.4 ? rnd() * health * 0.5 : 0, armor: rnd() < 0.7 ? rnd() * 3000 : 0 };
      const opts = { bane: rnd() < 0.5 ? 1 : 1 + rnd(), strip: rnd() < 0.3 ? rnd() * 100 : 0, seconds: 10 + Math.floor(rnd() * 30) };
      out.push(hash(JSON.stringify(S.simulate(parts, target, dt, tm, opts), (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : Object.is(v, -0) ? '-0' : v))));
    }
    return out.join(' ');
  }
  // ---- end ----

  // (2026-12-27: worked out again after the damage check: armour by its square root, the target's share of a Blast at ten
  // stacks, the freeze of 10 Cold stacks, the shield gate and the tick's fixed 1; see damage-sources.tests.js. The same day again: rare statuses, area parts; worked-examples.tests.js. And statuses on critical hits, by the chance of the moment.)
  const EXPECTED = 'df723c57 16050b23 33603edd e649b2d6 b80e4d45 1a587ac9 768738e1 7781d892 b06cb19e 36f0857a 7b0d575c c5950b7d 11eaff92 5679b7e0 4e446ae8 0307e8ab 5876d0ef 4d79c6cf d333af02 3a048056 fd119f71 f445b123 b2438f88 a55dc0ec 31b7b93a d19ca5d3 9cd53c0d e00d1f99 c49f11da eb1dd2b3 e1d4aaa4 6b6cbe96 fe9b1113 08418ecd 907eef00 e956a5a5 dfcb963e 70fbd3b0 908d7788 2518298d';
  T('status speed pass: forty made-up fights give the same numbers as when they were last worked out, to the last bit', () => statusFingerprints(S, W) === EXPECTED);
})(window.PantheonTest);
