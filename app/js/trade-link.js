// Mitra's Trade tab: my trade list (what I have spare) and the link with one friend (2026-12-25, the owner: "It needs to
// be on surplus ... I have XYZ items that are surplus and I'm willing to trade these. And then players who link can see
// what I'm willing to trade or give away"). engine/social-link.js holds the rules and says what a list may hold.
//
// What it does: works out what is spare from the account read on this PC, lets the player mark it (many at once), and
// links with a friend once both have said yes. Then it shows what I can spare that they need, and the other way round.
// What it keeps: the marks in this browser, per account; the links in social.me.link; a friend's list with their other
// parts (help.js's store). What it sends: sealed mail to that one friend, only on a change (linkTick). Nothing without a
// yes from both, and only what the player marked and saved.
// Ending a link, removing or blocking the friend, or "Forget me" deletes their list here and asks their Pantheon to
// delete mine. The trade itself is made by the players in Warframe: Pantheon only gives a line to copy.
'use strict';

// ---------- what is spare ----------
const TRADE_KEY = 'pantheon.tradeList', TRADE_SHOWN = 60;
const trade = { kept: null, draft: null, memo: null, sets: null, setsOf: null, asked: false, view: { kind: '', show: 'new', words: '', all: false, open: false }, message: '' };
const linkState = { busy: false, soon: new Set(), open: '', message: '' };
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { trade.kept = trade.draft = trade.memo = null; });

function tradeKept() {
  if (!trade.kept) {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(TRADE_KEY)) || 'null'); } catch (e) { /* none */ }
    trade.kept = { marks: PantheonLink.cleanMarks(v && v.marks), keep: PantheonLink.cleanKeep(v && v.keep) };
  }
  return trade.kept;
}
// The list as it is being changed on the page; nobody gets it before "Save".
const tradeDraft = () => trade.draft || (trade.draft = JSON.parse(JSON.stringify(tradeKept())));
const tradeChanged = () => !!trade.draft && JSON.stringify(trade.draft) !== JSON.stringify(tradeKept());
function tradeSave() {
  const v = { marks: PantheonLink.cleanMarks(tradeDraft().marks), keep: PantheonLink.cleanKeep(tradeDraft().keep) };
  localStorage.setItem(PantheonAccountStorage.name(TRADE_KEY), JSON.stringify(v));   // a full storage throws: the page says so
  trade.kept = v; trade.draft = null;
  linkSoonAll();
}

