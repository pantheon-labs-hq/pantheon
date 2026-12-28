// Tests for goal help and shared farming (app/js/engine/social-goals.js, social step 3, piece 11): my goals part from a
// made-up plan; how I can help a friend (a spare to trade, a spare that cannot be traded, a relic, where it drops); two
// made-up goal lists overlapping on one place rank it first, with rotations and bounty stages kept; the trade rule. The
// drop sources are made up, not the drop tables. The flow over a made-up relay is in requests-flow.node.js.
'use strict';

(function (T) {
  const G = window.PantheonHelpGoals, E = window.PantheonEnvelope;
  const NAMES = { '/x/Lavos': 'Lavos Prime', '/x/LavosNeuro': 'Lavos Prime Neuroptics Blueprint', '/x/Neural': 'Neural Sensors', '/x/Orokin': 'Orokin Cell', '/x/Gara': 'Gara' };
  const nameOf = id => NAMES[id] || '';
  const SOURCES = {
    'neural sensors': [{ kind: 'Mission', where: 'Hydron, Sedna (Defense)', rotation: 'C', chance: 5 }, { kind: 'Mission', where: 'Hydron, Sedna (Defense)', rotation: 'B', chance: 2 }, { kind: 'Enemy', where: 'Jordas Golem', chance: 10 }],
    'orokin cell': [{ kind: 'Mission', where: 'Hydron, Sedna (Defense)', rotation: 'A', chance: 3 }, { kind: 'Activity', where: 'Level 30 - 40 Cetus Bounty', rotation: 'Stage 3', chance: 8 }],
    'lavos prime neuroptics blueprint': [{ kind: 'Relic', where: 'Axi A1 (Intact)', relic: 'Axi A1', chance: 2 }]
  };
  const sourcesOf = n => SOURCES[String(n).toLowerCase()] || [];
  const planned = [
    { goal: { item: '/x/Lavos', count: 1 }, done: false, missing: [{ id: '/x/LavosNeuro', count: 1 }, { id: '/x/Neural', count: 2 }] },
    { goal: { item: '/x/Gara', count: 1 }, done: true, missing: [{ id: '/x/Orokin', count: 1 }] },
    { goal: { item: '/x/Gara', count: 1 }, done: false, missing: [] }
  ];
  const ana = { id: 'a', name: 'Ana', data: G.clean(G.mine(planned, nameOf, 5)) };
  const kai = { id: 'k', name: 'Kai', data: G.clean({ goals: [{ item: 'Gara', n: 1, missing: [{ part: 'Neural Sensors', n: 1 }, { part: 'Orokin Cell', n: 2 }] }], updated: 1 }) };
  const oto = { id: 'o', name: 'Oto', data: G.clean({ goals: [{ item: 'Nidus', n: 1, missing: [{ part: 'Orokin Cell', n: 1 }] }], updated: 1 }) };

  T('help goals: my part has each open goal with what it misses, by name; done goals and goals missing nothing are left out; a bad part is cleaned', () => {
    const c = G.clean({ goals: [{ item: 'A', n: 0, missing: [{ part: 'B', n: 2 }, { part: '', n: 1 }, { part: 'C', n: -1 }] }, { item: '', missing: [{ part: 'D', n: 1 }] }, 'x'], updated: 'y' });
    return ana.data.goals.length === 1 && ana.data.goals[0].item === 'Lavos Prime' && ana.data.goals[0].missing.map(m => m.part + ' ' + m.n).join() === 'Lavos Prime Neuroptics Blueprint 1,Neural Sensors 2'
      && ana.data.updated === 5 && c.goals.length === 1 && c.goals[0].n === 1 && c.goals[0].missing.length === 1 && c.updated === 0 && G.clean(null) === null;
  });

  T('help goals: how I can help: a tradeable spare to give, a spare that cannot be traded, my relic, where it drops; what helps comes first', () => {
    const h = G.helpFor(ana, {
      spare: p => ({ 'lavos prime neuroptics blueprint': 2, 'neural sensors': 5 })[p.toLowerCase()] || 0,
      tradable: p => /Prime/.test(p), relicsFor: p => (/Neuroptics/.test(p) ? ['Axi A1'] : []), sourcesOf
    });
    const neuro = h.find(x => /Neuroptics/.test(x.part)), neural = h.find(x => x.part === 'Neural Sensors');
    return h.length === 2 && h[0] === neuro && neuro.ways[0].kind === 'give' && neuro.ways[0].n === 1 && neuro.ways[1].kind === 'relic' && neuro.ways.length === 2
      && neural.ways[0].kind === 'together' && neural.ways[1].kind === 'farm' && neural.ways[1].where[0].where === 'Jordas Golem' && neural.ways[1].where.length === 3
      && G.helpFor(ana, {}).every(x => x.ways.length === 0);
  });

  T('help goals: farming together ranks the place where most of us need something first, with rotations and bounty stages', () => {
    const f = G.farming([ana, kai, oto], sourcesOf);
    const hydron = f[0], bounty = f.find(x => x.kind === 'Activity'), golem = f.find(x => x.where === 'Jordas Golem');
    const kaiAt = hydron.people.find(p => p.name === 'Kai');
    return hydron.where === 'Hydron, Sedna (Defense)' && hydron.people.length === 3 && kaiAt.parts.map(x => x.part + ' ' + x.rotation).join() === 'Neural Sensors C,Orokin Cell A'
      && bounty.people.map(p => p.name).join() === 'Kai,Oto' && bounty.people[0].parts[0].rotation === 'Stage 3' && golem.people.length === 2
      && !f.some(x => x.kind === 'Relic') && G.farming([ana], sourcesOf).length === 0
      && G.rotationText('C') === 'Rotation C' && G.rotationText('Stage 3') === 'Stage 3' && G.sameNeed('orokin cell', [ana, kai, oto]).map(x => x.name).join() === 'Kai,Oto';
  });

  T('help goals: the trade rule: mods, arcanes, relics and Prime parts can be traded; resources, Flawed mods, Forma and non-Prime parts cannot; the kinds the wiki shop flags showed', () => {
    return G.tradable('/Lotus/Upgrades/Mods/Rifle/Serration', 'Serration') && G.tradable('/Lotus/Upgrades/CosmeticEnhancers/Offensive/Energize', 'Arcane Energize')
      && G.tradable('/Lotus/Types/Game/Projections/T4VoidProjectionA1Bronze', 'Axi A1 Intact') && G.tradable('/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeHelmet', 'Lavos Prime Neuroptics Blueprint')
      && G.tradable('/Lotus/Types/Items/MiscItems/x', 'Nikana Prime Hilt') && !G.tradable('/Lotus/Types/Items/MiscItems/NeuralSensors', 'Neural Sensors')
      && !G.tradable('/Lotus/Upgrades/Mods/Flawed/x', 'Flawed Serration') && !G.tradable('/Lotus/Types/Recipes/Components/FormaBlueprint', 'Forma Blueprint')
      && !G.tradable('/Lotus/Types/Recipes/WarframeRecipes/LavosHelmet', 'Lavos Neuroptics Blueprint')
      // (2026-12-20, checked against app/data/wiki/shops.json) cosmetics and the untradeable mod kinds; augments, stances,
      // syndicate and Prisma weapons, Ayatan sculptures, Prime themes and Eidolon lenses
      && !G.tradable('/Lotus/Upgrades/Skins/Sigils/SyndicateSigilA', 'Armada Sigil') && !G.tradable('/Lotus/Upgrades/Mods/Sets/Umbra/WarframeUmbraModA', 'Umbral Vitality')
      && !G.tradable('/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', 'Rifle Riven Mod') && !G.tradable('/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', 'Rifle Riven Mod', new Map([['/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', true]]))
      // (2026-12-27, the game's own flags) what the rule had wrong
      && G.tradable('/Lotus/Upgrades/Mods/TransmuteCores/AttackTransmuteCore', 'Madurai Transmute Core') && G.tradable('/Lotus/Upgrades/Mods/Antiques/HealthMax', 'Yar Dal') && G.tradable('/Lotus/Upgrades/CosmeticEnhancers/Peculiars/DissolveEnemyMod', 'Peculiar End')
      && !G.tradable('/Lotus/Weapons/Tenno/Rifle/VIPRifle', 'Braton Vandal') && G.tradable('/Lotus/Weapons/Corpus/LongGuns/Machinegun/SupraVandal', 'Supra Vandal') && G.tradable('/Lotus/Weapons/VoidTrader/VTDetron', 'Mara Detron')
      && G.tradable('/Lotus/Upgrades/Skins/Volt/VoltHelmetAlt', 'Arcane Storm Helmet') && G.tradable('/Lotus/Upgrades/Skins/Armor/CephArmor/CephArmorC', 'Suda Chest Piece')
      && !G.tradable('/Lotus/Upgrades/Focus/Power/Ultimate/PowerUltimateUpgrade', 'Lorak') && !G.tradable('/Lotus/Types/Items/SongItems/CCSongItem', 'A Made-Up Song')
      && G.tradable('/Lotus/Powersuits/Frost/IceSpikeAugmentCard', 'Ice Wave Impedance') && G.tradable('/Lotus/Powersuits/Tengu/TenguDisablePassiveMod', 'Anchored Glide')
      && G.tradable('/Lotus/Weapons/Tenno/Melee/MeleeTrees/AxeCmbThreeMeleeTree', 'Tempo Royale') && G.tradable('/Lotus/Weapons/Syndicates/SteelMeridian/LongGuns/SMHek', 'Vaykor Hek')
      && G.tradable('/Lotus/Weapons/VoidTrader/PrismaSkana', 'Prisma Skana') && G.tradable('/Lotus/Types/Items/FusionTreasures/OroFusexH', 'Ayatan Zambuka Sculpture')
      && G.tradable('/Lotus/Types/Items/SongItems/GaraPrimeSongItem', 'Gara Prime Theme') && G.tradable('/Lotus/Upgrades/Focus/PowerLensOstron', 'Eidolon Zenurik Lens')
      && !G.tradable('/Lotus/Weapons/Tenno/LongGuns/Braton', 'Braton');
  });
  T('help goals: the few resources that can be traded, lenses and Ayatan Stars; ordinary resources, Greater Lenses, Tribute mods and built Warframe parts cannot', () => {
    const M = '/Lotus/Types/Items/MiscItems/x', no = new Map([[M, false]]);
    return ['Heart Nyth', 'Radian Sentirum', 'Tear Azurite', 'Damaged Necramech Pod', 'Madurai Lens', 'Eidolon Zenurik Lens', 'Lua Lens Blueprint', 'Ayatan Amber Star'].every(n => G.tradable(M, n, no))
      && ['Orokin Cell', 'Kuva', 'Neurodes', 'Greater Madurai Lens', 'Platinum', 'Forma', 'Argon Crystal', 'Mortus Lungfish'].every(n => !G.tradable(M, n))
      && !G.tradable('/Lotus/Upgrades/Mods/Melee/x', 'Primed Fury') && !G.tradable('/Lotus/Upgrades/Mods/DualSource/x', 'Amalgam Serration') && !G.tradable('/Lotus/Weapons/ClanTech/x', 'Ignis Wraith Blueprint') && G.tradable('/Lotus/Types/Recipes/Weapons/x', 'Karak Wraith Blueprint') && G.tradable('/Lotus/Upgrades/Mods/Melee/x', 'Primed Pressure Point')
      && !G.tradable('/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeHelmetComponent', 'Lavos Prime Neuroptics');
  });

  T('help goals: where the shop table flags an item, its flag wins over the rule; the rule decides the rest', () => {
    const table = { shops: { a: { wares: [{ name: 'Galariak Prime Blueprint', types: ['/Lotus/StoreItems/Types/Recipes/Weapons/GalariakPrimeBlueprint'] },
      { name: 'Sevagoth Blueprint', types: ['/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint'], trade: true }] },
      b: { wares: [{ name: 'Sevagoth Blueprint', types: ['/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint'] }] } } };
    const f = G.tradeFlags(table);
    return f.size === 2 && !G.tradable('/Lotus/Types/Recipes/Weapons/GalariakPrimeBlueprint', 'Galariak Prime Blueprint', f)
      && G.tradable('/Lotus/Types/Recipes/Weapons/GalariakPrimeBlueprint', 'Galariak Prime Blueprint')
      && G.tradable('/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint', 'Sevagoth Blueprint', f) && !G.tradable('/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint', 'Sevagoth Blueprint')
      && G.tradable('/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeHelmet', 'Lavos Prime Neuroptics Blueprint', f) && G.tradeFlags(null).size === 0;
  });

  T('help goals: the "goals" content kind keeps its fields and refuses a bad shape', () => {
    const ok = E.readContent(E.contentBytes('goals', Object.assign({ extra: 1 }, ana.data))), bad = E.readContent(E.contentBytes('goals', { goals: 'x', updated: 1 }));
    return ok.ok && ok.known && ok.data.goals.length === 1 && !('extra' in ok.data) && !bad.ok;
  });
})(window.PantheonTest);
