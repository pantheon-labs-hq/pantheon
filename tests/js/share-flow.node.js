// Sharing between linked PCs and friends, as app/js/social.js and app/js/relay.js do it, against a stand-in helper and
// relay (2026-12-25, found by running the app with a private copy of the relay): keys go to friends before the account
// is read, a friend's file that is refused is said so, and a second PC takes over the player's own sharing choices.
// Made-up keys and names only, no network. Run: node tests/js/share-flow.node.js   (exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..', '..');
const source = f => fs.readFileSync(path.join(root, f), 'utf8');
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' :: ' + JSON.stringify(detail))); }
const ENGINE = ['format', 'time', 'account-share', 'social-codes', 'social-envelope', 'social-crypto', 'social-contacts', 'social-scopes', 'social-relay'];
const ACCOUNT = { PlayerLevel: 12, Suits: [], RegularCredits: 5 };

// One player's page: its own globals, an outbox, a store of envelopes, and the calls it made to the relay.
async function player(name) {
  const p = { name, out: [], calls: [], store: [], dropped: [], importAnswer: { status: 200, body: { ok: true, friend: { id: 'f0123456789ab' } } } };
  const ctx = p.ctx = vm.createContext({ console, crypto: globalThis.crypto, CryptoKey: globalThis.CryptoKey, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Blob,
    setTimeout: () => 0, clearTimeout() { }, setInterval: () => 0, clearInterval() { }, atob, btoa, URL, TOKEN: 'made-up', friendView: {}, accountInventory: null, relayRedraw() { }, socialRedraw() { } });
  ctx.window = ctx;
  ctx.api = async url => (url === '/api/social/store' ? { envelopes: p.store.map(e => ({ id: e.id, sender: p.senderOf[e.from] })) }
    : url.startsWith('/api/social/envelope?id=') ? p.store.find(e => e.id === url.split('=')[1])
      : url === '/api/social/seen' ? { ids: [] } : { friends: [] });
  ctx.fetch = async (url, o) => {
    const give = (body, status) => ({ ok: (status || 200) < 400, status: status || 200, json: async () => body });
    if (url.startsWith('/api/friends/import')) return give(p.importAnswer.body, p.importAnswer.status);
    const body = o && o.body ? JSON.parse(o.body) : {};
    if (url === '/api/social/out') p.out.push(...body);
    if (url === '/api/social/drop') p.dropped.push(...body.ids);
    if (url === '/api/social/relay' && body.path) { p.calls.push(body); return give({ ok: true, status: 200, body: {} }); }
    return give({ ok: true });
  };
  for (const f of ENGINE) vm.runInContext(source('app/js/engine/' + f + '.js'), ctx, { filename: f + '.js' });
  for (const f of ['social', 'relay']) vm.runInContext(source('app/js/' + f + '.js'), ctx, { filename: f + '.js' });
  p.run = code => vm.runInContext(code, ctx);
  p.run('var relaySyncReal = relaySync; relaySync = async () => null; relay.session = true;');
  ctx.made = await ctx.PantheonSocialCrypto.makeIdentity({ name, now: Date.now(), label: name + ' PC' });
  await p.run('(async () => { Object.assign(social, { state: "ready", supported: true, vault: made.vault, ring: await PantheonSocialCrypto.keyring(made.vault), me: { card: made.card, relay: { on: true }, age18: { at: 1 } } }); })()');
  p.senderOf = {};
  p.id = p.run('social.vault.dl.id');
  return p;
}
async function befriend(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    x.ctx.theirs = JSON.parse(JSON.stringify(y.run('social.me.card')));
    await x.run('socialAddFriend(theirs, "request")');
    x.senderOf[y.id] = await x.run('socialSenderFolder(' + JSON.stringify(y.id) + ')');
  }
}

