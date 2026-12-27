// Tests for picture cards on posts (app/js/engine/social-cards.js): what a card may hold, a build's notes left out, and
// posts with a card. Made-up ids.
'use strict';

(function (T) {
  const C = window.PantheonCards, P = window.PantheonPosts, S = window.PantheonShare, NOW = Date.UTC(2026, 11, 25, 6, 0, 0);
  const gun = { id: 'abc12345', name: 'Crit', notes: 'private words', weapon: '/Lotus/Weapons/MadeUp/Rifle', mods: [{ id: '/Lotus/Upgrades/MadeUpA', rank: 10 }, null, { id: 'javascript:1', rank: 3 }], stance: null, arcane: { id: '/Lotus/Upgrades/MadeUpB', rank: 5 } };
  const riven = { k: 'riven', type: '/Lotus/Upgrades/MadeUpRiven', name: 'Rifle Crita-visi', rank: 8, polarity: 'AP_ATTACK', mr: 12, rerolls: 14, stats: [{ text: '+120% Critical Chance', curse: false }, { text: '-30% Zoom', curse: true }] };

  T('cards: a build goes without its notes and opens with its item, name and known-shaped mods', () => {
    const c = C.ofBuild('W', gun), b = C.build(c);
    return c.k === 'build' && b.kind === 'W' && b.item === gun.weapon && b.name === 'Crit' && b.build.notes === '' && b.mods.map(m => m.id.slice(-1) + m.rank).join() === 'A10,B5' && gun.notes === 'private words'
      && C.ofBuild('W', { name: 'x' }) === null && C.ofBuild('W', Object.assign({}, gun, { extra: 'x'.repeat(9000) })) === null;
  });
  T('cards: a friend\'s card is bounded: unknown kinds, broken codes, addresses and extra fields go', () => {
    const r = C.clean(Object.assign({}, riven, { url: 'x', name: 'n\u202e'.repeat(90), rank: 99, stats: Array(9).fill({ text: 's'.repeat(99), curse: 1 }) }));
    return r.stats.length === 5 && r.stats[0].text.length === 60 && r.stats[0].curse === false && r.rank === 8 && r.name.length <= 80 && !('url' in r) && !r.name.includes('\u202e')
      && [null, 5, {}, { k: 'image', url: 'https://example.com' }, { k: 'item', id: 'https://example.com/x.png', name: 'x' }, { k: 'item', id: '/Lotus/X', name: '' }, { k: 'build', code: 'PAN1.W.x.y' }, { k: 'build', code: S.encode('W', gun) + 'x' }, { k: 'riven', name: 'x', stats: [] }].every(x => C.clean(x) === null)
      && C.clean(Object.assign({}, riven, { type: 'http://x' })).type === '' && JSON.stringify(C.clean(riven)) === JSON.stringify(riven);
  });
  T('cards: a post with a card needs no words, keeps the card when edited, and comes through a friend\'s part; without one it needs words', () => {
    const r = P.add([], { id: 'a', text: '', card: riven, now: NOW }), e = P.edit(r.list, 'a', { text: 'look', now: NOW + 1 }), got = P.clean(P.part(e.list, NOW + 2), NOW + 2).posts[0];
    return r.ok && got.text === 'look' && got.card.name === riven.name && P.edit(e.list, 'a', { text: '', now: NOW + 3 }).ok && !P.add([], { id: 'b', text: '', card: { k: 'x' }, now: NOW }).ok
      && P.clean({ updated: NOW, posts: [{ id: 'c', text: '', at: NOW, card: { k: 'x' } }] }, NOW).posts.length === 0;
  });
  T('cards: they count towards the size of all posts, and say what they are in words for a report', () => {
    const big = C.ofBuild('W', Object.assign({}, gun, { extra: 'x'.repeat(3500) }));
    let l = [];
    for (let i = 0; i < 10; i++) l = P.add(l, { id: 'p' + i, text: 'x', card: big, now: NOW + i }).list;
    return l.length === Math.floor(24000 / (C.size(big) + 1)) && l[0].id === 'p9' && C.words(riven).includes('+120% Critical Chance') && C.words(big) === 'Build: Crit' && C.words({ k: 'item', id: '/Lotus/X', name: 'Thing' }) === 'Item: Thing' && C.words(null) === '';
  });
  const M = n => '/Lotus/Upgrades/Mods/MadeUp' + n;
  const lo = { name: 'Steel Path', focus: 'Zenurik', builds: {
    frame: { name: 'Madeup Frame', build: { frame: '/Lotus/Powersuits/MadeUp', mods: [{ id: M('A'), rank: 10 }, null, { id: M('B'), rank: 3 }], aura: { id: M('Aura'), rank: 5 }, exilus: null, arcanes: [{ id: M('Arc'), rank: 5 }, null], helminth: { ability: 'Roar', slot: 3 }, polarities: { mods: ['AP_ATTACK'] } } },
    primary: { name: 'Madeup Gun', build: { weapon: '/Lotus/Weapons/MadeUp/Gun', name: 'mine', mods: [{ id: '/Lotus/Upgrades/Mods/Randomized/MadeUpRiven', rank: 0 }, { id: '/Lotus/Other/Mod', rank: 2 }], riven: { stats: [{ tag: 'x', value: 1 }] }, arcane: { id: M('Gun'), rank: 5 } } },
    companion: { name: 'Pet', build: { kind: 'companion', item: '/Lotus/Pets/MadeUp', mods: Array(10).fill({ id: M('P'), rank: 1 }) } } } };
  T('cards: a loadout goes with each slot\'s item, mods and Arcanes, not its Riven or polarities, and opens as builds the Loadout tab takes', () => {
    const c = C.ofLoadout(lo), l = C.loadout(JSON.parse(JSON.stringify(c))), f = l.slots[0], g = l.slots[1], clean = window.PantheonBuildSchema.clean;
    return JSON.stringify(C.clean(c)) === JSON.stringify(c) && !/Randomized|stats|AP_ATTACK|mine/.test(JSON.stringify(c)) && l.focus === 'Zenurik' && l.slots.map(s => s.slot).join() === 'frame,primary,companion'
      && f.build.mods[0].id === M('A') && f.build.mods[1] === null && f.build.mods[2].rank === 3 && f.build.aura.id === M('Aura') && f.build.helminth.ability === 'Roar' && g.build.mods[0] === null && g.build.mods[1].id === '/Lotus/Other/Mod' && g.build.arcane.id === M('Gun')
      && l.slots.every(s => clean(s.build)) && clean(f.build).helminth.ability === 'Roar' && l.slots[2].mods.length === 10 && C.words(c) === 'Loadout: Steel Path, Madeup Frame, Madeup Gun, Pet' && C.size(c) < 1500;
  });
  T('cards: a friend\'s loadout is bounded: other slots, addresses and made-up mods go; one with nothing in it is no card', () => {
    const c = C.clean({ k: 'loadout', name: 'x'.repeat(99), focus: 'Evil', slots: { frame: { i: 'https://example.com', n: 'x' }, primary: { i: '/Lotus/Gun', n: '<b>', m: [['../../x', 1], ['Mods/Ok', 99], 'x', null], h: 5, evil: 1 }, attic: { i: '/Lotus/X' } }, evil: 1 });
    return c.name.length === 60 && c.focus === '' && Object.keys(c.slots).join() === 'primary' && JSON.stringify(c.slots.primary.m) === '[0,["Mods/Ok",10]]' && !JSON.stringify(c).includes('evil')
      && C.clean({ k: 'loadout', slots: {} }) === null && C.clean({ k: 'loadout' }) === null && C.ofLoadout({ name: 'x', builds: {} }) === null;
  });
  T('cards: an alert passed on is a line, the item it is about and its times, each bounded', () => {
    const c = C.clean({ k: 'alert', text: 'Baro sells Madeup\u202e Mod', item: 'Madeup Mod', from: 0, to: NOW, url: 'x' }), odd = C.clean({ k: 'alert', text: 'x'.repeat(500), item: 7, from: 'soon', to: -5 });
    return c.to === NOW && !c.text.includes('\u202e') && !('url' in c) && odd.text.length === 200 && odd.item === '' && odd.from === 0 && odd.to === 0 && C.clean({ k: 'alert', text: '' }) === null && C.words(c).startsWith('Alert: Baro');
  });
})(window.PantheonTest);
