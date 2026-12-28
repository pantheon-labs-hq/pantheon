// The tiles page Daedalus (app/js/tiles.js) over a made-up helper and a small stand-in for the page's DOM: an open page
// shows by itself what a mission added to the tile library, keeps its place and the drawings meanwhile, asks for nothing
// else while nothing changed, and stops asking once another page is open. Made-up tiles only.
// Run: node tests/js/tiles-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..', '..');

function node(tag, attrs, kids) {
  const n = { tag, attrs: Object.assign({}, attrs), kids: [] };
  n.append = (...k) => { n.kids.push(...k.flat().filter(c => c != null)); };
  n.appendChild = k => n.append(k);
  n.setAttribute = (k, v) => { n.attrs[k] = v; };
  n.replaceChildren = (...k) => { n.kids = []; n.append(...k); if (n.attrs.id === 'tilesBody') drawn++; };
  n.append(...(kids || []));
  return n;
}
const text = n => (typeof n === 'string' ? n : n.kids.map(text).join(' '));
const find = (n, pick) => (typeof n === 'string' ? [] : [...(pick(n) ? [n] : []), ...n.kids.flatMap(k => find(k, pick))]);
let drawn = 0, page = null, asked = [], loop = null, helper = null, now = 1e6;

const tile = (ref, place, missions) => ({ ref, tileset: place + '_MadeUp', places: [place], name: null, maybe: [], w: 40, h: 40, doors: [], missions, sharp: 40, full: false });
const ctx = vm.createContext({
  console, JSON, Math, Map, Promise, Date: { now: () => now }, encodeURIComponent,
  el: (tag, attrs, ...kids) => node(tag, attrs, kids),
  document: { getElementById: id => (page ? find(page, n => n.attrs.id === id)[0] || null : null), createElementNS: (ns, tag) => node(tag) },
  api: async url => { asked.push(url); return helper(url); },
  PantheonActive: { every: (ms, fn, opts) => { loop = { ms, fn, opts, stopped: false }; return { stop() { loop.stopped = true; } }; } }
});
ctx.window = ctx;
for (const f of ['engine/format.js', 'engine/labels.js', 'engine/tiles.js', 'engine/tile-fix.js', 'tiles.js', 'tile-fix.js', 'engine/tile-tags.js', 'tile-tags.js']) vm.runInContext(fs.readFileSync(path.join(root, 'app/js', f), 'utf8'), ctx, { filename: f });
const settle = async () => { for (let i = 0; i < 20; i++) await null; };
const images = () => find(page, n => n.tag === 'image').map(n => n.attrs.href);
let library = { stamp: '1', tiles: [tile('a', 'Lua', 1), tile('b', 'Mars', 1)] }, pictures = null, hold = null;
helper = async url => {
  if (url === '/api/tiles/fix') return { off: true };   // (as every copy but a development build answers)
  if (url === '/api/tiles/tags') return { edit: false, kinds: [{ id: 'spy-vault', name: 'Spy vault', missions: ['MT_INTEL'], about: '' }], tags: { c: [{ kind: 'spy-vault', mission: 'MT_INTEL', label: 'B', by: '', n: 3, of: 3 }, { kind: 'spawn', mission: '', label: '', by: 'no', n: 1, of: 3 }] } };
  if (url.startsWith('/api/tiles/pictures')) { if (hold) await hold; return { pictures }; }
  const since = new URL(url, 'http://x').searchParams.get('since');
  return since === library.stamp ? { stamp: since, same: true } : library;
};

(async () => {
  const out = []; const check = (what, ok, got) => out.push([what, !!ok, got]);
  pictures = { a: 'a1', b: 'b1' };
  page = vm.runInContext('renderTiles()', ctx); await settle();
  check('the page reads the library and looks again while it is open, also with the game in front', /Lua \(1\)/.test(text(page)) && loop && loop.ms <= 10000 && loop.opts.whenAway === 'run' && loop.opts.whenHidden === 'pause' && loop.opts.page === 'tiles', text(page));

  check('no page for correcting tiles outside a development build', asked.filter(u => u === '/api/tiles/fix').length === 1 && !/Correct/.test(text(page)), text(page));

  find(page, n => n.tag === 'button' && /^Mars/.test(text(n)))[0].attrs.onclick(); await settle();
  asked = []; drawn = 0; await loop.fn(); await settle();
  check('nothing changed: one small question, and the page is not drawn again', asked.join(' ') === '/api/tiles?since=1' && drawn === 0, asked.join(' ') + ' drawn ' + drawn);

  library = { stamp: '2', tiles: [tile('a', 'Lua', 1), tile('b', 'Mars', 2), tile('c', 'Mars', 1)] }; pictures = { b: 'b2', c: 'c2' };
  let go; hold = new Promise(done => { go = done; });
  const looking = loop.fn(); await settle();
  check('after a mission the new tile is there by itself, on the planet that was open, and the drawings from before stay until the new ones come', /Mars \(2\)/.test(text(page)) && /2 missions/.test(text(page)) && images().join() === 'b1', text(page) + ' ' + images().join());
  go(); hold = null; await looking; await settle();
  check('then the new drawings', images().sort().join() === 'b2,c2', images().join());

  library = { stamp: '3', tiles: [...library.tiles, Object.assign(tile('d', 'Mars', 9), { common: 4, reviewed: true })] }; pictures = { b: 'b2', c: 'c2', d: 'd3' }; await loop.fn(); await settle();
  check('a room from other players says so, and not that this player saw it', /from 4 players, checked by hand/.test(text(page)) && /1 from other players/.test(text(page)) && !/9 missions/.test(text(page)), text(page));

  check('what happens in a room stands on its card; what was called wrong does not', /Spy vault B/.test(text(page)) && !/Spawn/.test(text(page)), text(page));

  helper = async () => { throw new Error('busy'); }; await loop.fn(); await settle();
  check('the helper busy: the tiles stay', /Mars \(3\)/.test(text(page)) && images().length === 3, text(page));

  page = node('section', {}); asked = []; await loop.fn(); await settle();
  check('another page open: no more questions', loop.stopped && asked.length === 0, asked.join(' '));

  for (const [what, ok, got] of out) if (!ok) console.log('FAIL ' + what + ': ' + got);
  const good = out.filter(o => o[1]).length; console.log(good + '/' + out.length); if (good !== out.length) process.exit(1);
})();
