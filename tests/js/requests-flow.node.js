// The friend request flow between made-up players over a made-up relay (social step 2, pieces 1-3): app/js/requests.js
// run for each player in its own JavaScript context (its own page globals), the engine modules loaded in each, and a
// small relay in this script that delivers sealed envelopes by box key, keeps each mailbox's refused keys and drops
// what they send. No network, no helper, nothing real: names and keys are made up here, each run.
// Run: node tests/js/requests-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(__dirname, '..', '..');
const ENGINE = ['app/js/engine/format.js', 'app/js/engine/codex.js', 'app/js/engine/social-codes.js', 'app/js/engine/social-envelope.js', 'app/js/engine/social-crypto.js',
  'app/js/engine/social-contacts.js', 'app/js/engine/social-requests.js', 'app/js/engine/social-scopes.js', 'app/js/engine/social-presence.js', 'app/js/engine/social-relics.js',
  'app/js/engine/social-squads.js', 'app/js/engine/social-goals.js', 'app/js/engine/social-trades.js', 'app/js/engine/social-report.js', 'app/js/vendor/yjs.js', 'app/js/engine/social-docs.js'];
const source = f => fs.readFileSync(path.join(root, f), 'utf8');

// The made-up relay: mailboxes by box key, refusals by mailbox, a log of what was sent with the request flag, and
// feeds: a scope envelope published reaches the stores of the players who have its sender as a friend (piece 7).
const relay = { peers: [], refused: {}, sent: [], published: [], policy: {}, reports: [], names: {}, nameCalls: 0 };
async function deliver(fromPeer, items) {
  const results = [];
  for (const it of items) {
    const env = JSON.parse(JSON.stringify(it.env));
    relay.sent.push({ from: fromPeer.name, req: it.req === true });
    const to = relay.peers.find(p => p.ctx.social.vault.box.some(b => b.pub === env.to));
    if (!to) { results.push({ id: env.id, ok: false, error: 'unknown_recipient' }); continue; }
    const fp = await fromPeer.ctx.relayFp(fromPeer.ctx.social.vault.dl.id);
    if ((relay.refused[to.name] || []).includes(fp)) { results.push({ id: env.id, ok: true }); continue; }   // dropped, the sender not told
    if (it.req === true && relay.policy[to.name] === 'none') { results.push({ id: env.id, ok: true }); continue; }   // (piece 8) no requests
    // The mark as the helper keeps it from the relay's inbox. limited: a key the made-up moderators limited.
    const mark = it.req !== true ? 'mail' : (relay.limited || []).includes(fromPeer.name) ? 'filtered' : 'req';
    to.store.push({ id: env.id, sender: await to.ctx.socialSenderFolder(env.from), json: env, mark });
    results.push({ id: env.id, ok: true });
  }
  return results;
}
async function publish(fromPeer, envs) {
  for (const env0 of envs) {
    const env = JSON.parse(JSON.stringify(env0));
    relay.published.push({ from: fromPeer.name, slot: env.slot, exp: env.exp });
    for (const p of relay.peers) {
      if (p === fromPeer || !p.friend(fromPeer)) continue;
      p.store = p.store.filter(m => !(m.slot && m.slot === env.slot && m.from === fromPeer.name));   // a newer one in the slot replaces the older
      p.store.push({ id: env.id, sender: await p.ctx.socialSenderFolder(env.from), json: env, slot: env.slot, from: fromPeer.name });
    }
  }
}

async function makePeer(name) {
  const ctx = vm.createContext({ console, crypto: globalThis.crypto, CryptoKey: globalThis.CryptoKey, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Blob, setTimeout, clearTimeout, atob, btoa });
  ctx.window = ctx;
  for (const f of ENGINE) vm.runInContext(source(f), ctx, { filename: f });
  const peer = { name, ctx, store: [], outbox: [] };
  const S = ctx.PantheonSocialCrypto, Ct = ctx.PantheonContacts, Codes = ctx.PantheonSocialCodes;
  const made = await S.makeIdentity({ name, now: Date.now(), label: name + ' PC' });
  ctx.social = { state: 'ready', vault: made.vault, ring: await S.keyring(made.vault), contacts: Ct.empty(), me: { card: made.card, relay: { on: true } } };
  ctx.relay = { session: true };
  ctx.friendView = {};
  // The page functions requests.js uses, as social.js, friends-add.js and relay.js give them, over this player's store.
  Object.assign(ctx, {
    el: () => ({}), socialRedraw() { }, gameConfirm: async () => true, socialErr: e => String(e && e.message || e),
    socialSaveMe: async () => { }, socialSaveContacts: async () => { },
    socialSenderFolder: async id => S.hex(await S.fingerprint(id)).slice(0, 16),
    relayFp: async id => S.hex(await S.fingerprint(id)),
    relayOn: () => true, relayOpenSession: async () => { }, relayError: r => 'the relay answered ' + r.status,
    api: async p => {
      if (p === '/api/social/store') return { envelopes: peer.store.map(m => ({ id: m.id, sender: m.sender, mark: m.mark || '' })) };
      const m = peer.store.find(x => '/api/social/envelope?id=' + x.id === p);
      if (!m) throw new Error('HTTP 404');
      return JSON.parse(JSON.stringify(m.json));
    },
    socialPost: async (p, v) => {
      if (p === '/api/social/out') { peer.outbox.push(...v); return { ok: true }; }
      if (p === '/api/social/drop') { peer.store = peer.store.filter(m => !v.ids.includes(m.id)); return { ok: true }; }
      throw new Error('unexpected post ' + p);
    },
    socialDropFrom: async id => { const f = await ctx.socialSenderFolder(id); peer.store = peer.store.filter(m => m.sender !== f); },
    socialCheckCard: async card => {
      const v = await S.verifyCard(card);
      if (!v.ok) return { ok: false, error: 'does not check' };
      return { ok: true, card, code: Codes.friendCode(await S.fingerprint(card.id)), own: card.id === ctx.social.vault.dl.id, contact: Ct.find(ctx.social.contacts, card.id) };
    },
    socialAddFriend: async (card, how) => {
      const r = Ct.add(ctx.social.contacts, card, how, Date.now());
      if (r.status === 'blocked') throw new Error('You blocked this key.');
      ctx.social.contacts = r.list;
      return r;
    },
    socialBlock: async id => { ctx.social.contacts = Ct.block(ctx.social.contacts, id, Date.now()); await ctx.socialDropFrom(id); },
    socialUnblock: async id => { ctx.social.contacts = Ct.remove(ctx.social.contacts, id); },
    socialRequestsTab: () => ({}), socialPendingList: () => [], socialBlockedList: () => [], socialFillCodes() { },
    relayCall: async (method, p, body) => {
      if (method === 'POST' && p === '/v1/send') return { ok: true, status: 200, body: { results: await deliver(peer, body.envs) } };
      if (method === 'POST' && p === '/v1/refuse') {
        const had = relay.refused[name] || [];
        relay.refused[name] = had.filter(f => !body.remove.includes(f)).concat(body.add.filter(f => !had.includes(f)));
        if (body.requests === 'any' || body.requests === 'none') relay.policy[name] = body.requests;
        relay.refuseCalls = (relay.refuseCalls || 0) + 1;
        return { ok: true, status: 200, body: { refused: relay.refused[name].length, requests: 'any' } };
      }
      // (2026-12-20, relay-account.js) reports, as src/routes/reports.ts takes them
      if (method === 'POST' && p === '/v1/report') {
        if (body.target === await ctx.relayFp(ctx.social.vault.dl.id)) return { ok: false, status: 400, body: { error: 'bad_request', message: 'You cannot report yourself.' } };
        relay.reports.push(Object.assign({ by: name, id: relay.reports.length + 1 }, body));
        return { ok: true, status: 201, body: { id: relay.reports.length, recorded: false } };
      }
      // the name directory, as src/routes/identity.ts postName: the card's name listed, or taken out
      if (method === 'POST' && p === '/v1/name') {
        relay.nameCalls++;
        const cardName = ctx.social.me.card && ctx.social.me.card.name;
        if (body.list === false) { delete relay.names[name]; return { ok: true, status: 200, body: { listed: false } }; }
        if (body.list !== true) return { ok: false, status: 400, body: { error: 'bad_request' } };
        if (!cardName) return { ok: false, status: 400, body: { error: 'no_name', message: 'Your card has no in-game name to list.' } };
        relay.names[name] = cardName;
        return { ok: true, status: 200, body: { listed: true, name: cardName } };
      }
      // export, as src/routes/identity.ts getExport: one a day
      if (method === 'GET' && p === '/v1/export') {
        relay.exports = relay.exports || {};
        if (relay.exports[name]) return { ok: false, status: 429, body: { error: 'limit' } };
        relay.exports[name] = true;
        return { ok: true, status: 200, body: { note: 'Everything this relay holds for your key.', key: { fp: await ctx.relayFp(ctx.social.vault.dl.id) }, names: relay.names[name] ? [{ name: relay.names[name] }] : [], reportsMade: relay.reports.filter(r => r.by === name) } };
      }
      // forget, as src/routes/identity.ts postForget
      if (method === 'POST' && p === '/v1/forget') {
        if (relay.cooling === name) return { ok: false, status: 403, body: { error: 'cooling_off', until: 0 } };
        relay.forgotten = (relay.forgotten || []).concat(name); delete relay.names[name];
        return { ok: true, status: 200, body: { forgotten: true } };
      }
      throw new Error('unexpected relay call ' + method + ' ' + p);
    }
  });
  // (Pieces 7 and 9) The sharing pieces presence.js and help.js use, as social.js and relay.js give them: a scope's key
  // made when someone reads it, and given to each reader once (a sealed scope.key, as a share does).
  const readersOf = label => ctx.PantheonScopes.readersOf(ctx.socialSharing(), ctx.social.contacts, label);
  const store = new Map();
  ctx.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); } };
  Object.assign(ctx, {
    socialSharing: () => ctx.PantheonScopes.clean(ctx.social.me.sharing),
    socialCurrent: label => { const sid = (ctx.social.me.scopeIds || {})[label], eps = sid ? ctx.social.vault.scopes[sid] : null; return eps && eps.length ? { sid, ep: eps[eps.length - 1] } : null; },
    socialPrepareScopes: async () => {
      for (const l of ctx.PantheonScopes.labels()) {
        if (ctx.socialCurrent(l.label) || !readersOf(l.label).length) continue;
        const sid = Codes.b64u(crypto.getRandomValues(new Uint8Array(16)));
        ctx.social.vault.scopes[sid] = [Object.assign(await S.newScopeEpoch(1, Date.now()), { label: l.label })];
        ctx.social.me.scopeIds = Object.assign({}, ctx.social.me.scopeIds, { [l.label]: sid });
        ctx.social.ring = await S.keyring(ctx.social.vault);
      }
    },
    relayShare: async () => {
      const keys = new Set((ctx.social.me.relay && ctx.social.me.relay.keys) || []);
      for (const l of ctx.PantheonScopes.labels()) {
        const cur = ctx.socialCurrent(l.label);
        if (!cur) continue;
        for (const id of readersOf(l.label)) {
          const tag = id.slice(0, 11) + '|' + cur.sid + '|' + cur.ep.epoch;
          if (keys.has(tag)) continue;
          const k = await S.packContent('scope.key', { scope: cur.sid, label: l.label, epoch: cur.ep.epoch, key: cur.ep.key, skPub: cur.ep.sk.pub, from: cur.ep.made });
          peer.outbox.push(await S.seal({ padded: k.padded, z: k.z, from: ctx.social.vault.dl.id, myBox: ctx.social.ring.boxes[0], toBox: Ct.find(ctx.social.contacts, id).card.box, t: Date.now() }));
          keys.add(tag);
        }
      }
      ctx.social.me.relay = Object.assign({}, ctx.social.me.relay, { keys: [...keys] });
    },
    relaySlot: async sid => Codes.b64u((await S.sha256(ctx.PantheonEnvelope.concat(ctx.PantheonEnvelope.utf8('PNSLOT1'), ctx.PantheonEnvelope.bytesOf(sid)))).slice(0, 16)),
    relaySync: async () => null
  });
  ctx.social.vault.scopes = ctx.social.vault.scopes || {};
  vm.runInContext(source('app/js/relay.js').match(/async function relayKeysAgain[\s\S]*?\n}\r?\n/)[0], ctx, { filename: 'app/js/relay.js (relayKeysAgain)' });
  vm.runInContext(source('app/js/requests.js'), ctx, { filename: 'app/js/requests.js' });
  vm.runInContext(source('app/js/presence.js'), ctx, { filename: 'app/js/presence.js' });
  vm.runInContext(source('app/js/help.js'), ctx, { filename: 'app/js/help.js' });
  vm.runInContext(source('app/js/squads.js'), ctx, { filename: 'app/js/squads.js' });
  vm.runInContext(source('app/js/help-goals.js'), ctx, { filename: 'app/js/help-goals.js' });
  vm.runInContext(source('app/js/help-trades.js'), ctx, { filename: 'app/js/help-trades.js' });
  vm.runInContext(source('app/js/relay-account.js'), ctx, { filename: 'app/js/relay-account.js' });
  vm.runInContext(source('app/js/groups.js'), ctx, { filename: 'app/js/groups.js' });
  // (Piece 12) This player's wishlist and tradeables: made up, in place of the account.
  peer.wish = null; peer.spares = null;
  vm.runInContext('HELP_MAKERS', ctx).wishlist = async () => (peer.wish ? { kind: 'wishlist', data: { items: peer.wish, updated: Date.now() } } : null);
  vm.runInContext('HELP_MAKERS', ctx).tradeables = async () => (peer.spares ? { kind: 'tradeables', data: { items: peer.spares, updated: Date.now() } } : null);
  // (Piece 11) This player's goals: a made-up plan, in place of Ganesha's.
  peer.goals = null;
  vm.runInContext('HELP_MAKERS', ctx).goals = async () => (peer.goals ? { kind: 'goals', data: ctx.PantheonHelpGoals.mine(peer.goals, id => id, Date.now()) } : null);
  // (Piece 9) This player's relics: made-up, in place of the account and the catalogue.
  peer.relics = null;
  vm.runInContext('HELP_MAKERS', ctx).relics = async () => (peer.relics ? { kind: 'relics', data: ctx.PantheonHelpRelics.mine(peer.relics.tiles, peer.relics.needs, Date.now()) } : null);
  peer.helpFriends = kind => vm.runInContext('helpFriendsWith', ctx)(kind, kind === 'relics' ? ctx.PantheonHelpRelics.clean : kind === 'goals' ? ctx.PantheonHelpGoals.clean : kind === 'wishlist' || kind === 'tradeables' ? ctx.PantheonHelpTrades.clean : null);
  // A mail check: what this player made goes out (sealed mail with no request flag; scope envelopes to the feed), then
  // what came is read.
  peer.check = async () => {
    const out = peer.outbox.splice(0), seals = out.filter(e => e.cls === 'seal'), feed = out.filter(e => e.cls === 'scope');
    if (seals.length) await deliver(peer, seals.map(env => ({ env })));
    if (feed.length) await publish(peer, feed);
    return ctx.requestsRead();
  };
  peer.agree = () => { ctx.social.me.conduct = { v: ctx.PantheonRequests.CONDUCT.v, at: Date.now() }; };
  peer.friend = other => { const c = Ct.find(ctx.social.contacts, other.ctx.social.vault.dl.id); return !!c && c.state === 'friend'; };
  peer.card = () => ctx.social.me.card;
  peer.lists = () => vm.runInContext('requestsLists()', ctx);   // (a const in requests.js: not a property of the context)
  // What social.js does with friends' envelopes, for what requests.js takes from it: each friend's envelope opened and
  // anything not a shared part handed to requestsOnFriendContent.
  peer.readFriends = async () => {
    let n = 0;
    const order = { seal: 0, open: 1, scope: 2 };
    for (const m of peer.store.slice().sort((a, b) => order[a.json.cls] - order[b.json.cls])) {
      const o = await S.open(m.json, ctx.social.ring, id => Ct.cardOf(ctx.social.contacts, id), Date.now());
      if (!o.ok) continue;
      if (o.kind === 'scope.key') {   // as social.js keeps a friend's scope key
        const held = ctx.social.vault.held[o.from] = ctx.social.vault.held[o.from] || {};
        held[o.data.scope] = [{ epoch: o.data.epoch, key: o.data.key, skPub: o.data.skPub, label: o.data.label }];
        ctx.social.ring = await S.keyring(ctx.social.vault);
        peer.store = peer.store.filter(x => x.id !== m.id);
        continue;
      }
      if (await ctx.requestsOnFriendContent(o, Date.now())) n++;
      peer.store = peer.store.filter(x => x.id !== m.id);
    }
    return n;
  };
  peer.contact = other => Ct.find(ctx.social.contacts, other.ctx.social.vault.dl.id);
  relay.peers.push(peer);
  return peer;
}

