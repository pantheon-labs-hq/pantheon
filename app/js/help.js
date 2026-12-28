// Mitra: the help features (social step 3; plan 60-social/25). Asked by the lead on 2026-12-20: "step 3 ... 9 relic
// matching (inline lines on Relics), 10 squad posts, 11 goal help with shared farming, 12 trades with prices off".
// Each help feature is a part on the Sharing tab (nobody by default; friends only): Pantheon makes its content from the
// account on this PC, publishes it in its own feed slot while connected to a relay (when it changed, at most every 10
// minutes) and puts it in share files. Friends' parts come with their feeds or files (requests.js hands them here) and
// are kept on this PC (localStorage, per account), the newest of each kind. Matching runs here; nothing is sent to a
// server but the sealed parts. Help shows where the player is first (a line on the Relics page), then on Mitra's Help
// tab. Every action ends in a line copied to paste in Warframe: Pantheon never types into the game or trades.
'use strict';

const help = { friends: null, timer: null, busy: false, rows: null, rowsOf: null, swept: false, rewards: new Map(), sections: [] };
const HELP_KEY = 'pantheon.help.friends', HELP_GAP_MS = 10 * 60000, HELP_LOOK_MS = 60000;
// label -> async () => { kind, data, exp? } | null: what each help part holds now (filled in by each feature below).
const HELP_MAKERS = {};
// The content kinds friends send for help, kept per friend.
const HELP_KINDS = new Set();

// ---------- friends' parts, kept on this PC ----------
function helpStoreName() { return typeof PantheonAccountStorage !== 'undefined' ? PantheonAccountStorage.name(HELP_KEY) : HELP_KEY; }
function helpFriendsStore() {
  if (!help.friends) { try { help.friends = JSON.parse(localStorage.getItem(helpStoreName()) || '{}') || {}; } catch (e) { help.friends = {}; } }
  return help.friends;
}
function helpKeep() { try { localStorage.setItem(helpStoreName(), JSON.stringify(help.friends || {})); } catch (e) { /* this visit only */ } }
// What was kept from players who are no longer friends goes: after a removal or a block, and once at the start (up to
// 0.1.95 a removed friend's posts and lists were hidden, but stayed here).
function helpForget() {
  // (2026-12-27) Not while the friend list is a damaged one read as empty: every friend would count as gone.
  if (social.state !== 'ready' || (social.unreadable && social.unreadable.contacts) || !social.contacts || !Array.isArray(social.contacts.list)) return 0;
  const stays = new Set(social.contacts.list.filter(c => c.state !== 'blocked').map(c => c.id)), all = helpFriendsStore(), gone = Object.keys(all).filter(id => !stays.has(id));
  for (const id of gone) delete all[id];
  if (gone.length) helpKeep();
  if (typeof presence !== 'undefined' && presence.friends) for (const id of Object.keys(presence.friends)) if (!stays.has(id)) delete presence.friends[id];
  return gone.length;
}
// A friend's help part, handed over by requests.js: the newest of each kind is kept. Returns false (no contact change).
function helpTake(r) {
  if (!HELP_KINDS.has(r.kind) || !r.data) return false;
  const all = helpFriendsStore(), mine = all[r.from] = all[r.from] || {};
  if (!mine[r.kind] || mine[r.kind].t <= r.t) { mine[r.kind] = { t: r.t, data: r.data }; helpKeep(); }
  return false;
}
// Friends' content for help (from requests.js): undefined when it is not help's, else whether contacts changed.
const HELP_SEALED = Object.create(null);   // kind -> async (r, contact) => bool: sealed mail for help (piece 10's "I'm in")
async function helpOnFriendContent(r) {
  if (HELP_KINDS.has(r.kind)) return helpTake(r);
  if (HELP_SEALED[r.kind]) return HELP_SEALED[r.kind](r, PantheonContacts.find(social.contacts, r.from));
  return undefined;
}
// Friends (not muted, not blocked) with a part of this kind: [{ id, name, data, t }]. clean: the engine's clean().
function helpFriendsWith(kind, clean) {
  const all = helpFriendsStore(), out = [];
  for (const c of (social.contacts && social.contacts.list) || []) {
    if (c.state !== 'friend' || c.muted || !all[c.id] || !all[c.id][kind]) continue;
    const data = clean ? clean(all[c.id][kind].data) : all[c.id][kind].data;
    if (data) out.push({ id: c.id, name: c.name || 'A friend', data, t: all[c.id][kind].t });
  }
  return out;
}

