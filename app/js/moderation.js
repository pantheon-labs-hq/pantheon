// Pantheon: the relay moderator's report queue, Mitra's Moderation tab (piece 6, moderation; asked through the lead
// session on 2026-12-22, on the owner's word). It is there only when a moderator key file is chosen on this PC (Settings,
// Data and sites, "Relay moderation"; planning relay-console.md, option 1). Moderation only: no statistics.
// What it does: reads the open reports (POST /v1/admin/reports) in lanes, child safety first and the oldest first in each,
// with the reason, the note and the reported words, the keys' ages and past actions; warns, limits, bans, lifts and
// closes reports through the relay's /v1/admin actions, each with its statement of reasons and a confirmation.
// The key: the helper keeps only where the file is. For each call the page asks the helper for the file's text, signs
// the one request with it (engine/social-moderation.js) and drops it; it is never stored, logged or sent. The relay
// gets only the signature (X-Pnth-Admin), through the helper, to the relay address set on the You tab.
// The count of waiting reports is read again every 15 minutes while Pantheon is in front.

const modState = { key: null, reports: null, at: 0, problem: '', busy: false, host: '', info: null, actions: {}, timer: null, message: '' };

async function modHelperGet(path) {
  const answer = await fetch(path, { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' });
  return { ok: answer.ok, status: answer.status, body: await answer.json().catch(() => ({})) };
}

// Whether a key file is chosen (and still readable). Redraws Mitra and Settings when that changed.
async function modLoadKey() {
  try {
    const r = await modHelperGet('/api/social/moderator');
    const was = modState.key && modState.key.ok;
    modState.key = r.ok ? r.body : { chosen: false, ok: false, name: '', problem: '' };
    if (!!modState.key.ok !== !!was) { modState.reports = null; modRedraw(); }
    if (modState.key.ok) modStartTimer(); else modStopTimer();
  } catch (e) { modState.key = { chosen: false, ok: false, name: '', problem: '' }; }
  return modState.key;
}
function modOn() { return !!(modState.key && modState.key.ok); }
function modRedraw() { if (typeof current !== 'undefined' && (current === 'friends' || current === 'settings')) show(current); }
function modStartTimer() {
  if (modState.timer) return;
  modState.timer = setInterval(() => { if (modOn() && document.visibilityState === 'visible' && !modState.busy) modLoadQueue(true); }, 15 * 60000);
}
function modStopTimer() { if (modState.timer) clearInterval(modState.timer); modState.timer = null; }

// The relay's host (signed into each request) and its info (contact, reportKey), read through the helper.
// (Review 0.1.92, #4) Read for every call: the relay address can change on Mitra's You tab, and a host kept from the
// old relay made every signature fail at the new one (told as a clock problem). The helper holds the info of the
// address in use for 10 minutes, so this asks no relay. A new relay's queue starts empty: the old one's reports and
// past actions are let go.
async function modRelayInfo() {
  const i = await relayHelper('/api/social/relay/info', {});
  if (!i.ok || !i.info || typeof i.info.host !== 'string') throw new Error('Pantheon could not read the relay\'s address details (/v1/info). Check the relay address on Mitra\'s You tab.');
  const host = i.info.host.toLowerCase();
  if (modState.host && host !== modState.host) Object.assign(modState, { reports: null, actions: {}, at: 0, problem: '', message: '' });
  modState.info = i.info; modState.host = host;
  return modState.info;
}

// One signed call to /v1/admin/<action>. The key file's text is read for this signature only and dropped.
// (Ptah's reading of review 0.1.92 #4) under: the relay host a window was opened under (its report came from that
// relay's queue). If the address changed since, the call is not signed or sent: the report's id and key belong to the
// other relay, and acting on them here could warn, ban or erase someone else.
const MOD_RELAY_CHANGED = 'The relay changed: read the queue again.';
async function modCall(action, body, under) {
  await modRelayInfo();
  if (under !== undefined && under !== modState.host) return { ok: false, status: 0, body: { error: 'relay_changed', message: MOD_RELAY_CHANGED } };
  const k = await modHelperGet('/api/social/moderator/key');
  if (!k.ok || !k.body || !k.body.key) throw new Error((k.body && k.body.problem) || 'The key file could not be read.');
  const path = '/v1/admin/' + action, bodyText = JSON.stringify(body || {});
  let h = await PantheonModeration.adminHeader({ keyText: k.body.key, method: 'POST', path, body: bodyText, host: modState.host, now: Date.now() });
  k.body.key = '';
  if (!h.ok) throw new Error(h.error);
  const header = h.header; h = null;
  return relayHelper('/api/social/relay', { method: 'POST', path, body: bodyText, session: false, admin: header });
}
// A window whose relay changed stays off: its report is not on the relay in use.
function modChanged(r) { return !!(r && r.body && r.body.error === 'relay_changed'); }
// The relay's refusal in words, with what to do about the two a moderator can fix.
function modError(r) {
  const code = r && r.body && r.body.error;
  if (code === 'relay_changed') return MOD_RELAY_CHANGED;
  if (r && r.status === 403 && code === 'not_admin' && /Only an admin/.test(String(r.body.message || ''))) return r.body.message;
  if (r && r.status === 403 && code === 'not_admin') return 'The relay does not know this key: its public half is not in the relay\'s ADMIN_KEYS or MOD_KEYS. Check you chose the right key file.';
  // (2026-12-23) The relay takes each signed request once. Every press signs anew, so this means the same request
  // reached it twice (an answer lost on the way, then sent again): it may well have been done.
  if (r && r.status === 401 && code === 'auth_replay') return 'That action was already sent to the relay. Refresh the queue to see where it stands before you do it again.';
  if (r && r.status === 401) return 'The relay did not accept the signature. If this PC\'s clock is more than 5 minutes off, set it right (Windows: Settings, Time, Sync now) and try again.';
  return relayError(r);
}

// The open reports. quiet: only the count is wanted (the timer); the page is redrawn only if it is open.
async function modLoadQueue(quiet) {
  if (modState.busy) return;
  modState.busy = true;
  try {
    const r = await modCall('reports', { state: 'open' });
    if (!r.ok) { modState.problem = modError(r); if (!quiet) modState.reports = modState.reports || null; }
    else { modState.reports = Array.isArray(r.body && r.body.reports) ? r.body.reports : []; modState.problem = ''; modState.at = Date.now(); }
  } catch (e) { modState.problem = 'Pantheon could not reach the relay to read the reports: ' + ((e && e.message) || e) + ' Try again in a few minutes.'; }
  finally { modState.busy = false; }
  modRedraw();
}
function modCount() { return Array.isArray(modState.reports) ? modState.reports.length : 0; }

// ---- Mitra's Moderation tab ----
function moderationTab() {
  const M = PantheonModeration, parts = [];
  parts.push(el('p', { class: 'dim' }, 'The relay\'s open reports, child safety first, the oldest first in each group. You are signed in with the key file ' + (modState.key.name || '') + ' (read only to sign each request; never kept).'));
  if (modState.message) parts.push(plainStatus(modState.message));
  if (modState.problem) parts.push(el('p', { class: 'social-note', role: 'alert' }, modState.problem));
  if (modState.reports === null) {
    if (!modState.busy && !modState.problem) modLoadQueue();
    parts.push(el('p', { class: 'dim', role: 'status' }, modState.problem ? 'The reports could not be read.' : 'Reading the relay\'s reports\u2026'));
    parts.push(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { modState.problem = ''; modLoadQueue(); } }, 'Try again'));
    return parts;
  }
  const q = M.queue(modState.reports, Date.now());
  parts.push(el('p', {}, q.count ? q.count + (q.count === 1 ? ' report is' : ' reports are') + ' waiting.' : 'No reports are waiting.',
    ' Read ' + M.span(Date.now() - modState.at) + ' ago. ', el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: modState.busy ? '' : null, onclick: () => modLoadQueue() }, 'Read again')));
  if (q.count >= 100) parts.push(el('p', { class: 'dim' }, 'The relay sends at most 100 at a time: close some to see the rest.'));
  for (const lane of q.lanes) {
    if (!lane.items.length) continue;
    const sec = el('section', { class: 'section', 'data-lane': lane.id }, el('h2', {}, lane.label + ' (' + lane.items.length + ')'));
    if (lane.first) sec.append(el('p', { class: 'social-note', role: 'note' }, lane.first, ' The steps are in the child-safety procedure (planning notes, 47-child-safety-procedure.md).'));
    sec.append(el('ul', { class: 'plain mod-list' }, ...lane.items.map(modReportItem)));
    parts.push(sec);
  }
  const ev = M.evidenceState(modState.info);
  parts.push(plainDetails('mod-evidence', 'Sealed evidence', el('p', { class: 'dim' }, ev.text)));
  return parts;
}

