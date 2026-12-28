// Pantheon engine: the friend list's states and rules (social step 1, files only). Asked: "Start step 1" (the owner),
// with "Two levels in step 1": a friend is their recovery key, pinned on first add; their device list (signed by that
// key) says which devices may sign their cards. Pure functions over the list; every card and device list handed in
// must already be verified by social-crypto.js.
//
// Rules: a card with another recovery key is never applied to a friend (it is a new contact, marked "their key
// changed" when the name is one already known); a lower card or list seq is ignored; a higher device list is applied
// and noted for 72 hours ("restored on a new PC" or "added a device"); two different lists with the same seq are a
// conflict, and no card from a device outside the list held is taken until a higher seq settles it.
// States: friend, blocked, retired, file (an old plan 50 file friend, not a key).
'use strict';

(function (global) {
  const NOTE_MS = 72 * 3600 * 1000;
  const STATES = ['friend', 'blocked', 'retired', 'pending'];
  const empty = () => ({ v: 1, list: [] });
  const copyList = list => ({ v: 1, list: (list && Array.isArray(list.list) ? list.list : []).map(c => Object.assign({}, c)) });
  const find = (list, id) => (list && list.list ? list.list.find(c => c.id === id) : null) || null;

  // The device list held moves to dl when it may: { status: 'applied' | 'same' | 'older' | 'conflict' | 'refused', note }.
  // The relay's rule (social step 2) for a list signed by a device (`by`) rather than the recovery key: the signer is on
  // the list held, the new list only adds (keeps every device and has more), and it does not come while the last change
  // is in its 72-hour cooling-off (coolUntil). The recovery key's list is always taken: it is the undo.
  // With no list held (a first card) there is nothing to check a device's change against, as on the relay: the card's
  // own list is taken and the friend's code is what the player compares.
  function deviceListStep(held, dl, now, coolUntil) {
    if (!held) return { status: 'applied', note: null };
    if (dl.seq < held.seq) return { status: 'older' };
    if (dl.seq === held.seq) return { status: dl.sig === held.sig ? 'same' : 'conflict' };
    if (dl.by) {
      if (!held.devs.some(d => d.k === dl.by)) return { status: 'refused', reason: 'signer' };
      if (!held.devs.every(d => dl.devs.some(n => n.k === d.k)) || dl.devs.length <= held.devs.length) return { status: 'refused', reason: 'adds_only' };
      if (coolUntil && coolUntil > now) return { status: 'refused', reason: 'cooling_off' };
    }
    const before = new Set(held.devs.map(d => d.k)), after = new Set(dl.devs.map(d => d.k));
    const removed = [...before].some(k => !after.has(k)), added = [...after].some(k => !before.has(k));
    return { status: 'applied', note: removed ? { kind: 'restored', at: now, until: now + NOTE_MS } : added ? { kind: 'added', at: now, until: now + NOTE_MS } : null };
  }

  // A verified device list applied to a contact: { list, status }. Every change after the first starts a 72-hour
  // cooling-off (coolUntil) in which only the recovery key may change the list again.
  function applyDeviceList(list, id, dl, now) {
    const out = copyList(list), c = find(out, id);
    if (!c || dl.id !== id) return { list: out, status: 'unknown' };
    const step = deviceListStep(c.dl, dl, now, c.coolUntil);
    if (step.status === 'applied') {
      if (c.dl) c.coolUntil = now + NOTE_MS;
      c.dl = dl; c.conflict = false; if (step.note) c.note = step.note; if (c.card && !dl.devs.some(d => d.k === c.card.dev)) c.cardStale = true;
    }
    if (step.status === 'conflict') c.conflict = true;
    return { list: out, status: step.status };
  }

  // A verified card applied to the contact with its recovery key: { list, status: 'updated' | 'older' | 'conflict' |
  // 'unknown' | 'blocked' }.
  function applyCard(list, card, now) {
    let out = copyList(list), c = find(out, card.id);
    if (!c) return { list: out, status: 'unknown' };
    if (c.state === 'blocked') return { list: out, status: 'blocked' };
    const d = applyDeviceList(out, card.id, card.dl, now);
    out = d.list; c = find(out, card.id);
    if (d.status === 'refused') return { list: out, status: 'conflict' };
    if (d.status === 'conflict' || (d.status === 'older' && !c.dl.devs.some(x => x.k === card.dev))) return { list: out, status: 'conflict' };
    if (!c.dl.devs.some(x => x.k === card.dev)) return { list: out, status: 'conflict' };
    if (c.card && card.seq <= c.card.seq && !c.cardStale) return { list: out, status: 'older' };
    if (c.card && c.card.box !== card.box) c.oldBoxes = (c.oldBoxes || []).filter(b => b.until + 30 * 24 * 3600 * 1000 > now).concat([{ pub: c.card.box, until: now }]);
    c.card = card; c.cardStale = false; c.name = shownName(card.name); c.seenAt = now;
    return { list: out, status: 'updated' };
  }

  // (2026-12-27) A name as it is shown: without characters that can't be seen or that turn the reading direction around,
  // so a name on the screen is the name it looks like. nameKey: for telling whether two names look the same.
  const UNSEEN = /[\p{Cc}\p{Cf}\u034f\u115f\u1160\u3164\uffa0]/gu;
  const shownName = name => (typeof name === 'string' ? name : '').replace(UNSEEN, '').replace(/\s+/g, ' ').trim();
  const nameKey = name => shownName(shownName(name).normalize('NFKC')).toLowerCase();
  // A friend with this name and another key, or null.
  const sameName = (list, name, id) => { const k = nameKey(name); return (k && ((list && list.list) || []).find(c => c.id !== id && c.state === 'friend' && nameKey(c.name) === k)) || null; };

  // A friend added from a verified card (after the player compared codes): { list, contact, status: 'added' |
  // 'updated' | 'blocked' | 'conflict' | 'older' }. A different recovery key with a name already known is added as
  // a new contact marked keyChangedFrom (the screen says "Their key changed. Check their code with them.").
  function add(list, card, how, now) {
    let out = copyList(list);
    const old = find(out, card.id);
    if (old) {
      if (old.state === 'blocked') return { list: out, contact: old, status: 'blocked' };
      const r = applyCard(out, card, now);
      const c = find(r.list, card.id);
      if (c.state !== 'friend' && r.status !== 'conflict') c.state = 'friend';
      return { list: r.list, contact: c, status: r.status === 'older' ? 'updated' : r.status };
    }
    const key = nameKey(card.name), twin = key ? out.list.find(c => c.id !== card.id && nameKey(c.name) === key) : null;
    const c = { id: card.id, state: 'friend', how: String(how || 'link'), addedAt: now, seenAt: now, name: shownName(card.name), card, dl: card.dl, conflict: false };
    if (twin) c.keyChangedFrom = twin.id;
    out.list.push(c);
    return { list: out, contact: c, status: 'added' };
  }
  // A card from someone not a friend yet (a share file): kept as 'pending' for the Requests tab.
  function addPending(list, card, now) {
    const out = copyList(list);
    if (find(out, card.id)) return { list: out, status: 'known' };
    out.list.push({ id: card.id, state: 'pending', how: 'file', addedAt: now, seenAt: now, name: shownName(card.name), card, dl: card.dl, conflict: false });
    return { list: out, status: 'pending' };
  }
  function setState(list, id, state, extra) {
    const out = copyList(list), c = find(out, id);
    if (c && STATES.includes(state)) Object.assign(c, { state }, extra || {});
    return out;
  }
  const block = (list, id, now) => setState(list, id, 'blocked', { blockedAt: now });
  // A retirement notice (verified, for this id): the contact is retired; its keys are dropped by the caller.
  const retire = (list, id, now) => setState(list, id, 'retired', { retiredAt: now });
  function remove(list, id) { const out = copyList(list); out.list = out.list.filter(c => c.id !== id); return out; }
  // An old plan 50 file friend linked to a contact (the player confirmed).
  function link(list, id, friendFileId) { const out = copyList(list), c = find(out, id); if (c) c.linked = String(friendFileId); return out; }
  // The card to check a sender's envelopes with (friends and pending only; never blocked or retired), with any box
  // keys of the last 30 days.
  function cardOf(list, id) {
    const c = find(list, id);
    if (!c || (c.state !== 'friend' && c.state !== 'pending') || c.conflict) return null;
    return Object.assign({}, c.card, { dl: c.dl, oldBoxes: c.oldBoxes || [] });
  }
  // The note to show on a friend (72 hours), or null.
  function noteOf(contact, now) { return contact && contact.note && contact.note.until > now ? contact.note : null; }

  const api = { NOTE_MS, shownName, nameKey, sameName, empty, find, deviceListStep, applyDeviceList, applyCard, add, addPending, block, retire, remove, link, cardOf, noteOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonContacts = api;
})(typeof window !== 'undefined' ? window : globalThis);
