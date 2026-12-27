// Hermes's "Log lines after an update" (app/js/hermes.js; 0.1.89, line kinds off the reading's path): the helper
// answers at once while it counts ({ counting: true }, with the last table or none), and the page asks again every
// 2 s while it counts, at most 10 times, and only while Hermes is shown. A made-up helper; no account, no helper.
'use strict';

(function (T) {
  if (typeof hermesKindsAgain !== 'function' || typeof hermesKindsBox !== 'function' || typeof document === 'undefined') return;
  const kinds = { 'Script [Info]: MadeUp.lua: did a': { count: 3, firstBuild: 'B1', lastBuild: 'B1', firstAt: 1, lastAt: 1, known: false, sample: 'Script [Info]: MadeUp.lua: did a thing' } };
  const doc = { version: 1, updatedAt: 5, build: 'B1', builds: [{ build: 'B1', firstAt: 1 }], kinds };
  // Runs loadHermes with a made-up api: -answers given one after another (the last again after that); waits until
  // the page stops asking. The asks made, the boxes drawn after each and what Hermes holds at the end.
  const run = (answers, shown) => new Promise(resolve => {
    const had = { api: window.api, hermesRedraw: window.hermesRedraw, hermesShown: window.hermesShown, fetch: window.fetch, plainDetails: window.plainDetails };
    if (typeof window.plainDetails !== 'function') window.plainDetails = (key, title, ...body) => el('details', {}, el('summary', {}, title), ...body);   // (main.js's, not on this page)
    const keep = Object.assign({}, hermesKindsRetry);
    const asked = [], drawn = [];
    let i = 0;
    window.fetch = async () => ({ ok: false, json: async () => null });
    window.api = async path => {
      if (path !== '/api/eelog/kinds') return {};
      asked.push(path);
      return JSON.parse(JSON.stringify(answers[Math.min(i++, answers.length - 1)]));
    };
    window.hermesRedraw = () => drawn.push(hermesKindsBox().textContent);
    window.hermesShown = () => shown;
    hermesKindsRetry.waitMs = 1; if (hermesKindsRetry.timer) { clearTimeout(hermesKindsRetry.timer); hermesKindsRetry.timer = null; }
    const back = () => { Object.assign(window, had); Object.assign(hermesKindsRetry, keep, { timer: null, tries: 0 }); };
    loadHermes().then(() => {
      const first = hermesKindsBox().textContent;
      const wait = () => { if (hermesKindsRetry.timer) setTimeout(wait, 5); else { const r = { asked: asked.length, drawn, first, last: hermesKinds }; back(); resolve(r); } };
      setTimeout(wait, 5);
    }, e => { back(); resolve({ error: String(e) }); });
  });
  let chain = Promise.resolve();
  const serial = fn => { const r = chain.then(fn); chain = r.catch(() => {}); return r; };

  T('hermes line kinds (0.1.89): while the helper counts the page says so and asks again until the count is done; at most 10 times; not while Hermes is not shown; nothing raw', () => serial(async () => {
    const a = await run([{ counting: true }, { counting: true }, { setting: 'on', doc, counting: false }], true);
    const b = await run([{ setting: 'on', doc, counting: true }], true);
    const c = await run([{ counting: true }], false);
    const d = await run([{ setting: 'on', doc, counting: false }], true);
    const raw = /undefined|NaN|\[object /;
    if ([a, b, c, d].some(r => r.error)) throw new Error([a, b, c, d].map(r => r.error || '').join(' | '));
    if ([a.first, b.first, ...a.drawn, ...b.drawn].some(t => raw.test(t))) throw new Error('raw words: ' + a.first + ' | ' + b.first);
    return a.asked === 3 && a.first.includes('Counting the kinds of line') && a.drawn.length === 2 && !a.drawn[1].includes('Counting') && a.drawn[1].includes('did a') && a.last.counting === false &&
      b.asked === 11 && b.first.includes('Counting the newest lines') && b.first.includes('did a') &&
      c.asked === 1 && c.drawn.length === 0 &&
      d.asked === 1 && !d.first.includes('Counting');
  }));
})(window.PantheonTest);
