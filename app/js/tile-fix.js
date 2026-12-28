// Correcting map tiles: the tab "Correct tiles" of Daedalus (2026-12-27; "There needs to be a page I can directly edit the
// map tiles", "see how the tile reader identifies tile borders and correct bad assumptions", "tiles get a special status when
// they're human reviewed for correct borders and doors"). In the maintainer's development build alone: the helper answers { off: true }
// elsewhere, and the tab is not there.
// A map of one of the newest missions, or one tile of the library, with its rooms in colours and its borders as bars. A click
// on a border says why the reader put it there; tiles are joined, split, given another border or other doors, and marked as
// reviewed. Each change is made at once by the helper (/api/tiles/fix, helper/PantheonTileFix.cs) and can be undone.
// What makes it quick (helper/PantheonTileReview.cs): a queue that asks one thing at a time, the least sure first; faint
// numbered lines where a border could be instead; drawn lines that stick to the walls; the player's path on the map; one
// tile as several missions drew it, laid over each other; and how often the reader was right by itself.
// What happens in a tile (its tags) has a card of its own: tile-tags.js.
// Rules: engine/tile-fix.js. Uses the page's shared helpers (el, api) and tiles.js.
'use strict';

const tileFix = { list: null, off: false, asked: null, askAgain: Infinity, map: null, scene: null, cells: null, shade: '', room: 0, border: -1, joined: -1, mode: 'select', points: [], view: null, note: '', busy: false, like: null, pick: null, turn: 0, send: null, sure: false, aside: new Set(), ask: null, suggest: null, snap: true, way: true, out: null, same: null };

// What takes the helper longer than a moment it does beside its other work: it gives a number, and the answer is asked for by it.
async function tileFixApi(path, options) {
  let r = await api(path, options);
  for (let ms = 60; r && r.later; ms = Math.min(500, ms * 1.5)) { await new Promise(done => setTimeout(done, ms)); r = await api('/api/tiles/fix?later=' + r.later); }
  return r;
}
function tileFixLoad(again) {
  if (tileFix.asked && !again && Date.now() > tileFix.askAgain) tileFix.asked = null;   // (without an answer: asked again after a minute)
  if (tileFix.asked && !again) return tileFix.asked;
  tileFix.askAgain = Infinity;
  tileFix.asked = tileFixApi('/api/tiles/fix').then(r => { tileFix.off = !!r.off; tileFix.list = r.off ? null : r; return true; }, () => { tileFix.askAgain = Date.now() + 60000; return false; });
  return tileFix.asked;
}
function tileFixReviewed(ref) { return !!(tileFix.list && tileFix.list.reviewed.includes(ref)); }

// The review queue: one thing after another, each shown on its map with what it is about chosen.
async function tileFixAsk(item) {
  if (!item) { tileFix.ask = { kind: 'end' }; tileFixDraw(); return; }
  await tileFixOpen(item.map || 'tile:' + item.tile); const s = tileFix.scene; if (!s) return; tileFix.ask = item;
  let at = null;
  if (item.kind === 'tile') { tileFix.room = Number(Object.keys(s.tiles).find(r => s.tiles[r] === item.tile) || 0); at = tileFixBox(tileFix.room); }
  else { tileFix[item.kind] = item.n; const b = (item.kind === 'border' ? s.borders : s.joined)[item.n]; if (b) at = { x: b.at[0] - 130, y: b.at[1] - 100, w: 260, h: 200 }; }
  if (at) tileFix.view = PantheonTiles.kept(at, tileFix.whole); tileFixDraw();
}
function tileFixNext() { if (tileFix.ask && tileFix.ask.key) tileFix.aside.add(tileFix.ask.key); return tileFixAsk(PantheonTileFix.nextAsk(tileFix.list.queue, tileFix.aside)); }
// A room's box on the map with some rim.
function tileFixBox(room) {
  const s = tileFix.scene, c = tileFix.cells; let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let i = 0; i < c.length; i++) if (c[i] === room) { const x = i % s.w, y = (i - x) / s.w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0 - 30, y: y0 - 30, w: x1 - x0 + 60, h: y1 - y0 + 60 };
}

async function tileFixOpen(id, keep) {
  const mine = ++tileFix.turn;
  try {
    const s = id ? await tileFixApi('/api/tiles/fix?map=' + encodeURIComponent(id)) : null; if (mine !== tileFix.turn) return;
    tileFix.map = id; tileFix.scene = s; tileFix.cells = s ? PantheonTileFix.cells(s.rooms, s.w, s.h) : null; tileFix.shade = ''; tileFix.out = null; if (!keep) tileFix.ask = null;
    if (!keep || !tileFix.view || !s || tileFix.whole.w !== s.w) { tileFix.whole = s ? { x: 0, y: 0, w: s.w, h: s.h } : null; tileFix.view = tileFix.whole; }
  } catch (e) { if (mine !== tileFix.turn) return; tileFix.scene = null; tileFix.map = null; tileFix.note = 'This map could not be read. Choose another one.'; }
  Object.assign(tileFix, { room: 0, border: -1, joined: -1, mode: 'select', points: [], like: null, pick: null, suggest: null, same: null });
  tileFixDraw();
}

