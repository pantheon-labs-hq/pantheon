// Tests for wave E round 2 (2026-12-18): the mods for one weapon, the mods that make enemies explode on death, the
// weapon arcanes left over, Kitgun / Zaw / Amp arcanes (app/js/engine/weapon.js ARCANE_RULES, computeWeapon,
// GEAR_GIFTS; app/js/engine/status.js) and the Warframe augments that buff weapons (app/js/engine/loadout.js
// AUGMENT_RULES, augmentBuffs, buffSum). One test per rule, each against a number worked out by hand from the mod's
// words at the rank given and its WARFRAME Wiki page. The mod words are written the way DE's game data has them; the
// weapons and builds are made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('weapon mods r2: ' + name, fn);
  const W = window.PantheonWeapon, L = window.PantheonLoadout, ST = window.PantheonStatus;
  const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);
  // A mod with one string per rank (the top rank last).
  const mod = (name, ranks, more) => Object.assign({ name, uniqueName: '/Test/' + name.replace(/\W/g, ''), levelStats: ranks.map(s => ({ stats: [].concat(s) })) }, more || {});
  const top = m => m.levelStats.length - 1;
  const gun = more => Object.assign({ name: 'Test Rifle', uniqueName: '/Lotus/Weapons/TestRifle', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 }, more || {});
  const fit = (w, mods, conditions, more) => W.computeWeapon(Object.assign({ weapon: w, mods: mods.map(m => ({ mod: m, rank: top(m) })), conditions: conditions || {} }, more || {}));
  const withArcane = (w, a, conditions) => W.computeWeapon({ weapon: w, mods: [], arcane: { mod: a, rank: top(a) }, conditions: Object.assign({ arcaneStacks: 99 }, conditions || {}) });
  const bare = () => fit(gun(), []).perShot;
  const audit = (m, kind) => W.auditMod(m, kind || 'mod').verdict;

  // ---- Sensate mods: Tau damage ----
  T('Sensate Rounds: "+90% Tau Damage" (the word Damage after the tag) is read as Tau like an elemental mod: 0.9 x 30 = 27 Tau', () => {
    const m = mod('Sensate Rounds', ['+15% <DT_SENTIENT_COLOR>Tau Damage', '+90% <DT_SENTIENT_COLOR>Tau Damage']);
    const r = fit(gun(), [m]);
    return audit(m) === 'counted' && near(r.perType.Tau, 27, 0.5) && near(r.perShot, bare() + r.perType.Tau);
  });

  // ---- Explosions when an enemy dies ----
  const acid = mod('Acid Shells', ['Enemies explode on death, dealing 75 <DT_CORROSIVE_COLOR>Corrosive Damage (+8% Enemy Max Health) in a 10m radius.', 'Enemies explode on death, dealing 450 <DT_CORROSIVE_COLOR>Corrosive Damage (+45% Enemy Max Health) in a 10m radius.']);
  T('Acid Shells: on each kill 450 Corrosive + 45% of the enemy\'s max health within 10 m, a figure per kill and not part of the hit', () => {
    const r = fit(gun(), [acid]), d = r.deathBlasts[0];
    return audit(acid) === 'counted' && r.deathBlasts.length === 1 && d.flat === 450 && d.type === 'Corrosive' && near(d.health, 0.45) && d.radius === 10 && d.when === 'kill' && near(r.perShot, bare());
  });
  T('Thermagnetic Shells: 80 Magnetic, and the health share as Blast (the wiki\'s table) in 6 m', () => {
    const d = fit(gun(), [mod('Thermagnetic Shells', ['Enemies explode on death, dealing 80 <DT_MAGNETIC_COLOR>Magnetic Damage (+40% Enemy Max Health) in a 6m radius.'])]).deathBlasts[0];
    return d.flat === 80 && d.type === 'Magnetic' && d.healthType === 'Blast' && near(d.health, 0.4) && d.radius === 6;
  });
  T('Vulcan Blitz: 300 Blast + 60% of max health in 6 m', () => {
    const d = fit(gun({ productCategory: 'Melee' }), [mod('Vulcan Blitz', ['Enemies explode on death, dealing 300 <DT_EXPLOSION_COLOR>Blast Damage (+60% Enemy Max Health) in a 6m radius.'])]).deathBlasts[0];
    return d.flat === 300 && d.type === 'Blast' && near(d.health, 0.6) && d.radius === 6;
  });
  T('Combustion Beam: 600 untyped, 3 m a rank: 18 m at rank 5, 3 m at rank 0', () => {
    const cb = mod('Combustion Beam', ['Enemies killed explode, dealing 100 Damage shortly after death.', '', '', '', '', 'Enemies killed explode, dealing 600 Damage shortly after death.']);
    const hi = fit(gun(), [cb]).deathBlasts[0], lo = W.computeWeapon({ weapon: gun(), mods: [{ mod: cb, rank: 0 }], conditions: {} }).deathBlasts[0];
    return hi.flat === 600 && hi.type === '' && hi.radius === 18 && lo.flat === 100 && lo.radius === 3;
  });
  T('Entropy Detonation: its three strings make one explosion: 1,000 Blast + 20% of max health in 10 m, on a lethal ground finisher', () => {
    const ed = mod('Entropy Detonation', [['Lethal ground attacks cause enemies to explode dealing +1,000', '(+20% Enemy Max Health) <DT_EXPLOSION_COLOR>Blast Damage', 'in a 10m radius.', "+1 'Entropy'"]]);
    const d = fit(gun({ productCategory: 'Melee' }), [ed]).deathBlasts[0];
    return d.flat === 1000 && d.type === 'Blast' && near(d.health, 0.2) && d.radius === 10 && d.when === 'lethal ground finisher' && audit(ed) !== 'not counted';
  });

  // ---- Mods for one weapon ----
  T('Final Mercy: +300% weak point damage on an enemy open to a Mercy kill, counted with the other triggers', () => {
    const fx = W.modEffects(mod('Final Mercy', ['+300% Weakpoint Damage to enemies open to Mercy Kills']), 0);
    const c = fx.conditional[0];
    return c && c.trigger === 'Target open to a Mercy kill' && c.effects[0].stat === 'weakPointDamage' && near(c.effects[0].value, 3) && W.conditionalTimes(c, { triggered: true }) === 1 && W.conditionalTimes(c, {}) === 0;
  });
  T('Clip Delegation: 15 shots landed x 15% = +225% multishot and status chance: multishot 3.25, status 10% x 3.25 = 32.5%', () => {
    const cd = mod('Clip Delegation', ['On Reload: Next Magazine has Status Chance and Multishot increased by 15% per shot landed with current Magazine. Max 15 stacks.']);
    const on = fit(gun(), [cd], { triggered: true }), off = fit(gun(), [cd]);
    return near(on.multishot, 3.25) && near(on.statusChance, 0.325) && near(off.multishot, 1) && audit(cd) === 'set';
  });
  T('Prototype Shock Coils: +90% Electricity (27 of 30) and a 20% Electricity status a shot of its own, doubled by +100% status mods', () => {
    const sc = mod('Prototype Shock Coils', ['Adds +90% <DT_ELECTRICITY_COLOR>Electric damage, and shots have a 20% base chance to apply extra Electric status independent of modded damage types.']);
    const statusMod = mod('Test Rifle Aptitude', ['+100% Status Chance']);
    const extraPerSecond = mods => {
      const r = fit(gun({ magazineSize: 0 }), mods), r0 = Object.assign({}, r, { ruleProcs: (r.ruleProcs || []).filter(x => x.stat !== 'procOnHit') });
      const sim = x => ST.simulate([x], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, { Types: {} }, W.typeMultiplier, { seconds: 10 }).procsPerSecond.Electricity || 0;
      return sim(r) - sim(r0);
    };
    return near(fit(gun(), [sc]).perType.Electricity, 27, 0.5) && near(extraPerSecond([sc]), 5 * 0.2, 1e-3) && near(extraPerSecond([sc, statusMod]), 5 * 0.4, 1e-3);
  });
  T('Burning Hate: x2.2 status damage on an enemy with a Heat status, beside the status damage mods (a Heat tick 2.2 times as much)', () => {
    const hate = mod('Burning Hate', ['When Hate damages enemies inflicted with <DT_FIRE_COLOR>Heat Status, they become vulnerable to 120% more Status Damage.']);
    const c = W.modEffects(hate, 0).conditional[0];
    const ctx = { baseTotal: 100, damageBonus: 0, faction: 1, elementBonus: {}, statusDamage: 0.5, critMult: 1 };
    return c.trigger === 'Target has a Heat status' && near(c.effects[0].value, 1.2) && near(ST.dotTick('Heat', Object.assign({ statusDamageFinal: 1.2 }, ctx)), ST.dotTick('Heat', ctx) * 2.2) && near(fit(gun(), [hate], { triggered: true }).statusDamageFinal, 1.2);
  });
  T('Precision Strike: +150% reload speed after a direct grenade hit: reload 2 / 2.5 = 0.8 s', () => {
    const ps = mod('Precision Strike', ['Hitting an enemy directly with the grenade increases Reload Speed by 150% for 5s.']);
    return near(fit(gun(), [ps], { triggered: true }).reload, 0.8) && near(fit(gun(), [ps]).reload, 2);
  });
  T('Volatile Variant: +3 punch through counted, the explosion\'s +50% status chance said (partly)', () => {
    const vv = mod('Volatile Variant', ['Shots have +3 Punch Through and barbs explode instantly. Barbs that strike enemies directly have +4m radius and +50% Status Chance.']);
    return fit(gun(), [vv]).punchThroughAdded === 3 && audit(vv) === 'partly';
  });
  T('Amalgam Argonak Metal Auger: 6 armour off a hit, on a gun too', () => {
    const ma = mod('Amalgam Argonak Metal Auger', [['+3 Punch Through', 'Damage from Daggers reduces Armor by 6.\r\n\r\nEnemies are revealed by Punch Through.']]);
    return fit(gun(), [ma]).armorPerHit === 6 && audit(ma) === 'counted';
  });
  T('Mark of the Beast (on a glaive): +120% critical and status chance for the secondary weapon, added to its mods; none for a rifle', () => {
    const mb = mod('Mark of the Beast', ['On 6 Melee Kills within 6s:\r\n\r\n+120% Status and Critical Chance for Secondary Weapon for 24s']);
    const pistol = gun({ productCategory: 'Pistols' });
    const g = W.gearGifts(pistol, [{ from: 'Test Glaive', mods: [{ mod: mb, rank: 0 }] }]);
    const r = W.computeWeapon({ weapon: pistol, mods: [], conditions: {}, extraSum: W.giftSum(g) });
    return g.length === 1 && g[0].met === null && /6 melee kills/.test(g[0].needs) && near(r.critChance, 0.2 * 2.2) && near(r.statusChance, 0.1 * 2.2) && W.gearGifts(gun(), [{ from: 'x', mods: [{ mod: mb, rank: 0 }] }]).length === 0 && audit(mb) === 'handling';
  });
  T('understood and said in words, never "unknown": the alt-fire, area and stored-energy mods', () => ['Discharge from Alt-Fire now has infinite Body Punch Through but no longer explodes on contact.', 'Heavy Attacks electrify nearby enemies for <DT_ELECTRICITY_COLOR>Electricity Damage equal to 80% of weapon damage.',
    'Converts 200% of Energy used to up to 200 Bonus Damage on next Melee Attack.', 'Damage is accumulated up to 30,000. Use Alt-fire to launch an explosive vile sac dealing and resetting the accumulated damage.']
    .every(t => W.auditMod(mod('Test', [t])).lines.every(l => l.how === 'not worked out')));
  T('handling only: Puncture stacks, bounces, falloff, a Void status on weak points', () => ['Increase max stacks of <DT_PUNCTURE_COLOR>Puncture Status by +1', 'Flak now bounces up to 4x and travels 60% faster.', 'Weak Point hits apply Void Status effect with a duration of 2 sec.',
    'Rifle kills add 120% Falloff Distance and decrease Spread for next attack with Buckshot. Buckshot kills restore 50% of the current Magazine.'].every(t => audit(mod('Test', [t])) === 'handling'));

  // ---- Arcanes ----
  const comp = mod('Primary Compression', ['On aim: x0.2 explosion radius, +50% damage and +3.0% ammo efficiency for every 1m radius lost.', 'On aim: x0.2 explosion radius, +100% damage and +5.5% ammo efficiency for every 1m radius lost.']);
  T('Primary Compression: a 4 m explosion loses 3.2 m on aim: x4.2 damage (the wiki\'s Acceltra, +320%), multiplying Serration, and +17.6% ammo efficiency', () => {
    const w = gun({ aoeRadius: 4 }), serr = mod('Test Serration', ['+100% Damage']);
    const r = W.computeWeapon({ weapon: w, mods: [{ mod: serr, rank: 0 }], arcane: { mod: comp, rank: 1 }, conditions: { arcaneStacks: 1 } });
    const r0 = W.computeWeapon({ weapon: w, mods: [{ mod: serr, rank: 0 }], conditions: {} });
    return near(r.perShot, r0.perShot * 4.2) && near(r.compression.lost, 3.2) && near(r.ammoEfficiency, 0.176);
  });
  T('Primary Compression: no explosion radius known, nothing changes and the page says so', () => {
    const r = withArcane(gun(), comp);
    return r.compression && r.compression.lost === 0 && near(r.perShot, bare());
  });
  T('Shotgun Chipflip: +150% critical chance after a weak point hit and +150% critical damage after a body hit, beside the mods: 20% -> 50%, x2 -> x5', () => {
    const cf = mod('Shotgun Chipflip', [['Weak Point hits with 3 pellets: +150% Critical Hit Chance for 5s.', 'Non-Weak Point hits with 3 pellets: +150% Critical Hit Damage for 5s']]);
    const r = withArcane(gun(), cf);
    return near(r.critChance, 0.5) && near(r.critMultiplier, 5) && audit(cf, 'arcane') === 'set';
  });
  T('Primary Darkshot: +300% critical chance while invisible after damaging Overguard: 20% -> 80%', () =>
    near(withArcane(gun(), mod('Primary Darkshot', ['On Player Invisible upon damaging Overguard: +300% Critical Chance for 24 seconds.'])).critChance, 0.8));
  T('Secondary Dauntless: 18 Overguard spent a hit for 2 x 18 = 36 base damage: 30 + 36 = 66, x2.2 the hit', () =>
    near(withArcane(gun({ productCategory: 'Pistols' }), mod('Secondary Dauntless', ["Consume 18 Overguard per hit to increase weapon's base damage by 200% of consumed Overguard."])).perShot, bare() * 2.2));
  T('Melee Scourge: 15% a hit for 7 random statuses: 5 hits a second x 0.15 x 7 = 5.25 more statuses a second', () => {
    const ms = mod('Melee Scourge', ['On Melee Hit: 15% chance to apply 7 random Status Effects as long as Combo Count is less than 5x']);
    const r = withArcane(gun({ magazineSize: 0 }), ms), r0 = Object.assign({}, r, { ruleProcs: (r.ruleProcs || []).filter(x => x.stat !== 'procRandomHit') });
    const all = x => Object.values(ST.simulate([x], { faction: 'Grineer', health: 1e9, shield: 0, armor: 0 }, { Types: {} }, W.typeMultiplier, { seconds: 10 }).procsPerSecond).reduce((a, b) => a + b, 0);
    return near(all(r) - all(r0), 5.25, 1e-3);
  });
  T('Akimbo Slip Shot: +65% ammo efficiency while sliding or aim gliding', () =>
    near(withArcane(gun({ productCategory: 'Pistols' }), mod('Akimbo Slip Shot', ['While sliding or aim gliding: Gain 65% ammo efficiency with Dual Pistols.'])).ammoEfficiency, 0.65));
  T('Kitgun and Zaw arcanes: Pax Bolt, Pax Charge, Exodia Brave and Hunt are handling; Pax Seeker, Exodia Force and the Residual zones are understood, said in words', () =>
    ['On Headshot Kill:\r\n+30% Ability Efficiency and +30% Ability Strength on the next Ability used within 4s.', 'Battery Recharge Delay is reduced by +50%', 'On Heavy Attack Kill:\r\n+5 Energy Rate for 4s. Stacks up to 3x.', 'On Ground Slam:\r\n50% chance to pull enemies within 12m into melee range.']
      .every(t => audit(mod('Pax Test', [t]), 'arcane') === 'handling') &&
    ['On Headshot Kill:\r\n4 projectiles burst from the target and seek the heads of nearby enemies.', 'On Status Effect:\r\n50% chance to deal 200% Weapon Damage to enemies within 6m.', 'On Kitgun Kill:\r\n20% chance to create pool of toxic blood for 12s, dealing 40 <DT_POISON_COLOR>Toxin Damage/s.']
      .every(t => W.auditMod(mod('Pax Test', [t]), 'arcane').lines.every(l => l.how === 'not worked out')));
  T('Amp arcanes are read by the Amp\'s own maths: Virtuos Surge\'s conversion counts when switched on', () =>
    !window.PantheonAmp || audit(mod('Virtuos Surge', ['On Hit:\r\nConverts 98% <DT_RADIANT_COLOR>Void Damage to <DT_ELECTRICITY_COLOR>Electricity Damage.'], { uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/OperatorAmps/VoidToElectricDamage' }), 'arcane') === 'set');

  // ---- Warframe augments ----
  // The augment's buffs, at a strength (1 = 100%), all switched on, at a point when one is given.
  const aug = (name, text, strength, point) => L.augmentBuffs([{ name, text }], { strength: strength || 1 }).map(b => Object.assign({}, b, { on: true }, point ? { point } : {}));
  const asum = (name, text, strength, opts) => L.buffSum(aug(name, text, strength, opts && opts.point), { melee: !!(opts && opts.melee), slot: (opts && opts.slot) || '' });
  const just = (s, want) => Object.keys(s).sort().join() === Object.keys(want).sort().join() && Object.keys(want).every(k => near(s[k], want[k]));
  const SHOCK = 'Shock Augment: Hold to cast will grant all allies within 15m an additional 100% <DT_ELECTRICITY_COLOR>Electricity Damage to their attacks for 40s.';
  T('Shock Trooper: +100% x 130% Electricity beside the weapon\'s elements: 30 x 1.3 = 39 more', () =>
    just(asum('Shock Trooper', SHOCK, 1.3), { elemElectricity: 1.3 }) && near(W.computeWeapon({ weapon: gun(), mods: [], conditions: {}, extraSum: asum('Shock Trooper', SHOCK, 1.3) }).perShot, bare() + 39));
  T('Venom Dose, Smite Infusion, Freeze Force, Fireball Frenzy: +100% Corrosive, Radiation, Cold, Heat at 100%', () =>
    just(asum('Venom Dose', 'Spores Augment: Hold to cast will grant all allies within 15m an additional 100% <DT_CORROSIVE_COLOR>Corrosive Damage to their attacks for 40s.'), { elemCorrosive: 1 }) &&
    just(asum('Smite Infusion', 'Smite Augment: Hold to cast will grant all allies within 15m an additional 100% <DT_RADIATION_COLOR>Radiation Damage to their attacks for 40s.'), { elemRadiation: 1 }) &&
    just(asum('Freeze Force', 'Freeze Augment: Hold to cast will grant all allies within 15m an additional 100% <DT_FREEZE_COLOR>Cold Damage to their attacks for 40s.'), { elemCold: 1 }) &&
    just(asum('Fireball Frenzy', 'Fireball Augment: Hold to cast will grant all allies within 15m an additional 100% <DT_FIRE_COLOR>Heat Damage to their attacks for 40s.'), { elemHeat: 1 }));
  const THERMAL = 'Thermal Sunder Augment: Allies in range gain 75% bonus Elemental Damage for 30s.';
  T('Thermal Transfer: 75% Cold on a tap, Heat held, Blast worth both (150%) with the two', () =>
    just(asum('Thermal Transfer', THERMAL), { elemCold: 0.75 }) && just(asum('Thermal Transfer', THERMAL, 1, { point: 'heat' }), { elemHeat: 0.75 }) && just(asum('Thermal Transfer', THERMAL, 1, { point: 'both' }), { elemBlast: 1.5 }));
  T('Valence Formation: 200% of the cast ability\'s element, not raised by Ability Strength (assumed)', () => {
    const t = 'Passive Augment: Casting an Ability imbued with extra Elemental Damage applies that Element as a 200% bonus to your weapons with guaranteed Status for 20s.';
    return just(asum('Valence Formation', t, 2, { point: 'toxin' }), { elemToxin: 2 }) && aug('Valence Formation', t)[0].assumed === true;
  });
  const GASTRO = 'Passive Augment: Each enemy consumed adds 15% Extra <DT_GAS_COLOR>Gas Damage to Primary and Secondary Weapons.';
  T('Gastroparesis: a second Gas hit, 15% for each enemy eaten, 75% with five; guns only', () =>
    just(asum('Gastroparesis', GASTRO), { extraGas: 0.75 }) && just(asum('Gastroparesis', GASTRO, 1, { point: 'one' }), { extraGas: 0.15 }) && just(asum('Gastroparesis', GASTRO, 1, { melee: true }), {}) &&
    near(W.computeWeapon({ weapon: gun(), mods: [], conditions: {}, extraSum: asum('Gastroparesis', GASTRO) }).perShot, bare() * 1.75));
  const THRALL = 'Enthrall Augment: Gain +25% Primary Weapon Damage for each active Thrall.';
  T('Thrall Pact: 25% x 130% x 3 Thralls = 97.5% beside Serration (the wiki\'s formula): 1 + 1.65 + 0.975 = 3.625 x the hit; primary weapons only', () => {
    const s = asum('Thrall Pact', THRALL, 1.3, { point: 'three', slot: 'primary' });
    const serr = mod('Test Serration', ['+165% Damage']);
    return just(s, { damage: 0.975 }) && near(W.computeWeapon({ weapon: gun(), mods: [{ mod: serr, rank: 0 }], conditions: {}, extraSum: s }).perShot, bare() * 3.625) &&
      just(asum('Thrall Pact', THRALL, 1.3, { point: 'three', slot: 'secondary' }), {}) && just(asum('Thrall Pact', THRALL, 1.3, { point: 'three' }), {});
  });
  T('Teeming Virulence: the wiki\'s example, 30% x (1 + 150% Point Strike + 200%) = 135%', () => {
    const s = asum('Teeming Virulence', 'Virulence Augment: Hitting 4 enemies with Virulence grants 200% Primary Weapon Critical Chance for 15s.', 1, { slot: 'primary' });
    const ps = mod('Test Point Strike', ['+150% Critical Chance']);
    return just(s, { critChance: 2 }) && near(W.computeWeapon({ weapon: gun({ criticalChance: 0.3 }), mods: [{ mod: ps, rank: 0 }], conditions: {}, extraSum: s }).critChance, 1.35);
  });
  T('Champion\'s Blessing: at its 350% cap beside the crit mods, guns; the rate per percent healed not said (assumed)', () => {
    const b = aug("Champion's Blessing", 'Blessing Augment: Gain Primary and Secondary Critical Chance for 30s for each percent you heal on allies up to 350%.', 2);
    return b.length === 1 && near(b[0].amount, 3.5) && b[0].assumed && b[0].only === 'gun';
  });
  T('Critical Surge: its 250% cap on primary weapons, beside the crit mods', () =>
    just(asum('Critical Surge', 'Breach Surge Augment: Teleporting to a Reservoir costs 50% Energy and grants 10% Critical Chance to Primary Weapons per meter traveled for 9s. Maximum 250% Critical Chance.', 1, { slot: 'primary' }), { critChance: 2.5 }));
  const AIR = 'Airburst Augment: Each enemy hit by Airburst increases secondary damage by 40% for 14s.';
  T('Airburst Rounds: 40% x 200% for each enemy hit, beside Serration, capped at 500%: three enemies 240%, the cap 500%; secondaries only', () =>
    just(asum('Airburst Rounds', AIR, 2, { slot: 'secondary' }), { damage: 2.4 }) && just(asum('Airburst Rounds', AIR, 2, { slot: 'secondary', point: 'cap' }), { damage: 5 }) && just(asum('Airburst Rounds', AIR, 2, { slot: 'primary' }), {}));
  T('Merulina Guardian: +200% fire rate and reload speed on secondaries', () =>
    just(asum('Merulina Guardian', 'Merulina Augment: Enemies eliminated during Sea Snares heal 20% of Merulina\'s health. Upon healing, gain +200% Reload Speed and Fire Rate on Secondary weapons for 20s.', 1, { slot: 'secondary' }), { fireRate: 2, reloadSpeed: 2 }));
  const JAV = 'Radial Javelin Augment: Each enemy hit will increase Excalibur\'s Melee Damage by 15% for 16s.';
  T('Furious Javelin: its own multiplier, 15% x 5 enemies = x1.75 the melee hit (the wiki\'s formula); nothing on a gun', () =>
    just(asum('Furious Javelin', JAV, 1, { melee: true }), { finalDamage: 0.75 }) && just(asum('Furious Javelin', JAV, 1), {}));
  T('Undying Rampage: 20% a melee kill beside the damage mods, 40 kills at most (+800%)', () => {
    const t = 'Passive Augment: on Melee Kill, Inaros sacrifices 2% Max Health to gain 20% Melee Damage. On Bleedout, the revive meter is refilled by the amount of Health sacrificed.';
    return just(asum('Undying Rampage', t, 1, { melee: true }), { damage: 2 }) && just(asum('Undying Rampage', t, 1, { melee: true, point: 'cap' }), { damage: 8 });
  });
  T('Blazing Glory: 10% x 130% Heat a kill on melee, capped at 250%', () => {
    const t = 'Glory On High Augment: Glory on High kills add 10% Melee <DT_FIRE_COLOR>Heat Damage for 25s after Glory ends, using Melee ends it immediately.';
    return just(asum('Blazing Glory', t, 1.3, { melee: true }), { elemHeat: 1.3 }) && just(asum('Blazing Glory', t, 1.3, { melee: true, point: 'cap' }), { elemHeat: 2.5 });
  });
  T('Tharros Lethality: +100% x 150% critical damage beside the mods on enemies hit: x2 -> x5', () => {
    const s = asum('Tharros Lethality', 'Tharros Strike Augment: Increases Critical Damage by 100% on enemies you hit. Critical Damage bonus is doubled for Spearguns.', 1.5);
    return just(s, { critDamage: 1.5 }) && near(W.computeWeapon({ weapon: gun(), mods: [], conditions: {}, extraSum: s }).critMultiplier, 5);
  });
  T('Shadow Haze: +50% critical chance after the mods (the wiki\'s Baza Prime): 20% + 50% = 70%', () => {
    const s = asum('Shadow Haze', 'Reap Augment: Increase Critical Chance by 50% on enemies inflicted with Death Harvest.');
    return just(s, { critChanceFlat: 0.5 }) && near(W.computeWeapon({ weapon: gun(), mods: [], conditions: {}, extraSum: s }).critChance, 0.7);
  });
  T('Prey of Dynar and Beguiling Lantern: the enemy takes more, 50% and 100% x 120%, multiplying each other: x1.5 x 2.2', () => {
    const b = aug('Prey of Dynar', 'Shroud of Dynar Augment: Increase an enemy\'s Damage Vulnerability by 50%.', 1).concat(aug('Beguiling Lantern', 'Lantern Augment: Attracted enemies take 100% more Weapon Damage.', 1.2));
    return near(L.buffSum(b, {}).finalDamage, 1.5 * 2.2 - 1) && b.every(x => x.enemy);
  });
  T('Biting Frost: +200% critical chance and +100% critical damage beside the mods on frozen enemies, not raised by Ability Strength', () =>
    just(asum('Biting Frost', 'Frost gains +200% Critical Chance and +100% Critical Damage against frozen enemies.', 2), { critChance: 2, critDamage: 1 }));
  T('Smoke Shadow: +150% critical chance beside the mods while invisible', () =>
    just(asum('Smoke Shadow', 'Smoke Screen Augment: Conceals allies within 15m and grants 150% Critical Chance while invisible.'), { critChance: 1.5 }));
  T('Elusive Retribution: 5% x 6 stacks attack speed and critical damage on melee: +30% each; nothing on a gun', () => {
    const t = 'Elude Augment: Every attack Baruuk Eludes increases his Melee Attack Speed and Melee Critical Damage by 5% up to 6 stacks. Stacks last 6s.';
    return just(asum('Elusive Retribution', t, 1, { melee: true }), { fireRate: 0.3, critDamage: 0.3 }) && just(asum('Elusive Retribution', t), {});
  });
  T('Rift Torrent: 30% x 3 enemies = 90% beside the damage mods (the wiki\'s formula)', () =>
    just(asum('Rift Torrent', 'Rift Surge Augment: Limbo deals 30% Extra Damage for each enemy affected by Rift Surge while in the rift.'), { damage: 0.9 }));
  T('Conductive Sphere: +75% Electricity on shots through Arcsphere (assumed: beside the elements), guns', () => {
    const b = aug('Conductive Sphere', 'Arcsphere Augment: Projectiles that pass through Arcsphere have guaranteed <DT_ELECTRICITY_COLOR>Electricity Status Effect and +75% <DT_ELECTRICITY_COLOR>Electricity Damage.');
    return b.length === 1 && near(b[0].amount, 0.75) && b[0].assumed && b[0].only === 'gun';
  });
  T('an augment\'s Ability Strength is its own ability\'s (strengthOf the name before "Augment:")', () => {
    const b = L.augmentBuffs([{ name: 'Shock Trooper', text: SHOCK }], { strengthOf: n => (n === 'Shock' ? 1.6 : 1) });
    return near(b[0].amount, 1.6) && b[0].of === 'Shock' && b[0].augment === true;
  });
  // (2026-12-20, weapon-coded abilities B4: the four exalted augments became rules, 26 -> 30, and their two "later"
  // notes left, 12 -> 10; Chromatic Blade adds status chance beside the mods, the way statusMod.)
  T('the augment table: 30 rules, each a way the weapon maths knows; 10 more said in words', () => {
    const ways = ['faction', 'base', 'final', 'instance', 'element', 'vulnerable', 'headshot', 'weakPoint', 'critFlat', 'critMod', 'critDmgMod', 'critDmgFinal', 'critMultFlat', 'speed', 'multishot', 'statusFlat', 'statusMod', 'reload'];
    return Object.keys(L.AUGMENT_RULES).length === 30 && Object.values(L.AUGMENT_RULES).every(r => r.every(e => ways.includes(e.how))) && Object.keys(L.AUGMENT_NOTES).length === 10 &&
      L.abilityNotes(['Radiant Finish', 'Roar']).map(x => x.ability).join() === 'Radiant Finish';
  });
})(window.PantheonTest);
