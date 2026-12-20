// Kairos > Guided path (roadmap item 29): what opens next for the account, in order (quests, Star Chart Junctions,
// Mastery Rank, hubs, syndicates and systems), with why (what it gives) and how (what is still missing), from the
// unlock table (app/data/wiki/unlock-gates.json and unlocks.json, read by main.js into `wiki`) and the account
// (`account`, main.js). Where the account does not say, it asks the player and keeps the answers in this browser's
// own storage (localStorage, key below); nothing is sent anywhere. Uses the engine PantheonUnlocks.
'use strict';

const GUIDED_ANSWERS_KEY = 'pantheon.guidedAnswers';   // (2026-12-19) one per account (PantheonAccountStorage)
const guidedState = { scope: 'mine', all: false };

function guidedAnswers() {
  try { const v = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(GUIDED_ANSWERS_KEY)) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
}
function guidedAnswer(key, value) {
  const a = guidedAnswers();
  if (value === null) delete a[key]; else a[key] = !!value;
  try { localStorage.setItem(PantheonAccountStorage.name(GUIDED_ANSWERS_KEY), JSON.stringify(a)); } catch (e) { /* kept for this visit only */ }
  if (typeof kairosRedraw === 'function') kairosRedraw();
}
// The table, built once per pair of files.
let guidedTable = null, guidedTableFrom = null;
function guidedTableNow() {
  const w = typeof wiki !== 'undefined' ? wiki : null;
  if (!w || !w.unlocks || !w.unlockGates || typeof PantheonUnlocks === 'undefined') return null;
  if (guidedTableFrom !== w.unlockGates) { guidedTable = PantheonUnlocks.table(w.unlocks, w.unlockGates); guidedTableFrom = w.unlockGates; }
  return guidedTable;
}

const GUIDED_GROUPS = [['quest', 'Quests'], ['junction', 'Star Chart Junctions'], ['mastery', 'Mastery Rank'], ['hub', 'Hubs and open worlds'], ['syndicate', 'Syndicates'], ['system', 'Systems']];
function guidedSource(it) {
  const s = it.src;
  if (!s || !s.url) return null;
  return el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', class: 'dim', title: (s.quote ? 'The wiki: \u201c' + s.quote.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]|'''|\{\{[^}|]*\||\}\}/g, '$1') + '\u201d' : 'The wiki page') + (s.tag === 'V' ? ' (checked on the page)' : s.tag ? ' [' + s.tag + ']' : '') }, 'wiki');
}
// How to get there: the gate's own words, a Junction's tasks, a quest's place, then what is still missing.
function guidedHow(it) {
  const missing = PantheonUnlocks.blockers(it);
  const own = it.kind === 'junction' ? 'Do its tasks' + (it.tasks && it.tasks.length ? ' (' + it.tasks.join('; ') + ')' : '') + ', then beat the Specter.'
    : it.kind === 'quest' ? 'Start it from the Codex\u2019s Quest list.' : it.how || '';
  return { own, missing };
}
function guidedItem(it, opts) {
  const h = guidedHow(it);
  return el('li', { class: it.state === 'open' ? 'goal-path-here' : it.state === 'done' ? 'dim' : '' },
    el('strong', {}, it.name), it.kind === 'quest' ? ' (quest)' : '', ' ', guidedSource(it),
    it.gives ? el('div', {}, 'Why: ' + it.gives) : null,
    it.state !== 'done' ? el('div', { class: 'dim' }, 'How: ' + (opts && opts.missing && h.missing ? 'first ' + h.missing + '. ' : '') + h.own) : null);
}

function guidedQuestion(q, answers) {
  const a = answers[q.key];
  const btn = (label, v) => el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'aria-pressed': String(a === v), onclick: () => guidedAnswer(q.key, a === v ? null : v) }, label);
  return el('li', {}, q.text, ' ', btn('Yes', true), ' ', btn('No', false),
    el('span', { class: 'dim' }, ' (for ' + q.for.slice(0, 3).join(', ') + (q.for.length > 3 ? ' and ' + (q.for.length - 3) + ' more' : '') + ')'));
}

