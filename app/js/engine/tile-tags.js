// Pantheon engine: what happens in a map tile, in words, for Daedalus (tile-tags.js). The owner, 2026-12-28: "Tiles should
// have certain tag attributes. Some tiles are for extraction, during some mission types it's where the defense objective
// spawns, others it's where an excavator spawns, some tiles are boss arenas, others sabotage objectives". "All of it needs to
// be editable in the app."
// A tag: { kind, mission, label, by, n, of, spots }. kind: an id of app/data/tile-tags.json; mission: the game's code, '' for any;
// label: a letter or number, as of a Spy vault; by: '' learned, 'yes' or 'no' a person's word; seen in n of the of missions
// of that type in this tile. Learned by helper/PantheonTileTags.cs.
// (2026-12-28, the owner: "Pantheon needs to learn where exactly in a tile where certain things are to be found") spots: the exact
// places, as the helper sends them [[x, y, missions, 1 when the game's log gave the thing's own place, 1 right 2 wrong 0
// learned]], or from the common tiles [[x, y, players]] (0 players: the maintainer's word), at: the first of those. x, y: map pixels
// from the middle of the tile's drawing.
// Four kinds are shapes (kinds: shape): big room, small connector, hallway, little room. Every tile has one, told by its
// drawing (the tile's `shape`, helper/PantheonTileLib.cs) until a person chooses another.
// Pure functions, no page or network access.
'use strict';

