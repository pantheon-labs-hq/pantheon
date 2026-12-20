// The page robustness suite's stand-in for the helper (resilience standard, section 4). Loaded first, in a copy of
// app/index.html that tools/Test-Robust.ps1 writes for each scenario: it answers the page's /api/ requests from a
// made-up scenario (scenarios.js), reads the app's own files (wiki tables) from disk, and refuses everything else, so
// nothing leaves the PC and no Pantheon is started. Then it opens every page in turn and writes what it found into
// <pre id="robust-out">: uncaught errors, raw values on screen (undefined, NaN, null, Infinity, [object Object],
// /Lotus/ paths) and pages that show nothing.
'use strict';

(function () {
  const params = new URLSearchParams(location.search);
  const name = params.get('scenario') || 'empty';
  const only = (params.get('pages') || '').split(',').filter(Boolean);
  const skip = (params.get('skip') || '').split(',').filter(Boolean);   // pages left out while their fix is waited for
  const layout = params.get('layout') || 'pages';   // 'pages' (each page alone in #main) or 'desktop' (windows)
  const tabs = params.get('tabs') === '1';            // also open each page's sub-tabs (pages layout)
  const found = { scenario: name, pages: [], errors: [], header: [] };
  const errors = [];
  window.addEventListener('error', e => errors.push(String((e.error && e.error.stack) || e.message || e).slice(0, 400)));
  window.addEventListener('unhandledrejection', e => errors.push('unhandled: ' + String((e.reason && (e.reason.stack || e.reason.message)) || e.reason).slice(0, 400)));
  const realFetch = window.fetch;
  const json = (value, status) => new Response(JSON.stringify(value), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  const missing = () => new Response('not here', { status: 404 });
  // Read at once (a synchronous read of a local file): a read that waited on the disk let the walk's virtual time run on
  // past it, so the pages were walked before the game data and account had loaded. Each file is read once.
  const disk = new Map();
  const fromDisk = path => {
    const href = new URL(String(path).replace(/^\//, ''), document.baseURI).href;
    if (!disk.has(href)) {
      let text = null;
      try { const x = new XMLHttpRequest(); x.open('GET', href, false); x.send(); if (x.status === 0 || x.status === 200) text = x.responseText; } catch (e) { text = null; }
      disk.set(href, text);
    }
    const t = disk.get(href);
    return Promise.resolve(t === null || t === '' ? missing() : new Response(t, { status: 200 }));
  };
  // Requests per route (path only) since the walk last looked: a page that asks a failing route again on every drawing
  // shows here (the helperDown scenario).
  let asks = new Map();
  const BOOT = new Set(['/api/status', '/api/settings', '/api/gamedata', '/api/gamedata/file', '/api/accounts', '/api/account/file']);
  function answer(url) {
    const S = window.PantheonRobustScenarios[name] || {};
    const u = new URL(url, 'http://pantheon.local/');
    const p = u.pathname, q = u.searchParams;
    asks.set(p, (asks.get(p) || 0) + 1);
    if (S.down && !BOOT.has(p)) return json({ error: 'robust: the helper is down' }, 503);
    if (p === '/api/status') return json({ version: '0.0.0-robust', worldOk: false, gameBuild: null });
    if (p === '/api/settings') return json({ settings: { theme: 'vitruvian', motion: 'off', icon: 'tile', fxRate: '15', fxPause: 'on', stageScale: 'zoom', layout: layout, locale: 'en-US' } });
    if (p === '/api/gamedata') {
      if (!S.game) return json({ current: null, running: false, files: [], warnings: [] });
      return json({ current: { build: 'robust-build-1', at: window.PantheonRobustScenarios.NOW }, running: false, warnings: [],
        files: Object.keys(S.game).map(k => ({ key: k, ok: true, entries: 3 })) });
    }
    if (p === '/api/gamedata/file') return S.game && q.get('key') in S.game ? json(S.game[q.get('key')]) : missing();
    if (p === '/api/accounts') return json(S.account ? S.account.accounts : { current: null, accounts: [] });
    if (p === '/api/account/file') {
      if (!S.account) return missing();
      return q.get('name') === 'inventory.json' ? json(S.account.inventory) : json([]);
    }
    if (p === '/api/missions') return json({ missions: [] });
    if (p === '/api/relic-reads') return json({ reads: [] });
    // Everything else: the helper has nothing (as an older or a starting helper would answer).
    return missing();
  }
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (/^https?:/i.test(url) && !/^http:\/\/pantheon\.local\//.test(url)) return Promise.reject(new TypeError('robust: no network'));
    if (/^\/?api\//.test(url) || url.startsWith('/api/')) return Promise.resolve(answer(url));
    return fromDisk(url);
  };
  void realFetch;

  const RAW = [['undefined', /\bundefined\b/], ['NaN', /\bNaN\b/], ['null', /\bnull\b/], ['Infinity', /\bInfinity\b/], ['[object Object]', /\[object Object\]/], ['/Lotus/ path', /\/Lotus\//]];
  const scan = text => {
    const out = [];
    for (const [what, rx] of RAW) {
      const m = rx.exec(text);
      if (m) out.push(what + ': "' + text.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\s+/g, ' ') + '"');
    }
    return out;
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const SC = window.PantheonRobustScenarios[name] || {};
  // The time a page (or sub-tab) stays open. A scenario with dwellMs keeps it open that long and draws it again 4 more
  // times on the way (as a timer, a world-state tick or the player's clicks would), so a route asked at every drawing
  // is asked 5 times; one asked at most every 15 s, 2 times.
  // Draw the page again as the app does when its data changes (redrawForge and the like: the view mark cleared first,
  // so a page that keeps its drawing while it is open draws anew).
  const redrawPage = id => { const m = document.getElementById('main'); if (m) m.dataset.view = ''; show(id); };
  const dwell = async (ms, redraw) => {
    if (!SC.dwellMs) return wait(ms);
    for (let i = 0; i < 5; i++) {
      if (i) { try { redraw(); } catch (e) { errors.push('redraw: ' + String((e && e.stack) || e).slice(0, 400)); } }
      await wait(SC.dwellMs / 5);
    }
  };
  // The routes asked more than the scenario allows while one page (or sub-tab) was open.
  const overAsked = () => {
    const out = [];
    if (SC.maxAsks) for (const [p, n] of asks) if (n > SC.maxAsks) out.push(p + ' asked ' + n + ' times in ' + Math.round(SC.dwellMs / 1000) + ' s');
    asks = new Map();
    return out;
  };
  async function walk() {
    await wait(4000);
    const pages = (typeof PantheonPages !== 'undefined' ? PantheonPages.all() : []).map(p => p.id).filter(id => (!only.length || only.includes(id)) && !skip.includes(id));
    if (errors.length) { found.errors.push(...errors.splice(0)); }
    for (const id of pages) {
      const row = { id, errors: [], raw: [], blank: false };
      console.log('robust: page ' + id);
      overAsked();
      try { show(id); } catch (e) { row.errors.push('show: ' + String((e && e.stack) || e).slice(0, 400)); }
      await dwell(1200, () => redrawPage(id));
      row.asks = overAsked();
      const main = document.getElementById('main');
      const text = main ? main.innerText || main.textContent || '' : '';
      row.raw = scan(layout === 'pages' ? text : document.body.innerText || '');
      row.blank = layout === 'pages' && text.replace(/\s+/g, ' ').trim().length < 15;
      row.chars = text.length;
      row.madeUp = /Madeup /.test(text);   // the scenario's own names on screen: its data was drawn
      row.loading = /\bLoading\b|being read|Reading your|still loading/i.test(text);
      row.errors.push(...errors.splice(0));
      found.pages.push(row);
      // Each sub-tab of the page in turn (blocks.js subTabs: buttons with role tab), each scanned as a page of its own.
      if (tabs && layout === 'pages') {
        const ids = [...document.querySelectorAll('#main button[role="tab"]')].map(b => b.id).filter(Boolean);
        for (const tid of ids) {
          const sub = { id: id + '/' + tid.replace('subtab-' + id + '-', ''), errors: [], raw: [], blank: false };
          console.log('robust: page ' + sub.id);
          const b = document.getElementById(tid);
          try { if (b) b.click(); } catch (e) { sub.errors.push('click: ' + String((e && e.stack) || e).slice(0, 400)); }
          await dwell(700, () => { redrawPage(id); const again = document.getElementById(tid); if (again) again.click(); });
          sub.asks = overAsked();
          const t2 = main ? main.innerText || main.textContent || '' : '';
          sub.raw = scan(t2);
          sub.blank = t2.replace(/\s+/g, ' ').trim().length < 15;
          sub.chars = t2.length;
          sub.errors.push(...errors.splice(0));
          found.pages.push(sub);
        }
      }
    }
    for (const sel of ['#worldTabs', '#boosterSpot', '#tabs']) {
      const n = document.querySelector(sel);
      if (n) found.header.push(...scan(n.innerText || '').map(x => sel + ' ' + x));
    }
    found.errors.push(...errors.splice(0));
    // What the page had to work with: proof the scenario's data was read (or a reason it was not).
    try {
      found.state = { catalogue: typeof catalogue !== 'undefined' && catalogue ? catalogue.length : 0, account: typeof account !== 'undefined' && account ? 'loaded' : 'none',
        accountProblem: typeof accountProblem !== 'undefined' ? accountProblem : '', frames: typeof account !== 'undefined' && account && account.warframes ? account.warframes.length : null };
    } catch (e) { found.state = { problem: String(e) }; }
    const pre = document.createElement('pre');
    pre.id = 'robust-out';
    pre.textContent = JSON.stringify(found);
    document.body.append(pre);
    document.title = 'ROBUST DONE ' + name;
    console.log('robust: done');
  }
  console.log('robust: stub loaded');
  window.addEventListener('load', () => { console.log('robust: load'); walk(); });
})();
