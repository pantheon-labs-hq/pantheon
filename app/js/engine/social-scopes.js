// Pantheon engine: scopes, the parts of what a player shares, and who may read each (social step 1, files only).
// Asked: "Start step 1" (the owner), with his rule of 2026-12-18: "Let's focus on only the aspects that apply to
// people who friend each other." So the audiences are nobody, chosen friends and all friends: there is no public one.
// Pure decisions, no crypto: who reads a scope, what changed between two settings, when a key is due to change.
// A reader taken off means a new epoch (a new key) for that scope; a reader added only gets the current key.
'use strict';

(function (global) {
  const AUDIENCES = ['nobody', 'chosen', 'all'];
  const ROTATE_MS = 90 * 24 * 3600 * 1000;
  // Step 1's scopes: plan 50's picks (their first tick as the default) and plan 51's stats.
  function labels() {
    const picks = global.PantheonAccountShare ? global.PantheonAccountShare.PICKS : [];
    return picks.map(p => ({ label: 'acct.' + p.id, pick: p.id, name: p.label, holds: p.holds, audience: p.on ? 'all' : 'nobody' }))
      .concat([{ label: 'acct.stats', pick: null, name: 'Stats', holds: 'Your shareable mission stats (plan 51)', audience: 'all' }])
      // (Social step 2, piece 7, presence.js) Off by default; live: published by itself, never in a share file.
      .concat([{ label: 'presence', pick: null, live: true, name: 'Online now', holds: 'Whether you are in a mission or a hub and which, while Pantheon is open (no squad, no chat); each lasts 15 minutes', audience: 'nobody' }])
      // (faces.js) The owner, 2026-12-25: Pantheon shares the chosen glyph as the profile picture. On for all friends; faces.js sends it by itself.
      .concat([{ label: 'profile', pick: null, live: true, name: 'Profile picture', holds: 'The glyph you have chosen in Warframe (which one it is, not a picture file)', audience: 'all' }])
      // (Social step 3, help.js) The help parts: made from the account by help.js, friends only, nobody by default.
      .concat([{ label: 'relics', pick: null, help: true, name: 'Relics', holds: 'The relics you hold and the Prime parts you still need, for radshares and relic help with friends', audience: 'nobody' }])
      // (piece 10) Nothing goes until you post a squad; then those friends see it until an hour after its time. Nobody by
      // default, like every part; the post window offers "all my friends" the first time.
      .concat([{ label: 'goals', pick: null, help: true, name: 'Goals', holds: 'What your open goals still miss (names and counts), for help and farming together', audience: 'nobody' }])
      .concat([{ label: 'wishlist', pick: null, help: true, name: 'Wishlist', holds: 'The items you want (those you list, and the tradeable parts your goals miss), for trades with friends', audience: 'nobody' }])
      .concat([{ label: 'tradeables', pick: null, help: true, name: 'Tradeables', holds: 'What you marked "to trade" or "to give away" in your trade list (the Trade tab), with counts and mod ranks', audience: 'nobody' }])
      .concat([{ label: 'squads', pick: null, help: true, name: 'Squad posts', holds: 'A squad you post (what, when, free slots, a note) and who joined; nothing until you post one', audience: 'nobody' }])
      // (Social step 4, feed.js) Nothing goes until you write a post; the post box offers "all my friends" the first time.
      .concat([{ label: 'posts', pick: null, help: true, name: 'Posts', holds: 'What you post on the Feed tab (your newest 30 posts, with the comments and reactions on them); nothing until you post', audience: 'nobody' }]);
  }
  const LABEL_SET = () => new Set(labels().map(l => l.label));

  // Settings cleaned: { scopes: { label: { audience, chosen: [friend ids] } } } for every known label.
  function clean(settings) {
    const s = settings && settings.scopes && typeof settings.scopes === 'object' ? settings.scopes : {}, out = { scopes: {} };
    for (const l of labels()) {
      const v = s[l.label] || {};
      out.scopes[l.label] = { audience: AUDIENCES.includes(v.audience) ? v.audience : l.audience, chosen: Array.isArray(v.chosen) ? [...new Set(v.chosen.filter(x => typeof x === 'string'))].sort() : [] };
    }
    return out;
  }
  // The friend ids that read a scope: friends only (not blocked, retired or file-only contacts).
  function readersOf(settings, contacts, label) {
    const sc = clean(settings).scopes[label];
    if (!sc) return [];
    const friends = (contacts && contacts.list ? contacts.list : []).filter(c => c.state === 'friend').map(c => c.id);
    if (sc.audience === 'nobody') return [];
    if (sc.audience === 'all') return friends.sort();
    return friends.filter(id => sc.chosen.includes(id)).sort();
  }
  // What to do so each scope's readers become right. given: { label: [ids holding the current epoch's key] }.
  // Returns [{ label, rotate, add: [ids], drop: [ids] }] for the scopes that change. rotate: someone must lose access,
  // so a new key goes to everyone who stays (add then holds all of them).
  function changes(settings, contacts, given) {
    const out = [];
    for (const l of labels()) {
      const want = readersOf(settings, contacts, l.label), have = (given && given[l.label]) || [];
      const drop = have.filter(id => !want.includes(id)).sort(), fresh = want.filter(id => !have.includes(id));
      if (!drop.length && !fresh.length) continue;
      out.push(drop.length ? { label: l.label, rotate: true, add: want, drop } : { label: l.label, rotate: false, add: fresh, drop: [] });
    }
    return out;
  }
  // Is a scope's current epoch old enough for a new key (90 days)?
  function dueForRotation(epoch, now) { return !!epoch && Number(now) - Number(epoch.made || 0) >= ROTATE_MS; }

  const api = { AUDIENCES, ROTATE_MS, labels, clean, readersOf, changes, dueForRotation, isLabel: l => LABEL_SET().has(l) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonScopes = api;
})(typeof window !== 'undefined' ? window : globalThis);
