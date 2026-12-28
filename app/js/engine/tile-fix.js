// Correcting map tiles, the rules (2026-12-27; the page: app/js/tile-fix.js, what is kept: helper/PantheonTileFix.cs): a
// map's rooms out of their runs and in colours, why the reader put a border or left one out, in words, and what of a drawn
// line is sent. No page parts here.
'use strict';

(function (global) {
  // The rooms of a map ([number, cells, number, cells, ...], row after row) as one number a cell.
  function cells(runs, w, h) {
    const out = new Uint16Array(w * h); let at = 0;
    for (let i = 0; i + 1 < runs.length && at < out.length; i += 2) { const to = Math.min(out.length, at + runs[i + 1]); out.fill(runs[i], at, to); at = to; }
    return out;
  }
  // Every room's number with its size and a place inside it to write at (the middle of its longest row).
  function rooms(all, w) {
    const out = new Map();
    for (let i = 0; i < all.length;) {
      const r = all[i], end = Math.floor(i / w) * w + w; let j = i; while (j < end && all[j] === r) j++;
      if (r) { const o = out.get(r) || { room: r, size: 0, x: 0, y: 0, most: 0 }; o.size += j - i; if (j - i > o.most) { o.most = j - i; o.x = i % w + (j - i) / 2; o.y = Math.floor(i / w); } out.set(r, o); }
      i = j;
    }
    return [...out.values()].sort((a, b) => b.size - a.size);
  }
  const HUES = [212, 262, 330, 28, 178, 48, 300, 100];
  function hue(room) { return HUES[(room * 5) % HUES.length]; }

  // What the reader saw at a border: [{ text, answer, good }].
  function reasons(border, doorMost) {
    if (border.hand) return [{ text: 'You put this border here', answer: 'yes', good: true }];
    const long = Math.round(border.at[3] / 2);
    return [
      { text: 'A line crosses the whole way', answer: border.line >= 0.75 ? 'yes' : border.line > 0 ? 'only in part' : 'no', good: border.line >= 0.75 },
      { text: 'Empty ground at both ends', answer: border.ground === 2 ? 'yes' : border.ground === 1 ? 'at one end' : 'no', good: border.ground === 2 },
      { text: 'As narrow as a door', answer: long + ', at most ' + Math.round(doorMost), good: long <= doorMost },
      { text: 'The walls beside it were seen', answer: border.open <= 3 ? 'yes' : 'not all', good: border.open <= 3 }
    ];
  }
  function borderTitle(border) { return border.hand ? 'You ended a tile here' : border.sure ? 'The reader ended a tile here' : 'The reader was not sure here'; }
  function joinedWhy(j) { return j.why === 'wide' ? 'Two rooms meet here along a line much wider than a door, so the reader took it for a ledge inside one tile.' : 'Two rooms meet here at several places close together, so the reader took it for a ledge inside one tile.'; }

  // A border's or a joined place's line as its two ends, each led on by more cells.
  function ends(at, more) { const a = at[2] * Math.PI / 180, r = at[3] / 2 + (more || 0), x = Math.cos(a) * r, y = Math.sin(a) * r; return [[at[0] - x, at[1] - y], [at[0] + x, at[1] + y]]; }
  // The points of a drawn line as they are sent; null while it is no line yet.
  function sent(points) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const a = points[0], b = points[points.length - 1]; if (points.length === 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 4) return null;
    return points.reduce((o, p) => o.concat(Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10), []);
  }
  // The ground outside a map's tiles: what the map's edge reaches without crossing a tile. 1 a cell.
  function outside(all, w, h) {
    const out = new Uint8Array(w * h), pile = [];
    const take = i => { if (!out[i] && !all[i]) { out[i] = 1; pile.push(i); } };
    for (let x = 0; x < w; x++) { take(x); take((h - 1) * w + x); } for (let y = 0; y < h; y++) { take(y * w); take(y * w + w - 1); }
    while (pile.length) { const i = pile.pop(), x = i % w; if (x > 0) take(i - 1); if (x < w - 1) take(i + 1); if (i >= w) take(i - w); if (i < (h - 1) * w) take(i + w); }
    return out;
  }
  // A roughly drawn line made exact: its two ends go to the walls or doorway corners near them (within reach cells) that
  // make the shortest way across, or onto a known place (lines: [[x, y], [x, y]] each) that both ends are near. Points
  // between them stay as drawn. The same points when nothing is near.
  function snapped(points, out, w, h, lines, reach) {
    if (points.length < 2) return points;
    const a = points[0], b = points[points.length - 1], far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), most = reach || 12, bent = points.slice(1, -1);
    let best = null, least = most;
    for (const l of lines || []) for (const [p, q] of [[l[0], l[1]], [l[1], l[0]]]) { const d = Math.max(far(a, p), far(b, q)); if (d < least) { least = d; best = [p, q]; } }
    if (best) return [best[0], ...bent, best[1]];
    // (the edge's cells near an end: outside, beside a cell that is not)
    const edge = p => {
      const o = [], x0 = Math.round(p[0]), y0 = Math.round(p[1]);
      for (let y = Math.max(1, y0 - most); y <= Math.min(h - 2, y0 + most); y++) for (let x = Math.max(1, x0 - most); x <= Math.min(w - 2, x0 + most); x++) { const i = y * w + x; if (out[i] && Math.hypot(x - p[0], y - p[1]) <= most && !(out[i - 1] && out[i + 1] && out[i - w] && out[i + w])) o.push([x, y]); }
      return o;
    };
    const ea = edge(a), eb = edge(b); if (!ea.length && !eb.length) return points;
    let ends = null, low = Infinity; const long = far(a, b);
    for (const p of ea.length ? ea : [a]) { const dp = far(a, p) * 0.1; for (const q of eb.length ? eb : [b]) { const d = far(p, q), v = d + dp + far(b, q) * 0.1; if (v < low && d >= Math.min(4, long / 2)) { low = v; ends = [p, q]; } } }
    return ends ? [ends[0], ...bent, ends[1]] : points;
  }

  // The review queue, in words: what is asked, and why this one.
  function asked(item) { return item.kind === 'border' ? 'Does a tile end here?' : item.kind === 'joined' ? 'Is this one tile?' : 'Are this tile\u2019s borders and doors right?'; }
  function askedWhy(item) {
    const why = { walked: item.kind === 'tile' ? 'You walked a lot through it' : 'You walked through here', border: 'One of its borders was only just clear enough', door: 'One of its doors was seen only once', once: 'Only one mission has shown it', several: 'It looks like two or more tiles you already have, taken for one' }[item.why];
    return [why || (item.kind === 'tile' ? '' : 'The reader was not sure'), item.missions > 1 ? 'seen in ' + PantheonFormat.plural(item.missions, 'mission') : ''].filter(Boolean).join(', ');
  }
  // The next one to ask: the first that was not put aside.
  function nextAsk(queue, aside) { return (queue || []).find(q => !aside.has(q.key)) || null; }

  // The reader's score: { all, share (of 100, null while nothing was judged), words, missions: [{ at, right, all }] }.
  function score(s) {
    const all = s ? s.right + s.unsure + s.wrong : 0; if (!all) return { all: 0, share: null, words: 'No border judged yet. Each one you confirm or correct counts.', missions: [] };
    return {
      all, share: Math.round(100 * s.right / all),
      words: PantheonFormat.num(s.right) + ' of ' + PantheonFormat.plural(all, 'border') + ' right by itself, ' + PantheonFormat.num(s.unsure) + ' it was not sure of, ' + PantheonFormat.num(s.wrong) + ' wrong.',
      missions: s.missions.map(m => ({ at: m[0], right: m[1], all: m[1] + m[2] + m[3] }))
    };
  }

  // Rooms known again, from [known, new] for each mission, oldest first: { words, missions: [{ known, all }] }.
  function met(list) {
    const ms = (list || []).map(m => ({ known: m[0], all: m[0] + m[1] })), sum = (l, k) => l.reduce((n, m) => n + m[k], 0); if (!ms.length) return { words: '', missions: [] };
    const known = sum(ms, 'known'), all = sum(ms, 'all');
    return { words: 'In the last ' + PantheonFormat.plural(ms.length, 'mission') + ' it knew ' + PantheonFormat.num(known) + ' of ' + PantheonFormat.plural(all, 'room') + ' from before (' + PantheonFormat.num(Math.round(100 * known / all)) + '%). The others were new to it.', missions: ms };
  }

  // How the kept missions agree on a tile, in words.
  function sameWords(layers) {
    if (!layers.length) return 'None of the kept missions shows this tile.'; const other = layers.filter(l => l.cut !== 'same').length, off = layers.filter(l => l.cut === 'same' && l.agree < 0.85).length;
    if (layers.length === 1 && !other) return 'Only one kept mission shows this tile, so there is nothing to compare it with yet.';
    return [other ? PantheonFormat.plural(other, 'mission') + ' cut it differently. One of the borders is wrong.' : '', off ? 'In ' + PantheonFormat.plural(off, 'mission') + ' some lines are missing or lie elsewhere.' : ''].filter(Boolean).join(' ') || (layers.length === 2 ? 'Both' : 'All ' + PantheonFormat.num(layers.length)) + ' line up.';
  }
  const TONES = ['#5aa9ff', '#f0a35c', '#e879f9', '#5ac88c', '#f3d27a', '#ff7a7a', '#6be3e3', '#c3a6ff'];
  function tone(n) { return TONES[n % TONES.length]; }

  // A map's words in the list of maps.
  function mapTitle(map, i) { return (map.place || 'Place not known') + (i === 0 ? ', the last mission' : ''); }
  function mapFacts(map) { return PantheonFormat.plural(map.rooms, 'tile') + (map.unsure ? ', ' + PantheonFormat.num(map.unsure) + ' unsure' : ''); }
  // "map:number" of a place like another one.
  function like(text) { const i = String(text).lastIndexOf(':'); return i < 0 ? null : { map: text.slice(0, i), n: Number(text.slice(i + 1)) }; }

  // The button that sends the reviewed tiles: what would go, and how the last press went ({ words, ok }, null without one).
  function sendWords(s, reviewed) {
    const plural = global.PantheonFormat.plural, parts = [];
    if (s.tiles) parts.push(plural(s.tiles, 'reviewed tile')); if (s.tagged) parts.push('the tags of ' + plural(s.tagged, s.tiles ? 'more tile' : 'tile')); if (s.retired) parts.push(plural(s.retired, 'piece') + ' you found wrong');
    if (!parts.length) return reviewed ? 'None of your reviewed tiles is sharp enough to send yet. More missions through them help.' : 'Tiles you review can be sent to every player from here.';
    return (parts.length > 2 ? parts[0] + ', ' + parts.slice(1).join(' and ') : parts.join(' and ')).replace(/^t/, 'T') + ' can be sent.' + (s.tiles && reviewed > s.tiles ? ' The other ' + (reviewed - s.tiles) + ' you reviewed ' + (reviewed - s.tiles === 1 ? 'needs' : 'need') + ' sharper lines first.' : '');
  }
  function sentWords(s) {
    if (s.running) return { words: 'Sending\u2026', ok: true };
    if (s.problem) return { words: s.problem, ok: false };
    if (s.sent === null || s.sent === undefined) return null;
    return { words: s.same ? 'These were sent before. Nothing new to send.' : 'Sent. Players get them with the next weekly set of map tiles.', ok: true };
  }

  global.PantheonTileFix = { cells, rooms, hue, reasons, borderTitle, joinedWhy, ends, sent, mapTitle, mapFacts, like, outside, snapped, asked, askedWhy, nextAsk, score, met, sameWords, tone, sendWords, sentWords };
})(typeof window !== 'undefined' ? window : globalThis);
