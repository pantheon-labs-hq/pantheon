// Mitra: reports, the name directory, export and forget, through the relay's existing routes (social step 2; asked by
// the lead on 2026-12-20). engine/social-report.js builds what goes; this file asks the relay (through this PC's helper,
// relayCall in relay.js) and shows it:
//   Report: on a friend, a friend request and a friend's squad post: the relay's reasons, a note, and "Also block".
//     It names the key, the reason and what was reported; sealed evidence waits for the relay's report key.
//   Don't list my name: the You tab, under the relay card; sent after each mail check when it changed.
//   Export my data: the relay's answer saved as a file the player picks.
//   Forget me: after a typed confirmation, the relay deletes the key's data; this PC drops its relay state and disconnects.
'use strict';

const relayAccount = { exporting: false };

// ---------- Report ----------
// The Report button for one key. o: { id (the key), name, what: friend | request | squad, text (what it said) }.
// Shown only while connected (a report goes to the relay).
function reportButton(o) {
  if (typeof relayOn !== 'function' || !relayOn()) return null;
  return el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => reportWindow(o) }, 'Report');
}
// The report window: what is wrong (one of the relay's reasons), a note, and "Also block them".
function reportWindow(o) {
  const R = PantheonReport, w = socialWindow('Report ' + (o.name || 'a player'), socialRedraw);
  const pick = el('div', { class: 'share-picks', role: 'radiogroup', 'aria-label': 'What is wrong' },
    ...R.REASONS.map(r => el('label', { class: 'share-pick' }, el('input', { type: 'radio', name: 'report-reason', value: r.id }), el('span', {}, r.label))));
  const note = el('textarea', { class: 'field', rows: '3', maxlength: String(R.NOTE_MAX), placeholder: 'What happened (optional)', 'aria-label': 'What happened' });
  const block = el('input', { type: 'checkbox', checked: '' });
  const send = el('button', { class: 'btn btn-main', type: 'button' }, 'Send report');
  send.onclick = async () => {
    send.disabled = true;
    try {
      const chosen = pick.querySelector('input:checked');
      const r = await reportSend(o, chosen ? chosen.value : '', note.value);
      if (block.checked) await reportBlock(o);
      w.close();
      friendView.message = 'Report sent' + (r.id ? ' (number ' + r.id + ')' : '') + '.' + (block.checked ? ' ' + (o.name || 'They') + ' is blocked.' : '') + ' The moderator looks at child-safety reports first.';
      socialRedraw();
    } catch (e) { w.status.textContent = socialErr(e); send.disabled = false; }
  };
  w.box.append(
    el('p', {}, 'The relay\'s moderator gets the reason, your note and ' + (o.what === 'squad' ? 'the squad post\'s words' : o.what === 'post' ? 'the start of the post (200 characters)' : o.what === 'comment' ? 'the comment (200 characters)' : o.what === 'request' ? 'the request\'s note' : 'their friend code') + '. What friends share is sealed: the moderator cannot read it.'),
    pick, note, el('label', { class: 'share-pick' }, block, el('span', {}, 'Also block them (their requests and mail are refused from now on)')),
    el('div', { class: 'row-actions' }, send, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => w.close() }, 'Cancel')), w.status);
}
// Sends one report: { id } (the relay's report number). Throws with the relay's words when refused.
async function reportSend(o, reason, note) {
  const b = PantheonReport.build({ target: await relayFp(o.id), reason, what: o.what, text: o.text, note, hash: o.hash });
  if (!b.ok) throw new Error(b.error.charAt(0).toUpperCase() + b.error.slice(1) + '.');
  const r = await relayCall('POST', '/v1/report', b.body);
  if (!r.ok) throw new Error(relayError(r));
  return { id: r.body && r.body.id };
}
async function reportBlock(o) {
  if (o.what === 'request' && typeof requestsBlockRequest === 'function') return requestsBlockRequest(o.id);
  return socialBlock(o.id);
}

