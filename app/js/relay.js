// Pantheon social, step 2, piece 1: connecting this identity to a Pantheon relay. Asked by the owner on 2026-12-20:
// "start the Pantheon client side of the relay". The relay's API: the planning notes, 20-relay.md, "For Pantheon".
//
// What it does: the "Relay" card on Mitra's You tab. Connect publishes this identity's friend card to the relay and
// opens a 24-hour session; the card shows whether it is connected, the relay's name and how busy it is. Calls are
// signed here with the device key (engine/social-relay.js) and sent through this PC's helper (/api/social/relay), which
// holds the session and is the only one that talks to the relay.
// What it sends where: on Connect only: the friend card (public keys, the name you claim, the device list: what friends
// already get) to the relay set (default relay.pantheon-labs-hq.com). Nothing is sent before Connect is pressed.
// What it refuses: connecting without an identity, or to an address that is not https.
//
// (Piece 2, mail; asked by the owner on 2026-12-20, "yes, start both", through the lead session.) Once connected,
// Pantheon opens the day's session when it starts and checks the mailbox: the helper sends the sealed envelopes this
// PC made for friends (social\out\) and keeps what came (social\store\); this page then opens it as it does a share
// file. At start the page asks this PC's helper only for the relay switch; the identity is read only when it is on.
// Checks repeat at the relay's polling interval through PantheonActive, slower while Pantheon is behind another
// program or hidden (or only on "Check now" when the relay is very busy). Before Connect, and after Disconnect,
// nothing is checked or sent. The relay's own notices (device list changes,
// moderation) are listed on this card, never as pop-ups.
//
// (Piece 3, friends and feeds; asked by the owner on 2026-12-20.) Share now, or every 6 hours when the player turns
// that on: the parts the Sharing settings give to friends go to this player's feed on the relay, sealed (the relay
// cannot read them), with which friends may read each part (their fingerprints) and, as mail, the part keys a friend
// has not had. Mail checks also read friends' feeds. Find by friend code asks the relay for that code's card and
// opens the usual "Add a friend" window when the card matches the code. Nothing of this runs before Connect.
//
// (Piece 4, live updates; asked by the owner on 2026-12-20.) While connected, this PC's helper holds one live link to
// the relay, which says only that something is new. Every 10 seconds (less often away or hidden) the page asks the
// helper, not the relay, what the link heard, and checks mail and feeds when it heard something; the relay's own
// pace (or 15 minutes while the link is up) stays as a safety net. While Pantheon is hidden the link is closed.
//
// (Piece 5, linking a second PC; asked by the owner on 2026-12-20.) A PC without an identity shows a short link and its QR;
// the connected PC takes it, both show the same 6-digit code, and once the player confirms on both the old PC adds the
// new one (a device list it signs; every device is told) and sends the identity's shared keys sealed through the
// relay's pairing box. The recovery key never moves; the link's secret stays in memory for that one link.
'use strict';

const relay = { state: 'idle', url: '', isDefault: true, session: false, sessionExp: 0, info: null, load: null, poll: null, message: '', busy: false,
  mail: null, notices: [], lastSync: 0, timer: null, syncing: false, standing: null,
  retryAt: 0, retryWait: 0, shareRetryAt: 0, shareRetryWait: 0, shareProblem: '',   // (stability) waits after failed checks and shares
  liveUntil: 0,          // the live link stays open until then, also while Pantheon is hidden
  unread: true,          // mail may wait in this PC's store unread: at the start, and after a read that failed (relaySync)
  shareAccount: false };   // the keys went out before the account was read: its parts are still to go

