// Pantheon social, step 1 (no network): the player's identity on this page. Asked by the owner on 2026-12-18:
// "Start step 1", after deciding "Two levels in step 1", "A tick, no birthdate", "Step 1, opt-in switch" and "Let's
// focus on only the aspects that apply to people who friend each other."
//
// What it does: reads the key vault from the helper (/api/social/vault, kept with Windows' DPAPI for this Windows user)
// and holds the keys in memory as keys that cannot be exported again; makes an identity (a recovery key, a device key,
// a box key), the recovery kit file and its code, restores from a kit, keeps the device list, and signs the friend card.
// What it sends where: only to this PC's helper (127.0.0.1): the vault, me.json and contacts.json. Nothing leaves the PC
// except files the player saves. What it refuses: a kit whose key does not match its identity; removing a device or
// retiring during the 72 hours after a restore; making an identity without the 13+ tick.
'use strict';

const social = { state: 'unread', loading: null, supported: null, vault: null, ring: null, me: {}, contacts: { v: 1, list: [] }, code: '', message: '' };
const SOCIAL_DAY_MS = 24 * 3600 * 1000, SOCIAL_COOL_MS = 72 * 3600 * 1000, SOCIAL_CHECK_MS = 90 * SOCIAL_DAY_MS;

async function socialPost(path, value) {
  const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: typeof value === 'string' ? value : JSON.stringify(value) });
  const r = await answer.json().catch(() => ({}));
  if (!answer.ok || r.ok === false) throw new Error(r.error || ('HTTP ' + answer.status));
  return r;
}

