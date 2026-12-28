// Mitra's "You" tab (social step 1, no network): the player's Pantheon identity, its recovery kit, their devices,
// and their friend code, link and QR picture. Asked by the owner on 2026-12-18: "Start step 1", with "A tick, no
// birthdate" (the 13+ tick) and onboarding centred on adding the first friend. The keys and the work on them are in
// social.js; this file only draws and asks. It sends nothing anywhere: files are saved where the player chooses, the
// clipboard is written only when the player presses Copy, and the QR picture is drawn here (vendor/qrcodegen.js).
'use strict';

// ---------- windows ----------
// A window in the share dialog's style: { dlg, box, status, close }.
// beforeClose (optional): asked when the player closes the window (Close, Esc, or a click outside it); the window
// stays open unless it answers true. close() itself always closes (a finished window).
function socialWindow(title, onClose, beforeClose) {
  const dlg = el('dialog', { class: 'share-dialog social-window', 'aria-label': title });
  const status = el('p', { class: 'share-status', role: 'status' });
  const close = () => { if (!dlg.isConnected) return; if (dlg.open) dlg.close(); dlg.remove(); if (onClose) onClose(); };
  let asking = false;
  const ask = async () => {
    if (!beforeClose) { close(); return; }
    if (asking) return;
    asking = true;
    try { if (await beforeClose()) close(); } finally { asking = false; }
  };
  const box = el('div', { class: 'share-box' }, el('div', { class: 'share-head' }, el('h2', {}, title), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: ask }, 'Close')));
  dlg.append(box);
  dlg.addEventListener('cancel', e => { e.preventDefault(); ask(); });
  if (beforeClose) dlg.addEventListener('mousedown', e => { if (e.target === dlg) ask(); });   // a click outside the window
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  return { dlg, box, status, close, ask };
}
// (0.1.89) Asks before a window is closed with something unfinished: true to close. "Keep going" is the default (it
// has the keyboard, and Esc or a click outside means it).
function socialAskClose(message) {
  return new Promise(resolve => {
    const dlg = el('dialog', { class: 'share-dialog social-window social-ask', 'aria-label': message });
    const done = v => { if (!dlg.isConnected) return; if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
    const keep = el('button', { class: 'btn btn-main', type: 'button', 'data-ask': 'keep', onclick: () => done(false) }, 'Keep going');
    const leave = el('button', { class: 'btn btn-secondary', type: 'button', 'data-ask': 'close', onclick: () => done(true) }, 'Close anyway');
    dlg.append(el('div', { class: 'share-box' }, el('p', {}, message), el('div', { class: 'row-actions' }, keep, leave)));
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) done(false); });
    document.body.append(dlg);
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    keep.focus();
  });
}
const SOCIAL_KIT_UNSAVED = 'Your recovery code isn\'t saved yet. If you close now, this code is lost and you\'ll get a new one next time. Close anyway?';
const SOCIAL_KIT_LEFT = 'A kit file from this try can\'t be opened without its code; delete it.';
const socialErr = e => String((e && e.message) || e);
const socialRedraw = () => { if (current === 'friends') show('friends'); };
async function socialCopy(text, status, what) {
  try { await navigator.clipboard.writeText(text); status.textContent = what + ' copied.'; } catch (e) { status.textContent = 'Could not copy: ' + socialErr(e); }
}
const socialFileName = ext => ((social.me.card || {}).name ? PantheonAccountShare.fileStem(social.me.card.name).replace(/-pantheon$/, '') : 'my-pantheon') + ext;

