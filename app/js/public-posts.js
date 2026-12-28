// Mitra: public posts (asked by the owner on 2026-12-27: the posts page "should show public and private posts once logged
// in"). A public post can be read by every player who is signed in on the posts page, never on the open web.
//
// What it does: gives the box to write a post (feed.js) the choice of who sees it, sends a public one, and lists my own
// public posts with a button to delete them. Other players' public posts are read, reported and hidden on the page.
// What it sends where: to the relay, unsealed, the words and the tag of a post for which I chose "Everyone who is signed
// in". The relay can read those, unlike a post for friends; it keeps them 90 days at most.
// What it refuses: to remember the choice (every new post starts with friends only), cards, more than 500 characters, and a
// relay that doesn't say public posts are open (info.publicPosts).
'use strict';

const publicPosts = { on: false, drawn: null, list: null, left: 0, at: 0, message: '' };
const PUBLIC_TEXT_MAX = 500, PUBLIC_LOOK_MS = 60000;
const publicPostsOpen = () => typeof relayOn === 'function' && relayOn() && !!(relay.info && relay.info.ok && relay.info.publicPosts);
// The choice holds only while the player can see it: it falls back to friends when the relay is away and when the Feed tab
// was left, so that a post never goes to strangers by a choice made earlier.
function publicPostsOn() {
  if (!publicPostsOpen() || (publicPosts.drawn && !publicPosts.drawn.isConnected)) publicPosts.on = false;
  return publicPosts.on;
}

async function publicPostSend(text, tag, card) {
  if (card) throw new Error('A public post is text only. Remove the card, or choose "My friends".');
  if (!requestsConductAgreed() && !await requestsConductWindow()) throw new Error('Agree to the rules first.');   // (requests.js) as before a first friend request
  const id = PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(16)));
  const r = await relayCall('POST', '/v1/public', { id, text: PantheonPosts.cleanText(text), tag: tag || '' });
  if (!r.ok) throw new Error(relayError(r));
  publicPosts.on = false; publicPosts.at = 0;
}
async function publicPostDelete(id) {
  const r = await relayCall('POST', '/v1/public', { remove: id });
  if (!r.ok) throw new Error(relayError(r));
  publicPosts.list = (publicPosts.list || []).filter(p => p.id !== id);
}
async function publicPostsLook() {
  publicPosts.at = Date.now();
  const r = await relayCall('GET', '/v1/public');
  if (!r.ok || !r.body || !Array.isArray(r.body.posts)) return;
  publicPosts.list = r.body.posts; publicPosts.left = Number(r.body.left) || 0;
}
// Who sees the post being written. Null while the relay has no public posts: then there is nothing to choose.
function publicPostsPick() {
  if (!publicPostsOpen()) return null;
  const pick = (on, label, about) => {
    const r = el('input', Object.assign({ type: 'radio', name: 'feed-who' }, publicPosts.on === on ? { checked: '' } : {}));
    r.addEventListener('change', () => { publicPosts.on = on; feedView.message = ''; socialRedraw(); });
    return el('label', { class: 'share-pick' }, r, el('span', {}, label, el('span', { class: 'dim' }, about)));
  };
  return publicPosts.drawn = el('div', { class: 'share-picks', role: 'radiogroup', 'aria-label': 'Who sees this post' },
    pick(false, 'My friends', 'Sealed: only they can read it.'),
    pick(true, 'Everyone who is signed in', 'Strangers and the relay can read it, with your name and friend code. Shown on the posts page for 90 days.'));
}
function publicPostsSection() {
  if (!publicPostsOpen()) return null;
  if (relay.session && Date.now() - publicPosts.at > PUBLIC_LOOK_MS) publicPostsLook().then(relayRedraw).catch(() => null);
  const list = publicPosts.list || [], status = el('p', { class: 'share-status', role: 'status' }, publicPosts.message);
  publicPosts.message = '';
  if (!list.length && !status.textContent) return null;
  return el('section', { class: 'section', 'data-section': 'public-posts' }, el('h2', {}, 'My public posts'),
    el('ul', { class: 'plain feed-list' }, ...list.map(p => {
      const b = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Delete');
      b.onclick = async () => {
        if (!await gameConfirm('Delete this public post? It goes from the posts page at once.', 'DELETE')) return;
        b.disabled = true;
        try { await publicPostDelete(p.id); publicPosts.message = 'Public post deleted.'; socialRedraw(); } catch (e) { status.textContent = socialErr(e); b.disabled = false; }
      };
      return el('li', { class: 'feed-card' }, el('div', { class: 'dim' }, [PantheonFormat.when(p.t, 'short'), PantheonPosts.tagLabel(p.tag), 'shown until ' + PantheonFormat.when(p.exp, 'date')].filter(Boolean).join(' \u00b7 ')),
        el('p', { class: 'feed-words' }, String(p.text)),
        p.hidden ? el('p', { class: 'dim' }, 'Hidden after reports, until a moderator has looked at it.') : null, el('div', { class: 'row-actions' }, b));
    })), status);
}
