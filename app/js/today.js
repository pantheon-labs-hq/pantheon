// Pantheon's home page, Today (redesign, s57, 2026-12-02; draft 1's Today screen, approved with "Yes, Today page").
// (Plan 57, 2026-12-18) Home as widgets the player arranges: asked "reformat the home page 'app' to have more useful
// profile or gameplay information. Make the whole page modular and customizable." Each part of the page is a widget:
// rings for what is done today and this week, the next reset on a 24-hour line, tiles that lead to their pages, the
// goals closest to done, how Pantheon is doing, and newer ones (timers and cycles, Mastery, the Spiral Forecast's next
// match, lifetime stats, a build of the day). "Arrange" lets the player drag them (or move them with the keys),
// resize them (small, wide, tall), hide them and add them back; the layout is kept in the user settings (`home`, by
// the helper on this PC) and cleaned on read by PantheonHomeLayout (app/js/engine/home-layout.js). A hidden widget
// draws nothing and reads nothing. Reads only what the other pages already worked out (Kairos, Ebisu, Ganesha, Lugh,
// Janus, the Spiral Forecast, the mission log, the saved builds); sends nothing anywhere but the layout to the helper.
'use strict';

// The highest Mastery Rank with an insignia in app/img/mastery (its sources.json says the same).
const TODAY_INSIGNIA_HIGHEST = 51;

// The day's resets and rotations on a line of the next 24 hours: a dot for each, and under it what comes when, with
// things that end together in one entry. The names stood on the line itself, where resets an hour or two apart lay over
// each other, and the drawing was stretched to the card's width with the letters in it.
// items: [{ name, to }] (unix ms), soonest first; the first one is the card's heading, so the list leaves it out.
function todayTimeline(items, now) {
  const NS = 'http://www.w3.org/2000/svg', DAY = 86400000;
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const x = t => (2 + Math.max(0, Math.min(1, (t - now) / DAY)) * 96).toFixed(2) + '%';
  const svg = mk('svg', { class: 'today-line', width: '100%', height: '20', role: 'img',
    'aria-label': 'The next 24 hours: ' + (items.length ? items.map(i => i.name + ' ' + kairosIn(i.to, now)).join(', ') : 'no resets') });
  svg.append(mk('line', { class: 'today-line-rail', x1: '2%', x2: '98%', y1: '10', y2: '10' }), mk('circle', { class: 'today-line-now', cx: '2%', cy: '10', r: '5' }));
  items.forEach((it, i) => svg.append(mk('circle', { class: 'today-line-dot' + (i === 0 ? ' today-line-next' : ''), cx: x(it.to), cy: '10', r: i === 0 ? '7' : '5' })));
  const groups = [];
  for (const it of items.slice(1)) {
    const text = PantheonKairos.span(it.to - now), last = groups[groups.length - 1];
    if (last && last.text === text) last.names.push(it.name); else groups.push({ text, names: [it.name] });
  }
  return el('div', {}, svg, el('div', { class: 'today-line-ends', 'aria-hidden': 'true' }, el('span', {}, 'Now'), el('span', {}, '24 h')),
    groups.length ? el('ul', { class: 'plain today-line-names' }, ...groups.map(g => el('li', {}, el('b', {}, g.text), ' ' + g.names.join(', ')))) : null);
}

// A goal's parts as a row of small bars, lit for each part already in hand. tree: PantheonGoals.plan's tree.
function todayParts(tree) {
  const parts = (tree && tree.children) || [];
  if (!parts.length) return null;
  const have = parts.filter(p => !p.missing && !p.building).length;
  // (a11y pass) The three states are told apart by more than colour (the Foundry's bars are striped, the missing ones
  // hollow), and the name says all three counts: the parts building and the missing ones were lumped together.
  const building = parts.filter(p => !p.missing && p.building).length, missing = parts.length - have - building;
  const said = have + ' of ' + parts.length + ' parts in hand' + (building ? ', ' + building + ' in the Foundry' : '') + (missing ? ', ' + missing + ' missing' : '');
  return el('div', { class: 'today-parts', role: 'img', 'aria-label': said },
    ...parts.map(p => el('i', { class: p.missing ? '' : p.building ? 'building' : 'have', title: (typeof ganeshaName === 'function' ? ganeshaName(p.id) : '') + (p.missing ? ': missing' : p.building ? ': in the Foundry' : ': in hand') })));
}

// ---------- The layout (plan 57) ----------
const todayArrange = { on: false, drag: null, focus: null, said: '', pending: null, cache: null, undo: null };
// The saved builds for the build of the day: list (null until read), at (when read), reading, failed (the helper did
// not answer). (BH3-027) Read again when older than a minute, so a build saved or deleted since shows.
const todayBuilds = { list: null, at: 0, reading: false, failed: false };
const TODAY_BUILDS_FRESH_MS = 60000;
// (2026-12-19, robustness suite) A read that failed is tried again after this, not at the next drawing: each answer
// draws Home again, so with the helper not answering it asked at once, again and again, and the page never rested.
const TODAY_BUILDS_RETRY_MS = 15000;
// (BH3-006, BH3-074) Janus's records: one wait at a time while Janus reads them.
const todayJanus = { timer: null };
// (BH3-002) Home's drag carries its own type, so the desktop's icons and taskbar never take a widget for a page.
const TODAY_DRAG_TYPE = 'application/x-pantheon-home-widget';
// (BH3-024) The layout is also kept in this browser, so the first frame, drawn before the settings arrive, is the
// player's own (and a hidden widget does no work in it either).
const TODAY_LAYOUT_KEY = 'pantheon.home';
let todayMastery = null;     // { cat, acct, m }: PantheonProgress.mastery, worked out once per catalogue and account
// (Plan 56) Home's context card for the local AI: the widgets drawn last and the figures they drew (no names, no
// account details: PantheonHomeLayout.card says what goes in), told when the assistant asks.
const todayCard = { ids: [], facts: {}, arranging: false, shown: 0 };
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('home', () => PantheonHomeLayout.card(todayCard.ids, todayCard.facts, todayCard.arranging, todayCard.shown));

