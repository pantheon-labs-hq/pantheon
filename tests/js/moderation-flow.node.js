// What the relay's owner has in the app (app/js/moderation.js), over a made-up relay and a made-up helper: the key file
// chosen, the count of waiting reports on Mitra, the link that lets a browser into the moderation page, and the tilesets
// the relay takes. The made-up relay checks each signature with Node's own Ed25519 (the bytes of the relay's src/auth.ts,
// PNADM1). Also: the key in no call, body or page state, and a changed relay address. Made-up keys, made here each run.
// Run: node tests/js/moderation-flow.node.js   (prints "n/n" and exits 1 on a failure)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), nodeCrypto = require('crypto');
const root = path.resolve(__dirname, '..', '..');
const source = f => fs.readFileSync(path.join(root, f), 'utf8');

// A made-up moderator key, as the relay's make-key.mjs writes one (PKCS#8, base64url).
const { privateKey, publicKey } = nodeCrypto.generateKeyPairSync('ed25519');
const KEY = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
const PUB = publicKey.export({ format: 'jwk' }).x;
let HOST = 'relay.test';

// The made-up relay: checks X-Pnth-Admin as src/auth.ts does, keeps what each action was sent.
const lp = b => Buffer.concat([Buffer.from([(b.length >>> 24) & 255, (b.length >>> 16) & 255, (b.length >>> 8) & 255, b.length & 255]), b]);
const relay = { sets: {}, notAdmin: false, noPage: false, calls: [], seen: new Set(), waiting: 2, url: 'https://mod.test/#made-up-code' };
function relayAnswer(call) {
  const [v, pub, ms, nonce, sig] = String(call.admin || '').split('.');
  const bytes = Buffer.concat([Buffer.from('PNADM1'), lp(Buffer.from('POST')), lp(Buffer.from(call.path)), lp(Buffer.from(ms)), lp(Buffer.from(nonce, 'base64url')),
    lp(nodeCrypto.createHash('sha256').update(call.body).digest()), lp(Buffer.from(HOST)), lp(Buffer.from(pub, 'base64url'))]);
  const key = nodeCrypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub }, format: 'jwk' });
  const good = v === '1' && pub === PUB && Math.abs(Date.now() - Number(ms)) < 300000 && nodeCrypto.verify(null, bytes, key, Buffer.from(sig, 'base64url'));
  relay.calls.push({ path: call.path, body: JSON.parse(call.body), good, session: call.session, admin: call.admin });
  if (!good) return { ok: false, status: 401, body: { error: 'auth_sig', message: 'The admin signature does not check.' } };
  if (relay.seen.has(nonce)) return { ok: false, status: 401, body: { error: 'auth_replay', message: 'This admin request was already used. Sign it again.' } };
  relay.seen.add(nonce);
  const action = call.path.split('/').pop(), b = JSON.parse(call.body);
  if (action === 'reports') return { ok: true, status: 200, body: { reports: [{ id: 1, note: 'made-up words' }], total: relay.waiting } };
  if (action === 'door') return relay.noPage ? { ok: false, status: 404, body: { error: 'not_found', message: 'No such admin action.' } } : { ok: true, status: 200, body: { url: relay.url, exp: Date.now() + 600000 } };
  if (action === 'tilesets') {
    if (relay.notAdmin) return { ok: false, status: 403, body: { error: 'not_admin', message: 'Only an admin can do that.' } };
    for (const n of b.open || []) relay.sets[n] = 1;
    for (const n of b.close || []) relay.sets[n] = 0;
    return { ok: true, status: 200, body: { sets: Object.entries(relay.sets).map(([name, open]) => ({ name, open, pcs: 0, bytes: 0 })) } };
  }
  return { ok: false, status: 404, body: { error: 'not_found' } };
}