async function relayHelper(path, value) {
  const answer = await fetch(path, value === undefined ? { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' }
    : { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  let r = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(r.error || ('HTTP ' + answer.status));
  // (Stability, fault pass) A relay call still under way in the helper's background is answered { pending, id }: asked
  // again, a little later each time, until it is done (the helper ends it after a minute).
  for (let wait = 150; r && r.pending === true && /^\d+$/.test(String(r.id)); wait = Math.min(1000, wait * 2)) {
    await new Promise(done => setTimeout(done, wait));
    const again = await fetch('/api/social/relay/call?id=' + r.id, { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' });
    r = await again.json().catch(() => ({}));
    if (!again.ok) throw new Error(r.error || ('HTTP ' + again.status));
  }
  return r;
}

// One relay call: { status, ok, body, load, poll }. device: sign it with this PC's device key; otherwise the session.
async function relayCall(method, path, value, device) {
  const bodyText = value === undefined || method === 'GET' ? '' : JSON.stringify(value);
  const call = { method, path, body: bodyText, session: !device };
  if (device) {
    call.auth = await PantheonRelay.deviceHeader({ method, path, body: bodyText, url: relay.url, recPub: social.vault.dl.id, devPub: social.vault.dev.pub, devPriv: social.ring.dev.priv, now: Date.now() });
  }
  const r = await relayHelper('/api/social/relay', call);
  if (r.load !== null && r.load !== undefined && r.load !== '') relay.load = Number(r.load);
  if (r.poll !== null && r.poll !== undefined && r.poll !== '') relay.poll = Number(r.poll);
  return r;
}
// The relay's own words for an error, or the helper's. (Fault pass, 2026-12-20) A 429 or 5xx with no words of its own
// (a busy relay, or the network in front of it) is said plainly, not as a bare number.
function relayError(r) {
  const b = r && r.body, status = r && r.status;
  if (b && b.message) return b.message;
  if (r && r.problem) return r.problem.charAt(0).toUpperCase() + r.problem.slice(1) + '.';
  if (status === 429) return 'The relay is busy right now. Try again in a few minutes.';
  if (status >= 500) return 'The relay is having trouble (it answered ' + status + '). Try again in a few minutes.';
  // A redirect is never followed (the helper sends nothing to an address the player did not set): it is said.
  if (status >= 300 && status < 400 && status !== 304) return 'The relay sent this elsewhere (it answered ' + status + '): it may have moved. Check its address on the You tab.';
  return 'The relay answered ' + (status || 'nothing') + '.';
}

// Reads the helper's state and (when connected before) the relay's info. Never throws.
async function relayLoad() {
  try {
    const s = await relayHelper('/api/social/relay');
    if (s.url !== relay.url) relay.standing = null;   // (#11) another relay: its standing is read afresh
    Object.assign(relay, { url: s.url, isDefault: s.isDefault, session: s.session, sessionExp: s.sessionExp });
    relayKeepMail(s.mail);
    let checkMail = false;
    if (social.me && social.me.relay && social.me.relay.on && s.url) {
      const i = await relayHelper('/api/social/relay/info', {});
      relay.info = i.ok ? PantheonRelay.readInfo(i.info) : null; relay.infoAt = Date.now();
      if (relay.info && relay.info.ok) { relay.load = relay.info.load; relay.poll = relay.info.pollMinutes; checkMail = !relay.info.moved && relayOn(); }
    }
    relay.state = 'ready';
    if (checkMail) relaySync(false).then(relayRedraw).catch(() => null);
  } catch (e) { relay.state = 'error'; relay.message = 'Could not read the relay settings: ' + socialErr(e); }
}

// ---- (piece 2) mail ----
function relayRedraw() { if (typeof socialRedraw === 'function') socialRedraw(); }
function relayOn() { return !!(social.me && social.me.relay && social.me.relay.on && social.vault && social.ring && socialTicked18()); }
function relayKeepMail(m) {
  if (!m) return;
  relay.lastSync = Number(m.lastSync) || 0;
  const before = relay.notices.filter(n => n && n.k === 'mod.notice').length;
  relay.notices = Array.isArray(m.notices) ? m.notices : [];
  if (relay.notices.filter(n => n && n.k === 'mod.notice').length !== before && relay.session) relayReadStanding().catch(() => null);   // a moderator's notice: read the standing again
}
// Opens today's session (signed by this PC's device key). Only once the player has connected.
async function relayOpenSession() {
  if (!relayOn()) throw new Error('Not connected to a relay.');
  const sess = await relayCall('POST', '/v1/session', {}, true);
  if (!sess.ok) throw new Error(relayError(sess));
  Object.assign(relay, { session: true, sessionExp: sess.body && sess.body.exp || 0 });
  relayReadStanding().catch(() => null);
}
// (Moderation, 2026-12-22) The identity's standing (GET /v1/me), read with each new session and after a moderator's
// notice arrives; shown on the You tab.
// (Review 0.1.92, #11) Only answers that worked come here: one without a standing (a relay that does not report it)
// clears it, so another relay's "warned" or "limited" is not shown. Disconnecting and a changed address clear it too.
function relayKeepStanding(body) { relay.standing = body && typeof body.standing === 'string' ? { standing: body.standing, standingUntil: body.standingUntil || null } : null; }
async function relayReadStanding() {
  if (!relay.session) return;
  const me = await relayCall('GET', '/v1/me');
  if (me.ok) { relayKeepStanding(me.body); relayRedraw(); }
}
// (Stability) The helper runs the check in the background: started here, then asked each second until it is done (at
// most 3 minutes; it stops when the relay is turned off).
const RELAY_SYNC_ASK = { ms: 1000, giveUpMs: 3 * 60000 };
async function relaySyncRun(ask) {
  let r = await relayHelper('/api/social/relay/sync', ask);
  const t0 = Date.now();
  while (r && r.state === 'running') {
    if (Date.now() - t0 > RELAY_SYNC_ASK.giveUpMs) return { ok: false, problem: 'the mail check took too long' };
    if (!relayOn()) return { ok: false, problem: 'the relay was turned off' };
    await new Promise(res => setTimeout(res, RELAY_SYNC_ASK.ms));
    r = await relayHelper('/api/social/relay/sync');
  }
  if (!r || r.state === 'idle') return { ok: false, problem: 'the mail check ended without a summary' };
  return r;
}
// The relay takes so much from one player in a day (its days are UTC). Said once a day where the player is in Mitra: what
// is left waits on this PC and goes with the first check after midnight UTC.
const relayLimitText = () => 'You have sent as much as the relay takes from one player in a day (less in your first week). The rest waits here and goes after '
  + PantheonFormat.when((Math.floor(Date.now() / 86400000) + 1) * 86400000, 'time') + '. What friends send you still arrives.';
function relaySayLimit(r) {
  const day = Math.floor(Date.now() / 86400000);
  if (!r || !r.limited || relay.limitSaid === day) return;
  relay.limitSaid = day;
  if (typeof friendView !== 'undefined') friendView.message = relayLimitText();
}
function relaySyncEnded(ok) {
  if (ok) { relay.retryAt = 0; relay.retryWait = 0; return; }
  const b = relayBackoff(relay.retryWait, Date.now());
  relay.retryWait = b.wait; relay.retryAt = b.at;
}
// One mail check: open a session when none is held, send and fetch through the helper, open what came.
// manual: the player pressed "Check now". Returns the helper's summary, or null when not connected.
async function relaySync(manual) {
  // (2026-12-20) Asked for while a check is under way (presence, a help part, a squad): one more check runs right after
  // it, so what waits in social\out goes out within seconds, not at the next due check (15 minutes while live).
  if (relayOn() && relay.syncing) { relay.again = true; return null; }
  if (!relayOn() || relay.syncing) return null;
  // (Fault pass, 2026-12-20) While a failed check's wait runs, a check asked for by presence, a help part, a squad post
  // or a group waits for it too (what they made waits in social\out); "Check now" does not wait.
  if (!manual && Date.now() < (relay.retryAt || 0)) return null;
  relay.syncing = true;
  try {
    if (!relay.session) await relayOpenSession();
    const ask = { feeds: await relayFeedOwners() };   // (piece 3) the friends whose feeds are read
    let r = await relaySyncRun(ask);
    if (r.problem === 'auth_session') { await relayOpenSession(); r = await relaySyncRun(ask); }
    relay.mail = r;
    relaySayLimit(r);
    relay.message = r.ok ? '' : 'The last mail check did not finish: ' + r.problem + '.';
    relaySyncEnded(r.ok);
    // (2026-12-27) Also what an earlier check brought and nobody read: the page was drawn afresh, or the read failed.
    if (r.added > 0) relay.unread = true;
    if (relay.unread && typeof socialReadStore === 'function') {
      const s = await socialReadStore();
      const words = socialReadWords(s);
      if (words && typeof friendView !== 'undefined') friendView.message = words;
      // (Step 2, piece 3, requests.js) Requests and answers from players who are not friends yet; a new friend's own
      // envelopes are then read as a friend's.
      if (typeof requestsRead === 'function') {
        const q = await requestsRead();
        if (q.accepted.length) await socialReadStore();
        const said = [q.asked.length ? 'Friend request from ' + q.asked.join(', ') + '.' : '', q.accepted.length ? q.accepted.join(', ') + ' accepted your request.' : ''].filter(Boolean).join(' ');
        if (said && typeof friendView !== 'undefined') friendView.message = said;
      }
      relay.unread = false;
    }
    // (Fault pass, 2026-12-20) Only after a check that worked: a relay that is down or busy is not called again until
    // the next check is due (the check's own wait grows).
    if (r.ok && typeof requestsRefuseSync === 'function') { try { await requestsRefuseSync(); } catch (e) { } }   // (piece 2) blocks to the relay
    if (r.ok) { try { await relayAccessSync(); } catch (e) { } }   // readers taken off a part
    if (r.ok && typeof relayNameSync === 'function') { try { await relayNameSync(false); } catch (e) { } }   // (2026-12-20) relay-account.js: the name listing
    if (r.ok && typeof postsBrowserSync === 'function') { try { await postsBrowserSync(); } catch (e) { } }   // (posts-browser.js) newer keys for browsers that read posts
    const st = await relayHelper('/api/social/relay');
    relayKeepMail(st.mail);
    Object.assign(relay, { session: st.session, sessionExp: st.sessionExp });
    return r;
  } catch (e) {
    relay.message = 'The last mail check did not finish: ' + socialErr(e);
    relaySyncEnded(false);
    if (manual) throw e;
    return null;
  } finally {
    relay.syncing = false; relaySchedule();
    if (relay.again) { relay.again = false; setTimeout(() => { relaySync(false).catch(() => null); }, 1000); }
    // (Step 2, piece 3) A new friend gets my keys with a share once this check is done.
    if (relay.shareSoon) { relay.shareSoon = false; setTimeout(() => { relayShare(false).catch(() => { relay.shareSoon = true; }); }, 1000); }   // failed: after the next check
  }
}
// The mail loop (PantheonActive): a look each minute while Pantheon is in use, every 5 minutes while it is seen
// behind another program, every 15 while hidden. A look checks mail only once the relay's polling interval has passed
// since the last check, and never when the relay asks for checks only on demand. Stopped when not connected.
// (Piece 4) Each look asks this PC's helper only (never the relay) what the live link has heard; the relay itself is
// asked when the link says something is new, and otherwise at the relay's own pace, or every 15 minutes while the link
// is up (a safety net for a note that was lost).
const RELAY_LOOK_MS = 10000, RELAY_SAFETY_MS = 15 * 60000;
// (Stability, 2026-12-20) After a check or share that failed, the next waits 30 s, then twice as long each time up to
// 10 minutes (plus up to a quarter more, so many PCs do not come back at once); one that works starts afresh.
// "Check now" does not wait.
const RELAY_RETRY_MS = 30000, RELAY_RETRY_MAX_MS = 10 * 60000;
function relayBackoff(prev, now) {
  const wait = Math.min(RELAY_RETRY_MAX_MS, Math.max(RELAY_RETRY_MS, 2 * (prev || 0)));
  return { wait, at: now + wait + Math.floor(Math.random() * wait / 4) };
}
function relayDue(now) {
  const ms = PantheonRelay.pollDelayMs(relay.poll, relay.load);
  if (ms <= 0) return false;
  const live = relay.live && relay.live.state === 'open';
  return now >= (relay.lastSync || 0) + (live ? Math.max(ms, RELAY_SAFETY_MS) : ms);
}
// True when the link heard of mail, a notice or a friend's new part since the last check (or is a new link: its
// "hello" counts as mail, so each new link is followed by one check).
function relayLiveNew(live, seen) {
  if (!live || !live.link) return false;
  if (!seen || seen.link !== live.link) return live.mail > 0;
  if (live.mail > seen.mail) return true;
  const feeds = live.feeds || {}, had = seen.feeds || {};
  return Object.keys(feeds).some(fp => feeds[fp] > (had[fp] || 0));
}
// (Fault pass, 2026-12-20) The relay's info is read again each hour while connected (the helper asks the relay at most
// every 10 minutes), so a relay that moves is seen without a restart: no mail check goes to it, and the mail line says
// where it went.
const RELAY_INFO_MS = 60 * 60000;
function relayMoved() { return !!(relay.info && relay.info.ok && relay.info.moved); }
async function relayTick() {
  const now = Date.now();
  if (relay.infoAt && now - relay.infoAt >= RELAY_INFO_MS) {
    relay.infoAt = now;
    try { const i = await relayHelper('/api/social/relay/info', {}); if (i.ok) { relay.info = PantheonRelay.readInfo(i.info); relayRedraw(); } } catch (e) { /* the next hour */ }
  }
  if (relayMoved()) return null;
  // (Stability) A share that fails waits like a failed check (30 s, growing to 10 minutes) and never stops the mail check.
  if ((relay.shareAccount || relayShareDue(now)) && now >= relay.shareRetryAt && typeof accountInventory !== 'undefined' && accountInventory) {
    try { await relayShare(false); relay.shareRetryAt = 0; relay.shareRetryWait = 0; relay.shareProblem = ''; }
    catch (e) { const b = relayBackoff(relay.shareRetryWait, Date.now()); relay.shareRetryWait = b.wait; relay.shareRetryAt = b.at; relay.shareProblem = socialErr(e); }
    relayRedraw();
  }
  // Hidden (minimised, behind other windows): the link is closed and the relay's own pace is the fallback; once seen
  // again the next look reopens it, and the new link's hello brings one catch-up check.
  // While a squad search runs (relayKeepLive) the link stays open, so answers come without asking the relay again and again.
  const hidden = !(relay.liveUntil > now) && typeof PantheonActive !== 'undefined' && typeof PantheonActive.state === 'function' && PantheonActive.state() === 'hidden';
  let live = relay.live;
  if (!hidden || (live && (live.state === 'open' || live.state === 'connecting'))) {
    try { live = await relayHelper('/api/social/relay/live', hidden ? { pause: true } : {}); } catch (e) { live = null; }
  }  relay.live = live;
  if ((relayLiveNew(live, relay.liveSeen) || relayDue(now)) && now >= relay.retryAt) {
    const r = await relaySync(false).catch(() => null);
    if (r && r.ok && live) relay.liveSeen = { link: live.link, mail: live.mail, feeds: Object.assign({}, live.feeds) };
    relayRedraw();
  }
  return null;
}
// Keeps the live link open while Pantheon is hidden, for at most an hour from now (0 ends it). The caller runs relayTick
// at the pace it needs: a look asks only this PC's helper, and the relay is asked when the link has heard something.
function relayKeepLive(ms) { relay.liveUntil = ms > 0 ? Date.now() + Math.min(ms, 60 * 60000) : 0; }
function relaySchedule() {
  if (!relayOn()) { if (relay.timer) { relay.timer.stop(); relay.timer = null; } relay.live = null; relay.liveSeen = null; return; }
  if (relay.timer || typeof PantheonActive === 'undefined') return;
  relay.timer = PantheonActive.every(RELAY_LOOK_MS, relayTick, { whenAway: 6 * RELAY_LOOK_MS, whenHidden: 30 * RELAY_LOOK_MS });
}
function relayMailText() {
  const m = relay.mail, parts = [];
  if (relayMoved()) parts.push('This relay has moved to ' + relay.info.moved + '. Mail waits here until you change the address on the You tab.');
  if (relay.lastSync) parts.push('Mail last checked ' + PantheonFormat.when(relay.lastSync, 'time') + '.');
  if (relay.shareRetryAt > Date.now() && relay.shareProblem) parts.push('Sharing did not finish (' + relay.shareProblem + '); next try ' + PantheonFormat.when(relay.shareRetryAt, 'time') + '.');
  if (relay.retryAt > Date.now()) parts.push('The relay did not answer; next try ' + PantheonFormat.when(relay.retryAt, 'time') + '.');
  if (m && m.sent) parts.push(m.sent + ' sent.');
  if (m && m.added) parts.push(m.added + ' new.');
  if (m && m.waiting) parts.push(m.waiting + ' waiting to send.');
  if (m && m.limited) parts.push(relayLimitText());
  if (m && m.published) parts.push(m.published + ' part' + PantheonFormat.s(m.published) + ' published.');
  if (m && m.feedParts) parts.push(m.feedParts + ' new from friends\' feeds.');
  if (m && m.unknown) parts.push(m.unknown + ' for friends not on this relay yet (tried again tomorrow).');
  const live = relay.live;   // (piece 4)
  if (live && live.state === 'open') parts.push('Live updates on: new mail and friends\' changes come in as they happen.');
  else if (live && live.state === 'connecting') parts.push('Live updates connecting.');
  else if (live && live.state === 'paused') parts.push('Live updates rest while Pantheon is hidden.');
  else if (live && live.state === 'stopped') parts.push('Live updates stopped by the relay' + (live.problem ? ' (' + live.problem + ')' : '') + '; they start again with the next sign-in.');
  else if (live && live.state === 'waiting' && live.retryAt) parts.push('Live updates paused' + (live.problem ? ' (' + live.problem + ')' : '') + '; trying again at ' + PantheonFormat.when(live.retryAt, 'time') + '.');
  return parts.join(' ');
}

// Connect: check the relay, publish the card (made on the relay the first time), open a session, ask who we are.
async function relayConnect() {
  if (!social.vault || !social.ring || !social.me.card) throw new Error('Make your Pantheon identity first.');
  const s = await relayHelper('/api/social/relay');
  relay.url = s.url; relay.standing = null;   // (#11) read again from this relay's /v1/me below
  if (!relay.url) throw new Error('The relay is turned off.');
  const i = await relayHelper('/api/social/relay/info', { force: true });
  if (!i.ok) throw new Error('The relay could not be reached (' + (i.problem || 'no answer') + ').');
  const info = PantheonRelay.readInfo(i.info);
  if (!info.ok) throw new Error('That address is ' + info.error + '.');
  if (info.moved) throw new Error('This relay has moved to ' + info.moved + '. Change the address to it.');
  relay.info = info; relay.infoAt = Date.now();
  const card = await relayCall('POST', '/v1/card', { card: social.me.card }, true);
  if (!card.ok && !(card.status === 409 && card.body && card.body.error === 'stale_card')) throw new Error(relayError(card));
  const sess = await relayCall('POST', '/v1/session', {}, true);
  if (!sess.ok) throw new Error(relayError(sess));
  const me = await relayCall('GET', '/v1/me');
  if (!me.ok) throw new Error(relayError(me));
  relayKeepStanding(me.body);
  const had = social.me.relay || {};   // the keys given start afresh (another relay may be the one now); sharing by itself is the player's choice
  social.me = Object.assign({}, social.me, { relay: Object.assign({ on: true, url: relay.url, since: had.since || Date.now(), seq: social.me.card.seq }, had.autoShare ? { autoShare: true } : {}) });
  await socialSaveMe();
  Object.assign(relay, { session: true, sessionExp: sess.body && sess.body.exp || 0, message: '' });
  if (!card.ok) await relayCardAhead();
  if (social.me.restoredAt && socialFriends().length) relay.shareSoon = true;   // friends learn of the new key from my mail
  relaySync(false).then(relayRedraw).catch(() => null);
  return me.body;
}
// The relay kept a card with a higher number than mine. A second PC of mine is no trouble: it has the same mailbox key.
// An older mailbox key is: I restored here with 0.1.95 or earlier, and friends still seal to the PC that is gone. Then
// my card is signed again with a number after the relay's.
async function relayCardAhead() {
  const r = await relayCall('GET', '/v1/card/' + await relayFp(social.vault.dl.id)), held = ((r.body && r.body.cards) || []).map(c => c && c.card).find(c => c && c.id === social.vault.dl.id);
  const mine = social.me.card;
  if (!held || held.box === mine.box || held.boxSince >= mine.boxSince) return;
  await socialSignCard({ seq: held.seq + 1 });
  const again = await relayCall('POST', '/v1/card', { card: social.me.card }, true);
  if (!again.ok) throw new Error(relayError(again));
}
// Disconnect on this PC: the session is dropped and Pantheon stops calling the relay. Friends keep the card they have.
async function relayDisconnect() {
  if (typeof postsBrowserLeave === 'function' && !await postsBrowserLeave()) friendView.message = 'Disconnected. The relay could not be told that your browsers are signed out: open them and press Sign out there, or connect again later and Pantheon tells it.';   // (posts-browser.js)
  social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay || {}, { on: false }) });
  await socialSaveMe();
  await relayHelper('/api/social/relay/address', { url: relay.isDefault ? '' : relay.url }).catch(() => null);
  Object.assign(relay, { session: false, sessionExp: 0, standing: null, shareAccount: false });
  relaySchedule();   // (piece 2) stops the mail loop
}

function relayLoadText() {
  if (relay.load === null || relay.load === undefined || isNaN(relay.load)) return '';
  return relay.load >= 0.9 ? 'Very busy: new mail is checked only when you ask.' : relay.load >= 0.7 ? 'Busy: new mail is checked every hour.' : relay.load >= 0.5 ? 'Fairly busy.' : 'Not busy.';
}

// The card on the You tab (friends-you.js calls it).
function relayYouSection() {
  if (relay.state === 'idle') { relay.state = 'loading'; relayLoad().then(relayRedraw); }
  const status = el('p', { class: 'share-status', role: 'status' }, relay.message || '');
  const on = !!(social.me && social.me.relay && social.me.relay.on);
  const where = relay.url ? relay.url.replace(/^https?:\/\//, '') : '';
  const run = (btn, job) => async () => {
    btn.disabled = true; status.textContent = 'Working…';
    try { await job(); relay.message = ''; socialRedraw(); } catch (e) { status.textContent = socialErr(e); btn.disabled = false; }
  };
  const parts = [el('h2', {}, 'Relay')];
  if (relay.state === 'loading') parts.push(el('p', { class: 'dim', role: 'status' }, 'Reading the relay settings…'));
  else if (relay.state === 'error') parts.push(el('p', { class: 'dim' }, relay.message));
  else if (!on) {
    const connect = el('button', { class: 'btn btn-main', type: 'button' }, 'Connect');
    connect.onclick = run(connect, relayConnect);
    parts.push(el('p', {}, 'Connect to send and get friends\' updates through a relay, without passing files. What you share is sealed on this PC: the relay cannot read it. It does see who sends to whom, and when.'),
      el('p', { class: 'dim' }, 'Connecting sends your friend card (your public keys, the name you claim and your device list) to ' + (where || 'the relay') + '. Players who know your exact in-game name can then find your card; tick "Don\'t list my name" here once you are connected to stop that. Nothing is sent before you press Connect.'),
      el('div', { class: 'row-actions' }, connect));
  } else {
    const reconnect = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, relay.session ? 'Connect again' : 'Connect');
    reconnect.onclick = run(reconnect, relayConnect);
    const off = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Disconnect');
    off.onclick = run(off, relayDisconnect);
    const name = relay.info && relay.info.ok ? relay.info.name : 'the relay';
    const check = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Check now');
    const share = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Share now');
    share.onclick = run(share, () => relayShare(true));
    check.onclick = run(check, () => relaySync(true));
    const notices = relay.notices.map(n => PantheonRelay.noticeText(n)).filter(Boolean).slice(-5).reverse();
    const standing = relay.standing ? PantheonRelay.standingText(relay.standing) : null;
    const pages = relay.info && relay.info.ok && relay.info.terms ? el('p', { class: 'dim' }, 'The relay\'s ', el('a', { href: relay.info.terms, target: '_blank', rel: 'noopener noreferrer' }, 'terms of use'),
      relay.info.privacy ? ' and ' : null,
      relay.info.privacy ? el('a', { href: relay.info.privacy, target: '_blank', rel: 'noopener noreferrer' }, 'privacy notice') : null,
      relay.info.termsVersion ? ' (version ' + relay.info.termsVersion + (relay.info.termsDate ? ', ' + relay.info.termsDate : '') + ').' : '.') : null;
    parts.push(el('p', {}, relay.session ? 'Connected to ' + name + ' (' + where + ').' : 'Set up on ' + name + ' (' + where + '). Press Connect to open today\'s session.'),
      standing ? el('p', { 'data-relay': 'standing' }, standing) : null, pages,
      relayLoadText() ? el('p', { class: 'dim' }, relayLoadText()) : null,
      relayMailText() ? el('p', { class: 'dim' }, relayMailText()) : null,
      notices.length ? el('div', { class: 'relay-notices' }, el('h3', {}, 'From the relay'), el('ul', {}, ...notices.map(t => el('li', {}, t)))) : null,
      el('div', { class: 'row-actions' }, check, share, reconnect, off,
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: relayPairOldWindow }, 'Link a new PC')), relayAutoBox(), relayFindBox(),   // (piece 5)
      typeof relayAccountBox === 'function' ? relayAccountBox() : null);   // (2026-12-20) relay-account.js: name search, export, forget
  }
  parts.push(status);
  const section = el('section', { class: 'card section', 'data-card': 'relay' }, ...parts);
  return typeof requestsConductBox === 'function' && social.me ? el('div', {}, section, requestsConductBox()) : section;   // (step 2, piece 1) requests.js
}

