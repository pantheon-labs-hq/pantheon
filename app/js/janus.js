// Janus: your week, month, year and all time (plan 51). Asked: "I want a 'your month/year/all time' page with player
// stats", "Own page", then "Fold" (Norns, what changed, is Janus's Changes tab). The numbers are worked out by
// app/js/engine/stats.js from the mission ledger (accountMissions), the account history (read here, up to 2000 reads)
// and the daily copies of DE's lifetime stats (/api/account/profile-stats).
'use strict';

const janusView = { offset: { week: 0, month: 0, year: 0 } };
const janusData = { for: null, history: null, copies: null, busy: false };

// The history and the lifetime copies of the account in hand, read once per account and import.
async function janusLoad(meta) {
  const stamp = meta.key + '|' + meta.importedAt + '|' + (meta.profileAt || '');
  if (janusData.busy || janusData.for === stamp) return;
  janusData.busy = true;
  try {
    // (2026-12-27) A part that could not be read is not "no records": this account's earlier ones stay, the page says so
    // and it is read again.
    const same = String(janusData.for || '').split('|')[0] === meta.key || janusData.key === meta.key, none = () => null;
    const [h, c] = await Promise.all([api('/api/account/history?key=' + meta.key + '&limit=2000').catch(none), api('/api/account/profile-stats?key=' + meta.key).catch(none)]);
    janusData.history = h ? h.history || [] : (same && janusData.history) || []; janusData.copies = c ? c.copies || [] : (same && janusData.copies) || [];
    janusData.for = stamp; janusData.key = meta.key;
    readDone('janus', !!h && !!c, async () => { const now = currentAccountMeta(); if (now) { janusData.for = ''; await janusLoad(now); } });
  } finally { janusData.busy = false; }
  if (current === 'janus') show('janus');
}

// The sources for PantheonStats.periodStats. DE's lifetime numbers from the account's baseline stand in for all time
// when no daily copy has been kept yet.
function janusSources() {
  let copies = janusData.copies || [];
  const b = typeof accountBaseline !== 'undefined' ? accountBaseline : null;
  if (!copies.length && b && b.lifetimeStats && b.lifetimeStats.value) copies = [{ at: Date.now(), stats: b.lifetimeStats.value, baseline: true }];
  const byId = new Map(((account && account.arsenal) || []).map(a => [a.id, a]));
  return {
    missions: typeof accountMissions !== 'undefined' ? accountMissions : [], history: janusData.history || [], profile: copies, arsenal: (account && account.arsenal) || [],
    itemName: (id, slot) => { const a = byId.get(id); return a ? (a.customName || a.name) : (typeof itemNameById === 'function' ? itemNameById(id, slot) : null); }
  };
}
// The stats of one span for the account in hand (also the share window's, app/js/friends.js).
function janusStatsFor(kind, offset) {
  return PantheonStats.periodStats(janusSources(), PantheonStats.periodOf(kind, offset || 0, Date.now()));
}

const janusDate = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
// (2026-12-19, polish pass 3) Under an hour in minutes ("12 min"; "under 1 min" for less), not "0.2 h" or "0 h".
const janusHours = ms => { const h = ms / 3600000; if (h < 1) { const m = Math.round(ms / 60000); return m < 1 ? 'under 1 min' : m + ' min'; } return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10).toLocaleString() + ' h'; };

