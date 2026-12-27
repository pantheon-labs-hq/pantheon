// The Look panel's "Take a picture" (app/js/looks.js, looksPictureRow) over a made-up helper and a small stand-in for
// the page's DOM (2026-12-25): a new picture is shown first and the kept one stays until Keep; the cut-out comes later,
// also into a page drawn again; what was picked by hand isn't changed when it comes; a kept picture can be saved.
// Run: node tests/js/look-picture-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..', '..');

function node(tag, attrs, kids) {
  const n = { tag, attrs: attrs || {}, kids: [], handlers: {}, checked: false, disabled: false, hidden: !!attrs && 'hidden' in attrs, isConnected: true, _t: '' };
  Object.defineProperty(n, 'textContent', { get: () => n._t, set: v => { n._t = String(v); n.kids = []; } });
  n.append = (...k) => { for (const c of k) if (c != null && c !== false) n.kids.push(typeof c === 'string' ? { text: c } : c); };
  n.replaceChildren = (...k) => { n.kids = []; n.append(...k); };
  n.addEventListener = (ev, f) => { (n.handlers[ev] = n.handlers[ev] || []).push(f); };
  n.fire = async ev => { for (const f of n.handlers[ev] || []) await f({ target: n }); };
  n.closest = () => null;
  for (const [k, v] of Object.entries(n.attrs)) if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
  n.append(...(kids || []));
  return n;
}
const text = n => (n == null ? '' : n.text != null ? n.text : (n.textContent || '') + (n.kids || []).map(text).join(''));
const all = (n, pick, out = []) => { if (n && n.text == null) { if (pick(n)) out.push(n); for (const k of n.kids || []) all(k, pick, out); } return out; };

// The made-up helper: one kept picture, one held one.
const b64 = s => Buffer.from(s).toString('base64');
const helper = { kept: b64('old'), state: 'cutting', reason: '', cut: true, calls: [], n: 0, refuse: null };
const answer = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
async function fetchStub(url, o) {
  const body = o && o.body ? JSON.parse(o.body) : null, name = url.replace(/^\/api\/looks\/picture\/?/, '').replace(/\?.*/, '');
  helper.calls.push([name || 'get', body]);
  if (name === 'take') return helper.refuse ? answer({ error: helper.refuse }, 409) : answer({ ok: true, id: 'shot' + ++helper.n, jpg: b64('new'), cutting: helper.cut, reason: '' });
  if (name === 'shot') return answer({ state: helper.state, png: helper.state === 'cutout' ? b64('cut') : '', reason: helper.reason });
  if (name === 'keep') { helper.kept = b64(body.mode === 'cutout' ? 'cut' : 'new'); return answer({ ok: true, mode: body.mode }); }
  if (name === 'drop') return answer({ ok: true });
  if (name === 'delete') { helper.kept = ''; return answer({ removed: true }); }
  return answer(helper.kept ? { exists: true, png: helper.kept } : { exists: false, png: '' });
}

const saved = [];
// Timers run at once (the countdown is three seconds, the cut-out is asked for twice a second).
const ctx = vm.createContext({ console, setTimeout: f => setTimeout(f, 0), clearTimeout, queueMicrotask, Date, JSON, Math, Number, String, Promise, Map, Set, Blob, atob, Uint8Array, encodeURIComponent,
  TOKEN: 'made-up', userSettings: { lookCutout: 'on' }, saveSettings() { }, currentAccountMeta: () => ({ key: 'made-up-key' }),
  el: (tag, attrs, ...kids) => node(tag, attrs, kids), fetch: fetchStub, api: async (u, o) => { const r = await fetchStub(u, o); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
  postJson: async (u, d) => (await fetchStub(u, { body: JSON.stringify(d) })).json(),
  friendsSaveBlob: async (blob, name) => { saved.push([name, blob.size, blob.type]); return 'saved'; } });
ctx.window = ctx;
vm.runInContext(fs.readFileSync(path.join(root, 'app/js/looks.js'), 'utf8'), ctx, { filename: 'looks.js' });

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' :: ' + JSON.stringify(detail))); };
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(done => setTimeout(done, 0)); };
const draw = async () => { const row = ctx.looksPictureRow({ item: '/Lotus/Powersuits/MadeUp/Frame', config: 1, what: 'Appearance config B', name: 'Made: "Up"/Frame' }); await settle(); return row; };
const shotOf = row => all(row, n => n.attrs.class === 'looks-shot')[0];
const images = n => all(n, x => x.tag === 'img').map(x => Buffer.from(x.attrs.src.split('base64,')[1], 'base64').toString());
const button = (n, words) => all(n, x => x.tag === 'button' && text(x) === words)[0];
const radios = n => all(n, x => x.tag === 'input' && x.attrs.type === 'radio');
const press = async (n, words) => { await button(n, words).fire('click'); await settle(); };
const called = name => helper.calls.filter(c => c[0] === name);

