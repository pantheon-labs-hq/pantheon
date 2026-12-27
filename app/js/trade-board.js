// The friends' trade board, on Mitra's Trade tab (2026-12-25, the owner: friends post wants and haves and see how rare
// each is). A trade post is a post of the Feed tab with a trade card (engine/social-cards.js), so it goes to the friends
// who get the "Posts" part, sealed, with comments and reports as any post. One at a time: a new one takes the place of
// the last. How rare a thing is, and the runs made for it, come from this PC's drop tables and mission history, never
// from the post. For friends only: a board among strangers would need moderation and terms that Pantheon does not have.
// No prices, and no trade is made here. A drop is never called "due" (droptrack-ui.js).
'use strict';

const boardView = { open: false, want: null, have: null, words: '', toAll: true, message: '', asked: false };
const boardMine = () => feedMine().filter(p => p.card && p.card.k === 'trade');

// How rare a thing is, in words: { text, title } or null without the drop tables.
function boardRarity(name) {
  if (typeof dropIndex === 'undefined' || !dropIndex) return null;
  const pct = v => (Math.round(v * 100) / 100) + '%', src = dropTrackSources(name), relics = src.filter(s => s.kind === 'Relic' && s.relic), other = src.filter(s => s.kind !== 'Relic' && Number(s.chance) > 0);
  if (!src.length) return { text: 'Not in the drop tables: bought, built or a fixed reward.', title: '' };
  if (relics.length) {
    // Both chances are of one relic, the best that still drops (else the best there was): relics differ in how rare it is.
    const at = (relic, ref) => Number((relics.find(s => s.relic === relic && s.where.includes('(' + ref)) || {}).chance) || 0;
    const top = relics.filter(s => s.where.includes('(Intact')).sort((a, b) => (a.dropsGone ? 1 : 0) - (b.dropsGone ? 1 : 0) || b.chance - a.chance)[0] || relics[0];
    const low = at(top.relic, 'Intact'), high = at(top.relic, 'Radiant'), open = [...new Set(relics.filter(s => !s.vaulted && !s.dropsGone).map(s => s.relic))], names = [...new Set(relics.map(s => s.relic))], vault = PantheonDrops.vaultState(src);
    const rare = low > 20 ? 'Common' : low > 5 ? 'Uncommon' : 'Rare';
    return { text: rare + ' relic reward: ' + (low ? pct(low) + ' Intact' : '') + (low && high ? ', ' : '') + (high ? pct(high) + ' Radiant' : '') + ' (' + top.relic + '). '
      + (vault === 'vaulted' ? 'Vaulted: no relic with it drops now.' : vault === 'resurgence' ? 'Vaulted, but Varzia sells a relic with it now.' : 'Drops from ' + (open.length ? open : names).slice(0, 3).join(', ') + ((open.length || names.length) > 3 ? ' and more' : '') + '.'), title: names.join(', ') };
  }
  const best = other.slice().sort((a, b) => b.chance - a.chance)[0];
  return best ? { text: 'Best known chance: ' + pct(best.chance) + ' at ' + best.where + (best.rotation ? ' (' + PantheonHelpGoals.rotationText(best.rotation) + ')' : '') + '.', title: other.slice(0, 8).map(s => s.where).join(', ') } : { text: 'The drop tables give no chance for it.', title: '' };
}
// My own runs for it, from the mission history; '' when there are none.
function boardRuns(id, name) {
  const t = dropIndex ? dropTrackOf(id, name) : null;
  return t && t.runs ? 'You: ' + dropTrackCount(t.runs, 'run', 'runs') + (t.got ? ', it came in ' + (t.gotRuns === 1 ? 'once' : t.gotRuns + ' times') : t.unknown >= t.runs ? '' : ', not come in') + '.' : '';
}
// The drop tables are some 7 MB, so they are read only when a trade card is looked at.
function boardWantDrops() {
  if (dropIndex || boardView.asked) return;
  boardView.asked = true;
  loadDrops().then(() => { if (dropIndex) linkSoonRedraw(); }, () => null).finally(() => { boardView.asked = false; });
}

