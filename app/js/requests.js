// Mitra: the code of conduct, blocking at the relay, muting, and friend requests through the relay (social step 2,
// pieces 1-3). Asked by the lead on 2026-12-20: "Option (a) is approved, starting from piece 1": friends by code or link
// only (nothing lets a stranger find anyone), no relay change. The rules and the request checks are in
// engine/social-requests.js; this file sends, reads and shows.
//
// Piece 1: the rules are shown once, with "I agree", before the first request (me.conduct { v, at }); a new version asks
// again. Piece 2: a block also refuses the key at my mailbox on the relay (POST /v1/refuse), sent when connected; mute
// marks a friend whose presence and posts are hidden once those come (piece 7). Piece 3: a request found by friend code
// is a sealed "req" envelope sent with the relay's request flag (its daily limit applies); the other player accepts
// (they become friends, and each shares as their Sharing settings say), declines (nothing is sent back) or blocks.
'use strict';

// ---------- piece 1: the code of conduct ----------
const requestsConductAgreed = () => PantheonRequests.conductAgreed(social.me);
function requestsConductText() {
  const R = PantheonRequests.CONDUCT;
  return [
    el('p', {}, el('b', {}, R.title)),
    el('ol', {}, ...R.rules.map(t => el('li', {}, t))),
    el('p', {}, R.after),
    el('p', { class: 'dim' }, R.fan)].filter(Boolean);
}
async function requestsAgree() {
  social.me = Object.assign({}, social.me, { conduct: { v: PantheonRequests.CONDUCT.v, at: Date.now() } });
  await socialSaveMe();
}
// The rules in a window: resolves true once agreed (or already agreed and only read), false when closed.
function requestsConductWindow() {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const w = socialWindow('The rules for Pantheon friends', () => finish(requestsConductAgreed()));
    const agreed = requestsConductAgreed();
    const ok = el('button', { class: 'btn btn-main', type: 'button' }, agreed ? 'Close' : 'I agree');
    ok.onclick = async () => {
      ok.disabled = true;
      try { if (!agreed) await requestsAgree(); finish(true); w.close(); } catch (e) { w.status.textContent = socialErr(e); ok.disabled = false; }
    };
    w.box.append(...requestsConductText(),
      agreed ? el('p', { class: 'dim' }, 'You agreed on ' + formatFriendDate(social.me.conduct.at) + '.')
        : el('p', { class: 'dim' }, 'Friend requests need your agreement first. It is kept on this PC only.'),
      el('div', { class: 'row-actions' }, ok, agreed ? null : el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Not now')),
      w.status);
  });
}
// The You tab's line about the rules.
function requestsConductBox() {
  const agreed = requestsConductAgreed();
  return el('section', { class: 'section' }, el('h2', {}, 'Friend requests'),
    el('p', { class: 'dim' }, agreed ? 'You agreed to the rules for Pantheon friends on ' + formatFriendDate(social.me.conduct.at) + '.'
      : 'Before your first friend request or public post, Pantheon shows the rules for Pantheon friends once.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => requestsConductWindow().then(() => socialRedraw()) }, 'Read the rules')),
    typeof requestsAskersBox === 'function' ? requestsAskersBox() : null);   // (piece 8)
}

// ---------- piece 2: block at the relay, mute ----------
// What my mailbox refuses on the relay follows the blocked keys: me.refused holds the fingerprints the relay was last
// told; each check sends the difference (keys blocked since, and keys unblocked). Nothing goes while not connected.
// (Piece 8) "Who may send me friend requests" goes the same way: me.askers ('anyone' | 'nobody') is the choice, and
// me.askersSent what the relay was last told ("requests": "any" | "none", the relay's own setting).
async function requestsRefuseSync() {
  if (typeof relayOn !== 'function' || !relayOn() || !relay.session) return { sent: false };
  const want = [];
  for (const c of social.contacts.list || []) if (c.state === 'blocked') want.push(await relayFp(c.id));
  const had = Array.isArray(social.me.refused) ? social.me.refused : [];
  const add = want.filter(f => !had.includes(f)), remove = had.filter(f => !want.includes(f));
  const askers = requestsAskers(), policy = (social.me.askersSent || 'anyone') !== askers;
  if (!add.length && !remove.length && !policy) return { sent: false };
  const body = { add: add.slice(0, 500), remove: remove.slice(0, 500) };
  if (policy) body.requests = askers === 'nobody' ? 'none' : 'any';
  const r = await relayCall('POST', '/v1/refuse', body);
  if (!r.ok) throw new Error(relayError(r));
  const left = add.length > 500 || remove.length > 500;
  social.me = Object.assign({}, social.me, { refused: had.filter(f => !remove.slice(0, 500).includes(f)).concat(add.slice(0, 500)) }, policy ? { askersSent: askers } : {});
  await socialSaveMe();
  return { sent: true, left };
}
// (Piece 8) Who may send me friend requests: anyone with my friend code (the default), or nobody. With nobody the relay
// drops request mail to me, and this PC drops anything from a player who is not a friend without opening it (except
// answers from players I asked). Friends added by link or QR are not requests and still work.
const requestsAskers = () => (social.me && social.me.askers === 'nobody' ? 'nobody' : 'anyone');
async function requestsSetAskers(who) {
  social.me = Object.assign({}, social.me, { askers: who === 'nobody' ? 'nobody' : 'anyone' });
  await socialSaveMe();
  try { return await requestsRefuseSync(); } catch (e) { return { sent: false, error: socialErr(e) }; }
}
function requestsAskersBox() {
  const now = requestsAskers(), name = 'askers';
  const pick = (value, text) => {
    const r = el('input', Object.assign({ type: 'radio', name, value }, now === value ? { checked: '' } : {}));
    r.addEventListener('change', async () => { const s = await requestsSetAskers(value); friendView.message = s.error ? 'Saved; the relay is told at the next check (' + s.error + ').' : 'Saved.'; socialRedraw(); });
    return el('label', { class: 'share-pick' }, r, el('span', {}, text));
  };
  return el('div', {}, el('p', {}, el('b', {}, 'Who may send me friend requests')),
    pick('anyone', 'Anyone who has my friend code'), pick('nobody', 'Nobody (friends added by link or QR still work)'),
    now === 'nobody' && (social.me.askersSent || 'anyone') !== 'nobody' ? el('p', { class: 'dim' }, 'The relay is told at the next mail check.') : null);
}
const requestsBlockLocal = socialBlock, requestsUnblockLocal = socialUnblock;
// A block (from anywhere on the page) also refuses the key on the relay when connected; otherwise at the next check.
socialBlock = async function (id) {
  await requestsBlockLocal(id);
  if (typeof helpForget === 'function') helpForget();   // what they shared leaves this PC
  if (social.me.requests) { social.me = Object.assign({}, social.me, { requests: PantheonRequests.dropOut(PantheonRequests.dropIn(social.me.requests, id), id) }); await socialSaveMe(); }
  try { await requestsRefuseSync(); } catch (e) { }
  try { if (typeof relayAccessSync === 'function') await relayAccessSync(); } catch (e) { /* the next mail check */ }
};
socialUnblock = async function (id) {
  await requestsUnblockLocal(id);
  try { await requestsRefuseSync(); } catch (e) { }
};
async function requestsSetMute(id, on) { await requestsPatchContact(id, { muted: !!on }); }
// One contact's fields changed (a copy of the list, as the contacts engine makes).
async function requestsPatchContact(id, patch) {
  social.contacts = { v: 1, list: (social.contacts.list || []).map(c => (c.id === id ? Object.assign({}, c, patch) : Object.assign({}, c))) };
  await socialSaveContacts();
}
function requestsMuteButton(c) {
  return el('button', { class: 'btn btn-secondary btn-small', type: 'button', title: 'Muted friends stay friends; what they show you (online, posts) is hidden.',
    onclick: async () => { try { await requestsSetMute(c.id, !c.muted); friendView.message = (c.name || 'Your friend') + (c.muted ? ' is not muted now.' : ' is muted.'); } catch (e) { friendView.message = socialErr(e); } socialRedraw(); } },
  c.muted ? 'Unmute' : 'Mute');
}

// ---------- piece 3: friend requests ----------
const requestsLists = () => PantheonRequests.expire(social.me.requests, Date.now());
async function requestsSaveLists(r) { social.me = Object.assign({}, social.me, { requests: r }); await socialSaveMe(); }
const requestsCount = () => (social.state === 'ready' && social.me ? requestsLists().in.length + requestsLists().out.length : 0);
const requestsTried = new Set();   // envelopes from strangers that are not requests: not opened again this run
// A sealed envelope of one kind to someone's card.
async function requestsSeal(kind, data, card, exp, compress) {
  const X = PantheonSocialCrypto, ring = social.ring, now = Date.now();
  const box = ring.boxes.find(b => !b.until) || ring.boxes[ring.boxes.length - 1];
  const p = await X.packContent(kind, data, { compress: !!compress });
  return X.seal({ padded: p.padded, z: p.z, from: social.vault.dl.id, myBox: box, toBox: card.box, t: now, exp: exp || 0 });
}
// My profile picture, for a request and its answer (faces.js, loaded later).
const requestsGlyph = () => (typeof faceForRequest === 'function' ? faceForRequest() : '');
const requestsFace = (id, name) => (typeof playerFace === 'function' ? playerFace(id, name) : null);
// Sends a friend request to a card found by friend code. The rules first. quiet: a friend just added by link or QR
// (codes compared in person) is told too, so they can accept; not kept in "Sent by you".
// prove (piece 5): the request carries a whispered-name check (its commitment; the code stays here to be whispered).
// Returns { status: 'asked' | 'again_soon' | 'too_many' | 'own', line }.
async function requestsSend(card, note, quiet, prove) {
  if (!social.vault) throw new Error('Make your identity first (the You tab).');
  if (card.id === social.vault.dl.id) return { status: 'own' };
  if (!requestsConductAgreed()) throw new Error('Agree to the rules first.');
  if (!relayOn()) throw new Error('Connect to a relay first (the You tab).');
  const now = Date.now(), R = PantheonRequests;
  const step = R.addOut(requestsLists(), card, now, '');
  if (step.status !== 'asked' && !quiet) return step;
  const check = prove ? await R.whisperNew() : null;
  const env = await requestsSeal('req', R.reqData(social.me.card, note, check, requestsGlyph()), card, now + R.REQ_MS);
  if (!relay.session) await relayOpenSession();
  const r = await relayCall('POST', '/v1/send', { envs: [{ env, req: true }] });
  // (Fault pass) The relay's request limit (what: 'req'); another 429 (a busy relay) says so in relayError's words.
  if (r.status === 429 && r.body && r.body.what === 'req') throw new Error('You have sent as many friend requests as the relay takes today (3 a day for a new identity, 20 after its first week). Try again tomorrow.');
  if (!r.ok) throw new Error(relayError(r));
  const res = (r.body && r.body.results && r.body.results[0]) || {};
  if (res.ok === false) throw new Error(res.error === 'unknown_recipient' ? 'They are not on this relay any more.' : 'The relay did not take the request (' + res.error + ').');
  if (!quiet) {
    const lists = R.addOut(requestsLists(), card, now, env.id).r;
    if (check) lists.out = lists.out.map(x => (x.id === card.id ? Object.assign(x, { whisper: { id: check.id, code: check.code, at: now } }) : x));
    await requestsSaveLists(lists);
  }
  return { status: 'asked', line: check ? R.whisperLine(card.name, check.code) : null };
}
// A friend added by link or QR while connected and agreed to the rules: they get a request too (they may not have
// added me yet). A friend who has already added me drops it unopened.
const requestsAddLocal = socialAddFriend;
socialAddFriend = async function (card, how) {
  const r = await requestsAddLocal(card, how);
  // A new friend has none of my keys, also one who was a friend before: they dropped them when they removed me, or their
  // mailbox refused them while I was blocked. So nothing counts as already given to them.
  if (r.status === 'added' && typeof relayKeysAgain === 'function') await relayKeysAgain(card.id);
  if (r.status === 'added' && (how === 'link' || how === 'qr') && typeof relayOn === 'function' && relayOn() && requestsConductAgreed()) requestsSend(card, '', true).catch(() => null);
  return r;
};
// Accept: they become a friend; my answer (with my card) goes with the next mail check, and my next share gives them
// what my Sharing settings give friends.
async function requestsAccept(id) {
  const R = PantheonRequests, item = R.findIn(requestsLists(), id);
  if (!item) throw new Error('That request is not here any more.');
  const c = await socialCheckCard(item.card);
  if (!c.ok) throw new Error(c.error);
  await socialAddFriend(item.card, 'request');
  // (Piece 5) A name checked on the request stays with the friend; a check not done yet can still be done on their row.
  if (item.nameCheck || (item.check && !item.check.closed)) await requestsPatchContact(id, item.nameCheck ? { nameCheck: item.nameCheck } : { whisperIn: item.check });
  if (item.glyph) await requestsPatchContact(id, { glyph: item.glyph });
  const env = await requestsSeal('req.ok', Object.assign({ card: social.me.card }, requestsGlyph() ? { glyph: requestsGlyph() } : {}), item.card, Date.now() + R.REQ_MS);
  await socialPost('/api/social/out', [env]);
  await requestsSaveLists(R.dropIn(requestsLists(), id));
  requestsShareSoon();
  requestsCheckSoon();
  return { name: item.name };
}
// Decline: the request goes; nothing is sent back (they see it as not answered, and it lapses after 30 days).
async function requestsDecline(id) {
  await requestsSaveLists(PantheonRequests.dropIn(requestsLists(), id));
  await socialDropFrom(id);
}
// Block from a request: kept as a blocked key (so it is refused on the relay too), the request gone.
async function requestsBlockRequest(id) {
  const item = PantheonRequests.findIn(requestsLists(), id);
  if (item && !PantheonContacts.find(social.contacts, id)) { social.contacts = PantheonContacts.addPending(social.contacts, item.card, Date.now()).list; await socialSaveContacts(); }
  await socialBlock(id);
}
// Cancel a request I sent: a "req.cancel" goes with the next mail check.
async function requestsCancel(id) {
  const R = PantheonRequests, item = R.findOut(requestsLists(), id);
  if (!item) return;
  try { await socialPost('/api/social/out', [await requestsSeal('req.cancel', {}, item.card, Date.now() + R.REQ_MS)]); } catch (e) { }
  await requestsSaveLists(R.dropOut(requestsLists(), id));
  requestsCheckSoon();
}
// An answer just made goes with a mail check now rather than at the next one due (not waited for).
function requestsCheckSoon() { if (typeof relaySync === 'function') relaySync(false).catch(() => null); }
// (2026-12-27) The lists as a read leaves them, with what the player did while it ran: a request sent meanwhile went
// missing (and its answer was then never opened), and one declined came back. For each player the side that changed
// counts; one that either side took off stays off.
function requestsJoin(before, read, now) {
  const side = k => {
    const by = l => new Map((l[k] || []).map(x => [x.id, x])), was = by(before), mine = by(read), theirs = by(now), out = [];
    for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
      const w = JSON.stringify(was.get(id)), m = mine.get(id), n = theirs.get(id);
      const pick = JSON.stringify(m) === w ? n : JSON.stringify(n) === w ? m : m && n ? Object.assign({}, n, m) : was.has(id) ? null : m || n;
      if (pick) out.push(pick);
    }
    return out;
  };
  return { in: side('in'), out: side('out') };
}
// After a mail check: reads what came from players who are not friends. A request goes to the list; an answer to a
// request I sent makes them a friend; a cancel takes their request away. Anything else from a stranger stays unopened.
// Returns { asked: [names], accepted: [names], cancelled }.
async function requestsRead() {
  const out = { asked: [], accepted: [], cancelled: 0 };
  if (!social.ring || !social.vault) return out;
  const X = PantheonSocialCrypto, R = PantheonRequests, now = Date.now();
  const store = (await api('/api/social/store')).envelopes || [];
  const skip = new Set();
  for (const c of social.contacts.list || []) if (c.state === 'friend' || c.state === 'blocked') skip.add(await socialSenderFolder(c.id));
  let r = requestsLists();
  const before = JSON.parse(JSON.stringify(r));   // what the read began from (requestsJoin)
  const folderOf = {};
  for (const x of r.in.concat(r.out)) folderOf[x.id] = await socialSenderFolder(x.id);
  const drop = [];
  let changed = false;
  // In the order they were made, oldest first (the store lists the newest first): a request withdrawn and made again
  // before I looked is there, and one only withdrawn is not.
  const mail = [];
  for (const m of store) {
    if (skip.has(m.sender) || requestsTried.has(m.id)) continue;
    try { mail.push({ m, json: await api('/api/social/envelope?id=' + m.id) }); } catch (e) { /* the next read */ }
  }
  mail.sort((a, b) => (Number(a.json.t) || 0) - (Number(b.json.t) || 0));
  for (const { m, json } of mail) {
    if (skip.has(m.sender)) continue;   // became a friend by an answer in this read
    if (json.cls !== 'seal') { requestsTried.add(m.id); continue; }
    const asked = r.out.find(x => folderOf[x.id] === m.sender), asker = r.in.find(x => folderOf[x.id] === m.sender);
    const known = asked || asker;
    if (!asked && requestsAskers() === 'nobody') { if (!asker) { drop.push(m.id); continue; } }   // (piece 8) unopened
    if (known) {
      let o;
      try { o = await X.open(json, social.ring, id => (id === known.id ? Object.assign({}, known.card, { dl: known.card.dl, oldBoxes: [] }) : null), now); } catch (e) { o = { ok: false }; }
      if (o.ok && asked && (o.kind === 'req.ok' || o.kind === 'req')) {
        const card = o.data.card;   // their answer (or their own request, crossing mine) carries their newest card
        const c = card && card.id === asked.id ? await socialCheckCard(card) : { ok: false };
        try {
          await socialAddFriend(c.ok ? card : asked.card, 'request'); out.accepted.push(asked.name || 'A player');
          if (o.data.glyph) await requestsPatchContact(asked.id, { glyph: o.data.glyph });
          if (asked.whisper) await requestsPatchContact(asked.id, { whisperOut: asked.whisper });   // (piece 5)
        } catch (e) { }
        r = R.dropOut(r, asked.id); changed = true; drop.push(m.id); skip.add(m.sender);
        continue;
      }
      if (o.ok && asker && o.kind === 'req.cancel') {
        drop.push(m.id);
        if (o.t >= asker.t) {   // not an older one, late: they asked again since
          r = R.dropIn(r, asker.id); changed = true; out.cancelled++;
          const at = out.asked.indexOf(asker.name || 'Someone'); if (at >= 0) out.asked.splice(at, 1);   // asked and withdrawn in one read: not announced
        }
        continue;
      }
      // (Piece 5) A new whispered check on a request to me, and the answer to mine.
      if (o.ok && asker && o.kind === 'name.check') { r.in = r.in.map(x => (x.id === asker.id ? Object.assign(x, { check: { id: o.data.id, commit: o.data.commit, tries: 0 } }) : x)); changed = true; drop.push(m.id); continue; }
      if (o.ok && asked && o.kind === 'name.checked') {
        r.out = r.out.map(x => (x.id === asked.id && x.whisper && x.whisper.id === o.data.id ? Object.assign(x, { whisper: Object.assign({}, x.whisper, { state: o.data.ok ? 'checked' : 'closed' }) }) : x));
        changed = true; drop.push(m.id); continue;
      }
    }
    // (Security review, 2026-12-25) From the relay, but not passed on as a request: a changed Pantheon could leave the mark
    // off to get past the relay's daily limit and "Nobody". Not opened (it may be a new friend's mail, a step early).
    if (m.mark === 'mail') { requestsTried.add(m.id); continue; }
    let q;
    try { q = await R.openRequest(json, social.ring, now); } catch (e) { q = { ok: false }; }   // one that can't be read never keeps the rest from being read
    if (!q.ok) { requestsTried.add(m.id); continue; }
    const contact = PantheonContacts.find(social.contacts, q.from);
    if (contact && contact.state === 'blocked') { drop.push(m.id); continue; }
    if (m.mark === 'filtered') q.filtered = true;   // the moderators limited this key: listed apart, not announced
    if (m.rh) q.rh = m.rh;   // (moderation) the relay's hash of the envelope (helper store), so a report can name it
    const a = R.addIn(r, q, now);
    r = a.r; drop.push(m.id);
    if (a.status === 'new' || a.status === 'again') { changed = true; folderOf[q.from] = m.sender; if (!q.filtered) out.asked.push(PantheonContacts.shownName(q.card.name) || 'Someone'); }
  }
  if (changed) await requestsSaveLists(requestsJoin(before, r, requestsLists()));
  if (drop.length) { try { await socialPost('/api/social/drop', { ids: [...new Set(drop)] }); } catch (e) { } }
  if (out.accepted.length) requestsShareSoon();
  return out;
}
// ---- (piece 5) the whispered name check ----
// Prove my name to someone I asked, or to a friend: a new code (the old one is dropped), its commitment sent.
async function requestsProve(id) {
  const R = PantheonRequests, asked = R.findOut(requestsLists(), id), friend = PantheonContacts.find(social.contacts, id);
  const card = asked ? asked.card : friend && friend.state === 'friend' ? friend.card : null;
  if (!card) throw new Error('They are not in your requests or friends.');
  const w = await R.whisperNew(), now = Date.now();
  await socialPost('/api/social/out', [await requestsSeal('name.check', { id: w.id, commit: w.commit }, card, now + R.REQ_MS)]);
  const whisper = { id: w.id, code: w.code, at: now };
  if (asked) { const r = requestsLists(); r.out = r.out.map(x => (x.id === id ? Object.assign(x, { whisper }) : x)); await requestsSaveLists(r); }
  else await requestsPatchContact(id, { whisperOut: whisper });
  requestsCheckSoon();
  return { line: R.whisperLine(card.name, w.code) };
}
// The code a player whispered to me, typed in: on their request or on a friend. { status, name }.
async function requestsWhisperIn(id, typed) {
  const R = PantheonRequests, now = Date.now(), item = R.findIn(requestsLists(), id), friend = PantheonContacts.find(social.contacts, id);
  const held = item ? item.check : friend ? friend.whisperIn : null;
  if (!held) throw new Error('There is no name check from them to answer.');
  const t = await R.whisperTry(held, typed, now), name = item ? item.name : friend.name || '';
  if (t.status === 'bad') return { status: 'bad', name };
  const mark = t.status === 'ok' ? { at: now, name } : null;
  if (item) { const r = requestsLists(); r.in = r.in.map(x => (x.id === id ? Object.assign(x, { check: t.check }, mark ? { nameCheck: mark } : {}) : x)); await requestsSaveLists(r); }
  else await requestsPatchContact(id, Object.assign({ whisperIn: t.check }, mark ? { nameCheck: mark } : {}));
  if (t.status === 'ok' || t.status === 'closed') {
    const card = item ? item.card : friend.card;
    try { await socialPost('/api/social/out', [await requestsSeal('name.checked', { id: held.id, ok: t.status === 'ok' }, card, now + R.REQ_MS)]); requestsCheckSoon(); } catch (e) { }
  }
  return { status: t.status, name, left: R.WHISPER_TRIES - (t.check.tries || 0) };
}
// A friend who is on my list asks again: they had removed or blocked me, or lost their list. I never took them off, so
// it is answered at once with my card, and they get my keys again. At most 3 times a day for one friend: each answer
// costs mail from my daily limit at the relay. Returns true when the contact changed.
const REQUESTS_AGAIN_MAX = 3, REQUESTS_AGAIN_MS = 24 * 3600 * 1000;
async function requestsFriendAsks(c, r) {
  const now = Date.now(), again = (Array.isArray(c.again) ? c.again : []).filter(t => t > now - REQUESTS_AGAIN_MS && t <= now);
  if (again.length >= REQUESTS_AGAIN_MAX || !r.data.card || r.data.card.id !== c.id) return false;
  const checked = await socialCheckCard(r.data.card);
  if (!checked.ok) return false;
  const step = PantheonContacts.applyCard(social.contacts, r.data.card, now);
  if (step.status === 'conflict' || step.status === 'blocked') return false;
  const patch = Object.assign({ again: again.concat([now]) }, r.data.glyph ? { glyph: String(r.data.glyph) } : {});
  social.contacts = { v: 1, list: (step.list.list || []).map(x => (x.id === c.id ? Object.assign({}, x, patch) : x)) };
  const card = PantheonContacts.find(social.contacts, c.id).card;
  await socialPost('/api/social/out', [await requestsSeal('req.ok', Object.assign({ card: social.me.card }, requestsGlyph() ? { glyph: requestsGlyph() } : {}), card, now + PantheonRequests.REQ_MS)]);
  if (typeof relayKeysAgain === 'function') await relayKeysAgain(c.id);
  requestsShareSoon();
  requestsCheckSoon();
  return true;
}
// What a friend sent that is not their shared parts (social.js's reading of the store hands it here): a name check to
// answer, the answer to mine. Returns true when the contacts changed (social.js saves them).
async function requestsOnFriendContent(r) {
  const c = PantheonContacts.find(social.contacts, r.from);
  if (!c || c.state !== 'friend') return false;
  if (r.kind === 'req') return requestsFriendAsks(c, r);
  if (r.kind === 'presence') return typeof presenceTake === 'function' ? presenceTake(r) : false;   // (piece 7) presence.js
  if (typeof helpOnFriendContent === 'function') { const h = await helpOnFriendContent(r); if (h !== undefined) return h; }   // (step 3) help.js
  const patch = c2 => { social.contacts = { v: 1, list: (social.contacts.list || []).map(x => (x.id === c.id ? Object.assign({}, x, c2) : x)) }; return true; };
  if (r.kind === 'name.check') return patch({ whisperIn: { id: r.data.id, commit: r.data.commit, tries: 0 } });
  if (r.kind === 'name.checked' && c.whisperOut && c.whisperOut.id === r.data.id) return patch({ whisperOut: Object.assign({}, c.whisperOut, { state: r.data.ok ? 'checked' : 'closed' }) });
  return false;
}
function requestsCopy(text, status) {
  if (!text) return;
  const done = () => { if (status) status.textContent = 'Copied: ' + text; };
  if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => { if (status) status.textContent = text; });
}
// The whisper parts of a row. mine: the check I am proving ({ id, code, state }) and the name to whisper to; theirs: a
// check to answer ({ tries, closed, ok }); id: whose row; mark: the contact or request item with a nameCheck.
function requestsWhisperParts(id, toName, mine, theirs, mark, canProve) {
  const R = PantheonRequests, parts = [], st = el('span', { class: 'dim', role: 'status' });
  const act = (fn) => async () => { try { await fn(); } catch (e) { friendView.message = socialErr(e); } socialRedraw(); };
  if (mark && R.nameChecked(mark)) parts.push(el('span', { class: 'social-mark social-mark-ok', title: 'Checked ' + formatFriendDate(mark.nameCheck.at) }, 'name checked by whisper'));
  if (mine && mine.state === 'checked') parts.push(el('span', { class: 'dim' }, 'They checked your name.'));
  else if (mine && mine.state === 'closed') parts.push(el('span', { class: 'dim' }, 'Their check of your name closed after 3 wrong codes.'));
  else if (mine) {
    const line = R.whisperLine(toName, mine.code);
    parts.push(el('span', { class: 'no-names' }, line ? 'In Warframe, whisper: ' : 'In Warframe, whisper them this code: ', el('code', {}, line || mine.code)),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => requestsCopy(line || mine.code, st) }, 'Copy'));
  }
  if (canProve && (!mine || mine.state === 'closed')) parts.push(el('button', { class: 'btn btn-secondary btn-small', type: 'button', title: 'They get a code check; you whisper the code to them in Warframe, which shows them it comes from your account.', onclick: act(async () => { const p = await requestsProve(id); friendView.message = p.line ? 'Now whisper it in Warframe: ' + p.line : 'Now whisper the code to them in Warframe.'; }) }, mine ? 'New code' : 'Prove my name'));
  if (theirs && !theirs.ok && !theirs.closed) {
    const box = el('input', { class: 'field', type: 'text', inputmode: 'numeric', maxlength: '9', placeholder: '6 digits', 'aria-label': 'Code whispered to you', autocomplete: 'off' });
    const go = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Check');
    go.onclick = act(async () => {
      const r = await requestsWhisperIn(id, box.value);
      friendView.message = r.status === 'ok' ? 'Name checked: the whisper came from ' + (r.name || 'them') + '.' : r.status === 'closed' ? 'Three wrong codes: the check is closed. They can send a new one.'
        : r.status === 'bad' ? 'Type the 6 digits they whispered to you in Warframe.' : 'That is not the code. ' + r.left + ' tr' + (r.left === 1 ? 'y' : 'ies') + ' left.';
    });
    parts.push(el('span', { class: 'dim' }, 'Code whispered to you: '), box, go);
  }
  if (parts.length) parts.push(st);
  return parts;
}
// The friends list's extras for one friend (friends-add.js): the name mark and the whisper check.
function requestsFriendExtras(c) {
  return el('span', { class: 'request-whisper' }, ...requestsWhisperParts(c.id, c.name, c.whisperOut, c.whisperIn, c, true));
}
// A share soon after a new friend (their keys, as my Sharing settings say), once the mail check under way is done.
function requestsShareSoon() { if (typeof relay !== 'undefined') relay.shareSoon = true; }

