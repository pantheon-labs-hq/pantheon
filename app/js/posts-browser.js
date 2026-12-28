// Mitra: "Posts in your browser" on the You tab (asked by the owner on 2026-12-27: "There needs to be a webpage that
// players can sign in to to see live pantheon posts"). The page itself is the relay's (pantheon-relay, web/posts).
//
// What it does: lets a browser on this PC, or on the player's phone, read the posts friends share with them and their own;
// lists those browsers and signs them out. A browser that opened the link gets nothing until the player has compared its
// number and pressed "Yes, let it in" here: a link that somebody else opened first is worth nothing to them.
// What it sends where: to the relay, the SHA-256 of a link's code and a sealed "box" for that browser: the player's name and
// key, the names and keys of the friends whose posts it may read, the names and public keys of the other friends, whom the
// player muted or blocked (their comments stay hidden there), and the two newest keys of each part named "posts". Nothing else that friends share can be opened with it. And which
// glyph the player and those friends wear (the owner, 2026-12-28), once the relay's privacy notice says so.
// Beside it, in the open, whose parts and which ones those are, so that the relay gives that browser no other part. After
// each mail check a newer box goes when one of these changed.
// The box is sealed to a key pair that the browser makes itself (engine/social-browser.js), so the relay can't open it.
// This PC keeps the browser's public key and the link's key in the vault (locked to the Windows account).
// What it refuses: a relay without such a page, and a page address that isn't https.
'use strict';

const postsBrowser = { list: null, at: 0, busy: false, message: '', syncing: null };
const POSTS_BROWSER_LOOK_MS = 60000;
const postsBrowserUrl = () => (typeof relayOn === 'function' && relayOn() && relay.info && relay.info.ok && relay.info.posts) || '';
const postsBrowserMine = () => (social.vault && Array.isArray(social.vault.web) ? social.vault.web : []);

// What a browser gets. Friends muted here are left out, as in the feed (feed.js, feedFriends).
async function postsBrowserBox() {
  const v = social.vault, list = (social.contacts && social.contacts.list) || [], friends = [], mine = {};
  // The key before the newest too: a friend's new key can come before the posts sealed with it.
  const keys = (eps, pub) => (eps || []).filter(e => e.label === 'posts').sort((a, b) => b.epoch - a.epoch).slice(0, 2).map(e => ({ epoch: e.epoch, key: e.key, skPub: pub(e) }));
  for (const [sid, eps] of Object.entries(v.scopes || {})) { const k = keys(eps, e => e.sk.pub); if (k.length) mine[sid] = k; }
  const others = [];   // friends with no posts for me: named, so that the page doesn't call them strangers under a post
  for (const c of list) {
    if (c.state !== 'friend' || c.muted) continue;
    const scopes = {};
    if (!c.conflict) for (const [sid, eps] of Object.entries((v.held || {})[c.id] || {})) { const k = keys(eps, e => e.skPub); if (k.length) scopes[sid] = k; }
    if (Object.keys(scopes).length) friends.push({ fp: await relayFp(c.id), id: c.id, name: c.name || 'A friend', scopes });
    else others.push({ id: c.id, name: c.name || 'A friend' });
  }
  friends.sort((a, b) => (a.fp < b.fp ? -1 : 1));
  return { v: 1, me: { id: v.dl.id, name: (social.me.card && social.me.card.name) || '' }, friends, others: others.sort((a, b) => (a.id < b.id ? -1 : 1)), mine, hide: list.filter(c => c.muted || c.state === 'blocked').map(c => c.id).sort() };
}
// What the relay is told beside the sealed box: { a player's fingerprint: the ids of their parts with posts }.
async function postsBrowserParts(box) {
  const parts = {};
  for (const f of box.friends) parts[f.fp] = Object.keys(f.scopes);
  if (Object.keys(box.mine).length) parts[await relayFp(box.me.id)] = Object.keys(box.mine);
  return parts;
}
// ---------- profile pictures ----------
// The box says which of the game's glyphs each player wears, by its id. The page draws those that its own list has, with the
// game's own pictures from Digital Extremes' server (the owner, 2026-12-28), and nothing from any other address.
const POSTS_FACES_TERMS = 21, POSTS_BOX_MAX = 280000;   // characters; sealed, the relay takes up to 400,000
const postsFacesTold = () => Number(relay.info && relay.info.termsVersion) >= POSTS_FACES_TERMS;
// { player: glyph }: mine and those of the friends the box names. had: what that browser was sent before; mine stays as it was
// while my account isn't read yet, as after a start.
function postsBrowserFaces(box, had) {
  const out = {}, me = box.me.id;
  if (!postsFacesTold() || typeof faceOf !== 'function') return out;
  // The keys come first: with very many friends some go without a picture, never a box the relay refuses.
  let room = POSTS_BOX_MAX - JSON.stringify(box).length;
  for (const id of [me, ...box.friends.map(f => f.id), ...box.others.map(f => f.id)]) {
    const glyph = faceOf(id) || (id === me && !(typeof account !== 'undefined' && account) && had && had[me]) || '';
    room -= glyph ? id.length + glyph.length + 6 : 0;
    if (glyph && room > 0) out[id] = glyph;
  }
  return out;
}
const postsBrowserFacesDiffer = (had, now) => { const old = had || {}, ids = Object.keys(now); return ids.length !== Object.keys(old).length || ids.some(id => old[id] !== now[id]); };
async function postsBrowserSend(w, box, faces) {
  return relayCall('POST', '/v1/browsers', { id: w.id, box: await PantheonBrowserKeys.seal({ box: Object.assign({}, box, { faces }), link: w.key, pub: w.pub, id: w.id }), parts: await postsBrowserParts(box) });
}
const postsBrowserHash = async box => PantheonSocialCrypto.hex(await PantheonSocialCrypto.sha256(new TextEncoder().encode(JSON.stringify(box))));
async function postsBrowserKeep(web) { social.vault = Object.assign({}, social.vault, { web }); await socialSaveVault(); }