// Reads the vault, me and the friend list once (again with force). Never throws: social.state says how it went.
function socialLoad(force) {
  if (social.loading && !force) return social.loading;
  social.state = 'loading';
  social.loading = (async () => {
    try {
      const X = PantheonSocialCrypto;
      if (social.supported === null) social.supported = await X.supported();
      const me = await api('/api/social/me'), contacts = await api('/api/social/contacts');
      // A damaged file (the helper keeps the copies aside at the next save) is not "none yet": it is said, and what friends
      // sent before is not forgotten (helpForget).
      social.unreadable = { me: !!(me && me.unreadable), contacts: !!(contacts && contacts.unreadable) };
      social.me = me && typeof me === 'object' && !me.unreadable ? me : {};
      social.contacts = contacts && Array.isArray(contacts.list) ? contacts : PantheonContacts.empty();
      const has = (await api('/api/social/state')).hasIdentity;
      const answer = has ? await fetch('/api/social/vault', { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' }) : { status: 404 };
      if (answer.status === 404) social.vault = null;
      // (0.1.91) 423: the vault is there but Windows will not open it now. Said in the helper's words, with Try again;
      // never taken for no identity (which would offer to make a new one over it).
      else if (answer.status === 423) { const b = await answer.json().catch(() => ({})); const e = new Error(b.message || 'Windows can\'t unlock your friends identity right now. Your identity file is kept as it is.'); e.locked = true; throw e; }
      else if (!answer.ok) throw new Error('HTTP ' + answer.status);
      else social.vault = (await answer.json()).vault || null;
      social.ring = social.vault && social.supported ? await X.keyring(social.vault) : null;
      social.code = social.vault ? PantheonSocialCodes.friendCode(await X.fingerprint(social.vault.dl.id)) : '';
      social.state = 'ready';
      if (social.ring && typeof socialReadStore === 'function') { try { const words = socialReadWords(await socialReadStore()); if (words) friendView.message = words; } catch (e) { } }
      if (social.unreadable.me || social.unreadable.contacts) friendView.message = socialUnreadableWords();
    } catch (e) {
      social.state = 'error';
      social.message = e && e.locked ? e.message : 'Could not read your Pantheon identity: ' + ((e && e.message) || e);
    }
    if (typeof current !== 'undefined' && current === 'friends' && typeof show === 'function') show('friends');
  })();
  return social.loading;
}

// What the player is told when the friend list or their own card is damaged, both copies.
function socialUnreadableWords() {
  const lost = social.unreadable.contacts ? 'Your friend list' + (social.unreadable.me ? ' and your friend card' : '') : 'Your friend card';
  return lost + ' could not be read: the file is damaged, and so is the copy from before. Pantheon keeps both aside. Your identity is not affected. '
    + (social.unreadable.contacts ? 'If you have a recovery kit, restoring from it brings back the friends you had when you saved it; otherwise add them again with their friend codes.' : 'Restoring from your recovery kit makes a new card.');
}
async function socialSaveVault() { await socialPost('/api/social/vault', social.vault); social.ring = await PantheonSocialCrypto.keyring(social.vault); }
async function socialSaveMe() { await socialPost('/api/social/me', social.me); }
async function socialSaveContacts() {
  await socialPost('/api/social/contacts', social.contacts);
  if (social.unreadable) social.unreadable.contacts = false;   // there is a new list now; the damaged copies are kept aside
}

// ---- what the You tab shows ----
const socialPending = () => !!(social.vault && social.vault.rec);                  // no kit saved yet: the recovery key is still here
const socialCooling = now => !!(social.vault && social.vault.restoredAt && (now || Date.now()) < social.vault.restoredAt + SOCIAL_COOL_MS);
const socialCoolEnds = () => (social.vault && social.vault.restoredAt ? social.vault.restoredAt + SOCIAL_COOL_MS : 0);
// The 90-day kit check-up: due when the last check (or the kit) is 90 days old and no "Remind me later" is waiting.
function socialCheckDue(now) {
  const m = social.me || {}, t = now || Date.now();
  if (!social.vault || socialPending()) return false;
  if (m.kitRemindAt && t < m.kitRemindAt) return false;
  return t - Number(m.kitCheckedAt || m.kitAt || 0) >= SOCIAL_CHECK_MS;
}
// (2026-12-27) 18 or older; it was 13 before. An old tick (age13) no longer counts: until the player ticks the new line,
// relayOn (relay.js) is false, so nothing goes to the relay or comes from it.
function socialTicked18() { return !!(social.me && social.me.age18 && social.me.age18.at); }
async function socialSetTick18(on) {
  social.me = Object.assign({}, social.me);
  delete social.me.age13;
  if (on) social.me.age18 = { at: Date.now() }; else delete social.me.age18;
  await socialSaveMe();
}

// ---- the card ----
// Signs a new card (seq + 1) from the vault's keys: after a name, box key or device list change.
async function socialSignCard(changes) {
  const v = social.vault, old = social.me.card || {}, now = Date.now(), box = v.box.find(b => !b.until) || v.box[v.box.length - 1];
  const card = await PantheonSocialCrypto.signCard(Object.assign({ id: v.dl.id, dl: v.dl, dev: v.dev.pub, box: box.pub, boxSince: box.since, seq: (old.seq || 0) + 1,
    name: old.name || '', routes: [], made: now }, changes || {}), v.dev.pkcs8);
  social.me = Object.assign({}, social.me, { card });
  await socialSaveMe();
  return card;
}
async function socialSetName(name) {
  const clean = PantheonAccountShare.cleanName(name);
  if (!social.vault || (social.me.card && social.me.card.name === clean)) return;
  await socialSignCard({ name: clean });
}
const socialLink = () => (social.me && social.me.card ? PantheonSocialCodes.linkText(social.me.card) : '');

// ---- making an identity ----
async function socialMakeIdentity(name) {
  if (!socialTicked18()) throw new Error('Tick "I am 18 or older" first.');
  if (social.vault) throw new Error('This PC already has an identity.');
  const made = await PantheonSocialCrypto.makeIdentity({ name: PantheonAccountShare.cleanName(name), now: Date.now(), label: 'This PC' });
  social.vault = made.vault;
  await socialSaveVault();
  social.me = Object.assign({}, social.me, { card: made.card, madeAt: Date.now(), kitAt: null, kitCheckedAt: null, restoredAt: null });
  await socialSaveMe();
  social.code = PantheonSocialCodes.friendCode(await PantheonSocialCrypto.fingerprint(social.vault.dl.id));
}

// ---- the recovery kit ----
// A fresh code: { bytes (20), text (8 groups of 4) }.
function socialNewCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return { bytes, text: PantheonSocialCodes.recoveryCodeText(bytes) };
}
// The kit's body: the recovery key from the vault (pending) or from a kit just opened (recPkcs8).
function socialKitBody(recPkcs8, withContacts) {
  const v = social.vault, rec = recPkcs8 || (v.rec && v.rec.pkcs8);
  if (!rec) throw new Error('Open one of your kits first: the recovery key is not on this PC.');
  const contacts = withContacts ? { v: 1, list: (social.contacts.list || []).filter(c => c.state === 'friend' || c.state === 'blocked').map(c => ({ id: c.id, state: c.state, name: c.name, card: c.card, dl: c.dl, addedAt: c.addedAt, how: c.how })) } : null;
  return PantheonSocialCrypto.kitBody({ rec: { pkcs8: rec, pub: v.dl.id }, dl: v.dl, retire: v.retire }, (social.me.card || {}).name, contacts);
}
// The kit file's text for a body and a code.
async function socialKitText(body, code) {
  const kit = await PantheonSocialCrypto.makeKit(body, code.bytes, Date.now(), social.vault.dl.id);
  return JSON.stringify(kit);
}
// After the player typed the last group back: the recovery key leaves the vault (it is in the kit now).
async function socialKitDone() {
  const now = Date.now();
  if (social.vault.rec) { social.vault = Object.assign({}, social.vault, { rec: null }); await socialSaveVault(); }
  social.me = Object.assign({}, social.me, { kitAt: now, kitCheckedAt: now, kitRemindAt: null });
  await socialSaveMe();
}
// A kit file's text and a typed code opened: { ok, kit, body } or { ok: false, error }.
async function socialOpenKit(text, codeText) {
  let kit;
  try { kit = JSON.parse(text); } catch (e) { return { ok: false, error: 'This is not a Pantheon recovery kit (it is not JSON).' }; }
  const code = PantheonSocialCodes.readRecoveryCode(codeText);
  if (!code.ok) return code;
  const r = await PantheonSocialCrypto.openKit(kit, code.bytes);
  if (!r.ok) return r;
  if (r.body.idPub !== kit.idPub) return { ok: false, error: 'The kit is broken: its inside and outside name different identities.' };
  return { ok: true, kit, body: r.body };
}
// Check my kit: a kit just opened (socialOpenKit) is checked to be this identity's, then forgotten.
async function socialCheckKit(r) {
  if (r.body.idPub !== social.vault.dl.id) return { ok: false, error: 'This kit opens, but it is for another identity (' + PantheonSocialCodes.friendCode(await PantheonSocialCrypto.fingerprint(r.body.idPub)) + ').' };
  social.me = Object.assign({}, social.me, { kitCheckedAt: Date.now(), kitRemindAt: null });
  await socialSaveMe();
  return { ok: true };
}
async function socialRemindLater() {
  social.me = Object.assign({}, social.me, { kitRemindAt: Date.now() + 7 * SOCIAL_DAY_MS });
  await socialSaveMe();
}

// ---- restoring ----
// From an opened kit: new device and box keys, the device list seq + 1 with this PC (and the devices kept).
// o: { keep: [device keys], label }.
async function socialRestore(opened, o) {
  const X = PantheonSocialCrypto, same = social.vault && social.vault.dl.id === opened.body.idPub, now = Date.now();
  const r = await X.restore(opened.body, { now, label: (o && o.label) || 'This PC', keep: (o && o.keep) || [], seenSeq: same ? social.vault.dl.seq : 0,
    cardSeq: same && social.me.card ? social.me.card.seq : 0, name: same && social.me.card ? social.me.card.name : opened.body.name });
  social.vault = r.vault;
  await socialSaveVault();
  if (opened.body.contacts && Array.isArray(opened.body.contacts.list) && (!same || !(social.contacts.list || []).length)) {
    social.contacts = { v: 1, list: opened.body.contacts.list.map(c => Object.assign({ conflict: false }, c)) };
    await socialSaveContacts();
  }
  social.me = Object.assign({}, social.me, { card: r.card, kitAt: opened.kit.made, kitCheckedAt: now, kitRemindAt: null, restoredAt: now });
  await socialSaveMe();
  social.code = PantheonSocialCodes.friendCode(await X.fingerprint(social.vault.dl.id));
}

// ---- devices ----
// Remove a device (not this one): the recovery key from an opened kit signs a new list (seq + 1).
async function socialRemoveDevice(k, opened) {
  if (socialCooling()) throw new Error('Not until ' + new Date(socialCoolEnds()).toLocaleString(PantheonFormat.locale()) + ' (72 hours after a restore).');
  if (k === social.vault.dev.pub) throw new Error('This PC cannot remove itself.');
  if (opened.body.idPub !== social.vault.dl.id) throw new Error('That kit is for another identity.');
  const dl = social.vault.dl;
  const next = await PantheonSocialCrypto.signDeviceList({ id: dl.id, seq: dl.seq + 1, made: Date.now(), devs: dl.devs.filter(d => d.k !== k) }, opened.body.rec);
  social.vault = Object.assign({}, social.vault, { dl: next });
  await socialSaveVault();
  await socialSignCard({ dl: next });
}
// A new box key: the old one is kept 30 days for envelopes already on their way.
async function socialNewBoxKey() {
  const X = PantheonSocialCrypto, b64 = PantheonSocialCodes.b64u, kp = await X.newKeyPair('X25519'), now = Date.now();
  const box = social.vault.box.map(b => (b.until ? b : Object.assign({}, b, { until: now }))).filter(b => !b.until || b.until + 30 * SOCIAL_DAY_MS > now);
  box.push({ pkcs8: b64(kp.pkcs8), pub: b64(kp.pub), since: now, until: null });
  social.vault = Object.assign({}, social.vault, { box });
  await socialSaveVault();
  await socialSignCard({ box: b64(kp.pub), boxSince: now });
}

// ---- friends (commit 7: adding them, the Requests tab) ----
// The helper's store folder of a sender: the first 16 hex of SHA-256 of their identity key.
async function socialSenderFolder(id) { return PantheonSocialCrypto.hex(await PantheonSocialCrypto.fingerprint(id)).slice(0, 16); }
// A friend card from a link, a QR picture or a card file, checked: { ok, card, code, own, contact, keyChanged } or
// { ok: false, error }. Nothing is kept until the player presses Add.
async function socialCheckCard(card) {
  const X = PantheonSocialCrypto, v = await X.verifyCard(card);
  if (!v.ok) return { ok: false, error: 'This friend card does not check (' + v.error + '). Ask your friend to copy their link again.' };
  const code = PantheonSocialCodes.friendCode(await X.fingerprint(card.id));
  const contact = PantheonContacts.find(social.contacts, card.id);
  const sameName = PantheonContacts.sameName(social.contacts, card.name, card.id);
  return { ok: true, card, code, own: !!(social.vault && social.vault.dl.id === card.id), contact, keyChanged: sameName ? sameName.id : '' };
}
// Reads what the player pasted or picked: a friend link, or a card file's text. { ok, card } or { ok: false, error }.
function socialReadCardText(text) {
  const t = String(text || '').trim();
  if (t.startsWith(PantheonSocialCodes.LINK_PREFIX)) { const r = PantheonSocialCodes.readLink(t); return r.ok ? { ok: true, card: r.card } : r; }
  if (/^PNTH-/i.test(t)) return { ok: false, error: 'That is a friend code. Codes are for checking a friend, not for adding one: ask them for their friend link or QR picture.' };
  try { const o = JSON.parse(t); if (o && o.p === 'PNKC1') return { ok: true, card: o }; } catch (e) { }
  return { ok: false, error: 'This is not a Pantheon friend link (they start with pantheon://friend/).' };
}
async function socialAddFriend(card, how) {
  if (!social.vault) throw new Error('Make your identity first (the You tab).');
  const r = PantheonContacts.add(social.contacts, card, how, Date.now());
  if (r.status === 'blocked') throw new Error('You blocked this key. Unblock it on the Requests tab first.');
  if (r.status === 'conflict') throw new Error('This card clashes with the one you have for this friend (two PCs claim the same identity). Ask them which is right.');
  social.contacts = r.list;
  await socialSaveContacts();
  return r;
}
// A share file (PNB1): its card checked, its envelopes into the helper's store; a friend's card applied, someone
// else's kept as a request. { ok, card, code, status: 'friend' | 'pending' | 'blocked' | 'own', added } or { ok: false, error }.
async function socialImportBundle(text) {
  const b = PantheonEnvelope.readBundle(text, Date.now());
  if (!b.ok) return b;
  const c = await socialCheckCard(b.card);
  if (!c.ok) return c;
  if (c.own) return { ok: false, error: 'This is your own share file.' };
  if (c.contact && c.contact.state === 'blocked') return { ok: true, card: b.card, code: c.code, status: 'blocked', added: 0 };
  const stored = await socialPost('/api/social/import', text);
  let status;
  if (c.contact && c.contact.state === 'friend') {
    const r = PantheonContacts.applyCard(social.contacts, b.card, Date.now());
    social.contacts = r.list;
    status = r.status === 'conflict' ? 'conflict' : 'friend';
  } else {
    social.contacts = PantheonContacts.addPending(social.contacts, b.card, Date.now()).list;
    status = 'pending';
  }
  await socialSaveContacts();
  return { ok: true, card: b.card, code: c.code, status, added: stored.added || 0, bad: b.bad };
}
// The envelopes kept from one sender (ids), and dropping them.
async function socialDropFrom(id) {
  const folder = await socialSenderFolder(id), list = (await api('/api/social/store')).envelopes || [];
  const ids = list.filter(e => e.sender === folder).map(e => e.id);
  if (ids.length) await socialPost('/api/social/drop', { ids });
  return ids.length;
}
async function socialIgnore(id) { social.contacts = PantheonContacts.remove(social.contacts, id); await socialSaveContacts(); await socialDropFrom(id); }
async function socialBlock(id) { social.contacts = PantheonContacts.block(social.contacts, id, Date.now()); await socialSaveContacts(); await socialDropFrom(id); }
async function socialUnblock(id) { social.contacts = PantheonContacts.remove(social.contacts, id); await socialSaveContacts(); }
async function socialLinkFile(id, fileId) { social.contacts = PantheonContacts.link(social.contacts, id, fileId); await socialSaveContacts(); }
const socialShortCode = code => String(code || '').slice(0, 9) + '…';
// Remove a friend: they leave the list, their envelopes and their account file go. (From commit 8 the scopes they
// read get new keys too: socialAfterRemove.)
async function socialRemoveFriend(id) {
  const c = PantheonContacts.find(social.contacts, id);
  social.contacts = PantheonContacts.remove(social.contacts, id);
  await socialSaveContacts();
  await socialDropFrom(id);
  if (typeof helpForget === 'function') helpForget();   // (help.js) their posts, lists and presence
  if (c && c.linked) { try { await postJson('/api/friends/delete', { id: c.linked }); } catch (e) { } friendView.list = null; }
  if (typeof socialAfterRemove === 'function') await socialAfterRemove(id);
}

// ---- sharing (commit 8: scopes, their keys, share files, reading friends' shares) ----
// Who reads what: me.sharing (PantheonScopes settings). The keys: vault.scopes[scopeId] = [epochs], me.scopeIds
// { label: scopeId }, me.given { label: { epoch, ids } } (who was given the current key). A reader taken off, or a key
// 90 days old, means a new epoch; the old keys stay with those who had them ("They keep what they already have").
const SOCIAL_KEEP_EPOCHS = 3;
const socialSharing = () => PantheonScopes.clean(social.me.sharing);
const socialFriends = () => (social.contacts.list || []).filter(c => c.state === 'friend' && !c.conflict && c.card);
async function socialSetAudience(label, audience, chosen) {
  const s = socialSharing();
  if (!s.scopes[label] || !PantheonScopes.AUDIENCES.includes(audience)) return;
  s.scopes[label] = { audience, chosen: Array.isArray(chosen) ? chosen : s.scopes[label].chosen };
  social.me = Object.assign({}, social.me, { sharing: s });
  await socialSaveMe();
}
// Whether one friend reads a scope, set from their own page (the "Sharing with them" tab).
async function socialSetReader(label, id, on) {
  const s = socialSharing(), sc = s.scopes[label], all = socialFriends().map(c => c.id);
  let chosen = sc.audience === 'all' ? all.slice() : sc.audience === 'chosen' ? sc.chosen.slice() : [];
  chosen = on ? [...new Set(chosen.concat([id]))] : chosen.filter(x => x !== id);
  const audience = chosen.length === 0 ? 'nobody' : all.every(x => chosen.includes(x)) && sc.audience === 'all' ? 'all' : 'chosen';
  await socialSetAudience(label, audience, chosen);
}
function socialCurrent(label) {
  const sid = (social.me.scopeIds || {})[label], eps = sid && social.vault.scopes ? social.vault.scopes[sid] : null;
  return eps && eps.length ? { sid, ep: eps[eps.length - 1] } : null;
}
async function socialNewEpoch(label, now) {
  const ids = Object.assign({}, social.me.scopeIds || {});
  const sid = ids[label] || PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16)));
  const eps = (social.vault.scopes || {})[sid] || [];
  const e = Object.assign(await PantheonSocialCrypto.newScopeEpoch((eps.length ? eps[eps.length - 1].epoch : 0) + 1, now), { label });
  social.vault = Object.assign({}, social.vault, { scopes: Object.assign({}, social.vault.scopes, { [sid]: eps.concat([e]).slice(-SOCIAL_KEEP_EPOCHS) }) });
  ids[label] = sid;
  social.me = Object.assign({}, social.me, { scopeIds: ids });
}
// Brings every scope's key up to date with its readers. Returns { rotated: [labels] }.
async function socialPrepareScopes() {
  const now = Date.now(), s = socialSharing(), given = {}, before = social.me.given || {};
  for (const [label, g] of Object.entries(before)) given[label] = g.ids || [];
  const changes = PantheonScopes.changes(s, social.contacts, given), rotated = [];
  const after = {};
  for (const l of PantheonScopes.labels()) {
    const readers = PantheonScopes.readersOf(s, social.contacts, l.label);
    let cur = socialCurrent(l.label);
    // A friend taken off a part: a new key now, even when nobody reads that part any more (else the old key, which
    // they hold, would open it again once someone is given it). Every 90 days too, while someone reads it.
    const dropped = !!cur && changes.some(c => c.label === l.label && c.rotate), due = !!cur && readers.length > 0 && PantheonScopes.dueForRotation(cur.ep, now);
    if ((readers.length && !cur) || dropped || due) { await socialNewEpoch(l.label, now); if (cur) rotated.push(l.label); cur = socialCurrent(l.label); }
    if (cur) after[l.label] = { epoch: cur.ep.epoch, ids: readers };
  }
  social.me = Object.assign({}, social.me, { given: after });
  await socialSaveVault();
  await socialSaveMe();
  return { rotated };
}
async function socialAfterRemove() {
  await socialPrepareScopes();
  if (typeof relayAccessSync === 'function') { try { await relayAccessSync(); } catch (e) { /* the next mail check */ } }
}

