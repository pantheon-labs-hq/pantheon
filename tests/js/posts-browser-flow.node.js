// "Posts in your browser" (app/js/posts-browser.js) over a made-up relay: what a browser's sealed box holds and what it must
// not, that neither the link's code nor the box's key reaches the relay, when a newer box goes, and what signs a browser
// out. The box is opened here as the page opens it (pantheon-relay, web/posts/posts.js). Made-up keys, made here each run.
// Run: node tests/js/posts-browser-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), nodeCrypto = require('crypto');
const root = path.resolve(__dirname, '..', '..');
const ctx = vm.createContext({ console, crypto: globalThis.crypto, TextEncoder, TextDecoder, setTimeout, clearTimeout, Date, JSON, Math, CompressionStream, DecompressionStream, Blob, Response, CryptoKey, URL });
ctx.window = ctx;
for (const f of ['engine/social-codes', 'engine/social-envelope', 'engine/social-crypto', 'engine/social-browser', 'posts-browser']) vm.runInContext(fs.readFileSync(path.join(root, 'app/js', f + '.js'), 'utf8'), ctx, { filename: f });
const S = ctx.PantheonSocialCrypto, results = [];
const check = (name, ok, detail) => { results.push(!!ok); if (!ok) console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + JSON.stringify(detail).slice(0, 400))); };
const B = name => vm.runInContext(name, ctx);

// The made-up relay: browsers by id, as pantheon-relay's src/posts/browsers.ts keeps them.
const relay = { rows: new Map(), calls: [], refuse: null };
async function relayCall(method, p, body) {
  relay.calls.push(JSON.stringify([method, p, body]));
  if (p !== '/v1/browsers') throw new Error('unexpected call ' + p);
  if (relay.refuse) return relay.refuse;
  if (method === 'GET') return { ok: true, status: 200, body: { browsers: [...relay.rows].filter(([, r]) => r.pub).map(([id, r]) => ({ id, about: 'Chrome on Android', made: r.made, seen: r.made, used: !!r.box, exp: 0, ...(r.box ? {} : { pub: r.pub, mac: r.mac }) })) } };
  if (body.end) { for (const id of body.end === 'all' ? [...relay.rows.keys()] : body.end) relay.rows.delete(id); return { ok: true, status: 200, body: { ended: 1 } }; }
  if (body.code) { relay.rows.set(body.id, { code: body.code, box: null, made: Date.now(), extra: Object.keys(body).filter(k => k !== 'id' && k !== 'code') }); return { ok: true, status: 200, body: { url: 'https://posts.test/', exp: 0 } }; }
  if (!relay.rows.has(body.id)) return { ok: false, status: 404, body: { error: 'not_found' } };
  if (!relay.rows.get(body.id).pub) return { ok: false, status: 404, body: { error: 'not_found' } };
  Object.assign(relay.rows.get(body.id), { box: body.box, parts: body.parts });
  return { ok: true, status: 200, body: { ok: true } };
}
const keysOf = new Map();   // the browser's side: id -> { priv, pub, link }
async function openLink(l) {
  const K = ctx.PantheonBrowserKeys, k = await K.newKeys(), [, , link] = /#([\w-]{43})\.([\w-]{43})$/.exec(l.url);
  Object.assign(relay.rows.get(l.id), { pub: k.pub, mac: await K.mark(link, k.pub) });
  keysOf.set(l.id, { ...k, link });
  return k.pub;
}
const openBox = (id, o) => ctx.PantheonBrowserKeys.open({ text: relay.rows.get(id).box, id, ...keysOf.get(id), ...o });

