// Pantheon engine: find a squad (social step 4, stage three). Asked by the owner on 2026-12-24, as the last stage of
// "Go for it": pick an activity, what you bring and how long you have, and Pantheon finds friends who want the same.
//
// There is no matchmaker anywhere: a search is a squad post (social-squads.js) with a "find" part, seen only by the
// friends who get squad posts, and each player's Pantheon decides here, from the posts it can see, what to do next.
// The relay needs nothing new and never learns who looks for what. How a squad comes together:
//  1. A Pantheon that looks asks to join the best fitting friend's search, or puts up its own when there is none.
//  2. Of two that see each other, the one with more players leads, then the older one; the other asks to join it. A
//     search with players in it never moves to another, so nobody is dragged along.
//  3. When the squad is full (or its leader says "go with these"), everybody has two minutes to press Ready.
//  4. Who did not answer is left out and their own search stops; the rest go on looking.
//  5. All ready: the leader gets the /invite lines. Pantheon never types into the game.
// Relic cracking (asked by the owner on 2026-12-25) also matches what is cracked: the era, normal or Steel Path, and the
// relics held. A search names the relics of that era its player holds; two fit when they share one. The leader's post
// always names those that everybody in the squad holds, so whoever joins next holds one of them too.
// Everyone in a squad is a friend of its leader, but not always of each other; the page says so.
// Pure: no page, no network, no storage, no clock. step() is given all it needs and says the one next thing to do.
'use strict';

