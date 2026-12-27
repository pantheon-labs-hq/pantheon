// Mitra's "Sharing" tab and a friend's "Sharing with them" tab (social step 1, no network): who reads each part of
// your account, and share files. Asked by the owner on 2026-12-18: "Start step 1", with "Let's focus on only the
// aspects that apply to people who friend each other" (so: nobody, chosen friends or all friends; no public audience).
// A share file is saved where the player chooses and sent by them; Pantheon sends nothing itself. Parts are sealed to
// the friends who read them (social.js, socialMakeBundle); "anyone with the file" is signed, not sealed; the old format
// is plan 50's file as before.
'use strict';

const sharingState = { who: 'all', some: new Set(), picks: null };
const SOCIAL_AUDIENCE_WORDS = { nobody: 'Nobody', chosen: 'Chosen friends', all: 'All friends' };

function socialSharingTab() {
  if (social.state !== 'ready') { if (social.state === 'unread') socialLoad(); return el('p', { class: 'dim', role: 'status' }, 'Reading your identity…'); }
  if (!social.supported || !social.vault) return el('section', { class: 'card section' }, el('h2', {}, 'Sharing'),
    el('p', {}, social.supported ? 'Make your identity on the You tab first: share files are sealed to your friends\' keys and signed with yours.' : 'Sharing by key needs a newer Microsoft Edge WebView2.'),
    el('p', { class: 'dim' }, 'You can still share the old way: Muninn, "Share my account".'));
  const s = socialSharing(), friends = socialFriends(), status = el('p', { class: 'share-status', role: 'status' });
  const rows = PantheonScopes.labels().map(l => {
    const sc = s.scopes[l.label], name = 'aud-' + l.label;
    const radios = PantheonScopes.AUDIENCES.map(a => {
      const r = el('input', Object.assign({ type: 'radio', name, value: a, 'aria-label': l.name + ': ' + SOCIAL_AUDIENCE_WORDS[a] }, sc.audience === a ? { checked: '' } : {}));
      r.addEventListener('change', async () => { await socialSetAudience(l.label, a); socialRedraw(); });
      return el('td', { class: 'social-aud' }, r);
    });
    const chosen = sc.audience === 'chosen' ? el('tr', { class: 'social-chosen' }, el('td', { colspan: '4' },
      friends.length ? el('div', { class: 'chip-row' }, ...friends.map(c => {
        const box = el('input', Object.assign({ type: 'checkbox' }, sc.chosen.includes(c.id) ? { checked: '' } : {}));
        box.addEventListener('change', async () => { const now = socialSharing().scopes[l.label].chosen.filter(x => x !== c.id); if (box.checked) now.push(c.id); await socialSetAudience(l.label, 'chosen', now); });
        return el('label', { class: 'share-pick' }, box, el('span', { class: 'no-names' }, c.name || 'A friend'));
      })) : el('span', { class: 'dim' }, 'No friends yet.'))) : null;
    return [el('tr', {}, el('th', { scope: 'row' }, el('b', {}, l.name), el('span', { class: 'dim social-holds' }, l.holds)), ...radios), chosen];
  });
  return [
    el('section', { class: 'section' }, el('h2', {}, 'Who reads what'),
      el('p', { class: 'dim' }, 'Each part has its own key. Taking a friend off a part gives it a new key; they keep what they already have.'),
      el('table', { class: 'data social-scopes' }, el('thead', {}, el('tr', {}, el('th', {}, 'Part'), ...PantheonScopes.AUDIENCES.map(a => el('th', {}, SOCIAL_AUDIENCE_WORDS[a])))), el('tbody', {}, ...rows.flat().filter(Boolean)))),
    socialShareFileBox(status), socialFolderBox()];
}

