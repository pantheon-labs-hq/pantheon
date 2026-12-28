// Sharing your account, and your friends' accounts (plan 50). Asked: "a 'share account' button/app that has an
// import/export feature to see a friends account", "Include your in-game name", "I want 3 different files. An
// infographic export of your account data, a data file that's human-readable, and a data file meant to be imported by
// Pantheon", "Friends page".
//
// - Muninn's Overview has a "Share my account" box: pick the parts, check the in-game name, save a picture (PNG), a
//   readable text file and a Pantheon file (engine/account-share.js makes the two files; the picture is drawn here).
// - Mitra, the Friends page: open a friend's Pantheon file (kept by the helper, Pantheon.Friends.psm1), look around
//   their account on tabs of its own, and compare it with yours. A friend's account is built apart from yours
//   (friendView.account); the global account, and every other page, stay on your own.
'use strict';

const friendView = { list: null, busy: false, message: '', open: null };   // open: { id, file, account, mastery, quests, chart }

// ---------- Saving a file ----------
// The Save dialog where the browser has one (it lets the player choose the folder), else the Downloads folder.
async function friendsSaveBlob(blob, name, description, mime, ext) {
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description, accept: { [mime]: [ext] } }] });
      const w = await handle.createWritable(); await w.write(blob); await w.close();
      return 'saved';
    } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

// ---------- The picture ----------
// The colours of the theme in use, read from the page, so the picture looks like Pantheon does.
function friendsThemeColours() {
  const cs = getComputedStyle(document.body), v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
  return { bg: v('--panel-solid', '#16181d'), text: v('--text', '#e8e6e1'), dim: v('--text-dim', '#9a978f'), accent: v('--accent', '#c9a45c'),
    hot: v('--accent-hot', '#e0b96a'), ok: v('--ok', '#6fbf73'), line: v('--line', '#3a3d44'), font: cs.fontFamily || 'sans-serif' };
}

// The facts the picture and the Overview show, from an account and the parts shared.
function friendsFacts(acc, o) {
  const picks = o.picks || [], s = (acc && acc.summary) || {}, out = [];
  if (picks.includes('arsenal')) {
    out.push({ label: 'Mastery Rank', value: s.mr == null ? '?' : String(s.mr) });
    if (o.mastery && o.mastery.total) out.push({ label: 'Mastered', value: PantheonFormat.num(o.mastery.mastered), note: 'of ' + PantheonFormat.num(o.mastery.total) });
    else out.push({ label: 'Arsenal', value: String((acc.arsenal || []).length), note: 'items' });
  }
  if (picks.includes('quests')) {
    if (o.quests && o.quests.total) out.push({ label: 'Quests done', value: String(o.quests.done), note: 'of ' + o.quests.total });
    if (o.chart && o.chart.total) out.push({ label: 'Star chart', value: String(o.chart.done), note: 'of ' + o.chart.total + ' nodes' });
  }
  if (picks.includes('mods')) out.push({ label: 'Mods and arcanes', value: PantheonFormat.num((acc.mods || []).length), note: 'kinds' });
  if (picks.includes('standing') && s.pledged) out.push({ label: 'Pledged to', value: s.pledged, small: true });
  if (picks.includes('credits')) out.push({ label: 'Platinum', value: PantheonFormat.num(Number(s.platinum) || 0) });
  return out;
}