(async () => {
  let row = await draw();
  check('the kept picture is shown, with Save, Copy and Delete, and no new one', shotOf(row).hidden && images(row).join() === 'old' && ['Save as file', 'Copy picture', 'Delete picture'].every(w => !button(row, w).hidden), images(row));

  await press(row, 'Take a picture');
  check('a new picture is shown first, with its background, beside the kept one; nothing is kept', !shotOf(row).hidden && images(row).join() === 'new,old' && !called('keep').length, images(row));
  check('while its background is cut out it can be kept as it is, and "Without background" waits', radios(shotOf(row))[0].disabled && radios(shotOf(row))[1].checked && /You can keep/.test(text(shotOf(row))), text(shotOf(row)));

  row.isConnected = false;
  row = await draw();   // the page drawn again while the cut-out runs
  helper.state = 'cutout'; await settle();
  check('the cut-out comes into the page drawn again, picked', images(shotOf(row)).join() === 'cut' && radios(shotOf(row))[0].checked, images(shotOf(row)));
  await press(row, 'Keep');
  check('Keep keeps what was picked, in the old one\'s place', called('keep')[0][1].mode === 'cutout' && called('keep')[0][1].id === 'shot1' && shotOf(row).hidden && images(row).join() === 'cut', [called('keep'), images(row)]);

  await press(row, 'Save as file');
  check('Save as file gives the kept picture a name Windows takes', saved.length === 1 && saved[0][0] === 'Made Up Frame B.png' && saved[0][1] === 3 && saved[0][2] === 'image/png', saved);

  helper.state = 'cutting';
  await press(row, 'Take a picture');
  const plain = radios(shotOf(row))[1]; plain.checked = true; await plain.fire('change');
  helper.state = 'cutout'; await settle();
  check('"With background" picked by hand stays when the cut-out comes', images(shotOf(row)).join() === 'new' && radios(shotOf(row))[1].checked && !radios(shotOf(row))[0].disabled, images(shotOf(row)));
  await press(row, 'Throw away');
  check('Throw away lets the new one go; the kept one stays', called('drop')[0][1].id === 'shot2' && called('keep').length === 1 && shotOf(row).hidden && images(row).join() === 'cut', images(row));

  helper.state = 'plain'; helper.reason = 'this PC has too little free memory right now.';
  await press(row, 'Take a picture');
  check('a cut-out that fails says why, once, and the picture can be kept with its background', /The background stays: this PC has too little free memory right now\.$/.test(text(all(shotOf(row), n => n.attrs.role === 'status')[0])) && !radios(shotOf(row)).length && !!button(shotOf(row), 'Keep'), text(shotOf(row)));
  await press(row, 'Keep');
  check('it is kept with its background', called('keep')[1][1].mode === 'plain' && images(row).join() === 'new', called('keep'));

  helper.refuse = 'Take pictures in your Orbiter or a relay: Pantheon doesn\'t take pictures during a mission.';
  await press(row, 'Take a picture');
  check('a refused picture says why and leaves the kept one', shotOf(row).hidden && images(row).join() === 'new' && text(row).includes(helper.refuse) && !button(row, 'Take a picture').disabled, text(row));

  await press(row, 'Delete picture');
  check('Delete picture takes it off the page, with Save and Copy', !images(row).length && button(row, 'Save as file').hidden && button(row, 'Copy picture').hidden, images(row));

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