// ---------- the recovery kit window ----------
// recPkcs8: the recovery key from a kit just opened (after the first kit); none while the identity is pending.
// (0.1.89) Closed before Done (the owner lost a code that way, 2026-12-19): it asks first (SOCIAL_KIT_UNSAVED); closed
// anyway after the kit file was written, that file is noted (social.kitLeftOver, until Pantheon is restarted), since
// it cannot be opened without the code just thrown away; Mitra's card then says to delete it.
function socialKitWindow(recPkcs8) {
  const code = socialNewCode(), groups = code.text.split('-');
  let saved = false, savedAs = null, finished = false;
  const w = socialWindow('Save your recovery kit', socialRedraw, async () => {
    if (finished) return true;
    const yes = await socialAskClose(SOCIAL_KIT_UNSAVED);
    if (yes && saved) social.kitLeftOver = (social.kitLeftOver || []).concat([savedAs]);
    return yes;
  });
  const wrote = el('input', { type: 'checkbox' }), withFriends = el('input', { type: 'checkbox', checked: '' });
  const last = el('input', { class: 'field', type: 'text', maxlength: '6', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'The last group of your recovery code' });
  const done = el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Done');
  const saveBtn = el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Save the kit file');
  const ready = () => { saveBtn.disabled = !wrote.checked; done.disabled = !(saved && PantheonSocialCodes.canon(last.value) === groups[groups.length - 1]); };
  wrote.addEventListener('change', ready); last.addEventListener('input', ready);
  saveBtn.onclick = async () => {
    try {
      const text = await socialKitText(socialKitBody(recPkcs8, withFriends.checked), code);
      const how = await friendsSaveBlob(new Blob([text], { type: 'application/json' }), socialFileName('.pantheon-identity'), 'Pantheon recovery kit', 'application/json', '.pantheon-identity');
      if (how === 'cancelled') return;
      saved = true; savedAs = { name: socialFileName('.pantheon-identity'), how, at: Date.now() };
      w.status.textContent = how === 'downloaded' ? 'The kit is in your Downloads folder. Move it somewhere safe (a USB stick, a cloud folder of your own).' : 'The kit file is saved.';
      ready();
    } catch (e) { w.status.textContent = 'Could not save the kit: ' + socialErr(e); }
  };
  done.onclick = async () => { try { await socialKitDone(); finished = true; w.close(); } catch (e) { w.status.textContent = 'Could not finish: ' + socialErr(e); } };
  w.box.append(
    el('p', {}, 'Your recovery kit brings your identity back on a new PC, or after a reinstall. It is two things kept apart: the ', el('b', {}, 'kit file'), ' and this ', el('b', {}, 'code'), '. Neither works alone.'),
    el('h3', {}, '1. Write down your recovery code'),
    el('p', { class: 'social-code-big', 'aria-label': 'Your recovery code' }, ...groups.map(g => el('span', {}, g))),
    el('p', { class: 'dim' }, 'Pantheon shows it once and never keeps it. Write it on paper, or in a password manager. Not in the same place as the kit file.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialCopy(code.text, w.status, 'The code') }, 'Copy'),
      el('label', { class: 'share-pick' }, wrote, el('span', {}, 'I wrote it down'))),
    el('h3', {}, '2. Save the kit file'),
    el('label', { class: 'share-pick' }, withFriends, el('span', {}, el('b', {}, 'Include my friends list'), el('span', { class: 'dim' }, 'So a restore brings your friends back too.'))),
    el('div', { class: 'row-actions' }, saveBtn),
    el('h3', {}, '3. Check it'),
    el('label', { class: 'share-name' }, el('span', {}, 'Type the last group of your code'), last),
    el('div', { class: 'row-actions' }, done),
    w.status);
}

