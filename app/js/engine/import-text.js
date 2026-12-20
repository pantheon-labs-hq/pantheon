// Pantheon engine: a build read out of pasted text (session s52). Pure functions.
// Build sites refuse to be read by a program, so the player copies a build page's text (or types the names) and
// pastes it: the first weapon or Warframe named in it is the item, and every mod named in it, in the order they
// appear, is the build. Names are the game's own; nothing in the text is run, and only ids the game data knows come
// back, so pasted text can never put anything else into a build.
// (s57, the owner: "work on ... 'add a build from text' gaps") Also read: a mod's rank written right after its name
// ("Serration R8", "Rank 8", "Lv. 8", "(8)", "8/10"), a polarity named on the mod's line just before or after it
// ("Madurai Serration"), arcanes (one for a weapon, two for a Warframe), Archon shards ("Tauforged Crimson ... Ability
// Strength", up to five), and a Warframe's exalted weapon: the mods that fit it and not the Warframe go on it.
'use strict';

(function (global) {
  // (normalise step 6, 2026-12-19) Slots, shards and ranks are the one build schema's (engine/build-schema.js).
  const LIM = global.PantheonBuildSchema.LIMITS;
  const MAX_TEXT = 60000, SLOTS = LIM.modSlots, SHARD_SLOTS = LIM.shards;
  const isWord = ch => !!ch && /[A-Za-z0-9]/.test(ch);
  // The polarities by the names people write for them (DE's own codes are what a build keeps).
  // (normalise, 2026-12-19) The shared vocabulary's names, lower case; not "any", a word pasted text is full of.
  const POLARITY_WORDS = {};
  for (const e of global.PantheonVocab.list('polarity')) if (e.pickable && e.code !== 'AP_ANY') POLARITY_WORDS[e.name.toLowerCase()] = e.code;
  const SHARD_COLOURS = global.PantheonVocab.codes('shardColour');   // (normalise, 2026-12-19) the shared vocabulary
  // A rank written right after a mod's name, on its line.
  const RANK_AFTER = /^[\s:,\-–]*(?:[\(\[]\s*)?(?:(?:r|rank|lvl|lv|level)\.?\s*(\d{1,2})|(\d{1,2})\s*\/\s*\d{1,2}|(\d{1,2})(?=\s*[\)\]]))/i;

  // Every place one of the names stands as whole words, longest names first so "Primed Serration" is not also read
  // as "Serration". names: [{ name, ... }]. Returns [{ entry, at, end }] in the order of the text; `used` marks what is taken.
  function findNames(lower, names, used) {
    const hits = [];
    const sorted = names.filter(n => n && typeof n.name === 'string' && n.name.trim().length >= 3).sort((a, b) => b.name.length - a.name.length);
    for (const entry of sorted) {
      const key = entry.name.trim().toLowerCase();
      let from = 0;
      for (;;) {
        const at = lower.indexOf(key, from);
        if (at < 0) break;
        from = at + key.length;
        if (isWord(lower[at - 1]) || isWord(lower[at + key.length])) continue;
        let free = true;
        for (let i = at; i < at + key.length; i++) if (used[i]) { free = false; break; }
        if (!free) continue;
        for (let i = at; i < at + key.length; i++) used[i] = 1;
        hits.push({ entry, at, end: at + key.length });
      }
    }
    return hits.sort((a, b) => a.at - b.at);
  }
  // Names grouped by their words, each with every id that has that name.
  function grouped(list) {
    const byName = new Map();
    for (const m of list || []) {
      if (!m || !m.id || typeof m.name !== 'string') continue;
      const key = m.name.trim().toLowerCase();
      if (!byName.has(key)) byName.set(key, { name: m.name.trim(), ids: [] });
      byName.get(key).ids.push(m.id);
    }
    return [...byName.values()];
  }
  // The part of the text's line before `at` and after `end` (never past a line break).
  const lineBefore = (lower, at, n) => { const s = lower.slice(Math.max(0, at - n), at); const k = s.lastIndexOf('\n'); return k >= 0 ? s.slice(k + 1) : s; };
  const lineAfter = (lower, end, n) => { const s = lower.slice(end, end + n); const k = s.indexOf('\n'); return k >= 0 ? s.slice(0, k) : s; };
  function rankAfter(lower, end) {
    const m = RANK_AFTER.exec(lineAfter(lower, end, 16));
    if (!m) return null;
    const v = Number(m[1] || m[2] || m[3]);
    return Number.isFinite(v) ? v : null;
  }
  // A polarity word just before the name (its last word) or just after it (its first word, past a rank), on the same line.
  function polarityNear(lower, at, end) {
    const before = /([a-z]+)[\s:,\-–]*$/.exec(lineBefore(lower, at, 16));
    const after = /^[\s:,\-–]*(?:[\(\[]?\s*(?:r|rank|lvl|lv|level)?\.?\s*\d{1,2}(?:\s*\/\s*\d{1,2})?\s*[\)\]]?)?[\s:,\-–]*([a-z]+)/.exec(lineAfter(lower, end, 28));
    return (before && POLARITY_WORDS[before[1]]) || (after && POLARITY_WORDS[after[1]]) || '';
  }

  // text: what was pasted. opts: { items: [{ id, name, kind: 'W' | 'F' }], mods: [{ id, name }], arcanes: [{ id, name }],
  //   exalted: [{ id, name, frame }] (exalted weapons, by the Warframe they belong to), shards: [{ colour, stat }] }.
  // Returns { ok: true, item: { id, name, kind }, mods: [{ name, ids, rank (or null), polarity ('' or DE's code) }]
  // (each name once, in the order of the text), arcanes: [{ name, ids }], exalted: [{ id, name }] (only the item's
  // own), shards: [{ colour, stat, tauforged }] } or { ok: false, error }.
  function parse(text, opts) {
    const o = opts || {}, raw = String(text == null ? '' : text);
    if (!raw.trim()) return { ok: false, error: 'Paste the text of a build first.' };
    if (raw.length > MAX_TEXT) return { ok: false, error: 'That is too much text. Copy only the part of the page with the build.' };
    const lower = raw.toLowerCase(), used = new Uint8Array(lower.length);
    // (Mods are marked first: "Mesa's Waltz" is a mod, not the Warframe Mesa. Then arcanes, then exalted weapons, so
    // "Valkyr Talons" is not read as the Warframe Valkyr.)
    const modHits = findNames(lower, grouped(o.mods), used);
    const arcHits = findNames(lower, grouped(o.arcanes), used);
    const exHits = findNames(lower, (o.exalted || []).filter(i => i && i.id), used);
    const itemHits = findNames(lower, (o.items || []).filter(i => i && i.id), used);
    if (!itemHits.length) return { ok: false, error: 'No weapon or Warframe is named in that text. Add its name on a line of its own.' };
    const seen = new Set(), mods = [];
    for (const h of modHits) {
      if (seen.has(h.entry.name)) continue;
      seen.add(h.entry.name);
      mods.push({ name: h.entry.name, ids: h.entry.ids.slice(), rank: rankAfter(lower, h.end), polarity: polarityNear(lower, h.at, h.end) });
    }
    if (!mods.length) return { ok: false, error: 'No mod is named in that text.' };
    const it = itemHits[0].entry, item = { id: it.id, name: it.name, kind: it.kind === 'F' ? 'F' : 'W' };
    const arcSeen = new Set(), arcanes = [];
    for (const h of arcHits) if (!arcSeen.has(h.entry.name)) { arcSeen.add(h.entry.name); arcanes.push({ name: h.entry.name, ids: h.entry.ids.slice() }); }
    const base = PantheonCodex.frameBaseOf(item.name);
    const exalted = [];
    if (item.kind === 'F') for (const h of exHits) { const e = h.entry; if (!exalted.some(x => x.id === e.id) && (!e.frame || e.frame === item.name || e.frame === base || PantheonCodex.frameBaseOf(e.frame) === base)) exalted.push({ id: e.id, name: e.name }); }
    // Archon shards: a colour word, then a stat of that colour on its line; "tauforged" just before the colour.
    const shards = [];
    if (item.kind === 'F') {
      const stats = (o.shards || []).filter(s => s && s.colour && s.stat).sort((a, b) => b.stat.length - a.stat.length);
      const colourRe = new RegExp('\\b(' + SHARD_COLOURS.join('|') + ')\\b', 'gi');
      let m;
      while ((m = colourRe.exec(raw)) && shards.length < SHARD_SLOTS) {
        const colour = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), rest = lineAfter(lower, m.index + m[1].length, 60);
        const hit = stats.find(s => s.colour === colour && rest.includes(s.stat.toLowerCase()));
        if (hit) shards.push({ colour, stat: hit.stat, tauforged: /tauforged\s*$/.test(lineBefore(lower, m.index, 14)) });
      }
    }
    return { ok: true, item, mods, arcanes, exalted, shards };
  }

  // The parsed text as a saved build. slotOf(id, item) says where a mod goes on that item (the build's item, or one of
  // its exalted weapons, kind 'X'): 'mod', 'exilus', 'aura', 'stance', or null when it does not fit; rankOf(id) is its
  // top rank (a rank read in the text is kept when it is not above it). more (optional): { arcaneFits(id, item),
  // arcaneRank(id) }. Returns { kind, build, placed: [names], left: [names that did not fit or found no room],
  // arcanes: [names put on], shards: count, exalted: [names of exalted weapons that took mods] }.
  function toBuild(parsed, slotOf, rankOf, id, title, more) {
    const item = parsed.item, x = more || {}, placed = [], left = [];
    const holder = () => ({ mods: [], single: { exilus: null, aura: null, stance: null }, pol: { mods: [], exilus: '', aura: '', stance: '' } });
    const own = holder(), extras = (parsed.exalted || []).map(e => Object.assign(holder(), { item: { id: e.id, name: e.name, kind: 'X' } }));
    const rankFor = (mid, m) => { const top = Math.max(LIM.rank[0], Math.min(LIM.rank[1], Math.floor(Number(rankOf ? rankOf(mid) : 0)) || 0)); return m.rank != null ? Math.max(0, Math.min(top, Math.floor(m.rank))) : top; };
    // Put one mod on a holder: true when it went on.
    const put = (h, where, mid, m) => {
      const slot = { id: mid, rank: rankFor(mid, m) };
      if (where === 'mod' || (where === 'exilus' && h.single.exilus)) { if (h.mods.length >= SLOTS) return false; h.mods.push(slot); h.pol.mods.push(m.polarity || ''); return true; }   // a second Exilus mod sits in an ordinary slot
      if (Object.prototype.hasOwnProperty.call(h.single, where) && !h.single[where]) { h.single[where] = slot; h.pol[where] = m.polarity || ''; return true; }
      return false;
    };
    for (const m of parsed.mods) {
      let done = false;
      for (const target of [{ h: own, it: item }].concat(extras.map(e => ({ h: e, it: e.item })))) {
        for (const mid of m.ids) {
          const where = slotOf ? slotOf(mid, target.it) : null;
          if (!where) continue;
          done = put(target.h, where, mid, m);
          break;
        }
        if (done) break;
      }
      (done ? placed : left).push(m.name);
    }
    const pad = (list, fill) => { const out = list.slice(0, SLOTS); while (out.length < SLOTS) out.push(fill); return out; };
    const anyPol = h => h.pol.mods.some(Boolean) || h.pol.exilus || h.pol.aura || h.pol.stance;
    // Arcanes: one for a weapon, two for a Warframe, those that fit it, in the order of the text.
    const arcs = [];
    for (const a of parsed.arcanes || []) {
      if (arcs.length >= (item.kind === 'F' ? 2 : 1)) break;
      const mid = a.ids.find(i => !x.arcaneFits || x.arcaneFits(i, item));
      if (mid) arcs.push({ id: mid, rank: Math.max(0, Math.min(5, Math.floor(Number(x.arcaneRank ? x.arcaneRank(mid) : 5)) || 0)), name: a.name });
    }
    const arcRef = a => (a ? { id: a.id, rank: a.rank } : null);
    const name = (String(title || '').replace(/[\u0000-\u001f<>]/g, ' ').trim() || item.name + ' (from text)').slice(0, 50);
    let build;
    if (item.kind === 'F') {
      build = { id, name, notes: '', frame: item.id, mods: pad(own.mods, null), aura: own.single.aura, exilus: own.single.exilus };
      if (arcs.length) build.arcanes = [arcRef(arcs[0]), arcRef(arcs[1])];
      if ((parsed.shards || []).length) build.shards = parsed.shards.slice(0, SHARD_SLOTS).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
      if (anyPol(own)) build.polarities = { mods: pad(own.pol.mods, ''), aura: own.pol.aura, exilus: own.pol.exilus };
      const used = extras.filter(e => e.mods.length || e.single.exilus || e.single.stance);
      if (used.length) build.extras = used.map(e => Object.assign({ item: e.item.id, mods: pad(e.mods, null), aura: null, exilus: e.single.exilus, arcane: null, polarities: { mods: pad(e.pol.mods, ''), aura: '', exilus: e.pol.exilus, stance: e.pol.stance } }, e.single.stance ? { stance: e.single.stance } : {}));
    } else {
      build = { id, name, notes: '', weapon: item.id, mods: pad(own.mods, null), valence: { element: '', percent: 0 }, exilus: own.single.exilus, stance: own.single.stance };
      if (arcs.length) build.arcane = arcRef(arcs[0]);
      if (anyPol(own)) build.polarities = { mods: pad(own.pol.mods, ''), exilus: own.pol.exilus, stance: own.pol.stance };
    }
    const exaltedUsed = extras.filter(e => e.mods.length || e.single.exilus || e.single.stance).map(e => e.item.name);
    return { kind: item.kind, build, placed, left, arcanes: arcs.map(a => a.name), shards: item.kind === 'F' ? (build.shards || []).length : 0, exalted: exaltedUsed };
  }

  const api = { MAX_TEXT, POLARITY_WORDS, parse, toBuild };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonImportText = api;
})(typeof window !== 'undefined' ? window : globalThis);
