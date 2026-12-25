// The relay moderator's Moderation tab (app/js/moderation.js, piece 6) over a made-up relay and a made-up helper: the
// key file chosen, the queue read with a signature the made-up relay checks with Node's own Ed25519 (the bytes of the
// relay's src/auth.ts, PNADM1), child safety first, a ban for good on a child-safety report that leaves it open, a
// warning on another that also closes it, and the key in no call, body or page state. Made-up keys, made here each run.
// Also (review 0.1.92): a warn whose report close drops is done once, and a changed relay address signs for its new host.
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
const T = Date.now();
const FP1 = 'a1'.repeat(32), FP2 = 'b2'.repeat(32), BY = 'c3'.repeat(32);

// The made-up relay: checks X-Pnth-Admin as src/auth.ts does, keeps what each action was sent.
const lp = b => Buffer.concat([Buffer.from([(b.length >>> 24) & 255, (b.length >>> 16) & 255, (b.length >>> 8) & 255, b.length & 255]), b]);
const relay = { calls: [], seen: new Set(), reqs: new Set(), loseNext: false, replays: 0, replayNext: false, dropOn: '', dropped: 0, reports: [
  { id: 11, reason: 'spam', lane: 'normal', t: T - 3 * 3600000, target: FP2, by_fp: BY, note: 'About a squad post. It said: "made-up spam". sells things', target_made: T - 20 * 86400000, by_made: T - 86400000, target_actions: 1, weight: 1, state: 'open' },
  { id: 12, reason: 'child_safety', lane: 'child', t: T - 600000, target: FP1, by_fp: BY, note: 'About a friend request. It said: "made-up words". worried', target_made: T - 86400000, by_made: T - 86400000, target_actions: 0, weight: 1, state: 'open' }] };
function relayAnswer(call) {
  const [v, pub, ms, nonce, sig] = String(call.admin || '').split('.');
  const bytes = Buffer.concat([Buffer.from('PNADM1'), lp(Buffer.from('POST')), lp(Buffer.from(call.path)), lp(Buffer.from(ms)), lp(Buffer.from(nonce, 'base64url')),
    lp(nodeCrypto.createHash('sha256').update(call.body).digest()), lp(Buffer.from(HOST)), lp(Buffer.from(pub, 'base64url'))]);
  const key = nodeCrypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub }, format: 'jwk' });
  const good = v === '1' && pub === PUB && Math.abs(Date.now() - Number(ms)) < 300000 && nodeCrypto.verify(null, bytes, key, Buffer.from(sig, 'base64url'));
  relay.calls.push({ path: call.path, body: JSON.parse(call.body), good, session: call.session, admin: call.admin });
  if (!good) return { ok: false, status: 401, body: { error: 'auth_sig', message: 'The admin signature does not check.' } };
  // Like the relay since 2026-12-23: each nonce is taken once. replayNext makes the next call answer as a replay.
  if (relay.seen.has(nonce) || relay.replayNext) { relay.replayNext = false; relay.replays++; return { ok: false, status: 401, body: { error: 'auth_replay', message: 'This admin request was already used. Sign it again.' } }; }
  relay.seen.add(nonce);
  const b0 = JSON.parse(call.body);
  // (Request id) An action whose id the relay has taken answers again; loseNext: the relay takes it, the answer is lost.
  if (b0.req && relay.reqs.has(b0.req)) return { ok: true, status: 200, body: { ok: true, again: true, standing: 'warned' } };
  if (b0.req) relay.reqs.add(b0.req);
  if (relay.loseNext) { relay.loseNext = false; return { ok: false, status: 0, problem: 'the relay did not answer in time' }; }
  const action = call.path.split('/').pop(), b = JSON.parse(call.body);
  if (action === 'reports') return { ok: true, status: 200, body: { reports: relay.reports.filter(r => r.state === 'open') } };
  if (action === 'actions') return { ok: true, status: 200, body: { actions: [{ what: 'warn', since: T - 5 * 86400000, until: T + 85 * 86400000, reason: 'Rule 5 (no spam)', by: PUB.slice(0, 12) }] } };
  if (action === 'resolve') { const r = relay.reports.find(x => x.id === b.report); if (r) r.state = b.state; return { ok: true, status: 200, body: { ok: true } }; }
  return { ok: true, status: 200, body: { ok: true } };
}