// The layout in use: the one being saved, else the settings' (cleaned once per text).
function todayLayout() {
  if (todayArrange.pending) return todayArrange.pending;
  const loaded = typeof settingsLoaded === 'undefined' || settingsLoaded;
  let text = typeof userSettings !== 'undefined' && userSettings && typeof userSettings.home === 'string' ? userSettings.home : '';
  try {
    if (!loaded) { const kept = localStorage.getItem(TODAY_LAYOUT_KEY); if (typeof kept === 'string') text = kept; }
    else if (localStorage.getItem(TODAY_LAYOUT_KEY) !== text) localStorage.setItem(TODAY_LAYOUT_KEY, text);
  } catch (e) { /* storage unavailable: the settings' only */ }
  if (!todayArrange.cache || todayArrange.cache.text !== text) todayArrange.cache = { text, layout: PantheonHomeLayout.clean(text) };
  return todayArrange.cache.layout;
}
// Home is not drawn again while a widget is being dragged (main.js's show asks).
function todayHolding() { return !!todayArrange.drag; }
function todayRedraw() { if (typeof current !== 'undefined' && current === 'home') show('home'); }
// (BH3-051) One live region for Home's arranging, outside the page, so a screen reader hears each change (one made
// anew with its text already in it is often not read out).
function todayAnnounce(text) {
  let live = document.getElementById('homeLive');
  if (!live) { live = el('p', { id: 'homeLive', class: 'visually-hidden', role: 'status', 'aria-live': 'polite' }); document.body.append(live); }
  live.textContent = '';
  if (text) requestAnimationFrame(() => { live.textContent = text; });
}
// (BH3-023) The control the keyboard is on inside Home ([widget id or '', control]), so a redraw Home did not ask for
// (the minute's refresh, data arriving) puts it back.
function todayFocusNow() {
  const a = document.activeElement, main = document.getElementById('main');
  if (!a || !main || !main.contains(a) || !a.dataset || !a.dataset.ctl) return null;
  const w = a.closest('[data-widget]');
  return [w ? w.dataset.widget : '', a.dataset.ctl];
}
function todayArrangeOff(said) { todayArrange.on = false; todayArrange.undo = null; todayArrange.said = said || ''; }
// (BH3-047) Escape anywhere in Home ends arranging; (BH3-048) going to another page ends it too.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !todayArrange.on || typeof current === 'undefined' || current !== 'home') return;
  const main = document.getElementById('main');
  if (!main || !main.contains(document.activeElement)) return;
  todayArrangeOff('Arranging is off.'); todayArrange.focus = ['', 'arrange']; todayRedraw();
});
for (const ev of ['click', 'keyup']) document.addEventListener(ev, () => { if (todayArrange.on && typeof current !== 'undefined' && current !== 'home') todayArrangeOff(''); });
// (BH3-049) Reset to default can be undone until the next change or the end of arranging.
function todayReset() {
  const before = todayLayout();
  todayChange(PantheonHomeLayout.reset(), 'Home is back to its first layout. Undo puts yours back.', ['', 'undo'], before);
}
function todayUndo() {
  const back = todayArrange.undo;
  if (!back) return;
  todayChange(back, 'Your layout is back.', ['', 'reset']);
}
// A change of layout: shown at once, then kept in the settings. focus: [widget id or '', control] to put the keyboard
// back on after the page is drawn again; undo: the layout "Undo reset" puts back.
function todayChange(next, said, focus, undo) {
  todayArrange.undo = undo || null;
  todayArrange.pending = next; todayArrange.said = said || ''; todayArrange.focus = focus || null;
  todayRedraw();
  const text = PantheonHomeLayout.save(next);
  saveSettings({ home: text }).then(() => {
    if (todayArrange.pending !== next) return;
    todayArrange.pending = null;
    if (userSettings.home !== text) { todayArrange.said = 'The layout could not be saved: the helper did not answer. It is back as it was.'; todayRedraw(); }
  });
}
const todayName = id => { const w = PantheonHomeLayout.widget(id); return w ? w.name : id; };