const tests = [];
const T = (name, fn) => tests.push({ name, fn });
const fails = async fn => { try { await fn(); return ''; } catch (e) { return String(e && e.message || e); } };
const idOf = p => p.ctx.social.vault.dl.id;
const fpOf = p => p.ctx.relayFp(idOf(p));
// Bo's sealed mail to someone (an envelope of a kind any friend may send), through the made-up relay.
async function mailFrom(from, to) {
  const S = from.ctx.PantheonSocialCrypto, s = await S.packContent('acct.stats', { stats: {} });
  return deliver(from, [{ env: await S.seal({ padded: s.padded, z: s.z, from: idOf(from), myBox: from.ctx.social.ring.boxes[0], toBox: to.card().box, t: Date.now() }) }]);
}

// ---- piece 2: block at the relay, mute ----
let bo, lin, dee;
T('piece 2: blocking a friend refuses their key at my mailbox on the relay; their mail is then dropped there', async () => {
  bo = await makePeer('Bo'); lin = await makePeer('Lin'); dee = await makePeer('Dee');
  await lin.ctx.socialAddFriend(bo.card(), 'file'); await lin.ctx.socialAddFriend(dee.card(), 'file');
  await mailFrom(bo, lin);
  const before = lin.store.length;
  await lin.ctx.socialBlock(idOf(bo));
  await mailFrom(bo, lin);
  const fp = await fpOf(bo);
  return before === 1 && lin.store.length === 0 && (relay.refused.Lin || []).includes(fp) && lin.ctx.social.me.refused.includes(fp);
});
T('piece 2: a block made while not connected reaches the relay at the next check', async () => {
  lin.ctx.relayOn = () => false;
  await lin.ctx.socialBlock(idOf(dee));
  const fp = await fpOf(dee), offline = !(relay.refused.Lin || []).includes(fp);
  lin.ctx.relayOn = () => true;
  const r = await lin.ctx.requestsRefuseSync(), again = await lin.ctx.requestsRefuseSync();
  return offline && r.sent === true && again.sent === false && relay.refused.Lin.includes(fp) && relay.refused.Lin.length === 2;
});
T('piece 2: unblocking takes the key off the relay; mute marks a friend who stays a friend', async () => {
  await lin.ctx.socialUnblock(idOf(dee));
  const fp = await fpOf(dee), off = !relay.refused.Lin.includes(fp) && relay.refused.Lin.length === 1;
  await bo.ctx.socialAddFriend(lin.card(), 'file');
  await bo.ctx.requestsSetMute(idOf(lin), true);
  const c = bo.ctx.PantheonContacts.find(bo.ctx.social.contacts, idOf(lin));
  await bo.ctx.requestsSetMute(idOf(lin), false);
  const c2 = bo.ctx.PantheonContacts.find(bo.ctx.social.contacts, idOf(lin));
  return off && c.muted === true && c.state === 'friend' && c2.muted === false && c2.state === 'friend';
});

