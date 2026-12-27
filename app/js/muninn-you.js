// Pantheon: "You", the top of Muninn's overview (data convergence, step 6). Who you are in the game, what you own and
// have mastered, DE's lifetime numbers, how you play, how the last weeks went, what is left, and how fresh each source
// is: PantheonYou.summary (app/js/engine/you.js) over the account, its record, DE's profile, its daily numbers and its
// lists. Each part has its own empty state (never a made-up 0, never a game path); what is read for it is read once
// per account and again after a new import.
'use strict';

const muninnYou = { key: null, stamp: null, state: 'idle', profile: null, copies: null, lists: null, error: '' };

async function muninnYouLoad(meta) {
  const stamp = meta.key + '|' + (meta.sourceTime || meta.importedAt || '') + '|' + (meta.profileAt || '');
  if (muninnYou.state === 'loading' || (muninnYou.stamp === stamp && muninnYou.state === 'ready')) return;
  muninnYou.key = meta.key; muninnYou.stamp = stamp; muninnYou.state = 'loading'; muninnYou.error = '';
  const get = (path, what) => api(path).catch(e => { console.warn('Muninn You: ' + what + ' could not be read:', (e && e.message) || e); return null; });
  const k = encodeURIComponent(meta.key);
  const [profile, stats, lists] = await Promise.all([
    get('/api/account/file?key=' + k + '&name=source-de-profile.json', 'DE’s profile'),
    get('/api/account/profile-stats?key=' + k, 'DE’s daily numbers'),
    get('/api/account/file?key=' + k + '&name=profile-lists.json', 'DE’s lists')]);
  muninnYou.profile = profile && typeof profile === 'object' ? profile : null;
  muninnYou.copies = stats && Array.isArray(stats.copies) ? stats.copies : null;
  muninnYou.lists = lists && typeof lists === 'object' ? lists : null;
  muninnYou.state = 'ready';
  if (typeof current !== 'undefined' && current === 'muninn' && typeof show === 'function') show('muninn');
}

function muninnYouName(id) {
  const C = typeof PantheonCodex !== 'undefined' ? PantheonCodex : null;
  const row = typeof catalogueById !== 'undefined' && catalogueById ? (catalogueById.get(id) || (C ? catalogueById.get(C.idOf(id)) : null)) : null;
  return (row && row.name) || (C ? C.aliasName(id) : null) || null;
}

function muninnYouSummary(meta) {
  const mastery = typeof catalogue !== 'undefined' && catalogue && typeof PantheonProgress !== 'undefined' && account ? PantheonProgress.mastery(catalogue, account) : null;
  return PantheonYou.summary({ account, record: typeof accountRecord !== 'undefined' ? accountRecord : null, profile: muninnYou.profile, statsCopies: muninnYou.copies,
    lists: muninnYou.lists, mastery, name: muninnYouName, copyAt: meta ? Number(meta.sourceTime) || Number(meta.importedAt) || null : null, now: Date.now() });
}

