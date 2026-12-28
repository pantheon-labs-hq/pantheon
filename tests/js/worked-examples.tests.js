// Worked examples from independent sources (2026-12-27), as a standing check: inputs and results exactly as others published
// them, run through the engine, so that a rule once put right cannot go wrong again unseen. Add a row when a source gives a
// new example; a row that fails means the engine changed, not the example, unless the source changed it too.
// Sources, read 2026-12-27: WARFRAME Wiki (the page named in each row). The damage types, armour, enemy scaling, second hits
// and shields have theirs in damage-sources.tests.js. The last part plays fights with real dice, written apart from the
// engine from the wiki's rules, and compares the average with the engine's expected values.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('worked examples: ' + name, fn);
  const S = window.PantheonStatus, W = window.PantheonWeapon, P = window.PantheonPlanner, A = window.PantheonAttacks;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps == null ? 1e-6 : eps) * Math.max(1, Math.abs(b));
  const mod = (name, stats, compatName) => ({ mod: { name, compatName: compatName || 'Rifle', levelStats: [{ stats }] }, rank: 0 });
  const gun = extra => Object.assign({ name: 'Test Rifle', damagePerShot: [0, 0, 100], totalDamage: 100, criticalChance: 0, criticalMultiplier: 2, procChance: 0, fireRate: 1, productCategory: 'LongGuns', multishot: 1 }, extra || {});
  const sword = extra => gun(Object.assign({ name: 'Test Sword', productCategory: 'Melee' }, extra || {}));
  const POINT = mod('Point Strike', ['+150% Critical Chance']), TRUE_STEEL = mod('True Steel', ['+120% Critical Chance'], 'Melee');
  const RUSH = mod('Blood Rush', ['+40% Critical Chance stacks with Combo Multiplier.'], 'Melee');
  const plain = { Types: {} }, tm = () => 1;

  // ---- critical chance: [page, weapon, mods, more, chance] ----
  const crit = [
    ['Critical Hit: a Braton with Point Strike and Argon Scope', gun({ criticalChance: 0.12 }), [POINT, mod('Argon', ['+135% Critical Chance'])], {}, 0.462],
    ['Critical Hit: the same with Arcane Avenger\'s flat 45%', gun({ criticalChance: 0.12 }), [POINT], { extraSum: { critChanceFlat: 0.45 } }, 0.75],
    ['Critical Hit: 10%, Point Strike and a flat 200% (Covenant)', gun({ criticalChance: 0.1 }), [POINT], { extraSum: { critChanceFlat: 2 } }, 2.25],
    ['Critical Hit: a Gram with True Steel and Blood Rush at x7', sword({ criticalChance: 0.15 }), [TRUE_STEEL, RUSH], { conditions: { comboMultiplier: 7 } }, 0.69],
    ['Blood Rush: 20% with True Steel at x4', sword({ criticalChance: 0.2 }), [TRUE_STEEL, RUSH], { conditions: { comboMultiplier: 4 } }, 0.68],
    ['Blood Rush: its table, 10% at x3', sword({ criticalChance: 0.1 }), [RUSH], { conditions: { comboMultiplier: 3 } }, 0.18],
    ['Blood Rush: its table, 20% at x12', sword({ criticalChance: 0.2 }), [RUSH], { conditions: { comboMultiplier: 12 } }, 1.08],
    ['Blood Rush: its table, 50% at x6', sword({ criticalChance: 0.5 }), [RUSH], { conditions: { comboMultiplier: 6 } }, 1.5]
  ];
  for (const [name, weapon, mods, more, want] of crit) T(name + ' is ' + want * 100 + '%', () => near(W.computeWeapon(Object.assign({ weapon, mods }, more)).critChance, want));

  T('Tenacious Bond: a Skana at x1.5 has 2.7x on a yellow hit, 4.4x on orange and 6.1x on red', () => {
    const r = W.computeWeapon({ weapon: sword({ criticalChance: 2.5, criticalMultiplier: 1.5 }), mods: [], extraSum: { critMultiplierFlat: 1.2 } });
    return [[1, 2.7], [2, 4.4], [3, 6.1]].every(([tier, x]) => Math.abs(1 + tier * (r.critMultiplier - 1) - x) < 0.01);
  });

  // ---- melee combo ----
  T('Melee Combo: 40% efficiency at x9 (160 points) keeps x4; Dex Nikana has a tier every 11 and ends at x11, Venka Prime at x13, the rest at x12', () => {
    const at = (name, combo) => W.computeWeapon({ weapon: sword({ name, heavyAttackDamage: 500 }), mods: [mod('Focus Energy', ['+40% Heavy Attack Efficiency'], 'Melee')], conditions: { comboMultiplier: combo } });
    const h = at('Test Sword', 9).heavy;
    return h.combo === 9 && h.comboAfter === 4 && at('Dex Nikana', 13).heavy.combo === 11 && at('Dex Nikana', 13).meleeExtra.hitsPerTier === 11 && at('Venka Prime', 13).heavy.combo === 13 && at('Test Sword', 13).heavy.combo === 12;
  });
  T('Melee Combo: a swing gives as many points as its stance multiplier, so Carving Spike (2,200% in 10 hits) rebuilds 20 points in fewer than its 10 hits', () => {
    const res = { fireRate: 1, multishot: 1, strikeFactor: 1, perShot: 100, heavy: { combo: 2, comboAfter: 1, windUp: 1 }, meleeExtra: { hitsPerTier: 20 } };
    const m = P.meleeStyle(res, { heavyToHealth: 600, healthDps: 100 }, { meleeAttack: 'heavy' }, { name: 'Stinging Thorn', combo: { name: 'Carving Spike', dmg: 2200, hits: 10, seconds: 3.95 } });
    const back = 20 / (2200 / 100 / 3.95);
    return near(m.heavyPerSec, 1 / (1 + back)) && /9 hits to build the combo back/.test(m.text);
  });

  // ---- statuses on a target ----
  const status = (type, chance, rate, extra) => Object.assign({ perType: { [type]: 100 }, statusWeights: { [type]: 1 }, baseTotal: 100, damageBonus: 0, critChance: 0, critMultiplier: 1, avgCrit: 1, fireRate: rate, multishot: 1, magazine: 0, reload: 0, statusChance: chance }, extra || {});
  const foe = extra => Object.assign({ faction: 'x', health: 1e15, shield: 0, armor: 0 }, extra || {});
  const play = (parts, target, seconds) => S.simulate(parts, target, plain, tm, { seconds, reload: false });
  T('Heat Damage: +100% status duration takes 4 s to the full 50% of the armour, and the armour comes back in steps over 6 s after the burn (12 s with it)', () => {
    // One burn from a single shot (then a very long reload), read through a part that only hits: its damage by the half second.
    const at = (duration, from, to) => {
      const burn = status('Heat', 1, 20, { magazine: 1, reload: 1e6, statusDuration: duration }), run = s => S.simulate([burn], foe({ armor: 2700 }), plain, tm, { seconds: s }).dealt.Heat;
      return run(to) - run(from);
    };
    // The burn ticks through 2,700 armour: 10% at first, 1 - 0.9 x sqrt(1/2) = 36.4% at the full strip.
    const full = 1 - 0.9 * Math.SQRT1_2, tick = 50.5;
    return near(at(0, 3, 4), tick * full, 1e-3) && near(at(1, 5, 6), tick * full, 1e-3) && at(1, 3, 3.9) < tick * 0.9 * full * 0.95;
  });
  T('Cold Damage: a boss holds 4 stacks at most and never freezes; the bonus, like Puncture\'s, does not raise area damage', () => {
    const cold = extra => status('Cold', 1, 10, Object.assign({ critChance: 1, critMultiplier: 2, avgCrit: 2 }, extra)), last = r => r.timeline[r.timeline.length - 1].Cold;
    const boss = play([cold()], foe({ boss: true }), 20), other = play([cold()], foe(), 20), area = play([cold({ area: true })], foe(), 20);
    const each = a => a.dealt.direct / (100 * 10 * a.seconds);
    const punct = play([status('Puncture', 1, 10, { area: true, critMultiplier: 2 })], foe(), 20);
    return near(last(boss), 4) && other.timeline.some(x => x.Cold === 10) && near(each(area), 2, 1e-6) && each(boss) < 2.26 && each(boss) > 2.2 && near(each(punct), 1, 1e-6) &&
      W.scaleEnemy({ General: { Faction: 'Grineer', Type: 'Boss' }, Stats: { Health: 1, BaseLevel: 1 } }, 1).boss === true && W.scaleEnemy({ General: { Faction: 'Grineer', Type: 'Ranged' }, Stats: { Health: 1, BaseLevel: 1 } }, 1).boss === false;
  });
  T('an attack\'s area part is known to the fight', () => {
    const one = shotType => A.computeMode(W.computeWeapon, { mods: [] }, { attacks: [{ name: 'a', weapon: gun(), shotType }] }).attacks[0].result.area;
    return one('AoE') === true && one('Hit-Scan') === false;
  });

  // ---- (2026-12-27, the review) negative stats, one critical base, statuses on critical hits ----
  const riven = line => mod('Riven', [line], '');
  const calc = (lines, extra) => W.computeWeapon({ weapon: gun(Object.assign({ damagePerShot: [10, 20, 70], criticalChance: 0.3, procChance: 0.3, fireRate: 5, magazineSize: 30, reloadTime: 2, trigger: 'AUTO' }, extra || {})), mods: lines.map(riven), conditions: {} });
  T('a riven\'s negative stat never takes away more than there is: no chance below none, no negative damage', () => {
    const plainGun = calc([]), crit = calc(['-150% Critical Chance']), noCrit = calc([], { criticalChance: 0 });
    if (crit.critChance !== 0 || !near(crit.burstDps, noCrit.burstDps) || crit.weak.critChance !== 0) return 'critical chance ' + crit.critChance + ', ' + crit.burstDps + ' for ' + noCrit.burstDps;
    if (calc(['-150% Status Chance']).statusChance !== 0) return 'status chance below none';
    for (const s of ['Damage', 'Multishot', 'Fire Rate', 'Critical Damage', 'Magazine Capacity', 'Reload Speed', '<DT_SLASH_COLOR>Slash', 'Status Duration']) {
      const r = calc(['-150% ' + s]), fight = play([r], foe({ armor: 100 }), 20);
      for (const k of ['perShot', 'multishot', 'critMultiplier', 'avgCrit', 'fireRate', 'burstDps', 'sustainedDps']) if (!(r[k] >= 0 && r[k] <= plainGun[k] * 1.000001)) return s + ': ' + k + ' ' + r[k];
      if (r.magazine < 1 || !(r.reload > 0) || Object.values(r.perType).some(v => v < 0) || !(fight.total >= 0)) return s + ': magazine ' + r.magazine + ', reload ' + r.reload + ', fight ' + fight.total;
    }
    return true;
  });
  T('critical chance an evolution adds from the status chance also counts on weak points', () => {
    const r = calc([], { criticalChance: 0.1, procChance: 1, critFromStatus: { k: 0.25, max: 0.35 } });
    return near(r.critChance, 0.35) && near(r.weak.critChance, 0.35);
  });
  T('a status on critical hits lands as often as hits crit at that moment: Puncture on the target and weak point hits count', () => {
    const bleeds = (ruleHolder, extra) => play([status('Puncture', 0, 1, Object.assign({ critChance: 0.2, critMultiplier: 2, ruleProcs: [{ stat: 'procOnCrit', type: 'Slash', value: 0.3 }] }, ruleHolder)), ...(extra || [])], foe(), 30).procsPerSecond.Slash;
    const weak = { share: 1, bodyFactor: 1, multiplier: 3, critChance: 0.8, avgCrit: 1.8, head: false };
    return near(bleeds({}), 0.06, 1e-3) && near(bleeds({ weak }), 0.24, 1e-3) && bleeds({}, [status('Puncture', 1, 5, { perType: { Puncture: 0 } })]) > 0.11;
  });
  T('a weapon with a magazine and no reload time keeps firing', () => {
    const r = calc([], { reloadTime: 0, procChance: 0 }), s = S.simulate([r], foe(), plain, tm, { seconds: 60 });
    return near(s.dealt.direct, r.perShot * r.avgCrit * r.fireRate * 60, 0.02);
  });

  // ---- the same fights with dice ----
  // A plain fight with a real roll for every shot, from the wiki's rules alone (Viral x2 and 0.25 a stack, Corrosive 26% and 6%,
  // Heat merged and refreshed for 6 s with 0 to 50% of the armour off over 2 s). Its average over many fights is what the
  // engine's expected values should give. Seeded, so it always gives the same.
  function dice(type, chance, rate, seconds, armor, fights) {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, STEP = 0.05, every = Math.round(1 / (rate * STEP));
    const pass = a => 1 - 0.9 * Math.sqrt(Math.min(2700, a) / 2700), OFF = [0, 0.159, 0.293, 0.405, 0.5];
    let direct = 0, burn = 0;
    for (let k = 0; k < fights; k++) {
      let ends = [], until = -1, since = 0, n = 0;
      for (let i = 0; i < seconds / STEP; i++) {
        const t = i * STEP;
        while (ends.length && ends[0] <= t) ends.shift();
        if (until >= 0 && t >= until) { until = -1; n = 0; }
        const stacks = Math.min(10, ends.length), off = until >= 0 ? OFF[Math.min(4, Math.floor((t - since) / 0.5 + 1e-9))] : 0;
        const through = pass(armor * (1 - off) * (type === 'Corrosive' && stacks ? 1 - (0.2 + 0.06 * stacks) : 1));
        if (i % every === 0) {
          direct += 100 * through * (type === 'Viral' && stacks ? 2 + 0.25 * (stacks - 1) : 1);
          if (rnd() < chance) { if (type !== 'Heat') ends.push(t + (type === 'Corrosive' ? 8 : 6)); else { if (until < 0) since = t; until = t + 6; n++; } }
        }
        if (type === 'Heat' && until >= 0 && t >= since + 1) burn += (n * 50 + 0.5) * through * STEP;
      }
    }
    return { direct: direct / fights, burn: burn / fights };
  }
  T('a rare status counts as rarely as it lands: Viral, Corrosive and Heat at 5% to 30% a shot agree with fights played with dice', () =>
    [['Viral', 0.05, 2, 0], ['Viral', 0.2, 2, 0], ['Corrosive', 0.05, 2, 1500], ['Corrosive', 0.3, 4, 1500], ['Heat', 0.1, 2, 0], ['Heat', 0.3, 4, 1000]].every(([type, chance, rate, armor]) => {
      const d = dice(type, chance, rate, 60, armor, 300), e = play([status(type, chance, rate)], foe({ armor }), 60).dealt;
      return near(e.direct, d.direct, 0.08) && (type !== 'Heat' || near(e.Heat, d.burn, 0.12));
    }));
})(window.PantheonTest);
