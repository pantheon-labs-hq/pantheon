// Tests for wave E round 3 and wave G [53] (2026-12-18): the hit formula leftovers (a burst weapon's shot rate by the
// wiki's Fire Rate page, spool-up from each weapon's page, the critical multiplier's steps, weak points) and the
// companion claw mods and postures (app/js/engine/weapon.js, status.js), each against a number worked out by hand from
// the wiki page named. The mod words are written the way DE's game data has them; the weapons are made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('round 3: ' + name, fn);
  const W = window.PantheonWeapon, ST = window.PantheonStatus;
  const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);
  const mod = (name, stats, more) => Object.assign({ name, uniqueName: '/Test/' + name.replace(/\W/g, ''), compatName: 'Claws', levelStats: [{ stats: [].concat(stats) }] }, more || {});
  const gun = more => Object.assign({ name: 'Test Rifle', uniqueName: '/t/TestRifle', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 }, more || {});
  // A beast's claws as PantheonCompanion.clawsRecord makes them: 200 Slash and 50 Toxin, one attack a second.
  const claws = more => Object.assign({ name: 'Test Kubrow claws', uniqueName: '/t/TestKubrow#claws', productCategory: 'Melee', damagePerShot: (() => { const d = new Array(20).fill(0); d[W.TYPES.indexOf('Slash')] = 200; d[W.TYPES.indexOf('Toxin')] = 50; return d; })(), totalDamage: 250,
    criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, claws: { of: '/t/TestKubrow', compats: ['Claws', 'Kubrow Claws', 'Helminth Claws'] } }, more || {});
  const fit = (w, mods, more) => W.computeWeapon(Object.assign({ weapon: w, mods: mods.map(m => ({ mod: m, rank: 0 })), conditions: {} }, more || {}));
  const procs = (r, type) => ST.simulate([r], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, { Types: {} }, W.typeMultiplier, { seconds: 10 }).procsPerSecond[type] || 0;

  // ---- Burst weapons ----
  T('a burst weapon fires at the wiki\'s rate: 3 / (1/5 + 2 x 0.061) = 9.32 a second (Burston), not the game data\'s 7.83', () => {
    W.useRateFacts({ data: { '/t/TestBurst': { name: 'Test Burst', burst: { count: 3, delay: 0.061, rate: 5 } } } });
    try {
      const w = gun({ name: 'Test Burst', uniqueName: '/t/TestBurst', trigger: 'Burst', burstRate: 5, fireRate: 7.83 });
      const r = W.computeWeapon({ weapon: w, mods: [], conditions: {} });
      return near(r.fireRate, 9.3167701, 1e-6) && near(r.arsenalFireRate, 5) && near(r.burstShotRate, r.fireRate);
    } finally { W.useRateFacts({}); }
  });
  T('a burst weapon: +100% fire rate halves both the wait and the delay (18.63 a second); -20% leaves the delay alone: 3 / (1/4 + 0.122) = 8.06', () => {
    W.useRateFacts({ data: { '/t/TestBurst': { name: 'Test Burst', burst: { count: 3, delay: 0.061, rate: 5 } } } });
    try {
      const w = gun({ name: 'Test Burst', uniqueName: '/t/TestBurst', trigger: 'Burst', burstRate: 5, fireRate: 7.83 });
      const at = pct => W.computeWeapon({ weapon: w, mods: [{ mod: mod('Test Speed', (pct > 0 ? '+' : '') + pct + '% Fire Rate', { compatName: 'Rifle' }), rank: 0 }], conditions: {} }).fireRate;
      return near(at(100), 18.6335404, 1e-6) && near(at(-20), 8.0645161, 1e-6);
    } finally { W.useRateFacts({}); }
  });
  T('a burst weapon with no row in the wiki\'s table keeps the game data\'s rate', () =>
    near(W.computeWeapon({ weapon: gun({ name: 'Other Burst', uniqueName: '/t/Other', trigger: 'Burst', burstRate: 5, fireRate: 7.83 }), mods: [], conditions: {} }).fireRate, 7.83));

  // ---- Spool-up ----
  T('spool-up (Soma: 6 shots, from 25%, +15% a shot): a 100-round magazine at 10 a second averages 100 / (11.92 + 94) x 10 = 9.44', () => {
    const r = W.computeWeapon({ weapon: gun({ name: 'Soma', fireRate: 10, magazineSize: 100 }), mods: [], conditions: {} });
    return near(r.fireRate, 9.4408003, 1e-5) && r.spool && r.spool.shots === 6 && near(r.arsenalFireRate, 10);
  });
  T('spool-up past 100% is held at 100% (Gorgon: 9 shots from 20%, +10.667%): a 9-round magazine averages 9 / 18.81 = 0.478 of the rate', () =>
    near(W.computeWeapon({ weapon: gun({ name: 'Gorgon', fireRate: 1, magazineSize: 9 }), mods: [], conditions: {} }).fireRate, 0.4784876, 1e-5));
  T('spool-up: a Kuva form takes its plain one\'s row; a weapon with none has no spool', () =>
    !!W.computeWeapon({ weapon: gun({ name: 'Kuva Soma' }), mods: [], conditions: {} }).spool && W.computeWeapon({ weapon: gun(), mods: [], conditions: {} }).spool === null && Object.keys(W.SPOOL).length === 12);

  // ---- The critical multiplier and weak points (already the wiki's; checked again) ----
  T('the critical multiplier in the game\'s steps of 32/4095: 1.6 becomes 205 steps, 1.60195, and 2 becomes 256 steps, 2.00049 (wiki Critical Hit)', () => near(W.quantCritMultiplier(1.6), 205 * 32 / 4095) && near(W.quantCritMultiplier(2), 256 * 32 / 4095));
  T('a weak point head: (3 + 1.5 x (3.5 + 0.75)) = 9.375 x the hit (wiki Enemy Body Parts)', () => {
    const wp = mod('Test Acuity', '+350% Weak Point Damage', { compatName: 'Rifle' }), wp2 = mod('Test Sharpshooter', '+75% Weak Point Damage', { compatName: 'Rifle' });
    const base = fit(gun(), []), r = fit(gun(), [wp, wp2], { conditions: { weakPointShare: 100, weakPointHead: true } });
    return near(r.weak.multiplier, 9.375) && near(r.weak.hit, r.perShot * 9.375) && near(base.weak.multiplier, 3);
  });

  // ---- Claw mods ----
  T('Brute Conditioning: +385% damage and the claws\' own Slash all Impact: 200 (203.125 in the game\'s 1/32 steps of 250) x 4.85 = 985.2 Impact, no Slash', () => {
    const r = fit(claws(), [mod('Brute Conditioning', ['+385% Melee Damage', 'Convert all base Physical Damage to <DT_IMPACT_COLOR>Impact Damage'])]);
    return near(r.perType.Impact, 203.125 * 4.85, 1e-6) && !(r.perType.Slash > 0) && r.convertPhysical === 'Impact';
  });
  T('Burning Claws: +330% Heat, and the claws\' Toxin becomes Heat too: 3.3 x 250 + 50 = 875 Heat, no Toxin; +330% status chance', () => {
    const r = fit(claws(), [mod('Burning Claws', ['+330% <DT_FIRE_COLOR>Heat', '+330% Status Chance', 'Converts all elemental damage from these claws to <DT_FIRE_COLOR>Heat damage'])]);
    return near(r.perType.Heat, 875, 10) && !(r.perType.Toxin > 0) && near(r.statusChance, 0.43);
  });
  T('Bell Ringer: 4 Impact statuses with every attack: 4 more a second at one attack a second', () => {
    const r = fit(claws(), [mod('Bell Ringer', 'Melee attacks knock down enemies and apply +4 <DT_IMPACT_COLOR>Impact Status Effects')]);
    return near(procs(r, 'Impact') - procs(fit(claws(), []), 'Impact'), 4, 1e-3);
  });
  T('Magnetic Strike: a Magnetic status with each Impact status: with Bell Ringer, 4 more Magnetic a second', () => {
    const bell = mod('Bell Ringer', 'Melee attacks knock down enemies and apply +4 <DT_IMPACT_COLOR>Impact Status Effects');
    const ms = mod('Magnetic Strike', '100% Chance to apply a <DT_MAGNETIC_COLOR>Magnetic status effect when inflicting an <DT_IMPACT_COLOR>Impact status effect');
    return procs(fit(claws(), [bell, ms]), 'Magnetic') - procs(fit(claws(), [bell]), 'Magnetic') >= 4 - 1e-3;
  });
  T('Hunter Synergy: 30% of the primary\'s 60% critical chance added: 20% + 18% = 38%; with no primary given it waits for one', () => {
    const hs = mod('Hunter Synergy', '+30% Primary Weapon Critical Chance added to Companion');
    const r = fit(claws(), [hs], { primaryStats: { critChance: 0.6, statusChance: 0 } }), none = fit(claws(), [hs]);
    return near(r.critChance, 0.38) && near(none.critChance, 0.2) && none.needsPrimary.join() === 'Hunter Synergy';
  });
  T('Mecha Overdrive: 60% of the primary\'s 50% status chance added (10% + 30% = 40%), +90% status duration', () => {
    const r = fit(claws(), [mod('Mecha Overdrive', ['+60% Primary Weapon Status Chance added to Companion', '+90% Status Duration'], { compatName: 'Kubrow Claws' })], { primaryStats: { critChance: 0, statusChance: 0.5 } });
    return near(r.statusChance, 0.4) && near(r.statusDuration, 0.9);
  });
  T('Strain Fever: +40% damage a cyst, 8 cysts when its condition is on: the hit x (1 + 3.2) = 4.2', () => {
    const sf = mod('Strain Fever', 'Helminth Charger gains +40% Damage per Cyst.', { compatName: 'Helminth Claws' });
    const on = fit(claws(), [sf], { conditions: { triggered: true } }), off = fit(claws(), [sf]);
    return near(on.perShot / off.perShot, 4.2, 1e-3) && near(off.perShot, fit(claws(), []).perShot);
  });
  T('Cull the Weak: non-critical hits deal +240%: with 20% critical chance at x2, the average hit is 1 + 0.2 + 2.4 x 0.8 = 3.12 x', () => {
    const r = fit(claws(), [mod('Cull the Weak', ['+60% Melee Damage per Status Type affecting the target', 'Non-Critical hits deal +240% damage'])]);
    return near(r.avgCrit, 3.12) && near(r.nonCritDamage, 2.4);
  });
  T('Persistent Posture: +40% Impact like an Impact mod; Frenzied Posture: +80% status duration', () => {
    const imp = claws({ damagePerShot: (() => { const d = new Array(20).fill(0); d[0] = 100; return d; })(), totalDamage: 100 });
    const r = fit(imp, [mod('Persistent Posture', 'The companion will pick a target and then attack it relentlessly. +40% Impact Damage', { type: 'STANCE' })]);
    const f = fit(claws(), [mod('Frenzied Posture', 'The companion prefers to change its target after each attack. +80% Status Duration', { type: 'STANCE' })]);
    return near(r.perType.Impact, 140, 2) && near(f.statusDuration, 0.8);
  });
  T('the claw mods and postures in the audit: Assassin Posture said in words, Elusive and Balanced handling, Bloodthirst handling, the rest counted', () =>
    W.auditMod(mod('Assassin Posture', 'The companion will prioritize Eximus and other high-ranking enemies. +300% Overguard Damage')).verdict === 'not counted' &&
    W.auditMod(mod('Assassin Posture', 'The companion will prioritize Eximus and other high-ranking enemies. +300% Overguard Damage')).lines.every(l => l.how === 'not worked out') &&
    ['The companion will avoid attacking. +50% Evasion', 'The companion acts freely as they see fit. Staggers enemies within 2m while moving.', '100 health stolen each hit per stack of <DT_SLASH_COLOR>Slash.']
      .every(t => W.auditMod(mod('Test', t)).verdict === 'handling') &&
    W.auditMod(mod('Shocking Claws', ['+330% <DT_ELECTRICITY_COLOR>Electricity', '+330% Status Chance', 'Converts all elemental damage from these claws to <DT_ELECTRICITY_COLOR>Electricity damage'])).verdict === 'counted');
  T('a beast\'s claws take Claws mods and their kind\'s, no arcane (the melee planner offers them)', () =>
    W.modFits(mod('Maul', '+330% Melee Damage'), claws()) && !W.modFits(mod('Pressure Point', '+120% Melee Damage', { compatName: 'Melee' }), claws()) && !W.arcaneFits({ name: 'Melee Influence', levelStats: [{ stats: ['x'] }] }, claws()));
})(window.PantheonTest);
