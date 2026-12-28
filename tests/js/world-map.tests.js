// Tests for the four maps that never change (app/js/engine/world-map.js, 2026-12-28), over a small made-up map and
// made-up places: which mission belongs on which map, the path made of the log's places (exact ones, and the middle of
// where the game woke enemies), and what is drawn and found under the pointer.
'use strict';

(function (T) {
  const W = window.PantheonWorldMap, M = window.PantheonTrailMap, START = 1700000000000;
  const data = { size: 4000, maps: [
    { id: 'one', name: 'Made-up Plains', nodes: '^(Townhub|Made-up Plains)\\b', scale: { k: 2, x: 2000, y: 1000 },
      shapes: { land: [[100, 100, 3900, 100, 3900, 3900, 100, 3900]], water: [[1000, 1000, 1500, 1000, 1500, 1500]] }, lines: { road: [[200, 200, 800, 800]] }, labels: [['A Place', 2000, 500]],
      marks: [{ kind: 'cave', spots: [[400, 800], [1200, 800, 'Deep one']] }, { kind: 'owl', spots: [[2000, 2000]] }] },
    { id: 'two', name: 'Unmeasured', nodes: '^Unmeasured', scale: null, shapes: { land: [[0, 0, 100, 0, 100, 100]] }, marks: [] }] };
  const [one, two] = data.maps, row = places => ({ startedAt: START, name: 'Townhub (Nowhere) - A BOUNTY', places });
  const ctx = () => { const log = [], c = { log, measureText: w => ({ width: w.length * 8 }) }; for (const f of ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill', 'stroke', 'fillRect', 'fillText', 'strokeText', 'setLineDash']) c[f] = (...a) => { log.push([f, ...a]); }; return c; };

  T('world map: a mission belongs on the map its row names, an older one on the map its name says, any other on none', () =>
    W.mapOf(data, { place: 'two', name: 'Townhub' }) === two && W.mapOf(data, row('')) === one && W.mapOf(data, { name: 'Elsewhere, near Townhub' }) === null &&
      W.mapOf(data, { place: 'gone', name: 'Townhub' }) === null && W.mapOf(null, row('')) === null && W.mapOf(data, null) === null);

  T('world map: the log\'s places are read from the row\'s text; anything odd in it is left out', () => {
    const p = W.placesOf(row('5000 1 2 1;x 1 2 1;;1000 3 -4 0;7 7;-5 1 1 1'));
    return p.length === 2 && p[0].at === START + 1000 && p[0].z === -4 && !p[0].sure && p[1].sure && W.placesOf({}).length === 0;
  });

  T('world map: places where enemies woke become one estimate each 20 seconds, their middle; none beside an exact place, none too far to be reached', () => {
    const s = W.stops(row('0 0 0 1;30000 100 0 0;35000 120 10 0;40000 900 20 0;60000 130 20 1;62000 500 500 0;100000 90000 0 0'));
    return s.length === 3 && s[1].x === 120 && s[1].z === 10 && s[1].at === START + 35000 && !s[1].sure && s[2].sure && s[2].x === 130;
  });

  T('world map: the path lies where the scale puts it, z up; estimated stretches are marked, a long gap is a dashed join, and it plays', () => {
    const p = W.pathOf(data, one, row('0 0 0 1;30000 100 200 1;300000 -100 0 1;310000 -100 -100 1'), 2000), a = p.panels[0], q = a.pieces[0];
    const run = M.playback(p, M.eventsOf(p, { events: [{ at: START + 1000, kind: 'other', text: 'Made up', pos: [100, 0, 100] }] }, ''));
    return a.pieces.length === 2 && a.joins.length === 1 && q[0] === 1000 && q[1] === 500 && q[q.length - 2] === 1100 && q[q.length - 1] === 300 && a.checked[0][0] && !a.checked[0][1] && a.checked[0][a.checked[0].length - 1] &&
      a.times[0].length * 2 === q.length && a.end[0] === 900 && a.end[1] === 600 && run && run.from === START && run.to === START + 310000 && run.at(START + 1000).told.placed[0].x === 1100 && run.at(START + 1000).told.placed[0].y === 400;
  });

  T('world map: without a scale, or with fewer than two places, there is a map and no path', () =>
    [W.pathOf(data, two, row('0 0 0 1;5000 1 1 1'), 1000), W.pathOf(data, one, row('0 0 0 1'), 1000), W.pathOf(data, one, row(undefined), 1000)].every(p => p.panels.length === 1 && !p.panels[0].pieces.length && M.playback(p, { placed: [], rest: [] }) === null));

  T('world map: it draws land, water, roads and names; the marks of the kinds shown are found with their names', () => {
    const c = ctx(); W.draw(c, data, one, 1600, true); const bare = ctx(); W.draw(bare, data, one, 1600, false);
    const hits = W.drawMarks(ctx(), data, one, 1600, k => k === 'cave');
    return c.log.filter(e => e[0] === 'fill').length === 2 && c.log.some(e => e[0] === 'fillText' && e[1] === 'A Place' && e[2] === 800 && e[3] === 200) && !bare.log.some(e => e[0] === 'fillText') &&
      hits.length === 2 && hits.some(h => h.words === 'Cave') && hits.some(h => h.words === 'Cave: Deep one' && h.x < 480 && h.x + h.w > 480) &&
      W.kindsOf(one).map(o => o.kind.key + o.count).join() === 'cave2,owl1' && new Set(W.KINDS.map(k => k.key)).size === W.KINDS.length;
  });
})(window.PantheonTest);