// One change (next: then on to the queue's next question); then the list, the map and the library's tiles are read again.
async function tileFixDo(ask, next) {
  if (tileFix.busy) return; tileFix.busy = true; tileFix.note = 'Changing\u2026'; tileFixDraw();
  let r = null;
  try { r = await tileFixApi('/api/tiles/fix', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ map: tileFix.map || '' }, ask)) }); } catch (e) { r = { problem: 'Nothing was changed: Pantheon could not save it.' }; }
  tileFix.busy = false; tileFix.note = r.problem || r.note || 'Done.';
  if (r.problem) { tileFixDraw(); return; }
  tileFix.sure = false; tileFixSendRead(); await tileFixLoad(true); const to = r.map === null || r.map === undefined ? tileFix.map : r.map;
  if (next) { await tileFixAsk(PantheonTileFix.nextAsk(tileFix.list.queue, tileFix.aside)); tileFix.note = r.note || 'Done.'; tileFixDraw(); loadTiles().then(news => { if (news) redrawTiles(); }); return; }
  if (tileFix.ask) tileFix.ask = { kind: 'done' };
  const known = to && (to.startsWith('tile:') || tileFix.list.maps.some(m => m.id === to));
  await tileFixOpen(known ? to : tileFix.map, true); loadTiles().then(news => { if (news) redrawTiles(); });
}

function tileFixTile(ref) { return (tilesPage.tiles || []).find(t => t.ref === ref) || null; }
function tileFixTitle(ref) {
  const t = tileFixTile(ref); if (!t) return 'Not in the library yet';
  const place = PantheonTiles.placesOf(t)[0], known = PantheonTiles.placeTiles(tilesPage.tiles, place).find(x => x.ref === ref);
  return PantheonTiles.placeTitle(place) + ': ' + (known ? known.title : 'a tile');
}
function tileFixButton(words, act, look) { return el('button', { type: 'button', class: 'btn ' + (look || 'btn-secondary') + ' btn-small', disabled: tileFix.busy ? '' : null, onclick: act }, words); }

