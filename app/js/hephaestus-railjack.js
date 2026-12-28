// Hephaestus's Railjack tab (session s52, the large gaps): the Plexus. Pick the Railjack's mods slot by slot and
// read what they add up to. The working out is PantheonPlexus (app/js/engine/plexus.js) over DE's own list of
// Railjack mods (ExportUpgrades.ExportAvionics). (s57) Under it, the ship itself: its Shield Array, Engines, Plating and
// guns from the wiki (railjack.json, PantheonRailship), as the account has them or picked. The build is kept in this browser.
'use strict';

const RAILJACK_KEY = 'pantheon.railjack';
const railjackForge = weakNodeFields({ build: null, open: null, query: '', wrap: null, touched: false, helperAsked: false, fromAccount: false }, 'wrap');   // (2026-12-18, page memory) the box, held weakly (dom.js)
function railjackMods() { return ((gameFiles && gameFiles.ExportUpgrades && gameFiles.ExportUpgrades.ExportAvionics) || []).filter(m => m && m.uniqueName && m.name && PantheonPlexus.groupOf(m)); }
// shipOnly (2026-12-19): only a pick of the ship under the Plexus changed. The Plexus is then kept as it is, except one
// shown from the account (not kept until changed), which is kept empty so the account's goes on being shown.
function railjackForgeKeep(shipOnly) {
  const out = {}, keepPlexus = !(shipOnly && railjackForge.fromAccount);
  for (const g of PantheonPlexus.LAYOUT) out[g.id] = keepPlexus ? ((railjackForge.build && railjackForge.build[g.id]) || []).map(s => (s ? { id: s.id, rank: s.rank } : null)) : new Array(g.count).fill(null);
  out.ship = railjackShipValue();
  if (!shipOnly) { railjackForge.touched = true; railjackForge.fromAccount = false; }
  try { localStorage.setItem(PantheonAccountStorage.name(RAILJACK_KEY), JSON.stringify(out)); } catch (e) { /* this visit only */ }
  // (s53, audit N10) Kept by the helper too (benches.json): see hephaestus-operator.js.
  if (typeof benchKeep === 'function') benchKeep('railjack', out);
}
// (2026-12-19, review: the ship's picks were never kept) The ship's picks as kept (helper: ConvertTo-PantheonBench):
// shield, engines, plating, reactor ('' or 'House|Mk'), the four gun seats ('' or a gun's game id), gunnery (a rank or
// null), enemy (a name or ''), level (a number or null).
const RAILJACK_SHIP_TEXT = ['shield', 'engines', 'plating', 'reactor', 'pilot', 'ordnance', 'port', 'starboard', 'enemy'];
function railjackShipValue() {
  const p = railjackShip.pick, out = {};
  for (const k of RAILJACK_SHIP_TEXT) out[k] = typeof p[k] === 'string' ? p[k] : '';
  out.gunnery = p.gunnery != null && p.gunnery !== '' && Number.isFinite(Number(p.gunnery)) ? Number(p.gunnery) : null;
  out.level = p.level != null && Number.isFinite(Number(p.level)) ? Number(p.level) : null;
  return out;
}
// The kept picks back (a copy from before this has none: nothing changes). Not over picks made on this visit.
function railjackShipFromKept(ship) {
  if (!ship || typeof ship !== 'object' || railjackShip.touched) return;
  const p = {};
  for (const k of RAILJACK_SHIP_TEXT) if (typeof ship[k] === 'string' && ship[k]) p[k] = ship[k].slice(0, 210);
  if (ship.gunnery != null && Number.isFinite(Number(ship.gunnery))) p.gunnery = String(Math.max(0, Math.min(10, Math.round(Number(ship.gunnery)))));
  if (ship.level != null && Number.isFinite(Number(ship.level))) p.level = Math.max(1, Math.min(9999, Math.round(Number(ship.level))));
  railjackShip.pick = p;
}
// given: the helper's copy; without one, the browser's own.
function railjackForgeLoad(given) {
  const b = PantheonPlexus.empty();
  try {
    const kept = given || JSON.parse(localStorage.getItem(PantheonAccountStorage.name(RAILJACK_KEY)) || 'null'), byId = new Map(railjackMods().map(m => [m.uniqueName, m]));
    if (kept && typeof kept === 'object') railjackShipFromKept(kept.ship);
    // (s57) A Battle or Tactical mod goes in its own type's slot (Defensive, Offensive, Super), wherever it was kept.
    if (kept && typeof kept === 'object') for (const g of PantheonPlexus.LAYOUT) (Array.isArray(kept[g.id]) ? kept[g.id] : []).slice(0, g.count).forEach((s, i) => {
      const m = s && typeof s.id === 'string' ? byId.get(s.id) : null;
      if (!m || PantheonPlexus.groupOf(m) !== g.id) return;
      const at = PantheonPlexus.slotFits(m, g.id, i) && !b[g.id][i] ? i : b[g.id].findIndex((x, j) => !x && PantheonPlexus.slotFits(m, g.id, j));
      if (at >= 0) b[g.id][at] = { id: m.uniqueName, rank: Math.max(0, Math.min(PantheonPlexus.maxRank(m), Number(s.rank) || 0)) };
    });
  } catch (e) { /* a fresh Plexus */ }
  return b;
}
function railjackForgeRedraw() { if (railjackForge.wrap && railjackForge.wrap.isConnected) railjackForge.wrap.replaceWith(renderRailjackForge()); }
function railjackForgeClear() { railjackForge.build = PantheonPlexus.empty(); railjackForge.open = null; railjackForgeKeep(); railjackForgeRedraw(); }