function modReportItem(r) {
  const M = PantheonModeration, short = fp => fp ? fp.slice(0, 16) + '\u2026' : 'unknown';
  const li = el('li', { class: 'mod-report', 'data-report': String(r.id) });
  li.append(el('h3', {}, '#' + r.id + ' \u00b7 ' + r.reasonLabel + ' \u00b7 ' + M.span(r.age) + ' ago'));
  li.append(el('p', {}, r.what ? 'About ' + r.what + '.' : 'What was reported is not named.'));
  if (r.said) li.append(el('p', {}, 'It said: ', el('q', { class: 'mod-said' }, r.said)));
  li.append(r.own ? el('p', {}, 'The reporter wrote: ', el('q', {}, r.own)) : el('p', { class: 'dim' }, 'The reporter wrote nothing of their own.'));
  li.append(el('p', { class: 'dim' }, M.recordText(r.record)));
  if (r.sealed) li.append(el('p', { class: 'dim' }, 'Sealed evidence is attached; Pantheon cannot open it yet.'));
  const pastBox = el('div', { class: 'mod-past' });
  const past = modState.actions[r.target];
  if (past) pastBox.append(past.length ? el('ul', { class: 'plain' }, ...past.map(a => el('li', {}, M.actionLine(a, t => PantheonFormat.when(Number(t)))))) : el('p', { class: 'dim' }, 'No past actions.'));
  li.append(el('p', {}, 'Reported key: ', el('code', { title: r.target }, short(r.target)), ' \u00b7 ',
    r.targetGone ? 'its identity is gone from the relay (forgotten, or never made)' : 'made ' + M.span(r.targetAge) + ' ago',
    ' \u00b7 ' + (r.pastActions ? PantheonFormat.plural(r.pastActions, 'past action') : 'no past actions') + ' ',
    r.pastActions && !past ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => modLoadActions(r.target) }, 'Show them') : null));
  li.append(pastBox);
  li.append(el('p', { class: 'dim' }, 'Reporter: ', el('code', { title: r.by }, short(r.by)), r.byAge === null ? ' (gone)' : ', made ' + M.span(r.byAge) + ' ago',
    r.weight === null ? '' : ' \u00b7 weight ' + r.weight + (r.weight < 1 ? ' (a new or often-dismissed reporter counts for less)' : '')));
  const row = el('div', { class: 'mod-actions' });
  for (const kind of Object.keys(M.ACTIONS)) row.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: r.target ? null : '', onclick: () => modActionWindow(kind, r) }, M.ACTIONS[kind].label));
  row.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: r.target && !r.targetGone ? null : '', onclick: () => modEraseWindow(r) }, 'Erase (under 13)'));
  for (const state of Object.keys(M.RESOLVE)) row.append(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => modResolveWindow(state, r) }, M.RESOLVE[state].label));
  li.append(row);
  return li;
}

