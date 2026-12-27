// Pantheon: what the relay's owner needs in the app to moderate Mitra. The moderating itself (reports, warnings, bans,
// error reports) is done on a web page of its own, mod.pantheon-labs-hq.com (pantheon-relay, mod/ and src/mod/).
// Here, and only when a moderator key file is chosen on this PC (Settings, Data and sites, "Relay moderation"):
//   - a link to that page, and a link that lets one more browser in there (POST /v1/admin/door: works once, 10 minutes);
//   - how many reports are waiting, as a line on Mitra, read again every 15 minutes while Pantheon is in front;
//   - which tilesets the relay takes map tiles for (POST /v1/admin/tilesets). It is here because opening one needs the
//     tiles this PC has learned. Read and changed only when a button is pressed.
// The key: the helper keeps only where the file is. For each call the page asks the helper for the file's text, signs
// the one request with it (engine/social-moderation.js) and drops it; it is never stored, logged or sent. The relay
// gets only the signature (X-Pnth-Admin), through the helper, to the relay address set on the You tab.

const MOD_PAGE = 'https://mod.pantheon-labs-hq.com/';
const modState = { key: null, waiting: null, busy: false, host: '', timer: null, door: '', said: '',   // waiting: reports, null until read; door: the link made last
  tiles: { sets: null, busy: false, said: '' } };   // the relay's tilesets, once read (modTilesPart)

async function modHelperGet(path) {
  const answer = await fetch(path, { headers: { 'X-Pantheon-Token': TOKEN }, cache: 'no-store' });
  return { ok: answer.ok, status: answer.status, body: await answer.json().catch(() => ({})) };
}

// Whether a key file is chosen (and still readable). Redraws Mitra and Settings when that changed.
async function modLoadKey() {
  try {
    const r = await modHelperGet('/api/social/moderator');
    const was = modState.key && modState.key.ok;
    modState.key = r.ok ? r.body : { chosen: false, ok: false, name: '', problem: '' };
    if (!!modState.key.ok !== !!was) { modState.waiting = null; modRedraw(); }
    if (modState.key.ok) modStartTimer(); else modStopTimer();
  } catch (e) { modState.key = { chosen: false, ok: false, name: '', problem: '' }; }
  return modState.key;
}
function modOn() { return !!(modState.key && modState.key.ok); }
function modRedraw() { if (typeof current !== 'undefined' && (current === 'friends' || current === 'settings')) show(current); }
function modStartTimer() {
  if (modState.timer) return;
  modState.timer = setInterval(() => { if (modOn() && document.visibilityState === 'visible') modLoadCount(); }, 15 * 60000);
  modLoadCount();
}
function modStopTimer() { if (modState.timer) clearInterval(modState.timer); modState.timer = null; }

// The relay's host (signed into each request) and its info (contact, reportKey), read through the helper.
// (Review 0.1.92, #4) Read for every call: the relay address can change on Mitra's You tab, and a host kept from the
// old relay made every signature fail at the new one (told as a clock problem). The helper holds the info of the
// address in use for 10 minutes, so this asks no relay. What was read from the old relay is let go.
async function modRelayInfo() {
  const i = await relayHelper('/api/social/relay/info', {});
  if (!i.ok || !i.info || typeof i.info.host !== 'string') throw new Error('Pantheon could not read the relay\'s address details (/v1/info). Check the relay address on Mitra\'s You tab.');
  const host = i.info.host.toLowerCase();
  if (modState.host && host !== modState.host) Object.assign(modState, { waiting: null, door: '', said: '', tiles: { sets: null, busy: false, said: '' } });
  modState.host = host;
}

