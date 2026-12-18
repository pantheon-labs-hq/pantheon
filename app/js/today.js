// Pantheon's home page, Today (redesign, s57, 2026-12-02; draft 1's Today screen, approved with "Yes, Today page").
// Pictures first: rings for what is done today and this week and how much of the daily standing limit is used, the
// next reset as a countdown with the day's resets on a 24-hour line, a row of tiles that lead to their pages, the
// goals closest to done as bars of their parts, and how Pantheon itself is doing in one quiet row. Reads only what the
// other pages already worked out (Kairos's checklist and timeline, Ebisu's standing report, Ganesha's goal plan, the
// mission log); sends nothing anywhere.
'use strict';

// The highest Mastery Rank with an insignia in app/img/mastery (its sources.json says the same).
const TODAY_INSIGNIA_HIGHEST = 51;

// The day's resets and rotations on a line of the next 24 hours: a dot for each, its name above or below by turns.
// items: [{ name, to }] (unix ms), soonest first.
function todayTimeline(items, now) {
  const NS = 'http://www.w3.org/2000/svg', W = 600, H = 70, DAY = 86400000;
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
  const x = t => 12 + Math.max(0, Math.min(1, (t - now) / DAY)) * (W - 24);
  const svg = mk('svg', { class: 'today-line', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', role: 'img',
    'aria-label': 'The next 24 hours: ' + (items.length ? items.map(i => i.name + ' ' + kairosIn(i.to, now)).join(', ') : 'no resets') });
  svg.append(mk('line', { class: 'today-line-rail', x1: '12', x2: String(W - 12), y1: '35', y2: '35' }));
  svg.append(mk('circle', { class: 'today-line-now', cx: '12', cy: '35', r: '5' }), mk('text', { class: 'today-line-end', x: String(W - 12), y: '62', 'text-anchor': 'end' }, '24 h'));
  items.forEach((it, i) => {
    const cx = x(it.to);
    svg.append(mk('circle', { class: 'today-line-dot' + (i === 0 ? ' today-line-next' : ''), cx: cx.toFixed(1), cy: '35', r: i === 0 ? '7' : '5' }, null));
    const label = mk('text', { class: 'today-line-label', x: cx.toFixed(1), y: i % 2 ? '62' : '18', 'text-anchor': cx < 60 ? 'start' : cx > W - 60 ? 'end' : 'middle' }, it.name);
    svg.append(label);
  });
  return svg;
}

// A goal's parts as a row of small bars, lit for each part already in hand. tree: PantheonGoals.plan's tree.
function todayParts(tree) {
  const parts = (tree && tree.children) || [];
  if (!parts.length) return null;
  const have = parts.filter(p => !p.missing && !p.building).length;
  return el('div', { class: 'today-parts', role: 'img', 'aria-label': have + ' of ' + parts.length + ' parts in hand' },
    ...parts.map(p => el('i', { class: p.missing ? '' : p.building ? 'building' : 'have', title: (typeof ganeshaName === 'function' ? ganeshaName(p.id) : '') + (p.missing ? ': missing' : p.building ? ': in the Foundry' : ': in hand') })));
}

