// Tests for the damage check against outside sources (2026-12-27): worked examples and Simulacrum readings published by
// others, run through the engine. Sources, all read 2026-12-27: WARFRAME Wiki (Armor, Damage/Calculation, Enemy Level
// Scaling, Status Effect and the pages of the damage types) and Abacus Prime's guides (abacus.idalon.com: enemy armour,
// damage, critical hits, status effects, damage a second), which give readings of their own. Made-up weapons.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('damage sources: ' + name, fn);
  const S = window.PantheonStatus, W = window.PantheonWeapon, A = window.PantheonAttacks, P = window.PantheonPlanner;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps == null ? 1e-6 : eps) * Math.max(1, Math.abs(b));
  const tm = (dt, type, cls) => W.typeMultiplier(dt, type, cls), plain = { Types: {} };
  const big = { faction: 'Grineer', health: 1e12, shield: 0, armor: 0 };
  const mod = (name, stats, compatName) => ({ mod: { name, compatName: compatName || 'Rifle', levelStats: [{ stats }] }, rank: 0 });
  const gun = extra => Object.assign({ name: 'Test Rifle', damagePerShot: [0, 0, 100], totalDamage: 100, criticalChance: 0, criticalMultiplier: 2, procChance: 0, fireRate: 1, productCategory: 'LongGuns', multishot: 1 }, extra || {});
  const run = (weapon, mods, more) => W.computeWeapon(Object.assign({ weapon, mods: mods || [] }, more || {}));
  const fight = (r, target, seconds, dt) => S.simulate([r], target, dt || plain, tm, { seconds: seconds || 10, reload: false });
  const foe = (Faction, Health, Armor, Shield, BaseLevel) => ({ General: { Faction }, Stats: { Health, Armor, Shield, BaseLevel: BaseLevel || 1 } });

  // ---- armour ----
  T('armour stops 90% x sqrt(armour / 2,700): 200 is 24.5%, 675 is 45.0%, 1,350 is 63.6%, 2,000 is 77.5%, 2,700 and more 90%; none stops nothing', () =>
    [[200, 0.245], [675, 0.45], [1350, 0.636], [2000, 0.775], [2700, 0.9], [9000, 0.9], [0, 0]].every(([a, stops]) => Math.abs(1 - W.armorPasses(a) - stops) < 0.0006));
  T('strips against 2,700 armour: one Corrosive stack leaves 1,998 (77.4% stopped), Heat and 10 Corrosive stacks 270 (28.5%)', () =>
    Math.abs(1 - W.armorPasses(2700 * (1 - S.corrosiveStrip(1))) - 0.774) < 0.0006 && Math.abs(1 - W.armorPasses(2700 * 0.5 * (1 - S.corrosiveStrip(10))) - 0.285) < 0.0006);
  T('the fight uses the same armour as the hit: 675 armour lets 55% through in both', () => {
    const r = run(gun()), t = Object.assign({}, big, { armor: 675 });
    return near(fight(r, t).dealt.direct / fight(r, big).dealt.direct, 0.55) && near(W.versusTarget(r, t, plain, 0).armorFactor, 0.55) && near(W.hitNumbers(r, t, plain, 0).toHealth, 55);
  });

  // ---- enemy levels ----
  T('a Lancer (100 health, 100 armour) at level 50 has 5,845 health and 553 armour, at 100 29,449 and 1,355; 2,700 armour is reached near level 260', () => {
    const at = l => W.scaleEnemy(foe('Grineer', 100, 100, 0), l, false), a = at(50), b = at(100);
    return Math.round(a.health) === 5845 && a.armor === 553 && Math.round(b.health) === 29449 && b.armor === 1355 && at(255).armor < 2700 && at(270).armor === 2700;
  });
  T('each faction by its own curve, 199 levels up: Grineer and Scaldra x(1 + 10.7332 x 199^0.72), Corrupted and Anarchs ^0.685, Murmur, Sentients, Narmer and those with no faction ^0.5', () => {
    const at = f => W.scaleEnemy(foe(f, 1, 0, 0), 200, false).health, want = e => 1 + 10.7332 * Math.pow(199, e);
    return ['Grineer', 'Kuva Grineer', 'Scaldra'].every(f => near(at(f), want(0.72))) && ['Orokin', 'Corrupted', 'Anarchs'].every(f => near(at(f), want(0.685))) &&
      ['The Murmur', 'Sentient', 'Narmer', 'Unknown', ''].every(f => near(at(f), want(0.5))) && near(at('Corpus Amalgam'), 1 + 13.4165 * Math.pow(199, 0.55)) && near(at('Infested Deimos'), 1 + 16.0998 * Math.pow(199, 0.72));
  });
  T('shields too: Corpus 2 x ^0.76, Corrupted and Anarchs 2 x ^0.75, Techrot 3.5 x ^0.76, the rest 1.6 x ^0.75', () => {
    const at = f => W.scaleEnemy(foe(f, 1, 0, 1), 200, false).shield, want = (c, e) => 1 + c * Math.pow(199, e);
    return near(at('Corpus'), want(2, 0.76)) && near(at('Orokin'), want(2, 0.75)) && near(at('Anarchs'), want(2, 0.75)) && near(at('Techrot'), want(3.5, 0.76)) && near(at('Grineer'), want(1.6, 0.75)) && near(at('Sentient'), want(1.6, 0.75));
  });

  // ---- a whole hit ----
  T('rounding: 20 Impact, 30 Puncture, 50 Slash with Serration, +90% Toxin and +90% Cold is 49.69 + 82.81 + 132.5 + 480.31 Viral = 745.31; on a level 50 Lancer it deals 456', () => {
    const r = run(gun({ damagePerShot: [20, 30, 50] }), [mod('Serration', ['+165% Damage']), mod('T', ['+90% <DT_POISON_COLOR>Toxin']), mod('C', ['+90% <DT_FREEZE_COLOR>Cold'])]);
    const dt = { Types: { Impact: { Positives: ['Grineer'] } } }, lancer = W.scaleEnemy(foe('Grineer', 100, 100, 0), 50, false);
    return near(r.perType.Impact, 49.6875) && near(r.perType.Puncture, 82.8125) && near(r.perType.Slash, 132.5) && near(r.perType.Viral, 480.3125) && near(r.perShot, 745.3125) && Math.abs(W.versusTarget(r, lancer, dt, 0).perShotToHealth - 456) < 1;
  });
  T('a type rounded to nothing deals nothing and never lands its status (1.73 Impact of 173)', () => {
    const r = run(gun({ damagePerShot: [1.73, 15.57, 155.7], totalDamage: 173 }));
    return !(r.perType.Impact > 0) && !(r.statusWeights.Impact > 0) && r.statusWeights.Slash > 0;
  });
  T('a Nagantaka Prime with four mods and Valence Formation\'s Gas: 951.5 a hit (wiki, Damage/Calculation)', () => {
    const r = run(gun({ damagePerShot: [1.73, 15.57, 155.7], totalDamage: 173 }), [mod('Cryo', ['+90% <DT_FREEZE_COLOR>Cold']), mod('Malignant', ['+60% <DT_POISON_COLOR>Toxin']), mod('Hellfire', ['+90% <DT_FIRE_COLOR>Heat']), mod('Caliber', ['+120% <DT_PUNCTURE_COLOR>Puncture'])], { extraSum: { elemGas: 2 } });
    return near(r.perType.Gas, 346) && near(r.perType.Slash, 156.78125) && near(r.perType.Puncture, 32.4375) && near(r.perType.Heat, 156.78125) && near(r.perType.Viral, 259.5) && near(r.perShot, 951.5);
  });

  // ---- critical hits and weak points ----
  T('critical chance 250% at x3: every hit at least x5, half x7, x6 on average; a Gram with True Steel and Blood Rush at x7 combo has 69%', () => {
    const r = run(gun({ criticalChance: 2.5, criticalMultiplier: 3 })), rows = W.hitNumbers(r, big, plain, 0).rows, row = k => rows.find(x => x.key === k);
    const gram = W.computeWeapon({ weapon: { name: 'Test Gram', damagePerShot: [100, 0, 0], totalDamage: 100, criticalChance: 0.15, criticalMultiplier: 2, procChance: 0, fireRate: 1, productCategory: 'Melee', multishot: 1 },
      mods: [mod('True Steel', ['+120% Critical Chance'], 'Melee'), mod('Blood Rush', ['+40% Critical Chance stacks with Combo Multiplier'], 'Melee')], conditions: { comboMultiplier: 7 } });
    return near(row('body2').value, 500) && near(row('body2').chance, 0.5) && near(row('body3').value, 700) && near(row('body3').chance, 0.5) && near(r.avgCrit, 6) && near(gram.critChance, 0.69);
  });
  T('a yellow critical hit on a x3 head at x3: 18 times a plain body hit', () => {
    const r = run(gun({ criticalChance: 1, criticalMultiplier: 3 }), [], { conditions: { weakPointShare: 100, weakPointMultiplier: 3, weakPointHead: true } });
    return near(W.hitNumbers(r, big, plain, 0).rows.find(x => x.key === 'weak1').value, 1800);
  });

  // ---- status effects ----
  T('damage over time: a Tigris Prime bleed (195) ticks 68.6; an Arca Plasmor (600) with +90% Toxin 570.95, and 914.09 on a critical hit of 1.602', () => {
    const ctx = more => Object.assign({ damageBonus: 0, faction: 1, elementBonus: {}, statusDamage: 0, critMult: 1 }, more);
    const plasmor = more => ctx(Object.assign({ baseTotal: 600, elementBonus: { Toxin: 0.9 } }, more));
    return near(S.dotTick('Slash', ctx({ baseTotal: 195 })), 68.6) && near(S.dotTick('Toxin', plasmor()), 570.95) && near(S.dotTick('Toxin', plasmor({ critMult: 1.602 })), 914.09, 1e-5);
  });
  T('status damage raises the hit\'s share of a tick, not its fixed 1: 100 with +90% is (190 + 1) x 0.5', () =>
    near(S.dotTick('Heat', { baseTotal: 100, damageBonus: 0, faction: 1, elementBonus: {}, statusDamage: 0.9, critMult: 1 }), 95.5));
  T('an ability\'s elemental buff raises its element\'s ticks like an elemental mod, and no other\'s (wiki, Gas Damage: Valence Formation)', () => {
    const r = run(gun(), [], { extraSum: { elemGas: 1 } });
    return near(r.elementBonus.Gas, 1) && !r.elementBonus.Heat && !r.elementBonus.Toxin;
  });
  T('status chance past 100% lands more than one: 240% of 10 pellets a second is 24, in the planner as in the fight', () => {
    const r = Object.assign(run(gun({ multishot: 10 })), { statusChance: 2.4 });
    return near(P.procsPerSecond(r).Slash, 24) && near(fight(r, big).procsPerSecond.Slash, 24, 1e-3);
  });
  T('Cold: at 10 stacks the target is frozen for 3 s and takes no more; then 3 stacks are left. A critical body hit at x2 grows as read in the game: 533 at one stack, 597 at six, 762 frozen', () => {
    const cm = n => 2.0005 + S.coldCrit(n);
    // 10 forced Cold with the first shot, then none that count while it is frozen.
    const r = Object.assign(run(gun({ fireRate: 20, criticalChance: 1 })), { forcedProcs: { Cold: 10 } });
    const line = fight(r, big, 8).timeline, at = t => line.find(x => Math.abs(x.t - t) < 1e-6).Cold;
    const once = S.simulate([Object.assign(run(gun({ fireRate: 1, damagePerShot: [0, 0, 100] })), { forcedProcs: { Cold: 10 }, magazine: 1, reload: 60 })], big, plain, tm, { seconds: 20 }).timeline;
    const late = t => (once.find(x => Math.abs(x.t - t) < 1e-6) || {}).Cold;
    return Math.abs(533 * cm(6) / cm(1) - 597) < 1.5 && Math.abs(533 * cm(10) / cm(1) - 762) < 1.5 && at(1) === 10 && at(2.5) === 10 && late(1) > 0;
  });
  T('Cold\'s bonus is doubled on a head with the rest of the critical multiplier: head hits go 3,200 to 4,571 from one stack to frozen, as the body\'s 533 to 762', () => {
    const base = run(gun({ fireRate: 20, criticalChance: 1 }), [], { conditions: { weakPointShare: 100, weakPointMultiplier: 3, weakPointHead: true } });
    // Frozen from the first step on, so all but the first of 60 steps hit at x(2 + 1), doubled to x6, against x4.
    const cold = fight(Object.assign({}, base, { forcedProcs: { Cold: 10 } }), big, 3).dealt.direct, bare = fight(base, big, 3).dealt.direct;
    return Math.abs(cold / bare - (1 + 59 * 1.5) / 60) < 0.02 && Math.abs(4571 / 3200 - 762 / 533) < 0.002;
  });
  T('the Vigilante set\'s chance of a tier more counts in the fight as in the figures', () => {
    const r = Object.assign(run(gun({ criticalChance: 0.5 })), { vigilante: 0.3 });
    return near(fight(r, big).dealt.direct / fight(run(gun({ criticalChance: 0 })), big).dealt.direct, 1 + (0.5 + 0.3 * 0.5) * 1);
  });

  // ---- a second hit ----
  T('an extra hit is a hit of its own: Toxic Lash on 100 damage with +90% Toxin is 57 and always lands a status that ticks for 57 x 0.5 x 1.9 (wiki, Extra Hit: 54.15, before the tick\'s fixed 1)', () => {
    const lash = more => run(gun({ damagePerShot: [0, 0, 100] }), [mod('Clip', ['+90% <DT_POISON_COLOR>Toxin'])], { extraSum: Object.assign({ extraToxin: 0.3, extraSureToxin: 1 }, more) });
    const r = lash(), x = r.extraHits[0], f = fight(Object.assign({}, r, { fireRate: 20, magazine: 1, reload: 60 }), big, 20), once = S.simulate([Object.assign({}, r, { fireRate: 20, magazine: 1, reload: 60 })], big, plain, tm, { seconds: 20 });
    // (One shot in 20 s: six ticks of (57.1875 + 1) x 0.5 x 1.9; the hit's Toxin is rounded to 29/32.)
    return r.extraHits.length === 1 && near(x.damage, 190.625 * 0.3) && near(once.dealt.Toxin, 6 * (190.625 * 0.3 + 1) * 0.5 * 1.9, 0.02) && f.procsPerSecond.Toxin > 19;
  });
  T('an extra hit leaves the weapon\'s own statuses their chances and rolls its own (Xata\'s Whisper: Void)', () => {
    const a = run(gun({ procChance: 0.5 })), b = run(gun({ procChance: 0.5 }), [], { extraSum: { extraVoid: 0.26 } });
    const pa = fight(a, big).procsPerSecond, pb = fight(b, big).procsPerSecond, plan = P.procsPerSecond(b);
    return near(pa.Slash, pb.Slash) && near(pb.Void, pb.Slash) && near(plan.Void, 0.5) && near(plan.Slash, 0.5) && near(b.perShot, 126);
  });
  T('a faction bonus counts twice on an extra hit, in the figures, the fight and the hit check, which gives it a number of its own', () => {
    const r = Object.assign(run(gun(), [], { extraSum: { extraVoid: 0.5 } }), { factions: { Grineer: 1.3 } }), want = 130 + 50 * 1.69;
    const h = W.hitNumbers(r, big, plain, 0), row = k => h.rows.find(x => x.key === k);
    return near(W.versusTarget(r, big, plain, 0).perShotToHealth, want) && near(row('body0').value, 130) && near(row('extraVoid0').value, 50 * 1.69) &&
      near(S.simulate([r], big, plain, tm, { seconds: 10, reload: false, bane: 1.3 }).dealt.direct / fight(r, big).dealt.direct, want / 150);
  });
  T('a faction bonus counts three times on the damage over time an extra hit starts (wiki, Extra Hit)', () => {
    const r = Object.assign(run(gun({ damagePerShot: [0, 0, 1e6] }), [], { extraSum: { extraToxin: 0.3, extraSureToxin: 1 } }), { factions: { Grineer: 1.3 }, statusChance: 0 });
    const at = bane => S.simulate([r], big, plain, tm, { seconds: 10, reload: false, bane }).dealt.Toxin;
    return Math.abs(at(1.3) / at(1) - Math.pow(1.3, 3)) < 1e-4;
  });

  // ---- shields ----
  T('Toxin goes past an enemy\'s shields, in the time to kill and the hit check too', () => {
    const tox = Object.assign(run(gun()), { perType: { Toxin: 100 } }), half = Object.assign(run(gun()), { perType: { Toxin: 50, Slash: 50 } });
    const t = { faction: 'Corpus', health: 1000, shield: 5000, armor: 0 };
    // Half and half: 50 a second past the shields, which would take 100 s, so the health is gone after 20 s.
    return near(W.versusTarget(tox, t, plain, 0).ttk, 10) && near(W.versusTarget(half, t, plain, 0).ttk, 20) && W.hitNumbers(tox, t, plain, 0).toShield === 0 &&
      // Shields of 500 are gone after 10 s, 500 of the health with them; the rest takes 5 s at 100 a second.
      near(W.versusTarget(half, Object.assign({}, t, { shield: 500 }), plain, 0).ttk, 15);
  });
  T('the shield gate: the hit that breaks the shields passes 5% of its rest to health, so shields and health never share a heavy attack', () => {
    const t = { health: 1000, shield: 100 };
    // 5,000 on 100 shields leaves 4,900, 245 of it on health: 755 left, one more hit. With no shields: one.
    return W.hitsToKill(t, 5000, 5000, 0) === 2 && W.hitsToKill({ health: 1000, shield: 0 }, 5000, 5000, 0) === 1 && W.hitsToKill({ health: 200, shield: 100 }, 5000, 5000, 0) === 1 &&
      // All of it Toxin: the shields do not matter.
      W.hitsToKill(t, 5000, 0, 5000) === 1;
  });
  T('the shield gate in the fight: one hit of 5,000 leaves 755 of 1,000 health behind 100 shields; every hit on a weak point passes in full', () => {
    const shot = (r, health) => S.simulate([Object.assign(r, { fireRate: 20, magazine: 1, reload: 60 })], { faction: 'Corpus', health, shield: 100, armor: 0 }, plain, tm, { seconds: 1 });
    const body = shot(Object.assign(run(gun()), { perType: { Slash: 5000 } }), 1000);
    const head = shot(Object.assign(run(gun(), [], { conditions: { weakPointShare: 100, weakPointMultiplier: 1, weakPointHead: false } }), { perType: { Slash: 5000 } }), 1000);
    return near(body.timeline[body.timeline.length - 1].health, 755) && head.ttk !== null;
  });

  // ---- damage a second ----
  T('400 a shot at 8.75 a second, 45 rounds and a 2 s reload: 3,500 a second, 2,520 with reloads (72%)', () => {
    const r = run(gun({ damagePerShot: [0, 0, 400], totalDamage: 400, fireRate: 8.75, magazineSize: 45, reloadTime: 2 }));
    return near(r.burstDps, 3500) && near(r.sustainedDps, 2520);
  });
  T('a mode of several attacks passes Toxin past shields as one attack does', () => {
    const part = perType => ({ name: 'x', result: Object.assign(run(gun()), { perType }) }), t = { faction: 'Corpus', health: 1000, shield: 5000, armor: 0 };
    return near(A.versusMode(W.versusTarget, { attacks: [part({ Toxin: 60 }), part({ Slash: 40 })] }, t, plain, 0).ttk, 1000 / 60);
  });
})(window.PantheonTest);
