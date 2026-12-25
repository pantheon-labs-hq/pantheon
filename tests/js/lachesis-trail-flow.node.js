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
vm.runInContext(source('app/js/lachesis-trail.js'), ctx, { filename: 'lachesis-trail.js' });

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ' (' + detail + ')')); };
const settle = () => new Promise(done => setTimeout(done, 5));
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

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
