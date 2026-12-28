// The last mission's big map view (app/js/lachesis-trail.js, lachesisTrailOpen) over a made-up helper and a small
// stand-in for the page's DOM (review 0.1.92, #7): a read that fails says so with Try again (it is not "kept small"),
// a mission with no big map kept shows its small picture, and a save that could not make the picture never says
// "Saved.". Made-up missions only.
// Run: node tests/js/lachesis-trail-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..', '..');
const source = f => fs.readFileSync(path.join(root, f), 'utf8');

function node(tag, attrs, kids) {
  const n = { tag, attrs: attrs || {}, kids: [], handlers: {}, checked: false, disabled: false, closed: false, _t: '' };
  Object.defineProperty(n, 'textContent', { get: () => n._t, set: v => { n._t = String(v); n.kids = []; } });   // as the DOM: setting the text drops the children
  n.append = (...k) => { for (const c of k) if (c != null && c !== false) n.kids.push(typeof c === 'string' ? { text: c } : c); };
  n.replaceChildren = (...k) => { n.kids = []; n.append(...k); };
  n.addEventListener = (ev, f) => { (n.handlers[ev] = n.handlers[ev] || []).push(f); };
  n.fire = async ev => { for (const f of n.handlers[ev] || []) await f({ target: n, preventDefault() { } }); };
  n.setAttribute = (k, v) => { n.attrs[k] = v; if (k === 'disabled') n.disabled = true; };
  n.removeAttribute = k => { delete n.attrs[k]; if (k === 'disabled') n.disabled = false; };
  n.showModal = () => { n.open = true; };
  n.close = () => { n.closed = true; };
  n.remove = () => { };
  n.getContext = () => ({ drawImage() { } });
  n.toBlob = done => done(ctx.blobMade ? { size: 1 } : null);
  for (const [k, v] of Object.entries(n.attrs)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'disabled' && v != null) n.disabled = true; }
  n.append(...(kids || []));
  return n;
}
const text = n => (n == null ? '' : n.text != null ? n.text : (n.textContent || '') + (n.kids || []).map(text).join(''));
const all = (n, pick, out = []) => { if (n && typeof n === 'object') { if (pick(n)) out.push(n); for (const k of n.kids || []) all(k, pick, out); } return out; };

const dialogs = [];
const ctx = vm.createContext({ console, setTimeout, clearTimeout, Date, JSON, Math, Number, String, Promise });
ctx.window = ctx;
vm.runInContext(source('app/js/engine/format.js'), ctx, { filename: 'format.js' });
vm.runInContext(source('app/js/engine/trail-map.js'), ctx, { filename: 'trail-map.js' });
Object.assign(ctx, {
  layersAnswer: null, saveAnswer: 'saved', blobMade: true,
  el: (tag, attrs, ...kids) => { const n = node(tag, attrs, kids); if (tag === 'dialog') dialogs.push(n); return n; },
  document: { body: { append() { } } },
  Image: class { set src(v) { this.naturalWidth = 64; this.naturalHeight = 64; setTimeout(() => (v ? this.onload : this.onerror)(), 0); } },
  api: async p => { if (/^\/api\/trails\/layers/.test(p)) { const a = ctx.layersAnswer; if (a instanceof Error) throw a; return a; } throw new Error('not made up here: ' + p); },
  friendsSaveBlob: async () => ctx.saveAnswer
});
// A missed answer is asked for again (main.js); the waits are kept here and run by the test.
const waits = [], mainSource = source('app/js/main.js').replace(/\r\n/g, '\n'), from = mainSource.indexOf('const readsFailed');
ctx.waitFor = f => { waits.push(f); return waits.length; };
vm.runInContext(mainSource.slice(from, mainSource.indexOf('// Draws a page again after such a read', from)).replace(/setTimeout\(/g, 'waitFor('), ctx, { filename: 'main.js' });
vm.runInContext(source('app/js/lachesis-trail.js'), ctx, { filename: 'lachesis-trail.js' });

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ' (' + detail + ')')); };
// Twenty turns of the timers, not a time: on a busy machine 5 ms were over before the made-up pictures had loaded.
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setTimeout(done, 0)); };
const row = { startedAt: 1700000000000, name: 'Made-up Node' }, small = 'data:image/png;base64,AAAA';
const open = async () => { await ctx.lachesisTrailOpen(row, small, { name: 'Made-up Node' }); await settle(); return dialogs[dialogs.length - 1]; };
const statusOf = d => all(d, n => n.attrs && n.attrs.role === 'status')[0];
const button = (d, words) => all(d, n => n.tag === 'button' && text(n) === words)[0];

