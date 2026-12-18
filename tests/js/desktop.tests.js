// Tests for the desktop's window manager (app/js/engine/desktop.js, plan 54): the saved layout cleaned on read, where
// a new window goes, snapping, stacking and cycling.
'use strict';

(function (T) {
  const D = window.PantheonDesktop;
  const area = { w: 1600, h: 900 };
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const ok = v => { if (!v) throw new Error('not so'); };

  T('Desktop (plan 54): a saved layout is cleaned on read: unknown pages, odd numbers and repeats are dropped; nothing saved gives the first pinned pages', () => {
    const d = D.clean(JSON.stringify({ windows: { kairos: { x: 10, y: -50, w: 10, h: 99999, min: true }, nope: { x: 1 }, 'Bad id': { x: 1 } }, stack: ['kairos', 'kairos', 'nope'], pinned: ['home', 'home', 'nope'], wallpaper: 'odd', clock24: true }), ['home', 'kairos']);
    eq(Object.keys(d.windows), ['kairos']);
    eq(d.windows.kairos, { x: 10, y: 0, w: D.MIN_W, h: 8000, min: true, max: false });
    eq(d.stack, ['kairos']);
    eq(d.pinned, ['home']);
    eq(d.wallpaper, 'theme');
    ok(d.clock24 && d.toDo && !d.taskbarTop && !d.opened);
    const fresh = D.clean('', ['home', 'kairos', 'settings', 'other']);
    eq(fresh.pinned, ['home', 'kairos', 'settings']);
    eq(D.clean('{not json', null).windows, {});
    const again = D.clean(D.save(d), ['home', 'kairos']);
    eq(again.windows, d.windows);
    ok(again.opened);
    return true;
  });

  T('Desktop (plan 54): a new window opens at two thirds of the desktop, cascaded from those open, and stays on it', () => {
    const a = D.place([], area);
    eq([a.w, a.h], [1056, 675]);
    const b = D.place([a], area);
    eq([b.x - a.x, b.y - a.y], [28, 28]);
    const c = D.clamp({ x: 5000, y: 5000, w: 100, h: 100 }, area);
    ok(c.x <= area.w - 120 && c.y <= area.h - 32 && c.w === D.MIN_W && c.h === D.MIN_H);
    ok(D.clamp({ x: -900, y: 0, w: 3000, h: 400 }, area).w === area.w);
    return true;
  });

  T('Desktop (plan 54): let go at the top edge a window fills the desktop, at a side it takes that half, elsewhere it stays', () => {
    eq(D.snap({ x: 700, y: 2 }, area), { x: 0, y: 0, w: 1600, h: 900, max: true });
    eq(D.snap({ x: 1, y: 400 }, area), { x: 0, y: 0, w: 800, h: 900 });
    eq(D.snap({ x: 1599, y: 400 }, area), { x: 800, y: 0, w: 800, h: 900 });
    eq(D.snap({ x: 700, y: 400 }, area), null);
    return true;
  });

  T('Desktop (plan 54): the window brought forward goes to the front; Ctrl+` brings the one at the back, skipping minimised ones', () => {
    eq(D.toFront(['a', 'b', 'c'], 'a'), ['b', 'c', 'a']);
    const w = { a: {}, b: { min: true }, c: {} };
    eq(D.cycle(['a', 'b', 'c'], w), 'a');
    eq(D.cycle(['a', 'b', 'c'], w, true), 'a');
    eq(D.cycle(['c'], w), 'c');
    eq(D.cycle([], w), null);
    return true;
  });

  T('Desktop (plan 54): the clock in 12 or 24 hours, the resets, and a month for the calendar', () => {
    const t = new Date(2026, 11, 17, 21, 5).getTime();
    eq(D.clockText(t, true), '21:05');
    eq(D.clockText(t, false), '9:05 PM');
    const r = D.resets(Date.UTC(2026, 11, 17, 12));
    eq(new Date(r.day).toISOString(), '2026-12-18T00:00:00.000Z');
    eq(new Date(r.week).toISOString(), '2026-12-21T00:00:00.000Z');
    const m = D.month(2026, 11, t);
    eq(m[0].slice(0, 3), [null, null, { d: 1, today: false }]);
    ok(m.some(w => w.some(c => c && c.today && c.d === 17)));
    return true;
  });
})(window.PantheonTest);
