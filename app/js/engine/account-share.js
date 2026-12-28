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
    { id: 'credits', label: 'Credits and platinum', holds: 'Credits and platinum on hand', on: false, fields: ['RegularCredits', 'PremiumCredits', 'PremiumCreditsFree'] },
    // (Looks, step 4) From the public profile Pantheon read (source-de-profile.json's equippedLooks), never the inventory.
    { id: 'looks', label: 'Equipped looks', holds: 'The parts and colours of your equipped Warframe and weapons, as your public profile shows them (game paths and colours only)', on: false, fields: ['EquippedLooks'] },
    // (Looks, step 5; the owner: pictures in shares "only by their own tick, off by default") From the Look panel's
    // pictures on this PC (the helper sends them drawn again and stripped), never the inventory.
    { id: 'pictures', label: 'Look pictures', holds: 'Up to 4 pictures you took in the Look panel, each at most 100 KB: the picture only, no date, place or text', on: false, fields: ['LookPictures'] }
  ];
  const PICK_IDS = PICKS.map(p => p.id);
  // Never copied, at any depth: what points at an account, a clan, a trade or a login.
  const NEVER = new Set(['AccountId', 'accountId', 'OwnerId', 'ownerId', 'OwnerAccountId', 'GuildId', 'guildId', 'AllianceId', 'ClanId', 'TradeId', 'Gifts', 'GiftsPending',
    'PendingTrades', 'TradesRemaining', 'Email', 'email', 'LastLogin', 'LastLoginRewardDate', 'Created', 'LoginRewards', 'Mailbox', 'Inbox']);

  // The in-game name as it is kept: the platform's symbol DE's profile adds after it (a private-use character), spaces
  // at the ends and < > taken out; at most 40 characters. '' when there is none.
  function cleanName(name) {
    return String(name == null ? '' : name).replace(/[\uE000-\uF8FF<>\u0000-\u001F\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, MAX_NAME);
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
  // (Looks; the lead, 2026-12-19) A config's name is left out (no friend view shows it). A config's Skins entry that is an owned skin copy's ItemId (24 hex digits) is written
  // as that skin's game path when the kept copy knows it (WeaponSkinIds), else as '' (the default): a share never
  // carries a skin copy's ItemId.
  function skinPaths(inv) {
    const out = new Map(), map = inv.WeaponSkinIds && typeof inv.WeaponSkinIds === 'object' && !Array.isArray(inv.WeaponSkinIds) ? inv.WeaponSkinIds : {};
    for (const id of Object.keys(map)) if (/^[0-9a-f]{24}$/i.test(id) && typeof map[id] === 'string' && /^\/Lotus\//.test(map[id])) out.set(id.toLowerCase(), map[id]);
    return out;
  }
  function namedSkins(list, paths) {
    if (!Array.isArray(list)) return list;
    for (const item of list) {
      for (const c of item && Array.isArray(item.Configs) ? item.Configs : []) {
        // (Looks; the lead, 2026-12-19) A config's own name is the player's words and no friend view reads it: not shared.
        if (c && typeof c === 'object' && !Array.isArray(c)) delete c.Name;
        if (c && Array.isArray(c.Skins)) c.Skins = c.Skins.map(s => (typeof s === 'string' && /^[0-9a-f]{24}$/i.test(s) ? paths.get(s.toLowerCase()) || '' : s));
      }
    }
    return list;
  }
  // (Looks, step 4) Equipped looks, written and read back the same strict way: at most 8, each { slot, item, config }
  // with a known slot, a game path, Skins of game paths or '' (64 at most) and the 5 colour blocks' slots as whole
  // numbers. Nothing else, so no ItemId and no config name can be in one.
  const LOOK_SLOTS = ['frame', 'primary', 'secondary', 'melee'], LOOK_BLOCKS = ['pricol', 'attcol', 'syancol', 'sigcol', 'eyecol'];
  const LOOK_COLOURS = ['t0', 't1', 't2', 't3', 'm0', 'm1', 'en', 'e1'], LOOK_PATH = /^\/Lotus\/[A-Za-z0-9_\/]{1,200}$/;
  function cleanLooks(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list.slice(0, 8) : []) {
      if (!x || typeof x !== 'object' || !LOOK_SLOTS.includes(x.slot) || !LOOK_PATH.test(String(x.item || '')) || !x.config || typeof x.config !== 'object') continue;
      const c = {}, src = x.config;
      if (Array.isArray(src.Skins)) c.Skins = src.Skins.slice(0, 64).map(s => (typeof s === 'string' && LOOK_PATH.test(s) ? s : ''));
      for (const b of LOOK_BLOCKS) {
        const v = src[b];
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const blk = {};
        for (const k of LOOK_COLOURS) if (Number.isInteger(v[k]) && v[k] >= -2147483648 && v[k] <= 4294967295) blk[k] = v[k];
        if (Object.keys(blk).length) c[b] = blk;
      }
      if (Object.keys(c).length) out.push({ slot: x.slot, item: x.item, config: c });
    }
    return out;
  }
  // (Looks, step 5) A share's pictures: at most 4, each a known item and config (0-15) with a PNG of at most 100 KB that
  // holds only the chunks that draw it (IHDR first, IEND last; PLTE, tRNS, IDAT between). A picture with a text, time,
  // EXIF or any other chunk is left out, whoever made it.
  const PICTURE_MAX = 4, PICTURE_BYTES = 102400, PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10], PNG_KEEP = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'];
  // Base64 with whole groups of 4 (atob alone takes whitespace and missing padding): the regex, which V8 runs faster
  // than a loop over the characters (2026-12-20, node: 0.4-1.8 ms against 1.2-4.4 ms for 4 x 130 KB, cold and warm).
  const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
  function b64Strict(s) { return s.length > 0 && s.length % 4 === 0 && B64.test(s); }
  function pngClean(b64) {
    if (typeof b64 !== 'string' || b64.length > Math.ceil(PICTURE_BYTES / 3) * 4 || !b64Strict(b64) || typeof atob !== 'function') return false;
    let bin;
    try { bin = atob(b64); } catch (e) { return false; }
    if (bin.length > PICTURE_BYTES || bin.length < 8 + 25 + 12) return false;
    for (let i = 0; i < 8; i++) if (bin.charCodeAt(i) !== PNG_SIG[i]) return false;
    const types = [];
    let at = 8;
    while (at + 12 <= bin.length) {
      const len = ((bin.charCodeAt(at) << 24) >>> 0) + (bin.charCodeAt(at + 1) << 16) + (bin.charCodeAt(at + 2) << 8) + bin.charCodeAt(at + 3);
      if (at + 12 + len > bin.length) return false;
      types.push(bin.substr(at + 4, 4));
      at += 12 + len;
    }
    return at === bin.length && types.length >= 3 && types[0] === 'IHDR' && types[types.length - 1] === 'IEND' &&
      types.indexOf('IEND') === types.length - 1 && types.every(t => PNG_KEEP.includes(t)) && types.includes('IDAT');
  }
  function cleanPictures(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      if (out.length >= PICTURE_MAX) break;
      if (!x || typeof x !== 'object' || !LOOK_PATH.test(String(x.item || '')) || !Number.isInteger(x.config) || x.config < 0 || x.config > 15 || !pngClean(x.png)) continue;
      out.push({ item: x.item, config: x.config, png: x.png });
    }
    return out;
  }
  // The two fields that aren't copied as they are, each by its own strict shape.
  function shaped(f, value) {
    if (f === 'EquippedLooks') { const l = cleanLooks(value); return l.length ? l : undefined; }
    if (f === 'LookPictures') { const l = cleanPictures(value); return l.length ? l : undefined; }
    return null;
  }
  const SHAPED = new Set(['EquippedLooks', 'LookPictures']);
  function exportAccount(inventory, picks, name, now, game, stats) {
    const inv = inventory && typeof inventory === 'object' ? inventory : {}, ids = cleanPicks(picks), data = {}, paths = skinPaths(inv);
    for (const p of PICKS) if (ids.includes(p.id)) for (const f of p.fields) if (inv[f] !== undefined) {
      if (SHAPED.has(f)) { const l = shaped(f, inv[f]); if (l) data[f] = l; continue; }
      const c = copy(inv[f], 0); if (c !== undefined) data[f] = namedSkins(c, paths);
    }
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
    for (const k of Object.keys(f.data && typeof f.data === 'object' ? f.data : {})) if (allowed.has(k)) {
      if (SHAPED.has(k)) { const l = shaped(k, f.data[k]); if (l) data[k] = l; continue; }
      const c = copy(f.data[k], 0); if (c !== undefined) data[k] = c;
    }
    return { ok: true, file: { name: cleanName(f.name), madeAt: Number(f.madeAt) || 0, game: String(f.game || '').slice(0, 200), picks, data, stats: cleanStats(f.stats) } };
  }

  // ---- (Social step 1) the same file in parts, one per pick ----
  // Asked: "Start step 1" (the owner). A pick's part is what goes into one sealed scope envelope:
  // { pick, name, made, game, data } with only that pick's fields, by the same allow list and never-list.
  function exportPart(inventory, pickId, name, now, game) {
    const p = PICKS.find(x => x.id === pickId);
    if (!p) return null;
    const inv = inventory && typeof inventory === 'object' ? inventory : {}, data = {}, paths = skinPaths(inv);
    // (Looks, 2026-12-19) As a share file: skin copies as game paths, no config names, equipped looks checked.
    for (const f of p.fields) if (inv[f] !== undefined) {
      if (SHAPED.has(f)) { const l = shaped(f, inv[f]); if (l) data[f] = l; continue; }
      const c = copy(inv[f], 0); if (c !== undefined) data[f] = namedSkins(c, paths);
    }
    return { pick: p.id, name: cleanName(name), made: Number(now) || 0, game: String(game || '').slice(0, 200), data };
  }
  // A part read back (from a friend): the pick's own fields only, checked again; null for an unknown pick.
  function readPart(part) {
    const p = part && PICKS.find(x => x.id === part.pick);
    if (!p) return null;
    const data = {}, src = part.data && typeof part.data === 'object' ? part.data : {};
    for (const f of p.fields) if (src[f] !== undefined) {
      if (SHAPED.has(f)) { const l = shaped(f, src[f]); if (l) data[f] = l; continue; }
      const c = copy(src[f], 0); if (c !== undefined) data[f] = c;
    }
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
    return out.map(([v, w]) => v.toLocaleString(PantheonFormat.locale()) + ' ' + w);
  }

  // ---- The readable file ----
  // Columns padded to line up (plain text, read in any editor or in a chat's preview).
  function table(rows) {
    const width = [];
    for (const r of rows) r.forEach((c, i) => { width[i] = Math.max(width[i] || 0, String(c).length); });
    return rows.map(r => r.map((c, i) => (i === r.length - 1 ? String(c) : String(c).padEnd(width[i] + 3))).join('').trimEnd());
  }
  const num = v => (Number(v) || 0).toLocaleString(PantheonFormat.locale());
  const day = ms => PantheonTime.localDay(Number(ms) || 0);   // (the player's own day; engine/time.js since normalise, 2026-12-19)

  // The text for an account (as PantheonAccount.buildAccount makes it from the file's fields). o: { name, madeAt, game,
  // picks, mastery (PantheonProgress.mastery's answer, optional), quests (PantheonProgress.quests's, optional) }.
  function readableAccount(account, o) {
    const a = account || {}, s = a.summary || {}, picks = cleanPicks(o && o.picks), out = [];
    const head = (title) => { out.push('', title, '='.repeat(title.length)); };
    out.push('Pantheon account: ' + (cleanName(o && o.name) || 'a player'), 'Made ' + day(o && o.madeAt) + (o && o.game ? ', game version ' + String(o.game).split('/')[0] : ''),
      'Shared: ' + (picks.length ? PICKS.filter(p => picks.includes(p.id)).map(p => p.label).join(', ') : 'nothing'));
    // (Data convergence, step 6) You, as Muninn's overview tells it (PantheonYou.lines): only with the arsenal shared,
    // each line plain text, never a game path.
    const you = picks.includes('arsenal') && o && Array.isArray(o.you) ? o.you.filter(l => typeof l === 'string' && l.trim() && !/\/Lotus\/|undefined|NaN|\[object/.test(l)).map(l => l.slice(0, 300)).slice(0, 20) : [];
    if (you.length) { head('You'); out.push(...you); }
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
      out.push(...table(mods.map(m => ['  ' + m.name, m.kind, (m.copies || 0) + PantheonFormat.word(m.copies, ' copy', ' copies'), 'best rank ' + best(m)])));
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

  const api = { cleanLooks, cleanPictures, FORMAT, PICKS, cleanName, cleanPicks, exportAccount, exportText, readAccountFile, exportPart, readPart, joinParts, counts, readableAccount, fileStem, sum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAccountShare = api;
})(typeof window !== 'undefined' ? window : globalThis);
