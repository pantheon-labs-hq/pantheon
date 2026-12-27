// Mitra: players' profile pictures, the glyph each has chosen in Warframe (engine/social-profile.js says what is shared
// and why only an id). Asked by the owner on 2026-12-25.
// Mine comes from the account Pantheon has read (the game's own field for it), so a glyph changed in the game shows
// after the next time the account is read. It goes to friends who get the "Profile picture" part of the Sharing tab (all of
// them unless changed there), and with a friend request, so the one asked sees who asks.
// How it goes: as sealed mail to each friend, when it changed since they last got it, not as a feed part. This part is on
// by default, and a feed part's keys go out with relayShare, which would send a new friend every other part too, before
// the player ever shared anything. A friend taken off the part gets an empty one, so the picture goes from their PC.
'use strict';

HELP_KINDS.add('profile');
const faceMine = () => (typeof account !== 'undefined' && account && account.summary ? PantheonProfile.idOf(account.summary.glyph) : '');
const FACE_LOOK_MS = 60000, faces = { timer: null, busy: false };
// Sends my picture to each friend whose last one (social.me.faceSent) is not right any more. Nothing until the account is
// read, so a start without it never takes the picture away. Returns how many it went to.
async function faceTick() {
  if (faces.busy || typeof relayOn !== 'function' || !relayOn() || social.state !== 'ready' || !social.vault || !account || !account.summary) return 0;
  faces.busy = true;
  try {
    const readers = new Set(helpReaders('profile')), had = social.me.faceSent || {}, sent = {}, envs = [], now = Date.now();
    for (const c of (social.contacts && social.contacts.list) || []) {
      if (c.state !== 'friend' || !c.card) continue;
      const want = readers.has(c.id) ? faceMine() : '';
      if (want !== (had[c.id] || '')) envs.push(await requestsSeal('profile', PantheonProfile.part(want, now), c.card));
      if (want) sent[c.id] = want;
    }
    if (!envs.length) return 0;
    await socialPost('/api/social/out', envs);
    social.me = Object.assign({}, social.me, { faceSent: sent });
    await socialSaveMe();
    relaySync(false).catch(() => null);
    return envs.length;
  } finally { faces.busy = false; }
}
// A friend who is removed or blocked loses my picture too. Their card, which it is sealed to, goes with the removal, so
// the empty picture is sealed first; it waits in this PC's outbox when the relay is not connected.
async function faceTakeBack(id) {
  const had = social.me && social.me.faceSent, c = PantheonContacts.find(social.contacts, id);
  if (!had || !had[id] || !c || !c.card) return false;
  const left = Object.assign({}, had);
  delete left[id];
  try {
    await socialPost('/api/social/out', [await requestsSeal('profile', PantheonProfile.part('', Date.now()), c.card)]);
    social.me = Object.assign({}, social.me, { faceSent: left });
    await socialSaveMe();
    if (typeof relayOn === 'function' && relayOn()) relaySync(false).catch(() => null);
    return true;
  } catch (e) { return false; }   // the removal or block goes on all the same
}
const faceRemoveLocal = socialRemoveFriend, faceBlockLocal = socialBlock;
socialRemoveFriend = async function (id) { await faceTakeBack(id); return faceRemoveLocal(id); };
socialBlock = async function (id) { await faceTakeBack(id); return faceBlockLocal(id); };
function faceStart() {
  if (faces.timer || typeof PantheonActive === 'undefined') return;
  const run = () => faceTick().catch(() => null);
  faces.timer = typeof liveSubscribe === 'function' ? liveSubscribe('faces', FACE_LOOK_MS, run, { whenHidden: 'pause' }) : PantheonActive.every(FACE_LOOK_MS, run, { whenAway: 'run', whenHidden: 'pause' });
}
// The glyph that goes with a friend request or its answer: only while all friends get it.
const faceForRequest = () => (PantheonScopes.clean(socialSharing()).scopes.profile.audience === 'all' ? faceMine() : '');
// A player's glyph as last heard: mine, a friend's part, or what came with their request.
function faceOf(id) {
  if (social.vault && id === social.vault.dl.id) return faceMine();
  const c = PantheonContacts.find(social.contacts, id);
  if (c && c.state === 'blocked') return '';
  const theirs = PantheonProfile.clean(((helpFriendsStore()[id] || {}).profile || {}).data);
  if (theirs) return theirs.glyph;
  const asked = social.me ? PantheonRequests.findIn(social.me.requests, id) : null;
  return PantheonProfile.idOf((c && c.glyph) || (asked && asked.glyph));
}
// The round picture. o: { size: 's' (24 px) | 'm' (40) | 'l' (72), state: a presence state for the ring }. Decoration:
// the name always stands beside it, so it is hidden from screen readers.
function playerFace(id, name, o) {
  const P = PantheonProfile, opt = o || {}, glyph = faceOf(id), url = P.known(glyph, gameScreenRow(glyph)) ? PantheonPictures.pictureUrl(glyph) : null;
  const face = el('span', { class: 'face face-' + (opt.size || 'm') + ' no-names' + (opt.state ? ' face-is-' + opt.state : ''), 'aria-hidden': 'true' });
  const plain = () => { face.style.background = 'hsl(' + P.hue(id) + ',38%,30%)'; face.replaceChildren(P.letter(name)); };
  if (!url) { plain(); return face; }
  const img = el('img', { src: url, alt: '', decoding: 'async' });
  img.addEventListener('error', plain, { once: true });
  face.append(img);
  return face;
}
faceStart();
