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
  // ---- map replays (engine/replay-card.js makes and checks them; replay-card.tests.js has the harmful ones) ----
  const R = window.PantheonReplayCard, replay = name => { const q = []; for (let i = 0; i < 700; i++) q.push(i ? (i * 7) % 5 : 20, i ? (i * 3) % 4 : 20, 1); return { k: 'replay', v: 1, name, type: 'Survival', at: 1700000000000 - 1700000000000 % 60000, s: 900, w: 500, h: 400, floor: R.runs(new Uint8Array(200000), 500, 400), walls: R.runs(new Uint8Array(200000), 500, 400), path: [R.pack(q.map((v, i) => (i % 3 === 2 ? v : i < 2 ? 2 * v : i % 6 < 3 ? 2 * v : 0)))], doors: [], events: [['reward', 60, 30, 30]] }; };
  T('cards: a map replay goes on a post whole; one too large or broken keeps its title, another version is no card', () => {
    const c = C.clean(replay('Made-up Node')), big = Object.assign(replay('Big'), { floor: 'A'.repeat(17000) });
    return R.full(c) && C.words(c) === 'Map replay: Made-up Node' && !R.full(C.clean(big)) && C.clean(big).name === 'Big' && C.clean(Object.assign(replay('x'), { v: 2 })) === null && !R.full(C.slim(c)) && C.slim(c).name === 'Made-up Node' && C.slim({ k: 'item', id: '/Lotus/X', name: 'X' }).k === 'item';
  });
  T('cards: only the two newest replays of a player stay whole, and none pushes other posts out', () => {
    const P = window.PantheonPosts, at = 1700000000000; let list = [];
    for (let i = 0; i < 5; i++) list = P.add(list, { id: 'r' + i, text: 'post ' + i, tag: 'mission', card: replay('Node ' + i), now: at + i }).list;
    for (let i = 0; i < 20; i++) list = P.add(list, { id: 't' + i, text: 'x'.repeat(900), tag: '', now: at + 10 + i }).list;
    const got = list.filter(p => p.card);
    return got.length === 5 && got.map(p => (R.full(p.card) ? 1 : 0)).join('') === '11000' && got[4].card.name === 'Node 0' && list.length === 25;
  });
  T('cards: a loadout carries what its Warframe brings: a weapon, a companion and a second body, each opened as its own kind', () => {
    const E = { exalted: { name: 'Madeup Blade', build: { weapon: '/Lotus/Powersuits/MadeUp/Blade', mods: [{ id: M('X'), rank: 5 }], stance: { id: M('St'), rank: 3 }, exilus: null, arcane: { id: M('Ar'), rank: 5 } } },
      exalted2: { name: 'Madeup Pet', build: { kind: 'companion', item: '/Lotus/Powersuits/MadeUp/Pet', mods: Array(10).fill({ id: M('P'), rank: 1 }) } }, exalted3: { name: 'Madeup Shade', build: { frame: '/Lotus/Powersuits/MadeUp/Shade', mods: [], aura: { id: M('Aura'), rank: 2 }, arcanes: [], helminth: { ability: 'Roar', slot: 1 } } } };
    const c = C.ofLoadout(Object.assign({}, lo, { builds: Object.assign({}, lo.builds, E) })), l = C.loadout(JSON.parse(JSON.stringify(c))), at = k => l.slots.find(s => s.slot === k).build, old = C.clean({ k: 'loadout', name: 'x', slots: { exalted: { i: '/Lotus/X', t: 'evil' }, frame: { i: '/Lotus/Y', t: 'F' } }, less: 'x' });
    return l.slots.map(s => s.slot).join() === 'frame,exalted,exalted2,exalted3,primary,companion' && at('exalted').weapon && at('exalted').stance.rank === 3 && at('exalted').arcane.rank === 5 && at('exalted2').kind === 'companion' && at('exalted2').mods.length === 10
      && at('exalted3').frame && at('exalted3').aura.rank === 2 && at('exalted3').helminth.ability === 'Roar' && l.slots.every(s => window.PantheonBuildSchema.clean(s.build)) && l.less === 0 && !('t' in old.slots.exalted) && !('t' in old.slots.frame) && !('less' in old);
  });
  T('cards: a loadout too large for a post leaves out exalted items from the end and says how many', () => {
    const long = n => Array(12).fill({ id: '/Lotus/Upgrades/' + 'M'.repeat(60) + n, rank: 10 }), w = n => ({ name: 'n' + n, build: { weapon: '/Lotus/Weapons/' + n, mods: long(n) } });
    const c = C.ofLoadout({ name: 'Big', focus: '', builds: { frame: { name: 'f', build: { frame: '/Lotus/F', mods: long('f') } }, primary: w('a'), secondary: w('b'), melee: w('c'), exalted: w('x'), exalted2: w('y'), exalted3: w('z') } });
    const kept = c ? ['exalted', 'exalted2', 'exalted3'].filter(k => c.slots[k]) : [];
    return !!c && c.less > 0 && kept.length + c.less === 3 && !kept.includes('exalted3') && !!c.slots.melee && C.size(c) <= C.SIZE_MAX && C.loadout(c).less === c.less;
  });
  // ---- finished figures, for the posts page ----
  const given = { n: ['Shot', 'Burst'], r: [['critChance', 25.004, 30], ['Slash', 40], ['a1', 99, 120]], p: [['frame', 0, 'every', 12.5, 20], ['companion', -1, 'multishot', 1]] };
  T('cards: a loadout\'s figures open with their names, both columns, and the part of the loadout each comes from', () => {
    const c = C.withFigures(C.ofLoadout(lo), { primary: given, attic: given }), l = C.loadout(JSON.parse(JSON.stringify(c))), at = k => l.slots.find(s => s.slot === k), f = at('primary').figures, r = f.rows, p = f.parts;
    return !at('frame').figures && r.length === 3 && r[0].label === 'Critical chance' && r[0].unit === '%' && r[0].value === 25 && r[0].full === 30 && r[1].label === 'Slash' && r[1].full === 40 && r[2].label === 'Burst: damage'
      && p.length === 2 && p[0].id === at('frame').mods[0].id && p[0].arsenal === 12.5 && p[0].allOn === 20 && p[1].id === at('companion').item && p[1].rank === null && p[1].name === 'Pet' && p[1].allOn === 1;
  });
  T('cards: a friend\'s figures are bounded: unknown lines, odd numbers, long names and other places go', () => {
    const f = { n: Array(20).fill('<b>\u202e' + 'x'.repeat(99)), r: [['constructor', 1], ['__proto__', 1], ['evil', 1], ['critChance', 'x', NaN], ['health', 1e300, 5], 'x', null].concat(Array(60).fill(['Heat', 1])), p: [['attic', 0, 'Heat', 1], ['frame', 1.5, 'Heat', 1], ['frame', 99, 'Heat', 1], ['frame', 11, 'Heat', 1]].concat(Array(40).fill(['frame', 0, 'Heat', 1])), evil: 1 };
    const c = C.clean(Object.assign({}, C.ofLoadout(lo), { slots: Object.assign({}, C.ofLoadout(lo).slots, { primary: Object.assign({}, C.ofLoadout(lo).slots.primary, { f }) }) })), g = c.slots.primary.f, l = C.loadout(c);
    return g.r.length <= 24 && g.p.length <= 12 && g.n.length === 8 && g.n.every(x => x.length <= 30 && !x.includes('\u202e')) && JSON.stringify(g.r.slice(0, 2)) === '[["critChance",0],["health",0,5]]' && !JSON.stringify(c).includes('evil')
      && l.slots.find(s => s.slot === 'primary').figures.parts.every(p => p.slot === 'frame' && p.id) && !('f' in C.clean({ k: 'loadout', slots: { primary: { i: '/Lotus/Gun', f: { r: [['evil', 1]] } } } }).slots.primary);
  });
  T('cards: figures that don\'t fit in a post go, the items and their mods stay', () => {
    const long = n => Array(12).fill({ id: '/Lotus/Upgrades/' + 'M'.repeat(60) + n, rank: 10 }), w = n => ({ name: 'n' + n, build: { weapon: '/Lotus/Weapons/' + n, mods: long(n) } });
    const card = C.ofLoadout({ name: 'Big', focus: '', builds: { frame: { name: 'f', build: { frame: '/Lotus/F', mods: long('f') } }, primary: w('a'), secondary: w('b'), melee: w('c'), exalted: w('x') } });
    const many = { n: Array(8).fill('y'.repeat(30)), r: Array(24).fill(['critChance', 123456.78, 234567.89]) }, c = C.withFigures(card, { frame: many, exalted: many, primary: many, secondary: many, melee: many }), have = Object.values(c.slots).filter(s => s.f).length;
    return C.size(c) <= C.SIZE_MAX && have > 0 && have < 5 && Object.keys(c.slots).join() === Object.keys(card.slots).join() && c.slots.melee.m.length === 12 && C.withFigures(card, {}) === card && C.withFigures(null, { frame: many }) === null;
  });
  T('cards: figures never push an older post out: they go from the oldest loadouts first', () => {
    const P = window.PantheonPosts, plain = C.ofLoadout(lo), f = { n: [], r: Array(24).fill(['critChance', 123456.78, 234567.89]) }, full = C.withFigures(plain, { frame: f, primary: f, companion: f });
    const put = card => { let l = []; for (let i = 0; i < 30; i++) l = P.add(l, { id: 'p' + i, text: '', now: NOW + i, card }).list; return l; }, a = put(plain), b = put(full), has = b.map(p => Object.values(p.card.slots).some(s => s.f));
    return a.length === b.length && has[0] && !has[has.length - 1] && has.lastIndexOf(true) < has.indexOf(false) && b.reduce((n, p) => n + C.size(p.card), 0) <= P.TOTAL_MAX && C.size(C.bare(full)) === C.size(plain) && C.bare(plain) === plain;
  });
})(window.PantheonTest);
