// Measures how well and how fast app/js/engine/vendor-read.js reads a vendor's confirm panel (2026-12-25; the owner:
// "Instant results and high efficacy", "it will take iteration"). Everything here is made up: panels are drawn as text
// lines (no picture), with random prices, over the public ware and resource names in app/data/wiki/shops.json, and then
// spoiled the ways Windows' OCR was seen to spoil the game's own panels (notes of 2026-12-21 to 23): a number like
// "987,654/38,706" dropped whole, a slash lost, a currency's icon read as a letter, a whole row dropped, a letter or a
// digit taken for another, a long title on two lines. HOW OFTEN each happens is a guess, so compare two versions of
// the reader with it; do not take a figure for the accuracy in the game.
//
//   node tools/bench-vendor-read.js                     the reader in this folder
//   node tools/bench-vendor-read.js --app <app folder>  another version's (a git worktree)
//   ... --panels 2000 --seed 7 --names <file>           names: { items, currencies } JSON (a full game's list, for time)
//   ... --check                                         exit code 1 below the floors at the end of this file
// It writes nothing and sends nothing.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const APP = path.resolve(arg('app', path.join(__dirname, '..', 'app')));
const PANELS = Number(arg('panels', 1500)), SEED = Number(arg('seed', 20261225));

function reader(app) {
  const box = { console }; box.window = box; vm.createContext(box);
  for (const f of ['screenread', 'vendor-read']) vm.runInContext(fs.readFileSync(path.join(app, 'js/engine', f + '.js'), 'utf8'), box, { filename: f + '.js' });
  return box.PantheonVendorRead;
}
function namesOf() {
  const file = arg('names', '');
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const t = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app/data/wiki/shops.json'), 'utf8')), items = new Set();
  const walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.name === 'string' && 'cost' in v) items.add(v.name); Object.values(v).forEach(walk); } };
  walk(t);
  return { items: [...items], currencies: [] };
}
const TAU = ['Universal Amniotika', 'Sentient Vitalizer', 'Hydraulystic Fluid', 'Hive-Drowned Core', 'Distilled Lashali', 'Chimeric Distillate', 'Lastbloom Signet'];