// ---------- "Don't list my name" ----------
// The name directory lists the in-game name of the card by default (exact name only, decided 2026-12-18);
// "Don't list my name" takes it out. What was last sent is me.nameListSent { list, name }; after each mail check (and
// at once when the box changes) the relay is told when that differs (POST /v1/name, signed by this PC's device key).
// A refusal (no name, the 7-day wait after a name change) is shown and tried again after 6 hours.
const RELAY_NAME_RETRY_MS = 6 * 3600 * 1000;
// (Fault pass, 2026-12-20) A relay that did not answer, was busy (a 429 that is not the name's own 7-day wait) or had
// trouble (5xx) is asked again after 30 minutes, not 6 hours: the refusal was not about the name.
const RELAY_NAME_BUSY_MS = 30 * 60 * 1000;
function relayNameRetryMs(r) {
  const what = r && r.body && r.body.error;
  return (!r || !r.status || r.status >= 500 || (r.status === 429 && what !== 'name_wait')) ? RELAY_NAME_BUSY_MS : RELAY_NAME_RETRY_MS;
}
async function relayNameSync(force) {
  if (typeof relayOn !== 'function' || !relayOn() || !relay.session) return { sent: false };
  const step = PantheonReport.nameStep(social.me);
  if (!step.send || (!force && Date.now() < (relayAccount.nameRetryAt || 0))) return { sent: false };
  const r = await relayCall('POST', '/v1/name', { list: step.want }, true);
  if (!r.ok) {
    relayAccount.nameRetryAt = Date.now() + relayNameRetryMs(r);
    relayAccount.nameProblem = relayError(r);
    return { sent: false, problem: relayAccount.nameProblem };
  }
  relayAccount.nameRetryAt = 0; relayAccount.nameProblem = '';
  social.me = Object.assign({}, social.me, { nameListSent: { list: step.want, name: step.want ? step.name : '' } });
  await socialSaveMe();
  return { sent: true, listed: step.want };
}
async function relaySetNameList(list) {
  social.me = Object.assign({}, social.me, { nameList: !!list });
  await socialSaveMe();
  return relayNameSync(true);
}
// The You tab's box under the relay card: the name listing (and, below, export and forget).
function relayAccountBox() {
  if (typeof relayOn !== 'function' || !relayOn()) return null;
  const status = el('p', { class: 'share-status', role: 'status' }, relayAccount.nameProblem ? 'The name listing did not change: ' + relayAccount.nameProblem : '');
  const name = (social.me.card && social.me.card.name) || '';
  const off = el('input', Object.assign({ type: 'checkbox' }, social.me.nameList === false ? { checked: '' } : {}));
  off.addEventListener('change', async () => {
    off.disabled = true; status.textContent = 'Telling the relay…';
    try {
      const r = await relaySetNameList(!off.checked);
      relayAccount.message = r.problem ? 'The name listing did not change: ' + r.problem : r.sent ? (r.listed ? 'Your name is listed: players who type it exactly find your card.' : 'Your name is no longer listed.') : '';
    } catch (e) { relayAccount.message = socialErr(e); }
    socialRedraw();
  });
  const parts = [el('h3', {}, 'Name search'),
    el('label', { class: 'share-pick' }, off, el('span', {}, 'Don\'t list my name',
      el('span', { class: 'dim' }, name ? 'Unticked, players who type "' + name + '" exactly can find your card and send a request. Nobody can browse the names.' : 'Your card has no in-game name, so there is nothing to list.'))),
    ...(typeof relayAccountExtras === 'function' ? relayAccountExtras() : []),
    relayAccount.message ? el('p', { class: 'dim' }, relayAccount.message) : null, status];
  relayAccount.message = '';
  return el('div', { class: 'relay-account', 'data-card': 'relay-account' }, ...parts.filter(Boolean));
}