async function modLoadActions(fp) {
  try {
    const r = await modCall('actions', { fp });
    if (!r.ok) { modState.message = modError(r); }
    else modState.actions[fp] = Array.isArray(r.body && r.body.actions) ? r.body.actions : [];
  } catch (e) { modState.message = 'Pantheon could not reach the relay: ' + ((e && e.message) || e); }
  modRedraw();
}

// A warn, limit, ban or lift: the rule, the statement of reasons the player gets (the relay adds where to appeal), and a
// confirmation. For a child-safety report it reminds the moderator of the procedure first.
function modActionWindow(kind, r) {
  const M = PantheonModeration, a = M.ACTIONS[kind];
  const win = socialWindow(a.verb);
  const rule = el('select', { 'aria-label': 'The rule broken' }, ...M.RULES.map(x => el('option', { value: x.id, selected: x.id === (M.RULE_FOR_REASON[r.reason] || 'rule1') ? '' : null }, x.label)));
  const notice = el('textarea', { rows: '6', maxlength: '2000', 'aria-label': 'The statement of reasons the player gets' });
  let edited = false;
  const fill = () => { if (!edited) notice.value = M.noticeFor(kind, { rule: rule.value }); };
  notice.addEventListener('input', () => { edited = true; });
  rule.addEventListener('change', fill);
  fill();
  const child = r.lane === 'child';
  const close = el('input', { type: 'checkbox', checked: child || kind === 'unban' ? null : '', disabled: child ? '' : null });
  const sure = el('input', { type: 'checkbox' });
  const send = el('button', { class: 'btn', type: 'button', disabled: '' }, a.verb);
  const req = M.requestId();   // (2026-12-23) the same for every press of this window: the relay takes the action once
  const under = modState.host;   // the relay this report came from
  sure.addEventListener('change', () => { send.disabled = !sure.checked; });
  if (child && kind !== 'unban') win.box.append(el('p', { class: 'social-note', role: 'note' }, 'Child safety: report to NCMEC first (report.cybertip.org) and keep this report open until you have. The player\'s notice never says that anyone else was told.'));
  if (kind !== 'unban') win.box.append(el('label', { class: 'field' }, 'The rule broken ', rule));
  win.box.append(el('label', { class: 'field' }, 'What the player is told (the relay adds where to write to appeal) ', notice));
  win.box.append(el('p', { class: 'dim' }, 'Key ' + r.target.slice(0, 16) + '\u2026, report #' + r.id + '.' + (a.days === 0 ? ' A ban for good ends only when it is lifted.' : a.days ? ' It ends by itself after ' + a.days + ' days.' : kind === 'warn' ? ' A warning lasts 90 days.' : '')));
  win.box.append(el('label', {}, close, child ? ' Close the report as acted on (not for child safety: close it after the NCMEC report)' : ' Also close the report as acted on'));
  win.box.append(el('label', {}, sure, ' I have read the report, and this is my decision.'));
  win.box.append(el('div', { class: 'share-actions' }, send), win.status);
  send.addEventListener('click', async () => {
    const b = M.actionBody(kind, { fp: r.target, rule: rule.value, notice: notice.value, report: r.id, req });
    if (!b.ok) { win.status.textContent = b.error; return; }
    send.disabled = true; win.status.textContent = 'Sending\u2026';
    let res;
    try { res = await modCall(b.action, b.body, under); }
    catch (e) {
      // The answer was lost: the relay may have taken the action. A relay with request ids (2026-12-23) takes a
      // second press as the same action; an older one takes every newly signed request, so the moderator is told to look
      // at the key's past actions first.
      win.status.textContent = 'Pantheon could not reach the relay: ' + ((e && e.message) || e) + ' The action may have reached it: refresh the queue and look at this key\'s past actions before you send it again.';
      send.disabled = false; return;
    }
    if (!res.ok) { win.status.textContent = modError(res); send.disabled = modChanged(res); return; }
    // (Review 0.1.92, #3) The action is done from here on: the button stays off, and closing the report is a step of
    // its own. Before, a failed close (a dropped connection) was told as "could not reach the relay" with the button on
    // again, and a second press warned, limited or banned the player a second time.
    let done = res.body && res.body.again ? a.label + ': already done by an earlier press (its answer was lost); the player was not sent the statement again.'
      : a.label + ': done. The player was sent the statement of reasons.';
    if (close.checked && !child) {
      try {
        const c = await modCall('resolve', M.resolveBody('actioned', r.id).body, under);
        done += c.ok ? ' Report #' + r.id + ' is closed.' : ' The report could not be closed: ' + modError(c);
      } catch (e) { done += ' The report could not be closed: ' + ((e && e.message) || e) + ' Close it from the queue.'; }
    }
    modState.message = done; delete modState.actions[r.target];
    win.close(); modLoadQueue();
  });
}