// The account card: 1200 x 675, drawn on a canvas. o: { name, madeAt, picks, mastery, quests, chart }.
function drawAccountCard(canvas, acc, o) {
  const band = !!(o.stats && o.stats.figures && o.stats.figures.length), dy = band ? 150 : 0;
  const W = 1200, H = 675 + dy, c = friendsThemeColours(), x = canvas.getContext('2d'), picks = o.picks || [], s = (acc && acc.summary) || {};
  canvas.width = W; canvas.height = H;
  const font = (px, weight) => (weight || '') + ' ' + px + 'px ' + c.font;
  const fit = (text, max) => { let t = String(text); if (x.measureText(t).width <= max) return t; while (t && x.measureText(t + '\u2026').width > max) t = t.slice(0, -1); return t + '\u2026'; };
  x.fillStyle = c.bg; x.fillRect(0, 0, W, H);
  x.strokeStyle = c.line; x.lineWidth = 2; x.strokeRect(1, 1, W - 2, H - 2);
  x.fillStyle = c.accent; x.fillRect(0, 0, W, 6);
  // The head: the in-game name, then what this is.
  x.textBaseline = 'alphabetic'; x.fillStyle = c.text; x.font = font(46, '600');
  x.fillText(fit(PantheonAccountShare.cleanName(o.name) || 'A Tenno', 820), 40, 78);
  x.fillStyle = c.dim; x.font = font(20);
  const d = new Date(Number(o.madeAt) || Date.now());
  x.fillText('Warframe account, shared ' + PantheonFormat.when(d.getTime(), { day: 'numeric', month: 'long', year: 'numeric' }), 40, 112);
  x.textAlign = 'right'; x.fillStyle = c.accent; x.font = font(22, '600'); x.fillText('PANTHEON', W - 40, 70); x.textAlign = 'left';
  // The tiles.
  const facts = friendsFacts(acc, o).slice(0, 5), tw = facts.length ? Math.floor((W - 80 - (facts.length - 1) * 16) / facts.length) : 0;
  facts.forEach((f, i) => {
    const tx = 40 + i * (tw + 16), ty = 140;
    x.strokeStyle = c.line; x.lineWidth = 1.5; x.strokeRect(tx, ty, tw, 120);
    x.fillStyle = c.dim; x.font = font(17); x.fillText(fit(f.label, tw - 32), tx + 16, ty + 32);
    x.fillStyle = c.hot; x.font = font(f.small ? 26 : 44, '600'); x.fillText(fit(f.value, tw - 32), tx + 16, ty + (f.small ? 76 : 84));
    if (f.note) { x.fillStyle = c.dim; x.font = font(16); x.fillText(fit(f.note, tw - 32), tx + 16, ty + 108); }
  });
  // (Plan 51) The span's stats, when shared: a band under the tiles, then the rest moves down.
  if (band) {
    const st = o.stats, figs = st.figures.slice(0, 6), fw = Math.floor((W - 80) / figs.length);
    x.fillStyle = c.accent; x.fillRect(40, 286, 4, 120);
    x.fillStyle = c.text; x.font = font(22, '600'); x.fillText(fit(st.label, 400), 60, 310);
    figs.forEach((f, i) => {
      const fx = 60 + i * fw;
      x.fillStyle = c.hot; x.font = font(32, '600'); x.fillText(fit(f.text, fw - 20), fx, 356);
      x.fillStyle = c.dim; x.font = font(15); x.fillText(fit(f.label, fw - 20), fx, 380);
    });
    const used = [].concat(st.frames || [], st.weapons || []).slice(0, 5);
    if (used.length) { x.fillStyle = c.dim; x.font = font(16); x.fillText(fit('Most used: ' + used.join(', '), W - 120), 60, 406); }
  }
  x.save(); x.translate(0, dy);
  // Left: mastery by kind, as bars.
  const heading = (t, hx, hy) => { x.fillStyle = c.text; x.font = font(22, '600'); x.fillText(t, hx, hy); };
  const kinds = (o.mastery && o.mastery.kinds) || [];
  if (picks.includes('arsenal') && kinds.length) {
    heading('Mastered, by kind', 40, 310);
    kinds.slice(0, 9).forEach((k, i) => {
      const by = 334 + i * 32, share = k.total ? k.mastered / k.total : 0;
      x.fillStyle = c.dim; x.font = font(16); x.fillText(fit(k.name, 150), 40, by + 16);
      x.fillStyle = c.line; x.fillRect(200, by + 4, 360, 14);
      x.fillStyle = c.ok; x.fillRect(200, by + 4, Math.round(360 * share), 14);
      x.fillStyle = c.text; x.font = font(15); x.fillText(k.mastered + ' / ' + k.total, 574, by + 16);
    });
  } else if (picks.includes('arsenal')) {
    heading('Arsenal', 40, 310);
    const groups = new Map(); for (const a of acc.arsenal || []) groups.set(a.group, (groups.get(a.group) || 0) + 1);
    [...groups].slice(0, 9).forEach(([g, n], i) => { x.fillStyle = c.dim; x.font = font(16); x.fillText(fit(g, 260), 40, 350 + i * 32); x.fillStyle = c.text; x.fillText(String(n), 320, 350 + i * 32); });
  }
  // Right: standing (highest ranks first), else the mods' kinds, else credits.
  const rx = 720;
  if (picks.includes('standing') && (s.standing || []).length) {
    heading('Standing', rx, 310);
    s.standing.slice().sort((a, b) => (Number(b.rank) || 0) - (Number(a.rank) || 0) || b.standing - a.standing).slice(0, 9).forEach((st, i) => {
      const by = 350 + i * 32;
      x.fillStyle = c.dim; x.font = font(16); x.fillText(fit(st.name, 280), rx, by);
      x.fillStyle = c.text; x.textAlign = 'right'; x.fillText('rank ' + (st.rank == null ? '?' : st.rank), W - 40, by); x.textAlign = 'left';
    });
  } else if (picks.includes('mods')) {
    heading('Mods', rx, 310);
    const arc = (acc.mods || []).filter(m => m.kind === 'Arcane').length;
    [['Mods', (acc.mods || []).length - arc], ['Arcanes', arc], ['Rivens', (acc.rivens || []).length]].forEach(([k, n], i) => {
      x.fillStyle = c.dim; x.font = font(16); x.fillText(k, rx, 350 + i * 32); x.fillStyle = c.text; x.textAlign = 'right'; x.fillText(PantheonFormat.num(n), W - 40, 350 + i * 32); x.textAlign = 'left';
    });
  } else if (picks.includes('credits')) {
    heading('Wallet', rx, 310);
    [['Credits', s.credits], ['Platinum', s.platinum]].forEach(([k, n], i) => {
      x.fillStyle = c.dim; x.font = font(16); x.fillText(k, rx, 350 + i * 32); x.fillStyle = c.text; x.textAlign = 'right'; x.fillText(PantheonFormat.num(Number(n) || 0), W - 40, 350 + i * 32); x.textAlign = 'left';
    });
  }
  x.restore();
  // The foot: what was shared.
  x.strokeStyle = c.line; x.beginPath(); x.moveTo(40, H - 58); x.lineTo(W - 40, H - 58); x.stroke();
  x.fillStyle = c.dim; x.font = font(15);
  const credit = 'Made with Pantheon, a Warframe build planner', creditW = x.measureText(credit).width;
  x.fillText(fit('Shared: ' + PantheonAccountShare.PICKS.filter(p => picks.includes(p.id)).map(p => p.label).join(', '), W - 80 - creditW - 32), 40, H - 26);
  x.textAlign = 'right'; x.fillText(credit, W - 40, H - 26); x.textAlign = 'left';
  return canvas;
}