(function (global) {
  const ALWAYS = 0.8, ENOUGH = 3;   // "always here": in at least so many missions, and in this share of all in the tile

  function missionName(code) { return code ? global.PantheonKairos.missionType(code) : 'any mission'; }
  function kindOf(kinds, id) { return (kinds || []).find(k => k.id === id) || null; }
  // A kind this version has no words for (from a newer one) reads as its id.
  function kindName(kinds, id) { const k = kindOf(kinds, id), s = String(id || '').replace(/-/g, ' '); return k ? k.name : s.charAt(0).toUpperCase() + s.slice(1); }
  function title(kinds, tag) { return kindName(kinds, tag.kind) + (tag.label ? ' ' + tag.label : ''); }

  function isShape(kinds, id) { const k = kindOf(kinds, id); return !!(k && k.shape); }
  // A tile's general kind: { kind, name, by }, by 'yes' when a person chose it; null when it is not known.
  function shapeOf(kinds, tile, tags) {
    const by = who => (tags || []).find(t => t.by === who && isShape(kinds, t.kind)), said = by('yes') || by('maker'), kind = said ? said.kind : tile && tile.shape;
    return kind && isShape(kinds, kind) ? { kind, name: kindName(kinds, kind), by: said ? said.by : '' } : null;
  }

  // How sure a tag is, in words.
  function sure(tag) {
    if (tag.by === 'yes') return 'confirmed';
    if (tag.by === 'no') return 'wrong';
    if (tag.by === 'maker') return 'confirmed by Pantheon\u2019s maker';
    if (tag.by === 'others') return 'from the maps of ' + global.PantheonFormat.plural(tag.votes, 'player') + (tag.often ? ', in about ' + tag.often + '% of their missions there' : '');
    if (tag.n < 2) return 'seen once';
    if (tag.n >= ENOUGH && tag.n >= ALWAYS * tag.of) return 'always here';
    return 'possible spot, ' + tag.n + ' of ' + tag.of + ' missions';
  }
  // As a line of the page: "Spy vault A (Spy): always here".
  function line(kinds, tag) {
    const n = spots(tag).filter(s => s.by !== 'no').length;
    return title(kinds, tag) + (tag.mission ? ' (' + missionName(tag.mission) + ')' : '') + ': ' + sure(tag) + (n ? ', ' + global.PantheonFormat.plural(n, 'spot') : '');
  }

  // A tag's places: [{ x, y, n, own, by }], by '' learned, 'yes' or 'no' a person's word, 'maker' or 'others' from the common
  // tiles (n: the players). The surest first, as they come.
  function spots(tag) {
    const whole = v => Number.isFinite(v), from = tag && (tag.by === 'maker' || tag.by === 'others');
    const list = Array.isArray(tag && tag.spots) ? tag.spots : tag && Array.isArray(tag.at) ? [from ? [tag.at[0], tag.at[1], tag.votes || 0] : [tag.at[0], tag.at[1], 0, 0, 1]] : [];
    return list.filter(s => Array.isArray(s) && whole(s[0]) && whole(s[1])).map(s => s.length < 5 || s[5] ? { x: s[0], y: s[1], n: s[2] || 0, own: false, by: s[2] > 0 ? 'others' : 'maker' } : { x: s[0], y: s[1], n: s[2] || 0, own: s[3] === 1, by: ['', 'yes', 'no'][s[4]] || '' });
  }
  function spotSure(s) {
    if (s.by === 'yes') return 'you put or confirmed it here';
    if (s.by === 'no') return 'you said it is not here';
    if (s.by === 'maker') return 'confirmed by Pantheon\u2019s maker';
    if (s.by === 'others') return 'from the maps of ' + global.PantheonFormat.plural(s.n, 'player');
    return (s.n < 2 ? 'seen here once' : 'seen here in ' + global.PantheonFormat.plural(s.n, 'mission')) + (s.own ? '' : ', where you stood');
  }
  // One seen once is a guess: drawn hollow.
  function spotWeak(s) { return !s.by && s.n < 2; }
  // The tag's own word is wrong: none of its places is shown.
  function spotsShown(tag) { return tag.by === 'no' ? [] : spots(tag).filter(s => s.by !== 'no'); }
  // Two tags are the same by these.
  function same(a, b) { return !!a && !!b && a.kind === b.kind && a.mission === b.mission && a.label === b.label; }
  // The common tiles' places beside a tag's own, but for those a person called wrong and those the tag has: one drawing laid on another is some pixels off.
  const APART = 12;
  function spotsJoined(own, common) {
    const mine = spots(own), more = spots(common).filter(c => !mine.some(m => Math.hypot(m.x - c.x, m.y - c.y) <= APART));
    const all = (Array.isArray(own.spots) ? own.spots : mine.map(s => [s.x, s.y, s.n, 0, 1])).concat(more.map(c => [c.x, c.y, c.n, 0, 0, 1])); return all.length ? all : undefined;
  }

  // A tile's own tags with those the common tiles have for it ([{ kind, mission?, label?, votes, often?, at? }], votes 0: the
  // maintainer's word): by 'maker' or 'others'. The player's own word stands; what their missions taught too, unless the maintainer confirmed it.
  function joined(own, common) {
    const out = (own || []).slice();
    for (const c of Array.isArray(common) ? common : []) {
      if (!c || typeof c.kind !== 'string') continue;
      const t = { kind: c.kind, mission: c.mission || '', label: c.label || '', by: c.votes > 0 ? 'others' : 'maker', votes: c.votes || 0, often: c.often || 0, n: 0, of: 0, at: c.at || null, spots: Array.isArray(c.spots) ? c.spots.map(s => Array.isArray(s) ? s.slice(0, 3) : null) : undefined };
      const i = out.findIndex(o => same(o, t));
      if (i < 0) out.push(t); else if (out[i].by !== 'no') out[i] = Object.assign({}, out[i], { by: out[i].by || (t.by === 'maker' ? 'maker' : ''), spots: spotsJoined(out[i], t) });
    }
    return out;
  }

  // A tile's tags in the order they are listed: a person's first, then the most seen; the ones called wrong last.
  function ordered(tags) {
    const rank = t => (t.by === 'yes' || t.by === 'maker' ? 0 : t.by === 'no' ? 2 : 1), word = t => [t.kind, t.mission, t.label].join(' ');
    return (Array.isArray(tags) ? tags : []).slice().sort((a, b) => rank(a) - rank(b) || b.n - a.n || (word(a) < word(b) ? -1 : 1));
  }
  // What the page lists as tags: not the shapes, and for show not what was called wrong.
  function listed(kinds, tags) { return ordered(tags).filter(t => !isShape(kinds, t.kind)); }
  function shown(kinds, tags) { return listed(kinds, tags).filter(t => t.by !== 'no'); }
  // The names on a tile's small card, each once.
  function names(kinds, tags) { return [...new Set(shown(kinds, tags).map(t => title(kinds, t)))]; }

  // The tiles with a tag nobody has judged, the most seen first; past: those gone past.
  function waiting(all, past) {
    const most = ref => Math.max(0, ...all[ref].filter(t => !t.by).map(t => t.n));
    return Object.keys(all || {}).filter(ref => most(ref) > 0 && !(past && past.has(ref))).sort((a, b) => most(b) - most(a) || (a < b ? -1 : 1));
  }

  // The missions a kind is offered for: its own, else every type Pantheon has a name for; "any" where it belongs to all.
  function missionsFor(kinds, id, all) {
    const k = kindOf(kinds, id), own = k && k.missions.length ? k.missions : null;
    const list = (own || all || []).map(code => ({ code, name: missionName(code) })).sort((a, b) => a.name.localeCompare(b.name));
    return own ? list : [{ code: '', name: 'Any mission' }, ...list];
  }
  // A label as it is kept: up to 8 letters or digits; null when it is not one.
  function label(text) { const s = String(text || '').trim(); return /^[A-Za-z0-9]{0,8}$/.test(s) ? s.toUpperCase() : null; }

  global.PantheonTileTags = { missionName, kindName, title, isShape, shapeOf, sure, line, joined, ordered, listed, shown, names, waiting, missionsFor, label, spots, spotSure, spotWeak, spotsShown, same };
})(typeof window !== 'undefined' ? window : globalThis);
