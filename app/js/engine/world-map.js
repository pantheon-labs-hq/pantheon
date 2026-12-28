// The four maps of Warframe that never change (2026-12-28, the owner: "cetus' plains of eidolon map is a static freeroam
// map. find the map and make sure pantheon knows it", and the same for the Cambion Drift, the Orb Vallis and Duviri; "those
// maps also have associated activities already marked on where stuff happens"). A mission there is shown on the whole map
// instead of the scraps the trail reader saw. The shapes and places are app/data/world-maps.json: here they are drawn in
// Pantheon's own style, the places as icons with their names, and the places of the game's log become the mission's
// path in the form of engine/trail-map.js, which draws and plays it.
// Pure: no file or network access; draws only on the 2D context it is given. Needs trail-map.js.
// This file runs in chakra.dll too: no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
(function (global) {
  'use strict';

  const SIDE = 1600;   // the drawn map's width and height, px
  // The colours keep to what engine/replay-card.js reads from a map's picture: r + g + b over 330 a line, over 100 ground.
  const SEA = 'rgb(24,20,18)', WATER = 'rgb(20,32,46)', STREAM = 'rgb(38,66,92)', COAST = 'rgb(150,145,135)', ROAD = 'rgb(125,118,105)';
  const FILLS = [['land', 'rgb(62,58,50)'], ['grove', 'rgb(52,68,48)'], ['rock', 'rgb(88,84,78)'], ['water', WATER], ['base', 'rgb(104,86,76)']];
  // The kinds of place: name (one, several), colour, icon (as trail-map.js draws them) and whether shown at first. What
  // is only gathered or collected starts hidden: there are hundreds.
  const DIAMOND = [[0, 0, -.6, .5, 0, 0, .6, -.5, 0]], HOUSE = [[0, -.55, .5, -.55, -.1, 0, -.6, .55, -.1, .55, .5]], FISH = [[0, -.6, 0, -.1, -.35, .3, 0, .6, -.3, .6, .3, .3, 0, -.1, .35]];
  const KINDS = [
    ['bounty', 'Bounty giver', 'Bounty givers', 'rgb(255,214,90)', [[0, -.6, 0, .15], [0, .5, 0, .52]], true],
    ['base', 'Enemy base', 'Enemy bases', 'rgb(235,110,95)', HOUSE, true],
    ['boss', 'Boss', 'Bosses', 'rgb(240,80,130)', [[0, -.6, -.4, -.25, .1, 0, -.5, .25, .1, .6, -.4, .45, .5, -.45, .5]], true],
    ['vault', 'Isolation Vault', 'Isolation Vaults', 'rgb(230,150,70)', [.55, [0, -.35, 0, .35], [-.35, 0, .35, 0]], true],
    ['obelisk', 'Obelisk', 'Obelisks', 'rgb(200,170,255)', [[0, 0, -.65, .28, .55, -.28, .55]], true],
    ['portal', 'Undercroft portal', 'Undercroft portals', 'rgb(170,130,255)', [.55, .25], true],
    ['shop', 'Trader', 'Traders', 'rgb(255,190,140)', [[0, -.5, -.2, .5, -.2, .4, .5, -.4, .5], [-.25, -.2, 0, -.6, .25, -.2]], true],
    ['race', 'Race', 'Races', 'rgb(120,220,120)', [[-.4, .6, -.4, -.55], [0, -.4, -.55, .5, -.25, -.4, .05]], true],
    ['shrine', 'Eidolon shrine', 'Eidolon shrines', 'rgb(110,230,220)', DIAMOND, true],
    ['cave', 'Cave', 'Caves', 'rgb(190,165,140)', [[0, -.6, .5, -.5, -.1, 0, -.55, .5, -.1, .6, .5, .25, .5, 0, 0, -.25, .5]], true],
    ['fishing', 'Fishing spot', 'Fishing spots', 'rgb(95,175,240)', FISH, true],
    ['herding', 'Herding', 'Herding', 'rgb(215,225,150)', [[0, -.5, -.2, .35, -.2, .35, .2, -.5, .2], [-.4, .2, -.4, .55], [.25, .2, .25, .55]], true],
    ['stage', 'Shawzin stage', 'Shawzin stages', 'rgb(250,150,210)', [[.3, .3, .3, -.55, -.3, -.4, -.3, .45], [0, -.55, .3, -.3, .3, -.3, .6, -.55, .6]], true],
    ['komi', 'Komi board', 'Komi boards', 'rgb(225,225,235)', [[-.5, -.2, .5, -.2], [-.5, .2, .5, .2], [-.2, -.5, -.2, .5], [.2, -.5, .2, .5]], true],
    ['blinkpad', 'Blink pad', 'Blink pads', 'rgb(130,215,255)', [[-.35, 0, 0, -.5, .35, 0], [-.35, .45, 0, -.05, .35, .45]], false],
    ['lure', 'Eidolon lure', 'Eidolon lures', 'rgb(110,200,190)', [.35], false],
    ['person', 'Resident', 'Residents', 'rgb(240,205,170)', [[0, -.2, -.6, .2, -.6, .2, -.2, -.2, -.2], [0, -.45, .55, -.3, 0, .3, 0, .45, .55]], false],
    ['resource', 'Resource', 'Resources', 'rgb(150,205,110)', DIAMOND, false],
    ['fragment', 'Fragment', 'Fragments', 'rgb(205,185,120)', [[-.35, -.5, .35, -.5, .35, .5, -.35, .5, -.35, -.5], [-.1, -.15, .1, -.15]], false],
    ['owl', 'Paragrimm', 'Paragrimms', 'rgb(175,185,215)', [[-.25, -.1, -.25, -.12], [.25, -.1, .25, -.12], [0, 0, 0, .15, .3, -.15, .3]], false],
  ].map(k => ({ key: k[0], name: k[1], names: k[2], colour: k[3], icon: k[4], on: k[5] }));

  // The map a kept mission belongs on, or null: the one its row names (place), else by the mission's own name, for those
  // kept before rows had it.
  function mapOf(data, row) {
    if (!data || !Array.isArray(data.maps) || !row) return null;
    if (row.place) return data.maps.find(m => m.id === row.place) || null;
    const name = typeof row.name === 'string' ? row.name : '';
    return data.maps.find(m => new RegExp(m.nodes).test(name)) || null;
  }

  function trace(ctx, q, k, close) {
    ctx.moveTo(q[0] * k, q[1] * k);
    for (let i = 2; i + 1 < q.length; i += 2) ctx.lineTo(q[i] * k, q[i + 1] * k);
    if (close) ctx.closePath();
  }
  // Draws the map alone on ctx, side px wide and high; labels: with the places' names.
  function draw(ctx, data, map, side, labels) {
    const k = side / data.size, px = side / SIDE;
    ctx.save();
    ctx.fillStyle = SEA; ctx.fillRect(0, 0, side, side); ctx.lineJoin = ctx.lineCap = 'round';
    for (const f of FILLS) {
      const all = (map.shapes || {})[f[0]]; if (!all || !all.length) continue;
      ctx.beginPath(); for (const q of all) trace(ctx, q, k, true);
      ctx.fillStyle = f[1]; ctx.fill('evenodd');
      if (f[0] === 'land') { ctx.strokeStyle = COAST; ctx.lineWidth = 2.5 * px; ctx.stroke(); }
    }
    for (const l of [['water', STREAM, 6], ['road', ROAD, 2.5]]) {
      ctx.strokeStyle = l[1]; ctx.lineWidth = l[2] * px;
      for (const q of (map.lines || {})[l[0]] || []) { ctx.beginPath(); trace(ctx, q, k, false); ctx.stroke(); }
    }
    if (labels) {
      ctx.font = '600 ' + Math.round(19 * px) + 'px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(18,20,24,0.85)'; ctx.lineWidth = 4 * px; ctx.fillStyle = 'rgb(225,220,205)';
      for (const l of map.labels || []) {
        const half = ctx.measureText(l[0]).width / 2 + 4 * px, x = Math.min(side - half, Math.max(half, l[1] * k));
        ctx.strokeText(l[0], x, l[2] * k); ctx.fillText(l[0], x, l[2] * k);
      }
    }
    ctx.restore();
  }

  // The kinds of place this map has, in the order above: [{ kind, count }].
  function kindsOf(map) {
    const out = [];
    for (const kind of KINDS) { let count = 0; for (const m of map.marks || []) if (m.kind === kind.key) count += m.spots.length; if (count) out.push({ kind, count }); }
    return out;
  }
  // Draws the places of the kinds shown(key) says; answers what was drawn, for the words on hover: [{ x, y, w, h, words }].
  function drawMarks(ctx, data, map, side, shown) {
    const T = global.PantheonTrailMap, k = side / data.size, r = 9 * side / SIDE, hits = [];
    // The kinds at the top of the list are drawn last, over the many small ones.
    for (const kind of KINDS.slice().reverse()) {
      if (!shown(kind.key)) continue;
      for (const m of map.marks || []) if (m.kind === kind.key) for (const s of m.spots) {
        const x = s[0] * k, y = s[1] * k; T.drawIcon(ctx, kind, x, y, r);
        hits.push({ x: x - r - 2, y: y - r - 2, w: 2 * r + 4, h: 2 * r + 4, words: kind.name + (s[2] && s[2] !== kind.name ? ': ' + s[2] : '') });
      }
    }
    return hits.reverse();
  }

  // The mission's path on this map, in the form of trail-map.js's parse. The log writes the player's own place now and then
  // (kind 1, exact). In between it writes where small groups of enemies and animals woke, which the game does round the
  // squad (kind 0): the middle of those in the same BIN is about where the player was, some 20 to 150 m off [S, one Cetus and
  // one Orb Vallis log, 2026-12-28]. Points in between are put along the line, so the path is an estimate there and
  // drawn in short strokes; after BREAK without a place it is a dashed join. Kept as text: "ms from the start, x, z, kind;".
  const BIN = 20000, BREAK = 90000, STEP = 2500, FASTEST = 120;   // ms, ms, ms, metres a second (what an estimate may ask of the player)
  function placesOf(row) {
    const from = Number(row && row.startedAt), out = [];
    for (const t of (row && typeof row.places === 'string' ? row.places : '').slice(0, 40000).split(';')) {
      const v = t.trim().split(' ').map(Number); if (v.length !== 4 || !v.every(isFinite) || v[0] < 0) continue;
      out.push({ at: from + v[0], x: v[1], z: v[2], sure: v[3] === 1 });
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const middle = v => { const s = v.slice().sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
  function stops(row) {
    const all = placesOf(row), sure = all.filter(p => p.sure), out = sure.slice(); let bin = [];
    const done = () => {
      if (bin.length) { const at = middle(bin.map(p => p.at)); if (!sure.some(p => Math.abs(p.at - at) < BIN)) out.push({ at, x: middle(bin.map(p => p.x)), z: middle(bin.map(p => p.z)), sure: false }); }
      bin = [];
    };
    for (const p of all) { if (p.sure) continue; if (bin.length && p.at - bin[0].at > BIN) done(); bin.push(p); }
    done(); out.sort((a, b) => a.at - b.at);
    const kept = [];
    for (const p of out) {
      const was = kept[kept.length - 1], s = was ? (p.at - was.at) / 1000 : 0;
      if (was && s <= 0) continue;
      if (was && !p.sure && Math.hypot(p.x - was.x, p.z - was.z) / s > FASTEST) continue;
      kept.push(p);
    }
    return kept;
  }
  function pathOf(data, map, row, side) {
    const k = side / data.size, s = map.scale, dot = Math.max(5, 8 * side / SIDE), line = Math.max(3, 4.5 * side / SIDE);
    const panel = { x: 0, y: 0, w: side, h: side, pieces: [], joins: [], start: null, end: null }, path = { w: side, h: side, line, dot, clock: 0, panels: [panel], world: map.id };
    if (!s) return path;
    panel.at = [s.k * k, 0, s.x * k, 0, -s.k * k, s.y * k];
    const pts = stops(row).map(p => ({ at: p.at, sure: p.sure, x: (s.x + s.k * p.x) * k, y: (s.y - s.k * p.z) * k })).filter(p => p.x >= 0 && p.y >= 0 && p.x <= side && p.y <= side);
    if (pts.length < 2) return path;
    const times = [], checked = []; let q = null, t, c;
    const end = () => { if (q && q.length >= 4) { panel.pieces.push(q); times.push(t); checked.push(c); } };
    pts.forEach((p, i) => {
      const was = pts[i - 1];
      if (was && p.at - was.at <= BREAK) for (let ms = was.at + STEP; ms < p.at; ms += STEP) { const f = (ms - was.at) / (p.at - was.at); q.push(was.x + (p.x - was.x) * f, was.y + (p.y - was.y) * f); t.push(ms); c.push(false); }
      else { end(); if (was) panel.joins.push([was.x, was.y, p.x, p.y]); q = []; t = []; c = []; }
      q.push(p.x, p.y); t.push(p.at); c.push(p.sure);
    });
    end();
    if (!panel.pieces.length) { panel.joins = []; return path; }
    panel.times = times; panel.left = times.map(v => v.slice()); panel.checked = checked;
    panel.start = [pts[0].x, pts[0].y]; panel.end = [pts[pts.length - 1].x, pts[pts.length - 1].y];
    return path;
  }

  const api = { SIDE, KINDS, mapOf, draw, kindsOf, drawMarks, placesOf, stops, pathOf };
  global.PantheonWorldMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