// ---- piece 3: friend requests ----
let ana, kai, cass, dax, eve, base = 0;
T('the rules come first: no request before agreeing', async () => {
  ana = await makePeer('Ana'); kai = await makePeer('Kai'); cass = await makePeer('Cass'); dax = await makePeer('Dax'); eve = await makePeer('Eve');
  base = relay.sent.length;
  const e = await fails(() => ana.ctx.requestsSend(kai.card(), 'hi'));
  return e === 'Agree to the rules first.' && relay.sent.length === base;
});
T('a request goes with the relay\'s request flag and waits in "Sent by you"; the same player is not asked twice in a week', async () => {
  ana.agree();
  const r = await ana.ctx.requestsSend(kai.card(), 'from the radshare\nlast night');
  const again = await ana.ctx.requestsSend(kai.card(), 'again');
  const out = ana.lists().out;
  return r.status === 'asked' && again.status === 'again_soon' && relay.sent.length === base + 1 && relay.sent[base].req === true
    && out.length === 1 && out[0].name === 'Kai' && kai.store.length === 1;
});
T('the request reaches Kai as a request (name, note), and its envelope leaves the store', async () => {
  const q = await kai.check();
  const inList = kai.lists().in;
  return q.asked.join() === 'Ana' && inList.length === 1 && inList[0].note === 'from the radshare last night' && inList[0].name === 'Ana'
    && kai.store.length === 0 && !kai.friend(ana) && vm.runInContext('requestsCount()', kai.ctx) === 1;
});
T('accepting makes them friends on both PCs, and each is told to share', async () => {
  const a = await kai.ctx.requestsAccept(ana.ctx.social.vault.dl.id);
  const answered = kai.outbox.length === 1;
  await kai.check();
  const q = await ana.check();
  return a.name === 'Ana' && answered && kai.friend(ana) && ana.friend(kai) && q.accepted.join() === 'Kai'
    && ana.lists().out.length === 0 && kai.lists().in.length === 0 && ana.ctx.relay.shareSoon === true && kai.ctx.relay.shareSoon === true;
});
T('declining sends nothing back, and the request is gone', async () => {
  dax.agree();
  await dax.ctx.requestsSend(kai.card(), '');
  await kai.check();
  const sentBefore = relay.sent.length;
  await kai.ctx.requestsDecline(dax.ctx.social.vault.dl.id);
  await kai.check();
  return kai.outbox.length === 0 && relay.sent.length === sentBefore && kai.lists().in.length === 0 && dax.lists().out.length === 1 && !kai.friend(dax);
});
T('a cancelled request leaves Kai\'s list at his next check', async () => {
  eve.agree();
  await eve.ctx.requestsSend(kai.card(), 'hello');
  await kai.check();
  const had = kai.lists().in.length;
  await eve.ctx.requestsCancel(kai.ctx.social.vault.dl.id);
  await eve.check();
  const q = await kai.check();
  return had === 1 && q.cancelled === 1 && kai.lists().in.length === 0 && eve.lists().out.length === 0;
});
// (2026-12-25, found with a private copy of the relay) The helper lists the store newest first, as here.
T('withdrawn and asked again before Kai looks: the new request is there; only withdrawn: nothing is, and nothing is announced', async () => {
  const wait = () => new Promise(r => setTimeout(r, 5)), id = kai.ctx.social.vault.dl.id;
  await eve.ctx.requestsSend(kai.card(), 'first'); await wait();
  await eve.ctx.requestsCancel(id); await eve.check(); await wait();
  await eve.ctx.requestsSend(kai.card(), 'second');
  kai.store.reverse();
  const q = await kai.check(), again = kai.lists().in.map(x => x.note).join();
  await kai.ctx.requestsDecline(idOf(eve));
  await eve.ctx.requestsCancel(id); await eve.check(); await kai.check(); await wait();
  await eve.ctx.requestsSend(kai.card(), 'third'); await wait();
  await eve.ctx.requestsCancel(id); await eve.check();
  kai.store.reverse();
  const n = await kai.check();
  kai.store.length = 0;   // the withdrawal of a request he had declined stays unopened
  return q.asked.length === 1 && again === 'second' && n.asked.length === 0 && kai.lists().in.length === 0 && eve.lists().out.length === 0;
});
T('a withdrawal that comes late does not take a newer request away', async () => {
  const id = kai.ctx.social.vault.dl.id;
  await eve.ctx.requestsSend(kai.card(), 'first');
  await eve.ctx.requestsCancel(id);   // still waiting to go out
  await new Promise(r => setTimeout(r, 5));
  await eve.ctx.requestsSend(kai.card(), 'second');
  await kai.check();
  await eve.check(); await kai.check();
  const kept = kai.lists().in.map(x => x.note).join();
  await eve.ctx.requestsCancel(id); await eve.check(); await kai.check();
  return kept === 'second' && kai.lists().in.length === 0;
});
T('blocking a request refuses the key at the relay too: its next request is dropped there, unseen', async () => {
  cass.agree();
  await cass.ctx.requestsSend(kai.card(), 'hey');
  await kai.check();
  await kai.ctx.requestsBlockRequest(cass.ctx.social.vault.dl.id);
  const fp = await cass.ctx.relayFp(cass.ctx.social.vault.dl.id);
  const refusedAtRelay = (relay.refused.Kai || []).includes(fp);
  await cass.ctx.requestsSend(kai.card(), 'again', true);
  const q = await kai.check();
  const blocked = kai.ctx.PantheonContacts.find(kai.ctx.social.contacts, cass.ctx.social.vault.dl.id);
  return refusedAtRelay && kai.store.length === 0 && q.asked.length === 0 && kai.lists().in.length === 0 && blocked.state === 'blocked'
    && kai.ctx.social.me.refused.includes(fp);
});
T('unblocking takes the key off the relay\'s refusals', async () => {
  await kai.ctx.socialUnblock(cass.ctx.social.vault.dl.id);
  const fp = await cass.ctx.relayFp(cass.ctx.social.vault.dl.id);
  return !(relay.refused.Kai || []).includes(fp) && !kai.ctx.social.me.refused.includes(fp);
});
T('a request carrying another player\'s card, and a stranger\'s other mail, stay unopened and out of the list', async () => {
  const S = eve.ctx.PantheonSocialCrypto, Q = eve.ctx.PantheonRequests, now = Date.now();
  const p = await S.packContent('req', Q.reqData(ana.card(), 'it is me, Ana'));
  const forged = await S.seal({ padded: p.padded, z: p.z, from: eve.ctx.social.vault.dl.id, myBox: eve.ctx.social.ring.boxes[0], toBox: kai.card().box, t: now });
  const s = await S.packContent('acct.stats', { stats: {} });
  const other = await S.seal({ padded: s.padded, z: s.z, from: eve.ctx.social.vault.dl.id, myBox: eve.ctx.social.ring.boxes[0], toBox: kai.card().box, t: now });
  await deliver(eve, [{ env: forged, req: true }, { env: other }]);
  const q = await kai.check();
  return q.asked.length === 0 && kai.lists().in.length === 0 && kai.store.length === 2;
});
// (Security review, 2026-12-25)
T('a request sent without the relay\'s request flag is not taken; one from a share file (no mark) is; one from a limited key is listed apart and not announced', async () => {
  const gus = await makePeer('Gus'), hal = await makePeer('Hal'), ian = await makePeer('Ian'), jo = await makePeer('Jo');
  const ask = async from => { const S = from.ctx.PantheonSocialCrypto, p = await S.packContent('req', from.ctx.PantheonRequests.reqData(from.card(), 'hi'));
    return S.seal({ padded: p.padded, z: p.z, from: idOf(from), myBox: from.ctx.social.ring.boxes[0], toBox: jo.card().box, t: Date.now() }); };
  await deliver(gus, [{ env: await ask(gus) }]);
  const q1 = await jo.check(), none = q1.asked.length === 0 && jo.lists().in.length === 0 && jo.store.length === 1;
  const file = await ask(hal);
  jo.store.push({ id: file.id, sender: await jo.ctx.socialSenderFolder(file.from), json: JSON.parse(JSON.stringify(file)) });
  const q2 = await jo.check();
  relay.limited = ['Ian']; await deliver(ian, [{ env: await ask(ian), req: true }]); relay.limited = [];
  const q3 = await jo.check(), kept = jo.lists().in;
  return none && q2.asked.join() === 'Hal' && q3.asked.length === 0 && kept.length === 2 && kept.find(x => x.name === 'Ian').filtered === true && !kept.find(x => x.name === 'Hal').filtered;
});
T('a friend added by link while connected gets a request too (not kept in "Sent by you")', async () => {
  const before = relay.sent.length;
  await dax.ctx.socialAddFriend(cass.card(), 'link');
  await new Promise(r => setTimeout(r, 200));
  const q = await cass.check();
  return dax.friend(cass) && relay.sent.length === before + 1 && relay.sent[before].req === true && q.asked.join() === 'Dax' && dax.lists().out.every(x => x.name !== 'Cass');
});

// ---- piece 5: the whispered name check ----
let ivo, mae;
T('piece 5: a request can carry a name check; the line to whisper uses their in-game name, and the code stays on the sender\'s PC', async () => {
  ivo = await makePeer('Ivo'); mae = await makePeer('Mae'); ivo.agree();
  const r = await ivo.ctx.requestsSend(mae.card(), 'radshare?', false, true);
  const w = ivo.lists().out[0].whisper, env = JSON.stringify(mae.store[0].json);
  await mae.check();
  const item = mae.lists().in[0];
  return r.status === 'asked' && /^\/w Mae \d{6}$/.test(r.line) && r.line.endsWith(w.code) && !env.includes(w.code)
    && item.check && item.check.tries === 0 && !('code' in item.check);
});
T('piece 5: a wrong code counts a try; the right one marks the name and tells the sender', async () => {
  const code = ivo.lists().out[0].whisper.code, wrong = code === '000000' ? '000001' : '000000', id = idOf(ivo);
  const bad = await mae.ctx.requestsWhisperIn(id, '12');
  const w1 = await mae.ctx.requestsWhisperIn(id, wrong);
  const ok = await mae.ctx.requestsWhisperIn(id, code.slice(0, 3) + ' ' + code.slice(3));
  const item = mae.lists().in[0];
  await mae.check(); await ivo.check();
  return bad.status === 'bad' && w1.status === 'wrong' && w1.left === 2 && ok.status === 'ok' && mae.ctx.PantheonRequests.nameChecked(item)
    && ivo.lists().out[0].whisper.state === 'checked';
});
T('piece 5: the mark stays with the friend on accepting, and goes if their card\'s name changes', async () => {
  await mae.ctx.requestsAccept(idOf(ivo)); await mae.check(); await ivo.check();
  const c = mae.contact(ivo), Q = mae.ctx.PantheonRequests;
  return mae.friend(ivo) && ivo.friend(mae) && Q.nameChecked(c) && !Q.nameChecked(Object.assign({}, c, { name: 'Ivo2' }));
});
T('piece 5: between friends, three wrong codes close the check, and a new code can be sent', async () => {
  await mae.ctx.requestsProve(idOf(ivo));
  const code = mae.contact(ivo).whisperOut.code, wrong = code === '111111' ? '222222' : '111111';
  await mae.check(); await ivo.readFriends();
  const tries = [];
  for (let i = 0; i < 4; i++) tries.push((await ivo.ctx.requestsWhisperIn(idOf(mae), wrong)).status);
  const late = await ivo.ctx.requestsWhisperIn(idOf(mae), code);
  await ivo.check(); await mae.readFriends();
  const closedOnMae = mae.contact(ivo).whisperOut.state === 'closed';
  await mae.ctx.requestsProve(idOf(ivo));
  const code2 = mae.contact(ivo).whisperOut.code;
  await mae.check(); await ivo.readFriends();
  const ok = await ivo.ctx.requestsWhisperIn(idOf(mae), code2);
  await ivo.check(); await mae.readFriends();
  return tries.join() === 'wrong,wrong,closed,closed' && late.status === 'closed' && closedOnMae && ok.status === 'ok'
    && ivo.ctx.PantheonRequests.nameChecked(ivo.contact(mae)) && mae.contact(ivo).whisperOut.state === 'checked';
});