(function (global) {
  const ACTS = [
    { id: 'sp-survival', name: 'Steel Path Survival' }, { id: 'eidolon', name: 'Eidolon hunt' }, { id: 'archon', name: 'Archon Hunt' }, { id: 'sortie', name: 'Sortie' },
    { id: 'relics', name: 'Relic cracking' }, { id: 'cascade', name: 'Void Cascade' }, { id: 'netracell', name: 'Netracells' }, { id: 'archimedea', name: 'Deep Archimedea' },
    { id: 'arbitration', name: 'Arbitration' }, { id: 'profit-taker', name: 'Profit-Taker' }, { id: 'circuit', name: 'The Circuit' }, { id: 'anything', name: 'Anything' }
  ];
  const BRINGS = [{ id: 'heal', label: 'Healer' }, { id: 'damage', label: 'Damage' }, { id: 'buffs', label: 'Buffs' }, { id: 'control', label: 'Crowd control' }, { id: 'learning', label: 'Learning' }];
  const TIMES = [{ min: 15, label: '15 min' }, { min: 30, label: '30 min' }, { min: 60, label: '1 h' }, { min: 120, label: 'Longer' }];
  // What a relic squad opens: an era's relics, or (Omnia fissures) any of Lith to Axi. tier: the world state's name.
  const ERAS = [{ id: 'Lith', tier: 'VoidT1' }, { id: 'Meso', tier: 'VoidT2' }, { id: 'Neo', tier: 'VoidT3' }, { id: 'Axi', tier: 'VoidT4' }, { id: 'Requiem', tier: 'VoidT5' }, { id: 'Omnia', tier: 'VoidT6' }];
  const RELICS_MAX = 200, RELIC_LEN = 30;
  const MIN = 60000;
  const LOOK_MS = 30 * MIN;      // a search stops by itself after this long
  const POST_MS = 45 * MIN;      // its post lasts longer, so a squad found at the end still gets its ready check
  const ASK_MS = 90000;          // how long a leader's Pantheon has to answer (it may be closed)
  const BEHIND_MS = 60000;       // after this long, also ask searches that should have asked us
  const READY_MS = 2 * MIN, LATE_MS = MIN;   // the ready check, and how long to wait for its outcome
  const BRING_MAX = 2, POSTS_MAX = 5;        // a search puts its post up at most this often (the relay's day has a limit)

  const actOf = id => ACTS.find(a => a.id === id) || null;
  const bringOf = l => (Array.isArray(l) ? l : []).filter((x, i, a) => BRINGS.some(b => b.id === x) && a.indexOf(x) === i).slice(0, BRING_MAX);
  const bringText = l => bringOf(l).map(id => BRINGS.find(b => b.id === id).label).join(', ');
  const timeOf = m => (TIMES.some(t => t.min === m) ? m : 30);
  const timeText = m => (TIMES.find(t => t.min === m) || TIMES[1]).label;
  const tagOf = id => String(id || '').slice(0, 11);
  const Q = () => global.PantheonSquads;

  // ---- relic cracking ----
  // { era, hard, relics, part }: relics: names, the most wanted first; none: not known (the account is not read yet).
  // part: the relics of someone in the squad are not known.
  const relicKey = n => String(n || '').toLowerCase().replace(/\s+relic$/, '').replace(/\s+/g, ' ').trim();
  const eraHas = (era, relic) => { const e = /^(lith|meso|neo|axi|requiem) /.exec(relicKey(relic) + ' '); return !!e && (era === 'Omnia' ? e[1] !== 'requiem' : e[1] === era.toLowerCase()); };
  function relicList(l) {
    const seen = new Set(), out = [];
    for (const x of (Array.isArray(l) ? l : []).slice(0, RELICS_MAX)) {
      const n = typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, RELIC_LEN) : '';
      if (n && !seen.has(relicKey(n))) { seen.add(relicKey(n)); out.push(n); }
    }
    return out;
  }
  function crackOf(c) {
    if (!c || typeof c !== 'object' || !ERAS.some(e => e.id === c.era)) return null;
    return { era: c.era, hard: c.hard === true, relics: relicList(c.relics).filter(r => eraHas(c.era, r)), part: c.part === true };
  }
  // The relics both lists name, in the first one's order. A list that is not known (null or empty) leaves the other.
  function common(a, b) {
    if (!a || !a.length) return b || [];
    if (!b || !b.length) return a;
    const has = new Set(b.map(relicKey));
    return a.filter(r => has.has(relicKey(r)));
  }
  const crackText = c => c.era + (c.era === 'Omnia' ? ' fissures (any relic)' : ' relics') + (c.hard ? ', Steel Path' : '');
  // My relics of an era, the most wanted first: [{ relic, n, refs: [{ ref, n }], need: [parts I still need] }].
  // data: PantheonHelpRelics.mine(); rewardsOf(relic) -> part names.
  function mineOf(data, era, rewardsOf) {
    const by = new Map(), needs = new Set(((data && data.needs) || []).map(x => x.toLowerCase()));
    for (const o of (data && data.owned) || []) {
      if (!eraHas(era, o.relic)) continue;
      const k = relicKey(o.relic), r = by.get(k) || { relic: o.relic, n: 0, refs: [], need: (rewardsOf(o.relic) || []).filter(x => needs.has(String(x).toLowerCase())) };
      r.n += o.n; r.refs.push({ ref: o.ref, n: o.n }); by.set(k, r);
    }
    return [...by.values()].sort((a, b) => b.need.length - a.need.length || b.n - a.n || a.relic.localeCompare(b.relic));
  }
  // The fissures open now for such a squad, the one with most time left first. list: the world state's fissureList.
  function fissures(list, c, now) {
    const tier = (ERAS.find(e => e.id === c.era) || {}).tier;
    return (list || []).filter(f => f && f.tier === tier && !!f.hard === !!c.hard && !(Number(f.from) > now) && Number(f.to) > now).sort((a, b) => b.to - a.to);
  }

  // The "find" part of a squad post, as it came: null when it is none (or names an activity this version lacks).
  // roles: what each member brings, by tag; ready: until when the ready check runs (0: none); ok: who pressed Ready.
  function cleanFind(d) {
    if (!d || typeof d !== 'object' || !actOf(d.act)) return null;
    const roles = {};
    for (const [k, v] of Object.entries(d.roles && typeof d.roles === 'object' ? d.roles : {}).slice(0, 4)) roles[tagOf(k)] = bringOf(v);
    const crack = d.act === 'relics' ? crackOf(d.crack) : null;
    return Object.assign({ act: d.act, bring: bringOf(d.bring), mins: timeOf(d.mins), roles, ready: Number.isSafeInteger(d.ready) && d.ready > 0 ? d.ready : 0,
      ok: (Array.isArray(d.ok) ? d.ok : []).filter(t => typeof t === 'string').slice(0, 4).map(tagOf), go: d.go === true }, crack ? { crack } : {});
  }

  // ---- my search: { on, act, bring, mins, since, until, posts, post, ask, in, skip, just, no, done, said, why } ----
  // post: my own post's id; ask: { owner, post, at } while I wait for a leader; in: { owner, post } once I am in;
  // said: the ready check I answered (its end time); skip: posts not to ask again; no: friends I went on without;
  // done: everybody was ready; why: what ended the last search; just: only this post (an "I'm in" on
  // a friend's search without a search of my own); crack: for relic cracking, what I want to open and hold (never
  // changed by who joins); held: as a leader, the relics each member said they hold, by tag.
  function start(o) {
    if (!actOf(o.act)) return { ok: false, error: 'Pick an activity.' };
    const crack = o.act === 'relics' ? crackOf(o.crack) : null;
    if (o.act === 'relics' && !crack && !o.just) return { ok: false, error: 'Pick which relics you want to crack.' };
    return { ok: true, f: { crack, held: {}, on: true, act: o.act, bring: bringOf(o.bring), mins: timeOf(o.mins), since: o.now, until: o.now + LOOK_MS, posts: 0, post: '', ask: null, in: null, skip: [], just: o.just || '', no: [], done: false, said: 0, why: '' } };
  }
  const stop = (f, why) => Object.assign({}, f, { on: false, post: '', ask: null, in: null, just: '', no: [], done: false, said: 0, why: why || '' });
  // My post for a search. id: random.
  function post(f, id, now) {
    const c = f.crack, r = Q().newPost({ id, what: c ? 'Cracking ' + crackText(c) : actOf(f.act).name, slots: 3, at: 0, note: '', now });
    return Object.assign(r.post, { find: Object.assign({ act: f.act, bring: f.bring, mins: f.mins, roles: {}, ready: 0, ok: [], go: false }, c ? { crack: Object.assign({}, c, { part: !c.relics.length }) } : {}) });
  }
  const patch = (p, find, more) => Object.assign({}, p, more || {}, { find: Object.assign({}, p.find, find) });

  // Which of two searches leads: < 0 when a does. The same on both sides, as it reads only what both see.
  const order = (a, b) => (b.joined.length - a.joined.length) || (a.made - b.made) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // ---- on the leader's PC ----
  // What my post says is cracked: the relics that I and everybody who joined hold.
  function cracked(f, p) {
    if (!p.find.crack || !f.crack) return p;
    const lists = p.joined.map(j => (f.held || {})[j.tag] || []);
    return patch(p, { crack: Object.assign({}, f.crack, { relics: lists.reduce(common, f.crack.relics), part: !f.crack.relics.length || lists.some(l => !l.length) }) });
  }
  // A friend asks to join my post. f: my search, p: my post, who: { id, name }, bring. theirs: their own search's post
  // as I see it, or null; relics: those they hold of what is cracked. { ok, f, post, drop } (drop: I had asked them;
  // that is taken back).
  function join(f, p, who, bring, theirs, now, relics) {
    if (!f || !f.on || f.post !== p.id || p.find.ready || p.find.go || (f.no || []).includes(who.id)) return { ok: false, post: p };
    let drop = false;
    if (f.ask) {   // I asked a leader myself: whoever asks me now finds my post gone soon. We asked each other: one leads.
      if (f.ask.owner !== who.id || !theirs || order(p, theirs) >= 0) return { ok: false, post: p };
      drop = true;
    }
    const r = Q().join(p, who, now);
    if (!r.ok) return { ok: false, post: p };
    const c = p.find.crack, theirRelics = c ? relicList(relics).filter(x => eraHas(c.era, x)) : [];
    if (c && c.relics.length && theirRelics.length && !common(c.relics, theirRelics).length) return { ok: false, post: p };   // nothing all of us could open
    const next = c ? Object.assign({}, f, { held: Object.assign({}, f.held, { [tagOf(who.id)]: theirRelics }) }) : f;
    return { ok: true, drop, f: next, post: cracked(next, patch(r.post, { roles: Object.assign({}, p.find.roles, { [tagOf(who.id)]: bringOf(bring) }) })) };
  }
  // A member leaves, or the leader goes on without them: a ready check that ran starts over once the squad stands again,
  // and the relics of those still here count again.
  function leave(p, id, f) {
    const r = Q().leave(p, id), roles = Object.assign({}, p.find.roles);
    delete roles[tagOf(id)];
    if (!r.ok) return { ok: false, post: p };
    if (p.find.go) return { ok: true, post: patch(r.post, { roles }) };
    const post = patch(r.post, { roles, ready: 0, ok: [] }, { state: 'open' });
    return { ok: true, post: f ? cracked(f, post) : post };
  }
  // The ready check begins (nobody joins meanwhile). lead: the leader's id when they pressed the button themselves.
  const check = (p, now, lead) => patch(p, { ready: now + READY_MS, ok: lead ? [tagOf(lead)] : [] }, { state: 'closed' });
  // Someone pressed Ready for the check that ends at `round`.
  function ready(p, id, round) {
    const tag = tagOf(id);
    if (!p.find.ready || p.find.go || round !== p.find.ready || p.find.ok.includes(tag)) return null;
    return patch(p, { ok: p.find.ok.concat(tag) });
  }
  const missing = (p, lead) => [tagOf(lead)].concat(p.joined.map(j => j.tag)).filter(t => !p.find.ok.includes(t));

  // ---- the one next thing to do ----
  // c: { f (my search), mine (my post or null), me (my id), posts (friends' searches: [{ id, post }], cancelled and
  // ended ones too), hold(crack) (my relics of a friend's kind of relic squad, null when not known), now }. { do, ... }:
  //   none | ask { owner, post } | post | in { owner, post } | unask { owner, post, why } | lost { stop } |
  //   check | go | late { out, stop } | end { why }
  function step(c) {
    const f = c.f, now = c.now, S = Q(), none = { do: 'none' };
    if (!f || !f.on) return none;
    const me = tagOf(c.me), mine = c.mine && c.mine.find && c.mine.id === f.post && !['cancelled', 'expired'].includes(S.stateOf(c.mine, now)) ? c.mine : null;
    const seen = a => (c.posts || []).find(x => x.id === a.owner && x.post.id === a.post);
    const gone = x => !x || ['cancelled', 'expired'].includes(S.stateOf(x.post, now));
    const has = x => x.post.joined.some(j => j.tag === me);
    if (f.in) {
      const x = seen(f.in);
      if (gone(x)) return f.in.go ? { do: 'end', why: '' } : { do: 'lost', stop: false };
      if (x.post.find.go && has(x)) return none;
      // Left out by the leader: when a ready check ran that I did not answer, I am away and my search stops.
      if (!has(x)) return { do: 'lost', stop: !!f.in.round && f.said !== f.in.round };
      if (x.post.find.ready && now > x.post.find.ready + LATE_MS) return { do: 'unask', owner: f.in.owner, post: f.in.post, why: 'late' };
      return none;
    }
    if (f.ask) {
      const x = seen(f.ask);
      if (x && !gone(x) && has(x)) return { do: 'in', owner: f.ask.owner, post: f.ask.post };
      if (gone(x) || S.stateOf(x.post, now) !== 'open' || now - f.ask.at > ASK_MS) return { do: 'unask', owner: f.ask.owner, post: f.ask.post, why: 'no' };
      return none;
    }
    if (mine) {
      if (mine.find.go) return none;
      if (mine.find.ready) {
        const out = missing(mine, c.me);
        if (!out.length) return { do: 'go' };
        return now > mine.find.ready ? { do: 'late', out, stop: out.includes(me) } : none;
      }
      if (mine.joined.length && (!S.free(mine) || now > f.until)) return { do: 'check' };
      if (mine.joined.length) return none;
    }
    if (f.done) return { do: 'end', why: '' };   // the squad stood, and its post has run out
    if (f.just) return { do: 'end', why: 'just' };
    if (now > f.until) return { do: 'end', why: 'time' };
    const fits = (c.posts || []).filter(x => x.post.find && fitsMine(f, x.post.find, c.hold) && S.stateOf(x.post, now) === 'open' && !has(x) && !f.skip.includes(x.post.id)
      && (!mine || order(x.post, mine) < 0 || now - Math.max(mine.made, x.post.made) > BEHIND_MS)).sort((a, b) => order(a.post, b.post));
    if (fits.length) return { do: 'ask', owner: fits[0].id, post: fits[0].post.id };
    if (!mine) return f.posts >= POSTS_MAX ? { do: 'end', why: 'often' } : { do: 'post' };
    return none;
  }
  // What I last saw of the squad I am in: the ready check that runs, and whether everybody was ready.
  function note(f, posts, me) {
    const x = f && f.on && f.in ? (posts || []).find(y => y.id === f.in.owner && y.post.id === f.in.post) : null;
    if (!x || !x.post.joined.some(j => j.tag === tagOf(me)) || (f.in.round === x.post.find.ready && !!f.in.go === x.post.find.go)) return f;
    return Object.assign({}, f, { in: Object.assign({}, f.in, { round: x.post.find.ready, go: x.post.find.go }) });
  }
  // "Anything" goes with every activity.
  const fit = (a, b) => a === b || a === 'anything' || b === 'anything';
  // Whether I could join a relic squad: null when it cracks nothing particular or I hold one of its relics (or that is
  // not known), else why not.
  function crackMiss(c, relics) {
    if (!c || !relics) return null;
    if (!relics.length) return 'You hold no ' + (c.era === 'Omnia' ? 'relic for an Omnia fissure' : c.era + ' relic') + '.';
    return c.relics.length && !common(c.relics, relics).length ? 'You hold none of the relics this squad cracks.' : null;
  }
  // My search and a friend's: the same activity, and for two relic searches the same era and difficulty and a relic
  // that both hold.
  function fitsMine(f, find, hold) {
    if (!fit(f.act, find.act)) return false;
    const a = f.crack, b = find.crack;
    if (a && b) return a.era === b.era && a.hard === b.hard && (!a.relics.length || !b.relics.length || common(a.relics, b.relics).length > 0);
    return !b || !crackMiss(b, hold ? hold(b) : null);
  }

  // Who is in a squad, for the page: [{ tag, name, bring, lead, ready }], the leader first.
  function members(p, lead) {
    const of = (tag, name, bring, isLead) => ({ tag, name, bring: bringText(bring), lead: isLead, ready: p.find.ok.includes(tag) });
    return [of(tagOf(lead.id), lead.name, p.find.bring, true)].concat(p.joined.map(j => of(j.tag, j.name, p.find.roles[j.tag], false)));
  }

  const api = { ACTS, BRINGS, TIMES, LOOK_MS, POST_MS, ASK_MS, BEHIND_MS, READY_MS, LATE_MS, BRING_MAX, POSTS_MAX, actOf, bringOf, bringText, timeText, tagOf, ERAS, RELICS_MAX, relicKey, relicList, crackOf, crackText, crackMiss, common, mineOf, fissures, fitsMine, cleanFind, start, stop, post, order, fit, join, leave, check, ready, missing, note, step, members };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSquadFinder = api;
})(typeof window !== 'undefined' ? window : globalThis);