function random(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// "3 x Forma" is read as three of Forma; signs and capitals are no difference.
const plain = n => n.replace(/^\d+\s*x\s+/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const comma = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// One true panel: { item, qty, costs, rows: [{ kind, text, y, icon }] }, in units of the lead line's height.
function panel(r, names, pool) {
  const pick = a => a[Math.floor(r() * a.length)];
  const item = pick(names.items), n = r() < 0.15 ? 1 : r() < 0.85 ? 2 : 3, costs = [], used = {};
  while (costs.length < n) { const c = pick(pool); if (used[c]) continue; used[c] = 1; costs.push({ currency: c, amount: c === 'Chips' || c === 'Credits' ? Math.floor(1000 + r() * 90000) : Math.floor(10 + r() * 500) }); }
  const rows = [], H = 22; let y = 40;
  const add = (kind, text, step, x) => { rows.push({ kind, text, x: x || 100, y, h: H, w: text.length * 11 }); y += step * H; };
  const words = item.split(' ');
  if (item.length > 24 && words.length > 2) { const k = Math.ceil(words.length / 2); add('title', words.slice(0, k).join(' '), 1.4); add('title', words.slice(k).join(' '), 2); } else add('title', item, 2);
  if (r() < 0.5) add('text', Math.ceil(r() * 9) + ' OWNED', 1.6);
  if (r() < 0.6) add('text', '1 PER CUSTOMER', 1.6);
  add('text', 'A made-up line that tells what this ware is good for.', 1.3); add('text', 'It goes on for a second line.', 2);
  add('header', 'CONFIRM PURCHASE', 2.2); add('lead', 'Purchase for:', 1.9);
  costs.forEach((c, i) => add('cost', comma(Math.floor(r() * (r() < 0.5 ? 2000 : 900000))) + '/' + comma(c.amount) + ' ' + c.currency, i === n - 1 ? 3.5 : 1.7, 144));
  add('button', 'CONFIRM', 0); add('button', 'CANCEL', 0, 300);
  return { item, costs, rows };
}

const LOOK = { o: '0', 0: 'O', l: '1', 1: 'l', i: 'l', 5: 'S', 8: 'B', e: 'c', c: 'e', a: 'o', n: 'h', h: 'n', u: 'v', m: 'n', 3: '8', 6: '8' };
// What OCR gives for it. k scales every fault; other: a look at another size, where the dropped numbers mostly come back.
function spoil(r, p, k, other) {
  const out = [];
  p.rows.forEach(row => {
    let t = row.text, x = row.x, w = row.w;
    if (row.kind === 'cost') {
      if (r() < 0.03 * k) return;                                                             // the whole row dropped
      if (r() < 0.25) t = (r() < 0.5 ? '@ ' : 'G ') + t;                                      // its icon read as a sign
      const m = /^(.*?)([\d,]+)\/([\d,]+) (.*)$/.exec(t);
      const both = m[2].includes(',') && m[3].includes(',');
      if (r() < (both ? (other ? 0.12 : 0.85) : 0.02) * k) { x += t.indexOf(m[4]) * 11; t = m[4]; }   // the number dropped whole
      else if (r() < 0.03 * k) t = m[1] + m[2] + ' ' + m[3] + ' ' + m[4];                     // the slash lost
      else if (r() < 0.015 * k) t = m[1] + m[2] + '1' + m[3] + ' ' + m[4];                    // the slash read as 1
      else if (m[3].includes(',') && r() < 0.015 * k) t = m[1] + m[2] + '/' + m[3].replace(',', r() < 0.5 ? '1' : '') + ' ' + m[4];   // the price's comma read as 1, or lost (a real panel, 2026-12-27)
    }
    t = t.split('').map(ch => { const l = LOOK[ch.toLowerCase()]; return l && r() < 0.006 * k ? l : ch; }).join('');
    if (r() < 0.004 * k) return;
    out.push({ x, y: row.y + (r() - 0.5) * 2, w, h: row.h, text: t });
  });
  return out;
}

// One panel read as the helper does: the first look; when it can, a second at another size, a third when they differ.
// The stretched look at a dropped number (Read-PantheonVendorPicture) brings it back in 7 of 10.
function readOnce(V, ctx, r, p, k, other) {
  const lines = spoil(r, p, k, other); let res = V.parse(lines, ctx);
  if (res.missing.length) {
    const more = [];
    res.missing.forEach(m => { const c = p.rows.find(x => x.kind === 'cost' && x.text.endsWith(' ' + m.currency)); if (c && r() < 0.7) more.push({ x: m.x - 60, y: m.y, w: 50, h: m.h, text: c.text.slice(0, -m.currency.length - 1) }); });
    if (more.length) res = V.parse(lines.concat(more), ctx);
  }
  return res;
}
function run(V, names, opts) {
  const pool = TAU.concat(['Chips', 'Credits', 'Platinum']), all = { items: names.items, currencies: names.currencies.concat(TAU) };
  const ctx = V.ready ? V.ready(all) : Object.assign({}, all); ctx.panel = 'left';
  const r = random(SEED), t = { panels: 0, right: 0, wrongSure: 0, unsure: 0, wrongShown: 0, reads: 0, ms: [], wrong: [] };
  for (let i = 0; i < opts.panels; i++) {
    const p = panel(r, names, pool), t0 = process.hrtime.bigint();
    let got = readOnce(V, ctx, r, p, opts.k, false); t.reads++;
    t.ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    if (V.merge) {
      const reads = [got];
      while (reads.length < 4 && V.more(reads)) { reads.push(readOnce(V, ctx, r, p, opts.k, reads.length % 2 === 1)); t.reads++; }
      got = V.merge(reads);
    }
    const key = c => c.map(x => x.amount + ' ' + x.currency).sort().join('+');
    const costs = key(got.costs) === key(p.costs), item = !!got.item && plain(got.item.name) === plain(p.item);
    t.panels++;
    if (costs && item && !got.uncertain) t.right++;
    else if (!got.uncertain) { t.wrongSure++; if (t.wrong.length < 12) t.wrong.push([p.item, key(p.costs), got.item && got.item.name, key(got.costs)].join(' | ')); }
    else { t.unsure++; if (!costs || !item) t.wrongShown++; }
  }
  t.ms.sort((a, b) => a - b);
  return t;
}
const pc = (n, d) => (100 * n / d).toFixed(1) + ' %';
const V = reader(APP), names = namesOf();
run(V, names, { panels: 30, k: 1 });   // warm
let ok = true;
for (const [label, k, floor, wrong] of [['faults as guessed', 1, 0.97, 0.004], ['twice as many', 2, 0.88, 0.012]]) {
  const t = run(V, names, { panels: PANELS, k });
  console.log(label + ': ' + t.panels + ' panels: right and sure ' + pc(t.right, t.panels) + ', wrong but called sure ' + pc(t.wrongSure, t.panels) + ', marked unsure ' + pc(t.unsure, t.panels) +
    '; ' + (t.reads / t.panels).toFixed(2) + ' looks a panel; a parse ' + t.ms[Math.floor(t.ms.length / 2)].toFixed(2) + ' ms (95th ' + t.ms[Math.floor(t.ms.length * 0.95)].toFixed(2) + ')');
  if (process.argv.includes('--show')) t.wrong.forEach(w => console.log('   ' + w));
  if (t.right / t.panels < floor || t.wrongSure / t.panels > wrong) ok = false;
}
console.log(names.items.length + ' ware names');
if (process.argv.includes('--check') && !ok) { console.log('Below the floors.'); process.exit(1); }
