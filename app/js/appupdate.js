// Pantheon's own updates on the page (s57, 2026-12-02; the owner: "App looks for updates and notifies user update is
// available via message from Cephalon and red pip 'version x is available for download, click here to update' ... Opt-in
// auto update if setting is toggled on ... Settings gets a new 'Update' tab"). The helper does the asking and installing
// (helper\Pantheon.AppUpdate.psm1, /api/appupdate...); this file shows it: the Cephalon's message in the corner with a red
// pip, a red pip on "All pages" and on Settings, and Settings > Update. Uses main.js (el, api, postJson, show, current,
// formatLocal, plainDetails, saveSettings, userSettings) and blocks.js (PantheonBlocks.rememberTab).
// (2026-12-27, the owner) A new version is downloaded as soon as it is seen and goes in by itself between missions; while
// Pantheon is the window in front, a pop-up asks first (appUpdateAsk).
// (2026-12-24) A development folder set up for it gets its updates from its own git remote instead (channel 'dev').
'use strict';

let appUpdate = null;          // /api/appupdate's answer; null until asked
let appUpdateBusy = '';        // 'check' or 'install' while one runs
let appUpdateNote = '';
const APP_UPDATE_SEEN = 'pantheon.appUpdateSeen';   // the version whose message was closed

async function appUpdateLoad() {
  try { appUpdate = await api('/api/appupdate'); } catch (e) { /* the helper does not know it (an older helper) */ }
  appUpdateShow();
}
const appUpdateIsDev = () => !!(appUpdate && appUpdate.channel === 'dev');
// Whether a newer version is out (and, in a development folder, only told).
function appUpdateAvailable() { return !!(appUpdate && appUpdate.available); }

