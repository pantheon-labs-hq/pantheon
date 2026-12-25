// Tests for the last mission's big map (app/js/engine/trail-map.js, plan 55; 2026-12-21), over made-up paths only: the
// path's points are read from the helper's JSON and anything odd is left out; the trail is drawn (white line, green start,
// red end) at the panel's place, or not at all when the toggle is off (the page then draws no trail); the PNG's name.
'use strict';

(function (T) {
  const M = window.PantheonTrailMap;
  const path = () => ({ w: 416, h: 220, line: 6, dot: 8, panels: [
    { x: 0, y: 0, w: 280, h: 180, pieces: [[60, 60, 140, 60, 140, 120, 220, 120]], start: [60, 60], end: [220, 120] },
    { x: 296, y: 0, w: 120, h: 220, pieces: [[356, 60, 356, 160]], start: [356, 60], end: [356, 160] }] });
  // A stand-in 2D context that writes down what is drawn.
  const ctx = () => { const log = []; const c = { log, save() {}, restore() {}, beginPath() { log.push(['path']); }, stroke() { log.push(['stroke', c.strokeStyle, c.lineWidth]); },
    moveTo(x, y) { log.push(['move', x, y]); }, lineTo(x, y) { log.push(['line', x, y]); }, arc(x, y, r) { log.push(['arc', x, y, r]); }, fill() { log.push(['fill', c.fillStyle]); } }; return c; };

  T('trail map: the path is read from the JSON text the helper keeps, two levels two panels, the points as they are', () => {
    const p = M.parse(JSON.stringify(path()));
    return p && p.w === 416 && p.h === 220 && p.line === 6 && p.dot === 8 && p.panels.length === 2 &&
      JSON.stringify(p.panels[0].pieces) === '[[60,60,140,60,140,120,220,120]]' && p.panels[1].x === 296 && p.panels[1].end[1] === 160;
  });

  T('trail map: odd input is left out: bad JSON, no panels, a size past the cap, a piece with a bad number or an odd count, a panel outside', () => {
    const o = path();
    o.panels[0].pieces.push([1, 2, 3], ['x', 1, 2, 3], [1, 2]);
    o.panels.push({ x: 900, y: 0, w: 10, h: 10, pieces: [[0, 0, 1, 1]] });
    o.panels[1].start = [1]; o.line = 1e9;
    const p = M.parse(o);
    return M.parse('{not json') === null && M.parse('null') === null && M.parse({ w: 10, h: 10, panels: [] }) === null &&
      M.parse({ w: 99999, h: 10, panels: path().panels }) === null && M.parse(42) === null &&
      p.panels.length === 2 && p.panels[0].pieces.length === 1 && p.panels[1].start === null && p.panels[1].end !== null && p.line === 3;
  });

  T('trail map: a panel is drawn at its own place: the white path, then a green dot at the start and a red one at the end', () => {
    const p = M.parse(path()), c = ctx();
    M.drawPanel(c, p, p.panels[1], 0, 0);
    const moves = c.log.filter(e => e[0] === 'move'), arcs = c.log.filter(e => e[0] === 'arc'), fills = c.log.filter(e => e[0] === 'fill');
    return moves.length === 1 && moves[0][1] === 60 && moves[0][2] === 60 && c.log.some(e => e[0] === 'line' && e[1] === 60 && e[2] === 160) &&
      c.log.some(e => e[0] === 'stroke' && e[1] === M.LINE && e[2] === 6) &&
      arcs.length === 2 && arcs[0][1] === 60 && arcs[0][3] === 8 && fills[0][1] === M.START && fills[1][1] === M.END;
  });

  T('trail map: on the whole picture (for Save as picture) a panel is drawn where it sits among the levels', () => {
    const p = M.parse(path()), c = ctx();
    M.drawPanel(c, p, p.panels[1], 296, 0);
    const m = c.log.find(e => e[0] === 'move');
    return m[1] === 356 && m[2] === 60;
  });

  T('trail map: the saved picture is named for the mission and its day, "-trail" when the trail is on; no odd letters', () => {
    const at = new Date(2026, 11, 21, 15, 0).getTime();
    return M.fileName('Mot (Void) / Survival', at, true) === 'pantheon-map-mot-void-survival-2026-12-21-trail.png' &&
      M.fileName('Mot (Void) / Survival', at, false) === 'pantheon-map-mot-void-survival-2026-12-21.png' &&
      M.fileName('', 0, false) === 'pantheon-map-mission-undated.png' && M.fileName('***', 'x', true) === 'pantheon-map-mission-undated-trail.png';
  });
  // (plan 56b) The names on hover: where each panel sits in its level's map (k, mx, my, page) is kept, and a point of the
  // picture is found in its level; outside the panels, or a path kept before it said where they sit, gives nothing.
  T('trail map (plan 56b): a picture point is a point of its level\'s map: k, mx, my and page kept; outside or unknown gives null', () => {
    const o = path(); o.k = 2; o.panels[0].mx = -100; o.panels[0].my = -50; o.panels[0].page = 0; o.panels[1].mx = 10; o.panels[1].my = 20; o.panels[1].page = 3;
    const p = M.parse(JSON.stringify(o));
    const a = M.pointAt(p, 60, 40), b = M.pointAt(p, 306, 10);
    const old = M.parse(JSON.stringify(path())), odd = path(); odd.k = 'x'; odd.panels[0].mx = 'y'; odd.panels[0].page = -1;
    const pOdd = M.parse(JSON.stringify(odd));
    return p.k === 2 && p.panels[1].page === 3 && a.panel === 0 && a.page === 0 && a.x === -70 && a.y === -30 &&
      b.panel === 1 && b.page === 3 && b.x === 15 && b.y === 25 && M.pointAt(p, 290, 10) === null && M.pointAt(p, 10, 200) === null &&
      M.pointAt(old, 60, 40) === null && old.k === undefined && pOdd.k === undefined && pOdd.panels[0].mx === undefined && pOdd.panels[0].page === undefined;
  });
})(window.PantheonTest);
