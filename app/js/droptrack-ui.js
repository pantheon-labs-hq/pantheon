// How your farming has gone, on the page (2026-12-25): the Drops tab of Ganesha (each thing your goals still need) and
// "Your runs for it" on an item's page (Mimir). The figures are engine/droptrack.js's, from the saved missions
// (accountMissions) and the drop tables (dropIndex), both read already for other pages. It asks the helper for nothing,
// keeps nothing of its own and sends nothing. Uses main.js (el, catalogueById, accountMissions, dropIndex, auditNodeOf,
// itemPageName, plainDetails, formatLocal) and ganesha.js (ganeshaName).
// A drop is never "due": the words here must not say or hint that runs without it bring it closer.
'use strict';

let dropTrackRuns = null, dropTrackRunsOf = null;   // the missions sorted by place and relic, and what they were sorted from
function dropTrackIndex() {
  const list = typeof accountMissions !== 'undefined' && Array.isArray(accountMissions) ? accountMissions : [];
  const cat = typeof catalogueById !== 'undefined' ? catalogueById : null, had = dropTrackRunsOf;
  if (!had || had.list !== list || had.n !== list.length || had.cat !== cat) {
    dropTrackRuns = PantheonDropTrack.indexRuns(list, { nameOf: id => ganeshaName(id), nodeOf: auditNodeOf });
    dropTrackRunsOf = { list, n: list.length, cat };
  }
  return dropTrackRuns;
}
function dropTrackSources(name) { return typeof dropIndex !== 'undefined' && dropIndex ? PantheonDrops.sourcesFor(dropIndex, PantheonDropTrack.tableName(name)) : []; }
function dropTrackOf(id, name) { return PantheonDropTrack.track({ id, name }, dropTrackSources(name), dropTrackIndex()); }

function dropTrackCount(n, one, many) { return n.toLocaleString(PantheonFormat.locale()) + ' ' + PantheonFormat.word(n, one, many); }
function dropTrackChances(p) {
  const pct = v => (Math.round(v * 100) / 100) + '%';
  return Object.keys(p.chances).sort().map(k => (k ? 'rotation ' + k + ' ' : '') + pct(p.chances[k])).join(', ');
}
// The words for one thing's farming: the lines under its name, plain first, the rest for "How we worked it out".
function dropTrackLines(t) {
  const T = PantheonDropTrack, out = [];
  out.push(el('p', {}, dropTrackCount(t.runs, 'run', 'runs') + (t.tries !== t.runs ? ' with ' + dropTrackCount(t.tries, 'try', 'tries') + ' at it' : '') + '. ' +
    (t.got ? 'It came in ' + (t.gotRuns === 1 ? 'once' : t.gotRuns + ' times') + (t.got > t.gotRuns ? ' (' + t.got.toLocaleString(PantheonFormat.locale()) + ' in all)' : '') + ', last on ' + formatLocal(t.lastAt) + '.'
      : t.unknown >= t.runs ? 'Pantheon doesn\'t know if it dropped.' : 'It has not come in' + (t.unknown ? ', as far as Pantheon could check.' : '.'))));
  if (t.got && t.since) out.push(el('p', { class: 'dim' }, t.since.runs ? 'Since then: ' + dropTrackCount(t.since.runs, 'run', 'runs') + '. The chance of another in that many: ' + T.percent(t.since.chance) + '.' : 'No runs since then.'));
  if (t.unknown && t.unknown < t.runs) out.push(el('p', { class: 'dim' }, 'For ' + dropTrackCount(t.unknown, 'run', 'runs') + ' Pantheon doesn\'t know if it dropped: your inventory was not read after.'));
  if (t.next) out.push(el('p', {}, 'Each run' + (t.next.kind === 'Relic' ? ' with ' : ' at ') + t.next.where + ': ' + T.percent(t.next.chance) + '. From now, half of players get it within ' +
    dropTrackCount(t.next.half, 'run', 'runs') + ', and 9 in 10 within ' + t.next.most.toLocaleString(PantheonFormat.locale()) + '.'));
  return out;
}
function dropTrackMeter(t) {
  const words = PantheonDropTrack.percent(t.chance);
  return el('div', { class: 'drop-track-now' }, el('b', { class: 'figure-value' }, words), ' ', el('span', { class: 'dim' }, 'chance of at least one in this many tries'),
    el('div', { class: 'meter', role: 'img', 'aria-label': words + ' chance of at least one in this many tries' }, el('i', { style: 'width:' + (t.chance * 100).toFixed(1) + '%' })));
}
function dropTrackPlaces(t) {
  const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Where'), el('th', {}, 'Chance a try'), el('th', {}, 'Runs'), el('th', {}, 'Tries'), el('th', {}, 'Last')));
  for (const p of t.places) table.append(el('tr', {}, el('td', {}, p.where), el('td', {}, dropTrackChances(p)), el('td', {}, String(p.runs)), el('td', {}, String(p.tries)), el('td', { class: 'dim' }, p.lastAt ? formatLocal(p.lastAt) : '')));
  return el('div', { class: 'table-wrap' }, table);
}
function dropTrackLeftOut(t) {
  const lines = t.skipped.map(s => dropTrackCount(s.runs, 'run', 'runs') + ' not counted: ' + s.text + '.');
  if (t.notCounted.length) lines.push('Also comes from ' + t.notCounted.join(', ') + ': Pantheon can\'t count those tries.');
  return lines.length ? el('ul', { class: 'dim' }, ...lines.map(l => el('li', {}, l))) : null;
}
function dropTrackHow() {
  return [el('p', { class: 'dim' }, 'Every run is its own chance. Runs without a drop don\'t bring it closer, and a drop doesn\'t push the next one away.'),
    el('p', { class: 'dim' }, 'The chance is worked out from the published drop tables as they are today: 1 minus the chance that every try missed. Drop tables may have been different for older runs.'),
    el('p', { class: 'dim' }, 'The game\'s log has no line for most drops. Pantheon sees that something came in by comparing your inventory before and after a mission, so it needs an inventory check on both sides. If you bought or traded for the thing in between, it counts as come in. For a relic you opened, the log names your own reward, and that is used when there was no check.'),
    el('p', { class: 'dim' }, 'Counted: finished missions whose own rewards list it, Spy by the vaults cracked, endless missions by the rewards the log paid out, Arbitrations, and relics Pantheon can tell were yours. Squad mates\' relics add to your real chance and are not counted.'),
    el('p', { class: 'dim' }, 'Not counted: drops from enemies, hidden caches, bounties, Sorties, invasions, Nightmare missions, and endless modes whose rewards the log doesn\'t tell, such as Interception.')];
}