// (piece 2) At Pantheon start: one call to this PC's helper for the relay switch (me.json's relay.on, read there).
// Off: nothing more, no identity read and no relay call. On: the identity is read and mail is checked, then the loop.
async function relayStart() {
  try {
    const s = await relayHelper('/api/social/relay');
    if (!s || !s.on) return false;
    if (typeof socialLoad === 'function') await socialLoad();
    if (!relayOn()) return false;
    if (relay.state === 'idle' || relay.state === 'error') { relay.state = 'loading'; await relayLoad(); }
    relaySchedule();
    relayRedraw();
    return true;
  } catch (e) { relay.message = 'Could not start the relay mail checks: ' + ((e && e.message) || e); return false; }
}
// Only in Pantheon's own page, which has the helper's token (the engine tests' page loads this file too). Not told by this
// file's script tag: the helper serves the scripts joined, so the page has no such tag, and up to 0.1.95 nothing started.
if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.querySelector && document.querySelector('meta[name="pantheon-token"]')) {
  window.addEventListener('load', () => setTimeout(relayStart, 2000));
}

// ---- (piece 3) friends and feeds; asked by the owner on 2026-12-20, "Yes, build friends and feeds" ----
// Share now (or, when the player turns it on, by itself every 6 hours while connected): the parts the Sharing settings
// give to friends are sealed as they are for a share file, each in a fixed slot of its scope (so the relay keeps only
// the newest), and published to this player's feed; the relay is told which friends may read each scope (their
// fingerprints: who reads whose feed is what the relay knows, 31-privacy.md); a friend who has not had a scope's
// current key gets it as mail. Each mail check also reads friends' feeds; their parts open as a share file's do.
// Find by friend code: the relay's card for a code, checked against the code, opens the usual "Add a friend" window.
const RELAY_SHARE_MS = 6 * 3600 * 1000, RELAY_KEYS_KEPT = 1000;
async function relayFp(id) { return PantheonSocialCrypto.hex(await PantheonSocialCrypto.fingerprint(id)); }
// A friend needs my keys again (they are a new friend, or lost what they had): the next share sends them.
async function relayKeysAgain(id) {
  const had = (social.me.relay && social.me.relay.keys) || [], keys = had.filter(t => !t.startsWith(id.slice(0, 11) + '|'));
  if (keys.length === had.length) return;
  social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay, { keys }) });
  await socialSaveMe();
}
// A friend's newest card from the relay, when their mail is sealed with a key their card here doesn't have: they restored
// their identity on another PC. It counts only if it is theirs and their own recovery key signed the change (applyCard).
// Asked at most once an hour for one friend. Returns 'updated' (contacts changed; the caller saves them), 'same', or
// 'later' when the relay could not be asked.
const RELAY_CARD_MS = 60 * 60000, relayCardAsked = new Map();
async function relayFreshCard(id) {
  const now = Date.now(), last = relayCardAsked.get(id);
  if (last && now - last < RELAY_CARD_MS) return 'same';
  if (!relayOn() || !relay.session) return 'later';
  let r;
  try { r = await relayCall('GET', '/v1/card/' + await relayFp(id)); } catch (e) { return 'later'; }
  if (!r.ok && r.status !== 404) return 'later';
  relayCardAsked.set(id, now);
  const found = ((r.body && r.body.cards) || []).map(c => c && c.card).find(c => c && c.id === id);
  if (!found || !(await PantheonSocialCrypto.verifyCard(found)).ok) return 'same';
  const step = PantheonContacts.applyCard(social.contacts, found, now);
  if (step.status !== 'updated') return 'same';
  social.contacts = step.list;
  await relayKeysAgain(id);   // the keys I gave them stayed on the other PC
  relay.shareSoon = true;
  return 'updated';
}
async function relayFeedOwners() {
  if (typeof socialFriends !== 'function') return [];
  const out = [];
  for (const c of socialFriends().slice(0, 200)) out.push(await relayFp(c.id));
  return out;
}
// A scope's slot on the relay: 16 bytes of SHA-256("PNSLOT1" + scope id), so each new part replaces the last.
async function relaySlot(sid) {
  const E = PantheonEnvelope;
  return PantheonSocialCodes.b64u((await PantheonSocialCrypto.sha256(E.concat(E.utf8('PNSLOT1'), E.bytesOf(sid)))).slice(0, 16));
}
function relayShareDue(now) {
  const r = social.me && social.me.relay;
  return !!(relayOn() && r && r.autoShare && now >= (Number(r.lastShare) || 0) + RELAY_SHARE_MS);
}
async function relayShare(manual) {
  if (!relayOn()) throw new Error('Connect to a relay first.');
  // Without the account read yet, readers still get their keys and the access list (a squad post or presence needs no
  // account); the account's own parts follow once it is read (relayTick).
  const hasAccount = typeof accountInventory !== 'undefined' && !!accountInventory;
  if (!hasAccount && manual) throw new Error('Pantheon has not read your account yet.');
  if (!relay.session) await relayOpenSession();
  await socialPrepareScopes();
  const X = PantheonSocialCrypto, S = PantheonAccountShare, now = Date.now(), v = social.vault, ring = social.ring, s = socialSharing();
  const box = ring.boxes.find(b => !b.until) || ring.boxes[ring.boxes.length - 1];
  const friends = socialFriends();
  const name = (social.me.card && social.me.card.name) || '';
  const game = typeof dataStatus !== 'undefined' && dataStatus && dataStatus.current ? String(dataStatus.current.buildLabel || dataStatus.current.build || '') : '';
  const stats = typeof janusStatsFor === 'function' && typeof PantheonStats !== 'undefined' ? (() => { try { return PantheonStats.shareable(janusStatsFor('month', 0)); } catch (e) { return null; } })() : null;
  const extras = typeof looksShareExtras === 'function' ? await looksShareExtras(null) : {};
  const inventory = Object.assign({}, hasAccount ? accountInventory : null, extras);
  const sent = new Set((social.me.relay && social.me.relay.keys) || []);
  const envs = [], acl = [], newKeys = [], given = {};   // given: who the relay lets read each scope, for relayAccessSync
  let parts = 0;
  for (const l of PantheonScopes.labels()) {
    const cur = socialCurrent(l.label);
    if (!cur) continue;
    const readers = PantheonScopes.readersOf(s, social.contacts, l.label).map(id => friends.find(c => c.id === id)).filter(Boolean);
    acl.push({ scope: cur.sid, readers: await Promise.all(readers.map(c => relayFp(c.id))) });
    given[cur.sid] = readers.map(c => c.id);
    if (!readers.length || (!l.live && !l.pick && !l.help && !stats)) continue;
    if (!l.live) {   // (step 2, piece 7) presence is published by presence.js; here only its key goes to its readers
      let packed = null, exp = 0;
      if (l.help) {   // (step 3) a help part, made by help.js; none yet: only its key goes
        const hp = typeof helpPart === 'function' ? await helpPart(l.label) : null;
        try { if (hp) { packed = await X.packContent(hp.kind, hp.data, { compress: true }); exp = hp.exp || 0; } } catch (e) { packed = null; }
      } else if (hasAccount || !l.pick) {
        try { packed = await X.packContent(l.pick ? 'acct.part' : 'acct.stats', l.pick ? S.exportPart(inventory, l.pick, name, now, game) : { stats }, { compress: true }); } catch (e) { continue; }
      }
      if (packed) {
        const rk = ring.scopes[cur.sid].find(e => e.epoch === cur.ep.epoch);
        envs.push(await X.scopeSeal(Object.assign({ padded: packed.padded, z: packed.z, from: v.dl.id, scopeId: cur.sid, epoch: cur.ep.epoch, scopeKey: rk.key, sender: rk.sk, t: now, slot: await relaySlot(cur.sid) }, exp ? { exp } : {})));
        parts++;
      }
    }
    for (const c of readers) {
      const tag = c.id.slice(0, 11) + '|' + cur.sid + '|' + cur.ep.epoch;
      if (sent.has(tag)) continue;
      const k = await X.packContent('scope.key', { scope: cur.sid, label: l.label, epoch: cur.ep.epoch, key: cur.ep.key, skPub: cur.ep.sk.pub, from: cur.ep.made });
      envs.push(await X.seal({ padded: k.padded, z: k.z, from: v.dl.id, myBox: box, toBox: c.card.box, t: now }));
      newKeys.push(tag);
    }
  }
  if (acl.length) {
    const a = await relayCall('POST', '/v1/acl', { scopes: acl.slice(0, 32) });
    if (!a.ok) throw new Error(relayError(a));
    social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay, { readers: given }) });
  }
  if (envs.length) await socialPost('/api/social/out', envs);
  social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay, hasAccount ? { lastShare: now } : {}, { keys: [...new Set(((social.me.relay && social.me.relay.keys) || []).concat(newKeys))].slice(-RELAY_KEYS_KEPT) }) });
  await socialSaveMe();
  relay.shareAccount = !hasAccount;
  await relaySync(manual);
  return { parts, keys: newKeys.length };
}
// Someone who may no longer read a part (removed, blocked, or unticked on the Sharing tab) is taken off the relay's
// access list for it now, not at the next share: until then the relay would go on giving them the sealed part they hold
// the key for. Asked after each mail check too, so one made while not connected follows. Returns the scopes changed.
async function relayAccessSync() {
  if (!relayOn() || !relay.session || !social.vault) return 0;
  const s = socialSharing(), had = (social.me.relay && social.me.relay.readers) || {}, less = {};
  for (const l of PantheonScopes.labels()) {
    const cur = socialCurrent(l.label), ids = (cur && had[cur.sid]) || [];
    const want = ids.length ? PantheonScopes.readersOf(s, social.contacts, l.label) : [], stay = ids.filter(id => want.includes(id));
    if (stay.length < ids.length) less[cur.sid] = stay;
  }
  const sids = Object.keys(less);
  if (!sids.length) return 0;
  const scopes = [];
  for (const sid of sids) scopes.push({ scope: sid, readers: await Promise.all(less[sid].map(relayFp)) });
  const r = await relayCall('POST', '/v1/acl', { scopes });
  if (!r.ok) throw new Error(relayError(r));
  social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay, { readers: Object.assign({}, social.me.relay.readers, less) }) });
  await socialSaveMe();
  return sids.length;
}
async function relaySetAutoShare(on) {
  social.me = Object.assign({}, social.me, { relay: Object.assign({}, social.me.relay, { autoShare: !!on }) });
  await socialSaveMe();
}
function relayAutoBox() {
  const box = el('input', { type: 'checkbox' });
  box.checked = !!(social.me.relay && social.me.relay.autoShare);
  box.onchange = () => { relaySetAutoShare(box.checked).catch(() => null); };
  return el('label', { class: 'dim' }, box, ' Keep my friends up to date: share again by itself every 6 hours while Pantheon is open (what the Sharing settings give each friend, nothing else).');
}
// Find a player by friend code on the relay: their card, if it matches the code, goes to the "Add a friend" window.
async function relayFindCode(text, status) {
  const code = PantheonSocialCodes.readCode(text);
  if (!code.ok) throw new Error(code.error);
  const r = await relayCall('GET', '/v1/card/' + code.code);
  if (r.status === 404) throw new Error('No one with that code is on this relay.');
  if (!r.ok) throw new Error(relayError(r));
  const X = PantheonSocialCrypto;
  for (const c of (r.body && r.body.cards) || []) {
    if (!c || !c.card || !c.card.id) continue;
    if (!PantheonSocialCodes.codeMatches(code.code, await X.fingerprint(c.card.id))) continue;   // the relay's answer must match the code
    if (typeof requestsAskWindow === 'function') await requestsAskWindow(c.card, status);   // (step 2, piece 3) a request, requests.js
    else await socialCheckWindow(c.card, 'relay', status);
    return true;
  }
  throw new Error('The relay\'s answer did not match that code.');
}
function relayFindBox() {
  const input = el('input', { type: 'text', placeholder: 'PNTH-…', 'aria-label': 'Friend code', autocomplete: 'off', spellcheck: 'false' });
  const status = el('p', { class: 'share-status', role: 'status' });
  const find = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Find');
  find.onclick = async () => {
    find.disabled = true; status.textContent = 'Asking the relay…';
    try { await relayFindCode(input.value, status); if (status.textContent === 'Asking the relay…') status.textContent = ''; } catch (e) { status.textContent = socialErr(e); } finally { find.disabled = false; }
  };
  return el('div', { class: 'relay-find' }, el('h3', {}, 'Find a friend by code'), el('div', { class: 'row-actions' }, input, find), status);
}