(async () => {
  // A read that fails (the helper busy): said as such, with Try again, and not as a map kept small.
  ctx.layersAnswer = new Error('HTTP 503');
  let d = await open();
  let words = text(statusOf(d));
  check('a failed read says the map couldn\'t be read, with Try again', /couldn.t be read/.test(words) && !/kept small/.test(words) && !!button(d, 'Try again'), words);
  ctx.layersAnswer = new Error('HTTP 404');
  const again = button(d, 'Try again');
  if (again) { await again.fire('click'); await settle(); }
  check('Try again closes the view and reads the map again', d.closed && dialogs.length === 2);

  // No big map kept for it (the helper's 404): the small picture, said so.
  d = dialogs[dialogs.length - 1];
  words = text(statusOf(d));
  check('a mission with no big map kept shows its small picture', /kept small/.test(words), words);

  // Saving the small picture: a picture that couldn't be made is never "Saved.".
  ctx.blobMade = false;
  await button(d, 'Save as picture').fire('click'); await settle();
  words = text(statusOf(d));
  check('a failed save of the small picture says the picture couldn\'t be made', /couldn.t be made/.test(words) && !/Saved/.test(words), words);
  ctx.blobMade = true; ctx.saveAnswer = 'cancelled';
  await button(d, 'Save as picture').fire('click'); await settle();
  check('a cancelled save says nothing', text(statusOf(d)) === '');
  ctx.saveAnswer = 'saved';
  await button(d, 'Save as picture').fire('click'); await settle();
  check('a save that worked says Saved.', text(statusOf(d)) === 'Saved.', text(statusOf(d)));

  const told = [{ hiddenS: 40, lostS: 3 }, { hiddenS: 0, lostS: 3 }, { lostS: 43 }].map(t => ctx.lachesisTrailText(Object.assign({ movingS: 5, stillS: 0 }, t)));
  check('time without the map and a lost place are told apart, an older row says both in one', /map not on the screen 40 s · place lost 3 s/.test(told[0]) && !/screen/.test(told[1]) && /· place lost 3 s/.test(told[1]) && /map not seen or place lost 43 s/.test(told[2]), told.join(' | '));
  // The Missions list: a Map button for each mission whose big map is kept, read once for each newest mission.
  const start = 1700000000000, minute = 60000; let asked = 0; const was = ctx.api;
  ctx.api = async p => { if (p === '/api/trails') { asked++; return { trails: [{ startedAt: start + 2000, name: 'A', mapLayer: 'a' }, { startedAt: start - 30 * minute, name: 'B', mapLayer: 'b' }, { startedAt: start - 90 * minute, name: 'C', mapLayer: null }] }; } if (/^\/api\/trails\/picture/.test(p)) return { picture: small }; return was(p); };
  const missions = [{ startedAt: start }, { startedAt: start - 3 * minute }, { startedAt: start - 30 * minute }, { startedAt: start - 90 * minute }];
  ctx.lachesisTrailMaps(missions[0]); await settle();
  const pairs = ctx.lachesisTrailPairs(missions, ctx.lachesisTrailMaps(missions[0]));
  check('each kept map goes to the one mission it began with, read once', asked === 1 && Object.keys(pairs).length === 2 && pairs[start][0].name === 'A' && pairs[start - 30 * minute][0].name === 'B', asked + ' ' + JSON.stringify(pairs));
  const n = dialogs.length; ctx.layersAnswer = new Error('HTTP 404');
  const map = ctx.lachesisTrailButton(missions[2], pairs); await map.fire('click'); await settle();
  check('the button opens that mission\'s map; a mission without one has no button', dialogs.length === n + 1 && ctx.lachesisTrailButton(missions[1], pairs) === null);
  // Three maps begun while one mission ran, the first six minutes after its start (2026-12-26), one begun before it, and one after its end.
  const long = { startedAt: start, durationMs: 54 * minute }, rounds = [39, 6, 23, 60, -8].map(n => ({ startedAt: start + n * minute, name: 'R' + n }));
  const many = ctx.lachesisTrailPairs([long, missions[2]], rounds), three = ctx.lachesisTrailButton(long, many), labels = all(three, n => n.tag === 'button').map(text);
  check('maps that began later while a mission still ran are its own, oldest first, each with its button', Object.keys(many).length === 1 && many[start].map(t => t.name).join() === 'R6,R23,R39' && labels.join() === 'Map 1,Map 2,Map 3', JSON.stringify(many) + labels);
  const twice = ctx.lachesisTrailPairs([{ startedAt: start, durationMs: minute }], [{ startedAt: start - 2 * minute, name: 'far' }, { startedAt: start + 1000, name: 'near' }]);
  check('a map near a mission\'s start but not of its time is left out beside a nearer one', twice[start].map(t => t.name).join() === 'near');

  // The page looked before the trail was saved: it asks again by itself, shows it, then the better drawing, and no more after.
  const T0 = Date.now(), young = { startedAt: T0 - 5 * minute, endedAt: T0 - 5000 }; let shown = 0, loop = null, answer = { trail: null, pictureAt: '' }, pic = 'one', reads = 0;
  Object.assign(ctx, { current: 'lachesis', show: () => { shown++; }, PantheonActive: { every: (ms, fn, o) => { loop = { ms, fn, o, stopped: false }; return { stop() { loop.stopped = true; } }; } } });
  ctx.api = async p => { if (/^\/api\/trails\?near/.test(p)) { if (answer instanceof Error) throw answer; return answer; } if (/picture/.test(p)) { reads++; return { picture: pic }; } return { trails: [] }; };
  const first = ctx.lachesisTrailRow(young); await settle(); const none = ctx.lachesisTrailRow(young);
  answer = { trail: { startedAt: young.startedAt, savedAt: 1, picture: 'x.png', movingS: 5 }, pictureAt: '1' }; await loop.fn(); await settle();
  const there = ctx.lachesisTrailRow(young); await loop.fn(); await settle(); const calm = shown === 1 && reads === 1;
  answer = Object.assign({}, answer, { pictureAt: '2' }); pic = 'two'; await loop.fn(); await settle(); answer = new Error('busy'); await loop.fn(); await settle();
  const later = ctx.lachesisTrailRow(young), src = r => all(r[1], n => n.tag === 'img')[0].attrs.src;
  check('a map saved after the page looked appears by itself, then its better drawing', first === null && none === null && there && src(there) === 'one' && calm && src(later) === 'two' && shown === 2 && reads === 2, shown + ' ' + reads);
  const spoken = r => all(r[1], n => typeof n.tag === 'string').map(n => (n.kids || []).map(k => k.text || k._t || '').join(' ')).join(' ');
  answer = { trail: { startedAt: young.startedAt, savedAt: 1, picture: 'x.png', movingS: 5 }, pictureAt: '2', drawn: 'drawing' }; await loop.fn(); await settle(); const making = spoken(ctx.lachesisTrailRow(young));
  answer = Object.assign({}, answer, { trail: Object.assign({}, answer.trail), pictureAt: '3', drawn: 'whole' }); await loop.fn(); await settle(); const made = spoken(ctx.lachesisTrailRow(young));
  check('a first sketch is said to be one, until the finished map is there', /first sketch\. The finished map is being drawn/.test(making) && !/sketch/.test(made), making + ' | ' + made);
  const kept = loop; ctx.lachesisTrailRow({ startedAt: T0 - 100 * minute, endedAt: T0 - 90 * minute });
  check('an old mission is not asked about again', kept.stopped && loop === kept);

  // One missed answer (the helper busy) is no "no map kept": a mission long over is asked about again too, and the list's buttons.
  const old = { startedAt: T0 - 500 * minute, endedAt: T0 - 490 * minute }; answer = new Error('HTTP 503'); waits.length = 0;
  ctx.lachesisTrailRow(old); await settle(); const missed = ctx.lachesisTrailRow(old), asks = waits.length; await waits.pop()(); await settle(); const still = waits.length;
  answer = { trail: { startedAt: old.startedAt, savedAt: 1, picture: 'x.png', movingS: 5 }, pictureAt: '1' }; await waits.pop()(); await settle();
  check('an old mission whose answer was missed is asked about again until it comes', missed === null && asks === 1 && still === 1 && !!ctx.lachesisTrailRow(old) && !waits.length, [asks, still, waits.length].join());
  ctx.api = async p => { if (p === '/api/trails') { if (answer instanceof Error) throw answer; return { trails: [{ startedAt: old.startedAt, mapLayer: 'a' }] }; } throw new Error(p === 'none' ? '' : 'HTTP 503'); };
  answer = new Error('HTTP 503'); ctx.lachesisTrailMaps(old); await settle(); answer = null; await waits.pop()(); await settle();
  check('the Map buttons too', ctx.lachesisTrailMaps(old).length === 1 && !waits.length);
  // A small picture that couldn't be read is not called gone.
  ctx.api = async p => { throw new Error(/layers/.test(p) ? 'HTTP 404' : 'HTTP 503'); };
  await ctx.lachesisTrailButton(old, { [old.startedAt]: [old] }).fire('click'); await settle();
  const said = all(dialogs[dialogs.length - 1], n => n.attrs && n.attrs.role === 'status').map(text).join(' ');
  check('a small picture that could not be read is said to be so, with Try again', /couldn.t be read/.test(said) && !/any more/.test(said), said);

  // The tab with the last week's replays: seven days, newest first, each with the mission it belongs to; the page says when there is none.
  const week = [1, 8, 3].map(d => ({ startedAt: T0 - d * 1440 * minute, name: 'D' + d, mapLayer: 'a' })), mine = [{ startedAt: week[2].startedAt + 500, name: 'Mine' }], listed = ctx.lachesisReplays(mine, week, T0);
  check('the replays of the last seven days, newest first, with their missions', listed.map(r => r.row.name).join() === 'D1,D3' && listed[0].mission === null && listed[1].mission === mine[0]);
  Object.assign(ctx, { missionPlace: m => m.name, missionTypeLabel: () => 'Spy', formatLocal: () => 'then', spanLabel: () => 'long' }); ctx.show = () => { };
  ctx.api = async p => { if (p === '/api/trails') return { trails: week }; throw new Error('HTTP 404'); }; vm.runInContext('lachesisTrailKeptMaps.key = null; lachesisTrailKeptMaps.done = false; lachesisTrailKeptMaps.rows = [];', ctx);
  const reading = text(ctx.lachesisReplaySection(mine, { startedAt: T0 })); await settle(); const shownTab = ctx.lachesisReplaySection(mine, { startedAt: T0 });
  check('while the maps are read it says so, then a card each with Play and Make a video; Post only where the feed takes one', /Reading the kept maps/.test(reading) && all(shownTab, x => x.tag === 'li').length === 2 && all(shownTab, x => x.tag === 'button').map(text).filter(Boolean).join() === 'Play,Make a video,Play,Make a video', text(shownTab));
  vm.runInContext('lachesisTrailKeptMaps.rows = [];', ctx); const empty = text(ctx.lachesisReplaySection([], { startedAt: T0 }));
  check('with none it says why', /No map was kept in the last seven days/.test(empty), empty);

  // A trail cut at its start, as when Pantheon was restarted in the mission: by its row, or by its path's first time.
  const at = s => ({ panels: [{}, { times: [[null, T0 + s * 1000, T0 + 900000]] }] }), late = [[{ startedAt: T0, lateS: 348 }, at(0)], [{ startedAt: T0 }, at(348)], [{ startedAt: T0 }, at(60)], [{ startedAt: T0 }, { panels: [{}] }]].map(q => ctx.lachesisTrailLate(q[0], q[1]));
  check('a map that misses its mission\'s beginning says how much', /the first 5 min 48 s are missing/.test(late[0]) && late[1] === late[0] && late[2] === '' && late[3] === '', late.join('|'));

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