// One signed call to /v1/admin/<action>. The key file's text is read for this signature only and dropped.
// under: the relay host whose list was on the page. If the address changed since, the call is not signed or sent.
const MOD_RELAY_CHANGED = 'The relay changed: read the tilesets again.';
async function modCall(action, body, under) {
  await modRelayInfo();
  if (under !== undefined && under !== modState.host) return { ok: false, status: 0, body: { error: 'relay_changed', message: MOD_RELAY_CHANGED } };
  const k = await modHelperGet('/api/social/moderator/key');
  if (!k.ok || !k.body || !k.body.key) throw new Error((k.body && k.body.problem) || 'The key file could not be read.');
  const path = '/v1/admin/' + action, bodyText = JSON.stringify(body || {});
  let h = await PantheonModeration.adminHeader({ keyText: k.body.key, method: 'POST', path, body: bodyText, host: modState.host, now: Date.now() });
  k.body.key = '';
  if (!h.ok) throw new Error(h.error);
  const header = h.header; h = null;
  return relayHelper('/api/social/relay', { method: 'POST', path, body: bodyText, session: false, admin: header });
}
// The relay's refusal in words, with what to do about the two the key's owner can fix.
function modError(r) {
  const code = r && r.body && r.body.error;
  if (code === 'relay_changed') return MOD_RELAY_CHANGED;
  if (r && r.status === 403 && code === 'not_admin' && /Only an admin/.test(String(r.body.message || ''))) return r.body.message;
  if (r && r.status === 403 && code === 'not_admin') return 'The relay does not know this key: its public half is not in the relay\'s ADMIN_KEYS or MOD_KEYS. Check you chose the right key file.';
  if (r && r.status === 401 && code === 'auth_replay') return 'The relay already has this request. Read the list again to see where it stands.';
  if (r && r.status === 401) return 'The relay did not accept the signature. If this PC\'s clock is more than 5 minutes off, set it right (Windows: Settings, Time, Sync now) and try again.';
  return relayError(r);
}

// How many reports are waiting. Only the number is kept: the reports are read on the moderation page. A failure says
// nothing here, as nobody pressed anything; the next try is 15 minutes later.
async function modLoadCount() {
  if (modState.busy) return;
  modState.busy = true;
  const was = modState.waiting;
  try {
    const r = await modCall('reports', { state: 'open' });
    if (r.ok) modState.waiting = Number(r.body && r.body.total) || 0;
  } catch (e) { /* the relay's own card on the You tab says when it can't be reached */ }
  finally { modState.busy = false; }
  if (modState.waiting !== was && current === 'friends') modRedraw();
}
const modPageLink = (words, href) => el('a', { class: 'btn btn-secondary btn-small', href: href || MOD_PAGE, target: '_blank', rel: 'noopener noreferrer' }, words);

// Mitra's line for a moderator, or null: only with a key file on this PC, and only while reports are waiting.
function modWaitingLine() {
  if (!modOn() || !modState.waiting) return null;
  return el('p', { class: 'mod-waiting', role: 'status' }, PantheonFormat.plural(modState.waiting, 'report') + (modState.waiting === 1 ? ' is' : ' are') + ' waiting for a moderator. ', modPageLink('Open the moderation page'));
}

// ---- Settings: the way to the moderation page ----
// The link that lets a browser in is made first and pressed after: Pantheon's window hands a link to the browser only
// from the player's own click, and the relay's answer comes too late to count as one.
async function modMakeDoor() {
  modState.door = ''; modState.said = 'Asking the relay\u2026'; modRedraw();
  try {
    const r = await modCall('door', {}), url = String((r.ok && r.body && r.body.url) || '');
    if (r.ok && /^https:\/\//.test(url)) { modState.door = url; modState.said = ''; }
    else modState.said = r.status === 404 ? 'This relay has no moderation page yet.' : r.ok ? 'The relay sent no usable link.' : modError(r);
  } catch (e) { modState.said = 'Pantheon could not reach the relay: ' + ((e && e.message) || e); }
  modRedraw();
}
function modPagePart() {
  const part = el('div', { class: 'mod-page' }, el('h3', {}, 'The moderation page'),
    el('p', { class: 'dim' }, 'The first time in a browser, make a link that lets it in. After that the page opens with your fingerprint, face or PIN alone.'),
    el('div', { class: 'share-actions' }, modPageLink('Open the moderation page'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => modMakeDoor() }, 'Let a browser in')));
  if (modState.said) part.append(plainStatus(modState.said));
  if (modState.door) part.append(el('p', { role: 'status' }, 'The link works once, for 10 minutes. Whoever opens it gets in as you, so pass it to nobody. ',
    el('a', { href: modState.door, target: '_blank', rel: 'noopener noreferrer', onclick: () => { modState.door = ''; setTimeout(modRedraw, 1000); } }, 'Open it in this PC\'s browser')));
  return part;
}