// The rooms in colours under the lines, as a picture made once a map.
function tileFixShade(s) {
  if (tileFix.shade) return tileFix.shade;
  const c = document.createElement('canvas'); c.width = s.w; c.height = s.h; const g = c.getContext('2d'), im = g.createImageData(s.w, s.h), tones = new Map();
  for (let i = 0; i < tileFix.cells.length; i++) {
    const r = tileFix.cells[i]; if (!r) continue;
    if (!tones.has(r)) { const h = PantheonTileFix.hue(r) / 60, x = v => { const k = (v + h * 2) % 12; return Math.round(255 * (0.6 - 0.32 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; tones.set(r, tileFixReviewed(s.tiles[r]) ? [90, 200, 140] : [x(0), x(8), x(4)]); }
    const t = tones.get(r); im.data[4 * i] = t[0]; im.data[4 * i + 1] = t[1]; im.data[4 * i + 2] = t[2]; im.data[4 * i + 3] = 90;
  }
  g.putImageData(im, 0, 0); tileFix.shade = c.toDataURL('image/png'); return tileFix.shade;
}

// Where else a border could be: asked once for what is chosen (a border's two tiles, or one tile).
function tileFixSuggested(s) {
  const b = s.borders[tileFix.border], j = s.joined[tileFix.joined], two = b && b.a > 0 && b.b > 0, a = two ? b.a : j ? j.room : b ? 0 : tileFix.room;
  if (!a || tileFix.same || s.id.split(':').length === 5 || tileFixReviewed(s.tiles[a]) || (two && tileFixReviewed(s.tiles[b.b]))) return null;
  const key = s.id + ' ' + a + ',' + (two ? b.b : 0); if (tileFix.suggest && tileFix.suggest.key === key) return tileFix.suggest;
  const mine = tileFix.suggest = { key, a, b: two ? b.b : 0, lines: [] };
  tileFixApi('/api/tiles/fix?map=' + encodeURIComponent(s.id) + '&suggest=' + encodeURIComponent(a + ',' + mine.b)).then(r => { mine.lines = r.suggest || []; if (mine.lines.length && tileFix.suggest === mine) tileFixDraw(); }, () => {});   // (without them the page works as well)
  return mine;
}
function tileFixTake(g, line) { tileFixDo(Object.assign(g.b ? { do: 'move', a: g.a, b: g.b } : { do: 'split', a: g.a }, { points: line.slice(0, 4) })); }
// The drawn line as it will be sent: its ends on the walls, unless the player switched that off.
function tileFixLine() {
  const s = tileFix.scene, F = PantheonTileFix; if (!tileFix.snap || !s || tileFix.points.length < 2) return tileFix.points;
  if (!tileFix.out) tileFix.out = F.outside(tileFix.cells, s.w, s.h);
  const lines = tileFix.mode === 'door' ? [] : s.joined.map(j => F.ends(j.at, 0)).concat(tileFix.suggest ? tileFix.suggest.lines.map(l => [[l[0], l[1]], [l[2], l[3]]]) : []);
  return F.snapped(tileFix.points, tileFix.out, s.w, s.h, lines);
}

function tileFixMode(mode) { tileFix.mode = mode; tileFix.points = []; tileFix.note = ''; tileFixDraw(); }
const TILE_FIX_SAY = {
  split: 'Click where the border begins, then where it ends. Click more points for a bent line.',
  move: 'Draw the border where it belongs: click where it begins, then where it ends.',
  door: 'Click the two sides of the opening.',
  join: 'Click the tile that belongs to the chosen one.'
};

function tileFixStage(s) {
  const F = PantheonTileFix, svg = tileSvg('svg', { class: 'tile-big tile-fix-map tile-fix-' + tileFix.mode, role: 'group', 'aria-label': 'Map with its tiles and borders', preserveAspectRatio: 'xMidYMid meet' });
  const look = v => { tileFix.view = v; svg.setAttribute('viewBox', [v.x, v.y, v.w, v.h].join(' ')); svg.style.setProperty('--word', Math.max(v.w / 890, v.h / 700) * 14 + 'px'); }; look(tileFix.view);   // (the words stay as large however close one looks)
  svg.append(tileSvg('image', { href: tileFixShade(s), width: s.w, height: s.h }), tileSvg('image', { href: s.picture, width: s.w, height: s.h }));
  for (const r of F.rooms(tileFix.cells, s.w)) if (tileFixReviewed(s.tiles[r.room]) || r.room === tileFix.room) { const t = tileSvg('text', { x: r.x, y: r.y, class: 'tile-fix-word' + (r.room === tileFix.room ? ' on' : '') }); t.textContent = r.room === tileFix.room ? 'Chosen' : '\u2713 Reviewed'; svg.append(t); }
  if (tileFix.way) for (const r of s.way) { const p = []; for (let i = 0; i + 1 < r.length; i += 2) p.push(r[i] + ',' + r[i + 1]); svg.append(tileSvg('polyline', { class: 'tile-fix-way', points: p.join(' ') })); }
  const bar = (at, css, label, act) => {
    const [a, b] = F.ends(at, 3), set = { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
    const g = tileSvg('g', { class: 'tile-fix-bar ' + css, role: 'button', tabindex: '0', 'aria-label': label }); g.append(tileSvg('line', Object.assign({ class: 'tile-fix-hit' }, set)), tileSvg('line', Object.assign({ class: 'tile-fix-line' }, set)));
    g.addEventListener('click', e => { if (tileFix.mode === 'select') { e.stopPropagation(); act(); } }); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } }); svg.append(g);
  };
  const choose = set => { Object.assign(tileFix, { room: 0, border: -1, joined: -1, like: null, pick: null, note: '' }, set); tileFixDraw(); };
  s.joined.forEach((j, n) => { if (j.room) bar(j.at, 'joined' + (n === tileFix.joined ? ' on' : ''), 'Two rooms the reader took for one', () => choose({ joined: n })); });
  s.borders.forEach((b, n) => bar(b.at, (b.sure || b.hand ? 'sure' : 'unsure') + (n === tileFix.border ? ' on' : ''), F.borderTitle(b), () => choose({ border: n })));
  const guess = tileFixSuggested(s);
  if (guess) guess.lines.forEach((l, n) => {
    const at = [(l[0] + l[2]) / 2, (l[1] + l[3]) / 2, Math.atan2(l[3] - l[1], l[2] - l[0]) * 180 / Math.PI, Math.hypot(l[2] - l[0], l[3] - l[1])]; bar(at, 'guess', 'Suggested border ' + (n + 1) + ': put it here', () => tileFixTake(guess, l));
    const t = tileSvg('text', { x: at[0], y: Math.min(l[1], l[3]) - 6, class: 'tile-fix-word guess' }); t.textContent = String(n + 1); svg.append(t);
  });
  svg.append(...tileTagsStage(s)); const drawn = tileFixLine();
  if (drawn.length) { svg.append(tileSvg('polyline', { class: 'tile-fix-drawn', points: drawn.map(p => p.join(',')).join(' ') })); for (const p of drawn) svg.append(tileSvg('circle', { class: 'tile-fix-dot', cx: p[0], cy: p[1], r: 4 })); }
  const place = e => { const r = svg.getBoundingClientRect(), p = tilePoint(svg, tileFix.view, e.clientX - r.left, e.clientY - r.top); return [tileFix.view.x + p.x * tileFix.view.w, tileFix.view.y + p.y * tileFix.view.h, p]; };
  svg.addEventListener('wheel', e => { e.preventDefault(); const p = place(e)[2]; look(PantheonTiles.zoomed(tileFix.view, tileFix.whole, Math.pow(1.0015, -e.deltaY), p.x, p.y)); }, { passive: false });
  let drag = null, moved = false;
  svg.addEventListener('pointerdown', e => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, view: tileFix.view }; moved = false; } });
  svg.addEventListener('pointermove', e => { if (!drag || !(e.buttons & 1)) return; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) moved = true; if (moved) { const k = tileCell(svg, tileFix.view); look(PantheonTiles.kept(Object.assign({}, tileFix.view, { x: drag.view.x - (e.clientX - drag.x) * k, y: drag.view.y - (e.clientY - drag.y) * k }), tileFix.whole)); } });
  svg.addEventListener('pointerup', () => { drag = null; });
  svg.addEventListener('click', e => {
    if (moved || tileFix.busy) return; const [x, y] = place(e), room = tileFix.cells[Math.min(s.h - 1, Math.max(0, Math.floor(y))) * s.w + Math.min(s.w - 1, Math.max(0, Math.floor(x)))];
    if (tileFix.mode === 'spot') { tileTagsPlace(s, x, y); return; }
    if (tileFix.mode === 'select') { tileTags.on = null; choose({ room }); return; }
    if (tileFix.mode === 'join') { if (room && room !== tileFix.room) tileFixDo({ do: 'join', a: tileFix.room, b: room }); return; }
    if (tileFix.mode === 'door' && tileFix.points.length >= 2) tileFix.points = [];
    tileFix.points = tileFix.points.concat([[x, y]]); tileFixDraw();
  });
  return svg;
}

