// Tests for connecting to a Pantheon relay (app/js/engine/social-relay.js, social step 2) and for the device-list `by`
// field and add-only rule (social-crypto.js, social-envelope.js, social-contacts.js). RFC test keys from the vector file
// and keys made here; made-up names only. Nothing here calls a relay: the fixed values were checked against a relay run
// on this PC (wrangler dev) when this was written.
'use strict';

(function (T) {
  const R = window.PantheonRelay, S = window.PantheonSocialCrypto, C = window.PantheonSocialCodes, P = window.PantheonContacts, V = window.PantheonSocialVectors;
  const K = V.keys, h = S.fromHex, b = C.b64u;
  const ed = seed => S.edPkcs8FromSeed(h(seed));
  const NOW = 1766000000000, URL = 'https://relay.pantheon-labs-hq.com';
  const recPub = b(h(K.recPub)), devPub = b(h(K.devPub));
  const pair = async () => { const k = await S.newKeyPair('Ed25519'); return { pub: b(k.pub), pkcs8: b(k.pkcs8) }; };

  T('social relay: an address must be https (http only on this PC), and is kept as its origin', () =>
    R.cleanUrl('https://Relay.Example.org/') === 'https://relay.example.org' && R.cleanUrl('http://127.0.0.1:8787') === 'http://127.0.0.1:8787'
    && R.cleanUrl('https://relay.example.org/x') === '' && R.cleanUrl('http://relay.example.org') === '' && R.cleanUrl('ftp://x') === '' && R.cleanUrl('nonsense') === '' && R.DEFAULT_URL === URL);

  T('social relay: the device header is the relay\'s format, fixed bytes for fixed keys, and checks with the device key', async () => {
    const header = await R.deviceHeader({ method: 'POST', path: '/v1/session', body: '{}', url: URL, recPub, devPub, devPriv: ed(K.dev), now: NOW, nonce: new Uint8Array(16) });
    const p = header.split('.');
    const bytes = await R.authBytes('PNAUTH1', 'POST', '/v1/session', NOW, new Uint8Array(16), '{}', 'relay.pantheon-labs-hq.com', [await S.fingerprint(recPub), h(K.devPub)]);
    return header === '1.If4x36FUomFia_hUBG_SJxt77UtqvkWqWId-9H-XIbk.PUAXw-hDiVqStwqnTRt-vJyYLM8uxJaMwM1V8Sr0Zgw.1766000000000.AAAAAAAAAAAAAAAAAAAAAA.f0k7zhVZGSiXB-iV0CdTBAebdHpvfUT5ul5_nljyP69aFwYL02DN2BhvEfZT8SzCZDmDfScPQG7MiD53Da7vDw'
      && p.length === 6 && await S.verify(devPub, bytes, p[5])
      && !(await S.verify(devPub, await R.authBytes('PNAUTH1', 'POST', '/v1/session', NOW, new Uint8Array(16), '{"x":1}', 'relay.pantheon-labs-hq.com', [await S.fingerprint(recPub), h(K.devPub)]), p[5]));
  });

  T('social relay: which calls the device signs, and /v1/info is read with care', () => {
    const ok = R.readInfo({ name: 'Test relay', api: 1, host: 'relay.example.org', load: 0.2, pollMinutes: 5, moved: 'https://other.example.org/' });
    return R.needsDevice('POST', '/v1/card') && !R.needsDevice('GET', '/v1/me') && ok.ok && ok.moved === 'https://other.example.org'
      && ok.load === 0.2 && !R.readInfo({ api: 2, host: 'x' }).ok && !R.readInfo(null).ok && R.readInfo({ api: 1, host: 'x', moved: 'http://evil.example' }).moved === null;
  });

  T('social relay: the log chain is checked to its signed head, and a changed entry, a gap or a bad head is caught', async () => {
    const logPriv = ed(K.rec), logKey = recPub;
    const e1 = { n: 1, prev: '0'.repeat(64), kind: 'card', entry: '{"f":"aa","h":"bb"}', rt: NOW };
    e1.hash = await R.entryHash(e1.n, e1.prev, e1.kind, e1.entry, e1.rt);
    const e2 = { n: 2, prev: e1.hash, kind: 'devices', entry: '{"f":"aa","h":"cc"}', rt: NOW + 1 };
    e2.hash = await R.entryHash(e2.n, e2.prev, e2.kind, e2.entry, e2.rt);
    const sign = async (n, hash) => ({ n, hash, rt: NOW + 2, sig: b(await S.sign(logPriv, R.headBytes(n, hash, NOW + 2))) });
    const head = await sign(2, e2.hash);
    const all = await R.extend(null, [e1, e2], head, logKey);
    const step = await R.extend({ n: 1, hash: e1.hash }, [e2], head, logKey);
    const changed = await R.extend(null, [e1, Object.assign({}, e2, { entry: '{"f":"aa","h":"dd"}' })], head, logKey);
    const gap = await R.extend(null, [e2], head, logKey);
    const short = await R.extend(null, [e1], head, logKey);
    const badHead = await R.extend(null, [e1, e2], Object.assign({}, head, { n: 3 }), logKey);
    const back = await R.extend({ n: 5, hash: e2.hash }, [], head, logKey);
    return e1.hash === '3d188e115cfff2e2326f03dd9d1f4c8bf33ef6119d4b949e9a114bef721be821'
      && all.ok && all.head.n === 2 && step.ok && !changed.ok && !gap.ok && !short.ok && !badHead.ok && !back.ok;
  });

  T('social relay: the log entry for one of my cards is SHA-256 of my fingerprint and of the card\'s text', async () => {
    const mine = await R.ownEntry(recPub, '{"a":1}');
    return mine.f === S.hex(await S.sha256(await S.fingerprint(recPub))) && mine.h === S.hex(await S.sha256(new TextEncoder().encode('{"a":1}')));
  });

  T('social device lists: a list signed by a device on it (`by`) checks; a changed `by` or list does not', async () => {
    const rec = await pair(), d1 = await pair(), d2 = await pair();
    const devs = [{ k: d1.pub, label: 'Desk', since: NOW }, { k: d2.pub, label: 'Laptop', since: NOW }];
    const dl = await S.signDeviceList({ id: rec.pub, seq: 2, made: NOW, devs }, d1.pkcs8, d1.pub);
    const plain = await S.signDeviceList({ id: rec.pub, seq: 1, made: NOW, devs: devs.slice(0, 1) }, rec.pkcs8);
    return dl.by === d1.pub && (await S.verifyDeviceList(dl)).ok && (await S.verifyDeviceList(plain)).ok && plain.by === undefined
      && !(await S.verifyDeviceList(Object.assign({}, dl, { by: d2.pub }))).ok
      && !(await S.verifyDeviceList(Object.assign({}, dl, { by: undefined }))).ok;
  });

  T('social device lists: a device-signed list may only add, only from a device on the list, and not while cooling off', async () => {
    const rec = await pair(), d1 = await pair(), d2 = await pair(), d3 = await pair(), out = await pair();
    const dev = (p, l) => ({ k: p.pub, label: l, since: NOW });
    const first = await S.signDeviceList({ id: rec.pub, seq: 1, made: NOW, devs: [dev(d1, 'Desk')] }, rec.pkcs8);
    const list0 = { v: 1, list: [{ id: rec.pub, state: 'friend', dl: first }] };
    const adds = await S.signDeviceList({ id: rec.pub, seq: 2, made: NOW, devs: [dev(d1, 'Desk'), dev(d2, 'Laptop')] }, d1.pkcs8, d1.pub);
    const stranger = await S.signDeviceList({ id: rec.pub, seq: 2, made: NOW, devs: [dev(d1, 'Desk'), dev(out, 'Other')] }, out.pkcs8, out.pub);
    const swaps = await S.signDeviceList({ id: rec.pub, seq: 2, made: NOW, devs: [dev(d2, 'Laptop')] }, d1.pkcs8, d1.pub);
    const a = P.applyDeviceList(list0, rec.pub, adds, NOW);
    const later = await S.signDeviceList({ id: rec.pub, seq: 3, made: NOW, devs: [dev(d1, 'Desk'), dev(d2, 'Laptop'), dev(d3, 'Spare')] }, d2.pkcs8, d2.pub);
    const cooling = P.applyDeviceList(a.list, rec.pub, later, NOW + 1000);
    const after = P.applyDeviceList(a.list, rec.pub, later, NOW + 80 * 3600 * 1000);
    const byRecovery = await S.signDeviceList({ id: rec.pub, seq: 3, made: NOW, devs: [dev(d2, 'Laptop')] }, rec.pkcs8);
    return a.status === 'applied'
      && P.applyDeviceList(list0, rec.pub, stranger, NOW).status === 'refused'
      && P.applyDeviceList(list0, rec.pub, swaps, NOW).status === 'refused'
      && cooling.status === 'refused' && after.status === 'applied'
      && P.applyDeviceList(a.list, rec.pub, byRecovery, NOW + 1000).status !== 'refused';
  });

  // The page (app/js/relay.js): with the relay not switched on, reading the You tab's Relay card asks this PC's helper
  // for its state only (no /info, no relay call); switched on, it reads the relay's info. The helper calls are recorded
  // here in place of being sent; `social` is a made-up identity's and is put back after.
  // The page tests share relay.js's globals (relayHelper, social, relay): the harness starts async tests together, so
  // these run one after another through pageTurn; socialErr and socialTicked18 (social.js) get a stand-in where the test page has none.
  // They also swap the page's `social`, which other files' tests use (kit-close-stubs.js sets one as it loads, right
  // after this file), so they start only once the page has loaded: each then finds that `social` and puts it back,
  // never deleting it. (Not after the other tests: page-memory.tests.js waits for every test, these included.)
  const pageLoaded = () => new Promise(done => {
    if (typeof document === 'undefined' || document.readyState === 'complete') { done(); return; }
    window.addEventListener('load', () => setTimeout(done, 0), { once: true });
  });
  let pageTurn = pageLoaded();
  const onePage = run => { const p = pageTurn.then(async () => {
    const had = typeof window.socialErr === 'function', hadTick = typeof window.socialTicked18 === 'function';
    if (!had) window.socialErr = e => String((e && e.message) || e);
    if (!hadTick) window.socialTicked18 = () => !!(window.social.me && window.social.me.age18);
    try { return await run(); } finally { if (!had) delete window.socialErr; if (!hadTick) delete window.socialTicked18; }
  }); pageTurn = p.catch(() => null); return p; };
  T('social relay page: nothing goes to the relay before Connect; once switched on, the You tab reads the relay\'s info', () => onePage(async () => {
    const realHelper = window.relayHelper, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    const asked = [], saved = Object.assign({}, relay);
    window.relayHelper = async (path, value) => {
      asked.push((value === undefined ? 'GET ' : 'POST ') + path);
      if (path === '/api/social/relay') return { url: URL, isDefault: true, session: false, sessionExp: 0 };
      if (path === '/api/social/relay/info') return { ok: true, url: URL, info: { name: 'Made-up relay', api: 1, host: 'relay.example.org', load: 0.2, pollMinutes: 5 } };
      return {};
    };
    try {
      window.social = { me: {} };
      Object.assign(relay, { state: 'idle', info: null });
      await relayLoad();
      const off = asked.slice(), offState = relay.state;
      asked.length = 0;
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } } };
      await relayLoad();
      return off.length === 1 && off[0] === 'GET /api/social/relay' && offState === 'ready'
        && asked.join('|') === 'GET /api/social/relay|POST /api/social/relay/info' && relay.info && relay.info.name === 'Made-up relay';
    } finally {
      window.relayHelper = realHelper;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.assign(relay, saved);
    }
  }));

  // (piece 2, mail) The polling interval: the relay's X-Pnth-Poll first, else its load; 0 = only "Check now".
  T('social relay mail: the checks follow the relay\'s polling interval, and its notices read as words', () => {
    const R = PantheonRelay, MIN = 60000;
    const poll = R.pollDelayMs('15', 0.1) === 15 * MIN && R.pollDelayMs(0, 0.1) === 0 && R.pollDelayMs(null, 0.2) === 5 * MIN
      && R.pollDelayMs(undefined, 0.6) === 15 * MIN && R.pollDelayMs('', 0.75) === 60 * MIN && R.pollDelayMs(null, 0.95) === 0
      && R.pollDelayMs(0.2, 0) === MIN && R.pollDelayMs(99999, 0) === 24 * 60 * MIN && R.pollDelayMs(-1, 0.1) === 5 * MIN;
    const dev = R.noticeText({ k: 'device.notice', d: { seq: 3, added: ['AAAA'], removed: [], by: 'device', from: 'BBBB', coolUntil: 0 }, rt: NOW });
    const mod = R.noticeText({ k: 'mod.notice', d: { what: 'warn', reason: 'spam', until: 0, notice: 'Made-up statement.', appeal: 'appeals@example.org' }, rt: NOW });
    return poll && /1 PC added/.test(dev) && /one of your PCs/.test(dev) && /warned/.test(mod) && /Reason: spam/.test(mod) && /appeals@example\.org/.test(mod)
      && R.noticeText({ k: 'other', d: {} }) === null && R.noticeText(null) === null;
  });

  // The page: a mail check goes through this PC's helper only once the player has connected (an identity and the
  // relay switched on); it asks for a check, reads the state again, and sets the next check. Not connected: nothing.
  T('social relay page: mail is checked only once connected, through the helper, and the mail loop is set with PantheonActive', () => onePage(async () => {
    const realHelper = window.relayHelper, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    const asked = [], saved = Object.assign({}, relay), realActive = window.PantheonActive, loops = [];
    window.PantheonActive = { every: (ms, fn, opts) => { const l = { ms, fn, opts, stopped: false, stop() { l.stopped = true; } }; loops.push(l); return l; } };
    window.relayHelper = async (path, value) => {
      asked.push((value === undefined ? 'GET ' : 'POST ') + path);
      if (path === '/api/social/relay') return { url: URL, isDefault: true, session: true, sessionExp: NOW + 3600000, mail: { lastSync: NOW, notices: [{ k: 'device.notice', d: { added: ['AAAA'], by: 'device' } }] } };
      if (path === '/api/social/relay/sync') return { ok: true, sent: 1, added: 0, waiting: 0, unknown: 0, problem: '' };
      return {};
    };
    try {
      window.social = { me: {} };
      Object.assign(relay, { session: true, poll: 5, load: 0.1, timer: null, syncing: false });
      const offAnswer = await relaySync(true);
      const off = asked.length === 0 && offAnswer === null && relay.timer === null;
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} };
      const r = await relaySync(true);
      const loop = loops[0];
      const looped = loops.length === 1 && loop.ms === 10000 && loop.opts.whenAway === 60000 && loop.opts.whenHidden === 300000;
      // A look checks only once the polling interval (5 minutes here) has passed since the last check.
      const due = !relayDue(NOW + 4 * 60000) && relayDue(NOW + 5 * 60000);
      await relaySync(true);
      const one = loops.length === 1;
      window.social = { me: { relay: { on: false } }, vault: { dl: { id: 'x' } }, ring: {} };
      relaySchedule();
      return off && r && r.sent === 1 && asked.slice(0, 2).join('|') === 'POST /api/social/relay/sync|GET /api/social/relay' && looped && due && one
        && loop.stopped && relay.timer === null && relay.notices.length === 1 && relay.lastSync === NOW && /1 sent/.test(relayMailText());
    } finally {
      if (relay.timer && relay.timer.stop) relay.timer.stop();
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      window.relayHelper = realHelper;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.assign(relay, saved, { timer: null });
    }
  }));

  // At Pantheon start (relayStart): one call to the helper for the switch. Off: nothing more, the identity is not even
  // read. On: the identity is read, the relay state and info are read and mail is checked.
  T('social relay page: at start, off means one call to the helper for the switch and nothing else; on reads the identity and checks mail', () => onePage(async () => {
    const realHelper = window.relayHelper, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    const realLoad = window.socialLoad, realActive = window.PantheonActive, saved = Object.assign({}, relay);
    const asked = []; let loads = 0, on = false;
    window.PantheonActive = { every: () => ({ stop() {} }) };
    window.socialLoad = async () => { loads++; window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} }; };
    window.relayHelper = async (path, value) => {
      asked.push((value === undefined ? 'GET ' : 'POST ') + path);
      if (path === '/api/social/relay') return { url: URL, isDefault: true, on, session: true, sessionExp: NOW + 3600000, mail: { lastSync: 0, notices: [] } };
      if (path === '/api/social/relay/info') return { ok: true, url: URL, info: { name: 'Made-up relay', api: 1, host: 'relay.example.org', load: 0.2, pollMinutes: 5 } };
      if (path === '/api/social/relay/sync') return { ok: true, sent: 0, added: 0, problem: '' };
      return {};
    };
    try {
      window.social = { me: {} };
      Object.assign(relay, { state: 'idle', session: false, timer: null, syncing: false, info: null });
      const offStarted = await relayStart();
      const off = offStarted === false && loads === 0 && asked.join('|') === 'GET /api/social/relay';
      asked.length = 0; on = true;
      const onStarted = await relayStart();
      for (let i = 0; i < 20 && !asked.includes('POST /api/social/relay/sync'); i++) await new Promise(r => setTimeout(r, 10));
      return off && onStarted === true && loads === 1 && asked[0] === 'GET /api/social/relay' && asked.includes('POST /api/social/relay/info') && asked.includes('POST /api/social/relay/sync');
    } finally {
      for (let i = 0; i < 20 && relay.syncing; i++) await new Promise(r => setTimeout(r, 10));
      if (relay.timer && relay.timer.stop) relay.timer.stop();
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      if (realLoad === undefined) delete window.socialLoad; else window.socialLoad = realLoad;
      window.relayHelper = realHelper;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.assign(relay, saved, { timer: null });
    }
  }));
