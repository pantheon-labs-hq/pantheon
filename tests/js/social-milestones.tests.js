// Tests for automatic posts (app/js/engine/social-milestones.js): what counts as reached, that nothing from before is
// posted, the day's limit, and the mark on a post. Made-up items. The flow is in feed-flow.node.js.
'use strict';

(function (T) {
  const M = window.PantheonMilestones, P = window.PantheonPosts, NOW = Date.UTC(2026, 11, 25, 9, 0, 0), H = 3600000;
  const W = '/Lotus/Powersuits/Madeup/MadeupPrime', C = '/Lotus/Types/Recipes/WarframeRecipes/MadeupPrimeChassisComponent', G = '/Lotus/Weapons/Madeup/PrimeGun', B = '/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeGunBarrel';
  const recipes = [{ uniqueName: '/Lotus/r/W', resultType: W, ingredients: [{ ItemType: C, ItemCount: 1 }, { ItemType: '/Lotus/Types/Items/MiscItems/OrokinCell', ItemCount: 5 }] }, { uniqueName: '/Lotus/r/C', resultType: C, ingredients: [] },
    { uniqueName: '/Lotus/r/G', resultType: G, ingredients: [{ ItemType: B, ItemCount: 2 }] }, { uniqueName: '/Lotus/r/X', resultType: '/Lotus/x', ingredients: [] }, { uniqueName: '/Lotus/r/A', resultType: '/Lotus/ak', ingredients: [{ ItemType: G, ItemCount: 1 }, { ItemType: G, ItemCount: 1 }] }];
  const nameOf = id => ({ [W]: 'Madeup Prime', [G]: 'Madeup Gun Prime', '/Lotus/x': 'Madeup', '/Lotus/ak': 'Madeup Pair Prime' }[id] || '');
  const sets = own => M.primeSets({ recipes, nameOf, owned: id => own[id] || 0 });
  const done = own => sets(own).done.map(x => x.name).join();
  const none = () => ({ list: [], at: NOW });
  const seen = (o) => Object.assign({ acc: 'a', rank: 12, sets: sets({}), missions: none, now: NOW }, o);

  T('milestones: a Prime set is finished when the item is owned, or its blueprint and every part, as many as it takes; a part may be its blueprint; resources do not count', () =>
    done({}) === '' && done({ [W]: 1 }) === 'Madeup Prime' && done({ '/Lotus/r/W': 1 }) === '' && done({ '/Lotus/r/W': 1, [C]: 1 }) === 'Madeup Prime' && done({ '/Lotus/r/W': 1, '/Lotus/r/C': 1 }) === 'Madeup Prime' && done({ [C]: 1 }) === ''
      && done({ '/Lotus/r/G': 1, [B]: 1 }) === '' && done({ '/Lotus/r/G': 1, [B]: 2 }) === 'Madeup Gun Prime' && done({ '/Lotus/x': 1 }) === '' && sets({}).all.length === 3
      && done({ '/Lotus/r/A': 1, [G]: 1 }) === 'Madeup Gun Prime' && done({ '/Lotus/r/A': 1, [G]: 2 }) === 'Madeup Gun Prime,Madeup Pair Prime');

  T('milestones: the first look posts nothing, nor does another account; then each thing once', () => {
    const a = M.compare(null, seen({ sets: sets({ [W]: 1 }) })), b = M.compare(a.base, seen({ rank: 13, sets: sets({ [W]: 1, [G]: 1 }) })), again = M.compare(b.base, seen({ rank: 13, sets: sets({ [W]: 1, [G]: 1 }) }));
    const sold = M.compare(b.base, seen({ rank: 13, sets: sets({}) })), back = M.compare(sold.base, seen({ rank: 13, sets: sets({ [W]: 1 }) }));
    return !a.news.length && b.news.map(n => n.text).join('|') === 'Reached Mastery Rank 13.|Completed Madeup Gun Prime.' && b.news[1].item.id === G && !again.news.length && !back.news.length
      && !M.compare(b.base, seen({ acc: 'other', rank: 30 })).news.length && !M.compare(b.base, seen({ rank: null, sets: null })).news.length && M.compare(Object.assign({}, b.base, { rank: 30 }), seen({ rank: 31 })).news[0].text === 'Reached Legendary Rank 1.';
  });
  T('milestones: a set the game data did not know at the last look is noted, not posted', () => {
    const a = M.compare(null, seen({ sets: { all: ['Old Prime'], done: [] } })), b = M.compare(a.base, seen({ sets: { all: ['Old Prime', 'New Prime'], done: [{ id: '/n', name: 'New Prime' }] } }));
    return !b.news.length && b.base.sets.join() === 'New Prime' && M.compare(a.base, seen({ sets: { all: ['Old Prime'], done: [{ id: '/o', name: 'Old Prime' }] } })).news.length === 1;
  });
  T('milestones: rare drops are the player\'s own relic\'s rare reward and a Legendary mod a mission brought; each mission is looked at once, ten minutes after its end', () => {
    const o = { now: NOW, rare: (r, x) => (r === 'R1' && x === 'gold' ? { id: '/gold', name: 'Madeup Prime Barrel' } : null), legendary: id => (id === '/leg' ? { id, name: 'Primed Madeup' } : null) };
    const m = [{ endedAt: NOW - 60000, fissure: { relics: ['R1'], rewards: ['gold'] } }, { endedAt: NOW - H, fissure: { relics: ['R1'], rewards: ['gold', 'bronze'] }, confidence: 'full', changes: { 'RawUpgrades|/leg': [null, 1], 'RawUpgrades|/plain': [0, 2] } }, { endedAt: NOW - 9 * H, confidence: 'full', changes: { 'RawUpgrades|/leg': [0, 1] } }];
    const d = M.drops(m, NOW - 2 * H, o), later = M.drops(m, d.at, Object.assign({}, o, { now: NOW + H }));
    const spent = M.drops([{ endedAt: NOW - H, confidence: 'full', changes: { 'RawUpgrades|/leg': [3, 1] } }, { endedAt: NOW - H, confidence: 'none', changes: { 'RawUpgrades|/leg': [0, 1] } }, { endedAt: NOW - H, fissure: { relics: ['R1', 'R2'], rewards: ['gold'] } }], 0, o);
    return d.list.map(x => x.name).join() === 'Madeup Prime Barrel,Primed Madeup' && d.at === NOW - H && d.wait && later.list.length === 1 && !later.wait && !spent.list.length;
  });
  T('milestones: only kinds switched on go, and at most five a day', () => {
    const news = [{ kind: 'set' }, { kind: 'rank' }, { kind: 'drop' }], c = (on, posted) => M.choose(news, on, posted, NOW).go.map(n => n.kind).join();
    return c({ rank: true }) === 'rank' && c(null) === '' && c({ set: true, rank: true, drop: true }, [NOW - H, NOW - H, NOW - H, NOW - H]) === 'set' && c({ set: true, rank: true, drop: true }, Array(5).fill(NOW - 25 * H)) === 'set,rank,drop';
  });
  T('milestones: a post Pantheon wrote carries its kind to friends; a made-up kind is dropped; an edit keeps it', () => {
    const r = P.add([], { id: 'x', text: 'Reached Mastery Rank 13.', auto: 'rank', now: NOW }), odd = P.add([], { id: 'y', text: 'a', auto: 'toString', now: NOW });
    const got = P.clean(P.part(r.list, NOW), NOW).posts[0];
    return got.auto === 'rank' && !('auto' in odd.post) && !('auto' in P.clean({ posts: [Object.assign({}, r.post, { auto: '<b>' })], updated: NOW }, NOW).posts[0]) && P.edit(r.list, 'x', { text: 'b', now: NOW }).list[0].auto === 'rank';
  });
})(window.PantheonTest);
