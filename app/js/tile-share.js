// Pantheon: sharing map tiles (2026-12-27; the owner: "pantheon should automatically sync the map tiles. that's not
// something that can be turned off"). The notice shown before the first tile is ever sent, and Settings > Data and sites >
// Map tiles you send. The helper does the sending (helper/Pantheon.TileShare.psm1, GET and POST /api/tiles/share) and
// sends nothing before the notice was seen here. Where the law wants a yes (s.ask: Europe) the notice is a question, and
// the answer can be changed in Settings.
'use strict';

const TILE_SHARE_PRIVACY = 'https://relay.pantheon-labs-hq.com/privacy';
const tileShareAsk = body => api('/api/tiles/share', body ? { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
const tileSharePrivacy = () => el('a', { href: TILE_SHARE_PRIVACY, target: '_blank', rel: 'noopener noreferrer' }, 'Privacy notice');

// The notice, once. ask: a question, which stays unanswered when it is closed (Esc) and comes back at the next start;
// else information, and closing it is having seen it.
function tileShareNotice(ask) {
  if (document.querySelector('dialog.tile-share-notice')) return null;
  const dlg = el('dialog', { class: 'share-dialog tile-share-notice', 'aria-label': 'Better maps for everyone', tabindex: '-1' });
  const status = el('p', { class: 'dim', role: 'status', hidden: '' }, '');
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const answer = async body => {
    for (const b of dlg.querySelectorAll('button')) b.disabled = true;
    try { await tileShareAsk(body); close(); } catch (e) {
      status.hidden = false; status.textContent = 'That could not be saved, so nothing is sent. Try again in a moment.';
      for (const b of dlg.querySelectorAll('button')) b.disabled = false;
    }
  };
  const button = (words, kind, body) => el('button', { class: 'btn ' + kind, type: 'button', onclick: () => answer(body) }, words);
  dlg.append(el('div', { class: 'share-box' }, el('h2', {}, 'Better maps for everyone'),
    el('p', {}, (ask ? 'May Pantheon send the shapes of rooms you have been in? ' : 'Pantheon sends the shapes of rooms you have been in. ') + 'They are merged with other players\' and make everyone\'s maps better: walls and doors, the kind of level and its planet, and what happens in a room, such as extraction or a Spy vault, with the type of mission and in how many of yours it was so. It does not send who you are, when you played or with whom.'),
    el('p', {}, ask ? 'You get everyone\'s map tiles either way. After a yes, the first ones go tomorrow at the earliest. You can change your answer in Settings, Data and sites. ' : 'The first ones go tomorrow at the earliest. You can delete what you sent in Settings, Data and sites. ', tileSharePrivacy()),
    status,
    el('div', { class: 'row-actions' }, ...(ask ? [button('Yes, send them', 'btn-secondary', { answer: 'yes' }), button('No', 'btn-secondary', { answer: 'no' })] : [button('OK', 'btn-main', { seen: true })]))));
  dlg.addEventListener('cancel', e => { e.preventDefault(); if (ask) close(); else answer({ seen: true }); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  dlg.focus();   // no button is chosen for the player
  return dlg;
}
async function tileShareCheck() {
  try { const s = await tileShareAsk(); if (s && s.notice) tileShareNotice(s.ask); } catch (e) { /* asked again in an hour */ }
}

// Settings > Data and sites. Filled once the helper has answered.
function renderTileShare() {
  const box = el('section', { class: 'section', hidden: '' });
  const draw = s => {
    if (!s) return;
    const said = el('p', { class: 'dim', role: 'status' }, s.problem || (s.deleting ? 'Your tiles are being deleted from the relay. This is tried until the relay confirms it.'
      : s.tiles ? s.tiles + ' tile' + PantheonFormat.s(s.tiles) + ' sent, the last on ' + PantheonFormat.when(s.lastAt, 'date') + '.' : 'No tiles sent.'));
    const act = (words, body, sure) => {
      const b = el('button', { class: 'btn btn-secondary', type: 'button' }, words);
      b.addEventListener('click', async () => {
        if (sure && !await gameConfirm(sure, 'DELETE')) return;
        b.disabled = true;
        try { draw(await tileShareAsk(body)); } catch (e) { said.textContent = 'That could not be done just now. Try again in a moment.'; b.disabled = false; }
      });
      return b;
    };
    const del = act('Delete the tiles I sent', { forget: true }, 'Delete the tiles this PC sent? They are not sent again, but rooms it learns later are' + (s.ask ? ' while your answer is yes' : '') + '. Rooms already merged into Pantheon\'s maps stay: nothing in them says who sent them.');
    del.disabled = !s.sets || s.deleting;
    const yes = s.answer === 'yes';
    box.hidden = false;
    box.replaceChildren(...[el('h2', {}, 'Map tiles you send'),
      el('p', { class: 'dim' }, 'Pantheon sends the shapes of rooms you have been in (walls and doors, the tileset with its planet and the room\'s name) and what happens in them (such as extraction or a Spy vault, in which type of mission and in how many of yours) to its relay, where they are merged with other players\' and come back to every Pantheon with the common map tiles. Your name, account and squad are not sent, nor when you played or your path through a level. ', tileSharePrivacy()),
      s.ask ? el('p', {}, yes ? 'You said yes to sending them.' : s.answer === 'no' ? 'You said no, so none are sent.' : 'You have not been asked yet, so none are sent.') : null,
      said, el('div', { class: 'row-actions' }, s.ask ? act(yes ? 'Stop sending them' : 'Send them', { answer: yes ? 'no' : 'yes' }) : null, del)].filter(Boolean));
  };
  tileShareAsk().then(draw, () => { });
  return box;
}

// Called once by main.js at its end: a minute after the page opened, then every hour.
function tileShareStart() { setTimeout(tileShareCheck, 60000); setInterval(tileShareCheck, 3600000); }
