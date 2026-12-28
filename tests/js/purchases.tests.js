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
  T('purchases: a gift counts with its number and the price of one, and says that it is a gift', () => {
    const a = P.priceAll([{ at: 14, item: null, name: 'Test Hat', priceAmount: 20, priceCurrency: 'Platinum', outcome: 'done', count: 3, gift: true }], table, names), r = P.assign(a, {}).rows[0];
    return r.gift && r.count === 3 && r.cost === 60 && r.match.state === 'matched' && a.totals.length === 1 && a.totals[0].cost === 60;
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
  T('purchases (2026-12-27): a ware bought from Natahgasa names Natahgasa, and another shop\'s price for the same ware is not taken for theirs', () => {
    const via = '/Lotus/Language/Iceblade/PraghasaVendor', at = item => P.price({ at: 44, item, via, vendor: null, outcome: 'done' }, table, names, game);
    const arena = at('/Lotus/StoreItems/Types/Items/Test/TestArena'), glyph = at('/Lotus/StoreItems/Types/Items/Test/TestGlyph');
    return [arena, glyph].every(r => r.seller === 'Natahgasa' && r.shopName === 'Natahgasa' && r.shop === null && r.cost === null && !r.sure && !r.choices.length) && glyph.name === 'Test Glyph';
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
(function (T) {
  // (2026-12-25, the owner: "another data source to check purchases against to properly assign expenditures to items")
  // Every source laid beside each purchase (assign). Made-up shops, wares, prices and times.
  const P = window.PantheonPurchases, M = 60000, S = '/Lotus/StoreItems/Types/Test/', I = '/Lotus/Types/Test/', C = 'MiscItems|/Lotus/Types/Test/Cur/';
  const table = { shops: {
    One: { name: 'Shop One', wares: [{ name: 'Lamp', cost: 150, currency: 'Red Token', types: [I + 'Lamp'] }, { name: 'Two Prices', cost: 10, currency: 'Red Token', types: [I + 'Two'] }] },
    Other: { name: 'Shop Other', wares: [{ name: 'Two Prices', cost: 25, currency: 'Blue Token', types: [I + 'Two'] }] },
    RedVeilSyndicate: { name: 'Red Veil', wares: [{ name: 'Badge', cost: 500, currency: 'standing', types: [I + 'Badge'] }] },
    SteelMeridianSyndicate: { name: 'Steel Meridian', wares: [{ name: 'Badge', cost: 500, currency: 'standing', types: [I + 'Badge'] }] } } };
  const game = { items: {
    [I + 'Pair']: [{ at: 'PairManifest', credits: 1000, items: [{ type: '/Lotus/Types/Test/Cur/BlueToken', count: 20 }] }],
    [I + 'Once']: [{ at: 'OnceManifest', limit: 1, items: [{ type: '/Lotus/Types/Test/Cur/BlueToken', count: 9 }] }],
    [I + 'Rolled']: [{ at: 'RollManifest', random: { pick: 2, from: [{ type: '/Lotus/Types/Test/Cur/RedToken', min: 10, max: 20 }, { type: '/Lotus/Types/Test/Cur/BlueToken', min: 100, max: 200 }, { type: '/Lotus/Types/Test/Cur/GreenToken', min: 1, max: 5 }] }, hours: 8 }] } };
  const names = id => ({ '/Lotus/Types/Test/Cur/RedToken': 'Red Token', '/Lotus/Types/Test/Cur/BlueToken': 'Blue Token', '/Lotus/Types/Test/Cur/GreenToken': 'Green Token' })[id] || null;
  const bought = (item, at, more) => Object.assign({ at, item: S + item, outcome: 'done', count: 1 }, more || {});
  // A kept row with one purchase's panel: cost as [[amount, currency], ...].
  const panel = (item, at, costs, more) => ({ vendor: 'A Vendor', item, costs: [], uncertain: true, times: [], buys: [Object.assign({ at, item: S + item, read: true, clear: true, qty: 1, costs: costs.map(c => ({ amount: c[0], currency: c[1] })) }, more || {})] });
  const run = (list, vendorRows, history, missions) => P.assign(P.priceAll(list, table, names, game), { vendorRows, history: history || [], missions: missions || [], nameOf: names, table });
  const copies = changes => [{ sourceTime: 1, changes: {} }, { sourceTime: 60 * M, changes }];
  const state = r => r.match.state + ':' + r.match.by.join('+') + (r.match.why ? '(' + r.match.why + ')' : '') + ' ' + P.priceText(r);
  const is = (r, want) => { const got = state(r); if (got !== want && typeof console !== 'undefined') console.log('   got ' + got + ' for ' + want); return got === want; };

  T('purchases (2026-12-25): a price read on the panel, or something the inventory lost, makes no spending without a purchase in the log', () => {
    const none = run([], [panel('Lamp', 5 * M, [[150, 'Red Token']])], copies({ [C + 'RedToken']: [500, 350] }));
    const open = run([bought('Lamp', 5 * M, { outcome: 'unconfirmed' })], [panel('Lamp', 5 * M, [[150, 'Red Token']])]);
    return none.rows.length === 0 && none.totals.length === 0 && open.totals.length === 0 && open.unmatched === 0 && open.rows[0].match.state === 'unconfirmed';
  });
  T('purchases (2026-12-25): the panel and the price list agree: matched by both; a ware no list has is priced by its panel, only when read surely', () => {
    const a = run([bought('Lamp', 5 * M), bought('New', 6 * M), bought('Odd', 7 * M)], [panel('Lamp', 5 * M + 200, [[150, 'Red Token']]), panel('New', 6 * M, [[7, 'Green Token'], [5000, 'Credits']]), panel('Odd', 7 * M, [[9, 'Green Token']], { clear: false })]);
    const [odd, fresh, lamp] = a.rows;
    return is(lamp, 'matched:table+screen 150 Red Token') && is(fresh, 'matched:screen 7 Green Token + 5,000 Credits') && is(odd, 'unmatched:(unsure) null') && a.unmatched === 1 &&
      a.totals.length === 3 && /not surely/.test(P.matchText(odd)) && a.totals.find(t => t.currency === 'Green Token').cost === 7;
  });
  T('purchases (2026-12-25): the panel and the price list disagree: not matched, in no sum, both prices said; the inventory decides when it bears one out', () => {
    const list = [bought('Lamp', 5 * M)], rows = [panel('Lamp', 5 * M, [[120, 'Red Token']])];
    const a = run(list, rows), b = run(list, rows, copies({ [C + 'RedToken']: [500, 380] })), c = run(list, rows, copies({ [C + 'RedToken']: [500, 400] }));
    return is(a.rows[0], 'unmatched:(differ) null') && a.totals.length === 0 && P.matchText(a.rows[0]) === 'Not matched: the shop\'s panel showed 120 Red Token, the price list says 150 Red Token' &&
      is(b.rows[0], 'matched:screen+inventory 120 Red Token') && is(c.rows[0], 'unmatched:(differ) null');
  });
  T('purchases (2026-12-27): a price list out of date: two visits whose panels say the same other price outweigh it; one visit, or a price the reader can have misread twice, does not', () => {
    const twice = (cost, apart) => run([bought('Lamp', 5 * M), bought('Lamp', (5 + apart) * M)], [panel('Lamp', 5 * M, [[cost, 'Red Token']]), panel('Lamp', (5 + apart) * M, [[cost, 'Red Token']])]).rows;
    return twice(120, 90).every(r => is(r, 'matched:screen 120 Red Token')) && [twice(120, 10), twice(50, 90), twice(130, 90)].every(rows => rows.every(r => is(r, 'unmatched:(differ) null')));
  });
  T('purchases (2026-12-25): several wares bought seconds apart each keep their own panel; the same ware twice uses two panels', () => {
    const a = run([bought('A', 5 * M), bought('B', 5 * M + 3000), bought('A', 5 * M + 6000)], [panel('B', 5 * M + 3100, [[2, 'Blue Token']]), panel('A', 5 * M + 100, [[1, 'Red Token']]), panel('A', 5 * M + 6100, [[3, 'Red Token']])]);
    return is(a.rows[2], 'matched:screen 1 Red Token') && is(a.rows[1], 'matched:screen 2 Blue Token') && is(a.rows[0], 'matched:screen 3 Red Token');
  });
  T('purchases (2026-12-25): a quantity: the list says whether the panel\'s price is for one or for all; in no list it is for all, as on the real panels, unless the inventory or other purchases say it is for one', () => {
    const all = run([bought('Lamp', 5 * M)], [panel('Lamp', 5 * M, [[450, 'Red Token']], { qty: 3 })]).rows[0], each = run([bought('Lamp', 5 * M)], [panel('Lamp', 5 * M, [[150, 'Red Token']], { qty: 3 })]).rows[0];
    const unread = run([bought('Lamp', 5 * M)], [panel('Lamp', 5 * M, [[450, 'Red Token']], { qty: 0 })]).rows[0];
    const open = [bought('New', 5 * M)], rows = [panel('New', 5 * M, [[4, 'Blue Token']], { qty: 5 })];
    return is(all, 'matched:table+screen 450 Red Token') && all.count === 3 && all.each === 150 && is(each, 'matched:table+screen 450 Red Token') && unread.count === 3 && is(unread, 'matched:table+screen 450 Red Token') &&
      is(run(open, rows).rows[0], 'matched:screen 4 Blue Token') && run(open, rows).rows[0].count === 5 && is(run(open.concat(bought('Lamp', 7 * M)), rows.concat(panel('Lamp', 7 * M, [[150, 'Red Token']], { qty: 3 }))).rows[1], 'unmatched:(quantity) null') && is(run(open, rows, copies({ [C + 'BlueToken']: [50, 30] })).rows[0], 'matched:screen+inventory 20 Blue Token');
  });
  T('purchases (2026-12-25): packs counted by their cards: the panel\'s price for all of them, or for one, both fit', () => {
    const list = [bought('Pair', 5 * M, { count: 10 })];
    const all = run(list, [panel('Pair', 5 * M, [[200, 'Blue Token'], [10000, 'Credits']])]).rows[0], one = run(list, [panel('Pair', 5 * M, [[1000, 'Credits'], [20, 'Blue Token']])]).rows[0];
    return is(all, 'matched:game+screen 200 Blue Token + 10,000 Credits') && is(one, 'matched:game+screen 200 Blue Token + 10,000 Credits') && all.count === 10;
  });
  T('purchases (2026-12-25): several currencies must all agree: one missing on the panel is no match', () => {
    const r = run([bought('Pair', 5 * M)], [panel('Pair', 5 * M, [[20, 'Blue Token']])]).rows[0];
    const soft = run([bought('Pair', 5 * M)], [panel('Pair', 5 * M, [[20, 'Blue Token']], { clear: false })]).rows[0];
    return is(r, 'unmatched:(differ) null') && is(soft, 'unmatched:(unsure) null');
  });
  T('purchases (2026-12-25): a price the vendor picks from a list is taken from the panel only when it can be one: the right number of currencies, each in its range', () => {
    const at = costs => run([bought('Rolled', 5 * M)], [panel('Rolled', 5 * M, costs)]).rows[0];
    return is(at([[12, 'Red Token'], [150, 'Blue Token']]), 'matched:game+screen 12 Red Token + 150 Blue Token') && is(at([[12, 'Red Token']]), 'unmatched:(differ) null') && is(at([[12, 'Red Token'], [15, 'Blue Token']]), 'unmatched:(differ) null') &&
      is(run([bought('Rolled', 5 * M)], []).rows[0], 'unmatched:(none) null');
  });
  T('purchases (2026-12-25): one of several prices is settled by the panel, even an unsure one that fits just one of them, or by the inventory; standing is told apart by its syndicate', () => {
    const list = [bought('Two', 5 * M)], badge = [bought('Badge', 5 * M)];
    return is(run(list, []).rows[0], 'unmatched:(several) null') && is(run(list, [panel('Two', 5 * M, [[25, 'Blue Token']], { clear: false })]).rows[0], 'matched:table+screen 25 Blue Token') && run(list, [panel('Two', 5 * M, [[25, 'Blue Token']])]).rows[0].shopName === 'Shop Other' &&
      is(run(list, [], copies({ [C + 'RedToken']: [40, 30] })).rows[0], 'matched:table+inventory 10 Red Token') &&
      is(run(badge, [panel('Badge', 5 * M, [[500, 'Standing']])]).rows[0], 'unmatched:(several) null') && is(run(badge, [], copies({ 'standing|RedVeilSyndicate': [900, 400] })).rows[0], 'matched:table+inventory 500 Red Veil standing');
  });
  T('purchases (2026-12-25): what the inventory lost is shared out only when one way of doing it fits, with no mission in between', () => {
    const list = [bought('Two', 5 * M), bought('Lamp', 6 * M)], rows = [panel('Lamp', 6 * M, [[120, 'Red Token']])], lost = copies({ [C + 'RedToken']: [500, 370] });
    const one = run(list, rows, lost), mission = run(list, rows, lost, [{ startedAt: 10 * M, endedAt: 20 * M }]);
    const same = run([bought('Two', 5 * M), bought('Two', 6 * M)], [], copies({ [C + 'RedToken']: [500, 490], [C + 'BlueToken']: [50, 25] }));
    return is(one.rows[1], 'matched:table+inventory 10 Red Token') && is(one.rows[0], 'matched:screen+inventory 120 Red Token') && mission.unmatched === 2 && same.unmatched === 2;
  });
  T('purchases (2026-12-25): a listed price alone is never counted: the number is not known, or nothing bears it out; what the inventory lost settles both', () => {
    const list = [bought('Lamp', 5 * M)], red = (was, now, more) => copies(Object.assign({ [C + 'RedToken']: [was, now] }, more || {})), at = h => run(list, [], h);
    const three = at(red(900, 450, { ['MiscItems|' + I + 'Lamp']: [1, 4] })).rows[0], alone = at([]), pack = run([bought('Pair', 5 * M, { count: 10 })], []).rows[0], once = run([bought('Once', 5 * M)], []).rows[0];
    return is(alone.rows[0], 'unmatched:(count) null') && alone.totals.length === 0 && alone.unmatched === 1 && P.matchText(alone.rows[0]) === 'Quantity not known: 150 Red Token for one' &&
      is(pack, 'unmatched:(list) null') && is(once, 'unmatched:(list) null') && is(at(red(900, 750)).rows[0], 'matched:table+inventory 150 Red Token') &&
      is(three, 'matched:table+inventory 450 Red Token') && three.count === 3 && is(at(red(900, 450)).rows[0], 'unmatched:(count) null') && is(at(red(900, 733)).rows[0], 'unmatched:(count) null');
  });
  T('purchases (2026-12-25): a quantity panel whose number was not read, a ware in no list: open, until what came in says how many', () => {
    const list = [bought('New', 5 * M)], rows = [panel('New', 5 * M, [[60, 'Blue Token']], { qty: 0 })], three = run(list, rows, copies({ [C + 'BlueToken']: [90, 30], ['MiscItems|' + I + 'New']: [0, 3] })).rows[0];
    return is(run(list, rows).rows[0], 'unmatched:(count) null') && is(run(list, rows, copies({ [C + 'BlueToken']: [90, 30] })).rows[0], 'unmatched:(count) null') && is(three, 'matched:screen+inventory 60 Blue Token') && three.count === 3;
  });
  T('purchases (2026-12-25): what the player says was paid counts, over every other source, for that purchase alone', () => {
    const list = [bought('Lamp', 5 * M), bought('Lamp', 9 * M)], fix = [{ at: 5 * M, item: S + 'Lamp', count: 2, costs: [{ currency: 'Red Token', amount: 300 }, { currency: 'Credits', amount: 50 }] }];
    const a = P.assign(P.priceAll(list, table, names, game), { corrections: fix, nameOf: names, table });
    return is(a.rows[1], 'matched:you 300 Red Token + 50 Credits') && a.rows[1].count === 2 && P.matchText(a.rows[1]) === 'Set by you' && is(a.rows[0], 'unmatched:(count) null') && a.totals.length === 2 && P.idOf(list[0]) === 5 * M + '|' + S + 'Lamp';
  });
  T('purchases (2026-12-25): a panel not read takes the price read for that ware in the same visit, once the inventory says how many, not one from days before or one that changed; rows kept before this version count the same way', () => {
    const row = (times, more) => Object.assign({ vendor: 'A Vendor', item: 'New', uncertain: false, changed: false, costs: [{ amount: 7, currency: 'Green Token' }], times, buys: [{ at: 60 * M, item: S + 'New', read: false, clear: false, qty: 1, costs: [] }] }, more || {});
    const at = r => run([bought('New', 60 * M)], [r]).rows[0], old = row([58 * M], { boughtAt: [60 * M + 900] }); delete old.buys;
    return is(at(row([50 * M])), 'unmatched:(count) null') && is(run([bought('New', 60 * M)], [row([50 * M])], [{ sourceTime: 1, changes: {} }, { sourceTime: 70 * M, changes: { [C + 'GreenToken']: [9, 2] } }]).rows[0], 'matched:screen+inventory 7 Green Token') && is(at(row([-3 * 24 * 60 * M])), 'unmatched:(none) null') && is(at(row([50 * M], { changed: true })), 'unmatched:(none) null') && is(at(old), 'unmatched:(count) null');
  });
  // (2026-12-26, a real evening, amounts made up) A panel's price beside an icon only: the amount without its currency.
  T('purchases (2026-12-26): an amount read beside an icon takes its currency from the one list that has it; in no list it is what the inventory lost, when only one currency lost just that; else it is not matched', () => {
    const via = { via: '/Lotus/Syndicates/RedVeilManifest' }, icon = (item, n, more) => [panel(item, 5 * M, [[n, null]], Object.assign({ clear: false }, more || {}))];
    const badge = run([bought('Badge', 5 * M, via)], icon('Badge', 500)).rows[0], other = run([bought('Badge', 5 * M, via)], icon('Badge', 650)).rows[0], lamp = run([bought('Lamp', 5 * M)], icon('Lamp', 150)).rows[0];
    const at = h => run([bought('Bundle', 5 * M)], icon('Bundle', 120), h).rows[0], open = at([]);
    return is(badge, 'matched:table+screen 500 Red Veil standing') && other.match.state === 'unmatched' && lamp.match.state === 'unmatched' &&
      is(open, 'unmatched:(icon) null') && P.matchText(open) === 'Not matched: the shop\'s panel showed 120, in a currency Pantheon could not tell' &&
      is(at(copies({ 'cur:PremiumCredits': [900, 780] })), 'matched:screen+inventory 120 Platinum') && is(at(copies({ 'cur:RegularCredits': [900, 780] })), 'matched:screen+inventory 120 Credits') &&
      is(at(copies({ 'cur:PremiumCredits': [900, 780], 'cur:RegularCredits': [900, 780] })), 'unmatched:(icon) null') && is(at(copies({ 'cur:PremiumCredits': [900, 700] })), 'unmatched:(icon) null');
  });
  T('purchases (2026-12-26): with missions between the copies, Platinum gone settles the one purchase that can have cost it, and only then', () => {
    const icon = panel('Bundle', 5 * M, [[120, null]], { clear: false }), mission = [{ startedAt: 10 * M, endedAt: 20 * M }], one = bought('Bundle', 5 * M);
    const at = (lost, list, m) => run(list || [one], [icon], copies(Object.assign({ 'cur:RegularCredits': [900, 5000] }, lost)), m || mission).rows.find(r => /Bundle/.test(r.item));
    const plat = { 'cur:PremiumCredits': [900, 780] };
    const noCount = panel('Bundle', 5 * M, [[120, null]], { clear: false, qty: 0 });
    return is(run([one], [noCount], copies({ 'cur:PremiumCredits': [900, 780] }), mission).rows[0], 'matched:screen+inventory 120 Platinum') &&
      is(at(plat), 'matched:screen+inventory 120 Platinum') && is(at({ 'cur:PremiumCredits': [900, 700] }), 'unmatched:(icon) null') && is(at({}), 'unmatched:(icon) null') &&
      is(at({ 'cur:RegularCredits': [900, 780] }), 'unmatched:(icon) null') && is(at(plat, [one, bought('Mystery', 6 * M)]), 'unmatched:(icon) null');
  });
  T('purchases (2026-12-25): the price in the game\'s own question outweighs a panel', () => {
    const r = run([{ at: 5 * M, item: null, name: 'Lamp', priceAmount: 12, priceCurrency: 'Blue Token', outcome: 'done', count: 1 }], [{ vendor: 'A', item: 'Lamp', costs: [{ amount: 99, currency: 'Red Token' }], times: [5 * M], boughtAt: [5 * M] }]).rows[0];
    return is(r, 'matched:log 12 Blue Token');
  });
})(window.PantheonTest);