function renderToday() {
  const s = lastStatus, now = Date.now();
  const again = () => { if (current === 'home') show('home'); };
  const pic = (id, label) => (typeof itemPicture === 'function' && id ? itemPicture(id, 'm', label || '') : null);
  const out = [el('h1', {}, 'Pantheon')];
  // (Plan 52) Disagreements with DE's profile found by the daily check: one line, only when there are any.
  if (typeof deCheckLine === 'function') { const dl = deCheckLine(true); if (dl) out.push(dl); }
  // (Plan 53) In late December and January: your year in review is ready.
  if (typeof yearHomeLine === 'function') { const yl = yearHomeLine(); if (yl) out.push(yl); }

  // ---- What is done today and this week (Kairos), and the daily standing limit (Ebisu) ----
  let list = null, timeline = [];
  if (typeof PantheonKairos !== 'undefined' && typeof kairosState !== 'undefined') {
    if (kairosState === null) loadKairosState().then(again);
    if (kairosWorld === null) loadKairosWorld().then(again);
    if (kairosState) {
      const world = kairosWorld ? kairosWorld.world : null;
      try { list = PantheonKairos.checklist(kairosState, now, world, kairosNightwave(world, now), kairosGame(world, now)); } catch (e) { list = null; }
      try { timeline = PantheonKairos.timeline(world, now).filter(t => t.to > now && t.to - now <= 86400000).sort((a, b) => a.to - b.to); } catch (e) { timeline = []; }
    }
  }
  let standing = null;
  if (account && typeof ebisuReport === 'function') {
    if (typeof ebisuConfig !== 'undefined' && ebisuConfig === null && typeof ebisuLoad === 'function') ebisuLoad().then(again);
    try { const rep = ebisuReport(); if (rep && rep.dailyCap) standing = { cap: rep.dailyCap, left: Math.max(0, rep.relayLeftToday || 0), rep }; } catch (e) { standing = null; }
  }
  // The lead: one sentence on the day.
  const next = timeline[0];
  const lead = list ? (list.left.day ? list.left.day + (list.left.day === 1 ? ' thing' : ' things') + ' left today' : 'Everything on today’s list is done')
    + (next ? '. ' + next.name + ' ' + kairosIn(next.to, now) + '.' : '.') : 'Your Warframe planner: what you own, what to do today, and builds that fit how you play.';
  out.push(el('p', { class: 'lead' }, lead));
  if (!account) out.push(el('p', { role: 'status', 'data-no-account': '1' }, 'No account loaded, so the pages cannot show what you own. Load your account in Muninn.'));

  const C = PantheonCharts;
  const ring = (done, total, label, colour, text) => C.scoreRing(done, total || 1, { label, size: 104, colour, digits: 0, text: text != null ? text : done + '/' + total });
  const ringBox = el('section', { class: 'hero-card today-rings', role: 'group', 'aria-label': 'Done so far' }, el('div', { class: 'hero-kicker' }, 'Done so far'),
    el('div', { class: 'today-ring-row' },
      ...(list ? [ring(list.day.length - list.left.day, list.day.length, 'Done today', 'var(--ok)'),
        ring(list.week.length - list.left.week, list.week.length, 'Done this week', 'var(--info)')] : [el('p', { class: 'dim' }, 'Reading your checklist…')]),
      ...(standing ? [ring(Math.round((1 - standing.left / standing.cap) * 100), 100, 'Standing limit used', 'var(--accent)', Math.round((1 - standing.left / standing.cap) * 100) + '%')] : [])));
  ringBox.addEventListener('click', () => show('kairos'));
  ringBox.classList.add('today-click');
  const resetBox = el('section', { class: 'hero-card today-next today-click', onclick: () => show('kairos') }, el('div', { class: 'hero-kicker' }, 'Next up'),
    next ? el('div', { class: 'hero-num' }, el('b', {}, PantheonKairos.span(next.to - now)), el('span', {}, next.name)) : el('div', { class: 'hero-num hero-none' }, el('b', {}, '—')),
    next ? el('div', { class: 'hero-sub' }, next.detail || '') : el('div', { class: 'hero-sub' }, kairosWorld === false ? 'The world state could not be read.' : 'Reading what is on in the game…'),
    timeline.length ? todayTimeline(timeline, now) : null);
  out.push(el('div', { class: 'hero today-hero' }, ringBox, resetBox));

  // ---- At a glance: tiles that lead to their pages ----
  // valuePic: a small picture before the value (the Mastery Rank insignia); the label stays the plain value.
  const tile = (page, title, value, note, picture, valuePic) => el('button', { class: 'figure today-tile no-names', type: 'button', onclick: () => show(page), 'aria-label': title + ': ' + value + '. Open ' + page },
    picture ? el('span', { class: 'today-tile-pic' }, picture) : null, el('span', { class: 'figure-name' }, title), el('span', { class: 'figure-value' }, valuePic || null, value), note ? el('span', { class: 'figure-note' }, note) : null);
  const tiles = [];
  if (account) {
    // (s57, the owner's choice) The account card shows the glyph the player has chosen in the game, and the
    // Mastery Rank insignia beside the rank (app/img/mastery, from the wiki: tools/data/update_mastery_insignia.py).
    // Without a glyph (an account read before 0.1.22), the Warframe with the most affinity, named as such.
    const mr = account.summary.mr, glyph = account.summary.glyph;
    const frames = account.arsenal.filter(a => a.source === 'Suits').sort((a, b) => (b.xp || 0) - (a.xp || 0));
    const corner = glyph ? pic(glyph, 'Your glyph') : frames[0] ? pic(frames[0].picture || frames[0].type, 'Most played: ' + frames[0].name) : null;
    const insignia = mr != null && mr >= 0 && mr <= TODAY_INSIGNIA_HIGHEST
      ? el('img', { class: 'today-mr', src: '/img/mastery/rank-' + mr + '.png', alt: '', title: 'Mastery Rank ' + mr + (mr > 30 ? ' (Legendary ' + (mr - 30) + ')' : '') }) : null;
    tiles.push(tile('muninn', 'Your account', mr != null ? 'Mastery ' + mr : (currentAccountMeta() || {}).name || 'Imported', account.arsenal.length + ' items', corner, insignia));
  } else tiles.push(tile('muninn', 'Your account', 'Not loaded', 'Load it in Muninn'));
  if (standing) {
    const worth = standing.rep.factions.reduce((t, r) => t + r.stashValue, 0) + standing.rep.flexible.reduce((t, x) => t + x.value, 0);
    tiles.push(tile('ebisu', 'Standing left today', ebisuNumber(standing.left), 'trade-ins worth ' + ebisuNumber(worth)));
  }
  // Goals (Ganesha's plan, in its order).
  let goalPlan = null;
  if (typeof ganeshaGoals !== 'undefined') {
    if (ganeshaGoals === null) { if (typeof loadGaneshaGoals === 'function' && dataStatus && dataStatus.current) loadGaneshaGoals().then(again); }
    else if (gameFiles && gameFiles.ExportRecipes && typeof PantheonGoals !== 'undefined') {
      try {
        if (ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
        // Which goals have no known recipe or shop needs Ganesha's shop list ("Offer marked, fill later").
        if (typeof ganeshaVendors !== 'undefined' && ganeshaVendors === null && typeof loadGaneshaVendors === 'function') loadGaneshaVendors().then(again);
        // ("Read the wiki lines too") Gear the Market sells built is a purchase in credits: the wiki's lines say which.
        if (typeof ganeshaAcqFile !== 'undefined' && ganeshaAcqFile === null && typeof loadGaneshaAcquisition === 'function') loadGaneshaAcquisition().then(again);
        const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
        // (BH2-003) The same "gathered" as Ganesha, so Home and Ganesha count a goal alike.
        goalPlan = PantheonGoals.plan(ganeshaGoals.filter(g => !g.done), ganeshaIndex, account, { gathered: typeof ganeshaGathered === 'function' ? ganeshaGathered : undefined, masteryOf, bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined });
      } catch (e) { goalPlan = null; }
    }
    const open = (ganeshaGoals || []).filter(g => !g.done);
    if (ganeshaGoals) tiles.push(tile('ganesha', 'Goals', open.length ? String(open.length) : 'None yet', open.length ? (goalPlan ? goalPlan.goals.filter(g => g.ready).length + ' ready to build or buy' : 'see what they take') : 'Set one to see what it takes'));
  }
  const last = accountMissions && accountMissions[0];
  if (last) {
    let place = '', kind = '';
    try { place = missionPlace(last) || ''; kind = missionTypeLabel(last.missionType) || ''; } catch (e) { /* the game data is not loaded yet */ }
    tiles.push(tile('lachesis', 'Last mission', place || kind || 'A mission', [place ? kind : '', last.outcome || 'not finished', last.endedAt ? formatLocal(last.endedAt) : ''].filter(Boolean).join(' · ')));
  }
  out.push(el('h2', {}, 'At a glance'), el('div', { class: 'figures today-tiles' }, ...tiles));

  // ---- The goals closest to done: fewest things left first ----
  if (goalPlan && goalPlan.goals.length) {
    // A goal with no known recipe or shop is not "close": it has one thing to get but no known way. Said once instead.
    const noWay = g => typeof ganeshaUnknownGoal === 'function' && ganeshaUnknownGoal(g);
    const unknownN = goalPlan.goals.filter(noWay).length;
    const close = goalPlan.goals.filter(g => g.tree && !g.done && !noWay(g)).slice().sort((a, b) => (b.ready - a.ready) || (a.missing.length - b.missing.length)).slice(0, 4);
    if (close.length) out.push(el('h2', {}, 'Closest goals'), el('div', { class: 'today-goals' }, ...close.map(g => el('button', { class: 'figure today-goal no-names', type: 'button', onclick: () => show('ganesha'), 'aria-label': (typeof ganeshaName === 'function' ? ganeshaName(g.goal.item) : 'Goal') + ': ' + ganeshaHeadline(g) },
      el('span', { class: 'today-tile-pic' }, pic(g.goal.item, '')), el('span', { class: 'today-goal-text' }, el('span', { class: 'figure-value' }, typeof ganeshaName === 'function' ? ganeshaName(g.goal.item) : 'Goal'),
        el('span', { class: 'figure-note' }, ganeshaHeadline(g)), todayParts(g.tree))))));
    if (unknownN) {
      if (!close.length) out.push(el('h2', {}, 'Closest goals'));
      out.push(el('p', { class: 'dim', 'data-goal-unknown': String(unknownN) }, ganeshaUnknownNote(unknownN) + ': ' + (unknownN === 1 ? 'it is' : 'they are') + ' not counted here.'));
    }
  }

  // ---- How Pantheon is doing, in one quiet row ----
  const dot = (ok, words, title) => el('span', { class: 'today-state', 'data-ok': ok ? '1' : '0', title: title || '' }, words);
  out.push(el('div', { class: 'today-states', role: 'group', 'aria-label': 'How Pantheon is doing' },
    dot(!!s, s ? 'Helper connected' : 'Helper not connected', s ? 'Started ' + formatLocal(s.startedAt) : 'Start Pantheon with Start-Pantheon.cmd'),
    dot(!!(s && s.worldOk), s && s.worldOk ? 'World state read' : 'World state not read', s ? (s.worldOk ? 'From ' + formatLocal(s.worldAt) : (s.problem || 'no answer')) : ''),
    dot(!!(dataStatus && dataStatus.current), 'Game data: ' + dataSummary().value, dataSummary().note),
    dot(!!account, account ? 'Account read' : 'No account', account ? 'Imported ' + formatLocal((currentAccountMeta() || {}).importedAt) : 'Open Muninn'),
    el('span', { class: 'today-state today-version' }, 'Pantheon ' + (s ? s.version : '-') + (s && s.gameBuild ? ' · game ' + s.gameBuild : ''))));
  return out;
}
