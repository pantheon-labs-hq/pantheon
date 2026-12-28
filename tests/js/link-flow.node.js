// The link between two friends' trade lists (app/js/trade-link.js) and the trade board, between made-up players over the
// made-up relay of requests-flow.node.js. Made-up accounts and items; no network, no helper.
// Run: node tests/js/link-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makePeer, relay, befriend, idOf } = require('./requests-flow.node.js');
const root = path.resolve(__dirname, '..', '..');
const LOAD = ['social-posts', 'social-threads', 'share', 'social-cards', 'social-profile'].map(x => 'app/js/engine/' + x + '.js').concat(['app/js/faces.js', 'app/js/engine/social-finder.js', 'app/js/finder.js', 'app/js/feed.js',
  'app/js/engine/account-storage.js', 'app/js/engine/goals.js', 'app/js/engine/progress.js', 'app/js/engine/relics.js', 'app/js/engine/guard.js', 'app/js/engine/social-link.js', 'app/js/trade-link.js', 'app/js/trade-board.js']);

const MOD = n => '/Lotus/Upgrades/Mods/Rifle/Made' + n, GEM = '/Lotus/Types/Items/Gems/MadeNyth', CELL = '/Lotus/Types/Items/MiscItems/MadeCell', PART = '/Lotus/Types/Recipes/Weapons/WeaponParts/MadePrimeBarrel',
  GUN = '/Lotus/Weapons/Tenno/MadePrime', KEYA = 'a1'.repeat(32), KEYB = 'b2'.repeat(32);
const NAMES = { [MOD(1)]: 'Made One', [MOD(2)]: 'Made Two', [MOD(3)]: 'Made Three', [GEM]: 'Heart Nyth', [CELL]: 'Orokin Cell', [PART]: 'Made Prime Barrel', [GUN]: 'Made Prime' };
const holds = o => ({ arsenal: [], resources: Object.entries(o).filter(([id]) => !/Mods/.test(id)).map(([type, count]) => ({ type, name: NAMES[type], count })), blueprints: [], consumables: [], ayatans: [],
  mods: Object.entries(o).filter(([id]) => /Mods/.test(id)).map(([type, n]) => ({ type, name: NAMES[type], kind: 'Mod', copies: n, groups: [{ rank: 0, count: n }] })) });

async function linkPeer(name, has, goals) {
  const p = await makePeer(name), c = p.ctx;
  c.socialRemoveFriend = async id => { c.social.contacts = c.PantheonContacts.remove(c.social.contacts, id); await c.socialDropFrom(id); };
  c.socialFriends = () => c.social.contacts.list.filter(x => x.state === 'friend' && x.card);
  Object.assign(c, { gameScreenRow: () => null, gameFiles: { ExportRecipes: { ExportRecipes: [{ uniqueName: '/Lotus/Types/Recipes/Weapons/MadePrimeBlueprint', resultType: GUN, num: 1, ingredients: [{ ItemType: PART, ItemCount: 2 }] }] } },
    ganeshaGoals: goals || [], dropIndex: null, account: holds(has), catalogueById: new Map(Object.entries(NAMES).map(([id, n]) => [id, { id, name: n, category: 'Mod', entry: {} }])) });
  c.goalsRead = () => Array.isArray(c.ganeshaGoals) && !c.goalsUnread;   // (ganesha.js)
  p.meta = { key: KEYA, sourceTime: Date.now() - 3600000 };
  c.currentAccountMeta = () => p.meta;
  for (const f of LOAD) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c, { filename: f });
  p.run = code => vm.runInContext(code, c);
  players.push(p);
  p.mark = marks => { p.run('tradeDraft()').marks = marks; p.run('tradeSave()'); };
  p.link = o => (p.run('linkOf')(idOf(o)) || { state: '' });
  p.theirs = o => { const t = p.run('linkTheirs')(idOf(o)); return t ? t.data : null; };
  p.tick = () => p.run('linkTick()');
  return p;
}
const pass = async (from, ...to) => { await from.check(); for (const t of to) await t.readFriends(); };
const kept = p => p.ctx.localStorage.getItem('pantheon.help.friends') || '';
const mailed = p => p.outbox.filter(e => e.cls === 'seal').length;
const ids = l => l.map(x => x.i).join();
// What a yes, a change or a saved mark starts by itself (linkRun) runs on after the call: this waits until no player's run is
// under way, however slow the PC, in two looks one after the other. 20 ms were too short on a busy one (2026-12-25).
const players = [];
async function settle() {
  for (let quiet = 0, end = Date.now() + 10000; quiet < 2;) {
    await new Promise(r => setTimeout(r, 5));
    quiet = players.some(p => p.run('linkState.busy')) ? 0 : quiet + 1;
    if (Date.now() > end) throw new Error('a run of linkTick did not end within 10 s');
  }
}

