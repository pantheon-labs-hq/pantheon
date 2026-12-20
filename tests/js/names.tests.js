// Tests for finding game names in text (app/js/engine/names.js) and the page part that puts their pictures in
// (app/js/names.js), over a made-up catalogue.
'use strict';

(function (T) {
  const N = window.PantheonNames;
  const CAT = [
    { id: '/Lotus/Powersuits/Excalibur/Excalibur', name: 'Excalibur', category: 'Warframe' },
    { id: '/Lotus/Powersuits/Excalibur/ExcaliburPrime', name: 'Excalibur Prime', category: 'Warframe' },
    { id: '/Lotus/Weapons/Tenno/Rifle/Braton', name: 'Braton', category: 'Primary' },
    { id: '/Lotus/Weapons/Tenno/Rifle/BratonPrime', name: 'Braton Prime', category: 'Primary' },
    { id: '/Lotus/Weapons/Tenno/Melee/AckBrunt', name: 'Ack & Brunt', category: 'Melee' },
    { id: '/Lotus/Weapons/Tenno/Melee/War', name: 'War', category: 'Melee' },
    { id: '/Lotus/Upgrades/Mods/Rifle/Serration', name: 'Serration', category: 'Mod' },
    { id: '/Lotus/Upgrades/Mods/Warframe/Flow', name: 'Flow', category: 'Mod' },
    { id: '/Lotus/Upgrades/Mods/Warframe/Reach', name: 'Reach', category: 'Mod' },
    { id: '/Lotus/Upgrades/Mods/Aura/CorrosiveProjection', name: 'Corrosive Projection', category: 'Mod' },
    { id: '/Lotus/Types/Items/MiscItems/Kuva', name: 'Kuva', category: 'Resource' },
    { id: '/Lotus/Types/Items/MiscItems/Forma', name: 'Forma', category: 'Resource' },
    { id: '/Lotus/Types/Recipes/BratonPrimeBlueprint', name: 'Braton Prime Blueprint', category: 'Blueprint' },
    { id: '/Lotus/Types/Recipes/OtherForma', name: 'Forma', category: 'Blueprint' },
    { id: '/Lotus/Powersuits/Archwing/Odonata', name: '<ARCHWING> Odonata', category: 'Archwing' },
    { id: 'SolNode1', name: 'Hydron', category: 'Star chart node' },
    { id: '/Lotus/Types/Keys/HarrowQuest', name: 'Chains of Harrow', category: 'Quest or key' },
    { id: '/Lotus/Powersuits/Harrow/Harrow', name: 'Harrow', category: 'Warframe' },
    { id: '/Lotus/Powersuits/Fairy/Fairy', name: 'Titania', category: 'Warframe' },
    { id: 'wiki:Heavy Gunner', name: 'Heavy Gunner', category: 'Enemy (Grineer)' },
    { id: 'wiki:Charger', name: 'Charger', category: 'Enemy (Infested)' }
  ];
  const IDX = N.build({ catalogue: CAT, abilities: [{ name: 'Slash Dash', id: '/Lotus/Powersuits/Excalibur/SlashDash' }], factions: ['Grineer', 'Corpus', 'Kuva'], syndicates: ['Steel Meridian'] });
  const names = text => N.find(IDX, text).map(h => h.entry.name).join('|');

  T('Names: the index holds items, abilities, damage types, factions, syndicates and currencies; the better category wins a shared name', () => {
    return N.lookup(IDX, 'Excalibur').kind === 'item' && N.lookup(IDX, 'Slash Dash').kind === 'ability' && N.lookup(IDX, 'Heat').kind === 'damage' &&
      N.lookup(IDX, 'Grineer').kind === 'faction' && N.lookup(IDX, 'Steel Meridian').kind === 'syndicate' && N.lookup(IDX, 'Endo').kind === 'currency' &&
      N.lookup(IDX, 'Credits').id === null && N.lookup(IDX, 'Forma').category === 'Resource' && N.lookup(IDX, 'Kuva').kind === 'item' &&
      N.lookup(IDX, 'Odonata').id === '/Lotus/Powersuits/Archwing/Odonata' && N.lookup(IDX, 'Hydron') === null && N.lookup(IDX, 'Nothing') === null;
  });

  T('Names: the longest name at each place is taken, whole words only, capitals as written', () => {
    return names('Swap Serration for Corrosive Projection on your Braton Prime.') === 'Serration|Corrosive Projection|Braton Prime' &&
      names('Braton Prime Blueprint, then the Braton') === 'Braton Prime Blueprint|Braton' &&
      names('Excalibur\'s Slash Dash (Slash) with Ack & Brunt') === 'Excalibur|Slash Dash|Slash|Ack & Brunt' &&
      names('Bratons and serration and KUVA') === '' && names('SuperBraton xBraton Braton2') === '' && names('Kuva, Forma; Endo: 400') === 'Kuva|Forma|Endo';
  });

  T('Names: an ordinary word that is also a game name counts inside a sentence and alone, not as a sentence\'s first word', () => {
    return names('Reach the exit before the timer ends.') === '' && names('Add Reach for range.') === 'Reach' && names('Reach') === 'Reach' &&
      names('Reach (rank 3)') === 'Reach' && names('Done. Flow gives energy') === 'Flow' && names('Done. Flow freely to the next room') === '' &&
      names('Heat and Cold together') === 'Heat|Cold' && names('The war goes on. War is a sword.') === '' && names('Void fissures open; Void damage hurts') === 'Void';
  });

  T('Names: a text is cut into plain pieces and names in order; nothing found is one plain piece', () => {
    const p = N.split(IDX, 'Use Serration on Braton now'), none = N.split(IDX, 'nothing here'), empty = N.split(IDX, '');
    return p.length === 5 && p[0].text === 'Use ' && p[1].entry.name === 'Serration' && p[2].text === ' on ' && p[3].entry.id === '/Lotus/Weapons/Tenno/Rifle/Braton' && p[4].text === ' now' &&
      none.length === 1 && !none[0].entry && empty.length === 1 && empty[0].text === '' && N.find(null, 'Braton').length === 0 && N.find(IDX, null).length === 0;
  });

  T('Names: quests, places and set phrases are not mistaken for the thing named in them; enemies of several words wear their faction', () => {
    const gunner = N.find(IDX, 'against a Heavy Gunner today')[0];
    return names('Finish Chains of Harrow, then build Harrow') === 'Harrow' && names('Titania (Uranus) and Titania herself') === 'Titania' &&
      names('The Kuva Fortress has Kuva') === 'Kuva' && names('Steel Path, Void Fissures') === '' && names('A Charger ran past') === '' &&
      gunner.entry.kind === 'enemy' && gunner.entry.faction === 'Grineer' && N.lookup(IDX, 'Chains of Harrow') === null && N.lookup(IDX, 'Kuva Fortress') === null;
  });

  // The page part, with the made-up index put in place of the game data's.
  T('Names: bare names on a page get their picture; a name that has one before it, and text in a list box or a card, are left', () => {
    const keepIdx = namesIdx, keepKey = namesKey;
    try {
      namesIdx = Object.assign({}, IDX, { size: 100 });
      let build = ''; try { build = String(catalogueBuild); } catch (e) { build = ''; }
      let cat = null; try { cat = catalogue; } catch (e) { cat = null; }
      namesKey = build + '|' + (cat ? cat.length : 0) + '|0';
      const root = el('div', {},
        el('p', { id: 'a' }, 'Swap Serration for Flow on your Braton.'),
        el('div', { id: 'b' }, itemPicture('/Lotus/Weapons/Tenno/Rifle/Braton', 's', ''), ' Braton with Serration'),
        el('div', { id: 'c' }, itemPicture('/Lotus/Weapons/Tenno/Rifle/Braton', 'm', ''), el('span', {}, el('span', {}, 'Braton Prime'), el('span', {}, 'Primary'))),
        el('select', {}, el('option', {}, 'Braton')),
        el('div', { class: 'modcard' }, 'Serration'),
        el('p', { id: 'd' }, 'Nothing to name here.'));
      const placed = decorateNames(root), again = decorateNames(root);
      const a = root.querySelector('#a'), b = root.querySelector('#b'), c = root.querySelector('#c');
      const sweep = sweepBareNames(root);
      return placed === 4 && again === 0 && a.querySelectorAll('.named').length === 3 && a.textContent === 'Swap Serration for Flow on your Braton.' && a.querySelectorAll('.named .pic').length === 3 &&
        b.querySelectorAll('.named').length === 1 && b.querySelector('.named').textContent === 'Serration' && c.querySelectorAll('.named').length === 0 &&
        root.querySelector('select .named') === null && root.querySelector('.modcard .named') === null && root.querySelector('#d .named') === null &&
        sweep.named === 4 && sweep.bare.length === 1 && sweep.bare[0].name === 'Braton' && /option|select/.test(sweep.bare[0].why);
    } finally { namesIdx = keepIdx; namesKey = keepKey; }
  });

  T('Names: named() gives the picture and the name for an id, a name, a damage type, a faction; an unknown name keeps its place', () => {
    const keepIdx = namesIdx, keepKey = namesKey;
    // An earlier test's picture that failed over file:// (Mimir's cards draw a Braton Prime) is not this test's matter:
    // it starts with no failed pictures and puts the list back after.
    const failed = typeof PICTURE_FAILED !== 'undefined' ? PICTURE_FAILED : null, keepFailed = failed ? [...failed] : [];
    if (failed) failed.clear();
    try {
      namesIdx = Object.assign({}, IDX, { size: 100 });
      let build = ''; try { build = String(catalogueBuild); } catch (e) { build = ''; }
      let cat = null; try { cat = catalogue; } catch (e) { cat = null; }
      namesKey = build + '|' + (cat ? cat.length : 0) + '|0';
      const byName = named('Braton Prime'), byId = named('/Lotus/Weapons/Tenno/Rifle/Braton', { name: 'my Braton' }), dmg = named({ damage: 'Heat' }), fac = named({ faction: 'Grineer' }), odd = named('Something Else');
      const text = namedText('Braton and Heat');
      return byName.classList.contains('named') && byName.querySelector('img.pic-t').src.includes(encodeURIComponent('/Lotus/Weapons/Tenno/Rifle/BratonPrime')) && byName.textContent === 'Braton Prime' &&
        byId.textContent === 'my Braton' && !!byId.querySelector('img.pic-t') && !!dmg.querySelector('.sym.dmg-Heat') && dmg.textContent === 'Heat' &&
        fac.textContent === 'Grineer' && !!fac.querySelector('.pic') && odd.textContent === 'Something Else' && !!odd.querySelector('.pic-none') &&
        text.length === 3 && text[0].textContent === 'Braton' && text[1] === ' and ' && text[2].textContent === 'Heat';
    } finally { namesIdx = keepIdx; namesKey = keepKey; if (failed) keepFailed.forEach(x => failed.add(x)); }
  });
  T('names: a count before a name does not part it from its picture: "33 Ã— ", "+1,200 ", "3x " and nothing at all are only a count; words, or a count with words, are not', () => {
    const N = window.PantheonNames;
    return N.onlyCount('') && N.onlyCount('  ') && N.onlyCount('33 \u00d7 ') && N.onlyCount('+1,200 ') && N.onlyCount('3x ') && N.onlyCount('\u2212 5 ') && N.onlyCount('1.5 ') && N.onlyCount(null)
      && !N.onlyCount('Build a ') && !N.onlyCount('33 spare ') && !N.onlyCount('from 3 ') && !N.onlyCount('x ');
  });
  // (s57) DE's tags in front of names are left out of the catalogue's names, its blueprints' names too.
  T('Names: the catalogue leaves out DE\'s tags ("<ARCHWING> Odonata Prime" is "Odonata Prime", its blueprint "Odonata Prime Blueprint") and keeps DE\'s own text on the entry', () => {
    const rows = window.PantheonGameData.buildCatalogue({ ExportWarframes: { ExportWarframes: [{ uniqueName: '/T/Odonata', name: '<ARCHWING> Odonata Prime', productCategory: 'SpaceSuits' }] },
      ExportRecipes: { ExportRecipes: [{ uniqueName: '/T/OdonataBlueprint', resultType: '/T/Odonata' }] } });
    const wing = rows.find(r => r.id === '/T/Odonata'), bp = rows.find(r => r.id === '/T/OdonataBlueprint');
    return wing.name === 'Odonata Prime' && wing.entry.name === '<ARCHWING> Odonata Prime' && (!bp || bp.category !== 'Blueprint' || bp.name === 'Odonata Prime Blueprint');
  });
  // (s57) Ready for the Tau update: the three Tau combinations are damage names, but only with the word after them.
  T('Names: Bind, Marrow and Rend are damage types when "damage", "status" or "proc" follows, and plain words otherwise', () => {
    return names('Marrow damage and a Rend proc, then Bind status') === 'Marrow|Rend|Bind' && names('bind the marrow and rend it') === '' && N.lookup(IDX, 'Rend').kind === 'damage';
  });
  T('Names: a place in brackets may be any system the game data names, so a new planet after an update is known at once', () => {
    const idx = N.build({ catalogue: [{ id: 'X', name: 'Hydra', category: 'Warframe' }], places: ['Tauros'] });
    return N.find(idx, 'Hydra (Tauros) is a node').length === 0 && N.find(idx, 'Hydra (Nowhere)').length === 1 && N.find(idx, 'Hydra (Earth)').length === 0;
  });
})(window.PantheonTest);
