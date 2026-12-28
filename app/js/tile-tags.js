// What happens in each map tile, on Daedalus: the tags of a tile on its card and its large view, and, on Correct tiles, a
// card to say which are right or wrong and to add one ("All of it needs to be editable in the app"). Only the maintainer's
// development build may change them: the helper answers edit: false elsewhere (/api/tiles/tags, helper/PantheonTileTags.cs).
// Words and order: engine/tile-tags.js. Uses the page's shared helpers (el, api), tiles.js and tile-fix.js.
'use strict';

const tileTags = { kinds: [], all: {}, common: {}, edit: false, asked: null, busy: false, note: '', past: new Set(), read: null, add: { kind: '', mission: '', label: '' }, put: null, on: null };   // all: tile -> its tags; common: tile -> what the common tiles say of it; past: tiles gone past in this visit; read: how the reading of kept missions goes; add: what is being added; put: the tag whose spots are being placed by clicks, with from: the spot being moved; on: the chosen spot { tag, spot }

// Read again with the library. Without an answer the page works as before and keeps the tags it had.
function tileTagsLoad() {
  if (tileTags.asked) return tileTags.asked;
  tileTags.asked = api('/api/tiles/tags').then(r => { tileTags.kinds = r.kinds || []; tileTags.all = r.tags || {}; tileTags.edit = !!r.edit; return true; }, () => false).then(ok => { tileTags.asked = null; return ok; });
  return tileTags.asked;
}
function tileTagsOf(ref) { return tileTags.all[ref] || []; }
// The answer of /api/tiles: other players' tags, on the common tiles and on the player's own. For show alone, never in the cards of Correct tiles.
function tileTagsCommon(r) { const all = Object.assign({}, r.commonTags); for (const t of r.tiles || []) if (Array.isArray(t.tags)) all[t.ref] = t.tags; tileTags.common = all; }
function tileTagsSeen(ref) { return PantheonTileTags.joined(tileTagsOf(ref), tileTags.common[ref]); }
function tileTagsShape(tile) { const s = PantheonTileTags.shapeOf(tileTags.kinds, tile, tileTagsSeen(tile.ref)); return s ? s.name : ''; }
function tileTagsNames(ref) { const n = PantheonTileTags.names(tileTags.kinds, tileTagsSeen(ref)); return n.length ? el('span', { class: 'tile-tags' }, n.join(' \u00b7 ')) : null; }
// A tag with exact spots has a number, the same on its line and in its dots.
function tileTagsNumbers(tags) { return tags.filter(t => PantheonTileTags.spotsShown(t).length); }
function tileTagsKey(n) { return n > 0 ? el('span', { class: 'tile-spot-key' }, String(n)) : null; }
function tileTagsLines(ref) { const all = PantheonTileTags.shown(tileTags.kinds, tileTagsSeen(ref)), numbered = tileTagsNumbers(all); return all.map(t => el('li', {}, tileTagsKey(numbered.indexOf(t) + 1), PantheonTileTags.line(tileTags.kinds, t))); }
function tileTagsDot(words, n, s, x, y, css) {
  const g = tileSvg('g', { class: 'tile-tag-dot' + (PantheonTileTags.spotWeak(s) ? ' weak' : '') + (css || ''), 'aria-label': words }), title = tileSvg('title', {}), cx = x + 2 * s.x, cy = y + 2 * s.y; title.textContent = words;
  const number = tileSvg('text', { x: cx, y: cy + 3, 'text-anchor': 'middle' }); number.textContent = String(n); g.append(title, tileSvg('circle', { cx, cy, r: 6 }), number); return g;
}
function tileTagsSpotWords(t, s) { return PantheonTileTags.title(tileTags.kinds, t) + ': ' + PantheonTileTags.spotSure(s); }
// Where they are, on a drawing whose middle lies at x, y (it has two cells to a map pixel).
function tileTagsDots(ref, x, y) {
  const P = PantheonTileTags; return tileTagsNumbers(P.shown(tileTags.kinds, tileTagsSeen(ref))).flatMap((t, i) => P.spotsShown(t).map(s => tileTagsDot(tileTagsSpotWords(t, s), i + 1, s, x, y)));
}

