// "Next invigorations" under the Helminth section, Kairos's Helminth tab since 2026-12-18 (session s47; the owner's request and his yes to the lookup).
// The offers the account shows, the ones after them, and how far to trust that: what the page says is worked out by
// PantheonInvigorations.judge (app/js/engine/invigorations.js) from the helper's record of every week's real offers
// beside every prediction (/api/invigorations; helper/Pantheon.Invigorations.psm1).
// (s57) Pantheon works the offers out itself (PantheonInvigorations.predict, over the Warframes in DE's game data,
// gameFiles.ExportWarframes, so a new Warframe joins by itself with the game-data update), from the CRC-32 of the name
// the helper gives; nothing is sent anywhere. It sends its prediction for the coming week back to the helper to keep.
// Asking browse.wf as well (its server gets the in-game name and the three Warframes offered before) stays off until
// switched on, as a second opinion. Uses main.js's api(), userSettings, account, catalogue, gameFiles and dom.js's el().
'use strict';

const invigorationUi = { state: null, forKey: '', forSig: '', loading: false, asking: false, problem: '', suits: null, suitsFor: null, pool: null, poolFor: null, keptSig: '' };
// The Warframes in the game's draw, from DE's game data (the same list Pantheon refreshes when the game updates).
function invigorationPool() {
  const rows = typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportWarframes && gameFiles.ExportWarframes.ExportWarframes;
  if (!rows) return [];
  if (invigorationUi.poolFor !== rows) { invigorationUi.pool = PantheonInvigorations.pool(rows); invigorationUi.poolFor = rows; }
  return invigorationUi.pool;
}

function invigorationFacts(h) { return { week: h && h.invigorationWeek != null ? h.invigorationWeek : null, offers: (h && h.invigorationOfferTypes) || [] }; }
function invigorationRedraw() { if (typeof kairosRedraw === 'function') kairosRedraw(); }   // (2026-12-18) on Kairos's Helminth tab, drawn only while Kairos is in front
// A Warframe's name from its base id in the game data (the same rule as the account reader: the plain one, not the Prime).
function invigorationSuitName(id) {
  if (typeof catalogue === 'undefined' || !catalogue) return '';
  if (invigorationUi.suitsFor !== catalogue) {
    invigorationUi.suits = new Map(); invigorationUi.suitsFor = catalogue;
    for (const row of catalogue) { const e = row.entry || {}; if (row.category === 'Warframe' && e.parentName && (!invigorationUi.suits.has(e.parentName) || !/Prime$/.test(row.name))) invigorationUi.suits.set(e.parentName, row.name); }
  }
  return invigorationUi.suits.get(id) || '';
}
async function invigorationCall(path, h, native) {
  const f = invigorationFacts(h), key = userSettings && userSettings.account;
  if (!key) return null;
  return api(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ key, week: f.week, offers: f.offers }, native ? { native } : {})) });
}
// Pantheon's prediction for the coming week, kept by the helper (once per week and set of offers) so that it can be
// held against what the game offers when that week comes.
async function invigorationKeep(h, native) {
  try { const answer = await invigorationCall('/api/invigorations', h, native); if (answer && answer.ok) { invigorationUi.state = answer; invigorationRedraw(); } } catch (e) { /* kept next time */ }
}
async function invigorationLoad(h) {
  invigorationUi.loading = true;
  try { invigorationUi.state = await invigorationCall('/api/invigorations', h); invigorationUi.problem = ''; } catch (e) { invigorationUi.state = null; invigorationUi.problem = 'Pantheon\'s helper did not answer.'; }
  invigorationUi.loading = false;
  invigorationRedraw();
}
async function invigorationAsk(h) {
  if (invigorationUi.asking) return;
  invigorationUi.asking = true; invigorationRedraw();
  try {
    const answer = await invigorationCall('/api/invigorations/lookup', h);
    if (answer) { invigorationUi.state = answer; invigorationUi.problem = answer.problem || ''; }
  } catch (e) { invigorationUi.problem = 'Pantheon\'s helper did not answer.'; }
  invigorationUi.asking = false;
  invigorationRedraw();
}
async function invigorationSet(changes, h) {
  try {
    const answer = await api('/api/settings', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(changes) });
    if (answer && answer.settings) userSettings = answer.settings;
    invigorationUi.problem = '';
  } catch (e) { invigorationUi.problem = 'That name can\'t be used: 4 to 24 letters, digits, dots, underscores or dashes.'; }
  invigorationUi.forSig = '';
  await invigorationLoad(h);
}

