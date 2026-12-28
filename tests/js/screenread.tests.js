// Tests: the relic reward (H4) and riven (H5) screen readers (app/js/engine/screenread.js), on made-up OCR lines and
// the trimmed game tables in tests/fixtures/screenread/data.js. No screenshot of anyone's game.
(function (T) {
  const SR = window.PantheonScreenRead, D = window.PantheonScreenReadData;
  const line = (x, y, text, h) => ({ x: x, y: y, w: text.length * 13, h: h || 24, text: text });
  // A riven's value on the card, from DE's base (riven.js's formula): rank, buffs/curses, roll.
  const entry = (type, tag) => D.types[type].find(e => e.tag === tag);
  const shown = (type, tag, rank, buffs, curses, curse, roll) => window.PantheonRiven.statValue(entry(type, tag).upgradeValues[0].value, rank, buffs, curses, curse, roll);
  const pct = v => (v >= 0 ? '+' : '') + (Math.round(v * 1000) / 10).toFixed(1) + '%';

  T('screen reader H4: four relic rewards read left to right, a long name on two lines joined, player names and other text dropped', () => {
    const lines = [line(300, 700, 'NEKROS PRIME'), line(306, 728, 'CHASSIS BLUEPRINT'), line(700, 700, '2 X FORMA BLUEPRINT'), line(1100, 700, 'AKSTILETTO PRIME'), line(1110, 728, 'BARREL'),
      line(1500, 700, 'TRINlTY PRIME SYSTEMS'), line(1512, 728, 'BLUEPRINT'), line(320, 780, 'Someone_123'), line(720, 780, 'AnotherPlayer'), line(900, 100, 'VOID FISSURE'), line(40, 1000, 'Nekros Prime Blueprint')];
    const r = SR.relicRewards(lines, { names: D.names });
    return r.found && r.rewards.map(x => x.name).join(' | ') === 'Nekros Prime Chassis Blueprint | 2X Forma Blueprint | Akstiletto Prime Barrel | Trinity Prime Systems Blueprint'
      && r.rewards[3].conf < 1 && r.rewards[3].conf > 0.9 && r.rewards[0].conf === 1 && !/Someone|Another/.test(JSON.stringify(r)) && /away from the row/.test(r.flags.join());
  });

  T('screen reader H4: the relics the mission\'s log names narrow the check: a name outside them is flagged and its confidence capped', () => {
    const mine = SR.rewardsOf(D.relics, ['Axi A1 Relic', 'Lith N1']);
    const r = SR.relicRewards([line(300, 700, 'AKSTILETTO PRIME BARREL'), line(700, 700, 'NOVA PRIME CHASSIS'), line(705, 728, 'BLUEPRINT'), line(1100, 700, 'GLAIVE PRIME BLUEPRINT')], { names: D.names, relicRewards: mine });
    return mine.indexOf('Akstiletto Prime Barrel') >= 0 && mine.indexOf('Glaive Prime Blueprint') < 0 && r.rewards.length === 3 && r.rewards[0].inRelics === true && r.rewards[1].inRelics === true
      && r.rewards[2].inRelics === false && r.rewards[2].conf === 0.5 && r.confidence === 0.5 && /Glaive Prime Blueprint is not a reward/.test(r.flags.join());
  });

  T('screen reader H4: no reward names, no reading; a name OCR mangled past a fifth of its letters is not taken', () => {
    const none = SR.relicRewards([line(10, 10, 'ARSENAL'), line(10, 60, 'Equipment')], { names: D.names });
    const bad = SR.relicRewards([line(300, 700, 'NXKRZS PRQMX CHXSSXS BLXXPRXNT')], { names: D.names });
    return !none.found && none.confidence === 0 && /not found/.test(none.flags[0]) && !bad.found;
  });

  // (2026-12-27)
  T('screen reader H4: a name on three lines is read, beside shorter ones that end at the same height; every reward name, wrapped at any width, is read as itself', () => {
    const wrap = (n, max) => n.toUpperCase().split(' ').reduce((L, w) => { const l = L[L.length - 1]; if (l && (l + ' ' + w).length > max) L.push(w); else L[L.length - 1] = (l ? l + ' ' : '') + w; return L; }, ['']);
    return [14, 19, 26].every(max => D.names.every((n, i) => {
      const four = [n, D.names[(i * 7 + 3) % D.names.length], D.names[(i * 13 + 5) % D.names.length], D.names[(i * 29 + 11) % D.names.length]], lines = [];
      four.forEach((m, q) => wrap(m, max).forEach((t, k, all) => lines.push(line(400 + q * 400 - t.length * 6.5, 700 + (k - all.length) * 28, t))));
      const r = SR.relicRewards(lines, { names: D.names });
      return r.rewards.map(x => x.name).join(' | ') === four.join(' | ') && r.others === 0;
    }));
  });

  T('screen reader H4: a reading that fits two names equally well is not taken; one a letter from a second name is told as unsure', () => {
    const names = ['Gara Prime Blueprint', 'Garuda Prime Blueprint'], read = t => SR.relicRewards([line(300, 700, t)], { names: names }).rewards;
    const near = read('GARUDDA PRIME BLUEPRINT'), a = read('GARUOA PRIME BLUEPRINT');
    return read('GARUA PRIME BLUEPRINT').length === 0 && near[0].name === 'Garuda Prime Blueprint' && near[0].conf > 0.9 && a[0].name === 'Garuda Prime Blueprint' && a[0].conf < 0.9 && read('GARA PRIME BLUEPRINT')[0].conf === 1;
  });

  T('screen reader H4: names beside the row are counted: none on a reward screen, some where the next relic is chosen', () => {
    const row = [line(300, 700, 'AKSTILETTO PRIME BARREL'), line(1100, 700, 'GLAIVE PRIME BLUEPRINT')];
    return SR.relicRewards(row, { names: D.names }).others === 0 && SR.relicRewards(row.concat([line(300, 300, 'AKSTILETTO PRIME BARREL')]), { names: D.names }).others === 1;
  });

  T('screen reader H5: a Braton Prime riven: weapon, its word, three stats with the curse, the rank and rolls found from DE\'s formula, MR and rerolls', () => {
    const t = 'LotusRifleRandomModRare';
    const cc = shown(t, 'WeaponCritChanceMod', 8, 2, 1, false, 0.5), ms = shown(t, 'WeaponFireIterationsMod', 8, 2, 1, false, 1), zm = shown(t, 'WeaponZoomFovMod', 8, 2, 1, true, 0.3);
    const lines = [line(900, 300, 'BRATON PRIME SATICRON'), line(900, 380, pct(cc).replace(/0/g, 'O') + ' Critical Chance'), line(900, 420, pct(ms) + ' Multishot'), line(900, 460, pct(zm) + ' Zoom'), line(860, 600, 'MR 12'), line(1000, 640, 'Rerolls: 7')];
    const r = SR.riven(lines, { types: D.types, weapons: D.weapons });
    return r.found && r.weapon === 'Braton Prime' && r.type === t && r.word === 'Saticron' && r.nameOk === true && r.rank === 8 && r.mr === 12 && r.rerolls === 7
      && r.stats.map(s => s.tag).join() === 'WeaponCritChanceMod,WeaponFireIterationsMod,WeaponZoomFovMod' && r.stats[2].curse && !r.stats[0].curse && r.stats.every(s => s.fits)
      && Math.abs(r.rolls[0] - 0.5) < 0.01 && Math.abs(r.rolls[1] - 1) < 0.01 && r.stats[2].number < 0 && r.confidence === 1 && !r.flags.length;
  });

  T('screen reader H5: a faction stat (x1.xx), a label that wrapped onto two lines, an unranked riven (the values fit rank 0 only)', () => {
    const t = 'LotusShotgunRandomModRare';
    const fd = shown(t, 'WeaponFactionDamageGrineer', 0, 2, 0, false, 0.6), wc = shown(t, 'WeaponWeakpointCriticalChance', 0, 2, 0, false, 0.2);
    const lines = [line(900, 300, 'TIGRIS PRIME'), line(900, 330, 'Argi-' + 'excon'), line(900, 380, 'x' + (1 + fd).toFixed(2) + ' Damage to Grineer'), line(900, 420, pct(wc) + ' Weak Point Critical'), line(905, 446, 'Chance')];
    const r = SR.riven(lines, { types: D.types, weapons: D.weapons });
    const words = SR.wordsFor([entry(t, 'WeaponFactionDamageGrineer'), entry(t, 'WeaponWeakpointCriticalChance')]);
    return r.weapon === 'Tigris Prime' && r.type === t && r.stats.length === 2 && r.stats[0].tag === 'WeaponFactionDamageGrineer' && r.stats[1].tag === 'WeaponWeakpointCriticalChance'
      && Math.abs(r.stats[0].value - fd) < 0.006 && r.ranks.indexOf(0) >= 0 && r.rank !== 8 && words.indexOf('Argieus') >= 0 && r.nameOk === false && /syllables/.test(r.flags.join()) && r.confidence <= 0.6;
  });

  T('screen reader H5: a value that fits no rank (a digit read wrong) is flagged and lowers the confidence; a stat this weapon\'s rivens never have is named', () => {
    const t = 'LotusRifleRandomModRare';
    const cc = shown(t, 'WeaponCritChanceMod', 8, 2, 0, false, 0.5), dm = shown(t, 'WeaponDamageAmountMod', 8, 2, 0, false, 0.5);
    const wrong = SR.riven([line(900, 300, 'BRATON PRIME CRITAVISI'), line(900, 380, pct(cc * 3) + ' Critical Chance'), line(900, 420, pct(dm) + ' Damage')], { types: D.types, weapons: D.weapons });
    const melee = SR.riven([line(900, 300, 'BRATON PRIME'), line(900, 380, pct(cc) + ' Critical Chance'), line(900, 420, '+90.0% Range')], { types: D.types, weapons: D.weapons });
    return wrong.found && !wrong.ranks.length && /fit no rank/.test(wrong.flags.join()) && wrong.confidence <= 0.5
      && /"Range" is not a stat this weapon's rivens have/.test(melee.flags.join()) && !melee.found;
  });

  T('screen reader H5: a veiled riven says so; a screen without stat lines is not a riven', () => {
    const v = SR.riven([line(900, 300, 'Riven Mod'), line(900, 340, 'Veiled'), line(900, 380, 'Complete the challenge to unveil')], { types: D.types, weapons: D.weapons });
    const n = SR.riven([line(10, 10, 'ARSENAL')], { types: D.types, weapons: D.weapons });
    return v.veiled && !v.found && !n.found && /not found/.test(n.flags[0]);
  });

  T('screen reader H5: the riven\'s word is made the game\'s way: the best roll\'s prefix, for three buffs a hyphen and the next, the last one\'s suffix', () => {
    const t = 'LotusRifleRandomModRare';
    const w2 = SR.wordsFor([entry(t, 'WeaponCritChanceMod'), entry(t, 'WeaponFireIterationsMod')]);
    const w3 = SR.wordsFor([entry(t, 'WeaponCritChanceMod'), entry(t, 'WeaponFireIterationsMod'), entry(t, 'WeaponDamageAmountMod')]);
    return w2.join() === 'Critacan,Saticron' && w3.length === 6 && w3.indexOf('Crita-satiata') >= 0 && SR.wordsFor([entry(t, 'WeaponCritChanceMod')]).length === 0;
  });

  T('screen reader H5: Mastery Rank and rerolls read through OCR\'s slips ("MRIZ", "M R 1 4", "Rerolls: I5"); a rank outside 8-16 is no Mastery Rank', () => {
    const t = 'LotusRifleRandomModRare';
    const cc = shown(t, 'WeaponCritChanceMod', 8, 2, 0, false, 0.5), dm = shown(t, 'WeaponDamageAmountMod', 8, 2, 0, false, 0.5);
    const card = extra => [line(900, 300, 'BRATON PRIME'), line(900, 380, pct(cc) + ' Critical Chance'), line(900, 420, pct(dm) + ' Damage')].concat(extra);
    const a = SR.riven(card([line(860, 600, 'MRIZ'), line(1000, 600, 'Rerolls: I5')]), { types: D.types, weapons: D.weapons });
    const b = SR.riven(card([line(860, 600, 'M R 1 4')]), { types: D.types, weapons: D.weapons });
    const c = SR.riven(card([line(860, 600, 'MR 3')]), { types: D.types, weapons: D.weapons });
    return a.mr === 12 && a.rerolls === 15 && b.mr === 14 && b.rerolls === null && c.mr === null;
  });

  T('screen reader numbers: OCR\'s slips in a stat\'s number are put right (O, l, a comma), and a line without a number is not a stat', () => {
    const a = SR.statNumber('+12O,5% Critical Chance'), b = SR.statNumber('x l.32 Damage to Corpus'), c = SR.statNumber('\u221245.2% Zoom'), d = SR.statNumber('Critical Chance');
    return a.n === 120.5 && a.percent && a.sign === 1 && a.rest === 'Critical Chance' && b.times && b.n === 1.32 && c.sign === -1 && c.n === 45.2 && d === null;
  });

  T('screen reader tables: prepare trims DE\'s raw files to what the readers check against; a shotgun told by the wiki\'s class, a Kitgun and a Zaw by the part their Riven names, a companion\'s weapon by its path', () => {
    const drops = JSON.stringify({ relics: [{ tier: 'Axi', relicName: 'Z9', state: 'Intact', rewards: [{ itemName: 'Made Prime Blueprint', rarity: 'Rare', chance: 2 }] }, { tier: 'Axi', relicName: 'Z9', state: 'Radiant', rewards: [{ itemName: 'Made Prime Blueprint' }] }] });
    const ups = JSON.stringify({ ExportUpgrades: [{ uniqueName: '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', upgradeEntries: [{ tag: 'WeaponCritChanceMod', prefixTag: 'crita', suffixTag: 'cron', upgradeValues: [{ value: 0.0111, locTag: '|val|% Critical Chance' }] }] }, { uniqueName: '/Lotus/Upgrades/Mods/Rifle/Serration', upgradeEntries: [] }] });
    const wps = JSON.stringify({ ExportWeapons: [{ uniqueName: '/Lotus/Weapons/Made/Gun/MadeGun', name: 'Made Gun', productCategory: 'LongGuns' }, { uniqueName: '/Lotus/Weapons/Made/Gun/MadeBoom', name: 'Made Boom', productCategory: 'LongGuns' },
      { uniqueName: '/Lotus/Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Barrel/A', name: 'Catchmoon', productCategory: 'Pistols' }, { uniqueName: '/Lotus/Weapons/Made/Amp', name: 'Made Amp', productCategory: 'OperatorAmps' },
      { uniqueName: '/Lotus/Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Handle/A', name: 'Gibber', productCategory: 'Pistols' }, { uniqueName: '/Lotus/Weapons/Infested/Pistols/InfKitGun/Barrels/InfBarrelEgg/A', name: 'Sporelacer', productCategory: 'Pistols' },
      { uniqueName: '/Lotus/Weapons/Infested/Pistols/InfKitGun/Clips/A', name: 'Thymoid', productCategory: 'Pistols' }, { uniqueName: '/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/PvPVariantTipOne', name: 'Balla', productCategory: 'Pistols' }, { uniqueName: '/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOne', name: 'Balla', productCategory: 'Pistols' },
      { uniqueName: '/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipOne', name: 'Plague Kripath', productCategory: 'Pistols' }, { uniqueName: '/Lotus/Weapons/Ostron/Melee/ModularMelee01/Handle/HandleOne', name: 'Peye', productCategory: 'Pistols' },
      { uniqueName: '/Lotus/Types/Sentinels/SentinelWeapons/Made', name: 'Made Beam', productCategory: 'SentinelWeapons' }, { uniqueName: '/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetMeleeWeaponPS', name: 'Made Claw', productCategory: 'SentinelWeapons' }] });
    const cls = JSON.stringify({ data: { '/Lotus/Weapons/Made/Gun/MadeBoom': { class: 'Shotgun' } } });
    const d = SR.prepare(drops, ups, wps, [cls]);
    return d.relics.length === 1 && d.names.join() === 'Made Prime Blueprint' && Object.keys(d.types).join() === 'LotusRifleRandomModRare' && d.types.LotusRifleRandomModRare[0].prefixTag === 'crita'
      && d.weapons.map(w => w.name + ':' + w.type).join() === 'Made Gun:LotusRifleRandomModRare,Made Boom:LotusShotgunRandomModRare,Catchmoon:LotusModularPistolRandomModRare,Sporelacer:LotusModularPistolRandomModRare,Balla:LotusModularMeleeRandomModRare,Plague Kripath:LotusModularMeleeRandomModRare,Made Beam:LotusRifleRandomModRare,Made Claw:PlayerMeleeWeaponRandomModRare';
  });

  T('screen reader tables (2026-12-27): a companion\'s weapon gets the kind of Riven Hephaestus gives it, whatever its path says', () =>
    ['SentinelWeapons/SentGlaiveWeapon', 'SentinelWeapons/BurstLaserPistol', 'SentinelWeapons/SentShotgun', 'SentinelWeapons/LaserRifle', 'ZanukaPets/ZanukaPetMeleeWeaponIP', 'MoaPetComponents/CryoxionWeapon']
      .map(p => ({ uniqueName: '/Lotus/Types/' + p, productCategory: 'SentinelWeapons' })).every(w => SR.rivenTypeOf(w) === window.PantheonRiven.typeFor(window.PantheonWeapon.weaponClass(w))));

  T('screen reader H5 (2026-12-27): a Kitgun\'s and a Zaw\'s card are read with their own kind; without a name those kinds settle nothing', () => {
    const p = 'LotusPistolRandomModRare', types = Object.assign({}, D.types, { LotusModularPistolRandomModRare: D.types[p], LotusModularMeleeRandomModRare: D.types.PlayerMeleeWeaponRandomModRare });
    const weapons = D.weapons.concat([{ name: 'Gaze', type: 'LotusModularPistolRandomModRare' }, { name: 'Plague Kripath', type: 'LotusModularMeleeRandomModRare' }]);
    const card = (title, t, a, b) => [line(900, 300, title), line(900, 380, pct(shown(t, a, 8, 2, 0, false, 0.5)) + ' ' + window.PantheonRiven.label(entry(t, a).upgradeValues[0].locTag)), line(900, 420, pct(shown(t, b, 8, 2, 0, false, 0.5)) + ' ' + window.PantheonRiven.label(entry(t, b).upgradeValues[0].locTag))];
    const m = 'PlayerMeleeWeaponRandomModRare', word = (t, a, b) => SR.wordsFor([entry(t, a), entry(t, b)])[0].toUpperCase();
    const g = SR.riven(card('GAZE ' + word(p, 'WeaponCritChanceMod', 'WeaponFireIterationsMod'), p, 'WeaponCritChanceMod', 'WeaponFireIterationsMod'), { types: types, weapons: weapons });
    const z = SR.riven(card('PLAGUE KRIPATH ' + word(m, 'WeaponCritDamageMod', 'WeaponMeleeDamageMod'), m, 'WeaponCritDamageMod', 'WeaponMeleeDamageMod'), { types: types, weapons: weapons });
    const none = SR.riven(card('', p, 'WeaponCritChanceMod', 'WeaponFireIterationsMod'), { types: types, weapons: weapons });
    return g.weapon === 'Gaze' && g.type === 'LotusModularPistolRandomModRare' && g.nameOk === true && g.rank === 8 && z.weapon === 'Plague Kripath' && z.type === 'LotusModularMeleeRandomModRare' && z.nameOk === true && z.stats.every(s => s.fits) && !/Modular/.test(none.type);
  });

  T('relic screen tables (2026-12-18): prepareRelics keeps the reward names and their Ducats: a part as the export names it ("<item> Blueprint" in the drop tables), a main blueprint named after what it builds', () => {
    const drops = JSON.stringify({ relics: [{ tier: 'Lith', relicName: 'Z1', state: 'Intact', rewards: [{ itemName: 'Made Prime Chassis Blueprint' }, { itemName: 'Made Prime Blueprint' }, { itemName: 'Gun Prime Barrel' }, { itemName: 'Forma Blueprint' }] },
      { tier: 'Lith', relicName: 'Z1', state: 'Radiant', rewards: [{ itemName: 'Other Prime Link' }] }] });
    const res = JSON.stringify({ ExportResources: [{ uniqueName: '/M/C', name: 'Made Prime Chassis', primeSellingPrice: 15 }, { uniqueName: '/G/B', name: 'Gun Prime Barrel', primeSellingPrice: 45 }, { uniqueName: '/F', name: 'Forma', primeSellingPrice: 0 }] });
    const rec = JSON.stringify({ ExportRecipes: [{ uniqueName: '/R/MadePrimeBlueprint', resultType: '/W/MadePrime', primeSellingPrice: 100 }] });
    const t = SR.prepareRelics(drops, res, rec, [JSON.stringify({ ExportWarframes: [{ uniqueName: '/W/MadePrime', name: 'Made Prime' }] })]);
    return t.names.length === 4 && t.names.indexOf('Other Prime Link') < 0 && t.ducats['Made Prime Chassis Blueprint'] === 15 && t.ducats['Made Prime Blueprint'] === 100 &&
      t.ducats['Gun Prime Barrel'] === 45 && !('Forma Blueprint' in t.ducats);
  });

  T('relic screen advice (2026-12-18): each reward with its platinum and Ducats; the pick is the most platinum (a part priced with or without "blueprint"), else the most Ducats, else none', () => {
    const rewards = [{ name: 'Made Prime Chassis Blueprint', conf: 1 }, { name: 'Forma Blueprint', conf: 1 }, { name: 'Gun Prime Barrel', conf: 0.9 }, { name: 'Made Prime Blueprint', conf: 1 }];
    const ducats = { 'Made Prime Chassis Blueprint': 15, 'Gun Prime Barrel': 45, 'Made Prime Blueprint': 100 };
    const a = SR.relicAdvice(rewards, { ducats: ducats, prices: { 'made prime chassis': { median: 8.04, volume: 30 }, 'gun prime barrel': { median: 21.5, volume: 12 }, 'made prime blueprint': { median: 4, volume: 50 } } });
    const b = SR.relicAdvice(rewards, { ducats: ducats, prices: {} });
    const c = SR.relicAdvice(rewards.slice(1, 2), { ducats: ducats });
    const tie = SR.relicAdvice(rewards, { ducats: ducats, prices: { 'gun prime barrel': { median: 9 }, 'made prime blueprint': { median: 9 } } });
    return a.pick === 2 && a.why === 'platinum' && a.rows[0].plat === 8 && a.rows[0].ducats === 15 && a.rows[1].plat === null && a.rows[1].ducats === null && a.rows[2].conf === 0.9 &&
      b.pick === 3 && b.why === 'ducats' && c.pick === -1 && c.why === '' && tie.pick === 3;
  });

  T('riven splices (2026-12-18, "proposal accepted"): the recipe table covers exactly the 18 spliced traits of DE\'s entries, every input is a trait DE has, and every Riven type that has a spliced trait can roll one of its pairs', () => {
    const R = window.PantheonRiven, c = R.checkSplices(D.types);
    return R.SPLICES.length === 18 && R.SPLICED_TAGS.length === 18 && !c.missing.length && !c.extra.length && !c.unknown.length && !Object.keys(c.noPair).length &&
      R.checkSplices({ X: [{ tag: 'WeaponViralDamageMod' }] }).noPair.X[0] === 'WeaponViralDamageMod' && R.checkSplices({}).unknown.indexOf('ComboDurationMod') >= 0;
  });

  T('riven splices (2026-12-18): what a Riven can be spliced into, from two traits it holds (a curse counts), by its type; none once it holds a spliced trait; the values still to confirm are marked', () => {
    const R = window.PantheonRiven, rifle = D.types.LotusRifleRandomModRare, melee = D.types.PlayerMeleeWeaponRandomModRare;
    const a = R.splicesFor({ buffs: [{ tag: 'WeaponDamageAmountMod' }, { tag: 'WeaponToxinDamageMod' }, { tag: 'WeaponFreezeDamageMod' }], curses: [{ tag: 'WeaponZoomFovMod' }] }, rifle);
    const m = R.splicesFor({ buffs: [{ tag: 'WeaponFireRateMod' }, { tag: 'WeaponMeleeRangeIncMod' }, { tag: 'WeaponMeleeFactionDamageCorpus' }], curses: [{ tag: 'WeaponMeleeFactionDamageGrineer' }] }, melee);
    const done = R.splicesFor({ buffs: [{ tag: 'WeaponViralDamageMod' }, { tag: 'WeaponDamageAmountMod' }, { tag: 'WeaponZoomFovMod' }] }, rifle);
    const arch = R.splicesFor({ buffs: [{ tag: 'WeaponAmmoMaxMod' }, { tag: 'WeaponReloadSpeedMod' }] }, D.types.LotusArchgunRandomModRare);
    return a.map(x => x.tag).join() === 'WeaponWeakpointDamage,WeaponViralDamageMod' && a[0].from.join() === 'WeaponDamageAmountMod,WeaponZoomFovMod' &&
      m.map(x => x.tag).join() === 'WeaponMeleeParryAngleMod,WeaponFactionDamageOrokin' && done.length === 0 && arch.length === 0 &&
      /^To confirm/.test(R.toConfirm('WeaponAmmoEfficiency')) && R.toConfirm('WeaponViralDamageMod') === '' && R.toConfirm('WeaponCritChanceMod') === '';
  });

  // (2026-12-18, the owner: "If a stat is spliced (like blast) it is locked by default.") A made-up spliced rifle riven
  // (three buffs, one of them Blast, which only a Riven Splicer gives, and a Weapon Recoil curse the card writes with
  // "+"): the reader marks the spliced line locked and no other; its number is taken as shown and fits DE's formula
  // with Blast's own base like the rest; the riven's own record decodes to the same text the card shows.
  T('riven splices: a spliced stat read off the card is locked, its value as shown, and the record decodes to the same line', () => {
    const t = 'LotusRifleRandomModRare', R = window.PantheonRiven;
    const rolls = { WeaponCritDamageMod: 0.4, WeaponBlastDamageMod: 0.7, WeaponElectricityDamageMod: 0.2, WeaponRecoilReductionMod: 0.6 };
    const v = tag => shown(t, tag, 8, 3, 1, tag === 'WeaponRecoilReductionMod', rolls[tag]);
    const lines = [line(900, 300, 'BRATON PRIME'), line(900, 380, pct(v('WeaponCritDamageMod')) + ' Critical Damage'), line(900, 420, pct(v('WeaponBlastDamageMod')) + ' Blast'),
      line(900, 460, pct(v('WeaponElectricityDamageMod')) + ' Electricity'), line(900, 500, pct(v('WeaponRecoilReductionMod')) + ' Weapon Recoil')];
    const r = SR.riven(lines, { types: D.types, weapons: D.weapons });
    const blast = r.stats[1], rec = { buffs: ['WeaponCritDamageMod', 'WeaponBlastDamageMod', 'WeaponElectricityDamageMod'].map(tag => ({ tag: tag, u: rolls[tag] })), curses: [{ tag: 'WeaponRecoilReductionMod', u: rolls.WeaponRecoilReductionMod }] };
    const dec = R.decode(rec, D.types[t], 8).find(x => x.tag === 'WeaponBlastDamageMod');
    return r.found && r.rank === 8 && r.stats.map(x => x.locked).join() === 'false,true,false,false' && blast.tag === 'WeaponBlastDamageMod' && blast.fits
      && Math.abs(blast.value - v('WeaponBlastDamageMod')) < 0.001 && blast.number === Math.round(v('WeaponBlastDamageMod') * 1000) / 10 && r.stats[3].curse && r.stats[3].number > 0
      && R.splicedTag(rec) === 'WeaponBlastDamageMod' && R.display(entry(t, 'WeaponBlastDamageMod').upgradeValues[0].locTag, dec.value) === pct(v('WeaponBlastDamageMod')).replace(/\.0%$/, '%')
      && !r.flags.some(f => /fit|not a stat/.test(f));
  });

  // ---------- the Riven check (2026-12-26) ----------
  // A made-up card as the game's cycling screen sets it: every line centred on one x, the title above, the buttons below.
  const mid = (cx, y, text, h) => { const w = text.length * (h || 24) * 0.55; return { x: cx - w / 2, y: y, w: w, h: h || 24, text: text }; };
  const rifle = 'LotusRifleRandomModRare';
  const madeCard = (cx, name, rank, stats, below) => [mid(cx, 600, name)].concat(stats.map((s, i) => mid(cx, 640 + 32 * i, pct(shown(rifle, s[0], rank, stats.filter(q => !q[3]).length, stats.filter(q => q[3]).length, !!s[3], s[2])) + ' ' + s[1])), (below || []).map((t, i) => mid(cx, 800 + 40 * i, t)));
  const oldCard = [['WeaponCritChanceMod', 'Critical Chance', 0.75], ['WeaponFireIterationsMod', 'Multishot', 0.2], ['WeaponZoomFovMod', 'Zoom', 0.5, true]];
  const newCard = [['WeaponCritDamageMod', 'Critical Damage', 1], ['WeaponElectricityDamageMod', 'Electricity', 0], ['WeaponFireRateMod', 'Fire Rate (x2 for Bows)', 0.5]];
  const tables = { types: D.types, weapons: D.weapons };

  T('Riven check: one card among the screen\'s other words: each stat with its roll and the least and most it could have been, the button "CYCLE FOR 3,500" and the weapons beside it left out', () => {
    const lines = [mid(200, 40, 'INVENTORY / MODS'), mid(1700, 500, 'FITS IN'), mid(1700, 540, 'BRATON PRIME')].concat(madeCard(960, 'Braton Prime Saticron', 8, oldCard, ['LOCK TRAIT', 'CYCLE FOR 3,500', 'Remaining Kuva 120,000']));
    const c = SR.rivens(lines, tables).cards;
    if (c.length !== 1 || !c[0].ok) return false;
    const r = c[0].read, s = r.stats, base = tag => entry(rifle, tag).upgradeValues[0].value, R = window.PantheonRiven;
    const ends = R.statRange(base('WeaponCritChanceMod'), r.rank, 2, 1, false).map(v => Math.round(v * 1000) / 10);
    return r.weapon === 'Braton Prime' && r.nameOk === true && s.length === 3 && s[2].curse && r.ranks.indexOf(8) >= 0 && r.rank === 8 && Math.abs(s[0].roll - 0.75) < 0.01 && Math.abs(s[1].roll - 0.2) < 0.01 && Math.abs(s[2].roll - 0.5) < 0.02 &&
      s[0].least === ends[0] && s[0].most === ends[1] && s[2].most < s[2].least && s[2].least < 0 && c[0].box.x > 600 && c[0].box.x + c[0].box.w < 1320 && c[0].box.y < 600 && c[0].box.y + c[0].box.h > 740;
  });

  T('Riven check: two cards side by side, at the same heights, are read apart and left to right (one read alone would mix their lines)', () => {
    const lines = madeCard(1260, 'Braton Prime Critacron', 8, newCard).concat(madeCard(700, 'Braton Prime Saticron', 8, oldCard));
    const c = SR.rivens(lines, tables).cards;
    return c.length === 2 && c.every(x => x.read.weapon === 'Braton Prime' && x.read.stats.length === 3 && x.read.ranks.indexOf(8) >= 0) && c[0].read.stats[0].label === 'Critical Chance' && c[1].read.stats[0].label === 'Critical Damage' && c[0].ok && c[1].ok &&
      c[1].read.stats[0].roll > 0.99 && c[1].read.stats[1].roll < 0.02;
  });

  T('Riven check: an element\'s sign read as a letter or two does not lose the stat', () => {
    const lines = madeCard(960, 'Braton Prime Critacron', 8, newCard); lines[2].text = lines[2].text.replace('% Electricity', '% 4J Electricity');
    const c = SR.rivens(lines, tables).cards[0];
    return c.ok && c.read.stats[1].label === 'Electricity' && c.read.stats[1].conf === 1;
  });

  // What a text recognition (not Windows' own) gave for the middle of three real pictures of cycling (2026-12-26), twice
  // enlarged: before the cycle, after it, and with the old card picked. The locked stat's lock is read as a 6, 8 or 0.
  const cycling = [[['18 ', 1373, 204, 97, 47], ['Opticor Vexi-fragatis', 939, 625, 512, 62], ['+128.4% Critical Damage', 937, 689, 514, 47], [' +109% \u7c73Blast', 1028, 737, 342, 44], ['+111.2%  Electricity', 976, 782, 436, 51], ['+88.7% Weapon Recoil', 962, 837, 465, 39], ['MR 11', 966, 911, 117, 35], ['046', 1319, 907, 98, 41], ['CYCLE FOR', 982, 1150, 232, 35], ['3,500', 1277, 1148, 123, 39]],
    [['18V', 1372, 205, 96, 47], ['18', 623, 287, 42, 28], ['Opticor Fraga-', 1018, 567, 349, 60], ['Opticor Vexi-fragatis', 271, 622, 405, 43], ['ampiada', 1084, 629, 218, 59], ['+128.4%CriticalDamage', 267, 668, 411, 39], ['+57.7% Ammo Maximum', 941, 694, 508, 37], ['8 +109% \u7c73Blast', 338, 706, 274, 37], ['+111.2% Electricity', 296, 742, 350, 42], ['6 +109% \u7c73Blast', 1028, 738, 341, 43], ['+88.7%WeaponRecoil', 285, 786, 372, 35], ['x1.48 Damage to Infested', 931, 791, 525, 36], ['-109.1% Critical Damage', 947, 831, 502, 50], ['MR 11', 289, 843, 98, 34], ['47', 574, 844, 77, 32], ['MR 11', 965, 909, 119, 38], ['47', 1319, 906, 96, 43], ['CONFIRM', 1090, 1150, 197, 36]],
    [['18 V', 1374, 205, 96, 46], ['OpticorFraga-', 1776, 571, 279, 49], ['Opticor Vexi-fragatis', 940, 627, 512, 59], ['ampiada', 1831, 623, 172, 45], ['+57.7%AmmoMaximum', 1713, 672, 408, 31], ['+128.4% Critical Damage', 937, 689, 514, 47], ['0 +109% \u7c73Blast', 1781, 707, 274, 36], [' +109% \u7c73Blast', 1028, 737, 342, 44], ['xl.48 Damageto Infested', 1704, 747, 424, 35], ['+111.2%  Electricity', 976, 782, 436, 51], ['-109.1%CriticalDamage', 1721, 784, 398, 37], ['+88.7% Weapon Recoil', 962, 837, 465, 39], ['MR 11', 1731, 844, 96, 32], ['047', 2015, 844, 78, 32], ['MR 11', 966, 911, 117, 35], ['47', 1319, 906, 96, 43], ['CONFIRM', 1090, 1150, 197, 36]]].map(q => q.map(l => ({ text: l[0], x: l[1], y: l[2], w: l[3], h: l[4] })));
  T('Riven check: the cycling screen as it is in the game: a locked stat, a name over two lines or without its space, "x1.48 Damage to Infested", and the old rolls always left of the new', () => {
    const t = { types: D.types, weapons: D.weapons.concat([{ name: 'Opticor', type: rifle }]) }, all = cycling.map(q => SR.rivens(q, t).cards.filter(c => c.ok));
    const says = c => c.read.weapon + ' ' + c.read.word.toLowerCase() + ' ' + c.read.stats.map(s => s.number + (s.curse ? 'c' : '')).join(' ');
    const was = 'Opticor vexi-fragatis 128.4 109 111.2 88.7c', now = 'Opticor fraga-ampiada 57.7 109 1.48 -109.1c';
    return all[0].map(says).join() === was && all[1].map(says).join() === was + ',' + now && all[2].map(says).join() === was + ',' + now
      && all.every(q => q.every(c => c.read.nameOk === true && c.read.rank === 8 && c.read.stats[1].locked));
  });

  T('Riven check: an ordinary mod with two of the same stats is not a Riven, and neither is a screen without a card', () => {
    const mod = SR.rivens([mid(960, 600, 'Malignant Force'), mid(960, 640, '+60% Toxin'), mid(960, 672, '+60% Status Chance')], tables).cards;
    return !mod.some(x => x.ok) && SR.rivens([mid(960, 600, 'ARSENAL'), mid(960, 640, 'Rank 30')], tables).cards.length === 0 && SR.rivens([], tables).cards.length === 0;
  });

  T('Riven check: a minus OCR lost on the last line is put back when the value fits only as a curse, and said', () => {
    const lines = madeCard(960, 'Braton Prime Saticron', 8, oldCard); lines[3].text = lines[3].text.replace('-', '');
    const r = SR.rivens(lines, tables).cards[0].read;
    return r.stats[2].curse && r.stats[2].number < 0 && r.rank === 8 && /the minus before "Zoom"/.test(r.flags.join());
  });

  T('Riven check: a reading against the inventory\'s own rolls: the same Riven, a number misread, and one the copy does not have; shown fully ranked it is still the same', () => {
    const R = window.PantheonRiven, of = () => D.types[rifle];
    const mine = { id: 'a1', weapon: 'Braton Prime', itemType: '/x/' + rifle, rank: 0, buffs: [{ tag: 'WeaponCritChanceMod', u: 0.75 }, { tag: 'WeaponFireIterationsMod', u: 0.2 }], curses: [{ tag: 'WeaponZoomFovMod', u: 0.5 }] };
    const other = Object.assign({}, mine, { id: 'b2', buffs: [{ tag: 'WeaponCritChanceMod', u: 0.1 }, { tag: 'WeaponFireIterationsMod', u: 0.9 }] });
    const read = SR.rivens(madeCard(960, 'Braton Prime Saticron', 8, oldCard), tables).cards[0].read;
    const a = R.compareRead(read, [other, mine], of);
    const wrong = JSON.parse(JSON.stringify(read)); wrong.stats[1].number += 3;
    const b = R.compareRead(wrong, [mine], of), c = R.compareRead(read, [Object.assign({}, mine, { weapon: 'Soma' })], of), d = R.compareRead(SR.rivens(madeCard(960, 'Braton Prime Critacron', 8, newCard), tables).cards[0].read, [mine], of);
    return a.found && a.same && a.id === 'a1' && a.rank === 8 && b.found && !b.same && b.stats.map(s => s.same).join() === 'true,false,true' && b.stats[1].real === read.stats[1].number && !c.found && !d.found;
  });

  T('Riven check: the tables kept for it hold the stats and the weapons, never the relics', () => {
    const ups = JSON.stringify({ ExportUpgrades: [{ uniqueName: '/L/Randomized/LotusRifleRandomModRare', upgradeEntries: [{ tag: 'A', prefixTag: 'p', suffixTag: 's', upgradeValues: [{ value: 1, locTag: '|val|% Zoom' }] }] }] });
    const wps = JSON.stringify({ ExportWeapons: [{ uniqueName: '/L/Gun', name: 'Made Gun', productCategory: 'LongGuns' }] });
    const a = SR.prepareRivens(ups, wps, []), b = SR.prepare('{}', ups, wps, []);
    return Object.keys(a).sort().join() === 'types,weapons' && a.types.LotusRifleRandomModRare.length === 1 && a.weapons[0].name === 'Made Gun' && JSON.stringify(b.types) === JSON.stringify(a.types) && JSON.stringify(b.weapons) === JSON.stringify(a.weapons);
  });
})(window.PantheonTest);
