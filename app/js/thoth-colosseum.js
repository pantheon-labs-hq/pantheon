// Thoth's Colosseum tab (plan 62; the owner, 2026-12-18: "Accept proposal"): the Pantheon Trainer's lessons and how
// far each has come, over every finished recording and in the newest one. Progress only and read-only: the helper's
// /api/colosseum reads the Trainer's lessons and each recording's counts (never a picture or an enemy name); the sums
// and the lessons are worked out by the engine (app/js/engine/colosseum.js, as the Trainer's own window does). The tab
// is there only where the Trainer has been used (its folder exists); recording and labelling stay in the Trainer.
// Uses main.js (el, api, formatLocal) and thoth.js (thothRedraw).
'use strict';

const colosseumState = { data: undefined, asked: false };   // data: undefined = not read yet, null = could not be read

function colosseumLoad(force) {
  if (colosseumState.asked && !force) return;
  colosseumState.asked = true;
  api('/api/colosseum').then(d => { colosseumState.data = d || null; }, () => { colosseumState.data = null; })
    .then(() => { if ((force || colosseumShown()) && typeof thothRedraw === 'function') thothRedraw(); });
}

// True once the helper has said the Trainer's folder is there.
function colosseumShown() { colosseumLoad(false); return !!(colosseumState.data && colosseumState.data.installed); }

function thothColosseum() {
  const parts = [el('h2', {}, 'Colosseum: the Trainer\'s lessons'),
    el('p', {}, 'How far the Pantheon Trainer\'s lessons have come in your recordings. Pantheon only reads the Trainer\'s folder; record and label in the Trainer itself.')];
  if (typeof PantheonColosseum === 'undefined') { parts.push(el('p', { class: 'dim' }, 'The lesson counter is not loaded.')); return parts; }
  const v = PantheonColosseum.view(colosseumState.data);
  const again = el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => colosseumLoad(true) }, 'Read the Trainer\'s folder again'));
  if (!v.all.of) { parts.push(el('p', { class: 'dim' }, 'The Trainer\'s lessons could not be read.'), again); return parts; }
  if (!v.recordings) {
    parts.push(el('p', { role: 'status' }, 'No finished recording yet. Start the Trainer, record a fight and press Stop: its counts show here.'));
  } else {
    const next = v.all.tasks.find(t => t.current);
    parts.push(el('p', { role: 'status' }, v.all.done + ' of ' + v.all.of + ' lessons done over ' + v.recordings + ' recording' + PantheonFormat.s(v.recordings) + '.'
      + (next ? ' Next: ' + next.title + '.' : ' Every lesson is done.')));
  }
  const cell = t => el('td', {}, el('progress', { max: String(Math.max(1, t.need)), value: String(Math.min(t.have, Math.max(1, t.need))), 'aria-label': t.title + ': ' + t.have + ' of ' + t.need }),
    ' ' + t.have.toLocaleString(PantheonFormat.locale()) + ' / ' + t.need.toLocaleString(PantheonFormat.locale()) + (t.done ? ' ✓' : ''));
  const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Lesson'), el('th', {}, 'All recordings'),
    el('th', {}, 'Newest recording' + (v.lastAt ? ' (' + formatLocal(v.lastAt) + ')' : ''))));
  v.all.tasks.forEach((t, i) => {
    const last = v.last ? v.last.tasks[i] : null;
    table.append(el('tr', {}, el('td', { title: t.how, 'aria-description': t.how }, t.current ? el('b', {}, t.title + ' (next)') : t.title), cell(t), last ? cell(last) : el('td', { class: 'dim' }, '—')));
  });
  parts.push(el('div', { class: 'table-wrap' }, table));
  if (v.noTally) parts.push(el('p', { class: 'dim' }, v.noTally + ' recording' + PantheonFormat.word(v.noTally, ' has', 's have') + ' no counts saved (stopped without Stop, or unreadable) and ' + PantheonFormat.word(v.noTally, 'is', 'are') + ' not counted here; the Trainer\'s own window can still count ' + PantheonFormat.word(v.noTally, 'it from its log.', 'them from their logs.')));
  parts.push(el('p', { class: 'dim' }, 'Hover a lesson to see how to do it. A lesson\'s target is what one session should reach; here it is shown against all recordings together and against the newest one.'), again);
  return parts;
}
