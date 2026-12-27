// Mitra: trades with friends, tradeables against wishlists (social step 3, piece 12; plan 60-social/25 section 4).
// Asked by the lead on 2026-12-20: "12 trades with prices off". Two parts on the Sharing tab, nobody by default (they
// show what a player holds): "Wishlist" (the items typed on the Help tab, and, ticked by default, the tradeable parts my
// goals still miss) and "Tradeables" (what I marked to trade or give away on the Trade tab, trade-link.js; since
// 2026-12-25, before that every spare). On this PC my matches are worked out from every spare (help-goals.js). help.js publishes them when they change. The Help tab matches them with friends' parts; a goal in Ganesha says
// which friends have a spare of a part it misses. Every match ends in a /w line to copy: Pantheon makes no trade, and
// asks no market for prices (prices are off).
'use strict';

HELP_KINDS.add('wishlist');
HELP_KINDS.add('tradeables');
const helpWish = () => Object.assign({ goals: true, typed: '' }, (social.me && social.me.help && social.me.help.wish) || {});
async function helpSetWish(w) {
  social.me = Object.assign({}, social.me, { help: Object.assign({}, social.me.help, { wish: { goals: !!w.goals, typed: String(w.typed || '').slice(0, 8000) } }) });
  await socialSaveMe();
}
function helpWishMine() {
  const w = helpWish(), plan = w.goals ? helpGoalsPlan() : null;
  const parts = plan ? PantheonHelpGoals.mine(plan.goals, helpNameOf, 0).goals.reduce((l, g) => l.concat(g.missing), []) : [];
  return PantheonHelpTrades.wishMine(w.typed, parts, name => helpTradable(helpIdOfName(name), name), Date.now());
}
// What I hold that could be traded, with what my goals use and what is kept; null until the account is read.
function helpTradeablesMine() {
  if (typeof account === 'undefined' || !account) return null;
  const use = helpGoalsUse(helpGoalsPlan()), held = [];
  const add = (id, count, rank) => {
    const name = helpNameOf(id);
    if (!name || !helpTradable(id, name) || /\/Projections\//.test(id)) return;   // relics: the Relics part
    const all = PantheonProgress.ownedCount(account, id), spare = helpSpareOf(id, use);
    held.push({ item: name, id, held: all, use: all - spare, keep: 0, rank });
  };
  const seen = new Set();
  for (const key of ['resources', 'blueprints']) for (const e of account[key] || []) if (e && e.type && !seen.has(e.type)) { seen.add(e.type); add(e.type, e.count); }
  for (const m of account.mods || []) if (m && m.type && !seen.has(m.type)) { seen.add(m.type); add(m.type, m.copies, null); }
  return PantheonHelpTrades.tradeablesMine(held, () => true, Date.now());
}
HELP_MAKERS.wishlist = async () => { const d = helpWishMine(); return d.items.length ? { kind: 'wishlist', data: d } : null; };
// (2026-12-25) Friends get only what the player marked in their trade list (trade-link.js), never every spare. An empty
// list still goes, so what an earlier version sent is taken back.
HELP_MAKERS.tradeables = async () => {
  const offer = typeof tradeOffer === 'function' ? tradeOffer(null) : null;
  return offer ? { kind: 'tradeables', data: { items: PantheonHelpTrades.merge(offer.map(o => Object.assign({ item: helpNameOf(o.i), n: o.n }, o.r ? { rank: o.r } : {}))), updated: Date.now() } } : null;
};
const helpTradeFriends = kind => helpFriendsWith(kind, PantheonHelpTrades.clean);

// A goal in Ganesha: friends with a spare of a part it misses (help-goals.js asks here).
function helpGoalSpares(part) {
  return PantheonHelpTrades.sparesOf(part, helpTradeFriends('tradeables'));
}

// Mitra's Help tab: the wishlist box, then what each side has for the other.
function helpTradesSection() {
  const T = PantheonHelpTrades, status = el('p', { class: 'share-status', role: 'status' }), w = helpWish();
  const wants = helpTradeFriends('wishlist'), spares = helpTradeFriends('tradeables');
  const typed = el('textarea', { class: 'field', rows: '4', 'aria-label': 'Items I want, one per line', placeholder: 'One per line, e.g. Arcane Energize, or 2 x Nikana Prime Hilt' });
  typed.value = w.typed;
  const fromGoals = el('input', Object.assign({ type: 'checkbox' }, w.goals ? { checked: '' } : {}));
  const save = el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => {
    try { await helpSetWish({ goals: fromGoals.checked, typed: typed.value }); status.textContent = 'Saved. Friends who get your wishlist see it after your next check.'; helpPublish('wishlist', true).catch(() => null); } catch (e) { status.textContent = socialErr(e); }
  } }, 'Save my wishlist');
  const mineW = helpWishMine(), mineT = helpTradeablesMine();
  const rows = [];
  for (const f of wants) for (const m of mineT ? T.matches(mineT, f.data) : []) {
    const line = T.whisper(f.name, m.item, true);
    rows.push(el('li', {}, el('b', { class: 'no-names' }, f.name), ' wants ' + m.item + (m.want > 1 ? ' (' + m.want + ')' : '') + '; you have ' + m.have + ' spare' + (m.rank != null ? ' (rank ' + m.rank + ')' : '') + ' ',
      line ? helpCopyButton(line, 'Copy /w', status) : null));
  }
  for (const f of spares) for (const m of T.matches(f.data, mineW)) {
    const line = T.whisper(f.name, m.item, false);
    rows.push(el('li', {}, el('b', { class: 'no-names' }, f.name), ' has ' + m.have + ' spare ' + m.item + ', on your wishlist ', line ? helpCopyButton(line, 'Copy /w', status) : null));
  }
  const readers = helpReaders('wishlist').length, given = helpReaders('tradeables').length;
  return el('section', { class: 'section' }, el('h2', {}, 'Trades with friends'),
    el('p', { class: 'dim' }, 'Your wishlist goes to ' + PantheonFormat.plural(readers, 'friend', 'friends') + ', your tradeables to ' + PantheonFormat.plural(given, 'friend', 'friends')
      + ' (the Sharing tab; nobody by default). Pantheon makes no trade and shows no prices: copy the /w line and trade in Warframe.'),
    rows.length ? el('ul', { class: 'plain' }, ...rows.slice(0, 40)) : el('p', { class: 'dim' }, wants.length || spares.length ? 'Nothing matches yet.' : 'When friends give you their wishlist or tradeables, matches show here.'),
    el('h3', {}, 'My wishlist'),
    typed, el('label', { class: 'share-pick' }, fromGoals, el('span', {}, 'Also the tradeable parts my goals still miss')),
    el('p', { class: 'dim' }, mineW.items.length ? 'On it now: ' + mineW.items.slice(0, 12).map(x => (x.n > 1 ? x.n + ' x ' : '') + x.item).join(', ') + (mineW.items.length > 12 ? ' and ' + (mineW.items.length - 12) + ' more' : '') + '.' : 'Nothing on it yet.'),
    el('div', { class: 'row-actions' }, save), status);
}
help.sections.push(helpTradesSection);
