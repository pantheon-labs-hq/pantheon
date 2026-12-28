// Pantheon engine: the tile library, for the tiles page (Daedalus). Asked: "I want you to start learning what each tile
// looks like, where it connects to other tiles, etc."
// Pure functions, no file or network access: a tile's title, how sure its name is, the places the page offers, a
// place's tiles in the order the page lists them, and a tile's lines as curves for its big view. The helper (/api/tiles) sends the library that each mission's whole
// map makes sharper (helper/PantheonTileLib.cs); this file only reads it.
'use strict';

(function (global) {
  // A room's name in words: "TauFornax/ConJunctionStomach" -> "Junction: Stomach" (PantheonLabels.room). '' for one it has no
  // words for: that tile counts as unnamed, its code is never shown (2026-12-26, the owner: "proper english, not weird code
  // labels").
  function nameTitle(name) { return name ? PantheonLabels.room(name) : ''; }
  // The rooms it could be, as words; those without are left out.
  function maybeTitles(tile) { return [...new Set((tile && Array.isArray(tile.maybe) ? tile.maybe : []).map(nameTitle).filter(Boolean))]; }

  // The places a tile was seen in, as the star chart names them ("Void", "Lua"); [''] when none is known. (The owner,
  // 2026-12-25: tile sets go "by planet, not faction"; the game's own folder "Orokin" holds the Void's rooms and Lua's.)
  function placesOf(tile) { const p = tile && Array.isArray(tile.places) ? tile.places.filter(Boolean) : []; return p.length ? p : ['']; }
  function placeTitle(place) { return place || 'Place not known yet'; }

  // How sure the name is: 'named' (one name fits), 'maybe' (two or more could be it), 'unnamed'.
  function sureness(tile) {
    if (tile && nameTitle(tile.name)) return 'named';
    return maybeTitles(tile).length ? 'maybe' : 'unnamed';
  }

  // (2026-12-27) A tile from the common set, not from the player's own missions, and who it is from in words.
  function isCommon(tile) { return !!tile && Number.isInteger(tile.common); }
  function commonFrom(tile) {
    if (tile.common < 2) return tile.reviewed ? 'checked by hand' : 'from another player';
    return 'from ' + tile.common + ' players' + (tile.reviewed ? ', checked by hand' : '');
  }

  // The places the page offers, by name, the unknown one last: { place, title, tiles, named, full, common }. A tile seen in two
  // places counts in both.
  function places(tiles) {
    const all = new Map();
    for (const t of (Array.isArray(tiles) ? tiles : [])) for (const key of placesOf(t)) {
      if (!all.has(key)) all.set(key, { place: key, title: placeTitle(key), tiles: 0, named: 0, full: 0, common: 0 });
      const s = all.get(key); s.tiles++; if (nameTitle(t.name)) s.named++; if (t.full) s.full++; if (isCommon(t)) s.common++;
    }
    return [...all.values()].sort((a, b) => !a.place - !b.place || a.title.localeCompare(b.title));
  }

  // A place's tiles as the page lists them: named first (by title), then the biggest. Each with its title ("Tile 3" while
  // it has no name) and sureness.
  function placeTiles(tiles, place) {
    const size = t => (t.w || 0) * (t.h || 0);
    let n = 0;
    return (Array.isArray(tiles) ? tiles : []).filter(t => placesOf(t).includes(place))
      .map(t => Object.assign({}, t, { sure: sureness(t) }))
      .map(t => Object.assign(t, { title: nameTitle(t.name) }))
      .sort((a, b) => !a.title - !b.title || (a.title ? a.title.localeCompare(b.title) : size(b) - size(a) || String(a.ref).localeCompare(String(b.ref))))
      .map(t => { if (!t.title) t.title = 'Tile ' + ++n; return t; });
  }

  // A door ([x, y, direction in degrees, length], in the drawing's cells) as its line's two ends, or null.
  function doorLine(door) {
    if (!Array.isArray(door) || door.length < 4 || !door.every(Number.isFinite)) return null;
    const a = door[2] * Math.PI / 180, dx = Math.cos(a) * door[3] / 2, dy = Math.sin(a) * door[3] / 2, r = v => Math.round(v * 10) / 10;
    return { x1: r(door[0] - dx), y1: r(door[1] - dy), x2: r(door[0] + dx), y2: r(door[1] + dy) };
  }

  // (2026-12-25, the owner: "click on the tiles in Daedalus to get a panel viewer that shows a higher resolution of each")
  // A drawing's cells (values, w to a row) evened out with their neighbours, so its steps don't show in the curves.
  function evened(values, w, h) {
    const out = new Float32Array(w * h), at = (x, y) => values[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      out[y * w + x] = (4 * at(x, y) + 2 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) / 16;
    }
    return out;
  }

  // The edges of what is at or above level, as closed rings of points in the drawing's cells (marching squares: each edge
  // lies between two cells where the values say, not on the cells' sides, so it stays smooth however large it is shown).
  function rings(values, w, h, level) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : values[y * w + x]);
    const row = w + 2, id = (x, y, down) => 2 * ((y + 1) * row + x + 1) + down;   // the side from (x, y) to its right or lower neighbour
    const next = new Map(), points = new Map();
    for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
      const v = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)], on = v.map(a => a >= level);
      if (on[0] === on[1] && on[1] === on[2] && on[2] === on[3]) continue;
      const crossed = [];   // clockwise: the sides where the square's rim goes in or out
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4; if (on[i] === on[j]) continue;
        const part = (level - v[i]) / (v[j] - v[i]);
        const key = [id(x, y, 0), id(x + 1, y, 1), id(x, y + 1, 0), id(x, y, 1)][i];
        points.set(key, [[x + part, y], [x + 1, y + part], [x + 1 - part, y + 1], [x, y + 1 - part]][i].map(a => a + 0.5));
        crossed.push({ key, into: on[j] });
      }
      // Two opposite corners in: they hang together when the middle is in too.
      const joined = crossed.length === 4 && v[0] + v[1] + v[2] + v[3] >= 4 * level;
      crossed.forEach((c, i) => { if (c.into) next.set(c.key, crossed[(i + (joined ? crossed.length - 1 : 1)) % crossed.length].key); });
    }
    const out = [];
    while (next.size) {
      const ring = []; let key = next.keys().next().value;
      while (next.has(key)) { ring.push(points.get(key)); const to = next.get(key); next.delete(key); key = to; }
      out.push(ring);
    }
    return out;
  }

  // Rings as an SVG path: curves from the middle of one side to the next, each bent towards the point between them. Rings of
  // fewer points than least are specks and are left out.
  function curves(all, least) {
    const n = v => Math.round(v * 100) / 100;
    return all.filter(r => r.length >= (least || 3)).map(r => {
      const mid = i => { const a = r[i % r.length], b = r[(i + 1) % r.length]; return n((a[0] + b[0]) / 2) + ' ' + n((a[1] + b[1]) / 2); };
      return 'M' + mid(r.length - 1) + r.map((p, i) => 'Q' + n(p[0]) + ' ' + n(p[1]) + ' ' + mid(i)).join('') + 'Z';
    }).join('');
  }

  // A tile's drawing for the big view, from its picture's opacity (0 outside the tile, faint on its ground, strong on its
  // lines): { ground, weak, strong } as SVG paths. weak: also the lines that few missions have shown yet.
  function bigDrawing(opacity, w, h) {
    const even = evened(opacity, w, h), inside = Uint8Array.from(opacity, v => (v ? 1 : 0));
    return { ground: curves(rings(evened(inside, w, h), w, h, 0.5), 12), weak: curves(rings(even, w, h, 64), 12), strong: curves(rings(even, w, h, 112), 12) };
  }

  // The whole of a drawing for the big view: the box round what is not empty, with room for the doors on its rim.
  function drawnBox(opacity, w, h) {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (opacity[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    if (x1 <= x0) { x0 = y0 = 0; x1 = w; y1 = h; }
    const edge = Math.max(4, Math.max(x1 - x0, y1 - y0) * 0.04);
    return { x: x0 - edge, y: y0 - edge, w: x1 - x0 + 2 * edge, h: y1 - y0 + 2 * edge };
  }

  // The part of a drawing the big view shows ({ x, y, w, h }), after zooming by times about a point (0 to 1 across and down
  // the view): never wider than the whole, never closer than a sixteenth, and never off the drawing.
  function zoomed(view, whole, times, px, py) {
    const w = Math.min(whole.w, Math.max(whole.w / 16, view.w / times)), h = whole.h * w / whole.w;
    return kept({ x: view.x + (view.w - w) * px, y: view.y + (view.h - h) * py, w, h }, whole);
  }
  function kept(view, whole) {
    const hold = (v, low, high) => Math.min(high, Math.max(low, v));
    return { x: hold(view.x, whole.x, whole.x + whole.w - view.w), y: hold(view.y, whole.y, whole.y + whole.h - view.h), w: view.w, h: view.h };
  }

  global.PantheonTiles = { nameTitle, maybeTitles, placeTitle, placesOf, sureness, isCommon, commonFrom, places, placeTiles, doorLine, rings, curves, bigDrawing, drawnBox, zoomed, kept };
})(typeof window !== 'undefined' ? window : globalThis);