// The mastery, quests and star chart an account has, from the game data in hand (each null without it).
function friendsProgress(acc) {
  const P = typeof PantheonProgress !== 'undefined' ? PantheonProgress : null, g = typeof gameFiles !== 'undefined' ? gameFiles : null;
  return {
    mastery: P && catalogue ? P.mastery(catalogue, acc) : null,
    quests: P && g && g.ExportKeys ? P.quests(g.ExportKeys.ExportKeys || [], acc) : null,
    chart: P && g && g.ExportRegions ? P.starChart(g.ExportRegions.ExportRegions || [], acc) : null
  };
}

// ---------- Muninn: Share my account ----------
const shareState = { name: null, picks: null, stats: 'none' };   // stats: none, week, month, year or all (plan 51)

function shareAccountSection() {
  return el('section', { class: 'card section share-account' },
    el('h2', {}, 'Share my account'),
    el('p', { class: 'dim' }, 'Make files to send a friend: a picture of your account, a text file anyone can read, and a file their Pantheon opens on its Friends page. You choose what goes in; your account id, clan, trades and mail never do.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => openShareDialog() }, 'Share my account\u2026')));
}

async function shareDefaultName() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!meta) return '';
  try { const p = await api('/api/account/file?key=' + encodeURIComponent(meta.key) + '&name=source-de-profile.json'); return PantheonAccountShare.cleanName(p && p.displayName); } catch (e) { return ''; }
}