// ---- piece 7: presence ----
let nia, oto, pax;
const liveAt = activity => async () => ({ setting: 'on', live: { found: true, writing: true, activity } });
const seen = (reader, of) => reader.ctx.PantheonPresence.current(vm.runInContext('presence', reader.ctx).friends[idOf(of)], Date.now());   // (a const in presence.js)
T('piece 7: presence is off by default: nothing is looked at or published until the Sharing tab gives it to friends', async () => {
  nia = await makePeer('Nia'); oto = await makePeer('Oto'); pax = await makePeer('Pax');
  for (const [a, b] of [[nia, oto], [oto, nia], [nia, pax], [pax, nia]]) await a.ctx.socialAddFriend(b.card(), 'file');
  let asked = 0;
  const r = await nia.ctx.presenceTick(async () => { asked++; return {}; });
  return r === null && asked === 0 && nia.outbox.length === 0 && nia.ctx.presenceReaders().length === 0;
});
T('piece 7: given to one friend, the hub goes to the feed with a 15-minute expiry; that friend sees it, the other cannot open it', async () => {
  nia.ctx.social.me.sharing = { scopes: { presence: { audience: 'chosen', chosen: [idOf(oto)] } } };
  const r = await nia.ctx.presenceTick(liveAt({ kind: 'hub', name: 'Fortuna', squad: 'secret' }));
  await nia.check(); await oto.readFriends(); await pax.readFriends();
  const o = seen(oto, nia), pub = relay.published.filter(x => x.from === 'Nia');
  return r.state === 'hub' && r.publish && pub.length === 1 && pub[0].exp - Date.now() > 14 * 60000 && pub[0].exp - Date.now() <= 15 * 60000
    && o && o.state === 'hub' && o.where === 'Fortuna' && !('squad' in o) && seen(pax, nia) === null;
});
T('piece 7: the same place again, or a change within 2 minutes, publishes nothing', async () => {
  const before = relay.published.length;
  const same = await nia.ctx.presenceTick(liveAt({ kind: 'hub', name: 'Fortuna' }));
  const moved = await nia.ctx.presenceTick(liveAt({ kind: 'mission', name: 'Mot', missionType: 'Survival' }));
  await nia.check();
  return !same.publish && !moved.publish && moved.state === 'mission' && relay.published.length === before;
});
T('piece 7: a change after 2 minutes replaces the one before in the slot', async () => {
  nia.ctx.social.me.presence.last.at -= 3 * 60000;
  const r = await nia.ctx.presenceTick(liveAt({ kind: 'mission', name: 'Mot', missionType: 'Survival', steelPath: true }));
  await nia.check(); await oto.readFriends();
  const o = seen(oto, nia);
  return r.publish && o.state === 'mission' && oto.ctx.PantheonPresence.placeText(o) === 'Steel Path Survival \u00b7 Mot' && oto.store.length === 0;
});
T('piece 7: "Show me as away" sends "offline" once, so the friend stops seeing it, then nothing', async () => {
  await nia.ctx.presenceSetAway(true);
  await nia.check(); await oto.readFriends();
  const after = relay.published.length;
  const r = await nia.ctx.presenceTick(liveAt({ kind: 'hub', name: 'Cetus' }));
  return seen(oto, nia) === null && r === null && relay.published.length === after;
});

// ---- piece 8: who may send me friend requests ----
let qin, rue, sol;
T('piece 8: "Nobody" is one call to the relay ("requests": "none"); a request is then dropped there, and nothing else changes', async () => {
  qin = await makePeer('Qin'); rue = await makePeer('Rue'); sol = await makePeer('Sol'); rue.agree(); sol.agree(); qin.agree();
  const calls = relay.refuseCalls || 0;
  const s = await qin.ctx.requestsSetAskers('nobody'), again = await qin.ctx.requestsRefuseSync();
  await rue.ctx.requestsSend(qin.card(), 'hi');
  const q = await qin.check();
  return s.sent && !again.sent && relay.refuseCalls === calls + 1 && relay.policy.Qin === 'none' && qin.ctx.social.me.askersSent === 'nobody'
    && qin.store.length === 0 && q.asked.length === 0 && (relay.refused.Qin || []).length === 0;
});
T('piece 8: with "Nobody", mail from a stranger is dropped unopened, but the answer from someone I asked still comes', async () => {
  const S = rue.ctx.PantheonSocialCrypto, now = Date.now();
  const p = await S.packContent('req', rue.ctx.PantheonRequests.reqData(rue.card(), 'unflagged'));
  await deliver(rue, [{ env: await S.seal({ padded: p.padded, z: p.z, from: idOf(rue), myBox: rue.ctx.social.ring.boxes[0], toBox: qin.card().box, t: now }) }]);
  await qin.ctx.requestsSend(sol.card(), 'from Qin');
  await sol.check();
  await sol.ctx.requestsAccept(idOf(qin)); await sol.check();
  const q = await qin.check();
  return q.asked.length === 0 && qin.lists().in.length === 0 && q.accepted.join() === 'Sol' && qin.friend(sol) && qin.store.length === 0;
});
T('piece 8: "Anyone" again lets requests through', async () => {
  await qin.ctx.requestsSetAskers('anyone');
  await rue.ctx.requestsSend(qin.card(), 'again', true);
  const q = await qin.check();
  return relay.policy.Qin === 'any' && q.asked.join() === 'Rue' && qin.lists().in.length === 1;
});

// ---- piece 9: relic matching ----
const RELIC_TABLE = { 'axi a1': ['Lavos Prime Neuroptics Blueprint', 'Forma Blueprint'], 'lith b2': ['Nikana Prime Hilt'] };
const relicRewards = name => RELIC_TABLE[nia.ctx.PantheonHelpRelics.keyOf(name)] || [];
T('piece 9: the Relics part is nobody\'s until given; then it goes to the feed, only that friend reads it, and it is kept', async () => {
  nia.relics = { tiles: [{ name: 'Axi A1', refinement: 'Radiant', count: 2 }], needs: ['Nikana Prime Hilt'] };
  const none = await nia.ctx.helpPublish('relics', false);
  nia.ctx.social.me.sharing = { scopes: { presence: { audience: 'chosen', chosen: [idOf(oto)] }, relics: { audience: 'chosen', chosen: [idOf(oto)] } } };
  const sent = await nia.ctx.helpPublish('relics', false);
  await nia.check(); await oto.readFriends(); await pax.readFriends();
  const f = oto.helpFriends('relics'), line = oto.ctx.PantheonHelpRelics.line('Axi A1', f, relicRewards);
  return none === false && sent === true && f.length === 1 && f[0].name === 'Nia' && f[0].data.owned[0].ref === 'radiant'
    && line.text === 'Nia has this relic' && pax.helpFriends('relics').length === 0 && oto.ctx.localStorage.getItem('pantheon.help.friends').includes('Axi A1');
});
T('piece 9: unchanged, or changed within 10 minutes, nothing goes; after 10 minutes the new part replaces the old', async () => {
  const before = relay.published.length, same = await nia.ctx.helpPublish('relics', false);
  nia.relics.tiles.push({ name: 'Lith B2', refinement: 'Intact', count: 1 });
  const soon = await nia.ctx.helpPublish('relics', false);
  nia.ctx.social.me.help.relics.at -= 11 * 60000;
  const later = await nia.ctx.helpPublish('relics', false);
  await nia.check(); await oto.readFriends();
  const f = oto.helpFriends('relics'), mine = { id: 'me', name: 'Oto', data: { owned: [], needs: ['Lavos Prime Neuroptics Blueprint'], updated: 1 } };
  const forMe = oto.ctx.PantheonHelpRelics.forMe(mine, f[0], relicRewards);
  return !same && !soon && later && relay.published.length === before + 1 && f[0].data.owned.length === 2 && forMe.length === 1 && forMe[0].relic === 'Axi A1';
});
T('piece 9: a muted friend\'s part is kept but not matched', async () => {
  oto.ctx.social.contacts = { v: 1, list: oto.ctx.social.contacts.list.map(c => (c.id === idOf(nia) ? Object.assign({}, c, { muted: true }) : c)) };
  const muted = oto.helpFriends('relics').length;
  oto.ctx.social.contacts = { v: 1, list: oto.ctx.social.contacts.list.map(c => (c.id === idOf(nia) ? Object.assign({}, c, { muted: false }) : c)) };
  return muted === 0 && oto.helpFriends('relics').length === 1;
});

// ---- piece 10: squad posts ----
const squadsOf = p => p.ctx.squadsFriends();
T('piece 10: a squad post to all friends reaches every friend, not a stranger; with nobody it is refused', async () => {
  const refused = await fails(() => nia.ctx.squadsPost({ what: 'x', slots: 1 }));
  nia.ctx.social.me.sharing = { scopes: Object.assign({}, nia.ctx.social.me.sharing.scopes, { squads: { audience: 'all' } }) };
  const r = await nia.ctx.squadsPost({ what: 'Axi A1 radshare', relic: 'Axi A1', slots: 1, at: 0, note: 'radiant' });
  await nia.check(); await oto.readFriends(); await pax.readFriends(); await qin.readFriends();
  const o = squadsOf(oto), p = squadsOf(pax);
  return /Nobody gets your squad posts/.test(refused) && r.sent && o.length === 1 && o[0].name === 'Nia' && o[0].post.what === 'Axi A1 radshare' && o[0].state === 'open' && p.length === 1 && squadsOf(qin).length === 0
    && relay.published.slice(-1)[0].exp === r.post.at + 60 * 60000;
});
T('piece 10: "I\'m in" is sealed mail to the poster, whose Pantheon adds them and publishes it again: full, with the /invite line', async () => {
  const post = squadsOf(oto)[0];
  await oto.ctx.squadsJoin(idOf(nia), post.post, false);
  await pax.ctx.squadsJoin(idOf(nia), squadsOf(pax)[0].post, false);   // the slot is gone by the time this is read
  const asked = oto.ctx.PantheonSquads.mine(post.post, idOf(oto), oto.ctx.social.me.squadAsked[post.post.id], Date.now());
  await oto.check(); await pax.check(); await nia.readFriends(); await nia.check(); await oto.readFriends(); await pax.readFriends();
  const mine = nia.ctx.squadsMine(), S = nia.ctx.PantheonSquads, o = squadsOf(oto)[0], p = squadsOf(pax)[0];
  return asked === 'asked' && mine.joined.map(j => j.name).join() === 'Oto' && S.stateOf(mine, Date.now()) === 'full' && S.invites(mine).join() === '/invite Oto'
    && o.state === 'full' && S.mine(o.post, idOf(oto), 1, Date.now()) === 'in' && S.mine(p.post, idOf(pax), pax.ctx.social.me.squadAsked[p.post.id], Date.now()) === 'late';
});
T('piece 10: "I\'m out" frees the place; a cancelled post leaves friends\' lists', async () => {
  await oto.ctx.squadsJoin(idOf(nia), squadsOf(oto)[0].post, true);
  await oto.check(); await nia.readFriends(); await nia.check(); await pax.readFriends();
  const open = squadsOf(pax)[0].state;
  await nia.ctx.squadsEnd('cancel'); await nia.check(); await pax.readFriends(); await oto.readFriends();
  return nia.ctx.squadsMine().joined.length === 0 && open === 'open' && squadsOf(pax).length === 0 && squadsOf(oto).length === 0
    && !(squadsOf(oto)[0]) && (await nia.ctx.helpPart('squads')).data.state === 'cancelled';
});

