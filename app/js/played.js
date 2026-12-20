// People you played with (social step 2, piece 6; asked by the lead on 2026-12-20: "names from EE.log, kept on this PC
// only ... Leave out Look up for now ... No relay calls"). On unless the player unticks "Keep this list" (the owner
// chose on by default on 2026-12-20). While on, every minute (also while Pantheon is hidden, as the game is
// then in front) Pantheon asks this PC's helper for the live view and adds the squadmates it names
// (engine/social-played.js) to a list in this browser's storage: names, where and when, the last 30 days. Nothing here
// goes to the relay or anywhere else. The Friends tab shows the list under the Add a friend box, with a /w line to copy
// (to ask someone for their friend code), Forget for one name, Clear for all and a tickbox to stop keeping it.
'use strict';

const PLAYED_KEY = 'pantheon.playedWith', PLAYED_LOOK_MS = 60000, PLAYED_SHOWN = 20;
const played = { timer: null, busy: false, all: false };

// The kept list and setting: { keep, list }. keep is on until the player unticks it.
function playedRead() {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(PLAYED_KEY) || 'null'); } catch (e) { o = null; }
  o = o && typeof o === 'object' ? o : {};
  const keep = o.keep !== false;
  return { keep, list: keep ? PantheonPlayedWith.clean(o.list, Date.now()) : [] };
}
// Off: no names are kept, only the choice itself (so the default does not turn it back on).
function playedWrite(o) {
  try {
    if (o.keep === false) localStorage.setItem(PLAYED_KEY, JSON.stringify({ keep: false }));
    else localStorage.setItem(PLAYED_KEY, JSON.stringify({ keep: true, list: o.list || [] }));
  } catch (e) { /* storage full or off */ }
}

// One look. ask: the request (api by default; tests give their own). Returns how many names were seen, or null.
async function playedTick(ask) {
  if (played.busy) return null;
  const o = playedRead();
  if (!o.keep) return null;
  played.busy = true;
  try {
    let view = null;
    // (2026-12-20) The round's shared read (live-share.js), the same answer presence got.
    if (typeof liveRead === 'function') view = await liveRead(ask);
    else { try { view = (await (ask || api)('/api/live')).live; } catch (e) { view = null; } }
    const seen = PantheonPlayedWith.fromLive(view);
    if (seen.length || o.list.length) playedWrite({ keep: true, list: PantheonPlayedWith.add(o.list, seen, Date.now()) });
    return seen.length;
  } finally { played.busy = false; }
}
function playedStart() {
  if (played.timer || typeof PantheonActive === 'undefined' || typeof api !== 'function') return;
  const run = () => playedTick().catch(() => null);
  // (2026-12-20) A subscriber of the shared round (live-share.js), every minute, hidden too.
  played.timer = typeof liveSubscribe === 'function' ? liveSubscribe('played', PLAYED_LOOK_MS, run, { whenHidden: 'run' })
    : PantheonActive.every(PLAYED_LOOK_MS, run, { whenAway: 'run', whenHidden: 'run' });
}

// The Friends tab's "People you played with".
function playedSection() {
  const o = playedRead(), now = Date.now(), status = el('p', { class: 'share-status', role: 'status' });
  const redraw = () => { if (typeof socialRedraw === 'function') socialRedraw(); };
  const keep = el('input', Object.assign({ type: 'checkbox' }, o.keep ? { checked: '' } : {}));
  keep.addEventListener('change', () => { playedWrite({ keep: keep.checked, list: o.list }); redraw(); });
  const copy = text => { if (typeof requestsCopy === 'function') requestsCopy(text, status); };
  const shown = played.all ? o.list : o.list.slice(0, PLAYED_SHOWN);
  const row = x => el('li', {}, el('strong', {}, x.name), ' ',
    el('span', { class: 'dim' }, [x.where, PantheonFormat.plural(x.runs, 'mission', 'missions'), 'last ' + formatFriendDate(x.at)].filter(Boolean).join(' · ')), ' ',
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', title: 'Copies a whisper to ' + x.name + ' to paste in the game\'s chat (to ask for their friend code)', onclick: () => copy('/w ' + x.name + ' ') }, 'Copy /w'), ' ',
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { playedWrite({ keep: true, list: PantheonPlayedWith.remove(o.list, x.name) }); redraw(); } }, 'Forget'));
  const body = !o.keep ? el('p', { class: 'dim' }, 'Off: Pantheon keeps no names. Tick "Keep this list" to start again.')
    : !o.list.length ? el('p', { class: 'dim' }, 'Nobody yet. Squadmates show up here while Pantheon runs beside the game.')
      : el('ul', { class: 'plain friends-list' }, ...shown.map(row));
  return el('section', { class: 'section' }, el('h2', {}, 'People you played with' + (o.list.length ? ' (' + o.list.length + ')' : '')),
    el('p', { class: 'dim' }, 'While "Keep this list" is ticked (it is unless you untick it), Pantheon reads the names of the other players in your mission squads from the game\'s log (EE.log) once a minute and keeps them in this PC\'s browser storage: each name, the mission where you last met, how many missions together and when. Names older than 30 days are dropped; Forget and Clear the list remove them at once, and unticking the box removes them all and keeps no more. The list is never sent anywhere. To add someone as a friend, ask them for their friend code or link.'),
    body, ...[
      o.list.length > PLAYED_SHOWN ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { played.all = !played.all; redraw(); } }, played.all ? 'Show fewer' : 'Show all ' + o.list.length) : null,
      el('label', {}, keep, ' Keep this list'),
      o.list.length ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { playedWrite({ keep: o.keep, list: [] }); redraw(); } }, 'Clear the list') : null,
      status].filter(Boolean));
}
// The Friends tab: the list right under the Add a friend box (the first part).
if (typeof friendsListTab === 'function') {
  const playedListLocal = friendsListTab;
  friendsListTab = function () {
    const base = playedListLocal.apply(this, arguments), list = Array.isArray(base) ? base : [base];
    return list.slice(0, 1).concat([playedSection()], list.slice(1));
  };
}
playedStart();   // one helper call a minute; nothing leaves this PC
