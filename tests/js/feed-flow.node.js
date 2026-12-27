// The Feed tab's posts between made-up players over the made-up relay of requests-flow.node.js: app/js/feed.js run for
// each player in its own JavaScript context. No network, no helper, nothing real. A file of its own, so work on the
// request flow and on the feed do not meet in one file.
// Run: node tests/js/feed-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makePeer, relay, befriend, idOf } = require('./requests-flow.node.js');
const root = path.resolve(__dirname, '..', '..');

async function feedPeer(name) {
  const p = await makePeer(name);
  p.ctx.socialRemoveFriend = async id => { p.ctx.social.contacts = p.ctx.PantheonContacts.remove(p.ctx.social.contacts, id); await p.ctx.socialDropFrom(id); };   // as social.js
  p.ctx.gameScreenRow = id => (/MadeUp/.test(id) ? { category: 'Cosmetic' } : null);
  for (const f of ['app/js/engine/social-posts.js', 'app/js/engine/social-threads.js', 'app/js/engine/share.js', 'app/js/engine/social-cards.js', 'app/js/engine/social-profile.js', 'app/js/engine/social-milestones.js', 'app/js/faces.js', 'app/js/engine/social-finder.js', 'app/js/finder.js', 'app/js/feed.js', 'app/js/milestones.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), p.ctx, { filename: f });
  p.give = (audience, chosen) => { p.ctx.social.me.sharing = { scopes: { posts: { audience, chosen: chosen || [] } } }; };
  p.feed = () => vm.runInContext('feedFriends()', p.ctx).flatMap(f => f.data.posts.map(x => ({ from: f.name, text: x.text, edited: x.edited > 0, id: x.id })));
  p.mine = () => vm.runInContext('feedMine()', p.ctx);
  return p;
}
const words = p => p.feed().map(x => x.text).join('|');
const pass = async (from, ...to) => { await from.check(); for (const t of to) await t.readFriends(); };
const fails = async fn => { try { await fn(); return ''; } catch (e) { return String(e && e.message || e); } };

const tests = [];
const T = (name, fn) => tests.push({ name, fn });
let ana, bo, cy, dax;   // Ana is friends with Bo and Cy, not with Dax

T('nobody gets posts by default: a post is refused, nothing is kept and nothing goes out', async () => {
  ana = await feedPeer('Ana'); bo = await feedPeer('Bo'); cy = await feedPeer('Cy'); dax = await feedPeer('Dax');
  await befriend(ana, bo); await befriend(ana, cy);
  const said = await fails(() => ana.ctx.feedPost('hello', ''));
  await vm.runInContext('helpTick()', ana.ctx);
  return /Nobody gets your posts/.test(said) && ana.mine().length === 0 && ana.outbox.length === 0;
});
T('a post to all friends reaches each friend, sealed, and not a stranger', async () => {
  ana.give('all');
  const r = await ana.ctx.feedPost('My Saryn build', 'build');
  const wire = JSON.stringify(ana.outbox);
  await pass(ana, bo, cy, dax);
  return r.sent && !wire.includes('Saryn') && words(bo) === 'My Saryn build' && bo.feed()[0].from === 'Ana' && words(cy) === 'My Saryn build' && dax.feed().length === 0;
});
T('a second post joins the first in the same slot', async () => {
  await ana.ctx.feedPost('Second', '');
  await pass(ana, bo, cy);
  const slots = new Set(relay.published.filter(x => x.from === 'Ana').map(x => x.slot));
  return bo.feed().length === 2 && slots.size === 1 && bo.store.length === 0;
});
T('an edit shows the new words marked edited; a delete takes the post from friends, the last one too', async () => {
  const [second, first] = ana.mine();
  await ana.ctx.feedEdit(first.id, 'My better Saryn', 'build');
  await pass(ana, bo, cy);
  const e = bo.feed().find(x => x.id === first.id);
  await ana.ctx.feedDelete(second.id); await pass(ana, bo, cy);
  const one = words(bo);
  await ana.ctx.feedDelete(first.id); await pass(ana, bo, cy);
  const kept = bo.ctx.localStorage.getItem('pantheon.help.friends') || '';
  return e.text === 'My better Saryn' && e.edited && one === 'My better Saryn' && bo.feed().length === 0 && cy.feed().length === 0 && !kept.includes('Saryn');
});
T('a post to chosen friends only: the friend not chosen cannot read it', async () => {
  dax = await feedPeer('Dee'); const eve = await feedPeer('Eve'), flo = await feedPeer('Flo');
  await befriend(dax, eve); await befriend(dax, flo);
  dax.give('chosen', [idOf(eve)]);
  await dax.ctx.feedPost('Only for Eve', '');
  await pass(dax, eve, flo);
  return words(eve) === 'Only for Eve' && flo.feed().length === 0;
});
T('written while not connected, a post is kept and goes out at a later look', async () => {
  ana.ctx.relayOn = () => false;
  const r = await ana.ctx.feedPost('Later', '');
  await pass(ana, bo);
  const before = bo.feed().length;
  ana.ctx.relayOn = () => true;
  ana.ctx.social.me.help.posts.at -= 11 * 60000;   // the last one went out over 10 minutes ago
  await vm.runInContext('helpTick()', ana.ctx);
  await pass(ana, bo);
  return !r.sent && before === 0 && words(bo) === 'Later';
});
T('a failed send keeps the post', async () => {
  const post = ana.ctx.socialPost;
  ana.ctx.socialPost = async () => { throw new Error('HTTP 500'); };
  const r = await ana.ctx.feedPost('Kept', '');
  ana.ctx.socialPost = post;
  return !r.sent && ana.mine()[0].text === 'Kept';
});
T('posts from a friend\'s second PC (another scope) stand beside the first PC\'s; an older copy changes nothing', async () => {
  const now = Date.now(), from = idOf(ana), had = words(bo);
  const list = (id, text) => ({ posts: [{ id, text, tag: '', at: now, edited: 0 }], updated: now });
  await bo.ctx.requestsOnFriendContent({ kind: 'posts', from, scope: 'pc-two', t: now, data: list('z', 'From my laptop') }, now);
  await bo.ctx.requestsOnFriendContent({ kind: 'posts', from, scope: 'pc-two', t: now - 5, data: list('y', 'older') }, now);
  const both = words(bo);
  await bo.ctx.requestsOnFriendContent({ kind: 'posts', from, scope: 'pc-two', t: now + 1, data: { posts: [], updated: now } }, now);
  return had === 'Later' && both.split('|').sort().join() === 'From my laptop,Later' && words(bo) === 'Later';
});
T('a muted, removed or blocked friend\'s posts are not shown', async () => {
  await bo.ctx.requestsSetMute(idOf(ana), true);
  const muted = bo.feed().length;
  await bo.ctx.requestsSetMute(idOf(ana), false);
  const back = bo.feed().length;
  await bo.ctx.socialBlock(idOf(ana));
  return muted === 0 && back === 1 && bo.feed().length === 0;
});

const GLYPH = '/Lotus/Types/StoreItems/AvatarImages/MadeUp';
const wears = (p, g) => { p.ctx.account = { summary: { glyph: g } }; };
const sees = (p, other) => p.ctx.faceOf(idOf(other));
T('profile picture: goes with a request and its answer, then to friends as it changes; an account not read sends nothing; turned off, it goes from friends', async () => {
  const gus = await feedPeer('Gus'), hal = await feedPeer('Hal');
  wears(gus, GLYPH + 'One'); wears(hal, GLYPH + 'Two');
  gus.agree();
  await gus.ctx.requestsSend(hal.card(), 'hi');
  await hal.check();
  const asked = sees(hal, gus);
  await hal.ctx.requestsAccept(idOf(gus)); await hal.check(); await gus.check();
  const answered = sees(gus, hal), kept = sees(hal, gus);
  wears(gus, GLYPH + 'Three');
  await gus.ctx.faceTick(); await pass(gus, hal);
  const changed = sees(hal, gus);
  gus.ctx.account = null;
  await gus.ctx.faceTick(); await pass(gus, hal);
  const still = sees(hal, gus), parts = relay.published.filter(x => x.from === 'Gus').length;   // no feed part, so no full share
  wears(gus, GLYPH + 'Three'); gus.ctx.social.me.sharing = { scopes: { profile: { audience: 'nobody', chosen: [] } } };
  const went = await gus.ctx.faceTick() + '' + await gus.ctx.faceTick(); await pass(gus, hal);
  const off = sees(hal, gus);
  return [asked, answered, kept, changed, still, off, parts, went].map(x => String(x).replace(GLYPH, '')).join() === 'One,Two,One,Three,Three,,0,10' || [asked, answered, kept, changed, still, off, parts, went].join();
});
T('profile picture: turned off, it goes neither to friends nor with a request; an id that is not a glyph\'s is not taken', async () => {
  const ivy = await feedPeer('Ivy'), jo = await feedPeer('Jo'), kim = await feedPeer('Kim');
  wears(ivy, GLYPH + 'One'); ivy.ctx.social.me.sharing = { scopes: { profile: { audience: 'nobody', chosen: [] } } };
  ivy.agree();
  await ivy.ctx.requestsSend(jo.card(), 'hi'); await jo.check();
  const asked = sees(jo, ivy);
  await befriend(ivy, kim); await ivy.ctx.faceTick(); await pass(ivy, kim);
  const none = sees(kim, ivy), now = Date.now();
  await kim.ctx.requestsOnFriendContent({ kind: 'profile', from: idOf(ivy), scope: 's', t: now, data: { glyph: 'https://example.com/x.png', updated: now } }, now);
  return asked === '' && none === '' && sees(kim, ivy) === '';
});

T('profile picture: a friend who is removed or blocked loses it; the next look sends nothing more', async () => {
  const ann = await feedPeer('Ann'), cat = await feedPeer('Cat'), dot = await feedPeer('Dot');
  await befriend(ann, cat); await befriend(ann, dot);
  wears(ann, GLYPH + 'One');
  await ann.ctx.faceTick(); await pass(ann, cat, dot);
  const had = sees(cat, ann) && sees(dot, ann);
  await ann.ctx.socialRemoveFriend(idOf(cat)); await ann.ctx.socialBlock(idOf(dot));
  await pass(ann, cat, dot);
  return !!had && sees(cat, ann) === '' && sees(dot, ann) === '' && await ann.ctx.faceTick() === 0 && Object.keys(ann.ctx.social.me.faceSent).length === 0;
});

// Lil posts; Max and Ned are Lil's friends, not each other's.
let lil, max, ned, post;
const thread = (p, owner) => vm.runInContext('feedFriends()', p.ctx).filter(f => f.id === idOf(owner))[0].data.posts.find(x => x.id === post);
// A round: a friend's mail reaches Lil, whose Pantheon sends the thread on (asked to here, not waiting for the 2 minutes between sends).
const round = async (...from) => { for (const p of from) await p.check(); await lil.readFriends(); await lil.ctx.helpPublish('posts', true); await pass(lil, max, ned); };
T('a comment and a reaction reach the writer sealed, then all who get the post; who reacted is not told', async () => {
  lil = await feedPeer('Lil'); max = await feedPeer('Max'); ned = await feedPeer('Ned');
  await befriend(lil, max); await befriend(lil, ned);
  lil.give('all'); post = (await lil.ctx.feedPost('My Saryn', '')).post.id; await pass(lil, max, ned);
  await max.ctx.feedComment(idOf(lil), post, 'Try Molt'); await max.ctx.feedReact(idOf(lil), post, 'fire');
  const wire = JSON.stringify(max.outbox), waits = vm.runInContext('PantheonThreads', max.ctx).shown(thread(max, lil), max.ctx.social.me.said, idOf(max)).map(c => c.waiting).join();
  await round(max);
  const n = thread(ned, lil), c = n.comments[0];
  return !wire.includes('Molt') && waits === 'true' && c.text === 'Try Molt' && c.name === 'Max' && c.from === idOf(max) && JSON.stringify(n.reacts) === '{"fire":1}' && max.ctx.social.me.said.comments[0].seen === true;
});
T('comments are deleted by who wrote them or by the post\'s writer, nobody else; a reaction is taken back', async () => {
  await ned.ctx.feedComment(idOf(lil), post, 'Nice one'); await round(ned);
  const [first, second] = thread(max, lil).comments;
  await ned.ctx.feedUncomment(idOf(lil), post, first.id); await round(ned);
  const kept = thread(max, lil).comments.length;
  await max.ctx.feedUncomment(idOf(lil), post, first.id); await max.ctx.feedReact(idOf(lil), post, ''); await round(max);
  const one = thread(ned, lil);
  await lil.ctx.feedUncomment('', post, second.id); await round();
  return kept === 2 && one.comments.map(c => c.text).join() === 'Nice one' && !one.reacts && !thread(max, lil).comments;
});
T('comments off: none is taken; a friend who does not get posts, is muted or is a stranger adds nothing', async () => {
  await lil.ctx.feedSave(vm.runInContext('PantheonThreads', lil.ctx).setClosed(lil.mine(), post, true)); await pass(lil, max, ned);
  const told = thread(max, lil).closed;
  await max.ctx.feedComment(idOf(lil), post, 'late'); await round(max);
  const off = (lil.mine()[0].comments || []).length;
  await lil.ctx.feedSave(vm.runInContext('PantheonThreads', lil.ctx).setClosed(lil.mine(), post, false));
  await lil.ctx.requestsSetMute(idOf(max), true); await max.ctx.feedComment(idOf(lil), post, 'muted'); await round(max);
  await lil.ctx.requestsSetMute(idOf(max), false);
  lil.give('chosen', [idOf(max)]); await ned.ctx.feedComment(idOf(lil), post, 'not a reader'); await round(ned); lil.give('all');
  await lil.ctx.requestsOnFriendContent({ kind: 'post.comment', from: idOf(ana), t: Date.now(), data: { post, id: 'x', text: 'stranger' } }, Date.now());
  return told === true && off === 0 && (lil.mine()[0].comments || []).length === 0;
});
T('a post with a build card and no words reaches a friend, the build whole and its notes left out', async () => {
  const B = '/Lotus/Weapons/MadeUp/Rifle', C = vm.runInContext('PantheonCards', lil.ctx);
  const card = C.ofBuild('W', { id: 'abc12345', name: 'Crit', notes: 'my secret', weapon: B, mods: [{ id: '/Lotus/Upgrades/MadeUp', rank: 5 }, null] });
  const r = await lil.ctx.feedPost('', 'build', card); await pass(lil, max, ned);
  const got = vm.runInContext('feedFriends()', ned.ctx)[0].data.posts.find(x => x.id === r.post.id), b = C.build(got.card);
  await lil.ctx.feedDelete(r.post.id); await pass(lil, max, ned);
  return got.text === '' && b.item === B && b.name === 'Crit' && b.mods.length === 1 && b.build.notes === '';
});
T('several comments at once go out in one send, and the next waits for two minutes', async () => {
  lil.ctx.social.me.help.posts.at = 0; lil.outbox.length = 0;
  vm.runInContext('clearTimeout(feedSoon.timer); feedSoon.timer = null; feedSoon.sent = 0;', lil.ctx);
  for (const t of ['one', 'two', 'three']) await ned.ctx.feedComment(idOf(lil), post, t);
  await ned.check(); await lil.readFriends();
  const n = lil.outbox.length, waiting = vm.runInContext('!!feedSoon.timer', lil.ctx), had = lil.mine()[0].comments.length;
  for (const c of lil.mine()[0].comments.slice()) await lil.ctx.feedUncomment('', post, c.id);
  await round();
  return n === 1 && waiting && had === 3;
});
T('a removed or blocked friend\'s comments and reactions stop going out', async () => {
  await max.ctx.feedComment(idOf(lil), post, 'from Max'); await max.ctx.feedReact(idOf(lil), post, 'gg'); await round(max);
  const before = thread(ned, lil).comments.length;
  await lil.ctx.socialBlock(idOf(max));
  await lil.ctx.helpPublish('posts', true); await pass(lil, ned);
  return before === 1 && !thread(ned, lil).comments && !thread(ned, lil).reacts;
});

// ---- the squad finder (finder.js): Pia is friends with everyone; Quin, Rex, Sam and Tom are friends with Pia only. ----
let pia, quin, rex, sam, tom;
const fin = (p, code) => vm.runInContext(code, p.ctx);
const where = p => fin(p, 'finderWhere()').step;
const inSquad = p => (fin(p, 'squadsMine()') || { joined: [] }).joined.map(j => j.name).sort().join();
const finders = async n => { const a = []; for (const x of n) { const p = await feedPeer(x); p.ctx.social.me.sharing = { scopes: { squads: { audience: 'all' } } }; a.push(p); } return a; };
// Rounds of mail among the players, each looking at what is next, as their timers do.
const rounds = async (n, ...ps) => { for (let i = 0; i < n; i++) for (const p of ps) { await p.readFriends(); await p.ctx.finderRun(); await p.check(); } };
const look = (p, act, bring) => p.ctx.finderStart({ act: act || 'eidolon', bring: bring || [], mins: 30 });
// The clock of these players, moved on by ms.
const later = (ms, ...ps) => { for (const p of ps) fin(p, '{ const real = Date.now.bind(Date); Date.now = () => real() + ' + ms + '; }'); };
T('squad finder: friends who look for the same come together, the first leads, each by sealed mail; another activity stays out', async () => {
  [pia, quin, rex, sam, tom] = await finders(['Pia', 'Quin', 'Rex', 'Sam', 'Tom']);
  for (const p of [quin, rex, sam, tom]) await befriend(pia, p);
  const all = [pia, quin, rex, sam, tom];
  await look(pia, 'eidolon', ['heal']); await rounds(1, ...all);
  await look(quin, 'eidolon', ['damage']); await look(tom, 'sortie');
  const wire = JSON.stringify(quin.outbox);
  await rounds(3, ...all);
  return inSquad(pia) === 'Quin' && where(quin) === 'wait' && where(pia) === 'look' && where(tom) === 'look' && !fin(quin, 'finderPost()') && !/eidolon|damage/i.test(wire)
    && fin(pia, 'finderPost()').find.roles[idOf(quin).slice(0, 11)].join() === 'damage';
});
T('squad finder: a full squad is asked, Ready from all starts it, and only the leader gets the invite lines', async () => {
  const all = [pia, quin, rex, sam];
  await look(rex); await look(sam); await rounds(3, ...all);
  const asked = all.map(where).join();
  await pia.ctx.finderReady(); await quin.ctx.finderReady(); await rex.ctx.finderReady(); await rounds(2, ...all);
  const three = where(pia);
  await sam.ctx.finderReady(); await rounds(2, ...all);
  const lines = pia.ctx.PantheonSquads.invites(fin(pia, 'finderPost()')).sort().join();
  const go = all.map(where).join();
  for (const p of all) await p.ctx.finderStop(''); await rounds(1, ...all, tom);
  return asked === 'ready,ready,ready,ready' && three === 'ready' && go === 'go,go,go,go' && lines === '/invite Quin,/invite Rex,/invite Sam' && all.map(where).join() === 'pick,pick,pick,pick';
});
T('squad finder: two searches put up at the same moment settle on one leader; who leaves frees the place', async () => {
  const all = [pia, quin];
  await look(pia); await look(quin); await rounds(4, ...all);
  const one = [where(pia), where(quin)].sort().join(), lead = inSquad(pia) ? pia : quin, other = lead === pia ? quin : pia;
  await other.ctx.finderStop(''); await rounds(2, ...all);
  const left = inSquad(lead);
  await lead.ctx.finderStop(''); await rounds(2, ...all);
  return one === 'look,wait' && left === '' && fin(other, 'squadsFriends()').length === 0;
});
T('squad finder: "I\'m in" on a friend\'s search joins it without a search of one\'s own; the leader can go on without someone', async () => {
  await look(pia); await rounds(1, pia, quin);
  const post = fin(quin, 'finderPosts()')[0];
  await quin.ctx.finderPick(post.id, post.post); await rounds(2, pia, quin);
  const had = inSquad(pia) === 'Quin' && where(quin) === 'wait';
  await pia.ctx.finderWithout(idOf(quin).slice(0, 11)); await rounds(3, pia, quin);
  fin(pia, 'social.me.finder.no = []');   // (the next test wants Quin back)
  return had && inSquad(pia) === '' && where(quin) === 'pick' && !fin(quin, 'squadsFriends()').some(x => x.post.joined.length);
});
T('squad finder: a friend who does not press Ready is left out and stops looking; the rest look on; a blocked friend is out at once', async () => {
  const all = [pia, quin, rex];
  await look(quin); await look(rex); await rounds(3, ...all);   // (Pia still looks)
  const both = inSquad(pia);
  await pia.ctx.finderGoWith(); await rounds(1, ...all); await quin.ctx.finderReady(); await rounds(1, ...all);
  later(121000, ...all); await rounds(3, ...all);
  const rest = inSquad(pia), away = where(rex) + fin(rex, 'finderMine()').why;
  await pia.ctx.socialBlock(idOf(quin)); await pia.ctx.finderRun();
  return both === 'Quin,Rex' && rest === 'Quin' && away === 'pickaway' && inSquad(pia) === '';
});
T('squad finder: a leader whose Pantheon is closed is given up after 90 seconds; nobody found in half an hour ends the search', async () => {
  const [una, vic] = await finders(['Una', 'Vic']); await befriend(una, vic);
  await look(una); await una.check(); await vic.readFriends();
  await look(vic); const asks = where(vic);
  later(91000, vic); await vic.ctx.finderRun(); const own = where(vic);
  later(31 * 60000, vic); await vic.ctx.finderRun();
  return asks === 'ask' && own === 'look' && where(vic) === 'pick' && fin(vic, 'finderMine()').why === 'time' && fin(vic, 'squadsMine()').state === 'cancelled';
});
// Relic cracking: what each made-up player holds.
const holds = (p, ...names) => { const owned = names.map(relic => ({ relic, ref: 'intact', n: 2 })); fin(p, 'finder.hold = null'); p.ctx.helpRelicsMine = () => ({ owned, needs: [], updated: 1 }); p.ctx.helpRewardsOf = () => []; };
const crack = (p, era, hard, relic) => p.ctx.finderStart({ act: 'relics', bring: [], mins: 30, crack: { era, hard: !!hard, relic: relic || '' } });
T('squad finder, relics: friends who hold a relic in common come together, and the post then names what all of them hold; others stay out', async () => {
  const [wes, xia, yan, zed] = await finders(['Wes', 'Xia', 'Yan', 'Zed']); for (const p of [xia, yan, zed]) await befriend(wes, p);
  const all = [wes, xia, yan, zed], names = () => fin(wes, 'finderPost()').find.crack.relics.join();
  holds(wes, 'Lith A1', 'Lith B2', 'Lith C3', 'Axi A1'); holds(xia, 'Lith B2', 'Lith C3', 'Neo N1'); holds(yan, 'Lith A1'); holds(zed, 'Meso M1');
  await crack(wes, 'Lith'); await rounds(1, ...all); await crack(xia, 'Lith'); await rounds(3, ...all);
  const two = inSquad(wes) + ' ' + names(), wire = JSON.stringify(xia.outbox) + JSON.stringify(wes.outbox);
  await crack(yan, 'Lith'); await rounds(3, ...all);
  const out = inSquad(wes) === 'Xia' && where(yan) === 'look';
  let none = ''; try { await crack(zed, 'Lith'); } catch (e) { none = e.message; }
  let miss = ''; try { await zed.ctx.finderPick(idOf(wes), fin(zed, 'finderPosts()')[0].post); } catch (e) { miss = e.message; }
  await xia.ctx.finderStop(''); await rounds(3, ...all);
  return two === 'Xia Lith B2,Lith C3' && !/Lith/.test(wire) && out && /no Lith relic/.test(none) && /no Lith relic/.test(miss) && names() === 'Lith A1' && inSquad(wes) === 'Yan';
});
T('squad finder, relics: one relic picked asks for that one only; "I\'m in" sends what I hold; Steel Path and normal stay apart', async () => {
  const [abe, bea, cal] = await finders(['Abe', 'Bea', 'Cal']); for (const p of [bea, cal]) await befriend(abe, p);
  holds(abe, 'Axi A1', 'Axi B1'); holds(bea, 'Axi A1', 'Axi B1'); holds(cal, 'Axi A1', 'Axi B1');
  await crack(abe, 'Axi', true, 'Axi B1'); await crack(cal, 'Axi', false); await rounds(3, abe, bea, cal);
  const apart = inSquad(abe) === '' && where(cal) === 'look', post = fin(bea, 'finderPosts()')[0];
  await bea.ctx.finderPick(post.id, post.post); await rounds(2, abe, bea, cal);
  const c = fin(abe, 'finderPost()').find.crack;
  return apart && inSquad(abe) === 'Bea' && c.relics.join() === 'Axi B1' && c.hard === true && c.part === false && where(bea) === 'wait';
});
T('automatic posts: off until turned on; then what is new goes to friends once, and can be taken back; another account and a kind switched off post nothing', async () => {
  const dia = await feedPeer('Dia'), eli = await feedPeer('Eli'); await befriend(dia, eli);
  let now = { acc: 'a', rank: 10, sets: { all: ['Madeup Prime', 'Other Prime'], done: [] } };
  const look = async o => { now = Object.assign({}, now, o); dia.ctx.milesSeen = () => Object.assign({ now: Date.now(), missions: at => ({ list: [], at }) }, now); fin(dia, 'miles.acc = null'); return dia.ctx.milesTick(); };
  const got = async () => { await pass(dia, eli); return eli.ctx.feedFriends().flatMap(f => f.data.posts).map(p => p.text + (p.auto ? '*' : '')).sort().join('|'); };
  dia.ctx.account = {}; dia.ctx.accountMissions = [];
  await look({}); dia.ctx.social.me.sharing = { scopes: { posts: { audience: 'all' } } }; await look({ rank: 11 });
  const off = fin(dia, 'feedMine()').length;
  await dia.ctx.milesSet({ set: true, rank: true, drop: true }); await look({}); const old = fin(dia, 'feedMine()').length;
  const one = await look({ rank: 12, sets: { all: now.sets.all, done: [{ id: '/Lotus/Powersuits/Madeup/MadeupPrime', name: 'Madeup Prime' }] } }), again = await look({}), seen = await got();
  const other = await look({ acc: 'b', rank: 30 }); await look({ acc: 'a', rank: 12 });
  await dia.ctx.feedDelete(fin(dia, 'feedMine()').find(p => p.auto === 'rank').id); const after = await look({}), left = await got();
  await dia.ctx.milesSet({ set: true, rank: false, drop: true }); const quiet = await look({ rank: 13 });
  await dia.ctx.milesSet({ set: true, rank: true, drop: true }); const late = await look({});
  return off === 0 && old === 0 && one === 2 && again === 0 && seen === 'Completed Madeup Prime.*|Reached Mastery Rank 12.*' && other === 0 && after === 0 && left === 'Completed Madeup Prime.*' && quiet === 0 && late === 0;
});

(async () => {
  let ok = 0;
  for (const t of tests) {
    let r;
    try { r = await t.fn(); } catch (e) { r = 'threw ' + (e && e.stack || e); }
    if (r === true) ok++; else console.log('FAIL ' + t.name + ' -> ' + r);
  }
  console.log(ok + '/' + tests.length);
  process.exit(ok === tests.length ? 0 : 1);
})();
