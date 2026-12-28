// Golden-value tests for app/js/engine/weapon.js. Weapons and mods below are copied from DE's
// ExportWeapons / ExportUpgrades (build 2026.10.28); expected numbers are worked by hand in the comments.
'use strict';

(function (T) {
  const W = window.PantheonWeapon;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const mod = (name, compatName, stats) => ({ name, compatName, levelStats: [{ stats }] });

  const braton = { name: 'Braton', uniqueName: '/Lotus/Weapons/Tenno/Rifle/Rifle', damagePerShot: [7.9200001, 7.9200001, 8.1599998, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 24, criticalChance: 0.12, criticalMultiplier: 1.6, procChance: 0.060000002, fireRate: 8.75, productCategory: 'LongGuns', magazineSize: 45, reloadTime: 2, multishot: 1 };
  const ignis = { name: 'Ignis', uniqueName: '/Lotus/Weapons/ClanTech/Chemical/FlameThrower', damagePerShot: [0, 0, 0, 33, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 33, criticalChance: 0.11, criticalMultiplier: 2, procChance: 0.27, fireRate: 8, productCategory: 'LongGuns', magazineSize: 150, reloadTime: 2, multishot: 1 };
  const chakkhurr = { name: 'Kuva Chakkhurr', uniqueName: '/Lotus/Weapons/Grineer/LongGuns/GrnKuvaLichRifle/GrnKuvaLichRifleWeapon', damagePerShot: [260, 52, 29, 0, 0, 0, 0, 25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 366, criticalChance: 0.5, criticalMultiplier: 2.3, procChance: 0.27, fireRate: 1.1666667, productCategory: 'LongGuns', magazineSize: 11, reloadTime: 3.3, multishot: 1 };
  const paris = { name: 'Paris', uniqueName: '/Lotus/Weapons/Tenno/Bows/HuntingBow', damagePerShot: [16, 256, 48, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 320, criticalChance: 0.3, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, productCategory: 'LongGuns', magazineSize: 1, reloadTime: 0.65, multishot: 1 };
  const lex = { name: 'Lex', uniqueName: '/Lotus/Weapons/Tenno/Pistol/HeavyPistol', productCategory: 'Pistols', damagePerShot: [13, 104, 13], totalDamage: 130 };

  const serration = mod('Serration', 'Rifle', ['+165% Damage']);
  const hellfire = mod('Hellfire', 'Rifle', ['+90% <DT_FIRE_COLOR>Heat']);
  const infectedClip = mod('Infected Clip', 'Rifle', ['+90% <DT_POISON_COLOR>Toxin']);
  const cryo = mod('Primed Cryo Rounds', 'Rifle', ['+165% <DT_FREEZE_COLOR>Cold']);
  const speedTrigger = mod('Speed Trigger', 'Rifle', ['+60% Fire Rate (x2 for Bows)']);
  const galvChamber = mod('Galvanized Chamber', 'Rifle', ['+80% Multishot', 'On Kill:\r\n+30% Multishot for 20s. Stacks up to 5x.']);
  const galvAptitude = mod('Galvanized Aptitude', 'Rifle', ['+80% Status Chance', 'On Kill:\r\n+40% Direct Damage per Status Type affecting the target for 20s. Stacks up to 2x.']);
  const bane = mod('Bane of Grineer', 'Rifle', ['x1.3 Damage to Grineer']);
  const heavyCal = mod('Heavy Caliber', 'Rifle', ['+165% Damage', '-55% Accuracy']);
  const hornet = mod('Hornet Strike', 'Pistol', ['+220% Damage']);

  // --- reading mod text ---
  T('stat line: +165% Damage', () => { const e = W.parseStatLine('+165% Damage'); return e.stat === 'damage' && near(e.value, 1.65); });
  T('stat line: element tag gives the element', () => { const e = W.parseStatLine('+90% <DT_FIRE_COLOR>Heat'); return e.stat === 'element' && e.type === 'Heat' && near(e.value, 0.9); });
  T('stat line: physical tag gives a physical bonus', () => { const e = W.parseStatLine('+120% <DT_SLASH_COLOR>Slash'); return e.stat === 'physical' && e.type === 'Slash'; });
  T('stat line: faction multiplier', () => { const e = W.parseStatLine('x1.3 Damage to Grineer'); return e.stat === 'faction' && e.faction === 'Grineer' && near(e.value, 1.3); });
  T('stat line: negative value kept', () => { const e = W.parseStatLine('-55% Accuracy'); return e === null || e.value < 0; });
  T('stat line: bow factor read', () => { const e = W.parseStatLine('+60% Fire Rate (x2 for Bows)'); return e.stat === 'fireRate' && e.bowFactor === 2; });
  T('stat line: heavy-attack note ignored', () => W.parseStatLine('+60% Critical Chance (x2 for Heavy Attacks)').stat === 'critChance');
  T('mod: On Kill part is conditional with its stack limit', () => {
    const fx = W.modEffects(galvChamber, 0);
    return fx.always.length === 1 && fx.conditional.length === 1 && fx.conditional[0].stacks === 5 && near(fx.conditional[0].effects[0].value, 0.3);
  });
  T('mod: unread line reported, not dropped', () => W.modEffects(heavyCal, 0).unknown.includes('-55% Accuracy') || W.modEffects(heavyCal, 0).always.length === 2);

  // --- element combination (codex 3) ---
  const comb = list => W.combineElements(list.map(t => ({ type: t, amount: 1 })));
  T('Cold + Heat = Blast', () => { const r = comb(['Cold', 'Heat']); return r.Blast === 2 && Object.keys(r).length === 1; });
  T('Heat, Cold, Toxin = Blast + Toxin', () => { const r = comb(['Heat', 'Cold', 'Toxin']); return r.Blast === 2 && r.Toxin === 1; });
  T('Toxin, Heat, Electricity, Cold = Gas + Magnetic', () => { const r = comb(['Toxin', 'Heat', 'Electricity', 'Cold']); return r.Gas === 2 && r.Magnetic === 2; });
  T('repeated element stacks before combining', () => { const r = comb(['Heat', 'Heat', 'Cold']); return r.Blast === 3; });
  T('combined element passes through', () => { const r = comb(['Radiation', 'Heat']); return r.Radiation === 1 && r.Heat === 1; });

  // --- quantization (codex 1.1): 7.92 of 24 -> 10.56/32 -> 11/32 x 24 = 8.25 ---
  T('quantize 7.92 of 24 = 8.25', () => near(W.quantize(7.92, 24), 8.25));

  // --- Braton + Serration: each type 8.25 x 2.65 = 21.8625, shot 65.5875; avg crit 1 + 0.12 x 0.6 = 1.072;
  //     burst = 65.5875 x 1.072 x 8.75 = 615.21075 ---
  const b1 = W.computeWeapon({ weapon: braton, mods: [{ mod: serration, rank: 0 }] });
  T('Braton + Serration: per shot 65.5875', () => near(b1.perShot, 65.5875));
  T('Braton + Serration: burst DPS 615.21', () => near(b1.burstDps, 615.21075, 1e-5));
  // sustained: 45 rounds / 8.75 = 5.142857 s firing, 2 s reload -> x 5.142857/7.142857 = 0.72
  T('Braton + Serration: sustained DPS x0.72', () => near(b1.sustainedDps, 615.21075 * 0.72, 1e-5));

  // --- Ignis + Infected Clip: Toxin (mod) then innate Heat -> Gas 0.9x33 + 33 = 62.7 -> 1.9 of base -> 60.8/32 -> 61/32 x 33 ---
  const ig = W.computeWeapon({ weapon: ignis, mods: [{ mod: infectedClip, rank: 0 }] });
  T('Ignis + Toxin: all Gas, 62.90625', () => Object.keys(ig.perType).join() === 'Gas' && near(ig.perType.Gas, 61 / 32 * 33));
  // an innate element a mod also adds joins that mod's slot: Cold, Heat(mod) on Ignis -> Blast, nothing left
  const ig2 = W.computeWeapon({ weapon: ignis, mods: [{ mod: cryo, rank: 0 }, { mod: hellfire, rank: 0 }] });
  T('Ignis + Cold + Heat mod: innate Heat joins the Heat mod -> Blast only', () => Object.keys(ig2.perType).join() === 'Blast');

  // --- Kuva Chakkhurr, Radiation 51.5%, Hellfire: Radiation 0.515 -> 16/32, Blast 25 -> 2/32, Impact 260 -> 23/32,
  //     Puncture 52 -> 5/32, Slash 29 -> 3/32. Heat is 0.9 of the base with the bonus element in it (s54, read in the
  //     game on a Kuva Nukor): 0.9 x 1.515 = 1.3635 -> 44/32; total 93/32 x 366 = 1063.6875 ---
  const ck = W.computeWeapon({ weapon: chakkhurr, mods: [{ mod: hellfire, rank: 0 }], valence: { element: 'Radiation', percent: 51.5 } });
  T('Chakkhurr: Heat 503.25', () => near(ck.perType.Heat, 44 / 32 * 366));
  T('Chakkhurr: Radiation 183', () => near(ck.perType.Radiation, 183));
  T('Chakkhurr: per shot 1063.6875', () => near(ck.perShot, 1063.6875));
  T('Chakkhurr: innate Blast kept', () => near(ck.perType.Blast, 2 / 32 * 366));

  // --- conditionals ---
  const gc = W.computeWeapon({ weapon: braton, mods: [{ mod: galvChamber, rank: 0 }], conditions: { galvanizedStacks: 5 } });
  T('Galvanized Chamber at 5 stacks: multishot 1 + 0.8 + 1.5 = 3.3', () => near(gc.multishot, 3.3));
  const gc0 = W.computeWeapon({ weapon: braton, mods: [{ mod: galvChamber, rank: 0 }] });
  T('Galvanized Chamber, no kills set: multishot 1.8', () => near(gc0.multishot, 1.8));
  const ga = W.computeWeapon({ weapon: braton, mods: [{ mod: galvAptitude, rank: 0 }], conditions: { galvanizedStacks: 2, statusTypes: 3 } });
  // (s57) The bonus is kept apart from the damage mods (status damage over time does not take it) and, on an attack the
  // wiki does not list, adds beside them: the hit's factor 1 + 2.4.
  T('Galvanized Aptitude, 2 stacks, 3 status types: +240% damage', () => near(ga.conditionOverload.bonus, 2.4) && near(ga.damageFactor, 3.4) && near(ga.damageBonus, 0) && ga.conditionOverload.mode === 'add');
  T('Galvanized Aptitude: status chance 0.06 x 1.8', () => near(ga.statusChance, 0.108));

  // --- bows ---
  const pr = W.computeWeapon({ weapon: paris, mods: [{ mod: speedTrigger, rank: 0 }] });
  T('Speed Trigger on a bow counts twice: 1 x 2.2', () => near(pr.fireRate, 2.2));
  const br = W.computeWeapon({ weapon: braton, mods: [{ mod: speedTrigger, rank: 0 }] });
  T('Speed Trigger on a rifle: 8.75 x 1.6', () => near(br.fireRate, 14));

  // --- mod fit ---
  T('Serration fits Braton', () => W.modFits(serration, braton));
  T('Serration fits Paris (bows take rifle mods)', () => W.modFits(serration, paris));
  T('Hornet Strike fits Lex, not Braton', () => W.modFits(hornet, lex) && !W.modFits(hornet, braton));
  T('a mod for semi-automatic weapons only (Semi-Rifle Cannonade) fits a semi-automatic rifle, not an automatic one; a record with no trigger is not held to it', () => {
    const cannonade = { name: 'Semi-Rifle Cannonade', compatName: 'Rifle', levelStats: [{ stats: ['+240% Damage'] }], description: ['Only compatible with Semi-Auto Trigger. Fire Rate cannot be modified.'] };
    const rifle = t => ({ name: 'Test Rifle', uniqueName: '/Lotus/Weapons/Tenno/Rifle/TestRifle', productCategory: 'LongGuns', trigger: t });
    return W.modFits(cannonade, rifle('SEMI')) && !W.modFits(cannonade, rifle('AUTO')) && !W.modFits(cannonade, rifle('HELD')) && W.modFits(cannonade, rifle(undefined)) && W.modFits(Object.assign({}, cannonade, { description: [] }), rifle('AUTO'));
  });

  // --- targets (codex 6-8) ---
  const lancer = { General: { Faction: 'Grineer' }, Stats: { Health: 100, Armor: 100, Shield: 0, BaseLevel: 1 } };
  T('enemy at its base level keeps its base stats, but armour starts at 200 (Update 36), and none stays none', () => {
    const e = W.scaleEnemy(lancer, 1, false), bare = W.scaleEnemy({ General: { Faction: 'Corpus' }, Stats: { Health: 60, Shield: 150, BaseLevel: 1 } }, 1, false);
    return near(e.health, 100) && e.armor === 200 && bare.armor === 0;
  });
  // (s54) Seen in the Simulacrum, 2026-11-30: a Lato with Target Cracker, a critical head hit of 1,594 where the plain
  // multiplier 1.8 x 1.6 = 2.88 gives 1,596.7.
  T('The base critical multiplier is kept in the game\'s 12-bit steps before mods: a Lato\'s 1.8 is 1.79731 and with +60% critical damage 2.8757; a multiplier that is a whole step (2.0, 3.0) hardly moves; it is held between 0 and 32', () => {
    const q = W.quantCritMultiplier;
    const lato = { name: 'T', uniqueName: '/t/Lato', productCategory: 'Pistols', damagePerShot: [10, 10, 20].concat(new Array(17).fill(0)), totalDamage: 40, criticalChance: 0.1, criticalMultiplier: 1.8, procChance: 0.06, fireRate: 6.67 };
    // (The steps are off for the other tests: exact-crit.js. On here, as in the app.)
    let r, plain;
    W.settings.critSteps = true;
    try { r = W.computeWeapon({ weapon: lato, mods: [], conditions: {} }); } finally { W.settings.critSteps = false; }
    plain = W.computeWeapon({ weapon: lato, mods: [], conditions: {} });
    return near(plain.critMultiplier, 1.8) && near(q(1.8), 230 * 32 / 4095) && Math.abs(q(1.8) - 1.79731) < 1e-5 && Math.abs(q(1.8) * 1.6 - 2.8757) < 1e-4
      && Math.abs(q(2) - 2) < 1e-3 && Math.abs(q(3) - 3) < 1e-3 && q(40) === 32 && q(-1) === 0
      && near(r.critMultiplier, q(1.8)) && Math.abs(33.6 * 8.25 * 2 * q(1.8) * 1.6 - 1594.3) < 0.1;
  });
  T('What to spawn in the Simulacrum for a hit check: the level set, or 100 above it with Steel Path; its highest level is five times the Mastery Rank plus 30, 25 more in some rooms, and a level above that cannot be spawned; with no rank known nothing is said about a limit', () => {
    const a = W.simulacrumSpawn(100, false, 30), b = W.simulacrumSpawn(200, true, 30), c = W.simulacrumSpawn(210, true, 30), d = W.simulacrumSpawn(200, true, 0), e = W.simulacrumSpawn(160, false, 10);
    return a.level === 100 && a.cap === 180 && !a.over && b.level === 200 && b.cap === 180 && !b.over && c.level === 210 && c.over
      && d.level === 200 && d.cap === null && !d.over && e.level === 160 && e.cap === 80 && e.over;
  });
  // (s54) The owner's choice of 2026-11-30: the level set is the level the game shows; before, Steel Path added 100.
  T('Steel Path keeps the level that is set and gives x2.5 health and shields; the armour is that level\'s own', () => {
    const sp = W.scaleEnemy(lancer, 101, true), plain = W.scaleEnemy(lancer, 101, false);
    const corpus = { General: { Faction: 'Corpus' }, Stats: { Health: 100, Shield: 100, BaseLevel: 1 } };
    const csp = W.scaleEnemy(corpus, 150, true), cplain = W.scaleEnemy(corpus, 150, false);
    return sp.level === 101 && plain.level === 101 && near(sp.health, plain.health * 2.5) && near(sp.armor, plain.armor)
      && W.scaleEnemy(lancer, 1, true).level === 1 && near(csp.shield, cplain.shield * 2.5) && near(csp.health, cplain.health * 2.5);
  });
  T('armour is capped at 2,700', () => W.scaleEnemy({ General: { Faction: 'Grineer' }, Stats: { Health: 1, Armor: 500, BaseLevel: 1 } }, 9999, false).armor === 2700);

  const table = { Types: {
    Impact: { Positives: ['Grineer', 'Kuva Grineer'], Negatives: ['Tenno Shield'] },
    Heat: { Positives: ['Infested'], Negatives: ['Kuva Grineer', 'Shield'] },
    Toxin: { Positives: ['Narmer'], Negatives: ['Tenno Shield'], Bypass: ['Tenno Shield'] },
    True: { Bypass: ['Armor', 'Shield'] }
  } };
  T('weakness x1.5 / resistance x0.5 / neutral x1', () => W.typeMultiplier(table, 'Impact', 'Grineer') === 1.5 && W.typeMultiplier(table, 'Heat', 'Kuva Grineer') === 0.5 && W.typeMultiplier(table, 'Heat', 'Corpus') === 1);
  T('Heat is weak against shields', () => W.typeMultiplier(table, 'Heat', 'Shield') === 0.5);
  T('the wiki\'s table lists Toxin as passing a Tenno\'s shields only (enemies\' shields: skipsShields, in damage-sources.tests.js)', () => !W.bypasses(table, 'Toxin', 'Shield'));
  T('Bane of Grineer also counts on Kuva Grineer', () => W.baneFor({ Grineer: 1.3 }, 'Kuva Grineer') === 1.3 && W.baneFor({ Grineer: 1.3 }, 'Corpus') === 1);

  // Braton + Serration vs 300 armour Grineer, no shields: armour factor 1 - 0.9 x sqrt(300 / 2700) = 0.7;
  // Impact x1.5, others x1: (21.8625 x 1.5 + 21.8625 x 2) x 0.7 = 53.563125 per shot before crit.
  const v = W.versusTarget(b1, { faction: 'Grineer', health: 1000, shield: 0, armor: 300 }, table, 0);
  T('armour 300 -> factor 0.7', () => near(v.armorFactor, 0.7));
  T('per shot to health with weakness and armour, x avg crit', () => near(v.perShotToHealth, 53.563125 * 1.072));
  T('time to kill = health / health DPS', () => near(v.ttk, 1000 / (53.563125 * 1.072 * 8.75)));
  T('armour strip 100% removes the reduction', () => near(W.versusTarget(b1, { faction: 'Grineer', health: 1, shield: 0, armor: 300 }, table, 100).armorFactor, 1));
  T('nothing left out silently: result lists what it does not model', () => b1.notModelled.includes('status damage over time'));
  // Mod audit: what of a mod's text reaches the numbers.
  const am = (name, stats) => ({ name, compatName: 'Rifle', levelStats: [{ stats }] });
  const rifle = { name: 'Test Rifle', uniqueName: '/Lotus/Weapons/Test/Rifle', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 10, reloadTime: 2, multishot: 1 };
  T('audit: a plain damage mod is counted; a handling mod is handling; unknown text is not counted', () =>
    W.auditMod(am('A', ['+165% Damage'])).verdict === 'counted' && W.auditMod(am('B', ['-60% Weapon Recoil'])).verdict === 'handling' && W.auditMod(am('B2', ['-55% Accuracy'])).verdict === 'handling' &&
    W.auditMod(am('C', ['Reveals target on Minimap for 6s.'])).verdict === 'not counted' && W.auditMod(am('D', [])).verdict === 'empty' && W.auditMod(null).verdict === 'empty');
  T('audit: a damage line beside a handling line is counted; beside unknown text it is partly counted; a stat not modelled is said so', () => {
    const h = W.auditMod(am('Heavy', ['+165% Damage', '-55% Accuracy'])), p = W.auditMod(am('P', ['+165% Damage', 'Reveals target on Minimap for 6s.'])), r = W.auditMod(am('Combo', ['+60% Chance to Gain Combo Count']));
    return h.verdict === 'counted' && h.lines.map(l => l.how).join() === 'counted,handling' && p.verdict === 'partly' && r.verdict === 'not counted' && r.lines[0].how === 'not worked out' && r.lines[0].stat === 'comboGainChance';
  });
  T('audit: every trigger has a setting now, and the first shot of a magazine too', () => {
    const kill = am('G', ['+80% Multishot', 'On Kill:\r\n+30% Multishot for 20s. Stacks up to 5x.']), reload = am('E', ['On Reload From Empty:\r\n+40% Reload Speed for 9s']);
    return W.auditMod(kill).verdict === 'set' && W.auditMod(reload).verdict === 'set' && W.auditMod(reload).lines[0].trigger === 'On Reload From Empty' && W.auditMod(am('F', ['+40% Damage on first shot in Magazine'])).verdict === 'set';
  });
  T('audit: many mods are grouped by verdict, kind of unknown text and unused stat; copies of one name count once', () => {
    const a = W.auditMods([am('A', ['+165% Damage']), am('A', ['+90% Damage', 'Reveals target on Minimap for 6s.']), am('X', ['Reveals target on Minimap for 9s.']), am('R', ['+60% Chance to Gain Combo Count']), am('Z', ['+20% Zoom'])]);
    return a.total === 4 && a.verdicts.partly === 1 && a.verdicts['not counted'] === 2 && a.verdicts.handling === 1 && a.unknown[0].key === 'Reveals target on Minimap for Ns.' && a.unknown[0].count === 2 &&
      a.notWorkedOut[0].key === 'comboGainChance' && a.handling[0].key === 'zoom' && a.mods.map(m => m.name).join('') === 'ARXZ' && W.auditPattern('+12.5% <DT_FIRE_COLOR>Heat for 9s') === 'N% <type>Heat for Ns';
  });
  T('audit: text the reader does not understand is listed with the build\'s unread lines, also under a trigger', () => {
    const r = W.computeWeapon({ weapon: rifle, mods: [{ mod: am('H', ['On Headshot:\r\nReveals target on Minimap for 6s.']), rank: 0 }, { mod: am('I', ['Enemies glow.']), rank: 0 }] });
    return r.unknown.some(u => /^H: Reveals target/.test(u)) && r.unknown.some(u => /^I: Enemies glow/.test(u));
  });

  // Triggers and conditions on mods.
  const argon = am('Argon', ['On Weak Point Hit:\r\n+135% Critical Chance when Aiming for 9s']);
  const galvScope = am('Galv', ['On Weak Point Hit:\r\n+120% Critical Chance when Aiming for 12s\r\nOn Weak Point Kill:\r\n+40% Critical Chance when Aiming for 12s. Stacks up to 5x.']);
  const bladed = am('Bladed', ['On Kill:\r\n+120% Critical Damage when Aiming for 9s']);
  const cc = (mods, conditions) => W.computeWeapon({ weapon: rifle, mods: mods.map(m => ({ mod: m, rank: 0 })), conditions });
  const p0 = cc([], {}).perShot; // the plain rifle's hit, after the game's 1/32 rounding of each damage type
  T('triggers: a weak point bonus needs the weak point hit and aiming; without either it is not counted', () =>
    near(cc([argon], {}).critChance, 0.1) && near(cc([argon], { weakPoint: true }).critChance, 0.1) && near(cc([argon], { aiming: true }).critChance, 0.1) &&
    near(cc([argon], { weakPoint: true, aiming: true }).critChance, 0.1 * 2.35));
  T('triggers: a weak point kill builds stacks with the on-kill stacks you set', () =>
    near(cc([galvScope], { weakPoint: true, aiming: true }).critChance, 0.1 * 2.2) && near(cc([galvScope], { weakPoint: true, aiming: true, galvanizedStacks: 5 }).critChance, 0.1 * 4.2) &&
    near(cc([galvScope], { weakPoint: true, aiming: true, galvanizedStacks: 9 }).critChance, 0.1 * 4.2));
  T('triggers: an on-kill bonus that needs aiming takes both; critical damage is read', () =>
    near(cc([bladed], { galvanizedStacks: 1 }).critMultiplier, 2) && near(cc([bladed], { galvanizedStacks: 1, aiming: true }).critMultiplier, 2 * 2.2));
  T('triggers: other triggers count with the one setting for them (reload, ability cast, equip, wall latch, invisible)', () => {
    const reload = am('Rc', ['On Reload:\r\n+105% Fire Rate when Aiming for 9s']), latch = am('Pj', ['During a Wall Latch gain +120% Status Chance and Critical Chance.']), spectral = am('Sp', ['+330% Damage while Invisible']);
    return near(cc([reload], { triggered: true }).fireRate, 5) && near(cc([reload], { triggered: true, aiming: true }).fireRate, 5 * 2.05) && near(cc([latch], {}).critChance, 0.1) &&
      near(cc([latch], { triggered: true }).critChance, 0.22) && near(cc([latch], { triggered: true }).statusChance, 0.22) && near(cc([spectral], {}).perShot, p0) && near(cc([spectral], { triggered: true }).perShot, p0 * 4.3, 1e-9);
  });
  // (s54) Such a part was listed as "not counted (no setting for that trigger)", with
  // the lines Pantheon cannot read, whether its setting was ticked or not.
  T('triggers: a triggered part left out is named with the setting that counts it, and is not called unread', () => {
    const cf = am('Cf', ['+60% Critical Chance and Damage when Aiming']), reload = am('Rc', ['On Reload:\r\n+105% Fire Rate when Aiming for 9s']);
    const off = cc([cf, argon, reload], {}), on = cc([cf, argon, reload], { aiming: true, weakPoint: true, triggered: true }), half = cc([reload], { triggered: true });
    const of = (r, name) => (r.waiting.find(x => x.mod === name) || { settings: null }).settings;
    return off.unknown.length === 0 && off.waiting.length === 3 && of(off, 'Cf').join() === 'aiming' && of(off, argon.name).join() === 'aiming,weakPoint' && of(off, 'Rc').join() === 'aiming,triggered' &&
      on.unknown.length === 0 && on.waiting.length === 0 && of(half, 'Rc').join() === 'aiming' && cc([galvScope], { galvanizedStacks: 2 }).waiting.every(x => x.settings.join() === 'aiming,weakPoint');
  });
  T('triggers: "Critical Chance and Damage when Aiming" is two bonuses that need aiming only', () => {
    const cf = am('Cf', ['+60% Critical Chance and Damage when Aiming']);
    return near(cc([cf], {}).critChance, 0.1) && near(cc([cf], { aiming: true }).critChance, 0.16) && near(cc([cf], { aiming: true }).critMultiplier, 3.2) && near(cc([cf], { triggered: true }).critChance, 0.1);
  });
  T('triggers: the arsenal\'s numbers count none of them', () => {
    const rows = W.kataExpected({ weapon: rifle, mods: [{ mod: argon, rank: 0 }, { mod: am('Sp', ['+330% Damage while Invisible']), rank: 0 }, { mod: am('Fc', ['+100% Damage on first shot in Magazine']), rank: 0 }], conditions: { weakPoint: true, aiming: true, triggered: true, galvanizedStacks: 5 } });
    return near(rows.find(r => r.key === 'critChance').value, 10) && near(rows.find(r => r.key === 'damage').value, 30) && near(cc([argon], {}).perShot, p0);
  });
  T('magazine edges: the first shot\'s bonus is spread over the magazine, the last shot\'s needs a magazine large enough', () => {
    const first = am('Fc', ['+100% Damage on first shot in Magazine']), last = am('Sy', ['+200% Bonus Damage on final shot. Requires Magazine 6 or higher.']), lastBig = am('Sy2', ['+200% Bonus Damage on final shot. Requires Magazine 60 or higher.']);
    return near(cc([first], {}).perShot, p0) && near(cc([first], { triggered: true }).perShot, p0 * 1.1, 1e-9) && near(cc([last], { triggered: true }).perShot, p0 * 1.2, 1e-9) && near(cc([lastBig], { triggered: true }).perShot, p0);
  });
  T('auras: a rifle aura buffs a rifle and not a shotgun or a melee weapon; a melee aura only melee', () => {
    const amp = { name: 'Rifle Amp', type: 'AURA', levelStats: [{ stats: ['Squad receives +27% Rifle Damage'] }] }, steel = { name: 'Steel Charge', type: 'AURA', levelStats: [{ stats: ['Squad receives +60% Melee Damage'] }] };
    const sword = { name: 'Test Sword', uniqueName: '/Lotus/Weapons/Tenno/Melee/LongSword/LongSword', damagePerShot: [18, 18, 84], totalDamage: 120, criticalChance: 0.05, criticalMultiplier: 1.5, procChance: 0.16, fireRate: 1, productCategory: 'Melee' };
    const shotgun = Object.assign({}, rifle, { uniqueName: '/Lotus/Weapons/Test/Shotgun/Thing' });
    const on = (w, aura, mods) => W.computeWeapon({ weapon: w, mods: mods || [], aura: { mod: aura, rank: 0 } }).perShot;
    return near(on(rifle, amp), p0 * 1.27, 1e-9) && near(on(shotgun, amp), p0) && near(on(sword, amp), 120) && near(on(sword, steel), 120 * 1.6, 1e-9) && near(on(rifle, steel), p0) &&
      near(on(rifle, amp, [{ mod: am('S', ['+165% Damage']), rank: 0 }]), p0 * (1 + 1.65 + 0.27), 1e-9) && W.auraFits(amp, rifle) && !W.auraFits(amp, sword) && W.auraFits(steel, sword) && !W.auraFits(steel, rifle);
  });
  T('rules for statuses: Hunter Munitions and Internal Bleeding are read', () => {
    const hm = W.parseStatLines('+30% chance to apply <DT_SLASH_COLOR> on Critical'), ib = W.parseStatLines(' <DT_IMPACT_COLOR>Impact Status Effects have 35% chance to apply a <DT_SLASH_COLOR>Slash Status Effect (x2 when Fire Rate is below 2.5)');
    const r = cc([am('Hm', ['+30% chance to apply <DT_SLASH_COLOR> on Critical'])], {});
    return hm[0].stat === 'procOnCrit' && hm[0].type === 'Slash' && near(hm[0].value, 0.3) && ib[0].stat === 'procOnProc' && ib[0].from === 'Impact' && ib[0].type === 'Slash' && near(ib[0].value, 0.35) && ib[0].lowFactor === 2 && ib[0].lowRate === 2.5 &&
      r.ruleProcs.length === 1 && near(r.perShot, p0) && W.parseStatLines('Enemies glow.') === null;
  });
  // ---------- Weak points ----------
  const acuity = am('Primary Acuity', ['+350% Weak Point Damage', '+350% Weak Point Critical Chance. Multishot cannot be modified.']);
  T('weak points: a head counts x3, a critical hit on it double; the share you set blends it into the damage per second', () => {
    const none = cc([], {}), all = cc([], { weakPointShare: 100 }), half = cc([], { weakPointShare: 50 }), part = cc([], { weakPointShare: 100, weakPointHead: false, weakPointMultiplier: 1.5 });
    return near(none.aimFactor, 1) && near(none.burstDps, p0 * 1.1 * 5) && near(all.weak.multiplier, 3) && near(all.weak.avgCrit, 1 + 0.1 * (2 * 2 - 1)) && near(all.perShot, p0) &&
      near(all.burstDps, p0 * 5 * 3 * 1.3) && near(half.burstDps, p0 * 5 * (0.5 * 1.1 + 0.5 * 3 * 1.3)) && near(half.sustainedDps, half.burstDps * (2 / 4)) &&
      near(part.weak.multiplier, 1.5) && near(part.weak.avgCrit, 1.1) && near(part.burstDps, p0 * 5 * 1.5 * 1.1);
  });
  T('weak points: Acuity adds to the multiplier (1.5 times on a head) and to critical chance mods, and fixes multishot', () => {
    const mods = [acuity, am('Split', ['+90% Multishot']), am('Point', ['+150% Critical Chance'])];
    const head = cc(mods, { weakPointShare: 100 }), other = cc(mods, { weakPointShare: 100, weakPointHead: false, weakPointMultiplier: 1 });
    const dead = cc(mods.concat([am('Deadhead', ['+30% to Headshot Multiplier'])]), { weakPointShare: 100 });
    const kata = W.kataExpected({ weapon: rifle, mods: mods.map(m => ({ mod: m, rank: 0 })) });
    return near(head.multishot, 1) && head.multishotLocked && near(head.critChance, 0.25) && near(head.weak.critChance, 0.6) && near(head.weak.multiplier, 8.25) && near(other.weak.multiplier, 4.5) &&
      near(dead.weak.multiplier, 10.725) && near(head.perShot, p0) && near(kata.find(x => x.key === 'multishot').value, 1) && near(cc([am('Split', ['+90% Multishot'])], {}).multishot, 1.9) &&
      W.auditMod(acuity).verdict === 'counted';
  });
  T('weak points: headshot bonuses add together and multiply the head; bodyshot damage lowers the other hits and never the arsenal number', () => {
    const aim = am('Meticulous Aim', ['+105% Headshot Damage', '-45% Bodyshot Damage']), ta = am('Target Acquired', ['+60% to Headshot Multiplier']);
    const body = cc([aim], {}), head = cc([aim, ta], { weakPointShare: 100 }), notHead = cc([aim, ta], { weakPointShare: 100, weakPointHead: false });
    return near(body.perShot, p0) && near(body.burstDps, p0 * 1.1 * 5 * 0.55) && near(head.weak.multiplier, 3 * (1 + 0.6 + 1.05)) && near(notHead.weak.multiplier, 3) &&
      W.auditMod(aim).verdict === 'counted' && W.auditMod(ta).verdict === 'counted';
  });
  T('weak points: a share above 0 sets off weak point triggers; an aura of weak point critical chance fits a gun, not a melee weapon; melee has no weak point figures', () => {
    const scope = am('Argon Scope', ['On Weak Point Hit:\r\n+135% Critical Chance when Aiming for 9s']);
    const aura = { name: 'Worthy Comradery', type: 'AURA', levelStats: [{ stats: ['Squad receives +75% Weak Point Critical Chance'] }] };
    const blade = { name: 'Test Blade', uniqueName: '/Lotus/Weapons/Tenno/Melee/LongSword/Blade', damagePerShot: [18, 18, 84], totalDamage: 120, criticalChance: 0.05, criticalMultiplier: 1.5, procChance: 0.16, fireRate: 1, productCategory: 'Melee' };
    const withAura = W.computeWeapon({ weapon: rifle, mods: [], aura: { mod: aura, rank: 0 }, conditions: { weakPointShare: 100 } });
    const roll = { name: 'Cascadia Accuracy', levelStats: [{ stats: ['On Roll:\r\n+300% Critical Chance on Weak Point Hits for 4s'] }] };
    const arc = W.computeWeapon({ weapon: rifle, mods: [], arcane: { mod: roll, rank: 0 }, conditions: { weakPointShare: 100, arcaneStacks: 1 } });
    return near(cc([scope], { aiming: true, weakPointShare: 10 }).critChance, 0.1 * 2.35) && near(cc([scope], { aiming: true }).critChance, 0.1) &&
      W.auraFits(aura, rifle) && !W.auraFits(aura, blade) && near(withAura.weak.critChance, 0.175) && near(withAura.critChance, 0.1) && near(arc.weak.critChance, 0.4) &&
      W.computeWeapon({ weapon: blade, mods: [], conditions: { weakPointShare: 100 } }).weak === null && near(W.computeWeapon({ weapon: blade, mods: [], conditions: { weakPointShare: 100 } }).aimFactor, 1);
  });
  // ---------- Weapon arcanes with rules of their own ----------
  const ar = (name, text, levels) => ({ name, levelStats: Array.from({ length: levels || 1 }, () => ({ stats: [text] })) });
  const edge = { name: 'Test Edge', uniqueName: '/Lotus/Weapons/Tenno/Melee/Hammer/Edge', damagePerShot: [18, 18, 84], totalDamage: 120, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.2, fireRate: 1, productCategory: 'Melee', heavyAttackDamage: 600 };
  const withArc = (w, a, n, rank) => W.computeWeapon({ weapon: w, mods: [], arcane: { mod: a, rank: rank || 0 }, conditions: { arcaneStacks: n } });
  const e0 = W.computeWeapon({ weapon: edge, mods: [] });
  T('arcane rules, melee: Animosity (heavy critical chance per hit), Retaliation (damage per 200 shields), Careen (frozen target), Crescendo (initial combo), Assimilation (heavy damage)', () => {
    const ani = ar('Melee Animosity', 'On Melee Hit: Gain 42% Critical Chance on your next Heavy Attack, up to 420%');
    const ret = ar('Melee Retaliation', 'Gain 30% Melee Damage for every 200 current Shields, up to 420%. Bonus halved for Overshields.');
    const car = ar('Melee Careen', 'x2.50 Melee Damage against Frozen enemies. On Roll:  Freeze enemies in a 5.5m radius with a 2s Cooldown.');
    const cre = ar('Melee Crescendo', 'On Finisher Kill: Gain 6 Initial Combo for the rest of your mission');
    const asm = ar('Melee Assimilation', 'On Shield Break:\r\n+150% Melee Damage on Heavy Attack and Heavy Attack kills restore +30% of max Shields for 20s.');
    const m = W.arcaneStacksMeaning(ani, 0);
    return near(withArc(edge, ani, 5).heavy.critChance, 0.2 * 3.1) && near(withArc(edge, ani, 5).critChance, 0.2) && near(withArc(edge, ani, 99).heavy.critChance, 0.2 * 5.2) && near(withArc(edge, ani, 0).heavy.critChance, 0.2) &&
      m.stacks === 10 && /Melee hits/.test(m.trigger) &&
      near(withArc(edge, ret, 3).perShot, e0.perShot * 1.9, 1e-9) && near(withArc(edge, ret, 99).perShot, e0.perShot * 5.2, 1e-9) &&
      near(withArc(edge, car, 1).perShot, e0.perShot * 2.5, 1e-9) && near(withArc(edge, car, 0).perShot, e0.perShot) &&
      withArc(edge, cre, 3).heavy.initialCombo === 18 && near(withArc(edge, asm, 1).heavy.perHit, e0.heavy.perHit * 2.5, 1e-9) && near(withArc(edge, asm, 1).perShot, e0.perShot);
  });
  T('arcane rules, melee: Duplicate strikes again on first-tier critical hits, Exposure adds Corrosive, Doughty adds critical damage from Puncture status chance', () => {
    const dup = ar('Melee Duplicate', 'On Base Critical Hits: 100% chance for your attack to strike a second time');
    const exp = ar('Melee Exposure', 'On Ability Cast: Gain 60% <DT_CORROSIVE_COLOR>Corrosive Damage on Melee strikes for 25s. Stacks up to 240%.');
    const dou = ar('Melee Doughty', 'Gain 1.0x Critical Damage for every 10% <DT_PUNCTURE_COLOR>Puncture Status chance on your Melee Weapon.');
    const d = withArc(edge, dup, 1), high = W.computeWeapon({ weapon: Object.assign({}, edge, { criticalChance: 1.5 }), mods: [], arcane: { mod: dup, rank: 0 }, conditions: { arcaneStacks: 1 } });
    const x = withArc(edge, exp, 2);
    return near(d.strikeFactor, 1.2) && near(d.burstDps, e0.burstDps * 1.2, 1e-9) && near(high.strikeFactor, 1.5) && near(withArc(edge, dup, 0).strikeFactor, 1) && near(withArc(rifle, dup, 1).strikeFactor, 1) &&
      Math.abs(x.perType.Corrosive - 144) < 3 && Math.abs(withArc(edge, exp, 9).perType.Corrosive - 288) < 3 && !withArc(edge, exp, 0).perType.Corrosive &&
      near(withArc(edge, dou, 1).critMultiplier, 2 + 0.3) && near(withArc(edge, dou, 0).critMultiplier, 2);
  });
  T('arcane rules, guns: Enervate, Shiver, Outburst, Kinship, Bulwark, Overcharge and Cascadia Overcharge count for the stacks you set', () => {
    const run = (text, n) => withArc(rifle, ar('A', text), n);
    return near(run('On Hit: Increase Critical Chance by 10%. Resets after 6 Big Critical Hit.', 7).critChance, 0.8) &&
      near(run('Enemies take +45% damage per <DT_FREEZE_COLOR>Cold Status', 10).perShot, p0 * 5.5, 1e-9) && near(run('Enemies take +45% damage per <DT_FREEZE_COLOR>Cold Status', 20).perShot, p0 * 5.5, 1e-9) &&
      near(run('On swapping to Secondary Weapon, consume all Combo Multipliers to increase Secondary Weapon Critical Chance and Critical Damage by 20% per Combo consumed for 30s.', 12).critChance, 0.1 * 3.4) &&
      near(run('On swapping to Secondary Weapon, consume all Combo Multipliers to increase Secondary Weapon Critical Chance and Critical Damage by 20% per Combo consumed for 30s.', 12).critMultiplier, 2 * 3.4) &&
      near(run('While Buffing Ally Warframes: +20% Critical Chance per buff', 3).critChance, 0.1 * 1.6) &&
      near(run('Gain +1% damage for each unit of armor past 1,000, up to a max of +500%.', 1).perShot, p0 * 6, 1e-9) &&
      near(run('While at or above 90% Energy: Gain 35% of Max Energy as Multishot, capped at 350%.', 1).multishot, 4.5) &&
      near(run('While Overshields Active: +300% Critical Chance', 1).critChance, 0.4) && near(run('While Overshields Active: +300% Critical Chance', 0).critChance, 0.1);
  });
  T('arcane rules, guns: Plated Round by magazine size and rank; a next-shot multiplier is kept apart; statuses by rule are passed on; utility text is handling; Kata leaves all of it out', () => {
    const big = Object.assign({}, rifle, { magazineSize: 80 }), pb = W.computeWeapon({ weapon: big, mods: [] }).perShot;
    const plated = ar('Primary Plated Round', 'On Reload: Deal increased damage per round loaded based on max magazine size. Lasts for 10s.', 3);
    const surge = withArc(rifle, ar('Secondary Surge', 'On Ability Cast: Next shot gains a Damage Multiplier for every 200 current Energy, up to x8.'), 1);
    const sharp = withArc(rifle, ar('Longbow Sharpshot', 'On Weak Point Hit: Gain +300% damage on your next shot.'), 1);
    const emp = withArc(rifle, ar('Cascadia Empowered', 'On Status Effect:\r\nDeals +750 Damage matching the Damage Type of the Status Effect'), 1).ruleProcs[0];
    const enc = withArc(rifle, ar('Secondary Encumber', 'On Status Effect: +24% chance to trigger a second random Status Effect.'), 1).ruleProcs[0];
    const cry = withArc(rifle, ar('Secondary Cryogenic', 'On <DT_PUNCTURE_COLOR> Puncture: Apply 3 <DT_FREEZE_COLOR> Cold stacks on targets within 15m.'), 1).ruleProcs[0];
    const shiver = ar('Secondary Shiver', 'Enemies take +45% damage per <DT_FREEZE_COLOR>Cold Status');
    const kata = W.kataExpected({ weapon: rifle, mods: [], arcane: { mod: shiver, rank: 0 }, conditions: { arcaneStacks: 10 } });
    return near(withArc(big, plated, 1, 2).perShot, pb * 4, 1e-9) && near(withArc(big, plated, 1, 0).perShot, pb * 2, 1e-9) && near(withArc(big, plated, 0, 2).perShot, pb) &&
      surge.nextShotMultiplier === 8 && near(surge.perShot, p0) && sharp.nextShotMultiplier === 4 &&
      emp.stat === 'damageOnProc' && emp.value === 750 && enc.stat === 'procRandom' && near(enc.value, 0.24) && cry.stat === 'procOnProc' && cry.from === 'Puncture' && cry.type === 'Cold' && cry.times === 3 &&
      W.auditMod(ar('Melee Fortification', 'On Melee Kill: +210 Armor for 10s'), 'arcane').verdict === 'handling' && W.auditMod(shiver, 'arcane').verdict === 'set' &&
      near(kata.find(x => x.key === 'damage').value, 30);
  });
  // ---------- Melee outside a normal hit ----------
  const edge2 = Object.assign({}, edge, { slideAttack: 240, range: 2.5 });
  const mm = (name, stats) => ({ name, compatName: 'Melee', levelStats: [{ stats }] });
  const me = (mods, conditions) => W.computeWeapon({ weapon: edge2, mods: mods.map(m => ({ mod: m, rank: 0 })), conditions: conditions || {} });
  T('melee: a slide attack is the game\'s slide value over a normal hit; Maiming Strike adds to critical chance mods on slides only', () => {
    const maim = mm('Maiming Strike', ['+150% Critical Chance for Slide Attack']), plain = me([]), a = me([maim]), b = me([maim, mm('True Steel', ['+120% Critical Chance'])]);
    return near(plain.slide.multiplier, 2) && near(plain.slide.hit, plain.perShot * 2) && near(plain.slide.critChance, 0.2) && near(a.slide.critChance, 0.5) && near(a.critChance, 0.2) &&
      near(b.slide.critChance, 0.2 * 3.7) && near(a.slide.avgHit, a.slide.hit * 1.5) && W.auditMod(maim).verdict === 'counted' && W.computeWeapon({ weapon: edge, mods: [] }).slide === null && cc([], {}).slide === null;
  });
  T('melee: Tennokai is a heavy attack that keeps combo; its mods add damage, critical damage, status chance, and change how often it opens', () => {
    const edgeMod = mm('Master\'s Edge', ['Enables Tennokai. Increases Tennokai damage by 60%.']), dmg = mm('Pressure', ['+120% Melee Damage']);
    const dream = mm('Dreamer\'s Wrath', ['Enables Tennokai. Increases opportunity chance by 50% and critical damage by 32% for Tennokai attacks.']);
    const merit = mm('Discipline\'s Merit', ['Enables Tennokai. Opportunities occur every 4 melee hits instead of at random.']);
    const perfect = mm('Condition\'s Perfection', ['Enables Tennokai. Increases status chance by +100% on Tennokai attacks.']);
    const flame = mm('Truth\'s Flame', ['Enables Tennokai.\r\nTennokai kills grant an additional 4s Tennokai opportunity and increase Tennokai damage by 120%.\r\n\r\nCURSE: Suffer 100 <DT_FIRE_COLOR>Heat Damage/s for 6s.']);
    const a = me([edgeMod, dmg]), d = me([dream]), f0 = me([flame]), f1 = me([flame], { galvanizedStacks: 1 });
    return me([]).heavy.tennokai === undefined && near(a.heavy.tennokai.perHit, a.heavy.perHit / 2.2 * 2.8, 1e-9) && near(a.heavy.tennokai.chance, 0.15) &&
      near(d.heavy.tennokai.chance, 0.225) && near(d.heavy.tennokai.critMultiplier, 2.64) && near(d.critMultiplier, 2) &&
      me([merit]).heavy.tennokai.every === 4 && near(me([merit]).heavy.tennokai.chance, 0.25) && near(me([perfect]).heavy.tennokai.statusChance, 0.4) && near(me([perfect]).statusChance, 0.2) &&
      near(f0.heavy.tennokai.perHit, f0.heavy.perHit) && near(f1.heavy.tennokai.perHit, f0.heavy.perHit * 2.2, 1e-9) &&
      W.auditMod(edgeMod).verdict === 'counted' && W.auditMod(flame).verdict === 'set' && W.auditMod(merit).verdict === 'counted';
  });
  T('melee: combo count chance, finisher damage and range add up and are shown; Strain Infection counts its cysts with the other triggers', () => {
    const quick = mm('Quickening', ['+40% Attack Speed', '+20% Combo Count Chance']), pun = mm('True Punishment', ['+100% Additional Combo Count Chance', '-50% Combo Duration']);
    const cov = mm('Covert Lethality', ['+16 Initial Combo', '+100% Finisher Damage']), fin = mm('Finishing Touch', ['+60% Finisher Damage']);
    const reach = mm('Reach', ['+1.5 Range']), primed = mm('Primed Reach', ['+3 Range']), rel = mm('Relentless Combination', ['+100% chance to increase Melee Combo Counter when <DT_SLASH_COLOR>Slash Status deals damage.']);
    const lifted = mm('Enduring Strike', ['+20% Additional Combo Count Chance on Lifted enemies']), strain = mm('Strain Infection', ['Melee Attacks gain +20% Critical Damage per Cyst.']);
    const r = me([quick, pun, cov, fin, reach, primed, rel]), x = r.meleeExtra, plain = me([]).meleeExtra;
    return near(x.comboPerHit, 2.2) && near(x.hitsPerTier, 20 / 2.2) && near(x.finisherBonus, 2.6) && near(x.range, 7) && near(x.rangeAdded, 4.5) && x.comboOnBleed === 1 &&
      near(plain.comboPerHit, 1) && near(plain.hitsPerTier, 20) && near(plain.finisherBonus, 1) && near(plain.range, 2.5) &&
      near(me([lifted]).meleeExtra.comboPerHit, 1) && near(me([lifted], { triggered: true }).meleeExtra.comboPerHit, 1.2) &&
      near(me([strain]).critMultiplier, 2) && near(me([strain], { triggered: true }).critMultiplier, 2 * 2.6) &&
      ['counted', 'counted', 'counted', 'counted', 'set'].join() === [reach, fin, pun, rel, lifted].map(m => W.auditMod(m).verdict).join() && cc([], {}).meleeExtra === null;
  });
  T('melee: Shattering Impact takes armour off per hit only when the weapon has Impact damage', () => {
    const sh = mm('Shattering Impact', ['<DT_IMPACT_COLOR>Impact Damage reduces enemy Armor by 6.']);
    const noImpact = W.computeWeapon({ weapon: Object.assign({}, edge2, { damagePerShot: [0, 0, 120] }), mods: [{ mod: sh, rank: 0 }] });
    return me([sh]).armorPerHit === 6 && me([sh]).meleeExtra.armorPerHit === 6 && noImpact.armorPerHit === 0 && me([]).armorPerHit === 0 && W.auditMod(sh).verdict === 'counted';
  });
  // ---------- Flat bonuses, ammo efficiency, explosions, syndicate lines, mods that exclude each other ----------
  T('flat bonuses: Final Status Chance is added after mods, flat magazine rounds on top of percentage mods; the arsenal row shows both', () => {
    const r = cc([am('Entropy Burst', ['+20 Final Status Chance']), am('S', ['+100% Status Chance']), am('Stinging Truth', ['+40 Magazine Capacity']), am('M', ['+30% Magazine Capacity'])], {});
    const kata = W.kataExpected({ weapon: rifle, mods: [{ mod: am('Entropy Burst', ['+20 Final Status Chance']), rank: 0 }] });
    return near(r.statusChance, 0.1 * 2 + 0.2) && r.magazine === 53 && near(kata.find(x => x.key === 'statusChance').value, 30);
  });
  T('ammo efficiency: a magazine lasts longer in the sustained figure, to the 75% cap; the burst figure does not change', () => {
    const none = cc([], {}), half = cc([am('E', ['+50% Ammo Efficiency'])], {}), over = cc([am('E', ['+90% Ammo Efficiency'])], {}), air = am('Z', ['+75% Ammo Efficiency while Airborne']);
    return near(half.magazineShots, 20) && near(half.burstDps, none.burstDps) && near(half.sustainedDps, none.burstDps * (4 / 6)) && near(none.sustainedDps, none.burstDps * (2 / 4)) &&
      near(over.magazineShots, 40) && near(cc([air], {}).magazineShots, 10) && near(cc([air], { triggered: true }).magazineShots, 40) && W.auditMod(air).verdict === 'set';
  });
  T('reader: a chance to explode, a syndicate line, a double element with status chance, Hata-Satya and an unsigned reload bonus', () => {
    const boom = am('Thunderbolt', ['+30% Chance to Explode (Use with Caution)']), e = cc([boom], {}).ruleProcs[0];
    const bio = am('Biotic Rounds', ['On Weak Point Kill:\r\n+150% <DT_VIRAL_COLOR>Viral and <DT_MAGNETIC_COLOR>Magnetic Damage and Status Chance for 15s']);
    const b = cc([bio], { weakPoint: true, galvanizedStacks: 1 }), hata = am('Hata-Satya', ['Each hit increases Critical Chance by 1.2%. Resets upon reloading or holstering.']);
    return e.stat === 'damageOnHit' && e.type === 'Blast' && e.value === 250 && near(e.chance, 0.3) && W.auditMod(boom).verdict === 'counted' &&
      W.auditMod(am('Blade of Truth', ['+100% Damage', "+1 'Truth'"])).verdict === 'counted' && W.auditMod(am('P', ["+1 'Purity'"])).verdict === 'handling' &&
      Math.abs(b.perType.Viral - 45) < 1.5 && Math.abs(b.perType.Magnetic - 45) < 1.5 && near(b.statusChance, 0.25) && !cc([bio], {}).perType.Viral &&
      near(cc([hata], { triggered: true }).critChance, 0.6) && near(cc([hata], {}).critChance, 0.1) &&
      near(cc([am('Aero Agility', ['100% Reload Speed while Aim Gliding'])], { triggered: true }).reload, 1) && W.auditMod(am('Amalgam', ['+85% Fire Rate', '+45% Revive Speed'])).verdict === 'counted' && W.parseStatLines('+120% COMBO COUNT CHANCE')[0].stat === 'extraComboChance';
  });
  T('mods that exclude each other are named: the same mod twice, a Primed or Amalgam version, a Galvanized or Sacrificial mod with the one it replaces', () => {
    const c = names => W.modConflicts(names.map(name => ({ name })));
    return c(['Serration', 'Serration']).length === 1 && /twice/.test(c(['Serration', 'Serration'])[0]) && c(['Primed Reach', 'Reach']).length === 1 && c(['Galvanized Chamber', 'Split Chamber']).length === 1 &&
      c(['Amalgam Serration', 'Serration']).length === 1 && c(['Sacrificial Steel', 'True Steel']).length === 1 && c(['Serration', 'Split Chamber', 'Point Strike']).length === 0 &&
      cc([am('Serration', ['+165% Damage']), am('Serration', ['+165% Damage'])], {}).conflicts.length === 1 && cc([am('Serration', ['+165% Damage'])], {}).conflicts.length === 0;
  });
  T('mods that exclude each other: the wiki\'s table (Module:Mods/data "Incompatible") by internal name and by name, with the name rules as the fallback', () => {
    const c = list => W.modConflicts(list);
    const umbral = { name: 'Umbral Fiber', uniqueName: '/U/Fiber' }, steel = { name: 'Steel Fiber', uniqueName: '/S/Fiber' }, odd = { name: 'Odd Mod', uniqueName: '/O' };
    // Without the table: the name rules (Umbral Fiber with Steel Fiber is one of the pairs; Galvanized Reflex goes with Reflex Coil, not Fury).
    const before = c([umbral, steel]).length === 1 && c([{ name: 'Galvanized Reflex' }, { name: 'Fury' }]).length === 0 && c([{ name: 'Galvanized Reflex' }, { name: 'Reflex Coil' }]).length === 1;
    W.useIncompatible({ data: { ids: { '/O': ['/S/Fiber'], '/S/Fiber': ['/O'] }, names: { 'Precision Intensify': ['Intensify'], Intensify: ['Precision Intensify'] } } });
    const withTable = c([odd, steel]).length === 1 && c([odd, umbral]).length === 0 && c([{ name: 'Precision Intensify' }, { name: 'Intensify' }]).length === 1 &&
      c([umbral, steel]).length === 1 && c([{ name: 'Serration' }, { name: 'Point Strike' }]).length === 0;
    W.useIncompatible(null);
    return before && withTable && c([odd, steel]).length === 0;
  });
  // ---------- Hit check (the Simulacrum) ----------
  const dtPlain = { Types: {} };
  const dummy = { faction: 'Grineer', health: 1e6, shield: 0, armor: 0 };
  T('hit check: every number a hit can show: body and head, plain and at each critical tier, with how often', () => {
    const r = cc([], { weakPointShare: 50 }), h = W.hitNumbers(r, dummy, dtPlain, 0), row = k => h.rows.find(x => x.key === k);
    // The test rifle: crit 10% x2. Body: hit, hit x2. Head x3: hit x3, and a critical hit on a head counts double: x3 x (2 x 2).
    return near(h.toHealth, p0) && near(row('body0').value, p0) && near(row('body1').value, p0 * 2) && row('body0').colour === 'white' && row('body1').colour === 'yellow' &&
      near(row('body0').chance, 0.9) && near(row('body1').chance, 0.1) && near(row('weak0').value, p0 * 3) && near(row('weak1').value, p0 * 3 * 4) && !row('body2') && !row('heavy0');
  });
  T('hit check: armour, a critical chance over 100%, shields and melee kinds are in the numbers', () => {
    const armoured = W.hitNumbers(cc([], {}), { faction: 'Grineer', health: 1e6, shield: 0, armor: 300 }, dtPlain, 0);
    const high = W.hitNumbers(cc([am('P', ['+1400% Critical Chance'])], {}), dummy, dtPlain, 0), hrow = k => high.rows.find(x => x.key === k);
    const shielded = W.hitNumbers(cc([], {}), { faction: 'Corpus', health: 1e6, shield: 500, armor: 0 }, dtPlain, 0);
    const melee = W.hitNumbers(me([mm('Maiming Strike', ['+150% Critical Chance for Slide Attack'])]), dummy, dtPlain, 0), mrow = k => melee.rows.find(x => x.key === k);
    return near(armoured.toHealth, p0 * 0.7) && near(hrow('body1').chance, 0.5) && near(hrow('body2').chance, 0.5) && hrow('body0').chance === 0 &&
      near(hrow('body2').value, p0 * 3) && hrow('body2').colour === 'orange' && shielded.rows.some(x => x.key === 'body0s' && x.colour === 'cyan' && x.layer === 'shield') &&
      near(mrow('heavy0').value, melee.toHealth * 5) && near(mrow('slide0').value, melee.toHealth * 2) && near(mrow('slide1').chance, 0.5) && !mrow('weak0');
  });
  T('a primary\'s class comes from the wiki\'s table when it is given, from the path when not', () => {
    const tigris = { name: 'Tigris Prime', uniqueName: '/Lotus/Weapons/Tenno/LongGuns/PrimeTigris/PrimeTigris', productCategory: 'LongGuns' };
    const buzlok = { name: 'Buzlok', uniqueName: '/Lotus/Weapons/Grineer/LongGuns/GrnSniperRifle/GrnSniperRifle', productCategory: 'LongGuns' };
    const zhuge = { name: 'Zhuge', uniqueName: '/Lotus/Weapons/Tenno/LongGuns/Zhuge/Zhuge', productCategory: 'LongGuns' };
    const other = { name: 'Other', uniqueName: '/Lotus/Weapons/Tenno/LongGuns/NewShotgun/NewShotgun', productCategory: 'LongGuns' };
    const pistol = { name: 'P', uniqueName: '/Lotus/Weapons/Tenno/Pistols/X/X', productCategory: 'Pistols' };
    const shotMod = { name: 'Point Blank', compatName: 'Shotgun', levelStats: [{ stats: ['+90% Damage'] }] };
    const before = [W.weaponClass(tigris), W.weaponClass(buzlok), W.modFits(shotMod, tigris)];
    const on = W.useWeaponClasses({ [tigris.uniqueName]: { class: 'Shotgun' }, [pistol.uniqueName]: { class: 'Shotgun' }, bad: null }, { data: { [buzlok.uniqueName]: { class: 'Rifle' }, [zhuge.uniqueName]: { class: 'Crossbow' }, [tigris.uniqueName]: { class: 'Rifle' }, x: { class: 'Nonsense' } } });
    const after = [W.weaponClass(tigris), W.weaponClass(buzlok), W.weaponClass(zhuge), W.weaponClass(other), W.weaponClass(pistol), W.modFits(shotMod, tigris)];
    const glaive = { name: 'Glaive Prime', uniqueName: '/Lotus/Weapons/Tenno/Melee/Glaives/PrimeGlaive', productCategory: 'Melee' }, sword = { name: 'Skana', uniqueName: '/Lotus/Weapons/Tenno/Melee/Skana', productCategory: 'Melee' };
    const kunai = { name: 'Kunai', uniqueName: '/Lotus/Weapons/Tenno/Pistols/Kunai', productCategory: 'Pistols' };
    const st = [{ stats: ['+1'] }], quick = { name: 'Quick Return', compatName: 'Thrown Melee', levelStats: st }, conceal = { name: 'Concealed Explosives', compatName: 'Thrown', levelStats: st }, ammo = { name: 'Rifle Ammo Mutation', compatName: 'Assault Rifle', levelStats: st };
    const kindsOff = [W.modFits(quick, glaive), W.modFits(conceal, kunai)];
    W.useWeaponClasses({ [glaive.uniqueName]: { class: 'Glaive' }, [sword.uniqueName]: { class: 'Sword' }, [kunai.uniqueName]: { class: 'Thrown' }, [buzlok.uniqueName]: { class: 'Rifle' }, [tigris.uniqueName]: { class: 'Shotgun' } });
    const kinds = [W.modFits(quick, glaive), W.modFits(quick, sword), W.modFits(quick, kunai), W.modFits(conceal, kunai), W.modFits(conceal, glaive), W.modFits(ammo, buzlok), W.modFits(ammo, tigris), W.modFits(ammo, other)];
    const mend = { name: 'Mending Shot', compatName: 'Rifle (No Aoe)', levelStats: st }, ener = { name: 'Energizing Shot', compatName: 'Pistol (No Aoe)', levelStats: st };
    const ogris = { name: 'Ogris', uniqueName: '/Lotus/Weapons/Grineer/LongGuns/Ogris', productCategory: 'LongGuns' };
    const noList = [W.modFits(mend, buzlok), W.modFits(ener, kunai)];
    const listed = W.useAreaWeapons({ [ogris.uniqueName]: { attacks: [{ name: 'Impact' }, { name: 'Explosion', shotType: 'AoE' }] }, [buzlok.uniqueName]: { attacks: [{ name: 'Shot' }] } });
    const area = [W.modFits(mend, buzlok), W.modFits(mend, ogris), W.modFits(mend, tigris), W.modFits(mend, kunai), W.modFits(ener, kunai), W.modFits(ener, buzlok)];
    const unlisted = W.useAreaWeapons(null);
    if (noList.join() !== 'false,false' || !listed || unlisted || area.join() !== 'true,false,false,false,true,false') return false;
    const off = W.useWeaponClasses(null);
    if (kindsOff.join() !== 'false,false' || kinds.join() !== 'true,false,false,true,false,true,false,false') return false;
    return before.join() === 'Rifle,Sniper,false' && on === true && after.join() === 'Shotgun,Rifle,Bow,Shotgun,Pistol,true' && off === false && W.weaponClass(tigris) === 'Rifle';
  });
  T('hit check: numbers as the game writes them are read, and matched to the hit they are', () => {
    const p = W.parseHitNumber;
    const rows = [{ key: 'body0', value: 1437.4, colour: 'white', chance: 0.9 }, { key: 'body1', value: 2874.8, colour: 'yellow', chance: 0.1 }, { key: 'weak0', value: 4312.2, colour: 'white', chance: 0.9 }];
    const m = W.matchHits(rows, [{ text: '1,437' }, { text: '2,875', colour: 'yellow' }, { text: '4.3K' }, { text: '1,500' }, { text: '2,875', colour: 'white' }, { value: 1437 }, { text: 'abc' }]);
    return p('1,437').value === 1437 && !p('1,437').short && near(p('1.4K').value, 1400) && p('1.4K').short && near(p('2,3M').value, 2300000) && p('1,437!!').value === 1437 && p('') === null && p('12a') === null &&
      m.matched.length === 4 && m.unmatched.length === 2 && m.seen.body0 === 2 && m.seen.body1 === 1 && m.seen.weak0 === 1 && m.unmatched[0].value === 1500 && m.unmatched[1].colour === 'white';
  });
  // (s54) A Kuva Nukor as the game's Arsenal showed it, 2026-11-29: Magnetic 42.3%, Hornet Strike, Scorch and
  // Primed Heated Charge: Radiation 67.2, Magnetic 28.4, Heat 215.2 (Pantheon had Heat 151.2).
  // (s54) A Stropha in the game's Arsenal, 2026-11-29: Virulent Scourge (+60% Toxin), Vicious Frost (+60%
  // Cold), Primed Pressure Point (+165%), Primed Fever Strike (+165% Toxin): Viral 1,661.5, no Toxin row.
  T('elements: a second mod of an element already combined adds to the combination (Toxin, Cold, Toxin is all Viral)', () => {
    const stropha = { name: 'Stropha', uniqueName: '/t/Stropha', productCategory: 'Melee', damagePerShot: [61.6, 74.8, 83.6].concat(new Array(17).fill(0)), totalDamage: 220, criticalChance: 0.3, criticalMultiplier: 2.4, procChance: 0.14, fireRate: 1 };
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Melee', levelStats: [{ stats }] }, rank: 0 });
    const r = W.computeWeapon({ weapon: stropha, mods: [m('VS', ['+60% <DT_POISON_COLOR>Toxin']), m('VF', ['+60% <DT_FREEZE_COLOR>Cold']), m('PPP', ['+165% Melee Damage']), m('PFS', ['+165% <DT_POISON_COLOR>Toxin'])], conditions: {} });
    const two = W.computeWeapon({ weapon: stropha, mods: [m('VS', ['+60% <DT_POISON_COLOR>Toxin']), m('VF', ['+60% <DT_FREEZE_COLOR>Cold']), m('H', ['+60% <DT_FIRE_COLOR>Heat']), m('PFS', ['+165% <DT_POISON_COLOR>Toxin'])], conditions: {} });
    return r.preTypes.Toxin === undefined && near(r.preTypes.Viral, 220 * 2.85) && Math.abs(r.preTypes.Viral * 2.65 - 1661.5) < 0.06 &&
      near(two.preTypes.Viral, 220 * 2.85) && near(two.preTypes.Heat, 220 * 0.6) && two.preTypes.Toxin === undefined;
  });
  // (s54) Read in the game on a player's loadouts, 2026-11-29: Tenacious Bond on the companion (Acceltra 6.16x ->
  // 7.4x, Stropha 2.4x -> 3.6x, Akarius 1.8x -> 3x); Amalgam Furax Body Count on the melee weapon (Kuva Nukor fire rate
  // 16 -> 20.5, and no change on the Strun Wraith beside it).
  T('loadout: a mod on another weapon or on the companion gives this weapon what its words say, and only the kind of weapon they name', () => {
    const m = (name, line) => ({ mod: { name, uniqueName: '/t/' + name, levelStats: [{ stats: ['x'] }, { stats: [line] }] }, rank: 1 });
    const sources = [{ from: 'Furax Wraith', mods: [m('Amalgam Furax Body Count', '+15s Combo Duration\r\n+45% Fire Rate for Secondary Weapons '), m('Amalgam Ripkas True Steel', '+187% Critical Chance (x2 for Heavy Attacks)\r\n+20% Reload Speed on Shotguns')] },
      { from: 'your companion', mods: [m('Tenacious Bond', 'Headshot kills reduce Companion Recovery timer by 3s. If the Companion\'s Critical Chance is over 50% then you gain +1.2x Final Critical Damage Multiplier.'),
        m('Reinforced Bond', 'If the Companion exceeds 1200 Max Shields or Overshields then your fire rate is increased 60%. Reloading restores 150 Overshields to your companion.'), null] }];
    const gun = (name, cat, more) => Object.assign({ name, uniqueName: '/t/' + name, productCategory: cat, damagePerShot: [10].concat(new Array(19).fill(0)), totalDamage: 10, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 10, magazineSize: 10, reloadTime: 2 }, more || {});
    const pistol = gun('Nukor', 'Pistols'), rifle = gun('Rifle', 'LongGuns'), blade = gun('Blade', 'Melee');
    const names = w => W.gearGifts(w, sources).map(g => g.name).join(), sum = w => W.giftSum(W.gearGifts(w, sources));
    const tb = W.gearGifts(blade, sources)[0];
    const crit = W.computeWeapon({ weapon: rifle, mods: [{ mod: { name: 'VS', compatName: 'Rifle', levelStats: [{ stats: ['+120% Critical Damage'] }] }, rank: 0 }], extraSum: W.giftSum([tb]), conditions: {} });
    // (s54) A bond mod is left out when what it waits for is known not to hold, and counted when it holds or is not known.
    const withFacts = facts => W.gearGifts(rifle, [Object.assign({}, sources[1], { companion: facts })]);
    const low = withFacts({ critChance: 0.25, shields: 900 }), high = withFacts({ critChance: 1.075, shields: 1500 });
    if (!(low.every(g => g.met === false) && W.giftSum(low).critMultiplierFlat === undefined && high.every(g => g.met === true) && near(W.giftSum(high).critMultiplierFlat, 1.2) && tb.met === null)) return false;
    return names(pistol) === 'Amalgam Furax Body Count,Tenacious Bond,Reinforced Bond' && near(sum(pistol).fireRate, 1.05) && near(sum(pistol).critMultiplierFlat, 1.2) &&
      names(rifle) === 'Tenacious Bond,Reinforced Bond' && near(sum(rifle).fireRate, 0.6) && names(blade) === 'Tenacious Bond' && sum(blade).fireRate === undefined &&
      /over 50%/.test(tb.needs) && W.gearGifts(pistol, sources)[0].needs === '' && near(crit.critMultiplier, 2 * 2.2 + 1.2) && W.gearGifts(pistol, []).length === 0 && W.gearGifts(pistol, null).length === 0;
  });
  // (s54) A Strun Wraith in the game: 4.8 s with a magazine of 16 and +60% reload speed.
  T('reload: a weapon that loads one shell at a time takes longer with a larger magazine; its own magazine gives the game data\'s time', () => {
    const strun = { name: 'Strun Wraith', uniqueName: '/t/StrunWraith', productCategory: 'LongGuns', damagePerShot: [26, 6, 8].concat(new Array(17).fill(0)), totalDamage: 40, criticalChance: 0.18, criticalMultiplier: 2.2, procChance: 0.04, fireRate: 2.5, magazineSize: 10, reloadTime: 5 };
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Shotgun', levelStats: [{ stats }] }, rank: 0 });
    const r = W.computeWeapon({ weapon: strun, mods: [m('Mag', ['+60% Magazine Capacity']), m('Hands', ['+60% Reload Speed'])], conditions: {} }), plain = W.computeWeapon({ weapon: strun, mods: [], conditions: {} });
    const other = W.computeWeapon({ weapon: Object.assign({}, strun, { name: 'Other Gun' }), mods: [m('Mag', ['+60% Magazine Capacity']), m('Hands', ['+60% Reload Speed'])], conditions: {} });
    return r.magazine === 16 && near(r.reload, (0.5 + 0.45 * 16) / 1.6) && Math.abs(r.reload - 4.8) < 0.05 && near(plain.reload, 5) && near(other.reload, 5 / 1.6) &&
      Object.entries(W.SHELL_RELOAD).length === 8 && near(W.SHELL_RELOAD.Felarx.delay + 6 * W.SHELL_RELOAD.Felarx.each, 3.7) && near(W.SHELL_RELOAD['Kuva Zarr'].delay + 5 * W.SHELL_RELOAD['Kuva Zarr'].each, 4.8);
  });
  // (s54) A Burston (4) and Akarius (6.93) in the game's Arsenal.
  T('fire rate: a burst weapon shows bursts a second, from the wiki, and counts shots at the game data\'s rate', () => {
    const burston = { name: 'Burston', uniqueName: '/t/Burston', productCategory: 'LongGuns', trigger: 'BURST', damagePerShot: [10, 10, 10].concat(new Array(17).fill(0)), totalDamage: 30, criticalChance: 0.06, criticalMultiplier: 1.6, procChance: 0.18, fireRate: 7.8328986, magazineSize: 45, reloadTime: 2 };
    const auto = Object.assign({}, burston, { name: 'Auto', uniqueName: '/t/Auto', trigger: 'AUTO' }), bare = Object.assign({}, burston, { name: 'Bare', uniqueName: '/t/Bare' });
    const n = window.PantheonAttacks.burstRates([burston, auto, bare], { '/t/Burston': { attacks: [{ name: 'Incarnon Form', fireRate: 20 }, { name: 'Normal Attack', fireRate: 5 }] }, '/t/Auto': { attacks: [{ name: 'Normal Attack', fireRate: 5 }] } });
    const delay = [{ mod: { name: 'CD', uniqueName: '/t/CD', compatName: 'Rifle', levelStats: [{ stats: ['-20% Fire Rate'] }] }, rank: 0 }];
    const r = W.computeWeapon({ weapon: burston, mods: delay, conditions: {} }), a = W.computeWeapon({ weapon: auto, mods: delay, conditions: {} }), b = W.computeWeapon({ weapon: bare, mods: delay, conditions: {} });
    // (s54) A burst weapon with one attack takes the rate from the wiki's rates table: a Perigale 2.
    const peri = Object.assign({}, burston, { name: 'Perigale', uniqueName: '/t/Perigale', fireRate: 6.06 }), held = Object.assign({}, auto, { uniqueName: '/t/Held' });
    W.useRateFacts({ data: { '/t/Perigale': { name: 'Perigale', burst: { count: 4, delay: 0.04, rate: 2 } }, '/t/Held': { name: 'Held', burst: { count: 2, delay: 0, rate: 3 } }, '/t/Charge': { name: 'C', chargeTime: 1 } } });
    const batt = Object.assign({}, burston, { name: 'Battacor', uniqueName: '/t/Battacor', trigger: 'Auto Burst', fireRate: 3.57 });
    const facts = W.burstFacts(), n2 = window.PantheonAttacks.burstRates([peri, held], {}, facts) + (window.PantheonAttacks.burstRates([batt], { '/t/Battacor': { attacks: [{ name: 'Auto Burst', fireRate: 2.5 }, { name: 'Charge', fireRate: 5 }] } }, facts) === 1 && near(W.computeWeapon({ weapon: batt, mods: [], conditions: {} }).arsenalFireRate, 2.5) ? 0 : 5);
    W.useRateFacts({});
    if (!(n2 === 1 && peri.burstRate === 2 && held.burstRate === undefined && facts['/t/Charge'] === undefined && near(W.computeWeapon({ weapon: peri, mods: [], conditions: {} }).arsenalFireRate, 2))) return false;
    return n === 1 && burston.burstRate === 5 && auto.burstRate === undefined && near(r.arsenalFireRate, 4) && near(r.fireRate, 7.8328986 * 0.8) && near(a.arsenalFireRate, 7.8328986 * 0.8) && near(b.arsenalFireRate, 7.8328986 * 0.8);
  });
  // (s54) A Vectis in the game, 2026-11-30: Semi-Rifle Cannonade with Critical Delay, fire rate 1.5 with a lock.
  T('fire rate: a Cannonade mod fixes the fire rate, whatever else is fitted', () => {
    const vectis = { name: 'Vectis', uniqueName: '/t/Vectis', productCategory: 'LongGuns', trigger: 'SEMI', damagePerShot: [90, 78.75, 56.25].concat(new Array(17).fill(0)), totalDamage: 225, criticalChance: 0.25, criticalMultiplier: 2, procChance: 0.3, fireRate: 1.5, magazineSize: 1, reloadTime: 1 };
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Rifle', levelStats: [{ stats }] }, rank: 0 });
    const delay = m('Critical Delay', ['+200% Critical Chance', '-20% Fire Rate']), cannon = m('Semi-Rifle Cannonade', ['+240% Damage', '+1.5 Punch Through']), speed = m('Speed Trigger', ['+60% Fire Rate']);
    const locked = W.computeWeapon({ weapon: vectis, mods: [cannon, delay, speed], conditions: {} }), free = W.computeWeapon({ weapon: vectis, mods: [delay], conditions: {} });
    return near(locked.arsenalFireRate, 1.5) && near(locked.fireRate, 1.5) && locked.fireRateLocked === true && near(locked.critChance, 0.75) && near(free.arsenalFireRate, 1.2) && free.fireRateLocked === false;
  });
  // (s54) A Panzer Vulpaphyla's claws in the game's Arsenal, 2026-11-30: Bite, Maul, Sepsis Claws, Radon Claws, Flame
  // Gland, Shock Collar, Venom Teeth: critical chance 107.5%, critical damage 8x, status 76.2%, Toxin 2,167.2,
  // Radiation 232.2, Slash 193.5, Total 2,592.9.
  T('companion claws: worked out from the wiki\'s attack with the claws\' own mods; Sepsis Claws turns every element to Toxin and leaves a mod\'s Radiation', () => {
    const gear = { companions: { '/t/Panzer': { attacks: [{ name: 'Panzer Claws', damage: { Slash: 45, Toxin: 45 }, critChance: 0.25, critMultiplier: 2, statusChance: 0.125 }] } } };
    const rec = window.PantheonCompanion.clawsRecord(gear, { uniqueName: '/t/Panzer' }, window.PantheonDamage.SLOTS);
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Claws', levelStats: [{ stats }] }, rank: 0 });
    const mods = [m('Bite', ['+330% Critical Chance', '+220% Critical Damage']), m('Maul', ['+330% Melee Damage']), m('Sepsis Claws', ['+330% <DT_POISON_COLOR>Toxin', '+330% Status Chance', 'Converts all elemental damage from these claws to <DT_POISON_COLOR>Toxin damage']),
      m('Radon Claws', ['+60% <DT_RADIATION_COLOR>Radiation', '+80% Critical Damage']), m('Flame Gland', ['+60% <DT_FIRE_COLOR>Heat', '+60% Status Chance']), m('Shock Collar', ['+60% <DT_ELECTRICITY_COLOR>Electricity', '+60% Status Chance']), m('Venom Teeth', ['+60% <DT_POISON_COLOR>Toxin', '+60% Status Chance'])];
    const r = W.computeWeapon({ weapon: rec, mods, conditions: {} }), shown = t => r.preTypes[t] * (1 + r.damageBonus), off = (a, b) => Math.abs(a - b) < 0.06;
    return rec.totalDamage === 90 && near(r.critChance, 1.075) && near(r.critMultiplier, 8) && off(r.statusChance * 100, 76.25) && off(shown('Toxin'), 2167.2) && off(shown('Radiation'), 232.2) && off(shown('Slash'), 193.5) &&
      off(r.preTotal * (1 + r.damageBonus), 2592.9) && r.preTypes.Gas === undefined && r.preTypes.Electricity === undefined && window.PantheonCompanion.clawsRecord(gear, { uniqueName: '/t/None' }, window.PantheonDamage.SLOTS) === null;
  });
  T('bonus element: a Kuva, Tenet or Coda weapon\'s bonus element is part of the base damage its elemental mods work on', () => {
    const slots = window.PantheonDamage.SLOTS, dps = new Array(20).fill(0); dps[slots.indexOf('Radiation')] = 21;
    const nukor = { name: 'Kuva Nukor', uniqueName: '/t/KuvaNukor', productCategory: 'Pistols', damagePerShot: dps, totalDamage: 21, criticalChance: 0.07, criticalMultiplier: 5, procChance: 0.5, fireRate: 10 };
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Pistol', levelStats: [{ stats }] }, rank: 0 });
    const mods = [m('Scorch', ['+60% <DT_FIRE_COLOR>Heat']), m('Hornet', ['+220% Damage']), m('PHC', ['+165% <DT_FIRE_COLOR>Heat'])];
    const r = W.computeWeapon({ weapon: nukor, mods, valence: { element: 'Magnetic', percent: 42.3 }, conditions: {} }), plain = W.computeWeapon({ weapon: nukor, mods, conditions: {} });
    const shown = (x, t) => x.preTypes[t] * (1 + x.damageBonus);
    return near(shown(r, 'Radiation'), 67.2) && near(shown(r, 'Magnetic'), 21 * 0.423 * 3.2) && near(shown(r, 'Heat'), 21 * 1.423 * 2.25 * 3.2) && Math.abs(shown(r, 'Heat') - 215.2) < 0.06 &&
      near(shown(plain, 'Heat'), 151.2) && plain.preTypes.Magnetic === undefined;
  });
  // (s57) Cat's Eye on the companion: +60% critical chance after the mods, counted as up and said so.
  T("Weapon: Cat's Eye on an Adarza Kavat adds final critical chance to every weapon, counted while it is up", () => {
    const W = window.PantheonWeapon;
    const rifle = { name: 'R', uniqueName: '/Lotus/Weapons/R', productCategory: 'LongGuns', damagePerShot: [10, 0, 0], totalDamage: 10, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, multishot: 1, magazineSize: 30, reloadTime: 2 };
    const src = [{ from: 'Adarza Kavat', mods: [{ mod: { name: "Cat's Eye", levelStats: [{ stats: ['Adarza Kavat grants 60% increased critical chance for 10s to allies within 25m every 20s.'] }] }, rank: 3 }] }];
    const g = W.gearGifts(rifle, src), r = W.computeWeapon({ weapon: rifle, mods: [], conditions: {}, extraSum: W.giftSum(g) });
    return g.length === 1 && g[0].met === null && /10 s/.test(g[0].needs) && Math.abs(r.critChance - 0.8) < 1e-9;
  });

  // (s57) Condition Overload-style bonuses by the WARFRAME Wiki's "Condition Overload (Mechanic)" page: how each attack
  // takes it (a made-up catalog in the page's shape; the real one is app/data/wiki/condition-overload.json).
  T('Condition Overload: "add" sits beside Serration and is not raised by final multipliers; "multiply" multiplies; an explosion and a "none" attack get none; a charged shot takes its uncharged share; a fixed base and a stance share count', () => {
    W.useConditionOverload({ attacks: [
      { weapons: ['Testgun'], attack: 'Normal Attack', mode: 'multiply', share: 1 },
      { weapons: ['Homer'], attack: 'Normal Attack', mode: 'none', share: 0 },
      { weapons: ['Artemis Bow'], attack: 'Uncharged/Charged Attack', mode: 'add', share: 0.3125, fixed: 75 }], stances: { 'Test Stance': { Neutral: 0.5, 'Heavy Attack': 2 } } });
    const ga2 = { galvanizedStacks: 2, statusTypes: 3 }, mods = [{ mod: serration, rank: 0 }, { mod: galvAptitude, rank: 0 }];
    const run = (w, extra) => W.computeWeapon(Object.assign({ weapon: w, mods, conditions: ga2 }, extra || {}));
    const add = run(braton), withFinal = run(braton, { extraSum: { finalDamage: 1 } }), mul = run(Object.assign({}, braton, { name: 'Testgun' }));
    const none = run(Object.assign({}, braton, { name: 'Homer' })), child = run(Object.assign({}, braton, { coChild: true })), charged = run(Object.assign({}, braton, { coShare: 0.5 }));
    const plain = W.computeWeapon({ weapon: braton, mods: [{ mod: serration, rank: 0 }] });
    const artemis = run(Object.assign({}, braton, { name: 'Artemis Bow' })), artemisPlain = W.computeWeapon({ weapon: Object.assign({}, braton, { name: 'Artemis Bow' }), mods: [{ mod: serration, rank: 0 }] });
    const ok = near(add.damageFactor, 2.65 + 2.4) && near(add.perShot / plain.perShot, (2.65 + 2.4) / 2.65)
      // Add with a x2 final multiplier: Base x (2.65 x 2 + 2.4), not (2.65 + 2.4) x 2.
      && near(withFinal.perShot / plain.perShot, (2.65 * 2 + 2.4) / 2.65)
      && near(mul.perShot / plain.perShot, 1 + 2.4) && mul.conditionOverload.mode === 'multiply'
      && near(none.perShot, plain.perShot) && none.conditionOverload.mode === 'none' && near(child.perShot, plain.perShot) && /explosion/.test(child.conditionOverload.why)
      && near(charged.perShot / plain.perShot, (2.65 + 2.4 * 0.5) / 2.65)
      // Artemis Bow: 75 x 2.4 added to each arrow, whatever its own damage.
      && near(artemis.perShot - artemisPlain.perShot, 75 * 2.4);
    W.useConditionOverload({ attacks: [] });
    return ok;
  });
})(window.PantheonTest);

// (2026-12-19) The reviewers' findings of 2026-12-19, one test each: the wiki weapon tables read again (rows the old
// copies lacked, rows filed under another thing's id), the kind of an exalted or companion weapon, an Arch-gun's two
// arcanes from an equipped config, Vinquibus's melee half, the Arch-gun of "last used equipment", one Mausolon in the
// list, Garuda's Talons among the exalted weapons, and the stances of a weapon's class. The game ids are DE's own
// (public game data); the weapons, mods, arcanes, loadouts and missions built here are made up. Parts of
// app/js/hephaestus.js are read from the file and run against made-up state, as hephaestus-speed.tests.js does.
(function (T0) {
  const T = (name, fn) => T0('weapon fixes 12-19: ' + name, fn);
  const W = window.PantheonWeapon, L = window.PantheonLoadout, A = window.PantheonAbilities;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  const table = name => { try { return JSON.parse(read('/data/wiki/' + name + '.json')).data || {}; } catch (e) { return {}; } };
  const src = read('/js/hephaestus.js');
  // A top-level function of hephaestus.js (from "function name(" to the closing brace at the start of a line), or a
  // top-level const line.
  const fn = name => { const i = src.indexOf('\nfunction ' + name + '('), j = i < 0 ? -1 : src.indexOf('\n}\n', i); return i < 0 || j < 0 ? '' : src.slice(i, j + 3); };
  const constLine = name => (new RegExp('^const ' + name + ' = .*$', 'm').exec(src) || [''])[0];
  const run = (code, names, state) => new Function('S', 'with (S) { ' + code + '\nreturn { ' + names.join(', ') + ' }; }')(new Proxy(state, { has: (t, k) => k in t }));
  const st = [{ stats: ['+1'] }];

  // ---- 1. The wiki's weapon tables hold the weapons the old copies lacked ----
  // The weapon-slots table must have a row for every weapon in DE's export (its class decides which kind mods and
  // stances fit): an engine test cannot read the export, so it checks a short list the table must hold (update_wiki_
  // tables.py --slots prints every weapon of DE's export it lacks).
  const ID = {
    rainShine: '/Lotus/Weapons/Sentients/SentEntBryskoFists/SentEntBryskoFistWeaponPlayer', dabormu: '/Lotus/Weapons/Sentients/SentEntTonfa/SentEntTonfaWeapon',
    vondar: '/Lotus/Weapons/Sentients/SentBryskoShotgun/SentBryskoShotgunPlayer', vitricaPrime: '/Lotus/Weapons/Tenno/Melee/Swords/PrimeVitrica/PrimeVitrica',
    rautaPrime: '/Lotus/Weapons/Tenno/LongGuns/PrimeRauta/PrimeRauta', mandonel: '/Lotus/Weapons/Tenno/Archwing/Primary/TnConcreteArchgun/TnConcreteArchgunWeapon',
    decon: '/Lotus/Types/Sentinels/SentinelWeapons/SentGlaiveWeapon', deconPrime: '/Lotus/Types/Sentinels/SentinelWeapons/DeconstructorPrime/PrimeHeliosGlaiveWeapon',
    vinqRifle: '/Lotus/Weapons/Tenno/Bayonet/TnBayonetRifleWeapon', vinqMelee: '/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon',
    noctua: '/Lotus/Powersuits/Pagemaster/ExaltedBook', clones: '/Lotus/Powersuits/Ninja/NinjaStormWeapon', clonesPrime: '/Lotus/Powersuits/Ninja/NinjaStormWeaponPrime',
    wyrm: '/Lotus/Types/Sentinels/SentinelPowersuits/WyrmPowerSuit', wyrmPrime: '/Lotus/Types/Sentinels/SentinelPowersuits/PrimeWyrmPowerSuit'
  };
  T('the weapon tables hold Rain & Shine, Dabormu, Vondar, Vitrica Prime, Rauta Prime, the Mandonel and both Deconstructors (rows the old copies lacked)', () => {
    const slots = table('weapon-slots'), extras = table('weapon-extras'), melee = table('weapon-melee'), attacks = table('weapon-attacks');
    const mustSlots = ['rainShine', 'dabormu', 'vondar', 'vitricaPrime', 'rautaPrime', 'mandonel', 'decon', 'deconPrime', 'vinqRifle', 'vinqMelee'];
    const missing = mustSlots.filter(k => !slots[ID[k]]).concat(['rainShine', 'dabormu', 'vondar'].filter(k => !extras[ID[k]] || !attacks[ID[k]]).map(k => k + ' (extras or attacks)'),
      ['rainShine', 'dabormu'].filter(k => !melee[ID[k]]).map(k => k + ' (melee)'));
    if (missing.length) return 'no row for ' + missing.join(', ');
    return slots[ID.decon].class === 'Glaive' && slots[ID.deconPrime].class === 'Glaive' && slots[ID.mandonel].class === 'Archgun';
  });
  T('Vinquibus: the rifle keeps its own rows, and its melee half has its own under the game\'s id for it', () => {
    const slots = table('weapon-slots'), extras = table('weapon-extras'), melee = table('weapon-melee'), attacks = table('weapon-attacks');
    return slots[ID.vinqRifle].class !== 'Bayonet' && !slots[ID.vinqRifle].stance && extras[ID.vinqRifle].name === 'Vinquibus (Primary)' && !melee[ID.vinqRifle] &&
      slots[ID.vinqMelee].class === 'Bayonet' && melee[ID.vinqMelee].name === 'Vinquibus (Melee)' && attacks[ID.vinqMelee].attacks[0].name === 'Normal Attack';
  });

  // ---- 2. Wyrm and Wyrm Prime each have their own companion row ----
  T('gear.json: Wyrm\'s row is Wyrm\'s and Wyrm Prime has its own under its own id (the wiki files it under Wyrm\'s)', () => {
    let gear = {};
    try { gear = JSON.parse(read('/data/wiki/gear.json')).data.companions || {}; } catch (e) { return 'gear.json not read'; }
    const byName = {};
    for (const [k, v] of Object.entries(gear)) (byName[v.name] = byName[v.name] || []).push(k);
    const twice = Object.keys(byName).filter(n => byName[n].length > 1);
    return gear[ID.wyrm] && gear[ID.wyrm].name === 'Wyrm' && gear[ID.wyrmPrime] && gear[ID.wyrmPrime].name === 'Wyrm Prime' && !twice.length;
  });

  // ---- 3. Exalted and companion weapons of a kind take that kind's mods ----
  T('Noctua takes the Tome mods, Shadow Clones the dagger mods, the Deconstructors the Thrown Melee mods (not the two Volatile ones)', () => {
    const noctua = { name: 'Noctua', uniqueName: ID.noctua, productCategory: 'Pistols' };
    const clones = { name: 'Shadow Clones', uniqueName: ID.clones, productCategory: 'Melee' }, clonesPrime = Object.assign({}, clones, { name: 'Shadow Clones Prime', uniqueName: ID.clonesPrime });
    const decon = { name: 'Deconstructor', uniqueName: ID.decon, productCategory: 'SentinelWeapons' }, deconPrime = { name: 'Deconstructor Prime', uniqueName: ID.deconPrime, productCategory: 'SentinelWeapons' };
    const sword = { name: 'Test Sword', uniqueName: '/Lotus/Weapons/Tenno/Melee/TestSword', productCategory: 'Melee' };
    const canticle = { name: 'Test Canticle', compatName: 'Tome', levelStats: st }, covert = { name: 'Covert Lethality', compatName: 'Daggers', levelStats: st };
    const power = { name: 'Power Throw', compatName: 'Thrown Melee', levelStats: st }, volatile = { name: 'Volatile Rebound', compatName: 'Thrown Melee', levelStats: st };
    const off = [W.modFits(canticle, noctua), W.modFits(covert, clones), W.modFits(power, decon)];
    // The wiki's tables as they stand: the exalted ones are "Exalted Weapon"; the Deconstructor Prime is left out to
    // show the class comes with no row too.
    W.useWeaponClasses({ [ID.noctua]: { class: 'Exalted Weapon' }, [ID.clones]: { class: 'Exalted Weapon' }, [ID.clonesPrime]: { class: 'Exalted Weapon' }, [ID.decon]: { class: 'Glaive' }, [sword.uniqueName]: { class: 'Sword' } });
    const on = [W.modFits(canticle, noctua), W.modFits(covert, clones), W.modFits(covert, clonesPrime), W.modFits(power, decon), W.modFits(power, deconPrime),
      W.modFits(volatile, decon), W.modFits(covert, sword), W.modFits(canticle, clones), W.modFits(power, clones)];
    W.useWeaponClasses(null);
    return off.join() === 'false,false,false' && on.join() === 'true,true,true,true,true,false,false,false,false';
  });

  // ---- 4. An Arch-gun's equipped config fills both arcane slots ----
  T('opening an Arch-gun config puts the Primary arcane in the first slot and the Secondary one in the second; another weapon\'s config empties the second', () => {
    const code = fn('forgeFromEquipped');
    if (!code) return 'forgeFromEquipped not found';
    const arc = (name, id) => ({ name, uniqueName: '/Test/Arcanes/' + id, levelStats: [{ stats: ['+10% Damage'] }, { stats: ['+20% Damage'] }] });
    const prim = arc('Primary Testing', 'Prim'), sec = arc('Secondary Testing', 'Sec');
    const idx = { arcaneById: new Map([prim, sec].map(a => [a.uniqueName, a])), modById: new Map(), stanceById: new Map() };
    const state = { forge: { conditions: {}, use: {}, arcane: null, arcane2: { id: '/Test/Arcanes/Stale', rank: 0 } }, account: { rivens: [] }, CONFIG_LETTERS: ['A', 'B', 'C'],
      forgeRivenType: () => null, forgePlaceOwn: () => ({ mods: [], exilus: '', stance: '' }), forgeOwnPerks: () => null, forgeFromLoadout: () => null, PantheonWeapon: W };
    const f = run(code, ['forgeFromEquipped'], state).forgeFromEquipped;
    const cfg = { config: 0, mods: [], exilus: null, stance: null, arcanes: [{ type: sec.uniqueName, rank: 1 }, { type: prim.uniqueName, rank: 5 }] };
    f(idx, { name: 'Test Arch-gun', uniqueName: '/Test/ArchGun', productCategory: 'SpaceGuns' }, {}, cfg);
    const gun = [state.forge.arcane && state.forge.arcane.id, state.forge.arcane && state.forge.arcane.rank, state.forge.arcane2 && state.forge.arcane2.id, state.forge.arcane2 && state.forge.arcane2.rank];
    state.forge.arcane2 = { id: '/Test/Arcanes/Stale', rank: 0 };
    f(idx, { name: 'Test Rifle', uniqueName: '/Test/Rifle', productCategory: 'LongGuns' }, {}, Object.assign({}, cfg, { arcanes: [{ type: prim.uniqueName, rank: 1 }] }));
    return gun.join() === [prim.uniqueName, 1, sec.uniqueName, 1].join() && state.forge.arcane.id === prim.uniqueName && state.forge.arcane2 === null;
  });

  // ---- 5. Vinquibus's melee half is a weapon of its own ----
  T('Vinquibus (Melee): a record from the wiki\'s rows (its normal attack 182 Puncture + 78 Slash, heavy 2,600, reach 3 m), and the Weapon tab lists it when DE\'s export does not', () => {
    const attacks = table('weapon-attacks'), melee = table('weapon-melee');
    const item = { id: ID.vinqMelee, name: 'Vinquibus (Melee)', productCategory: 'Melee' };
    const w = W.wikiWeapon(item, attacks[ID.vinqMelee], melee[ID.vinqMelee]);
    const T_ = W.TYPES;
    const ok = w && w.uniqueName === ID.vinqMelee && w.productCategory === 'Melee' && w.totalDamage === 260 && w.damagePerShot[T_.indexOf('Puncture')] === 182 && w.damagePerShot[T_.indexOf('Slash')] === 78 &&
      w.criticalChance === 0.4 && w.criticalMultiplier === 3.2 && w.procChance === 0.2 && w.heavyAttackDamage === 2600 && w.range === 3 && W.isMelee(w) && W.weaponClass(w) === 'Melee' &&
      W.wikiWeapon(item, null, null) === null && W.wikiWeapon(item, { attacks: [{ damage: {} }] }, null) === null;
    if (!ok) return 'record: ' + JSON.stringify(w);
    // The list is the aliases marked wiki (app/data/aliases.json through PantheonCodex.wikiOnly), named as Muninn names it.
    const code = fn('forgeWikiOnlyWeapons');
    const listWith = ids => run(code, ['forgeWikiOnlyWeapons'], { wiki: { weaponAttacks: attacks, weaponMelee: melee }, forgeList: () => ids.map(uniqueName => ({ uniqueName })), PantheonWeapon: W, PantheonCodex: window.PantheonCodex }).forgeWikiOnlyWeapons();
    const without = listWith([ID.vinqRifle]), withIt = listWith([ID.vinqRifle, ID.vinqMelee]);
    return without.length === 1 && without[0].name === 'Vinquibus (melee)' && without[0].uniqueName === ID.vinqMelee && withIt.length === 0;
  });

  // ---- 6. "Display last used equipment" fills the Arch-gun from the mission history ----
  T('last used equipment: the Arch-gun of the newest mission that had one (HEAVY_GUN_SLOT), not taken from a loadout', () => {
    const id = n => String(n).repeat(24).slice(0, 24), FRAME = id('a'), GUN = id('1'), HEAVY = id('6'), HEAVY2 = id('7');
    const presets = [{ id: id('c'), name: 'Made-up', items: { frame: FRAME, primary: GUN, archgun: HEAVY }, configs: { archgun: 1 } }];
    const lo = L.lastUsed([{ endedAt: 2000, used: [{ slot: 'SUIT_SLOT', itemId: FRAME }, { slot: 'LONG_GUN_SLOT', itemId: GUN }] }, { endedAt: 1000, used: [{ slot: 'SUIT_SLOT', itemId: FRAME }, { slot: 'HEAVY_GUN_SLOT', itemId: HEAVY2 }] }], presets);
    const same = L.lastUsed([{ endedAt: 2000, used: [{ slot: 'SUIT_SLOT', itemId: FRAME }, { slot: 'HEAVY_GUN_SLOT', itemId: HEAVY.toUpperCase() }] }], presets);
    return L.LOG_SLOT.HEAVY_GUN_SLOT === 'archgun' && lo.slots.archgun.itemId === HEAVY2 && !lo.slots.archgun.assumed && lo.slots.archgun.older === true &&
      same.slots.archgun.itemId === HEAVY && same.slots.archgun.config === 1 && !same.slots.archgun.assumed;
  });

  // ---- 7. One Mausolon in the weapon list ----
  T('the Weapon tab\'s list has one record for each game id (DE\'s export lists the Mausolon three times)', () => {
    const code2 = constLine('WEAPON_PRODUCTS') + '\n' + (/^function forgeIsBenchWeapon\(w\) .*$/m.exec(src) || [''])[0] + '\n' + fn('forgeBenchWeapons');
    const gun = (name, uniqueName, more) => Object.assign({ name, uniqueName, productCategory: 'SpaceGuns', damagePerShot: [1], totalDamage: 1 }, more || {});
    const maus = '/Lotus/Weapons/Tenno/Archwing/Primary/ThanoTechArchLongGun/ThanoTechLongGun';
    const list = [gun('Mausolon', maus), gun('Mausolon', maus), gun('Test Gun', '/Test/Gun'), gun('Mausolon', maus), gun('Grimoire', '/Test/Doppelganger/Grimoire', { productCategory: 'Pistols' }), gun('Test Blade', '/Lotus/Powersuits/Test/Blade', { productCategory: 'SpecialItems' })];
    const f = run(code2, ['forgeBenchWeapons'], {}).forgeBenchWeapons;
    const out = f(list, new Set()), held = f(list, new Set(['/Test/Doppelganger/Grimoire']));
    return !!fn('forgeBenchWeapons') && out.map(w => w.name).join() === 'Mausolon,Test Gun' && held.length === 3;
  });

  // ---- 8. Garuda's Talons are among the exalted weapons the Weapon tab lists ----
  T('the weapon picker\'s exalted weapons are those the Warframe tab lists: Garuda Talons and Garuda Prime Talons (DE\'s, not in the wiki\'s list) with the wiki\'s', () => {
    const code = fn('forgeExaltedPick');
    const abilities = { frames: { Excalibur: { abilities: ['Exalted Blade'] }, Garuda: { abilities: ['Seeking Talons'] }, 'Garuda Prime': { abilities: ['Seeking Talons'] } },
      abilities: { 'Exalted Blade': { exalted: ['Exalted Blade'] }, 'Seeking Talons': {} }, weapons: { 'Exalted Blade': { id: '/Lotus/Powersuits/Excalibur/DoomSword', slot: 'Melee' } } };
    const exported = [{ name: 'Exalted Blade', uniqueName: '/Lotus/Powersuits/Excalibur/DoomSword', productCategory: 'SpecialItems' },
      { name: 'Garuda Talons', uniqueName: '/Lotus/Powersuits/Garuda/GarudaClaws', productCategory: 'SpecialItems' },
      { name: 'Garuda Prime Talons', uniqueName: '/Lotus/Powersuits/Garuda/GarudaPrimeClaws', productCategory: 'SpecialItems' }];
    const frames = [{ name: 'Excalibur', id: '/Lotus/Powersuits/Excalibur/Excalibur' }, { name: 'Garuda', id: '/Lotus/Powersuits/Garuda/Garuda' }, { name: 'Garuda Prime', id: '/Lotus/Powersuits/Garuda/GarudaPrime' }];
    const pick = run(code, ['forgeExaltedPick'], { wiki: { abilities }, forgeList: () => exported, framePlannerFrames: () => frames, PantheonAbilities: A }).forgeExaltedPick();
    return pick.map(x => x.label + '>' + x.frame.name).join('|') === 'Exalted Blade \u00b7 Exalted (Excalibur)>Excalibur|Garuda Prime Talons \u00b7 Exalted (Garuda Prime)>Garuda Prime|Garuda Talons \u00b7 Exalted (Garuda)>Garuda';
  });

  // ---- 9. The stance picker lists the stances of the weapon's class ----
  T('a melee weapon\'s stances are those of its class (Polearms, Staves, Sword And Shield, a Zaw\'s two kinds); all where its class is not known', () => {
    const stance = (name, compatName) => ({ name, uniqueName: '/Test/Stances/' + name.replace(/\W/g, ''), type: 'STANCE', compatName });
    const all = [stance('Pole One', 'Polearms'), stance('Pole Two', 'Polearms'), stance('Staff One', 'Staves'), stance('Shield One', 'Sword And Shield'), stance('Machete One', 'Machetes'), stance('Sword One', 'Swords'), stance('Bayonet One', 'Bayonet')];
    const w = (name, cls) => ({ name, uniqueName: '/Test/Melee/' + name, productCategory: 'Melee', cls });
    const pole = w('Pole', 'Polearm'), staff = w('Staff', 'Staff'), shield = w('Shield', 'Sword and Shield'), zaw = w('Zaw', 'Zaw Machete / Polearm'), ex = w('Ex', 'Exalted Weapon'), bayo = w('Bayo', 'Bayonet'), none = w('None', null);
    const names = x => W.stancesFor(all, x).map(s => s.name).join();
    const before = names(pole);
    W.useWeaponClasses(Object.fromEntries([pole, staff, shield, zaw, ex, bayo].map(x => [x.uniqueName, { class: x.cls }])));
    const got = [names(pole), names(staff), names(shield), names(zaw), names(ex), names(bayo), names(none)];
    W.useWeaponClasses(null);
    const every = all.map(s => s.name).join();
    return before === every && got.join('|') === ['Pole One,Pole Two', 'Staff One', 'Shield One', 'Pole One,Pole Two,Machete One', every, 'Bayonet One', every].join('|') &&
      /editors\.stance = \(\) => slotPick\(PantheonWeapon\.stancesFor\(idx\.stances, w\)/.test(src) && /idx\.mods\.filter\(m => m\.type !== 'STANCE' && PantheonWeapon\.modFits\(m, w\)\)/.test(src);
  });
})(window.PantheonTest);
