// Mímir's search filter tabs and emblems (plan 22 step 3): which tab a thing is filed under, searching inside a tab,
// the counts on the tabs, relic refinements, and the emblem each faction wears.
'use strict';
(function (T) {
  const G = window.PantheonGameData, B = window.PantheonBlocks, P = window.PantheonPictures;
  const row = (name, category, id) => ({ name, category, id: id || '/Lotus/Test/' + name.replace(/\W/g, ''), entry: {} });
  const cat = [
    row('Braton Prime', 'Primary'), row('Braton Prime Blueprint', 'Blueprint'), row('Braton Prime Barrel', 'Component'), row('Serration', 'Mod'), row('Vigilante Set', 'Mod set'),
    row('Arcane Guardian', 'Arcane'), row('Lith B1 Relic', 'Relic', '/Lotus/Types/Game/Projections/T1VoidProjectionBBronze'), row('Lith B1 Relic', 'Relic', '/Lotus/Types/Game/Projections/T1VoidProjectionBPlatinum'),
    row('Butcher', 'Enemy (Grineer)', 'wiki:Butcher'), row('Inaros', 'Warframe'), row('Marked for Death', 'Helminth ability'), row('The War Within', 'Quest or key'),
    row('Smeeta Kavat', 'Companion'), row('Apollodorus', 'Star chart node', 'SolNode94'), row('Apoc', 'Railjack weapon'), row('Void Hole', 'Railjack avionic'),
    row('Sortie reward', 'Reward table'), row('Orokin Cell', 'Resource'), row('Sirocco', 'Amp'), row('Something new', 'A kind added later')
  ];
  // (Index plan step 2, 2026-12-19) The tabs are the one kind tree's top level (PantheonKinds); a blueprint is filed
  // under what it builds (its row's `makes`), and Railjack, Amps and companions are Equipment.
  cat[1].makes = 'Primary';
  T('Mímir search: every thing is filed under exactly one filter tab, and a kind Pantheon does not know goes under Cosmetics and other', () => {
    const ids = G.GROUPS.map(g => g.id), of = n => G.groupOf(cat.find(r => r.name === n));
    return ids.join() === 'all,equipment,mods,arcanes,relics,resources,enemies,quests,places,other' &&
      G.GROUPS.map(g => g.label).join() === 'All,Equipment,Mods,Arcanes,Void Relics,Resources,Enemies,Quests,Places,Cosmetics and other' &&
      of('Braton Prime') === 'equipment' && of('Sirocco') === 'equipment' && of('Braton Prime Blueprint') === 'equipment' && of('Braton Prime Barrel') === 'resources' && of('Orokin Cell') === 'resources' &&
      of('Serration') === 'mods' && of('Vigilante Set') === 'mods' && of('Arcane Guardian') === 'arcanes' && of('Lith B1 Relic') === 'relics' && of('Butcher') === 'enemies' &&
      of('Inaros') === 'equipment' && of('Marked for Death') === 'equipment' && of('The War Within') === 'quests' && of('Smeeta Kavat') === 'equipment' && of('Apollodorus') === 'places' &&
      of('Apoc') === 'equipment' && of('Void Hole') === 'equipment' && of('Sortie reward') === 'other' && of('Something new') === 'other' &&
      cat.every(r => ids.includes(G.groupOf(r)) && G.groupOf(r) !== 'all');
  });
  T('Mímir search: a filter tab keeps only its kind, a narrower kind (Primary, Components) narrows it; All (or no tab) searches everything as before', () => {
    const names = (text, group) => G.search(cat, text, 100, group).map(r => r.name + '/' + r.category).join('|');
    return names('braton') === 'Braton Prime/Primary|Braton Prime Blueprint/Blueprint|Braton Prime Barrel/Component' && names('braton', 'all') === names('braton') &&
      names('braton', 'equipment') === 'Braton Prime/Primary|Braton Prime Blueprint/Blueprint' && names('braton', 'primary') === 'Braton Prime/Primary|Braton Prime Blueprint/Blueprint' &&
      names('braton', 'secondary') === '' && names('braton', 'mods') === '' && names('prime barrel', 'resources') === 'Braton Prime Barrel/Component' && names('prime barrel', 'components') === 'Braton Prime Barrel/Component' &&
      names('', 'railjack') === 'Apoc/Railjack weapon|Void Hole/Railjack avionic' && names('', 'operator') === 'Sirocco/Amp';
  });
  T('Mímir search: with a tab picked and nothing typed the tab is browsed; nothing typed under All lists nothing; the limit still cuts', () =>
    G.search(cat, '', 100, 'relics').length === 2 && G.search(cat, '  ', 100, 'railjack').map(r => r.name).join() === 'Apoc,Void Hole' &&
    G.search(cat, '', 100).length === 0 && G.search(cat, '', 100, 'all').length === 0 && G.search(cat, '', 1, 'relics').length === 1 && G.search(cat, 'a', 3).length === 3);
  T('Mímir search: the tabs show how many of the hits each holds, counted past the limit, the narrower kinds too', () => {
    const c = G.groupCounts(cat, 'braton'), all = G.groupCounts(cat, ''), none = G.groupCounts(cat, 'zzzz');
    return c.all === 3 && c.equipment === 2 && c.primary === 2 && c.components === 1 && c.resources === 1 && c.mods === 0 && all.all === cat.length && all.relics === 2 && all.other === 2 &&
      all.railjack === 2 && all.companions === 1 && all.warframes === 2 && all['mod:ALL'] === 2 &&
      G.GROUPS.every(g => typeof c[g.id] === 'number') && G.GROUPS.filter(g => g.id !== 'all').reduce((s, g) => s + all[g.id], 0) === cat.length && none.all === 0;
  });
  T('Mímir search: a mod tab of the game (Aura, Exilus, Riven) narrows Mods by the game\'s own rule', () => {
    const mods = [{ name: 'Steel Charge', category: 'Mod', id: '/Lotus/Upgrades/Mods/Aura/X', entry: { type: 'AURA' } },
      { name: 'Vigilante Pursuit', category: 'Mod', id: '/Lotus/Upgrades/Mods/Rifle/Y', entry: { type: 'PRIMARY', isUtility: true } },
      { name: 'Braton Riven Mod', category: 'Mod', id: '/Lotus/Upgrades/Mods/Randomized/Z', entry: {} }];
    const n = g => G.search(mods, '', 100, g).map(r => r.name).join();
    return n('mod:AURA') === 'Steel Charge' && n('mod:WARFRAME') === 'Steel Charge' && n('mod:EXILUS') === 'Vigilante Pursuit' && n('mod:PRIMARY') === 'Vigilante Pursuit' &&
      n('mod:RIVEN') === 'Braton Riven Mod' && n('mod:ALL').split(',').length === 3 && n('mod:MELEE') === '';
  });
  T('Kind tree: nine top kinds in the Codex\'s order, Equipment\'s eight, a blueprint is a state and not a kind, special items sorted out', () => {
    const K = window.PantheonKinds;
    const subs = K.subsOf('equipment').map(s => s.label).join();
    return K.TOP.length === 9 && subs === 'Warframes,Primary,Secondary,Melee,Companions,Vehicles,Operator and Drifter,Railjack' &&
      K.subsOf('resources').map(s => s.label).join() === 'Resources,Components,Ayatan,Misc' && K.subsOf('mods').length === 0 &&
      K.of({ category: 'Special', id: '/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness' }).sub === 'railjack' &&
      K.of({ category: 'Special', id: '/Lotus/Types/NeutralCreatures/ErsatzHorse/ErsatzHorsePowerSuit' }).sub === 'vehicles' &&
      K.of({ category: 'Special', id: '/Lotus/Powersuits/Excalibur/ExcaliburSword' }).sub === 'warframes' &&
      K.of({ category: 'Resource', id: '/Lotus/Types/Items/FusionTreasures/OroFusexOrnamentA' }).sub === 'ayatan' &&
      K.of({ category: 'Blueprint', makes: 'Necramech', id: 'x', entry: {} }).sub === 'vehicles' && K.of({ category: 'Blueprint', id: 'y', entry: {} }).top === 'other' && K.of({ category: 'Blueprint', id: 'y', entry: {} }).unsorted === true &&
      K.of({ category: 'Cosmetic' }).top === 'other' && !K.of({ category: 'Cosmetic' }).unsorted && /\u201cNew Thing\u201d/.test(K.of({ category: 'New Thing' }).note) &&
      [null, undefined, 5, 'x', [], {}].every(v => K.of(v).top === 'other' && typeof K.of(v).note === 'string') &&
      K.isBlueprint({ category: 'Blueprint' }) && !K.isBlueprint({ category: 'Primary' }) &&
      K.listCategory('Hoverboards') === 'K-Drive' && K.listCategory('Motorcycles') === 'Atomicycle' && K.of({ category: 'K-Drive' }).sub === 'vehicles' && K.of({ category: 'Atomicycle' }).sub === 'vehicles' &&
      K.rank('Warframe') < K.rank('Primary') && K.rank('Melee') < K.rank('Companion') && K.rank('Companion') < K.rank('Archwing') && K.rank('Necramech') < K.rank('Amp') && K.rank('Amp') < K.rank('Plexus') && K.rank('Nope') > K.rank('Star chart node');
  });
  T('Kind tree: an arsenal (Mitra\'s table of a friend\'s) is listed in the tree\'s order with its words, by list or by label', () => {
    const K = window.PantheonKinds;
    const items = [{ name: 'Odonata', source: 'SpaceSuits', group: 'Archwing' }, { name: 'Braton', source: 'LongGuns', group: 'Primary' }, { name: 'Volt', group: 'Warframes' },
      { name: 'Ash', source: 'Suits', group: 'Warframes' }, { name: 'Helios', source: 'Sentinels', group: 'Companion' }, { name: 'Skana', source: 'Melee', group: 'Melee' }];
    const out = K.sortArsenal(items);
    return out.map(i => i.name).join() === 'Ash,Volt,Braton,Skana,Helios,Odonata' && items[0].name === 'Odonata' &&
      K.label(K.arsenalCategory(out[0])) === 'Warframes' && K.label(K.arsenalCategory(out[4])) === 'Companions' && K.label(K.arsenalCategory(out[5])) === 'Archwing';
  });
  T('Item page links (index plan step 4): a name opens its item page by game id, DE\'s StoreItems id or name; a thing the data lacks is searched for', () => {
    const rows = [{ id: '/Lotus/Weapons/Tenno/Rifle/Braton', name: 'Braton', category: 'Primary', entry: {} }, { id: '/Lotus/Types/Items/MiscItems/OrokinCell', name: 'Orokin Cell', category: 'Resource', entry: {} }];
    const had = { byId: window.catalogueById, cat: window.catalogue, go: window.goToOpenItem }, opened = [];
    window.catalogueById = new Map(rows.map(r => [r.id, r])); window.catalogue = rows; window.goToOpenItem = (row, text) => opened.push(row ? row.name : 'search:' + text);
    try {
      itemPageName('/Lotus/Weapons/Tenno/Rifle/Braton').click();
      itemPageName('/Lotus/StoreItems/Types/Items/MiscItems/OrokinCell', 'Orokin Cell').click();
      openItemPage('', 'braton');
      openItemPage('/Lotus/Nothing/Here', 'Made-up Thing');
      const b = itemPageButton('/Lotus/Weapons/Tenno/Rifle/Braton', 'Braton'); b.click();
      const named = itemPageName('/Lotus/Weapons/Tenno/Rifle/Braton');
      return opened.join('|') === 'Braton|Orokin Cell|Braton|search:Made-up Thing|Braton' && named.textContent === 'Braton' && named.tagName === 'BUTTON' &&
        /Mímir/.test(b.getAttribute('aria-label'));
    } finally { window.catalogueById = had.byId; window.catalogue = had.cat; window.goToOpenItem = had.go; }
  });
  T('Your copy (index plan step 3): the saved builds that use a thing, built on it or carrying it in a slot, by either form of its id', () => {
    const list = [{ kind: 'W', name: 'Crit Braton', b: { weapon: '/Lotus/Weapons/Tenno/Rifle/Braton', mods: [{ id: '/Lotus/Upgrades/Mods/Rifle/Serration' }] } },
      { kind: 'F', name: 'Volt speed', b: { frame: '/Lotus/Powersuits/Volt/Volt', mods: [{ id: '/Lotus/Upgrades/Mods/Warframe/Streamline' }] } },
      { kind: 'W', name: 'Store form', b: { weapon: '/Lotus/StoreItems/Weapons/Tenno/Rifle/Braton' } }];
    const names = id => mimirBuildsUsing(list, id).map(x => x.name).join();
    return names('/Lotus/Weapons/Tenno/Rifle/Braton') === 'Crit Braton,Store form' && names('/Lotus/StoreItems/Weapons/Tenno/Rifle/Braton') === 'Crit Braton,Store form' &&
      names('/Lotus/Upgrades/Mods/Rifle/Serration') === 'Crit Braton' && names('/Lotus/Weapons/Tenno/Rifle/Brat') === '' && mimirBuildsUsing(null, 'x').length === 0;
  });
  T('Kind tree: the game\'s 21 mod tabs in its order, as the Mods screen copy uses them', () => {
    const K = window.PantheonKinds;
    return K.MOD_TABS.length === 21 && K.MOD_TABS[0] === 'ALL' && K.MOD_TABS[20] === 'INCOMPLETE' && K.modTabLabel('ARCHGUN') === 'Arch-gun' && K.modTabLabel('AUGMENT') === 'Augment' &&
      [...K.modTabs({ type: 'WARFRAME', compatName: 'Excalibur' }, '/x')].join() === 'WARFRAME,AUGMENT' && [...K.modTabs({ type: 'SENTINEL', compatName: 'Companion' }, '/x')].join() === 'ROBOTIC,BEAST';
  });
  T('Mímir search: a relic\'s refinement is read from the end of its id', () =>
    G.relicRefinement('/Lotus/Types/Game/Projections/T1VoidProjectionBBronze') === 'Intact' && G.relicRefinement('/Lotus/Types/Game/Projections/T5VoidProjectionImmortalDSilver') === 'Exceptional' &&
    G.relicRefinement('/Lotus/X/YGold') === 'Flawless' && G.relicRefinement('/Lotus/X/YPlatinum') === 'Radiant' && G.relicRefinement('/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA') === null && G.relicRefinement(null) === null);
  T('Emblems: a faction wears the game\'s emblem by its name as the wiki writes it; one with no emblem in DE\'s list has none', () =>
    B.factionEmblem('Grineer') === 'Grineer' && B.factionEmblem('Kuva Grineer') === 'Kuva' && B.factionEmblem('Corpus Amalgam') === 'Amalgam' && B.factionEmblem('Infested Deimos') === 'Deimos' &&
    B.factionEmblem('The Murmur') === 'Murmur' && B.factionEmblem('Corrupted') === 'Orokin' && B.factionEmblem('Infested') === 'Infested' && B.factionEmblem('Techrot') === 'Techrot' &&
    B.factionEmblem('Narmer') === null && B.factionEmblem('Sentient') === null && B.factionEmblem('') === null && B.factionEmblem(undefined) === null &&
    B.factionEmblemId('Corpus') === '/Lotus/Types/StoreItems/AvatarImages/Factions/GlyphFactionCorpus' && B.factionEmblemId('Tenno') === null &&
    B.FACTION_EMBLEM.every(f => B.factionEmblem(f) === f && /^\/picture\?id=/.test(P.pictureUrl(B.factionEmblemId(f)) || '')));
  T('Game data: a mod the list leaves out (Quick Thinking) is added once, and not when the list has it', () => {
    const qt = G.MISSING_MODS[0], flawed = { uniqueName: '/Lotus/Upgrades/Mods/Warframe/Beginner/AvatarPowerToHealthOnDeathModBeginner', name: 'Quick Thinking' };
    const added = G.withMissingMods([flawed]), kept = G.withMissingMods([flawed, { uniqueName: qt.uniqueName, name: 'From The Game' }]);
    return added.length === 2 && added[1].name === 'Quick Thinking' && added[1].levelStats.length === 6 && /\+240% Efficiency/.test(added[1].levelStats[5].stats[0]) && added[1].baseDrain + added[1].fusionLimit === 11 &&
      kept.length === 2 && kept[1].name === 'From The Game' && G.withMissingMods(null).length === 1;
  });
  T('Emblems: the six syndicates and Cephalon Simaris have theirs, with or without "The"', () =>
    B.syndicateEmblemId('Steel Meridian') === '/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridianA' && B.syndicateEmblemId('Perrin Sequence') === '/Lotus/Upgrades/Skins/Sigils/SyndicateSigilPerrinSequenceA' &&
    B.syndicateEmblemId('The Perrin Sequence') === B.syndicateEmblemId('perrin sequence') && B.syndicateEmblemId('Cephalon Simaris') === '/Lotus/Types/StoreItems/AvatarImages/ImageCephalonSimaris' &&
    ['Arbiters of Hexis', 'Cephalon Suda', 'Red Veil', 'New Loka'].every(s => !!B.syndicateEmblemId(s)) && B.syndicateEmblemId('Ostron') === null && B.syndicateEmblemId('') === null);
})(window.PantheonTest);
