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

  // Home's context card for the local AI (plan 56's PantheonPageContext): which widgets are shown and the key figures
  // they drew, in the order shown. Never a name or an account detail: no account name, Mastery Rank, glyph, counts of
  // items owned or levelling, or build names (the "Your account" and "Build of the day" widgets add nothing but their
  // being shown; BH3-050). Lifetime rows are chosen by key: hours, missions, kills.
  // ids: the widgets shown; facts: what the widgets drew ({ done: [d, t], week: [d, t], standingLeft, goalsOpen,
  // goalsReady, closest, next: { name, in }, cycles: [{ name, state }], mastered (share 0..1), levelling,
  // spiral: { in, mood }, lifetime: [{ label, text }], lastMission: { kind, outcome }, deCheck, states: { ok, of } });
  // arranging: true while the player is arranging; shownCount: how many widgets are on Home, drawn or empty (BH3-039).
  const LIFETIME_KEYS = ['hours', 'missions', 'kills'];
  function card(ids, facts, arranging, shownCount) {
    const f = facts || {}, list = (Array.isArray(ids) ? ids : []).filter(id => BY_ID.has(id)), on = id => list.indexOf(id) >= 0;
    const numbers = [], notes = [], add = (what, value) => { if (value != null && value !== '') numbers.push({ what, value }); };
    for (const id of list) {
      if (id === 'done' && f.done) add('Done today', f.done[0] + ' of ' + f.done[1]);
      if (id === 'done' && f.week) add('Done this week', f.week[0] + ' of ' + f.week[1]);
      if (id === 'next' && f.next && f.next.name) add('Next reset', f.next.name + ' ' + f.next.in);
      if (id === 'standing' && typeof f.standingLeft === 'number') add('Standing left today', f.standingLeft);
      if (id === 'goals' && typeof f.goalsOpen === 'number') { add('Goals open', f.goalsOpen); if (typeof f.goalsReady === 'number') add('Goals ready to build or buy', f.goalsReady); }
      if (id === 'closest-goals' && typeof f.closest === 'number') add('Closest goals shown', f.closest);
      if (id === 'mastery' && typeof f.mastered === 'number') add('Share of the game mastered', Math.round(f.mastered * 100) + '%');
      if (id === 'spiral' && f.spiral && f.spiral.in) add('Next Spiral Forecast match', f.spiral.in + (f.spiral.mood ? ' (' + f.spiral.mood + ')' : ''));
      if (id === 'last-mission' && f.lastMission && (f.lastMission.kind || f.lastMission.outcome)) add('Last mission', [f.lastMission.kind, f.lastMission.outcome].filter(Boolean).join(', '));
      if (id === 'lifetime' && Array.isArray(f.lifetime)) for (const key of LIFETIME_KEYS) { const x = f.lifetime.find(r => r && r.key === key && r.label); if (x) add('Lifetime ' + String(x.label).toLowerCase(), x.text); }
      if (id === 'states' && f.states) add('Pantheon parts working', f.states.ok + ' of ' + f.states.of);
    }
    if (on('cycles') && Array.isArray(f.cycles) && f.cycles.length) notes.push('Cycles now: ' + f.cycles.slice(0, 6).map(c => c.name + ' ' + c.state).join(', ') + '.');
    if (on('de-check') && f.deCheck) notes.push('Home shows disagreements between the account and DE\'s public profile (see Hermes).');
    const onHome = typeof shownCount === 'number' ? shownCount : list.length;
    notes.push(list.length ? 'Home shows ' + list.length + ' widgets; the player can arrange, resize, hide and add them with Arrange.'
      : onHome ? 'Home has ' + onHome + ' widgets, but none has anything to show yet (no account or game data read).' : 'Every widget on Home is hidden.');
    // (BH3-038) The names in rows short enough to be told whole (a card's value is cut at 120 characters).
    const rows = [];
    for (const name of list.map(id => BY_ID.get(id).name)) {
      if (rows.length && rows[rows.length - 1].length + 2 + name.length <= 110) rows[rows.length - 1] += ', ' + name; else rows.push(name);
    }
    const filters = (rows.length ? rows : ['none']).map((value, i) => ({ what: i ? 'Widgets shown (more)' : 'Widgets shown', value }));
    return { title: 'Home (today at a glance)', tab: arranging ? 'Arranging' : '', filters, numbers: numbers.slice(0, 12), notes };
  }

  global.PantheonHomeLayout = { SIZES, WIDGETS, MAX_TEXT, widget: id => BY_ID.get(id) || null, fresh, clean, save, shown, hidden: hiddenOnes, move, step, resize, hide, add, reset, same, ofTheDay, card };
})(typeof window !== 'undefined' ? window : globalThis);
