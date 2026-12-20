// Pantheon engine: overframe.gg build links, read and written (s57, 2026-12-04; the owner: "Yes, build it"). Pure
// functions: no file, network or page access. The way the link is made was worked out on overframe.gg's own new-build
// page (docs/planning/34-overframe-links.md):
//
//   https://overframe.gg/build/new/<item id>/<any slug>/?bs=<base64 of JSON>
//   JSON: [1, <item id>, <item rank>, <Orokin Reactor or Catalyst: 1 | 0>, [[<id>, <rank>, <slot polarity>], ...]]
//
// Slots: 0-7 the eight mods in the game's own order (Overframe's 7 is the game's slot 1, top left: Pantheon's mods[k] is
// Overframe's [7 - k], the flip account.js makes for the game's configs), then by kind:
//   Warframe: 8 aura, 9 Exilus, 10 and 11 arcanes      melee: 8 stance, 9 Exilus, 10 arcane      gun: 8 Exilus, 9 arcane
// An empty slot is [0, 0, <polarity>] (the slot keeps its polarity). Polarities are Overframe's own numbers, DE's AP_
// names in order: 0 none (AP_UNIVERSAL), 1 AP_ATTACK, 2 AP_DEFENSE, 3 AP_TACTIC, 4 AP_POWER, 5 AP_PRECEPT, 6 AP_FUSION,
// 7 AP_WARD, 8 AP_UMBRA, 9 AP_ANY (Omni, the "*": an Omni or Stance Forma's, and Dante's aura slot from the start).
// (2026-12-19) 6 is read as none: AP_FUSION is the retired Koneksi, which no slot has (DE's export never names it); 9
// is read as Omni, which was read as none before. The slot polarities are the ones PantheonLoadout.POLARITIES lists.
// (2026-12-19) Pantheon's letters for kinds are its own, in two vocabularies kept apart (Overframe's data has no
// letters: its pages name an item's slot by slotType, "Suits", "LongGuns", "Pistols", "Melee", "Sentinels", "MechSuits",
// "SpaceGuns" ..., and its categories, "warframe", "primary", "pet", "archwing", "mech"):
//   an item's link layout (LAYOUT, SLOTS, ctx.kindOf, ctx.exaltedKind, toLink's weaponKind): F a Warframe, M a melee
//     weapon, R a gun (ranged), K a beast's claws, X an exalted weapon (M or R), C a companion, V an Archwing or
//     Necramech, A a weapon with mods only;
//   the kind of saved build (fromPage's kind, the page's saved builds and its PAN1 share codes): F a Warframe build,
//     W a weapon build, G a gear build (a companion, Archwing or Necramech, kept by /api/gearbuilds).
// A gun was 'G' in the first, so 'G' meant a gun here and gear there.
// Overframe's ids are its own: app/data/overframe/ids.json pairs each with DE's unique name, read from Overframe's pages
// (a program cannot ask overframe.gg: it answers with a browser check). Not in a link: Archon shards, Helminth, Focus.
'use strict';