// The link for one more browser: it works once, for 10 minutes. { id, code, key, url }. Nothing of it is kept until the yes.
async function postsBrowserLink() {
  const page = postsBrowserUrl(), rnd = n => PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(n)));
  if (!page) throw new Error('The relay has no page for posts yet.');
  const id = rnd(16), code = rnd(32), key = rnd(32);
  const r = await relayCall('POST', '/v1/browsers', { id, code: PantheonSocialCrypto.hex(await PantheonSocialCrypto.sha256(new TextEncoder().encode(code))) });
  if (!r.ok) throw new Error(relayError(r));
  return { id, code, key, url: page + '#' + code + '.' + key };
}
// The browser that opened this link, once one has: { pub, about, number }, or null. The number is worked out here, and a
// key that doesn't carry the link's mark is refused: the relay has no say in either.
async function postsBrowserOpened(link) {
  const r = await relayCall('GET', '/v1/browsers');
  if (!r.ok) throw new Error(relayError(r));
  const b = ((r.body && r.body.browsers) || []).find(x => x.id === link.id);
  if (!b || !b.pub) return null;
  if (!await PantheonBrowserKeys.checkMark(link.key, b.pub, b.mac)) throw Object.assign(new Error('The relay sent a key that doesn\'t belong to this link. Close this window and make a new one.'), { stop: true });
  return { pub: b.pub, about: String(b.about || '').slice(0, 60), number: await PantheonBrowserKeys.number(link.code, b.pub) };
}
// The player's yes: that browser gets its box. Kept first: a browser this PC has no key for could never get a newer one.
async function postsBrowserLetIn(link, pub) {
  const box = await postsBrowserBox(), faces = postsBrowserFaces(box), w = { id: link.id, key: link.key, pub, made: Date.now(), sent: await postsBrowserHash(box), faces };
  await postsBrowserKeep(postsBrowserMine().concat([w]));
  const r = await postsBrowserSend(w, box, faces);
  if (!r.ok) {
    await postsBrowserKeep(postsBrowserMine().filter(w => w.id !== link.id));
    throw new Error(relayError(r));
  }
  postsBrowser.at = 0;
}
// After a mail check: each browser this PC let in gets a newer box when a friend, a name or a key changed. One the relay
// no longer knows has been signed out. Returns how many got one.
function postsBrowserSync() {
  if (!relayOn() || !(postsBrowserMine().length || postsBrowserOwed().length)) return Promise.resolve(0);
  return postsBrowser.syncing = postsBrowser.syncing || (async () => {
    let n = 0;
    try {
      await postsBrowserSettle();
      const box = await postsBrowserBox(), hash = await postsBrowserHash(box), sent = new Map(), gone = new Set();
      for (const w of postsBrowserMine()) {
        const faces = postsBrowserFaces(box, w.faces);
        if (w.sent === hash && !postsBrowserFacesDiffer(w.faces, faces)) continue;
        const r = await postsBrowserSend(w, box, faces);
        if (r.ok) sent.set(w.id, faces); else if (r.status === 404 && r.body && r.body.error === 'not_found') gone.add(w.id); else break;   // the next check tries again
      }
      n = sent.size;
      if (n || gone.size) await postsBrowserKeep(postsBrowserMine().filter(w => !gone.has(w.id)).map(w => (sent.has(w.id) ? Object.assign({}, w, { sent: hash, faces: sent.get(w.id) }) : w)));
    } finally { postsBrowser.syncing = null; }
    return n;
  })();
}
// Signs browsers out: their ids, or 'all' (also those another linked PC let in).
async function postsBrowserEnd(ids) {
  const r = await relayCall('POST', '/v1/browsers', { end: ids });
  if (!r.ok) throw new Error(relayError(r));
  await postsBrowserKeep(ids === 'all' ? [] : postsBrowserMine().filter(w => !ids.includes(w.id)));
  postsBrowser.list = (postsBrowser.list || []).filter(b => ids !== 'all' && !ids.includes(b.id));
}
// Disconnecting from the relay: the browsers this PC let in go too. When the relay can't be told, their ids are kept
// (vault.webEnd) and it is told at the next mail check, once connected again; without that, every sign-in ends 90 days
// after it was made. Returns false when it still has to be told.
const postsBrowserOwed = () => (social.vault && Array.isArray(social.vault.webEnd) ? social.vault.webEnd : []);
async function postsBrowserLeave() {
  const ids = postsBrowserMine().map(w => w.id);
  if (!ids.length) return true;
  try { await postsBrowserEnd(ids); return true; } catch (e) {
    social.vault = Object.assign({}, social.vault, { web: [], webEnd: postsBrowserOwed().concat(ids).slice(-50) });
    await socialSaveVault();
    return false;
  }
}
async function postsBrowserSettle() {
  const ids = postsBrowserOwed();
  if (!ids.length || !(await relayCall('POST', '/v1/browsers', { end: ids })).ok) return;
  const vault = Object.assign({}, social.vault); delete vault.webEnd; social.vault = vault;
  await socialSaveVault();
}
async function postsBrowserLook() {
  postsBrowser.at = Date.now();
  const r = await relayCall('GET', '/v1/browsers');
  if (!r.ok || !r.body || !Array.isArray(r.body.browsers)) return;
  postsBrowser.list = r.body.browsers;
  // Those signed out there are forgotten here too.
  const known = new Set(r.body.browsers.map(b => b.id)), left = postsBrowserMine().filter(w => known.has(w.id) || Date.now() - w.made < 60000);
  if (left.length !== postsBrowserMine().length) await postsBrowserKeep(left);
}

