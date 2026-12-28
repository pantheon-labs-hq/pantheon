// Tests for the words of what happens in a map tile (app/js/engine/tile-tags.js). Made-up tags.
'use strict';

(function (T) {
  const P = window.PantheonTileTags;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const kinds = [{ id: 'spy-vault', name: 'Spy vault', missions: ['MT_INTEL'], about: '' }, { id: 'start', name: 'Start', missions: [], about: '' }];
  const tag = (kind, n, of, by, more) => Object.assign({ kind, mission: 'MT_INTEL', label: '', by: by || '', n, of }, more);

  T('Tile tags: seen once, a possible spot, always here, and a person\'s word above them all', () => {
    eq([tag('start', 1, 1), tag('start', 2, 2), tag('start', 3, 3), tag('start', 4, 5), tag('start', 3, 9), tag('start', 0, 0, 'yes'), tag('start', 9, 9, 'no')].map(P.sure),
      ['seen once', 'possible spot, 2 of 2 missions', 'always here', 'always here', 'possible spot, 3 of 9 missions', 'confirmed', 'wrong']);
    return true;
  });
  T('Tile tags: a line in plain words, with the mission\'s name in the game; a kind from a newer version reads without its code', () => {
    eq(P.line(kinds, tag('spy-vault', 3, 3, '', { label: 'A' })), 'Spy vault A (Spy): always here');
    eq(P.line(kinds, tag('odd-thing', 1, 4, '', { mission: '' })), 'Odd thing: seen once');
    return true;
  });
  T('Tile tags: a person\'s first, then the most seen, the wrong ones last and not on the tile\'s card', () => {
    const all = [tag('start', 9, 9, 'no'), tag('start', 1, 9), tag('spy-vault', 5, 9), tag('spy-vault', 0, 9, 'yes', { label: 'B' }), tag('spy-vault', 1, 1, '', { mission: '' })];
    eq(P.ordered(all).map(t => t.n), [0, 5, 1, 1, 9]);
    eq(P.names(kinds, all), ['Spy vault B', 'Spy vault', 'Start']); eq(P.names(kinds, undefined), []);
    return true;
  });
  T('Tile tags: tiles with a tag nobody judged wait, the most seen first', () => {
    const all = { a: [tag('start', 1, 1)], b: [tag('start', 4, 4)], c: [tag('start', 8, 8, 'yes')], d: [tag('start', 9, 9, 'no')] };
    eq([P.waiting(all), P.waiting(all, new Set(['b'])), P.waiting(null)], [['b', 'a'], ['a'], []]);
    return true;
  });
  T('Tile tags: a kind is offered for its own missions, else for any; a label is up to 8 letters or digits', () => {
    eq(P.missionsFor(kinds, 'spy-vault', ['MT_DEFENSE']), [{ code: 'MT_INTEL', name: 'Spy' }]);
    eq(P.missionsFor(kinds, 'start', ['MT_INTEL', 'MT_DEFENSE']).map(m => m.name), ['Any mission', 'Defense', 'Spy']);
    eq([' b ', '', '12', 'too long a one', 'a-b'].map(P.label), ['B', '', '12', null, null]);
    return true;
  });
  T('Tile tags: every tile has a general kind, by its shape until a person chose one; it is not listed among what happens there', () => {
    const more = [...kinds, { id: 'hallway', name: 'Hallway', missions: [], about: '', shape: true }, { id: 'big-room', name: 'Big room', missions: [], about: '', shape: true }], chosen = [tag('big-room', 0, 0, 'yes', { mission: '' }), tag('start', 1, 1)];
    eq([P.shapeOf(more, { shape: 'hallway' }, []), P.shapeOf(more, { shape: 'hallway' }, chosen), P.shapeOf(more, {}, []), P.shapeOf(more, { shape: 'start' }, [])], [{ kind: 'hallway', name: 'Hallway', by: '' }, { kind: 'big-room', name: 'Big room', by: 'yes' }, null, null]);
    eq(P.names(more, chosen), ['Start']);
    return true;
  });
  T('Tile tags: other players\u2019 tags join the own; the player\u2019s word stands, the maintainer\u2019s stands over what missions taught', () => {
    const own = [tag('spy-vault', 1, 2, '', { label: 'A', at: [1, 1] }), tag('start', 0, 0, 'no', { mission: '' })];
    const all = P.joined(own, [{ kind: 'spy-vault', mission: 'MT_INTEL', label: 'A', votes: 0, at: [4, 5] }, { kind: 'start', votes: 3 }, { kind: 'extraction', votes: 4, often: 80 }, null, { kind: 7 }]);
    eq(all.map(t => [t.kind, t.by, P.spotsShown(t).length]), [['spy-vault', 'maker', 1], ['start', 'no', 0], ['extraction', 'others', 0]]);
    eq(P.shown(kinds, all).map(P.sure), ['confirmed by Pantheon\u2019s maker', 'from the maps of 4 players, in about 80% of their missions there']);
    eq(own[0].by, ''); eq(P.joined(null, undefined), []);
    const more = [...kinds, { id: 'hallway', name: 'Hallway', missions: [], about: '', shape: true }]; eq(P.shapeOf(more, { shape: 'x' }, P.joined([], [{ kind: 'hallway', votes: 0 }])).kind, 'hallway');
    return true;
  });
  T('Tile tags: a tag\u2019s exact spots, how sure each is, and how many a line says', () => {
    const t = tag('spy-vault', 4, 5, 'yes', { spots: [[-40, 9, 0, 0, 1], [12, 1, 3, 1, 0], [30, 2, 1, 0, 0], [60, -30, 2, 0, 2]] });
    eq(P.spots(t).map(P.spotSure), ['you put or confirmed it here', 'seen here in 3 missions', 'seen here once, where you stood', 'you said it is not here']);
    eq([P.spots(t).map(P.spotWeak), P.spotsShown(t).length, P.spotsShown(Object.assign({}, t, { by: 'no' })).length], [[false, false, true, false], 3, 0]);
    eq(P.line(kinds, t), 'Spy vault (Spy): confirmed, 3 spots'); eq([P.spots(null), P.spots({}), P.spots({ spots: [null, ['a', 2]] })], [[], [], []]);
    return true;
  });
  T('Tile tags: other players\u2019 spots stand beside the own, but not where the player has one or said there is none', () => {
    const own = [tag('spy-vault', 2, 2, '', { spots: [[0, 0, 2, 0, 0], [50, 0, 1, 0, 2]] })], all = P.joined(own, [{ kind: 'spy-vault', mission: 'MT_INTEL', votes: 4, at: [5, 5], spots: [[5, 5, 0], [55, 4, 3], [90, 0, 3], [120, 0, 0]] }, { kind: 'start', votes: 3, at: [7, 8] }]);
    eq(P.spotsShown(all[0]).map(s => [s.x, s.by, s.n]), [[0, '', 2], [90, 'others', 3], [120, 'maker', 0]]); eq(P.spots(all[1]), [{ x: 7, y: 8, n: 3, own: false, by: 'others' }]); eq(own[0].spots.length, 2);
    return true;
  });
})(window.PantheonTest);
