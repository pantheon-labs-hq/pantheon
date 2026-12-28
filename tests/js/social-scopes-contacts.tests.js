// Tests for who reads what (app/js/engine/social-scopes.js) and the friend list's rules (social-contacts.js), social
// step 1: audiences, rotation only when someone loses access, 90-day keys; pinning, device lists applied, older ones
// ignored, same-seq conflicts, retire and block. Made-up ids and names; cards here are not signed (these modules
// take cards already checked by social-crypto.js).
'use strict';

(function (T) {
  const S = window.PantheonScopes, P = window.PantheonContacts;
  const NOW = 1766000000000;
  const dl = (id, seq, devs, sig) => ({ p: 'PNDL1', id, seq, made: NOW, devs: devs.map(k => ({ k, label: 'PC', since: NOW })), sig: sig || 'sig' + seq + devs.join('') });
  const card = (id, name, seq, dev, list, box) => ({ p: 'PNKC1', id, dl: list, dev, box: box || 'box-' + id, boxSince: NOW, seq, name, routes: [], made: NOW, sig: 's' });
  const friends = ids => ({ v: 1, list: ids.map(id => ({ id, state: 'friend' })) });

  T('social scopes: plan 50\'s picks and stats are the scopes, with the first ticks as defaults; no public audience', () => {
    const l = S.labels(), c = S.clean({});
    return l.length === 18 && c.scopes['profile'].audience === 'all' && c.scopes['posts'].audience === 'nobody' && c.scopes['squads'].audience === 'nobody' && c.scopes['goals'].audience === 'nobody' && c.scopes['wishlist'].audience === 'nobody' && c.scopes['tradeables'].audience === 'nobody' && l[11].label === 'profile' && l[11].live === true && l.slice(12).every(x => x.help === true) && c.scopes['presence'].audience === 'nobody' && l[10].live === true && c.scopes['relics'].audience === 'nobody' && l[12].help === true && c.scopes['acct.pictures'].audience === 'nobody' && c.scopes['acct.arsenal'].audience === 'all' && c.scopes['acct.credits'].audience === 'nobody' && c.scopes['acct.looks'].audience === 'nobody' && c.scopes['acct.stats'].audience === 'all'
      && S.clean({ scopes: { 'acct.mods': { audience: 'public' } } }).scopes['acct.mods'].audience === 'all' && !S.AUDIENCES.includes('public') && S.isLabel('acct.quests') && !S.isLabel('nothing');
  });

  T('social scopes: readers are friends only: all, chosen, or nobody; blocked and pending contacts never read', () => {
    const contacts = { v: 1, list: [{ id: 'a', state: 'friend' }, { id: 'b', state: 'friend' }, { id: 'c', state: 'blocked' }, { id: 'd', state: 'pending' }] };
    const st = { scopes: { 'acct.mods': { audience: 'chosen', chosen: ['b', 'c', 'zz'] }, 'acct.quests': { audience: 'nobody' } } };
    return S.readersOf(st, contacts, 'acct.arsenal').join() === 'a,b' && S.readersOf(st, contacts, 'acct.mods').join() === 'b' && S.readersOf(st, contacts, 'acct.quests').length === 0;
  });

  T('social scopes: a new friend under "All friends" just gets the key; taking one off rotates that scope only, with the key for everyone who stays', () => {
    const st = {}, given = { 'acct.arsenal': ['a'], 'acct.mods': ['a', 'b'], 'acct.quests': ['a', 'b'], 'acct.standing': ['a', 'b'], 'acct.stats': ['a', 'b'], profile: ['a', 'b'] };
    const ch = S.changes(st, friends(['a', 'b']), given), ars = ch.find(c => c.label === 'acct.arsenal');
    const st2 = { scopes: { 'acct.mods': { audience: 'chosen', chosen: ['a'] } } };
    const ch2 = S.changes(st2, friends(['a', 'b']), Object.assign({}, given, { 'acct.arsenal': ['a', 'b'] })), mods = ch2.find(c => c.label === 'acct.mods');
    return ch.length === 1 && !ars.rotate && ars.add.join() === 'b' && ch2.length === 1 && mods.rotate && mods.drop.join() === 'b' && mods.add.join() === 'a';
  });

  T('social scopes: a key is due for a change after 90 days', () => S.dueForRotation({ made: NOW }, NOW + S.ROTATE_MS) && !S.dueForRotation({ made: NOW }, NOW + S.ROTATE_MS - 1) && !S.dueForRotation(null, NOW));

  T('social contacts: adding pins the recovery key; the same name with another key is a new contact marked "key changed"', () => {
    const l1 = dl('K', 1, ['d1']), r = P.add(P.empty(), card('K', 'Kai#123', 1, 'd1', l1), 'link', NOW);
    const r2 = P.add(r.list, card('X', 'kai#123', 1, 'x1', dl('X', 1, ['x1'])), 'link', NOW);
    return r.status === 'added' && r2.status === 'added' && r2.list.list.length === 2 && r2.contact.keyChangedFrom === 'K' && P.find(r2.list, 'K').card.dev === 'd1';
  });

  T('social contacts: a higher card is applied, a lower or equal one is ignored, and a box key change keeps the old box for 30 days', () => {
    const l1 = dl('K', 1, ['d1']);
    let list = P.add(P.empty(), card('K', 'Kai#123', 2, 'd1', l1), 'link', NOW).list;
    const older = P.applyCard(list, card('K', 'Kai#OLD', 1, 'd1', l1), NOW);
    const newer = P.applyCard(list, card('K', 'Kai#123', 3, 'd1', l1, 'box2'), NOW + 5);
    list = newer.list;
    return older.status === 'older' && P.find(older.list, 'K').name === 'Kai#123' && newer.status === 'updated' && P.cardOf(list, 'K').box === 'box2'
      && P.cardOf(list, 'K').oldBoxes[0].pub === 'box-K' && P.cardOf(list, 'K').oldBoxes[0].until === NOW + 5;
  });

  T('social contacts: a restore (a higher device list without the old device) is applied with a 72-hour note; the old device\'s cards are no longer taken', () => {
    let list = P.add(P.empty(), card('K', 'Kai#123', 1, 'd1', dl('K', 1, ['d1'])), 'link', NOW).list;
    const r = P.applyCard(list, card('K', 'Kai#123', 2, 'd2', dl('K', 2, ['d2'])), NOW + 10);
    list = r.list;
    const c = P.find(list, 'K'), stale = P.applyCard(list, card('K', 'Kai#123', 9, 'd1', dl('K', 1, ['d1'])), NOW + 20);
    return r.status === 'updated' && c.note.kind === 'restored' && P.noteOf(c, NOW + 10 + P.NOTE_MS - 1) && !P.noteOf(c, NOW + 10 + P.NOTE_MS + 1) && stale.status === 'conflict' && P.cardOf(stale.list, 'K').dev === 'd2';
  });

  T('social contacts: two different device lists with the same seq are a conflict: no card is read from the friend until a higher seq', () => {
    let list = P.add(P.empty(), card('K', 'Kai#123', 1, 'd1', dl('K', 1, ['d1'])), 'link', NOW).list;
    list = P.applyCard(list, card('K', 'Kai#123', 2, 'd2', dl('K', 2, ['d2'], 'owner')), NOW).list;
    const thief = P.applyCard(list, card('K', 'Kai#123', 3, 'd3', dl('K', 2, ['d3'], 'thief')), NOW);
    const settled = P.applyCard(thief.list, card('K', 'Kai#123', 4, 'd4', dl('K', 3, ['d4'])), NOW);
    return thief.status === 'conflict' && P.find(thief.list, 'K').conflict && P.cardOf(thief.list, 'K') === null && settled.status === 'updated' && !P.find(settled.list, 'K').conflict;
  });

  T('social contacts: block, retire, remove and link; blocked and retired contacts give no card; a pending one does', () => {
    let list = P.add(P.empty(), card('K', 'Kai#123', 1, 'd1', dl('K', 1, ['d1'])), 'qr', NOW).list;
    list = P.addPending(list, card('A', 'Ana#456', 1, 'a1', dl('A', 1, ['a1'])), NOW).list;
    const blocked = P.block(list, 'K', NOW), retired = P.retire(list, 'K', NOW), removed = P.remove(list, 'K'), linked = P.link(list, 'K', 'file-7');
    return P.cardOf(blocked, 'K') === null && P.add(blocked, card('K', 'Kai#123', 2, 'd1', dl('K', 1, ['d1'])), 'link', NOW).status === 'blocked' && P.cardOf(retired, 'K') === null
      && P.find(removed, 'K') === null && P.find(linked, 'K').linked === 'file-7' && P.cardOf(list, 'A').dev === 'a1' && P.find(list, 'A').state === 'pending'
      && P.add(list, card('A', 'Ana#456', 1, 'a1', dl('A', 1, ['a1'])), 'file', NOW).contact.state === 'friend';
  });

  T('social contacts: a restore from an old kit, and a second one later, are taken by a friend who saw newer lists and cards', async () => {
    const S = window.PantheonSocialCrypto, C = window.PantheonSocialCodes;
    const made = await S.makeIdentity({ name: 'Kai#123', now: NOW, label: 'Desk' }), body = S.kitBody(made.vault, 'Kai#123', { list: [] });
    const dl = await S.signDeviceList({ id: made.card.id, seq: 5, made: NOW, devs: made.vault.dl.devs }, C.fromB64u(body.rec));
    const card = await S.signCard(Object.assign({}, made.card, { dl, seq: 9 }), C.fromB64u(made.vault.dev.pkcs8));
    let list = P.add(P.empty(), card, 'link', NOW).list;
    const first = await S.restore(body, { now: NOW + 60000 }), a = P.applyCard(list, first.card, NOW + 60000);
    const second = await S.restore(body, { now: NOW + 86400000 }), b = P.applyCard(a.list, second.card, NOW + 86400000);
    return (a.status === 'updated' && b.status === 'updated' && P.cardOf(b.list, made.card.id).box === second.card.box) || a.status + ' ' + b.status;
  });

  T('social contacts: a name is kept without characters that cannot be seen or that turn the reading direction; two names that look the same count as the same', () => {
    let list = P.add(P.empty(), card('A', 'Ana\u200b#1\u202e23', 1, 'a1', dl('A', 1, ['a1'])), 'link', NOW).list;
    const other = P.add(list, card('B', 'ana#\u2060123\u3164', 1, 'b1', dl('B', 1, ['b1'])), 'link', NOW);
    const third = P.add(list, card('C', 'Bea#7', 1, 'c1', dl('C', 1, ['c1'])), 'link', NOW);
    return P.find(list, 'A').name === 'Ana#123' && other.contact.keyChangedFrom === 'A' && !third.contact.keyChangedFrom && P.sameName(list, 'ANA#123\ufeff', 'B').id === 'A'
      && P.sameName(list, 'ANA#123', 'A') === null && P.sameName(list, '\u200b', 'B') === null && P.shownName('Zo\u00eb  K') === 'Zo\u00eb K';
  });
})(window.PantheonTest);