// ---- piece 11: goal help and shared farming ----
const goalSources = name => ({ 'orokin cell': [{ kind: 'Mission', where: 'Hydron, Sedna (Defense)', rotation: 'A', chance: 3 }] })[String(name).toLowerCase()] || [];
T('piece 11: the Goals part, once given, reaches that friend, who sees what is missing and where both farm together', async () => {
  nia.goals = [{ goal: { item: 'Gara', count: 1 }, done: false, missing: [{ id: 'Orokin Cell', count: 2 }, { id: 'Neural Sensors', count: 1 }] }];
  const before = await nia.ctx.helpPublish('goals', false);
  nia.ctx.social.me.sharing = { scopes: Object.assign({}, nia.ctx.social.me.sharing.scopes, { goals: { audience: 'chosen', chosen: [idOf(oto)] } }) };
  const sent = await nia.ctx.helpPublish('goals', false);
  await nia.check(); await oto.readFriends(); await pax.readFriends();
  const G = oto.ctx.PantheonHelpGoals, f = oto.helpFriends('goals');
  const mine = { id: 'me', name: 'Oto', data: G.mine([{ goal: { item: 'Nidus', count: 1 }, missing: [{ id: 'Orokin Cell', count: 1 }] }], id => id, 1) };
  const together = G.farming([mine].concat(f), goalSources), help = G.helpFor(f[0], { spare: p => (p === 'Orokin Cell' ? 3 : 0), tradable: () => false });
  return before === false && sent && f.length === 1 && f[0].data.goals[0].missing.length === 2 && pax.helpFriends('goals').length === 0
    && together.length === 1 && together[0].people.map(p => p.name).join() === 'Oto,Nia' && help[0].part === 'Orokin Cell' && help[0].ways[0].kind === 'together';
});

// ---- piece 12: trades, prices off ----
T('piece 12: a wishlist and tradeables, each given to one friend, meet on both PCs; the /w lines; nothing else learns of them', async () => {
  nia.wish = [{ item: 'Arcane Energize', n: 1 }]; nia.spares = [{ item: 'Nikana Prime Hilt', n: 2 }];
  oto.wish = [{ item: 'Nikana Prime Hilt', n: 1 }]; oto.spares = [{ item: 'Arcane Energize', n: 1 }, { item: 'Serration', n: 1, rank: 10 }];
  nia.ctx.social.me.sharing = { scopes: Object.assign({}, nia.ctx.social.me.sharing.scopes, { wishlist: { audience: 'chosen', chosen: [idOf(oto)] }, tradeables: { audience: 'chosen', chosen: [idOf(oto)] } }) };
  oto.ctx.social.me.sharing = { scopes: Object.assign({}, oto.ctx.social.me.sharing && oto.ctx.social.me.sharing.scopes, { wishlist: { audience: 'all' }, tradeables: { audience: 'all' } }) };
  for (const p of [nia, oto]) { await p.ctx.helpPublish('wishlist', false); await p.ctx.helpPublish('tradeables', false); await p.check(); }
  await nia.readFriends(); await oto.readFriends(); await pax.readFriends();
  const H = nia.ctx.PantheonHelpTrades, theirWish = oto.helpFriends('wishlist'), theirSpares = nia.helpFriends('tradeables');
  const give = H.matches({ items: nia.spares }, nia.helpFriends('wishlist')[0].data), get = H.matches(theirSpares[0].data, { items: nia.wish });
  return theirWish.length === 1 && theirWish[0].data.items[0].item === 'Arcane Energize' && H.matches({ items: nia.spares }, { items: oto.wish })[0].n === 1
    && give.length === 1 && give[0].item === 'Nikana Prime Hilt' && give[0].n === 1 && get.length === 1 && get[0].item === 'Arcane Energize'
    && theirSpares[0].data.items.find(x => x.item === 'Serration').rank === 10 && pax.helpFriends('wishlist').length === 0 && pax.helpFriends('tradeables').length === 0
    && H.whisper('Oto', get[0].item, false) === '/w Oto Hi! Do you still have a spare Arcane Energize? It is on my wishlist.';
});

// (2026-12-20) The shared round (app/js/live-share.js): presence, played-with and help share one timer, and a round
// asks the helper for /api/live once however many look; each keeps its own pace; help rests while hidden.
T('live share: one /api/live read a round for every feature looking; each keeps its own pace; help rests while hidden', async () => {
  let now = 1000000, state = 'active', reads = 0, round = null;
  const ctx = { console, Promise, Object, Math, Array, JSON, Date: { now: () => now },
    api: async p => { if (p === '/api/live') reads++; return { live: { found: true, n: reads } }; },
    PantheonActive: { state: () => state, every: (ms, fn) => { round = fn; return { stop() {} }; } } };
  vm.createContext(ctx);
  vm.runInContext(source('app/js/live-share.js'), ctx, { filename: 'live-share.js' });
  const runs = { presence: 0, played: 0, help: 0 }, seen = [];
  const look = name => async () => { runs[name]++; seen.push((await ctx.liveRead()).n); };
  ctx.liveSubscribe('presence', 30000, look('presence'), { whenHidden: 'run' });
  ctx.liveSubscribe('played', 60000, look('played'), { whenHidden: 'run' });
  const help = ctx.liveSubscribe('help', 60000, async () => { runs.help++; }, { whenHidden: 'pause' });
  for (let i = 0; i < 4; i++) { await round(); now += 30000; }     // 2 minutes in use
  const inUse = Object.assign({ reads }, runs);
  state = 'hidden';
  for (let i = 0; i < 4; i++) { await round(); now += 30000; }     // 2 minutes hidden
  const asked = await ctx.liveRead(async () => ({ live: { found: true, n: 'asked' } }));
  help.stop();
  state = 'active'; await round(); await round();
  return inUse.reads === 4 && inUse.presence === 4 && inUse.played === 2 && inUse.help === 2 && seen.slice(0, 2).join() === '1,1'
    && reads === 9 && runs.presence === 9 && runs.played === 5 && runs.help === 2 && asked.n === 'asked' && vm.runInContext('liveShare', ctx).subs.length === 2;
});

// ---- (2026-12-20) relay-account.js: Report ----
T('report: a friend, a request or a squad post goes to the relay with the key, the reason and what it was; "Also block" blocks', async () => {
  const kip = await makePeer('Kip'), zed = await makePeer('Zed'), rey = await makePeer('Rey');
  await kip.ctx.socialAddFriend(zed.card(), 'file');
  const a = await kip.ctx.reportSend({ id: idOf(zed), name: 'Zed', what: 'friend' }, 'harassment', 'kept insulting me');
  const b = await kip.ctx.reportSend({ id: idOf(rey), name: 'Rey', what: 'squad', text: 'Selling plat, cheap' }, 'rmt', '');
  await kip.ctx.reportBlock({ id: idOf(zed), what: 'friend' });
  const noReason = await fails(() => kip.ctx.reportSend({ id: idOf(zed), what: 'friend' }, '', ''));
  const self = await fails(() => kip.ctx.reportSend({ id: idOf(kip), what: 'friend' }, 'spam', ''));
  const [ra, rb] = relay.reports.slice(-2);
  return a.id === ra.id && ra.by === 'Kip' && ra.target === await fpOf(zed) && ra.reason === 'harassment' && ra.note === 'About a friend. kept insulting me'
    && b.id === rb.id && rb.target === await fpOf(rey) && rb.note === 'About a squad post. It said: "Selling plat, cheap".'
    && kip.ctx.PantheonContacts.find(kip.ctx.social.contacts, idOf(zed)).state === 'blocked'
    && /pick what is wrong/i.test(noReason) && /400/.test(self) && relay.reports.length === 2;
});

// ---- (2026-12-20) relay-account.js: "Don't list my name" ----
T('name search: the card\'s name is listed by default, once; "Don\'t list my name" takes it out; a new card name goes again; a refusal waits', async () => {
  const una = await makePeer('Una'), calls = () => relay.nameCalls;
  const first = await una.ctx.relayNameSync(false), listed = relay.names.Una, c1 = calls();
  const again = await una.ctx.relayNameSync(false), c2 = calls();
  const off = await una.ctx.relaySetNameList(false), gone = !('Una' in relay.names);
  const on = await una.ctx.relaySetNameList(true), back = relay.names.Una;
  una.ctx.social.me = Object.assign({}, una.ctx.social.me, { card: Object.assign({}, una.ctx.social.me.card, { name: 'Una Renamed' }) });
  const renamed = await una.ctx.relayNameSync(false), newName = relay.names.Una;
  una.ctx.social.me = Object.assign({}, una.ctx.social.me, { card: Object.assign({}, una.ctx.social.me.card, { name: 'Una Third' }) });
  relay.nameCalls = 0;
  const realCall = una.ctx.relayCall;
  una.ctx.relayCall = async (m, p, b, d) => (p === '/v1/name' ? (relay.nameCalls++, { ok: false, status: 429, body: { error: 'name_wait' } }) : realCall(m, p, b, d));
  const refused = await una.ctx.relayNameSync(false), waits = await una.ctx.relayNameSync(false), n429 = relay.nameCalls;
  una.ctx.relayCall = realCall;
  return first.sent && first.listed && listed === 'Una' && c1 === 1 && !again.sent && c2 === 1 && off.sent && !off.listed && gone
    && on.sent && back === 'Una' && renamed.sent && newName === 'Una Renamed' && una.ctx.social.me.nameListSent.name === 'Una Renamed'
    && !refused.sent && /429/.test(refused.problem) && !waits.sent && n429 === 1;
});

