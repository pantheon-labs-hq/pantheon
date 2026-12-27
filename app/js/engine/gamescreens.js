// Pantheon engine: what the game's Nightwave, Helminth and Archon Shard screens show, worked out from the account
// and Pantheon's tables (PantheonScreens, s57; Plan 36, seen in the running game on 2026-12-05: pantheon-notes/design/
// nightwave-in-game.md, helminth-in-game.md, shards-in-game.md). Pure: no page.
'use strict';

(function (global) {
  const PER_RANK = 10000;   // Nightwave: every rank (and every prestige rank) takes 10,000 standing

  // The Nightwave season the account is in: the world state's tag when it has one, else the account's season with the
  // most standing among those Pantheon's season table knows. nw: PantheonAccount's nightwave ({ standing: [{ tag,
  // season, rank, standing }] }); table: app/data/wiki/nightwave.json's `seasons`.
  function nightwaveSeason(nw, table, worldTag) {
    const list = ((nw && nw.standing) || []).filter(s => s && s.tag);
    const known = list.filter(s => table && table[s.tag]);
    const pick = (worldTag && list.find(s => s.tag === worldTag)) || known.sort((a, b) => (b.standing || 0) - (a.standing || 0))[0] || list[0] || null;
    return pick ? { tag: pick.tag, name: (table && table[pick.tag] && table[pick.tag].name) || pick.season || pick.tag, rank: Number(pick.rank) || 0, standing: Number(pick.standing) || 0 } : null;
  }

  // The rank ladder as the game's PRESTIGE TIERS row: each rank's reward, claimed (reached), the next one, and the
  // standing into the next rank ("1,000 / 10,000").
  function nightwaveLadder(season, table) {
    if (!season) return null;
    const t = (table && table[season.tag]) || {}, rewards = Array.isArray(t.rewards) ? t.rewards : [];
    const top = rewards.reduce((m, r) => Math.max(m, Number(r.rank) || 0), 0);
    const tiers = rewards.map(r => ({ rank: Number(r.rank) || 0, reward: String(r.reward || ''), target: r.target || null,
      claimed: (Number(r.rank) || 0) <= season.rank, next: (Number(r.rank) || 0) === season.rank + 1 }));
    // Past the last rank the game counts prestige ranks (1, 2, 3... up to the table's prestigeRanks), each with the
    // same 10,000 standing and 15 of the season's Cred (the game's tooltip: "AMIR'S SHOCKWAVE CRED X 15").
    const prestige = Math.max(0, season.rank - top), most = Number(t.prestigeRanks) || 0;
    if (top && most) for (let i = 1; i <= Math.min(most, prestige + 3); i++) tiers.push({ rank: i, prestige: true, reward: (t.name || 'Nightwave') + ' Cred x 15', target: null, claimed: i <= prestige, next: i === prestige + 1 });
    const into = Math.max(0, Math.min(PER_RANK, season.standing - season.rank * PER_RANK));
    return { tiers, into, perRank: PER_RANK, top };
  }

  // The Archon shards held, per colour, plain and Tauforged, in the game's order (the counts at the top right).
  // ids: { colour: DE id tail } (PantheonBlocks.SHARD_ID); resources: the account's [{ type, count }].
  const SHARD_ORDER = ['Crimson', 'Amber', 'Azure', 'Emerald', 'Topaz', 'Violet'];
  function shardCounts(resources, ids) {
    const have = new Map(((resources) || []).map(r => [r.type, Number(r.count) || 0]));
    return SHARD_ORDER.map(colour => {
      const id = ids && ids[colour] ? '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal' + ids[colour] : null;
      return { colour, id, plain: id ? have.get(id) || 0 : 0, tauforged: id ? have.get(id + 'Mythic') || 0 : 0 };
    });
  }

  // The Helminth's ability grid: every ability it can infuse, unlocked when it is the Helminth's own or its Warframe
  // has been subsumed, and the Warframes it is infused in now ("INFUSED IN ..."). abilities: PantheonAbilities.helminth
  // ([{ name, frame }]); subsumed: Warframe names; arsenal: the account's ([{ name, group, helminth: { ability } }]).
  function helminthGrid(abilities, subsumed, arsenal) {
    const fed = new Set((subsumed || []).map(n => String(n).replace(/ Prime$/, '')));
    const infused = new Map();
    for (const a of arsenal || []) if (a && a.group === 'Warframes' && a.helminth && a.helminth.ability) {
      const k = String(a.helminth.ability); infused.set(k, (infused.get(k) || []).concat(a.name));
    }
    const list = (abilities || []).map(a => ({ name: a.name, frame: a.frame || '', id: a.id || null, description: a.description || '', cost: a.cost != null ? Number(a.cost) : null,
      augments: Array.isArray(a.augments) ? a.augments : [], unlocked: a.frame === 'Helminth' || fed.has(a.frame), infusedIn: infused.get(a.name) || [] }))
      .sort((x, y) => x.name.localeCompare(y.name));
    return { list, unlocked: list.filter(a => a.unlocked).length, total: list.length };
  }

  // What taking an embedded shard out costs (the game's tooltip and question, seen s57; the wiki's Archon Shard page for
  // Topaz and Violet): the shard comes back and a share of one secretion is used, 15% for a plain shard and 30% for a
  // Tauforged one. shard: { colour, tauforged }; secretions: the account's Helminth secretions ([{ name, type,
  // percent }]). Returns { secretion, type, cost, have, enough } (have null when the account does not list it).
  const SHARD_REMOVAL = { Crimson: 'Oxides', Amber: 'Bile', Azure: 'Synthetics', Emerald: 'Biotics', Topaz: 'Pheromones', Violet: 'Calx' };
  function shardRemoval(shard, secretions) {
    const secretion = shard && SHARD_REMOVAL[shard.colour];
    if (!secretion) return null;
    const cost = shard.tauforged ? 30 : 15;
    const row = (secretions || []).find(x => x && String(x.name || '').toLowerCase().includes(secretion.toLowerCase())) || null;
    const have = row ? Number(row.percent) || 0 : null;
    return { secretion, type: row ? row.type : null, cost, have, enough: have != null && have >= cost };
  }

  // The Helminth's feed planner (s57, the owner: "a calculator that recommends a specific resource for each excretion
  // based on availability and amount required for each feeding"). table: app/data/wiki/helminth-feed.json (each
  // secretion's resources with the amount one feed takes; the appetite percents); owned: Map of feedKey(name) ->
  // count; secretions: the account's [{ name, percent }].
  // One feed gives 3-30% of the tank by the Helminth's appetite for that resource (twice that for the doubles), and
  // anything past 100% is lost (wiki). The account does not say the appetite: Pantheon deduces it from the feeding log
  // (appetite: Map feedKey -> { share, state, how: 'deduced' }, PantheonHelminthFeed.appetite); a resource not in it is
  // wanted, as the Helminth starts and returns to (the owner, s57: "prioritize a resource based on the helminth's
  // appetite, and recommend an alternative if the first pick is neutral instead of desired"; marks made by hand were
  // taken out later in s57). The deduced level only ranks; each feed is still counted at the most it can give, so a
  // pick never wastes.
  // Per secretion, in the game's order: { secretion, percent, room, options (every resource that feeds it: owned,
  // feeds held, appetite ('neutral' | 'disliked' | null when wanted), want (the share it is taken to give now), gain
  // (the most one feed gives), fits), pick (the most wanted first, never disliked; among equals the one you can feed
  // most often), feeds (how many feeds of the pick fit under the cap), insteadIfNeutral (when the pick is wanted: the
  // resource to feed instead if the game shows no arrow on it, one that is wanted and fits), fitsIfNeutral (when
  // nothing fits at its most: a resource that would fit if the game shows no arrow on it), also (two more that fit, to
  // spread the feeds: the Helminth tires of one fed again and again) }.
  const FEED_ORDER = ['Oxides', 'Calx', 'Biotics', 'Synthetics', 'Pheromones', 'Bile'];
  function feedKey(name) { return PantheonCodex.nameKey(name); }
  function feedPlan(table, owned, secretions, appetite) {
    const t = table || {}, ap = t.appetite || {}, cap = Number(ap.cap) || 100;
    const share = { liked: Number(ap.liked) || 30, neutral: Number(ap.neutral) || 15, disliked: Number(ap.disliked) || 3 };
    const have = owned instanceof Map ? owned : new Map(), wants = appetite instanceof Map ? appetite : new Map();
    return FEED_ORDER.map(secretion => {
      const row = (secretions || []).find(x => x && feedKey(x.name).includes(feedKey(secretion)));
      const percent = row ? Math.max(0, Math.min(cap, Number(row.percent) || 0)) : null;
      const room = percent == null ? null : Math.round((cap - percent) * 10) / 10;
      const options = (((t.secretions || {})[secretion]) || []).map(r => {
        const key = feedKey(r.name), n = have.get(key) || 0, x = r.double ? 2 : 1, a = wants.get(key) || null;
        const state = a && a.state !== 'liked' && share[a.state] != null ? a.state : null;
        return { name: r.name, amount: Number(r.amount) || 0, double: !!r.double, owned: n, feeds: r.amount > 0 ? Math.floor(n / r.amount) : 0,
          appetite: state, how: a ? 'deduced' : null, upAt: a && a.upAt ? a.upAt : null, want: state ? share[state] : share.liked,
          gain: share.liked * x, neutralGain: share.neutral * x, fits: room != null && share.liked * x <= room };
      }).sort((a, b) => b.want - a.want || b.feeds - a.feeds || a.name.localeCompare(b.name));
      const usable = options.filter(o => o.feeds > 0 && o.fits && o.appetite !== 'disliked');
      const pick = usable[0] || null;
      const feeds = pick ? Math.min(pick.feeds, Math.floor(room / pick.gain)) : 0;
      const instead = pick && pick.appetite !== 'neutral' ? usable.find(o => o !== pick && o.appetite !== 'neutral') || null : null;
      const fitsIfNeutral = !pick && room != null && room > 0 ? options.find(o => o.feeds > 0 && o.appetite == null && o.neutralGain <= room) || null : null;
      return { secretion, percent, room, options, pick, feeds, insteadIfNeutral: instead, fitsIfNeutral,
        also: usable.filter(o => o !== pick && o !== instead).slice(0, 2) };
    });
  }

  // (wave F [27]) The names a Nightwave reward may go by in the game data, best first, lower case, for its picture. The
  // season table (nightwave.json) writes a reward as the wiki does ("Wolf Salute - Emote", "Wolf Cred x50", "Range
  // Advantage (Akjagara Augment)", "3-Day Affinity Booster") and its `target` is sometimes only a kind ("Sigil",
  // "ephemera"); the game data names them "Wolf Salute", "Wolf Cred", "Range Advantage", "3 Day Affinity Booster".
  // t: { reward, target, prestige }; season: { name } (a prestige rank's 15 Cred is the season's Cred).
  const KIND_WORDS = /^(sigils?|glyphs?|emotes?|ephemera|syandanas?|captura|armor.*|riven.?mods?|ayatan.?treasures?|sugatra|.*\(landing craft\)|affinity booster|credit booster|endo)$/i;
  function nightwaveRewardNames(t, season) {
    if (!t) return [];
    if (t.prestige) return season && season.name ? [String(season.name).split(':')[0].trim().toLowerCase() + ' cred'] : [];
    const out = [];
    const add = n => { const x = String(n || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (x && out.indexOf(x) < 0) out.push(x); };
    const whole = String(t.reward || ''), pieces = whole.split(/\s+and\s+/i);
    for (let part of pieces.length > 1 ? [whole].concat(pieces) : pieces) {
      part = part.replace(/\s*\([^)]*Augment\)\s*$/i, '').replace(/\s*\((Light|Dark)\)\s*$/i, '').trim();
      part = part.replace(/["\u201c\u201d]/g, '').replace(/^\d+\s*x\s+/i, '').replace(/\s+x?\s*[\d,]+$/i, '').replace(/\bCreds\b/i, 'Cred').replace(/(\d)-Day\b/i, '$1 Day');
      let m;
      if ((m = /^(.+?)\s+-\s+(Sigil|Glyph)$/i.exec(part))) { add(m[1] + ' ' + m[2]); add(m[1]); continue; }
      if ((m = /^(.+?)\s+-\s+Emote$/i.exec(part))) { add(m[1]); add(m[1] + ' Emote'); continue; }
      if ((m = /^(.+?)\s+-\s+Noggle Statue$/i.exec(part))) { add('Noggle Statue - ' + m[1].replace(/^The\s+/i, '')); add(m[1] + ' Noggle Statue'); continue; }
      if ((m = /^(.+?)\s+-\s+Captura Scene$/i.exec(part))) { add(m[1] + ' Scene'); continue; }
      if ((m = /^(.+?)\s+Colou?r Picker$/i.exec(part))) { add(m[1] + ' Color Palette'); add(m[1]); continue; }
      add(part);
      if (/ (Glyph|Sigil) Pack$/i.test(part)) add(part.replace(/ Pack$/i, ''));
    }
    if (t.target && !KIND_WORDS.test(String(t.target).trim())) add(String(t.target).replace(/\s*-\s*(Glyph|Sigil).*$/i, ' $1'));
    return out;
  }
  // The first of those names found among the game data's rows: an exact name first, then a name that starts with it
  // (longer than six letters). rows: iterable of [id, { name }]. Returns the id or null.
  // The rows' names in lower case, and the first id of each. Made once for a drawing, which asks for 30 ranks and more, and let
  // go after it: reading all 15,000 names again for each rank took half a second on a real account.
  let rowNamesKept = null;
  function rowNames(rows) {
    if (rowNamesKept && rowNamesKept.of === rows && rowNamesKept.size === (rows.size || rows.length)) return rowNamesKept.names;
    const names = new Map();
    for (const [id, r] of rows) { const n = String((r && r.name) || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (n && !names.has(n)) names.set(n, id); }
    if (typeof setTimeout === 'function') { if (!rowNamesKept) setTimeout(() => { rowNamesKept = null; }, 0); rowNamesKept = { of: rows, size: rows.size || rows.length, names }; }
    return names;
  }
  function nightwaveRewardId(t, season, rows) {
    const wants = nightwaveRewardNames(t, season);
    if (!wants.length || !rows) return null;
    const names = rowNames(rows);
    for (const w of wants) if (names.has(w)) return names.get(w);
    for (const w of wants) if (w.length > 6) for (const [n, id] of names) if (n.startsWith(w)) return id;
    return null;
  }

  const api = { PER_RANK, SHARD_ORDER, SHARD_REMOVAL, FEED_ORDER, nightwaveSeason, nightwaveLadder, shardCounts, helminthGrid, shardRemoval, feedKey, feedPlan, nightwaveRewardNames, nightwaveRewardId };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonScreens = api;
})(typeof window !== 'undefined' ? window : globalThis);
