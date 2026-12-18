// Tests for goals with no known recipe or shop (the owner, 2026-12-18: "Offer marked, fill later"), over made-up
// recipes, a made-up shop list and a made-up account: the Lex has no recipe in DE's export and no shop sells it.
// Uses Ganesha's own helpers (app/js/ganesha.js) and the goal engine (app/js/engine/goals.js).
'use strict';

(function (T) {
  const G = window.PantheonGoals;
  const LEX = '/Lotus/Weapons/Tenno/Pistol/HeavyPistol', AKLEX = '/Lotus/Weapons/Tenno/Akimbo/AkLexPistols';
  const recipes = [
    { uniqueName: '/Lotus/Types/Recipes/Weapons/AklexBlueprint', resultType: AKLEX, buildPrice: 15000, buildTime: 43200, consumeOnUse: true, num: 1,
      ingredients: [{ ItemType: LEX, ItemCount: 2 }, { ItemType: '/Lotus/Types/Items/MiscItems/Ferrite', ItemCount: 100 }] }
  ];
  const vendors = G.vendorIndex({ shops: { MadeUpTag: { name: 'Made Up Shop' } }, wares: [{ s: 'MadeUpTag', n: 'Made Up Glyph', ids: ['/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph'], c: 10, u: 'standing' }] });
  const account = owned => ({ summary: { credits: 1000, mr: 10 }, resources: [], blueprints: [], arsenal: owned ? [{ type: LEX }] : [] });
  // Ganesha's state, as the page holds it, for the length of one test; put back after.
  // (No wiki lines here: the Lex stays a goal with no known way. bh2-wiki-lines.tests.js reads them.)
  const withGanesha = fn => {
    const was = [ganeshaIndex, ganeshaVendors, ganeshaAcqFile, ganeshaAcqFor];
    try { ganeshaIndex = G.recipeIndex(recipes); ganeshaVendors = vendors; ganeshaAcqFile = { data: {} }; ganeshaAcqFor = null; return fn(); }
    finally { [ganeshaIndex, ganeshaVendors, ganeshaAcqFile, ganeshaAcqFor] = was; }
  };

  T('No known way: the Lex is offered as gear and marked, while a thing with a recipe or a shop is not; nothing is decided before the shops are read', () => withGanesha(() => {
    const before = (() => { const v = ganeshaVendors; ganeshaVendors = null; try { return ganeshaNoWay(LEX); } finally { ganeshaVendors = v; } })();
    return GANESHA_GEAR.test('Secondary') && !GANESHA_GEAR.test('Customs') && !GANESHA_GEAR.test('Resource') && GANESHA_NO_WAY === 'No known recipe or shop yet' &&
      ganeshaNoWay(LEX) && !ganeshaNoWay(AKLEX) && !ganeshaNoWay('/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph') && before === false;
  }));

  T('No known way: a Lex goal invents no cost (no credits, builds or time), is marked, adds nothing to the sums, and is done once the Lex is owned', () => withGanesha(() => {
    const goals = [{ id: 'g1', item: LEX, count: 1 }];
    const plan = G.plan(goals, ganeshaIndex, account(false), {}), g = plan.goals[0], known = ganeshaKnownMissing(plan);
    const have = G.plan(goals, ganeshaIndex, account(true), {}).goals[0];
    return g.credits === 0 && g.crafts === 0 && g.seconds === 0 && !g.tree.recipe && plan.credits.needed === 0 &&
      ganeshaUnknownGoal(g) && ganeshaHeadline(g).indexOf('No known recipe or shop yet') === 0 && !/credit|to build/.test(ganeshaHeadline(g)) &&
      known.unknown === 1 && known.missing.length === 0 && ganeshaUnknownNote(1) === '1 goal with no known cost' && ganeshaUnknownNote(2) === '2 goals with no known cost' && ganeshaUnknownNote(0) === '' &&
      have.done && !ganeshaUnknownGoal(have);
  }));

  T('No known way: beside a goal that needs the same thing (Aklex takes two Lex), only the unknown goal\'s own share leaves the sums', () => withGanesha(() => {
    const plan = G.plan([{ id: 'g1', item: AKLEX, count: 1 }, { id: 'g2', item: LEX, count: 1 }], ganeshaIndex, account(false), {});
    const known = ganeshaKnownMissing(plan), lex = known.missing.find(m => m.id === LEX);
    return !ganeshaUnknownGoal(plan.goals[0]) && ganeshaUnknownGoal(plan.goals[1]) && known.unknown === 1 && lex && lex.count === 2 && lex.goals === 1 &&
      plan.credits.needed === 15000 && plan.goals[1].credits === 0;
  }));
})(window.PantheonTest);
