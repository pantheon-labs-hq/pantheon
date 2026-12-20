// Tests for PantheonActive (app/js/active.js, 0.1.89 performance pass): the page's loops sleep while Pantheon is not
// in use. A made-up window and document stand in for Pantheon's own window (window.pantheonActive and pantheonSeen,
// with their events), and a made-up clock for the timers, so nothing here waits.
'use strict';

(function (T) {
  // A made-up world: fake timers on a made-up clock, a window that says whether Pantheon is in use and seen.
  function world() {
    let clock = 1000, nextId = 1;
    const timers = new Map();
    const win = new EventTarget(), doc = new EventTarget();
    doc.hidden = false; doc.hasFocus = () => true;
    const P = PantheonActive.make({ win, doc, now: () => clock,
      setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: clock + ms }); return id; },
      clearTimeout: id => { timers.delete(id); } });
    // Moves the clock on by ms, firing each timer as its time comes (in order).
    const pass = ms => {
      const end = clock + ms;
      for (;;) {
        let first = null;
        for (const [id, t] of timers) if (t.at <= end && (!first || t.at < first[1].at)) first = [id, t];
        if (!first) break;
        timers.delete(first[0]); clock = Math.max(clock, first[1].at); first[1].fn();
      }
      clock = end;
    };
    const set = (active, seen) => {
      win.pantheonActive = active; if (seen !== undefined) win.pantheonSeen = seen;
      win.dispatchEvent(new Event('pantheon:seen')); win.dispatchEvent(new Event('pantheon:active'));
    };
    return { P, pass, set, win, doc, timers };
  }

  T('PantheonActive (0.1.89): a loop runs every period while in use, sleeps with no timer while not, and runs once at once on return', () => {
    const w = world(); let runs = 0;
    w.set(true, true);
    w.P.every(1000, () => { runs++; });
    w.pass(3000);
    const inUse = runs;                      // 3
    w.set(false, false);                     // hidden: covered or minimised
    const noTimer = w.timers.size === 0;
    w.pass(10000);
    const slept = runs === inUse;
    w.set(true, true);                       // back: a run fell due, so it runs at once
    w.pass(0);
    const caught = runs === inUse + 1;
    w.pass(1000);
    const again = runs === inUse + 2;
    const r = { inUse, noTimer, slept, caught, again, runs };
    if (inUse === 3 && noTimer && slept && caught && again) return true;
    throw new Error(JSON.stringify(r));
  });

  T('PantheonActive (0.1.89): back before a run fell due, the loop waits for the rest of its period, and runs only once for a long time away', () => {
    const w = world(); let runs = 0;
    w.set(true, true);
    w.P.every(10000, () => { runs++; });
    w.pass(4000); w.set(false, false); w.pass(2000); w.set(true, true);
    w.pass(3999);
    const notYet = runs === 0;
    w.pass(1);
    const due = runs === 1;
    w.set(false, false); w.pass(3600000); w.set(true, true); w.pass(0);
    const once = runs === 2;
    if (notYet && due && once) return true;
    throw new Error(JSON.stringify({ notYet, due, once, runs }));
  });

  T('PantheonActive (0.1.89): away (seen beside the game, another program in front) follows whenAway: run, a slower period, or pause', () => {
    const w = world(); const n = { run: 0, slow: 0, pause: 0 };
    w.set(true, true);
    w.P.every(1000, () => { n.run++; }, { whenAway: 'run', whenHidden: 'pause' });
    w.P.every(1000, () => { n.slow++; }, { whenAway: 5000 });
    w.P.every(1000, () => { n.pause++; });
    w.set(false, true);
    const state = w.P.state();
    w.pass(20000);
    const away = Object.assign({}, n);
    w.set(false, false); w.pass(20000);       // hidden: all three asleep (whenHidden: pause)
    const hidden = n.run === away.run && n.slow === away.slow && n.pause === away.pause;
    const r = { state, away, hidden };
    if (state === 'away' && away.run === 20 && away.slow === 4 && away.pause === 0 && hidden) return true;
    throw new Error(JSON.stringify(r));
  });

  T('PantheonActive (0.1.89): a run that returns a promise is waited for, so runs never pile up; stop ends the loop', async () => {
    const w = world(); let started = 0, finish = null;
    w.set(true, true);
    const loop = w.P.every(1000, () => { started++; return new Promise(res => { finish = res; }); });
    w.pass(5000);
    const one = started === 1;               // still waiting for the first answer
    finish(); await Promise.resolve(); await Promise.resolve();
    w.pass(1000);
    const two = started === 2;
    finish(); await Promise.resolve(); await Promise.resolve();
    loop.stop();
    w.pass(5000);
    const stopped = started === 2 && w.P.count() === 0;
    if (one && two && stopped) return true;
    throw new Error(JSON.stringify({ one, two, stopped, started }));
  });

  T('PantheonActive (0.1.89): the three states, from the window\'s two signals and the document (a browser tab has only the document)', () => {
    const w = world();
    w.set(true, true); const a = w.P.state();
    w.set(false, true); const b = w.P.state();
    w.set(false, false); const c = w.P.state();
    w.set(true, false); const d = w.P.state();      // in use counts as seen
    w.doc.hidden = true; w.doc.dispatchEvent(new Event('visibilitychange')); const e = w.P.state();
    // A browser: no window signals; shown and focused is in use, shown alone is seen.
    const tab = world(); delete tab.win.pantheonActive; let focus = false; tab.doc.hasFocus = () => focus;
    const f = tab.P.state(); focus = true; const g = tab.P.state();
    const r = [a, b, c, d, e, f, g].join(',');
    if (r === 'active,away,hidden,active,hidden,away,active') return true;
    throw new Error(r);
  });

  T('PantheonActive (0.1.89): the page\'s loops are on it: no setInterval left in the files that had one, except those kept for a reason', () => {
    const read = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app/js/' + p, false); x.send(); return x.responseText; };
    const moved = ['main.js', 'heimdall.js', 'boosters.js', 'world-tabs.js', 'names.js', 'desktop.js', 'ebisu.js', 'kairos.js', 'appupdate.js', 'cephalon.js', 'social.js', 'site-browser.js'];
    // Kept, each for its reason: main.js's effects clock (fxApply, already stopped while away by the Pause setting)
    // and the game data's 1.5 s look while an update runs (it ends with the update).
    const kept = { 'main.js': 2 };
    const problems = [];
    for (const f of moved) {
      const n = (read(f).match(/\bsetInterval\(/g) || []).length;
      if (n !== (kept[f] || 0)) problems.push(f + ' has ' + n);
    }
    if (!/PantheonActive\.every\(1000, heimdallTick, \{ whenAway: 'run', whenHidden: 'pause'(, page: 'heimdall')? \}\)/.test(read('heimdall.js'))) problems.push('Heimdall does not keep asking while seen beside the game');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('PantheonActive (0.1.89, page costs): covered() is true only for a rectangle wholly under the others, also when it takes several of them', () => {
    const C = PantheonActive.covered;
    const r = { x: 100, y: 100, w: 200, h: 100 };
    const got = [
      C(r, [{ x: 0, y: 0, w: 1000, h: 1000 }]),                                   // one big window over it
      C(r, [{ x: 100, y: 100, w: 100, h: 100 }, { x: 200, y: 100, w: 100, h: 100 }]),   // two halves
      C(r, [{ x: 100, y: 100, w: 100, h: 100 }, { x: 201, y: 100, w: 100, h: 100 }]),   // a 1 px strip still shows
      C(r, [{ x: 300, y: 100, w: 100, h: 100 }]),                                 // only touching
      C(r, []),
      C(r, [{ x: 50, y: 50, w: 300, h: 60 }, { x: 50, y: 110, w: 120, h: 200 }, { x: 170, y: 110, w: 200, h: 200 }])
    ].join(',');
    if (got === 'true,true,false,false,false,true') return true;
    throw new Error(got);
  });

  T('PantheonActive (0.1.89, page costs): a loop with { page } follows whenHidden (pause, or its slower period) while its window is not seen; a loop without a page keeps its own rate', () => {
    const w = world(); let pageRuns = 0, plain = 0, slow = 0;
    const unseen = new Set();
    w.P.setPageSeen(id => !unseen.has(id));
    w.set(true, true);
    w.P.every(1000, () => { pageRuns++; }, { whenAway: 'run', whenHidden: 'pause', page: 'heimdall' });
    w.P.every(1000, () => { plain++; });
    w.P.every(1000, () => { slow++; }, { whenHidden: 5000, page: 'sites' });   // a covered window's loop at its whenHidden rate
    w.pass(3000);
    unseen.add('heimdall'); unseen.add('sites'); w.P.pagesChanged();
    const st = w.P.stateOf('heimdall'), other = w.P.stateOf('kairos'), none = w.P.stateOf();
    w.pass(5000);
    const slept = pageRuns === 3 && plain === 8 && slow === 4;   // the global loop kept its 1 s; the slow one ran once in 5 s
    unseen.delete('heimdall'); w.P.pagesChanged(); w.pass(0);
    const back = pageRuns === 4;
    const r = { st, other, none, slept, back, pageRuns, plain, slow };
    if (st === 'hidden' && other === 'active' && none === 'active' && slept && back) return true;
    throw new Error(JSON.stringify(r));
  });

  T('PantheonActive (0.1.89, page costs): quiet after 30 s in use without input (data-still on the page), ended by input or a return; no timer while not in use', () => {
    const docEl = { dataset: {} };
    // A second world whose document has a root element, as the page's has.
    let clock = 1000, nextId = 1; const timers = new Map();
    const win = new EventTarget(), doc = new EventTarget(); doc.hidden = false; doc.hasFocus = () => true; doc.documentElement = docEl;
    win.pantheonActive = true; win.pantheonSeen = true;
    const P = PantheonActive.make({ win, doc, now: () => clock,
      setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: clock + ms }); return id; }, clearTimeout: id => { timers.delete(id); } });
    const pass = ms => { const end = clock + ms; for (;;) { let f = null; for (const [id, t] of timers) if (t.at <= end && (!f || t.at < f[1].at)) f = [id, t]; if (!f) break; timers.delete(f[0]); clock = Math.max(clock, f[1].at); f[1].fn(); } clock = end; };
    const told = []; P.onQuiet(q => told.push(q));
    pass(29000); const notYet = !P.quiet() && !docEl.dataset.still;
    win.dispatchEvent(new Event('keydown')); pass(29000); const reset = !P.quiet();
    pass(1000); const still = P.quiet() && docEl.dataset.still === 'yes';
    const noTimerQuiet = timers.size === 0;
    win.dispatchEvent(new Event('pointermove')); const woke = !P.quiet() && !('still' in docEl.dataset);
    win.pantheonActive = false; win.dispatchEvent(new Event('pantheon:active'));
    const noTimerAway = timers.size === 0;
    pass(60000); const awayNotQuiet = !P.quiet();
    win.pantheonActive = true; win.dispatchEvent(new Event('pantheon:active'));
    pass(29999); const backFresh = !P.quiet(); pass(1); const backQuiet = P.quiet();
    const r = { notYet, reset, still, noTimerQuiet, woke, noTimerAway, awayNotQuiet, backFresh, backQuiet, told: told.join(',') };
    if (notYet && reset && still && noTimerQuiet && woke && noTimerAway && awayNotQuiet && backFresh && backQuiet && r.told === 'true,false,true') return true;
    throw new Error(JSON.stringify(r));
  });

  T('PantheonActive (0.1.89, page costs): the page windows\' loops name their page (Heimdall, Kairos, Iris); the global loops (status, data, accounts, world tabs) name none', () => {
    const read = p => { const x = new XMLHttpRequest(); x.open('GET', '../../app/js/' + p, false); x.send(); return x.responseText; };
    const problems = [];
    const want = { 'heimdall.js': "page: 'heimdall'", 'kairos.js': "page: 'kairos'", 'site-browser.js': "page: 'sites'" };
    for (const f of Object.keys(want)) if (read(f).indexOf(want[f]) < 0) problems.push(f + ' has no ' + want[f]);
    for (const f of ['main.js', 'world-tabs.js', 'boosters.js', 'appupdate.js', 'names.js', 'cephalon.js', 'ebisu.js', 'social.js', 'desktop.js']) {
      for (const m of read(f).match(/PantheonActive\.every\([^\n]*/g) || []) if (/\bpage:/.test(m)) problems.push(f + ': ' + m.slice(0, 80));
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
