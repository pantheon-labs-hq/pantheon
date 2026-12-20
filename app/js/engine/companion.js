// Companions (PantheonCompanion, plan 28 step 4, session s52): which mods go on a companion, and its health, shields
// and armour with them. Pure: the companion is its entry in DE's export (ExportSentinels: name, productCategory,
// health, shield, armor), a mod its entry in ExportUpgrades.
// What the export holds (2026-10-28 data, read 2026-11-27): 17 Sentinels and 15 beasts (Kubrows, Kavats, Predasites,
// Vulpaphylas, the Helminth Charger; all filed as KubrowPets). MOAs and Hounds are built from parts and have no entry:
// they have no numbers here. Mods name what they go on in `compatName`: COMPANION (every companion), ROBOTIC and
// Sentinel (Sentinels), BEAST and Claws (beasts), Kubrow, Kavat, or one companion's own name.
// The three stat mods read "+250% Health", "+250% Shield Capacity", "+250% Armor"; the three Link mods "Increase
// Health by +125% of Warframe's Max Health" (and Shield / Max Armor). Taken as: the companion's own figure times one
// plus its percent mods, plus the Link mod's share of the Warframe's figure. ASSUMED, not checked in the game: that
// the Link share is added after the percent mods and not raised by them, and that the export's figures are the
// companion's at the rank the Arsenal shows.
'use strict';

