// Pantheon engine: the signature of the relay's owner, and the tilesets the relay takes map tiles for. The relay's side:
// src/auth.ts (X-Pnth-Admin) and src/routes/tiles.ts. No DOM, no storage, no network: moderation.js asks the relay and
// shows this. Reports are read and answered on the moderation page (pantheon-relay, mod/).
//   adminHeader: the X-Pnth-Admin signature over the bytes the relay checks (PNADM1), made with the moderator's key
//     (an Ed25519 PKCS#8 key as one base64url line, what the relay's tools/make-key.mjs writes). The key is imported
//     for this one signature and dropped; nothing here keeps it.
//   tileSets / tileSetPlaces / tileSetsBody: which tilesets the relay takes map tiles for, by planet, and the body that opens or closes some.
(function (global) {
  'use strict';

  const subtle = () => (global.crypto || globalThis.crypto).subtle;
  const utf8 = s => new TextEncoder().encode(String(s));
  const u32 = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
  const lp = b => concat([u32(b.length), b]);
  const b64u = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64u = s => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)); };

  // The key file's text: one base64url line, 48 bytes, Ed25519's PKCS#8 header then the 32-byte seed.
  const PKCS8_PREFIX = '302e020100300506032b657004220420';
  function keyBytes(text) {
    const t = String(text || '').trim();
    if (!/^[A-Za-z0-9_-]{64}$/.test(t)) return null;
    const b = fromB64u(t);
    if (b.length !== 48 || Array.from(b.slice(0, 16), x => x.toString(16).padStart(2, '0')).join('') !== PKCS8_PREFIX) return null;
    return b;
  }

  // The bytes the relay checks (src/auth.ts authBytes, domain PNADM1): the method, the path with its query, the time,
  // the nonce, the body's SHA-256, the host and the public key, each with its length.
  async function adminBytes(method, path, ms, nonce, body, host, pub) {
    const hash = new Uint8Array(await subtle().digest('SHA-256', body));
    return concat([utf8('PNADM1'), lp(utf8(String(method).toUpperCase())), lp(utf8(path)), lp(utf8(String(Math.trunc(ms)))), lp(nonce), lp(hash),
      lp(utf8(String(host).toLowerCase())), lp(pub)]);
  }

  // The X-Pnth-Admin header: "1.<public key>.<ms>.<nonce>.<signature>". o: { keyText, method, path, body (text),
  // host, now, nonce (16 bytes; random when left out) }. { ok, pub, header } or { ok: false, error }.
  async function adminHeader(o) {
    const raw = keyBytes(o && o.keyText);
    if (!raw) return { ok: false, error: 'That is not a moderator key file (an Ed25519 key, as the relay\'s make-key.mjs writes it).' };
    let pubKey, signKey;
    try {
      // Imported once to learn its public half (the relay names the key by it), and once more, not extractable, to sign.
      const open = await subtle().importKey('pkcs8', raw, { name: 'Ed25519' }, true, ['sign']);
      pubKey = (await subtle().exportKey('jwk', open)).x;
      signKey = await subtle().importKey('pkcs8', raw, { name: 'Ed25519' }, false, ['sign']);
    } catch (e) { return { ok: false, error: 'This PC could not use the key (Ed25519): ' + ((e && e.message) || e) + '.' }; } finally { raw.fill(0); }
    const nonce = o.nonce || (global.crypto || globalThis.crypto).getRandomValues(new Uint8Array(16));
    const ms = Math.trunc(Number(o.now) || Date.now());
    const bytes = await adminBytes(o.method || 'POST', o.path, ms, nonce, utf8(o.body || ''), o.host, fromB64u(pubKey));
    const sig = new Uint8Array(await subtle().sign({ name: 'Ed25519' }, signKey, bytes));
    return { ok: true, pub: pubKey, header: ['1', pubKey, String(ms), b64u(nonce), b64u(sig)].join('.') };
  }

  // ---- map tiles (2026-12-25) ----
  // The relay takes map tiles only for a tileset that an admin has opened (POST /v1/admin/tilesets { open?, close? }).
  const TILE_SET = /^[A-Za-z][A-Za-z0-9_]{0,59}$/, TILE_SETS_MAX = 100;   // as the relay checks a name, and how many it takes in one call
  // The tilesets to show, by name. relay: the relay's rows { name, open (1 or 0), pcs, bytes }; tiles: this PC's tile
  // library (/api/tiles). Each { name, open, pcs, bytes, mine }; mine: how many tiles of it this PC has learned.
  function tileSets(relay, tiles) {
    const by = new Map(), of = name => { if (!by.has(name)) by.set(name, { name, open: false, pcs: 0, bytes: 0, mine: 0 }); return by.get(name); };
    for (const x of Array.isArray(relay) ? relay : []) if (x && TILE_SET.test(String(x.name))) Object.assign(of(x.name), { open: !!x.open, pcs: Number(x.pcs) || 0, bytes: Number(x.bytes) || 0 });
    for (const t of Array.isArray(tiles) ? tiles : []) if (t && TILE_SET.test(String(t.tileset || ''))) of(t.tileset).mine++;
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  // The same tilesets under their planets, by the planet's name: [{ place, sets: [each with kind] }]. A tileset is named
  // <planet>_<the game's folder> ("KuvaFortress_Grineer" -> "Kuva Fortress", "Grineer"); others come last, with place ''.
  // The folder's name is the one Pantheon has for it ("TauFornax" -> "Fornax"), else the code as words.
  function tileSetPlaces(sets) {
    const by = new Map();
    for (const s of Array.isArray(sets) ? sets : []) {
      const m = /^([A-Za-z0-9]+)_(.+)$/.exec(s.name), place = m ? m[1].replace(/([a-z])(?=[A-Z])/g, '$1 ').replace(/^Hollvania$/, 'H\u00f6llvania') : '', folder = m ? m[2] : s.name;
      if (!by.has(place)) by.set(place, []);
      by.get(place).push(Object.assign({ kind: PantheonLabels.tileset(folder) || PantheonLabels.readable(folder) }, s));
    }
    return [...by].map(([place, list]) => ({ place, sets: list })).sort((a, b) => !a.place - !b.place || a.place.localeCompare(b.place));
  }
  function tileSetsBody(names, open) {
    const list = [...new Set(Array.isArray(names) ? names : [])].filter(n => TILE_SET.test(String(n))).slice(0, TILE_SETS_MAX);
    return list.length ? { ok: true, body: { [open ? 'open' : 'close']: list } } : { ok: false, error: 'No tileset to ' + (open ? 'open' : 'close') + '.' };
  }

  const api = { keyBytes, adminBytes, adminHeader, tileSets, tileSetPlaces, tileSetsBody };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonModeration = api;
})(typeof window !== 'undefined' ? window : globalThis);
