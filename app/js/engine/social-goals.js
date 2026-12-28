// Pantheon engine: goal help and shared farming with friends (social step 3, piece 11; plan 60-social/25 sections 2 and
// 3). Asked by the lead on 2026-12-20: "11 goal help with shared farming". A friend who gives me their "Goals" part (the
// Sharing tab, nobody by default) sends what each open goal still misses, by name. Here, on this PC: for each part a
// friend misses, how I can help (a spare I can trade them, a spare that cannot be traded so we farm it together, a relic
// of mine that gives it, where it drops); and, over everyone's goals, the places where two or more of us need something
// (farm together there), with the rotation or bounty stage of each part. Names, not ids, so two game versions still
// meet. Pure: no page.
'use strict';

(function (global) {
  const GOALS_MAX = 40, MISSING_MAX = 60, NAME_MAX = 80, FARM_KINDS = ['Mission', 'Activity', 'Key', 'Sortie', 'Enemy'];
  const str = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');
  const n0 = v => Math.max(0, Math.floor(Number(v) || 0));

  // What I send: { goals: [{ item, n, missing: [{ part, n }] }], updated }. planned: PantheonGoals.plan(...).goals;
  // nameOf(id) -> a name.
  function mine(planned, nameOf, now) {
    const goals = [];
    for (const g of planned || []) {
      if (!g || g.done || !g.goal || !g.goal.item) continue;
      const missing = (g.missing || []).map(m => ({ part: str(nameOf(m.id), NAME_MAX), n: Math.min(n0(m.count), 999999) })).filter(m => m.part && m.n > 0).slice(0, MISSING_MAX);
      const item = str(nameOf(g.goal.item), NAME_MAX);
      if (item && missing.length) goals.push({ item, n: Math.max(1, n0(g.goal.count)), missing });
    }
    return { goals: goals.slice(0, GOALS_MAX), updated: n0(now) };
  }
  function clean(d) {
    if (!d || typeof d !== 'object') return null;
    const goals = (Array.isArray(d.goals) ? d.goals : []).slice(0, GOALS_MAX).map(g => g && ({
      item: str(g.item, NAME_MAX), n: Math.max(1, n0(g.n)),
      missing: (Array.isArray(g.missing) ? g.missing : []).slice(0, MISSING_MAX).map(m => m && ({ part: str(m.part, NAME_MAX), n: n0(m.n) })).filter(m => m && m.part && m.n > 0)
    })).filter(g => g && g.item && g.missing.length);
    return { goals, updated: n0(d.updated) };
  }

  // How I can help a friend with their goals. friend: { name, data } (clean()); o: { spare(part) -> n I can do without,
  // tradable(part) -> bool, relicsFor(part) -> [my relic names that give it], sourcesOf(part) -> drop sources }.
  // Returns [{ item, part, n, ways: [{ kind: give | together | relic | farm, n?, relics?, where? }] }], parts I can help
  // with first.
  function helpFor(friend, o) {
    const out = [], spare = o.spare || (() => 0), tradable = o.tradable || (() => false), relicsFor = o.relicsFor || (() => []), sourcesOf = o.sourcesOf || (() => []);
    for (const g of (friend && friend.data && friend.data.goals) || []) {
      for (const m of g.missing) {
        const ways = [], s = n0(spare(m.part));
        if (s > 0) ways.push(tradable(m.part) ? { kind: 'give', n: Math.min(s, m.n) } : { kind: 'together', n: s });
        const relics = relicsFor(m.part) || [];
        if (relics.length) ways.push({ kind: 'relic', relics: relics.slice(0, 5) });
        const where = places(sourcesOf(m.part)).slice(0, 3);
        if (where.length) ways.push({ kind: 'farm', where });
        out.push({ item: g.item, part: m.part, n: m.n, ways });
      }
    }
    const rank = x => (x.ways.some(w => w.kind === 'give') ? 0 : x.ways.some(w => w.kind === 'relic' || w.kind === 'together') ? 1 : x.ways.length ? 2 : 3);
    return out.sort((a, b) => rank(a) - rank(b) || a.part.localeCompare(b.part));
  }
  // Where something drops, best chance first, relics left out (relic matching covers them): [{ where, kind, rotation, chance }].
  function places(sources) {
    return (Array.isArray(sources) ? sources : []).filter(s => s && FARM_KINDS.includes(s.kind) && s.where)
      .map(s => ({ where: String(s.where), kind: s.kind, rotation: s.rotation ? String(s.rotation) : '', chance: Number(s.chance) || 0 }))
      .sort((a, b) => b.chance - a.chance);
  }

  // Shared farming: over the goals of people ([{ id, name, data }], me included), the places where two or more of them
  // miss something, most people first. Returns [{ where, kind, people: [{ id, name, parts: [{ part, rotation, chance }] }] }].
  function farming(people, sourcesOf) {
    const at = new Map();
    for (const p of people || []) {
      const seen = new Set();
      for (const g of (p.data && p.data.goals) || []) for (const m of g.missing) {
        if (seen.has(m.part.toLowerCase())) continue;
        seen.add(m.part.toLowerCase());
        const best = new Map();   // each place once per part: its best rotation or stage
        for (const s of places(sourcesOf(m.part))) if (!best.has(s.where) || best.get(s.where).chance < s.chance) best.set(s.where, s);
        for (const s of best.values()) {
          if (!at.has(s.where)) at.set(s.where, { where: s.where, kind: s.kind, people: new Map() });
          const e = at.get(s.where);
          if (!e.people.has(p.id)) e.people.set(p.id, { id: p.id, name: p.name, parts: [] });
          e.people.get(p.id).parts.push({ part: m.part, rotation: s.rotation, chance: s.chance });
        }
      }
    }
    return [...at.values()].map(e => ({ where: e.where, kind: e.kind, people: [...e.people.values()] })).filter(e => e.people.length >= 2)
      .sort((a, b) => b.people.length - a.people.length || b.people.reduce((n, x) => n + x.parts.length, 0) - a.people.reduce((n, x) => n + x.parts.length, 0) || a.where.localeCompare(b.where));
  }
  // The friends who miss the same part as me: [{ id, name, item }].
  function sameNeed(part, friends) {
    const k = String(part || '').toLowerCase(), out = [];
    for (const f of friends || []) {
      const g = ((f.data && f.data.goals) || []).find(x => x.missing.some(m => m.part.toLowerCase() === k));
      if (g) out.push({ id: f.id, name: f.name, item: g.item });
    }
    return out;
  }
  // Whether players can trade a thing, by the game's rules as its id and name show them: mods, arcanes, stances and
  // Warframe augments (not Flawed or Umbral mods or Focus ways; of the cosmetics under Upgrades/Skins only the syndicates'
  // armor and the old Arcane helmets), relics, Prime parts and blueprints (not Forma), syndicate and Prisma weapons, Baro Ki'Teer's
  // Wraith and Vandal weapons (those built from parts cannot, their blueprints can), Ayatan sculptures, Captura scenes, songs, companion precepts, damaged Necramech parts and Abyssal
  // beacons. Everything else (resources, non-Prime parts and blueprints) cannot be traded. Checked on 2026-12-20 against
  // the wiki's tradeable flags in app/data/wiki/shops.json (what shops sell).
  const PRIME_PART = /\b(Blueprint|Barrel|Receiver|Stock|Blade|Blades|Handle|Hilt|Neuroptics|Chassis|Systems|Link|Grip|String|Upper Limb|Lower Limb|Gauntlet|Ornament|Pouch|Stars|Head|Disc|Boot|Carapace|Cerebrum|Band|Buckle|Harness|Wings|Guard|Chain)$/;
  // (2026-12-25) The few resources that can be traded, by name: the wiki's Category:Tradeable_Resources and Focus Lens
  // pages, read 2026-12-25 [S]. It lists them one by one, so it wins over the shop flags. Every other resource (Orokin
  // Cells, Kuva, Endo, Forma, Greater Lenses ...) cannot be traded. Fish: the wiki's Trading page names them and that
  // category does not, so Pantheon leaves them out.
  const TRADE_RESOURCES = new Set(('Abyssal Beacon|Baro Void-Signal|Cabochon Embolos|Corpus Void Key|Damaged Necramech Casing|Damaged Necramech Engine|Damaged Necramech Pod|Damaged Necramech Weapon Barrel|Damaged Necramech Weapon Pod|'
    + 'Damaged Necramech Weapon Receiver|Damaged Necramech Weapon Stock|Enter Nihil\'s Oubliette|Esher Devar|Faceted Tiametrite|Goblite Tears|Heart Noctrul|Heart Nyth|Marquise Thyst|Marquise Veridos|Mutalist Alad V Assassinate Key|'
    + 'Mutalist Alad V Nav Coordinate|Proof Fragment|Purged Dagonic|Purified Heciphron|Radian Sentirum|Radiant Zodian|Smooth Phasmin|Star Amarast|Star Crimzian|Stellated Necrathene|Tear Azurite|Trapezium Xenorhast').toLowerCase().split('|'));
  const LENS = /^((Eidolon )?(Madurai|Vazarin|Naramon|Unairu|Zenurik) Lens|(Eidolon|Lua) Lens Blueprint|Ayatan (Amber|Cyan) Star)$/i;
  // Mods that cannot be traded though their ids look like any other's: the Daily Tribute's primed ones, Amalgam mods and
  // a few more. From the game's own flags in warframe-public-export-plus (ExportUpgrades, read 2026-12-25) [S].
  const NO_TRADE_MOD = /^(Flawed\b.*|Amalgam .*|Primed (Fury|Shred|Sure Footed|Vigor|Charged Chamber)|Helminth Ferocity|Resilient Focus|Magnetic Might|Cannonade|Mentor's Legacy)$/;
  // Built from parts, so the finished weapon stays with its owner (its blueprint and parts can be traded), and weapons
  // Baro Ki'Teer sells that can be traded without a Prisma, Wraith or Vandal in their name. Both from the game's own
  // flags in warframe-public-export-plus 0.6.15 (ExportWeapons, read 2026-12-27) [S].
  const NO_TRADE_WEAPON = /^((Strun|Furax|Latron|Twin Vipers|Gorgon|Karak|Ignis) Wraith|(Snipetron|Braton|Lato|Imperator|Spectra|Dera) Vandal|Gammacor|Exalted Prime Blade)$/;
  const TRADE_WEAPON = /^(Mara Detron|Gotva Prime|Vastilok|Vericres|Zylok)$/;
  // The cosmetics that can be traded (ExportCustoms, the same day) [S].
  const TRADE_SKIN = /^Arcane .+ Helmet$|^(Hexis (Arm Plates|Chest Plate|Spurs)|Suda (Arm Spurs|Chest Piece|Leg Spurs)|Meridian (Arm Spurs|Chest Plate|Leg Spurs)|Lokan (Arm Plates|Chest Piece|Knee Spurs)|Ostron (Arm Guards|Chest Guard|Leg Guards)|Perrin (Arm Guards|Chest Piece|Leg Guards)|Red Veil (Arm Insignia|Chest Piece|Knee Guards)|Solaris (Arm Guards|Chest Marker|Leg Spurs))$/;
  // flags (optional, the lead on 2026-12-20: "where an item is in shops.json, let the wiki's trade flag win"): the
  // shop table's flags by id (tradeFlags()); an id there is decided by its flag, the rule decides the rest.
  function tradable(id, name, flags) {
    const i = String(id || ''), n = String(name || '');
    if (TRADE_RESOURCES.has(n.toLowerCase()) || LENS.test(n)) return true;
    if (/\/Randomized\//.test(i)) return false;   // a Riven can be traded, but each has stats of its own: a name says too little for a list
    if (flags && flags.has(plainOf(i))) return flags.get(plainOf(i));
    if (/\/Projections\//.test(i)) return true;
    if (/\/Focus\/\w*LensOstron$/.test(i)) return true;   // Eidolon lenses
    if (/^\/Lotus\/(Weapons|Powersuits)\//.test(i) && NO_TRADE_WEAPON.test(n)) return false;
    if (/^\/Lotus\/Weapons\//.test(i) && TRADE_WEAPON.test(n)) return true;
    if (/\/Upgrades\/Skins\//.test(i)) return TRADE_SKIN.test(n);
    if (/\/Upgrades\/Focus\/|\/Sets\/(Umbra|Sacrifice)\//.test(i)) return false;
    if (/\/Upgrades\//.test(i)) return !NO_TRADE_MOD.test(n);
    // A Warframe part cannot be traded once it is built; its blueprint can (the wiki's Trading page, 2026-12-25).
    if (/\/WarframeRecipes\/\w+Component$/.test(i)) return false;
    if (/\/SongItems\//.test(i)) return /\bPrime\b/.test(n);   // Prime themes; Somachord songs cannot be traded
    if (/\/Powersuits\/.*(Augment\w*Card|DisablePassiveMod)$|\/Weapons\/.*Augment$|\/MeleeTrees\/|\/Weapons\/Syndicates\/|\/FusionTreasures\/|\/PhotoboothTile|\/PhotoBooth\/|Precepts?\/|\/BeastWeapons\/Stances\/|\/InfestedMicroplanet\/Resources\/Mechs\/|\/Keys\/SyndicateCacheHunt/.test(i)) return true;
    if (/\b(Wraith|Vandal|Prisma)\b/.test(n)) { const plan = / Blueprint$/.test(n); if (plan ? /\/Recipes\/Weapons\//.test(i) : /^\/Lotus\/(Weapons|Types\/Sentinels)\//.test(i)) return true; }
    return /\bPrime\b/.test(n) && !/^Forma\b/.test(n) && (/\/Recipes\//.test(i) || PRIME_PART.test(n));
  }
  // An id without its StoreItems part (codex.js keeps the id rules).
  const plainOf = id => (global.PantheonCodex ? global.PantheonCodex.idOf(id) : String(id || ''));
  // The wiki's trade flags from the shop table (app/data/wiki/shops.json, raw or prepared): id -> true when a ware with
  // that id says it can be traded, false when none does (a ware without the flag cannot be traded).
  function tradeFlags(table) {
    const flags = new Map();
    for (const shop of Object.values((table && table.shops) || {})) for (const w of (shop && shop.wares) || []) {
      for (const id of Array.isArray(w.types) ? w.types : []) { const k = plainOf(id); flags.set(k, flags.get(k) === true || w.trade === true); }
    }
    return flags;
  }
  // "Rotation C", "Stage 3" and the like as the tables name them, or ''.
  const rotationText = r => (!r ? '' : /^[A-D]$/.test(r) ? 'Rotation ' + r : r);

  const api = { FARM_KINDS, mine, clean, helpFor, places, farming, sameNeed, tradable, tradeFlags, rotationText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonHelpGoals = api;
})(typeof window !== 'undefined' ? window : globalThis);
