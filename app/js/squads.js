// Mitra: squad posts (social step 3, piece 10; plan 60-social/25 section 8). Asked by the lead on 2026-12-20: "10 squad
// posts". My post (one at a time) is kept in social.me.squad and published in the "Squad posts" part's feed slot (the
// Sharing tab says who sees it: nobody by default; the post window offers all friends the first time), lasting until an hour
// after its time. A friend's "I'm in" comes as sealed mail (kind squad.join) to this PC, which adds them and publishes
// the post again, so every friend sees who joined. Friends' posts come with their feeds (help.js keeps them). Shown on
// the Help tab, on the Friends tab beside who is online, and under a relic on the Relics page for its radshares. When
// the squad is full, the poster copies the /invite lines: Pantheon never types into the game.
'use strict';

HELP_KINDS.add('squad');
function squadsMine() { return (social.me && social.me.squad) || null; }
function squadsAsked() { return (social.me && social.me.squadAsked) || {}; }
async function squadsSaveMine(post) {
  social.me = Object.assign({}, social.me, { squad: post });
  await socialSaveMe();
}
// My post as the "Squad posts" part: none once it has ended.
HELP_MAKERS.squads = async () => {
  const p = squadsMine();
  if (!p || PantheonSquads.stateOf(p, Date.now()) === 'expired') return null;
  return { kind: 'squad', data: p, exp: PantheonSquads.expOf(p) };
};
// Posts a squad; it goes to friends at once (when connected) and in share files. o: { what, relic, slots, at, note }.
async function squadsPost(o) {
  if (!helpReaders('squads').length) throw new Error('Nobody gets your squad posts: tick "All my friends", or choose friends for "Squad posts" on the Sharing tab.');
  const C = PantheonSocialCodes, r = PantheonSquads.newPost(Object.assign({}, o, { id: C.b64u(crypto.getRandomValues(new Uint8Array(16))), now: Date.now() }));
  if (!r.ok) throw new Error(r.error);
  await squadsSaveMine(r.post);
  const sent = await helpPublish('squads', true);
  return { post: r.post, sent };
}
// Close (no more joins) or cancel (friends see it cancelled) my post.
async function squadsEnd(how) {
  const p = squadsMine();
  if (!p) return false;
  await squadsSaveMine(how === 'cancel' ? PantheonSquads.cancel(p) : PantheonSquads.close(p));
  return helpPublish('squads', true);
}
// "I'm in" (or "I'm out") on a friend's post: sealed mail to the poster, sent at the next mail check.
async function squadsJoin(friendId, post, out) {
  const c = PantheonContacts.find(social.contacts, friendId);
  if (!c || c.state !== 'friend' || !c.card) throw new Error('They are not your friend any more.');
  const env = await requestsSeal('squad.join', out ? { post: post.id, leave: true } : { post: post.id }, c.card, PantheonSquads.expOf(post));
  await socialPost('/api/social/out', [env]);
  const asked = Object.assign({}, squadsAsked());
  if (out) delete asked[post.id]; else asked[post.id] = Date.now();
  for (const id of Object.keys(asked)) if (Date.now() - asked[id] > PantheonSquads.AHEAD_MS + PantheonSquads.AFTER_MS) delete asked[id];
  social.me = Object.assign({}, social.me, { squadAsked: asked });
  await socialSaveMe();
  if (typeof relaySync === 'function' && typeof relayOn === 'function' && relayOn()) relaySync(false).catch(() => null);
}
// A friend's "I'm in" or "I'm out" for my post (from requests.js through help.js): added or freed, published again.
HELP_SEALED['squad.join'] = async (r, c) => {
  const p = squadsMine();
  if (!p || !c || c.state !== 'friend' || !r.data || r.data.post !== p.id) return false;
  if (p.find) { if (typeof finderTakeJoin === 'function') await finderTakeJoin(r, c); return false; }   // (step 4) a search: finder.js
  const S = PantheonSquads, step = r.data.leave ? S.leave(p, r.from) : S.join(p, { id: r.from, name: c.name }, Date.now());
  if (!step.ok) return false;
  await squadsSaveMine(step.post);
  try { await helpPublish('squads', true); } catch (e) { /* published at the next look */ }
  return false;
};
// Friends' posts still on: [{ id, name, post, state }].
function squadsFriends() {
  const now = Date.now();
  return helpFriendsWith('squad', PantheonSquads.clean).map(f => ({ id: f.id, name: f.name, post: f.data, state: PantheonSquads.stateOf(f.data, now) }))
    .filter(x => x.state !== 'expired' && x.state !== 'cancelled').sort((a, b) => a.post.at - b.post.at);
}

