// The pop-up that asks before an update goes in while Pantheon is in front (app/js/appupdate.js, appUpdateAsk), against a
// made-up helper that writes down what it was asked.
'use strict';

(function (T) {
  const tick = () => new Promise(r => setTimeout(r, 0));
  const btn = text => [...appUpdateDialog().querySelectorAll('button')].find(b => b.textContent === text);
  // One at a time (window.shareTurn, as the other notices' tests), with the page's own functions put back afterwards.
  const inTurn = (state, fn) => () => {
    // Once every script of this page is in: one loaded meanwhile may bring a postJson of its own, which then can't be taken away.
    const loaded = document.readyState === 'complete' ? null : new Promise(r => window.addEventListener('load', r, { once: true }));
    const run = (window.shareTurn || Promise.resolve()).then(async () => {
      await loaded;
      const names = ['api', 'postJson'], had = {}, h = { asked: [], fails: null };
      for (const n of names) had[n] = Object.getOwnPropertyDescriptor(window, n);
      const was = [appUpdate, appUpdateNotNow];
      try {
        appUpdateNotNow = '';
        window.api = async () => Object.assign({ latest: '9.9.9', available: true, restartNeeded: false }, state);
        window.postJson = async path => { h.asked.push(path.split('/').pop()); if (h.fails) throw h.fails; return { ok: true }; };
        const wrong = await fn(h); if (wrong) throw new Error(String(wrong)); return true;
      } finally {
        if (appUpdateDialog()) appUpdateDialog().remove();
        [appUpdate, appUpdateNotNow] = was;
        for (const n of names) if (had[n]) Object.defineProperty(window, n, had[n]); else delete window[n];
      }
    });
    window.shareTurn = run.catch(() => null); return run;
  };
  const press = async text => { btn(text).click(); for (let i = 0; i < 6; i++) await tick(); };

  T('Update pop-up: Install now installs the downloaded version, then starts it', inTurn({}, async h => {
    appUpdateAsk('9.9.9'); if (!/9\.9\.9/.test(appUpdateDialog().textContent)) return 'the version is not named';
    if (appUpdateDialog().contains(document.activeElement) && document.activeElement.tagName === 'BUTTON') return 'a button has the focus';
    await press('Install now'); return h.asked.join() === 'install,restart' ? null : h.asked.join();
  }));
  T('Update pop-up: one already installed is only started, and a development folder starts by itself', inTurn({ restartNeeded: true }, async h => {
    appUpdateAsk('9.9.9'); await press('Install now'); if (h.asked.join() !== 'restart') return h.asked.join();
    appUpdateDialog().remove(); h.asked.length = 0; window.api = async () => ({ channel: 'dev' });
    appUpdateAsk('9.9.10'); await press('Install now'); return h.asked.join() === 'install' ? null : 'dev: ' + h.asked.join();
  }));
  T('Update pop-up: Not now installs nothing and holds for that version; the next version asks again', inTurn({}, async h => {
    appUpdateAsk('9.9.9'); await press('Not now'); appUpdateAsk('9.9.9'); if (appUpdateDialog()) return 'it asked again';
    appUpdateAsk('9.9.10'); return appUpdateDialog() && !h.asked.length ? null : 'the next version did not ask';
  }));
  T('Update pop-up: it goes when the moment has passed, and stays one while it is open', inTurn({}, async () => {
    appUpdateAsk('9.9.9'); appUpdateAsk('9.9.9'); if (document.querySelectorAll('dialog.upd-ask').length !== 1) return 'not one';
    appUpdateAsk(''); return appUpdateDialog() ? 'it stayed' : null;
  }));
  T('Update pop-up: an install that fails says why and can be closed', inTurn({}, async h => {
    h.fails = Object.assign(new Error('409'), { data: { problem: 'made-up reason' } });
    appUpdateAsk('9.9.9'); await press('Install now');
    if (!/made-up reason/.test(appUpdateDialog().textContent)) return appUpdateDialog().textContent;
    await press('Close'); return appUpdateDialog() ? 'it stayed' : null;
  }));
})(window.PantheonTest);
