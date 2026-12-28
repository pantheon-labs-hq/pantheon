// Hermes: where Pantheon's data comes from. A read-only page: every source, what it gives, how fresh it is.
// Uses the page's shared helpers and data from main.js (el, api, formatLocal, dataStatus, catalogue, dropIndex,
// account). The written index is docs/reference/data-sources.md.
'use strict';

let hermesWiki = null;     // /data/wiki/sources.json; null = not asked yet, false = being read or not there
let hermesStatus = null;   // /api/status; null = not asked yet, false = being read or failed
let hermesKinds = null;    // (update readiness 2) /api/eelog/kinds; null = not asked yet, false = failed
async function loadHermes() {
  hermesWiki = false; hermesStatus = false;
  try { const a = await fetch('/data/wiki/sources.json'); if (a.ok) hermesWiki = await a.json(); } catch (e) { hermesWiki = false; }
  try { hermesStatus = await api('/api/status'); } catch (e) { hermesStatus = false; }
  try { hermesKinds = await api('/api/eelog/kinds'); } catch (e) { hermesKinds = false; }
  hermesKindsRetry.tries = 0;
  if (hermesKinds && hermesKinds.counting) hermesKindsAgain();
}
// (0.1.89, line kinds off the reading's path) The helper counts the log's kinds of line at a quiet moment, or when this
// page asks; it answers at once ("counting": the last table counted, or none yet, 202) and the page asks again every
// 2 s while it counts, at most 10 times, and only while Hermes is shown.
const hermesKindsRetry = { waitMs: 2000, max: 10, tries: 0, timer: null };
function hermesShown() { return typeof current !== 'undefined' && current === 'hermes'; }
function hermesKindsAgain() {
  if (hermesKindsRetry.timer || hermesKindsRetry.tries >= hermesKindsRetry.max) return;
  hermesKindsRetry.tries++;
  hermesKindsRetry.timer = setTimeout(async () => {
    hermesKindsRetry.timer = null;
    if (!hermesShown()) return;
    try { hermesKinds = await api('/api/eelog/kinds'); } catch (e) { hermesKinds = false; }
    hermesRedraw();
    if (hermesKinds && hermesKinds.counting) hermesKindsAgain();
  }, hermesKindsRetry.waitMs);
}
// (2026-12-18, update readiness 2) The kinds of line the game's log writes: those new on the newest game version and
// those no reader of Pantheon's looks for (app/js/engine/linekinds.js). Counted after Pantheon reads EE.log, at a quiet
// moment or when this page asks.
function hermesKindsBox() {
  const k = hermesKinds;
  const body = [];
  const counted = !!(k && k.doc && k.doc.kinds && Object.keys(k.doc.kinds).length);
  if (!k) body.push(el('p', { class: 'dim' }, k === false ? 'Could not ask the helper.' : 'Looking…'));
  else if (k.counting && !counted) body.push(el('p', { class: 'dim', 'data-kinds-counting': '' }, 'Counting the kinds of line in the game\u2019s log…'));
  else if (k.setting !== 'on' && !(k.doc && k.doc.kinds && Object.keys(k.doc.kinds).length)) body.push(el('p', { class: 'dim' }, 'Reading the game\'s log is off (Muninn). When it is on, the kinds of line it holds are counted here.'));
  else if (typeof PantheonLineKinds !== 'undefined') {
    const s = PantheonLineKinds.summary(k.doc, { limit: 30 });
    if (k.counting) body.push(el('p', { class: 'dim', 'data-kinds-counting': '' }, 'Counting the newest lines…'));
    const row = x => el('li', { 'data-kind': x.key }, el('b', {}, x.key), ' ', el('span', { class: 'dim' }, '× ' + x.count.toLocaleString(PantheonFormat.locale()) + (x.known ? ', read by Pantheon' : ', not read')),
      x.sample && x.sample !== x.key ? el('div', { class: 'dim' }, el('code', {}, x.sample)) : null);
    body.push(el('p', { 'data-kinds-line': String(s.freshCount) }, s.line));
    if (s.fresh.length) body.push(el('h4', {}, 'New on game version ' + s.build), el('ul', {}, ...s.fresh.map(row)));
    if (s.unknownTop.length) body.push(plainDetails('hermes.kinds.unknown', 'Kinds no reader looks for (' + s.unknown + ')', el('ul', {}, ...s.unknownTop.map(row))));
    const again = el('button', { class: 'btn btn-quiet', type: 'button' }, 'Start counting again');
    again.addEventListener('click', async () => { again.disabled = true; try { await api('/api/eelog/kinds/clear', { method: 'POST' }); } catch (e) { /* the next look shows it */ } hermesKinds = null; loadHermes().then(hermesRedraw); });
    if (s.total) body.push(el('div', { class: 'row-actions' }, again));
  }
  // Raw lines of the game's log are for whoever repairs its reading: folded.
  return el('section', { class: 'section', 'data-hermes-kinds': '' }, el('h2', {}, 'Log lines after an update'), plainDetails('hermes.kinds', 'What the game\'s log holds, and which lines Pantheon reads', ...body,
    el('p', { class: 'dim' }, 'A kind is a line\'s first words with numbers, ids and game paths taken out. Player names are taken out too, and chat lines keep no example. "Read by Pantheon" means one of its readers looks for those words; a line read some other way can still show as not read. Kept on this PC only.')));
}
function hermesRedraw() { if (typeof current !== 'undefined' && current === 'hermes') { const main = document.getElementById('main'); swapMain(main, renderHermes(), 'hermes'); } }
function hermesAge(ms) {
  if (!ms) return 'not known';
  const days = Math.floor((Date.now() - Number(ms)) / 86400000);
  return formatLocal(Number(ms)) + (days >= 1 ? ' (' + days + ' day' + PantheonFormat.s(days) + ' ago)' : ' (today)');
}
// What each shipped wiki table is for.
const HERMES_TABLES = {
  'damage-types': ['Damage types', 'Which damage each health class resists or is weak to (Hephaestus, Mímir).'],
  'enemies': ['Enemies', 'Enemy health, shields, armour and factions (targets in Hephaestus, Mímir).'],
  'weapon-attacks': ['Weapon attacks', 'Which damage belongs to which attack of a weapon (Hephaestus).'],
  'weapon-slots': ['Weapon slots', 'Each weapon\'s own slot polarities, class and punch through (Hephaestus).'],
  'arcanes': ['Arcanes', 'What gear each arcane goes on: Warframe, primary, secondary, melee, Operator, Amp and so on (Hephaestus, Omoikane).'],
  'frame-slots': ['Warframe slots', 'Each Warframe\'s own aura, Exilus and mod-slot polarities (Omoikane\'s Warframe planner).'],
  'vendors': ['Shops and vendors', 'What syndicates and vendors sell, for what, at which rank (Ganesha).'],
  'market': ['Market prices', 'Credits for a blueprint and platinum for the built thing in the Market (Ganesha).'],
  'research': ['Clan dojo research', 'Which dojo lab researches a thing, and what comes before it (Ganesha).'],
  'abilities': ['Warframe abilities', 'Every ability\'s numbers per rank, and each frame\'s abilities and passive (Mímir).'],
  // (s57) The tables added after this list was written, named so the page shows no file names.
  'gear': ['Companions and other gear', 'Companions\' polarities and attacks, and other gear the export says little about (Hephaestus).'],
  'mod-incompatible': ['Mods that cannot go together', 'Which mods the game refuses to fit beside each other, such as two augments for one ability (Hephaestus).'],
  'stances': ['Stances', 'Each stance\'s combos, their damage and hits (Hephaestus, Omoikane\'s weapon planner).'],
  'weapon-extras': ['Weapon spread and class', 'Each gun\'s spread and its class, for pellets in a crowd (Omoikane\'s weapon planner).'],
  'weapon-melee': ['Melee weapons', 'Each melee weapon\'s reach, heavy attack, slam and follow-through (Hephaestus, Omoikane).'],
  'weapon-rates': ['Charge times', 'How long a charged weapon takes to charge, and which attack charges (Hephaestus).'],
  'weapon-traits': ['Weapon unique traits', 'What a weapon does of its own, shown as its Unique Trait on the mod screen: the game\'s words where they were read in the game, else the wiki\'s (Hephaestus).'],
  'nightwave-acts': ['Nightwave acts', 'What each Nightwave act asks for and the standing it gives (Kairos).'],
  'nightwave-acts-names': ['Nightwave act names', 'The names, words and targets of Nightwave acts, from the game\'s own files (Kairos).'],
  'helminth-feed': ['Helminth feeding', 'Which secretion each resource gives the Helminth, and how much (Kairos, Helminth).'],
  'condition-overload': ['Condition Overload', 'How bonuses for each status on an enemy count, attack by attack (Hephaestus).'],
  'conclave': ['Conclave mods', 'Which mods belong to the Conclave, so they stay out of builds (Hephaestus).'],
  'calendar': ['1999 calendar', 'The words of the 1999 calendar\'s tasks, prizes and Overrides (Kairos).'],
  'railjack': ['Railjack parts', 'Railjack numbers the export says little about (Hephaestus, Railjack).'],
  'unlocks': ['What opens what', 'Which quest opens which part of the game (Lugh, Kairos).'],
  'modular': ['Kitgun and Zaw parts', 'What each Kitgun chamber, grip and loader and each Zaw strike, grip and link gives, so a Kitgun or Zaw of yours gets its numbers (Hephaestus).']
};

