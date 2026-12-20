// Looks (plan cosmetic-looks, step 1): one item's saved appearances, read from the inventory's own Configs[], as named
// parts and colours. Nothing here is sent anywhere; the page (app/js/looks.js) draws what this returns.
//
// The inventory keeps, for each Warframe, weapon, companion and the rest, a list of configs (the A, B, C... the
// arsenal shows). Each config may hold:
//   Skins: the cosmetic parts, one place a part (helmet, skin, syandana, armour, sigil...), '' for the default. A
//          place holds a game path ("/Lotus/Upgrades/Skins/...") or the 24-hex id of an owned copy of a skin, kept in
//          the inventory's WeaponSkins list with its game path.
//   pricol, attcol, syancol, sigcol, eyecol: colour blocks (the item, its attachments, the syandana, the sigil, the
//          eyes). Each has slots t0..t3 (primary to quaternary), m0, m1 (the accents) and en, e1 (the energy colours),
//          each a colour as a signed 32-bit ARGB number. An unset block is an empty list.
// This file runs in chakra.dll too: no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
(function (global) {
  'use strict';

  const BLOCKS = [
    { key: 'pricol', label: 'Main' },
    { key: 'attcol', label: 'Attachments' },
    { key: 'syancol', label: 'Syandana' },
    { key: 'sigcol', label: 'Sigil' },
    { key: 'eyecol', label: 'Eyes' }
  ];
  const SLOTS = [
    { key: 't0', label: 'Primary' }, { key: 't1', label: 'Secondary' }, { key: 't2', label: 'Tertiary' }, { key: 't3', label: 'Quaternary' },
    { key: 'm0', label: 'Accents' }, { key: 'm1', label: 'Second accents' }, { key: 'en', label: 'Energy' }, { key: 'e1', label: 'Second energy' }
  ];
  const HEX24 = /^[0-9a-f]{24}$/i;
  const two = n => (n < 16 ? '0' : '') + n.toString(16).toUpperCase();

  // A colour as the inventory keeps it (a signed 32-bit ARGB number, or the same number unsigned) ->
  // { argb (unsigned), a, r, g, b, hex: '#RRGGBB', alpha: 0..1 }; null for anything that is not a whole number in range.
  function colour(value) {
    const n = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
    if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n < -2147483648 || n > 4294967295) return null;
    const u = n >>> 0, a = (u >>> 24) & 255, r = (u >>> 16) & 255, g = (u >>> 8) & 255, b = u & 255;
    return { argb: u, a, r, g, b, hex: '#' + two(r) + two(g) + two(b), alpha: Math.round(a / 255 * 100) / 100 };
  }
  // Back to the inventory's own form (signed 32-bit) from '#RRGGBB' or '#AARRGGBB' (alpha 255 when not given); null when
  // it is not a colour.
  function toSigned(hex) {
    const s = String(hex || '').replace(/^#/, '');
    if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return null;
    return parseInt(s.length === 6 ? 'FF' + s : s, 16) | 0;
  }

  // The owned skin copies' ids -> their game paths: from the inventory's own WeaponSkins list, and from a kept map
  // { <ItemId>: <game path> } (WeaponSkinIds, at the top or under OtherHeld) where Pantheon's copy of an account has one.
  function skinIndex(inventory) {
    const out = new Map(), inv = inventory && typeof inventory === 'object' ? inventory : {};
    for (const w of Array.isArray(inv.WeaponSkins) ? inv.WeaponSkins : []) {
      if (!w || typeof w.ItemType !== 'string') continue;
      const id = w.ItemId && (w.ItemId.$oid || w.ItemId.$id);
      if (typeof id === 'string') out.set(id.toLowerCase(), w.ItemType);
    }
    const other = inv.OtherHeld && typeof inv.OtherHeld === 'object' ? inv.OtherHeld : {};
    for (const map of [inv.WeaponSkinIds, other.WeaponSkinIds]) {
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      for (const id of Object.keys(map)) if (HEX24.test(id) && typeof map[id] === 'string' && /^\/Lotus\//.test(map[id])) out.set(id.toLowerCase(), map[id]);
    }
    return out;
  }

  // One colour block -> { key, label, slots: [{ key, label, hex, alpha, argb }] } with only the slots that are set;
  // null when the block is unset (an empty list, nothing in it, or not an object).
  function block(def, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const slots = [];
    for (const s of SLOTS) {
      const c = colour(value[s.key]);
      if (c) slots.push({ key: s.key, label: s.label, hex: c.hex, alpha: c.alpha, argb: c.argb });
    }
    return slots.length ? { key: def.key, label: def.label, slots } : null;
  }

  // One config -> { index, name, parts: [{ place, id, name, picture, kind }], unknown: parts with a game path but no name
  // in the game data, unresolved: owned skin copies (24-hex ids) the inventory given does not name (Pantheon's kept
  // copy of an account leaves WeaponSkins' ids behind), colours: [block], empty: nothing set }.
  //   opts.nameOf(gamePath) -> { name, picture, kind } | null (the catalogue; the page gives it); opts.skins: skinIndex().
  // A part is never shown by its game path: one with no name is only counted (unknown).
  function readConfig(config, index, opts) {
    const o = opts || {}, nameOf = typeof o.nameOf === 'function' ? o.nameOf : () => null, skins = o.skins instanceof Map ? o.skins : new Map();
    const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
    const parts = [];
    let unknown = 0, unresolved = 0;
    (Array.isArray(c.Skins) ? c.Skins : []).forEach((raw, place) => {
      if (typeof raw !== 'string' || !raw) return;
      const path = HEX24.test(raw) ? skins.get(raw.toLowerCase()) || '' : raw;
      if (!path) { unresolved++; return; }
      let found = null;
      try { found = path ? nameOf(path) : null; } catch (e) { found = null; }
      const name = found && typeof found.name === 'string' ? found.name.trim() : '';
      if (!name || /^\/Lotus\//.test(name)) { unknown++; return; }
      parts.push({ place, id: path, name, picture: found.picture || path, kind: typeof found.kind === 'string' ? found.kind : '' });
    });
    const colours = [];
    for (const def of BLOCKS) { const b = block(def, c[def.key]); if (b) colours.push(b); }
    const name = typeof c.Name === 'string' ? c.Name.trim().slice(0, 60) : '';
    return { index: typeof index === 'number' ? index : 0, name, parts, unknown, unresolved, colours, empty: !parts.length && !unknown && !unresolved && !colours.length };
  }

  // One inventory item (a Suits, LongGuns, KubrowPets... entry) -> { configs: [readConfig], saved: how many are not empty,
  // none: it has no configs at all }.
  function ofItem(item, opts) {
    const list = item && Array.isArray(item.Configs) ? item.Configs : [];
    const configs = list.map((c, i) => readConfig(c, i, opts));
    return { configs, saved: configs.filter(c => !c.empty).length, none: !list.length };
  }

  // The inventory entry for an arsenal item: by its ItemId when given, else the first entry of that game path in any
  // list. null when there is none.
  function findItem(inventory, itemId, type) {
    if (!inventory || typeof inventory !== 'object') return null;
    const want = typeof itemId === 'string' ? itemId.toLowerCase() : '';
    let byType = null;
    for (const key of Object.keys(inventory)) {
      const list = inventory[key];
      if (!Array.isArray(list)) continue;
      for (const x of list) {
        if (!x || typeof x !== 'object' || !Array.isArray(x.Configs)) continue;
        const id = x.ItemId && (x.ItemId.$oid || x.ItemId.$id);
        if (want && typeof id === 'string' && id.toLowerCase() === want) return x;
        if (!byType && type && x.ItemType === type) byType = x;
      }
    }
    return byType;
  }

  // Palettes (Looks, step 2a): DE's export lists each colour palette's colours in `hexColours` ([{ value: '0x00RRGGBB' }]),
  // row by row. The 90-colour palettes are 5 colours wide (checked against the wiki's grids, 2026-12-19): colour i is
  // row floor(i/5)+1, column (i mod 5)+1. Other sizes (the Operator skin tones: 108, 55, 40) have no confirmed width,
  // so their colours are named by position only. rows: catalogue rows ({ id, name, entry: { hexColours } }).
  const PALETTE_WIDTH = { 90: 5 };
  function palettes(rows) {
    const list = [], byRgb = new Map();
    for (const r of Array.isArray(rows) ? rows : []) {
      const hc = r && r.entry && Array.isArray(r.entry.hexColours) ? r.entry.hexColours : null;
      if (!hc || !hc.length || typeof r.id !== 'string') continue;
      const p = { id: r.id, name: String(r.name || '').trim() || 'A palette', size: hc.length, width: PALETTE_WIDTH[hc.length] || 0 };
      list.push(p);
      hc.forEach((c, i) => {
        const m = /^(?:0x)?[0-9a-f]{2}([0-9a-f]{6})$/i.exec(String(c && c.value != null ? c.value : ''));
        if (!m) return;
        const rgb = m[1].toUpperCase(), at = byRgb.get(rgb) || [];
        if (!at.some(x => x.palette === p)) at.push({ palette: p, pos: i });
        byRgb.set(rgb, at);
      });
    }
    return { list, byRgb };
  }
  // The palettes an account holds: the kept copy's OtherHeld.FlavourItems ids, or a raw inventory's FlavourItems.
  function ownedPalettes(inventory) {
    const out = new Set(), inv = inventory && typeof inventory === 'object' ? inventory : {};
    const kept = inv.OtherHeld && inv.OtherHeld.FlavourItems;
    if (kept && typeof kept === 'object' && !Array.isArray(kept)) for (const id of Object.keys(kept)) out.add(id);
    for (const x of Array.isArray(inv.FlavourItems) ? inv.FlavourItems : []) if (x && typeof x.ItemType === 'string') out.add(x.ItemType);
    return out;
  }
  // Where a colour ('#RRGGBB', alpha ignored) sits: { custom, total, places: [{ id, name, owned, row, column, position }] },
  // at most `max` places (3), palettes the player owns first, then by name. row/column are 0 when the width isn't known.
  function nameColour(index, hex, owned, max) {
    const rgb = String(hex || '').replace(/^#/, '').toUpperCase().slice(-6), at = index && index.byRgb ? index.byRgb.get(rgb) || [] : [];
    const own = owned instanceof Set ? owned : new Set();
    const places = at.map(x => {
      const w = x.palette.width;
      return { id: x.palette.id, name: x.palette.name, owned: own.has(x.palette.id), position: x.pos + 1, row: w ? Math.floor(x.pos / w) + 1 : 0, column: w ? x.pos % w + 1 : 0 };
    }).sort((a, b) => (b.owned - a.owned) || a.name.localeCompare(b.name) || a.position - b.position);
    return { custom: !places.length, total: places.length, places: places.slice(0, max || 3) };
  }
  function placeText(p) { return p.row ? p.name + ', row ' + p.row + ', column ' + p.column : p.name + ', position ' + p.position; }

  // (Looks, step 3) Where a part comes from, as short tags, from the shop offers PantheonGoals.vendorIndex/offersFor give
  // ({ shop, when }): 'Baro' (Baro Ki'Teer), 'Event' (an event's shop), else the shop's name ('Nightwave Cred Offerings',
  // 'Steel Meridian'). At most 3, in the offers' order, each once. [] when nothing says: no tag is ever guessed.
  // (No source in Pantheon says a skin is sold in the Market or is TennoGen, so neither tag is given yet.)
  function sourceTags(offers) {
    const out = [];
    for (const o of Array.isArray(offers) ? offers : []) {
      if (!o) continue;
      const shop = String(o.shop || '');
      const tag = o.when === 'baro' || /^Baro Ki.Teer$/.test(shop) ? 'Baro' : o.when === 'event' ? 'Event' : shop;
      if (tag && !out.includes(tag)) out.push(tag);
      if (out.length >= 3) break;
    }
    return out;
  }

  const api = { BLOCKS, SLOTS, colour, toSigned, skinIndex, readConfig, ofItem, findItem, palettes, ownedPalettes, nameColour, placeText, sourceTags };
  global.PantheonLooks = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