// What of the drawn line is sent: the map's own cells, for a door those of the tile's own drawing.
function tileFixSend(s) {
  const p = PantheonTileFix.sent(tileFixLine()); if (!p) return;
  if (tileFix.mode === 'split') tileFixDo({ do: 'split', a: tileFix.room, points: p });
  else if (tileFix.mode === 'move') { const b = s.borders[tileFix.border]; tileFixDo({ do: 'move', a: b.a, b: b.b, points: p }); }
  else if (tileFix.mode === 'door') { const t = tileFixTile(s.tiles[tileFix.room]), at = tileFixCorner(s, t); if (t) tileFixDo({ do: 'door', tile: t.ref, on: true, points: p.map((v, i) => v - at[i % 2]) }); }
}
// Where a tile's own drawing lies on a map of that tile alone (its doors are the same in both).
function tileFixCorner(s, t) { return t ? [(s.w - t.w) / 2, (s.h - t.h) / 2] : [0, 0]; }

function tileFixSide(s) {
  const F = PantheonTileFix, alone = s.id.startsWith('tile:'), out = [], card = (title, ...parts) => el('section', { class: 'card tile-fix-card' }, el('h3', {}, title), ...parts);
  if (tileFix.same) return [tileFixSameCard(card)];
  if (tileFix.mode === 'spot') return [tileTagsPutCard()];
  if (tileFix.mode !== 'select') {
    const ready = !!PantheonTileFix.sent(tileFix.points), words = { split: 'Split along this line', move: 'Move the border here', door: 'Put a door here' }[tileFix.mode];
    out.push(card({ split: 'Split a tile', move: 'Move a border', door: 'Add a door', join: 'Join two tiles' }[tileFix.mode], el('p', {}, TILE_FIX_SAY[tileFix.mode]), words ? tileFixTick('Stick to the nearest wall or doorway', tileFix.snap, on => { tileFix.snap = on; tileFixDraw(); }) : null,
      el('div', { class: 'row-actions' }, words && ready ? tileFixButton(words, () => tileFixSend(s), 'btn-main') : null, tileFix.points.length ? tileFixButton('Draw again', () => tileFixMode(tileFix.mode)) : null, tileFixButton('Cancel', () => tileFixMode('select')))));
    return out;
  }
  if (tileFix.pick) { out.push(tileFixPick(s)); return out; }
  if (s.id.split(':').length === 5) return [card('Two tiles laid together', el('p', {}, 'If the lines run on from one into the other, they are one tile. Nothing changes until you join them.'))];
  const b = s.borders[tileFix.border], j = s.joined[tileFix.joined];
  if (b) {
    const two = b.a > 0 && b.b > 0, ref = s.tiles[b.a || b.b];
    out.push(card(alone && !two ? 'A door of this tile' : F.borderTitle(b),
      two && !alone ? el('ul', { class: 'tile-fix-why' }, ...F.reasons(b, s.doorMost).map(w => el('li', {}, w.text, el('b', { class: w.good ? 'good' : 'not' }, w.answer)))) : null,
      el('div', { class: 'row-actions' },
        two && !b.sure && !alone ? tileFixButton('A tile ends here', () => tileFixDo({ do: 'keep', a: b.a, b: b.b }, tileFixAsks('border')), 'btn-main') : null,
        two ? tileFixButton(b.sure ? 'Wrong: join these two' : 'One tile: join these two', () => tileFixDo({ do: 'join', a: b.a, b: b.b }, !b.sure && tileFixAsks('border')), b.sure ? 'btn-main' : '') : null, two ? tileFixButton('Move this border', () => tileFixMode('move')) : null,
        alone && !two ? tileFixButton('Wrong: no door here', () => { const at = tileFixCorner(s, tileFixTile(ref)); tileFixDo({ do: 'door', tile: ref, on: false, points: [b.at[0] - at[0], b.at[1] - at[1]] }); }, 'btn-main') : null,
        alone && !two ? tileFixButton('The tile goes on here', () => { tileFix.pick = { door: tileFix.border, ref, at: null }; tileFixDraw(); }) : null)));
    if (two && !alone) out.push(tileFixLikeCard(card, s, tileFix.border));
  } else if (j) {
    out.push(card('The reader made this one tile', el('p', {}, F.joinedWhy(j)), el('div', { class: 'row-actions' }, j.hand ? el('span', { class: 'tile-fix-good' }, '\u2713 You agreed') : tileFixButton('Looks right', () => tileFixDo({ do: 'pass', a: tileFix.joined }, tileFixAsks('joined'))), tileFixButton('Wrong: split here', () => tileFixDo({ do: 'split', a: j.room, points: F.sent(F.ends(j.at, 0)) }), 'btn-main'), tileFixButton('Draw the border myself', () => { tileFix.room = j.room; tileFixMode('split'); }))));
    out.push(tileFixLikeCard(card, s, -1 - tileFix.joined));
  }
  const room = tileFix.room || (alone && !b ? 1 : 0);
  if (room) {
    const ref = s.tiles[room], t = tileFixTile(ref), good = tileFixReviewed(ref); if (!tileFix.room) tileFix.room = room;
    out.push(card(tileFixTitle(ref), el('p', { class: 'dim' }, t ? tileFacts(t) : 'The mission did not show this tile whole, so the library does not have it. You can still correct its borders on this map.'),
      el('div', { class: 'row-actions' }, tileFixButton('Split', () => tileFixMode('split')), F.rooms(tileFix.cells, s.w).length > 1 ? tileFixButton('Join with another', () => tileFixMode('join')) : null, t && alone && !s.id.includes(':', 5) ? tileFixButton('Add a door', () => tileFixMode('door')) : null, t && !alone ? tileFixButton('Doors of this tile', () => tileFixOpen('tile:' + ref)) : null),
      t ? el('div', { class: 'row-actions' }, good ? el('span', { class: 'tile-fix-good' }, '\u2713 Reviewed') : null, good ? tileFixButton('Take back', () => tileFixDo({ do: 'review', tile: ref, on: false })) : tileFixButton('\u2713 Borders and doors are right', () => tileFixDo({ do: 'review', tile: ref, on: true }, tileFixAsks('tile')), 'btn-main'), tileFixButton('Compare missions', () => tileFixSame(ref))) : null,
      good ? el('p', { class: 'dim' }, 'Missions still sharpen its lines. Its borders and doors stay as you confirmed them.') : null));
    const tags = tileTagsCard(ref), spot = tileTagsSpotCard(ref); if (spot) out.unshift(spot); if (tags) out.push(tags);
  }
  const g = tileFix.suggest; if (g && g.lines.length && (b || j || room)) out.splice(1, 0, card('Suggested borders', el('p', { class: 'dim' }, 'The faint numbered lines are the best other places for a border. Click one to put it there.')));
  if (!out.length) out.push(card('Choose something on the map', el('p', {}, 'Click a bar to see why the reader ended a tile there. Click a dotted line to see where it took two rooms for one. Click a tile to split, join or review it.')));
  return out;
}