// The red pips and the Cephalon's message, drawn from what is known.
function appUpdateShow() {
  const on = appUpdateAvailable();
  // A development folder's tab says so (main.js's show() names it the same way from then on).
  if (appUpdate && appUpdate.developer && !/\(dev build\)$/.test(document.title)) document.title = document.title.replace(/Pantheon$/, 'Pantheon (dev build)');
  document.body.classList.toggle('has-app-update', on);
  let box = document.getElementById('appUpdateNotice');
  let seen = ''; try { seen = localStorage.getItem(APP_UPDATE_SEEN) || ''; } catch (e) { seen = ''; }
  if (!on || seen === appUpdate.latest || (typeof current !== 'undefined' && current === 'settings')) { if (box) box.remove(); return; }
  if (!box) { box = el('aside', { id: 'appUpdateNotice', class: 'upd-notice', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const open = () => { box.remove(); PantheonBlocks.rememberTab('settings', 'update'); show('settings'); };
  box.replaceChildren(
    el('div', { class: 'upd-head' }, el('span', { class: 'upd-mark', 'aria-hidden': 'true' }, '◈'), el('b', {}, 'Cephalon Metis'), el('span', { class: 'upd-pip', 'aria-hidden': 'true' }),
      el('button', { class: 'btn btn-quiet btn-tiny upd-close', type: 'button', 'aria-label': 'Close this message until the next version', onclick: () => { try { localStorage.setItem(APP_UPDATE_SEEN, appUpdate.latest); } catch (e) { } box.remove(); } }, '✕')),
    el('button', { class: 'upd-body', type: 'button', onclick: open }, (appUpdateIsDev() ? 'Dev build ' + appUpdate.latest + ' is ready. ' : 'Version ' + appUpdate.latest + (appUpdate.downloaded ? ' is downloaded and ready. ' : ' is available for download. ')), el('u', {}, 'Click here to update.')));
}

// The pop-up. main.js hands over what the helper's /api/status says each minute, and as soon as Pantheon is in front again:
// the version that is downloaded and waits only for the player's word, or ''. "Not now" holds until this page is loaded
// again or another version waits; the helper installs it by itself once Pantheon isn't in front, which the pop-up says.
let appUpdateNotNow = '';
const appUpdateDialog = () => document.querySelector('dialog.upd-ask');
function appUpdateAsk(version) {
  const open = appUpdateDialog();
  if (open && (open.dataset.busy || open.dataset.version === version)) return null;
  if (open) open.remove();
  if (!version || version === appUpdateNotNow || appUpdateBusy) return null;
  const said = el('p', { class: 'dim', role: 'status', hidden: '' }), row = el('div', { class: 'row-actions' });
  const dlg = el('dialog', { class: 'share-dialog upd-ask', tabindex: '-1', 'aria-label': 'Install the update', 'data-version': version });
  const later = () => { if (dlg.dataset.busy) return; appUpdateNotNow = version; dlg.remove(); };
  const yes = el('button', { class: 'btn btn-main', type: 'button', onclick: async () => {
    dlg.dataset.busy = 'yes'; yes.disabled = no.disabled = true; said.hidden = false; said.textContent = 'Installing\u2026';
    try {
      appUpdate = await api('/api/appupdate');
      if (appUpdateIsDev() || !appUpdate.restartNeeded) await postJson('/api/appupdate/install', {});
      if (!appUpdateIsDev()) await postJson('/api/appupdate/restart', {});
      said.textContent = 'Installed. Pantheon is starting again; this window closes.';
    } catch (e) {
      said.textContent = 'Not installed: ' + ((e && e.data && e.data.problem) || (e && e.message) || 'the helper did not answer.');
      delete dlg.dataset.busy; no.disabled = false; no.textContent = 'Close';
    }
  } }, 'Install now'), no = el('button', { class: 'btn btn-secondary', type: 'button', onclick: later }, 'Not now');
  row.append(yes, no);
  dlg.append(el('div', { class: 'share-box' }, el('h2', {}, 'Install the update?'),
    el('p', {}, 'Pantheon ' + version + ' is downloaded and ready. Installing closes Pantheon and opens it again, which takes a few seconds.'),
    el('p', { class: 'dim' }, 'If you choose Not now, it is installed by itself once you use another window, but never during a mission.'), said, row));
  dlg.addEventListener('cancel', e => { e.preventDefault(); later(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  dlg.focus();   // neither button is chosen for the player, who may be typing
  return dlg;
}

async function appUpdateCheck() {
  appUpdateBusy = 'check'; appUpdateNote = ''; appUpdateRedraw();
  try { appUpdate = await postJson('/api/appupdate/check', {}); } catch (e) { appUpdateNote = typeof plainProblem === 'function' ? plainProblem('Could not look for updates.', e).text || 'Could not look for updates.' : 'Could not look for updates.'; }
  appUpdateBusy = ''; appUpdateShow(); appUpdateRedraw();
}
async function appUpdateInstall() {
  appUpdateBusy = 'install'; appUpdateNote = ''; appUpdateRedraw();
  try {
    const r = await postJson('/api/appupdate/install', {});
    if (r && r.ok && appUpdateIsDev()) { appUpdateNote = 'Updated to ' + r.version + '. Pantheon is starting again; this window closes.'; appUpdateBusy = ''; appUpdateRedraw(); return; }
    appUpdateNote = r && r.ok ? 'Version ' + r.version + ' is installed. Start it with "Start it now", or the next time Pantheon starts from its installed copy.' : (r && r.problem) || 'Not installed.';
  } catch (e) { appUpdateNote = (e && e.data && e.data.problem) || (e && e.message) || 'Not installed.'; }
  appUpdateBusy = ''; await appUpdateLoad(); appUpdateRedraw();
}
async function appUpdateRestart() {
  try { await postJson('/api/appupdate/restart', {}); appUpdateNote = 'Starting ' + (appUpdateIsDev() ? 'the updated' : 'the installed') + ' Pantheon; this window closes.'; } catch (e) { appUpdateNote = (e && e.message) || 'Could not start it.'; }
  appUpdateRedraw();
}
function appUpdateRedraw() { if (typeof current !== 'undefined' && current === 'settings' && typeof show === 'function') show('settings'); }

// (2026-12-27) The common map tiles in use and the last look for newer ones (helper/Pantheon.TileSync.psm1), filled in once
// the helper has answered.
function tileSyncLine() {
  const line = el('p', { class: 'dim', role: 'status' });
  api('/api/tiles/common').then(s => { line.textContent = tileSyncWords(s); }, () => { });
  return line;
}
function tileSyncWords(s) {
  const have = s.tiles ? PantheonFormat.plural(s.tiles, 'map tile') + ' from other players, as of ' + PantheonFormat.when(s.at, 'date') + (s.shipped ? ' (they came with this version)' : '') + '.' : 'There are no map tiles from other players yet.';
  return [have, s.checkedAt ? 'Last looked ' + formatLocal(s.checkedAt) + '.' : '', s.problem ? 'That look did not work: ' + s.problem.replace(/\.$/, '') + '. Pantheon tries again in a few hours.' : ''].filter(Boolean).join(' ');
}

// Settings > Update.
function renderAppUpdate() {
  if (appUpdate === null) { appUpdateLoad().then(appUpdateRedraw); return el('section', { class: 'section' }, el('h2', {}, 'Update'), el('p', { class: 'dim' }, 'Looking…')); }
  // (The corner message is not needed while this tab is open.)
  const notice = document.getElementById('appUpdateNotice'); if (notice) notice.remove();
  const u = appUpdate, dev = appUpdateIsDev(), fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value mm-small' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
  const sw = (key, label, about, onByDefault) => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = onByDefault ? userSettings[key] !== 'off' : userSettings[key] === 'on';
    box.addEventListener('change', async () => { await saveSettings({ [key]: box.checked ? 'on' : 'off' }); await appUpdateLoad(); appUpdateRedraw(); });
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, label)), ...about.map(t => el('p', { class: 'dim' }, t)));
  };
  const where = dev ? 'the dev build ' + u.currentBuild + ', updated from its private repository' : u.developer ? 'a development folder (a git checkout): it is never updated by itself' : u.installedCopy ? 'the installed copy in ' + u.installRoot : 'a copy outside the installed one: updates go to ' + u.installRoot;
  const kids = [el('h2', {}, 'Update'),
    el('div', { class: 'figures' },
      fig('This version', u.current || '—', where),
      fig('Latest', u.latest || '—', u.available ? 'newer than this one' : u.latest ? 'you have it' : ''),
      fig('Last looked', u.checkedAt ? formatLocal(u.checkedAt) : 'not yet', u.check === 'on' ? (dev ? 'every 30 minutes' : 'every hour') : 'looking is off')),
    u.available ? el('p', { class: 'upd-line' }, el('span', { class: 'upd-pip', 'aria-hidden': 'true' }), el('b', {}, dev ? 'Dev build ' + u.latest + ' is ready.' : 'Version ' + u.latest + (u.downloaded ? ' is downloaded and ready.' : ' is available for download.')), u.name ? ' ' + u.name + '.' : '') : null,
    u.problem ? el('p', { class: 'dim', role: 'status' }, 'The last look did not work: ' + u.problem) : null,
    u.available && u.blocked ? el('p', { class: 'bad', role: 'status' }, 'It can\'t be installed yet. ' + u.blocked) : null,
    u.downloadProblem && u.available && !u.downloaded ? el('p', { class: 'dim', role: 'status' }, 'It could not be downloaded yet: ' + u.downloadProblem + ' Pantheon tries again later.') : null,
    u.installProblem && u.installProblem !== u.blocked ? el('p', { class: 'bad', role: 'status' }, (u.installProblem.startsWith('Version ') ? '' : 'The last install did not work: ') + u.installProblem) : null,
    (u.leftBehind || []).length ? el('p', { class: 'dim', role: 'status' }, 'An older version is still in use and could not be deleted yet: ' + u.leftBehind.join(', ') + '. Pantheon tries again by itself.') : null,
    appUpdateNote ? el('p', { role: 'status' }, appUpdateNote) : null,
    el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-secondary', type: 'button', disabled: appUpdateBusy ? '' : null, onclick: appUpdateCheck }, appUpdateBusy === 'check' ? 'Looking…' : 'Look for updates now'),
      u.canInstall ? el('button', { class: 'btn btn-main', type: 'button', disabled: appUpdateBusy ? '' : null, onclick: appUpdateInstall }, appUpdateBusy === 'install' ? 'Installing…' : 'Update to ' + u.latest + (dev ? ' and restart' : '')) : null,
      (u.restartNeeded || (u.installed && !u.installedCopy && u.installed === u.latest)) ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: appUpdateRestart }, 'Start it now') : null,
      u.url ? el('a', { class: 'btn btn-quiet', href: u.url, target: '_blank', rel: 'noopener noreferrer' }, 'The release on GitHub') : null),
    sw('appUpdateCheck', 'Look for Pantheon updates', [dev ? 'On at first. Every 30 minutes this dev build asks its private repository for new commits, with the sign-in Git keeps on this PC.' : 'On at first. Every hour Pantheon asks GitHub for its latest release: one plain request naming nothing about you. When a newer version is out, Cephalon Metis says so in the corner and a red mark shows on Settings.'], true),
    sw('appAutoUpdate', 'Install updates by themselves', dev ? ['On at first. New commits are taken into this folder and Pantheon starts again on them, but never during a mission: while you play, it waits until you have been on your ship or in a hub for a moment. If Pantheon is the window in front, it asks you first. Your own uncommitted edits are never overwritten: if an update touches the same file, it waits and says so.', 'The installed copy on this PC follows the same switch, and gets the public releases.'] : ['On at first. A newer version is downloaded as soon as Pantheon sees it, ' + (u.signed ? 'checked for the signature of Pantheon\'s maker' : 'checked against its published checksum') + ', installed in ' + (u.installRoot || 'the install folder') + ', and Pantheon starts again on it, never during a mission. If Pantheon is the window in front, it asks you first. The old version and the download are then deleted. Your settings, account and goals are kept: they live in their own folders.',
      u.developer ? 'This copy runs from a development folder, so it is never changed: the installed copy is what updates itself.' : u.installedCopy ? '' : 'This copy runs from a folder you unpacked yourself. The update goes into the installed copy, which then starts in its place, also from your shortcuts. The folder you unpacked is then deleted; files you put in it yourself stay.'].filter(Boolean), true),
    el('div', { class: 'setting-row' }, el('strong', {}, 'Map tiles'), el('p', { class: 'dim' }, 'These update by themselves. Once a day, never while Warframe runs, Pantheon asks GitHub for the rooms that other players\u2019 maps agree on (Tiles in the sidebar), and fetches only what changed: plain requests naming nothing about you. Each new version of Pantheon brings the latest ones too.')), tileSyncLine(),
    u.notes ? plainDetails('settings.updateNotes', dev ? 'What is new' : 'What the latest release says', el('pre', { class: 'upd-notes' }, u.notes)) : null];
  return el('section', { class: 'section' }, ...kids.filter(Boolean));
}

// Asked once the page is up, then every 10 minutes (the helper itself looks at GitHub at most once an hour); (0.1.89)
// not while Pantheon is not in use (PantheonActive).
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => { setTimeout(appUpdateLoad, 1500); PantheonActive.every(10 * 60000, appUpdateLoad); });
}