// ---------- The data the widgets share, read only when a shown widget asks ----------
function todayData(again) {
  const memo = {}, once = (key, f) => (key in memo ? memo[key] : (memo[key] = f()));
  const now = Date.now();
  return {
    now, facts: {},
    // Kairos's checklist and the resets of the next 24 hours.
    kairos: () => once('kairos', () => {
      let list = null, timeline = [], world = null;
      if (typeof PantheonKairos !== 'undefined' && typeof kairosState !== 'undefined') {
        if (kairosState === null) loadKairosState().then(again);
        if (kairosWorld === null) loadKairosWorld().then(again);
        world = kairosWorld ? kairosWorld.world : null;
        if (kairosState) {
          try { list = PantheonKairos.checklist(kairosState, now, world, kairosNightwave(world, now), kairosGame(world, now)); } catch (e) { list = null; }
          try { timeline = PantheonKairos.timeline(world, now).filter(t => t.to > now && t.to - now <= 86400000).sort((a, b) => a.to - b.to); } catch (e) { timeline = []; }
        }
      }
      return { list, timeline, world };
    }),
    // Ebisu's standing report: the daily limit and what is left of it.
    standing: () => once('standing', () => {
      if (!account || typeof ebisuReport !== 'function') return null;
      if (typeof ebisuConfig !== 'undefined' && ebisuConfig === null && typeof ebisuLoad === 'function') ebisuLoad().then(again);
      try { const rep = ebisuReport(); return rep && rep.dailyCap ? { cap: rep.dailyCap, left: Math.max(0, rep.relayLeftToday || 0), rep } : null; } catch (e) { return null; }
    }),
    // Ganesha's goals and plan, in its order.
    goals: () => once('goals', () => {
      let plan = null;
      if (typeof ganeshaGoals === 'undefined') return null;
      if (ganeshaGoals === null) { if (typeof loadGaneshaGoals === 'function' && dataStatus && dataStatus.current) loadGaneshaGoals().then(again); }
      else if (gameFiles && gameFiles.ExportRecipes && typeof PantheonGoals !== 'undefined') {
        // (2026-12-18, lazy data) What drops where counts a resource as gathered: the drop tables, read when first needed.
        if (typeof dropIndex !== 'undefined' && !dropIndex && typeof loadDrops === 'function' && ganeshaGoals.some(g => !g.done)) loadDrops().then(again, () => {});
        try {
          if (ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
          // Which goals have no known recipe or shop needs Ganesha's shop list ("Offer marked, fill later").
          if (typeof ganeshaVendors !== 'undefined' && ganeshaVendors === null && typeof loadGaneshaVendors === 'function') loadGaneshaVendors().then(again);
          // ("Read the wiki lines too") Gear the Market sells built is a purchase in credits: the wiki's lines say which.
          if (typeof ganeshaAcqFile !== 'undefined' && ganeshaAcqFile === null && typeof loadGaneshaAcquisition === 'function') loadGaneshaAcquisition().then(again);
          if (typeof ganeshaWantPrices === 'function') ganeshaWantPrices(again);
          const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
          // (BH2-003) The same "gathered" as Ganesha, so Home and Ganesha count a goal alike.
          plan = PantheonGoals.plan(ganeshaGoals.filter(g => !g.done), ganeshaIndex, account, { gathered: typeof ganeshaGathered === 'function' ? ganeshaGathered : undefined, masteryOf, bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined,
            blueprintPrice: typeof ganeshaBlueprintPrice === 'function' ? ganeshaBlueprintPrice : undefined });
        } catch (e) { plan = null; }
      }
      return { loaded: !!ganeshaGoals, open: (ganeshaGoals || []).filter(g => !g.done), plan };
    })
  };
}

// ---------- The widgets: each returns its nodes, or null when it has nothing to show ----------
const todayPic = (id, label) => (typeof itemPicture === 'function' && id ? itemPicture(id, 'm', label || '') : null);
// A tile that leads to its page. valuePic: a small picture before the value (the Mastery Rank insignia).
function todayTile(page, title, value, note, picture, valuePic, open) {
  return el('button', { class: 'figure today-tile no-names', type: 'button', onclick: open || (() => show(page)), 'aria-label': title + ': ' + value + '. Open ' + page },
    picture ? el('span', { class: 'today-tile-pic' }, picture) : null, el('span', { class: 'figure-name' }, title), el('span', { class: 'figure-value' }, valuePic || null, value), note ? el('span', { class: 'figure-note' }, note) : null);
}

const TODAY_WIDGETS = {
  // (Plan 52) Disagreements with DE's profile found by the check (every two hours after play): only when there are any.
  'de-check': d => { const line = typeof deCheckLine === 'function' ? deCheckLine(true) : null; d.facts.deCheck = !!line; return line; },
  // (Plan 53) In late December and January: your year in review is ready.
  year: () => (typeof yearHomeLine === 'function' ? yearHomeLine() : null),
  done: d => {
    const C = PantheonCharts, k = d.kairos(), list = k.list, standing = d.standing();
    const ring = (done, total, label, colour, text) => C.scoreRing(done, total || 1, { label, size: 104, colour, digits: 0, text: text != null ? text : done + '/' + total });
    const used = standing ? Math.round((1 - standing.left / standing.cap) * 100) : 0;
    if (list) { d.facts.done = [list.day.length - list.left.day, list.day.length]; d.facts.week = [list.week.length - list.left.week, list.week.length]; }
    return el('section', { class: 'hero-card today-rings today-click', role: 'group', 'aria-label': 'Done so far', onclick: () => show('kairos') }, el('div', { class: 'hero-kicker' }, 'Done so far'),
      el('div', { class: 'today-ring-row' },
        ...(list ? [ring(list.day.length - list.left.day, list.day.length, 'Done today', 'var(--ok)'),
          ring(list.week.length - list.left.week, list.week.length, 'Done this week', 'var(--info)')] : [el('p', { class: 'dim' }, 'Reading your checklist…')]),
        ...(standing ? [ring(used, 100, 'Standing limit used', 'var(--accent)', used + '%')] : [])));
  },
  next: d => {
    const now = d.now, timeline = d.kairos().timeline, next = timeline[0];
    if (next) d.facts.next = { name: next.name, in: kairosIn(next.to, now) };
    return el('section', { class: 'hero-card today-next today-click', onclick: () => show('kairos') }, el('div', { class: 'hero-kicker' }, 'Next up'),
      next ? el('div', { class: 'hero-num' }, el('b', {}, PantheonKairos.span(next.to - now)), el('span', {}, next.name)) : el('div', { class: 'hero-num hero-none' }, el('b', {}, '—')),
      next ? el('div', { class: 'hero-sub' }, next.detail || '') : el('div', { class: 'hero-sub' }, typeof kairosWorld !== 'undefined' && kairosWorld === false ? 'The world state could not be read.' : 'Reading what is on in the game…'),
      timeline.length ? todayTimeline(timeline, now) : null);
  },
  account: () => {
    if (!account) return todayTile('muninn', 'Your account', 'Not loaded', 'Press to load it');
    // (s57, the owner's choice) The account card shows the glyph the player has chosen in the game, and the
    // Mastery Rank insignia beside the rank (app/img/mastery, from the wiki: tools/data/update_mastery_insignia.py).
    // Without a glyph (an account read before 0.1.22), the Warframe with the most affinity, named as such.
    const mr = account.summary.mr, glyph = account.summary.glyph;
    const frames = account.arsenal.filter(a => a.source === 'Suits').sort((a, b) => (b.xp || 0) - (a.xp || 0));
    const corner = glyph ? todayPic(glyph, 'Your glyph') : frames[0] ? todayPic(frames[0].picture || frames[0].type, 'Most played: ' + frames[0].name) : null;
    const insignia = mr != null && mr >= 0 && mr <= TODAY_INSIGNIA_HIGHEST
      ? el('img', { class: 'today-mr', src: '/img/mastery/rank-' + mr + '.png', alt: '', title: 'Mastery Rank ' + mr + (mr > 30 ? ' (Legendary ' + (mr - 30) + ')' : '') }) : null;
    return todayTile('muninn', 'Your account', mr != null ? 'Mastery ' + mr : (currentAccountMeta() || {}).name || 'Imported', account.arsenal.length + ' items', corner, insignia);
  },
  standing: d => {
    const standing = d.standing();
    if (!standing) return null;
    d.facts.standingLeft = standing.left;
    const worth = standing.rep.factions.reduce((t, r) => t + r.stashValue, 0) + standing.rep.flexible.reduce((t, x) => t + x.value, 0);
    return todayTile('ebisu', 'Standing left today', ebisuNumber(standing.left), 'trade-ins worth ' + ebisuNumber(worth) + ' standing');
  },
  goals: d => {
    const g = d.goals();
    if (!g || !g.loaded) return null;
    d.facts.goalsOpen = g.open.length;
    if (g.plan) d.facts.goalsReady = g.plan.goals.filter(x => x.ready).length;
    return todayTile('ganesha', 'Goals', g.open.length ? String(g.open.length) : 'None yet', g.open.length ? (g.plan ? g.plan.goals.filter(x => x.ready).length + ' ready to build or buy' : 'see what they take') : 'Set one to see what it takes');
  },
  'last-mission': d => {
    const last = accountMissions && accountMissions[0];
    if (!last) return null;
    let place = '', kind = '', best = '';
    try { best = typeof missionBestsText === 'function' ? missionBestsText(last) : ''; place = missionPlace(last) || ''; kind = missionTypeLabel(last.missionType) || ''; } catch (e) { /* the game data is not loaded yet */ }
    d.facts.lastMission = { kind, outcome: last.outcome || 'not finished' };
    return todayTile('lachesis', 'Last mission', place || kind || 'A mission', [place ? kind : '', last.outcome || 'not finished', last.endedAt ? formatLocal(last.endedAt) : '', best].filter(Boolean).join(' · '));
  },
  // The goals closest to done: fewest things left first.
  'closest-goals': d => {
    const g = d.goals(), goalPlan = g && g.plan;
    if (!goalPlan || !goalPlan.goals.length) return null;
    // A goal with no known recipe or shop is not "close": it has one thing to get but no known way. Said once instead.
    const noWay = x => typeof ganeshaUnknownGoal === 'function' && ganeshaUnknownGoal(x);
    const unknownN = goalPlan.goals.filter(noWay).length;
    const close = goalPlan.goals.filter(x => x.tree && !x.done && !noWay(x)).slice().sort((a, b) => (b.ready - a.ready) || (a.missing.length - b.missing.length)).slice(0, 4);
    if (!close.length && !unknownN) return null;
    const out = [el('h2', {}, 'Closest goals')];
    d.facts.closest = close.length;
    // (Plan 56) "Ask about this" beside each goal (a button may not sit inside the goal's own button); none while the
    // local AI is off.
    const ask = x => (typeof askAboutButton === 'function' ? askAboutButton({ kind: 'goal', name: typeof ganeshaName === 'function' ? ganeshaName(x.goal.item) : '',
      facts: [{ what: 'State', value: ganeshaHeadline(x) }, { what: 'Things still missing', value: (x.missing || []).length }, { what: 'Ready to build or buy', value: !!x.ready }] }) : null);
    if (close.length) out.push(el('div', { class: 'today-goals' }, ...close.map(x => el('div', { class: 'today-goal-wrap' }, el('button', { class: 'figure today-goal no-names', type: 'button', onclick: () => show('ganesha'), 'aria-label': (typeof ganeshaName === 'function' ? ganeshaName(x.goal.item) : 'Goal') + ': ' + ganeshaHeadline(x) },
      el('span', { class: 'today-tile-pic' }, todayPic(x.goal.item, '')), el('span', { class: 'today-goal-text' }, el('span', { class: 'figure-value' }, typeof ganeshaName === 'function' ? ganeshaName(x.goal.item) : 'Goal'),
        el('span', { class: 'figure-note' }, ganeshaHeadline(x)), todayParts(x.tree))), ask(x)))));
    if (unknownN) out.push(el('p', { class: 'dim', 'data-goal-unknown': String(unknownN) }, ganeshaUnknownNote(unknownN) + ': ' + PantheonFormat.word(unknownN, 'it is', 'they are') + ' not counted here.'));
    return el('div', { class: 'today-closest' }, ...out);
  },
  // How Pantheon is doing, in one quiet row.
  states: d => {
    const s = lastStatus;
    const oks = [!!s, !!(s && s.worldOk), !!(dataStatus && dataStatus.current), !!account];
    d.facts.states = { ok: oks.filter(Boolean).length, of: oks.length };
    const dot = (ok, words, title) => el('span', { class: 'today-state', 'data-ok': ok ? '1' : '0', 'aria-description': title || '' }, words);
    return el('div', { class: 'today-states', role: 'group', 'aria-label': 'How Pantheon is doing' },
      dot(!!s, s ? 'Helper connected' : 'Helper not connected', s ? 'Started ' + formatLocal(s.startedAt) : 'Start Pantheon with Start-Pantheon.cmd'),
      dot(!!(s && s.worldOk), s && s.worldOk ? 'World state read' : 'World state not read', s ? (s.worldOk ? 'From ' + formatLocal(s.worldAt) : (s.problem || 'no answer')) : ''),
      // (2026-12-19, polish pass) "Game data out of date", in the form of the others; it read "Game data: Out of date".
      dot(!!(dataStatus && dataStatus.current), 'Game data ' + dataSummary().value.toLowerCase(), dataSummary().note),
      dot(!!account, account ? 'Account read' : 'No account', account ? 'Imported ' + formatLocal((currentAccountMeta() || {}).importedAt) : 'Load it in Inventory'),
      el('span', { class: 'today-state today-version' }, 'Pantheon ' + (s ? s.version : '-') + (s && s.gameBuild ? ' · game ' + s.gameBuild : '')));
  },
  // Kairos's own cycles: day and night on the open worlds, the Zariman's side, Duviri's mood.
  cycles: d => {
    const k = d.kairos(), now = d.now;
    if (typeof PantheonKairos === 'undefined' || !PantheonKairos.cycles) return null;
    let list = [];
    try { list = PantheonKairos.cycles(k.world, now); } catch (e) { list = []; }
    if (!list.length) return null;
    d.facts.cycles = list.map(c => ({ name: c.name, state: c.state }));
    return el('section', { class: 'hero-card today-click today-cycles', onclick: () => show('kairos') }, el('div', { class: 'hero-kicker' }, 'Timers and cycles'),
      el('ul', { class: 'plain today-cycle-list' }, ...list.map(c => el('li', {}, el('span', { class: 'today-cycle-name' }, c.name), el('b', {}, c.state), el('span', { class: 'dim' }, (c.next ? c.next + ' ' : '') + kairosIn(c.to, now))))));
  },
  // Lugh's Mastery: the share mastered, the rank, and what is levelling.
  mastery: d => {
    if (!account || typeof catalogue === 'undefined' || !catalogue || typeof PantheonProgress === 'undefined') return null;
    if (!todayMastery || todayMastery.cat !== catalogue || todayMastery.acct !== account) {
      let m = null;
      try { m = PantheonProgress.mastery(catalogue, account); } catch (e) { m = null; }
      todayMastery = { cat: catalogue, acct: account, m };
    }
    const m = todayMastery.m;
    if (!m || !m.total) return null;
    const levelling = m.kinds.reduce((n, x) => n + x.levelling.length, 0), share = Math.round(100 * m.mastered / m.total) + '%';
    d.facts.mastered = m.mastered / m.total; d.facts.levelling = levelling;
    const mr = account.summary && account.summary.mr != null ? account.summary.mr : null;
    return el('section', { class: 'hero-card today-click today-mastery', onclick: () => show('lugh') }, el('div', { class: 'hero-kicker' }, 'Mastery progress'),
      el('div', { class: 'today-mastery-row' }, PantheonCharts.scoreRing(m.mastered, m.total, { label: 'things mastered', size: 84, text: share, colour: 'var(--ok)' }),
        el('div', {}, mr != null ? el('div', { class: 'hero-num' }, el('b', {}, String(mr)), el('span', {}, 'Mastery Rank')) : null,
          el('div', { class: 'hero-sub' }, m.mastered.toLocaleString(PantheonFormat.locale()) + ' of about ' + m.total.toLocaleString(PantheonFormat.locale()) + ' mastered'),
          el('div', { class: 'hero-sub' }, levelling ? levelling.toLocaleString(PantheonFormat.locale()) + ' you own are still levelling' : 'Nothing you own is waiting to be levelled'))));
  },
  // The Spiral Forecast's next Spiral that meets the player's saved filters (spiral-forecast.js's own match).
  spiral: d => {
    const open = (spiral, runs) => {
      if (typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab('kairos', 'spiral');
      if (spiral != null && typeof sfState !== 'undefined') { sfState.layer = 'spiral'; sfState.spiral = spiral; sfState.runs = Math.max(0, runs || 0); }
      show('kairos');
    };
    const card = (...kids) => el('section', { class: 'hero-card today-click today-spiral' }, el('div', { class: 'hero-kicker' }, 'Spiral Forecast'), ...kids);
    const m = typeof sfContext === 'function' ? sfContext() : null;
    if (!m) { const c = card(el('div', { class: 'hero-sub' }, 'Needs your account (an AlecaFrame copy) and the game data.')); c.addEventListener('click', () => open(null)); return c; }
    const prefs = sfPrefs();
    if (!m.C.filtering(prefs.filters)) { const c = card(el('div', { class: 'hero-sub' }, 'Choose what you are looking for in the Spiral Forecast\'s filters, and the next Spiral that has it shows here.')); c.addEventListener('click', () => open(null)); return c; }
    const now = d.now, list = m.C.spiralsBetween(now - m.C.SPIRAL_MS, now + 3 * 86400000).filter(s => m.C.spiralStart(s + 1) > now);
    let hit = null;
    for (const s of list) { const r = sfSpiralMatch(m, s, prefs); if (r.runs >= 0) { hit = { s, r }; break; } }
    if (!hit) { const c = card(el('div', { class: 'hero-num hero-none' }, el('b', {}, '—')), el('div', { class: 'hero-sub' }, 'Nothing in the next three days meets your filters.')); c.addEventListener('click', () => open(null)); return c; }
    const from = m.C.spiralStart(hit.s), names = hit.r.hits.map(h => h.name).filter(Boolean);
    d.facts.spiral = { in: from <= now ? 'now' : 'in ' + PantheonKairos.span(from - now), mood: m.C.mood(hit.s) };
    const c = card(el('div', { class: 'hero-num' }, el('b', {}, from <= now ? 'Now' : PantheonKairos.span(from - now)), el('span', {}, m.C.mood(hit.s))),
      el('div', { class: 'hero-sub' }, (names.slice(0, 3).join(', ') || 'A match') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '')),
      el('div', { class: 'hero-sub' }, hit.r.runs ? 'after ' + hit.r.runs + PantheonFormat.word(hit.r.runs, ' run', ' runs') : 'on the first run'));
    c.addEventListener('click', () => open(hit.s, hit.r.runs));
    return c;
  },
  // Janus's all-time numbers.
  lifetime: (d, again) => {
    const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
    if (!account || !meta || typeof janusLoad !== 'function' || typeof PantheonStats === 'undefined') return null;
    // (BH3-006) The records of the account in hand, by Janus's own stamp: read again after a switch or a new import.
    if (janusData.for !== meta.key + '|' + meta.importedAt + '|' + (meta.profileAt || '')) {
      // (Janus may be reading them already: then Home looks again shortly instead of asking twice; BH3-074: one wait.)
      if (janusData.busy) { if (!todayJanus.timer) todayJanus.timer = setTimeout(() => { todayJanus.timer = null; again(); }, 1500); }
      else janusLoad(meta).then(again, () => {});
      return el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Lifetime stats'), el('div', { class: 'hero-sub' }, 'Reading your records…')); }
    let figures = [];
    try { figures = PantheonStats.headline(janusStatsFor('all', 0)); } catch (e) { figures = []; }
    d.facts.lifetime = figures.filter(x => x.key !== 'mr').map(x => ({ key: x.key, label: x.label, text: x.text }));
    const go = () => { if (typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab('janus', 'all'); show('janus'); };
    const c = el('section', { class: 'hero-card today-click today-lifetime' }, el('div', { class: 'hero-kicker' }, 'Lifetime stats'),
      figures.length ? el('div', { class: 'today-life-row' }, ...figures.slice(0, 6).map(f => el('div', { class: 'today-life' }, el('b', {}, f.text), el('span', { class: 'dim' }, f.label))))
        : el('div', { class: 'hero-sub' }, 'No lifetime numbers yet: Janus keeps them from your missions and DE\'s profile.'));
    c.addEventListener('click', go);
    return c;
  },
  // One of the player's saved builds, a different one each day.
  'build-day': (d, again) => {
    const B = todayBuilds;
    if (!B.reading && typeof goToReadBuilds === 'function' && (B.list === null || (B.failed && d.now - B.at > TODAY_BUILDS_RETRY_MS) || d.now - B.at > TODAY_BUILDS_FRESH_MS)) {
      B.reading = true;
      goToReadBuilds().then(list => {
        // (goToReadBuilds answers [] for a source it could not read: with the helper not answering, it was not read.)
        B.failed = !list.length && (typeof lastStatus === 'undefined' || !lastStatus);
        B.list = list.slice().sort((a, b) => (a.kind + a.id < b.kind + b.id ? -1 : 1)); B.at = Date.now(); B.reading = false; again();
        if (B.failed) setTimeout(again, TODAY_BUILDS_RETRY_MS + 50);
      }, () => { B.failed = true; B.list = B.list || []; B.at = Date.now(); B.reading = false; again(); setTimeout(again, TODAY_BUILDS_RETRY_MS + 50); });
    }
    const card = text => el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Build of the day'), el('div', { class: 'hero-sub' }, text));
    if (B.list === null || (B.failed && !B.list.length)) return card(B.failed ? 'Your builds could not be read: the helper did not answer. Home tries again shortly.' : 'Reading your builds…');
    const b = PantheonHomeLayout.ofTheDay(B.list, d.now);
    if (!b) return todayTile('hephaestus', 'Build of the day', 'No builds yet', 'Save one in Hephaestus');
    return todayTile('hephaestus', 'Build of the day', b.name, b.kindName, null, null, () => goToOpenBuild(b));
  }
};

// ---------- Arranging (plan 57): a bar on each widget, the list of hidden ones, reset ----------
function todayBar(item, index, count) {
  const H = PantheonHomeLayout, name = todayName(item.id);
  const place = (next, word) => todayChange(next, name + ' ' + word + '.', [item.id, 'handle']);
  const moveTo = delta => {
    const next = H.step(todayLayout(), item.id, delta), at = H.shown(next).findIndex(i => i.id === item.id);
    if (H.same(next, todayLayout())) { todayAnnounce(name + ' is already ' + (delta < 0 ? 'first' : 'last') + '.'); return; }
    todayChange(next, name + ' is now ' + (at + 1) + ' of ' + count + '.', [item.id, 'handle']);
  };
  const keys = e => {
    const vis = H.shown(todayLayout());
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); moveTo(-1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); moveTo(1); }
    else if (e.key === 'Home') { e.preventDefault(); place(H.move(todayLayout(), item.id, vis[0].id), 'is now first'); }
    else if (e.key === 'End') { e.preventDefault(); place(H.move(todayLayout(), item.id, null), 'is now last'); }
  };
  const sizeButton = (size, word) => el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'data-ctl': 'size-' + size, 'aria-pressed': String(item.size === size), 'aria-label': word + ' size for ' + name,
    onclick: () => { if (item.size !== size) todayChange(H.resize(todayLayout(), item.id, size), name + ' is now ' + word.toLowerCase() + '.', [item.id, 'size-' + size]); } }, word);
  return el('div', { class: 'home-bar', role: 'group', 'aria-label': 'Arrange ' + name },
    el('button', { class: 'home-handle', type: 'button', 'data-ctl': 'handle', 'aria-label': 'Move ' + name + ', ' + (index + 1) + ' of ' + count + '. Drag it, or use the arrow keys', onkeydown: keys }, '☰'),
    el('span', { class: 'home-bar-name' }, name),
    el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'data-ctl': 'earlier', 'aria-label': 'Move ' + name + ' earlier', disabled: index === 0 ? '' : null, onclick: () => moveTo(-1) }, '‹'),
    el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'data-ctl': 'later', 'aria-label': 'Move ' + name + ' later', disabled: index === count - 1 ? '' : null, onclick: () => moveTo(1) }, '›'),
    el('span', { class: 'home-sizes', role: 'group', 'aria-label': 'Size' }, sizeButton('small', 'Small'), sizeButton('wide', 'Wide'), sizeButton('tall', 'Tall')),
    el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'data-ctl': 'hide', 'aria-label': 'Hide ' + name, onclick: () => {
      const vis = H.shown(todayLayout()), after = vis[index + 1] || vis[index - 1];
      todayChange(H.hide(todayLayout(), item.id), name + ' is hidden. Add it back from the list below.', after ? [after.id, 'handle'] : ['', 'done']);
    } }, 'Hide'));
}

