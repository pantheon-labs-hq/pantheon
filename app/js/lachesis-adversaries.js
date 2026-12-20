// Lachesis: the adversaries met (plan 39, s58), drawn like the Codex's Adversaries list in the game: tabs per kind
// (all, Kuva Lich, Sisters of Parvos, Technocyte Coda), a search box, a grid of emblem tiles labelled
// "(STATUS)" over a name, the picked one lit yellow, and its details beside the grid.
// The game names each adversary from its own tables and the adversary's fingerprint; Pantheon has no such table,
// so a tile shows what the account stores: the kind and the Warframe that made it (its progenitor).
const advView = { kind: 'all', q: '', pick: null };
const ADV_KINDS = [{ id: 'all', label: 'All' }, { id: 'kuva', label: 'Kuva Lich' }, { id: 'sister', label: 'Sisters of Parvos' }, { id: 'coda', label: 'Technocyte Coda' }];
const ADV_KIND_NAME = { kuva: 'Kuva Lich', sister: 'Sister of Parvos', coda: 'Technocyte Coda' };
// Pantheon's own colours per element (the emblem's tint), close to the game's element colours.
const ADV_ELEMENT_COLOUR = { Heat: '#ff8a4a', Cold: '#9ae6ff', Electricity: '#a98aff', Toxin: '#7ae07a', Magnetic: '#7a9cff', Radiation: '#f0d470', Impact: '#d8d8d8' };

if (typeof clearPlace === 'function') clearPlace({
  id: 'adversaries', page: 'lachesis', label: 'Lachesis: the adversary picked',
  picked: () => advView.pick != null || !!advView.q || advView.kind !== 'all',
  clear: () => { advView.kind = 'all'; advView.q = ''; advView.pick = null; if (typeof show === 'function') show('lachesis'); },
  pick: async () => { advView.pick = 0; if (typeof show === 'function') show('lachesis'); }
});

// The emblem: the game's own sigil for the kind (white on clear, as the Codex shows it), tinted by the element through a mask.
// If the sigil cannot be had, the trophy picture of the same kind; if neither, Pantheon's own drawn crest.
const ADV_EMBLEM_IDS = {
  kuva: ['/Lotus/Upgrades/Skins/Sigils/KuvaLichSigil', '/Lotus/Types/Game/Nemesis/KuvaLich/CapturedGrineerLichToken'],
  sister: ['/Lotus/Upgrades/Skins/Sigils/CorpusLichSigil', '/Lotus/Types/Game/Nemesis/KuvaLich/CapturedCorpusLichToken']
};
function advEmblemColour(a) { return ADV_ELEMENT_COLOUR[a.element] || (a.kind === 'coda' ? '#c8a8ff' : '#b8c4d0'); }
function advEmblem(a) {
  const ids = ADV_EMBLEM_IDS[a.kind];
  const P = typeof PantheonPictures !== 'undefined' ? PantheonPictures : null;
  if (!ids || !P || typeof P.pictureUrl !== 'function') return advCrest(a);
  const box = el('span', { class: 'adv-emblem adv-sigil' });
  box.style.cssText = 'background-color:' + advEmblemColour(a);
  const tryAt = i => {
    if (i >= ids.length) { box.replaceWith(advCrest(a)); return; }
    const src = P.pictureUrl(ids[i]);
    if (!src) { tryAt(i + 1); return; }
    const probe = new Image();
    probe.onload = () => { box.style.cssText = 'background-color:' + advEmblemColour(a) + ';-webkit-mask-image:url("' + src + '");mask-image:url("' + src + '")'; box.classList.add('adv-sigil-on'); };
    probe.onerror = () => tryAt(i + 1);
    probe.src = src;
  };
  tryAt(0);
  return box;
}
// Pantheon's own crest per kind, for a Coda (the game has no sigil for them) or when no picture can be had.
function advCrest(a) {
  const c = advEmblemColour(a);
  const shape = a.kind === 'sister'
    ? '<path d="M50 14 L64 30 L84 24 L76 46 L90 60 L66 62 L50 86 L34 62 L10 60 L24 46 L16 24 L36 30 Z"/><path d="M50 34 L58 48 L50 66 L42 48 Z" fill="#11161c"/>'
    : a.kind === 'coda'
      ? '<path d="M50 12 C62 26 76 26 86 22 C82 40 88 52 78 64 C68 76 58 74 50 88 C42 74 32 76 22 64 C12 52 18 40 14 22 C24 26 38 26 50 12 Z"/><circle cx="50" cy="50" r="10" fill="#11161c"/>'
      : '<path d="M22 18 C30 30 40 32 50 30 C60 32 70 30 78 18 C82 34 80 46 72 52 L80 62 L64 64 L58 84 L50 76 L42 84 L36 64 L20 62 L28 52 C20 46 18 34 22 18 Z"/><path d="M42 40 L50 50 L58 40 L54 60 L46 60 Z" fill="#11161c"/>';
  return ghSvg('<svg viewBox="0 0 100 100" width="100" height="100"><g fill="none" stroke="' + c + '" stroke-width="3" opacity=".55"><path d="M8 70 C30 64 40 78 50 90 C60 78 70 64 92 70"/></g>'
    + '<g fill="' + c + '" stroke="#11161c" stroke-width="2">' + shape + '</g></svg>', 'adv-emblem');
}

