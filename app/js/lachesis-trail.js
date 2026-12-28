// Lachesis: the movement trail of the last mission (plan 55, phase 3). While the setting "Movement trail on the map"
// is on, the helper keeps each mission's trail on this PC as a small picture (each level a panel: the game's map as
// outlines, the path in amber, green where it starts and red where it ends) and its numbers (time moving,
// standing still and with no fix, and the distance on the map). Here: a "Movement" row on the last mission's card,
// when a trail was kept for it (/api/trails?near= pairs it by the mission's start).
// (2026-12-21, the owner: "I want a map printout available of the last mission with a toggle for traversal trail") The
// picture opens a big view: each level's panel of the map, the trail drawn over it while "Show where I went" is ticked,
// and "Save as picture" (a PNG of what the view shows). The map and the path come apart (/api/trails/layers; drawn by
// engine/trail-map.js). (2026-12-25, the owner: "a time lapse feature that can show an animated playback") Play runs the
// mission again on that map: the path grows, the player's arrow walks it, each event comes up where and when it happened. A mission kept before that, or older than the newest 300 (and a week), has only its small picture.
const lachesisTrailCache = {};   // mission start (ms) -> { row, picture } once asked (null while asking)
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { for (const k of Object.keys(lachesisTrailCache)) delete lachesisTrailCache[k]; lachesisTrailKeptMaps.key = null; lachesisTrailKeptMaps.rows = []; lachesisTrailKeptMaps.done = false; lachesisReplayPictures.clear(); });   // (2026-12-19, step 2e) the trails are the account's

function lachesisTrailSpan(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), r = s % 60;
  return m + ' min' + (r ? ' ' + r + ' s' : '');
}

// The numbers as one line of text.
// (2026-12-28, the owner: "cetus' plains of eidolon map is a static freeroam map ... make sure pantheon knows it", and the same
// for the Cambion Drift, the Orb Vallis and Duviri) Those four maps never change, so a mission there is shown on the whole map
// (engine/world-map.js draws it) with the places where things happen, not on the scraps the reader saw.
const lachesisWorld = { data: null, reading: null };   // app/data/world-maps.json, read when kept maps are first asked for
function lachesisWorldRead() {
  if (lachesisWorld.data || typeof PantheonWorldMap === 'undefined' || typeof fetch !== 'function') return Promise.resolve(lachesisWorld.data);
  if (!lachesisWorld.reading) lachesisWorld.reading = fetch('/data/world-maps.json').then(r => (r.ok ? r.json() : null)).then(d => { lachesisWorld.data = d; }, () => {}).then(() => { lachesisWorld.reading = null; return lachesisWorld.data; });
  return lachesisWorld.reading;
}
// The fixed map of a kept mission, or null (also while the maps aren't read yet).
function lachesisWorldOf(row) { return lachesisWorld.data ? PantheonWorldMap.mapOf(lachesisWorld.data, row) : null; }
// Whether where the player went can be drawn on it.
function lachesisWorldWay(row, world) { return !!world.scale && !!row.places && PantheonWorldMap.stops(row).length > 1; }
// The map drawn on a canvas of its own, side px wide. labels: with the names on it.
function lachesisWorldCanvas(world, side, labels) {
  const c = el('canvas', { width: String(side), height: String(side) });
  PantheonWorldMap.draw(c.getContext('2d', { willReadFrequently: true }), lachesisWorld.data, world, side, labels); return c;
}
// A mission's small picture on it, with the way.
function lachesisWorldPicture(row, world) {
  const c = lachesisWorldCanvas(world, 480, false), path = PantheonWorldMap.pathOf(lachesisWorld.data, world, row, 480);
  PantheonTrailMap.drawPanel(c.getContext('2d'), path, path.panels[0], 0, 0, null); return c.toDataURL('image/png');
}
// Which kinds of place are shown, kept on this PC: { kind: true or false }, only those changed from the first choice.
const LACHESIS_WORLD_KINDS = 'pantheon.worldMap.kinds';
function lachesisWorldKinds() { try { const v = JSON.parse(localStorage.getItem(LACHESIS_WORLD_KINDS)); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
// The four maps to open without a mission (the tab Map replays).
function lachesisWorldButtons() {
  if (!lachesisWorld.data) return null;
  return el('div', {}, el('h3', {}, 'Open-world maps'), el('p', { class: 'dim' }, 'The whole maps, with bases, caves, fishing spots, races and more. Places from the WARFRAME Wiki.'),
    el('div', { class: 'row-actions' }, ...lachesisWorld.data.maps.map(m => el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => lachesisTrailOpen({ place: m.id, name: m.name, startedAt: Date.now(), atlas: true }, null, null) }, m.name))));
}

// What to say of a map that is still the live trail's first sketch, or '' (the helper's Get-PantheonTrailDrawn).
function lachesisTrailDrawn(t) {
  return lachesisWorldOf(t) ? '' : t.drawn === 'drawing' ? 'This is a first sketch. The finished map is being drawn and will take its place.'
    : t.drawn === 'sketch' ? 'This is only the first sketch of the map.' : '';
}
// A trail that misses the beginning of its mission says so (Pantheon.Trail.psm1: lateS). One kept before that was written down is told by its path's first time.
function lachesisTrailLate(row, path) {
  let first = Infinity; for (const p of (path && path.panels) || []) for (const t of p.times || []) for (const v of t) if (v !== null && v < first) first = v;
  const s = row.lateS || (first < Infinity && first - row.startedAt > 90000 ? Math.round((first - row.startedAt) / 1000) : 0);
  return s ? 'This is part of the mission: the first ' + lachesisTrailSpan(s) + ' are missing, because Pantheon started later or the map was not open.' : '';
}
function lachesisTrailText(t) {
  // (An open world: the reader's own numbers are those of the scraps it saw.)
  const world = lachesisWorldOf(t); if (world) return 'On the whole map of ' + world.name + (lachesisWorldWay(t, world) ? ', with about where you went' : '');
  const parts = ['moving ' + lachesisTrailSpan(t.movingS), 'standing still ' + lachesisTrailSpan(t.stillS)];
  // (2026-12-26) Told apart where the row has both; in 11 missions nearly all of it was the landing and the way out.
  if (t.lateS) parts.push('the first ' + lachesisTrailSpan(t.lateS) + ' missing');
  if (t.hiddenS) parts.push('map not on the screen ' + lachesisTrailSpan(t.hiddenS));
  if (t.lostS) parts.push((t.hiddenS === undefined ? 'map not seen or place lost ' : 'place lost ') + lachesisTrailSpan(t.lostS));
  if (t.levels > 1) parts.push(t.levels + ' levels');
  parts.push((Number(t.distance) || 0).toLocaleString(PantheonFormat.locale()) + ' map units walked');
  return parts.join(' · ');
}

