// Pantheon engine: relic matching with friends (social step 3, piece 9; plan 60-social/25 section 1). Asked by the lead
// on 2026-12-20: "9 relic matching (inline lines on Relics)". Each friend who gives me their "Relics" part (the Sharing
// tab, nobody by default) sends what relics they hold and which Prime parts they still need; matching runs here, on this
// PC, over that and my own: who has a relic, who needs a part in it, which relics four of us hold (a radshare), my relics
// a friend needs and theirs I need. Relics are matched by name ("Axi A1"), parts by name, so two game versions still
// meet. The rewards of a relic come from this PC's catalogue (rewardsOf). Pure: no page.
'use strict';

(function (global) {
  const REFS = ['intact', 'exceptional', 'flawless', 'radiant'];
  const OWNED_MAX = 1500, NEEDS_MAX = 1500, NAME_MAX = 60, SQUAD = 4;

  const str = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');
  const keyOf = name => str(name, NAME_MAX).toLowerCase().replace(/\s+relic$/, '').replace(/\s+/g, ' ');

  // What I send: { owned: [{ relic, ref, n }], needs: [part names], updated }. tiles: PantheonRelics.tiles(...).tiles;
  // needs: the Prime parts I still need (names).
  function mine(tiles, needs, now) {
    const owned = [];
    for (const t of tiles || []) {
      const n = Math.floor(Number(t.count) || 0), ref = String(t.refinement || 'Intact').toLowerCase();
      if (n > 0 && t.name && REFS.includes(ref)) owned.push({ relic: str(t.name, NAME_MAX), ref, n: Math.min(n, 99999) });
    }
    owned.sort((a, b) => a.relic.localeCompare(b.relic) || REFS.indexOf(a.ref) - REFS.indexOf(b.ref));
    return { owned: owned.slice(0, OWNED_MAX), needs: [...new Set((needs || []).map(x => str(x, 80)).filter(Boolean))].sort().slice(0, NEEDS_MAX), updated: Math.floor(Number(now) || 0) };
  }

  // A friend's data as it came: anything out of shape is left out. null when nothing is left.
  function clean(d) {
    if (!d || typeof d !== 'object') return null;
    const owned = (Array.isArray(d.owned) ? d.owned : []).slice(0, OWNED_MAX).map(o => o && ({ relic: str(o.relic, NAME_MAX), ref: String(o.ref || ''), n: Math.floor(Number(o.n) || 0) }))
      .filter(o => o && o.relic && REFS.includes(o.ref) && o.n > 0 && o.n <= 99999);
    const needs = (Array.isArray(d.needs) ? d.needs : []).slice(0, NEEDS_MAX).map(x => str(x, 80)).filter(Boolean);
    return { owned, needs, updated: Math.floor(Number(d.updated) || 0) };
  }

  // Who holds a relic: [{ who, name, refs: [{ ref, n }], n }]. people: [{ id, name, data }] (data: clean()).
  function holders(relic, people) {
    const k = keyOf(relic), out = [];
    for (const p of people || []) {
      const refs = ((p.data && p.data.owned) || []).filter(o => keyOf(o.relic) === k).map(o => ({ ref: o.ref, n: o.n }));
      if (refs.length) out.push({ who: p.id, name: p.name, refs, n: refs.reduce((s, r) => s + r.n, 0) });
    }
    return out;
  }
  // Who needs a part a relic gives: [{ who, name, parts }]. rewardsOf(relic) -> [part names].
  function needers(relic, people, rewardsOf) {
    const parts = new Set((rewardsOf(relic) || []).map(x => String(x).toLowerCase())), out = [];
    if (!parts.size) return out;
    for (const p of people || []) {
      const want = ((p.data && p.data.needs) || []).filter(x => parts.has(x.toLowerCase()));
      if (want.length) out.push({ who: p.id, name: p.name, parts: want });
    }
    return out;
  }
  // The inline line on the Relics page for one relic: { holders, needers, text } (text '' when no friend has or needs it).
  function line(relic, friends, rewardsOf) {
    const h = holders(relic, friends), n = needers(relic, friends, rewardsOf);
    const names = l => l.length <= 2 ? l.map(x => x.name).join(' and ') : l.length + ' friends';
    const bits = [];
    if (h.length) bits.push(names(h) + (h.length === 1 ? ' has' : ' have') + ' this relic');
    if (n.length) bits.push(n.length === 1 ? n[0].name + ' needs ' + n[0].parts.join(', ') + ' from it' : n.length + ' friends need a part from it');
    return { holders: h, needers: n, text: bits.join(' · ') };
  }

  // Radshares: relics that I and at least 3 friends hold (a squad of 4 each opening one), most needed first.
  // me: { id, name, data }; vaulted(relic) -> bool (optional). Returns [{ relic, holders, needers, needed, vaulted }].
  function radshares(me, friends, rewardsOf, vaulted) {
    const all = [me].concat(friends || []), mineKeys = new Map();
    for (const o of (me && me.data && me.data.owned) || []) if (!mineKeys.has(keyOf(o.relic))) mineKeys.set(keyOf(o.relic), o.relic);
    const out = [];
    for (const relic of mineKeys.values()) {
      const h = holders(relic, friends);
      if (h.length < SQUAD - 1) continue;
      const n = needers(relic, all, rewardsOf);
      out.push({ relic, holders: holders(relic, [me]).concat(h), needers: n, needed: n.length, vaulted: !!(vaulted && vaulted(relic)) });
    }
    return out.sort((a, b) => b.needed - a.needed || b.holders.length - a.holders.length || a.relic.localeCompare(b.relic));
  }
  // My relics that hold parts a friend needs: [{ relic, parts }] (from: me -> to: friend). forMe is the same the other way.
  function forFriend(from, to, rewardsOf) {
    const need = new Set(((to && to.data && to.data.needs) || []).map(x => x.toLowerCase())), seen = new Set(), out = [];
    if (!need.size) return out;
    for (const o of (from && from.data && from.data.owned) || []) {
      const k = keyOf(o.relic);
      if (seen.has(k)) continue;
      seen.add(k);
      const parts = (rewardsOf(o.relic) || []).filter(x => need.has(String(x).toLowerCase()));
      if (parts.length) out.push({ relic: o.relic, parts });
    }
    return out.sort((a, b) => b.parts.length - a.parts.length || a.relic.localeCompare(b.relic));
  }
  const forMe = (me, friend, rewardsOf) => forFriend(friend, me, rewardsOf);

  // The lines to paste in Warframe's chat, one per player ("/invite Name"). Pantheon never types into the game.
  const inviteLines = names => [...new Set((names || []).map(n => str(n, 40)).filter(n => n && !/\s/.test(n)))].map(n => '/invite ' + n);
  // "Radiant x2, Intact x5"
  const refsText = refs => (refs || []).slice().sort((a, b) => REFS.indexOf(b.ref) - REFS.indexOf(a.ref)).map(r => r.ref.charAt(0).toUpperCase() + r.ref.slice(1) + ' x' + r.n).join(', ');

  const api = { REFS, SQUAD, keyOf, mine, clean, holders, needers, line, radshares, forFriend, forMe, inviteLines, refsText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonHelpRelics = api;
})(typeof window !== 'undefined' ? window : globalThis);