// ---- single spots, on Correct tiles with one tile open: chosen by a click on a dot, put in by a click on the drawing ----
function tileTagsIsOpen(ref) { const s = tileFix.scene; return !!s && s.id === 'tile:' + ref; }
function tileTagsBody(t, more) { return Object.assign({ kind: t.kind, mission: t.mission, label: t.label }, more); }
// The dots on the open tile, each to be chosen; those called wrong are shown faint, so that they can be taken back.
function tileTagsStage(s) {
  if (!tileTags.edit || !s.id.startsWith('tile:') || s.id.split(':').length !== 2) return []; const ref = s.id.slice(5), t0 = tileFixTile(ref); if (!t0) return [];
  const P = PantheonTileTags, own = P.listed(tileTags.kinds, tileTagsOf(ref)).filter(t => t.by !== 'no'), numbered = tileTagsNumbers(own), on = tileTags.on;
  return own.flatMap(t => P.spots(t).map(q => {
    const now = !!on && P.same(on.tag, t) && on.spot.x === q.x && on.spot.y === q.y, g = tileTagsDot(tileTagsSpotWords(t, q), numbered.indexOf(t) + 1 || '\u00d7', q, s.w / 2, s.h / 2, (q.by === 'no' ? ' gone' : '') + (now ? ' on' : ''));
    const act = () => { tileTags.on = { tag: t, spot: q }; tileTags.note = ''; tileFixDraw(); }; g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0');
    g.addEventListener('click', e => { if (tileFix.mode === 'select') { e.stopPropagation(); act(); } }); g.addEventListener('keydown', e => { if (tileFix.mode === 'select' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(); } }); return g;
  }));
}
async function tileTagsPut(ref, tag, from) {
  if (!tileTagsIsOpen(ref)) await tileFixOpen('tile:' + ref); if (!tileTagsIsOpen(ref)) return;
  tileTags.put = { ref, tag, from: from || null }; tileTags.on = null; tileTags.note = ''; tileFixMode('spot');
}
// A click on the drawing while spots are being placed. The next click places another one; a moved one is moved once.
async function tileTagsPlace(s, x, y) {
  const p = tileTags.put, here = [Math.round((x - s.w / 2) / 2), Math.round((y - s.h / 2) / 2)]; if (!p || tileTags.busy) return;
  await tileTagsSay(p.ref, p.from ? 'spot-move' : 'spot', tileTagsBody(p.tag, p.from ? { at: p.from, to: here } : { at: here })); if (p.from && !tileTags.note) tileFixMode('select');
}
function tileTagsPutCard() {
  const p = tileTags.put, name = p ? PantheonTileTags.title(tileTags.kinds, p.tag) : '';
  return el('section', { class: 'card tile-fix-card' }, el('h3', {}, (p && p.from ? 'Move: ' : 'Where it is: ') + name), el('p', {}, p && p.from ? 'Click where it really is.' : 'Click on the drawing where it is. Each click adds one more spot.'),
    tileTags.note ? el('p', { role: 'status' }, tileTags.note) : null, el('div', { class: 'row-actions' }, tileFixButton('Done', () => { tileTags.put = null; tileTags.note = ''; tileFixMode('select'); }, 'btn-main')));
}
function tileTagsSpotCard(ref) {
  const on = tileTags.on, P = PantheonTileTags; if (!on || !tileTagsIsOpen(ref)) return null;
  const tag = tileTagsOf(ref).find(t => P.same(t, on.tag)), s = tag && P.spots(tag).find(q => q.x === on.spot.x && q.y === on.spot.y); if (!s) return null;
  const say = what => () => tileTagsSay(ref, what, tileTagsBody(tag, { at: [s.x, s.y] })), button = (words, act, look) => { const b = tileFixButton(words, act, look); if (tileTags.busy) b.setAttribute('disabled', ''); return b; };
  return el('section', { class: 'card tile-fix-card' }, el('h3', {}, 'This spot'), el('p', {}, tileTagsSpotWords(tag, s) + '.'), el('div', { class: 'row-actions' },
    s.by === '' ? button('Right', say('spot'), 'btn-main') : null, s.by !== 'no' ? button(s.n ? 'Not here' : 'Remove', say('spot-no')) : null, s.by !== 'no' ? button('Move', () => tileTagsPut(ref, tag, [s.x, s.y])) : null, s.by && s.n ? button('Take back', say('spot-back')) : null,
    tileFixButton('Close', () => { tileTags.on = null; tileFixDraw(); })));
}

