// The Friends and Help soak's stand-in for the helper (tests/soak/run-social-soak.node.js). Loaded first, in a copy of
// app/index.html the driver writes: it reads the made-up social state the fixture holds (make-social-fixture.node.js:
// a player and 50 made-up friends, 10 groups, their presence and help parts), answers the page's /api/ requests from
// it, and plays the friends' presence churn: every minute one or two friends seal a new presence (a hub, a mission or
// offline) with their own keys, in the slot of the one before, and the live link counts it, as the relay's would. It
// counts each /api/ request by route and each live timer, and keeps uncaught errors, for the driver to read through
// window.__soak. Nothing leaves the PC: any other address is refused.
'use strict';

(function () {
  const params = new URLSearchParams(location.search);
  const fixtureUrl = params.get('fixture');
  const CHURN_MS = Number(params.get('churnMs')) || 60000;
  const RELAY_URL = 'https://relay.soak.invalid';
  const read = href => { const x = new XMLHttpRequest(); x.open('GET', href, false); x.send(); return x.status === 0 || x.status === 200 ? x.responseText : null; };
  const F = JSON.parse(read(fixtureUrl));
  const realSetTimeout = window.setTimeout, realClearTimeout = window.clearTimeout, realSetInterval = window.setInterval, realClearInterval = window.clearInterval;

  // ---- what is counted ----
  const S = { requests: {}, requestsAll: 0, errors: [], churned: 0, paused: false, liveTimeouts: new Set(), liveIntervals: new Set(), timeoutsMade: 0, intervalsMade: 0, out: 0 };
  window.addEventListener('error', e => { if (S.errors.length < 50) S.errors.push(String((e.error && e.error.stack) || e.message || e).slice(0, 300)); });
  window.addEventListener('unhandledrejection', e => { if (S.errors.length < 50) S.errors.push('unhandled: ' + String((e.reason && (e.reason.stack || e.reason.message)) || e.reason).slice(0, 300)); });
  window.setTimeout = function (fn, ms, ...rest) {
    let id = null;
    const run = typeof fn === 'function' ? function () { S.liveTimeouts.delete(id); return fn.apply(this, arguments); } : fn;
    id = realSetTimeout(run, ms, ...rest); S.liveTimeouts.add(id); S.timeoutsMade++; return id;
  };
  window.clearTimeout = id => { S.liveTimeouts.delete(id); return realClearTimeout(id); };
  window.setInterval = function (fn, ms, ...rest) { const id = realSetInterval(fn, ms, ...rest); S.liveIntervals.add(id); S.intervalsMade++; return id; };
  window.clearInterval = id => { S.liveIntervals.delete(id); return realClearInterval(id); };

  // ---- the player's state, as the helper keeps it ----
  const me = Object.assign({}, F.player.me, { relay: Object.assign({}, F.player.me.relay, { on: true }) });
  const st = { vault: F.player.vault, me, contacts: F.player.contacts, seen: [], store: new Map(F.player.store.map(m => [m.id, m])) };
  for (const k of Object.keys(F.player.local || {})) { try { localStorage.setItem(k, F.player.local[k]); } catch (e) { } }
  const live = { link: 1, mail: 0, feeds: {} };

  const json = (value, status) => new Response(JSON.stringify(value), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  const missing = () => new Response('not here', { status: 404 });
  const bodyOf = init => { try { return init && init.body ? JSON.parse(init.body) : null; } catch (e) { return null; } };
  const relayAnswer = (status, body) => ({ ok: status >= 200 && status < 300, status, load: '0.1', poll: '5', etag: '', problem: '', body });
  function relayCall(c) {
    const p = String((c && c.path) || '');
    if (p === '/v1/session') return relayAnswer(200, { ok: true, exp: Date.now() + 86400000 });
    if (p === '/v1/me') return relayAnswer(200, { fp: '00', name: me.card && me.card.name, devices: 1 });
    if (p === '/v1/name') return relayAnswer(200, { listed: !!(c.body && JSON.parse(c.body).list) });
    if (p === '/v1/refuse') return relayAnswer(200, { refused: 0, requests: 'any' });
    return relayAnswer(200, { ok: true });
  }
  function answer(url, init) {
    const u = new URL(url, 'http://pantheon.local/'), p = u.pathname, q = u.searchParams, method = (init && init.method) || 'GET';
    S.requests[p] = (S.requests[p] || 0) + 1; S.requestsAll++;
    const body = method === 'POST' ? bodyOf(init) : null;
    switch (p) {
      case '/api/status': return json({ version: '0.0.0-soak', worldOk: false, gameBuild: null });
      case '/api/settings': return json({ settings: { theme: 'vitruvian', motion: 'off', icon: 'tile', fxRate: '15', fxPause: 'on', stageScale: 'zoom', layout: 'pages', locale: 'en-US' } });
      case '/api/gamedata': return json({ current: null, running: false, files: [], warnings: [] });
      case '/api/accounts': return json({ current: null, accounts: [] });
      case '/api/friends': return json({ friends: [] });
      case '/api/social/state': return json({ hasIdentity: true });
      case '/api/social/vault': if (method === 'POST') { st.vault = body; return json({ ok: true }); } return json({ vault: st.vault });
      case '/api/social/me': if (method === 'POST') { Object.assign(me, body); return json({ ok: true }); } return json(me);
      case '/api/social/contacts': if (method === 'POST') { st.contacts = body; return json({ ok: true }); } return json(st.contacts);
      case '/api/social/store': return json({ envelopes: [...st.store.values()].map(m => ({ id: m.id, sender: m.sender })) });
      case '/api/social/envelope': { const m = st.store.get(q.get('id')); return m ? json(m.json) : missing(); }
      case '/api/social/seen': if (method === 'POST') { st.seen = (body && body.ids) || []; return json({ ok: true }); } return json({ ids: st.seen });
      case '/api/social/drop': for (const id of (body && body.ids) || []) st.store.delete(id); return json({ ok: true });
      case '/api/social/out': S.out += Array.isArray(body) ? body.length : 0; return json({ ok: true });
      case '/api/social/linkswitch': return json({ on: false });
      case '/api/social/incoming': return json({ files: [] });
      case '/api/social/relay':
        if (method === 'POST') return json(relayCall(body));
        return json({ url: RELAY_URL, isDefault: true, session: true, sessionExp: Date.now() + 86400000, mail: { lastSync: S.lastSync || 0, notices: [] } });
      case '/api/social/relay/info': return json({ ok: true, url: RELAY_URL, info: { name: 'The soak relay', api: 1, load: 0.1, poll: 5, limits: {} } });
      case '/api/social/relay/address': return json({ ok: true, url: RELAY_URL });
      case '/api/social/relay/sync': {
        // A mail check: what came since the last one (the churn) is "added"; the store already holds it.
        const added = S.unread || 0; S.unread = 0; S.lastSync = Date.now();
        return json({ state: 'done', ok: true, sent: 0, added, waiting: 0, published: 0, feedParts: added, problem: '', lastSync: S.lastSync });
      }
      case '/api/social/relay/live': return json({ on: true, state: 'open', link: live.link, mail: live.mail, feeds: Object.assign({}, live.feeds), problem: '', retryAt: 0 });
      default: return missing();
    }
  }
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (/^https?:/i.test(url)) return Promise.reject(new TypeError('soak: no network'));
    if (String(url).startsWith('/api/')) return Promise.resolve(answer(url, init));
    return realFetch(url, init);   // the app's own files, from disk
  };

  // ---- presence churn: one or two friends a minute, sealed with their own keys ----
  const HUBS = ['Fortuna', 'Cetus', 'Necralisk', 'Zariman', 'Sanctum Anatomica'], NODES = ['Mot', 'Hydron', 'Hieracon', 'Lith', 'Kappa'];
  const rings = new Map();
  let turn = 0;
  async function churnOne(f) {
    const X = window.PantheonSocialCrypto, P = window.PantheonPresence;
    if (!X || !P || !f.presence) return;
    if (!rings.has(f.id)) rings.set(f.id, await X.keyring(f.vault));
    const rk = (rings.get(f.id).scopes[f.presence.sid] || []).find(e => e.epoch === f.presence.epoch);
    if (!rk) return;
    const now = Date.now(), r = turn++ % 7;
    const d = r === 6 ? { state: 'offline' } : r % 2 ? { state: 'mission', where: NODES[r % NODES.length], type: 'Survival' } : { state: 'hub', where: HUBS[r % HUBS.length] };
    const p = await X.packContent('presence', P.content(d, now));
    const env = await X.scopeSeal({ padded: p.padded, z: p.z, from: f.id, scopeId: f.presence.sid, epoch: f.presence.epoch, scopeKey: rk.key, sender: rk.sk, t: now, exp: now + P.EXP_MS, slot: f.presence.slot });
    for (const [id, m] of st.store) if (m.sender === f.folder && m.json.slot === f.presence.slot) st.store.delete(id);   // the slot's newer part replaces the older
    st.store.set(env.id, { id: env.id, sender: f.folder, json: env });
    live.feeds[f.fp] = (live.feeds[f.fp] || 0) + 1;
    S.unread = (S.unread || 0) + 1; S.churned++;
  }
  async function churn() {
    if (!S.paused) {
      const n = 1 + (turn % 2);
      for (let i = 0; i < n; i++) { try { await churnOne(F.friends[Math.floor(Math.random() * F.friends.length)]); } catch (e) { if (S.errors.length < 50) S.errors.push('churn: ' + String(e && e.message || e)); } }
    }
    realSetTimeout(churn, CHURN_MS);
  }
  realSetTimeout(churn, CHURN_MS);

  // ---- what the driver reads and does ----
  function openTab(label) {
    if (typeof show === 'function' && typeof current !== 'undefined' && current !== 'friends') show('friends');
    const b = [...document.querySelectorAll('[role="tab"]')].find(x => x.textContent.trim().startsWith(label));
    if (b) b.click();
    return !!b;
  }
  window.__soak = {
    fixture: { friends: F.friends.length, groups: (F.player.me.groups || []).length, stored: F.player.store.length },
    sample() {
      return {
        at: Date.now(), requests: Object.assign({}, S.requests), requestsAll: S.requestsAll, errors: S.errors.slice(), churned: S.churned, out: S.out,
        timeouts: S.liveTimeouts.size, intervals: S.liveIntervals.size, timeoutsMade: S.timeoutsMade, intervalsMade: S.intervalsMade,
        stored: st.store.size, seen: st.seen.length, page: typeof current !== 'undefined' ? current : '',
        tab: (document.querySelector('[role="tab"][aria-selected="true"]') || {}).textContent || '',
        friendsShown: document.querySelectorAll('.friends-list > li').length, socialState: typeof social !== 'undefined' ? social.state : ''
      };
    },
    openTab,
    pause(on) { S.paused = !!on; return S.paused; }
  };
})();