// How many of a Prime part one set takes (two barrels, say), from the recipes.
function tradeSetNeed(id) {
  if (trade.setsOf !== gameFiles) {
    trade.sets = new Map(); trade.setsOf = gameFiles;
    for (const r of (gameFiles && gameFiles.ExportRecipes && gameFiles.ExportRecipes.ExportRecipes) || []) {
      for (const g of (r && r.ingredients) || []) if (g && g.ItemType) trade.sets.set(PantheonCodex.idOf(g.ItemType), Math.max(trade.sets.get(PantheonCodex.idOf(g.ItemType)) || 1, Number(g.ItemCount) || 1));
    }
  }
  return trade.sets.get(PantheonCodex.idOf(id)) || 1;
}
const tradeMastered = () => new Set(((account && account.arsenal) || []).filter(a => a.mastered).map(a => a.name));
// Everything held that can be traded, as surplusOf() takes it. null until the account, the game data and the goals are
// read: without the goals, a thing a goal needs would count as spare.
// Kept while what it is made from is the same; the plan and the rows are not worked out again every minute.
function tradeRows() {
  if (typeof account === 'undefined' || !account || typeof catalogueById === 'undefined' || !catalogueById) return null;
  const flags = helpTradeFlags(), of = [account, catalogueById, gameFiles, ganeshaGoals, flags], m = trade.memo;
  if (m && of.every((x, i) => x === m.of[i])) return m.rows;
  if (ganeshaGoals && !goalsRead()) return null;   // they could not be read; ganesha.js asks again
  if (!ganeshaGoals) { if (!trade.asked) { trade.asked = true; loadGaneshaGoals().then(linkSoonRedraw, () => null).finally(() => { trade.asked = false; }); } return null; }
  const plan = helpGoalsPlan();
  if (!plan) return null;
  const use = helpGoalsUse(plan), mastered = tradeMastered(), rows = [], seen = new Map();
  const add = (e, more) => {
    if (!e || !e.type) return;
    const id = PantheonCodex.idOf(e.type), had = seen.get(id), n = Number(e.count != null ? e.count : e.copies) || 0;
    if (had) { had.held += n; return; }
    const name = helpNameOf(id);
    if (!name || !helpTradable(id, name)) return;
    const row = { id, name, held: n, use: use.get(id) || use.get(e.type) || 0 }, set = PantheonRelics.setOf(name);
    if (set) Object.assign(row, { setNeed: tradeSetNeed(id), mastered: mastered.has(set) });
    seen.set(id, Object.assign(row, more));
    rows.push(row);
  };
  for (const k of ['resources', 'blueprints', 'consumables', 'ayatans']) for (const e of account[k] || []) add(e);
  for (const e of account.mods || []) {
    const row = e && catalogueById.get(PantheonCodex.idOf(e.type));
    add(e, { groups: e.groups, top: e.kind === 'Arcane' && row && row.entry ? PantheonBlocks.maxRank(row.entry) : 0 });
  }
  trade.memo = { of, rows, plan };
  return rows;
}
// (2026-12-25) Settings > Things to keep holds here too: what it names is no spare, so no friend, board or match sees it,
// also when it was marked earlier (the mark stays, and counts again once the name is taken off that list).
const tradeKeepNames = () => (typeof userSettings !== 'undefined' && userSettings && userSettings.keep) || [];
const tradeKeptName = name => PantheonGuard.keepCovers(name, tradeKeepNames());
function tradeSpares(keep) { const rows = tradeRows(); return rows ? PantheonLink.surplusOf(rows, keep) : null; }
const tradeSurplus = keep => { const s = tradeSpares(keep); return s ? s.filter(x => !tradeKeptName(x.name)) : null; };
// What friends may get: the saved marks. kinds: only these, or null for all. null until the account is read.
function tradeOffer(kinds) { const s = tradeSurplus(tradeKept().keep); return s ? PantheonLink.offerOf(s, tradeKept().marks, kinds) : null; }
function tradeNeeds() {
  if (!tradeRows()) return null;
  const plan = trade.memo.plan, wish = PantheonHelpTrades.wishMine(helpWish().typed, [], () => false, 0).items.map(x => ({ id: helpIdOfName(x.item), n: x.n }));
  return PantheonLink.needsOf(plan && plan.goals, wish, id => helpTradable(id, helpNameOf(id)));
}
// Which of a friend's offered things I own none of (a part of a Prime item I have mastered is not missed).
function tradeLacks(offer) {
  const mastered = tradeMastered();
  return (offer || []).filter(o => !PantheonProgress.ownedCount(account, o.i) && !mastered.has(PantheonRelics.setOf(helpNameOf(o.i)))).map(o => o.i);
}
const tradeReadAt = () => { const m = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null; return m ? Number(m.sourceTime) || Number(m.importedAt) || 0 : 0; };
const tradeAcct = () => { const m = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null; return (m && m.key) || ''; };

// ---------- the link ----------
const linkAll = () => (social.me && social.me.link) || {};
const linkOf = fid => PantheonLink.get(linkAll(), fid);
const linkAsks = () => (social.state === 'ready' && social.me ? socialFriends().filter(c => (linkOf(c.id) || {}).state === 'asking') : []);
async function linkKeep(links) {
  if (links === linkAll()) return;
  social.me = Object.assign({}, social.me, { link: links });
  await socialSaveMe();
}
// A friend's list on this PC: { t, id, data }. Gone after 14 days without word from them.
function linkTheirs(fid) {
  const v = (helpFriendsStore()[fid] || {}).link, l = linkOf(fid);
  return v && l && l.state === 'on' && l.ids.includes(v.id) && Date.now() - v.t < PantheonLink.KEEP_MS ? v : null;
}
function linkDrop(fid) {
  const f = helpFriendsStore()[fid];
  if (f && f.link) { delete f.link; helpKeep(); }
}
async function linkMail(fid, items) {
  const c = PantheonContacts.find(social.contacts, fid);
  if (!c || c.state !== 'friend' || !c.card) throw new Error('They are not your friend any more.');
  const envs = [];
  for (const [kind, data, ms] of items) envs.push(await requestsSeal(kind, data, c.card, Date.now() + ms, true));
  await socialPost('/api/social/out', envs);
  if (relayOn()) relaySync(false).catch(() => null);
}
const linkNewId = () => PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16)));
function linkMayStart() {
  if (!relayOn()) throw new Error('Connect to the relay first (the You tab): the link goes through it.');
  if (!tradeAcct()) throw new Error('Load your account in Inventory first.');
}
async function linkAsk(fid, kinds) {
  linkMayStart();
  if (PantheonLink.count(linkAll()) >= PantheonLink.LINKS_MAX) throw new Error('You can have ' + PantheonLink.LINKS_MAX + ' links at once. End one first.');
  const id = linkNewId();
  await linkMail(fid, [['link.ask', { id }, PantheonLink.ASK_MS]]);
  await linkKeep(PantheonLink.ask(linkAll(), fid, id, kinds, tradeAcct(), Date.now()));
}
async function linkAgree(fid, kinds) {
  linkMayStart();
  const l = linkOf(fid);
  if (!l || l.state !== 'asking') throw new Error('Their question is not there any more.');
  await linkMail(fid, [['link.ok', { id: l.ids[0] }, PantheonLink.ASK_MS]]);
  await linkKeep(PantheonLink.agree(linkAll(), fid, kinds, tradeAcct(), Date.now()));
  linkRun();
}
async function linkSetKinds(fid, kinds) {
  const l = linkOf(fid);
  if (!l || l.state !== 'on') return;
  await linkKeep(Object.assign({}, linkAll(), { [fid]: Object.assign({}, l, { kinds: PantheonLink.cleanKinds(kinds) }) }));
  linkState.soon.add(fid); linkRun();
}
// Ends a link (or says no to their question, or takes mine back): their list goes from here first, then they are told.
// An end that cannot be written leaves the link in place, so the player sees that it did not work.
async function linkEnd(fid) {
  const l = linkOf(fid);
  if (!l) return;
  linkDrop(fid);
  if (PantheonLink.live(l)) await linkMail(fid, l.ids.map(id => ['link.end', { id }, PantheonLink.ASK_MS]));
  await linkKeep(PantheonLink.end(linkAll(), fid));
}

