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
      .concat([{ label: 'acct.stats', pick: null, name: 'Stats', holds: 'Your shareable mission stats (plan 51)', audience: 'all' }]);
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
