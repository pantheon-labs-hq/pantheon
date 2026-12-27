// Pantheon: error reports (2026-12-26; the owner: "the pantheon app should report errors and crashes to a place on the
// server", on by default with a notice first). The notice shown before the first report is ever sent, and Settings > Data
// and sites > Help repair Pantheon. The helper cleans and sends them (helper/Pantheon.ErrorReports.psm1, GET and POST
// /api/errors/share) and sends nothing until the notice was answered here. On since 0.1.95; a version that has it off
// (ready is false) shows nothing at all.
'use strict';

const errorShareAsk = body => api('/api/errors/share', body ? { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
const errorSharePrivacy = () => el('a', { href: 'https://relay.pantheon-labs-hq.com/privacy', target: '_blank', rel: 'noopener noreferrer' }, 'Privacy notice');

// What would go next, word for word as it would be sent.
function errorShareNext(next) {
  return el('details', { class: 'error-share-next' }, el('summary', {}, 'What would be sent (' + next.length + ')'),
    el('ul', { class: 'plain' }, ...next.map(e => el('li', {}, el('strong', {}, e.step || 'No step'), ' ' + (e.type ? e.type + ': ' : '') + e.msg + (e.n > 1 ? ' (' + e.n + ' times)' : ''),
      (e.stack || []).length ? el('div', { class: 'dim' }, e.stack.join(', ')) : null))));
}

// The notice, once. Closed without an answer (Esc), it comes back at the next start, and nothing is sent until then.
function errorShareNotice(state) {
  if (document.querySelector('dialog.error-share-notice, dialog.tile-share-notice')) return null;   // one notice at a time
  const dlg = el('dialog', { class: 'share-dialog error-share-notice', 'aria-label': 'Help repair Pantheon', tabindex: '-1' });
  const status = el('p', { class: 'dim', role: 'status', hidden: '' }, '');
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const answer = async off => {
    for (const b of dlg.querySelectorAll('button')) b.disabled = true;
    try {
      // The switch first: if it can't be saved, the notice stays unanswered and nothing goes.
      if (off) { await saveSettings({ errorShare: 'off' }); if (userSettings.errorShare !== 'off') throw new Error('the setting was not saved'); }
      await errorShareAsk({ seen: true });
      close();
    } catch (e) {
      status.hidden = false; status.textContent = 'That could not be saved, so nothing is sent. Try again in a moment.';
      for (const b of dlg.querySelectorAll('button')) b.disabled = false;
    }
  };
  dlg.append(el('div', { class: 'share-box' }, el('h2', {}, 'Help repair Pantheon'),
    el('p', {}, 'Something went wrong inside Pantheon. It can report such errors to its maker, so they can be repaired: which part failed, the error\'s text, and the versions of Pantheon and Windows.'),
    el('p', {}, 'Your name, account and folders are taken out before anything goes. Nothing has been sent yet. You can turn this off now, or later in Settings, Data and sites. ', errorSharePrivacy()),
    errorShareNext(state.next || []), status,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => answer(false) }, 'OK'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => answer(true) }, 'Turn it off'))));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  dlg.focus();   // neither button is chosen for the player
  return dlg;
}
async function errorShareCheck() {
  try { const s = await errorShareAsk(); if (s && s.ready && s.notice) errorShareNotice(s); } catch (e) { /* asked again in an hour */ }
}

// Settings > Data and sites. Filled once the helper has answered; nothing while this version can't report.
function renderErrorShare() {
  const box = el('section', { class: 'section', hidden: '' });
  const draw = s => {
    if (!s || !s.ready) return;
    const sw = el('input', { type: 'checkbox', role: 'switch' }), next = s.next || [];
    sw.checked = userSettings.errorShare !== 'off';
    sw.addEventListener('change', async () => {
      await saveSettings({ errorShare: sw.checked ? 'on' : 'off' }); sw.checked = userSettings.errorShare !== 'off';
      try { const now = await errorShareAsk(); draw(now); if (now.notice) errorShareNotice(now); } catch (e) { /* the switch is saved; the lines below it are as before */ }
    });
    box.hidden = false;
    box.replaceChildren(el('h2', {}, 'Help repair Pantheon'),
      el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, sw, el('strong', {}, 'Report errors and crashes')),
        el('p', { class: 'dim' }, 'On at first. When something goes wrong inside Pantheon, it reports which part failed, the error\'s text, the places in its own code, and the versions of Pantheon and Windows. Names, folders, addresses and ids are taken out on this PC first. Reports go while Warframe is closed. ', errorSharePrivacy())),
      el('p', { class: 'dim', role: 'status' }, s.sent ? s.sent + ' error' + PantheonFormat.s(s.sent) + ' reported, the last on ' + PantheonFormat.when(s.lastAt, 'date') + '.' : 'Nothing reported.'));
    if (next.length) box.append(errorShareNext(next));
  };
  errorShareAsk().then(draw, () => { });
  return box;
}

// ---- errors of the page's own scripts ----
// Told to the helper, which keeps them with its own on this PC (problems\problems.jsonl); whether they go further is the
// switch above. The places in a stack: "name file.js:12", only of files the helper served (no browser extension's).
function errorShareFrames(stack) {
  const out = [];
  for (const line of String(stack || '').split('\n')) {
    const m = /^\s*(?:at )?(?:async )?(.*?)[ (@]*https?:\/\/([^/\s]+)\/([^\s?:]*)(?:\?[^:\s]*)?:(\d{1,6})(?::\d+)?\)?\s*$/.exec(line);
    if (!m || m[2] !== location.host) continue;
    const file = m[3].split('/').pop() || 'index.html', name = m[1].replace(/[^A-Za-z0-9_$.<>-]/g, '').slice(0, 80);
    if (/^[A-Za-z0-9_.-]{1,56}\.(js|html)$/.test(file)) out.push((name + ' ' + file + ':' + m[4]).trim());
    if (out.length === 6) break;
  }
  return out;
}
const errorShareTold = new Map();   // what was told, and when: the same one at most once a minute, 50 different ones a page
function errorShareTell(error, text) {
  const message = String((error && error.message) || text || error || '').slice(0, 1000), at = Date.now();
  // Not faults: the browser's note that a layout took two rounds, a script of another site, a request the page dropped.
  if (!message || /^(ResizeObserver loop|Script error\.?$)/.test(message) || (error && error.name === 'AbortError')) return false;
  if (errorShareTold.has(message) ? at - errorShareTold.get(message) < 60000 : errorShareTold.size >= 50) return false;
  errorShareTold.set(message, at);
  fetch('/api/errors/page', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: String((error && error.name) || '').replace(/[^A-Za-z]/g, '').slice(0, 60), message, stack: errorShareFrames(error && error.stack) }) }).catch(() => { });   // the helper is gone: nobody to tell
  return true;
}

// Called once by main.js at its end: two minutes after the page opened, then every hour.
function errorShareStart() { setTimeout(errorShareCheck, 120000); setInterval(errorShareCheck, 3600000); }
// Listening from the moment this file is read, so an error while the page starts counts too.
window.addEventListener('error', e => { try { if (e.message) errorShareTell(e.error, e.message); } catch (x) { /* too early in the start to tell */ } });
window.addEventListener('unhandledrejection', e => { try { errorShareTell(e.reason); } catch (x) { /* the same */ } });
