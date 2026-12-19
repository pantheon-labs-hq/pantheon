// The width a re-created game screen is scaled to (the 1920 x 1080 stage, game-helminth.js ghFit; the Pom-2's 1440 x
// 1080 window, calendar.js calendarFit). Each box's height follows its width, so a taller box can give the page a
// scrollbar, which narrows the box, which shortens it, which takes the scrollbar away, and so on: the screen flickered
// between two sizes while the window was resized (asked: "When looking at a page under Muninn, it glitches very
// quickly while resizing between two dimensions"). CSS keeps the scrollbar's room where a stage is shown
// (scrollbar-gutter, pantheon.css); this is the guard for any other scrolling box: a width that goes back to the one
// before the last within a moment is a bounce, and the box keeps the narrower of the two, which fits either way.
(function (global) {
  'use strict';

  const SETTLE_MS = 300;   // a bounce comes back within a frame or two; a hand on the window's edge is slower

  // memo: the box's own record, { a: the width before the last, b: the last width, at, fit }. Returns the width to
  // scale to now.
  function next(memo, width, now) {
    if (!(width > 0)) return memo.fit || 0;
    if (width === memo.b) return memo.fit;
    const bounce = width === memo.a && memo.b != null && now - memo.at < SETTLE_MS;
    memo.a = memo.b; memo.b = width; memo.at = now;
    memo.fit = bounce ? Math.min(memo.a, memo.b) : width;
    return memo.fit;
  }

  const memos = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  // The width to scale a box's stage to, given the box's width now (its clientWidth).
  function room(box, width, now) {
    if (!box || !memos) return width;
    let memo = memos.get(box);
    if (!memo) { memo = { a: null, b: null, at: 0, fit: 0 }; memos.set(box, memo); }
    return next(memo, width, now != null ? now : (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  }

  global.PantheonStageFit = { SETTLE_MS, next, room };
})(typeof window !== 'undefined' ? window : globalThis);