// ---- (2026-12-20) relay-account.js: Export my data ----
T('export: the relay\'s answer is saved as one JSON file named by the day; a second the same day is refused in plain words', async () => {
  const vic = await makePeer('Vic'), saved = [];
  vic.ctx.Blob = class { constructor(parts, o) { this.text = parts.join(''); this.type = o.type; } };
  vic.ctx.friendsSaveBlob = async (blob, name, description, mime, ext) => { saved.push({ blob, name, mime, ext }); return 'saved'; };
  await vic.ctx.relayNameSync(false);
  const how = await vic.ctx.relayExport(), file = saved[0], data = JSON.parse(file.blob.text);
  const again = await fails(() => vic.ctx.relayExport());
  return how === 'saved' && saved.length === 1 && /^pantheon-relay-data-\d{4}-\d{2}-\d{2}\.json$/.test(file.name) && file.mime === 'application/json' && file.ext === '.json'
    && data.key.fp === await fpOf(vic) && data.names[0].name === 'Vic' && /one export a day/.test(again) && saved.length === 1;
});

// ---- (2026-12-20) relay-account.js: Forget me ----
T('forget: the relay forgets the key, this PC drops its relay state and disconnects; the identity, friends and choices stay; cooling-off is said plainly', async () => {
  const wen = await makePeer('Wen'), pal = await makePeer('Pal');
  await wen.ctx.socialAddFriend(pal.card(), 'file');
  await wen.ctx.relayNameSync(false);
  const helperCalls = [];
  wen.ctx.relayHelper = async (p, v) => { helperCalls.push(p); return {}; };
  wen.ctx.social.me = Object.assign({}, wen.ctx.social.me, { refused: ['f'], requests: { in: [{ id: 'x' }], out: [] }, help: { goals: { hash: 'h' } }, conduct: { v: 1, at: 1 }, nameList: true });
  wen.ctx.localStorage.setItem('pantheon.help.friends', '{"goals":{}}');
  relay.cooling = 'Wen';
  const cool = await fails(() => wen.ctx.relayForget());
  const stillOn = wen.ctx.relayOn === undefined || wen.ctx.social.me.relay.on === true;
  relay.cooling = null;
  const ok = await wen.ctx.relayForget(), me = wen.ctx.social.me;
  return /72 hours/.test(cool) && stillOn && ok === true && relay.forgotten.includes('Wen') && !('Wen' in relay.names)
    && me.relay.on === false && !me.refused && !me.requests && !me.help && !me.nameListSent && me.conduct.v === 1 && me.nameList === true && !!me.card
    && wen.ctx.PantheonContacts.find(wen.ctx.social.contacts, idOf(pal)).state === 'friend' && wen.ctx.localStorage.getItem('pantheon.help.friends') === null
    && vm.runInContext('relay', wen.ctx).session === false && helperCalls.includes('/api/social/relay/address');
});

// ---- (2026-12-20) groups.js: squad plans and group goals (pieces 13 and 14) ----
// Ola makes the group; Ana and Bo are each Ola's friend but not each other's, so their edits reach each other through Ola.
const befriend = async (a, b) => { await a.ctx.socialAddFriend(b.card(), 'file'); await b.ctx.socialAddFriend(a.card(), 'file'); };
const planOf = (p, id) => { const g = p.ctx.groupsFind(id); return g && g.state ? JSON.stringify(p.ctx.PantheonDocs.planView(p.ctx.groupsDoc(g), g.meta)) : null; };
const round = async (...ps) => { for (let i = 0; i < 4; i++) for (const p of ps) { await p.ctx.groupsFlush(); await p.check(); await p.readFriends(); } };
let gOla, gAna, gBo, planId;
T('groups: a squad plan made by one friend reaches the members; edits made offline by members who are not friends meet through the owner', async () => {
  gOla = await makePeer('Ola'); gAna = await makePeer('Ana'); gBo = await makePeer('Bo');
  await befriend(gOla, gAna); await befriend(gOla, gBo);
  const g = await gOla.ctx.groupsCreate('plan', 'Friday Eidolons', [idOf(gAna), idOf(gBo)]);
  planId = g.meta.id;
  await round(gOla, gAna, gBo);
  const got = !!gAna.ctx.groupsFind(planId) && !!gBo.ctx.groupsFind(planId) && planOf(gAna, planId) === planOf(gOla, planId);
  const D = gAna.ctx.PantheonDocs;
  await gAna.ctx.groupsEdit(planId, doc => D.planSet(doc, 'mission', 'Plains of Eidolon'));
  await gAna.ctx.groupsEdit(planId, doc => D.planRsvp(doc, idOf(gAna), 'yes'));
  await gBo.ctx.groupsEdit(planId, doc => D.planRole(doc, 'r1', { role: 'Harrow', who: idOf(gBo), brings: 'Energy build' }));
  await gBo.ctx.groupsEdit(planId, doc => D.planRsvp(doc, idOf(gBo), 'maybe'));
  await gOla.ctx.groupsEdit(planId, doc => D.planSet(doc, 'when', Date.UTC(2030, 0, 4, 20)));
  await round(gOla, gAna, gBo);
  const v = JSON.parse(planOf(gBo, planId));
  return got && planOf(gAna, planId) === planOf(gBo, planId) && planOf(gOla, planId) === planOf(gBo, planId) && v.mission === 'Plains of Eidolon'
    && v.rsvp[idOf(gAna)] === 'yes' && v.rsvp[idOf(gBo)] === 'maybe' && v.roles[0].who === idOf(gBo) && v.when === Date.UTC(2030, 0, 4, 20) && !gAna.friend(gBo);
});
T('groups: only the owner changes who is in it; a removed member is told and gets no more changes; a stranger\'s edit is not taken', async () => {
  const D = gOla.ctx.PantheonDocs, before = gBo.ctx.groupsFind(planId).state;
  const forged = await fails(() => gAna.ctx.groupsSetMembers(planId, [idOf(gAna)]));
  await gOla.ctx.groupsSetMembers(planId, [idOf(gOla), idOf(gAna)]);
  await round(gOla, gAna, gBo);
  const told = gBo.ctx.groupsFind(planId).left === true && gAna.ctx.groupsFind(planId).meta.members.length === 2;
  await gOla.ctx.groupsEdit(planId, doc => D.planSet(doc, 'notes', 'Bring Lures'));
  await gBo.ctx.groupsEdit(planId, doc => D.planSet(doc, 'title', 'Taken over')).catch(() => null);
  await round(gOla, gAna, gBo);
  const anaView = JSON.parse(planOf(gAna, planId));
  return /Only the one who made/.test(forged) && told && anaView.notes === 'Bring Lures' && gBo.ctx.groupsFind(planId).state === before && anaView.title !== 'Taken over'
    && !(idOf(gBo) in anaView.rsvp) && anaView.roles[0].who === '';
});
T('groups: a member who leaves is taken out by the owner\'s Pantheon; a group goal reaches members with its items', async () => {
  await gAna.ctx.groupsLeave(planId);
  await round(gOla, gAna, gBo);
  const gone = !gAna.ctx.groupsFind(planId) && gOla.ctx.groupsFind(planId).meta.members.join() === idOf(gOla);
  const g = await gOla.ctx.groupsCreate('goals', 'Lavos for all', [idOf(gAna), idOf(gBo)]);
  await gOla.ctx.groupsEdit(g.meta.id, doc => gOla.ctx.PantheonDocs.goalTarget(doc, 't1', { item: '/Lotus/MadeUp/Lavos', name: 'Lavos', who: 'all' }));
  await round(gOla, gAna, gBo);
  const bg = gBo.ctx.groupsFind(g.meta.id), view = gBo.ctx.PantheonDocs.goalView(gBo.ctx.groupsDoc(bg));
  return gone && view.targets.length === 1 && view.targets[0].name === 'Lavos' && view.title === 'Lavos for all' && bg.meta.members.length === 3;
});
T('groups: a member who missed edits asks for them and catches up; every 50th edit goes out as a snapshot', async () => {
  const D = gOla.ctx.PantheonDocs, id = gOla.ctx.groupsAll().find(g => g.meta.kind === 'goals').meta.id;
  await gOla.ctx.groupsEdit(id, doc => D.goalSet(doc, 'title', 'One'));

  await gOla.ctx.groupsFlush(); await gOla.check(); gAna.store.length = 0;   // the first edit never reaches Ana
  await gOla.ctx.groupsEdit(id, doc => D.goalSet(doc, 'due', Date.UTC(2030, 1, 1)));
  await round(gOla, gAna, gBo);
  const aview = D.goalView(gAna.ctx.groupsDoc(gAna.ctx.groupsFind(id)));
  const kept = gOla.ctx.groupsFind(id);
  gOla.ctx.social.me = Object.assign({}, gOla.ctx.social.me, { groups: gOla.ctx.social.me.groups.map(g => (g.meta.id === id ? Object.assign({}, g, { sent: 49 }) : g)) });
  gOla.outbox.length = 0;
  await gOla.ctx.groupsEdit(id, doc => D.goalSet(doc, 'title', 'Fifty'));
  await gOla.ctx.groupsFlush();
  const kinds = [];
  for (const e of gOla.outbox) { const to = relay.peers.find(p => p.ctx.social.vault.box.some(b => b.pub === e.to)); const o = await to.ctx.PantheonSocialCrypto.open(e, to.ctx.social.ring, x => to.ctx.PantheonContacts.cardOf(to.ctx.social.contacts, x), Date.now()); kinds.push(o.kind); }
  return aview.title === 'One' && aview.due === Date.UTC(2030, 1, 1) && kept.sent >= 2 && kinds.length === 2 && kinds.every(k => k === 'doc.snapshot');
});

T('groups: in a group of friends who all know each other, one edit costs one envelope per other member (nobody sends it twice)', async () => {
  const ps = [];
  for (const n of ['Mia', 'Ned', 'Oz', 'Pia']) ps.push(await makePeer(n));
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) await befriend(ps[i], ps[j]);
  const g = await ps[0].ctx.groupsCreate('plan', 'All friends', ps.slice(1).map(idOf));
  await round(...ps);
  const before = relay.sent.length;
  await ps[2].ctx.groupsEdit(g.meta.id, d => ps[2].ctx.PantheonDocs.planSet(d, 'notes', 'one edit'));
  await round(...ps);
  return relay.sent.length - before === 3 && ps.every(p => JSON.parse(planOf(p, g.meta.id)).notes === 'one edit');
});