// ---- (piece 5) linking a second PC; asked by the owner on 2026-12-20 (planning 20-relay.md, "Guided second-PC
// linking"). The new PC (no identity yet) shows a short link and its QR; the old PC (connected) takes it, and both show
// the same 6-digit code, which the player confirms on both. Only then does the old PC sign a device list that adds the
// new PC (add-only, signed by its own device key: the relay tells every device and the 72-hour cooling-off starts),
// publish it, and send the identity's shared keys (box keys, scope keys, keys from friends, friends) sealed through the
// relay's pairing box. The recovery key never moves. The link's secret is held in memory only, for one link: it is
// dropped when the link is done, fails, is turned down, its window closes, or 10 minutes pass.
// (Stability) The waits between looks at the pairing box. Each look and message of the new PC counts toward the relay's
// limit per network (60 a day): its looks wait 5, 10, 20, then 30 s (about 22 in 10 minutes), then 8 looks for the keys,
// and a refusal (429) ends the link. The old PC (its session; not that limit) looks every 3 s growing to 10 s, and stops
// after 3 failures in a row.
const RELAY_PAIR = { looks: [5000, 10000, 20000, 30000], keys: [3000, 3000, 4000, 5000, 6000, 8000, 10000, 10000], old: [3000, 4000, 5000, 6000, 8000, 10000], oldFails: 3 };
const relayPairWait = (list, i) => list[Math.min(i, list.length - 1)];
function relayPairRefused() { const e = new Error('The relay says this network has looked at pairing boxes too often today. Try again tomorrow, or use your recovery kit.'); e.stop = true; return e; }
const relayPairState = { pair: null, copied: '' };
const relaySleep = ms => new Promise(res => setTimeout(res, ms));
function relayPairDrop() { if (relayPairState.pair) relayPairState.pair.dropped = true; relayPairState.pair = null; relayPairClearClipboard(); }
// The link holds the secret: if Pantheon put it on the clipboard (Copy the link) and it is still there, it is cleared
// when the link ends. Anything else on the clipboard is left alone.
function relayPairClearClipboard() {
  const copied = relayPairState.copied;
  relayPairState.copied = '';
  if (!copied || typeof navigator === 'undefined' || !navigator.clipboard) return;
  navigator.clipboard.readText().then(now => { if (now === copied) return navigator.clipboard.writeText(''); }).catch(() => null);
}
// A call to the pairing box with the link's secret (the new PC: no session, no device signature).
async function relayLinkCall(method, path, value, secret) {
  const call = { method, path, body: value === undefined || method === 'GET' ? '' : JSON.stringify(value), session: false, link: PantheonSocialCodes.b64u(secret) };
  return relayHelper('/api/social/relay', call);
}
const relayBoxMsgs = r => (r && r.ok && r.body && Array.isArray(r.body.msgs) ? r.body.msgs : []);
const relayBoxParse = m => { try { return JSON.parse(m.m); } catch (e) { return null; } };

