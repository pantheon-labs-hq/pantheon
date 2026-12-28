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

  // BH3-012: the vendors' read is held open by a made-up fetch (no network), then answered with an empty shop list.
  // (The two reads below share Ganesha's tables: the second starts when the first has settled.)
  let firstRead = Promise.resolve();
  T('BH3-012: while the shop list is being read nothing is "no known way"; once it is read and nothing sells the Lex, it is', () => firstRead = (() => {
    const was = [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, window.fetch];
    let answer;
    window.fetch = () => new Promise(res => { answer = res; });
    const put = () => { [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, window.fetch] = was; };
    try {
      ganeshaIndex = index; ganeshaAcqFile = { data: {} }; ganeshaAcqFor = null; ganeshaGameShops = false; ganeshaVendors = null;
      const reading = loadGaneshaVendors();
      const during = ganeshaVendors === false && ganeshaNoWay(LEX) === false;
      answer({ ok: true, json: () => Promise.resolve({ data: { shops: {}, wares: [] } }) });
      return reading.then(() => { const after = ganeshaNoWay(LEX) === true && ganeshaNoWay(AKLEX) === false; put(); return during && after; }, e => { put(); throw e; });
    } catch (e) { put(); throw e; }
  })());

  let tablesRead = Promise.resolve();
  T('BH3-012: ganeshaTablesRead asks for the shop list, the wiki lines, the Market\'s prices and the dojo\'s research, and settles once all are read (for Cephalon, which plans once)', () => tablesRead = firstRead.then(() => true, () => true).then(() => {
    const was = [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, ganeshaMarket, ganeshaResearch, window.fetch];
    const asked = [];
    window.fetch = url => { asked.push(url); return Promise.resolve({ ok: true, json: () => Promise.resolve(/vendors/.test(url) ? { data: { shops: {}, wares: [] } } : { data: {} }) }); };
    const put = () => { [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, ganeshaMarket, ganeshaResearch, window.fetch] = was; };
    try {
      ganeshaIndex = index; ganeshaVendors = null; ganeshaAcqFile = null; ganeshaGameShops = false; ganeshaMarket = null; ganeshaResearch = null;
      const before = ganeshaNoWay(LEX) === false;
      return ganeshaTablesRead().then(() => { const ok = before && asked.length === 4 && !!ganeshaVendors && !!ganeshaAcqFile && !!ganeshaMarket && !!ganeshaResearch && ganeshaNoWay(LEX) === true; put(); return ok; }, e => { put(); throw e; });
    } catch (e) { put(); throw e; }
  }));

  T('BH3-033: Omoikane\'s figures for a goal with no known way are "—" and never the done look; a goal with nothing to get still is', () => {
    const unknown = ganeshaCounselFigures({ stage: 'unknown', missingKinds: 0, credits: 0, creditsShort: 0 });
    const ready = ganeshaCounselFigures({ stage: 'ready', missingKinds: 0, credits: 15000, creditsShort: 0 });
    const two = ganeshaCounselFigures({ stage: 'gather', missingKinds: 2, credits: 15000, creditsShort: 5000 });
    return unknown.unknown && unknown.count === '—' && unknown.still === '—' && unknown.credits === '—' && !unknown.full && unknown.word === ' no known cost' &&
      ready.full && ready.count === '✓' && ready.still === 'nothing' && ready.credits === '15,000' &&
      !two.full && two.count === '2' && two.word === ' things to get' && two.still === '2 things' && two.credits === '15,000 (5,000 short)';
  });

  T('BH3-056: the Buy tab\'s Market purchases: a Lex goal (1) and an Aklex\'s two Lex sum to 3 Lex, 150,000 credits, for 2 goals; a held Lex or a goal with none adds nothing', () => {
    const plan = G.plan([{ id: 'g1', item: LEX, count: 1 }, { id: 'g2', item: AKLEX, count: 1 }], index, account(0), { bought });
    const m = ganeshaMarketBuys(plan), none = ganeshaMarketBuys(G.plan([{ id: 'g2', item: AKLEX, count: 1 }], index, account(0), {}));
    return m.length === 1 && m[0].id === LEX && m[0].count === 3 && m[0].credits === 150000 && m[0].goals === 2 && none.length === 0 && ganeshaMarketBuys(null).length === 0;
  });

  T('BH3-063: Kairos\'s watch list does not look in the world for a Lex the Market sells built (an Aklex goal), and still does without the wiki\'s lines', () => {
    const files = { ExportRecipes: { ExportRecipes: recipes }, ExportWeapons: { ExportWeapons: [{ uniqueName: LEX, name: 'Lex', productCategory: 'Pistols', slot: 0 }, { uniqueName: AKLEX, name: 'Aklex', productCategory: 'Pistols', slot: 0 }] },
      ExportResources: { ExportResources: [{ uniqueName: CELL, name: 'Orokin Cell' }] } };
    const goals = [{ id: 'g1', item: AKLEX, count: 1 }];
    const acquisition = { data: { Lex: ['A built Lex can be purchased from the Market for 50,000 credits.'] } };
    const ids = l => l.wanted.map(w => w.id);
    const withLines = window.PantheonWatch.watchList({ files, goals, acquisition }), without = window.PantheonWatch.watchList({ files, goals });
    const byWanted = window.PantheonWatch.wanted(goals, { recipes, byId: new Map(), bought });
    return !ids(withLines).includes(LEX) && ids(withLines).includes(CELL) && ids(withLines).includes(AKLEX) && ids(without).includes(LEX) && !byWanted.some(w => w.id === LEX);
  });

  // (BH3-057) The line copied, shortened, from the wiki snapshot (app/data/wiki/acquisition.json, refreshed with 739d76b).
  T('BH3-057: Excalibur Prime\'s Founders line makes it "Can no longer be got", not a goal with no known way to follow', () => {
    const EXP = '/Lotus/Powersuits/Excalibur/ExcaliburPrime';
    const acq = G.acquisitionIndex({ data: { 'Excalibur Prime': ['Excalibur Prime was only obtainable by upgrading a Warframe account to Founders status of Hunter or greater, which is no longer available.'] } }, [{ id: EXP, name: 'Excalibur Prime', category: 'Warframe' }]);
    const ways = G.waysOf(EXP, { name: 'Excalibur Prime', how: id => acq.how.get(id) || null });
    return ways.length === 1 && ways[0].kind === 'gone' && !G.reachable(ways) && G.wayText(ways[0]) === 'Can no longer be got';
  });

  T('BH3-004: a Lex goal on its own is still ready to buy when the credits are held', () => {
    const g = G.plan([{ id: 'g1', item: LEX, count: 1 }], index, account(60000), { bought }).goals[0];
    return g.ready && g.tree.market && g.tree.ready;
  });
  // ---------- Follow-ups (the callers outside the goal files) ----------
  // window's names set for one call, then put back as they were (a name not there before is deleted).
  const withGlobals = (set, fn) => {
    const had = Object.keys(set).map(k => [k, Object.prototype.hasOwnProperty.call(window, k), window[k]]);
    const back = () => { for (const [k, own, v] of had) { if (own) window[k] = v; else delete window[k]; } };
    Object.assign(window, set);
    let out;
    try { out = fn(); } catch (e) { back(); throw e; }
    if (out && typeof out.then === 'function') return out.then(v => { back(); return v; }, e => { back(); throw e; });
    back();
    return out;
  };

  T('BH3-063 follow-up: Kairos\'s page asks the world for the Aklex goal itself, not for the Lex the Market sells built', () => withGlobals({
    gameFiles: { ExportRecipes: { ExportRecipes: recipes } }, catalogue: rows, catalogueById: new Map(rows.map(r => [r.id, r])), account: account(0),
    dropIndex: null, ganeshaBought: bought, ganeshaComesWith: () => null
  }, () => {
    // (Ganesha's goals are its own let, not a window name: set and put back here.)
    const saved = ganeshaGoals;
    ganeshaGoals = [{ id: 'g1', item: AKLEX, count: 1 }];
    try { const ids = kairosWanted().map(w => w.id); return !ids.includes(LEX) && ids.includes(AKLEX); } finally { ganeshaGoals = saved; }
  }));

  // (After the two reads above, which use the real ganeshaTablesRead.)
  T('BH3-012 follow-up: Cephalon reads the goals\' needs only once the shop list and the wiki lines are read', () => tablesRead.then(() => true, () => true).then(() => {
    let release, asked = 0, readFirst = null;
    const tables = new Promise(r => { release = r; });
    return withGlobals({ ganeshaTablesRead: () => { asked++; return tables; }, cephalonGoalNeeds: () => { if (readFirst === null) readFirst = false; return ['needs']; } }, () => {
      const p = cephalonGoalNeedsRead();
      return Promise.resolve().then(() => { const early = readFirst; readFirst = readFirst === null ? true : readFirst; release(true); return p.then(v => asked === 1 && early === null && v[0] === 'needs'); });
    });
  }));

  T('BH3-056 follow-up: Omoikane says a Lex goal waiting behind another "could be bought now if it came first", not built', () => {
    const name = id => (id === LEX ? 'Lex' : String(id).split('/').pop());
    const c = window.PantheonOmoikane.counsel([{ id: 'g1', item: LEX, count: 1 }, { id: 'g2', item: LEX, count: 1 }], index, account(60000), { name, bought });
    const order = c.advice.find(a => a.kind === 'order');
    return c.rows[1].stage === 'order' && !!order && order.title === 'Lex could be bought now if it came first' && /lets you buy it today/.test(order.why);
  });
})(window.PantheonTest);
