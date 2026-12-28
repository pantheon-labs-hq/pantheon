// The tiles page, Daedalus. Asked: "I want you to start learning what each tile looks like, where it connects to other
// tiles, etc." and "We want high-fidelity tiles, so we need to iterate samples until it's crisp".
// It shows the tile library, one place (planet) at a time: each tile's drawing as sharp as the missions made it, its known doors,
// and its name once the game's log has told it. The library learns by itself after each mission
// (helper/PantheonTileLib.cs): /api/tiles (every tile's facts; with ?since= only when it changed), /api/tiles/pictures?place= (a place's drawings).
// While it is open the page looks every few seconds whether a mission changed the library, and shows what is new by itself.
// A click on a tile opens it large (tileOpen), its lines drawn as curves that stay sharp however close you look.
// (2026-12-27) Rooms the player hasn't mapped come from the common tiles (helper/Pantheon.TileSync.psm1): the tile has
// "common", how many networks agreed on it, and "reviewed", that Pantheon's maker checked it. The card says so.
// Pure rules: engine/tiles.js. Uses the page's shared helpers (el, api).
'use strict';

const tilesPage = { tiles: null, loading: null, problem: '', place: null, pictures: new Map(), older: new Map(), at: 0, stamp: '', timer: null, large: null, fails: 0 };   // pictures: place -> { ref: address } or a promise of it; older: those from before the library changed, shown until the new ones are there; at: the last read; stamp: the library read; large: tells the big view of a change
const TILES_LEAST = 160;     // cells: a smaller tile is not blown up past this
const TILES_AGAIN = 5000;    // ms: how often an open page asks whether the library changed

// Reads the library when it changed since the last read; true when there is something new to show.
async function loadTiles() {
  if (tilesPage.loading) return tilesPage.loading;
  tilesPage.loading = (async () => {
    try {
      const was = tilesPage.problem, r = await api('/api/tiles' + (tilesPage.tiles && tilesPage.stamp ? '?since=' + encodeURIComponent(tilesPage.stamp) : ''));
      tilesPage.problem = ''; tilesPage.fails = 0;
      if (r.same) return !!was;
      for (const [place, p] of tilesPage.pictures) if (!(p instanceof Promise)) tilesPage.older.set(place, p);
      tilesPage.pictures.clear();   // a mission made some sharper
      tilesPage.tiles = r.tiles || []; tilesPage.stamp = r.stamp || ''; tileTagsCommon(r);
      await tileTagsLoad();   // (what happens in them, learned with the library: tile-tags.js)
      return true;
    } catch (e) {
      tilesPage.fails++;
      // Tiles already on the page stay there: the helper may only be busy, and it is asked again soon.
      if (!tilesPage.tiles && !tilesPage.problem) { tilesPage.problem = 'Pantheon could not read its tile library.'; return true; }
      return false;
    }
    finally { tilesPage.loading = null; tilesPage.at = Date.now(); }
  })();
  return tilesPage.loading;
}

// An open page's look at the library, until another page is opened.
function tilesTick() {
  if (document.getElementById('tileFixBody')) return null;   // (the tab Correct tiles: it reads the library after each change)
  if (!document.getElementById('tilesBody')) { if (tilesPage.timer) tilesPage.timer.stop(); tilesPage.timer = null; return null; }
  if (Date.now() - tilesPage.at < Math.min(12, tilesPage.fails * 3) * TILES_AGAIN) return null;   // the helper does not answer: ever less often, a minute at most
  return loadTiles().then(news => { if (news) redrawTiles(); });
}

// A place's drawings: there, or asked for (the page is drawn again when they come; until then the ones from before).
function tilePictures(place) {
  const have = tilesPage.pictures.get(place);
  const older = tilesPage.older.get(place) || {};
  if (have) return have instanceof Promise ? older : have;
  const asked = api('/api/tiles/pictures?place=' + encodeURIComponent(place)).then(r => r.pictures || {}, () => older);
  tilesPage.pictures.set(place, asked);
  asked.then(p => { if (tilesPage.pictures.get(place) === asked) { tilesPage.pictures.set(place, p); tilesPage.older.delete(place); redrawTiles(); if (tilesPage.large) tilesPage.large(place); } });
  return older;
}

