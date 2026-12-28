// Pantheon: the page Review (Forseti), in development builds. The owner: "I will need a page that can give what pantheon parses
// a human review". It shows what Pantheon took from the game, one thing at a time, the least sure and most met first; the
// player says Right, Correct it or Not a line, and that answer is final: the learning goes on from it.
// Dialogue lines first (/api/dialogue, helper/Pantheon.Dialogue.psm1); vendor prices, mission panels and Rivens can get their
// own tabs beside them. It keeps nothing itself and sends nothing anywhere but to Pantheon's own helper.
'use strict';

const REVIEW_AGAIN = 4000;     // ms: how often an open page asks whether something was learned
const review = { data: null, at: 0, loading: null, problem: '', timer: null, skipped: new Set(), editing: '', note: '', playing: null, pictures: new Map(), find: '', only: 'all' };

function reviewLoad() {
  if (review.loading) return review.loading;
  review.loading = api('/api/dialogue' + (review.data && review.data.stamp != null ? '?since=' + review.data.stamp : '')).then(r => {
    const was = review.problem; review.problem = '';
    if (r.same) return !!was;
    review.data = r; return true;
  }, () => { const was = review.problem; review.problem = 'Pantheon could not read what it learned.'; return was !== review.problem; }).finally(() => { review.loading = null; review.at = Date.now(); });
  return review.loading;
}
function reviewRedraw() {
  const body = document.getElementById('reviewBody'); if (!body) return;
  if (body.contains(document.activeElement) && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  const at = document.activeElement && body.contains(document.activeElement) ? document.activeElement.dataset.key : '';
  body.replaceChildren(...reviewBody());
  if (at) { const b = body.querySelector('[data-key="' + at + '"]'); if (b) b.focus({ preventScroll: true }); }
}
function reviewTick() {
  if (!document.getElementById('reviewBody')) { if (review.timer) review.timer.stop(); review.timer = null; return null; }
  return reviewLoad().then(news => { if (news && !review.editing) reviewRedraw(); });
}

// ---------- the words for what is known (pure) ----------
const reviewTimes = n => n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times';
const reviewSure = l => l.answer === 'right' || l.answer === 'fixed' ? (l.doubt ? 'You answered this, but it was heard differently since' : 'You checked this') : (l.sure >= 80 ? 'Quite sure' : l.sure >= 55 ? 'Not sure yet' : 'Unsure') + ', ' + l.sure + '%';
const reviewTitle = l => l.words ? '\u201c' + l.words + '\u201d' : l.speaker ? 'A line by ' + l.speaker + ' whose words weren\u2019t read' : 'A line whose words weren\u2019t read';
// "Black Rain is falling came 3 to 5 seconds later, 4 of 5 times"
function reviewTie(l) {
  const t = l.tie; if (!t) return '';
  const a = Math.min(Math.abs(t.from), Math.abs(t.to)), b = Math.max(Math.abs(t.from), Math.abs(t.to)), span = a === b ? String(a) : a + ' to ' + b;
  const when = t.from >= 0 && t.to >= 0 ? (b <= 1 ? 'at the same time' : span + ' seconds later') : t.from <= 0 && t.to <= 0 ? (b <= 1 ? 'at the same time' : span + ' seconds before') : 'at about the same time';
  return '\u201c' + t.event + '\u201d ' + when + ', ' + t.times + ' of ' + l.heard + ' times';
}
function reviewWhere(l) {
  const names = (l.modes || []).map(m => PantheonVocab.name('missionType', m)).filter(Boolean);
  return names.length ? names.join(', ') + (l.missions > 1 ? ', in ' + l.missions + ' missions' : '') : '';
}
const reviewWaiting = lines => lines.filter(l => l.wait > 0);
const reviewFold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- a line's picture and sound ----------
// Fetched with the page's own key, so not by an address in the picture itself.
const reviewFetch = q => fetch('/api/dialogue?' + q, { headers: { 'X-Pantheon-Token': TOKEN } }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r; });
function reviewPicture(l) {
  if (!l.picture) return null;
  const img = el('img', { class: 'review-shot', alt: 'The box as it was on the screen' }), key = l.id + '|' + l.lastAt;
  if (!review.pictures.has(key)) {
    if (review.pictures.size > 12) review.pictures.clear();
    review.pictures.set(key, reviewFetch('picture=' + encodeURIComponent(l.id)).then(r => r.blob()).then(b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); })));
  }
  review.pictures.get(key).then(u => { img.src = u; }, () => { img.remove(); });
  return img;
}
async function reviewPlay(l) {
  reviewQuiet();
  try {
    const bytes = await (await reviewFetch('clip=' + encodeURIComponent(l.id))).arrayBuffer(), ctx = new AudioContext(), node = ctx.createBufferSource();
    review.playing = ctx; node.buffer = await ctx.decodeAudioData(bytes); node.connect(ctx.destination);
    node.onended = () => { if (review.playing === ctx) reviewQuiet(); }; node.start();
  } catch { review.note = 'That sound is gone. It comes back the next time the line is heard.'; reviewRedraw(); }
}
function reviewQuiet() { const c = review.playing; review.playing = null; if (c) c.close().catch(() => null); }

