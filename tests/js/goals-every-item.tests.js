// Tests for "any item can be a goal" (the owner, 2026-12-18: "Any item can be a goal, the path towards completing a goal
// just has to be true to how an item is acquired."), over made-up game rows, recipes, shops, drop tables, quests, wiki
// lines and accounts: every way a thing is got (PantheonGoals.waysOf), gear that comes with other gear (an Artax-like
// weapon in a sentinel's description, a Vulklok-like one, a Verglas-like one named only by the wiki's line, a
// Mausolon-like one that comes with either of two), and how Ganesha, its sums and Omoikane count them.
// Uses the goal engine (app/js/engine/goals.js), the drop index (app/js/engine/drops.js), Ganesha's own helpers
// (app/js/ganesha.js) and Omoikane's counsel (app/js/engine/omoikane.js).
'use strict';

(function (T) {
  const G = window.PantheonGoals, O = window.PantheonOmoikane, D = window.PantheonDrops;
  const id = n => '/Lotus/Test/Every/' + n;
  const TAXON = id('Taxon'), ARTAX = id('Artax'), DIRIGA = id('Diriga'), VULKLOK = id('Vulklok'), NAUTILUS = id('Nautilus'), VERGLAS = id('Verglas');
  const NAUT_P = id('NautilusPrime'), VERGLAS_P = id('VerglasPrime'), LASER = id('Laser'), LASER_P = id('LaserPrime'), SHADE_P = id('ShadePrime');
  const VOIDRIG = id('Voidrig'), BONEWIDOW = id('Bonewidow'), MAUSOLON = id('Mausolon'), PREDA = id('Predasite'), CLAWS = id('PredasiteClaws');
  const HOUND_GUN = id('HoundGun'), MOD = id('DropMod'), VAULT = id('VaultedPart'), REWARD = id('QuestGear'), BARO = id('BaroThing'), EVENT = id('EventThing');
  const NIGHT = id('NightwaveThing'), SYND = id('SyndicateThing'), PLAT = id('PlatThing'), TRADE = id('TradeThing'), FOUNDER = id('FounderPistol');
  const KAVAT = id('Kavat'), MYSTERY = id('Mystery'), CIPHER = id('Cipher');
  const row = (rid, name, category, entry, file) => ({ id: rid, name, category, file: file || 'ExportWeapons', list: file || 'ExportWeapons', entry: Object.assign({ uniqueName: rid, name }, entry || {}) });
  const rows = [
    row(TAXON, 'Taxon', 'Companion', { description: 'Taxon protects its owner. Equipped with the Artax ice-beam.' }, 'ExportSentinels'),
    row(ARTAX, 'Artax', 'Companion weapon', { slot: 1, sentinel: true }),
    row(DIRIGA, 'Diriga', 'Companion', { description: 'Diriga picks off distant threats, utilizing the Vulklok sniper rifle.' }, 'ExportSentinels'),
    row(VULKLOK, 'Vulklok', 'Companion weapon', { slot: 1, sentinel: true }),
    row(NAUTILUS, 'Nautilus', 'Companion', { description: 'A deckhand that pulls enemies in.' }, 'ExportSentinels'),
    row(VERGLAS, 'Verglas', 'Companion weapon', { slot: 1, sentinel: true }),
    row(NAUT_P, 'Nautilus Prime', 'Companion', { description: 'This brave deckhand defends his crew with Verglas Prime.' }, 'ExportSentinels'),
    row(VERGLAS_P, 'Verglas Prime', 'Companion weapon', { slot: 1, sentinel: true }),
    // (Longest name first: "Laser Prime" is not also read as "Laser".)
    row(SHADE_P, 'Shade Prime', 'Companion', { description: 'Comes locked and loaded with the Laser Prime.' }, 'ExportSentinels'),
    row(LASER, 'Laser', 'Companion weapon', { slot: 1, sentinel: true }),
    row(LASER_P, 'Laser Prime', 'Companion weapon', { slot: 1, sentinel: true }),
    row(VOIDRIG, 'Voidrig', 'Necramech', {}, 'ExportWarframes'),
    row(BONEWIDOW, 'Bonewidow', 'Necramech', {}, 'ExportWarframes'),
    row(MAUSOLON, 'Mausolon', 'Arch-gun', { slot: 1 }),
    row(PREDA, 'Predasite', 'Companion', { description: 'A revived beast.' }, 'ExportSentinels'),
    row(CLAWS, 'Predasite', 'Secondary', {}),
    row(HOUND_GUN, 'Hound Gun', 'Companion weapon', { slot: 1, sentinel: true }),
    row(MOD, 'Made Up Drop Mod', 'Mod', {}, 'ExportUpgrades'),
    row(VAULT, 'Made Up Vaulted Part', 'Component', {}, 'ExportResources'),
    row(REWARD, 'Made Up Quest Gear', 'Gear', {}, 'ExportGear'),
    row(BARO, 'Made Up Baro Thing', 'Mod', {}, 'ExportUpgrades'),
    row(EVENT, 'Made Up Event Thing', 'Mod', {}, 'ExportUpgrades'),
    row(NIGHT, 'Made Up Nightwave Thing', 'Mod', {}, 'ExportUpgrades'),
    row(SYND, 'Made Up Syndicate Thing', 'Mod', {}, 'ExportUpgrades'),
    row(PLAT, 'Made Up Plat Thing', 'Primary', { slot: 1 }),
    row(TRADE, 'Made Up Trade Thing', 'Arcane', {}, 'ExportRelicArcane'),
    row(FOUNDER, 'Made Up Founder Pistol', 'Secondary', { slot: 0 }),
    row(KAVAT, 'Made Up Kavat', 'Companion', { description: 'A made-up cat.' }, 'ExportSentinels'),
    row(MYSTERY, 'Made Up Mystery', 'Mod', {}, 'ExportUpgrades'),
    row(CIPHER, 'Made Up Cipher', 'Gear', {}, 'ExportGear'),
    row(id('Ferrite'), 'Ferrite', 'Resource', {}, 'ExportResources'),
    // A second row of a name and kind that is built (a Conclave copy, a second Grimoire), a decoration and a cosmetic with no way.
    row(id('Grimoire'), 'Grimoire', 'Secondary', { slot: 0 }), row(id('GrimoireCopy'), 'Grimoire', 'Secondary', { slot: 5 }),
    row('/Lotus/Types/Items/ShipDecos/MadeUpDeco', 'Made Up Deco', 'Resource', {}, 'ExportResources'), row(id('Skin'), 'Made Up Skin', 'Cosmetic', {}, 'ExportFlavour')
  ];
  const acq = { _licence: 'Made-up Wiki, CC BY-NC-SA 3.0: test lines.', data: {
    Verglas: ['The Verglas is automatically acquired upon obtaining Nautilus. Note that this weapon also takes up one Companion inventory slot.'],
    Mausolon: ['A built Mausolon is automatically acquired upon claiming any Necramech, either the Voidrig or the Bonewidow, from the Foundry.'],
    'Hound Gun': ['The Hound Gun is automatically acquired upon claiming a Hound configured with the Hec Model.'],
    'Made Up Founder Pistol': ['It was only obtainable by upgrading to Founders status.'],
    'Made Up Kavat': ['The Kavat can be bred using the Incubator.'] } };
  // Taxon, Diriga, Nautilus and the Voidrig are built: a blueprint and Ferrite each.
  const build = (made, price) => ({ uniqueName: made + 'Blueprint', resultType: made, buildPrice: price, buildTime: 3600, consumeOnUse: true, num: 1, ingredients: [{ ItemType: id('Ferrite'), ItemCount: 100 }] });
  const recipes = [build(TAXON, 15000), build(DIRIGA, 15000), build(NAUTILUS, 20000), build(VOIDRIG, 30000), build(id('Grimoire'), 10000)];
  const index = G.recipeIndex(recipes);
  const withIdx = G.comesWithIndex(rows, acq);
  const comesWith = x => withIdx.get(x) || null;
  const account = (owned, credits) => ({ summary: { credits: credits == null ? 100000 : credits, mr: 10 }, resources: [], blueprints: [], arsenal: (owned || []).map(t => ({ type: t })) });
  const nameOf = x => (rows.find(r => r.id === x) || {}).name || '';
  const vendorsFile = { shops: { BaroKiTeer: { name: "Baro Ki'Teer" }, MadeUpEvent: { name: 'Operation: Made Up' }, CetusSyndicate: { name: 'Ostrons' } }, wares: [
    { s: 'BaroKiTeer', n: 'Made Up Baro Thing', ids: [BARO], c: 300, u: 'ducats', o: 'baro' },
    { s: 'MadeUpEvent', n: 'Made Up Event Thing', ids: [EVENT], c: 50, u: 'event tokens', o: 'event' }] };
  const gameShops = { [NIGHT]: [{ at: 'RadioLegionIntermission9VendorManifest', items: [{ type: '/Lotus/Test/Every/Cred', count: 20 }] }],
    [SYND]: [{ at: 'CetusSyndicate', standing: { tag: 'CetusSyndicate', cost: 5000 }, rank: 3 }] };
  const drops = D.buildDropIndex({ missionRewards: { Earth: { 'Made Up Node': { gameMode: 'Survival', rewards: { A: [{ itemName: 'Made Up Drop Mod', chance: 10 }] } } } },
    relics: [{ tier: 'Lith', relicName: 'Z9', state: 'Intact', rewards: [{ itemName: 'Made Up Vaulted Part', chance: 25.33 }] }] });
  for (const s of D.sourcesFor(drops, 'Made Up Vaulted Part')) s.vaulted = true;   // (as markOnSale marks a relic no mission gives)
  const quests = { 'The Made Up Quest': { reward: ['Made Up Quest Gear', 'Something Else'] } };
  const how = G.acquisitionIndex(acq, rows).how;
  const src = x => ({ name: nameOf(x), index, vendors: G.vendorIndex(vendorsFile), gameShops, comesWith, bought: () => null, how: y => how.get(y) || null,
    drops: n => D.sourcesFor(drops, n), quests, market: { 'Made Up Plat Thing': { plat: 75 } }, trade: n => (n === 'Made Up Trade Thing' ? { median: 12 } : null) });
  const kinds = x => G.waysOf(x, src(x)).map(w => w.kind).join(',');

  T('every item: a companion\'s description names its weapon (Artax with Taxon, Vulklok with Diriga, Verglas Prime with Nautilus Prime), longest name first', () =>
    comesWith(ARTAX).ids.join() === TAXON && comesWith(ARTAX).from === 'game' && comesWith(VULKLOK).ids.join() === DIRIGA &&
    comesWith(VERGLAS_P).ids.join() === NAUT_P && comesWith(LASER_P).ids.join() === SHADE_P && !comesWith(LASER) && !comesWith(TAXON));

  T('every item: a slotless weapon with a companion\'s name comes with it; the wiki\'s "automatically acquired upon obtaining" names Verglas\'s Nautilus and the Mausolon\'s two Necramechs in order', () =>
    comesWith(CLAWS).ids.join() === PREDA && comesWith(VERGLAS).ids.join() === NAUTILUS && comesWith(VERGLAS).from === 'wiki' && /Nautilus/.test(comesWith(VERGLAS).text) &&
    comesWith(MAUSOLON).ids.join() === VOIDRIG + ',' + BONEWIDOW && !comesWith(HOUND_GUN) && G.comesWithIndex(null, null).size === 0);

  T('every item: an Artax goal is the Taxon\'s path (its blueprint, Ferrite, 15,000 credits, one build), then "comes with" last; nothing of it is invented', () => {
    const p = G.plan([{ id: 'ga', item: ARTAX, count: 1 }], index, account([]), { comesWith }), g = p.goals[0], path = G.path(g, {}), steps = G.nextSteps(g.tree);
    const last = path.steps[path.steps.length - 1];
    return g.tree.via === TAXON && g.tree.children.length === 1 && g.tree.children[0].id === TAXON && g.credits === 15000 && g.crafts === 1 && g.seconds === 3600 &&
      g.missing.length === 2 && g.missing.some(m => m.id === TAXON + 'Blueprint' && m.blueprint) && g.missing.some(m => m.id === id('Ferrite') && m.count === 100) && !g.done &&
      last.kind === 'with' && last.id === ARTAX && last.from === TAXON && last.state === 'later' && path.steps.some(s => s.kind === 'build' && s.id === TAXON) &&
      steps.gather.length === 2 && steps.build.length === 0 && p.credits.needed === 15000;
  });

  T('every item: the Artax goal is done once the Taxon is owned, without using the Taxon up (a Taxon goal beside it is done too); the Taxon in the Foundry is "coming"', () => {
    const p = G.plan([{ id: 'ga', item: ARTAX, count: 1 }, { id: 'gt', item: TAXON, count: 1 }], index, account([TAXON]), { comesWith });
    const coming = G.plan([{ id: 'ga', item: ARTAX, count: 1 }], index, Object.assign(account([]), { progress: { building: [{ type: TAXON + 'Blueprint' }] } }), { comesWith }).goals[0];
    const art = G.plan([{ id: 'ga', item: ARTAX, count: 1 }], index, account([ARTAX]), { comesWith }).goals[0];
    return p.goals[0].done && p.goals[1].done && p.credits.needed === 0 && coming.coming && !coming.done && coming.tree.building === 1 && art.done && !art.tree.via;
  });

  T('every item: a Vulklok goal follows the Diriga; a Verglas goal (wiki line) the Nautilus; a Mausolon goal the Voidrig, and is done with a Bonewidow owned', () => {
    const v = G.plan([{ id: 'gv', item: VULKLOK, count: 1 }], index, account([]), { comesWith }).goals[0];
    const g = G.plan([{ id: 'gg', item: VERGLAS, count: 1 }], index, account([]), { comesWith }).goals[0];
    const m = G.plan([{ id: 'gm', item: MAUSOLON, count: 1 }], index, account([]), { comesWith }).goals[0];
    const mb = G.plan([{ id: 'gm', item: MAUSOLON, count: 1 }], index, account([BONEWIDOW]), { comesWith }).goals[0];
    const without = G.plan([{ id: 'gv', item: VULKLOK, count: 1 }], index, account([]), {}).goals[0];
    const withStep = G.path(m, {}).steps.find(s => s.kind === 'with');
    return v.tree.via === DIRIGA && v.credits === 15000 && g.tree.via === NAUTILUS && g.credits === 20000 && m.tree.via === VOIDRIG && m.credits === 30000 &&
      m.tree.viaAll.join() === VOIDRIG + ',' + BONEWIDOW && withStep && withStep.also.join() === BONEWIDOW && mb.done && mb.credits === 0 &&
      !without.tree.via && without.credits === 0 && without.missing.length === 1 && without.missing[0].id === VULKLOK;
  });

  T('every item: the ways a thing is got, from made-up tables: built, with, drop, vaulted relic, quest, Baro, event, Nightwave, a syndicate, platinum, trade, gone, the wiki only, and none', () =>
    kinds(TAXON) === 'build' && kinds(ARTAX) === 'with' && kinds(MOD) === 'drop' && kinds(VAULT) === 'vaulted' && kinds(REWARD) === 'quest' && kinds(BARO) === 'baro' &&
    kinds(EVENT) === 'timed' && kinds(NIGHT) === 'timed' && kinds(SYND) === 'shop' && kinds(PLAT) === 'plat' && kinds(TRADE) === 'trade' && kinds(FOUNDER) === 'gone' &&
    kinds(KAVAT) === 'how' && kinds(MYSTERY) === '' && kinds(VERGLAS) === 'with,how' && kinds(HOUND_GUN) === 'how');

  T('every item: a way Pantheon can follow is any but "gone" and "how"; the Founders pistol, the Kavat (the wiki says how, no path) and the mystery have none', () =>
    [TAXON, ARTAX, MOD, VAULT, REWARD, BARO, EVENT, NIGHT, SYND, PLAT, TRADE, VERGLAS].every(x => G.reachable(G.waysOf(x, src(x)))) &&
    ![FOUNDER, KAVAT, MYSTERY, HOUND_GUN].some(x => G.reachable(G.waysOf(x, src(x)))) && !G.reachable(null));

  T('every item: the ways in plain words (with, a quest, a game shop with its rank and standing, Nightwave, platinum, trade, gone)', () => {
    const w = x => G.waysOf(x, src(x)).map(y => G.wayText(y, nameOf, { CetusSyndicate: 'Ostrons' })).filter(Boolean).join('|');
    return w(ARTAX) === 'Comes with Taxon: owning it finishes this' && w(MAUSOLON) === 'Comes with Voidrig or Bonewidow: owning any of them finishes this' &&
      w(REWARD) === 'A reward of the quest The Made Up Quest' && w(SYND) === 'Sold by Ostrons, rank 3, for 5,000 standing' &&
      w(NIGHT) === 'Sold by Nightwave Cred Offerings for 20 × Cred, while that Nightwave offering is up' && w(PLAT) === 'The Market sells it for 75 platinum' &&
      w(TRADE) === 'Trade with players: about 12 platinum (the trade site\'s median)' && w(FOUNDER) === 'Can no longer be got' && w(BARO) === '' && w(MOD) === '';
  });

  T('every item: the game\'s shop list is read by store id too, a pick-at-random list is no offer, and a ware the wiki\'s shops sell is not offered twice', () => {
    const items = { [id('Store')]: [{ at: 'PetVendorManifest', credits: 1000 }], [id('Random')]: [{ at: 'X', random: { pick: 1, from: 5 } }], [BARO]: [{ at: 'Other', credits: 1 }] };
    const o = G.gameShopOffers(items, '/Lotus/StoreItems/Test/Every/Store');
    const baro = G.waysOf(BARO, Object.assign(src(BARO), { gameShops: items }));
    return o.length === 1 && G.gameShopText(o[0], null, nameOf) === 'Sold by Pet Vendor for 1,000 credits' && G.gameShopOffers(items, id('Random')).length === 0 &&
      baro.length === 1 && baro[0].kind === 'baro' && G.gameShopOffers(null, BARO).length === 0;
  });

  T('every item: a drop-only mod goal is one thing to get with no credits or build; a cipher (gear) counts what the account holds', () => {
    const g = G.plan([{ id: 'gm', item: MOD, count: 1 }], index, account([]), { comesWith }).goals[0];
    const c = G.plan([{ id: 'gc', item: CIPHER, count: 3 }], index, Object.assign(account([]), { consumables: [{ type: CIPHER, count: 2 }] }), {}).goals[0];
    return g.missing.length === 1 && g.missing[0].id === MOD && g.credits === 0 && g.crafts === 0 && !g.done && c.tree.have === 2 && c.tree.missing === 1;
  });

  // Ganesha's state, as the page holds it, for the length of one test; put back after.
  const withGanesha = fn => {
    const keys = ['catalogue', 'catalogueById', 'dropIndex', 'wiki'];
    const was = [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, ganeshaMarket, ganeshaWithFor];
    const had = keys.map(k => [k, Object.prototype.hasOwnProperty.call(window, k), window[k]]);
    try {
      ganeshaIndex = index; ganeshaVendorsFile = vendorsFile; ganeshaVendors = G.vendorIndex(vendorsFile); ganeshaAcqFile = acq; ganeshaAcqFor = null; ganeshaGameShops = gameShops;
      ganeshaMarket = { 'Made Up Plat Thing': { plat: 75 } }; ganeshaWithFor = null;
      window.catalogue = rows; window.catalogueById = new Map(rows.map(r => [r.id, r])); window.dropIndex = drops; window.wiki = { unlocks: { quests } };
      return fn();
    } finally {
      [ganeshaIndex, ganeshaVendors, ganeshaVendorsFile, ganeshaAcqFile, ganeshaAcqFor, ganeshaGameShops, ganeshaMarket, ganeshaWithFor] = was;
      for (const [k, own, v] of had) { if (own) window[k] = v; else delete window[k]; }
    }
  };
  const opts = () => ({ comesWith: ganeshaComesWith, bought: ganeshaBought });

  T('every item on Ganesha: the Artax reads "Comes with Taxon", the drop mod "Get it as it is: drops", and neither is a goal of no known way', () => withGanesha(() => {
    const plan = G.plan([{ id: 'ga', item: ARTAX, count: 1 }, { id: 'gm', item: MOD, count: 1 }], ganeshaIndex, account([]), opts());
    const [a, m] = plan.goals;
    return !ganeshaUnknownGoal(a) && !ganeshaUnknownGoal(m) && /^Comes with Taxon: owning it finishes this goal/.test(ganeshaHeadline(a)) && /2 things to get/.test(ganeshaHeadline(a)) &&
      /^Get it as it is: drops/.test(ganeshaHeadline(m)) && ganeshaKnownMissing(plan).unknown === 0 && ganeshaKnownMissing(plan).missing.length === 3 &&
      /Made Up Node, Earth \(Survival\) \(rotation A\) 10%/.test(ganeshaSources(MOD));
  }));

  T('every item on Ganesha: the add-a-goal words for each way (with, quest, Baro, an event or Nightwave, platinum, trade, a vaulted relic, gone, the wiki only)', () => withGanesha(() =>
    ganeshaWayText(ARTAX) === 'comes with Taxon' && ganeshaWayText(MAUSOLON) === 'comes with Voidrig or Bonewidow' && ganeshaWayText(VERGLAS) === 'comes with Nautilus' &&
    ganeshaWayText(REWARD) === 'a quest reward (The Made Up Quest)' && ganeshaWayText(BARO) === 'Baro Ki’Teer brings it' && ganeshaWayText(NIGHT) === 'sold only now and then (events, Nightwave)' &&
    ganeshaWayText(SYND) === 'sold, not built' && ganeshaWayText(PLAT) === 'the Market, for platinum' && ganeshaWayText(VAULT) === 'only in vaulted relics' &&
    ganeshaWayText(FOUNDER) === 'Can no longer be got' && ganeshaWayText(KAVAT) === 'Got another way (the wiki says how); the path is unknown' &&
    ganeshaWayText(MYSTERY) === GANESHA_NO_WAY && ganeshaWayText(TAXON) === ''));

  T('every item on Ganesha: the sums leave out the Founders pistol and the Kavat (the wiki\'s line only), and count the Verglas\'s Nautilus and the quest gear', () => withGanesha(() => {
    const plan = G.plan([{ id: 'g1', item: FOUNDER, count: 1 }, { id: 'g2', item: KAVAT, count: 1 }, { id: 'g3', item: VERGLAS, count: 1 }, { id: 'g4', item: REWARD, count: 1 }],
      ganeshaIndex, account([], 0), opts());
    const [f, k, v, q] = plan.goals, known = ganeshaKnownMissing(plan);
    return ganeshaUnknownGoal(f) && ganeshaUnknownGoal(k) && !ganeshaUnknownGoal(v) && !ganeshaUnknownGoal(q) && known.unknown === 2 &&
      known.missing.map(m => m.id).sort().join() === [id('Ferrite'), NAUTILUS + 'Blueprint', REWARD].sort().join() && plan.credits.needed === 20000 &&
      /^It can no longer be got/.test(ganeshaHeadline(f)) && /^Got another way: how is below/.test(ganeshaHeadline(k)) && /A reward of the quest The Made Up Quest/.test(ganeshaSources(REWARD));
  }));

  T('every item on Ganesha: offered are a sentinel\'s weapon, a drop, a quest gear, a mod with no way (marked), a built Grimoire; not a companion\'s own-name claws, its copy, a decoration or a cosmetic with no way, nor a blueprint', () => withGanesha(() => {
    const on = x => ganeshaOffered(rows.find(r => r.id === x));
    return [ARTAX, VULKLOK, VERGLAS, MAUSOLON, MOD, REWARD, MYSTERY, FOUNDER, KAVAT, id('Grimoire'), TAXON, NIGHT].every(on) &&
      ![CLAWS, id('GrimoireCopy'), '/Lotus/Types/Items/ShipDecos/MadeUpDeco', id('Skin')].some(on) && !ganeshaOffered({ id: id('Bp'), name: 'Bp', category: 'Blueprint', entry: {} }) && !ganeshaOffered(null) &&
      GANESHA_NOT_ITEM.test('Blueprint') && !GANESHA_NOT_ITEM.test('Mod') && GANESHA_HELD.test('Mod') && !GANESHA_HELD.test('Cosmetic');
  }));

  T('every item in Omoikane: an Artax goal is not "unknown": it is the Taxon\'s parts to gather, with its missing things counted; a Founders goal stays unknown', () => withGanesha(() => {
    const c = O.counsel([{ id: 'gartaxaa', item: ARTAX, count: 1 }, { id: 'gfounder', item: FOUNDER, count: 1 }], ganeshaIndex, account([]),
      { name: ganeshaName, noWay: ganeshaNoWay, bought: ganeshaBought, comesWith: ganeshaComesWith });
    const a = c.rows.find(r => r.goal.item === ARTAX), f = c.rows.find(r => r.goal.item === FOUNDER);
    return a.stage === 'gather' && a.missingKinds === 2 && a.credits === 15000 && f.stage === 'unknown' && f.missingKinds === 0;
  }));
})(window.PantheonTest);