// ---------- the page ----------
const squadsWhen = p => (p.at <= p.made + 60000 ? 'now (posted ' + PantheonFormat.when(p.made, 'minute') + ')' : PantheonFormat.when(p.at, 'minute'));
function squadsPostText(p) {
  const S = PantheonSquads;
  const find = p.find ? PantheonSquadFinder.bringText(p.find.bring) : '';
  return p.what + ' · ' + squadsWhen(p) + ' · ' + (S.free(p) ? S.free(p) + ' of ' + p.slots + ' free' : 'full') + (p.note ? ' · "' + p.note + '"' : '')
    + (p.find ? ' · has ' + PantheonSquadFinder.timeText(p.find.mins).toLowerCase() + (find ? ' · brings ' + find.toLowerCase() : '') : '')
    + (p.joined.length ? ' · in: ' + p.joined.map(j => j.name).join(', ') : '');
}
// The window to post a squad. prefill: { what, relic }.
function squadsPostWindow(prefill) {
  const S = PantheonSquads, w = socialWindow('Post a squad', socialRedraw), pre = prefill || {};
  // Nobody gets squad posts until chosen: here, all friends with one tick (or some of them, on the Sharing tab).
  const toAll = helpReaders('squads').length ? null : el('input', { type: 'checkbox', checked: '' });
  const what = el('input', { class: 'field', type: 'text', maxlength: String(S.WHAT_MAX), value: pre.what || '', placeholder: 'What for, e.g. Axi A1 radshare or Steel Path Mot', 'aria-label': 'What the squad is for' });
  const slots = el('select', { class: 'field', 'aria-label': 'Free slots' }, ...[3, 2, 1].map(n => el('option', { value: String(n) }, PantheonFormat.plural(n, 'free slot', 'free slots'))));
  const when = el('input', { class: 'field', type: 'datetime-local', 'aria-label': 'When (leave empty for now)' });
  const note = el('input', { class: 'field', type: 'text', maxlength: String(S.NOTE_MAX), placeholder: 'A short note (optional)', 'aria-label': 'A short note' });
  const send = el('button', { class: 'btn btn-main', type: 'button' }, 'Post');
  send.onclick = async () => {
    send.disabled = true;
    try {
      if (toAll && !toAll.checked) throw new Error('Nobody gets your squad posts: tick "All my friends", or choose friends for "Squad posts" on the Sharing tab.');
      if (toAll) await socialSetAudience('squads', 'all');
      const at = when.value ? new Date(when.value).getTime() : 0;
      const r = await squadsPost({ what: what.value, relic: pre.relic || '', slots: Number(slots.value), at: Number.isFinite(at) ? at : 0, note: note.value });
      w.close();
      friendView.message = r.sent ? 'Squad posted: friends who get your squad posts see it at their next check.' : 'Squad posted. It goes to friends when you are connected to a relay, or in your next share file.';
      socialRedraw();
    } catch (e) { w.status.textContent = socialErr(e); send.disabled = false; }
  };
  w.box.append(...[el('p', {}, 'Friends who get your squad posts see it until an hour after its time. ' + (squadsMine() && S.stateOf(squadsMine(), Date.now()) !== 'expired' ? 'It replaces your post that is on now.' : '')),
    toAll ? el('label', { class: 'share-pick' }, toAll, el('span', {}, 'All my friends get my squad posts (change it on the Sharing tab)')) : null,
    what, slots, el('label', { class: 'dim' }, 'When (empty: now; each friend sees it in their own time) ', when), note, el('div', { class: 'row-actions' }, send, el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Cancel')), w.status].filter(Boolean));
}
// One friend's post, with "I'm in" / "I'm out". bare: in the feed, whose card already has the face, the name and the report.
function squadsFriendRow(x, status, bare) {
  const S = PantheonSquads, me = social.vault.dl.id, f = x.post.find && finderOn() ? finderMine() : null;
  const at = x.post.find ? (f && f.ask && f.ask.post === x.post.id ? f.ask.at : 0) : squadsAsked()[x.post.id], where = S.mine(x.post, me, at, Date.now());
  // (step 4) A search answers through the finder, which then shows the squad and its ready check.
  const act = x.post.find ? async out => { try { if (out) await finderStop(''); else await finderPick(x.id, x.post); } catch (e) { friendView.message = socialErr(e); } socialRedraw(); }
    : async (out) => { try { await squadsJoin(x.id, x.post, out); status.textContent = out ? 'Sent: you are out.' : 'Sent: ' + x.name + '\'s Pantheon adds you at their next check.'; } catch (e) { status.textContent = socialErr(e); } socialRedraw(); };
  const word = { in: 'You are in.', asked: 'You asked to join.', late: 'It filled or closed before your "I\'m in" reached them.' }[where] || '';
  return el('li', { class: 'friend-row' }, bare ? null : playerFace(x.id, x.name), bare ? null : el('b', { class: 'no-names' }, x.name), el('span', {}, squadsPostText(x.post)),
    // (apart from the text, which a report quotes: my own relics are nobody's business there)
    x.post.find && x.post.find.crack && typeof finderCrackLine === 'function' ? el('span', { class: 'dim' }, finderCrackLine(x.post.find.crack)) : null,
    word ? el('span', { class: 'dim' }, word) : null,
    !where && x.state === 'open' ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => act(false) }, 'I\'m in') : null,
    where === 'in' || where === 'asked' ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => act(true) }, 'I\'m out') : null,
    bare ? null : squadsReport(x));   // (2026-12-20) relay-account.js
}
const squadsReport = x => (typeof reportButton === 'function' ? reportButton({ id: x.id, name: x.name, what: 'squad', text: squadsPostText(x.post) }) : null);
// My post, with its state and the /invite lines.
function squadsMineRow(status) {
  const S = PantheonSquads, p = squadsMine(), s = p ? S.stateOf(p, Date.now()) : 'expired';
  if (!p || p.find || s === 'expired' || s === 'cancelled') return null;   // (a search shows in the finder)
  const end = how => async () => { try { await squadsEnd(how); } catch (e) { status.textContent = socialErr(e); } socialRedraw(); };
  const lines = S.invites(p);
  return el('div', { class: 'social-note' }, el('b', {}, 'Your squad: '), squadsPostText(p), s === 'closed' ? ' (closed)' : '',
    lines.length ? helpCopyButton(lines.join('\n'), s === 'full' ? 'Full: copy /invite lines' : 'Copy /invite lines', status) : null,
    s === 'open' ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: end('close') }, 'Close') : null,
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: end('cancel') }, 'Cancel it'));
}
function squadsSection(compact) {
  const status = el('p', { class: 'share-status', role: 'status' }), list = squadsFriends(), mineRow = squadsMineRow(status);
  if (compact && !list.length && !mineRow) return null;
  return el('section', { class: 'section' }, el('h2', {}, 'Squads'),
    mineRow,
    list.length ? el('ul', { class: 'plain friends-list' }, ...list.map(x => squadsFriendRow(x, status))) : el('p', { class: 'dim' }, 'No friend has a squad posted.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => squadsPostWindow() }, 'Post a squad')),
    status);
}
help.sections.unshift(() => squadsSection(false));
// Under a relic on the Relics page: friends' squads for it, and a button to post one.
function squadsRelicButton(t) {
  const k = PantheonHelpRelics.keyOf(t.name), status = el('span', { class: 'dim', role: 'status' });
  const theirs = squadsFriends().filter(x => x.post.relic && PantheonHelpRelics.keyOf(x.post.relic) === k);
  return el('span', {}, ...theirs.map(x => el('span', {}, x.name + '\'s squad: ' + squadsPostText(x.post) + ' ',
    x.state === 'open' && !PantheonSquads.mine(x.post, social.vault.dl.id, squadsAsked()[x.post.id], Date.now())
      ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { try { await squadsJoin(x.id, x.post, false); status.textContent = 'Sent.'; } catch (e) { status.textContent = socialErr(e); } } }, 'I\'m in') : null)),
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => squadsPostWindow({ what: t.name + ' radshare', relic: t.name }) }, 'Post a squad for it'), status);
}
// The Friends tab: friends' squads beside who is online (only when there is one).
if (typeof friendsListTab === 'function') {
  const squadsListLocal = friendsListTab;
  friendsListTab = function () {
    const base = squadsListLocal.apply(this, arguments);
    if (social.state !== 'ready' || !social.vault) return base;
    const s = squadsSection(true), list = Array.isArray(base) ? base : [base];
    return s ? list.slice(0, 1).concat([s], list.slice(1)) : list;
  };
}