// A trade card on a post. mine: my own. Beside each thing: how rare it is, and what it is to me.
function tradeCardView(card, mine) {
  const spare = mine ? null : tradeSurplus(tradeKept().keep), needs = mine ? null : tradeNeeds();
  const spares = new Map((spare || []).map(s => [s.id, s])), need = new Map((needs || []).map(x => [x.i, x]));
  const side = (title, list, have) => (list.length ? el('div', { class: 'trade-side' }, el('h4', {}, title), el('ul', { class: 'plain' }, ...list.map(x => {
    const name = feedRowName(x.i) || x.t, rare = boardRarity(name), runs = boardRuns(x.i, name), s = spares.get(x.i), n = need.get(x.i);
    const me = have ? (n ? 'You need this' + (n.f ? ' for ' + helpNameOf(n.f) : '') + '.' : '') : s ? 'You have ' + tradeNum(s.n) + ' spare.' : '';
    return el('li', { class: 'trade-row' }, feedPic(x.i, 's', ''), el('div', {}, el('b', {}, name), x.n > 1 ? ' x' + tradeNum(x.n) : '', x.r ? ', rank ' + x.r : '', x.g ? el('span', { class: 'trade-give' }, ' to give away') : null,
      me ? el('div', { class: 'trade-match' }, me) : null, rare || runs ? el('div', Object.assign({ class: 'dim' }, rare && rare.title ? { title: rare.title } : {}), [rare && rare.text, runs].filter(Boolean).join(' ')) : null));
  }))) : null);
  const box = el('div', { class: 'trade-card' }, side('Wants', card.want, false), side('Has', card.have, true));
  if (dropIndex || (typeof dropsMissing !== 'undefined' && dropsMissing)) return box;
  return el('div', {}, box, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: e => { e.target.disabled = true; e.target.textContent = 'Reading the drop tables\u2026'; loadDrops().then(() => socialRedraw(), () => { e.target.textContent = 'The drop tables couldn\'t be read'; }); } }, 'Show drop chances'));
}