// ---- map tiles: the tilesets the relay takes ----
// Reads the relay's tilesets, or opens or closes some first (names; open: true or false). The relay answers with them all.
async function modTiles(names, open) {
  const M = PantheonModeration;
  if (modState.tiles.busy) return;
  modState.tiles.busy = true; modState.tiles.said = ''; modRedraw();
  let said = '', sets = modState.tiles.sets;
  try {
    const b = names ? M.tileSetsBody(names, open) : { ok: true, body: {} };
    if (!b.ok) said = b.error;
    else {
      // A change goes only to the relay whose list was on the page.
      const r = names ? await modCall('tilesets', b.body, modState.host) : await modCall('tilesets', b.body);
      if (!r.ok) said = r.status === 404 ? 'This relay does not take map tiles.' : modError(r);
      else {
        const lib = await api('/api/tiles').catch(() => null);   // without it, only the relay's own list shows
        sets = M.tileSets(r.body && r.body.sets, lib && lib.tiles);
        if (names) said = PantheonFormat.plural((b.body.open || b.body.close).length, 'tileset') + (open ? ' opened.' : ' closed.');
      }
    }
  } catch (e) { said = 'Pantheon could not reach the relay: ' + ((e && e.message) || e) + (names ? ' The change may have reached it: read the tilesets again.' : ''); }
  modState.tiles = { sets, busy: false, said };   // (a new object: a changed relay address may have replaced the old one)
  modRedraw();
}
function modTilesPart() {
  const t = modState.tiles, off = t.busy ? '' : null, button = (label, run) => el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: off, onclick: run }, label);
  const sec = el('div', { class: 'mod-tiles' }, el('h3', {}, 'Map tiles'),
    el('p', { class: 'dim' }, 'The relay takes players\' map tiles only for the tilesets you open here. It needs an admin key. Closing one stops new tiles; those already sent stay until they are 180 days old.'));
  if (t.said) sec.append(plainStatus(t.said));
  if (!t.sets) { sec.append(button(t.busy ? 'Reading\u2026' : 'Read the tilesets', () => modTiles())); return sec; }
  const fresh = t.sets.filter(s => s.mine && !s.open).map(s => s.name);
  if (!t.sets.length) sec.append(el('p', {}, 'None yet: the relay has none, and Pantheon has learned none on this PC. They come with the missions you play with the movement trail on.'));
  else for (const p of PantheonModeration.tileSetPlaces(t.sets)) sec.append(el('h4', {}, p.place || 'No planet'), el('ul', { class: 'plain mod-list' }, ...p.sets.map(s => el('li', { 'data-tileset': s.name }, el('b', {}, s.kind), ' \u00b7 ' + (s.open ? 'open' : 'closed')
    + ' \u00b7 ' + (s.pcs ? 'sent by ' + PantheonFormat.plural(s.pcs, 'PC') + ' (' + PantheonFormat.num(Math.ceil(s.bytes / 1024)) + ' KB)' : 'nothing sent yet') + (s.mine ? ' \u00b7 ' + PantheonFormat.plural(s.mine, 'tile') + ' on this PC' : '') + ' ',
    button(s.open ? 'Close' : 'Open', () => modTiles([s.name], !s.open))))));
  sec.append(el('div', { class: 'share-actions' }, fresh.length > 1 ? button('Open all ' + fresh.length + ' that this PC has learned', () => modTiles(fresh, true)) : null, button('Read again', () => modTiles())));
  return sec;
}

// ---- Settings: choosing the key file ----
function renderModeratorKey() {
  const k = modState.key;
  if (k === null) modLoadKey().then(() => modRedraw());
  const sec = el('section', { class: 'section' }, el('h2', {}, 'Relay moderation'),
    el('p', { class: 'dim' }, 'Only for the relay\'s moderators. Reports are read and answered on a web page of their own, with your fingerprint, face or PIN as the sign-in. The relay\'s owner chooses the admin key file here, to let a first browser in there and to open tilesets. Pantheon keeps only where the file is, reads it only to sign each request, and never copies, logs or sends it.'));
  if (k && k.chosen) sec.append(el('p', {}, k.ok ? 'Key file chosen: ' + k.name + '.' : 'Key file ' + k.name + ': ' + k.problem));
  else if (k && k.problem) sec.append(el('p', { role: 'status' }, k.problem));
  const pick = async body => {
    await relayHelper('/api/social/moderator', body);
    for (let i = 0; i < 600; i++) {   // the Choose window: asked each half second until it is closed (5 minutes at most)
      const s = await modLoadKey();
      if (!s.picking) break;
      await new Promise(done => setTimeout(done, 500));
    }
    modRedraw();
  };
  sec.append(el('div', { class: 'share-actions' },
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: k && k.picking ? '' : null, onclick: () => pick({ pick: true }) }, k && k.chosen ? 'Choose another key file' : 'Choose the key file'),
    k && k.chosen ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', disabled: k.picking ? '' : null, onclick: () => { modState.waiting = null; modState.door = ''; modState.said = ''; pick({ forget: true }); } }, 'Forget the key file') : null));
  if (modOn()) sec.append(modPagePart(), modTilesPart());
  return sec;
}
