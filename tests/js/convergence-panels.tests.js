// Draws Muninn's You panel (app/js/muninn-you.js) and Janus's Timeline tab (app/js/janus-timeline.js) in every state,
// in the browser, with made-up globals and a made-up helper (no account, no helper): full data, missing sources and a
// new account; entries with "Show older", a filter of two kinds, pending, empty and an error. Each drawing fails on a
// page error, or on "undefined", "NaN", "[object" or a game path in the words. Each test puts back what it changed.
'use strict';

(function (T) {
  if (typeof muninnYouPanel !== 'function' || typeof renderJanusTimeline !== 'function' || typeof document === 'undefined') return;
  const DAY = 86400000, NOW = Date.now(), KEY = 'b'.repeat(64);
  const RAW = /undefined|NaN|\[object |\/Lotus\//;
  // The two tests one after the other: side by side, one's putting back would bring back the other's made-up globals.
  let chain = Promise.resolve();
  const serial = fn => { const run = chain.then(fn); chain = run.catch(() => {}); return run; };
  const stub = values => {
    const had = {};
    for (const [k, v] of Object.entries(values)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = v; }
    return () => { for (const [k, h] of Object.entries(had)) { if (h) window[k] = h.v; else delete window[k]; } };
  };
  // The helper, made up: each asked path answered from the first key it contains; an Error is thrown, nothing else is 404.
  const helper = files => async path => { for (const k of Object.keys(files)) if (path.indexOf(k) >= 0) { const v = files[k]; if (v instanceof Error) throw v; return JSON.parse(JSON.stringify(v)); } throw new Error('HTTP 404'); };
  const names = new Map([['/Lotus/Powersuits/Made/Frame', { name: 'Made Frame' }], ['/Lotus/Weapons/Made/Gun', { name: 'Made Gun' }], ['/Lotus/StoreItems/Made/Thing', { name: 'Made Thing' }]]);
  const copy = (d, m) => ({ day: 'd' + d, at: NOW - d * DAY, stats: { MissionsCompleted: m, KillsTotal: m * 40, TimePlayedSec: m * 600, Deaths: 3 } });
  const full = { 'source-de-profile.json': { displayName: 'MadeUpTenno', platformNames: ['MadeUpTenno', 'MadeUpOther'], clan: { name: 'Made Clan' }, fetchedAt: NOW - 3600000 },
    'profile-stats': { copies: [copy(20, 100), copy(13, 130), copy(6, 150), copy(1, 171), { at: 'x' }] },
    'profile-lists.json': { at: NOW - DAY, weapons: [{ type: '/Lotus/Powersuits/Made/Frame', equipTime: 36000 }, { type: '/Lotus/Weapons/Made/Gun', equipTime: 7200, kills: 40 }, { type: '/Lotus/Weapons/No/Name', equipTime: 99 }], enemies: 'junk' } };
  const acc = { summary: { mr: 20 }, arsenal: [{ group: 'Warframes', mastered: true }, { group: 'Primary', mastered: false }] };
  const progress = { mastery: () => ({ total: 10, mastered: 4, kinds: [{ name: 'Warframe', total: 4, mastered: 1, levelling: [{}] }] }) };
  // Draws while watching for page errors; the text of what was drawn.
  const drawn = async (draw) => {
    const errs = [], onErr = e => errs.push(e.message || String(e.reason || e)); window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
    try { const n = [].concat(await draw()).filter(Boolean); const box = el('div', {}, ...n); return { text: box.textContent, box, errs }; }
    finally { window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); }
  };
  const you = async (files, account, record, mastery) => {
    Object.assign(muninnYou, { key: null, stamp: null, state: 'idle', profile: null, copies: null, lists: null, error: '' });
    const back = stub({ api: helper(files), account, accountRecord: record, catalogue: mastery ? [] : null, catalogueById: names, PantheonProgress: progress,
      currentAccountMeta: () => ({ key: KEY, sourceTime: NOW - 7200000 }), current: 'other', show: () => {} });
    // The engine page runs its async tests side by side: what the drawing reads is set again just before it draws.
    const mine = { api: helper(files), account, accountRecord: record, catalogue: mastery ? [] : null, catalogueById: names, PantheonProgress: progress, currentAccountMeta: () => ({ key: KEY, sourceTime: NOW - 7200000 }) };
    try { return await drawn(async () => { await muninnYouLoad({ key: KEY, sourceTime: NOW - 7200000 }); Object.assign(window, mine); return muninnYouPanel(); }); }
    finally { back(); Object.assign(muninnYou, { key: null, stamp: null, state: 'idle', profile: null, copies: null, lists: null, error: '' }); }
  };
  const timeline = async (answer, kind) => {
    const keep = Object.assign({}, janusTimeline);
    Object.assign(janusTimeline, { key: null, entries: [], next: 0, total: 0, state: 'idle', error: '', kind: kind || 'all', notes: [], loadedAt: 0 });
    let asked = '';
    const back = stub({ api: async p => { asked = p; return helper({ 'api/account/timeline': answer })(p); }, catalogueById: names, currentAccountMeta: () => ({ key: KEY }), current: 'other', show: () => {}, formatLocal: t => new Date(t).toISOString() });
    try { const r = await drawn(async () => { await timelineLoad(KEY, false); Object.assign(window, { catalogueById: names, currentAccountMeta: () => ({ key: KEY }), formatLocal: t => new Date(t).toISOString() }); return renderJanusTimeline(); }); r.asked = asked; return r; }
    finally { back(); Object.assign(janusTimeline, keep); }
  };

  T('convergence panels: Muninn\'s You panel drawn with full data, with its sources missing and for a new account: each part told, no page error, nothing raw', () => serial(async () => {
    const a = await you(full, acc, { copy: { source: 'aleca', at: NOW - 7200000 }, de: { at: NOW - 3600000 }, eelog: { lastAt: 0 }, fields: { 'cur:PlayerLevel': { value: 21 } } }, true);
    const b = await you({}, acc, null, true);
    const c = await you({ 'profile-stats': new Error('HTTP 500') }, { summary: {}, arsenal: [] }, null, false);
    const bad = [a, b, c].filter(r => r.errs.length || RAW.test(r.text)).map(r => r.errs.join('; ') + ' | ' + r.text.slice(0, 200));
    if (bad.length) throw new Error(bad.join(' || '));
    return a.text.includes('MadeUpTenno · Mastery Rank 21 · MadeUpOther · clan Made Clan') && !a.text.includes('MadeUpTenno, MadeUpTenno') && a.text.includes('Made Frame') && a.text.includes('Made Gun') &&
      a.text.includes('Inventory copy (AlecaFrame) 2 hours ago') && a.box.querySelectorAll('.you-part').length === 5 &&
      b.text.includes('Your account · Mastery Rank 20') && b.text.includes('DE\u2019s lifetime numbers appear after') && b.text.includes('Inventory copy 2 hours ago') && b.text.includes('DE\u2019s profile not yet') &&
      c.text.includes('Nothing read yet') && c.text.includes('Counted once the game data is read');
  }));
  T('convergence panels: Janus\'s Timeline drawn with entries and "Show older", a filter of two kinds (sent as %2C), pending, empty and an error: no page error, nothing raw', () => serial(async () => {
    const entries = [{ at: NOW - 3600000, kind: 'ee-purchase', source: 'eelog', summary: 'Bought an item x2 for 35 platinum', refs: { item: '/Lotus/StoreItems/Made/Thing' } },
      // (2026-12-20) two days back, not one: in the hour after midnight an hour ago and a day ago are the same day (one
      // heading, not two); 47 hours or more apart are always two days, wherever and whenever the tests run
      { at: NOW - 2 * DAY, kind: 'feeding', source: 'account', summary: 'The Helminth was fed', refs: {} }, { at: 'x', kind: 'import', summary: 5 }, null];
    const a = await timeline({ entries, next: NOW - DAY, total: 30, notes: [] });
    const f = await timeline({ entries: [entries[1]], next: 0, total: 1, notes: [] }, 'feeding,infusion');
    const p = await timeline({ entries: [], next: 0, total: 0, pending: true, notes: ['The account\u2019s event log is being made.'] });
    const e = await timeline({ entries: [], next: 0, total: 0, notes: [] });
    const x = await timeline(new Error('HTTP 500'));
    const bad = [a, f, p, e, x].filter(r => r.errs.length || RAW.test(r.text)).map(r => r.errs.join('; ') + ' | ' + r.text.slice(0, 200));
    if (bad.length) throw new Error(bad.join(' || '));
    const btn = [...a.box.querySelectorAll('button')].map(b => b.textContent);
    return a.text.includes('Bought Made Thing x2 for 35 platinum') && a.box.querySelectorAll('.tl-day').length === 2 && btn.includes('Show older') &&
      f.asked.includes('kinds=feeding%2Cinfusion') && f.text.includes('The Helminth was fed') && f.box.querySelector('select').value === 'feeding,infusion' &&
      p.text.includes('still being made') && !p.text.includes('event log is being made') && e.text.includes('Nothing yet') &&
      x.text.includes('Couldn\u2019t read the timeline (HTTP 500)') && [...x.box.querySelectorAll('button')].some(b => b.textContent === 'Try again');
  }));
})(window.PantheonTest);
