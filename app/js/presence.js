// Mitra: presence and /invite (social step 2, piece 7). Asked by the lead on 2026-12-20: "Piece 7: publish presence on
// change, at most every 2 min, client side, so no relay change." Friends only, off by default: the Sharing tab's "Online
// now" row says who sees it (nobody until the player picks friends). While connected to a relay, Pantheon looks at the
// live view (EE.log) every 30 seconds and publishes what changed (engine/social-presence.js decides when) as a scope
// envelope in the presence slot, lasting 15 minutes; "Show me as away" publishes "offline" once and then nothing. Friends'
// presence comes with their feeds (requests.js hands it here) and is kept in memory only. The Friends tab shows who is
// online, grouped by what they are doing, with /invite and /w lines to copy: Pantheon never types into the game.
'use strict';

const presence = { friends: {}, timer: null, busy: false, mine: null };
const PRESENCE_LOOK_MS = 30000;

// Who reads my presence (friends the Sharing tab gives it to), and whether to publish now.
function presenceReaders() {
  if (typeof socialSharing !== 'function' || !social.vault) return [];
  return PantheonScopes.readersOf(socialSharing(), social.contacts, 'presence');
}
const presenceAway = () => !!(social.me && social.me.presence && social.me.presence.away);
function presenceOn() { return typeof relayOn === 'function' && relayOn() && presenceReaders().length > 0; }

// One envelope in the presence slot. data: the presence content.
async function presenceEnvelope(data, now) {
  const X = PantheonSocialCrypto, cur = socialCurrent('presence');
  if (!cur) return null;
  const rk = social.ring.scopes[cur.sid].find(e => e.epoch === cur.ep.epoch), p = await X.packContent('presence', data);
  return X.scopeSeal({ padded: p.padded, z: p.z, from: social.vault.dl.id, scopeId: cur.sid, epoch: cur.ep.epoch, scopeKey: rk.key, sender: rk.sk, t: now,
    exp: now + PantheonPresence.EXP_MS, slot: await relaySlot(cur.sid) });
}
// Readers who have not been given the presence scope's current key yet get it (with the access list) from a share.
async function presenceKeysReady() {
  await socialPrepareScopes();
  const cur = socialCurrent('presence');
  if (!cur) return false;
  const sent = new Set((social.me.relay && social.me.relay.keys) || []);
  if (presenceReaders().some(id => !sent.has(id.slice(0, 11) + '|' + cur.sid + '|' + cur.ep.epoch))) await relayShare(false);
  return !!socialCurrent('presence');
}
// Publishes one presence (or "offline") through the next mail check, and keeps what was published.
async function presencePublish(data, last) {
  const env = await presenceEnvelope(data, Date.now());
  if (!env) return false;
  await socialPost('/api/social/out', [env]);
  social.me = Object.assign({}, social.me, { presence: Object.assign({ first: Date.now() }, social.me.presence, { last }) });
  await socialSaveMe();
  // Sent now: a check under way sends it once it ends (relay.js), so friends' live links hear of it within seconds.
  relaySync(false).catch(() => null);
  return true;
}
// (2026-12-20, the lead: "push presence over the live socket when it's on ... respect the relay's publish limit")
// The day's most presence envelopes, from the relay's limits. The relay counts a key as new for its first days; this
// PC cannot see when the relay first saw it, so it counts from when it first published presence (me.presence.first),
// which is never earlier.
function presenceCap(now) {
  const info = typeof relay !== 'undefined' && relay.info ? relay.info : null, limits = (info && info.limits) || {};
  const first = (social.me.presence && social.me.presence.first) || now;
  const days = Number.isFinite(limits.new_key_days) ? limits.new_key_days : 7;
  return PantheonPresence.dayCap(limits, now - first < days * 86400000);
}
// One look (every 30 seconds while connected and someone reads presence). ask: the request (api by default; tests
// give their own). Returns what was decided: { state, publish } or null.
async function presenceTick(ask) {
  if (presence.busy || !presenceOn() || presenceAway()) return null;
  presence.busy = true;
  try {
    let view = null;
    // (2026-12-20) The round's shared read (live-share.js); the helper is asked once for every feature looking.
    if (typeof liveRead === 'function') view = await liveRead(ask);
    else { try { view = (await (ask || api)('/api/live')).live; } catch (e) { view = null; } }
    const P = PantheonPresence, d = P.fromLive(view), now = Date.now();
    presence.mine = d;
    const step = P.decide(social.me.presence && social.me.presence.last, d, now, presenceCap(now));
    if (step.publish && await presenceKeysReady()) await presencePublish(P.content(d, step.last.since), step.last);
    return { state: d.state, publish: step.publish };
  } finally { presence.busy = false; }
}
// "Show me as away": "offline" goes once (so friends stop seeing me at once), then nothing until it is turned off.
async function presenceSetAway(on) {
  const was = presenceAway();
  social.me = Object.assign({}, social.me, { presence: Object.assign({}, social.me.presence, { away: !!on, last: on ? null : (social.me.presence || {}).last }) });
  await socialSaveMe();
  if (on && !was && presenceOn() && socialCurrent('presence')) await presencePublish({ state: 'offline', since: Date.now() }, null);
  if (!on) presenceTick().catch(() => null);
}
function presenceStart() {
  if (presence.timer || typeof PantheonActive === 'undefined') return;
  const run = () => presenceTick().catch(() => null);
  // (2026-12-20) A subscriber of the shared round (live-share.js), every 30 seconds, hidden too.
  presence.timer = typeof liveSubscribe === 'function' ? liveSubscribe('presence', PRESENCE_LOOK_MS, run, { whenHidden: 'run' })
    : PantheonActive.every(PRESENCE_LOOK_MS, run, { whenAway: 'run', whenHidden: 'run' });
}
// A friend's presence, handed over by requests.js from a friend's feed: the newest kept, in memory only.
function presenceTake(r) {
  if (r.kind !== 'presence' || !r.data) return false;
  const had = presence.friends[r.from];
  if (!had || had.t <= r.t) presence.friends[r.from] = { t: r.t, data: r.data };
  return false;
}

