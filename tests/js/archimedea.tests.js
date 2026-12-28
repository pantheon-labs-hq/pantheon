// Tests for the Archimedea engine (app/js/engine/archimedea.js), with made-up weeks.
'use strict';

(function (T) {
  const A = window.PantheonArchimedea;
  const lv = (d, r) => ({ deviation: d, risks: r });
  const world = { archimedea: [
    { kind: 'CT_LAB', from: 1000, to: 2000, variables: ['DecayingFlesh', 'Gearless', 'MadeUpModifier', 'Knifestep'], missions: [
      { faction: 'FC_MITW', type: 'MT_DEFENSE', normal: lv('LostInTranslation', ['AntiMaterialWeapons']), elite: lv('LostInTranslation', ['AntiMaterialWeapons', 'Voidburst']) },
      { faction: 'FC_MITW', type: 'MT_EXTERMINATION', normal: lv('FortifiedFoes', ['Quicksand']), elite: lv('FortifiedFoes', ['Quicksand', 'Deflectors']) },
      { faction: 'FC_MITW', type: 'MT_MADE_UP', normal: lv('MadeUpDeviation', ['Reinforcements']), elite: lv('MadeUpDeviation', ['Reinforcements', 'VoidAberration']) }] },
    { kind: 'CT_HEX', from: 1000, to: 2000, variables: ['AnemicShields'], missions: [
      { faction: 'FC_TECHROT', type: 'MT_ENDLESS_CAPTURE', normal: lv('HighScalingLegacyte', ['FactionSwarm_Techrot']), elite: lv('HighScalingLegacyte', ['FactionSwarm_Techrot', 'VoidAberration']) }] }] };

  T('Archimedea: the game\'s names by code (FortifiedFoes is Sealed Armor, Deflectors is Fortified Foes); unknown codes in their own words, marked', () => {
    const v = A.view(world, 'CT_LAB', {});
    const m = v.missions;
    return v.title === 'Deep Archimedea' && v.known && v.elite === true && v.level === '375 - 400' && m.length === 3
      && m[0].mode.name === 'Mirror Defense' && m[0].deviation.name === 'Glyph Inflation' && m[0].risks.map(r => r.name).join() === 'Commanding Culverins,Postmortal Surges'
      && m[1].deviation.name === 'Sealed Armor' && m[1].risks[1].name === 'Fortified Foes' && m[1].risks[1].guessed === false
      && m[2].mode.name === 'Made Up' && m[2].mode.guessed === true && m[2].deviation.name === 'Made Up Deviation' && m[2].deviation.guessed === true
      && v.modifiers.map(x => x.name).join() === 'Permanent Injury,Gear Embargo,Made Up Modifier,Knifestep Syndrome' && v.modifiers[2].guessed === true;
  });
  T('Archimedea: points as the game counts them: 4, 4, 5 at elite (13), 3, 3, 4 at normal; +1 a mission for each modifier and loadout row; 37 with everything', () => {
    const e = A.view(world, 'CT_LAB', {}), n = A.view(world, 'CT_LAB', { elite: false }), some = A.view(world, 'CT_LAB', { mods: [0, 3], loadout: [1] });
    const all = A.view(world, 'CT_LAB', { mods: [0, 1, 2, 3], loadout: [0, 1, 2, 3] });
    return e.missions.map(m => m.points).join() === '4,4,5' && e.potential === 13 && n.potential === 10 && n.missions[0].risks.length === 1
      && some.potential === 13 + 9 && some.modifiers[0].on && !some.modifiers[1].on && some.loadout[1].on && all.potential === 37 && e.max === 37 && n.max === 37
      && e.ladder.filter(r => r.reached).map(r => r.points).join() === '5,10' && all.ladder.every(r => r.reached);
  });
  T('Archimedea: Temporal has its own names, levels and rewards; no week in the world view gives an empty screen, not an error', () => {
    const t = A.view(world, 'CT_HEX', { elite: false }), none = A.view(null, 'CT_LAB', {}), bad = A.view(world, 'CT_NOPE', {});
    return t.title === 'Temporal Archimedea' && t.level === '350 - 375' && t.missions[0].mode.name === 'Legacyte Harvest' && t.missions[0].risks[0].name === 'Techrot Speed Run'
      && t.ladder[2].name === 'Peely Pak' && t.ladder[7].name === 'Pix Chip x 9' && t.modifiers[0].name === 'Anemic Shields'
      && none.known === false && none.missions.length === 0 && none.potential === 0 && bad === null;
  });
  T('Archimedea: each mode names the game\'s glyph it shows (none for a mode not seen); item rewards carry their game ids, pools none', () => {
    const d = A.view(world, 'CT_LAB', {}), t = A.view(world, 'CT_HEX', {});
    const g = (k, c) => A.modeName(k, c).icon;
    return g('CT_LAB', 'MT_DEFENSE') === 'mask' && g('CT_LAB', 'MT_ALCHEMY') === 'alchemy' && g('CT_LAB', 'MT_ARTIFACT') === 'disruption' && g('CT_LAB', 'MT_SURVIVAL') === 'survival'
      && g('CT_HEX', 'MT_EXTERMINATION') === 'exterminate-hex' && g('CT_HEX', 'MT_ASSASSINATION') === null && A.modeName('CT_HEX', 'MT_ASSASSINATION').guessed === false
      && d.missions[2].mode.icon === null
      && d.ladder[2].id === '/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLanthornBundle' && d.ladder[7].id === '/Lotus/Types/Items/MiscItems/DistillPoints'
      && t.ladder[2].id === '/Lotus/Types/Items/MiscItems/1999FixedStickersPack' && t.ladder[4].id === '/Lotus/Types/Items/MiscItems/1999ConquestBucks'
      && d.ladder[0].id === null;
  });
  T('Archimedea: the logged setup of this week fills the loadout rows (Warframe, Primary = long guns, Secondary = pistols, Melee) and their Equipped Bonuses (in that order, unlike the suggestions); another week\'s or kind\'s is not used', () => {
    const wk = world.archimedea.find(x => x.kind === 'CT_LAB').missions.map(m => ({ type: 'Defense', faction: 'X', deviation: 'LabConquest_' + m.elite.deviation }));
    const rec = (at, missions, extra) => Object.assign({ at, kind: 'CT_LAB', buffs: ['WarframeHealth', 'WeaponStatusChance', 'WeaponDamage', 'MadeUpBonus'],
      suits: ['/Lotus/Powersuits/MadeUp/A', '/Lotus/Powersuits/MadeUp/B', '/Lotus/Powersuits/MadeUp/C'], pistols: ['/Lotus/Weapons/MadeUp/P'],
      longGuns: ['/Lotus/Weapons/MadeUp/L1', '/Lotus/Weapons/MadeUp/L2'], melee: ['/Lotus/Weapons/MadeUp/M'], missions }, extra || {});
    const old = rec(1000, wk.map(m => Object.assign({}, m, { deviation: 'SomeOtherWeek' })), { suits: ['/Lotus/Powersuits/MadeUp/Old'] });
    const hex = rec(3000, wk, { kind: 'CT_HEX', suits: ['/Lotus/Powersuits/MadeUp/Hex'] });
    const v = A.view(world, 'CT_LAB', { setups: [old, rec(2000, wk), hex] }), lo = v.loadout;
    const none = A.view(world, 'CT_LAB', { setups: [old, hex] });
    return v.setup.at === 2000 && lo[0].items.join() === '/Lotus/Powersuits/MadeUp/A,/Lotus/Powersuits/MadeUp/B,/Lotus/Powersuits/MadeUp/C'
      && lo[1].items.join() === '/Lotus/Weapons/MadeUp/L1,/Lotus/Weapons/MadeUp/L2' && lo[2].items.join() === '/Lotus/Weapons/MadeUp/P' && lo[3].items.join() === '/Lotus/Weapons/MadeUp/M'
      && lo[0].bonus.text === '+1000 Health' && lo[1].bonus.text === '+300% Status Chance' && lo[2].bonus.text === '+300% Damage' && lo[2].bonus.guessed === false && A.bonus('WarframeArmor').text === '+1000 Armor'
      && lo[3].bonus.guessed === true && lo[3].bonus.text === 'Made Up Bonus'
      && none.setup === null && none.loadout.every(r => r.items === null && r.bonus === null) && A.view(world, 'CT_LAB', {}).setup === null
      && v.potential === A.view(world, 'CT_LAB', {}).potential;
  });
  // (2026-12-23) The five codes the game's screen named for an Elite Deep Archimedea (matched by position), with the
  // wiki's descriptions; a code still not seen stays in its own words, marked.
  T('Archimedea (2026-12-23): StickyFingers, HostileSecurity, GrowingIncursion, PointBlank and EMPBlackHole by the game\'s names (Engorged Gruzzlings, Eroding Senses, Fissure Cascade, Myopic Munitions, Alluring Arcocanids), described; MadeUpRisk still marked', () => {
    const want = { StickyFingers: 'Engorged Gruzzlings', HostileSecurity: 'Eroding Senses', GrowingIncursion: 'Fissure Cascade', PointBlank: 'Myopic Munitions', EMPBlackHole: 'Alluring Arcocanids' };
    const named = Object.keys(want).every(c => { const x = A.condition(c); return x.name === want[c] && x.guessed === false && x.text.length > 20 && !/Not yet seen/.test(x.text); });
    const u = A.condition('MadeUpRisk');
    return named && /15m/.test(A.condition('PointBlank').text) && u.guessed === true && u.name === 'Made Up Risk' && /Not yet seen/.test(u.text);
  });
  T('Archimedea (2026-12-28): every mission, deviation, risk and modifier a week can draw has its English name and its words', () => {
    const bad = [];
    for (const kind of Object.keys(A.POOLS)) {
      const p = A.POOLS[kind];
      for (const t of Object.keys(p.types)) if (A.modeName(kind, t).guessed) bad.push(t);
      for (const c of [...Object.values(p.types).flatMap(t => t[1]), ...p.risks, ...Object.values(p.seasons)]) { const x = A.condition(c, kind); if (x.guessed || x.text.length < 15 || /[<>|]/.test(x.text)) bad.push(c); }
      if (p.normalOnly.some(c => !p.risks.includes(c))) bad.push('normalOnly');
    }
    const more = ['WarframeAbilityEfficiencyAndMaxEnergy', 'WarframeSprintSpeedAndParkourVelocity', 'WeaponMeleeHeavyAttack'].filter(c => A.bonus(c).guessed);
    if (bad.length || more.length) throw new Error([...bad, ...more].join());
    return /95%/.test(A.condition('FortifiedFoes', 'CT_HEX').text) && /90%/.test(A.condition('FortifiedFoes', 'CT_LAB').text) && A.modeName('CT_HEX', 'MT_SURVIVAL', 'FC_TECHROT').name === 'Hell-Scrub: Techrot'
      && A.modeName('CT_HEX', 'MT_SURVIVAL', 'FC_SCALDRA').name === 'Hell-Scrub: Scaldra';
  });
  T('Archimedea (2026-12-28): next week\'s odds: it starts on the next Monday; three missions a week; Assassination third only; the season\'s risk alone, Temporal only; four of 25 modifiers', () => {
    const DAY = 86400000, mon = Date.UTC(2026, 11, 28), hex = A.nextWeek('CT_HEX', mon), lab = A.nextWeek('CT_LAB', mon + 7 * DAY - 1);
    const sum = n => Math.round(n.missions.reduce((s, m) => s + m.came, 0) / n.weeks * 100) / 100;
    const season = i => { const n = A.nextWeek('CT_HEX', mon + i * 7 * DAY); return n.season + ':' + n.risks.season; };
    return hex.from === Date.UTC(2027, 0, 4) && lab.from === hex.from && A.nextWeek('CT_HEX', mon - 1).from === mon && sum(hex) === 3 && sum(lab) === 3
      && hex.missions.filter(m => m.last).map(m => m.name).join() === 'Assassination' && hex.missions[0].name === 'Defense' && hex.missions[0].percent === 83
      && [-1, 0, 1, 2, 3].map(season).join() === 'Summer:Excessive Explosives,Fall:Foggy Fall,Winter:Thick Ice,Spring:Jade Spirits,Summer:Excessive Explosives'
      && hex.risks.notNext.length === 3 && !hex.risks.notNext.some(x => x.name === 'Foggy Fall') && lab.risks.season === null && lab.risks.notNext.length === 0
      && hex.risks.normalOnly.length === 3 && !hex.risks.any.includes('Arcade Automata') && hex.modifiers.names.length === 25 && hex.modifiers.percent === 16
      && A.nextWeek('CT_NOPE', mon) === null && A.nextWeek('CT_LAB', NaN) === null;
  });
  T('Archimedea (2026-12-28): your past weeks: newest first, one a week though kept and in a session, without this week and the other Archimedea', () => {
    const W = 604800000, mon = Date.UTC(2026, 11, 28), s = (at, kind, suit) => ({ at, kind, buffs: ['WarframeRange', 'WeaponDamage', 'WeaponStatusChance', 'WeaponMeleeHeavyAttack'], suits: [suit], longGuns: ['/L'], pistols: ['/P'], melee: [] });
    const p = A.pastSetups([s(mon - 2 * W + 5, 'CT_LAB', '/Old'), s(mon - 1, 'CT_LAB', '/Kept'), s(mon - 9, 'CT_LAB', '/Twice'), s(mon + 5, 'CT_LAB', '/Now'), s(mon - 3, 'CT_HEX', '/Hex'), null, { kind: 'CT_LAB' }], 'CT_LAB', mon + W - 1);
    return p.map(w => w.rows[0].items[0]).join() === '/Kept,/Old' && p[0].from === mon - W && p[0].rows.map(r => r.row).join() === 'Warframe,Primary,Secondary,Melee'
      && p[0].rows[1].items[0] === '/L' && p[0].rows[1].bonus.text === '+300% Damage' && p[0].rows[3].items.length === 0 && /Heavy Attack/.test(p[0].rows[3].bonus.text) && A.pastSetups(null, 'CT_LAB', mon).length === 0;
  });
})(window.PantheonTest);