HELP_SEALED['link.ask'] = async r => {
  const x = PantheonLink.onAsk(linkAll(), r.from, r.data.id, Date.now());
  if (x.drop) linkDrop(r.from);
  await linkKeep(x.links);
  linkSoonRedraw();
  return false;
};
HELP_SEALED['link.ok'] = async r => { await linkKeep(PantheonLink.onOk(linkAll(), r.from, r.data.id, Date.now())); linkSoonRedraw(); return false; };
HELP_SEALED['link.end'] = async r => {
  const x = PantheonLink.onEnd(linkAll(), r.from, r.data.id, Date.now());
  if (x.drop) linkDrop(r.from);
  await linkKeep(x.links);
  linkSoonRedraw();
  return false;
};
HELP_SEALED['link.list'] = async r => {
  if (!PantheonLink.takes(linkAll(), r.from, r.data.id)) return false;
  const data = PantheonLink.clean(r.data, Date.now()), all = helpFriendsStore(), theirs = all[r.from] = all[r.from] || {};
  if (!data || (theirs.link && theirs.link.id === r.data.id && theirs.link.t > r.t)) return false;
  // Their first list may come before their "yes": it is the yes.
  await linkKeep(PantheonLink.onOk(linkAll(), r.from, r.data.id, Date.now()));
  theirs.link = { t: Math.min(Number(r.t) || Date.now(), Date.now()), id: r.data.id, data };
  helpKeep();
  linkState.soon.add(r.from);   // what I own none of is worked out from their list, so mine goes again
  linkSoonRedraw();
  return false;
};
// The page shows it, unless the player is in the middle of something on it.
function linkSoonRedraw() {
  if (typeof document === 'undefined' || !document.querySelector || tradeChanged() || document.querySelector('dialog[open]')) return;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  if (document.querySelector('[data-trade-tab]')) socialRedraw();
}