// A share file. who: 'all', or a list of friend ids. o: { inventory, name, game, stats }. Returns { text, envs,
// readers, picks, skipped: [labels too large] }.
async function socialMakeBundle(who, o) {
  await socialPrepareScopes();
  const X = PantheonSocialCrypto, S = PantheonAccountShare, now = Date.now(), v = social.vault, ring = social.ring, s = socialSharing();
  const box = ring.boxes.find(b => !b.until) || ring.boxes[ring.boxes.length - 1];
  const targets = socialFriends().filter(c => who === 'all' || who.includes(c.id));
  const envs = [], picks = [], skipped = [];
  for (const l of PantheonScopes.labels()) {
    if (l.live) continue;   // (social step 2, piece 7) presence goes through the relay only, never in a file
    const readers = PantheonScopes.readersOf(s, social.contacts, l.label).filter(id => targets.some(c => c.id === id));
    const cur = socialCurrent(l.label);
    if (!readers.length || !cur) continue;
    // (Social step 3, help.js) A help part (relics...) is made by help.js; with none, nothing for it goes in the file.
    let hp = null;
    if (l.help) { try { hp = typeof helpPart === 'function' ? await helpPart(l.label) : null; } catch (e) { hp = null; } if (!hp) continue; }
    let packed;
    try {
      if (hp) packed = await X.packContent(hp.kind, hp.data, { compress: true });
      else {
        const data = l.pick ? S.exportPart(o.inventory, l.pick, o.name, now, o.game) : { stats: o.stats || {} };
        if (!l.pick && !o.stats) continue;
        packed = await X.packContent(l.pick ? 'acct.part' : 'acct.stats', data, { compress: true });
      }
    } catch (e) { skipped.push(l.name); continue; }
    const rk = ring.scopes[cur.sid].find(e => e.epoch === cur.ep.epoch);
    envs.push(await X.scopeSeal({ padded: packed.padded, z: packed.z, from: v.dl.id, scopeId: cur.sid, epoch: cur.ep.epoch, scopeKey: rk.key, sender: rk.sk, t: now }));
    if (l.pick) picks.push(l.pick);
    for (const id of readers) {
      const c = targets.find(x => x.id === id);
      const k = await X.packContent('scope.key', { scope: cur.sid, label: l.label, epoch: cur.ep.epoch, key: cur.ep.key, skPub: cur.ep.sk.pub, from: cur.ep.made });
      envs.push(await X.seal({ padded: k.padded, z: k.z, from: v.dl.id, myBox: box, toBox: c.card.box, t: now }));
    }
  }
  return { text: PantheonEnvelope.bundleText(social.me.card, envs), envs, readers: targets.length, picks, skipped };
}
// "Anyone with the file": the plan 50 file, signed by this PC (an open envelope).
async function socialMakeOpenBundle(o) {
  const X = PantheonSocialCrypto, file = PantheonAccountShare.exportAccount(o.inventory, o.picks, o.name, Date.now(), o.game, o.stats);
  const packed = await X.packContent('acct.snapshot', { file }, { compress: true });
  const env = await X.openSign({ padded: packed.padded, z: packed.z, from: social.vault.dl.id, dev: social.ring.dev, t: Date.now() });
  return { text: PantheonEnvelope.bundleText(social.me.card, [env]), envs: [env] };
}

