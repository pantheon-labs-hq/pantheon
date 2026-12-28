// Mitra: the player's own linked PCs tell each other who their friends are (2026-12-27). Linking copies the friends once
// (relay.js, piece 5); after that each PC kept its own list, so a friend removed or blocked on one went on reading what
// the other shared.
//
// What it does: a friend added, removed, blocked or unblocked on this PC goes to the player's other PCs, which do the
// same with their own lists, keys and kept files. What it sends: one sealed "pc.contact" for each change, from this
// identity to itself through the relay (who, which change, when, and for a new friend or a block their card); only a PC
// that holds the identity's mailbox key can open it, and only when more than one PC is linked. The relay sees that this
// player sent themselves mail.
// What it refuses: anything that did not come as this player's own mail through the relay (a share file cannot change
// the list), a card that does not check, and a change older than the last one known here for the same player. Muting,
// notes and the Sharing settings stay each PC's own.
'use strict';

const linkedPcs = { applying: new Set(), said: 0 };
const LINKED_KEPT = 500;
const linkedOthers = () => !!(social.vault && social.vault.dl && Array.isArray(social.vault.dl.devs) && social.vault.dl.devs.length > 1);
// Whether their changes can be made here now. While this PC's own friend list or card can't be read (social.js,
// social.unreadable) they wait in the store: making one would save a nearly empty list over the damaged one.
const linkedReads = () => linkedOthers() && !(social.unreadable && (social.unreadable.contacts || social.unreadable.me));
// When each player's place in the list last changed, here or on another PC: me.pcChanges { id: time }.
async function linkedMark(id, at) {
  const all = Object.entries(Object.assign({}, social.me.pcChanges, { [id]: at })).sort((a, b) => b[1] - a[1]).slice(0, LINKED_KEPT);
  social.me = Object.assign({}, social.me, { pcChanges: Object.fromEntries(all) });
  await socialSaveMe();
}
// Tells the other PCs of a change made here. Never throws: the change itself is done.
async function linkedTell(id, state, card) {
  if (linkedPcs.applying.has(id) || !linkedOthers()) return false;
  try {
    const at = Math.max(Date.now(), ((social.me.pcChanges || {})[id] || 0) + 1);
    await linkedMark(id, at);
    const data = Object.assign({ dev: social.vault.dev.pub, id, state, at }, card ? { card } : {});
    await socialPost('/api/social/out', [await requestsSeal('pc.contact', data, social.me.card, Date.now() + PantheonRequests.REQ_MS)]);
    requestsCheckSoon();
    return true;
  } catch (e) { return false; }
}
// Changes from this player's other PCs (social.js reads them from the store), oldest first. Returns how many were made.
async function linkedApply(changes) {
  let done = 0, added = false;
  for (const d of changes.slice().sort((a, b) => a.at - b.at)) {
    if (d.dev === social.vault.dev.pub || d.id === social.vault.dl.id || d.at > Date.now() + 10 * 60000) continue;
    if (!social.vault.dl.devs.some(x => x.k === d.dev) || d.at <= ((social.me.pcChanges || {})[d.id] || 0)) continue;
    const had = PantheonContacts.find(social.contacts, d.id);
    linkedPcs.applying.add(d.id);
    try {
      if (d.card) { const c = d.card.id === d.id ? await socialCheckCard(d.card) : { ok: false }; if (!c.ok) continue; }
      if (d.state === 'friend' && d.card) {
        if (had && had.state === 'blocked') await socialUnblock(d.id);
        await socialAddFriend(d.card, 'pc');
        await requestsSaveLists(PantheonRequests.dropOut(PantheonRequests.dropIn(requestsLists(), d.id), d.id));   // asked or answered on the other PC
        requestsShareSoon();
        added = true;
      } else if (d.state === 'gone' && had && had.state !== 'blocked') await socialRemoveFriend(d.id);
      else if (d.state === 'blocked' && (had || d.card)) {
        if (!had) { social.contacts = PantheonContacts.addPending(social.contacts, d.card, Date.now()).list; await socialSaveContacts(); }
        await socialBlock(d.id);
      } else if (d.state === 'open' && had && had.state === 'blocked') await socialUnblock(d.id);
      await linkedMark(d.id, d.at);
      done++;
    } catch (e) { /* the list stays as it was for this player */ } finally { linkedPcs.applying.delete(d.id); }
  }
  if (added) await socialReadStore();   // what a new friend has sent already
  return done;
}

// ---- every change made on this PC, from anywhere on the page (loaded after the files that wrap the same functions) ----
const linkedAddLocal = socialAddFriend, linkedRemoveLocal = socialRemoveFriend, linkedBlockLocal = socialBlock, linkedUnblockLocal = socialUnblock;
socialAddFriend = async function (card, how) {
  const r = await linkedAddLocal(card, how);
  if (r.status === 'added' || r.status === 'updated') await linkedTell(card.id, 'friend', card);
  return r;
};
socialRemoveFriend = async function (id) { const r = await linkedRemoveLocal(id); await linkedTell(id, 'gone'); return r; };
socialBlock = async function (id) {
  const c = PantheonContacts.find(social.contacts, id), r = await linkedBlockLocal(id);
  await linkedTell(id, 'blocked', c && c.card);
  return r;
};
socialUnblock = async function (id) { const r = await linkedUnblockLocal(id); await linkedTell(id, 'open'); return r; };
