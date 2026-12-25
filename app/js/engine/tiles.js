// Pantheon engine: the tile atlas (plan 56b). Asked: "I want you to start learning what each tile looks like, where it
// connects to other tiles, etc." and, for showing them, "both ways": a tiles page per tileset, and a tile's name on
// hover over the last mission's map.
// Pure functions, no file or network access: a tile's outline as an SVG path fitted to a box, a tileset's tiles in the
// order the page lists them, the words for a tile's role and how sure its name is, its neighbours, and which room of a
// level lies under a point of that level's map (for the names on hover). The helper (Pantheon.Tiles.psm1, /api/tiles
// and /api/tiles/level) learns the atlas; this file only reads what it sends.
'use strict';

(function (global) {
  const ROLES = { cap: 'Cap room', straight: 'Connector', junction: 'Junction', '': 'Room' };

  // A tile's name without its tileset ("TauFornax/ConJunctionStomach" -> "ConJunctionStomach"), with spaces between
  // its words ("Con Junction Stomach"); a tile with no name keeps its label ("Room 3").
  function tileTitle(tile) {
    if (!tile) return '';
    if (!tile.name) return String(tile.label || '');
    const bare = String(tile.name).split('/').pop();
    return bare.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  }

  function roleLabel(role) { return ROLES[role || ''] || ROLES['']; }

  // A tileset's name for the page; a level not yet paired with the log's level has none.
  function tilesetTitle(name) { return name ? String(name) : 'Tileset not known yet'; }

  // How sure the name is: 'named' (one tile fits), 'maybe' (two or more could be it), 'unnamed' (no list to learn from).
  function sureness(tile) {
    if (!tile) return 'unnamed';
    if (tile.name) return 'named';
    return (tile.maybe && tile.maybe.length) ? 'maybe' : 'unnamed';
  }

  // An outline ([[x, y], ...], any scale) as an SVG path's d, fitted inside a size x size box with pad around it and
  // its shape kept (the longer side fills the box). Fewer than three points give ''.
  function outlinePath(outline, size, pad) {
    const pts = Array.isArray(outline) ? outline.filter(p => Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1])) : [];
    if (pts.length < 3) return '';
    const s = size > 0 ? size : 100, m = pad >= 0 ? pad : 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    const span = Math.max(x1 - x0, y1 - y0) || 1, k = (s - 2 * m) / span;
    const ox = m + ((s - 2 * m) - (x1 - x0) * k) / 2, oy = m + ((s - 2 * m) - (y1 - y0) * k) / 2;
    const r = v => Math.round(v * 10) / 10;
    return pts.map((p, i) => (i ? 'L' : 'M') + r(ox + (p[0] - x0) * k) + ' ' + r(oy + (p[1] - y0) * k)).join(' ') + ' Z';
  }

  // A tileset's tiles as the page lists them: named first (by title), then maybe, then unnamed (by how often seen,
  // then label); each with its title, role words and sureness.
  function tilesetTiles(tiles) {
    const rank = { named: 0, maybe: 1, unnamed: 2 };
    return (Array.isArray(tiles) ? tiles : []).map(t => Object.assign({}, t, { title: tileTitle(t), roleText: roleLabel(t.role), sure: sureness(t) }))
      .sort((a, b) => rank[a.sure] - rank[b.sure] || (a.sure === 'named' ? a.title.localeCompare(b.title) : (b.seen || 0) - (a.seen || 0) || String(a.label).localeCompare(String(b.label))));
  }

  // The tilesets the page offers: those with tiles, most levels first, then by name.
  function tilesets(summary) {
    const sets = summary && Array.isArray(summary.tilesets) ? summary.tilesets : [];
    return sets.filter(s => s && Array.isArray(s.tiles) && s.tiles.length)
      .map(s => ({ tileset: String(s.tileset), levels: s.levels || 0, tiles: s.tiles.length, named: s.tiles.filter(t => t.name).length }))
      .sort((a, b) => b.levels - a.levels || a.tileset.localeCompare(b.tileset));
  }

  // A tile's neighbours (the tiles it was seen joined to), most often first, as { id, title, times }.
  function neighbours(tile, tiles) {
    if (!tile || !Array.isArray(tile.links)) return [];
    const byId = new Map((Array.isArray(tiles) ? tiles : []).map(t => [t.id, t]));
    return tile.links.filter(l => byId.has(l.id)).map(l => ({ id: l.id, title: tileTitle(byId.get(l.id)), times: l.times || 0 }))
      .sort((a, b) => b.times - a.times || a.title.localeCompare(b.title));
  }

  // Whether a point lies inside an outline (even-odd rule).
  function inside(outline, x, y) {
    let c = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i], b = outline[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / ((b[1] - a[1]) || 1e-9) + a[0]) c = !c;
    }
    return c;
  }

  // The room of a level (/api/tiles/level's answer) under a point of its map (map pixels), or null: the smallest
  // outline holding the point, so a room drawn inside a bigger one wins.
  function roomAt(level, x, y) {
    if (!level || !Array.isArray(level.rooms) || !isFinite(x) || !isFinite(y)) return null;
    let best = null, bestArea = Infinity;
    for (const r of level.rooms) {
      const o = Array.isArray(r.outline) ? r.outline : [];
      if (o.length < 3 || !inside(o, x, y)) continue;
      let a = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += (o[j][0] + o[i][0]) * (o[j][1] - o[i][1]);
      a = Math.abs(a / 2);
      if (a < bestArea) { bestArea = a; best = r; }
    }
    return best;
  }

  // The words shown on hover for a room: its tile's title and, when the name is not sure, "(not named yet)".
  function hoverText(room) {
    if (!room) return '';
    if (room.name) return tileTitle({ name: room.name });
    return (room.label || 'Room') + ' (not named yet)';
  }

  global.PantheonTiles = { ROLES, tileTitle, roleLabel, tilesetTitle, sureness, outlinePath, tilesetTiles, tilesets, neighbours, inside, roomAt, hoverText };
})(typeof window !== 'undefined' ? window : globalThis);
