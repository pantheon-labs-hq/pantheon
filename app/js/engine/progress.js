// Pantheon engine: account progress (Lugh). Pure functions, no file or network access.
// How far the account is against everything the game data lists: mastery by kind of gear, quests, the star chart.
// Input: the catalogue (PantheonGameData.buildCatalogue), the raw export lists it needs, and the account
// (PantheonAccount.buildAccount, whose `progress` part carries mastery XP, quests and star chart nodes).
'use strict';

(function (global) {
  // Kinds of gear that give mastery, and the XP one rank squared is worth (Warframes and companions 1,000,
  // weapons 500: rank = floor(sqrt(XP / that))).
  // (Index plan step 2, 2026-12-19) K-Drive boards and the Plexus too: the wiki (Mastery Rank, Mastery Points, read
  // 2026-12-19) counts "Warframes, Companions, Archwings, K-Drive Boards, the Plexus, and Necramechs" at 200 mastery a
  // rank, and its Total Mastery table has K-Drives (5) and Plexus (1). It lists no Atomicycle or Kaithe: they give none.
  const KINDS = { 'Warframe': 1000, 'Archwing': 1000, 'Necramech': 1000, 'Companion': 1000, 'K-Drive': 1000, 'Plexus': 1000,
    'Primary': 500, 'Secondary': 500, 'Melee': 500, 'Arch-gun': 500, 'Arch-melee': 500, 'Companion weapon': 500, 'Amp': 500 };
  // The kinds in the one kind tree's order (PantheonKinds, engine/kinds.js), so Lugh lists them as Mimir does; a kind
  // the tree does not name goes last.
  const ORDER = (function () {
    const tree = global.PantheonKinds && Array.isArray(global.PantheonKinds.TREE) ? global.PantheonKinds.TREE : [];
    const out = [];
    for (const top of tree) for (const sub of (top && top.subs) || [top]) for (const c of (sub && sub.categories) || []) if (KINDS[c] && out.indexOf(c) < 0) out.push(c);
    for (const k of ['Warframe', 'Primary', 'Secondary', 'Melee', 'Companion', 'Companion weapon', 'Archwing', 'Arch-gun', 'Arch-melee', 'Necramech', 'K-Drive', 'Amp', 'Plexus']) if (out.indexOf(k) < 0) out.push(k);
    return out;
  })();
  // A row's kind for mastery. Modular gear gives mastery once for the one part that names it (WARFRAME Wiki, Mastery
  // Rank, Mastery Points, and Amp, read 2026-12-19): a K-Drive board by its deck, a Zaw by its strike, a Kitgun by its
  // chamber, an Amp by its prism (the wiki: "seven Prisms plus the Mote Amp and Sirocco", 9 in all), a MOA or a Hound by
  // its model (head). DE files those parts with the secondaries. The Plexus is its harness; a Warframe's own Kavat or
  // Hound (Venari, Venari Prime, Brysko's Laika, filed as Special) is a companion. Anything else: its category.
  // modularPart: the part kinds that stand for a whole thing ('' for any other row).
  const PART_KINDS = [
    [/\/Hoverboard\/.*Deck$/, 'K-Drive'],
    [/\/ModularMelee(\d*|Infested)\/Tips?\//, 'Melee'],   // (the Plague strikes are under ModularMeleeInfested/Tips/)
    [/\/SolarisUnited\/(Primary|Secondary)\/.*\/Barrel\/|\/InfKitGun\/Barrels\//, 'Secondary'],
    [/\/MoaPets\/MoaPetParts\/MoaPetHead|\/ZanukaPets\/ZanukaPetParts\/ZanukaPetPartHead/, 'Companion']
  ];
  function modularPart(row) {
    const id = String((row && row.id) || '');
    for (const [re, kind] of PART_KINDS) if (re.test(id)) return kind;
    return '';
  }
  function masteryKind(row) {
    const id = String((row && row.id) || ''), part = modularPart(row);
    if (part) return part;
    if (/\/CrewShip\/RailJack\/DefaultHarness$/.test(id)) return 'Plexus';
    if (/^\/Lotus\/Powersuits\/.*\/(Hound|Kavat)\/[^/]*Suit$/.test(id)) return 'Companion';
    return row ? row.category : '';
  }
  // An Amp gives mastery by its prism (its id under .../Barrel/, the Mote's AmpTrainingBarrel) and the Drifter's
  // Sirocco; scaffolds, braces and their blueprints do not.
  function ampCounts(row) { const id = String((row && row.id) || ''); return /\/Barrel\/|AmpTrainingBarrel$|\/DrifterPistol\//.test(id); }
  // (2026-12-19, data convergence step 1b) THE rule for "mastered", used by every page (Lugh, Muninn's ring and its
  // count, the arsenal's `mastered` in PantheonAccount) and, in the helper, by helper/Pantheon.Mastery.psm1: a thing is
  // mastered once its mastery XP reaches the XP of the rank that gives its full mastery (per x top x top).
  // The top rank: the game data's maxLevelCap when it gives one (40 on every Kuva, Tenet and Coda weapon and the
  // Paracesis, 52 things on 2026-12-18); 40 for Necramechs; else 30. Without the game data's row (an arsenal item), the
  // name says it: Kuva, Tenet, Coda, Dual Coda, Paracesis, and the Kuva/Tenet weapons' innate-damage upgrade.
  // (0.1.89) A thing with no game-data entry and no name (an id the build does not list yet, as the helper meets it in
  // an inventory or DE's profile) is told by its folder: Necramechs (EntratiMech), Kuva (KuvaLich), Tenet (BoardExec),
  // Coda (InfestedLich) and the Paracesis (BallasSword).
  const TOP_40_FOLDERS = /\/EntratiMech\/|\/KuvaLich\/|\/GrnKuvaLich|\/BoardExec\/|\/InfestedLich\/|\/BallasSword\//;
  function topRank(row) {
    const r = row || {}, cap = Number(r.maxLevelCap != null ? r.maxLevelCap : r.entry && r.entry.maxLevelCap) || 0;
    if (cap > 30) return cap;
    if (!r.entry && !r.name && TOP_40_FOLDERS.test(String(r.id || ''))) return 40;
    return r.category === 'Necramech' || r.source === 'MechSuits' || /^(Kuva|Tenet|Coda|Dual Coda) /.test(r.name || '') || /Paracesis/.test(r.name || '') ||
      /InnateDamageRandomMod/.test(r.upgradeType || '') ? 40 : 30;
  }
  // Rank 40 gear: Necramechs, Kuva / Tenet / Coda weapons, Paracesis (topRank).
  function maxRank(row) { return topRank(row); }
  // XP a rank squared by an arsenal list's key (the inventory's own list names), for things with no catalogue row.
  const PER_BY_SOURCE = { Suits: 1000, SpaceSuits: 1000, MechSuits: 1000, Sentinels: 1000, KubrowPets: 1000, MoaPets: 1000, Horses: 1000,
    LongGuns: 500, Pistols: 500, Melee: 500, SpaceGuns: 500, SpaceMelee: 500, OperatorAmps: 500, SentinelWeapons: 500 };
  // The rule for a catalogue row: { per, top }, or null when the row is nothing that gives mastery.
  function masteryRule(row) { return masterable(row) ? { per: KINDS[masteryKind(row)], top: topRank(row) } : null; }
  // The rule for an arsenal item ({ source: the inventory list, name, upgradeType }) or, given, its catalogue row.
  function arsenalRule(item, row) {
    const byRow = row ? masteryRule(row) : null;
    if (byRow) return byRow;
    const i = item || {};
    return { per: Number(i.perRank) || PER_BY_SOURCE[i.source] || 500, top: topRank(i) };
  }
  function isMastered(xp, rule) { return !!rule && (Number(xp) || 0) >= rule.per * rule.top * rule.top; }
  // Each game id's mastery XP: the account's XPInfo, raised to its gear item's XP when that is higher (the arsenal's
  // XP carries what EE.log saw since the copy), so every count starts from the same XP.
  function xpByType(account) {
    const xp = new Map();
    for (const x of (account && account.progress && account.progress.xp) || []) if (x && x.type) xp.set(x.type, Math.max(xp.get(x.type) || 0, Number(x.xp) || 0));
    for (const a of (account && account.arsenal) || []) if (a && a.type && xp.has(a.type) && Number(a.xp) > xp.get(a.type)) xp.set(a.type, Number(a.xp));
    return xp;
  }
  // (2026-12-19, the lead's normalising plan) THE rule from mastery XP to rank: every page and the helper's copy of the
  // account (engine/account.js) call this one. rank = floor(sqrt(XP / affinity per rank)), within 0 and the cap.
  // Affinity per rank is 1,000 for Warframes, companions, Archwings, Necramechs, K-Drives (and the Atomicycle and Kaithe,
  // which the game files with them) and for a Warframe's own hound or kavat (Brysko's Laika, Khora's Venari: a
  // SpecialItems entry that is not a weapon); 500 for everything else. WARFRAME Wiki, Affinity, Level Requirements
  // (https://wiki.warframe.com/w/Affinity, read 2026-12-19, [S]): "a Warframe or Companion needs 1000 x level2".
  // kind: the inventory list ('Suits', 'LongGuns', 'SpecialItems' ...), a catalogue category ('Warframe', 'Primary' ...),
  // a game id, or { source|category, id } (a SpecialItems entry needs its id to tell a hound from a weapon); an older
  // caller's number (affinity per rank) is taken as it is. cap: the top rank; else topRank's rule for that kind.
  // Total: unknown kinds count 500, XP that is missing, negative or not a number is rank 0, a bad cap is the default.
  const PER_1000_LISTS = new Set(['Suits', 'SpaceSuits', 'MechSuits', 'Sentinels', 'KubrowPets', 'MoaPets', 'Hoverboards', 'Motorcycles', 'Horses']);
  const PER_1000_CATEGORIES = new Set(['Warframe', 'Archwing', 'Necramech', 'Companion', 'K-Drive', 'Atomicycle', 'Kaithe']);
  // An exalted weapon's (or a second body's) id under /Lotus/Powersuits/ by its last part, read off every SpecialItems
  // entry in DE's export of 2026-12-18 (36 of them: DoomSword, ExaltedBow, BryskoRevolver, OrionSuit ...).
  const EXALTED_PART = /Weapon|Melee|Claws|Bow|Book|Fist|Staff|Sniper|Pistols|Sword|Revolver|Erupt|Punch|Shank|Whip|Blade|Lash|Talons|Gun|Rifle|Glaive|OrionSuit/;
  function perRankOf(kind) {
    if (typeof kind === 'number') return Number.isFinite(kind) && kind > 0 ? kind : 500;
    const k = kind && typeof kind === 'object' ? kind : { source: kind, id: kind };
    const list = String(k.source || k.category || ''), id = String(k.id || ''), last = id.split('/').pop();
    if (PER_1000_LISTS.has(list) || PER_1000_CATEGORIES.has(list)) return 1000;
    if (!id.startsWith('/Lotus/')) return 500;
    // A Warframe's own companion (SpecialItems: Brysko's Laika BryskoHoundSuit, Khora's Venari KhoraKavatPowerSuit).
    if (/\/(Hound|Kavat)\//.test(id) && /Suit$/.test(last)) return 1000;
    // A MOA's or a Hound's model (its head part) stands for the companion built on it: 1,000.
    if (/MoaPetHead|ZanukaPetPartHead/.test(last)) return 1000;
    // Parts of modular gear (Moa, Hound, K-Drive parts) are filed with the secondaries: 500, the built thing has its own id.
    if (/Parts\//.test(id)) return 500;
    // Companions and vehicles by their folders (Sentinels, Kubrows, Kavats, Vulpaphylas, Predasites, Moas, Hounds, K-Drives,
    // the Atomicycle and the Kaithe); their own weapons (Moa and Hound guns) are 500.
    if (/\/(SentinelPowersuits|KubrowPet|CatbrowPet|CreaturePets|MoaPets|ZanukaPets|Hoverboard|Motorcycle|ErsatzHorse)\b/.test(id)) return /Weapon/.test(last) ? 500 : 1000;
    // Warframes, Archwings and Necramechs; the exalted weapons that share the folder are 500.
    if (/^\/Lotus\/Powersuits\//.test(id)) return EXALTED_PART.test(last) ? 500 : 1000;
    return 500;
  }
  function rankOf(xp, kind, cap) {
    const per = perRankOf(kind);
    let top = Number(cap);
    if (!Number.isFinite(top) || top <= 0) {
      const k = kind && typeof kind === 'object' ? kind : { source: typeof kind === 'string' ? kind : '', id: typeof kind === 'string' ? kind : '' };
      top = topRank({ category: k.category || (k.source === 'MechSuits' || /EntratiMech|\/Mech\//.test(String(k.id || '')) ? 'Necramech' : ''), source: k.source || '', name: k.name || '', maxLevelCap: k.maxLevelCap, upgradeType: k.upgradeType || '' });
    }
    top = Math.max(0, Math.min(1000, Math.floor(top)));
    const x = Number(xp);
    if (!Number.isFinite(x) || x <= 0) return 0;
    return Math.max(0, Math.min(top, Math.floor(Math.sqrt(x / per))));
  }

  // (Index plan step 1, 2026-12-19) THE rule for "owned", beside the one for "mastered": every page asks these instead
  // of looking through the account itself. A thing is owned when the account holds at least one of it now: a copy in
  // the arsenal (gear), or a count above 0 in its resources, blueprints, gear items (consumables) or mods. Ids are
  // compared by the one id rule (PantheonCodex.sameId: with or without the shop part). Total: no account, no id or a
  // broken account list is "not owned", 0.
  function idKey(id) { const C = global.PantheonCodex; return C && C.idOf ? C.idOf(id) : String(id == null ? '' : id); }
  function listOf(account, key) { const v = account && account[key]; return Array.isArray(v) ? v : []; }
  // xpByType for one account, worked out once while its lists stay the same (the index asks for every thing in turn).
  const xpKept = typeof WeakMap === 'function' ? new WeakMap() : null;
  function xpOnce(account) {
    if (!xpKept || !account || typeof account !== 'object') return xpByType(account);
    const p = account.progress, kept = xpKept.get(account);
    if (kept && kept.xp === (p && p.xp) && kept.arsenal === account.arsenal) return kept.map;
    const map = xpByType(account);
    xpKept.set(account, { xp: p && p.xp, arsenal: account.arsenal, map });
    return map;
  }
  // The account's holdings by id, worked out once while its lists stay the same: { copies: id -> [arsenal items],
  // counts: id -> how many (copies, resources, blueprints, gear, mods) }.
  const OWNED_LISTS = ['arsenal', 'resources', 'blueprints', 'consumables', 'mods'];
  const heldKept = typeof WeakMap === 'function' ? new WeakMap() : null;
  function heldOf(account) {
    const kept = heldKept && account && typeof account === 'object' ? heldKept.get(account) : null;
    if (kept && OWNED_LISTS.every(k => kept.lists[k] === account[k])) return kept;
    const copies = new Map(), counts = new Map(), add = (k, n) => { if (k && n > 0) counts.set(k, (counts.get(k) || 0) + n); };
    for (const a of listOf(account, 'arsenal')) {
      if (!a || !a.type) continue;
      const k = idKey(a.type);
      if (!copies.has(k)) copies.set(k, []);
      copies.get(k).push(a); add(k, 1);
    }
    for (const key of ['resources', 'blueprints', 'consumables']) for (const e of listOf(account, key)) if (e && e.type) add(idKey(e.type), Math.max(0, Number(e.count) || 0));
    for (const m of listOf(account, 'mods')) if (m && m.type) add(idKey(m.type), Math.max(0, Number(m.copies) || 0));
    const out = { copies, counts, lists: {} };
    if (account && typeof account === 'object') { for (const k of OWNED_LISTS) out.lists[k] = account[k]; if (heldKept) heldKept.set(account, out); }
    return out;
  }
  function copiesIn(account, id) {
    const k = idKey(id);
    return k && account ? (heldOf(account).copies.get(k) || []).slice() : [];
  }
  function ownedCount(account, id) {
    const k = idKey(id);
    return !account || !k ? 0 : heldOf(account).counts.get(k) || 0;
  }
  function isOwned(account, id) { return ownedCount(account, id) > 0; }
  // Everything the account says of one thing, for "Your copy" and the shared states (PantheonStates):
  // { owned, count, copies: [{ custom, rank, max, forma, mastered }], masterable, mastered, rank, max, builtBefore,
  //   states: { owned, notOwned, mastered, levelling: { rank, max } | null, builtBefore, mrLocked } }
  // row: its catalogue row when there is one (for the mastery rule, the top rank and the Mastery Rank it needs). null
  // when there is no account.
  function copyOf(account, id, row) {
    if (!account || typeof account !== 'object') return null;
    const k = idKey(id || (row && row.id));
    const copies = copiesIn(account, k).map(a => ({ custom: a.customName || null, rank: Number(a.rank) || 0, max: Number(a.maxRank) || 30, forma: Number(a.forma) || 0, mastered: !!a.mastered }));
    const count = ownedCount(account, k), owned = count > 0;
    const xp = k ? xpOnce(account).get(k) || 0 : 0;
    const rule = (row && masterable(row) ? masteryRule(row) : null) || (copiesIn(account, k)[0] ? arsenalRule(copiesIn(account, k)[0]) : null);
    const isMasterable = !!rule;
    // A thing of the mastery count is mastered when the account's own mastery XP says so, as mastery() counts it: a pet at
    // rank 30 that was never gilded gave none, and the list called it mastered while the count above it did not. The copy's
    // own rank tells it where that XP can't: a K-Drive, a thing outside the count, or an account that keeps no such XP.
    const xpKept = ((account.progress && account.progress.xp) || []).length > 0;
    const byCopy = !(row && masterable(row)) || !xpKept || /\/Hoverboard\//.test(k);
    const mastered = (byCopy && copies.some(c => c.mastered)) || (isMasterable && isMastered(xp, rule));
    const rank = rule ? rankOf(xp, rule.per, rule.top) : 0, max = rule ? rule.top : 0;
    const builtBefore = !owned && isMasterable && xp > 0;
    const best = copies.reduce((b, c) => (!b || c.rank > b.rank ? c : b), null);
    const need = row && row.entry ? Number(row.entry.masteryReq) || 0 : 0, mr = account.summary ? Number(account.summary.mr) : NaN;
    const states = {
      owned, notOwned: !owned, mastered,
      levelling: owned && isMasterable && !mastered ? { rank: best ? best.rank : rank, max: best ? best.max : max } : null,
      builtBefore,
      mrLocked: need > 0 && Number.isFinite(mr) && mr < need ? need : null
    };
    return { owned, count, copies, masterable: isMasterable, mastered, rank, max, builtBefore, states };
  }
  // Just the states (an object for PantheonStates / codexCard); {} with no account.
  function statesOf(account, id, row) { const c = copyOf(account, id, row); return c ? c.states : {}; }

  // Is this catalogue row something a player can level for mastery? Left out: Conclave copies, things the game hides
  // from the codex, and anything with no name.
  function masterable(row) {
    if (!row || !row.name || typeof row.id !== 'string') return false;
    // (Left out too: blueprints, and the Doppelganger Grimoire, an enemy double's copy of the Grimoire: the wiki counts 148
    // secondaries with one Grimoire.)
    if (/\/PvP|PvPVariant|\/Conclave\//i.test(row.id) || /Blueprint$/.test(row.id) || /Doppelganger/.test(row.id)) return false;
    const kind = masteryKind(row);
    // DE hides some things that give mastery from its codex: a Warframe's own Kavat or Hound (the wiki counts Venari and
    // Venari Prime with the Kavats, Laika with the Hounds) and the Hounds' weapons (its "Hound Weapons 3").
    if ((kind === 'Companion' && row.category === 'Special') || /\/ZanukaPets\/ZanukaPetMeleeWeapon/.test(row.id)) return true;
    if (row.entry && row.entry.excludeFromCodex) return false;
    if (modularPart(row) || kind === 'Plexus') return true;
    if (!KINDS[row.category] || !row.entry) return false;
    if (row.category === 'Amp' && !ampCounts(row)) return false;
    // The weapon list also holds the parts of modular gear (Zaw, Kitgun, amp, K-Drive and pet parts), filed with the
    // secondaries and carrying no weapon slot. Those are left out: modular gear is mastered by what is built from
    // its parts, which the game data does not list as things of their own.
    if (row.file === 'ExportWeapons' && ['Primary', 'Secondary', 'Melee'].includes(row.category) && row.entry.slot == null) return false;
    return true;
  }

  // Mastery by kind. Returns { kinds: [{ name, total, mastered, levelling: [{ id, name, rank, max }] (owned, not at
  // its top rank), unowned: [{ id, name, masteryReq }] (never levelled to the top and not owned) }], total, mastered }.
  // "Mastered" = its mastery XP has reached the top rank's, owned or not (a mastered thing you sold stays mastered).
  // (2026-12-20, Muninn and Lugh speed pass) Kept per catalogue: the rows that give mastery, each once, with its kind and
  // rule. A catalogue is made anew for each game data build (main.js loadCatalogueNow), never changed in place, so a
  // new build misses on its own. masterable() tests every row's id with several patterns; over the 21,544 rows of a
  // real catalogue that was most of a page draw, and a draw asked more than once.
  const MASTERABLE_KEPT = new WeakMap();
  function masterableRows(catalogue) {
    if (!Array.isArray(catalogue)) return [];
    let rows = MASTERABLE_KEPT.get(catalogue);
    if (rows) return rows;
    rows = []; const seen = new Set();
    for (const row of catalogue) {
      if (!masterable(row) || seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push({ row, kind: masteryKind(row), rule: masteryRule(row) });
    }
    MASTERABLE_KEPT.set(catalogue, rows);
    return rows;
  }
  // mastery()'s answer, kept per catalogue and account: an account is made anew for each reading (main.js
  // refreshAccounts: PantheonAccount.buildAccount), never changed in place, so a new reading or import misses on its
  // own. The answer is shared: read it, don't change it.
  const MASTERY_KEPT = new WeakMap(), NO_ACCOUNT = {};
  function mastery(catalogue, account) {
    const cKey = Array.isArray(catalogue) ? catalogue : null, aKey = account && typeof account === 'object' ? account : NO_ACCOUNT;
    let byAccount = cKey ? MASTERY_KEPT.get(cKey) : null;
    if (byAccount && byAccount.has(aKey)) return byAccount.get(aKey);
    const m = masteryOf(catalogue, account);
    if (cKey) { if (!byAccount) MASTERY_KEPT.set(cKey, byAccount = new WeakMap()); byAccount.set(aKey, m); }
    return m;
  }
  function masteryOf(catalogue, account) {
    const xp = xpByType(account);
    const owned = new Set(((account && account.arsenal) || []).map(a => a.type));
    // Modular gear in the arsenal is one generic item whose main part tells it (the arsenal's picture): that part's row
    // is owned. A K-Drive (which needs no gilding) is also mastered or at that board's rank, whichever id the game
    // keeps its XP under; the others earn mastery only once gilded, so their mastery XP is the account's own (XPInfo).
    const board = new Map();
    for (const a of (account && account.arsenal) || []) {
      if (!a || !a.picture || a.picture === a.type) continue;
      owned.add(a.picture);
      if (!/\/Hoverboard\//.test(String(a.picture))) continue;
      const was = board.get(a.picture);
      board.set(a.picture, { mastered: !!(a.mastered || (was && was.mastered)), xp: Math.max(Number(a.xp) || 0, was ? was.xp : 0) });
    }
    const byKind = new Map(ORDER.map(k => [k, { name: k, total: 0, mastered: 0, levelling: [], unowned: [] }]));
    for (const { row, kind: kindName, rule } of masterableRows(catalogue)) {
      const kind = byKind.get(kindName), per = rule.per, max = rule.top;
      if (!kind) continue;
      const b = board.get(row.id), x = Math.max(xp.get(row.id) || 0, b ? b.xp : 0);
      const rank = rankOf(x, per, max);
      kind.total++;
      if (isMastered(x, rule) || (b && b.mastered)) { kind.mastered++; continue; }
      if (owned.has(row.id)) kind.levelling.push({ id: row.id, name: row.name, rank, max });
      else kind.unowned.push({ id: row.id, name: row.name, masteryReq: Number(row.entry && row.entry.masteryReq) || 0, rank });
    }
    const kinds = [...byKind.values()].filter(k => k.total);
    for (const k of kinds) { k.levelling.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name)); k.unowned.sort((a, b) => a.masteryReq - b.masteryReq || a.name.localeCompare(b.name)); }
    return { kinds, total: kinds.reduce((s, k) => s + k.total, 0), mastered: kinds.reduce((s, k) => s + k.mastered, 0) };
  }

  // Quests: the game's quest list (ExportKeys entries that are quest chains) against the account's.
  // Returns { total, done, list: [{ id, name, state: 'done' | 'started' | 'not started' }] }.
  // (A name DE writes in capitals, "AWAKENING", is shown as the other quests are.)
  const questName = k => (global.PantheonLabels ? global.PantheonLabels.name(k.uniqueName, k.name) : k.name);
  function quests(keys, account) {
    const mine = new Map(((account && account.progress && account.progress.quests) || []).map(q => [q.type, q.done]));
    const list = [];
    for (const k of keys || []) {
      if (!k || !k.uniqueName || !k.name || !/KeyChain$/.test(k.uniqueName)) continue;
      list.push({ id: k.uniqueName, name: questName(k), state: mine.get(k.uniqueName) === true ? 'done' : mine.has(k.uniqueName) ? 'started' : 'not started' });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    return { total: list.length, done: list.filter(q => q.state === 'done').length, list };
  }

  // The star chart: the game's nodes (ExportRegions) against the account's completed ones. A node counts once it has
  // been completed; Steel Path once it carries the Steel Path tier.
  // Returns { total, done, steel, planets: [{ name, total, done, steel, left: [node names] }] }.
  function starChart(regions, account) {
    const mine = new Map(((account && account.progress && account.progress.nodes) || []).map(n => [n.tag, n]));
    const planets = new Map();
    for (const r of regions || []) {
      if (!r || !r.uniqueName || !r.systemName || !r.name) continue;
      if (!planets.has(r.systemName)) planets.set(r.systemName, { name: r.systemName, total: 0, done: 0, steel: 0, left: [] });
      const p = planets.get(r.systemName), n = mine.get(r.uniqueName);
      p.total++;
      if (n && n.completes > 0) p.done++; else p.left.push(r.name);
      if (n && n.tier >= 1) p.steel++;
    }
    const list = [...planets.values()].sort((a, b) => a.name.localeCompare(b.name));
    const sum = k => list.reduce((s, p) => s + p[k], 0);
    return { total: sum('total'), done: sum('done'), steel: sum('steel'), planets: list };
  }

  const api = { ORDER, masteryKind, modularPart, mastery, masterableRows, quests, starChart, masterable, maxRank, rankOf, perRankOf, KINDS, isOwned, ownedCount, copyOf, statesOf, topRank, masteryRule, arsenalRule, isMastered, xpByType, PER_BY_SOURCE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonProgress = api;
})(typeof window !== 'undefined' ? window : globalThis);
