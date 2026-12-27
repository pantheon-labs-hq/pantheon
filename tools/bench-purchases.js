// Measures how many purchases app/js/engine/purchases.js gives the right spending (2026-12-25; the owner: the price
// reading is "another data source to check purchases against to properly assign expenditures to items"). Everything is
// made up: shops, wares, prices, evenings of purchases with their truth, and what each source says of them: the game's
// log (what and when, never how many), the price lists (some wares missing, some with a price out of date, some sold at
// different prices), the shop's panel as read from the screen (some missed, unsure or read wrong), and the inventory's
// copies (some far apart, some with a mission or other spending between them). HOW OFTEN each happens is a guess (the
// reader's share is its target, 97 of 100), so compare two versions with it; it is no figure for the real game.
//
//   node tools/bench-purchases.js                  the shares, with the panel read and without it
//   ... --app <app folder>                         another version's engine
//   ... --evenings 2000 --seed 7 --check           --check: exit code 1 below the floors at the end of this file
//
// right: the whole spending in every currency, and how many. wrong: another spending, counted in the sums. open: marked
// "not matched", in no sum. It writes nothing and sends nothing.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const APP = path.resolve(arg('app', path.join(__dirname, '..', 'app'))), EVENINGS = Number(arg('evenings', 1500)), SEED = Number(arg('seed', 20261225));
const M = 60000, H = 60 * M, STORE = '/Lotus/StoreItems/Types/Madeup/', TYPE = '/Lotus/Types/Madeup/', CUR = '/Lotus/Types/Madeup/Cur/';

