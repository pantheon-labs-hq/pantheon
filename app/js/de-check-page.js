// The check against DE's public profile, on the page (plan 52). Asked: "run a daily check against what DE's
// player profile looks like against what Pantheon has so we can correct any discrepancies, fill any gaps, and
// improve Pantheon's accuracy", then "On by default. Filled from DE's data, opt-out."
// The helper reads the profile every two hours after the game was played on this PC, or at the interval the player
// chose (2026-12-19; once a local day before) (Update-PantheonDeWatch); when the account is loaded, this compares
// it with the inventory (engine/de-check.js), lays DE's values over it unless that is switched off, and sends the
// report to the helper once for each reading. Hermes's "Your data" tab shows the report; Settings has both switches.
// (2026-12-18, asked: "Correct these issues") Differences an older reading of DE's explains (standing, the Warframe
// equipped) are their own closed group, "Older in DE's reading", not disagreements; a reading more than 2 days old is
// said plainly, with why the helper's own read did not happen when it knows (the "watch" of /api/account/de-check).
'use strict';

// ranAt: when this page last ran the check (the account line goes by it, not by when DE's profile was read).
let deCheckState = { key: null, profileAt: 0, report: null, ranAt: 0, filled: 0, savedFor: null, days: [], problem: '', watch: null };

// Called by loadAccounts with the inventory as the helper keeps it; returns the inventory to build the account from.
// (2026-12-19, data convergence step 3) opts.fill === false: only the check (the report Hermes shows); the values are
// laid by the account record (PantheonAccount.fromRecord), which says how many it filled from DE (opts.filled).
async function deCheckRun(meta, inv, opts) {
  if (typeof PantheonDeCheck === 'undefined' || !meta || !inv) return inv;
  if (deCheckState.key !== meta.key) deCheckState = { key: meta.key, profileAt: 0, report: null, ranAt: 0, filled: 0, savedFor: null, days: [], problem: '', watch: null };
  if (userSettings.deCheck === 'off') { deCheckState.report = null; return inv; }
  let profile = null;
  // (2026-12-20, start requests) Only for an account with a DE profile read: the helper marks the account's entry
  // (profileAt) whenever it saves one (Pantheon.Profile.psm1), and the entry is read again at every refresh, so a
  // profile read later is asked for on the next one. With none, nothing is asked (it was a 404 at every start).
  if (meta.profileAt) { try { profile = await api('/api/account/file?key=' + meta.key + '&name=source-de-profile.json'); } catch (e) { profile = null; } }
  if (!profile || !profile.fetchedAt) { deCheckState.report = null; return inv; }
  let kept = null;
  try { kept = await api('/api/account/de-check?key=' + meta.key); } catch (e) { kept = null; }
  deCheckState.watch = (kept && kept.watch) || null;
  if (kept && kept.days) deCheckState.days = kept.days;
  let copies = null;   // null: could not be read, so what they would show is missing and the day's report is not kept
  try { copies = (await api('/api/account/profile-stats?key=' + meta.key)).copies || []; } catch (e) { copies = null; }
  const snapshotAt = Number(meta.sourceTime) || Number(meta.importedAt) || 0;
  const byId = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById : null;
  const A = typeof PantheonAccount !== 'undefined' ? PantheonAccount : null;
  const knownItem = byId ? id => byId.has(id) : null;
  const report = PantheonDeCheck.compare({
    profile, inventory: inv, snapshotAt, copies: copies || [],
    ledger: typeof accountMissions !== 'undefined' ? accountMissions : [],
    names: id => (byId && byId.get(id) ? byId.get(id).name : null),
    knownItem,
    syndicate: A && A.syndicateName ? A.syndicateName : null,
    activeFrame: deCheckActiveFrame(inv)
  });
  const byRecord = !!(opts && opts.fill === false);
  const laid = userSettings.deFill === 'off' ? { inv, filled: 0 } : byRecord ? { inv, filled: Number(opts.filled) || 0 } : PantheonDeCheck.fill(inv, profile, snapshotAt, { knownItem });
  Object.assign(deCheckState, { profileAt: profile.fetchedAt, report, ranAt: Date.now(), filled: laid.filled, problem: '' });
  if (copies && deCheckState.savedFor !== profile.fetchedAt + '|' + snapshotAt) deCheckSave(meta.key, report, laid.filled, kept, snapshotAt);
  return laid.inv;
}