const tests = [];
const T = (name, fn) => tests.push({ name, fn });
let ana, bo, cy;   // Ana has a lot; Bo is new and wants to build Made Prime; Cy is Ana's friend too, never linked

T('nothing is shared before both have said yes, however much is marked', async () => {
  ana = await linkPeer('Ana', { [MOD(1)]: 5, [MOD(2)]: 3, [MOD(3)]: 9, [GEM]: 7, [CELL]: 500, [PART]: 6 });
  bo = await linkPeer('Bo', { [MOD(1)]: 1 }, [{ id: 'g', item: GUN, count: 1 }]); cy = await linkPeer('Cy', {});
  await befriend(ana, bo); await befriend(ana, cy);
  ana.mark({ [MOD(1)]: { m: 'trade' }, [MOD(2)]: { m: 'give' }, [PART]: { m: 'trade', max: 3 }, [GEM]: { m: 'keep' } });
  await ana.tick();
  const before = mailed(ana);
  await ana.ctx.linkAsk(idOf(bo), ['prime', 'mods', 'other']); await ana.tick();
  const wire = JSON.stringify(ana.outbox);
  await pass(ana, bo, cy);
  return before === 0 && !/Made|link\.ask/.test(wire) && ana.link(bo).state === 'asked' && bo.link(ana).state === 'asking' && bo.theirs(ana) === null && cy.link(ana).state === '' && bo.run('linkAsks()').length === 1;
});
T('after the yes each gets the other\'s list: only what was marked, never an unmarked or untradeable thing, sealed', async () => {
  await bo.ctx.linkAgree(idOf(ana), ['mods']); await settle(); await bo.tick();
  await pass(bo, ana); await ana.tick();
  const wire = JSON.stringify(ana.outbox);
  await pass(ana, bo, cy);
  const t = bo.theirs(ana);
  return ana.link(bo).state === 'on' && bo.link(ana).state === 'on' && ids(t.offer.slice().sort((a, b) => (a.i < b.i ? -1 : 1))) === [PART, MOD(1), MOD(2)].sort().join() && t.offer.find(x => x.i === PART).n === 3 && t.offer.find(x => x.i === MOD(2)).g === 1
    && !/MadeNyth|MadeCell|Made3|a1a1/.test(kept(bo)) && !/Lotus|Made/.test(wire) && !/Made/.test(kept(cy)) && t.read === ana.meta.sourceTime;
});
T('while the goals could not be read nothing is spare: a friend is sent no list that offers what a goal needs (2026-12-27)', async () => {
  const had = ids(ana.run('tradeOffer(null)')), goals = ana.ctx.ganeshaGoals;
  Object.assign(ana.ctx, { ganeshaGoals: [], goalsUnread: true });
  const unread = [ana.run('tradeOffer(null)'), ana.run('helpGoalsPlan()'), await ana.tick()];
  Object.assign(ana.ctx, { ganeshaGoals: goals, goalsUnread: false });
  return (unread.join() === [null, null, 0].join() && had && ids(ana.run('tradeOffer(null)')) === had) || JSON.stringify([had, unread]);
});
T('what Settings > Things to keep names is no spare: not suggested, not offered though marked, and back once it is off the list (2026-12-25)', async () => {
  const offered = () => ids(ana.run('tradeOffer(null)')), suggested = () => ana.run('tradeSurplus(tradeKept().keep)').map(x => x.id), had = offered();
  ana.ctx.userSettings = { keep: ['Made Prime', 'made one'] };
  const now = offered(), left = suggested();
  ana.ctx.userSettings = { keep: [] };
  return had.includes(PART) && had.includes(MOD(1)) && now === MOD(2) && !left.includes(PART) && !left.includes(MOD(1)) && offered() === had;
});
T('the match: the part Bo\'s goal needs comes first for Ana, and what Bo owns none of is told after Ana\'s list came', async () => {
  await bo.tick(); await pass(bo, ana);
  const b = ana.theirs(bo), L = ana.ctx.PantheonLink, m = L.match(ana.run("tradeOffer(null)"), b.needs, b.lacks, x => NAMES[x]);
  return JSON.stringify(b.needs) === JSON.stringify([{ i: PART, n: 2, f: GUN }]) && m[0].i === PART && m[0].need.f === GUN && m[1].i === MOD(2) && m[1].lack && !m[2].lack && b.offer.length === 0;
});
T('unchanged, nothing more is sent; a saved change goes at once; new spares are not shared by themselves', async () => {
  await ana.tick(); await ana.tick();
  const quiet = mailed(ana);
  ana.ctx.account = holds({ [MOD(1)]: 5, [MOD(2)]: 3, [MOD(3)]: 9, [GEM]: 7, [CELL]: 500, [PART]: 6, '/Lotus/Upgrades/Mods/Rifle/MadeNew': 4 });
  ana.ctx.catalogueById = new Map([...ana.ctx.catalogueById, ['/Lotus/Upgrades/Mods/Rifle/MadeNew', { name: 'Made New', category: 'Mod', entry: {} }]]);
  await ana.tick();
  const stillQuiet = mailed(ana);
  ana.mark({ [MOD(2)]: { m: 'give' } }); await settle(); await ana.tick();
  await pass(ana, bo);
  return quiet === 0 && stillQuiet === 0 && ids(bo.theirs(ana).offer) === MOD(2);
});
T('counts that change by play go out later, not at once', async () => {
  ana.ctx.account = holds({ [MOD(2)]: 2 });
  await ana.tick();
  const now = mailed(ana);
  ana.ctx.social.me.link[idOf(bo)].sent.at -= 3 * 3600000;
  await ana.tick(); const later = mailed(ana);
  await pass(ana, bo);
  return now === 0 && later === 1 && bo.theirs(ana).offer[0].n === 1;
});
T('another account opened on this PC: nothing of it goes to the friend', async () => {
  ana.meta = { key: KEYB, sourceTime: Date.now() }; ana.ctx.PantheonAccountStorage.use(KEYB);
  ana.ctx.account = holds({ [GEM]: 99 }); ana.mark({ [GEM]: { m: 'trade' } }); await settle(); await ana.tick();
  const n = mailed(ana);
  ana.meta = { key: KEYA, sourceTime: Date.now() }; ana.ctx.PantheonAccountStorage.use(KEYA);
  ana.ctx.account = holds({ [MOD(2)]: 3 }); ana.mark({ [MOD(2)]: { m: 'trade' } });
  return n === 0;
});
T('the kinds a friend gets can be changed', async () => {
  await ana.ctx.linkSetKinds(idOf(bo), ['relics']); await settle(); await ana.tick(); await pass(ana, bo);
  const none = bo.theirs(ana).offer.length;
  await ana.ctx.linkSetKinds(idOf(bo), ['mods']); await settle(); await ana.tick(); await pass(ana, bo);
  return none === 0 && bo.theirs(ana).offer.length === 1;
});
T('a list with another link\'s id, or from someone not linked, is not taken; nor is a list from before', async () => {
  const L = { id: 'Z'.repeat(22), offer: [{ i: GEM, n: 1 }], needs: [], lacks: [], read: 1 }, on = bo.link(ana);
  await bo.ctx.requestsOnFriendContent({ kind: 'link.list', from: idOf(ana), t: Date.now(), data: L }, Date.now());
  await bo.ctx.requestsOnFriendContent({ kind: 'link.list', from: idOf(ana), t: 5, data: Object.assign({}, L, { id: on.ids[0] }) }, Date.now());
  await ana.ctx.requestsOnFriendContent({ kind: 'link.list', from: idOf(cy), t: Date.now(), data: L }, Date.now());
  await ana.ctx.requestsOnFriendContent({ kind: 'link.ok', from: idOf(cy), t: Date.now(), data: { id: L.id } }, Date.now());
  return !/MadeNyth/.test(kept(bo)) && !/MadeNyth/.test(kept(ana)) && ana.link(cy).state === '';
});
T('one ends it: both Pantheons delete the other\'s list, and nothing more goes out', async () => {
  const had = /Made/.test(kept(bo)) && !!ana.theirs(bo);
  await bo.ctx.linkEnd(idOf(ana)); await pass(bo, ana);
  await ana.tick(); await bo.tick();
  return had && !/Made/.test(kept(bo)) && !/Made/.test(kept(ana)) && ana.link(bo).state === 'ended' && bo.link(ana).state === '' && mailed(ana) === 0 && mailed(bo) === 0;
});
T('both ask at once: linked without a further question', async () => {
  await ana.ctx.linkAsk(idOf(bo), ['mods']); await bo.ctx.linkAsk(idOf(ana), ['mods']);
  await ana.check(); await bo.check(); await ana.readFriends(); await bo.readFriends();
  await ana.tick(); await bo.tick(); await ana.check(); await bo.check(); await ana.readFriends(); await bo.readFriends();
  return ana.link(bo).state === 'on' && bo.link(ana).state === 'on' && bo.theirs(ana).offer.length === 1 && !!ana.theirs(bo);
});
T('removing or blocking the friend ends the link on both sides', async () => {
  await bo.ctx.socialRemoveFriend(idOf(ana)); await bo.check(); await ana.readFriends();
  const removed = ana.link(bo).state === 'ended' && !/Made/.test(kept(ana)) && !/Made/.test(kept(bo)) && bo.link(ana).state === '';
  await cy.ctx.linkAsk(idOf(ana), ['mods']); await pass(cy, ana); await ana.ctx.linkAgree(idOf(cy), ['mods']); await settle(); await ana.tick(); await pass(ana, cy);
  const had = /Made/.test(kept(cy));
  await ana.ctx.socialBlock(idOf(cy)); await pass(ana, cy);
  return removed && had && !/Made/.test(kept(cy)) && cy.link(ana).state === 'ended';
});
T('"Forget me" ends every link first; no word for 14 days: their list goes', async () => {
  const dee = await linkPeer('Dee', { [MOD(1)]: 4 }), eli = await linkPeer('Eli', { [MOD(2)]: 4 });
  await befriend(dee, eli);
  dee.mark({ [MOD(1)]: { m: 'trade' } }); eli.mark({ [MOD(2)]: { m: 'trade' } });
  const go = async () => { await dee.ctx.linkAsk(idOf(eli), ['mods']); await pass(dee, eli); await eli.ctx.linkAgree(idOf(dee), ['mods']); await settle(); await eli.tick(); await pass(eli, dee); await dee.tick(); await pass(dee, eli); };
  await go();
  const both = /Made/.test(kept(dee)) && /Made/.test(kept(eli));
  eli.run('helpFriendsStore()')[idOf(dee)].link.t -= 15 * 86400000; await eli.tick();
  const old = !/Made/.test(kept(eli)) && eli.link(dee).state === 'on';
  const n = mailed(dee);
  Object.assign(dee.ctx, { relayHelper: async () => null });
  await dee.ctx.relayForget(); await pass(dee, eli);
  return both && old && n === 0 && !/Made/.test(kept(dee)) && !dee.ctx.social.me.link && eli.link(dee).state === 'ended';
});
T('the wider "Tradeables" part holds only what was marked too', async () => {
  const fay = await linkPeer('Fay', { [MOD(1)]: 4, [MOD(2)]: 4 }), src = fs.readFileSync(path.join(root, 'app/js/help-trades.js'), 'utf8');
  const make = src.slice(src.indexOf('HELP_MAKERS.tradeables = async'), src.indexOf('const helpTradeFriends'));   // the test players' own maker put back to the real one
  fay.run(make);
  const none = await fay.run('HELP_MAKERS.tradeables()');
  fay.mark({ [MOD(2)]: { m: 'give' } });
  const one = await fay.run('HELP_MAKERS.tradeables()');
  return none.data.items.length === 0 && one.data.items.length === 1 && one.data.items[0].item === 'Made Two' && one.data.items[0].n === 3;
});
T('trade board: a post reaches friends who get posts, a new one takes the place of the last, and other posts stay', async () => {
  const gil = await linkPeer('Gil', {}), hana = await linkPeer('Hana', {});
  await befriend(gil, hana);
  gil.ctx.social.me.sharing = { scopes: { posts: { audience: 'all' } } };
  await gil.ctx.feedPost('A plain post', '');
  const V = gil.run('boardView');
  Object.assign(V, { want: [{ i: PART, t: 'Made Prime Barrel', n: 1 }], have: [] }); await gil.run('boardPost()');
  Object.assign(V, { want: [], have: [{ i: MOD(1), t: 'Made One', n: 2, g: 1 }] }); await gil.run('boardPost()');
  const wire = JSON.stringify(gil.outbox);
  await pass(gil, hana);
  const posts = hana.run('feedFriends()')[0].data.posts;
  return !/Made/.test(wire) && posts.length === 2 && posts.filter(p => p.card).length === 1 && posts[0].tag === 'trade' && posts[0].card.have[0].i === MOD(1);
});

(async () => {
  let ok = 0;
  for (const t of tests) {
    let r = false, why = '';
    try { r = await t.fn(); } catch (e) { why = (e && e.stack) || String(e); }
    if (r === true) ok++; else console.log('FAIL: ' + t.name + (why ? '\n  ' + why : ''));
  }
  console.log('link-flow: ' + ok + '/' + tests.length);
  process.exit(ok === tests.length ? 0 : 1);
})();
