// Tests for the width a re-created game screen is scaled to (app/js/engine/stage-fit.js): a box whose height follows
// its width, in a scrolling box where the taller size brings a scrollbar that narrows it, settles instead of flickering
// (asked: "When looking at a page under Muninn, it glitches very quickly while resizing between two dimensions").
'use strict';

(function (T) {
  const F = window.PantheonStageFit;
  const tall = w => Math.round(1080 * Math.min(1, w / 1920));   // the stage's height for a width, as ghFit sets it

  // Fits a box over and over, as a ResizeObserver would, with its width given by widthFor(height). Returns how many
  // times the height changed, and whether the last few fits changed nothing.
  const run = (fitWidth, widthFor, steps) => {
    let h = 0, changes = 0, last = [];
    for (let i = 0; i < steps; i++) {
      const nh = tall(fitWidth(widthFor(h), i * 16));
      if (nh !== h) changes++;
      last.push(nh !== h); if (last.length > 4) last.shift();
      h = nh;
    }
    return { changes, settled: last.every(c => !c) };
  };

  T('Stage fit: a box whose taller size brings a scrollbar settles within two refits, from either width', () => {
    // 1000 wide is 563 tall, over 558, so a scrollbar shows and it is 983 wide, 553 tall, under 558: the bounce.
    const widthFor = h => (h > 558 ? 983 : 1000);
    const guarded = () => { const box = {}; return (w, t) => F.room(box, w, t); };
    const bare = run(w => w, widthFor, 20);
    const g = run(guarded(), widthFor, 20);
    // From the narrow side first: the page opened with a scrollbar from something else.
    const box2 = {}; let first = true;
    const g2 = run((w, t) => F.room(box2, first ? (first = false, 983) : w, t), widthFor, 20);
    return bare.changes > 10 && !bare.settled && g.changes <= 2 && g.settled && g2.changes <= 3 && g2.settled;
  });

  T('Stage fit: a hand resizing the window is followed; only a quick return to the width before the last is a bounce', () => {
    const box = {};
    const a = F.room(box, 1200, 0), b = F.room(box, 1180, 16), c = F.room(box, 1160, 32);
    const d = F.room(box, 1180, 48);             // straight back to the width before: a bounce, the narrower kept
    const e = F.room(box, 1200, 64);             // a new width: followed
    const f = F.room(box, 1180, 2000);           // the width before the last, but long after: followed
    return a === 1200 && b === 1180 && c === 1160 && d === 1160 && e === 1200 && f === 1180 && F.room(box, 0, 3000) === 1180;
  });

  // In the browser: a real scrolling box with a 17 px scrollbar and a stage whose height follows its width.
  T('Stage fit: in a real scrolling box the bare fit flips between two widths and the guarded one settles', () => {
    // (The scrollbar is given a width so that it takes room where the system's own would lie over the page; a built
    // style sheet, as the page's content rules refuse a <style> element.)
    const style = new CSSStyleSheet();
    style.replaceSync('#sft-scroll::-webkit-scrollbar { width: 17px; } #sft-scroll::-webkit-scrollbar-thumb { background: #888; }');
    const scroll = document.createElement('div'), box = document.createElement('div');
    scroll.id = 'sft-scroll'; scroll.style.cssText = 'position: absolute; left: -5000px; top: 0; width: 1000px; max-width: none; overflow: auto;';
    box.style.width = '100%'; scroll.append(box);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, style]; document.body.append(scroll);
    try {
      box.style.height = '10px'; const wide = box.clientWidth;
      box.style.height = '5000px'; scroll.style.height = '200px'; const narrow = box.clientWidth;
      if (!(wide - narrow >= 4)) return false;   // no room-taking scrollbar here: nothing to show
      scroll.style.height = Math.round((tall(wide) + tall(narrow)) / 2) + 'px';
      const widthFor = h => { box.style.height = h + 'px'; return box.clientWidth; };
      const bare = run(w => w, widthFor, 12);
      box.style.height = '0px';
      const guarded = run((w, t) => F.room(box, w, t), widthFor, 12);
      return bare.changes > 6 && !bare.settled && guarded.changes <= 2 && guarded.settled;
    } finally { scroll.remove(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== style); }
  });

  // The page keeps the scrollbar's room where a stage is shown (pantheon.css), in the page and in a desktop window,
  // and the rule takes: a desktop window's body holding a stage gets a stable gutter.
  T('Stage fit: pantheon.css keeps the scrollbar\'s room in a page or a window that shows a stage', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/css/pantheon.css', false); x.send();
    const rule = (x.responseText.match(/^[^{\n]*:has\(\.gh-fit, \.pom-fit\)[^{]*\{[^}]*\}/m) || [''])[0];
    if (!/html:not\(\[data-layout="desktop"\]\)/.test(rule) || !/\.desk-body:has/.test(rule) || !/scrollbar-gutter: stable/.test(rule)) return false;
    const sheet = new CSSStyleSheet(); sheet.replaceSync(rule);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const body = document.createElement('div'), fit = document.createElement('div');
    body.className = 'desk-body'; body.style.overflow = 'auto'; fit.className = 'gh-fit'; body.append(fit); document.body.append(body);
    try { return getComputedStyle(body).scrollbarGutter === 'stable'; }
    finally { body.remove(); document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); }
  });

  // (2026-12-19, display audit) A game screen is scaled no smaller than its floor: shrunk to any box, its smallest words
  // fell to 5 px at a 600 px window. Below the floor it keeps the floor's size and its box scrolls sideways.
  T('Stage fit: a game screen is never scaled below its floor; below it, its box scrolls', () => {
    const a = F.zoom(3000, 1920, F.FLOOR.stage), b = F.zoom(1280, 1920, F.FLOOR.stage), c = F.zoom(560, 1920, F.FLOOR.stage);
    const p = F.zoom(560, 1440, F.FLOOR.pom);
    return a.zoom === 1 && !a.scroll && Math.abs(b.zoom - 1280 / 1920) < 1e-9 && !b.scroll
      && c.zoom === F.FLOOR.stage && c.scroll && p.zoom === F.FLOOR.pom && p.scroll;
  });
  // The smallest words on the 1920 stages are 18 px, and on the Pom-2 window 14 px (its calendar cells and badges;
  // checked in a browser), so at the floor they stay readable: 18 x 0.55 and 14 x 0.74 are both about 10 px.
  T('Stage fit: the floors keep the stages\' smallest words about 10 px', () =>
    18 * F.FLOOR.stage >= 9.9 && 14 * F.FLOOR.pom >= 9.9);
})(window.PantheonTest);
