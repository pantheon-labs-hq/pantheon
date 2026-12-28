// Sharing map tiles (app/js/tile-share.js): the notice before the first tile, the question where one is asked, and the deletion, against a
// made-up helper that writes down what it was asked.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  const notice = () => document.querySelector('dialog.tile-share-notice');
  const btn = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent === text);
  // One at a time (window.shareTurn: the map tiles' and the error reports' tests take turns), with the page's own api, saveSettings, gameConfirm and settings put back afterwards.
  const inTurn = (state, fn) => () => {
    const run = (window.shareTurn || Promise.resolve()).then(async () => {
      const names = ['api', 'gameConfirm', 'TOKEN'], had = {}, asked = [], h = { state: Object.assign({ ask: false, answer: '', notice: true, sets: 0, tiles: 0, lastAt: 0, deleting: false, problem: '' }, state), asked, fails: false };
      for (const n of names) had[n] = Object.getOwnPropertyDescriptor(window, n);
      try {
        window.TOKEN = 'made-up'; window.gameConfirm = async () => true;
        window.api = async (path, o) => { const b = o && JSON.parse(o.body); if (b && h.fails) throw new Error('made up'); asked.push(b || 'read'); if (b && b.forget) h.state.deleting = true; if (b && b.answer) h.state.answer = b.answer; return h.state; };
        const wrong = await fn(h); if (wrong) throw new Error(String(wrong)); return true;
      } finally {
        if (notice()) notice().remove();
        for (const n of names) if (had[n]) Object.defineProperty(window, n, had[n]); else delete window[n];
      }
    });
    window.shareTurn = run.catch(() => null); return run;
  };
  const said = (h, ...want) => JSON.stringify(h.asked) === JSON.stringify(want) ? null : JSON.stringify(h.asked);

  const wait = async () => { for (let i = 0; i < 4; i++) await tick(); };

  T('Map tiles: the notice has no way to switch sending off, and OK counts as seen', inTurn({}, async h => {
    await tileShareCheck(); if (notice().querySelectorAll('button').length !== 1 || /turn/i.test(notice().textContent)) return notice().textContent;
    btn(notice(), 'OK').click(); await wait();
    return said(h, 'read', { seen: true }) || (notice() ? 'the notice stayed' : null);
  }));
  T('Map tiles: closing the notice with Esc is having seen it', inTurn({}, async h => {
    await tileShareCheck(); notice().dispatchEvent(new Event('cancel', { cancelable: true })); await wait();
    return said(h, 'read', { seen: true }) || (notice() ? 'the notice stayed' : null);
  }));
  T('Map tiles: where the player is asked, yes and no are told to the helper, and Esc answers nothing', inTurn({ ask: true }, async h => {
    await tileShareCheck(); notice().dispatchEvent(new Event('cancel', { cancelable: true })); await wait(); if (notice()) return 'the notice stayed';
    await tileShareCheck(); btn(notice(), 'No').click(); await wait();
    await tileShareCheck(); btn(notice(), 'Yes, send them').click(); await wait();
    return said(h, 'read', 'read', { answer: 'no' }, 'read', { answer: 'yes' });
  }));
  T('Map tiles: when the answer can\'t be saved, the notice stays and says so', inTurn({ ask: true }, async h => {
    h.fails = true; await tileShareCheck(); btn(notice(), 'Yes, send them').click(); await wait();
    return said(h, 'read') || (notice() && !btn(notice(), 'No').disabled && /nothing is sent/.test(notice().textContent) ? null : 'no word of it');
  }));
  T('Map tiles: no notice while none is due', inTurn({ notice: false }, async () => { await tileShareCheck(); return notice() ? 'it showed' : null; }));
  T('Map tiles: Settings has no switch; deleting what was sent says it is under way', inTurn({ sets: 2, tiles: 5, lastAt: 1798000000000 }, async h => {
    const s = renderTileShare(); await tick();
    const before = s.textContent; btn(s, 'Delete the tiles I sent').click(); await wait();
    return said(h, 'read', { forget: true }) || (/5 tiles sent/.test(before) && !/null|said (yes|no)/.test(before) && /being deleted/.test(s.textContent) && !s.querySelector('input') && s.querySelectorAll('button').length === 1 && btn(s, 'Delete the tiles I sent').disabled ? null : s.textContent);
  }));
  T('Map tiles: where the player is asked, Settings changes the answer both ways', inTurn({ ask: true, answer: 'yes' }, async h => {
    const s = renderTileShare(); await tick();
    btn(s, 'Stop sending them').click(); await wait(); if (!/You said no/.test(s.textContent)) return s.textContent;
    btn(s, 'Send them').click(); await wait();
    return said(h, 'read', { answer: 'no' }, { answer: 'yes' }) || (/You said yes/.test(s.textContent) ? null : s.textContent);
  }));
})(window.PantheonTest);