(function (global) {
  // (normalise) Overframe's numbers 0-9 from the shared vocabulary (app/data/vocab.json, each polarity's overframe).
  const POLARITY = Array.from({ length: 10 }, (_, i) => PantheonVocab.polarityOfOverframe(i));
  const MAX_LINK = 12000;   // a whole loadout of twelve items is about 3,000
  // (K: a beast's claws, 8 mods and its Posture mod at 8, seen on a saved Huras Claws build; kept in the Exilus place.)
  const LAYOUT = { F: { size: 12, aura: 8, exilus: 9, arcanes: [10, 11] }, M: { size: 11, stance: 8, exilus: 9, arcanes: [10] }, R: { size: 10, exilus: 8, arcanes: [9] }, K: { size: 9, exilus: 8, arcanes: [] } };
  // (s57) Overframe's damage-type numbers (its scripts' DT_ enum, DE's order) for a Valence bonus, by Pantheon's element names.
  // (2026-12-19) The seven the game gives as a Valence bonus only (DE's InnateDamage mods: Heat, Cold, Electricity,
  // Toxin, Impact, Magnetic, Radiation), as the helper keeps (Pantheon.Builds.psm1 ValenceElements) and
  // PantheonLoadout.cleanBuild: a link naming Puncture (1) or Slash (2) reads as no bonus.
  const VALENCE = { 0: 'Impact', 3: 'Heat', 4: 'Cold', 5: 'Electricity', 6: 'Toxin', 8: 'Radiation', 10: 'Magnetic' };
  // (s57) Rivens. Overframe's riven numbers (its own riven type records, the game's ...RandomModRare) and, for each, its
  // number for every stat the type can roll, by the game's stat tag without "Weapon" in front and "Mod" behind (read
  // from the __id Overframe puts on each of the game's UpgradeEntries, 2026-12-04). Kitgun and Zaw rivens are listed
  // for reading; Pantheon builds neither.
  const RIVEN_PATH = '/Lotus/Upgrades/Mods/Randomized/';
  const RIVEN_TYPES = { 2498: 'PlayerMeleeWeaponRandomModRare', 2499: 'LotusRifleRandomModRare', 2500: 'LotusShotgunRandomModRare', 2501: 'LotusPistolRandomModRare',
    2502: 'LotusModularMeleeRandomModRare', 2503: 'LotusModularPistolRandomModRare', 2504: 'LotusArchgunRandomModRare' };
  const GUN = ['ArmorPiercingDamage', 'CritChance', 'CritDamage', 'ElectricityDamage', 'FireDamage', 'FireRate', 'FreezeDamage', 'ImpactDamage', 'ProcTime', 'SlashDamage', 'StunChance', 'ToxinDamage',
    'AmmoMax', 'ClipMax', 'DamageAmount', 'FireIterations', 'ProjectileSpeed', 'PunctureDepth', 'RecoilReduction', 'ReloadSpeed', 'FactionDamageCorpus', 'FactionDamageGrineer', 'FactionDamageInfested', 'ZoomFov'];
  const MELEE = ['MeleeDamage', 'ArmorPiercingDamage', 'ImpactDamage', 'SlashDamage', 'CritChance', 'CritDamage', 'ElectricityDamage', 'FireDamage', 'FreezeDamage', 'ToxinDamage', 'ProcTime',
    'MeleeFactionDamageCorpus', 'MeleeFactionDamageGrineer', 'MeleeFactionDamageInfested', 'FireRate', 'StunChance', 'ComboDuration'];
  const MELEE_MORE = ['SlideAttackCritChance', 'MeleeRangeInc', 'MeleeFinisherDamage'], MELEE_COMBO = ['MeleeComboEfficiency', 'MeleeComboInitialBonus', 'MeleeComboPointsOnHit', 'MeleeComboBonusOnHit'];
  const numbered = (start, list) => { const o = {}; list.forEach((t, i) => { o[start + i] = t; }); return o; };
  const without = (list, gone) => list.filter(t => gone.indexOf(t) < 0);
  const RIVEN_STATS = {
    2498: Object.assign(numbered(1, MELEE), numbered(20, MELEE_MORE), numbered(162, MELEE_COMBO)),
    2499: numbered(23, GUN),
    2500: numbered(47, without(GUN, ['ZoomFov'])),
    2501: numbered(70, GUN),
    2502: Object.assign(numbered(94, MELEE), numbered(113, MELEE_MORE), numbered(166, MELEE_COMBO)),
    2503: numbered(116, GUN),
    2504: numbered(140, without(GUN, ['ProjectileSpeed', 'FactionDamageInfested']))
  };
  const rivenShort = tag => String(tag || '').replace(/^Weapon/, '').replace(/Mod$/, '');
  const rivenTypeOf = path => { const tail = String(path || '').split('/').pop(); const k = Object.keys(RIVEN_TYPES).find(n => RIVEN_TYPES[n] === tail); return k ? Number(k) : null; };

  // The id table from ids.json's shape ({ prefix, ids: [[id, path without prefix]] }).
  function table(data) {
    const byId = new Map(), byPath = new Map(), prefix = (data && typeof data.prefix === 'string') ? data.prefix : '';
    for (const r of (data && Array.isArray(data.ids)) ? data.ids : []) {
      if (!Array.isArray(r) || typeof r[0] !== 'number' || typeof r[1] !== 'string') continue;
      const path = prefix + r[1];
      byId.set(r[0], path);
      if (!byPath.has(path)) byPath.set(path, r[0]);
    }
    // (s57) Overframe's ability numbers (for a Helminth ability): [[id, path, name]].
    const abById = new Map(), abByName = new Map();
    for (const r of (data && Array.isArray(data.abilities)) ? data.abilities : []) {
      if (!Array.isArray(r) || typeof r[0] !== 'number' || typeof r[1] !== 'string') continue;
      const a = { id: r[0], path: prefix + r[1], name: String(r[2] || '') };
      abById.set(a.id, a); if (a.name && !abByName.has(a.name.toLowerCase())) abByName.set(a.name.toLowerCase(), a);
    }
    return { byId, byPath, size: byId.size, abById, abByName };
  }

  const b64decode = s => (typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary'));
  const b64encode = s => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'));
  const whole = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

  // A pasted link (or the bare bs value) as { ok, itemId, rank, reactor, slots: [[id, rank, polarity]] }, or
  // { ok: false, error }.
  function parseLink(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return { ok: false, error: 'Paste an Overframe build link.' };
    if (t.length > MAX_LINK) return { ok: false, error: 'That is too long to be an Overframe build link.' };
    let code = t;
    const m = /(?:^|[?&])bs=([A-Za-z0-9+/=_%-]+)/.exec(t);
    if (m) code = m[1];
    else if (/overframe\.gg\/build\/\d+/i.test(t)) return { ok: false, page: true, error: 'That is a link to a build saved on Overframe: Pantheon opens that page to read it (Read from Overframe).' };
    else if (/^https?:/i.test(t)) return { ok: false, error: 'That link has no build in it (no "?bs=").' };
    try { code = decodeURIComponent(code); } catch (e) { /* kept as it is */ }
    code = code.replace(/-/g, '+').replace(/_/g, '/');
    let data;
    try { data = JSON.parse(b64decode(code)); } catch (e) { return { ok: false, error: 'The build in that link could not be read.' }; }
    if (!Array.isArray(data) || data[0] !== 1 || !Array.isArray(data[4])) return { ok: false, error: 'The build in that link is in a form Pantheon does not know' + (Array.isArray(data) && data[0] !== 1 ? ' (version ' + String(data[0]).slice(0, 5) + ')' : '') + '.' };
    const itemId = whole(data[1], 1, 1e7);
    if (itemId == null) return { ok: false, error: 'The link names no item.' };
    const roll = x => Math.max(0, Math.min(1, Number(x) || 0));
    const pair = x => (Array.isArray(x) && whole(x[0], 1, 1e4) != null ? [whole(x[0], 1, 1e4), roll(x[1])] : null);
    const slots = data[4].slice(0, 16).map(s => {
      if (!Array.isArray(s)) return [0, 0, 0];
      const out = [whole(s[0], 0, 1e7) || 0, whole(s[1], 0, 30) || 0, whole(s[2], 0, 9) || 0];
      // A riven carries its stats in its slot: [type, rank, slot polarity, [[stat, roll] x up to 3], [stat, roll] or none,
      // Mastery Rank, its own polarity, rerolls]; a roll runs 0 (the stat's least) to 1 (its most), as Pantheon's does.
      if (RIVEN_TYPES[out[0]] && Array.isArray(s[3])) out.push(s[3].slice(0, 3).map(pair).filter(Boolean), pair(s[4]), whole(s[5], 0, 40) || 8, whole(s[6], 0, 9) || 0, whole(s[7], 0, 9999) || 0);
      return out;
    });
    // (s57) An Incarnon weapon with Overframe's Incarnon switch on carries three more entries; the last lists the perk chosen
    // in each evolution tier from the second on: its place in that tier's list from 1, 0 for none (seen on a Braton Prime;
    // Overframe's tiers are Pantheon's, perk for perk in the same order, for all 97 Incarnon weapons, 2026-12-04).
    // (A Valence bonus alone adds entry 6 only; Incarnon brings entries 6 to 8.)
    const incarnon = data.length >= 8, evo = Array.isArray(data[7]) ? data[7].slice(0, 6).map(n => whole(n, 0, 9) || 0) : [];
    // Entry 6: a Warframe's Helminth ability [its ability slot from 0, Overframe's ability number], or a weapon's Valence
    // bonus ["<damage type number>", 0.6] (both seen on Overframe's page 2026-12-04).
    const sixth = Array.isArray(data[5]) ? data[5].slice(0, 2) : null;
    return { ok: true, itemId, rank: whole(data[2], 0, 40) == null ? 30 : whole(data[2], 0, 40), reactor: data[3] === 1 || data[3] === true, slots, incarnon, evo, sixth };
  }

  // The parsed link as a saved build. tbl: table(); ctx: { kindOf(path) -> 'F' (Warframe) | 'M' (melee) | 'R' (gun) |
  // null, isAura(path), isArcane(path), topRank(path) (a mod's or arcane's top rank), newId, nameOf(path), perkTiers(path)
  // (an Incarnon weapon's evolution tiers from the second: [[perk id, ...], ...], [] for none) }.
  // Returns { ok, kind ('F' | 'W'), item (path), build, placed: [paths], unknown: [Overframe ids not in the table],
  // left: [paths that are not a mod or arcane Pantheon knows] } or { ok: false, error }.
  function toBuild(parsed, tbl, ctx) {
    if (!parsed || !parsed.ok) return parsed || { ok: false, error: 'Nothing to read.' };
    const c = ctx || {}, item = tbl.byId.get(parsed.itemId);
    if (!item) return { ok: false, error: 'Pantheon\'s list of Overframe\'s items does not have this one (Overframe number ' + parsed.itemId + '). It may be newer than the list.' };
    const kind = c.kindOf ? c.kindOf(item) : null;
    if (!kind || !LAYOUT[kind]) return { ok: false, error: 'Overframe\'s item ' + (c.nameOf ? c.nameOf(item) || item : item) + ' is not a Warframe or a weapon Pantheon builds.' };
    const L = LAYOUT[kind], s = parsed.slots, unknown = [], left = [], placed = [];
    const at = i => s[i] || [0, 0, 0];
    const slot = (i, arcane) => {
      const x = at(i);
      if (!x[0]) return null;
      if (RIVEN_TYPES[x[0]]) {
        // A riven: its type in the slot, and its stats on the build (each stat's tag and value from ctx.rivenStat).
        const type = RIVEN_PATH + RIVEN_TYPES[x[0]], names = RIVEN_STATS[x[0]] || {}, buffs = x[3] || [], curse = x[4];
        const stat = (p, isCurse) => { const short = names[p[0]]; const got = short && c.rivenStat ? c.rivenStat(type, short, x[1], buffs.length, curse ? 1 : 0, isCurse, p[1]) : null; if (!got) unknown.push('riven stat ' + p[0]); return got ? { tag: got.tag, value: got.value, curse: isCurse, roll: p[1] } : null; };
        riven = { rank: Math.min(8, x[1]), polarity: POLARITY[x[6]] || '', stats: buffs.map(p => stat(p, false)).concat(curse ? [stat(curse, true)] : []).filter(Boolean), mr: x[5], rerolls: x[7] };
        placed.push(type);
        return { id: type, rank: 0, riven: true };
      }
      const path = tbl.byId.get(x[0]);
      if (!path) { unknown.push(x[0]); return null; }
      if (arcane ? !(c.isArcane && c.isArcane(path)) : (c.isArcane && c.isArcane(path))) { left.push(path); return null; }
      const top = c.topRank ? Number(c.topRank(path)) : NaN;
      placed.push(path);
      return { id: path, rank: Number.isFinite(top) ? Math.max(0, Math.min(top, x[1])) : x[1] };
    };
    const pol = i => POLARITY[at(i)[2]] || '';
    let riven = null;
    const mods = [], mpol = [];
    for (let k = 0; k < 8; k++) { mods.push(slot(7 - k)); mpol.push(pol(7 - k)); }
    const name = ((c.nameOf ? c.nameOf(item) : '') || 'Build') + ' (from Overframe)';
    let build;
    if (kind === 'F') {
      build = { id: c.newId || '', name: name.slice(0, 50), notes: '', frame: item, mods, aura: slot(L.aura), exilus: slot(L.exilus) };
      const arcs = L.arcanes.map(i => slot(i, true));
      if (arcs.some(Boolean)) build.arcanes = arcs;
      build.polarities = { mods: mpol, aura: pol(L.aura), exilus: pol(L.exilus) };
      const h = parsed.sixth, ab = h && whole(h[1], 1, 1e7) != null && tbl.abById ? tbl.abById.get(whole(h[1], 1, 1e7)) : null;
      if (h && ab && ab.name) build.helminth = { ability: ab.name, slot: (whole(h[0], 0, 3) || 0) + 1 };
      else if (h && h[1]) unknown.push('ability ' + h[1]);
    } else {
      const v = parsed.sixth, el = v ? VALENCE[whole(v[0], 0, 30)] : '';
      build = { id: c.newId || '', name: name.slice(0, 50), notes: '', weapon: item, mods, valence: el ? { element: el, percent: Math.max(0, Math.min(60, Math.round((Number(v[1]) || 0.6) * 1000) / 10)) } : { element: '', percent: 0 }, exilus: slot(L.exilus), stance: L.stance != null ? slot(L.stance) : null };
      const arc = L.arcanes.length ? slot(L.arcanes[0], true) : null;
      if (riven) build.riven = riven;
      if (arc) build.arcane = arc;
      build.polarities = { mods: mpol, exilus: pol(L.exilus), stance: L.stance != null ? pol(L.stance) : '' };
      // Its Incarnon evolutions: each tier's chosen perk by its place in Pantheon's list of that tier, the Incarnon form on.
      if (parsed.incarnon) {
        const tiers = c.perkTiers ? c.perkTiers(item) || [] : [];
        build.perks = tiers.map((t, i) => { const n = parsed.evo[i] || 0; return n > 0 && t[n - 1] ? t[n - 1] : null; });
        build.use = { evo: true, frame: null, shards: null };
      }
    }
    // An aura in a mod slot, or a mod in the aura slot, is left out rather than guessed.
    if (kind === 'F' && c.isAura) {
      build.mods = build.mods.map(m => (m && c.isAura(m.id) ? (left.push(m.id), null) : m));
      if (build.aura && !c.isAura(build.aura.id)) { left.push(build.aura.id); build.aura = null; }
    }
    return { ok: true, kind: kind === 'F' ? 'F' : 'W', item, build, placed, unknown, left, rank: parsed.rank, reactor: parsed.reactor };
  }

  // A saved build as an Overframe link. kind 'F' (a Warframe build) or 'W' (a weapon build); weaponKind 'M', 'R' or 'K' for a
  // weapon. opts: { rank (30), reactor (true), slug }. Returns { ok, url, missing: [paths Overframe's list lacks, left
  // out of the link] } or { ok: false, error }.
  function toLink(kind, build, tbl, weaponKind, opts) {
    const o = opts || {}, b = build || {}, missing = [];
    const item = kind === 'F' ? b.frame : b.weapon, itemId = tbl.byPath.get(item);
    if (!itemId) return { ok: false, error: 'Overframe\'s list (as Pantheon holds it) does not have this ' + (kind === 'F' ? 'Warframe' : 'weapon') + '.' };
    const L = LAYOUT[kind === 'F' ? 'F' : weaponKind === 'M' ? 'M' : weaponKind === 'K' ? 'K' : 'R'];
    const polNum = p => { const i = p ? POLARITY.indexOf(p) : -1; return i > 0 ? i : 0; };   // (AP_ANY, Omni: 9, the "*")
    const one = (ref, p) => {
      if (!ref || !ref.id) return [0, 0, polNum(p)];
      const rt = rivenTypeOf(ref.id);
      if (rt && b.riven) {
        // A riven: each stat by Overframe's number for its tag on this riven type, with its roll (o.rivenRoll works one
        // out from a value typed by hand).
        const back = {}; for (const [n, t] of Object.entries(RIVEN_STATS[rt] || {})) back[t] = Number(n);
        const st = (b.riven.stats || []).filter(s => s && back[rivenShort(s.tag)]), buffs = st.filter(s => !s.curse).slice(0, 3), cur = st.find(s => s.curse);
        const roll = s => { let r = s.roll; if (r == null && o.rivenRoll) r = o.rivenRoll(ref.id, s.tag, b.riven.rank, buffs.length, cur ? 1 : 0, !!s.curse, s.value); return Math.max(0, Math.min(1, r == null ? 0.5 : Number(r))); };
        for (const s of (b.riven.stats || [])) if (s && !back[rivenShort(s.tag)]) missing.push('riven stat ' + s.tag);
        return [rt, Math.max(0, Math.min(8, Number(b.riven.rank) || 0)), polNum(p), buffs.map(s => [back[rivenShort(s.tag)], roll(s)]), cur ? [back[rivenShort(cur.tag)], roll(cur)] : null,
          Math.max(8, Math.min(16, Number(b.riven.mr) || 8)), polNum(b.riven.polarity) || 0, Math.max(0, Number(b.riven.rerolls) || 0)];
      }
      const id = tbl.byPath.get(ref.id);
      if (!id) { missing.push(ref.id); return [0, 0, polNum(p)]; }
      return [id, Math.max(0, Math.min(30, Math.floor(Number(ref.rank) || 0))), polNum(p)];
    };
    const P = b.polarities || {}, mp = Array.isArray(P.mods) ? P.mods : [];
    const slots = new Array(L.size);
    for (let k = 0; k < 8; k++) slots[7 - k] = one((b.mods || [])[k], mp[k]);
    // (2026-12-19) An aura slot with no polarity is written as none (0), no longer as the "*" (9): 9 is Omni, and a
    // link read back gave the slot an Omni polarity it does not have.
    if (L.aura != null) slots[L.aura] = one(b.aura, P.aura);
    if (L.stance != null) slots[L.stance] = one(b.stance, P.stance);
    slots[L.exilus] = one(b.exilus, P.exilus);
    const arcs = kind === 'F' ? (b.arcanes || []) : [b.arcane];
    L.arcanes.forEach((i, n) => { slots[i] = one(arcs[n] || null, ''); });
    const rank = whole(o.rank, 0, 40) == null ? 30 : whole(o.rank, 0, 40), head = [1, itemId, rank, o.reactor === false ? 0 : 1, slots];
    // A Warframe's Helminth ability (entry 6: [its slot from 0, Overframe's number]).
    if (kind === 'F' && b.helminth && b.helminth.ability && tbl.abByName) {
      const ab = tbl.abByName.get(String(b.helminth.ability).toLowerCase());
      if (ab) head.push([Math.max(0, Math.min(3, (Number(b.helminth.slot) || 1) - 1)), ab.id]); else missing.push('Helminth: ' + b.helminth.ability);
    }
    // A weapon's Valence bonus (entry 6) and Incarnon evolutions (entry 8: each tier's perk by its place).
    const dt = kind !== 'F' && b.valence && b.valence.element ? Object.keys(VALENCE).find(k => VALENCE[k] === b.valence.element) : null;
    const perks = kind !== 'F' && Array.isArray(b.perks) ? b.perks : [], evo = kind !== 'F' && (perks.some(Boolean) || (b.use && b.use.evo));
    if (dt != null) head.push([String(dt), Math.round((Number(b.valence.percent) || 60) * 10) / 1000]);
    if (evo) {
      const tiers = o.perkTiers ? o.perkTiers(item) || [] : [];
      if (dt == null) head.push(null);
      head.push(null, tiers.map((t, i) => { const n = perks[i] ? t.indexOf(perks[i]) + 1 : 0; return n > 0 ? n : 0; }));
    }
    const code = b64encode(JSON.stringify(head));
    const slug = String(o.slug || 'build').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'build';
    return { ok: true, url: 'https://overframe.gg/build/new/' + itemId + '/' + slug + '/?bs=' + code.replace(/\+/g, '%2B'), missing };
  }

  // ---- Whole loadouts (s57, the owner: "overframe can build a whole loadout config. Make that also compatible") ----
  // Overframe's build page holds a loadout as three parts of the link: bs (the item shown), slot (which loadout slot
  // that is, by the game's own inventory names) and loadout (every other item, "<slot>:<its bs>" joined by commas).
  // The address keeps the Warframe's id. Seen 2026-12-04 with every slot filled; the number of entries in each item's
  // bs: Suits 12, LongGuns / Pistols / HeavyWeapons / MechGuns / SpaceGuns 10, Melee 11, Sentinels 10, SentinelWeapons 8,
  // MechSuits 12, SpaceSuits 8, SpaceMelee 8. An item with mods only lists them all in reverse (the last is the top
  // left slot): seen on a Carrier Prime's ten.
  // Each Overframe slot -> Pantheon's loadout slot (PantheonLoadout) and how its bs is laid out: F, R, M as above;
  // C a companion (its mods only), V an Archwing or Necramech (mods only), A a weapon with mods only.
  const SLOTS = [
    { of: 'Suits', slot: 'frame', kind: 'F' }, { of: 'LongGuns', slot: 'primary', kind: 'R' }, { of: 'Pistols', slot: 'secondary', kind: 'R' },
    { of: 'Melee', slot: 'melee', kind: 'M' }, { of: 'HeavyWeapons', slot: 'archgun', kind: 'R' }, { of: 'Sentinels', slot: 'companion', kind: 'C', size: 10 },
    { of: 'SentinelWeapons', slot: 'companionWeapon', kind: 'A', size: 8 }, { of: 'MechSuits', slot: 'necramech', kind: 'V', size: 12 },
    { of: 'MechGuns', slot: 'necramechGun', kind: 'R' }, { of: 'SpaceSuits', slot: 'archwing', kind: 'V', size: 8 },
    { of: 'SpaceGuns', slot: 'archwingGun', kind: 'R' }, { of: 'SpaceMelee', slot: 'archwingMelee', kind: 'A', size: 8 },
    // (s57) Exalted weapons (Exalted1-3; a melee one or a gun, told by ctx.exaltedKind) and a beast's claws, which
    // Overframe keeps in the companion weapon's slot (told by their path, Types/Friendly/Pets/BeastWeapons).
    { of: 'Exalted1', slot: 'exalted', kind: 'X' }, { of: 'Exalted2', slot: 'exalted2', kind: 'X' }, { of: 'Exalted3', slot: 'exalted3', kind: 'X' },
    { of: 'SentinelWeapons', slot: 'companionClaws', kind: 'K' }];
  const CLAWS = /\/BeastWeapons\//;
  const slotByOf = of => SLOTS.find(s => s.of === of) || null, slotByOurs = slot => SLOTS.find(s => s.slot === slot) || null;

  // A pasted link as the items it holds: { ok, items: [{ of (Overframe's slot, '' when the link names none), parsed }] }.
  // A link of one build (no slot) gives one item with of ''.
  function parseLoadout(text) {
    const t = String(text == null ? '' : text).trim();
    const one = parseLink(t);
    if (!one.ok) return one;
    let params = null;
    try { params = new URL(/^https?:/i.test(t) ? t : 'https://overframe.gg/?' + t.replace(/^\?/, '')).searchParams; } catch (e) { params = null; }
    const shown = params && params.get('slot') ? String(params.get('slot')) : '';
    const items = [{ of: slotByOf(shown) ? shown : '', parsed: one }];
    for (const part of ((params && params.get('loadout')) || '').split(',').slice(0, 16)) {
      const at = part.indexOf(':');
      if (at < 1) continue;
      const of = part.slice(0, at), p = parseLink('bs=' + part.slice(at + 1).replace(/ /g, '+'));   // (a + read as a space)
      if (slotByOf(of) && p.ok && !items.some(x => x.of === of)) items.push({ of, parsed: p });
    }
    return { ok: true, items };
  }

  // One item of a loadout as the build Pantheon keeps for its slot: the saved-build shape of a Warframe (F), a weapon
  // (R, M, A: { weapon, mods, exilus, stance, arcane, polarities }), a companion ({ kind: 'companion', item, mods }) or
  // an Archwing or Necramech ({ kind: 'vehicle', item, mods }). Returns { ok, slot, kind, build, placed, unknown, left }
  // or { ok: false, error }.
  function itemBuild(of, parsed, tbl, ctx) {
    let S = slotByOf(of);
    if (!S) return { ok: false, error: 'Overframe\'s slot "' + String(of).slice(0, 20) + '" is not one Pantheon knows.' };
    if (of === 'SentinelWeapons' && CLAWS.test(tbl.byId.get(parsed.itemId) || '')) S = slotByOurs('companionClaws');
    if (S.kind === 'F' || S.kind === 'R' || S.kind === 'M' || S.kind === 'K' || S.kind === 'X') {
      const k = S.kind === 'X' ? ((ctx && ctx.exaltedKind && ctx.exaltedKind(tbl.byId.get(parsed.itemId))) || 'M') : S.kind;
      const r = toBuild(parsed, tbl, Object.assign({}, ctx, { kindOf: () => k }));
      return r.ok ? Object.assign(r, { slot: S.slot }) : r;
    }
    const item = tbl.byId.get(parsed.itemId);
    if (!item) return { ok: false, error: 'Pantheon\'s list of Overframe\'s items does not have this one (Overframe number ' + parsed.itemId + ').' };
    const c = ctx || {}, unknown = [], left = [], placed = [], n = S.size, s = parsed.slots;
    const mods = [];
    for (let k = 0; k < n; k++) {
      const x = s[n - 1 - k] || [0, 0, 0];
      if (!x[0]) { mods.push(null); continue; }
      const path = tbl.byId.get(x[0]);
      if (!path) { unknown.push(x[0]); mods.push(null); continue; }
      if (c.isArcane && c.isArcane(path)) { left.push(path); mods.push(null); continue; }
      const top = c.topRank ? Number(c.topRank(path)) : NaN;
      placed.push(path); mods.push({ id: path, rank: Number.isFinite(top) ? Math.max(0, Math.min(top, x[1])) : x[1] });
    }
    const pols = []; for (let k = 0; k < n; k++) pols.push(POLARITY[(s[n - 1 - k] || [0, 0, 0])[2]] || '');
    const name = ((c.nameOf ? c.nameOf(item) : '') || 'Build') + ' (from Overframe)';
    const build = S.kind === 'A' ? { id: '', name: name.slice(0, 50), notes: '', weapon: item, mods, valence: { element: '', percent: 0 }, exilus: null, stance: null }
      : { id: '', name: name.slice(0, 50), kind: S.kind === 'C' ? 'companion' : 'vehicle', item, mods };
    build.polarities = { mods: pols.slice(0, 8), exilus: '', stance: '' };
    if (S.kind !== 'A') build.polarities = { mods: pols };
    return { ok: true, slot: S.slot, kind: S.kind, item, build, placed, unknown, left };
  }

  // A slot's build back as one item of an Overframe link: [Overframe slot, bs] or null (with the paths Overframe's list
  // lacks pushed onto `missing`).
  function itemCode(slot, build, tbl, opts, missing) {
    const S = slotByOurs(slot), b = build || {};
    if (!S) return null;
    if (S.kind === 'F' || S.kind === 'R' || S.kind === 'M' || S.kind === 'K' || S.kind === 'X') {
      const k = S.kind === 'X' ? ((opts && opts.exaltedKind && opts.exaltedKind(b.weapon)) || 'M') : S.kind;
      const r = toLink(S.kind === 'F' ? 'F' : 'W', b, tbl, k, opts);
      if (!r.ok) return null;
      for (const m of r.missing) missing.push(m);
      return [S.of, decodeURIComponent(r.url.split('?bs=')[1])];
    }
    const item = S.kind === 'A' ? b.weapon : b.item, itemId = tbl.byPath.get(item);
    if (!itemId) return null;
    const n = S.size, slots = new Array(n);
    for (let k = 0; k < n; k++) {
      const ref = (b.mods || [])[k], id = ref && ref.id ? tbl.byPath.get(ref.id) : 0;
      if (ref && ref.id && !id) missing.push(ref.id);
      const pol = Math.max(0, POLARITY.indexOf(((b.polarities || {}).mods || [])[k] || 'x'));
      slots[n - 1 - k] = id ? [id, Math.max(0, Math.min(30, Math.floor(Number(ref.rank) || 0))), pol] : [0, 0, pol];
    }
    return [S.of, b64encode(JSON.stringify([1, itemId, S.of === 'MechSuits' ? 40 : 30, 1, slots]))];   // (a Necramech's top rank is 40)
  }
  // A whole loadout as one Overframe link. slots: { <Pantheon slot>: build }. The Warframe is shown first (and its id is
  // the address), else the first item. Returns { ok, url, items (how many went in), missing, skipped: [slots Overframe's
  // list or layout does not take] } or { ok: false, error }.
  function toLoadoutLink(slots, tbl, opts) {
    const missing = [], skipped = [], codes = [];
    const written = new Set();
    for (const S of SLOTS) {
      const b = slots && slots[S.slot];
      // (one item a slot of Overframe's: a beast's claws take the companion weapon's place)
      if (!b || written.has(S.of) || (S.slot === 'companionWeapon' && slots.companionClaws)) continue;
      written.add(S.of);
      const c = itemCode(S.slot, b, tbl, opts, missing);
      if (c) codes.push(c); else skipped.push(S.slot);
    }
    if (!codes.length) return { ok: false, error: 'Nothing in this loadout is in Overframe\'s list as Pantheon holds it.', skipped };
    const first = codes[0], head = JSON.parse(b64decode(first[1])), safe = s => s.replace(/\+/g, '%2B');
    const slug = String((opts && opts.slug) || 'loadout').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'loadout';
    const q = 'bs=' + safe(first[1]) + '&slot=' + first[0] + (codes.length > 1 ? '&loadout=' + codes.slice(1).map(c => c[0] + ':' + encodeURIComponent(c[1])).join(',') : '')   // (as Overframe writes them: = as %3D);
    return { ok: true, url: 'https://overframe.gg/build/new/' + head[1] + '/' + slug + '/?' + q, items: codes.length, missing, skipped };
  }

  // ---- A build saved on Overframe, read from its page (2026-12-18; the owner: "I want Pantheon to be able to read an
  // Overframe URL to determine the build") ----
  // The helper opens the page the player named in its own browser (Pantheon.NewsBrowser.psm1, Read-PantheonOverframePage)
  // and hands back what the page itself holds (PAGE_CONTRACT below; worked out on live pages 2026-12-18: a Warframe, guns,
  // a melee weapon, a Kavat, a Sentinel, an Archwing, an Arch-gun, a Necramech, a Kitgun):
  //   { v: 1, page: '/build/[id]/[[...slug]]', build: { id, name, buildstring, slotType, itemRank, formas,
  //     item: { id, name, path, categories }, shards: [[slot 0-4, shard number, tauforged 1|0]] },
  //     slots: [{ kind: 'mods' | 'arcanes' | 'other', names: [the name the page shows in each slot, '' for empty] }] }
  // buildstring is the same code as a "?bs=" link (parseLink); the page shows each slot's name in the code's own order
  // (its mod slots, then aura or stance and Exilus, then its arcane slots), so a number Pantheon's list lacks is matched by
  // the name the page shows beside it, and every number the list has is checked against that name. When the page's shape
  // or the names stop agreeing, the answer is "Overframe changed its page", never a build guessed from a page we no
  // longer understand.
  const PAGE_ROUTE = '/build/[id]/[[...slug]]';
  // Overframe's Archon shard numbers (its archonshards data: each of DE's 27 ArchonCrystalUpgrade buffs carries an id),
  // as [colour, the buff's id tail without "ArchonCrystalUpgrade" and "Warframe"]. Read 2026-12-18.
  const SHARDS = {
    1: ['Crimson', 'AbilityStrength'], 2: ['Crimson', 'AbilityDuration'], 3: ['Crimson', 'MeleeCritDamage'], 4: ['Crimson', 'PrimaryStatusChance'], 5: ['Crimson', 'SecondaryCritChance'],
    6: ['Amber', 'StartingEnergy'], 7: ['Amber', 'GlobeEffectHealth'], 8: ['Amber', 'GlobeEffectEnergy'], 9: ['Amber', 'CastingSpeed'], 10: ['Amber', 'ParkourVelocity'],
    11: ['Azure', 'HealthMax'], 12: ['Azure', 'ShieldMax'], 13: ['Azure', 'EnergyMax'], 14: ['Azure', 'ArmourMax'], 15: ['Azure', 'Regen'],
    16: ['Topaz', 'HPBoostFromImpact'], 17: ['Topaz', 'BlastProc'], 18: ['Topaz', 'WeaponCritBoostFromHeat'], 19: ['Topaz', 'RadiationDamageBoost'],
    20: ['Violet', 'ElectricDamageBoost'], 21: ['Violet', 'ElectricDamage'], 22: ['Violet', 'CritDamageBoost'], 23: ['Violet', 'Equilibrium'],
    24: ['Emerald', 'ToxinDamage'], 25: ['Emerald', 'ToxinHeal'], 26: ['Emerald', 'CorrosiveDamageBoost'], 27: ['Emerald', 'CorrosiveStack']
  };
  // An item's Overframe categories -> the loadout slot whose layout its code has (a build that is not in a loadout names
  // no slot of its own). Kitguns and Zaws are read but Pantheon does not build them.
  const CATEGORY_SLOT = [['warframe', 'Suits'], ['primary', 'LongGuns'], ['secondary', 'Pistols'], ['melee', 'Melee'], ['archgun', 'HeavyWeapons'],
    ['archmelee', 'SpaceMelee'], ['archwing', 'SpaceSuits'], ['mech', 'MechSuits'], ['pet', 'Sentinels'], ['sentinel', 'Sentinels'], ['sentinelweapon', 'SentinelWeapons'], ['companionweapon', 'SentinelWeapons']];
  const MODULAR = /^(kitgun|zaw|modular)/;
  const CHANGED = 'Overframe changed its page, and Pantheon no longer reads it safely';

  // A pasted text as an Overframe page to open: { ok, id, url } for a build saved on Overframe (overframe.gg/build/<n>/...),
  // { ok: false, link: true } for a "?bs=" link (read without opening anything), { ok: false } otherwise.
  function pageLink(text) {
    const t = String(text == null ? '' : text).trim();
    if (t.length > 600) return { ok: false };
    if (/[?&]bs=/.test(t)) return { ok: false, link: true };
    const m = /^(?:https?:\/\/)?(?:www\.)?overframe\.gg\/build\/(\d{1,9})(?:\/([A-Za-z0-9_-]{0,200}))?(?:\/[A-Za-z0-9_-]{0,300})?\/?(?:[?#].*)?$/i.exec(t);
    if (!m || Number(m[1]) < 1) return { ok: false };
    return { ok: true, id: Number(m[1]), url: 'https://overframe.gg/build/' + Number(m[1]) + '/' + (m[2] ? m[2].toLowerCase() + '/' : '') };
  }

  const fold = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const cleanName = s => String(s || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();

  // The page's answer (above) as a build for Pantheon. tbl: table(); ctx: as for toBuild, plus pathByName(name, 'mod' |
  // 'arcane') (Pantheon's id for a mod or arcane by its name) and shardStat(tail) (Pantheon's name for a shard buff).
  // Returns { ok, kind ('F' a Warframe, 'W' a weapon, 'G' a gear build: a companion, Archwing or Necramech), save (the helper's route that
  // checks and keeps it), build, item, placed, unknown: [{ slot, name }], left, byName: [{ slot, name, path }], shards,
  // notCarried: [what the page holds that the build does not] } or { ok: false, error, changed (the page's shape is not
  // the one written down here) }.
  function fromPage(page, tbl, ctx) {
    const c = ctx || {}, fail = (error, changed) => ({ ok: false, error, changed: !!changed });
    if (!page || typeof page !== 'object') return fail(CHANGED + ' (nothing came back from the page).', true);
    if (page.problem === 'not found' || page.page === '/404' || page.page === '/_error') return fail('Overframe has no build at that address (it may have been deleted or made private).');
    if (page.v !== 1 || page.page !== PAGE_ROUTE) return fail(CHANGED + ' (' + (page.problem || 'the page is not a build page as Pantheon knows it') + ').', true);
    const b = page.build;
    if (!b || typeof b.buildstring !== 'string' || !b.item || typeof b.item.path !== 'string' || !/^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(b.item.path) || whole(b.item.id, 1, 1e7) == null)
      return fail(CHANGED + ' (the build\'s data is not where it was).', true);
    const parsed = parseLink(b.buildstring);
    if (!parsed.ok) return fail(CHANGED + ' (the build\'s code: ' + parsed.error + ')', true);
    if (parsed.itemId !== b.item.id) return fail(CHANGED + ' (the build\'s code names another item than the page).', true);
    const cats = (Array.isArray(b.item.categories) ? b.item.categories : []).map(fold);
    const itemName = cleanName(b.item.name).replace(/^<ARCHWING>\s*/i, '');
    // The names the page shows, in the code's slot order.
    const names = [];
    for (const g of Array.isArray(page.slots) ? page.slots : []) if (g && (g.kind === 'mods' || g.kind === 'arcanes') && Array.isArray(g.names)) for (const n of g.names) names.push(cleanName(n));
    if (cats.some(x => MODULAR.test(x))) {
      const shown = names.filter(Boolean);
      return fail('This is a ' + (cats.some(x => /zaw/.test(x)) ? 'Zaw' : 'Kitgun') + ' build (' + (itemName || 'a modular weapon') + '). Pantheon does not build Kitguns or Zaws yet, so it was not added.' + (shown.length ? ' On the page: ' + shown.join(', ') + '.' : ''));
    }
    // Pantheon's list, with the page's own item and the names it shows for numbers the list lacks.
    const t = { byId: new Map(tbl.byId), byPath: tbl.byPath, size: tbl.size, abById: tbl.abById, abByName: tbl.abByName };
    if (!t.byId.has(b.item.id)) t.byId.set(b.item.id, b.item.path);
    else if (t.byId.get(b.item.id) !== b.item.path) return fail(CHANGED + ' (its item number ' + b.item.id + ' is another item in Pantheon\'s list).', true);
    const byName = [], unknown = [];
    let checked = 0, agree = 0;
    parsed.slots.forEach((s, i) => {
      const id = s[0], shown = names[i] || '';
      if (!id || RIVEN_TYPES[id]) return;
      const known = t.byId.get(id);
      if (known) {
        const ours = c.nameOf ? c.nameOf(known) : '';
        if (shown && ours) { checked++; if (fold(ours) === fold(shown)) agree++; }
        return;
      }
      const path = shown && c.pathByName ? c.pathByName(shown) : null;
      if (path) { t.byId.set(id, path); byName.push({ slot: i, name: shown, path }); } else unknown.push({ slot: i, name: shown || ('Overframe number ' + id) });
    });
    // (Overframe's names and the game's differ now and then; most must agree, or the names are not in the code's order.)
    if (checked >= 3 && agree < checked * 0.6) return fail(CHANGED + ' (the names it shows no longer match the build\'s code: ' + agree + ' of ' + checked + ').', true);
    let of = typeof b.slotType === 'string' && slotByOf(b.slotType) ? b.slotType : '';
    if (!of) { const hit = CATEGORY_SLOT.find(([cat]) => cats.indexOf(cat) >= 0); of = hit ? hit[1] : ''; }
    if (!of && c.kindOf) { const k = c.kindOf(b.item.path); of = k === 'F' ? 'Suits' : k === 'M' ? 'Melee' : k === 'R' ? 'LongGuns' : ''; }
    if (!of) return fail('Pantheon does not know what kind of item ' + (itemName || 'this') + ' is (Overframe\'s categories: ' + (cats.join(', ') || 'none') + ').');
    const r = itemBuild(of, parsed, t, c);
    if (!r.ok) return fail(r.error);
    // Unknown slots already counted above are not counted twice.
    const extra = r.unknown.filter(u => typeof u !== 'number');
    const build = r.build, title = cleanName(b.name).slice(0, 60) || ((c.nameOf ? c.nameOf(b.item.path) : '') || itemName || 'Build') + ' (from Overframe)';
    build.name = title;
    const link = 'https://overframe.gg/build/' + (whole(b.id, 1, 1e10) || '') + '/';
    if (r.kind !== 'C' && r.kind !== 'V') build.notes = 'From Overframe: ' + link;
    if (c.newId) build.id = c.newId;
    // Archon shards (a Warframe's), in the page's slot order.
    let shards = 0;
    const notCarried = [];
    if (Array.isArray(b.shards) && b.shards.length) {
      if (r.kind === 'F') {
        const list = [null, null, null, null, null];
        for (const sh of b.shards.slice(0, 5)) {
          const at = whole(sh && sh[0], 0, 4), def = SHARDS[whole(sh && sh[1], 1, 99)];
          if (at == null || !def) { extra.push('Archon shard ' + (sh && sh[1])); continue; }
          const stat = (c.shardStat && c.shardStat(def[1])) || def[1].replace(/([a-z])([A-Z])/g, '$1 $2');
          list[at] = { colour: def[0], stat, tauforged: !!(sh[2]) }; shards++;
        }
        if (shards) build.shards = list;
      } else notCarried.push('Archon shards');
    }
    const kind = r.kind === 'F' ? 'F' : (r.kind === 'C' || r.kind === 'V') ? 'G' : 'W';
    return { ok: true, kind, save: kind === 'W' ? '/api/builds/save' : kind === 'G' ? '/api/gearbuilds/save' : '/api/framebuilds/save', slot: r.slot, of, item: b.item.path, itemName: (c.nameOf && c.nameOf(b.item.path)) || itemName,
      build, placed: r.placed, unknown: unknown.concat(extra.map(u => ({ slot: -1, name: String(u) }))), left: r.left, byName, shards, notCarried, rank: parsed.rank, reactor: parsed.reactor, formas: whole(b.formas, 0, 99), link, checked, agree };
  }

  const api = { POLARITY, LAYOUT, MAX_LINK, RIVEN_TYPES, RIVEN_STATS, rivenShort, SLOTS, SHARDS, PAGE_ROUTE, table, parseLink, toBuild, toLink, parseLoadout, itemBuild, itemCode, toLoadoutLink, pageLink, fromPage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonOverframe = api;
})(typeof window !== 'undefined' ? window : globalThis);
