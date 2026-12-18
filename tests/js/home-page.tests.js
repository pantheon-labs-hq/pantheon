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
    const back = stub({ account: { arsenal: [] }, currentAccountMeta: () => ({ key: 'made-up-2', importedAt: 200 }), janusData: { for: 'made-up-1|100|', busy: false },
      janusLoad: meta => { calls.push(meta.key); return Promise.resolve(); }, janusStatsFor: () => ({}), PantheonStats: { headline: () => [] } });
    try {
      const card = TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(calls.join() === 'made-up-2', 'read again for the new account');
      ok(/Reading your records/.test(card.textContent), 'says it is reading');
      window.janusData.busy = true;
      window.setTimeout = (f, ms) => { timers.push(ms); return timers.length; };
      todayJanus.timer = null;
      for (let i = 0; i < 3; i++) TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(timers.length === 1, 'one wait, not ' + timers.length);
      window.janusData = { for: 'made-up-2|200|', busy: false };
      const shown = TODAY_WIDGETS.lifetime({ facts: {}, now: Date.now() }, () => {});
      ok(calls.length === 1 && !/Reading/.test(shown.textContent), 'kept once read');
    } finally { window.setTimeout = realTimeout; todayJanus.timer = null; back(); }
    return true;
  });

})(window.PantheonTest);
