// Tests for Home as widgets (app/js/engine/home-layout.js, plan 57): the default list, the saved layout cleaned on
// read (unknown widgets dropped), moving, resizing, hiding, adding, reset, the settings round trip and the build of
// the day. Made-up layouts only.
'use strict';

(function (T) {
  const H = window.PantheonHomeLayout;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const ok = v => { if (!v) throw new Error('not so'); };
  const ids = list => list.map(i => i.id);
  const OLD = ['de-check', 'year', 'done', 'next', 'account', 'standing', 'goals', 'last-mission', 'closest-goals', 'states'];

  T('Home widgets (plan 57): the default starts with what Home showed before, in its order, then the new widgets; the heavier ones start hidden', () => {
    const d = H.fresh();
    eq(ids(d.items).slice(0, OLD.length), OLD);
    ok(d.items.slice(0, OLD.length).every(i => !i.hidden));
    eq(ids(H.hidden(d)), ['spiral', 'lifetime']);
    ok(ids(H.shown(d)).indexOf('cycles') > 0 && ids(H.shown(d)).indexOf('mastery') > 0 && ids(H.shown(d)).indexOf('build-day') > 0);
    ok(d.items.every(i => H.SIZES.indexOf(i.size) >= 0));
    eq(new Set(ids(d.items)).size, H.WIDGETS.length);
    return true;
  });

  T('Home widgets (plan 57): a saved layout is cleaned on read: unknown widgets, repeats and bad sizes go, widgets it lacks are added at the end, bad text gives the default', () => {
    const saved = JSON.stringify({ v: 1, items: [{ id: 'states', size: 'tall' }, { id: 'nope', size: 'small' }, { id: 'states', size: 'wide' }, { id: 'goals', size: 'huge', hidden: true }, null, { id: 7 }, { id: '__proto__' }] });
    const c = H.clean(saved);
    eq(c.items.slice(0, 2), [{ id: 'states', size: 'tall', hidden: false }, { id: 'goals', size: 'small', hidden: true }]);
    eq(c.items.length, H.WIDGETS.length);
    ok(ids(c.items).indexOf('nope') < 0);
    eq(c.items[2].id, 'de-check');
    eq(H.clean('{not json'), H.fresh());
    eq(H.clean(''), H.fresh());
    eq(H.clean(JSON.stringify({ items: 'x' })), H.fresh());
    // Only the widgets the page knows of (a list given): the others are dropped too.
    eq(ids(H.clean(saved, ['goals', 'states']).items), ['states', 'goals']);
    return true;
  });

  T('Home widgets (plan 57): the settings round trip keeps order, sizes and what is hidden, and stays short', () => {
    let l = H.resize(H.hide(H.move(H.fresh(), 'states', 'de-check'), 'year'), 'goals', 'tall');
    const text = H.save(l);
    ok(typeof text === 'string' && text.length <= H.MAX_TEXT);
    eq(H.clean(text), l);
    ok(H.same(H.clean(text), l) && !H.same(l, H.fresh()));
    return true;
  });

  T('Home widgets (plan 57): a widget dragged before another goes there; dropped on none it goes last of those shown', () => {
    const l = H.move(H.fresh(), 'states', 'done');
    eq(ids(l.items).slice(0, 4), ['de-check', 'year', 'states', 'done']);
    const end = H.move(H.fresh(), 'de-check', null), vis = ids(H.shown(end));
    eq(vis[vis.length - 1], 'de-check');
    eq(H.move(H.fresh(), 'nope', 'done'), H.fresh());
    eq(H.move(H.fresh(), 'done', 'done'), H.fresh());
    return true;
  });

  T('Home widgets (plan 57): Earlier and Later (and the arrow keys) step among the widgets shown, skipping hidden ones, and stop at the ends', () => {
    let l = H.hide(H.fresh(), 'year');
    l = H.step(l, 'done', -1);
    eq(ids(H.shown(l)).slice(0, 2), ['done', 'de-check']);
    eq(H.step(l, 'done', -1), l);
    const vis = ids(H.shown(l)), last = vis[vis.length - 1];
    eq(H.step(l, last, 1), l);
    const later = H.step(l, 'done', 1);
    eq(ids(H.shown(later)).slice(0, 2), ['de-check', 'done']);
    const penult = vis[vis.length - 2], moved = ids(H.shown(H.step(l, penult, 1)));
    eq(moved[moved.length - 1], penult);
    return true;
  });

  T('Home widgets (plan 57): resize takes only small, wide or tall; hide and add move a widget out and back at the end; reset gives the default', () => {
    eq(H.resize(H.fresh(), 'goals', 'wide').items.find(i => i.id === 'goals').size, 'wide');
    eq(H.resize(H.fresh(), 'goals', 'enormous'), H.fresh());
    const hid = H.hide(H.fresh(), 'done');
    ok(ids(H.hidden(hid)).indexOf('done') >= 0 && ids(H.shown(hid)).indexOf('done') < 0);
    const back = H.add(hid, 'done'), vis = ids(H.shown(back));
    eq(vis[vis.length - 1], 'done');
    eq(H.add(H.fresh(), 'done'), H.fresh());
    const spiral = H.add(H.fresh(), 'spiral');
    eq(ids(H.shown(spiral)).pop(), 'spiral');
    eq(H.reset(), H.fresh());
    // The changes never touch the layout given.
    const base = H.fresh(); H.hide(base, 'done'); H.resize(base, 'done', 'tall'); H.move(base, 'done', null);
    eq(base, H.fresh());
    return true;
  });

  T('Home widgets (plan 57): the build of the day is the same all day and the next one the next day', () => {
    const list = ['a', 'b', 'c'], morning = new Date(2026, 11, 18, 8).getTime(), night = new Date(2026, 11, 18, 23, 30).getTime(), next = new Date(2026, 11, 19, 8).getTime();
    eq(H.ofTheDay(list, morning), H.ofTheDay(list, night));
    ok(H.ofTheDay(list, morning) !== H.ofTheDay(list, next));
    eq(H.ofTheDay([], morning), null);
    eq(H.ofTheDay(null, morning), null);
    return true;
  });
})(window.PantheonTest);
