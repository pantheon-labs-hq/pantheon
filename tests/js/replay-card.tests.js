// Tests for a map replay in a post (app/js/engine/replay-card.js, 2026-12-27), over a made-up mission only: it fits its limit,
// holds nothing of squad mates, comes back as it was, and a record made to do harm is refused or loses what is wrong.
'use strict';

(function (T) {
  const R = window.PantheonReplayCard, M = window.PantheonTrailMap, START = 1700000000000;
  const path = () => { const q = [], t = []; for (let i = 0; i <= 300; i++) { q.push(100 + i * 4, 400 + 90 * Math.sin(i / 11)); t.push(i); }
    return M.parse({ w: 1400, h: 900, line: 3, dot: 4, panels: [{ x: 0, y: 0, w: 1400, h: 900, pageMs: START, pieces: [q], times: [t], left: [t], start: [100, 400], end: [1300, 400], doors: [[500, 400, 90, 40, 2], [900, 300, 0, 30, 0]] }] }); };
  const picture = () => { const W = 1400, H = 900, data = new Uint8ClampedArray(4 * W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * (y * W + x), inside = x > 60 && x < 1340 && y > 250 && y < 560, edge = inside && (x < 64 || x > 1336 || y < 254 || y > 556 || x % 260 < 4); data.set(edge ? [150, 180, 210, 255] : inside ? [31, 44, 62, 255] : [18, 20, 24, 255], i); } return { data, width: W, height: H }; };
  const row = { startedAt: START, name: 'Made-up Node', events: [{ at: START + 50000, kind: 'reward', text: 'Rotation A reward' }, { at: START + 60000, kind: 'down', who: 'mate', text: 'A squad mate is down' }, { at: START + 70000, kind: 'down', who: 'companion', owner: 'mate', text: 'A squad mate\u2019s companion is down' },
    { at: START + 80000, kind: 'down', who: 'companion', text: 'A companion is down' }, { at: START + 90000, kind: 'down', who: 'you', text: 'You are down' }] };
  const made = R.make(row, path(), picture(), { name: 'Made-up Node', type: 'Survival' }), again = () => JSON.parse(JSON.stringify(made));

  T('replay post: numbers and masks come back from their text as they were', () => {
    const list = [0, 1, 31, 32, 33, 1023, 1024, 250000], mask = new Uint8Array(70 * 40); for (let i = 0; i < mask.length; i++) mask[i] = (i * 7919) % 5 < 2 ? 1 : 0;
    return JSON.stringify(R.unpack(R.pack(list), 99)) === JSON.stringify(list) && String(R.bits(R.runs(mask, 70, 40), 70, 40)) === String(mask) && String(R.bits(R.runs(new Uint8Array(12), 4, 3), 4, 3)) === String(new Uint8Array(12));
  });
  T('replay post: a mission becomes a record within the limit that plays: the path, its times, doors and events', () => {
    if (!made || !R.full(made) || JSON.stringify(made).length > R.SIZE_MAX) return false;
    const o = R.open(made), k = 2 * made.w / 1400, now = o.run.at(150000).now;
    return made.s === 300 && Math.abs(now.x - 700 * k) < 4 && Math.abs(now.y - (400 + 90 * Math.sin(150 / 11)) * k) < 4 && o.path.panels[0].doors.length === 2 && o.told.placed.map(e => e.type.key).join() === 'reward,you-down';
  });
  T('replay post: nothing of squad mates or their companions, no event\u2019s words, no exact start', () => !/mate|companion|squad|Rotation/i.test(JSON.stringify(made)) && made.at % 60000 === 0);
  T('replay post: slimmed down it keeps its title only, and is still a card', () => { const s = R.slim(made); return JSON.stringify(Object.keys(s)) === '["k","v","name","type","at","s"]' && !R.full(s) && JSON.stringify(R.clean(s)) === JSON.stringify(s); });
  T('replay post: a map with lines everywhere still fits, drawn smaller', () => {
    const p = picture(); let r = 7; for (let i = 0; i < p.data.length; i += 4) { r = (r * 16807) % 2147483647; if (r % 40 === 0) p.data.set([200, 200, 200, 255], i); }
    const c = R.make(row, path(), p, null); return c === null || JSON.stringify(c).length <= R.SIZE_MAX;
  });
  T('replay post: a harmful record is refused, or keeps only its cleaned title', () => {
    const bad = change => { const c = again(); change(c); return R.clean(c); }, title = c => !!c && !R.full(c) && c.name === 'Made-up Node';
    const words = bad(c => { c.name = '<img src=x onerror=1>' + 'a'.repeat(5000); });
    return [null, 5, 'x', [], {}, { k: 'replay' }].every(v => R.clean(v) === null) && bad(c => { c.name = '<>'; }) === null && bad(c => { c.at = 1e300; }) === null && bad(c => { c.s = Infinity; }) === null &&
      words && !/[<>=]/.test(words.name) && words.name.length <= 60 &&
      title(bad(c => { c.w = 1e9; })) && title(bad(c => { c.h = 2.5; })) && title(bad(c => { c.floor = 'A'.repeat(20000); })) && title(bad(c => { c.walls = '\u0000'; })) && title(bad(c => { c.walls = '99999999999A'; })) &&
      title(bad(c => { c.path = ['zzzzA']; })) && title(bad(c => { c.path = new Array(1000).fill(c.path[0]); })) && title(bad(c => { c.path = [{}]; }));
  });
  T('replay post: odd doors and events are left out, unknown fields too', () => {
    const c = again(); c.doors.push([1, 1, 1, 1, 9], 'x', [NaN, 1, 1, 1, 1]); c.events.push(['made-up', 1, 1, 1], ['mate-down', 1, 1, 1], ['reward', 1, 99999, 1], ['reward', 1, 1, 1, '<b>']); c.url = 'x'; for (let i = 0; i < 500; i++) c.doors.push([1, 1, 1, 1, 1]);
    const o = R.clean(c); return o && !('url' in o) && o.doors.length <= 80 && o.doors.every(d => d[4] < 3) && o.events.length === 2;
  });
})(window.PantheonTest);