// The new PC, step 1: a link to show. Returns the pair being made (kept in relayPairState).
async function relayPairNewStart() {
  if (social.vault) throw new Error('This PC already has an identity.');
  if (!socialTicked18()) throw new Error('Tick "I am 18 or older" first.');
  const s = await relayHelper('/api/social/relay');
  if (!s.url) throw new Error('The relay is turned off.');
  relayPairDrop();
  const offer = await PantheonRelay.linkOffer(Date.now());
  const pair = { role: 'new', offer, boxId: await PantheonRelay.linkBoxId(offer.secret), step: 'waiting', code: '', hello: null, dropped: false, url: s.url };
  relayPairState.pair = pair;
  return pair;
}
// The new PC, a look at the box: 'waiting' (nothing yet), 'code' (the old PC is there: compare pair.code), 'no' (the
// old PC turned it down), or 'gone' (10 minutes passed).
async function relayPairNewLook(pair) {
  if (pair.dropped) return 'gone';
  if (Date.now() - pair.offer.made > PantheonRelay.LINK_MS) { relayPairDrop(); return 'gone'; }
  const r = await relayLinkCall('GET', '/v1/link/' + pair.boxId, undefined, pair.offer.secret);
  if (r.status === 429) { relayPairDrop(); throw relayPairRefused(); }
  const msgs = relayBoxMsgs(r).filter(m => m.from === 'old').map(relayBoxParse).filter(Boolean);
  if (msgs.some(m => m.k === 'no')) { relayPairDrop(); return 'no'; }
  const hello = msgs.find(m => m.k === 'hello' && typeof m.dev === 'string' && typeof m.eph === 'string');
  if (!hello) return 'waiting';
  if (!pair.hello) {
    pair.hello = hello;
    pair.code = await PantheonRelay.linkCode(pair.offer.secret, pair.offer.dev.pub, pair.offer.eph.pub, hello.dev, hello.eph);
    pair.step = 'code';
  }
  return 'code';
}
// The new PC, the player's answer on the code. Same: tells the old PC, waits for the keys and makes this PC's vault
// from them. Different: tells the old PC no, and drops the link.
async function relayPairNewAnswer(pair, same, onWait) {
  if (pair.dropped || !pair.hello) throw new Error('This link is no longer open. Make a new one.');
  const say = await relayLinkCall('POST', '/v1/link/' + pair.boxId, { msg: JSON.stringify({ k: same ? 'ok' : 'no' }) }, pair.offer.secret);
  if (!same) { relayPairDrop(); return null; }
  if (!say.ok) throw new Error('The relay did not take the answer (' + relayError(say) + ').');
  pair.step = 'receiving';
  const key = await PantheonRelay.linkKey(pair.offer.eph.pkcs8, pair.hello.eph, pair.offer.secret);
  for (let i = 0; i < RELAY_PAIR.keys.length && !pair.dropped; i++) {
    if (onWait) onWait(i);
    await relaySleep(RELAY_PAIR.keys[i]);
    const r = await relayLinkCall('GET', '/v1/link/' + pair.boxId, undefined, pair.offer.secret);
    if (r.status === 429) { relayPairDrop(); throw relayPairRefused(); }
    const msgs = relayBoxMsgs(r).filter(m => m.from === 'old');
    if (msgs.some(m => (relayBoxParse(m) || {}).k === 'no')) { relayPairDrop(); throw new Error('The other PC stopped the link.'); }
    const bundle = await PantheonRelay.linkOpen(key, msgs.map(m => m.m));
    if (bundle) { await relayPairNewKeep(pair, bundle); relayPairDrop(); return bundle; }
  }
  relayPairDrop();
  throw new Error('The keys did not come from the other PC in time. Make a new link and try again.');
}
// What a linked PC takes over of the player's choices: who reads each part, whether the name is listed, and who may send
// requests. Read the same way on both sides, so only these fields cross. An older Pantheon sends none: the defaults.
function relayPairChoices(from) {
  const c = from && typeof from === 'object' ? from : {}, out = {};
  if (c.sharing && typeof c.sharing === 'object') out.sharing = PantheonScopes.clean(c.sharing);
  if (c.nameList === false) out.nameList = false;
  if (c.askers === 'nobody') out.askers = 'nobody';
  return out;
}
// The new PC: the vault from the old PC's bundle (this PC's own device key, the identity's shared keys), its card, and
// the relay connected. The list must name this PC and the old PC and check under the identity.
async function relayPairNewKeep(pair, b) {
  const X = PantheonSocialCrypto, now = Date.now(), dl = b && b.dl;
  if (!dl || !Array.isArray(dl.devs) || !dl.devs.some(d => d.k === pair.offer.dev.pub) || !dl.devs.some(d => d.k === pair.hello.dev)) throw new Error('The other PC sent a device list without this PC.');
  // (Review, 2026-12-25) The answer is { ok }, never false itself: before, a list with a bad signature passed here.
  if (!(await X.verifyDeviceList(dl)).ok) throw new Error('The other PC\'s device list does not check.');
  if (!Array.isArray(b.box) || !b.box.length) throw new Error('The other PC sent no box key.');
  social.vault = { v: 1, rec: null, dev: { pkcs8: pair.offer.dev.pkcs8, pub: pair.offer.dev.pub }, dl, box: b.box, scopes: b.scopes || {}, held: b.held || {},
    retire: b.retire || null, nostr: null, admin: null, linkedAt: now };
  await socialSaveVault();
  if (b.contacts && Array.isArray(b.contacts.list) && !(social.contacts.list || []).length) {
    social.contacts = { v: 1, list: b.contacts.list.map(c => Object.assign({ conflict: false }, c)) };
    await socialSaveContacts();
  }
  const box = b.box.find(k => !k.until) || b.box[b.box.length - 1];
  const card = await X.signCard({ id: dl.id, dl, dev: pair.offer.dev.pub, box: box.pub, boxSince: box.since, seq: (Number(b.cardSeq) || 0) + 1, name: String(b.name || '').slice(0, 40), routes: [], made: now }, pair.offer.dev.pkcs8);
  // The other PC's own choices, before anything is shared from here: without them this PC would start from the defaults.
  social.me = Object.assign({}, social.me, relayPairChoices(b.choices), { card, madeAt: now, kitAt: b.kitAt || null, kitCheckedAt: b.kitAt || null, linkedAt: now });
  await socialSaveMe();
  social.code = PantheonSocialCodes.friendCode(await X.fingerprint(dl.id));
  if (b.relay && b.relay !== pair.url) await relayHelper('/api/social/relay/address', { url: b.relay }).catch(() => null);
  await relayConnect();
}

