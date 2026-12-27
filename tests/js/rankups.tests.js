// Tests for the mods you ranked up: the figures (app/js/engine/rankups.js), Janus's tab in every state
// (app/js/mod-rankups.js) and the timeline's words. Made-up mods, no account, no helper.
'use strict';

(function (T) {
  const R = window.PantheonRankUps;
  if (!R) return;
  const DAY = 86400000, NOW = Date.now(), M = '/Lotus/Upgrades/Mods/Made/', ARC = '/Lotus/Upgrades/CosmeticEnhancers/Offensive/MadeArcane';
  const info = { [M + 'Rare']: { name: 'Made Rare', rarity: 'RARE', top: 10 }, [M + 'Prime']: { name: 'Made Primed', rarity: 'LEGENDARY', top: 10 }, [ARC]: { name: 'Made Arcane', rarity: 'RARE', top: 5 } };
  const log = [
    { id: 'a', item: M + 'Rare', from: 0, to: 10, at: NOW, sourceTime: NOW - 1000, since: NOW - DAY, when: NOW - 5000, early: false },
    { id: 'b', item: M + 'Prime', from: 9, to: 10, at: NOW - 9 * DAY, sourceTime: NOW - 9 * DAY, since: NOW - 10 * DAY, when: 0, early: false },
    { id: 'c', item: ARC, from: 1, to: 3, at: NOW - 2 * DAY, sourceTime: NOW - 2 * DAY, since: 0, when: 0, early: false },
    { id: 'd', item: M + 'Rare', from: 0, to: 6, at: NOW - 40 * DAY, sourceTime: NOW - 40 * DAY, since: NOW - 41 * DAY, when: NOW - 40 * DAY - 5, early: true },
    { id: 'e', item: M + 'NotKnown', from: 2, to: 3, at: NOW - 3 * DAY, sourceTime: NOW - 3 * DAY, since: 0, when: 0, early: false },
    null, 'junk', { item: M + 'Rare', from: 5, to: 5, at: NOW }, { from: 1, to: 2, at: NOW }, { item: M + 'Rare', from: 1, to: 2 }
  ];
  T('rank-ups: newest first, with the wiki\'s cost (a Rare mod to 10 is 30,690 Endo; a Primed one\'s last rank 20,480); none for an arcane, an unknown mod or an early one; junk left out', () => {
    const r = R.rows(log, i => info[i]);
    return r.map(x => x.name).join() === 'Made Rare,Made Arcane,A mod,Made Primed,Made Rare' && r[0].cost.endo === 30690 && r[0].maxed && r[0].exact && r[0].at === NOW - 5000 &&
      r[3].cost.endo === 20480 && !r[3].exact && r[3].since === NOW - 10 * DAY && r[1].kind === 'arcane' && r[1].cost === null && !r[1].maxed && r[2].cost === null && r[4].early && r[4].cost === null &&
      R.rows(null, () => null).length === 0;
  });
  T('rank-ups: a Riven costs what a Rare mod does; a Tektolyst mod has no Endo cost', () => {
    const r = R.rows([{ item: '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', from: 0, to: 8, at: 5 }, { item: '/Lotus/Upgrades/Mods/Antiques/MadeUp', from: 0, to: 1, at: 4 }], () => ({ name: 'x', rarity: 'COMMON', top: 8 }));
    return r[0].kind === 'riven' && r[0].cost.endo === 7650 && r[1].cost === null;
  });
  // One evening: four Rare mods 0 to 3 (210 Endo each), as the game's log wrote them on 2026-12-25; then more.
  const fu = (s, endo) => ({ at: NOW + s * 1000, endo, credits: Math.round(endo * 48.3) });
  const up = (n, from, to, when, x) => Object.assign({ id: String(n), item: M + 'Rare', from, to, at: NOW, sourceTime: NOW + 600000, since: NOW - 600000, when: when ? NOW + when * 1000 : 0, early: false }, x);
  const join = (log2, f, copy) => R.joined(R.rows(log2, i => info[i]), f, copy == null ? NOW + 600000 : copy);
  T('rank-ups: before the next copy the log\'s four show as unnamed Rare mods, 0 to 3; a cost that fits several rank-ups names none', () => {
    const r = join([], [fu(1, 210), fu(13, 210), fu(21, 210), fu(40, 210), fu(50, 20)], NOW);
    return r.length === 5 && r[4].item === null && r[4].waiting && r[4].fit.weight === 3 && r[4].from === 0 && r[4].to === 3 && r[4].cost.credits === 10143 && r[0].fit === null && r[0].to === 0 &&
      R.onlyFit(40920).weight === 4 && R.onlyFit(40920).to === 10 && R.onlyFit(7) === null;
  });
  T('rank-ups: the next copy names them, each at its own moment, and none is told twice', () => {
    const r = join([up(1, 0, 3, 1), up(2, 0, 3, 13), up(3, 0, 3, 21), up(4, 0, 3, 40)], [fu(0, 210), fu(12, 210), fu(21, 210), fu(39, 210)]);
    return r.length === 4 && r.every(x => x.item && x.exact && x.to === 3) && R.totals(r, 0, NOW).endo === 840;
  });
  T('rank-ups: a card ranked in several steps takes them all; one already ranked gets the log\'s time; an early one its first step\'s rank', () => {
    const a = join([up(1, 0, 5, 1)], [fu(1, 210), fu(100, 240), fu(200, 480)]);
    const b = join([up(2, 3, 5, 0)], [fu(60, 720)]), c = join([up(3, 0, 8, 1, { early: true })], [fu(1, 210)]);
    return a.length === 1 && a[0].at === NOW + 200000 && b.length === 1 && b[0].exact && b[0].at === NOW + 60000 && c.length === 1 && c[0].to === 3 && !c[0].early && c[0].cost.endo === 210;
  });
  T('rank-ups: two that cost the same between the same copies keep "by" (which was which is not known), and still take both of the log\'s; one outside the copies is not taken', () => {
    const r = join([up(1, 3, 5, 0), up(2, 3, 5, 0)], [fu(60, 720), fu(70, 720)]), late = join([up(1, 3, 5, 0)], [fu(700, 720)]);
    return r.length === 2 && r.every(x => !x.exact) && late.length === 2 && late[0].item === null && late[0].waiting && !late[1].exact;
  });
  T('rank-ups: the figures of 7 days, 30 days and all', () => {
    const r = R.rows(log, i => info[i]), a = R.totals(r, 7, NOW), b = R.totals(r, 30, NOW), c = R.totals(r, 0, NOW);
    return a.count === 3 && a.ranks === 13 && a.maxed === 1 && a.endo === 30690 && a.unpriced === 1 && b.count === 4 && b.endo === 51170 && c.count === 5 && c.ranks === 20;
  });
  if (typeof timelineSummary === 'function') T('rank-ups: the timeline names the mod, and keeps "A mod" for one it cannot name', () => {
    const was = window.catalogueById; window.catalogueById = new Map([[M + 'Rare', { name: 'Made Rare' }]]);
    try {
      return timelineSummary({ summary: 'A mod was ranked up from 3 to 5', refs: { mod: M + 'Rare' } }) === 'Made Rare was ranked up from 3 to 5' &&
        timelineSummary({ summary: 'A mod was ranked up from 3 to 5', refs: { mod: M + 'None' } }) === 'A mod was ranked up from 3 to 5';
    } finally { window.catalogueById = was; }
  });
  if (typeof renderRankUps !== 'function' || typeof document === 'undefined') return;
  T('rank-ups: Janus\'s tab drawn reading, with rank-ups, searched, with none, and with an error: nothing raw shown', () => {
    const keep = Object.assign({}, rankUpsView), had = {}, meta = { key: 'c'.repeat(64), importedAt: 7 };
    const set = { currentAccountMeta: () => meta, gameScreenRow: i => (info[i] ? { name: info[i].name, entry: { uniqueName: i, rarity: info[i].rarity, fusionLimit: info[i].top } } : null), itemTypeName: i => 'Named From ' + i.split('/').pop(), itemPicture: () => el('i', {}), formatLocal: t => new Date(t).toISOString() };
    for (const k of Object.keys(set)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = set[k]; }
    const draw = v => { Object.assign(rankUpsView, { stamp: meta.key + '|7', state: 'ready', log: [], fusions: [], busy: false, readAt: 0, timer: 1, error: '', words: '', shown: 100 }, v); return el('div', {}, ...renderRankUps()); };
    try {
      const a = draw({ log }), few = draw({ log, shown: 2 }), w = draw({ log, words: 'primed' }), log1 = draw({ fusions: [{ at: NOW, endo: 210, credits: 10143 }] }), none = draw({}), busy = draw({ state: 'loading' }), bad = draw({ state: 'error', error: 'HTTP 500' });
      const text = a.textContent, raw = [a, few, w, log1, none, busy, bad].map(x => x.textContent).find(t => /undefined|NaN|\[object |\/Lotus\//.test(t));
      if (raw) return 'raw: ' + raw.slice(0, 200);
      return text.includes('Made Rare rank 0 \u2192 10') && text.includes('fully ranked') && text.includes('Made Primed rank 9 \u2192 10') && text.includes('Named From NotKnown rank 2 \u2192 3') && text.includes('first ranked up, later seen at rank 6') &&
        a.querySelectorAll('li.reward-item').length === 5 && few.querySelectorAll('li.reward-item').length === 2 && /Show older/.test(few.textContent) && w.querySelectorAll('li.reward-item').length === 1 &&
        /A mod rank 0 \u2192 3 \(a Rare mod, 210 Endo, 10.?143 credits; its name comes with your next inventory copy\)/.test(log1.textContent) &&
        /No rank-ups seen yet/.test(none.textContent) && /Reading your rank-ups/.test(busy.textContent) && /HTTP 500/.test(bad.textContent) && !/No rank-ups/.test(bad.textContent) || text.slice(0, 600);
    } finally { for (const k of Object.keys(had)) { if (had[k]) window[k] = had[k].v; else delete window[k]; } Object.assign(rankUpsView, keep); }
  });
})(window.PantheonTest);
