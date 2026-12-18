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
      social.me = me && typeof me === 'object' ? me : {};
      social.contacts = contacts && Array.isArray(contacts.list) ? contacts : PantheonContacts.empty();
      const has = (await api('/api/social/state')).hasIdentity;
      const answer = has ? await fetch('/api/social/vault', { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' }) : { status: 404 };
      if (answer.status === 404) social.vault = null;
      else if (!answer.ok) throw new Error('HTTP ' + answer.status);
      else social.vault = (await answer.json()).vault || null;
      social.ring = social.vault && social.supported ? await X.keyring(social.vault) : null;
      social.code = social.vault ? PantheonSocialCodes.friendCode(await X.fingerprint(social.vault.dl.id)) : '';
      social.state = 'ready';
    } catch (e) {
      social.state = 'error';
      social.message = 'Could not read your Pantheon identity: ' + ((e && e.message) || e);
    }
    if (typeof current !== 'undefined' && current === 'friends' && typeof show === 'function') show('friends');
  })();
  return social.loading;
}

async function socialSaveVault() { await socialPost('/api/social/vault', social.vault); social.ring = await PantheonSocialCrypto.keyring(social.vault); }
async function socialSaveMe() { await socialPost('/api/social/me', social.me); }
async function socialSaveContacts() { await socialPost('/api/social/contacts', social.contacts); }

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
function socialTicked13() { return !!(social.me && social.me.age13 && social.me.age13.at); }
async function socialSetTick13(on) {
  social.me = Object.assign({}, social.me);
  if (on) social.me.age13 = { at: Date.now() }; else delete social.me.age13;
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
  if (!socialTicked13()) throw new Error('Tick "I am 13 or older" first.');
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
  if (socialCooling()) throw new Error('Not until ' + new Date(socialCoolEnds()).toLocaleString() + ' (72 hours after a restore).');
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
  const sameName = card.name ? (social.contacts.list || []).find(c => c.id !== card.id && c.state === 'friend' && c.name && c.name.toLowerCase() === card.name.toLowerCase()) : null;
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
  if (c && c.linked) { try { await postJson('/api/friends/delete', { id: c.linked }); } catch (e) { } friendView.list = null; }
  if (typeof socialAfterRemove === 'function') await socialAfterRemove(id);
}