async function openShareDialog() {
  if (!account || !accountInventory) return;
  const S = PantheonAccountShare;
  if (!shareState.picks) shareState.picks = new Set(S.PICKS.filter(p => p.on).map(p => p.id));
  if (shareState.name === null) shareState.name = await shareDefaultName();
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (meta && typeof janusLoad === 'function' && (janusData.for === null || readFailed('janus'))) { try { await janusLoad(meta); } catch (e) { } }
  const dlg = el('dialog', { class: 'share-dialog', 'aria-label': 'Share my account' });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const name = el('input', { class: 'field', type: 'text', maxlength: '40', value: shareState.name, 'aria-label': 'Your in-game name', placeholder: 'Your in-game name' });
  const counts = el('p', { class: 'dim share-counts', role: 'status' }), canvas = el('canvas', { class: 'share-preview', role: 'img', 'aria-label': 'The picture that will be saved' });
  const status = el('p', { class: 'share-status', role: 'status' });
  const progress = friendsProgress(account);
  const picks = () => S.cleanPicks([...shareState.picks]);
  // (Plan 51) The span's stats, when one is picked: totals and names only (PantheonStats.shareable).
  const stats = () => {
    if (shareState.stats === 'none' || typeof janusStatsFor !== 'function') return null;
    // (Plan 53) "Year in review": this year's figures, with the whole review (totals, names and shares) for a friend's Pantheon.
    if (shareState.stats === 'review') return Object.assign(PantheonStats.shareable(janusStatsFor('year', 0)), { review: PantheonYear.shareable(yearReviewFor(0)) });
    return PantheonStats.shareable(janusStatsFor(shareState.stats, 0));
  };
  const spanPick = el('select', { class: 'field', 'aria-label': 'Stats to share' }, ...[['none', 'None'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['review', 'Year in review (this year)'], ['all', 'All time']]
    .map(([v, t]) => el('option', Object.assign({ value: v }, shareState.stats === v ? { selected: '' } : {}), t)));
  spanPick.addEventListener('change', () => { shareState.stats = spanPick.value; draw(); });
  const draw = () => {
    const p = picks();
    counts.textContent = p.length ? 'In the files: ' + S.counts(accountInventory, p).join(', ') + (p.includes('helminth') || p.includes('credits') ? ', and the other parts ticked' : '') + '.' : 'Tick at least one part.';
    drawAccountCard(canvas, account, Object.assign({ name: shareState.name, madeAt: Date.now(), picks: p, stats: stats() }, progress));
    for (const b of dlg.querySelectorAll('.share-save')) b.disabled = !p.length;
  };
  name.addEventListener('input', () => { shareState.name = S.cleanName(name.value); draw(); });
  const boxes = S.PICKS.map(p => {
    const box = el('input', Object.assign({ type: 'checkbox', 'data-pick': p.id }, shareState.picks.has(p.id) ? { checked: '' } : {}));
    box.addEventListener('change', () => { if (box.checked) shareState.picks.add(p.id); else shareState.picks.delete(p.id); draw(); });
    return el('label', { class: 'share-pick' }, box, el('span', {}, el('b', {}, p.label), el('span', { class: 'dim' }, p.holds)));
  });
  const game = () => (dataStatus && dataStatus.current ? String(dataStatus.current.buildLabel || dataStatus.current.build || '') : '');
  const stem = () => S.fileStem(shareState.name);
  const saved = (what, how) => { status.textContent = how === 'cancelled' ? '' : what + (how === 'downloaded' ? ' saved in your Downloads folder.' : ' saved.'); };
  const savePicture = () => new Promise(res => canvas.toBlob(res, 'image/png')).then(b => friendsSaveBlob(b, stem() + '.png', 'Picture', 'image/png', '.png')).then(h => saved('The picture', h));
  const saveText = () => {
    const now = Date.now(), p = picks();
    const text = S.readableAccount(account, Object.assign({ name: shareState.name, madeAt: now, game: game(), picks: p, stats: stats(), typeLabel: friendsTypeLabel,
      you: typeof PantheonYou !== 'undefined' && typeof muninnYouSummary === 'function' ? PantheonYou.lines(muninnYouSummary()) : null }, progress));
    return friendsSaveBlob(new Blob([text], { type: 'text/plain' }), stem() + '.txt', 'Text file', 'text/plain', '.txt').then(h => saved('The text file', h));
  };
  const saveFile = async () => {
    // (Looks, steps 4 and 5) Equipped looks and Look pictures come from the profile and the helper, not the inventory (looks.js).
    const extras = typeof looksShareExtras === 'function' ? await looksShareExtras(picks()) : {};
    const text = S.exportText(Object.assign({}, accountInventory, extras), picks(), shareState.name, Date.now(), game(), stats());
    return friendsSaveBlob(new Blob([text], { type: 'application/json' }), S.fileStem(shareState.name).replace(/-pantheon$/, '') + '.pantheon-account', 'Pantheon account file', 'application/json', '.pantheon-account')
      .then(h => saved('The Pantheon file', h));
  };
  const btn = (label, fn, main) => el('button', { class: 'btn share-save ' + (main ? 'btn-main' : 'btn-secondary'), type: 'button', onclick: () => fn().catch(e => { status.textContent = 'Could not save: ' + ((e && e.message) || e); }) }, label);
  dlg.append(el('div', { class: 'share-box' },
    el('div', { class: 'share-head' }, el('h2', {}, 'Share my account'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')),
    el('label', { class: 'share-name' }, el('span', {}, 'In-game name'), name),
    el('p', { class: 'dim' }, 'Your friend sees this name on the picture and in their Friends page. ' + (shareState.name ? 'Taken from your profile; change it if you like.' : 'Type it as it is in the game.')),
    el('div', { class: 'share-picks no-names' }, ...boxes),
    el('label', { class: 'share-name' }, el('span', {}, 'Stats from Janus'), spanPick),
    el('p', { class: 'dim' }, 'Totals and names only: hours, missions, Mastery Rank gained, items maxed, the gear you used most. Never the days or times you played.'),
    counts, canvas,
    el('div', { class: 'row-actions share-buttons' }, btn('Save picture', savePicture, true), btn('Save readable text', saveText), btn('Save Pantheon file', saveFile), btn('Pantheon file for friends\u2026', async () => { close(); PantheonBlocks.rememberTab('mitra', 'sharing'); show('friends'); })),
    status,
    el('p', { class: 'dim' }, '"Pantheon file for friends" (Mitra, Sharing) seals each part to the friends you choose and signs it with your identity; "Save Pantheon file" is the older file anyone can open.'),
    el('p', { class: 'dim' }, 'Never in any file: your account id, your clan, trades, gifts, mail or log-in times.')));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  draw();
}

// ---------- Mitra: the Friends page ----------
async function friendsLoadList() {
  if (friendView.busy) return;
  friendView.busy = true;
  try { friendView.list = (await api('/api/friends')).friends || []; } catch (e) { friendView.list = friendView.list || []; friendView.message = 'Could not read the friends list: ' + ((e && e.message) || e); }
  friendView.busy = false;
  if (current === 'friends') show('friends');
}

async function friendsImport(file) {
  if (!file) return;
  friendView.message = '';
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error('The file is too large to be a Pantheon account file.');
    const text = await file.text(), check = PantheonAccountShare.readAccountFile(text);
    if (!check.ok) throw new Error(check.error);
    const answer = await fetch('/api/friends/import', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: text });
    const r = await answer.json().catch(() => ({}));
    if (!answer.ok || !r.ok) throw new Error(r.error || ('HTTP ' + answer.status));
    friendView.list = null;
    await friendsLoadList();
    await friendsOpen(r.friend.id);
    // One file per friend: a newer file of the same name replaces the one kept; an older one is not kept.
    const who = r.friend.name || 'This friend';
    if (r.kept) friendView.message = 'You already have a newer file of ' + who + ' (shared ' + formatFriendDate(r.friend.madeAt) + '): Pantheon kept that one and left the older file out.';
    else if (r.replaced) friendView.message = 'This file of ' + who + ' (shared ' + formatFriendDate(r.friend.madeAt) + ') replaced the older one.';
    if ((r.kept || r.replaced) && current === 'friends') show('friends');
  } catch (e) { friendView.message = String((e && e.message) || e); if (current === 'friends') show('friends'); }
}

async function friendsOpen(id) {
  friendView.message = '';
  try {
    await loadCatalogue();
    const answer = await fetch('/api/friends/file?id=' + encodeURIComponent(id), { headers: { 'X-Pantheon-Token': TOKEN } });
    if (!answer.ok) throw new Error('HTTP ' + answer.status);
    const read = PantheonAccountShare.readAccountFile(await answer.text());
    if (!read.ok) throw new Error(read.error);
    const acc = PantheonAccount.buildAccount(read.file.data, catalogue, {});
    friendView.open = Object.assign({ id, file: read.file, account: acc }, friendsProgress(acc));
  } catch (e) { friendView.open = null; friendView.message = 'Could not open that file: ' + ((e && e.message) || e); }
  if (current === 'friends') { show('friends'); window.scrollTo(0, 0); }
}

async function friendsDelete(f) {
  const yes = typeof gameConfirm === 'function' ? await gameConfirm('Delete ' + (f.name || 'this friend') + '\'s file from Pantheon?', 'DELETE') : true;
  if (!yes) return;
  try { await postJson('/api/friends/delete', { id: f.id }); } catch (e) { friendView.message = 'Could not delete: ' + ((e && e.message) || e); }
  if (friendView.open && friendView.open.id === f.id) friendView.open = null;
  friendView.list = null;
  friendsLoadList();
}

// A table with a filter box above it, open on its tab.
function friendsTable(title, rows, heads, rowEl, filterLabel) {
  const body = el('tbody'), f = el('input', { class: 'field', type: 'search', placeholder: filterLabel || 'Filter', 'aria-label': filterLabel || 'Filter' });
  const draw = () => {
    const w = f.value.trim().toLowerCase(), shown = rows.filter(r => !w || JSON.stringify(Object.values(r).filter(v => typeof v !== 'object')).toLowerCase().includes(w));
    body.replaceChildren(...shown.slice(0, 600).map(rowEl));
  };
  f.addEventListener('input', draw); draw();
  return el('section', { class: 'section' }, el('h2', {}, title + ' (' + PantheonFormat.num(rows.length) + ')'), rows.length > 12 ? el('div', { class: 'row-actions' }, f) : null,
    el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('thead', {}, el('tr', {}, ...heads.map(h => el('th', {}, h)))), body)));
}
const friendsTd = v => el('td', {}, v == null ? '' : String(v));
// (Index plan step 5) A list of game things as codex cards (blocks.js codexCard), with the same filter as the tables;
// a card opens the thing's page in Mímir. card(row) gives codexCard's options.
function friendsCards(title, rows, card, filterLabel) {
  const grid = el('div', { class: 'ars-grid', role: 'list', 'aria-label': title }), f = el('input', { class: 'field', type: 'search', placeholder: filterLabel || 'Filter', 'aria-label': filterLabel || 'Filter' });
  const draw = () => {
    const w = f.value.trim().toLowerCase(), shown = rows.filter(r => !w || JSON.stringify(Object.values(r).filter(v => typeof v !== 'object')).toLowerCase().includes(w));
    grid.replaceChildren(...(shown.length ? shown.slice(0, 600).map(r => codexCard(card(r))) : [el('p', { class: 'dim' }, 'Nothing here matches.')]));
  };
  f.addEventListener('input', draw); draw();
  return el('section', { class: 'section' }, el('h2', {}, title + ' (' + PantheonFormat.num(rows.length) + ')'), rows.length > 12 ? el('div', { class: 'row-actions' }, f) : null, grid);
}
const friendsBest = m => Math.max(0, ...Object.keys(m.ranks || {}).map(Number).filter(Number.isFinite));

