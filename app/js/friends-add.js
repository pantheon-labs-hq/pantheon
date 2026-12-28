// Mitra's "Add a friend" box, the check window, the Requests tab and the friends list's marks (social step 1, no
// network). Asked by the owner on 2026-12-18: "Start step 1", with "Let's focus on only the aspects that apply to
// people who friend each other." A friend is added only after the player compares codes and presses Add; links that
// arrive by themselves (the opt-in link switch) open the same window. It sends nothing anywhere: links and pictures
// are read in the page (QR pictures with vendor/jsqr.js), share files are kept by this PC's helper.
'use strict';

const SOCIAL_FILE_MAX = 32 * 1024 * 1024;

// ---------- reading what the player gives ----------
async function socialAddFromText(text, status, how) {
  const r = socialReadCardText(text);
  if (!r.ok) { status.textContent = r.error; return; }
  await socialCheckWindow(r.card, how || 'link', status);
}
// A picture (a file, or pasted from the clipboard) read for a QR code.
async function socialAddFromPicture(blob, status) {
  status.textContent = '';
  if (!blob) return;
  if (blob.size > 20 * 1024 * 1024) { status.textContent = 'That picture is too large.'; return; }
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch (e) { status.textContent = 'That file is not a picture this browser can open.'; return; }
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, w, h);
  const found = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
  if (!found || !found.data) { status.textContent = 'No QR code found in that picture. Try a sharper screenshot, or ask for their link instead.'; return; }
  await socialAddFromText(found.data, status, 'qr');
}
async function socialPastePicture(status) {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(t => t.startsWith('image/'));
      if (type) { await socialAddFromPicture(await item.getType(type), status); return; }
      if (item.types.includes('text/plain')) { await socialAddFromText(await (await item.getType('text/plain')).text(), status, 'link'); return; }
    }
    status.textContent = 'There is no picture on the clipboard. Take a screenshot of their QR (Windows + Shift + S), then press this again.';
  } catch (e) { status.textContent = 'Could not read the clipboard: ' + socialErr(e); }
}
// Any file: a share file (.pantheon-share), a card (.pantheon-card) or an old account file (.pantheon-account).
async function socialOpenAnyFile(file, status) {
  status.textContent = '';
  if (!file) return;
  if (file.size > SOCIAL_FILE_MAX) { status.textContent = 'That file is too large to be a Pantheon file.'; return; }
  const text = await file.text();
  let o = null;
  try { o = JSON.parse(text); } catch (e) { }
  if (o && o.p === 'PNB1') {
    if (!social.vault) { status.textContent = 'Make your identity first (the You tab): a share file is checked against your friends\' keys.'; return; }
    try {
      const r = await socialImportBundle(text);
      if (!r.ok) { status.textContent = r.error; return; }
      const who = (PantheonContacts.shownName(r.card.name) || 'Someone') + ' (' + socialShortCode(r.code) + ')';
      status.textContent = r.status === 'blocked' ? 'This share file is from a key you blocked; it was left out.'
        : r.status === 'pending' ? 'A share file from ' + who + ', who is not your friend yet: see the Requests tab.'
          : r.status === 'conflict' ? 'A share file from ' + who + ', but two PCs claim this identity; nothing from it is read until that is settled.'
            : 'Read the share file from ' + who + ' (' + r.added + ' new pieces).';
      if (typeof socialReadStore === 'function') await socialReadStore();
      socialRedraw();
    } catch (e) { status.textContent = 'Could not read the share file: ' + socialErr(e); }
    return;
  }
  if (o && o.p === 'PNKC1') { await socialCheckWindow(o, 'file', status); return; }
  await friendsImport(file);
}

