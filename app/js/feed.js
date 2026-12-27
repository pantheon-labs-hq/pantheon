// Mitra: the Feed tab (social step 4, first version). Asked by the owner on 2026-12-24, picking the mix of the three
// mock-ups ("Go for it"): friends' live status on top, a squad button, then posts from friends, newest first.
//
// What it does: shows which friends are playing (presence.js) with their /invite line, friends' open squads (squads.js)
// and text posts; writes, edits and deletes my own posts (kept in social.me.posts).
// What it sends where: my posts, sealed, as the "Posts" part of my feed on the relay, through help.js as the help parts
// go; only while connected, and only to the friends the Sharing tab gives them to. Nobody by default: the first post asks.
// Posts also go in the share files those friends get.
// What it refuses: a post nobody would get; links and markup in posts (shown as plain text, so nothing a friend writes can be opened or loaded).
'use strict';

const feedView = { show: 'all', text: '', tag: '', card: null, toAll: true, busy: false, message: '', open: {} };
const feedMine = () => (social.me && Array.isArray(social.me.posts) ? social.me.posts : []);
// No list at all means I never posted, so nothing goes out; an empty one still goes (it takes the last post away).
HELP_MAKERS.posts = async () => (social.me && Array.isArray(social.me.posts) ? { kind: 'posts', data: PantheonPosts.part(social.me.posts, Date.now(), feedShows) } : null);
// A friend's posts, handed over by help.js. A friend with two PCs has a list on each, and each PC sends its own (in its
// own scope), so the newest of each is kept beside the others: one PC's posts never hide the other's.
const FEED_LISTS_MAX = 8;   // the relay's most devices per identity
HELP_SEALED.posts = async r => {
  if (!r.data) return false;
  const all = helpFriendsStore(), theirs = all[r.from] = all[r.from] || {}, lists = Object.assign({}, theirs.posts), key = String(r.scope || '');
  if (lists[key] && lists[key].t > r.t) return false;
  lists[key] = { t: r.t, data: PantheonPosts.clean(r.data, Date.now()) };
  theirs.posts = Object.fromEntries(Object.entries(lists).filter(([, l]) => l.data).sort((a, b) => b[1].t - a[1].t).slice(0, FEED_LISTS_MAX));
  helpKeep();
  const seen = PantheonThreads.saySeen(social.me && social.me.said, lists[key].data && lists[key].data.posts);
  if (seen) await feedSaid(seen);
  return false;
};
// Friends (not muted, not blocked) with posts: [{ id, name, data: { posts } }], a friend's PCs joined.
function feedFriends() {
  const all = helpFriendsStore(), now = Date.now(), out = [];
  for (const c of (social.contacts && social.contacts.list) || []) {
    if (c.state !== 'friend' || c.muted || !all[c.id] || !all[c.id].posts) continue;
    const posts = PantheonPosts.join(Object.values(all[c.id].posts).map(l => l && l.data), now);
    if (posts.length) out.push({ id: c.id, name: c.name || 'A friend', data: { posts } });
  }
  return out;
}

// Keeps my list, then sends it. Returns whether it went out now; if not, help.js's look every minute sends it later. A
// send that fails is not an error here: the post is kept, and the page says it is still to go.
async function feedSave(list) {
  social.me = Object.assign({}, social.me, { posts: list });
  await socialSaveMe();
  try { return await helpPublish('posts', true); } catch (e) { return false; }
}
async function feedPost(text, tag, card) {
  if (!helpReaders('posts').length) throw new Error('Nobody gets your posts yet: tick "All my friends", or choose friends for "Posts" on the Sharing tab.');
  const id = PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16)));
  const r = PantheonPosts.add(feedMine(), { id, text, tag, card, now: Date.now() });
  if (!r.ok) throw new Error(r.error);
  return { post: r.post, sent: await feedSave(r.list) };
}
async function feedEdit(id, text, tag) {
  const r = PantheonPosts.edit(feedMine(), id, { text, tag, now: Date.now() });
  if (!r.ok) throw new Error(r.error);
  return feedSave(r.list);
}
async function feedDelete(id) { return feedSave(PantheonPosts.remove(feedMine(), id)); }

