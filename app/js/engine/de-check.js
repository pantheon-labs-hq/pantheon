// Pantheon engine: the daily check of Pantheon's account copy against DE's public profile (plan 52). Asked: "run a
// daily check against what DE's player profile looks like against what Pantheon has so we can correct any
// discrepancies, fill any gaps, and improve Pantheon's accuracy", then "On by default. Filled from DE's data, opt-out."
// Pure functions.
//
// Each difference is one of three kinds:
// - behind: Pantheon's copy is older than DE's reading and the difference fits that (more XP, a node done since);
// - gap: DE has a value Pantheon has none for (a syndicate, a node, a Steel Path tier);
// - disagree: age does not explain it (Pantheon's copy is newer and still differs, DE lower than an older copy of
//   ours, a name the game data does not know, more missions than Pantheon recorded): a rule or data to look at.
// fill() lays DE's values over the inventory for behind and gap lines (never for disagreements).
'use strict';

(function (global) {
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const list = v => (Array.isArray(v) ? v : []);

  // src: { profile (source-de-profile.json), inventory (Pantheon's), snapshotAt (when that copy was read, ms),
  //   names: id -> name or null, knownItem: id -> bool, knownNode: tag -> bool, activeFrame (item type or null),
  //   ledger (missions), copies (daily lifetime numbers) }.
  // Returns { at, newer, lines: [{ field, kind, id, label, ours, theirs, note }], counts: { behind, gap, disagree } }.
  function compare(src) {
    const s = src || {}, p = s.profile || {}, inv = s.inventory || {}, at = num(p.fetchedAt), newer = at > num(s.snapshotAt);
    const lines = [], name = id => (s.names && s.names(id)) || String(id || '').split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2');
    const add = (field, kind, id, label, ours, theirs, note) => lines.push({ field, kind, id: id || null, label, ours: ours == null ? null : ours, theirs: theirs == null ? null : theirs, note: note || '' });
    const aged = 'Pantheon\'s copy is older than DE\'s reading.';

    // Mastery Rank.
    if (p.masteryRank != null && inv.PlayerLevel != null && num(p.masteryRank) !== num(inv.PlayerLevel)) {
      const up = num(p.masteryRank) > num(inv.PlayerLevel);
      add('mr', newer && up ? 'behind' : 'disagree', null, 'Mastery Rank', num(inv.PlayerLevel), num(p.masteryRank), newer && up ? aged : 'DE says ' + p.masteryRank + ', Pantheon\'s ' + (newer ? 'older' : 'newer') + ' copy says ' + inv.PlayerLevel + '.');
    }
    // Mastery XP, item by item.
    const ours = new Map(list(inv.XPInfo).filter(x => x && x.ItemType).map(x => [String(x.ItemType), num(x.XP)]));
    const theirs = new Map(list(p.mastered).filter(x => x && x.item).map(x => [String(x.item), num(x.xp)]));
    for (const [id, xp] of theirs) {
      if (s.knownItem && !s.knownItem(id)) add('name', 'disagree', id, name(id), null, xp, 'DE lists mastery XP on an item Pantheon\'s game data does not know.');
      if (!ours.has(id)) add('xp', newer ? 'behind' : 'disagree', id, name(id), null, xp, newer ? aged : 'Pantheon\'s newer copy has no mastery XP on it.');
      else if (xp > ours.get(id)) add('xp', newer ? 'behind' : 'disagree', id, name(id), ours.get(id), xp, newer ? aged : 'Pantheon\'s newer copy has less XP than DE.');
      else if (xp < ours.get(id) && newer) add('xp', 'disagree', id, name(id), ours.get(id), xp, 'DE\'s newer reading has less XP than Pantheon\'s copy.');
    }
    if (newer && theirs.size) for (const [id, xp] of ours) if (!theirs.has(id) && xp > 0) add('xp', 'disagree', id, name(id), xp, null, 'Pantheon has mastery XP on it; DE\'s newer reading does not list it.');
    // Standing.
    const synd = new Map(list(inv.Affiliations).filter(a => a && a.Tag).map(a => [String(a.Tag), a]));
    for (const a of list(p.standing)) {
      if (!a || !a.tag) continue;
      const o = synd.get(String(a.tag)), label = (s.syndicate && s.syndicate(a.tag)) || a.tag;
      if (!o) { add('standing', 'gap', a.tag, label, null, num(a.standing), 'Pantheon\'s copy has no standing with it.'); continue; }
      const sameStanding = num(o.Standing) === num(a.standing), sameTitle = a.title == null || num(o.Title) === num(a.title);
      if (sameStanding && !sameTitle) add('standing', 'disagree', a.tag, label, 'rank ' + num(o.Title), 'rank ' + num(a.title), 'The same standing, a different rank.');
      else if (!sameStanding || !sameTitle) add('standing', newer ? 'behind' : 'disagree', a.tag, label, num(o.Standing), num(a.standing), newer ? aged : 'Pantheon\'s newer copy differs.');
    }
    // The star chart.
    const nodes = new Map(list(inv.Missions).filter(m => m && m.Tag).map(m => [String(m.Tag), m]));
    for (const m of list(p.missions)) {
      if (!m || !m.tag) continue;
      const o = nodes.get(String(m.tag)), label = (s.nodeName && s.nodeName(m.tag)) || m.tag;
      if (s.knownNode && !s.knownNode(m.tag)) add('name', 'disagree', m.tag, label, null, null, 'DE lists a node Pantheon\'s game data does not know.');
      if (!o) { add('node', newer ? 'behind' : 'gap', m.tag, label, null, num(m.completes), newer ? aged : 'Pantheon\'s copy does not have it.'); continue; }
      if (num(m.completes) > num(o.Completes)) add('node', newer ? 'behind' : 'disagree', m.tag, label, num(o.Completes), num(m.completes), newer ? aged : 'Pantheon\'s newer copy has fewer completions.');
      if (num(m.tier) > num(o.Tier)) add('node', newer ? 'behind' : 'gap', m.tag, label + ' (Steel Path)', num(o.Tier), num(m.tier), newer ? aged : 'Pantheon\'s copy has no Steel Path on it.');
    }
    // The Warframe equipped.
    const deFrame = p.loadout && list(p.loadout.suits)[0];
    if (deFrame && s.activeFrame && deFrame !== s.activeFrame) add('loadout', newer ? 'behind' : 'disagree', deFrame, 'Warframe equipped', name(s.activeFrame), name(deFrame), newer ? aged : 'Pantheon\'s newer copy has another Warframe on.');
    // Lifetime missions against the missions Pantheon recorded, between the last two daily copies.
    const copies = list(s.copies).filter(c => c && c.stats && num(c.at) > 0).sort((a, b) => a.at - b.at);
    if (copies.length >= 2) {
      const a = copies[copies.length - 2], b = copies[copies.length - 1];
      const deDone = num(b.stats.MissionsCompleted) - num(a.stats.MissionsCompleted);
      const inWindow = list(s.ledger).filter(m => num(m.startedAt) >= a.at && num(m.startedAt) < b.at);
      const done = inWindow.filter(m => m.outcome === 'succeeded').length;
      if (inWindow.length && deDone > done + 2) add('missions', 'disagree', null, 'Missions completed', done, deDone, 'DE counted ' + deDone + ' missions completed between its last two readings; Pantheon recorded ' + done + ' (mission tracking missed some).');
    }
    const counts = { behind: 0, gap: 0, disagree: 0 };
    for (const l of lines) counts[l.kind]++;
    return { at, newer, lines, counts };
  }

  // DE's values laid over a copy of the inventory: for behind (DE newer) and gap lines only. Returns { inv, filled }.
  function fill(inventory, profile, snapshotAt) {
    const inv = JSON.parse(JSON.stringify(inventory || {})), p = profile || {}, newer = num(p.fetchedAt) > num(snapshotAt);
    let filled = 0;
    if (newer && p.masteryRank != null && num(p.masteryRank) > num(inv.PlayerLevel)) { inv.PlayerLevel = num(p.masteryRank); filled++; }
    if (newer && list(p.mastered).length) {
      inv.XPInfo = list(inv.XPInfo).slice();
      const at = new Map(inv.XPInfo.map((x, i) => [x && x.ItemType, i]));
      for (const x of list(p.mastered)) {
        if (!x || !x.item) continue;
        if (!at.has(x.item)) { inv.XPInfo.push({ ItemType: x.item, XP: num(x.xp) }); filled++; }
        else { const o = inv.XPInfo[at.get(x.item)]; if (num(x.xp) > num(o.XP)) { inv.XPInfo[at.get(x.item)] = Object.assign({}, o, { XP: num(x.xp) }); filled++; } }
      }
    }
    if (list(p.standing).length) {
      inv.Affiliations = list(inv.Affiliations).slice();
      const at = new Map(inv.Affiliations.map((a, i) => [a && a.Tag, i]));
      for (const a of list(p.standing)) {
        if (!a || !a.tag) continue;
        if (!at.has(a.tag)) { inv.Affiliations.push({ Tag: a.tag, Standing: num(a.standing), Title: a.title == null ? 0 : num(a.title) }); filled++; }
        else if (newer) {
          const o = inv.Affiliations[at.get(a.tag)];
          if (num(o.Standing) !== num(a.standing) || (a.title != null && num(o.Title) !== num(a.title))) { inv.Affiliations[at.get(a.tag)] = Object.assign({}, o, { Standing: num(a.standing) }, a.title != null ? { Title: num(a.title) } : {}); filled++; }
        }
      }
    }
    if (list(p.missions).length) {
      inv.Missions = list(inv.Missions).slice();
      const at = new Map(inv.Missions.map((m, i) => [m && m.Tag, i]));
      for (const m of list(p.missions)) {
        if (!m || !m.tag) continue;
        if (!at.has(m.tag)) { inv.Missions.push(Object.assign({ Tag: m.tag, Completes: num(m.completes) }, m.tier ? { Tier: num(m.tier) } : {})); filled++; continue; }
        const o = inv.Missions[at.get(m.tag)], more = newer && num(m.completes) > num(o.Completes), tier = num(m.tier) > num(o.Tier);
        if (more || tier) { inv.Missions[at.get(m.tag)] = Object.assign({}, o, more ? { Completes: num(m.completes) } : {}, tier ? { Tier: num(m.tier) } : {}); filled++; }
      }
    }
    return { inv, filled };
  }

  // A disagreement as text to paste into a fix session: names and numbers only (no account id or player name).
  function fixText(line, gameVersion) {
    return ['Pantheon vs DE profile: ' + line.field + ' - ' + line.label, 'Item or node: ' + (line.id || '-'), 'Pantheon: ' + (line.ours == null ? 'none' : line.ours), 'DE: ' + (line.theirs == null ? 'none' : line.theirs),
      line.note, gameVersion ? 'Game version: ' + gameVersion : ''].filter(Boolean).join('\n');
  }

  const api = { compare, fill, fixText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDeCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
