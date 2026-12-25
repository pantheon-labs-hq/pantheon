// Tests for the page asking again for a mastered count the helper could not work out (2026-12-23, main.js
// baselineAgainPlan / baselineAgainNow and the baseline panel's card): when the asks are made, what the card says,
// and when nothing is asked. The parts are read from app/js/main.js and run here with a made-up clock and made-up
// answers of the helper: no helper, no network, no real timer.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };   // (line ends as checked out)
  const src = read('/js/main.js');
  const slice = (from, to) => { const a = src.indexOf(from), b = a >= 0 ? src.indexOf(to, a) : -1; return a >= 0 && b > a ? src.slice(a, b + to.length) : ''; };
  const run = (code, scope, names) => new Function('S', 'with (S) { ' + code + '\nreturn { ' + names + ' }; }')(new Proxy(scope, { has: (t, k) => k in t }));
  const tick = () => new Promise(r => setTimeout(r, 0));
  const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
  const code = slice('// (2026-12-23, the mastered count not known) When the helper', '  return parts;\n}');

  // The page around the panel: the account, the helper's answers (taken in turn, the last one kept), a clock moved by
  // hand, and Muninn drawn into a box that is in the document while the page is shown.
  function world(answers) {
    const timers = new Map(), S = {};
    let seq = 0;
    Object.assign(S, {
      now: 1000000, delays: [], asked: [], answers: answers.slice(), current: 'muninn', meta: { key: 'k1' },
      accountBaseline: null, accountEeApplied: null, box: null,
      Date: { now: () => S.now },
      setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: S.now + ms }); S.delays.push(ms); return id; },
      clearTimeout: id => { timers.delete(id); },
      currentAccountMeta: () => S.meta,
      apiKept: path => { S.asked.push(path); const a = S.answers.length > 1 ? S.answers.shift() : S.answers[0]; return Promise.resolve(a); },
      deskActive: () => false, deskDataChanged: () => {},
      provNote: () => 'from AlecaFrame', leafName: x => x, pricedPurchases: () => ({ rows: [] }), purchaseText: () => '',
      show: () => { S.draw(); }
    });
    S.fns = run(code, S, 'baselinePanel, baselineAgainReset, baselineAgainNow, state: () => baselineAgain');
    S.draw = () => {
      if (S.box) S.box.remove();
      S.box = el('div', { hidden: true }, ...S.fns.baselinePanel());
      document.body.append(S.box);
    };
    S.leave = () => { if (S.box) S.box.remove(); S.box = null; };
    S.card = () => { const c = S.box && [...S.box.querySelectorAll('section.card')].find(x => /Things mastered/.test(x.textContent)); return c ? c.textContent : ''; };
    S.pending = () => timers.size;
    // The next timer comes: the clock moves to it and it runs.
    S.fire = async () => {
      let next = null;
      for (const [id, t] of timers) if (!next || t.at < next[1].at) next = [id, t];
      if (!next) return false;
      timers.delete(next[0]); S.now = next[1].at; await next[1].fn(); await settle();
      return true;
    };
    // A reading of the accounts with this answer (refreshAccountsNow's ask for the baseline: the tries start again).
    S.read = b => { S.accountBaseline = b; S.fns.baselineAgainReset(S.meta.key); S.draw(); };
    return S;
  }
  const unknown = ms => ({ masteryRank: { value: 5 }, masteredCount: null, masteredCountNote: 'The mastered count from AlecaFrame could not be worked out (the rule could not be run).', masteredCountRetryMs: ms });
  const known = n => ({ masteryRank: { value: 5 }, masteredCount: { value: n, source: 'aleca' }, masteredCountNote: null, masteredCountRetryMs: 0 });
  const cleanUp = S => { S.leave(); S.fns.baselineAgainReset(''); };

  T('baseline asked again (2026-12-23): a count not known is asked for again 3 times, after about 6 s, 30 s and 2 min (the helper\'s own wait + 1 s when longer), the card says when, then that Pantheon stopped', async () => {
    if (!code) return 'the panel\'s code not found in main.js';
    const S = world([unknown(30000), unknown(120000), unknown(600000)]);
    try {
      S.read(unknown(5000));
      const said = [S.card()];
      for (let i = 0; i < 3; i++) { await S.fire(); said.push(S.card()); }
      if (S.asked.length !== 3 || !S.asked.every(p => p === '/api/account/baseline?key=k1')) return 'asked ' + S.asked.join();
      if (S.delays.join() !== '6000,31000,121000') return 'waits ' + S.delays.join();
      if (S.pending()) return 'a timer left after the third try';
      if (await S.fire()) return 'asked a fourth time';
      const want = [/Not known yet.*could not be worked out.*Pantheon asks again in about 6 seconds\./, /asks again in about 30 seconds\./, /asks again in about 2 minutes\./,
        /Pantheon stopped asking after 3 tries; it asks again with the next import or reading of the game's log, or when Pantheon starts again\./];
      for (let i = 0; i < want.length; i++) if (!want[i].test(said[i])) return 'card ' + i + ': ' + said[i];
      return S.fns.state().tries === 3;
    } finally { cleanUp(S); }
  });

  T('baseline asked again (2026-12-23): a longer wait of the helper\'s is kept to (10 min: asked after 10 min 1 s, said "about 10 minutes")', async () => {
    if (!code) return 'the panel\'s code not found in main.js';
    const S = world([known(7)]);
    try {
      S.read(unknown(600000));
      const said = S.card();
      await S.fire();
      return S.delays[0] === 601000 && /asks again in about 10 minutes\./.test(said) && S.asked.length === 1 || 'waits ' + S.delays.join() + ': ' + said;
    } finally { cleanUp(S); }
  });

  T('baseline asked again (2026-12-23): nothing is asked once the card has left the page, nor for another account; the panel drawn again goes on with the tries already made', async () => {
    if (!code) return 'the panel\'s code not found in main.js';
    const S = world([unknown(30000)]);
    try {
      S.read(unknown(5000));
      await S.fire();                                   // try 1, made
      if (S.asked.length !== 1) return 'first try not made';
      S.leave();                                        // another page
      await S.fire();                                   // its timer comes: nothing asked
      if (S.asked.length !== 1) return 'asked with the card gone';
      if (S.pending()) return 'a timer set with the card gone';
      S.draw();                                         // Muninn again: the second wait, not the first again
      if (S.delays[S.delays.length - 1] !== 31000 || !/asks again in about 30 seconds\./.test(S.card())) return 'drawn again: ' + S.delays.join() + ' ' + S.card();
      S.meta = { key: 'k2' };                           // another account chosen before it comes
      await S.fire();
      if (S.asked.length !== 1) return 'asked for another account';
      return S.fns.state().tries === 1;
    } finally { cleanUp(S); }
  });

  T('baseline asked again (2026-12-23): an answer with the count shows it, says no more about asking, and sets no timer; a new reading of the accounts starts the tries again', async () => {
    if (!code) return 'the panel\'s code not found in main.js';
    const S = world([unknown(30000), known(1234)]);
    try {
      S.read(unknown(5000));
      await S.fire(); await S.fire();
      const shown = S.card();
      if (!/Things mastered/.test(shown) || shown.indexOf((1234).toLocaleString(PantheonFormat.locale())) < 0 || /asks again|stopped asking|Not known/.test(shown)) return 'shown: ' + shown;
      if (S.pending() || S.fns.state().tries !== 0) return 'after the count: ' + S.pending() + ' timers, ' + S.fns.state().tries + ' tries';
      S.read(unknown(5000));                            // later, a reading of the accounts comes with the count not known again
      return S.fns.state().tries === 0 && S.delays[S.delays.length - 1] === 6000 && /asks again in about 6 seconds\./.test(S.card()) || S.card();
    } finally { cleanUp(S); }
  });

  T('baseline asked again (2026-12-23): main.js starts the tries again after its own ask for the baseline in a reading of the accounts', () => {
    return /accountBaseline = await apiKept\('\/api\/account\/baseline\?key=' \+ meta\.key\); \} catch \(e\) \{ accountBaseline = null; \} baselineAgainReset\(meta\.key\); \}/.test(src);
  });
})(window.PantheonTest);