// Which wiki rows a newer kept patch note changed a number on (PantheonNews.staleWiki). Filled once Huginn's reads
// of the kept releases and the wiki tables are in; the tables' dates come from sources.json (byTable).
function hermesStaleBox(byTable) {
  const box = el('section', { class: 'section' }, el('h2', {}, 'Possibly out of date'), el('p', { class: 'dim' }, 'Comparing the kept patch notes with the wiki tables…'));
  if (typeof huginnReads !== 'function') { box.replaceChildren(); return box; }
  const plainId = id => PantheonCodex.idOf(id);
  Promise.all([huginnReads(), loadWiki()]).then(([reads, w]) => {
    const head = [el('h2', {}, 'Possibly out of date')];
    if (!reads) { box.replaceChildren(...head, el('p', { class: 'dim' }, 'No patch notes kept yet (Huginn reads them), so nothing to compare.')); return; }
    const at = k => (byTable.get(k) || {}).readAt || 0;
    const ab = (w && w.abilities) || {};
    // The abilities table holds abilities and passives, not a frame's own armour or health (those come from DE's
    // export); the weapon-attacks table holds how damage is split between attacks, not fire rate, magazine or
    // critical numbers (also from the export).
    const damageStat = PantheonNews.damageStat;
    const tables = [
      { key: 'abilities', name: 'Warframe abilities', readAt: at('abilities'), match: c => c.ability && ab.abilities && ab.abilities[c.ability] ? c.ability + ' (' + c.name + ')' : (c.category === 'Warframe' && !c.ability && /passive/i.test(c.stat || '') && ab.frames && ab.frames[c.name] ? c.name + ' passive' : null) },
      { key: 'weapon-attacks', name: 'Weapon attacks', readAt: at('weapon-attacks'), match: c => w.weaponAttacks && w.weaponAttacks[plainId(c.id)] && damageStat(c.stat) ? c.name : null },
      { key: 'weapon-slots', name: 'Weapon slots', readAt: at('weapon-slots'), match: c => w.weaponSlots && w.weaponSlots[plainId(c.id)] && /slot|polarit|punch|exilus/i.test(c.stat || '') ? c.name : null },
      { key: 'enemies', name: 'Enemies', readAt: at('enemies'), match: c => /^Enemy/.test(c.category || '') && w.enemies && w.enemies[c.name] ? c.name : null }
    ].filter(t => t.readAt);
    const stale = PantheonNews.staleWiki(reads, tables);
    const out = head.concat(el('p', { class: 'dim' }, 'Numbers that DE\'s patch notes say changed after a wiki table was read, on something that table holds. Pantheon may still use the old number there until a developer refreshes the table.'));
    out.push(el('p', { class: 'dim' }, 'What this cannot see: wiki editors often catch up days after a patch, so a table read soon after one may still hold the old numbers without a warning here; and only the kept patch notes are compared (Huginn keeps about six months), so a table older than those may be out of date unnoticed. Changes worded without numbers, such as a new polarity, are not seen either.'));
    if (!stale.length) out.push(el('p', {}, 'None: no kept patch note newer than a table changes a number on it.'));
    for (const t of stale) {
      const list = el('ul', {}, ...t.rows.slice(0, 30).map(r => el('li', {}, el('strong', {}, r.label), ': ' + r.changes.slice(0, 4).map(c => PantheonNews.changeText(c)).join('; ') + (r.changes.length > 4 ? '; …' : ''),
        el('span', { class: 'dim' }, ' (' + r.releases.map(x => x.key).join(', ') + ')'))));
      out.push(el('h3', {}, t.name + ' (read ' + formatLocal(t.readAt) + '): ' + t.rows.length), list);
      if (t.rows.length > 30) out.push(el('p', { class: 'dim' }, '…and ' + (t.rows.length - 30) + ' more.'));
    }
    box.replaceChildren(...out);
  }).catch(() => box.replaceChildren(el('h2', {}, 'Possibly out of date'), el('p', { class: 'dim' }, 'Couldn\'t compare the patch notes.')));
  return box;
}

