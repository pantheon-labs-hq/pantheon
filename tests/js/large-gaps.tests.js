// Tests for the large gaps of session s52: MOAs, capacity, a beast's attacks, precepts (companion.js); the Amp (amp.js);
// a Necramech's weapons (weapon.js).
'use strict';

(function (T) {
  const C = window.PantheonCompanion, A = window.PantheonAmp, W = window.PantheonWeapon;
  const gear = { companions: { '/Lotus/M/Para': { name: 'Para Moa', type: 'MOA' }, '/Lotus/H/Bhaira': { name: 'Bhaira Hound', type: 'Hound' },
      '/Lotus/K/Adarza': { name: 'Adarza Kavat', type: 'Kavat', polarities: ['AP_PRECEPT', 'AP_PRECEPT'], attacks: [{ name: 'Adarza Claws', damage: { Puncture: 45, Slash: 45 }, critChance: 0.3, critMultiplier: 2.5, statusChance: 0.05 }] } },
    moa: { base: { health: 350, shields: 350, armor: 350 }, cores: { Drex: { health: 0.05, shields: 0.075, armor: 0.025 } }, gyros: { Atheca: { health: 0.1, shields: -0.025, armor: -0.025 } } } };
  T('a Hound takes its numbers from its core and its bracket, the bracket counting double as on a gilded Hound: an Adlet core with a Zubb bracket has 315 health, 540 shields and 455 armour; the bracket\'s share adds to a mod\'s percent; with no core chosen it has no numbers', () => {
    const g = { hound: { cores: { Adlet: { health: 350, shields: 450, armor: 350 } }, brackets: { Zubb: { health: -0.05, shields: 0.1, armor: 0.15 } } } };
    const hound = { name: 'Bhaira Hound', uniqueName: '/Lotus/H/Bhaira', productCategory: 'MoaPets', robot: 'hound', noNumbers: true };
    const s = C.houndStats(g, 'Adlet', 'Zubb'), c = Object.assign({}, hound, s), r = C.evaluate(c, [], null).stats;
    const more = C.evaluate(c, [{ mod: { name: 'Calculated Redirection', compatName: 'COMPANION', levelStats: [{ stats: ['+100% Shield Capacity'] }] }, rank: 0 }], null).stats;
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    return c.noNumbers === false && near(r.health.value, 315) && near(r.shields.value, 540) && near(r.armor.value, 455) && near(r.shields.base, 540) && near(more.shields.value, 450 * 2.2)
      && C.houndStats(g, '', 'Zubb') === null && C.houndStats({}, 'Adlet', 'Zubb') === null && near(C.evaluate(Object.assign({}, hound, C.houndStats(g, 'Adlet', '')), [], null).stats.shields.value, 450);
  });
  T('companions: a MOA is made from the wiki\'s models with its numbers from its core and gyro; a Hound has no numbers; each takes its own kind of mod', () => {
    const r = C.robots(gear), moa = r.find(x => x.name === 'Para Moa'), hound = r.find(x => x.name === 'Bhaira Hound');
    const s = C.moaStats(gear, 'Drex', 'Atheca'), bare = C.moaStats(gear, '', ''), mod = n => ({ compatName: n, levelStats: [{ stats: ['x'] }] });
    return r.length === 2 && C.kindOf(moa) === 'moa' && C.kindOf(hound) === 'hound' && hound.noNumbers === true && !moa.noNumbers && moa.health === 350
      && s.health === 455 && s.shield === 385 && s.armor === 350 && bare.armor === 350 && C.moaStats({}, 'Drex', '') === null
      && C.modFits(mod('Moa'), moa) && C.modFits(mod('ROBOTIC'), moa) && !C.modFits(mod('Hound'), moa) && C.modFits(mod('Hound'), hound) && !C.modFits(mod('BEAST'), hound) && C.slotsOf(moa) === 10
      && C.evaluate(Object.assign({}, moa, s), [], null).stats.health.value === 455;   // (s54) a gilded MOA: its parts count double
  });
  T('companions: capacity with each mod on its best slot: a matching polarity halves, a plain slot is neutral, only then a clashing one; a Necramech has 80; no polarities known says so', () => {
    const cat = { productCategory: 'KubrowPets', name: 'Adarza Kavat' }, mech = { productCategory: 'MechSuits', name: 'Voidrig' };
    const m = (drain, rank, polarity) => ({ mod: { baseDrain: drain, polarity }, rank });
    const a = C.fitCapacity(cat, [m(4, 10, 'AP_PRECEPT'), m(6, 10, 'AP_PRECEPT'), m(2, 5, 'AP_PRECEPT'), m(4, 5, 'AP_DEFENSE'), null], ['AP_PRECEPT', 'AP_PRECEPT']);
    const full = C.fitCapacity(cat, Array.from({ length: 10 }, () => m(4, 6, 'AP_ATTACK')), ['AP_DEFENSE', 'AP_DEFENSE']);
    const none = C.fitCapacity(cat, [m(4, 6, 'AP_ATTACK')], null), big = C.fitCapacity(mech, [m(10, 10, 'AP_ATTACK')], ['AP_ATTACK']);
    return a.known && a.total === 60 && a.matched === 2 && a.mismatched === 0 && a.used === 8 + 7 + 7 + 9 && a.fits && a.remaining === 29
      && full.used === 8 * 10 + 2 * 13 && full.mismatched === 2 && !full.fits && !none.known && none.used === 10 && none.fits === null && big.total === 80 && big.used === 10;
  });
  T('companions: a beast\'s own attacks from the wiki, with the average hit; its own precepts are the mods only it takes, in their words at the top rank', () => {
    const cat = { uniqueName: '/Lotus/K/Adarza', productCategory: 'KubrowPets', name: 'Adarza Kavat' };
    const hits = C.attacksOf(gear, cat), none = C.attacksOf(gear, { uniqueName: '/Lotus/Other' });
    const mods = [{ uniqueName: '/m/1', name: 'Cat\'s Eye', compatName: 'Adarza Kavat', levelStats: [{ stats: ['a'] }, { stats: ['Grants <b>+60%</b> Critical Chance'] }] }, { uniqueName: '/m/2', name: 'Link Vitality', compatName: 'COMPANION', levelStats: [{ stats: ['x'] }] },
      { uniqueName: '/m/3', name: 'Sharpened Claws', compatName: 'Kavat', levelStats: [{ stats: ['x'] }] }];
    const own = C.precepts(cat, mods);
    return hits.length === 1 && hits[0].total === 90 && Math.abs(hits[0].average - 90 * 1.45) < 1e-9 && hits[0].types.length === 2 && none.length === 0
      && own.length === 1 && own[0].name === 'Cat\'s Eye' && own[0].top === 1 && own[0].lines[0] === 'Grants +60% Critical Chance';
  });
  T('the Tektolyst Artifact\'s mods on an Amp, as the game\'s artifact screen lists them: with Ubri-Kaneph, Omn-Evi, Metem-Hakh, Empazu-Shol and Talsek-An (five schools) a 600 prism deals 1,260, its 58% critical chance becomes 92.8% and its 2.4x 2.64x; an explosion\'s 30% becomes 48%; the Operator has 717.5 health and shields and the Tauron Strike starts at 22%', () => {
    const lv = (...top) => [{ stats: ['x'] }, { stats: top }], m = (name, ...top) => ({ mod: { name, uniqueName: '/Lotus/Upgrades/Mods/Antiques/' + name, levelStats: lv(...top) }, rank: 1 });
    const mods = [m('Ubri-Kaneph', '+60% Damage to Amps', '+10% bonus for each Mod from a unique School'), m('Omn-Evi', '+60% Amp Critical Chance', '+10% Amp Critical Damage for each <ZENURIK_CLEAN>Zenurik School Mod'),
      m('Metem-Hakh', '+30% Operator Health & Shields', '+15% bonus for each Mod from a unique School'), m('Empazu-Shol', '+12% Tauron Strike Initial Charge.', '+2% bonus for each Mod from a unique School'),
      m('Talsek-An', 'Gain knockdown immunity. When knockdown is blocked, enter Void Mode for 3s (cooldown 7.5s)')];
    const amps = { 'Klamora Prism': { part: 'prism', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Normal Attack', damage: { Void: 600 }, critChance: 0.38, critMultiplier: 2.4, statusChance: 0.1, fireRate: 12, multishot: 1 }] },
      'Propa Scaffold': { part: 'scaffold', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Explosion', damage: { Void: 9000 }, critChance: 0.3, critMultiplier: 2, fireRate: 2, multishot: 1, shotType: 'AoE' }] } };
    const O = A.operatorSum(mods, []), b = A.build(amps, { prism: 'Klamora Prism', scaffold: 'Propa Scaffold', brace: 'Certus Brace', sum: O.sum }), st = A.operatorStats(O.sum);
    const near = (x, y) => Math.abs(x - y) < 1e-6, shot = b.main.attacks[0], boom = b.alt.attacks[0];
    const fewer = A.operatorSum(mods.slice(0, 2), []), da = A.operatorSum([m('Da-Ren', '+300 Operator Shields', '+30 bonus for each <UNAIRU_CLEAN>Unairu School Mod'), mods[4], m('Vik-Anam', '+30% Maximum Amp Energy', '+5% Amp Energy Regen Rate for each <MADURAI_CLEAN>Madurai School Mod'), mods[0]], []);
    return O.unique === 5 && near(O.sum.ampDamage, 1.1) && near(shot.perShot, 1260) && near(shot.critChance, 0.928) && near(shot.critMultiplier, 2.64) && near(boom.perShot, 18900) && near(boom.critChance, 0.48) && near(boom.critMultiplier, 2.2)
      && near(st.health, 717.5) && near(st.shields, 717.5) && st.armor === 75 && near(st.initialCharge, 0.22) && O.words.length === 1 && O.words[0].from === 'Talsek-An' && O.counted.length === 8
      && fewer.unique === 2 && near(fewer.sum.ampDamage, 0.8) && (fewer.sum.ampCritDamage || 0) === 0
      && near(A.operatorStats(da.sum).shields, 350 + 330) && near(da.sum.ampEnergy, 0.3) && near(da.sum.ampRegen, 0.05) && near(A.operatorStats(null).health, 350)
      && near(A.build(amps, { prism: 'Klamora Prism', brace: 'Certus Brace' }).main.attacks[0].perShot, 600);
  });
  T('an artifact config from the account as the Operator tab holds it: the config its school\'s loadout uses, its mods by name with the ranks held, its arcane by name; another config when asked for; nothing for a school with no fitted config', () => {
    const rec = (tail, name, n) => ({ uniqueName: '/Lotus/Upgrades/Mods/Antiques/' + tail, name, levelStats: Array.from({ length: n }, () => ({ stats: ['x'] })) });
    const list = A.artifactMods([rec('WeaponDamageSchools', 'Ubri-Kaneph', 6), rec('CritChanceSchool', 'Omn-Evi', 6), rec('JumpHeight', 'Evir-Ti', 4), rec('Sample', 'Not A Mod', 6), { uniqueName: '/Lotus/Upgrades/Mods/Rifle/X', name: 'Ubri-Kaneph' }]);
    const gear = { artifacts: [{ school: 'Madurai', configs: [{ config: 0, mods: [{ type: '/Lotus/Upgrades/Mods/Antiques/WeaponDamageSchools', rank: 5 }], arcane: null },
      { config: 2, mods: [{ type: '/Lotus/Upgrades/Mods/Antiques/CritChanceSchool', rank: 3 }, { type: '/Lotus/Upgrades/Mods/Antiques/Unknown', rank: 1 }, { type: '/Lotus/Upgrades/Mods/Antiques/JumpHeight', rank: 9 }], arcane: { type: '/Lotus/Upgrades/CosmeticEnhancers/Antiques/HeatStatusProcOnUltimateKill', rank: 5 } }] },
      { school: 'Unairu', configs: [] }], artifactConfig: { Madurai: 2 } };
    const used = A.artifactFromAccount(gear, list, 'Madurai'), first = A.artifactFromAccount(gear, list, 'Madurai', 0);
    return list.length === 3 && list.find(x => x.name === 'Evir-Ti').maxRank === 3 && used.config === 2 && used.artifactMods.join() === 'Omn-Evi,Evir-Ti,,,' && used.artifactArcane === 'Zid-An Uskos' && used.ranks['Omn-Evi'] === 3 && used.ranks['Evir-Ti'] === 3
      && first.artifactMods[0] === 'Ubri-Kaneph' && first.artifactArcane === '' && A.artifactFromAccount(gear, list, 'Madurai', 1) === null && A.artifactFromAccount(gear, list, 'Unairu') === null && A.artifactFromAccount(null, list, 'Madurai') === null
      && A.artifactRank(gear, list.find(x => x.name === 'Omn-Evi')) === 3 && A.artifactRank(gear, list.find(x => x.name === 'Evir-Ti')) === 3 && A.artifactRank(null, list.find(x => x.name === 'Ubri-Kaneph')) === 5;
  });
  // (s57) Each school's artifact places its slots its own way in the game, so a mod keeps the slot the account has it in.
  T('an artifact config from the account keeps each mod in its own slot (the account\'s `at`); a mod with no known slot takes the first free one', () => {
    const rec = (tail, name) => ({ uniqueName: '/Lotus/Upgrades/Mods/Antiques/' + tail, name, levelStats: [{ stats: ['x'] }, { stats: ['x'] }] });
    const list = A.artifactMods([rec('A', 'Ubri-Kaneph'), rec('B', 'Omn-Evi'), rec('C', 'Evir-Ti')]);
    const t = tail => '/Lotus/Upgrades/Mods/Antiques/' + tail;
    const gear = { artifacts: [{ school: 'Vazarin', configs: [{ config: 0, mods: [{ type: t('A'), rank: 1, at: 3 }, { type: t('B'), rank: 1, at: 1 }, { type: t('C'), rank: 1 }], arcane: null }] }], artifactConfig: {} };
    return A.artifactFromAccount(gear, list, 'Vazarin').artifactMods.join() === 'Evir-Ti,Omn-Evi,,Ubri-Kaneph,';
  });
  T('the account reader keeps an artifact mod\'s slot: its place in the config\'s list, the arcane left apart', () => {
    const inv = { Upgrades: [{ ItemId: { $oid: 'u1' }, ItemType: '/Lotus/Upgrades/Mods/Antiques/A', UpgradeFingerprint: '{"lvl":2}' }, { ItemId: { $oid: 'u2' }, ItemType: '/Lotus/Upgrades/CosmeticEnhancers/Antiques/X' }],
      Antiques: [{ ItemType: '/Lotus/Types/Antiques/VazarinStaffAntique', Configs: [{ Upgrades: ['', '', 'u1', '', '', 'u2'] }] }] };
    const g = window.PantheonAccount.buildAccount(inv, []).summary.operator;
    return g.artifacts[0].school === 'Vazarin' && g.artifacts[0].configs[0].mods.length === 1 && g.artifacts[0].configs[0].mods[0].at === 2 && g.artifacts[0].configs[0].arcane.at === 5;
  });
  T('Focus ways that are on: the unlocked ways of the chosen school and every waybound made universal, with the game data\'s words at the unlocked rank; Phoenix Talons adds to Amp damage, Inner Gaze to Amp energy, Enduring Tides to the Operator\'s health and armour; a way of another school that is not universal is left out', () => {
    const way = (id, name, polarity, ...ranks) => ({ uniqueName: id, name, polarity, levelStats: ranks.map(r => ({ stats: [r] })) });
    const table = [way('/F/A/Talons', 'Phoenix Talons', 'AP_ATTACK', 'Physical Damage and Operator Damage increased by 5%.', 'Physical Damage and Operator Damage increased by 30%.'),
      way('/F/A/Gaze', 'Inner Gaze', 'AP_ATTACK', 'Increase Energy for Amps and Void Beam by 10%.', 'Increase Energy for Amps and Void Beam by 40%.'),
      way('/F/D/Tides', 'Enduring Tides', 'AP_DEFENSE', 'Increases Operator Health and Armor by 200%.'), way('/F/D/Soul', 'Mending Soul', 'AP_DEFENSE', 'The first 4 revives are instantaneous.'),
      way('/F/W/Skin', 'Stone Skin', 'AP_WARD', 'Increases Armor for Warframe and Operator by 200.')];
    const mine = [{ id: '/F/A/Talons', level: 1, universal: false }, { id: '/F/A/Gaze', level: 0, universal: true }, { id: '/F/D/Tides', level: 0, universal: true }, { id: '/F/D/Soul', level: 0, universal: false }, { id: '/F/W/Skin', level: 0, universal: false }, { id: '/F/none', level: 0, universal: true }];
    const mad = A.focusWays(table, mine, 'Madurai'), una = A.focusWays(table, mine, 'Unairu'), O = A.operatorSum([], mad), U = A.operatorSum([], una), near = (x, y) => Math.abs(x - y) < 1e-6;
    const amps = { P: { part: 'prism', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Shot', damage: { Void: 1000 }, critChance: 0.2, critMultiplier: 2, fireRate: 1 }] } };
    const b = A.build(amps, { prism: 'P', brace: 'Clapkra Brace', sum: O.sum });
    return mad.map(w => w.name).join() === 'Inner Gaze,Phoenix Talons,Enduring Tides' && mad[1].lines[0] === 'Physical Damage and Operator Damage increased by 30%.' && mad[0].universal === true
      && una.map(w => w.name).join() === 'Stone Skin,Inner Gaze,Enduring Tides' && near(O.sum.ampDamage, 0.3) && near(O.sum.ampEnergy, 0.1) && near(A.operatorStats(O.sum).health, 1050) && near(A.operatorStats(O.sum).armor, 225)
      && near(A.operatorStats(U.sum).armor, 75 * 3 + 200) && (U.sum.ampDamage || 0) === 0 && near(b.main.attacks[0].perShot, 1300) && near(b.main.energy, 140 * 1.1) && A.focusWays(table, mine, '').length === 2;
  });
  T('amp: a part\'s attacks worked out (hit, average with critical hits, damage a second); an Amp from a prism and a scaffold or whole; your own Amp matched by its part names; arcanes by kind', () => {
    const amps = { 'Raplak Prism': { part: 'prism', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Normal Attack', damage: { Void: 3000 }, critChance: 0.38, critMultiplier: 2.6, statusChance: 0, fireRate: 2, multishot: 1 }] },
      'Propa Scaffold': { part: 'scaffold', attacks: [{ name: 'Explosion', damage: { Void: 9000 }, critChance: 0.2, critMultiplier: 2.5, fireRate: 0.5, multishot: 1, shotType: 'AoE' }, { name: 'Shard', damage: { Void: 10 }, fireRate: 1, multishot: 3 }] },
      'Mote Amp': { part: 'whole', attacks: [{ name: 'Normal Attack', damage: { Void: 400 }, critChance: 0.05, critMultiplier: 1.5, fireRate: 10 }] }, Broken: { part: 'prism' } };
    const n = A.parts(amps), b = A.build(amps, { prism: 'Raplak Prism', scaffold: 'Propa Scaffold' }), w = A.build(amps, { whole: 'Mote Amp', prism: 'Raplak Prism' }), e = A.build(amps, {});
    const mine = A.fromOwned(amps, ['Raplak Prism', 'Propa', 'Certus Brace'], 'Amp'), mote = A.fromOwned(amps, [], 'Mote Amp');
    // (s54) The brace is counted: a Certus Brace adds 20 points of critical chance to the prism's shot and not to the
    // scaffold's explosion; an Anspatha Brace 20 energy and 15 a second; a whole Amp has no brace.
    const plain = A.build(amps, { prism: 'Raplak Prism', scaffold: 'Propa Scaffold' }), cert = A.build(amps, { prism: 'Raplak Prism', scaffold: 'Propa Scaffold', brace: 'Certus Brace' }), ans = A.build(amps, { prism: 'Raplak Prism', brace: 'Anspatha Brace' });
    const close = (x, y) => Math.abs(x - y) < 1e-9, shot = cert.main.attacks[0], boom = cert.alt.attacks.find(x => x.area) || null;
    if (!(cert.brace === 'Certus Brace' && close(shot.critChance, plain.main.attacks[0].critChance + 0.2) && shot.dps > plain.main.attacks[0].dps && (!boom || close(boom.critChance, plain.alt.attacks.find(x => x.area).critChance))
      && (plain.main.energy == null || (ans.main.energy === plain.main.energy + 20 && ans.main.rechargeRate === plain.main.rechargeRate + 15)) && A.build(amps, { whole: 'Mote Amp', brace: 'Certus Brace' }).brace === ''
      && A.braces().length === 7 && A.braces().find(x => x.name === 'Lohrin Brace').words === '+12% critical chance, +12% status chance' && A.build(amps, { prism: 'Raplak Prism', brace: 'No Such Brace' }).brace === '')) return false;
    const arc = { 'Virtuos Shadow': { type: 'Amp', maxRank: 5, description: 'x' }, 'Magus Elevate': { type: 'Operator', maxRank: 5, description: 'y' }, 'Eternal Onslaught': { type: 'Amp', maxRank: 5, description: 'z' } };
    const main = b.main.attacks[0];
    return n.prisms.join() === 'Raplak Prism' && n.scaffolds.join() === 'Propa Scaffold' && n.whole.join() === 'Mote Amp'
      && main.hit === 3000 && Math.abs(main.average - 3000 * (1 + 0.38 * 1.6)) < 1e-6 && Math.abs(main.dps - main.average * 2) < 1e-6 && b.alt.attacks[0].area && b.alt.attacks[1].hit === 30
      && b.best.name === 'Normal Attack' && w.whole && w.main.name === 'Mote Amp' && w.alt === null && e.main === null && e.best === null
      && mine.prism === 'Raplak Prism' && mine.scaffold === 'Propa Scaffold' && mine.brace === 'Certus Brace' && mote.whole === 'Mote Amp'
      && A.arcanes(arc, 'Amp').map(x => x.name).join() === 'Eternal Onslaught,Virtuos Shadow' && A.arcanes(arc, 'Operator').length === 1 && A.arcanes(null, 'Amp').length === 0;
  });
  // (s58, roadmap [25]) Made-up arcane words in the wiki's and the game's way of writing them.
  T('amp arcanes as numbers: a percent waiting on a trigger is read (critical chance, damage, fire rate, critical damage, Operator health and armour) and counts only when switched on; a conversion on every hit always counts; what goes on past a time stays in words', () => {
    const e1 = A.arcaneEffects('On Headshot:\r\n40% chance for +60% Critical Chance for 12s'), e2 = A.arcaneEffects('On Operator Ability: +60% Damage to Amps for 8s');
    const e3 = A.arcaneEffects(['On Hit:', 'Converts 98% <DT_RADIANT_COLOR>Void Damage to <DT_FIRE_COLOR>Heat Damage.']), e4 = A.arcaneEffects('On Transference Out: +600 Health');
    const e5 = A.arcaneEffects('On Void Sling: Increase Heat Damage in Operator Mode by 30% for 15s, stacking up to 7x.'), e6 = A.arcaneEffects('On Status Effect: 20% chance for +30% Damage for 4s');
    const e7 = A.arcaneEffects('On Energy Depleted: Increase Energy Regeneration by 300% over 5s. Cooldown: 30s');
    const ok1 = e1.trigger === 'On Headshot' && e1.chance === 0.4 && e1.effects.length === 1 && e1.effects[0].key === 'ampCrit' && Math.abs(e1.effects[0].value - 0.6) < 1e-9
      && e2.effects[0].key === 'ampDamage' && Math.abs(e2.effects[0].value - 0.6) < 1e-9 && e3.convert.length === 1 && e3.convert[0].to === 'Heat' && e3.convert[0].share === 0.98
      && e4.effects[0].key === 'opHealthFlat' && e4.effects[0].value === 600 && e5.effects.length === 0 && e5.words.length === 1 && e6.effects[0].key === 'ampDamage' && e6.chance === 0.2
      && e7.effects.length === 0;
    const picks = [{ name: 'Forge', lines: 'On Hit: Converts 98% Void Damage to Heat Damage.' }, { name: 'Shadow', lines: 'On Headshot: 40% chance for +60% Critical Chance for 12s' }];
    const off = A.arcaneSum(picks, false), on = A.arcaneSum(picks, true);
    const ok2 = off.sum.convert.length === 1 && off.sum.ampCrit == null && off.waiting === 1 && off.words.length === 1 && on.sum.ampCrit === 0.6 && on.counted.length === 2 && on.waiting === 0
      && /a 40% chance, taken as triggered/.test(on.counted[1].what) && /on every hit/.test(on.counted[0].what);
    const both = A.addSums({ ampCrit: 0.6, convert: [{ from: 'Void', to: 'Heat', share: 0.98 }] }, { ampCrit: 0.5, ampDamage: 0.1 });
    return ok1 && ok2 && Math.abs(both.ampCrit - 1.1) < 1e-9 && both.ampDamage === 0.1 && both.convert.length === 1;
  });
  T('amp: Void turned to Heat by an arcane, a part with the arcanes\' sum (3,000 Void, +30% damage, 98% to Heat: 78 Void and 3,822 Heat; 38% critical chance x 1.6 = 60.8%); two conversions from Void share it', () => {
    const amps = { 'Raplak Prism': { part: 'prism', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Normal Attack', damage: { Void: 3000 }, critChance: 0.38, critMultiplier: 2.6, statusChance: 0, fireRate: 2, multishot: 1, ammoCost: 10 }] } };
    const b = A.build(amps, { prism: 'Raplak Prism', sum: { ampDamage: 0.3, ampCrit: 0.6, convert: [{ from: 'Void', to: 'Heat', share: 0.98 }] } }), a = b.main.attacks[0];
    const v = t => (a.types.find(x => x.type === t) || {}).value || 0, close = (x, y) => Math.abs(x - y) < 1e-6;
    const two = A.convert({ Void: 100, Impact: 5 }, [{ from: 'Void', to: 'Heat', share: 0.98 }, { from: 'Void', to: 'Viral', share: 0.98 }]);
    return close(v('Void'), 78) && close(v('Heat'), 3822) && close(a.critChance, 0.608) && close(two.Heat, 50) && close(two.Viral, 50) && two.Void == null && two.Impact === 5
      && close(A.convert({ Void: 100 }, []).Void, 100);
  });
  T('amp energy: a shot\'s cost gives how long the Amp fires (100 energy, 10 a shot, 2 a second: 5 s) and its damage a second over a whole cycle (5 s firing, 2 s wait, 100 / 30 s filling); an explosion shares its direct hit\'s cost; no cost known, no estimate', () => {
    const amps = { 'Raplak Prism': { part: 'prism', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Normal Attack', damage: { Void: 1000 }, fireRate: 2, ammoCost: 10 }] },
      'Propa Scaffold': { part: 'scaffold', energy: 100, rechargeRate: 30, rechargeDelay: 2, attacks: [{ name: 'Direct Hit', damage: { Impact: 10 }, fireRate: 1, ammoCost: 50 }, { name: 'Explosion', damage: { Void: 900 }, fireRate: 1, shotType: 'AoE' }] },
      'Mote Amp': { part: 'whole', energy: 100, attacks: [{ name: 'Normal Attack', damage: { Void: 100 }, fireRate: 10 }] } };
    const b = A.build(amps, { prism: 'Raplak Prism', scaffold: 'Propa Scaffold' }), p = b.main.attacks[0], boom = b.alt.attacks[1], mote = A.build(amps, { whole: 'Mote Amp' }).main.attacks[0];
    const cycle = 5 + 2 + 100 / 30, close = (x, y) => Math.abs(x - y) < 1e-6;
    return p.ammoCost === 10 && close(p.secondsFiring, 5) && close(p.cycle, cycle) && close(p.sustainedDps, 2000 * 5 / cycle) && boom.ammoCost === null && boom.shotCost === 50 && close(boom.secondsFiring, 2)
      && mote.sustainedDps === null && mote.secondsFiring === null;
  });
  T('amp against an enemy goes through the weapon engine (versusTarget): 1,000 Void at 1 a second on a made-up enemy with 100 health, no armour or shields, takes 0.1 s; armour cuts it as for a gun', () => {
    const a = A.attack({ name: 'Shot', damage: { Void: 1000 }, critChance: 0, critMultiplier: 1, fireRate: 1 });
    const bare = A.versusEnemy(a, { faction: 'Made-up', health: 100, shield: 0, armor: 0 }, { Types: {} }, W, 0), armoured = A.versusEnemy(a, { faction: 'Made-up', health: 100, shield: 0, armor: 300 }, { Types: {} }, W, 0);
    return Math.abs(bare.ttk - 0.1) < 1e-9 && Math.abs(bare.healthDps - 1000) < 1e-6 && armoured.healthDps < bare.healthDps && A.versusEnemy(a, null, {}, W) === null && A.versusEnemy(a, { health: 1 }, {}, null) === null;
  });
  T('an Amp\'s prism and brace are filed as Amp, not as Secondary weapons, though DE lists them as Pistols; a pistol stays Secondary', () => {
    const G = window.PantheonGameData;
    return G.categoryOf('ExportWeapons', 'ExportWeapons', { uniqueName: '/Lotus/Weapons/Sentients/OperatorAmplifiers/Set1/Grip/MadeUpGrip', productCategory: 'Pistols' }) === 'Amp'
      && G.categoryOf('ExportWeapons', 'ExportWeapons', { uniqueName: '/Lotus/Weapons/Tenno/Pistol/MadeUpPistol', productCategory: 'Pistols' }) === 'Secondary';
  });
  T('a Necramech\'s own weapons: the Arquebex takes Arch-gun mods, the Ironbride Arch-melee mods and swings; a Warframe\'s exalted weapon is not taken for one', () => {
    const arq = { productCategory: 'SpecialItems', uniqueName: '/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/ExaltedArtilleryWeapon' };
    const iron = { productCategory: 'SpecialItems', uniqueName: '/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/AbilitySword/NechroTechSwordWeapon' };
    const other = { productCategory: 'SpecialItems', uniqueName: '/Lotus/Powersuits/Excalibur/DoomSword' };
    return W.weaponClass(arq) === 'Archgun' && W.weaponClass(iron) === 'Archmelee' && W.isMelee(iron) && !W.isMelee(arq) && !W.hasCombo(iron) && !W.isMelee(other);
  });
  T('ability buffs one at a time: Roar as faction damage (the hit and damage over time again), Vex Armor with the base damage mods, Eclipse its own multiplier, Xata\'s Whisper a second Void hit, Nourish Viral like an elemental mod, Wrathful Advance flat critical chance on melee only; an ability with no rule is assumed a multiplier', () => {
    const L = window.PantheonLoadout, dmg = (name, mult) => ({ name, parts: [{ part: 'Weapon buffs', unit: 'x weapon damage', value: mult, multiplier: mult }] });
    const measures = [dmg('Roar', 1.5), dmg('Vex Armor', 3), dmg('Eclipse', 2), dmg("Xata's Whisper", 1.26), dmg('Nourish', 1.75), dmg('Mystery', 1.4),
      { name: 'Wrathful Advance', parts: [{ part: 'Weapon buffs', unit: 'critical chance added', value: 2 }] }, { name: 'Speed', parts: [{ part: 'Weapon buffs', unit: 'critical chance added', value: 0.5 }] }];
    const buffs = L.abilityBuffs(measures), by = n => buffs.find(b => b.ability === n), on = names => buffs.map(b => Object.assign({}, b, { on: names.includes(b.ability) }));
    const gun = { name: 'Test', uniqueName: '/Lotus/Weapons/Test', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const serration = { name: 'Serration', uniqueName: '/m/s', compatName: 'Rifle', levelStats: [{ stats: ['+165% Damage'] }] };
    const run = (names, mods, melee) => W.computeWeapon({ weapon: gun, mods: mods || [], conditions: {}, extraSum: L.buffSum(on(names), { melee: !!melee }) });
    const bare = run([]).perShot, withSerr = run([], [{ mod: serration, rank: 0 }]).perShot;
    const roar = L.buffSum(on(['Roar'])), vex = run(['Vex Armor']).perShot, vexSerr = run(['Vex Armor'], [{ mod: serration, rank: 0 }]).perShot;
    const xata = run(["Xata's Whisper"]), nourish = run(['Nourish'], [{ mod: serration, rank: 0 }]);
    const both = L.buffSum(on(['Roar', 'Eclipse'])), wa = L.buffSum(on(['Wrathful Advance'])), waMelee = L.buffSum(on(['Wrathful Advance']), { melee: true });
    return buffs.length === 7 && by('Roar').how === 'faction' && by('Vex Armor').how === 'base' && by('Mystery').how === 'final' && by('Mystery').assumed && !by('Roar').assumed && !by('Speed') && by('Wrathful Advance').only === 'melee'
      && Math.abs(roar.finalDamage - 0.5) < 1e-9 && Math.abs(roar.dotExtra - 0.5) < 1e-9 && Math.abs(both.finalDamage - 2) < 1e-9
      && Math.abs(vex / bare - 3) < 1e-6 && Math.abs(vexSerr / withSerr - (1 + 1.65 + 2) / (1 + 1.65)) < 1e-6
      && Math.abs(xata.perShot / bare - 1.26) < 1e-6 && Math.abs(nourish.perShot - withSerr - 30 * 0.75 * 2.65) < 1e-6
      && Object.keys(wa).length === 0 && waMelee.critChanceFlat === 2 && Object.keys(L.BUFF_RULES).length >= 9;
  });
  T('Athena: of the Netracell and Deep Archimedea modifiers three change a time to kill and multiply together; the others are named as not counted', () => {
    const M = window.PantheonAthena.modifiers, a = M(['Bolstered Belligerents', 'Bold Venture', 'Hostile Regeneration', '']), b = M(['Sealed Armor']), none = M(null);
    return Math.abs(a.factor - 1.5 / 1.15) < 1e-9 && a.counted.length === 2 && a.uncounted.join() === 'Hostile Regeneration' && Math.abs(b.factor - 10) < 1e-9 && none.factor === 1 && none.counted.length === 0;
  });
  T('the guided path: a goal as steps in the order they are done, each part after what goes into it; the first step that can be acted on is "here", a build that waits for others is "later"; a goal already held has no path', () => {
    const G = window.PantheonGoals, leaf = (id, missing, more) => Object.assign({ id, need: missing, have: 0, building: 0, missing, blueprint: false, recipe: null, children: [], ready: missing === 0 }, more || {});
    const helmet = { id: '/h', need: 1, have: 0, building: 0, missing: 1, recipe: { crafts: 1, credits: 15000, seconds: 43200 }, children: [leaf('/hbp', 0, { blueprint: true }), leaf('/ferrite', 0)], ready: true };
    const chassis = { id: '/c', need: 1, have: 0, building: 0, missing: 1, recipe: { crafts: 1, credits: 15000, seconds: 43200 }, children: [leaf('/cbp', 1, { blueprint: true }), leaf('/ferrite', 300)], ready: false };
    const systems = leaf('/s', 0, { building: 1 });
    const tree = { id: '/frame', need: 1, have: 0, building: 0, missing: 1, recipe: { crafts: 1, credits: 25000, seconds: 259200 }, children: [leaf('/fbp', 0, { blueprint: true }), helmet, chassis, systems, leaf('/ferrite', 200)], ready: false };
    const p = G.path({ goal: {}, tree, done: false, mastery: { needed: 8, have: 5, short: true }, creditsShort: 4000 });
    const kinds = p.steps.map(s => s.kind + (s.id || '') + ':' + s.state).join(' ');
    return kinds === 'mastery:here credits:now build/h:now get/cbp:now get/ferrite:now build/c:later wait/s:later build/frame:later' && p.here === 0 && p.steps[4].count === 500 && p.steps[3].blueprint
      && G.path({ tree, done: true }).steps.length === 0 && G.path(null).here === -1 && G.path({ tree: helmet, done: false, mastery: { short: false }, creditsShort: 0 }).steps[0].state === 'here';
  });
  T('the guided path with its locks: a blueprint a quest gives comes after the quests before it not done, the junctions they ask and the quest; a resource found only on planets not reached asks for one of them; without an account no lock', () => {
    const G = window.PantheonGoals, leaf = (id, missing, more) => Object.assign({ id, need: missing, have: 0, building: 0, missing, blueprint: false, recipe: null, children: [], ready: missing === 0 }, more || {});
    const unlocks = { quests: {
      'Stolen Dreams': { key: '/K/Stolen', quests: [], junctions: ['Phobos'], mr: 0, gives: ['Ether Daggers'] },
      'The New Strange': { key: '/K/Strange', quests: ['Stolen Dreams'], junctions: ['Europa'], mr: 0, gives: ['Chroma'] },
      'The Teacher': { key: '', quests: [], junctions: [], mr: 0, gives: ['Nothing'] } },
      regionResources: { Earth: ['Ferrite'], Europa: ['Control Module'], Neptune: ['Control Module'], Void: ['Argon Crystal'], Jupiter: ['Hexenon'] } };
    const names = { '/cbp': 'Chroma Neuroptics Blueprint', '/cm': 'Control Module', '/fe': 'Ferrite', '/ar': 'Argon Crystal', '/hx': 'Hexenon' };
    const tree = { id: '/chroma', need: 1, have: 0, building: 0, missing: 1, recipe: { crafts: 1, credits: 25000, seconds: 259200 }, ready: false,
      children: [leaf('/cbp', 1, { blueprint: true }), leaf('/cm', 2), leaf('/fe', 100), leaf('/ar', 1), leaf('/hx', 5)] };
    const account = { progress: { quests: [{ type: '/K/Stolen', done: false }], nodes: [{ tag: 'EarthToMarsJunction' }, { tag: 'MarsToPhobosJunction' }, { tag: 'SolNode1' }] } };
    const g = { goal: {}, tree, done: false, mastery: { short: false }, creditsShort: 0 };
    const p = G.path(g, { unlocks, account, nameOf: id => names[id] || id, masteryRank: 3 });
    const kinds = p.steps.map(s => s.kind + ':' + (s.name || (s.planets || []).join('+') || s.id || '') + ':' + s.state).join(' ');
    const doneAll = G.path(g, { unlocks, account: { progress: { quests: [{ type: '/K/Stolen', done: true }, { type: '/K/Strange', done: true }], nodes: [{ tag: 'JupiterToEuropaJunction' }, { tag: 'MarsToJupiterJunction' }] } }, nameOf: id => names[id] || id });
    return kinds === 'quest:Stolen Dreams:here junction:Europa:now quest:The New Strange:later get:/cbp:later junction:Europa+Neptune:now get:/cm:later get:/fe:now get:/ar:now junction:Jupiter:now get:/hx:later build:/chroma:later'
      && p.steps[2].gives === 'Chroma' && p.here === 0
      && doneAll.steps.map(s => s.kind).join() === 'get,get,get,get,get,build' && doneAll.steps[0].state === 'here'
      && G.path(g).steps.length === 6 && G.path(g, { unlocks, account: null }).steps.length === 6;
  });
  T('the Plexus: a Railjack mod goes in its own group of slots by its path and name; like-worded percent lines add up across Integrated mods and the aura; Battle and Tactical mods stay in words; a mod fitted twice is named', () => {
    const P = window.PantheonPlexus, mod = (path, name, drain, stats) => ({ uniqueName: '/Lotus/Upgrades/Mods/Railjack/' + path, name, baseDrain: drain, levelStats: stats.map(s => ({ stats: [s] })) });
    const turret = mod('Gunnery/A', 'Predator', 6, ['+10% Turret Damage', '<b>+60%</b> Turret Damage']), crit = mod('Gunnery/B', 'Section Density', 4, ['+20% Turret Damage / +5% Turret Critical Chance']);
    const aura = mod('Engineering/C', 'Raider Matrix', -2, ['+25% Boarding Party damage']), battle = mod('Abilities/D', 'Seeker Volley', 0, ['Fires a volley of homing missiles.']), tac = mod('Tactical/E', 'Void Cloak', 0, ['Cloaks the ship.']);
    const b = P.empty(); b.integrated[0] = { mod: turret, rank: 1 }; b.integrated[1] = { mod: crit, rank: 0 }; b.integrated[2] = { mod: crit, rank: 0 }; b.aura[0] = { mod: aura, rank: 0 }; b.battle[0] = { mod: battle, rank: 0 };
    const r = P.evaluate(b), t = n => (r.totals.find(x => x.what === n) || {}).percent;
    return P.groupOf(turret) === 'integrated' && P.groupOf(aura) === 'aura' && P.groupOf(battle) === 'battle' && P.groupOf(tac) === 'tactical' && P.groupOf({ uniqueName: '/Lotus/Upgrades/Mods/Rifle/X', name: 'Serration' }) === ''
      && P.maxRank(turret) === 1 && P.linesAt(turret, 9)[0] === '+60% Turret Damage' && t('Turret Damage') === 100 && t('Turret Critical Chance') === 10 && t('Boarding Party damage') === 25
      && r.drain === 7 + 4 + 4 && r.auraGives === 2 && r.lines.length === 5 && r.doubles.join() === 'Section Density' && P.LAYOUT.reduce((n, g) => n + g.count, 0) === 15 && P.evaluate(null).drain === 0;
  });
  T('the Plexus (s57): each Battle and Tactical slot takes its own type, Defensive, Offensive, Super, in that order; other groups take any of theirs', () => {
    const P = window.PantheonPlexus, mod = (path, name) => ({ uniqueName: '/Lotus/Upgrades/Mods/Railjack/' + path, name, levelStats: [] });
    const pulse = mod('Abilities/A', 'Blackout Pulse'), ram = mod('Abilities/B', 'Particle Ram'), volley = mod('Abilities/C', 'Seeker Volley'), formUp = mod('Tactical/D', 'Form Up'), cloak = mod('Tactical/E', 'Void Cloak'), turret = mod('Gunnery/F', 'Predator');
    return P.kindOf(pulse) === 'defensive' && P.kindOf(ram) === 'offensive' && P.kindOf(volley) === 'super' && P.kindOf(turret) === '' &&
      P.slotFits(pulse, 'battle', 0) && !P.slotFits(pulse, 'battle', 2) && P.slotFits(volley, 'battle', 2) && !P.slotFits(volley, 'battle', 0) && P.slotFits(ram, 'battle', 1) &&
      P.slotFits(formUp, 'tactical', 0) && P.slotFits(cloak, 'tactical', 2) && !P.slotFits(cloak, 'battle', 2) && P.slotFits(turret, 'integrated', 5) && !P.slotFits(turret, 'battle', 0);
  });
  T('Arcane Impetus: its bonus is for one kind of status and is counted once for each kind the kit can inflict: every ability\'s damage types, all parts of a multi-part ability, the Helminth ability, an exalted weapon\'s own, and what the page adds for a modded one', () => {
    const Ab = window.PantheonAbilities;
    const table = { frames: { Test: { abilities: ['Burn', 'Verse', 'Gun'] }, Plain: { abilities: ['Shout'] } },
      abilities: { Burn: { stats: [{ damageTypes: ['Heat'] }, { damageTypes: ['Heat', 'True'] }, { text: 'Detonate Gas and Cold status damage-over-time', damageTypes: ['Gas', 'Cold'] }] }, Verse: { stats: [{ tab: 'One', damageTypes: ['Slash'] }, { tab: 'Two', damageTypes: ['Toxin'] }] }, Gun: { exalted: ['Pistols'], stats: [] }, Shout: { stats: [{}] }, Roar: { stats: [{ damageTypes: ['Puncture'] }] } },
      weapons: { Pistols: { attacks: [{ damage: { Impact: 10, Cold: 0 } }] } } };
    const own = Ab.kitStatusTypes(table, 'Test', null), more = Ab.kitStatusTypes(table, 'Test', { ability: 'Roar' }, ['Viral', 'Viral', 'Finisher']), none = Ab.kitStatusTypes(table, 'Plain', null);
    const impetus = { name: 'Arcane Impetus', uniqueName: '/a/impetus', levelStats: [{ stats: ['Unique Status Effects from Abilities grant +6% Ability Strength and +3% Ability Efficiency for 20s.'] }] };
    const run = (n, use) => Ab.buildStats({ arcanes: [{ arcane: impetus, rank: 0 }], statusCount: n, use });
    const off = run(4, {}), ids = off.sources.map(s => s.id), on = run(4, { [ids[0]]: true, [ids[1]]: true }), one = run(undefined, { [ids[0]]: true });
    return own.join() === 'Impact,Slash,Heat,Toxin' && more.join() === 'Impact,Puncture,Slash,Heat,Toxin,Viral' && none.length === 0
      && off.stats.strength === 1 && off.sources.length === 2 && off.sources[0].conditional && off.sources[0].perStatus && off.sources[0].statusCount === 4
      && Math.abs(on.stats.strength - 1.24) < 1e-9 && Math.abs(on.stats.efficiency - 1.12) < 1e-9 && Math.abs(one.stats.strength - 1.06) < 1e-9 && /4 kinds of status/.test(on.sources[0].name) && run(99, {}).sources[0].statusCount === 14;
  });
  T('Arcane Impetus by the wiki\'s page (s53): which abilities add no stack, Void only with an exalted weapon and Xata\'s Whisper, Magnetic bringing Electricity, the sources that reach every kind, Melee Afflictions and the companion mods', () => {
    const Ab = window.PantheonAbilities;
    const row = (...types) => ({ stats: [{ damageTypes: types }] });
    const table = { frames: { A: { abilities: ['Zap', 'Sickening Pulse', 'Void Hit'] }, B: { abilities: ['Bunraku'] }, L: { abilities: ['Decoy', 'Slash Hit'] }, X: { abilities: ['Gun', "Xata's Whisper"] }, P: { abilities: ['Slash Hit'] } },
      abilities: { Zap: row('Magnetic'), 'Sickening Pulse': row('Viral'), 'Void Hit': row('Void'), Bunraku: row('Slash'), Decoy: { stats: [] }, 'Slash Hit': row('Slash'), Gun: { exalted: ['Pistols'], stats: [] }, "Xata's Whisper": { stats: [] } },
      weapons: { Pistols: { attacks: [{ damage: { Impact: 10 } }] } } };
    const a = Ab.impetus(table, 'A', null, {}), b = Ab.impetus(table, 'B', null, {}), l0 = Ab.impetus(table, 'L', null, { fitted: [] }), l1 = Ab.impetus(table, 'L', null, { fitted: ['Damage Decoy'] });
    const x = Ab.impetus(table, 'X', null, {}), enc = Ab.impetus(table, 'P', null, { encumber: true });
    const aff0 = Ab.impetus(table, 'P', null, { afflictions: true }), aff1 = Ab.impetus(table, 'P', null, { afflictions: true, otherStatuses: ['Heat', 'Viral', 'Finisher'] });
    const pet = Ab.impetus(table, 'P', null, { companionMods: ['Arc Coil', 'Vitality'] });
    return a.kinds.join() === 'Electricity,Magnetic' && /Magnetic status/.test(a.by.Electricity) && a.notes.some(n => /Sickening Pulse adds no stack/.test(n)) && a.notes.some(n => /Void status counts only/.test(n)) && a.seconds === 20 &&
      b.count === 13 && !b.by.Void && b.by.Heat === 'Bunraku' && l0.kinds.join() === 'Slash' && l1.count === 13 && l1.by.Heat === 'Damage Decoy' && l1.by.Slash === 'Slash Hit' &&
      x.kinds.join() === 'Impact,Void' && enc.count === 13 && /Secondary Encumber/.test(enc.by.Cold) &&
      aff0.kinds.join() === 'Slash' && aff0.notes.some(n => /Open this Warframe from a loadout/.test(n)) && aff1.kinds.join() === 'Slash,Heat,Viral' && /Melee Afflictions/.test(aff1.by.Heat) &&
      pet.kinds.join() === 'Slash,Electricity' && /Arc Coil on your companion/.test(pet.by.Electricity);
  });
  T('an exalted weapon whose ability is subsumed off is gone, unless another ability of the kit still summons it (Dante\'s Final Verse and Noctua)', () => {
    const Ab = window.PantheonAbilities;
    const table = { frames: { Dante: { abilities: ['Noctua', 'Light Verse', 'Dark Verse', 'Final Verse'] }, 'Mesa Prime': { abilities: ['Ballistic Battery', 'Shooting Gallery', 'Shatter Shield', 'Peacemaker'] } },
      abilities: { Noctua: { exalted: ['Noctua'], stats: [] }, 'Light Verse': { stats: [] }, 'Dark Verse': { stats: [{ damageTypes: ['Slash'] }] },
        'Final Verse': { stats: [{ text: '1 Noctua copy limit per ally', tab: 'Wordwarden' }], flags: [{ kind: 'helminth', text: 'If a Helminth ability is subsumed over Noctua, Wordwarden can still be cast.' }] },
        'Ballistic Battery': { stats: [] }, 'Shooting Gallery': { stats: [] }, 'Shatter Shield': { stats: [] }, Peacemaker: { exalted: ['Regulators'], stats: [] }, Roar: { stats: [] } },
      weapons: { Noctua: { attacks: [{ damage: { Slash: 100, Radiation: 50 } }] }, Regulators: { attacks: [{ damage: { Impact: 10 } }] }, 'Regulators Prime': { attacks: [{ damage: { Impact: 12 } }] } } };
    const use = (f, h) => Ab.exaltedInUse(table, f, h).map(u => u.weapon + ':' + u.by + ':' + u.summoned).join();
    // A mere mention of the weapon, or a Helminth note that says it is lost, does not keep it (Excalibur's Slash Dash).
    const ex = { frames: { Excalibur: { abilities: ['Slash Dash', 'Radial Blind', 'Radial Javelin', 'Exalted Blade'] } },
      abilities: { 'Slash Dash': { description: "The powerful Exalted Blade's slashes inflict Slash Status.", stats: [], flags: [{ kind: 'helminth', text: 'If Exalted Blade is removed via the Helminth system, Slash Dash loses all related damage bonuses, including its Critical Chance.' }] },
        'Radial Blind': { stats: [] }, 'Radial Javelin': { stats: [] }, 'Exalted Blade': { exalted: ['Exalted Blade'], stats: [] } }, weapons: { 'Exalted Blade': { attacks: [{ damage: { Slash: 100 } }] } } };
    if (Ab.exaltedInUse(ex, 'Excalibur', { ability: 'Roar', slot: 4 }).length !== 0 || Ab.exaltedInUse(ex, 'Excalibur', null).length !== 1) return false;
    return use('Dante', null) === 'Noctua:Noctua:true' && use('Dante', { ability: 'Roar', slot: 1 }) === 'Noctua:Final Verse:false' && use('Dante', { ability: 'Roar', slot: 3 }) === 'Noctua:Noctua:true' &&
      // Both gone: nothing summons it.
      Ab.exaltedInUse({ frames: { Dante: { abilities: ['Noctua', 'Light Verse'] } }, abilities: table.abilities, weapons: table.weapons }, 'Dante', { ability: 'Roar', slot: 1 }).length === 0 &&
      use('Mesa Prime', null) === 'Regulators Prime:Peacemaker:true' && use('Mesa Prime', { ability: 'Roar', slot: 4 }) === '' &&
      Ab.exaltedUsable(table, 'Mesa Prime', { ability: 'Roar', slot: 4 }, 'Regulators Prime') === false && Ab.exaltedUsable(table, 'Mesa Prime', { ability: 'Roar', slot: 1 }, 'Regulators Prime') === true &&
      Ab.exaltedUsable(table, 'Dante', { ability: 'Roar', slot: 1 }, 'Noctua') === true && Ab.exaltedUsable(table, 'Nobody', { ability: 'Roar', slot: 1 }, 'Noctua') === true &&
      // Arcane Impetus: Mesa with Peacemaker subsumed off gets nothing from her Regulators; Dante keeps Noctua's kinds through Final Verse.
      Ab.impetus(table, 'Mesa Prime', null, {}).kinds.join() === 'Impact' && Ab.impetus(table, 'Mesa Prime', { ability: 'Roar', slot: 4 }, {}).kinds.length === 0 &&
      Ab.impetus(table, 'Mesa Prime', { ability: 'Roar', slot: 4 }, {}).notes.some(n => /^Peacemaker was replaced by Roar/.test(n)) &&
      Ab.impetus(table, 'Dante', { ability: 'Roar', slot: 1 }, {}).kinds.join() === 'Slash,Radiation' && /Noctua, through Final Verse/.test(Ab.impetus(table, 'Dante', { ability: 'Roar', slot: 1 }, {}).by.Radiation);
  });
  T('Arcane Impetus (s53): the companion mods by what their own pages say, and Syndicate radial effects by the weapon or augment mod that carries them', () => {
    const Ab = window.PantheonAbilities;
    const table = { frames: { P: { abilities: ['Slash Hit'] } }, abilities: { 'Slash Hit': { stats: [{ damageTypes: ['Slash'] }] } }, weapons: {} };
    const run = o => Ab.impetus(table, 'P', null, o);
    const pets = run({ companionMods: ['Coolant Leak', 'Reflex Denial', 'Synergized Prospectus', 'Null Audit'] });
    // Manifold Bond needs an ability mod that deals damage or applies a status (the wiki's list): alone, with a mod
    // that is not one (Cordon), or with Null Audit only, it adds nothing.
    const alone = run({ companionMods: ['Manifold Bond'], companionWeaponTypes: ['Heat', 'Viral'] }), cordon = run({ companionMods: ['Manifold Bond', 'Cordon', 'Null Audit'], companionWeaponTypes: ['Heat', 'Viral'] });
    const bond0 = run({ companionMods: ['Manifold Bond', 'Shockwave Actuators'] }), bond1 = run({ companionMods: ['Manifold Bond', 'Shockwave Actuators'], companionWeaponTypes: ['Heat', 'Viral'] });
    const syn = Ab.syndicateEffects([{ name: 'Synoid Gammacor', melee: false, fitted: [] }, { name: 'Vaykor Hek', melee: false, fitted: [] }, { name: 'Sancti Magistar', melee: true, fitted: [] },
      { name: 'Skana', melee: true, fitted: [{ name: 'Bright Purity', text: "+100% Melee Damage +1 'Purity'" }, { name: 'Pressure Point', text: '+120% Melee Damage' }] }]);
    const withSyn = run({ syndicate: syn });
    // Reflex Denial's Magnetic is not from an ability, so it brings no Electricity by itself; the Prospectus gives Electricity.
    return pets.kinds.join() === 'Slash,Cold,Electricity,Magnetic' && /Reflex Denial/.test(pets.by.Magnetic) && /Synergized Prospectus/.test(pets.by.Electricity) && pets.notes.some(n => /^Null Audit/.test(n)) &&
      run({ companionMods: ['Reflex Denial'] }).kinds.join() === 'Slash,Magnetic' &&
      alone.kinds.join() === 'Slash' && alone.notes.some(n => /^Manifold Bond is fitted, but none/.test(n)) && cordon.kinds.join() === 'Slash' && cordon.notes.some(n => /Null Audit does so only/.test(n)) &&
      bond0.kinds.join() === 'Slash' && bond0.notes.some(n => /^Manifold Bond makes/.test(n)) && bond1.kinds.join() === 'Slash,Heat,Viral' && /your companion's ability \(Shockwave Actuators\) inflicts what its weapon deals/.test(bond1.by.Heat) &&
      // The companion's other ability mods are named as what carries it; with only the weapon's own types known, that is said.
      /\(Synergized Prospectus\) inflicts what Batoten deals/.test(run({ companionMods: ['Manifold Bond', 'Synergized Prospectus'], companionWeaponTypes: ['Puncture'], companionWeapon: 'Batoten' }).by.Puncture) &&
      // Without Manifold Bond fitted, an ability mod gives only its own kind, whatever the weapon deals.
      run({ companionMods: ['Synergized Prospectus'], companionWeaponTypes: ['Puncture', 'Viral'], companionWeapon: 'Batoten' }).kinds.join() === 'Slash,Electricity' &&
      run({ companionMods: ['Manifold Bond', 'Repo Audit'], companionWeaponTypes: ['Puncture'], companionWeapon: 'Batoten', companionWeaponOwnOnly: true }).notes.some(n => /^Only what Batoten deals by itself/.test(n)) &&
      syn.map(s => s.effect + ':' + s.kind).join() === 'Entropy:Magnetic,Justice:null,Purity:Corrosive' && /Bright Purity on Skana/.test(syn[2].from) &&
      withSyn.kinds.join() === 'Slash,Corrosive,Magnetic' && /Entropy \(Synoid Gammacor\)/.test(withSyn.by.Magnetic) && withSyn.notes.some(n => /^Justice \(Vaykor Hek\) deals Blast damage/.test(n));
  });
})(window.PantheonTest);