// What a friend gets now, or null while the account it is for is not the one open.
function linkPayload(fid) {
  const l = linkOf(fid), offer = l && l.state === 'on' && l.acct === tradeAcct() ? tradeOffer(l.kinds) : null;
  if (!offer) return null;
  const theirs = linkTheirs(fid);
  return { id: l.ids.slice().sort()[0], offer, needs: tradeNeeds() || [], lacks: theirs ? tradeLacks(theirs.data.offer) : [], read: tradeReadAt() };
}
// Every minute, and at once after a change of mine: my list to each linked friend whose last one is not right any more.
async function linkTick() {
  if (linkState.busy || !relayOn() || social.state !== 'ready' || !social.me.link) return 0;
  linkState.busy = true;
  let n = 0;
  try {
    const now = Date.now();
    for (const [fid, l] of Object.entries(linkAll())) {
      if (l.state === 'on' && !linkTheirs(fid)) linkDrop(fid);
    }
    await linkKeep(PantheonLink.tidy(linkAll(), id => (PantheonContacts.find(social.contacts, id) || {}).state === 'friend', now));
    for (const fid of Object.keys(linkAll())) {
      const list = linkPayload(fid);
      if (!list) continue;
      // Taken before the send: a change the player makes while it is under way sets it again.
      const hash = helpHash(Object.assign({}, list, { read: 0 })), theirs = linkTheirs(fid), soon = linkState.soon.delete(fid);
      if (!PantheonLink.due(linkOf(fid), hash, now, soon, theirs && theirs.t)) continue;
      try {
        await linkMail(fid, [['link.list', list, PantheonLink.KEEP_MS]]);
        const l = linkOf(fid);
        if (l) await linkKeep(Object.assign({}, linkAll(), { [fid]: Object.assign({}, l, { sent: { h: hash, at: now } }) }));
        n++;
      } catch (e) { if (soon) linkState.soon.add(fid); /* the next look */ }
    }
  } finally { linkState.busy = false; }
  return n;
}
const linkRun = () => linkTick().catch(() => null);
function linkSoonAll() { for (const [fid, l] of Object.entries(linkAll())) if (l.state === 'on') linkState.soon.add(fid); linkRun(); }
if (typeof liveSubscribe === 'function') liveSubscribe('link', 60000, linkRun, { whenHidden: 'pause' });

// A friend removed or blocked: the end is sealed to their card first, as it goes with the removal (as faces.js does).
const linkRemoveLocal = socialRemoveFriend, linkBlockLocal = socialBlock;
async function linkEndQuiet(fid) { try { await linkEnd(fid); } catch (e) { linkDrop(fid); await linkKeep(PantheonLink.end(linkAll(), fid)).catch(() => null); } }
socialRemoveFriend = async function (id) { await linkEndQuiet(id); return linkRemoveLocal(id); };
socialBlock = async function (id) { await linkEndQuiet(id); return linkBlockLocal(id); };
// "Forget me": the ends must be on their way before the relay forgets this PC.
const linkForgetLocal = relayForget;
relayForget = async function () {
  const had = Object.keys(linkAll());
  for (const fid of had) await linkEndQuiet(fid);
  if (had.length) await relaySync(true).catch(() => null);
  return linkForgetLocal();
};