// The old PC, step 1: the new PC's link (pasted, or read from its QR picture) opens the box with a hello; returns the
// pair with the code to compare.
async function relayPairOldStart(text) {
  if (!relayOn()) throw new Error('Connect this PC to the relay first.');
  if (socialCooling()) throw new Error('Not until ' + PantheonFormat.when(socialCoolEnds(), 'time') + ' (72 hours after a restore).');
  const link = PantheonRelay.readLink(text, Date.now());
  if (!link.ok) throw new Error(link.error);
  if (social.vault.dl.devs.some(d => d.k === link.dev)) throw new Error('That PC is already linked.');
  relayPairDrop();
  if (!relay.session) await relayOpenSession();
  const eph = await PantheonSocialCrypto.newKeyPair('X25519'), b64 = PantheonSocialCodes.b64u;
  const pair = { role: 'old', link, eph: { pkcs8: b64(eph.pkcs8), pub: b64(eph.pub) }, boxId: await PantheonRelay.linkBoxId(link.secret), step: 'code', code: '', dropped: false };
  const r = await relayCall('POST', '/v1/link', { id: pair.boxId, msg: JSON.stringify({ k: 'hello', dev: social.vault.dev.pub, eph: pair.eph.pub }) });
  if (!r.ok) throw new Error('The relay did not open the pairing box (' + relayError(r) + ').');
  pair.code = await PantheonRelay.linkCode(link.secret, link.dev, link.eph, social.vault.dev.pub, pair.eph.pub);
  relayPairState.pair = pair;
  return pair;
}
// The old PC, the player's answer. Same: waits for the new PC's own yes, then adds it (device-signed list, published),
// signs a new card, and sends the keys sealed. Different: tells the new PC no.
async function relayPairOldAnswer(pair, same, label, onWait) {
  if (pair.dropped) throw new Error('This link is no longer open. Ask the new PC for a new one.');
  if (!same) { await relayCall('POST', '/v1/link', { id: pair.boxId, msg: JSON.stringify({ k: 'no' }) }).catch(() => null); relayPairDrop(); return false; }
  let theirs = null, fails = 0;
  for (let i = 0; !theirs && !pair.dropped && Date.now() - pair.link.made < PantheonRelay.LINK_MS; i++) {
    if (onWait) onWait(i);
    const r = await relayCall('GET', '/v1/link/' + pair.boxId);
    if (!r.ok) { if (++fails >= RELAY_PAIR.oldFails) { relayPairDrop(); throw new Error('The relay did not answer (' + relayError(r) + '). Nothing was linked.'); } } else fails = 0;
    const said = relayBoxMsgs(r).filter(m => m.from === 'new').map(relayBoxParse).filter(Boolean);
    theirs = said.find(m => m.k === 'ok' || m.k === 'no') || null;
    if (!theirs) await relaySleep(relayPairWait(RELAY_PAIR.old, i));
  }
  if (!theirs || theirs.k !== 'ok') { relayPairDrop(); throw new Error(theirs ? 'The new PC said its code was different. Nothing was linked.' : 'The new PC did not confirm in time. Nothing was linked.'); }
  const X = PantheonSocialCrypto, v = social.vault, now = Date.now();
  const next = await X.signDeviceList({ id: v.dl.id, seq: v.dl.seq + 1, made: now, devs: v.dl.devs.concat([{ k: pair.link.dev, label: String(label || 'Another PC').slice(0, 40), since: now }]) }, v.dev.pkcs8, v.dev.pub);
  const put = await relayCall('POST', '/v1/devices', { dl: next }, true);
  if (!put.ok) { relayPairDrop(); throw new Error('The relay did not take the new device list (' + relayError(put) + '). Nothing was linked.'); }
  social.vault = Object.assign({}, v, { dl: next });
  await socialSaveVault();
  await socialSignCard({ dl: next });
  await relayCall('POST', '/v1/card', { card: social.me.card }, true).catch(() => null);
  const contacts = { v: 1, list: (social.contacts.list || []).filter(c => c.state === 'friend' || c.state === 'blocked') };
  const bundle = { v: 1, dl: next, box: social.vault.box, scopes: social.vault.scopes || {}, held: social.vault.held || {}, retire: social.vault.retire || null,
    name: (social.me.card || {}).name || '', cardSeq: (social.me.card || {}).seq || 0, kitAt: social.me.kitAt || null, contacts, relay: relay.url, choices: relayPairChoices(social.me) };
  const key = await PantheonRelay.linkKey(pair.eph.pkcs8, pair.link.eph, pair.link.secret);
  for (const msg of await PantheonRelay.linkSeal(key, bundle)) {
    const r = await relayCall('POST', '/v1/link', { id: pair.boxId, msg });
    if (!r.ok) { relayPairDrop(); throw new Error('The new PC was added, but its keys did not all go across (' + relayError(r) + '). Remove it under Devices and link it again.'); }
  }
  relayPairDrop();
  return true;
}