function friendsFigures(facts) {
  return el('div', { class: 'figures section' }, ...facts.map(f => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, f.label), el('div', { class: 'figure-value' }, f.value), f.note ? el('div', { class: 'figure-note' }, f.note) : null)));
}

// The Compare tab: the friend's figures beside yours, then what one has and the other does not, for the parts shared.
function friendsCompare(o) {
  const mine = account, out = [];
  if (!mine) return [el('p', { class: 'dim' }, 'Load your own account in Inventory to compare.')];
  const me = friendsProgress(mine), them = o.account, picks = o.file.picks, who = o.file.name || 'Your friend';
  const rows = [];
  const row = (label, a, b) => rows.push(el('tr', {}, el('td', {}, label), friendsTd(a), friendsTd(b)));
  if (picks.includes('arsenal')) {
    row('Mastery Rank', them.summary.mr, mine.summary.mr);
    if (o.mastery && me.mastery) row('Mastered', PantheonFormat.num(o.mastery.mastered), PantheonFormat.num(me.mastery.mastered));
    row('Items owned', them.arsenal.length, mine.arsenal.length);
  }
  if (picks.includes('quests')) {
    if (o.quests && me.quests) row('Quests done', o.quests.done, me.quests.done);
    if (o.chart && me.chart) row('Star chart nodes', o.chart.done, me.chart.done);
  }
  if (picks.includes('mods')) row('Mods and arcanes (kinds)', them.mods.length, mine.mods.length);
  if (picks.includes('credits')) { row('Credits', PantheonFormat.num(Number(them.summary.credits) || 0), PantheonFormat.num(Number(mine.summary.credits) || 0)); row('Platinum', PantheonFormat.num(Number(them.summary.platinum) || 0), PantheonFormat.num(Number(mine.summary.platinum) || 0)); }
  out.push(el('section', { class: 'section' }, el('h2', {}, who + ' and you'), el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, who), el('th', {}, 'You'))), el('tbody', {}, ...rows)))));
  if (o.file.stats && typeof janusStatsFor === 'function') {
    const theirs = o.file.stats, mineNow = PantheonStats.shareable(janusStatsFor(theirs.span, 0)), byKey = new Map(mineNow.figures.map(f => [f.key, f]));
    out.push(el('section', { class: 'section' }, el('h2', {}, theirs.label + ': ' + who + ' and you'), el('p', { class: 'dim' }, who + '\'s as of ' + formatFriendDate(o.file.madeAt) + '; yours as of now.'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, who), el('th', {}, 'You'))),
        el('tbody', {}, ...theirs.figures.map(f => el('tr', {}, friendsTd(f.label), friendsTd(f.text), friendsTd((byKey.get(f.key) || {}).text))))))));
  }
  if (picks.includes('arsenal') && o.mastery && me.mastery) {
    const mineKinds = new Map(me.mastery.kinds.map(k => [k.name, k]));
    out.push(friendsTable('Mastered, by kind', o.mastery.kinds, ['Kind', who, 'You', 'Of'], k => el('tr', {}, friendsTd(k.name), friendsTd(k.mastered), friendsTd((mineKinds.get(k.name) || {}).mastered || 0), friendsTd(k.total))));
  }
  // What one has and the other does not, by item (one line each, the Parazon left out).
  const diff = (a, b, key) => { const have = new Set(b.map(key)); const seen = new Set(); return a.filter(x => { const k = key(x); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true; }); };
  if (picks.includes('arsenal')) {
    const theirs = them.arsenal.filter(a => a.group !== 'Parazon'), ours = mine.arsenal.filter(a => a.group !== 'Parazon');
    out.push(friendsTable(who + ' has, you don\'t', diff(theirs, ours, a => a.type), ['Item', 'Kind', 'Their rank'], a => el('tr', {}, friendsTd(a.name), friendsTd(a.group), friendsTd(a.rank)), 'Filter these items'));
    out.push(friendsTable('You have, ' + who + ' doesn\'t', diff(ours, theirs, a => a.type), ['Item', 'Kind', 'Your rank'], a => el('tr', {}, friendsTd(a.name), friendsTd(a.group), friendsTd(a.rank)), 'Filter these items'));
  }
  if (picks.includes('quests') && o.quests && me.quests) {
    const done = new Set(me.quests.list.filter(q => q.state === 'done').map(q => q.id));
    out.push(friendsTable('Quests ' + who + ' has done and you haven\'t', o.quests.list.filter(q => q.state === 'done' && !done.has(q.id)), ['Quest'], q => el('tr', {}, friendsTd(q.name))));
  }
  if (picks.includes('mods')) out.push(friendsTable('Mods ' + who + ' has, you don\'t', diff(them.mods, mine.mods, m => m.type), ['Name', 'Kind', 'Best rank'], m => el('tr', {}, friendsTd(m.name), friendsTd(m.kind), friendsTd(friendsBest(m))), 'Filter these mods'));
  if (picks.includes('standing')) {
    const yours = new Map((mine.summary.standing || []).map(s => [s.name, s]));
    out.push(friendsTable('Standing', them.summary.standing || [], ['Syndicate', who + '\'s rank', 'Your rank'], s => el('tr', {}, friendsTd(s.name), friendsTd(s.rank), friendsTd((yours.get(s.name) || {}).rank))));
  }
  return out;
}

