// The tiles page (plan 56b). Asked: "I want you to start learning what each tile looks like, where it connects to other
// tiles, etc."; shown "both ways": this page, one tileset at a time, and a tile's name on hover over the last mission's
// map (tileHover below, for the map's big view).
// The helper (Pantheon.Tiles.psm1) learns the tiles from the maps of missions played, while Warframe is closed:
// /api/tiles (every tileset's tiles), /api/tiles/level?id= (one level's rooms), POST /api/tiles/learn (learn now).
// Pure rules: engine/tiles.js. Uses the page's shared helpers (el, api, postJson).
'use strict';

const tilesPage = { data: null, loading: null, problem: '', message: '', set: '', busy: false, failedAt: 0 };   // failedAt: the last read that failed (asked again 30 s later)
const tileLevels = new Map();   // level id -> its rooms (/api/tiles/level), for the names on hover

function tilesSvg(outline, size) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('class', 'tile-shape'); svg.setAttribute('aria-hidden', 'true');
  const d = PantheonTiles.outlinePath(outline, size, 6);
  if (d) { const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.appendChild(path); }
  return svg;
}

async function loadTiles(force) {
  if (tilesPage.loading && !force) return tilesPage.loading;
  tilesPage.loading = (async () => {
    try { tilesPage.data = await api('/api/tiles'); tilesPage.problem = ''; tilesPage.failedAt = 0; }
    catch (e) { tilesPage.problem = 'Pantheon could not read the tiles it has learned.'; tilesPage.failedAt = Date.now(); }
    finally { tilesPage.loading = null; }
  })();
  return tilesPage.loading;
}

async function learnTilesNow() {
  if (tilesPage.busy) return;
  tilesPage.busy = true; tilesPage.message = 'Learning...'; redrawTiles();
  try {
    // (2026-12-23, review 0.1.92 #6) The helper learns in the background: started (or already running), then asked each
    // second until the run is done (10 minutes at most).
    let r = await postJson('/api/tiles/learn', {});
    if (r && r.ok && r.running) {
      let v = null;
      for (let i = 0; i < 600; i++) {
        await new Promise(done => setTimeout(done, 1000));
        v = await api('/api/tiles/learning');
        if (!v || !v.running) break;
      }
      r = v && !v.running ? (v.result || { ok: false, problem: v.problem }) : { ok: false, problem: 'still learning' };
    }
    if (r && r.waiting) tilesPage.message = 'Warframe is running. Pantheon learns tiles when it is closed.';
    else if (r && r.ok) tilesPage.message = 'Learned ' + PantheonFormat.plural(r.tiles, 'tile') + ' from ' + PantheonFormat.plural(r.levels, 'level') + ' (' + PantheonFormat.num(r.named) + ' named).';
    else if (r && r.problem === 'still learning') tilesPage.message = 'Pantheon is still learning the tiles. They show here when it is done.';
    else tilesPage.message = 'Pantheon could not learn the tiles' + (r && r.problem ? ': ' + r.problem : '.');
    await loadTiles(true);
  } catch (e) { tilesPage.message = 'Pantheon could not learn the tiles.'; }
  tilesPage.busy = false; redrawTiles();
}

function tileCard(tile, all) {
  const near = PantheonTiles.neighbours(tile, all).slice(0, 4);
  const facts = [tile.roleText, 'seen ' + PantheonFormat.plural(tile.seen, 'time'), PantheonFormat.plural(tile.doors, 'door')].filter(Boolean).join(' \u00b7 ');
  return el('div', { class: 'tile-card tile-is-' + tile.sure },
    tilesSvg(tile.outline, 120),
    el('div', { class: 'tile-name' }, tile.title),
    el('div', { class: 'tile-facts' }, facts),
    tile.sure === 'maybe' ? el('div', { class: 'tile-maybe' }, 'Could be: ' + tile.maybe.map(m => PantheonTiles.tileTitle({ name: m })).join(', ')) : null,
    tile.sure === 'unnamed' ? el('div', { class: 'tile-maybe' }, 'Not named yet') : null,
    near.length ? el('div', { class: 'tile-near' }, 'Joins: ' + near.map(n => n.title).join(', ')) : null);
}