// A small stand-in for the page's DOM: enough for el() and the buttons' handlers.
function node(tag, attrs, kids) {
  const n = { tag, attrs: attrs || {}, kids: [], handlers: {}, value: '', checked: false, disabled: false, textContent: '' };
  n.append = (...k) => { for (const c of k) if (c != null && c !== false) n.kids.push(c); };
  n.addEventListener = (ev, f) => { (n.handlers[ev] = n.handlers[ev] || []).push(f); };
  n.fire = async ev => { for (const f of n.handlers[ev] || []) await f({ target: n }); };
  for (const [k, v] of Object.entries(n.attrs)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'checked' && v != null) n.checked = true; else if (k === 'disabled' && v != null) n.disabled = true; }
  n.append(...(kids || []));
  return n;
}
const text = n => (n == null ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : (n.kids || []).map(text).join('') + (n.textContent || ''));
const all = (n, pick, out = []) => { if (n && typeof n === 'object') { if (pick(n)) out.push(n); for (const k of n.kids || []) all(k, pick, out); } return out; };

const helperCalls = [];
const ctx = vm.createContext({ console, crypto: globalThis.crypto, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() { }, btoa, atob, Date, JSON, Math });
ctx.window = ctx;
vm.runInContext(source('app/js/engine/format.js'), ctx, { filename: 'format.js' });
vm.runInContext(source('app/js/engine/labels.js'), ctx, { filename: 'labels.js' });
vm.runInContext(source('app/js/engine/social-moderation.js'), ctx, { filename: 'social-moderation.js' });
Object.assign(ctx, {
  TOKEN: 'made-up', current: 'friends', document: { visibilityState: 'visible' },
  el: (tag, attrs, ...kids) => node(tag, attrs, kids),
  plainStatus: m => (m ? node('p', {}, [typeof m === 'string' ? m : m.text]) : null),
  api: async p => { if (p !== '/api/tiles') throw new Error('not made up here: ' + p); return { tiles: [{ ref: 'a', tileset: 'Earth_CorpusShip' }, { ref: 'b', tileset: 'Earth_CorpusShip' }, { ref: 'c', tileset: 'Mars_GrineerGalleon' }] }; },
  relayError: r => (r && r.body && r.body.message) || 'The relay answered ' + (r && r.status) + '.',
  show() { },
  fetch: async p => {
    helperCalls.push(p);
    const body = p === '/api/social/moderator' ? { chosen: true, ok: true, name: 'made-up.key', problem: '', picking: false } : p === '/api/social/moderator/key' ? { ok: true, key: KEY } : {};
    return { ok: true, status: 200, json: async () => body };
  },
  relayHelper: async (p, v) => {
    if (p === '/api/social/relay/info') return { ok: true, info: { api: 1, host: HOST, reportKey: null, contact: 'contact@example.test' } };
    if (p === '/api/social/relay') { return relayAnswer(v); }
    throw new Error('not made up here: ' + p);
  }
});
vm.runInContext(source('app/js/moderation.js'), ctx, { filename: 'moderation.js' });

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !detail ? '' : ' (' + detail + ')')); };
// A turn of the event loop, and a queue read still under way (its signature is made on another thread) let finish: with
// setImmediate alone, 20 turns could pass before the signature was ready, and the checks counted a half-made call.
const tick = async () => {
  await new Promise(done => setTimeout(done, 1));
  for (let i = 0; i < 1000 && vm.runInContext('modState.busy', ctx); i++) await new Promise(done => setTimeout(done, 1));
};