// The Warframe of the loadout the game has on (the inventory's current preset), or null.
function deCheckActiveFrame(inv) {
  try {
    const cur = inv.CurrentLoadOutIds && inv.CurrentLoadOutIds[0], id = cur && (cur.$oid || cur);
    const presets = inv.LoadOutPresets && inv.LoadOutPresets.NORMAL;
    const p = Array.isArray(presets) ? presets.find(x => x && x.ItemId && (x.ItemId.$oid || x.ItemId) === id) : null;
    const sid = p && p.s && p.s.ItemId && (p.s.ItemId.$oid || p.s.ItemId);
    const suit = sid && Array.isArray(inv.Suits) ? inv.Suits.find(x => x && x.ItemId && (x.ItemId.$oid || x.ItemId) === sid) : null;
    return suit ? suit.ItemType : null;
  } catch (e) { return null; }
}

// (Bug hunt 3, BH3-062) Whether the report is to be saved: once for each reading of the profile and each copy of the
// account. A kept report for the same reading is left as it is unless the copy was imported after it was kept (the
// helper keeps when it saved, "at"); a newer import the same day had not been saved into the day's report.
function deCheckSaveDue(kept, report, snapshotAt) {
  const k = kept && kept.report;
  if (!k || Number(k.profileAt) !== Number(report.at)) return true;
  return Number(snapshotAt) > Number(k.at);
}

async function deCheckSave(key, report, filled, kept, snapshotAt) {
  // Once for each reading of the profile and copy of the account (deCheckSaveDue).
  const savedFor = report.at + '|' + (Number(snapshotAt) || 0);
  try {
    if (!kept) kept = await api('/api/account/de-check?key=' + key);
    deCheckState.days = kept.days || [];
    if (!deCheckSaveDue(kept, report, snapshotAt)) { deCheckState.savedFor = savedFor; return; }
    const r = await fetch('/api/account/de-check/save', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, report: { profileAt: report.at, newer: report.newer, filled, lines: report.lines } }) });
    if (r.ok) { deCheckState.savedFor = savedFor; const d = await r.json(); if (d.day && deCheckState.days.indexOf(d.day) < 0) deCheckState.days.unshift(d.day); }
    else deCheckState.problem = 'The report was not kept (' + r.status + ').';
  } catch (e) { deCheckState.problem = 'The report was not kept.'; }
}

// One line for Muninn's account bar and Home: null when there is nothing to say.
function deCheckLine(forHome) {
  const r = deCheckState.report;
  if (!r || userSettings.deCheck === 'off') return null;
  // (Bug hunt 3, BH3-061) "Today" is when the check ran; the reading's own date is named when it is from another day
  // (a check run today against an 11-day-old reading had said "Last checked" 11 days ago).
  const ran = Number(deCheckState.ranAt) || Number(r.at), day = t => new Date(t).toDateString();
  const today = day(Date.now()) === day(ran), read = day(r.at) === day(ran) ? '' : ' (DE\'s profile read ' + new Date(r.at).toLocaleDateString(PantheonFormat.locale()) + ')';
  if (forHome && !r.counts.disagree) return null;
  const said = r.counts.disagree ? r.counts.disagree + ' disagreement' + PantheonFormat.s(r.counts.disagree) + ' with DE\'s profile' : 'no disagreements';
  return el('p', { class: 'dim de-check-line no-names' }, (today ? 'Checked against DE\'s profile today' : 'Last checked against DE\'s profile ' + new Date(ran).toLocaleDateString(PantheonFormat.locale())) + read + ': ' + said + '. ',
    el('a', { href: '#', onclick: e => { e.preventDefault(); PantheonBlocks.rememberTab('hermes', 'yours'); show('hermes'); } }, 'See the check'));
}