// Asks for a kit file and its code, then calls onOpened(opened, window). Used by check, restore, another kit and
// removing a device.
function socialAskKit(title, intro, buttonText, onOpened) {
  const w = socialWindow(title, socialRedraw);
  const file = el('input', { type: 'file', class: 'field', accept: '.pantheon-identity,application/json', 'aria-label': 'Your recovery kit file' });
  const code = el('input', { class: 'field', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', 'aria-label': 'Your recovery code' });
  const go = el('button', { class: 'btn btn-main', type: 'button' }, buttonText);
  const area = el('div', { class: 'social-after' });
  go.onclick = async () => {
    w.status.textContent = '';
    const f = file.files && file.files[0];
    if (!f) { w.status.textContent = 'Pick your kit file first.'; return; }
    if (f.size > 4 * 1024 * 1024) { w.status.textContent = 'That file is too large to be a recovery kit.'; return; }
    go.disabled = true;
    try {
      const opened = await socialOpenKit(await f.text(), code.value);
      if (!opened.ok) { w.status.textContent = opened.error; return; }
      await onOpened(opened, w, area);
    } catch (e) { w.status.textContent = socialErr(e); } finally { go.disabled = false; }
  };
  w.box.append(el('p', {}, intro), el('label', { class: 'share-name' }, el('span', {}, 'Kit file (.pantheon-identity)'), file),
    el('label', { class: 'share-name' }, el('span', {}, 'Recovery code (dashes and capitals do not matter)'), code), el('div', { class: 'row-actions' }, go), w.status, area);
  return w;
}

function socialCheckKitWindow() {
  socialAskKit('Check my kit', 'Pick your kit file and type its code. Pantheon opens it, checks it is yours, and forgets it again.', 'Check', async (opened, w) => {
    const r = await socialCheckKit(opened);
    w.status.textContent = r.ok ? 'Your kit works and is yours. The next check-up is in 90 days.' : r.error;
  });
}

function socialAnotherKitWindow() {
  if (socialPending()) { socialKitWindow(null); return; }
  socialAskKit('Save another recovery kit', 'The recovery key is only in your kits, not on this PC. Open one of your kits; Pantheon then makes a new code and a new kit file. Your old kit keeps working.', 'Open', async (opened, w) => {
    if (opened.body.idPub !== social.vault.dl.id) { w.status.textContent = 'That kit is for another identity.'; return; }
    w.close();
    socialKitWindow(opened.body.rec);
  });
}

function socialRestoreWindow() {
  const replacing = !!social.vault;
  socialAskKit('Restore from a kit', 'Pick your kit file and type its code. This PC gets new keys of its own; your friend code stays the same, and your friends\' Pantheons take the change in by themselves.'
    + (replacing ? ' The identity on this PC now is replaced.' : ''), 'Open', async (opened, w, area) => {
    const label = el('input', { class: 'field', type: 'text', maxlength: '40', value: 'This PC', 'aria-label': 'A name for this PC' });
    const keeps = opened.body.dl.devs.map(d => ({ d, box: el('input', { type: 'checkbox' }) }));
    const tick = el('input', Object.assign({ type: 'checkbox' }, socialTicked18() ? { checked: '' } : {}));
    const go = el('button', { class: 'btn btn-main', type: 'button' }, 'Restore');
    go.onclick = async () => {
      if (!tick.checked) { w.status.textContent = 'Tick "I am 18 or older" first.'; return; }
      if (replacing && social.vault.dl.id !== opened.body.idPub && !(await gameConfirm('This PC has another identity (' + social.code + '). Restoring replaces it. Go on?', 'REPLACE'))) return;
      go.disabled = true;
      try {
        if (!socialTicked18()) await socialSetTick18(true);
        await socialRestore(opened, { label: label.value, keep: keeps.filter(x => x.box.checked).map(x => x.d.k) });
        w.close();
        friendView.message = 'Your identity is back on this PC. For 72 hours, removing a device and retiring the identity wait (in case this was not you).';
        socialRedraw();
      } catch (e) { w.status.textContent = 'Could not restore: ' + socialErr(e); go.disabled = false; }
    };
    w.status.textContent = 'The kit opens. It is for ' + PantheonSocialCodes.friendCode(await PantheonSocialCrypto.fingerprint(opened.body.idPub)) + (opened.body.name ? ' (' + opened.body.name + ')' : '') + '.';
    area.replaceChildren(...[
      el('label', { class: 'share-name' }, el('span', {}, 'A name for this PC'), label),
      keeps.length ? el('p', { class: 'dim' }, 'Your other devices are taken off unless you tick them. Keep only a PC you still have and trust:') : null,
      ...keeps.map(x => el('label', { class: 'share-pick' }, x.box, el('span', {}, el('b', { class: 'no-names' }, x.d.label), el('span', { class: 'dim' }, 'since ' + formatFriendDate(x.d.since))))),
      el('label', { class: 'share-pick' }, tick, el('span', {}, 'I am 18 or older')),
      el('div', { class: 'row-actions' }, go)].filter(Boolean));
  });
}

function socialRemoveDeviceWindow(d) {
  socialAskKit('Remove ' + d.label, 'Removing a device needs your recovery key, which is only in your kit. Your friends\' Pantheons stop trusting that device when they next hear from you.', 'Remove', async (opened, w) => {
    await socialRemoveDevice(d.k, opened);
    w.close();
  });
}

// ---------- the QR picture ----------
// Draws text as a QR code on a canvas (4 modules of margin, dark on white so every phone and screenshot reads it).
function socialDrawQr(canvas, text, px) {
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.LOW), border = 4, n = qr.size + border * 2;
  const scale = Math.max(2, Math.floor((px || 480) / n));
  canvas.width = canvas.height = n * scale;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000000';
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.getModule(x, y)) g.fillRect((x + border) * scale, (y + border) * scale, scale, scale);
  return qr.size;
}
function socialQrWindow() {
  const w = socialWindow('My friend QR');
  const canvas = el('canvas', { class: 'social-qr', role: 'img', 'aria-label': 'Your friend link as a QR picture' });
  try { socialDrawQr(canvas, socialLink(), 560); } catch (e) { w.status.textContent = 'Could not draw the picture: ' + socialErr(e); }
  const blob = () => new Promise(res => canvas.toBlob(res, 'image/png'));
  w.box.append(el('p', {}, 'A friend opens this picture in their Pantheon (Friends, Add a friend) to add you. It holds your friend link: your code, your name and your public keys. Nothing secret.'),
    canvas, el('p', { class: 'social-code-mid no-names' }, social.code),
    el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-main', type: 'button', onclick: async () => { const h = await friendsSaveBlob(await blob(), socialFileName('-friend-qr.png'), 'Picture', 'image/png', '.png'); if (h !== 'cancelled') w.status.textContent = h === 'downloaded' ? 'Saved in your Downloads folder.' : 'Saved.'; } }, 'Save picture'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await blob() })]); w.status.textContent = 'Picture copied.'; } catch (e) { w.status.textContent = 'Could not copy: ' + socialErr(e); } } }, 'Copy picture')),
    w.status);
}

