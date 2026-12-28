// Fashion cards (the owner, 2026-12-28: "Make a well laid out format for sharing fashion", then "multiple layouts ... every
// combination"): one saved look, or a squad's, as pictures for Instagram, Discord or a chat. engine/fashion.js says what
// goes on them, fashion-draw.js draws them; this is the window.
//
// What it does: draws on a canvas in this window, from the look, the picture kept for it (looks.js, Take a picture) or
// pictures the player picks from this PC, and saves or copies the result only when pressed. "Post to friends" sends the
// look's parts and colors as a card on a post (engine/social-cards.js), never the picture.
// What it sends where: nothing. A picked file is read in this window only and let go of when the window closes.
// Uses main.js's el and api, friends.js's friendsSaveBlob, and looks.js's names, palettes and codes.
'use strict';

const FASHION_FILE_MAX = 60 * 1024 * 1024;
const fashionState = { layout: 'card', kinds: {}, style: 'clean', size: 'post', name: null };   // kept while Pantheon runs, so the next card starts the same way

// The sheet of a look: c is PantheonLooks.readConfig's; share is { kind, item, config }.
function fashionSheet(c, share) {
  const named = looksNameOf(share.item), index = looksPalettes(), owned = PantheonLooks.ownedPalettes(typeof accountInventory !== 'undefined' ? accountInventory : null);
  return PantheonFashion.sheet(c, { title: named ? named.name : 'A look', item: share.item, kind: share.kind, nameColour: index ? hex => PantheonLooks.nameColour(index, hex, owned, 1) : null });
}