function adversariesSection() {
  const list = (typeof account !== 'undefined' && account && Array.isArray(account.adversaries)) ? account.adversaries : [];
  const extras = (account && account.adversaryExtras) || { relics: [], deathMarks: [], abandoned: [] };
  const sec = el('section', { class: 'card section adv' }, el('h2', {}, 'Adversaries'));
  if (!list.length) {
    sec.append(el('p', { class: 'dim' }, 'No adversaries in your account yet: Kuva Liches, Sisters of Parvos and Technocyte Codas show here once you have met one and your account is read.'));
    return sec;
  }
  const count = k => k === 'all' ? list.length : list.filter(a => a.kind === k).length;
  const redraw = () => { if (typeof show === 'function') show('lachesis'); };
  const tabs = el('div', { class: 'adv-tabs', role: 'tablist', 'aria-label': 'Kinds of adversary' });
  for (const k of ADV_KINDS) {
    const n = count(k.id);
    if (k.id !== 'all' && !n) continue;
    tabs.append(el('button', { class: 'adv-tab' + (advView.kind === k.id ? ' adv-on' : ''), type: 'button', role: 'tab', 'aria-selected': String(advView.kind === k.id),
      onclick: () => { advView.kind = k.id; advView.pick = null; redraw(); } }, k.id === 'all' ? el('span', { class: 'adv-inf', 'aria-hidden': 'true' }, '∞') : null, k.label.toUpperCase() + ' (' + n + ')'));
  }
  const search = el('input', { class: 'adv-search', type: 'search', placeholder: 'SEARCH...', 'aria-label': 'Search your adversaries', value: advView.q });
  search.addEventListener('input', () => { advView.q = search.value; advView.pick = null; drawGrid(); });
  sec.append(el('div', { class: 'adv-head' }, search, tabs, typeof clearSelection === 'function' ? clearSelection('adversaries') : null));

  const body = el('div', { class: 'adv-body' });
  // (a11y pass) a group of toggle buttons: as "list items" the buttons lost their role and their pressed state
  const grid = el('div', { class: 'adv-grid', role: 'group', 'aria-label': 'Adversaries' });
  const detail = el('div', { class: 'adv-detail', 'aria-live': 'polite' });
  body.append(grid, detail);
  sec.append(body);

  const where = a => (a.birthNode && typeof placeLabel === 'function' ? placeLabel({ node: a.birthNode }) : a.birthNode) || null;
  const shown = () => {
    const q = advView.q.trim().toLowerCase();
    return list.map((a, i) => ({ a, i })).filter(({ a }) => (advView.kind === 'all' || a.kind === advView.kind)
      && (!q || [a.status, a.progenitor, a.element, ADV_KIND_NAME[a.kind], where(a)].some(x => x && String(x).toLowerCase().includes(q))));
  };
  function drawDetail() {
    detail.replaceChildren();
    const a = advView.pick != null ? list[advView.pick] : null;
    if (!a) { detail.append(el('p', { class: 'adv-hint' }, 'Pick an adversary to see what your account keeps about it.')); return; }
    const row = (k, v) => v == null || v === '' ? null : el('div', { class: 'adv-row' }, el('span', {}, k), el('b', {}, v));
    detail.append(el('div', { class: 'adv-detail-top' }, advEmblem(a), el('div', {}, el('div', { class: 'adv-detail-kind' }, (ADV_KIND_NAME[a.kind] || '').toUpperCase()),
      el('div', { class: 'adv-detail-name' }, (a.progenitor || 'Unknown Warframe').toUpperCase()), a.rank != null ? el('div', { class: 'adv-rank' }, 'RANK ' + a.rank) : null)),
      row('Status', a.status), row('Made by', a.progenitor ? a.progenitor + (a.kind === 'coda' ? '' : ' (its progenitor)') : null), row('Element', a.element),
      row('Born on', where(a)), row('Met', a.at ? (typeof formatLocal === 'function' ? formatLocal(a.at) : new Date(a.at).toLocaleString(PantheonFormat.locale())) : null),
      row('Weakened before the end', a.weakened ? 'Yes' : 'No'), row('Earlier owners', a.previousOwners ? String(a.previousOwners) : null),
      el('p', { class: 'adv-note' }, 'Its name, weapon and bonus are in the game\'s Codex: the game makes them from its own tables, which Pantheon cannot read.'));
  }
  function drawGrid() {
    // (a11y pass) the tile that had the keyboard keeps it when the grid is drawn again (a tile pressed redraws it)
    const had = grid.contains(document.activeElement) ? document.activeElement.dataset.adv : null;
    grid.replaceChildren();
    const rows = shown();
    if (!rows.length) grid.append(el('p', { class: 'dim' }, 'No adversary matches.'));
    for (const { a, i } of rows) {
      grid.append(el('button', { class: 'adv-tile' + (advView.pick === i ? ' adv-picked' : ''), type: 'button', 'data-adv': String(i), 'aria-pressed': String(advView.pick === i),
        'aria-label': a.status + ' ' + (ADV_KIND_NAME[a.kind] || '') + (a.progenitor ? ', ' + a.progenitor : ''),
        onclick: () => { advView.pick = advView.pick === i ? null : i; drawGrid(); drawDetail(); } },
        el('span', { class: 'adv-art', 'aria-hidden': 'true' }, advEmblem(a)),
        el('span', { class: 'adv-label' }, el('span', {}, '(' + a.status.toUpperCase() + ')'), el('span', {}, (a.progenitor || ADV_KIND_NAME[a.kind] || '').toUpperCase()))));
    }
    if (had != null) { const back = grid.querySelector('[data-adv="' + had + '"]'); if (back) back.focus({ preventScroll: true }); }
  }
  drawGrid(); drawDetail();

  // What else the account keeps about adversaries.
  const more = [];
  if (extras.relics.length) more.push(el('div', {}, el('h3', {}, 'Requiem relics'), el('ul', { class: 'adv-list' }, ...extras.relics.map(r => el('li', {}, r.name + (r.count > 1 ? ' ×' + r.count : ''))))));
  if (extras.deathMarks.length) more.push(el('div', {}, el('h3', {}, 'Death marks on you'), el('p', { class: 'dim' }, 'A boss whose mark you carry sends its assassins after you.'), el('ul', { class: 'adv-list' }, ...extras.deathMarks.map(d => el('li', {}, d)))));
  if (extras.abandoned.length) more.push(el('div', {}, el('h3', {}, 'Weapons left with adversaries you gave up'), el('ul', { class: 'adv-list' }, ...extras.abandoned.map(w => el('li', {}, w.name)))));
  if (more.length) sec.append(el('div', { class: 'adv-more' }, ...more));
  return sec;
}