(async () => {
  const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
  const page = () => ctx.renderModeratorKey(), of = path => relay.calls.filter(c => c.path === '/v1/admin/' + path);
  const press = async label => { await all(page(), n => n.tag === 'button' && text(n) === label)[0].fire('click'); await settle(); };
  const links = n => all(n, x => x.tag === 'a');

  check('without a key file there is no line on Mitra, no page link and no tilesets, and the relay is asked nothing', ctx.modWaitingLine() === null && !links(page()).length && !/Map tiles/.test(text(page())) && !relay.calls.length);
  await settle();
  check('with one, the waiting reports are counted, signed as the relay checks it and without a session', ctx.modOn() === true && relay.calls.length === 1 && relay.calls[0].good && relay.calls[0].session === false && relay.calls[0].path === '/v1/admin/reports');
  const line = ctx.modWaitingLine();
  check('Mitra says how many wait, with the link to the moderation page', /^2 reports are waiting/.test(text(line)) && links(line)[0].attrs.href === 'https://mod.pantheon-labs-hq.com/' && links(line)[0].attrs.target === '_blank', text(line));
  check('of the reports only the number is kept', !vm.runInContext('JSON.stringify(modState)', ctx).includes('made-up words'));
  relay.waiting = 1; await ctx.modLoadCount();
  const one = text(ctx.modWaitingLine());
  relay.waiting = 0; await ctx.modLoadCount();
  check('one report, and none', /^1 report is waiting/.test(one) && ctx.modWaitingLine() === null, one);

  // The link that lets a browser in: made on a press, shown as a link of its own (the player's click opens it), gone after.
  check('no link is made before the button is pressed', of('door').length === 0 && links(page()).length === 1);
  await press('Let a browser in');
  const door = links(page())[1];
  check('the relay\'s link is there to press, with how long it works', of('door').length === 1 && of('door')[0].good && door && door.attrs.href === 'https://mod.test/#made-up-code' && /works once, for 10 minutes/.test(text(page())));
  await door.fire('click');
  check('a link that was pressed is let go of', !vm.runInContext('JSON.stringify(modState)', ctx).includes('made-up-code'));
  relay.url = 'javascript:alert(1)'; await press('Let a browser in');
  check('an address that is not https is never made a link', links(page()).length === 1 && /no usable link/.test(text(page())));
  relay.noPage = true; await press('Let a browser in');
  check('a relay from before the page says so', /This relay has no moderation page yet\./.test(text(page())));

  // Map tiles: nothing is asked until the button is pressed; then opened for all this PC has learned, and one closed.
  const tilesPart = () => all(page(), n => n.attrs && n.attrs.class === 'mod-tiles')[0], quiet = of('tilesets').length === 0;
  await press('Read the tilesets');
  check('map tiles: read only when asked, with this PC\'s tilesets closed at first', quiet && of('tilesets').length === 1 && of('tilesets')[0].good && /Earth.*Corpus Ship \u00b7 closed \u00b7 nothing sent yet \u00b7 2 tiles on this PC/.test(text(tilesPart())), text(tilesPart()));
  await press('Open all 2 that this PC has learned');
  const opened = /2 tilesets opened\./.test(text(tilesPart())) && relay.sets.Earth_CorpusShip === 1 && relay.sets.Mars_GrineerGalleon === 1;
  await press('Close');
  check('map tiles: opened together, then one closed', opened && relay.sets.Earth_CorpusShip === 0 && relay.sets.Mars_GrineerGalleon === 1 && /1 tileset closed\./.test(text(tilesPart())), JSON.stringify(relay.sets) + text(tilesPart()));
  relay.notAdmin = true; await press('Open'); relay.notAdmin = false;
  check('map tiles: a moderator\'s key is told that only an admin can', /Only an admin can do that\./.test(text(tilesPart())) && relay.sets.Earth_CorpusShip === 0);

  const everything = JSON.stringify(relay.calls) + vm.runInContext('JSON.stringify(modState)', ctx);
  check('the key is in no call, body or page state; only its public half went', !everything.includes(KEY) && relay.calls.every(c => c.admin.split('.')[1] === PUB));
  check('the key file was read once for each signature, and no request was signed twice', helperCalls.filter(p => p === '/api/social/moderator/key').length === relay.calls.length && relay.seen.size === relay.calls.length);
  check('a refused signature points at the clock', /clock/.test(ctx.modError({ ok: false, status: 401, body: { error: 'auth_sig' } })));

  // (Review 0.1.92, #4) The relay address changed: a change to the old relay's list is not sent to the new one, whose own
  // requests are signed for its own host.
  HOST = 'relay-two.test';
  const before = relay.calls.length;
  await press('Open');
  check('after the relay address changes, the old list changes nothing on the new relay', relay.calls.length === before && /The relay changed: read the tilesets again\./.test(text(tilesPart())), text(tilesPart()).slice(0, 300));
  await press('Read again');
  check('and the new relay\'s requests are signed for it', relay.calls.length === before + 1 && relay.calls[before].good);

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
