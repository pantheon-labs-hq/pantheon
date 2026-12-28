// Pantheon engine: one identity layer for game things (index plan step 4b, 2026-12-19, the lead's normalising plan).
// Pure functions, no file or network access. Loaded before every other engine file, by the page and by the helper's
// background watch (helper/Pantheon.Watch.psm1).
// - idOf(id): the one plain form of a game id. DE writes a thing sold in a shop as /Lotus/StoreItems/...; the same
//   thing elsewhere is /Lotus/.... Every page compares ids in the plain form.
// - looseIdOf(id): idOf, and /Lotus/Types/StoreItems/... to /Lotus/Types/... too, for looking a name or a picture up.
//   Not for keys: some /Lotus/Types/StoreItems/ ids (Loid's commissions, task packages) are things of their own with
//   no plain twin, and the shop and purchase tables key them in that form.
// - storeIdOf(id): the shop form, for the few lists keyed by it.
// - nameKey(name): the one key two names are compared by: accents folded (NFD), lower case, only a-z and 0-9.
//   "Mímir" and "mimir" and "MIMIR!" are one key. The helper's own key (Get-PantheonShopKey) folds the same way.
// - baseOf(item, opts): the thing a variant is of: DE's parentName when the row gives one (and a name for it is
//   known), else one rule on the name: a trailing Prime, Umbra, Vandal or Wraith and a leading variant word (MK1-,
//   Kuva, Tenet, Coda, Prisma, Dex ...) come off; a leading word comes off only when what is left is a known name
//   (opts.exists), or with no such check, unless the name is one of the few where the word is part of it (Dex Pixia).
// - frameBaseOf(name): the Warframe a frame's name is of: one trailing " Prime" or " Umbra" off ("Excalibur Umbra" ->
//   "Excalibur"). Only for frame names: it is the rule the frame pages used, kept as it was.
// - display(id, name): what a page shows for a thing: its name, else "Unknown item" (never the raw path), with the
//   raw id kept aside for the hover text and the developer notes.
// - compatOf(mod, opts): DE's compatName taken apart once: { kind (the mod's type, "WARFRAME", "PRIMARY" ...),
//   class (what it fits, "Rifle", "Claws", "WARFRAME"; null when it names one thing), itemId (the one thing an
//   augment is for, when opts.idByName knows the name), raw (DE's text, trimmed) }.
// - aliases (app/data/aliases.json, { aliases: { id: { names, source } } }): setAliases(table), aliasName(id) (the name
//   shown for a thing DE's export leaves unnamed), aliasesOf(id) (all its names), idByName(name) (the thing an alias
//   names), unlisted() (the things DE's export does not list: the entries with a category, rows for the catalogue).
//   The page reads the file at start; the helper's engine runner hands it in as __pantheonAliases.
// Every function is total: null, undefined, numbers, objects or empty text give a defined answer, never a throw.
'use strict';