// Reads every envelope waiting in the store from friends: keys first, then their parts. A friend's parts are joined
// into a plan 50 file and kept by the helper (signed by their key), so every view of the Friends page works as before.
// Returns { read, friends: [names] }.
async function socialReadStore() {
  if (!social.ring) return { read: 0, friends: [], refused: [] };
  const X = PantheonSocialCrypto, now = Date.now(), list = (await api('/api/social/store')).envelopes || [];
  const seenDoc = await api('/api/social/seen'), seen = new Set(Array.isArray(seenDoc.ids) ? seenDoc.ids : []);
  const byFolder = {};
  for (const c of social.contacts.list || []) if (c.state === 'friend' && !c.conflict) byFolder[await socialSenderFolder(c.id)] = c.id;
  // (linked-pcs.js) Mail from this player's own other PCs, only as the relay brought it.
  const own = social.vault.dl.id, ownFolder = typeof linkedApply === 'function' && linkedReads() ? await socialSenderFolder(own) : '', changes = [];
  if (ownFolder) byFolder[ownFolder] = own;
  const ownCard = () => Object.assign({}, social.me.card, { oldBoxes: social.vault.box.filter(b => b.until).map(b => ({ pub: b.pub, until: b.until })) });
  const cardOf = id => (ownFolder && id === own ? ownCard() : PantheonContacts.cardOf(social.contacts, id));
  const got = [];
  for (const m of list) if (byFolder[m.sender] && !seen.has(m.id)) { try { got.push({ m, json: await api('/api/social/envelope?id=' + m.id) }); } catch (e) { } }
  const order = { seal: 0, open: 1, scope: 2 };
  // Oldest first within a class (the store lists the newest first), so the last word of a friend is the one kept.
  got.sort((a, b) => (order[a.json.cls] || 0) - (order[b.json.cls] || 0) || (Number(a.json.t) || 0) - (Number(b.json.t) || 0));
  const parts = {}, stats = {}, drop = [];
  let read = 0, vaultChanged = false, contactsChanged = false;
  for (const g of got) {
    if (g.json.cls === 'scope' && vaultChanged) { await socialSaveVault(); vaultChanged = false; }
    let r = null;
    try { r = await X.open(g.json, social.ring, cardOf, now); } catch (e) { /* (2026-12-27) one that can't be read never keeps the rest from being read */ }
    if (ownFolder && g.m.sender === ownFolder) {
      if (r && r.ok && r.kind === 'pc.contact' && g.m.mark === 'mail') changes.push(r.data);
      seen.add(g.m.id); drop.push(g.m.id); continue;
    }
    if (!r) continue;
    // A friend who restored their identity on another PC seals with a new key: their newest card is asked for once, and
    // the envelope opened again. While the relay can't be asked the envelope waits.
    if (!r.ok && /not in the sender's card/.test(r.error) && typeof relayFreshCard === 'function') {
      const fresh = await relayFreshCard(byFolder[g.m.sender]);
      if (fresh === 'later') continue;
      if (fresh === 'updated') { contactsChanged = true; try { r = await X.open(g.json, social.ring, cardOf, now); } catch (e) { continue; } }
    }
    if (!r.ok) {
      if (/no key for this part/.test(r.error)) continue;            // a key may come with a later file
      seen.add(g.m.id); drop.push(g.m.id); continue;
    }
    read++;
    if (r.kind === 'scope.key' && r.data.label && PantheonScopes.isLabel(r.data.label)) {
      const held = Object.assign({}, social.vault.held || {}), mine = Object.assign({}, held[r.from] || {});
      const eps = (mine[r.data.scope] || []).filter(e => e.epoch !== r.data.epoch).concat([{ epoch: r.data.epoch, key: r.data.key, skPub: r.data.skPub, label: r.data.label }]);
      mine[r.data.scope] = eps.sort((a, b) => a.epoch - b.epoch).slice(-SOCIAL_KEEP_EPOCHS);
      held[r.from] = mine;
      social.vault = Object.assign({}, social.vault, { held });
      vaultChanged = true; seen.add(g.m.id); drop.push(g.m.id);
    } else if (r.kind === 'acct.part') {
      (parts[r.from] = parts[r.from] || []).push({ part: r.data, id: g.m.id });
    } else if (r.kind === 'acct.stats') {
      if (!stats[r.from] || g.json.t > stats[r.from].t) stats[r.from] = { t: g.json.t, data: r.data.stats, id: g.m.id };
    } else if (r.kind === 'id.retire' && r.data.notice && r.data.notice.id === r.from && await X.verifyRetire(r.data.notice)) {
      social.contacts = PantheonContacts.retire(social.contacts, r.from, now); contactsChanged = true;
      const held = Object.assign({}, social.vault.held || {}); delete held[r.from]; social.vault = Object.assign({}, social.vault, { held }); vaultChanged = true;
      seen.add(g.m.id); drop.push(g.m.id);
    } else {
      // (Social step 2, pieces 5 and 7, requests.js) A friend's whispered name check, its answer, presence: handled there.
      if (typeof requestsOnFriendContent === 'function') { try { if (await requestsOnFriendContent(r, now)) contactsChanged = true; } catch (e) { } }
      seen.add(g.m.id); drop.push(g.m.id);
    }
  }
  if (vaultChanged) await socialSaveVault();
  const names = [], refused = [];   // refused: a friend's joined file this PC would not keep, and why
  let kept = null;   // the friend files already kept: a joined file the same as the one kept is not imported again
  for (const from of new Set(Object.keys(parts).concat(Object.keys(stats)))) {
    const ps = parts[from] || [], c = PantheonContacts.find(social.contacts, from);
    // The newest part of each pick is kept in the store (until a newer one replaces it); older ones go.
    const newest = {};
    for (const p of ps) if (!newest[p.part.pick] || p.part.made >= newest[p.part.pick].part.made) newest[p.part.pick] = p;
    for (const p of ps) if (newest[p.part.pick] !== p) drop.push(p.id);
    const j = PantheonAccountShare.joinParts(Object.values(newest).map(p => p.part), stats[from] ? stats[from].data : null);
    if (!j.ok) continue;
    const f = j.file, text = PantheonAccountShare.exportText(f.data, f.picks, f.name, f.madeAt, f.game, f.stats);
    if (!kept) { try { kept = (await api('/api/friends')).friends || []; } catch (e) { kept = []; } }
    const same = c && c.linked && kept.find(k => k.id === c.linked && Number(k.madeAt) === Number(f.madeAt) && (k.picks || []).join() === f.picks.join());
    if (same) continue;
    const answer = await fetch('/api/friends/import?signedBy=' + (await socialSenderFolder(from)), { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: text });
    const res = await answer.json().catch(() => ({}));
    if (answer.ok && res.ok && res.friend && c && c.linked !== res.friend.id) { social.contacts = PantheonContacts.link(social.contacts, from, res.friend.id); contactsChanged = true; }
    if (answer.ok && res.ok) { if (c) names.push(c.name || 'a friend'); }
    else refused.push({ name: (c && c.name) || 'a friend', error: String(res.error || 'it was not taken') });
  }
  if (contactsChanged) await socialSaveContacts();
  if (drop.length) { try { await socialPost('/api/social/drop', { ids: [...new Set(drop)] }); } catch (e) { } }
  const ids = [...seen].slice(-5000);
  await socialPost('/api/social/seen', { ids });
  if (changes.length) await linkedApply(changes);
  if (names.length) friendView.list = null;
  return { read, friends: names, refused };
}