const friendsTypeLabel = t => (typeof missionTypeLabel === 'function' ? missionTypeLabel(t) : null) || t;
// (Plan 51) A friend's stats for the span they shared, as of the day they shared it.
function friendsStatsView(o) {
  const st = o.file.stats;
  return [el('p', { class: 'dim' }, (o.file.name || 'Your friend') + '\'s numbers for ' + st.label + ' (as they shared it, ' + formatFriendDate(o.file.madeAt) + ').'),
    friendsFigures(st.figures.map(f => ({ label: f.label, value: f.text }))),
    st.frames.length ? el('p', {}, el('b', {}, 'Warframes used most: '), st.frames.join(', ')) : null,
    st.weapons.length ? el('p', {}, el('b', {}, 'Weapons used most: '), st.weapons.join(', ')) : null,
    st.types.length ? el('p', {}, el('b', {}, 'Mission types: '), st.types.map(t => friendsTypeLabel(t.type) + ' (' + t.count + ')').join(', ')) : null,
    st.review ? friendsYearView(st.review, o.file.name) : null];
}
// (Plan 53) A friend's year in review, as they shared it: the headline, their top Warframes and weapons, the months.
function friendsYearView(rv, who) {
  const n = v => (v == null ? '-' : Number(v) >= 10 ? PantheonFormat.num(Math.round(v)) : String(Math.round(v * 10) / 10)), pct = v => Math.round((v || 0) * 100) + '%';
  const fam = rv.families.map(f => Object.assign({}, f, { label: (PantheonYear.FAMILIES.find(q => q.id === f.id) || {}).label || f.id }));
  return el('section', { class: 'section no-names' }, el('h2', {}, (who || 'Your friend') + '\'s ' + rv.year + ' in review' + (rv.soFar ? ' (so far)' : '')),
    rv.sentence ? el('p', { class: 'yr-sentence' }, rv.sentence) : null,
    el('div', { class: 'yr-headline' }, ...[['Hours in Warframe', rv.hoursGame], ['Hours in missions', rv.hoursMissions], ['Missions', rv.missions]].map(([l, v]) => el('div', { class: 'yr-head-tile' }, el('div', { class: 'yr-head-value' }, n(v)), el('div', { class: 'yr-head-label' }, l)))),
    friendsFigures([['Mastery Ranks gained', rv.mrGain], ['Items mastered', rv.maxed], ['New items', rv.newItems], ['Steel Path missions', rv.steelPath], ['Kills', rv.kills], ['Longest streak (days)', rv.streak]].filter(x => x[1] != null).map(([label, v]) => ({ label, value: n(v) }))),
    rv.frames.length ? el('p', {}, el('b', {}, 'Most played Warframes: '), rv.frames.map(f => f.name + ' (' + pct(f.share) + ')').join(', ')) : null,
    rv.weapons.length ? el('p', {}, el('b', {}, 'Weapons: '), rv.weapons.map(f => f.name + ' (' + pct(f.share) + ')').join(', ')) : null,
    fam.some(f => f.share > 0) && typeof yearRadar === 'function' ? yearRadar(fam, 260) : null,
    rv.months.some(v => v > 0) && typeof yearColumns === 'function' ? yearColumns(rv.months.map((v, i) => ({ label: PantheonYear.MONTHS[i].slice(0, 3), parts: [{ value: v, colour: 'var(--ch-2)' }] })), { unit: ' h', label: 'Hours by month' }) : null);
}

