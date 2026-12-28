// Tests for the price of a blueprint inside a goal's credits (2026-12-27): Rhino's goal said 70,000 credits for "every
// build and purchase", without the 35,000 its first step pays the Market for the blueprint. Made-up recipes, prices and
// accounts, over the goal engine (app/js/engine/goals.js), Ganesha's helpers (app/js/ganesha.js) and Omoikane's counsel.
'use strict';

(function (T) {
  const G = window.PantheonGoals;
  const FRAME = '/Lotus/Test/BpFrame', FRAME_BP = '/Lotus/Test/BpFrameBlueprint', PART = '/Lotus/Test/BpPart', PART_BP = '/Lotus/Test/BpPartBlueprint';
  const AMMO = '/Lotus/Test/BpAmmo', AMMO_BP = '/Lotus/Test/BpAmmoBlueprint', GUN = '/Lotus/Test/BpGun', GUN_BP = '/Lotus/Test/BpGunBlueprint', ORE = '/Lotus/Test/BpOre';
  const recipe = (bp, makes, price, ingredients, keep) => ({ uniqueName: bp, resultType: makes, buildPrice: price, buildTime: 3600, num: 1, consumeOnUse: !keep, ingredients: ingredients.map(([ItemType, ItemCount]) => ({ ItemType, ItemCount })) });
  const recipes = [recipe(FRAME_BP, FRAME, 25000, [[PART, 1]]), recipe(PART_BP, PART, 15000, [[ORE, 10]]), recipe(AMMO_BP, AMMO, 500, [[ORE, 1]], true), recipe(GUN_BP, GUN, 1000, [[AMMO, 1]])];
  const index = G.recipeIndex(recipes);
  const PRICES = { [FRAME_BP]: 35000, [AMMO_BP]: 7000 };
  const blueprintPrice = id => (PRICES[id] ? { each: PRICES[id] } : null);
  const acct = (credits, blueprints) => ({ summary: { credits, mr: 10 }, resources: [], arsenal: [], blueprints: (blueprints || []).map(([type, count]) => ({ type, count })) });
  const goal = (item, count, id) => ({ id: id || 'g' + item, item, count: count || 1 });
  const planOf = (goals, account) => G.plan(goals, index, account, { blueprintPrice });

  T('Goal credits: a blueprint the goal has to buy counts its price beside the builds, for the goal and for the sum', () => {
    const p = planOf([goal(FRAME)], acct(50000)), g = p.goals[0];
    return g.credits === 75000 && g.blueprintCredits === 35000 && g.crafts === 2 && g.creditsShort === 25000 && p.credits.needed === 75000 && p.credits.short === 25000 &&
      g.tree.children[0].price.credits === 35000 && p.missing.find(m => m.id === FRAME_BP).credits === 35000 && p.missing.find(m => m.id === PART_BP).credits === 0;
  });
  T('Goal credits: a blueprint already owned costs nothing, and only the ones still missing are counted', () => {
    const one = planOf([goal(FRAME)], acct(0, [[FRAME_BP, 1]])).goals[0], two = planOf([goal(FRAME, 2)], acct(0, [[FRAME_BP, 1]])).goals[0];
    return one.credits === 40000 && one.blueprintCredits === 0 && two.credits === 80000 + 35000 && two.blueprintCredits === 35000;
  });
  T('Goal credits: a blueprint that is kept after a build is paid for once, however many goals use it, and never when it is owned', () => {
    const goals = [goal(AMMO), goal(GUN)], buy = planOf(goals, acct(0)), own = planOf(goals, acct(0, [[AMMO_BP, 1]]));
    return buy.credits.needed === 500 + 1000 + 500 + 7000 && own.credits.needed === 500 + 1000 + 500;
  });
  T('Goal credits: without prices, or for a blueprint with none, the credits are the builds\' alone', () => {
    const g = G.plan([goal(FRAME)], index, acct(0), {}).goals[0];
    return g.credits === 40000 && g.blueprintCredits === 0;
  });
  T('Goal credits: Seshat\'s costs carry the same sum', () => {
    const c = window.PantheonSeshat.costs(planOf([goal(FRAME)], acct(50000)));
    return c.rows[0].credits === 75000 && c.totals.credits === 75000 && c.totals.creditsShort === 25000;
  });
  T('Goal credits: Omoikane does not warn that buying a blueprint takes the builds\' credits when the goals\' sum already holds it', () => {
    const offers = id => (id === FRAME_BP ? [{ shop: 'the Market', cost: 35000, currency: 'credits', when: '', set: false, rank: 0 }] : []);
    const why = credits => window.PantheonOmoikane.counsel([goal(FRAME)], index, acct(credits), { blueprintPrice, offers }).advice.find(a => a.kind === 'buy').why;
    return !/further short/.test(why(75000)) && /further short/.test(why(60000));
  });

  // ---------- Which price a blueprint has (Ganesha's page) ----------
  // The page's tables, made up, for one call; put back after.
  const NAMES = { [FRAME]: 'Testframe', [FRAME_BP]: 'Testframe Blueprint' };
  const onPage = (set, fn) => {
    const rows = Object.entries(NAMES).map(([id, name]) => ({ id, name, category: 'Warframe' }));
    const keys = ['ganeshaIndex', 'ganeshaVendors', 'ganeshaMarket', 'ganeshaResearch'];
    const was = [ganeshaIndex, ganeshaVendors, ganeshaMarket, ganeshaResearch];
    const put = v => { [ganeshaIndex, ganeshaVendors, ganeshaMarket, ganeshaResearch] = v; };
    const now = Object.assign({ catalogueById: new Map(rows.map(r => [r.id, r])), dropIndex: null, wiki: null, ganeshaIndex: index, ganeshaVendors: false, ganeshaMarket: { Testframe: { bp: 35000 } }, ganeshaResearch: false }, set);
    // (main.js's names are not on the test page: set on the window, and put back as they were.)
    const main = ['catalogueById', 'dropIndex', 'wiki'], had = main.map(k => [k, Object.prototype.hasOwnProperty.call(window, k), window[k]]);
    try { for (const k of main) window[k] = now[k]; put(keys.map(k => now[k])); return fn(); }
    finally { put(was); for (const [k, own, v] of had) { if (own) window[k] = v; else delete window[k]; } }
  };
  const priceWith = set => onPage(set, () => ganeshaBlueprintPrice(FRAME_BP));
  T('Goal credits on Ganesha: the Market\'s price counts, and a dojo\'s for a blueprint researched there', () => {
    const market = priceWith({}), dojo = priceWith({ ganeshaResearch: { Testframe: { lab: 'Tenno Lab' } } });
    return market.each === 35000 && dojo.each === 35000;
  });
  T('Goal credits on Ganesha: a blueprint that drops, or that a quest gives, has no price', () => {
    const drops = window.PantheonDrops.buildDropIndex({ missionRewards: { Venus: { Fossa: { gameMode: 'Assassination', isEvent: false, rewards: [{ itemName: 'Testframe Blueprint', rarity: 'Common', chance: 38.72 }] } } } });
    const quest = { unlocks: { quests: { 'The Test': { gives: ['Testframe'] } } } };
    return priceWith({ dropIndex: drops }) === null && priceWith({ wiki: quest }) === null;
  });
  T('Goal credits on Ganesha: a blueprint sold for standing, or not sold, has no price in credits', () => {
    const vendors = { byId: new Map([[FRAME_BP, [{ shop: 'Steel Meridian', cost: 20000, currency: 'standing', when: '', set: false }]]]), byProduct: new Map() };
    return priceWith({ ganeshaMarket: {}, ganeshaVendors: vendors }) === null && priceWith({ ganeshaMarket: {} }) === null;
  });
})(window.PantheonTest);