function socialShareFileBox(status) {
  const friends = socialFriends();
  const who = el('select', { class: 'field', 'aria-label': 'Who the share file is for' },
    ...[['all', 'All my friends'], ['some', 'Some friends'], ['anyone', 'Anyone with the file (signed, not sealed)'], ['old', 'Old format (.pantheon-account, for an older Pantheon)']]
      .map(([v, t]) => el('option', Object.assign({ value: v }, sharingState.who === v ? { selected: '' } : {}), t)));
  const area = el('div', {});
  const draw = () => {
    sharingState.who = who.value;
    const kids = [];
    if (who.value === 'some') kids.push(friends.length ? el('div', { class: 'chip-row' }, ...friends.map(c => {
      const box = el('input', Object.assign({ type: 'checkbox' }, sharingState.some.has(c.id) ? { checked: '' } : {}));
      box.addEventListener('change', () => { if (box.checked) sharingState.some.add(c.id); else sharingState.some.delete(c.id); });
      return el('label', { class: 'share-pick' }, box, el('span', { class: 'no-names' }, c.name || 'A friend'));
    })) : el('p', { class: 'dim' }, 'No friends yet.'));
    if (who.value === 'anyone' || who.value === 'old') {
      if (!sharingState.picks) sharingState.picks = new Set(PantheonAccountShare.PICKS.filter(p => p.on).map(p => p.id));
      kids.push(el('p', { class: 'dim' }, who.value === 'anyone' ? 'Anyone who gets this file can read these parts; it proves it came from you.' : 'Anyone who gets this file can read these parts; nothing proves who made it.'),
        el('div', { class: 'share-picks no-names' }, ...PantheonAccountShare.PICKS.map(p => {
          const box = el('input', Object.assign({ type: 'checkbox' }, sharingState.picks.has(p.id) ? { checked: '' } : {}));
          box.addEventListener('change', () => { if (box.checked) sharingState.picks.add(p.id); else sharingState.picks.delete(p.id); });
          return el('label', { class: 'share-pick' }, box, el('span', {}, el('b', {}, p.label), el('span', { class: 'dim' }, p.holds)));
        })));
    } else kids.push(el('p', { class: 'dim' }, 'Each friend gets only the parts the table above gives them; the others in the file stay sealed to them.'));
    area.replaceChildren(...kids);
  };
  who.addEventListener('change', draw); draw();
  const make = el('button', { class: 'btn btn-main', type: 'button' }, 'Make a share file');
  make.onclick = async () => {
    if (!account || !accountInventory) { status.textContent = 'Load your account in Inventory first.'; return; }
    make.disabled = true; status.textContent = 'Making the file…';
    try {
      if (shareState.name === null) shareState.name = await shareDefaultName();
      const name = (social.me.card && social.me.card.name) || shareState.name || '', game = dataStatus && dataStatus.current ? String(dataStatus.current.buildLabel || dataStatus.current.build || '') : '';
      const stats = typeof janusStatsFor === 'function' ? (() => { try { return PantheonStats.shareable(janusStatsFor('month', 0)); } catch (e) { return null; } })() : null;
      const stem = PantheonAccountShare.fileStem(name).replace(/-pantheon$/, '');
      let text, ext = '.pantheon-share', desc = 'Pantheon share file', note = '';
      if (who.value === 'old') {
        text = PantheonAccountShare.exportText(accountInventory, [...sharingState.picks], name, Date.now(), game, null); ext = '.pantheon-account'; desc = 'Pantheon account file';
      } else if (who.value === 'anyone') {
        const extras = typeof looksShareExtras === 'function' ? await looksShareExtras([...sharingState.picks]) : {};
        text = (await socialMakeOpenBundle({ inventory: Object.assign({}, accountInventory, extras), picks: [...sharingState.picks], name, game, stats: null })).text;
      } else {
        const ids = who.value === 'all' ? 'all' : [...sharingState.some];
        if (ids !== 'all' && !ids.length) { status.textContent = 'Tick at least one friend.'; return; }
        // (Looks, steps 4 and 5) Equipped looks and Look pictures come from the profile and the helper (looks.js); each
        // goes only into its own part, for the friends that part is shared with. (2026-12-20, perf) Asked for only for
        // the parts that have a reader among these friends, as socialMakeBundle seals them: the pictures were drawn
        // again on every share, about 110 ms, read by no one when nobody had that part.
        const targets = socialFriends().filter(c => ids === 'all' || ids.includes(c.id)), shareSet = socialSharing();
        const read = PantheonScopes.labels().filter(l => l.pick && PantheonScopes.readersOf(shareSet, social.contacts, l.label).some(id => targets.some(c => c.id === id))).map(l => l.pick);
        const extras = typeof looksShareExtras === 'function' ? await looksShareExtras(read) : {};
        const b = await socialMakeBundle(ids, { inventory: Object.assign({}, accountInventory, extras), name, game, stats });
        if (!b.picks.length) { status.textContent = 'Nothing to share with ' + (ids === 'all' ? 'your friends' : 'them') + ': give them a part in the table above.'; return; }
        try { await socialPost('/api/social/out', b.envs); } catch (e) { }
        text = b.text;
        note = ' It holds ' + b.picks.length + ' part' + PantheonFormat.s(b.picks.length) + ' for ' + b.readers + ' friend' + PantheonFormat.s(b.readers) + '.' + (b.skipped.length ? ' Too large to seal, left out: ' + b.skipped.join(', ') + '.' : '');
      }
      const how = await friendsSaveBlob(new Blob([text], { type: 'application/json' }), stem + ext, desc, 'application/json', ext);
      status.textContent = how === 'cancelled' ? '' : (how === 'downloaded' ? 'Saved in your Downloads folder.' : 'Saved.') + note + ' Send it to your friends however you like.';
    } catch (e) { status.textContent = 'Could not make the file: ' + socialErr(e); } finally { make.disabled = false; }
  };
  return el('section', { class: 'card section' }, el('h2', {}, 'Make a share file'),
    el('label', { class: 'share-name' }, el('span', {}, 'Who it is for'), who), area,
    el('div', { class: 'row-actions' }, make), status,
    el('p', { class: 'dim' }, 'Never in any file: your account id, your clan, trades, gifts, mail or log-in times.'));
}