// A person's word on a tag: 'yes', 'no', or 'back', or on one spot of it (tag.at): 'spot', 'spot-no', 'spot-back', 'spot-move' (to tag.to). instead: tags whose word is taken back first (a tile has one shape).
async function tileTagsSay(tile, what, tag, instead) {
  if (tileTags.busy) return; tileTags.busy = true; tileTags.note = 'Saving\u2026'; tileFixDraw(); let problem = '';
  try {
    for (const [ask, t] of [...(instead || []).map(t => ['back', t]), [what, tag]]) {
      const r = await api('/api/tiles/tags', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ tile, do: ask, kind: t.kind, mission: t.mission, label: t.label }, ask.startsWith('spot') ? { at: t.at } : {}, t.to ? { to: t.to } : {})) });
      problem = r.off ? 'Tags can be changed only in the development build.' : r.problem || ''; if (problem) break;
    }
  } catch (e) { problem = 'Nothing was changed: Pantheon could not save it.'; }
  await tileTagsLoad(); if (!problem && what === 'yes') tileTags.add.label = '';
  tileTags.busy = false; tileTags.note = problem; tileFixDraw();
}
async function tileTagsNext(from) {
  if (from) tileTags.past.add(from); const ref = PantheonTileTags.waiting(tileTags.all, tileTags.past).find(r => tileFixTile(r)); tileTags.note = '';
  if (ref) await tileFixOpen('tile:' + ref); else { tileTags.past.clear(); tileFixDraw(); }
}
// How many tiles wait for a yes or no, and the way to the first. The rounds go on until each was seen once.
function tileTagsWaiting() {
  const n = tileTags.edit ? PantheonTileTags.waiting(tileTags.all, null).filter(r => tileFixTile(r)).length : 0; if (!n) return null;
  return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, PantheonFormat.plural(n, 'tile') + ' with tags to confirm.'), tileFixButton('Look at the tags', () => { tileTags.past.clear(); tileTagsNext(''); }));
}