// (2026-12-25, the owner, just after a mission: "I'm looking at Lachesis. I don't see it") The trail is saved some seconds after the
// mission shows here, and drawn anew a while later. Before, a page that asked too early kept "no map" until it was loaded
// again. Now an open page asks again until half an hour after the mission's end and shows each newer picture.
const LACHESIS_TRAIL_AGAIN = 10000, LACHESIS_TRAIL_LATE = 30 * 60000;   // ms
let lachesisTrailLoop = null;   // { at, timer }: the mission looked after
async function lachesisTrailRead(at, end) {
  const was = lachesisTrailCache[at]; let r;
  try { r = await api('/api/trails?near=' + at + (end > at ? '&until=' + end : '')); } catch (e) {
    // (the helper is busy: what is there stays, and it is asked again. 2026-12-27: a mission over for half an hour was not, so one
    // missed answer read as "no map kept" until Pantheon was opened again)
    if (!was) { lachesisTrailCache[at] = { row: null, picture: null }; readDone('trail ' + at, false, () => lachesisTrailRead(at, end)); }
    else if (readFailed('trail ' + at) && !was.row) readDone('trail ' + at, false, () => lachesisTrailRead(at, end));
    return;
  }
  readDone('trail ' + at, true);
  const row = r.trail || null, stamp = row ? row.startedAt + '/' + row.savedAt + '/' + (r.pictureAt || '') + '/' + (r.drawn || '') : '';
  if (row) row.drawn = r.drawn || '';
  if (was && (was.stamp || '') === stamp) return;
  if (row) await lachesisWorldRead();
  const world = row ? lachesisWorldOf(row) : null;
  let picture = null; if (world) picture = lachesisWorldPicture(row, world); else if (row && row.picture) { try { picture = (await api('/api/trails/picture?at=' + row.startedAt)).picture || null; } catch (e) { } }
  lachesisTrailCache[at] = { row, picture, stamp: row && row.picture && !picture ? 'again' : stamp };
  lachesisTrailKeptMaps.key = null;   // the Missions list's buttons too
  if (row && typeof show === 'function' && typeof current !== 'undefined' && current === 'lachesis') show('lachesis');
}
// When a mission was over (ms); its start when nothing says so.
function lachesisTrailEnd(mission) { return Number(mission.endedAt) || (Number(mission.startedAt) || 0) + (Number(mission.durationMs) || 0); }
function lachesisTrailWatch(mission, at) {
  const end = lachesisTrailEnd(mission), fresh = Date.now() - end < LACHESIS_TRAIL_LATE;
  if (lachesisTrailLoop && (lachesisTrailLoop.at !== at || !fresh)) { lachesisTrailLoop.timer.stop(); lachesisTrailLoop = null; }
  if (!fresh || lachesisTrailLoop || typeof PantheonActive === 'undefined') return;
  const tick = () => {
    if (Date.now() - end >= LACHESIS_TRAIL_LATE) { if (lachesisTrailLoop && lachesisTrailLoop.at === at) { lachesisTrailLoop.timer.stop(); lachesisTrailLoop = null; } return null; }
    return typeof current !== 'undefined' && current === 'lachesis' ? lachesisTrailRead(at, end) : null;
  };
  // (whenAway: also while the game is in front, as a second screen may show the page)
  lachesisTrailLoop = { at, timer: PantheonActive.every(LACHESIS_TRAIL_AGAIN, tick, { whenAway: 'run', whenHidden: 'pause', page: 'lachesis' }) };
}

// ['Movement', element] for the last mission's card, or null when no trail was kept for it.
function lachesisTrailRow(mission) {
  const at = mission && Number(mission.startedAt);
  if (!at) return null;
  lachesisTrailWatch(mission, at);
  const known = lachesisTrailCache[at];
  if (known === undefined) { lachesisTrailCache[at] = null; lachesisTrailRead(at, lachesisTrailEnd(mission)); return null; }
  if (!known || !known.row) return null;
  const t = known.row;
  return ['Movement', el('div', { class: 'lach-trail' },
    known.picture ? el('button', { class: 'lach-trail-open', type: 'button', title: 'Open the map big', 'aria-label': 'Open the map of this mission big', onclick: () => lachesisTrailOpen(t, known.picture, mission) },
      el('img', { src: known.picture, alt: 'Where you went in this mission, on the game\'s map', class: 'lach-trail-picture' })) : null,
    lachesisTrailDrawn(t) ? el('div', {}, lachesisTrailDrawn(t)) : null,
    el('div', { class: 'dim' }, lachesisTrailText(t)))];
}

// The trail's toggle, kept while Pantheon is open (on by default).
let lachesisTrailShow = true;