// ---------- the You tab ----------
// The link is made first and pressed after: Pantheon's window hands a link to the browser only from the player's own click.
const POSTS_BROWSER_ASK_MS = 2500, POSTS_BROWSER_LINK_MS = 10 * 60000;
function postsBrowserWindow(phone) {
  let timer = null, link = null, done = false;
  // Closed without a yes: the link, and a browser that opened it, are put out.
  const w = socialWindow(phone ? 'Posts on my phone' : 'Posts in this PC\'s browser', () => {
    clearTimeout(timer);
    if (link && !done) relayCall('POST', '/v1/browsers', { end: [link.id] }).catch(() => null);
    postsBrowser.at = 0; socialRedraw();
  });
  const place = el('div', {}), start = Date.now();
  const show = (...kids) => place.replaceChildren(...kids);
  w.box.append(place, w.status);
  w.status.textContent = 'Asking the relay\u2026';
  const ask = b => {
    const yes = el('button', { class: 'btn btn-main', type: 'button' }, 'Yes, let it in'), no = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => w.close() }, 'No, keep it out');
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      try { await postsBrowserLetIn(link, b.pub); done = true; show(el('p', {}, 'Done. The posts show there in a moment.')); w.status.textContent = ''; } catch (e) { w.status.textContent = socialErr(e); yes.disabled = no.disabled = false; }
    };
    show(el('p', {}, el('b', {}, b.about || 'A browser'), ' wants in. Does it show this number?'), el('p', { class: 'social-code-mid', 'data-number': b.number }, b.number.slice(0, 3) + ' ' + b.number.slice(3)),
      el('p', { class: 'dim' }, 'Say yes only if your own browser shows the same number. If it says that the link has been used, somebody else opened it: press No and make a new one.'), el('div', { class: 'row-actions' }, yes, no));
    w.status.textContent = '';
  };
  const look = async () => {
    if (!w.box.isConnected || done) return;
    if (Date.now() - start > POSTS_BROWSER_LINK_MS) { show(); w.status.textContent = 'This link is more than 10 minutes old. Close this window and make a new one.'; return; }
    try { const b = await postsBrowserOpened(link); if (b) { ask(b); return; } } catch (e) { if (e.stop) { show(); w.status.textContent = e.message; return; } }   // others: asked again
    timer = setTimeout(look, POSTS_BROWSER_ASK_MS);
  };
  postsBrowserLink().then(l => {
    link = l; w.status.textContent = 'Waiting for the page to open\u2026';
    if (phone) {
      const canvas = el('canvas', { class: 'social-qr', role: 'img', 'aria-label': 'The link for your phone as a QR picture' });
      socialDrawQr(canvas, link.url, 480);
      show(el('p', {}, 'Point your phone\'s camera at this picture and open the link it shows. Press the button there, then come back here.'), canvas);
    } else show(el('p', {}, 'Open the page, press the button there, then come back here.'), el('div', { class: 'row-actions' }, el('a', { class: 'btn btn-main', href: link.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the page')));
    timer = setTimeout(look, POSTS_BROWSER_ASK_MS);
  }).catch(e => { w.status.textContent = socialErr(e); });
}
function postsBrowserSection() {
  if (!postsBrowserUrl()) return null;
  if (relay.session && Date.now() - postsBrowser.at > POSTS_BROWSER_LOOK_MS) postsBrowserLook().then(relayRedraw).catch(() => null);
  const mine = new Set(postsBrowserMine().map(w => w.id)), used = (postsBrowser.list || []).filter(b => b.used);
  const status = el('p', { class: 'share-status', role: 'status' }, postsBrowser.message);
  postsBrowser.message = '';
  const out = (ids, label) => {
    const b = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, label);
    b.onclick = async () => { b.disabled = true; try { await postsBrowserEnd(ids); postsBrowser.message = 'Signed out.'; socialRedraw(); } catch (e) { status.textContent = socialErr(e); b.disabled = false; } };
    return b;
  };
  return el('section', { class: 'card section', 'data-card': 'posts-browser' }, el('h2', {}, 'Posts in your browser'),
    el('p', {}, 'See your friends\' posts, and your own, live on a web page' + (relay.info.publicPosts ? ', with the public posts of other players' : '') + ': in this PC\'s browser or on your phone. There is no password. Pantheon lets a browser in with a link that works once, after you have said yes to it here.'),
    el('p', { class: 'dim' }, 'That browser can only read posts, for 90 days at most. Your friends\' posts stay sealed on the way: the page opens them in the browser, and the relay can\'t read them. Let in only browsers that are yours: your friends\' posts are in there too.'),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main btn-small', type: 'button', onclick: () => postsBrowserWindow(false) }, 'Open in this PC\'s browser'),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => postsBrowserWindow(true) }, 'Show a code for my phone')),
    used.length ? el('ul', { class: 'plain friends-list' }, ...used.map(b => el('li', { class: 'friend-row' },
      el('b', {}, b.about || 'A browser'),
      el('span', { class: 'dim' }, 'since ' + PantheonFormat.when(b.made, 'date') + ', last used ' + PantheonFormat.when(b.seen, 'date') + (mine.has(b.id) ? '' : ', let in by your other PC')), out([b.id], 'Sign out')))) : null,
    used.length > 1 ? el('div', { class: 'row-actions' }, out('all', 'Sign out all')) : null, status);
}
