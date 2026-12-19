// Tests for the pages pinned to the desktop's taskbar (app/js/engine/desktop.js, plan 54's "left for later"): kept in
// the saved layout, cleaned on read, each page once, in the order the player put them, and the layout still within
// the helper's 16 000 characters.
'use strict';

(function (T) {
  const D = window.PantheonDesktop;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };

  T('Desktop (plan 54): taskbar pins are none at first, put on at the end or before another, each once, taken off again', () => {
    let bar = D.clean('', ['home', 'kairos', 'mimir']).bar;
    eq(bar, []);
    bar = D.barPin(bar, 'kairos', true); bar = D.barPin(bar, 'mimir', true); bar = D.barPin(bar, 'kairos', true);
    eq(bar, ['mimir', 'kairos']);
    eq(D.barPin(bar, 'home', true, 'mimir'), ['home', 'mimir', 'kairos']);
    eq(D.barPin(bar, 'kairos', true, 'mimir'), ['kairos', 'mimir']);
    eq(D.barPin(bar, 'mimir', false), ['kairos']);
    eq(D.barPin(bar, 'Bad id', true), ['mimir', 'kairos']);
    let many = [];
    for (let i = 0; i < 30; i++) many = D.barPin(many, 'page-' + i, true);
    return many.length === D.BAR_MAX;
  });

  T('Desktop (plan 54): a layout saved before taskbar pins (no "bar") loads as it was, with no pins, and saves with them', () => {
    const pages = ['home', 'kairos', 'mimir'];
    const old = JSON.stringify({ windows: { kairos: { x: 40, y: 30, w: 900, h: 600 } }, stack: ['kairos'], pinned: ['home', 'mimir'], wallpaper: 'hill', clock24: true, taskbarTop: false, toDo: true, opened: true });
    const d = D.clean(old, pages);
    eq(d.bar, []);
    eq(d.windows.kairos, { x: 40, y: 30, w: 900, h: 600, min: false, max: false });
    eq([d.stack, d.pinned, d.wallpaper, d.clock24, d.opened], [['kairos'], ['home', 'mimir'], 'hill', true, true]);
    d.bar = D.barPin(d.bar, 'mimir', true);
    eq(D.clean(D.save(d), pages).bar, ['mimir']);
    return true;
  });

  T('Desktop (plan 54): taskbar pins are saved with the layout and cleaned on read (unknown pages and repeats dropped); the fullest layout fits in 16 000 characters', () => {
    const pages = ['home', 'kairos', 'mimir', 'lugh'];
    const d = D.clean(JSON.stringify({ bar: ['mimir', 'nope', 'mimir', 'lugh', 7], pinned: ['home'] }), pages);
    eq(d.bar, ['mimir', 'lugh']);
    eq(D.clean(D.save(d), pages).bar, ['mimir', 'lugh']);
    eq(D.clean(JSON.stringify({ bar: 'mimir' }), pages).bar, []);
    eq(D.clean(D.save(Object.assign({}, d, { bar: undefined })), pages).bar, []);
    // The most a layout can hold: 40 windows, 60 desktop icons, 20 taskbar pins, every id at its longest.
    const id = n => ('p' + n + 'x'.repeat(30)).slice(0, 31), all = [];
    for (let i = 0; i < 80; i++) all.push(id(i));
    const big = { windows: {}, stack: [], pinned: all.slice(0, 60), bar: all.slice(0, 20), wallpaper: 'stars', clock24: true, taskbarTop: true, toDo: false };
    for (let i = 0; i < 40; i++) { big.windows[id(i)] = { x: -3999, y: 7999, w: 7999, h: 7999, min: true, max: true }; big.stack.push(id(i)); }
    const text = D.save(D.clean(JSON.stringify(big), all));
    return text.length <= 16000 && D.clean(text, all).bar.length === 20;
  });
  T('Desktop (2026-12-19): the site browser\'s icon is on a new desktop, put once on a desktop saved before it, and stays off once the player takes it off', () => {
    const pages = ['home', 'kairos', 'sites', 'settings'];
    eq(D.clean('', pages).pinned, ['home', 'kairos', 'sites', 'settings']);
    const old = D.clean(JSON.stringify({ pinned: ['kairos', 'home'] }), pages);
    eq(old.pinned, ['kairos', 'home', 'sites']);
    const off = Object.assign({}, old, { pinned: ['kairos', 'home'] });
    eq(D.clean(D.save(off), pages).pinned, ['kairos', 'home']);
    eq(D.clean(JSON.stringify({ pinned: ['home'] }), ['home']).pinned, ['home']);
    return true;
  });
})(window.PantheonTest);
