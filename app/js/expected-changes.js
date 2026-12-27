// Mimir: what a coming game update is expected to change (update readiness 3, 2026-12-18). The maintainer's list
// shipped with Pantheon and the player's own, entered here from devstreams and DE's news, each checked off when the
// update lands and the change is seen. Engine: app/js/engine/expected.js. Helper: /api/expected (helper\Pantheon.Expected.psm1).
// Uses the page's shared helpers from main.js (el, api, formatLocal, dataStatus, catalogue). Sends nothing elsewhere.
'use strict';

let expectedData = null;   // /api/expected; null = not asked yet, false = failed
let expectedFailed = { at: 0, detail: null };   // the last failed ask; Mimir asks again only 15 s after it
let expectedAsking = null;   // the ask in flight, shared by every drawing that wants it
let expectedAt = 0;          // when expectedData was answered (an answer is reused for 15 s)

// Asks the helper: an answer is reused for 15 s (a save replaces it), drawings while an ask is out share it, and after a
// failure nothing is asked for 15 s (force: Try again).
function expectedLoad(force) {
  if (expectedData && !force && Date.now() - expectedAt < 15000) return Promise.resolve(expectedData);
  if (expectedAsking) return expectedAsking;
  if (!force && expectedFailed.at && Date.now() - expectedFailed.at < 15000) return Promise.resolve(false);
  expectedAsking = api('/api/expected')
    .then(j => { const kept = expectedData; expectedData = j && typeof j === 'object' ? j : kept || false; expectedAt = Date.now(); expectedFailed = expectedData ? { at: 0, detail: null } : { at: Date.now(), detail: 'The helper sent no list.' }; return expectedData; },
      e => { expectedData = expectedData || false; expectedFailed = { at: Date.now(), detail: e }; return false; })
    .then(v => { expectedAsking = null; return v; });
  return expectedAsking;
}
async function expectedSave(mine, box) {
  try {
    // (after 0.1.92) the mark of the list this page was shown goes back with the save: the helper refuses a save over
    // a list it could not read then, or one changed since
    const r = await fetch('/api/expected', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN }, body: JSON.stringify(Object.assign({}, mine, expectedData && expectedData.base ? { base: expectedData.base } : {})) });
    const j = await r.json();
    if (!r.ok) throw new Error(j && j.error ? j.error : 'HTTP ' + r.status);
    expectedData = j; expectedAt = Date.now();
  } catch (e) {
    // The list is asked for again at once and drawn with its new mark: the one shown may be refused for good (it was held
    // when it was read, or has changed since), and its buttons were turned off by the press. What was typed is kept.
    const typed = Array.from(box.querySelectorAll('.expected-form input, .expected-form select')).map(i => i.value);
    await expectedLoad(true);
    expectedDraw(box);
    Array.from(box.querySelectorAll('.expected-form input, .expected-form select')).forEach((i, n) => { if (typed[n] != null) i.value = typed[n]; });
    box.prepend(el('p', { class: 'bad', role: 'alert' }, 'Not saved: ' + ((e && e.message) || e)));
    return;
  }
  expectedDraw(box);
}
function expectedNames() {
  return typeof catalogue !== 'undefined' && Array.isArray(catalogue) ? catalogue.map(c => c && c.name).filter(Boolean) : [];
}
function expectedDraw(box) {
  const E = PantheonExpected;
  if (!expectedData) {
    box.replaceChildren(expectedData === false
      ? panelState({ state: 'error', text: 'Pantheon\u2019s helper didn\u2019t answer, so the expected changes can\u2019t be shown. It asks again shortly.', detail: expectedFailed.detail,
          retry: () => { box.replaceChildren(panelState({ state: 'loading', text: 'Looking\u2026' })); expectedLoad(true).then(() => expectedDraw(box)); } })
      : panelState({ state: 'loading', text: 'Looking\u2026' }));
    return;
  }
  const mine = expectedData.mine || { items: [], marks: {} };
  const rows = E.merge(expectedData.shipped, mine);
  const hints = E.look(rows, expectedNames());
  const s = E.summary(rows, hints);
  const build = typeof dataStatus !== 'undefined' && dataStatus && dataStatus.current ? String(dataStatus.current.buildLabel || dataStatus.current.build).split('/')[0] : '';
  const setState = (r, state) => expectedSave(E.mark(mine, r.id, state, { at: Date.now(), build: state === 'expected' ? '' : build, note: r.note }), box);
  const parts = [el('p', { 'data-expected-line': String(s.open) }, s.line)];
  // (the helper could not read the player's own list: said, or it would look as if their entries were gone)
  if (expectedData.base === 'refused') parts.push(el('p', { class: 'warn', role: 'status', 'data-expected-held': '' }, 'Your own entries could not be read just now, so they are not shown here. They are not lost: open this page again in a moment.'));
  let update = null, list = null;
  for (const r of rows) {
    if (r.update !== update || !list) { update = r.update; list = el('ul', {}); parts.push(el('h4', {}, update || 'No update named'), list); }
    const acts = el('span', { class: 'row-actions' });
    for (const st of Object.keys(E.STATES)) {
      if (st === r.state) continue;
      const b = el('button', { class: 'btn btn-quiet', type: 'button' }, st === 'expected' ? 'Back to expected' : st === 'seen' ? 'Seen' : st === 'not-in' ? 'Not in it' : 'Dropped');
      b.addEventListener('click', () => { b.disabled = true; setState(r, st); });
      acts.append(b);
    }
    if (r.by === 'you') {
      const x = el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Remove this entry' }, 'Remove');
      x.addEventListener('click', () => { x.disabled = true; expectedSave(E.remove(mine, r.id), box); });
      acts.append(x);
    }
    list.append(el('li', { 'data-expected': r.id, 'data-state': r.state },
      el('span', { class: 'th-pill ' + (r.state === 'seen' ? 'th-fine' : r.state === 'expected' ? 'nr-out' : 'th-bad') }, E.STATES[r.state]), ' ',
      el('b', {}, r.text), ' ', el('span', { class: 'dim' }, '(' + (E.KINDS[r.kind] || 'Other') + (r.by === 'maintainer' ? ', from Pantheon' : '') + ')'),
      el('div', { class: 'dim' }, r.url ? el('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.source || r.url) : (r.source || 'No source given'),
        r.state !== 'expected' && r.at && typeof formatLocal === 'function' ? ' · checked ' + formatLocal(r.at) + (r.build ? ' on game version ' + r.build : '') : ''),
      hints[r.id] ? el('div', { class: 'dim', 'data-expected-hint': hints[r.id] }, 'The game data has "' + hints[r.id] + '" now: look, and check it off if it is the change.') : null,
      acts));
  }
  // The form for a new entry.
  // (a11y pass) each named for a screen reader (a placeholder is gone once something is typed; the kind had no name)
  const f = { update: el('input', { type: 'text', maxlength: '60', placeholder: 'Update (e.g. the next update\'s name)', 'aria-label': 'Update' }),
    text: el('input', { type: 'text', maxlength: '300', placeholder: 'What is expected to change', 'aria-label': 'What is expected to change' }),
    kind: el('select', { 'aria-label': 'Kind of change' }, ...Object.keys(E.KINDS).map(k => el('option', { value: k }, E.KINDS[k]))),
    source: el('input', { type: 'text', maxlength: '200', placeholder: 'Where it was said (a devstream, a news post)', 'aria-label': 'Where it was said' }),
    url: el('input', { type: 'url', maxlength: '300', placeholder: 'Link (optional)', 'aria-label': 'Link (optional)' }),
    look: el('input', { type: 'text', maxlength: '80', placeholder: 'A name to look for in the game data (optional)', 'aria-label': 'A name to look for in the game data (optional)' }) };
  f.kind.value = 'other';
  const add = el('button', { class: 'btn btn-secondary', type: 'submit' }, 'Add');
  const form = el('form', { class: 'expected-form' }, f.update, f.text, f.kind, f.source, f.url, f.look, add);
  form.addEventListener('submit', ev => {
    ev.preventDefault();
    const c = E.clean({ id: E.newId(Date.now()), update: f.update.value, text: f.text.value, kind: f.kind.value, source: f.source.value, url: f.url.value, look: f.look.value, addedAt: Date.now() });
    if (c.problem) { form.prepend(el('p', { class: 'bad', role: 'alert' }, c.problem)); return; }
    add.disabled = true;
    expectedSave(E.put(mine, c.item), box);
  });
  parts.push(plainDetails('mimir.expected.add', 'Add an expected change', form),
    el('p', { class: 'dim' }, 'Kept on this PC (your own entries, and which ones you checked off). Entries marked "from Pantheon" ship with it. A name found in the game data is only a hint: it is you who checks an entry off.'));
  box.replaceChildren(...parts);
}
// The section for Mímir's checks, beside "After a game update".
function expectedSection() {
  const box = el('div', { 'data-expected-box': '' });
  if (expectedData) { expectedDraw(box); if (Date.now() - expectedAt >= 15000) expectedLoad().then(v => { if (v && box.isConnected) expectedDraw(box); }); }
  else { box.append(panelState({ state: 'loading', text: 'Looking\u2026' })); expectedLoad().then(() => expectedDraw(box)); }
  return el('section', { class: 'section' }, el('h3', {}, 'Expected in the coming update'),
    el('p', { class: 'dim' }, 'What devstreams and DE\'s news say the next update will change, checked off when it lands and you have seen it.'), box);
}
