// Tests for the rules of correcting map tiles (app/js/engine/tile-fix.js): a map's rooms out of their runs, what the reader
// saw at a border in words, a line as it is sent, and the words of the maps. Made-up maps.
'use strict';

(function (T) {
  const F = window.PantheonTileFix;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };

  T('Correcting tiles: the rooms come out of their runs, each with its size and a place inside it, and a run too long ends with the map', () => {
    const all = F.cells([0, 5, 3, 2, 0, 2, 3, 3, 7, 1, 0, 90], 4, 4);
    eq([...all], [0, 0, 0, 0, 0, 3, 3, 0, 0, 3, 3, 3, 7, 0, 0, 0]);
    eq(F.rooms(all, 4).map(r => [r.room, r.size, r.x, r.y]), [[3, 5, 2.5, 2], [7, 1, 0.5, 3]]);
    return true;
  });

  T('Correcting tiles: why a border stands there in words, and what spoke against it is marked', () => {
    const b = { at: [0, 0, 90, 22], line: 1, ground: 1, open: 5, sure: false };
    eq(F.reasons(b, 13).map(r => [r.answer, r.good]), [['yes', true], ['at one end', false], ['11, at most 13', true], ['not all', false]]);
    eq([F.borderTitle(b), F.borderTitle({ sure: true }), F.borderTitle({ sure: true, hand: true })], ['The reader was not sure here', 'The reader ended a tile here', 'You ended a tile here']);
    eq(F.reasons({ hand: true, at: [0, 0, 0, 0] }, 13).length, 1);
    return true;
  });

  T('Correcting tiles: a line is sent as x and y in turn, and one point or two on the same spot are no line', () => {
    eq([F.sent([[1, 2]]), F.sent([[1, 2], [2, 3]]), F.sent([[1.04, 2], [30, 3.25]])], [null, null, [1, 2, 30, 3.3]]);
    eq(F.ends([10, 10, 0, 8], 1), [[5, 10], [15, 10]]);
    return true;
  });

  T('Correcting tiles: a map by its place and tiles, and a place like another one', () => {
    eq([F.mapTitle({ place: 'Lua' }, 0), F.mapTitle({ place: '' }, 1), F.mapFacts({ rooms: 1, unsure: 0 }), F.mapFacts({ rooms: 15, unsure: 11 })], ['Lua, the last mission', 'Place not known', '1 tile', '15 tiles, 11 unsure']);
    eq([F.like('1001:3'), F.like('x')], [{ map: '1001', n: 3 }, null]);
    return true;
  });

  T('Correcting tiles: a rough line goes to the walls by the shortest way, or onto a known place near both ends; far from all it stays', () => {
    // Two rooms of 40 x 60 with a way of 10 between them, on a map of 120 x 80.
    const w = 120, h = 80, all = new Uint16Array(w * h), fill = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) all[y * w + x] = 1; };
    fill(5, 10, 45, 70); fill(70, 10, 115, 70); fill(45, 35, 70, 45); const out = F.outside(all, w, h);
    eq([out[0], out[40 * w + 20], out[20 * w + 57]], [1, 0, 1]);
    const line = F.snapped([[55, 31], [59, 49]], out, w, h, []); eq([line[0][1], line[1][1], line[0][0] === line[1][0]], [34, 45, true]);
    eq(F.snapped([[55, 31], [58, 40], [59, 49]], out, w, h, []).length, 3);
    eq(F.snapped([[59, 49], [55, 31]], out, w, h, [[[60, 34], [60, 45]]]), [[60, 45], [60, 34]]);
    eq(F.snapped([[20, 30], [25, 50]], out, w, h, [], 6), [[20, 30], [25, 50]]);
    eq(F.snapped([[1, 2]], out, w, h, []), [[1, 2]]);
    return true;
  });

  T('Correcting tiles: the review queue in words, and the next one that was not put aside', () => {
    const q = [{ key: 'a', kind: 'border', why: 'walked', missions: 0 }, { key: 'b', kind: 'joined', why: '', missions: 3 }, { key: 'c', kind: 'tile', why: '', missions: 8 }];
    eq(q.map(F.asked), ['Does a tile end here?', 'Is this one tile?', 'Are this tile\u2019s borders and doors right?']);
    eq(q.map(F.askedWhy), ['You walked through here', 'The reader was not sure, seen in 3 missions', 'seen in 8 missions']);
    eq([F.nextAsk(q, new Set(['a'])).key, F.nextAsk(q, new Set(['a', 'b', 'c'])), F.nextAsk(undefined, new Set())], ['b', null, null]);
    return true;
  });

  T('Correcting tiles: what would be sent of the reviewed tiles, and how the sending went, in words', () => {
    const none = { tiles: 0, retired: 0, sent: null, problem: '' };
    eq([F.sendWords(none, 0), F.sendWords(none, 2)], ['Tiles you review can be sent to every player from here.', 'None of your reviewed tiles is sharp enough to send yet. More missions through them help.']);
    eq(F.sendWords({ tiles: 2, retired: 1 }, 3), '2 reviewed tiles and 1 piece you found wrong can be sent. The other 1 you reviewed needs sharper lines first.');
    eq([F.sendWords({ tiles: 0, tagged: 1, retired: 0 }, 0), F.sendWords({ tiles: 2, tagged: 3, retired: 1 }, 2)], ['The tags of 1 tile can be sent.', '2 reviewed tiles, the tags of 3 more tiles and 1 piece you found wrong can be sent.']);
    eq([F.sentWords(none), F.sentWords({ running: true }).ok, F.sentWords({ sent: null, problem: 'No.' }), F.sentWords({ sent: 2, same: true }).words], [null, true, { words: 'No.', ok: false }, 'These were sent before. Nothing new to send.']);
    return true;
  });

  T('Correcting tiles: the reader\u2019s score, and how missions agree on a tile, in words', () => {
    eq([F.met(undefined).words, F.met([[0, 4], [3, 1]]).words, F.met([[0, 4], [3, 1]]).missions], ['', 'In the last 2 missions it knew 3 of 8 rooms from before (38%). The others were new to it.', [{ known: 0, all: 4 }, { known: 3, all: 4 }]]);
    eq([F.score({ right: 0, unsure: 0, wrong: 0, missions: [] }).share, F.score(undefined).share], [null, null]);
    const s = F.score({ right: 8, unsure: 1, wrong: 1, missions: [[5, 3, 0, 1], [6, 5, 1, 0]] });
    eq([s.share, s.words, s.missions], [80, '8 of 10 borders right by itself, 1 it was not sure of, 1 wrong.', [{ at: 5, right: 3, all: 4 }, { at: 6, right: 5, all: 6 }]]);
    const same = { cut: 'same', agree: 1 }, other = { cut: 'other', agree: 0.9 };
    eq([F.sameWords([]), F.sameWords([same]), F.sameWords([same, same]), F.sameWords([same, other])], ['None of the kept missions shows this tile.', 'Only one kept mission shows this tile, so there is nothing to compare it with yet.', 'Both line up.', '1 mission cut it differently. One of the borders is wrong.']);
    return true;
  });
})(window.PantheonTest);