// Drag and drop: dropped on a widget's first half it goes before it, on its second half after it.
function todayDragWire(cell, item) {
  const H = PantheonHomeLayout;
  const across = () => { const r = cell.getBoundingClientRect(); return r.width > r.height * 1.5; };
  const side = e => { const r = cell.getBoundingClientRect(); return across() ? (e.clientX < r.left + r.width / 2 ? 'before' : 'after') : (e.clientY < r.top + r.height / 2 ? 'before' : 'after'); };
  cell.setAttribute('draggable', 'true');
  cell.addEventListener('dragstart', e => {
    todayArrange.drag = item.id; cell.classList.add('home-dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(TODAY_DRAG_TYPE, item.id); } catch (err) { /* some browsers refuse */ }
  });
  cell.addEventListener('dragend', () => { const was = todayArrange.drag; todayArrange.drag = null; cell.classList.remove('home-dragging'); if (was) todayRedraw(); });
  cell.addEventListener('dragover', e => {
    if (!todayArrange.drag || todayArrange.drag === item.id) return;
    e.preventDefault();
    const s = side(e);
    // (BH3-051) The marker on the side the widget goes: left or right in a wide one, above or below in the others.
    cell.classList.toggle('home-drop-before', s === 'before'); cell.classList.toggle('home-drop-after', s === 'after'); cell.classList.toggle('home-drop-v', !across());
  });
  // (Moving over the bar's own buttons is still over the widget: the marker stays.)
  cell.addEventListener('dragleave', e => { if (!e.relatedTarget || !cell.contains(e.relatedTarget)) cell.classList.remove('home-drop-before', 'home-drop-after', 'home-drop-v'); });
  cell.addEventListener('drop', e => {
    const id = todayArrange.drag;
    if (!id || id === item.id) return;
    e.preventDefault();
    const vis = H.shown(todayLayout()).map(i => i.id).filter(x => x !== id), at = vis.indexOf(item.id);
    const before = side(e) === 'before' ? item.id : vis[at + 1] || null;
    todayArrange.drag = null;
    const next = H.move(todayLayout(), id, before), place = H.shown(next).findIndex(i => i.id === id);
    todayChange(next, todayName(id) + ' is now ' + (place + 1) + ' of ' + (vis.length + 1) + '.', [id, 'handle']);
  });
}

// ---------- The first steps (2026-12-27, a new player's first start) ----------
// While no account is loaded, Home starts with what to do first: the game data, the account and the missions, each with
// its button, and what works without an account. "Hide this" is kept in this browser; then one line stays.
const TODAY_START_KEY = 'pantheon.start.hidden';
function todayStartHidden() { try { return localStorage.getItem(TODAY_START_KEY) === '1'; } catch (e) { return false; } }
function todayStart() {
  const step = (done, title, text, ...kids) => el('li', { class: 'start-step', 'data-done': done ? '1' : '0' },
    el('b', {}, title, done ? el('span', { class: 'start-done' }, ' \u2713 done') : null), text ? el('p', { class: 'dim' }, text) : null, ...kids);
  const to = (page, words, tab) => el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { if (tab && typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab(page, tab); show(page); } }, words);
  const data = !!(dataStatus && dataStatus.current), half = accountProfileOnly(), tracking = !!accountPlay && accountPlay.setting === 'on';
  return el('section', { class: 'card start-card', 'aria-label': 'Start here', 'data-no-account': '1' },
    el('div', { class: 'start-head' }, el('h2', {}, 'Start here'),
      el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { try { localStorage.setItem(TODAY_START_KEY, '1'); } catch (e) { /* shown again next time */ } todayRedraw(); } }, 'Hide this')),
    el('ol', { class: 'start-steps' },
      step(data, 'Get the game data', data ? '' : 'Every item, mod and Warframe. Pantheon downloads it by itself on the first start.', data ? null : gameDataWaiting()),
      step(false, half ? 'Load your inventory' : 'Load your account', half ? 'Your public profile is loaded. To mark what you own, Pantheon needs your inventory too.' : 'Then Pantheon marks what you own and counts what you still need.',
        el('button', { class: 'btn btn-main', type: 'button', onclick: () => show('muninn') }, half ? 'Load your inventory' : 'Load your account')),
      step(tracking, 'Keep your missions', tracking ? '' : 'Pantheon can read the game\'s log on this PC and keep what you played and earned. It never changes the game.', tracking ? null : missionTrackingOnButton())),
    el('p', {}, 'No account at hand? These work without one:'),
    el('div', { class: 'row-actions' }, to('hephaestus', 'Try a weapon build', 'build'), to('kairos', 'See what is on now'), to('mimir', 'Look up an item', 'search')));
}