(async () => {
  const rnd = n => nodeCrypto.randomBytes(n).toString('base64url'), id = {}, held = {}, now = Date.now();
  for (const n of ['me', 'ana', 'bo', 'mute', 'block', 'gone']) id[n] = rnd(32);
  const key = label => ({ epoch: 1, key: rnd(32), skPub: rnd(32), label });
  for (const n of ['ana', 'mute', 'block', 'gone']) held[id[n]] = { [rnd(16)]: [key('posts')], [rnd(16)]: [key('arsenal')] };
  held[id.bo] = { [rnd(16)]: [key('arsenal')] };   // shares, but no posts
  const own = label => Object.assign({ label, made: now }, { epoch: 1, key: rnd(32), sk: { pkcs8: 'PRIVATE-' + label, pub: rnd(32) } });
  const postsId = rnd(16);
  Object.assign(ctx, {
    relay: { session: true, info: { ok: true, posts: 'https://posts.test/' } }, relayOn: () => true, relayCall, relayError: r => 'refused ' + r.status,
    relayFp: async k => S.hex(await S.fingerprint(k)), socialSaveVault: async () => { ctx.saves = (ctx.saves || 0) + 1; },
    social: { me: { card: { name: 'ExampleRook' } }, vault: { dl: { id: id.me }, dev: { pkcs8: 'PRIVATE-dev' }, box: [{ pkcs8: 'PRIVATE-box' }], held, scopes: { [postsId]: [own('posts')], [rnd(16)]: [own('arsenal')] } },
      contacts: { list: [{ id: id.ana, name: 'ExampleAna', state: 'friend' }, { id: id.bo, name: 'ExampleBo', state: 'friend' }, { id: id.mute, name: 'ExampleMute', state: 'friend', muted: true }, { id: id.block, name: 'ExampleBlock', state: 'blocked' }] } }
  });

  const first = await B('postsBrowserLink')(), url = first.url;
  check('a link alone gives nothing and keeps nothing', relay.rows.get(first.id).box === null && !relay.rows.get(first.id).extra.length && !ctx.social.vault.web);
  check('nobody has opened it yet', await B('postsBrowserOpened')(first) === null && (await B('postsBrowserLetIn')(first, rnd(32)).catch(e => e.message)) === 'refused 404' && !ctx.social.vault.web.length);
  const pub = await openLink(first), seen = await B('postsBrowserOpened')(first), K = ctx.PantheonBrowserKeys;
  check('who opened it, with the number both sides work out', seen.pub === pub && /^\d{6}$/.test(seen.number) && seen.number === await K.number(/#([\w-]{43})/.exec(url)[1], pub) && seen.about === 'Chrome on Android', seen);
  const own2 = await K.newKeys(), row = relay.rows.get(first.id); row.pub = own2.pub;
  check('a key the relay puts in its place is refused', /doesn't belong/.test(await B('postsBrowserOpened')(first).catch(e => e.message)));
  row.pub = pub;
  await B('postsBrowserLetIn')(first, pub);
  const m = /^https:\/\/posts\.test\/#([\w-]{43})\.([\w-]{43})$/.exec(url), web = ctx.social.vault.web;
  check('the link has the code and the key after the #', !!m, url);
  check('the relay gets the code\'s SHA-256, never the code or the key', relay.rows.get(web[0].id).code === nodeCrypto.createHash('sha256').update(m[1]).digest('hex') && !relay.calls.join().includes(m[1]) && !relay.calls.join().includes(m[2]));
  const box = await openBox(web[0].id), text = JSON.stringify(box);
  check('the box names me and the one friend with posts', box.v === 1 && box.me.id === id.me && box.me.name === 'ExampleRook' && box.friends.map(f => f.name).join() === 'ExampleAna', box);
  check('a friend without posts is named, without a key to anything', JSON.stringify(box.others) === JSON.stringify([{ id: id.bo, name: 'ExampleBo' }]), box.others);
  check('the friend\'s fingerprint is the relay\'s', box.friends[0].fp === nodeCrypto.createHash('sha256').update(Buffer.from(id.ana, 'base64url')).digest('hex'));
  check('only keys of posts, theirs and mine', Object.keys(box.friends[0].scopes).length === 1 && Object.values(held[id.ana]).filter(e => e[0].label === 'arsenal').every(e => !text.includes(e[0].key)) && Object.keys(box.mine).join() === postsId);
  const other = await K.newKeys(), fails = o => openBox(web[0].id, o).then(() => false, () => true);
  check('only that browser opens it: not with the link alone, nor as another browser\'s', await fails({ priv: other.priv }) && await fails({ link: rnd(32) }) && await fails({ id: rnd(16) }) && await fails({ pub: other.pub }));
  check('the browser\'s private key can\'t be taken out', keysOf.get(first.id).priv.extractable === false);
  check('the relay is told only which parts are posts', JSON.stringify(relay.rows.get(first.id).parts) === JSON.stringify({ [box.friends[0].fp]: Object.keys(box.friends[0].scopes), [await S.hex(await S.fingerprint(id.me))]: [postsId] }), relay.rows.get(first.id).parts);
  check('no private key of mine', !text.includes('PRIVATE'));
  check('muted and blocked players are named to hide, without a name or a key', box.hide.length === 2 && box.hide.includes(id.mute) && box.hide.includes(id.block) && !text.includes('ExampleMute') && !text.includes('ExampleBlock'));

  let n = relay.calls.length;
  check('nothing goes while nothing changed', (await B('postsBrowserSync')()) === 0 && relay.calls.length === n);
  ctx.social.contacts.list[0].muted = true;
  check('a muted friend goes with the next check', (await B('postsBrowserSync')()) === 1 && (await openBox(web[0].id)).friends.length === 0);
  ctx.social.contacts.list[0].muted = false;
  const sid = Object.keys(box.friends[0].scopes)[0];
  held[id.ana][sid].push(Object.assign(key('posts'), { epoch: 2 }));
  await Promise.all([B('postsBrowserSync')(), B('postsBrowserSync')()]);
  check('a friend\'s new key goes once', (await openBox(web[0].id)).friends[0].scopes[sid].map(e => e.epoch).join() === '2,1' && relay.calls.length === n + 2, relay.calls.length - n);
  held[id.ana][sid].push(Object.assign(key('posts'), { epoch: 3 })); await B('postsBrowserSync')();
  check('no older keys than the last two', (await openBox(web[0].id)).friends[0].scopes[sid].map(e => e.epoch).join() === '3,2');
  ctx.social.contacts.list[0].name = 'ExampleAna2'; relay.refuse = { ok: false, status: 429, body: { error: 'limit' } };
  await B('postsBrowserSync')(); relay.refuse = null;
  check('a refused one is tried again', ctx.social.vault.web.length === 1 && (await B('postsBrowserSync')()) === 1 && (await openBox(web[0].id)).friends[0].name === 'ExampleAna2');

  // Profile pictures: which glyph each player wears, by its id.
  const worn = { [id.me]: 'G/me', [id.ana]: 'G/ana', [id.bo]: 'G/bo', [id.mute]: 'G/mute', [id.block]: 'G/block' };
  Object.assign(ctx, { faceOf: k => worn[k] || '', account: {} });
  const sync = B('postsBrowserSync'), facesIn = async () => (await openBox(web[0].id)).faces;
  ctx.relay.info.termsVersion = 20;   // (map tiles' tags; glyphs are in 21)
  check('no glyph goes before the privacy notice says so', (await sync()) === 0 && Object.keys(await facesIn()).length === 0);
  ctx.relay.info.termsVersion = 21;
  check('then mine and my friends\' go, once, and no muted or blocked player\'s', (await sync()) === 1 && (await sync()) === 0 && JSON.stringify(await facesIn()) === JSON.stringify({ [id.me]: 'G/me', [id.ana]: 'G/ana', [id.bo]: 'G/bo' }), await facesIn());
  check('the relay sees no glyph', !relay.calls.join().includes('G/ana'));
  worn[id.me] = ''; ctx.account = null;
  check('my account not read yet, as after a start, changes nothing', (await sync()) === 0);
  worn[id.ana] = 'G/ana2';
  check('a changed one goes, and mine stays meanwhile', (await sync()) === 1 && (await facesIn())[id.ana] === 'G/ana2' && (await facesIn())[id.me] === 'G/me');
  worn[id.me] = 'G/me'; ctx.account = {};
  const many = { me: box.me, friends: [], others: Array.from({ length: 90 }, (_, i) => ({ id: 'p' + i, name: 'x'.repeat(3000) })) };
  for (const o of many.others) worn[o.id] = 'G/' + 'g'.repeat(200) + o.id;
  const full = B('postsBrowserFaces')(many), sizeOf = JSON.stringify(Object.assign({}, many, { faces: full })).length;
  check('very many friends: some without a glyph, never a box too large for the relay', Object.keys(full).length > 5 && Object.keys(full).length < 60 && sizeOf < 281000, [Object.keys(full).length, sizeOf]);
  worn[id.ana] = '';
  check('one taken back goes from the box', (await sync()) === 1 && !(id.ana in await facesIn()));

  relay.rows.clear(); ctx.social.contacts.list[0].name = 'ExampleAna'; await B('postsBrowserSync')();
  check('one signed out there is forgotten here', ctx.social.vault.web.length === 0);
  relay.refuse = { ok: false, status: 409, body: { error: 'full' } };
  const err = await B('postsBrowserLink')().catch(e => e.message); await B('postsBrowserLetIn')(first, pub).catch(() => null); relay.refuse = null;
  check('a refused link or yes leaves nothing', err === 'refused 409' && ctx.social.vault.web.length === 0, err);
  const letIn = async () => { const l = await B('postsBrowserLink')(); await B('postsBrowserLetIn')(l, await openLink(l)); };
  for (let i = 0; i < 2; i++) await letIn();
  relay.rows.set('other-pc', { made: now, pub: rnd(32), box: 'x' });
  await B('postsBrowserEnd')([ctx.social.vault.web[0].id]);
  check('signing one out', ctx.social.vault.web.length === 1 && relay.rows.size === 2);
  await B('postsBrowserLeave')();
  check('disconnecting signs out what this PC let in, not another PC\'s', ctx.social.vault.web.length === 0 && [...relay.rows.keys()].join() === 'other-pc');
  await letIn(); relay.refuse = { ok: false, status: 0, body: {} };
  const told = await B('postsBrowserLeave')(); relay.refuse = null;
  check('disconnecting without a connection: said, and the relay is told later', told === false && ctx.social.vault.web.length === 0 && ctx.social.vault.webEnd.length === 1 && relay.rows.size === 2);
  await B('postsBrowserSync')();
  check('told at the next check', relay.rows.size === 1 && !ctx.social.vault.webEnd);
  ctx.relay.info.posts = null;
  check('a relay without the page: no link', /no page/.test(await B('postsBrowserLink')().catch(e => e.message)) && B('postsBrowserSection')() === null);

  const good = results.filter(Boolean).length;
  console.log(good + '/' + results.length);
  process.exit(good === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
