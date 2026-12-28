// Mitra: automatic posts (social step 4), asked by the owner on 2026-12-25. engine/social-milestones.js says what counts.
//
// What it does: once the player turned it on, on the Feed tab, a finished Prime set, a new Mastery Rank and a rare drop
// become posts by themselves, each kind with its own switch. It looks at the account and the missions Pantheon has read
// anyway, when they changed; it reads nothing more.
// What it sends where: an ordinary post (feed.js), to the friends who get posts. Nothing while nobody does.
// What it keeps: social.me.miles { on: { set, rank, drop }, asked, base (what was seen last), posted (times) }.
// What it refuses: posting anything from before it was turned on, from another account than the one it was turned on
// for, or more than five posts a day.
'use strict';

const MILES_LOOK_MS = 60000, miles = { timer: null, busy: false, acc: null, missions: null, picks: { set: true, rank: true, drop: true }, toAll: true };
const milesMine = () => (social.me && social.me.miles) || {};
const milesOn = () => PantheonMilestones.KINDS.some(k => (milesMine().on || {})[k.id] === true);
async function milesSave(m) { social.me = Object.assign({}, social.me, { miles: Object.assign({}, milesMine(), m) }); await socialSaveMe(); }
const milesRow = id => (typeof catalogueById !== 'undefined' && catalogueById && catalogueById.get(id)) || null;
// How things stand now, or null while the account or the game's data is not read.
function milesSeen() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, P = PantheonProgress;
  if (!meta || !account || !account.summary || typeof gameFiles === 'undefined' || !gameFiles || !gameFiles.ExportRecipes) return null;
  const rare = (relic, reward) => {
    const row = gameScreenRow(relic) || gameScreenRow(String(relic).replace(/(Silver|Gold|Platinum)$/, 'Bronze')), mine = gameScreenRow(reward), hit = row && PantheonRelics.rewards(row, 'Intact', { row: gameScreenRow }).find(r => r.id === (mine ? mine.id : reward) || r.id === reward);
    return hit && hit.rarity === 'RARE' && PantheonRelics.setOf(hit.name) ? { id: hit.id, name: hit.name } : null;
  };
  const legendary = id => { const r = milesRow(id); return r && r.entry && String(r.entry.rarity).toUpperCase() === 'LEGENDARY' ? { id, name: r.name } : null; };
  return { acc: meta.key, rank: account.summary.mr, now: Date.now(), missions: since => PantheonMilestones.drops(accountMissions, since, { now: Date.now(), rare, legendary }),
    sets: PantheonMilestones.primeSets({ recipes: gameFiles.ExportRecipes.ExportRecipes, nameOf: id => { const r = milesRow(id); return r && P.masteryRule(r) ? r.name : ''; }, owned: id => P.ownedCount(account, id) }) };
}
// The same milestone read by two linked PCs is one post: its id comes from the milestone, not from chance.
async function milesId(key) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pantheon milestone|' + social.vault.dl.id + '|' + key));
  return PantheonSocialCodes.b64u(new Uint8Array(h).slice(0, 16));
}
// One look. Returns how many posts it made.
async function milesTick() {
  const M = PantheonMilestones, m = milesMine();
  if (miles.busy || social.state !== 'ready' || !social.vault || !milesOn() || (miles.acc === account && miles.missions === accountMissions)) return 0;
  miles.busy = true;
  try {
    const from = [account, accountMissions], seen = milesSeen();
    if (!seen || (m.base && m.base.acc !== seen.acc)) return 0;   // another account on this PC: not the one it was turned on for
    const r = M.compare(m.base, seen), c = M.choose(helpReaders('posts').length ? r.news : [], m.on, m.posted, seen.now), said = [];
    for (const n of c.go) {
      const id = await milesId(n.key);
      if (feedMine().some(p => p.id === id)) continue;
      const got = PantheonPosts.add(feedMine(), { id, text: n.text, tag: '', auto: n.kind, card: n.item ? { k: 'item', id: n.item.id, name: n.item.name } : null, now: Date.now() });
      if (!got.ok) continue;
      // Kept before it is sent, with what was seen, so nothing is ever posted twice.
      social.me = Object.assign({}, social.me, { posts: got.list });
      said.push(n.text);
    }
    if (said.length || JSON.stringify(r.base) !== JSON.stringify(m.base)) await milesSave({ base: r.base, posted: c.posted.concat(said.map(() => seen.now)) });
    if (!r.wait) [miles.acc, miles.missions] = from;
    if (!said.length) return 0;
    await feedSave(feedMine());
    if (typeof deskNotify === 'function') deskNotify('mile-' + seen.now, 'Posted to your friends: ' + said.join(' ') + ' You can take it back on the Feed.', () => feedGo('feed'));
    socialRedraw();
    return said.length;
  } finally { miles.busy = false; }
}
function milesStart() {
  if (miles.timer || typeof PantheonActive === 'undefined') return;
  const run = () => milesTick().catch(() => null);
  miles.timer = typeof liveSubscribe === 'function' ? liveSubscribe('milestones', MILES_LOOK_MS, run, { whenHidden: 'pause' }) : PantheonActive.every(MILES_LOOK_MS, run, { whenAway: 'run', whenHidden: 'pause' });
}
// Switches kinds on or off. From all off, what was seen before counts no more: it starts from now, for this account.
async function milesSet(on) {
  const fresh = !milesOn();
  await milesSave(Object.assign({ on, asked: true }, fresh ? { base: null } : {}));
  miles.acc = miles.missions = null;
  await milesTick();
}

