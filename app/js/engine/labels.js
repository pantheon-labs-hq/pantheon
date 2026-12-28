// Pantheon engine: the one place a game thing gets the name Pantheon shows (2026-12-18, the owner: "There's too many
// items and NPCs with bad labelling in Pantheon."). Pure functions, no page access.
//
// A name comes, in this order, from:
//   1. DE's Public Export (the catalogue row's own name), when it is a real name and not a code;
//   2. Pantheon's curated table (app/data/labels.json), for the things the export does not name (hubs, NPCs and
//      vendors, places, a few items), each with its public source;
//   3. the names DE's export leaves out (app/data/aliases.json, through PantheonCodex), each with its public source;
//   4. a readable fallback: the code's last part as words ("PraghasaVendor" -> "Praghasa Vendor"), never the raw path,
//      a language key or a CamelCase code.
// looksBad(text) tells a name still shown as a code; the test suite walks the fixtures with it.
'use strict';

(function (global) {
  let table = { names: {}, icons: {}, tilesets: {}, rooms: {}, plain: {}, weapons: [] };
  // The curated table (app/data/labels.json): { names: { key: { name, place, source } }, icons: { id: { id | file | glyph, source } } }.
  // A key is a game id ("/Lotus/..."), or a bare code as the game writes it in its log or its world state.
  function setTable(t) {
    table = { names: (t && t.names) || {}, icons: (t && t.icons) || {}, tilesets: (t && t.tilesets) || {}, rooms: (t && t.rooms) || {}, plain: (t && t.plain) || {}, weapons: ((t && t.weapons) || []).map(([rx, words]) => [new RegExp(rx), words]) };
    caseless = null;
  }
  let caseless = null;
  function curated(key) {
    const k = String(key == null ? '' : key);
    if (!k) return null;
    // A game id by itself (with or without /StoreItems/); a bare code also in any case ("IceBladeHUB"). A path is
    // never matched by its last part alone: "/Lotus/.../Docks" is not the hub the log calls Docks.
    const hit = table.names[k] || table.names[plain(k)];
    if (hit) return hit.name || null;
    if (k.includes('/')) return null;
    if (Object.prototype.hasOwnProperty.call(table.plain, k)) return table.plain[k];
    if (!caseless) { caseless = new Map(); for (const [n, v] of Object.entries(table.plain)) caseless.set(n.toLowerCase(), { name: v }); for (const [n, v] of Object.entries(table.names)) caseless.set(n.toLowerCase(), v); }
    const c = caseless.get(k.toLowerCase()) || caseless.get(k.replace(/_HUB$/i, '').toLowerCase()) ||
      caseless.get(k.replace(/(?:Agent|Avatar)(?:PNW|MITW)?\d*$/, '').toLowerCase()) || caseless.get(bare(k).toLowerCase());
    return c ? c.name || null : null;
  }

  // (Index plan step 4b) The one plain id: PantheonCodex.idOf (engine/codex.js, loaded first).
  const plain = id => PantheonCodex.looseIdOf(id);
  const tail = id => { const s = String(id || '').replace(/[\/\\]+$/, ''); return s.slice(s.lastIndexOf('/') + 1); };
  // Internal words dropped from a code's words (they name the code's kind, not the thing).
  const NOISE = new Set(['Lotus', 'Types', 'Type', 'Store', 'Items', 'Item', 'Tn', 'Tenno', 'Player', 'Base', 'Default', 'Gameplay', 'Resources', 'Misc']);
  // Words written in capitals or otherwise in the game.
  const WORD = { Mk: 'MK', Ii: 'II', Iii: 'III', Iv: 'IV', Npc: 'NPC', Sp: 'SP', Hp: 'HP', Xp: 'XP', Mr: 'MR', Ui: 'UI', Ai: 'AI', Bp: 'BP' };

  // (2026-12-26) A code without the letters that only say which part of the game made it ("HMTau...", "PNW...") or what
  // kind of object it is ("...Agent", "...Avatar12", "...DamageTrigger"). The helper's ConvertTo-PantheonBareCode is the same.
  function bare(code) {
    let s = String(code == null ? '' : code);
    const cut = rx => { const t = s.replace(rx, ''); if (t) s = t; };
    s = s.replace(/^SentBryskoShotgun(?=[A-Z]|$)/, 'Vondar').replace(/^SentEntTonfa(?=[A-Z]|$)/, 'Dabormu');   // two weapons whose parts the files name otherwise
    cut(/^(?:HMTau|HM|Tsc|PNW|JS2M|MITW|EV)(?=[A-Z][a-z])/);
    cut(/(?:Agent|Avatar)(?:PNW|MITW)?\d*$/); cut(/(?:PNW|MITW)$/); cut(/(?:Damage|Script)*Trigger$/); cut(/F[Xx]$/); cut(/N(?:PC|pc)$/);
    return s;
  }

  // A code's last part as words: "PraghasaVendor" -> "Praghasa Vendor", "MT_DEFENSE" -> "Defense",
  // "TauFornaxDogTagAce" -> "Tau Fornax Dog Tag Ace", "SolNode177" -> "Sol Node 177". Never a path, never empty
  // for a non-empty code ("" only for nothing).
  function readable(code) {
    let s = tail(String(code || '').replace(/\\+\//g, '/')).replace(/\.[a-z]{2,5}$/i, '');   // (the log writes some paths "\/Lotus\/...")
    if (!s) return '';
    s = bare(s);
    s = s.replace(/^(MT|FC|SC|CMC|ACC)_/, '');                      // DE's prefixes for mission types, factions and the like
    let parts;
    if (/^[A-Z0-9_]+$/.test(s) && /[A-Z]{2}/.test(s)) parts = s.split(/_+/).filter(Boolean).map(w => w.charAt(0) + w.slice(1).toLowerCase());
    // (no flatMap: the helper runs this in Windows' own JavaScript engine, which lacks it)
    else parts = [].concat.apply([], s.split(/[_\s]+/).map(w => w.match(/[A-Z]+(?=[A-Z][a-z]|\d|$)|[A-Z]?[a-z]+|[A-Z]+|\d+/g) || [])).map(w => w.length > 1 && w === w.toUpperCase() && !/\d/.test(w) && w.length > 3 ? w.charAt(0) + w.slice(1).toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1));
    const kept = parts.filter(w => !NOISE.has(w));
    const words = (kept.length ? kept : parts).map(w => WORD[w] || w);
    return words.join(' ').trim() || s;
  }

  // True when a name the page shows is still a code: a path, a language key, a CamelCase or CODE_CASE id, a
  // placeholder ("Unknown", "undefined"), or nothing at all.
  const BAD = [
    ['path', /\/Lotus\/|^\/[A-Za-z]+\//],
    ['language key', /(^|\/)Language\/|^\$?[A-Z][A-Za-z]+\/[A-Z][A-Za-z]+\//],
    ['code', /^[A-Z][a-z]+(?:[A-Z][a-z0-9]+){2,}$|^[A-Z][a-z]{2,}(?:[A-Z][a-z0-9]{2,})+$|^[A-Z][a-z]+[A-Z][a-z]+\d+$|^[a-z]+[A-Z][A-Za-z0-9]*$|^[A-Z]{2,}_[A-Z0-9_]+$/],
    ['placeholder', /^(?:unknown|undefined|null|nan|\[object object\])$/i],
    ['empty', /^\s*$/]
  ];
  function looksBad(text) {
    const t = String(text == null ? '' : text).trim();
    for (const [why, rx] of BAD) if (rx.test(t)) return why;
    return null;
  }

  // Capital words that stay capitals when a name written all in capitals is put in the usual case.
  const KEEP_CAPS = new Set(['MK', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XP', 'MR', 'HP', 'AI', 'UI', 'EMP', 'ID', 'TV', 'CD', 'DJ', 'OK']);
  // DE's name, unless it is itself a code ("PH_GLYPH", "/Lotus/Language/..."). A name DE writes all in capitals
  // ("NIGHTWAVE STANDING") is shown in the case of every other name ("Nightwave Standing"); short capital words with
  // a number or of three letters or fewer stay (MK II, XP).
  function usable(name) {
    let n = String(name == null ? '' : name).replace(/<[^>]+>\s*/g, '').trim();
    if (!n || looksBad(n)) return '';
    if (/[A-Z]{4}/.test(n) && n === n.toUpperCase()) n = n.split(/(\s+|-)/).map(w => /\d/.test(w) || KEEP_CAPS.has(w) || !/[A-Z]/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()).join('');
    return n;
  }

  // The name of a game thing. key: a game id or a code. rowName: the export's name for it when the caller has the
  // catalogue row (the row's own name may be a code: gamedata.js falls back to the id's last part). Always a name.
  function name(key, rowName) {
    const k = String(key == null ? '' : key);
    const own = usable(rowName);
    if (own && own !== tail(k) && own !== String(rowName).trim()) return own;   // DE's own name, put in the usual case
    if (own && own !== tail(k)) return curated(k) || own;
    // (Index plan step 4b) Then the names DE's export leaves out (app/data/aliases.json, PantheonCodex): after DE's own.
    const known = curated(k) || own || (typeof PantheonCodex !== 'undefined' && PantheonCodex.aliasName(k));
    // (2026-12-26) A place on the star chart no list names: said so, its number kept to tell it from another.
    const node = !known && k.match(/^(Sol|Tau)Node(\d+)(?:_Hard)?$/);
    return known || (node ? 'Unnamed place' + (node[1] === 'Tau' ? ' in Tau' : '') + ' (' + node[2] + ')' : readable(k));
  }

  // (2026-12-27) A star chart node DE's export leaves out (every Railjack mission, the Junctions, the Sanctuary's), with
  // its planet or region: "Sover Strait (Earth Proxima)". '' for a code the table has no name for.
  function placed(code) {
    const k = String(code == null ? '' : code), n = k && !k.includes('/') && Object.prototype.hasOwnProperty.call(table.names, k) ? table.names[k] : null;
    return n && n.name ? n.name + (n.place ? ' (' + n.place + ')' : '') : '';
  }

  // The pictures to try for a game thing, best first (each one the page asks the helper for in turn), and the glyph
  // to show when none can be had: { ids: [game ids], file (a wiki file the shop table names), glyph }.
  //   ids: the id itself, its form without /StoreItems/, a blueprint's product, the curated table's stand-in.
  function icon(id, opts) {
    const o = opts || {}, k = String(id == null ? '' : id), ids = [];
    const add = x => { if (typeof x === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(x) && !ids.includes(x)) ids.push(x); };
    const cur = table.icons[k] || table.icons[plain(k)] || null;
    if (cur && cur.id) add(cur.id);
    add(k); add(plain(k)); add(o.product); add(o.product && plain(o.product));
    return { ids, file: (cur && cur.file) || o.file || null, glyph: glyphFor(o.category || (cur && cur.glyph) || '', k) };
  }
  // The placeholder's glyph by the kind of thing (a letter, not a picture: always there, the same size).
  function glyphFor(category, id) {
    const c = String(category || '') + ' ' + String(id || '');
    if (/Blueprint|Recipe/i.test(c)) return 'blueprint';
    if (/\bMods?\b|Upgrades\/Mods/i.test(c)) return 'mod';
    if (/Arcane|CosmeticEnhancers/i.test(c)) return 'arcane';
    if (/Relic|Projections/i.test(c)) return 'relic';
    if (/Primary|Secondary|Melee|Weapon|Arch-gun|Arch-melee/i.test(c)) return 'weapon';
    if (/Warframe|Powersuits|Necramech|Archwing/i.test(c)) return 'warframe';
    if (/Resource|MiscItems|Gameplay\/.*Resources|DogTag/i.test(c)) return 'resource';
    if (/Sigil|Glyph|Skin|Customization|Decoration|ShipDeco|Scene|Avatar/i.test(c)) return 'cosmetic';
    if (/Key|Quest/i.test(c)) return 'key';
    return 'item';
  }

  // (2026-12-19, polish pass 2) The names whose "The" is an article in the game's own use (the syndicates, the Steel
  // Path, the Murmur's boss), so in the middle of a sentence it is "the Quills". Not every name that starts with "The":
  // a quest, song or scene title ("The New War", "The Old Blood Login Music") keeps its capital wherever it stands.
  const ARTICLE_NAMES = new Set(['The Perrin Sequence', 'The Quills', 'The Holdfasts', 'The Hex', 'The Steel Path', "The Devil's Triad", 'The Murmur', 'The Hollow Vein']);
  // A name as it stands mid-sentence: "the Quills" for one of those, any other name as it is.
  function inSentence(n) { const s = String(n == null ? '' : n); return ARTICLE_NAMES.has(s) ? 'the' + s.slice(3) : s; }
  // A name after an article of the sentence's own ("a level 200 Hollow Vein"): one of those without its "The".
  function noArticle(n) { const s = String(n == null ? '' : n); return ARTICLE_NAMES.has(s) ? s.slice(4) : s; }

  // (2026-12-26, the owner: "make sure mission/log derived labels are proper english, not weird code labels")
  // A map tileset by the game's folder ("TauFornax" -> "Fornax"); '' when the table has no name for it.
  function tileset(folder) { const t = Object.prototype.hasOwnProperty.call(table.tilesets, String(folder)) && table.tilesets[folder]; return (t && t.name) || ''; }
  // A room by its code in the log ("TauFornax/ConCornerGoose" -> "Corner passage: Goose"): what kind it is, from the table,
  // and the word that tells it from others of its kind. '' for a kind the table doesn't know: a code is never shown.
  function room(code) {
    const c = tail(code); let kind = '';
    for (const k of Object.keys(table.rooms)) if (k.length > kind.length && c.startsWith(k) && !/^[a-z]/.test(c.slice(k.length))) kind = k;
    if (!kind) return '';
    const rest = (c.slice(kind.length).match(/[A-Z]+(?![a-z])|[A-Z][a-z]*|\d+/g) || []).join(' ');
    return table.rooms[kind].name + (rest ? ': ' + rest : '');
  }

  // What an enemy used, by the log's code for it, in words with their article ("TscSoldatoQuadPistols" -> "pistols",
  // "LasBatonWeapon" -> "a baton"). '' for a body, and for a code whose kind can't be told: better no word than a code.
  function weapon(code) {
    const s = String(code == null ? '' : code).trim();
    if (!s || /Suit[A-Z]?$/.test(s)) return '';
    const e = s.match(/^(.+?) ?Event(?: ?Script)?(?: ?Trigger)?$/);
    if (e) return 'the ' + (curated(e[1].replace(/ /g, '')) || readable(e[1])) + ' event';
    for (const [rx, words] of table.weapons) if (rx.test(s)) return words;
    return '';
  }

  // A mission's name as the game writes it, fit to be read: "Coral  (Perita) - THE STEEL PATH" -> "Coral (Perita) - The
  // Steel Path"; a bounty named by its language key -> "Bounty: Finish quickly". The helper's Format-PantheonLiveTitle.
  const SMALL = new Set(['of', 'the', 'and', 'from', 'to', 'a', 'in']);
  function mission(text) {
    let s = String(text == null ? '' : text).replace(/\\+\//g, '/').replace(/\s{2,}/g, ' ').trim();
    if (/^\/Lotus\/Language\//.test(s)) {
      const leaf = tail(s).replace(/_Name$/, '').replace(/^Challenge_/, '').replace(/Challenge$/, '').replace(/^Tau(?=[A-Z])/, '');
      const words = curated(leaf) || leaf.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
      return /Bount/.test(s) ? 'Bounty: ' + words : words;
    }
    const usual = caps => caps.toLowerCase().split(/( |-)/).map((w, i) => (i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
    // The name itself too ("VOID CASCADE (FORNAX)"), unless it is a short sign such as "H-09".
    s = s.replace(/^([A-Z][A-Z' -]+[A-Z])(?= \(| - |$)( \([A-Z' -]+\))?/, (m, n, p) => usual(n) + (p ? ' (' + usual(p.slice(2, -1)) + ')' : ''));
    return s.replace(/( - )([A-Z][A-Z' -]{3,}[A-Z])(?![a-z])/g, (m, dash, caps) => dash + usual(caps));
  }

  const api = { setTable, weapon, mission, bare, tileset, room, curated, readable, looksBad, usable, name, placed, icon, glyphFor, plain, tail, inSentence, noArticle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonLabels = api;
})(typeof window !== 'undefined' ? window : globalThis);
