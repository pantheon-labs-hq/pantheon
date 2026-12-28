// The shopping list and the hidden items of the shops (app/js/ebisu.js), against a made-up helper that is slow or
// cannot read its file just now. Both are kept whole: a page that has not read them must never save its own few over them.
// Sends nothing; everything here is made up. Run: node tests/js/shopping-list-flow.node.js
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const app = path.join(__dirname, '..', '..', 'app', 'js');
const ok = [], bad = [];
const check = (name, good, note) => (good ? ok : bad).push(name + (good ? '' : note ? ': ' + note : ''));
const ware = n => ({ name: 'Made ' + n, cost: 1, currency: 'Made' });

// One page: the helper keeps a list and the hidden items per account; `held` fails every call, `gate` holds the answers back.
function page(kept) {
  const helper = { list: kept.list || {}, hidden: kept.hidden || {}, held: false, saveFails: false, gate: null, posts: 0 };
  const box = { console, PantheonActive: { every() {} }, document: { addEventListener() {} }, addEventListener() {}, setTimeout, TOKEN: 't', key: 'a', localStorage: { getItem: k => (kept.old && k === 'pantheon.ebisu.hidden' ? kept.old : null), removeItem() { kept.old = null; } } };
  box.window = box; box.globalThis = box;
  box.currentAccountMeta = () => ({ key: box.key });
  box.plainProblem = (what, e) => ({ text: what + ' Try again.', detail: String((e && e.message) || e) });
  box.api = async (address, options) => {
    const url = new URL('http://x' + address), store = url.pathname.endsWith('/list') ? 'list' : 'hidden';
    const body = options && options.body ? JSON.parse(options.body) : null, key = body ? body.key : url.searchParams.get('key');
    const had = JSON.parse(JSON.stringify(helper[store][key] || (store === 'list' ? { items: [] } : { items: [], cats: [] })));
    if (helper.gate) await helper.gate;
    if (helper.held || (body && helper.saveFails)) throw new Error('HTTP 503');
    if (!body) return had;
    helper.posts++;
    helper[store][key] = store === 'list' ? { items: body.items } : { items: body.items, cats: body.cats };
    return JSON.parse(JSON.stringify(helper[store][key]));
  };
  vm.createContext(box);
  for (const f of ['engine/vocab.js', 'engine/damage.js', 'engine/codex.js', 'engine/kinds.js', 'engine/shops.js', 'ebisu.js']) vm.runInContext(fs.readFileSync(path.join(app, f), 'utf8'), box, { filename: f });
  vm.runInContext('ebisuRedraw = function () {};', box);
  const S = box.PantheonShops;
  return { helper, box, S, run: code => vm.runInContext(code, box), names: (store, key) => ((helper[store][key] || {}).items || []).map(i => i.name).join(',') };
}
const entry = (S, n) => S.listEntry('Made', ware(n), 1);
const settle = () => new Promise(r => setTimeout(r, 5));