// ---------- comments and reactions (engine/social-threads.js) ----------
// Whose comments and reactions go out with my posts: mine and my friends'. What a removed or blocked friend wrote stays
// behind from the next send on.
const feedShows = key => key === social.vault.dl.id || (PantheonContacts.find(social.contacts, key) || {}).state === 'friend';
async function feedSaid(s) { social.me = Object.assign({}, social.me, { said: s }); await socialSaveMe(); }
// A comment or reaction on my post is kept at once and goes to my friends within two minutes, together with any others
// that come meanwhile. After FEED_QUICK such sends in one run of Pantheon they wait for help.js's look (every 10 minutes),
// so a busy post cannot use up the relay's daily number of sends.
const FEED_GAP_MS = 2 * 60000, FEED_QUICK = 20, feedSoon = { timer: null, sent: 0 };
async function feedThreadSave(list) {
  social.me = Object.assign({}, social.me, { posts: list });
  await socialSaveMe();
  if (feedSoon.timer || feedSoon.sent >= FEED_QUICK) return;
  const last = ((social.me.help || {}).posts || {}).at || 0, wait = Math.max(0, last + FEED_GAP_MS - Date.now());
  const go = async () => { feedSoon.timer = null; feedSoon.sent++; try { await helpPublish('posts', true); } catch (e) { /* help.js's next look */ } };
  if (wait) feedSoon.timer = setTimeout(go, wait); else await go();
}
// From a friend, on my post (sealed mail, through requests.js and help.js). Only friends who get my posts count, and
// not those I muted. Post ids are random, so a friend who does not get posts could not name one anyway.
const feedMayAnswer = c => !!c && c.state === 'friend' && !c.muted && helpReaders('posts').includes(c.id);
HELP_SEALED['post.comment'] = async (r, c) => {
  const T = PantheonThreads, d = r.data;
  if (!d || !(d.remove ? c && c.state === 'friend' : feedMayAnswer(c))) return false;
  const list = d.remove ? T.uncomment(feedMine(), d.post, d.id, r.from) : T.comment(feedMine(), d.post, { id: d.id, from: r.from, name: c.name, text: d.text, at: Math.min(Number(r.t) || Date.now(), Date.now()) });
  if (list) await feedThreadSave(list);
  return false;
};
HELP_SEALED['post.react'] = async (r, c) => {
  if (!r.data || !feedMayAnswer(c)) return false;
  const list = PantheonThreads.react(feedMine(), r.data.post, r.from, r.data.kind);
  if (list) await feedThreadSave(list);
  return false;
};
// Sealed mail to the friend whose post it is.
async function feedMail(friendId, kind, data) {
  const c = PantheonContacts.find(social.contacts, friendId);
  if (!c || c.state !== 'friend' || !c.card) throw new Error('They are not your friend any more.');
  await socialPost('/api/social/out', [await requestsSeal(kind, data, c.card)]);
}
const feedMailGo = () => { if (relayOn()) relaySync(false).catch(() => null); };
// owner: whose post ('' for mine).
async function feedComment(owner, postId, text) {
  const T = PantheonThreads, t = T.checkText(text), now = Date.now(), id = PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16)));
  if (!t.ok) throw new Error(t.error);
  if (!owner) {
    const list = T.comment(feedMine(), postId, { id, from: social.vault.dl.id, name: (social.me.card && social.me.card.name) || '', text: t.text, at: now });
    if (!list) throw new Error('Comments are off on this post.');
    return feedThreadSave(list);
  }
  await feedMail(owner, 'post.comment', { post: postId, id, text: t.text });
  await feedSaid(T.sayComment(social.me.said, { id, post: postId, text: t.text, at: now }));
  feedMailGo();
}
async function feedUncomment(owner, postId, id) {
  const T = PantheonThreads;
  if (!owner) { const list = T.uncomment(feedMine(), postId, id, ''); return list ? feedThreadSave(list) : undefined; }
  await feedMail(owner, 'post.comment', { post: postId, id, remove: true });
  await feedSaid(T.sayGone(social.me.said, id, postId));
  feedMailGo();
}
async function feedReact(owner, postId, kind) {
  await feedMail(owner, 'post.react', { post: postId, kind });
  await feedSaid(PantheonThreads.sayReact(social.me.said, postId, kind));
  feedMailGo();
}

