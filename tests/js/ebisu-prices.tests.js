// Tests for Ebisu's "Prices read from the screen" section (app/js/ebisu.js, 2026-12-23, Ptah's review 5): asked
// again at each draw (at most every 30 s), drawn again only when what it shows changed, and a failed ask said. The
// section's functions are taken from the page's source and run with a made-up helper; every row here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('Ebisu screen prices: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  const src = read('/js/ebisu.js');
  const part = src.slice(src.indexOf('let ebisuVendorPrices = null'), src.indexOf('function ebisuShopsTab'));
  const text = n => n == null ? '' : typeof n === 'string' ? n : (n.kids || []).map(text).join('');
  const el = (tag, attrs, ...kids) => ({ tag, kids: [].concat(...kids).filter(k => k != null) });
  const tick = () => new Promise(r => setTimeout(r, 0));
  const row = item => ({ vendor: 'Made-up Vendor', item, qty: 1, costs: [{ amount: 100, currency: 'Standing' }], lastAt: 5 });
  // A fresh copy of the section, with its own clock, helper answer and count of redraws.
  const page = () => {
    const p = { now: 1e12, answer: null, redraws: 0, asked: 0 };
    const api = () => { p.asked++; const a = p.answer; return a instanceof Error ? Promise.reject(a) : Promise.resolve(JSON.parse(JSON.stringify(a))); };
    const f = new Function('el', 'api', 'ebisuRedraw', 'formatLocal', 'ebisuNumber', 'Date', part + '; return ebisuReadPricesSection;');
    p.section = f(el, api, () => p.redraws++, ms => 'at ' + ms, n => String(n), { now: () => p.now });
    return p;
  };

  T('the source has the section', () => part.length > 200 && part.indexOf('function ebisuReadPricesSection') >= 0);

  T('off at first, turned on later in Heimdall: the next draw after 30 s shows the new reading', async () => {
    const p = page();
    p.answer = { on: false, rows: [], looks: 1 }; p.section(); await tick();
    const hidden = p.section() === null && p.redraws === 1;
    p.answer = { on: true, rows: [row('Made-up Ware')], looks: 9 }; p.now += 31000; p.section(); await tick();
    const s = p.section();
    return hidden && !!s && text(s).indexOf('Made-up Ware') >= 0 && p.redraws === 2;
  });

  T('the same rows with other counters are not drawn again; within 30 s nothing is asked', async () => {
    const p = page();
    p.answer = { on: true, rows: [row('Made-up Ware')], looks: 1 }; p.section(); await tick();
    p.answer = { on: true, rows: [row('Made-up Ware')], looks: 50, lookMs: 7 }; p.now += 31000; p.section(); await tick();
    const asked = p.asked; p.now += 1000; p.section(); await tick();
    return p.redraws === 1 && asked === 2 && p.asked === 2;
  });

  T('a failed ask draws again, says so and keeps the last rows; a failure on the first ask is said too', async () => {
    const p = page();
    p.answer = { on: true, rows: [row('Made-up Ware')] }; p.section(); await tick();
    p.answer = new Error('made-up failure'); p.now += 31000; p.section(); await tick();
    const t = text(p.section());
    const q = page();
    q.answer = new Error('made-up failure'); q.section(); await tick();
    const s = q.section();
    return p.redraws === 2 && t.indexOf("Couldn't read the prices from the helper.") >= 0 && t.indexOf('Made-up Ware') >= 0 &&
      q.redraws === 1 && !!s && text(s).indexOf("Couldn't read the prices from the helper.") >= 0;
  });
})(window.PantheonTest);
