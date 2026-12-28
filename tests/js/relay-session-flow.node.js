// Pantheon: the relay session open is safe to try again (2026-12-23, admin-nonce branch of the relay). The relay may
// take each device-signed request once, so when a player's app never got the reply to POST /v1/session, its next try
// must sign afresh with a new nonce. This runs app/js/relay.js's own relayOpenSession against a stand-in helper and
// relay that refuse a nonce they have seen. Made-up keys only. Run by hand: node tests/js/relay-session-flow.node.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), nodeCrypto = require('crypto');

const root = path.join(__dirname, '..', '..');
const source = f => fs.readFileSync(path.join(root, f), 'utf8');
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || detail === undefined ? '' : ' :: ' + detail)); }

const HOST = 'relay.example.test';
const lp = b => { const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };

// The stand-in relay: checks the device signature as the relay does (PNAUTH1) and takes each nonce once.
const relayCalls = [], seen = new Set();
let loseNext = 0; let meBody = { standing: 'good' };
function relayAnswer(call) {
  // GET /v1/me goes with the session (no device signature): what the relay says of the standing (meBody).
  if (call.path === '/v1/me') return { ok: true, status: 200, body: meBody };
  const [v, fp, dev, ms, nonce, sig] = String(call.auth || '').split('.');
  const bytes = Buffer.concat([Buffer.from('PNAUTH1'), lp(Buffer.from(call.method)), lp(Buffer.from(call.path)), lp(Buffer.from(ms)), lp(Buffer.from(nonce, 'base64url')),
    lp(nodeCrypto.createHash('sha256').update(call.body).digest()), lp(Buffer.from(HOST)), lp(Buffer.from(fp, 'base64url')), lp(Buffer.from(dev, 'base64url'))]);
  const key = nodeCrypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: dev }, format: 'jwk' });
  const good = v === '1' && Math.abs(Date.now() - Number(ms)) < 300000 && nodeCrypto.verify(null, bytes, key, Buffer.from(sig, 'base64url'));
  const replay = good && seen.has(nonce);
  relayCalls.push({ path: call.path, nonce, good, replay });
  if (!good) return { ok: false, status: 401, body: { error: 'auth_sig', message: 'The device signature does not check.' } };
  if (replay) return { ok: false, status: 401, body: { error: 'auth_replay', message: 'This request was already used. Sign it again.' } };
  seen.add(nonce);
  // A reply lost on the way: the relay took the request, the app never heard.
  if (loseNext > 0) { loseNext--; return { ok: false, status: 0, problem: 'the relay did not answer in time' }; }
  if (call.path === '/v1/session') return { ok: true, status: 200, body: { token: 'made-up', exp: Date.now() + 86400000 } };
  return { ok: false, status: 404, body: { error: 'not_found', message: 'not made up here' } };
}

