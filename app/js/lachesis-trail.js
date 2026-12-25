// Lachesis: the movement trail of the last mission (plan 55, phase 3). While the setting "Movement trail on the map"
// is on, the helper keeps each mission's trail on this PC as a small picture (each level a panel: the game's map as
// grey outlines, the path in white, green where it starts and red where it ends) and its numbers (time moving,
// standing still and with no fix, and the distance on the map). Here: a "Movement" row on the last mission's card,
// when a trail was kept for it (/api/trails?near= pairs it by the mission's start).
// (2026-12-21, the owner: "I want a map printout available of the last mission with a toggle for traversal trail") The
// picture opens a big view: each level's panel of the map, the trail drawn over it while "Show where I went" is ticked,
// and "Save as picture" (a PNG of what the view shows). The map and the path come apart (/api/trails/layers; drawn by
// engine/trail-map.js); a mission kept before that, or older than the newest 30, has only its small picture.
const lachesisTrailCache = {};   // mission start (ms) -> { row, picture } once asked (null while asking)
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { for (const k of Object.keys(lachesisTrailCache)) delete lachesisTrailCache[k]; });   // (2026-12-19, step 2e) the trails are the account's

function lachesisTrailSpan(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), r = s % 60;
  return m + ' min' + (r ? ' ' + r + ' s' : '');
}

// The numbers as one line of text.
function lachesisTrailText(t) {
  const parts = ['moving ' + lachesisTrailSpan(t.movingS), 'standing still ' + lachesisTrailSpan(t.stillS)];
  if (t.lostS) parts.push('map not seen or place lost ' + lachesisTrailSpan(t.lostS));
  if (t.levels > 1) parts.push(t.levels + ' levels');
  parts.push((Number(t.distance) || 0).toLocaleString(PantheonFormat.locale()) + ' map units walked');
  return parts.join(' · ');
}

// ['Movement', element] for the last mission's card, or null when no trail was kept for it.
function lachesisTrailRow(mission) {
  const at = mission && Number(mission.startedAt);
  if (!at) return null;
  const known = lachesisTrailCache[at];
  if (known === undefined) {
    lachesisTrailCache[at] = null;
    (async () => {
      let row = null, picture = null;
      try { row = (await api('/api/trails?near=' + at)).trail || null; } catch (e) { row = null; }
      if (row && row.picture) { try { picture = (await api('/api/trails/picture?at=' + row.startedAt)).picture || null; } catch (e) { picture = null; } }
      lachesisTrailCache[at] = { row, picture };
      if (row && typeof show === 'function' && typeof current !== 'undefined' && current === 'lachesis') show('lachesis');
    })();
    return null;
  }
  if (!known || !known.row) return null;
  const t = known.row;
  return ['Movement', el('div', { class: 'lach-trail' },
    known.picture ? el('button', { class: 'lach-trail-open', type: 'button', title: 'Open the map big', 'aria-label': 'Open the map of this mission big', onclick: () => lachesisTrailOpen(t, known.picture, mission) },
      el('img', { src: known.picture, alt: 'Where you went in this mission, on the game\'s map', class: 'lach-trail-picture' })) : null,
    el('div', { class: 'dim' }, lachesisTrailText(t)))];
}

// The trail's toggle, kept while Pantheon is open (on by default).
let lachesisTrailShow = true;

// A loaded picture (an <img> from a data: address), or null when it does not load.
function lachesisTrailImage(src) {
  return new Promise(done => { const img = new Image(); img.onload = () => done(img); img.onerror = () => done(null); img.src = src; });
}

// Saves a canvas as a PNG: the Save dialog where the browser has one, else the Downloads folder (friends.js's way).
async function lachesisTrailSave(canvas, name) {
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
  if (!blob) return 'failed';
  if (typeof friendsSaveBlob === 'function') return friendsSaveBlob(blob, name, 'Picture', 'image/png', '.png');
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}
// (Review 0.1.92, #7) What a save came to, in words, for both views: nothing when cancelled, and never "Saved." when
// the picture could not be made. after: the words after "Saved" ('.' or ', the map alone.').
function lachesisTrailSaveWords(r, after) {
  return r === 'cancelled' ? '' : r === 'failed' ? 'The picture couldn\u2019t be made.' : 'Saved' + (after || '.');
}

