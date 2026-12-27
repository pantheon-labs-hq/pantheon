// Tests for goals and what they cost (app/js/engine/goals.js) over made-up recipes and a made-up account.
'use strict';

(function (T) {
  const G = window.PantheonGoals;
  // A made-up frame: its blueprint needs three components and 3 cells; each component has a blueprint and resources.
  const part = (name, ingredients, price, time) => ({ uniqueName: '/Lotus/Test/' + name + 'Blueprint', resultType: '/Lotus/Test/' + name + 'Component', buildPrice: price, buildTime: time, skipBuildTimePrice: 25, consumeOnUse: true, num: 1, ingredients });
  const ing = (id, n) => ({ ItemType: '/Lotus/Test/' + id, ItemCount: n });
  const recipes = [
    { uniqueName: '/Lotus/Test/FrameBlueprint', resultType: '/Lotus/Test/Frame', buildPrice: 25000, buildTime: 259200, skipBuildTimePrice: 50, consumeOnUse: true, num: 1,
      ingredients: [ing('HelmetComponent', 1), ing('ChassisComponent', 1), ing('SystemsComponent', 1), ing('Cell', 3)] },
    part('Helmet', [ing('Alloy', 150), ing('Sensor', 2)], 15000, 43200),
    part('Chassis', [ing('Morphic', 3), ing('Ferrite', 1000)], 15000, 43200),
    part('Systems', [ing('Module', 3), ing('Ferrite', 500)], 15000, 43200),
    // Ten rounds a build, and a blueprint that is kept.
    { uniqueName: '/Lotus/Test/AmmoBlueprint', resultType: '/Lotus/StoreItems/Test/Ammo', buildPrice: 500, buildTime: 60, consumeOnUse: false, num: 10, ingredients: [ing('Ferrite', 100)] },
    // Two things that need each other, to prove the walk ends.
    { uniqueName: '/Lotus/Test/LoopABlueprint', resultType: '/Lotus/Test/LoopA', buildPrice: 1, buildTime: 1, num: 1, ingredients: [ing('LoopB', 1)] },
    { uniqueName: '/Lotus/Test/LoopBBlueprint', resultType: '/Lotus/Test/LoopB', buildPrice: 1, buildTime: 1, num: 1, ingredients: [ing('LoopA', 1)] }
  ];
  const index = G.recipeIndex(recipes);
  const acct = (resources, blueprints, credits, gear) => ({ summary: { credits: credits || 0 },
    resources: Object.entries(resources || {}).map(([k, v]) => ({ type: '/Lotus/Test/' + k, count: v })),
    blueprints: Object.entries(blueprints || {}).map(([k, v]) => ({ type: '/Lotus/Test/' + k, count: v })),
    arsenal: (gear || []).map(k => ({ type: '/Lotus/Test/' + k })) });
  const miss = (g, id) => (g.missing.find(m => m.id === '/Lotus/Test/' + id) || {}).count || 0;
  const goal = (item, count) => ({ id: 'g' + item, item: '/Lotus/Test/' + item, count: count || 1 });

  T('goals: with nothing owned, a frame takes its blueprint, three component blueprints, every resource, the credits and the time', () => {
    const p = G.plan([goal('Frame')], index, null), g = p.goals[0];
    return !g.done && !g.ready && g.credits === 25000 + 3 * 15000 && g.crafts === 4 && g.seconds === 259200 + 43200 &&
      miss(g, 'FrameBlueprint') === 1 && miss(g, 'HelmetBlueprint') === 1 && miss(g, 'Ferrite') === 1500 && miss(g, 'Cell') === 3 && miss(g, 'Sensor') === 2 &&
      g.missing.find(m => m.id === '/Lotus/Test/FrameBlueprint').blueprint === true && g.missing.find(m => m.id === '/Lotus/Test/Ferrite').blueprint === false &&
      p.credits.needed === 70000 && p.credits.held === 0 && p.credits.short === 70000;
  });
  T('goals: what the account holds is taken first: a built component skips its own recipe, part of a resource leaves the rest missing', () => {
    const a = acct({ HelmetComponent: 1, Ferrite: 1200, Cell: 3, Morphic: 3, Module: 3 }, { FrameBlueprint: 1, ChassisBlueprint: 1, SystemsBlueprint: 1 }, 100000);
    const p = G.plan([goal('Frame')], index, a), g = p.goals[0];
    return g.credits === 25000 + 2 * 15000 && miss(g, 'Ferrite') === 300 && miss(g, 'Alloy') === 0 && miss(g, 'HelmetBlueprint') === 0 && g.missing.length === 1 && !g.ready && g.creditsShort === 0 &&
      G.rows(g.tree).find(r => r.node.id === '/Lotus/Test/HelmetComponent').node.children.length === 0;
  });
  T('goals: ready when every part is in hand and the credits are there; done when the thing itself is owned', () => {
    const full = acct({ HelmetComponent: 1, ChassisComponent: 1, SystemsComponent: 1, Cell: 3 }, { FrameBlueprint: 1 }, 30000);
    const poor = acct({ HelmetComponent: 1, ChassisComponent: 1, SystemsComponent: 1, Cell: 3 }, { FrameBlueprint: 1 }, 100);
    const owned = acct({}, {}, 0, ['Frame']);
    const r = G.plan([goal('Frame')], index, full).goals[0], s = G.nextSteps(r.tree);
    return r.ready && !r.done && r.missing.length === 0 && s.build.length === 1 && s.build[0].id === '/Lotus/Test/Frame' && s.gather.length === 0 &&
      !G.plan([goal('Frame')], index, poor).goals[0].ready && G.plan([goal('Frame')], index, poor).goals[0].creditsShort === 24900 &&
      G.plan([goal('Frame')], index, owned).goals[0].done && G.plan([goal('Frame')], index, owned).goals[0].credits === 0;
  });
  T('goals: two goals share one stock in order, so a resource is not counted twice; the list of everything missing adds them up', () => {
    const a = acct({ Ferrite: 1500 }, {}, 0);
    const p = G.plan([goal('Frame'), goal('Ammo', 10)], index, a), q = G.plan([goal('Ammo', 10), goal('Frame')], index, a);
    const all = id => (p.missing.find(m => m.id === '/Lotus/Test/' + id) || {}).count || 0;
    return miss(p.goals[0], 'Ferrite') === 0 && miss(p.goals[1], 'Ferrite') === 100 && miss(q.goals[0], 'Ferrite') === 0 && miss(q.goals[1], 'Ferrite') === 100 && all('Ferrite') === 100 && all('Cell') === 3;
  });
  T('goals: a recipe that makes ten builds once for ten, twice for eleven; a kept blueprint is needed once; a store id is the same item', () => {
    const ten = G.plan([goal('Ammo', 10)], index, null).goals[0], eleven = G.plan([goal('Ammo', 11)], index, null).goals[0];
    return ten.crafts === 1 && miss(ten, 'Ferrite') === 100 && eleven.crafts === 2 && miss(eleven, 'Ferrite') === 200 && miss(eleven, 'AmmoBlueprint') === 1 && eleven.credits === 1000 &&
      G.plainId('/Lotus/StoreItems/Test/Ammo') === '/Lotus/Test/Ammo';
  });
  T('goals: recipes that need each other end; a finished goal is skipped; next steps list what to gather; time reads in plain words', () => {
    const loop = G.plan([goal('LoopA')], index, null).goals[0];
    const skipped = G.plan([Object.assign(goal('Frame'), { done: true })], index, null).goals[0];
    const s = G.nextSteps(G.plan([goal('Frame')], index, null).goals[0].tree);
    return loop.missing.length > 0 && loop.crafts === 2 && skipped.done && skipped.tree === null && s.build.length === 0 && s.gather.length === 11 &&
      G.duration(259200 + 43200) === '3 days 12 hours' && G.duration(43200) === '12 hours' && G.duration(60) === '1 minute' && G.duration(0) === 'no time' && G.duration(90000) === '1 day 1 hour';
  });
  T('goals: a resource the page says is gathered, not built, is not followed into its recipe as an ingredient, but still is when it is the goal', () => {
    const more = G.recipeIndex(recipes.concat([{ uniqueName: '/Lotus/Test/CellBlueprint', resultType: '/Lotus/Test/Cell', buildPrice: 30000, buildTime: 3600, num: 1, ingredients: [ing('Alloy', 100000)] }]));
    const gathered = id => id === '/Lotus/Test/Cell';
    const built = G.plan([goal('Frame')], more, null).goals[0], farmed = G.plan([goal('Frame')], more, null, { gathered }).goals[0], asGoal = G.plan([goal('Cell')], more, null, { gathered }).goals[0];
    const cell = G.rows(farmed.tree).find(r => r.node.id === '/Lotus/Test/Cell').node;
    return miss(built, 'Cell') === 0 && miss(built, 'Alloy') === 300150 && built.credits === 70000 + 90000 && miss(farmed, 'Cell') === 3 && miss(farmed, 'Alloy') === 150 && farmed.credits === 70000 &&
      cell.alsoBuildable === true && cell.recipe === null && asGoal.crafts === 1 && miss(asGoal, 'Alloy') === 100000;
  });
  T('vendors: where a thing is sold comes back by its id or, for a blueprint, by what it builds; always-sold and cheapest first; in plain words', () => {
    const table = { shops: { Meridian: { name: 'Steel Meridian' }, Baro: { name: 'Baro Ki\'Teer' }, Cavia: { name: 'Cavia' } }, wares: [
      { s: 'Baro', n: 'Test Mod', ids: ['/Lotus/Test/Mod'], c: 300, u: 'Orokin Ducats', o: 'baro', v: 'Earlier visits' },
      { s: 'Meridian', n: 'Test Mod', ids: ['/Lotus/StoreItems/Test/Mod'], c: 25000, u: 'standing', r: 5, t: 'General' },
      { s: 'Cavia', n: 'Frame Blueprint', ids: ['/Lotus/Test/ShopOnlyBlueprintId'], p: '/Lotus/Test/Frame', c: 10, u: 'Obols', r: 2, v: 'Hombask', m: 8 },
      { s: 'Meridian', n: 'Armour Set', ids: ['/Lotus/Test/ArmA', '/Lotus/Test/ArmB'], a: 1, c: 125000, u: 'standing' },
      { s: 'Cavia', n: 'No price', ids: ['/Lotus/Test/Odd'] }] };
    const v = G.vendorIndex(table), mod = G.offersFor(v, '/Lotus/Test/Mod'), bp = G.offersFor(v, '/Lotus/Test/FrameBlueprint', '/Lotus/Test/Frame');
    return mod.length === 2 && mod[0].shop === 'Steel Meridian' && mod[1].when === 'baro' && mod[1].vendor === '' &&
      G.offerText(mod[0]) === 'Sold by Steel Meridian, rank General, for 25,000 standing'.replace(', for', ' for') && G.offerText(mod[1]) === 'Sold by Baro Ki\'Teer for 300 Orokin Ducats, when Baro brings it' &&
      bp.length === 1 && G.offerText(bp[0]) === 'Sold by Hombask (Cavia), rank 2 for 10 Obols (mastery rank 8)' && G.offersFor(v, '/Lotus/Test/Nothing').length === 0 && G.offersFor(null, '/Lotus/Test/Mod').length === 0 &&
      /as part of Armour Set/.test(G.offerText(G.offersFor(v, '/Lotus/Test/ArmB')[0])) && G.offerText(G.offersFor(v, '/Lotus/Test/Odd')[0]) === 'Sold by Cavia for a price that varies';
  });
  T('goals: a thing that is only sold can be a goal: with no recipe it is one thing to get, and owned copies of a mod finish it', () => {
    const none = G.plan([goal('ShopMod', 2)], index, null).goals[0];
    const some = G.plan([goal('ShopMod', 2)], index, { summary: { credits: 0 }, resources: [], blueprints: [], arsenal: [], mods: [{ type: '/Lotus/Test/ShopMod', copies: 3 }] }).goals[0];
    return !none.done && !none.ready && none.crafts === 0 && miss(none, 'ShopMod') === 2 && some.done && some.missing.length === 0;
  });
  T('market and buying: the Market sells a blueprint for credits; buying what is always sold adds up by currency, with what you hold and the rank you need', () => {
    const market = { Frame: { bp: 35000, plat: 375 }, Ammo: { plat: 20 } };
    const m = G.marketOffer(market, 'Frame');
    const offers = { '/Lotus/Test/FrameBlueprint': [m], '/Lotus/Test/Cell': [{ shop: 'Steel Meridian', vendor: '', name: 'Cell', cost: 1000, currency: 'standing', rank: 3, rankTitle: 'Defender', when: '', set: false }],
      '/Lotus/Test/Sensor': [{ shop: 'Baro', cost: 50, currency: 'Orokin Ducats', when: 'baro', rank: 0, set: false }, { shop: 'Shop', cost: 4, currency: 'Tokens', when: '', rank: 0, set: false }] };
    const acct2 = { summary: { credits: 20000, standing: [{ name: 'Steel Meridian', rank: 2, standing: 5000 }] }, resources: [{ type: '/Lotus/Test/Tokens', name: 'Tokens', count: 10 }], blueprints: [], arsenal: [] };
    const p = G.plan([goal('Frame')], index, acct2), b = G.purchases(p, id => offers[id] || [], acct2);
    const tot = c => b.totals.find(x => x.currency === c);
    return m.cost === 35000 && m.currency === 'credits' && G.offerText(m) === 'Sold by the Market for 35,000 credits' && G.marketOffer(market, 'Ammo') === null && G.marketOffer(null, 'Frame') === null &&
      b.lines.length === 3 && tot('credits').amount === 35000 && tot('credits').held === 20000 && tot('credits').short === 15000 &&
      tot('standing').shop === 'Steel Meridian' && tot('standing').amount === 3000 && tot('standing').held === 5000 && tot('standing').short === 0 && tot('standing').rank.needed === 3 && tot('standing').rank.have === 2 &&
      tot('Tokens').amount === 8 && tot('Tokens').held === 10 && !tot('Orokin Ducats') && G.purchases(p, () => [], null).lines.length === 0;
  });
  T('vendors (2026-12-19): a shop table that writes "Standing" or "Credits" is read as standing and credits, so a ware is counted against the standing and credits you hold', () => {
    const v = G.vendorIndex({ shops: { Lab: { name: 'Made Up Lab' }, Triad: { name: 'Made Up Triad' } }, wares: [
      { s: 'Lab', n: 'Made Up Shard', ids: ['/Lotus/Test/Shard'], c: 30000, u: 'Standing' },
      { s: 'Triad', n: 'Made Up Title', ids: ['/Lotus/Test/Title'], c: 100000, u: 'Credits' },
      { s: 'Triad', n: 'Made Up Glyph', ids: ['/Lotus/Test/Glyph'], c: 5, u: 'Made Up Tokens' }] });
    const acct3 = { summary: { credits: 40000, standing: [{ name: 'Made Up Lab', rank: 5, standing: 12000 }] }, resources: [], blueprints: [], arsenal: [] };
    const b = G.purchases({ missing: [{ id: '/Lotus/Test/Shard', count: 1 }, { id: '/Lotus/Test/Title', count: 1 }, { id: '/Lotus/Test/Glyph', count: 1 }] }, id => G.offersFor(v, id), acct3);
    const tot = c => b.totals.find(x => x.currency === c);
    return G.currencyName(' Standing ') === 'standing' && G.currencyName('CREDITS') === 'credits' && G.currencyName('Orokin Ducats') === 'Orokin Ducats' && G.currencyName(null) === '' &&
      tot('standing') && tot('standing').shop === 'Made Up Lab' && tot('standing').held === 12000 && tot('standing').short === 18000 &&
      tot('credits') && tot('credits').held === 40000 && tot('credits').short === 60000 && !tot('Standing') && !tot('Credits') && tot('Made Up Tokens').held === null;
  });
  T('Baro today: here between his arrival and leaving, with what he brought; none when the world state has no trader', () => {
    const trader = { from: 1000, to: 5000, node: 'Relay', items: ['/Lotus/StoreItems/Test/Mod'] };
    const here = G.baroNow(trader, 2000), away = G.baroNow(trader, 6000), early = G.baroNow(trader, 10);
    return here.here && here.has('/Lotus/Test/Mod') && !here.has('/Lotus/Test/Other') && here.to === 5000 && !away.here && !early.here && early.from === 1000 && G.baroNow(null, 5) === null && G.baroNow({}, 5) === null;
  });
  T('prerequisites: the mastery rank a thing asks for holds a goal back, even with every part in hand', () => {
    const full = acct({ HelmetComponent: 1, ChassisComponent: 1, SystemsComponent: 1, Cell: 3 }, { FrameBlueprint: 1 }, 30000);
    full.summary.mr = 5;
    const masteryOf = id => id === '/Lotus/Test/Frame' ? 8 : 0;
    const low = G.plan([goal('Frame')], index, full, { masteryOf }).goals[0];
    full.summary.mr = 8;
    const ok = G.plan([goal('Frame')], index, full, { masteryOf }).goals[0], unknown = G.plan([goal('Frame')], index, null, { masteryOf }).goals[0];
    return !low.ready && low.mastery.short && low.mastery.needed === 8 && low.mastery.have === 5 && ok.ready && !ok.mastery.short && unknown.mastery.have === null && !unknown.mastery.short &&
      G.plan([goal('Frame')], index, full).goals[0].mastery.needed === 0;
  });
  T('prerequisites: what the Foundry is building is on its way: not held, not missing, and the build above it waits', () => {
    const a = acct({ ChassisComponent: 1, SystemsComponent: 1, Cell: 3 }, { FrameBlueprint: 1 }, 30000);
    a.progress = { building: [{ type: '/Lotus/Test/HelmetBlueprint', doneAt: 5 }] };
    const g = G.plan([goal('Frame')], index, a).goals[0], helmet = G.rows(g.tree).find(r => r.node.id === '/Lotus/Test/HelmetComponent').node;
    const whole = acct({}, {}, 0); whole.progress = { building: [{ type: '/Lotus/Test/FrameBlueprint', doneAt: 5 }] };
    const w = G.plan([goal('Frame')], index, whole).goals[0];
    return helmet.building === 1 && helmet.missing === 0 && helmet.have === 0 && g.missing.length === 0 && g.building === 1 && !g.ready && !g.done && G.nextSteps(g.tree).build.length === 0 &&
      w.coming && !w.done && !w.ready && w.missing.length === 0 && G.stockOf(a, index).building.get('/Lotus/Test/HelmetComponent') === 1 && G.stockOf(a).building.size === 0;
  });
  T('prerequisites: a thing a clan dojo researches says which lab and what comes first', () => {
    const research = { Ignis: { lab: 'Chem Lab', after: 'Detonite Injector' }, Torid: { lab: 'Bio Lab' } };
    return G.researchText(research, 'Ignis') === 'Researched in a clan dojo: Chem Lab, after Detonite Injector; the blueprint is then bought there for credits' &&
      /Bio Lab; the blueprint/.test(G.researchText(research, 'Torid')) && G.researchText(research, 'Braton') === '' && G.researchText(null, 'Ignis') === '' && /bought there for 15,000 credits$/.test(G.researchText(research, 'Ignis', 15000));
  });
  // (s58, plan 39 B) A goal whose kind has no free slot starts with getting one. Made-up ids.
  T('goals: a full slot kind is the first step of the path; a free one adds nothing', () => {
    const G = window.PantheonGoals, g = { tree: { id: '/Lotus/Powersuits/MadeUp/MadeUp', missing: 0, building: 0 } };
    const full = G.path(g, { slotFor: () => ({ label: 'Warframes', free: 0 }) }), free = G.path(g, { slotFor: () => ({ label: 'Warframes', free: 2 }) });
    return full.steps.length === 1 && full.steps[0].kind === 'slot' && full.steps[0].label === 'Warframes' && full.steps[0].state === 'here' && full.here === 0 &&
      free.steps.length === 0 && G.path(g, {}).steps.length === 0;
  });
  // (2026-12-25) A price in two currencies, as one read from a shop's panel can be.
  T('goals: an offer in two currencies counts in both totals and says both', () => {
    const o = { shop: 'Made Shop', cost: 10, currency: 'Tokens', also: [{ cost: 500, currency: 'credits' }] };
    const b = PantheonGoals.purchases({ missing: [{ id: '/Lotus/Test/Two', count: 3 }] }, () => [o], null), tot = n => b.totals.find(t => t.currency === n);
    return b.lines.length === 1 && tot('Tokens').amount === 30 && tot('credits').amount === 1500 && / for 10 Tokens \+ 500 credits/.test(PantheonGoals.offerText(o));
  });
})(window.PantheonTest);
