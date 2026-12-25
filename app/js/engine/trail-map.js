// The last mission's map, big (plan 55; 2026-12-21, the owner: "I want a map printout available of the last mission
// with a toggle for traversal trail"). The helper keeps, for each of the newest missions, the map alone as a picture
// and the path as points in that picture's pixels (PantheonTrail.cs TrailMission.MapLayer). This reads the path and
// draws it on a canvas, so the page shows each level's panel with or without the trail, and saves either as a PNG.
// Pure: no file or network access; draw() only calls the 2D context it is given.
// This file runs in chakra.dll too: no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
(function (global) {
  'use strict';

  const LINE = 'rgb(240,244,248)', START = 'rgb(70,210,110)', END = 'rgb(235,70,70)';
  const MAX_SIDE = 4096, MAX_POINTS = 200000;
  const num = v => (typeof v === 'number' && isFinite(v) ? v : NaN);
  const point = p => (Array.isArray(p) && p.length === 2 && isFinite(num(p[0])) && isFinite(num(p[1])) ? [p[0], p[1]] : null);

  // The path's JSON text (or the object) -> { w, h, line, dot, panels: [{ x, y, w, h, pieces: [[x, y, ...]], start, end }] },
  // or null when it is not one. Anything odd is left out: a piece with a bad number, an odd count or under 2 points,
  // a panel outside the picture; at most MAX_POINTS points in all.
  function parse(text) {
    let o = text;
    if (typeof text === 'string') { try { o = JSON.parse(text); } catch (e) { return null; } }
    if (!o || typeof o !== 'object') return null;
    const w = num(o.w), h = num(o.h);
    if (!(w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE) || !Array.isArray(o.panels)) return null;
    const line = num(o.line) > 0 && num(o.line) <= 64 ? o.line : 3, dot = num(o.dot) > 0 && num(o.dot) <= 64 ? o.dot : 4;
    const panels = [];
    let left = MAX_POINTS;
    for (const p of o.panels) {
      if (!p || typeof p !== 'object') continue;
      const x = num(p.x), y = num(p.y), pw = num(p.w), ph = num(p.h);
      if (!(x >= 0 && y >= 0 && pw >= 1 && ph >= 1 && x < w && y < h)) continue;
      const pieces = [];
      for (const q of Array.isArray(p.pieces) ? p.pieces : []) {
        if (!Array.isArray(q) || q.length < 4 || q.length % 2 || q.length / 2 > left || !q.every(v => isFinite(num(v)))) continue;
        pieces.push(q.slice()); left -= q.length / 2;
      }
      const panel = { x, y, w: Math.min(pw, w - x), h: Math.min(ph, h - y), pieces, start: point(p.start), end: point(p.end) };
      // (plan 56b) Where the panel sits in its level's map, for the names on hover (pointAt); left out when odd.
      if (isFinite(num(p.mx)) && isFinite(num(p.my))) { panel.mx = p.mx; panel.my = p.my; }
      if (Number.isInteger(p.page) && p.page >= 0) panel.page = p.page;
      // (2026-12-23) The page's start (ms): its kept level map's name since then (its place before).
      if (Number.isInteger(p.pageMs) && p.pageMs > 0) panel.pageMs = p.pageMs;
      panels.push(panel);
    }
    if (!panels.length) return null;
    const out = { w, h, line, dot, panels };
    if (num(o.k) > 0 && num(o.k) <= 64) out.k = o.k;
    return out;
  }

  // Draws one panel's trail on ctx (a CanvasRenderingContext2D, or anything with its methods): its pieces as white lines
  // with round ends, a green dot where it starts and a red one where it ends. dx, dy: where the panel's own top left is
  // on ctx (0, 0 for a canvas of the panel alone; the panel's x, y for the whole picture).
  function drawPanel(ctx, path, panel, dx, dy) {
    const ox = (dx || 0) - panel.x, oy = (dy || 0) - panel.y;
    ctx.save();
    ctx.lineWidth = path.line; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = LINE;
    for (const q of panel.pieces) {
      ctx.beginPath();
      ctx.moveTo(q[0] + ox, q[1] + oy);
      for (let i = 2; i + 1 < q.length; i += 2) ctx.lineTo(q[i] + ox, q[i + 1] + oy);
      ctx.stroke();
    }
    const dots = [[panel.start, START], [panel.end, END]];
    for (let i = 0; i < dots.length; i++) {
      const p = dots[i][0];
      if (!p) continue;
      ctx.fillStyle = dots[i][1]; ctx.beginPath(); ctx.arc(p[0] + ox, p[1] + oy, path.dot, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // The saved picture's name: "pantheon-map-<mission>-<yyyy-mm-dd>[-trail].png", the mission's name in plain letters.
  function fileName(name, at, trail) {
    const stem = String(name || 'mission').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'mission';
    const d = new Date(Number(at) || 0), two = n => (n < 10 ? '0' : '') + n;
    const day = isFinite(d.getTime()) && Number(at) > 0 ? d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) : 'undated';
    return 'pantheon-map-' + stem + '-' + day + (trail ? '-trail' : '') + '.png';
  }

  // (plan 56b) A point of the whole picture (px, py) as a point of its level's map: { panel (its index), page, x, y },
  // or null outside every panel, or when the path does not say where its panels sit (kept before it did).
  function pointAt(path, px, py) {
    if (!path || !(num(path.k) > 0) || !isFinite(num(px)) || !isFinite(num(py))) return null;
    for (let i = 0; i < path.panels.length; i++) {
      const p = path.panels[i];
      if (px < p.x || py < p.y || px >= p.x + p.w || py >= p.y + p.h || !isFinite(num(p.mx)) || !isFinite(num(p.my))) continue;
      return { panel: i, page: Number.isInteger(p.page) ? p.page : i, x: p.mx + (px - p.x) / path.k, y: p.my + (py - p.y) / path.k };
    }
    return null;
  }

  const api = { LINE, START, END, parse, drawPanel, fileName, pointAt };
  global.PantheonTrailMap = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
