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

  const EXPECTED = '1591a6ac 29c28517 e8252a19 9941162a d74f3ee9 d4f6199c ccb14eda 0b7784a2 85aae11d 68c0d0f6 f157beb8 ac6864f5 a48dfbe5 b2caf6bb 119497fc 165fdccc 5876d0ef 3f87229f b3d37567 6bc1a431 eed3690d 97fa3143 651b94bc b77db84d 190ee487 00e9bbdf 4463edb6 ea31ec4f 67455174 9877daaa f2d53a09 14165158 e8cabcf3 352aa74b 3544b2b2 cc7ef3d8 97c2c963 6be403fa e94c518a 9841292a';
  T('status speed pass: forty made-up fights give the same numbers as before the pass, to the last bit', () => statusFingerprints(S, W) === EXPECTED);
})(window.PantheonTest);
