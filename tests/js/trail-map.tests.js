// Tests for the last mission's big map (app/js/engine/trail-map.js, plan 55; 2026-12-21), over made-up paths only: the
// path's points are read from the helper's JSON and anything odd is left out; the trail is drawn (amber line over a dark edge, dashed joins, green start,
// red end) at the panel's place, or not at all when the toggle is off (the page then draws no trail); the PNG's name.
'use strict';

(function (T) {
  const M = window.PantheonTrailMap;
  const path = () => ({ w: 416, h: 220, line: 6, dot: 8, panels: [
    { x: 0, y: 0, w: 280, h: 180, pieces: [[60, 60, 140, 60, 140, 120, 220, 120]], start: [60, 60], end: [220, 120] },
    { x: 296, y: 0, w: 120, h: 220, pieces: [[356, 60, 356, 160]], start: [356, 60], end: [356, 160] }] });
  // A stand-in 2D context that writes down what is drawn.
  const ctx = () => { const log = []; const c = { log, save() {}, restore() {}, beginPath() { log.push(['path']); }, stroke() { log.push(['stroke', c.strokeStyle, c.lineWidth]); },
    moveTo(x, y) { log.push(['move', x, y]); }, lineTo(x, y) { log.push(['line', x, y]); }, arc(x, y, r) { log.push(['arc', x, y, r]); }, fill() { log.push(['fill', c.fillStyle]); }, setLineDash(d) { log.push(['dash', d.length]); } }; return c; };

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

  T('trail map: a panel is drawn at its own place: the amber path over its dark edge, then a green dot at the start and a red one at the end', () => {
    const p = M.parse(path()), c = ctx();
    M.drawPanel(c, p, p.panels[1], 0, 0);
    const moves = c.log.filter(e => e[0] === 'move'), arcs = c.log.filter(e => e[0] === 'arc'), fills = c.log.filter(e => e[0] === 'fill');
    return moves.length === 2 && moves[0][1] === 60 && moves[0][2] === 60 && !c.log.some(e => e[0] === 'dash') && c.log.some(e => e[0] === 'line' && e[1] === 60 && e[2] === 160) &&
      c.log.some(e => e[0] === 'stroke' && e[1] === M.LINE && e[2] === 6) &&
      arcs.length === 2 && arcs[0][1] === 60 && arcs[0][3] === 8 && fills[0][1] === M.START && fills[1][1] === M.END;
  });

  // (2026-12-25) The joins: dashed, thinner than the path and drawn first; odd ones left out; none in a path kept before them.
  T('trail map: where the map was not seen for a moment the pieces are joined by a dashed line under the path; odd joins are left out', () => {
    const o = path(); o.panels[0].joins = [[140, 60, 180, 90], [1, 2, 3], ['x', 1, 2, 3], 5];
    const p = M.parse(JSON.stringify(o)), c = ctx();
    M.drawPanel(c, p, p.panels[0], 0, 0);
    const kinds = c.log.filter(e => e[0] === 'dash' || e[0] === 'stroke').map(e => e[0] + e[e.length - 1]);
    return p.panels[0].joins.length === 1 && p.panels[1].joins.length === 0 && kinds.join(' ') === 'dash2 stroke' + 6 * 0.6 + ' dash0 stroke8 stroke6' &&
      c.log.some(e => e[0] === 'line' && e[1] === 180 && e[2] === 90);
  });

  // (2026-12-25) The path in the colours of its order, and the marks for spawn and extraction.
  T('trail map: the path in the colours of its order goes from the first colour to the last over the whole mission, the second level on from the first; its length stays whole', () => {
    const p = M.parse(path()), way = M.wayOf(p), a = ctx(), b = ctx();
    M.drawPanel(a, p, p.panels[0], 0, 0, way[0]); M.drawPanel(b, p, p.panels[1], 0, 0, way[1]);
    const cols = c => c.log.filter(e => e[0] === 'stroke' && e[2] === 6).map(e => e[1]);
    const ca = cols(a), cb = cols(b), at = way[0][0];
    // 80 + 60 + 80 px on the first level, 100 on the second.
    return at[0] === 0 && Math.abs(at[1] - 220 / 320) < 1e-9 && way[1][0][0] === at[1] && way[1][0][1] === 1 &&
      ca[0] === M.colourAt(0.5 / 48) && ca.length === 33 && new Set(ca).size === 33 && !ca.includes(M.LINE) && cb.length === 15 && !cb.some(v => ca.includes(v));
  });
  T('trail map: a long straight stretch changes its colour along the way, not only at its points', () => {
    const p = M.parse({ w: 500, h: 50, line: 4, dot: 8, panels: [{ x: 0, y: 0, w: 500, h: 50, pieces: [[0, 10, 480, 10]] }] }), c = ctx();
    M.drawPanel(c, p, p.panels[0], 0, 0, M.wayOf(p)[0]);
    const s = c.log.filter(e => e[0] === 'stroke' && e[2] === 4);
    return s.length === 48 && s[0][1] === M.colourAt(0.5 / 48) && s[47][1] === M.colourAt(47.5 / 48);
  });
  T('trail map: a join has the colour of the piece it leads to, and the colours grow lighter from start to end', () => {
    const o = path(); o.panels[0].pieces.push([230, 130, 260, 130]); o.panels[0].joins = [[220, 120, 230, 130]];
    const p = M.parse(o), way = M.wayOf(p), c = ctx(); M.drawPanel(c, p, p.panels[0], 0, 0, way[0]);
    const light = t => { const v = M.colourAt(t).match(/\d+/g).map(Number); return 0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2]; };
    return c.log.find(e => e[0] === 'stroke')[1] === M.colourAt(way[0][1][0]) && light(0) < light(0.34) && light(0.34) < light(0.67) && light(0.67) < light(1);
  });
  T('trail map: spawn and extraction are the places at the log\'s times (the path may go on after the extraction), with the tile\'s name where the log is sure of it', () => {
    const o = path(), t0 = 1700000000000, at = t0 + 60000; o.panels[0].pageMs = t0; o.panels[0].times = [[null, 62, 70, 90]]; o.panels[1].pageMs = t0 + 100000; o.panels[1].times = [[500, 560]]; for (const p of o.panels) p.left = p.times;
    const m = M.marksOf(M.parse(JSON.stringify(o)), { spawnedAt: at, extractAt: at + 555000, spawnTile: 'LandmarkDocks' });
    const own = M.marksOf(M.parse(JSON.stringify(o)), { spawnedAt: at, extractAt: at + 32000, extractTile: 'HubMissionsElevator' });
    return m.start.text === 'Spawn: Landmark Docks' && m.start.x === 140 && m.start.y === 60 && m.end.text === 'Extraction' && m.end.panel === 1 && m.end.y === 60 &&
      own.end.text === 'Extraction: Hub Missions Elevator' && own.end.panel === 0 && own.end.x === 220 && own.end.y === 120;
  });
  T('trail map: standing still at the exit for the countdown counts as being there when the squad leaves', () => {
    const o = path(), t0 = 1700000000000; o.panels.length = 1; o.panels[0].pageMs = t0; o.panels[0].times = [[1, 20, 40, 60]]; o.panels[0].left = [[1, 20, 40, 118]];
    const m = M.marksOf(M.parse(o), { extractAt: t0 + 120000 });
    return m.end.text === 'Extraction' && m.end.x === 220;
  });
  T('trail map: without a place at the log\'s times, or without the log\'s word, the marks are the path\'s ends, "First seen" and "Last seen"', () => {
    const o = path(), t0 = 1700000000000; o.panels[0].pageMs = t0; o.panels[0].times = [[1, 2, 3, 4]]; o.panels[1].pageMs = t0; o.panels[1].times = [[5, 6]]; for (const p of o.panels) p.left = p.times;
    const late = M.marksOf(M.parse(o), { spawnedAt: t0 - 60000, extractAt: t0 + 60000 }), none = M.marksOf(M.parse(o), null), untimed = M.marksOf(M.parse(path()), { spawnedAt: t0, extractAt: t0 });
    const odd = path(); odd.panels[0].pageMs = t0; odd.panels[0].times = odd.panels[0].left = [[1, 2]];
    return [late, none, untimed].every(m => m.start.text === 'First seen' && m.start.x === 60 && m.end.text === 'Last seen' && m.end.panel === 1 && m.end.y === 160) && M.parse(odd).panels[0].times === undefined;
  });
  T('trail map: a mark is a ringed dot with its word on a plate that stays inside the picture', () => {
    const p = M.parse(path()), c = ctx(), rects = []; c.measureText = s => ({ width: s.length * 8 }); c.fillRect = (x, y, w, h) => rects.push([x, y, w, h]); c.fillText = (s, x, y) => c.log.push(['text', s]);
    M.drawMark(c, p, p.panels[1], M.marksOf(p, {}).end, 0, 0, 120, 220);
    const r = rects[0];
    return c.log.some(e => e[0] === 'text' && e[1] === 'Last seen') && c.log.some(e => e[0] === 'arc' && e[1] === 60 && e[2] === 160) && r[0] >= 0 && r[0] + r[2] <= 120 && r[1] >= 0 && r[1] + r[3] <= 220;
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
  // (2026-12-25) The doors between tiles: where one tile ends and the next begins, by what the walk did there.
  T('trail map: the doors are read with their place, turn, length and state; odd ones are left out, and a map without the list has none', () => {
    const o = path(); o.panels[0].doors = [[100, 60, 90, 12, 2], [140, 90, 0, 12, 1], [10, 10, 45, 12, 0], [1, 2, 3], ['x', 1, 2, 3, 0], [1, 1, 0, 12, 7], [1, 1, 0, -4, 0]]; o.panels[1].doors = [];
    const p = M.parse(JSON.stringify(o)), d = p.panels[0].doors;
    return d.length === 3 && d[0].state === 2 && Math.abs(d[0].turn - Math.PI / 2) < 1e-9 && d[1].x === 140 && d[2].long === 12 && p.panels[1].doors.length === 0 && M.parse(path()).panels[0].doors === undefined;
  });
  T('trail map: a door is a bar across its way over a dark edge: blue when used, red when come very close to, yellow else', () => {
    const o = path(); o.panels[0].doors = [[100, 60, 90, 12, 2], [140, 90, 0, 12, 1], [10, 10, 0, 12, 0]];
    const p = M.parse(o), c = ctx(); M.drawDoors(c, p, p.panels[0], 5, 0);
    const inks = c.log.filter(e => e[0] === 'stroke').map(e => e[1]), m = c.log.find(e => e[0] === 'move'), l = c.log.find(e => e[0] === 'line');
    const none = ctx(), q = M.parse(path()); M.drawDoors(none, q, q.panels[0], 0, 0);
    return inks.length === 6 && inks[1] === 'rgb(80,150,255)' && inks[3] === 'rgb(240,80,80)' && inks[5] === 'rgb(250,215,70)' && inks[0] === inks[2] &&
      Math.abs(m[1] - 105) < 1e-9 && Math.abs(m[2] - 54) < 1e-9 && Math.abs(l[2] - 66) < 1e-9 && none.log.every(e => e[0] !== 'stroke');
  });
  // (2026-12-25, the owner: "it needs to have a backup source or calculation"; the Zariman's teleport beacon)
  T('trail map: the part of the way two sources agree on is counted, the rest cut into short strokes; maps without the word say nothing', () => {
    const o = path(), n = o.panels[0].pieces.map(q => q.length / 2); o.panels.forEach(p => { p.pageMs = 1; p.times = p.pieces.map(q => Array(q.length / 2).fill(0)); p.left = p.times; p.checked = p.pieces.map(q => Array(q.length / 2).fill(1)); });
    const all = M.checkedPart(M.parse(JSON.stringify(o))); o.panels[0].checked[0][0] = 0;
    const p = M.parse(JSON.stringify(o)), c = ctx(); M.drawPanel(c, p, p.panels[0], 0, 0); o.panels[0].checked.pop();
    const cut = M.uncheckedOf(p.panels[0]), part = M.checkedPart(p);
    return n[0] >= 2 && all === 1 && part < 1 && part > 0 && cut.length === 1 && cut[0].length === 4 && cut[0][0] === p.panels[0].pieces[0][0] && M.checkedPart(M.parse(path())) === null && M.parse(o).panels[0].checked === undefined;
  });
  T('trail map: the page says how many rooms are drawn with finished tiles, and nothing for a map without them or with odd counts', () => {
    const say = (finished, parts) => M.finishedWords(M.parse(Object.assign(path(), { finished, parts })));
    return say(5, 2) === '5 rooms are drawn with finished tiles from your library, 2 of them seen only in part this time. ' && say(1, 0) === '1 room is drawn with finished tiles from your library. ' && say(0, 0) === '' && say(-1, 3) === '' && say('4', 1) === '' && M.finishedWords(M.parse(path())) === '';
  });
  T('trail map: a warframe\'s teleport is a line of dots and a small ring where it ended, without a number; the others keep theirs in order', () => {
    const o = path(); o.panels[0].jumps = [[10, 20, 90, 60, 2, 5, 5.1], [30, 30, 80, 80, 0, 20, 22]];
    const p = M.parse(JSON.stringify(o)), words = [], arcs = [], c = { save() {}, restore() {}, beginPath() {}, fill() {}, stroke() {}, arc: (x, y, r) => arcs.push([x, y, r]), fillText: t => words.push(t) };
    M.drawJumps(c, p, p.panels[0], 0, 0); const q = p.panels[0].jumps;
    return q[0].blink && !q[0].beacon && !q[1].blink && words.join('') === '11' && arcs.length > 8 && arcs.slice(0, 3).every(a => Math.abs((a[0] + p.panels[0].x - 10) / 80 - (a[1] + p.panels[0].y - 20) / 40) < 1e-9);
  });
  T('trail map: a jump is two rings with one number and no line; a beacon is green, another jump grey, odd ones are left out', () => {
    const o = path(); o.panels[0].pageMs = 1000; o.panels[0].jumps = [[10, 20, 90, 60, 1, 5, 9], [30, 30, 80, 80, 0, 20, 22], [1, 2, 3], [1, 2, 'x', 4, 0, 1, 2]];
    const p = M.parse(JSON.stringify(o)), c = ctx(); c.fillText = (t, x, y) => c.log.push(['text', t, x, y]); M.drawJumps(c, p, p.panels[0], 5, 0);
    const words = c.log.filter(e => e[0] === 'text'), inks = c.log.filter(e => e[0] === 'stroke').map(e => e[1]);
    return p.panels[0].jumps.length === 2 && p.panels[0].jumps[0].beacon && p.panels[0].jumps[0].from === 6000 && words.map(e => e[1]).join('') === '1122' && words[1][2] === 95 && inks[0] === M.BEACON && inks[2] === M.JUMP && c.log.every(e => e[0] !== 'line');
  });
  // (2026-12-25, the owner: "an option to show event data correlated to where the player is on the map")
  T('trail map: events lie where the player was at their time, the log\u2019s delay put right; one with no known place is listed, not placed', () => {
    const o = path(), t0 = 1700000000000; o.clock = 500; o.panels[0].pageMs = t0; const q = o.panels[0].pieces[0], n = q.length / 2;
    o.panels[0].times = o.panels[0].pieces.map((p, i) => Array.from({ length: p.length / 2 }, (_, j) => i * 100 + j * 2)); o.panels[0].left = o.panels[0].times;
    const p = M.parse(JSON.stringify(o)), e = M.eventsOf(p, { events: [{ at: t0 + 60000, kind: 'boss', text: 'Late' }, { at: t0 + 500, kind: 'wave', text: ' First ' }, { at: t0 + 1500, kind: 'odd', text: 'Second' }, { at: 'x', text: 'no' }, { at: 5, text: '' }] });
    const c = ctx(); c.fillText = (t, x, y) => c.log.push(['text', t, x, y]); c.fillRect = () => {}; c.measureText = t => ({ width: t.length * 6 }); const hit = M.drawEvents(c, p, p.panels[0], [e.placed[0], Object.assign({}, e.placed[0], { n: 2 }), e.placed[1]], 0, 0, at => 'at ' + (at - t0));
    return n >= 2 && p.clock === 500 && e.placed.length === 2 && e.rest.length === 1 && e.rest[0].n === 3 && e.placed[0].text === 'First' && Math.abs(e.placed[0].x - (q[0] + q[2]) / 2) < 1e-6 && Math.abs(e.placed[1].x - q[2]) < 1e-6 &&
      c.log.filter(v => v[0] === 'text').map(v => v[1]).join('|') === '\u00d72|at 500 at 500|at 1500' && hit.length === 2 && hit[0].events.length === 2 && M.drawEvents(c, p, p.panels[0], [e.placed[0]], 0, 0).length === 1 && M.eventsOf(p, null).placed.length === 0;
  });
  T('trail map: the mission events have marks of their own, by the log\u2019s name for them or by their words', () => {
    const t0 = 1700000000000, p = M.parse(path()), of = e => M.eventsOf(p, { events: [Object.assign({ at: t0 + 1000, kind: 'objective' }, e)] }).placed.concat(M.eventsOf(p, { events: [Object.assign({ at: t0 + 1000, kind: 'objective' }, e)] }).rest)[0].type.key;
    const words = { 'Excavator 2 set down': 'excavator', 'Dig done (1 so far)': 'excavator-end', 'Netracell started: eliminations charge the door': 'kill-zone', 'Vault open: search the Netracell': 'kill-zone-end', 'Netracell looted': 'netracell', 'Vault A cracked undetected (1 of 3)': 'vault', 'Vault B failed': 'vault-failed',
      'Stalker spawned': 'objective', 'Kela De Thaym: the fight begins': 'boss-fight', 'Kela De Thaym: beaten': 'boss-fight-end', 'A Sister beacon picked up: all three summon your Sister of Parvos at the top': 'sister-beacon', 'Sister of Parvos killed': 'sister-end', 'Syndicate medallion dropped (2 so far): pick it up': 'medallion', 'There are 3 hidden caches here': 'objective',
      'A life support capsule has landed': 'air', 'Life support capsule used (2, at 4:10)': 'air-used', 'The engineer stopped: defend it (point 1)': 'escort-stop', 'Point 1 defended': 'escort-stop-end', 'Conduit started': 'conduit', 'Scanner no longer needed': 'scanner-lost', 'Conduit done (2 this round)': 'conduit-held', 'Alarm panel hacked': 'start-terminal', 'You hacked a console': 'console', 'The enemy took Alpha': 'tower', 'The squad took Alpha': 'tower-lost', 'Mixing: Iraxe': 'crucible', 'Crucible 1 completed': 'crucible-end', 'Scanner chosen: charge it here': 'scanner', 'Hostage freed: lead them to extraction': 'escort', 'This cell is empty: 3 left': 'prison-cell', 'The defense is done': 'defense-target-end', 'Demolyst killed': 'demolyst-end' };
    const wrong = Object.keys(words).filter(w => of({ text: w }) !== words[w]).map(w => w + ' = ' + of({ text: w }));
    return wrong.length ? wrong.join('; ') : of({ text: 'Odd', mark: 'capture-target', step: 'end' }) === 'capture-target-end' && of({ text: 'Odd', mark: 'excavator', step: 'start' }) === 'excavator' && of({ text: 'Odd', mark: 'medallion', step: 'end' }) === 'medallion' && of({ text: 'Vault A cracked', mark: 'vault', step: 'end' }) === 'vault' && of({ text: 'Excavator out of power: bring a power cell', mark: 'excavator', step: 'once' }) === 'excavator-power' && of({ text: 'The engineer stopped: defend it (point 1)', mark: 'md-terminal', step: 'start' }) === 'escort-stop' && of({ text: 'The squad took Alpha', mark: 'tower', step: 'start' }) === 'tower' && of({ text: 'Scanner given up', mark: 'scanner', step: 'end' }) === 'scanner-lost' && of({ text: 'Excavator 1 set down', mark: 'not-known' }) === 'excavator' && of({ kind: 'boss', text: 'Hyena Pack', boss: 'own' }) === 'boss-fight' && of({ kind: 'boss', text: 'Hyena Pack', boss: 'roaming' }) === 'boss' && new Set(M.typeKeys()).size === M.typeKeys().length;
  });
  T('trail map: what is going on stands out from its start to its end; each end finds its own, and one without an end does not last', () => {
    const t0 = 1700000000000, o = path(); o.panels.forEach((q, i) => { q.pageMs = t0; q.times = [q.pieces[0].filter((v, j) => j % 2).map((v, j) => i * 100 + j)]; q.left = q.times; });
    const p = M.parse(JSON.stringify(o)), ev = (s, text, more) => Object.assign({ at: t0 + s * 100, kind: 'objective', text }, more), until = list => { const o = M.eventsOf(p, { events: list }); return o.placed.concat(o.rest).sort((a, b) => a.n - b.n).map(e => (e.until ? (e.until === Infinity ? 'end' : (e.until - t0) / 100) : '-')).join(); };
    const a = until([ev(1, 'Excavator 1 set down'), ev(2, 'Excavator 2 set down'), ev(3, 'Dig done (1 so far)'), ev(4, 'Dig done (2 so far)')]), b = until([ev(1, 'x', { mark: 'excavator', step: 'start', n: 1 }), ev(2, 'x', { mark: 'excavator', step: 'start', n: 2 }), ev(3, 'x', { mark: 'excavator', step: 'lost', n: 2 })]);
    const c = until([ev(1, 'The engineer moves on: follow it'), ev(2, 'The engineer stopped: defend it (point 1)'), ev(3, 'Point 1 defended'), ev(4, 'The engineer moves on: follow it')]), d = until([ev(1, 'x', { mark: 'excavator', step: 'once' }), ev(2, 'Dig done (1 so far)')]);
    const at = (s, step, pos) => ev(s, 'x', { mark: 'exolizer', step, pos }), f = until([at(1, 'start', [0, 0, 0]), at(2, 'start', [40, 0, 5]), at(3, 'end', [40.4, 0, 5]), ev(4, 'Extraction is open')]);
    const told = M.eventsOf(p, { events: [ev(5, 'Netracell started: eliminations charge the door'), ev(9, 'Vault open: search the Netracell')] }), r = M.playback(p, told), on = s => (r ? r.at(t0 + s * 100).active.length : -1), g = ctx();
    if (told.placed.length) M.drawActive(g, p, p.panels[told.placed[0].panel], told.placed[0]);
    const got = [a, b, c, d, f, on(4), on(6), on(9)].join(' ');
    return got === '3,4,-,- end,3,- 2,3,-,end -,- 4,3,-,- 0 1 0' || got;
  });
  T('trail map: an event with a place in the log lies there when the map says how the log lies on it, also with the map turned; else where the player was', () => {
    const t0 = 1700000000000, o = path(); o.panels.forEach((q, i) => { q.pageMs = t0; q.times = [q.pieces[0].filter((v, j) => j % 2).map((v, j) => i * 100 + j)]; q.left = q.times; });
    const list = { events: [{ at: t0 + 1000, kind: 'objective', text: 'Scanner chosen', mark: 'scanner', step: 'start', pos: [10, 3, -20] }, { at: t0 + 1000, kind: 'objective', text: 'Scanner chosen', mark: 'scanner', step: 'start', pos: [9000, 0, 0] }, { at: t0 + 100000, kind: 'objective', text: 'Elsewhere', pos: [10, 3, -20] }] };
    const old = M.eventsOf(M.parse(JSON.stringify(o)), list).placed; o.panels[0].at = [2, 0, 40, 0, -2, 30]; o.panels[0].fixed = 90;
    const p = M.parse(JSON.stringify(o)), e = M.eventsOf(p, list).placed, r = M.turned(p), q = M.eventsOf(r.path, list).placed, a = p.panels[0], b = r.path.panels[0], near = (u, v) => Math.abs(u - v) < 1e-6;
    o.panels[0].at = [1, 2, 'x']; const odd = M.parse(JSON.stringify(o)).panels[0].at;
    const ok = [e[0].x === 60 && e[0].y === 70, old[0].x !== 60, e[1].x === old[1].x && e[1].y === old[1].y, e[2].panel === old[2].panel && e[2].x === old[2].x, near(q[0].x, b.x + b.w / 2 - (70 - a.y - a.h / 2)) && near(q[0].y, b.y + b.h / 2 + (60 - a.x - a.w / 2)), odd === undefined];
    return ok.every(Boolean) || ok.join();
  });
  T('trail map: a bounty\u2019s stages run one after another, also when a second bounty counts from 1 again', () => {
    const t0 = 1700000000000, p = M.parse(path()), ev = (s, step, n) => ({ at: t0 + s * 100, kind: 'objective', text: 'Stage ' + n + (step === 'start' ? ' begins: x' : step === 'end' ? ' done: x' : ' failed: x'), mark: 'bounty-stage', step, n, pos: [n, 0, n] });
    const o = M.eventsOf(p, { events: [ev(1, 'start', 1), ev(2, 'end', 1), ev(3, 'start', 2), ev(5, 'start', 1), ev(6, 'lost', 1)] }), e = o.placed.concat(o.rest).sort((a, b) => a.n - b.n), got = e.map(v => (v.until ? (v.until - t0) / 100 : '-') + v.type.key).join();
    return got === '2bounty-stage,-bounty-stage-end,5bounty-stage,6bounty-stage,-bounty-stage-lost' || got;
  });
  T('trail map: an excavator\u2019s end lies where it was set down, also where an old log told it as a companion killed; a real companion stays one', () => {
    const t0 = 1700000000000, o = path(); o.panels.forEach((q, i) => { q.pageMs = t0; q.times = [q.pieces[0].filter((v, j) => j % 2).map((v, j) => i * 100 + j)]; q.left = q.times; });
    const p = M.parse(JSON.stringify(o)), ev = (s, text, kind) => ({ at: t0 + s * 100, kind: kind || 'objective', text }), old = 'A companion was killed by /Layer0/Layer2/Thing';
    const r = M.eventsOf(p, { events: [ev(1, old, 'down'), ev(1, 'Excavator 1 set down'), ev(9, 'Excavator 2 set down'), ev(12, old, 'down'), ev(900000, 'Dig done (2 so far)'), ev(900001, old, 'down')] }), e = r.placed.concat(r.rest).sort((a, b) => a.n - b.n);
    const same = (a, b) => a.panel === b.panel && a.x === b.x && a.y === b.y, ok = [e[0].type.mark !== 'excavator', e[3].type.key === 'excavator-end' && e[3].text === 'Dig done', same(e[3], e[1]), r.placed.includes(e[4]) && same(e[4], e[2]), e[1].until === e[3].at, e[5].type.mark !== 'excavator', !same(e[1], e[2])];
    return ok.every(Boolean) || ok.join();
  });
  T('trail map: a Netracell\u2019s kill zone is where the player fought between its start and its end, without the way to the drones; the drones have a mark of their own', () => {
    const t0 = 1700000000000, o = path(); o.panels = [o.panels[0]]; const a = o.panels[0]; a.pageMs = t0;
    // Round and round (100, 60) for 40 s, 20 s far away at the drones, back again.
    const q = [], t = []; for (let s = 0; s < 100; s++) { const far = s >= 40 && s < 60; q.push(far ? 200 : 100 + 12 * Math.cos(s), far ? 110 : 60 + 12 * Math.sin(s)); t.push(s); }
    a.pieces = [q]; a.joins = []; a.times = [t]; a.left = [t]; delete a.checked; delete a.jumps;
    const p = M.parse(JSON.stringify(o)), ev = (s, text, more) => Object.assign({ at: t0 + s * 1000, kind: 'objective', text }, more);
    const seen = more => M.eventsOf(p, { events: [ev(1, 'Netracell started: eliminations charge the door', more && { mark: 'kill-zone', step: 'start' }), ev(39, 'Drone phase: destroy the drones', more && { mark: 'kill-zone', step: 'once' }), ev(61, 'Drones done: back to eliminations', more && { mark: 'kill-zone', step: 'once' }), ev(98, 'Vault open: search the Netracell', more && { mark: 'kill-zone', step: 'end' })] }).placed;
    const c = ctx(), all = [seen(false), seen(true)], z = all[0][0]; c.fillText = () => {}; c.fillRect = () => {}; c.measureText = () => ({ width: 6 }); M.drawEvents(c, p, p.panels[0], all[0], 0, 0, null); M.drawActive(c, p, p.panels[0], z);
    const ok = all.map(l => l.map(e => e.type.key).join() === 'kill-zone,netracell-drones,netracell-drones-end,kill-zone-end' && Math.hypot(l[0].x - 100, l[0].y - 60) < 6 && l[0].zone > 8 && l[0].zone < 20);
    return ok.every(Boolean) || JSON.stringify([z.x, z.y, z.zone, all.map(l => l.map(e => e.type.key))]);
  });
  T('trail map: the legend names the types seen in this mission, by what happened and by the mission type, in order, with how many and how many have no place', () => {
    const p = M.parse(path()), ev = (at, kind, text) => ({ at, kind, text });
    const l = M.legendOf(M.eventsOf(p, { events: [ev(1, 'objective', 'Conduit 2 started'), ev(2, 'boss', 'A Demolyst is coming'), ev(3, 'defence', 'Conduit 2 held'), ev(4, 'objective', 'Conduit 3 started'), ev(5, 'wave', 'Round 2 begins'), ev(6, 'constructor', 'Odd')] }, 'Disruption'));
    const names = (kind, text, m) => M.legendOf(M.eventsOf(p, { events: [ev(1, kind, text)] }, m))[0].type.name;
    return l.map(o => o.type.name + o.count + o.off).join() === 'Conduit started22,Demolyst11,Conduit held11,Round11,Other11' && names('objective', 'Hostage freed', 'Rescue') === 'Rescue objective' && names('objective', 'Done') === 'Objective' && names('wave', 'Wave 3: 20 enemies', 'Defense') === 'Wave' && M.legendOf(M.eventsOf(p, null)).length === 0;
  });
  // (2026-12-25, the owner: "the direction they start going should be oriented north", and a switch to a fixed direction)
  T('trail map: turned by its fixed angle a level keeps every length and what lies where; its panel grows to hold it, the next one moves along', () => {
    const o = path(); o.north = true; o.panels[0].fixed = 90; o.panels[1].fixed = 200; o.panels[0].doors = [[100, 60, 0, 12, 2]]; o.panels[0].jumps = [[10, 20, 90, 60, 1, 5, 9]];
    const p = M.parse(JSON.stringify(o)), r = M.turned(p), a = p.panels[0], b = r.path.panels[0], q = a.pieces[0], t = b.pieces[0];
    const far = v => Math.hypot(v[2] - v[0], v[3] - v[1]), mid = (x, y) => [b.x + b.w / 2 - (y - a.y - a.h / 2), b.y + b.h / 2 + (x - a.x - a.w / 2)], d = mid(a.doors[0].x, a.doors[0].y);
    return p.north === true && a.fixed === 90 && p.panels[1].fixed === undefined && b.w === a.h && b.h === a.w && r.path.panels[1].x === b.w + 12 && r.path.w === b.w + 12 + p.panels[1].w &&
      Math.abs(far(q) - far(t)) < 1e-9 && Math.abs(t[0] - mid(q[0], q[1])[0]) < 1e-9 && Math.abs(t[1] - mid(q[0], q[1])[1]) < 1e-9 && Math.abs(b.doors[0].x - d[0]) < 1e-9 && Math.abs(b.doors[0].turn - Math.PI / 2) < 1e-9 && b.jumps.length === 1 &&
      r.cut[0].turn === Math.PI / 2 && r.cut[1].turn === 0 && a.doors[0].turn === 0 && M.parse(path()).north === undefined;
  });
  // (2026-12-25, the owner: "ups and downs need to be differentiated between companions and players")
  T('trail map: downs and revives are told apart for you, a squad mate and a companion, by the log\u2019s word or, in older maps, by the text', () => {
    const p = M.parse(path()), ev = (at, kind, text, who) => Object.assign({ at, kind, text }, who ? { who } : {});
    const l = M.legendOf(M.eventsOf(p, { events: [ev(1, 'down', 'You went down', 'you'), ev(2, 'down', 'A squad mate went down'), ev(3, 'down', 'A companion went down', 'companion'), ev(4, 'revived', 'Your companion is up'), ev(9, 'down', 'A squad mate\u2019s companion went down'), Object.assign(ev(10, 'down', 'Your companion went down', 'companion'), { owner: 'you' }), Object.assign(ev(11, 'revived', 'Its words', 'companion'), { owner: 'mate' }), ev(5, 'down', 'You went down, your companion too'), ev(6, 'down', 'Somebody went down', 'unknown'), ev(7, 'revived', 'A squad mate is up', 'mate'), ev(8, 'revived', 'You were revived')] }, 'Survival'));
    return l.map(o => o.type.name + o.count).join() === 'You down2,Squad mate down1,Companion down1,Your companion up again1,Down1,Squad mate up again1,You up again1,Squad mate\u2019s companion down1,Your companion down1,Squad mate\u2019s companion up again1' && new Set(l.map(o => JSON.stringify(o.type.icon) + o.type.colour)).size === 8;
  });
  // (2026-12-25, the owner: "a time lapse feature that can show an animated playback of what the events look like and where they happened")
  T('trail map: played back, the path grows to the moment, events and doors come at their time, and the end is the whole map', () => {
    const o = path(), t0 = 1700000000000; o.panels = [o.panels[0]]; const a = o.panels[0]; a.pageMs = t0; a.times = [[0, 2, 5, 25]]; a.left = [[0, 3, 5, 25]]; a.doors = [[140, 90, 0, 12, 2], [200, 20, 0, 12, 0]];
    const p = M.parse(JSON.stringify(o)), t = v => t0 + v * 1000;
    const told = M.eventsOf(p, { events: [{ at: t(0.5), kind: 'wave', text: 'One' }, { at: t(4), kind: 'wave', text: 'Two' }] }, 'Survival'), r = M.playback(p, told);
    const early = r.at(t(1)), wait = r.at(t(2.5)), far = r.at(t(15)), end = r.at(r.to), q = early.path.panels[0], z = end.path.panels[0];
    return r.from === t(0) && r.to === t(25) && JSON.stringify(q.pieces) === '[[60,60,100,60]]' && early.now.known && Math.abs(early.now.x - 100) < 1e-6 && Math.abs(early.now.turn) < 1e-6 && q.start && q.end === null && q.doors[0].state === 0 && early.told.placed.length === 1 &&
      JSON.stringify(wait.path.panels[0].pieces) === '[[60,60,140,60]]' && !far.now.known && far.now.x === 180 && far.now.y === 120 && JSON.stringify(z.pieces) === JSON.stringify(p.panels[0].pieces) && z.end !== null && z.doors[0].state === 2 && z.doors[1].state === 0 && end.told.placed.length === 2 && p.panels[0].doors[0].state === 2;
  });
  // (2026-12-25, the owner: "include like defense targets health", "As it changes")
  T('trail map: a guarded thing\u2019s health is read back as it changed; a value holds until the next, not over a stretch where it could not be read', () => {
    const row = { startedAt: 1700000000000, health: [{ key: 'cryopodHealth', name: 'Cryopod', unit: 'health', max: 1000, points: '1000 3000 1000;5000 9000 600;40000 41000 250' }, { name: 'Odd', max: 5, points: 'x 1 2;5 1 3' }, { name: 'None', max: 0, points: '1 2 3' }, null] };
    const h = M.healthOf(row), v = s => { const q = M.healthAt(h[0], row.startedAt + 1000 * s); return q && q.share; };
    return h.length === 1 && h[0].low === 250 && [0, 1, 4, 5, 9, 20, 40, 50, 60].map(v).join() === ',1,1,0.6,0.6,,0.25,0.25,' && M.healthOf({}).length === 0 && M.healthOf({ startedAt: 1, health: { key: 'a', name: 'One', unit: 'percent', max: 100, points: '0 5 40' } })[0].points[0].join() === '1,6,40';
  });
  T('trail map: a map kept without times cannot be played back, and a second level comes only when it was entered', () => {
    const o = path(), t0 = 1700000000000; o.panels.forEach((p, i) => { p.pageMs = t0; p.times = [p.pieces[0].filter((v, j) => j % 2).map((v, j) => i * 100 + j * 10)]; p.left = p.times; });
    const p = M.parse(JSON.stringify(o)), none = M.eventsOf(p, null), r = M.playback(p, none), a = r.at(r.from + (r.to - r.from) * 0.5), old = M.parse(path());
    return M.playback(old, M.eventsOf(old, null)) === null && a.path.panels[0].pieces.length === 1 && a.path.panels[1].pieces.length === 0 && a.path.panels[1].start === null && a.now.panel === 0 && a.now.known === false && r.at(r.to).now.panel === 1;
  });
})(window.PantheonTest);
