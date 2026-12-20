// PantheonActive (0.1.89, performance pass): whether Pantheon is in use, and the page's repeating loops, which sleep
// while it is not. A profile found the page asking the helper every second or few while the game was in front.
//
// Three states, from what Pantheon's own window tells the page (helper/Pantheon.Window.psm1, Update-PantheonActive):
//   'active'  in use: window.pantheonActive true (in a browser: the tab shown and focused);
//   'away'    still seen, but another program is in front (window.pantheonSeen true), as Heimdall is on a second
//             monitor beside the game (in a browser: the tab shown, not focused);
//   'hidden'  not seen: minimised, wholly behind other windows, or the tab hidden.
//
// PantheonActive.every(ms, fn, { whenAway, whenHidden }) runs fn every ms while in use. whenAway and whenHidden say
// what it does in those states: 'pause' (no timer at all; once back, fn runs at once if a run fell due meanwhile, then
// every ms again), a slower period in ms, or 'run' (as when in use). whenAway is 'pause' unless given; whenHidden is
// 'pause' unless given, or 'run' when whenAway is. A run that returns a promise is waited for before the next is timed,
// so runs never pile up. Returns { stop(), run() }: run() runs fn now and times the next from then.
//
// (0.1.89, page costs) { page: id }: a loop of one page's window on the desktop (app/js/desktop.js). While that
// window is minimised or wholly behind other windows (desktop.js says so with PantheonActive.setPageSeen), the loop
// follows its whenHidden rule, as it does while Pantheon itself is hidden; desktop.js calls pagesChanged() when its
// windows move. A loop with no page (the page's own data, the helper's status) goes by Pantheon's window alone.
//
// (0.1.89, page costs) Quiet: in use, but no input (pointer, keys, wheel, touch) for 30 s. The html element then has
// data-still="yes" (the themes' drifting motes pause by it, app/css/pantheon.css) until the next input or the next
// return to Pantheon. onQuiet(fn) is told of each change. Its one timer runs only while in use and not yet quiet.
'use strict';