T('groups: an edit made while another group is being sent is kept; one that could not be handed over waits for the next send', async () => {
  const ivy = await makePeer('Ivy'), jon = await makePeer('Jon'), c = ivy.ctx, D = c.PantheonDocs;
  await befriend(ivy, jon);
  const one = (await c.groupsCreate('plan', 'One', [idOf(jon)])).meta.id, two = (await c.groupsCreate('plan', 'Two', [idOf(jon)])).meta.id;
  await round(ivy, jon);
  await c.groupsEdit(one, d => D.planSet(d, 'notes', 'first'));
  await c.groupsEdit(two, d => D.planSet(d, 'notes', 'second'));
  const send = c.groupsSend;
  let during = false;
  c.groupsSend = async (...a) => { if (!during) { during = true; await c.groupsEdit(two, d => D.planSet(d, 'mission', 'Made meanwhile')); } return send(...a); };
  await c.groupsFlush();
  c.groupsSend = send;
  const kept = JSON.parse(planOf(ivy, two)).mission;
  await c.groupsEdit(one, d => D.planSet(d, 'mission', 'Not sent at first'));
  c.groupsSend = async () => { throw new Error('the helper did not answer'); };
  await fails(() => c.groupsFlush());
  c.groupsSend = send;
  const waits = !!c.groupsFind(one).pending;
  await round(ivy, jon);
  return kept === 'Made meanwhile' && waits && JSON.parse(planOf(jon, two)).mission === 'Made meanwhile' && JSON.parse(planOf(jon, one)).mission === 'Not sent at first';
});
T('requests: what the player sends or declines while the mail is being read stands, and what the read found stands too', async () => {
  const pia = await makePeer('Pim'), one = await makePeer('Quin'), two = await makePeer('Rolf'), three = await makePeer('Suri');
  for (const p of [pia, one, two, three]) p.agree();
  await one.ctx.requestsSend(pia.card(), 'one'); await pia.check();
  await two.ctx.requestsSend(pia.card(), 'two');
  const api = pia.ctx.api;
  let once = false;
  pia.ctx.api = async p => {
    if (!once && /envelope/.test(p)) { once = true; await pia.ctx.requestsDecline(idOf(one)); await pia.ctx.requestsSend(three.card(), 'three'); }
    return api(p);
  };
  await pia.check();
  pia.ctx.api = api;
  const l = pia.lists(), names = x => x.map(y => y.name).join();
  await three.check(); await three.ctx.requestsAccept(idOf(pia)); await three.check(); await pia.check();
  return once && names(l.in) === 'Rolf' && names(l.out) === 'Suri' && pia.friend(three);
});
T('groups: a burst of edits goes as one merged update per member after a quiet moment; unsent edits are kept with the group', async () => {
  const D = gOla.ctx.PantheonDocs;
  const ps = [await makePeer('Rio'), await makePeer('Sol')];
  await befriend(ps[0], ps[1]);
  const g = await ps[0].ctx.groupsCreate('plan', 'Burst', [idOf(ps[1])]);
  await round(...ps);
  const before = relay.sent.length;
  for (let i = 0; i < 5; i++) await ps[0].ctx.groupsEdit(g.meta.id, d => D.planSet(d, 'notes', 'edit ' + i));
  const waiting = !!ps[0].ctx.groupsFind(g.meta.id).pending && ps[0].outbox.length === 0;
  await round(...ps);
  return waiting && relay.sent.length - before === 1 && JSON.parse(planOf(ps[1], g.meta.id)).notes === 'edit 4' && !ps[0].ctx.groupsFind(g.meta.id).pending;
});

// ---- (2026-12-27) friends again after a removal or a block ----
// As social.js removes a friend, with what help.js keeps of them.
const unfriend = async (a, b) => { a.ctx.social.contacts = a.ctx.PantheonContacts.remove(a.ctx.social.contacts, idOf(b)); await a.ctx.socialDropFrom(idOf(b)); a.ctx.helpForget(); };
const keysFor = (a, b) => a.ctx.social.me.relay.keys.filter(k => k.startsWith(idOf(b).slice(0, 11) + '|')).length;
T('asked again by someone still on my list: answered at once, friends on both sides, and they get my keys again', async () => {
  const [ada, ben] = [await makePeer('Ada'), await makePeer('Ben')]; ada.agree(); ben.agree();
  await befriend(ada, ben);
  ben.ctx.social.me.sharing = { picks: {}, squads: { to: 'all' } }; await ben.ctx.socialPrepareScopes(); await ben.ctx.relayShare();
  const had = keysFor(ben, ada);
  await unfriend(ada, ben); ben.outbox.length = 0;   // the keys sent before are lost with the removal
  await ada.ctx.requestsSend(ben.card(), '', false, false);
  await ben.check(); const answered = await ben.readFriends(), again = keysFor(ben, ada);
  await ben.check(); const q = await ada.check();
  return (had > 0 && answered === 1 && again === 0 && q.accepted.join() === 'Ben' && ada.friend(ben) && ben.friend(ada) && !ada.lists().out.length && !ben.lists().in.length) || JSON.stringify([had, answered, again, q, ada.friend(ben)]);
});
T('a friend who asks over and over is answered 3 times a day; a request with someone else\'s card is not answered', async () => {
  const [ada, ben, cyd] = [await makePeer('Ada2'), await makePeer('Ben2'), await makePeer('Cyd2')];
  await befriend(ada, ben);
  const ask = async card => { await deliver(ada, [{ env: await ada.ctx.requestsSeal('req', { card }, ben.card(), Date.now() + 1e6), req: true }]); return ben.readFriends(); };
  const wrong = await ask(cyd.card()), got = [];
  for (let i = 0; i < 5; i++) got.push(await ask(ada.card()));
  return (wrong === 0 && got.join() === '1,1,1,0,0' && ben.outbox.filter(e => e.cls === 'seal').length === 3) || JSON.stringify([wrong, got, ben.outbox.length]);
});
T('unblocked and friends again: keys that the block kept away are sent anew', async () => {
  const [ada, ben] = [await makePeer('Ada3'), await makePeer('Ben3')]; ada.agree(); ben.agree();
  await befriend(ada, ben);
  ben.ctx.social.me.relay.keys = [idOf(ada).slice(0, 11) + '|made-up|1', 'someoneelse|made-up|1'];
  await ada.ctx.socialBlock(idOf(ben)); await ada.ctx.socialUnblock(idOf(ben)); await unfriend(ben, ada);
  await ben.ctx.requestsSend(ada.card(), '', false, false); await ada.check();
  await ada.ctx.requestsAccept(idOf(ben)); await ada.check(); await ben.check();
  return (ben.friend(ada) && ada.friend(ben) && ben.ctx.social.me.relay.keys.join() === 'someoneelse|made-up|1') || JSON.stringify(ben.ctx.social.me.relay.keys);
});
T('a removed or blocked friend\'s posts, lists and presence leave this PC; what other friends sent stays', async () => {
  const [ada, ben, cyd, dov] = [await makePeer('Ada4'), await makePeer('Ben4'), await makePeer('Cyd4'), await makePeer('Dov4')];
  for (const p of [ben, cyd, dov]) await befriend(ada, p);
  const help = vm.runInContext('help', ada.ctx), pres = vm.runInContext('presence', ada.ctx);
  help.friends = {}; for (const p of [ben, cyd, dov]) { help.friends[idOf(p)] = { posts: { x: 1 } }; pres.friends[idOf(p)] = { t: 1, data: {} }; }
  ada.ctx.helpKeep();
  await unfriend(ada, ben); await ada.ctx.socialBlock(idOf(cyd));
  const kept = [Object.keys(help.friends), Object.keys(pres.friends), Object.keys(JSON.parse(ada.ctx.localStorage.getItem(ada.ctx.helpStoreName())))];
  return kept.every(k => k.join() === idOf(dov)) || JSON.stringify(kept);
});
T('the clearing at the start takes what a player who is no friend left, but nothing while the friend list is empty (a damaged one is read so)', async () => {
  const [ada, ben] = [await makePeer('Ada9'), await makePeer('Ben9')]; await befriend(ada, ben);
  const help = vm.runInContext('help', ada.ctx), full = ada.ctx.social.contacts;
  const start = async contacts => {
    ada.ctx.social.contacts = contacts; help.swept = false; help.friends = { [idOf(ben)]: { posts: { x: 1 } }, 'made-up': { posts: { y: 1 } } };
    help.busy = true; try { await ada.ctx.helpTick(); } finally { help.busy = false; }   // (busy: the sweep alone, nothing is published)
    return Object.keys(help.friends).length;
  };
  const got = [await start(Object.assign({}, full, { list: [] })), await start(full)];
  return got.join() === '2,1' || got.join();
});

T('a friend list damaged in both copies is said, not taken for an empty one: what friends sent stays on this PC', async () => {
  const [ada, ben] = [await makePeer('Ada8'), await makePeer('Ben8')];
  await befriend(ada, ben);
  const help = vm.runInContext('help', ada.ctx), had = ada.ctx.social, id = idOf(ben);
  // social.js's own loading, over a made-up helper that answers as the real one does for a damaged file.
  const page = vm.createContext({ PantheonSocialCrypto: Object.assign({}, ada.ctx.PantheonSocialCrypto), PantheonContacts: ada.ctx.PantheonContacts, PantheonSocialCodes: ada.ctx.PantheonSocialCodes, TOKEN: 'x', friendView: {}, console, setTimeout() { },
    fetch: async () => ({ status: 200, ok: true, json: async () => ({ vault: had.vault }) }) });
  vm.runInContext(source('app/js/social.js'), page, { filename: 'app/js/social.js' });
  const load = async answers => {
    page.api = async p => (p === '/api/social/state' ? { hasIdentity: true } : answers[p.split('/').pop()]);
    page.socialReadStore = async () => ({}); page.socialReadWords = () => '';
    await page.socialLoad(true);
    ada.ctx.social = vm.runInContext('social', page);
    help.friends = { [id]: { posts: { x: 1 } } }; ada.ctx.helpForget();
    return [ada.ctx.social.state, Object.keys(help.friends).length, /friend list could not be read/.test(page.friendView.message || '')].join();
  };
  const damaged = await load({ me: had.me, contacts: { unreadable: true } }); page.friendView.message = '';
  const none = await load({ me: had.me, contacts: {} });
  return (damaged === 'ready,1,true' && none === 'ready,0,false') || JSON.stringify([damaged, none, ada.ctx.social.message]);
});