// ---------- the page ----------
function feedGo(tab) { PantheonBlocks.rememberTab('mitra', tab); show('friends'); }
// Friends playing now, one card each, with the line to invite them. Their state is a word too, never only a colour.
function feedPlaying(status) {
  const P = PantheonPresence, now = Date.now(), friends = (social.contacts.list || []).filter(c => c.state === 'friend' && !c.muted);
  const cards = P.groups(friends.map(c => ({ id: c.id, p: presence.friends[c.id] })), now).flatMap(g => g.list.map(x => {
    const c = PantheonContacts.find(social.contacts, x.id), invite = P.inviteLine(c.name), where = P.placeText(x.data);
    return el('li', { class: 'feed-friend' }, playerFace(c.id, c.name, { state: g.state }), el('b', { class: 'no-names' }, c.name || 'A friend'),
      el('span', {}, g.label), where ? el('span', { class: 'dim' }, where) : null,
      invite ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-label': 'Copy the invite line for ' + c.name, onclick: () => requestsCopy(invite, status) }, 'Copy /invite') : null);
  }));
  const mine = !relayOn() ? ['Friends show here once you connect to the relay. ', 'you', 'Connect on the You tab']
    : !presenceReaders().length ? ['Friends can\'t see when you are playing. ', 'sharing', 'Choose who sees it']
      : presenceAway() ? ['You show as away. ', 'friends', 'Change it on the Friends tab'] : null;
  return el('section', { class: 'section' }, el('h2', {}, 'Friends playing'),
    cards.length ? el('ul', { class: 'plain feed-friends' }, ...cards)
      : el('p', { class: 'dim' }, friends.length ? 'No friend shows as online now. Friends choose who sees them.' : 'Add a friend on the Friends tab, and you see here when they play.'),
    mine ? el('p', { class: 'dim' }, mine[0], el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => feedGo(mine[1]) }, mine[2])) : null);
}
function feedTagPick(now, onPick) {
  const row = el('div', { class: 'chip-row', role: 'group', 'aria-label': 'What it is about (optional)' });
  let tag = now;
  const buttons = PantheonPosts.TAGS.map(t => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(tag === t.id), onclick: () => {
    tag = tag === t.id ? '' : t.id; onPick(tag);
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(PantheonPosts.TAGS[i].id === tag)));
  } }, t.label));
  row.append(...buttons);
  return row;
}
// The box to write a post. What is typed is kept in feedView, so a redraw never loses it.
function feedCompose() {
  const readers = helpReaders('posts').length, friends = socialFriends().length, P = PantheonPosts;
  const status = el('p', { class: 'share-status', role: 'status' }, feedView.message);
  const left = el('span', { class: 'dim' });
  const box = el('textarea', { class: 'field feed-text', rows: '2', 'aria-label': 'Write a post', placeholder: 'Share a build, a run or a find' });
  box.value = feedView.text;
  const send = el('button', { class: 'btn btn-main', type: 'button' }, 'Post');
  const count = () => {
    const n = P.cleanText(feedView.text).length;
    left.textContent = n > P.TEXT_MAX - 200 ? (n > P.TEXT_MAX ? (n - P.TEXT_MAX) + ' too many' : (P.TEXT_MAX - n) + ' left') : '';
    send.disabled = feedView.busy || (!n && !feedView.card) || n > P.TEXT_MAX;
  };
  box.addEventListener('input', () => { feedView.text = box.value; feedView.message = status.textContent = ''; count(); });
  const toAll = readers || !friends ? null : el('input', Object.assign({ type: 'checkbox' }, feedView.toAll ? { checked: '' } : {}));
  if (toAll) toAll.addEventListener('change', () => { feedView.toAll = toAll.checked; });
  send.onclick = async () => {
    if (feedView.busy) return;
    feedView.busy = true; send.disabled = true;
    try {
      if (toAll && toAll.checked) await socialSetAudience('posts', 'all');
      const typed = feedView.text, r = await feedPost(typed, feedView.tag, feedView.card);
      if (feedView.text === typed) { feedView.text = ''; feedView.tag = ''; feedView.card = null; }
      feedView.message = r.sent ? 'Posted. Friends see it at their next check.' : 'Posted. It goes to friends once you are connected to the relay.';
      feedView.busy = false; socialRedraw();
    } catch (e) { feedView.busy = false; status.textContent = socialErr(e); count(); }
  };
  count();
  return el('section', { class: 'section feed-compose', 'aria-label': 'Write a post' }, box,
    feedView.card ? el('div', { class: 'feed-chosen' }, feedCardView(feedView.card, { mine: true }), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { feedView.card = null; socialRedraw(); } }, 'Remove the card'))
      : el('div', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => feedCardWindow((card, tag) => { feedView.card = card; if (tag && !feedView.tag) feedView.tag = tag; feedView.message = ''; socialRedraw(); }) }, 'Add a card')),
    feedTagPick(feedView.tag, t => { feedView.tag = t; }),
    toAll ? el('label', { class: 'share-pick' }, toAll, el('span', {}, 'All my friends get my posts (change it on the Sharing tab)')) : null,
    el('div', { class: 'feed-send' }, el('span', { class: 'dim' }, readers ? 'Goes to ' + PantheonFormat.plural(readers, 'friend', 'friends') + '. The relay can\'t read it.' : friends ? '' : 'Add a friend first: posts go to friends only.'), left, send),
    status);
}
function feedEditWindow(p) {
  const w = socialWindow('Edit your post', socialRedraw);
  const box = el('textarea', { class: 'field feed-text', rows: '5', 'aria-label': 'Your post' }), save = el('button', { class: 'btn btn-main', type: 'button' }, 'Save');
  box.value = p.text;
  let tag = p.tag;
  save.onclick = async () => {
    save.disabled = true;
    try { await feedEdit(p.id, box.value, tag); w.close(); } catch (e) { w.status.textContent = socialErr(e); save.disabled = false; }
  };
  w.box.append(box, feedTagPick(tag, t => { tag = t; }), el('p', { class: 'dim' }, 'Friends see the new words at their next check, marked "edited".'),
    el('div', { class: 'row-actions' }, save, el('button', { class: 'btn btn-secondary', type: 'button', onclick: w.close }, 'Cancel')), w.status);
}
const FEED_LAST = 3;   // comments shown before "Show all"
// What a post's thread has open: { all, write, pick, text }, kept over redraws.
const feedOpen = id => feedView.open[id] || (feedView.open[id] = { all: false, write: false, pick: false, text: '' });
const feedTry = fn => async () => { try { await fn(); } catch (e) { feedView.message = socialErr(e); } socialRedraw(); };
function feedCommentRow(x, c) {
  const me = social.vault.dl.id, mine = c.from === me, k = mine ? null : PantheonContacts.find(social.contacts, c.from), known = k && k.state === 'friend';
  const name = mine ? 'You' : (known && k.name) || c.name || 'A player';
  const del = feedTry(async () => { if (await gameConfirm('Delete this comment?', 'DELETE')) await feedUncomment(x.mine ? '' : x.from, x.post.id, c.id); });
  return el('li', { class: 'feed-comment' },
    el('div', { class: 'feed-by' }, playerFace(c.from, mine ? social.me.card && social.me.card.name : name, { size: 's' }), el('b', mine ? {} : { class: 'no-names' }, name),
      mine || known ? null : el('span', { class: 'dim no-names', title: 'Not your friend: this is a friend of ' + (x.mine ? 'yours' : x.name) }, el('span', { 'data-code-of': c.from }, '\u2026')),
      el('span', { class: 'dim' }, c.waiting ? 'on its way to ' + x.name : PantheonFormat.when(c.at, 'short'))),
    el('div', { class: 'feed-words' }, c.text),
    el('div', { class: 'row-actions' }, mine || x.mine ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: del }, 'Delete') : null,
      !mine && typeof reportButton === 'function' ? reportButton({ id: c.from, name, what: 'comment', text: c.text }) : null));
}
// Reactions, comments and the box to write one, under a post.
function feedThread(x) {
  const T = PantheonThreads, p = x.post, o = feedOpen(p.id), me = social.vault.dl.id, mineKind = x.mine ? '' : (((social.me.said || {}).reacts || {})[p.id] || '');
  const counts = x.mine ? T.count(p.reacts) : Object.assign({}, p.reacts), hidden = k => { const c = PantheonContacts.find(social.contacts, k); return !!c && (c.state === 'blocked' || !!c.muted); };
  if (mineKind && !counts[mineKind]) counts[mineKind] = 1;   // mine shows at once, before the friend's Pantheon counts it
  const list = T.shown(p, x.mine ? null : social.me.said, me, x.mine ? null : hidden);
  const chips = T.REACTIONS.filter(r => counts[r.id]).map(r => el('span', { class: 'feed-count' + (r.id === mineKind ? ' feed-count-mine' : '') }, r.label + ' ' + counts[r.id]));
  const set = kind => feedTry(async () => { o.pick = false; await feedReact(x.from, p.id, kind === mineKind ? '' : kind); });
  const bar = el('div', { class: 'row-actions' }, ...chips,
    x.mine ? null : el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-expanded': String(o.pick), onclick: () => { o.pick = !o.pick; socialRedraw(); } }, mineKind ? 'Change reaction' : 'React'),
    p.closed ? el('span', { class: 'dim' }, 'Comments are off.') : el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-expanded': String(o.write), onclick: () => { o.write = !o.write; socialRedraw(); } }, 'Comment'));
  const parts = [bar];
  if (o.pick && !x.mine) parts.push(el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Your reaction' }, ...T.REACTIONS.map(r => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(r.id === mineKind), onclick: set(r.id) }, r.label))));
  const show = o.all ? list : list.slice(-FEED_LAST);
  if (list.length > show.length) parts.push(el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { o.all = true; socialRedraw(); } }, 'Show all ' + list.length + ' comments'));
  if (show.length) parts.push(el('ul', { class: 'plain feed-comments' }, ...show.map(c => feedCommentRow(x, c))));
  if (o.write && !p.closed) {
    const status = el('p', { class: 'share-status', role: 'status' }), box = el('textarea', { class: 'field feed-text', rows: '2', maxlength: String(T.TEXT_MAX), 'aria-label': 'Write a comment', placeholder: 'Write a comment' }), send = el('button', { class: 'btn btn-main btn-small', type: 'button' }, 'Send');
    box.value = o.text; send.disabled = !box.value.trim();
    box.addEventListener('input', () => { o.text = box.value; send.disabled = !box.value.trim(); });
    send.onclick = async () => {
      send.disabled = true;
      try { await feedComment(x.mine ? '' : x.from, p.id, o.text); o.text = ''; o.write = false; socialRedraw(); } catch (e) { status.textContent = socialErr(e); send.disabled = false; }
    };
    parts.push(box, el('div', { class: 'feed-send' }, el('span', { class: 'dim' }, 'Everyone who gets this post sees your comment, your name and your friend code, also players who aren\'t your friends.'), send), status);
  }
  return el('div', { class: 'feed-thread' }, ...parts);
}
function feedPostCard(x) {
  const p = x.post, name = x.mine ? 'You' : x.name, c = x.mine ? null : PantheonContacts.find(social.contacts, x.from);
  const del = async () => {
    if (!await gameConfirm('Delete this post? It goes from your friends\' Pantheons at their next check.', 'DELETE')) return;
    try { await feedDelete(p.id); feedView.message = 'Post deleted.'; } catch (e) { feedView.message = socialErr(e); }
    socialRedraw();
  };
  // An automatic post (milestones.js) goes with one press, and its kind can be switched off from here.
  const back = async () => { try { await feedDelete(p.id); feedView.message = 'Taken back. It goes from your friends\' Pantheons at their next check.'; } catch (e) { feedView.message = socialErr(e); } socialRedraw(); };
  const auto = x.mine && p.auto && milesMine().on && milesMine().on[p.auto] ? PantheonMilestones.KINDS.find(k => k.id === p.auto) : null;
  const about = [PantheonFormat.when(p.at, 'short'), PantheonPosts.tagLabel(p.tag), p.edited ? 'edited' : '', p.auto ? 'posted by Pantheon' : ''].filter(Boolean).join(' \u00b7 ');
  return el('li', { class: 'feed-card' },
    el('div', { class: 'feed-head' }, playerFace(x.mine ? social.vault.dl.id : x.from, x.mine ? (social.me.card && social.me.card.name) || 'You' : x.name),
      el('div', {}, el('b', x.mine ? {} : { class: 'no-names' }, name), el('div', { class: 'dim' }, about))),
    p.text ? el('p', { class: 'feed-words' }, p.text) : null, feedCardView(p.card, { mine: x.mine }),   // plain text: nothing in a post is ever a link or markup
    el('div', { class: 'row-actions' }, ...(x.mine
      ? [el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => feedEditWindow(p) }, 'Edit'),
        el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: feedTry(() => feedSave(PantheonThreads.setClosed(feedMine(), p.id, !p.closed))) }, p.closed ? 'Turn comments on' : 'Turn comments off'), p.auto ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: back }, 'Take back') : el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: del }, 'Delete'),
        auto ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', title: auto.label, onclick: feedTry(() => milesSet(Object.assign({}, milesMine().on, { [p.auto]: false }))) }, 'Stop posts like this') : null].filter(Boolean)
      : [c ? requestsMuteButton(c) : null, typeof reportButton === 'function' ? reportButton({ id: x.from, name: x.name, what: 'post', text: [p.text, PantheonCards.words(p.card)].filter(Boolean).join(' ') }) : null].filter(Boolean))), feedThread(x));
}
// A friend's squad among the posts: squads.js's own row, with its "I'm in".
function feedSquadCard(x, status) {
  return el('li', { class: 'feed-card feed-squad' }, el('div', { class: 'feed-head' }, playerFace(x.id, x.name), el('div', {}, el('b', {}, 'Squad'), el('div', { class: 'dim' }, 'Friends only'))),
    el('ul', { class: 'plain' }, squadsFriendRow(x, status)));
}
function feedTab() {
  if (social.state === 'error') return [el('p', {}, social.message)];
  if (social.state !== 'ready') { if (social.state === 'unread') socialLoad(); return [el('p', { class: 'dim', role: 'status' }, 'Reading your identity\u2026')]; }
  if (!social.vault || !social.ring) {
    return [el('section', { class: 'card section' }, el('h2', {}, 'Your friends\' feed'),
      el('p', {}, 'See which friends are playing, join their squads, and share builds, runs and finds with them. Only friends you choose see what you post.'),
      el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => feedGo('you') }, 'Make your identity'),
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => feedGo('friends') }, 'Friends\' files')))];
  }
  const status = el('p', { class: 'share-status', role: 'status' });
  const views = [['all', 'Everything'], ['squads', 'Squads'], ['mine', 'My posts']].concat(PantheonPosts.TAGS.map(t => [t.id, t.label]));
  const list = PantheonPosts.timeline({ mine: feedMine(), friends: feedFriends(), squads: squadsFriends(), show: feedView.show });
  const empty = { all: 'Nothing here yet. Your friends\' posts and squads show here, newest first.', squads: 'No friend has a squad posted.', mine: 'You have not posted anything yet.' }[feedView.show] || 'No posts about this yet.';
  const page = el('div', { class: 'feed' }, feedPlaying(status),
    finderSection(), squadsMineRow(status), status, feedCompose(), milesSection(),
    el('section', { class: 'section' }, el('h2', {}, 'Posts'),
      el('div', { class: 'chip-row', role: 'group', 'aria-label': 'What to show' }, ...views.map(([id, label]) => el('button', { class: 'btn btn-secondary btn-small feed-pick', type: 'button', 'aria-pressed': String(feedView.show === id),
        onclick: () => { feedView.show = id; socialRedraw(); } }, label))),
      list.length ? el('ul', { class: 'plain feed-list' }, ...list.map(x => (x.kind === 'squad' ? feedSquadCard(x, status) : feedPostCard(x)))) : el('p', { class: 'dim' }, empty)));
  socialFillCodes(page);
  return [page];
}