(async () => {
  // The helper keeps a friend's file only when it knows every part named in it.
  const known = /\$script:FriendPicks = @\(([^)]*)\)/.exec(source('helper/Pantheon.Friends.psm1'))[1].match(/[a-z]+/g).sort().join();
  const ann = await player('Ann'), bob = await player('Bob');
  check('the helper knows every part the page can share', known === ann.run('PantheonAccountShare.PICKS.map(p => p.id).sort().join()'), known);
  // Finding a player by friend code: the helper's own path pattern lets every code through, whatever its check symbol.
  const lets = new RegExp(/-match '(\^\/v1\/[^']*)'/.exec(source('helper/Pantheon.Relay.psm1'))[1]), codes = new Map();
  for (let i = 0; codes.size < 37 && i < 5000; i++) { const c = ann.run('PantheonSocialCodes.friendCode(crypto.getRandomValues(new Uint8Array(32)))'); codes.set(c.slice(-1), c); }
  const stopped = [...codes.values()].filter(c => !lets.test('/v1/card/' + c));
  check('any friend code can be looked up, with each of the 37 check symbols', codes.size === 37 && !stopped.length, { n: codes.size, stopped });
  check('and other marks still cannot be in a path', ['/v1/card/a b', '/v1/card/a#b', '/v1/card/a%2e', '/v1/card/a\\b', '/v2/card/a'].every(x => !lets.test(x)));
  await befriend(ann, bob);

  // Before the account is read: the keys and the access list go, the account's parts wait.
  await ann.run('(async () => { for (const l of ["presence", "squads"]) await socialSetAudience(l, "all"); })()');
  const early = await ann.run('relayShare(false)');
  const kinds = () => ann.out.map(e => e.cls);
  check('before the account is read, friends get the keys', early && early.keys >= 3 && kinds().every(k => k === 'seal'), { early, kinds: kinds() });
  check('and the relay gets the access list', ann.calls.some(c => c.path === '/v1/acl'), ann.calls.map(c => c.path));
  check('the share is not counted as done', !ann.run('social.me.relay.lastShare') && ann.run('relay.shareAccount') === true);
  const said = await ann.run('relayShare(true).then(() => "", e => e.message)');
  check('"Share now" still says that the account is not read', /not read your account/.test(said), said);
  ann.ctx.accountInventory = ACCOUNT;
  const later = await ann.run('relayShare(false)');
  check('once it is read, the parts go and no key goes twice', later.parts > 0 && later.keys === 0 && ann.run('relay.shareAccount') === false && ann.run('social.me.relay.lastShare') > 0, later);

  // The friend's side: a file that the helper refuses is not called new.
  bob.store = ann.out.slice();
  bob.importAnswer = { status: 400, body: { ok: false, error: 'The file names parts Pantheon does not know.' } };
  const no = await bob.run('socialReadStore()');
  check('a refused file is said so, not called new', no.friends.length === 0 && no.refused.length === 1 && no.refused[0].name === 'Ann', no);
  bob.ctx.r = no;
  check('in words that name the friend and the reason', bob.run('socialReadWords(r)') === 'What Ann shared could not be kept: The file names parts Pantheon does not know.', bob.run('socialReadWords(r)'));
  bob.importAnswer = { status: 200, body: { ok: true, friend: { id: 'f0123456789ab' } } };
  bob.ctx.r = await bob.run('socialReadStore()');
  check('a file that is kept is called new', bob.run('socialReadWords(r)') === 'New from Ann.', bob.run('socialReadWords(r)'));

  // A reader taken off: the relay stops giving them the part now, not at the next share.
  const acls = () => ann.calls.filter(c => c.path === '/v1/acl'), before = acls().length;
  check('nothing to take off, no call', await ann.run('relayAccessSync()') === 0 && acls().length === before);
  await ann.run('socialSetAudience("squads", "nobody")');
  const off = await ann.run('relayAccessSync()'), body = JSON.parse(acls().pop().body);
  check('an unticked part is taken off alone', off === 1 && body.scopes.length === 1 && body.scopes[0].scope === ann.run('socialCurrent("squads").sid') && body.scopes[0].readers.length === 0, body);
  await ann.run('socialBlock(' + JSON.stringify(bob.id) + ')');
  const all = await ann.run('relayAccessSync()');
  check('a blocked friend is taken off every part they read, once', all >= 5 && await ann.run('relayAccessSync()') === 0 && JSON.parse(acls().pop().body).scopes.every(x => x.readers.length === 0), all);

  // Hidden, the live link rests, except while a squad search keeps it; a look with nothing new does not ask the relay.
  const looks = [], fetched = ann.ctx.fetch, n0 = ann.calls.length;
  ann.ctx.fetch = async (url, o) => (url === '/api/social/relay/live' ? (looks.push(JSON.parse((o && o.body) || '{}').pause === true), { ok: true, status: 200, json: async () => ({ state: 'open', link: 1, mail: 1, feeds: {} }) }) : fetched(url, o));
  ann.run('PantheonActive = { state: () => "hidden" }; relay.live = { state: "open" }; relay.liveSeen = { link: 1, mail: 1, feeds: {} }; relay.lastSync = Date.now(); social.me.relay.on = true;');
  await ann.run('relayTick()'); ann.run('relayKeepLive(45 * 60000)'); await ann.run('relayTick()'); ann.run('relayKeepLive(0)'); await ann.run('relayTick()');
  check('hidden, the live link stays only while a search asks for it', looks.join() === 'true,false,true' && ann.calls.length === n0, looks);
  ann.run('relayKeepLive(5 * 3600000)');
  check('and for an hour at most', ann.run('relay.liveUntil') <= Date.now() + 3600000);

  // (2026-12-27) Mail that came while its reading failed (or while the page was drawn afresh) is read at the next check,
  // also when that one brings nothing new. A stand-in for the two readers: only whether they are asked counts here.
  const readers = [];
  ann.ctx.readers = readers; ann.ctx.socialErr = e => String(e.message || e); ann.ctx.brought = 1; ann.ctx.failing = true;
  ann.run('PantheonActive.every = () => ({ stop() {} }); relaySyncRun = async () => ({ ok: true, added: brought }); relayAccessSync = async () => 0; relayOpenSession = async () => null;'
    + 'socialReadStore = async () => { readers.push("store"); if (failing) throw new Error("the helper did not answer"); return { read: 0, friends: [], refused: [] }; };'
    + 'requestsRead = async () => { readers.push("requests"); return { asked: [], accepted: [] }; };');
  await ann.run('relaySyncReal(true).catch(() => null)');
  ann.ctx.brought = 0; ann.ctx.failing = false;
  await ann.run('relaySyncReal(true)');
  const second = readers.join();
  await ann.run('relaySyncReal(true)');
  check('mail left unread by a failed read is read at the next check, once', second === 'store,store,requests' && readers.length === 3, readers);

  // "Connect again" keeps the player's choice to share by itself.
  ann.run('social.me.relay.autoShare = true; relaySync = async () => null; relayHelper = async p => (p === "/api/social/relay" ? { url: "https://relay.example" } : { ok: true, info: {} });'
    + 'PantheonRelay.readInfo = () => ({ ok: true, name: "made up" }); relayCall = async () => ({ ok: true, status: 200, body: {} });');
  await ann.run('relayConnect()');
  check('connecting again keeps sharing by itself on', ann.run('social.me.relay.on && social.me.relay.autoShare') === true, ann.run('JSON.stringify(social.me.relay)'));

  // A second PC: the choices cross, nothing else of me.json does.
  await ann.run('(async () => { await socialSetAudience("acct.arsenal", "nobody"); await socialSetAudience("acct.mods", "chosen", [' + JSON.stringify(bob.id) + ']); Object.assign(social.me, { nameList: false, askers: "nobody" }); })()');
  const sent = JSON.parse(JSON.stringify(ann.run('relayPairChoices(social.me)')));
  check('only the choices cross', Object.keys(sent).sort().join() === 'askers,nameList,sharing', Object.keys(sent));
  const lap = await player('Ann');
  lap.ctx.b = { choices: sent };
  const got = lap.run('relayPairChoices(b.choices)');
  check('the new PC starts with them', got.sharing.scopes['acct.arsenal'].audience === 'nobody' && got.sharing.scopes['acct.mods'].chosen[0] === bob.id && got.nameList === false && got.askers === 'nobody', got);
  check('an older Pantheon that sends none leaves the defaults', lap.run('Object.keys(relayPairChoices(undefined)).length') === 0);

  const good = results.filter(Boolean).length;
  console.log(good + '/' + results.length);
  process.exit(good === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
