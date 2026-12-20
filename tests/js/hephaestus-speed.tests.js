// (Speed, 2026-12-17) Hephaestus drawn before its data is in: the desktop draws the windows it restores as Pantheon
// opens, before the helper has said which game data it has, and the page used to show "still loading" until something
// else drew it again (never, on the desktop). It now draws itself again once its data is in (forgeWaitForData in
// app/js/hephaestus.js), with a short, bounded timer and no timer at all for a window behind others. That part is read
// from the file and run here against made-up state, with a timer and a clock driven by hand: no helper, no network,
// no real timers. Sends nothing anywhere.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };
  const src = read('/js/hephaestus.js') || '';
  const from = src.indexOf('const FORGE_WAIT_MS'), to = src.indexOf('function renderHephaestus()');
  const code = from >= 0 && to > from ? src.slice(from, to) : '';

  // A made-up page: the globals the waiting code reads, a timer list and a clock run by hand, a note on the page in a
  // desktop window that records its listeners.
  function world(o) {
    const timers = [];
    const win = { listeners: [], addEventListener: (t, f) => win.listeners.push([t, f]), removeEventListener: (t, f) => { win.listeners = win.listeners.filter(x => !(x[0] === t && x[1] === f)); } };
    const note = { isConnected: true, textContent: 'still loading', closest: sel => (sel === '.desk-win' ? win : null) };
    const main = { contains: n => n === note && s.inFront };
    const s = Object.assign({
      dataStatus: null, gameFiles: null, catalogueBuild: null, current: 'hephaestus', inFront: true,
      accountsStatus: { current: null, accounts: [] }, account: null, accountProblem: '',
      loads: 0, redraws: 0, clock: 1000
    }, o || {});
    s.currentAccountMeta = () => (s.accountsStatus && s.accountsStatus.current ? { key: s.accountsStatus.current } : null);
    s.loadCatalogue = () => { s.loads++; return { then: (ok, bad) => { s.loaded = ok; s.failed = bad; } }; };
    s.redrawForge = () => { s.redraws++; note.isConnected = false; };
    s.setTimeout = f => { timers.push(f); return timers.length; };
    s.document = { getElementById: id => (id === 'main' ? main : null) };
    s.Date = { now: () => s.clock };
    const scope = new Proxy(s, { has: (t, k) => k in t });
    s.fns = new Function('S', 'with (S) { ' + code + '\nreturn { forgeWaitForData, forgeWait, forgeAccountPending }; }')(scope);
    s.note = note; s.win = win;
    s.step = (n, ms) => { for (let i = 0; i < (n || 1); i++) { s.clock += ms || 250; const f = timers.shift(); if (f) f(); } };
    s.pending = () => timers.length;
    s.press = () => { for (const [, f] of win.listeners.slice()) f(); s.step(); };
    return s;
  }
  const build = { build: 'b1' };

  T('hephaestus wait: the waiting code is in hephaestus.js and both waiting notes use it', () =>
    code.length > 200 && /forgeWaitForData\(wait\);\s*parts\.push\(wait\);\s*return parts;\s*\}\s*\n\s*if \(!gameFiles/.test(src) && (src.match(/forgeWaitForData\(wait\)/g) || []).length === 2);

  T('hephaestus wait: drawn before the game data status, it draws again once the data is in (no other redraw needed)', () => {
    const s = world();
    s.fns.forgeWaitForData(s.note);
    s.step(3);
    if (s.redraws || s.loads) return false;          // nothing known yet
    s.dataStatus = { current: build };
    s.step();
    if (s.loads !== 1 || s.redraws) return false;     // asks for the catalogue once
    s.step(2);
    if (s.loads !== 1) return false;                  // not again while it loads
    s.gameFiles = {}; s.catalogueBuild = 'b1'; s.loaded();
    if (s.redraws !== 1) return false;                // drawn as the catalogue comes in, not on a later tick
    s.step();
    return s.pending() === 0;                         // and the timer is gone
  });

  T('hephaestus wait: with no account on file, all in at once, it draws on the first look and leaves no timer', () => {
    const s = world({ dataStatus: { current: build }, gameFiles: {}, catalogueBuild: 'b1' });
    s.fns.forgeWaitForData(s.note);
    s.step();
    return s.redraws === 1 && s.pending() === 0 && s.loads === 0;
  });

  T('hephaestus wait: a window behind keeps no timer, is not pulled forward, and draws again when it comes forward', () => {
    const s = world({ dataStatus: { current: build }, gameFiles: {}, catalogueBuild: 'b1', current: 'home', inFront: false });
    s.fns.forgeWaitForData(s.note);
    s.step();
    if (s.redraws || s.pending() !== 0 || s.win.listeners.length !== 2) return false;
    s.press();                                        // a press while still behind (another window took it)
    if (s.redraws) return false;
    s.current = 'hephaestus'; s.inFront = true;
    s.press();
    return s.redraws === 1 && s.win.listeners.length === 0;
  });

  T('hephaestus wait: an account still being read is waited for, and it loads the catalogue itself', () => {
    const s = world({ dataStatus: { current: build }, accountsStatus: { current: 'k1', accounts: [{ key: 'k1' }] } });
    if (!s.fns.forgeAccountPending()) return false;
    s.fns.forgeWaitForData(s.note);
    s.step(4);
    if (s.loads || s.redraws) return false;           // the account's own reading loads the catalogue
    s.gameFiles = {}; s.catalogueBuild = 'b1';
    s.step(2);
    if (s.redraws) return false;                      // catalogue in, account not yet
    s.account = { arsenal: [] };
    s.step();
    return s.redraws === 1 && s.pending() === 0;
  });

  T('hephaestus wait: an account that does not come in time, or cannot be read, does not hold the page', () => {
    const slow = world({ dataStatus: { current: build }, accountsStatus: { current: 'k1', accounts: [{ key: 'k1' }] } });
    slow.fns.forgeWaitForData(slow.note);
    slow.step(1, 21000);
    if (slow.loads !== 1) return false;
    slow.gameFiles = {}; slow.catalogueBuild = 'b1'; slow.loaded();
    const bad = world({ accountsStatus: { current: 'k1', accounts: [{ key: 'k1' }] }, accountProblem: 'HTTP 500' });
    return slow.redraws === 1 && !bad.fns.forgeAccountPending();
  });

  T('hephaestus wait: the helper not having answered about accounts yet counts as one on the way', () =>
    world({ accountsStatus: null }).fns.forgeAccountPending() === true && world().fns.forgeAccountPending() === false);

  T('hephaestus wait: the timer gives up after FORGE_WAIT_MAX_MS when the data never comes', () => {
    const s = world();
    s.fns.forgeWaitForData(s.note);
    s.step(200, 250);                                 // 50 s of looks
    return s.pending() === 0 && s.redraws === 0 && /FORGE_WAIT_MAX_MS = 30000/.test(code);
  });

  T('hephaestus wait: a waiting note that has left the page stops the timer', () => {
    const s = world();
    s.fns.forgeWaitForData(s.note);
    s.step();
    s.note.isConnected = false;
    s.step();
    return s.pending() === 0 && s.redraws === 0 && s.fns.forgeWait.node === null;
  });

  T('hephaestus wait: a catalogue that cannot be read says so and stops', () => {
    const s = world({ dataStatus: { current: build } });
    s.fns.forgeWaitForData(s.note);
    s.step();
    s.failed(new Error('HTTP 500'));
    s.step();
    return /Could not load game data: HTTP 500/.test(s.note.textContent) && s.pending() === 0 && s.redraws === 0;
  });

  // (Bug hunt 2, same files) BH2-007: the weapon strip's build line goes by the saved build, not the name being typed.
  T('hephaestus strip (BH2-007): not saved until saved, then the name as saved, and redrawn after a save', () => {
    const at = src.indexOf('function forgeStripBuildLine()'), end = src.indexOf('function renderHephaestus()');
    if (at < 0 || end < at) return false;
    const s = { forge: { buildId: null, name: 'Typed only' }, forgeBuilds: [{ id: 'b1', name: 'Saved name' }] };
    const line = new Function('S', 'with (S) { ' + src.slice(at, end) + '\nreturn forgeStripBuildLine; }')(new Proxy(s, { has: (t, k) => k in t }));
    const unsaved = line();
    s.forge.buildId = 'b1';
    const saved = line();
    s.forgeBuilds = [];
    return unsaved === 'Not saved as a build yet' && saved === 'Build: Saved name' && line() === 'Build: Typed only' && /if \(stripHook\.draw\) stripHook\.draw\(\);/.test(src);
  });

  // BH2-014 and BH2-015, read as text in the three bench files.
  T('hephaestus saved builds (BH2-014, BH2-015): one mod is "1 mod", and a nameless Warframe build is refused', () => {
    const frame = read('/js/hephaestus-frame.js') || '', companion = read('/js/hephaestus-companion.js') || '';
    const plural = [src, frame, companion].every(t => !/\.length \+ ' mods'\)|\bmods \+ ' mods'\)|: 0\) \+ ' mods'\)/.test(t) && /PantheonFormat\.word\([^)]*, ' mod', ' mods'\)/.test(t));   // (normalise step 8) plurals through format.js
    return plural && !/' build';/.test(frame) && /Give the build a name\./.test(frame) && /Give the build a name\./.test(companion) && /Give the build a name\./.test(src);
  });
})(window.PantheonTest);