// ---------- my parts: made, and published when they change ----------
function helpReaders(label) {
  if (typeof socialSharing !== 'function' || !social.vault) return [];
  return PantheonScopes.readersOf(socialSharing(), social.contacts, label);
}
// What a help part holds now ({ kind, data, exp? }), or null: relayShare and share files ask here too.
async function helpPart(label) {
  const make = HELP_MAKERS[label];
  if (!make) return null;
  try { return await make(); } catch (e) { return null; }
}
// A short fingerprint of a part's content (without its "updated" time), to publish only what changed.
function helpHash(data) {
  const s = JSON.stringify(Object.assign({}, data, { updated: 0 }));
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36) + '.' + s.length;
}
// Readers who lack the label's current key get it (and the access list) from a share first.
async function helpKeysReady(label) {
  await socialPrepareScopes();
  const cur = socialCurrent(label);
  if (!cur) return false;
  const sent = new Set((social.me.relay && social.me.relay.keys) || []);
  if (helpReaders(label).some(id => !sent.has(id.slice(0, 11) + '|' + cur.sid + '|' + cur.ep.epoch))) await relayShare(false);
  return !!socialCurrent(label);
}
// Publishes a part in the label's slot through the next mail check. force: also when unchanged or within 10 minutes.
// Returns true when something went out.
async function helpPublish(label, force) {
  if (typeof relayOn !== 'function' || !relayOn() || !helpReaders(label).length) return false;
  const part = await helpPart(label);
  if (!part) return false;
  const hash = helpHash(part.data), last = (social.me.help || {})[label] || {}, now = Date.now();
  if (!force && (last.hash === hash || now - (last.at || 0) < HELP_GAP_MS)) return false;
  if (!await helpKeysReady(label)) return false;
  const X = PantheonSocialCrypto, cur = socialCurrent(label), rk = social.ring.scopes[cur.sid].find(e => e.epoch === cur.ep.epoch);
  const p = await X.packContent(part.kind, part.data, { compress: true });
  const env = await X.scopeSeal(Object.assign({ padded: p.padded, z: p.z, from: social.vault.dl.id, scopeId: cur.sid, epoch: cur.ep.epoch, scopeKey: rk.key, sender: rk.sk, t: now,
    slot: await relaySlot(cur.sid) }, part.exp ? { exp: part.exp } : {}));
  await socialPost('/api/social/out', [env]);
  social.me = Object.assign({}, social.me, { help: Object.assign({}, social.me.help, { [label]: { hash, at: now } }) });
  await socialSaveMe();
  relaySync(false).catch(() => null);
  return true;
}
// Every minute while connected: each help part that changed (and was not published in the last 10 minutes) goes out.
async function helpTick() {
  // (2026-12-27) Not with an empty friend list: a list damaged by a power cut is read as one, and every friend would count as gone.
  if (!help.swept && social.state === 'ready') { help.swept = true; if (social.contacts && (social.contacts.list || []).length) helpForget(); }
  if (help.busy || typeof relayOn !== 'function' || !relayOn() || social.state !== 'ready') return 0;
  help.busy = true;
  let n = 0;
  try { for (const label of Object.keys(HELP_MAKERS)) { try { if (await helpPublish(label, false)) n++; } catch (e) { /* the next look */ } } } finally { help.busy = false; }
  return n;
}
function helpStart() {
  if (help.timer || typeof PantheonActive === 'undefined') return;
  const run = () => helpTick().catch(() => null);
  // (2026-12-20) A subscriber of the shared round (live-share.js): every minute, not while hidden. It reads no live view.
  help.timer = typeof liveSubscribe === 'function' ? liveSubscribe('help', HELP_LOOK_MS, run, { whenHidden: 'pause' })
    : PantheonActive.every(HELP_LOOK_MS, run, { whenAway: 'run', whenHidden: 'pause' });
}

