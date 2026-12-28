// Tests for the mission's enemies and their drops (app/js/engine/enemies.js), over made-up wiki records and drop tables.
'use strict';

(function (T) {
  const P = window.PantheonEnemies;
  const wikiEnemies = {
    'Test Arcus': { General: { Name: 'Test Arcus', InternalName: '/Lotus/Types/Enemies/Test/Dax/TestDaxArcher/AnarchTestDaxArcherAgent' } },
    'Test Gladius': { General: { Name: 'Test Gladius', InternalName: '/Lotus/Types/Enemies/Test/Dax/TestDaxSwordsman/AnarchTestDaxSwordsmanAgent' } },
    'Test Lancer': { General: { Name: 'Test Lancer', InternalName: '/Lotus/Types/Enemies/Grineer/TestRifleLancer' } },
    'Test Turret': { General: { Name: 'Test Turret', InternalName: '/Lotus/Types/Enemies/Grineer/GrineerAutoTurretAgent' } },
    'Test Elite Lancer': { General: { Name: 'Test Elite Lancer', InternalName: '/Lotus/Types/Enemies/Grineer/TestEliteLancerAgent' } },
    'Arid Test Elite Lancer': { General: { Name: 'Arid Test Elite Lancer', InternalName: '/Lotus/Types/Enemies/Grineer/Desert/TestEliteLancerAgent' } },
    'Test Elite Frontier Lancer': { General: { Name: 'Test Elite Frontier Lancer', InternalName: '/Lotus/Types/Enemies/Grineer/Forest/TestEliteLancerAgent' } },
    'No Type': { General: { Name: 'No Type' } }
  };
  const drops = {
    modLocations: [
      { modName: 'Rare Mod', enemies: [{ enemyName: 'Test Arcus', enemyModDropChance: '0.10', chance: 10 }, { enemyName: 'Test Arcus Elite', enemyModDropChance: '0.10', chance: 20 }] },
      { modName: 'Common Mod', enemies: [{ enemyName: 'Test Lancer', enemyModDropChance: '5', chance: 50 }] },
      { modName: 'Twin Mod', enemies: [{ enemyName: 'Grey Testolyst', enemyModDropChance: '1', chance: 10 }, { enemyName: 'Pale Testolyst', enemyModDropChance: '1', chance: 10 }] },
      { modName: 'Odd Mod', enemies: [{ enemyName: 'Grey Otherlyst', enemyModDropChance: '1', chance: 10 }, { enemyName: 'Pale Otherlyst', enemyModDropChance: '2', chance: 10 }] }],
    resourceByAvatar: [{ source: 'Test Boss (Level 0 - 100)', items: [{ item: 'Boss Essence', chance: 100 }] }, { source: 'Test Boss', items: [{ item: 'Boss Essence', chance: 100 }] },
      { source: 'Drowner Testato', items: [{ item: 'Drowner Thing', chance: 5 }] }, { source: 'Hokra-Ruuv', items: [{ item: 'Steel Essence', chance: 100 }] }]
  };
  const id = P.matcher(wikiEnemies, drops);
  T('enemies (2026-12-12): a log type matches the wiki\'s own type, or the same family under another leading word', () => {
    const a = id('TestRifleLancer'), b = id('HMTestDaxArcher');
    return a.name === 'Test Lancer' && a.how === 'type' && b.name === 'Test Arcus' && b.how === 'family' && b.variant === 'HM';
  });
  T('enemies (2026-12-12): an extra last word takes the drop tables\' name with it, or else the base with a note', () => {
    const a = id('HMTestDaxArcherElite'), b = id('HMTestDaxSwordsmanFemale');
    return a.name === 'Test Arcus Elite' && a.how === 'base' && b.name === 'Test Gladius' && b.variant === 'HM, Female';
  });
  T('enemies (2026-12-12): the last word alone matches only when every name it fits drops the same things; a boss is found by name', () =>
    id('XyzTestolyst').name === 'Grey Testolyst or Pale Testolyst' && id('XyzTestolyst').how === 'word' && id('XyzOtherlyst').how === 'words' &&
    id('name:Test Boss').name === 'Test Boss' && id('name:Test Boss').drops.length === 1);
  T('enemies (2026-12-12): a Tsc type is a Fornax Drowner, with or without drops listed; a Hokra brother by his letter; the Vulchie by its alias', () =>
    id('TscTestato').name === 'Drowner Testato' && id('TscTestato').how === 'drowner' && id('TscTestato').drops.length === 1 &&
    id('TscOtherato').name === 'Drowner Otherato' && id('TscOtherato').drops.length === 0 && id('TscOtherlyst').how === 'drowner' &&
    id('TscEsoptrolystD').name === 'Hokra-Ruuv' && id('TscEsoptrolystD').drops[0].item === 'Steel Essence' && id('TscEsoptrolystA').name === 'Hokra-Zef' && id('TscVulchie').name === 'Fornax Vulchie');
  T('enemies (2026-12-12): a type named nowhere gets a name from its own words, its leading words as where it is from; summons and mounts are no enemies', () =>
    id('HMTauDaxHammerLeap').name === 'Dax Hammer Leap' && id('HMTauDaxHammerLeap').how === 'words' && id('HMTauDaxHammerLeap').variant === 'High Moon' && id('Nothing').name === 'Nothing' &&
    P.NOT_ENEMY.test('BryskoHound') && P.NOT_ENEMY.test('DaxHorse') && !P.NOT_ENEMY.test('TscSoldato'));
  T('enemies (2026-12-12): tileset versions of one type show its plain name; a type with "Agent" inside is read without it; the Grineer turrets and cameras by name; a Kuva Lich', () =>
    id('TestEliteLancer').name === 'Test Elite Lancer' && id('GrineerAutoTurretAgentRocket').name === 'Grineer Rocket Turret' && id('GrineerAutoTurret').how === 'alias' &&
    id('GfsSecurityCameraAgentWallMounted').name === 'Security Camera' && id('KuvaLichFemaleA').name === 'Kuva Lich' && id('KuvaLichFemaleA').drops.length === 0 &&
    P.plainName(['Pale Test', 'Grey Test']).length === 2);
  T('enemies (2026-12-12): the player\'s pets, a converted Lich and the objectives are no enemies; the Grineer\'s own beasts are', () =>
    ['CatbrowPet', 'VoidCloneCatbrowPet', 'KhoraKavat', 'DefenseAgentMoving', 'SurvivalKuvaExtractor', 'AllyNemesis', 'StrainMaggot', 'PodMinion'].every(k => P.NOT_ENEMY.test(k)) &&
    !['CombatCatbrow', 'FortressCombatKubrow', 'CatMaster', 'FortressBeastMaster'].some(k => P.NOT_ENEMY.test(k)));
  T('enemies (2026-12-12): a Defense\'s own name comes first, with its drops by that name, Eximus and levels', () => {
    const r = P.expectDrops([{ kind: 'OddLancerType', count: 4 }], id, { OddLancerType: { name: 'Test Lancer', eximus: 1, levelMin: 131, levelMax: 133 } }, id.byName);
    const e = r.enemies[0];
    return e.name === 'Test Lancer' && e.how === 'game' && e.drops.length === 1 && e.eximus === 1 && e.levelMin === 131 && e.levelMax === 133;
  });
  T('enemies (2026-12-12): drops for the mission, rarest first, with how many to expect and the chance of at least one; companions and mounts apart', () => {
    const r = P.expectDrops([{ kind: 'HMTestDaxArcher', count: 1000 }, { kind: 'TestRifleLancer', count: 10 }, { kind: 'DaxHorse', count: 5 }, { kind: 'Unknown', count: 3 }, { kind: 'name:Test Boss', count: 1 }], id);
    const rare = r.items[0], common = r.items.find(i => i.item === 'Common Mod');
    return r.items.map(i => i.item).join() === 'Rare Mod,Common Mod,Boss Essence' && Math.abs(rare.chance - 0.01) < 1e-9 && Math.abs(rare.expected - 0.1) < 1e-9 &&
      Math.abs(rare.atLeastOne - (1 - Math.pow(0.9999, 1000))) < 1e-9 && Math.abs(common.expected - 0.25) < 1e-9 &&
      r.others.length === 1 && r.others[0].kind === 'DaxHorse' && r.enemies.length === 4 && r.enemies.find(e => e.kind === 'Unknown').how === 'words' && r.enemies.find(e => e.kind === 'Unknown').drops.length === 0;
  });
  // (Index plan step 8) Mímir's enemy page and Lachesis read one list: the matcher's drop tables, by the enemy's name.
  T('Enemy drops: an enemy page\'s list is the drop tables\' by name, most likely first, the same Lachesis counts from', () => {
    const arcus = P.dropsFor(id, 'Test Arcus'), boss = P.dropsFor(id, 'Test Boss'), none = P.dropsFor(id, 'Nobody'), noMatch = P.dropsFor(null, 'Test Arcus');
    const lachesis = P.expectDrops([{ kind: 'AnarchTestDaxArcherAgent', count: 1 }], id).items.map(i => i.item + '@' + i.chance).join();
    return arcus.map(d => d.item + '@' + d.chance + '/' + d.table).join() === 'Rare Mod@0.01/mod' && boss.map(d => d.item).join() === 'Boss Essence' && none.length === 0 && noMatch.length === 0 &&
      lachesis === arcus.map(d => d.item + '@' + d.chance).join();
  });
  // (2026-12-27) From the drop index, which holds DE's own tables: a boss's sigil and an enemy's relic are on its page too.
  T('Enemy drops: read from the drop index, an enemy also gives what only Digital Extremes\' tables list, and no other kind of source counts', () => {
    const index = window.PantheonDrops.buildDropIndex({}, { sections: { modByAvatar: [{ title: 'Test Arcus', chance: 10, rows: [[null, null, 'Rare Mod', 10]] }],
      sigilByAvatar: [{ title: 'Test Boss (Level 0 - 100)', chance: 50, rows: [[null, null, 'Test Sigil', 20]] }], relicByAvatar: [{ title: 'Test Arcus', chance: 20, rows: [[null, null, 'Lith Z1 Relic', 10]] }],
      transientRewards: [{ title: 'Test Arcus', rows: [[null, null, 'Not From It', 50]] }] } });
    const by = P.matcher(wikiEnemies, index), say = n => P.dropsFor(by, n).map(d => d.item + '@' + Math.round(d.chance * 100) / 100).join();
    return say('Test Arcus') === 'Lith Z1 Relic@2,Rare Mod@1' && say('Test Boss') === 'Test Sigil@10' && by('TestRifleLancer').name === 'Test Lancer';
  });
})(window.PantheonTest);