// Hermes, "Your data": the last check, its counts and its lines, disagreements first.
function deCheckBox() {
  const r = deCheckState.report, kinds = { disagree: 'Disagreements', gap: 'Filled gaps', behind: 'Behind DE', older: 'Older in DE\'s reading' }, order = ['disagree', 'gap', 'behind', 'older'];
  const parts = [el('h2', {}, 'Checked against DE\'s profile')];
  if (userSettings.deCheck === 'off') return el('section', { class: 'section de-check' }, ...parts, el('p', { class: 'dim' }, 'Off (Settings, Data and sites).'));
  if (!r) return el('section', { class: 'section de-check' }, ...parts, el('p', { class: 'dim' }, 'Not checked yet: the account needs its public profile linked (Muninn); after that the check runs every ' + deCheckHours() + ' after you\'ve played.'));
  // (Bug hunt 3, BH3-060) The same moment, or a copy with no time, is said as such, not as "older".
  const age = { newer: ', newer than Pantheon\'s copy. ', older: ', older than Pantheon\'s copy. ', same: ', at the same moment as Pantheon\'s copy. ', unknown: '; when Pantheon\'s copy was read is not known. ' }[r.when || (r.newer ? 'newer' : 'older')];
  parts.push(el('p', { class: 'dim' }, 'DE\'s profile read ' + new Date(r.at).toLocaleString(PantheonFormat.locale()) + age +
    (userSettings.deFill === 'off' ? 'Filling from DE is off.' : deCheckState.filled + ' value' + PantheonFormat.s(deCheckState.filled) + ' filled from DE.') + (deCheckState.problem ? ' ' + deCheckState.problem : '')));
  const stale = PantheonDeCheck.stale ? PantheonDeCheck.stale(r.at, Date.now(), deCheckState.watch, deCheckHours()) : null;
  if (stale) parts.push(el('p', { class: 'de-check-stale' }, stale));
  parts.push(el('div', { class: 'de-check-counts' }, ...order.map(k => el('span', { class: 'chip ' + (k === 'disagree' && r.counts[k] ? 'chip-warn' : '') }, kinds[k] + ': ' + (r.counts[k] || 0)))));
  for (const k of order) {
    const lines = r.lines.filter(l => l.kind === k);
    if (!lines.length) continue;
    const shown = lines.slice(0, 200);
    const rows = shown.map(l => el('tr', {}, el('td', {}, l.label), el('td', { class: 'num' }, deCheckValue(l.ours)), el('td', { class: 'num' }, deCheckValue(l.theirs)), el('td', { class: 'dim' }, l.note),
      el('td', {}, k === 'disagree' ? el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', onclick: ev => deCheckCopy(l, ev.currentTarget) }, 'Copy for a fix') : '')));
    parts.push(el('details', { class: 'de-check-kind', open: k === 'disagree' ? '' : null }, el('summary', {}, kinds[k] + ' (' + lines.length + ')'),
      el('table', { class: 'table no-names' }, el('thead', {}, el('tr', {}, el('th', {}, 'What'), el('th', {}, 'Pantheon'), el('th', {}, 'DE'), el('th', {}, 'Why'), el('th', {}, ''))), el('tbody', {}, ...rows)),
      lines.length > shown.length ? el('p', { class: 'dim' }, (lines.length - shown.length) + ' more not shown.') : ''));
  }
  if (!r.lines.length) parts.push(el('p', {}, 'Pantheon and DE\'s profile agree on everything compared.'));
  return el('section', { class: 'section de-check' }, ...parts);
}

// The profile read interval as words: "two hours", "1.5 hours".
function deCheckHours() {
  const h = (Number(userSettings.deCheckMinutes) || 120) / 60;
  return h === 2 ? 'two hours' : h === 1 ? 'hour' : (Math.round(h * 100) / 100) + ' hours';
}

function deCheckValue(v) { return v == null ? '-' : typeof v === 'number' ? v.toLocaleString(PantheonFormat.locale()) : String(v); }

async function deCheckCopy(line, button) {
  const ver = typeof dataStatus !== 'undefined' && dataStatus && dataStatus.current ? dataStatus.current.build : '';
  try { await navigator.clipboard.writeText(PantheonDeCheck.fixText(line, ver)); button.textContent = 'Copied'; } catch (e) { button.textContent = 'Not copied'; }
}