// ---------- the tab ----------
function socialYouTab() {
  if (social.state === 'unread') { socialLoad(); return el('p', { class: 'dim', role: 'status' }, 'Reading your identity…'); }
  if (social.state === 'loading') return el('p', { class: 'dim', role: 'status' }, 'Reading your identity…');
  if (social.state === 'error') return [plainStatus(social.message), el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => socialLoad(true) }, 'Try again'))];
  if (!social.supported) return el('section', { class: 'card section' }, el('h2', {}, 'Your Pantheon identity'),
    el('p', {}, 'Update Microsoft Edge WebView2 to use friends\' keys. This browser cannot make the keys Pantheon needs.'),
    el('p', { class: 'dim' }, 'You can still open friends\' files and share yours the old way.'));
  if (social.vault && !socialTicked18()) return socialYouAge();
  return social.vault ? socialYouMade() : socialYouNone();
}

// An identity made when the age was 13: the friends features wait here until the player ticks 18, or has the relay delete
// what it holds. Friends and files on this PC stay as they are either way.
function socialYouAge() {
  const tick = el('input', { type: 'checkbox' }), go = el('button', { class: 'btn btn-main', type: 'button', disabled: '' }, 'Go on');
  const status = el('p', { class: 'share-status', role: 'status' });
  tick.addEventListener('change', () => { go.disabled = !tick.checked; });
  go.onclick = async () => { go.disabled = true; try { await socialSetTick18(true); relaySchedule(); socialRedraw(); } catch (e) { status.textContent = socialErr(e); go.disabled = false; } };
  const was = !!(social.me.relay && social.me.relay.on);
  return el('section', { class: 'card section', 'data-card': 'age' }, el('h2', {}, 'Friends features are now for players 18 or older'),
    el('p', {}, 'Before, the age was 13. Until you confirm yours, Pantheon sends your friends nothing and gets nothing from them. Your identity, friends and files stay on this PC.'),
    el('label', { class: 'share-pick' }, tick, el('span', {}, el('b', {}, 'I am 18 or older'), el('span', { class: 'dim' }, 'No birthdate is asked; the tick is kept on this PC only.'))),
    el('div', { class: 'row-actions' }, go), status,
    was ? el('p', { class: 'dim' }, 'Younger than that? Then please have the relay delete what it holds about you:') : null,
    was && typeof relayForgetRow === 'function' ? relayForgetRow() : null);
}

