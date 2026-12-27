// Pantheon: Janus's "Mods ranked up" tab (2026-12-25, asked: "I also want Pantheon to track when I rank up mods"). Each
// mod and arcane you ranked up, newest first, by day: from and to which rank, what it cost and when. Read from the
// helper's lists when the tab is opened (/api/account/file rankups.json, made from the inventory copies, and fusions.json,
// made from the game's log), and again every 20 seconds while it stays open; worked out by app/js/engine/rankups.js. A
// rank-up only the log has told shows with its cost, and gets its name with the next copy. Sends nothing. A game path is never shown: a mod the game data does not name is named from its path in words.
'use strict';

const rankUpsView = { stamp: null, state: 'idle', log: [], fusions: [], error: '', words: '', shown: 100, busy: false, readAt: 0, timer: null };

async function rankUpsLoad(meta, quiet) {
  const stamp = meta.key + '|' + meta.importedAt, V = rankUpsView;
  if (V.state === 'loading' || V.busy) return;
  const other = !V.stamp || V.stamp.split('|')[0] !== meta.key;
  if (other) { V.log = []; V.fusions = []; V.shown = 100; }
  const had = JSON.stringify([V.log, V.fusions, V.state]);
  V.stamp = stamp; V.busy = true; if (!quiet) { V.state = 'loading'; V.error = ''; }
  // Each file is made at the first rank-up it tells of: not there yet is none, not a fault. (A list of one can come as
  // the one thing itself.)
  const list = name => api('/api/account/file?key=' + encodeURIComponent(meta.key) + '&name=' + name).then(v => (Array.isArray(v) ? v : v && v.at ? [v] : []), e => { if (/\b404\b/.test(String(e && e.message))) return []; throw e; });
  try { [V.log, V.fusions] = await Promise.all([list('rankups.json'), list('fusions.json')]); V.state = 'ready'; V.error = ''; }
  catch (e) { if (!quiet) { V.state = 'error'; V.error = (e && e.message) || 'it did not answer'; console.warn('Mods ranked up:', V.error); } }
  finally { V.busy = false; V.readAt = Date.now(); }
  if ((!quiet || had !== JSON.stringify([V.log, V.fusions, V.state])) && typeof current !== 'undefined' && current === 'janus' && typeof show === 'function') show('janus');
}

// Read again while the tab is open and in view: a rank-up in the game shows within half a minute.
function rankUpsWatch() {
  const V = rankUpsView;
  if (V.timer) return;
  V.timer = setInterval(() => {
    const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, open = typeof document !== 'undefined' && document.getElementById('ru-head');
    if (!open || !meta || !meta.key) { clearInterval(V.timer); V.timer = null; return; }
    if (!document.hidden && Date.now() - V.readAt > 15000) rankUpsLoad(meta, true);
  }, 20000);
}