// ---- (2026-12-27) after a restore, and at the daily limit: functions of relay.js, run as they are ----
const relayPart = (ctx, name) => vm.runInContext(source('app/js/relay.js').match(new RegExp('(?:const RELAY_CARD_MS[^\\n]*\\r?\\n)?(?:async )?function ' + name + '\\([\\s\\S]*?\\n}\\r?\\n'))[0], ctx, { filename: 'app/js/relay.js (' + name + ')' });   // (its const line too)
T('a friend restored on a new PC: their mail opens after one look at their card on the relay; a card that is not theirs changes nothing', async () => {
  const [ada, ben, cyd] = [await makePeer('Ada5'), await makePeer('Ben5'), await makePeer('Cyd5')], S = ada.ctx.PantheonSocialCrypto, C = ben.ctx.PantheonContacts;
  await befriend(ada, ben); relayPart(ben.ctx, 'relayFreshCard');
  const rec = ada.ctx.social.vault.rec, back = await S.restore({ v: 1, name: 'Ada5', rec: rec.pkcs8 || rec, idPub: idOf(ada), dl: ada.ctx.social.vault.dl }, { now: Date.now(), label: 'New PC' });
  const ring = await S.keyring(back.vault), p = await S.packContent('acct.stats', { stats: {} });
  const mail = await S.seal({ padded: p.padded, z: p.z, from: idOf(ada), myBox: ring.boxes[0], toBox: ben.card().box, t: Date.now() });
  const open = () => S.open(mail, ben.ctx.social.ring, id => C.cardOf(ben.ctx.social.contacts, id), Date.now());
  ben.ctx.social.me.relay.keys = [idOf(ada).slice(0, 11) + '|made-up|1'];
  const real = ben.ctx.relayCall; let asked = 0, answer = { ok: false, status: 0 };
  ben.ctx.relayCall = async (m, path) => { if (path.startsWith('/v1/card/')) { asked++; return answer; } return real(m, path); };
  const before = await open(), later = await ben.ctx.relayFreshCard(idOf(ada));
  answer = { ok: true, status: 200, body: { cards: [{ card: cyd.card() }] } }; const wrong = await ben.ctx.relayFreshCard(idOf(ada));
  const soon = await ben.ctx.relayFreshCard(idOf(ada)), n = asked;
  vm.runInContext('relayCardAsked.clear()', ben.ctx);
  answer = { ok: true, status: 200, body: { cards: [{ card: back.card }] } }; const got = await ben.ctx.relayFreshCard(idOf(ada)), after = await open();
  ben.ctx.relayCall = real;
  return (!before.ok && later === 'later' && wrong === 'same' && soon === 'same' && n === 2 && got === 'updated' && after.ok && ben.contact(ada).note.kind === 'restored' && !ben.ctx.social.me.relay.keys.length) || JSON.stringify([before.error, later, wrong, soon, n, got, after.error]);
});
T('connecting after an older restore: my card is signed again past the relay\'s number, but a second PC with the same mailbox key is left alone', async () => {
  const ada = await makePeer('Ada6'), ctx = ada.ctx, mine = ctx.social.me.card, sent = [];
  relayPart(ctx, 'relayCardAhead');
  let held = Object.assign({}, mine, { seq: 7 });
  const real = [ctx.relayCall, ctx.socialSignCard];
  ctx.relayCall = async (m, path, body) => { if (m === 'GET') return { ok: true, status: 200, body: { cards: [{ card: held }] } }; sent.push(body.card.seq); return { ok: true, status: 200, body: {} }; };
  ctx.socialSignCard = async c => { ctx.social.me.card = Object.assign({}, ctx.social.me.card, c); };
  await ctx.relayCardAhead(); const same = sent.length;
  held = Object.assign({}, held, { box: 'a-newer-box', boxSince: mine.boxSince + 1 }); await ctx.relayCardAhead(); const newer = sent.length;
  held = Object.assign({}, held, { box: 'an-older-box', boxSince: mine.boxSince - 1 }); await ctx.relayCardAhead();
  [ctx.relayCall, ctx.socialSignCard] = real;
  return (same === 0 && newer === 0 && sent.join() === '8') || JSON.stringify([same, newer, sent]);
});
T('the mail checks start with Pantheon: what relay.js looks for is in the page as served; no script looks for its own tag (scripts are served joined)', async () => {
  const looks = (source('app/js/relay.js').match(/document\.querySelector\('([^']+)'\)\) \{\r?\n\s*window\.addEventListener\('load', \(\) => setTimeout\(relayStart/) || [])[1];
  const own = fs.readdirSync(path.join(root, 'app/js')).filter(f => f.endsWith('.js') && /querySelector\('script\[src/.test(source('app/js/' + f)));
  return (looks === 'meta[name="pantheon-token"]' && source('app/index.html').includes('<meta name="pantheon-token"') && !source('tests/js/engine-tests.html').includes('pantheon-token') && !own.length) || JSON.stringify([looks, own]);
});

T('my other PC\'s changes to the friend list: made here and not sent back; an older one, one from an unknown PC and a card that is not theirs are left out', async () => {
  const [ada, ben, cyd, dov] = [await makePeer('Ada7'), await makePeer('Ben7'), await makePeer('Cyd7'), await makePeer('Dov7')], ctx = ada.ctx, S = ctx.PantheonSocialCrypto, now = Date.now();
  await befriend(ada, ben); await befriend(ada, cyd);
  ctx.socialRemoveFriend = async id => { ctx.social.contacts = ctx.PantheonContacts.remove(ctx.social.contacts, id); };   // as social.js
  ctx.socialReadStore = async () => null;
  vm.runInContext(source('app/js/linked-pcs.js'), ctx, { filename: 'app/js/linked-pcs.js' });
  const alone = await ctx.linkedTell(idOf(ben), 'gone');   // one PC: nothing to tell
  const other = ctx.PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(32))), stranger = ctx.PantheonSocialCodes.b64u(crypto.getRandomValues(new Uint8Array(32)));
  ctx.social.vault.dl = Object.assign({}, ctx.social.vault.dl, { devs: ctx.social.vault.dl.devs.concat([{ k: other, label: 'Other', since: now }]) });
  ada.outbox.length = 0;
  const said = (id, state, at, more) => Object.assign({ dev: other, id, state, at }, more);
  const done = await ctx.linkedApply([said(idOf(ben), 'gone', now), said(idOf(dov), 'friend', now, { card: dov.card() }), said(idOf(cyd), 'blocked', now)]);
  const quiet = !ada.outbox.some(e => e.to === ada.card().box);
  const none = await ctx.linkedApply([said(idOf(ben), 'friend', now - 5, { card: ben.card() }), said(idOf(dov), 'gone', now + 5, { dev: stranger }), said(idOf(ben), 'friend', now + 5, { card: dov.card() }), said(idOf(dov), 'gone', now + 3600000)]);
  const states = () => [ada.contact(ben), ada.contact(cyd), ada.contact(dov)].map(c => (c ? c.state : '-')).join();
  const after = states();
  await ctx.socialRemoveFriend(idOf(dov));   // here: told to the other PC, sealed to my own mailbox key
  const mail = ada.outbox.filter(e => e.to === ada.card().box), o = mail.length ? await S.open(mail[0], ctx.social.ring, () => ada.card(), Date.now()) : {};
  const reads = [null, { contacts: true, me: false }, { contacts: false, me: true }, { contacts: false, me: false }].map(u => { ctx.social.unreadable = u; return vm.runInContext('linkedReads()', ctx); }).join();   // a damaged list: they wait
  return (reads === 'true,false,false,true' && alone === false && done === 3 && quiet && none === 0 && after === '-,blocked,friend' && mail.length === 1 && o.ok && o.kind === 'pc.contact' && o.known && o.data.state === 'gone' && o.data.id === idOf(dov)) || JSON.stringify([reads, alone, done, quiet, none, after, mail.length, o]);
});
// ---- (2026-12-27) one message that can't be read, and a document that grew too large ----
T('a message of a kind no Pantheon has, from a stranger or a friend, does not keep the requests after it from being read', async () => {
  const eva = await makePeer('Eva'), odd = await makePeer('Odd'), fay = await makePeer('Fay');
  fay.agree();
  const S = odd.ctx.PantheonSocialCrypto;
  for (const kind of ['constructor', 'made.up']) {
    const p = await S.packContent(kind, {});
    await deliver(odd, [{ req: true, env: await S.seal({ padded: p.padded, z: p.z, from: idOf(odd), myBox: odd.ctx.social.ring.boxes[0], toBox: eva.card().box, t: Date.now() - 60000 }) }]);
  }
  await fay.ctx.requestsSend(eva.card(), 'Hello');
  const said = await fails(() => eva.check()), got = eva.lists().in.map(x => x.name).join();
  // From a friend: handed on to the pages that take friends' mail, where nothing happens.
  const none = await eva.ctx.requestsOnFriendContent({ kind: 'constructor', known: false, data: null, from: idOf(eva) });
  const handed = await eva.ctx.helpOnFriendContent({ kind: 'constructor', known: false, data: null, from: idOf(odd) });
  return (said === '' && got === 'Fay' && !none && handed === undefined) || JSON.stringify([said, got, none, handed]);
});
T('groups: a change that makes the document too large to keep is left out, and my own edits still work after it', async () => {
  const [ida, max] = [await makePeer('Ida'), await makePeer('Max')];
  await befriend(ida, max);
  const D = ida.ctx.PantheonDocs, g = await ida.ctx.groupsCreate('plan', 'Friday', [idOf(max)]), id = g.meta.id;
  await round(ida, max);
  const before = ida.ctx.groupsFind(id).state;
  const doc = max.ctx.PantheonDocs.open(before);
  for (const k of ['x', 'y']) {
    const u = max.ctx.PantheonDocs.edit(doc, d => d.getMap('other').set(k, k.repeat(60 * 1024)));
    await max.ctx.groupsSend(max.ctx.groupsFind(id), 'doc.update', { group: id, u: max.ctx.PantheonDocs.toB64u(u) }, null, null, []);
  }
  await max.check(); await ida.readFriends().catch(() => null); await ida.readFriends().catch(() => null);
  const said = await fails(() => ida.ctx.groupsEdit(id, d => D.planSet(d, 'mission', 'Plains')));
  return (said === '' && JSON.parse(planOf(ida, id)).mission === 'Plains' && ida.ctx.groupsFind(id).state.length < 96 * 1024 * 4 / 3) || said;
});

// (2026-12-20, soak) The made-up players and relay are used by tests/soak/make-social-fixture.node.js too: the tests
// run only when this file is run itself.
module.exports = { makePeer, relay, befriend, round, deliver, publish, idOf };
if (require.main === module) (async () => {
  let ok = 0;
  for (const t of tests) {
    let r;
    try { r = await t.fn(); } catch (e) { r = 'threw ' + (e && e.stack || e); }
    if (r === true) ok++; else console.log('FAIL ' + t.name + ' -> ' + r);
  }
  console.log(ok + '/' + tests.length);
  process.exit(ok === tests.length ? 0 : 1);
})();