// (piece 3) A scope's slot is fixed (so each new part replaces the last on the relay) and differs between scopes;
  // automatic sharing is due only when turned on, connected, and 6 hours after the last share.
  T('social relay feeds: a scope keeps one slot on the relay, and sharing by itself is due only when turned on, every 6 hours', () => onePage(async () => {
    const hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    try {
      const a1 = await relaySlot(b(new Uint8Array(16).fill(1))), a2 = await relaySlot(b(new Uint8Array(16).fill(1))), c = await relaySlot(b(new Uint8Array(16).fill(2)));
      const slots = a1 === a2 && a1 !== c && C.fromB64u(a1).length === 16;
      window.social = { me: { age18: { at: 1 }, relay: { on: true, autoShare: false, lastShare: 0 } }, vault: {}, ring: {} };
      const offDue = relayShareDue(NOW);
      window.social.me.relay.autoShare = true; window.social.me.relay.lastShare = NOW - 5 * 3600000;
      const early = relayShareDue(NOW);
      window.social.me.relay.lastShare = NOW - 6 * 3600000;
      const due = relayShareDue(NOW);
      window.social.me.relay.on = false;
      const disconnected = relayShareDue(NOW);
      return slots && !offDue && !early && due && !disconnected;
    } finally { if (hadSocial) window.social = realSocial; else delete window.social; }
  }));

  // Find by friend code: the relay's card opens the Add window only when it matches the code; a card for another key
  // (a relay that lies) is refused, and nothing is asked of the relay for a code that does not read.
  T('social relay page: a friend code is looked up on the relay, and a card that does not match the code is refused', () => onePage(async () => {
    const realCall = window.relayCall, realWin = window.socialCheckWindow, asked = [], opened = [];
    const idA = b(new Uint8Array(32).fill(0x41)), idB = b(new Uint8Array(32).fill(0x42));
    const code = C.friendCode(await S.fingerprint(idA));
    let answer = { cards: [{ card: { id: idA } }] };
    window.relayCall = async (method, path) => { asked.push(method + ' ' + path); return { ok: true, status: 200, body: answer }; };
    window.socialCheckWindow = async card => { opened.push(card.id); };
    try {
      const good = await relayFindCode(code, {});
      answer = { cards: [{ card: { id: idB } }] };
      let lied = ''; try { await relayFindCode(code, {}); } catch (e) { lied = e.message; }
      let bad = ''; try { await relayFindCode('PNTH-12', {}); } catch (e) { bad = e.message; }
      return good === true && opened.length === 1 && opened[0] === idA && /did not match/.test(lied) && bad !== '' && asked.length === 2 && asked[0] === 'GET /v1/card/' + code;
    } finally { window.relayCall = realCall; if (realWin === undefined) delete window.socialCheckWindow; else window.socialCheckWindow = realWin; }
  }));
  // (Piece 4) Live updates: each look asks the helper only; the relay is checked when the link heard something new
  // (a new link's hello, mail, or a friend's feed), and while the link is up otherwise only every 15 minutes.
  T('social relay live: a look asks the helper only, and mail and feeds are checked when the live link heard something new', () => onePage(async () => {
    const realHelper = window.relayHelper, realSync = window.relaySync, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    const saved = Object.assign({}, relay), asked = [], realActive = window.PantheonActive;
    let live = { on: true, state: 'open', link: 1, mail: 1, feeds: {}, problem: '', retryAt: 0 }, syncs = 0, seen = 'active';
    window.PantheonActive = { state: () => seen, every: () => ({ stop() {} }) };
    window.relayHelper = async (path, value) => {
      asked.push((value === undefined ? 'GET ' : 'POST ') + path + (value && value.pause ? ' pause' : ''));
      if (path === '/api/social/relay/live' && value && value.pause) live = Object.assign({}, live, { state: 'paused' });
      return path === '/api/social/relay/live' ? JSON.parse(JSON.stringify(live)) : {};
    };
    window.relaySync = async () => { syncs++; return { ok: true }; };
    try {
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL, autoShare: false } }, vault: { dl: { id: 'x' } }, ring: {} };
      Object.assign(relay, { live: null, liveSeen: null, lastSync: Date.now(), poll: 1, load: 0.1, timer: null });   // poll: minutes
      const fp = 'ab'.repeat(32);
      await relayTick(); const afterHello = syncs;                  // a new link: its hello counts as mail
      await relayTick(); const quiet = syncs;                       // nothing new: no check
      live.feeds[fp] = 1; await relayTick(); const afterFeed = syncs;
      live.mail = 2; await relayTick(); const afterMail = syncs;
      live = { on: true, state: 'open', link: 2, mail: 1, feeds: {}, problem: '', retryAt: 0 }; await relayTick(); const afterNewLink = syncs;
      const helperOnly = asked.every(a => a === 'POST /api/social/relay/live') && asked.length === 5;
      // Hidden: the open link is closed (pause), a hidden look after that asks nothing, and back in view the link
      // reopens (a new link) and its hello brings one catch-up check.
      seen = 'hidden'; await relayTick(); const paused1 = asked.length === 6 && asked[5] === 'POST /api/social/relay/live pause' && syncs === 4;
      await relayTick(); const quietHidden = asked.length === 6;
      seen = 'active'; live = { on: true, state: 'open', link: 3, mail: 1, feeds: {}, problem: '', retryAt: 0 }; await relayTick();
      const back = asked.length === 7 && asked[6] === 'POST /api/social/relay/live' && syncs === 5;
      // While the link is up, the relay's own pace (1 minute here) gives way to 15 minutes; with no link, 1 minute again.
      relay.lastSync = NOW; relay.live = { state: 'open' };
      const safety = !relayDue(NOW + 14 * 60000) && relayDue(NOW + 15 * 60000);
      relay.live = { state: 'waiting' };
      const fallback = relayDue(NOW + 60000);
      relay.live = { state: 'waiting', problem: 'the relay could not be reached', retryAt: NOW + 30000 };
      const paused = /Live updates paused \(the relay could not be reached\)/.test(relayMailText());
      return afterHello === 1 && quiet === 1 && afterFeed === 2 && afterMail === 3 && afterNewLink === 4 && helperOnly && paused1 && quietHidden && back && safety && fallback && paused
        && relayLiveNew({ link: 3, mail: 0, feeds: {} }, null) === false;
    } finally {
      window.relayHelper = realHelper; window.relaySync = realSync;
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.assign(relay, saved, { timer: null });
    }
  }));  // (Piece 5) Linking a second PC: the new PC's link, the code both screens show, and the keys sealed in pieces.
  T('social relay link: the new PC\'s link reads back from pasted text, one over 10 minutes old, dated ahead or damaged is refused, both PCs work out the same 6-digit code (another link gives another), and the keys open only with the right one-time key', async () => {
    const offer = await R.linkOffer(NOW);
    const back = R.readLink('Here it is: ' + offer.text + ' thanks', NOW + 60000);
    const old = R.readLink(offer.text, NOW + 11 * 60000), ahead = R.readLink(offer.text, NOW - 2 * 60000), bad = R.readLink(offer.text.replace('PNLK1.', 'PNLK2.'), NOW);
    const id = await R.linkBoxId(offer.secret);
    const oldEph = await S.newKeyPair('X25519'), oldDev = await S.newKeyPair('Ed25519');
    const codeNew = await R.linkCode(offer.secret, offer.dev.pub, offer.eph.pub, b(oldDev.pub), b(oldEph.pub));
    const codeOld = await R.linkCode(back.secret, back.dev, back.eph, b(oldDev.pub), b(oldEph.pub));
    const other = await R.linkOffer(NOW);
    const codeOther = await R.linkCode(other.secret, other.dev.pub, other.eph.pub, b(oldDev.pub), b(oldEph.pub));
    const kOld = await R.linkKey(b(oldEph.pkcs8), back.eph, back.secret), kNew = await R.linkKey(offer.eph.pkcs8, b(oldEph.pub), offer.secret);
    const value = { box: [{ pub: 'made-up' }], big: 'y'.repeat(12000) };
    const msgs = await R.linkSeal(kOld, value);
    const opened = await R.linkOpen(kNew, msgs), partial = await R.linkOpen(kNew, msgs.slice(1));
    const kWrong = await R.linkKey(other.eph.pkcs8, b(oldEph.pub), other.secret);
    let wrong = ''; try { await R.linkOpen(kWrong, msgs); } catch (e) { wrong = e.message; }
    let tooBig = ''; try { await R.linkSeal(kOld, { big: 'z'.repeat(60000) }); } catch (e) { tooBig = e.message; }
    return back.ok && b(back.secret) === b(offer.secret) && back.dev === offer.dev.pub && back.eph === offer.eph.pub && !old.ok && !ahead.ok && !bad.ok && id.length === 22
      && /^\d{6}$/.test(codeNew) && codeNew === codeOld && codeOther !== codeNew && msgs.length === 3 && msgs.every(m => m.length < 8192)
      && opened && opened.big === value.big && partial === null && /do not open/.test(wrong) && /recovery kit/.test(tooBig);
  });

  // The old PC adds the new one only after both said "same code": a device list it signs itself (add-only, `by` its
  // device key), sent device-signed; then the keys go across, never the recovery key, and the new PC keeps them with
  // its own device key and a card it signs.
  T('social relay link page: the old PC adds the new PC only after both confirmed the code, with a list it signs (add-only, by its own device key) sent device-signed; the new PC opens the keys (never the recovery key) and keeps its own device key', () => onePage(async () => {
    const names = ['relayCall', 'relayConnect', 'socialSaveVault', 'socialSaveMe', 'socialSaveContacts', 'socialSignCard', 'socialCooling', 'socialCoolEnds'];
    const real = {}; names.forEach(n => { real[n] = Object.prototype.hasOwnProperty.call(window, n) ? window[n] : undefined; });
    const hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social, saved = Object.assign({}, relay);
    const box = [], asked = []; let connected = 0;
    window.socialSaveVault = async () => { social.ring = await S.keyring(social.vault); };
    window.socialSaveMe = async () => {}; window.socialSaveContacts = async () => {};
    window.socialCooling = () => false; window.socialCoolEnds = () => 0;
    window.socialSignCard = async changes => {
      const v = social.vault, old = social.me.card || {}, k = v.box.find(x => !x.until) || v.box[v.box.length - 1];
      social.me = Object.assign({}, social.me, { card: await S.signCard(Object.assign({ id: v.dl.id, dl: v.dl, dev: v.dev.pub, box: k.pub, boxSince: k.since, seq: (old.seq || 0) + 1, name: old.name || '', routes: [], made: Date.now() }, changes || {}), v.dev.pkcs8) });
      return social.me.card;
    };
    window.relayConnect = async () => { connected++; };
    window.relayCall = async (method, path, value, device) => {
      asked.push(method + ' ' + path + (device ? ' signed' : ''));
      if (method === 'POST' && path === '/v1/link') { box.push({ from: 'old', m: value.msg }); return { ok: true, status: 200, body: { id: value.id, msgs: box.length } }; }
      if (method === 'GET' && path.indexOf('/v1/link/') === 0) return { ok: true, status: 200, body: { msgs: box.slice() } };
      return { ok: true, status: 200, body: { result: 'applied' } };
    };
    try {
      const made = await S.makeIdentity({ name: 'Made-up Tenno', now: Date.now(), label: 'Desk' });
      window.social = { vault: made.vault, ring: await S.keyring(made.vault), me: { age18: { at: 1 }, card: made.card, relay: { on: true, url: URL } }, contacts: { v: 1, list: [] } };
      Object.assign(relay, { session: true, url: URL });
      const offer = await R.linkOffer(Date.now());
      const pair = await relayPairOldStart('From the new PC: ' + offer.text);
      const hello = JSON.parse(box[0].m);
      const codeNew = await R.linkCode(offer.secret, offer.dev.pub, offer.eph.pub, hello.dev, hello.eph);
      const before = asked.length;
      box.push({ from: 'new', m: JSON.stringify({ k: 'ok' }) });
      const done = await relayPairOldAnswer(pair, true, 'Laptop');
      const dl = social.vault.dl;
      const added = dl.seq === made.vault.dl.seq + 1 && dl.by === made.vault.dev.pub && dl.devs.length === 2 && dl.devs[1].k === offer.dev.pub && dl.devs[1].label === 'Laptop' && await S.verifyDeviceList(dl);
      const order = asked.slice(before).filter(a => a !== 'GET /v1/link/' + pair.boxId).join('|');
      const key = await R.linkKey(offer.eph.pkcs8, hello.eph, offer.secret);
      const bundle = await R.linkOpen(key, box.filter(m => m.from === 'old').map(m => m.m));
      const keys = !!bundle && bundle.box[0].pkcs8 === made.vault.box[0].pkcs8 && !('rec' in bundle) && JSON.stringify(bundle).indexOf(made.vault.rec.pkcs8) < 0;
      window.social = { vault: null, ring: null, me: {}, contacts: { v: 1, list: [] } };
      await relayPairNewKeep({ offer, hello, url: URL }, bundle);
      const kept = social.vault.dev.pub === offer.dev.pub && social.vault.rec === null && social.vault.box[0].pub === made.vault.box[0].pub
        && social.me.card.dev === offer.dev.pub && await S.verifyCard(social.me.card) && social.code === C.friendCode(await S.fingerprint(made.vault.dl.id)) && connected === 1;
      return codeNew === pair.code && done === true && added && keys && kept && /^POST \/v1\/devices signed\|POST \/v1\/card signed\|(POST \/v1\/link\|)+$/.test(order + '|') && relayPairState.pair === null;
    } finally {
      names.forEach(n => { if (real[n] === undefined) delete window[n]; else window[n] = real[n]; });
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.assign(relay, saved);
    }
  }));  // (Stability) A mail check that fails is not tried again at every look: 30 s, then twice as long up to 10 minutes
  // (plus up to a quarter); "Check now" does not wait; one that works starts afresh. Also when the helper call fails.
  T('social relay stability: a failed mail check waits 30 s, then 60 s, up to 10 minutes (plus up to a quarter) before the next look tries again; "Check now" does not wait; one that works starts afresh; the card says when the next try is', () => onePage(async () => {
    const realHelper = window.relayHelper, realOwners = window.relayFeedOwners, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social;
    const saved = Object.assign({}, relay), realActive = window.PantheonActive;
    let mode = 'down', syncs = 0;
    window.PantheonActive = { every: () => ({ stop() {} }), state: () => 'active' };
    window.relayFeedOwners = async () => [];
    window.relayHelper = async (path, value) => {
      if (path === '/api/social/relay/sync') { syncs++; if (mode === 'throw') throw new Error('HTTP 500'); return mode === 'up' ? { ok: true, sent: 0, added: 0, problem: '' } : { ok: false, problem: 'the relay could not be reached' }; }
      if (path === '/api/social/relay/live') return { state: 'off' };
      if (path === '/api/social/relay') return { url: URL, session: true, sessionExp: Date.now() + 3600000, mail: { lastSync: mode === 'up' ? Date.now() : 0, notices: [] } };
      return {};
    };
    try {
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} };
      Object.assign(relay, { session: true, poll: 1, load: 0.1, lastSync: 0, retryAt: 0, retryWait: 0, live: null, liveSeen: null, timer: { stop() {} }, syncing: false });
      const t0 = Date.now();
      await relayTick();
      const first = syncs === 1 && relay.retryWait === 30000 && relay.retryAt >= t0 + 30000 && relay.retryAt <= Date.now() + 37500;
      await relayTick(); await relayTick();
      const held = syncs === 1 && /next try/.test(relayMailText());
      relay.retryAt = 0; await relayTick();
      const second = syncs === 2 && relay.retryWait === 60000;
      relay.retryAt = 0; relay.retryWait = 9 * 60000; mode = 'throw'; await relayTick();
      const capped = syncs === 3 && relay.retryWait === 10 * 60000 && relay.retryAt <= Date.now() + 750000;
      mode = 'down'; await relaySync(true);
      const manual = syncs === 4;
      mode = 'up'; await relaySync(true);
      const fresh = syncs === 5 && relay.retryAt === 0 && relay.retryWait === 0 && !/next try/.test(relayMailText());
      return first && held && second && capped && manual && fresh;
    } finally {
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      window.relayHelper = realHelper;
      if (realOwners === undefined) delete window.relayFeedOwners; else window.relayFeedOwners = realOwners;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.keys(relay).forEach(k => { if (!(k in saved)) delete relay[k]; });
      Object.assign(relay, saved);
    }
  }));  // (Stability) A share that fails (a 429 on /v1/acl, a relay that is down) waits like a failed check and the mail check
  // still runs in the same look.
  T('social relay stability: a failed auto-share waits 30 s, then longer, and the mail check still runs in the same look; a share that works starts afresh', () => onePage(async () => {
    const realHelper = window.relayHelper, realShare = window.relayShare, realOwners = window.relayFeedOwners, hadInv = Object.prototype.hasOwnProperty.call(window, 'accountInventory'), realInv = window.accountInventory;
    const hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social, saved = Object.assign({}, relay), realActive = window.PantheonActive;
    let shares = 0, syncs = 0, shareOk = false;
    window.PantheonActive = { every: () => ({ stop() {} }), state: () => 'active' };
    window.relayFeedOwners = async () => [];
    window.accountInventory = { madeUp: true };
    window.relayShare = async () => { shares++; if (!shareOk) throw new Error('Over the limit for acl. Try again tomorrow.'); social.me.relay.lastShare = Date.now(); return { parts: 0 }; };
    window.relayHelper = async path => {
      if (path === '/api/social/relay/sync') { syncs++; return { ok: true, sent: 0, added: 0, problem: '' }; }
      if (path === '/api/social/relay/live') return { state: 'off' };
      if (path === '/api/social/relay') return { url: URL, session: true, sessionExp: Date.now() + 3600000, mail: { lastSync: 0, notices: [] } };
      return {};
    };
    try {
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL, autoShare: true, lastShare: 0 } }, vault: { dl: { id: 'x' } }, ring: {} };
      Object.assign(relay, { session: true, poll: 1, load: 0.1, lastSync: 0, retryAt: 0, retryWait: 0, shareRetryAt: 0, shareRetryWait: 0, live: null, liveSeen: null, timer: { stop() {} }, syncing: false });
      await relayTick();
      const first = shares === 1 && syncs === 1 && relay.shareRetryWait === 30000 && relay.shareRetryAt > Date.now() && /Sharing did not finish \(Over the limit/.test(relayMailText());
      relay.lastSync = 0; await relayTick();
      const held = shares === 1 && syncs === 2;
      relay.shareRetryAt = 0; relay.lastSync = 0; await relayTick();
      const second = shares === 2 && syncs === 3 && relay.shareRetryWait === 60000;
      relay.shareRetryAt = 0; shareOk = true; await relayTick();
      const fresh = shares === 3 && relay.shareRetryAt === 0 && relay.shareRetryWait === 0 && !/Sharing did not finish/.test(relayMailText());
      return first && held && second && fresh;
    } finally {
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      window.relayHelper = realHelper; window.relayShare = realShare;
      if (realOwners === undefined) delete window.relayFeedOwners; else window.relayFeedOwners = realOwners;
      if (hadInv) window.accountInventory = realInv; else delete window.accountInventory;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.keys(relay).forEach(k => { if (!(k in saved)) delete relay[k]; });
      Object.assign(relay, saved);
    }
  }));  // (Stability) Pairing within the relay's limit per network (60 a day): the new PC's looks grow (about 22 in 10 minutes,
  // then 8 for the keys), a refusal (429) ends the link at once; the old PC stops after 3 failures in a row.
  T('social relay stability: linking stays within the relay\'s limit (about 22 looks in 10 minutes, 8 for the keys), a 429 ends the new PC\'s link at once, and the old PC stops after 3 failures in a row (one that works in between starts the count afresh)', () => onePage(async () => {
    const realHelper = window.relayHelper, realCall = window.relayCall, savedPair = JSON.parse(JSON.stringify(RELAY_PAIR));
    let looks = 0;
    for (let ms = 0, i = 0; ms < R.LINK_MS; i++) { ms += relayPairWait(RELAY_PAIR.looks, i); if (ms < R.LINK_MS) looks++; }
    const budget = looks <= 25 && looks + 1 + RELAY_PAIR.keys.length <= 34;
    let gets = 0, answer = { ok: false, status: 429, body: { error: 'limit' } };
    window.relayHelper = async (path, value) => { if (path === '/api/social/relay' && value && value.link) { gets++; return answer; } return {}; };
    try {
      RELAY_PAIR.keys = [1, 1, 1, 1, 1, 1, 1, 1]; RELAY_PAIR.old = [1];
      const offer = await R.linkOffer(Date.now()), pair = { role: 'new', offer, boxId: await R.linkBoxId(offer.secret), step: 'waiting', dropped: false };
      relayPairState.pair = pair;
      let stop = null; try { await relayPairNewLook(pair); } catch (e) { stop = e; }
      const refused = gets === 1 && stop && stop.stop === true && /too often/.test(stop.message) && pair.dropped && relayPairState.pair === null;
      // The key looks: 8 at most, then the link ends; a 429 among them ends it at once.
      const oldEph = await S.newKeyPair('X25519');
      const p2 = { role: 'new', offer, boxId: pair.boxId, hello: { dev: offer.dev.pub, eph: b(oldEph.pub) }, dropped: false };
      gets = 0; answer = { ok: true, status: 200, body: { msgs: [] } };
      let late = null; try { await relayPairNewAnswer(p2, true); } catch (e) { late = e; }
      const keyLooks = gets === 9 && late && /did not come/.test(late.message);
      const p3 = { role: 'new', offer, boxId: pair.boxId, hello: p2.hello, dropped: false };
      gets = 0; let n = 0; window.relayHelper = async (path, value) => { if (value && value.link) { gets++; n++; return n === 1 ? { ok: true, status: 200, body: {} } : n === 3 ? { ok: false, status: 429 } : { ok: true, status: 200, body: { msgs: [] } }; } return {}; };
      let keyStop = null; try { await relayPairNewAnswer(p3, true); } catch (e) { keyStop = e; }
      const keyRefused = gets === 3 && keyStop && keyStop.stop === true;
      // The old PC: fail, work, fail, fail, fail -> stops on the fifth look.
      let calls = 0; const pattern = [false, true, false, false, false, false];
      window.relayCall = async () => { const ok = pattern[calls++]; return ok ? { ok: true, status: 200, body: { msgs: [] } } : { ok: false, status: 0, problem: 'the relay could not be reached', body: null }; };
      const p4 = { role: 'old', link: { made: Date.now() }, boxId: pair.boxId, dropped: false };
      relayPairState.pair = p4;
      let oldStop = null; try { await relayPairOldAnswer(p4, true, 'Laptop'); } catch (e) { oldStop = e; }
      const oldStops = calls === 5 && oldStop && /did not answer/.test(oldStop.message) && /Nothing was linked/.test(oldStop.message) && p4.dropped;
      return budget && refused && keyLooks && keyRefused && oldStops;
    } finally {
      window.relayHelper = realHelper; window.relayCall = realCall;
      Object.assign(RELAY_PAIR, savedPair); relayPairState.pair = null;
    }
  }));  // (Stability) The helper runs the check in the background: the page starts it and asks until it is done, stops asking
  // when the relay is turned off, and gives up after its limit.
  T('social relay stability: the page starts the background mail check and asks until it is done; it stops asking when the relay is turned off, and gives up after its limit', () => onePage(async () => {
    const realHelper = window.relayHelper, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social, savedAsk = Object.assign({}, RELAY_SYNC_ASK);
    const asked = []; let left = 2;
    window.relayHelper = async (path, value) => {
      asked.push((value === undefined ? 'GET ' : 'POST ') + path);
      return left-- > 0 ? { state: 'running', ok: false } : { state: 'done', ok: true, sent: 1, problem: '' };
    };
    try {
      RELAY_SYNC_ASK.ms = 1;
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} };
      const r = await relaySyncRun({ feeds: [] });
      const done = r.ok && r.sent === 1 && asked.join('|') === 'POST /api/social/relay/sync|GET /api/social/relay/sync|GET /api/social/relay/sync';
      left = 1000; asked.length = 0; window.social.me.relay.on = false;
      const off = await relaySyncRun({ feeds: [] });
      const stopped = !off.ok && /turned off/.test(off.problem) && asked.length === 1;
      window.social.me.relay.on = true; RELAY_SYNC_ASK.giveUpMs = 20; asked.length = 0;
      const late = await relaySyncRun({ feeds: [] });
      const gaveUp = !late.ok && /too long/.test(late.problem) && asked.length > 1;
      left = 0; window.relayHelper = async () => ({ state: 'idle', ok: false });
      const lost = await relaySyncRun({ feeds: [] });
      return done && stopped && gaveUp && !lost.ok && /without a summary/.test(lost.problem);
    } finally {
      window.relayHelper = realHelper; Object.assign(RELAY_SYNC_ASK, savedAsk);
      if (hadSocial) window.social = realSocial; else delete window.social;
    }
  }));
  // (Fault pass, 2026-12-20) A relay that is busy or broken in front (a 429 or 5xx with no words of its own) is said in
  // plain words; the relay's own words and the helper's come first, as before.
  T('social relay fault pass: a 429 or 5xx with no words of its own is said plainly; the relay\'s own words and the helper\'s are kept', () =>
    /busy right now/.test(relayError({ status: 429, body: null })) && /having trouble \(it answered 502\)/.test(relayError({ status: 502, body: null }))
    && relayError({ status: 429, body: { error: 'limit', message: 'Over the limit for send. Try again tomorrow.' } }) === 'Over the limit for send. Try again tomorrow.'
    && relayError({ status: 0, problem: 'the relay did not answer in time' }) === 'The relay did not answer in time.'
    && /may have moved/.test(relayError({ status: 308, body: null }))
    && relayError({ status: 404, body: null }) === 'The relay answered 404.' && relayError(null) === 'The relay answered nothing.');
  // (Fault pass) A call still under way in the helper is answered { pending, id }: the page asks again until it is done.
  T('social relay fault pass: a relay call answered { pending, id } is asked for again until it is done, then read as any answer', () => onePage(async () => {
    const realFetch = window.fetch, hadToken = Object.prototype.hasOwnProperty.call(window, 'TOKEN'), realToken = window.TOKEN;
    const asked = []; let left = 2;
    window.TOKEN = 'test';
    window.fetch = async (path, init) => {
      asked.push(((init && init.method) || 'GET') + ' ' + path);
      const body = path === '/api/social/relay' ? { pending: true, id: '7' } : left-- > 0 ? { pending: true, id: '7' } : { ok: true, status: 200, body: { fp: 'ab' }, load: null, poll: null };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
      const r = await relayHelper('/api/social/relay', { method: 'GET', path: '/v1/me', body: '', session: true });
      return r.ok && r.body.fp === 'ab' && asked.join('|') === 'POST /api/social/relay|GET /api/social/relay/call?id=7|GET /api/social/relay/call?id=7|GET /api/social/relay/call?id=7';
    } finally { window.fetch = realFetch; if (hadToken) window.TOKEN = realToken; else delete window.TOKEN; }
  }));
  // (Fault pass) After a mail check that failed, the blocks and the name listing are not sent: the relay is not called
  // again until the next check is due. After one that worked they are.
  T('social relay fault pass: after a failed mail check the blocks, the name listing and checks asked for by a publish wait for the next check ("Check now" does not); after one that works they go', () => onePage(async () => {
    const realHelper = window.relayHelper, realOwners = window.relayFeedOwners, realRefuse = window.requestsRefuseSync, realName = window.relayNameSync, realActive = window.PantheonActive;
    const hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social, saved = Object.assign({}, relay);
    let mode = 'down', extra = 0;
    window.PantheonActive = { every: () => ({ stop() {} }), state: () => 'active' };
    window.relayFeedOwners = async () => [];
    window.requestsRefuseSync = async () => { extra++; return { sent: false }; };
    window.relayNameSync = async () => { extra++; return { sent: false }; };
    window.relayHelper = async path => {
      if (path === '/api/social/relay/sync') return mode === 'up' ? { state: 'done', ok: true, sent: 0, added: 0, problem: '' } : { state: 'done', ok: false, problem: 'the relay answered 503' };
      if (path === '/api/social/relay') return { url: URL, session: true, sessionExp: Date.now() + 3600000, mail: { lastSync: 0, notices: [] } };
      return {};
    };
    try {
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} };
      Object.assign(relay, { session: true, retryAt: 0, retryWait: 0, live: null, timer: { stop() {} }, syncing: false });
      let syncs = 0; const counted = window.relayHelper;
      window.relayHelper = async (path, v) => { if (path === '/api/social/relay/sync') syncs++; return counted(path, v); };
      await relaySync(false);
      const held = extra === 0 && relay.retryWait === 30000 && syncs === 1;
      // During the wait, a check asked for by a publish waits too; "Check now" does not.
      mode = 'up'; await relaySync(false);
      const waited = syncs === 1 && extra === 0;
      await relaySync(true);
      return held && waited && syncs === 2 && extra === 2 && relay.retryWait === 0;
    } finally {
      window.relayHelper = realHelper; window.relayFeedOwners = realOwners;
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      if (realRefuse === undefined) delete window.requestsRefuseSync; else window.requestsRefuseSync = realRefuse;
      if (realName === undefined) delete window.relayNameSync; else window.relayNameSync = realName;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.keys(relay).forEach(k => { if (!(k in saved)) delete relay[k]; });
      Object.assign(relay, saved);
    }
  }));
  // (Fault pass) A relay that moves while connected: the hourly read of its info sees it, no mail check goes to it, and
  // the mail line says where it went.
  T('social relay fault pass: a relay that moved is seen at the hourly read of its info; no mail check goes to it and the mail line says where', () => onePage(async () => {
    const realHelper = window.relayHelper, realActive = window.PantheonActive, hadSocial = Object.prototype.hasOwnProperty.call(window, 'social'), realSocial = window.social, saved = Object.assign({}, relay);
    const asked = [];
    window.PantheonActive = { every: () => ({ stop() {} }), state: () => 'active' };
    window.relayHelper = async path => {
      asked.push(path);
      if (path === '/api/social/relay/info') return { ok: true, url: URL, info: { name: 'R', api: 1, host: 'relay.pantheon-labs-hq.com', load: 0.1, poll: 5, moved: 'https://relay-new.example' } };
      if (path === '/api/social/relay/live') return { state: 'off' };
      return { state: 'done', ok: true };
    };
    try {
      window.social = { me: { age18: { at: 1 }, relay: { on: true, url: URL } }, vault: { dl: { id: 'x' } }, ring: {} };
      Object.assign(relay, { session: true, poll: 1, load: 0.1, lastSync: 0, retryAt: 0, retryWait: 0, live: null, liveSeen: null, timer: { stop() {} }, syncing: false, info: { ok: true, load: 0.1, pollMinutes: 1 }, infoAt: Date.now() - 61 * 60000 });
      await relayTick();
      return asked.includes('/api/social/relay/info') && !asked.includes('/api/social/relay/sync') && /moved to https:\/\/relay-new\.example/.test(relayMailText());
    } finally {
      window.relayHelper = realHelper;
      if (realActive === undefined) delete window.PantheonActive; else window.PantheonActive = realActive;
      if (hadSocial) window.social = realSocial; else delete window.social;
      Object.keys(relay).forEach(k => { if (!(k in saved)) delete relay[k]; });
      Object.assign(relay, saved);
    }
  }));

  T('relay info: the terms and privacy pages (https only), their version and date; the standing in words', () => {
    const base = { api: 1, host: 'relay.test' };
    const on = R.readInfo(Object.assign({ terms: 'https://relay.test/terms', privacy: 'https://relay.test/privacy', termsVersion: 1, termsDate: '2027-01-05' }, base));
    const off = R.readInfo(Object.assign({ terms: null, privacy: 'http://relay.test/privacy', termsVersion: 0, termsDate: 'soon' }, base));
    const js = R.readInfo(Object.assign({ terms: 'javascript:alert(1)' }, base));
    const until = Date.UTC(2027, 0, 12);
    return on.terms === 'https://relay.test/terms' && on.privacy === 'https://relay.test/privacy' && on.termsVersion === 1 && on.termsDate === '2027-01-05'
      && off.terms === null && off.privacy === null && off.termsVersion === null && off.termsDate === null && js.terms === null
      && R.standingText({ standing: 'good' }) === 'Your standing on the relay: good.'
      && /limited until .*Filtered/.test(R.standingText({ standing: 'limited', standingUntil: until })) && /banned for good/.test(R.standingText({ standing: 'banned' }))
      && /warned until/.test(R.standingText({ standing: 'warned', standingUntil: until })) && R.standingText({}) === null;
  });
})(window.PantheonTest);