// A friend's own page: what they read of yours.
function socialSharingWithTab(contact) {
  const s = socialSharing();
  return el('section', { class: 'section' }, el('h2', {}, 'Sharing with ' + (contact.name || 'them')),
    el('p', { class: 'dim' }, 'Untick a part to stop sharing it with them: it gets a new key. They keep what they already have.'),
    el('div', { class: 'share-picks' }, ...PantheonScopes.labels().map(l => {
      const on = PantheonScopes.readersOf(s, social.contacts, l.label).includes(contact.id);
      const box = el('input', Object.assign({ type: 'checkbox' }, on ? { checked: '' } : {}));
      box.addEventListener('change', async () => { await socialSetReader(l.label, contact.id, box.checked); socialRedraw(); });
      return el('label', { class: 'share-pick' }, box, el('span', {}, el('b', {}, l.name), el('span', { class: 'dim' }, l.holds)));
    })));
}

// The shared folder (optional): a folder the player syncs with friends themselves (Syncthing, OneDrive, a LAN share).
function socialFolderBox() {
  const status = el('p', { class: 'share-status', role: 'status' }), info = el('p', { class: 'dim' }, 'Reading\u2026');
  const path = el('input', { class: 'field social-link-field', type: 'text', placeholder: 'D:\\Shared\\Pantheon', 'aria-label': 'The shared folder', spellcheck: 'false' });
  const readNow = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Read my friends\' shares now');
  const draw = f => { path.value = f.path || ''; readNow.disabled = !f.path; info.textContent = f.path ? 'On. Last read: ' + (f.lastRead ? new Date(f.lastRead).toLocaleString(PantheonFormat.locale()) : 'not yet') + '.' : 'Off.'; };
  api('/api/social/folder').then(draw).catch(e => { info.textContent = socialErr(e); });
  const act = fn => async () => { status.textContent = ''; try { await fn(); } catch (e) { status.textContent = socialErr(e); } };
  readNow.onclick = act(async () => {
    const r = await socialReadFolder();
    status.textContent = r.added + ' new piece' + PantheonFormat.s(r.added) + ' from ' + r.folders.length + ' folder' + PantheonFormat.s(r.folders.length) + (r.skipped ? ' (' + r.skipped + ' skipped: not Pantheon envelopes)' : '') + '.' + (r.friends.length ? ' New from ' + r.friends.join(', ') + '.' : '');
    draw(await api('/api/social/folder'));
  });
  return el('section', { class: 'card section' }, el('h2', {}, 'Shared folder (optional)'),
    el('p', { class: 'dim' }, 'Keep your shares in a folder you sync with friends yourself (Syncthing, OneDrive, Dropbox, a LAN share). Pantheon writes only its own sub-folder there (pantheon-social), reads your friends\' sub-folders, and sends nothing itself.'),
    el('div', { class: 'row-actions' }, path,
      el('button', { class: 'btn btn-main', type: 'button', onclick: act(async () => { await socialSetFolder(path.value.trim()); draw(await api('/api/social/folder')); status.textContent = 'Your shares are kept in that folder from now on.'; }) }, 'Use this folder'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: act(async () => { await socialSetFolder(''); draw(await api('/api/social/folder')); status.textContent = 'Off. Files already in the folder stay there.'; }) }, 'Turn off')),
    info, el('div', { class: 'row-actions' }, readNow), status);
}