// Erasing a player known to be under 13 (admin keys only): the relay bans the key for good and deletes everything else
// it holds for it. Open reports, and what they hold, are kept. Two ticks; it cannot be undone.
function modEraseWindow(r) {
  const M = PantheonModeration;
  const win = socialWindow('Erase a player under 13');
  const under = modState.host;   // the relay this report came from
  win.box.append(el('p', {}, 'Key ' + r.target.slice(0, 16) + '\u2026. The relay bans this key for good and deletes everything else it holds for it: its card, PCs, name, mail, shared parts and closed reports. It keeps only the ban and any report still open, with what that report holds. No notice can be sent: the mailbox goes too. This cannot be undone.'));
  if (r.lane === 'child') win.box.append(el('p', { class: 'social-note', role: 'note' }, 'Child safety: if this report shows a child at risk, report to NCMEC first. The open report and what it holds are kept either way.'));
  const why = el('input', { type: 'checkbox' }), sure = el('input', { type: 'checkbox' });
  const send = el('button', { class: 'btn', type: 'button', disabled: '' }, 'Erase this identity');
  const both = () => { send.disabled = !(why.checked && sure.checked); };
  why.addEventListener('change', both); sure.addEventListener('change', both);
  win.box.append(el('label', {}, why, ' I have good reason to believe this player is under 13.'), el('label', {}, sure, ' I understand this cannot be undone.'));
  win.box.append(el('div', { class: 'share-actions' }, send), win.status);
  send.addEventListener('click', async () => {
    const b = M.eraseBody(r.target, r.id);
    if (!b.ok) { win.status.textContent = b.error; return; }
    send.disabled = true; win.status.textContent = 'Sending\u2026';
    try {
      const res = await modCall('erase', b.body, under);
      if (!res.ok) { win.status.textContent = modError(res); send.disabled = modChanged(res); return; }
      modState.message = 'Key ' + r.target.slice(0, 16) + '\u2026 is erased and banned for good. Report #' + r.id + ' is still open: close it when you are done.';
      delete modState.actions[r.target]; win.close(); modLoadQueue();
    } catch (e) { win.status.textContent = 'Pantheon could not reach the relay: ' + ((e && e.message) || e); send.disabled = false; }
  });
}