// One span's view: the picker, where the records start, the figures (with the span before), then the details.
function janusSpan(kind) {
  const P = PantheonStats, now = Date.now(), src = janusSources(), off = kind === 'all' ? 0 : janusView.offset[kind];
  const p = P.periodOf(kind, off, now), st = P.periodStats(src, p), prev = kind === 'all' ? null : P.periodStats(src, P.previous(p, now));
  const out = [];
  const step = d => { janusView.offset[kind] = Math.max(0, janusView.offset[kind] + d); show('janus'); };
  out.push(el('div', { class: 'row-actions janus-picker' },
    kind === 'all' ? null : el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => step(1), 'aria-label': 'The ' + kind + ' before' }, '\u2039 Earlier'),
    el('h2', { class: 'janus-label' }, p.label),
    kind === 'all' ? null : el('button', Object.assign({ class: 'btn btn-secondary btn-small', type: 'button', onclick: () => step(-1), 'aria-label': 'The ' + kind + ' after' }, off === 0 ? { disabled: '' } : {}), 'Later \u203A')));
  // Where each source begins.
  const s = st.starts, bits = [];
  bits.push(s.missions ? 'missions from ' + janusDate(s.missions) : 'no missions recorded (mission tracking is off or has not seen one)');
  bits.push(s.history ? 'account changes from ' + janusDate(s.history) : 'no account changes yet');
  const copies = src.profile;
  bits.push(copies.length && !copies[0].baseline ? 'lifetime numbers kept daily from ' + janusDate(copies[0].at) : copies.length ? 'DE\'s lifetime numbers (kept daily from now on)' : 'no lifetime numbers from DE\'s profile yet');
  // Said under the figures it is about.
  const about = [el('p', { class: 'dim janus-starts' }, 'Records: ' + bits.join('; ') + '.')];
  if (kind !== 'all' && (!st.covers.missions || !st.covers.history)) about.push(el('p', { class: 'dim' }, 'This ' + kind + ' starts before some of these records, so its numbers cover only part of it.'));
  // The figures, each with the span before.
  const h = P.headline(st), before = prev ? new Map(P.headline(prev).map(f => [f.key, f])) : new Map();
  // (Plan 56) The figures on screen, for the assistant's card of this page.
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('janus', { filters: [{ what: 'Span', value: p.label }], numbers: h.map(f => ({ what: f.label, value: f.text })) });
  if (!h.length) { out.push(el('p', { class: 'dim' }, 'Nothing recorded in ' + (kind === 'all' ? 'Pantheon yet.' : 'this ' + kind + '.')), ...about); return out; }
  // (2026-12-19, data convergence step 1c) Hours and missions say where they come from: Pantheon's mission log only
  // when it covers the span; all time (and a span before tracking began) is DE's lifetime numbers when there are any.
  const fromNote = f => f.from === 'ledger' ? 'Pantheon\'s mission log' + (f.partial && s.missions ? ', since ' + janusDate(s.missions) : '') : f.from === 'de-profile' ? (kind === 'all' ? 'DE\'s lifetime totals' : 'DE\'s lifetime numbers' + (f.partial && st.profile ? ', since ' + janusDate(st.profile.since) : '')) : null;
  out.push(el('div', { class: 'figures section' }, ...h.map(f => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, f.label), el('div', { class: 'figure-value' }, f.text),
    f.from ? el('div', { class: 'figure-note' }, fromNote(f)) : null,
    f.since ? el('div', { class: 'figure-note' }, 'counted from ' + janusDate(f.since)) : null,
    before.has(f.key) ? el('div', { class: 'figure-note' }, P.previous(p, now).label + ': ' + before.get(f.key).text) : null))), ...about);
  const pic = (id, size) => { const a = ((account && account.arsenal) || []).find(x => x.id === id); return a && typeof itemPicture === 'function' ? itemPicture(a.picture || a.type, size, a.name) : null; };
  const m = st.missions;
  if (m) {
    if (m.frames.length || m.weapons.length) {
      const gearRow = g => el('li', { class: 'janus-gear' }, pic(g.itemId, 'm'), el('span', {}, el('b', {}, g.name || 'An item'), el('span', { class: 'dim' }, g.missions + (g.missions === 1 ? ' mission' : ' missions') + (g.timeMs ? ', ' + janusHours(g.timeMs) : ''))));
      out.push(el('section', { class: 'section' }, el('h2', {}, 'Most used'), el('div', { class: 'janus-cols' },
        m.frames.length ? el('div', {}, el('h3', {}, 'Warframes'), el('ul', { class: 'plain' }, ...m.frames.map(gearRow))) : null,
        m.weapons.length ? el('div', {}, el('h3', {}, 'Weapons'), el('ul', { class: 'plain' }, ...m.weapons.map(gearRow))) : null)));
    }
    const typeLabel = t => (typeof missionTypeLabel === 'function' ? missionTypeLabel(t) : null) || t;
    if (typeof PantheonCharts !== 'undefined' && m.types.length) {
      out.push(el('section', { class: 'section' }, el('h2', {}, 'Mission types'),
        PantheonCharts.bars(m.types.slice(0, 10).map(t => ({ label: typeLabel(t.type), value: t.timeMs / 3600000, text: t.count + (t.count === 1 ? ' mission' : ' missions') + (t.timeMs ? ', ' + janusHours(t.timeMs) : '') })), { label: 'Mission types' })));
    }
    if (m.planets.length) out.push(el('p', {}, el('b', {}, 'Planets: '), m.planets.slice(0, 6).map(x => x.name + ' (' + x.count + ')').join(', ') + '.'));
    out.push(el('p', {}, el('b', {}, 'Missions: '), m.succeeded + ' finished, ' + m.failed + ' failed or left' + (m.steelPath ? ', ' + m.steelPath + ' on the Steel Path' : '') + (m.credits ? '; ' + m.credits.toLocaleString() + ' credits from mission rewards' : '') + '.'));
    if (m.bestDay && m.count > 1) {
      const d = m.bestDay.day.split('-').map(Number);
      out.push(el('p', {}, el('b', {}, 'Your busiest day: '), new Date(d[0], d[1] - 1, d[2]).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) + ', ' + m.bestDay.count + (m.bestDay.count === 1 ? ' mission' : ' missions') + (m.bestDay.timeMs ? ' in ' + janusHours(m.bestDay.timeMs) : '') + '.'));
    }
  }
  const a = st.account;
  if (a) {
    const names = ids => ids.map(id => ((account && account.arsenal) || []).find(x => x.id === id)).filter(Boolean);
    const itemList = (title, ids) => { const list = names(ids); return list.length ? el('div', {}, el('h3', {}, title + ' (' + list.length + ')'), el('ul', { class: 'plain janus-items' }, ...list.slice(0, 40).map(x => el('li', {}, pic(x.id, 's'), x.customName || x.name)))) : null; };
    const newer = itemList('New items', a.newItems), maxed = itemList('Maxed', a.maxed);
    if (newer || maxed) out.push(el('section', { class: 'section' }, el('h2', {}, 'New and maxed'), el('div', { class: 'janus-cols' }, newer, maxed)));
    const resName = t => (typeof itemTypeName === 'function' ? itemTypeName(t) : t);
    const resList = (title, list) => list.length ? el('div', {}, el('h3', {}, title), el('ul', { class: 'plain' }, ...list.map(r => el('li', {}, resName(r.type) + ': ' + r.n.toLocaleString())))) : null;
    const g = resList('Gained most', a.gained), sp = resList('Spent most', a.spent);
    if (g || sp) out.push(el('section', { class: 'section' }, el('h2', {}, 'Resources'), el('div', { class: 'janus-cols' }, g, sp)));
    const more = [a.ranks ? a.ranks.toLocaleString() + ' ranks gained on your gear' : null, a.credits ? (a.credits > 0 ? '+' : '') + a.credits.toLocaleString() + ' credits' : null,
      a.endo ? (a.endo > 0 ? '+' : '') + a.endo.toLocaleString() + ' Endo' : null, a.standing ? a.standing.toLocaleString() + ' standing earned' : null].filter(Boolean);
    if (more.length) out.push(el('p', {}, el('b', {}, 'Also: '), more.join(', ') + '.'));
  }
  const pf = st.profile;
  if (pf) {
    const v = pf.values, rows = [['Missions completed', v.MissionsCompleted], ['Hours played', v.TimePlayedSec != null ? Math.round(v.TimePlayedSec / 3600) : null], ['Kills', v.KillsTotal], ['Melee kills', v.MeleeKills],
      ['Deaths', v.Deaths], ['Revives', v.ReviveCount], ['Items picked up', v.PickupCount], ['Ciphers solved', v.CiphersSolved]].filter(r => r[1] != null);
    if (rows.length) out.push(el('section', { class: 'section' }, el('h2', {}, pf.change ? 'From DE\'s lifetime numbers' + (pf.partial ? ' (since ' + janusDate(pf.since) + ')' : '') : 'Lifetime, from DE\'s profile'),
      el('div', { class: 'figures' }, ...rows.map(r => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, r[0]), el('div', { class: 'figure-value' }, Number(r[1]).toLocaleString()))))));
  }
  out.push(plainDetails('janus.how', 'How we worked it out', el('p', { class: 'dim' }, 'Missions, their time, types, planets and the gear used come from the missions Pantheon recorded while mission tracking was on. ' +
    'Mastery Rank, new and maxed items, ranks, resources, platinum, credits and Endo come from the changes between your inventory reads (the Changes tab). ' +
    'Lifetime missions, hours and kills come from DE\'s public profile, of which Pantheon keeps one copy a day: a ' + (kind === 'all' ? 'span' : kind) + '\'s share is the change between two copies. Nothing is sent anywhere.')));
  return out;
}