// ---------- the answer ----------
async function reviewSay(l, answer, more) {
  reviewQuiet(); review.note = '';
  try {
    await postJson('/api/dialogue/answer', Object.assign({ id: l.id, answer }, more || {}));
    review.editing = ''; review.note = answer === 'right' ? 'Saved as right.' : answer === 'fixed' ? 'Your words are saved.' : answer === 'no' ? 'Saved: not a line.' : 'Your answer is taken back.';
    await reviewLoad();
  } catch { review.note = 'Your answer could not be saved. Try again.'; }
  if (document.activeElement && document.activeElement.blur && document.getElementById('reviewBody') && document.getElementById('reviewBody').contains(document.activeElement)) document.activeElement.blur();
  reviewRedraw();
  const first = document.querySelector('#reviewBody [data-key="right"]'); if (first) first.focus({ preventScroll: true });
}

function reviewForm(l) {
  const box = (name, label, value, hint) => { const i = el('input', { type: 'text', class: 'field review-input', maxlength: '300', id: 'review-' + name, value: value || '', placeholder: hint || '' }); return { i, row: el('label', { class: 'review-field', for: 'review-' + name }, el('span', {}, label), i) }; };
  const words = box('words', 'Words', l.words), speaker = box('speaker', 'Speaker', l.speaker), meaning = box('meaning', 'What it means', l.meaning, 'For example: a capsule is on its way');
  const other = (l.other || []).length ? el('p', { class: 'dim' }, 'Also read as: ', ...l.other.map(o => el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { words.i.value = o; words.i.focus(); } }, o))) : null;
  return el('form', { class: 'review-form', onsubmit: e => { e.preventDefault(); reviewSay(l, 'fixed', { words: words.i.value, speaker: speaker.i.value, meaning: meaning.i.value }); } },
    words.row, other, speaker.row, meaning.row,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'submit' }, 'Save'), el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { review.editing = ''; if (document.activeElement) document.activeElement.blur(); reviewRedraw(); } }, 'Cancel')));
}