const fashionLoad = src => new Promise(done => { if (!src) { done(null); return; } const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
const fashionPictureOf = id => (typeof PantheonPictures !== 'undefined' ? PantheonPictures.pictureUrl(id) : '');

// Every Warframe look on the account, for a post (feed-cards.js) and for a squad: [{ label, share, look, sheet() }].
function fashionLooks() {
  const L = PantheonLooks, inv = typeof accountInventory !== 'undefined' ? accountInventory : null, out = [];
  if (!inv || !account || !Array.isArray(account.arsenal)) return out;
  const skins = L.skinIndex(inv);
  for (const a of account.arsenal) {
    if (a.group !== 'Warframes') continue;
    const item = L.findItem(inv, a.id, a.type);
    (item ? L.ofItem(item, { nameOf: looksNameOf, skins }).configs : []).forEach(c => {
      if (c.empty) return;
      const share = { kind: 'F', item: a.type, config: item.Configs[c.index] };
      out.push({ label: a.name + ', appearance config ' + (LOOKS_LETTERS[c.index] || c.index + 1), share, skins, pic: { item: a.type, config: c.index }, sheet: () => fashionSheet(c, share) });
    });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

const FASHION_TIPS = [
  'Take it in Captura. A plain, dark scene lets the look stand out.',
  'Turn on its three lights: one from the front, a weaker one on the other side, and a strong rim light from behind, which draws the outline.',
  'Cast an ability and slow time down, then step forward to the best moment. Energy doesn\u2019t run out there.',
  'Show the whole figure from slightly below, turned a little to the side. Leave room around it.',
  'Take a second one from behind, in the same pose, for the syandana and the back sigil.',
  'Hide the companion and the game\u2019s interface. Set the game to its highest resolution before you take it.'
];

// The window. c: the look as read; share: { kind, item, config }; pic: { item, config } of the kept picture, or null.
async function fashionOpen(c, share, pic) {
  if (fashionState.name === null) fashionState.name = (typeof shareDefaultName === 'function' && await shareDefaultName()) || '';
  const sheet = fashionSheet(c, share), S = fashionState, view = { picture: null, second: null, portrait: null, icons: new Map(), zoom: 1, dx: 0, dy: 0, page: 0, squad: [null, null, null] };
  const code = PantheonLookCode.encode(share.kind, share.item, share.config, { skins: PantheonLooks.skinIndex(typeof accountInventory !== 'undefined' ? accountInventory : null) });
  const canvas = el('canvas', { class: 'share-preview fashion-preview', role: 'img' }), status = el('p', { class: 'share-status', role: 'status' });
  const dlg = el('dialog', { class: 'share-dialog fashion-dialog', 'aria-label': 'Fashion card' });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); view.picture = view.second = null; view.squad = []; };
  const options = more => Object.assign({ sheet, layout: S.layout, kind: S.kinds[S.layout], style: S.style, size: S.size, page: view.page, picture: view.picture, second: view.second, portrait: view.portrait, zoom: view.zoom, dx: view.dx, dy: view.dy,
    icons: view.icons, name: S.name, looks: [{ sheet, picture: view.picture, portrait: view.portrait }].concat(view.squad.filter(Boolean)) }, more);
  const pages = () => fashionPages(options()), button = (words, go, main) => el('button', { class: 'btn ' + (main ? 'btn-main' : 'btn-secondary'), type: 'button', onclick: go }, words);

  // The preview, the page it shows, and the arrangements in small: all drawn at most once a frame.
  const where = el('span', { role: 'status' }), turn = by => { view.page = (view.page + by + pages().length) % pages().length; draw(); };
  const pager = el('div', { class: 'row-actions fashion-pager' }, button('Previous card', () => turn(-1)), where, button('Next card', () => turn(1)));
  const kinds = el('div', { class: 'fashion-kinds', role: 'group', 'aria-label': 'Arrangement' });
  let due = false, small = 0;
  const draw = () => {
    if (!due) { due = true; requestAnimationFrame(() => {
      due = false; if (!dlg.isConnected) return;
      const n = pages().length; view.page = Math.min(view.page, n - 1);
      fashionDraw(canvas, options()); canvas.setAttribute('aria-label', 'The fashion card of your ' + sheet.title + (n > 1 ? ', card ' + (view.page + 1) + ' of ' + n : ''));
      pager.hidden = n < 2; where.textContent = 'Card ' + (view.page + 1) + ' of ' + n; all.hidden = n < 2; all.textContent = 'Save all ' + n + ' cards';
    }); }
    clearTimeout(small); small = setTimeout(() => { if (dlg.isConnected) for (const b of kinds.children) fashionDraw(b.firstChild, options({ kind: b.dataset.kind, page: 0, scale: 0.16 })); }, 150);
  };

  const slider = (label, min, max, key) => {
    const i = el('input', { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(view[key]), 'aria-label': label });
    i.addEventListener('input', () => { view[key] = Number(i.value); draw(); });
    return { row: el('label', { class: 'fashion-slide' }, el('span', {}, label), i), set: v => { view[key] = v; i.value = String(v); } };
  };
  const zoom = slider('Size', 0.5, 3, 'zoom'), across = slider('Left and right', -0.5, 0.5, 'dx'), down = slider('Up and down', -0.5, 0.5, 'dy');
  const setPicture = img => { view.picture = img ? fashionReady(img) : null; zoom.set(1); across.set(0); down.set(0); draw(); };
  const moves = () => S.layout !== 'recipe' && S.layout !== 'squad';
  // The figure can be dragged too.
  canvas.addEventListener('pointerdown', e => {
    if (!moves()) return;
    const from = { x: e.clientX, y: e.clientY, dx: view.dx, dy: view.dy }, box = canvas.getBoundingClientRect(), held = v => Math.max(-0.5, Math.min(0.5, v));
    const move = m => { across.set(held(from.dx + (m.clientX - from.x) / box.width)); down.set(held(from.dy + (m.clientY - from.y) / box.height)); draw(); };
    const end = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', end); canvas.removeEventListener('pointercancel', end); };
    canvas.setPointerCapture(e.pointerId); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  });

  // Pictures: one kept for a look on this PC, or a file picked here. pick gives a button that hands on the picture.
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  const kept = async of => {
    if (!of || !of.item || !meta || !meta.key) return null;
    try { const p = await api('/api/looks/picture?key=' + encodeURIComponent(meta.key) + '&item=' + encodeURIComponent(of.item) + '&config=' + of.config); return p && p.exists ? await fashionLoad('data:image/png;base64,' + p.png) : null; } catch (e) { return null; }
  };
  const pick = (words, take) => {
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0]; file.value = '';
      if (!f) return;
      if (f.size > FASHION_FILE_MAX) { status.textContent = 'That picture is larger than 60 MB.'; return; }
      const url = URL.createObjectURL(f), img = await fashionLoad(url);
      URL.revokeObjectURL(url);
      if (!img) { status.textContent = 'That file couldn\u2019t be read as a picture.'; return; }
      status.textContent = ''; take(img);
    });
    return el('span', {}, button(words, () => file.click()), file);
  };
  const useKept = el('button', { class: 'btn btn-secondary', type: 'button', hidden: '', onclick: async () => { const img = await kept(pic); if (img) setPicture(img); } }, 'Use the kept picture');
  const back = el('div', { class: 'row-actions' }, pick('Choose the back view', img => { view.second = fashionReady(img); draw(); }), el('span', { class: 'dim' }, 'A second picture, from behind.'));
  // A squad: up to three more looks of the account, each with its kept picture or one picked here.
  const others = fashionLooks();
  const member = i => {
    const list = el('select', { class: 'field', 'aria-label': 'Look ' + (i + 2) }, el('option', { value: '' }, others.length ? 'No look' : 'No saved looks'), ...others.map((o, n) => el('option', { value: String(n) }, o.label)));
    const own = pick('Picture', img => { if (view.squad[i]) { view.squad[i].picture = fashionReady(img); draw(); } });
    own.hidden = true;
    list.addEventListener('change', () => {
      const o = others[Number(list.value)], m = list.value !== '' && o ? { sheet: o.sheet(), picture: null, portrait: null } : null;
      view.squad[i] = m; own.hidden = !m; draw();
      if (!m) return;
      fashionLoad(fashionPictureOf(o.share.item)).then(p => { m.portrait = p && fashionReady(p); draw(); });
      kept(o.pic).then(p => { if (p && !m.picture) { m.picture = fashionReady(p); draw(); } });
    });
    return el('div', { class: 'row-actions' }, list, own);
  };
  const squad = el('div', { class: 'fashion-squad' }, el('p', { class: 'dim' }, 'Up to three more of your looks.'), member(0), member(1), member(2));

  const choose = (label, key, from, then) => {
    const s = el('select', { class: 'field' }, ...Object.entries(from).map(([v, w]) => el('option', Object.assign({ value: v }, S[key] === v ? { selected: '' } : {}), w)));
    s.addEventListener('change', () => { S[key] = s.value; if (then) then(); draw(); });
    return el('label', { class: 'share-name' }, el('span', {}, label), s);
  };
  const arrange = () => {
    view.page = 0;
    const l = FASHION_LAYOUTS[S.layout], now = S.kinds[S.layout] || Object.keys(l.kinds)[0];
    kinds.replaceChildren(...Object.entries(l.kinds).map(([k, v]) => {
      const b = el('button', { class: 'btn btn-secondary fashion-kind', type: 'button', 'aria-pressed': String(k === now), onclick: () => { S.kinds[S.layout] = k; view.page = 0; for (const o of kinds.children) o.setAttribute('aria-pressed', String(o === b)); needs(); draw(); } }, el('canvas', { 'aria-hidden': 'true' }), el('span', {}, v.label));
      b.dataset.kind = k; return b;
    }));
    needs();
  };
  // Only the controls the arrangement uses are shown.
  const needs = () => { back.hidden = !(S.layout === 'views' || (S.layout === 'set' && S.kinds.set === 'groups')); squad.hidden = S.layout !== 'squad'; for (const s of [zoom, across, down]) s.row.hidden = !moves(); canvas.style.cursor = moves() ? '' : 'default'; };
  const pickName = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.label || v[2] || v]));
  const name = el('input', { class: 'field', type: 'text', maxlength: '40', value: S.name, placeholder: 'No name on it', 'aria-label': 'Name on the card (optional)' });
  name.addEventListener('input', () => { S.name = PantheonAccountShare.cleanName(name.value); draw(); });

  // The saved picture is drawn at twice the preview's size.
  const blob = page => new Promise((done, fail) => fashionDraw(el('canvas', {}), options({ page, scale: 2 })).toBlob(b => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
  const stem = sheet.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() + ' fashion', fileOf = page => stem + (pages().length > 1 ? ' ' + (page + 1) : '') + '.png';
  const save = async () => {
    const how = await blob(view.page).then(b => friendsSaveBlob(b, fileOf(view.page), 'Picture', 'image/png', '.png')).catch(() => 'failed');
    status.textContent = how === 'cancelled' ? '' : how === 'failed' ? 'The card couldn\u2019t be saved.' : how === 'downloaded' ? 'Saved in your Downloads folder.' : 'Saved.';
  };
  // A set goes to the Downloads folder in one press, one file after the other, so that it needn't ask for each.
  const all = button('Save all cards', async () => {
    all.disabled = true;
    try {
      const n = pages().length;
      for (let i = 0; i < n; i++) {
        const url = URL.createObjectURL(await blob(i)), a = el('a', { href: url, download: fileOf(i) });
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
        await new Promise(r => setTimeout(r, 250));
      }
      status.textContent = n + ' cards sent to your Downloads folder, numbered in order. If only one is there, allow several downloads when the window asks, and press again.';
    } catch (e) { status.textContent = 'The cards couldn\u2019t be saved.'; }
    all.disabled = false;
  });
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob(view.page) })]); status.textContent = 'Card copied. Paste it in any chat.'; }
    catch (e) { status.textContent = 'Copying didn\u2019t work here. Use Save card.'; }
  };
  const caption = async () => {
    try { await navigator.clipboard.writeText(PantheonFashion.caption(sheet, code.ok ? code.code : '')); status.textContent = 'Caption copied: every part and color, and tags.'; }
    catch (e) { status.textContent = 'Copying didn\u2019t work here.'; }
  };
  const card = code.ok ? PantheonCards.ofLook(code.code, sheet) : null;
  const post = card && typeof feedCanTell === 'function' && feedCanTell() ? button('Post to friends', () => { close(); feedAttach(card, 'fashion'); }) : null;

  arrange();
  dlg.append(el('div', { class: 'share-box' },
    el('div', { class: 'share-head' }, el('h2', {}, 'Fashion card'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: close }, 'Close')),
    el('div', { class: 'fashion-window' }, el('div', { class: 'fashion-shown' }, canvas, pager), el('div', { class: 'fashion-side' },
      el('h3', {}, 'Card'), choose('Layout', 'layout', pickName(FASHION_LAYOUTS), arrange), kinds,
      el('div', { class: 'fashion-two' }, choose('Style', 'style', FASHION_STYLES), choose('Shape', 'size', pickName(FASHION_SIZES))),
      el('label', { class: 'share-name' }, el('span', {}, 'Name on it (optional)'), name),
      el('h3', {}, 'Picture'), el('p', { class: 'dim' }, 'Choose a screenshot, best one taken in Captura. It stays on this PC.'),
      el('div', { class: 'row-actions' }, pick('Choose a picture', setPicture), useKept), back, squad, zoom.row, across.row, down.row,
      el('div', { class: 'row-actions' }, button('Save card', save, true), all, button('Copy card', copy), button('Copy caption', caption), post), status,
      post ? el('p', { class: 'dim' }, 'A post to friends carries the parts and colors, not the picture.') : null,
      el('details', {}, el('summary', {}, 'How to take a good picture'), el('ul', {}, ...FASHION_TIPS.map(t => el('li', {}, t))))))));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  draw();
  // The game's pictures come one by one; the card is drawn again as they do.
  for (const g of sheet.groups) for (const r of g.rows) fashionLoad(fashionPictureOf(r.picture || r.id)).then(i => { if (i) { view.icons.set(r.id, i); draw(); } });
  fashionLoad(fashionPictureOf(share.item)).then(i => { view.portrait = i && fashionReady(i); draw(); });
  kept(pic).then(i => { if (i) { useKept.hidden = false; if (!view.picture) setPicture(i); } });
}