function socialYouNone() {
  const tick = el('input', Object.assign({ type: 'checkbox' }, socialTicked18() ? { checked: '' } : {}));
  const make = el('button', Object.assign({ class: 'btn btn-main', type: 'button' }, socialTicked18() ? {} : { disabled: '' }), 'Make my identity');
  const status = el('p', { class: 'share-status', role: 'status' });
  tick.addEventListener('change', async () => { make.disabled = !tick.checked; try { await socialSetTick18(tick.checked); } catch (e) { status.textContent = socialErr(e); } });
  make.onclick = async () => {
    make.disabled = true;
    try {
      if (shareState.name === null) shareState.name = await shareDefaultName();
      await socialMakeIdentity(shareState.name || '');
      socialRedraw();
      socialKitWindow(null);
    } catch (e) { status.textContent = 'Could not make it: ' + socialErr(e); make.disabled = false; }
  };
  return el('section', { class: 'card section' }, el('h2', {}, 'Your Pantheon identity'),
    el('p', {}, 'Your Pantheon identity lets friends know a file or message really came from you. It is made on this PC and never sent anywhere.'),
    el('label', { class: 'share-pick' }, tick, el('span', {}, el('b', {}, 'I am 18 or older'), el('span', { class: 'dim' }, 'No birthdate is asked; the tick is kept on this PC only.'))),
    el('div', { class: 'row-actions' }, make, el('button', { class: 'btn btn-secondary', type: 'button', onclick: socialRestoreWindow }, 'Restore from a kit'),
      ...(typeof relayPairNewWindow === 'function' ? [el('button', { class: 'btn btn-secondary', type: 'button', onclick: relayPairNewWindow }, 'Link to my other PC')] : [])),   // (social step 2, piece 5) relay.js
    status,
    el('p', { class: 'dim' }, 'You can still open friends\' files without one.'));
}

// The red card while no kit is saved, with a word on a kit file left from a try closed before Done (0.1.89).
function socialNoBackupCard() {
  return el('section', { class: 'card section social-alert', 'data-card': 'no-backup' },
    el('h2', {}, el('span', { class: 'social-mark social-mark-bad' }, 'No backup'), ' Save your recovery kit'),
    el('p', {}, 'Until you save a kit, anyone who can use this PC as you could take your identity, and losing this PC loses it.'),
    socialKitLeftOverNote(),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => socialKitWindow(null) }, 'Save my recovery kit')));
}
// Kit files written by tries closed before Done: they cannot be opened (their code is gone), so they should go.
function socialKitLeftOverNote() {
  const left = (social.kitLeftOver || []).filter(Boolean);
  if (!left.length) return null;
  const names = [...new Set(left.map(k => k.name))].join(', ');
  const where = left.some(k => k.how === 'downloaded') ? ' It is in your Downloads folder' : ' It is where you saved it';
  return el('p', { class: 'social-note', 'data-note': 'kit-left' }, SOCIAL_KIT_LEFT, el('span', { class: 'dim' }, where + (names ? ' (' + names + ').' : '.')));
}