// What a read of the store brought, in words for the Friends page; '' when there is nothing to say.
function socialReadWords(r) {
  const friends = (r && r.friends) || [], refused = (r && r.refused) || [];
  return [friends.length ? 'New from ' + friends.join(', ') + '.' : '']
    .concat(refused.map(x => 'What ' + x.name + ' shared could not be kept: ' + x.error)).filter(Boolean).join(' ');
}

// "Open once without adding": a share file for anyone, from someone not a friend: shown, not kept.
async function socialOpenOnce(c, status) {
  const X = PantheonSocialCrypto, folder = await socialSenderFolder(c.id), list = (await api('/api/social/store')).envelopes || [];
  const cardOf = id => PantheonContacts.cardOf(social.contacts, id);
  for (const m of list.filter(e => e.sender === folder)) {
    const r = await X.open(await api('/api/social/envelope?id=' + m.id), social.ring, cardOf, Date.now());
    if (!r.ok || r.kind !== 'acct.snapshot') continue;
    const read = PantheonAccountShare.readAccountFile(JSON.stringify(r.data.file));
    if (!read.ok) { status.textContent = read.error; return; }
    await loadCatalogue();
    const acc = PantheonAccount.buildAccount(read.file.data, catalogue, {});
    friendView.open = Object.assign({ id: null, once: true, file: read.file, account: acc }, friendsProgress(acc));
    show('friends'); window.scrollTo(0, 0);
    return;
  }
  status.textContent = 'This file holds nothing you can open without adding them: its parts are sealed to their friends.';
}