// (2026-12-25, the owner: "Where can I see that playback map I asked for?") The Missions list's Map button: every mission
// whose big map is kept opens in the same view, with its playback. The kept maps' rows are read once for each newest
// mission (key), so drawing the page again asks nothing.
const lachesisTrailKeptMaps = { key: null, rows: [], done: false };
function lachesisTrailMaps(newest) {
  const c = lachesisTrailKeptMaps, key = Number(newest && newest.startedAt) || 0;
  if (!key || c.key === key) return c.rows;
  c.key = key;
  Promise.all([api('/api/trails'), lachesisWorldRead()]).then(([r]) => {
    if (c.key !== key) return;
    c.done = true; c.rows = (r.trails || []).filter(t => t && t.startedAt && (t.mapLayer || lachesisWorldOf(t)));
    if (typeof show === 'function' && typeof current !== 'undefined' && current === 'lachesis') show('lachesis');
    readDone('trailMaps', true);
  }, () => { if (c.key === key) { c.key = null; readDone('trailMaps', false, () => lachesisTrailMaps(newest)); } });   // (asked again by itself)
  return c.rows;
}
// Which kept maps are whose: { mission start: [rows, oldest first] }. Each map goes to the one mission that began nearest to it,
// within the five minutes the helper allows (Get-PantheonTrailRecordNear), so two short missions in a row never share one.
// (2026-12-26) A map that began later than that, but while a mission still ran, is that mission's too: three rounds of one
// Icebind visit are one mission in the list and three maps, and none of them had a button.
function lachesisTrailPairs(missions, rows) {
  const pairs = {}, far = (m, t) => Math.abs(Number(m.startedAt) - Number(t.startedAt));
  const during = (m, t) => Number(t.startedAt) >= Number(m.startedAt) && Number(t.startedAt) < lachesisTrailEnd(m);
  for (const t of rows) {
    let best = null; for (const m of missions) if (m.startedAt && far(m, t) <= 300000 && (!best || far(m, t) < far(best, t))) best = m;
    if (!best) best = missions.find(m => m.startedAt && during(m, t));
    if (best) (pairs[best.startedAt] = pairs[best.startedAt] || []).push(t);
  }
  // Of several, the nearest to the mission's start and those that began while it ran.
  for (const m of missions) {
    const own = pairs[m.startedAt]; if (!own || own.length < 2) continue;
    const near = own.reduce((a, b) => far(m, b) < far(m, a) ? b : a);
    pairs[m.startedAt] = own.filter(t => t === near || during(m, t)).sort((a, b) => a.startedAt - b.startedAt);
  }
  return pairs;
}
// The Map button for a mission in the list (Map 1, Map 2 and so on for one with several maps), or null when no big map is
// kept for it.
function lachesisTrailButton(mission, pairs) {
  const own = pairs[mission.startedAt]; if (!own || !own.length) return null;
  if (own.length === 1) return lachesisTrailOpener(mission, own[0], 'Map', 'Open the map of this mission, with its playback');
  return el('div', { class: 'lach-trail-maps' }, ...own.map((t, i) => lachesisTrailOpener(mission, t, 'Map ' + (i + 1), 'Open map ' + (i + 1) + ' of ' + own.length + ' of this mission, with its playback')));
}
// A mission's small picture: null when none is kept, undefined when it couldn't be read just now.
async function lachesisTrailSmall(t) {
  await lachesisWorldRead(); const world = lachesisWorldOf(t); if (world) return lachesisWorldPicture(t, world);
  try { return (await api('/api/trails/picture?at=' + t.startedAt)).picture || null; } catch (e) { return /HTTP 404$/.test(String(e && e.message)) ? null : undefined; }
}
function lachesisTrailOpener(mission, t, label, title) {
  return el('button', { class: 'btn btn-secondary btn-small', type: 'button', title, onclick: async () => {
    return lachesisTrailOpen(t, await lachesisTrailSmall(t), mission);
  } }, label);
}
// (2026-12-25) The view's two other choices, kept on this PC: the marks for spawn and extraction (on at first), and the
// path in the colours of its order instead of amber (off at first).
const LACHESIS_TRAIL_MARKS = 'pantheon.trailMap.marks', LACHESIS_TRAIL_ORDER = 'pantheon.trailMap.order', LACHESIS_TRAIL_DOORS = 'pantheon.trailMap.doors', LACHESIS_TRAIL_EVENTS = 'pantheon.trailMap.events';
const LACHESIS_TRAIL_NORTH = 'pantheon.trailMap.north', LACHESIS_TRAIL_TIMES = 'pantheon.trailMap.times';
function lachesisTrailKept(key, first) { try { const v = localStorage.getItem(key); return v === null ? first : v === '1'; } catch (e) { return first; } }
function lachesisTrailKeep(key, on) { try { localStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* this view only */ } }

// (2026-12-27, the owner: "the players need a place to see the last week's worth of map replays, and to be able to export
// them") The tab "Map replays": the missions of the last seven days whose map is kept, newest first, each with its small
// picture (read when it comes into view), Play and Make a video. The helper keeps a week's maps, however many (up to 500).
const LACHESIS_VIDEO_LONG = 25000;   // ms: with the 2.5 s of the whole map after it, a file small enough for most chats
const LACHESIS_REPLAY_DAYS = 7, lachesisReplayPictures = new Map();   // startedAt/savedAt -> the picture's data: address
function lachesisReplays(missions, rows, now) {
  const pairs = lachesisTrailPairs(missions, rows), of = new Map(); for (const m of missions) for (const t of pairs[m.startedAt] || []) of.set(t, m);
  return rows.filter(t => t.startedAt >= now - LACHESIS_REPLAY_DAYS * 86400000).sort((a, b) => b.startedAt - a.startedAt).map(row => ({ row, mission: of.get(row) || null }));
}
// A kept mission's replay as the record a post carries (engine/replay-card.js), or null when it has no big map or no times.
async function lachesisReplayCard(row, mission) {
  const said = { name: mission ? missionPlace(mission) : row.name, type: mission && missionTypeLabel(mission.missionType) };
  await lachesisWorldRead(); const world = lachesisWorldOf(row);
  if (world) { const c = lachesisWorldCanvas(world, 1000, false); return PantheonReplayCard.make(row, PantheonWorldMap.pathOf(lachesisWorld.data, world, row, 1000), c.getContext('2d').getImageData(0, 0, 1000, 1000), said); }
  let layers; try { layers = await api('/api/trails/layers?at=' + Number(row.startedAt)); } catch (e) { return null; }
  const path = PantheonTrailMap.parse(layers.path), map = path ? await lachesisTrailImage(layers.map) : null; if (!map) return null;
  if (Math.abs(Number(row.clockOffMs)) <= 5000) path.clock += Number(row.clockOffMs);
  const c = el('canvas', { width: String(map.naturalWidth), height: String(map.naturalHeight) }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(map, 0, 0);
  return PantheonReplayCard.make(row, path, g.getImageData(0, 0, c.width, c.height), said);
}
function lachesisReplaySection(missions, newest) {
  const list = lachesisReplays(missions, lachesisTrailMaps(newest), Date.now()), read = lachesisTrailKeptMaps.done;
  const head = el('h2', {}, 'Map replays'), about = el('p', { class: 'dim' }, 'The missions of the last seven days, on their maps. Play one again, or save it as a video or a picture to share. Squad mates\u2019 names are never in it.');
  if (!list.length) return el('section', { class: 'card section' }, head, el('p', { class: 'dim' }, !read ? 'Reading the kept maps\u2026' : 'No map was kept in the last seven days. Pantheon keeps one for each mission while \u201cMovement trail on the map\u201d is on.'),
    read && typeof show === 'function' ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => show('heimdall') }, 'Open Live, where the switch is') : null, lachesisWorldButtons());
  const look = typeof IntersectionObserver === 'function' ? new IntersectionObserver(seen => { for (const e of seen) if (e.isIntersecting) { look.unobserve(e.target); fill(e.target); } }, { rootMargin: '300px' }) : null;
  const fill = async box => {
    const t = box.replayRow, key = t.startedAt + '/' + t.savedAt; let src = lachesisReplayPictures.get(key);
    if (!src) { src = await lachesisTrailSmall(t); if (src) { lachesisReplayPictures.set(key, src); if (lachesisReplayPictures.size > 60) lachesisReplayPictures.delete(lachesisReplayPictures.keys().next().value); } }
    if (src) box.replaceChildren(el('img', { src, alt: '' }));
  };
  const card = ({ row: t, mission: m }) => {
    const where = m && typeof missionPlace === 'function' ? missionPlace(m) : t.name || 'A mission', kind = m && typeof missionTypeLabel === 'function' ? missionTypeLabel(m.missionType) : '';
    const open = first => async () => lachesisTrailOpen(t, await lachesisTrailSmall(t), Object.assign({ name: t.name || where }, m || {}), first);
    const box = el('button', { class: 'replay-picture', type: 'button', 'aria-label': 'Open the map of ' + where, onclick: open() }); box.replayRow = t;
    const said = el('div', { class: 'dim', role: 'status' });
    if (look) look.observe(box); else fill(box);
    const world = lachesisWorldOf(t), way = !world || lachesisWorldWay(t, world);   // (without a way there is nothing to play)
    return el('li', { class: 'replay-card' }, box, el('strong', {}, where), el('div', { class: 'dim' }, [kind && kind !== where ? kind : '', formatLocal(t.startedAt), m && m.durationMs ? spanLabel(m.durationMs) : ''].filter(Boolean).join(' \u00b7 ')),
      !way ? el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main btn-small', type: 'button', 'aria-label': 'Open the map of ' + where, onclick: open() }, 'Open the map')) : el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main btn-small', type: 'button', 'aria-label': 'Play ' + where, onclick: open('play') }, 'Play'),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': 'Make a video of ' + where, onclick: open('video') }, 'Make a video'),
        // (the feed's own box, where it takes an attached card; nothing is posted before the player says so there)
        typeof feedAttach === 'function' ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': 'Post ' + where, onclick: async e => {
          const b = e.currentTarget; b.disabled = true; const made = await lachesisReplayCard(t, m); b.disabled = false;
          if (made) feedAttach(made, 'mission'); else said.textContent = 'This replay couldn\u2019t be made ready for a post.';
        } }, 'Post') : null), said);
  };
  return el('section', { class: 'card section' }, head, about, el('ul', { class: 'replay-list' }, ...list.map(card)), lachesisWorldButtons());
}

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