function muninnYouPanel() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!meta || !meta.key || typeof PantheonYou === 'undefined') return null;
  if (muninnYou.key !== meta.key || muninnYou.state === 'idle') muninnYouLoad(meta);
  const box = el('section', { class: 'card section you', 'aria-labelledby': 'you-head' }, el('h2', { id: 'you-head' }, 'You'));
  if (muninnYou.state === 'loading' && !muninnYou.profile) { box.append(el('p', { class: 'dim', role: 'status' }, 'Reading your profile…')); return box; }
  const s = muninnYouSummary(meta), n = v => PantheonFormat.num(v);
  const id = s.identity;
  box.append(el('p', { class: 'you-id' }, el('b', {}, id.name || 'Your account'),
    id.mr != null ? ' · Mastery Rank ' + id.mr : '', id.platforms.length ? ' · ' + id.platforms.join(', ') : '', id.clan ? ' · clan ' + id.clan.name : ''));
  if (!id.name) box.append(el('p', { class: 'dim' }, 'Your in-game name comes from DE’s public profile, read once you have played on this PC.'));
  const part = (title, kids) => el('div', { class: 'you-part' }, el('h3', {}, title), ...kids);
  const parts = [];
  if (s.owned) parts.push(part('What you own', [el('p', { class: s.owned.total ? null : 'dim' }, s.owned.total ? n(s.owned.total) + ' things, ' + n(s.owned.mastered) + ' of them mastered' : 'Nothing read yet. Your gear shows after the first inventory read.')]));
  if (s.left) parts.push(part('What’s left', [el('p', {}, n(s.left.left) + ' of the ' + n(s.left.total) + ' things that give mastery are not mastered yet'),
    el('ul', { class: 'plain' }, ...s.left.kinds.filter(k => k.left > 0).slice(0, 6).map(k => el('li', {}, k.name + ': ' + n(k.left) + ' left' + (k.owned ? ' (' + n(k.owned) + ' owned, levelling)' : ''))))]));
  else parts.push(part('What’s left', [el('p', { class: 'dim' }, 'Counted once the game data is read.')]));
  if (s.lifetime) parts.push(part('All time (DE’s numbers)', [el('ul', { class: 'plain' },
    s.lifetime.missions != null ? el('li', {}, n(s.lifetime.missions) + ' missions completed') : null,
    s.lifetime.kills != null ? el('li', {}, n(s.lifetime.kills) + ' kills') : null,
    s.lifetime.hours != null ? el('li', {}, n(s.lifetime.hours) + ' hours played') : null,
    s.lifetime.deaths != null ? el('li', {}, n(s.lifetime.deaths) + ' deaths') : null)]));
  else parts.push(part('All time', [el('p', { class: 'dim' }, 'DE’s lifetime numbers appear after its profile is read.')]));
  if (s.style && (s.style.frames.length || s.style.weapons.length)) {
    const list = (rows, unit) => el('ol', {}, ...rows.map(r => el('li', {}, r.name + (unit === 'h' ? ' — ' + n(r.hours) + ' h' : unit === 'k' ? ' — ' + n(r.kills) + ' kills' : ' — ' + n(r.used) + ' uses'))));
    const kids = [];
    if (s.style.frames.length) kids.push(el('div', {}, el('strong', {}, 'Warframes'), list(s.style.frames, 'h')));
    if (s.style.weapons.length) kids.push(el('div', {}, el('strong', {}, 'Weapons'), list(s.style.weapons, 'h')));
    if (s.style.enemies.length) kids.push(el('div', {}, el('strong', {}, 'Most killed'), list(s.style.enemies, 'k')));
    if (s.style.abilities.length) kids.push(el('div', {}, el('strong', {}, 'Abilities'), list(s.style.abilities, 'u')));
    parts.push(part('How you play', [el('div', { class: 'you-lists' }, ...kids)]));
  } else parts.push(part('How you play', [el('p', { class: 'dim' }, 'From DE’s numbers per weapon and enemy, kept from the next time its profile is read.')]));
  const weeks = (s.overTime || []).filter(w => w.missions != null);
  if (weeks.length && typeof PantheonCharts !== 'undefined') parts.push(part('The last weeks', [PantheonCharts.bars(weeks.map(w => ({ label: 'Week to ' + PantheonFormat.when(w.to, { month: 'short', day: 'numeric' }), value: w.missions,
    text: n(w.missions) + ' missions' + (w.hours != null ? ', ' + n(w.hours) + ' h' : '') })), { label: 'Missions completed each week' })]));
  else parts.push(part('The last weeks', [el('p', { class: 'dim' }, 'Shown once DE’s numbers have been read on two days.')]));
  box.append(el('div', { class: 'you-parts' }, ...parts));
  box.append(el('p', { class: 'dim you-fresh' }, 'Read: ' + s.fresh.map(f => f.label + ' ' + (f.ago || 'not yet')).join(' · ')));
  return box;
}
