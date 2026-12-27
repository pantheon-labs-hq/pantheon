// Reports, the name directory, export and forget (social step 2; asked by the lead on 2026-12-20: "Report ... with the
// relay's categories, Don't list my name, Export my data ... and Forget me (confirm first, clear local state too). Use the
// relay routes that already exist"). The relay's routes: POST /v1/report { target, reason, note?, hash? }, POST /v1/name
// { list } (device-signed), GET /v1/export, POST /v1/forget (device-signed). Sealed evidence (the one-envelope key
// sealed to the relay's report key, 24-moderation-safety.md) waits for the relay to have a report key; a report now
// names the key, the reason, what was reported and the player's note. No DOM, no storage: relay-account.js uses these.
(function (global) {
  'use strict';

  // The relay's reasons (src/routes/reports.ts REASONS), in its order, with the words players see.
  const REASONS = [
    { id: 'harassment', label: 'Harassment or hate' },
    { id: 'sexual', label: 'Sexual content' },
    { id: 'threats', label: 'Threats' },
    { id: 'spam', label: 'Spam or a scam' },
    { id: 'impersonation', label: 'Pretending to be someone else' },
    { id: 'rmt', label: 'Real-money trading or account selling' },
    { id: 'cheating', label: 'Cheats or exploits offered' },
    { id: 'personal_info', label: 'Personal information about someone' },
    { id: 'child_safety', label: 'Child safety' },
    { id: 'other', label: 'Something else' }
  ];
  const WHAT = { friend: 'a friend', request: 'a friend request', squad: 'a squad post', post: 'a post', comment: 'a comment (as passed on by the Pantheon of the player whose post it is on)' };
  const NOTE_MAX = 500;   // the relay keeps 500 characters of a note

  const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

  // The body of POST /v1/report. target: the reported key's fingerprint (64 hex); reason: one of REASONS; what: friend,
  // request or squad; text: what the reported thing said (a request's note, a squad post's words), kept with the note so
  // the moderator knows what it was; note: the reporter's own words; hash: the envelope's hash when known.
  // { ok, body } or { ok: false, error }.
  function build(o) {
    const x = o || {};
    if (!/^[0-9a-f]{64}$/.test(String(x.target || ''))) return { ok: false, error: 'no key to report' };
    if (!REASONS.some(r => r.id === x.reason)) return { ok: false, error: 'pick what is wrong' };
    const what = WHAT[x.what] || 'a player', said = clip(x.text, 200), own = clip(x.note, NOTE_MAX);
    const note = clip(['About ' + what + '.', said ? 'It said: "' + said + '".' : '', own].filter(Boolean).join(' '), NOTE_MAX);
    const body = { target: x.target, reason: x.reason, note };
    if (/^[0-9a-f]{64}$/.test(String(x.hash || ''))) body.hash = x.hash;
    return { ok: true, body };
  }

  // The file name for "Export my data": pantheon-relay-data-2026-12-20.json (the day in UTC).
  const exportName = now => 'pantheon-relay-data-' + new Date(Number(now) || 0).toISOString().slice(0, 10) + '.json';

  // What "Forget me" clears on this PC: everything that only made sense with the relay (the relay switch and what was
  // sent to it, requests, presence, help parts' last publish, my squad post, joins and squad search, my posts, comments and reactions,
  // the name listing and profile picture sent, links with friends). Kept:
  // the identity and its card, friends, the rules agreed, sharing choices, the 13+ tick and the recovery kit's dates.
  const RELAY_FIELDS = ['refused', 'askersSent', 'requests', 'help', 'squad', 'squadAsked', 'finder', 'posts', 'miles', 'said', 'faceSent', 'nameListSent', 'link'];
  function forgetLocal(me) {
    const m = Object.assign({}, me || {});
    for (const k of RELAY_FIELDS) delete m[k];
    m.relay = { on: false };
    if (m.presence) m.presence = m.presence.away ? { away: true } : {};
    return m;
  }

  // Whether the name should be listed (the default; "Don't list my name" turns it off) and whether that still has to
  // go to the relay: { want, send, name }. The relay lists the name in the card, so a listed name goes again when the
  // card's name changed (me.nameListSent: { list, name } as last sent). No name in the card: nothing to list.
  function nameStep(me) {
    const m = me || {}, want = m.nameList !== false, name = String((m.card && m.card.name) || '');
    const sent = m.nameListSent && typeof m.nameListSent === 'object' ? m.nameListSent : null;
    const send = want ? !!name && (!sent || sent.list !== true || sent.name !== name) : !!sent && sent.list !== false;
    return { want, send, name };
  }

  const api = { REASONS, WHAT, NOTE_MAX, build, exportName, RELAY_FIELDS, forgetLocal, nameStep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonReport = api;
})(typeof window !== 'undefined' ? window : globalThis);