// What the game data says of a mod or arcane, for the engine.
function rankUpsInfo(item) {
  const row = typeof gameScreenRow === 'function' ? gameScreenRow(item) : null, e = row && row.entry;
  const name = (row && row.name) || (typeof itemTypeName === 'function' ? itemTypeName(item) : '');
  return { name: name && !/\/Lotus\//.test(name) ? name : '', rarity: e ? e.rarity : null, top: e && typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.maxRank(e) : 0 };
}

function rankUpsLine(r) {
  const n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  const time = ms => PantheonFormat.when(ms, { hour: '2-digit', minute: '2-digit' });
  const kindOf = r.fit ? ['a Common', 'an Uncommon', 'a Rare', 'a Legendary'][r.fit.weight - 1] + ' mod, ' : '';
  if (!r.item) return el('li', { class: 'reward-item' }, el('span', { class: 'tl-when' }, time(r.at)), ' ',
    el('span', {}, el('b', {}, 'A mod'), r.fit ? ' rank ' + r.from + ' \u2192 ' + r.to : ' ranked up', el('span', { class: 'dim' }, ' (' + kindOf + n(r.cost.endo) + ' Endo, ' + n(r.cost.credits) + ' credits' + (r.waiting ? '; its name comes with your next inventory copy' : '') + ')')));
  const step = r.early ? 'first ranked up, later seen at rank ' + r.to : 'rank ' + r.from + ' \u2192 ' + r.to;
  const notes = [r.top ? (r.maxed ? 'fully ranked' : 'of ' + r.top) : null, r.cost ? n(r.cost.endo) + ' Endo, ' + n(r.cost.credits) + ' credits' : null].filter(Boolean).join(', ');
  // Without the moment itself: the copy it was first seen in, and on a hover the one before.
  const when = el('span', { class: 'tl-when', title: r.exact ? '' : r.since ? 'Between ' + formatLocal(r.since) + ' and ' + formatLocal(r.at) : 'Seen in the inventory copy of ' + formatLocal(r.at) }, (r.exact ? '' : 'by ') + time(r.at));
  return el('li', { class: 'reward-item' }, when, ' ', typeof itemPicture === 'function' ? itemPicture(r.item, 's', '') : null, ' ',
    el('span', {}, el('b', {}, r.name), ' ' + step, notes ? el('span', { class: 'dim' }, ' (' + notes + ')') : null));
}

function renderRankUps() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, V = rankUpsView;
  const box = el('section', { class: 'card section', 'aria-labelledby': 'ru-head' }, el('h2', { id: 'ru-head' }, 'Mods ranked up'));
  if (!meta || !meta.key) { box.append(el('p', { class: 'dim' }, 'No account yet. Load it in Muninn.')); return [box]; }
  if (V.stamp !== meta.key + '|' + meta.importedAt) rankUpsLoad(meta);
  rankUpsWatch();
  if (V.state === 'error') box.append(el('p', { class: 'warn', role: 'alert' }, 'Couldn\u2019t read your rank-ups (' + V.error + '). ', el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => rankUpsLoad(meta) }, 'Try again')));
  if (V.state === 'loading' && !V.log.length && !V.fusions.length) { box.append(el('p', { class: 'dim', role: 'status' }, 'Reading your rank-ups\u2026')); return [box]; }
  const how = el('p', { class: 'dim' }, 'With EE.log reading on, a rank-up shows soon after you confirm it, with its cost; which mod it was comes with your next inventory copy, which Pantheon compares with the one before. Several ranks between two copies are one line. Without the log, the cost is worked out from the mod\u2019s rarity and the time is the copy\u2019s.');
  const all = PantheonRankUps.joined(PantheonRankUps.rows(V.log, rankUpsInfo), V.fusions, Number(meta.sourceTime) || 0);
  if (!all.length) { if (V.state !== 'error') box.append(el('p', {}, 'No rank-ups seen yet. Your next one shows here.'), how); return [box]; }
  const now = Date.now(), n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  const fig = (name, t) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, n(t.count) + PantheonFormat.word(t.count, ' rank-up', ' rank-ups')),
    el('div', { class: 'figure-note' }, [t.maxed ? n(t.maxed) + ' fully ranked' : null, t.endo ? n(t.endo) + ' Endo' : null].filter(Boolean).join(', ')));
  box.append(el('div', { class: 'figures' }, fig('Last 7 days', PantheonRankUps.totals(all, 7, now)), fig('Last 30 days', PantheonRankUps.totals(all, 30, now)), fig('All seen', PantheonRankUps.totals(all, 0, now))));
  const list = el('div', {});
  const draw = () => {
    const words = V.words.trim().toLowerCase(), hits = words ? all.filter(r => (r.name || '').toLowerCase().includes(words)) : all;
    const ol = el('ol', { class: 'plain tl-list' }); let day = '';
    for (const r of hits.slice(0, V.shown)) {
      const d = new Date(r.at).toDateString();
      if (d !== day) { day = d; ol.append(el('li', { class: 'tl-day' }, el('strong', {}, PantheonFormat.when(r.at, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })))); }
      ol.append(rankUpsLine(r));
    }
    list.replaceChildren(...[hits.length ? ol : el('p', { role: 'status' }, 'No rank-up of a mod with that name.'),
      hits.length > V.shown ? el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { V.shown += 200; draw(); } }, 'Show older')) : null].filter(Boolean));
  };
  const find = el('input', { class: 'field', type: 'search', placeholder: 'A mod or arcane', 'aria-label': 'Find a mod in your rank-ups', value: V.words });
  find.addEventListener('input', () => { V.words = find.value; draw(); });
  box.append(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Find'), find), list, how);
  draw();
  return [box];
}
