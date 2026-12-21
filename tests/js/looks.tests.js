// Tests for Looks (app/js/engine/looks.js, plan cosmetic-looks step 1): an item's saved appearances as named parts and
// colours. Every config, id and colour here is made up.
'use strict';

(function (T) {
  const L = window.PantheonLooks;
  const NAMES = {
    '/Lotus/Upgrades/Skins/MadeUp/TestHelmet': { name: 'Test Helmet', kind: 'Customs' },
    '/Lotus/Upgrades/Skins/MadeUp/TestSyandana': { name: 'Test Syandana', kind: 'Customs', picture: '/Lotus/Interface/MadeUp/Syandana.png' },
    '/Lotus/Upgrades/Skins/MadeUp/OwnedCopySkin': { name: 'Owned Copy Skin', kind: 'Customs' },
    '/Lotus/Upgrades/Skins/MadeUp/Pathy': { name: '/Lotus/Upgrades/Skins/MadeUp/Pathy' }
  };
  const nameOf = p => NAMES[p] || null;

  T('Looks: a colour is the inventory\'s signed 32-bit ARGB number, read as #RRGGBB with its alpha, and back again', () => {
    const white = L.colour(-1), red = L.colour(-65536), half = L.colour(0x80123456), plain = L.colour(4278255360);
    const bad = [null, undefined, 1.5, NaN, Infinity, 'x', {}, [], -2147483649, 4294967296].map(L.colour);
    return white.hex === '#FFFFFF' && white.alpha === 1 && red.hex === '#FF0000' && red.argb === 0xFFFF0000 &&
      half.hex === '#123456' && half.a === 128 && half.alpha === 0.5 && plain.hex === '#00FF00' && L.colour('-16777216').hex === '#000000' &&
      bad.every(x => x === null) &&
      L.toSigned('#FF0000') === -65536 && L.toSigned('80123456') === (0x80123456 | 0) && L.toSigned('#xyz') === null &&
      [-1, -65536, 0x80123456 | 0, 0, 2147483647, -2147483648].every(n => L.toSigned(L.colour(n).argb.toString(16).padStart(8, '0')) === n);
  });

  T('Looks: a config\'s parts are named from the catalogue (an owned copy\'s id through WeaponSkins); a part with no name is counted, never shown as a game path', () => {
    const inv = { WeaponSkins: [{ ItemType: '/Lotus/Upgrades/Skins/MadeUp/OwnedCopySkin', ItemId: { $oid: 'aaaaaaaaaaaaaaaaaaaaaaaa' } }, { ItemType: 5 }, null] };
    const c = L.readConfig({ Name: 'Made-up look', Skins: ['/Lotus/Upgrades/Skins/MadeUp/TestHelmet', '', 'AAAAAAAAAAAAAAAAAAAAAAAA', '/Lotus/Upgrades/Skins/MadeUp/NoSuchThing',
      'bbbbbbbbbbbbbbbbbbbbbbbb', '/Lotus/Upgrades/Skins/MadeUp/TestSyandana', '/Lotus/Upgrades/Skins/MadeUp/Pathy', 7, null] }, 2, { nameOf, skins: L.skinIndex(inv) });
    const text = JSON.stringify(c.parts.map(p => p.name));
    return c.index === 2 && c.name === 'Made-up look' && text === '["Test Helmet","Owned Copy Skin","Test Syandana"]' && c.unknown === 2 && c.unresolved === 1 &&
      c.parts[0].place === 0 && c.parts[1].place === 2 && c.parts[2].picture === '/Lotus/Interface/MadeUp/Syandana.png' && c.parts[0].picture === '/Lotus/Upgrades/Skins/MadeUp/TestHelmet' &&
      !c.empty && !/\/Lotus\//.test(text);
  });

  T('Looks: an owned skin copy is named through a kept id map too (WeaponSkinIds, at the top or under OtherHeld); anything odd in it is skipped', () => {
    const idx = L.skinIndex({ OtherHeld: { WeaponSkinIds: { aaaaaaaaaaaaaaaaaaaaaaaa: '/Lotus/Upgrades/Skins/MadeUp/OwnedCopySkin', short: '/Lotus/X', bbbbbbbbbbbbbbbbbbbbbbbb: 5, cccccccccccccccccccccccc: 'not a path' } },
      WeaponSkinIds: { DDDDDDDDDDDDDDDDDDDDDDDD: '/Lotus/Upgrades/Skins/MadeUp/TestHelmet' } });
    const c = L.readConfig({ Skins: ['aaaaaaaaaaaaaaaaaaaaaaaa', 'dddddddddddddddddddddddd', 'bbbbbbbbbbbbbbbbbbbbbbbb'] }, 0, { nameOf, skins: idx });
    return idx.size === 2 && c.parts.map(p => p.name).join() === 'Owned Copy Skin,Test Helmet' && c.unresolved === 1 && L.skinIndex(null).size === 0 && L.skinIndex({ OtherHeld: [] }).size === 0;
  });

  T('Looks: colour blocks keep only the slots that are set, in the game\'s order; an unset block (an empty list) is left out', () => {
    const c = L.readConfig({ pricol: { t1: -16711936, t0: -1, en: -16776961, junk: 5, m1: 'x' }, attcol: [], syancol: {}, sigcol: { t3: -16777216 }, eyecol: null }, 0, { nameOf });
    const b = c.colours;
    return b.map(x => x.key).join() === 'pricol,sigcol' && b[0].label === 'Main' && b[0].slots.map(s => s.key + '=' + s.hex).join() === 't0=#FFFFFF,t1=#00FF00,en=#0000FF' &&
      b[0].slots[2].label === 'Energy' && b[1].slots[0].label === 'Quaternary' && c.parts.length === 0 && c.unknown === 0 && !c.empty;
  });

  T('Looks: an item with no configs, with only empty configs, and anything malformed: drawn as none, never thrown', () => {
    const none = L.ofItem({ ItemType: '/Lotus/MadeUp/Gun' }), blank = L.ofItem({ Configs: [{}, { Skins: ['', ''], pricol: [] }, [], null] });
    const some = L.ofItem({ Configs: [{}, { Skins: ['/Lotus/Upgrades/Skins/MadeUp/TestHelmet'] }] }, { nameOf });
    const odd = [null, 5, 'x', [], { Configs: 'no' }, { Configs: [5, 'x'] }].map(x => L.ofItem(x));
    const throwing = L.readConfig({ Skins: ['/Lotus/Upgrades/Skins/MadeUp/TestHelmet'] }, 0, { nameOf: () => { throw new Error('made up'); } });
    return none.none && none.saved === 0 && !blank.none && blank.saved === 0 && blank.configs.length === 4 && blank.configs.every(c => c.empty) &&
      some.saved === 1 && some.configs[1].parts[0].name === 'Test Helmet' && odd.every(r => Array.isArray(r.configs)) && throwing.unknown === 1 && throwing.parts.length === 0 && L.readConfig({ Skins: ['cccccccccccccccccccccccc'] }, 0, {}).unresolved === 1 && !L.readConfig({ Skins: ['cccccccccccccccccccccccc'] }, 0, {}).empty;
  });

  T('Looks: the inventory entry for an arsenal item is found by its ItemId, else by its game path', () => {
    const a = { ItemType: '/Lotus/MadeUp/Frame', ItemId: { $oid: 'cccccccccccccccccccccccc' }, Configs: [] };
    const b = { ItemType: '/Lotus/MadeUp/Frame', ItemId: { $oid: 'dddddddddddddddddddddddd' }, Configs: [{}] };
    const inv = { Suits: [a, b, null, { ItemType: '/Lotus/MadeUp/Frame' }], LongGuns: 'no', Other: [5] };
    return L.findItem(inv, 'DDDDDDDDDDDDDDDDDDDDDDDD', '/Lotus/MadeUp/Frame') === b && L.findItem(inv, null, '/Lotus/MadeUp/Frame') === a &&
      L.findItem(inv, 'eeeeeeeeeeeeeeeeeeeeeeee', '/Lotus/MadeUp/Frame') === a && L.findItem(inv, null, '/Lotus/MadeUp/None') === null && L.findItem(null, 'x', 'y') === null;
  });

  T('Looks: where a part comes from: Baro, Event, else the shop, each once, at most 3; nothing when nothing says', () => {
    const t = L.sourceTags([{ shop: 'Baro Ki\u2019Teer', when: 'baro' }, { shop: 'Made-up Festival', when: 'event' }, { shop: 'Baro Ki\u2019Teer', when: '' },
      { shop: 'Made-up Syndicate', when: '' }, { shop: 'Made-up Syndicate', when: 'rotating' }, { shop: 'Another Shop' }, null]);
    return t.join('|') === 'Baro|Event|Made-up Syndicate' && L.sourceTags([]).length === 0 && L.sourceTags(null).length === 0 && L.sourceTags([{ shop: '' }]).length === 0;
  });

  // Made-up palettes: a 90-colour one (5 wide) and a 40-colour one (no known width).
  const grid = (n, f) => Array.from({ length: n }, (_, i) => ({ value: '0x00' + f(i) }));
  const hex6 = i => ('00000' + i.toString(16).toUpperCase()).slice(-6);
  const ROWS = [
    { id: '/Lotus/MadeUp/PaletteB', name: 'Bravo', entry: { hexColours: grid(90, i => hex6(0x100000 + i)) } },
    { id: '/Lotus/MadeUp/PaletteA', name: 'Alpha', entry: { hexColours: grid(90, i => (i === 12 ? '123456' : hex6(0x200000 + i))) } },
    { id: '/Lotus/MadeUp/Tones', name: 'Tones', entry: { hexColours: grid(40, i => (i === 7 ? '123456' : hex6(0x300000 + i))) } },
    { id: '/Lotus/MadeUp/NotAPalette', name: 'Glyph', entry: {} }, null, { id: 5, entry: { hexColours: grid(3, hex6) } }
  ];
  ROWS[0].entry.hexColours[12] = { value: '0x00123456' };

  T('Looks: a colour is named palette, row, column (5 wide), owned palettes first, at most 3; a palette of unknown width by position; none is custom', () => {
    const P = L.palettes(ROWS);
    const all = L.nameColour(P, '#123456', new Set());
    const mine = L.nameColour(P, '#123456', L.ownedPalettes({ OtherHeld: { FlavourItems: { '/Lotus/MadeUp/PaletteB': 1 } } }));
    const two = L.nameColour(P, 'FF123456', new Set(), 2), none = L.nameColour(P, '#ABCDEF', new Set()), first = L.nameColour(P, '#100000');
    const raw = L.ownedPalettes({ FlavourItems: [{ ItemType: '/Lotus/MadeUp/Tones' }, null] });
    return P.list.length === 3 && P.list.every(p => typeof p.id === 'string') &&
      all.total === 3 && all.places.map(p => L.placeText(p)).join('|') === 'Alpha, row 3, column 3|Bravo, row 3, column 3|Tones, position 8' &&
      mine.places[0].name === 'Bravo' && mine.places[0].owned && !mine.places[1].owned &&
      two.places.length === 2 && two.total === 3 && none.custom && none.places.length === 0 &&
      L.placeText(first.places[0]) === 'Bravo, row 1, column 1' && raw.has('/Lotus/MadeUp/Tones') && L.ownedPalettes(null).size === 0 && L.nameColour(null, '#123456').custom;
  });

  // (2026-12-20) Where a part sits, from its game path's folders and its English name (made-up paths in the game's folders).
  const S = '/Lotus/Upgrades/Skins/';
  T('Looks: a part is placed by its own path and name: armour by "Chest"/"Leg"/"Arm" or a set\'s last letter C/L/A, its side by "Left"/"Right" or by place 1/9 for arms; legs never called left or right without a name saying so', () => {
    const at = (p, place, kind, name) => { const r = L.placeOf(S + p, place, kind, name); return r.area + ':' + r.label; };
    return at('Armor/MadeUpSet/MadeUpSetC', 8, 'F') === 'chest:Chest armour' &&
      at('Armor/MadeUpSet/MadeUpSetCArmor', 8, 'F') === 'chest:Chest armour' &&
      at('Armor/MadeUpSet/MadeUpSetL', 2, 'F') === 'lleg:Leg armour' && at('Armor/MadeUpSet/MadeUpSetL', 10, 'F') === 'rleg:Leg armour' &&
      at('Armor/MadeUpSet/MadeUpSetA', 1, 'F') === 'larm:Left arm armour' && at('Armor/MadeUpSet/MadeUpSetA', 9, 'F') === 'rarm:Right arm armour' &&
      at('Armor/Defaults/MadeUpPrimeArmArmor', 9, 'F') === 'rarm:Right arm armour' &&
      at('Armor/Defaults/MadeUpArmLeftArmor', 9, 'F') === 'larm:Left arm armour' &&
      at('Armor/MadeUpSet/MadeUpSetLegRightArmor', 2, 'F') === 'rleg:Right leg armour' &&
      at('Armor/MadeUpSet/Oddly', 0, 'F', 'Left Made-up Shoulder Guard') === 'larm:Left arm armour' &&
      at('Armor/MadeUpSet/Oddly', 0, 'F', 'Made-up Knee Plates') === 'lleg:Leg armour' &&
      at('Armor/MadeUpSet/Oddly', 0, 'F', 'Made-up Chest Plate') === 'chest:Chest armour' &&
      at('Armor/MadeUpSet/Oddly', 3, 'F') === 'other:Armour' && at('Armor/MadeUpSet/Oddly', 11, 'F') === 'back:Back attachment';
  });

  T('Looks: helmets, signas and masks go on the head, syandanas and tails at the back, a pair of wings on the two sides, sigils and emblems together, ephemeras at the feet, a skin in the middle; weapons\' holster, sugatra and projectile; anything else is "Other parts", never guessed', () => {
    const at = (p, place, kind, name) => L.placeOf(S + p, place, kind, name).area;
    return at('MadeUp/MadeUpHelmet', 0, 'F') === 'head' && at('Crowns/MadeUpCrown', 25, 'F') === 'head' && at('Sentinels/Masks/MadeUpMask', 0, 'C') === 'head' &&
      at('Scarves/MadeUpScarf', 6, 'F') === 'back' && at('MadeUp/MadeUpCape', 11, 'F', 'Made-up Syandana') === 'back' && at('Sentinels/Tails/MadeUpTail', 2, 'C') === 'back' &&
      at('Sentinels/Wings/MadeUpWings', 1, 'C') === 'larm' && at('Sentinels/Wings/MadeUpWings', 9, 'C') === 'rarm' &&
      at('Sigils/MadeUpSigil', 12, 'F') === 'marks' && at('Clan/MadeUpBadgeItem', 3, 'F') === 'marks' &&
      at('Effects/MadeUpEphemera', 16, 'F') === 'feet' && at('MadeUp/MadeUpSkin', 7, 'F') === 'skin' && at('Kubrows/Collars/MadeUpCollar', 6, 'C') === 'chest' &&
      at('HolsterCustomizations/MadeUpUpperBack', 2, 'W') === 'holster' && at('MeleeDangles/MadeUpDangle', 6, 'W') === 'attach' &&
      at('Weapons/MadeUp/MadeUpProjectileSkin', 1, 'W') === 'attach' && at('MadeUp/MadeUpNobleAnims', 5, 'F') === 'other' && at('Voices/MadeUpVoice', 26, 'F') === 'other' &&
      L.placeOf(S + 'Voices/MadeUpVoice', 26, 'F').label === '' && L.placeOf('', 0).area === 'other';
  });

  T('Looks: a config\'s layout groups its parts by area in body order (head, back, sides, chest, sigils, skin, legs, feet, then holster, attachments, others), each part keeping its own slot name and place order; empty areas are left out', () => {
    const names = {};
    const parts = [[16, 'Effects/MadeUpEphemera'], [9, 'Armor/MadeUpSet/MadeUpSetA'], [0, 'MadeUp/MadeUpHelmet'], [13, 'Sigils/MadeUpSigilB'], [12, 'Sigils/MadeUpSigilA'],
      [1, 'Armor/MadeUpSet/MadeUpSetA'], [7, 'MadeUp/MadeUpSkin'], [26, 'Voices/MadeUpVoice']].map(([place, p]) => ({ place, id: S + p, name: 'Made-up ' + place }));
    const out = L.layout(parts.concat([null]), 'F');
    const areas = out.map(a => a.area).join(',');
    const marks = out.find(a => a.area === 'marks'), larm = out.find(a => a.area === 'larm');
    const none = L.layout([], 'F'), weapon = L.layout([{ place: 0, id: S + 'MadeUp/MadeUpGunSkin', name: 'Made-up gun skin' }, { place: 2, id: S + 'HolsterCustomizations/RifleUpperBack', name: 'Made-up holster' }], 'W');
    return areas === 'head,larm,rarm,marks,skin,feet,other' && marks.parts.map(p => p.place).join(',') === '12,13' && marks.label === 'Sigils and emblems' &&
      larm.parts[0].slot === 'Left arm armour' && larm.parts[0].name === 'Made-up 1' && out.every(a => L.AREAS.includes(a.area)) &&
      !parts[0].slot && none.length === 0 && weapon.map(a => a.area).join(',') === 'skin,holster';
  });

  T('Looks: which loadouts wear which appearance config (cus), apart from the mod config; the one on now is opened, else the vehicles\' one; none when nothing wears the item', () => {
    const presets = [
      { name: 'Made-up Eidolon', items: { frame: 'f1', primary: 'b1' }, configs: { frame: 0 }, looks: { frame: 2, primary: 1 }, more: { items: { companion: 'c1' }, looks: { companion: 0 } } },
      { name: 'Made-up Steel', items: { frame: 'f1' }, configs: { frame: 2 }, looks: { frame: 2 }, active: true, more: { items: {}, looks: {} } },
      { name: 'Made-up Spy', items: { frame: 'F1' }, configs: { frame: 2 }, looks: { frame: 0 }, more: {} },
      { name: 'No look', items: { frame: 'f1' }, configs: { frame: 1 } }, null, { name: '', items: { frame: 'f1' }, looks: { frame: 'x' } }];
    const w = L.wornBy(presets, null, 'F1'), pet = L.wornBy(presets, null, 'c1'), mech = L.wornBy([], { items: { necramech: 'n1' }, looks: { necramech: 3 } }, 'n1');
    return JSON.stringify(w.by) === '{"0":["Made-up Spy"],"2":["Made-up Eidolon","Made-up Steel"]}' && w.active === 2 &&
      JSON.stringify(pet.by) === '{"0":["Made-up Eidolon"]}' && pet.active === null && mech.active === 3 && JSON.stringify(mech.by) === '{}' &&
      L.wornBy(presets, null, '').active === null && JSON.stringify(L.wornBy(null, null, 'zz').by) === '{}' &&
      L.wornText(w.by[2]) === 'Worn by loadouts Made-up Eidolon, Made-up Steel' && L.wornText(['Made-up Spy']) === 'Worn by loadout Made-up Spy' && L.wornText([]) === '' && L.wornText(null) === '';
  });
})(window.PantheonTest);