(async () => {
  const S0 = page({}).S, three = () => ({ a: { items: [1, 2, 3].map(n => entry(S0, n)) } });
  const hid = () => ({ a: { items: [1, 2, 3].map(n => ({ key: S0.hiddenKey('Made ' + n), name: 'Made ' + n })), cats: ['mods'] } });
  const toggle = (p, n) => p.run('ebisuToggleList')('Made', ware(n));

  { // The file could not be read as the page asked for it, then can: the next click must not save a list of one.
    const p = page({ list: three() }); p.helper.held = true; await p.run('ebisuList').load('a'); p.helper.held = false;
    await toggle(p, 4);
    check('list: a list that could not be read at first is read before it is changed', p.names('list', 'a') === 'Made 1,Made 2,Made 3,Made 4', p.names('list', 'a'));
  }
  { // Still not to be read: nothing is saved, and the page says so.
    const p = page({ list: three() }); p.helper.held = true; await p.run('ebisuList').load('a'); await toggle(p, 4);
    check('list: while it cannot be read nothing is saved, and the page says so', p.helper.posts === 0 && !!p.run('ebisuKeepProblem'));
  }
  { // Clicked while the list is still on its way.
    const p = page({ list: three() }); let open; p.helper.gate = new Promise(r => { open = r; });
    const read = p.run('ebisuList').load('a'), click = toggle(p, 4); await settle(); open(); await read; await click;
    check('list: a click before the list has come loses nothing', p.names('list', 'a') === 'Made 1,Made 2,Made 3,Made 4', p.names('list', 'a'));
  }
  { // The account changed while the first one's list was on its way.
    const p = page({ list: Object.assign(three(), { b: { items: [entry(S0, 9)] } }) }); let open; p.helper.gate = new Promise(r => { open = r; });
    const first = p.run('ebisuList').load('a'); p.helper.gate = null; p.box.key = 'b'; await p.run('ebisuList').load('b'); open(); await first; await toggle(p, 8);
    check('list: another account\'s list that comes late is not taken for this one\'s', p.names('list', 'b') === 'Made 9,Made 8', p.names('list', 'b'));
  }
  { // A save that fails: the page goes back to what is kept, and says so.
    const p = page({ list: three() }); await p.run('ebisuList').load('a'); p.helper.saveFails = true; await toggle(p, 4);
    check('list: a save that failed is not shown as kept', p.run('ebisuList').value.items.length === 3 && !!p.run('ebisuKeepProblem'));
    p.helper.saveFails = false; await toggle(p, 4);
    check('list: and works the next time, the notice gone', p.names('list', 'a') === 'Made 1,Made 2,Made 3,Made 4' && !p.run('ebisuKeepProblem'));
  }
  { // Two clicks one after the other, and a plain one.
    const p = page({ list: three() }); await p.run('ebisuList').load('a'); await Promise.all([toggle(p, 4), toggle(p, 5)]); await toggle(p, 1);
    check('list: two quick clicks and one off', p.names('list', 'a') === 'Made 2,Made 3,Made 4,Made 5', p.names('list', 'a'));
  }
  { const p = page({ hidden: hid() }); p.helper.held = true; await p.run('ebisuLoadHidden')('a'); p.helper.held = false;
    await p.run('ebisuHideItem')('Made 4', true); await settle();
    check('hidden: what could not be read at first is read before it is changed', p.names('hidden', 'a') === 'Made 1,Made 2,Made 3,Made 4' && p.helper.hidden.a.cats.join() === 'mods', p.names('hidden', 'a')); }
  { const p = page({ hidden: hid() }); p.helper.held = true; await p.run('ebisuLoadHidden')('a'); await p.run('ebisuHideCat')('sigils', true); await settle();
    check('hidden: while it cannot be read nothing is saved, and the page says so', p.helper.posts === 0 && !!p.run('ebisuKeepProblem')); }
  { const p = page({ hidden: hid() }); let open; p.helper.gate = new Promise(r => { open = r; });
    const read = p.run('ebisuLoadHidden')('a'), click = p.run('ebisuHideItem')('Made 4', true); await settle(); open(); await read; await click; await settle();
    check('hidden: a click before the answer has come loses nothing', p.names('hidden', 'a') === 'Made 1,Made 2,Made 3,Made 4', p.names('hidden', 'a')); }
  { // Those once kept in this browser are moved to the helper once, and only onto what it has.
    const old = JSON.stringify(['x|y|Made 7']), p = page({ hidden: hid(), old }); p.helper.held = true; await p.run('ebisuLoadHidden')('a');
    const none = p.helper.posts === 0; p.helper.held = false; await p.run('ebisuLoadHidden')('a');
    check('hidden: the old browser list is moved only onto what the helper has', none && p.names('hidden', 'a') === 'Made 1,Made 2,Made 3,Made 7', p.names('hidden', 'a')); }

  for (const n of ok) console.log('ok ' + n);
  for (const n of bad) console.log('not ok ' + n);
  console.log(bad.length ? bad.length + ' of ' + (ok.length + bad.length) + ' failed' : 'all passed: ' + ok.length);
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.log('not ok ' + (e && e.stack)); process.exit(1); });