// ---------- piece 9: relic matching ----------
HELP_KINDS.add('relics');
// Relics by name ("axi a1" -> its Intact row), from this PC's catalogue, kept while the catalogue is the same.
function helpRelicRows() {
  const cat = typeof catalogueById !== 'undefined' ? catalogueById : null;
  if (!cat) return new Map();
  if (help.rowsOf === cat && help.rows) return help.rows;
  const rows = new Map();
  for (const [id, r] of cat) {
    if (!r || r.category !== 'Relic') continue;
    const name = String(r.name || '').replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, ''), k = PantheonHelpRelics.keyOf(name);
    if (!rows.has(k) || PantheonRelics.refinementOf(id) === 'Intact') rows.set(k, { id, row: r, name });
  }
  help.rows = rows; help.rowsOf = cat; help.rewards = new Map();
  return rows;
}
function helpRowOf(id) { return typeof gameScreenRow === 'function' ? gameScreenRow(id) : null; }
// A relic's reward names, from this PC's catalogue.
function helpRewardsOf(relic) {
  const k = PantheonHelpRelics.keyOf(relic);
  if (help.rewards.has(k)) return help.rewards.get(k);
  const r = helpRelicRows().get(k), names = r ? PantheonRelics.rewards(r.row, 'Intact', { row: helpRowOf }).map(x => x.name) : [];
  help.rewards.set(k, names);
  return names;
}
function helpVaulted(relic) { const r = helpRelicRows().get(PantheonHelpRelics.keyOf(relic)); return !!(r && r.row.entry && r.row.entry.vaulted); }
// My relics part: the relics I hold and the Prime parts I still need (a part of a set not mastered that I do not own,
// from any relic the game has). null until the account and the catalogue are read.
function helpRelicsMine() {
  if (typeof account === 'undefined' || !account || typeof catalogueById === 'undefined' || !catalogueById) return null;
  const tiles = PantheonRelics.tiles(account, { row: helpRowOf }).tiles;
  const owned = id => (typeof PantheonProgress !== 'undefined' ? PantheonProgress.ownedCount(account, id) : 0);
  const mastered = new Set((account.arsenal || []).filter(a => a.mastered).map(a => a.name)), needs = new Set();
  for (const r of helpRelicRows().values()) {
    for (const w of PantheonRelics.rewards(r.row, 'Intact', { row: helpRowOf, owned })) {
      const set = PantheonRelics.setOf(w.name);
      if (!w.owned && set && !mastered.has(set)) needs.add(w.name);
    }
  }
  return PantheonHelpRelics.mine(tiles, [...needs], Date.now());
}
HELP_MAKERS.relics = async () => { const data = helpRelicsMine(); return data ? { kind: 'relics', data } : null; };
const helpRelicFriends = () => helpFriendsWith('relics', PantheonHelpRelics.clean);
function helpCopyButton(text, label, status) {
  return el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { if (typeof requestsCopy === 'function') requestsCopy(text, status); } }, label);
}
// The line on the Relics page under a selected relic: which friends have it and who needs a part from it.
function helpRelicLine(t) {
  if (!t || social.state !== 'ready' || !social.vault) return null;
  const R = PantheonHelpRelics, l = R.line(t.name, helpRelicFriends(), helpRewardsOf);
  const squads = typeof squadsRelicButton === 'function' ? squadsRelicButton(t) : null;   // (piece 10) squads for this relic
  if (!l.text && !squads) return null;
  const status = el('span', { class: 'dim', role: 'status' }), invites = R.inviteLines(l.holders.map(h => h.name));
  return el('div', { class: 'gsr-friends' }, l.text ? el('span', { title: 'From their Pantheon' }, l.text + '.') : null,
    invites.length ? helpCopyButton(invites.join('\n'), 'Copy /invite lines', status) : null, squads, status);
}
// Mitra's Help tab, relics: radshares (I and 3 friends hold the relic), my relics friends need, theirs I need.
function helpRelicsSection() {
  const R = PantheonHelpRelics, friends = helpRelicFriends(), mineData = helpRelicsMine(), status = el('p', { class: 'share-status', role: 'status' });
  const head = el('h2', {}, 'Relics with friends');
  if (!helpReaders('relics').length && !friends.length) {
    return el('section', { class: 'section' }, head, el('p', { class: 'dim' }, 'Give your "Relics" part to friends on the Sharing tab, and ask them to do the same: Pantheon then shows radshares, and which of your relics hold parts they need.'));
  }
  if (!mineData) return el('section', { class: 'section' }, head, el('p', { class: 'dim' }, 'Relics show once your account and the game\'s data are loaded.'));
  const me = { id: 'me', name: (social.me.card && social.me.card.name) || 'You', data: mineData };
  const shares = R.radshares(me, friends, helpRewardsOf, helpVaulted);
  const rows = [];
  for (const f of friends) {
    const give = R.forFriend(me, f, helpRewardsOf).slice(0, 5), get = R.forMe(me, f, helpRewardsOf).slice(0, 5);
    if (give.length) rows.push(el('li', {}, el('b', { class: 'no-names' }, f.name), ' needs parts from your relics: ', give.map(x => x.relic + ' (' + x.parts.join(', ') + ')').join('; ')));
    if (get.length) rows.push(el('li', {}, el('b', { class: 'no-names' }, f.name), ' has relics with parts you need: ', get.map(x => x.relic + ' (' + x.parts.join(', ') + ')').join('; ')));
  }
  return el('section', { class: 'section' }, head,
    el('p', { class: 'dim' }, 'From their Pantheon: what ' + PantheonFormat.plural(friends.length, 'friend shares', 'friends share') + ' with you.'),
    el('h3', {}, 'Radshares'),
    shares.length ? el('ul', { class: 'plain' }, ...shares.slice(0, 20).map(s => el('li', {},
      el('b', {}, s.relic), s.vaulted ? el('span', { class: 'dim' }, ' (vaulted)') : null, ': ',
      s.holders.map(h => h.name + ' ' + R.refsText(h.refs)).join('; '),
      s.needers.length ? el('div', { class: 'dim' }, 'Needed: ' + s.needers.map(n => n.name + ' (' + n.parts.join(', ') + ')').join('; ')) : null,
      helpCopyButton(R.inviteLines(s.holders.filter(h => h.who !== 'me').map(h => h.name)).join('\n'), 'Copy /invite lines', status))))
      : el('p', { class: 'dim' }, 'No relic that you and 3 friends all hold.'),
    el('h3', {}, 'Parts in each other\'s relics'),
    rows.length ? el('ul', { class: 'plain' }, ...rows) : el('p', { class: 'dim' }, 'Nothing matches yet.'),
    status);
}
help.sections.push(helpRelicsSection);

// ---------- Mitra's Help tab ----------
function helpTab() {
  if (social.state !== 'ready' || !social.vault) return [el('p', { class: 'dim' }, 'Help with friends shows once Mitra is set up (the You tab).')];
  return [el('p', { class: 'dim' }, 'What friends share for help (from their Pantheon, as they report it), matched on this PC. Each part is set on the Sharing tab; nobody gets one until you choose.')]
    .concat(help.sections.map(f => { try { return f(); } catch (e) { return el('p', { class: 'dim' }, 'This part could not be shown: ' + e.message); } }));
}
helpStart();   // each look returns at once unless connected and someone reads a help part
