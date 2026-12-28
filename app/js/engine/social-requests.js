// Pantheon engine: the code of conduct and friend requests through the relay (social step 2, pieces 1 and 3). Asked by
// the lead on 2026-12-20 ("Option (a) is approved, starting from piece 1"): friends by code or link only, nothing that
// lets a stranger find anyone. Pure functions plus opening a request; the page (app/js/requests.js) sends and shows.
//
// The code of conduct is the planning notes' text (60-social/24), approved by the owner as final on 2026-12-20 (v1); a
// new version (v) asks again. A request is a sealed envelope of kind "req" that carries the sender's card, so it opens
// without a card on this PC: the card inside must check, be the sender's own key, and name the box key it was sealed
// with. Answers: "req.ok" (accepted, with the accepter's card) and "req.cancel" (the sender took it back). A decline sends
// nothing. The lists live in me.json: requests { in: [...], out: [...] }, each for 30 days.
'use strict';

(function (global) {
  const E = () => global.PantheonEnvelope, X = () => global.PantheonSocialCrypto, C = () => global.PantheonSocialCodes;

  const CONDUCT = {
    v: 1,
    title: 'Pantheon friends: the rules',
    rules: [
      'Be decent. No harassment, hate, threats or slurs.',
      'No sexual content, and nothing that puts children at risk.',
      'No scams, no selling accounts or items for real money, no cheats or exploits.',
      'Don\'t share other people\'s personal information, and don\'t pretend to be someone else.',
      'Keep it about Warframe and friends. Spam is removed.'
    ],
    after: 'Breaking these gets a warning first, then limits and bans; the worst gets a ban at once. Report what breaks them; block anyone, any time.',
    fan: 'Warframe is a game by Digital Extremes. Pantheon is a fan tool, not made or endorsed by them.'
  };
  const conductAgreed = me => !!(me && me.conduct && me.conduct.v === CONDUCT.v && Number(me.conduct.at) > 0);

  const DAY = 24 * 3600 * 1000;
  const REQ_MS = 30 * DAY, AGAIN_MS = 7 * DAY, NOTE_MAX = 140, LIST_MAX = 200;

  // A short note with the request: one line, no control characters, at most 140 characters.
  function cleanNote(t) {
    return String(t || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  }
  const shown = name => global.PantheonContacts.shownName(name);
  function lists(r) {
    const o = r && typeof r === 'object' ? r : {};
    const arr = v => (Array.isArray(v) ? v.filter(x => x && typeof x.id === 'string').map(x => Object.assign({}, x)) : []);
    return { in: arr(o.in), out: arr(o.out) };
  }
  // Items older than 30 days go (an unanswered request on either side).
  function expire(r, now) {
    const o = lists(r);
    return { in: o.in.filter(x => x.at + REQ_MS > now), out: o.out.filter(x => x.at + REQ_MS > now) };
  }
  // A request sent: { r, status: 'asked' | 'again_soon' | 'too_many' }. The same person is asked again only after 7 days.
  function addOut(r, card, now, env) {
    const o = expire(r, now), old = o.out.find(x => x.id === card.id);
    if (old && old.at + AGAIN_MS > now) return { r: o, status: 'again_soon', until: old.at + AGAIN_MS };
    if (!old && o.out.length >= LIST_MAX) return { r: o, status: 'too_many' };
    o.out = o.out.filter(x => x.id !== card.id).concat([{ id: card.id, card, name: shown(card.name), at: now, env: env || '' }]);
    return { r: o, status: 'asked' };
  }
  // A request received: { r, status: 'new' | 'again' | 'older' | 'full' }. A newer one from the same key replaces the older.
  function addIn(r, req, now) {
    const o = expire(r, now), old = o.in.find(x => x.id === req.from);
    if (old && old.t >= req.t) return { r: o, status: 'older' };
    if (!old && o.in.length >= LIST_MAX) return { r: o, status: 'full' };
    const item = { id: req.from, card: req.card, name: shown(req.card.name), note: req.note || '', t: req.t, at: now, env: req.id };
    if (req.check) item.check = { id: req.check.id, commit: req.check.commit, tries: 0 };   // (piece 5)
    if (req.glyph) item.glyph = req.glyph;   // their profile picture (engine/social-profile.js)
    if (req.filtered) item.filtered = true;   // from a key the relay's moderators limited: the page lists it apart
    if (/^[0-9a-f]{64}$/.test(req.rh || '')) item.rh = req.rh;   // (moderation) the relay's hash of it, for a report
    o.in = o.in.filter(x => x.id !== req.from).concat([item]);
    return { r: o, status: old ? 'again' : 'new' };
  }
  const dropIn = (r, id) => { const o = lists(r); o.in = o.in.filter(x => x.id !== id); return o; };
  const dropOut = (r, id) => { const o = lists(r); o.out = o.out.filter(x => x.id !== id); return o; };
  const findIn = (r, id) => lists(r).in.find(x => x.id === id) || null;
  const findOut = (r, id) => lists(r).out.find(x => x.id === id) || null;

  // What a request carries: my card (its own proof) and the note.
  const reqData = (card, note, check, glyph) => { const d = { card }; if (glyph) d.glyph = glyph; const n = cleanNote(note); if (n) d.note = n; if (check) d.check = { id: check.id, commit: check.commit }; return d; };

  // ---- (piece 5) the whispered name check ----
  // The player proving a name makes a random 6-digit code and sends only its commitment, SHA-256(code || check id); they
  // whisper the code in Warframe from that account, and the other player types what they got. Three wrong tries close
  // the check (a new code is needed). The mark holds the name it was made for: a card with another name loses it.
  const WHISPER_TRIES = 3;
  // A code from 32 random bits, uniform over 000000-999999 (values past the last whole million are drawn again).
  function whisperCode(random) {
    const get = random || (() => global.crypto.getRandomValues(new Uint32Array(1))[0]);
    for (;;) { const x = get(); if (x < 4294000000) return String(x % 1000000).padStart(6, '0'); }
  }
  async function whisperCommit(code, id) {
    const enc = new TextEncoder().encode(String(code)), raw = C().fromB64u(id);
    const both = new Uint8Array(enc.length + raw.length); both.set(enc); both.set(raw, enc.length);
    return C().b64u(await X().sha256(both));
  }
  // A new check: { id, code, commit }.
  async function whisperNew(random) {
    const id = C().b64u(global.crypto.getRandomValues(new Uint8Array(16))), code = whisperCode(random);
    return { id, code, commit: await whisperCommit(code, id) };
  }
  // What the player types, tried against a check held: { check, status: 'ok' | 'wrong' | 'closed' | 'bad' }. Spaces and
  // dashes are ignored; anything but 6 digits is "bad" and does not count as a try.
  async function whisperTry(check, typed, now) {
    const c = Object.assign({ tries: 0 }, check), digits = String(typed || '').replace(/[\s-]/g, '');
    if (c.closed || c.ok) return { check: c, status: c.ok ? 'ok' : 'closed' };
    if (!/^\d{6}$/.test(digits)) return { check: c, status: 'bad' };
    if (await whisperCommit(digits, c.id) === c.commit) { c.ok = true; c.at = now; return { check: c, status: 'ok' }; }
    c.tries++;
    if (c.tries >= WHISPER_TRIES) { c.closed = true; return { check: c, status: 'closed' }; }
    return { check: c, status: 'wrong' };
  }
  // The line to paste in Warframe's chat: "/w Name 123456" (null without a usable name).
  function whisperLine(name, code) {
    const n = String(name || '').replace(/[\s\u0000-\u001f\u007f]/g, '');
    return n ? '/w ' + n + ' ' + code : null;
  }
  // A contact's mark holds while their card's name is the one checked.
  const nameChecked = c => !!(c && c.nameCheck && c.nameCheck.at && c.nameCheck.name === (c.name || ''));

  // Opens a sealed envelope that may be a request from someone this PC has no card for. Returns { ok, kind: 'req', from,
  // card, note, id, t } or { ok: false, error }. Only kind "req" is taken this way: anything else from a stranger stays
  // unopened.
  async function openRequest(json, ring, now) {
    const sh = E().checkShape(json, now);
    if (!sh.ok) return { ok: false, error: sh.error };
    const env = sh.env, b64 = C().b64u, from = b64(env.from);
    if (env.cls !== 'seal') return { ok: false, error: 'not a sealed envelope' };
    if (E().expired(env, now)) return { ok: false, error: 'expired' };
    const o = await X().openSeal(env, (ring && ring.boxes) || []);
    if (!o.ok) return o;
    const c = await X().unpackContent(o.padded, env.z, E().MAX_UNPACKED_STRANGER);
    if (!c.ok) return c;
    if (c.kind !== 'req' || !c.known) return { ok: false, error: 'not a request' };
    const card = c.data.card, v = await X().verifyCard(card);
    if (!v.ok) return { ok: false, error: 'the card in the request does not check (' + v.error + ')' };
    if (card.id !== from) return { ok: false, error: 'the card in the request is someone else\'s' };
    if (card.box !== b64(env.fbox)) return { ok: false, error: 'the request was sealed with a box key not in its card' };
    return { ok: true, kind: 'req', from, card, note: cleanNote(c.data.note), check: c.data.check || null, glyph: String(c.data.glyph || ''), id: b64(env.id), t: env.t };
  }

  const api = { CONDUCT, conductAgreed, REQ_MS, AGAIN_MS, NOTE_MAX, cleanNote, lists, expire, addOut, addIn, dropIn, dropOut, findIn, findOut, reqData, openRequest,
    WHISPER_TRIES, whisperCode, whisperCommit, whisperNew, whisperTry, whisperLine, nameChecked };
  global.PantheonRequests = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