function renderRailjackForge() {
  const S = railjackForge, P = typeof PantheonPlexus !== 'undefined' ? PantheonPlexus : null;
  const wrap = kids => { S.wrap = el('section', { class: 'section comp-forge' }, el('h2', {}, 'Railjack'), ...kids.filter(Boolean)); return S.wrap; };
  const all = P ? railjackMods() : [];
  if (!P || !all.length) return wrap([el('p', { class: 'dim' }, 'The game data lists no Railjack mods.')]);
  if (!S.build) S.build = railjackForgeLoad();
  const any = b => PantheonPlexus.LAYOUT.some(g => (b[g.id] || []).some(Boolean));
  // (2026-12-19, the owner: "the railjack screen not loading my configs or stats") Nothing kept or picked here: the
  // Plexus as the account has it (and so its lines in the ship's numbers below). Not kept until changed.
  const ownPlexus = typeof account !== 'undefined' && account && account.summary && account.summary.railjack ? P.fromAccount(account.summary.railjack.plexus, all) : null;
  if (ownPlexus && !S.touched && !any(S.build)) { S.build = ownPlexus; S.fromAccount = true; }
  if (!S.helperAsked && typeof benchesLoad === 'function') {
    S.helperAsked = true;
    benchesLoad().then(b => {
      if (!b) { S.helperAsked = false; return; }   // not read: nothing is saved, asked again at the next look
      const k = b.railjack;
      if (!k) { if (any(S.build) && !S.fromAccount) railjackForgeKeep(); else if (Object.keys(railjackShip.pick).length) railjackForgeKeep(true); return; }
      if (S.touched) return;   // changed while the answer was on its way
      S.build = railjackForgeLoad(k); S.fromAccount = false;
      try { localStorage.setItem(PantheonAccountStorage.name(RAILJACK_KEY), JSON.stringify(k)); } catch (e) { /* this visit only */ }
      railjackForgeRedraw();
    });
  }
  const byId = new Map(all.map(m => [m.uniqueName, m])), parts = [];
  const full = {};
  for (const g of P.LAYOUT) full[g.id] = S.build[g.id].map(s => { const m = s && byId.get(s.id); return m ? { mod: m, rank: s.rank } : null; });
  const r = P.evaluate(full), fitted = P.LAYOUT.reduce((n, g) => n + S.build[g.id].filter(Boolean).length, 0);
  parts.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, fitted + ' of 15 slots filled' + (S.fromAccount ? ', as your Plexus has them (from your account).' : '.')),
    ownPlexus && !S.fromAccount ? el('button', { class: 'btn btn-quiet', type: 'button', 'data-plexus-own': '', onclick: () => { S.build = P.fromAccount(account.summary.railjack.plexus, all); S.open = null; railjackForgeKeep(); railjackForgeRedraw(); } }, 'Put in your Plexus') : null,
    typeof clearSelection === 'function' ? clearSelection('heph-railjack') : null));
  const head = parts.splice(0);   // stays over both pages
  const put = (gid, i, v) => { S.build[gid] = S.build[gid].map((s, j) => (j === i ? v : s)); if (!v) S.open = null; railjackForgeKeep(); railjackForgeRedraw(); };
  // Drag and drop as on the other benches (s57, the game's upgrade screen): a mod from the tray under the Plexus onto a
  // slot of its own group, between slots of one group to move or swap, back onto the tray to come off. A click on a slot
  // still opens it, for its rank.
  const keys = P.LAYOUT.flatMap(g => S.build[g.id].map((_, i) => g.id + ':' + i));
  const at = k => { const [gid, i] = k.split(':'); return { gid, i: Number(i) }; };
  const rule = { keys,
    get: k => { const p = at(k); return S.build[p.gid][p.i] || null; },
    set: (k, v) => { const p = at(k); S.build[p.gid] = S.build[p.gid].map((s, j) => (j === p.i ? v : s)); },
    fits: (k, s) => { const m = byId.get(s.id), p = at(k); return !!m && P.slotFits(m, p.gid, p.i); },
    make: id => { const m = byId.get(id); return m ? { id: m.uniqueName, rank: P.maxRank(m) } : null; } };
  const dropOn = (to, what) => { if (PantheonBlocks.dropIntoSlots(to, what, rule)) { S.open = null; S.touched = true; railjackForgeKeep(); railjackForgeRedraw(); } };
  // Laid out as the game's Plexus screen (s57, seen in the running game): three tabs over the slots, Integrated (the
  // aura slot on the left of the eight Integrated slots, in two rows of four), Battle and Tactical (three slots in a
  // row each), each tab with its filled slots out of its total; the tray under them offers that tab's mods only.
  const TABS = [{ id: 'integrated', label: 'Integrated', groups: ['aura', 'integrated'] }, { id: 'battle', label: 'Battle', groups: ['battle'] }, { id: 'tactical', label: 'Tactical', groups: ['tactical'] }];
  const tab = TABS.find(x => x.id === S.tab) || TABS[0];
  const groupOfId = id => P.LAYOUT.find(g => g.id === id);
  const slotNode = (g, i) => {
    const s = S.build[g.id][i], m = s && byId.get(s.id), key = g.id + ':' + i;
    let inner;
    try { inner = m ? modCard(m, s.rank, { compact: true, width: 118 }) : el('span', { class: 'lo-mod-hole' }); } catch (e) { inner = el('span', { class: 'lo-mod-text' }, m ? m.name : ''); }
    const slot = el('button', { class: 'comp-slot' + (S.open === key ? ' sel' : ''), type: 'button', 'data-plexus-slot': key, 'aria-label': g.label + ' slot ' + (i + 1) + (m ? ': ' + m.name : ', empty'),
      onclick: () => { S.open = S.open === key ? null : key; S.query = ''; railjackForgeRedraw(); } }, inner);
    if (m) { modGrows(slot, m, s.rank); dragSource(slot, () => ({ slot: key, name: m.name, mod: m, rank: s.rank })); }
    dropTarget(slot, { cls: 'bg-drop-ok', accept: what => { const v = what.slot != null ? rule.get(what.slot) : what.item != null ? rule.make(what.item) : null; return what.slot !== key && !!v && rule.fits(key, v); }, drop: what => dropOn(key, what) });
    // A Battle or Tactical slot wears its type's mark over it, as in the game: Defensive, Offensive, Super.
    const kind = (g.id === 'battle' || g.id === 'tactical') ? P.KINDS[i] : '';
    if (kind) return el('div', { class: 'plexus-slot' }, el('span', { class: 'plexus-kind plexus-kind-' + kind, role: 'img', 'aria-label': kind }), slot);
    return slot;
  };
  parts.push(el('div', { class: 'plexus-tabs', role: 'group', 'aria-label': 'Plexus slots' }, ...TABS.map(x => {
    const n = x.groups.reduce((a, gid) => a + S.build[gid].filter(Boolean).length, 0), of = x.groups.reduce((a, gid) => a + groupOfId(gid).count, 0);
    return el('button', { class: 'plexus-tab' + (x.id === tab.id ? ' on' : ''), type: 'button', 'aria-pressed': String(x.id === tab.id), 'data-plexus-tab': x.id,
      onclick: () => { if (S.tab !== x.id) { S.tab = x.id; S.open = null; railjackForgeRedraw(); } } }, el('b', {}, x.label), el('span', {}, n + '/' + of));
  })));
  if (tab.id === 'integrated') {
    const aura = groupOfId('aura'), integ = groupOfId('integrated');
    parts.push(el('div', { class: 'plexus-integrated' }, el('div', { class: 'plexus-aura' }, slotNode(aura, 0), el('span', { class: 'dim' }, 'Aura')),
      el('div', { class: 'lo-mods comp-mods plexus-grid' }, ...S.build.integrated.map((_, i) => slotNode(integ, i)))));
  } else {
    const g = groupOfId(tab.id);
    parts.push(el('div', { class: 'lo-mods comp-mods plexus-row' }, ...S.build[g.id].map((_, i) => slotNode(g, i))));
  }
  if (S.open && tab.groups.includes(S.open.split(':')[0])) {
    const g = groupOfId(S.open.split(':')[0]), i = Number(S.open.split(':')[1]), cur = S.build[g.id][i], curMod = cur && byId.get(cur.id);
    const used = new Set(P.LAYOUT.flatMap(x => S.build[x.id]).filter(s => s && s !== cur).map(s => s.id));
    const fits = all.filter(m => P.slotFits(m, g.id, i) && !used.has(m.uniqueName)).sort((a, b) => a.name.localeCompare(b.name));
    const search = el('input', { class: 'field', type: 'search', placeholder: 'Type a mod name', 'aria-label': 'Find a mod for ' + g.label + ' slot ' + (i + 1), value: S.query });
    const found = el('div', { class: 'lo-pick-list' });
    const draw = () => { const q = search.value.trim().toLowerCase();
      const rows = fits.filter(m => !q || m.name.toLowerCase().includes(q)).slice(0, 60).map(m => el('button', { class: 'lo-pick no-names', type: 'button', onclick: () => put(g.id, i, { id: m.uniqueName, rank: P.maxRank(m) }) },
        itemPicture(m.uniqueName, 's', ''), el('span', {}, el('b', {}, m.name), el('span', { class: 'dim' }, ' ' + P.linesAt(m, P.maxRank(m)).join(' ').slice(0, 120)))));
      found.replaceChildren(...(rows.length ? rows : [el('p', { class: 'dim' }, 'No ' + g.label.toLowerCase() + ' mod by that name.')])); };
    search.addEventListener('input', () => { S.query = search.value; draw(); });
    draw();
    const rankBox = curMod ? el('input', { class: 'field field-small', type: 'number', min: '0', max: String(P.maxRank(curMod)), 'aria-label': 'Rank of ' + curMod.name, value: String(cur.rank) }) : null;
    if (rankBox) rankBox.addEventListener('change', () => put(g.id, i, { id: cur.id, rank: Math.max(0, Math.min(P.maxRank(curMod), Number(rankBox.value) || 0)) }));
    parts.push(el('div', { class: 'lo-side comp-editor' }, el('h3', {}, g.label + ' slot ' + (i + 1) + (curMod ? ': ' + curMod.name : '')),
      curMod ? el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Rank'), rankBox, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => put(g.id, i, null) }, 'Take it out')) : null,
      el('div', { class: 'row-actions' }, search, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { S.open = null; railjackForgeRedraw(); } }, 'Close')), found));
  }
  const usedIds = new Set(P.LAYOUT.flatMap(g => S.build[g.id]).filter(Boolean).map(s => s.id));
  parts.push(modTray({ label: tab.label + ' mods', items: all.filter(m => tab.groups.includes(P.groupOf(m))).sort((a, b) => a.name.localeCompare(b.name)).map(m => ({ id: m.uniqueName, name: m.name, item: m, rank: P.maxRank(m), mark: P.kindOf(m) ? 'plexus-kind plexus-kind-' + P.kindOf(m) : '', markText: P.kindOf(m) })), taken: usedIds,
    query: { get: () => S.trayQuery || '', set: v => { S.trayQuery = v; } }, removable: k => keys.includes(k),
    onPick: id => { const m = byId.get(id), k = m && keys.find(x => !rule.get(x) && P.slotFits(m, at(x).gid, at(x).i)); if (k) dropOn(k, { item: id }); },
    onRemove: k => dropOn(null, { remove: k }),
    onRemoveAll: () => { const bare = P.empty(); for (const g of tab.groups) S.build[g] = bare[g]; S.open = null; S.touched = true; railjackForgeKeep(); railjackForgeRedraw(); } }));
  if (fitted) {
    if (r.totals.length) parts.push(el('h3', {}, 'What the Integrated mods and the aura add up to'), el('div', { class: 'comp-cards', 'data-plexus-totals': String(r.totals.length) }, ...r.totals.map(t => el('div', { class: 'card' }, el('h2', {}, t.what), el('div', { class: 'value' }, (t.percent > 0 ? '+' : '') + t.percent + '%')))));
    parts.push(plainDetails('railjack.lines', 'Every mod in its own words (' + r.lines.length + PantheonFormat.word(r.lines.length, ' line)', ' lines)'), el('ul', { class: 'lo-extra' }, ...r.lines.map(l => el('li', {}, el('b', {}, l.mod + ': '), l.text)))));
    parts.push(el('p', { class: 'dim' }, 'The mods take ' + r.drain + ' capacity before slot polarities' + (r.auraGives ? ', and the aura gives ' + r.auraGives + ' back (twice that on a matching slot)' : '') + '. Pantheon does not know your Plexus\'s polarities, so it does not say whether they fit.'));
  } else parts.push(el('p', { class: 'dim' }, 'Drag a mod from the tray onto a slot of its kind, or click a slot to choose a mod for it.'));
  let ship = null;
  try { const shipBox = railjackShipSection(fitted ? r.lines.filter(l => l.group === 'integrated' || l.group === 'aura').map(l => l.text) : []); if (shipBox) ship = shipBox; } catch (e) { ship = el('p', { class: 'dim' }, 'The ship\'s numbers could not be worked out (' + ((e && e.message) || e) + ').'); }
  const how = plainDetails('railjack.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'The mods are the game\'s own list of Railjack mods. A Battle mod goes in a Battle slot, a Tactical mod in a Tactical slot, a mod named "... Matrix" in the aura slot and the rest in the Integrated slots. The number of slots (one, eight, three, three) is the game\'s layout as the WARFRAME Wiki describes it; it is not in the game data.'),
    el('p', { class: 'dim' }, 'The cards add up lines of the same wording ("+N% Turret Damage") across the Integrated mods and the aura. Lines worded otherwise, and every Battle and Tactical mod, stay in their own words.'),
    el('p', { class: 'dim' }, 'Your Railjack (its own page) adds the ship\'s own parts and guns from the WARFRAME Wiki\'s tables, with your account\'s rolls. The reactor gives the Battle mods their strength, duration and range; the Gunnery Intrinsic changes the turrets\' heat. Not here: crew, the other Intrinsics, the Mk III parts\' unique traits (in words on the wiki), status effects in the guns\' numbers. Mímir\'s ability view works out the Battle abilities with your reactor. The Plexus build and the ship\'s picks are kept with your saved builds.'));
  // (2026-12-25, asked: "each section should be a separate page") The Plexus and the ship each on a page.
  if (!ship) return wrap([...head, ...parts, how]);
  return wrap([...head, subTabs('hephaestus.railjack', [{ id: 'plexus', label: 'Plexus', draw: () => parts }, { id: 'ship', label: 'Your Railjack', draw: () => [ship] }]), how]);
}
// ---- (s57) The ship itself: its parts and guns -----------------------------------------------------------------------
// Each part and gun seat starts as your ship has it (the account: the fitted parts with their rolls, the guns in their
// seats with their innate bonus) and can be set to any House and Mk (taken at the top of its range). The numbers are
// PantheonRailship's over the wiki's tables (app/data/wiki/railjack.json), with the Plexus above counted.
const railjackShip = { pick: {}, touched: false };   // part or seat -> '' (yours) | 'House|Mk' (a part) | DE path (a gun); kept with the Plexus (2026-12-19)
// (2026-12-19) Kept one per account (PantheonAccountStorage, and the helper's benches): the Plexus and the ship read
// again for the account switched to.
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { Object.assign(railjackForge, { build: null, open: null, touched: false, helperAsked: false, fromAccount: false }); railjackShip.pick = {}; railjackShip.touched = false; });
const RAILJACK_PARTS = [['shield', 'Shield Array'], ['engines', 'Engines'], ['plating', 'Plating']];
const RAILJACK_SEATS = [['pilot', 'Pilot\'s gun', 'turret'], ['ordnance', 'Ordnance', 'ordnance'], ['port', 'Port turret', 'turret'], ['starboard', 'Starboard turret', 'turret']];
function railjackShipSection(plexusLines) {
  const T = typeof wiki !== 'undefined' && wiki ? wiki.railjack : null, R = typeof PantheonRailship !== 'undefined' ? PantheonRailship : null;
  if (!T || !R) return null;
  const mine = account && account.summary ? account.summary.railjack : null, S = railjackShip.pick;
  const n0 = v => Math.round(v).toLocaleString(PantheonFormat.locale()), n1 = v => (Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale());
  const parts = {}, guns = {}, rows = [];
  const keep = () => { railjackShip.touched = true; railjackForgeKeep(true); railjackForgeRedraw(); };
  // Parts.
  const partChoice = kind => {
    const own = mine && (mine.parts || []).find(p => p.part === kind && p.fitted);
    const sel = el('select', { class: 'field field-small', 'aria-label': 'The Railjack\'s ' + kind, 'data-rj-part': kind });
    sel.append(el('option', { value: '' }, own ? 'Yours: ' + own.house + ' ' + own.mark : mine && mine.hasShip ? 'Yours: none fitted (the bare ship)' : 'The bare ship (Sigma)'));
    for (const mark of ['Mk III', 'Mk II', 'Mk I']) for (const house of ['Zetki', 'Vidar', 'Lavan', 'Sigma']) if (((T.parts[kind] || {})[mark] || {})[house]) sel.append(el('option', { value: house + '|' + mark }, house + ' ' + mark + ' (at its most)'));
    sel.value = S[kind] || '';
    sel.addEventListener('change', () => { S[kind] = sel.value; keep(); });
    if (S[kind]) { const [house, mark] = S[kind].split('|'); parts[kind] = { house, mark, rolls: {} }; } else if (own) parts[kind] = own;
    return sel;
  };
  // Guns.
  const gunChoice = (seat, kind) => {
    const fittedSeat = mine && mine.seats ? mine.seats[seat] : null, ownGun = fittedSeat ? (mine.guns || []).find(g => g.id && g.id === fittedSeat.id) || { type: fittedSeat.type, innate: null } : null;
    const rec = ownGun && T.guns[ownGun.type];
    const sel = el('select', { class: 'field field-small', 'aria-label': 'Gun: ' + seat, 'data-rj-seat': seat });
    sel.append(el('option', { value: '' }, ownGun ? 'Yours: ' + (rec ? rec.name : ownGun.type.split('/').pop()) : 'None'));
    Object.entries(T.guns).filter(([, g]) => g.kind === kind).sort((a, b) => a[1].name.localeCompare(b[1].name)).forEach(([path, g]) => sel.append(el('option', { value: path }, g.name)));
    sel.value = S[seat] || '';
    sel.addEventListener('change', () => { S[seat] = sel.value; keep(); });
    if (S[seat]) guns[seat] = { type: S[seat], innate: null }; else if (ownGun) guns[seat] = ownGun;
    return sel;
  };
  const partSels = RAILJACK_PARTS.map(([k, label]) => el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, label + ' '), partChoice(k)));
  const gunSels = RAILJACK_SEATS.map(([k, label, kind]) => el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, label + ' '), gunChoice(k, kind)));
  // (s59, roadmap [24]) The reactor (its battle stats, as Mímir works them out), the Gunnery Intrinsic (turret heat) and
  // an enemy to shoot at.
  const intr = name => { const x = account && account.summary && Array.isArray(account.summary.intrinsics) ? account.summary.intrinsics.find(i => i.name === name) : null; return x ? Number(x.rank) || 0 : null; };
  const RT = wiki.abilities && wiki.abilities.railjack && wiki.abilities.railjack.reactors ? wiki.abilities.railjack.reactors : null;
  let reactorSel = null, reactor = null;
  if (RT && typeof PantheonAbilities !== 'undefined') {
    const own = mine && mine.fitted ? mine.fitted : null;
    reactorSel = el('select', { class: 'field field-small', 'aria-label': 'The Railjack\'s reactor', 'data-rj-part': 'reactor' });
    reactorSel.append(el('option', { value: '' }, own ? 'Yours: ' + own.house + ' ' + own.mark : 'The bare ship (Sigma)'));
    for (const mark of ['Mk III', 'Mk II', 'Mk I']) for (const house of ['Zetki', 'Vidar', 'Lavan', 'Sigma']) if ((RT[mark] || {})[house]) reactorSel.append(el('option', { value: house + '|' + mark }, house + ' ' + mark + ' (at its most)'));
    reactorSel.value = S.reactor || '';
    reactorSel.addEventListener('change', () => { S.reactor = reactorSel.value; keep(); });
    const pickR = S.reactor ? { house: S.reactor.split('|')[0], mark: S.reactor.split('|')[1], roll: 1 } : own || { house: 'Sigma', mark: 'starter' };
    reactor = PantheonAbilities.railjackStats(wiki.abilities, pickR, intr('Railjack Tactical'));
  }
  const gunneryOwn = intr('Railjack Gunnery'), gunnery = S.gunnery != null && S.gunnery !== '' ? Number(S.gunnery) : (gunneryOwn || 0);
  const gunnerySel = el('select', { class: 'field field-small', 'aria-label': 'Gunnery Intrinsic rank', 'data-rj-gunnery': '' },
    el('option', { value: '' }, gunneryOwn != null ? 'Yours: rank ' + gunneryOwn : 'Rank 0 (no account)'), ...Array.from({ length: 11 }, (_, i) => el('option', { value: String(i) }, 'Rank ' + i)));
  gunnerySel.value = S.gunnery != null ? String(S.gunnery) : '';
  gunnerySel.addEventListener('change', () => { S.gunnery = gunnerySel.value; keep(); });
  const foes = wiki.enemies ? R.spaceEnemies(wiki.enemies) : [];
  const foeSel = el('select', { class: 'field field-small', 'aria-label': 'Enemy to shoot at', 'data-rj-enemy': '' }, el('option', { value: '' }, 'None'), ...foes.map(n => el('option', { value: n }, n)));
  foeSel.value = S.enemy && foes.includes(S.enemy) ? S.enemy : '';
  foeSel.addEventListener('change', () => { S.enemy = foeSel.value; S.level = null; keep(); });
  const foeRec = foeSel.value ? wiki.enemies[foeSel.value] : null, foeLevel = S.level != null ? S.level : foeRec ? Number(foeRec.Stats.SpawnLevel) || Number(foeRec.Stats.BaseLevel) || 1 : 1;
  const levelBox = el('input', { class: 'field field-small', type: 'number', min: '1', max: '9999', value: String(foeLevel), 'aria-label': 'Enemy level', 'data-rj-level': '' });
  levelBox.addEventListener('change', () => { S.level = Math.max(1, Math.min(9999, Number(levelBox.value) || 1)); keep(); });
  const target = foeRec && typeof PantheonWeapon !== 'undefined' ? PantheonWeapon.scaleEnemy(foeRec, foeLevel, false) : null;
  const s = R.ship({ table: T, parts, plexusLines, guns, gunnery });
  const card = (name, value, note) => el('div', { class: 'card' }, el('h2', {}, name), el('div', { class: 'value' }, value), note ? el('div', { class: 'dim' }, note) : null);
  const secs = v => (v < 10 ? n1(v) : n0(v)) + ' s';
  const artPath = Object.keys(T.guns).find(k => T.guns[k].kind === 'artillery');
  for (const [seat, label] of RAILJACK_SEATS.concat(s.artillery ? [['artillery', 'Forward artillery']] : [])) {
    const g = seat === 'artillery' ? s.artillery : s.guns[seat]; if (!g) continue;
    const reloads = g.fire && g.fire.way === 'reload', rec = T.guns[seat === 'artillery' ? artPath : (guns[seat] || {}).type];
    const kept = g.sustainedDps == null || seat === 'artillery' ? '—' : n0(g.sustainedDps) + (reloads ? ' (reloads ' + n1(g.fire.downtime) + ' s)' : g.fire && g.fire.way === 'overheat' ? ' (fired to overheating)' : '');
    const v = target ? R.versusEnemy(g, rec, target, wiki.damage, PantheonWeapon) : null;
    rows.push(el('tr', {}, el('td', {}, label), el('td', {}, g.name + (g.bonus ? ' (' + g.bonus + ')' : '')), el('td', {}, n0(g.perShot)), el('td', {}, Math.round(g.critChance * 1000) / 10 + '% x' + (Math.round(g.critMult * 100) / 100)), el('td', {}, n1(g.fireRate)),
      el('td', { 'data-rj-dps': seat }, reloads ? '—' : n0(g.dps)), el('td', { 'data-rj-kept': seat }, kept),
      el('td', {}, g.heatShots != null ? String(g.heatShots) : g.munitions != null ? g.munitions + ' Munitions' : g.charges != null ? g.charges + ' Dome Charges' : '—'),
      target ? el('td', { 'data-rj-ttk': seat }, v ? secs(v.ttk) + (v.sustained ? ' (kept up)' : '') : '—') : null));
  }
  const counted = Object.entries(s.counted).map(([k, v]) => '+' + Math.round(v * 1000) / 10 + '% ' + ({ hull: 'hull', armor: 'armour', shield: 'shields', recharge: 'shield recharge', speed: 'speed', boost: 'boost', turretDamage: 'turret damage', turretCrit: 'turret critical chance', turretCritDamage: 'turret critical damage', ordnanceDamage: 'ordnance damage' }[k] || k));
  return el('section', { class: 'section', 'data-railjack-ship': '' }, el('h2', {}, 'Your Railjack'),
    el('p', { class: 'dim' }, mine && mine.hasShip ? 'As your ship has it, from your account (the parts\' and guns\' own rolls). Change a part or a gun to see another.' : 'No Railjack read from an account: the bare ship. Pick parts and guns to see what they make.'),
    el('div', { class: 'row-actions rj-picks' }, ...partSels, reactorSel ? el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, 'Reactor '), reactorSel) : null), el('div', { class: 'comp-cards', 'data-rj-hull': String(Math.round(s.hull)) },
      card('Hull', n0(s.hull)), card('Armour', n0(s.armor)), card('Shields', n0(s.shield), n1(s.recharge) + '% a second after ' + n1(s.delay) + ' s'), card('Speed', n0(s.speed) + ' m/s', 'x' + (Math.round(s.boost * 100) / 100) + ' boost: ' + n0(s.boostSpeed) + ' m/s'),
      reactor ? el('div', { class: 'card', 'data-rj-reactor': String(Math.round(reactor.reactor.strength)) }, el('h2', {}, 'Reactor'), el('div', { class: 'value' }, '+' + n1(reactor.reactor.strength) + '% strength'),
        el('div', { class: 'dim' }, '+' + n1(reactor.reactor.duration) + '% duration, +' + n1(reactor.reactor.range) + '% range for the Battle mods' + (reactor.tactical ? '; they cost ' + reactor.costCut + '% less (Tactical rank ' + reactor.tacticalRank + ')' : ''))) : null),
    el('h3', {}, 'Guns'), el('div', { class: 'row-actions rj-picks' }, ...gunSels),
    el('div', { class: 'row-actions rj-picks' }, el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, 'Gunnery Intrinsic '), gunnerySel),
      el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, 'Shoot at '), foeSel), foeRec ? el('label', { class: 'rj-pick' }, el('span', { class: 'dim' }, 'level '), levelBox) : null),
    target ? el('p', { class: 'dim', 'data-rj-target': '' }, 'A level ' + foeLevel + ' ' + foeSel.value + ': ' + n0(target.health) + ' health' + (target.shield ? ', ' + n0(target.shield) + ' shields' : '') + ', ' + n0(target.armor) + ' armour (' + target.faction + ').') : null,
    rows.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Seat'), el('th', {}, 'Gun'), el('th', {}, 'Damage a shot'), el('th', {}, 'Critical'), el('th', {}, 'Shots a second'), el('th', {}, 'Damage a second'), el('th', {}, 'Kept up a second'), el('th', {}, 'Shots before it overheats'), target ? el('th', {}, 'Time to kill') : null), ...rows)) : el('p', { class: 'dim' }, 'No guns fitted.'),
    el('p', { class: 'dim' }, (counted.length ? 'Counted from the Plexus: ' + counted.join(', ') + '. ' : '') + 'Damage a second averages critical hits and leaves out status effects and enemies\' armour and shields. Hull, armour and shields are the part\'s value (its roll within the wiki\'s range for its House and Mk) with the Plexus on top; speed is (150 + the Engines\' bonus) x the Plexus, as the wiki\'s Engines page gives it. A gun recovered at Mk II or above carries an innate bonus of 30-60% to damage or fire rate, placed by its roll. Numbers from the WARFRAME Wiki\'s Shield Array, Engines, Plating and Reactor pages and its Railjack weapons table.'),
    el('p', { class: 'dim' }, 'Kept up a second counts the heat (the wiki\'s Railjack/Armaments page): each shot heats the turret, which cools 500 a second only while it is not firing and overheats at 1,000 for 3 s (1.5 s from Gunnery rank 7; heat 20% less from rank 6; from rank 9 a reload cools it at once). Pantheon takes the better of stopping short of overheating or firing until it overheats. Ordnance fires its magazine and reloads. Time to kill uses the enemy\'s level as the wiki\'s enemy table scales any enemy, its weaknesses and armour as for a Warframe\'s gun; whether Railjack enemies scale the same way is not known.'));
}

if (typeof clearPlace === 'function') clearPlace({
  id: 'heph-railjack', page: 'hephaestus', label: 'Hephaestus: the mods on the Railjack tab',
  picked: () => !!(railjackForge.build && PantheonPlexus.LAYOUT.some(g => railjackForge.build[g.id].some(Boolean))),
  clear: railjackForgeClear,
  pick: async () => { if (!railjackForge.build) railjackForge.build = PantheonPlexus.empty(); const m = railjackMods().find(x => PantheonPlexus.groupOf(x) === 'integrated'); if (m) railjackForge.build.integrated[0] = { id: m.uniqueName, rank: PantheonPlexus.maxRank(m) }; railjackForge.touched = true; forgeOpenTab = 'railjack'; const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus'); }
});
