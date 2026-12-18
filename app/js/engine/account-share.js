// Pantheon engine: sharing an account with a friend as files (plan 50). Asked: "a 'share account' button/app that has
// an import/export feature to see a friends account", "Include your in-game name", "I want 3 different files. An
// infographic export of your account data, a data file that's human-readable, and a data file meant to be imported by
// Pantheon", "Friends page". Pure functions; the picture is drawn by the page (friends.js).
//
// The import file is JSON: { format: 'PANACCT1', name, madeAt, game, picks: [ids], data: { inventory fields },
// sum }. Only the fields of the parts ticked are copied, from a written list (an allow list), so a field DE adds
// later stays out until it is added here on purpose; ids that point at an account, a clan or a trade are taken out
// wherever they are. The sum catches a file cut short or changed in a chat; it is not a lock. A file read back is
// checked again field by field, and what is not known is dropped.
'use strict';

(function (global) {
  const FORMAT = 'PANACCT1', MAX_TEXT = 16 * 1024 * 1024, MAX_NAME = 40, MAX_STRING = 4000, MAX_DEPTH = 12;

  // The parts a player can share: the inventory fields each copies, and whether it is ticked at first.
  const PICKS = [
    { id: 'arsenal', label: 'Arsenal and mastery', holds: 'Warframes, weapons, companions and vehicles with their ranks; Mastery Rank', on: true,
      fields: ['Suits', 'LongGuns', 'Pistols', 'Melee', 'SpaceSuits', 'SpaceGuns', 'SpaceMelee', 'MechSuits', 'Sentinels', 'KubrowPets', 'MoaPets', 'SentinelWeapons',
        'OperatorAmps', 'Hoverboards', 'Motorcycles', 'DrifterMelee', 'SpecialItems', 'XPInfo', 'PlayerLevel'] },
    { id: 'mods', label: 'Mods and arcanes', holds: 'Every mod, arcane and Riven, with its rank', on: true, fields: ['Upgrades', 'RawUpgrades'] },
    { id: 'quests', label: 'Quests and star chart', holds: 'Quests done and started; missions completed', on: true, fields: ['QuestKeys', 'Missions'] },
    { id: 'standing', label: 'Standing and syndicates', holds: 'Standing and rank with each syndicate; the one pledged to', on: true, fields: ['Affiliations', 'SupportedSyndicate'] },
    { id: 'resources', label: 'Resources and blueprints', holds: 'Resources, blueprints and gear items, with counts', on: false, fields: ['MiscItems', 'Recipes', 'Consumables'] },
    { id: 'helminth', label: 'Helminth, focus and intrinsics', holds: 'The Helminth, Focus schools and points, intrinsics', on: false,
      fields: ['InfestedFoundry', 'FocusAbility', 'FocusUpgrades', 'FocusXP', 'PlayerSkills'] },
    { id: 'credits', label: 'Credits and platinum', holds: 'Credits and platinum on hand', on: false, fields: ['RegularCredits', 'PremiumCredits', 'PremiumCreditsFree'] }
  ];
  const PICK_IDS = PICKS.map(p => p.id);
  // Never copied, at any depth: what points at an account, a clan, a trade or a login.
  const NEVER = new Set(['AccountId', 'accountId', 'OwnerId', 'ownerId', 'OwnerAccountId', 'GuildId', 'guildId', 'AllianceId', 'ClanId', 'TradeId', 'Gifts', 'GiftsPending',
    'PendingTrades', 'TradesRemaining', 'Email', 'email', 'LastLogin', 'LastLoginRewardDate', 'Created', 'LoginRewards', 'Mailbox', 'Inbox']);

  // The in-game name as it is kept: the platform's symbol DE's profile adds after it (a private-use character), spaces
  // at the ends and < > taken out; at most 40 characters. '' when there is none.
  function cleanName(name) {
    return String(name == null ? '' : name).replace(/[\uE000-\uF8FF<>\u0000-\u001F]/g, '').trim().slice(0, MAX_NAME);
  }

  // A value copied with the never-list taken out and its size held in. Returns undefined for what cannot be kept.
  function copy(value, depth) {
    if (value == null) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.length <= MAX_STRING ? value : undefined;
    if (depth >= MAX_DEPTH || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) { const out = []; for (const v of value) { const c = copy(v, depth + 1); if (c !== undefined) out.push(c); } return out; }
    const out = {};
    for (const k of Object.keys(value)) {
      if (NEVER.has(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const c = copy(value[k], depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }

  // FNV-1a over the text, as 8 hex digits (as the build share codes, engine/share.js).
  function sum(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  // (Plan 51) A file may carry a span's stats (PantheonStats.shareable: totals and names only); they are in the sum
  // only when there, so files made before keep their sum.
  const bodyText = f => JSON.stringify(Object.assign({ format: f.format, name: f.name, madeAt: f.madeAt, game: f.game, picks: f.picks, data: f.data }, f.stats ? { stats: f.stats } : {}));
  // (engine/stats.js checks them: known fields only, short strings)
  const cleanStats = v => (v && global.PantheonStats ? global.PantheonStats.cleanShared(v) : null);

  // The picks as a clean list in PICKS order; unknown ones dropped.
  function cleanPicks(picks) { const want = new Set(Array.isArray(picks) ? picks : []); return PICK_IDS.filter(id => want.has(id)); }

  // The import file's object for an inventory: only the ticked parts' fields. game: the game version it was read in.
  function exportAccount(inventory, picks, name, now, game, stats) {
    const inv = inventory && typeof inventory === 'object' ? inventory : {}, ids = cleanPicks(picks), data = {};
    for (const p of PICKS) if (ids.includes(p.id)) for (const f of p.fields) if (inv[f] !== undefined) { const c = copy(inv[f], 0); if (c !== undefined) data[f] = c; }
    const file = { format: FORMAT, name: cleanName(name), madeAt: Number(now) || 0, game: String(game || '').slice(0, 200), picks: ids, data };
    const st = cleanStats(stats); if (st) file.stats = st;
    file.sum = sum(bodyText(file));
    return file;
  }
  function exportText(inventory, picks, name, now, game, stats) { return JSON.stringify(exportAccount(inventory, picks, name, now, game, stats)); }

  // An import file read back: { ok: true, file: { name, madeAt, game, picks, data } } or { ok: false, error }.
  // Fields not belonging to the picks it names, and the never-list, are dropped.
  function readAccountFile(text) {
    if (typeof text !== 'string' || !text) return { ok: false, error: 'The file is empty.' };
    if (text.length > MAX_TEXT) return { ok: false, error: 'The file is too large to be a Pantheon account file.' };
    let f;
    try { f = JSON.parse(text); } catch (e) { return { ok: false, error: 'This is not a Pantheon account file (it is not JSON).' }; }
    if (!f || typeof f !== 'object' || Array.isArray(f) || f.format !== FORMAT) return { ok: false, error: 'This is not a Pantheon account file.' };
    if (typeof f.sum !== 'string' || f.sum !== sum(bodyText(f))) return { ok: false, error: 'The file was changed or cut short on the way: ask your friend to send it again.' };
    const picks = cleanPicks(f.picks), allowed = new Set([].concat(...PICKS.filter(p => picks.includes(p.id)).map(p => p.fields))), data = {};
    for (const k of Object.keys(f.data && typeof f.data === 'object' ? f.data : {})) if (allowed.has(k)) { const c = copy(f.data[k], 0); if (c !== undefined) data[k] = c; }
    return { ok: true, file: { name: cleanName(f.name), madeAt: Number(f.madeAt) || 0, game: String(f.game || '').slice(0, 200), picks, data, stats: cleanStats(f.stats) } };
  }

  // ---- (Social step 1) the same file in parts, one per pick ----
  // Asked: "Start step 1" (the owner). A pick's part is what goes into one sealed scope envelope:
  // { pick, name, made, game, data } with only that pick's fields, by the same allow list and never-list.
  function exportPart(inventory, pickId, name, now, game) {
    const p = PICKS.find(x => x.id === pickId);
    if (!p) return null;
    const inv = inventory && typeof inventory === 'object' ? inventory : {}, data = {};
    for (const f of p.fields) if (inv[f] !== undefined) { const c = copy(inv[f], 0); if (c !== undefined) data[f] = c; }
    return { pick: p.id, name: cleanName(name), made: Number(now) || 0, game: String(game || '').slice(0, 200), data };
  }
  // A part read back (from a friend): the pick's own fields only, checked again; null for an unknown pick.
  function readPart(part) {
    const p = part && PICKS.find(x => x.id === part.pick);
    if (!p) return null;
    const data = {}, src = part.data && typeof part.data === 'object' ? part.data : {};
    for (const f of p.fields) if (src[f] !== undefined) { const c = copy(src[f], 0); if (c !== undefined) data[f] = c; }
    return { pick: p.id, name: cleanName(part.name), made: Number(part.made) || 0, game: String(part.game || '').slice(0, 200), data };
  }
  // A friend's parts put together into the object readAccountFile gives ({ ok, file }), so every view works the same.
  // The newest part of each pick wins; the file's name and date are the newest part's.
  function joinParts(parts, stats) {
    const by = {};
    for (const raw of Array.isArray(parts) ? parts : []) { const r = readPart(raw); if (r && (!by[r.pick] || r.made >= by[r.pick].made)) by[r.pick] = r; }
    const list = Object.values(by);
    if (!list.length) return { ok: false, error: 'Nothing was shared with you yet.' };
    const newest = list.reduce((a, b) => (b.made > a.made ? b : a)), data = {};
    for (const r of list) Object.assign(data, r.data);
    return { ok: true, file: { name: newest.name, madeAt: newest.made, game: newest.game, picks: cleanPicks(list.map(r => r.pick)), data, stats: cleanStats(stats) } };
  }

  // What a pick holds, counted, for the preview: "214 items, 1,032 mods, 61 quests".
  function counts(inventory, picks) {
    const inv = inventory || {}, ids = cleanPicks(picks), n = a => (Array.isArray(a) ? a.length : 0), out = [];
    if (ids.includes('arsenal')) out.push([PICKS[0].fields.filter(f => Array.isArray(inv[f]) && f !== 'XPInfo').reduce((s, f) => s + n(inv[f]), 0), 'items']);
    if (ids.includes('mods')) out.push([n(inv.Upgrades) + (Array.isArray(inv.RawUpgrades) ? inv.RawUpgrades.reduce((s, r) => s + (Number(r && r.ItemCount) || 0), 0) : 0), 'mod and arcane copies']);
    if (ids.includes('quests')) out.push([n(inv.QuestKeys), 'quests']);
    if (ids.includes('standing')) out.push([n(inv.Affiliations), 'syndicates']);
    if (ids.includes('resources')) out.push([n(inv.MiscItems) + n(inv.Recipes) + n(inv.Consumables), 'resources and blueprints']);
    return out.map(([v, w]) => v.toLocaleString('en-US') + ' ' + w);
  }

  // ---- The readable file ----
  // Columns padded to line up (plain text, read in any editor or in a chat's preview).
  function table(rows) {
    const width = [];
    for (const r of rows) r.forEach((c, i) => { width[i] = Math.max(width[i] || 0, String(c).length); });
    return rows.map(r => r.map((c, i) => (i === r.length - 1 ? String(c) : String(c).padEnd(width[i] + 3))).join('').trimEnd());
  }
  const num = v => (Number(v) || 0).toLocaleString('en-US');
  const day = ms => { const d = new Date(Number(ms) || 0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };   // (the player's own day)

  // The text for an account (as PantheonAccount.buildAccount makes it from the file's fields). o: { name, madeAt, game,
  // picks, mastery (PantheonProgress.mastery's answer, optional), quests (PantheonProgress.quests's, optional) }.
  function readableAccount(account, o) {
    const a = account || {}, s = a.summary || {}, picks = cleanPicks(o && o.picks), out = [];
    const head = (title) => { out.push('', title, '='.repeat(title.length)); };
    out.push('Pantheon account: ' + (cleanName(o && o.name) || 'a player'), 'Made ' + day(o && o.madeAt) + (o && o.game ? ', game version ' + String(o.game).split('/')[0] : ''),
      'Shared: ' + (picks.length ? PICKS.filter(p => picks.includes(p.id)).map(p => p.label).join(', ') : 'nothing'));
    if (picks.includes('arsenal')) {
      head('Arsenal and mastery');
      out.push('Mastery Rank: ' + (s.mr == null ? 'unknown' : s.mr));
      if (o && o.mastery) out.push('Mastered: ' + num(o.mastery.mastered) + ' of the ' + num(o.mastery.total) + ' things in the game that give mastery');
      const items = (a.arsenal || []).slice().sort((x, y) => String(x.group).localeCompare(String(y.group)) || String(x.name).localeCompare(String(y.name)));
      const groups = [...new Set(items.map(i => i.group))];
      for (const g of groups) {
        const list = items.filter(i => i.group === g);
        out.push('', g + ' (' + list.length + ')');
        out.push(...table(list.map(i => ['  ' + i.name, 'rank ' + (i.rank == null ? '?' : i.rank), i.mastered ? 'mastered' : 'levelling'])));
      }
    }
    if (picks.includes('mods')) {
      const mods = (a.mods || []).slice().sort((x, y) => String(x.kind).localeCompare(String(y.kind)) || String(x.name).localeCompare(String(y.name)));
      head('Mods and arcanes (' + mods.length + ')');
      const best = m => Math.max(0, ...Object.keys(m.ranks || {}).map(Number).filter(Number.isFinite));
      out.push(...table(mods.map(m => ['  ' + m.name, m.kind, (m.copies || 0) + (m.copies === 1 ? ' copy' : ' copies'), 'best rank ' + best(m)])));
      if ((a.rivens || []).length) out.push('', 'Rivens: ' + a.rivens.length);
    }
    if (picks.includes('quests')) {
      head('Quests and star chart');
      const q = o && o.quests;
      if (q) {
        out.push('Quests done: ' + num(q.done) + ' of ' + num(q.total));
        const by = st => q.list.filter(x => x.state === st).map(x => '  ' + x.name);
        if (by('done').length) out.push('', 'Done', ...by('done'));
        if (by('started').length) out.push('', 'Started', ...by('started'));
      } else out.push('Quests done: ' + num(((a.progress || {}).quests || []).filter(x => x.done).length));
      out.push('', 'Star chart missions completed: ' + num(((a.progress || {}).nodes || []).filter(n => n.completes > 0).length));
    }
    if (picks.includes('standing')) {
      head('Standing and syndicates');
      if (s.pledged) out.push('Pledged to: ' + s.pledged, '');
      out.push(...table((s.standing || []).map(x => ['  ' + x.name, 'rank ' + (x.rank == null ? '?' : x.rank), num(x.standing) + ' standing'])));
    }
    if (picks.includes('resources')) {
      head('Resources (' + (a.resources || []).length + ')');
      out.push(...table((a.resources || []).map(r => ['  ' + r.name, num(r.count)])));
      head('Blueprints (' + (a.blueprints || []).length + ')');
      out.push(...table((a.blueprints || []).map(r => ['  ' + r.name, num(r.count)])));
    }
    if (picks.includes('helminth')) {
      head('Helminth, focus and intrinsics');
      const f = s.focus || {};
      if (f.points != null) out.push('Focus points: ' + num(f.points));
      if (f.active) out.push('Focus school in use: ' + f.active);
      if ((s.intrinsics || []).length) out.push('', 'Intrinsics', ...table(s.intrinsics.map(x => ['  ' + x.name, 'rank ' + x.rank])));
    }
    if (picks.includes('credits')) {
      head('Credits and platinum');
      out.push('Credits: ' + num(s.credits), 'Platinum: ' + num(s.platinum));
    }
    const st = o && o.stats ? cleanStats(o.stats) : null;
    if (st) {
      head('Stats: ' + st.label);
      out.push(...table(st.figures.map(x => ['  ' + x.label, x.text])));
      if (st.frames.length) out.push('', 'Warframes used most: ' + st.frames.join(', '));
      if (st.weapons.length) out.push('Weapons used most: ' + st.weapons.join(', '));
      if (st.types.length) out.push('Mission types: ' + st.types.map(t => (o.typeLabel ? o.typeLabel(t.type) : t.type) + ' (' + t.count + ')').join(', '));
    }
    out.push('', 'Made by Pantheon, a Warframe build planner. Open the .pantheon-account file in Pantheon\'s Friends page to look around.');
    return out.join('\r\n') + '\r\n';
  }

  // A file name from the in-game name: letters, digits and # - _ only.
  function fileStem(name) { return (cleanName(name).replace(/[^A-Za-z0-9#_-]+/g, '-').replace(/^-+|-+$/g, '') || 'account') + '-pantheon'; }

  const api = { FORMAT, PICKS, cleanName, cleanPicks, exportAccount, exportText, readAccountFile, exportPart, readPart, joinParts, counts, readableAccount, fileStem, sum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAccountShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