// The Friends tab's "Online now": friends grouped by what they are doing, muted friends left out.
function presenceSection() {
  const P = PantheonPresence, now = Date.now(), status = el('p', { class: 'share-status', role: 'status' });
  const friends = (social.contacts.list || []).filter(c => c.state === 'friend' && !c.muted);
  const groups = P.groups(friends.map(c => ({ id: c.id, p: presence.friends[c.id] })), now);
  const readers = presenceReaders().length, mine = presence.mine;
  const copy = (text) => () => { if (typeof requestsCopy === 'function') requestsCopy(text, status); };
  const me = !relayOn() ? 'Friends see when you are online once you connect to a relay (the You tab).'
    : !readers ? 'Nobody sees when you are online. To let friends see it, set "Online now" on the Sharing tab.'
      : presenceAway() ? 'You show as away: friends do not see you online.'
        : 'Friends who see it: ' + readers + '. You show as: ' + (mine ? P.WORDS[mine.state] + (P.placeText(mine) ? ' (' + P.placeText(mine) + ')' : '') : 'online') + '.';
  const away = el('input', Object.assign({ type: 'checkbox' }, presenceAway() ? { checked: '' } : {}));
  away.addEventListener('change', async () => { try { await presenceSetAway(away.checked); } catch (e) { friendView.message = socialErr(e); } socialRedraw(); });
  return el('section', { class: 'section' }, el('h2', {}, 'Online now'),
    groups.length ? el('div', {}, ...groups.map(g => el('div', {}, el('h3', {}, g.label + ' (' + g.list.length + ')'),
      el('ul', { class: 'plain friends-list' }, ...g.list.map(x => {
        const c = PantheonContacts.find(social.contacts, x.id), invite = P.inviteLine(c.name), w = P.whisperTo(c.name);
        return el('li', { class: 'friend-row' }, playerFace(c.id, c.name, { state: g.state }), el('b', { class: 'no-names' }, c.name || 'A friend'),
          P.placeText(x.data) ? el('span', { class: 'dim' }, P.placeText(x.data)) : null,
          invite ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: copy(invite) }, 'Copy /invite') : null,
          w ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: copy(w) }, 'Copy /w') : null);
      })))))
      : el('p', { class: 'dim' }, 'No friend shows as online now.'),
    el('p', { class: 'dim' }, me),
    readers && relayOn() ? el('label', { class: 'share-pick' }, away, el('span', {}, 'Show me as away')) : null,
    status);
}
if (typeof friendsListTab === 'function') {
  const presenceListLocal = friendsListTab;
  friendsListTab = function () {
    const base = presenceListLocal.apply(this, arguments);
    if (social.state !== 'ready' || !social.vault) return base;
    return [presenceSection()].concat(Array.isArray(base) ? base : [base]);
  };
}
presenceStart();   // each look returns at once unless connected and someone reads presence
