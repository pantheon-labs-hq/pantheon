// Pantheon engine: the one kind tree (index plan step 2, 2026-12-19). Pure functions, no file or network access.
// Every page that lists game things files them under these kinds, with these labels, in this order: Mimir's search
// tabs, the account's arsenal kinds, Lugh's mastery kinds, Ebisu's gear categories and Mitra's table.
// The top level is the game's Codex (Warframes, Weapons, Companions, Mods, Arcanes, Void Relics, Enemies, Quests,
// Missions), with the Arsenal's and the Profile's kinds under Equipment (notes: pantheon-notes design/frames-in-game.md,
// mods-in-game.md, relics-in-game.md, foundry-in-game.md).
// "Blueprint" is not a kind: a blueprint is filed under the kind of what it builds, and `blueprint` is a state of
// its entry (isBlueprint).
// The copies of the game's own screens (Mods, Foundry, Void Relics, Helminth) keep the game's tabs; the game's 21 mod
// tabs are here too (modTabs), as sub-filters of Mods.
'use strict';

(function (global) {
  // [top id, label, [[sub id, label, catalogue categories ...]]]. A top kind with no subs takes the categories listed
  // in its own `categories`.
  const TREE = [
    { id: 'equipment', label: 'Equipment', subs: [
      { id: 'warframes', label: 'Warframes', categories: ['Warframe', 'Helminth ability', 'Exalted'], note: 'with Exalted weapons, abilities and Helminth' },
      { id: 'primary', label: 'Primary', categories: ['Primary'] },
      { id: 'secondary', label: 'Secondary', categories: ['Secondary'] },
      { id: 'melee', label: 'Melee', categories: ['Melee'] },
      { id: 'companions', label: 'Companions', categories: ['Companion', 'Companion weapon'], note: 'and their weapons' },
      { id: 'vehicles', label: 'Vehicles', categories: ['Archwing', 'Arch-gun', 'Arch-melee', 'Necramech', 'K-Drive', 'Atomicycle', 'Kaithe'], note: 'Archwing, Arch-gun, Arch-melee, Necramech, K-Drive, Atomicycle' },
      { id: 'operator', label: 'Operator and Drifter', categories: ['Amp', 'Drifter melee', 'Focus way'], note: 'Amp, Drifter melee, Focus' },
      { id: 'railjack', label: 'Railjack', categories: ['Plexus', 'Railjack weapon', 'Railjack avionic'], note: 'Plexus, guns, avionics' }
    ] },
    { id: 'mods', label: 'Mods', categories: ['Mod', 'Mod set'] },
    { id: 'arcanes', label: 'Arcanes', categories: ['Arcane'] },
    { id: 'relics', label: 'Void Relics', categories: ['Relic'] },
    { id: 'resources', label: 'Resources', subs: [
      { id: 'resource', label: 'Resources', categories: ['Resource'] },
      { id: 'components', label: 'Components', categories: ['Component'] },
      { id: 'ayatan', label: 'Ayatan', categories: ['Ayatan'] },
      { id: 'misc', label: 'Misc', categories: ['Gear', 'Endo', 'Drones'] }
    ] },
    { id: 'enemies', label: 'Enemies', categories: [] },
    { id: 'quests', label: 'Quests', categories: ['Quest or key'] },
    { id: 'places', label: 'Places', categories: ['Star chart node'] },
    { id: 'other', label: 'Cosmetics and other', categories: ['Cosmetic', 'Customs', 'Peely Pix', 'Reward table'] }
  ];
  const TOP = TREE.map(t => ({ id: t.id, label: t.label }));
  const SUB_OF = new Map(), TOP_OF = new Map();
  for (const t of TREE) {
    for (const c of t.categories || []) TOP_OF.set(c, t.id);
    for (const s of t.subs || []) for (const c of s.categories) { TOP_OF.set(c, t.id); SUB_OF.set(c, s.id); }
  }
  // The leaf label each catalogue category is shown under (Mitra, Lugh and the arsenal say "Warframes", not "Warframe").
  const LABEL_OF_CATEGORY = { Warframe: 'Warframes', Exalted: 'Exalted weapons', Companion: 'Companions', 'Companion weapon': 'Companion weapons',
    'Helminth ability': 'Helminth abilities', 'Focus way': 'Focus', 'Railjack weapon': 'Railjack guns', 'Railjack avionic': 'Avionics', 'Quest or key': 'Quests' };

  // The catalogue category a row stands for: its own, with three refinements the game's menus make: an item DE files
  // as "Special" is an Exalted weapon, the Plexus or the Kaithe; an Ayatan sculpture is a Resource in DE's files.
  function categoryOf(row) {
    const c = String((row && row.category) || ''), id = String((row && row.id) || '');
    if (c === 'Special') return /\/CrewShip\//.test(id) ? 'Plexus' : /ErsatzHorse|\/Horse/.test(id) ? 'Kaithe' : 'Exalted';
    if (c === 'Resource' && /\/FusionTreasures\//.test(id)) return 'Ayatan';
    return c;
  }
  // Is this row a blueprint? (A state of the entry, not a kind.)
  function isBlueprint(row) { return !!row && row.category === 'Blueprint'; }
  // { top, sub } a catalogue row is filed under: a blueprint by what it builds (row.makes, the result's category, set
  // by PantheonGameData.buildCatalogue); enemies come as "Enemy (<faction>)"; anything Pantheon does not know is "other".
  function of(row) {
    let c = categoryOf(row);
    if (c === 'Blueprint') c = row && row.makes ? categoryOf({ category: row.makes, id: row.entry && row.entry.resultType }) : '';
    if (/^Enemy\b/.test(c)) return { top: 'enemies', sub: null };
    const top = TOP_OF.get(c);
    if (top) return { top, sub: SUB_OF.get(c) || null };
    // (2026-12-19, resilience) A kind the tree does not know yet (new in a game update, or a blueprint for something
    // the game data lacks) is shown under Cosmetics and other, marked so a page can say so.
    return { top: 'other', sub: null, unsorted: true, note: c ? 'A kind Pantheon doesn\u2019t sort yet (\u201c' + c + '\u201d), shown here for now.' : 'Pantheon can\u2019t tell what kind of thing this is yet, so it\u2019s shown here.' };
  }
  function topOf(row) { return of(row).top; }
  function subsOf(top) { const t = TREE.find(x => x.id === top); return t && t.subs ? t.subs.map(s => ({ id: s.id, label: s.label, note: s.note || '' })) : []; }
  function topLabel(id) { const t = TREE.find(x => x.id === id); return t ? t.label : 'Cosmetics and other'; }
  function subLabel(id) { for (const t of TREE) for (const s of t.subs || []) if (s.id === id) return s.label; return ''; }
  // Where a catalogue category sits in the tree, as one number: lists that group by category sort by it.
  const ORDER = [];
  for (const t of TREE) { for (const c of t.categories || []) ORDER.push(c); for (const s of t.subs || []) for (const c of s.categories) ORDER.push(c); }
  function rank(category) { const i = ORDER.indexOf(category); return i < 0 ? ORDER.length : i; }
  function label(category) { return LABEL_OF_CATEGORY[category] || category; }

  // The inventory's own lists (the account's arsenal groups) by the category they hold, so the arsenal, Lugh and
  // Mimir agree on one name and one order.
  const CATEGORY_OF_LIST = { Suits: 'Warframe', LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee', SpaceSuits: 'Archwing', SpaceGuns: 'Arch-gun',
    SpaceMelee: 'Arch-melee', MechSuits: 'Necramech', Sentinels: 'Companion', KubrowPets: 'Companion', MoaPets: 'Companion', SentinelWeapons: 'Companion weapon',
    OperatorAmps: 'Amp', Hoverboards: 'K-Drive', Motorcycles: 'Atomicycle', DrifterMelee: 'Drifter melee', SpecialItems: 'Exalted', CrewShipHarnesses: 'Plexus' };
  function listCategory(list) { return CATEGORY_OF_LIST[list] || ''; }
  // An arsenal item's category ({ source: its inventory list, group: the account's label for it }): by its list, else by
  // its label (a friend's shared file may carry only the label).
  const CATEGORY_OF_GROUP = { Warframes: 'Warframe' };
  function arsenalCategory(item) { const i = item || {}; return listCategory(i.source) || CATEGORY_OF_GROUP[i.group] || String(i.group || ''); }
  // Arsenal items in the tree's order (Warframes, Primary, Secondary, Melee, Companions, Vehicles ...), names A to Z
  // within a kind. Returns a new list.
  function sortArsenal(items) {
    return (items || []).slice().sort((x, y) => rank(arsenalCategory(x)) - rank(arsenalCategory(y)) || arsenalCategory(x).localeCompare(arsenalCategory(y)) || String(x.name || '').localeCompare(String(y.name || '')));
  }

  // The game's 21 mod tabs (seen on its Mods screen; game-mods.js draws them), in its order, and the tabs a mod is
  // listed under, from DE's entry: its type, what it fits (compatName), and its game path for the kinds DE files under
  // no type of their own (Antique, Tome, Railjack). DUPLICATES and INCOMPLETE are states of the player's copies.
  const MOD_TABS = ['ALL', 'WARFRAME', 'AURA', 'AUGMENT', 'PRIMARY', 'SECONDARY', 'MELEE', 'STANCE', 'EXILUS', 'VEHICLES', 'ARCHGUN', 'ARCHMELEE',
    'ROBOTIC', 'BEAST', 'RAILJACK', 'ANTIQUE', 'RIVEN', 'PARAZON', 'TOME', 'DUPLICATES', 'INCOMPLETE'];
  function modTabs(e, type) {
    const t = String((e && e.type) || ''), c = String((e && e.compatName) || '').trim(), p = String(type || ''), k = new Set();
    if (/\/Randomized\//.test(p)) k.add('RIVEN');
    else if (/\/Antiques\//.test(p)) k.add('ANTIQUE');
    // (the Grimoire's Canticles and Invocations: compatName "Tome", under /Upgrades/Grimoire/; seen in the game's TOME tab)
    else if (/^Tome$/i.test(c) || /\/Grimoire\//.test(p)) k.add('TOME');
    else if (/\/Railjack\/|\/CrewShip/.test(p)) k.add('RAILJACK');
    // (the game's WARFRAME tab lists a Warframe's auras and augments too, beside their own tabs: Aerodynamic, Abating Link)
    else if (t === 'AURA') { k.add('AURA'); k.add('WARFRAME'); }
    else if (t === 'STANCE') k.add('STANCE');
    else if (t === 'PARAZON') k.add('PARAZON');
    else if (t === 'ARCH-GUN') k.add('ARCHGUN');
    else if (t === 'ARCH-MELEE') k.add('ARCHMELEE');
    else if (t === 'ARCHWING' || /^(K-Drive|Necramech|Archwing)$/i.test(c)) k.add('VEHICLES');
    else if (/^(KAVAT|KUBROW|HELMINTH CHARGER)$/.test(t) || /^(BEAST|Claws|Kavat|Kubrow)$/i.test(c)) k.add('BEAST');
    else if (t === 'SENTINEL') { if (/^COMPANION$/i.test(c)) { k.add('ROBOTIC'); k.add('BEAST'); } else k.add('ROBOTIC'); }
    else if (t === 'WARFRAME') { k.add('WARFRAME'); if (c && !/^(WARFRAME|ANY)$/i.test(c)) k.add('AUGMENT'); }
    else if (t === 'PRIMARY' || t === 'SECONDARY' || t === 'MELEE') k.add(t);
    if (e && e.isUtility) k.add('EXILUS');
    return k;
  }
  // A mod tab's name as a filter says it ("ARCHGUN" -> "Arch-gun").
  const MOD_TAB_LABEL = { ARCHGUN: 'Arch-gun', ARCHMELEE: 'Arch-melee' };
  function modTabLabel(tab) { const s = String(tab || ''); return MOD_TAB_LABEL[s] || s.charAt(0) + s.slice(1).toLowerCase(); }

  const api = { TREE, TOP, MOD_TABS, of, topOf, subsOf, topLabel, subLabel, rank, label, categoryOf, isBlueprint, listCategory, arsenalCategory, sortArsenal, modTabs, modTabLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonKinds = api;
})(typeof window !== 'undefined' ? window : globalThis);