// Closing a report: what it means, and a confirmation. A child-safety report asks whether NCMEC was told first.
function modResolveWindow(state, r) {
  const M = PantheonModeration, x = M.RESOLVE[state];
  const win = socialWindow(x.verb);
  const under = modState.host;   // the relay this report came from
  const what = { actioned: 'You acted on it (or will, by another report).', dismissed: 'Nothing in it breaks the rules. The relay stops keeping the reported message\'s send record for a year.', abuse: 'The report was made to harass or flood: it lowers the weight of this reporter\'s next reports.' }[state];
  win.box.append(el('p', {}, 'Report #' + r.id + ' (' + r.reasonLabel + '). ' + what + ' A closed report is deleted a year after it is closed.'));
  const sure = el('input', { type: 'checkbox' });
  const send = el('button', { class: 'btn', type: 'button', disabled: '' }, x.verb);
  sure.addEventListener('change', () => { send.disabled = !sure.checked; });
  win.box.append(el('label', {}, sure, r.lane === 'child' ? ' If it showed a child at risk, I have reported it to NCMEC first.' : ' I have read the report, and this is my decision.'));
  win.box.append(el('div', { class: 'share-actions' }, send), win.status);
  send.addEventListener('click', async () => {
    const b = M.resolveBody(state, r.id);
    if (!b.ok) { win.status.textContent = b.error; return; }
    send.disabled = true; win.status.textContent = 'Sending\u2026';
    try {
      const res = await modCall('resolve', b.body, under);
      if (!res.ok) { win.status.textContent = modError(res); send.disabled = modChanged(res); return; }
      modState.message = 'Report #' + r.id + ' is closed.'; win.close(); modLoadQueue();
    } catch (e) { win.status.textContent = 'Pantheon could not reach the relay: ' + ((e && e.message) || e); send.disabled = false; }
  });
}

// ---- Settings: choosing the key file ----
function renderModeratorKey() {
  const k = modState.key;
  if (k === null) modLoadKey().then(() => modRedraw());
  const sec = el('section', { class: 'section' }, el('h2', {}, 'Relay moderation'),
    el('p', { class: 'dim' }, 'Only for the relay\'s moderators. Choose your moderator key file (the one the relay\'s make-key tool wrote) to see the Moderation tab on Mitra. Pantheon keeps only where the file is, reads it only to sign each moderation request, and never copies, logs or sends it.'));
  if (k && k.chosen) sec.append(el('p', {}, k.ok ? 'Key file chosen: ' + k.name + '.' : 'Key file ' + k.name + ': ' + k.problem));
  else if (k && k.problem) sec.append(el('p', { role: 'status' }, k.problem));
  const pick = async body => {
    await relayHelper('/api/social/moderator', body);
    for (let i = 0; i < 600; i++) {   // the Choose window: asked each half second until it is closed (5 minutes at most)
      const s = await modLoadKey();
      if (!s.picking) break;
      await new Promise(done => setTimeout(done, 500));
    }
    modRedraw();
  };
  sec.append(el('div', { class: 'share-actions' },
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: k && k.picking ? '' : null, onclick: () => pick({ pick: true }) }, k && k.chosen ? 'Choose another key file' : 'Choose the key file'),
    k && k.chosen ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: k.picking ? '' : null, onclick: () => { modState.reports = null; modState.actions = {}; pick({ forget: true }); } }, 'Forget the key file') : null));
  return sec;
}
