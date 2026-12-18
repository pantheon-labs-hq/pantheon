// Home as widgets (plan 57; asked: "reformat the home page 'app' to have more useful profile or gameplay information.
// Make the whole page modular and customizable."). The pure part: the widgets Home knows, the layout as first shown,
// the saved layout cleaned on read, and the changes the player makes (move, resize, hide, add, reset). The layout is
// kept by the helper in the user settings as JSON text (`home`); nothing is sent anywhere. No DOM, no files.
(function (global) {
  'use strict';

  const SIZES = ['small', 'wide', 'tall'];
  // Every widget Home can show, in the default order: first what Home showed before it was made of widgets (in its
  // order, so nothing moves for a player who had it), then the newer ones. hidden: left out at first (they read more),
  // offered under "Add a widget".
  const WIDGETS = [
    { id: 'de-check', name: 'Check against DE\'s profile', size: 'wide', about: 'Disagreements between your account and DE\'s public profile, when there are any.' },
    { id: 'year', name: 'Year in review', size: 'wide', about: 'In late December and January: your year in review is ready.' },
    { id: 'done', name: 'Done so far', size: 'wide', about: 'Rings for what is done today and this week, and the daily standing limit.' },
    { id: 'next', name: 'Next up', size: 'wide', about: 'The next reset as a countdown, and the next 24 hours on a line.' },
    { id: 'account', name: 'Your account', size: 'small', about: 'Your Mastery Rank, glyph and how many things you own.' },
    { id: 'standing', name: 'Standing left today', size: 'small', about: 'How much standing you can still earn today, and your trade-ins.' },
    { id: 'goals', name: 'Goals', size: 'small', about: 'How many goals you have and how many are ready to build or buy.' },
    { id: 'last-mission', name: 'Last mission', size: 'small', about: 'Where you played last and how it ended.' },
    { id: 'closest-goals', name: 'Closest goals', size: 'wide', about: 'The goals with the fewest things left.' },
    { id: 'states', name: 'How Pantheon is doing', size: 'wide', about: 'The helper, the world state, the game data and your account.' },
    { id: 'cycles', name: 'Timers and cycles', size: 'wide', about: 'Day and night on the open worlds, Duviri\'s mood, and when each changes.' },
    { id: 'mastery', name: 'Mastery progress', size: 'small', about: 'How much of the game you have mastered, and what is still levelling.' },
    { id: 'spiral', name: 'Spiral Forecast', size: 'small', hidden: true, about: 'The next Duviri Spiral that matches your Spiral Forecast filters.' },
    { id: 'lifetime', name: 'Lifetime stats', size: 'wide', hidden: true, about: 'Your all-time numbers from Janus: hours, missions, kills.' },
    { id: 'build-day', name: 'Build of the day', size: 'small', about: 'One of your saved builds, a different one each day.' }
  ];
  const BY_ID = new Map(WIDGETS.map(w => [w.id, w]));
  const MAX_TEXT = 8000;

  const fresh = () => ({ v: 1, items: WIDGETS.map(w => ({ id: w.id, size: w.size, hidden: !!w.hidden })) });
  const copy = layout => ({ v: 1, items: ((layout && layout.items) || []).map(i => ({ id: i.id, size: i.size, hidden: !!i.hidden })) });

  // The saved layout (text or object) cleaned: only widgets Home knows (known: a list of ids, default all), each once,
  // sizes from the list; a known widget missing from it (new in a later version) is added at the end as it starts.
  function clean(saved, known) {
    let s = null;
    try { s = typeof saved === 'string' ? (saved ? JSON.parse(saved) : null) : saved; } catch (e) { s = null; }
    if (!s || typeof s !== 'object' || !Array.isArray(s.items)) return fresh();
    const ok = id => typeof id === 'string' && BY_ID.has(id) && (!known || known.indexOf(id) >= 0);
    const seen = new Set(), items = [];
    for (const i of s.items) {
      if (!i || typeof i !== 'object' || !ok(i.id) || seen.has(i.id)) continue;
      seen.add(i.id);
      items.push({ id: i.id, size: SIZES.indexOf(i.size) >= 0 ? i.size : BY_ID.get(i.id).size, hidden: i.hidden === true });
    }
    for (const w of WIDGETS) if (!seen.has(w.id) && (!known || known.indexOf(w.id) >= 0)) items.push({ id: w.id, size: w.size, hidden: !!w.hidden });
    return { v: 1, items };
  }
  // As kept in the settings: short JSON text.
  function save(layout) {
    const text = JSON.stringify({ v: 1, items: copy(layout).items.map(i => i.hidden ? { id: i.id, size: i.size, hidden: true } : { id: i.id, size: i.size }) });
    return text.length <= MAX_TEXT ? text : JSON.stringify(fresh());
  }

  const shown = layout => copy(layout).items.filter(i => !i.hidden);
  const hiddenOnes = layout => copy(layout).items.filter(i => i.hidden);

  // Dropped before another widget (drag and drop); beforeId null or unknown: to the end of those shown.
  function move(layout, id, beforeId) {
    const out = copy(layout), from = out.items.findIndex(i => i.id === id);
    if (from < 0 || id === beforeId) return out;
    const [item] = out.items.splice(from, 1);
    let to = beforeId ? out.items.findIndex(i => i.id === beforeId) : -1;
    if (to < 0) { const lastShown = out.items.map(i => !i.hidden).lastIndexOf(true); to = lastShown + 1; }
    out.items.splice(to, 0, item);
    return out;
  }
  // One place earlier (delta -1) or later (+1) among the widgets shown (the keys and the Earlier / Later buttons);
  // at either end it stays.
  function step(layout, id, delta) {
    const vis = shown(layout).map(i => i.id), at = vis.indexOf(id);
    if (at < 0 || !delta) return copy(layout);
    const to = Math.max(0, Math.min(vis.length - 1, at + (delta < 0 ? -1 : 1)));
    if (to === at) return copy(layout);
    return delta < 0 ? move(layout, id, vis[to]) : move(layout, id, vis[to + 1] || null);
  }
  function resize(layout, id, size) {
    const out = copy(layout);
    if (SIZES.indexOf(size) < 0) return out;
    for (const i of out.items) if (i.id === id) i.size = size;
    return out;
  }
  function hide(layout, id) {
    const out = copy(layout);
    for (const i of out.items) if (i.id === id) i.hidden = true;
    return out;
  }
  // Added from the list: shown again, at the end of those shown.
  function add(layout, id) {
    const out = copy(layout), i = out.items.find(x => x.id === id);
    if (!i || !i.hidden) return out;
    i.hidden = false;
    return move(out, id, null);
  }
  const reset = () => fresh();
  const same = (a, b) => save(a) === save(b);

  // The build of the day: one of the list, the same all local day, the next one the next day. list: any array; now: ms.
  function ofTheDay(list, now) {
    if (!Array.isArray(list) || !list.length) return null;
    const d = new Date(now), day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
    return list[((day % list.length) + list.length) % list.length];
  }

  global.PantheonHomeLayout = { SIZES, WIDGETS, MAX_TEXT, widget: id => BY_ID.get(id) || null, fresh, clean, save, shown, hidden: hiddenOnes, move, step, resize, hide, add, reset, same, ofTheDay };
})(typeof window !== 'undefined' ? window : globalThis);