(function (global) {
  const SLOTS = 10;   // a companion's mod slots
  const STATS = ['health', 'shields', 'armor'];
  const LABEL = { health: 'Health', shields: 'Shields', armor: 'Armour', energy: 'Energy' };
  const BASE_KEY = { health: 'health', shields: 'shield', armor: 'armor', energy: 'power' };

  function plain(s) { return String(s || '').replace(/<[^>]+>/g, '').trim(); }
  // (2026-12-19) What a mod says it goes on, as one word: DE writes the three Archwing augments' compatName with a
  // space in front (" Odonata", " Elytron", " Itzal"), which matched nothing.
  function compatOf(mod) { return String((mod && mod.compatName) || '').trim(); }
  // (2026-12-19) Venari and Venari Prime, Khora's kavat. DE files her under SpecialItems in ExportSentinels
  // (/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit, .../KhoraPrimeKavatPowerSuit); in the game she takes companion
  // mods, Kavat mods, and Claws mods and a posture on her claws. The marker: `venari: true` on any record, or DE's
  // own record (SpecialItems under /Powersuits/Khora/Kavat/).
  function isVenari(c) {
    return !!c && (c.venari === true || (c.productCategory === 'SpecialItems' && /^\/Lotus\/Powersuits\/Khora\/Kavat\//.test(String(c.uniqueName || ''))));
  }
  // 'sentinel' or 'beast' ('' for anything else: a K-Drive, a weapon). (2026-12-19: Venari is a beast.) Later the same day: the same maths serves
  // an Archwing ('archwing': DE's SpaceSuits, 5 of them) and a Necramech ('necramech': MechSuits, 2), whose mods DE
  // files under "Archwing" (12 mods) and "Necramech" (28) and words the same way ("+100% Health", "+100% Shield
  // Capacity", "+100% Armor", "+100% Energy Max", "+30% Ability Strength"...). A K-Drive has no entry in the export
  // and its 23 mods change speed and tricks, not these numbers: it has none here.
  function kindOf(c) {
    const p = c && c.productCategory;
    if (isVenari(c)) return 'beast';
    // (s52, later: a MOA or a Hound, made here from the wiki's list of models: robots(). Both are filed as MoaPets.)
    if (p === 'MoaPets') return c.robot === 'hound' ? 'hound' : 'moa';
    return p === 'Sentinels' ? 'sentinel' : p === 'KubrowPets' ? 'beast' : p === 'SpaceSuits' ? 'archwing' : p === 'MechSuits' ? 'necramech' : '';
  }
  // How many mod slots it has: ten on a companion, eight on an Archwing, twelve on a Necramech.
  function slotsOf(c) { const k = kindOf(c); return k === 'archwing' ? 8 : k === 'necramech' ? 12 : SLOTS; }
  // Which of its numbers are shown: a vehicle also has energy and the four ability stats.
  function vehicle(c) { const k = kindOf(c); return k === 'archwing' || k === 'necramech'; }
  // (s54) What a vehicle gains by its full rank, on top of the game data's rank-0 numbers (the wiki's HealthRank30 and
  // ShieldRank30 of each, and its +50 energy; read in the game, 2026-11-30: a Voidrig with Necramech Vitality 4,800
  // health, 1,050 shields and with Necramech Flow 450 energy; an Amesha 900, 420 and 270). The wiki gives the first
  // Odonata 100 health where the others have 250. Mods multiply the full-rank number, as on a Warframe.
  const VEHICLE_GAINS = { archwing: { health: 250, shields: 200, energy: 50 }, necramech: { health: 1000, shields: 200, energy: 50 } };
  function rankGain(c, k) {
    const g = VEHICLE_GAINS[kindOf(c)];
    if (!g || !g[k] || !(Number(c && c[BASE_KEY[k]]) > 0)) return 0;
    return k === 'health' && /^(<ARCHWING> )?Odonata$/.test(String(c.name || '')) ? 100 : g[k];
  }
  // (Wave E round 4 [20], 2026-12-18) What the game adds to the Helminth Charger outside its mods, read on its Upgrades
  // screen (open-gaps C3: 720/340/400 with no mods against the data's 710/330/300; 1,182/340/672 with a config of mods
  // against 1,173/330/574 here, so it is added after the mods, not multiplied by them). The cause is not known (the wiki
  // gives 710/330/300 and nothing more, and companions no longer gain health or shields by rank since Update 34); Helios
  // gets nothing like it, and no other beast was read. `estimate`: read in the game, reason unknown.
  const OUTSIDE_MODS = { 'Helminth Charger': { health: 10, shields: 10, armor: 100, estimate: true } };
  function outsideMods(c, k) { const o = OUTSIDE_MODS[String((c && c.name) || '')]; return o && o[k] ? o[k] : 0; }
  // The words a mod's compatName may hold for this companion.
  function compats(c) {
    const kind = kindOf(c), name = String((c && c.name) || '').replace(/^<ARCHWING> /, '');
    // (2026-12-19) An Archwing takes its plain cousin's augment too (Odonata Prime takes Odonata's Energy Field).
    if (kind === 'archwing') { const cousin = name.replace(/ Prime$/, ''); return cousin !== name ? ['Archwing', name, cousin] : ['Archwing', name]; }
    if (kind === 'necramech') return ['Necramech', name];
    if (kind === 'moa') return ['COMPANION', 'ROBOTIC', 'Moa', name];
    if (kind === 'hound') return ['COMPANION', 'ROBOTIC', 'Hound', name];
    const out = ['COMPANION', name];
    // A Prime or Prisma companion takes its plain cousin's own mods ("Carrier" mods on Carrier Prime).
    const cousin = name.replace(/ Prime$/, '').replace(/^Prisma /, '');
    if (cousin !== name) out.push(cousin);
    if (kind === 'sentinel') out.push('ROBOTIC', 'Sentinel');
    if (kind === 'beast') {
      // (Claws mods are not here: they go on the beast's own weapon, a separate item in the game. Seen on the
      // owner's loadouts, 2026-11-27, read only: a beast's loadout holds a second item, "...PetWeapon".)
      out.push('BEAST');
      // (2026-12-19) DE files a Predasite's own precepts as type KUBROW and a Vulpaphyla's as KAVAT, and in the game a
      // Predasite takes the Kubrow mods (Mecha Recharge) and a Vulpaphyla the Kavat mods (the Tek set); their kind's
      // own precept carries a compatName of its own: PREDASITE (Volatile Parasite), VULPAPHYLA (Martyr Symbiosis).
      if (/ Predasite$/.test(name)) out.push('PREDASITE');
      if (/ Vulpaphyla$/.test(name)) out.push('VULPAPHYLA');
      if (beastKind(c) === 'kubrow') out.push('Kubrow');
      if (beastKind(c) === 'kavat') out.push('Kavat');
    }
    return out;
  }
  // Which beast mods a beast takes: 'kubrow' (Kubrows, the Helminth Charger, Predasites), 'kavat' (Kavats,
  // Vulpaphylas, Venari) or ''.
  function beastKind(c) {
    const name = String((c && c.name) || '').trim();
    if (isVenari(c) || / (Kavat|Vulpaphyla)$/.test(name)) return 'kavat';
    if (/ (Kubrow|Predasite)$/.test(name) || name === 'Helminth Charger') return 'kubrow';
    return '';
  }
  function modFits(mod, c) {
    if (!mod || !compatOf(mod) || !Array.isArray(mod.levelStats) || !mod.levelStats.length || !kindOf(c)) return false;
    return compats(c).indexOf(compatOf(mod)) >= 0;
  }
  // What one mod's lines at a rank give. { percent: { health, shields, armor } (0.25 = +25%), link: { ... } (a share
  // of the Warframe's figure), regen (health a second), overguard (the most it can hold), other: [lines not read] }.
  function modGives(mod, rank) {
    const out = { percent: {}, link: {}, ability: {}, regen: 0, overguard: 0, other: [] };
    const ls = (mod && mod.levelStats) || [], row = ls[Math.max(0, Math.min(ls.length - 1, Number(rank) || 0))] || {};
    for (const raw of row.stats || []) {
      for (const line of plain(raw).split(/\s*\/\s*(?=[+\-A-Z])/)) {
        let m;
        if ((m = /^\+(\d+(?:\.\d+)?)% Health$/.exec(line))) out.percent.health = (out.percent.health || 0) + Number(m[1]) / 100;
        else if ((m = /^\+(\d+(?:\.\d+)?)% Shield Capacity$/.exec(line))) out.percent.shields = (out.percent.shields || 0) + Number(m[1]) / 100;
        else if ((m = /^\+(\d+(?:\.\d+)?)% Armor$/.exec(line))) out.percent.armor = (out.percent.armor || 0) + Number(m[1]) / 100;
        else if ((m = /^\+(\d+(?:\.\d+)?)% Energy Max$/.exec(line))) out.percent.energy = (out.percent.energy || 0) + Number(m[1]) / 100;
        else if ((m = /^\+(\d+(?:\.\d+)?)% Ability (Strength|Range|Efficiency|Duration)$/.exec(line))) { const k = m[2].toLowerCase(); out.ability[k] = (out.ability[k] || 0) + Number(m[1]) / 100; }
        else if ((m = /^Increase (Health|Shield|Max Armor) by \+(\d+(?:\.\d+)?)% of Warframe's/.exec(line))) { const k = m[1] === 'Health' ? 'health' : m[1] === 'Shield' ? 'shields' : 'armor'; out.link[k] = (out.link[k] || 0) + Number(m[2]) / 100; }
        else if ((m = /^\+(\d+(?:\.\d+)?) Companion Health Regen\/s$/.exec(line))) out.regen += Number(m[1]);
        else if ((m = /^\+([\d,]+) Overguard Max$/.exec(line))) out.overguard += Number(m[1].replace(/,/g, ''));
        else if (line) out.other.push(line);
      }
    }
    return out;
  }
  // A companion's numbers. mods: [{ mod, rank }] (empty slots as null); frame: the Warframe's { health, shields,
  // armor } for the Link mods, or null when it is not known.
  // Returns { stats: { health: { base, percent, link, linkShare, value, lines }, ... }, regen, overguard, drain,
  // other: [{ mod, lines }] (what the mods do besides, in their own words), needsFrame (a Link mod is fitted and
  // the Warframe's numbers are not known: its share is left out) }.
  function evaluate(c, mods, frame) {
    const out = { stats: {}, regen: 0, overguard: 0, drain: 0, other: [], needsFrame: false, ability: null };
    const pct = {}, link = {}, lines = { health: [], shields: [], armor: [], energy: [] };
    const isVehicle = vehicle(c), list = isVehicle ? STATS.concat(['energy']) : STATS;
    const ability = { strength: 1, range: 1, efficiency: 1, duration: 1 }, abilityLines = { strength: [], range: [], efficiency: [], duration: [] };
    for (const s of mods || []) {
      if (!s || !s.mod) continue;
      const g = modGives(s.mod, s.rank), name = s.mod.name || 'A mod';
      out.drain += (Number(s.mod.baseDrain) || 0) + (Number(s.rank) || 0);
      const other = g.other.slice();
      for (const k of list) {
        if (g.percent[k]) { pct[k] = (pct[k] || 0) + g.percent[k]; lines[k].push(name + ' +' + Math.round(g.percent[k] * 100) + '%'); }
        if (g.link[k]) { link[k] = (link[k] || 0) + g.link[k]; lines[k].push(name + ' +' + Math.round(g.link[k] * 100) + '% of your Warframe\'s'); }
      }
      // A companion has no energy or ability stats of its own to show: such a line stays in the mod's own words.
      if (!isVehicle && g.percent.energy) other.push('+' + Math.round(g.percent.energy * 100) + '% Energy Max');
      for (const k of Object.keys(g.ability)) {
        if (isVehicle) { ability[k] += g.ability[k]; abilityLines[k].push(name + ' +' + Math.round(g.ability[k] * 100) + '%'); }
        else other.push('+' + Math.round(g.ability[k] * 100) + '% Ability ' + k.charAt(0).toUpperCase() + k.slice(1));
      }
      out.regen += g.regen; out.overguard += g.overguard;
      if (other.length) out.other.push({ mod: name, lines: other });
    }
    if (isVehicle) out.ability = { values: ability, lines: abilityLines };
    for (const k of list) {
      const own = c && c.share ? Number(c.share[k]) || 0 : 0;   // a Hound's bracket: adds to the mods' percents
      const raw = (Number(c && c[BASE_KEY[k]]) || 0) + rankGain(c, k), base = raw * (1 + own), of = frame && Number(frame[k]) > 0 ? Number(frame[k]) : null;
      const linked = link[k] ? (of == null ? 0 : link[k] * of) : 0;
      if (link[k] && of == null) out.needsFrame = true;
      const extra = outsideMods(c, k);
      if (extra) lines[k].push('+' + extra + ' read in the game outside the mods (reason unknown)');
      out.stats[k] = { label: LABEL[k], base: base + extra, percent: pct[k] || 0, linkShare: link[k] || 0, link: linked, value: raw * (1 + own + (pct[k] || 0)) + linked + extra, lines: lines[k], outsideMods: extra };
    }
    return out;
  }

  // ---- s52, the large gaps: MOAs and Hounds, capacity, a beast's own attacks, a companion's own precepts ----
  // gear: app/data/wiki/gear.json's data (the WARFRAME Wiki's companion list, a MOA's parts, read by
  // tools/data/update_wiki_tables.py --gear).
  // The MOA and Hound models as records the bench can hold. A MOA's numbers come from its parts (moaStats), a
  // Hound's from its core and bracket (houndStats): until a core is chosen a Hound has none (noNumbers).
  function robots(gear) {
    const out = [];
    for (const [id, row] of Object.entries((gear && gear.companions) || {})) {
      if (!row || (row.type !== 'MOA' && row.type !== 'Hound')) continue;
      const hound = row.type === 'Hound';
      out.push(Object.assign({ uniqueName: id, name: row.name, productCategory: 'MoaPets', robot: hound ? 'hound' : 'moa', power: 100, noNumbers: hound }, hound ? {} : moaStats(gear, '', '') || { noNumbers: true }));
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // A MOA's health, shield and armour: the base figure times one plus what its core and its gyro add (the wiki: "base
  // values 350 / 350 / 350, with components adding/subtracting"; its own range of 367 to 473 health fits adding the
  // two percents: 350 x 1.05 = 367, 350 x 1.175 = 411...).
  // (s54) A gilded MOA's parts count double, and a MOA in use is gilded: read in the game, 2026-11-30, a MOA with an
  // Alcrom Core and an Atheca Gyro has 455 health and 367 armour (350 x 1.30 and x 1.05), where the single shares gave
  // 403 and 359. The wiki's page lists both: the single shares on each part's card (what gear.json holds) and the
  // double ones in its table of parts; its top of 473 health is 350 x 1.35. GILDED is that doubling.
  // Returns { health, shield, armor } (export field names) or null without the base figures.
  const GILDED = 2;
  // (s54) A Hound's health, shield and armour: its core's three figures, and the share its bracket adds or takes,
  // doubled as the Hound is gilded (the wiki's page Hound (Companion); read in the game, 2026-11-30: an Adlet core
  // and a Zubb bracket, 315 health, 540 shields, 454 armour = 350 x 0.9, 450 x 1.2, 350 x 1.3). The wiki says the
  // bracket's share adds to the percents of mods, so it is kept apart as `share` and evaluate adds the two.
  // Returns { health, shield, armor, share, noNumbers: false }, or null without a core.
  function houndStats(gear, core, bracket) {
    const h = gear && gear.hound, base = h && h.cores && h.cores[core];
    if (!base) return null;
    const b = (h.brackets && h.brackets[bracket]) || {};
    const share = {}; for (const k of STATS) share[k] = GILDED * (Number(b[k]) || 0);
    return { health: Number(base.health) || 0, shield: Number(base.shields) || 0, armor: Number(base.armor) || 0, share, noNumbers: false };
  }
  function moaStats(gear, core, gyro) {
    const m = gear && gear.moa, base = m && m.base;
    if (!base) return null;
    const c = (m.cores && m.cores[core]) || {}, g = (m.gyros && m.gyros[gyro]) || {};
    const of = k => Math.round(Number(base[k]) * (1 + GILDED * ((Number(c[k]) || 0) + (Number(g[k]) || 0))));
    return { health: of('health'), shield: of('shields'), armor: of('armor') };
  }
  // Do the mods fit its capacity? polarities: which polarities its slots carry (the wiki says which, not which
  // slots), so each mod is given its best place: a slot of its own polarity while one is free (the dearest mods
  // first), then a plain slot, and only then a slot of another polarity. A match halves a mod's drain (rounded up),
  // another polarity costs a quarter more (rounded), as on every upgrade screen. Capacity: rank 30 (a Necramech 40)
  // with an Orokin Reactor, twice the rank. Returns { known, total, used, remaining, fits, matched, mismatched }.
  function fitCapacity(c, mods, polarities) {
    const total = (kindOf(c) === 'necramech' ? 40 : 30) * 2;
    const list = (mods || []).filter(s => s && s.mod).map(s => ({ size: Math.abs(Number(s.mod.baseDrain) || 0) + Math.max(0, Number(s.rank) || 0), pol: s.mod.polarity || '' })).sort((a, b) => b.size - a.size);
    if (!Array.isArray(polarities)) return { known: false, total, used: list.reduce((n, m) => n + m.size, 0), remaining: null, fits: null, matched: 0, mismatched: 0 };
    const r = bestFit(list, slotsOf(c), polarities);
    return { known: true, total, used: r.used, remaining: total - r.used, fits: r.used <= total, matched: r.matched, mismatched: r.mismatched };
  }
  // list: [{ size, pol }] dearest first; n slots carrying `polarities` (which, not where). -> { used, matched, mismatched }.
  function bestFit(list, n, polarities) {
    const free = polarities.slice(0, n).filter(p => p && p !== 'AP_UNIVERSAL');
    let plain = n - free.length, used = 0, matched = 0, mismatched = 0;
    const rest = [];
    for (const m of list) {
      const any = m.pol && m.pol !== 'AP_UNIVERSAL' ? free.findIndex(p => p === m.pol || (p === 'AP_ANY' && m.pol !== 'AP_UMBRA') || (m.pol === 'AP_ANY' && p !== 'AP_UMBRA')) : -1;
      if (any >= 0) { free.splice(any, 1); used += Math.ceil(m.size / 2); matched++; } else rest.push(m);
    }
    for (const m of rest) {
      if (plain > 0) { plain--; used += m.size; }
      else if (!m.pol || m.pol === 'AP_UNIVERSAL') { used += m.size; free.pop(); }
      else { free.pop(); used += Math.round(m.size * 1.25); mismatched++; }
    }
    return { used, matched, mismatched };
  }
  // (2026-12-19) Capacity with the slots' own polarities known slot by slot (Forma from an Overframe build, a saved build
  // or the account): mods: the slots in order (null for an empty one); held: each slot's polarity ('' = none set here);
  // own: the item's own polarities from the wiki (which, not where), or null. A mod in a slot with a polarity is costed
  // there (halved on a match, a quarter more on a clash); the slots with none set share the item's own polarities by
  // best fit, less one of each polarity already held (a Forma may sit where an own polarity was: ASSUMED so).
  // Returns fitCapacity's shape plus held (how many slots carry a polarity set here).
  function fitSlots(c, mods, held, own) {
    const total = (kindOf(c) === 'necramech' ? 40 : 30) * 2, n = slotsOf(c), pols = Array.isArray(held) ? held : [];
    const size = s => Math.abs(Number(s.mod.baseDrain) || 0) + Math.max(0, Number(s.rank) || 0);
    let used = 0, matched = 0, mismatched = 0, heldCount = 0, open = 0;
    const rest = [], left = (Array.isArray(own) ? own : []).filter(p => p && p !== 'AP_UNIVERSAL');
    for (let i = 0; i < n; i++) {
      const p = pols[i] && pols[i] !== 'AP_UNIVERSAL' ? String(pols[i]) : '';
      if (p) { heldCount++; const k = left.indexOf(p); if (k >= 0) left.splice(k, 1); } else open++;
    }
    for (let i = 0; i < n; i++) {
      const s = (mods || [])[i], p = pols[i] && pols[i] !== 'AP_UNIVERSAL' ? String(pols[i]) : '';
      if (!s || !s.mod) continue;
      const m = { size: size(s), pol: s.mod.polarity || '' };
      if (!p) { rest.push(m); continue; }
      const mp = m.pol && m.pol !== 'AP_UNIVERSAL' ? m.pol : '';
      if (!mp) used += m.size;
      else if (mp === p || (p === 'AP_ANY' && mp !== 'AP_UMBRA') || (mp === 'AP_ANY' && p !== 'AP_UMBRA')) { used += Math.ceil(m.size / 2); matched++; }
      else { used += Math.round(m.size * 1.25); mismatched++; }
    }
    const r = bestFit(rest.sort((a, b) => b.size - a.size), open, Array.isArray(own) ? left : []);
    used += r.used; matched += r.matched; mismatched += r.mismatched;
    return { known: true, total, used, remaining: total - used, fits: used <= total, matched, mismatched, held: heldCount };
  }
  // (2026-12-19) The account's Forma on a companion, Archwing or Necramech ({ Slot, Value } as account.js keeps them) as
  // the bench's slots: the file counts the mod slots in reverse (its slot 0 is the last one), as on a weapon; a slot set
  // back to no polarity (AP_UNIVERSAL) is ''. Returns one polarity a slot ('' where none is set).
  function slotsFromAccount(c, list) {
    const n = slotsOf(c), out = new Array(n).fill('');
    for (const e of list || []) {
      const k = Number(e && e.Slot), v = e && e.Value;
      if (Number.isInteger(k) && k >= 0 && k < n && typeof v === 'string' && /^AP_[A-Z]+$/.test(v)) out[n - 1 - k] = v === 'AP_UNIVERSAL' ? '' : v;
    }
    return out;
  }
  // (2026-12-19) A build's slot polarities as the bench holds them, n of them: a saved gear build keeps an array, a
  // build from an Overframe link { mods: [...] }. Anything that is not a polarity is ''.
  function heldPolarities(given, n) {
    const list = Array.isArray(given) ? given : given && Array.isArray(given.mods) ? given.mods : [];
    return Array.from({ length: n }, (_, i) => { const p = list[i]; return typeof p === 'string' && /^AP_[A-Z]+$/.test(p) && p !== 'AP_UNIVERSAL' ? p : ''; });
  }
  // A beast's own attacks (its claws before any Claws mod), from the wiki's list: per attack the damage by type, the
  // total, and the average hit with critical hits counted (total x (1 + chance x (multiplier - 1))).
  function attacksOf(gear, c) {
    const row = gear && gear.companions && c ? gear.companions[c.uniqueName] : null;
    return ((row && row.attacks) || []).map(a => {
      const types = Object.entries(a.damage || {}).map(([type, value]) => ({ type, value: Number(value) || 0 })).filter(t => t.value > 0), total = types.reduce((n, t) => n + t.value, 0);
      const cc = Number(a.critChance) || 0, cm = Number(a.critMultiplier) || 1;
      return { name: a.name || 'Attack', types, total, critChance: cc, critMultiplier: cm, statusChance: Number(a.statusChance) || 0, average: total * (1 + cc * (cm - 1)) };
    });
  }
  // (s54) A beast's claws as a weapon the weapon engine can work out: the wiki's first attack as a melee record. With
  // the claws' own mods it gives what the game's Arsenal lists (a Panzer Vulpaphyla's claws, 2026-11-30: critical
  // chance 107.5%, critical damage 8x, status 76.2%, Total 2,592.9). slots: the damage types in the game's order.
  function clawsRecord(gear, c, slots) {
    const a = attacksOf(gear, c)[0];
    if (!a || !(a.total > 0) || !Array.isArray(slots)) return null;
    const dps = new Array(Math.max(20, slots.length)).fill(0);
    for (const t of a.types) { const i = slots.indexOf(t.type); if (i >= 0) dps[i] = t.value; }
    // (s57) It carries `claws`: the mod kinds it takes (PantheonWeapon.modFits), so the Weapon tab gives it a mod screen
    // of its own. DE's mods say which (ExportUpgrades compatName, 2026-10-28 data): "Claws" for every beast, "Kavat
    // Claws" (Swipe), "Kubrow Claws" (Mecha Overdrive) and "Helminth Claws" (Strain Fever) for those only.
    const name = String((c && c.name) || '').trim();
    return { name: (name ? name + ' claws' : a.name || 'Claws'), uniqueName: (c && c.uniqueName ? c.uniqueName : '') + '#claws', productCategory: 'Melee', damagePerShot: dps, totalDamage: a.total, criticalChance: a.critChance, criticalMultiplier: a.critMultiplier, procChance: a.statusChance, fireRate: 1,
      claws: { of: c && c.uniqueName ? c.uniqueName : '', compats: clawsCompats(c) } };
  }
  function clawsCompats(c) {
    const name = String((c && c.name) || '').trim(), out = ['Claws'];
    // (2026-12-19) A Vulpaphyla's and Venari's claws take Swipe, a Predasite's Mecha Overdrive, as their kind's do.
    if (beastKind(c) === 'kavat') out.push('Kavat Claws');
    if (beastKind(c) === 'kubrow') out.push('Kubrow Claws');
    if (name === 'Helminth Charger') out.push('Helminth Claws');
    return out;
  }
  // Its own precepts: the mods only it (or its plain cousin, or its kind of robot) takes, with their words at the top
  // rank. These are a companion's abilities; Pantheon shows what they say and does not turn them into numbers.
  function precepts(c, mods) {
    const own = compats(c).filter(x => ['COMPANION', 'ROBOTIC', 'BEAST', 'Sentinel', 'Kubrow', 'Kavat', 'Archwing', 'Necramech'].indexOf(x) < 0);
    return (mods || []).filter(m => m && own.indexOf(compatOf(m)) >= 0 && Array.isArray(m.levelStats) && m.levelStats.length)
      .map(m => ({ id: m.uniqueName, name: m.name, top: m.levelStats.length - 1, lines: ((m.levelStats[m.levelStats.length - 1] || {}).stats || []).map(plain).filter(Boolean) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // (s57, the owner: "compatible weapons being interchangeable, like the Verglas for sentinels and MOAs, and the
  // different hound weapons between hounds; the Deconstructor exclusive to the Helios, which can equip other sentinel
  // weapons") Which robotic weapons (ExportWeapons, productCategory SentinelWeapons) a companion can carry:
  //   - a Hound: the Hound weapons only (Akaten, Batoten, Lacerten: their game ids are under /ZanukaPets/);
  //   - a Sentinel or a MOA: every other one, except the Deconstructor and Deconstructor Prime, which only a Helios
  //     (Helios or Helios Prime) carries;
  //   - a beast: none (its claws are its weapon: clawsRecord).
  const isHoundWeapon = w => /\/ZanukaPets\//.test(String((w && w.uniqueName) || ''));
  const isDeconstructor = w => /\/(SentGlaiveWeapon|[A-Za-z]*HeliosGlaiveWeapon)$/.test(String((w && w.uniqueName) || '')) || /^Deconstructor\b/.test(String((w && w.name) || ''));
  function weaponFits(c, w) {
    if (!c || !w || w.productCategory !== 'SentinelWeapons') return false;
    const k = kindOf(c);
    if (k === 'hound') return isHoundWeapon(w);
    if (k !== 'sentinel' && k !== 'moa') return false;
    if (isHoundWeapon(w)) return false;
    return !isDeconstructor(w) || (k === 'sentinel' && /^Helios\b/.test(String(c.name || '')));
  }
  function weaponsFor(c, weapons) { return (weapons || []).filter(w => weaponFits(c, w)).sort((a, b) => String(a.name).localeCompare(String(b.name))); }

  // ---- (2026-12-19) Your own MOAs and Hounds, Venari, and the precepts DE's export leaves out ----
  // The account files a MOA or a Hound under a generic type (MoaPets/MoaPetPowerSuit, ZanukaPets/ZanukaPetA/B/C
  // PowerSuit) with its parts in ModularParts; the bench lists the models by head part (robots()). account.js keeps the
  // head's path as the item's picture. item: an account arsenal entry ({ type, picture }). -> the id the bench knows it by.
  const MODULAR_ROBOT = /\/(MoaPets\/MoaPetPowerSuit|ZanukaPets\/ZanukaPet[A-Z]?PowerSuit)$/;
  const ROBOT_HEAD = /\/(MoaPetParts\/MoaPetHead|ZanukaPetParts\/ZanukaPetPartHead)[A-Za-z]*$/;
  function benchId(item) {
    const type = String((item && item.type) || ''), pic = String((item && item.picture) || '');
    return MODULAR_ROBOT.test(type) && ROBOT_HEAD.test(pic) ? pic : type;
  }
  // A MOA's or Hound's built parts by DE's names (account.js: its parts by name, "Alcrom Core", "Atheca Gyro", "Adlet
  // Core", "Zubb Bracket"...) as the bench's two choices: { core, gyro } (a Hound's bracket goes in gyro, as the bench
  // keeps it), each '' when the wiki's table (gear.json) has no such part. c: the bench's record (its kind says which).
  function partsFrom(gear, c, names) {
    const k = kindOf(c), out = { core: '', gyro: '' };
    const t = k === 'moa' ? gear && gear.moa : k === 'hound' ? gear && gear.hound : null;
    if (!t) return out;
    for (const raw of names || []) {
      const m = /^(\S+) (Core|Gyro|Bracket)$/.exec(String(raw || '').trim());
      if (!m) continue;
      if (m[2] === 'Core' && t.cores && t.cores[m[1]]) out.core = m[1];
      else if (k === 'moa' && m[2] === 'Gyro' && t.gyros && t.gyros[m[1]]) out.gyro = m[1];
      else if (k === 'hound' && m[2] === 'Bracket' && t.brackets && t.brackets[m[1]]) out.gyro = m[1];
    }
    return out;
  }
  // Venari's claws: her first attack from the WARFRAME Wiki's companion table (app/data/wiki/gear.json, Module:
  // Companions/data, https://wiki.warframe.com/index.php?title=Module:Companions/data&action=raw, read 2026-11-30, [S]).
  // DE's export has no entry for her claws; the account names them /Lotus/Types/Friendly/Pets/BeastWeapons/
  // VenariPetWeapon (VenariPrimePetWeapon for the Prime).
  const VENARI_CLAWS = {
    source: { url: 'https://wiki.warframe.com/index.php?title=Module:Companions/data&action=raw', read: '2026-11-30', tag: '[S]' },
    'Venari': { weapon: '/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPetWeapon', attack: { name: 'Venari Claws', damage: { Slash: 40 }, critChance: 0.2, critMultiplier: 2, statusChance: 0.2 } },
    'Venari Prime': { weapon: '/Lotus/Types/Friendly/Pets/BeastWeapons/VenariPrimePetWeapon', attack: { name: 'Venari Prime Claws', damage: { Slash: 55 }, critChance: 0.2, critMultiplier: 2, statusChance: 0.2 } }
  };
  // Her claws as clawsRecord makes a beast's: a melee record named "<her name> claws", id "<her id>#claws", with
  // claws.compats (Claws, Kavat Claws) and petWeapon (the account's type for them). slots: the damage types in the
  // game's order (PantheonDamage.SLOTS). null for anything that is not Venari.
  function venariClaws(c, slots) {
    if (!isVenari(c)) return null;
    const name = String(c.name || '').trim() || (/Prime/.test(String(c.uniqueName || '')) ? 'Venari Prime' : 'Venari');
    const row = VENARI_CLAWS[/Prime$/.test(name) ? 'Venari Prime' : 'Venari'];
    const who = Object.assign({}, c, { name, uniqueName: c.uniqueName || (/Prime$/.test(name) ? '/Lotus/Powersuits/Khora/Kavat/KhoraPrimeKavatPowerSuit' : '/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit') });
    const rec = clawsRecord({ companions: { [who.uniqueName]: { attacks: [row.attack] } } }, who, slots);
    return rec ? Object.assign(rec, { petWeapon: row.weapon, venari: true }) : null;
  }
  // Three Sentinel precepts the game still keeps on older configs and DE's export leaves out (their paths came in
  // named by path). Each from its WARFRAME Wiki page, read 2026-12-19, [S] (the page's table, not seen in the game):
  //   Warrior https://wiki.warframe.com/w/Warrior: Wyrm; Penjaga, drain 0, rank 5, +17.5m to +30m range; archived,
  //     replaced by Assault Mode in Update 24.0.
  //   Striker https://wiki.warframe.com/w/Striker: Carrier; Penjaga, drain 0, rank 5, +5.8m to +10m range; archived the same.
  //   Scan Aquatic Lifeforms https://wiki.warframe.com/w/Scan_Aquatic_Lifeforms: Oxylus; Penjaga, drain 0, rank 3;
  //     hotspots within 25m to 100m, Luminous Dye on fish within 10m to 40m.
  const PRECEPT_SOURCE = page => ({ url: 'https://wiki.warframe.com/w/' + page, read: '2026-12-19', tag: '[S]' });
  const precept = (path, name, compat, lines, page) => ({ uniqueName: '/Lotus/Types/Sentinels/SentinelPrecepts/' + path, name, polarity: 'AP_PRECEPT', rarity: 'COMMON', codexSecret: false, baseDrain: 0,
    fusionLimit: lines.length - 1, compatName: compat, type: 'SENTINEL', addedByPantheon: true, source: PRECEPT_SOURCE(page), levelStats: lines.map(l => ({ stats: [l] })) });
  const MISSING_PRECEPTS = [
    precept('Warrior', 'Warrior', 'Wyrm', [17.5, 20, 22.5, 25, 27.5, 30].map(r => 'Wyrm attacks enemies within +' + r + 'm.'), 'Warrior'),
    precept('BoomStick', 'Striker', 'Carrier', [5.8, 6.6, 7.5, 8.3, 9.1, 10].map(r => 'Carrier attacks the first visible enemy within +' + r + 'm.'), 'Striker'),
    precept('LocateCreatures', 'Scan Aquatic Lifeforms', 'Oxylus', [[25, 10], [50, 20], [75, 30], [100, 40]].map(([a, b]) => 'Reveals hotspots within ' + a + 'm and applies Luminous Dye to fish within ' + b + 'm.'), 'Scan_Aquatic_Lifeforms')
  ];
  const MISSING_BY_ID = new Map(MISSING_PRECEPTS.map(m => [m.uniqueName, m]));
  // The list with the missing precepts added (each only when the list does not have it); one of them by id.
  function withMissingPrecepts(list) { const have = new Set((list || []).map(m => m && m.uniqueName)); return (list || []).concat(MISSING_PRECEPTS.filter(m => !have.has(m.uniqueName))); }
  function missingPrecept(id) { return MISSING_BY_ID.get(String(id || '')) || null; }

  // (2026-12-19) A companion's weapon build saved again from the Companion tab, which edits only its name and its eight
  // mods: the saved build's other fields (notes, riven, slot polarities, valence, Exilus, arcane, Incarnon choices,
  // conditions, the target) are kept, where the save wiped them. old: the build as saved (the same id), or null;
  // fresh: { id, name, weapon, mods } and the fresh fields for a build not saved before. A riven the old build had
  // (a riven type in a slot: the bench does not show it) stays in its slot when that slot is empty now, else in the
  // first empty one, and goes only when the eight are full. Another weapon than the old build's: fresh as it is.
  function keepWeaponBuild(old, fresh) {
    if (!old || typeof old !== 'object' || !fresh || old.weapon !== fresh.weapon) return fresh;
    const out = Object.assign({}, old, { id: fresh.id, name: fresh.name, weapon: fresh.weapon });
    const mods = (fresh.mods || []).slice(0, 8);
    while (mods.length < 8) mods.push(null);
    const isRiven = s => !!s && /\/Randomized\//.test(String(s.id || ''));
    const at = (old.mods || []).findIndex(isRiven);
    if (at >= 0 && !mods.some(isRiven)) {
      const k = !mods[at] ? at : mods.findIndex(s => !s);
      if (k >= 0) mods[k] = old.mods[at]; else out.riven = null;
    }
    out.mods = mods;
    delete out.savedAt;
    return out;
  }

  const api = { keepWeaponBuild, slotsOf, vehicle, SLOTS, STATS, LABEL, OUTSIDE_MODS, kindOf, compats, modFits, modGives, evaluate, robots, moaStats, houndStats, fitCapacity, fitSlots, slotsFromAccount, heldPolarities, attacksOf, clawsRecord, precepts, weaponFits, weaponsFor,
    compatOf, isVenari, beastKind, benchId, partsFrom, VENARI_CLAWS, venariClaws, MISSING_PRECEPTS, withMissingPrecepts, missingPrecept };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonCompanion = api;
})(typeof window !== 'undefined' ? window : globalThis);