function reviewCard(l, place) {
  const facts = [], fact = (name, value) => { if (value) facts.push(el('dt', {}, name), el('dd', {}, value)); };
  fact('Words', l.words ? '\u201c' + l.words + '\u201d' : 'Not read yet');
  fact('Speaker', l.speaker || 'Not known yet');
  fact('What it means', l.meaning);
  fact('Comes with', reviewTie(l));
  fact('Where', reviewWhere(l));
  const way = (name, n) => el('span', { class: 'review-way' + (n ? '' : ' review-way-none') }, name + ' ' + n + ' of ' + l.heard);
  facts.push(el('dt', {}, 'How it was told'), el('dd', { class: 'review-ways' }, way('Game\u2019s log', l.inLog), way('Box on screen', l.inBox), way('Sound', l.inSound)));
  if (l.against) fact('Against it', 'Something did not fit ' + reviewTimes(l.against));
  const editing = review.editing === l.id;
  return el('section', { class: 'card review-card' },
    el('div', { class: 'review-top' }, el('span', { class: 'dim' }, place), el('span', {}, reviewSure(l) + ' \u00b7 heard ' + reviewTimes(l.heard))),
    reviewPicture(l),
    editing ? null : el('dl', { class: 'review-facts' }, ...facts),
    editing ? reviewForm(l) : el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-main', type: 'button', 'data-key': 'right', disabled: l.words || l.speaker ? null : '', onclick: () => reviewSay(l, 'right') }, 'Right'),
      el('button', { class: 'btn btn-secondary', type: 'button', 'data-key': 'fix', onclick: () => { review.editing = l.id; reviewRedraw(); const i = document.getElementById('review-words'); if (i) i.focus(); } }, 'Correct it'),
      el('button', { class: 'btn btn-secondary', type: 'button', 'data-key': 'no', onclick: () => reviewSay(l, 'no') }, 'Not a line'),
      l.wait > 0 ? el('button', { class: 'btn btn-quiet', type: 'button', 'data-key': 'later', onclick: () => { review.skipped.add(l.id); reviewQuiet(); reviewRedraw(); } }, 'Later') : null,
      l.clip ? el('button', { class: 'btn btn-quiet', type: 'button', 'data-key': 'play', onclick: () => reviewPlay(l) }, 'Play the sound') : null));
}

function reviewNow(lines) {
  let left = reviewWaiting(lines).filter(l => !review.skipped.has(l.id));
  const all = reviewWaiting(lines).length;
  if (!left.length && all) return [el('p', {}, 'You put off the last ' + all + '.'), el('button', { class: 'btn btn-main', type: 'button', onclick: () => { review.skipped.clear(); reviewRedraw(); } }, 'Go through them again')];
  if (!left.length) return [el('p', {}, lines.length ? 'Nothing waits for you. New lines come here as you play.' : 'No lines yet. Play a mission with subtitles on in Warframe, and the lines you hear come here.')];
  if (review.editing) { const e = left.find(l => l.id === review.editing); if (e) left = [e].concat(left.filter(l => l !== e)); }
  const next = left.slice(1, 6);
  return [reviewCard(left[0], left.length === 1 ? 'The last one' : left.length + ' to check, the least sure and most heard first'),
    next.length ? el('section', { class: 'card' }, el('h2', {}, 'Next'), el('ul', { class: 'review-next' }, ...next.map(l => el('li', {}, el('span', {}, reviewTitle(l)), el('small', { class: 'dim' }, (l.speaker || 'Speaker unknown') + ' \u00b7 heard ' + reviewTimes(l.heard) + ' \u00b7 ' + l.sure + '%'))))) : null];
}

function reviewList(lines, answered) {
  const list = el('ul', { class: 'review-list' });
  const draw = () => {
    const f = reviewFold(review.find), got = lines.filter(l => (answered ? l.answer : l.answer !== 'no') && (!f || reviewFold([l.words, l.speaker, l.meaning, l.tie && l.tie.event].join(' ')).includes(f))).sort((a, b) => b.lastAt - a.lastAt);
    list.replaceChildren(...got.slice(0, 200).map(l => el('li', {}, el('div', {}, el('span', {}, reviewTitle(l)), el('small', { class: 'dim' }, [l.speaker || 'Speaker unknown', l.meaning, reviewTie(l), reviewWhere(l), 'heard ' + reviewTimes(l.heard), l.answer === 'no' ? 'You said: not a line' : reviewSure(l)].filter(Boolean).join(' \u00b7 '))),
      answered ? el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => reviewSay(l, '') }, 'Take back')
        : el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { review.editing = l.id; review.open = l.id; reviewRedraw(); } }, 'Correct'))));
    if (!got.length) list.append(el('li', {}, f ? 'Nothing found.' : answered ? 'You have not answered any yet.' : 'No lines yet.'));
    if (got.length > 200) list.append(el('li', { class: 'dim' }, 'The newest 200 of ' + got.length + '. Search for the rest.'));
  };
  draw();
  const open = !answered && review.open && lines.find(l => l.id === review.open && review.editing === l.id);
  return [open ? reviewCard(open, 'Correct this line') : null,
    el('input', { type: 'search', class: 'field review-input', placeholder: 'Find a word, a speaker or an event', 'aria-label': 'Find a line', value: review.find, oninput: e => { review.find = e.target.value; draw(); } }), list];
}