function guidedPathSection() {
  const sec = el('section', { class: 'section', 'data-guided-path': '1' }, el('h2', {}, 'Guided path'),
    el('p', { class: 'dim' }, 'What opens next, in order: quests, Star Chart Junctions, Mastery Rank, hubs, syndicates and systems such as the Helminth, Focus, Liches, the Steel Path and Archon Hunts. Each line links the wiki page it comes from.'));
  const T = guidedTableNow();
  if (!T) { sec.append(el('p', { class: 'dim' }, 'The unlock table could not be read.')); return sec; }
  const scopeBtn = (id, label) => el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'aria-pressed': String(guidedState.scope === id), onclick: () => { guidedState.scope = id; kairosRedraw(); } }, label);
  sec.append(el('div', { class: 'row-actions', role: 'group', 'aria-label': 'Show' }, scopeBtn('mine', 'My account'), scopeBtn('all', 'All content')));
  const acc = typeof account !== 'undefined' ? account : null;
  const answers = guidedAnswers();
  if (guidedState.scope === 'all' || !acc) {
    if (!acc && guidedState.scope === 'mine') sec.append(el('p', { role: 'status' }, 'Pantheon needs your account (an AlecaFrame copy or an imported file) to tell what you have done. Here is the whole table instead.'));
    const r = PantheonUnlocks.evaluate(T, PantheonUnlocks.facts(null), {});
    for (const [g, label] of GUIDED_GROUPS) {
      const rows = r.items.filter(it => it.group === g);
      if (!rows.length) continue;
      sec.append(plainDetails('guided.all.' + g, label + ' (' + rows.length + ')', el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'What'), el('th', { scope: 'col' }, 'Needs'), el('th', { scope: 'col' }, 'Gives'), el('th', { scope: 'col' }, 'Source'))),
        el('tbody', {}, ...rows.map(it => el('tr', {}, el('td', {}, it.name), el('td', {}, it.needs.map(n => n.text).join('; ') || (it.kind === 'junction' ? '' : 'nothing listed'),
          it.kind === 'junction' && it.tasks.length ? el('div', { class: 'dim' }, 'Tasks: ' + it.tasks.join('; ')) : null),
          el('td', {}, it.gives || ''), el('td', {}, guidedSource(it))))))));
    }
  } else {
    const r = PantheonUnlocks.evaluate(T, PantheonUnlocks.facts(acc), answers);
    const c = r.counts, total = r.items.length;
    sec.append(el('p', { 'data-guided-counts': [c.done, c.open, c.ask, c.blocked].join(',') }, c.done + ' of ' + total + ' done, ' + c.open + ' open now, ' + c.ask + ' to ask you about, ' + c.blocked + ' further off.'));
    const open = r.next.filter(it => it.state === 'open'), soon = r.next.filter(it => it.state === 'blocked' && it.steps === 1), far = r.next.filter(it => it.state === 'blocked' && it.steps > 1);
    const limit = list => (guidedState.all ? list : list.slice(0, 10));
    if (open.length) sec.append(el('h3', {}, 'Open now'), el('ol', { class: 'goal-path' }, ...limit(open).map(it => guidedItem(it))));
    else sec.append(el('p', { class: 'dim' }, 'Nothing is open right now that your account shows as not done.'));
    const unanswered = r.questions.filter(q => answers[q.key] == null), answered = Object.keys(answers);
    if (unanswered.length) sec.append(el('h3', {}, 'Your account does not say'), el('p', { class: 'dim' }, 'Pantheon does not guess these. Your answers stay on this PC.'),
      el('ul', {}, ...unanswered.slice(0, guidedState.all ? 99 : 6).map(q => guidedQuestion(q, answers))));
    if (soon.length) sec.append(el('h3', {}, 'Next after that'), el('ol', { class: 'goal-path' }, ...limit(soon).map(it => guidedItem(it, { missing: true }))));
    if (open.length > 10 || soon.length > 10 || unanswered.length > 6) sec.append(el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', onclick: () => { guidedState.all = !guidedState.all; kairosRedraw(); } }, guidedState.all ? 'Show fewer' : 'Show all'));
    if (far.length) sec.append(plainDetails('guided.far', 'Further off (' + far.length + ')', el('ol', { class: 'goal-path' }, ...far.map(it => guidedItem(it, { missing: true })))));
    const done = r.items.filter(it => it.state === 'done');
    if (done.length) sec.append(plainDetails('guided.done', 'Done (' + done.length + ')', el('p', { class: 'dim' }, done.map(it => it.name).join(', '))));
    if (answered.length) sec.append(plainDetails('guided.answers', 'Your answers (' + answered.length + ')',
      el('ul', {}, ...answered.map(k => el('li', {}, k.replace(/^(ask|quest|junction):/, '') + ': ' + (answers[k] ? 'yes' : 'no') + ' ',
        el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', onclick: () => guidedAnswer(k, null) }, 'Forget'))))));
  }
  const checks = T.checks || {};
  sec.append(plainDetails('guided.unknown', 'What this table does not know',
    el('ul', {}, ...T.unknown.map(u => el('li', {}, u))),
    el('p', { class: 'dim' }, 'Written by a developer script from the WARFRAME Wiki (CC BY-NC-SA 3.0) and DE\u2019s public game data. At its last refresh ' + ((checks.quotesNotFound || []).length) + ' quoted lines were missing from their pages and ' + ((checks.deadLinks || []).length) + ' wiki links led nowhere.')));
  return sec;
}
