// Tests for the trade list and the link between two friends (app/js/engine/social-link.js, 2026-12-25): what counts as
// spare, marks, what a friend gets, matching, the link's states (both must say yes; late mail changes nothing), when a
// list goes out, a friend's list cleaned, and the trade card of posts. Made-up items and friends.
'use strict';

(function (T) {
  const L = window.PantheonLink, E = window.PantheonEnvelope, C = window.PantheonCards;
  const MOD = '/Lotus/Upgrades/Mods/Rifle/Made', ARC = '/Lotus/Upgrades/CosmeticEnhancers/Offensive/Made', PART = '/Lotus/Types/Recipes/Weapons/WeaponParts/MadePrimeBarrel', REL = '/Lotus/Types/Game/Projections/T4VoidProjectionMadeBronze', GEM = '/Lotus/Types/Items/Gems/Made';
  const one = (row, keep) => { const s = L.surplusOf([Object.assign({ name: 'Made', use: 0 }, row)], keep); return s.length ? [s[0].n, s[0].rank] : null; };
  const g = (rank, count, installed) => ({ rank, count, installed: !!installed });
  const A = 'A'.repeat(22), B = 'B'.repeat(22), D = 'D'.repeat(22), NOW = 1.8e12, DAY = 86400000;

  T('trade list: kinds by id and name', () => [[MOD, 'x', 'mods'], [ARC, 'x', 'arcanes'], [REL, 'x', 'relics'], [PART, 'Made Prime Barrel', 'prime'], [GEM, 'x', 'other'], ['/Lotus/Powersuits/Frost/IceSpikeAugmentCard', 'x', 'mods']].every(x => L.kindOf(x[0], x[1]) === x[2]));
  T('trade list: a mod keeps its best copy; one fitted in a build is that copy, and is never offered', () =>
    String(one({ id: MOD, held: 5, groups: [g(10, 1), g(0, 4)] })) === '4,0' && String(one({ id: MOD, held: 5, groups: [g(10, 1, true), g(0, 4)] })) === '4,0'
      && String(one({ id: MOD, held: 3, groups: [g(10, 2), g(3, 1)] })) === '2,10' && one({ id: MOD, held: 1, groups: [g(0, 1)] }) === null && one({ id: MOD, held: 2, groups: [g(5, 2, true)] }) === null);
  T('trade list: an arcane keeps one full set (21 copies to rank 5) unless one is at the top; a ranked copy counts for its copies', () =>
    L.copiesFor(5) === 21 && one({ id: ARC, held: 21, top: 5, groups: [g(0, 21)] }) === null && String(one({ id: ARC, held: 25, top: 5, groups: [g(0, 25)] })) === '4,0'
      && String(one({ id: ARC, held: 8, top: 5, groups: [g(5, 1), g(0, 7)] })) === '7,0' && String(one({ id: ARC, held: 3, top: 5, groups: [g(5, 1, true), g(5, 2)] })) === '2,5'
      && String(one({ id: ARC, held: 13, top: 5, groups: [g(3, 1), g(0, 12)] })) === '1,0');
  T('trade list: a Prime part keeps one set\'s count until the item is mastered; relics keep five; goals\' use comes off; the numbers can be changed', () =>
    String(one({ id: PART, name: 'Made Prime Barrel', held: 5, setNeed: 2 })) === '3,0' && String(one({ id: PART, name: 'Made Prime Barrel', held: 5, setNeed: 2, mastered: true })) === '5,0'
      && String(one({ id: PART, name: 'Made Prime Barrel', held: 5, setNeed: 2, use: 4 })) === '1,0' && one({ id: REL, held: 5 }) === null && String(one({ id: REL, held: 9 })) === '4,0'
      && String(one({ id: REL, held: 9 }, { relics: 0 })) === '9,0' && String(one({ id: GEM, held: 9, use: 3 })) === '6,0' && L.cleanKeep({ mods: '', relics: -4, other: 5000 }).mods === 1 && L.cleanKeep({ relics: -4 }).relics === 0);

  const spare = [{ id: MOD, name: 'M', kind: 'mods', n: 4, rank: 3 }, { id: GEM, name: 'G', kind: 'other', n: 9, rank: 0 }, { id: REL, name: 'R', kind: 'relics', n: 2, rank: 0 }, { id: PART, name: 'P', kind: 'prime', n: 1, rank: 0 }];
  T('trade list: only what is marked to trade or give away is offered, up to the player\'s own limit, in the kinds chosen', () => {
    const marks = L.cleanMarks({ [MOD]: { m: 'trade', max: 2 }, [GEM]: { m: 'give' }, [REL]: { m: 'keep' }, bad: { m: 'trade' }, [ARC]: { m: 'sell' } });
    return Object.keys(marks).length === 3 && JSON.stringify(L.offerOf(spare, marks)) === JSON.stringify([{ i: MOD, n: 2, r: 3 }, { i: GEM, n: 9, g: 1 }]) && L.offerOf(spare, marks, ['other']).length === 1 && L.offerOf(spare, {}).length === 0;
  });
  T('link: needs are the goals\' tradeable parts, then the wishlist, each once; done goals are left out', () => {
    const n = L.needsOf([{ goal: { item: '/Lotus/Weapons/Made' }, missing: [{ id: PART, count: 2 }, { id: '/Lotus/x', count: 5 }] }, { done: true, goal: { item: '/Lotus/y' }, missing: [{ id: GEM, count: 1 }] }], [{ id: PART, n: 1 }, { id: MOD, n: 3 }, { id: null, n: 1 }], id => id !== '/Lotus/x');
    return JSON.stringify(n) === JSON.stringify([{ i: PART, n: 2, f: '/Lotus/Weapons/Made' }, { i: MOD, n: 3 }]);
  });
  T('link: matches put goals first, then the wishlist, then what they own none of; a relic that holds a needed part counts', () => {
    const offer = [{ i: GEM, n: 1 }, { i: ARC, n: 1 }, { i: MOD, n: 1, g: 1 }, { i: REL, n: 6 }], nameOf = i => i.split('/').pop();
    const needs = L.withRelics(offer, [{ i: MOD, n: 1 }, { i: PART, n: 2, f: '/Lotus/F' }], nameOf, id => (id === REL ? ['Other', 'MadePrimeBarrel'] : []));
    const m = L.match(offer, needs, [ARC], nameOf);
    return m.map(x => x.i).join() === [REL, MOD, ARC, GEM].join() && m[0].need.via === 'MadePrimeBarrel' && m[0].need.f === '/Lotus/F' && m[1].g && m[2].lack && !m[3].need;
  });
  T('link: a friend\'s list is bounded and cleaned; a list out of shape is refused', () => {
    const c = L.clean({ offer: [{ i: MOD, n: -5, r: 99, g: 'yes', x: 1 }, { i: MOD, n: 2 }, { i: 'javascript:1', n: 1 }, null].concat(Array.from({ length: 1500 }, (_, k) => ({ i: '/Lotus/k' + k, n: 1 }))), needs: [{ i: PART, n: 1e9, f: '<b>' }], lacks: [GEM, GEM, 4], read: NOW * 2 }, NOW);
    return JSON.stringify(c.offer[0]) === JSON.stringify({ i: MOD, n: 1, r: 10 }) && c.offer.length <= L.OFFER_MAX && JSON.stringify(c.needs) === JSON.stringify([{ i: PART, n: 9999 }]) && c.lacks.length === 1 && c.read === NOW
      && L.clean({ offer: [] }, NOW) === null && L.clean(null, NOW) === null;
  });

  T('link: one asks, the other agrees; a yes to nothing, or with another id, changes nothing', () => {
    const a = L.ask({}, 'bo', A, ['mods', 'nope'], 'k', NOW), b = L.onAsk({}, 'ana', A, NOW).links;
    return a.bo.state === 'asked' && a.bo.kinds.join() === 'mods' && b.ana.state === 'asking' && L.agree(b, 'ana', ['relics'], 'k', NOW).ana.state === 'on' && L.agree({}, 'ana', [], 'k', NOW).ana === undefined
      && L.onOk(a, 'bo', A, NOW).bo.state === 'on' && L.onOk(a, 'bo', D, NOW) === a && Object.keys(L.onOk({}, 'bo', A, NOW)).length === 0 && !L.takes(b, 'ana', A) && L.takes(a, 'bo', A) && !L.takes(a, 'bo', D);
  });
  T('link: both ask at once: linked, and either id counts; an old ask of mine is not a yes', () => {
    const a = L.onAsk(L.ask({}, 'bo', A, ['mods'], 'k', NOW), 'bo', B, NOW + 5).links, old = L.onAsk(L.ask({}, 'bo', A, [], 'k', NOW), 'bo', B, NOW + L.ASK_MS).links;
    return a.bo.state === 'on' && L.takes(a, 'bo', A) && L.takes(a, 'bo', B) && old.bo.state === 'asking' && L.onEnd(a, 'bo', B, NOW).drop;
  });
  T('link: an end with the right id ends it and their list goes; a late one from a link before does not', () => {
    const on = { bo: { state: 'on', ids: [B], kinds: [], at: NOW } }, e = L.onEnd(on, 'bo', B, NOW), late = L.onEnd(on, 'bo', A, NOW), again = L.onAsk(on, 'bo', D, NOW);
    return e.drop && e.links.bo.state === 'ended' && !late.drop && late.links === on && again.drop && again.links.bo.state === 'asking' && !L.onAsk(on, 'bo', B, NOW).drop
      && L.onEnd(L.ask({}, 'bo', A, [], 'k', NOW), 'bo', A, NOW).links.bo === undefined;
  });
  T('link: tidy drops links with those who are no friends, and asks after 30 days; a link that is on stays', () => {
    const l = { a: { state: 'on', ids: [A], at: 0 }, b: { state: 'asking', ids: [B], at: NOW - 31 * DAY }, c: { state: 'on', ids: [D], at: NOW } };
    return Object.keys(L.tidy(l, id => id !== 'c', NOW)).join() === 'a' && L.count(l) === 3;
  });
  T('link: a list goes at once the first time and after a change of mine, by play at most every 2 hours (a day when not heard from), and every 5 days unchanged', () => {
    const H = 3600000, on = (h, ago) => ({ state: 'on', sent: h ? { h, at: NOW - ago } : undefined }), d = (l, h, soon, heard) => L.due(l, h, NOW, soon, heard === undefined ? NOW : heard);
    return d(on(), 'x') && d(on('a', 1), 'b', true) && !d(on('a', H), 'b') && d(on('a', 3 * H), 'b') && !d(on('a', 3 * H), 'b', false, NOW - 2 * DAY) && d(on('a', 25 * H), 'b', false, 0)
      && !d(on('a', 4 * DAY), 'a', true) && d(on('a', 6 * DAY), 'a') && !L.due({ state: 'asked' }, 'x', NOW, true, NOW);
  });
  T('link: the mail kinds check their fields', () => {
    const read = (k, d) => E.readContent(E.contentBytes(k, d));
    return read('link.ask', { id: A }).ok && !read('link.ask', { id: 'x' }).ok && read('link.list', { id: A, offer: [], needs: [], lacks: [], read: 5 }).ok && !read('link.list', { id: A, offer: 'x', needs: [], lacks: [], read: 5 }).ok
      && !read('link.list', { id: A, offer: new Array(1001).fill(0), needs: [], lacks: [], read: 5 }).ok && !('extra' in read('link.end', { id: A, extra: 1 }).data);
  });
  T('trade card: both sides cleaned, 20 a side, words for a report; an empty one is no card; it makes a post without text', () => {
    const c = C.clean({ k: 'trade', want: [{ i: PART, t: 'Made <b>Prime', n: 0, g: 1 }, { i: PART, t: 'twice' }, { i: 'x', t: 'x' }], have: Array.from({ length: 30 }, (_, k) => ({ i: '/Lotus/k' + k, t: 'K' + k, n: 2, r: 3, g: 1 })), more: 1 });
    const p = window.PantheonPosts.add([], { id: 'a', text: '', tag: 'trade', card: c, now: NOW });
    return c.want.length === 1 && c.want[0].n === 1 && !('g' in c.want[0]) && c.have.length === 20 && c.have[0].g === 1 && c.have[0].r === 3 && !c.more && /^Wants: Made .*Has: 2 x K0/.test(C.words(c)) && C.clean({ k: 'trade', want: [], have: [] }) === null
      && p.ok && p.post.tag === 'trade' && p.post.card.k === 'trade';
  });
})(window.PantheonTest);