function renderToday() {
  const H = PantheonHomeLayout, again = () => { if (current === 'home') show('home'); };
  if (!todayArrange.focus) todayArrange.focus = todayFocusNow();
  const layout = todayLayout(), shown = H.shown(layout), editing = todayArrange.on;
  const d = todayData(again);
  const out = [el('h1', {}, 'Pantheon')];

  // The lead: one sentence on the day, from Kairos when a shown widget already reads it.
  const usesKairos = shown.some(i => i.id === 'done' || i.id === 'next' || i.id === 'cycles');
  const k = usesKairos ? d.kairos() : null, list = k && k.list, next = k && k.timeline[0];
  const lead = list ? (list.left.day ? list.left.day + PantheonFormat.word(list.left.day, ' thing', ' things') + ' left today' : 'Everything on today’s list is done')
    + (next ? '. ' + next.name + ' ' + kairosIn(next.to, d.now) + '.' : '.') : 'Your Warframe planner: what you own, what to do today, and builds that fit how you play.';
  out.push(el('div', { class: 'home-head' }, el('p', { class: 'lead' }, lead),
    editing ? el('span', { class: 'home-head-tools' },
      todayArrange.undo ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'data-ctl': 'undo', onclick: todayUndo }, 'Undo reset') : null,
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'data-ctl': 'reset', disabled: H.same(layout, H.fresh()) ? '' : null, onclick: todayReset }, 'Reset to default'),
      el('button', { class: 'btn btn-main btn-small', type: 'button', 'data-ctl': 'done', onclick: () => { todayArrangeOff('Arranging is off.'); todayArrange.focus = ['', 'arrange']; todayRedraw(); } }, 'Done'))
      : el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'data-ctl': 'arrange', 'aria-pressed': 'false', 'aria-description': 'Move, resize, hide and add the parts of this page', onclick: () => { todayArrange.on = true; todayArrange.said = 'Arranging Home. Move a part with its handle and the arrow keys, or drag it.'; todayArrange.focus = ['', 'done']; todayRedraw(); } }, 'Arrange')));
  if (!account) out.push(accountPending() ? accountReadingLine() : todayStartHidden() ? noAccountLine('No account loaded, so the pages cannot show what you own.') : todayStart());
  if (editing) out.push(el('p', { class: 'dim home-hint' }, 'Drag a part by its handle, or put the keyboard on the handle and use the arrow keys (Home and End for first and last). Escape or Done when finished. Changes are kept at once.'));

  // The widgets shown, each drawn only now (a hidden one is never asked).
  const drawn = [];
  const grid = el('div', { class: 'home-grid' + (editing ? ' home-editing' : ''), role: editing ? 'list' : null, 'aria-label': editing ? 'Parts of Home' : null });
  shown.forEach((item, index) => {
    let body = null;
    try { body = TODAY_WIDGETS[item.id] ? TODAY_WIDGETS[item.id](d, again) : null; } catch (e) { body = null; }
    if (body) drawn.push(item.id);
    if (!body && !editing) return;
    // (a11y pass) A card that opens its page (Done so far, Next up, Timers, Mastery, the Spiral Forecast's next Spiral,
    // Lifetime stats) opens by keyboard too: it answered only a mouse. A Tab stop, Enter or Space presses it.
    if (body && !editing && body.classList && body.classList.contains('today-click') && !body.hasAttribute('tabindex')) {
      body.setAttribute('tabindex', '0');
      if (!body.hasAttribute('aria-description')) body.setAttribute('aria-description', 'Enter opens it');
      body.addEventListener('keydown', e => { if (e.target === body && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); body.click(); } });
    }
    const cell = el('div', { class: 'home-w', 'data-widget': item.id, 'data-size': item.size, role: editing ? 'listitem' : null },
      editing ? todayBar(item, index, shown.length) : null,
      body ? el('div', { class: 'home-w-body' }, body) : el('div', { class: 'home-w-body home-w-empty' }, el('p', { class: 'dim' }, todayName(item.id) + ': nothing to show right now.')));
    if (editing) { cell.querySelector('.home-w-body').setAttribute('inert', ''); todayDragWire(cell, item); }
    grid.append(cell);
  });
  if (editing) {
    // Dropped on the grid's empty space: to the end.
    grid.addEventListener('dragover', e => { if (todayArrange.drag && e.target === grid) e.preventDefault(); });
    grid.addEventListener('drop', e => {
      if (!todayArrange.drag || e.target !== grid) return;
      e.preventDefault();
      const id = todayArrange.drag; todayArrange.drag = null;
      todayChange(H.move(todayLayout(), id, null), todayName(id) + ' is now last.', [id, 'handle']);
    });
  }
  out.push(grid);
  todayCard.ids = drawn; todayCard.facts = d.facts; todayCard.arranging = editing; todayCard.shown = shown.length;
  if (!shown.length && !editing) out.push(el('p', { class: 'dim' }, 'Every part of Home is hidden. Press Arrange to add some back.'));

  // The hidden ones, to add back.
  if (editing) {
    const hidden = H.hidden(layout);
    out.push(el('section', { class: 'section home-add' }, el('h2', {}, 'Add a widget'),
      hidden.length ? el('ul', { class: 'plain home-add-list' }, ...hidden.map(i => el('li', {}, el('div', {}, el('b', {}, todayName(i.id)), el('div', { class: 'dim' }, (H.widget(i.id) || {}).about || '')),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'data-ctl': 'add-' + i.id, 'aria-label': 'Add ' + todayName(i.id), onclick: () => todayChange(H.add(todayLayout(), i.id), todayName(i.id) + ' is added at the end.', [i.id, 'handle']) }, 'Add'))))
        : el('p', { class: 'dim' }, 'Every widget is on Home. Hide one to see it here.')));
  }
  // What changed, said to a screen reader.
  if (todayArrange.said) todayAnnounce(todayArrange.said);
  todayArrange.said = '';
  // The keyboard back where it was after the page is drawn again.
  if (todayArrange.focus) {
    const [id, ctl] = todayArrange.focus;
    todayArrange.focus = null;
    requestAnimationFrame(() => {
      const main = document.getElementById('main'), root = id ? main && main.querySelector('[data-widget="' + id + '"]') : main;
      const target = root && root.querySelector('[data-ctl="' + ctl + '"]');
      if (target && !target.disabled) target.focus({ preventScroll: false });
      else { const h = root && root.querySelector('[data-ctl="handle"]'); if (h) h.focus(); }
    });
  }
  return out;
}