// ---- the link switch and the shared folder (commit 9) ----
// A friend link clicked in another app (when the player turned the switch on) waits in the helper; the page looks for
// it every few seconds while it is in front, and opens the "Add a friend" check window with it. Nothing is added
// until the player presses Add.
let socialIncomingTimer = null;
function socialWatchIncoming(on) {
  if (on && !socialIncomingTimer) socialIncomingTimer = PantheonActive.every(3000, socialCheckIncoming);   // (0.1.89) asleep while not in use
  if (!on && socialIncomingTimer) { socialIncomingTimer.stop(); socialIncomingTimer = null; }
}
async function socialCheckIncoming() {
  if (document.visibilityState !== 'visible') return;
  if (typeof pantheonActiveNow === 'function' && !pantheonActiveNow()) return;   // (0.1.88) not while Pantheon is not in use
  let r;
  try { r = await api('/api/social/incoming'); } catch (e) { return; }
  if (!r || !r.link) return;
  if (social.state !== 'ready') await socialLoad();
  PantheonBlocks.rememberTab('mitra', 'friends');
  friendView.open = null;
  if (current !== 'friends') show('friends');
  const status = document.querySelector('#main .share-status') || el('p');
  await socialAddFromText(r.link, status, 'link');
}
async function socialSetLinkSwitch(on) {
  const r = await socialPost('/api/social/linkswitch', { on: !!on });
  socialWatchIncoming(!!r.on);
  return r;
}
// At start: watch for links only when the switch is on (one small request to this PC's helper).
setTimeout(() => { if (typeof api === 'function') api('/api/social/linkswitch').then(r => socialWatchIncoming(!!(r && r.on))).catch(() => { }); }, 4000);

// The shared folder: { path, me, lastRead }; set with this identity's card; read into the store.
async function socialSetFolder(path) {
  if (!path) return socialPost('/api/social/folder', { path: '' });
  if (!social.vault || !social.me.card) throw new Error('Make your identity first.');
  return socialPost('/api/social/folder', { path, me: await socialSenderFolder(social.vault.dl.id), card: JSON.stringify(social.me.card) });
}
async function socialReadFolder() {
  const r = await socialPost('/api/social/folder/read', {});
  const s = await socialReadStore();
  return Object.assign({}, r, { friends: s.friends });
}
