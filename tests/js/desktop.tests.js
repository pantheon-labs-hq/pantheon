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

  // ---- 2026-12-18, the owner: "windows need to be resizable by dragging edges and corners. also the bottom of a
  // window needs to be recoverable if the vertical dimension of the window exceeds the vertical dimension of Pantheon" ----
  T('Desktop (2026-12-18): a window is never taller or wider than the desktop; moved, its title bar never goes above the top or all off a side', () => {
    const small = { w: 1000, h: 600 };
    eq(D.clamp({ x: 100, y: -300, w: 800, h: 2000 }, small), { x: 100, y: 0, w: 800, h: 600 });
    eq(D.clamp({ x: -2000, y: 100, w: 800, h: 400 }, small).x, 0);
    eq(D.clamp({ x: 5000, y: 5000, w: 800, h: 400 }, small), { x: 880, y: 568, w: 800, h: 400 });
    eq(D.clamp({ x: 0, y: 0, w: 3000, h: 3000 }, small), { x: 0, y: 0, w: 1000, h: 600 });
    // A page's own smallest size, never more than the desktop.
    eq(D.minFor('hephaestus'), { w: 520, h: 320 });
    eq(D.minFor('kairos'), { w: D.MIN_W, h: D.MIN_H });
    eq(D.minFor('hephaestus', { w: 400, h: 300 }), { w: 400, h: 300 });
    eq(D.clamp({ x: 0, y: 0, w: 100, h: 100 }, area, D.minFor('hephaestus')), { x: 0, y: 0, w: 520, h: 320 });
    return true;
  });

  T('Desktop (2026-12-18): saved too tall or below the desktop, a window comes back with its bottom on it; one left mostly off a side comes back whole; "Fit to screen" puts all of it on', () => {
    const small = { w: 1000, h: 600 };
    // Saved on a taller screen: 900 tall at y 120 on a 600 desktop.
    eq(D.settle({ x: 50, y: 120, w: 700, h: 900 }, small), { x: 50, y: 0, w: 700, h: 600 });
    // Its bottom below the desktop: moved up, not shrunk.
    eq(D.settle({ x: 50, y: 400, w: 700, h: 400 }, small), { x: 50, y: 200, w: 700, h: 400 });
    // Already on: unchanged.
    eq(D.settle({ x: 50, y: 40, w: 700, h: 400 }, small), { x: 50, y: 40, w: 700, h: 400 });
    // Mostly off the right side (a wider screen last time): whole again. A little off: kept.
    eq(D.settle({ x: 900, y: 40, w: 700, h: 400 }, small), { x: 300, y: 40, w: 700, h: 400 });
    eq(D.settle({ x: 500, y: 40, w: 700, h: 400 }, small), { x: 500, y: 40, w: 700, h: 400 });
    eq(D.fit({ x: 500, y: 300, w: 700, h: 400 }, small), { x: 300, y: 200, w: 700, h: 400 });
    ok(D.fits({ x: 300, y: 200, w: 700, h: 400 }, small) && !D.fits({ x: 500, y: 300, w: 700, h: 400 }, small) && !D.fits({ x: 0, y: 0, w: 700, h: 700 }, small));
    // A saved layout read back and settled: on the desktop.
    const d = D.clean(JSON.stringify({ windows: { kairos: { x: 300, y: 500, w: 900, h: 1400 } }, stack: ['kairos'] }), ['kairos']);
    const s = D.settle(d.windows.kairos, small);
    ok(s.y >= 0 && s.y + s.h <= small.h && s.h === 600, JSON.stringify(s));
    return true;
  });

  T('Desktop (2026-12-18): the sizing zones: a 6 px band on each edge (4 px outside, 2 px on the frame) and a 10 px square at each corner, each with its cursor; the title bar\'s middle, the page and its scrollbar are not in them', () => {
    const w = 500, h = 300, z = D.ZONE;
    eq([z.out + z.in, z.corner], [6, 10]);
    eq(D.edgeAt(250, -3, w, h), 'n'); eq(D.edgeAt(250, 1, w, h), 'n');
    eq(D.edgeAt(250, 2, w, h), '');          // the title bar, 2 px in
    eq(D.edgeAt(250, 17, w, h), '');         // the title bar's middle: moving, not sizing
    eq(D.edgeAt(250, 299, w, h), 's'); eq(D.edgeAt(250, 303, w, h), 's'); eq(D.edgeAt(250, 304, w, h), '');
    eq(D.edgeAt(-4, 150, w, h), 'w'); eq(D.edgeAt(503, 150, w, h), 'e');
    eq(D.edgeAt(495, 150, w, h), '');        // 5 px in from the right: the page's scrollbar
    eq(D.edgeAt(-2, -2, w, h), 'nw'); eq(D.edgeAt(5, 5, w, h), 'nw'); eq(D.edgeAt(6, 6, w, h), '');
    eq(D.edgeAt(502, -2, w, h), 'ne'); eq(D.edgeAt(-2, 302, w, h), 'sw'); eq(D.edgeAt(498, 298, w, h), 'se');
    eq(D.edgeAt(-5, 150, w, h), '');
    // The boxes the page draws are the same zones: the middle of each is its own edge.
    const hs = D.handles();
    eq(hs.map(x => x.edge).sort(), ['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
    for (const b of hs) {
      const bw = b.width != null ? b.width : w - b.left - b.right, bh = b.height != null ? b.height : h - b.top - b.bottom;
      const bx = b.left != null ? b.left : w - b.right - bw, by = b.top != null ? b.top : h - b.bottom - bh;
      eq([b.edge, D.edgeAt(bx + bw / 2, by + bh / 2, w, h)], [b.edge, b.edge]);
      eq([b.edge, D.edgeAt(bx, by, w, h), D.edgeAt(bx + bw - 1, by + bh - 1, w, h)], [b.edge, b.edge, b.edge]);
      ok(b.cursor === D.CURSORS[b.edge] && /-resize$/.test(b.cursor));
    }
    eq([D.CURSORS.n, D.CURSORS.e, D.CURSORS.ne, D.CURSORS.se], ['ns-resize', 'ew-resize', 'nesw-resize', 'nwse-resize']);
    return true;
  });

  T('Desktop (2026-12-18): sized from an edge or corner the far side stays put, never smaller than the window\'s minimum, never past the desktop\'s sides', () => {
    const s = { x: 200, y: 100, w: 600, h: 400 };
    eq(D.resize(s, 'se', 50, 30, area), { x: 200, y: 100, w: 650, h: 430 });
    eq(D.resize(s, 'nw', -50, -30, area), { x: 150, y: 70, w: 650, h: 430 });
    eq(D.resize(s, 'e', 0, 999, area), { x: 200, y: 100, w: 600, h: 400 });   // an edge sizes one way only
    eq(D.resize(s, 'n', 999, -40, area), { x: 200, y: 60, w: 600, h: 440 });
    // Too small: the minimum, the far side still put.
    eq(D.resize(s, 'w', 500, 0, area), { x: 800 - D.MIN_W, y: 100, w: D.MIN_W, h: 400 });
    eq(D.resize(s, 'n', 0, 500, area, { w: 400, h: 300 }), { x: 200, y: 200, w: 600, h: 300 });
    // Past the desktop: stopped at its sides.
    eq(D.resize(s, 'nw', -900, -900, area), { x: 0, y: 0, w: 800, h: 500 });
    eq(D.resize(s, 'se', 5000, 5000, area), { x: 200, y: 100, w: 1400, h: 800 });
    // One already past the right side when the drag began keeps where it was, not snapped in.
    eq(D.resize({ x: 1200, y: 100, w: 600, h: 400 }, 'e', 10, 0, area).w, 600);
    eq(D.resize({ x: 1200, y: 100, w: 600, h: 400 }, 'e', -10, 0, area).w, 590);
    return true;
  });
})(window.PantheonTest);