// The words on an event's icon as the panel's tooltip. told(x, y): those at that pixel of the canvas ('' when there are none).
function lachesisTrailHover(c, told) {
  c.addEventListener('mousemove', e => {
    const r = c.getBoundingClientRect(); if (!r.width || !r.height) return;
    const x = (e.clientX - r.left) * c.width / r.width, y = (e.clientY - r.top) * c.height / r.height, words = told(x, y);
    if (c.title !== words) c.title = words;
  });
}
// The big view of one kept mission's map (row: its /api/trails row; small: its small picture, for a mission with no layers).
// first: what it does once the map is there: 'play', or 'video' (makes the video).
async function lachesisTrailOpen(row, small, mission, first) {
  const T = PantheonTrailMap, name = (mission && mission.name) || row.name || 'mission';
  // world: the fixed map it is on, or null; known: whether where the player went is known.
  await lachesisWorldRead(); const W = typeof PantheonWorldMap === 'undefined' ? null : PantheonWorldMap, world = lachesisWorldOf(row), known = !world || lachesisWorldWay(row, world);
  const status = el('p', { class: 'dim', role: 'status' }, 'Reading the map\u2026');
  const panelsBox = el('div', { class: 'trail-panels' });
  const show = el('input', { type: 'checkbox' }); show.checked = lachesisTrailShow && known;
  const marks = el('input', { type: 'checkbox' }); marks.checked = lachesisTrailKept(LACHESIS_TRAIL_MARKS, true);
  const order = el('input', { type: 'checkbox' }); order.checked = lachesisTrailKept(LACHESIS_TRAIL_ORDER, false);
  const doors = el('input', { type: 'checkbox' }); doors.checked = lachesisTrailKept(LACHESIS_TRAIL_DOORS, true);
  const events = el('input', { type: 'checkbox' }); events.checked = lachesisTrailKept(LACHESIS_TRAIL_EVENTS, false);
  const north = el('input', { type: 'checkbox' }); north.checked = lachesisTrailKept(LACHESIS_TRAIL_NORTH, true);
  const times = el('input', { type: 'checkbox' }); times.checked = lachesisTrailKept(LACHESIS_TRAIL_TIMES, false);
  const eventsBox = el('aside', { class: 'trail-events', 'aria-label': 'What happened' });
  const legend = el('p', { class: 'dim trail-legend' });
  const saveBtn = el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Save as picture');
  const videoBtn = el('button', { class: 'btn btn-secondary', type: 'button', hidden: '' }, 'Make a video');
  // The playback's bar: play, the time (with a tick for each event), how fast, and what happened last.
  const playBtn = el('button', { class: 'btn btn-secondary btn-small trail-play', type: 'button' }, 'Play');
  const slide = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: '1000', 'aria-label': 'Time in the mission' });
  const ticks = el('div', { class: 'trail-ticks', 'aria-hidden': 'true' }), clock = el('span', { class: 'trail-clock' });
  const speed = el('select', { 'aria-label': 'How fast to play' }, ...[1, 5, 10, 20, 40, 80].map(v => el('option', { value: String(v) }, v === 1 ? 'Real time' : v + '\u00d7 speed')));
  const last = el('p', { class: 'trail-last' });
  const playBar = el('div', { class: 'trail-playback', hidden: '' }, playBtn, el('div', { class: 'trail-slide' }, ticks, slide), clock, speed, last);
  // What was guarded: a line of its health under the slider, on the same times, and its value at the moment shown.
  const guarded = T.healthOf(row); let gauges = [];
  let playing = 0;   // the running animation frame, 0 while paused
  let film = null, filmed = null;   // the video being made ({ stop }), and the one that is ready ({ blob, mime, ext })
  const close = () => { if (film) film.stop(); if (playing) cancelAnimationFrame(playing); playing = 0; dlg.close(); dlg.remove(); };
  const toggle = (box, words, on) => el('label', { class: 'trail-toggle', hidden: on ? null : '' }, box, words), happened = !world || (row.events || []).length > 0;
  const placesBox = el('div', { class: 'trail-events' });   // a fixed map's kinds of place
  const dlg = el('dialog', { class: 'trail-dialog', 'aria-label': 'The map of ' + name },
    el('div', { class: 'trail-box' },
      el('div', { class: 'share-head' }, el('h2', {}, 'Map: ' + name), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')),
      el('div', { class: 'row-actions' }, toggle(show, ' Show where I went', known),
        toggle(order, ' Colour it from start to end', known),
        toggle(marks, ' Mark spawn and extraction', known),
        toggle(doors, ' Mark doors between tiles', !world),
        toggle(events, ' Show what happened where', happened),
        toggle(times, ' Show times', happened),
        toggle(north, ' Start direction up', !world), saveBtn, videoBtn),
      status, playBar, legend, el('div', { class: 'trail-side' }, world ? el('div', { class: 'trail-column' }, placesBox, eventsBox) : eventsBox, panelsBox),
      world ? el('p', { class: 'dim' }, 'This map is the same in every mission, so Pantheon has all of it, drawn from the WARFRAME Wiki\u2019s ' + world.name + ' map (CC BY-NC-SA 3.0). Point at a mark for its name. ' + (!known ? '' :
        'Where you went comes from the game\u2019s log. It gives your exact place only now and then; between those, the path is cut into short strokes and estimated from where the game woke enemies and animals near you or your squad. ' +
        'It can be 150 metres off there. It is dashed where the log gave no place for a minute and a half or more.')) : el('p', { class: 'dim' }, 'The game\u2019s map as Pantheon stitched it from the big map or the corner minimap, each level its own panel. ' +
        'The path goes from the green dot to the red one, and is dashed where the map was hidden or your place wasn\u2019t sure for a moment. ' +
        'Where it is cut into short strokes only one of Pantheon\u2019s two ways of finding your place was sure. ' +
        'Spawn and extraction are where you were when the game\u2019s log says the mission began and you left it. ' +
        'When Pantheon didn\u2019t see you then, or you didn\u2019t extract, the marks are \u201cFirst seen\u201d and \u201cLast seen\u201d. ' +
        'A door is marked where one tile ends and the next begins; where Pantheon isn\u2019t sure of a tile\u2019s edge there is no mark.')));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');

  // (Review 0.1.92, #7) A read that failed (the helper busy or slow, an answer that can't be drawn) is said as such,
  // with Try again. Only "no big map kept for it" (the helper's 404) means the small picture. Before, a failed read was
  // shown as a map "kept small", which isn't true of a mission that has its layers.
  let layers = null, read = 'none';
  if (!world) try { layers = await api('/api/trails/layers?at=' + Number(row.startedAt)); read = 'ok'; }
  catch (e) { layers = null; read = /HTTP 404$/.test(String(e && e.message)) ? 'none' : 'failed'; }
  const path = world ? W.pathOf(lachesisWorld.data, world, row, W.SIDE) : layers ? T.parse(layers.path) : null;
  if (path && Math.abs(Number(row.clockOffMs)) <= 5000) path.clock += Number(row.clockOffMs);   // the log's times to the PC's clock
  const map = world ? lachesisWorldCanvas(world, W.SIDE, true) : layers && path ? await lachesisTrailImage(layers.map) : null;
  // The marks go on the map's own canvas, so the picture and the video have them too; spots: what the pointer finds there.
  let spots = []; const kinds = world ? lachesisWorldKinds() : {}, shown = key => (typeof kinds[key] === 'boolean' ? kinds[key] : W.KINDS.some(k => k.key === key && k.on));
  const drawWorld = () => { const g = map.getContext('2d'); W.draw(g, lachesisWorld.data, world, W.SIDE, true); spots = W.drawMarks(g, lachesisWorld.data, world, W.SIDE, shown); };
  if (read === 'ok' && !map) read = 'failed';
  if (read === 'none' && small === undefined) { small = await lachesisTrailSmall(row); if (small === undefined) read = 'failed'; }
  if (!map) marks.disabled = order.disabled = doors.disabled = events.disabled = times.disabled = north.disabled = true;
  if (read === 'failed') {
    show.disabled = true;
    status.textContent = 'The map couldn\u2019t be read. ';
    status.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { close(); lachesisTrailOpen(row, small, mission, first); } }, 'Try again'));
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
  if (world) {
    status.textContent = known ? '' : row.atlas ? 'The whole map. Missions you play here show up on it under Map replays.'
      : !world.scale ? 'Where you went can\u2019t be drawn on this map yet: Pantheon hasn\u2019t worked out how the game\u2019s log lies on it.'
        : row.place ? 'The game\u2019s log didn\u2019t say where you were in this mission.' : 'This mission was kept before Pantheon noted where you were in the open worlds, so only the map is shown.';
  } else status.textContent = lachesisTrailDrawn(row) ? lachesisTrailDrawn(row) : lachesisTrailLate(row, path) ? lachesisTrailLate(row, path) : row.whole === false ? 'Part of this map is missing: a level was bigger than Pantheon keeps.'
    : row.whole === true ? '' : 'This map was saved before Pantheon kept whole levels: the beginning of a long level may be missing.';
  // Each level its own canvas: its part of the map, the trail over it while the toggle is on.
  // view: the path as shown: as kept (the way you first went is up), or each level turned the way its tiles always stand.
  const kept = { path, cut: null }, fixed = path.north ? T.turned(path) : kept;
  const kindName = mission && mission.missionType && typeof missionTypeLabel === 'function' ? missionTypeLabel(mission.missionType) : '';
  // An icon of the legend and the list, drawn as on the map.
  const iconOf = type => { const c = el('canvas', { class: 'trail-event', width: '40', height: '40', 'aria-hidden': 'true' }); T.drawIcon(c.getContext('2d'), type, 20, 20, 17); return c; };
  let hits = [];   // a list a level: where its events' icons are, for the words on hover
  let view = kept, way = [], found = {}, told = { placed: [], rest: [] };
  // run: the mission as it went (null: its map has no times); at: the moment shown (ms, the path's clock; null: the whole mission).
  let run = null, at = null, moment = null, canvases = [];
  const look = () => { view = north.checked ? kept : fixed; way = T.wayOf(view.path); found = T.marksOf(view.path, mission); told = T.eventsOf(view.path, row, kindName); run = T.playback(view.path, told); };
  // Level i's part of the kept picture on g, with its top left at dx, dy.
  const base = (g, i, dx, dy) => {
    const p = path.panels[i], v = view.path.panels[i];
    if (!view.cut || !view.cut[i].turn) { g.drawImage(map, p.x, p.y, p.w, p.h, dx, dy, p.w, p.h); return; }
    g.save(); g.translate(dx + v.w / 2, dy + v.h / 2); g.rotate(view.cut[i].turn); g.drawImage(map, p.x, p.y, p.w, p.h, -p.w / 2, -p.h / 2, p.w, p.h); g.restore();
  };
  const began = (mission && mission.spawnedAt) || Number(row.startedAt), clockOf = at => { const s = Math.max(0, Math.round((at - began) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  // Panel i's trail and marks on g, the panel's top left at dx, dy of a picture of w by h.
  const over = (g, i, dx, dy, w, h) => {
    const path = view.path, p = path.panels[i];
    if (moment) return then(g, i, dx, dy, w, h);
    if (doors.checked) T.drawDoors(g, path, p, dx, dy);
    if (show.checked) { T.drawPanel(g, path, p, dx, dy, order.checked ? way[i] : null); T.drawJumps(g, path, p, dx, dy); }
    const on = events.checked ? T.drawEvents(g, path, p, told.placed.filter(e => e.panel === i), dx, dy, times.checked ? clockOf : null) : [];
    if (marks.checked) for (const m of [found.start, found.end]) if (m && m.panel === i) T.drawMark(g, path, p, m, dx, dy, w, h);
    return on;
  };
  // The same at a moment of the playback: what was walked and had happened by then, the player, and what has just happened.
  // How long an event stays fresh is told in the viewer's time, so it is seen at any speed.
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pace = 0;   // the video's own speed while it is made
  const rate = () => pace || Number(speed.value);
  const FRESH = 2500, fresh = () => moment.told.placed.concat(moment.told.rest).filter(e => at - run.whenOf(e) < FRESH * rate()).sort((a, b) => a.n - b.n);
  const then = (g, i, dx, dy, w, h) => {
    const path = moment.path, p = path.panels[i];
    if (doors.checked) T.drawDoors(g, path, p, dx, dy);
    if (show.checked) { T.drawPanel(g, path, p, dx, dy, order.checked ? T.wayOf(path)[i] : null); T.drawJumps(g, path, p, dx, dy); }
    const young = fresh().filter(e => e.panel === i), on = T.drawEvents(g, path, p, moment.told.placed.filter(e => e.panel === i && !young.includes(e)), dx, dy, times.checked ? clockOf : null);
    if (marks.checked && found.start && found.start.panel === i && p.start) T.drawMark(g, path, p, found.start, dx, dy, w, h);
    moment.active.filter(e => e.panel === i && !young.includes(e)).forEach(e => T.drawActive(g, path, p, e, dx, dy));
    young.forEach((e, k) => T.drawFresh(g, path, p, e, calm ? 0.5 : (at - run.whenOf(e)) / (FRESH * rate()), k === young.length - 1 ? e.text : '', dx, dy, w, h));
    if (moment.now && moment.now.panel === i) T.drawPlayer(g, path, p, moment.now, dx, dy);
    return on;
  };
  // Paints the panels as they stand at the moment shown, on the canvases that are there.
  const paint = () => {
    moment = run && at !== null ? run.at(at) : null;
    panelsBox.classList.toggle('playing', !!moment);   // the whole map in sight while it plays
    view.path.panels.forEach((p, i) => { const c = canvases[i]; if (!c) return; const g = c.getContext('2d'); g.clearRect(0, 0, p.w, p.h); base(g, i, 0, 0); hits[i] = over(g, i, 0, 0, p.w, p.h); });
    if (!run) return;
    const shown = at === null ? run.to : at; slide.value = String(Math.round((shown - run.from) / (run.to - run.from) * 1000));
    clock.textContent = clockOf(shown - path.clock) + ' of ' + clockOf(run.to - path.clock); slide.setAttribute('aria-valuetext', clock.textContent);
    const pct = v => Math.round(v * 100) + '%', count = v => Math.round(v).toLocaleString(PantheonFormat.locale());
    for (const q of gauges) {
      const v = at === null ? null : T.healthAt(q.of, at), x = (shown - run.from) / (run.to - run.from) * 1000;
      q.at.setAttribute('x1', x); q.at.setAttribute('x2', x);
      q.word.textContent = at === null ? 'lowest ' + pct(Math.min(1, q.of.low / q.of.max)) : !v ? 'not read' : pct(v.share) + (q.of.unit === 'percent' ? '' : ' (' + count(v.value) + ')');
    }
    const now = moment ? fresh() : [], e = now[now.length - 1];
    last.textContent = e ? clockOf(e.at) + '  ' + e.text + (e.panel === undefined ? ' (your place wasn\u2019t known)' : '') : '';
    for (const li of eventsBox.querySelectorAll('ol li')) li.classList.toggle('now', !!e && li.dataset.n === String(e.n));
  };
  // Plays on from the moment shown (from the beginning once it is over), at most some 30 pictures a second.
  const stop = () => { if (playing) cancelAnimationFrame(playing); playing = 0; playBtn.textContent = 'Play'; };
  const play = () => {
    if (at === null || at >= run.to) at = run.from;
    let was = 0; playBtn.textContent = 'Pause';
    const step = t => {
      if (!was) was = t;
      if (t - was >= 30) { at = at + Math.min(250, t - was) * Number(speed.value); was = t; if (at >= run.to) { at = null; stop(); paint(); return; } paint(); }
      playing = requestAnimationFrame(step);
    };
    paint(); playing = requestAnimationFrame(step);
  };
  playBtn.addEventListener('click', () => { if (playing) stop(); else if (run) play(); });
  slide.addEventListener('input', () => { if (!run) return; const v = Number(slide.value); at = v >= 1000 ? null : run.from + (run.to - run.from) * v / 1000; if (at === null) stop(); paint(); });
  const draw = () => {
    look(); const path = view.path; playBar.hidden = !run;
    filmed = null; videoBtn.textContent = 'Make a video'; videoBtn.hidden = !run || typeof PantheonClip === 'undefined' || !PantheonClip.kind();
    if (run) ticks.replaceChildren(...told.placed.concat(told.rest).filter(e => run.whenOf(e) >= run.from && run.whenOf(e) <= run.to).map(e => el('span', { style: 'left:' + ((run.whenOf(e) - run.from) / (run.to - run.from) * 100).toFixed(2) + '%;background:' + e.type.colour })));
    for (const q of gauges) q.parts.forEach(n => n.remove());
    gauges = !run ? [] : guarded.map(h => {
      const x = v => Math.max(0, Math.min(1000, (v - run.from) / (run.to - run.from) * 1000)), svg = (tag, at) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) n.setAttribute(k, at[k]); return n; };
      const line = svg('line', { y1: 0, y2: 30, class: 'trail-health-at' }), chart = svg('svg', { viewBox: '0 0 1000 30', preserveAspectRatio: 'none', class: 'trail-health', role: 'img', 'aria-label': h.name + ' over the mission, lowest ' + Math.round(h.low / h.max * 100) + '%' });
      const spans = T.healthSpans(h).filter(s => s.to >= run.from && s.from <= run.to);
      chart.append(svg('path', { class: 'trail-health-' + (h.unit === 'shield' ? 'shield' : h.unit === 'percent' && h.key !== 'boss' ? 'percent' : 'health'), d: spans.map(s => 'M' + x(s.from).toFixed(1) + ' 30V' + (30 - 29 * s.share).toFixed(1) + 'H' + Math.max(x(s.to), x(s.from) + 1).toFixed(1) + 'V30Z').join('') }), line);
      const word = el('span', { class: 'trail-health-word' }), parts = [el('span', { class: 'trail-health-name' }, h.name), chart, word];
      last.before(...parts); return { of: h, at: line, word, parts };
    });
    order.disabled = !show.checked; hits = [];
    const seen = path.panels.reduce((all, p) => all.concat(p.doors || []), []);
    // A map without the whole-map part has no doors to mark.
    doors.disabled = !path.panels.some(p => p.doors);
    // What happened, in order, beside the map: also what Pantheon can't put on it.
    const all = told.placed.concat(told.rest).sort((a, b) => a.n - b.n);
    events.disabled = !all.length; events.parentElement.title = all.length ? '' : 'No events were kept for this mission.';
    times.disabled = events.disabled || !events.checked;
    // (2026-12-25, the owner: "a legend next to the map for each type of event based on what's seen in that mission and
    // mission type") The types seen, then each event with its time.
    eventsBox.replaceChildren(...(events.checked && all.length ? [
      el('h3', {}, kindName ? 'Events: ' + kindName : 'Events'),
      el('ul', { class: 'trail-types' }, ...T.legendOf(told).map(o => el('li', {}, iconOf(o.type), o.type.name + ' \u00d7' + o.count + (o.off ? ' (' + (o.off === o.count ? '' : o.off + ' ') + 'not on the map)' : '')))),
      told.rest.length ? el('p', { class: 'dim' }, 'Not on the map: Pantheon didn\u2019t know where you were at that moment.') : null,
      el('details', {}, el('summary', {}, 'All ' + all.length + ' in order'), el('ol', {}, ...all.map(e => el('li', { 'data-n': String(e.n), title: new Date(e.at).toLocaleTimeString(PantheonFormat.locale()), class: e.panel === undefined ? 'dim' : '' }, iconOf(e.type), clockOf(e.at) + '  ' + e.text))))].filter(Boolean) : []));
    const key = doors.checked && seen.length ? ['Doors: '].concat(...[2, 1, 0].map(s => [el('span', { class: 'trail-door', style: 'background:' + T.DOORS[s] }), ' ' + T.DOOR_WORDS[s] + ' (' + seen.filter(d => d.state === s).length + ')' + (s ? ' ' : '. ')])) : [];
    north.disabled = !path.north; north.parentElement.title = path.north ? 'Off: a tile stands the same way in every mission, so maps are easier to compare.' : 'This map was kept before Pantheon turned maps.';
    if (path.north) key.push(north.checked ? 'Up is the way you first went. ' : 'Tiles stand the same way as in your other missions. ');
    if (T.finishedWords(path)) key.push(T.finishedWords(path));
    // How much of the way two sources agree on, and the jumps on this map.
    const sure = show.checked && !world ? T.checkedPart(path) : null, jumps = path.panels.reduce((all, p) => all.concat(p.jumps || []), []);
    if (sure !== null) key.push('Path confirmed by two sources: ' + (sure === 1 ? 100 : Math.min(99, Math.floor(sure * 100))) + '%. ');
    const rings = jumps.filter(q => !q.blink), blinks = jumps.length - rings.length;
    if (show.checked && blinks) key.push('Blue dots: you teleported (' + (blinks === 1 ? 'once' : blinks + ' times') + '). ');
    if (show.checked && rings.length) key.push('Numbered rings: ' + (rings.every(q => q.beacon) ? 'in and out of a teleport beacon. ' : rings.some(q => q.beacon) ? 'in and out of a teleport beacon (green) or another jump. ' : 'you were moved from one to the other. '));
    legend.replaceChildren(...key, ...(show.checked && order.checked ? ['Start ', el('span', { class: 'trail-ramp', style: 'background:linear-gradient(90deg,' + [0, 1, 2, 3].map(i => T.colourAt(i / 3)).join(',') + ')' }), ' End'] : []));
    canvases = [];
    panelsBox.replaceChildren(...path.panels.map((p, i) => {
      const c = el('canvas', { class: 'trail-panel', width: String(p.w), height: String(p.h), role: 'img',
        'aria-label': (path.panels.length > 1 ? 'Level ' + (i + 1) + ' of ' + name : 'The map of ' + name) + (show.checked ? ', with where you went' : '') });
      canvases[i] = c;
      const at = (x, y) => o => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
      lachesisTrailHover(c, (x, y) => (hits[i] || []).filter(at(x, y)).map(o => o.events.map(e => clockOf(e.at) + ' (' + new Date(e.at).toLocaleTimeString(PantheonFormat.locale()) + ')  ' + e.text).join('\n')).concat(spots.filter(at(x, y)).map(o => o.words)).join('\n'));
      return path.panels.length > 1 ? el('figure', { class: 'trail-level' }, c, el('figcaption', { class: 'dim' }, 'Level ' + (i + 1))) : c;
    }));
    paint();
  };
  show.addEventListener('change', () => { lachesisTrailShow = show.checked; draw(); });
  marks.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_MARKS, marks.checked); draw(); });
  doors.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_DOORS, doors.checked); draw(); });
  events.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_EVENTS, events.checked); draw(); });
  times.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_TIMES, times.checked); draw(); });
  north.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_NORTH, north.checked); draw(); });
  order.addEventListener('change', () => { lachesisTrailKeep(LACHESIS_TRAIL_ORDER, order.checked); draw(); });
  if (world) {
    drawWorld();
    placesBox.append(el('h3', {}, 'Places'), el('ul', { class: 'trail-types' }, ...W.kindsOf(world).map(o => {
      const box = el('input', { type: 'checkbox' }); box.checked = shown(o.kind.key);
      box.addEventListener('change', () => { kinds[o.kind.key] = box.checked; try { localStorage.setItem(LACHESIS_WORLD_KINDS, JSON.stringify(kinds)); } catch (e) { /* this view only */ } filmed = null; videoBtn.textContent = 'Make a video'; drawWorld(); paint(); });
      return el('li', {}, el('label', { class: 'trail-toggle' }, box, iconOf(o.kind), ' ' + o.kind.names + ' (' + o.count + ')'));
    })));
  }
  draw();
  // At first so fast that the mission takes at most a minute.
  if (run) speed.value = String([5, 10, 20, 40].find(v => (run.to - run.from) / v <= 60000) || 80);
  saveBtn.removeAttribute('disabled');
  // The PNG: the whole map (the levels side by side, as kept), with the trail while the toggle is on.
  saveBtn.addEventListener('click', async () => {
    const all = view.path, types = events.checked ? T.legendOf(told) : [], line = 34, side = types.length ? 300 : 0;
    const c = el('canvas', { width: String(all.w + side), height: String(Math.max(all.h, types.length * line + 20)) }), g = c.getContext('2d');
    // The legend on the left, as in the view.
    g.fillStyle = 'rgb(24,20,18)'; g.fillRect(0, 0, c.width, c.height);
    all.panels.forEach((p, i) => { base(g, i, p.x + side, p.y); over(g, i, p.x + side, p.y, all.w + side, all.h); });
    if (side) { g.font = '16px "Segoe UI", sans-serif'; g.textBaseline = 'middle'; types.forEach((o, i) => { T.drawIcon(g, o.type, 26, 27 + i * line, 12); g.fillStyle = 'rgb(255,255,255)'; g.fillText(o.type.name + ' \u00d7' + o.count, 48, 27 + i * line, side - 54); }); }
    const r = await lachesisTrailSave(c, T.fileName(name, row.startedAt, show.checked));
    status.textContent = lachesisTrailSaveWords(r, show.checked ? ', with where you went.' : ', the map alone.');
  });
  // (2026-12-27, the owner: map replays to export) The video: the playback with the choices above, the mission's name and time
  // round it, at most LACHESIS_VIDEO_LONG long, then the whole map for a moment. The events' words never hold a name of a
  // squad mate (the log's reader writes "A squad mate"), so neither does the video.
  let halted = false;   // stopped by the player
  const choices = [show, order, marks, doors, events, times, north, speed, slide, playBtn, saveBtn].concat(Array.from(placesBox.querySelectorAll('input')));
  videoBtn.addEventListener('click', async () => {
    if (film) { halted = true; film.stop(); return; }
    if (filmed) {
      const r = await friendsSaveBlob(filmed.blob, T.fileName(name, row.startedAt, true).replace(/\.png$/, filmed.ext), 'Video', filmed.mime, filmed.ext);
      status.textContent = lachesisTrailSaveWords(r); return;
    }
    halted = false; stop(); const were = choices.map(c => c.disabled); choices.forEach(c => { c.disabled = true; });
    const W = 1280, H = 720, TOP = 64, FOOT = 52, whole = view.path, fit = Math.min((W - 48) / whole.w, (H - TOP - FOOT) / whole.h, 2);
    // Lines and marks as thick in the video as on the page, however much the map is made smaller.
    view = { cut: view.cut, path: Object.assign({}, whole, { line: Math.max(whole.line, 3.5 / fit), dot: Math.max(whole.dot, 8 / fit) }) }; run = T.playback(view.path, told);
    const left = (W - whole.w * fit) / 2, top = TOP + (H - TOP - FOOT - whole.h * fit) / 2, canvasOf = () => { const c = el('canvas', { width: String(W), height: String(H) }); return c; };
    const sheet = canvasOf(), c = canvasOf(), g = c.getContext('2d'), length = run.to - run.from, long = Math.max(4000, Math.min(LACHESIS_VIDEO_LONG, length / 5));
    const onMap = (g, f) => { g.save(); g.translate(left, top); g.scale(fit, fit); whole.panels.forEach((p, i) => { g.save(); g.translate(p.x, p.y); f(g, i, p); g.restore(); }); g.restore(); };
    const s = sheet.getContext('2d'); s.fillStyle = 'rgb(24,20,18)'; s.fillRect(0, 0, W, H); onMap(s, (g, i) => base(g, i, 0, 0));
    s.textBaseline = 'middle'; s.fillStyle = 'rgb(255,255,255)'; s.font = '600 26px "Segoe UI", sans-serif'; s.fillText(name, 24, TOP / 2, 760);
    const by = Math.min(760, s.measureText(name).width) + 40; s.fillStyle = 'rgb(170,175,190)'; s.font = '18px "Segoe UI", sans-serif'; if (kindName && kindName !== name) s.fillText(kindName, by, TOP / 2 + 2, W - by - 200);
    s.textAlign = 'right'; s.fillText('Made with Pantheon', W - 24, H - FOOT / 2);
    pace = length / long;
    const shot = ms => {
      at = ms >= long ? null : run.from + ms * pace; paint();
      g.drawImage(sheet, 0, 0); onMap(g, (g, i, p) => over(g, i, 0, 0, p.w, p.h));
      g.textBaseline = 'middle'; g.fillStyle = 'rgb(255,255,255)'; g.font = '20px "Segoe UI", sans-serif'; g.textAlign = 'right'; g.fillText(clock.textContent, W - 24, TOP / 2);
      g.textAlign = 'left'; if (last.textContent) g.fillText(last.textContent, 24, H - FOOT / 2, W - 260);
    };
    videoBtn.textContent = 'Stop'; let said = -1;
    film = PantheonClip.film(c, long + 2500, shot, share => { const n = Math.floor(share * 100); if (n !== said) { said = n; status.textContent = 'Making the video: ' + n + '%. Keep Pantheon in view.'; } });
    const made = await film.done; film = null; pace = 0; at = null;
    choices.forEach((c, i) => { c.disabled = were[i]; });
    draw(); filmed = made;
    if (made) { videoBtn.textContent = 'Save the video'; status.textContent = 'The video is ready (' + PantheonFormat.num(Math.max(0.1, Math.round(made.blob.size / 104858) / 10)) + ' MB).'; }
    else status.textContent = halted ? 'The video was stopped.' : 'The video couldn\u2019t be made.';
  });
  if (run && first === 'play') play(); else if (!videoBtn.hidden && first === 'video') videoBtn.click();
}