// ---------- Export my data ----------
// Everything the relay holds for this key (GET /v1/export; the relay allows one a day), saved as a JSON file the player
// picks. The file holds the relay's own records (fingerprints, times, sizes); envelopes stay sealed, as on the relay.
async function relayExport() {
  if (relayAccount.exporting) return 'busy';
  relayAccount.exporting = true;
  try {
    const r = await relayCall('GET', '/v1/export');
    // (Fault pass) The relay's export limit (error 'limit'); another 429 (a busy relay) says so in relayError's words.
    if (!r.ok) throw new Error(r.status === 429 && r.body && r.body.error === 'limit' ? 'The relay gives one export a day. Try again tomorrow.' : relayError(r));
    const blob = new Blob([JSON.stringify(r.body, null, 2)], { type: 'application/json' });
    return await friendsSaveBlob(blob, PantheonReport.exportName(Date.now()), 'Pantheon relay data', 'application/json', '.json');
  } finally { relayAccount.exporting = false; }
}
function relayExportRow() {
  const status = el('span', { class: 'dim', role: 'status' });
  const btn = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Export my data');
  btn.onclick = async () => {
    btn.disabled = true; status.textContent = 'Asking the relay…';
    try {
      const how = await relayExport();
      status.textContent = how === 'saved' || how === 'downloaded' ? 'Saved: everything the relay holds for your identity.' : how === 'cancelled' ? 'Not saved.' : '';
    } catch (e) { status.textContent = socialErr(e); }
    btn.disabled = false;
  };
  return el('div', {}, el('h3', {}, 'Your data on the relay'),
    el('p', { class: 'dim' }, 'Save everything the relay holds for your identity as a file: your card, devices, sessions, what waits for you and what you published (sealed, as the relay keeps it), the send log, your reports and any actions on your identity. Once a day.'),
    el('div', { class: 'row-actions' }, btn, status));
}
function relayAccountExtras() { return [relayExportRow(), relayForgetRow()]; }

// ---------- Forget me ----------
// After a typed confirmation: the relay deletes everything for this key (POST /v1/forget, signed by this PC's device
// key; it keeps only a ban as a fingerprint, report-held send-log entries and the key log's hashes), then this PC
// forgets what only made sense with the relay (engine forgetLocal: the relay switch goes off, requests, refusals sent,
// presence, help parts' last publish, squad post and joins, the name listing sent; friends' help lines and presence
// kept in memory or in this browser) and drops the helper's session. The identity, friends, files and choices stay:
// connecting again later starts afresh on the relay.
async function relayForget() {
  const r = await relayCall('POST', '/v1/forget', {}, true);
  if (!r.ok) {
    const b = r.body || {};
    if (b.error === 'cooling_off') throw new Error('Not yet: the relay waits 72 hours after a PC is added or removed' + (b.until ? ', until ' + PantheonFormat.when(b.until, 'datetime') : '') + '.');
    throw new Error(relayError(r));
  }
  if (typeof postsBrowserKeep === 'function' && postsBrowserMine().length) await postsBrowserKeep([]);   // the relay signed them out
  social.me = PantheonReport.forgetLocal(social.me);
  await socialSaveMe();
  try { if (typeof HELP_KEY !== 'undefined') localStorage.removeItem(HELP_KEY); } catch (e) { /* storage off */ }
  if (typeof help !== 'undefined' && help) help.friends = {};
  if (typeof presence !== 'undefined' && presence) { presence.friends = {}; presence.mine = null; }
  Object.assign(relayAccount, { nameRetryAt: 0, nameProblem: '' });
  Object.assign(relay, { session: false, sessionExp: 0, mail: null, notices: [], live: null, liveSeen: null, lastSync: 0 });
  await relayHelper('/api/social/relay/address', { url: relay.isDefault ? '' : relay.url }).catch(() => null);   // drops the helper's session, as Disconnect does
  if (typeof relaySchedule === 'function') relaySchedule();
  return true;
}
function relayForgetRow() {
  const status = el('span', { class: 'dim', role: 'status' });
  const btn = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Forget me on this relay');
  btn.onclick = async () => {
    const ok = await gameConfirm('Forget me on this relay? It deletes your card, your name listing, what waits for you and what you published there, and Pantheon disconnects. Friends stop getting your updates through it. Your identity, friends and files stay on this PC. This cannot be undone.', 'FORGET');
    if (!ok) return;
    btn.disabled = true; status.textContent = 'Asking the relay…';
    try {
      await relayForget();
      friendView.message = 'The relay forgot your identity, and Pantheon disconnected. Connect again any time to start afresh.';
      socialRedraw();
    } catch (e) { status.textContent = socialErr(e); btn.disabled = false; }
  };
  return el('div', {}, el('h3', {}, 'Forget me'),
    el('p', { class: 'dim' }, 'Deletes everything the relay holds for your identity and disconnects. It keeps only what it must: a ban (as a fingerprint), entries a report needs, and its public log of key changes (as hashes).'),
    el('div', { class: 'row-actions' }, btn, status));
}