function renderJanus() {
  const parts = [el('h1', {}, 'Janus'), el('p', { class: 'lead' }, 'Your week, month, year and all time, and what changed in your account.')];
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!account || !meta) { parts.push(noAccountLine('This page shows your own numbers, so it needs your account.')); return parts; }
  if (janusData.for === null) { janusLoad(meta); parts.push(el('p', { class: 'dim', role: 'status' }, 'Reading your records\u2026')); return parts; }
  janusLoad(meta);   // (read again after a new import; kept otherwise)
  if (readFailed('janus')) parts.push(el('p', { class: 'dim', role: 'status' }, 'Some of your records ' + READ_FAILED_WORDS + ' Until then these numbers can be too low.'));
  const n = nornsTabs();
  parts.push(subTabs('janus', [
    { id: 'week', label: 'Week', draw: () => janusSpan('week') },
    { id: 'month', label: 'Month', draw: () => janusSpan('month') },
    { id: 'year', label: 'Year', draw: () => janusSpan('year') },
    { id: 'all', label: 'All time', draw: () => janusSpan('all') },
    { id: 'review', label: 'Year in review', draw: () => { yearMarkSeen(); return renderYearReview(); } },   // (plan 53) app/js/year-review-page.js
    { id: 'changed', label: 'Changes (Norns)', draw: () => n.changed() },
    // (data convergence, step 5) everything that happened to the account, from its event log (app/js/janus-timeline.js)
    { id: 'timeline', label: 'Timeline', draw: () => (typeof renderJanusTimeline === 'function' ? renderJanusTimeline() : [el('p', { class: 'dim' }, 'The timeline is not loaded.')]) },
    { id: 'rankups', label: 'Mods ranked up', draw: () => (typeof renderRankUps === 'function' ? renderRankUps() : [el('p', { class: 'dim' }, 'Your rank-ups are not loaded.')]) },   // (2026-12-25) app/js/mod-rankups.js
    { id: 'played', label: 'Where you played', draw: () => n.played() }
  ], { open: PantheonBlocks.rememberedTab('janus') ? null : 'month' }));   // (Month first, until a tab is picked)
  return parts;
}

// (Plan 56) Janus's context card for the assistant (app/js/engine/page-context.js): the tab; the span's figures are
// remembered as drawn (and dropped on the tabs that are not a span).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('janus', () => {
  const tab = (typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('janus') : '') || 'month';   // (BH3-041) Month until a tab is picked
  if (!/^(week|month|year|all)$/.test(tab)) PantheonPageContext.forget('janus');
  return { title: 'Janus (your week, month, year and changes)', tab };
});