// A small stand-in for the page's DOM: enough for el(), socialWindow() and the buttons' handlers.
function node(tag, attrs, kids) {
  const n = { tag, attrs: attrs || {}, kids: [], handlers: {}, value: '', checked: false, disabled: false, textContent: '' };
  n.append = (...k) => { for (const c of k) if (c != null && c !== false) n.kids.push(c); };
  n.addEventListener = (ev, f) => { (n.handlers[ev] = n.handlers[ev] || []).push(f); };
  n.fire = async ev => { for (const f of n.handlers[ev] || []) await f({ target: n }); };
  for (const [k, v] of Object.entries(n.attrs)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'checked' && v != null) n.checked = true; else if (k === 'disabled' && v != null) n.disabled = true; }
  n.append(...(kids || []));
  if (tag === 'select') { const o = n.kids.find(k => k.attrs && k.attrs.selected != null) || n.kids[0]; n.value = o ? o.attrs.value : ''; }   // as a browser's select
  return n;
}
const text = n => (n == null ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : (n.kids || []).map(text).join('') + (n.textContent || ''));
const all = (n, pick, out = []) => { if (n && typeof n === 'object') { if (pick(n)) out.push(n); for (const k of n.kids || []) all(k, pick, out); } return out; };

const helperCalls = [];
const ctx = vm.createContext({ console, crypto: globalThis.crypto, TextEncoder, TextDecoder, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() { }, btoa, atob, Date, JSON, Math });
ctx.window = ctx;
vm.runInContext(source('app/js/engine/format.js'), ctx, { filename: 'format.js' });
vm.runInContext(source('app/js/engine/social-moderation.js'), ctx, { filename: 'social-moderation.js' });
const windows = [];
Object.assign(ctx, {
  TOKEN: 'made-up', current: 'friends', document: { visibilityState: 'visible' },
  el: (tag, attrs, ...kids) => node(tag, attrs, kids),
  plainStatus: m => (m ? node('p', {}, [typeof m === 'string' ? m : m.text]) : null),
  plainDetails: (k, s, ...kids) => node('details', {}, [s, ...kids]),
  relayError: r => (r && r.body && r.body.message) || 'The relay answered ' + (r && r.status) + '.',
  show() { },
  socialWindow(title) { const w = { title, box: node('div', {}, []), status: node('p', {}, []), closed: false, close() { w.closed = true; } }; windows.push(w); return w; },
  fetch: async p => {
    helperCalls.push(p);
    const body = p === '/api/social/moderator' ? { chosen: true, ok: true, name: 'made-up.key', problem: '', picking: false } : p === '/api/social/moderator/key' ? { ok: true, key: KEY } : {};
    return { ok: true, status: 200, json: async () => body };
  },
  relayHelper: async (p, v) => {
    if (p === '/api/social/relay/info') return { ok: true, info: { api: 1, host: HOST, reportKey: null, contact: 'contact@example.test' } };
    if (p === '/api/social/relay') { if (relay.dropOn && v.path === '/v1/admin/' + relay.dropOn) { relay.dropOn = ''; relay.dropped++; throw new Error('the connection dropped'); } return relayAnswer(v); }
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
  await ctx.modLoadKey();
  check('the tab is there once a key file is chosen', ctx.modOn() === true);
  await ctx.modLoadQueue();
  check('the queue is read with a signature the relay accepts, without a session', relay.calls.length === 1 && relay.calls[0].good && relay.calls[0].session === false && relay.calls[0].body.state === 'open');
  check('the count of waiting reports', ctx.modCount() === 2);
  const page = node('div', {}, ctx.moderationTab()), words = text(page);
  check('child safety first, with the procedure', words.indexOf('Child safety (1)') >= 0 && words.indexOf('Child safety (1)') < words.indexOf('Everything else (1)') && /NCMEC/.test(words), words.slice(0, 300));
  check('a report shows what was reported, its words, the reporter\'s words, the key\'s age and the record', /About a friend request\./.test(words) && /made-up words/.test(words) && /The reporter wrote: worried/.test(words) && /made 24 hours ago/.test(words) && /Not recorded/.test(words));
  check('sealed evidence: off, and what to do', /REPORT_KEY/.test(words));

  // Past actions of the spam report's key.
  await ctx.modLoadActions(FP2);
  const page2 = text(node('div', {}, ctx.moderationTab()));
  check('past actions in words', /Warned until/.test(page2) && /Rule 5 \(no spam\)/.test(page2));

  // A ban for good on the child-safety report: sent with days 0 and the report, and the report left open.
  const child = ctx.PantheonModeration.queue(relay.reports, Date.now()).lanes[0].items[0];
  ctx.modActionWindow('banForGood', child);
  let w = windows[windows.length - 1];
  const boxes = all(w.box, n => n.tag === 'input' && n.attrs.type === 'checkbox');
  const send = all(w.box, n => n.tag === 'button')[0];
  check('the ban asks for a confirmation first', send.disabled === true && /NCMEC first/.test(text(w.box)) && boxes[0].disabled === true);
  boxes[1].checked = true; await boxes[1].fire('change');
  await send.fire('click'); for (let i = 0; i < 20; i++) await tick();
  const ban = relay.calls.find(c => c.path === '/v1/admin/ban');
  check('the ban for good went with its statement of reasons, and the child-safety report stays open', ban && ban.good && ban.body.days === 0 && ban.body.report === 12 && ban.body.fp === FP1 && /for good/.test(ban.body.notice)
    && !/NCMEC/.test(ban.body.notice) && !relay.calls.some(c => c.path === '/v1/admin/resolve' && c.body.report === 12) && relay.reports[1].state === 'open' && w.closed, JSON.stringify(ban && ban.body));

  // A warning on the spam report, which also closes it as acted on.
  const spam = ctx.PantheonModeration.queue(relay.reports, Date.now()).lanes[2].items[0];
  ctx.modActionWindow('warn', spam);
  w = windows[windows.length - 1];
  const wBoxes = all(w.box, n => n.tag === 'input' && n.attrs.type === 'checkbox'), wSend = all(w.box, n => n.tag === 'button')[0];
  wBoxes[1].checked = true; await wBoxes[1].fire('change');
  await wSend.fire('click'); for (let i = 0; i < 20; i++) await tick();
  const warn = relay.calls.find(c => c.path === '/v1/admin/warn');
  check('a warning, then the report closed as acted on', warn && warn.good && warn.body.reason === 'Rule 5 (no spam)' && !('days' in warn.body) && relay.reports[0].state === 'actioned' && /closed/.test(String(vm.runInContext('modState.message', ctx))));

  // Closing the child-safety report asks whether NCMEC was told.
  ctx.modResolveWindow('actioned', child);
  w = windows[windows.length - 1];
  check('closing a child-safety report asks about NCMEC', /reported it to NCMEC first/.test(text(w.box)));

  // Erasing the child-safety report's key (a player under 13): two ticks, the key named twice, the report left open.
  ctx.modEraseWindow(child);
  w = windows[windows.length - 1];
  const eBoxes = all(w.box, n => n.tag === 'input' && n.attrs.type === 'checkbox'), eSend = all(w.box, n => n.tag === 'button')[0];
  eBoxes[0].checked = true; await eBoxes[0].fire('change');
  const halfway = eSend.disabled;
  eBoxes[1].checked = true; await eBoxes[1].fire('change');
  await eSend.fire('click'); for (let i = 0; i < 20; i++) await tick();
  const erase = relay.calls.find(c => c.path === '/v1/admin/erase');
  check('erase needs both ticks, names the key twice and leaves the report open', halfway === true && erase && erase.good && erase.body.fp === FP1 && erase.body.confirm === FP1 && erase.body.report === 12
    && relay.reports[1].state === 'open' && /still open/.test(vm.runInContext('modState.message', ctx)));

  const everything = JSON.stringify(relay.calls) + JSON.stringify(vm.runInContext('JSON.stringify(modState)', ctx));
  check('the key is in no call, body or page state; only its public half went', !everything.includes(KEY) && relay.calls.every(c => c.admin.split('.')[1] === PUB));
  check('the key file was read once for each signature', helperCalls.filter(p => p === '/api/social/moderator/key').length === relay.calls.length);

  check('every request went with a nonce of its own (the relay refused none as a replay)', relay.replays === 0 && relay.seen.size === relay.calls.length);
  relay.replayNext = true;
  await vm.runInContext('modLoadQueue()', ctx); for (let i = 0; i < 10; i++) await tick();
  const replayWords = String(vm.runInContext('modState.problem', ctx));
  check('a replay refused by the relay says it was already sent and to refresh the queue', /already sent/.test(replayWords) && /Refresh the queue/.test(replayWords) && !/clock/.test(replayWords), replayWords);
  // (Request id, 2026-12-23) A press whose answer was lost, then a second press: the same request id both times, and the
  // relay's "again" is said as already done, with no second statement. The old code sent no id.
  ctx.modActionWindow('warn', { id: 14, target: FP1, lane: 'other', reason: 'spam', t: T });
  w = windows[windows.length - 1];
  const rBoxes = all(w.box, n => n.tag === 'input' && n.attrs.type === 'checkbox'), rSend = all(w.box, n => n.tag === 'button')[0];
  rBoxes[0].checked = false; rBoxes[1].checked = true; await rBoxes[1].fire('change');
  relay.loseNext = true;
  await rSend.fire('click'); for (let i = 0; i < 20; i++) await tick();
  await rSend.fire('click'); for (let i = 0; i < 20; i++) await tick();
  const presses = relay.calls.filter(c => c.path === '/v1/admin/warn' && c.body.report === 14);
  check('two presses of one action window send one request id; the relay\'s "again" is said as already done', presses.length === 2 && /^[A-Za-z0-9_-]{22}$/.test(String(presses[0].body.req)) && presses[0].body.req === presses[1].body.req
    && /already done/.test(String(vm.runInContext('modState.message', ctx))), JSON.stringify(presses.map(c => c.body.req)) + ' ' + vm.runInContext('modState.message', ctx));
  const other = ctx.PantheonModeration.requestId();
  check('each action window has an id of its own', other !== presses[0].body.req);
  check('other 401s still point at the clock', /clock/.test(ctx.modError({ ok: false, status: 401, body: { error: 'auth_sig' } })));

  // (Review 0.1.92, #3) The warn worked but closing the report lost its connection: the window is done (closed, the
  // close told as failed), and the warn went once. The old code said "could not reach the relay" and turned the button
  // on again, so a second press warned the player twice.
  relay.reports.push({ id: 13, reason: 'spam', lane: 'normal', t: T - 7200000, target: FP2, by_fp: BY, note: 'About a squad post. It said: "made-up spam again".', target_made: T - 20 * 86400000, by_made: T - 86400000, target_actions: 2, weight: 1, state: 'open' });
  await ctx.modLoadQueue();
  const again = ctx.PantheonModeration.queue(relay.reports, Date.now()).lanes.flatMap(l => l.items).find(x => x.id === 13);
  ctx.modActionWindow('warn', again);
  w = windows[windows.length - 1];
  const dBoxes = all(w.box, n => n.tag === 'input' && n.attrs.type === 'checkbox'), dSend = all(w.box, n => n.tag === 'button')[0];
  dBoxes[1].checked = true; await dBoxes[1].fire('change');
  const warnsBefore = relay.calls.filter(c => c.path === '/v1/admin/warn').length;
  relay.dropOn = 'resolve';
  await dSend.fire('click'); for (let i = 0; i < 20; i++) await tick();
  const dropWords = String(vm.runInContext('modState.message', ctx));
  check('a warn whose report close lost its connection is done once: the window closes and says the report was not closed', relay.dropped === 1 && w.closed && dSend.disabled === true
    && relay.calls.filter(c => c.path === '/v1/admin/warn').length === warnsBefore + 1 && /could not be closed/.test(dropWords), 'closed ' + w.closed + ', button off ' + dSend.disabled + ', ' + (dropWords || text(w.status)));

  // (Review 0.1.92, #4) The relay address changed (a new host): the next call signs for the new host, and the old
  // relay's reports are let go. The old code kept signing for relay.test, refused as a bad signature (told as the clock).
  // (Ptah's reading, #4) Windows opened from this relay's queue, then the address changes: none of them signs or sends
  // its report's id and key to the new relay; each says the relay changed and keeps its button off.
  const openRep = { id: 22, reason: 'spam', lane: 'normal', t: T, target: FP2, by_fp: BY, note: 'made-up', target_made: T, by_made: T, target_actions: 0 };
  ctx.modActionWindow('ban7', openRep); const wBan = windows[windows.length - 1];
  ctx.modEraseWindow(openRep); const wErase = windows[windows.length - 1];
  ctx.modResolveWindow('dismissed', openRep); const wShut = windows[windows.length - 1];
  const sendOf = win => all(win.box, n => n.tag === 'button')[0];
  for (const win of [wBan, wErase, wShut]) for (const box of all(win.box, n => n.tag === 'input' && n.attrs.type === 'checkbox')) { box.checked = true; await box.fire('change'); }
  HOST = 'relay-two.test';
  const callsBefore = relay.calls.length;
  for (const win of [wBan, wErase, wShut]) { await sendOf(win).fire('click'); for (let i = 0; i < 20; i++) await tick(); }
  const sentAfter = relay.calls.slice(callsBefore).filter(c => c.path !== '/v1/admin/reports');
  const said = [wBan, wErase, wShut].map(win => text(win.box));
  check('windows opened under the old relay send nothing to the new one, say the relay changed and stay off', sentAfter.length === 0 && said.every(x => /The relay changed: read the queue again\./.test(x))
    && [wBan, wErase, wShut].every(win => sendOf(win).disabled === true && !win.closed), JSON.stringify(sentAfter.map(c => c.path + ' ' + c.body.fp)) + ' | ' + said.map(x => x.slice(-80)).join(' | '));
  relay.reports = [{ id: 21, reason: 'spam', lane: 'normal', t: T - 600000, target: FP1, by_fp: BY, note: 'About a squad post. It said: "made-up".', target_made: T - 86400000, by_made: T - 86400000, target_actions: 0, weight: 1, state: 'open' }];
  await ctx.modLoadQueue();
  const last = relay.calls[relay.calls.length - 1], hostProblem = String(vm.runInContext('modState.problem', ctx));
  check('after the relay address changes, requests are signed for the new relay and its queue is the one shown', last.path === '/v1/admin/reports' && last.good && !hostProblem && ctx.modCount() === 1
    && vm.runInContext('modState.host', ctx) === 'relay-two.test', hostProblem || ('good ' + last.good + ', count ' + ctx.modCount()));

  const passed = results.filter(Boolean).length;
  console.log(passed + '/' + results.length);
  process.exit(passed === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
