// Pantheon: sharing map tiles (2026-12-25; the owner: "Sharing is default on, can be switched off in settings."). The
// notice shown before the first tile is ever sent, and Settings > Data and sites > Help improve the maps. The helper
// does the sending (helper/Pantheon.TileShare.psm1, GET and POST /api/tiles/share) and sends nothing until the notice
// was answered here. Until a release turns sharing on (ready), this shows nothing at all.
'use strict';

const TILE_SHARE_PRIVACY = 'https://relay.pantheon-labs-hq.com/privacy';
const tileShareAsk = body => api('/api/tiles/share', body ? { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
const tileSharePrivacy = () => el('a', { href: TILE_SHARE_PRIVACY, target: '_blank', rel: 'noopener noreferrer' }, 'Privacy notice');

// The notice, once. Closed without an answer (Esc), it comes back at the next start, and nothing is sent until then.
function tileShareNotice() {
  if (document.querySelector('dialog.tile-share-notice')) return null;
  const dlg = el('dialog', { class: 'share-dialog tile-share-notice', 'aria-label': 'Help improve the maps', tabindex: '-1' });
  const status = el('p', { class: 'dim', role: 'status', hidden: '' }, '');
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const answer = async off => {
    for (const b of dlg.querySelectorAll('button')) b.disabled = true;
    try {
      // The switch first: if it can't be saved, the notice stays unanswered and nothing goes.
      if (off) { await saveSettings({ tileShare: 'off' }); if (userSettings.tileShare !== 'off') throw new Error('the setting was not saved'); }
      await tileShareAsk({ seen: true });
      close();
    } catch (e) {
      status.hidden = false; status.textContent = 'That could not be saved, so nothing is sent. Try again in a moment.';
      for (const b of dlg.querySelectorAll('button')) b.disabled = false;
    }
  };
  dlg.append(el('div', { class: 'share-box' }, el('h2', {}, 'Help improve the maps'),
    el('p', {}, 'Pantheon can now improve its maps with everyone\'s help. It sends the shapes of rooms you have been in: walls and doors, the kind of level and its planet. It sends nothing about you, and not when you played or with whom.'),
    el('p', {}, 'The first ones go tomorrow at the earliest. You can turn this off now, or later in Settings, Data and sites. ', tileSharePrivacy()),
    status,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => answer(false) }, 'OK'),
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => answer(true) }, 'Turn it off'))));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  dlg.focus();   // neither button is chosen for the player
  return dlg;
}
async function tileShareCheck() {
  try { const s = await tileShareAsk(); if (s && s.ready && s.notice) tileShareNotice(); } catch (e) { /* asked again in an hour */ }
}

// Settings > Data and sites. Filled once the helper has answered; nothing while this version can't share.
function renderTileShare() {
  const box = el('section', { class: 'section', hidden: '' });
  const draw = s => {
    if (!s || !s.ready) return;
    const sw = el('input', { type: 'checkbox', role: 'switch' });
    sw.checked = userSettings.tileShare !== 'off';
    sw.addEventListener('change', async () => { await saveSettings({ tileShare: sw.checked ? 'on' : 'off' }); sw.checked = userSettings.tileShare !== 'off'; if (sw.checked) tileShareCheck(); });
    const said = el('p', { class: 'dim', role: 'status' }, s.problem || (s.deleting ? 'Your tiles are being deleted from the relay. This is tried until the relay confirms it.'
      : s.tiles ? s.tiles + ' tile' + PantheonFormat.s(s.tiles) + ' sent, the last on ' + PantheonFormat.when(s.lastAt, 'date') + '.' : 'No tiles sent.'));
    const del = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Delete the tiles I sent');
    del.disabled = !s.sets || s.deleting;
    del.addEventListener('click', async () => {
      if (!await gameConfirm('Delete the tiles this PC sent? This also turns sharing off. Rooms already merged into Pantheon\'s maps stay: nothing in them says who sent them.', 'DELETE')) return;
      del.disabled = true;
      try { await saveSettings({ tileShare: 'off' }); draw(await tileShareAsk({ forget: true })); } catch (e) { said.textContent = 'That could not be done just now. Try again in a moment.'; del.disabled = false; }
    });
    box.hidden = false;
    box.replaceChildren(el('h2', {}, 'Help improve the maps'),
      el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, sw, el('strong', {}, 'Send the map tiles this PC learns')),
        el('p', { class: 'dim' }, 'On at first. Pantheon sends the shapes of rooms you have been in (walls and doors, the tileset with its planet and the room\'s name) to its relay, where they are merged with other players\' and come back with the next version. Nothing about you, your account or your squad is sent, and not when you played or your path through a level. ', tileSharePrivacy())),
      said, el('div', { class: 'row-actions' }, del));
  };
  tileShareAsk().then(draw, () => { });
  return box;
}

// Called once by main.js at its end: a minute after the page opened, then every hour.
function tileShareStart() { setTimeout(tileShareCheck, 60000); setInterval(tileShareCheck, 3600000); }