function socialYouMade() {
  const now = Date.now(), v = social.vault, card = social.me.card || {}, status = el('p', { class: 'share-status', role: 'status' });
  const friends = (social.contacts.list || []).filter(c => c.state === 'friend').length;
  const parts = [];
  if (socialPending()) parts.push(socialNoBackupCard());
  if (socialCooling(now)) parts.push(el('p', { class: 'social-note' }, 'Restored on ' + formatFriendDate(v.restoredAt) + '. Removing a device and retiring this identity wait until ' + new Date(socialCoolEnds()).toLocaleString(PantheonFormat.locale()) + '.'));
  if (socialCheckDue(now)) parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Do you still have your recovery kit?'),
    el('p', { class: 'dim' }, 'Every 90 days Pantheon asks you to open your kit once, so you find out now, not on the day you need it.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: socialCheckKitWindow }, 'Check my kit'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { await socialRemindLater(); socialRedraw(); } }, 'Remind me later'))));

  const codeBox = el('div', { class: 'social-code-card' },
    el('p', { class: 'dim' }, 'Your friend code'),
    el('p', { class: 'social-code-mid no-names' }, social.code),
    el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialCopy(social.code, status, 'Your friend code') }, 'Copy'),
      el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => socialCopy(socialLink(), status, 'Your friend link') }, 'Copy my friend link'),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: socialQrWindow }, 'Show my QR')));
  if (!friends) parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Add your first friend'),
    el('p', {}, 'Send a friend your link (paste it in Discord, a message, anywhere) or your QR picture. When they add you, ask them to read you your code: if it matches, it is really you.'),
    codeBox, status));
  else parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Your code'), codeBox, status));

  const name = el('input', { class: 'field', type: 'text', maxlength: '40', value: card.name || '', 'aria-label': 'Your in-game name', placeholder: 'Your in-game name' });
  name.addEventListener('change', async () => { try { shareState.name = PantheonAccountShare.cleanName(name.value); await socialSetName(name.value); status.textContent = 'Your name is changed; friends see it the next time you share.'; } catch (e) { status.textContent = socialErr(e); } });
  // (2026-12-25, faces.js) My profile picture beside my name: the glyph chosen in Warframe.
  const glyph = faceMine(), seen = PantheonProfile.known(glyph, gameScreenRow(glyph));
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Your name and picture'),
    el('div', { class: 'face-line' }, playerFace(v.dl.id, card.name, { size: 'l' }),
      el('p', { class: 'dim' }, (seen ? 'Your picture is the glyph you have chosen in Warframe. Changed it there? It changes here when Pantheon next reads your account.'
        : glyph ? 'Your game data does not list your Warframe glyph yet, so your first letter shows: update the game data in M\u00edmir.'
          : 'Your picture is the glyph you have chosen in Warframe. Pantheon has not read one yet, so your first letter shows.') + ' Who sees it: "Profile picture" on the Sharing tab.')),
    el('label', { class: 'share-name' }, el('span', {}, 'In-game name'), name),
    el('p', { class: 'dim' }, 'Friends see the name you claim; what makes you you is your code, not the name.')));

  const kitWhen = social.me.kitAt ? 'Kit saved on ' + formatFriendDate(social.me.kitAt) + (social.me.kitCheckedAt ? ', last checked ' + formatFriendDate(social.me.kitCheckedAt) : '') + '.' : 'No kit saved yet.';
  parts.push(socialLinkSection());
  if (typeof relayYouSection === 'function') parts.push(relayYouSection());   // (social step 2) relay.js
  if (typeof postsBrowserSection === 'function') parts.push(postsBrowserSection());   // (2026-12-27) posts-browser.js
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Recovery kit'), el('p', { class: 'dim' }, kitWhen), socialPending() ? null : socialKitLeftOverNote(),
    el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: socialAnotherKitWindow }, socialPending() ? 'Save my recovery kit' : 'Save another recovery kit'),
      socialPending() ? null : el('button', { class: 'btn btn-secondary', type: 'button', onclick: socialCheckKitWindow }, 'Check my kit'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: socialRestoreWindow }, 'Restore from a kit'))));

  const cooling = socialCooling(now);
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Your devices'),
    el('ul', { class: 'plain friends-list' }, ...v.dl.devs.map(d => el('li', { class: 'friend-row' },
      el('b', { class: 'no-names' }, d.label), el('span', { class: 'dim' }, 'since ' + formatFriendDate(d.since) + (d.k === v.dev.pub ? ' · This PC' : '')),
      d.k === v.dev.pub ? null : el('button', Object.assign({ class: 'btn btn-secondary btn-small', type: 'button', onclick: () => socialRemoveDeviceWindow(d) }, cooling || socialPending() ? { disabled: '' } : {}), 'Remove')))),
    el('p', { class: 'dim' }, 'A second PC: restore your kit on it and tick this PC to keep it. Linking a PC by QR comes later.')));

  const full = el('code', { class: 'social-full no-names' });
  PantheonSocialCrypto.fingerprint(v.dl.id).then(fp => { full.textContent = PantheonSocialCodes.fullCheck(fp); });
  parts.push(el('details', { class: 'card section' }, el('summary', {}, 'Advanced'),
    el('p', { class: 'dim' }, 'The full check of your identity (for a friend who wants to compare more than the code):'), full,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => {
      if (!(await gameConfirm('Make a new box key? Friends get it with your next share; messages sealed to the old key still open for 30 days.', 'CHANGE'))) return;
      try { await socialNewBoxKey(); status.textContent = 'New box key made.'; socialRedraw(); } catch (e) { status.textContent = socialErr(e); }
    } }, 'Change my box key'))));

  parts.push(el('p', { class: 'dim' }, 'What this protects: your keys are locked to your Windows account. Anyone who can sign in as you on this PC can use them. Your recovery kit can take them back.'));
  return parts;
}