// ---------- the page: my trade list ----------
const tradeNum = n => Number(n || 0).toLocaleString(PantheonFormat.locale());
const tradeKindLabel = id => (PantheonLink.KINDS.find(k => k.id === id) || {}).label || '';
const TRADE_MARKS = [['trade', 'To trade'], ['give', 'Give away'], ['keep', 'Keep']];
// What the saved list holds, in words.
function tradeSummary(offer) {
  if (!offer.length) return 'Your trade list is empty, so nobody sees anything of yours.';
  const give = offer.filter(o => o.g).length;
  return PantheonFormat.plural(offer.length, 'item', 'items') + ' on your trade list: ' + tradeNum(offer.length - give) + ' to trade, ' + tradeNum(give) + ' to give away.';
}
function tradeListSection() {
  const section = el('section', { class: 'section' }), V = trade.view;
  const draw = () => {
    const D = tradeDraft(), all = tradeSurplus(D.keep), q = V.words.trim().toLowerCase();
    const markOf = s => (D.marks[s.id] || {}).m || '';
    const pick = all.filter(s => (!V.kind || s.kind === V.kind) && (!q || s.name.toLowerCase().includes(q))
      && (V.show === 'all' || (V.show === 'new' ? !markOf(s) : V.show === 'listed' ? ['trade', 'give'].includes(markOf(s)) : markOf(s) === 'keep')));
    const status = el('p', { class: 'share-status', role: 'status' }, trade.message);
    const setMark = (list, m) => { for (const s of list) { const had = D.marks[s.id]; if (!m || (had && had.m === m && list.length === 1)) delete D.marks[s.id]; else D.marks[s.id] = Object.assign({}, had, { m }); } trade.message = ''; draw(); };
    const offer = tradeOffer(null), button = (text, on, o) => el('button', Object.assign({ class: 'btn btn-secondary btn-small', type: 'button', onclick: on }, o), text);
    const head = [el('h2', {}, 'Your trade list'), el('p', {}, tradeSummary(offer)),
      el('p', { class: 'dim' }, 'From your inventory read ' + (tradeReadAt() ? PantheonFormat.when(tradeReadAt(), 'short') : 'at an unknown time') + '. Counts follow it. New spares are never added by themselves.')];
    const held = tradeSpares(D.keep).length - all.length;
    if (held) head.push(el('p', { class: 'dim', 'data-trade-kept': String(held) }, PantheonFormat.plural(held, 'spare item is', 'spare items are') + ' left out: your Things to keep list (Settings) names ' + (held === 1 ? 'it.' : 'them.')));
    if (!V.open) {
      section.replaceChildren(...head, el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => { V.open = true; V.show = offer.length ? 'listed' : 'new'; draw(); } },
        offer.length ? 'Change the list' : 'Choose from ' + PantheonFormat.plural(all.length, 'spare item', 'spare items'))), status);
      return;
    }
    const chips = (label, list, now, set) => el('div', { class: 'chip-row', role: 'group', 'aria-label': label }, ...list.map(([id, text]) => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(now === id), onclick: () => { set(id); V.all = false; draw(); } }, text)));
    const n = k => all.filter(k).length;
    const find = el('input', { class: 'field', type: 'search', 'aria-label': 'Find an item', placeholder: 'Find an item', 'data-trade-find': '' });
    find.value = V.words;
    find.addEventListener('input', () => { V.words = find.value; V.all = false; draw(); const f = section.querySelector('[data-trade-find]'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); });
    const shown = V.all ? pick : pick.slice(0, TRADE_SHOWN);
    const table = el('table', { class: 'data trade-table' }, el('tr', {}, el('th', {}, 'Item'), el('th', {}, 'Spare'), el('th', {}, 'Share'), el('th', {}, 'What to do with it')));
    for (const s of shown) {
      const m = D.marks[s.id] || {}, max = el('input', { class: 'field trade-max', type: 'number', min: '1', max: String(s.n), 'aria-label': 'How many of ' + s.name + ' to share at most', value: String(m.max ? Math.min(m.max, s.n) : s.n) });
      if (m.m !== 'trade' && m.m !== 'give') max.disabled = true;
      max.addEventListener('change', () => { const v = Math.floor(Number(max.value) || 0); const x = Object.assign({}, D.marks[s.id]); delete x.max; if (v > 0 && v < s.n) x.max = v; D.marks[s.id] = x; draw(); });
      table.append(el('tr', {}, el('td', {}, itemPicture(s.id, 's', ''), ' ', s.name, s.rank ? el('span', { class: 'dim' }, ' up to rank ' + s.rank) : null),
        el('td', {}, tradeNum(s.n) + ' of ' + tradeNum(s.held)), el('td', {}, max),
        el('td', {}, el('div', { class: 'chip-row', role: 'group', 'aria-label': s.name }, ...TRADE_MARKS.map(([id, text]) => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(m.m === id), onclick: () => setMark([s], id) }, text))))));
    }
    const keepRow = el('div', { class: 'trade-keeps' }, ...PantheonLink.KINDS.map(k => {
      const i = el('input', { class: 'field trade-max', type: 'number', min: '0', max: '999', value: String(D.keep[k.id]) });
      i.addEventListener('change', () => { D.keep = PantheonLink.cleanKeep(Object.assign({}, D.keep, { [k.id]: i.value })); draw(); });
      return el('label', {}, i, el('span', {}, { prime: 'whole sets of a Prime item you have mastered', mods: 'copies of each mod', arcanes: 'full sets of each arcane', relics: 'of each relic', other: 'of each other thing' }[k.id]));
    }));
    const save = el('button', { class: 'btn btn-main', type: 'button' }, 'Save and share this list');
    save.disabled = !tradeChanged();
    save.onclick = () => {
      try {
        tradeSave();
        const to = Object.values(linkAll()).filter(l => l.state === 'on').length;
        trade.message = 'Saved. ' + (to ? PantheonFormat.plural(to, 'linked friend gets', 'linked friends get') + ' the kinds you share with them.' : 'Nobody sees it until you link with a friend below.');
        V.open = false; socialRedraw();
      } catch (e) { status.textContent = 'Not saved: ' + socialErr(e); }
    };
    section.replaceChildren(...[...head,
      chips('Kind', [['', 'All (' + tradeNum(all.length) + ')']].concat(PantheonLink.KINDS.map(k => [k.id, k.label + ' (' + tradeNum(n(s => s.kind === k.id)) + ')'])), V.kind, id => { V.kind = id; }),
      chips('Which', [['new', 'Not decided'], ['listed', 'On the list'], ['keep', 'Kept'], ['all', 'All']], V.show, id => { V.show = id; }),
      find,
      pick.length ? el('div', { class: 'row-actions' }, el('span', {}, 'All ' + tradeNum(pick.length) + ' of these:'), button('To trade', () => setMark(pick.slice(), 'trade')), button('Give away', () => setMark(pick.slice(), 'give')), button('Keep', () => setMark(pick.slice(), 'keep')), button('Undecided', () => setMark(pick.slice(), '')))
        : el('p', { class: 'dim' }, V.show === 'new' && !q ? 'You have decided on all of these.' : 'Nothing here.'),
      pick.length ? el('div', { class: 'table-wrap' }, table) : null,
      pick.length > shown.length ? el('div', { class: 'row-actions' }, button('Show all ' + tradeNum(pick.length), () => { V.all = true; draw(); })) : null,
      plainDetails('trade-keep', 'What counts as spare', el('p', {}, 'Never counted: what your goals use, mods and arcanes fitted in a build, your best copy of a mod, and one set of a Prime item you have not mastered. Rivens are left out. Pantheon also keeps:'), keepRow),
      el('div', { class: 'row-actions trade-save' }, save, button(tradeChanged() ? 'Drop the changes' : 'Close', () => { trade.draft = null; V.open = false; draw(); }), el('span', { class: 'dim' }, tradeChanged() ? 'Not saved yet. Nobody sees changes before you save.' : '')),
      status].filter(Boolean));
  };
  if (!tradeRows()) {
    section.append(el('h2', {}, 'Your trade list'), typeof accountReadingLine === 'function' && typeof currentAccountMeta === 'function' && currentAccountMeta() && !account ? accountReadingLine() : account ? el('p', { class: 'dim', role: 'status' }, 'Reading your goals and the game data\u2026') : el('p', { class: 'dim' }, 'Load your account in Inventory, and Pantheon shows here what you have spare.'));
    return section;
  }
  draw();
  return section;
}

