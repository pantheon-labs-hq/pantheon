// Tests for the identity layer (app/js/engine/codex.js, index plan step 4b): one plain id, one name key, one base
// rule, and what a page shows for a thing it does not know. Made-up ids and names only.
'use strict';
(function (T) {
  const C = window.PantheonCodex;
  T('Codex ids: the shop forms fold to the plain id, both ways; anything that is not text is no id', () =>
    C.idOf('/Lotus/StoreItems/Weapons/Tenno/Rifle/MadeRifle') === '/Lotus/Weapons/Tenno/Rifle/MadeRifle' &&
    C.idOf('/Lotus/Types/StoreItems/Packages/MadeTask') === '/Lotus/Types/StoreItems/Packages/MadeTask' && C.looseIdOf('/Lotus/Types/StoreItems/Boosters/MadeBooster') === '/Lotus/Types/Boosters/MadeBooster' &&
    C.looseIdOf('/Lotus/StoreItems/A') === '/Lotus/A' && C.idOf('/Lotus/X/Lotus/StoreItems/Y') === '/Lotus/X/Lotus/StoreItems/Y' &&
    C.idOf('/Lotus/Weapons/Tenno/Rifle/MadeRifle') === '/Lotus/Weapons/Tenno/Rifle/MadeRifle' && C.idOf('  /Lotus/StoreItems/X  ') === '/Lotus/X' &&
    C.storeIdOf('/Lotus/Weapons/X') === '/Lotus/StoreItems/Weapons/X' && C.storeIdOf('/Lotus/StoreItems/Weapons/X') === '/Lotus/StoreItems/Weapons/X' && C.storeIdOf('SolNode1') === 'SolNode1' &&
    C.sameId('/Lotus/StoreItems/A/B', '/Lotus/A/B') && !C.sameId('', '') && !C.sameId(null, undefined) &&
    [null, undefined, 5, NaN, {}, [], () => 1, true].every(v => typeof C.idOf(v) === 'string' && typeof C.looseIdOf(v) === 'string' && typeof C.storeIdOf(v) === 'string') && C.idOf({}) === '' && C.idOf(12) === '12');
  T('Codex names: one key, accents folded, case and marks dropped; anything odd is the empty key', () =>
    C.nameKey('Mímir') === 'mimir' && C.nameKey('MIMIR!') === 'mimir' && C.nameKey("Kahl's Garrison") === 'kahlsgarrison' && C.nameKey('Éclair Prime') === 'eclairprime' &&
    C.sameName('Ash Prime', 'ash-prime') && !C.sameName('', '') && C.nameKey(null) === '' && C.nameKey({}) === '' && C.nameKey(42) === '42' && C.nameKey('日本') === '' &&
    C.tidyName('<ARCHWING> Odonata   Prime ') === 'Odonata Prime' && C.tidyName(undefined) === '');
  T('Codex base: DE\'s parentName first, else one rule on the name; a leading word only off when what is left is known', () => {
    const names = { '/Lotus/Powersuits/Made/Made': 'Made' }, nameOf = id => names[id] || '', known = new Set(['Boltor', 'Lacera', 'Braton']);
    const exists = n => known.has(n);
    return C.baseOf({ name: 'Made Prime', parentName: '/Lotus/Powersuits/Made/Made' }, { nameOf }) === 'Made' &&
      C.baseOf({ name: 'Made Prime', entry: { parentName: '/Lotus/Nope' } }, { nameOf }) === 'Made' &&
      C.baseOf('Braton Vandal') === 'Braton' && C.baseOf('Excalibur Umbra') === 'Excalibur' && C.baseOf('Braton Prime') === 'Braton' && C.baseOf('<ARCHWING> Odonata Prime') === 'Odonata' &&
      C.baseOf('Telos Boltor', { exists }) === 'Boltor' && C.baseOf('Kuva Bramma', { exists }) === 'Kuva Bramma' && C.baseOf('Ceti Lacera') === 'Lacera' && C.baseOf('MK1-Braton') === 'Braton' &&
      C.baseOf('Dex Pixia') === 'Dex Pixia' && C.baseOf('Dex Pixia Prime') === 'Dex Pixia' && C.baseOf('Kuva') === 'Kuva' &&
      C.baseOf(null) === '' && C.baseOf({}) === '' && C.baseOf(7) === '7' && C.baseOf({ name: 'X', parentName: 'y' }, { nameOf: () => { throw new Error('bad'); } }) === 'X' &&
      C.baseOf('Telos Boltor', { exists: () => { throw new Error('bad'); } }) === 'Telos Boltor';
  });
  T('Codex frame base: one trailing Prime or Umbra off, as the frame pages had it; anything odd is empty', () =>
    C.frameBaseOf('Excalibur Umbra') === 'Excalibur' && C.frameBaseOf('Ash Prime') === 'Ash' && C.frameBaseOf('Ash') === 'Ash' && C.frameBaseOf('Braton Vandal') === 'Braton Vandal' &&
    C.frameBaseOf(null) === '' && C.frameBaseOf({}) === '' && C.frameBaseOf('Primed Ash') === 'Primed Ash');
  T('Codex display: a known name as it is; an unknown thing or a raw path reads "Unknown item", the raw id kept aside', () => {
    const a = C.display('/Lotus/X/MadeThing', 'Made Thing'), b = C.display('/Lotus/X/NewThing', ''), c = C.display('/Lotus/X/Y', '/Lotus/X/Y'), d = C.display(undefined, undefined);
    return a.name === 'Made Thing' && a.known && b.name === 'Unknown item' && !b.known && b.raw === '/Lotus/X/NewThing' && c.name === 'Unknown item' && d.name === 'Unknown item' && d.raw === '';
  });
  T('Codex compat: DE\'s compatName taken apart once (kind, class, the one thing an augment is for), spaces trimmed; odd input gives nulls', () => {
    const ids = { madeframe: '/Lotus/StoreItems/Powersuits/Made/Made' }, idByName = n => ids[C.nameKey(n)] || null;
    const a = C.compatOf({ type: ' PRIMARY ', compatName: ' Rifle ' }, { idByName }), b = C.compatOf({ type: 'WARFRAME', compatName: 'Made Frame' }, { idByName });
    const c = C.compatOf({ type: 'WARFRAME', compatName: 'WARFRAME' }), d = C.compatOf(null), e = C.compatOf({ compatName: 'X' }, { idByName: () => { throw new Error('bad'); } });
    return a.kind === 'PRIMARY' && a.class === 'Rifle' && a.itemId === null && a.raw === 'Rifle' &&
      b.itemId === '/Lotus/Powersuits/Made/Made' && b.class === null && b.raw === 'Made Frame' && c.class === 'WARFRAME' && c.itemId === null &&
      d.kind === null && d.class === null && d.itemId === null && d.raw === null && e.class === 'X' && e.itemId === null && C.compatOf(5).raw === null;
  });
  T('Codex aliases: names DE leaves out, by id (either form) and back by name; a bad table or entry is skipped, never a throw', () => {
    const n = C.setAliases({ aliases: { '/Lotus/StoreItems/X/MadeThing': { names: ['Made Thing', 'Mádé Other'], source: 'made up' }, '/Lotus/X/NoNames': { names: [] }, '/Lotus/X/Bad': null, '': { names: ['Empty'] } } });
    const ok = n === 1 && C.aliasName('/Lotus/X/MadeThing') === 'Made Thing' && C.aliasName('/Lotus/StoreItems/X/MadeThing') === 'Made Thing' &&
      C.aliasesOf('/Lotus/X/MadeThing').length === 2 && C.idByName('made other') === '/Lotus/X/MadeThing' && C.idByName('nothing') === null &&
      C.aliasName('/Lotus/X/NoNames') === null && C.aliasName(null) === null && C.aliasesOf({}).length === 0 &&
      C.setAliases(null) === 0 && C.setAliases('junk') === 0 && C.aliasName('/Lotus/X/MadeThing') === null;
    if (typeof window.PantheonTestAliases === 'function') window.PantheonTestAliases();   // the real list back for the tests after
    return ok;
  });
  T('Codex aliases: the shipped list reads (every entry a name and a source), with the things DE does not list and the log codes', () => {
    const n = typeof window.PantheonTestAliases === 'function' ? window.PantheonTestAliases() : 0, u = C.unlisted();
    return n >= 80 && u.length >= 30 && u.every(r => /^\/Lotus\//.test(r.id) && r.name && r.category) && u.some(r => r.category === 'Peely Pix') &&
      C.aliasName('/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon') === 'Vinquibus (melee)' &&
      JSON.stringify(C.wikiOnly()) === JSON.stringify([{ id: '/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon', name: 'Vinquibus (melee)', productCategory: 'Melee' }]) && C.aliasName('TscVulchie') === 'Fornax Vulchie' &&
      C.aliasesOf('/Lotus/StoreItems/Types/BoosterPacks/RandomSyndicateProjectionPack')[0] === 'Relic Pack';
  });
  T('Catalogue build (resilience): a null, a number, a list or an entry with an odd id in a game-data list is skipped and counted; the rest is built; odd files give an empty catalogue', () => {
    const G = window.PantheonGameData;
    const rows = G.buildCatalogue({ ExportWeapons: { ExportWeapons: [null, 7, [], { uniqueName: 42, name: 'Bad' }, { uniqueName: '/Lotus/Weapons/Made/MadeRifle', name: 'Made Rifle', productCategory: 'LongGuns' }, 'text'] },
      ExportNightwave: { ExportNightwave: { challenges: [null, { uniqueName: 5 }, { uniqueName: '/Lotus/Types/Challenges/Made', name: 9 }] } } });
    const r = G.buildReport();
    const odd = [null, undefined, 5, 'x', [], { ExportWeapons: null }, { ExportWeapons: { ExportWeapons: 'no' } }].every(f => Array.isArray(G.buildCatalogue(f)) && G.buildReport().skipped === 0);
    return rows.length === 2 && rows.some(x => x.name === 'Made Rifle' && x.category === 'Primary') && rows.some(x => x.name === '9') && r.skipped === 5 && r.reasons.length === 5 &&
      /ExportWeapons\/ExportWeapons\[0\]: not an entry/.test(r.reasons[0]) && /id is not text/.test(r.reasons[3]) && odd;
  });
  T('Catalogue merge (normalise B): export, then the wiki for gaps only (a differing name kept aside), then corrections win, hide or list the unknown; sorted by id, the same bytes twice', () => {
    const G = window.PantheonGameData;
    const files = { ExportWeapons: { ExportWeapons: [
      { uniqueName: '/Lotus/Weapons/Made/Zeta', name: 'Zeta Rifle', productCategory: 'LongGuns' },
      { uniqueName: '/Lotus/Weapons/Made/AlphaThingNoName', productCategory: 'LongGuns' },
      { uniqueName: '/Lotus/Weapons/Made/Hidden', name: 'Hidden Gun', productCategory: 'Pistols' }] } };
    const opts = {
      wiki: { at: 1700000000000, tables: { weapons: [
        { InternalName: '/Lotus/Weapons/Made/Zeta', Name: 'Zeta Rifle (wiki)' }, { InternalName: '/Lotus/Weapons/Made/AlphaThingNoName', Name: 'Alpha' },
        { InternalName: '/Lotus/Weapons/Made/WikiOnly', Name: 'Wiki Only', kind: 'Primary' }, { InternalName: '/Lotus/Weapons/Made/NoKind', Name: 'No Kind' }, null] } },
      corrections: { version: 1, entries: { '/Lotus/Weapons/Made/Zeta': { name: 'Zeta', why: 'made up', at: '2026-12-19' }, '/Lotus/Weapons/Made/Hidden': { hide: true, why: 'made up' },
        '/Lotus/Weapons/Made/Nowhere': { name: 'Nowhere' }, '/Lotus/Weapons/Made/Added': { name: 'Added', kind: 'Secondary' } } } };
    const plain = G.buildCatalogue(files), a = G.buildCache(files, opts), b = G.buildCache(files, opts), by = id => a.rows.find(r => r.id === id) || {};
    const ids = a.rows.map(r => r.id);
    return plain.length === 3 && plain.every(r => r.kind === r.category && r.wikiAt === null) && plain[0].name <= plain[1].name &&
      a.version === G.CATALOGUE_VERSION && JSON.stringify(a) === JSON.stringify(b) && ids.join() === ids.slice().sort().join() &&
      by('/Lotus/Weapons/Made/Zeta').name === 'Zeta' && by('/Lotus/Weapons/Made/Zeta').source === 'correction' &&
      a.differs.some(d => d.id === '/Lotus/Weapons/Made/Zeta' && d.wiki === 'Zeta Rifle (wiki)' && d.export === 'Zeta Rifle') &&
      by('/Lotus/Weapons/Made/AlphaThingNoName').name === 'Alpha' && by('/Lotus/Weapons/Made/AlphaThingNoName').source === 'wiki' && by('/Lotus/Weapons/Made/AlphaThingNoName').wikiAt === 1700000000000 &&
      by('/Lotus/Weapons/Made/WikiOnly').kind === 'Primary' && !by('/Lotus/Weapons/Made/NoKind').id && a.wikiUnplaced === 1 &&
      !by('/Lotus/Weapons/Made/Hidden').id && a.hidden === 1 && a.unknownCorrections.join() === '/Lotus/Weapons/Made/Nowhere' && by('/Lotus/Weapons/Made/Added').kind === 'Secondary' &&
      a.skipped === 1 && [null, 5, 'x', { wiki: 'no', corrections: [] }, { wiki: { tables: { t: 'no' } }, corrections: { entries: null } }].every(o => Array.isArray(G.buildCatalogue(files, o)));
  });
})(window.PantheonTest);