// (plan 56b) A tile's name on hover: the room of the level under the pointer (tiles.js tileHover), as the panel's
// tooltip. Nothing when the tiles page is not there or the path does not say where its panels sit (kept before it did).
function lachesisTrailHover(c, path, p, row) {
  if (typeof tileHover !== 'function' || !(path.k > 0) || !isFinite(p.mx) || !isFinite(p.my)) return;
  let look = null, asked = false;
  c.addEventListener('mousemove', async e => {
    if (!asked) { asked = true; look = await tileHover(Number(row.startedAt) + '-' + (Number.isInteger(p.pageMs) ? p.pageMs : Number.isInteger(p.page) ? p.page : path.panels.indexOf(p))); }
    const r = c.getBoundingClientRect();
    if (!look || !r.width || !r.height) return;
    const at = PantheonTrailMap.pointAt(path, p.x + (e.clientX - r.left) * c.width / r.width, p.y + (e.clientY - r.top) * c.height / r.height);
    c.title = at ? look(at.x, at.y) : '';
  });
}
// The big view of one kept mission's map (row: its /api/trails row; small: its small picture, for a mission with no layers).
async function lachesisTrailOpen(row, small, mission) {
  const T = PantheonTrailMap, name = (mission && mission.name) || row.name || 'mission';
  const status = el('p', { class: 'dim', role: 'status' }, 'Reading the map\u2026');
  const panelsBox = el('div', { class: 'trail-panels' });
  const show = el('input', { type: 'checkbox' }); show.checked = lachesisTrailShow;
  const saveBtn = el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Save as picture');
  const close = () => { dlg.close(); dlg.remove(); };
  const dlg = el('dialog', { class: 'trail-dialog', 'aria-label': 'The map of ' + name },
    el('div', { class: 'trail-box' },
      el('div', { class: 'share-head' }, el('h2', {}, 'Map: ' + name), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')),
      el('div', { class: 'row-actions' }, el('label', { class: 'trail-toggle' }, show, ' Show where I went'), saveBtn),
      status, panelsBox,
      el('p', { class: 'dim' }, 'The game\u2019s map as Pantheon stitched it from the overlay, each level its own panel. ' +
        'The path is white, from the green dot where you started to the red one where you ended.')));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');

  // (Review 0.1.92, #7) A read that failed (the helper busy or slow, an answer that can't be drawn) is said as such,
  // with Try again. Only "no big map kept for it" (the helper's 404) means the small picture. Before, a failed read was
  // shown as a map "kept small", which isn't true of a mission that has its layers.
  let layers = null, read = 'none';
  try { layers = await api('/api/trails/layers?at=' + Number(row.startedAt)); read = 'ok'; }
  catch (e) { layers = null; read = /HTTP 404$/.test(String(e && e.message)) ? 'none' : 'failed'; }
  const path = layers ? T.parse(layers.path) : null;
  const map = layers && path ? await lachesisTrailImage(layers.map) : null;
  if (read === 'ok' && !map) read = 'failed';
  if (read === 'failed') {
    show.disabled = true;
    status.textContent = 'The map couldn\u2019t be read. ';
    status.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { close(); lachesisTrailOpen(row, small, mission); } }, 'Try again'));
    return;
  }
  if (!map) {
    // Kept before the layers, or older than the missions that keep them: the small picture, the trail drawn in.
    const img = small ? await lachesisTrailImage(small) : null;
    show.disabled = true; show.checked = true;
    if (!img) { status.textContent = 'The map of this mission isn\u2019t kept any more.'; return; }
    status.textContent = 'This mission\u2019s map was kept small, with the trail drawn in: it can\u2019t be taken off.';
    const c = el('canvas', { class: 'trail-panel', width: String(img.naturalWidth), height: String(img.naturalHeight), role: 'img', 'aria-label': 'The map of ' + name + ' with where you went' });
    c.getContext('2d').drawImage(img, 0, 0);
    panelsBox.replaceChildren(c);
    saveBtn.removeAttribute('disabled');
    saveBtn.addEventListener('click', async () => { const r = await lachesisTrailSave(c, T.fileName(name, row.startedAt, true)); status.textContent = lachesisTrailSaveWords(r); });
    return;
  }
  // (2026-12-23) whole: false when a level was bigger than Pantheon keeps; maps saved before it have no such mark and
  // may have lost the beginning of a long level (the map then kept only its last 2048 px around you).
  status.textContent = row.whole === false ? 'Part of this map is missing: a level was bigger than Pantheon keeps.'
    : row.whole === true ? '' : 'This map was saved before Pantheon kept whole levels: the beginning of a long level may be missing.';
  // Each level its own canvas: its part of the map, the trail over it while the toggle is on.
  const draw = () => {
    panelsBox.replaceChildren(...path.panels.map((p, i) => {
      const c = el('canvas', { class: 'trail-panel', width: String(p.w), height: String(p.h), role: 'img',
        'aria-label': (path.panels.length > 1 ? 'Level ' + (i + 1) + ' of ' + name : 'The map of ' + name) + (show.checked ? ', with where you went' : '') });
      const g = c.getContext('2d');
      g.drawImage(map, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
      if (show.checked) T.drawPanel(g, path, p, 0, 0);
      lachesisTrailHover(c, path, p, row);
      return path.panels.length > 1 ? el('figure', { class: 'trail-level' }, c, el('figcaption', { class: 'dim' }, 'Level ' + (i + 1))) : c;
    }));
  };
  show.addEventListener('change', () => { lachesisTrailShow = show.checked; draw(); });
  draw();
  saveBtn.removeAttribute('disabled');
  // The PNG: the whole map (the levels side by side, as kept), with the trail while the toggle is on.
  saveBtn.addEventListener('click', async () => {
    const c = el('canvas', { width: String(path.w), height: String(path.h) }), g = c.getContext('2d');
    g.drawImage(map, 0, 0);
    if (show.checked) for (const p of path.panels) T.drawPanel(g, path, p, p.x, p.y);
    const r = await lachesisTrailSave(c, T.fileName(name, row.startedAt, show.checked));
    status.textContent = lachesisTrailSaveWords(r, show.checked ? ', with where you went.' : ', the map alone.');
  });
}
