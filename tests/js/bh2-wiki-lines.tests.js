// Tests for reading the wiki's Acquisition lines into goals (the owner, 2026-12-18: "Read the wiki lines too"), over
// made-up recipes, made-up wiki lines in the file's shape and a made-up account: gear the Market sells built is a
// purchase in credits, any other line says how it is got (or that it can no longer be got), and parts that only
// come with other gear are not offered. Uses the goal engine (app/js/engine/goals.js), Ganesha's own helpers
// (app/js/ganesha.js) and Omoikane's counsel (app/js/engine/omoikane.js).
'use strict';

(function (T) {
  const G = window.PantheonGoals, O = window.PantheonOmoikane;
  const LEX = '/Lotus/Weapons/Tenno/Pistol/HeavyPistol', AKLEX = '/Lotus/Weapons/Tenno/Akimbo/AkLexPistols';
  const GIFT = '/Lotus/Weapons/Test/MadeUpGiftSword', OLD = '/Lotus/Weapons/Test/MadeUpFoundersPistol', NONE = '/Lotus/Weapons/Test/MadeUpMystery';
  const recipes = [
    { uniqueName: '/Lotus/Types/Recipes/Weapons/AklexBlueprint', resultType: AKLEX, buildPrice: 15000, buildTime: 43200, consumeOnUse: true, num: 1,
      ingredients: [{ ItemType: LEX, ItemCount: 2 }] }
  ];
  const wiki = { _licence: 'Made-up Wiki, CC BY-NC-SA 3.0: test lines.', data: {
    Lex: ['A built Lex can be purchased from the Market for 50,000 credits.'],
    'Made Up Gift Sword': ['The Made Up Gift Sword is a yearly anniversary gift.'],
    'Made Up Founders Pistol': ['It was only available to owners of the Grand Master Founders package.'],
    'Made Up Mk1': ['A built Mk1 can be bought in the Market for 15,000 credits.'],
    'Not In The Catalogue': ['It can be purchased from the Market for 1 credits.'] } };
  const rows = [
    { id: LEX, name: 'Lex', category: 'Secondary', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 0 } },
    { id: GIFT, name: 'Made Up Gift Sword', category: 'Melee', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 5 } },
    { id: OLD, name: 'Made Up Founders Pistol', category: 'Secondary', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 0 } },
    { id: NONE, name: 'Made Up Mystery', category: 'Primary', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 1 } },
    { id: '/Lotus/Weapons/Test/MadeUpTip', name: 'Made Up Tip', category: 'Secondary', file: 'ExportWeapons', list: 'ExportWeapons', entry: {} },
    { id: '/Lotus/Types/Sentinels/SentinelWeapons/MadeUpRifle', name: 'Made Up Sentinel Rifle', category: 'Companion weapon', file: 'ExportWeapons', list: 'ExportWeapons', entry: { slot: 1, sentinel: true } }
  ];
  const account = (credits, owned) => ({ summary: { credits, mr: 10 }, resources: [], blueprints: [], arsenal: owned ? [{ type: LEX }] : [] });
  const bought = id => { const a = G.acquisitionIndex(wiki, rows); return a.buy.get(id) || null; };
  // Ganesha's state, as the page holds it, for the length of one test; put back after.
  const withGanesha = fn => {
    const was = [ganeshaIndex, ganeshaVendors, ganeshaAcqFile, ganeshaAcqFor, window.catalogue];
    try { ganeshaIndex = G.recipeIndex(recipes); ganeshaVendors = G.vendorIndex({ shops: {}, wares: [] }); ganeshaAcqFile = wiki; ganeshaAcqFor = null; window.catalogue = rows; return fn(); }
    finally { [ganeshaIndex, ganeshaVendors, ganeshaAcqFile, ganeshaAcqFor, window.catalogue] = was; }
  };

  T('Wiki lines: "purchased/bought from/in the Market for N credits" is a Market buy, any other line says how (Founders: gone), and names the gear list lacks are skipped', () => {
    const a = G.acquisitionIndex(wiki, rows.concat([{ id: '/Lotus/Weapons/Test/MadeUpMk1', name: 'Made Up Mk1' }]));
    const lex = a.buy.get(LEX), mk1 = a.buy.get('/Lotus/Weapons/Test/MadeUpMk1');
    return lex && lex.each === 50000 && /Market for 50,000 credits/.test(lex.text) && mk1 && mk1.each === 15000 &&
      a.how.get(GIFT) && !a.how.get(GIFT).gone && a.how.get(OLD) && a.how.get(OLD).gone && !a.buy.has(GIFT) && !a.how.has(LEX) &&
      a.buy.size === 2 && a.how.size === 2 && a.licence === wiki._licence && G.acquisitionIndex(null, rows).buy.size === 0;
  });

  T('Wiki lines: a Lex goal is a Market buy of 50,000 credits with no build, ready when the credits are held, short when not, done once owned', () => {
    const goals = [{ id: 'g1', item: LEX, count: 1 }];
    const rich = G.plan(goals, G.recipeIndex(recipes), account(60000), { bought }), g = rich.goals[0];
    const poor = G.plan(goals, G.recipeIndex(recipes), account(1000), { bought }).goals[0];
    const have = G.plan(goals, G.recipeIndex(recipes), account(0, true), { bought }).goals[0];
    const steps = G.nextSteps(g.tree), path = G.path(g, {});
    return g.credits === 50000 && g.seconds === 0 && g.crafts === 0 && g.missing.length === 0 && g.ready && g.tree.market && g.tree.market.each === 50000 &&
      rich.credits.needed === 50000 && poor.creditsShort === 49000 && !poor.ready && steps.buy.length === 1 && steps.gather.length === 0 &&
      path.steps.length === 1 && path.steps[0].kind === 'buy' && path.steps[0].credits === 50000 && path.steps[0].state === 'here' && have.done && have.credits === 0;
  });

  T('Wiki lines: an Aklex counts its two Market Lex at 100,000 credits beside its own build; without the lines the Lex is missing as before', () => {
    const goals = [{ id: 'g1', item: AKLEX, count: 1 }];
    const g = G.plan(goals, G.recipeIndex(recipes), account(0), { bought }).goals[0], before = G.plan(goals, G.recipeIndex(recipes), account(0), {}).goals[0];
    const lex = list => list.find(m => m.id === LEX);
    return g.credits === 115000 && !lex(g.missing) && before.credits === 15000 && lex(before.missing) && lex(before.missing).count === 2;
  });

  T('Wiki lines on Ganesha: the Lex reads "Buy it built from the Market: 50,000 credits" and is not a goal of no known way; a gift says how, a Founders item says it is gone', () => withGanesha(() => {
    const plan = G.plan([{ id: 'g1', item: LEX, count: 1 }, { id: 'g2', item: GIFT, count: 1 }, { id: 'g3', item: OLD, count: 1 }, { id: 'g4', item: NONE, count: 1 }],
      ganeshaIndex, account(1000), { bought: ganeshaBought });
    const [lex, gift, old, none] = plan.goals, known = ganeshaKnownMissing(plan);
    return !ganeshaNoWay(LEX) && !ganeshaUnknownGoal(lex) && ganeshaHeadline(lex).indexOf('Buy it built from the Market: 50,000 credits') >= 0 && /49,000 credits short/.test(ganeshaHeadline(lex)) &&
      ganeshaUnknownGoal(gift) && /^Got another way: how is below\./.test(ganeshaHeadline(gift)) && ganeshaHowTo(GIFT).text === wiki.data['Made Up Gift Sword'][0] &&
      ganeshaUnknownGoal(old) && /^It can no longer be got: the wiki says only Founders had it\./.test(ganeshaHeadline(old)) &&
      ganeshaUnknownGoal(none) && ganeshaHeadline(none).indexOf(GANESHA_NO_WAY) === 0 && known.unknown === 3 && plan.credits.needed === 50000 &&
      ganeshaWayText(GIFT) === 'Got another way (the wiki says how); the path is unknown' && ganeshaWayText(OLD) === 'Can no longer be got' && ganeshaWayText(NONE) === GANESHA_NO_WAY;
  }));

  T('Wiki lines on Ganesha: a modular part (no slot) and a sentinel\'s own weapon are parts that come with other gear; the Lex and a rifle are not', () =>
    ganeshaPartOnly(rows[4]) && ganeshaPartOnly(rows[5]) && !ganeshaPartOnly(rows[0]) && !ganeshaPartOnly(rows[3]) &&
    !ganeshaPartOnly({ id: '/Lotus/Powersuits/Test/MadeUpFrame', category: 'Warframe', file: 'ExportWarframes', list: 'ExportWarframes', entry: {} }));

  T('Wiki lines in Omoikane: a Lex the Market sells built is "Buy ... built from the Market now" when the credits are held, and only credits short when not', () => {
    const name = id => (id === LEX ? 'Lex' : String(id).split('/').pop());
    const rich = O.counsel([{ id: 'glexaaaa', item: LEX, count: 1 }], G.recipeIndex(recipes), account(60000), { name, bought });
    const poor = O.counsel([{ id: 'glexaaaa', item: LEX, count: 1 }], G.recipeIndex(recipes), account(1000), { name, bought });
    const r = rich.rows[0], p = poor.rows[0], buy = rich.advice.find(a => a.kind === 'ready'), short = poor.advice.find(a => a.kind === 'credits');
    return r.stage === 'ready' && r.stageText === 'Ready to buy' && r.market && r.credits === 50000 && buy && buy.title === 'Buy Lex built from the Market now' && /50,000 credits/.test(buy.why) &&
      p.stage === 'credits' && short && /49,000 more credits/.test(short.title) && /Market sells it built/.test(short.why);
  });
})(window.PantheonTest);
