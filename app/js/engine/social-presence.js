// Pantheon engine: presence, what a friend is doing now (social step 2, piece 7). Asked by the lead on 2026-12-20:
// "Piece 7: publish presence on change, at most every 2 min, client side, so no relay change." Friends only and off by
// default: presence is the "presence" scope, which starts at the audience "nobody" (the Sharing tab sets who sees it).
// Pure decisions: the presence worked out from the helper's live view (EE.log, plan 46), when to publish it, and what a
// friend's presence still says. Never the squad, the other players or anything typed: only the kind of place, its name,
// the mission type and Steel Path.
'use strict';

(function (global) {
  const STATES = ['pantheon', 'playing', 'hub', 'mission', 'offline'];
  const WORDS = { mission: 'In a mission', hub: 'In a hub', playing: 'In Warframe', pantheon: 'In Pantheon' };
  const MISSION_KINDS = ['mission', 'open world', 'railjack', 'duviri', 'quest', 'nightwalk'];
  const EXP_MS = 15 * 60000;       // a presence is shown for 15 minutes after it was made
  const GAP_MS = 2 * 60000;        // published on change, at most every 2 minutes
  const REFRESH_MS = 10 * 60000;   // and again every 10 while unchanged, so it does not lapse
  const DAY_MAX = 400;             // at most 400 a day (the relay takes 500 publishes a day for everything)
  const clip = v => String(v || '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 60);

  // What the player is doing, from /api/live's view (null when EE.log reading is off): Warframe not running is "in
  // Pantheon"; a hub or a mission under way names it; anything else while the game runs is "in Warframe".
  function fromLive(view) {
    if (!view || !view.found || !view.writing) return { state: 'pantheon' };
    const a = view.activity;
    if (a && !a.endedAt) {
      if (a.kind === 'hub') return { state: 'hub', where: clip(a.name) };
      if (MISSION_KINDS.includes(a.kind)) {
        const d = { state: 'mission', where: clip(a.name || a.node) };
        if (a.missionType) d.type = clip(a.missionType);
        if (a.steelPath) d.sp = true;
        return d;
      }
    }
    return { state: 'playing' };
  }
  const keyOf = d => [d.state, d.where || '', d.type || '', d.sp ? 1 : 0].join('|');

  // Whether to publish d now. last: { key, at, since, day, n } (what was published last, and the count for its day).
  // Returns { publish, last } with the record to keep when it is published (since: when this state began).
  // (Asked by the lead on 2026-12-20: "push presence ... respect the relay's publish limit".) How many presence
  // envelopes a day fit the relay's publish limit: PRESENCE_SHARE of what it takes from this key (a key less than
  // new_key_days old gets new_key_share of it), leaving the rest for shares and help parts; never more than DAY_MAX.
  // limits: the relay's /v1/info limits ({} = its defaults); isNew: this key may still count as new there.
  const PRESENCE_SHARE = 0.4;
  function dayCap(limits, isNew) {
    const l = limits || {}, publish = Number.isFinite(l.publish) && l.publish >= 0 ? l.publish : 500;
    const share = isNew ? (Number.isFinite(l.new_key_share) && l.new_key_share >= 0 ? l.new_key_share : 0.1) : 1;
    return Math.max(0, Math.min(DAY_MAX, Math.floor(publish * share * PRESENCE_SHARE)));
  }
  // cap: the day's most (dayCap; DAY_MAX when not given).
  function decide(last, d, now, cap) {
    const l = last || {}, key = keyOf(d), day = new Date(now).toISOString().slice(0, 10);
    const n = l.day === day ? (l.n || 0) : 0, gap = now - (l.at || 0);
    const changed = key !== l.key, most = Number.isFinite(cap) ? cap : DAY_MAX;
    const publish = n < most && (changed ? gap >= GAP_MS : gap >= REFRESH_MS);
    return { publish, last: publish ? { key, at: now, since: changed ? now : (l.since || now), day, n: n + 1 } : l };
  }
  // The content of one presence envelope.
  const content = (d, since) => Object.assign({ state: d.state, since }, d.where ? { where: d.where } : {}, d.type ? { type: d.type } : {}, d.sp ? { sp: true } : {});
  // A friend's presence as received (from the envelope's time): null once 15 minutes old, or "offline".
  function current(p, now) {
    if (!p || !p.data || !STATES.includes(p.data.state) || p.data.state === 'offline') return null;
    if (now - p.t > EXP_MS || p.t - now > 10 * 60000) return null;
    return p.data;
  }
  // "Steel Path Survival · Mot" for a mission, the hub's name, or nothing.
  function placeText(d) {
    if (!d) return '';
    if (d.state === 'mission') return [(d.sp ? 'Steel Path ' : '') + (d.type || ''), d.where].map(x => String(x || '').trim()).filter(Boolean).join(' · ');
    return d.state === 'hub' ? d.where || '' : '';
  }
  // Friends grouped by what they are doing: [{ state, label, list: [{ id, data }] }], missions first.
  function groups(entries, now) {
    const out = ['mission', 'hub', 'playing', 'pantheon'].map(s => ({ state: s, label: WORDS[s], list: [] }));
    for (const e of entries || []) { const d = current(e.p, now); if (d) out.find(g => g.state === d.state).list.push({ id: e.id, data: d }); }
    return out.filter(g => g.list.length);
  }
  // The lines to paste in Warframe's chat (Pantheon never types into the game).
  const name = n => String(n || '').replace(/[\s\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const inviteLine = n => (name(n) ? '/invite ' + name(n) : null);
  const whisperTo = n => (name(n) ? '/w ' + name(n) + ' ' : null);

  const api = { STATES, WORDS, EXP_MS, GAP_MS, REFRESH_MS, DAY_MAX, PRESENCE_SHARE, dayCap, fromLive, keyOf, decide, content, current, placeText, groups, inviteLine, whisperTo };
  global.PantheonPresence = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
