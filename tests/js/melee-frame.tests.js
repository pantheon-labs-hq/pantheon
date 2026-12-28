// Golden-value tests for melee combo, heavy attacks and Warframe arcanes (app/js/engine/weapon.js).
// Weapons and mod/arcane text copied from DE's exports (build 2026.10.28). Rules: wiki Melee, Melee Combo,
// Blood Rush, Weeping Wounds, Arcane Avenger/Fury/Acceleration (read 2026-11-21); worked by hand below.
'use strict';

(function (T) {
  const W = window.PantheonWeapon;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const mod = (name, stats) => ({ name, compatName: 'Melee', levelStats: [{ stats }] });
  const arcane = (name, folder, stats) => ({ name, uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/' + folder + '/' + name.replace(/ /g, ''), levelStats: [{ stats }] });

  // Fragor: quantized Impact 137.5 + Puncture 31.25 + Slash 31.25 = 200 (140 -> 22/32, 30 -> 5/32).
  const fragor = { name: 'Fragor', uniqueName: '/Lotus/Weapons/Tenno/Melee/Hammer/HammerWeapon', damagePerShot: [140, 30.000002, 29.999996, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 200, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.10000002, fireRate: 0.83333337, productCategory: 'Melee', heavyAttackDamage: 1200, windUp: 1.2 };
  const skana = { name: 'Skana', uniqueName: '/Lotus/Weapons/Tenno/Melee/LongSword/LongSword', damagePerShot: [18, 18, 84, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 120, criticalChance: 0.050000001, criticalMultiplier: 1.5, procChance: 0.15999997, fireRate: 0.83333337, productCategory: 'Melee', heavyAttackDamage: 600, windUp: 0.60000002 };
  const braton = { name: 'Braton', uniqueName: '/Lotus/Weapons/Tenno/Rifle/Rifle', damagePerShot: [7.9200001, 7.9200001, 8.1599998, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 24, criticalChance: 0.12, criticalMultiplier: 1.6, procChance: 0.060000002, fireRate: 8.75, productCategory: 'LongGuns', magazineSize: 45, reloadTime: 2, multishot: 1 };
  const hek = { name: 'Hek', uniqueName: '/Lotus/Weapons/Tenno/Shotgun/QuadShotgun', productCategory: 'LongGuns', damagePerShot: [1, 1, 1], totalDamage: 3 };
  const lex = { name: 'Lex', uniqueName: '/Lotus/Weapons/Tenno/Pistol/HeavyPistol', productCategory: 'Pistols', damagePerShot: [13, 104, 13], totalDamage: 130 };

  const pressurePoint = mod('Pressure Point', ['+120% Melee Damage']);
  const trueSteel = mod('True Steel', ['+120% Critical Chance (x2 for Heavy Attacks)']);
  const bloodRush = mod('Blood Rush', ['+40% Critical Chance stacks with Combo Multiplier']);
  const weepingWounds = mod('Weeping Wounds', ['+40% Status Chance per Combo Multiplier']);
  const killingBlow = mod('Killing Blow', ['+120% Melee Damage on Heavy Attack', '+60% Heavy Attack Wind Up Speed']);
  const reflexCoil = mod('Reflex Coil', ['+60% Heavy Attack Efficiency']);
  const galvReflex = mod('Galvanized Reflex', ['+50% Heavy Attack Efficiency', 'On Melee Kill:\r\n+20 Initial Combo for 20s. Stacks up to 4x.']);
  const fortyEfficiency = mod('Test efficiency', ['+40% Heavy Attack Efficiency']);

  const avenger = arcane('Arcane Avenger', 'Defensive', ['On Damaged:\r\n21% chance for +45% Critical Chance for 12s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const fury = arcane('Arcane Fury', 'Offensive', ['On Critical Hit:\r\n60% chance for +180% Melee Damage to Melee Weapons for 18s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const acceleration = arcane('Arcane Acceleration', 'Offensive', ['On Critical Hit:\r\n30% chance for +90% Fire Rate to Primary Weapons (Excludes Shotguns) for 9s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const velocity = arcane('Arcane Velocity', 'Offensive', ['On Critical Hit:\r\n90% chance for +120% Fire Rate to Pistols for 9s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const arachne = arcane('Arcane Arachne', 'Utility', ['On Wall Latch:\r\n+150% Damage to Primary and Secondary weapons for 30s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const primaryCharger = arcane('Arcane Primary Charger', 'Offensive', ['On Melee Kill:\r\n30% chance for +300% Primary Weapon Damage for 12s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const guardian = arcane('Arcane Guardian', 'Defensive', ['On Damaged:\r\n15% chance for +900 Armor for 20s\r\n+1 Arcane Revive', '+1 Arcane Revive']);
  const merciless = { name: 'Primary Merciless', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill', levelStats: [{ stats: ['On Kill:\r\n+30% Damage for 4s. Stacks up to 12x.'] }] };

  const run = (weapon, mods, extra) => W.computeWeapon(Object.assign({ weapon, mods: mods.map(m => ({ mod: m, rank: 0 })) }, extra || {}));

  // --- combo and Blood Rush / Weeping Wounds ---
  T('Blood Rush: wiki example 20% x [1 + 1.2 + 0.4 x (4 - 1)] = 68%', () => near(run(fragor, [trueSteel, bloodRush], { conditions: { comboMultiplier: 4 } }).critChance, 0.68));
  T('Blood Rush does nothing at combo x1', () => near(run(fragor, [trueSteel, bloodRush], { conditions: { comboMultiplier: 1 } }).critChance, 0.44));
  T('Weeping Wounds at x12: 16% x (1 + 0.4 x 11) = 86.4%', () => near(run(skana, [weepingWounds], { conditions: { comboMultiplier: 12 } }).statusChance, 0.15999997 * 5.4));
  T('combo does not multiply normal hits', () => near(run(fragor, [pressurePoint], { conditions: { comboMultiplier: 12 } }).perShot, 440));
  T('combo is ignored for guns (Blood Rush adds nothing without combo)', () => near(run(braton, [bloodRush], { conditions: { comboMultiplier: 12 } }).critChance, 0.12));

  // --- heavy attacks ---
  T('heavy: Fragor x6, Pressure Point + Killing Blow add, x7 combo = 200 x 3.4 x 6 x 7 = 28,560', () => {
    const h = run(fragor, [pressurePoint, killingBlow], { conditions: { comboMultiplier: 7 } }).heavy;
    return near(h.multiplier, 6) && near(h.perHit, 28560);
  });
  T('heavy at combo x1 is just base x heavy multiplier', () => near(run(fragor, [], {}).heavy.perHit, 1200));
  T('heavy crit: True Steel counts twice, Blood Rush per combo (0.2 x (1 + 2.4 + 1.2) = 92%)', () => {
    const r = run(fragor, [trueSteel, bloodRush], { conditions: { comboMultiplier: 4 } });
    return near(r.heavy.critChance, 0.92) && near(r.critChance, 0.68) && near(r.heavy.avgCrit, 1.92);
  });
  T('heavy wind-up: 1.2 s / (1 + 0.6) = 0.75 s (assumed form)', () => near(run(fragor, [killingBlow], {}).heavy.windUp, 0.75));
  T('Heavy Attack Efficiency: wiki example 40% at x9 (160 hits) keeps 64 -> x4', () => run(fragor, [fortyEfficiency], { conditions: { comboMultiplier: 9 } }).heavy.comboAfter === 4);
  T('Heavy Attack Efficiency caps at 90% (60% + 50%)', () => {
    const h = run(fragor, [reflexCoil, galvReflex], { conditions: { comboMultiplier: 9 } }).heavy;
    return near(h.efficiency, 0.9) && h.comboAfter === 8;
  });
  T('guns have no heavy attack', () => run(braton, [], {}).heavy === null);
  T('heavy vs target: whole hits to kill', () => {
    const r = run(fragor, [pressurePoint], { conditions: { comboMultiplier: 1 } });
    const v = W.versusTarget(r, { faction: 'Tenno', health: 10000, shield: 0, armor: 0 }, { Types: {} }, 0);
    // 1,200 x 2.2 = 2,640 x avg crit 1.2 = 3,168 per heavy -> 10,000 / 3,168 = 3.16 -> 4 hits.
    return near(v.heavyToHealth, 3168) && v.heavyHits === 4;
  });

  // --- Warframe arcanes ---
  T('Arcane Avenger adds 45 points after mods (12% -> 57%)', () => near(run(braton, [], { frameArcanes: [{ mod: avenger, rank: 0, active: true }] }).critChance, 0.12 + 0.45));
  T('Arcane Avenger switched off adds nothing', () => near(run(braton, [], { frameArcanes: [{ mod: avenger, rank: 0, active: false }] }).critChance, 0.12));
  T('Arcane Fury +180% adds to Pressure Point (200 x 4 = 800)', () => near(run(fragor, [pressurePoint], { frameArcanes: [null, { mod: fury, rank: 0, active: true }] }).perShot, 800));
  T('Arcane Acceleration +90% fire rate on Braton', () => near(run(braton, [], { frameArcanes: [{ mod: acceleration, rank: 0, active: true }] }).fireRate, 8.75 * 1.9));
  T('Warframe arcanes fit by the weapon type their text names', () =>
    W.frameArcaneFits(acceleration, braton) && !W.frameArcaneFits(acceleration, hek) && W.frameArcaneFits(velocity, lex) && !W.frameArcaneFits(velocity, braton) &&
    W.frameArcaneFits(fury, fragor) && !W.frameArcaneFits(fury, braton) && W.frameArcaneFits(arachne, braton) && W.frameArcaneFits(arachne, lex) && !W.frameArcaneFits(arachne, fragor) &&
    W.frameArcaneFits(primaryCharger, braton) && W.frameArcaneFits(avenger, fragor) && !W.frameArcaneFits(guardian, braton) && !W.frameArcaneFits(merciless, braton));
  T('a Warframe arcane listed without any rank fits no weapon and breaks nothing',
    () => W.frameArcaneFits({ ...avenger, levelStats: [] }, braton) === false);
  T('Arcane Hot Shot: a Warframe arcane for every weapon, 6% critical chance x 50 stacks (12% x (1 + 3) = 48%)', () => {
    const hot = { name: 'Arcane Hot Shot', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/AbilityHeatProcsGiveCritChance', levelStats: [{ stats: ['Gain 6% weapon Critical Chance for 10s, when using abilities to inflict <DT_FIRE_COLOR>Heat Status effect on enemies. Maximum 50x stacks.\r\n+1 Arcane Revive', '+1 Arcane Revive'] }] };
    return W.frameArcaneFits(hot, braton) && W.frameArcaneFits(hot, lex) && W.frameArcaneFits(hot, fragor) && W.frameArcaneFits(hot, hek) && !W.arcaneFits(hot, lex) &&
      near(run(braton, [], { frameArcanes: [{ mod: hot, rank: 0, active: true }] }).critChance, 0.12 * 4) && near(run(braton, [], { frameArcanes: [{ mod: hot, rank: 0, active: false }] }).critChance, 0.12);
  });
  T('Arcane Crepuscular: every weapon; a flat +3x on the modded critical multiplier at the top rank, +0.5x at rank 0 (the text rounds it to +1x)', () => {
    const line = (s, x, rev) => ({ stats: ['While invisible, gain +' + s + '% Ability Strength and +' + x + 'x Final Critical Damage.' + (rev ? '\r\n+1 Arcane Revive' : '')].concat(rev ? ['+1 Arcane Revive'] : []) });
    const crep = { name: 'Arcane Crepuscular', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Utility/AbilityStrengthAndCritDamageWhenInvisible', levelStats: [line(5, 1), line(10, 1), line(15, 2), line(20, 2, true), line(25, 3, true), line(30, 3, true)] };
    const vital = { name: 'Vital Sense', compatName: 'Rifle', levelStats: [{ stats: ['+120% Critical Damage'] }] };
    const cm = (mods, rank, active) => run(braton, mods, { frameArcanes: [{ mod: crep, rank, active }] }).critMultiplier;
    return W.frameArcaneFits(crep, braton) && W.frameArcaneFits(crep, lex) && W.frameArcaneFits(crep, fragor) &&
      near(cm([], 5, true), 1.6 + 3) && near(cm([], 0, true), 1.6 + 0.5) && near(cm([vital], 5, true), 1.6 * 2.2 + 3) && near(cm([], 5, false), 1.6);
  });
  T('Theorem Demulcent: every weapon; 12% x 15 stacks as damage of the Residual zone\'s element, added beside the elemental mods and combining with them', () => {
    const dem = { name: 'Theorem Demulcent', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/WeaponDamageOnResidualContact', levelStats: [{ stats: ['Standing in a zone created by a Residual Arcane increases weapon damage by 12%/s stacking up to 15x. Effect persists for 20s upon leaving the zone.\r\n+1 Arcane Revive', '+1 Arcane Revive'] }] };
    const cryo = { name: 'Cryo Rounds', compatName: 'Rifle', levelStats: [{ stats: ['+90% <DT_FREEZE_COLOR>Cold'] }] };
    const other = { name: 'Theorem Infection', uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Offensive/CompanionDamageOnResidualContact', levelStats: [{ stats: ['Standing in a zone created by a Residual Arcane increases damage of companions and summoned allies within 90m by 24%/s stacking up to 15x.'] }] };
    const viral = run(braton, [cryo], { frameArcanes: [{ mod: dem, rank: 0, active: true, residual: 'Toxin' }] });
    const heat = run(braton, [], { frameArcanes: [{ mod: dem, rank: 0, active: true }] });
    const off = run(braton, [cryo], { frameArcanes: [{ mod: dem, rank: 0, active: false, residual: 'Toxin' }] });
    // Braton: 24 base. Cold 90% + Toxin 180% = Viral 270% of 24 = 64.8; with no Residual named, Heat 180% = 43.2.
    return W.frameArcaneFits(dem, braton) && W.frameArcaneFits(dem, lex) && W.frameArcaneFits(dem, fragor) && !W.frameArcaneFits(other, braton) &&
      near(viral.perType.Viral, 64.8, 0.2) && !viral.perType.Cold && !viral.perType.Toxin && near(viral.perShot, 24 + 64.8, 0.2) &&
      near(heat.perType.Heat, 43.2, 0.2) && near(off.perType.Cold, 21.6, 0.2) && !off.perType.Viral && W.RESIDUAL_ELEMENTS['Residual Viremia'] === 'Toxin';
  });
  // Arcane Thermodynamic (Update 45). Its words as the wiki and noxsframe.com give them, read 2026-12-26; DE's own file was
  // not at hand, so the line breaks and colour tags are made up, and the reader takes them either way.
  const thermoRank = (n, split) => { const cold = 'On Energy Pickup:\r\n+' + n + '% <DT_FREEZE_COLOR>Weapon Cold Damage. Stacks up to 10x. for 20s', heat = 'On Health Pickup:\r\n+' + n + '% <DT_FIRE_COLOR>Weapon Heat Damage. Stacks up to 10x. for 20s';
    return { stats: split ? [cold, heat, '+1 Arcane Revive'] : [cold + '\r\n' + heat + '\r\n+1 Arcane Revive', '+1 Arcane Revive'] }; };
  const thermo = split => ({ name: 'Arcane Thermodynamic', uniqueName: '/T/Thermodynamic', levelStats: [4, 8, 12, 16, 20, 24].map(n => thermoRank(n, split)) });
  T('Arcane Thermodynamic: every weapon; +240% Heat and +240% Cold at rank 5 (40% at rank 0), additive with elemental mods, raised by damage mods, never combining; Heat raises Heat status damage; one orb alone; off adds nothing; its text in one string or several', () => {
    const cryo = { name: 'Cryo Rounds', compatName: 'Rifle', levelStats: [{ stats: ['+90% <DT_FREEZE_COLOR>Cold'] }] }, toxin = { name: 'Infected Clip', compatName: 'Rifle', levelStats: [{ stats: ['+90% <DT_POISON_COLOR>Toxin'] }] };
    const go = (mods, rank, o, split) => run(braton, mods, { frameArcanes: [Object.assign({ mod: thermo(split), rank, active: true }, o)] });
    const all = go([], 5), low = go([], 0), viral = go([cryo, toxin], 5), cold = go([cryo], 5), one = go([], 5, { residual: 'Heat' }), off = go([], 5, { active: false }), split = go([], 5, {}, true);
    const pp = run(fragor, [pressurePoint], { frameArcanes: [{ mod: thermo(), rank: 5, active: true }] });
    // Braton 24 base: 57.6 Heat and 57.6 Cold; with Cryo Rounds 24 x 3.3 = 79.2 Cold; Cryo + Infected Clip stay 43.2 Viral.
    return [braton, lex, fragor, hek].every(w => W.frameArcaneFits(thermo(), w)) && !W.arcaneFits(thermo(), braton) &&
      near(all.perType.Heat, 57.6, 0.02) && near(all.perType.Cold, 57.6, 0.02) && !all.perType.Blast && near(all.elementBonus.Heat, 2.4) && near(low.perType.Heat, 9.6, 0.05) &&
      near(viral.perType.Viral, 43.2, 0.02) && near(viral.perType.Cold, 57.6, 0.02) && !viral.perType.Toxin && near(cold.perType.Cold, 79.2, 0.02) &&
      near(one.perType.Heat, 57.6, 0.02) && !one.perType.Cold && near(off.perShot, 24, 0.05) && near(split.perShot, all.perShot) &&
      near(pp.perType.Heat, 200 * 2.4 * 2.2, 0.02) && all.unknown.length === 0 && W.frameArcaneElements(avenger, 0) === null
      ? true : JSON.stringify([all.perType, low.perType, viral.perType, cold.perType, one.perType, off.perShot, split.perShot, pp.perType, all.unknown]);
  });
  T('Primary Charger "+300% Primary Weapon Damage" is read as damage', () => near(run(braton, [], { frameArcanes: [{ mod: primaryCharger, rank: 0, active: true }] }).damageBonus, 3));
})(window.PantheonTest);