(async () => {
  const ctx = vm.createContext({ console, crypto: globalThis.crypto, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() { }, btoa, atob, Date, JSON, Math, Uint8Array, URL });
  ctx.window = ctx;
  for (const f of ['format.js', 'social-codes.js', 'social-envelope.js', 'social-crypto.js', 'social-relay.js']) vm.runInContext(source('app/js/engine/' + f), ctx, { filename: f });
  Object.assign(ctx, {
    TOKEN: 'made-up', relayRedraw() { },
    fetch: async (p, o) => {
      if (p !== '/api/social/relay') throw new Error('not made up here: ' + p);
      return { ok: true, status: 200, json: async () => relayAnswer(JSON.parse(o.body)) };
    }
  });
  vm.runInContext(source('app/js/relay.js'), ctx, { filename: 'relay.js' });

  // A made-up identity: a device key pair (WebCrypto) and a recovery public key.
  const dev = await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const devPub = Buffer.from(await globalThis.crypto.subtle.exportKey('raw', dev.publicKey)).toString('base64url');
  const devPkcs8 = Buffer.from(await globalThis.crypto.subtle.exportKey('pkcs8', dev.privateKey)).toString('base64url');   // as text: a CryptoKey made outside the vm is not one inside it
  const recPub = Buffer.from(nodeCrypto.randomBytes(32)).toString('base64url');
  ctx.socialTicked18 = () => !!(ctx.social.me && ctx.social.me.age18);
  ctx.social = { me: { relay: { on: true }, age18: { at: 1 } }, vault: { dl: { id: recPub }, dev: { pub: devPub } }, ring: { dev: { priv: devPkcs8 } } };
  vm.runInContext('relay.url = "https://' + HOST + '"', ctx);

  // First try: the relay takes it, the reply is lost.
  loseNext = 1;
  let first = '';
  try { await vm.runInContext('relayOpenSession()', ctx); } catch (e) { first = String(e && e.message || e); }
  check('a lost reply is an error the player sees, not a session', /did not answer/i.test(first) && relayCalls.filter(c => c.path === '/v1/session').length === 1 && vm.runInContext('relay.session', ctx) === false, first);
  // Next try: a new signature with a new nonce, which the relay takes.
  let second = '';
  try { await vm.runInContext('relayOpenSession()', ctx); } catch (e) { second = String(e && e.message || e); }
  const opens = relayCalls.filter(c => c.path === '/v1/session');
  check('the next try opens the session', second === '' && vm.runInContext('relay.session', ctx) === true, second);
  check('both tries were signed and each with a nonce of its own', opens.length === 2 && opens.every(c => c.good) && opens[0].nonce !== opens[1].nonce, JSON.stringify(opens));
  check('the relay refused nothing as a replay', relayCalls.every(c => !c.replay));
  // And the other way round: the same header sent twice is refused by the stand-in, as the relay would.
  const again = relayAnswer({ method: 'POST', path: '/v1/session', body: '{}', auth: (await vm.runInContext('PantheonRelay.deviceHeader({ method: "POST", path: "/v1/session", body: "{}", url: relay.url, recPub: social.vault.dl.id, devPub: social.vault.dev.pub, devPriv: social.ring.dev.priv, now: Date.now(), nonce: new Uint8Array(16).fill(9) })', ctx)) });
  const twice = relayAnswer({ method: 'POST', path: '/v1/session', body: '{}', auth: (await vm.runInContext('PantheonRelay.deviceHeader({ method: "POST", path: "/v1/session", body: "{}", url: relay.url, recPub: social.vault.dl.id, devPub: social.vault.dev.pub, devPriv: social.ring.dev.priv, now: Date.now(), nonce: new Uint8Array(16).fill(9) })', ctx)) });
  check('(the stand-in) a header with a used nonce is refused as a replay', again.ok === true && twice.status === 401 && twice.body.error === 'auth_replay');

  // (Review 0.1.92, #11) The standing is the relay's in use: an answer without one (a relay that does not report it)
  // clears a "warned" kept from before, and so does disconnecting. The old code kept the earlier relay's.
  vm.runInContext('relay.standing = { standing: "warned", standingUntil: null }', ctx);
  meBody = {};
  await ctx.relayReadStanding();
  check('a relay that reports no standing clears the one kept from before', vm.runInContext('relay.standing', ctx) === null, JSON.stringify(vm.runInContext('relay.standing', ctx)));
  meBody = { standing: 'limited', standingUntil: 7 };
  await ctx.relayReadStanding();
  const limited = JSON.stringify(vm.runInContext('relay.standing', ctx));
  ctx.socialSaveMe = async () => { };
  await ctx.relayDisconnect();
  check('a standing the relay reports is kept, and disconnecting clears it', limited === '{"standing":"limited","standingUntil":7}' && vm.runInContext('relay.standing', ctx) === null, limited);

  // (Review, 2026-12-25) Linking a PC: a device list whose signature does not check is refused, and nothing is kept.
  const refused = await vm.runInContext(`(async () => {
    const X = PantheonSocialCrypto, now = Date.now(), old = await X.makeIdentity({ name: 'Old', now }), dev = await X.newKeyPair('Ed25519'), b64 = PantheonSocialCodes.b64u;
    const mine = { pkcs8: b64(dev.pkcs8), pub: b64(dev.pub) }, was = old.vault.dl.devs[0];
    const dl = await X.signDeviceList({ id: old.vault.dl.id, seq: 2, made: now, devs: [was, { k: mine.pub, label: 'New', since: now }] }, old.vault.rec.pkcs8);
    const pair = { offer: { dev: mine }, hello: { dev: was.k }, url: '' }, said = [];
    social.vault = null; let saves = 0; globalThis.socialSaveVault = async () => { saves++; throw new Error('kept'); };
    for (const list of [Object.assign({}, dl, { sig: old.vault.dl.sig }), dl]) { try { await relayPairNewKeep(pair, { dl: list, box: old.vault.box }); } catch (e) { said.push(e.message); } }
    return JSON.stringify({ said, saves });
  })()`, ctx);
  check('linking a PC refuses a device list with a bad signature, and takes a good one', refused === '{"said":["The other PC\'s device list does not check.","kept"],"saves":1}', refused);

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