// ---------- the page: linked friends ----------
function linkKindPicks(now) {
  const boxes = PantheonLink.KINDS.map(k => [k.id, el('input', Object.assign({ type: 'checkbox' }, now.includes(k.id) ? { checked: '' } : {})), k]);
  return { node: el('div', { class: 'share-picks' }, ...boxes.map(([, b, k]) => el('label', { class: 'share-pick' }, b, el('span', {}, k.label, k.holds ? el('span', { class: 'dim' }, k.holds) : null)))), value: () => boxes.filter(b => b[1].checked).map(b => b[0]) };
}
// The question before a link: what they will see. onYes(kinds).
function linkWindow(c, title, okText, onYes, kinds) {
  const w = socialWindow(title, socialRedraw), picks = linkKindPicks(kinds || PantheonLink.KIND_IDS), yes = el('button', { class: 'btn btn-main', type: 'button' }, okText);
  yes.onclick = async () => { yes.disabled = true; try { await onYes(picks.value()); w.close(); } catch (e) { w.status.textContent = socialErr(e); yes.disabled = false; } };
  w.box.append(el('p', {}, 'Once you both say yes, ', el('b', { class: 'no-names' }, c.name), ' sees, and you see of theirs:'),
    el('ul', {}, el('li', {}, 'your trade list: only what you marked to trade or give away, with counts and ranks'), el('li', {}, 'the tradeable parts your goals and wishlist still need, and which goal each is for'),
      el('li', {}, 'which things on their list you own none of'), el('li', {}, 'when your inventory was last read')),
    el('p', {}, 'Never the rest of your inventory. It is sealed: the relay can\'t read it. Either of you can end the link at any time, and both Pantheons then delete the other\'s list. Pantheon can\'t take back what someone has already seen or copied.'),
    el('h3', {}, 'What of your trade list to show'), picks.node,
    el('div', { class: 'row-actions' }, yes, el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Cancel')), w.status);
}
const linkTry = fn => async () => { linkState.message = ''; try { await fn(); } catch (e) { linkState.message = socialErr(e); } socialRedraw(); };
function linkRow(c) {
  const l = linkOf(c.id), state = l ? l.state : '', small = (text, on, main) => el('button', { class: 'btn ' + (main ? 'btn-main' : 'btn-secondary') + ' btn-small', type: 'button', onclick: on }, text);
  const words = { '': 'Not linked', asked: 'You asked. Waiting for their yes.', asking: 'Asks to link trade lists with you.', on: 'Linked', ended: 'They ended the link. Their list is deleted here.' }[state];
  const buttons = state === 'asking' ? [small('See what it shares', () => linkWindow(c, 'Share trade lists with ' + c.name + '?', 'Yes, link us', k => linkAgree(c.id, k)), true), small('No', linkTry(() => linkEnd(c.id)))]
    : state === 'asked' ? [small('Take it back', linkTry(() => linkEnd(c.id)))]
      : state === 'on' ? [small(linkState.open === c.id ? 'Close' : 'See matches', () => { linkState.open = linkState.open === c.id ? '' : c.id; socialRedraw(); }, linkState.open !== c.id),
        small('What they see', () => linkWindow(c, 'What ' + c.name + ' sees', 'Save', k => linkSetKinds(c.id, k), l.kinds)),
        small('End the link', async () => { if (await gameConfirm('End the link with ' + c.name + '? Their list is deleted here, and their Pantheon deletes yours at its next check.', 'END')) await linkTry(() => linkEnd(c.id))(); })]
        : [small('Ask to link', () => linkWindow(c, 'Share trade lists with ' + c.name + '?', 'Ask them', k => linkAsk(c.id, k)))];
  return el('li', { class: 'feed-card' }, el('div', { class: 'feed-head' }, playerFace(c.id, c.name), el('div', {}, el('b', { class: 'no-names' }, c.name || 'A friend'), el('div', { class: 'dim' }, words))),
    el('div', { class: 'row-actions' }, ...buttons), state === 'on' && linkState.open === c.id ? linkMatches(c) : null);
}
function linkSection() {
  const friends = socialFriends().slice().sort((a, b) => { const o = c => ['asking', 'on', 'ended', 'asked', ''].indexOf((linkOf(c.id) || {}).state || ''); return o(a) - o(b) || String(a.name).localeCompare(String(b.name)); });
  return el('section', { class: 'section' }, el('h2', {}, 'Linked friends'),
    el('p', { class: 'dim no-names' }, 'Link with a friend to see what each of you can spare that the other needs. You both have to say yes. Off for everyone until then.'),
    relayOn() ? null : el('p', {}, 'A link goes through the relay. ', el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => feedGo('you') }, 'Connect on the You tab')),
    linkState.message ? el('p', { role: 'status' }, linkState.message) : null,
    friends.length ? el('ul', { class: 'plain feed-list' }, ...friends.map(linkRow)) : el('p', { class: 'dim' }, 'Add a friend on the Friends tab first.'));
}
// A relic's rewards by its id, for a relic that holds a needed part.
const linkRewards = id => helpRewardsOf(helpNameOf(id).replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, ''));
// One side's matches. o: { offering (mine, for them), c, status }.
function linkRows(list, o) {
  const row = x => {
    const name = helpNameOf(x.i), n = x.need;
    const why = n ? (n.via ? 'holds ' + n.via : (o.offering ? 'they need ' : 'you need ') + tradeNum(n.n)) + (n.f ? ' for ' + helpNameOf(n.f) : n.via ? '' : o.offering ? ', on their wishlist' : ', on your wishlist') : x.lack ? (o.offering ? 'they own none' : 'you own none') : '';
    const line = /\s/.test(o.c.name) || !o.c.name ? '' : '/w ' + o.c.name + ' ' + (o.offering ? 'Hi! I have a spare ' + name + ' for you' + (x.g ? ', to give away.' : '. Want to trade?') : 'Hi! Is your spare ' + name + ' still there' + (x.g ? ' to give away?' : ' to trade?'));
    return el('li', { class: 'trade-row' }, itemPicture(x.i, 's', ''), el('span', {}, el('b', {}, name), ' ', tradeNum(x.n) + ' spare' + (x.r ? ', up to rank ' + x.r : ''), why ? el('span', { class: 'dim' }, ' \u00b7 ' + why) : null),
      o.unmarked ? null : el('span', { class: x.g ? 'trade-give' : 'dim' }, x.g ? 'to give away' : 'to trade'),
      o.unmarked ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => o.unmarked(x) }, 'Add to my list') : line ? helpCopyButton(line, 'Copy /w', o.status) : null);
  };
  return el('ul', { class: 'plain trade-rows' }, ...list.map(row));
}
function linkMatches(c) {
  const L = PantheonLink, l = linkOf(c.id), theirs = linkTheirs(c.id), status = el('p', { class: 'share-status', role: 'status' });
  if (l.acct !== tradeAcct()) return el('p', {}, 'This link is for another of your accounts. Open that account in Muninn to see the matches.');
  if (!theirs) return el('p', { class: 'dim' }, 'Their list has not come yet. It comes when their Pantheon next checks the relay. A list goes after 14 days without word from them.');
  const mine = tradeOffer(l.kinds), needs = tradeNeeds();
  if (!mine || !needs) return el('p', { class: 'dim' }, 'Your account is being read.');
  const T = theirs.data, lacks = L.match(T.offer, [], tradeLacks(T.offer), helpNameOf).filter(x => x.lack).map(x => x.i);
  const give = L.match(mine, L.withRelics(mine, T.needs, helpNameOf, linkRewards), T.lacks, helpNameOf);
  const get = L.match(T.offer, L.withRelics(T.offer, needs, helpNameOf, linkRewards), lacks, helpNameOf);
  // Mine that they need and that is spare, but not on my list: only I see this.
  const spare = tradeSurplus(tradeKept().keep), on = new Set(mine.map(x => x.i)), marks = tradeKept().marks;
  const offList = spare.filter(s => !on.has(s.id) && !marks[s.id]).map(s => ({ i: s.id, n: s.n, r: s.rank }));
  const could = L.match(offList, L.withRelics(offList, T.needs, helpNameOf, linkRewards), [], helpNameOf).filter(x => x.need);
  const part = (title, list, none, o) => {
    const top = list.filter(x => x.need), more = list.filter(x => !x.need && x.lack), rest = list.filter(x => !x.need && !x.lack), opt = Object.assign({ c, status }, o);
    return el('div', {}, el('h3', {}, title), top.length ? linkRows(top.slice(0, 200), opt) : el('p', { class: 'dim' }, none),
      more.length ? plainDetails('link-more-' + title, (o.offering ? 'They own none of ' : 'You own none of ') + PantheonFormat.plural(more.length, 'other thing', 'other things'), linkRows(more.slice(0, 500), opt)) : null,
      rest.length ? plainDetails('link-rest-' + title, 'The rest: ' + PantheonFormat.plural(rest.length, 'item', 'items'), linkRows(rest.slice(0, 500), opt)) : null);
  };
  const add = x => { tradeDraft().marks[x.i] = { m: 'trade' }; try { tradeSave(); } catch (e) { status.textContent = 'Not saved: ' + socialErr(e); return; } socialRedraw(); };
  return el('div', { class: 'trade-matches' },
    el('p', { class: 'dim' }, 'Their inventory was read ' + (T.read ? PantheonFormat.when(T.read, 'short') : 'at an unknown time') + ', yours ' + (tradeReadAt() ? PantheonFormat.when(tradeReadAt(), 'short') : 'at an unknown time') + '. Things may have been traded or used since: ask first.'),
    part('You can spare, they need', give, 'Nothing on your list is what they need now.', { offering: true }),
    could.length && !trade.draft ? el('div', {}, el('h3', {}, 'They need it, and it isn\'t on your list'), el('p', { class: 'dim' }, 'Only you see this. Adding one shows it to every linked friend who gets its kind.'), linkRows(could.slice(0, 100), { c, status, offering: true, unmarked: add })) : null,
    part('They can spare, you need', get, 'Nothing on their list is what your goals or wishlist need now.', { offering: false }), status);
}

