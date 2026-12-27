// Sharing map tiles (app/js/tile-share.js): the notice before the first tile, the switch and the deletion, against a
// made-up helper that writes down what it was asked.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  const notice = () => document.querySelector('dialog.tile-share-notice');
  const btn = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent === text);
  // One at a time (window.shareTurn: the map tiles' and the error reports' tests take turns), with the page's own api, saveSettings, gameConfirm and settings put back afterwards.
  const inTurn = (state, fn) => () => {
    const run = (window.shareTurn || Promise.resolve()).then(async () => {
      const names = ['api', 'saveSettings', 'gameConfirm', 'userSettings', 'TOKEN'], had = {}, asked = [], h = { state: Object.assign({ ready: true, on: true, notice: true, sets: 0, tiles: 0, lastAt: 0, deleting: false, problem: '' }, state), asked, saveFails: false };
      for (const n of names) had[n] = Object.getOwnPropertyDescriptor(window, n);
      try {
        window.TOKEN = 'made-up'; window.userSettings = { tileShare: 'on' }; window.gameConfirm = async () => true;
        window.api = async (path, o) => { asked.push(o ? JSON.parse(o.body) : 'read'); if (o && JSON.parse(o.body).forget) h.state.deleting = true; return h.state; };
        window.saveSettings = async c => { if (!h.saveFails) { asked.push(c); window.userSettings = Object.assign({}, userSettings, c); } };
        const wrong = await fn(h); if (wrong) throw new Error(String(wrong)); return true;
      } finally {
        if (notice()) notice().remove();
        for (const n of names) if (had[n]) Object.defineProperty(window, n, had[n]); else delete window[n];
      }
    });
    window.shareTurn = run.catch(() => null); return run;
  };
  const said = (h, ...want) => JSON.stringify(h.asked) === JSON.stringify(want) ? null : JSON.stringify(h.asked);

  T('Map tiles: OK on the notice is told to the helper, and the switch stays on', inTurn({}, async h => {
    await tileShareCheck(); btn(notice(), 'OK').click(); await tick(); await tick();
    return said(h, 'read', { seen: true }) || (notice() ? 'the notice stayed' : null);
  }));
  T('Map tiles: Turn it off on the notice switches off before it counts as answered', inTurn({}, async h => {
    await tileShareCheck(); btn(notice(), 'Turn it off').click(); await tick(); await tick();
    return said(h, 'read', { tileShare: 'off' }, { seen: true });
  }));
  T('Map tiles: when the switch can\'t be saved, the notice stays and is not answered', inTurn({}, async h => {
    h.saveFails = true; await tileShareCheck(); btn(notice(), 'Turn it off').click(); await tick(); await tick();
    return said(h, 'read') || (notice() && !btn(notice(), 'OK').disabled && /nothing is sent/.test(notice().textContent) ? null : 'no word of it');
  }));
  T('Map tiles: closing the notice with Esc answers nothing', inTurn({}, async h => {
    await tileShareCheck(); notice().dispatchEvent(new Event('cancel', { cancelable: true })); await tick();
    return said(h, 'read') || (notice() ? 'the notice stayed' : null);
  }));
  T('Map tiles: a version that can\'t share yet shows no notice and no switch', inTurn({ ready: false }, async () => {
    await tileShareCheck(); const s = renderTileShare(); await tick();
    return notice() || !s.hidden || s.children.length ? 'something showed' : null;
  }));
  T('Map tiles: deleting what was sent also switches sharing off, and says it is under way', inTurn({ sets: 2, tiles: 5, lastAt: 1798000000000 }, async h => {
    const s = renderTileShare(); await tick();
    const before = s.textContent; btn(s, 'Delete the tiles I sent').click(); await tick(); await tick(); await tick();
    return said(h, 'read', { tileShare: 'off' }, { forget: true }) || (/5 tiles sent/.test(before) && /being deleted/.test(s.textContent) && !s.querySelector('input').checked && btn(s, 'Delete the tiles I sent').disabled ? null : s.textContent);
  }));
})(window.PantheonTest);