function engine(app) {
  const box = { console, Intl }; box.window = box; vm.createContext(box);
  const run = f => vm.runInContext(fs.readFileSync(f, 'utf8'), box, { filename: path.basename(f) });
  // The files the engine tests load before it, in their order (its shared vocabulary comes from one of them).
  const page = path.join(app, '..', 'tests/js/engine-tests.html'), list = [...fs.readFileSync(page, 'utf8').matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  for (const f of list.filter(x => /engine\/(vocab|codex|format|purchases)\.js$|vocab-load|aliases-load/.test(x))) run(path.join(path.dirname(page), f));
  return box.PantheonPurchases;
}
function random(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const CURRENCIES = ['Amber Token', 'Blue Token', 'Coral Token', 'Dusk Token', 'Ember Token', 'Fern Token'].map((name, i) => ({ name, id: CUR + 'Token' + i }));
const CREDITS = { name: 'Credits', id: null };
const keyOf = c => (c.id ? 'MiscItems|' + c.id : 'cur:RegularCredits');

// The shops: each ware with its true price now, and what the lists say of it (list: right, old, none, two prices, a roll).
function world(r) {
  const wares = [], game = { items: {} }, table = { shops: { ShopA: { name: 'Shop A', wares: [] }, ShopB: { name: 'Shop B', wares: [] } } };
  for (let i = 0; i < 240; i++) {
    const n = r() < 0.55 ? 1 : r() < 0.75 ? 2 : 3, pool = CURRENCIES.slice().sort(() => r() - 0.5).slice(0, n), x = r();
    const list = x < 0.5 ? 'right' : x < 0.55 ? 'old' : x < 0.75 ? 'none' : x < 0.85 ? 'two' : 'roll';
    if (n > 1 && list !== 'roll' && r() < 0.4) pool[n - 1] = CREDITS;
    const cost = pool.map(c => ({ c, n: c === CREDITS ? 500 * Math.ceil(r() * 40) : Math.ceil(r() * 180) + 2 }));
    const w = { id: 'Ware' + i, name: 'Madeup Ware ' + i, cost, list, many: r() < 0.25 }; w.once = !w.many && r() < 0.35;
    const offer = cs => { const o = { at: 'M' + i }; if (w.once) o.limit = 1; for (const y of cs) { if (y.c === CREDITS) o.credits = y.n; else (o.items = o.items || []).push({ type: y.c.id, count: y.n }); } return o; };
    if (list === 'right') game.items[TYPE + w.id] = [offer(cost)];
    if (list === 'old') game.items[TYPE + w.id] = [offer(cost.map((y, k) => (k ? y : { c: y.c, n: y.n + 1 + Math.ceil(r() * 30) })))];
    if (list === 'roll') game.items[TYPE + w.id] = [{ at: 'M' + i, hours: 8, random: { pick: n, from: CURRENCIES.map(c => { const y = cost.find(z => z.c === c); return y ? { type: c.id, min: Math.max(1, y.n - 40), max: y.n + 40 } : { type: c.id, min: 5, max: 90 }; }) } }];
    if (list === 'two') { w.cost = cost.slice(0, 1).map(y => (y.c === CREDITS ? { c: CURRENCIES[0], n: 30 } : y)); const y = w.cost[0], o = CURRENCIES.find(c => c !== y.c);
      table.shops.ShopA.wares.push({ name: w.name, cost: y.n, currency: y.c.name, types: [TYPE + w.id] }); table.shops.ShopB.wares.push({ name: w.name, cost: y.n + 7, currency: o.name, types: [TYPE + w.id] }); }
    wares.push(w);
  }
  return { wares, game, table };
}

// One evening: one to five purchases seconds or minutes apart, and what each source has of them.
function evening(r, w, t0) {
  const pick = a => a[Math.floor(r() * a.length)], out = { log: [], panels: [], truth: [] }, lost = new Map(), came = new Map();
  let at = t0 + 10 * M;
  for (let n = 1 + Math.floor(r() * 5); n > 0; n--) {
    const x = pick(w.wares), qty = x.many && r() < 0.5 ? 2 + Math.floor(r() * 5) : 1, whole = x.cost.map(y => ({ c: y.c, n: y.n * qty }));
    at += r() < 0.6 ? 4000 + Math.floor(r() * 12000) : Math.floor(r() * 5 * M) + 4000;
    out.log.push({ at, item: STORE + x.id, outcome: 'done', count: 1 }); out.truth.push({ at, qty, cost: whole, list: x.list });
    for (const y of whole) lost.set(keyOf(y.c), (lost.get(keyOf(y.c)) || 0) + y.n);
    came.set(x.id, (came.get(x.id) || 0) + qty);
    // The panel: 4 of 100 not read, 97 of 100 of the others right and sure, 0.4 wrong but sure, the rest unsure.
    const z = r(), read = r() >= 0.04, sure = z < 0.974, wrong = (z >= 0.97 && z < 0.974) || (z >= 0.974 && r() < 0.5);
    let costs = whole.map(y => ({ currency: y.c.name, amount: y.n }));
    if (wrong) { if (costs.length > 1 && r() < 0.5) costs = costs.slice(1); else costs[0].amount = Math.max(1, costs[0].amount + pick([-10, 10, 100, -1, 1, 3])); }
    out.panels.push({ vendor: 'Madeup Keeper', item: x.name, uncertain: true, changed: false, costs: [], times: [], buys: [{ at: at + Math.floor(r() * 400), item: STORE + x.id, read, clear: read && sure, qty: x.many ? (r() < 0.95 ? qty : 0) : 1, costs: read ? costs : [] }] });
  }
  // The inventory's copies: near ones in half the evenings, a mission between some, other spending in some.
  const mission = r() < 0.3, near = r() < 0.5, other = r() < 0.25;
  if (other) { const c = pick(CURRENCIES); lost.set(keyOf(c), (lost.get(keyOf(c)) || 0) + 1 + Math.floor(r() * 60)); }
  if (mission) for (const c of CURRENCIES) if (r() < 0.5) lost.set(keyOf(c), (lost.get(keyOf(c)) || 0) - Math.floor(r() * 80));
  const ch = {}; for (const [k, n] of lost) if (n) ch[k] = [1e6, 1e6 - n]; for (const [id, n] of came) ch['MiscItems|' + TYPE + id] = [0, n];
  out.history = [{ sourceTime: near ? t0 : t0 - 5 * H, changes: {} }, { sourceTime: at + 5 * M, changes: ch }]; out.missions = mission ? [{ startedAt: t0 + M, endedAt: t0 + 5 * M }] : [];
  return out;
}

function measure(P, screen) {
  const r = random(SEED), w = world(r), names = id => (CURRENCIES.find(c => c.id === id) || { name: null }).name, sum = { all: 0, right: 0, wrong: 0, open: 0 }, by = {};
  // Ten evenings at a time, as the page has the kept sessions' purchases together.
  for (let i = 0; i < EVENINGS; i += 10) {
    const e = { log: [], panels: [], truth: [], history: [], missions: [] };
    for (let k = 0; k < 10; k++) { const x = evening(r, w, (1000 + (i + k) * 24) * H); for (const f of Object.keys(e)) e[f].push(...x[f]); }
    const priced = P.priceAll(e.log, w.table, names, w.game);
    // A version from before assign() counted every price it had.
    const got = P.assign ? P.assign(priced, { vendorRows: screen ? e.panels : [], history: e.history, missions: e.missions, nameOf: names, table: w.table })
      : { rows: priced.rows.map(x => Object.assign(x, { match: { state: x.cost == null ? 'open' : 'matched', by: [] } })) };
    for (const t of e.truth) {
      const x = got.rows.find(y => y.at === t.at), want = t.cost.map(y => y.c.name.toLowerCase() + y.n).sort().join('+');
      const k = !x || x.match.state !== 'matched' ? 'open' : x.count === t.qty && x.parts.map(y => String(y.currency).toLowerCase() + y.cost).sort().join('+') === want ? 'right' : 'wrong';
      sum.all++; sum[k]++; const b = by[t.list] = by[t.list] || { all: 0, right: 0, wrong: 0, open: 0 }; b.all++; b[k]++;
      if (k === 'wrong' && process.argv.includes('--show')) console.log(t.list, want, 'x' + t.qty, '| got', x.parts.map(y => y.currency + y.cost).join('+'), 'x' + x.count, x.match.by.join('+'), JSON.stringify(e.panels.find(p => Math.abs(p.buys[0].at - t.at) < 500).buys[0]));
    }
  }
  return { sum, by };
}
const pc = (n, of) => (100 * n / of).toFixed(1).padStart(5) + ' %';
const LISTS = { right: 'in a price list', old: 'price list out of date', none: 'in no price list', two: 'sold at two prices', roll: 'price picked by the vendor' };
const P = engine(APP), on = measure(P, true), off = measure(P, false);
for (const [name, m] of [['With the shop\'s panels read', on], ['Without them', off]]) {
  console.log(name + ' (' + m.sum.all + ' made-up purchases): right ' + pc(m.sum.right, m.sum.all) + ', wrong ' + pc(m.sum.wrong, m.sum.all) + ', not matched ' + pc(m.sum.open, m.sum.all));
  for (const k of Object.keys(LISTS)) { const b = m.by[k]; console.log('   ' + LISTS[k].padEnd(28) + pc(b.right, b.all) + ' right ' + pc(b.wrong, b.all) + ' wrong ' + pc(b.open, b.all) + ' not matched'); }
}
// The floors: of the purchases whose panels were read as well as the reader's own target asks, 90 of 100 right and at
// most 5 of 1,000 wrong; without the panels at most 5 of 1,000 wrong too, however many stay open.
if (process.argv.includes('--check') && (on.sum.right / on.sum.all < 0.9 || on.sum.wrong / on.sum.all > 0.005 || off.sum.wrong / off.sum.all > 0.005)) { console.log('FAIL below the floors: right 90 %, wrong at most 0.5 %'); process.exit(1); }