// ---------- the tab ----------
// Checked on 2026-12-25 against the wiki's Trading and Tradeable Resources pages.
function tradeRules() {
  return plainDetails('trade-rules', 'What Warframe lets you trade',
    el('ul', {}, el('li', {}, 'You both need Mastery Rank 2 and two-factor authentication on your accounts.'),
      el('li', {}, 'Trade at a Trading Post in a dojo or in Maroo\'s Bazaar, up to 6 items each at a time. You have as many trades a day as your Mastery Rank.'),
      el('li', {}, 'Who receives an item pays its credit tax. A new player may be short of credits for a rare one.'),
      el('li', {}, 'Tradeable: most mods, arcanes, relics, Prime parts and blueprints, Ayatan sculptures and stars, Focus and Eidolon Lenses, scenes, and a few resources such as cut gems, Tear Azurite or Necramech parts.'),
      el('li', {}, 'Not tradeable: ordinary resources (Orokin Cells, Neurodes, Kuva, Endo, Forma), Umbral and Flawed mods, Warframes, their built parts, and weapons you have used.')),
    el('p', { class: 'dim' }, 'From the Warframe wiki, read on 25 December 2026. Rivens, fish and whole weapons can be traded in some cases, but Pantheon does not list them. Pantheon never trades for you.'));
}
function tradeTab() {
  const root = el('div', { 'data-trade-tab': '' }, el('p', { class: 'lead' }, 'Turn what you have spare into what a friend needs.'), tradeListSection());
  if (social.state === 'ready' && social.vault && social.ring) root.append(linkSection(), tradeBoardSection());
  else if (social.state === 'unread') socialLoad();
  else if (social.state === 'ready') root.append(el('section', { class: 'section' }, el('h2', {}, 'Linked friends'), el('p', {}, 'Make your identity on the You tab to link with friends. ', el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => feedGo('you') }, 'Go to You'))));
  root.append(tradeRules());
  return [root];
}