function tileFixTick(words, on, act, off) { const box = el('input', { type: 'checkbox', disabled: off ? '' : null, onchange: () => act(box.checked) }); box.checked = on; return el('label', { class: 'tile-fix-tick' }, box, ' ' + words); }
function tileFixAsks(kind) { return !!tileFix.ask && tileFix.ask.kind === kind; }
// The queue's bar: what is asked and why, the answers, and the way on.
function tileFixQueue(s) {
  const F = PantheonTileFix, l = tileFix.list, a = tileFix.ask, stop = () => { tileFix.ask = null; tileFixDraw(); };
  if (!a) return l.waiting ? el('div', { class: 'tile-fix-bar-top' }, el('span', {}, PantheonFormat.plural(l.waiting, 'thing') + ' to look at, the least sure and most walked first.'), tileFixButton('Start reviewing', () => { tileFix.aside.clear(); tileFixAsk(F.nextAsk(l.queue, tileFix.aside)); }, 'btn-main')) : null;
  if (a.kind === 'end') return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, tileFix.aside.size ? 'That was the last one. ' + PantheonFormat.plural(tileFix.aside.size, 'thing') + ' you went past ' + (tileFix.aside.size === 1 ? 'waits' : 'wait') + ' for another time.' : 'Everything is reviewed.'), tileFixButton('Close', stop));
  if (a.kind === 'done') return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, 'Corrected. ' + PantheonFormat.plural(l.waiting, 'thing') + ' left.'), tileFixButton('Next', tileFixNext, 'btn-main'), tileFixButton('Stop', stop));
  const b = s && s.borders[a.n], room = tileFix.room, answer = a.kind === 'border' ? (b ? [tileFixButton('Yes, it ends here', () => tileFixDo({ do: 'keep', a: b.a, b: b.b }, true), 'btn-main'), tileFixButton('No, one tile', () => tileFixDo({ do: 'join', a: b.a, b: b.b }, true))] : [])
    : a.kind === 'joined' ? [tileFixButton('Looks right', () => tileFixDo({ do: 'pass', a: a.n }, true), 'btn-main')] : [tileFixButton('Looks right', () => tileFixDo({ do: 'review', tile: a.tile, on: true }, true), 'btn-main')];
  return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, el('b', {}, F.asked(a)), ' ' + F.askedWhy(a) + (F.askedWhy(a) ? '. ' : '') + PantheonFormat.plural(l.waiting, 'thing') + ' left.'), ...answer, tileFixButton('Next', tileFixNext), tileFixButton('Stop', stop));
}

