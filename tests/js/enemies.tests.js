// Tests for enemy faction, names and corrections (workshop R129: Void Angels showed as "Enemy (Unknown)").
// Records copied from the wiki snapshot (app/data/wiki/enemies.json, Module:Enemies/data/unaffiliated).
'use strict';

(function (T) {
  const D = window.PantheonDrops, W = window.PantheonWeapon;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const angel = (name, health, armor) => ({ General: { Faction: 'Unknown', FactionDamageOverride: 'Zariman', Name: name, Type: 'Field Boss', Planets: ['Zariman Ten Zero'] },
    Stats: { Health: health, Shield: health > 2000 ? 100 : 0, Armor: armor, BaseLevel: 1, SpawnLevel: 50 } });
  const enemies = {
    'Void Angel': angel('Void Angel', 12000, 350),
    'Ethereal Void Angel': angel('Void Angel', 1500, 0),
    'Deep Archimedea Void Angel': angel('Deep Archimedea Void Angel', 12000, 350),
    'Heavy Gunner': { General: { Faction: 'Grineer', Name: 'Heavy Gunner' }, Stats: { Health: 300, BaseLevel: 8 } },
    'Odd Corpus': { General: { Faction: 'Corpus', FactionDamageOverride: 'Grineer', Name: 'Odd Corpus' }, Stats: { Health: 100, BaseLevel: 1 } },
    'Path Override': { General: { Faction: 'Corpus', FactionDamageOverride: '/Lotus/Types/Enemies/Corpus/Gamemodes/PurgatoryWarriorRanged', Name: 'Path Override' }, Stats: { Health: 100 } }
  };
  const corrections = { enemies: { 'Deep Archimedea Void Angel': { set: { 'Stats.Health': 25000 }, was: { 'Stats.Health': 12000 }, source: 'wiki Void Angel page, Update 40' } } };

  T('R129: a Void Angel shows faction Zariman (FactionDamageOverride), not Unknown', () => {
    const f = D.enemyFaction(enemies['Void Angel']);
    return f.display === 'Zariman' && f.damageClass === 'Zariman' && f.overridden;
  });
  T('R129: an override names the damage class; the shown faction stays the enemy\'s own', () => {
    const f = D.enemyFaction(enemies['Odd Corpus']);
    return f.display === 'Corpus' && f.damageClass === 'Grineer';
  });
  T('R129: an override that is a game path, not a class name, is ignored', () => D.enemyFaction(enemies['Path Override']).damageClass === 'Corpus');
  T('R129: two records named "Void Angel" are shown by their own keys; drop matching keeps the wiki name', () => {
    const rows = D.enemyRows(enemies);
    const eth = rows.find(r => r.wikiKey === 'Ethereal Void Angel'), va = rows.find(r => r.wikiKey === 'Void Angel'), hg = rows.find(r => r.wikiKey === 'Heavy Gunner');
    return eth.name === 'Ethereal Void Angel' && va.name === 'Void Angel' && eth.matchName === 'Void Angel' && hg.name === 'Heavy Gunner' && eth.category === 'Enemy (Zariman)';
  });
  T('R129: the sourced correction sets the Deep Archimedea Void Angel to 25,000 health and says so', () => {
    const fixed = D.applyEnemyCorrections(enemies, corrections);
    const c = fixed['Deep Archimedea Void Angel'];
    return c.Stats.Health === 25000 && c._corrections && /Update 40/.test(c._corrections.source) && enemies['Deep Archimedea Void Angel'].Stats.Health === 12000 && !fixed['Void Angel']._corrections;
  });
  T('R129: target maths use the Zariman class for weaknesses, the default curve for level scaling', () => {
    const t = W.scaleEnemy(enemies['Void Angel'], 1, false);
    const damage = { Types: { Void: { Positives: ['Zariman'] }, Impact: {} } };
    return t.faction === 'Zariman' && t.ownFaction === 'Unknown' && near(t.health, 12000) && W.typeMultiplier(damage, 'Void', t.faction) === 1.5;
  });
  T('R129: an enemy with an override still scales with its own faction', () => {
    const a = W.scaleEnemy(enemies['Odd Corpus'], 90, false), b = W.scaleEnemy({ General: { Faction: 'Corpus' }, Stats: { Health: 100, BaseLevel: 1 } }, 90, false);
    return a.faction === 'Grineer' && near(a.health, b.health);
  });
})(window.PantheonTest);
