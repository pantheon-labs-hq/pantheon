// Tests for Home's page code (app/js/today.js, plan 57) after bug hunt 3: the drag's own type, Janus's records per
// account, the build of the day read again, the focus kept over redraws, the layout kept in this browser, Escape and
// leaving Home ending Arrange, Undo after Reset, the drop markers and the live region, and the CSS of the grid. Made-up
// globals only (no account, no helper): each test puts back what it changed.
'use strict';

(function (T) {
  const ok = (v, what) => { if (!v) throw new Error(what || 'not so'); };
  // Sets window globals for one test and gives a function that puts them back.
  const stub = values => {
    const had = {};
    for (const [k, v] of Object.entries(values)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = v; }
    return () => { for (const [k, h] of Object.entries(had)) { if (h) window[k] = h.v; else delete window[k]; } };
  };
  // A made-up #main for the test (the page's own is not on the engine page).
  const withMain = () => { const old = document.getElementById('main'); if (old) old.id = 'mainKept'; const m = el('main', { id: 'main' }); document.body.append(m); return () => { m.remove(); if (old) old.id = 'main'; }; };
  const css = (() => { const x = new XMLHttpRequest(); x.open('GET', '../../app/css/parts.css', false); x.send(); return x.responseText || ''; })();
  const rule = sel => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };

  T('Home (BH3-002): a widget dragged carries Home\'s own type, not text a desktop icon or the taskbar takes for a page; an icon takes only another icon', () => {
    const cell = el('div', {}), dt = new DataTransfer();
    todayDragWire(cell, { id: 'goals', size: 'small' });
    cell.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    todayArrange.drag = null;
    ok(dt.getData('text/plain') === '', 'no text/plain');
    ok(dt.getData(TODAY_DRAG_TYPE) === 'goals', 'own type');
    // The desktop's icons: a drop of anything but a pinned page changes nothing.
    if (typeof deskIcons === 'function' && typeof desk !== 'undefined' && desk.d) {
      const box = document.getElementById('deskIcons') || document.body.appendChild(el('div', { id: 'deskIcons', 'data-made-up': '1' }));
      const kept = desk.d.pinned;
      try {
        desk.d.pinned = ['home', 'kairos'];
        deskIcons();
        const icon = box.querySelector('[data-page="kairos"]'), drop = new DataTransfer();
        drop.setData('text/plain', 'goals');
        icon.dispatchEvent(new DragEvent('drop', { dataTransfer: drop, bubbles: true, cancelable: true }));
        ok(desk.d.pinned.join() === 'home,kairos', 'pinned unchanged: ' + desk.d.pinned.join());
      } finally { desk.d.pinned = kept; if (box.dataset.madeUp) box.remove(); else deskIcons(); }
    }
    return true;
  });

  T('Home (BH3-006, BH3-074): Lifetime stats reads Janus\'s records again for another account or import, and waits with one timer while Janus reads', () => {
    const calls = [], timers = [], realTimeout = window.setTimeout;
    // janus.js (on the page for the assistant's tests) declares janusData as a const: its fields are set, not window's.
    const lex = typeof janusData !== 'undefined' && !Object.prototype.hasOwnProperty.call(window, 'janusData');
    const jdKept = lex ? Object.assign({}, janusData) : null;
    const setJ = v => { if (lex) { for (const k of Object.keys(janusData)) delete janusData[k]; Object.assign(janusData, v); } else window.janusData = v; };
    setJ({ for: 'made-up-1|100|', busy: false });
    const back = stub({ account: { arsenal: [] }, currentAccountMeta: () => ({ key: 'made-up-2', importedAt: 200 }),
      janusLoad: meta => { calls.push(meta.key); return Promise.resolve(); }, janusStatsFor: () => ({}), PantheonStats: { headline: () => [] } });
    try {
      const card = TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(calls.join() === 'made-up-2', 'read again for the new account');
      ok(/Reading your records/.test(card.textContent), 'says it is reading');
      (lex ? janusData : window.janusData).busy = true;
      window.setTimeout = (f, ms) => { timers.push(ms); return timers.length; };
      todayJanus.timer = null;
      for (let i = 0; i < 3; i++) TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(timers.length === 1, 'one wait, not ' + timers.length);
      setJ({ for: 'made-up-2|200|', busy: false });
      const shown = TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(calls.length === 1 && !/Reading/.test(shown.textContent), 'kept once read');
    } finally { window.setTimeout = realTimeout; todayJanus.timer = null; back(); if (lex) setJ(jdKept); else delete window.janusData; }
    return true;
  });

  T('Home (BH3-027): the build of the day is read again after a minute, and "could not be read" is told apart from "no builds"', () => {
    let reads = 0, answer = [{ kind: 'W', id: 'b1', name: 'Made-up build', kindName: 'Weapon build' }];
    const back = stub({ goToReadBuilds: () => { reads++; return Promise.resolve(answer); }, lastStatus: { version: 'x' }, goToOpenBuild: () => {} });
    Object.assign(todayBuilds, { list: null, at: 0, reading: false, failed: false });
    const now = Date.now();
    TODAY_WIDGETS['build-day']({ facts: {}, now }, () => {});
    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      ok(reads === 1 && todayBuilds.list.length === 1, 'first read');
      TODAY_WIDGETS['build-day']({ facts: {}, now: now + 1000 }, () => {});
      ok(reads === 1, 'not again within the minute');
      answer = [];
      window.lastStatus = null;
      TODAY_WIDGETS['build-day']({ facts: {}, now: Date.now() + TODAY_BUILDS_FRESH_MS + 1000 }, () => {});
      ok(reads === 2, 'read again after a minute');
    }).then(() => Promise.resolve()).then(() => {
      const card = TODAY_WIDGETS['build-day']({ facts: {}, now: todayBuilds.at + 10 }, () => {});
      ok(todayBuilds.failed && /could not be read/.test(card.textContent), 'told as not read: ' + card.textContent);
      return true;
    }).finally(() => { Object.assign(todayBuilds, { list: null, at: 0, reading: false, failed: false }); back(); });
  });

  T('Home (BH3-023): the control the keyboard is on is found by its widget and name, so a redraw can put it back', () => {
    const done = withMain();
    try {
      const b = el('button', { type: 'button', 'data-ctl': 'handle' });
      document.getElementById('main').append(el('div', { 'data-widget': 'goals' }, b), el('button', { type: 'button', 'data-ctl': 'done' }));
      b.focus();
      const a = todayFocusNow();
      ok(a && a[0] === 'goals' && a[1] === 'handle', JSON.stringify(a));
      document.querySelector('#main [data-ctl="done"]').focus();
      ok(JSON.stringify(todayFocusNow()) === '["","done"]');
    } finally { done(); }
    return true;
  });

  T('Home (BH3-024): before the settings arrive, Home uses the layout kept in this browser; once they are in, it keeps theirs', () => {
    let kept = null;
    const KEY = 'pantheon.home';   // (the key today.js keeps the layout under)
    try { kept = localStorage.getItem(KEY); } catch (e) { return true; }   // (no storage: nothing to test)
    const mine = PantheonHomeLayout.save(PantheonHomeLayout.move(PantheonHomeLayout.fresh(), 'states', 'de-check'));
    const back = stub({ settingsLoaded: false, userSettings: { home: '' } });
    try {
      localStorage.setItem(KEY, mine);
      todayArrange.cache = null; todayArrange.pending = null;
      ok(PantheonHomeLayout.shown(todayLayout())[0].id === 'states', 'kept layout first');
      window.settingsLoaded = true; window.userSettings = { home: PantheonHomeLayout.save(PantheonHomeLayout.fresh()) };
      ok(PantheonHomeLayout.shown(todayLayout())[0].id === 'de-check', 'settings win');
      ok(localStorage.getItem(KEY) === window.userSettings.home, 'kept for next time');
    } finally { if (kept === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, kept); todayArrange.cache = null; back(); }
    return true;
  });

  T('Home (BH3-047, BH3-048): Escape anywhere in Home ends arranging; going to another page ends it too', () => {
    const done = withMain(), drawn = [];
    const back = stub({ current: 'home', show: id => drawn.push(id) });
    try {
      const b = el('button', { type: 'button', 'data-ctl': 'done' });
      document.getElementById('main').append(b); b.focus();
      todayArrange.on = true;
      b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      ok(!todayArrange.on && drawn.join() === 'home', 'Escape on Done');
      todayArrange.on = true; window.current = 'ganesha';
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      ok(!todayArrange.on, 'left Home');
      todayArrange.on = true; window.current = 'home';
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      ok(todayArrange.on, 'still on Home');
    } finally { todayArrange.on = false; todayArrange.focus = null; todayArrange.said = ''; done(); back(); }
    return true;
  });

  T('Home (BH3-049): Reset to default can be undone, and the next change forgets the undo', () => {
    const H = PantheonHomeLayout, mine = H.save(H.hide(H.fresh(), 'year'));
    const back = stub({ current: 'other', show: () => {}, settingsLoaded: true, userSettings: { home: mine },
      saveSettings: changes => { window.userSettings = Object.assign({}, window.userSettings, changes); return Promise.resolve(); } });
    try {
      todayArrange.cache = null; todayArrange.pending = null;
      todayReset();
      ok(H.same(todayLayout(), H.fresh()) && todayArrange.undo && H.same(todayArrange.undo, H.clean(mine)), 'reset, undo kept');
      todayUndo();
      ok(H.same(todayLayout(), H.clean(mine)) && !todayArrange.undo, 'undone');
      todayReset(); todayChange(H.hide(todayLayout(), 'states'), '', null);
      ok(!todayArrange.undo, 'forgotten after another change');
    } finally { Object.assign(todayArrange, { pending: null, cache: null, undo: null, said: '', focus: null }); back(); }
    return true;
  });

  T('Home (BH3-051): the drop marker stays while over the bar\'s own buttons and is drawn by height in a tall widget; changes are said in one live region outside the page', () => {
    const cell = el('div', { style: 'width:100px;height:300px' }, el('button', { type: 'button' }, 'x'));
    document.body.append(cell);
    try {
      todayDragWire(cell, { id: 'goals', size: 'tall' });
      todayArrange.drag = 'states';
      cell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: 10, clientY: cell.getBoundingClientRect().top + 5 }));
      ok(cell.classList.contains('home-drop-before') && cell.classList.contains('home-drop-v'), 'above, by height');
      cell.dispatchEvent(new DragEvent('dragleave', { bubbles: true, relatedTarget: cell.firstChild }));
      ok(cell.classList.contains('home-drop-before'), 'kept over its own button');
      cell.dispatchEvent(new DragEvent('dragleave', { bubbles: true, relatedTarget: document.body }));
      ok(!cell.classList.contains('home-drop-before'), 'gone when left');
      todayAnnounce('Made-up change.');
      const live = document.getElementById('homeLive');
      ok(live && live.getAttribute('aria-live') === 'polite' && !live.closest('#main'), 'live region outside the page');
    } finally { todayArrange.drag = null; cell.remove(); }
    return true;
  });

  T('Home (BH3-025, BH3-026, BH3-051): the grid keeps the list\'s order (no dense filling), goal cards fit a small cell, and the markers have an above and below', () => {
    const grid = rule('.home-grid');
    ok(grid && /grid-auto-flow:\s*row;/.test(grid) && !/dense/.test(grid), 'grid flow: ' + grid);
    ok(/minmax\(min\(280px, 100%\), 1fr\)/.test(rule('.today-goals')), 'goal columns');
    ok(/0 -4px 0/.test(rule('.home-drop-v.home-drop-before')) && /0 4px 0/.test(rule('.home-drop-v.home-drop-after')), 'markers by height');
    return true;
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 3) Janus's play time: minutes under an hour, hours above (janus.js is loaded before this file).
(function (T) {
  T('Janus: play time under an hour in minutes, "under 1 min" for less, hours above', () => {
    if (typeof janusHours !== 'function') return false;
    return janusHours(12 * 60000) === '12 min' && janusHours(20000) === 'under 1 min' && janusHours(0) === 'under 1 min' &&
      janusHours(90 * 60000) === '1.5 h' && janusHours(12 * 3600000) === '12 h';
  });
})(window.PantheonTest);
