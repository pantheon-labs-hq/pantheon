// Lachesis's Bounties tab (s59): the bounties the game's log describes, stage by stage (PantheonBounties,
// app/js/engine/bounties.js). Three cards: the records, the bounties played (each opens to its stages) and each kind
// of stage over all of them. Squad sizes are always kept apart.
'use strict';

let bountyView = { by: 'bounty', sort: 'newest' };

function bountyMmss(n) { return n == null ? '—' : Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }

function bountySections(missions) {
  const B = PantheonBounties, P = PantheonPlay, v = bountyView;
  const opts = {
    presetOf: m => { try { return typeof accountPresets === 'function' ? P.presetOf(m, accountPresets()) : null; } catch (e) { return null; } },
    nameOf: (id, slot) => { try { return typeof itemNameById === 'function' ? itemNameById(id, slot) : null; } catch (e) { return null; } } };
  const runs = B.bountyRuns(missions, opts);
  const num = n => n == null ? '—' : Number(n).toLocaleString(PantheonFormat.locale());
  const when = r => typeof formatLocal === 'function' ? formatLocal(r.at) : new Date(r.at).toLocaleString(PantheonFormat.locale());
  const about = el('p', { class: 'dim' }, 'From the game\'s log: each stage\'s objective, how long it took from when its fight began, whether you earned its bonus, and the standing so far. Bounties played before this version have no stages. Squad sizes are kept apart, since a bigger squad faces more enemies.');
  if (!runs.length) return [el('section', { class: 'card section' }, el('h2', {}, 'Bounty records'), el('p', { class: 'dim' }, 'No bounties with stages recorded yet. Play a bounty and it shows here within a minute.'), about)];

  const choose = (key, label, choices) => {
    const s = el('select', { class: 'field', 'aria-label': label }, ...choices.map(([val, text]) => el('option', Object.assign({ value: val }, v[key] === val ? { selected: '' } : {}), text)));
    s.onchange = () => { bountyView[key] = s.value; show('lachesis'); };
    return el('label', { class: 'dim' }, label + ' ', s);
  };
  const groups = B.groupBounties(runs, v.by);
  const marks = new Set();
  for (const g of groups) if (g.runs.length > 1) for (const k of B.bountyRecordKeys(B.bountyBests(g.runs))) marks.add(k);
  const runLine = r => r.title + (r.tier != null ? ' (tier ' + r.tier + ')' : '') + (r.place ? ' · ' + r.place : '') + ' · ' + when(r);

  // The records, per group
  const recKids = [el('h2', {}, 'Bounty records'), el('div', { class: 'row-actions' }, choose('by', 'Group by', Object.entries(B.GROUPS)))];
  for (const g of groups) {
    const b = B.bountyBests(g.runs), lines = [];
    if (b.fastest) lines.push(['Fastest full bounty', bountyMmss(b.fastest.seconds), runLine(b.fastest)]);
    if (b.standing) lines.push(['Most standing', num(b.standing.standing), runLine(b.standing)]);
    if (b.bonuses) lines.push(['Most bonuses', b.bonuses.bonuses + ' of ' + b.bonuses.stagesTotal, runLine(b.bonuses)]);
    for (const s of Object.values(b.stages).sort((x, y) => x.name.localeCompare(y.name))) lines.push(['Fastest ' + s.name, bountyMmss(s.seconds), runLine(s.run)]);
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Record'), el('th', {}, 'Best'), el('th', {}, 'Bounty')));
    for (const [what, best, where] of lines) t.append(el('tr', {}, el('td', {}, what), el('td', {}, best), el('td', {}, where)));
    recKids.push(el('h3', {}, g.label + ' · ' + g.runs.length + PantheonFormat.word(g.runs.length, ' bounty', ' bounties')), lines.length ? el('div', { class: 'table-wrap' }, t) : el('p', { class: 'dim' }, 'No finished stages yet.'));
  }
  recKids.push(about);

  // The bounties played, newest first (or as sorted), each opening to its stages
  const list = B.sortBounties(runs, v.sort).slice(0, 60);
  const playKids = [el('h2', {}, 'Bounties played' + (runs.length > 60 ? ' (60 of ' + runs.length + ')' : '')), el('div', { class: 'row-actions' }, choose('sort', 'Sort by', Object.entries(B.SORTS)))];
  for (const r of list) {
    const head = [marks.has(r.key) ? '★ ' : '', runLine(r), ' · ', r.squad <= 1 ? 'Solo' : 'Squad of ' + r.squad, r.steelPath ? ' · Steel Path' : '',
      ' · ', r.stagesDone + ' of ' + r.stagesTotal + ' stages', r.bonuses ? ', ' + r.bonuses + ' bonus' + PantheonFormat.word(r.bonuses, '', 'es') : '',
      r.seconds != null ? ' · ' + bountyMmss(r.seconds) : '', r.standing != null ? ' · ' + num(r.standing) + ' standing' : ''].join('');
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Stage'), el('th', {}, 'Objective'), el('th', {}, 'Time'), el('th', {}, 'Getting there'), el('th', {}, 'Bonus'), el('th', {}, 'Standing')));
    r.stages.forEach((s, i) => t.append(el('tr', {}, el('td', {}, String(i + 1)), el('td', {}, s.name + (s.failed ? ' (failed)' : !s.done && !s.status ? ' (not finished)' : '')),
      el('td', {}, bountyMmss(s.seconds)), el('td', {}, bountyMmss(s.travel)), el('td', {}, s.bonus == null ? '—' : s.bonus ? 'Yes' : 'No'),
      el('td', {}, s.standing == null ? '—' : num(s.standing) + (s.gained != null ? ' (+' + num(s.gained) + ')' : '')))));
    const lo = r.loadout ? el('p', { class: 'dim' }, 'Loadout: ' + [r.loadout.preset, r.loadout.gear.join(' · ')].filter(Boolean).join(': ')) : null;
    playKids.push(plainDetails('bounty.' + r.key, head, el('div', { class: 'table-wrap' }, t), lo));
  }
  if (marks.size) playKids.push(el('p', { class: 'dim' }, '★ holds a record in its group (Bounty records), among groups of two or more bounties.'));

  // Each kind of stage over all bounties, squad sizes apart
  const stKids = [el('h2', {}, 'Bounty stages')];
  for (const g of B.stageStats(runs)) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Objective'), el('th', {}, 'Played'), el('th', {}, 'Done'), el('th', {}, 'Failed'), el('th', {}, 'Bonus earned'), el('th', {}, 'Average time'), el('th', {}, 'Best time')));
    for (const k of g.kinds) t.append(el('tr', {}, el('td', {}, k.name), el('td', {}, String(k.count)), el('td', {}, String(k.done)), el('td', {}, String(k.failed)),
      el('td', {}, k.bonuses + ' of ' + k.count), el('td', {}, bountyMmss(k.avgSeconds)), el('td', {}, bountyMmss(k.bestSeconds))));
    stKids.push(el('h3', {}, g.label), el('div', { class: 'table-wrap' }, t));
  }
  return [el('section', { class: 'card section' }, ...recKids), el('section', { class: 'card section' }, ...playKids), el('section', { class: 'card section' }, ...stKids)];
}
