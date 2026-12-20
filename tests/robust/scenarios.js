// Made-up accounts and game data for the page robustness suite (resilience standard, section 4). Every name and id
// here is invented (the /Lotus/ paths are shaped like the game's so the pages treat them as game ids); nothing comes
// from a player. One scenario is chosen by the page's ?scenario= and answered by stub.js.
'use strict';

(function (global) {
  const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
  const L = '/Lotus/MadeUp/';
  // A small game: two frames (one Prime), a rifle, a melee, mods, an arcane, resources, a recipe, a node, a relic.
  const exportFiles = () => ({
    ExportWarframes: { ExportWarframes: [
      { uniqueName: L + 'Powersuits/Alpha/Alpha', name: 'Madeup Alpha', health: 100, shield: 100, armor: 100, power: 150, productCategory: 'Suits', masteryReq: 0, abilities: [{ abilityUniqueName: L + 'Abilities/AlphaOne', abilityName: 'Alpha One', description: 'Made up.' }] },
      { uniqueName: L + 'Powersuits/Alpha/AlphaPrime', name: 'Madeup Alpha Prime', health: 120, shield: 120, armor: 150, power: 175, productCategory: 'Suits', masteryReq: 0 }] },
    ExportWeapons: { ExportWeapons: [
      { uniqueName: L + 'Weapons/Rifle/Rifle', name: 'Madeup Rifle', productCategory: 'LongGuns', slot: 1, totalDamage: 30, damagePerShot: [10, 10, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 8, magazineSize: 30, reloadTime: 2, masteryReq: 2 },
      { uniqueName: L + 'Weapons/Melee/Blade', name: 'Madeup Blade', productCategory: 'Melee', slot: 5, totalDamage: 60, damagePerShot: [0, 0, 60, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], criticalChance: 0.1, criticalMultiplier: 1.5, procChance: 0.3, fireRate: 1, masteryReq: 0 }] },
    ExportUpgrades: { ExportUpgrades: [
      { uniqueName: L + 'Mods/Rifle/Damage', name: 'Madeup Damage', polarity: 'AP_ATTACK', rarity: 'COMMON', baseDrain: 4, fusionLimit: 10, compatName: 'Rifle', type: 'PRIMARY', levelStats: [{ stats: ['+15% Damage'] }] },
      { uniqueName: L + 'Mods/Warframe/Vitality', name: 'Madeup Vitality', polarity: 'AP_DEFENSE', rarity: 'UNCOMMON', baseDrain: 2, fusionLimit: 10, compatName: 'Warframe', type: 'WARFRAME' },
      { uniqueName: L + 'Arcanes/Energize', name: 'Madeup Energize', rarity: 'LEGENDARY', fusionLimit: 5, type: 'ARCANE' }] },
    ExportResources: { ExportResources: [
      { uniqueName: L + 'Resources/Ferrite', name: 'Madeup Ferrite' }, { uniqueName: L + 'Resources/Plastid', name: 'Madeup Plastid' }] },
    ExportRecipes: { ExportRecipes: [
      { uniqueName: L + 'Recipes/AlphaBlueprint', resultType: L + 'Powersuits/Alpha/Alpha', buildPrice: 25000, buildTime: 259200, ingredients: [{ ItemType: L + 'Resources/Ferrite', ItemCount: 100 }] }] },
    ExportRegions: { ExportRegions: [
      { uniqueName: 'SolNode901', name: 'Madeup (Earth)', systemName: 'Earth', missionIndex: 1, factionIndex: 0, minEnemyLevel: 1, maxEnemyLevel: 5 }] },
    ExportRelicArcane: { ExportRelicArcane: [
      { uniqueName: L + 'Relics/LithA1', name: 'Lith A1 Intact', relicRewards: [{ rewardName: L + 'Resources/Ferrite', rarity: 'COMMON', tier: 0, itemCount: 1 }] }] }
  });
  const inventoryOf = (n, unknown) => {
    const inv = { PlayerLevel: 5, RegularCredits: 123456, PremiumCredits: 75, Suits: [], LongGuns: [], Melee: [], Upgrades: [], RawUpgrades: [], MiscItems: [], XPInfo: [], Recipes: [], Affiliations: [], Missions: [], QuestKeys: [] };
    const ids = { s: [L + 'Powersuits/Alpha/Alpha', L + 'Powersuits/Alpha/AlphaPrime'], g: [L + 'Weapons/Rifle/Rifle'], m: [L + 'Weapons/Melee/Blade'] };
    for (let i = 0; i < n; i++) {
      const u = unknown ? '/Lotus/MadeUp/NewInUpdate/Thing' + i : null;
      inv.Suits.push({ ItemType: u || ids.s[i % 2], XP: 900000, ItemId: { $oid: 'a' + i }, Polarized: i % 3, Configs: [{}] });
      inv.LongGuns.push({ ItemType: u || ids.g[0], XP: 450000, ItemId: { $oid: 'b' + i } });
      inv.Melee.push({ ItemType: u || ids.m[0], XP: 10, ItemId: { $oid: 'c' + i } });
      inv.RawUpgrades.push({ ItemType: u || L + 'Mods/Rifle/Damage', ItemCount: 1 + i });
      inv.MiscItems.push({ ItemType: u || (i % 2 ? L + 'Resources/Ferrite' : L + 'Resources/Plastid'), ItemCount: 1000 + i });
      inv.XPInfo.push({ ItemType: u || ids.s[i % 2], XP: 900000 });
    }
    inv.Affiliations.push({ Tag: 'CetusSyndicate', Standing: 12000, Title: 2 }, { Tag: unknown ? 'MadeUpNewSyndicate' : 'SolarisSyndicate', Standing: -50, Title: -1 });
    return inv;
  };
  // Wrong types, missing fields, nulls, NaN-like strings, and lists that are not lists: what a half-written or
  // changed file can hold. Pages must show what they can and say what they could not.
  const corrupted = () => ({
    PlayerLevel: 'thirty', RegularCredits: 'NaN', PremiumCredits: null, Suits: 'not a list',
    LongGuns: [null, {}, { ItemType: 42 }, { ItemType: L + 'Weapons/Rifle/Rifle', XP: 'lots' }], Melee: [{ ItemType: L + 'Weapons/Melee/Blade', XP: -5 }],
    Upgrades: [{ ItemType: L + 'Mods/Rifle/Damage', UpgradeFingerprint: '{"lvl": broken' }], RawUpgrades: { ItemType: 'x' }, MiscItems: [{ ItemType: L + 'Resources/Ferrite', ItemCount: Infinity }, { ItemCount: 3 }],
    XPInfo: [{ XP: 5 }, null], Affiliations: [{ Tag: null, Standing: 'x' }], Missions: [{}], QuestKeys: 7, Recipes: [{ ItemType: L + 'Recipes/AlphaBlueprint', ItemCount: -1 }]
  });
  const brokenExport = () => { const f = exportFiles(); f.ExportWeapons = { ExportWeapons: [{ uniqueName: L + 'Weapons/Rifle/Rifle' }, null, { name: 'No id' }] }; f.ExportUpgrades = { ExportUpgrades: 'oops' }; f.ExportRegions = null; return f; };

  const account = inv => ({ inventory: inv, accounts: { current: 'madeup1', accounts: [{ key: 'madeup1', name: 'Made-up account', importedAt: NOW - 3600000, source: 'aleca', items: 0 }] } });
  global.PantheonRobustScenarios = {
    NOW,
    // No game data, no account: a fresh install before its first download.
    empty: { game: null, account: null },
    // Game data but no account.
    noAccount: { game: exportFiles(), account: null },
    // A small, plain account.
    partial: { game: exportFiles(), account: account({ PlayerLevel: 1, Suits: [{ ItemType: L + 'Powersuits/Alpha/Alpha', XP: 0 }] }) },
    // Wrong types everywhere, in the account and in the game data.
    corrupted: { game: brokenExport(), account: account(corrupted()) },
    // A very large account (5,000 of each list).
    large: { game: exportFiles(), account: account(inventoryOf(5000, false)) },
    // Items, a syndicate and a node from a game update Pantheon does not know yet.
    unknown: { game: exportFiles(), account: account(inventoryOf(20, true)) },
    // (2026-12-19) The helper answers only what the app needs to start (status, settings, the game data and the account,
    // the partial one); every other /api/ route answers 503. Each page and sub-tab is then kept open 20 s (virtual time)
    // and a route asked more than 3 times in that time is a finding: a page that asks again on every drawing.
    helperDown: { game: exportFiles(), account: account({ PlayerLevel: 1, Suits: [{ ItemType: L + 'Powersuits/Alpha/Alpha', XP: 0 }] }), down: true, dwellMs: 20000, maxAsks: 3 }
  };
})(window);