// The box to write a trade post: suggestions to tick, and any tradeable item by name.
function boardStart() {
  const max = PantheonCards.TRADE_MAX, old = (boardMine()[0] || {}).card, row = (i, n, more) => Object.assign({ i, t: helpNameOf(i), n }, more);
  boardView.want = old ? old.want.slice() : (tradeNeeds() || []).slice(0, max).map(x => row(x.i, x.n));
  boardView.have = old ? old.have.slice() : (tradeOffer(null) || []).filter(o => PantheonLink.kindOf(o.i, helpNameOf(o.i)) !== 'relics').slice(0, max).map(o => row(o.i, o.n, Object.assign(o.r ? { r: o.r } : {}, o.g ? { g: 1 } : {})));
  Object.assign(boardView, { open: true, words: '', message: '' });
}
async function boardPost() {
  const card = PantheonCards.clean({ k: 'trade', want: boardView.want, have: boardView.have });
  if (!card) throw new Error(boardView.want.length + boardView.have.length ? 'That is too much for one post. Take a few items out.' : 'Add something you want or have first.');
  if (!helpReaders('posts').length) {
    if (!boardView.toAll) throw new Error('Nobody gets your posts yet: tick "All my friends", or choose friends for "Posts" on the Sharing tab.');
    await socialSetAudience('posts', 'all');
  }
  // One save for both: the new post in, my last trade post out.
  const old = new Set(boardMine().map(p => p.id)), r = PantheonPosts.add(feedMine().filter(p => !old.has(p.id)), { id: linkNewId(), text: '', tag: 'trade', card, now: Date.now() });
  if (!r.ok) throw new Error(r.error);
  const sent = await feedSave(r.list);
  Object.assign(boardView, { open: false, message: sent ? 'Posted. Friends see it at their next check.' : 'Posted. It goes to friends once you are connected to the relay.' });
}
function boardCompose() {
  const box = el('div', { class: 'feed-card' }), max = PantheonCards.TRADE_MAX;
  const draw = () => {
    const V = boardView, status = el('p', { class: 'share-status', role: 'status' }, V.message), small = (text, on, label) => el('button', Object.assign({ class: 'btn btn-secondary btn-small', type: 'button', onclick: on }, label ? { 'aria-label': label } : {}), text);
    const side = (title, key) => el('div', { class: 'trade-side' }, el('h4', {}, title + ' (' + V[key].length + ' of ' + max + ')'), V[key].length ? el('ul', { class: 'plain' }, ...V[key].map(x => {
      const n = el('input', { class: 'field trade-max', type: 'number', min: '1', max: '9999', value: String(x.n), 'aria-label': 'How many ' + x.t });
      n.addEventListener('change', () => { x.n = Math.max(1, Math.min(9999, Math.floor(Number(n.value) || 1))); });
      return el('li', { class: 'trade-row' }, feedPic(x.i, 's', ''), el('span', {}, x.t), n, small('Remove', () => { V[key] = V[key].filter(y => y !== x); draw(); }, 'Remove ' + x.t));
    })) : el('p', { class: 'dim' }, 'Nothing yet.'));
    const find = el('input', { class: 'field', type: 'search', placeholder: 'Add an item by name', 'aria-label': 'Add an item by name' }), hits = el('ul', { class: 'plain' });
    const add = (r, key) => { if (V[key].length >= max) { status.textContent = 'At most ' + max + ' on each side.'; return; } if (!V[key].some(x => x.i === r.id)) V[key] = V[key].concat([{ i: r.id, t: r.name, n: 1 }]); V.words = ''; draw(); };
    const look = () => hits.replaceChildren(...feedItemsNamed(V.words).filter(r => helpTradable(r.id, r.name)).map(r => el('li', { class: 'trade-row' }, itemPicture(r.id, 's', ''), el('span', {}, r.name), small('I want it', () => add(r, 'want')), small('I have it', () => add(r, 'have')))));
    find.value = V.words;
    find.addEventListener('input', () => { V.words = find.value; look(); });
    look();
    const friends = socialFriends().length, readers = helpReaders('posts').length, all = readers || !friends ? null : el('input', Object.assign({ type: 'checkbox' }, V.toAll ? { checked: '' } : {}));
    if (all) all.addEventListener('change', () => { V.toAll = all.checked; });
    const post = el('button', { class: 'btn btn-main', type: 'button' }, 'Post it');
    post.disabled = !friends;
    post.onclick = async () => { post.disabled = true; try { await boardPost(); socialRedraw(); } catch (e) { status.textContent = socialErr(e); post.disabled = false; } };
    box.replaceChildren(...[el('div', { class: 'trade-card' }, side('I want', 'want'), side('I have', 'have')), find, hits,
      all ? el('label', { class: 'share-pick' }, all, el('span', {}, 'All my friends get my posts (change it on the Sharing tab)')) : null,
      el('p', { class: 'dim' }, friends ? (readers ? 'Goes to ' + PantheonFormat.plural(readers, 'friend', 'friends') + ', also friends you are not linked with.' : '') + (boardMine().length ? ' It replaces your last trade post.' : '') : 'Add a friend first: posts go to friends only.'),
      el('div', { class: 'row-actions' }, post, small('Cancel', () => { V.open = false; V.message = ''; socialRedraw(); })), status].filter(Boolean));
  };
  draw();
  return box;
}
function tradeBoardSection() {
  const list = PantheonPosts.timeline({ mine: feedMine(), friends: feedFriends(), squads: [], show: 'trade' }).filter(x => x.kind === 'post' && x.post.card && x.post.card.k === 'trade');
  if (list.length) boardWantDrops();
  return el('section', { class: 'section' }, el('h2', {}, 'Friends\' trade board'),
    el('p', { class: 'dim' }, 'What your friends want and have, and how rare it is. Friends only, no prices. Every run is its own chance: runs without a drop don\'t bring it closer.'),
    boardView.open ? boardCompose() : el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { boardStart(); socialRedraw(); } }, boardMine().length ? 'Change my trade post' : 'Post what I want and have')),
    !boardView.open && boardView.message ? el('p', { role: 'status' }, boardView.message) : null,
    list.length ? el('ul', { class: 'plain feed-list' }, ...list.map(feedPostCard)) : el('p', { class: 'dim' }, 'No trade posts yet.'));
}
