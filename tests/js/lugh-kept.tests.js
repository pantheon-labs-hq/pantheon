// Tests for what Lugh keeps after a draw (2026-12-20, page open/close soak): the record the "What is left" section is
// drawn again from (lughViewDrawn) holds data only, no page element and no function, so a closed Lugh window's page is
// not kept reachable through it; the goal button still saves the goal. app/js/lugh.js is run in a made-up scope:
// made-up game data, a made-up account and stand-ins for the page's helpers, no helper and no network.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  const src = read('/js/lugh.js');
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v); else n.setAttribute(k, String(v));
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
    return n;
  }

  function world() {
    const entries = [
      { id: '/Made/Up/Gun', name: 'Made-up Gun', category: 'Primary', states: { notOwned: true } },
      { id: '/Made/Up/Blade', name: 'Made-up Blade', category: 'Melee', states: { notOwned: true } }];
    const saved = [];
    const S = {
      localStorage: { getItem: () => null, setItem() { } },
      catalogue: {}, gameFiles: { ExportRecipes: { ExportRecipes: [] } }, account: { summary: { mr: 5 }, records: {} },
      current: 'home', el,
      PantheonProgress: {
        mastery: () => ({ kinds: [{ name: 'Primary', mastered: 1, total: 3, levelling: [{}], unowned: [{}] }], mastered: 1, total: 3 }),
        quests: () => ({ total: 0, done: 0, list: [] }), starChart: () => ({ total: 0, done: 0, steel: 0, planets: [] })
      },
      PantheonGoals: { recipeIndex: () => ({ byResult: new Set(['/Made/Up/Gun']) }), plainId: x => x },
      PantheonIndex: {
        build: () => entries, VIEWS: [{ id: 'missing', label: 'Still to get', about: 'Things still to get' }],
        counts: () => ({ missing: entries.length }), kinds: () => [], view: () => entries
      },
      PantheonFormat: { num: String, plural: (n, w) => n + ' ' + w },
      PantheonKinds: { of: () => ({ sub: 'primary' }), label: x => x, subLabel: x => x },
      codexCard: o => el('div', { 'data-card': o.id }, o.name, ...(o.actions || [])),
      panelState: o => el('p', {}, o.text), plainDetails: (k, t, ...c) => el('details', {}, el('summary', {}, t), ...c),
      plainStatus: t => el('p', {}, t), gameDataWaiting: () => el('p', {}, 'waiting'), accountPending: () => false,
      plainProblem: t => t, swapMain() { }, show() { },
      postJson: async (url, body) => { saved.push({ url, body }); return {}; }
    };
    // Every name the file asks for is looked up here first: the stand-ins above, then the browser's own globals
    // (Object, Set, document...); anything else is undefined, so nothing global is read or changed.
    const scope = new Proxy(S, { has: () => true, get: (t, k) => (k in t ? t[k] : k === Symbol.unscopables ? undefined : globalThis[k]), set: (t, k, v) => { t[k] = v; return true; } });
    S.fns = new Function('S', 'with (S) { ' + src + '\nreturn { renderLugh, drawn: () => lughViewDrawn }; }')(scope);
    S.saved = saved;
    return S;
  }

  // Everything reachable from v through its properties: a page element or a function found is named.
  function holdsPage(v) {
    const seen = new Set(), stack = [[v, 'record']];
    while (stack.length) {
      const [x, path] = stack.pop();
      if (x == null || typeof x !== 'object' && typeof x !== 'function') continue;
      if (typeof x === 'function') return path + ' is a function';
      if (x instanceof Node) return path + ' is a page element';
      if (seen.has(x)) continue;
      seen.add(x);
      const kids = x instanceof Map ? [...x.entries()].flatMap(([k, c], i) => [[k, 'key' + i], [c, '[' + i + ']']])
        : x instanceof Set ? [...x].map((c, i) => [c, '[' + i + ']']) : Object.keys(x).map(k => [x[k], k]);
      for (const [c, k] of kids) stack.push([c, path + '.' + k]);
    }
    return null;
  }

  T('lugh kept: after a draw the record "What is left" is drawn again from holds no page element and no function', () => {
    if (!src) return 'lugh.js not found';
    const S = world();
    const parts = S.fns.renderLugh();
    if (!parts.some(p => p instanceof Node && p.querySelector && p.querySelector('[data-lugh-view]'))) return 'the made-up draw has no "What is left" section';
    const rec = S.fns.drawn();
    if (!rec || !Array.isArray(rec.index) || rec.index.length !== 2) return 'no kept record with the index';
    return holdsPage(rec) || true;
  });

  T('lugh kept: the goal button is there only for a thing with a recipe, and saves that thing as a goal', async () => {
    if (!src) return 'lugh.js not found';
    const S = world();
    const box = el('div', {}, ...S.fns.renderLugh());
    const gun = box.querySelector('[data-card="/Made/Up/Gun"] button'), blade = box.querySelector('[data-card="/Made/Up/Blade"] button');
    if (!gun || blade) return 'goal buttons: gun ' + !!gun + ', blade ' + !!blade;
    gun.click();
    await settle();
    return S.saved.length === 1 && S.saved[0].url === '/api/goals/save' && S.saved[0].body.item === '/Made/Up/Gun' && S.saved[0].body.count === 1;
  });
})(window.PantheonTest);