function tileSvg(tag, set) { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k of Object.keys(set)) n.setAttribute(k, set[k]); return n; }
function tileDoors(tile) { return (tile.doors || []).map(PantheonTiles.doorLine).filter(Boolean).map(l => tileSvg('line', Object.assign({ class: 'tile-door' }, l))); }

function tileDrawing(tile, picture) {
  const w = Math.max(TILES_LEAST, tile.w), h = Math.max(TILES_LEAST, tile.h);
  const svg = tileSvg('svg', { viewBox: [(tile.w - w) / 2, (tile.h - h) / 2, w, h].join(' '), class: 'tile-drawing', role: 'img', 'aria-label': tile.title });
  if (picture) svg.appendChild(tileSvg('image', { href: picture, width: tile.w, height: tile.h }));
  svg.append(...tileDoors(tile));
  return svg;
}

function tileFacts(tile) {
  const doors = PantheonFormat.plural((tile.doors || []).length, 'known door');
  if (PantheonTiles.isCommon(tile)) return [tileTagsShape(tile), doors, PantheonTiles.commonFrom(tile)].filter(Boolean).join(' \u00b7 ');
  return [tileTagsShape(tile), doors, 'seen in ' + PantheonFormat.plural(tile.missions, 'mission'), tile.full ? 'fully scanned' : 'sharpness ' + tile.sharp + '%', tileFixReviewed(tile.ref) ? 'reviewed' : ''].filter(Boolean).join(' \u00b7 ');
}
function tileMaybe(tile) { return 'Could be: ' + PantheonTiles.maybeTitles(tile).join(', '); }

function tileCard(tile, picture) {
  return el('button', { type: 'button', class: 'tile-card tile-is-' + tile.sure, title: 'See it large', onclick: () => tileOpen(tilesPage.place, tile.ref) },
    tileDrawing(tile, picture),
    el('span', { class: 'tile-name' }, tile.title),
    el('span', { class: 'tile-facts' }, tileFacts(tile)), tileTagsNames(tile.ref),
    tile.sure === 'maybe' ? el('span', { class: 'tile-maybe' }, tileMaybe(tile)) : null);
}

// A drawing's opacity, a byte to a cell, or null when its picture can't be read.
async function tileOpacity(tile, picture) {
  if (!picture) return null;
  const img = new Image(); img.src = picture;
  try { await img.decode(); } catch (e) { return null; }
  const c = document.createElement('canvas'); c.width = tile.w; c.height = tile.h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const all = g.getImageData(0, 0, tile.w, tile.h).data, out = new Uint8Array(tile.w * tile.h);
  for (let i = 0; i < out.length; i++) out[i] = all[4 * i + 3];
  return out;
}

