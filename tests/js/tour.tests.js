// Tests for the tour guide (plan 59): the script (app/js/engine/tour.js) and the page part (app/js/tour.js) on a
// stand-in page: the stops' order, skipping a stop whose target is not on screen, Back, Next and End, the keys, where
// the mark and box go, which voice may speak, and the mute and the offer kept. Made-up targets and a stand-in voice:
// nothing is spoken and nothing of the player's is read.
'use strict';

(function (T) {
  const P = window.PantheonTour;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const ok = (v, why) => { if (!v) throw new Error(why || 'not so'); };
  const memStore = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };
  // The harness starts every test at once; the page tests share the one tour, so they take turns.
  let turn = Promise.resolve();
  const inTurn = fn => () => { const p = turn.then(fn); turn = p.catch(() => {}); return p; };

  T('Tour (plan 59): the stops run from the welcome through the desktop, Start, search, live chips, boosters, Home and the main pages to the goodbye; each has plain words and its own id', () => {
    const ids = P.STOPS.map(s => s.id);
    eq(ids.length, new Set(ids).size);
    eq(ids[0], 'welcome'); eq(ids[ids.length - 1], 'bye');
    const order = ['desktop', 'taskbar', 'start', 'search', 'groups', 'live', 'boosters', 'home', 'arrange', 'hephaestus', 'athena', 'ganesha', 'ask', 'kairos', 'ebisu', 'lachesis', 'muninn', 'mimir', 'settings'];
    let last = -1;
    for (const id of order) { const i = ids.indexOf(id); ok(i > last, id + ' out of order'); last = i; }
    for (const s of P.STOPS) {
      ok(s.title && s.text && s.text.length < 320, s.id + ' needs short words');
      ok(!/\bJSON\b|selector|\bDOM\b|\bCSS\b/.test(s.text), s.id + ' uses a technical word');
      for (const sel of s.targets || []) document.querySelector(sel);   // every selector is valid (a bad one throws)
    }
    ok(P.STOPS.filter(s => s.page && s.id !== 'arrange' && !s.ai).every(s => s.targets.indexOf('#main') >= 0), 'a page stop falls back to the page itself');
    ok(P.STOPS.filter(s => s.ai).map(s => s.id).join() === 'ask', 'only "Ask about this" needs the local AI');
    ok(P.STOPS.find(s => s.id === 'ask').targets.indexOf('#main') < 0, '"Ask about this" never lights the whole page in its place');
    return true;
  });

  T('Tour (plan 59): a stop whose target is not on screen is skipped quietly, both ways; stops of the other layout are skipped too', () => {
    const stops = [{ id: 'a' }, { id: 'b', targets: ['#x'] }, { id: 'c', targets: ['#y'], only: 'desktop' }, { id: 'd', targets: ['#z'] }, { id: 'e' }];
    const here = s => s.id !== 'b';
    eq(P.step(stops, 0, 1, 'pages', here), 3);     // b missing, c is the desktop's
    eq(P.step(stops, 0, 1, 'desktop', here), 2);
    eq(P.step(stops, 3, -1, 'pages', here), 0);
    eq(P.step(stops, 4, 1, 'pages', here), -1);
    eq(P.step(stops, 0, -1, 'pages', here), -1);
    const withAi = [{ id: 'a' }, { id: 'ask', ai: true, targets: ['#q'] }, { id: 'b' }];
    eq(P.step(withAi, 0, 1, 'pages', () => true, false), 2);   // the local AI off: "Ask about this" is skipped
    eq(P.step(withAi, 0, 1, 'pages', () => true, true), 1);
    eq(P.step(withAi, 2, -1, 'desktop', () => true), 0);
    eq(P.textFor(P.STOPS.find(s => s.id === 'start'), 'pages').indexOf('All pages'), 0);
    eq(P.textFor(P.STOPS.find(s => s.id === 'start'), 'desktop').indexOf('Start'), 0);
    return true;
  });

  T('Tour (plan 59): Next, Back and End: Next skips a missing target, Back goes to the one before, Next past the last ends; End puts things back once', () => {
    const drawn = [], said = [];
    let hushed = 0, finished = 0, prepared = [];
    const stops = [{ id: 'a', title: 'A', text: 'one' }, { id: 'b', title: 'B', text: 'two', targets: ['#gone'] }, { id: 'c', title: 'C', text: 'three', targets: ['#c'], page: 'kairos' }, { id: 'd', title: 'D', text: 'four' }];
    const R = P.run(stops, {
      layout: () => 'pages', prepare: s => { prepared.push(s.id); return Promise.resolve(); }, here: s => Promise.resolve(s.id !== 'b'),
      draw: (s, i, info) => { drawn.push(s.id + ':' + info.number + '/' + info.count + (info.first ? ':first' : '') + (info.last ? ':last' : '')); },
      speak: t => said.push(t), hush: () => { hushed++; }, finish: () => { finished++; }
    });
    return R.start()
      .then(() => R.back())          // nothing before the first: it stays
      .then(() => R.next())
      .then(() => R.next())
      .then(() => R.back())
      .then(() => R.next())
      .then(() => R.next())          // past the last: the tour ends
      .then(() => R.end())           // a second End does nothing more
      .then(() => {
        eq(drawn, ['a:1/4:first', 'c:2/3', 'd:3/3:last', 'c:2/3', 'd:3/3:last']);   // b was skipped: it is not counted (BH3-018)
        eq(prepared, ['c', 'c']);
        eq(said[0], 'A. one');
        eq(said.length, 5);
        eq(finished, 1);
        ok(hushed >= 6, 'the voice is stopped before each stop and at the end');
        ok(!R.on && R.at === -1);
        return true;
      });
  });

  T('Tour (plan 59): "Ask about this" is a stop only while the local AI is on, and is counted only then', () => {
    const stops = [{ id: 'a', title: 'A', text: 'x' }, { id: 'ask', ai: true, title: 'Ask', text: 'y', targets: ['#q'] }, { id: 'c', title: 'C', text: 'z' }];
    const go = aiOn => { const drawn = []; const R = P.run(stops, { layout: () => 'pages', ai: () => aiOn, prepare: () => {}, here: () => true, draw: (s, i, info) => drawn.push(s.id + ':' + info.number + '/' + info.count), speak: () => {}, hush: () => {}, finish: () => {} });
      return R.start().then(() => R.next()).then(() => R.next()).then(() => drawn); };
    return go(false).then(off => { eq(off, ['a:1/2', 'c:2/2']); return go(true); }).then(on => { eq(on, ['a:1/3', 'ask:2/3', 'c:3/3']); return true; });
  });

  T('Tour (plan 59): a hook that fails or a page that never shows its part does not stop the tour; End from the keys works', () => {
    const drawn = []; let finished = 0;
    const stops = [{ id: 'a', title: 'A', text: 'x' }, { id: 'b', title: 'B', text: 'y', targets: ['#b'], page: 'p' }, { id: 'c', title: 'C', text: 'z' }];
    const R = P.run(stops, {
      layout: () => 'desktop', prepare: () => { throw new Error('page broke'); }, here: () => { throw new Error('no page'); },
      draw: s => { drawn.push(s.id); }, speak: () => { throw new Error('no voice'); }, hush: () => {}, finish: () => { finished++; }
    });
    eq(P.keyAction('ArrowRight'), 'next'); eq(P.keyAction('ArrowLeft'), 'back'); eq(P.keyAction('Escape'), 'end'); eq(P.keyAction('a'), null); eq(P.keyAction('ArrowDown'), null);
    return R.start().then(() => R.key('ArrowRight')).then(() => R.key('Escape')).then(() => {
      eq(drawn, ['a', 'c']);
      eq(finished, 1);
      eq(R.key('q'), null);
      return true;
    });
  });

  T('Tour (plan 59): the mark and box go right of the target when there is room, then left, then below; a whole-page target gets them inside its corner; all stay on screen', () => {
    const view = { w: 1600, h: 900 }, mark = { w: 44, h: 44 }, box = { w: 340, h: 160 };
    const inView = p => p.mark.x >= 8 && p.mark.y >= 8 && p.box.x >= 8 && p.box.y >= 8 && p.mark.x + 44 <= view.w - 8 && p.box.x + 340 <= view.w - 8 && p.box.y + 160 <= view.h - 8;
    const r1 = P.place({ left: 20, top: 10, width: 100, height: 30 }, view, mark, box);
    eq(r1.side, 'right'); ok(r1.mark.x === 134 && r1.box.x === 192 && inView(r1));
    const r2 = P.place({ left: 1400, top: 10, width: 180, height: 30 }, view, mark, box);
    eq(r2.side, 'left'); ok(r2.box.x + 340 <= r2.mark.x && inView(r2));
    const r3 = P.place({ left: 100, top: 100, width: 1400, height: 200 }, view, mark, box);
    eq(r3.side, 'below'); ok(r3.mark.y === 314 && inView(r3));
    const r4 = P.place({ left: 0, top: 0, width: 1600, height: 900 }, view, mark, box);
    eq(r4.side, 'inside'); ok(inView(r4));
    const r5 = P.place({ left: 0, top: 850, width: 1600, height: 50 }, view, mark, box);
    eq(r5.side, 'above'); ok(inView(r5));
    return true;
  });

  T('Tour (plan 59): only a voice the computer has itself may speak (online voices send the words away), English and the page\'s language first; none gives no voice', () => {
    const v = (name, lang, local, def) => ({ name, lang, localService: local, default: !!def });
    const online = v('Online Natural', 'en-US', false, true);
    eq(P.pickVoice([online], 'en-US'), null);
    eq(P.pickVoice([], 'en-US'), null);
    eq(P.pickVoice(null, 'en-US'), null);
    eq(P.pickVoice([online, v('German', 'de-DE', true, true), v('English GB', 'en-GB', true)], 'en-US').name, 'English GB');
    eq(P.pickVoice([v('English GB', 'en-GB', true), v('English US', 'en-US', true)], 'en-US').name, 'English US');
    eq(P.pickVoice([v('German', 'de-DE', true)], 'en-US').name, 'German');
    return true;
  });

  T('Tour (plan 59): the voice is on until muted, and the mute and the offer\'s answer are kept; a store that refuses keeps nothing and breaks nothing', () => {
    const s = memStore();
    ok(!P.isMuted(s) && !P.offerAnswered(s));
    P.setMuted(s, true); ok(P.isMuted(s)); eq(s.m['pantheon.tour.muted'], '1');
    P.setMuted(s, false); ok(!P.isMuted(s));
    P.answerOffer(s, 'declined'); ok(P.offerAnswered(s)); eq(s.m['pantheon.tour.offer'], 'declined');
    const bad = { getItem: () => { throw new Error('no storage'); }, setItem: () => { throw new Error('no storage'); } };
    ok(!P.isMuted(bad) && !P.offerAnswered(bad) && P.setMuted(bad, true) === false);
    ok(!P.isMuted(null));
    return true;
  });

  T('Tour (plan 59, page): on a stand-in page the guide lights the part, speaks its words, mutes (kept) and unmutes, skips a missing part, and Esc ends it and takes everything away', inTurn(() => {
    if (typeof tourStart !== 'function') throw new Error('app/js/tour.js not loaded');
    const keep = localStorage.getItem('pantheon.tour.muted');
    localStorage.removeItem('pantheon.tour.muted');
    const spoken = [], hushes = [];
    function Utter(text) { this.text = text; }
    const hadUtter = window.SpeechSynthesisUtterance;
    window.SpeechSynthesisUtterance = Utter;
    const speech = { getVoices: () => [{ name: 'Stand-in', lang: 'en-US', localService: true }], speak: u => spoken.push(u.text), cancel: () => hushes.push(1) };
    const spot = el('div', { id: 'tourTestSpot', style: 'position:fixed;left:40px;top:40px;width:120px;height:30px' }, 'a part');
    document.body.append(spot);
    const stops = [
      { id: 'one', title: 'One', text: 'The first part.', targets: ['#tourTestSpot'] },
      { id: 'gone', title: 'Gone', text: 'Not here.', targets: ['#tourTestNowhere'] },
      { id: 'two', title: 'Two', text: 'The last part.' }
    ];
    const done = () => { spot.remove(); window.SpeechSynthesisUtterance = hadUtter; if (keep === null) localStorage.removeItem('pantheon.tour.muted'); else localStorage.setItem('pantheon.tour.muted', keep); tourUi.speech = undefined; };
    return tourStart({ stops, speech }).then(run => {
      ok(document.documentElement.dataset.tour === 'on');
      eq(document.getElementById('tourTitle').textContent, 'One');
      eq(spoken, ['One. The first part.']);
      const shade = document.getElementById('tourShade');
      eq([shade.style.left, shade.style.top, shade.style.width, shade.style.height], ['34px', '34px', '132px', '42px']);
      ok(/translate\(180px, 34px\)/.test(document.getElementById('tourMark').style.transform), 'the mark sits right of the part');
      ok(document.getElementById('tourBack').hidden, 'no Back on the first stop');
      const mute = document.getElementById('tourMute');
      mute.click();
      ok(PantheonTour.isMuted(localStorage) && mute.getAttribute('aria-pressed') === 'true' && hushes.length > 0, 'muted, kept, and the voice stopped');
      return run.next().then(() => {
        eq(document.getElementById('tourTitle').textContent, 'Two');
        eq(document.getElementById('tourNext').textContent, 'Finish');
        eq(spoken.length, 1);    // muted: nothing more said
        mute.click();            // the voice again: the stop shown is read out
        eq(spoken[1], 'Two. The last part.');
        document.getElementById('tourNext').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return run.busy;
      }).then(() => {
        ok(!document.getElementById('tourRoot') && !document.documentElement.dataset.tour && !run.on, 'everything taken away');
        done();
        return true;
      });
    }).catch(e => { done(); throw e; });
  }));

  // ---- Bug hunt 3 (2026-12-18) ----
  // A stand-in page for the page part: globals put in place for one test and put back after; a stand-in voice that
  // only records (nothing is spoken); the kept choices put back; a tour left running is ended.
  const TOUR_KEYS = ['pantheon.tour.muted', 'pantheon.tour.offer', 'pantheon.tour.offerShown'];
  const ticks = n => (n > 0 ? Promise.resolve().then(() => ticks(n - 1)) : Promise.resolve());
  function standIn(globals) {
    const kept = {}, had = {};
    for (const k of TOUR_KEYS) { kept[k] = localStorage.getItem(k); localStorage.removeItem(k); }
    for (const k of Object.keys(globals || {})) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = globals[k]; }
    const hadUtter = window.SpeechSynthesisUtterance;
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    const made = [];
    return {
      add(node) { document.body.append(node); made.push(node); return node; },
      voice(ready) {
        const v = { spoken: [], heard: [], ready: !!ready, getVoices: () => (v.ready ? [{ name: 'Stand-in', lang: 'en-US', localService: true }] : []),
          speak: u => v.spoken.push(u.text), cancel: () => {}, addEventListener: (t, f) => v.heard.push(f) };
        return v;
      },
      async done() {
        if (tourUi.run && tourUi.run.on) await tourUi.run.endNow();
        if (document.documentElement.dataset.tour) delete document.documentElement.dataset.tour;
        tourOfferClose();
        for (const n of made) n.remove();
        const entry = document.getElementById('tourEntry'); if (entry) entry.remove();
        for (const k of Object.keys(had)) { if (had[k]) window[k] = had[k].v; else delete window[k]; }
        for (const k of TOUR_KEYS) { if (kept[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, kept[k]); }
        window.SpeechSynthesisUtterance = hadUtter;
        tourUi.speech = undefined; tourUi.run = null;
      }
    };
  }
  const key = (target, k, extra) => { const e = new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {})); target.dispatchEvent(e); return e; };
  const title = () => (document.getElementById('tourTitle') || {}).textContent;
  const three = [{ id: 'one', title: 'One', text: 'First.' }, { id: 'two', title: 'Two', text: 'Second.' }, { id: 'three', title: 'Three', text: 'Third.' }];

  T('Tour (BH3-003, 053, 055): a page control keeps its own arrow keys and Esc; the tour takes them in its box or on the page body; a held arrow moves one stop', inTurn(async () => {
    const S = standIn();
    try {
      const ctl = S.add(el('button', { type: 'button', id: 'tourTestCtl' }, 'a page control'));
      const run = await tourStart({ stops: three, speech: S.voice(true) });
      let e = key(ctl, 'ArrowRight'); await run.busy;
      ok(title() === 'One' && !e.defaultPrevented, 'the right arrow on a page control is left to it');
      e = key(ctl, 'Escape'); await run.busy;
      ok(run.on && !e.defaultPrevented, 'Esc on a page control (an open panel) is left to it');
      e = key(document.getElementById('tourNext'), 'ArrowRight', { repeat: true }); await run.busy;
      ok(title() === 'One' && e.defaultPrevented, 'a held arrow does not race through the stops');
      key(document.getElementById('tourNext'), 'ArrowRight'); await run.busy;
      eq(title(), 'Two');
      key(document.body, 'ArrowRight'); await run.busy;
      eq(title(), 'Three');
      key(document.body, 'Escape'); await run.busy;
      ok(!run.on, 'Esc on the page body ends the tour');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-014, 022): the box is drawn and works before the voices arrive, the words are said once they do, and a second start (or the offer) while one is starting adds nothing', inTurn(async () => {
    const S = standIn();
    try {
      const v = S.voice(false);
      const p1 = tourStart({ stops: three, speech: v });
      const p2 = tourStart({ stops: three, speech: v });
      tourOffer();
      ok(!document.getElementById('tourOffer'), 'no offer over a tour that is starting');
      await ticks(40);
      eq(title(), 'One');
      ok(tourUi.run && tourUi.run.on, 'Next, End and the keys work at once');
      eq(v.spoken, []);
      v.ready = true; v.heard.slice().forEach(f => f());
      await Promise.all([p1, p2]); await ticks(10);
      eq(v.spoken, ['One. First.']);
      key(document.body, 'ArrowRight'); await tourUi.run.busy;
      eq(title(), 'Two');   // one key listener: one stop on
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-015, 054): End takes Home out of Arrange mode if the tour left it there, and the keyboard goes to the Start button when what had it is hidden', inTurn(async () => {
    const shows = [];
    const S = standIn({ current: 'home', todayArrange: { on: false }, show: id => { shows.push(id); window.current = id; } });
    try {
      const menuButton = S.add(el('button', { type: 'button', id: 'menuButton' }, 'All pages'));
      const menu = S.add(el('div', { id: 'tourTestMenu' }));
      const entry = el('button', { type: 'button' }, 'Take the tour'); menu.append(entry); entry.focus();
      const run = await tourStart({ stops: three, speech: S.voice(true) });
      menu.hidden = true;            // the Start menu closes as the tour starts
      todayArrange.on = true;        // "Press Arrange", as the stop says
      await run.end();
      ok(todayArrange.on === false && shows.indexOf('home') >= 0, 'Home is back out of Arrange mode, drawn again');
      ok(document.activeElement === menuButton, 'the keyboard is on the Start button, not lost on the page');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-019): on the desktop, End minimises again the windows the tour brought up, closes those it opened, and puts the stacking order back', inTurn(async () => {
    // desktop.js is on this page: its own desk object is set to a stand-in desktop for the test, and put back after.
    const D = desk, keep = { on: D.on, wins: D.wins, d: D.d };
    Object.assign(D, { on: true, wins: { a: {}, b: {} }, d: { stack: ['a', 'b'], windows: { a: { min: true }, b: { min: false } } } });
    const front = () => { const s = D.d.stack.filter(id => !D.d.windows[id].min); return s[s.length - 1] || null; };
    const raise = (id, quiet) => { D.d.stack = D.d.stack.filter(x => x !== id).concat(id); if (!quiet) window.current = id; };
    const S = standIn({ current: 'b', deskActive: () => true, deskFront: front, deskRaise: raise,
      deskMinimise: id => { D.d.windows[id].min = true; window.current = front(); },
      deskClose: id => { delete D.wins[id]; delete D.d.windows[id]; D.d.stack = D.d.stack.filter(x => x !== id); },
      show: id => { if (!D.wins[id]) { D.wins[id] = {}; D.d.windows[id] = { min: false }; } D.d.windows[id].min = false; raise(id); } });
    try {
      const stops = [{ id: 'p', title: 'P', text: 'x', page: 'a' }, { id: 'q', title: 'Q', text: 'y', page: 'c' }];
      const run = await tourStart({ stops, speech: S.voice(true) });
      ok(!D.d.windows.a.min && front() === 'a', 'the tour brought the minimised window up');
      await run.next(); ok(D.wins.c && front() === 'c');
      await run.end();
      ok(!D.wins.c, 'the window the tour opened is closed');
      ok(D.d.windows.a.min === true, 'the window that was minimised is minimised again');
      eq(D.d.stack, ['a', 'b']); eq(front(), 'b'); eq(window.current, 'b');
      return true;
    } finally { await S.done(); Object.assign(D, keep); }
  }));

  T('Tour (BH3-018): a part scrolled out of its box is scrolled into view and shown, not skipped; a stop skipped for a missing part is not counted', inTurn(async () => {
    const S = standIn();
    try {
      const pane = S.add(el('div', { id: 'tourTestPane' }));
      Object.assign(pane.style, { position: 'fixed', left: '10px', top: '10px', width: '200px', height: '100px', overflow: 'auto' });
      const room = el('div'); Object.assign(room.style, { position: 'relative', height: '1200px' }); pane.append(room);
      const deep = el('button', { type: 'button', id: 'tourTestDeep' }, 'far down'); Object.assign(deep.style, { position: 'absolute', top: '900px' });
      room.append(deep);
      const stops = [{ id: 'a', title: 'A', text: 'x' }, { id: 'gone', title: 'Gone', text: 'y', targets: ['#tourTestNowhere'] }, { id: 'deep', title: 'Deep', text: 'z', targets: ['#tourTestDeep'] }];
      const run = await tourStart({ stops, speech: S.voice(true) });
      eq(document.querySelector('.tour-count').textContent, ' 1 of 3');
      await run.next();
      eq(title(), 'Deep');
      eq(document.querySelector('.tour-count').textContent, ' 2 of 2');
      ok(pane.scrollTop > 0, 'its box was scrolled to it');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-016): the Start menu\'s entry comes back when the menu empties its search box (no typing event)', inTurn(async () => {
    const S = standIn();
    try {
      S.add(el('div', { id: 'sideNav' }));
      const box = S.add(el('input', { id: 'goTo', type: 'text' }));
      tourEntryMount();
      box.value = 'mesa'; box.dispatchEvent(new Event('input'));
      ok(document.getElementById('tourEntry').hidden, 'hidden while searching');
      box.value = '';       // what opening the menu does (main.js toggleMenu)
      ok(typeof tourEntrySync === 'function', 'the menu has a call to put the entry back');
      tourEntrySync();
      ok(!document.getElementById('tourEntry').hidden, 'shown again');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-017, 052): the offer has its own mute, says so in plain words, steps aside for the assistant (beside its mark, hidden under its panel), and stops coming after three showings', inTurn(async () => {
    const S = standIn();
    try {
      const s = memStore();
      ok(typeof P.offerShown === 'function', 'the showings are counted');
      ok(!P.offerAnswered(s)); P.offerShown(s); P.offerShown(s); ok(!P.offerAnswered(s)); P.offerShown(s);
      ok(P.offerAnswered(s), 'three showings count as offered');
      tourOffer();
      const offer = document.getElementById('tourOffer');
      ok(offer, 'offered'); eq(localStorage.getItem('pantheon.tour.offerShown'), '1');
      ok(!/button in the corner/.test(offer.textContent), 'no word of a button that is not there');
      const mute = document.getElementById('tourOfferMute');
      ok(mute, 'a mute button in the offer'); mute.click();
      ok(P.isMuted(localStorage) && mute.getAttribute('aria-pressed') === 'true', 'muted before the tour speaks');
      const ceph = S.add(el('div', { id: 'cephalonRoot', class: 'ceph-root ceph-right' }, el('button', { class: 'ceph-mark', type: 'button' }, 'M')));
      ok(getComputedStyle(offer).right !== '16px', 'beside the assistant\'s mark, not on it (right is ' + getComputedStyle(offer).right + ')');
      ceph.replaceChildren(el('section', { class: 'ceph-panel' }, 'panel'));
      eq(getComputedStyle(offer).display, 'none');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-020): during the tour only the assistant\'s mark steps aside; its panel ("Ask about this") is shown above the tour', inTurn(async () => {
    const S = standIn();
    try {
      const ceph = S.add(el('div', { id: 'cephalonRoot', class: 'ceph-root ceph-right' }, el('button', { class: 'ceph-mark', type: 'button' }, 'M')));
      document.documentElement.dataset.tour = 'on';
      eq(getComputedStyle(ceph.firstChild).display, 'none');
      ceph.replaceChildren(el('section', { class: 'ceph-panel' }, 'panel'));
      ok(getComputedStyle(ceph).display !== 'none' && getComputedStyle(ceph.firstChild).display !== 'none', 'the panel is shown');
      ok(Number(getComputedStyle(ceph).zIndex) > 9000, 'above the tour\'s shade');
      return true;
    } finally { await S.done(); }
  }));

  T('Tour (BH3-021): the English script is read by an English voice on a computer in another language; the exact English locale first', () => {
    const v = (name, lang, def) => ({ name, lang, localService: true, default: !!def });
    eq(P.pickVoice([v('Hedda', 'de-DE', true), v('Zira', 'en-US')], 'de-DE').name, 'Zira');
    eq(P.pickVoice([v('Zira', 'en-US', true), v('Hazel', 'en-GB')], 'en-GB').name, 'Hazel');
    eq(P.pickVoice([v('Hedda', 'de-DE', true)], 'de-DE').name, 'Hedda');
    return true;
  });

  // ---- 2026-12-18, the owner: "The AI guide will highlight fields in a window that extend below what is viewable in
  // that window. This needs to be fixed." ----
  const win = { left: 100, top: 134, right: 600, bottom: 434 }, screen = { left: 2, top: 2, right: 1598, bottom: 898 };
  T('Tour (2026-12-18): a part all seen in its window is not scrolled; one below or above its window\'s bottom or top is scrolled the least that shows it; one bigger than its window has its top brought in', () => {
    eq(P.scrollFor({ left: 120, top: 150, right: 300, bottom: 200 }, [win, screen]), 'none');
    eq(P.scrollFor({ left: 120, top: 600, right: 300, bottom: 650 }, [win, screen]), 'nearest');   // all below the window, on the screen
    eq(P.scrollFor({ left: 120, top: 400, right: 300, bottom: 450 }, [win, screen]), 'nearest');   // partly below
    eq(P.scrollFor({ left: 120, top: 80, right: 300, bottom: 140 }, [win, screen]), 'nearest');    // partly above
    eq(P.scrollFor({ left: 120, top: 150, right: 300, bottom: 900 }, [win, screen]), 'start');     // taller than the window
    // A list scrolling inside the window: what it hides counts too.
    const list = { left: 120, top: 200, right: 400, bottom: 300 };
    eq(P.scrollFor({ left: 130, top: 320, right: 300, bottom: 340 }, [list, win, screen]), 'nearest');
    eq(P.scrollFor({ left: 130, top: 220, right: 300, bottom: 240 }, [list, win, screen]), 'none');
    eq(JSON.stringify(P.within([list, win, screen])), JSON.stringify({ left: 120, top: 200, right: 400, bottom: 300 }));
    return true;
  });

  T('Tour (2026-12-18): the light covers only what of a part is seen, inside its window; the side where the rest is hidden is named; none seen gives no light', () => {
    eq(P.spot({ left: 120, top: 150, right: 300, bottom: 200 }, [win, screen], 6), { left: 114, top: 144, width: 192, height: 62, hidden: '' });
    // Its bottom below the window's: cut at the window's bottom, the rest below.
    eq(P.spot({ left: 120, top: 400, right: 300, bottom: 700 }, [win, screen], 6), { left: 114, top: 394, width: 192, height: 40, hidden: 'below' });
    // At the window's side: the room is cut at its edge, not over the next window.
    eq(P.spot({ left: 101, top: 150, right: 599, bottom: 200 }, [win, screen], 6), { left: 100, top: 144, width: 500, height: 62, hidden: '' });
    eq(P.spot({ left: 120, top: 60, right: 300, bottom: 200 }, [win, screen], 6).hidden, 'above');
    eq(P.spot({ left: 120, top: 150, right: 900, bottom: 200 }, [win, screen], 6).hidden, 'right');
    eq(P.spot({ left: 120, top: 500, right: 300, bottom: 600 }, [win, screen], 6), null);
    const s = P.seen({ left: 120, top: 400, right: 300, bottom: 700 }, [win, screen]);
    ok(!s.whole && !s.none && s.cut.bottom === 266 && s.rect.bottom === 434);
    // Less than a pixel over its window's edge (a box ends at a fraction, the window's page at a whole pixel): all seen.
    eq(P.scrollFor({ left: 120, top: 403.3, right: 300, bottom: 434.4 }, [win, screen]), 'none');
    eq(P.spot({ left: 120, top: 403.3, right: 300, bottom: 434.4 }, [win, screen], 6).hidden, '');
    // Nothing clips it but the screen: as before.
    eq(P.spot({ left: 40, top: 40, right: 160, bottom: 70 }, [screen], 6), { left: 34, top: 34, width: 132, height: 42, hidden: '' });
    return true;
  });

  T('Tour (2026-12-18, page): a part below the bottom of its scrolling window is scrolled into view before it is lit, and lit only inside the window; one bigger than its window is lit to the window\'s edge with the hidden side marked, and follows a scroll', inTurn(async () => {
    const S = standIn();
    try {
      const box = S.add(el('div', { id: 'tourTestWin' }));
      Object.assign(box.style, { position: 'fixed', left: '100px', top: '100px', width: '400px', height: '200px', overflow: 'auto', border: '0', padding: '0', margin: '0' });
      const pad = el('div', {}); Object.assign(pad.style, { height: '500px' });
      const low = el('div', { id: 'tourTestLow' }, 'a part low in its window'); Object.assign(low.style, { height: '40px', width: '200px' });
      const tall = el('div', { id: 'tourTestTall' }, 'a part taller than its window'); Object.assign(tall.style, { height: '600px', width: '200px' });
      const after = el('div', {}); Object.assign(after.style, { height: '300px' });
      box.append(pad, low, tall, after);
      const stops = [{ id: 'low', title: 'Low', text: 'Low.', targets: ['#tourTestLow'] }, { id: 'tall', title: 'Tall', text: 'Tall.', targets: ['#tourTestTall'] }];
      ok(box.scrollTop === 0 && low.getBoundingClientRect().top >= 300, 'the part starts below the window\'s bottom');
      const run = await tourStart({ stops, speech: S.voice(true) });
      const shade = document.getElementById('tourShade'), num = v => parseFloat(v);
      const r = low.getBoundingClientRect(), b = box.getBoundingClientRect();
      ok(box.scrollTop > 0 && r.top >= b.top && r.bottom <= b.top + box.clientHeight, 'scrolled so all of it is in the window');
      ok(num(shade.style.top) >= b.top && num(shade.style.top) + num(shade.style.height) <= b.top + box.clientHeight + 0.5, 'the light is inside the window: ' + shade.style.top + ' ' + shade.style.height);
      eq(shade.dataset.hidden, '');
      await run.next();
      eq(title(), 'Tall');
      const t = tall.getBoundingClientRect();
      ok(Math.abs(t.top - b.top) < 1, 'its top brought to the window\'s top');
      eq([shade.style.top, shade.style.height, shade.dataset.hidden], [b.top + 'px', box.clientHeight + 'px', 'below']);
      // Scrolled by the player: the light follows (as the scroll listener's next frame does).
      box.scrollTop -= 100; tourPlace();
      ok(num(shade.style.top) > b.top + 50 && shade.dataset.hidden === 'below', 'moved down with the part: ' + shade.style.top);
      box.scrollTop = 0; tourPlace();
      ok(shade.classList.contains('tour-shade-all'), 'scrolled all out of the window: no light where it cannot be seen');
      return true;
    } finally { await S.done(); }
  }));
})(window.PantheonTest);
