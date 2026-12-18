// Tests for bug hunt 3's goal items (BH3-004, 012, 033, 056, 057, 063), over made-up recipes, made-up wiki lines and a
// made-up account. Uses the goal engine (app/js/engine/goals.js), Ganesha's own helpers (app/js/ganesha.js) and
// Omoikane's counsel (app/js/engine/omoikane.js).
'use strict';

(function (T) {
  const G = window.PantheonGoals;
  const LEX = '/Lotus/Weapons/Tenno/Pistol/HeavyPistol', AKLEX = '/Lotus/Weapons/Tenno/Akimbo/AkLexPistols', BP = '/Lotus/Types/Recipes/Weapons/AklexBlueprint';
  const CELL = '/Lotus/Types/Items/MiscItems/OrokinCell';
  const recipes = [{ uniqueName: BP, resultType: AKLEX, buildPrice: 15000, buildTime: 43200, consumeOnUse: true, num: 1,
    ingredients: [{ ItemType: LEX, ItemCount: 2 }, { ItemType: CELL, ItemCount: 1 }] }];
  const index = G.recipeIndex(recipes);
  const bought = id => (id === LEX ? { each: 50000, text: 'A built Lex can be purchased from the Market for 50,000 credits.' } : null);
  // Blueprint and cell held, credits enough for the two Lex and the build.
  const account = credits => ({ summary: { credits, mr: 10 }, resources: [{ type: CELL, count: 1 }], blueprints: [{ type: BP, count: 1 }], arsenal: [] });

  T('BH3-004: an Aklex whose two Lex are still to buy is not "ready to build": the path buys the Lex first, then builds', () => {
    const g = G.plan([{ id: 'g1', item: AKLEX, count: 1 }], index, account(200000), { bought }).goals[0];
    const steps = G.nextSteps(g.tree), path = G.path(g, {});
    const buy = path.steps.find(s => s.kind === 'buy'), build = path.steps.find(s => s.kind === 'build');
    return g.credits === 115000 && !g.ready && !g.tree.ready && steps.build.length === 0 && steps.buy.length === 1 && steps.buy[0].id === LEX &&
      buy && buy.count === 2 && buy.state === 'here' && build && !build.ready && build.state === 'later' && path.steps.indexOf(buy) < path.steps.indexOf(build);
  });

  // Ganesha's state and the page's catalogue, as the page holds them, for one test; put back after.
  const rows = [{ id: LEX, name: 'Lex', category: 'Secondary', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 0 } },
    { id: AKLEX, name: 'Aklex', category: 'Secondary', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 0 } }];
  const withPage = fn => {
    const keys = ['catalogue', 'catalogueById'], had = keys.map(k => [k, Object.prototype.hasOwnProperty.call(window, k), window[k]]);
    try { window.catalogue = rows; window.catalogueById = new Map(rows.map(r => [r.id, r])); return fn(); }
    finally { for (const [k, own, v] of had) { if (own) window[k] = v; else delete window[k]; } }
  };
  T('BH3-004 on Ganesha: the Aklex reads "Buy 2 × Lex built from the Market first", not "Ready to build"', () => withPage(() => {
    const g = G.plan([{ id: 'g1', item: AKLEX, count: 1 }], index, account(200000), { bought }).goals[0], h = ganeshaHeadline(g);
    return /Buy 2 × Lex built from the Market first/.test(h) && !/Ready to build/.test(h);
  }));

  T('BH3-004: a Lex goal on its own is still ready to buy when the credits are held', () => {
    const g = G.plan([{ id: 'g1', item: LEX, count: 1 }], index, account(60000), { bought }).goals[0];
    return g.ready && g.tree.market && g.tree.ready;
  });
})(window.PantheonTest);