// One tile large, over the page: zoomed with the wheel or the buttons, moved by dragging, and the place's other tiles before
// and after it (the arrow keys too). The curves are made here from the drawing the page has already.
function tileOpen(place, ref) {
  let tiles = PantheonTiles.placeTiles(tilesPage.tiles, place), i = tiles.findIndex(t => t.ref === ref); if (i < 0) return;
  let view = null, whole = null, drag = null, asked = 0;
  const title = el('h2', {}), facts = el('p', { class: 'tile-big-facts' }), marks = el('ul', { class: 'tile-tag-list' }), status = el('p', { class: 'dim', role: 'status' });
  const svg = tileSvg('svg', { class: 'tile-big', role: 'img' });
  const look = v => { view = v; svg.setAttribute('viewBox', [v.x, v.y, v.w, v.h].join(' ')); svg.classList.toggle('tile-closer', v.w < whole.w); };
  const zoom = (times, px, py) => look(PantheonTiles.zoomed(view, whole, times, px === undefined ? 0.5 : px, py === undefined ? 0.5 : py));
  const button = (words, label, act) => el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': label, title: label, onclick: act }, words);
  const step = by => { i = (i + by + tiles.length) % tiles.length; show(); };
  const close = () => { tilesPage.large = null; if (dlg.open) dlg.close(); dlg.remove(); };

  // again: the same tile after the library changed, which keeps the part looked at.
  async function show(again) {
    const t = tiles[i], mine = ++asked;
    title.textContent = t.title;
    if (correct) correct.hidden = PantheonTiles.isCommon(t);   // (a room from other players isn't in this PC's library)
    facts.textContent = [place ? 'Seen on ' + PantheonTiles.placesOf(t).join(', ') : '', tileFacts(t), t.sure === 'maybe' ? tileMaybe(t) : ''].filter(Boolean).join(' \u00b7 ');
    marks.replaceChildren(...tileTagsLines(t.ref)); svg.setAttribute('aria-label', t.title);
    if (!again) { whole = { x: 0, y: 0, w: t.w, h: t.h }; look(whole); svg.replaceChildren(); status.textContent = 'Drawing\u2026'; }
    const pictures = await (tilesPage.pictures.get(place) || {}), opacity = await tileOpacity(t, pictures[t.ref]);
    if (mine !== asked) return;   // (another tile was asked for meanwhile)
    if (!opacity) { status.textContent = 'This tile\u2019s drawing could not be read. Close this and open it again.'; return; }
    const closer = again && view.w < whole.w;
    whole = PantheonTiles.drawnBox(opacity, t.w, t.h); look(closer ? PantheonTiles.zoomed(view, whole, 1, 0.5, 0.5) : whole);
    const d = PantheonTiles.bigDrawing(opacity, t.w, t.h);
    svg.replaceChildren(...['ground', 'weak', 'strong'].map(k => tileSvg('path', { class: 'tile-' + k, d: d[k], 'fill-rule': 'evenodd' })), ...tileDoors(t), ...tileTagsDots(t.ref, t.w / 2, t.h / 2));
    status.textContent = PantheonTiles.isCommon(t) ? 'You have not mapped this tile yourself yet. Once you have, your own drawing takes its place here.' : t.full ? '' : 'Pantheon has not seen this tile clearly enough yet, so some lines are rough or missing. Each mission that shows it again adds detail.';
  }

  svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(), p = tilePoint(svg, view, e.clientX - r.left, e.clientY - r.top); zoom(Math.pow(1.0015, -e.deltaY), p.x, p.y); }, { passive: false });
  svg.addEventListener('pointerdown', e => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, view }; svg.setPointerCapture(e.pointerId); } });
  svg.addEventListener('pointermove', e => { if (drag) { const k = tileCell(svg, view); look(PantheonTiles.kept(Object.assign({}, view, { x: drag.view.x - (e.clientX - drag.x) * k, y: drag.view.y - (e.clientY - drag.y) * k }), whole)); } });
  for (const end of ['pointerup', 'pointercancel']) svg.addEventListener(end, () => { drag = null; });
  const others = tiles.length > 1 ? [button('Previous', 'Previous tile', () => step(-1)), button('Next', 'Next tile', () => step(1))] : [];
  const correct = tileFix.list ? button('Correct this tile', 'Correct this tile', () => { const ref = tiles[i].ref; close(); tileFix.map = 'tile:' + ref; tilesPage.tab('correct'); tileFixOpen('tile:' + ref); }) : null;
  const dlg = el('dialog', { class: 'trail-dialog tile-dialog', 'aria-label': 'A tile, large' },
    el('div', { class: 'trail-box' },
      el('div', { class: 'share-head' }, title, button('Close', 'Close', close)),
      facts, marks,
      el('div', { class: 'row-actions' }, button('+', 'Closer', () => zoom(1.5)), button('\u2212', 'Further away', () => zoom(1 / 1.5)), button('Whole tile', 'Show the whole tile', () => look(whole)), ...others,
        correct),
      svg, status,
      el('p', { class: 'dim' }, 'Turn the mouse wheel to look closer and drag to move. Blue bars are doors to other tiles. Pale lines are ones Pantheon is less sure of. Green dots show where things are in this tile, by the numbers above; a hollow one was seen there only once.')));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  dlg.addEventListener('keydown', e => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by && tiles.length > 1) { e.preventDefault(); step(by); } });
  // A mission changed the library while this is open: the same tile again, sharper. (Two tiles can turn out to be one: then
  // this one is gone, and what is shown stays.)
  tilesPage.large = changed => {
    if (changed !== place) return;
    const now = PantheonTiles.placeTiles(tilesPage.tiles, place), at = now.findIndex(t => t.ref === tiles[i].ref); if (at < 0) return;
    tiles = now; i = at; show(true);
  };
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  show();
}
// How many of the drawing's cells one pixel of the big view is, and where in the view (0 to 1) a pixel of it lies: the
// drawing is fitted into its box, with room left at two sides.
function tileCell(svg, view) { const r = svg.getBoundingClientRect(); return Math.max(view.w / (r.width || 1), view.h / (r.height || 1)); }
function tilePoint(svg, view, x, y) {
  const r = svg.getBoundingClientRect(), k = tileCell(svg, view), hold = v => Math.min(1, Math.max(0, v));
  return { x: hold(((x - r.width / 2) * k) / view.w + 0.5), y: hold(((y - r.height / 2) * k) / view.h + 0.5) };
}