function invigorationPanel(h) {
  const out = [el('h2', {}, 'Next invigorations')];
  if (typeof PantheonInvigorations === 'undefined') return el('section', { class: 'section' }, ...out);
  const key = userSettings && userSettings.account, f = invigorationFacts(h);
  const sig = key + '|' + f.week + '|' + f.offers.join(',') + '|' + (userSettings ? userSettings.invigorationLookup + '|' + userSettings.invigorationName : '');
  if (key && (invigorationUi.forSig !== sig) && !invigorationUi.loading) { invigorationUi.forSig = sig; invigorationLoad(h); }
  const st = invigorationUi.state;
  if (!key || !st || !st.ok) {
    out.push(el('p', { class: 'dim' }, !key ? 'Import an account first.' : invigorationUi.problem || 'Reading…'));
    return el('section', { class: 'section' }, ...out);
  }
  const j = PantheonInvigorations.judge(st, { suits: invigorationPool(), suitName: invigorationSuitName, buffName: id => { const v = PantheonAccount.invigorationOf(id); return v && v.known ? v.name : ''; } });
  if (j.prediction && !j.prediction.kept) {
    const ks = key + '|' + j.target.week + '|' + j.prediction.raw.suits.join(',');
    if (invigorationUi.keptSig !== ks) { invigorationUi.keptSig = ks; invigorationKeep(h, Object.assign({ week: j.target.week, from: j.prediction.from }, j.prediction.raw)); }
  }
  // When the week starts on this PC's clock (the game's reset is Monday 00:00 UTC: Sunday afternoon in the Americas).
  const weekStart = w => new Date(1391990400000 + w * 604800000).toLocaleString(PantheonFormat.locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  out.push(el('p', {}, el('strong', {}, 'Your account shows: '), j.now.offers.length ? j.now.offers.map(x => x.name).join(', ') + (j.now.weeksOld === 0 ? ' (this week\'s)' : j.now.weeksOld === 1 ? ' (last week\'s: this week\'s load when you open the Helminth\'s Invigorations)' : ' (' + j.now.weeksOld + ' weeks old)') : 'no offers yet'));
  for (const w of j.warnings) out.push(el('p', { class: 'inv-warning', role: 'alert' }, el('b', {}, 'Check this. '), w));

  if (j.prediction) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Warframe'), el('th', {}, 'Offense'), el('th', {}, 'Utility')));
    for (const x of j.prediction.suits) t.append(el('tr', {}, el('td', {}, x.name), el('td', {}, x.offensive), el('td', {}, x.utility)));
    out.push(el('p', {}, el('strong', {}, 'Predicted for ' + j.target.when + ' (from ' + weekStart(j.target.week) + '): ')), el('div', { class: 'table-wrap' }, t),
      el('p', { class: 'inv-trust inv-trust-' + j.trust }, j.trustText),
      el('p', { class: 'dim' }, 'Worked out by Pantheon on this PC, as the game rolls the offers, over the ' + invigorationPool().length + ' Warframes in the game data. Not from the game itself.'));
    if (j.browse) out.push(el('p', { class: j.browse.agrees === false ? 'inv-warning' : 'dim' }, 'browse.wf said ' + j.browse.suits.join(', ') + (j.browse.agrees === false ? ': a different answer (its copy of the game data may lack a newer Warframe).' : ': the same.')));
  } else if (j.target) {
    out.push(el('p', { class: 'dim' }, j.whyNone || 'No prediction for ' + j.target.when + ' yet.'));
  }
  if (j.record.checked) {
    out.push(plainDetails('muninn.invigorationRecord', 'Earlier predictions against the game (' + j.record.right + ' of ' + j.record.checked + ' right)',
      el('ul', {}, ...j.record.rows.slice(-12).reverse().map(r => el('li', {}, 'Week of ' + weekStart(r.week) + ': ' + (r.right ? 'right' : 'wrong') + (r.how === 'afterwards' ? ' (worked out afterwards)' : '') + ' · said ' + r.predicted.map(id => invigorationSuitName(id) || id.split('/').pop()).join(', ') + (r.right ? '' : ' · the game offered ' + r.actual.map(id => invigorationSuitName(id) || id.split('/').pop()).join(', '))))) ));
  }

  // The name (Pantheon's own prediction needs it; it stays on this PC), then browse.wf's switch and button. Nothing is
  // sent until the switch is on and the button is pressed.
  const on = st.setting === 'on';
  const toggle = el('button', { class: 'btn ' + (on ? 'btn-main' : 'btn-secondary'), type: 'button', 'aria-pressed': String(on), onclick: () => invigorationSet({ invigorationLookup: on ? 'off' : 'on' }, h) }, on ? 'Asking browse.wf is allowed' : 'Allow asking browse.wf');
  // The box shows the typed name, else the one Pantheon found itself (the game's log, or the public profile).
  const typed = (userSettings && userSettings.invigorationName) || '';
  const found = !typed && st.nameFound ? st.nameFound : '';
  const nameBox = el('input', { class: 'field field-small', type: 'text', maxlength: '24', value: typed || found, placeholder: 'your in-game name', 'aria-label': 'Your in-game name' });
  const saveName = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => invigorationSet({ invigorationName: nameBox.value.trim() }, h) }, 'Save name');
  const ask = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => invigorationAsk(h) }, invigorationUi.asking ? 'Asking…' : j.browse ? 'Ask browse.wf again' : 'Ask browse.wf too');
  if (!j.canAsk || invigorationUi.asking) ask.disabled = true;
  out.push(el('div', { class: 'inv-controls' }, nameBox, saveName,
    found ? el('span', { class: 'dim' }, st.nameFrom === 'log' ? 'Found in the game’s log on this PC.' : 'From your public profile.') : null));
  if (invigorationUi.problem) out.push(el('p', { class: 'inv-warning', role: 'alert' }, invigorationUi.problem));
  out.push(plainDetails('muninn.invigorationHow', 'How this is worked out, and how it is checked',
    el('p', { class: 'dim' }, 'The game does not publish next week\'s offers, but it rolls them by a fixed rule: from the week, your in-game name and the three Warframes offered the week before (they cannot come again), over every Warframe in the game. Pantheon rolls them the same way on this PC, with the Warframes in Digital Extremes\' own game data, which Pantheon refreshes when the game updates, so a new Warframe is counted as soon as it is in the game. Your name' + (st.nameFrom === 'profile' ? ' (from your public profile)' : st.nameFrom === 'log' ? ' (the one you last logged in with, from the game’s log on this PC)' : st.nameFrom === 'typed' ? ' (as you typed it)' : '') + ' stays on this PC. The method is the one the community site browse.wf worked out and published.'),
    el('p', { class: 'dim' }, 'Pantheon keeps each prediction and, when its week comes, holds it against the offers your account then shows; for weeks before that, it works them out afterwards from the week before\'s offers. If one turns out wrong, or the game data changes the answer, Pantheon says so above.'),
    el('p', { class: 'dim' }, 'A second opinion: browse.wf can work the offers out on its server. Asking it sends your in-game name, the three Warframe ids and whether they are this week\'s, once per week; nothing else, and nothing while this is off.'),
    el('div', { class: 'inv-controls' }, toggle, ask), !j.canAsk && j.whyNot ? el('p', { class: 'dim' }, j.whyNot) : null));
  return el('section', { class: 'section' }, ...out);
}
