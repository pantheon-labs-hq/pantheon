// Tests for the status simulation (app/js/engine/status.js, workshop R132).
// Golden values: the wiki's own worked examples (100 base damage, Serration +165%, faction +30%, crit multiplier 1.9).
'use strict';

(function (T) {
  const S = window.PantheonStatus, W = window.PantheonWeapon;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  // (s53) noOne: the wiki's element pages give these examples without the fixed 1 that its Damage/Calculation page adds to
  // every tick's seed; the tick with the 1 is tested in melee-facts.tests.js against that page's own examples.
  const ctx = { baseTotal: 100, damageBonus: 1.65, faction: 1.3, elementBonus: { Heat: 0.9 }, statusDamage: 0, critMult: 1.9, noOne: true };
  const plain = { Types: {} };
  const tm = (dt, type, cls) => W.typeMultiplier(dt, type, cls);
  // A simple weapon result: one damage type, 1 shot/s, no magazine.
  const weapon = (perType, statusChance, extra) => Object.assign({ perType, statusWeights: Object.fromEntries(Object.keys(perType).map(k => [k, perType[k] / Object.values(perType).reduce((a, b) => a + b, 0)])),
    statusChance, multishot: 1, fireRate: 1, critChance: 0, critMultiplier: 2, baseTotal: Object.values(perType).reduce((a, b) => a + b, 0), damageBonus: 0, statusDamage: 0, statusDuration: 0, elementBonus: {} }, extra || {});

  T('status: Slash bleed tick matches the wiki example (297.8202)', () => near(S.dotTick('Slash', ctx), 297.82025, 1e-6));
  T('status: Ash makes a bleed tick 25% harder and nothing else', () => near(S.dotTick('Slash', Object.assign({}, ctx, { bleedDamage: 0.25 })), 297.82025 * 1.25, 1e-6) && near(S.dotTick('Heat', Object.assign({}, ctx, { bleedDamage: 0.25 })), 808.369, 1e-5));
  T('status: Ash\'s passive reaches the weapon result, changes no arsenal number, and bleeds deal more over a fight', () => {
    const gun = { name: 'Test Slash Rifle', damagePerShot: [0, 0, 100], totalDamage: 100, criticalChance: 0, criticalMultiplier: 2, procChance: 0.5, fireRate: 1, productCategory: 'LongGuns', multishot: 1 };
    const plainR = W.computeWeapon({ weapon: gun, mods: [] }), ashR = W.computeWeapon({ weapon: gun, mods: [], framePassive: 'ash' });
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const a = S.simulate([plainR], big, plain, tm, { seconds: 30 }), b = S.simulate([ashR], big, plain, tm, { seconds: 30 });
    return near(ashR.bleedDamage, 0.25) && near(ashR.bleedDuration, 0.5) && !plainR.bleedDamage && near(ashR.perShot, plainR.perShot) && near(ashR.critChance, plainR.critChance) &&
      near(b.dealt.direct, a.dealt.direct) && b.dealt.Slash > a.dealt.Slash * 1.3;
  });
  T('status: Vauban\'s bonus counts twice on a bleed tick (wiki: 0.35 x 100 x 1.25 x 1.25), Garuda\'s once', () => {
    const bare = { baseTotal: 100, damageBonus: 0, faction: 1, elementBonus: {}, statusDamage: 0, critMult: 1, noOne: true };   // (the wiki's example, without the tick's fixed 1)
    return near(S.dotTick('Slash', bare), 35) && near(S.dotTick('Slash', Object.assign({}, bare, { finalMultiplier: 1.25, dotExtra: 0.25 })), 0.35 * 100 * 1.25 * 1.25) && near(S.dotTick('Slash', Object.assign({}, bare, { finalMultiplier: 2 })), 70);
  });
  T('status: Narin\'s Sangodae puts a Cold status on every projectile, whatever the status chance', () => {
    const gun = { name: 'Test Rifle', damagePerShot: [100, 0, 0], totalDamage: 100, criticalChance: 0, criticalMultiplier: 2, procChance: 0, fireRate: 2, productCategory: 'LongGuns', multishot: 1 };
    const plainR = W.computeWeapon({ weapon: gun, mods: [] }), narin = W.computeWeapon({ weapon: gun, mods: [], framePassive: 'narin', framePassiveActive: 1 }), idle = W.computeWeapon({ weapon: gun, mods: [], framePassive: 'narin' });
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const a = S.simulate([plainR], big, plain, tm, { seconds: 10 }), b = S.simulate([narin], big, plain, tm, { seconds: 10 });
    return !a.procsPerSecond.Cold && b.procsPerSecond.Cold > 0 && narin.forcedProcs.Cold === 1 && !plainR.forcedProcs.Cold && !idle.forcedProcs.Cold;
  });
  T('status: Hunter Munitions bleeds on crits; Internal Bleeding turns Impact statuses into bleeds, twice as often on a slow weapon', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const mk = (extra, mods) => W.computeWeapon({ weapon: Object.assign({ name: 'Test Impact Rifle', damagePerShot: [100, 0, 0], totalDamage: 100, criticalChance: 0.5, criticalMultiplier: 2, procChance: 0.5, fireRate: 4, productCategory: 'LongGuns', multishot: 1 }, extra), mods: mods.map(s => ({ mod: { name: 'M', compatName: 'Rifle', levelStats: [{ stats: [s] }] }, rank: 0 })) });
    const hm = '+30% chance to apply <DT_SLASH_COLOR> on Critical', ib = ' <DT_IMPACT_COLOR>Impact Status Effects have 35% chance to apply a <DT_SLASH_COLOR>Slash Status Effect (x2 when Fire Rate is below 2.5)';
    const run = r => S.simulate([r], big, plain, tm, { seconds: 10 }).procsPerSecond;
    const none = run(mk({}, [])), withHm = run(mk({}, [hm])), withIb = run(mk({}, [ib])), slowIb = run(mk({ fireRate: 2 }, [ib]));
    // 4 shots/s: crits 0.5 x 0.3 = 0.6 bleeds/s; Impact statuses 2/s x 0.35 = 0.7 bleeds/s; at 2 shots/s: 1/s x 0.7 = 0.7.
    return !none.Slash && near(withHm.Slash, 0.6, 1e-6) && near(withIb.Slash, 0.7, 1e-6) && near(slowIb.Slash, 0.7, 1e-6) && near(withIb.Impact, 2, 1e-6);
  });
  T('status: Heat tick matches the wiki example (808.3692)', () => near(S.dotTick('Heat', ctx), 808.369, 1e-5));
  T('status: Viral and Magnetic +100% then +25% per stack to +325%', () => S.viralMult(1) === 2 && near(S.viralMult(10), 4.25) && near(S.magneticMult(5), 3) && S.viralMult(0) === 1 && near(S.viralMult(12), 4.25));
  T('status: Corrosive strips 26% then 6% per stack to 80%', () => near(S.corrosiveStrip(1), 0.26) && near(S.corrosiveStrip(10), 0.8) && S.corrosiveStrip(0) === 0);
  T('status: Cold +0.1 crit multiplier then +0.05, +1.0 when frozen; Puncture +5% per stack to 25%', () => near(S.coldCrit(1), 0.1) && near(S.coldCrit(9), 0.5) && S.coldCrit(10) === 1 && near(S.punctureCrit(5), 0.25) && near(S.punctureCrit(7), 0.25));

  T('simulation: no status chance = direct damage only, time to kill = health / DPS', () => {
    const r = S.simulate([weapon({ Impact: 100 }, 0)], { faction: 'Grineer', health: 1000, shield: 0, armor: 0 }, plain, tm, { reload: false });
    return r.ttk !== null && Math.abs(r.ttk - 10) < 0.11 && r.statusShare === 0;
  });
  T('simulation: Slash procs add bleed damage on top of the hits, and kill faster', () => {
    const base = S.simulate([weapon({ Slash: 100 }, 0)], { faction: 'Grineer', health: 3000, shield: 0, armor: 0 }, plain, tm, {});
    const bleed = S.simulate([weapon({ Slash: 100 }, 1)], { faction: 'Grineer', health: 3000, shield: 0, armor: 0 }, plain, tm, {});
    return bleed.ttk < base.ttk && bleed.dealt.Slash > 0 && bleed.statusShare > 0.2;
  });
  T('simulation: Slash bleed ignores armour, Impact does not', () => {
    const tgt = () => ({ faction: 'Grineer', health: 1e9, shield: 0, armor: 2700 });
    const r = S.simulate([weapon({ Slash: 100 }, 1)], tgt(), plain, tm, { seconds: 10 });
    // 10% of direct damage gets through 2,700 armour; bleed gets through in full.
    return r.dealt.Slash > r.dealt.direct * 3;
  });
  T('simulation: Toxin ignores shields (health falls while shields stay)', () => {
    const r = S.simulate([weapon({ Toxin: 100 }, 1)], { faction: 'Corpus', health: 500, shield: 5000, armor: 0 }, plain, tm, {});
    return r.ttk !== null && r.timeline[r.timeline.length - 1].shield === 5000;
  });
  T('simulation: Viral stacks raise health damage (cap 10)', () => {
    const r = S.simulate([weapon({ Viral: 100, Impact: 100 }, 1)], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, plain, tm, { seconds: 20 });
    const last = r.timeline[r.timeline.length - 1];
    return last.Viral > 2.9 && last.Viral <= 10 + 1e-9;
  });
  T('simulation: Puncture stacks stop at 5', () => {
    const r = S.simulate([weapon({ Puncture: 100 }, 3)], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, plain, tm, { seconds: 20 });
    return Math.max(...r.timeline.map(s => s.Puncture || 0)) <= 5 + 1e-9 && r.timeline[r.timeline.length - 1].Puncture > 4.9;
  });
  T('simulation: Heat strips armour, so more damage gets through over time', () => {
    const plainRun = S.simulate([weapon({ Impact: 100 }, 0)], { faction: 'Grineer', health: 1e9, shield: 0, armor: 1000 }, plain, tm, { seconds: 10 });
    const heatRun = S.simulate([weapon({ Impact: 50, Heat: 50 }, 1)], { faction: 'Grineer', health: 1e9, shield: 0, armor: 1000 }, plain, tm, { seconds: 10 });
    return heatRun.dealt.direct > plainRun.dealt.direct && heatRun.dealt.Heat > 0;
  });
  T('simulation: reloads pause the damage (magazine 5, reload 5 s)', () => {
    const r = S.simulate([weapon({ Impact: 100 }, 0, { magazine: 5, reload: 5, fireRate: 5 })], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, plain, tm, { seconds: 6 });
    // 5 shots in the first second, then reloading for 5 s: about 500 damage.
    return Math.abs(r.dealt.direct - 500) < 30;
  });
  T('simulation: your share of weak point hits multiplies the direct hit', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const a = S.simulate([weapon({ Impact: 100 }, 0)], big, plain, tm, { reload: false, seconds: 5 });
    const b = S.simulate([Object.assign(weapon({ Impact: 100 }, 0), { aimFactor: 2.5 })], big, plain, tm, { reload: false, seconds: 5 });
    return a.dealt.direct > 0 && Math.abs(b.dealt.direct / a.dealt.direct - 2.5) < 1e-9;
  });
  T('simulation: Cascadia Empowered adds a flat hit per status; Encumber adds a second status drawn from 13 types; Cryogenic adds 3 Cold per Puncture status; a second strike is a hit of its own', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const run = extra => S.simulate([weapon({ Puncture: 100 }, 0.5, extra)], big, plain, tm, { reload: false, seconds: 10 });
    const none = run({}), emp = run({ ruleProcs: [{ stat: 'damageOnProc', value: 750 }] }), enc = run({ ruleProcs: [{ stat: 'procRandom', value: 0.26 }] });
    const cry = run({ ruleProcs: [{ stat: 'procOnProc', from: 'Puncture', type: 'Cold', value: 1, times: 3 }] }), twice = run({ strikeFactor: 1.5 });
    const empPerHit = (emp.dealt.direct - none.dealt.direct) / (none.procsPerSecond.Puncture * emp.seconds);
    // 0.5 Puncture statuses a second: Empowered 750 each (crits do not raise it; Puncture statuses raise the plain hit's crits, so a second strike gives a little over half more); Encumber 0.5 x 0.26 / 13 = 0.01 of each type.
    return near(none.procsPerSecond.Puncture, 0.5, 1e-6) && near(empPerHit, 750, 1e-6) && near(enc.procsPerSecond.Viral, 0.01, 1e-6) && near(enc.procsPerSecond.Puncture, 0.51, 1e-6) &&
      near(cry.procsPerSecond.Cold, 1.5, 1e-6) && near(twice.procsPerSecond.Puncture, 0.75, 1e-6) && twice.dealt.direct >= none.dealt.direct * 1.5;
  });
  T('simulation: armour taken off per hit (Shattering Impact) raises the damage that gets through; taking it all off equals no armour', () => {
    const armored = { faction: 'Grineer', health: 1e9, shield: 0, armor: 300 }, bare = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const run = (target, extra) => S.simulate([weapon({ Impact: 100 }, 0, extra)], target, plain, tm, { reload: false, seconds: 10 }).dealt.direct;
    const none = run(armored, {}), some = run(armored, { armorPerHit: 30 }), all = run(armored, { armorPerHit: 1e6 }), open = run(bare, {});
    return none < some && some < all && all <= open && all > open * 0.97;
  });
  T('simulation: a projectile\'s chance to explode adds its flat Blast hit, by its chance', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const run = (perType, extra) => S.simulate([weapon(perType, 0, extra)], big, plain, tm, { reload: false, seconds: 10 }).dealt.direct;
    const none = run({ Impact: 100 }, {}), boom = run({ Impact: 100 }, { ruleProcs: [{ stat: 'damageOnHit', type: 'Blast', value: 250, chance: 0.3 }] }), blast = run({ Blast: 75 }, {});
    return boom > none && near(boom - none, blast, 1e-6);
  });
  // Blast (wiki Blast Damage, read 2026-11-24): its example, 100 base with +55% faction, goes off for 0.3 x 100 x 1.55^2 = 72.075.
  T('status: a Blast detonation matches the wiki example (72.075) and no element mod raises it', () => {
    const bare = { baseTotal: 100, damageBonus: 0, faction: 1.55, elementBonus: { Blast: 0.9, Heat: 0.9 }, statusDamage: 0, critMult: 1 };
    return near(S.blastBurst(bare), 72.075) && near(S.blastBurst(Object.assign({}, bare, { faction: 1, damageBonus: 1.65, statusDamage: 0.5, critMult: 2 })), 0.3 * 265 * 1.5 * 2);
  });
  T('status: Blast stacks go off after 1.5 s each, or all ten at once (and are gone), and still go off at -100% status duration', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const slow = S.simulate([weapon({ Blast: 100 }, 1)], big, plain, tm, { seconds: 10 });       // 1 proc a second: never 10 at once
    const fast = S.simulate([weapon({ Blast: 100 }, 1, { fireRate: 20 })], big, plain, tm, { seconds: 1.4 }); // 1 proc a step: 28 procs, no fuse ends yet
    const none = S.simulate([weapon({ Blast: 100 }, 0)], big, plain, tm, { seconds: 10 });
    const short = S.simulate([weapon({ Blast: 100 }, 1, { statusDuration: -1 })], big, plain, tm, { seconds: 5 });
    // slow: procs from 0 to about 8.45 s have gone off by 10 s, 30 each.
    return slow.dealt.Blast > 30 * 8.3 && slow.dealt.Blast < 30 * 8.7 && 
      // (2026-12-27: ten stacks at once deal the target 30% each, as one by itself: two such detonations of 10 x 30. The
      // 300% each is for the enemies around it.)
      near(fast.dealt.Blast, 600, 1e-9) && none.dealt.Blast === 0 &&
      short.dealt.Blast > 30 * 4.8 && /10-stack/.test(slow.notModelled.join(' ')) && !/Blast and Radiation/.test(slow.notModelled.join(' '));
  });
  // (2026-12-26) What Tau on the enemy gives, with the wiki's own examples.
  T('status: the bench line for Tau: 210% is 315% at 5 stacks and 420% at 10, 108% is 151.2% at 4; shown at 10 for a weapon that deals Tau, at the stacks set for any, not otherwise; the fight counts the stacks set', () => {
    const row = { key: 'statusChance', value: 210, full: 300 }, tau = [{ types: [{ type: 'Tau', value: 27, full: 27 }] }], heat = [{ types: [{ type: 'Heat', value: 27, full: 27 }] }];
    const own = S.tauRow(row, tau, 0), set = S.tauRow(row, heat, 5), one = S.tauRow(row, tau, 1);
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, go = o => S.simulate([weapon({ Impact: 100 }, 0.3)], big, plain, tm, Object.assign({ seconds: 10 }, o)).procsPerSecond.Impact;
    return near(S.tauStatusChance(108, 4), 151.2, 1e-9) && near(S.tauStatusChance(210, 25), 420, 1e-9) && own.stacks === 10 && near(own.value, 420, 1e-9) && near(own.full, 600, 1e-9) &&
      near(set.value, 315, 1e-9) && set.label === 'Against Tau \u00d75' && one.stacks === 1 && S.tauRow(row, heat, 0) === null && S.tauRow({ key: 'critChance', value: 50 }, tau, 0) === null &&
      near(go({ tauStacks: 10 }) / go({}), 2, 1e-6) && near(go({ tauStacks: 0 }), go({}), 1e-12);
  });
  // (s57) Tau, Void and Magnetic's forced Electricity at shield break, from the wiki's pages (read 2026-12-03).
  T('status: Tau stacks raise later status chance by 10% of it each (10 stacks double it); Void deals nothing; Magnetic on breaking shields gives a forced Electricity of 3% of the shields per stack over 6 s', () => {
    const big = { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 };
    const plainOnly = S.simulate([weapon({ Impact: 100 }, 0.5)], big, plain, tm, { seconds: 10 });
    const withTau = S.simulate([weapon({ Impact: 100 }, 0.5, { forcedProcs: { Tau: 1 } })], big, plain, tm, { seconds: 10 });
    const voidOnly = S.simulate([weapon({ Impact: 100 }, 0, { forcedProcs: { Void: 1 } })], big, plain, tm, { seconds: 10 });
    const noVoid = S.simulate([weapon({ Impact: 100 }, 0)], big, plain, tm, { seconds: 10 });
    // Shields of 1,000: Magnetic forced each shot; the shields break within the fight and Electricity appears.
    const shielded = { faction: 'Grineer', health: 1e9, shield: 1000, armor: 0 };
    const mag = S.simulate([weapon({ Impact: 300 }, 0, { forcedProcs: { Magnetic: 1 } })], shielded, plain, tm, { seconds: 12 });
    const noMag = S.simulate([weapon({ Impact: 300 }, 0)], shielded, plain, tm, { seconds: 12 });
    return withTau.procsPerSecond.Impact > plainOnly.procsPerSecond.Impact * 1.3 && withTau.procsPerSecond.Impact <= plainOnly.procsPerSecond.Impact * 2 + 1e-9 &&
      near(voidOnly.total, noVoid.total, 1e-9) && voidOnly.procsPerSecond.Void > 0 && S.RULES.Tau.duration === 8 && S.RULES.Tau.cap === 10 &&
      mag.dealt.Electricity > 0 && noMag.dealt.Electricity === 0 && mag.dealt.Electricity <= 1000 * 0.3 + 1e-6;
  });
})(window.PantheonTest);