// The Drops tab: one card for each thing the goals still need that has been farmed, then what has not, then what can't be
// tracked. missing: ganeshaKnownMissing(plan).missing.
function dropTrackTab(missing) {
  const intro = el('p', {}, 'How your farming has gone so far for what your goals still need. Every run is its own chance: runs without a drop don\'t bring it closer.');
  const wrap = (...kids) => [el('section', { class: 'section', 'data-drop-track': '' }, el('h2', {}, 'Your runs so far'), intro, ...kids)];
  if (!dropIndex) {
    if (typeof dropsMissing !== 'undefined' && dropsMissing) return wrap(dropTablesMissingPanel('your drop chances'));
    return wrap(lazyState('drops') === 'failed' ? panelState({ state: 'error', text: 'The drop tables couldn\u2019t be read, so your drop chances aren\u2019t shown.' }) : panelState({ state: 'loading', text: 'Reading the drop tables\u2026' }));
  }
  if (!missing.length) return wrap(el('p', { class: 'dim' }, 'Nothing to farm: your goals need nothing more.'));
  const farmed = [], waiting = [], cannot = [];
  for (const m of missing.slice(0, 200)) {
    const name = ganeshaName(m.id), sources = dropTrackSources(name), t = dropTrackOf(m.id, name);
    // The relics that hold it and still drop, where you have run for them.
    const relics = [...new Set(sources.filter(s => s.kind === 'Relic' && s.relic && !s.vaulted && !s.dropsGone).map(s => s.relic + ' Relic'))].map(r => dropTrackOf('', r)).filter(r => r.runs)
      .sort((a, b) => (b.places[0].lastAt || 0) - (a.places[0].lastAt || 0)).slice(0, 3);
    if (t.runs || relics.length) farmed.push({ m, name, t, relics, at: Math.max(0, ...t.places.map(p => p.lastAt), ...relics.map(r => r.places[0].lastAt)) });
    else if (t.skipped.length) cannot.push({ m, name, why: t.skipped.map(s => dropTrackCount(s.runs, 'run', 'runs') + ' not counted, ' + s.text).join('; ') });
    else if (sources.some(s => s.kind === 'Mission' || (s.kind === 'Relic' && !s.vaulted)) && PantheonDropTrack.placesOf(sources).some(p => !p.caches) || sources.some(s => s.kind === 'Relic' && !s.vaulted)) waiting.push({ m, name });
    else if (t.notCounted.length) cannot.push({ m, name, why: 'comes from ' + t.notCounted.join(', ') });
  }
  farmed.sort((a, b) => b.at - a.at);
  const cards = farmed.map(f => el('section', { class: 'section drop-track-card', 'data-drop-item': f.m.id },
    el('h3', {}, itemPageName(f.m.id, f.name, 's')),
      ...(f.t.runs ? [dropTrackMeter(f.t), ...dropTrackLines(f.t)] : [el('p', { class: 'dim' }, 'No runs for the thing itself yet, only for its relics.')]),
      ...f.relics.map(r => el('div', { class: 'drop-track-relic' }, el('h4', {}, 'Getting the ' + r.name), dropTrackMeter(r), ...dropTrackLines(r))),
      f.t.runs ? plainDetails('ganesha.drops.' + f.m.id, 'Where you ran', dropTrackPlaces(f.t), dropTrackLeftOut(f.t)) : null));
  const names = rows => el('ul', { class: 'goal-hits' }, ...rows.map(r => el('li', {}, itemPageName(r.m.id, r.name, 's'), r.why ? el('span', { class: 'dim' }, ': ' + r.why) : null)));
  return wrap(farmed.length ? null : el('p', { class: 'dim' }, 'No saved run could have dropped any of it yet. Runs show here once the game\'s log has been read after a mission.')).concat(cards,
    waiting.length ? [plainDetails('ganesha.drops.waiting', 'Not run for yet (' + waiting.length + ')', names(waiting))] : [],
    cannot.length ? [plainDetails('ganesha.drops.cannot', 'Pantheon can\'t count these (' + cannot.length + ')', names(cannot))] : [],
    [plainDetails('ganesha.drops.how', 'How the drop chances are worked out', ...dropTrackHow())]);
}

// On an item's page: the same for that item, when a saved run could have dropped it. null otherwise.
function dropTrackItemPart(row) {
  if (!dropIndex || !row || String(row.category || '').startsWith('Enemy')) return null;
  const t = dropTrackOf(row.id, row.name);
  if (!t.runs) return null;
  return el('div', { 'data-drop-item': row.id }, el('h3', {}, 'Your runs for it'), dropTrackMeter(t), ...dropTrackLines(t), plainDetails('mimir.drops', 'Where you ran, and how we worked it out', dropTrackPlaces(t), dropTrackLeftOut(t), ...dropTrackHow()));
}