// One friend's account, on its tabs (only the parts they shared).
function friendsAccountView(o) {
  const a = o.account, s = a.summary || {}, picks = o.file.picks, who = o.file.name || 'Your friend';
  const card = drawAccountCard(el('canvas', { class: 'share-preview', role: 'img', 'aria-label': who + '\'s account card' }), a, Object.assign({ name: o.file.name, madeAt: o.file.madeAt, picks, stats: o.file.stats }, o));
  const saveCard = () => new Promise(res => card.toBlob(res, 'image/png')).then(b => friendsSaveBlob(b, PantheonAccountShare.fileStem(o.file.name) + '.png', 'Picture', 'image/png', '.png'));
  const overview = [
    el('p', { class: 'dim no-names' }, 'Shared ' + formatFriendDate(o.file.madeAt) + (o.file.game ? ', game version ' + o.file.game.split('/')[0] : '') + '. Shared: ' +
      PantheonAccountShare.PICKS.filter(p => picks.includes(p.id)).map(p => p.label).join(', ') + '.'),
    friendsFigures(friendsFacts(a, Object.assign({ picks }, o))),
    el('div', { class: 'section' }, card, el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => saveCard() }, 'Save this picture')))
  ];
  const tabs = [{ id: 'overview', label: 'Overview', draw: () => overview }];
  if (picks.includes('arsenal')) {
    // (Index plan step 2) In the one kind tree's order and words (PantheonKinds): Warframes, Primary ... Vehicles.
    const K = PantheonKinds, items = K.sortArsenal(a.arsenal);
    // (Index plan step 5) Drawn as codex cards: picture, name, kind, mastered or the rank it is at; a card opens Mímir.
    tabs.push({ id: 'arsenal', label: 'Arsenal', count: items.length, draw: () => [friendsCards('Arsenal', items, i => ({ id: i.type, picture: i.picture || i.type, name: i.name, custom: i.customName,
      kind: K.label(K.arsenalCategory(i)), states: i.mastered ? { mastered: true } : { levelling: { rank: i.rank, max: i.maxRank } }, fact: i.mastered ? 'Rank ' + i.rank : '' }), 'Filter the arsenal')] });
  }
  // (Looks, step 4) Their saved looks, from the shared arsenal's configs (looks.js).
  if ((picks.includes('arsenal') || picks.includes('looks') || picks.includes('pictures')) && typeof looksFriendTab === 'function') tabs.push({ id: 'looks', label: 'Looks', draw: () => looksFriendTab(o.file.data, who) });
  if (picks.includes('mods')) {
    tabs.push({ id: 'mods', label: 'Mods', count: a.mods.length, draw: () => [friendsTable('Mods and arcanes', a.mods.slice().sort((x, y) => String(x.name).localeCompare(String(y.name))), ['Name', 'Kind', 'Copies', 'Best rank'],
      m => el('tr', {}, friendsTd(m.name), friendsTd(m.kind), friendsTd(m.copies), friendsTd(friendsBest(m))), 'Filter mods')] });
  }
  if (picks.includes('quests')) {
    tabs.push({ id: 'quests', label: 'Quests and star chart', draw: () => {
      const out = [];
      if (o.quests) out.push(friendsFigures([{ label: 'Quests done', value: String(o.quests.done), note: 'of ' + o.quests.total }].concat(o.chart ? [{ label: 'Star chart nodes', value: String(o.chart.done), note: 'of ' + o.chart.total }] : [])),
        friendsTable('Quests', o.quests.list.filter(q => q.state !== 'not started'), ['Quest', 'State'], q => el('tr', {}, friendsTd(q.name), friendsTd(q.state))));
      if (o.chart) out.push(friendsTable('Star chart', o.chart.planets, ['Planet', 'Done', 'Of', 'Steel Path'], p => el('tr', {}, friendsTd(p.name), friendsTd(p.done), friendsTd(p.total), friendsTd(p.steel))));
      if (!out.length) out.push(el('p', { class: 'dim' }, 'Game data is still loading.'));
      return out;
    } });
  }
  if (picks.includes('standing')) {
    tabs.push({ id: 'standing', label: 'Standing', draw: () => [s.pledged ? el('p', {}, 'Pledged to ' + s.pledged + '.') : null,
      friendsTable('Standing', s.standing || [], ['Syndicate', 'Rank', 'Standing'], x => el('tr', {}, friendsTd(x.name), friendsTd(x.rank), friendsTd(PantheonFormat.num(x.standing))))] });
  }
  if (picks.includes('resources') || picks.includes('helminth') || picks.includes('credits')) {
    tabs.push({ id: 'more', label: 'More', draw: () => {
      const out = [];
      if (picks.includes('credits')) out.push(friendsFigures([{ label: 'Credits', value: PantheonFormat.num(Number(s.credits) || 0) }, { label: 'Platinum', value: PantheonFormat.num(Number(s.platinum) || 0) }]));
      if (picks.includes('helminth')) out.push(friendsTable('Intrinsics', s.intrinsics || [], ['Class', 'Rank'], x => el('tr', {}, friendsTd(x.name), friendsTd(x.rank))));
      if (picks.includes('resources')) out.push(friendsTable('Resources', a.resources || [], ['Name', 'Count'], r => el('tr', {}, friendsTd(r.name), friendsTd(PantheonFormat.num(r.count))), 'Filter resources'),
        friendsTable('Blueprints', a.blueprints || [], ['Name', 'Count'], r => el('tr', {}, friendsTd(r.name), friendsTd(r.count)), 'Filter blueprints'));
      return out;
    } });
  }
  if (o.file.stats) tabs.push({ id: 'stats', label: 'Their stats', draw: () => friendsStatsView(o) });
  tabs.push({ id: 'compare', label: 'Compare with mine', draw: () => friendsCompare(o) });
  // (Social step 1) A file joined from a friend's sealed parts: a signature proves who sent it, not that it is true.
  const contact = o.id && typeof social !== 'undefined' ? (social.contacts.list || []).find(c => c.linked === o.id && c.state === 'friend') : null;
  if (contact) tabs.push({ id: 'with', label: 'Sharing with them', draw: () => socialSharingWithTab(contact) });
  const note = contact && PantheonContacts.noteOf(contact, Date.now());
  return [el('div', { class: 'row-actions' }, contact ? playerFace(contact.id, contact.name, { size: 'l' }) : null, el('h2', { class: 'friend-name no-names' }, who),
    contact ? el('span', { class: 'social-mark social-mark-ok', 'aria-description': 'Signed with their key: it came from their Pantheon. Pantheon cannot check the game figures themselves.' }, 'from their Pantheon') : o.once ? el('span', { class: 'social-mark social-mark-dim' }, 'opened once, not kept') : el('span', { class: 'social-mark social-mark-dim' }, 'unsigned file'),
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { friendView.open = null; show('friends'); } }, 'Back to the list')),
    note ? el('p', { class: 'social-note' }, note.kind === 'restored' ? 'Restored on a new PC on ' + formatFriendDate(note.at) + '. If that is a surprise, check with them.' : 'Added a PC on ' + formatFriendDate(note.at) + '.') : null,
    subTabs('friends', tabs)];
}