// The window after "Find" by friend code: the code typed is the card's own (checked), so the player only chooses.
async function requestsAskWindow(card, status) {
  if (!social.vault) { status.textContent = 'Make your identity first (the You tab), then add your friend.'; return; }
  const c = await socialCheckCard(card);
  if (!c.ok) { status.textContent = c.error; return; }
  if (c.own) { status.textContent = 'That is your own friend code.'; return; }
  if (c.contact && c.contact.state === 'friend') { status.textContent = (card.name || 'They') + ' is already your friend.'; return; }
  if (c.contact && c.contact.state === 'blocked') { status.textContent = 'You blocked this key. Unblock it on the Requests tab first.'; return; }
  const theirs = PantheonRequests.findIn(requestsLists(), card.id);
  const w = socialWindow('Send a friend request', socialRedraw);
  const note = el('input', { class: 'field', type: 'text', maxlength: String(PantheonRequests.NOTE_MAX), placeholder: 'A short note (optional), e.g. where you met', 'aria-label': 'A short note' });
  const prove = el('input', { type: 'checkbox' });   // (piece 5)
  const send = el('button', { class: 'btn btn-main', type: 'button' }, theirs ? 'Accept their request' : 'Send a friend request');
  send.onclick = async () => {
    send.disabled = true;
    try {
      if (theirs) { await requestsAccept(card.id); w.close(); friendView.message = (card.name || 'They') + ' is your friend now.'; socialRedraw(); return; }
      if (!requestsConductAgreed() && !(await requestsConductWindow())) { send.disabled = false; return; }
      const r = await requestsSend(card, note.value, false, prove.checked);
      if (r.status === 'again_soon') { w.status.textContent = 'You asked them less than a week ago. You can ask again from ' + formatFriendDate(r.until) + '.'; send.disabled = false; return; }
      if (r.status === 'too_many') { w.status.textContent = 'You have 200 requests waiting for an answer. Cancel some on the Requests tab first.'; send.disabled = false; return; }
      w.close();
      friendView.message = 'Request sent to ' + (card.name || 'them') + '. They become your friend when they accept.' + (r.line ? ' Now whisper it in Warframe: ' + r.line + ' (also on the Requests tab).' : '');
      socialRedraw();
    } catch (e) { w.status.textContent = socialErr(e); send.disabled = false; }
  };
  w.box.append(...[
    el('p', {}, 'Name, as they claim it: ', el('b', { class: 'no-names' }, PantheonContacts.shownName(card.name) || '(none given)')),
    el('p', { class: 'dim' }, 'Their friend code'),
    el('p', { class: 'social-code-big no-names' }, c.code),
    theirs ? el('p', { class: 'social-note' }, 'They already sent you a request.') : el('p', {}, 'They see your name, your friend code and your note, and can accept, decline or block. Nothing is shared until they accept.'),
    theirs ? null : note,
    theirs ? null : el('label', { class: 'share-pick' }, prove, el('span', {}, el('b', {}, 'Prove my name by whisper'), el('span', { class: 'dim' }, 'You whisper them a 6-digit code in Warframe; it shows them the request comes from your in-game account.'))),
    el('div', { class: 'row-actions' }, send, el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Cancel')),
    w.status].filter(Boolean));
}

// The Requests tab: requests to me and mine, above the share-file requests and blocks.
function requestsSection(status) {
  const r = requestsLists();
  const act = (fn, done) => async () => { try { const m = await fn(); friendView.message = typeof done === 'function' ? done(m) : done; } catch (e) { friendView.message = socialErr(e); } socialRedraw(); };
  const when = t => formatFriendDate(t), shown = r.in.filter(x => !x.filtered), filtered = r.in.filter(x => x.filtered);
  const list = items => el('ul', { class: 'plain friends-list' }, ...items.map(x => el('li', { class: 'friend-row' },
        requestsFace(x.id, x.name), el('b', { class: 'no-names' }, x.name || 'Someone'), el('span', { class: 'dim no-names' }, el('span', { 'data-code-of': x.id }, '…'), ' · ' + when(x.at)),
        x.note ? el('span', { class: 'no-names' }, '\u201c' + x.note + '\u201d') : null,
        PantheonContacts.sameName(social.contacts, x.name, x.id) ? el('span', { class: 'social-mark social-mark-bad' }, 'You already have a friend with this name and another code') : null,
        ...requestsWhisperParts(x.id, x.name, null, x.check, x, false),   // (piece 5)
        el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: act(() => requestsAccept(x.id), m => (m.name || 'They') + ' is your friend now.') }, 'Accept'),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: act(() => requestsDecline(x.id), 'Declined. Nothing was sent to them.') }, 'Decline'),
        typeof reportButton === 'function' ? reportButton({ id: x.id, name: x.name, what: 'request', text: x.note, hash: x.rh }) : null,   // (2026-12-20) relay-account.js
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { if (await gameConfirm('Block this key? Its requests and mail are refused from now on, also on the relay. They are not told.', 'BLOCK')) await act(() => requestsBlockRequest(x.id), 'Blocked.')(); } }, 'Block'))));
  return el('div', {},
    el('section', { class: 'section' }, el('h2', {}, 'Friend requests (' + shown.length + ')'),
      shown.length ? list(shown)
        : el('p', { class: 'dim' }, 'No friend requests. Players who have your friend code can ask; check their code with them before you accept.'),
      filtered.length ? plainDetails('requests-filtered', 'Filtered (' + filtered.length + ')', el('p', { class: 'dim' }, 'From players the relay\'s moderators have limited for breaking the rules.'), list(filtered)) : null),
    r.out.length ? el('section', { class: 'section' }, el('h2', {}, 'Sent by you (' + r.out.length + ')'),
      el('ul', { class: 'plain friends-list' }, ...r.out.map(x => el('li', { class: 'friend-row' },
        requestsFace(x.id, x.name), el('b', { class: 'no-names' }, x.name || 'A player'), el('span', { class: 'dim no-names' }, el('span', { 'data-code-of': x.id }, '…'), ' · asked ' + when(x.at) + ', waiting'),
        ...requestsWhisperParts(x.id, x.name, x.whisper, null, null, true),   // (piece 5)
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: act(() => requestsCancel(x.id), 'Request cancelled.') }, 'Cancel'))))) : null,
    status || null);
}
const requestsTabLocal = socialRequestsTab;
socialRequestsTab = function () {
  const shareFiles = socialPendingList().length + socialBlockedList().length;
  const root = el('div', {}, requestsSection(), shareFiles ? requestsTabLocal() : null);
  socialFillCodes(root);
  return root;
};