function tilesBody() {
  if (tilesPage.problem) return [el('p', {}, tilesPage.problem)];
  if (!tilesPage.tiles) return [el('p', {}, 'Reading...')];
  const places = PantheonTiles.places(tilesPage.tiles);
  if (!places.length) return [el('p', {}, 'No tiles yet. Pantheon learns them from the missions you play with Movement trail on the map switched on (Heimdall\u2019s settings), and once a day it fetches the ones other players\u2019 maps agree on.')];
  if (!places.some(s => s.place === tilesPage.place)) tilesPage.place = places[0].place;
  const chosen = places.find(s => s.place === tilesPage.place), pictures = tilePictures(tilesPage.place);
  return [
    el('div', { class: 'tile-sets', role: 'tablist' }, ...places.map(s => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(s === chosen), class: s === chosen ? 'active' : '',
      onclick: () => { tilesPage.place = s.place; redrawTiles(); } }, s.title + ' (' + PantheonFormat.num(s.tiles) + ')'))),
    el('p', { class: 'tile-sum' }, PantheonFormat.plural(chosen.tiles, 'tile') + ', ' + PantheonFormat.num(chosen.full) + ' fully scanned, ' + PantheonFormat.num(chosen.named) + ' named' + (chosen.common ? ', ' + PantheonFormat.num(chosen.common) + ' from other players' : '') + '. The bars are doors to other tiles.'),
    el('div', { class: 'tile-grid' }, ...PantheonTiles.placeTiles(tilesPage.tiles, tilesPage.place).map(t => tileCard(t, pictures[t.ref])))];
}

function redrawTiles() {
  const box = document.getElementById('tilesBody'); if (box) box.replaceChildren(...tilesBody());
}

function renderTiles() {
  if (!tilesPage.loading && Date.now() - tilesPage.at > TILES_AGAIN) loadTiles().then(news => { if (news) redrawTiles(); });
  // (whenAway: also while the game is in front, as a second screen may show the page)
  if (!tilesPage.timer && typeof PantheonActive !== 'undefined') tilesPage.timer = PantheonActive.every(TILES_AGAIN, tilesTick, { whenAway: 'run', whenHidden: 'pause', page: 'tiles' });
  return el('section', { class: 'tiles-page' },
    el('h1', {}, 'Daedalus'),
    el('p', { class: 'tile-intro' }, 'The rooms Warframe builds its levels from, drawn from your own missions. Each mission that shows a room again makes its drawing sharper. Rooms you have not mapped yet are shown as other players\u2019 maps agree on them.'),
    tilesTabs());
}
// (2026-12-27) In a development build a second tab, to correct the tiles by hand (tile-fix.js); elsewhere the tiles alone.
function tilesTabs() {
  const all = () => el('div', { id: 'tilesBody' }, ...tilesBody()), box = el('div', {});
  const draw = open => box.replaceChildren(tileFix.list ? subTabs('tiles', [{ id: 'all', label: 'All tiles', draw: all }, { id: 'correct', label: 'Correct tiles', draw: renderTileFix }], { open }) : all());
  draw(); if (!tileFix.list && !tileFix.off) tileFixLoad().then(ok => { if (ok && tileFix.list && box.isConnected) draw(); });
  tilesPage.tab = draw; return box;
}
