// Tests for the engine fixes of bug hunt 2 (December 2026): Ganesha's search order (BH2-002), "Can buy now" without
// resources and consumables (BH2-004), a cut-short share code (BH2-009), mod set names (BH2-011), a shop summary that
// adds up (BH2-017) and the medallion line's wording (BH2-018). Made-up game data and a made-up account only.
'use strict';

(function (T) {
  const GD = window.PantheonGameData, SH = window.PantheonShops, O = window.PantheonOwned, ST = window.PantheonStanding, SC = window.PantheonShare;

  T('BH2-002: goal search ranks the name itself first, then names that start with the text, then a word that does, then the rest', () => {
    const rows = ['Aklex', 'Aklex Prime', 'Lex Conclave Skin', 'Ludoplex', 'Lex Prime', 'Lex', 'Plexus Thing', 'Alexandrite'].map((name, i) => ({ id: '/Lotus/Test/' + i, name, category: 'Secondary' }));
    const out = GD.rankByName(rows, 'Lex').map(r => r.name);
    const frame = GD.rankByName([{ name: 'Arcane Avalon Helmet' }, { name: 'Excalibur Prime' }, { name: 'Excalibur' }], 'excalibur').map(r => r.name);
    return out[0] === 'Lex' && out[1] === 'Lex Prime' && out[2] === 'Lex Conclave Skin' && out.indexOf('Aklex') > 2 && out.indexOf('Ludoplex') > 2 &&
      frame.join('|') === 'Excalibur|Excalibur Prime|Arcane Avalon Helmet' && GD.rankByName(rows, '').length === rows.length && rows[0].name === 'Aklex';
  });

  T('BH2-011: mod sets are named after their folder ("Ashen set"), not their file id', () => {
    const cat = GD.buildCatalogue({ ExportUpgrades: { ExportModSet: [{ uniqueName: '/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod', numUpgradesInSet: 3 }, { uniqueName: '/Lotus/Upgrades/Mods/Sets/MadeUpThing/MadeUpThingSetMod' }] } });
    const by = id => (cat.find(r => r.id === id) || {}).name;
    return by('/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod') === 'Ashen set' && by('/Lotus/Upgrades/Mods/Sets/MadeUpThing/MadeUpThingSetMod') === 'Made Up Thing set' &&
      GD.modSetName('/Lotus/Upgrades/Mods/Sets/LoneSetMod') === 'Lone set' && GD.modSetName('') === '' &&
      cat.find(r => r.id === '/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod').category === 'Mod set';
  });

  T('BH2-009: a share code with the right start but parts missing is called incomplete, not "not a share code"', () => {
    const code = SC.encode('W', { name: 'Test', weapon: '/Lotus/Weapons/Tenno/Rifle/Braton', mods: [] });
    const cut = SC.decode(code.slice(0, 20)), junk = SC.decode('PAN1.W.@@@@'), other = SC.decode('HELLO.W.abc.12345678');
    return code.length > 20 && !cut.ok && /incomplete/.test(cut.error) && !junk.ok && /incomplete/.test(junk.error) && !other.ok && /not a Pantheon share code/.test(other.error) && SC.decode(code).ok;
  });

  // A small shop: a glyph (a thing to own), a trap filed under consumables, Kuva filed under resources.
  const CONFIG = { dailyCap: { base: 16000, perMasteryRank: 500, resetHourUtc: 0 }, rankMaxStanding: { 0: 5000, 1: 22000, 2: 44000, 3: 70000, 4: 99000, 5: 132000 }, rankMinStanding: { 0: -5000 },
    factions: [{ group: 'Hub factions', name: 'Made Up Faction', tag: 'MadeUpTag', daily: 'DailyAffiliationMadeUp', maxRank: 5, items: [] }] };
  const INV = { PlayerLevel: 10, RegularCredits: 1000, Affiliations: [{ Tag: 'MadeUpTag', Standing: 80000, Title: 3 }], MiscItems: [], Suits: [] };
  const shopCtx = () => ({ owned: O.index(INV, CONFIG), traits: O.traits({}, []), config: CONFIG, now: Date.UTC(2026, 10, 27, 15),
    report: ST.report(INV, CONFIG, { now: Date.UTC(2026, 10, 27, 15), snapshotAt: Date.UTC(2026, 10, 27, 14) }), rot: null,
    table: SH.prepare({ shops: { MadeUpTag: { name: 'Made Up Faction', vendors: [], wares: [
      { name: 'Made Up Glyph', cost: 100, currency: 'standing', cat: 'appearance', types: ['/Lotus/Types/StoreItems/AvatarImages/MadeUpGlyph'] },
      { name: 'Made Up Trap x 10', cost: 100, currency: 'standing', cat: 'consumables', types: ['/Lotus/Types/Restoratives/MadeUpTrap'] },
      { name: '1,000 Made Up Kuva', cost: 100, currency: 'standing', cat: 'resources', types: ['/Lotus/Types/Items/MiscItems/MadeUpKuva'] },
      { name: 'Made Up Scene', currency: 'standing', cat: 'decorations', types: ['/Lotus/Types/Items/ShipDecos/MadeUpScene'] }
    ] } } }) });

  T('BH2-004: "Can buy now" leaves out wares the shop table files under resources or consumables', () => {
    const can = SH.canBuyNow(shopCtx(), null).map(x => x.tile.ware.name);
    return can.indexOf('Made Up Glyph') >= 0 && can.indexOf('Made Up Trap x 10') < 0 && can.indexOf('1,000 Made Up Kuva') < 0;
  });

  T('BH2-017: a shop\'s totals count the wares you lack that have no known price, so the summary adds up', () => {
    const c = shopCtx(), list = SH.tiles('MadeUpTag', c), tot = SH.totals(list);
    return tot.unpriced === 1 && tot.wares === 3 && tot.costs.length === 1 && tot.costs[0].cost === 300;
  });

  T('BH2-018: the medallion line has no brackets inside brackets, and says "today" only when no rank-up stops it first', () => {
    const DOG = '/Lotus/Types/Items/SyndicateDogTags/';
    const config = { dailyCap: { base: 16000, perMasteryRank: 500, resetHourUtc: 0 }, rankMaxStanding: { 0: 5000, 1: 22000, 2: 44000, 3: 70000, 4: 99000, 5: 132000 }, rankMinStanding: { 0: -5000 },
      medallionTiers: [{ suffix: 'RareDogTag', tier: 'Rare', standing: 5000 }],
      factions: [{ group: 'Relay syndicates', name: 'Made Up One', tag: 'OneTag', daily: 'DailyAffiliation', maxRank: 5, medallions: 'MadeUpOne' },
        { group: 'Relay syndicates', name: 'Made Up Two', tag: 'TwoTag', daily: 'DailyAffiliation', maxRank: 5, medallions: 'MadeUpTwo' }] };
    // One: rank 5, 2,000 from the top, one Rare medallion (5,000). Two: rank 2 with 70 Rare medallions (350,000), more than the whole way up.
    const inv = { PlayerLevel: 10, Affiliations: [{ Tag: 'OneTag', Standing: 370000, Title: 5 }, { Tag: 'TwoTag', Standing: 60000, Title: 2 }],
      MiscItems: [{ ItemType: DOG + 'MadeUpOneRareDogTag', ItemCount: 1 }, { ItemType: DOG + 'MadeUpTwoRareDogTag', ItemCount: 70 }] };
    const tips = ST.report(inv, config, { now: Date.UTC(2026, 10, 27, 15), snapshotAt: Date.UTC(2026, 10, 27, 14) }).tips;
    const one = tips.find(t => t.kind === 'covered' && /^Made Up One/.test(t.text)), two = tips.find(t => t.kind === 'covered' && /^Made Up Two/.test(t.text));
    const nested = t => /\([^)]*\(/.test(t);
    return !!one && !!two && one.text === 'Made Up One: your trade-ins cover the last 2,000 to max, 2.5x over. Medallions skip the daily limit, so it can all go in today.' &&
      !/today|right away/.test(two.text) && /Medallions skip the daily limit\.$/.test(two.text) && !nested(one.text) && !nested(two.text) &&
      tips.some(t => t.kind === 'rank' && /^Made Up Two: only/.test(t.text));
  });
})(window.PantheonTest);
