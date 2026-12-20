// Tests for pricing purchases the game's log recorded (app/js/engine/purchases.js), over a made-up shop table.
'use strict';

(function (T) {
  const P = window.PantheonPurchases;
  const table = { shops: {
    SteelMeridianSyndicate: { name: 'Steel Meridian', wares: [{ name: 'Syndicate Relic Pack (3 X Random Void Relics)', cost: 20000, currency: 'standing' }] },
    RedVeilSyndicate: { name: 'Red Veil', wares: [{ name: 'Syndicate Relic Pack (3 x Random Void Relics)', cost: 20000, currency: 'standing' }] },
    SteelPath: { name: 'Steel Path Honors', wares: [{ name: 'Relic Pack (3x Void Relics)', cost: 15, currency: 'Steel Essence', vendor: 'Teshin' }] },
    DevilsTriad: { name: 'The Devil\'s Triad', wares: [{ name: 'Test Arena', cost: 150, currency: 'Maphica', vendor: 'Roathe', types: ['/Lotus/Types/Items/Test/TestArena'] }] },
    Palladino: { name: 'Palladino', wares: [{ name: 'Test Glyph', cost: 10, currency: 'Platinum' }] }
  } };
  const pack = '/Lotus/StoreItems/Types/BoosterPacks/RandomSyndicateProjectionPack';
  const names = id => (id === '/Lotus/Types/Items/Test/TestGlyph' ? 'Test Glyph' : null);

  T('purchases: an item the table knows by game id is priced from its shop, sure', () => {
    const r = P.price({ at: 5, item: '/Lotus/StoreItems/Types/Items/Test/TestArena', via: '/Lotus/Language/CircleOfHell/BrowseCosmetics', outcome: 'done' }, table, names);
    return r.shop === 'DevilsTriad' && r.name === 'Test Arena' && r.cost === 150 && r.currency === 'Maphica' && r.sure && P.priceText(r) === '150 Maphica';
  });
  T('purchases: a syndicate pack is priced in that syndicate\'s standing, by the shop its list named', () => {
    const r = P.price({ at: 6, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' }, table, names);
    return r.shop === 'RedVeilSyndicate' && r.cost === 20000 && r.sure && P.priceText(r) === '20,000 Red Veil standing';
  });
  T('purchases: Teshin\'s pack is the Steel Path shop\'s, in Steel Essence', () => {
    const r = P.price({ at: 7, item: pack, via: '/Lotus/Language/Syndicates/TeshinHardModeVendor', outcome: 'done' }, table, names);
    return r.shop === 'SteelPath' && r.cost === 15 && r.currency === 'Steel Essence' && r.sure;
  });
  T('purchases: with no shop named, a pack sold for different prices is one of several, not guessed', () => {
    const r = P.price({ at: 8, item: pack, via: null, outcome: 'done' }, table, names);
    return r.cost === null && !r.sure && r.choices.length === 3 && P.priceText(r) === null;
  });
  T('purchases: an item matched by its game name; one not in the table keeps its id\'s words and no price', () => {
    const g = P.price({ at: 9, item: '/Lotus/StoreItems/Types/Items/Test/TestGlyph', outcome: 'done' }, table, names);
    const x = P.price({ at: 9, item: '/Lotus/StoreItems/Types/Items/Test/MysteryThing', outcome: 'done' }, table, names);
    return g.shop === 'Palladino' && g.cost === 10 && g.sure && x.cost === null && x.name === 'Mystery Thing' && x.shop === null;
  });
  T('purchases: listed newest first, each once; totals per currency count only finished purchases', () => {
    const list = [{ at: 6, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' }, { at: 6, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' },
      { at: 10, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' }, { at: 11, item: pack, via: '/Lotus/Syndicates/SteelMeridianManifest', outcome: 'unconfirmed' }];
    const a = P.priceAll(list, table, names);
    const rv = a.totals.find(t => t.shopName === 'Red Veil');
    return a.rows.length === 3 && a.rows[0].at === 11 && rv && rv.cost === 40000 && !a.totals.some(t => t.shopName === 'Steel Meridian');
  });
  T('purchases: packs opened count: six packs cost six times the price, in the totals too', () => {
    const a = P.priceAll([{ at: 12, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done', count: 6 }], table, names);
    const r = a.rows[0];
    return r.count === 6 && r.each === 20000 && r.cost === 120000 && P.priceText(r) === '120,000 Red Veil standing' && a.totals[0].cost === 120000;
  });
  T('purchases: a purchase question\'s own price wins, matched by its name, with no store item', () => {
    const a = P.priceAll([{ at: 13, item: null, name: 'Test Glyph', priceAmount: 12, priceCurrency: 'Live Heartcell', outcome: 'done', count: 1 }], table, names);
    const r = a.rows[0];
    return a.rows.length === 1 && r.name === 'Test Glyph' && r.cost === 12 && r.currency === 'Live Heartcell' && r.fromLog && r.sure && r.shop === 'Palladino';
  });
  T('purchases: with no shop table yet, purchases are still listed by name without a price', () => {
    const a = P.priceAll([{ at: 1, item: pack, outcome: 'done' }], null, null);
    return a.rows.length === 1 && a.rows[0].cost === null && a.rows[0].name === 'Random Syndicate Projection Pack' && a.totals.length === 0;
  });
  T('purchases (s59): Albrecht\'s Laboratories (Bird 3, Loid) is the Cavia shop; a shard sold in two shops is priced from it, in Cavia standing', () => {
    const t2 = { shops: Object.assign({}, table.shops, {
      EntratiLabSyndicate: { name: 'Cavia', wares: [{ name: 'Crimson Archon Shard', cost: 30000, currency: 'Standing', vendor: 'Bird 3', types: ['/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar'] }] },
      SomewhereElse: { name: 'Elsewhere', wares: [{ name: 'Crimson Archon Shard', cost: 5, currency: 'Platinum', types: ['/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar'] }] } }) };
    const r = P.price({ at: 9, item: '/Lotus/StoreItems/Types/Gameplay/NarmerSorties/ArchonCrystalAmar', via: '/Lotus/Language/EntratiLab/EntratiGeneral/EntratiLabVendor', outcome: 'done' }, t2, null);
    const loid = P.price({ at: 9, item: '/Lotus/StoreItems/Types/BoosterPacks/EntratiLabsArcanePackDuviri', via: '/Lotus/Language/Entrati/EntratiLabArcaneDistillationShop', outcome: 'done', count: 10 }, t2, null);
    return r.shop === 'EntratiLabSyndicate' && r.cost === 30000 && r.sure && P.priceText(r) === '30,000 Cavia standing' && loid.shop === 'EntratiLabSyndicate' && loid.count === 10;
  });
  T('purchases (2026-12-12): Loid\'s arcane packs are 200 Vosfor and 50,000 credits each (10 packs: 2,000 Vosfor + 500,000 credits, in the totals); his commissions are named as Voca with no price', () => {
    const t2 = { shops: Object.assign({}, table.shops, { EntratiLabSyndicate: { name: 'Cavia', wares: [] } }) };
    const a = P.priceAll([
      { at: 20, item: '/Lotus/StoreItems/Types/BoosterPacks/EntratiLabsArcanePackDuviri', via: '/Lotus/Language/Entrati/EntratiLabArcaneDistillationShop', outcome: 'done', count: 10 },
      { at: 21, item: '/Lotus/StoreItems/Types/BoosterPacks/EntratiLabsArcanePackHollvania', via: '/Lotus/Language/Entrati/EntratiLabArcaneDistillationShop', outcome: 'done', count: 1 },
      { at: 22, item: '/Lotus/Types/StoreItems/Packages/Tasks/EntratiLabs/LoidTaskC', via: '/Lotus/Language/Entrati/EntratiLabCommisions', outcome: 'done' },
      { at: 23, item: '/Lotus/StoreItems/Types/Gameplay/NarmerSorties/ArchonCrystalAmar', via: '/Lotus/Language/EntratiLab/EntratiGeneral/EntratiLabVendor', outcome: 'done' }], { shops: Object.assign({}, t2.shops, {
        EntratiLabSyndicate: { name: 'Cavia', wares: [{ name: 'Crimson Archon Shard', cost: 30000, currency: 'Standing', types: ['/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar'] }] } }) }, null);
    const [shard, voca, h, d] = a.rows;
    const tot = c => (a.totals.find(t => t.currency === c) || {}).cost;
    return d.name === 'Arcane pack: Duviri' && d.cost === 2000 && d.currency === 'Vosfor' && d.sure && P.priceText(d) === '2,000 Vosfor + 500,000 Credits' &&
      h.name === 'Arcane pack: H\u00f6llvania' && h.cost === 200 && voca.name === 'Echo Voca (Loid\'s commission)' && voca.cost === null && !voca.sure && voca.shopName === 'Cavia' &&
      tot('Vosfor') === 2200 && tot('credits') === 550000 && tot('standing') === 30000 && P.priceText(shard) === '30,000 Cavia standing';
  });
  T('purchases (2026-12-12): Dagath\'s Rakhali\'s Charge is 25,000 standing of the shop it was bought at; Garvon\'s trades are named with no price; Nightwave\'s screen is its shop', () => {
    const d = P.price({ at: 30, item: '/Lotus/StoreItems/Powersuits/Dagath/DagathHorseAugmentCard', via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' }, table, null);
    const g = P.price({ at: 31, item: '/Lotus/Types/StoreItems/Packages/Tasks/TauFornax/GarvonTaskE', via: 'Trade for Fornax Alliance Portau Cards', outcome: 'done' }, table, null);
    const nw = P.shopOf('/Lotus/Types/Game/VendorManifests/Events/RadioLegionVendorScreenLauncher', { NightwaveShop: { name: 'Nightwave Cred Offerings', wares: [] } });
    return d.name === 'Rakhali\'s Charge (Dagath)' && P.priceText(d) === '25,000 Red Veil standing' && d.sure &&
      g.name === 'Portau cards (Garvon\'s trade E)' && g.cost === null && g.shopName === 'Fornax Alliance' && nw === 'NightwaveShop';
  });
  // (2026-12-12) The game's own prices (app/data/game/vendor-prices.json, from warframe-public-export-plus), made up here.
  const game = { items: {
    '/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack': [
      { at: 'TeshinHardModeVendorManifest', items: [{ type: '/Lotus/Types/Items/MiscItems/SteelEssence', count: 15 }], limit: 25, hours: 168 },
      { at: 'RedVeilSyndicate', standing: { tag: 'RedVeilSyndicate', cost: 20000 }, rank: 2 },
      { at: 'SteelMeridianSyndicate', standing: { tag: 'SteelMeridianSyndicate', cost: 20000 }, rank: 2 }],
    '/Lotus/Types/BoosterPacks/EntratiLabsArcanePackDuviri': [{ at: 'EntratiLabsArcaneShopManifest', credits: 50000, items: [{ type: '/Lotus/Types/Items/MiscItems/DistillPoints', count: 200 }], hours: 24 }],
    '/Lotus/Types/StoreItems/Packages/Tasks/EntratiLabs/LoidTaskA': [{ at: 'EntratiLabsCommisionsManifest', random: { pick: 2, from: [
      { type: '/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabMiscItemA', min: 150, max: 200 }, { type: '/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB', min: 1, max: 1 }] }, limit: 1, hours: 8 }],
    '/Lotus/Types/Items/Test/TestArena': [{ at: 'SomeVendorManifest', items: [{ type: '/Lotus/Types/Items/Test/Maphica', count: 160 }] }],
    '/Lotus/Types/Items/Test/Rolled': [{ at: 'FishVendorManifest', platinum: { min: 5, max: 10 } }]
  } };
  const gameNames = id => ({ '/Lotus/Types/Items/Test/Maphica': 'Maphica', '/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabMiscItemA': 'Entrati Obols' })[id] || null;
  const t2 = { shops: Object.assign({}, table.shops, { EntratiLabSyndicate: { name: 'Cavia', wares: [] } }) };
  T('purchases (2026-12-12): the game\'s own price wins over the wiki\'s, and its currency is named from the game data', () => {
    const r = P.price({ at: 40, item: '/Lotus/StoreItems/Types/Items/Test/TestArena', via: '/Lotus/Language/CircleOfHell/BrowseCosmetics', outcome: 'done' }, table, gameNames, game);
    return r.fromGame && r.cost === 160 && P.priceText(r) === '160 Maphica' && r.name === 'Test Arena' && r.shop === 'DevilsTriad';
  });
  T('purchases (2026-12-12): a ware sold in several places is priced by the shop the log names (Teshin, Red Veil); with none named and the prices differing, not guessed', () => {
    const te = P.price({ at: 41, item: pack, via: '/Lotus/Language/Syndicates/TeshinHardModeVendor', outcome: 'done', count: 9 }, table, null, game);
    const rv = P.price({ at: 42, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done', count: 6 }, table, null, game);
    const no = P.price({ at: 43, item: pack, via: null, outcome: 'done' }, table, null, game);
    return te.fromGame && P.priceText(te) === '135 Steel Essence' && rv.fromGame && P.priceText(rv) === '120,000 Red Veil standing' && !no.fromGame && no.cost === null;
  });
  T('purchases (2026-12-12): Loid\'s arcane packs from the game data (two currencies, times the packs); a commission shows the list its price is picked from', () => {
    const a = P.priceAll([
      { at: 44, item: '/Lotus/StoreItems/Types/BoosterPacks/EntratiLabsArcanePackDuviri', via: '/Lotus/Language/Entrati/EntratiLabArcaneDistillationShop', outcome: 'done', count: 10 },
      { at: 45, item: '/Lotus/Types/StoreItems/Packages/Tasks/EntratiLabs/LoidTaskA', via: '/Lotus/Language/Entrati/EntratiLabCommisions', outcome: 'done' }], t2, gameNames, game);
    const [c, d] = a.rows;
    return d.fromGame && d.name === 'Arcane pack: Duviri' && P.priceText(d) === '2,000 Vosfor + 500,000 Credits' && d.shopName === 'Cavia' &&
      c.name === 'Shrill Voca (Loid\'s commission)' && c.cost === null && /^Two of 150\u2013200 Entrati Obols, 1 Zariman Misc Item B \(the vendor picks again every 8 hours\)$/.test(c.extra) &&
      a.totals.some(t => t.currency === 'Vosfor' && t.cost === 2000) && a.totals.some(t => t.currency === 'credits' && t.cost === 500000);
  });
  T('purchases (2026-12-12): a price the vendor rolls is shown as its range, not as a price', () => {
    const r = P.price({ at: 46, item: '/Lotus/StoreItems/Types/Items/Test/Rolled', outcome: 'done', count: 2 }, table, null, game);
    return r.fromGame && r.cost === null && !r.sure && r.extra === 'Between 10\u201320 Platinum';
  });
  // (2026-12-12) The inventory before and after (AlecaFrame's copies, the account history).
  const M = 60000, H = 60 * M;
  const hist = [
    { sourceTime: 1000 * M, changes: {} },
    { sourceTime: 1010 * M, changes: { 'MiscItems|/Lotus/Types/Items/MiscItems/SteelEssence': [500, 365], 'standing|RedVeilSyndicate': [200000, 80000] } },
    { sourceTime: 1020 * M, changes: { 'MiscItems|/Lotus/Types/Fornax/Signet': [300, 240], 'MiscItems|/Lotus/Types/Fornax/Fluid': [50, 35], 'MiscItems|/Lotus/Types/Fornax/Chips': [1000, 1500] } },
    { sourceTime: 1030 * M, changes: { 'standing|RedVeilSyndicate': [80000, 55078] } },
    { sourceTime: 1030 * M + 40 * H, changes: { 'MiscItems|/Lotus/Types/Items/MiscItems/SteelEssence': [365, 0] } }
  ];
  const buys = [
    { at: 1005 * M, item: pack, via: '/Lotus/Language/Syndicates/TeshinHardModeVendor', outcome: 'done', count: 9 },
    { at: 1006 * M, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done', count: 6 },
    { at: 1015 * M, item: '/Lotus/Types/StoreItems/Packages/Tasks/TauFornax/GarvonTaskA', via: 'Trade for Fornax Alliance Portau Cards', outcome: 'done' },
    { at: 1015 * M + 1, item: '/Lotus/Types/StoreItems/Packages/Tasks/TauFornax/GarvonTaskB', via: 'Trade for Fornax Alliance Portau Cards', outcome: 'done' },
    { at: 1025 * M, item: '/Lotus/StoreItems/Powersuits/Dagath/DagathHorseAugmentCard', via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done' },
    { at: 1031 * M, item: pack, via: '/Lotus/Language/Syndicates/TeshinHardModeVendor', outcome: 'done', count: 2 }];
  const fx = id => ({ '/Lotus/Types/Fornax/Signet': 'Lastbloom Signet', '/Lotus/Types/Fornax/Fluid': 'Hydraulystic Fluid' })[id] || null;
  const checked = () => { const a = P.priceAll(buys, table, fx, game); P.checkInventory(a.rows, hist, [{ startedAt: 1026 * M, endedAt: 1029 * M }]); return a.rows.slice().sort((x, y) => x.at - y.at); };
  T('purchases (2026-12-12): prices the inventory spent exactly between two near copies are confirmed', () => {
    const [te, rv] = checked();
    return te.inventory.check === 'matches' && rv.inventory.check === 'matches' && P.inventoryText(te, fx, table) === 'Your inventory agrees';
  });
  T('purchases (2026-12-12): unpriced purchases between the same two copies get what the inventory lost, as their total; gains are not costs', () => {
    const r = checked(), g = r[3];
    return r[2].inventory.seen === null && g.cost === null && g.inventory.shared && !g.inventory.rough && P.inventoryText(g, fx, table) === 'Your inventory lost 60 Lastbloom Signet, 15 Hydraulystic Fluid between two reads, with 1 other purchase (the total)';
  });
  T('purchases (2026-12-12): with a mission between the copies the inventory only agrees "near enough"; across a 40-hour gap it says nothing', () => {
    const r = checked(), d = r[4], late = r[5];
    return d.inventory.missions === 1 && d.inventory.check === 'about' && /near enough/.test(P.inventoryText(d, fx, table)) && late.inventory.check === null && P.inventoryText(late, fx, table) === '';
  });
})(window.PantheonTest);

(function (T) {
  // (wave F [34]) The vendor lists the log names when a shop loads, by their hub folder, to the shop table's entries.
  const P = window.PantheonPurchases;
  const shops = { CetusSyndicate: {}, SolarisSyndicate: {}, NightcapJournalSyndicate: {}, EntratiSyndicate: {}, Acrithis: {}, EntratiLabSyndicate: {}, KahlSyndicate: {},
    HexSyndicate: {}, ZarimanSyndicate: {}, DevilsTriad: {}, AspirantZorba: {}, Hunhow: {}, CephalonMelica: {}, SteelPath: {}, NightwaveShop: {} };
  const V = '/Lotus/Types/Game/VendorManifests/';
  T('purchases: a vendor list path names its shop by hub (Ostron, Solaris, Deimos fishers and prospectors, Kahl, the Hex, Zariman, the Tau Triad, the relay vendors); unknown lists stay unnamed', () => {
    const at = v => P.shopOf(V + v, shops);
    return at('Ostron/FishmongerVendorManifest') === 'CetusSyndicate' && at('Solaris/FishmongerVendorManifest') === 'SolarisSyndicate' && at('Deimos/FishmongerVendorManifest') === 'EntratiSyndicate'
      && at('Solaris/NightcapVendorManifest') === 'NightcapJournalSyndicate' && at('Duviri/AcrithisKullervoShopManifest') === 'Acrithis' && at('EntratiLabs/EntratiLabsArcaneShopManifest') === 'EntratiLabSyndicate'
      && at('Kahl/ChipperVendorManifest') === 'KahlSyndicate' && at('TheHex/Temple1999VendorManifest') === 'HexSyndicate' && at('Zariman/ZarimanWeaponsmithIncarnonShopManifest') === 'ZarimanSyndicate'
      && at('Tau/Prequel/RoatheHonoriaVendorManifest') === 'DevilsTriad' && at('Hubs/MelicaVendorManifest') === 'CephalonMelica' && at('Hubs/TeshinHardModeVendorManifest') === 'SteelPath'
      && at('Events/RadioLegionIntermission16VendorManifest') === 'NightwaveShop' && at('Ostron/MaskSalesmanManifest') === null && at('Solaris/DebtTokenVendorManifest') === null
      && at('FocusSchools/MaduraiVendorManifest') === null && at('Hubs/EliteAlertVendorManifest') === null && P.shopOf(V + 'Kahl/ChipperVendorManifest', {}) === null;
  });
})(window.PantheonTest);
(function (T) {
  // (2026-12-19) Credits and standing are one currency each, however a shop table or the log spells them.
  const P = window.PantheonPurchases;
  T('purchases (2026-12-19): credits are one currency however the shop table spells them: each is checked against the inventory\'s credits and they add up as one total; Standing is standing', () => {
    const t3 = { shops: {
      LibrarySyndicate: { name: 'Made Up Library', wares: [{ name: 'Made Up Scanner', cost: 5000, currency: 'credits', types: ['/Lotus/Types/Test/Scanner'] }] },
      DevilsTriad: { name: 'Made Up Triad', wares: [{ name: 'Made Up Honoria', cost: 100000, currency: 'Credits', vendor: 'Roathe', types: ['/Lotus/Types/Test/Honoria'] }] },
      EntratiLabSyndicate: { name: 'Made Up Lab', wares: [{ name: 'Made Up Shard', cost: 30000, currency: 'Standing', types: ['/Lotus/Types/Test/Shard'] }] } } };
    const a = P.priceAll([
      { at: 50, item: '/Lotus/StoreItems/Types/Test/Scanner', outcome: 'done' },
      { at: 51, item: '/Lotus/StoreItems/Types/Test/Honoria', via: '/Lotus/Language/CircleOfHell/BrowseCosmetics', outcome: 'done' },
      { at: 52, item: '/Lotus/StoreItems/Types/Test/Shard', via: '/Lotus/Language/EntratiLab/EntratiGeneral/EntratiLabVendor', outcome: 'done' },
      { at: 53, name: 'Made Up Thing', priceAmount: 700, priceCurrency: 'CREDITS', outcome: 'done' }], t3, null);
    const [log, shard, honoria, scanner] = a.rows;
    const credits = a.totals.filter(t => /^credits$/i.test(t.currency));
    return scanner.parts[0].key === 'cur:RegularCredits' && honoria.parts[0].key === 'cur:RegularCredits' && log.parts[0].key === 'cur:RegularCredits' &&
      shard.parts[0].key === 'standing|EntratiLabSyndicate' && P.priceText(shard) === '30,000 Made Up Lab standing' &&
      P.priceText(scanner) === '5,000 Credits' && P.priceText(honoria) === '100,000 Credits' && credits.length === 1 && credits[0].currency === 'credits' && credits[0].cost === 105700 &&
      P.currencyName('Credits') === 'credits' && P.currencyName('Standing') === 'standing' && P.currencyName('Vosfor') === 'Vosfor' &&
      window.PantheonGoals.currencyName('Credits') === P.currencyName('Credits');
  });
})(window.PantheonTest);