// ---- the two windows ----
function relayPairNewWindow() {
  const w = socialWindow('Link to my other PC', relayPairDrop);
  const canvas = el('canvas', { class: 'social-qr', role: 'img', 'aria-label': 'The link for this PC as a QR picture' });
  const text = el('textarea', { class: 'field', rows: '3', readonly: '', 'aria-label': 'The link for this PC' });
  const codeBox = el('div', {}), check = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Check now');
  let pair = null, timer = null, looks = 0;
  const later = () => { timer = setTimeout(look, relayPairWait(RELAY_PAIR.looks, looks++)); };
  const stop = () => { if (timer) clearTimeout(timer); timer = null; };
  const look = async () => {
    stop();
    if (!pair || !w.box.isConnected) return;
    try {
      const s = await relayPairNewLook(pair);
      if (s === 'waiting') { w.status.textContent = 'Waiting for your other PC… (checked ' + PantheonFormat.when(Date.now(), 'time') + ')'; later(); return; }
      if (s === 'gone') { w.status.textContent = 'This link is more than 10 minutes old. Close this window and make a new one.'; return; }
      if (s === 'no') { w.status.textContent = 'Your other PC turned this link down. Nothing was linked.'; return; }
      check.disabled = true;
      const yes = el('button', { class: 'btn btn-main', type: 'button' }, 'Same code'), no = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Different');
      const answer = same => async () => {
        yes.disabled = no.disabled = true;
        try {
          const b = await relayPairNewAnswer(pair, same, i => { w.status.textContent = 'Getting your keys from the other PC…' + (i ? ' (' + (i + 1) + ')' : ''); });
          w.status.textContent = b ? 'This PC is linked. Your friends see "a new device" in your details.' : 'Turned down. Nothing was linked.';
          if (b) socialRedraw();
        } catch (e) { w.status.textContent = socialErr(e); }
      };
      yes.onclick = answer(true); no.onclick = answer(false);
      codeBox.replaceChildren(el('p', {}, 'Your other PC shows a code. Is it this one?'), el('p', { class: 'social-code-mid' }, pair.code.slice(0, 3) + ' ' + pair.code.slice(3)),
        el('p', { class: 'dim' }, 'Press "Same code" only when both screens show these digits. If they differ, someone else\'s link is involved: press "Different".'),
        el('div', { class: 'row-actions' }, yes, no));
      w.status.textContent = '';
    } catch (e) { w.status.textContent = socialErr(e); if (!e.stop) later(); }
  };
  check.onclick = look;
  w.box.append(el('p', {}, 'On your other PC (the one with your identity), open Friends, You, and press "Link a new PC". Give it this link: copy it across, or take a screenshot of the picture.'),
    canvas, text, el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(text.value); relayPairState.copied = text.value; w.status.textContent = 'Link copied. It is cleared from the clipboard when this linking ends.'; } catch (e) { w.status.textContent = socialErr(e); } } }, 'Copy the link'), check),
    el('p', { class: 'dim' }, 'The link works once, for 10 minutes. It holds a secret for this linking only: share it with nobody else.'), codeBox, w.status);
  relayPairNewStart().then(p => {
    pair = p; text.value = p.offer.text;
    try { socialDrawQr(canvas, p.offer.text, 480); } catch (e) { canvas.remove(); }
    later();
    w.status.textContent = 'Waiting for your other PC…';
  }).catch(e => { w.status.textContent = socialErr(e); });
}
function relayPairOldWindow() {
  const w = socialWindow('Link a new PC', relayPairDrop);
  const input = el('textarea', { class: 'field', rows: '3', placeholder: 'PNLK1.…', 'aria-label': 'The new PC\'s link', spellcheck: 'false' });
  const label = el('input', { class: 'field', type: 'text', maxlength: '40', value: 'Another PC', 'aria-label': 'A name for the new PC' });
  const codeBox = el('div', {});
  const go = el('button', { class: 'btn btn-main', type: 'button' }, 'Use this link');
  const fromPicture = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Paste its picture');
  const begin = async text => {
    go.disabled = fromPicture.disabled = true;
    try {
      const pair = await relayPairOldStart(text);
      const yes = el('button', { class: 'btn btn-main', type: 'button' }, 'Same code'), no = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Different');
      const answer = same => async () => {
        yes.disabled = no.disabled = true;
        try {
          const done = await relayPairOldAnswer(pair, same, label.value, () => { w.status.textContent = 'Waiting for the new PC to confirm the same code…'; });
          w.status.textContent = done ? 'Linked. The new PC has your keys; every PC of yours is told.' : 'Turned down. Nothing was linked.';
          relayRedraw();
        } catch (e) { w.status.textContent = socialErr(e); }
      };
      yes.onclick = answer(true); no.onclick = answer(false);
      codeBox.replaceChildren(el('p', {}, 'The new PC shows a code. Is it this one?'), el('p', { class: 'social-code-mid' }, pair.code.slice(0, 3) + ' ' + pair.code.slice(3)),
        el('p', { class: 'dim' }, 'Only if both screens show these digits, and the new PC is yours and in front of you.'), el('div', { class: 'row-actions' }, yes, no));
      w.status.textContent = '';
    } catch (e) { w.status.textContent = socialErr(e); go.disabled = fromPicture.disabled = false; }
  };
  go.onclick = () => begin(input.value);
  fromPicture.onclick = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(t => t.startsWith('image/'));
        if (type) {
          const bmp = await createImageBitmap(await item.getType(type)), c = document.createElement('canvas');
          c.width = bmp.width; c.height = bmp.height;
          const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
          const found = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
          if (!found || !found.data) { w.status.textContent = 'No QR code found in that picture.'; return; }
          input.value = found.data; return begin(found.data);
        }
        if (item.types.includes('text/plain')) { const t = await (await item.getType('text/plain')).text(); input.value = t; return begin(t); }
      }
      w.status.textContent = 'There is nothing on the clipboard. Take a screenshot of the new PC\'s picture (Windows + Shift + S), then press this again.';
    } catch (e) { w.status.textContent = 'Could not read the clipboard: ' + socialErr(e); }
  };
  w.box.append(el('p', {}, 'On the new PC, open Friends, You, and press "Link to my other PC". Paste its link here, or a screenshot of its picture.'),
    input, el('label', { class: 'share-pick' }, el('span', {}, 'A name for it'), label), el('div', { class: 'row-actions' }, go, fromPicture), codeBox,
    el('p', { class: 'dim' }, 'Linking gives the new PC your keys (never your recovery key). Every PC of yours is told, and for 72 hours your recovery kit can undo it.'), w.status);
}
