// Error reports (app/js/error-share.js): the notice before the first one, what it shows, and the switch, against a
// made-up helper that writes down what it was asked.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  const notice = () => document.querySelector('dialog.error-share-notice');
  const btn = (root, text) => [...root.querySelectorAll('button')].find(b => b.textContent === text);
  // One at a time (window.shareTurn: the map tiles' and the error reports' tests take turns), with the page's own api, saveSettings, gameConfirm and settings put back afterwards.
  const inTurn = (state, fn) => () => {
    const run = (window.shareTurn || Promise.resolve()).then(async () => {
      const names = ['api', 'saveSettings', 'gameConfirm', 'userSettings', 'TOKEN'], had = {}, asked = [], h = { state: Object.assign({ ready: true, on: true, notice: true, sent: 0, lastAt: 0, next: [{ step: 'Trail', type: '', msg: 'Cannot open <value>', stack: ['Go Pantheon.Trail.psm1:3'], n: 2 }] }, state), asked, saveFails: false };
      for (const n of names) had[n] = Object.getOwnPropertyDescriptor(window, n);
      try {
        window.TOKEN = 'made-up'; window.userSettings = { errorShare: 'on' }; window.gameConfirm = async () => true;
        window.api = async (path, o) => { asked.push(o ? JSON.parse(o.body) : 'read'); return h.state; };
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

  T('Error reports: OK on the notice is told to the helper, and the switch stays on', inTurn({}, async h => {
    await errorShareCheck(); btn(notice(), 'OK').click(); await tick(); await tick();
    return said(h, 'read', { seen: true }) || (notice() ? 'the notice stayed' : null);
  }));
  T('Error reports: Turn it off on the notice switches off before it counts as answered', inTurn({}, async h => {
    await errorShareCheck(); btn(notice(), 'Turn it off').click(); await tick(); await tick();
    return said(h, 'read', { errorShare: 'off' }, { seen: true });
  }));
  T('Error reports: when the switch can\'t be saved, the notice stays and is not answered', inTurn({}, async h => {
    h.saveFails = true; await errorShareCheck(); btn(notice(), 'Turn it off').click(); await tick(); await tick();
    return said(h, 'read') || (notice() && !btn(notice(), 'OK').disabled && /nothing is sent/.test(notice().textContent) ? null : 'no word of it');
  }));
  T('Error reports: closing the notice with Esc answers nothing', inTurn({}, async h => {
    await errorShareCheck(); notice().dispatchEvent(new Event('cancel', { cancelable: true })); await tick();
    return said(h, 'read') || (notice() ? 'the notice stayed' : null);
  }));
  T('Error reports: a version that can\'t share yet shows no notice and no switch', inTurn({ ready: false }, async () => {
    await errorShareCheck(); const s = renderErrorShare(); await tick();
    return notice() || !s.hidden || s.children.length ? 'something showed' : null;
  }));
  T('Error reports: the notice shows word for word what would go', inTurn({}, async () => {
    await errorShareCheck(); const t = notice().textContent;
    return /Trail Cannot open <value> \(2 times\)Go Pantheon\.Trail\.psm1:3/.test(t) ? null : t;
  }));
  T('Error reports: switched off in Settings it is saved, and nothing more is listed', inTurn({ notice: false, sent: 3, lastAt: 1798000000000 }, async h => {
    const s = renderErrorShare(); await tick();
    const before = s.textContent, sw = s.querySelector('input'); h.state.next = []; sw.checked = false; sw.dispatchEvent(new Event('change')); await tick(); await tick(); await tick();
    return said(h, 'read', { errorShare: 'off' }, 'read') || (/3 errors reported/.test(before) && /What would be sent \(1\)/.test(before) && !s.querySelector('details') && !s.querySelector('input').checked ? null : s.textContent);
  }));
  T('Error reports: a script error is told once a minute with its places, and what is no fault is not', inTurn({}, async () => {
    const had = window.fetch, sent = []; window.fetch = async (path, o) => { sent.push([path, JSON.parse(o.body)]); return new Response('{}'); };
    try {
      const e = new TypeError('made-up fault ' + Math.random()); e.stack = 'TypeError: x\n    at drawMap (http://' + location.host + '/js/lachesis-trail.js?v=1:12:34)';
      const told = [errorShareTell(e), errorShareTell(e), errorShareTell(null, 'Script error.'), errorShareTell(null, 'ResizeObserver loop limit exceeded'), errorShareTell(new DOMException('x', 'AbortError'))];
      return told.join() === 'true,false,false,false,false' && sent.length === 1 && sent[0][0] === '/api/errors/page' && sent[0][1].type === 'TypeError' ? null : JSON.stringify([told, sent]);
    } finally { window.fetch = had; }
  }));
})(window.PantheonTest);
