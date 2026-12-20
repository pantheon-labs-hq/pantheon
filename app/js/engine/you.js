// Pantheon engine: "You", the account's profile (data convergence, step 6). Pure functions, no file or network access.
// One summary of the player from what Pantheon knows: who (name, platforms, clan, Mastery Rank), what they own and have
// mastered, DE's lifetime numbers, how they play (DE's lists per weapon, enemy and ability), how that went over the
// weeks (DE's daily numbers), what is left to master, and how fresh each source is. Muninn's You tab draws it; the
// account's share file's readable text reads it too (engine/account-share.js).
// Input: { account (PantheonAccount.buildAccount), record (the helper's account record), profile (DE's profile record:
// displayName, platformNames, clan, fetchedAt), statsCopies ([{ day, at, stats }]), lists ({ at, weapons, enemies,
// abilities }), mastery (PantheonProgress.mastery), name (id -> the game's name, or null), now }.
// Every part is null when its source is missing (never a made-up 0); a thing with no name is left out and counted,
// never shown as its game path.
'use strict';

(function (global) {
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const text = (v, max) => (typeof v === 'string' && v.trim() && !/\/Lotus\/|[\u0000-\u001f]/.test(v) ? v.trim().slice(0, max || 80) : null);
  const DAY = 86400000, WEEK = 7 * DAY;

  // "just now" (under a minute), else PantheonFormat.ago's words ("5 minutes ago", "3 hours ago", "2 days ago"); null
  // for no time.
  function ago(at, now) {
    const t = num(at), n = num(now);
    if (t == null || t <= 0 || n == null) return null;
    return n - t < 60000 ? 'just now' : global.PantheonFormat.ago(t, n);
  }

  function identity(account, profile, record) {
    const p = profile && typeof profile === 'object' ? profile : {};
    const s = (account && account.summary) || {};
    const f = record && record.fields && record.fields['cur:PlayerLevel'];
    const mr = num(f && f.value) != null ? num(f.value) : num(s.mr) != null ? num(s.mr) : num(p.masteryRank);
    const clan = p.clan && typeof p.clan === 'object' && text(p.clan.name, 60) ? { name: text(p.clan.name, 60), tier: num(p.clan.tier) } : null;
    const name = text(p.displayName, 40);
    // A platform name that is the display name again is not told twice.
    const platforms = (Array.isArray(p.platformNames) ? p.platformNames : []).map(x => text(x, 40)).filter(x => x && x !== name);
    return { name, platforms: [...new Set(platforms)].slice(0, 6), clan, mr };
  }

  function owned(account) {
    const list = (account && Array.isArray(account.arsenal)) ? account.arsenal : null;
    if (!list) return null;
    const groups = new Map();
    for (const a of list) {
      if (!a || typeof a.group !== 'string') continue;
      const g = groups.get(a.group) || { group: a.group, count: 0, mastered: 0 };
      g.count++; if (a.mastered) g.mastered++;
      groups.set(a.group, g);
    }
    const byGroup = [...groups.values()];
    return { total: byGroup.reduce((t, g) => t + g.count, 0), mastered: byGroup.reduce((t, g) => t + g.mastered, 0), byGroup };
  }

  // DE's lifetime numbers, from the newest daily copy.
  const LIFETIME = [['MissionsCompleted', 'missions'], ['MissionsFailed', 'missionsFailed'], ['MissionsQuit', 'missionsQuit'], ['KillsTotal', 'kills'],
    ['Deaths', 'deaths'], ['TimePlayedSec', 'seconds'], ['MeleeKills', 'meleeKills'], ['Rating', 'rating'], ['CiphersSolved', 'ciphersSolved'], ['PickupCount', 'pickups']];
  function newestCopy(copies) {
    let best = null;
    for (const c of Array.isArray(copies) ? copies : []) if (c && c.stats && typeof c.stats === 'object' && num(c.at) != null && (!best || num(c.at) > num(best.at))) best = c;
    return best;
  }
  function lifetime(copies) {
    const c = newestCopy(copies);
    if (!c) return null;
    const out = { at: num(c.at) };
    for (const [k, w] of LIFETIME) { const v = num(c.stats[k]); if (v != null && v >= 0) out[w] = v; }
    if (out.seconds != null) out.hours = Math.round(out.seconds / 360) / 10;
    return out;
  }

  // How they play: the most used weapons and Warframes (DE's equip time), the enemies most killed, the abilities most
  // used. Things with no name are counted in `unnamed`, never shown.
  function style(lists, name) {
    const L = lists && typeof lists === 'object' ? lists : null;
    if (!L) return null;
    const named = (rows, metric, n, keep) => {
      let unnamed = 0;
      const out = [];
      for (const r of (Array.isArray(rows) ? rows : [])) {
        if (!r || typeof r.type !== 'string' || (keep && !keep(r.type))) continue;
        const v = num(r[metric]);
        if (v == null || v <= 0) continue;
        const nm = typeof name === 'function' ? text(name(r.type), 60) : null;
        if (!nm) { unnamed++; continue; }
        out.push({ name: nm, value: v, kills: num(r.kills) });
      }
      out.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
      return { top: out.slice(0, n), unnamed };
    };
    const frame = t => /^\/Lotus\/Powersuits\//.test(t) && !/Weapon|Exalted|Ability/.test(t);
    const weapons = named(L.weapons, 'equipTime', 5, t => !frame(t));
    const frames = named(L.weapons, 'equipTime', 5, frame);
    const enemies = named(L.enemies, 'kills', 5);
    const abilities = named(L.abilities, 'used', 5);
    const hours = rows => rows.map(r => ({ name: r.name, hours: Math.round(r.value / 360) / 10, kills: r.kills }));
    return { at: num(L.at), weapons: hours(weapons.top), frames: hours(frames.top), enemies: enemies.top.map(r => ({ name: r.name, kills: r.value })),
      abilities: abilities.top.map(r => ({ name: r.name, used: r.value })), unnamed: weapons.unnamed + frames.unnamed + enemies.unnamed + abilities.unnamed };
  }

  // Week by week (the last `weeks`, newest last): missions, kills and hours, as the change between DE's daily copies.
  // A week with no copy on either side is null, never 0.
  function overTime(copies, now, weeks) {
    const list = (Array.isArray(copies) ? copies : []).filter(c => c && c.stats && typeof c.stats === 'object' && num(c.at) != null).sort((a, b) => num(a.at) - num(b.at));
    if (list.length < 2) return null;
    const n = Math.max(1, Math.min(52, weeks || 12)), end = num(now) || num(list[list.length - 1].at);
    const at = t => { let best = null; for (const c of list) if (num(c.at) <= t) best = c; return best; };
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const to = end - i * WEEK, from = to - WEEK, a = at(from), b = at(to);
      const row = { from, to, missions: null, kills: null, hours: null };
      if (a && b && a !== b) {
        const d = k => { const x = num(b.stats[k]), y = num(a.stats[k]); return x != null && y != null && x >= y ? x - y : null; };
        row.missions = d('MissionsCompleted'); row.kills = d('KillsTotal');
        const s = d('TimePlayedSec'); row.hours = s == null ? null : Math.round(s / 360) / 10;
      }
      out.push(row);
    }
    return out;
  }

  // What is left to master, by kind (PantheonProgress.mastery).
  function left(mastery) {
    const m = mastery && typeof mastery === 'object' ? mastery : null;
    if (!m || num(m.total) == null) return null;
    const kinds = (Array.isArray(m.kinds) ? m.kinds : []).filter(k => k && typeof k.name === 'string' && num(k.total) > 0)
      .map(k => ({ name: k.name, total: num(k.total), mastered: num(k.mastered) || 0, left: Math.max(0, num(k.total) - (num(k.mastered) || 0)), owned: Array.isArray(k.levelling) ? k.levelling.length : 0 }))
      .sort((a, b) => b.left - a.left || a.name.localeCompare(b.name));
    return { total: num(m.total), mastered: num(m.mastered) || 0, left: Math.max(0, num(m.total) - (num(m.mastered) || 0)), kinds };
  }

  // How fresh each source is: the inventory copy, DE's profile, the game's log, DE's lists and daily numbers.
  const SOURCE_WORDS = { aleca: 'AlecaFrame', json: 'an inventory file' };
  // The copy's time: the record's, else the one the page has for the account (o.copyAt).
  function fresh(o, now) {
    const out = [];
    const add = (id, label, at) => { const t = num(at); out.push({ id, label, at: t != null && t > 0 ? t : null, ago: ago(t, now) }); };
    const r = o.record && typeof o.record === 'object' ? o.record : null;
    const copySrc = r && r.copy && SOURCE_WORDS[r.copy.source] ? SOURCE_WORDS[r.copy.source] : null;
    add('copy', 'Inventory copy' + (copySrc ? ' (' + copySrc + ')' : ''), r && r.copy && num(r.copy.at) > 0 ? r.copy.at : o.copyAt);
    add('de', 'DE’s profile', (r && r.de && r.de.at) || (o.profile && o.profile.fetchedAt));
    add('eelog', 'The game’s log', r && r.eelog ? r.eelog.lastAt : null);
    add('lists', 'DE’s numbers per weapon and enemy', o.lists && o.lists.at);
    const c = newestCopy(o.statsCopies); add('stats', 'DE’s lifetime numbers', c && c.at);
    return out;
  }

  function summary(o) {
    const x = o && typeof o === 'object' ? o : {};
    const now = num(x.now) || Date.now();
    return { identity: identity(x.account, x.profile, x.record), owned: owned(x.account), lifetime: lifetime(x.statsCopies), style: style(x.lists, x.name),
      overTime: overTime(x.statsCopies, now, 12), left: left(x.mastery), fresh: fresh(x, now) };
  }

  // The summary as plain lines, for the share file's readable text.
  function lines(sum) {
    const s = sum || {}, out = [], n = v => (v == null ? 'unknown' : global.PantheonFormat.num(v));
    const id = s.identity || {};
    if (id.name) out.push('Name: ' + id.name + (id.platforms && id.platforms.length ? ' (' + id.platforms.join(', ') + ')' : ''));
    if (id.clan) out.push('Clan: ' + id.clan.name);
    if (id.mr != null) out.push('Mastery Rank: ' + id.mr);
    if (s.owned && s.owned.total) out.push('Owns ' + n(s.owned.total) + ' things, ' + n(s.owned.mastered) + ' mastered');
    if (s.left) out.push('Mastered ' + n(s.left.mastered) + ' of the ' + n(s.left.total) + ' things in the game that give mastery');
    if (s.lifetime) out.push('Missions completed: ' + n(s.lifetime.missions) + '; kills: ' + n(s.lifetime.kills) + (s.lifetime.hours != null ? '; ' + n(s.lifetime.hours) + ' hours played' : ''));
    if (s.style && s.style.frames.length) out.push('Most played Warframes: ' + s.style.frames.map(f => f.name).join(', '));
    if (s.style && s.style.weapons.length) out.push('Most used weapons: ' + s.style.weapons.map(f => f.name).join(', '));
    return out;
  }

  const api = { summary, lines, ago, identity, owned, lifetime, style, overTime, left, fresh };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonYou = api;
})(typeof window !== 'undefined' ? window : globalThis);
