// Tests for a new player's first start (2026-12-27): what a page shows while the game data is missing, coming or read,
// that such a page is drawn again by itself, and the line with its button while there is no account. The parts are read
// from app/js/main.js and today.js and run here against made-up state: no helper, no network.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };
  const src = read('/js/main.js'), home = read('/js/today.js');
  const fn = (from, name) => { const a = from.indexOf('\nfunction ' + name + '('); if (a < 0) return ''; const line = from.indexOf('\n', a + 1), one = from.slice(a, line); return /\}$/.test(one) ? one : from.slice(a, from.indexOf('\n}', a) + 2); };
  const run = (code, scope, names) => new Function('S', 'with (S) { ' + code + '\nreturn { ' + names + ' }; }')(new Proxy(scope, { has: (t, k) => k in t }));
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };

  // The two waiting functions, with a page (#main) of their own; show draws what the made-up page needs.
  function waitWorld(state) {
    const main = el('div', {});   // (no id: other checks have a #main of their own meanwhile)
    const S = Object.assign({ dataStatus: null, catalogue: null, gameFiles: null, catalogueBuild: null, current: 'ganesha', el, main, shown: [], updates: 0, loads: 0,
      document: { querySelectorAll: q => main.querySelectorAll(q.replace('#main ', '')), activeElement: null } }, state);
    S.gameDataUpdateNow = () => { S.updates++; };
    S.loadCatalogue = async () => { S.loads++; if (S.loadFails) throw new Error('made up'); S.catalogue = [{}]; S.gameFiles = {}; S.catalogueBuild = S.dataStatus.current.build; };
    S.show = page => { S.shown.push(page); main.replaceChildren(S.complete ? el('p', {}, 'the page') : S.fns.gameDataWaiting()); };
    S.fns = run(fn(src, 'gameDataWaiting') + fn(src, 'gameDataWaitingDraw'), S, 'gameDataWaiting, gameDataWaitingDraw');
    main.append(S.fns.gameDataWaiting());
    document.body.append(main);
    S.end = () => main.remove();
    return S;
  }

  T('first start: while the game data comes down a page counts the files in place, and is drawn by itself once it is there', async () => {
    const S = waitWorld({ dataStatus: { running: true, current: null, progress: { done: 1, total: 4 } }, complete: true });
    try {
      const before = S.main.textContent;
      S.dataStatus = { running: true, current: null, progress: { done: 3, total: 4 } };
      S.fns.gameDataWaitingDraw();
      const later = S.main.textContent, bar = S.main.querySelector('.progress i').style.width;
      S.dataStatus = { running: false, current: { build: 'b1' } };
      S.fns.gameDataWaitingDraw(); await settle();
      return /\(1 of 4\)/.test(before) && /\(3 of 4\)/.test(later) && bar === '75%' && S.shown.join() === 'ganesha' && S.main.textContent === 'the page';
    } finally { S.end(); }
  });

  T('first start: a page opened with the data downloaded but not read yet reads it by itself, also without an account', async () => {
    const S = waitWorld({ dataStatus: { running: false, current: { build: 'b1' } }, complete: true });
    try { await settle(); return S.loads === 1 && S.main.textContent === 'the page'; } finally { S.end(); }
  });

  T('first start: a download that failed says so with "Try again"; never downloaded, "Download it now"; each starts it once', () => {
    const S = waitWorld({ dataStatus: { running: false, current: null, progress: { state: 'failed', step: 'made up' } } });
    try {
      const b = S.main.querySelector('button'), failed = b.textContent; b.click(); b.click();
      S.dataStatus = { running: false, current: null };
      S.fns.gameDataWaitingDraw();
      return failed === 'Try again' && S.updates === 1 && S.main.querySelector('button').textContent === 'Download it now';
    } finally { S.end(); }
  });

  T('first start: data read with a file missing says so with a button and is not read over and over; data that cannot be read says so', async () => {
    const S = waitWorld({ dataStatus: { running: false, current: { build: 'b1' } } }), F = waitWorld({ dataStatus: { running: false, current: { build: 'b1' } }, loadFails: true });
    try {
      await settle(); S.fns.gameDataWaitingDraw(); await settle(); S.fns.gameDataWaitingDraw(); await settle();
      return S.loads === 1 && S.shown.length === 1 && S.main.querySelector('button').textContent === 'Download it again' && /could not be read/.test(F.main.textContent) && F.loads === 1;
    } finally { S.end(); F.end(); }
  });

  T('first start: refreshData draws the waiting pages again', () => /else gameDataWaitingDraw\(\);/.test(src.slice(src.indexOf('async function refreshData('))));

  T('first start: with no account a page says so with a button to Inventory; with only a public profile it asks for the inventory; before the helper has said, it is reading', () => {
    const shown = [], S = { el, accountsStatus: null, account: null, accountProblem: '', show: p => shown.push(p), meta: null };
    S.currentAccountMeta = () => S.meta;
    const f = run(['accountPending', 'accountProfileOnly', 'noAccountLine', 'accountReadingLine'].map(n => fn(src, n)).join('\n'), S, 'noAccountLine, accountPending');
    const reading = f.noAccountLine('Made up.').textContent;
    S.accountsStatus = { accounts: [] };
    const none = f.noAccountLine('Made up.', 'And more.'); none.querySelector('button').click();
    S.meta = { key: 'k', source: 'de-profile' };
    const half = f.noAccountLine('Made up.'), pending = f.accountPending();
    S.meta = { key: 'k', source: 'aleca' };
    return /^Reading your account/.test(reading) && /Made up\. And more\./.test(none.textContent) && none.querySelector('button').textContent === 'Load your account' && shown.join() === 'muninn'
      && /public profile/.test(half.textContent) && half.querySelector('button').textContent === 'Load your inventory' && !pending && f.accountPending();
  });

  T('first start: Home\'s "Start here" card ticks what is done, leads to loading an account, and stays away once hidden', () => {
    const kept = {}, shown = [];
    const S = { el, TODAY_START_KEY: 'pantheon.start.hidden', localStorage: { getItem: k => kept[k] || null, setItem: (k, v) => { kept[k] = v; } }, show: p => shown.push(p), PantheonBlocks: { rememberTab() { } },
      dataStatus: { current: null }, accountPlay: { setting: 'off' }, accountProfileOnly: () => false, gameDataWaiting: () => el('p', { class: 'waits' }, 'waiting'), missionTrackingOnButton: () => el('button', {}, 'Turn mission tracking on'), todayRedraw() { } };
    const f = run(fn(home, 'todayStartHidden') + fn(home, 'todayStart'), S, 'todayStart, todayStartHidden');
    const done = n => [...n.querySelectorAll('.start-step')].map(s => s.dataset.done).join('');
    const first = f.todayStart(), a = done(first), waits = !!first.querySelector('.waits');
    S.dataStatus = { current: { build: 'b1' } }; S.accountPlay = { setting: 'on' };
    const next = f.todayStart(), press = t => [...next.querySelectorAll('button')].find(b => b.textContent === t).click();
    press('Load your account'); press('See what is on now');
    const was = f.todayStartHidden(); press('Hide this');
    return a === '000' && waits && done(next) === '101' && shown.join() === 'muninn,kairos' && !was && f.todayStartHidden();
  });
})(window.PantheonTest);