function formatFriendDate(ms) { return PantheonFormat.when(Number(ms) || 0, { day: 'numeric', month: 'short', year: 'numeric' }) || '-'; }

// (Social step 1) Mitra's top tabs: Friends (the list) and You (your identity, friends-you.js). A friend's account,
// when one is open, takes the whole page as before.
function renderFriends() {
  const parts = [el('h1', {}, 'Mitra'), el('p', { class: 'lead' }, 'Who is playing, what your friends post, and the accounts they share with you. Every other page stays on your own account.')];
  if (friendView.message) parts.push(plainStatus(friendView.message));
  if (friendView.list === null) { friendsLoadList(); parts.push(el('p', { class: 'dim', role: 'status' }, 'Reading your friends\' files\u2026')); return parts; }
  if (friendView.open) { parts.push(...friendsAccountView(friendView.open)); return parts; }
  if (social.state === 'unread') socialLoad();
  if (typeof modLoadKey === 'function' && modState.key === null) modLoadKey();   // moderation.js: is a moderator key file chosen?
  const asks = social.state === 'ready' ? socialPendingList().length + socialBlockedList().length + (typeof requestsCount === 'function' ? requestsCount() : 0) : 0;   // (step 2, piece 3) requests.js
  const tabs = [{ id: 'feed', label: 'Feed', draw: feedTab }, { id: 'friends', label: 'Friends', draw: friendsListTab }, { id: 'trade', label: 'Trade', count: linkAsks().length || null, draw: tradeTab }, { id: 'you', label: 'You', draw: socialYouTab }];   // trade: trade-link.js
  // The Requests tab is there when something is in it (a share file from someone not a friend yet, or a block).
  if (asks) tabs.push({ id: 'requests', label: 'Requests', count: (socialPendingList().length + (typeof requestsCount === 'function' ? requestsLists().in.filter(x => !x.filtered).length : 0)) || null, draw: socialRequestsTab });
  if (typeof helpTab === 'function' && social.state === 'ready') tabs.push({ id: 'help', label: 'Help', draw: helpTab });   // (social step 3) help.js
  tabs.push({ id: 'sharing', label: 'Sharing', draw: socialSharingTab });
  // For a moderator only (moderation.js): how many reports wait, with the link to the page where they are read.
  const waiting = typeof modWaitingLine === 'function' ? modWaitingLine() : null;
  if (waiting) parts.push(waiting);
  parts.push(subTabs('mitra', tabs));
  return parts;
}

// (Social step 1) The Add a friend box, then friends with keys (signed) and plan 50's file friends (unsigned files).
function friendsListTab() {
  const parts = [socialAddBox()];
  const rows = socialFriendRows();
  if (!rows.length) { parts.push(el('p', { class: 'dim' }, 'No friends yet.')); return parts; }
  const list = el('ul', { class: 'plain friends-list' }, ...rows);
  socialFillCodes(list);
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Friends (' + rows.length + ')'), list));
  return parts;
}