function reviewLearning(d) {
  const sw = (key, label, note) => {
    const box = el('input', { type: 'checkbox', checked: userSettings[key] === 'on' ? '' : null });
    box.addEventListener('change', async () => { await saveSettings({ [key]: box.checked ? 'on' : 'off' }); box.checked = userSettings[key] === 'on'; });
    return el('div', {}, el('label', { class: 'check' }, box, ' ' + label), el('p', { class: 'dim' }, note));
  };
  const lines = d.lines || [], right = lines.reduce((n, l) => n + l.soundRight, 0), wrong = lines.reduce((n, l) => n + l.soundWrong, 0), lead = right ? lines.reduce((n, l) => n + l.leadMs * l.soundRight, 0) / right / 1000 : 0;
  const minutes = d.playedMs / 60000, fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
  return [el('div', { class: 'figures' },
    fig('Lines known', String(lines.filter(l => l.answer !== 'no').length)), fig('Checked by you', String(lines.filter(l => l.answer).length)),
    fig('Known by sound', right + wrong ? right + ' right, ' + wrong + ' wrong' : 'Not yet', right ? (lead >= 0.5 ? lead.toFixed(1) + ' s before the game\u2019s log' : lead <= -0.5 ? (-lead).toFixed(1) + ' s after the game\u2019s log' : 'With the game\u2019s log') : null),
    fig('Learned from', minutes >= 1 ? Math.round(minutes) + ' minutes of missions' : 'Nothing yet')),
  sw('liveDialogue', 'Learn dialogue lines', 'In missions, Pantheon reads the box a line is shown in. Subtitles must be on in Warframe. A picture of the box is kept until you have checked the line.'),
  sw('liveDialogueSound', 'Listen to Warframe\u2019s sound too', 'Only Warframe\u2019s own sound, never your microphone or another program. Squad mates in the game\u2019s voice chat can be part of it. The last 45 seconds are held in memory and written over; what is kept of a line is a pattern of tones, not a recording.'),
  d.soundProblem ? el('p', {}, 'Listening doesn\u2019t work right now: ' + d.soundProblem) : null];
}

function reviewBody() {
  const d = review.data;
  if (!d) return [el('p', {}, review.problem || 'Reading what was learned\u2026')];
  if (d.off) return [el('p', {}, 'This build of Pantheon doesn\u2019t learn dialogue lines.')];
  const lines = d.lines || [];
  return [review.problem || d.problem ? el('p', { class: 'review-note' }, review.problem || d.problem) : null, el('p', { class: 'review-note', role: 'status' }, review.note),
    subTabs('review', [
      { id: 'dialogue', label: 'Dialogue', count: reviewWaiting(lines).length, draw: () => el('div', { class: 'review-now' }, ...reviewNow(lines).filter(Boolean)) },
      { id: 'lines', label: 'All lines', count: lines.filter(l => l.answer !== 'no').length, draw: () => reviewList(lines, false).filter(Boolean) },
      { id: 'done', label: 'Reviewed', count: lines.filter(l => l.answer).length, draw: () => reviewList(lines, true).filter(Boolean) },
      { id: 'learning', label: 'How it learns', draw: () => reviewLearning(d).filter(Boolean) }
    ], { onChange: () => { review.editing = ''; reviewQuiet(); } })].filter(Boolean);
}

function renderReviewPage() {
  if (Date.now() - review.at > REVIEW_AGAIN) reviewLoad().then(news => { if (news) reviewRedraw(); });
  if (!review.timer && typeof PantheonActive !== 'undefined') review.timer = PantheonActive.every(REVIEW_AGAIN, reviewTick, { whenAway: 'run', whenHidden: 'pause', page: 'review' });
  return el('section', { class: 'review-page' }, el('h1', {}, 'Forseti'), el('p', { class: 'dim' }, 'What Pantheon saw and heard, and what it made of it. Your answer settles it, and Pantheon learns from it.'), el('div', { id: 'reviewBody' }, ...reviewBody()));
}
