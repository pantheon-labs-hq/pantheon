// Pantheon engine: talking to a Pantheon relay (social step 2, piece 1: connect). Asked by the owner on 2026-12-20:
// "start the Pantheon client side of the relay". The relay is pantheon-labs-hq/pantheon-relay; its API is in the
// planning notes, 20-relay.md, "For Pantheon".
//
// What it does: works out the bytes a device signs for one relay call (X-Pnth-Auth) and the header itself, the same
// for the owner's admin key (X-Pnth-Admin), reads the relay's /v1/info, and checks the relay's transparency log: each
// entry's hash chain and the head's signature under the relay's log key. Pure: no file or network access; signing
// and hashing go through PantheonSocialCrypto (WebCrypto).
// What it refuses: a relay address that is not https (or http on this PC, for tests), a log that does not extend the
// head held, a head whose signature does not check.
'use strict';

(function (global) {
  const E = global.PantheonEnvelope, X = global.PantheonSocialCrypto, C = global.PantheonSocialCodes;
  const { utf8, concat, lp } = E;
  const num = n => utf8(String(n));
  const b64 = C.b64u, unb64 = v => E.bytesOf(v);
  const SKEW_MS = 5 * 60 * 1000;
  const DEFAULT_URL = 'https://relay.pantheon-labs-hq.com';

  // The relay's address, cleaned: https, or http only for this PC (a test relay). Returns '' when unusable.
  function cleanUrl(text) {
    let u;
    try { u = new URL(String(text || '').trim()); } catch (e) { return ''; }
    const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return '';
    if (u.username || u.password || (u.pathname && u.pathname !== '/') || u.search || u.hash) return '';
    return u.origin;
  }
  const hostOf = url => new URL(url).host.toLowerCase();

  // "PNAUTH1" (or "PNADM1") + LP(METHOD) + LP(path+query) + LP(ms) + LP(nonce) + LP(SHA-256(body)) + LP(host) + LP of
  // each key (fp and device pub, or the admin pub), as the relay's src/auth.ts builds them.
  async function authBytes(domain, method, pathq, ms, nonce, body, host, who) {
    const bodyBytes = typeof body === 'string' ? utf8(body) : (body || new Uint8Array(0));
    return concat(utf8(domain), lp(utf8(String(method).toUpperCase())), lp(utf8(pathq)), lp(num(ms)), lp(nonce), lp(await X.sha256(bodyBytes)),
      lp(utf8(String(host).toLowerCase())), ...who.map(lp));
  }
  const newNonce = () => { const n = new Uint8Array(16); (global.crypto || globalThis.crypto).getRandomValues(n); return n; };

  // The X-Pnth-Auth header for one call. o: { method, path (with query), body, url (the relay), recPub (b64u: the
  // identity's recovery key), devPub (b64u), devPriv (CryptoKey or pkcs8), now, nonce (tests) }.
  async function deviceHeader(o) {
    const fp = await X.fingerprint(o.recPub), dev = unb64(o.devPub), nonce = o.nonce || newNonce(), ms = Math.round(o.now);
    const signed = await authBytes('PNAUTH1', o.method, o.path, ms, nonce, o.body, hostOf(o.url), [fp, dev]);
    return ['1', b64(fp), o.devPub, String(ms), b64(nonce), b64(await X.sign(o.devPriv, signed))].join('.');
  }
  // The X-Pnth-Admin header (the Moderation tab, later): o as above with adminPub / adminPriv.
  async function adminHeader(o) {
    const nonce = o.nonce || newNonce(), ms = Math.round(o.now);
    const signed = await authBytes('PNADM1', o.method, o.path, ms, nonce, o.body, hostOf(o.url), [unb64(o.adminPub)]);
    return ['1', o.adminPub, String(ms), b64(nonce), b64(await X.sign(o.adminPriv, signed))].join('.');
  }

  // The calls the relay wants a device signature on (the rest take the session).
  const DEVICE_SIGNED = ['/v1/session', '/v1/devices', '/v1/card', '/v1/name', '/v1/forget'];
  const needsDevice = (method, path) => String(method).toUpperCase() === 'POST' && DEVICE_SIGNED.includes(String(path).split('?')[0]);

  // /v1/info, checked: { ok, name, api, host, load, pollMinutes, logKey, moved, public, admins, limits } or { ok:false }.
  function readInfo(o) {
    if (!o || typeof o !== 'object' || o.api !== 1 || typeof o.host !== 'string') return { ok: false, error: 'not a Pantheon relay (or a version this Pantheon does not speak)' };
    const moved = o.moved ? cleanUrl(o.moved) : '';
    return {
      ok: true, name: String(o.name || 'Pantheon relay').slice(0, 60), relay: String(o.relay || ''), api: 1, host: o.host.toLowerCase(),
      speaks: Array.isArray(o.speaks) ? o.speaks.map(String) : [], load: Number(o.load) || 0, pollMinutes: Number.isFinite(o.pollMinutes) ? o.pollMinutes : 5,
      logKey: typeof o.logKey === 'string' ? o.logKey : null, moved: moved || null, public: o.public === true,
      admins: Array.isArray(o.admins) ? o.admins.map(String) : [], contact: typeof o.contact === 'string' ? o.contact : '',
      // (Moderation, 2026-12-22) The relay's terms and privacy pages, once published: https addresses only.
      terms: pageUrl(o.terms), privacy: pageUrl(o.privacy), termsVersion: Number.isSafeInteger(o.termsVersion) && o.termsVersion > 0 ? o.termsVersion : null,
      termsDate: typeof o.termsDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.termsDate) ? o.termsDate : null,
      posts: pageUrl(o.postsPage),   // (2026-12-27) the page for posts in a browser (posts-browser.js); null: the relay has none
      publicPosts: o.publicPosts === true,   // public posts (public-posts.js) are open
      limits: o.limits && typeof o.limits === 'object' ? o.limits : {}
    };
  }

  const pageUrl = v => { if (typeof v !== 'string') return null; try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch (e) { return null; } };

  // (Moderation, 2026-12-22) The identity's standing on the relay (GET /v1/me: standing, standingUntil), in words.
  function standingText(me) {
    const s = me && me.standing, until = Number(me && me.standingUntil) > 0 ? global.PantheonFormat.when(Number(me.standingUntil)) : '';
    if (s === 'good') return 'Your standing on the relay: good.';
    if (s === 'warned') return 'Your standing on the relay: warned' + (until ? ' until ' + until : '') + '. Nothing is limited; the moderator\'s notice is under "From the relay".';
    if (s === 'limited') return 'Your standing on the relay: limited' + (until ? ' until ' + until : '') + '. Your friend requests wait in the "Filtered" list of the players you send them to.';
    if (s === 'banned') return 'Your standing on the relay: banned' + (until ? ' until ' + until : ' for good') + '. This identity cannot send, share or be found by name.';
    return null;
  }

  // ---- the transparency log ----
  // entry hash = SHA-256("PNLOG1" + LP(n) + LP(prev hash's 32 bytes) + LP(kind) + LP(entry JSON text) + LP(rt)), as the
  // relay's src/klog.ts; the first entry's prev is 64 zeros. Hashes travel as hex.
  const ZERO = '0'.repeat(64);
  async function entryHash(n, prev, kind, entry, rt) {
    return X.hex(await X.sha256(concat(utf8('PNLOG1'), lp(num(n)), lp(X.fromHex(prev)), lp(utf8(kind)), lp(utf8(entry)), lp(num(rt)))));
  }
  const headBytes = (n, hash, rt) => concat(utf8('PNHEAD1'), lp(num(n)), lp(X.fromHex(hash)), lp(num(rt)));
  async function checkHead(head, logKey) {
    if (!head || !Number.isSafeInteger(head.n) || typeof head.hash !== 'string' || typeof head.sig !== 'string' || !logKey) return false;
    return X.verify(logKey, headBytes(head.n, head.hash, head.rt), unb64(head.sig));
  }
  // New entries checked against the head held: they must follow it one by one (n, prev) and end at the new head,
  // whose signature must check. held: { n, hash } or null (nothing held yet: the chain starts at n = 1, prev ZERO).
  // Returns { ok, head } or { ok:false, error }.
  async function extend(held, entries, head, logKey) {
    if (!(await checkHead(head, logKey))) return { ok: false, error: 'the relay\'s log head is not signed by its log key' };
    let n = held ? held.n : 0, prev = held ? held.hash : ZERO;
    if (held && head.n < held.n) return { ok: false, error: 'the relay\'s log went back' };
    for (const e of entries || []) {
      if (e.n !== n + 1 || e.prev !== prev) return { ok: false, error: 'the relay\'s log has a gap or a changed entry' };
      const text = typeof e.entry === 'string' ? e.entry : JSON.stringify(e.entry);
      if (await entryHash(e.n, e.prev, e.kind, text, e.rt) !== e.hash) return { ok: false, error: 'a log entry does not match its hash' };
      n = e.n; prev = e.hash;
    }
    if (n !== head.n || prev !== head.hash) return { ok: false, error: 'the relay\'s log does not end at its signed head' };
    return { ok: true, head: { n: head.n, hash: head.hash, rt: head.rt } };
  }
  // The log entry the relay writes for one of this identity's cards or lists: { f, h } (both hex).
  async function ownEntry(recPub, jsonText) {
    return { f: X.hex(await X.sha256(await X.fingerprint(recPub))), h: X.hex(await X.sha256(utf8(jsonText))) };
  }

  // (piece 2, mail) How long to wait before the next mail check, in ms; 0 = only when the player asks ("Check now").
  // The relay's X-Pnth-Poll (minutes) when it sent one, else its load: under 0.5 every 5 minutes, then 15, 60, and from
  // 0.9 only on demand (20-relay.md, "Rate limits"). Never under a minute.
  function pollDelayMs(poll, load) {
    let m = Number(poll);
    if (poll === null || poll === undefined || poll === '' || !Number.isFinite(m) || m < 0) {
      const l = Number(load);
      m = !Number.isFinite(l) || l < 0.5 ? 5 : l < 0.7 ? 15 : l < 0.9 ? 60 : 0;
    }
    if (m === 0) return 0;
    return Math.max(1, Math.min(m, 24 * 60)) * 60000;
  }
  // A notice the relay put in this mailbox ({ k, d, rt }), in words for the You tab; null for one this Pantheon does
  // not know.
  function noticeText(n) {
    if (!n || typeof n !== 'object' || !n.d || typeof n.d !== 'object') return null;
    const d = n.d, count = v => Array.isArray(v) ? v.length : 0;
    if (n.k === 'device.notice') {
      const added = count(d.added), removed = count(d.removed);
      const F = global.PantheonFormat;
      const what = [added ? F.plural(added, 'PC') + ' added' : '', removed ? F.plural(removed, 'PC') + ' removed' : ''].filter(Boolean).join(', ') || 'no change';
      const cool = Number(d.coolUntil) > 0 ? ' Changes signed by a PC are paused until ' + global.PantheonFormat.when(Number(d.coolUntil)) + '.' : '';
      return 'Your device list changed (' + what + ', signed by ' + (d.by === 'recovery' ? 'your recovery key' : 'one of your PCs') + '). If this was not you, restore from your kit.' + cool;
    }
    if (n.k === 'mod.notice') {
      const until = Number(d.until) > 0 ? ' until ' + global.PantheonFormat.when(Number(d.until)) : '';
      return 'A moderator ' + ({ warn: 'warned this identity', limit: 'limited this identity', ban: 'banned this identity', unban: 'lifted a ban on this identity', unlimit: 'lifted a limit on this identity', remove: 'removed a public post of yours' }[d.what] || 'acted on this identity') + until + '.'
        + (d.reason ? ' Reason: ' + String(d.reason).slice(0, 200) + '.' : '') + (d.notice ? ' ' + String(d.notice).slice(0, 600) : '') + (d.appeal ? ' To appeal: ' + String(d.appeal).slice(0, 200) + '.' : '');
    }
    return null;
  }

  // ---- (Piece 5) Linking a second PC, asked by the owner on 2026-12-20 (planning 20-relay.md, "Guided second-PC
  // linking"). The new PC makes a 32-byte secret S, a device key and a one-time X25519 key, and shows them as a short
  // link ("PNLK1.<S>.<device key>.<one-time key>.<made, base 36>", and the same as a QR picture). The relay's pairing box
  // is SHA-256(S)'s first 16 bytes; the box is read and written by showing S, and gone after 10 minutes. Both PCs show
  // the same 6-digit code, worked out from S and both PCs' keys, and the player confirms it on both: a link made by
  // someone else gives a code the player's own new PC does not show. The keys go across sealed (AES-GCM from X25519
  // between the two one-time keys, with S as salt), in pieces of at most 7,000 characters (the box holds 8 messages of
  // 8 KB). Pure: no file or network access. Refused: a link that is not in this shape, made over 10 minutes ago (or more
  // than a minute ahead), sealed pieces that are missing or do not open.
  const LINK_PREFIX = 'PNLK1', LINK_MS = 10 * 60 * 1000, LINK_PIECE = 7000, LINK_PIECES = 6;
  const subtle = () => (global.crypto || globalThis.crypto).subtle;
  const rand = n => { const b = new Uint8Array(n); (global.crypto || globalThis.crypto).getRandomValues(b); return b; };
  async function linkOffer(now) {
    const dev = await X.newKeyPair('Ed25519'), eph = await X.newKeyPair('X25519'), secret = rand(32), made = Math.round(now);
    const text = [LINK_PREFIX, b64(secret), b64(dev.pub), b64(eph.pub), made.toString(36)].join('.');
    return { secret, dev: { pkcs8: b64(dev.pkcs8), pub: b64(dev.pub) }, eph: { pkcs8: b64(eph.pkcs8), pub: b64(eph.pub) }, made, text };
  }
  // A pasted link (anywhere in the text): { ok, secret (bytes), dev, eph, made } or { ok:false, error }.
  function readLink(text, now) {
    const m = /PNLK1\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})\.([0-9a-z]{1,12})(?![A-Za-z0-9_.-])/.exec(String(text || ''));
    if (!m) return { ok: false, error: 'This is not a Pantheon link for a new PC (it starts PNLK1).' };
    const secret = C.fromB64u(m[1]), made = parseInt(m[4], 36);
    if (!secret || secret.length !== 32 || !C.fromB64u(m[2]) || !C.fromB64u(m[3])) return { ok: false, error: 'This link for a new PC is damaged.' };
    if (!(made <= now + 60000)) return { ok: false, error: 'This link for a new PC is dated in the future: check both PCs\' clocks.' };
    if (now - made > LINK_MS) return { ok: false, error: 'This link for a new PC is more than 10 minutes old. Make a new one on the new PC.' };
    return { ok: true, secret, dev: m[2], eph: m[3], made };
  }
  async function linkBoxId(secret) { return b64((await X.sha256(secret)).slice(0, 16)); }
  // The 6-digit code both screens show: SHA-256("PNLINK1/code" + LP(S) + LP of the new PC's device and one-time keys and
  // the old PC's), its first 4 bytes as a number, the last 6 digits.
  async function linkCode(secret, newDev, newEph, oldDev, oldEph) {
    const h = await X.sha256(concat(utf8('PNLINK1/code'), lp(secret), ...[newDev, newEph, oldDev, oldEph].map(k => lp(unb64(k)))));
    const n = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
    return String(n % 1000000).padStart(6, '0');
  }
  async function linkKey(myEphPkcs8, theirEphPub, secret) {
    const shared = await X.dh(myEphPkcs8, theirEphPub);
    const base = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: secret, info: utf8('PNLINK1/keys') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // A value sealed for the other PC: the box's messages (JSON text each), { k:'keys', i, n, iv, ct } in order.
  async function linkSeal(key, value) {
    const iv = rand(12), ct = b64(new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(value)))));
    const n = Math.ceil(ct.length / LINK_PIECE);
    if (n > LINK_PIECES) throw new Error('Too much to send this way (' + n + ' pieces; the box takes ' + LINK_PIECES + '). Use your recovery kit on the new PC instead.');
    const out = [];
    for (let i = 0; i < n; i++) out.push(JSON.stringify({ k: 'keys', i, n, iv: b64(iv), ct: ct.slice(i * LINK_PIECE, (i + 1) * LINK_PIECE) }));
    return out;
  }
  // The value back from the box's messages (texts or parsed), or null while pieces are still missing. Throws when the
  // pieces do not open.
  async function linkOpen(key, msgs) {
    const parts = (msgs || []).map(m => { try { return typeof m === 'string' ? JSON.parse(m) : m; } catch (e) { return null; } }).filter(p => p && p.k === 'keys');
    if (!parts.length) return null;
    const n = parts[0].n, iv = parts[0].iv;
    if (!(n >= 1 && n <= LINK_PIECES) || parts.some(p => p.n !== n || p.iv !== iv)) throw new Error('The keys from the other PC are damaged.');
    const byI = new Map(parts.map(p => [p.i, p.ct]));
    for (let i = 0; i < n; i++) if (typeof byI.get(i) !== 'string') return null;
    let plain;
    try { plain = await subtle().decrypt({ name: 'AES-GCM', iv: C.fromB64u(iv) }, key, C.fromB64u(Array.from({ length: n }, (_, i) => byI.get(i)).join(''))); }
    catch (e) { throw new Error('The keys from the other PC do not open: the link was not this one.'); }
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const api = { SKEW_MS, DEFAULT_URL, DEVICE_SIGNED, cleanUrl, hostOf, authBytes, deviceHeader, adminHeader, needsDevice, readInfo, entryHash, headBytes, checkHead, extend, ownEntry, pollDelayMs, noticeText, standingText,
    LINK_MS, linkOffer, readLink, linkBoxId, linkCode, linkKey, linkSeal, linkOpen };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRelay = api;
})(typeof window !== 'undefined' ? window : globalThis);