// ---------- the check window ----------
async function socialCheckWindow(card, how, status) {
  if (!social.vault) { status.textContent = 'Make your identity first (the You tab), then add your friend.'; return; }
  const c = await socialCheckCard(card);
  if (!c.ok) { status.textContent = c.error; return; }
  if (c.own) { status.textContent = 'That is your own friend link.'; return; }
  const w = socialWindow('Add a friend', socialRedraw);
  const known = c.contact && c.contact.state === 'friend';
  const old = c.keyChanged ? PantheonContacts.find(social.contacts, c.keyChanged) : null;
  const add = el('button', { class: 'btn btn-main', type: 'button' }, known ? 'Update their card' : 'Add as a friend');
  add.onclick = async () => {
    add.disabled = true;
    try {
      const r = await socialAddFriend(card, how);
      w.close();
      friendView.message = (card.name || 'Your friend') + (r.status === 'added' ? ' is your friend now.' : '\'s card is up to date.');
      socialRedraw();
    } catch (e) { w.status.textContent = socialErr(e); add.disabled = false; }
  };
  w.box.append(...[
    el('p', {}, 'Name, as they claim it: ', el('b', { class: 'no-names' }, PantheonContacts.shownName(card.name) || '(none given)')),
    el('p', { class: 'dim' }, 'Their friend code'),
    el('p', { class: 'social-code-big no-names' }, c.code),
    old ? el('p', { class: 'social-note' }, 'Their key changed: you have ' + (old.name || 'a friend') + ' with another code. If they lost their PC and their kit, this may be them; check the code with them.') : null,
    known ? el('p', { class: 'dim' }, 'This friend is already in your list; this updates their card.') : null,
    el('p', {}, el('b', {}, 'Ask them to read you their code. Does it match?'), ' If it does, this link really came from them, and no one changed it on the way.'),
    el('div', { class: 'row-actions' }, add, el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Cancel')),
    w.status].filter(Boolean));
}

// ---------- the Friends tab ----------
function socialAddBox() {
  const status = el('p', { class: 'share-status', role: 'status' });
  const link = el('input', { class: 'field social-link-field', type: 'text', placeholder: 'pantheon://friend/1/…', 'aria-label': 'A friend link', spellcheck: 'false', autocomplete: 'off' });
  const addLink = el('button', { class: 'btn btn-main', type: 'button', onclick: () => socialAddFromText(link.value, status, 'link') }, 'Add');
  link.addEventListener('keydown', e => { if (e.key === 'Enter') addLink.click(); });
  const pic = el('input', { type: 'file', class: 'field', accept: 'image/png,image/jpeg,image/webp,image/bmp,image/gif', 'aria-label': 'A QR picture' });
  pic.addEventListener('change', () => socialAddFromPicture(pic.files && pic.files[0], status));
  const file = el('input', { type: 'file', class: 'field', accept: '.pantheon-share,.pantheon-account,.pantheon-card,application/json', 'aria-label': 'A Pantheon file' });
  file.addEventListener('change', () => socialOpenAnyFile(file.files && file.files[0], status));
  const ready = social.state === 'ready' && social.supported;
  const why = social.state !== 'ready' ? 'Reading your identity\u2026' : !social.supported ? 'Adding friends by link or QR needs a newer Microsoft Edge WebView2; old files still open below.' : 'Make your identity on the You tab to add friends by link or QR picture.';
  return el('section', { class: 'card section' }, el('h2', {}, 'Add a friend'),
    ...(ready && social.vault ? [
      el('div', { class: 'row-actions' }, link, addLink),
      el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Or a QR picture:'), pic, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialPastePicture(status) }, 'Paste a picture'))]
      : [el('p', { class: 'dim' }, why)]),
    el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Or a file a friend sent (.pantheon-share, or an older .pantheon-account):'), file),
    status,
    el('p', { class: 'dim' }, 'Pantheon keeps a copy of what friends share here. Nothing is sent anywhere.'));
}

function socialMark(kind) {
  const m = { signed: ['social-mark-ok', 'signed'], file: ['social-mark-dim', 'unsigned file'], conflict: ['social-mark-bad', 'two PCs claim this identity'], restored: ['social-mark-dim', 'restored on a new PC'], added: ['social-mark-dim', 'added a PC'] }[kind];
  return el('span', { class: 'social-mark ' + m[0] }, m[1]);
}

function socialFriendRows() {
  const now = Date.now(), files = friendView.list || [], contacts = (social.contacts.list || []).filter(c => c.state === 'friend');
  const linked = new Set(contacts.map(c => c.linked).filter(Boolean));
  const rows = contacts.map(c => {
    const file = c.linked ? files.find(f => f.id === c.linked) : null, note = PantheonContacts.noteOf(c, now);
    return el('li', { class: 'friend-row' }, playerFace(c.id, c.name),
      file ? el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => friendsOpen(file.id) }, 'Open') : null,
      el('b', { class: 'no-names' }, c.name || 'A friend'), socialMark(c.conflict ? 'conflict' : 'signed'), note ? socialMark(note.kind) : null,
      c.muted ? el('span', { class: 'social-mark social-mark-dim' }, 'muted') : null,   // (step 2, piece 2) requests.js
      el('span', { class: 'dim no-names' }, el('span', { 'data-code-of': c.id }, '…'), file ? ' · shared ' + formatFriendDate(file.madeAt) : ' · nothing shared with you yet'),
      typeof requestsFriendExtras === 'function' ? requestsFriendExtras(c) : null,   // (step 2, piece 5) requests.js
      typeof requestsMuteButton === 'function' ? requestsMuteButton(c) : null,   // (step 2, piece 2) requests.js
      typeof reportButton === 'function' ? reportButton({ id: c.id, name: c.name, what: 'friend' }) : null,   // (2026-12-20) relay-account.js
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialRemoveFriendAsk(c) }, 'Remove'));
  });
  for (const f of files.filter(f => !linked.has(f.id))) {
    const same = contacts.find(c => !c.linked && c.name && f.name && c.name.toLowerCase() === f.name.toLowerCase());
    rows.push(el('li', { class: 'friend-row' },
      el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => friendsOpen(f.id) }, 'Open'),
      el('b', { class: 'no-names' }, f.name || 'A friend'), socialMark('file'),
      el('span', { class: 'dim no-names' }, 'shared ' + formatFriendDate(f.madeAt) + ' · ' + PantheonAccountShare.PICKS.filter(p => (f.picks || []).includes(p.id)).map(p => p.label).join(', ')),
      same ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => {
        if (!(await gameConfirm('Is this file from ' + (same.name || 'your friend') + ', the friend with the key? Linking puts it under their name.', 'LINK'))) return;
        await socialLinkFile(same.id, f.id); socialRedraw();
      } }, 'Link to ' + (same.name || 'friend') + '\'s key') : null,
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => friendsDelete(f) }, 'Delete')));
  }
  return rows;
}
// Fills the short codes in after the rows are drawn (hashing is async).
function socialFillCodes(root) {
  for (const span of root.querySelectorAll('[data-code-of]')) PantheonSocialCrypto.fingerprint(span.getAttribute('data-code-of')).then(fp => { span.textContent = socialShortCode(PantheonSocialCodes.friendCode(fp)); });
}

