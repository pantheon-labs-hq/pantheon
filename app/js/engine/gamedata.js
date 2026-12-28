// Pantheon engine: game data catalogue (pure functions, no file or network access).
// Turns Digital Extremes' Public Export files into one searchable catalogue and compares two builds
// (the patch almanac). Input: { ExportWarframes: {...file json...}, ExportWeapons: {...}, ... }.
'use strict';

(function (global) {
  const CATEGORY_BY_PRODUCT = {
    Suits: 'Warframe', SpaceSuits: 'Archwing', MechSuits: 'Necramech',
    LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee',
    SpaceGuns: 'Arch-gun', SpaceMelee: 'Arch-melee', OperatorAmps: 'Amp',
    SentinelWeapons: 'Companion weapon', Sentinels: 'Companion', KubrowPets: 'Companion', SpecialItems: 'Special'
  };

  function categoryOf(fileKey, listName, entry) {
    if (listName === 'ExportAbilities') return 'Helminth ability';
    if (listName === 'ExportRailjackWeapons') return 'Railjack weapon';
    if (listName === 'ExportModSet') return 'Mod set';
    if (listName === 'ExportAvionics') return 'Railjack avionic';
    if (listName === 'ExportFocusUpgrades') return 'Focus way';
    // (s58, roadmap [25]) An Amp's prism, scaffold and brace: DE files them as Pistols, so they read as Secondary weapons.
    // (2026-12-27) Not their blueprints: filed as Amps those kept a name made from their id ("Corp Amp Set 1 Barrel Part A
    // Blueprint"), and no shop or drop list found "Klamora Prism Blueprint".
    if (fileKey !== 'ExportRecipes' && /\/OperatorAmplifiers\//.test(entry.uniqueName || '')) return 'Amp';
    if (entry.productCategory && CATEGORY_BY_PRODUCT[entry.productCategory]) return CATEGORY_BY_PRODUCT[entry.productCategory];
    switch (fileKey) {
      case 'ExportUpgrades': return 'Mod';
      case 'ExportRelicArcane': return entry.relicRewards ? 'Relic' : 'Arcane';
      case 'ExportResources': return /\/Recipes\//.test(entry.uniqueName || '') ? 'Component' : 'Resource';
      case 'ExportRecipes': return 'Blueprint';
      case 'ExportKeys': return 'Quest or key';
      case 'ExportRegions': return 'Star chart node';
      case 'ExportGear': return 'Gear';
      case 'ExportSortieRewards': return 'Reward table';
      case 'ExportSentinels': return 'Companion';
      case 'ExportFlavour': return 'Cosmetic';         // (s58, plan 39 A) glyphs, palettes, UI backgrounds, skins
      case 'ExportFusionBundles': return 'Endo';       // Endo stacks given as rewards
      default: return fileKey.replace(/^Export/, '');
    }
  }

  // A mod set's name from its id: "/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod" -> "Ashen set" (the folder, or the
  // file name without "SetMod" when there is no folder), words split where a capital starts one.
  function modSetName(id) {
    const bits = String(id || '').split('/').filter(Boolean);
    const file = bits[bits.length - 1] || '', folder = bits.length > 1 && bits[bits.length - 2] !== 'Sets' ? bits[bits.length - 2] : '';
    const base = folder || file.replace(/Set(Mod)?$/, '');
    const words = base.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    return words ? words + ' set' : '';
  }
  // Builds the catalogue: one row per entry that has a unique name. (2026-12-19, resilience) An entry that is not an
  // object, has no text id, or that its row cannot be made from is skipped and counted, never the end of the build:
  // buildReport() tells how many and why (the first 20), for the page's data notes and the tests.
  // (2026-12-19, normalise Addition B) With opts, the build also merges, in this order (later steps only where they say):
  //   1. DE's export, the base (source 'export'; a name DE leaves out comes from Pantheon's own: 'labels' for the
  //      curated table, 'alias' for app/data/aliases.json, 'readable' for the id's last part as words);
  //   2. opts.wiki { tables: { name: rows[] }, at }: fills gaps, never overrides: a row whose name is only 'readable'
  //      takes the wiki's (source 'wiki', wikiAt), a thing the export lacks is added when the wiki row gives its kind;
  //      a wiki name that differs from DE's is kept in the report's differs, not used;
  //   3. opts.corrections { version, entries: { id: { name, kind, hide, why, at } } }: wins (source 'correction');
  //      hide drops the row (counted in hidden); an id the export lacks is added only with a kind and a name, else
  //      listed in unknownCorrections;
  //   4. opts.aliases (aliases.json): handed to PantheonCodex.setAliases for lookups; never changes a shown name.
  // Every row: { id, name, kind (= category), category, source, wikiAt (ms or null), file, list, entry, ... }.
  // Called with files only, rows come sorted by name as before; with opts, sorted by id (the same input gives the
  // same bytes, for the helper's cache). buildCache(files, opts) is the cache's whole result with CATALOGUE_VERSION.
  // (Runs in Windows' own JavaScript engine too: no ??, ?. or object spread here.)
  const CATALOGUE_VERSION = 1;
  let lastReport = { skipped: 0, reasons: [], hidden: 0, unknownCorrections: [], differs: [], wikiUnplaced: 0 };
  function buildReport() {
    const r = lastReport;
    return { skipped: r.skipped, reasons: r.reasons.slice(), hidden: r.hidden, unknownCorrections: r.unknownCorrections.slice(), differs: r.differs.slice(), wikiUnplaced: r.wikiUnplaced };
  }
  function tidyName(n) { return PantheonCodex.tidyName(n == null ? '' : n); }
  function buildCatalogue(files, opts) {
    const rows = [], report = { skipped: 0, reasons: [], hidden: 0, unknownCorrections: [], differs: [], wikiUnplaced: 0 };
    const skip = (where, why) => { report.skipped++; if (report.reasons.length < 20) report.reasons.push(where + ': ' + why); };
    lastReport = report;
    for (const [fileKey, json] of Object.entries(files && typeof files === 'object' ? files : {})) {
      if (!json || typeof json !== 'object') continue;
      // ExportNightwave is one object (the season's standing tag, its acts and its rewards), not a list: its acts
      // become rows so their names can be looked up (R147).
      if (fileKey === 'ExportNightwave') {
        const nw = json.ExportNightwave || {};
        for (const c of Array.isArray(nw.challenges) ? nw.challenges : []) {
          if (c && typeof c.uniqueName === 'string' && c.uniqueName) rows.push({ id: c.uniqueName, name: String(c.name || c.uniqueName.split('/').pop()), category: 'Nightwave act', file: fileKey, list: 'challenges', entry: Object.assign({ season: nw.affiliationTag || null }, c) });
        }
        continue;
      }
      for (const [listName, list] of Object.entries(json)) {
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) { skip(fileKey + '/' + listName + '[' + i + ']', 'not an entry'); continue; }
          const id = entry.uniqueName || entry.abilityUniqueName;
          if (!id) continue;
          if (typeof id !== 'string') { skip(fileKey + '/' + listName + '[' + i + ']', 'its id is not text'); continue; }
          try {
          // (s57) DE marks some names with a tag in front ("<ARCHWING> Odonata Prime"): a name as the game shows it leaves
          // the tag out, so it is left out here once for every page (the entry keeps DE's own text).
          // (s58, plan 39 A) DE gives Endo stacks no name, only their worth: they are named by it ("400 Endo").
          const endo = fileKey === 'ExportFusionBundles' && !entry.name && Number(entry.fusionPoints) > 0 ? Number(entry.fusionPoints).toLocaleString('en-US') + ' Endo' : '';
          // (BH2-011) DE's mod set list carries no names either: a set is named after its folder ("Ashen set").
          const set = listName === 'ExportModSet' && !entry.name ? modSetName(id) : '';
          // (2026-12-18, labels) A name DE leaves out, or writes as a code or in capitals, goes through the one resolver
          // (PantheonLabels): never the id's last part as it stands ("HexSyndicateDogTag", "NIGHTWAVE STANDING").
          const deName = tidyName(entry.name || entry.abilityName || endo || set);
          const name = typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id, deName) : (deName || id.split('/').pop());
          rows.push({ id, name: String(name || id.split('/').pop()), category: categoryOf(fileKey, listName, entry), file: fileKey, list: listName, entry, source: deName ? 'export' : nameSource(id) });
          } catch (e) { skip(fileKey + '/' + listName + '[' + i + ']', 'its row could not be made (' + ((e && e.message) || e) + ')'); }
        }
      }
    }
    // Blueprints carry no name of their own: name them after what they make.
    const nameById = new Map();
    for (const row of rows) if (row.entry.name) nameById.set(row.id, tidyName(row.entry.name));
    for (const row of rows) {
      if (row.category === 'Blueprint' && !row.entry.name && row.entry.resultType) {
        const made = nameById.get(row.entry.resultType) || nameById.get(PantheonCodex.idOf(row.entry.resultType));
        if (made) { row.name = made + ' Blueprint'; row.source = 'export'; }
      }
    }
    // (Index plan step 2) A blueprint is filed under the kind of what it builds: the result's category, kept as `makes`.
    const categoryById = new Map(rows.map(r => [r.id, r.category]));
    for (const row of rows) {
      if (row.category === 'Blueprint' && row.entry.resultType) {
        const t = String(row.entry.resultType);
        row.makes = categoryById.get(t) || categoryById.get(PantheonCodex.idOf(t)) || null;
      }
    }
    // (Index plan step 4b) A mod's compatName taken apart once (PantheonCodex.compatOf): { kind, class, itemId, raw }; an
    // augment's frame or weapon by its name among the things that are not mods.
    if (typeof PantheonCodex !== 'undefined') {
      const thingByName = new Map();
      for (const row of rows) if (row.category !== 'Mod' && row.category !== 'Blueprint' && row.entry.name) { const k = PantheonCodex.nameKey(PantheonCodex.tidyName(row.entry.name)); if (k && !thingByName.has(k)) thingByName.set(k, row.id); }
      const idByName = n => thingByName.get(PantheonCodex.nameKey(n)) || null;
      for (const row of rows) if (row.entry.compatName != null) row.compat = PantheonCodex.compatOf(row.entry, { idByName });
    }
    // (s57) Things accounts hold that the Public Export does not list, so they showed under their internal names.
    // Each was checked (pantheon-notes developer/unnamed-account-items.md): the Peely Pix by their icon file
    // (StickerNN.png, the same file the wiki's Temporal Archimedea table shows) and their numbers, read from the
    // game's package files (calamity-inc/warframe-packages-bin-data); the rest by the game's own text for their tags
    // (Public Export Plus, SpaceNinjaServer's dictionary) or, for the old precepts, the wiki's list of them. Since the
    // index plan's step 4b they are in app/data/aliases.json with their sources (the entries with a category).
    // (Only beside the game's own item lists: a catalogue of other files alone stays as it is.)
    const have = new Set(rows.map(r => r.id));
    const unlisted = files && files.ExportUpgrades && typeof PantheonCodex !== 'undefined' ? PantheonCodex.unlisted() : [];
    for (const { id, name, category, about: note } of unlisted) {
      if (!have.has(id)) rows.push({ id, name, category, file: 'Pantheon', list: 'unlisted', entry: { uniqueName: id, name, description: note || '' }, source: 'alias' });
    }
    const o = opts && typeof opts === 'object' ? opts : null;
    let out = rows;
    if (o) out = mergeSources(rows, o, report);
    for (const r of out) { r.kind = r.category; if (r.wikiAt === undefined) r.wikiAt = null; if (!r.source) r.source = 'export'; }
    if (o) out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    else out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return out;
  }
  // Where a name DE leaves out came from: Pantheon's curated table, the alias list, or the id read as words.
  function nameSource(id) {
    if (typeof PantheonLabels !== 'undefined' && PantheonLabels.curated(id)) return 'labels';
    if (typeof PantheonCodex !== 'undefined' && PantheonCodex.aliasName(id)) return 'alias';
    return 'readable';
  }
  const textOf = v => (typeof v === 'string' ? v.replace(/<[^>]+>\s*/g, '').trim() : '');
  // Steps 2 to 4 of the merge (see above). rows: the export's; returns the merged list (rows dropped by hide left out).
  function mergeSources(rows, o, report) {
    const C = typeof PantheonCodex !== 'undefined' ? PantheonCodex : null, key = id => (C ? C.idOf(id) : String(id || ''));
    if (o.aliases && C) C.setAliases(o.aliases);
    const byId = new Map();
    for (const r of rows) byId.set(key(r.id), r);
    // 2. The wiki's tables: gaps only.
    const wiki = o.wiki && typeof o.wiki === 'object' ? o.wiki : null, tables = wiki && wiki.tables && typeof wiki.tables === 'object' ? wiki.tables : {};
    const at = wiki && Number.isFinite(Number(wiki.at)) && Number(wiki.at) > 0 ? Number(wiki.at) : null;
    for (const t of Object.keys(tables)) {
      const list = Array.isArray(tables[t]) ? tables[t] : [];
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (!w || typeof w !== 'object' || Array.isArray(w)) { report.skipped++; if (report.reasons.length < 20) report.reasons.push('wiki/' + t + '[' + i + ']: not an entry'); continue; }
        const id = key(textOf(w.id) || textOf(w.uniqueName) || textOf(w.InternalName)), name = textOf(w.name) || textOf(w.Name);
        if (!id || !name) continue;
        const r = byId.get(id);
        if (r) {
          if (r.source === 'readable') { r.name = name; r.source = 'wiki'; r.wikiAt = at; }
          else if (r.source === 'export' && C && C.nameKey(name) !== C.nameKey(r.name)) report.differs.push({ id: r.id, field: 'name', export: r.name, wiki: name, table: t });
          continue;
        }
        const kind = textOf(w.kind) || textOf(w.category);
        if (!kind) { report.wikiUnplaced++; continue; }
        const row = { id, name, category: kind, file: 'wiki', list: t, entry: { uniqueName: id, name }, source: 'wiki', wikiAt: at };
        rows.push(row); byId.set(id, row);
      }
    }
    // 3. Pantheon's corrections: they win.
    const cor = o.corrections && typeof o.corrections === 'object' && o.corrections.entries && typeof o.corrections.entries === 'object' ? o.corrections.entries : {};
    const hidden = new Set();
    for (const k of Object.keys(cor)) {
      const c = cor[k], id = key(k);
      if (!id || !c || typeof c !== 'object') continue;
      const r = byId.get(id), name = textOf(c.name), kind = textOf(c.kind);
      if (r) {
        if (c.hide === true) { hidden.add(r); report.hidden++; continue; }
        if (name) { r.name = name; r.source = 'correction'; }
        if (kind) r.category = kind;
      } else if (kind && name && c.hide !== true) {
        const row = { id, name, category: kind, file: 'corrections', list: 'corrections', entry: { uniqueName: id, name }, source: 'correction', wikiAt: null };
        rows.push(row); byId.set(id, row);
      } else report.unknownCorrections.push(id);
    }
    return hidden.size ? rows.filter(r => !hidden.has(r)) : rows;
  }
  // The helper's cache: the whole result for one game build, the same bytes for the same input.
  function buildCache(files, opts) {
    const rows = buildCatalogue(files, opts || {}), r = buildReport();
    return { version: CATALOGUE_VERSION, rows, skipped: r.skipped, reasons: r.reasons, hidden: r.hidden, unknownCorrections: r.unknownCorrections, differs: r.differs, wikiUnplaced: r.wikiUnplaced };
  }

  // The kinds a search can be narrowed to (Mimir's filter tabs, plan 22 step 3), in the order shown: since the index
  // plan's step 2 (2026-12-19) the one kind tree's top level (PantheonKinds, engine/kinds.js: Equipment, Mods, Arcanes,
  // Void Relics, Resources, Enemies, Quests, Places, Cosmetics and other). Every catalogue row belongs to exactly one
  // (groupOf); 'all' is every row. A group may also be one of a top kind's subs (Primary, Vehicles, Components ...),
  // or "mod:<TAB>", one of the game's mod tabs (PantheonKinds.MOD_TABS).
  const KINDS = global.PantheonKinds;
  const GROUPS = [{ id: 'all', label: 'All' }].concat(KINDS.TOP);
  function groupOf(row) { return KINDS.topOf(row); }
  // Is the row in this group (a top kind, a sub kind or a mod tab)?
  function inGroup(row, group) {
    if (!group || group === 'all') return true;
    const k = KINDS.of(row);
    if (k.top === group || k.sub === group) return true;
    const m = /^mod:(\w+)$/.exec(group);
    return !!m && k.top === 'mods' && (m[1] === 'ALL' || KINDS.modTabs(row.entry, row.id).has(m[1]));
  }
  function matcher(text) {
    const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
    return { any: words.length > 0, hit: row => { const hay = (row.name + ' ' + row.category + ' ' + row.id).toLowerCase(); return words.every(w => hay.includes(w)); } };
  }
  // Search: every word must appear in the name, category or id (case-insensitive). group (optional): only rows of
  // that group; with a group and no words, the group itself is listed (browsing). No words and no group finds nothing.
  function search(catalogue, text, limit, group) {
    const m = matcher(text), g = group && group !== 'all' ? group : null;
    if (!m.any && !g) return [];
    const out = [];
    for (const row of catalogue) {
      if (g && !inGroup(row, g)) continue;
      if (m.hit(row)) {
        out.push(row);
        if (out.length >= (limit || 100)) break;
      }
    }
    return out;
  }
  // (BH2-002) Rows ranked by how well their name answers the text, as "Go to" ranks items: the name that is the text,
  // then names that start with it, then names with a word that starts with it, then the rest (the text found inside a
  // word, or only in the category or id); on a tie the shorter name, then the order given. Returns a new list.
  function rankByName(rows, text) {
    const want = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const level = row => {
      const name = String(row.name || '').toLowerCase();
      if (!want) return 4;
      if (name === want) return 0;
      if (name.startsWith(want)) return 1;
      if (name.split(/[\s\-]+/).some(w => w.startsWith(want)) || name.includes(' ' + want)) return 2;
      return name.includes(want) ? 3 : 4;
    };
    return (rows || []).map((row, order) => ({ row, order, lv: level(row), len: String(row.name || '').length }))
      .sort((a, b) => a.lv - b.lv || a.len - b.len || a.order - b.order).map(x => x.row);
  }
  // How many rows a search finds in each group (not cut at a limit): { all, frames, weapons, ... }. With no words it
  // counts the whole catalogue, which is what browsing a group lists.
  function groupCounts(catalogue, text) {
    const m = matcher(text), counts = {};
    for (const g of GROUPS) counts[g.id] = 0;
    for (const t of KINDS.TREE) for (const sub of t.subs || []) counts[sub.id] = 0;
    for (const tab of KINDS.MOD_TABS) counts['mod:' + tab] = 0;
    for (const row of catalogue) {
      if (!m.hit(row)) continue;
      const k = KINDS.of(row);
      counts.all++; counts[k.top]++;
      if (k.sub) counts[k.sub]++;
      if (k.top === 'mods') { counts['mod:ALL']++; KINDS.modTabs(row.entry, row.id).forEach(tab => { counts['mod:' + tab]++; }); }
    }
    return counts;
  }
  // A relic's refinement, from the end of its id (the export lists each relic four times under one name).
  const REFINEMENT = { Bronze: 'Intact', Silver: 'Exceptional', Gold: 'Flawless', Platinum: 'Radiant' };
  function relicRefinement(id) {
    const m = /(Bronze|Silver|Gold|Platinum)$/.exec(String(id || ''));
    return m ? REFINEMENT[m[1]] : null;
  }

  function countByCategory(catalogue) {
    const counts = {};
    for (const row of catalogue) counts[row.category] = (counts[row.category] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  // The numbers that differ between two versions of one export entry: [{ path, from, to }], path in dots
  // ("criticalChance", "damagePerShot.3", "attacks.0.speed"). Numbers only; a number added or removed is left out.
  function numberFields(a, b) {
    const flat = (v, path, out) => {
      if (typeof v === 'number') out.set(path, v);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flat(x, path ? path + '.' + k : k, out);
      return out;
    };
    const x = flat(a, '', new Map()), y = flat(b, '', new Map());
    const out = [];
    for (const [path, to] of y) if (x.has(path) && x.get(path) !== to) out.push({ path, from: x.get(path), to });
    return out;
  }

  // Patch almanac: compares two versions of one export file by unique name. Changed entries carry the numbers that
  // changed (fields), which Huginn checks the patch notes against.
  function diffFile(oldJson, newJson) {
    const index = json => {
      const map = new Map();
      for (const list of Object.values(json || {})) {
        if (!Array.isArray(list)) continue;
        for (const e of list) {
          const id = e.uniqueName || e.abilityUniqueName;
          if (id) map.set(id, { name: e.name || e.abilityName || id, text: JSON.stringify(e) });
        }
      }
      return map;
    };
    const before = index(oldJson), after = index(newJson);
    const added = [], removed = [], changed = [];
    for (const [id, v] of after) {
      if (!before.has(id)) added.push({ id, name: v.name });
      else if (before.get(id).text !== v.text) changed.push({ id, name: v.name, fields: numberFields(JSON.parse(before.get(id).text), JSON.parse(v.text)) });
    }
    for (const [id, v] of before) if (!after.has(id)) removed.push({ id, name: v.name });
    return { added, removed, changed };
  }

  // (s54) Mods players hold that Digital Extremes' list leaves out. Quick Thinking: the list has only its flawed
  // copy (three ranks, to +80%), so every config with the real one opened without it.
  // The real mod, from the WARFRAME Wiki: six ranks, +40% to +240%, drain 6 to 11, Vazarin polarity, rare.
  const MISSING_MODS = [{
    uniqueName: '/Lotus/Upgrades/Mods/Warframe/AvatarPowerToHealthOnDeathMod', name: 'Quick Thinking', polarity: 'AP_DEFENSE', rarity: 'RARE', codexSecret: false, baseDrain: 6, fusionLimit: 5,
    compatName: 'WARFRAME', type: 'WARFRAME', addedByPantheon: true,
    levelStats: [40, 80, 120, 160, 200, 240].map(n => ({ stats: ['Drains Energy to stop Lethal Damage with +' + n + '% Efficiency.'] }))
  }];
  // The list with the missing ones added (each only when the list does not have it).
  function withMissingMods(list) { const have = new Set((list || []).map(m => m && m.uniqueName)); return (list || []).concat(MISSING_MODS.filter(m => !have.has(m.uniqueName))); }
  const api = { CATALOGUE_VERSION, MISSING_MODS, withMissingMods, buildCatalogue, buildReport, buildCache, search, rankByName, modSetName, countByCategory, diffFile, numberFields, categoryOf, GROUPS, groupOf, inGroup, groupCounts, relicRefinement };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonGameData = api;
})(typeof window !== 'undefined' ? window : globalThis);