(function (global) {
  const RULES = ['pause', 'run'];
  function make(env) {
    const W = env.win, D = env.doc, later = env.setTimeout, cancel = env.clearTimeout, clock = env.now;
    function active() {
      if (D && D.hidden) return false;
      if (W && typeof W.pantheonActive === 'boolean') return W.pantheonActive;
      return !D || typeof D.hasFocus !== 'function' || D.hasFocus();
    }
    function seen() {
      if (D && D.hidden) return false;
      if (active()) return true;
      if (W && typeof W.pantheonSeen === 'boolean') return W.pantheonSeen;
      return true;   // a browser tab that is shown is seen, focused or not
    }
    function state() { return active() ? 'active' : seen() ? 'away' : 'hidden'; }
    // Whether a rectangle { x, y, w, h } is wholly under the others (the windows above it): what is left of it once
    // each of them is taken away, piece by piece, is nothing. Edges that only touch do not cover.
    function covered(r, over) {
      let left = r && r.w > 0 && r.h > 0 ? [{ x: r.x, y: r.y, w: r.w, h: r.h }] : [];
      for (const o of over || []) {
        if (!o || !(o.w > 0) || !(o.h > 0)) continue;
        const next = [];
        for (const p of left) {
          const x1 = Math.max(p.x, o.x), y1 = Math.max(p.y, o.y), x2 = Math.min(p.x + p.w, o.x + o.w), y2 = Math.min(p.y + p.h, o.y + o.h);
          if (x1 >= x2 || y1 >= y2) { next.push(p); continue; }
          if (p.y < y1) next.push({ x: p.x, y: p.y, w: p.w, h: y1 - p.y });                       // above the cover
          if (y2 < p.y + p.h) next.push({ x: p.x, y: y2, w: p.w, h: p.y + p.h - y2 });             // below it
          if (p.x < x1) next.push({ x: p.x, y: y1, w: x1 - p.x, h: y2 - y1 });                     // to its left
          if (x2 < p.x + p.w) next.push({ x: x2, y: y1, w: p.x + p.w - x2, h: y2 - y1 });          // to its right
        }
        left = next;
        if (!left.length) return true;
      }
      return !left.length;
    }
    let pageSeen = null;   // desktop.js: id -> false while that page's window is minimised or wholly covered
    function stateOf(page) {
      const s = state();
      if (!page || s === 'hidden' || typeof pageSeen !== 'function') return s;
      let shown = true;
      try { shown = pageSeen(page) !== false; } catch (e) { shown = true; }
      return shown ? s : 'hidden';
    }

    const QUIET_MS = env.quietMs > 0 ? env.quietMs : 30000;
    const root = D && D.documentElement ? D.documentElement : null;
    const quietWatchers = new Set();
    let quiet = false, lastInput = clock(), quietTimer = null;
    function setQuiet(q) {
      if (q === quiet) return;
      quiet = q;
      if (root && root.dataset) { if (q) root.dataset.still = 'yes'; else delete root.dataset.still; }
      for (const w of [...quietWatchers]) { try { w(q); } catch (e) { /* a watcher's own problem */ } }
    }
    function quietCheck() {
      quietTimer = null;
      if (state() !== 'active') return;
      const left = lastInput + QUIET_MS - clock();
      if (left > 0) { quietTimer = later(quietCheck, left); return; }
      setQuiet(true);
    }
    function quietArm() {
      if (quietTimer !== null || quiet || state() !== 'active' || (!root && !quietWatchers.size)) return;
      quietTimer = later(quietCheck, Math.max(0, lastInput + QUIET_MS - clock()));
    }
    function quietStop() { if (quietTimer !== null) { cancel(quietTimer); quietTimer = null; } }
    function input() { lastInput = clock(); if (quiet) setQuiet(false); quietArm(); }
    if (W && W.addEventListener) for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) W.addEventListener(ev, input, { capture: true, passive: true });

    const loops = new Set(), watchers = new Set();
    let was = state();
    function changed() {
      const s = state();
      if (s === was) return;
      was = s;
      if (s === 'active') input(); else quietStop();   // back in use: as an input; not in use: no quiet timer
      for (const l of [...loops]) l.arm();
      for (const w of [...watchers]) { try { w(s); } catch (e) { /* a watcher's own problem */ } }
    }
    if (W && W.addEventListener) for (const ev of ['pantheon:active', 'pantheon:seen', 'focus', 'blur']) W.addEventListener(ev, changed);
    if (D && D.addEventListener) D.addEventListener('visibilitychange', changed);
    quietArm();

    const ruleOk = r => RULES.indexOf(r) >= 0 || (typeof r === 'number' && r > 0);
    function every(ms, fn, opts) {
      const o = opts || {};
      const away = o.whenAway === undefined ? 'pause' : o.whenAway;
      const hidden = o.whenHidden === undefined ? (away === 'run' ? 'run' : 'pause') : o.whenHidden;
      if (!(ms > 0) || typeof fn !== 'function' || !ruleOk(away) || !ruleOk(hidden)) throw new Error('PantheonActive.every: a period, a function and pause, run or a period for away and hidden');
      const loop = { timer: null, last: clock(), busy: false, stopped: false, page: typeof o.page === 'string' ? o.page : null };
      const page = typeof o.page === 'string' && o.page ? o.page : null;
      const period = () => { const s = stateOf(page), r = s === 'active' ? 'run' : s === 'away' ? away : hidden; return r === 'pause' ? 0 : r === 'run' ? ms : r; };
      const done = () => { loop.busy = false; loop.arm(); };
      function go() {
        loop.timer = null;
        if (loop.stopped || loop.busy) return;
        if (!period()) { loop.arm(); return; }
        loop.last = clock(); loop.busy = true;
        let r;
        try { r = fn(); } catch (e) { r = null; }
        if (r && typeof r.then === 'function') r.then(done, done); else done();
      }
      loop.arm = () => {
        if (loop.timer !== null) { cancel(loop.timer); loop.timer = null; }
        if (loop.stopped || loop.busy) return;
        const p = period();
        if (!p) return;   // asleep: woken by the next change of state
        loop.timer = later(go, Math.max(0, loop.last + p - clock()));
      };
      loops.add(loop);
      loop.arm();
      return {
        stop() { loop.stopped = true; loops.delete(loop); if (loop.timer !== null) { cancel(loop.timer); loop.timer = null; } },
        run() { if (loop.stopped) return; if (loop.timer !== null) { cancel(loop.timer); loop.timer = null; } if (!loop.busy) go(); }
      };
    }
    return {
      now: active, seen, state, every, covered,
      onChange(fn) { watchers.add(fn); return () => watchers.delete(fn); },
      changed,   // the page's own windows call it when they change what counts (and the tests do)
      stateOf,
      setPageSeen(fn) { pageSeen = typeof fn === 'function' ? fn : null; for (const l of [...loops]) if (l.page) l.arm(); },
      pagesChanged() { for (const l of [...loops]) if (l.page) l.arm(); },
      quiet() { return quiet; },
      onQuiet(fn) { quietWatchers.add(fn); quietArm(); return () => quietWatchers.delete(fn); },
      count() { return loops.size; },
      make
    };
  }
  global.PantheonActive = typeof window !== 'undefined' && typeof document !== 'undefined'
    ? make({ win: window, doc: document, setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id), now: () => Date.now() })
    : { make };
})(typeof window !== 'undefined' ? window : this);