async function socialRemoveFriendAsk(c) {
  if (!(await gameConfirm('Remove ' + (c.name || 'this friend') + ' from your friends? What they shared with you is deleted too.', 'REMOVE'))) return;
  try { await socialRemoveFriend(c.id); } catch (e) { friendView.message = 'Could not remove: ' + socialErr(e); }
  socialRedraw();
}

// ---------- the Requests tab ----------
const socialPendingList = () => (social.contacts.list || []).filter(c => c.state === 'pending');
const socialBlockedList = () => (social.contacts.list || []).filter(c => c.state === 'blocked');
function socialRequestsTab() {
  const status = el('p', { class: 'share-status', role: 'status' }), pending = socialPendingList(), blocked = socialBlockedList();
  const act = (fn, done) => async () => { try { await fn(); friendView.message = done; } catch (e) { friendView.message = socialErr(e); } socialRedraw(); };
  const root = el('div', {},
    el('section', { class: 'section' }, el('h2', {}, 'Requests (' + pending.length + ')'),
      pending.length ? el('ul', { class: 'plain friends-list' }, ...pending.map(c => el('li', { class: 'friend-row' },
        el('b', { class: 'no-names' }, c.name || 'Someone'), el('span', { class: 'dim no-names' }, 'A share file from ', el('span', { 'data-code-of': c.id }, '…'), ', not a friend yet'),
        el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => socialCheckWindow(c.card, 'file', status) }, 'Add as a friend'),
        typeof socialOpenOnce === 'function' ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialOpenOnce(c, status) }, 'Open once without adding') : null,
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: act(() => socialIgnore(c.id), 'Ignored: the request and its file are gone.') }, 'Ignore'),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { if (await gameConfirm('Block this key? Files from it are left out from now on.', 'BLOCK')) await act(() => socialBlock(c.id), 'Blocked.')(); } }, 'Block this key'))))
        : el('p', { class: 'dim' }, 'No requests.'),
      status),
    blocked.length ? el('section', { class: 'section' }, el('h2', {}, 'Blocked (' + blocked.length + ')'),
      el('ul', { class: 'plain friends-list' }, ...blocked.map(c => el('li', { class: 'friend-row' },
        el('b', { class: 'no-names' }, c.name || 'Someone'), el('span', { class: 'dim no-names' }, el('span', { 'data-code-of': c.id }, '…'), ' · blocked ' + formatFriendDate(c.blockedAt)),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: act(() => socialUnblock(c.id), 'Unblocked.') }, 'Unblock'))))) : null);
  socialFillCodes(root);
  return root;
}