// One tile as the kept missions drew it, laid over each other in colours.
async function tileFixSame(ref) {
  const mine = tileFix.same = { ref, wait: true, layers: [], hidden: new Set() }; tileFixDraw();
  try { Object.assign(mine, await tileFixApi('/api/tiles/fix?same=' + encodeURIComponent(ref))); } catch (e) { mine.failed = true; } mine.wait = false; if (tileFix.same === mine) tileFixDraw();
}
function tileFixSameStage(m) {
  const svg = tileSvg('svg', { class: 'tile-big tile-fix-map', role: 'img', 'aria-label': 'The same tile from ' + PantheonFormat.plural(m.layers.length, 'mission'), preserveAspectRatio: 'xMidYMid meet', viewBox: [0, 0, m.w || 100, m.h || 100].join(' ') });
  m.layers.forEach((l, n) => {
    if (m.hidden.has(n)) return; const f = tileSvg('filter', { id: 'tileTone' + n, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' }); f.append(tileSvg('feFlood', { 'flood-color': PantheonTileFix.tone(n) }), tileSvg('feComposite', { in2: 'SourceGraphic', operator: 'in' }));
    svg.append(f, tileSvg('image', { href: l.picture, width: m.w, height: m.h, filter: 'url(#tileTone' + n + ')', class: 'tile-fix-layer' }));
  });
  return svg;
}
function tileFixSameCard(card) {
  const F = PantheonTileFix, m = tileFix.same, back = tileFixButton('Back', () => { tileFix.same = null; tileFixDraw(); });
  if (m.wait) return card('The same tile in each mission', el('p', { role: 'status' }, 'Looking\u2026'), back);
  if (m.failed) return card('The same tile in each mission', el('p', {}, 'The kept maps could not be read. Try again later.'), back);
  const open = async l => { await tileFixOpen(l.map); if (!tileFix.scene) return; tileFix.room = l.room; const at = tileFixBox(l.room); if (at) tileFix.view = PantheonTiles.kept(at, tileFix.whole); tileFixDraw(); };
  return card('The same tile in each mission', el('p', {}, F.sameWords(m.layers)), m.layers.length > 1 ? el('p', { class: 'dim' }, 'Each mission has its colour. Where the lines lie on each other they turn white.') : null,
    el('ul', { class: 'tile-fix-why' }, ...m.layers.map((l, n) => {
      const t = tileFixTick(l.place || 'Place not known', !m.hidden.has(n), on => { if (on) m.hidden.delete(n); else m.hidden.add(n); tileFixDraw(); }); t.style.color = F.tone(n);
      return el('li', {}, el('span', {}, t, el('span', { class: 'dim' }, ' ' + tileFixDay(l.map))), el('b', { class: l.cut === 'same' && l.agree >= 0.85 ? 'good' : 'not' }, l.cut === 'same' ? PantheonFormat.num(Math.round(100 * l.agree)) + '% of the lines' : 'cut differently'), tileFixButton('Open', () => open(l)));
    })), back);
}
function tileFixDay(id) { const d = new Date(Number(id)); return isNaN(d) ? '' : d.toLocaleString(PantheonFormat.locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }

// A bar for each mission: of all, how many.
function tileFixBars(missions, of, word) {
  return el('div', { class: 'tile-fix-trend', role: 'img', 'aria-label': 'By mission, oldest first: ' + missions.map(m => of(m) + ' of ' + m.all).join(', ') }, ...missions.map(m => { const b = el('span', { title: (m.at ? tileFixDay(m.at) + ': ' : '') + of(m) + ' of ' + m.all + ' ' + word }); b.style.height = Math.max(6, Math.round(100 * of(m) / m.all)) + '%'; return b; }));
}

// How often the reader was right by itself, as judged by the player's own answers.
function tileFixScore() {
  const l = tileFix.list, s = PantheonTileFix.score(l.score), m = PantheonTileFix.met(l.met); if (!l.score) return null;
  return el('section', { class: 'card tile-fix-card tile-fix-score' }, el('h3', {}, 'The reader\u2019s score' + (s.share === null ? '' : ': ' + PantheonFormat.num(s.share) + '%')), el('p', {}, s.words + (l.score.again ? ' ' + PantheonFormat.plural(l.score.again, 'time') + ' a later mission was put right by a correction you had made.' : '')),
    s.missions.length > 1 ? tileFixBars(s.missions, m => m.right, 'right') : null,
    s.missions.length > 1 ? el('p', { class: 'dim' }, 'One bar for each mission, the oldest on the left. The bars rise as the reader gets better.') : null,
    m.words ? el('h3', {}, 'Rooms known again') : null, m.words ? el('p', {}, m.words) : null,
    m.missions.length > 1 ? tileFixBars(m.missions, m => m.known, 'known') : null, m.missions.length > 1 ? el('p', { class: 'dim' }, 'One bar for each mission, the oldest on the left. A tileset you have not played before starts low.') : null);
}

// Sending the reviewed tiles to every player: what goes and where is said first, and nothing goes without the second press.
async function tileFixSendRead(ask) {
  try { tileFix.send = await tileFixApi('/api/tiles/fix' + (ask ? '' : '?send=1'), ask ? { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{"do":"send"}' } : undefined); }
  catch (e) { if (tileFix.send) tileFix.send = Object.assign({}, tileFix.send, { running: false, problem: 'Pantheon did not answer, so it is not known whether they were sent. Try again.' }); }
  tileFixDraw(); if (tileFix.send && tileFix.send.running && document.getElementById('tileFixBody')) setTimeout(tileFixSendRead, 1000);
}
function tileFixSendCard() {
  const F = PantheonTileFix, s = tileFix.send; if (!s || !s.can) return null; const said = F.sentWords(s), some = s.tiles || s.tagged || s.retired, sure = on => { tileFix.sure = on; tileFixDraw(); };
  return el('section', { class: 'card tile-fix-card tile-fix-send' }, el('h3', {}, 'Send my reviewed tiles'), el('p', {}, F.sendWords(s, tileFix.list.reviewed.length)),
    tileFix.sure ? el('p', {}, 'They go to Pantheon\u2019s public page on GitHub, where anyone can see them, and stay in its history. Only the tiles\u2019 lines, doors and names go, and the tags you confirmed or called wrong: no counts of your missions and no dates. GitHub shows which of its accounts sent them.') : null,
    said ? el('p', { role: 'status', class: said.ok ? 'tile-fix-good' : 'tile-fix-bad' }, said.words) : null,
    some && !s.running ? el('div', { class: 'row-actions' }, ...(tileFix.sure ? [tileFixButton('Send them', () => { tileFix.sure = false; tileFix.send = Object.assign({}, s, { running: true }); tileFixDraw(); tileFixSendRead(true); }, 'btn-main'), tileFixButton('Cancel', () => sure(false))] : [tileFixButton('Send\u2026', () => sure(true))])) : null);
}

// The kept maps' other places that look the same: looked for on a click, each opened to be judged by itself.
function tileFixLikeCard(card, s, of) {
  const l = tileFix.like;
  if (!l || l.of !== of) return card('The same guess elsewhere', el('p', { class: 'dim' }, 'Look for places like this one on the other kept maps.'), tileFixButton('Look for them', async () => {
    tileFix.like = { of, wait: true, all: [] }; tileFixDraw(); const mine = tileFix.like;
    try { mine.all = (await tileFixApi('/api/tiles/fix?map=' + encodeURIComponent(s.id) + '&like=' + of)).like.map(PantheonTileFix.like).filter(Boolean); } catch (e) { mine.failed = true; } mine.wait = false; if (tileFix.like === mine) tileFixDraw();
  }));
  if (l.wait) return card('The same guess elsewhere', el('p', { role: 'status' }, 'Looking\u2026'));
  if (l.failed) return card('The same guess elsewhere', el('p', {}, 'The other maps could not be read. Try again later.'));
  if (!l.all.length) return card('The same guess elsewhere', el('p', {}, 'No other kept map has a place like this one.'));
  const name = m => { const i = tileFix.list.maps.findIndex(x => x.id === m); return i < 0 ? 'A map' : PantheonTileFix.mapTitle(tileFix.list.maps[i], i); };
  return card('The same guess elsewhere', el('p', { class: 'dim' }, PantheonFormat.plural(l.all.length, 'place') + ' like this one. Nothing changes until you open one and correct it. A real door can look the same.'),
    el('div', { class: 'row-actions' }, ...l.all.map((x, n) => tileFixButton((n + 1) + '. ' + name(x.map), async () => { await tileFixOpen(x.map); if (of < 0) tileFix.joined = x.n; else tileFix.border = x.n; tileFixDraw(); }))));
}

// Which other tile of the library goes on at a door: chosen from the place's tiles, laid there by each of its doors in turn.
function tileFixPick(s) {
  const p = tileFix.pick, me = tileFixTile(p.ref), place = me ? PantheonTiles.placesOf(me)[0] : '', pictures = tilePictures(place), coming = tilesPage.pictures.get(place);
  if (coming instanceof Promise) coming.then(() => { if (tileFix.pick === p) tileFixDraw(); });
  const lay = async (ref, n) => { await tileFixOpen('tile:' + p.ref + ':' + p.door + ':' + ref + ':' + n); };
  const others = me ? PantheonTiles.placeTiles(tilesPage.tiles, place).filter(t => t.ref !== p.ref && (t.doors || []).length) : [];
  return el('section', { class: 'card tile-fix-card' }, el('h3', {}, 'Which tile belongs here?'), el('p', { class: 'dim' }, 'Choose the other half. You see the two together before anything changes.'), tileFixButton('Cancel', () => { tileFix.pick = null; tileFixDraw(); }),
    el('div', { class: 'tile-fix-choose' }, ...others.map(t => el('button', { type: 'button', class: 'tile-card', onclick: () => lay(t.ref, 0) }, tileDrawing(t, pictures[t.ref]), el('span', { class: 'tile-name' }, t.title)))));
}
// Two library tiles laid together: by another door, or joined.
function tileFixPair(s) {
  const q = s.id.split(':'); if (q.length !== 5) return null; const t = tileFixTile(q[3]), many = t ? t.doors.length : 1;
  return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, 'Do these two make one tile?'), tileFixButton('Yes, join them', () => tileFixDo({ do: 'join', a: 1, b: 2 }), 'btn-main'), many > 1 ? tileFixButton('Try its next door', () => tileFixOpen(['tile', q[1], q[2], q[3], (Number(q[4]) + 1) % many].join(':'))) : null, tileFixButton('Back', () => tileFixOpen('tile:' + q[1])));
}

function tileFixOdd() {
  const o = tileFix.list.odd[0]; if (!o) return null; const more = tileFix.list.odd.length - 1;
  return el('div', { class: 'tile-fix-notice', role: 'status' }, el('span', {}, (o.door ? 'A mission showed a door on a tile you reviewed that your version does not have' : 'A mission showed another edge for a tile you reviewed') + ' (' + tileFixTitle(o.ref) + '). Your version was kept.' + (more ? ' ' + PantheonFormat.plural(more, 'more question') + '.' : '')),
    tileFixButton('Show the tile', () => tileFixOpen('tile:' + o.ref)), o.door ? tileFixButton('Add the door', () => tileFixDo({ do: 'odd', a: o.a, on: true })) : tileFixButton('Let missions change it', () => tileFixDo({ do: 'odd', a: o.a, on: true })), tileFixButton('Keep mine', () => tileFixDo({ do: 'odd', a: o.a, on: false })));
}

function tileFixBody() {
  const l = tileFix.list, s = tileFix.scene; if (!l) return [el('p', {}, 'Reading\u2026')];
  const maps = l.maps.map((m, i) => el('button', { type: 'button', 'aria-pressed': String(m.id === tileFix.map), class: 'btn btn-secondary btn-small' + (m.id === tileFix.map ? ' active' : ''), onclick: () => { tileFix.note = ''; tileFixOpen(m.id); } }, PantheonTileFix.mapTitle(m, i) + ' (' + PantheonTileFix.mapFacts(m) + ')'));
  return [tileFixOdd(),
    maps.length ? el('div', { class: 'tile-sets' }, ...maps) : el('p', {}, 'No mission map is kept yet. The next mission with Movement trail on the map brings one. Until then you can correct a single tile: open it under All tiles and press Correct this tile.'),
    el('div', { class: 'row-actions' }, el('button', { type: 'button', class: 'btn btn-secondary btn-small', disabled: !l.undo || tileFix.busy ? '' : null, title: l.undo || '', onclick: () => tileFixDo({ do: 'undo' }) }, 'Undo'), el('button', { type: 'button', class: 'btn btn-secondary btn-small', disabled: !l.redo || tileFix.busy ? '' : null, title: l.redo || '', onclick: () => tileFixDo({ do: 'redo' }) }, 'Do again'),
      s ? tileFixButton('Whole map', () => { tileFix.view = tileFix.whole; tileFixDraw(); }) : null, s && !s.id.startsWith('tile:') ? tileFixTick(s.way.length ? 'My path' : 'My path (not kept for this mission)', tileFix.way && s.way.length > 0, on => { tileFix.way = on; tileFixDraw(); }, !s.way.length) : null, el('span', { class: 'dim', role: 'status' }, tileFix.note)),
    tileFixQueue(s), tileFix.ask ? null : tileTagsReading(), tileFix.ask ? null : tileTagsWaiting(), s ? tileFixPair(s) : null,
    s ? el('div', { class: 'tile-fix' }, el('div', {}, tileFix.same ? tileFixSameStage(tileFix.same) : tileFixStage(s), tileFix.same ? null : el('p', { class: 'tile-fix-key dim' }, el('span', { class: 'sure' }, 'Border'), el('span', { class: 'unsure' }, 'Reader not sure'), el('span', { class: 'joined' }, 'Taken for one tile'), el('span', { class: 'guess' }, 'Suggested'), el('span', { class: 'good' }, 'Reviewed tile'), s.way.length ? el('span', { class: 'way' }, 'Your path') : null)), el('div', { class: 'tile-fix-side' }, ...tileFixSide(s))) : null,
    tileFixScore(), tileFixSendCard()
  ].filter(Boolean);
}
function tileFixDraw() { const box = document.getElementById('tileFixBody'); if (!box) return;
  const held = box.contains(document.activeElement) && document.activeElement.closest('.tile-fix-bar'); box.replaceChildren(...tileFixBody());
  if (held) { const on = box.querySelector('.tile-fix-bar.on'); if (on) on.focus({ preventScroll: true }); }   // (chosen with the keyboard: it goes on from there)
}
function renderTileFix() {
  tileFix.sure = false; tileFixLoad(true).then(() => { if (tileFix.list) { tileFixSendRead(); tileTagsRead(false); } if (!tileFix.map && tileFix.list && tileFix.list.maps.length) return tileFixOpen(tileFix.list.maps[0].id); tileFixDraw(); });
  return el('div', { id: 'tileFixBody' }, ...tileFixBody());
}
