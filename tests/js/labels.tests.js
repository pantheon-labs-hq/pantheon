// Tests for the one name and picture resolver (app/js/engine/labels.js; 2026-12-18, the owner: "There's too many
// items and NPCs with bad labelling in Pantheon." and "Also too many missing icons in stores."). Made-up ids and
// the repository's fixtures and shipped tables only.
'use strict';

(function (T) {
  const L = window.PantheonLabels;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', path, false); x.send(); return x.responseText; };
  const json = path => JSON.parse(read(path));
  const table = json('../../app/data/labels.json');

  T('Labels: a code becomes words, never the code itself', () => {
    const cases = {
      '/Lotus/Types/Gameplay/Made/Up/PraghasaVendor': 'Praghasa Vendor', 'GenericVendor': 'Generic Vendor', 'MT_DEFENSE': 'Defense',
      'FC_GRINEER': 'Grineer', 'SolNode177': 'Sol Node 177', '/Lotus/Types/Items/MiscItems/MadeUpThing': 'Made Up Thing',
      '/Lotus/StoreItems/Types/Recipes/MadeUpRifleBlueprint': 'Made Up Rifle Blueprint', 'TnMadeUpSword': 'Made Up Sword', '': ''
    };
    return Object.entries(cases).every(([code, want]) => L.readable(code) === want);
  });

  T('Labels: a name that is still a code is told (path, language key, CamelCase, CODE_CASE, placeholder, nothing)', () => {
    const bad = ['/Lotus/Types/Items/MadeUp', 'Lotus/Language/Items/MadeUpName', 'PraghasaVendor', 'HexSyndicateDogTag', 'MT_DEFENSE', 'Unknown', 'undefined', '', 'madeUpThing'];
    const good = ['Praghasa Vendor', 'H\u00f6llvania Central Mall', 'Manifold 90-BF', 'MK II', 'Ack & Brunt', 'Excalibur', "Baro Ki'Teer", 'Steel Path'];
    return bad.every(t => L.looksBad(t)) && good.every(t => !L.looksBad(t));
  });

  T('Labels: every map tileset and kind of room in the shipped table has a plain name and its source', () => {
    const all = [...Object.values(table.tilesets), ...Object.values(table.rooms)];
    L.setTable(table);
    return all.length > 20 && all.every(x => !L.looksBad(x.name) && x.source) && L.tileset('TauHighMoon') === 'Perita' && L.tileset('constructor') === '' && L.tileset('MadeUp') === '';
  });

  T('Labels: the Zariman\'s and Fornax\'s rooms are told in words, the longest beginning of a code first', () => {
    L.setTable(table);
    const want = { 'Zariman/CapEW01': 'End room, east to west: 01', 'Zariman/SafeCapNS': 'Safe end room, north to south', 'Zariman/ConCrossShort01': 'Crossing: Short 01', 'Zariman/ConNSJunction06MonumentHalls': 'Junction, north to south: 06 Monument Halls',
      'Zariman/DeadEndNSDiningHall': 'Dead end, north to south: Dining Hall', 'Zariman/HubElevatorSpawn': 'Elevator to the hub', 'TauFornax/HubDocks': 'Manifold 90-BF', 'TauFornax/CapRoomHallOrchid': 'End room: Hall Orchid', 'Made/CapMadeUp': '' };
    return Object.entries(want).every(([c, w]) => L.room(c) === w);
  });

  // (2026-12-26, the owner: "make sure mission/log derived labels are proper english, not weird code labels") The same
  // cases as the helper's in tools/Test-LogCues.ps1.
  T('Labels: what the log calls by a code is told in plain words; a weapon of no known kind not at all', () => {
    L.setTable(table);
    const kinds = { NecramechRangedWeapon: 'a ranged weapon', FireEximusBlastEntity: "an Eximus's fire blast", LasBatonWeapon: 'a baton', HeavyRifleAI: 'a rifle', TscSoldatoQuadPistols: 'pistols',
      AiExergisShotgun: 'an Exergis', AntiVoidSurgeEventScriptTrigger: 'the Entropy Orb event', JS2MAshMadeUpThing: '', TscVulchieUnclePowerSuit: '' };
    const names = { PNWNarmerForestDrone: 'Narmer Regulator', HMTauDaxSupport: 'Dax medic', TauNode102: 'Lastbloom Lounge to Manifold 90-BF', '\\/Lotus\\/Made\\/Up\\/HMMadeUpGuardAgent12': 'Made Up Guard' };
    return Object.entries(kinds).every(([c, w]) => L.weapon(c) === w) && Object.entries(names).every(([c, w]) => L.name(c) === w) &&
      L.mission('Coral  (Perita) - THE STEEL PATH') === 'Coral (Perita) - The Steel Path' &&
      L.mission('VOID CASCADE (FORNAX)') === 'Void Cascade (Fornax)' && L.mission('Assassinate: H-09 Tank') === 'Assassinate: H-09 Tank' && L.name('TauNode999') === 'Unnamed place in Tau (999)' && L.name('CT_HEX') === 'Temporal Archimedea' && L.weapon('JS2MAshGroundBaseHeavyRangedGun') === 'a heavy gun' &&
      L.mission('/Lotus/Language/TauMafiaBounties/Challenge_TauFastCompleteChallenge_Name') === 'Bounty: Finish quickly' &&
      Object.values(table.plain).every(n => !L.looksBad(n)) && table.weapons.every(([rx, w]) => new RegExp(rx) && !/[a-z][A-Z]/.test(w));
  });

  T('Labels: DE\'s name first, in the usual case; then the curated table; then words; never the id\'s last part', () => {
    L.setTable({ names: { MadeUpHub: { name: 'The Made-Up Mall', source: 'made up' }, '/Lotus/Made/Up/Npc': { name: 'Made-Up Merchant', source: 'made up' } } });
    const ok = L.name('/Lotus/Made/Up/Frame', 'Made Up Frame') === 'Made Up Frame' &&
      L.name('/Lotus/Made/Up/Standing', 'NIGHTWAVE STANDING') === 'Nightwave Standing' &&
      L.name('/Lotus/Made/Up/Thing', 'MK II CANNON') === 'MK II Cannon' &&
      L.name('/Lotus/Made/Up/HexSyndicateDogTag', 'HexSyndicateDogTag') === 'Hex Syndicate Dog Tag' &&
      L.name('/Lotus/Made/Up/Glyph', 'PH_GLYPH') === 'Glyph' &&
      L.name('MadeUpHub') === 'The Made-Up Mall' && L.name('MADEUPHUB') === 'The Made-Up Mall' && L.name('/Lotus/Made/Up/Npc', '') === 'Made-Up Merchant' &&
      L.name('/Lotus/StoreItems/Made/Up/Npc') === 'Made-Up Merchant' &&
      // a path is never matched by its last part alone
      L.name('/Lotus/Other/Place/MadeUpHub') === 'Made Up Hub';
    L.setTable(table);
    return ok;
  });

  T('Labels: the curated table: every entry has a name and a public source; no two keys differ only in case (the helper reads it too)', () => {
    const keys = Object.keys(table.names), low = new Set(keys.map(k => k.toLowerCase()));
    return keys.length > 10 && low.size === keys.length && keys.every(k => {
      const e = table.names[k]; return e && e.name && !L.looksBad(e.name) && /^(https:\/\/wiki\.warframe\.com\/|The game's own)/.test(String(e.source || ''));
    });
  });

  T('Labels: the fixtures walked: every shown name from the fixture export, the shop tables and the made-up log is a name', () => {
    L.setTable(table);
    const files = {};
    const idx = read('../fixtures/export/index_en.expected.txt').split(/\r?\n/).filter(Boolean);
    for (const line of idx) {
      const base = line.split('!')[0].replace(/_en\.json$|\.json$/, '');
      if (base === 'ExportManifest') continue;
      try { files[base] = JSON.parse(read('../fixtures/export/' + line)); } catch (e) { /* a file the fixture does not have */ }
    }
    const shown = [];
    for (const r of PantheonGameData.buildCatalogue(files)) shown.push(['catalogue ' + r.id, r.name]);
    for (const f of ['../../app/data/wiki/shops.json', '../../app/data/shops-seen.json']) {
      const d = json(f);
      for (const [tag, s] of Object.entries(d.shops)) {
        shown.push(['shop ' + tag, s.name]);
        for (const w of s.wares || []) { shown.push(['ware ' + tag, w.name]); if (w.vendor) shown.push(['vendor ' + tag, w.vendor]); }
      }
    }
    const log = read('../fixtures/eelog/EE.log');
    for (const m of log.matchAll(/\b(?:[A-Z][a-z]+){1,4}Hub\d*\b|\bSolNode\d+\b|\bMT_[A-Z_]+\b|\bFC_[A-Z_]+\b/g)) shown.push(['log ' + m[0], L.name(m[0])]);
    for (const k of Object.keys(table.names)) shown.push(['table ' + k, L.name(k)]);
    const bad = shown.filter(([, n]) => L.looksBad(n));
    if (bad.length) console.log('bad labels: ' + bad.slice(0, 12).map(([w, n]) => w + ' = ' + JSON.stringify(n)).join('; '));
    return shown.length > 3000 && bad.length === 0;
  });

  T('Labels: no shop ware resolves to no picture at all (a game id, a curated stand-in or a wiki file, before the glyph)', () => {
    const none = [];
    for (const f of ['../../app/data/wiki/shops.json', '../../app/data/shops-seen.json']) {
      for (const [tag, s] of Object.entries(json(f).shops)) for (const w of s.wares || []) {
        const ic = L.icon((w.types || [])[0] || '', { file: w.file, product: w.product, category: w.cat });
        if (!ic.ids.length && !ic.file) none.push(tag + ': ' + w.name);
        if (!ic.glyph) none.push(tag + ': ' + w.name + ' (no glyph)');
      }
    }
    if (none.length) console.log('wares with no picture: ' + none.slice(0, 12).join('; '));
    return none.length === 0;
  });

  T('Labels: a ware\'s pictures are tried in order: its id, the plain id, what the blueprint makes, then the wiki file; the glyph by its kind', () => {
    const ic = L.icon('/Lotus/StoreItems/Types/Recipes/MadeUpBlueprint', { product: '/Lotus/Types/Made/Up/Rifle', file: 'MadeUp.png', category: 'Blueprint' });
    return JSON.stringify(ic.ids) === JSON.stringify(['/Lotus/StoreItems/Types/Recipes/MadeUpBlueprint', '/Lotus/Types/Recipes/MadeUpBlueprint', '/Lotus/Types/Made/Up/Rifle']) &&
      ic.file === 'MadeUp.png' && ic.glyph === 'blueprint' && L.icon('', {}).ids.length === 0 && L.icon('', { category: 'Mods' }).glyph === 'mod' &&
      L.icon('not a game id <b>').ids.length === 0;
  });

  T('Labels: a picture that cannot be had becomes the kind\'s glyph, the same size, never a broken picture', () => {
    if (typeof itemPicture !== 'function' || typeof el !== 'function') return true;
    const p = itemPicture('', 'm', 'Made Up', { category: 'Resource' });
    return p.classList.contains('pic-glyph') && p.classList.contains('pic-m') && p.getAttribute('data-glyph') === 'resource' && !!p.getAttribute('data-mark');
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 2) "The" is lower-cased mid-sentence only where the game's name uses it as an article.
(function (T) {
  const L = window.PantheonLabels;
  T('Labels: "the Quills" mid-sentence, "a level 200 Hollow Vein" after an article; a quest or song title keeps its "The"', () =>
    L.inSentence('The Quills') === 'the Quills' && L.inSentence('The Perrin Sequence') === 'the Perrin Sequence' && L.inSentence('The Steel Path') === 'the Steel Path' &&
    L.noArticle('The Hollow Vein') === 'Hollow Vein' && L.noArticle('Heavy Gunner') === 'Heavy Gunner' &&
    L.inSentence('The New War') === 'The New War' && L.noArticle('The Old Blood Login Music') === 'The Old Blood Login Music' && L.inSentence('Steel Meridian') === 'Steel Meridian' &&
    L.inSentence('Thermia') === 'Thermia' && L.inSentence(null) === '');
  // (2026-12-27) DE's export has no Railjack nodes: a Void Storm read "Crew Battle Node 502".
  T('Labels: a star chart node the export leaves out is named with its place; amp blueprints after what they make; a tag inside a name leaves the space', () => {
    const rows = PantheonGameData.buildCatalogue({ ExportWeapons: { ExportWeapons: [{ uniqueName: '/Lotus/Weapons/OperatorAmplifiers/Set1/MadeBarrel', name: 'Madeup Prism', productCategory: 'OperatorAmps' }] },
      ExportRecipes: { ExportRecipes: [{ uniqueName: '/Lotus/Weapons/OperatorAmplifiers/Set1/MadeBarrelBlueprint', resultType: '/Lotus/Weapons/OperatorAmplifiers/Set1/MadeBarrel' }] },
      ExportResources: { ExportResources: [{ uniqueName: '/Lotus/Types/Made/Binder', name: 'Made-a-Style<RETRO_TM> Binder' }] } }), name = id => rows.find(r => r.id.endsWith(id)).name;
    return L.placed('CrewBattleNode502') === 'Sover Strait (Earth Proxima)' && L.placed('SolNode802') === 'Elite Sanctuary Onslaught' && L.placed('EarthToMarsJunction') === 'Mars Junction (Earth)' &&
      L.placed('SolNode1') === '' && L.placed('constructor') === '' && L.placed(null) === '' && name('MadeBarrelBlueprint') === 'Madeup Prism Blueprint' && name('Binder') === 'Made-a-Style Binder' && PantheonCodex.tidyName('<ARCHWING> Odonata') === 'Odonata';
  });
})(window.PantheonTest);