// Missions played before Pantheon learned tags: how many can still teach some, and their reading, asked for every second while it runs.
async function tileTagsRead(start) {
  let r = null;
  try { r = await (start ? api('/api/tiles/tags', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'read' }) }) : api('/api/tiles/tags?read=1')); } catch (e) { return; }
  const was = tileTags.read; tileTags.read = r.off ? null : r;
  if (r.running) setTimeout(() => { if (document.getElementById('tileFixBody')) tileTagsRead(false); }, 1000); else if (was && was.running) await tileTagsLoad();
  tileFixDraw();
}
function tileTagsReading() {
  const r = tileTags.read; if (!r) return null; const num = PantheonFormat.num, missions = n => PantheonFormat.plural(n, 'mission');
  if (r.running) return el('div', { class: 'tile-fix-bar-top', role: 'status' }, el('span', {}, 'Reading your kept missions for tags: ' + num(r.done) + ' of ' + num(r.of) + '.'));
  if (r.left) return el('div', { class: 'tile-fix-bar-top' }, el('span', {}, missions(r.left) + ' you played before can still teach tags.'), tileFixButton('Read them', () => tileTagsRead(true)));
  return r.of ? el('div', { class: 'tile-fix-bar-top', role: 'status' }, el('span', {}, missions(r.of - r.failed) + ' read, ' + PantheonFormat.plural(r.marks, 'tag') + ' found.' + (r.failed ? ' ' + num(r.failed) + ' could not be read.' : ''))) : null;
}
// The general kinds in one row: its shape, one of four, and whether squads spawn or leave here. The chosen one is pressed;
// a shape nobody confirmed yet is marked "by its shape".
function tileTagsGeneral(ref) {
  const P = PantheonTileTags, tags = tileTagsOf(ref), now = P.shapeOf(tileTags.kinds, tileFixTile(ref), tags), said = tags.filter(t => t.by === 'yes' && P.isShape(tileTags.kinds, t.kind));
  const press = (id, on, act) => { const b = tileFixButton(P.kindName(tileTags.kinds, id), act, on ? 'btn-main' : ''); b.setAttribute('aria-pressed', String(on)); if (tileTags.busy) b.setAttribute('disabled', ''); return b; };
  const anywhere = id => { const t = tags.find(x => x.kind === id && !x.mission && x.by === 'yes'); return press(id, !!t, () => tileTagsSay(ref, t ? 'back' : 'yes', { kind: id, mission: '', label: '' })); };
  return [el('p', { class: 'dim' }, !now ? 'What kind of room is this?' : now.by ? 'You chose what kind of room this is.' : 'By its shape: ' + now.name.toLowerCase() + '. Press it to confirm, or press the right one.'),
    el('div', { class: 'row-actions' }, ...tileTags.kinds.filter(k => k.shape).map(k => press(k.id, !!now && now.by === 'yes' && now.kind === k.id, () => { const on = said.some(t => t.kind === k.id), tag = { kind: k.id, mission: '', label: '' }; tileTagsSay(ref, on ? 'back' : 'yes', tag, on ? [] : said); }))),
    el('div', { class: 'row-actions' }, anywhere('start'), anywhere('extraction'))];
}
// The card on Correct tiles for the chosen tile.
function tileTagsCard(ref) {
  if (!tileTags.edit || !tileFixTile(ref)) return null;
  const P = PantheonTileTags, tags = P.listed(tileTags.kinds, tileTagsOf(ref)), numbered = tileTagsNumbers(tags), button = (words, act, look) => { const b = tileFixButton(words, act, look); if (tileTags.busy) b.setAttribute('disabled', ''); return b; }, say = (what, t) => () => tileTagsSay(ref, what, t);
  const rows = tags.map(t => el('li', { class: t.by === 'no' ? 'tile-tag-wrong' : '' }, el('span', {}, tileTagsKey(numbered.indexOf(t) + 1), P.line(tileTags.kinds, t)),
    el('span', { class: 'row-actions' }, t.by === 'no' ? null : button('Add a spot', () => tileTagsPut(ref, tileTagsBody(t))), ...(t.by ? [button(t.n ? 'Take back' : 'Remove', say('back', t))] : [button('Right', say('yes', t), 'btn-main'), button('Wrong', say('no', t))]))));
  const add = tileTags.add, kinds = tileTags.kinds.filter(k => !k.shape); if (!kinds.some(k => k.id === add.kind)) add.kind = kinds.length ? kinds[0].id : '';
  const missions = P.missionsFor(kinds, add.kind, Object.keys(PantheonVocab.map('missionType', 'name'))); if (!missions.some(m => m.code === add.mission)) add.mission = missions[0].code;
  const choose = (name, list, now, act) => el('select', { class: 'field field-small', 'aria-label': name, onchange: e => { act(e.target.value); tileFixDraw(); } }, ...list.map(o => el('option', Object.assign({ value: o[0] }, o[0] === now ? { selected: '' } : {}), o[1])));
  const fresh = act => { const label = P.label(add.label); if (label === null) { tileTags.note = 'Use letters and digits only, for example B.'; tileFixDraw(); return; } act({ kind: add.kind, mission: add.mission, label }); };
  const about = kinds.find(k => k.id === add.kind), wait = P.waiting(tileTags.all, new Set([...tileTags.past, ref])).filter(r => tileFixTile(r)).length;
  return el('section', { class: 'card tile-fix-card' }, el('h3', {}, 'What this tile is'), ...tileTagsGeneral(ref),
    el('h3', {}, 'What happens in it'),
    rows.length ? el('ul', { class: 'tile-tag-list' }, ...rows) : el('p', { class: 'dim' }, 'Nothing learned yet. Add what you know, or let missions fill it in.'),
    el('div', { class: 'tile-tag-add' }, choose('What it is', kinds.slice().sort((a, b) => a.name.localeCompare(b.name)).map(k => [k.id, k.name]), add.kind, v => { add.kind = v; add.mission = ''; }), choose('Mission type', missions.map(m => [m.code, m.name]), add.mission, v => { add.mission = v; }),
      el('input', { class: 'field field-small', type: 'text', maxlength: '8', placeholder: 'Letter', 'aria-label': 'Its letter or number, if it has one', value: add.label, oninput: e => { add.label = e.target.value; } }),
      button('Add', () => fresh(tag => tileTagsSay(ref, 'yes', tag))), button('Show where it is', () => fresh(tag => tileTagsPut(ref, tag)))),
    about ? el('p', { class: 'dim' }, about.about) : null, tileTags.note ? el('p', { role: 'status' }, tileTags.note) : null,
    wait ? el('div', { class: 'row-actions' }, tileFixButton('Next tile with tags (' + PantheonFormat.num(wait) + ')', () => tileTagsNext(ref))) : null);
}