// ---------- the page ----------
// On the Feed tab: the question once, then the switches in a closed box.
function milesSection() {
  const M = PantheonMilestones, m = milesMine(), status = el('p', { class: 'share-status', role: 'status' }), friends = socialFriends().length, readers = helpReaders('posts').length;
  const tick = (k, on, set) => { const b = el('input', Object.assign({ type: 'checkbox' }, on ? { checked: '' } : {})); b.addEventListener('change', () => set(b.checked, b)); return el('label', { class: 'share-pick' }, b, el('span', {}, k.label)); };
  const tell = 'Pantheon posts what you reached, never where or with whom you played. You can take each post back.';
  if (!m.asked) {
    if (!friends) return null;
    const toAll = readers ? null : el('input', Object.assign({ type: 'checkbox' }, miles.toAll ? { checked: '' } : {}));
    if (toAll) toAll.addEventListener('change', () => { miles.toAll = toAll.checked; });
    const act = (label, fn, main) => el('button', { class: 'btn btn-small ' + (main ? 'btn-main' : 'btn-secondary'), type: 'button', onclick: async () => { try { await fn(); socialRedraw(); } catch (e) { status.textContent = socialErr(e); } } }, label);
    return el('section', { class: 'feed-box feed-miles' }, el('h2', {}, 'Share your milestones?'), el('p', {}, tell),
      ...M.KINDS.map(k => tick(k, miles.picks[k.id], v => { miles.picks[k.id] = v; })),
      toAll ? el('label', { class: 'share-pick' }, toAll, el('span', {}, 'All my friends get my posts (change it on the Sharing tab)')) : null,
      el('div', { class: 'row-actions' }, act('Turn on', async () => { if (toAll && toAll.checked) await socialSetAudience('posts', 'all'); await milesSet(Object.assign({}, miles.picks)); }, true), act('No thanks', () => milesSave({ asked: true, on: {} }))), status);
  }
  const on = m.on || {}, n = M.KINDS.filter(k => on[k.id]).length;
  return el('details', { class: 'feed-box feed-miles' }, el('summary', {}, 'Automatic posts: ' + (n ? n + ' of ' + M.KINDS.length + ' on' : 'off')), el('p', { class: 'dim' }, tell + ' At most ' + M.DAY_MAX + ' a day.' + (n && !readers ? ' Nobody gets your posts yet, so nothing is posted: choose friends for "Posts" on the Sharing tab.' : '')),
    ...M.KINDS.map(k => tick(k, on[k.id], async (v, b) => { try { await milesSet(Object.assign({}, milesMine().on, { [k.id]: v })); b.closest('details').querySelector('summary').textContent = 'Automatic posts: ' + (milesOn() ? M.KINDS.filter(x => milesMine().on[x.id]).length + ' of ' + M.KINDS.length + ' on' : 'off'); } catch (e) { b.checked = !v; status.textContent = socialErr(e); } })), status);
}
milesStart();
