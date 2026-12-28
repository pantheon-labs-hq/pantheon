// Pantheon engine: squad posts with friends (social step 3, piece 10; plan 60-social/25 section 8, decided 2026-12-18 in
// 49: Looking for Group). Asked by the lead on 2026-12-20: "10 squad posts". A player posts what (a mission, an activity
// or a relic for a radshare), how many free slots (1 to 3), when (now, or a time each friend sees in their own time) and
// a short note. Friends answer "I'm in" with one click (sealed mail to the poster); the poster's Pantheon adds them and
// publishes the post again, so every friend sees who joined. The post is full when its slots are taken (then it gives
// the poster every /invite line), can be closed or cancelled, and ends an hour after its time. One post at a time per
// player (its feed slot). Pure: no page.
'use strict';

(function (global) {
  const SLOTS_MAX = 3, WHAT_MAX = 60, NOTE_MAX = 80, AFTER_MS = 60 * 60000, AHEAD_MS = 7 * 24 * 60 * 60000, PAST_MS = 5 * 60000;
  const STATES = ['open', 'closed', 'cancelled'];

  const str = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const tagOf = id => String(id || '').slice(0, 11);

  // A new post. o: { id (random, base64url), what, relic?, slots, at (0 = now), note?, now }. { ok, post } or { ok: false, error }.
  function newPost(o) {
    const now = Math.floor(Number(o.now) || 0), what = str(o.what, WHAT_MAX), slots = Math.floor(Number(o.slots) || 0);
    let at = Math.floor(Number(o.at) || 0);
    if (!what) return { ok: false, error: 'Say what the squad is for.' };
    if (!(slots >= 1 && slots <= SLOTS_MAX)) return { ok: false, error: 'A squad has 1 to 3 free slots.' };
    if (!at) at = now;
    if (at < now - PAST_MS) return { ok: false, error: 'That time has passed.' };
    if (at > now + AHEAD_MS) return { ok: false, error: 'Post a squad at most a week ahead.' };
    return { ok: true, post: { id: String(o.id || ''), what, relic: str(o.relic, WHAT_MAX), slots, at, note: str(o.note, NOTE_MAX), joined: [], state: 'open', made: now } };
  }
  // A friend's post as it came: null when out of shape.
  function clean(d) {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id || d.id.length > 40) return null;
    const what = str(d.what, WHAT_MAX), slots = Math.floor(Number(d.slots) || 0), at = Math.floor(Number(d.at) || 0), made = Math.floor(Number(d.made) || 0);
    if (!what || !(slots >= 1 && slots <= SLOTS_MAX) || !(at > 0) || !STATES.includes(d.state)) return null;
    const joined = (Array.isArray(d.joined) ? d.joined : []).slice(0, 10).map(j => j && ({ tag: str(j.tag, 11), name: str(j.name, 40) })).filter(j => j && j.tag).slice(0, SLOTS_MAX);
    const p = { id: d.id, what, relic: str(d.relic, WHAT_MAX), slots, at, note: str(d.note, NOTE_MAX), joined, state: d.state, made };
    const find = d.find && global.PantheonSquadFinder ? global.PantheonSquadFinder.cleanFind(d.find) : null;   // (step 4) a search: social-finder.js
    return find ? Object.assign(p, { find }) : p;
  }
  // (step 4) A search that has not found its squad ends sooner.
  const expOf = p => p.at + (p.find && !p.find.go && global.PantheonSquadFinder ? global.PantheonSquadFinder.POST_MS : AFTER_MS);
  // open | full | closed | cancelled | expired
  function stateOf(p, now) {
    if (!p) return 'expired';
    if (p.state === 'cancelled') return 'cancelled';
    if (now > expOf(p)) return 'expired';
    if (p.state === 'closed') return 'closed';
    return p.joined.length >= p.slots ? 'full' : 'open';
  }
  const free = p => Math.max(0, p.slots - p.joined.length);
  // Someone's "I'm in" (who: { id, name }), on the poster's PC. { ok, post, why }: why already | full | closed | cancelled | expired.
  function join(p, who, now) {
    const tag = tagOf(who && who.id);
    if (p.joined.some(j => j.tag === tag)) return { ok: false, post: p, why: 'already' };
    const s = stateOf(p, now);
    if (s !== 'open') return { ok: false, post: p, why: s };
    return { ok: true, post: Object.assign({}, p, { joined: p.joined.concat([{ tag, name: str(who.name, 40) || 'A friend' }]) }) };
  }
  // Someone's "I'm out": their place is freed (a closed post stays closed).
  function leave(p, id) {
    const tag = tagOf(id);
    if (!p.joined.some(j => j.tag === tag)) return { ok: false, post: p };
    return { ok: true, post: Object.assign({}, p, { joined: p.joined.filter(j => j.tag !== tag) }) };
  }
  const close = p => Object.assign({}, p, { state: 'closed' });
  const cancel = p => Object.assign({}, p, { state: 'cancelled' });
  // Where I stand on a friend's post: in (they have me) | late (I asked; it filled or closed without me) | asked
  // (waiting for the poster's Pantheon) | null.
  function mine(p, myId, askedAt, now) {
    if (p.joined.some(j => j.tag === tagOf(myId))) return 'in';
    if (!askedAt) return null;
    return stateOf(p, now) === 'open' ? 'asked' : 'late';
  }
  // The poster's /invite lines, one per player who joined.
  const invites = p => [...new Set(p.joined.map(j => j.name).filter(n => n && !/\s/.test(n)))].map(n => '/invite ' + n);

  const api = { SLOTS_MAX, WHAT_MAX, NOTE_MAX, AFTER_MS, AHEAD_MS, tagOf, newPost, clean, expOf, stateOf, free, join, leave, close, cancel, mine, invites };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSquads = api;
})(typeof window !== 'undefined' ? window : globalThis);