function tilesBody() {
  const d = tilesPage.data;
  if (tilesPage.problem) return [el('p', {}, tilesPage.problem)];
  if (!d) return [el('p', {}, 'Reading...')];
  if (!d.learned) return [el('p', {}, 'No tiles learned yet. Pantheon learns them from the maps of the missions you play, while Warframe is closed.')];
  // (2026-12-23) Until the cut rooms are shown to be tiles, the helper gives whole levels only (roomsHeld).
  if (d.roomsHeld) return [el('p', {}, 'Learned from ' + PantheonFormat.plural(Array.isArray(d.levels) ? d.levels.length : 0, 'level') + '. Rooms are not shown yet: Pantheon cannot tell the rooms of a level apart reliably, so it shows none rather than wrong ones.')];
  const sets = PantheonTiles.tilesets(d);
  if (!sets.length) return [el('p', {}, 'No tiles learned yet.')];
  if (!sets.some(s => s.tileset === tilesPage.set)) tilesPage.set = sets[0].tileset;
  const chosen = (d.tilesets || []).find(s => s.tileset === tilesPage.set);
  const tiles = PantheonTiles.tilesetTiles(chosen ? chosen.tiles : []);
  return [
    el('div', { class: 'tile-sets', role: 'tablist' }, ...sets.map(s => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(s.tileset === tilesPage.set), class: s.tileset === tilesPage.set ? 'active' : '',
      onclick: () => { tilesPage.set = s.tileset; redrawTiles(); } }, PantheonTiles.tilesetTitle(s.tileset) + ' (' + s.tiles + ')'))),
    el('p', { class: 'tile-sum' }, tiles.length + ' tiles in ' + (chosen ? chosen.levels : 0) + ' levels, ' + tiles.filter(t => t.sure === 'named').length + ' named.'),
    el('div', { class: 'tile-grid' }, ...tiles.map(t => tileCard(t, chosen.tiles)))];
}

function redrawTiles() {
  const box = document.getElementById('tilesBody'); if (!box) return;
  box.replaceChildren(...tilesBody());
  const msg = document.getElementById('tilesMessage'); if (msg) msg.textContent = tilesPage.message;
}

function renderTiles() {
  if (!tilesPage.data && !tilesPage.loading && Date.now() - tilesPage.failedAt > 30000) loadTiles().then(redrawTiles);
  return el('section', { class: 'tiles-page' },
    el('div', { class: 'tile-head' }, el('h1', {}, 'Daedalus'),
      el('button', { type: 'button', onclick: learnTilesNow }, 'Learn now')),
    el('p', { id: 'tilesMessage', class: 'tile-msg', 'aria-live': 'polite' }, tilesPage.message),
    el('div', { id: 'tilesBody' }, ...tilesBody()));
}

// For the last mission's map in its big view: the words for the room under a point of a level's map (the trail's map
// pixels, as engine/trail-map.js pointAt gives them), or '' (also when the level was not learned). levelId: the kept
// level, '<mission start>-<page>'.
async function tileHover(levelId) {
  const id = String(levelId || '');
  if (!tileLevels.has(id)) {
    tileLevels.set(id, null);
    try { tileLevels.set(id, await api('/api/tiles/level?id=' + encodeURIComponent(id))); } catch (e) { tileLevels.set(id, false); }
  }
  const level = tileLevels.get(id);
  const ox = level ? Number(level.originX) || 0 : 0, oy = level ? Number(level.originY) || 0 : 0;
  return (x, y) => (level ? PantheonTiles.hoverText(PantheonTiles.roomAt(level, x - ox, y - oy)) : '');
}