(function (global) {
  const str = v => (typeof v === 'string' ? v : v == null || typeof v === 'object' || typeof v === 'function' ? '' : String(v));

  function idOf(id) {
    const s = str(id).trim();
    if (!s) return '';
    return s.replace(/^\/Lotus\/StoreItems\//, '/Lotus/');
  }
  function looseIdOf(id) { return idOf(id).replace(/^\/Lotus\/Types\/StoreItems\//, '/Lotus/Types/'); }
  function storeIdOf(id) {
    const s = idOf(id);
    return /^\/Lotus\//.test(s) ? s.replace(/^\/Lotus\//, '/Lotus/StoreItems/') : s;
  }
  // Are two ids the same thing?
  function sameId(a, b) { const x = idOf(a); return !!x && x === idOf(b); }

  // (The helper runs this in Windows' own JavaScript engine: String.prototype.normalize is there on Windows 10, but a
  // missing one only means accents are dropped instead of folded.)
  const canFold = typeof ''.normalize === 'function';
  function nameKey(name) {
    let s = str(name);
    if (!s) return '';
    if (canFold) { try { s = s.normalize('NFD'); } catch (e) { /* kept as it is: accented letters are then dropped */ } }
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function sameName(a, b) { const x = nameKey(a); return !!x && x === nameKey(b); }

  // A name as shown: DE's tags in front ("<ARCHWING> Odonata Prime") off, spaces tidied.
  // (2026-12-27) A tag inside a name leaves the space: "File-a-Style<RETRO_TM> Binder" read "File-a-StyleBinder".
  function tidyName(name) { return str(name).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }

  const VARIANT_END = /\s+(Prime|Umbra|Vandal|Wraith)$/;
  const VARIANT_START = /^(MK1-|(Kuva|Tenet|Coda|Prisma|Dex|Sancti|Synoid|Telos|Vaykor|Secura|Rakta|Carmine|Mara|Ceti)\s+)/;
  // Names whose leading word is part of the name, not a variant of something else (exalted weapons, one-offs).
  const WHOLE = new Set(['dexpixia', 'dexpixiaprime']);
  // item: a name, or a row ({ name, parentName | entry.parentName }); opts: { nameOf(id) -> name, exists(name) -> bool }.
  function baseOf(item, opts) {
    const o = opts || {}, row = item && typeof item === 'object' ? item : null;
    const parent = row ? str(row.parentName || (row.entry && row.entry.parentName)) : '';
    if (parent && typeof o.nameOf === 'function') {
      let n = '';
      try { n = tidyName(o.nameOf(parent)); } catch (e) { n = ''; }
      if (n) return n;
    }
    let name = tidyName(row ? row.name : item);
    if (!name) return '';
    for (let i = 0; i < 3 && VARIANT_END.test(name); i++) name = name.replace(VARIANT_END, '');
    const m = VARIANT_START.exec(name);
    if (m && !WHOLE.has(nameKey(name))) {
      const rest = name.slice(m[0].length).trim();
      let ok = !!rest;
      if (ok && typeof o.exists === 'function') { try { ok = !!o.exists(rest); } catch (e) { ok = false; } }
      if (ok) name = rest;
    }
    return name;
  }

  // DE's compatName, taken apart. opts.idByName(name) -> id: the thing a name is (for an augment's frame or weapon).
  function compatOf(mod, opts) {
    const m = mod && typeof mod === 'object' ? mod : {}, o = opts || {};
    const kind = str(m.type).trim() || null, raw = str(m.compatName).trim() || null;
    let itemId = null;
    if (raw && typeof o.idByName === 'function') { try { itemId = idOf(o.idByName(raw)) || null; } catch (e) { itemId = null; } }
    return { kind, class: itemId ? null : raw, itemId, raw };
  }

  // Names for things DE's export leaves unnamed, or knows by more than one (app/data/aliases.json).
  let aliasById = new Map(), idByAlias = new Map(), listed = [], wikiRows = [];
  function setAliases(t) {
    const byId = new Map(), byName = new Map(), rows = [], wikiList = [], list = t && typeof t === 'object' && t.aliases && typeof t.aliases === 'object' ? t.aliases : {};
    for (const k of Object.keys(list)) {
      const id = idOf(k), v = list[k], names = (v && Array.isArray(v.names) ? v.names : []).map(tidyName).filter(Boolean);
      if (!id || !names.length) continue;
      byId.set(id, names);
      if (typeof v.category === 'string' && v.category.trim() && /^\/Lotus\//.test(id)) rows.push({ id, name: names[0], category: v.category.trim(), about: str(v.about) });
      if (v.wiki === true && typeof v.productCategory === 'string' && v.productCategory.trim() && /^\/Lotus\//.test(id)) wikiList.push({ id, name: names[0], productCategory: v.productCategory.trim() });
      for (const n of names) { const key = nameKey(n); if (key && !byName.has(key)) byName.set(key, id); }
    }
    aliasById = byId; idByAlias = byName; listed = rows; wikiRows = wikiList;
    return byId.size;
  }
  function aliasesOf(id) { return (aliasById.get(idOf(id)) || aliasById.get(looseIdOf(id)) || []).slice(); }
  function aliasName(id) { const n = aliasById.get(idOf(id)) || aliasById.get(looseIdOf(id)); return n ? n[0] : null; }
  // The things DE's export does not list (the entries with a category): { id, name, category, about } each, a copy.
  function unlisted() { return listed.map(r => Object.assign({}, r)); }
  // Things a player holds that DE's export does not list but the wiki's tables do (entries marked wiki, with the
  // inventory list they are kept in): { id, name, productCategory } each, a copy. Hephaestus makes weapons of them.
  function wikiOnly() { return wikiRows.map(r => Object.assign({}, r)); }
  function idByName(name) { return idByAlias.get(nameKey(name)) || null; }
  if (global.__pantheonAliases) { try { setAliases(typeof global.__pantheonAliases === 'string' ? JSON.parse(global.__pantheonAliases) : global.__pantheonAliases); } catch (e) { /* no aliases: names fall back */ } }

  function frameBaseOf(name) { return str(name).replace(/ (Prime|Umbra)$/, ''); }

  // What a page shows for a thing: { name, known, raw }. raw is the id as it came, for a hover or a note.
  function display(id, name) {
    const n = tidyName(name), raw = str(id);
    if (n && !/^\/Lotus\//.test(n)) return { name: n, known: true, raw };
    return { name: 'Unknown item', known: false, raw };
  }

  const api = { idOf, looseIdOf, storeIdOf, sameId, nameKey, sameName, tidyName, baseOf, frameBaseOf, display, compatOf, setAliases, aliasName, aliasesOf, idByName, unlisted, wikiOnly };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonCodex = api;
})(typeof window !== 'undefined' ? window : globalThis);