// The opt-in link switch (decided 2026-12-18: "Step 1, opt-in switch").
function socialLinkSection() {
  const box = el('input', { type: 'checkbox', disabled: '' }), note = el('p', { class: 'dim', role: 'status' }, 'Reading\u2026');
  const said = r => { box.checked = !!r.on; box.disabled = false; note.textContent = r.on ? (r.ours ? 'On: pantheon:// friend links you click in Discord, a browser or a message open here.' : 'On, but for a Pantheon in another folder: turn it off and on again.') : 'Off: paste friend links into Mitra\'s Add a friend box instead.'; };
  api('/api/social/linkswitch').then(said).catch(e => { note.textContent = socialErr(e); });
  box.addEventListener('change', async () => { box.disabled = true; try { said(await socialSetLinkSwitch(box.checked)); } catch (e) { note.textContent = 'Could not change it: ' + socialErr(e); box.disabled = false; } });
  return el('section', { class: 'card section' }, el('h2', {}, 'Friend links'),
    el('label', { class: 'share-pick' }, box, el('span', {}, el('b', {}, 'Open friend links in Pantheon'),
      el('span', { class: 'dim' }, 'Windows opens pantheon:// links with Pantheon, for your Windows user only. This is the one thing Pantheon writes outside its own folders; turning it off removes it. Pantheon still asks before adding anyone.'))),
    note);
}