function renderHermes() {
  const parts = [el('h1', {}, 'Hermes'), el('p', { class: 'lead' }, 'Where Pantheon\'s data comes from, and how fresh it is.')];
  if (hermesWiki === null) { loadHermes().then(hermesRedraw); parts.push(el('p', { class: 'dim' }, 'Looking at the sources…')); return parts; }
  // (Redesign, s57) Each source is a card: its name, a pill for its state (green read or on, red not read, grey off or
  // elsewhere), what it gives, and how fresh it is, with an age chip for a date (green under 30 days, amber under 90,
  // red older). Every state is also counted for the summary at the top.
  const tally = { good: 0, bad: 0, quiet: 0 };
  const stateKind = s => /^not read(?! yet)|^not loaded|^not downloaded|couldn|fail/i.test(s) ? 'bad' : /^(read|loaded|on\b|shipped|older posts|\d+ (files|entries))/i.test(s) ? 'good' : 'quiet';
  const row = (t, name, gives, state, fresh, readAt) => {
    const k = stateKind(String(state)); tally[k]++;
    const days = readAt ? Math.floor((Date.now() - Number(readAt)) / 86400000) : null;
    // What was not read comes first: it is what a visit here is for.
    t[k === 'bad' ? 'prepend' : 'append'](el('section', { class: 'figure cov-card hm-src hm-' + k },
      el('div', { class: 'figure-name' }, name),
      el('div', { class: 'world-chips' }, el('span', { class: 'th-pill ' + (k === 'good' ? 'th-fine' : k === 'bad' ? 'th-bad' : 'nr-out') }, String(state)),
        days != null ? el('span', { class: 'world-task hm-age ' + (days < 30 ? 'hm-new' : days < 90 ? 'hm-mid' : 'hm-old') }, days < 1 ? 'today' : days + PantheonFormat.word(days, ' day old', ' days old')) : null),
      el('div', { class: 'figure-note' }, gives),
      el('div', { class: 'figure-note dim' }, fresh)));
  };
  const head = () => el('div', { class: 'cov-cards hm-cards' });

  // ---------- The game's own data ----------
  const t1 = head();
  const d = typeof dataStatus !== 'undefined' ? dataStatus : null;
  const files = (d && d.files) || [];
  const okFiles = files.filter(f => f.ok && !/^(Drops|DeDrops)$/.test(f.key));
  row(t1, 'The game\'s public export (Digital Extremes)', 'Every item, mod, arcane, recipe, quest and star chart node, with its game id. The base of everything else.',
    d && d.current ? okFiles.length + ' files read' : 'not downloaded yet', (d && d.current ? 'Game version ' + String(d.current.buildLabel || d.current.build).split('/')[0] + '. ' : '') + (d && d.current && d.current.downloadedAt ? hermesAge(d.current.downloadedAt) : 'See Mímir.'), d && d.current ? d.current.downloadedAt : null);
  const has = k => files.some(f => f.key === k && f.ok);
  row(t1, 'Drop tables (community list)', 'What the syndicates offer, and where things drop when the official page below isn\'t there (Mímir, Ganesha).', has('Drops') ? 'read' : 'not read', 'with the game data');
  row(t1, 'Drop tables (Digital Extremes\' own page)', 'Where things drop and how often, from the game\'s maker: missions, relics, bounties, enemies (Mímir, Ganesha), and the check of your rewards (Lachesis).', has('DeDrops') ? 'read' : 'not read', 'with the game data');
  const st = hermesStatus || null;
  row(t1, 'Live game info (world state, Digital Extremes)', 'What is live right now: the game version, Baro Ki\'Teer\'s visit and stock (Ganesha), timers.', st ? (st.worldOk ? 'read' + (st.worldSource === 'file' ? ' from a file' : '') : 'not read' + (st.problem ? ': ' + st.problem : '')) : 'not known', st && st.worldAt ? hermesAge(st.worldAt) : 'not known');
  // s47: the arbitration and Steel Path incursion schedules (the header's tabs), from the community site browse.wf.
  const sched = typeof worldTabsState !== 'undefined' && worldTabsState.schedule ? worldTabsState.schedule : null;
  const schedAt = sched && sched.fetchedAt ? Math.min(sched.fetchedAt.arbitrations || 0, sched.fetchedAt.incursions || 0) : 0;
  row(t1, 'Arbitration and Steel Path incursion schedules (browse.wf)', 'Which arbitration is on each hour and which six incursions each day (the tabs at the top right). The game\'s own live info has neither. A community site; two plain files, read once a week, nothing about you is sent.',
    !sched ? 'not known' : sched.problem ? 'not read: ' + sched.problem : schedAt ? 'read' : 'not read yet', schedAt ? hermesAge(schedAt) : 'once a week');
  // s48: the live extras (invasion mission types, bounties), off until the player switches them on.
  const liveOn = typeof userSettings !== 'undefined' && userSettings && userSettings.liveExtras === 'on';
  const live = typeof worldTabsState !== 'undefined' ? worldTabsState.extras : null;
  row(t1, 'Invasion missions and bounties (browse.wf\'s live service)', 'Which two missions each side of an invasion asks for, and the Zariman, Cavia and Hex bounties (the Invasions and Syndicate tabs at the top right). Off unless you switch it on in one of those tabs; then Pantheon asks that service every ten minutes. Nothing about you is sent.',
    !liveOn ? 'off' : live && live.problem ? 'not read: ' + live.problem : live ? 'read' : 'not read yet', liveOn && live && live.fetchedAt && live.fetchedAt.invasions ? hermesAge(live.fetchedAt.invasions) : 'every ten minutes when on');
  // s48: how good each arbitration's place is (tier S to F), a list that ships with Pantheon.
  row(t1, 'Arbitration tier list (the Arbitration Goons, arbi.guide, by way of browse.wf)', 'The "tier S" to "tier F" beside an arbitration: how good its place is for farming, by a community group that studies arbitrations. S is best; a place not on their list is F. The list is part of Pantheon, so nothing is asked for.',
    'shipped with Pantheon', 'read 2026-11-27');
  // s47: the invigoration lookup (Kairos's Helminth tab since 2026-12-18), off until the player switches it on.
  const invOn = typeof userSettings !== 'undefined' && userSettings && userSettings.invigorationLookup === 'on';
  row(t1, 'Predicted invigorations (browse.wf\'s server)', 'Which three Warframes the Helminth will offer next, with their buffs (Kairos, on its Helminth tab). A community site works it out from your in-game name and the three Warframes offered before: those are sent when you press the button, nothing else.',
    invOn ? 'on' : 'off (your choice, in Kairos\'s Helminth tab)', invOn ? 'when you ask, once a week' : 'never while off');
  // Huginn's sources (plan 19): state from /api/news when Huginn has been opened, else the plain list.
  const news = typeof huginnData !== 'undefined' && huginnData && huginnData.status ? huginnData.status : null;
  const feedRow = (key, name, gives) => {
    const f = news ? (news.feeds || []).find(x => x.key === key) : null;
    row(t1, name, gives, !news ? 'see News' : f && f.problem ? f.problem : f && f.checkedAt ? 'read' : 'not read yet', f && f.checkedAt ? hermesAge(f.checkedAt) : 'see News');
  };
  feedRow('pc-notes', 'Forum: PC Update Notes (Digital Extremes)', 'Every update and hotfix, the whole post (Huginn).');
  feedRow('workshop', 'Forum: Developer Workshops (Digital Extremes)', 'Reworks and system changes explained before they ship (Huginn).');
  feedRow('announcements', 'Forum: Announcements (Digital Extremes)', 'Events, operations, maintenance and upcoming changes, with their dates (Huginn; posts not about the game are left out).');
  feedRow('site-notes', 'warframe.com: Patch Notes (Digital Extremes)', 'DE\'s own copy of every PC update and hotfix note (Huginn).');
  feedRow('steam', 'Steam: Warframe announcements (Digital Extremes, through Steam\'s public news list)', 'Events, Prime Access, devstreams and update announcements (Huginn; a post the forum also gave shows once).');
  row(t1, 'In-game news (live game info)', 'The news list the game shows, with links and dates (Huginn). Read from the live game info above; no request of its own.', 'see News', 'with the live game info');
  row(t1, 'Wayback Machine (Internet Archive)', 'Saved copies of older forum posts, read once (Huginn). A third party; each such post is marked as a saved copy.',
    news && news.backfill ? 'older posts: ' + news.backfill.kept + ' saved' + (news.backfill.phase === 'done' ? '' : ' so far') : 'see News', news && news.backfill && news.backfill.finishedAt ? hermesAge(news.backfill.finishedAt) : 'once');
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'The game\'s own data'), t1,
    el('p', { class: 'dim' }, 'Downloaded by the helper from Digital Extremes\' public servers. Mímir shows each file and updates them.')));
  parts.push(hermesKindsBox());

  // ---------- Wiki tables shipped with Pantheon ----------
  const t2 = head();
  const byTable = new Map();
  for (const s of (hermesWiki && hermesWiki.sources) || []) {
    // A table read from several wiki pages is as old as its oldest page.
    const g = byTable.get(s.table) || { entries: 0, readAt: Infinity, parts: 0 };
    g.entries += Number(s.entries) || 0; g.readAt = Math.min(g.readAt, Number(s.readAt) || 0); g.parts++;
    byTable.set(s.table, g);
  }
  for (const [key, g] of byTable) {
    const about = HERMES_TABLES[key] || [key, ''];
    row(t2, about[0], about[1], g.entries.toLocaleString(PantheonFormat.locale()) + ' entries' + (g.parts > 1 ? ' from ' + g.parts + ' wiki pages' : ''), hermesAge(g.readAt), g.readAt);
  }
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Tables from the WARFRAME Wiki'), byTable.size ? t2 : el('p', { class: 'dim' }, 'The list of wiki tables could not be read.'),
    el('p', { class: 'dim' }, 'Facts the game\'s export does not carry. Pantheon ships with a copy of each and never contacts the wiki while it runs, so each is as old as its date. A developer refreshes them. Content: WARFRAME Wiki, CC BY-NC-SA 3.0.')));

  // ---------- Wiki rows the patch notes may have changed (Huginn N-D) ----------
  parts.push(hermesStaleBox(byTable));

  // ---------- Your account ----------
  const t3 = head();
  const acct = typeof account !== 'undefined' ? account : null;
  row(t3, 'Your account', 'What you own, your ranks, standing, mastery, quests and star chart (Muninn, Norns, Lugh, Ganesha, Hephaestus).',
    acct ? 'loaded: Mastery Rank ' + (acct.summary && acct.summary.mr != null ? acct.summary.mr : '?') + ', ' + (acct.arsenal || []).length + ' pieces of gear' : 'not loaded', 'see Inventory');
  row(t3, 'The game\'s log file (EE.log)', 'Missions you played, what they gave, what you used (Lachesis). Optional; turned on in Muninn.', 'see Inventory', 'as you play');
  row(t3, 'Labelled pictures (the trainer)', 'Numbers read from your screenshots of the Arsenal, the upgrade screen and the Simulacrum (Kata and the hit check in Hephaestus).', 'see the trainer', 'when you take them');
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Your own data'), t3,
    el('p', { class: 'dim' }, 'Your account can come from several places (AlecaFrame\'s saved file, Digital Extremes\' public profile, the game\'s log, a file you import); Muninn shows which one each value came from. Nothing of yours leaves this PC.')));
  // (Plan 52) The check against DE's public profile (read every two hours after play): what differs, filled, and disagrees.
  if (typeof deCheckBox === 'function') parts.push(deCheckBox());

  // (Redesign, s57) The sources at a glance, at the top: how many are read, off or elsewhere, and not read.
  const all = tally.good + tally.bad + tally.quiet;
  // (Plan 56) The sources at a glance, for the assistant's card of this page.
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('hermes', { numbers: [{ what: 'Sources read', value: tally.good }, { what: 'Off, or shown elsewhere', value: tally.quiet }, { what: 'Not read', value: tally.bad }] });
  parts.splice(2, 0, el('div', { class: 'ebisu-left mm-data' },
    typeof PantheonCharts !== 'undefined' && all ? PantheonCharts.scoreRing(tally.good, all, { size: 72, text: tally.good + '/' + all, label: 'sources read', colour: tally.bad ? 'var(--wait)' : 'var(--ok)' }) : null,
    el('div', { class: 'figures' },
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Read'), el('div', { class: 'figure-value' }, String(tally.good))),
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Off, or shown elsewhere'), el('div', { class: 'figure-value' }, String(tally.quiet))),
      el('div', { class: 'figure' + (tally.bad ? ' cov-gap' : '') }, el('div', { class: 'figure-name' }, 'Not read'), el('div', { class: 'figure-value' + (tally.bad ? ' bad' : '') }, String(tally.bad))))));
  parts.push(el('p', { class: 'dim', 'aria-description': 'The full index, with which part of Pantheon reads each source and how they are joined, is docs/reference/data-sources.md.' }, 'Pantheon never reads the game\'s memory or touches the game.'));
  // Plan 22 (s48): the three kinds of source under sub-tabs (the open one is remembered); the rest stays as it was.
  if (typeof subTabs === 'function') {
    const TAB = { 'The game\'s own data': 'game', 'Log lines after an update': 'game', 'Possibly out of date': 'wiki', 'Tables from the WARFRAME Wiki': 'wiki', 'Your own data': 'yours', 'Checked against DE\'s profile': 'yours' };
    const head = [], tail = [], groups = { game: [], wiki: [], yours: [] };
    let seen = false;
    for (const x of parts) { const h = x && x.tagName === 'SECTION' ? x.querySelector('h2') : null, g = h && TAB[h.textContent]; if (g) { groups[g].push(x); seen = true; } else (seen ? tail : head).push(x); }
    if (seen) {
      const or = g => () => (groups[g].length ? groups[g] : [el('p', { class: 'dim' }, 'Nothing to show here yet.')]);
      parts.length = 0;
      parts.push(...head, subTabs('hermes', [{ id: 'game', label: 'The game', draw: or('game') }, { id: 'wiki', label: 'Wiki tables', draw: or('wiki') }, { id: 'yours', label: 'Your data', draw: or('yours') }]), ...tail);
    }
  }
  return parts;
}

// (Plan 56) Hermes's context card for the assistant (app/js/engine/page-context.js).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('hermes', () => {
  const d = typeof dataStatus !== 'undefined' ? dataStatus : null;
  return { title: 'Hermes (where the data comes from)', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('hermes') : '', numbers: d && d.current ? [{ what: 'Game version', value: String(d.current.buildLabel || d.current.build || '').split('/')[0] }] : [] };
});
